# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available: see COMMERCIAL_LICENSE.md.
"""停止与并发启动的竞态根修(09-14 生命周期审计 P1)。

病灶:崩溃守卫的 start_sync 冷启动健康等待最长 120s,期间用户 stop() 只在
_lock 下摘旧引用,守卫/启动线程照常 spawn+转正=「停止后引擎复活」。
修法:停止代数计数器——stop() 自增,start_sync 捕获后在健康等待循环核对,
变了=中止并回收;守卫拉起额外受 spawn 提交时的守卫在岗检查(免 stop 后
过检窗口复活)。零真进程:Popen/健康探针/watchdog/杀进程全打桩。
"""
from __future__ import annotations

import json
import os
import subprocess
import threading
import time
from types import SimpleNamespace

import pytest

from comfyui import engine_manager as em
from comfyui import manifest as cm
from comfyui import plugin_manager as pm

_REAL_STOP_ENGINE_PROC = em._stop_engine_proc


@pytest.fixture(autouse=True)
def _isolate_engine_side_effects(tmp_path, monkeypatch):
    unexpected_calls = []

    def forbid(operation):
        def unexpected(*args, **kwargs):
            unexpected_calls.append(operation)
            pytest.fail(f"unregistered engine side effect: {operation}")
        return unexpected

    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    monkeypatch.setenv("TMPDIR", str(tmp_path))
    monkeypatch.setenv("TMP", str(tmp_path))
    monkeypatch.setenv("TEMP", str(tmp_path))
    for name in ("Popen", "run", "call", "check_call", "check_output"):
        monkeypatch.setattr(subprocess, name, forbid(f"subprocess.{name}"))
    for name in ("_get_json", "urlopen_outbound", "_engine_home_processes",
                 "_port_listener_pids", "_pid_alive", "_pid_command",
                 "_signal_pid_group", "_terminate_pids", "_stop_engine_proc",
                 "_spawn_engine_watchdog"):
        monkeypatch.setattr(em, name, forbid(name))
    monkeypatch.setattr(em.request, "urlopen", forbid("urllib.request.urlopen"))
    monkeypatch.setattr(em.socket, "socket", forbid("socket.socket"))
    monkeypatch.setattr(em.os, "kill", forbid("os.kill"))
    monkeypatch.setattr(em.os, "killpg", forbid("os.killpg"), raising=False)
    monkeypatch.setattr(em.bridge_contract, "resolve_bridge_token", forbid("resolve_bridge_token"))
    yield
    assert unexpected_calls == [], "unregistered side effects must not be swallowed"


@pytest.fixture()
def home(tmp_path, monkeypatch):
    home = tmp_path / "comfyui"
    monkeypatch.setenv("MYSTUDIO_COMFYUI_HOME", str(home))
    cm._read_cache.clear()
    home.mkdir(parents=True, exist_ok=True)
    (home / "manifest.json").write_text(json.dumps(
        {"schemaVersion": 1, "engine": {"version": "v0.34.6", "port": 17001}}), encoding="utf-8")
    cm._read_cache.clear()
    src = cm.engine_source_dir()
    src.mkdir(parents=True, exist_ok=True)
    (src / "main.py").write_text("# stub\n", encoding="utf-8")
    yield home
    cm._read_cache.clear()


class FakeProc:
    stopped = False

    def poll(self):
        return 0 if self.stopped else None


class _WindowsManagedProc:
    pid = 410
    _mystudio_pid_created = 111

    def __init__(self):
        self.stopped = False

    def poll(self):
        return 0 if self.stopped else None

    def wait(self, timeout):
        self.stopped = True
        return 0


def _stub_spawn_path(monkeypatch, mgr, popen, *, bridge=False, token_mismatch=False):
    monkeypatch.setattr(em, "resolve_launch_port", lambda *a, **k: 17001)
    # 0929 动态续接:进程枚举=空(本文件测停止代数/竞态,popen 计数器是
    # spawn 次数度量器,真跑 ps 会经 subprocess.run 内部 Popen 污染计数)
    monkeypatch.setattr(em, "_engine_home_processes", lambda: [])
    monkeypatch.setattr(mgr, "_orphan_is_comfyui", lambda port: False)
    monkeypatch.setattr(mgr, "_engine_speaks_bridge", lambda port: bridge)
    monkeypatch.setattr(mgr, "_adopt_token_mismatch", lambda port: token_mismatch)
    monkeypatch.setattr(em.bridge_contract, "resolve_bridge_token", lambda: "stop-race-test-token")
    subprocess_stub = SimpleNamespace(**vars(subprocess))
    subprocess_stub.Popen = popen
    monkeypatch.setattr(em, "subprocess", subprocess_stub)
    monkeypatch.setattr(em, "_spawn_engine_watchdog", lambda *a: None)
    monkeypatch.setattr(mgr, "is_healthy", lambda port=None, timeout=2.0: True)
    monkeypatch.setattr(mgr, "_enable_guard", lambda: None)
    monkeypatch.setattr(mgr, "node_count", lambda: 0)
    monkeypatch.setattr(em, "_write_extra_model_paths", lambda *a: None)


def test_spawn_stub_does_not_replace_global_popen(home, monkeypatch):
    mgr = em.EngineManager()
    original_popen = subprocess.Popen
    _stub_spawn_path(monkeypatch, mgr, lambda *args, **kwargs: FakeProc())
    assert subprocess.Popen is original_popen


@pytest.mark.parametrize("probe_name", ["_engine_speaks_bridge", "_adopt_token_mismatch"])
def test_spawn_stub_pins_orphan_probes_without_http(home, monkeypatch, probe_name):
    mgr = em.EngineManager()
    _stub_spawn_path(monkeypatch, mgr, lambda *args, **kwargs: FakeProc())

    def unexpected_http(*args, **kwargs):
        pytest.fail("spawn stub must isolate bridge and token probes from HTTP")

    monkeypatch.setattr(em, "_get_json", unexpected_http)
    assert getattr(mgr, probe_name)(17001) is False


def test_stop_during_startup_health_aborts_start(home, monkeypatch):
    """健康等待期用户 stop:启动线程立即中止报「被取消」,引擎被回收。"""
    mgr = em.EngineManager()
    spawn_count = {"n": 0}
    killed = []

    def popen(*_argv, **_kw):
        spawn_count["n"] += 1
        return FakeProc()

    _stub_spawn_path(monkeypatch, mgr, popen)

    gate = threading.Event()

    def slow_health(port=None, timeout=2.0):
        if port is not None:
            gate.wait(10)  # 卡住健康等待(await 循环带口调用),等主线程 stop 插队
        return False  # 恒不健康:循环醒来进下一轮 → 代数核对触发中止

    monkeypatch.setattr(mgr, "is_healthy", slow_health)
    monkeypatch.setattr(em, "_stop_engine_proc", lambda proc: (killed.append(proc), setattr(proc, "stopped", True)))

    errors = []

    def starter():
        try:
            mgr.start_sync()
        except Exception as exc:  # noqa: BLE001 测试收集任意失败
            errors.append(exc)

    thread = threading.Thread(target=starter)
    thread.start()
    deadline = time.monotonic() + 5.0
    while time.monotonic() < deadline and mgr._proc is None:
        time.sleep(0.05)
    assert mgr._proc is not None, "spawn 应已提交并进入健康等待"

    mgr.stop()  # 用户点停止
    gate.set()  # 放行健康等待
    thread.join(timeout=10)

    assert not thread.is_alive()
    assert errors and "停止" in str(errors[0])
    assert spawn_count["n"] == 1
    assert killed and isinstance(killed[0], FakeProc), "并发停止回收刚 spawn 的引擎"
    assert mgr._proc is None
    assert mgr._running_port is None


def test_await_health_abort_branch_reclaims_untracked_spawn(home, monkeypatch):
    """中止分支直达:stop 先行、spawn 提交在后的时序,等待循环里回收新引擎。"""
    mgr = em.EngineManager()
    mgr._proc = FakeProc()
    mgr._running_port = 17001
    killed = []
    monkeypatch.setattr(em, "_stop_engine_proc", lambda proc: (killed.append(proc), setattr(proc, "stopped", True)))
    monkeypatch.setattr(mgr, "is_healthy", lambda port=None, timeout=2.0: False)

    mgr._stop_generation = 5  # stop 已发生(代数前移)
    with pytest.raises(em.EngineOpError, match="停止"):
        mgr._await_startup_health(17001, stop_generation=4)

    assert killed and isinstance(killed[0], FakeProc)
    assert mgr._proc is None
    assert mgr._running_port is None


def test_guard_restart_refused_after_user_stop(home, monkeypatch):
    """守卫过检后用户 stop:守卫的拉起在 spawn 提交处被拒,不再复活引擎。"""
    mgr = em.EngineManager()
    spawn_count = {"n": 0}

    def popen(*_argv, **_kw):
        spawn_count["n"] += 1
        return FakeProc()

    _stub_spawn_path(monkeypatch, mgr, popen)

    mgr._guard_enabled = False  # 模拟用户 stop 已关守卫(守卫决策在先的窗口)
    with pytest.raises(em.EngineOpError, match="手动停止"):
        mgr.start_sync(from_guard=True)
    assert spawn_count["n"] == 0, "守卫拉起被拒,不应 spawn"

    # 非守卫来源(用户显式启动/生图链 ensure)不受该门拦截
    mgr.start_sync()
    assert spawn_count["n"] == 1


def test_shutdown_request_disables_guard_without_reaping_live_child(home):
    mgr = em.EngineManager()
    proc = FakeProc()
    mgr._proc = proc
    mgr._running_port = 17001
    mgr._guard_enabled = True

    with mgr._lock:
        generation = mgr.request_shutdown()

    assert generation == 1
    assert mgr._stop_generation == 1
    assert mgr._guard_enabled is False
    assert mgr._stopping is True
    assert mgr._proc is proc
    assert mgr._running_port == 17001


def test_shutdown_request_rejects_new_guard_and_explicit_starts(home, monkeypatch):
    mgr = em.EngineManager()
    spawned = []
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: spawned.append(True) or FakeProc())
    mgr.request_shutdown()

    with pytest.raises(em.EngineOpError, match="退出"):
        mgr.start_sync(from_guard=True)
    with pytest.raises(em.EngineOpError, match="退出"):
        mgr.start_sync()
    assert spawned == []


def test_stop_reaps_child_after_shutdown_request(home, monkeypatch):
    mgr = em.EngineManager()
    proc = FakeProc()
    mgr._proc = proc
    mgr._running_port = 17001
    mgr.request_shutdown()
    monkeypatch.setattr(mgr, "is_healthy", lambda *a, **k: False)
    monkeypatch.setattr(em, "_stop_engine_proc", lambda child: setattr(child, "stopped", True))

    assert mgr.stop() == {"running": False, "stopped": True}
    assert proc.stopped is True
    assert mgr._proc is None
    assert mgr._running_port is None


def test_stop_reaps_adopted_windows_engine_with_bound_identity(home, monkeypatch):
    mgr = em.EngineManager()
    mgr._adopted_pid = 410
    mgr._adopted_created = 111
    mgr._running_port = 17001
    alive = [True]
    sent = []
    released = []
    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    monkeypatch.setattr(em, "os", os_stub)
    def send_ctrl_c(pid, **kwargs):
        sent.append((pid, kwargs.get("pid_created")))
        alive[0] = False
        return True

    monkeypatch.setattr(em, "_pid_alive", lambda pid, created=None: alive[0])
    monkeypatch.setattr(em, "_windows_send_ctrl_c", send_ctrl_c)
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))
    monkeypatch.setattr(mgr, "is_healthy", lambda *a, **k: False)

    assert mgr.stop() == {"running": False, "stopped": True}
    assert sent == [(410, 111)]
    assert released == [True]
    assert mgr._adopted_pid is None
    assert mgr._running_port is None


def _stub_unmanaged_home_engine(monkeypatch, mgr, *, healthy=True, found=None, created=111,
                                home_argv=True):
    """Windows、名下无进程:账本口 17001 上有一台没被应用接管的自家引擎(pid 410)。"""
    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    monkeypatch.setattr(em, "os", os_stub)
    monkeypatch.setattr(mgr, "is_healthy", lambda port=None, timeout=2.0: healthy)
    monkeypatch.setattr(mgr, "_orphan_is_comfyui", lambda port: healthy)
    monkeypatch.setattr(em, "_engine_home_processes", lambda: found)
    monkeypatch.setattr(em, "_windows_process_created", lambda pid: created)
    monkeypatch.setattr(em, "_pid_alive", lambda pid, pid_created=None: True)
    monkeypatch.setattr(em, "_pid_is_home_engine", lambda pid: home_argv)


_ONE_HOME_ENGINE = [{"pid": 410, "port": 17001, "args": "home venv python home main.py --port 17001"}]


def test_explicit_stop_claims_the_only_unmanaged_windows_home_engine(home, monkeypatch):
    """应用没接管(名下无进程)时用户点停止:认领账本口上全机唯一的自家引擎,按身份发信。"""
    mgr = em.EngineManager()
    state = {"alive": True}
    sent, released = [], []

    def send_ctrl_c(pid, **kwargs):
        sent.append((pid, kwargs.get("pid_created")))
        state["alive"] = False
        return True

    _stub_unmanaged_home_engine(monkeypatch, mgr, found=_ONE_HOME_ENGINE)
    monkeypatch.setattr(em, "_pid_alive", lambda pid, pid_created=None: state["alive"])
    monkeypatch.setattr(mgr, "is_healthy", lambda port=None, timeout=2.0: state["alive"])
    monkeypatch.setattr(em, "_windows_send_ctrl_c", send_ctrl_c)
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))

    assert mgr.stop(claim_unmanaged=True) == {"running": False, "stopped": True}
    assert sent == [(410, 111)]
    assert released == [True]
    assert mgr._adopted_pid is None
    assert mgr._running_port is None


def test_explicit_stop_with_nothing_on_the_port_does_not_enumerate(home, monkeypatch):
    mgr = em.EngineManager()

    def unexpected():
        pytest.fail("nothing answers on the ledger port: no engine to claim")

    _stub_unmanaged_home_engine(monkeypatch, mgr, healthy=False)
    monkeypatch.setattr(em, "_engine_home_processes", unexpected)
    assert mgr.stop(claim_unmanaged=True) == {"running": False, "stopped": True}


@pytest.mark.parametrize("kwargs", [
    {"found": None},
    {"found": []},
    {"found": [{"pid": 410, "port": 17001, "args": ""}, {"pid": 420, "port": 17005, "args": ""}]},
    {"found": [{"pid": 410, "port": 17005, "args": ""}]},
    {"found": [{"pid": 0, "port": 17001, "args": ""}]},
    {"created": None},
    {"home_argv": False},
], ids=["枚举不可用", "全机无自家实例", "多台自家实例", "端口对不上", "pid 非法",
        "创建时间读不出", "命令行已不是自家引擎"])
def test_explicit_stop_refuses_to_claim_an_unidentifiable_engine(home, monkeypatch, kwargs):
    """看不清就动手=拒:认领门槛任一不过就不发信,如实报引擎还在。"""
    mgr = em.EngineManager()
    sent = []
    _stub_unmanaged_home_engine(monkeypatch, mgr, **{"found": _ONE_HOME_ENGINE, **kwargs})
    monkeypatch.setattr(em, "_windows_send_ctrl_c", lambda pid, **kw: sent.append(pid))

    assert mgr.stop(claim_unmanaged=True) == {"running": True, "stopped": True}
    assert sent == []
    assert mgr._adopted_pid is None


def test_explicit_stop_claims_only_on_windows(home, monkeypatch):
    mgr = em.EngineManager()
    monkeypatch.setattr(mgr, "is_healthy", lambda *a, **k: True)

    def unexpected():
        pytest.fail("claiming is Windows-only")

    monkeypatch.setattr(em, "_engine_home_processes", unexpected)
    assert mgr.stop(claim_unmanaged=True) == {"running": True, "stopped": True}


def test_explicit_stop_refuses_to_claim_itself(home, monkeypatch):
    """枚举出来的就是本进程(pid 相同):不许认领自己。"""
    mgr = em.EngineManager()
    sent = []
    _stub_unmanaged_home_engine(monkeypatch, mgr,
                                found=[{"pid": os.getpid(), "port": 17001, "args": ""}])
    monkeypatch.setattr(em, "_windows_send_ctrl_c", lambda pid, **kw: sent.append(pid))
    assert mgr.stop(claim_unmanaged=True) == {"running": True, "stopped": True}
    assert sent == []


def test_explicit_stop_does_not_claim_when_it_already_owns_an_adopted_engine(home, monkeypatch):
    """名下有收编实例时不进认领:直接停那一台,不再枚举。"""
    mgr = em.EngineManager()
    mgr._adopted_pid = 411
    mgr._adopted_created = 222
    mgr._running_port = 17001
    state = {"alive": True}
    sent, released = [], []

    def send_ctrl_c(pid, **kwargs):
        sent.append((pid, kwargs.get("pid_created")))
        state["alive"] = False
        return True

    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    monkeypatch.setattr(em, "os", os_stub)
    monkeypatch.setattr(em, "_pid_alive", lambda pid, created=None: state["alive"])
    monkeypatch.setattr(em, "_windows_send_ctrl_c", send_ctrl_c)
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))
    monkeypatch.setattr(mgr, "is_healthy", lambda *a, **k: state["alive"])

    def unexpected():
        pytest.fail("an owned adopted engine must be stopped without enumerating")

    monkeypatch.setattr(em, "_engine_home_processes", unexpected)
    assert mgr.stop(claim_unmanaged=True) == {"running": False, "stopped": True}
    assert sent == [(411, 222)]
    assert released == [True]


def test_explicit_stop_treats_a_failing_claim_probe_as_unseen(home, monkeypatch):
    """认领探测抛意外异常=看不清:不认领、不发信,如实报引擎还在(HTTP 也不炸)。"""
    mgr = em.EngineManager()
    _stub_unmanaged_home_engine(monkeypatch, mgr, found=_ONE_HOME_ENGINE)

    def boom(port):
        raise UnicodeDecodeError("utf-8", b"\xff", 0, 1, "invalid start byte")

    monkeypatch.setattr(mgr, "_claim_unmanaged_home_engine", boom)
    sent = []
    monkeypatch.setattr(em, "_windows_send_ctrl_c", lambda pid, **kw: sent.append(pid))
    assert mgr.stop(claim_unmanaged=True) == {"running": True, "stopped": True}
    assert sent == []


def test_plain_stop_does_not_claim_an_unmanaged_engine(home, monkeypatch):
    """退出收摊、重启、复位走的 stop() 不认领:只在用户显式点停止时才动名下没有的引擎。"""
    mgr = em.EngineManager()

    def unexpected():
        pytest.fail("plain stop() must not claim an engine it never managed")

    _stub_unmanaged_home_engine(monkeypatch, mgr, found=_ONE_HOME_ENGINE)
    monkeypatch.setattr(em, "_engine_home_processes", unexpected)
    assert mgr.stop() == {"running": True, "stopped": True}


def test_failed_claim_keeps_identity_so_retry_does_not_reenumerate(home, monkeypatch):
    mgr = em.EngineManager()
    state = {"alive": True}
    sent, released = [], []

    def send_ctrl_c(pid, *, pid_created, **kwargs):
        sent.append((pid, pid_created))
        if len(sent) < 2:
            return False
        state["alive"] = False
        return True

    _stub_unmanaged_home_engine(monkeypatch, mgr, found=_ONE_HOME_ENGINE)
    monkeypatch.setattr(em, "_pid_alive", lambda pid, pid_created=None: state["alive"])
    monkeypatch.setattr(mgr, "is_healthy", lambda port=None, timeout=2.0: state["alive"])
    monkeypatch.setattr(em, "_windows_send_ctrl_c", send_ctrl_c)
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))

    assert mgr.stop(claim_unmanaged=True) == {"running": True, "stopped": False}
    assert sent == [(410, 111)]
    assert released == []
    assert (mgr._adopted_pid, mgr._adopted_created) == (410, 111)

    def unexpected():
        pytest.fail("retry must reuse the claimed identity instead of enumerating again")

    monkeypatch.setattr(em, "_engine_home_processes", unexpected)
    assert mgr.stop() == {"running": False, "stopped": True}
    assert sent == [(410, 111), (410, 111)]
    assert released == [True]


def test_stop_retains_adopted_engine_and_lock_after_graceful_timeout(home, monkeypatch):
    mgr = em.EngineManager()
    mgr._adopted_pid = 411
    mgr._adopted_created = 222
    mgr._running_port = 17001
    released = []
    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    monkeypatch.setattr(em, "os", os_stub)
    monkeypatch.setattr(em, "_pid_alive", lambda pid, created=None: True)
    monkeypatch.setattr(em, "_windows_send_ctrl_c", lambda pid, **kwargs: False)
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))
    monkeypatch.setattr(mgr, "is_healthy", lambda *a, **k: True)

    assert mgr.stop() == {"running": True, "stopped": False}
    assert released == []
    assert mgr._adopted_pid == 411
    assert mgr._adopted_created == 222
    assert mgr._running_port == 17001


def test_windows_managed_stop_retains_lock_while_descendant_survives_root(home, monkeypatch):
    mgr = em.EngineManager()
    proc = _WindowsManagedProc()
    mgr._proc = proc
    mgr._running_port = 17001
    alive = {411}
    released = []
    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    monkeypatch.setattr(em, "os", os_stub)
    monkeypatch.setattr(em, "STOP_TERM_WAIT_S", 0)
    monkeypatch.setattr(em, "_stop_engine_proc", _REAL_STOP_ENGINE_PROC)
    monkeypatch.setattr(em, "_pid_alive", lambda pid, created=None: pid in alive)
    monkeypatch.setattr(mgr, "is_healthy", lambda *a, **k: False)
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))

    def send(pid, *, descendant_identities, state, **kwargs):
        proc.stopped = True
        descendant_identities.append((411, 444))
        state["tree_bound"] = True
        state["broadcast"] = True
        return False

    monkeypatch.setattr(em, "_windows_send_ctrl_c", send)

    assert mgr.stop()["stopped"] is False
    assert proc._mystudio_pending_descendants == [(411, 444)]
    assert mgr._proc is proc
    assert released == []
    assert mgr.stop()["stopped"] is False
    assert mgr._proc is proc
    assert released == []
    alive.clear()
    assert mgr.stop()["stopped"] is True
    assert mgr._proc is None
    assert released == [True]


def test_windows_managed_stop_keeps_unbound_tree_fail_closed(home, monkeypatch):
    mgr = em.EngineManager()
    proc = _WindowsManagedProc()
    mgr._proc = proc
    mgr._running_port = 17001
    sent = []
    released = []
    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    monkeypatch.setattr(em, "os", os_stub)
    monkeypatch.setattr(em, "STOP_TERM_WAIT_S", 0)
    monkeypatch.setattr(em, "_stop_engine_proc", _REAL_STOP_ENGINE_PROC)
    monkeypatch.setattr(mgr, "is_healthy", lambda *a, **k: False)
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))

    def send(pid, *, state, **kwargs):
        sent.append(pid)
        proc.stopped = True
        return False

    monkeypatch.setattr(em, "_windows_send_ctrl_c", send)

    assert mgr.stop()["stopped"] is False
    assert proc._mystudio_stop_unresolved is True
    assert mgr.stop()["stopped"] is False
    assert sent == [410]
    assert mgr._proc is proc
    assert released == []


def test_windows_managed_stop_keeps_root_exited_without_tree_proof(home, monkeypatch):
    mgr = em.EngineManager()
    proc = _WindowsManagedProc()
    proc.stopped = True  # 根进程已退,但从未拿到子孙快照
    mgr._proc = proc
    mgr._running_port = 17001
    released = []
    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    monkeypatch.setattr(em, "os", os_stub)
    monkeypatch.setattr(em, "STOP_TERM_WAIT_S", 0)
    monkeypatch.setattr(em, "_stop_engine_proc", _REAL_STOP_ENGINE_PROC)
    monkeypatch.setattr(mgr, "is_healthy", lambda *a, **k: False)
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))
    monkeypatch.setattr(em, "_windows_send_ctrl_c",
                        lambda *a, **k: pytest.fail("根已退且无树证据时不得再盲发 Ctrl-C"))

    assert mgr.stop()["stopped"] is False
    assert proc._mystudio_tree_bound is False
    assert proc._mystudio_stop_unresolved is True
    assert mgr._proc is proc
    assert released == []


def test_windows_adopted_stop_retains_lock_while_descendant_survives_root(home, monkeypatch):
    mgr = em.EngineManager()
    mgr._adopted_pid = 410
    mgr._adopted_created = 111
    mgr._running_port = 17001
    alive = {410, 411}
    released = []
    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    monkeypatch.setattr(em, "os", os_stub)
    monkeypatch.setattr(em, "STOP_TERM_WAIT_S", 0)
    monkeypatch.setattr(em, "_pid_alive", lambda pid, created=None: pid in alive)
    monkeypatch.setattr(mgr, "is_healthy", lambda *a, **k: False)
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))

    def send(pid, *, descendant_identities, state, **kwargs):
        state["tree_bound"] = True
        state["broadcast"] = True
        if pid == 410:
            alive.remove(410)
            descendant_identities.append((411, 444))
        return False

    monkeypatch.setattr(em, "_windows_send_ctrl_c", send)

    assert mgr.stop()["stopped"] is False
    assert mgr._adopted_descendants == [(411, 444)]
    assert mgr._adopted_pid == 410
    assert released == []
    assert mgr.stop()["stopped"] is False
    assert mgr._adopted_pid == 410
    assert released == []
    alive.clear()
    assert mgr.stop()["stopped"] is True
    assert mgr._adopted_pid is None
    assert released == [True]


def test_failed_start_keeps_adopted_descendant_ownership(home, monkeypatch):
    mgr = em.EngineManager()
    mgr._adopted_pid = 410
    mgr._adopted_created = 111
    mgr._adopted_descendants = [(411, 444)]
    mgr._running_port = 17001
    released = []
    monkeypatch.setattr(em, "_pid_alive", lambda pid, created=None: pid == 411)
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))

    with pytest.raises(RuntimeError, match="manifest"):
        with mgr._start_attempt(1):
            raise RuntimeError("manifest write failed")
    assert mgr._adopted_pid == 410
    assert mgr._adopted_descendants == [(411, 444)]
    assert mgr._running_port == 17001
    assert released == []


def test_failed_start_keeps_retired_descendant_ownership(home, monkeypatch):
    mgr = em.EngineManager()
    mgr._retired_descendants = [(411, 444)]
    mgr._running_port = 17001
    released = []
    monkeypatch.setattr(em, "_pid_alive", lambda pid, created=None: pid == 411)
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))

    with pytest.raises(RuntimeError, match="manifest"):
        with mgr._start_attempt(1):
            raise RuntimeError("manifest write failed")
    assert mgr._retired_descendants == [(411, 444)]
    assert mgr._running_port == 17001
    assert released == []


def test_windows_orphan_retirement_persists_pending_descendants(home, monkeypatch):
    mgr = em.EngineManager()
    os_stub = SimpleNamespace(**vars(em.os))
    os_stub.name = "nt"
    monkeypatch.setattr(em, "os", os_stub)
    monkeypatch.setattr(em, "_port_listener_pids", lambda port: [410])
    monkeypatch.setattr(em, "_windows_process_created", lambda pid: 111)
    monkeypatch.setattr(em, "_pid_is_home_engine", lambda pid: True)

    def terminate(_pids, *, pid_created, state):
        assert pid_created == {410: 111}
        state.update({"pending": [(411, 444)], "unresolved": False})
        return False

    monkeypatch.setattr(em, "_terminate_pids", terminate)

    assert mgr._retire_orphan_engine(17001) is False
    assert mgr._retired_descendants == [(411, 444)]
    assert mgr._retired_stop_unresolved is False


def test_start_sync_propagates_my_nodes_safety_error(home, monkeypatch):
    mgr = em.EngineManager()
    spawned = []
    _stub_spawn_path(monkeypatch, mgr, lambda *args, **kwargs: spawned.append(True) or FakeProc())
    monkeypatch.setattr(pm, "my_nodes_drifted", lambda: True)

    def unsafe_sync():
        raise pm.MyNodesSafetyError("运行位不可含链接")

    monkeypatch.setattr(pm, "sync_my_nodes", unsafe_sync)

    with pytest.raises(pm.MyNodesSafetyError, match="运行位不可含链接"):
        mgr.start_sync()
    assert spawned == []
    assert mgr._proc is None


def test_restart_flow_still_works_after_stop_generation(home, monkeypatch):
    """restart()=stop()+start_sync():自身停止不误伤紧随的启动(代数捕获在 stop 之后)。"""
    mgr = em.EngineManager()
    spawn_count = {"n": 0}

    def popen(*_argv, **_kw):
        spawn_count["n"] += 1
        return FakeProc()

    _stub_spawn_path(monkeypatch, mgr, popen)

    result = mgr.restart()  # stop → sleep(1) → start_sync(from_guard=False)
    assert result["running"] is True
    assert spawn_count["n"] == 1


def test_user_stop_during_restart_delay_prevents_restart(home, monkeypatch):
    mgr = em.EngineManager()
    spawned = []
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: spawned.append(True) or FakeProc())
    monkeypatch.setattr(em.time, "sleep", lambda _: mgr.stop())
    with pytest.raises(em.EngineOpError, match="停止"):
        mgr.restart()
    assert spawned == []


def test_user_stop_during_restart_start_handoff_prevents_restart(home, monkeypatch):
    mgr = em.EngineManager()
    spawned = []
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: spawned.append(True) or FakeProc())
    monkeypatch.setattr(em.time, "sleep", lambda _: None)
    original_start = mgr.start_sync
    def stop_before_start(*args, **kwargs):
        mgr.stop()
        return original_start(*args, **kwargs)
    monkeypatch.setattr(mgr, "start_sync", stop_before_start)
    with pytest.raises(em.EngineOpError, match="停止"):
        mgr.restart()
    assert spawned == []


@pytest.mark.parametrize("fast_path", [False, True])
def test_successful_health_response_after_stop_does_not_commit_start(home, monkeypatch, fast_path):
    """A successful in-flight HTTP response must not resurrect a stopped generation."""
    mgr = em.EngineManager()
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: FakeProc())
    if fast_path:
        mgr._proc = FakeProc()
        mgr._running_port = 17001
    monkeypatch.setattr(em, "_stop_engine_proc", lambda proc: setattr(proc, "stopped", True))
    monkeypatch.setattr(mgr, "_enable_guard", lambda: setattr(mgr, "_guard_enabled", True))

    def health(port=None, timeout=2.0):
        if port is not None:
            mgr.stop()
            return True
        return False

    monkeypatch.setattr(mgr, "is_healthy", health)
    with pytest.raises(em.EngineOpError, match="停止"):
        mgr.start_sync()
    assert not mgr._guard_enabled
    assert not em.engine_lock_path().exists()


def test_stop_during_orphan_probe_cancels_adoption(home, monkeypatch):
    mgr = em.EngineManager()
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: FakeProc())
    monkeypatch.setattr(mgr, "_enable_guard", lambda: setattr(mgr, "_guard_enabled", True))

    def probe(port):
        mgr.stop()
        return True

    monkeypatch.setattr(mgr, "_orphan_is_comfyui", probe)
    with pytest.raises(em.EngineOpError, match="停止"):
        mgr.start_sync()
    assert mgr._running_port is None
    assert not mgr._guard_enabled
    assert not em.engine_lock_path().exists()


def test_stale_guard_does_not_adopt_after_stop(home, monkeypatch):
    mgr = em.EngineManager()
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: FakeProc())
    monkeypatch.setattr(mgr, "_orphan_is_comfyui", lambda port: True)
    with pytest.raises(em.EngineOpError, match="停止"):
        mgr.start_sync(from_guard=True)


def test_stop_during_node_count_does_not_commit_success(home, monkeypatch):
    mgr = em.EngineManager()
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: FakeProc())
    monkeypatch.setattr(em, "_stop_engine_proc", lambda proc: None)

    def node_count():
        mgr.stop()
        return 7

    monkeypatch.setattr(mgr, "node_count", node_count)
    with pytest.raises(em.EngineOpError, match="停止"):
        mgr.start_sync()


def test_start_waits_until_previous_stop_reaps_and_closes_its_log(home, monkeypatch):
    mgr = em.EngineManager()
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: FakeProc())
    mgr.start_sync()
    old_log = mgr._log_file
    reaping = threading.Event()
    release_reap = threading.Event()
    start_entered = threading.Event()
    errors = []

    def reap(proc):
        reaping.set()
        assert release_reap.wait(5), "test must release the fake process reap"
        proc.stopped = True

    monkeypatch.setattr(em, "_stop_engine_proc", reap)

    def stop():
        try:
            mgr.stop()
        except Exception as exc:
            errors.append(exc)

    def start():
        start_entered.set()
        try:
            mgr.start_sync()
        except Exception as exc:
            errors.append(exc)

    stopping = threading.Thread(target=stop)
    starting = threading.Thread(target=start)
    stopping.start()
    assert reaping.wait(5)
    starting.start()
    assert start_entered.wait(5)
    # The event timeout exercises the old implementation's complete second start;
    # the fixed implementation must wait for teardown to finish before spawning.
    starting.join(timeout=0.1)
    release_reap.set()
    stopping.join(timeout=5)
    starting.join(timeout=5)
    assert not stopping.is_alive() and not starting.is_alive()
    assert not errors
    assert old_log.closed
    assert mgr._log_file is not None and not mgr._log_file.closed
    assert em.engine_lock_path().exists(), "old stop must not release the new start's ownership"
    mgr._log_file.close()


def test_guard_restarts_preserve_circuit_breaker_history(home, monkeypatch):
    mgr = em.EngineManager()
    mgr._guard_enabled = True
    mgr._restart_times = [10.0, 20.0]
    class LiveGuard:
        def is_alive(self):
            return True
    mgr._guard_thread = LiveGuard()
    mgr._enable_guard()
    assert mgr._restart_times == [10.0, 20.0]


def test_failed_stop_retains_process_and_ownership_for_retry(home, monkeypatch):
    mgr = em.EngineManager()
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: FakeProc())
    mgr.start_sync()
    proc, log = mgr._proc, mgr._log_file
    killed = []
    monkeypatch.setattr(em, "_stop_engine_proc", lambda process: killed.append(process))
    assert mgr.stop()["stopped"] is False
    assert mgr._proc is proc
    assert mgr._running_port == 17001
    assert em.engine_lock_path().exists()
    assert not log.closed
    mgr.stop()
    assert killed == [proc, proc]
    log.close()


def test_start_queued_before_stop_does_not_start_after_stop(home, monkeypatch):
    mgr = em.EngineManager()
    spawn = []
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: spawn.append(True) or FakeProc())
    entered = threading.Event()
    allow_start = threading.Event()
    errors = []

    class QueuedStart:
        def __enter__(self):
            entered.set()
            assert allow_start.wait(5)
        def __exit__(self, *args):
            return False

    mgr._start_lock = QueuedStart()
    def start():
        try:
            mgr.start_sync()
        except Exception as exc:
            errors.append(exc)
    thread = threading.Thread(target=start)
    thread.start()
    assert entered.wait(5)
    mgr.stop()
    allow_start.set()
    thread.join(timeout=5)
    assert not thread.is_alive()
    assert errors and isinstance(errors[0], em.EngineOpError)
    assert "停止" in str(errors[0])
    assert spawn == []


def test_ensure_ready_rejects_health_response_from_stopped_generation(home, monkeypatch):
    mgr = em.EngineManager()
    mgr._proc = FakeProc()
    monkeypatch.setattr(em, "_stop_engine_proc", lambda proc: None)

    def health(port=None, timeout=2.0):
        if mgr._proc is not None:
            mgr._proc = None
            mgr.stop()
            return True
        return False

    monkeypatch.setattr(mgr, "is_healthy", health)
    with pytest.raises(em.EngineOpError, match="停止"):
        mgr.ensure_engine_ready()


def test_cancelled_health_wait_does_not_advance_stop_generation_again(home, monkeypatch):
    mgr = em.EngineManager()
    mgr._stop_generation = 3
    monkeypatch.setattr(mgr, "is_healthy", lambda *a, **k: False)
    with pytest.raises(em.EngineOpError, match="停止"):
        mgr._await_startup_health(17001, stop_generation=2)
    assert mgr._stop_generation == 3, "cleanup must not cancel starts requested after the user's stop"


def test_ensure_ready_does_not_restart_after_stop_during_failed_health(home, monkeypatch):
    mgr = em.EngineManager()
    mgr._proc = FakeProc()
    started = []
    def health():
        mgr._proc = None
        mgr._stop_generation += 1
        return False
    monkeypatch.setattr(mgr, "is_healthy", health)
    monkeypatch.setattr(mgr, "start_sync", lambda: started.append(True))
    with pytest.raises(em.EngineOpError, match="停止"):
        mgr.ensure_engine_ready()
    assert started == []


def test_explicit_start_restores_guard_after_failed_stop(home, monkeypatch):
    mgr = em.EngineManager()
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: FakeProc())
    monkeypatch.setattr(mgr, "_enable_guard", lambda: setattr(mgr, "_guard_enabled", True))
    mgr.start_sync()
    monkeypatch.setattr(em, "_stop_engine_proc", lambda proc: None)
    assert mgr.stop()["stopped"] is False
    assert mgr.start_sync()["running"] is True
    assert not mgr._stopping
    assert mgr._guard_enabled
    mgr._log_file.close()


def test_stop_during_ownership_probe_cancels_existing_start_request(home, monkeypatch):
    mgr = em.EngineManager()
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: FakeProc())
    def holder():
        mgr.stop()
        return None
    monkeypatch.setattr(em, "engine_lock_holder", holder)
    with pytest.raises(em.EngineOpError, match="停止"):
        mgr.start_sync()


def test_accepted_start_job_is_cancelled_before_worker_runs(home, monkeypatch):
    mgr = em.EngineManager()
    spawned, queued = [], []
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: spawned.append(True) or FakeProc())
    monkeypatch.setattr(em.jobs, "start", lambda job_id, target: queued.append((job_id, target)))
    mgr.start_job()
    mgr.stop()
    job_id, target = queued[0]
    with pytest.raises(em.EngineOpError, match="停止"):
        target(job_id)
    assert spawned == []


@pytest.mark.parametrize("replace", [False, True])
def test_old_health_response_cannot_authorize_dead_or_replaced_process(home, monkeypatch, replace):
    mgr = em.EngineManager()
    old = FakeProc()
    mgr._proc = old
    waited = []

    def health():
        old.stopped = True
        if replace:
            mgr._proc = FakeProc()
        return True

    def wait_for_current_start(**kwargs):
        waited.append(True)
        raise em.EngineOpError("当前进程尚未就绪")

    monkeypatch.setattr(mgr, "is_healthy", health)
    monkeypatch.setattr(mgr, "start_sync", wait_for_current_start)
    with pytest.raises(em.EngineOpError, match="尚未就绪"):
        mgr.ensure_engine_ready()
    assert waited == [True]


def test_restart_reports_failure_when_old_process_cannot_stop(home, monkeypatch):
    mgr = em.EngineManager()
    # 1231:停旧前的队列闸与存档(本例测停旧失败,闸与存档各自有单测)
    monkeypatch.setattr(mgr, "_retire_gate", lambda *a, **k: None)
    monkeypatch.setattr(mgr, "_preserve_history_before_restart", lambda *a, **k: None)
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: FakeProc())
    mgr.start_sync()
    proc = mgr._proc
    monkeypatch.setattr(em, "_stop_engine_proc", lambda _: None)
    monkeypatch.setattr(em.time, "sleep", lambda _: None)
    try:
        with pytest.raises(em.EngineOpError, match="停止"):
            mgr.restart()
        assert mgr._proc is proc
        assert not mgr._guard_enabled
    finally:
        mgr._log_file.close()


@pytest.mark.parametrize("fast_path", [False, True])
def test_start_rejects_health_response_when_process_dies(home, monkeypatch, fast_path):
    mgr = em.EngineManager()
    _stub_spawn_path(monkeypatch, mgr, lambda *a, **k: FakeProc())
    if fast_path:
        mgr._proc = FakeProc()
        mgr._running_port = 17001

    def health(port=None, timeout=2.0):
        mgr._proc.stopped = True
        return True

    monkeypatch.setattr(mgr, "is_healthy", health)
    with pytest.raises(em.EngineOpError, match="退出"):
        mgr.start_sync()
    assert mgr._proc is None


def test_windows_stop_retains_ledger_only_adoption_and_lock(home, monkeypatch):
    mgr = em.EngineManager()
    lock_path = em.engine_lock_path()
    lock_path.write_text(json.dumps({"pid": os.getpid()}), encoding="utf-8")
    mgr._running_port = 17001
    monkeypatch.setattr(em.os, "name", "nt")
    monkeypatch.setattr(mgr, "is_healthy", lambda *a, **k: True)
    released = []
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))

    assert mgr.stop() == {"running": True, "stopped": False}
    assert mgr._running_port == 17001
    assert released == []
    assert lock_path.exists()


def test_failed_start_keeps_live_adopted_engine_ownership(home, monkeypatch):
    mgr = em.EngineManager()
    lock_path = em.engine_lock_path()
    lock_path.write_text(json.dumps({"pid": os.getpid()}), encoding="utf-8")
    mgr._adopted_pid = 410
    mgr._adopted_created = 111
    mgr._running_port = 17001
    monkeypatch.setattr(em, "_pid_alive", lambda pid, created: True)
    released = []
    monkeypatch.setattr(em, "release_engine_lock", lambda: released.append(True))

    with pytest.raises(RuntimeError, match="manifest"):
        with mgr._start_attempt(1):
            raise RuntimeError("manifest write failed")
    assert mgr._adopted_pid == 410
    assert mgr._adopted_created == 111
    assert mgr._running_port == 17001
    assert released == []
    assert lock_path.exists()


def test_restart_does_not_claim_to_restart_adopted_external_process(home, monkeypatch):
    mgr = em.EngineManager()
    spawned, retired, signals = [], [], []
    _stub_spawn_path(monkeypatch, mgr, lambda *args, **kwargs: spawned.append(True) or FakeProc(),
                     bridge=False, token_mismatch=False)
    monkeypatch.setattr(mgr, "_orphan_is_comfyui", lambda _: True)
    monkeypatch.setattr(mgr, "_retire_orphan_engine", lambda *args, **kwargs: retired.append(args) or False)
    monkeypatch.setattr(em, "_signal_pid_group", lambda *args: signals.append(args))
    monkeypatch.setattr(em.time, "sleep", lambda _: None)
    assert mgr.start_sync()["adopted"] is True
    assert mgr._proc is None
    with pytest.raises(em.EngineOpError, match="接管|外部"):
        mgr.restart()
    assert retired == []
    assert signals == []
    assert spawned == []


@pytest.mark.parametrize("enumeration, listeners, terminated, expected_error", [
    ([], [424242], True, None),
    (None, [424242], True, "枚举不可用"),
    ([], [], True, "无法停止"),
    ([], [424242], False, "无法停止"),
])
def test_restart_of_bridge_orphan_requires_safe_retirement(
    home, monkeypatch, enumeration, listeners, terminated, expected_error,
):
    mgr = em.EngineManager()
    # 1231:停旧前的队列闸与存档(本例测停旧安全性与枚举不可用,闸与存档各自有单测)
    monkeypatch.setattr(mgr, "_retire_gate", lambda *a, **k: None)
    monkeypatch.setattr(mgr, "_preserve_history_before_restart", lambda *a, **k: None)
    events = []

    def popen(*args, **kwargs):
        events.append("spawn")
        return FakeProc()

    _stub_spawn_path(monkeypatch, mgr, popen, bridge=True, token_mismatch=False)
    monkeypatch.setattr(mgr, "_orphan_is_comfyui", lambda _: True)
    monkeypatch.setattr(em.time, "sleep", lambda _: None)
    assert mgr.start_sync()["adopted"] is True
    monkeypatch.setattr(em, "_engine_home_processes", lambda: enumeration)

    def listener_pids(port):
        assert port == 17001
        events.append("listeners")
        return listeners

    def terminate_pids(pids):
        assert pids == [424242]
        events.append("retire")
        return terminated

    monkeypatch.setattr(em, "_port_listener_pids", listener_pids)
    monkeypatch.setattr(em, "_terminate_pids", terminate_pids)
    if expected_error is not None:
        with pytest.raises(em.EngineOpError, match=expected_error):
            mgr.restart()
        expected_events = []
        if enumeration is not None:
            expected_events.append("listeners")
            if listeners:
                expected_events.append("retire")
        assert events == expected_events
        assert mgr._proc is None
    else:
        try:
            assert mgr.restart()["running"] is True
            assert events == ["listeners", "retire", "spawn"]
            assert isinstance(mgr._proc, FakeProc)
        finally:
            if mgr._log_file is not None:
                mgr._log_file.close()
