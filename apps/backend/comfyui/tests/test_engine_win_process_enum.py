# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available via COMMERCIAL_LICENSE.md.
"""1028 Windows 枚举补码回归(S15 终局链遗留 §三.7,final-chain-1028.md)。

病灶:engine_manager._engine_home_processes 原 POSIX-only(Windows 分支显式
return None)=Windows 侧车结构性无法枚举/收编已 spawn 引擎。本役:Windows
走 PowerShell Win32_Process 清单(一次子进程取全机 pid/exe/argv),判据/
匹配环与 POSIX 同源共用。测试面=纯函数+组装层(os.name=nt 桩):
· _parse_win_process_csv:实弹 CSV 形态锚(1029 探针 E:/IP/漫影工作室,
  pid 20088 活引擎=正斜杠 argv+反斜杠 exe;pid 20240=别家 python 跑同
  main.py=双判据外;null 字段=空段;嵌入引号 CSV 倍增);
· _engine_home_processes Windows 分支:命中/分隔符归一/二道门/三态 None;
· POSIX 分支不变钉:同桩下 os.name 还原后 ps 路径照旧(既有
  test_engine_dynamic_continuation.py 全套为本钉的正源,此处不重复)。
零网络零真实子进程(清单来源=monkeypatch subprocess.run)。
mac 运行器须知:os.name=nt 桩会让 pathlib 3.13+ 在 POSIX 机上按 Windows
风味实例化 Path(UnsupportedOperation,真 Windows 无此事)——凡触达
_home_engine_markers/_exe_path_in_home_venv 的用例先冻结 cm 路径产物
(桩前捕获,见 _freeze_windows_paths)。
"""
from __future__ import annotations

import ctypes
from ctypes import wintypes
import os
import subprocess as _sp
import sys
import time
from types import SimpleNamespace

import pytest

from comfyui import engine_manager as em
from comfyui import manifest as cm
from comfyui import plugin_manager as _pm

# 1029 实弹探针节选(E:/IP/漫影工作室 真机 ConvertTo-Csv 原始形态):
# 表头全引号、null=空段相邻逗号、嵌入引号倍增、\r\n 行尾。
_LIVE_CSV_HEAD = (
    '"ProcessId","ExecutablePath","CommandLine"\r\n'
    '"0",,\r\n'
    '"4",,\r\n'
    '"1916","C:\\Windows\\system32\\svchost.exe",'
    '"C:\\Windows\\system32\\svchost.exe -k DcomLaunch -p"\r\n'
    '"1948","C:\\Windows\\system32\\fontdrvhost.exe","""fontdrvhost.exe"""\r\n')


def _plant_installed_engine(tmp_path, monkeypatch):
    """已装引擎的家(照 dynamic_continuation 口径):markers 随家走。"""
    home = tmp_path / "comfyui"
    monkeypatch.setenv("MYSTUDIO_COMFYUI_HOME", str(home))
    cm._read_cache.clear()
    cm.mutate_manifest(lambda m: m.update({"engine": {"version": "v0.9.2", "port": 17600}}))
    src = cm.engine_source_dir()
    src.mkdir(parents=True, exist_ok=True)
    (src / "main.py").write_text("print('engine')\n", encoding="utf-8")
    return home


def _freeze_windows_paths(monkeypatch) -> tuple[str, str, object]:
    """冻结 cm 路径产物(os.name=nt 桩**前**调用)。

    返回 (venv_py, main_py) 字符串;并把 _home_engine_markers 与二道门
    用到的 cm.venv_dir/cm.venv_python 钉到桩前捕获的 Path 实例(POSIX
    风味对象,方法调用不再按 os.name 现查风味)——Windows 分支全链即可
    在 mac 运行器上如真跑(真 Windows 上 pathlib 原生 WindowsPath,无此桩)。
    """
    venv_py_path = cm.venv_python()
    venv_dir_path = cm.venv_dir()
    main_py = str(cm.engine_source_dir() / "main.py")
    monkeypatch.setattr(em, "_home_engine_markers", lambda: (str(venv_py_path), main_py))
    monkeypatch.setattr(cm, "venv_dir", lambda: venv_dir_path)
    monkeypatch.setattr(cm, "venv_python", lambda: venv_py_path)
    return str(venv_py_path), main_py, venv_dir_path


def _fake_powershell(monkeypatch, csv_text: str):
    """Win32_Process 清单桩:只认 powershell 子进程(跨平台桩纪律),
    返回给定 CSV;ps 调用=测试写错,当场炸。"""
    def fake_run(argv, **kwargs):
        assert argv[0] == "powershell", "Windows 枚举走 PowerShell,不得跑 ps"
        assert "-Command" in argv and "Win32_Process" in " ".join(argv)

        class _R:
            stdout = csv_text
            returncode = 0

        return _R()

    monkeypatch.setattr(em.subprocess, "run", fake_run)


# ── 纯函数:Win32_Process CSV 解析(实弹形态锚) ─────────────────────

class TestParseWinProcessCsv:
    def test_live_shape_null_fields_and_doubled_quotes(self):
        records = em._parse_win_process_csv(_LIVE_CSV_HEAD)
        assert records == [
            {"pid": 4, "exe": "", "args": ""},  # pid 0 按纪律跳过(镜像 _parse_ps_pid_args)
            {"pid": 1916, "exe": "C:\\Windows\\system32\\svchost.exe",
             "args": "C:\\Windows\\system32\\svchost.exe -k DcomLaunch -p"},
            {"pid": 1948, "exe": "C:\\Windows\\system32\\fontdrvhost.exe",
             "args": '"fontdrvhost.exe"'},  # CSV 倍增引号还原为原文一对
        ]

    def test_nonpositive_pid_skipped(self):
        """pid≤0(System Idle 等)不入选手清单——与 POSIX 解析纪律同源。"""
        stdout = '"ProcessId","ExecutablePath","CommandLine"\r\n"0",,\r\n"-5",,\r\n"9","e","a"\r\n'
        assert em._parse_win_process_csv(stdout) == [{"pid": 9, "exe": "e", "args": "a"}]

    def test_garbage_rows_skipped(self):
        stdout = ('"ProcessId","ExecutablePath","CommandLine"\r\n'
                  '"abc","x","y"\r\n'   # 非数字 pid
                  '"-5","x","y"\r\n'    # 负 pid
                  '"",,\r\n'             # 空 pid
                  '"12","only-two-cols"\r\n'  # 短行
                  '\r\n'                 # 空行
                  '"70001","e","a b c"\r\n')
        assert em._parse_win_process_csv(stdout) == [{"pid": 70001, "exe": "e", "args": "a b c"}]

    def test_missing_or_foreign_header_returns_none(self):
        assert em._parse_win_process_csv("") is None
        assert em._parse_win_process_csv("not,a,csv\r\n1,2,3\r\n") is None
        # 列名不全(缺 ExecutablePath)=清单不可信
        assert em._parse_win_process_csv('"ProcessId","CommandLine"\r\n"1","x"\r\n') is None

    def test_column_order_agnostic(self):
        stdout = ('"CommandLine","ProcessId","ExecutablePath"\r\n'
                  '"run --port 1","42","C:\\py.exe"\r\n')
        assert em._parse_win_process_csv(stdout) == [
            {"pid": 42, "exe": "C:\\py.exe", "args": "run --port 1"}]

    def test_header_only_means_empty_list(self):
        """表头在=清单拿到(空表=确证无),与 None(不可用)三态两分。"""
        assert em._parse_win_process_csv('"ProcessId","ExecutablePath","CommandLine"\r\n') == []


# ── 组装层:Windows 分支(_engine_home_processes 经 os.name=nt 桩) ──

class TestEngineHomeProcessesWindows:
    def test_live_absolute_form_hit_and_foreign_python_excluded(self, tmp_path, monkeypatch):
        """实弹样本:自家 venv python 跑 main.py 命中(含口提取);别家
        python(D:\\Python312)跑同 main.py=双判据外,排除。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        venv_py, main_py, _ = _freeze_windows_paths(monkeypatch)
        engine_argv = f"{venv_py} {main_py} --listen 127.0.0.1 --port 17000"
        csv_text = (_LIVE_CSV_HEAD
                    + f'"20088","{venv_py}","{engine_argv}"\r\n'
                    + f'"20240","D:\\Python312\\python.exe",'
                    f'"D:\\Python312\\python.exe {main_py} --port 17000"\r\n')
        _fake_powershell(monkeypatch, csv_text)
        monkeypatch.setattr(os, "name", "nt")
        assert em._engine_home_processes() == [
            {"pid": 20088, "port": 17000, "args": engine_argv}]

    def test_backslash_argv_normalized_to_hit(self, tmp_path, monkeypatch):
        """分隔符归一是绝对形态生死线:cm.venv_python() 反斜杠形态 vs argv
        反斜杠形态,两侧归一后必须命中(实弹:argv 亦可为正斜杠,同码覆盖)。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        venv_py, main_py, _ = _freeze_windows_paths(monkeypatch)
        argv_bs = f"{venv_py} {main_py} --port 17600".replace("/", "\\")
        exe_bs = venv_py.replace("/", "\\")
        csv_text = ('"ProcessId","ExecutablePath","CommandLine"\r\n'
                    f'"31100","{exe_bs}","{argv_bs}"\r\n')
        _fake_powershell(monkeypatch, csv_text)
        monkeypatch.setattr(os, "name", "nt")
        found = em._engine_home_processes()
        assert found == [{"pid": 31100, "port": 17600, "args": argv_bs}], \
            "命中记录 args=平台原文(反斜杠形态回填,与 POSIX 结果语义对齐)"

    def test_quoted_argv_token_survives_substring_match(self, tmp_path, monkeypatch):
        """带空格路径的 argv token 被 Windows 引号包裹:引号只包 token 外缘,
        子串判据(路径本体)不受影响;CSV 层嵌入引号按规范倍增(实弹形态)。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        venv_py, main_py, _ = _freeze_windows_paths(monkeypatch)
        argv_quoted = f'"{venv_py}" "{main_py}" --port 17601'
        csv_field = '"' + argv_quoted.replace('"', '""') + '"'
        csv_text = ('"ProcessId","ExecutablePath","CommandLine"\r\n'
                    f'"31101","{venv_py}",{csv_field}\r\n')
        _fake_powershell(monkeypatch, csv_text)
        monkeypatch.setattr(os, "name", "nt")
        assert em._engine_home_processes() == [
            {"pid": 31101, "port": 17601, "args": argv_quoted}]

    def test_relative_form_requires_exe_gate(self, tmp_path, monkeypatch):
        """相对形态(keeper/装机配方):命中候选须过 G7 二道门——同清单
        ExecutablePath 在本家 venv 才算自家;别家同布局 exe=排除。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        venv_py, main_py, venv_root = _freeze_windows_paths(monkeypatch)
        rel_argv = "./venv/bin/python ./ComfyUI/main.py --port 17602"
        home_exe = venv_root / "bin" / "python"
        home_exe.parent.mkdir(parents=True, exist_ok=True)
        home_exe.write_text("", encoding="utf-8")
        csv_text = (
            '"ProcessId","ExecutablePath","CommandLine"\r\n'
            f'"31102","{home_exe}","{rel_argv}"\r\n'
            f'"31103","/opt/other/venv/bin/python","{rel_argv}"\r\n')
        _fake_powershell(monkeypatch, csv_text)
        monkeypatch.setattr(os, "name", "nt")
        found = em._engine_home_processes()
        assert [info["pid"] for info in found] == [31102]
        assert found[0]["port"] == 17602 and found[0]["args"] == rel_argv
        # 复核:相对形态命中证明归一与尾段匹配(_argv_matches_home_relative)
        # 在 Windows 分支同码生效;markers 为 mac 运行器尾段(venv/bin/python),
        # 真 Windows 尾段(venv/Scripts/python.exe)由 1029 实弹探针坐实同构。

    def test_empty_listing_means_confirmed_empty_list(self, tmp_path, monkeypatch):
        """清单正常拿到但无命中=确证空表(不是 None)——三态两分钉死。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        _freeze_windows_paths(monkeypatch)
        _fake_powershell(monkeypatch, _LIVE_CSV_HEAD)
        monkeypatch.setattr(os, "name", "nt")
        assert em._engine_home_processes() == []

    def test_powershell_failure_returns_unavailable_none(self, tmp_path, monkeypatch):
        _plant_installed_engine(tmp_path, monkeypatch)
        monkeypatch.setattr(os, "name", "nt")

        def fake_run(argv, **kwargs):
            raise OSError("no powershell")

        monkeypatch.setattr(em.subprocess, "run", fake_run)
        assert em._engine_home_processes() is None

    def test_powershell_timeout_returns_unavailable_none(self, tmp_path, monkeypatch):
        _plant_installed_engine(tmp_path, monkeypatch)
        monkeypatch.setattr(os, "name", "nt")

        def fake_run(argv, **kwargs):
            raise _sp.TimeoutExpired(cmd="powershell", timeout=15.0)

        monkeypatch.setattr(em.subprocess, "run", fake_run)
        assert em._engine_home_processes() is None

    def test_powershell_nonzero_exit_returns_unavailable_none(self, tmp_path, monkeypatch):
        _plant_installed_engine(tmp_path, monkeypatch)
        monkeypatch.setattr(os, "name", "nt")

        def fake_run(argv, **kwargs):
            class _R:
                stdout = ""
                returncode = 1

            return _R()

        monkeypatch.setattr(em.subprocess, "run", fake_run)
        assert em._engine_home_processes() is None

    def test_unparseable_stdout_returns_unavailable_none(self, tmp_path, monkeypatch):
        """rc=0 但输出不是 Win32_Process CSV(表头缺列)=清单不可信,
        按不可用处理——绝不降级空表(空表=确证无实例的假确证)。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        _fake_powershell(monkeypatch, "OK\r\n")
        monkeypatch.setattr(os, "name", "nt")
        assert em._engine_home_processes() is None


    def test_stop_recheck_normalizes_windows_separators(self, tmp_path, monkeypatch):
        _plant_installed_engine(tmp_path, monkeypatch)
        venv_py, main_py, _ = _freeze_windows_paths(monkeypatch)
        command = f"{venv_py} {main_py} --port 17600".replace("/", "\\")
        monkeypatch.setattr(em, "_home_engine_markers", lambda: (
            venv_py.replace("\\", "/"), main_py.replace("\\", "/")))
        monkeypatch.setattr(em, "_pid_command", lambda pid: command)

        assert em._pid_is_home_engine(410) is True

    @pytest.mark.skipif(os.name == "nt", reason="symlink 需要开发者模式;本用例在 mac 运行器上跑")
    def test_stop_recheck_accepts_realpath_spelling_variants(self, tmp_path, monkeypatch):
        """应用侧经联接拼出的家路径 vs 引擎 argv 的实体路径:realpath 归一后仍判自家(1217)。

        1217 实弹根因:Windows userData 是通往实体家的联接,应用侧拿 C:\\…\\漫影工作室
        拼判据、引擎 argv 却是 E:\\IP\\漫影工作室 的实体拼写;旧实现纯字符串比,
        拼写不同即判非自家(应用侧认领静默失效,手工进程判真)。
        """
        home = _plant_installed_engine(tmp_path, monkeypatch)
        # 引擎 argv 用实体拼写(与 Windows 实弹同形:E:/IP/… 是实体,C:\…\Roaming\… 是联接)
        real_venv = os.path.realpath(str(cm.venv_python()))
        real_main = os.path.realpath(str(cm.engine_source_dir() / "main.py"))
        alias = tmp_path / "alias-home"
        alias.symlink_to(os.path.realpath(home), target_is_directory=True)
        alias_venv = str(alias / os.path.relpath(real_venv, os.path.realpath(home)))
        alias_main = str(alias / os.path.relpath(real_main, os.path.realpath(home)))
        monkeypatch.setattr(em, "_home_engine_markers", lambda: (alias_venv, alias_main))
        monkeypatch.setattr(em, "_pid_command", lambda pid: f"{real_venv} {real_main} --port 17600")

        assert em._pid_is_home_engine(410) is True

    def test_stop_recheck_windows_case_insensitive_spelling(self, tmp_path, monkeypatch):
        """Windows 路径不分大小写:判据与命令行只差大小写时仍判自家(1217 验收标准 2)。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        venv_py, main_py, _ = _freeze_windows_paths(monkeypatch)
        monkeypatch.setattr(em, "_home_engine_markers", lambda: (venv_py.upper(), main_py.upper()))
        monkeypatch.setattr(em, "_pid_command", lambda pid: f"{venv_py} {main_py} --port 17600")
        monkeypatch.setattr(os, "name", "nt")

        assert em._pid_is_home_engine(410) is True


# ── POSIX 分支不变钉(同文件同桩,跨分支对照) ────────────────────────

class TestPosixBranchUnchanged:
    def test_posix_branch_still_runs_ps(self, tmp_path, monkeypatch):
        """os.name 还原后(mac 运行器)照旧走 ps 路径——POSIX 行为零变。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        venv_py = str(cm.venv_python())
        main_py = str(cm.engine_source_dir() / "main.py")
        argv = f"{venv_py} {main_py} --port 17603"

        def fake_run(argv_, **kwargs):
            assert argv_[0] == "ps", "POSIX 分支照旧跑 ps"

            class _R:
                stdout = f"  PID ARGS\n29436 {argv}\n"
                returncode = 0

            return _R()

        monkeypatch.setattr(em.subprocess, "run", fake_run)
        assert em._engine_home_processes() == [
            {"pid": 29436, "port": 17603, "args": argv}]


# ── Windows 生命周期:无副作用探活 + 独立控制台 + 句柄看门狗 ──────

class _FakeKernel32:
    def __init__(self, wait_results=(258,), *, open_error: int = 0, console_members=(410, os.getpid()),
                 attach_result: int = 1, on_ignore=None, on_attach=None, on_open=None,
                 created_by_pid=None, process_rows=None):
        self.wait_results = list(wait_results)
        self.created_by_pid = ({410: 111, 420: 222} if created_by_pid is None
                               else dict(created_by_pid))
        self.on_attach = on_attach
        self.on_open = on_open
        self.open_error = open_error
        self.last_error = open_error
        self.process_next_error = 18
        self.opened: list[tuple[int, int]] = []
        self.closed: list[int] = []
        self.terminated: list[tuple[int, int]] = []
        self.attached: list[int] = []
        self.freed = 0
        self.ignored: list[bool] = []
        self.generated: list[tuple[int, int]] = []
        self.console_members = list(console_members)
        self.attach_result = attach_result
        self.on_ignore = on_ignore
        self.console_calls: list[str] = []

        def open_process(access, inherit, pid):
            self.opened.append((access, pid))
            if self.on_open is not None:
                self.on_open(access, inherit, pid)
            return None if self.open_error else 1000 + pid

        def wait_for_single_object(handle, timeout):
            return self.wait_results.pop(0) if self.wait_results else 258

        rows = list(process_rows or ((410, 420),))
        row_index = 0

        def create_toolhelp_snapshot(flags, pid):
            nonlocal row_index
            row_index = 0
            return 2000

        def process32_first(handle, entry):
            entry._obj.th32ProcessID = rows[0][0]
            entry._obj.th32ParentProcessID = rows[0][1]
            return 1

        def process32_next(handle, entry):
            nonlocal row_index
            row_index += 1
            self.last_error = self.process_next_error
            if row_index >= len(rows):
                return 0
            entry._obj.th32ProcessID = rows[row_index][0]
            entry._obj.th32ParentProcessID = rows[row_index][1]
            return 1

        def get_console_process_list(buffer, count):
            for index, pid in enumerate(self.console_members[:count]):
                buffer[index] = pid
            return len(self.console_members[:count])

        def close_handle(handle):
            self.closed.append(handle)
            return 1

        def terminate_process(handle, exit_code):
            self.terminated.append((handle, exit_code))
            return 1

        def attach_console(pid):
            self.console_calls.append("attach")
            self.attached.append(pid)
            if self.on_attach is not None:
                self.on_attach()
            return self.attach_result

        def free_console():
            self.console_calls.append("free")
            self.freed += 1
            return 1

        def set_console_ctrl_handler(handler, ignore):
            self.console_calls.append("ignore" if ignore else "restore")
            self.ignored.append(bool(ignore))
            if ignore and self.on_ignore is not None:
                self.on_ignore()
            return 1

        def generate_console_ctrl_event(event, group):
            self.console_calls.append("generate")
            self.generated.append((event, group))
            return 1

        def get_process_times(handle, creation, *_args):
            created = self.created_by_pid.get(handle - 1000)
            if created is None:
                return 0
            creation._obj.dwLowDateTime = created & 0xFFFFFFFF
            creation._obj.dwHighDateTime = created >> 32
            return 1

        self.OpenProcess = open_process
        self.WaitForSingleObject = wait_for_single_object
        self.GetProcessTimes = get_process_times
        self.CloseHandle = close_handle
        self.CreateToolhelp32Snapshot = create_toolhelp_snapshot
        self.Process32FirstW = process32_first
        self.Process32NextW = process32_next
        self.GetConsoleProcessList = get_console_process_list
        self.TerminateProcess = terminate_process
        self.AttachConsole = attach_console
        self.FreeConsole = free_console
        self.SetConsoleCtrlHandler = set_console_ctrl_handler
        self.GenerateConsoleCtrlEvent = generate_console_ctrl_event


def _install_windows_kernel(monkeypatch, kernel: _FakeKernel32, *, open_error: int = 0) -> None:
    monkeypatch.setattr(os, "name", "nt")
    monkeypatch.setattr(ctypes, "WinDLL", lambda *args, **kwargs: kernel, raising=False)
    monkeypatch.setattr(ctypes, "get_last_error", lambda: kernel.last_error, raising=False)


def test_windows_toolhelp_entry_uses_pointer_and_wide_character_fields():
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)
    entry_type = namespace["_process_entry32_type"]()
    fields = dict(entry_type._fields_)
    assert fields["th32DefaultHeapID"] is ctypes.c_size_t
    assert fields["szExeFile"]._type_ is ctypes.c_wchar
    assert fields["szExeFile"]._length_ == 260
    dword_size = ctypes.sizeof(wintypes.DWORD)
    pointer_size = ctypes.sizeof(ctypes.c_size_t)
    heap_offset = ((3 * dword_size + pointer_size - 1) // pointer_size) * pointer_size
    expected_offset = heap_offset + pointer_size + 5 * dword_size
    assert entry_type.szExeFile.offset == expected_offset


def test_windows_process_enumeration_error_fails_closed(monkeypatch):
    kernel = _FakeKernel32()
    kernel.process_next_error = 5
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    with pytest.raises(OSError, match="Process32NextW"):
        namespace["_descendants"](410)
    assert kernel.closed == [2000]


def test_windows_pid_alive_uses_process_handle_without_kill(monkeypatch):
    kernel = _FakeKernel32()
    _install_windows_kernel(monkeypatch, kernel)
    monkeypatch.setattr(em.os, "kill", lambda *_: pytest.fail("Windows 探活不得调用 os.kill"))

    assert em._pid_alive(321) is True
    assert kernel.opened == [(0x00100000, 321)]
    assert kernel.closed == [1321]


def test_windows_pid_alive_reports_signaled_process_dead_and_closes_handle(monkeypatch):
    kernel = _FakeKernel32(wait_results=(0,))
    _install_windows_kernel(monkeypatch, kernel)

    assert em._pid_alive(322) is False
    assert kernel.closed == [1322]


def test_windows_pid_alive_access_denied_is_conservatively_alive(monkeypatch):
    kernel = _FakeKernel32(open_error=5)
    _install_windows_kernel(monkeypatch, kernel, open_error=5)

    assert em._pid_alive(323) is True
    assert kernel.closed == []


def test_windows_pid_alive_invalid_parameter_is_dead(monkeypatch):
    kernel = _FakeKernel32(open_error=87)
    _install_windows_kernel(monkeypatch, kernel, open_error=87)

    assert em._pid_alive(324) is False


class _StopWatchdogLoop(Exception):
    pass


def _run_one_windows_watchdog_tick(monkeypatch, kernel: _FakeKernel32, *, expect_exit: bool = False,
                                   engine_created: str = "111", parent_created: str = "222",
                                   ticks: int = 1) -> None:
    sleeps = 0

    def sleep(_seconds):
        nonlocal sleeps
        sleeps += 1
        if sleeps > ticks:
            raise _StopWatchdogLoop

    _install_windows_kernel(monkeypatch, kernel)
    monkeypatch.setattr(time, "sleep", sleep)
    monkeypatch.setattr(sys, "argv", ["watchdog", "410", "420", "", engine_created, parent_created])
    monkeypatch.setattr(os, "kill", lambda *_: pytest.fail("Windows watchdog 不得调用 os.kill"))
    monkeypatch.setattr(os, "killpg", lambda *_: pytest.fail("Windows watchdog 不得调用 killpg"), raising=False)

    code = compile(em._ENGINE_WATCHDOG_CODE, "<engine-watchdog>", "exec")
    if expect_exit:
        with pytest.raises(SystemExit) as exited:
            exec(code, {})
        assert exited.value.code == 0
    else:
        with pytest.raises(_StopWatchdogLoop):
            exec(code, {})


def test_windows_watchdog_holds_bound_handles_and_closes_them(monkeypatch):
    kernel = _FakeKernel32(wait_results=(258, 258, 258, 258))
    _run_one_windows_watchdog_tick(monkeypatch, kernel)

    assert kernel.opened[:2] == [(0x00101000, 420), (0x00101000, 410)]
    assert kernel.opened.count((0x00101000, 410)) == 3
    assert kernel.closed.count(1410) == 3
    assert kernel.closed.count(1420) == 1
    assert kernel.closed.count(2000) == 2
    assert kernel.terminated == []


def test_windows_watchdog_requests_graceful_shutdown_after_parent_death(monkeypatch):
    kernel = _FakeKernel32(wait_results=(258, 0, 258, 258, 0, 0, 0))
    _run_one_windows_watchdog_tick(monkeypatch, kernel, expect_exit=True)
    assert kernel.attached == [410]
    assert kernel.ignored == [True, False]
    assert kernel.generated == [(0, 0)]
    assert kernel.terminated == []
    assert kernel.closed.count(2000) == 4
    assert kernel.closed.count(1420) == 1
    assert kernel.closed.count(1410) == 7


def test_windows_watchdog_retries_captured_descendant_when_root_exits_first(monkeypatch):
    kernel = _FakeKernel32(
        wait_results=(258, 258, 258, 0, 258, 258, 258, 0),
        created_by_pid={410: 111, 411: 444, 420: 222},
        process_rows=((410, 420), (411, 410)),
        console_members=(411, os.getpid()),
    )
    _run_one_windows_watchdog_tick(monkeypatch, kernel, expect_exit=True, ticks=2)

    assert kernel.attached == [411]
    assert kernel.generated == [(0, 0)]
    assert kernel.terminated == []


def test_windows_watchdog_retry_persists_descendants_captured_during_retry(monkeypatch):
    _install_windows_kernel(monkeypatch, _FakeKernel32())
    monkeypatch.setattr(sys, "argv", ["watchdog", "410", "420", "", "111", "222"])
    namespace = {}
    code = em._ENGINE_WATCHDOG_CODE.split("    parent_handle = ", 1)[0]
    exec(compile(code, "<engine-watchdog>", "exec"), namespace)
    live = {410: 111}
    calls = []

    def send(pid, _wait, *, pid_created, descendant_identities, state):
        calls.append(pid)
        if pid == 410:
            descendant_identities.append((411, 444))
            live[411] = 444
            live.pop(410)
        elif pid == 411:
            live.pop(411)
        state["tree_bound"] = True
        return True

    monotonic = iter((0, 0, 1, 1))
    monkeypatch.setitem(namespace, "_send_ctrl_c", send)
    monkeypatch.setitem(namespace, "_alive", lambda pid, created: live.get(pid) == created)
    monkeypatch.setitem(namespace, "time", SimpleNamespace(monotonic=lambda: next(monotonic), sleep=lambda _: None))

    assert namespace["_retry_pending"]([(410, 111)]) == (True, [], False)
    assert calls == [410, 411]


def test_windows_ctrl_c_refuses_console_with_unrelated_member(monkeypatch):
    kernel = _FakeKernel32(console_members=(410, os.getpid(), 999))
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    assert namespace["_send_ctrl_c"](410, 0, pid_created=111) is False
    assert kernel.attached == [410]
    assert kernel.ignored == []
    assert kernel.generated == []
    assert kernel.freed == 2


def test_windows_pid_identity_rejects_reused_pid(monkeypatch):
    _install_windows_kernel(monkeypatch, _FakeKernel32())
    monkeypatch.setattr(em, "_windows_process_created", lambda pid: 222 if pid == 410 else None)
    monkeypatch.setattr(em, "_pid_command", lambda pid: "python image_gen.main")

    assert em._pid_alive(410, 111) is False
    assert em._pid_is_manager_process(410, 111) is False
    assert em._pid_is_manager_process(410, 222) is True


def test_windows_unknown_creation_time_fails_closed(monkeypatch):
    _install_windows_kernel(monkeypatch, _FakeKernel32())
    monkeypatch.setattr(em, "_windows_process_created", lambda pid: None)
    monkeypatch.setattr(em, "_pid_command", lambda pid: pytest.fail("未知身份不得继续核对命令行"))

    assert em._pid_alive(410, 111) is False
    assert em._pid_is_manager_process(410, 111) is False


def test_windows_ctrl_c_detaches_helper_console_before_attach(monkeypatch):
    kernel = _FakeKernel32(wait_results=(258, 258, 0))
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    assert namespace["_send_ctrl_c"](410, 0, pid_created=111) is True
    assert kernel.console_calls[:2] == ["free", "attach"]
    assert kernel.opened[0] == (0x00101000, 410)
    assert kernel.opened.count((0x00101000, 410)) == 5
    assert kernel.terminated == []


def test_windows_ctrl_c_detaches_engine_console_before_waiting(monkeypatch):
    # 实弹(1128 ctrl-detach 实验):目标为控制台根进程,其退出即关闭控制台,
    # 仍挂着的进程会收到 CTRL_CLOSE_EVENT 被杀(ignore Ctrl-C 不覆盖 close)。
    # 广播后必须立即脱离目标控制台,再等句柄退出。
    kernel = _FakeKernel32(wait_results=(258, 258, 0))
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    assert namespace["_send_ctrl_c"](410, 0, pid_created=111) is True
    assert kernel.console_calls == ["free", "attach", "ignore", "generate", "free", "restore"]
    assert kernel.freed == 2
    assert kernel.generated == [(0, 0)]


def test_windows_ctrl_c_with_caller_handle_reads_identity_before_broadcast(monkeypatch):
    # 评审补钉(1217):只传句柄不传创建时间时,身份是绑定阶段从句柄读出来的;广播前的复核
    # 必须用同一值,否则恒判失配、一次都不广播
    kernel = _FakeKernel32(wait_results=(258, 258, 0))
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)  # noqa: S102

    assert namespace["_send_ctrl_c"](410, 0, process_handle=1410) is True
    assert kernel.generated == [(0, 0)]
    # 根句柄是调用方的:不自己开(自己开句柄时对根进程号打开 5 次,这里少一次),也不关
    # (另 4 次是后代清单核对根身份的两次探针与控制台成员核对的两次,各开各关)
    assert kernel.opened.count((0x00101000, 410)) == 4
    assert kernel.closed.count(1410) == 4


def test_windows_ctrl_c_waits_for_bound_descendants(monkeypatch):
    kernel = _FakeKernel32(
        wait_results=(258, 258, 258, 0, 0),
        created_by_pid={410: 111, 411: 444},
        process_rows=((410, 420), (411, 410)),
    )
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    identities = []
    state = {}
    assert namespace["_send_ctrl_c"](
        410, 0, pid_created=111, descendant_identities=identities, state=state,
    ) is True
    assert identities == [(411, 444)]
    assert state["tree_bound"] is True and state["broadcast"] is True
    assert (0x00101000, 411) in kernel.opened
    assert 1411 in kernel.closed
    assert kernel.terminated == []


def test_windows_ctrl_c_reports_failure_when_descendant_survives_root(monkeypatch):
    kernel = _FakeKernel32(
        wait_results=(258, 258, 258, 0, 258),
        created_by_pid={410: 111, 411: 444},
        process_rows=((410, 420), (411, 410)),
    )
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    assert namespace["_send_ctrl_c"](410, 0, pid_created=111) is False
    assert kernel.generated == [(0, 0)]
    assert 1411 in kernel.closed


def test_windows_ctrl_c_refuses_unbound_descendant_before_broadcast(monkeypatch):
    kernel = _FakeKernel32(
        created_by_pid={410: 111},
        process_rows=((410, 420), (411, 410)),
    )
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    assert namespace["_send_ctrl_c"](410, 0, pid_created=111) is False
    assert kernel.generated == []
    assert 1411 in kernel.closed


def test_windows_ctrl_c_rejects_descendant_pid_reuse_between_identity_probes(monkeypatch):
    descendant_opens = 0

    def reuse_descendant(_access, _inherit, pid):
        nonlocal descendant_opens
        if pid == 411:
            descendant_opens += 1
            if descendant_opens == 2:
                kernel.created_by_pid[411] = 555

    kernel = _FakeKernel32(
        created_by_pid={410: 111, 411: 444},
        process_rows=((410, 420), (411, 410)),
        on_open=reuse_descendant,
    )
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    assert namespace["_send_ctrl_c"](410, 0, pid_created=111) is False
    assert descendant_opens == 2
    assert kernel.generated == []
    assert kernel.attached == []


def test_windows_ctrl_c_attach_failure_never_broadcasts(monkeypatch):
    kernel = _FakeKernel32(attach_result=0)
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    assert namespace["_send_ctrl_c"](410, 0, pid_created=111) is False
    assert kernel.console_calls == ["free", "attach"]
    assert kernel.generated == []


def test_windows_ctrl_c_rechecks_console_members_immediately_before_broadcast(monkeypatch):
    kernel = _FakeKernel32(on_ignore=lambda: kernel.console_members.append(999))
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    assert namespace["_send_ctrl_c"](410, 0, pid_created=111) is False
    assert kernel.generated == []
    assert kernel.ignored == [True, False]
    assert kernel.freed == 2


def test_windows_ctrl_c_rejects_console_member_pid_reuse_after_attach(monkeypatch):
    kernel = _FakeKernel32(
        created_by_pid={410: 111, 411: 444},
        process_rows=((410, 420), (411, 410)),
        console_members=(410, 411, os.getpid()),
        on_attach=lambda: kernel.created_by_pid.__setitem__(411, 555),
    )
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    assert namespace["_send_ctrl_c"](410, 0, pid_created=111) is False
    assert kernel.attached == [410]
    assert kernel.generated == []
    assert kernel.ignored == []


def test_windows_ctrl_c_rejects_pid_reuse_after_attach(monkeypatch):
    kernel = _FakeKernel32(
        wait_results=(258, 258),
        on_attach=lambda: kernel.created_by_pid.__setitem__(410, 333),
    )
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    assert namespace["_send_ctrl_c"](410, 0, pid_created=111) is False
    assert kernel.attached == [410]
    assert kernel.generated == []
    assert kernel.ignored == []


def test_windows_watchdog_rejects_bound_handle_identity_mismatch(monkeypatch):
    kernel = _FakeKernel32(created_by_pid={410: 333, 420: 222})
    _run_one_windows_watchdog_tick(monkeypatch, kernel, expect_exit=True)

    assert kernel.generated == []
    assert kernel.terminated == []
    assert kernel.closed == [1420, 1410]


def test_windows_watchdog_requires_expected_creation_time(monkeypatch):
    kernel = _FakeKernel32()
    _run_one_windows_watchdog_tick(monkeypatch, kernel, expect_exit=True, engine_created="")

    assert kernel.generated == []
    assert kernel.closed == [1420, 1410]


def test_windows_watchdog_requires_parent_creation_time(monkeypatch):
    kernel = _FakeKernel32()
    _run_one_windows_watchdog_tick(monkeypatch, kernel, expect_exit=True, parent_created="")

    assert kernel.generated == []
    assert kernel.closed == [1420, 1410]


def test_windows_ctrl_c_unknown_identity_fails_closed(monkeypatch):
    kernel = _FakeKernel32(created_by_pid={})
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    assert namespace["_send_ctrl_c"](410, 0, pid_created=111) is False
    assert kernel.attached == []
    assert kernel.generated == []


def test_windows_ctrl_c_wait_failure_never_broadcasts(monkeypatch):
    kernel = _FakeKernel32(wait_results=(0xFFFFFFFF,))
    _install_windows_kernel(monkeypatch, kernel)
    namespace = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)

    assert namespace["_send_ctrl_c"](410, 0, pid_created=111) is False
    assert kernel.attached == []
    assert kernel.generated == []


def test_windows_multi_pid_stop_broadcasts_before_one_shared_wait(monkeypatch):
    events = []
    alive = {410, 411}
    monkeypatch.setattr(os, "name", "nt")
    monkeypatch.setattr(em, "_pid_alive", lambda pid, created=None: pid in alive)
    monkeypatch.setattr(em, "_windows_process_created", lambda pid: 100 + pid)

    def send(pid, *, wait_s, pid_created, descendant_identities=None, state=None):
        events.append(("send", pid, wait_s))
        return True

    def sleep(_seconds):
        events.append(("wait",))
        alive.clear()

    monkeypatch.setattr(em, "_windows_send_ctrl_c", send)
    monkeypatch.setattr(em.time, "sleep", sleep)

    assert em._terminate_pids([410, 411]) is True
    assert events == [("send", 410, None), ("send", 411, None), ("wait",)]


def test_windows_terminate_pids_waits_for_captured_descendant(monkeypatch):
    alive = {410, 411}
    checked = []
    monkeypatch.setattr(os, "name", "nt")
    monkeypatch.setattr(em, "_windows_process_created", lambda pid: 100 + pid)

    def alive_with_identity(pid, created=None):
        checked.append((pid, created))
        return pid in alive

    def send(pid, *, wait_s, pid_created, descendant_identities=None, state=None):
        assert wait_s is None
        alive.remove(pid)
        if pid == 410:
            descendant_identities.append((411, 511))
        return True

    def sleep(_seconds):
        assert (411, 511) in checked
        alive.clear()

    monkeypatch.setattr(em, "_pid_alive", alive_with_identity)
    monkeypatch.setattr(em, "_windows_send_ctrl_c", send)
    monkeypatch.setattr(em.time, "sleep", sleep)

    assert em._terminate_pids([410]) is True
    assert (411, 511) in checked


def test_windows_terminate_pids_empty_identity_is_unresolved(monkeypatch):
    monkeypatch.setattr(os, "name", "nt")
    monkeypatch.setattr(em, "_pid_alive", lambda pid, created=None: False)
    state: dict = {}

    assert em._terminate_pids([410], state=state) is False
    assert state["unresolved"] is True
    assert state["pending"] == []


def test_windows_spawn_watchdog_passes_engine_creation_identity(monkeypatch, tmp_path):
    calls = []

    class Proc:
        pid = 410
        _mystudio_pid_created = 111

    monkeypatch.setattr(em.os, "name", "nt")
    monkeypatch.setattr(em, "_windows_process_created", lambda pid: 222 if pid == os.getpid() else None)
    monkeypatch.setattr(em.subprocess, "Popen", lambda argv, **kwargs: calls.append((argv, kwargs)))

    em._spawn_engine_watchdog(Proc(), tmp_path / "engine.log")

    argv, kwargs = calls[0]
    assert argv[6] == "111"
    assert argv[7] == "222"
    assert kwargs["creationflags"] == 0x08000000


def test_windows_orphan_retirement_rejects_identity_change_during_command_check(monkeypatch):
    manager = em.EngineManager()
    state = {"created": 111}
    calls = []
    monkeypatch.setattr(em.os, "name", "nt")
    monkeypatch.setattr(em, "_port_listener_pids", lambda port: [])

    def created(pid):
        calls.append(("created", pid, state["created"]))
        return state["created"]

    def is_home(pid):
        calls.append(("command", pid, state["created"]))
        state["created"] = 222
        return True

    monkeypatch.setattr(em, "_windows_process_created", created)
    monkeypatch.setattr(em, "_pid_is_home_engine", is_home)
    monkeypatch.setattr(em, "_terminate_pids", lambda *args, **kwargs: pytest.fail("身份变化不得停旧"))

    assert manager._retire_orphan_engine(0, extra_pids=[410]) is False
    assert calls == [("created", 410, 111), ("command", 410, 111), ("created", 410, 222)]


def test_windows_orphan_retirement_unknown_alive_identity_fails_closed(monkeypatch):
    manager = em.EngineManager()
    monkeypatch.setattr(em.os, "name", "nt")
    monkeypatch.setattr(em, "_port_listener_pids", lambda port: [])
    monkeypatch.setattr(em, "_windows_process_created", lambda pid: None)
    monkeypatch.setattr(em, "_pid_alive", lambda pid, created=None: True)
    monkeypatch.setattr(em, "_pid_is_home_engine", lambda pid: pytest.fail("未知身份不得查命令行后放行"))
    monkeypatch.setattr(em, "_terminate_pids", lambda *args, **kwargs: pytest.fail("未知身份不得停旧"))

    assert manager._retire_orphan_engine(0, extra_pids=[410]) is False


def test_windows_adoption_revalidates_identity_after_http_checks(monkeypatch):
    manager = em.EngineManager()
    events = []
    created_values = iter([111, 222])
    monkeypatch.setattr(em.os, "name", "nt")
    monkeypatch.setattr(cm, "engine_installed", lambda: True)
    monkeypatch.setattr(cm, "recorded_port", lambda: 17600)
    monkeypatch.setattr(em, "engine_lock_holder", lambda: None)
    monkeypatch.setattr(em, "acquire_engine_lock", lambda note="": True)
    monkeypatch.setattr(em, "_engine_home_processes", lambda: [{"pid": 410, "port": 17005, "args": "engine"}])

    def created(pid):
        events.append(("created", pid))
        return next(created_values)

    def http_check(port):
        events.append(("http", port))
        return True

    monkeypatch.setattr(em, "_windows_process_created", created)
    monkeypatch.setattr(manager, "_orphan_is_comfyui", http_check)
    monkeypatch.setattr(manager, "_adopt_token_mismatch", lambda port: False)

    with pytest.raises(em.EngineOpError, match="身份已变化"):
        manager.start_sync()

    assert events == [("created", 410), ("http", 17005), ("created", 410)]
    assert manager._adopted_pid is None
    assert manager._adopted_created is None
