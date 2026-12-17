# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.

"""Windows 停引擎的「弃子发信进程」契约测试(1217)。

病灶(1217 Windows 实弹,应用所在的登录会话里量的):
① 引擎经 venv 启动器带起,是「启动器 → 真解释器」两层进程;计划任务 `EngineDurable` 拉起时
   启动器没有控制台,旧实现在本地服务进程里 `AttachConsole(启动器)` 直接失败(错误 6),信号没发出,
   应用里「停止引擎」返回 stopped:false。
② 就算挂上了真解释器的控制台,这种启动形态的引擎不理会 Ctrl-C;Ctrl-Break 才停。
③ 控制台事件是广播给挂在该控制台上的所有进程的,发广播的进程自己也会被结束
   (退出码 0xC000013A,3 次广播 3 次)——所以广播不能在本地服务进程里做,旧实现正是这么做。
修法:挂控制台与广播都交给一次性子进程(`_WINDOWS_SIGNAL_HELPER_SOURCE`),本地服务进程只核对
进程身份、起子进程、按句柄等目标退出;先发 Ctrl-C(目标理会时是优雅退出),没停下来再发 Ctrl-Break。
"""

from __future__ import annotations

import ctypes
import json
import os
import subprocess
import sys
import time
from types import SimpleNamespace

import pytest
from comfyui import engine_manager as em

CTRL_C_EXIT = 0xC000013A  # STATUS_CONTROL_C_EXIT:发信进程被自己广播的事件结束
PRE_BROADCAST = {"attached": True, "owner": 410, "bound": True, "event": 0}
CTRL_BREAK_PROOF = {"attached": True, "owner": 411, "bound": True, "event": 1}


class _Kernel32:
    """kernel32 替身:只实现本件用得到的那几条,调用全程留痕。入口都是实例上的普通函数(被测代码要给它们挂 argtypes)。"""

    def __init__(self, *, wait_results=(258,), created=None, process_rows=((410, 420), (411, 410)),
                 console_members=(410, 411), attach_ok=(410,), generate_result=1):
        self.wait_results = list(wait_results)
        self.created = {410: 111, 411: 444} if created is None else dict(created)
        self.rows = list(process_rows)
        self.console_members = list(console_members)
        self.attach_ok = set(attach_ok)
        self.generate_result = generate_result
        self.opened: list[tuple[int, int]] = []
        self.closed: list[int] = []
        self.waits: list[int] = []
        self.attached: list[int] = []
        self.generated: list[tuple[int, int]] = []
        self.freed = 0
        self._row = 0

        def open_process(access, inherit, pid):  # 仿 Win32 命名
            self.opened.append((access, pid))
            return 1000 + pid if pid in self.created else None

        def close_handle(handle):
            self.closed.append(handle)
            return 1

        def wait_for_single_object(handle, milliseconds):
            self.waits.append(handle)
            return self.wait_results.pop(0) if self.wait_results else 258

        def get_process_times(handle, creation, exit_time, kernel_time, user_time):
            created = self.created.get(handle - 1000)
            if created is None:
                return 0
            creation._obj.dwLowDateTime = created & 0xFFFFFFFF
            creation._obj.dwHighDateTime = created >> 32
            return 1

        def fill(entry, index):
            if index >= len(self.rows):
                return 0
            entry._obj.th32ProcessID = self.rows[index][0]
            entry._obj.th32ParentProcessID = self.rows[index][1]
            return 1

        def create_toolhelp_snapshot(flags, pid):
            self._row = 0
            return 2000

        def process32_first(handle, entry):
            return fill(entry, 0)

        def process32_next(handle, entry):
            self._row += 1
            return fill(entry, self._row)

        def get_console_process_list(buffer, count):
            for index, pid in enumerate(self.console_members[:count]):
                buffer[index] = pid
            return min(len(self.console_members), count)

        def attach_console(pid):
            self.attached.append(pid)
            return 1 if pid in self.attach_ok else 0

        def free_console():
            self.freed += 1
            return 1

        def generate_console_ctrl_event(event, group):
            self.generated.append((event, group))
            return self.generate_result

        self.OpenProcess = open_process
        self.CloseHandle = close_handle
        self.WaitForSingleObject = wait_for_single_object
        self.GetProcessTimes = get_process_times
        self.CreateToolhelp32Snapshot = create_toolhelp_snapshot
        self.Process32FirstW = process32_first
        self.Process32NextW = process32_next
        self.GetConsoleProcessList = get_console_process_list
        self.AttachConsole = attach_console
        self.FreeConsole = free_console
        self.GenerateConsoleCtrlEvent = generate_console_ctrl_event


class _Clock:
    """虚拟时钟:睡多久走多久。"""

    def __init__(self):
        self.now = 0.0

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


def _install(monkeypatch: pytest.MonkeyPatch, kernel: _Kernel32) -> _Clock:
    monkeypatch.setattr(ctypes, "WinDLL", lambda *_args, **_kwargs: kernel, raising=False)
    monkeypatch.setattr(ctypes, "get_last_error", lambda: 18, raising=False)  # 18 = 没有更多进程
    clock = _Clock()
    monkeypatch.setattr(time, "monotonic", clock.monotonic)
    monkeypatch.setattr(time, "sleep", clock.sleep)
    return clock


def _run_helper(monkeypatch, capsys, kernel, *, candidates, bound, event):
    monkeypatch.setattr(ctypes, "WinDLL", lambda *_args, **_kwargs: kernel, raising=False)
    payload = {"candidates": candidates, "bound": {str(pid): created for pid, created in bound.items()}, "event": event}
    monkeypatch.setattr(sys, "argv", ["signal-helper", json.dumps(payload)])
    namespace: dict = {}
    with pytest.raises(SystemExit) as exited:
        exec(em._WINDOWS_SIGNAL_HELPER_SOURCE, namespace)  # noqa: S102
    lines = [json.loads(line) for line in capsys.readouterr().out.splitlines() if line.startswith("{")]
    return exited.value.code, lines


def _relist_after_first_listing(kernel: _Kernel32, members_later) -> None:
    """第二次起列控制台成员时换成另一份(模拟证明行打出之后控制台上的变化)。"""
    original = kernel.GetConsoleProcessList
    listings = {"n": 0}

    def listing(buffer, count):
        listings["n"] += 1
        if listings["n"] >= 2:
            kernel.console_members = list(members_later)
        return original(buffer, count)

    kernel.GetConsoleProcessList = listing


def _runner(results):
    """按调用次序回放弃子进程的结果:(它 stdout 的最后一行 JSON, 退出码)。"""
    calls: list[dict] = []
    feed = iter(results)

    def run(helper_source, payload):
        calls.append({"source": helper_source, "payload": payload, "at": time.monotonic()})
        return next(feed)

    return run, calls


def _sidecar_stop(run, *, grace=10.0, pid_created=111, process_handle=None):
    namespace: dict = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)  # noqa: S102
    identities: list = []
    state: dict = {}
    stopped = namespace["_signal_from_helper"](
        410, grace, pid_created=pid_created, process_handle=process_handle,
        descendant_identities=identities, state=state,
        runner=run, helper_source="HELPER_SOURCE",
    )
    return stopped, identities, state


# ── 弃子发信进程本体 ──────────────────────────────────────────────

def test_helper_attaches_to_first_candidate_with_a_console_and_broadcasts(monkeypatch, capsys):
    # 计划任务拉起的引擎:启动器 410 没有控制台,真解释器 411 才有
    kernel = _Kernel32(console_members=(411, os.getpid()), attach_ok=(411,))
    code, lines = _run_helper(monkeypatch, capsys, kernel, candidates=[410, 411], bound={410: 111, 411: 444}, event=1)

    assert code == 0
    assert kernel.attached == [410, 411]
    assert kernel.generated == [(1, 0)]
    assert lines[-1] == {"generated": True}


def test_helper_prints_proof_line_before_broadcasting(monkeypatch, capsys):
    # 发信进程广播后会立刻收到该事件,活不到打第二行:广播前那行是调用方认定「已发」的依据。
    # 替身在广播的那一刻回看标准输出,证明行必须已经写出
    kernel = _Kernel32()
    seen: dict = {}
    original_generate = kernel.GenerateConsoleCtrlEvent

    def generate_and_peek(event, group):
        seen["out_before_broadcast"] = sys.stdout.buffer.getvalue().decode()
        return original_generate(event, group)

    kernel.GenerateConsoleCtrlEvent = generate_and_peek
    _code, lines = _run_helper(monkeypatch, capsys, kernel, candidates=[410], bound={410: 111, 411: 444}, event=0)

    assert '{"attached": true, "owner": 410, "bound": true, "event": 0}' in seen["out_before_broadcast"]
    assert lines[0] == {"attached": True, "owner": 410, "bound": True, "event": 0}
    assert kernel.generated == [(0, 0)]


def test_helper_refuses_member_that_joined_after_the_proof_line(monkeypatch, capsys):
    # 证明行打出之后、广播之前,有进程挂上了同一个控制台:不发,最后一行写明没发
    kernel = _Kernel32()
    _relist_after_first_listing(kernel, [410, 999])
    code, lines = _run_helper(monkeypatch, capsys, kernel, candidates=[410], bound={410: 111, 411: 444}, event=0)

    assert code == 3
    assert lines == [{"attached": True, "owner": 410, "bound": True, "event": 0}, {"generated": False}]
    assert kernel.generated == []
    assert kernel.freed == 2  # 起手脱离自己的控制台 + 拒发后脱离目标控制台


def test_helper_refuses_when_no_member_is_listed_after_the_proof_line(monkeypatch, capsys):
    # 第二次列不出任何成员(控制台已经没了):与第一道核对同款,空表也算核不过
    kernel = _Kernel32()
    _relist_after_first_listing(kernel, [])
    code, lines = _run_helper(monkeypatch, capsys, kernel, candidates=[410], bound={410: 111, 411: 444}, event=0)

    assert code == 3
    assert lines[-1] == {"generated": False}
    assert kernel.generated == []


def test_helper_refuses_console_with_unbound_member(monkeypatch, capsys):
    kernel = _Kernel32(console_members=(410, 999))
    code, lines = _run_helper(monkeypatch, capsys, kernel, candidates=[410], bound={410: 111}, event=0)

    assert code == 3
    assert lines == [{"attached": True, "owner": 410, "bound": False}]
    assert kernel.generated == []
    assert kernel.freed == 2  # 起手脱离自己的控制台 + 拒发后脱离目标控制台


def test_helper_refuses_member_with_changed_creation_time(monkeypatch, capsys):
    kernel = _Kernel32(console_members=(410, 411), created={410: 111, 411: 555})
    code, _lines = _run_helper(monkeypatch, capsys, kernel, candidates=[410], bound={410: 111, 411: 444}, event=0)

    assert code == 3
    assert kernel.generated == []


def test_helper_broadcasts_nothing_when_no_candidate_owns_a_console(monkeypatch, capsys):
    kernel = _Kernel32(attach_ok=())
    code, lines = _run_helper(monkeypatch, capsys, kernel, candidates=[410, 411], bound={410: 111, 411: 444}, event=1)

    assert code == 2
    assert lines == [{"attached": False}]
    assert kernel.attached == [410, 411]
    assert kernel.generated == []


def test_helper_reports_generate_failure(monkeypatch, capsys):
    kernel = _Kernel32(generate_result=0)
    code, lines = _run_helper(monkeypatch, capsys, kernel, candidates=[410], bound={410: 111, 411: 444}, event=0)

    assert code == 4
    assert lines[-1] == {"generated": False}


# ── 本地服务进程这一侧 ────────────────────────────────────────────

def test_sidecar_stop_goes_through_helper_and_never_touches_console_itself(monkeypatch):
    kernel = _Kernel32(wait_results=(258, 258, 0, 0))  # 核对时都活着;Ctrl-C 之后根与后代都退出
    _install(monkeypatch, kernel)
    run, calls = _runner([(PRE_BROADCAST, CTRL_C_EXIT)])

    stopped, identities, state = _sidecar_stop(run)

    assert stopped is True
    assert identities == [(411, 444)]
    assert state == {"tree_bound": True, "broadcast": True, "event": 0}
    # 本地服务进程自己不碰控制台:一次都没挂、没脱离、没广播
    assert kernel.attached == [] and kernel.generated == [] and kernel.freed == 0
    assert len(calls) == 1
    assert calls[0]["payload"] == {
        "candidates": [410, 411], "bound": {"410": 111, "411": 444}, "event": 0,
    }


def test_public_wrapper_passes_the_real_helper_source_and_runner(monkeypatch):
    kernel = _Kernel32(wait_results=(258, 258, 0, 0))
    _install(monkeypatch, kernel)
    run, calls = _runner([({"generated": True}, 0)])
    monkeypatch.setattr(em, "_run_windows_signal_helper", run)
    state: dict = {}

    assert em._windows_send_ctrl_c(410, pid_created=111, descendant_identities=[], state=state) is True

    assert calls[0]["source"] is em._WINDOWS_SIGNAL_HELPER_SOURCE


def test_sidecar_stop_escalates_to_ctrl_break_when_ctrl_c_is_ignored(monkeypatch):
    kernel = _Kernel32(wait_results=(258, 258, 258))  # 此后一直是 258(活着)
    clock = _install(monkeypatch, kernel)
    owner = {0: 410, 1: 411}  # Ctrl-C 挂得上启动器的控制台;Ctrl-Break 时退到真解释器

    def run(helper_source, payload):
        event = payload["event"]
        if event == 1:
            kernel.wait_results.extend([0, 0])  # Ctrl-Break 之后根与后代都退出
        return ({"attached": True, "owner": owner[event], "bound": True, "event": event}, CTRL_C_EXIT)

    stopped, _identities, state = _sidecar_stop(run)

    assert stopped is True
    assert [event for event, _group in kernel.generated] == []  # 广播不在本进程
    assert state == {"tree_bound": True, "broadcast": True, "event": 1}
    assert clock.now == pytest.approx(5.0, abs=0.11)  # Ctrl-C 等满 5 秒才升级


def test_sidecar_stop_reports_failure_when_both_events_are_ignored(monkeypatch):
    kernel = _Kernel32(wait_results=(258, 258, 258))
    clock = _install(monkeypatch, kernel)
    run, calls = _runner([(PRE_BROADCAST, CTRL_C_EXIT), (CTRL_BREAK_PROOF, CTRL_C_EXIT)])

    stopped, _identities, _state = _sidecar_stop(run, grace=8.0)

    assert stopped is False
    assert [call["payload"]["event"] for call in calls] == [0, 1]
    # Ctrl-C 最多等到调用方宽限的一半(8 秒的一半是 4 秒,够不到 5 秒)就升级
    assert [call["at"] for call in calls] == pytest.approx([0.0, 4.0], abs=0.11)
    assert clock.now == pytest.approx(8.0, abs=0.11)  # 总时长不超过调用方给的宽限


def test_sidecar_stop_fails_closed_when_helper_cannot_attach(monkeypatch):
    kernel = _Kernel32(wait_results=(258, 258, 258))
    _install(monkeypatch, kernel)
    run, calls = _runner([({"attached": False}, 2)])

    stopped, identities, state = _sidecar_stop(run)

    assert stopped is False
    assert identities == [(411, 444)] and state["tree_bound"] is True and state["broadcast"] is False
    assert [call["payload"]["event"] for call in calls] == [0]  # 没发成就不升级
    # 失败路径上自己开的句柄照样关:根与后代各 3 次关闭 = 后代清单核对时各 2 次探针 + 自己开的各 1 次
    assert kernel.closed.count(1410) == 3 and kernel.closed.count(1411) == 3


def test_sidecar_stop_fails_closed_when_helper_output_is_missing(monkeypatch):
    kernel = _Kernel32(wait_results=(258, 258, 258))
    _install(monkeypatch, kernel)
    run, _calls = _runner([(None, -1)])

    stopped, _identities, state = _sidecar_stop(run)

    assert stopped is False and state["broadcast"] is False


def test_sidecar_stop_trusts_pre_broadcast_line_only_with_control_c_exit_code(monkeypatch):
    kernel = _Kernel32(wait_results=(258, 258, 258))
    _install(monkeypatch, kernel)
    run, _calls = _runner([(PRE_BROADCAST, 1)])  # 别的退出码=没发出去就死了

    stopped, _identities, state = _sidecar_stop(run)

    assert stopped is False and state["broadcast"] is False


def test_send_only_caller_gets_true_after_both_broadcasts(monkeypatch):
    kernel = _Kernel32(wait_results=(258, 258, 258))
    clock = _install(monkeypatch, kernel)
    run, calls = _runner([(PRE_BROADCAST, CTRL_C_EXIT), (CTRL_BREAK_PROOF, CTRL_C_EXIT)])

    stopped, _identities, state = _sidecar_stop(run, grace=None)

    assert stopped is True  # 只要求「已发出」的调用方:目标没停也算发出
    assert [call["payload"]["event"] for call in calls] == [0, 1]
    assert clock.now == pytest.approx(5.0, abs=0.11)  # Ctrl-C 之后照等 5 秒;Ctrl-Break 发出后不再等
    assert state == {"tree_bound": True, "broadcast": True, "event": 1}


def test_sidecar_stop_with_caller_handle_reads_identity_from_it(monkeypatch):
    # 调用方自己握着根进程句柄、没给创建时间:身份从句柄读;等的也是这个句柄,根进程不再自己开句柄
    kernel = _Kernel32(wait_results=(258, 258, 0, 0))
    _install(monkeypatch, kernel)
    run, calls = _runner([({"generated": True}, 0)])

    stopped, identities, state = _sidecar_stop(run, pid_created=None, process_handle=1410)

    assert stopped is True and identities == [(411, 444)] and state["tree_bound"] is True
    assert calls[0]["payload"]["bound"] == {"410": 111, "411": 444}
    # 对根进程号的打开只有后代清单核对根身份的两次探针,没有「自己开根句柄」那一次;等的正是调用方的句柄
    assert kernel.opened.count((0x00101000, 410)) == 2
    assert kernel.closed.count(1410) == 2  # 调用方的句柄不在关闭之列
    assert kernel.waits[0] == 1410


def test_sidecar_stop_refuses_dead_root_without_running_helper(monkeypatch):
    kernel = _Kernel32(wait_results=(0,))
    _install(monkeypatch, kernel)
    run, calls = _runner([])

    stopped, identities, state = _sidecar_stop(run)

    assert stopped is False and calls == [] and identities == [] and "tree_bound" not in state


def test_sidecar_stop_refuses_reused_root_pid_without_running_helper(monkeypatch):
    kernel = _Kernel32(wait_results=(258, 258, 258))
    _install(monkeypatch, kernel)
    run, calls = _runner([])

    stopped, _identities, _state = _sidecar_stop(run, pid_created=999)

    assert stopped is False and calls == []


def test_sidecar_stop_refuses_unbound_descendant_without_running_helper(monkeypatch):
    # 后代 411 的创建时间两次核对之间变了(pid 被复用):整棵树不认,不发
    kernel = _Kernel32(wait_results=(258, 258, 258), created={410: 111})
    _install(monkeypatch, kernel)
    run, calls = _runner([])

    stopped, _identities, _state = _sidecar_stop(run)

    assert stopped is False and calls == []


def test_sidecar_stop_releases_every_handle_it_opened(monkeypatch):
    kernel = _Kernel32(wait_results=(258, 258, 0, 0))
    _install(monkeypatch, kernel)
    run, _calls = _runner([({"generated": True}, 0)])

    assert _sidecar_stop(run)[0] is True

    # 根与后代各 3 次关闭 = 后代清单核对时各 2 次探针 + 自己开的各 1 次(少一次就是漏关)
    assert kernel.closed.count(1410) == 3 and kernel.closed.count(1411) == 3


# ── 真正起子进程的那一层(单测里替换 subprocess.run) ────────────────

PROOF_STDOUT = '{"attached": true, "owner": 410, "bound": true, "event": 0}\n{"generated": true}\n'


def test_run_windows_signal_helper_launches_isolated_helper_and_parses_last_line(monkeypatch):
    seen: dict = {}

    def fake_run(argv, **kwargs):
        seen.update(argv=argv, kwargs=kwargs)
        return SimpleNamespace(returncode=0, stdout=PROOF_STDOUT, stderr="")

    monkeypatch.setattr(subprocess, "run", fake_run)
    payload = {"candidates": [410], "bound": {"410": 111}, "event": 0}

    report, code = em._run_windows_signal_helper("HELPER_SOURCE", payload)

    assert report == {"generated": True} and code == 0
    assert seen["argv"] == [sys.executable, "-I", "-c", "HELPER_SOURCE", json.dumps(payload)]
    assert seen["kwargs"]["creationflags"] == 0x08000000  # 不闪控制台窗口
    assert seen["kwargs"]["capture_output"] is True and seen["kwargs"]["timeout"] > 0


def test_run_windows_signal_helper_keeps_the_proof_when_the_last_line_is_truncated(monkeypatch):
    # 发信进程广播后被自己的事件带走,末行可能只写了半截:证明行已经完整写出,不能被残行清掉
    truncated = PROOF_STDOUT.splitlines()[0] + '\n{"gene'
    exited_as_control_c = CTRL_C_EXIT - (1 << 32)

    def fake_run(argv, **kwargs):
        return SimpleNamespace(returncode=exited_as_control_c, stdout=truncated, stderr="")

    monkeypatch.setattr(subprocess, "run", fake_run)

    report, code = em._run_windows_signal_helper("HELPER_SOURCE", {"candidates": [410], "bound": {}, "event": 0})

    assert report == {"attached": True, "owner": 410, "bound": True, "event": 0}
    assert code == exited_as_control_c


def test_run_windows_signal_helper_swallows_launch_failures(monkeypatch):
    def boom(argv, **kwargs):
        raise subprocess.TimeoutExpired(argv, 1)

    monkeypatch.setattr(subprocess, "run", boom)

    assert em._run_windows_signal_helper("HELPER_SOURCE", {"candidates": [410], "bound": {}, "event": 0}) == (None, -1)


@pytest.mark.skipif(os.name != "nt", reason="只在 Windows 上跑真 kernel32")
def test_real_helper_process_reports_when_no_candidate_owns_a_console():
    report, code = em._run_windows_signal_helper(
        em._WINDOWS_SIGNAL_HELPER_SOURCE, {"candidates": [4], "bound": {}, "event": 0})

    assert report == {"attached": False} and code == 2
