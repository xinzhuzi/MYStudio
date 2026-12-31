"""ComfyUI 引擎托管(一期后端流 A)——自管实例的下载/安装/启动/守卫/更新/复位。

裁定 2:引擎 = 独立服务进程 + 独立 venv(隔壁邻居),永不 import 进 sidecar;
裁定 3(GPL 红线):与 ComfyUI 的全部交互面 = subprocess 调 git/pip + HTTP API,
代码零拷贝;裁定 4/ grill Q10:全新托管下载取最新 release,版本跟随+显式更新链。

重活(网络下载/安装)全部走 job 抽象(照 download_model.py 的 job/进度范式),
本模块不 import 任何 ComfyUI 代码;纯函数(端口分配/launch 翻译/tag 解析/
节点差分/导入错误收集)保持可单测。
"""
from __future__ import annotations

import csv
import gzip
import io
import json
import os
import re
import shlex
import unicodedata
import shutil
import signal
import socket
import subprocess
import sys
import tarfile
import threading
from urllib.parse import urlparse
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from urllib import error, request

from comfyui import manifest as cm
from . import bridge_contract
from . import canvas_rss_session

# ── 引擎实例锁(09-09 风暴根修:双 sidecar 各持 EngineManager 共享同一引擎家,
# 互相 start/stop/重启=进程风暴。锁=家目录 engine.lock,活进程持有=拒绝管理。)──


def _windows_process_created_from_handle(handle) -> int | None:
    """Read creation time from an already-bound process handle.

    Spawn must bind identity from the handle it just created; reopening the same
    pid can race with exit+pid reuse and bind an unrelated process.
    """
    if not handle:
        return None
    try:
        import ctypes
        from ctypes import wintypes

        class FileTime(ctypes.Structure):
            _fields_ = [("dwLowDateTime", wintypes.DWORD), ("dwHighDateTime", wintypes.DWORD)]

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.GetProcessTimes.argtypes = [wintypes.HANDLE, ctypes.POINTER(FileTime),
                                             ctypes.POINTER(FileTime), ctypes.POINTER(FileTime),
                                             ctypes.POINTER(FileTime)]
        kernel32.GetProcessTimes.restype = wintypes.BOOL
        # 四个出参都必须给真结构:系统对退出/内核/用户时间照样写入,传 None 即访问冲突——
        # 异常被下面吞成 None,引擎锁在 Windows 上就恒取不到(1217 Win 实测)。
        created, exit_time, kernel_time, user_time = FileTime(), FileTime(), FileTime(), FileTime()
        if not kernel32.GetProcessTimes(handle, ctypes.byref(created), ctypes.byref(exit_time),
                                        ctypes.byref(kernel_time), ctypes.byref(user_time)):
            return None
        return (created.dwHighDateTime << 32) | created.dwLowDateTime
    except Exception:
        return None


def _windows_process_created(pid: int) -> int | None:
    if not isinstance(pid, int) or pid <= 0:
        return None
    try:
        import ctypes
        from ctypes import wintypes

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel32.OpenProcess.restype = wintypes.HANDLE
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel32.CloseHandle.restype = wintypes.BOOL
        handle = kernel32.OpenProcess(0x1000, False, pid)
        if not handle:
            return None
        try:
            return _windows_process_created_from_handle(handle)
        finally:
            kernel32.CloseHandle(handle)
    except Exception:
        return None


def _pid_alive(pid: int, pid_created: int | None = None) -> bool:
    if not isinstance(pid, int) or pid <= 0:
        return False
    if os.name == "nt":
        if pid_created is not None and _windows_process_created(pid) != pid_created:
            return False
        import ctypes
        from ctypes import wintypes

        try:
            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
            kernel32.OpenProcess.restype = wintypes.HANDLE
            kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
            kernel32.WaitForSingleObject.restype = wintypes.DWORD
            kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
            kernel32.CloseHandle.restype = wintypes.BOOL
            handle = kernel32.OpenProcess(0x00100000, False, pid)
            if not handle:
                return ctypes.get_last_error() == 5
            try:
                return kernel32.WaitForSingleObject(handle, 0) != 0
            finally:
                kernel32.CloseHandle(handle)
        except Exception:
            return True
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _pid_command(pid: int) -> str:
    """读进程命令行(pid 复用鉴别的依据;平台无 ps/查询失败=空串)。"""
    try:
        if os.name == "nt":
            script = (
                "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; "
                f"Get-CimInstance Win32_Process -Filter 'ProcessId={int(pid)}' | "
                "Select-Object -ExpandProperty CommandLine"
            )
            proc = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
                                  capture_output=True, text=True, timeout=5.0,
                                  encoding="utf-8", errors="replace")
        else:
            proc = subprocess.run(["ps", "-p", str(pid), "-o", "command="],
                                  capture_output=True, text=True, timeout=5.0)
    except (OSError, ValueError, subprocess.SubprocessError):
        return ""
    return (proc.stdout or "").strip()


def _pid_is_manager_process(pid: int, pid_created: int | None = None) -> bool:
    """锁持有者身份:命令行与可选创建时间同时匹配才视为本管理器。"""
    if os.name == "nt" and not _pid_alive(pid, pid_created):
        return False
    if pid_created is not None and _windows_process_created(pid) != pid_created:
        return False
    command = _pid_command(pid)
    if not command:
        return True
    return "image_gen.main" in command


def engine_lock_path() -> Path:
    return cm.comfy_home() / "engine.lock"


@contextmanager
def _engine_lock_guard():
    """Serialize metadata check/write/unlink across sidecar processes.

    Keep the guard inode stable: unlinking it would allow two different inodes
    to be locked simultaneously. The OS releases the lock when a process exits.
    """
    path = engine_lock_path().with_suffix(".lock.guard")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a+b") as handle:
        if os.name == "nt":
            import msvcrt
            if handle.seek(0, os.SEEK_END) == 0:
                handle.write(b"\0")
                handle.flush()
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_LOCK, 1)
            try:
                yield
            finally:
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)


def _read_engine_lock() -> dict:
    try:
        data = json.loads(engine_lock_path().read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def acquire_engine_lock(note: str = "") -> bool:
    """取引擎管理权:锁文件记录持有 pid;活的他进程持有=False,死锁/自持=接管重写。

    pid 复用判定与 engine_lock_holder 同源(09-14 P2):活但非漫影管理进程
    (命令行无 image_gen.main)=死锁文件,可接管。
    """
    try:
        with _engine_lock_guard():
            path = engine_lock_path()
            data = _read_engine_lock()
            pid = data.get("pid")
            pid_created = data.get("pid_created") if isinstance(data.get("pid_created"), int) else None
            if (isinstance(pid, int) and pid != os.getpid()
                    and _pid_alive(pid, pid_created) and _pid_is_manager_process(pid, pid_created)):
                return False
            temporary = path.with_suffix(".lock.tmp")
            owner = {"pid": os.getpid(), "note": note, "at": cm.timestamp_ms()}
            if os.name == "nt":
                created = _windows_process_created(os.getpid())
                if created is None:
                    print("[image-sidecar] comfy-engine: 无法确认 Windows 进程身份,拒绝取锁", flush=True)
                    return False
                owner["pid_created"] = created
            temporary.write_text(json.dumps(owner), encoding="utf-8")
            temporary.replace(path)
            return True
    except (OSError, ValueError):
        print("[image-sidecar] comfy-engine: 引擎锁读写异常,拒绝无锁启动", flush=True)
        return False


def engine_lock_holder() -> dict | None:
    try:
        with _engine_lock_guard():
            data = _read_engine_lock()
            pid = data.get("pid")
            pid_created = data.get("pid_created") if isinstance(data.get("pid_created"), int) else None
            if isinstance(pid, int) and pid != os.getpid() and _pid_alive(pid, pid_created):
                if _pid_is_manager_process(pid, pid_created):
                    return data
        return None
    except Exception:
        return None


def release_engine_lock() -> None:
    try:
        with _engine_lock_guard():
            path = engine_lock_path()
            data = _read_engine_lock()
            if data.get("pid") == os.getpid():
                path.unlink(missing_ok=True)
    except Exception:
        pass

COMFYUI_REPO = "https://github.com/comfyanonymous/ComfyUI"
GITHUB_REPO_SLUG = "comfyanonymous/ComfyUI"
INSTALL_REQUIRED_GB = 10.0  # 引擎源码+venv+torch MPS 栈的保守余量门
PORT_RANGE_START = 17000
PORT_RANGE_END = 17999
# 17595=本 sidecar 固定端口;17598=桥回落专用段位(Comfy Desktop 约定),永不出让
RESERVED_PORTS = frozenset({17595, 17598})
# 环境变量键:POSIX 合法名(字母/下划线开头,后接字母数字下划线)
_ENV_KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
HEALTH_TIMEOUT_S = 120.0  # 首次冷启动 torch 导入慢,健康轮询窗口放宽
# 1227 Windows 显卡上下文坏死:status 对「在跑但不健康」上报的稳定原因码(前端文案分支
# 的键,只许这两种写法,不带引擎报错原文)。改前这种引擎与「没在跑」同读 stopped。
#   http_error = /system_stats 应答 5xx(实录:500,CUDA 上下文坏死后 mem_get_info 抛错);
#   bad_json   = 2xx 但不是 JSON / 不是对象。
# 4xx(口上是别的服务/要鉴权)不算:照旧按没在跑上报,旧语义不动。
ENGINE_UNHEALTHY_REASON_HTTP = "system_stats_http_error"
ENGINE_UNHEALTHY_REASON_JSON = "system_stats_bad_json"
# 1230 R4(用户裁定)「重启引擎」入口与带三道闸的强制停止(任务 12-27-win-engine-dead-cuda-unadoptable)。
# 实录:Windows 上引擎「在跑但不健康」时,停旧只发安全退出信号(Ctrl-C/Ctrl-Break)并如实回报,
# 引擎退不掉,「停旧再重启」链路全数倒在停旧上。下面的常量是给界面/日志的稳定口径,不带引擎报错原文。
#   queueState(仅 state=unhealthy 时随 status 上报):empty=拿得到且 running/pending 都为 0;
#   busy=有任务;unknown=拿不到或形状不对(保守按「不空」处理,界面不给点重启)。
ENGINE_QUEUE_STATE_EMPTY = "empty"
ENGINE_QUEUE_STATE_BUSY = "busy"
ENGINE_QUEUE_STATE_UNKNOWN = "unknown"
ENGINE_RESTART_QUEUE_BUSY_MESSAGE = "引擎队列里还有任务在跑或排队,请先处理队列里的任务再重启"
ENGINE_RESTART_QUEUE_UNKNOWN_MESSAGE = "暂时读不到引擎队列,无法确认没有任务在跑;请稍后重试"
ENGINE_RESTART_FAILED_MESSAGE = "引擎重启失败,请查看日志后重试"
# 重启 job 停旧前存档执行历史时读 GET /history(完整应答,可能不小)的等待上限;读不到不拦重启。
ENGINE_HISTORY_ARCHIVE_TIMEOUT_S = 10.0
# 强停被拒的原因码(只进侧车日志与重启 job 报错的括注)→ 大白话。
# 1230 用户裁定放宽:闸③只看队列,不再有执行历史相关的原因码(历史改为重启前存档)。
_FORCE_STOP_REFUSAL_HINTS = {
    "unsupported_platform": "本平台的停旧本就带强制结束升级,不走三道闸",
    "not_unhealthy": "引擎已恢复应答或没在跑,按规程不强停",
    "queue_busy": "引擎队列不空,按规程不强停",
    "queue_unreadable": "读不到引擎队列,按规程不强停",
    "identity_unverified": "引擎进程身份核实不过,按规程不强停",
    "tree_unbound": "引擎进程树绑定不上,按规程不强停",
    "port_holder_unbound": "端口的占用者不是已核实的引擎进程,按规程不强停",
    "port_holder_unknown": "查不到端口的占用进程,按规程不强停",
    "still_alive": "强制结束没能终结引擎进程",
    "port_still_held": "引擎进程已结束但端口仍被占用",
}
# 1231(任务 12-31-engine-auto-start-retire-preserve):应用自己停旧引擎的五条路(start_sync 三处、restart() 两处)
# 停旧前统一「队列闸 → 存档 → 临停复核 → 停旧」;此前只有「重启引擎」按钮这样做。引擎的执行历史只活在进程内存里,
# 停旧即丢;队列里有任务也不该被自动拉起顺手停掉。下面是停旧来源表与队列闸被拒的原因码(只进 job/EngineOpError 大白话与侧车日志)。
#   停旧来源 → (日志前缀, 存档文件名片段);文件名 = f"{片段}-{_utc_timestamp()}.json",落在引擎家 logs/。
#   "restart" 是「重启引擎」按钮,输出逐字节不变。
_HISTORY_ARCHIVE_SOURCES = {
    "restart": ("重启引擎", "history-before-restart"),
    "auto-start": ("自动拉起", "history-before-auto-start"),
    "maint-restart": ("维护重启", "history-before-maint-restart"),
}
_RETIRE_REFUSAL_HINTS = {
    "queue_busy": "队列里还有任务在跑或排队,本次不停旧;请等队列里的任务结束后重试",
    "queue_unreadable": "读不到引擎队列,且实例不在冷启动窗内(或创建时间读不到),无法确认没有任务在跑,"
                        "本次不停旧;如需继续,请先手动停止引擎",
}
GUARD_INTERVAL_S = 3.0
GUARD_MAX_RESTARTS = 3
GUARD_WINDOW_S = 900.0
# 0930 场景B收官:守卫节拍收敛的日志限频窗(同类别消息窗口内不重复打)。
# 3 秒节拍×「唯一性未证」/停旧失败=每分钟 20 条洪水;压到每 5 分钟一条同类,
# 可观测仍在(Windows/ps 不可用环境下双活检测缺位须持续可见)不刷屏。
GUARD_CONVERGE_LOG_INTERVAL_S = 300.0
# 09-08 加固①:stop 彻底性——SIGTERM 后等满 10 秒仍活着(引擎卡在 C 扩展里
# 收不到信号是实弹见过的)就升级 SIGKILL;stopped 回复以进程真实退出为准。
STOP_TERM_WAIT_S = 10.0
STOP_KILL_WAIT_S = 5.0

# ── 孤儿引擎根修(09-10 P1)─────────────────────────────────────────
# 病灶:引擎曾是 sidecar 的裸子进程——sidecar 崩溃/被 SIGKILL/验证脚本退出时,
# 引擎无人回收,占着 17xxx 口存活(多次复发:下次启动被迫换口漂移+测试假失败)。
# macOS 无 PDEATHSIG,看门狗孙进程轮询 getppid:养父变更=sidecar 已死,
# killpg 引擎会话组(含其子孙)整体回收。
ENGINE_WATCHDOG_INTERVAL_S = 2.0

_WINDOWS_CTRL_C_SOURCE = r'''
def _created_from_handle(kernel32, handle):
    import ctypes
    from ctypes import wintypes
    class FileTime(ctypes.Structure):
        _fields_ = [("dwLowDateTime", wintypes.DWORD), ("dwHighDateTime", wintypes.DWORD)]
    kernel32.GetProcessTimes.argtypes = [wintypes.HANDLE, ctypes.POINTER(FileTime),
                                         ctypes.POINTER(FileTime), ctypes.POINTER(FileTime),
                                         ctypes.POINTER(FileTime)]
    kernel32.GetProcessTimes.restype = wintypes.BOOL
    if not handle:
        return None
    # 四个出参都必须给真结构(同 _windows_process_created_from_handle):传 None 即访问冲突,
    # 这里没有兜底,异常直接抛给调用方(各调用点都按「没发出去」处理)。
    created, exit_time, kernel_time, user_time = FileTime(), FileTime(), FileTime(), FileTime()
    if not kernel32.GetProcessTimes(handle, ctypes.byref(created), ctypes.byref(exit_time),
                                    ctypes.byref(kernel_time), ctypes.byref(user_time)):
        return None
    return (created.dwHighDateTime << 32) | created.dwLowDateTime


def _process_created(pid):
    import ctypes
    from ctypes import wintypes
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL
    handle = kernel32.OpenProcess(0x1000, False, pid)
    if not handle:
        return None
    try:
        return _created_from_handle(kernel32, handle)
    finally:
        kernel32.CloseHandle(handle)


def _process_entry32_type():
    import ctypes
    from ctypes import wintypes
    class ProcessEntry32(ctypes.Structure):
        _fields_ = [
            ("dwSize", wintypes.DWORD),
            ("cntUsage", wintypes.DWORD),
            ("th32ProcessID", wintypes.DWORD),
            ("th32DefaultHeapID", ctypes.c_size_t),
            ("th32ModuleID", wintypes.DWORD),
            ("cntThreads", wintypes.DWORD),
            ("th32ParentProcessID", wintypes.DWORD),
            ("pcPriClassBase", wintypes.LONG),
            ("dwFlags", wintypes.DWORD),
            ("szExeFile", ctypes.c_wchar * 260),
        ]
    return ProcessEntry32

def _process_parents(kernel32, ProcessEntry32):
    import ctypes
    from ctypes import wintypes
    kernel32.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
    kernel32.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    kernel32.Process32FirstW.argtypes = [wintypes.HANDLE, ctypes.POINTER(ProcessEntry32)]
    kernel32.Process32FirstW.restype = wintypes.BOOL
    kernel32.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.POINTER(ProcessEntry32)]
    kernel32.Process32NextW.restype = wintypes.BOOL
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL
    snapshot = kernel32.CreateToolhelp32Snapshot(0x00000002, 0)
    if snapshot == wintypes.HANDLE(-1).value:
        raise OSError("CreateToolhelp32Snapshot failed")
    parents = {}
    try:
        entry = ProcessEntry32()
        entry.dwSize = ctypes.sizeof(entry)
        ok = kernel32.Process32FirstW(snapshot, ctypes.byref(entry))
        if not ok and ctypes.get_last_error() != 18:
            raise OSError("Process32FirstW failed")
        while ok:
            parents[entry.th32ProcessID] = entry.th32ParentProcessID
            entry.dwSize = ctypes.sizeof(entry)
            ok = kernel32.Process32NextW(snapshot, ctypes.byref(entry))
        if not ok and ctypes.get_last_error() != 18:
            raise OSError("Process32NextW failed")
    finally:
        kernel32.CloseHandle(snapshot)
    return parents


def _open_created(kernel32, pid):
    handle = kernel32.OpenProcess(0x00101000, False, pid)
    if not handle:
        return None, None
    return handle, _created_from_handle(kernel32, handle)


def _descendants(root_pid, root_created=None):
    import ctypes
    import os
    from ctypes import wintypes
    ProcessEntry32 = _process_entry32_type()
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel32.WaitForSingleObject.restype = wintypes.DWORD
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL

    def close_root():
        handle, created = _open_created(kernel32, root_pid)
        if not handle or created is None or (root_created is not None and created != root_created):
            raise OSError("root process identity changed")
        kernel32.CloseHandle(handle)

    def closure(parents):
        if root_pid not in parents:
            raise OSError("root process missing from snapshot")
        allowed = {root_pid}
        changed = True
        while changed:
            changed = False
            for pid, parent_pid in parents.items():
                if pid not in allowed and parent_pid in allowed:
                    allowed.add(pid)
                    changed = True
        return allowed

    if root_created is not None:
        close_root()
    first = closure(_process_parents(kernel32, ProcessEntry32))
    if root_created is not None:
        close_root()
    second = closure(_process_parents(kernel32, ProcessEntry32))
    result = {}
    for pid in sorted((first & second) - {root_pid, os.getpid()}):
        first_handle, first_created = _open_created(kernel32, pid)
        if not first_handle:
            raise OSError("descendant handle unavailable")
        try:
            second_handle, second_created = _open_created(kernel32, pid)
            if not second_handle:
                raise OSError("descendant identity changed")
            try:
                if first_created is None or first_created != second_created:
                    raise OSError("descendant identity changed")
                waited = kernel32.WaitForSingleObject(first_handle, 0)
                if waited == 0:
                    continue
                if waited != 258:
                    raise OSError("descendant wait failed")
                result[pid] = first_created
            finally:
                kernel32.CloseHandle(second_handle)
        finally:
            kernel32.CloseHandle(first_handle)
    return result


def _console_members_bound(kernel32, members, identities):
    import os
    for pid in members:
        if pid == os.getpid():
            continue
        expected = identities.get(pid)
        if expected is None:
            return False
        handle, created = _open_created(kernel32, pid)
        if not handle:
            return False
        try:
            if created is None or created != expected:
                return False
        finally:
            kernel32.CloseHandle(handle)
    return True


def _console_pids(kernel32):
    import ctypes
    from ctypes import wintypes
    kernel32.GetConsoleProcessList.argtypes = [ctypes.POINTER(wintypes.DWORD), wintypes.DWORD]
    kernel32.GetConsoleProcessList.restype = wintypes.DWORD
    buffer = (wintypes.DWORD * 4096)()
    count = kernel32.GetConsoleProcessList(buffer, len(buffer))
    if count == 0 or count > len(buffer):
        raise OSError("GetConsoleProcessList failed")
    return {int(item) for item in buffer[:count]}


def _bind_tree(kernel32, root_pid, grace_s=None, pid_created=None, process_handle=None,
               descendant_identities=None, state=None):
    """发信前的身份核对(看门狗与本地服务进程共用):根进程身份、后代清单、后代逐个身份。

    通过=返回 (根句柄, 根句柄是否本函数开的, 后代句柄列表, {pid: 创建时间}),由调用方用完负责关;
    任一不通过=关掉本函数开的句柄后返回 None。已经记进 descendant_identities 的后代不回滚
    (调用方据此继续追这些进程)。"""
    handle = process_handle
    owns_handle = not bool(handle)
    descendant_handles = []

    def _fail():
        for child_handle in descendant_handles:
            kernel32.CloseHandle(child_handle)
        if owns_handle:
            kernel32.CloseHandle(handle)
        return None

    if owns_handle:
        # SYNCHRONIZE + QUERY_LIMITED_INFORMATION: wait on the process and
        # validate its creation identity without requesting terminate access.
        handle = kernel32.OpenProcess(0x00101000, False, root_pid)
    if not handle:
        return None
    if pid_created is None and not owns_handle:
        pid_created = _created_from_handle(kernel32, handle)
    if pid_created is None:
        return _fail()
    current_created = _created_from_handle(kernel32, handle)
    if current_created is None or current_created != pid_created:
        return _fail()
    bound_identities = {root_pid: pid_created}
    try:
        if kernel32.WaitForSingleObject(handle, 0) != 258:
            return _fail()
        try:
            before = _descendants(root_pid, pid_created)
        except OSError:
            return _fail()
        bound_identities = {root_pid: pid_created, **before}
        if grace_s is not None or descendant_identities is not None:
            for child_pid, child_created in sorted(before.items()):
                child_handle = kernel32.OpenProcess(0x00101000, False, child_pid)
                if not child_handle:
                    return _fail()
                descendant_handles.append(child_handle)
                if _created_from_handle(kernel32, child_handle) != child_created:
                    return _fail()
                if descendant_identities is not None:
                    descendant_identities.append((child_pid, child_created))
            state["tree_bound"] = True
    except BaseException:
        _fail()
        raise
    return handle, owns_handle, descendant_handles, bound_identities


def _await_tree_exit(kernel32, handles, deadline):
    """按句柄等一组进程退出:全退出=True;到点仍有人活着=False;等待结果异常=False。"""
    import time
    while True:
        all_stopped = True
        for wait_handle in handles:
            wait_result = kernel32.WaitForSingleObject(wait_handle, 0)
            if wait_result != 0:
                if wait_result != 258:
                    return False
                all_stopped = False
        if all_stopped:
            return True
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.1)


def _broadcast_from_helper(runner, helper_source, candidates, bound_identities, event):
    """让弃子子进程向目标控制台广播一个控制台事件;回 True=认定已发出。

    子进程先打一行广播前的证明({"attached","owner","bound","event"})再广播,广播后可能
    立刻被自己发的事件结束(实测退出码 0xC000013A),那一行就是「已发」的依据;
    没打出证明、或带着别的退出码死掉,一律按没发出。"""
    if runner is None or not helper_source:
        return False
    payload = {
        "candidates": [int(pid) for pid in candidates],
        "bound": {str(int(pid)): int(created) for pid, created in bound_identities.items()},
        "event": int(event),
    }
    report, returncode = runner(helper_source, payload)
    if not isinstance(report, dict):
        return False
    if report.get("generated") is True:
        return True
    if not report.get("attached") or not report.get("bound"):
        return False
    control_c_exit = 0xC000013A
    return (report.get("event") == int(event)
            and returncode in (control_c_exit, control_c_exit - (1 << 32)))


def _signal_from_helper(root_pid, grace_s=None, pid_created=None, process_handle=None,
                        descendant_identities=None, state=None, runner=None,
                        helper_source=None, ctrl_c_grace_s=5.0):
    """本地服务进程停引擎(1217):挂控制台与广播都交给弃子子进程,本进程只核对身份、
    起子进程、按句柄等退出。先 Ctrl-C(目标理会时是优雅退出);等 ctrl_c_grace_s
    (不超过调用方宽限的一半)仍没停,再发 Ctrl-Break——经 venv 启动器带起的引擎
    不理会 Ctrl-C(1217 实测)。

    grace_s=None 的调用方只要求「已发出」:Ctrl-C 之后仍等至多 ctrl_c_grace_s(期间目标退出
    即回 True,不再发第二次);没停就发 Ctrl-Break,发出后不再等——单次调用最长阻塞约
    ctrl_c_grace_s。"""
    import ctypes
    import time
    from ctypes import wintypes
    if state is None:
        state = {}
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel32.WaitForSingleObject.restype = wintypes.DWORD
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL
    started = time.monotonic()
    bound = _bind_tree(kernel32, root_pid, grace_s, pid_created, process_handle,
                       descendant_identities, state)
    if bound is None:
        return False
    handle, owns_handle, descendant_handles, bound_identities = bound
    try:
        budget = None if grace_s is None else float(grace_s)
        ctrl_c_wait = ctrl_c_grace_s if budget is None else min(ctrl_c_grace_s, budget / 2)
        # 先试根进程自己的控制台;启动器没有控制台时退到持有控制台的后代
        # (计划任务 EngineDurable 拉起的引擎:控制台在真解释器那一层)
        candidates = [root_pid, *sorted(pid for pid in bound_identities if pid != root_pid)]
        for event, wait in ((0, ctrl_c_wait), (1, budget or 0.0)):
            if not _broadcast_from_helper(runner, helper_source, candidates, bound_identities, event):
                state["broadcast"] = False
                return False
            state["broadcast"] = True
            state["event"] = event
            if _await_tree_exit(kernel32, [handle, *descendant_handles], started + wait):
                return True
        return budget is None
    finally:
        for child_handle in descendant_handles:
            kernel32.CloseHandle(child_handle)
        if owns_handle:
            kernel32.CloseHandle(handle)


def _send_ctrl_c(root_pid, grace_s=None, pid_created=None, process_handle=None,
                 descendant_identities=None, state=None):
    import ctypes
    import os
    import time
    from ctypes import wintypes
    if state is None:
        state = {}
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel32.WaitForSingleObject.restype = wintypes.DWORD
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL
    kernel32.SetConsoleCtrlHandler.argtypes = [ctypes.c_void_p, wintypes.BOOL]
    kernel32.SetConsoleCtrlHandler.restype = wintypes.BOOL
    kernel32.AttachConsole.argtypes = [wintypes.DWORD]
    kernel32.AttachConsole.restype = wintypes.BOOL
    kernel32.FreeConsole.argtypes = []
    kernel32.FreeConsole.restype = wintypes.BOOL
    kernel32.GenerateConsoleCtrlEvent.argtypes = [wintypes.DWORD, wintypes.DWORD]
    kernel32.GenerateConsoleCtrlEvent.restype = wintypes.BOOL
    # The helper may inherit a console; attaching without detaching fails with
    # ERROR_ACCESS_DENIED and can leave an unrelated console attached.
    kernel32.FreeConsole()
    # 本函数只在看门狗进程里跑(发完即退,被自己广播的事件带走也无妨);
    # 本地服务进程走 _signal_from_helper(广播在弃子子进程里)。
    bound = _bind_tree(kernel32, root_pid, grace_s, pid_created, process_handle,
                       descendant_identities, state)
    if bound is None:
        return False
    handle, owns_handle, descendant_handles, bound_identities = bound
    # 只传句柄没传创建时间时,身份是 _bind_tree 从句柄读出来的;广播前的复核要用同一值
    pid_created = bound_identities[root_pid]
    attached = False
    ignored = False
    try:
        if not kernel32.AttachConsole(root_pid):
            return False
        attached = True
        members = _console_pids(kernel32)
        if not members or not _console_members_bound(kernel32, members, bound_identities):
            return False
        if not kernel32.SetConsoleCtrlHandler(None, True):
            return False
        ignored = True
        # Ignoring Ctrl-C changes console dispatch timing; recheck immediately
        # before broadcasting so a newly joined process is never signaled.
        members = _console_pids(kernel32)
        if not members or not _console_members_bound(kernel32, members, bound_identities):
            return False
        if kernel32.WaitForSingleObject(handle, 0) != 258:
            return False
        current_created = _created_from_handle(kernel32, handle)
        if current_created is None or current_created != pid_created:
            return False
        if not kernel32.GenerateConsoleCtrlEvent(0, 0):
            return False
        state["broadcast"] = True
        # The target is normally this console's root process. When it exits the
        # console closes and every still-attached process is terminated with
        # CTRL_CLOSE_EVENT (ignoring Ctrl-C does not cover close). Detach before
        # waiting on the handles, or the waiter dies with the target's console.
        kernel32.FreeConsole()
        attached = False
        if ignored:
            kernel32.SetConsoleCtrlHandler(None, False)
            ignored = False
        if grace_s is None:
            return True
        return _await_tree_exit(kernel32, [handle, *descendant_handles],
                                time.monotonic() + float(grace_s))
    finally:
        for child_handle in descendant_handles:
            kernel32.CloseHandle(child_handle)
        if ignored:
            kernel32.SetConsoleCtrlHandler(None, False)
        if attached:
            kernel32.FreeConsole()
        if owns_handle:
            kernel32.CloseHandle(handle)
'''


# 本地服务进程停引擎时的「弃子发信进程」源码(1217;`python -I -c <源码> <JSON 参数>` 单独起一个进程跑)。
# 只做三步:挂目标控制台 → 核对挂在该控制台上的进程都属于已绑定的进程树 → 广播一个控制台控制事件。
# 不等待、不清理,等退出由调用方(_signal_from_helper)按句柄做。
# 为什么必须是单独进程:控制台事件是广播给挂在该控制台上的所有进程的,发广播的进程自己也会
# 收到——实测 3 次广播 3 次发信方被结束(退出码 0xC000013A)。旧实现在本地服务进程里广播,
# 真发出去时本地服务会被自己发的信号带走;而且引擎经 venv 启动器带起时启动器没有控制台,
# 对着启动器挂控制台直接失败(错误 6),信号根本没发出,应用里「停止引擎」恒报 stopped:false。
# 候选顺序=先根进程,再按进程号排的后代:计划任务拉起的引擎,控制台在真解释器那一层。
# 输出:广播前先打一行 {"attached","owner","bound","event"}(被结束后调用方据此认定已发),
# GenerateConsoleCtrlEvent 返回后再打一行 {"generated"};证明行之后再核不过控制台成员,
# 最后一行改成 {"generated": false} 并以 3 退出(调用方读到即按没发出处理)。
_WINDOWS_SIGNAL_HELPER_SOURCE = r'''
import ctypes
import json
import os
import sys
from ctypes import wintypes


def _created_from_handle(kernel32, handle):
    class FileTime(ctypes.Structure):
        _fields_ = [("dwLowDateTime", wintypes.DWORD), ("dwHighDateTime", wintypes.DWORD)]
    kernel32.GetProcessTimes.argtypes = [wintypes.HANDLE, ctypes.POINTER(FileTime),
                                         ctypes.POINTER(FileTime), ctypes.POINTER(FileTime),
                                         ctypes.POINTER(FileTime)]
    kernel32.GetProcessTimes.restype = wintypes.BOOL
    if not handle:
        return None
    # 四个出参都必须给真结构(同 _windows_process_created_from_handle):传 None 即访问冲突。
    created, exit_time, kernel_time, user_time = FileTime(), FileTime(), FileTime(), FileTime()
    if not kernel32.GetProcessTimes(handle, ctypes.byref(created), ctypes.byref(exit_time),
                                    ctypes.byref(kernel_time), ctypes.byref(user_time)):
        return None
    return (created.dwHighDateTime << 32) | created.dwLowDateTime


def _open_created(kernel32, pid):
    handle = kernel32.OpenProcess(0x00101000, False, pid)
    if not handle:
        return None, None
    return handle, _created_from_handle(kernel32, handle)


def _console_pids(kernel32):
    kernel32.GetConsoleProcessList.argtypes = [ctypes.POINTER(wintypes.DWORD), wintypes.DWORD]
    kernel32.GetConsoleProcessList.restype = wintypes.DWORD
    buffer = (wintypes.DWORD * 4096)()
    count = kernel32.GetConsoleProcessList(buffer, len(buffer))
    if count == 0 or count > len(buffer):
        return []
    return [int(item) for item in buffer[:count]]


def _console_members_bound(kernel32, members, identities, own_pid):
    # 控制台上除了自己,只能有已核对过身份的进程:多一个都不发(事件是广播,拦不住)
    for pid in members:
        if pid == own_pid:
            continue
        expected = identities.get(pid)
        if expected is None:
            return False
        handle, created = _open_created(kernel32, pid)
        if not handle:
            return False
        try:
            if created is None or created != expected:
                return False
        finally:
            kernel32.CloseHandle(handle)
    return True


def main(argv):
    args = json.loads(argv[1])
    identities = {int(pid): int(created) for pid, created in args["bound"].items()}
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL
    kernel32.AttachConsole.argtypes = [wintypes.DWORD]
    kernel32.AttachConsole.restype = wintypes.BOOL
    kernel32.FreeConsole.argtypes = []
    kernel32.FreeConsole.restype = wintypes.BOOL
    kernel32.GenerateConsoleCtrlEvent.argtypes = [wintypes.DWORD, wintypes.DWORD]
    kernel32.GenerateConsoleCtrlEvent.restype = wintypes.BOOL
    # 可能带着自己的控制台起来,不先脱离挂不上目标的
    kernel32.FreeConsole()
    owner = None
    for pid in args["candidates"]:
        if kernel32.AttachConsole(int(pid)):
            owner = int(pid)
            break
    if owner is None:
        print(json.dumps({"attached": False}), flush=True)
        return 2
    members = _console_pids(kernel32)
    if not members or not _console_members_bound(kernel32, members, identities, os.getpid()):
        kernel32.FreeConsole()
        print(json.dumps({"attached": True, "owner": owner, "bound": False}), flush=True)
        return 3
    # 这一行必须在广播之前打出:广播后本进程立刻被自己发的事件结束,没有机会再输出
    print(json.dumps({"attached": True, "owner": owner, "bound": True, "event": int(args["event"])}),
          flush=True)
    # 广播前再核一遍(与看门狗的进程内发信同款):证明行打出之后若有进程挂上同一个控制台,
    # 最后一行写明没发,调用方读到它就按没发出处理
    members = _console_pids(kernel32)
    if not members or not _console_members_bound(kernel32, members, identities, os.getpid()):
        kernel32.FreeConsole()
        print(json.dumps({"generated": False}), flush=True)
        return 3
    generated = bool(kernel32.GenerateConsoleCtrlEvent(int(args["event"]), 0))
    print(json.dumps({"generated": generated}), flush=True)
    return 0 if generated else 4


sys.exit(main(sys.argv))
'''

# 本地服务进程停引擎时,先发 Ctrl-C 等多久再升级 Ctrl-Break(不超过调用方宽限的一半)
WINDOWS_CTRL_C_GRACE_S = 5.0


def _run_windows_signal_helper(helper_source: str, payload: dict) -> tuple[dict | None, int]:
    """起弃子发信进程,回 (它 stdout 里最后一个能解析的 JSON 对象, 退出码);起不来、超时、没有可解析的输出回 (None, -1)。"""
    try:
        completed = subprocess.run(
            [sys.executable, "-I", "-c", helper_source, json.dumps(payload)],
            stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=20, check=False,
            creationflags=0x08000000)  # CREATE_NO_WINDOW:不闪控制台窗口
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None, -1
    report = None
    for line in (completed.stdout or "").splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            parsed = json.loads(line)
        except ValueError:
            continue  # 残缺的行不作数:保留前面最后一个能解析的
        if isinstance(parsed, dict):
            report = parsed
    return report, completed.returncode


def _windows_send_ctrl_c(
    pid: int,
    wait_s: float | None = STOP_TERM_WAIT_S,
    *,
    pid_created: int | None = None,
    process_handle: int | None = None,
    descendant_identities: list[tuple[int, int]] | None = None,
    state: dict | None = None,
) -> bool:
    # 1217:本地服务进程不再自己挂控制台广播(发信方会被自己发的信号带走,且挂不上启动器),
    # 见 _WINDOWS_SIGNAL_HELPER_SOURCE 注;本进程只核对身份、起弃子进程、按句柄等退出。
    namespace: dict = {}
    exec(_WINDOWS_CTRL_C_SOURCE, namespace)  # noqa: S102 — 同一份源码串另嵌进看门狗子进程,本进程只取其中的函数
    return bool(namespace["_signal_from_helper"](
        pid, wait_s, pid_created=pid_created, process_handle=process_handle,
        descendant_identities=descendant_identities, state=state,
        runner=_run_windows_signal_helper, helper_source=_WINDOWS_SIGNAL_HELPER_SOURCE,
        ctrl_c_grace_s=WINDOWS_CTRL_C_GRACE_S,
    ))


def _windows_retry_pending_descendants(
    identities: list[tuple[int, int]],
    *,
    deadline: float | None = None,
    already_sent: list[tuple[int, int]] | None = None,
) -> tuple[bool, list[tuple[int, int]], bool]:
    pending = [item for item in dict.fromkeys(identities) if _pid_alive(*item)]
    unresolved = False
    deadline = time.monotonic() + STOP_TERM_WAIT_S if deadline is None else deadline
    skip_first = set(already_sent or ())
    first_round = True
    while pending and time.monotonic() < deadline:
        for identity in list(pending):
            pid, created = identity
            if first_round and identity in skip_first:
                continue
            if not _pid_alive(pid, created):
                continue
            captured: list[tuple[int, int]] = []
            state: dict = {}
            try:
                sent = _windows_send_ctrl_c(
                    pid, wait_s=None, pid_created=created,
                    descendant_identities=captured, state=state,
                )
            except OSError:
                sent = False
            pending.extend(item for item in captured if item not in pending)
            if not state.get("tree_bound") and not sent and _pid_alive(pid, created):
                unresolved = True
        first_round = False
        pending = [item for item in pending if _pid_alive(*item)]
        if pending:
            time.sleep(min(0.2, max(0.0, deadline - time.monotonic())))
    return not pending and not unresolved, pending, unresolved


def _windows_bound_identities(root_pid: int, pid_created: int | None) -> dict[int, int] | None:
    """只核对与绑定、不发信(1230 三道闸强停的闸①预检):根进程身份 + 后代清单。

    走发信方同一把尺(_bind_tree)——不另造一套身份判法。绑不上=None;通过=回
    {pid: 创建时间}(根 + 后代),句柄在本函数内关齐。非 Windows 恒 None。
    """
    import ctypes
    from ctypes import wintypes
    if os.name != "nt":
        return None
    namespace: dict = {}
    exec(_WINDOWS_CTRL_C_SOURCE, namespace)  # noqa: S102 — 同 _windows_send_ctrl_c:只取其中的函数
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel32.WaitForSingleObject.restype = wintypes.DWORD
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL
    bound = namespace["_bind_tree"](kernel32, root_pid, None, pid_created, None, [], {})
    if bound is None:
        return None
    handle, owns_handle, descendant_handles, bound_identities = bound
    for child_handle in descendant_handles:
        kernel32.CloseHandle(child_handle)
    if owns_handle:
        kernel32.CloseHandle(handle)
    return dict(bound_identities)


def _windows_terminate_identity(pid: int, pid_created: int | None) -> bool:
    """按 pid + 创建时间绑定身份后 TerminateProcess(1230 三道闸强停专用;其余停旧链路不接入)。

    句柄上的创建时间读不出、或与绑定时对不上=不动手(pid 被别的进程复用时绝不误杀)。
    回 True=进程已退出(含打开时已退出);打不开/拒杀/等不到退出=False。非 Windows 恒 False。
    """
    if (os.name != "nt" or not isinstance(pid, int) or pid <= 0 or pid == os.getpid()
            or not isinstance(pid_created, int)):
        return False
    try:
        import ctypes
        from ctypes import wintypes

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel32.OpenProcess.restype = wintypes.HANDLE
        kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
        kernel32.WaitForSingleObject.restype = wintypes.DWORD
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel32.CloseHandle.restype = wintypes.BOOL
        kernel32.TerminateProcess.argtypes = [wintypes.HANDLE, wintypes.UINT]
        kernel32.TerminateProcess.restype = wintypes.BOOL
        # PROCESS_TERMINATE | SYNCHRONIZE(与 _bind_tree 注释同源:只申请用得到的两项)
        handle = kernel32.OpenProcess(0x0001 | 0x00100000, False, pid)
        if not handle:
            return False
        try:
            if _windows_process_created_from_handle(handle) != pid_created:
                return False
            if kernel32.WaitForSingleObject(handle, 0) == 0:
                return True
            if not kernel32.TerminateProcess(handle, 1):
                return False
            return kernel32.WaitForSingleObject(handle, int(STOP_KILL_WAIT_S * 1000)) == 0
        finally:
            kernel32.CloseHandle(handle)
    except Exception:
        return False


_ENGINE_WATCHDOG_CODE = rf'''
import os, signal, sys, time
engine_pid, parent_pid = int(sys.argv[1]), int(sys.argv[2])
log_path = sys.argv[3] if len(sys.argv) > 3 else ""
engine_created = int(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[4] else None
parent_created = int(sys.argv[5]) if len(sys.argv) > 5 and sys.argv[5] else None
{_WINDOWS_CTRL_C_SOURCE}
if os.name == "nt":
    import ctypes
    from ctypes import wintypes
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel32.WaitForSingleObject.restype = wintypes.DWORD
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL

    def _alive(pid, created):
        handle, current = _open_created(kernel32, pid)
        if not handle:
            return False
        try:
            return current == created and kernel32.WaitForSingleObject(handle, 0) == 258
        finally:
            kernel32.CloseHandle(handle)

    def _retry_pending(identities):
        pending = list(dict.fromkeys(identities))
        unresolved = False
        deadline = time.monotonic() + {STOP_TERM_WAIT_S}
        while pending and time.monotonic() < deadline:
            for pid, created in list(pending):
                if not _alive(pid, created):
                    continue
                captured = []
                state = dict()
                try:
                    _send_ctrl_c(pid, None, pid_created=created,
                                 descendant_identities=captured, state=state)
                except OSError:
                    pass
                pending.extend(item for item in captured if item not in pending)
                if not state.get("tree_bound") and _alive(pid, created):
                    unresolved = True
            pending = [item for item in pending if _alive(*item)]
            if pending:
                time.sleep(min(0.2, max(0.0, deadline - time.monotonic())))
        return not pending and not unresolved, pending, unresolved

    parent_handle = kernel32.OpenProcess(0x00101000, False, parent_pid)
    engine_handle = kernel32.OpenProcess(0x00101000, False, engine_pid)
    try:
        if (not parent_handle or not engine_handle or engine_created is None
                or parent_created is None):
            sys.exit(0)
        if _created_from_handle(kernel32, engine_handle) != engine_created:
            sys.exit(0)
        if _created_from_handle(kernel32, parent_handle) != parent_created:
            sys.exit(0)
        pending = dict()
        tree_unresolved = False
        while True:
            time.sleep({ENGINE_WATCHDOG_INTERVAL_S})
            engine_wait = kernel32.WaitForSingleObject(engine_handle, 0)
            if engine_wait == 0:
                stopped, _remaining, retry_unresolved = _retry_pending(list(pending.items()))
                unresolved = tree_unresolved or retry_unresolved
                if log_path:
                    try:
                        with open(log_path, "a", encoding="utf-8") as log:
                            outcome = "已优雅停止" if stopped and not unresolved else "后代优雅停止未完成,保留进程供诊断"
                            log.write(f"[watchdog] 引擎(pid {{engine_pid}})先退出,后代: {{outcome}}\n")
                    except OSError:
                        pass
                sys.exit(0)
            if engine_wait != 258:
                sys.exit(0)
            try:
                pending.update(_descendants(engine_pid, engine_created))
                tree_unresolved = False
            except OSError:
                tree_unresolved = True
            if kernel32.WaitForSingleObject(parent_handle, 0) == 0:
                captured = []
                state = dict()
                stopped = _send_ctrl_c(engine_pid, {STOP_TERM_WAIT_S},
                                       pid_created=engine_created, process_handle=engine_handle,
                                       descendant_identities=captured, state=state)
                pending.update(captured)
                if not stopped:
                    stopped, _remaining, retry_unresolved = _retry_pending(list(pending.items()))
                    tree_unresolved = tree_unresolved or retry_unresolved or not state.get("tree_bound", False)
                if log_path:
                    try:
                        with open(log_path, "a", encoding="utf-8") as log:
                            outcome = "已优雅停止" if stopped and not tree_unresolved else "优雅停止失败,保留进程与锁供诊断"
                            log.write(f"[watchdog] 父进程(pid {{parent_pid}})已退出,引擎(pid {{engine_pid}}): {{outcome}}\n")
                    except OSError:
                        pass
                sys.exit(0)
    finally:
        if parent_handle:
            kernel32.CloseHandle(parent_handle)
        if engine_handle:
            kernel32.CloseHandle(engine_handle)
    sys.exit(0)
while True:
    time.sleep({ENGINE_WATCHDOG_INTERVAL_S})
    try:
        os.kill(engine_pid, 0)
    except OSError:
        sys.exit(0)  # 引擎已退(正常 stop/自亡),看门狗静默离场
    if os.getppid() != parent_pid:
        try:
            os.killpg(os.getpgid(engine_pid), signal.SIGKILL)
        except OSError:
            pass
        if log_path:
            try:
                with open(log_path, "a", encoding="utf-8") as log:
                    log.write(f"[watchdog] 父进程(pid {{parent_pid}})已退出,回收引擎进程组 {{engine_pid}}\n")
            except OSError:
                pass
        sys.exit(0)
'''

# ComfyUI extra_model_paths.yaml 的标准目录键(modelsDir 指向现有库用)
_MODEL_FOLDER_KEYS = (
    "checkpoints", "configs", "loras", "vae", "clip", "unet", "clip_vision",
    "style_models", "embeddings", "controlnet", "gligen", "upscale_models",
    "hypernetworks", "photomaker", "ipadapter",
    # 09-08 实弹补修:krea/flux 系权重住 diffusion_models,文本编码器住
    # text_encoders(现代 ComfyUI 主力目录);缺这两个键=UNETLoader/CLIPLoader
    # 看不见现有库的自托管权重,接管模式形同虚设。
    "diffusion_models", "text_encoders",
    # 09-20 翻唱线补修:SheetSage2 记谱权重住 audio_encoders(AudioEncoderLoader 经
    # folder_paths["audio_encoders"] 解析);缺该键=翻唱工作流 /prompt 校验即拒
    # (权重文件在引擎家 models/audio_encoders 已就位也照拒)。
    "audio_encoders",
    # 10-02 一条龙实弹补修:SeedVR2 放大权重住 seedvr2(SeedVR2LoadDiTModel/
    # SeedVR2LoadVAEModel 经该 folder_paths 键解析);缺该键=/prompt 校验即拒
    # (实弹实证:家级已就位的 seedvr2_7b_sharp_fp8_e4m3fn.safetensors 被 value_not_in_list 拒)。
    "seedvr2",
    # 12-17 补:引擎 folder_paths.py 登记的核心目录键此前只映射了一部分,受管模型目录里
    # 已有文件的这些分目录引擎看不见(实弹:MoGe 3 权重放进 models/geometry_estimation
    # 后 LoadMoGeModel 的下拉清单仍为空,/prompt 校验即拒)。同时立根因修——
    # _write_extra_model_paths 现读引擎源码补全(见 _engine_model_folder_keys),以后
    # ComfyUI 新增类别不必再改这里;这十个留作读不到引擎源码时的底线。
    "background_removal", "classifiers", "detection", "diffusers", "frame_interpolation",
    "geometry_estimation", "latent_upscale_models", "model_patches", "optical_flow", "vae_approx",
)

# 引擎 folder_paths.py 里也用 folder_names_and_paths 登记、但不是模型权重库的键——不映射。
_NON_MODEL_FOLDER_KEYS = frozenset({"custom_nodes", "datasets"})


def _engine_model_folder_keys() -> tuple[str, ...]:
    """从引擎自己的 folder_paths.py 读出它登记的全部模型目录键。

    手工键表 _MODEL_FOLDER_KEYS 四次都是权重就位、/prompt 拒单之后才补(09-08、09-20、
    10-02、12-17)。这里按引擎源码现读,以后 ComfyUI 新增权重类别自动跟进;读不到源码
    (测试夹具、布局变体)时返回空元组,退回手工键表。
    """
    src = cm.engine_source_dir() / "folder_paths.py"
    try:
        text = src.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ()
    found = set(re.findall(r'folder_names_and_paths\["([a-z_0-9]+)"\]', text))
    return tuple(sorted(found - _NON_MODEL_FOLDER_KEYS))


class EngineOpError(Exception):
    """大白话操作失败(给前端直接展示)。"""


class EngineRetireRefused(EngineOpError):
    """停旧前的队列闸拒了(1231:队列忙,或读不到队列且实例已不在冷启动窗内),本次不停旧。

    五个停旧路口(start_sync 三处、restart() 两处)的闸都抛它;`update_config` 靠它把「配置已保存但没重启」
    与别的失败分开,其余调用方按 EngineOpError 处理不变。
    """


# ── job 框架(engine/plugin 共用;照 download_model.py 的进度范式) ─────
# 终态 job 保留窗(10-29 T10③/G16):complete/error 后 30 分钟,registry 惰性
# 淘汰(get 时过期即清+返回 None)——videos b64 可达 MB 级,长跑 sidecar 不让
# registry 无上限常驻线性涨内存;running 态永不淘汰。
JOB_RETENTION_S = 30 * 60


class JobRegistry:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, dict] = {}

    def create(self, kind: str, message: str = "排队中", *, mode: str | None = None, origin_host: str | None = None) -> str:
        job_id = uuid.uuid4().hex[:12]
        with self._lock:
            self._jobs[job_id] = {
                "id": job_id, "kind": kind, "status": "running", "progress": 0,
                "step": "queued", "message": message, "error": None, "result": None,
                "tail": [], "createdAt": int(time.time() * 1000), "updatedAt": int(time.time() * 1000),
            }
            if mode is not None:
                self._jobs[job_id].update(mode=mode, origin_host=origin_host)
        return job_id

    def update(self, job_id: str, *, progress: int | None = None, step: str | None = None,
               message: str | None = None, error: str | None = None, result=None,
               tail_line: str | None = None, complete: bool = True) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            if progress is not None:
                job["progress"] = max(0, min(100, int(progress)))
            if step is not None:
                job["step"] = step
            if message is not None:
                job["message"] = message
            if error is not None:
                job["error"] = error
                job["status"] = "error"
            if result is not None:
                job["result"] = result
                # Accepted engine metadata is visible while history still runs.
                if complete:
                    job["status"] = "complete"
                    job["progress"] = 100
            if tail_line is not None:
                job["tail"] = (job["tail"] + [tail_line])[-30:]
            job["updatedAt"] = int(time.time() * 1000)

    def get(self, job_id: str) -> dict | None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return None
            # 惰性淘汰(10-29 T10③/G16):终态(complete/error)超保留窗即摘除
            # 并返回 None;running 态不受影响。updatedAt=墙钟毫秒(见 create/update)。
            if (
                job["status"] in ("complete", "error")
                and (time.time() * 1000 - job["updatedAt"]) >= JOB_RETENTION_S * 1000
            ):
                del self._jobs[job_id]
                return None
            return dict(job)

    def active_of(self, kind: str) -> dict | None:
        """该类别当前仍在跑的 job(状态机判定用;返回副本)。"""
        with self._lock:
            for job in self._jobs.values():
                if job["kind"] == kind and job["status"] == "running":
                    return dict(job)
        return None

    def start(self, job_id: str, target) -> None:
        def _wrapped() -> None:
            try:
                target(job_id)
            except EngineOpError as exc:  # 1231:大白话操作失败原样落 job(与 _restart_job、同步路由同一口径),不冠「内部错误」
                self.update(job_id, error=str(exc))
            except Exception as exc:  # 兜底:job 目标函数自身未消化的异常
                self.update(job_id, error=f"内部错误: {exc}")

        threading.Thread(target=_wrapped, daemon=True, name=f"comfy-job-{job_id}").start()


jobs = JobRegistry()


# ── 纯函数(单测覆盖) ─────────────────────────────────────────────
_TAG_LINE_RE = re.compile(r"^refs/tags/(v?\d+(?:\.\d+)*)$")
_VERSION_RE = re.compile(r"\d+")


def parse_release_tags(ls_remote_lines: list[str]) -> list[tuple[tuple[int, ...], str]]:
    """从 `git ls-remote --tags` 输出提取纯数字版本 tag(v0.9.2 风格)。

    剥离 `^{}` 附注标签行与 -rc/-beta 等后缀 tag,按版本元组升序返回。
    """
    parsed: list[tuple[tuple[int, ...], str]] = []
    for line in ls_remote_lines:
        parts = line.split("\t")
        if len(parts) != 2:
            continue
        ref, tag = parts[1].strip(), parts[1].strip().removeprefix("refs/tags/")
        match = _TAG_LINE_RE.match(ref)
        if not match:
            continue
        version = tuple(int(n) for n in _VERSION_RE.findall(match.group(1)))
        if version:
            parsed.append((version, tag))
    return sorted(parsed)


def pick_latest_release(ls_remote_lines: list[str]) -> str | None:
    tags = parse_release_tags(ls_remote_lines)
    return tags[-1][1] if tags else None


def _version_tuple(version: str) -> tuple[int, ...] | None:
    """版本串 → 可比较元组(解析失败=None)。"""
    nums = _VERSION_RE.findall(version or "")
    return tuple(int(n) for n in nums) if nums else None


def _is_upgrade(latest: str | None, current: str | None) -> bool:
    """1114 降级横幅根修:仅 latest 语义版本 > current 才算可更新。
    装机钉在较新 master(0.45.2)而远端最新 release tag 较旧(0.44.2)时,
    旧 != 口径会报「可更新到 0.44.2」降级提示;改方向比较后=不是更新。"""
    if not latest or not current:
        return False
    latest_v, current_v = _version_tuple(latest), _version_tuple(current)
    if latest_v is None or current_v is None:
        return latest != current  # 解析不动(非语义版本串)回落旧差分口径
    return latest_v > current_v


_SHA_RE = re.compile(r"^[0-9a-f]{40}$")


def _is_commit_sha(ref: str) -> bool:
    return bool(_SHA_RE.match(ref))


def allocate_port(occupied: set[int], start: int = PORT_RANGE_START, end: int = PORT_RANGE_END) -> int | None:
    """17xxx 段顺序探测:跳过已占端口(含 17598 被占场景)与保留段位,取第一个空闲。"""
    for port in range(start, end + 1):
        if port in RESERVED_PORTS or port in occupied:
            continue
        return port
    return None


def parse_launch_args_string(args_string: str) -> dict:
    """解析启动参数串(shlex;引号不平衡=语法错抛 EngineOpError)。

    提取并消费 --port/--listen(含 `--flag=value` 等价形)到规范位;其余 flag 原样透传
    (09-10 全盘照 Desktop:串=唯一真源,语义错误不在此拦,引擎自会报错走 error 态)。
    """
    if "\\" in args_string:
        # 1111 Win 修复:Windows 路径原生反斜杠(manifest --output-directory E:\IP\...),
        # 归一为正斜杠(Python/子进程双平台同语义)而非拒收——归一后 shlex 转义歧义
        # 随之消失;纯转义攻击面(把 \ 当 shlex 转义符吃字符)同步消解。
        args_string = args_string.replace("\\", "/")
    try:
        tokens = shlex.split(args_string or "")
    except ValueError as exc:
        raise EngineOpError(f"启动参数无法解析:{exc};请检查引号是否成对") from exc
    for token in tokens:
        if any(ch.isspace() or unicodedata.category(ch).startswith("C") for ch in token):
            raise EngineOpError(
                "启动参数包含全角空格等非常规空白或控制字符;请换成普通空格分隔")

    port: int | None = None
    listen: str | None = None
    flags: list[str] = []

    def _port_value(value: str) -> int:
        if not re.fullmatch(r"[0-9]+", value) or not (1 <= int(value) <= 65535):
            raise EngineOpError(f"--port 取值无效:{value}(须为 1-65535 端口号)")
        return int(value)

    index = 0
    while index < len(tokens):
        token = tokens[index]
        if token == "--port":
            index += 1
            if index >= len(tokens):
                raise EngineOpError("--port 缺少取值")
            port = _port_value(tokens[index])
        elif token.startswith("--port="):
            port = _port_value(token[len("--port="):])
        elif token == "--listen":
            index += 1
            if index >= len(tokens):
                raise EngineOpError("--listen 缺少取值")
            listen = tokens[index]
        elif token.startswith("--listen="):
            listen = token[len("--listen="):]
        else:
            flags.append(token)
        index += 1
    return {"flags": flags, "port": port, "listen": listen}


def resolve_launch_port(args_string: str, recorded: int | None, policy: str) -> int:
    """启动端口决议(深审 C1 抽出可测):用户串 --port 优先(被占按 fail/顺延策略);
    否则账本口(被占顺延);都没有则分配。调用方负责把结果回写账本。"""
    parsed = parse_launch_args_string(args_string)
    if parsed["port"]:
        user_port = parsed["port"]
        if _port_bindable(user_port):
            return user_port
        if policy == "fail":
            raise EngineOpError(
                f"启动参数指定的端口 {user_port} 已被占用;可改用其他端口,或把端口冲突策略设为「自动顺延」")
        return find_free_port()
    if recorded and not _port_bindable(recorded):
        return find_free_port()
    return recorded or find_free_port()


COMFY_API_BASE_FLAG = "--comfy-api-base"
# 云端收编二轮(09-10 用户纠偏):不 disable 云端节点——OpenAI/Anthropic/LTX
# 全量生态保留;官方 --comfy-api-base 把 comfy.org 代理整体改指漫影网关。
# env 由 electron main 注入(产品常量),未配置=零干预,行为与上游一致。
MANAGED_COMFY_API_BASE_ENV = "MYSTUDIO_COMFY_API_BASE"


def managed_comfy_api_base() -> str | None:
    return (os.environ.get(MANAGED_COMFY_API_BASE_ENV) or "").strip() or None


# --listen 地址白名单(0924 安全收口 M4 立;1029 用户裁定修订;1029 二次收口):
# ComfyUI 引擎是公开 API 服务,0.0.0.0 属「对局域网显式授权」——须 manifest
# engine.allowLanListen=true(设置页「允许局域网访问」开关)才放行,缺省
# fail-closed;127.0.0.1/localhost 恒放行;具体 IP/:: 恒拒绝。
# 后端 py(sidecar 17595 系)恒本机回环不在此列。engine_task.py 开机自启路径
# 自带 LAN 语义(1029 双机互调基建),不经本闸。
LISTEN_LOOPBACK_ADDRESSES = frozenset({"127.0.0.1", "localhost"})
LISTEN_LAN_WILDCARD = "0.0.0.0"
LISTEN_ALLOWED_ADDRESSES = LISTEN_LOOPBACK_ADDRESSES | {LISTEN_LAN_WILDCARD}
# 兼容别名(0924-1029 间外部语义名)
LISTEN_LOOPBACK_WHITELIST = LISTEN_ALLOWED_ADDRESSES


def build_launch_args(
    args_string: str,
    port: int,
    script: str = "main.py",
    input_dir: str | None = None,
    output_dir: str | None = None,
    allow_lan: bool = False,
) -> list[str]:
    """启动参数串 → 实际 argv(Desktop 式:串=唯一真源)。

    --listen 未写补托管默认 127.0.0.1;已写则须命中地址白名单,其中 0.0.0.0
    另须 allow_lan=True(manifest engine.allowLanListen=设置页「允许局域网访问」
    开关,缺省 fail-closed;1029 双机互调须显式开启);具体 IP/:: 恒抛
    EngineOpError;--port 一律用调用方传入的决议口
    (resolve_launch_port 已消费串口:空闲即串口,被占按策略顺延)。此处若再
    让串口压决议口,引擎实际口与账本/健康检查口分叉——09-11 实弹红条根因
    (账本记顺延口 17000、引擎实际绑串口 17598,健康检查两头不挨)。
    用户串中未消费完的其余 flag 原样追加。
    MYSTUDIO_COMFY_API_BASE 配置时叠加官方 --comfy-api-base(用户串已写
    则尊重用户,两种写法都识别不重复)。
    输入/输出目录(manifest 键托管)追加官方 --input-directory/--output-directory;
    追加在用户串之后 = argparse 后写胜出 = 托管位权威(存储卡是这两项的
    结构化编辑器;用户串手写同款 flag 也以存储卡配置为准)。
    """
    parsed = parse_launch_args_string(args_string)
    listen = parsed["listen"]
    if listen is not None and listen not in LISTEN_ALLOWED_ADDRESSES:
        raise EngineOpError(
            f"--listen 取值被拒绝:{listen}(仅允许 127.0.0.1/localhost/0.0.0.0;"
            "1029 裁定引擎端口可对局域网开放;具体 IP/:: 等取值仍禁)"
        )
    if listen == LISTEN_LAN_WILDCARD and not allow_lan:
        raise EngineOpError(
            "--listen 0.0.0.0 需先在「设置 → 引擎 → 启动参数」开启"
            "「允许局域网访问」开关(引擎为公开 API 服务,对局域网开放属显式授权;"
            "1029 双机互调场景请开启本开关后重启引擎)"
        )
    args = [script]
    args += ["--listen", listen or "127.0.0.1"]
    args += ["--port", str(port)]
    args += parsed["flags"]
    if not any(token == COMFY_API_BASE_FLAG or token.startswith(COMFY_API_BASE_FLAG + "=")
               for token in args):
        base = managed_comfy_api_base()
        if base:
            args += [COMFY_API_BASE_FLAG, base]
    if input_dir:
        args += ["--input-directory", input_dir]
    if output_dir:
        args += ["--output-directory", output_dir]
    return args


def diff_node_sets(before: set[str], after: set[str]) -> dict:
    """object_info 前后差分(插件安装「新增 N 个节点」成功口径)。"""
    added = sorted(after - before)
    removed = sorted(before - after)
    return {"added": added, "removed": removed, "addedCount": len(added), "removedCount": len(removed)}


_IMPORT_FAILED_RE = re.compile(r"\(IMPORT FAILED\):\s*(\S+)")
_CANNOT_IMPORT_RE = re.compile(r"Cannot import (\S*custom_nodes/\S+) module for custom nodes")


def collect_import_failures(log_text: str) -> list[dict]:
    """从引擎日志收集 custom_nodes 加载失败(更新链第 5 步插件兼容性点名)。

    兼容两种格式:0.3x 的 `(IMPORT FAILED): /path/custom_nodes/xxx` 与旧式
    `Cannot import /path/custom_nodes/xxx module for custom nodes: ...`。
    """
    seen: set[str] = set()
    failures: list[dict] = []
    for line in log_text.splitlines():
        hit = _IMPORT_FAILED_RE.search(line) or _CANNOT_IMPORT_RE.search(line)
        if not hit:
            continue
        raw = hit.group(1).rstrip(":")
        plugin = raw.rstrip("/").split("custom_nodes/")[-1].split("/")[0]
        if not plugin or plugin in seen:
            continue
        seen.add(plugin)
        failures.append({"plugin": plugin, "detail": line.strip()[:300]})
    return failures


# ── subprocess 辅助(绝对路径 + 显式 cwd,防漂移坑) ────────────────
# 镜像线路子进程 env 全量摘除的代理键(09-24):http(s)/all/ftp 四族大小写
# + no_proxy——镜像路线下子进程唯一网络对端就是镜像域,代理变量毫无用处,
# 且今晚事故模式恰是「代理 env 在场=全进 Clash(30-60KB/s)」,整体摘净
# (连 Electron 父进程继承的 Clash 变量也一并剥掉)最无歧义。
_PROXY_ENV_STRIP_KEYS = frozenset({
    "http_proxy", "https_proxy", "all_proxy", "ftp_proxy",
    "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "FTP_PROXY",
    "no_proxy", "NO_PROXY",
})


def _run(argv: list[str], cwd: Path | None = None, timeout: float = 600.0,
         on_line=None, *, strip_proxy_env: bool = False) -> str:
    """跑 git/pip(唯一交互面;绝不 shell=True),逐行回调输出。

    看门狗计时器兜底:pip 静默下载期间 readline 无输出,行内 deadline 检查
    会失灵,由 Timer 强杀后经退出码路径报大白话超时。
    出站网络(git/pip)探测到本机代理则注入代理环境变量(09-19 根修:
    GitHub/PyPI 直连不通时插件更新链整条报错;no_proxy 钉死本机回环,
    引擎 127.0.0.1 调用不受影响)。
    strip_proxy_env=True(09-24 镜像线路专用):不注入代理,反而把继承
    env 里的代理键全量摘净(_PROXY_ENV_STRIP_KEYS);默认 False=09-19
    行为一字不动。
    """
    proxy_env = _proxy_subprocess_env()
    if strip_proxy_env:
        env = {k: v for k, v in os.environ.items() if k not in _PROXY_ENV_STRIP_KEYS}
    else:
        env = {**os.environ, **proxy_env} if proxy_env else None
    proc = subprocess.Popen(
        [str(a) for a in argv], cwd=str(cwd) if cwd else None,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1,
        env=env,
    )
    timed_out = {"hit": False}

    def _kill_on_timeout() -> None:
        timed_out["hit"] = True
        proc.kill()

    timer = threading.Timer(timeout, _kill_on_timeout)
    timer.daemon = True
    timer.start()
    lines: list[str] = []
    try:
        assert proc.stdout is not None
        for line in proc.stdout:
            line = line.rstrip("\n")
            lines.append(line)
            if on_line:
                on_line(line)
        code = proc.wait(timeout=60.0)
    finally:
        timer.cancel()
    output = "\n".join(lines)
    if timed_out["hit"]:
        raise EngineOpError(f"命令超时({timeout:.0f} 秒): {argv[0]} — 网络太慢或源不可达,请检查网络后重试")
    if code != 0:
        raise EngineOpError(f"命令失败({argv[0]},退出码 {code}): {output[-500:]}")
    return output


def _git(argv: list[str], cwd: Path | None = None, timeout: float = 600.0, on_line=None) -> str:
    return _run(["git", *argv], cwd=cwd, timeout=timeout, on_line=on_line)


def _pip(argv: list[str], timeout: float = 3600.0, on_line=None) -> str:
    """pip 子进程唯一交互面(安装/更新/回退/复位/迁移/插件链 9 个调用点共用;签名恒稳)。

    下载前测速择路(09-24 根修):argv[0]=='install' 才探——uninstall 零网络
    不白探(未来引入其它需网络子命令如 download 须同步扩此门控)。选中
    镜像线(或代理在场时的官方直连 strip 线)→ -i 改写 + 子进程 env 摘净
    代理(_run strip_proxy_env=True);实弹失败(退出码非 0/超时,含镜像
    滞后缺新版——09-24 实测阿里 simple 页落后官方一个版本)→ 作废缓存 +
    按现行「官方源+代理」原路完整重试一次,再败 EngineOpError 原样冒泡
    (现行大白话语义不变)。route 为 None/现行线(is_fallback)→ 现行
    路径逐字不变。requirementsHash 未变时上游整段不调 _pip,结构上不可能
    白测速。
    """
    if argv and argv[0] == "install":
        route = pick_pip_route()
        if route is not None and not route.is_fallback:
            mirror_argv = [argv[0], "-i", route.index_url, *argv[1:]]
            try:
                return _run([*cm.venv_pip(), *mirror_argv], cwd=cm.comfy_home(),
                            timeout=timeout, on_line=on_line, strip_proxy_env=True)
            except EngineOpError:
                invalidate_pip_route()  # 缓存作废:下一轮 _pip 重探自愈
    return _run([*cm.venv_pip(), *argv], cwd=cm.comfy_home(), timeout=timeout, on_line=on_line)


def _get_json(url: str, timeout: float = 5.0):
    req = request.Request(url, headers={"User-Agent": "MYStudio-comfy-host/1.0"})
    with urlopen_outbound(req, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


# ── 出站网络代理(09-19 根修;实现在 common/net_outbound.py,五条模型下载线共用)──
# 实弹:GitHub 直连超时(git pull 卡 25% 十分钟后报错),本机常驻代理
# (Clash 系,常见 HTTP 本机代理端口一族)1.5s 可达。侧车的 git/pip/市场 API
# 此前全部裸直连。策略=探测制:候选端口在监听 → 出站全走它;都不在 → 直连,
# 零影响。MYSTUDIO_OUTBOUND_PROXY 显式覆盖(空串=强制直连);结果短缓存。
from common.net_outbound import (  # noqa: E402(放此处贴近使用点;common 零依赖可安全早导入)
    outbound_proxy_url,
    urlopen_outbound,
)
from common.net_speed import (  # noqa: E402(同上;测试打 em 命名空间模块级名,守 house 规矩)
    invalidate_pip_route,
    pick_pip_route,
    pip_route_note,
)


def _proxy_subprocess_env() -> dict[str, str] | None:
    """git/pip 子进程的代理环境变量;无代理返回 None(继承侧车原环境)。

    读模块级 outbound_proxy_url(而非 common 内部直连)——单测在 em 命名空间
    打桩探测结果,保持 patch 点稳定。
    """
    url = outbound_proxy_url()
    if not url:
        return None
    return {
        "http_proxy": url, "https_proxy": url, "all_proxy": url,
        "HTTP_PROXY": url, "HTTPS_PROXY": url, "ALL_PROXY": url,
        # 引擎本机回环(127.0.0.1:17xxx)绝不走代理
        "no_proxy": "127.0.0.1,localhost", "NO_PROXY": "127.0.0.1,localhost",
    }


def _port_bindable(port: int) -> bool:
    """探测口可绑性,语义与引擎实际绑口对齐(1006 漂移定谳)。

    引擎侧 aiohttp TCPSite → asyncio create_server 在 POSIX 默认带
    SO_REUSEADDR 绑口(venv Python 3.12 实读 base_events),刚死引擎残留的
    TIME_WAIT(macOS 2×MSL=30s,内核持有、与进程无关)挡不住引擎绑回原口;
    探测若不带 REUSEADDR 会把该窗口误判「被占」→ find_free_port 无谓顺延
    → 端口漂移(实测实录 17000↔17001 摇摆,每次会话重启都换 origin)。
    REUSEADDR 只放行 TIME_WAIT 残留;活监听者仍 EADDRINUSE(本机实验证,
    双引擎不可能漏判)。Windows 的 REUSEADDR 语义相反(允许双绑活口),
    仅 POSIX 设置。
    """
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        if os.name == "posix":
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def find_free_port() -> int:
    """实测探测(含 17598 被占的并存场景);全段被占属极端情况,直接报大白话。"""
    for port in range(PORT_RANGE_START, PORT_RANGE_END + 1):
        if port in RESERVED_PORTS:
            continue
        if _port_bindable(port):
            return port
    raise EngineOpError("17000-17999 端口段全被占用,无法为 ComfyUI 引擎分配端口")


def _check_disk_space(required_gb: float = INSTALL_REQUIRED_GB) -> None:
    target = cm.comfy_home()
    probe = target
    while not probe.exists():
        if probe.parent == probe:
            break
        probe = probe.parent
    free_gb = shutil.disk_usage(probe).free / 1024 ** 3
    if free_gb < required_gb:
        raise EngineOpError(f"磁盘空间不足:安装 ComfyUI 引擎至少需要 {required_gb:.0f} GB,当前仅剩 {free_gb:.1f} GB")



def seed_engine_input_samples(src_dir: Path | None = None, dst_dir: Path | None = None) -> list[str]:
    """随包样例图种子:input_seed/* → 引擎家 input(幂等,可测)。

    1003 立(用户令「项目全是中国的」):官方模板样例图(外国人物)从不在仓库、
    新装机本就缺失;edit 工作流默认槽位引用道劫域样例(daojie-char/ref-1003),
    由本通道随包装机落位。存在且同字节数=已种跳过;不同=覆盖(源升级)。"""
    src = src_dir if src_dir is not None else Path(__file__).resolve().parent / "input_seed"
    dst = dst_dir if dst_dir is not None else cm.comfy_home() / "input"
    seeded: list[str] = []
    if not src.is_dir():
        return seeded
    dst.mkdir(parents=True, exist_ok=True)
    for item in sorted(src.iterdir()):
        if not item.is_file():
            continue
        target = dst / item.name
        if target.exists() and target.stat().st_size == item.stat().st_size:
            continue
        shutil.copy2(item, target)
        seeded.append(item.name)
    return seeded

def _write_extra_model_paths(models_dir: Path) -> None:
    """modelsDir → ComfyUI/extra_model_paths.yaml(指向现有模型库免重下)。

    纯配置数据文件(非代码),ComfyUI 官方机制;默认也指 <comfyui>/models,
    因为我们的隔离布局里 models 与源码目录是兄弟目录。
    """
    models_dir.mkdir(parents=True, exist_ok=True)
    lines = ["# MYStudio 自管实例模型目录映射(自动生成,手动改动会被覆盖)"]
    lines.append(f"mystudio:")
    for key in dict.fromkeys(_MODEL_FOLDER_KEYS + _engine_model_folder_keys()):
        lines.append(f"    {key}: {models_dir / key}/")
    target = cm.engine_source_dir() / "extra_model_paths.yaml"
    target.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _spawn_engine_watchdog(proc: subprocess.Popen, log_path: Path) -> None:
    """sidecar 死亡后回收引擎;POSIX 独立会话,Windows 隐藏无窗口进程。"""
    try:
        spawn_kwargs = {"creationflags": 0x08000000} if os.name == "nt" else {"start_new_session": True}
        expected_created = getattr(proc, "_mystudio_pid_created", None)
        expected_parent_created = (
            _windows_process_created(os.getpid()) if os.name == "nt" else None
        )
        subprocess.Popen(
            [sys.executable, "-c", _ENGINE_WATCHDOG_CODE,
             str(proc.pid), str(os.getpid()), str(log_path),
             str(expected_created) if isinstance(expected_created, int) else "",
             str(expected_parent_created) if isinstance(expected_parent_created, int) else ""],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            **spawn_kwargs,
        )
    except OSError as exc:
        print(f"[image-sidecar] comfy-engine: 看门狗拉起失败({exc}),引擎启动不受影响", flush=True)


def _stop_engine_proc(proc) -> bool | None:
    """停引擎:POSIX 保留整组升级策略;Windows 只请求 Ctrl-C,不升级硬杀。"""
    if os.name == "nt":
        pending = list(getattr(proc, "_mystudio_pending_descendants", ()))
        unresolved = bool(getattr(proc, "_mystudio_stop_unresolved", False))
        # "没快照到" 与 "快照到但没有子孙" 是两种状态:前者不能当作已收干净。
        tree_bound = bool(getattr(proc, "_mystudio_tree_bound", False)) or bool(pending)
        poll = getattr(proc, "poll", None)
        root_alive = poll() is None if callable(poll) else True
        if root_alive:
            pid = getattr(proc, "pid", None)
            pending = []
            state: dict = {}
            try:
                stopped = isinstance(pid, int) and pid > 0 and _windows_send_ctrl_c(
                    pid,
                    pid_created=getattr(proc, "_mystudio_pid_created", None),
                    process_handle=getattr(proc, "_handle", None),
                    descendant_identities=pending,
                    state=state,
                )
            except OSError:
                stopped = False
            tree_bound = bool(state.get("tree_bound", False))
            stopped = bool(stopped) and tree_bound
            unresolved = not tree_bound
        elif pending:
            tree_bound = True
            pending_stopped, pending, retry_unresolved = _windows_retry_pending_descendants(pending)
            stopped = pending_stopped and not unresolved and not retry_unresolved
        else:
            unresolved = unresolved or not tree_bound
            stopped = tree_bound and not unresolved
        proc._mystudio_tree_bound = tree_bound
        proc._mystudio_pending_descendants = pending
        proc._mystudio_stop_unresolved = unresolved
        wait = getattr(proc, "wait", None)
        if callable(wait):
            try:
                wait(timeout=STOP_TERM_WAIT_S if stopped else 0)
            except subprocess.TimeoutExpired:
                stopped = False
        return stopped

    def _signal(sig: int) -> None:
        pid = getattr(proc, "pid", None)
        if isinstance(pid, int) and pid > 0:
            try:
                pgid = os.getpgid(pid)
            except OSError:
                pgid = None
            # 只有组长(我们 spawn 的会话首进程)才整组打;非组长(理论上
            # 不该出现,旧版 spawn 的存量进程)整组打会波及同组无关进程。
            if pgid == pid:
                try:
                    os.killpg(pgid, sig)
                    return
                except OSError:
                    pass
        if sig == signal.SIGKILL:
            proc.kill()
        else:
            proc.terminate()

    _signal(signal.SIGTERM)
    try:
        proc.wait(timeout=STOP_TERM_WAIT_S)
        return
    except subprocess.TimeoutExpired:
        pass
    _signal(signal.SIGKILL)
    try:
        proc.wait(timeout=STOP_KILL_WAIT_S)
    except subprocess.TimeoutExpired:
        pass  # 连 SIGKILL 都收不回(不可中断睡眠):stopped 如实报 False


# ── 0928 令牌链根修(环b 自愈配套):停掉不归本管理器管的孤儿引擎 ──────
# 收编核验发现令牌失配的孤儿(keeper/终端无令牌拉起,env 存活期不可变),
# 须「先停旧再启新」(单引擎纪律)。孤儿没有 Popen 句柄,按端口找监听者 pid。

def _port_listener_pids(port: int) -> list[int]:
    """端口监听者 pid 清表(best-effort):POSIX 走 lsof,Windows 走 netstat 解析。

    异常/无工具=空表——调用方以「找不到监听者」如实放弃自愈,绝不盲启第二台
    引擎。只认 LISTEN 态,排除 TIME_WAIT 等残留套接字。
    """
    try:
        if os.name == "nt":
            out = subprocess.run(["netstat", "-ano", "-p", "TCP"],
                                 capture_output=True, text=True, timeout=5.0).stdout or ""
            pids: set[int] = set()
            for line in out.splitlines():
                parts = line.split()
                if (len(parts) >= 5 and parts[0] == "TCP" and parts[3] == "LISTENING"
                        and parts[1].rsplit(":", 1)[-1] == str(port)):
                    try:
                        pids.add(int(parts[4]))
                    except ValueError:
                        continue
            return sorted(pid for pid in pids if pid > 0)
        out = subprocess.run(["lsof", "-nP", f"-tiTCP:{port}", "-sTCP:LISTEN"],
                             capture_output=True, text=True, timeout=5.0).stdout or ""
        return sorted({int(token) for token in out.split() if token.isdigit()})
    except (OSError, ValueError, subprocess.SubprocessError):
        return []


def _parse_lsof_listen_ports(stdout: str) -> list[int]:
    """lsof -F n 的输出 → 监听口号表(去重升序;1231)。只认 n 开头的行,取最后一个冒号后的数字
    (n127.0.0.1:18488、n[::1]:8188 都成立);p/f 行与认不出的行不算。"""
    ports: set[int] = set()
    for line in (stdout or "").splitlines():
        if not line.startswith("n"):
            continue
        try:
            port = int(line.rsplit(":", 1)[-1])
        except ValueError:
            continue
        if port > 0:
            ports.add(port)
    return sorted(ports)


def _parse_netstat_listen_ports(stdout: str, pids) -> list[int]:
    """netstat -ano -p TCP 的输出 → 这些 pid 正在监听的口号表(去重升序;1231)。

    与 _port_listener_pids 同一判法:TCP 行 + LISTENING 态 + 第 5 列是 pid;
    集合外的 pid、非监听态、UDP 行都不算。
    """
    wanted = {pid for pid in pids if isinstance(pid, int) and pid > 0}
    ports: set[int] = set()
    for line in (stdout or "").splitlines():
        parts = line.split()
        if len(parts) < 5 or parts[0] != "TCP" or parts[3] != "LISTENING":
            continue
        try:
            pid, port = int(parts[4]), int(parts[1].rsplit(":", 1)[-1])
        except ValueError:
            continue
        if pid in wanted and port > 0:
            ports.add(port)
    return sorted(ports)


def _pid_listen_ports(pid: int) -> list[int]:
    """某个 pid 正在监听的 TCP 口(去重升序;best-effort:工具缺/超时/异常/非正 pid=空表;1231)。

    停旧前读队列与执行历史用(实例没自称端口时按 pid 找口)。POSIX:lsof 只查本 pid
    (venv 的 python 就是进程本身);Windows:netstat 反向查,pid 集合=本 pid 的进程树——
    实录形态里枚举到的是 venv 启动器,监听口在它带起的真解释器上;树用现成的
    _windows_bound_identities(进程内、不发信)取,绑不上就只查本 pid。
    """
    if not isinstance(pid, int) or pid <= 0:
        return []
    try:
        if os.name == "nt":
            tree = _windows_bound_identities(pid, _windows_process_created(pid)) or {}
            out = subprocess.run(["netstat", "-ano", "-p", "TCP"],
                                 capture_output=True, text=True, timeout=5.0).stdout or ""
            return _parse_netstat_listen_ports(out, set(tree) | {pid})
        out = subprocess.run(["lsof", "-nP", "-a", "-p", str(pid), "-iTCP", "-sTCP:LISTEN", "-F", "n"],
                             capture_output=True, text=True, timeout=5.0).stdout or ""
        return _parse_lsof_listen_ports(out)
    except (OSError, ValueError, subprocess.SubprocessError, TypeError, AttributeError):
        return []


def _queue_counts(payload) -> tuple[int, int] | None:
    """引擎 GET /queue 应答 → (执行中数, 排队数);形状不对=None(拿不到不算空)。"""
    if not isinstance(payload, dict):
        return None
    counts = []
    for key in ("queue_running", "queue_pending"):
        items = payload.get(key)
        if not isinstance(items, list):
            return None
        counts.append(len(items))
    return counts[0], counts[1]


def _history_count(payload) -> int | None:
    """引擎 GET /history 应答里的条数;形状不对=None。清单是 {prompt_id: 记录};
    个别版本裹在 {"History": {...}} 下,两种都认。"""
    if isinstance(payload, dict):
        if set(payload) == {"History"}:
            payload = payload["History"]
        if isinstance(payload, dict):
            return len(payload)
    return None


def _utc_timestamp() -> str:
    """落盘文件名用的 UTC 时间戳(如 20261230T081500123456Z;微秒防同秒撞名)。"""
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S_%fZ")


# ps -o etime= 的形态:[[dd-]hh:]mm:ss(本机实测 00:00 / 12-07:21:43;纯数字,不受 locale 影响)。
_PS_ETIME_RE = re.compile(r"^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$")
_WINDOWS_EPOCH_OFFSET_S = 11_644_473_600  # Windows FILETIME 纪元(1601-01-01)到 Unix 纪元的秒数


def _parse_ps_etime(text: str) -> float | None:
    """ps -o etime= 的一行(进程已运行多久)→ 秒;认不出=None。"""
    match = _PS_ETIME_RE.match((text or "").strip())
    if not match:
        return None
    days, hours, minutes, seconds = (int(part or 0) for part in match.groups())
    return float(days * 86_400 + hours * 3_600 + minutes * 60 + seconds)


def _process_age_seconds(pid: int) -> float | None:
    """进程创建至今的秒数;读不到(进程没了/工具缺/超时/非正 pid)=None(1231)。

    停旧前的队列闸拿它判「实例还在不在冷启动窗内」。Windows 读进程创建时间
    (FILETIME=自 1601 起的 100 纳秒数);POSIX 读 ps 的 etime。
    """
    if not isinstance(pid, int) or pid <= 0:
        return None
    try:
        if os.name == "nt":
            created = _windows_process_created(pid)
            if not created:
                return None
            return max(0.0, time.time() - (created / 10_000_000 - _WINDOWS_EPOCH_OFFSET_S))
        proc = subprocess.run(["ps", "-p", str(pid), "-o", "etime="],
                              capture_output=True, text=True, timeout=5.0)
        if proc.returncode != 0:
            return None
        return _parse_ps_etime(proc.stdout)
    except (OSError, ValueError, subprocess.SubprocessError, TypeError, AttributeError):
        # TypeError/AttributeError 同 _engine_home_processes 的口径(测试替身缺协议方法)。
        return None


def _signal_pid_group(pid: int, sig: int) -> None:
    """对裸 pid 发信号:组长(引擎恒独立会话 spawn=组长)整组打,回退单进程。

    与 _stop_engine_proc 同款防波及纪律:pgid≠pid 时绝不 killpg(旧版存量
    进程理论上可与无关进程同组)。
    """
    try:
        pgid = os.getpgid(pid)
    except OSError:
        pgid = None
    if pgid == pid:
        try:
            os.killpg(pgid, sig)
            return
        except OSError:
            pass
    try:
        os.kill(pid, sig)
    except OSError:
        pass


def _terminate_pids(
    pids: list[int],
    *,
    pid_created: dict[int, int] | None = None,
    state: dict | None = None,
) -> bool:
    """裸 pid 停止:POSIX 保留升级策略;Windows 只做安全 Ctrl-C 并如实回报。"""
    if state is None:
        state = {}
    if os.name == "nt":
        identities: dict[int, int] = {}
        unresolved = False
        tree_bound = bool(state.get("tree_bound", False))
        for pid in pids:
            if not _pid_alive(pid):
                continue
            created = (pid_created or {}).get(pid)
            if created is None:
                created = _windows_process_created(pid)
            if created is None or not _pid_alive(pid, created):
                unresolved = True
                continue
            identities[pid] = created
        pending = list(identities.items())
        deadline = time.monotonic() + STOP_TERM_WAIT_S
        for pid, created in identities.items():
            captured: list[tuple[int, int]] = []
            send_state: dict = {}
            try:
                sent = _windows_send_ctrl_c(
                    pid, wait_s=None, pid_created=created,
                    descendant_identities=captured, state=send_state,
                )
            except OSError:
                sent = False
            tree_bound = tree_bound or bool(send_state.get("tree_bound"))
            pending.extend(item for item in captured if item not in pending)
            if not send_state.get("tree_bound") and not sent and _pid_alive(pid, created):
                unresolved = True
        # 非空目标却一个身份都没绑定、也没有既往树证据:不能当作已收干净。
        if pids and not identities and not tree_bound:
            unresolved = True
        if pending:
            stopped, pending, retry_unresolved = _windows_retry_pending_descendants(
                pending, deadline=deadline, already_sent=list(identities.items()),
            )
            unresolved = unresolved or retry_unresolved
        else:
            stopped = not unresolved
        state["tree_bound"] = tree_bound
        state["pending"] = pending
        state["unresolved"] = unresolved
        return stopped and not pending and not unresolved

    def _alive() -> list[int]:
        return [pid for pid in pids if _pid_alive(pid)]

    for pid in _alive():
        _signal_pid_group(pid, signal.SIGTERM)
    deadline = time.monotonic() + STOP_TERM_WAIT_S
    while time.monotonic() < deadline:
        if not _alive():
            return True
        time.sleep(0.5)
    for pid in _alive():
        _signal_pid_group(pid, signal.SIGKILL)
    deadline = time.monotonic() + STOP_KILL_WAIT_S
    while time.monotonic() < deadline:
        if not _alive():
            return True
        time.sleep(0.5)
    return not _alive()


# ── 0929 动态续接:自家出身实例的进程枚举发现(单实例唯一性的目击者) ──
# 病灶:外部会话(keeper/终端)拉起的引擎跑在非账本口时,旧 start_sync 只认
# 账本口孤儿——既不收编也不察觉,下一轮 resolve_launch_port 只测口可绑,
# 漂移实例占口即 auto-shift 换口 spawn=第二实例(唯一性破洞)。ps 枚举按
# argv 判据发现自家实例,与 cm 家解析同源(装机家/开发家都认)。

def _parse_ps_pid_args(stdout: str) -> list[tuple[int, str]]:
    """ps -axo pid,args 输出解析:每行 →(pid, args);垃圾/表头行容错跳过。

    纯函数(单测覆盖);ps 的 args 列空格分隔(引号信息已丢),不做 shlex。
    """
    entries: list[tuple[int, str]] = []
    for line in (stdout or "").splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        pid_text, _, args = stripped.partition(" ")
        if not pid_text.isdigit():
            continue  # 表头(PID) / 垃圾行
        pid = int(pid_text)
        if pid <= 0:
            continue
        entries.append((pid, args.strip()))
    return entries


def _extract_port_from_args(args: str) -> int | None:
    """从 argv 串提真实运行口 --port N / --port=N(消费规则镜像
    parse_launch_args_string:多个 --port 后写胜出;无效取值视为没写)。

    纯函数(单测覆盖);ps 已丢引号,直接按空格切 token。
    """
    port: int | None = None
    tokens = (args or "").split()
    index = 0
    while index < len(tokens):
        token = tokens[index]
        if token == "--port":
            if index + 1 < len(tokens) and re.fullmatch(r"[0-9]+", tokens[index + 1]):
                value = int(tokens[index + 1])
                if 1 <= value <= 65535:
                    port = value
        elif token.startswith("--port="):
            value_text = token[len("--port="):]
            if re.fullmatch(r"[0-9]+", value_text) and 1 <= int(value_text) <= 65535:
                port = int(value_text)
        index += 1
    return port


def _home_engine_markers() -> tuple[str, str]:
    """自家出身判据(与 cm 家解析同源现算):venv python + 引擎源码 main.py。

    判据来自当前账本 engineDir/venvDir(MYSTUDIO_COMFYUI_HOME/engineDir/
    venvDir 可覆写)——从旧目录拉起的实例(迁移后旧树残留)/symlink 路径
    变体不命中=已知限制(docs/comfyui-kb/定制代码地图.md 记档)。
    1019 M1(§八 Q2):判据归一化——绝对形态照旧 + 相对形态(keeper/装机配方
    ./venv/bin/<python*> ./ComfyUI/main.py 末段命中,命中后须过 G7 exe 二道门)。
    标记对本身仍只出绝对双串(签名/调用面零变),归一化匹配见
    _argv_matches_home_relative。
    """
    return str(cm.venv_python()), str(cm.engine_source_dir() / "main.py")


def _argv_matches_home_relative(args: str, venv_py: str, main_py: str) -> bool:
    """M1 相对形态判据(纯函数,单测直测):token 末段命中,双条件+顺序。

    keeper 死亡守护/装机配方拉引擎用相对路径(2026-10-19 18:21:37 ps 实录:
    /bin/sh -c cd … && nohup ./venv/bin/python ./ComfyUI/main.py …)——旧绝对
    子串判据对它恒不命中=「确证无自家实例」的假确证。相对形态:argv 里有
    token 以 …/<venv 目录>/bin/<python*> 收尾在前、…/<引擎目录>/main.py
    收尾在后(镜像真实命令行顺序;双条件+顺序排除无关 python/巧合串接)。
    相对命中仅是候选:别家同布局 ComfyUI 同样命中,须再过 G7 exe 二道门
    (_pid_executable_in_home_venv)才当自家——全不可用时由调用方按现状
    保守处理(视同不命中,§八 Q5)。
    """
    if not args:
        return False
    venv_tail = "/".join(venv_py.split("/")[-3:])        # venv/bin/python
    main_tail = "/" + "/".join(main_py.split("/")[-2:])  # /ComfyUI/main.py
    main_bare = main_tail.lstrip("/")                    # ComfyUI/main.py
    python_re = re.compile(
        r"(?:^|.*/)" + re.escape(venv_tail) + r"(\d+(\.\d+)*)?$")
    seen_python = False
    for token in args.split():
        if python_re.search(token):
            seen_python = True
        elif seen_python and (token.endswith(main_tail) or token == main_bare):
            return True
    return False


# ── G7 exe 二道门(§八 Q5):相对形态命中后校验可执行文件真实路径在本家 venv ──
_DARWIN_LIBC = None
_DARWIN_LIBC_TRIED = False


def _pid_executable_path(pid: int) -> str | None:
    """进程主可执行文件真实路径(三级兜底;全不可用=None)。

    macOS proc_pidpath(ctypes 直调 libSystem,零子进程)→ POSIX
    /proc/<pid>/exe readlink → lsof txt 记录(-F 机器可读模式,主可执行文件=
    第一条 txt 记录,lsof 惯例;库 mmap 记录排其后=已知局限,本级已是末位
    兜底)。venv 的 bin/python 常是 symlink 指向 base 解释器——proc_pidpath/
    /proc/exe 给的是解析后的真实路径,门判定(_exe_path_in_home_venv)对
    venv python 与候选路径两侧都 realpath 再比,天然对齐。pid 非法= None。
    """
    if pid <= 0:
        return None
    if sys.platform == "darwin":
        global _DARWIN_LIBC, _DARWIN_LIBC_TRIED
        if not _DARWIN_LIBC_TRIED:
            _DARWIN_LIBC_TRIED = True
            try:
                import ctypes
                _DARWIN_LIBC = ctypes.CDLL(None, use_errno=True)
            except (OSError, ValueError):
                _DARWIN_LIBC = None
        libc = _DARWIN_LIBC
        if libc is not None and hasattr(libc, "proc_pidpath"):
            try:
                import ctypes
                buf = ctypes.create_string_buffer(4096)  # PROC_PIDPATHINFO_MAXSIZE
                if libc.proc_pidpath(int(pid), buf, ctypes.sizeof(buf)) > 0:
                    path = buf.value.decode("utf-8", "replace")
                    if path:
                        return path
            except (OSError, ValueError, AttributeError):
                pass
    exe_link = f"/proc/{pid}/exe"
    if os.path.exists(exe_link):
        try:
            target = os.readlink(exe_link)
            if target:
                # 内核对已替换解释器给 "path (deleted)" 后缀,剥掉再交门判定
                return target.removesuffix(" (deleted)")
        except OSError:
            pass
    try:
        proc = subprocess.run(["lsof", "-pn", "-P", "-F", "fn", "-a", "-p", str(pid)],
                              capture_output=True, text=True, timeout=5.0)
    except (OSError, ValueError, subprocess.SubprocessError):
        return None
    want_name = False
    for line in (proc.stdout or "").splitlines():
        if line == "ftxt":
            want_name = True
        elif want_name and line.startswith("n/"):
            return line[1:]
    return None


def _exe_path_in_home_venv(exe_path: str) -> bool:
    """可执行文件路径是否在本家 venv 内(纯逻辑,单测直测)。

    三式:①realpath 与 venv python 的 realpath 相等(symlink 布局——venv 的
    bin/python 链到 base 解释器,exe 解析后的真实路径与之同指);②realpath
    前缀=venv 目录 realpath(拷贝/硬链布局);空串/异常= False。
    """
    if not exe_path:
        return False
    venv_root = os.path.realpath(str(cm.venv_dir()))
    venv_interpreter = os.path.realpath(str(cm.venv_python()))
    try:
        real = os.path.realpath(exe_path)
    except (OSError, ValueError):
        return False
    return real == venv_interpreter or real.startswith(venv_root + os.sep)


def _pid_executable_in_home_venv(pid: int) -> bool:
    """G7 二道门总闸:相对形态候选 pid 的 exe 是否在本家 venv。

    三级探针全不可用(=_pid_executable_path 返回 None)→ False:维持改动前
    现状(相对形态视同不命中,保守不杀,§八 Q5)。
    """
    exe = _pid_executable_path(pid)
    if exe is None:
        return False
    return _exe_path_in_home_venv(exe)


# ── 1028 Windows 枚举补码(S15 终局链遗留 §三.7,final-chain-1028.md)──
# 病灶:枚举器原 POSIX-only(Windows 分支显式 return None)=Windows 侧车
# 结构性无法枚举/收编已 spawn 引擎,S15 全链被迫走等价配方绕过。正路=一次
# PowerShell 子进程取 Win32_Process 全机清单(pid/exe/argv),判据与匹配环
# 与 POSIX 同源共用(_match_home_engine_entries,防两处漂移)。工具面:该
# Windows 已移除 wmic;PowerShell 经 subprocess 本机直起(不经 SSH,本仓
# PowerShell-over-SSH 挂死前科是远程执行面)。编码:1029 实弹探针
# (E:\IP\漫影工作室)证明 [Console]::OutputEncoding=UTF8 + 捕获字节恒
# UTF-8,中文家路径(漫影工作室)往返无损;同探针坐实引擎 argv 恒正斜杠
# 形态而 cm.venv_python() 恒反斜杠——判据/argv 两侧分隔符先归一才可比。

_WIN_ENUM_PS = (
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; "
    "Get-CimInstance Win32_Process | "
    "Select-Object ProcessId,ExecutablePath,CommandLine | "
    "ConvertTo-Csv -NoTypeInformation")


def _parse_win_process_csv(stdout: str) -> list[dict] | None:
    """powershell ConvertTo-Csv(Win32_Process)输出解析(纯函数,单测直测)。

    每行 →{"pid","exe","args"}。实弹形态(1029 探针):全字段双引号包裹,
    null 字段=空段逗号相邻(如 "0",,),嵌入引号 CSV 倍增。表头缺失/列名
    不全=None(清单没拿到=枚举不可用);行级垃圾/非数字 pid 容错跳过
    (镜像 _parse_ps_pid_args 纪律)。null 的 exe/args=空串如实保留
    (匹配层自然不命中)。
    """
    reader = csv.reader(io.StringIO(stdout or ""))
    try:
        header = [name.strip().lower() for name in next(reader)]
    except StopIteration:
        return None
    try:
        pid_col = header.index("processid")
        exe_col = header.index("executablepath")
        args_col = header.index("commandline")
    except ValueError:
        return None
    records: list[dict] = []
    for row in reader:
        if len(row) <= max(pid_col, exe_col, args_col):
            continue  # 空行/短行垃圾容错
        pid_text = row[pid_col].strip()
        if not pid_text.isdigit():
            continue
        pid = int(pid_text)
        if pid <= 0:
            continue
        records.append({"pid": pid,
                        "exe": row[exe_col].strip(),
                        "args": row[args_col].strip()})
    return records


def _match_home_engine_entries(entries, venv_py: str, main_py: str, exe_gate) -> list[dict]:
    """自家出身两形态匹配环(POSIX/Windows 同源共用,防两处漂移)。

    绝对形态:argv 同时含 venv python 与源码 main.py 绝对路径=自证直过;
    相对形态:_argv_matches_home_relative 命中后须过 exe_gate 二道门
    (POSIX=_pid_executable_in_home_venv 现查探针;Windows=同清单
    ExecutablePath 免探针)。entries=(pid, args) 序列;结果含
    {@pid,@port,@args}。纯循环(单测经两侧分支间接覆盖)。
    """
    found: list[dict] = []
    for pid, args in entries:
        if venv_py in args and main_py in args:
            # 绝对形态:argv 自带本家绝对路径=自证,无需二道门
            found.append({"pid": pid, "port": _extract_port_from_args(args), "args": args})
        elif _argv_matches_home_relative(args, venv_py, main_py) and exe_gate(pid):
            # 相对形态(1019 M1):候选命中 + G7 exe 二道门过 → 自家
            found.append({"pid": pid, "port": _extract_port_from_args(args), "args": args})
    return found


def _engine_home_processes_windows() -> list[dict] | None:
    """Windows 枚举(1028 补码):Win32_Process 清单 → 自家出身实例表。

    与 POSIX 支柱的差异只在三点:①清单来源=PowerShell Win32_Process
    (无新依赖、无 wmic);②分隔符归一(判据串与 argv 反斜杠→/,仅判据
    层——实弹:引擎 argv 恒正斜杠而 cm.venv_python() 恒反斜杠,原文直比
    恒不命中;命中记录的 args 仍回填平台原文);③相对形态二道门免探针
    ——同清单自带 ExecutablePath,判法复用 _exe_path_in_home_venv。
    三态口径与 POSIX 同款:子进程失败/非零退出/输出不可解析=None(绝不
    降级空表);超时 15s(powershell 冷启+CIM 全机枚举,宽于 ps 的 5s;
    守卫节拍 3s 一发的已知成本=每拍一个 powershell 子进程)。
    """
    try:
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", _WIN_ENUM_PS],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
            timeout=15.0)
    except (OSError, ValueError, subprocess.SubprocessError, TypeError, AttributeError) as exc:
        # OSError/ValueError/SubprocessError:powershell 缺失/参数错/超时等真实
        # 失败;TypeError/AttributeError:测试桩替身缺 with 协议方法(同 POSIX
        # 支柱实测口径)。任何失败=枚举不可知,如实 None(绝不降级空表:空表
        # 会被调用方当「确证无实例」消费)。
        print(f"[image-sidecar] comfy-engine: 引擎进程枚举失败(Windows/{exc}),"
              "无法确认全机唯一性,本次启动将拒绝拉起新实例", flush=True)
        return None
    if proc.returncode != 0:
        print(f"[image-sidecar] comfy-engine: 引擎进程枚举异常退出(Windows rc={proc.returncode}),"
              "按枚举不可用处理", flush=True)
        return None
    records = _parse_win_process_csv(proc.stdout or "")
    if records is None:
        print("[image-sidecar] comfy-engine: 引擎进程枚举输出不可解析(Windows),"
              "按枚举不可用处理", flush=True)
        return None
    venv_py, main_py = _home_engine_markers()
    # 判据层归一:反斜杠→正斜杠(实弹:argv 正斜杠形态 vs cm 反斜杠形态)
    entries = [(info["pid"], info["args"].replace("\\", "/")) for info in records]
    exe_by_pid = {info["pid"]: info["exe"] for info in records}
    raw_args_by_pid = {info["pid"]: info["args"] for info in records}

    def _gate(pid: int) -> bool:
        exe = exe_by_pid.get(pid, "")
        return bool(exe) and _exe_path_in_home_venv(exe)

    found = _match_home_engine_entries(
        entries, venv_py.replace("\\", "/"), main_py.replace("\\", "/"), _gate)
    for info in found:  # args 回填平台原文(与 POSIX 结果语义对齐)
        info["args"] = raw_args_by_pid.get(info["pid"], info["args"])
    return found


def _engine_home_processes() -> list[dict] | None:
    """枚举「自家出身」的 ComfyUI 引擎进程(不可用=None)。

    判据(1019 M1 归一化):绝对形态照旧(argv 同时含 venv python 与源码
    main.py 绝对路径=自证);相对形态(_argv_matches_home_relative)命中后
    须过 G7 exe 二道门(exe 真实路径在本家 venv)——双条件+二道门排除
    别家 ComfyUI(含同布局)/无关 python。1028 Windows 补码:枚举本体
    平台双实现——POSIX=ps -axo pid,args(口径零变),Windows=PowerShell
    Win32_Process 清单(见 _engine_home_processes_windows);匹配环同源
    共用(_match_home_engine_entries)。三态口径(0929 深审 R1 根修):
    · list(含空表,清单正常拿到)= 枚举结果,空表=全机**确证**无自家实例;
    · None(工具缺失/超时/异常/非零退出/输出不可解析)= 枚举不可用——
      「看不见」≠「没有」,降级成空表会让 start_sync 在漂移实例旁盲启第二台
      (实弹红条:漂移实例占 17005、账本口空闲,旧降级路径照样 spawn)。
      调用方对 None 一律拒绝 spawn(唯一性不可证),仅放行不 spawn 的纯收编。
    """
    if os.name == "nt":
        return _engine_home_processes_windows()
    try:
        proc = subprocess.run(["ps", "-axo", "pid,args"],
                              capture_output=True, text=True, timeout=5.0)
    except (OSError, ValueError, subprocess.SubprocessError, TypeError, AttributeError) as exc:
        # OSError/ValueError/SubprocessError:ps 缺失/参数错/超时等真实失败。
        # TypeError/AttributeError:测试桩替身(只 monkeypatch Popen、缺 with
        # 协议方法)会让 subprocess.run 炸——实测 CPython 3.13/3.14 抛
        # TypeError("does not support the context manager protocol"),老版
        # (实测 3.9)抛 AttributeError(__enter__/__exit__ 查找失败);两个都
        # 兜,任何失败都=枚举不可知,如实返回 None(绝不降级空表:空表会被
        # 调用方当「确证无实例」消费)。
        print(f"[image-sidecar] comfy-engine: 引擎进程枚举失败({exc}),"
              "无法确认全机唯一性,本次启动将拒绝拉起新实例", flush=True)
        return None
    if proc.returncode != 0:
        # 非零退出=清单没拿到(权限/资源受限),空 stdout 不是「确证无实例」。
        print(f"[image-sidecar] comfy-engine: 引擎进程枚举异常退出(rc={proc.returncode}),"
              "按枚举不可用处理", flush=True)
        return None
    venv_py, main_py = _home_engine_markers()
    return _match_home_engine_entries(
        _parse_ps_pid_args(proc.stdout or ""), venv_py, main_py,
        _pid_executable_in_home_venv)


def _pid_is_home_engine(pid: int) -> bool:
    """裸 pid 的杀前身份复核(防 pid 复用):现查命令行须仍命中自家判据。

    本会话实测外部会话的引擎 pid 不稳定(侦察期 29436→61399,已被重启),
    枚举→停旧之间 pid 可能被系统复用——查不到命令行=复核不过=不杀(保守)。
    1019 M1 同步:绝对形态照旧直过;相对形态命中须过 G7 exe 二道门
    (_pid_executable_in_home_venv;全不可用=保守不认)。
    1217 补:同一棵家目录可能有**两种拼写**——Windows 应用侧经 userData
    联接拿到 `C:\\Users\\…\\漫影工作室\\comfyui\\…`,引擎 argv 却是实体路径
    `E:\\IP\\漫影工作室\\comfyui\\…`(1217 实弹:应用侧认领恒判否、手工进程
    判真,根因即纯字符串比对)。判据按「原拼写 + realpath 归一」两种各试
    一次,Windows 下不分大小写;POSIX 原拼写路径行为不变。
    """
    venv_py, main_py = _home_engine_markers()
    command = _pid_command(pid).replace("\\", "/")
    if not command:
        return False

    def _spellings():
        # 原拼写照旧先试;realpath 归一拼写惰性追加(首拼写命中时不白算)
        yield venv_py, main_py
        try:
            resolved = (os.path.realpath(venv_py), os.path.realpath(main_py))
        except (OSError, ValueError):
            return
        if resolved != (venv_py, main_py):
            yield resolved

    haystack = command.lower() if os.name == "nt" else command
    gate_ok: bool | None = None  # 相对形态的 exe 二道门与拼写无关,本次调用内至多探一次
    for venv, main in _spellings():
        venv_n = venv.replace("\\", "/")
        main_n = main.replace("\\", "/")
        if os.name == "nt":
            venv_n, main_n = venv_n.lower(), main_n.lower()
        if venv_n in haystack and main_n in haystack:
            return True
        # 相对形态命中仅是候选:须过 G7 exe 二道门;本拼写过不了就换下一拼写再试
        if _argv_matches_home_relative(haystack, venv_n, main_n):
            if gate_ok is None:
                gate_ok = _pid_executable_in_home_venv(pid)
            if gate_ok:
                return True
    return False


def _extra_home_instances(home_procs: list[dict] | None, own_pid: int | None) -> list[dict]:
    """快路径收敛决策(纯函数,单测直测):自家实例清单排除自持 pid=多余名单。

    · own_pid(本管理器 spawn 的引擎 pid)命中者=自持,保留;其余全数多余;
    · own_pid 不可知(非正数/None)→ 返回空表:无法区分哪台是自持就一台都
      不杀(纯守不杀——真快路径恒有 Popen.pid,此态仅测试桩可及);
    · 枚举不可用(None)/空表 → 无多余(不可用态由调用方另行打日志记
      「唯一性未证」,不在本函数职责内)。
    """
    if not home_procs:
        return []
    if not isinstance(own_pid, int) or own_pid <= 0:
        return []
    return [info for info in home_procs if info.get("pid") != own_pid]


# ── 引擎管理器(单例) ─────────────────────────────────────────────
class EngineManager:
    def __init__(self) -> None:
        self._proc: subprocess.Popen | None = None
        self._adopted_pid: int | None = None
        self._adopted_created: int | None = None
        self._adopted_descendants: list[tuple[int, int]] = []
        self._adopted_stop_unresolved = False
        self._retired_descendants: list[tuple[int, int]] = []
        self._retired_stop_unresolved = False
        self._log_file = None
        self._lock = threading.RLock()
        # 引擎实际运行口(spawn/收编落值,stop 清零)。09-11 实弹根修:启动串可钉
        # --port(Desktop 化基线 17598)与账本口分叉,快路径/状态探测读账本口=探
        # 死口——「健康等待 120 秒超时」假失败与「引擎活着却显示未运行」同根。
        self._running_port: int | None = None
        # 启动串行锁(09-11 深审 P2):start_sync 全程持有——判活→孤儿探测→端口
        # 决议→Popen 赋值原为秒级裸奔窗口,job 线程与生图 ensure_engine_ready
        # 并发穿窗会双拉引擎(双进程/端口决议两次/账本口被后写覆盖)。与 _lock
        # 分开:_lock 管共享态细粒度互斥,_start_lock 保证同一时刻至多一次启动。
        self._start_lock = threading.Lock()
        # Reaping/closing/releasing belongs to one generation. New spawn commits
        # wait for that teardown, but health probes remain cancellable by stop.
        self._teardown_lock = threading.Lock()
        self._stopping = False
        self._shutdown_requested = False
        # 停止代数(09-14 生命周期审计 P1):stop() 每次自增;start_sync 捕获后
        # 在 spawn 提交与健康等待两处核对,变了=停止请求插队,中止并回收刚拉的
        # 引擎。修复:崩溃守卫正在拉起(冷启动健康等待最长 120s)时用户点停止,
        # stop() 只摘旧引用,守卫的 start_sync 照常跑完=停止后引擎复活。
        self._stop_generation = 0
        self._guard_enabled = False
        self._guard_thread: threading.Thread | None = None
        self._restart_times: list[float] = []
        # 守卫节拍收敛的日志限频账(类别→上次放行 monotonic;0930 场景B收官)。
        # 单写者=guard 线程(唯一调用方 _guard_beat_converge),dict 读写 GIL
        # 原子,不加锁——引入 _lock 会与 start/stop 锁序交叉,违背收敛体零锁纪律。
        self._guard_converge_log_at: dict[str, float] = {}
        self._last_check: dict = {}  # 最近一次 update-check 结果缓存(状态行用)
        self._last_node_count: int | None = None
        # 引擎进程世代锚(blank-gate-1024 §6/§8.1):spawn/收编时落值,进程回收清零。
        # 退化追踪器按它分世代冻结步时基线;收编语义=接管时刻(真实启动更早,
        # uptime 低估→处置偏保守,可接受)。None=未知(未管理/外部回落)。
        self._engine_started_at: float | None = None
        # 1230:最近一次三道闸强停被拒的原因码(_force_retire_unhealthy 写;重启 job 报错取括注)。
        self._force_stop_refusal: str | None = None

    @property
    def engine_started_at(self) -> float | None:
        """只读世代锚(epoch 秒;引擎健康运行期的下界估计)。"""
        return getattr(self, "_engine_started_at", None)

    # -- 状态 ------------------------------------------------------------
    def engine_url(self, port: int | None = None) -> str:
        port = port if port is not None else (getattr(self, "_running_port", None) or cm.recorded_port())
        if port is None:
            raise EngineOpError("ComfyUI 引擎尚未安装")
        return f"http://127.0.0.1:{port}"

    def is_healthy(self, port: int | None = None, timeout: float = 2.0) -> bool:
        try:
            port = port if port is not None else (getattr(self, "_running_port", None) or cm.recorded_port())
            if port is None:
                return False
            stats = _get_json(f"{self.engine_url(port)}/system_stats", timeout=timeout)
            return isinstance(stats, dict)
        except (OSError, error.URLError, json.JSONDecodeError, EngineOpError):
            return False

    def health_reading(self, port: int, timeout: float = 2.0) -> tuple[bool, str | None]:
        """status 专用的健康探读数:(健康, 不健康原因码)——1227 Windows 显卡上下文坏死。

        实录里引擎进程在、端口照常应答,只有要用显卡的 /system_stats 一律 500;
        is_healthy 只回布尔,分不出「没在跑」与「在跑但不健康」。本方法探的仍是
        /system_stats(与 is_healthy 同口同判据,请求数不变——不另起确认探:多一发
        /system_stats 就多一段引擎日志堆栈,多探别的口则既有测试的 is_healthy 桩盖不住、
        会真连本机常驻口),只把失败形态分出来:5xx→http_error、2xx 非 JSON/非对象→
        bad_json;拒连/超时/4xx 一律 (False, None)=没在跑。is_healthy 本身不动
        (15 个调用方的布尔闸门,语义零变化)。
        """
        try:
            stats = _get_json(f"{self.engine_url(port)}/system_stats", timeout=timeout)
        except error.HTTPError as exc:  # 须先于 URLError(其子类):端口有 HTTP 应答
            return False, (ENGINE_UNHEALTHY_REASON_HTTP if exc.code >= 500 else None)
        except json.JSONDecodeError:
            return False, ENGINE_UNHEALTHY_REASON_JSON
        except (OSError, error.URLError, EngineOpError):
            return False, None
        if isinstance(stats, dict):
            return True, None
        return False, ENGINE_UNHEALTHY_REASON_JSON

    def _queue_state(self, port: int | None) -> dict:
        """引擎 /queue 读数(1230 R4):{"state": empty|busy|unknown, "running": n, "pending": n}。

        拿不到、形状不对、没口可读=unknown——一律按「不空」处理(保守),界面据此不给点重启。
        纯 GET 零副作用;与 line_mode_server._engine_queue_ids 读同一个口。
        """
        unknown = {"state": ENGINE_QUEUE_STATE_UNKNOWN, "running": None, "pending": None}
        if not port:
            return unknown
        try:
            counts = _queue_counts(_get_json(f"{self.engine_url(port)}/queue", timeout=3.0))
        except (OSError, error.URLError, json.JSONDecodeError, EngineOpError):
            counts = None
        if counts is None:
            return unknown
        running, pending = counts
        return {"state": ENGINE_QUEUE_STATE_BUSY if (running or pending) else ENGINE_QUEUE_STATE_EMPTY,
                "running": running, "pending": pending}

    def _queue_empty(self, port: int) -> tuple[bool, str | None]:
        """三道闸的闸③:/queue 拿得到且 running 与 pending 都是 0。回 (是否成立, 不成立的原因码)。

        拿不到不算满足。只看队列,不看执行历史(1230 用户裁定放宽):渲染中途显卡坏死时,失败的那一单
        会进执行历史,拿历史当闸会让「重启引擎」在最需要它的时候被拒;执行历史改由「重启引擎」job 在
        停旧前存档(_preserve_history_before_restart)。
        """
        state = self._queue_state(port)["state"]
        if state == ENGINE_QUEUE_STATE_EMPTY:
            return True, None
        return False, ("queue_busy" if state == ENGINE_QUEUE_STATE_BUSY else "queue_unreadable")

    def status(self) -> dict:
        manifest = cm.load_manifest()
        installed = cm.engine_installed(manifest)
        # 探测口=运行口优先(启动串钉口与账本口分叉时不再探死口),回落账本口
        port = getattr(self, "_running_port", None) or cm.recorded_port(manifest)
        # 1227 Windows 显卡上下文坏死:健康探走 health_reading(同一发 /system_stats,
        # 多带一个失败形态)——端口应答但探测口报错 = 在跑但不健康,与「没在跑」分开报。
        running, unhealthy_reason = self.health_reading(port) if port else (False, None)
        # 0929 S2 根修(status 健康口径纳入令牌核验):健康探纯 HTTP 不核令牌时,
        # 「健康的空令牌孤儿」被上报 running=True → 前端画布挂载 ensure 被 running
        # 闸门短路(ComfyCanvasStudio running=serviceRunning&&port)→ sidecar 全程
        # 收不到 POST /comfy/engine/start → 0928 环b 收编/自愈机器(停旧+带令牌
        # 重拉)不被触发 → 漫影侧栏恒 403(0929 实弹 E2E S2 按原剧本复现)。修法:
        # 引擎口 /my_bridge/config 令牌与本管理器期望令牌失配 = 对应用不可用,
        # running 按未跑上报 → 前端闸门自然放行(挂载 ensure 发 start,自愈链
        # start_sync 0928 环b 段照常接管)。口径与收编门同源(_adopt_token_mismatch):
        # 外部 ComfyUI(无 /my_bridge/config)与本侧解析不出令牌两类如实放行
        # (旧语义);引擎不健康时短路面零额外 HTTP。GET 零副作用(两次皆只读探)。
        if running and self._adopt_token_mismatch(port):
            running = False
        if not installed:
            state = "installing" if jobs.active_of("engine-install") else "not_installed"
        elif jobs.active_of("engine-install"):
            state = "installing"
        elif jobs.active_of("engine-update"):
            state = "updating"
        elif jobs.active_of("engine-reset"):
            state = "resetting"
        elif running:
            state = "running"
        elif unhealthy_reason:
            state = "unhealthy"
        else:
            state = "stopped"
        # 1230 R4:仅不健康时多读一发 /queue——界面据此决定「重启引擎」能不能点(拿不到按不空)。
        queue_state = self._queue_state(port)["state"] if state == "unhealthy" else None
        engine = manifest.get("engine") if isinstance(manifest.get("engine"), dict) else {}
        # 更新检查视图(09-08,照 Comfy Desktop 更新页):内存缓存优先(本次
        # sidecar 生命周期内查过),否则回放账本最近一次检查结果——sidecar 重启
        # 后「上次检查时间/已是最新/可更新」不归零。updateAvailable 一律由
        # latest≠current 现算,和 update_check 口径单源。
        persisted_check = engine.get("lastCheck") if isinstance(engine.get("lastCheck"), dict) else {}
        latest_known = self._last_check.get("latest") or persisted_check.get("latest")
        last_check_at = self._last_check.get("checkedAt") or persisted_check.get("at")
        ahead_known = self._last_check.get("aheadBy")
        if ahead_known is None:
            ahead_known = persisted_check.get("aheadBy")
        local_sha = engine.get("sha")
        # 1122 冲突弹窗根修:回放口径与 update_check/update_job 单源(cut3
        # release 轨道)——比 pinnedSha(最新 release tag 的 commit sha),不再比
        # headSha(master HEAD):master 领先时旧公式恒报「有新版本」,启动横幅
        # 「可更新到 X(当前 X)」与 update_job 拒发「已是最新」同屏互咬(1122
        # 用户实录两弹窗);旧账本 lastCheck 无 pinnedSha 回落版本比(有向不误降级)。
        pinned_known = self._last_check.get("pinnedSha") or persisted_check.get("pinnedSha")
        # 渲染层状态机补充面(09-08 集成,B 契约需要):默认模型目录(恢复默认)、
        # 安装目录(打开按钮)、needsSetup(源码目录残留=装了一半可继续)、
        # message(出错态大白话通道,一期占位 None)。
        needs_setup = (
            not installed
            and cm.engine_source_dir().exists()
            and jobs.active_of("engine-install") is None
        )
        return {
            "installed": installed,
            "version": engine.get("version"),
            "latest": latest_known,
            "state": state,
            "running": running,
            # 1227:仅 state=unhealthy 时非空(稳定原因码,见 ENGINE_UNHEALTHY_REASON_HTTP/_JSON);
            # 其余态恒 None——前端据此区分「没在跑」与「在跑但不健康」。
            "unhealthyReason": unhealthy_reason if state == "unhealthy" else None,
            # 1230 R4:仅 state=unhealthy 时为 empty|busy|unknown(见 ENGINE_QUEUE_STATE_*),其余态恒 None。
            "queueState": queue_state,
            "port": port,
            "modelsDir": str(cm.configured_models_dir(manifest)),
            "pluginCount": len(cm.plugin_ledger(manifest)),
            "updateAvailable": (
                (pinned_known != local_sha)
                if (pinned_known and local_sha)
                else _is_upgrade(latest_known, engine.get("version"))
            ),
            "aheadBy": ahead_known if isinstance(ahead_known, int) else None,
            "lastCheckAt": last_check_at if isinstance(last_check_at, int) else None,
            "launchArgs": cm.engine_launch_args(manifest),
            "envVars": cm.engine_env_vars(manifest),
            "portConflictPolicy": cm.engine_port_conflict_policy(manifest),
            "allowLanListen": cm.engine_allow_lan_listen(manifest),
            "torch": engine.get("torch"),
            "nodeCount": self._last_node_count,
            # 只读世代锚(blank-gate-1024 §6):epoch 毫秒,None=未管理/外部回落;
            # 退化防线按它分世代,渲染层可据此展示引擎连续运行时长
            # (getattr=同 _running_port 先例:__new__ 直造的实例无 __init__ 落参)
            "startedAt": (int(started_at * 1000) if (started_at := getattr(self, "_engine_started_at", None)) else None),
            "defaultModelsDir": str(cm.default_models_dir()),
            "installDir": str(cm.comfy_home()),
            "needsSetup": needs_setup,
            "message": None,
        }

    # -- 安装(全新托管下载,唯一模式) ------------------------------------
    def install_job(self) -> str:
        if jobs.active_of("engine-install"):
            raise EngineOpError("引擎正在安装中,请等待完成")
        if cm.engine_installed():
            raise EngineOpError("引擎已安装;如需重装请先在高级操作里复位")
        job_id = jobs.create("engine-install", "准备安装 ComfyUI 引擎")
        jobs.start(job_id, self._install_job)
        return job_id

    def _install_job(self, job_id: str) -> None:
        home = cm.comfy_home()
        home.mkdir(parents=True, exist_ok=True)
        jobs.update(job_id, progress=2, step="preflight", message="检查 git 与磁盘空间…")
        _git(["--version"])
        _check_disk_space()
        if cm.engine_source_dir().exists():
            # 09-08 集成补修:needs-setup(装一半)死锁拆除——install 拒残留+
            # reset 要求已装会把用户锁死在「需准备」。续装=清掉无价值的半装
            # 产物后重走全流程(半装目录对 git 无复用价值,直接删最稳)。
            jobs.update(job_id, progress=3, step="preflight", message="清理上次未完成的安装残留…")
            shutil.rmtree(cm.engine_source_dir(), ignore_errors=True)

        jobs.update(job_id, progress=5, step="resolve-version", message="获取最新 release 版本号…")
        remote = _git(["ls-remote", "--tags", COMFYUI_REPO], timeout=30.0)
        tag = pick_latest_release(remote.splitlines())
        if not tag:
            raise EngineOpError("无法获取 ComfyUI 的 release 版本列表,请检查网络后重试")

        jobs.update(job_id, progress=10, step="git-clone", message=f"下载 ComfyUI 源码({tag})…")
        clone_progress = {"seen": 0}

        def _on_clone_line(line: str) -> None:
            # git --progress 输出 Receiving objects: NN% / Resolving deltas: NN%
            receiving = re.search(r"Receiving objects:\s+(\d+)%", line)
            resolving = re.search(r"Resolving deltas:\s+(\d+)%", line)
            if receiving:
                clone_progress["seen"] = max(clone_progress["seen"], 10 + int(receiving.group(1)) * 30 // 100)
            elif resolving:
                clone_progress["seen"] = max(clone_progress["seen"], 42 + int(resolving.group(1)) * 3 // 100)
            if clone_progress["seen"]:
                jobs.update(job_id, progress=clone_progress["seen"])

        _git(["clone", "--progress", "--branch", tag, "--depth", "1", COMFYUI_REPO,
              str(cm.engine_source_dir())], timeout=3600.0, on_line=_on_clone_line)

        jobs.update(job_id, progress=45, step="venv", message="创建引擎专用虚拟环境…")
        _run([sys_python(), "-m", "venv", str(cm.venv_dir())], timeout=300.0)

        jobs.update(job_id, progress=50, step="pip-torch", message="安装 PyTorch(MPS 加速栈,体积较大)…")
        _pip(["install", "torch", "torchvision", "torchaudio"],
             on_line=lambda line: jobs.update(job_id, tail_line=line))
        jobs.update(job_id, progress=75, step="pip-requirements", message="安装 ComfyUI 依赖…")
        _pip(["install", "-r", str(cm.engine_source_dir() / "requirements.txt")],
             on_line=lambda line: jobs.update(job_id, tail_line=line))

        jobs.update(job_id, progress=92, step="layout", message="整理目录与端口…")
        for sub in (cm.custom_nodes_dir(), cm.workflows_dir(), cm.default_models_dir()):
            sub.mkdir(parents=True, exist_ok=True)
        port = find_free_port()
        _write_extra_model_paths(cm.default_models_dir())
        # 1003:道劫样例图随包种子(幂等;官方外国样例从不在仓,新装机本就缺)
        seed_engine_input_samples()
        freeze = self.venv_freeze()
        torch_version = next((line.split("==")[1] for line in freeze if line.startswith("torch==")), None)
        try:
            installed_sha = _git(["rev-parse", "HEAD"], cwd=cm.engine_source_dir(), timeout=10.0).strip()
        except EngineOpError:
            installed_sha = None

        def _record(manifest: dict) -> None:
            manifest["engine"] = {
                "version": tag, "sha": installed_sha, "pinned": True, "repo": COMFYUI_REPO,
                "torch": torch_version, "installedAt": cm.timestamp_ms(),
                "port": port,
                "launchArgs": cm.DEFAULT_LAUNCH_ARGS_STRING,
                "coreDeps": _freeze_to_map(freeze),
            }

        cm.mutate_manifest(_record)
        # 自研节点包随装(懒加载防循环:plugin_manager 顶层引本模块)
        from . import plugin_manager as _pm
        my_sync = _pm.sync_my_nodes()
        # 1010 第三方节点种子同批随装(引擎家重建后 viggle-turbo 等无退路件复位)
        seeds_sync = _pm.sync_seeded_custom_nodes()
        jobs.update(job_id, result={
            "version": tag, "port": port, "torch": torch_version,
            "myNodes": my_sync,
            "customNodeSeeds": seeds_sync,
            "message": f"ComfyUI 引擎 {tag} 安装完成,点「准备运行时」启动服务",
        })

    def venv_freeze(self) -> list[str]:
        if not cm.venv_python().exists():
            raise EngineOpError("引擎虚拟环境不存在(尚未安装或已被清理),无法读取依赖清单")
        proc = subprocess.run([*cm.venv_pip(), "freeze"], capture_output=True, text=True, timeout=120.0)
        if proc.returncode != 0:
            raise EngineOpError(f"读取引擎环境依赖失败: {proc.stderr[-300:]}")
        return [line.strip() for line in proc.stdout.splitlines() if line.strip()]

    # -- 启动/停止/守卫 ----------------------------------------------------
    def start_job(self) -> str:
        # 0929 防重入(跨视图并发 ensure 的后端兜底):已有在跑的 engine-start
        # job 直接复用其 id——画布/工作流库双挂载各发一次 POST 时,第二次不再
        # 新建冗余 job(功能本幂等,但双 toast+冗余 job 观感差;与 install_job
        # 的 active_of 闸同款,复用而非报错=前端两处轮询同一 job 自然合流)。
        existing = jobs.active_of("engine-start")
        if existing is not None:
            return existing["id"]
        with self._lock:
            generation = self._stop_generation
        job_id = jobs.create("engine-start", "正在启动 ComfyUI 引擎…")
        jobs.start(job_id, lambda queued_id: self._start_job(queued_id, generation))
        return job_id

    def _start_job(self, job_id: str, generation: int) -> None:
        result = self.start_sync(
            progress=lambda pct, msg: jobs.update(job_id, progress=pct, message=msg),
            expected_generation=generation,
        )
        # 09-08 加固①配套:启动 job 必须落终态,否则渲染层 pollJobUntilTerminal
        # 会一直等到超时,把已经就绪的引擎报成「服务启动失败」。
        jobs.update(job_id, result={
            "port": result.get("port"), "adopted": bool(result.get("adopted")),
            "message": "接管了正在运行的 ComfyUI 实例" if result.get("adopted") else "ComfyUI 引擎已就绪",
        })

    def restart_job(self) -> str:
        """「重启引擎」job(1230 R4 用户裁定):界面在「在跑但不健康」时给的一键重启入口。

        照 start_job 的口径:同类 job 在跑就复用其 id(防重入),主体在 job 线程里跑,由前端轮询。
        """
        existing = jobs.active_of("engine-restart")
        if existing is not None:
            return existing["id"]
        job_id = jobs.create("engine-restart", "正在重启 ComfyUI 引擎…")
        jobs.start(job_id, self._restart_job)
        return job_id

    def _restart_job(self, job_id: str) -> None:
        """重启 job 主体:队列闸 → 停旧前存档执行历史 → 停旧(停不掉且三道闸齐才强停)→ 走现有启动链重启。

        队列不空或读不到(按不空)就不碰引擎。执行历史只在队列闸通过后读、落在任何停旧动作之前
        (_preserve_history_before_restart):正常停旧与停不掉回退强停,存档都已在盘上,存不到不拦重启。
        停旧沿用 restart() 的顺序(_stop_managed_process
        → start_sync,代数取停旧自己那一代);名下在册的引擎停不掉时,Windows 上经三道闸强停
        (_force_retire_unhealthy)后再收摊一次;没名下进程的(实录形态:外部拉起的实例)停旧发生在
        start_sync 的动态续接里,_retire_orphan_for_restart 自己带同样的回退。
        失败一律落大白话:EngineOpError 本就是大白话,原样透出(强停被拒的原因加括注);其余
        异常的细节只进侧车日志,job 里给固定一句。
        """
        def progress(pct: int, message: str) -> None:
            jobs.update(job_id, progress=pct, message=message)

        self._force_stop_refusal = None  # 括注只认本次 job 里的拒绝原因,不带上一回的
        try:
            port = getattr(self, "_running_port", None) or cm.recorded_port()
            queue = self._queue_state(port)
            if queue["state"] != ENGINE_QUEUE_STATE_EMPTY:
                raise EngineOpError(
                    ENGINE_RESTART_QUEUE_BUSY_MESSAGE if queue["state"] == ENGINE_QUEUE_STATE_BUSY
                    else ENGINE_RESTART_QUEUE_UNKNOWN_MESSAGE)
            progress(10, "正在停止引擎…")
            self._preserve_history_before_restart(port)
            stop_generation, stopped = self._stop_managed_process()
            if not stopped and os.name == "nt":
                registered = self._registered_engine_pids()
                if registered and self._force_retire_unhealthy(port, registered, allow_owned=True):
                    stop_generation, stopped = self._stop_managed_process()
            if not stopped:
                raise EngineOpError("引擎进程未能停止,已取消本次重启;请手动结束该 ComfyUI 进程后重试")
            progress(30, "正在重新启动引擎…")
            result = self.start_sync(progress=progress, expected_generation=stop_generation)
            jobs.update(job_id, result={"port": result.get("port"), "message": "ComfyUI 引擎已重启"})
        except EngineOpError as exc:
            jobs.update(job_id, error=str(exc) + self._force_stop_hint())
        except Exception as exc:  # noqa: BLE001 — 细节只进侧车日志,job 里给大白话
            print(f"[image-sidecar] comfy-engine: 重启任务异常: {exc.__class__.__name__}: {exc}", flush=True)
            jobs.update(job_id, error=ENGINE_RESTART_FAILED_MESSAGE)

    def _preserve_history_before_restart(self, port: int, source: str = "restart") -> None:
        """停旧前把执行历史存一份(1230 用户裁定:强停的闸③不再看执行历史,改为保全;
        1231 从「重启引擎」job 推广到应用自己停旧的五条路)。

        引擎的执行历史只活在进程内存里,停旧(正常停或强停)即丢。这里取 GET /history 的完整应答
        (不带 max_items),非空就原样落进引擎家 logs 目录,文件名带 UTC 时间戳;为空不落空文件。
        存不到——接口报错、超时、写盘失败——一律不拦停旧(本方法不抛),但要在侧车日志与引擎日志
        (engine.log,与存档同目录)里明说「执行历史没存下来」。

        source=谁停的旧(_HISTORY_ARCHIVE_SOURCES 的键),决定日志前缀与存档文件名片段;
        "restart"=「重启引擎」按钮,输出逐字节不变。port 为 0(没识别到端口)时不发请求:
        engine_url(None) 会回落去读账本口,那是别的引擎的历史,不能错存——只记一句、照常停旧。
        """
        if source not in _HISTORY_ARCHIVE_SOURCES:
            source = "restart"
        label, file_tag = _HISTORY_ARCHIVE_SOURCES[source]
        tail = "照常重启" if source == "restart" else "照常停旧重启"

        def note(message: str) -> None:
            print(f"[image-sidecar] comfy-engine: {message}", flush=True)
            self._append_engine_log(message)

        if not port:
            note(f"{label}:未识别到端口,执行历史无处可读,{tail}")
            return
        try:
            history = _get_json(f"{self.engine_url(port)}/history", timeout=ENGINE_HISTORY_ARCHIVE_TIMEOUT_S)
        except Exception as exc:  # noqa: BLE001 — 存不到不拦重启,只记日志
            note(f"{label}:执行历史没存下来(读 /history 失败: {exc.__class__.__name__}: {exc}),{tail}")
            return
        count = _history_count(history)  # None=形状认不出:不是空,照样原样存
        if count == 0:
            note(f"{label}:执行历史为空,没有要存的(端口 {port})")
            return
        try:
            target = cm.engine_log_path().parent / f"{file_tag}-{_utc_timestamp()}.json"
            target.parent.mkdir(parents=True, exist_ok=True)
            partial = target.with_name(target.name + ".partial")
            partial.write_text(json.dumps(history, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
            os.replace(partial, target)  # 整份写完才换上正式文件名,不留写一半的存档
        except Exception as exc:  # noqa: BLE001 — 存不到不拦重启,只记日志
            note(f"{label}:执行历史没存下来(写盘失败: {exc.__class__.__name__}: {exc}),{tail}")
            return
        note(f"{label}:停旧前已存执行历史({count if count is not None else '形状未识别'} 条)→ {target}")

    def _append_engine_log(self, message: str) -> None:
        """往引擎日志(engine.log)追加一行侧车说明;写不进去只在侧车日志里说一声,绝不抛。

        引擎日志是引擎进程 stdout 的落点;本管理器只在「重启引擎」存档执行历史这类要与存档对账的
        场景插话(看门狗子进程往里记回收结果是同一做法)。行首带 [image-sidecar] 标明出处,不冒充
        引擎自己的输出。
        """
        line = f"[image-sidecar] comfy-engine: {message}"
        try:
            path = cm.engine_log_path()
            path.parent.mkdir(parents=True, exist_ok=True)
            with open(path, "a", encoding="utf-8") as handle:
                handle.write(line + "\n")
        except Exception as exc:  # noqa: BLE001 — 记日志失败不影响重启
            print(f"[image-sidecar] comfy-engine: 引擎日志追加失败({exc.__class__.__name__}): {line}", flush=True)

    def _registered_engine_pids(self) -> list[int]:
        """名下在册的引擎相关 pid(自持进程、收编实例、各自待回收的后代),去重保序;裸读快照不持锁。"""
        proc = self._proc
        candidates = [getattr(proc, "pid", None), getattr(self, "_adopted_pid", None)]
        candidates += [pid for pid, _ in getattr(self, "_adopted_descendants", [])]
        candidates += [pid for pid, _ in getattr(self, "_retired_descendants", [])]
        return list(dict.fromkeys(
            pid for pid in candidates if isinstance(pid, int) and pid > 0 and pid != os.getpid()))

    def _force_stop_hint(self) -> str:
        """最近一次三道闸强停被拒的原因(大白话括注);没被拒过=空串。"""
        code = getattr(self, "_force_stop_refusal", None)
        if not code:
            return ""
        return f"(未强停的原因:{_FORCE_STOP_REFUSAL_HINTS.get(code, code)})"

    def _instance_age(self, pids: list[int], port: int) -> float | None:
        """停旧候选实例的年龄(秒;1231):pids 非空取它们的,空表(只知道口)取口的监听者。
        多个取最老的——任一不在冷启动窗内就不算冷启动;一个都读不到=None。"""
        candidates = list(pids) if pids else (_port_listener_pids(port) if port else [])
        ages = [age for age in (_process_age_seconds(pid) for pid in candidates) if age is not None]
        return max(ages) if ages else None

    def _first_readable_listen_port(self, pids: list[int]) -> int:
        """读队列与执行历史用的口(实例没自称端口时;1231):逐个 pid、逐个监听口试 /queue,第一个读得到
        (不是 unknown)的即它;都没有=0。只在 start_sync 枚举到实例那一处调(其余停旧路口的口恒有值)。"""
        for pid in pids:
            for candidate in _pid_listen_ports(pid):
                if self._queue_state(candidate)["state"] != ENGINE_QUEUE_STATE_UNKNOWN:
                    return candidate
        return 0

    def _retire_gate(self, port: int, pids: list[int], source: str, *, recheck: bool = False) -> str | None:
        """停旧前的队列闸(1231;五个停旧路口同一判据)。None=可以停旧;否则=原因码
        ("queue_busy" | "queue_unreadable"),大白话取 _RETIRE_REFUSAL_HINTS(照 _force_stop_hint 的做法)。
        原因同时写侧车日志。

        队列忙=拒(不读 /history,不停旧)。读不到队列(没口/拿不到/形状不对)时看实例年龄:创建不到
        HEALTH_TIMEOUT_S 秒=冷启动窗内(引擎刚起还没应答),照旧停旧重启,否则 1227 那类「收编门
        过不了」的自愈会卡死;超出窗口、或年龄读不到,按忙处理、拒(与 0929 R1「看不清就动手=拒」同一口径)。
        pids=这台实例的进程号(枚举得到的);只知道口时传空表,年龄按口的监听者算。
        recheck=True=临停复核(存档之后、动手之前):只看「变忙」,读不到不拦(首判已按年龄判过),只记一笔。
        """
        label = _HISTORY_ARCHIVE_SOURCES[source][0]
        queue = self._queue_state(port)
        where = f"pid {pids or '未知'},端口 {port or '(未识别到端口)'}" + (";停旧前复核" if recheck else "")
        if queue["state"] == ENGINE_QUEUE_STATE_BUSY:
            print(f"[image-sidecar] comfy-engine: {label}:引擎忙，本次不停旧"
                  f"(执行中 {queue['running']} 条,排队 {queue['pending']} 条;{where})", flush=True)
            return "queue_busy"
        if queue["state"] == ENGINE_QUEUE_STATE_UNKNOWN:
            if recheck:
                print(f"[image-sidecar] comfy-engine: {label}:停旧前复核读不到队列(首判已放行),照旧停旧({where})",
                      flush=True)
                return None
            age = self._instance_age(pids, port)
            if age is None or age >= HEALTH_TIMEOUT_S:
                why = ("实例创建时间读不到" if age is None
                       else f"实例已创建 {age:.0f} 秒,超出冷启动窗 {HEALTH_TIMEOUT_S:g} 秒")
                print(f"[image-sidecar] comfy-engine: {label}:读不到引擎队列,且{why},按忙处理，本次不停旧({where})",
                      flush=True)
                return "queue_unreadable"
            print(f"[image-sidecar] comfy-engine: {label}:冷启动窗内的实例(创建约 {age:.0f} 秒前,"
                  f"窗口 {HEALTH_TIMEOUT_S:g} 秒)读不到队列,照旧停旧重启({where})", flush=True)
        return None

    def _orphan_is_comfyui(self, port: int) -> bool:
        """孤儿收编门槛:端口必须应答 /system_stats 且形状像 ComfyUI。

        09-08 加固①:此前只看「端口有 JSON 应答」就把进程收编——撞端口的其它
        服务、或停在半启动态的旧引擎都会被误认为就绪,后续 object_info 直接
        读到旧进程的节点表(卸载插件后节点数不降级的假象来源)。
        """
        try:
            stats = _get_json(f"{self.engine_url(port)}/system_stats", timeout=3.0)
        except (OSError, error.URLError, json.JSONDecodeError, EngineOpError):
            return False
        return isinstance(stats, dict) and ("system" in stats or "devices" in stats)

    def _engine_bridge_token(self, port: int) -> str | None:
        """引擎 /my_bridge/config 下发的 bridgeToken;None=端点不在(外部 ComfyUI)或瞬断。"""
        try:
            payload = _get_json(f"{self.engine_url(port)}/my_bridge/config", timeout=3.0)
        except (OSError, error.URLError, json.JSONDecodeError, EngineOpError):
            return None
        token = payload.get("bridgeToken") if isinstance(payload, dict) else None
        return token if isinstance(token, str) else None

    def _engine_speaks_bridge(self, port: int) -> bool:
        """端口引擎血统探针(1019 M2,§八 Q6/G3):/my_bridge/config 有 JSON dict
        应答=漫影自家血统(该端点由漫影自研节点独有提供,真外部 ComfyUI 没有)。

        判据=端点存在性,**不用令牌值**——_engine_bridge_token 对「端点不在(真
        外部)」与「端点在但 token 字段缺失/非串」都返回 None,靠令牌值分不开
        两类,按值判血统有误杀真外部进程的风险(G3);令牌空/失配仅作后续
        「需带令牌重拉」的辅助信号。异常/非 dict 应答=端点不在,如实 False。
        """
        try:
            payload = _get_json(f"{self.engine_url(port)}/my_bridge/config", timeout=3.0)
        except (OSError, error.URLError, json.JSONDecodeError, EngineOpError):
            return False
        return isinstance(payload, dict)

    def _adopt_token_mismatch(self, port: int) -> bool:
        """收编令牌核验(0928 环b):引擎令牌≠本管理器此刻可注入的令牌才报真。

        两类如实放行(保持旧收编语义,不自愈):①本管理器自身解析不出令牌
        (env+config 双缺——重启也注入不了令牌,徒劳空转);②引擎无
        /my_bridge/config(外部 ComfyUI 实例,不属本轮病灶,不越权杀外部进程)。
        """
        expected = bridge_contract.resolve_bridge_token()
        if not expected:
            return False
        engine_token = self._engine_bridge_token(port)
        if engine_token is None:
            return False
        return engine_token != expected

    def _retry_retired_descendants(self) -> bool:
        if os.name != "nt":
            return True
        with self._lock:
            pending = list(self._retired_descendants)
            unresolved = self._retired_stop_unresolved
        stopped = not unresolved
        if pending:
            stopped, pending, retry_unresolved = _windows_retry_pending_descendants(pending)
            unresolved = unresolved or retry_unresolved
        with self._lock:
            self._retired_descendants = pending
            self._retired_stop_unresolved = unresolved
        return stopped and not pending and not unresolved

    def _retire_orphan_engine(self, port: int, *, extra_pids: list[int] | None = None) -> bool:
        """令牌失配孤儿的停旧回收(自愈第一步;单引擎纪律=先停旧再启新)。

        只杀端口监听者(引擎恒独立会话=组长,整组回收其子孙);找不到监听者
        或终止不掉都返回 False——由调用方大白话报错收场,绝不带着旧引擎去
        启第二台。
        0929 动态续接:extra_pids=进程枚举发现的补充停旧名单(冷启动窗引擎
        尚未绑口/跑在非账本口时 lsof 找不到监听者的兜底)——逐个经
        _pid_is_home_engine 现查身份(防 pid 复用)后并入,滤自身,与监听者
        名单去重;默认 None 时与旧签名行为逐字节一致(既有 0928 自愈路径
        与其测试零变化)。
        1001 低风险池:停旧口取自额外实例 argv 自称——引导窗内可能与自持
        引擎的实际监听口撞车(额外实例绑口失败/尚未绑口时,监听者恰是自持
        引擎),旧实现照杀=误杀自持健康引擎。杀前对自持存活 pid(_proc 在册
        且 poll() 存活;裸读快照镜像守卫循环零锁纪律)一律豁免并打日志,
        真孤儿(不在册监听者)照旧停。
        1230 R4:本函数签名与默认行为不变;「停旧再重启」链路改调薄壳
        _retire_orphan_for_restart(停旧没停掉时回退三道闸强停),守卫节拍/快路径
        的额外实例收敛照旧直调本函数、不接入强停。
        """
        own_proc = self._proc
        own_pid = own_proc.pid if (own_proc is not None and own_proc.poll() is None) else None
        if not self._retry_retired_descendants():
            return False
        listeners = [pid for pid in _port_listener_pids(port) if pid != os.getpid()]
        if own_pid is not None and own_pid in listeners:
            listeners = [pid for pid in listeners if pid != own_pid]
            print(f"[image-sidecar] comfy-engine: 端口 {port} 的监听者(pid {own_pid})"
                  "是本管理器自持的引擎实例,停旧豁免(额外实例自称端口与自持引擎撞车,"
                  "只停额外实例)", flush=True)
        pids = set(listeners)
        for pid in extra_pids or []:
            if pid <= 0 or pid == os.getpid() or pid == own_pid or pid in pids:
                continue
            created = _windows_process_created(pid) if os.name == "nt" else None
            if os.name == "nt" and created is None:
                if _pid_alive(pid):
                    return False
                continue
            if not _pid_is_home_engine(pid):
                continue
            if os.name == "nt" and _windows_process_created(pid) != created:
                return False
            pids.add(pid)
        if not pids:
            return False
        if os.name == "nt":
            identities: dict[int, int] = {}
            for pid in sorted(pids):
                created = _windows_process_created(pid)
                if created is None:
                    if _pid_alive(pid):
                        return False
                    continue
                if not _pid_is_home_engine(pid):
                    return False
                if _windows_process_created(pid) != created:
                    return False
                identities[pid] = created
            state: dict = {}
            stopped = _terminate_pids(sorted(pids), pid_created=identities, state=state)
            with self._lock:
                self._retired_descendants = list(state.get("pending", ()))
                self._retired_stop_unresolved = bool(state.get("unresolved", False))
            return stopped
        return _terminate_pids(sorted(pids))

    def _retire_orphan_for_restart(self, port: int, *, extra_pids: list[int] | None = None) -> bool:
        """「停旧再重启」链路用的停旧薄壳(1230 R4 用户裁定)。

        先走既有停旧 _retire_orphan_engine(签名与调用方式不变,既有测试的桩照旧接得上);
        没停掉才回退到三道闸强停 _force_retire_unhealthy——闸不齐照旧如实回报 False,
        行为与现在完全一样。强停的根候选=监听者+枚举 pid,滤自身与自持实例(既有豁免纪律),
        每个根在强停里再过一遍身份核实。强停成功=待回收名单一并清空。
        非 Windows 停旧本就带 SIGKILL 升级,不接入。
        """
        # 调用形态与各调用点原先逐字一致(既有测试按 (port) / (port, extra_pids=[…]) 记调用)
        retired = (self._retire_orphan_engine(port, extra_pids=extra_pids) if extra_pids is not None
                   else self._retire_orphan_engine(port))
        if retired:
            return True
        if os.name != "nt":
            return False
        own_proc = self._proc
        own_pid = own_proc.pid if (own_proc is not None and own_proc.poll() is None) else None
        roots = sorted({pid for pid in [*_port_listener_pids(port), *(extra_pids or [])]
                        if pid > 0 and pid != os.getpid() and pid != own_pid})
        stopped = self._force_retire_unhealthy(port, roots)
        if stopped:
            with self._lock:
                self._retired_descendants = []
                self._retired_stop_unresolved = False
        return stopped

    def _force_retire_unhealthy(self, port: int, roots: list[int], *, allow_owned: bool = False) -> bool:
        """带三道闸的强制停止(1230 R4 用户裁定;仅 Windows,其余平台恒 False)。

        病灶:Windows 停旧只发安全退出信号并如实回报,显卡上下文坏死的引擎理都不理,
        「停旧再重启」链路全数倒在停旧上。裁定:仅当三样同时成立,并且安全退出信号
        等过现有宽限期(STOP_TERM_WAIT_S)仍没退,才 TerminateProcess:
          ①身份核实是自家引擎——根进程过 _pid_is_home_engine(沿用现有判法,不另造),
            创建时间读得出且前后一致,进程树由 _bind_tree 绑定(发信方同一把尺);
            端口的占用者必须全在绑定的树里(别家程序占着口=不动手);
          ②引擎当前不健康——health_reading 的不健康原因码(与 status 同一读数);
          ③队列空——/queue 拿得到且 running 与 pending 都是 0(拿不到不算满足)。只看队列,不看
            执行历史(1230 用户裁定放宽:渲染中途显卡坏死时失败的那一单会进执行历史,拿历史当闸
            会让「重启引擎」在最需要它的时候被拒;执行历史改由重启 job 停旧前存档)。
        任一闸不满足=回 False,行为与现在完全一样(原因码记在 _force_stop_refusal)。
        动手前把 ②③ 再核一遍(等待期间恢复/来单即收手);强停只按绑定的 (pid, 创建时间)
        逐个来,后代先、根进程后。roots=候选根(监听者+枚举 pid 或名下在册的引擎进程);
        allow_owned=False 时名下自持的引擎进程不算目标(停旧豁免纪律),只有「重启引擎」
        job 明示 True。
        """
        self._force_stop_refusal = None

        def _refuse(code: str) -> bool:
            self._force_stop_refusal = code
            print(f"[image-sidecar] comfy-engine: 端口 {port or '(未绑口)'} 的引擎停旧未停掉,"
                  f"未强停({code}:{_FORCE_STOP_REFUSAL_HINTS.get(code, code)})", flush=True)
            return False

        if os.name != "nt":
            return _refuse("unsupported_platform")
        if not port:
            return _refuse("not_unhealthy")
        # 闸②:引擎当前不健康
        healthy, unhealthy_reason = self.health_reading(port)
        if healthy or not unhealthy_reason:
            return _refuse("not_unhealthy")
        # 闸③:队列空
        empty, refusal = self._queue_empty(port)
        if not empty:
            return _refuse(refusal or "queue_unreadable")
        # 闸①:身份核实(根进程 + 进程树绑定;口的占用者须在树里)
        own_proc = self._proc
        own_pid = own_proc.pid if (own_proc is not None and own_proc.poll() is None) else None
        verified: dict[int, int] = {}
        for pid in sorted(set(roots)):
            if pid <= 0 or pid == os.getpid() or (not allow_owned and pid == own_pid):
                continue
            created = _windows_process_created(pid)
            if (created is None or not _pid_alive(pid, created) or not _pid_is_home_engine(pid)
                    or _windows_process_created(pid) != created):
                continue
            verified[pid] = created
        if not verified:
            return _refuse("identity_unverified")
        bound: dict[int, int] = {}
        trees: dict[int, dict[int, int]] = {}
        for pid, created in verified.items():
            identities = _windows_bound_identities(pid, created)
            if identities:
                trees[pid] = identities
                bound.update(identities)
        if not bound:
            return _refuse("tree_unbound")
        holders = _port_listener_pids(port)
        if not holders:
            return _refuse("port_holder_unknown")
        if any(holder not in bound for holder in holders):
            return _refuse("port_holder_unbound")
        # 三闸齐:再发一次安全退出信号,等满现有宽限期(发信方广播失败会立即返回——补睡到满)。
        # 已包含在前面某棵核实过的树里的根(如 venv 启动器→真解释器)不重复发信、不重复等。
        started = time.monotonic()
        covered: set[int] = set()
        for pid, created in verified.items():
            if pid in covered:
                continue
            state: dict = {}
            try:
                _windows_send_ctrl_c(pid, STOP_TERM_WAIT_S, pid_created=created, state=state)
            except OSError:
                pass
            covered.update(trees.get(pid, {}))
        remaining = STOP_TERM_WAIT_S - (time.monotonic() - started)
        if remaining > 0:
            time.sleep(remaining)
        if not any(_pid_alive(pid, created) for pid, created in bound.items()):
            return True  # 等宽限期间自己退了,不必强停
        # 强停前复核:等宽限期间引擎恢复/来单=收手(下次启动走收编)
        healthy, unhealthy_reason = self.health_reading(port)
        if healthy or not unhealthy_reason:
            return _refuse("not_unhealthy")
        empty, refusal = self._queue_empty(port)
        if not empty:
            return _refuse(refusal or "queue_unreadable")
        for pid in sorted(bound, key=lambda item: (item in verified, item)):  # 后代先、根进程后
            if _pid_alive(pid, bound[pid]) and not _windows_terminate_identity(pid, bound[pid]):
                print(f"[image-sidecar] comfy-engine: 强制结束引擎进程失败(pid {pid})", flush=True)
        if any(_pid_alive(pid, created) for pid, created in bound.items()):
            return _refuse("still_alive")
        if _port_listener_pids(port):
            return _refuse("port_still_held")
        print(f"[image-sidecar] comfy-engine: 端口 {port} 的引擎在跑但不健康、队列空、身份已核实,"
              f"安全退出信号等过 {STOP_TERM_WAIT_S:g} 秒仍未退出——已强制结束进程树 "
              f"{sorted(bound)}", flush=True)
        return True

    def _converge_extra_home_instances(self, proc, *, source: str = "快路径", log_gate=None) -> None:
        """快路径单实例收敛(0929 深审 R1 行为修复):枚举自家实例,多余的停旧。

        病灶:自管引擎活着时旧快路径提前 return,永不到达 start_sync 下方的主
        枚举——外部会话(keeper/终端)此时再拉一台自家实例即双活,而生图流量
        无从察觉:生图 ensure 在自管引擎健康时于 ensure_engine_ready 直接
        return、不进 start_sync(唯收编态 _proc=None 时才每次入 start_sync,
        走的是冷路径主枚举、不缺检测);触达快路径的流量(自管进程仍活的
        预热/不健康窗 ensure 等)又被提前放行,枚举永不发生。修法:快路径放行
        前枚举一次(排除本管理器自持引擎 pid,收敛决策=纯函数
        _extra_home_instances),发现额外自家出身实例→按既定 retire 纪律收敛
        (_retire_orphan_engine=lsof 监听者
        +枚举 pid 兜底+杀前身份复核+自持豁免+_terminate_pids,多余的停掉、
        自持的保留);
        枚举不可用(None)→不阻塞不放行错乱(已有引擎在跑、快路径不启新的),
        打日志如实记「唯一性未证」。热路径纪律(生图 ensure 在自管引擎不健
        康/预热窗触达本路,收敛动作不得拖垮它):本方法
        自身绝不抛错(调用方另有兜底),停旧失败也不抛——如实打日志由用户处置,
        绝不为收敛拖垮生图。

        0930 场景B收官:守卫节拍(_guard_beat_converge)复用本方法做同一份
        收敛(防两处漂移)。source=日志前缀(节拍传「守卫节拍」;默认「快路径」
        =既有输出逐字节不变);log_gate=日志限频门(类别→是否放行;None=每
        触达一发,快路径现状语义)——节拍 3 秒一拍,不限频会把「唯一性未证」/
        停旧失败刷成每分钟 20 条。

        画布 RSS 测量会话:不按单实例纪律停别人的实例——会话中记一条回执后直接
        返回,不枚举、不停旧(守卫节拍与快路径都经本方法,一处生效);会话外不变。
        """
        if canvas_rss_session.converge_skipped(source):
            return

        def _log(category: str, message: str) -> None:
            if log_gate is not None and not log_gate(category):
                return
            print(message, flush=True)

        home_procs = _engine_home_processes()
        if home_procs is None:
            _log("enum-unavailable",
                 "[image-sidecar] comfy-engine: " + source + ":引擎进程枚举不可用,"
                 "本机唯一性未证(已有引擎在跑、不启新的;若外部另拉了实例请手动关闭)")
            return
        extras = _extra_home_instances(home_procs, getattr(proc, "pid", None))
        if not extras:
            return
        _log("extras-found",
             f"[image-sidecar] comfy-engine: {source}:发现 {len(extras)} 台额外的漫影 ComfyUI 实例"
             f"(pid/口 {[(info['pid'], info['port']) for info in extras]}),"
             "按单实例纪律停止多余的实例(自持的保留)")
        for info in extras:
            retire_port = info["port"] if isinstance(info["port"], int) else 0
            if not self._retire_orphan_engine(retire_port, extra_pids=[info["pid"]]):
                _log("retire-failed",
                     f"[image-sidecar] comfy-engine: {source}:多余的漫影 ComfyUI 实例"
                     f"(pid {info['pid']},端口 {retire_port or '(未绑口)'})停不下来"
                     "(找不到或终止不了监听进程);请手动关闭该 ComfyUI 进程,以免双引擎占资源)")

    def _guard_converge_log_gate(self, category: str) -> bool:
        """守卫节拍收敛的日志限频门:同类别窗口(GUARD_CONVERGE_LOG_INTERVAL_S)
        内只放行一发。单写者=guard 线程(唯一调用方 _guard_beat_converge),
        dict 读写 GIL 原子,不加锁——引入 _lock 会与 start/stop 锁序交叉,
        违背收敛体零锁纪律。
        """
        now = time.monotonic()
        # 「从未记录」用 None 判,不能拿 0.0 当缺省再与单调钟比:单调钟从开机起算,
        # 开机未满一个窗口的机器(如 CI runner、刚重启的开发机)上首条日志会被误吞。
        last = self._guard_converge_log_at.get(category)
        if last is not None and now - last < GUARD_CONVERGE_LOG_INTERVAL_S:
            return False
        self._guard_converge_log_at[category] = now
        return True

    def _guard_beat_converge(self, proc) -> None:
        """守卫节拍收敛薄壳(0930 场景B收官):自管引擎活着也逐拍收敛多余自家实例。

        病灶:R1 快路径收敛住在 start_sync 内——自管引擎健康且令牌正确时
        (R2 语义 running=True 是正确上报、闸门不放行是对的),纯视图切换/
        挂载 ensure 结构性到不了 start_sync,外部(如另一 AI 会话)再拉一台
        自家出身实例即双活,该窗内无人收敛(0929 续接役唯一遗留)。修法:
        守卫节拍(App 常驻心跳,零新进程零前端改动)在「proc 活着」分支逐拍
        做同一份收敛(共用 _converge_extra_home_instances,决策纯函数/retire
        纪律/枚举三态语义与快路径同源,防两处漂移)。

        锁纪律:start_sync 全程持 _start_lock(冷启动健康等待最长 120s+)——
        本薄壳只做非阻塞 try-acquire,拿不到=start_sync 在途(其快路径自带
        一次收敛),跳过本拍;严禁阻塞 acquire(节拍主体=引擎死活检测,拖垮
        即检测断)。收敛体保持零 _lock/_teardown_lock(与 start(start→
        teardown→state)/stop(teardown→state)锁序无交叉,无死锁窗)。守卫
        线程无全局兜底:任何异常在此吞掉只打日志(经限频门),绝不让 daemon
        守卫静默死(镜像快路径热路径包裹纪律)。枚举不可用(None)语义不动:
        纯守不杀,收敛体自带「唯一性未证」日志。与 stop 并发:stop 只 reap
        自持 _proc,retire 中的额外实例不受影响;stop 置 _stopping 后节拍
        顶闸让收敛自然停拍。每拍成本=一个 ps 子进程(毫秒级;枚举超时上限
        5s);收敛动作最长的退休等待(SIGTERM 10s+SIGKILL 5s)会顺延当拍,
        自身引擎崩溃检测窗相应拉长=已知代价(定制代码地图记档)。
        """
        if not self._start_lock.acquire(blocking=False):
            return  # start_sync 在途:它自己的快路径会收敛一次,本拍让路
        try:
            self._converge_extra_home_instances(
                proc, source="守卫节拍", log_gate=self._guard_converge_log_gate)
        except Exception as exc:  # noqa: BLE001 — 守卫线程存活纪律:吞异常防 daemon 静默死
            if self._guard_converge_log_gate("converge-error"):
                print(f"[image-sidecar] comfy-engine: 守卫节拍实例收敛异常({exc}),本拍跳过", flush=True)
        finally:
            self._start_lock.release()

    def start_sync(self, progress=None, from_guard: bool = False, *, expected_generation: int | None = None,
                   allow_adoption: bool = True) -> dict:
        """同步启动(启动 job 与插件链内部复用)。已健康=收编孤儿进程直接就绪。

        09-11 深审 P2 根修:启动全程持 _start_lock 串行——原实现「判活→Popen」
        之间裸奔秒级窗口(含孤儿探测 HTTP),job 线程与生图 ensure_engine_ready
        并发穿窗=双拉引擎(双进程/端口决议两次/账本口被后写覆盖,双实例风暴
        同型病灶)。快路径同步补健康校验:proc 活着≠就绪,预热的后到者等到真
        健康才放行,不再假阳性顶着「running」把生成流量放进连接拒绝。
        09-14 P1:from_guard=崩溃守卫拉起;spawn 提交进 _lock 并核对守卫仍在
        岗,杜绝「守卫过检后用户 stop、守卫照拉」的停止后复活;健康等待期以
        停止代数核对插队的 stop 请求(见 _await_startup_health)。
        0928 环b:收编前核验引擎桥令牌(_adopt_token_mismatch)——失配(keeper/
        终端无令牌拉起)自愈:停旧再走正常 spawn 注入正确令牌,不再带病收编。
        0929 动态续接:ps 枚举发现「自家出身」实例(venv+main.py 双判据,与
        cm 家解析同源)优先于账本口孤儿处理——漂移口实例被收编(账本回写发现
        口)/未过收编门(冷启动/令牌失配)一律先停旧再 spawn,堵死 auto-shift
        换口拉出第二实例的唯一性破洞;多台自家实例全部停旧后 spawn 一台;
        allow_adoption=False(restart 深二级流)对枚举发现同样拒绝收编与停旧。
        0929 深审 R1:枚举不可用(Windows 无 ps/工具缺失/超时/异常)=None,
        绝不降级当空表——「全机无自家实例」不可证时 spawn=盲启第二台(漂移
        实例占非账本口、账本口空闲的实弹红条),故一律拒绝拉起新实例;不
        spawn 的账本口纯收编(HTTP 核验)与令牌失配时的「不看清就动手=拒」
        同口径,停旧自愈在枚举不可用时同样拒绝执行。
        0929 深审 R1 快路径窗(already_running 分支):自管引擎活着时旧快路径
        提前 return 永不枚举——外部会话再拉一台自家实例即双活。现放行前收敛
        一次(多余停掉、自持保留;枚举 None 不阻塞只记「唯一性未证」),任何
        异常不抛(热路径,见 _converge_extra_home_instances)。
        1231(停旧先看队列、先存档):下面三处停旧(枚举到的自家实例、自家脱管引擎、
        令牌失配)统一「队列闸 → 存档 → 临停复核 → 停旧」;闸拒抛 EngineRetireRefused
        (EngineOpError 子类),不 spawn。见 _retire_gate。
        """
        with self._lock:
            start_gen = self._stop_generation if expected_generation is None else expected_generation
            self._check_start_generation(start_gen, from_guard)
        if not cm.engine_installed():
            raise EngineOpError("ComfyUI 引擎尚未安装,请先安装")
        holder = engine_lock_holder()
        if holder is not None:
            raise EngineOpError(
                f"引擎正被另一个漫影进程管理(pid {holder.get('pid')},{holder.get('note') or '未知来源'}),"
                "已拒绝启动以防互踩;确认没有其他会话后,删除 engine.lock 可解除"
            )
        # 画布 RSS 测量会话:「只许守卫」期间(单次 TERM 已发出、新一代尚未验封)非守卫
        # 调用在取 _start_lock 之前拒绝,不碰任何进程状态;本次 from_guard 同时记下供
        # 验封回执取用。会话外恒 None,行为不变。
        refusal = canvas_rss_session.start_refusal(from_guard)
        if refusal:
            raise EngineOpError(refusal)
        with self._start_lock, self._start_attempt(start_gen):
            with self._teardown_lock, self._lock:
                self._check_start_generation(start_gen, from_guard)
                if not acquire_engine_lock("engine-manager"):
                    raise EngineOpError("无法取得 ComfyUI 引擎管理权,已拒绝启动以防互踩")
                already_running = self._proc is not None and self._proc.poll() is None
                proc = self._proc
            if not self._retry_retired_descendants():
                raise EngineOpError("上一次引擎停机仍有未回收后代或身份未明,已保留引擎锁;请确认残余进程退出后重试")
            # 0924 装机链补丁:覆盖装机不触发安装/更新 job,my-nodes 种子漂移无人
            # 投递(H5 轮实弹:引擎侧栏令牌链断=403 取不到工作流)。spawn/收编前
            # 补同步;失败不拦启动(引擎可暂跑旧包,下次拉起再试)。
            from . import plugin_manager as _pm  # 懒加载防循环(同安装 job 先例)
            try:
                if _pm.my_nodes_drifted():
                    _pm.sync_my_nodes()
            except _pm.MyNodesSafetyError:
                raise
            except Exception as exc:  # noqa: BLE001 — 普通补同步失败不拦启动
                print(f"[image-sidecar] comfy-engine: my-nodes 补同步失败({exc}),启动继续", flush=True)
            # 1004 design §十六 Step1:道劫数据位(引擎家 daojie-data)同款漂移
            # 补同步——装机老包无数据位→候选链同目录产物兜底,新包首次启动自动
            # sync 出数据位(自迁移);失败不拦启动(同上款容错)。
            try:
                if _pm.daojie_data_drifted():
                    _pm.sync_daojie_data()
            except Exception as exc:  # noqa: BLE001 — 数据位补同步失败不拦启动
                print(f"[image-sidecar] comfy-engine: 道劫数据位补同步失败({exc}),启动继续", flush=True)
            # 1010 第三方节点种子链同款:无上游仓库的本地件(viggle-turbo)
            # 引擎家重建即蒸发,spawn 前漂移补投;失败不拦启动(同上款容错)。
            try:
                if _pm.seeded_custom_nodes_drifted():
                    _pm.sync_seeded_custom_nodes()
            except Exception as exc:  # noqa: BLE001 — 种子补同步失败不拦启动
                print(f"[image-sidecar] comfy-engine: 第三方节点种子补同步失败({exc}),启动继续", flush=True)
            if already_running:
                # 0929 深审 R1 快路径枚举窗:自管引擎活着≠全机唯一——旧快路径
                # 提前 return 永不到达下方主枚举,外部会话此时再拉一台自家实例
                # 即双活。放行前收敛一次(细节见 _converge_extra_home_instances);
                # 热路径纪律:枚举/收敛任何异常都不得抛错拖垮生图 ensure。
                try:
                    self._converge_extra_home_instances(proc)
                except Exception as exc:  # noqa: BLE001 — 热路径兜底:收敛绝不拖垮 ensure
                    print(f"[image-sidecar] comfy-engine: 快路径实例收敛异常({exc}),本次照常放行", flush=True)
                # 快路径探运行口优先:启动串钉口(--port)与账本口分叉时,账本口
                # 是死口——原实现干等 120 秒后假报「健康检查超时」(09-11 实弹)
                port = getattr(self, "_running_port", None) or cm.recorded_port()
                self._await_startup_health(port, stop_generation=start_gen)
                with self._lock:
                    self._check_start_generation(start_gen, from_guard)
                    self._check_start_process(proc)
                    self._stopping = False
                    self._enable_guard()
                    return {"running": True, "port": port}
            port = cm.recorded_port()
            # 0929 动态续接(单实例唯一性):候选=自家出身实例(ps 枚举)优先,
            # 账本口孤儿(既有 0928 语义)兜底。自家实例无论跑在账本口还是漂移口,
            # 枚举都按 argv 判据命中——优先序反转让自家实例先于账本口上的外部
            # ComfyUI 被处理:旧逻辑收编外部实例=自家漂移孤儿继续裸奔双实例。
            home_procs = _engine_home_processes()
            # 0929 深审 R1:枚举不可用=None,绝不降级当空表消费——「看不见」
            # ≠「没有」,唯一性不可证时 spawn=盲启第二台(实弹红条:漂移实例
            # 占 17005、账本口 17600 空闲,降级路径曾照样 spawn 第二台)。None
            # 只放行不 spawn 的账本口纯收编;一切停旧/重启动作一并拒绝。
            # 画布 RSS 测量会话:拒绝接管外来引擎——枚举到自家实例,或账本口有引擎应答,
            # 直接报错,不收编、不停旧(名下有存活子进程的已走上方快路径)。会话外恒 None。
            refusal = canvas_rss_session.foreign_engine_refusal(
                home_procs, port, lambda: bool(port) and self._orphan_is_comfyui(port))
            if refusal:
                raise EngineOpError(refusal)
            enumeration_failed = home_procs is None
            # 1231(停旧先看队列、先存档):本段三处停旧的来源——允许收编的调用方(自动拉起/守卫)
            # 记「自动拉起」;allow_adoption=False(restart 深二级流)记「维护重启」。
            retire_source = "auto-start" if allow_adoption else "maint-restart"
            if home_procs:
                # restart 背后是深二级 job 流(插件装/卸/更新/开关、引擎更新、
                # 复位、回滚,全走 allow_adoption=False):绝不收编漂移实例——
                # 收编=插件态旧实例假成功;retire=杀 restart 无所有权的进程
                # (spec:收编的外部端点无持有 PID,restart 须拒绝再收编而非
                # 谎报重启或杀未知进程)。
                if not allow_adoption:
                    ledger_port = cm.recorded_port()
                    ports = sorted({info["port"] for info in home_procs
                                    if isinstance(info["port"], int)})
                    drifted = [p for p in ports if p != ledger_port]
                    where = (f"非账本端口 {drifted}" if drifted
                             else f"账本端口 {ports}" if ports
                             else "未绑定端口")
                    # 1104 文案勘正:拒绝真因=实例非本会话拉起(无所有权),
                    # 端口可以恰为账本口——旧文案一律冠「非账本端口」误导排障
                    # (11-04 实弹:keeper 场景账本口 17001 被报成非账本)。
                    raise EngineOpError(
                        f"漫影 ComfyUI 实例正在运行({where},非本会话拉起),"
                        "无法确认其已重启;请先手动停止该实例后重试")
                if len(home_procs) > 1:
                    # 单实例纪律:发现多台自家出身实例→全部停旧后 spawn 一台
                    # (先停旧再启新;杀不干净如实报错收场,绝不带病启第二台)。
                    print(f"[image-sidecar] comfy-engine: 发现 {len(home_procs)} 台漫影 ComfyUI 实例"
                          f"(pid/口 {[(info['pid'], info['port']) for info in home_procs]}),"
                          "按单实例纪律全部停止后重启一台", flush=True)
                    if progress:
                        progress(10, "发现多台漫影 ComfyUI 实例,按单实例纪律全部停止后重启…")
                else:
                    info = home_procs[0]
                    discovered = info["port"]
                    adopted_created = (_windows_process_created(info["pid"])
                                       if os.name == "nt" else None)
                    adoption_identity_known = os.name != "nt" or adopted_created is not None
                    if (adoption_identity_known and isinstance(discovered, int)
                            and self._orphan_is_comfyui(discovered)
                            and not self._adopt_token_mismatch(discovered)):
                        with self._teardown_lock, self._lock:
                            self._check_start_generation(start_gen, from_guard)
                            current_created = (_windows_process_created(info["pid"])
                                               if os.name == "nt" else None)
                            if current_created != adopted_created:
                                raise EngineOpError(
                                    f"漫影 ComfyUI 实例(pid {info['pid']})身份已变化,拒绝接管;"
                                    "请确认无新实例后重试")
                            self._running_port = discovered
                            self._adopted_pid = info["pid"]
                            self._adopted_created = adopted_created
                            self._adopted_descendants = []
                            self._adopted_stop_unresolved = False
                            self._engine_started_at = time.time()  # 世代锚:收编落值
                            # Adoption restores managed state after an explicit restart.
                            self._stopping = False
                        # 账本回写发现口(镜像下方 spawn 路径写法:桥/execute/
                        # uploads/侧栏全按账本口寻址,不回写=引擎跑新口全 app
                        # 打旧口——09-11 实弹红条,不许再犯)
                        if discovered != cm.recorded_port():
                            cm.mutate_manifest(lambda m: m["engine"].update({"port": discovered}))
                        # 收编后强制刷新节点数(收编实例的插件态与本管理器缓存无关)
                        self._last_node_count = self.node_count()
                        with self._lock:
                            self._check_start_generation(start_gen, from_guard)
                            self._enable_guard()
                        if progress:
                            progress(100, f"接管了正在运行的 ComfyUI 实例(端口 {discovered})")
                        with self._lock:
                            self._check_start_generation(start_gen, from_guard)
                            return {"running": True, "port": discovered, "adopted": True}
                    # 收编门任一不通过(冷启动窗 HTTP 无应答/令牌失配)一律先停旧
                    # 再 spawn:实例可能尚未绑口或口非账本口(此时 lsof 找不到
                    # 监听者),_retire_orphan_engine 以枚举 pid 兜底——否则落入
                    # resolve_launch_port 的 auto-shift=换口 spawn 第二台(本役
                    # 要堵的洞原样复发)。
                    print(f"[image-sidecar] comfy-engine: 动态续接:pid {home_procs[0]['pid']}"
                          f"(端口 {home_procs[0]['port']})的漫影 ComfyUI 实例未过收编门"
                          "(冷启动或令牌失配),先停止旧实例再重启", flush=True)
                    if progress:
                        progress(10, "接管校验未通过,自动停止旧实例并以正确配置重启…")
                # 1231(停旧先看队列、先存档):按探测口分组——同一个非 0 探测口=同一台引擎(Windows 上
                # venv 启动器与真解释器命令行相同,会被枚举成两条),一组只存一份档、复核一次、停旧一次。
                # 探测口=自称口;没自称口(argv 不带 --port)就按 pid 找读得到 /queue 的监听口,找不到=0
                # (读不到队列,只能靠冷启动窗豁免)。停旧本身仍按原口 + 枚举 pid。
                retire_groups: list[tuple[list[dict], int, int]] = []  # (条目, 停旧口, 探测口),保持枚举顺序
                for info in home_procs:
                    retire_port = info["port"] if isinstance(info["port"], int) else 0
                    probe_port = retire_port or self._first_readable_listen_port([info["pid"]])
                    for group in retire_groups:
                        if probe_port and group[2] == probe_port:
                            group[0].append(info)
                            break
                    else:
                        retire_groups.append(([info], retire_port, probe_port))
                # 第一遍:每组看一次队列。任一组忙=一组都不停(多实例是异常态,顺序做会先停掉一台
                # 空闲的,才发现另一台忙)。闸拒=抛错收场,绝不带着旧引擎去启第二台。
                for entries, retire_port, probe_port in retire_groups:
                    refusal = self._retire_gate(probe_port, [entry["pid"] for entry in entries], retire_source)
                    if refusal:
                        raise EngineRetireRefused(
                            f"端口 {retire_port or '(未绑口)'}(pid {[entry['pid'] for entry in entries]})"
                            f"的漫影 ComfyUI 实例{_RETIRE_REFUSAL_HINTS[refusal]}")
                # 第二遍:存档(存不到不拦)→ 临停复核(变忙就收手)→ 一次停旧带走组内全部 pid。
                for entries, retire_port, probe_port in retire_groups:
                    pids = [entry["pid"] for entry in entries]
                    self._preserve_history_before_restart(probe_port, retire_source)
                    refusal = self._retire_gate(probe_port, pids, retire_source, recheck=True)
                    if refusal:
                        raise EngineRetireRefused(
                            f"端口 {retire_port or '(未绑口)'}(pid {pids})的漫影 ComfyUI 实例"
                            f"{_RETIRE_REFUSAL_HINTS[refusal]}")
                    # 1230 R4:停旧再重启链路——停旧没停掉时回退三道闸强停(闸不齐照旧 False)
                    if not self._retire_orphan_for_restart(retire_port, extra_pids=pids):
                        raise EngineOpError(
                            f"端口 {retire_port or '(未绑口)'} 的漫影 ComfyUI 实例未过收编门且无法停止"
                            "(找不到或终止不了监听进程);请手动关闭该 ComfyUI 进程后重试,以免出现双引擎")
            elif port and self._orphan_is_comfyui(port):
                if not allow_adoption:
                    # 1019 M2(§八 Q6/G3):restart 深二级流对「枚举空表+端口被占」
                    # 先探血统——端口引擎 /my_bridge/config 有 JSON dict 应答(漫影
                    # 自研节点独有端点)=自家脱管引擎(未被 M1 归一化判据枚举到的
                    # 第三种拉起形态兜底),走停旧自愈后落入正常 spawn(带令牌复活);
                    # 令牌值仅辅助信号(不用令牌值判血统)。端点不在=真外部
                    # ComfyUI → 维持原报错,不越权杀外部进程。
                    if not self._engine_speaks_bridge(port):
                        raise EngineOpError("端口仍由外部 ComfyUI 占用,无法确认其已重启;请先停止外部实例")
                    if enumeration_failed:
                        # 0929 R1 口径同源:枚举不可用时「看不清就动手=拒」——停旧后
                        # 须 spawn 一台新引擎,而「全机无其它自家实例」此刻不可证
                        # (半程自愈+潜在双引擎),如实报错,引擎原样留着由用户处置。
                        raise EngineOpError(
                            f"端口 {port} 引擎应答漫影桥端点(自家脱管实例),但本机"
                            "进程枚举不可用(无 ps/超时/Windows),无法安全执行停旧"
                            "自愈;请手动重启该 ComfyUI 实例,或恢复 ps 后重试")
                    print(f"[image-sidecar] comfy-engine: 端口 {port} 的占用者应答漫影桥"
                          "端点(自家脱管引擎)——自愈:停止旧实例并以正确令牌重启", flush=True)
                    if progress:
                        progress(10, "检测到未纳管的漫影引擎实例,自动停止旧实例并以正确配置重启(自愈)…")
                    # 1231:过闸 → 存档 → 临停复核 → 停旧(闸拒=EngineRetireRefused,引擎原样留着)。
                    refusal = self._retire_gate(port, [], retire_source)
                    if refusal:
                        raise EngineRetireRefused(f"端口 {port} 的漫影 ComfyUI 实例{_RETIRE_REFUSAL_HINTS[refusal]}")
                    self._preserve_history_before_restart(port, retire_source)
                    refusal = self._retire_gate(port, [], retire_source, recheck=True)
                    if refusal:
                        raise EngineRetireRefused(f"端口 {port} 的漫影 ComfyUI 实例{_RETIRE_REFUSAL_HINTS[refusal]}")
                    if not self._retire_orphan_for_restart(port):
                        raise EngineOpError(
                            f"端口 {port} 的漫影引擎实例无法停止(找不到或终止不了监听进程);"
                            "请手动关闭该 ComfyUI 进程后重试,以免出现双引擎")
                elif self._adopt_token_mismatch(port):
                    if enumeration_failed:
                        # 0929 深审 R1:枚举不可用时绝不执行停旧自愈——停旧后须
                        # spawn 一台新引擎,而「全机无其它自家实例」此刻不可证
                        # (看不清就动手=半程自愈+潜在双引擎);如实报错,引擎
                        # 原样留着由用户处置。
                        raise EngineOpError(
                            f"端口 {port} 引擎的桥令牌失效,但本机进程枚举不可用"
                            "(无 ps/超时/Windows),无法安全执行停旧自愈;"
                            "请手动重启该 ComfyUI 实例,或恢复 ps 后重试")
                    # 0928 环b 根修(侧栏 403 复发死锁):keeper/终端无令牌环境拉起的
                    # 引擎 env 存活期不可变,直接收编=侧栏打桥恒 403 直到手动重启。
                    # 自愈=停旧(杀不干净如实报错,绝不双引擎)后落入下方正常 spawn,
                    # launch_env 此刻决议的令牌(环a)随新进程注入。
                    print(f"[image-sidecar] comfy-engine: 收编核验:端口 {port} 引擎的桥令牌与侧车"
                          "不一致(无令牌环境拉起,env 存活期不可变)——自愈:停止旧实例并以正确令牌重启", flush=True)
                    if progress:
                        progress(10, "接管引擎令牌失效,自动停止旧实例并以正确令牌重启(自愈)…")
                    # 1231:过闸 → 存档 → 临停复核 → 停旧(闸拒=EngineRetireRefused,引擎原样留着)。
                    refusal = self._retire_gate(port, [], retire_source)
                    if refusal:
                        raise EngineRetireRefused(f"端口 {port} 的漫影 ComfyUI 实例{_RETIRE_REFUSAL_HINTS[refusal]}")
                    self._preserve_history_before_restart(port, retire_source)
                    refusal = self._retire_gate(port, [], retire_source, recheck=True)
                    if refusal:
                        raise EngineRetireRefused(f"端口 {port} 的漫影 ComfyUI 实例{_RETIRE_REFUSAL_HINTS[refusal]}")
                    if not self._retire_orphan_for_restart(port):
                        raise EngineOpError(
                            f"端口 {port} 的引擎实例令牌失效且无法停止(找不到或终止不了监听进程);"
                            "请手动关闭该 ComfyUI 进程后重试,以免出现双引擎")
                else:
                    with self._teardown_lock, self._lock:
                        self._check_start_generation(start_gen, from_guard)
                        self._running_port = port
                        self._adopted_pid = None
                        self._adopted_created = None
                        self._adopted_descendants = []
                        self._adopted_stop_unresolved = False
                        self._engine_started_at = time.time()  # 世代锚:收编落值
                        # Adoption restores managed state after an explicit restart.
                        self._stopping = False
                    # 收编后强制刷新一次节点数:孤儿进程的插件态(刚装/刚卸)与我们的
                    # _last_node_count 缓存无关,不刷新=状态行展示旧节点数假象。
                    self._last_node_count = self.node_count()
                    with self._lock:
                        self._check_start_generation(start_gen, from_guard)
                        self._enable_guard()
                    if progress:
                        progress(100, "接管了正在运行的 ComfyUI 实例")
                    with self._lock:
                        self._check_start_generation(start_gen, from_guard)
                        return {"running": True, "port": port, "adopted": True}
            if enumeration_failed:
                # 枚举不可用闸(0929 深审 R1):能走到这里=账本口无可收编实例,
                # 而全机是否另有自家实例不可证——spawn=盲启第二台(本闸要堵的
                # 洞),如实报错收场;账本口纯收编在上方分支已提前 return。
                raise EngineOpError(
                    "无法枚举本机 ComfyUI 进程(无 ps/超时/Windows),确认不了"
                    "是否已有漫影 ComfyUI 实例在运行;已拒绝启动以防出现双引擎。"
                    "请确认 ps 可用后重试,或手动关闭其它漫影 ComfyUI 实例")
            # 09-10 Desktop 式:端口决议(用户串 --port 优先,被占按策略;否则账本口顺延)
            port = resolve_launch_port(
                cm.engine_launch_args(), port, cm.engine_port_conflict_policy())
            # 决议结果回写账本:status/bridge/收件箱全按账本口寻址,不回写=引擎跑在
            # 新口而全 app 打旧口(深审 C1;用户口空闲路径此前零写入)
            if port != cm.recorded_port():
                cm.mutate_manifest(lambda m: m["engine"].update({"port": port}))
            if progress:
                progress(20, "启动引擎进程…")
            src = cm.engine_source_dir()
            if not (src / "main.py").is_file():
                raise EngineOpError("ComfyUI 源码目录不完整,请执行「复位」修复")
            argv = [str(cm.venv_python()), *build_launch_args(
                cm.engine_launch_args(), port, script=str(src / "main.py"),
                input_dir=str(cm.configured_input_dir()) if cm.load_manifest().get("inputDir") else None,
                output_dir=str(cm.configured_output_dir()) if cm.load_manifest().get("outputDir") else None,
                allow_lan=cm.engine_allow_lan_listen(),
            )]
            _write_extra_model_paths(cm.configured_models_dir())
            cm.engine_log_path().parent.mkdir(parents=True, exist_ok=True)
            # 显式 cwd=源码目录(相对资源解析),可执行文件与脚本全绝对路径(防漂移坑)
            # bridge 回写端点注入(swap 阶段1:my_generated → sidecar 17595)
            # 09-10 Desktop 式环境变量表(spawn 注入);桥契约变量后置=用户表不可遮蔽回写链。
            # 0928 环a 根修:令牌改 spawn 时刻决议(env→sidecar config.json controlToken),
            # 不再吃 import 时求值的 BRIDGE_TOKEN——无令牌 env 的宿主(keeper/终端)
            # 由此不再注入空令牌(侧栏打桥恒 403 的病根)。
            launch_env = {**os.environ,
                          **cm.engine_env_vars(),
                          "MYSTUDIO_BRIDGE_URL": bridge_contract.BRIDGE_URL,
                          "MYSTUDIO_BRIDGE_TOKEN": bridge_contract.resolve_bridge_token()}
            # 1004 design §十六定名:MYSTUDIO_DAOJIE_DATA dev 由 launch_env 注入
            # 真源家路径(对齐 MYSTUDIO_ART_SKILLS 先例口径)——仅 dev 仓库布局
            # 在位才注入,生产 Resources/backend 无 frontend 相对布局不注入(节点
            # 走引擎家 daojie-data/装机固定位);setdefault=用户/manifest 显式
            # env 不被遮蔽,桥契约变量仍后置不可遮蔽(上款纪律不变)。
            _daojie_truth_home = Path(__file__).resolve().parents[2] / (
                "frontend/assets/studio-manuals/art_skills/daojie_ink_guofeng/json")
            if _daojie_truth_home.is_dir():
                launch_env.setdefault("MYSTUDIO_DAOJIE_DATA", str(_daojie_truth_home))
            # spawn 提交进 _lock(09-14 P1):守卫拉起须核对守卫仍在岗(过检后
            # 用户 stop 的窗口),stop() 也持 _lock 摘引用——两序必居其一:先
            # 提交则 stop 摸到新引用照杀,后提交则此处直接拒拉。
            with self._teardown_lock, self._lock:
                self._check_start_generation(start_gen, from_guard)
                self._stopping = False
                if self._log_file is not None:
                    self._log_file.close()
                self._log_file = open(cm.engine_log_path(), "a", encoding="utf-8", buffering=1)
                spawn_kwargs = {}
                # Windows 独立隐藏控制台供定向 Ctrl-C；POSIX 独立会话供整组回收。
                if os.name == "nt":
                    startupinfo = subprocess.STARTUPINFO()
                    startupinfo.dwFlags |= 0x00000001
                    startupinfo.wShowWindow = 0
                    spawn_kwargs = {
                        "startupinfo": startupinfo,
                        "creationflags": 0x00000200 | 0x00000010,
                    }
                else:
                    spawn_kwargs["start_new_session"] = True
                self._proc = subprocess.Popen(argv, cwd=str(src), env=launch_env,
                                              stdout=self._log_file, stderr=subprocess.STDOUT,
                                              **spawn_kwargs)
                if os.name == "nt":
                    created = _windows_process_created_from_handle(
                        getattr(self._proc, "_handle", None))
                    if created is None:
                        raise EngineOpError("无法绑定 Windows 引擎身份;保留进程与锁供诊断")
                    self._proc._mystudio_pid_created = created
                self._adopted_pid = None
                self._adopted_created = None
                self._adopted_descendants = []
                self._adopted_stop_unresolved = False
                self._running_port = port  # 运行口随 spawn 落值(快路径/状态探测的真源)
                self._engine_started_at = time.time()  # 世代锚:spawn 落值
                proc = self._proc
            _spawn_engine_watchdog(proc, cm.engine_log_path())
            self._await_startup_health(port, progress=progress, stop_generation=start_gen)
            self._last_node_count = self.node_count()
            with self._lock:
                self._check_start_generation(start_gen, from_guard)
                self._check_start_process(proc)
                self._enable_guard()
            if progress:
                progress(100, "ComfyUI 引擎已就绪")
            with self._lock:
                self._check_start_generation(start_gen, from_guard)
                self._check_start_process(proc)
                return {"running": True, "port": port}

    def _check_start_process(self, proc) -> None:
        """Caller holds _lock; a stale HTTP success cannot prove child liveness."""
        if proc is None or self._proc is not proc or proc.poll() is not None:
            raise EngineOpError("引擎进程已退出或被替换,请查看日志:" + str(cm.engine_log_path()))

    def _check_start_generation(self, generation: int, from_guard: bool = False) -> None:
        """Called with _lock before committing state or returning startup success."""
        if self._shutdown_requested:
            raise EngineOpError("引擎正在退出,禁止启动")
        if self._stop_generation != generation:
            raise EngineOpError("引擎启动被停止请求取消")
        if from_guard and not self._guard_enabled:
            raise EngineOpError("引擎已被手动停止,取消本次自动拉起")

    @contextmanager
    def _start_attempt(self, generation: int):
        """Release failed startup resources only if this generation has no live child."""
        try:
            yield
        except Exception:
            with self._teardown_lock, self._lock:
                proc = self._proc
                adopted_pid = self._adopted_pid
                adopted_created = self._adopted_created
                retired_descendants = list(self._retired_descendants)
                retired_stop_unresolved = self._retired_stop_unresolved
                port = self._running_port
                managed_alive = proc is not None and proc.poll() is None
                managed_tree_alive = (
                    managed_alive
                    or (proc is not None and bool(getattr(proc, "_mystudio_stop_unresolved", False)))
                    or (proc is not None and any(
                        _pid_alive(pid, created)
                        for pid, created in getattr(proc, "_mystudio_pending_descendants", ())
                    ))
                )
                adopted_alive = adopted_pid is not None and _pid_alive(adopted_pid, adopted_created)
                adopted_tree_alive = (
                    adopted_alive
                    or self._adopted_stop_unresolved
                    or any(_pid_alive(pid, created) for pid, created in self._adopted_descendants)
                )
                retired_tree_alive = (
                    retired_stop_unresolved
                    or any(_pid_alive(pid, created) for pid, created in retired_descendants)
                )
                port_alive = (
                    os.name == "nt" and proc is None and adopted_pid is None
                    and isinstance(port, int) and self.is_healthy(port)
                )
                if (self._stop_generation == generation
                        and not managed_tree_alive and not adopted_tree_alive
                        and not retired_tree_alive and not port_alive):
                    self._proc = None
                    self._adopted_pid = None
                    self._adopted_created = None
                    self._adopted_descendants = []
                    self._adopted_stop_unresolved = False
                    self._retired_descendants = []
                    self._retired_stop_unresolved = False
                    self._running_port = None
                    if self._log_file is not None:
                        self._log_file.close()
                        self._log_file = None
                    release_engine_lock()
            raise

    def _await_startup_health(self, port: int, progress=None, stop_generation: int | None = None) -> None:
        """等健康到 HEALTH_TIMEOUT_S;进程中途退出/超时/停止插队抛错(启动与快路径共用)。"""
        if progress:
            progress(40, "等待引擎就绪(首次加载模型较慢)…")
        deadline = time.monotonic() + HEALTH_TIMEOUT_S
        while time.monotonic() < deadline:
            if stop_generation is not None and self._stop_generation != stop_generation:
                # 停止请求插队(09-14 P1):回收刚 spawn 的引擎并如实报「被取消」,
                # 不再等满 120 秒超时把已停止报成启动失败。
                with self._teardown_lock:
                    self._reap_current_process()
                raise EngineOpError("引擎启动被停止请求取消")
            with self._lock:
                proc = self._proc
            if proc is not None and proc.poll() is not None:
                raise EngineOpError("引擎进程启动后立刻退出了,请查看日志:" + str(cm.engine_log_path()))
            if self.is_healthy(port, timeout=2.0):
                # 画布 RSS 测量会话:逐代验封(端口监听进程集合恰为自持 pid、封口状态路由
                # intact 且 remaining=0);不过按上方取消路径同款回收刚拉的引擎再报错。
                # 会话外恒 None,不枚举、不发请求。
                refusal = canvas_rss_session.seal_failure(
                    port, proc, base_url=self.engine_url(port))
                if refusal:
                    with self._teardown_lock:
                        self._reap_current_process()
                    raise EngineOpError(refusal)
                with self._lock:
                    if stop_generation is not None:
                        self._check_start_generation(stop_generation)
                    self._check_start_process(proc)
                    return
            time.sleep(1.5)
        raise EngineOpError("引擎健康检查超时(120 秒),请查看日志:" + str(cm.engine_log_path()))

    def measurement_term_once(self, cmd_seq: int) -> None:
        """画布 RSS 测量会话的单次 TERM(实现在 canvas_rss_session,由会话线程经握手核对后调):
        只对自持引擎句柄发一次 SIGTERM、等真实退出码并写回执,不打进程组、不升级 KILL、
        不改进程状态(随后的拉起只归崩溃守卫)。会话外空操作:不发信号、不写回执。"""
        canvas_rss_session.measurement_term_once(self, cmd_seq)

    def request_shutdown(self) -> int:
        """封禁守卫与所有新启动,暂不回收进程;供退出信号先于收摊调用。"""
        with self._lock:
            self._guard_enabled = False
            self._stopping = True
            self._shutdown_requested = True
            self._stop_generation += 1
            return self._stop_generation

    def stop(self, *, claim_unmanaged: bool = False) -> dict:
        """停引擎并以真实进程退出判定;失败保留进程状态和引擎锁。

        claim_unmanaged=True 只给用户显式点「停止」的请求:名下没有进程时先认领
        账本口上全机唯一的自家引擎再停(_claim_unmanaged_home_engine);退出收摊、
        重启、复位照旧不认领(名下无进程=无物可停)。
        """
        _, stopped = self._stop_managed_process(claim_unmanaged=claim_unmanaged)
        return {"running": self.is_healthy(), "stopped": stopped}

    def _stop_managed_process(self, *, claim_unmanaged: bool = False) -> tuple[int, bool]:
        """Return this stop's generation without a handoff race to another stop."""
        with self._teardown_lock:
            with self._lock:
                self._guard_enabled = False
                self._stopping = True
                self._stop_generation += 1
                generation = self._stop_generation
            stopped = self._reap_current_process(claim_unmanaged=claim_unmanaged)
        return generation, stopped

    def _claim_unmanaged_home_engine(self, port: int | None) -> tuple[int, int] | None:
        """停止请求到来时名下没有进程:认领运行口(在册优先,否则账本口)上全机唯一的那台自家引擎。

        只在 Windows 做:那里引擎常由计划任务先于应用拉起,应用没接管时名下
        无进程是常态;也只有 Windows 读得出创建时间,认领后的停止才有身份可绑
        (随后的发信按 pid+创建时间核对整棵进程树,对不上就不发)。门槛全过才回
        (pid, 创建时间):口上有自家形状的 ComfyUI 应答、全机恰一台自家出身实例、
        它自称的端口就是这个口、创建时间读得出(读得出=进程还在)、现查命令行
        仍是自家引擎;任一不成立回 None(枚举不可用=看不清,同样不动手)。
        """
        if os.name != "nt":
            return None
        port = port if isinstance(port, int) else cm.recorded_port()
        if not isinstance(port, int) or not self._orphan_is_comfyui(port):
            return None
        found = _engine_home_processes()
        if not isinstance(found, list) or len(found) != 1 or not isinstance(found[0], dict):
            return None
        info = found[0]
        pid = info.get("pid")
        if not isinstance(pid, int) or pid <= 0 or pid == os.getpid() or info.get("port") != port:
            return None
        created = _windows_process_created(pid)
        if created is None or not _pid_is_home_engine(pid):
            return None
        return pid, created

    def _reap_current_process(self, *, claim_unmanaged: bool = False) -> bool:
        """Caller holds _teardown_lock; cleanup does not create a new stop request."""
        with self._lock:
            proc, self._proc = self._proc, None
            adopted_pid, self._adopted_pid = self._adopted_pid, None
            adopted_created, self._adopted_created = self._adopted_created, None
            adopted_descendants, self._adopted_descendants = self._adopted_descendants, []
            adopted_stop_unresolved, self._adopted_stop_unresolved = (
                self._adopted_stop_unresolved, False,
            )
            retired_descendants, self._retired_descendants = self._retired_descendants, []
            retired_stop_unresolved, self._retired_stop_unresolved = (
                self._retired_stop_unresolved, False,
            )
            log_file, self._log_file = self._log_file, None
            running_port = self._running_port
            self._running_port = None
            started_at = getattr(self, "_engine_started_at", None)
            self._engine_started_at = None  # 世代终结:进程回收即清零
        if claim_unmanaged and proc is None and adopted_pid is None:
            # 名下无进程≠无物可停:应用没接管时引擎照常在账本口上跑(Windows 常态)。
            # 认领只在本线程做(枚举与身份读取都是子进程,不进 _lock);认领到就走
            # 下面收编实例的同一条停法,停不掉同样留身份供重试。探测里的任何
            # 意外都按「看不清」处理:不认领、不发信,返回值回到改动前的口径。
            try:
                claimed = self._claim_unmanaged_home_engine(running_port)
            except Exception as exc:  # noqa: BLE001 — 认领探测失败=看不清,不动手
                print(f"[image-sidecar] comfy-engine: 停止:认领探测异常,按不认领处理: {exc}",
                      flush=True)
                claimed = None
            if claimed is not None:
                adopted_pid, adopted_created = claimed
                print(f"[image-sidecar] comfy-engine: 停止:名下无进程,认领全机唯一的"
                      f"自家引擎(pid {adopted_pid})后停止", flush=True)
        stop_result = None
        try:
            if os.name == "nt" and retired_descendants:
                _, retired_descendants, retry_unresolved = _windows_retry_pending_descendants(
                    retired_descendants,
                )
                retired_stop_unresolved = retired_stop_unresolved or retry_unresolved
            if proc is not None:
                if os.name == "nt":
                    stop_result = False
                    stop_result = _stop_engine_proc(proc)
                elif proc.poll() is None:
                    _stop_engine_proc(proc)
            elif adopted_pid is not None:
                adopted_alive = _pid_alive(adopted_pid, adopted_created)
                if os.name == "nt":
                    if adopted_alive:
                        adopted_descendants = []
                        state: dict = {}
                        try:
                            sent = adopted_created is not None and _windows_send_ctrl_c(
                                adopted_pid, pid_created=adopted_created,
                                descendant_identities=adopted_descendants, state=state,
                            )
                        except OSError:
                            sent = False
                        adopted_stop_unresolved = not sent and not state.get("tree_bound", False)
                    elif adopted_descendants:
                        _, adopted_descendants, retry_unresolved = _windows_retry_pending_descendants(
                            adopted_descendants,
                        )
                        adopted_stop_unresolved = adopted_stop_unresolved or retry_unresolved
                elif adopted_alive:
                    _terminate_pids([adopted_pid])
        finally:
            if proc is not None:
                stopped = stop_result is not False and proc.poll() is not None
            elif adopted_pid is not None:
                stopped = (
                    not _pid_alive(adopted_pid, adopted_created)
                    and not adopted_stop_unresolved
                    and not any(_pid_alive(pid, created) for pid, created in adopted_descendants)
                )
            else:
                stopped = (
                    not self.is_healthy(running_port)
                    if os.name == "nt" and isinstance(running_port, int) else True
                )
            stopped = stopped and not retired_stop_unresolved and not any(
                _pid_alive(pid, created) for pid, created in retired_descendants
            )
            if stopped:
                if log_file:
                    try:
                        log_file.close()
                    except OSError:
                        pass
                release_engine_lock()
            else:
                # Failed termination is still our process: keep enough state
                # to retry and prevent a second manager from taking ownership.
                with self._lock:
                    self._proc = proc
                    self._adopted_pid = adopted_pid
                    self._adopted_created = adopted_created
                    self._adopted_descendants = adopted_descendants
                    self._adopted_stop_unresolved = adopted_stop_unresolved
                    self._retired_descendants = retired_descendants
                    self._retired_stop_unresolved = retired_stop_unresolved
                    self._log_file = log_file
                    self._running_port = running_port
                    self._engine_started_at = started_at  # 进程仍在册:世代锚随之保留
        return stopped

    def ensure_engine_ready(self) -> bool:
        """按需启动(一期PRD A节补口):自管引擎已装但没跑→同步拉起再放行。

        返回 False=未安装(调用方回落旧 17598 链,不拦存量用户);True=已就绪。
        生图/执行工作流等引擎流量的唯一前置口,幂等(已健康零开销)。
        """
        if not cm.engine_installed():
            return False
        with self._lock:
            generation = self._stop_generation
            proc = self._proc
        if proc is not None and proc.poll() is None:
            with self._lock:
                if self._proc is not proc or self._stopping:
                    raise EngineOpError("引擎启动被停止请求取消")
            healthy = self.is_healthy()
            with self._lock:
                self._check_start_generation(generation)
                if healthy and self._proc is proc and proc.poll() is None:
                    return True
        self.start_sync(expected_generation=generation)
        return True

    def restart(self, progress=None) -> dict:
        """重启(插件安装/更新链用;期望引擎回到健康态)。

        1104 收编态修复:本会话收编的自家实例(_running_port 在册、无 Popen
        句柄)旧版 restart 只停 _proc——收编实例原样存活,start_sync(allow_
        adoption=False) 枚举命中即拒,插件装/卸/更新/开关、引擎更新、复位、
        回滚在收编态全数撞「无法确认其已重启」。现 restart 前置一次枚举:
        命中收编口的自家出身实例才预停(_retire_orphan_engine 身份复核后停,
        杀不动=如实报错收场,绝不带着旧引擎去启第二台);其余路径逐字节保持
        旧语义——枚举不可用(None)不预停(0929 R1「看不清就动手=拒」口径,
        交 start_sync 如实报错),枚举空表交 start_sync 既有分支(桥孤儿自愈/
        外部占用报错),收编的外部 ComfyUI 与从未接管的实例(keeper/外部拉起)
        永不越权杀。
        1231(停旧先看队列、先存档):本方法两处停旧(停名下引擎、停收编口上的残留实例)
        与末尾 start_sync(allow_adoption=False) 里的那一处都过队列闸、停旧前存档执行历史;
        队列忙(或读不到队列且实例不在冷启动窗内)抛 EngineRetireRefused,不动引擎。见 _retire_gate。
        """
        with self._lock:
            # 收编态快照:无 Popen 句柄但 _running_port 在册=本会话接管中的实例
            adopted_port = self._running_port if (
                self._proc is None and self._running_port is not None) else None
            proc = self._proc
            managed_alive = proc is not None and proc.poll() is None
            adopted_pid = getattr(self, "_adopted_pid", None)       # getattr:既有用例有 __new__ 的半成品替身
            adopted_created = getattr(self, "_adopted_created", None)
        # 1231:R0 的闸只管 _stop_managed_process 这一步自己会停的引擎——自持进程活着,或收编实例活着。
        # 纯收编态(_proc=None、_adopted_pid=None、只有 _running_port 在册)下这一步什么都不停,那台活着的
        # 引擎由下面的收编口预停 / start_sync 去停,闸与存档也在那里;回滚/复位先 stop() 再进来正是这种,
        # 闸与存档都不碰。
        alive_pid = (getattr(proc, "pid", None) if managed_alive
                     else adopted_pid if adopted_pid is not None and _pid_alive(adopted_pid, adopted_created) else None)
        if managed_alive or alive_pid is not None:
            port = self._running_port or cm.recorded_port()
            pids = [alive_pid] if alive_pid is not None else []
            refusal = self._retire_gate(port, pids, "maint-restart")
            if refusal:
                raise EngineRetireRefused(_RETIRE_REFUSAL_HINTS[refusal])
            self._preserve_history_before_restart(port, "maint-restart")
            refusal = self._retire_gate(port, pids, "maint-restart", recheck=True)
            if refusal:
                raise EngineRetireRefused(_RETIRE_REFUSAL_HINTS[refusal])
        generation, stopped = self._stop_managed_process()
        if not stopped:
            raise EngineOpError("引擎进程未能停止,取消本次重启")
        if adopted_port is not None:
            # 前置枚举:只有「枚举确证收编口上是自家出身实例」才预停——这是
            # start_sync(allow_adoption=False) 必拒的唯一死锁形态;其余占用
            # 形态(外部 ComfyUI/桥孤儿/枚举不可用)交 start_sync 既有分支。
            home_procs = _engine_home_processes()
            same_port = [info for info in home_procs
                         if isinstance(info.get("port"), int)
                         and info["port"] == adopted_port] if home_procs else []
            if same_port:
                if progress:
                    progress(10, "停止接管中的引擎实例后重启…")
                # 1231:过闸 → 存档 → 临停复核 → 停旧(闸拒=EngineRetireRefused,引擎原样留着)。
                refusal = self._retire_gate(adopted_port, [], "maint-restart")
                if refusal:
                    raise EngineRetireRefused(_RETIRE_REFUSAL_HINTS[refusal])
                self._preserve_history_before_restart(adopted_port, "maint-restart")
                refusal = self._retire_gate(adopted_port, [], "maint-restart", recheck=True)
                if refusal:
                    raise EngineRetireRefused(_RETIRE_REFUSAL_HINTS[refusal])
                if not self._retire_orphan_for_restart(
                        adopted_port, extra_pids=[info["pid"] for info in same_port]):
                    raise EngineOpError(
                        f"端口 {adopted_port} 的接管引擎实例无法停止(找不到或终止不了"
                        "监听进程);请手动关闭该 ComfyUI 进程后重试,以免出现双引擎")
        time.sleep(1.0)
        return self.start_sync(progress=progress, expected_generation=generation, allow_adoption=False)

    def _enable_guard(self) -> None:
        if not self._guard_enabled:
            self._restart_times = []
        self._guard_enabled = True
        if self._guard_thread is None or not self._guard_thread.is_alive():
            self._guard_thread = threading.Thread(target=self._guard_loop, daemon=True, name="comfy-engine-guard")
            self._guard_thread.start()

    def _guard_loop(self) -> None:
        """崩溃守卫(照 sidecar spawn 守卫模式):意外退出→自动拉起,限次熔断。

        0930 场景B收官:节拍兼自家实例收敛——自管进程活着时逐拍查多余自家
        实例并 retire(见 _guard_beat_converge;守卫拉起期间节拍停摆=节拍与
        拉起互斥同线程,既有语义)。
        """
        while True:
            time.sleep(GUARD_INTERVAL_S)
            try:
                if not self._guard_enabled or self._stopping or self._shutdown_requested:
                    continue
                proc = self._proc
                if proc is not None and proc.poll() is None:
                    # 0930 场景B收官:自管引擎活着≠全机唯一——外部会话可再拉一台
                    # 自家出身实例,而纯视图切换/挂载 ensure 在 R2 语义下结构性到
                    # 不了 start_sync(R1 快路径收敛的入口),该窗无人收敛。守卫
                    # 节拍在此逐拍收敛(共用快路径那份 _converge_extra_home_
                    # instances;细节/锁纪律见 _guard_beat_converge)。
                    self._guard_beat_converge(proc)
                    continue
                if self.is_healthy():
                    continue  # 孤儿/收编态,无需重启
                if engine_lock_holder() is not None:
                    continue  # 管理权已被他进程接管:本守卫静默让位(不再拉起)
                now = time.monotonic()
                self._restart_times = [t for t in self._restart_times if now - t < GUARD_WINDOW_S]
                if len(self._restart_times) >= GUARD_MAX_RESTARTS:
                    print("[image-sidecar] comfy-engine: 崩溃守卫熔断(15 分钟内已拉起 3 次),停止自动重启", flush=True)
                    self._guard_enabled = False
                    continue
                self._restart_times.append(now)
                print("[image-sidecar] comfy-engine: 检测到引擎退出,自动拉起", flush=True)
                try:
                    self.start_sync(from_guard=True)
                except EngineOpError as exc:
                    print(f"[image-sidecar] comfy-engine: 守卫拉起失败: {exc}", flush=True)
            except Exception as exc:  # noqa: BLE001 — 单节拍故障不得杀死守卫线程
                print(f"[image-sidecar] comfy-engine: 守卫节拍异常,将在下一拍重试: {exc}", flush=True)

    # -- HTTP 面(object_info/节点数) -------------------------------------
    def object_info_names(self, timeout: float = 30.0) -> set[str]:
        info = _get_json(f"{self.engine_url()}/object_info", timeout=timeout)
        if not isinstance(info, dict):
            raise EngineOpError("引擎 /object_info 应答格式异常")
        self._last_node_count = len(info)
        return set(info.keys())

    def node_count(self) -> int | None:
        try:
            return len(self.object_info_names())
        except (OSError, error.URLError, json.JSONDecodeError, EngineOpError):
            return self._last_node_count

    # -- 版本更新链(grill Q10;09-09 用户裁定:跟随 GitHub 最新提交) ------------
    def _local_engine_sha(self, engine: dict) -> str | None:
        """本地引擎 HEAD sha:rev-parse 现查优先(更新中断/checkout 已前移时自愈,
        账本旧值不再遮蔽真值);源码目录不可用回落账本。"""
        if cm.engine_source_dir().exists():
            try:
                sha = _git(["rev-parse", "HEAD"], cwd=cm.engine_source_dir(), timeout=10.0).strip()
                if sha and sha != engine.get("sha"):
                    cm.mutate_manifest(lambda m: m.setdefault("engine", {}).__setitem__("sha", sha))
                return sha
            except EngineOpError:
                pass
        return engine.get("sha")

    def _commits_ahead(self, local_sha: str) -> int | None:
        """GitHub API compare 查 master 领先提交数(限流/断网静默 None)。"""
        try:
            data = _get_json(
                f"https://api.github.com/repos/{GITHUB_REPO_SLUG}/compare/{local_sha}...master",
                timeout=15.0,
            )
            ahead = data.get("ahead_by")
            return ahead if isinstance(ahead, int) and ahead >= 0 else None
        except (OSError, error.URLError, json.JSONDecodeError, ValueError):
            return None

    def update_check(self) -> dict:
        manifest = cm.load_manifest()
        engine = manifest.get("engine") if isinstance(manifest.get("engine"), dict) else {}
        current = engine.get("version")
        try:
            # 单次往返同时取 master HEAD 与全部 release tags(09-09 优化:
            # 原两次 ls-remote 到 github.com 各一趟往返,国内网络下是查询慢的大头)
            remote = _git(["ls-remote", COMFYUI_REPO, "refs/heads/master", "refs/tags/*"], timeout=20.0)
            lines = remote.splitlines()
            head_sha = next((line.split()[0] for line in lines if line.endswith("\trefs/heads/master")), None)
            latest = pick_latest_release(lines)
        except (EngineOpError, OSError) as exc:
            self._last_check = {"current": current, "latest": None, "updateAvailable": False, "error": f"检查更新失败: {exc}"}
            return dict(self._last_check)
        local_sha = self._local_engine_sha(engine)
        # 可更新判定(09-09 提交口径优先):有本地 sha 时只看 master HEAD 差
        # (tag 也打在 master 上,master 同步=release 必同步;且避免 describe
        # 版本串被 release 口径误报)。无 sha(旧账/异常)回落 release tag 口径。
        # 1117 判据换钉定版(engine-sync-pin-verdict):钉版(pinned=True)基线=
        # 钉定 tag 的上游 commit sha(annotated tag 取 peeled ^{} 行,lightweight
        # tag 本行即 commit)。**1122 用户裁定截 3:改跟随最新 release**——
        # 「我从来没有让你钉死」:pinned 语义废止,判据统一=本地是否在最新
        # release tag 的 sha 上(旧钉定版只比自版 tag 的旧语义一并退役)。
        # 绿=local 在 latest tag sha;红=有新版(含漂移,一并修到最新);
        # 断网/latest sha 缺失:静默不误报(绿)。pinned 字段保留在账本只作
        # 安装来源历史记录,判据不再读它。
        ahead_by = None
        pinned_sha: str | None = None
        for line in lines:
            if latest and line.endswith(f"\trefs/tags/{latest}^{{}}"):
                pinned_sha = line.split()[0]  # annotated tag:peeled commit sha(优先)
            elif latest and line.endswith(f"\trefs/tags/{latest}") and pinned_sha is None:
                pinned_sha = line.split()[0]  # lightweight tag:本行即 commit sha
        if pinned_sha is None:
            # 断网/最新 tag 行缺失:静默绿不误报
            update_available = False
        elif local_sha is None:
            # 本地 sha 缺(旧账/异常):回落账本 version 语义比较
            # (version 剥 master 展示标签尾段后与 latest 比)
            sanitized_current = (current or "").split("---")[0]
            update_available = _is_upgrade(latest, sanitized_current)
        else:
            # 1122 截 3:绿=本地在最新 release tag 上;红=新版或漂移(统一修)
            update_available = local_sha != pinned_sha
        checked_at = cm.timestamp_ms()
        self._last_check = {
            "current": current, "latest": latest,
            "headSha": head_sha, "aheadBy": ahead_by,
            "updateAvailable": update_available,
            "pinned": bool(engine.get("pinned")),
            "pinnedSha": pinned_sha,
            "checkedAt": checked_at,
        }
        # 09-08 检查结果落账(照 Comfy Desktop 更新页语义):sidecar 重启后
        # 「已是最新/可更新」徽章与「上次检查」时间不丢,status 从账本回放。
        if current:

            def _record_check(m: dict) -> None:
                eng = m.get("engine") if isinstance(m.get("engine"), dict) else {}
                eng["lastCheck"] = {"at": checked_at, "latest": latest, "headSha": head_sha, "aheadBy": ahead_by, "pinnedSha": pinned_sha}
                m["engine"] = eng

            cm.mutate_manifest(_record_check)
        return dict(self._last_check)

    def _master_version_label(self, src: Path, target: str) -> str:
        """master HEAD 的版本号格式(09-09 用户裁定:三横线分隔 版本号---提交数---g短sha,
        如 v0.34.6---87---g672ba9e;版本行必须版本号开头,禁 master@sha 裸串)。

        纯受控拼接(tag+ahead 取检查账)——不依赖 git describe:浅史 graft 边界下
        describe 可能锚到错误老 tag(实弹 v0.34.6 环境锚出 v0.34.0)。ahead 账
        缺(GitHub API 失败)时省中间段;tag 也缺才裸短 sha。
        """
        tag = self._last_check.get("latest")
        ahead = self._last_check.get("aheadBy")
        if isinstance(tag, str) and tag.startswith("v"):
            if isinstance(ahead, int) and ahead > 0:
                return f"{tag}---{ahead}---g{target[:7]}"
            return f"{tag}---g{target[:7]}"
        return target[:7]

    def update_job(self) -> str:
        from remote_ssh.service import (
            _TORCH_UPGRADE_LOCK,
            _ensure_stuck_marker_writable,
            _torch_any_marker,
            _torch_stuck_marker,
        )

        if _torch_any_marker():
            raise EngineOpError(f"暂停引擎更新：检测到 pip 未知态残留，运行引擎 PyTorch 升级或确认 venv 无 pip 进程后自动/手动清除 {_torch_stuck_marker()}")
        if _TORCH_UPGRADE_LOCK.locked():
            raise EngineOpError("PyTorch 升级进行中，暂停引擎更新")
        try:
            _ensure_stuck_marker_writable()
        except RuntimeError as exc:
            raise EngineOpError(str(exc)) from exc
        if jobs.active_of("engine-update"):
            raise EngineOpError("引擎正在更新中")
        if not cm.engine_installed():
            raise EngineOpError("引擎尚未安装,无版本可更新")
        engine = cm.load_manifest().get("engine") or {}
        if not self._last_check:
            self.update_check()
        head_sha = self._last_check.get("headSha")
        latest = self._last_check.get("latest")
        # 本地 sha 实时优先(源码 HEAD 现查,账本滞后自愈):更新中断后账本旧值
        # 不再遮蔽真值造成目标误判(09-11 实弹:tag/master 目标摇摆的放大器)
        local_sha = self._local_engine_sha(engine) or engine.get("sha")
        # **1122 用户裁定截 3:跟随最新 release,钉定版分支整体退役**——更新
        # 目标恒=最新 release tag(release 稳定轨道,不拉 master 追提交);旧
        # pinned=True 分支(回钉/禁追新)废止,账本 pinned 字段仅存历史记录。
        # 兼容保留:账本 version 为 master 展示标签(vX.Y---gsha,畸形 ref 根
        # 修史)时,比对口径剥 ---尾段——目标恒为 latest 真 tag,不受影响。
        target, label = latest, f"最新版({latest})" if latest else (None, None)
        if not target:
            raise EngineOpError("无法获取最新 release 版本号(网络?),稍后重试")
        sanitized_current = (engine.get("version") or "").split("---")[0]
        # 「已是最新」双口径:本地 sha==最新 tag sha(主判据);或本地 sha 缺
        # 但账本版本即最新(账本回放口径)。漂移(local≠latest sha)不拒——
        # 正是要修到最新的场景。
        latest_sha = self._last_check.get("pinnedSha")
        if (local_sha and local_sha == latest_sha) or (not local_sha and sanitized_current == latest):
            raise EngineOpError("当前已是最新版本,无需更新")
        if not _TORCH_UPGRADE_LOCK.acquire(blocking=False):
            raise EngineOpError("PyTorch 升级进行中，暂停引擎更新")
        try:
            if _torch_any_marker():
                raise EngineOpError(f"检测到 pip 未知态残留，运行引擎 PyTorch 升级或确认 venv 无 pip 进程后自动/手动清除 {_torch_stuck_marker()}")
            job_id = jobs.create("engine-update", f"准备更新到 {label}")
        finally:
            _TORCH_UPGRADE_LOCK.release()
        jobs.start(job_id, lambda jid: self._update_job(jid, target))
        return job_id

    def _update_job(self, job_id: str, target: str) -> None:
        src = cm.engine_source_dir()
        old_version = (cm.load_manifest().get("engine") or {}).get("version")
        nodes_before = self._safe_node_names()
        plugin_total = len(cm.plugin_ledger())
        # 09-09 用户裁定:不做更新前快照——直接强制拉源码覆盖;失败重新点更新即自愈
        # (checkout --force + clean -fd 重跑天然幂等),手动快照体系(快照页)不受影响。
        try:
            jobs.update(job_id, progress=5, step="fetch", message=f"强制拉取新版 {target[:7] if len(target) > 10 else target}…")
            if _is_commit_sha(target):
                # master HEAD:拉全量深度 250 保证 describe 能对上上个 tag(版本行可读)
                _git(["fetch", "origin", "refs/heads/master", "--depth", "250"], cwd=src, timeout=600.0)
                _git(["checkout", "--force", "FETCH_HEAD"], cwd=src)
            else:
                _git(["fetch", "origin", f"refs/tags/{target}:refs/tags/{target}", "--depth", "1"], cwd=src, timeout=600.0)
                _git(["checkout", "--force", target], cwd=src)
            _git(["clean", "-fd"], cwd=src)

            # 依赖指纹跳过(09-09 用户裁定更新太慢):master 小步更新 requirements
            # 通常没变——hash 与账本一致就整段跳过 pip(网络大头),变了才升级并落新指纹
            import hashlib
            req_hash = hashlib.md5((src / "requirements.txt").read_bytes()).hexdigest() if (src / "requirements.txt").exists() else None
            last_req_hash = (cm.load_manifest().get("engine") or {}).get("requirementsHash")
            if req_hash is not None and req_hash == last_req_hash:
                jobs.update(job_id, progress=50, step="pip", message="依赖无变化,跳过升级(直接进入重启)…")
            else:
                # 消息拼装处即探测落缓存(pip 必跑不白探);镜像线才有注记,现行线原样
                jobs.update(job_id, progress=35, step="pip", message=f"依赖按需升级{pip_route_note()}…")
                from remote_ssh.service import _TORCH_UPGRADE_LOCK, _torch_any_marker, _torch_stuck_marker
                if _TORCH_UPGRADE_LOCK.locked() or _torch_any_marker():
                    raise EngineOpError(f"PyTorch 升级进行中或检测到 pip 未知态残留，运行引擎 PyTorch 升级或确认 venv 无 pip 进程后自动/手动清除 {_torch_stuck_marker()}")
                _pip(["install", "torch", "torchvision", "torchaudio"])
                _pip(["install", "-r", str(src / "requirements.txt")],
                     on_line=lambda line: jobs.update(job_id, tail_line=line))
                if req_hash is not None:
                    cm.mutate_manifest(lambda m: m.setdefault("engine", {}).__setitem__("requirementsHash", req_hash))

            jobs.update(job_id, progress=50, step="my", message="同步自研节点包…")
            from . import plugin_manager as _pm
            _pm.sync_my_nodes()
            _pm.sync_seeded_custom_nodes()  # 1010 第三方节点种子同批补投
            jobs.update(job_id, progress=55, step="restart", message="重启引擎…")
            self.restart(progress=lambda pct, msg: jobs.update(job_id, progress=55 + pct * 25 // 100, message=msg))

            jobs.update(job_id, progress=85, step="verify", message="重校验 object_info 与插件加载…")
            nodes_after = self.object_info_names()
            failures = collect_import_failures(self._engine_log_tail())
            diff = diff_node_sets(nodes_before, nodes_after)

            freeze = self.venv_freeze()
            torch_version = next((line.split("==")[1] for line in freeze if line.startswith("torch==")), None)
            # 版本可读化(09-09 用户裁定:版本行必须是版本号格式,禁 master@sha 裸串):
            # tag 目标直接记 tag;master 目标=describe 语义 v0.34.6-87-g672ba9e——
            # 先补拉 latest tag 让 describe 可算,浅史拿不到时按 检查值(tag+ahead) 拼接兜底
            try:
                new_sha = _git(["rev-parse", "HEAD"], cwd=src, timeout=10.0).strip()
            except EngineOpError:
                new_sha = target if _is_commit_sha(target) else None
            if _is_commit_sha(target):
                new_version = self._master_version_label(src, target)
            else:
                new_version = target
            cm.mutate_manifest(lambda m: m["engine"].update({
                "version": new_version, "sha": new_sha, "torch": torch_version, "coreDeps": _freeze_to_map(freeze),
            }))
            jobs.update(job_id, result={
                "oldVersion": old_version, "newVersion": new_version,
                "nodeCount": len(nodes_after), "nodeDelta": diff["addedCount"] - diff["removedCount"],
                "pluginCount": plugin_total,
                "pluginIssues": failures,
                "message": f"已更新到 {new_version};新增 {diff['addedCount']} 个节点,移除 {diff['removedCount']} 个",
            })
        except Exception as exc:
            # 无快照无自动回滚(09-09 用户裁定):源码层 checkout --force 幂等,
            # 重新点「更新到最新」即从断点自愈;此处只报大白话错误。
            jobs.update(job_id, error=f"更新失败: {exc}(重新点「更新到最新」会从断点续装)")

    def _safe_node_names(self) -> set[str]:
        try:
            return self.object_info_names()
        except (OSError, error.URLError, json.JSONDecodeError, EngineOpError):
            return set()

    def _engine_log_tail(self, limit: int = 400) -> str:
        try:
            return "\n".join(cm.engine_log_path().read_text(encoding="utf-8", errors="replace").splitlines()[-limit:])
        except OSError:
            return ""

    # -- 快照/回滚 ---------------------------------------------------------
    def create_snapshot(self, reason: str, full: bool = False) -> str:
        """快照=manifest 拷贝(+full:源码 tar,排除 venv)+ torch 栈记录。

        09-08 加固②(创建端):指向绝对路径的符号链接直接拒收(跳过)并记
        warning 进快照 manifest——毒快照事故根源:绝对软链进 tar,回滚解包
        被 data 过滤器整体拒收,快照变砖。
        """
        snap_id = f"snap-{time.strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:4]}"
        snap_dir = cm.snapshots_dir() / snap_id
        snap_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(cm.manifest_path(), snap_dir / "manifest.json")
        meta = {
            "id": snap_id, "createdAt": cm.timestamp_ms(), "reason": reason, "full": full,
            "version": (cm.load_manifest().get("engine") or {}).get("version"),
            "torchStack": self.venv_freeze() if full else [],
        }
        if full:
            src = cm.engine_source_dir()
            tar_warnings: list[str] = []
            with tarfile.open(snap_dir / "comfyui-src.tar.gz", "w:gz") as tar:
                tar.add(src, arcname="ComfyUI", filter=_tar_snapshot_filter(tar_warnings))
            if tar_warnings:
                meta["warnings"] = tar_warnings
        (snap_dir / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
        return snap_id

    def list_models(self) -> dict:
        """模型库清单(09-10 用户裁定:模型页展示 comfyui/models 真实内容)。

        一级子目录=类别;类别内递归列文件(相对路径+字节),空类别与隐藏件跳过。
        只读 FS,与引擎是否安装/运行无关(未装引擎时目录通常为空,自然呈现空态)。
        """
        manifest = cm.load_manifest()
        models_dir = cm.configured_models_dir(manifest)
        groups: list[dict] = []
        total = 0
        if models_dir.is_dir():
            for sub in sorted(models_dir.iterdir()):
                if not sub.is_dir() or sub.name.startswith("."):
                    continue
                files = []
                for file in sorted(sub.rglob("*")):
                    # 隐藏件过滤到路径级:.cache/huggingface 等隐藏子目录整枝跳过
                    # (只看文件名会漏掉 .cache/CACHEDIR.TAG 这类嵌套垃圾行,09-10 实弹)
                    rel = file.relative_to(sub)
                    if not file.is_file() or any(part.startswith(".") for part in rel.parts):
                        continue
                    size = file.stat().st_size
                    total += size
                    files.append({"name": str(file.relative_to(sub)), "sizeBytes": size})
                if files:
                    groups.append({"category": sub.name, "files": files})
        return {"modelsDir": str(models_dir), "groups": groups, "totalBytes": total}

    def list_snapshots(self) -> list[dict]:
        snaps: list[dict] = []
        if not cm.snapshots_dir().is_dir():
            return snaps
        for entry in sorted(cm.snapshots_dir().iterdir(), reverse=True):
            meta_file = entry / "meta.json"
            if not meta_file.is_file():
                continue
            try:
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            meta["hasSource"] = (entry / "comfyui-src.tar.gz").is_file()
            snaps.append(meta)
        return snaps

    def rollback_snapshot(self, snapshot_id: str) -> dict:
        # id 只允许 snap-* 自家命名,杜绝路径注入
        if not re.fullmatch(r"snap-[0-9A-Za-z.\-]+", snapshot_id or ""):
            raise EngineOpError("无效的快照编号")
        snap_dir = cm.snapshots_dir() / snapshot_id
        if not snap_dir.is_dir():
            raise EngineOpError(f"快照不存在: {snapshot_id}")
        manifest_copy = snap_dir / "manifest.json"
        src_tar = snap_dir / "comfyui-src.tar.gz"
        if not manifest_copy.is_file():
            raise EngineOpError("快照缺少账本副本,无法回滚")
        self.stop()
        if src_tar.is_file():
            # 09-08 加固②:原子换树(解包校验到临时目录→旧树挪备份位→临时
            # 转正),失败把旧树挪回原位,不再留半还原树(此前靠 git reset 救援)。
            self._restore_source_tree(src_tar)
        shutil.copy2(manifest_copy, cm.manifest_path())
        if src_tar.is_file():
            _pip(["install", "-r", str(cm.engine_source_dir() / "requirements.txt")])
            self.restart()
        return {"rolledBackTo": snapshot_id, "running": self.is_healthy()}

    def _restore_source_tree(self, src_tar: Path) -> None:
        """源码树原子还原:先在 <home>/.rollback-tmp 里解包校验,全过再换树。

        步骤:①gzip 整流校验(截断/CRC 损坏在此爆)②解包到临时目录(data
        过滤器拒收绝对软链等危险成员=毒快照防线)③旧树挪 ComfyUI.bak-failed-*
        ④临时树转正 ⑤成功清掉备份与临时壳。任一步失败:旧树挪回原位、临时
        目录保留供人工救援。
        """
        home = cm.comfy_home()
        tmp = home / ".rollback-tmp"
        src = cm.engine_source_dir()
        bak: Path | None = None
        shutil.rmtree(tmp, ignore_errors=True)
        tmp.mkdir(parents=True, exist_ok=True)
        try:
            _verify_tarball(src_tar)
            with tarfile.open(src_tar, "r:gz") as tar:
                tar.extractall(tmp, filter="data")
            restored = tmp / "ComfyUI"
            if not (restored / "main.py").is_file():
                raise EngineOpError("快照内容不完整(源码根缺 main.py),疑似损坏")
            if src.exists():
                bak = home / f"ComfyUI.bak-failed-{time.strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:4]}"
                src.rename(bak)
            shutil.move(str(restored), str(src))
        except Exception as exc:
            if bak is not None and bak.is_dir():
                shutil.rmtree(src, ignore_errors=True)  # 清掉转正到一半的残树
                shutil.move(str(bak), str(src))
            raise EngineOpError(
                f"回滚失败:快照解包或替换没完成,原目录已恢复原位;"
                f"解包现场保留在 {tmp} 供人工检查。原因: {exc}"
            ) from exc
        if bak is not None:
            shutil.rmtree(bak, ignore_errors=True)
        shutil.rmtree(tmp, ignore_errors=True)

    # -- 核弹复位 ----------------------------------------------------------
    def reset_job(self) -> str:
        if jobs.active_of("engine-reset"):
            raise EngineOpError("复位已在进行中")
        if not cm.engine_installed() and not cm.engine_source_dir().exists():
            raise EngineOpError("引擎尚未安装,无需复位")
        job_id = jobs.create("engine-reset", "核弹复位:清空 venv 并按账本重建")
        jobs.start(job_id, self._reset_job)
        return job_id

    def _reset_job(self, job_id: str) -> None:
        ledger = cm.plugin_ledger()
        jobs.update(job_id, progress=5, step="snapshot", message="复位前快照账本…")
        self.create_snapshot(reason="reset", full=False)
        jobs.update(job_id, progress=10, step="stop", message="停止引擎…")
        self.stop()
        jobs.update(job_id, progress=15, step="wipe-venv", message="删除引擎虚拟环境(应用其余部分不受影响)…")
        shutil.rmtree(cm.venv_dir(), ignore_errors=True)
        jobs.update(job_id, progress=20, step="venv", message="重建虚拟环境…")
        _run([sys_python(), "-m", "venv", str(cm.venv_dir())], timeout=300.0)
        jobs.update(job_id, progress=30, step="pip-core", message="重装引擎核心依赖(torch + requirements)…")
        _pip(["install", "torch", "torchvision", "torchaudio"])
        engine_req = cm.engine_source_dir() / "requirements.txt"
        if engine_req.is_file():  # 半装目录可能缺 requirements(09-08 死锁补修配套)
            _pip(["install", "-r", str(engine_req)],
                 on_line=lambda line: jobs.update(job_id, tail_line=line))
        jobs.update(job_id, progress=70, step="pip-plugins", message="按账本重装插件依赖…")
        for index, (plugin_dir, entry) in enumerate(ledger.items()):
            req = cm.custom_nodes_dir() / plugin_dir / "requirements.txt"
            if req.is_file():
                _pip(["install", "-r", str(req)])
            jobs.update(job_id, progress=70 + index * 20 // max(1, len(ledger)))
        freeze = self.venv_freeze()
        cm.mutate_manifest(lambda m: m["engine"].update({"coreDeps": _freeze_to_map(freeze)}))
        jobs.update(job_id, progress=92, step="restart", message="重启引擎并校验…")
        self.restart()
        nodes = self.object_info_names()
        jobs.update(job_id, result={
            "nodeCount": len(nodes), "pluginCount": len(ledger),
            "message": "复位完成:引擎与插件依赖已按账本重建",
        })

    # -- 配置(modelsDir/性能档;引擎卡设置区) ----------------------------
    def remote_engine_status(self) -> dict:
        """设置页「ComfyUI 引擎地址」回显(10-29 D1 终裁)。

        返回 {url: 配置值或 None, effective: 当前生效 base, source: 生效来源}。
        source ∈ {settings, env, managed, fallback}。
        """
        from engines.image_engine.comfyui_bridge import (
            bridge_url,
            remote_engine_url_from_settings,
        )

        url = remote_engine_url_from_settings()
        effective = bridge_url()
        if url:
            source = "settings"
        elif os.environ.get("MYSTUDIO_COMFYUI_BRIDGE_URL"):
            source = "env"
        elif cm.recorded_port():
            source = "managed"
        else:
            source = "fallback"
        return {"url": url, "effective": effective, "source": source}

    def set_remote_engine(self, payload: dict) -> dict:
        """设置页「ComfyUI 引擎地址」写入(全局机器级;10-29 D1 终裁)。

        url 空/缺省=清除回本地发现;非空须 http(s)://host[:port] 形态。
        原子写 App 家 comfyui/remote-engine.json;bridge_url() 下次调用即生效
        (引擎调用逐次解析,无需重启 sidecar/引擎)。写后同步清同进程
        comfyui_bridge 的 object_info 60s 缓存(10-29 T10①/G9:不清则切换后
        首个提交仍按旧引擎节点清单做缺插件预检,误报/漏报)。
        """
        from engines.image_engine import comfyui_bridge as _bridge

        raw = payload.get("url")
        if raw is None or not isinstance(raw, str):
            raise EngineOpError("引擎地址必须是文本(空串=恢复本地引擎)")
        url = raw.strip().rstrip("/")
        if url:
            parsed = urlparse(url)
            if parsed.scheme not in ("http", "https") or not parsed.netloc:
                raise EngineOpError(
                    "引擎地址须为 http(s)://主机[:端口] 形态(如 http://<主机 IP>:17000)"
                )
        home = cm.comfy_home()
        home.mkdir(parents=True, exist_ok=True)
        path = home / "remote-engine.json"
        if not url:
            try:
                path.unlink()
            except FileNotFoundError:
                pass
            _bridge.invalidate_object_info()  # 回本地同样换引擎,缓存一并失效
            return {"url": None, "cleared": True}
        tmp = path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps({"url": url}, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(path)
        _bridge.invalidate_object_info()
        return {"url": url, "cleared": False}

    def update_config(self, payload: dict) -> dict:
        models_dir = payload.get("modelsDir")
        # 09-10 Desktop 式:argsString=命令行串唯一真源;旧 launchArgs dict 容错翻译;
        # envVars/portConflictPolicy 同批落账。语法错拒存(语义错误交给引擎自报)。
        args_string = payload.get("argsString")
        legacy_launch = payload.get("launchArgs") if isinstance(payload.get("launchArgs"), dict) else None
        env_vars = payload.get("envVars")
        policy = payload.get("portConflictPolicy")
        allow_lan = payload.get("allowLanListen")
        if args_string is not None:
            if not isinstance(args_string, str):
                raise EngineOpError("启动参数必须是文本")
            parse_launch_args_string(args_string)  # 语法校验,坏串抛大白话错
        if legacy_launch is not None and args_string is None:
            args_string = cm.legacy_launch_flags(legacy_launch)
        if allow_lan is not None and not isinstance(allow_lan, bool):
            raise EngineOpError("允许局域网访问取值无效(须为开/关)")
        if env_vars is not None:
            if not isinstance(env_vars, dict) or not all(
                isinstance(k, str) and isinstance(v, str) and k and _ENV_KEY_RE.match(k)
                for k, v in env_vars.items()
            ):
                raise EngineOpError("环境变量表格式无效(键须为合法环境变量名,值为文本)")
        if policy is not None and policy not in ("auto-shift", "fail"):
            raise EngineOpError("端口冲突策略取值无效")
        if models_dir is not None:
            if not isinstance(models_dir, str) or not models_dir.strip():
                raise EngineOpError("模型目录必须是有效的绝对路径")
            models_path = Path(models_dir).expanduser()
            if not models_path.is_absolute():
                raise EngineOpError("模型目录必须是绝对路径")

        def _apply(manifest: dict) -> None:
            if not isinstance(manifest.get("engine"), dict):
                raise EngineOpError("引擎尚未安装,无法保存设置")
            if models_dir is not None:
                models_path.mkdir(parents=True, exist_ok=True)
                manifest["modelsDir"] = str(models_path)
            if args_string is not None:
                manifest["engine"]["launchArgs"] = args_string
            if env_vars is not None:
                manifest["engine"]["envVars"] = env_vars
            if policy is not None:
                manifest["engine"]["portConflictPolicy"] = policy
            if allow_lan is not None:
                manifest["engine"]["allowLanListen"] = allow_lan

        # 深审 W1:仅运行态相关配置(modelsDir/串/环境表)变化才重启;policy 只在
        # 下次启动生效,单独改它不重启(此前无谓重启+前端 15s 超时假错)。
        # allowLanListen 属运行态(直接决定 0.0.0.0 能否通过启动闸),随批重启。
        def _changed(manifest: dict) -> bool:
            engine = manifest.get("engine") if isinstance(manifest.get("engine"), dict) else {}
            return (
                (models_dir is not None)
                or (args_string is not None and engine.get("launchArgs") != args_string)
                or (env_vars is not None and engine.get("envVars") != env_vars)
                or (allow_lan is not None and engine.get("allowLanListen") != allow_lan)
            )

        restart_needed = False

        def _apply_and_flag(manifest: dict) -> None:
            nonlocal restart_needed
            restart_needed = _changed(manifest)
            _apply(manifest)

        cm.mutate_manifest(_apply_and_flag)
        _write_extra_model_paths(cm.configured_models_dir())
        was_running = restart_needed and self.is_healthy()
        if was_running:
            try:
                self.restart()
            except EngineRetireRefused as exc:
                # 1231:配置已落账——队列闸拒了就不报保存失败(前端会把抛错当「没存下」),
                # 如实回「未重启」,下次启动生效。其余失败照旧上抛。
                print(f"[image-sidecar] comfy-engine: 配置已保存但未重启引擎:{exc}", flush=True)
                return {**self.status(), "restarted": False}
        return {**self.status(), "restarted": was_running}

    # ── 存储位置配置(09-09 comfyui-frontend-swap 0a)──────────────────
    # 四目录:引擎源码/Python运行时(venv)/模型/工作流。modelsDir=纯指针
    # (update_config 既有);其余三个=物理目录,未装可随意改、已装改走迁移。
    # venv 不可直接搬(shebang/pyvenv.cfg 绝对路径)——迁移=新位重建+按账本
    # coreDeps 重装(pip 缓存命中时无重下)。

    _PATH_KEYS = ("engineDir", "venvDir", "workflowsDir")

    def paths_status(self) -> dict:
        manifest = cm.load_manifest()
        installed = cm.engine_installed(manifest)
        port = cm.recorded_port(manifest)
        # input/output:manifest 键可迁出源码目录(spawn 注入官方
        # --input-directory/--output-directory);未配置=源码目录内默认位
        return {
            "installed": installed,
            "running": bool(self.is_healthy(port) if port else False),
            "paths": {
                "engineDir": str(cm.configured_engine_dir(manifest)),
                "venvDir": str(cm.configured_venv_dir(manifest)),
                "modelsDir": str(cm.configured_models_dir(manifest)),
                "workflowsDir": str(cm.configured_workflows_dir(manifest)),
                "inputDir": str(cm.configured_input_dir(manifest)),
                "outputDir": str(cm.configured_output_dir(manifest)),
            },
            "defaults": {
                "engineDir": str(cm.comfy_home() / "ComfyUI"),
                "venvDir": str(cm.comfy_home() / "venv"),
                "modelsDir": str(cm.comfy_home() / "models"),
                "workflowsDir": str(cm.configured_workflows_dir(cm.default_manifest())),
                "inputDir": str(cm.comfy_home() / "ComfyUI" / "input"),
                "outputDir": str(cm.comfy_home() / "ComfyUI" / "output"),
            },
            "customized": {
                "engineDir": bool(manifest.get("engineDir")),
                "venvDir": bool(manifest.get("venvDir")),
                "modelsDir": bool(manifest.get("modelsDir")),
                "workflowsDir": bool(manifest.get("workflowsDir")),
                "inputDir": bool(manifest.get("inputDir")),
                "outputDir": bool(manifest.get("outputDir")),
            },
        }

    def validate_paths(self, payload: dict) -> dict:
        """目标路径校验:绝对路径、父目录可建可写、磁盘余量提示。轻操作同步应答。"""
        errors: dict[str, str] = {}
        warnings: dict[str, str] = {}
        for key in ("engineDir", "venvDir", "workflowsDir", "modelsDir", "inputDir", "outputDir"):
            raw = payload.get(key)
            if raw is None:
                continue
            if not isinstance(raw, str) or not raw.strip():
                errors[key] = "路径不能为空"
                continue
            path = Path(raw).expanduser()
            if not path.is_absolute():
                errors[key] = "必须是绝对路径"
                continue
            if key == "modelsDir":
                continue  # 模型目录=纯指针,校验在 update_config(mkdir)
            try:
                path.parent.mkdir(parents=True, exist_ok=True)
                probe = path.parent / ".my-write-probe"
                probe.write_text("ok", encoding="utf-8")
                probe.unlink(missing_ok=True)
            except OSError as exc:
                errors[key] = f"目录不可写({exc.strerror or exc})"
        result: dict = {"ok": not errors, "errors": errors, "warnings": warnings}
        try:
            import shutil as _shutil

            usage = _shutil.disk_usage(Path.home())
            free_gb = usage.free / (1024 ** 3)
            if free_gb < 10:
                result["warnings"]["disk"] = f"目标盘剩余空间约 {free_gb:.0f}GB(引擎+运行时约需 10GB 以上)"
        except OSError:
            pass
        return result

    def set_paths(self, payload: dict) -> dict:
        """未安装态直接落账三目录(安装时落到新位);已安装抛错指路迁移。"""
        if cm.engine_installed():
            raise EngineOpError("引擎已安装:更改目录请用「迁移」(移动现有文件)")
        updates = {k: payload.get(k) for k in self._PATH_KEYS if payload.get(k) is not None}
        if not updates:
            return self.paths_status()
        for key, raw in updates.items():
            if not isinstance(raw, str) or not raw.strip():
                raise EngineOpError("路径不能为空")
            path = Path(raw).expanduser()
            if not path.is_absolute():
                raise EngineOpError(f"{key} 必须是绝对路径")
            updates[key] = str(path)

        def _apply(manifest: dict) -> None:
            manifest.update(updates)

        cm.mutate_manifest(_apply)
        return self.paths_status()

    def set_io_dirs(self, payload: dict) -> dict:
        """输入/输出目录更改(09-11 用户需求:可迁出源码目录保持源码区整洁)。

        引擎运行中禁改(搬移文件须静止;改完须重启引擎才注入新参数)。
        已装引擎:现有目录内容逐项搬移到新位(参考图占位/生成结果全带走),
        旧目录搬空后顺手移除(源码区内不留空壳);未装引擎:仅落账,
        安装后首启即生效。走 manifest 键,spawn 注入官方
        --input-directory/--output-directory(追加在用户参数串之后=权威)。
        """
        port = cm.recorded_port()
        if port and self.is_healthy(port):
            raise EngineOpError("引擎运行中:请先停止引擎再更改输入/输出目录")
        manifest = cm.load_manifest()
        updates: dict[str, str] = {}
        for key, current in (
            ("inputDir", cm.configured_input_dir(manifest)),
            ("outputDir", cm.configured_output_dir(manifest)),
        ):
            raw = payload.get(key)
            if raw is None:
                continue
            if not isinstance(raw, str) or not raw.strip():
                raise EngineOpError("路径不能为空")
            path = Path(raw).expanduser()
            if not path.is_absolute():
                raise EngineOpError(f"{key} 必须是绝对路径")
            if path != current:
                updates[key] = str(path)
        if not updates:
            return self.paths_status()
        import shutil as _shutil

        for key in updates:
            old = (cm.configured_input_dir(manifest) if key == "inputDir"
                   else cm.configured_output_dir(manifest))
            new = Path(updates[key])
            if old.exists() and old.resolve() != new.resolve():
                new.mkdir(parents=True, exist_ok=True)
                for item in old.iterdir():
                    _shutil.move(str(item), str(new / item.name))
                try:
                    old.rmdir()  # 搬空即除壳(源码区内不留空目录)
                except OSError:
                    pass  # 非空(并发写入)或权限问题:留着无害

        def _apply(m: dict) -> None:
            m.update(updates)

        cm.mutate_manifest(_apply)
        return self.paths_status()

    def migrate_paths_job(self, payload: dict) -> str:
        """已安装态目录迁移:引擎/工作流目录搬移,venv 新位重建,落账+可选自启。"""
        if jobs.active_of("engine-migrate"):
            raise EngineOpError("目录迁移正在进行中")
        if jobs.active_of("engine-install") or jobs.active_of("engine-update") or jobs.active_of("engine-reset"):
            raise EngineOpError("引擎正在安装/更新/复位,迁移请稍后")
        manifest = cm.load_manifest()
        if not cm.engine_installed(manifest):
            raise EngineOpError("引擎尚未安装,无需迁移——直接修改目录即可")
        port = cm.recorded_port(manifest)
        if port and self.is_healthy(port):
            raise EngineOpError("请先停止引擎再迁移目录")
        updates = {k: payload.get(k) for k in self._PATH_KEYS if payload.get(k) is not None}
        validated = self.validate_paths(updates)
        if not validated["ok"]:
            detail = ";".join(f"{k}:{v}" for k, v in validated["errors"].items())
            raise EngineOpError(f"目标目录不可用——{detail}")
        job_id = jobs.create("engine-migrate", "准备迁移 ComfyUI 目录")
        jobs.start(job_id, lambda jid: self._migrate_paths(jid, updates, bool(payload.get("startAfter")))) 
        return job_id

    def _migrate_paths(self, job_id: str, updates: dict[str, str], start_after: bool) -> None:
        import shutil

        manifest = cm.load_manifest()
        old_engine = cm.configured_engine_dir(manifest)
        old_venv = cm.configured_venv_dir(manifest)
        old_workflows = cm.configured_workflows_dir(manifest)
        new_engine = Path(updates.get("engineDir") or old_engine)
        new_venv = Path(updates.get("venvDir") or old_venv)
        new_workflows = Path(updates.get("workflowsDir") or old_workflows)

        def _move_dir(src: Path, dst: Path, label: str, progress: int) -> None:
            if src == dst:
                return
            if dst.exists():
                raise EngineOpError(f"目标{label}目录已存在,请先清空或另选:{dst}")
            jobs.update(job_id, progress=progress, step=f"move-{label}", message=f"搬移{label}目录(跨盘较大时需数分钟)…")
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(src), str(dst))

        # ① 引擎源码(含 custom_nodes,整体搬)
        _move_dir(old_engine, new_engine, "引擎", 20)
        # ② 工作流库
        _move_dir(old_workflows, new_workflows, "工作流", 40)

        # ③ 落账(目录函数此后解析到新位)
        cm.mutate_manifest(lambda man: man.update(updates))

        # ④ venv:不可搬(bin 脚本 shebang 指旧绝对路径)——新位重建+依赖重装
        #    (pip 本地缓存命中,无重下流量);先建新后删旧,中途失败旧料仍在
        if old_venv != new_venv:
            jobs.update(job_id, progress=50, step="rebuild-venv", message="在新位置重建 Python 运行时(依赖走缓存,无需重下)…")
            _run([sys_python(), "-m", "venv", str(cm.venv_dir())], timeout=300.0)
            jobs.update(job_id, progress=60, step="pip-torch", message="恢复 PyTorch(走本地缓存)…")
            _pip(["install", "torch", "torchvision", "torchaudio"],
                 on_line=lambda line: jobs.update(job_id, tail_line=line))
            jobs.update(job_id, progress=80, step="pip-requirements", message="恢复 ComfyUI 依赖…")
            _pip(["install", "-r", str(cm.engine_source_dir() / "requirements.txt")],
                 on_line=lambda line: jobs.update(job_id, tail_line=line))
            shutil.rmtree(old_venv, ignore_errors=True)

        jobs.update(job_id, progress=92, step="finalize", message="更新账本…")
        _write_extra_model_paths(cm.configured_models_dir())
        jobs.update(job_id, progress=100, step="done", message="迁移完成")
        if start_after:
            try:
                self.start_sync()
            except EngineOpError:
                pass  # 自启失败不判迁移失败;用户可手动启动


def _tar_no_pycache(tarinfo):
    if tarinfo.name.endswith("__pycache__") or tarinfo.name.endswith(".pyc"):
        return None
    return tarinfo


# 绝对路径判定:/开头、Windows 盘符(C:\)与 UNC(\\server)都算
_ABS_SYMLINK_RE = re.compile(r"^(?:/|[A-Za-z]:[\\/]|\\\\)")


def _tar_snapshot_filter(warnings: list[str]):
    """快照打包过滤器:__pycache__/.pyc 之外,再拒收指向绝对路径的符号链接。

    拒收项(返回 None=跳过打包)记进 warnings,由 create_snapshot 落进快照
    meta.json 供审计;相对路径软链不受影响(ComfyUI 生态正常用法)。
    """
    def _filter(tarinfo):
        if _tar_no_pycache(tarinfo) is None:
            return None
        if tarinfo.issym() and _ABS_SYMLINK_RE.match(tarinfo.linkname):
            warnings.append(f"跳过绝对路径符号链接: {tarinfo.name} -> {tarinfo.linkname}")
            return None
        return tarinfo
    return _filter


def _verify_tarball(tar_path: Path) -> None:
    """gzip 整流解压校验:文件截断/CRC 损坏在这里抛出,不碰正式目录。"""
    with open(tar_path, "rb") as raw, gzip.GzipFile(fileobj=raw) as gz:
        while gz.read(1 << 20):
            pass


def _freeze_to_map(freeze_lines: list[str]) -> dict[str, str]:
    deps: dict[str, str] = {}
    for line in freeze_lines:
        if "==" in line and not line.startswith(("-", "@", "#")):
            name, _, version = line.partition("==")
            deps[name.strip().lower()] = version.strip()
    return deps


def sys_python() -> str:
    """创建 venv 用的解释器 = 应用已托管的 indygreg python(sidecar 自身即它)。"""
    return sys.executable


_manager: EngineManager | None = None
_manager_lock = threading.RLock()


def engine_manager() -> EngineManager:
    global _manager
    with _manager_lock:
        if _manager is None:
            _manager = EngineManager()
        return _manager
