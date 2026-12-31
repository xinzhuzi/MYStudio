# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""1231(任务 12-31-engine-auto-start-retire-preserve):应用自己停旧引擎,先看队列、停旧前保全执行历史。

此前只有「重启引擎」按钮做到「队列里有任务就不停 + 停之前把 GET /history 存一份」;自动拉起
(画布预热/按需启动/崩溃守卫)与维护重启链(插件装卸更新等)走到 start_sync 三处、restart() 两处
停旧时既不读队列也不存档——引擎不是应用带令牌拉起的(计划任务/终端/别的工具)、里面有执行历史
甚至正在跑任务时,用户一开画布就被顺手停掉(实录:venue-1230 第一回侧车日志「动态续接:…先停止
旧实例再重启」之后没有「停旧前已存执行历史」)。

本改动(五个停旧路口同一顺序):队列闸 → 存档 → 临停复核 → 停旧。
· 闸:/queue 忙(running 或 pending>0)=拒,不读 /history、不停旧、不 spawn;读不到队列时看实例
  年龄——创建不到 HEALTH_TIMEOUT_S 秒(冷启动窗,引擎刚起还没应答)照旧停旧重启,1227 那类
  「收编门过不了」的自愈不卡死;超出窗口或年龄读不到,按忙处理、拒。
· 存档:复用 _preserve_history_before_restart,按停旧来源分前缀与文件名(auto-start /
  maint-restart;"restart"=按钮,输出逐字节不变,见 test_engine_force_stop_gates);存不到不拦停旧。
· 复核:存档之后、动手之前再看一次 /queue,变忙就收手;读不到不拦(首判已按年龄判过)。
· 拒=EngineRetireRefused(EngineOpError 子类):job 里是大白话原文(不冠「内部错误」);运行态
  配置保存 update_config 被拒时回「已保存、未重启」。
全部桩替身(临时 MYSTUDIO_COMFYUI_HOME、_get_json 按口与路径分流、枚举/年龄/监听口/停旧/spawn
全可拨),零网络零真实子进程零真杀:本机常有真引擎在 17001,不打桩就会真连。
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import time
from types import SimpleNamespace
from urllib import error
from urllib.parse import urlparse

import pytest

from comfyui import engine_manager as em
from comfyui import manifest as cm
from comfyui.engine_manager import EngineManager, EngineOpError, jobs

PORT = 17000                      # 账本口
DRIFT = 17005                     # 自家实例的漂移口
OTHER = 18488                     # 按 pid 找到的监听口(argv 不带 --port)
LAUNCHER, INTERP = 21276, 22324   # 实录形状:venv 启动器(枚举得到的自家实例)/ 它带起的真解释器
COLD_PID = 61399                  # 冷启动窗内、还没应答的实例
MANAGED_PID = 4321                # 名下自持进程

EMPTY_QUEUE = {"queue_running": [], "queue_pending": []}
EMPTY_HISTORY: dict = {}
HISTORY = {
    "p-1": {"prompt": [1, "p-1", "dag", {}, [], []],
            "outputs": {"9": {"gifs": [{"filename": "镜一.mp4", "subfolder": "", "type": "output"}]}},
            "status": {"status_str": "error", "completed": False,
                       "messages": [["execution_error", "CUDA error: unknown error", "Traceback…"]]}},
    "p-2": {"prompt": [2, "p-2", "dag", {"1": {"class_type": "KSampler"}}, [], []],
            "outputs": {"7": {"images": [{"filename": "镜二.png", "subfolder": "第1章", "type": "output"}]}},
            "status": {"status_str": "success", "completed": True, "messages": []}},
}
HEALTHY_STATS = {"system": {"os": "posix"}, "devices": []}
BRIDGE_CONFIG = {"bridgeToken": "engine-side-token"}  # 替身盘里的引擎令牌(测试字面量,不是真令牌)
SIDECAR_TOKEN = "tok-sidecar"                          # 本管理器此刻能注入的令牌(同上)
REFUSED = error.URLError(ConnectionRefusedError(111, "Connection refused"))
AUTO_START_FILE_RE = re.compile(r"history-before-auto-start-\d{8}T\d{6}_\d{6}Z\.json")
MAINT_FILE_RE = re.compile(r"history-before-maint-restart-\d{8}T\d{6}_\d{6}Z\.json")
BUSY_PHRASE = "引擎忙，本次不停旧"  # PRD Req 2 逐字(全角逗号)
MAINT = "maint-restart"
AUTO = "auto-start"

NETSTAT = """
  Active Connections

  Proto  Local Address          Foreign Address        State           PID
  TCP    127.0.0.1:8188         0.0.0.0:0              LISTENING       22324
  TCP    127.0.0.1:8188         127.0.0.1:52000        ESTABLISHED     22324
  TCP    127.0.0.1:7000         0.0.0.0:0              LISTENING       777
  TCP    127.0.0.1:7001         127.0.0.1:52001        ESTABLISHED     777
  TCP    0.0.0.0:9000          0.0.0.0:0              LISTENING       5
  TCP    0.0.0.0:9100          0.0.0.0:0              LISTENING       not-a-pid
  UDP    0.0.0.0:5353           *:*                                    22324
"""


def _busy_queue(running: int = 1, pending: int = 0) -> dict:
    return {"queue_running": [[1, "p-1"]] * running, "queue_pending": [[2, "p-2"]] * pending}


def _http_error(url: str, code: int) -> error.HTTPError:
    return error.HTTPError(url, code, "Internal Server Error", {}, None)


def _raise_or_return(value):
    if isinstance(value, Exception):
        raise value
    return value


def _raises(exc: BaseException):
    def run(*args, **kwargs):
        raise exc
    return run


def _await_job(job_id: str) -> dict:
    job = jobs.get(job_id)
    for _ in range(500):  # jobs.start 起线程,这里等它落地(替身盘不真等,毫秒级)
        if job is not None and job["status"] != "running":
            break
        time.sleep(0.01)
        job = jobs.get(job_id)
    assert job is not None and job["status"] != "running"
    return job


def _archive_files(rig) -> list[str]:
    """引擎家 logs/ 里的执行历史存档(各来源都算;按文件名排序;目录不在=空表)。
    只认 .json 正式件:存档整份写完才换正式名,写一半的 .partial 不算存下了。"""
    logs = rig.home / "logs"
    return sorted(p.name for p in logs.glob("history-before-*.json") if p.is_file()) if logs.is_dir() else []


class _LiveProc:
    """名下活着的引擎进程替身(有 pid、恒存活)。"""

    def __init__(self, pid: int) -> None:
        self.pid = pid

    def poll(self):
        return None


class _Rig:
    """替身盘:一台(或几台)旧引擎 + 本管理器。引擎侧(按口:队列、执行历史)与本机侧(枚举、
    年龄、监听口、收编门探针)逐项可拨;停旧、停名下引擎、spawn 只记账不真做。"""

    def __init__(self, tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
        self.monkeypatch = monkeypatch
        self.home = tmp_path / "comfyui"
        monkeypatch.setenv("MYSTUDIO_COMFYUI_HOME", str(self.home))
        cm._read_cache.clear()
        cm.mutate_manifest(lambda m: m.update({"engine": {"version": "v0.9.2", "port": PORT}}))
        src = cm.engine_source_dir()
        src.mkdir(parents=True, exist_ok=True)
        (src / "main.py").write_text("print('engine')\n", encoding="utf-8")
        cm._read_cache.clear()
        self.manager = EngineManager()
        # 引擎侧(按口):值=应答,异常=读不到;没登记的口一律 KeyError(测试当场红,不回落真连接)
        self.queue: dict[int, object] = {}
        self.history: dict[int, object] = {}
        self.stats: dict[int, object] = {}
        self.queue_reads: list[int] = []
        self.history_reads: list[int] = []
        self.after_history_read = None  # 「存档期间队列变忙」用:读完 /history 立刻拨动队列
        # 本机侧
        self.home_procs: list[dict] | None = []          # 可改成 callable(restart() 会枚举两次)
        self.comfyui_ports: set[int] = set()             # _orphan_is_comfyui 为真的口
        self.bridge_tokens: dict[int, str | None] = {}   # _engine_bridge_token 的读数(没登记=None)
        self.bridge_ports: set[int] = set()              # _engine_speaks_bridge 为真的口
        self.ages: dict[int, float | None] = {}          # _process_age_seconds 的读数(没登记=None)
        self.listeners: dict[int, list[int]] = {}        # _port_listener_pids 的读数
        self.pid_ports: dict[int, list[int]] = {}        # _pid_listen_ports 的读数
        self.alive: set[int] = set()                     # _pid_alive 为真的 pid
        self.healthy = False                             # spawn 之前账本口上是否已有健康引擎
        # 记账
        self.spawns: list[dict] = []
        self.retire_calls: list[dict] = []
        self.files_at_retire: list[list[str]] = []
        self.retire_ok = True
        self.stop_calls = 0
        self.files_at_stop: list[list[str]] = []
        self.gate_calls: list[dict] = []
        self.start_sync_calls: list[dict] = []

    # -- 形态 --
    def drifted_token_mismatch(self, *, pid: int = LAUNCHER, port: int = DRIFT) -> None:
        """S1 形态:枚举到一台漂移口上的自家实例,应答 /system_stats,桥令牌失配(病灶签名)。"""
        self.home_procs = [{"pid": pid, "port": port, "args": "…"}]
        self.comfyui_ports = {port}
        self.bridge_tokens = {port: ""}

    def ledger_token_mismatch(self) -> None:
        """S3 形态:枚举空表,账本口上是应答桥端点的自家引擎,令牌失配。"""
        self.home_procs = []
        self.comfyui_ports = {PORT}
        self.bridge_tokens = {PORT: ""}

    def ledger_own_lineage(self) -> None:
        """S2 形态:枚举空表,账本口上的占用者应答漫影桥端点(自家脱管引擎)。"""
        self.home_procs = []
        self.comfyui_ports = {PORT}
        self.bridge_ports = {PORT}

    def pure_adoption(self) -> None:
        """纯收编态:_proc=None、收编 pid=None、只有 _running_port 在册(restart() 里 R0 不归它管)。"""
        self.manager._proc = None
        self.manager._adopted_pid = None
        self.manager._running_port = PORT

    def no_sleep(self) -> None:
        """restart() 停旧与重拉之间真睡 1 秒;替身盘不等。"""
        self.monkeypatch.setattr(em.time, "sleep", lambda _seconds: None)

    def turn_busy_during_archive(self, port: int) -> None:
        self.after_history_read = lambda: self.queue.__setitem__(port, _busy_queue())

    # -- 桩 --
    def install(self) -> None:
        mp, rig, manager = self.monkeypatch, self, self.manager

        def get_json(url: str, timeout: float = 5.0):
            parsed = urlparse(url)
            if parsed.path == "/queue":
                rig.queue_reads.append(parsed.port)
                return _raise_or_return(rig.queue[parsed.port])
            if parsed.path == "/history":
                rig.history_reads.append(parsed.port)
                value = _raise_or_return(rig.history[parsed.port])
                if rig.after_history_read is not None:
                    rig.after_history_read()
                return value
            if parsed.path == "/system_stats":
                return _raise_or_return(rig.stats.get(parsed.port, HEALTHY_STATS))
            if parsed.path == "/my_bridge/config":
                return _raise_or_return(rig.bridge_config.setdefault(parsed.port, BRIDGE_CONFIG))
            raise AssertionError(f"意外的探测口: {url}")

        real_gate = manager._retire_gate

        def gate(port, pids, source, *, recheck=False):
            rig.gate_calls.append({"port": port, "pids": list(pids), "source": source, "recheck": recheck})
            return real_gate(port, pids, source, recheck=recheck)

        def retire(port, *, extra_pids=None):
            rig.retire_calls.append({"port": port, "extra_pids": list(extra_pids) if extra_pids is not None else None})
            rig.files_at_retire.append(_archive_files(rig))
            return rig.retire_ok

        def stop(*, claim_unmanaged=False):
            rig.stop_calls += 1
            rig.files_at_stop.append(_archive_files(rig))
            manager._stop_generation += 1  # 照 _stop_managed_process:自增停止代数
            manager._proc = None           # 照 _reap_current_process:名下进程清空
            manager._adopted_pid = None
            manager._running_port = None
            return manager._stop_generation, True

        class _FakePopen:
            """spawn 替身:捕获 argv/env,恒存活(start_sync 正常走完健康路径)。"""
            pid = MANAGED_PID

            def __init__(self, argv, **kwargs):
                rig.spawns.append({"argv": argv, "kwargs": kwargs})

            def poll(self):
                return None

        mp.setattr(em, "_get_json", get_json)
        mp.setattr(manager, "_retire_gate", gate)
        mp.setattr(manager, "_retire_orphan_engine", retire)
        mp.setattr(manager, "_stop_managed_process", stop)
        mp.setattr(em.subprocess, "Popen", _FakePopen)
        mp.setattr(em.subprocess, "run", _raises(AssertionError("unexpected subprocess.run: 替身盘不起真实子进程")))
        mp.setattr(em, "_engine_home_processes",
                   lambda: rig.home_procs() if callable(rig.home_procs) else rig.home_procs)
        mp.setattr(manager, "_orphan_is_comfyui", lambda port: port in rig.comfyui_ports)
        mp.setattr(manager, "_engine_bridge_token", lambda port: rig.bridge_tokens.get(port))
        mp.setattr(em.bridge_contract, "resolve_bridge_token", lambda: SIDECAR_TOKEN)
        mp.setattr(manager, "_engine_speaks_bridge", lambda port: port in rig.bridge_ports)
        mp.setattr(em, "_process_age_seconds", lambda pid: rig.ages.get(pid))
        mp.setattr(em, "_port_listener_pids", lambda port: list(rig.listeners.get(port, [])))
        mp.setattr(em, "_pid_listen_ports", lambda pid: list(rig.pid_ports.get(pid, [])))
        mp.setattr(em, "_pid_alive", lambda pid, pid_created=None: pid in rig.alive)
        mp.setattr(em, "_spawn_engine_watchdog", lambda proc, log_path: None)
        mp.setattr(manager, "_enable_guard", lambda: None)
        mp.setattr(manager, "is_healthy", lambda port=None, timeout=2.0: rig.healthy or bool(rig.spawns))
        mp.setattr(manager, "node_count", lambda: 934)
        mp.setattr(em, "_port_bindable", lambda port: True)
        mp.setattr(em, "resolve_launch_port", lambda args_string, recorded, policy: PORT)


@pytest.fixture()
def rig(tmp_path, monkeypatch) -> _Rig:
    rig = _Rig(tmp_path, monkeypatch)
    rig.install()
    yield rig
    if rig.manager._log_file is not None:
        rig.manager._log_file.close()
    cm._read_cache.clear()


def _forbid_start_sync(rig) -> None:
    """restart() 的闸拒后不得走到 start_sync:换上记账即红的桩。"""
    def unexpected(*args, **kwargs):
        rig.start_sync_calls.append({"args": args, "kwargs": kwargs})
        raise AssertionError("restart() 闸拒后不得走到 start_sync(不 spawn)")

    rig.monkeypatch.setattr(rig.manager, "start_sync", unexpected)


# ── 纯函数、年龄、探测口 ────────────────────────────────────────────

@pytest.mark.parametrize("text, expected", [
    ("00:00", 0.0), ("01:05", 65.0), ("1:02:03", 3723.0), ("12-07:21:43", 1063303.0),
    ("00:45\n", 45.0),
    ("", None), ("abc", None), ("1-2", None), ("1:2:3:4", None), ("12-07:21:43 extra", None), (None, None),
])
def test_parse_ps_etime_accepts_day_hour_minute_shapes(text, expected):
    assert em._parse_ps_etime(text) == expected


def test_process_age_windows_filetime_to_epoch(monkeypatch):
    monkeypatch.setattr(os, "name", "nt")
    filetime_30s_ago = int((time.time() - 30 + em._WINDOWS_EPOCH_OFFSET_S) * 1e7)  # FILETIME=自 1601 起的 100 纳秒数
    monkeypatch.setattr(em, "_windows_process_created", lambda pid: filetime_30s_ago if pid == INTERP else None)
    assert em._WINDOWS_EPOCH_OFFSET_S == 11_644_473_600
    assert em._process_age_seconds(INTERP) == pytest.approx(30, abs=2)
    assert em._process_age_seconds(99) is None, "创建时间读不到=None"


def test_process_age_posix_reads_ps_etime(monkeypatch):
    assert os.name != "nt"
    calls: list[list[str]] = []

    def run(argv, **kwargs):
        calls.append(argv)
        return SimpleNamespace(returncode=0, stdout="00:45\n")

    monkeypatch.setattr(em.subprocess, "run", run)
    assert em._process_age_seconds(INTERP) == 45
    assert calls == [["ps", "-p", str(INTERP), "-o", "etime="]]
    assert em._process_age_seconds(0) is None and em._process_age_seconds(-1) is None
    assert em._process_age_seconds("x") is None  # type: ignore[arg-type]
    assert len(calls) == 1, "非正/非整数 pid 不起子进程"
    monkeypatch.setattr(em.subprocess, "run", _raises(OSError("no ps")))
    assert em._process_age_seconds(INTERP) is None
    monkeypatch.setattr(em.subprocess, "run", _raises(subprocess.TimeoutExpired("ps", 5.0)))
    assert em._process_age_seconds(INTERP) is None
    monkeypatch.setattr(em.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=1, stdout=""))
    assert em._process_age_seconds(INTERP) is None, "进程没了(ps 非零退出、空输出)=None"
    monkeypatch.setattr(em.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=1, stdout="00:45\n"))
    assert em._process_age_seconds(INTERP) is None, "ps 非零退出=清单没拿到,输出不可信,不看内容"
    monkeypatch.setattr(em.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=0, stdout="garbage"))
    assert em._process_age_seconds(INTERP) is None


def test_instance_age_takes_oldest_and_none_when_unreadable(rig, monkeypatch):
    manager = rig.manager
    ages = {1: 30.0, 2: 200.0}
    monkeypatch.setattr(em, "_process_age_seconds", lambda pid: ages.get(pid))
    assert manager._instance_age([1, 2], 0) == 200, "多个取最老的:任一不在窗内就不算冷启动"
    assert manager._instance_age([1], 0) == 30
    assert manager._instance_age([3], 0) is None
    listener_ports: list[int] = []
    monkeypatch.setattr(em, "_port_listener_pids", lambda port: listener_ports.append(port) or [2])
    assert manager._instance_age([], PORT) == 200, "pids 空表时年龄取口的监听者"
    assert manager._instance_age([], 0) is None and listener_ports == [PORT], "没口可查就不查监听者"
    ages[2] = None
    assert manager._instance_age([], PORT) is None, "都读不到=None"


@pytest.mark.parametrize("stdout, expected", [
    ("p14162\nf76\nn127.0.0.1:18488\n", [18488]),
    ("p1\nfn\nn127.0.0.1:8188\nn*:9000\n", [8188, 9000]),
    ("p1\nn[::1]:8188\n", [8188]),
    ("n*:9000\nn*:9000\nn[::]:18488\n", [9000, 18488]),
    ("p1\nfn\n", []), ("", []), (None, []), ("nabc\nn\nn:\n", []),
])
def test_parse_lsof_listen_ports_fields(stdout, expected):
    assert em._parse_lsof_listen_ports(stdout) == expected


def test_parse_netstat_listen_ports_filters_pids_and_state():
    assert em._parse_netstat_listen_ports(NETSTAT, {22324, 777}) == [7000, 8188]
    assert em._parse_netstat_listen_ports(NETSTAT, {777}) == [7000], "集合外的 pid(22324)不算"
    assert em._parse_netstat_listen_ports(NETSTAT, {22324}) == [8188], "LISTENING 才算,ESTABLISHED 的口不进表"
    assert em._parse_netstat_listen_ports(NETSTAT, set()) == []
    assert em._parse_netstat_listen_ports(NETSTAT, {0, -1, "x"}) == [], "非正/非整数 pid 不算"
    assert em._parse_netstat_listen_ports("", {22324}) == []
    assert em._parse_netstat_listen_ports(None, {22324}) == []


def test_pid_listen_ports_posix_reads_lsof_and_swallows_failures(monkeypatch):
    assert os.name != "nt"
    calls: list[list[str]] = []

    def run(argv, **kwargs):
        calls.append(argv)
        return SimpleNamespace(returncode=0, stdout="p14162\nf76\nn127.0.0.1:18488\n")

    monkeypatch.setattr(em.subprocess, "run", run)
    assert em._pid_listen_ports(LAUNCHER) == [18488]
    assert calls == [["lsof", "-nP", "-a", "-p", str(LAUNCHER), "-iTCP", "-sTCP:LISTEN", "-F", "n"]], \
        "只查本 pid,只要监听态,字段输出"
    monkeypatch.setattr(em.subprocess, "run", _raises(OSError("no lsof")))
    assert em._pid_listen_ports(LAUNCHER) == []
    monkeypatch.setattr(em.subprocess, "run", _raises(subprocess.TimeoutExpired("lsof", 5.0)))
    assert em._pid_listen_ports(LAUNCHER) == []
    monkeypatch.setattr(em.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=1, stdout=""))
    assert em._pid_listen_ports(LAUNCHER) == [], "不监听的 pid(lsof 空输出、rc=1)=空表"
    assert len(calls) == 1
    monkeypatch.setattr(em.subprocess, "run", _raises(AssertionError("非正/非整数 pid 不起子进程")))
    assert em._pid_listen_ports(0) == [] and em._pid_listen_ports(-1) == []
    assert em._pid_listen_ports("x") == []  # type: ignore[arg-type]


def test_pid_listen_ports_windows_includes_process_tree(monkeypatch):
    monkeypatch.setattr(os, "name", "nt")  # macOS 上不设走不到 Windows 分支
    netstat = "  TCP    127.0.0.1:8188         0.0.0.0:0              LISTENING       22324\n"
    monkeypatch.setattr(em.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=0, stdout=netstat))
    monkeypatch.setattr(em, "_windows_process_created", lambda pid: 111)
    # 实录形态:枚举到的是 venv 启动器,监听口在它带起的真解释器上
    monkeypatch.setattr(em, "_windows_bound_identities", lambda pid, pid_created: {LAUNCHER: 111, INTERP: 444})
    assert em._pid_listen_ports(LAUNCHER) == [8188], "按进程树反查:启动器自己的 pid 不监听,解释器的监听口算进来"
    monkeypatch.setattr(em, "_windows_bound_identities", lambda pid, pid_created: None)
    assert em._pid_listen_ports(LAUNCHER) == [], "树绑不上就只查本 pid=空表"


def test_first_readable_listen_port_tries_each_pid_and_port(rig, monkeypatch):
    rig.pid_ports = {LAUNCHER: [], INTERP: [8188, 9000]}
    states = {8188: "unknown", 9000: "empty"}
    monkeypatch.setattr(rig.manager, "_queue_state", lambda port: {"state": states[port]})
    assert rig.manager._first_readable_listen_port([LAUNCHER, INTERP]) == 9000, "逐个 pid、逐个口,第一个读得到的即它"
    states[9000] = "busy"
    assert rig.manager._first_readable_listen_port([LAUNCHER, INTERP]) == 9000, "忙也算读得到(读得到才有资格判忙)"
    states[9000] = "unknown"
    assert rig.manager._first_readable_listen_port([LAUNCHER, INTERP]) == 0, "都读不到=0"
    assert rig.manager._first_readable_listen_port([]) == 0


# ── 闸的真值表(直测 _retire_gate)────────────────────────────────────

class TestRetireGate:
    def _queue(self, rig, monkeypatch, state, *, running=None, pending=None):
        monkeypatch.setattr(rig.manager, "_queue_state",
                            lambda port: {"state": state, "running": running, "pending": pending})

    def test_gate_passes_when_queue_empty(self, rig, monkeypatch):
        self._queue(rig, monkeypatch, "empty", running=0, pending=0)
        monkeypatch.setattr(em, "_process_age_seconds", _raises(AssertionError("队列读得到就不看年龄")))
        assert rig.manager._retire_gate(PORT, [LAUNCHER], AUTO) is None

    @pytest.mark.parametrize("running, pending, expected", [
        (2, 0, "执行中 2 条,排队 0 条"),
        (0, 3, "执行中 0 条,排队 3 条"),
    ])
    def test_gate_refuses_busy_and_logs_exact_phrase(self, rig, monkeypatch, capsys, running, pending, expected):
        self._queue(rig, monkeypatch, "busy", running=running, pending=pending)
        monkeypatch.setattr(em, "_process_age_seconds", _raises(AssertionError("队列忙就不看年龄")))
        assert rig.manager._retire_gate(PORT, [LAUNCHER], AUTO) == "queue_busy"
        out = capsys.readouterr().out
        assert BUSY_PHRASE in out, "PRD Req 2 的日志逐字(全角逗号)"
        assert expected in out and f"pid [{LAUNCHER}],端口 {PORT}" in out

    def test_gate_exempts_cold_start_when_queue_unreadable(self, rig, monkeypatch, capsys):
        self._queue(rig, monkeypatch, "unknown")
        rig.ages = {LAUNCHER: 30.0}
        assert rig.manager._retire_gate(PORT, [LAUNCHER], AUTO) is None
        out = capsys.readouterr().out
        assert "冷启动窗" in out and BUSY_PHRASE not in out

    @pytest.mark.parametrize("age", [200.0, None])
    def test_gate_refuses_unreadable_queue_past_window_or_unknown_age(self, rig, monkeypatch, capsys, age):
        self._queue(rig, monkeypatch, "unknown")
        rig.ages = {LAUNCHER: age}
        assert rig.manager._retire_gate(PORT, [LAUNCHER], AUTO) == "queue_unreadable"
        out = capsys.readouterr().out
        assert "按忙处理，本次不停旧" in out, "读不到且不在窗内:按忙处理、不动,日志说清原因"
        assert BUSY_PHRASE not in out, "不是真读到忙,不冒用「引擎忙」那句"
        assert ("超出冷启动窗 120 秒" if age is not None else "实例创建时间读不到") in out

    def test_gate_unrecognized_port_needs_cold_start_exemption(self, rig):
        rig.ages = {COLD_PID: None}
        assert rig.manager._retire_gate(0, [COLD_PID], AUTO) == "queue_unreadable", "没口可读、年龄也读不到=拒"
        rig.ages = {COLD_PID: 30.0}
        assert rig.manager._retire_gate(0, [COLD_PID], AUTO) is None, "没口可读但在冷启动窗内=放行"
        assert rig.queue_reads == [], "没口就不发请求(engine_url(None) 会回落账本口,不能读)"

    def test_gate_falls_back_to_port_listeners_for_age(self, rig):
        rig.listeners = {PORT: [INTERP]}
        rig.ages = {INTERP: 200.0}
        rig.queue[PORT] = REFUSED
        assert rig.manager._retire_gate(PORT, [], AUTO) == "queue_unreadable"
        assert rig.queue_reads == [PORT]
        rig.ages = {INTERP: 30.0}
        assert rig.manager._retire_gate(PORT, [], AUTO) is None, "只知道口时,年龄按口的监听者算"

    def test_gate_recheck_refuses_only_on_busy(self, rig, monkeypatch, capsys):
        monkeypatch.setattr(em, "_process_age_seconds", _raises(AssertionError("复核不读年龄")))
        self._queue(rig, monkeypatch, "busy", running=1, pending=0)
        assert rig.manager._retire_gate(PORT, [LAUNCHER], AUTO, recheck=True) == "queue_busy"
        out = capsys.readouterr().out
        assert BUSY_PHRASE in out and "停旧前复核" in out
        self._queue(rig, monkeypatch, "unknown")
        assert rig.manager._retire_gate(PORT, [LAUNCHER], AUTO, recheck=True) is None, "复核读不到不拦(首判已按年龄判过)"
        assert "停旧前复核读不到队列" in capsys.readouterr().out


# ── start_sync 三处停旧(真跑 start_sync)────────────────────────────

class TestStartSyncStops:
    def test_s1_archives_history_before_retire(self, rig, capsys):
        """AC1(S1):枚举到的自家实例(令牌失配)停旧之前,执行历史已按「自动拉起」落盘。"""
        rig.drifted_token_mismatch()
        rig.queue[DRIFT] = EMPTY_QUEUE
        rig.history[DRIFT] = HISTORY
        result = rig.manager.start_sync()
        assert result == {"running": True, "port": PORT}
        files = _archive_files(rig)
        assert len(files) == 1 and AUTO_START_FILE_RE.fullmatch(files[0]), files
        assert json.loads((rig.home / "logs" / files[0]).read_text(encoding="utf-8")) == HISTORY, "内容逐项相等"
        assert rig.files_at_retire == [files], "存档在停旧之前已在盘上"
        assert rig.retire_calls == [{"port": DRIFT, "extra_pids": [LAUNCHER]}]
        assert rig.history_reads == [DRIFT] and len(rig.spawns) == 1
        assert [(c["port"], c["pids"], c["source"], c["recheck"]) for c in rig.gate_calls] == [
            (DRIFT, [LAUNCHER], AUTO, False), (DRIFT, [LAUNCHER], AUTO, True)]
        out = capsys.readouterr().out
        assert "自动拉起:停旧前已存执行历史(2 条)" in out and str(rig.home / "logs" / files[0]) in out
        assert "执行历史没存下来" not in out

    def test_s1_busy_queue_leaves_old_engine_alone(self, rig, capsys):
        """AC2(S1):队列里有任务就不停旧、不存档、不 spawn,报错与日志都是大白话。"""
        rig.drifted_token_mismatch()
        rig.queue[DRIFT] = _busy_queue(running=1, pending=2)
        with pytest.raises(em.EngineRetireRefused) as ctx:
            rig.manager.start_sync()
        assert "本次不停旧" in str(ctx.value) and f"端口 {DRIFT}(pid [{LAUNCHER}])" in str(ctx.value)
        assert rig.retire_calls == [] and rig.spawns == []
        assert rig.history_reads == [] and _archive_files(rig) == [], "闸拒=不读 /history、无存档文件"
        out = capsys.readouterr().out
        assert BUSY_PHRASE in out and "执行中 1 条,排队 2 条" in out
        assert [c["recheck"] for c in rig.gate_calls] == [False]

    @pytest.mark.parametrize("shape", ["claimed_port_refusing", "unclaimed_port_listener_refusing"])
    def test_s1_cold_start_instance_still_retired(self, rig, capsys, shape):
        """AC3:刚起、还没应答的实例读不到队列,创建不到 HEALTH_TIMEOUT_S 秒=照旧停旧重启。"""
        if shape == "claimed_port_refusing":
            # argv 带了 --port 但还没开始应答(拒连)
            rig.home_procs = [{"pid": COLD_PID, "port": PORT, "args": "…"}]
            rig.queue[PORT] = REFUSED
            rig.history[PORT] = REFUSED
            expected_retire = {"port": PORT, "extra_pids": [COLD_PID]}
        else:
            # argv 不带 --port;按 pid 找到监听口但 /queue 拒连=读不到,回到没口的口径
            rig.home_procs = [{"pid": COLD_PID, "port": None, "args": "…"}]
            rig.pid_ports = {COLD_PID: [PORT]}
            rig.queue[PORT] = REFUSED
            expected_retire = {"port": 0, "extra_pids": [COLD_PID]}
        rig.ages = {COLD_PID: 30.0}
        result = rig.manager.start_sync()
        assert result == {"running": True, "port": PORT}, "冷启动自愈不卡死"
        assert rig.retire_calls == [expected_retire] and len(rig.spawns) == 1
        assert _archive_files(rig) == [], "读不到历史:如实记「没存下来」,不落文件"
        out = capsys.readouterr().out
        assert "冷启动窗" in out and BUSY_PHRASE not in out

    def test_s1_unreadable_queue_past_window_refuses(self, rig, capsys):
        rig.home_procs = [{"pid": COLD_PID, "port": None, "args": "…"}]
        rig.pid_ports = {COLD_PID: []}
        rig.ages = {COLD_PID: 200.0}
        with pytest.raises(em.EngineRetireRefused) as ctx:
            rig.manager.start_sync()
        assert "本次不停旧" in str(ctx.value)
        assert rig.retire_calls == [] and rig.spawns == [] and _archive_files(rig) == []
        assert "超出冷启动窗" in capsys.readouterr().out

    def test_s1_two_instances_gate_all_before_stopping_any(self, rig):
        """X 空闲 + Y 忙(不同口):先全部过闸,任一忙=一台都不停。"""
        rig.home_procs = [{"pid": 11, "port": DRIFT, "args": "…"}, {"pid": 22, "port": PORT, "args": "…"}]
        rig.queue[DRIFT] = EMPTY_QUEUE
        rig.queue[PORT] = _busy_queue()
        with pytest.raises(em.EngineRetireRefused) as ctx:
            rig.manager.start_sync()
        assert f"端口 {PORT}(pid [22])" in str(ctx.value), "报错点名忙的那台"
        assert rig.retire_calls == [] and rig.spawns == []
        assert rig.history_reads == [], "空闲的那台也不存档(一台都没停,不留下半程)"
        assert [(c["port"], c["recheck"]) for c in rig.gate_calls] == [(DRIFT, False), (PORT, False)]

    @pytest.mark.parametrize("where", ["s1", "s3", "s2"])
    def test_start_sync_refusals_are_engine_retire_refused(self, rig, where):
        """三个路口的闸拒都是 EngineRetireRefused,且仍是 EngineOpError(既有 except 不受影响)。"""
        rig.queue[PORT] = _busy_queue()
        rig.queue[DRIFT] = _busy_queue()
        if where == "s1":
            rig.drifted_token_mismatch()
            call = rig.manager.start_sync
        elif where == "s3":
            rig.ledger_token_mismatch()
            call = rig.manager.start_sync
        else:
            rig.ledger_own_lineage()

            def call():
                return rig.manager.start_sync(allow_adoption=False)

        with pytest.raises(em.EngineRetireRefused) as ctx:
            call()
        assert isinstance(ctx.value, EngineOpError) and "本次不停旧" in str(ctx.value)
        assert rig.retire_calls == [] and rig.spawns == []

    def test_s1_port_unknown_resolves_listener_port_for_queue_and_history(self, rig):
        """argv 不带 --port:按 pid 找到读得到 /queue 的监听口,队列与历史都从它读;停旧仍按原形态。"""
        rig.home_procs = [{"pid": LAUNCHER, "port": None, "args": "…"}]
        rig.pid_ports = {LAUNCHER: [OTHER]}
        rig.queue[OTHER] = EMPTY_QUEUE
        rig.history[OTHER] = HISTORY
        assert rig.manager.start_sync() == {"running": True, "port": PORT}
        files = _archive_files(rig)
        assert len(files) == 1 and AUTO_START_FILE_RE.fullmatch(files[0])
        assert json.loads((rig.home / "logs" / files[0]).read_text(encoding="utf-8")) == HISTORY
        assert rig.history_reads == [OTHER] and OTHER in rig.queue_reads
        assert rig.retire_calls == [{"port": 0, "extra_pids": [LAUNCHER]}]
        assert rig.files_at_retire == [files]

    def test_s1_port_unknown_without_readable_listener_skips_archive_but_still_retires(self, rig, capsys):
        """没自称口、也找不到读得到的监听口:记「未识别到端口」、不读不落文件,冷启动窗内照常停旧。"""
        rig.home_procs = [{"pid": COLD_PID, "port": None, "args": "…"}]
        rig.pid_ports = {COLD_PID: []}
        rig.ages = {COLD_PID: 30.0}
        assert rig.manager.start_sync() == {"running": True, "port": PORT}
        assert rig.retire_calls == [{"port": 0, "extra_pids": [COLD_PID]}] and len(rig.spawns) == 1
        assert rig.history_reads == [] and _archive_files(rig) == []
        assert "自动拉起:未识别到端口,执行历史无处可读,照常停旧重启" in capsys.readouterr().out

    @pytest.mark.parametrize("failure", [
        error.URLError(TimeoutError("timed out")),                       # 超时
        _http_error(f"http://127.0.0.1:{DRIFT}/history", 500),           # 接口报错
        REFUSED,                                                         # 拒连
        json.JSONDecodeError("Expecting value", "doc", 0),              # 应答不是 JSON
        "disk_full_on_rename",                                           # 写盘失败:落盘换正式名时磁盘满
    ])
    def test_s1_archive_unreadable_or_unwritable_still_retires_and_logs(
            self, rig, capsys, monkeypatch, failure):
        rig.drifted_token_mismatch()
        rig.queue[DRIFT] = EMPTY_QUEUE
        rig.history[DRIFT] = HISTORY
        if failure == "disk_full_on_rename":
            real_replace = os.replace

            def no_space_left(src, dst):
                if "history-before-" in os.fspath(src):
                    raise OSError(28, "No space left on device")
                return real_replace(src, dst)

            monkeypatch.setattr(em.os, "replace", no_space_left)
        else:
            rig.history[DRIFT] = failure
        assert rig.manager.start_sync() == {"running": True, "port": PORT}, "存不到不拦停旧重启"
        assert rig.retire_calls == [{"port": DRIFT, "extra_pids": [LAUNCHER]}] and len(rig.spawns) == 1
        assert _archive_files(rig) == []
        out = capsys.readouterr().out
        assert "执行历史没存下来" in out and "照常停旧重启" in out
        assert (rig.home / "logs" / "engine.log").read_text(encoding="utf-8").count("执行历史没存下来") == 1, \
            "引擎日志里也明说"

    def test_s1_same_engine_enumerated_twice_is_stopped_by_one_retire(self, rig):
        """同一台被枚举成两条(启动器 + 解释器自称同一个口):一份档、一次复核、一次停旧,启动成功。"""
        rig.home_procs = [{"pid": LAUNCHER, "port": PORT, "args": "…"}, {"pid": INTERP, "port": PORT, "args": "…"}]
        rig.queue[PORT] = EMPTY_QUEUE
        rig.history[PORT] = HISTORY
        assert rig.manager.start_sync() == {"running": True, "port": PORT}
        assert rig.retire_calls == [{"port": PORT, "extra_pids": [LAUNCHER, INTERP]}], "一次停旧带走两个 pid"
        assert len(rig.history_reads) == 1 and len(_archive_files(rig)) == 1, "只存一份档"
        assert [c["recheck"] for c in rig.gate_calls] == [False, True], "只复核一次"
        assert len(rig.spawns) == 1

    def test_s1_two_instances_claiming_same_port_are_both_stopped(self, rig):
        """两台不同实例自称同一个口(一台绑上、一台没绑上):同一次停旧带两个 pid,零遗漏。"""
        rig.home_procs = [{"pid": 11, "port": PORT, "args": "…"}, {"pid": 22, "port": PORT, "args": "…"}]
        rig.queue[PORT] = EMPTY_QUEUE
        rig.alive = {11, 22}

        def retire(port, *, extra_pids=None):
            rig.retire_calls.append({"port": port, "extra_pids": extra_pids})
            rig.alive -= set(extra_pids or [])  # 停旧桩:名单里的都停掉
            return True

        rig.monkeypatch.setattr(rig.manager, "_retire_orphan_engine", retire)
        assert rig.manager.start_sync()["running"] is True
        assert rig.retire_calls == [{"port": PORT, "extra_pids": [11, 22]}]
        assert rig.alive == set(), "绑上口的与没绑上口的都停了"

    def test_s1_queue_fills_up_during_archive_is_not_stopped(self, rig, capsys):
        rig.drifted_token_mismatch()
        rig.queue[DRIFT] = EMPTY_QUEUE
        rig.history[DRIFT] = HISTORY
        rig.turn_busy_during_archive(DRIFT)
        with pytest.raises(em.EngineRetireRefused) as ctx:
            rig.manager.start_sync()
        assert "本次不停旧" in str(ctx.value)
        assert rig.retire_calls == [] and rig.spawns == []
        out = capsys.readouterr().out
        assert BUSY_PHRASE in out and "停旧前复核" in out
        assert [c["recheck"] for c in rig.gate_calls] == [False, True]

    def test_s3_archives_history_before_retire(self, rig, capsys):
        """AC1(S3):账本口引擎令牌失配,停旧前已存档。"""
        rig.ledger_token_mismatch()
        rig.queue[PORT] = EMPTY_QUEUE
        rig.history[PORT] = HISTORY
        assert rig.manager.start_sync() == {"running": True, "port": PORT}
        files = _archive_files(rig)
        assert len(files) == 1 and AUTO_START_FILE_RE.fullmatch(files[0])
        assert json.loads((rig.home / "logs" / files[0]).read_text(encoding="utf-8")) == HISTORY
        assert rig.files_at_retire == [files] and rig.history_reads == [PORT]
        assert rig.retire_calls == [{"port": PORT, "extra_pids": None}]
        assert [(c["port"], c["pids"], c["source"], c["recheck"]) for c in rig.gate_calls] == [
            (PORT, [], AUTO, False), (PORT, [], AUTO, True)]
        assert "自动拉起:停旧前已存执行历史(2 条)" in capsys.readouterr().out

    def test_s3_busy_queue_leaves_old_engine_alone(self, rig, capsys):
        """AC2(S3)。"""
        rig.ledger_token_mismatch()
        rig.queue[PORT] = _busy_queue(pending=1)
        with pytest.raises(em.EngineRetireRefused) as ctx:
            rig.manager.start_sync()
        assert f"端口 {PORT} 的漫影 ComfyUI 实例" in str(ctx.value) and "本次不停旧" in str(ctx.value)
        assert rig.retire_calls == [] and rig.spawns == []
        assert rig.history_reads == [] and _archive_files(rig) == []
        assert BUSY_PHRASE in capsys.readouterr().out

    def test_s2_maintenance_chain_archives_before_retire(self, rig, capsys):
        """AC1(S2):维护重启链经 start_sync(allow_adoption=False) 停旧前已存档,来源记「维护重启」。"""
        rig.ledger_own_lineage()
        rig.queue[PORT] = EMPTY_QUEUE
        rig.history[PORT] = HISTORY
        assert rig.manager.start_sync(allow_adoption=False) == {"running": True, "port": PORT}
        files = _archive_files(rig)
        assert len(files) == 1 and MAINT_FILE_RE.fullmatch(files[0]), files
        assert json.loads((rig.home / "logs" / files[0]).read_text(encoding="utf-8")) == HISTORY
        assert rig.files_at_retire == [files] and rig.history_reads == [PORT]
        assert rig.retire_calls == [{"port": PORT, "extra_pids": None}]
        assert [(c["source"], c["recheck"]) for c in rig.gate_calls] == [(MAINT, False), (MAINT, True)]
        assert "维护重启:停旧前已存执行历史(2 条)" in capsys.readouterr().out

    def test_s2_busy_queue_leaves_old_engine_alone(self, rig, capsys):
        """AC4(S2 的闸)。"""
        rig.ledger_own_lineage()
        rig.queue[PORT] = _busy_queue()
        with pytest.raises(em.EngineRetireRefused) as ctx:
            rig.manager.start_sync(allow_adoption=False)
        assert "本次不停旧" in str(ctx.value)
        assert rig.retire_calls == [] and rig.spawns == []
        assert rig.history_reads == [] and _archive_files(rig) == []
        assert BUSY_PHRASE in capsys.readouterr().out

    @pytest.mark.parametrize("where", ["s2", "s3", "s4"])
    def test_recheck_catches_queue_filling_up_at_s2_s3_s4(self, rig, where):
        """三处只钉了「忙则拒」,这里钉复核:首判空、存档期间变忙 → 收手,不停旧。"""
        rig.queue[PORT] = EMPTY_QUEUE
        rig.history[PORT] = HISTORY
        rig.turn_busy_during_archive(PORT)
        if where == "s4":
            rig.pure_adoption()
            rig.home_procs = lambda: [{"pid": LAUNCHER, "port": PORT, "args": "…"}]
            rig.no_sleep()
            call = rig.manager.restart
        elif where == "s2":
            rig.ledger_own_lineage()

            def call():
                return rig.manager.start_sync(allow_adoption=False)

        else:
            rig.ledger_token_mismatch()
            call = rig.manager.start_sync
        with pytest.raises(em.EngineRetireRefused) as ctx:
            call()
        assert "本次不停旧" in str(ctx.value)
        assert rig.retire_calls == [] and rig.spawns == []
        assert rig.gate_calls[-1]["recheck"] is True


# ── restart() 两处停旧(R0 停名下引擎、S4 停收编口上的残留实例)──────

class TestRestartStops:
    def test_restart_archives_managed_engine_history_before_stop(self, rig, capsys):
        """AC4(R0 存档):名下进程活着,队列空 → 存档先于 _stop_managed_process 落盘。"""
        rig.manager._proc = _LiveProc(MANAGED_PID)
        rig.queue[PORT] = EMPTY_QUEUE
        rig.history[PORT] = HISTORY
        rig.no_sleep()
        assert rig.manager.restart() == {"running": True, "port": PORT}
        files = _archive_files(rig)
        assert len(files) == 1 and MAINT_FILE_RE.fullmatch(files[0]), files
        assert json.loads((rig.home / "logs" / files[0]).read_text(encoding="utf-8")) == HISTORY
        assert rig.stop_calls == 1 and rig.files_at_stop == [files], "停名下引擎时文件已在盘上"
        assert rig.retire_calls == []
        assert [(c["port"], c["pids"], c["source"], c["recheck"]) for c in rig.gate_calls] == [
            (PORT, [MANAGED_PID], MAINT, False), (PORT, [MANAGED_PID], MAINT, True)]
        assert "维护重启:停旧前已存执行历史(2 条)" in capsys.readouterr().out

    def test_restart_adopted_instance_alive_passes_gate_archives_then_stops(self, rig):
        """收编实例活着(_proc=None):闸按收编 pid 判、存档在停之前落盘。"""
        rig.manager._proc = None
        rig.manager._adopted_pid = LAUNCHER
        rig.manager._running_port = PORT
        rig.alive = {LAUNCHER}
        rig.queue[PORT] = EMPTY_QUEUE
        rig.history[PORT] = HISTORY
        rig.no_sleep()
        assert rig.manager.restart() == {"running": True, "port": PORT}
        assert rig.gate_calls[0]["pids"] == [LAUNCHER], "闸带的是收编实例的 pid(年龄按它算)"
        files = _archive_files(rig)
        assert len(files) == 1 and MAINT_FILE_RE.fullmatch(files[0])
        assert rig.stop_calls == 1 and rig.files_at_stop == [files]

    def test_restart_busy_queue_refuses_before_stopping(self, rig):
        """AC4(R0 的闸):名下进程活着、队列忙 → 拒,不停、不 spawn、不读 /history。"""
        rig.manager._proc = _LiveProc(MANAGED_PID)
        rig.queue[PORT] = _busy_queue()
        rig.no_sleep()
        with pytest.raises(em.EngineRetireRefused) as ctx:
            rig.manager.restart()
        assert "本次不停旧" in str(ctx.value)
        assert rig.stop_calls == 0 and rig.retire_calls == [] and rig.spawns == []
        assert rig.history_reads == [] and _archive_files(rig) == []

    def test_restart_after_explicit_stop_skips_r0_gate_and_spawns(self, rig):
        """回滚/复位形态(先 stop() 再 restart():_proc=None、收编 pid=None、_running_port 已清):
        闸与存档一次都不碰,直接 spawn——行为不变。"""
        rig.manager._proc = None
        rig.manager._adopted_pid = None
        rig.manager._running_port = None
        rig.no_sleep()
        assert rig.manager.restart() == {"running": True, "port": PORT}
        assert rig.queue_reads == [] and rig.history_reads == []
        assert rig.gate_calls == [] and _archive_files(rig) == []
        assert len(rig.spawns) == 1 and rig.stop_calls == 1

    def test_restart_s4_archives_before_retiring_leftover_on_adopted_port(self, rig):
        """AC4(S4 存档):收编口上的残留实例,存档先于停旧。"""
        rig.pure_adoption()
        rig.home_procs = lambda: [] if rig.retire_calls else [{"pid": LAUNCHER, "port": PORT, "args": "…"}]
        rig.queue[PORT] = EMPTY_QUEUE
        rig.history[PORT] = HISTORY
        rig.no_sleep()
        assert rig.manager.restart() == {"running": True, "port": PORT}
        files = _archive_files(rig)
        assert len(files) == 1 and MAINT_FILE_RE.fullmatch(files[0]), files
        assert json.loads((rig.home / "logs" / files[0]).read_text(encoding="utf-8")) == HISTORY
        assert rig.retire_calls == [{"port": PORT, "extra_pids": [LAUNCHER]}]
        assert rig.files_at_retire == [files], "停旧时文件已在盘上"
        assert [(c["port"], c["pids"], c["source"], c["recheck"]) for c in rig.gate_calls] == [
            (PORT, [], MAINT, False), (PORT, [], MAINT, True)], "纯收编态 R0 不过闸,闸都在 S4"

    def test_restart_s4_busy_refuses_before_retire(self, rig):
        """AC4(S4 的闸):纯收编态、收编口上残留实例忙 → 拒;/history 未读、无存档文件、不停旧、不 spawn。
        后两条断言不可省——有临停复核在,只删 S4 的首判闸时它们才会红。"""
        rig.pure_adoption()
        rig.home_procs = [{"pid": LAUNCHER, "port": PORT, "args": "…"}]
        rig.queue[PORT] = _busy_queue()
        rig.no_sleep()
        _forbid_start_sync(rig)
        with pytest.raises(em.EngineRetireRefused) as ctx:
            rig.manager.restart()
        assert "本次不停旧" in str(ctx.value)
        assert rig.stop_calls == 1, "R0 这一步本来就什么都不停,照常走"
        assert rig.retire_calls == [] and rig.spawns == [] and rig.start_sync_calls == []
        assert rig.history_reads == [] and _archive_files(rig) == []
        assert [c["recheck"] for c in rig.gate_calls] == [False], "首判就拒,到不了复核"

    def test_restart_queue_fills_up_during_archive_is_not_stopped(self, rig):
        """R0 复核:存档期间变忙 → 收手,不停名下引擎。"""
        rig.manager._proc = _LiveProc(MANAGED_PID)
        rig.queue[PORT] = EMPTY_QUEUE
        rig.history[PORT] = HISTORY
        rig.turn_busy_during_archive(PORT)
        rig.no_sleep()
        with pytest.raises(em.EngineRetireRefused) as ctx:
            rig.manager.restart()
        assert "本次不停旧" in str(ctx.value)
        assert rig.stop_calls == 0 and rig.spawns == []
        assert [c["recheck"] for c in rig.gate_calls] == [False, True]


# ── 入口:配置保存、按需启动、启动 job、job 注册表 ─────────────────────

class TestEntryPoints:
    @pytest.mark.parametrize("shape", ["managed_busy", "pure_adoption_busy_via_s2"])
    def test_update_config_saves_but_reports_not_restarted_when_busy(self, rig, tmp_path, capsys, shape):
        """AC4:运行态配置保存遇闸拒回「已保存、未重启」(配置已落账,不能报保存失败)。"""
        models = tmp_path / "models"
        rig.queue[PORT] = _busy_queue()
        rig.healthy = True
        if shape == "managed_busy":
            rig.manager._proc = _LiveProc(MANAGED_PID)  # 名下进程活着、队列忙
        else:
            # 纯收编态经 S2:枚举空表、账本口应答桥端点、队列忙(R0 不归它管、S4 枚举空表不进)
            rig.pure_adoption()
            rig.ledger_own_lineage()
        rig.no_sleep()
        result = rig.manager.update_config({"modelsDir": str(models)})
        assert result["restarted"] is False, "不抛;如实回未重启"
        assert cm.load_manifest()["modelsDir"] == str(models), "配置已保存"
        # 引擎没被停:停旧桩一次没被调、没 spawn;纯收编态下 R0 那一步本就什么都不停(只清账),照常走
        assert rig.retire_calls == [] and rig.spawns == []
        assert rig.stop_calls == (0 if shape == "managed_busy" else 1)
        assert "配置已保存但未重启引擎" in capsys.readouterr().out

    def test_ensure_engine_ready_surfaces_busy_refusal(self, rig):
        """AC1/AC2 的 ensure_engine_ready 入口(生图/执行工作流按需启动):闸拒上抛,旧引擎不动。"""
        rig.drifted_token_mismatch()
        rig.queue[DRIFT] = _busy_queue()
        with pytest.raises(em.EngineRetireRefused) as ctx:
            rig.manager.ensure_engine_ready()
        assert "本次不停旧" in str(ctx.value)
        assert rig.retire_calls == [] and rig.spawns == [] and _archive_files(rig) == []

    def test_start_job_reports_busy_refusal_as_job_error(self, rig):
        """AC1/AC2 的 POST /comfy/engine/start 入口:job 以 error 收场,报错是大白话原文。"""
        rig.drifted_token_mismatch()
        rig.queue[DRIFT] = _busy_queue()
        job = _await_job(rig.manager.start_job())
        assert job["status"] == "error", job
        assert "本次不停旧" in job["error"] and "内部错误" not in job["error"]
        assert rig.retire_calls == [] and rig.spawns == []

    @pytest.mark.parametrize("exc, expected", [
        (EngineOpError("大白话原文"), "大白话原文"),
        (em.EngineRetireRefused("队列里还有任务在跑或排队,本次不停旧"), "队列里还有任务在跑或排队,本次不停旧"),
        (RuntimeError("boom"), "内部错误: boom"),
    ])
    def test_job_registry_passes_engine_op_error_text_verbatim(self, exc, expected):
        """P2:jobs.start 的兜底——EngineOpError(含子类)原文落 job;其它异常照旧冠「内部错误: 」。"""
        job_id = jobs.create("retire-preserve-probe")
        jobs.start(job_id, _raises(exc))
        assert _await_job(job_id)["error"] == expected


# ── 存档helper 本身 ──────────────────────────────────────────────────

class TestArchiveHelper:
    def test_archive_helper_skips_unrecognized_port_and_unknown_source_falls_back_to_restart_label(
            self, rig, monkeypatch, capsys):
        mp = rig.monkeypatch
        mp.setattr(em, "_get_json", _raises(AssertionError("没识别到端口就不发请求")))
        rig.manager._preserve_history_before_restart(0)  # 按钮来源
        rig.manager._preserve_history_before_restart(0, AUTO)
        out = capsys.readouterr().out
        assert "重启引擎:未识别到端口,执行历史无处可读,照常重启" in out
        assert "自动拉起:未识别到端口,执行历史无处可读,照常停旧重启" in out
        assert _archive_files(rig) == []

        def history_only(url: str, timeout: float = 5.0):
            assert urlparse(url).path == "/history", url
            return HISTORY

        # 未知来源回落按钮标签(文件名、日志前缀、尾巴都是按钮口径)
        monkeypatch.setattr(em, "_get_json", history_only)
        rig.manager._preserve_history_before_restart(PORT, "who-knows")
        files = _archive_files(rig)
        assert len(files) == 1 and re.fullmatch(r"history-before-restart-\d{8}T\d{6}_\d{6}Z\.json", files[0]), files
        out = capsys.readouterr().out
        assert f"重启引擎:停旧前已存执行历史(2 条)→ {rig.home / 'logs' / files[0]}" in out
        assert "照常停旧重启" not in out
        # 永不抛:连引擎日志的路径都定不下来(读盘照样读,日志写不进只在侧车说一声)
        mp.setattr(cm, "engine_log_path", _raises(NotImplementedError("probe: log path unavailable")))
        rig.manager._preserve_history_before_restart(PORT)  # 不抛
        assert "执行历史没存下来" in capsys.readouterr().out

    def test_archive_helper_restart_source_output_is_unchanged(self, rig, capsys):
        """Req 6 / AC5:source="restart"(按钮)的输出逐字节不变——文件名片段、三句日志。"""
        rig.history[PORT] = HISTORY
        rig.manager._preserve_history_before_restart(PORT)
        files = _archive_files(rig)
        assert len(files) == 1 and re.fullmatch(r"history-before-restart-\d{8}T\d{6}_\d{6}Z\.json", files[0])
        out = capsys.readouterr().out
        assert f"重启引擎:停旧前已存执行历史(2 条)→ {rig.home / 'logs' / files[0]}" in out
        rig.history[PORT] = REFUSED
        rig.manager._preserve_history_before_restart(PORT)
        assert "重启引擎:执行历史没存下来(读 /history 失败: URLError: <urlopen error [Errno 111] Connection refused>),照常重启" \
            in capsys.readouterr().out
