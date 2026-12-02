# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""孤儿引擎根修(09-10 P1)回归:看门狗回收契约 + stop 整组信号 + spawn 会话。

真子进程端到端(sleep 替身,秒级):
- 父进程死 → 看门狗 killpg 整组回收引擎(孤儿占口的病灶场景);
- 引擎先退 → 看门狗静默离场,不动任何存活进程;
- _stop_engine_proc 对会话组长连同其组内子孙一并击杀;
- start_sync 以独立会话 spawn 引擎并挂看门狗(替身桩,零真实引擎)。
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from types import SimpleNamespace

import pytest

from comfyui import engine_manager as em
from comfyui import manifest as cm
from comfyui.engine_manager import EngineManager, EngineOpError


def _wait_exit(proc: subprocess.Popen, timeout: float = 10.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            return True
        time.sleep(0.2)
    return False


def _spawn_watchdog(engine_pid: int, parent_pid: int) -> subprocess.Popen:
    return subprocess.Popen(
        [sys.executable, "-c", em._ENGINE_WATCHDOG_CODE,
         str(engine_pid), str(parent_pid), ""],
        start_new_session=True,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def test_watchdog_reaps_engine_when_parent_dies():
    parent = subprocess.Popen(["sleep", "30"])  # sidecar 替身
    engine = subprocess.Popen(["sleep", "60"], start_new_session=True)  # 引擎替身=会话组长
    watchdog = _spawn_watchdog(engine.pid, parent.pid)
    try:
        parent.kill()
        parent.wait(timeout=5)
        assert _wait_exit(engine), "父进程死后看门狗应整组回收引擎(孤儿根修契约)"
        watchdog.wait(timeout=5)
    finally:
        for proc in (parent, engine, watchdog):
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)


def test_watchdog_exits_quietly_when_engine_dies_first():
    parent = subprocess.Popen(["sleep", "30"])
    engine = subprocess.Popen(["sleep", "60"], start_new_session=True)
    watchdog = _spawn_watchdog(engine.pid, parent.pid)
    try:
        engine.kill()
        engine.wait(timeout=5)
        watchdog.wait(timeout=10)  # 引擎先退 → 看门狗自离场
        assert parent.poll() is None  # 存活进程毫发无损
    finally:
        for proc in (parent, engine, watchdog):
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)


def test_stop_engine_proc_kills_whole_group():
    # bash 在组长会话内再留一个 sleep 子进程:整组击杀应一并回收
    leader = subprocess.Popen(["bash", "-c", "sleep 60 & sleep 60"],
                              start_new_session=True)
    try:
        assert leader.poll() is None
        em._stop_engine_proc(leader)
        assert _wait_exit(leader, timeout=em.STOP_TERM_WAIT_S + em.STOP_KILL_WAIT_S + 5)
        # 组内子孙同样被回收(pgrep -g 该进程组应再无成员)
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            probe = subprocess.run(["pgrep", "-g", str(leader.pid)],
                                   capture_output=True, text=True)
            if probe.stdout.strip() == "":
                break
            time.sleep(0.2)
        probe = subprocess.run(["pgrep", "-g", str(leader.pid)],
                               capture_output=True, text=True)
        assert probe.stdout.strip() == "", "整组击杀后进程组不应再有成员"
    finally:
        if leader.poll() is None:
            leader.kill()
            leader.wait(timeout=5)


def test_start_sync_spawns_engine_in_own_session_with_watchdog(tmp_path, monkeypatch):
    """spawn 契约:独立会话 + 看门狗挂载(替身桩拦截,不真开引擎)。"""
    home = tmp_path / "comfyui"
    monkeypatch.setenv("MYSTUDIO_COMFYUI_HOME", str(home))
    cm._read_cache.clear()
    cm.mutate_manifest(lambda m: m.update({"engine": {"version": "v0.9.2", "port": 17600}}))
    src = cm.engine_source_dir()
    src.mkdir(parents=True, exist_ok=True)
    (src / "main.py").write_text("print('engine')\n", encoding="utf-8")

    manager = EngineManager()
    monkeypatch.setattr(manager, "_orphan_is_comfyui", lambda port: False)
    monkeypatch.setattr(manager, "is_healthy", lambda port=None, timeout=2.0: False)
    # 0929 动态续接:进程枚举=空(本测试锚定 spawn 会话契约;_FakePopen 是
    # spawn 度量器,真跑 ps 会经 subprocess.run 内部 Popen 污染 spawn_calls)
    monkeypatch.setattr(em, "_engine_home_processes", lambda: [])

    spawn_calls: list[dict] = []
    watchdog_calls: list[tuple] = []

    class _FakePopen:
        pid = 4321

        def __init__(self, argv, **kwargs):
            spawn_calls.append({"argv": argv, "kwargs": kwargs})

        def poll(self):
            return 0  # 立即退出 → start_sync 走「立刻退出」报错路径,不进健康轮询

    monkeypatch.setattr(em.subprocess, "Popen", _FakePopen)
    monkeypatch.setattr(em, "_spawn_engine_watchdog",
                        lambda proc, log_path: watchdog_calls.append((proc.pid, str(log_path))))

    with pytest.raises(EngineOpError, match="立刻退出"):
        manager.start_sync()

    assert spawn_calls, "应有一次引擎 spawn"
    assert spawn_calls[0]["kwargs"].get("start_new_session") is True, "引擎必须独立会话(组长)spawn"
    assert watchdog_calls and watchdog_calls[0][0] == 4321, "spawn 后必须立即挂看门狗"


@pytest.mark.parametrize("engine_created, error", [(4322, "立刻退出"), (None, "无法绑定")])
def test_windows_start_sync_spawns_hidden_engine_in_own_console(
    tmp_path, monkeypatch, engine_created, error,
):
    home = tmp_path / "comfyui"
    monkeypatch.setenv("MYSTUDIO_COMFYUI_HOME", str(home))
    cm._read_cache.clear()
    cm.mutate_manifest(lambda m: m.update({"engine": {"version": "v0.9.2", "port": 17600}}))
    src = cm.engine_source_dir()
    src.mkdir(parents=True, exist_ok=True)
    (src / "main.py").write_text("print('engine')\n", encoding="utf-8")

    class _StartupInfo:
        dwFlags = 0
        wShowWindow = 0

    subprocess_stub = SimpleNamespace(**vars(subprocess))
    subprocess_stub.STARTUPINFO = _StartupInfo
    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    monkeypatch.setattr(em, "subprocess", subprocess_stub)
    monkeypatch.setattr(em, "os", os_stub)
    monkeypatch.setitem(sys.modules, "msvcrt", SimpleNamespace(
        LK_LOCK=1, LK_UNLCK=0, locking=lambda *_: None))
    manager = EngineManager()
    monkeypatch.setattr(manager, "_orphan_is_comfyui", lambda port: False)
    monkeypatch.setattr(manager, "is_healthy", lambda port=None, timeout=2.0: False)
    monkeypatch.setattr(em, "_engine_home_processes", lambda: [])

    spawn_calls: list[dict] = []
    watchdog_calls: list[tuple] = []
    handle_seen = []

    def spawn_watchdog(*args):
        watchdog_calls.append(args)

    monkeypatch.setattr(em, "_spawn_engine_watchdog", spawn_watchdog)

    class _FakePopen:
        pid = 4322
        _handle = object()

        def __init__(self, argv, **kwargs):
            spawn_calls.append({"argv": argv, "kwargs": kwargs})

        def poll(self):
            return 0 if engine_created is not None else None

    def created_from_handle(handle):
        handle_seen.append(handle)
        return engine_created

    monkeypatch.setattr(em.subprocess, "Popen", _FakePopen)
    monkeypatch.setattr(em, "_windows_process_created_from_handle", created_from_handle)

    def created_by_pid(pid):
        assert pid != 4322, "spawn 后不得按 pid 重查身份"
        return 999

    monkeypatch.setattr(em, "_windows_process_created", created_by_pid)

    with pytest.raises(EngineOpError, match=error):
        manager.start_sync()

    kwargs = spawn_calls[0]["kwargs"]
    startup = kwargs["startupinfo"]
    assert kwargs["creationflags"] == (0x00000200 | 0x00000010)
    assert "start_new_session" not in kwargs
    assert startup.dwFlags & 0x00000001
    assert startup.wShowWindow == 0
    assert handle_seen == [_FakePopen._handle], "必须用刚创建的进程句柄绑定身份"
    if engine_created is None:
        assert manager._proc is not None
        assert em.engine_lock_path().exists()
        assert watchdog_calls == []
    else:
        assert watchdog_calls and watchdog_calls[0][0].pid == 4322


def test_windows_stop_engine_proc_requests_console_ctrl_c_without_force_kill(monkeypatch):
    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    os_stub.getpgid = lambda *_: pytest.fail("Windows 停止不得调用 os.getpgid")
    monkeypatch.setattr(em, "os", os_stub)
    calls = []

    class _Proc:
        pid = 4323

        def terminate(self):
            pytest.fail("Windows 优雅停止不得调用 TerminateProcess")

        def kill(self):
            pytest.fail("Windows 优雅停止不得升级硬杀")

        def wait(self, timeout):
            calls.append(timeout)
            return 0

    def send(pid, **kwargs):
        calls.append(pid)
        kwargs.get("state", {})["tree_bound"] = True
        return True

    monkeypatch.setattr(em, "_windows_send_ctrl_c", send, raising=False)
    em._stop_engine_proc(_Proc())
    assert calls == [4323, em.STOP_TERM_WAIT_S]


def test_windows_stop_engine_proc_timeout_retains_process_without_escalation(monkeypatch):
    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    monkeypatch.setattr(em, "os", os_stub)
    calls = []

    class _Proc:
        pid = 4324

        def terminate(self):
            pytest.fail("Windows 优雅停止不得调用 TerminateProcess")

        def kill(self):
            pytest.fail("Windows 优雅停止不得升级硬杀")

        def wait(self, timeout):
            calls.append(timeout)
            raise subprocess.TimeoutExpired("engine", timeout)

    def send(pid, **kwargs):
        calls.append(pid)
        kwargs.get("state", {})["tree_bound"] = True
        return True

    monkeypatch.setattr(em, "_windows_send_ctrl_c", send, raising=False)
    em._stop_engine_proc(_Proc())
    assert calls == [4324, em.STOP_TERM_WAIT_S]


def test_windows_terminate_pids_uses_ctrl_c_and_never_escalates(monkeypatch):
    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    monkeypatch.setattr(em, "os", os_stub)
    monkeypatch.setattr(em.os, "kill", lambda *_: pytest.fail("Windows 不得调用 os.kill"), raising=False)
    alive = iter([True, True, False])
    sent = []
    monkeypatch.setattr(em, "_pid_alive", lambda pid, created=None: next(alive))
    monkeypatch.setattr(em, "_windows_process_created", lambda pid: 111)
    monkeypatch.setattr(em, "_windows_send_ctrl_c", lambda pid, **kwargs: sent.append(pid) or True, raising=False)

    assert em._terminate_pids([4325]) is True
    assert sent == [4325]
