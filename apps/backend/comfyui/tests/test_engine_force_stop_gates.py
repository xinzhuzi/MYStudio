# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""1230 R4(用户裁定):「重启引擎」入口与带三道闸的强制停止(任务 12-27-win-engine-dead-cuda-unadoptable)。

实录:Windows 上引擎「在跑但不健康」(显卡上下文坏死,/system_stats 一律 500)时,「停旧再重启」
链路倒在停旧上——Windows 只发安全退出信号(Ctrl-C/Ctrl-Break)并如实回报,引擎退不掉;画布停在
「已就绪 [启动]」,界面没有一句说明,静默拉起两小时 146 次。

裁定落地:
· 强制停止只在三道闸同时成立时发生——①身份核实是自家引擎(沿用 _pid_is_home_engine + 创建时间,
  进程树沿用 _bind_tree 的绑定)②引擎当前不健康(health_reading)③队列空(/queue 拿得到且 running 与
  pending 都是 0,拿不到不算满足);且安全退出信号等过现有宽限期(STOP_TERM_WAIT_S)仍没退。
  任一闸不满足=行为与现在完全一样。本文件逐闸盖住「缺一即不强杀」。
  闸③只看队列、不看执行历史(1230 用户裁定放宽):实现时附加的「/history 也须为空」会在渲染中途
  显卡坏死时把「重启引擎」挡在最需要它的时刻——失败的那一单进了执行历史。历史不空或读不到都不拦强停。
· 「重启引擎」job:队列不空/读不到就拒绝(不碰引擎),停旧前先把执行历史存一份(正常停旧与停不掉
  回退强停两条路径都存;存不到不拦重启,但侧车日志与引擎日志里明说「执行历史没存下来」;历史为空
  不落空文件),停旧(停不掉且三闸齐才强停)→ 重启;失败给大白话,不给内部原文。
全部桩替身(伪造 kernel32、虚拟时钟、_get_json 按口分流),零网络零真实子进程零真杀;
Windows 分支在 Mac 上跑=os.name 打桩 + ctypes.WinDLL 打桩(照 test_engine_win_* 先例)。
"""
from __future__ import annotations

import ctypes
import json
import os
import re
import time
from datetime import datetime, timedelta, timezone
from http import HTTPStatus
from pathlib import Path
from types import SimpleNamespace
from urllib import error
from urllib.parse import urlparse

import pytest

from comfyui import engine_manager as em
from comfyui import manifest as cm
from comfyui.engine_manager import EngineManager, EngineOpError, jobs

PORT = 17000
BASE = f"http://127.0.0.1:{PORT}"
# 实录形状:21276=venv 启动器(枚举得到的自家实例),22324=它带起的真解释器(端口的监听者)
LAUNCHER, LAUNCHER_CREATED = 21276, 111
INTERP, INTERP_CREATED = 22324, 444
CREATED = {LAUNCHER: LAUNCHER_CREATED, INTERP: INTERP_CREATED}

EMPTY_QUEUE = {"queue_running": [], "queue_pending": []}
BUSY_QUEUE = {"queue_running": [[1, "p-1"]], "queue_pending": []}
EMPTY_HISTORY: dict = {}
# 渲染中途显卡坏死那一单:进了执行历史,status 是 error(重启 job 存档用例的样本,两条,各自完整)
HISTORY = {
    "p-1": {"prompt": [1, "p-1", "dag", {}, [], []],
            "outputs": {"9": {"gifs": [{"filename": "镜一.mp4", "subfolder": "", "type": "output"}]}},
            "status": {"status_str": "error", "completed": False,
                       "messages": [["execution_error", "CUDA error: unknown error", "Traceback…"]]}},
    "p-2": {"prompt": [2, "p-2", "dag", {"1": {"class_type": "KSampler"}}, [], []],
            "outputs": {"7": {"images": [{"filename": "镜二.png", "subfolder": "第1章", "type": "output"}]}},
            "status": {"status_str": "success", "completed": True, "messages": []}},
}
HEALTHY_STATS = {"system": {"os": "nt"}, "devices": []}
REFUSED = error.URLError(ConnectionRefusedError(111, "Connection refused"))
HISTORY_FILE_RE = re.compile(r"history-before-restart-\d{8}T\d{6}_\d{6}Z\.json")


class _Clock:
    """虚拟时钟:睡多久走多久(宽限期不真等)。"""

    def __init__(self) -> None:
        self.now = 1_000.0

    def monotonic(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += max(0.0, float(seconds))


def _http_error(url: str, code: int) -> error.HTTPError:
    return error.HTTPError(url, code, "Internal Server Error", {}, None)


def _raise_or_return(value):
    if isinstance(value, Exception):
        raise value
    return value


@pytest.fixture()
def as_windows(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(os, "name", "nt")


@pytest.fixture()
def clock(monkeypatch: pytest.MonkeyPatch) -> _Clock:
    clock = _Clock()
    monkeypatch.setattr(time, "monotonic", clock.monotonic)
    monkeypatch.setattr(time, "sleep", clock.sleep)
    return clock


class _World:
    """一台「在跑但不健康」的 Windows 引擎替身:口径可逐项拨动,每一项是一道闸。"""

    def __init__(self) -> None:
        self.alive: set[int] = {LAUNCHER, INTERP}
        self.stats: object = _http_error(f"{BASE}/system_stats", 500)  # 不健康
        self.queue: object = EMPTY_QUEUE
        self.history: object = EMPTY_HISTORY
        self.home_engine_pids: set[int] = {LAUNCHER}  # 只有启动器过得了自家乡土判据(真解释器是基础解释器)
        self.created: dict[int, int] = dict(CREATED)
        self.listeners: list[int] = [INTERP]
        self.tree_bound: bool = True
        self.signal_exits: bool = False  # True=收到安全退出信号后自己退了
        self.terminate_fails: set[int] = set()
        self.signals: list[dict] = []
        self.terminated: list[tuple[int, int]] = []
        self.probes: list[str] = []
        self.manager = EngineManager()

    def alive_pid(self, pid: int, pid_created: int | None = None) -> bool:
        if pid not in self.alive:
            return False
        return pid_created is None or pid_created == self.created.get(pid)

    def install(self, monkeypatch: pytest.MonkeyPatch, *, as_windows: bool = True) -> "_World":
        if as_windows:
            monkeypatch.setattr(os, "name", "nt")

        def get_json(url: str, timeout: float = 5.0):
            self.probes.append(urlparse(url).path.rsplit("/", 1)[-1])
            if "/system_stats" in url:
                return _raise_or_return(self.stats)
            if "/queue" in url:
                return _raise_or_return(self.queue)
            if "/history" in url:
                return _raise_or_return(self.history)
            raise AssertionError(f"意外的探测口: {url}")

        def bound_identities(pid: int, pid_created: int):
            if not self.tree_bound or self.created.get(pid) != pid_created:
                return None
            tree = {LAUNCHER: LAUNCHER_CREATED, INTERP: INTERP_CREATED}
            return tree if pid == LAUNCHER else {pid: pid_created}

        def send_ctrl_c(pid, wait_s=em.STOP_TERM_WAIT_S, *, pid_created=None, process_handle=None,
                        descendant_identities=None, state=None, **_kwargs):
            self.signals.append({"pid": pid, "wait_s": wait_s, "pid_created": pid_created})
            if state is None:
                state = {}
            if descendant_identities is not None and self.tree_bound:
                descendant_identities.append((INTERP, INTERP_CREATED))
            state["tree_bound"] = self.tree_bound
            if self.signal_exits:
                self.alive.discard(LAUNCHER)
                self.alive.discard(INTERP)
            if wait_s:
                time.sleep(float(wait_s))  # 发信方按宽限期等退出
            return self.signal_exits

        def terminate_identity(pid: int, pid_created: int) -> bool:
            self.terminated.append((pid, pid_created))
            if pid in self.terminate_fails:
                return False
            self.alive.discard(pid)
            return True

        monkeypatch.setattr(em, "_get_json", get_json)
        monkeypatch.setattr(em, "_windows_process_created",
                            lambda pid: self.created.get(pid) if pid in self.alive else None)
        monkeypatch.setattr(em, "_pid_alive", self.alive_pid)
        monkeypatch.setattr(em, "_pid_is_home_engine", lambda pid: pid in self.home_engine_pids)
        monkeypatch.setattr(em, "_port_listener_pids", lambda port: [p for p in self.listeners if p in self.alive])
        monkeypatch.setattr(em, "_windows_bound_identities", bound_identities)
        monkeypatch.setattr(em, "_windows_send_ctrl_c", send_ctrl_c)
        monkeypatch.setattr(em, "_windows_terminate_identity", terminate_identity)
        return self


# ── 纯函数:/queue 与 /history 的读数 ──────────────────────────────

class TestQueueReadings:
    def test_queue_counts_reads_running_and_pending(self):
        assert em._queue_counts(EMPTY_QUEUE) == (0, 0)
        assert em._queue_counts(BUSY_QUEUE) == (1, 0)
        assert em._queue_counts({"queue_running": [], "queue_pending": [[2, "p-2"], [3, "p-3"]]}) == (0, 2)

    @pytest.mark.parametrize("payload", [
        None, [], "x", {}, {"queue_running": []}, {"queue_running": None, "queue_pending": []},
        {"queue_running": [], "queue_pending": "[]"},
    ])
    def test_queue_counts_rejects_malformed_shapes(self, payload):
        assert em._queue_counts(payload) is None

    def test_history_count(self):
        assert em._history_count({}) == 0
        assert em._history_count({"p-1": {}, "p-2": {}}) == 2
        assert em._history_count({"History": {"p-1": {}}}) == 1  # 新版把清单裹在 History 键下
        assert em._history_count({"History": []}) is None
        assert em._history_count([]) is None
        assert em._history_count(None) is None


# ── 强制停止:三道闸 ────────────────────────────────────────────────

class TestForceRetireGates:
    def _retire(self, world: _World, *, port: int = PORT, roots=None, **kwargs) -> bool:
        return world.manager._force_retire_unhealthy(port, [INTERP, LAUNCHER] if roots is None else roots, **kwargs)

    def test_all_gates_held_signal_waited_then_tree_force_stopped(self, monkeypatch, clock):
        """三闸齐:先发安全退出信号并等满宽限期,仍没退才强停;只停绑定过的那棵树(后代先),之后口空。"""
        world = _World().install(monkeypatch)
        assert self._retire(world) is True
        assert [s["pid"] for s in world.signals] == [LAUNCHER], "只对核实过的自家根进程发信"
        assert world.signals[0]["wait_s"] == em.STOP_TERM_WAIT_S, "发信后按现有宽限期等退出"
        assert world.terminated == [(INTERP, INTERP_CREATED), (LAUNCHER, LAUNCHER_CREATED)], "后代先、根进程后"
        assert world.probes[:2] == ["system_stats", "queue"], "先过三道闸再动手(闸③只读 /queue)"
        assert world.probes[2:4] == ["system_stats", "queue"], "强停前把三道闸再核一遍"
        assert "history" not in world.probes, "闸③不看执行历史,全程不探 /history"
        assert world.alive == set()
        assert world.manager._force_stop_refusal is None

    # 闸②:引擎当前不健康
    def test_gate2_missing_healthy_engine_never_signaled_nor_killed(self, monkeypatch, clock):
        world = _World().install(monkeypatch)
        world.stats = HEALTHY_STATS
        assert self._retire(world) is False
        assert world.signals == [] and world.terminated == []
        assert world.alive == {LAUNCHER, INTERP}
        assert world.manager._force_stop_refusal == "not_unhealthy"

    def test_gate2_missing_engine_not_answering_is_not_unhealthy(self, monkeypatch, clock):
        """拒连=没在跑,不是「不健康」:不满足闸②。"""
        world = _World().install(monkeypatch)
        world.stats = REFUSED
        assert self._retire(world) is False
        assert world.signals == [] and world.terminated == []

    def test_gate2_missing_4xx_is_not_unhealthy(self, monkeypatch, clock):
        world = _World().install(monkeypatch)
        world.stats = _http_error(f"{BASE}/system_stats", 403)
        assert self._retire(world) is False
        assert world.terminated == []

    # 闸③:队列空(/queue 拿得到且 running 与 pending 都是 0;拿不到不算满足)
    @pytest.mark.parametrize("queue,refusal", [
        (BUSY_QUEUE, "queue_busy"),                        # 有任务在跑
        ({"queue_running": [], "queue_pending": [[9, "p-9"]]}, "queue_busy"),  # 有排队任务
        (REFUSED, "queue_unreadable"),                     # /queue 拿不到
        ({"queue_running": []}, "queue_unreadable"),       # /queue 形状不对=拿不到
    ])
    def test_gate3_missing_queue_not_provably_empty(self, monkeypatch, clock, queue, refusal):
        world = _World().install(monkeypatch)
        world.queue = queue
        world.history = HISTORY  # 队列闸不成立:不看历史,照旧拒
        assert self._retire(world) is False
        assert world.signals == [] and world.terminated == []
        assert world.alive == {LAUNCHER, INTERP}
        assert world.manager._force_stop_refusal == refusal
        assert "history" not in world.probes, "被拒在队列闸,没去读历史"

    # 闸③只看队列(1230 用户裁定放宽):执行历史不空、或读不到,都不拦强停
    @pytest.mark.parametrize("history", [
        HISTORY,                               # 执行历史不空(渲染中途显卡坏死,失败的那一单进了历史)
        {"History": {"p-1": {}}},              # 新版裹在 History 键下,同样不空
        REFUSED,                               # /history 拒连
        error.URLError(TimeoutError("timed out")),  # /history 超时
        [],                                    # /history 形状不对
    ])
    def test_gate3_reads_queue_only_history_never_blocks(self, monkeypatch, clock, history):
        """最需要重启的那一刻(队列空、历史里有失败的那一单)强停照常成立;闸③全程不探 /history。"""
        world = _World().install(monkeypatch)
        world.history = history
        assert self._retire(world) is True
        assert world.terminated == [(INTERP, INTERP_CREATED), (LAUNCHER, LAUNCHER_CREATED)]
        assert "history" not in world.probes, "执行历史不再是闸,连读都不读"
        assert world.manager._force_stop_refusal is None

    # 闸①:身份核实是自家引擎(沿用现有判据)
    def test_gate1_missing_root_fails_home_identity(self, monkeypatch, clock):
        world = _World().install(monkeypatch)
        world.home_engine_pids = set()  # 枚举→停旧之间命令行变了:复核不过
        assert self._retire(world) is False
        assert world.signals == [] and world.terminated == []
        assert world.manager._force_stop_refusal == "identity_unverified"

    def test_gate1_missing_root_creation_time_unreadable(self, monkeypatch, clock):
        world = _World().install(monkeypatch)
        world.created = {INTERP: INTERP_CREATED}  # 根进程创建时间读不出=绑不了身份
        assert self._retire(world) is False
        assert world.terminated == []

    def test_gate1_missing_port_holder_outside_verified_tree(self, monkeypatch, clock):
        """口的监听者不是已核实那棵树里的进程(别家程序占着口):不发信、不强停。"""
        world = _World().install(monkeypatch)
        world.listeners = [INTERP, 999]  # 999 不在绑定树里
        world.alive.add(999)
        assert self._retire(world) is False
        assert world.signals == [] and world.terminated == []
        assert world.alive == {LAUNCHER, INTERP, 999}
        assert world.manager._force_stop_refusal == "port_holder_unbound"

    def test_gate1_missing_port_holder_unknown(self, monkeypatch, clock):
        """查不到口的占用进程(netstat 不可用等):看不清就不动手。"""
        world = _World().install(monkeypatch)
        world.listeners = []
        assert self._retire(world) is False
        assert world.signals == [] and world.terminated == []

    def test_gate1_missing_tree_not_bound_by_existing_binder(self, monkeypatch, clock):
        """现有绑定器(_bind_tree)绑不上树(树证据不足):拿不到可强停的身份清单,不动手。"""
        world = _World().install(monkeypatch)
        world.tree_bound = False
        assert self._retire(world) is False
        assert world.signals == [] and world.terminated == []
        assert world.manager._force_stop_refusal == "tree_unbound"

    def test_gate1_self_pid_and_own_managed_pid_never_targets(self, monkeypatch, clock):
        world = _World().install(monkeypatch)
        world.home_engine_pids = {LAUNCHER, INTERP, os.getpid()}
        world.alive.add(os.getpid())
        world.created[os.getpid()] = 7
        assert self._retire(world, roots=[os.getpid()]) is False
        assert world.signals == []
        assert os.getpid() not in {pid for pid, _ in world.terminated}

    def test_owned_engine_pid_is_exempt_unless_explicitly_allowed(self, monkeypatch, clock):
        """名下自持的引擎默认不在强停名单(既有豁免纪律);只有重启 job 明示 allow_owned 才算目标。"""
        world = _World().install(monkeypatch)
        world.manager._proc = SimpleNamespace(pid=INTERP, poll=lambda: None)
        world.home_engine_pids = {LAUNCHER, INTERP}
        assert self._retire(world, roots=[INTERP]) is False
        assert world.signals == [] and world.terminated == []
        assert self._retire(world, roots=[INTERP], allow_owned=True) is True
        assert [s["pid"] for s in world.signals] == [INTERP]

    # 宽限与复核
    def test_root_inside_another_verified_tree_is_not_signaled_twice(self, monkeypatch, clock):
        """启动器与真解释器都过得了身份判据时:解释器已在启动器的绑定树里,只对启动器发一次信、
        等一次宽限(不叠成两个宽限期)。"""
        world = _World().install(monkeypatch)
        world.home_engine_pids = {LAUNCHER, INTERP}
        started = time.monotonic()
        assert self._retire(world) is True
        assert [s["pid"] for s in world.signals] == [LAUNCHER]
        assert time.monotonic() - started < 2 * em.STOP_TERM_WAIT_S

    def test_exited_during_grace_no_force_needed(self, monkeypatch, clock):
        world = _World().install(monkeypatch)
        world.signal_exits = True
        assert self._retire(world) is True
        assert world.terminated == [], "自己退了就不强停"

    def test_waits_full_grace_even_when_signal_cannot_be_delivered(self, monkeypatch, clock):
        """安全退出信号发不出去(发信方立即返回):仍等满现有宽限期再强停,不抢跑。"""
        world = _World().install(monkeypatch)
        original_send = em._windows_send_ctrl_c

        def send_no_wait(pid, wait_s=em.STOP_TERM_WAIT_S, **kwargs):
            assert original_send(pid, 0, **kwargs) is False  # 不等、没退
            return False

        monkeypatch.setattr(em, "_windows_send_ctrl_c", send_no_wait)
        force_at: list[float] = []
        original_terminate = em._windows_terminate_identity

        def terminate(pid, pid_created):
            force_at.append(time.monotonic())
            return original_terminate(pid, pid_created)

        monkeypatch.setattr(em, "_windows_terminate_identity", terminate)
        started = time.monotonic()
        assert self._retire(world) is True
        assert force_at and force_at[0] - started >= em.STOP_TERM_WAIT_S, "强停发生在宽限期之后"

    def test_engine_recovers_during_grace_not_force_stopped(self, monkeypatch, clock):
        """等宽限期间引擎恢复健康:强停前复核不通过,不动手。"""
        world = _World().install(monkeypatch)
        original_send = em._windows_send_ctrl_c

        def recover(pid, wait_s=em.STOP_TERM_WAIT_S, **kwargs):
            result = original_send(pid, wait_s, **kwargs)
            world.stats = HEALTHY_STATS
            return result

        monkeypatch.setattr(em, "_windows_send_ctrl_c", recover)
        assert self._retire(world) is False
        assert world.terminated == [] and world.alive == {LAUNCHER, INTERP}
        assert world.manager._force_stop_refusal == "not_unhealthy"

    def test_queue_fills_up_during_grace_not_force_stopped(self, monkeypatch, clock):
        world = _World().install(monkeypatch)
        original_send = em._windows_send_ctrl_c

        def someone_submits(pid, wait_s=em.STOP_TERM_WAIT_S, **kwargs):
            result = original_send(pid, wait_s, **kwargs)
            world.queue = BUSY_QUEUE
            return result

        monkeypatch.setattr(em, "_windows_send_ctrl_c", someone_submits)
        assert self._retire(world) is False
        assert world.terminated == []
        assert world.manager._force_stop_refusal == "queue_busy"

    def test_terminate_refused_on_identity_change_reports_failure(self, monkeypatch, clock):
        world = _World().install(monkeypatch)
        world.terminate_fails = {INTERP}
        assert self._retire(world) is False
        assert world.terminated == [(INTERP, INTERP_CREATED), (LAUNCHER, LAUNCHER_CREATED)]
        assert world.manager._force_stop_refusal == "still_alive"

    def test_port_still_held_after_force_reports_failure(self, monkeypatch, clock):
        world = _World().install(monkeypatch)
        original = em._windows_terminate_identity

        def terminate(pid, pid_created):
            original(pid, pid_created)
            world.alive.add(999)  # 强停的瞬间别家进程占了口(不在树里)
            world.listeners = [999]
            return True

        monkeypatch.setattr(em, "_windows_terminate_identity", terminate)
        assert self._retire(world) is False
        assert world.manager._force_stop_refusal == "port_still_held"

    def test_port_zero_never_passes_unhealthy_gate(self, monkeypatch, clock):
        """未绑口的实例读不到健康状态:闸②不满足。"""
        world = _World().install(monkeypatch)
        assert self._retire(world, port=0) is False
        assert world.signals == [] and world.terminated == []

    def test_off_windows_never_force_stops(self, monkeypatch, clock):
        """非 Windows:停旧本就带 SIGKILL 升级,三道闸不接入,恒不强停。"""
        world = _World().install(monkeypatch, as_windows=False)
        monkeypatch.setattr(os, "name", "posix")
        assert self._retire(world) is False
        assert world.signals == [] and world.terminated == []
        assert world.probes == []


# ── 停旧再重启链路的薄壳 _retire_orphan_for_restart:停旧失败后的回退 ────────

class _LegacyRetireHarness:
    """让既有 Windows 停旧(身份复核→Ctrl-C/Break→等宽限)按需要成功或失败。"""

    def __init__(self, monkeypatch: pytest.MonkeyPatch, *, legacy_ok: bool, listener_is_home: bool = True):
        monkeypatch.setattr(os, "name", "nt")
        self.legacy_calls: list[list[int]] = []
        self.force_calls: list[tuple[int, list[int]]] = []
        self.home = {LAUNCHER} | ({INTERP} if listener_is_home else set())
        monkeypatch.setattr(em, "_port_listener_pids", lambda port: [INTERP])
        monkeypatch.setattr(em, "_pid_is_home_engine", lambda pid: pid in self.home)
        monkeypatch.setattr(em, "_windows_process_created", lambda pid: CREATED.get(pid))
        monkeypatch.setattr(em, "_pid_alive", lambda pid, pid_created=None: pid in CREATED)

        def terminate_pids(pids, *, pid_created=None, state=None):
            self.legacy_calls.append(list(pids))
            state = {} if state is None else state
            state["pending"] = [] if legacy_ok else [(pid, CREATED[pid]) for pid in pids]
            state["unresolved"] = False
            return legacy_ok

        monkeypatch.setattr(em, "_terminate_pids", terminate_pids)
        monkeypatch.setattr(EngineManager, "_retry_retired_descendants", lambda self: True)
        self.manager = EngineManager()
        self.force_result = True

        def force(self_, port, roots, **_kwargs):
            self.force_calls.append((port, list(roots)))
            return self.force_result

        monkeypatch.setattr(EngineManager, "_force_retire_unhealthy", force)


class TestRetireOrphanFallbackHook:
    def test_legacy_succeeds_no_gate_probes_no_force(self, monkeypatch):
        h = _LegacyRetireHarness(monkeypatch, legacy_ok=True)
        assert h.manager._retire_orphan_for_restart(PORT, extra_pids=[LAUNCHER]) is True
        assert h.force_calls == [], "既有停旧成功=行为与现在完全一样,不碰三道闸"

    def test_legacy_fails_then_gated_force_runs_with_listener_and_enumerated_pids(self, monkeypatch):
        """实录形态乙:身份复核过、Ctrl-C 等不到退出 → 回退到三道闸;成功后清掉待回收名单。"""
        h = _LegacyRetireHarness(monkeypatch, legacy_ok=False)
        assert h.manager._retire_orphan_for_restart(PORT, extra_pids=[LAUNCHER]) is True
        assert h.legacy_calls == [[LAUNCHER, INTERP]]
        assert h.force_calls == [(PORT, [LAUNCHER, INTERP])], "根候选=监听者+枚举 pid,逐个过现有身份判据"
        assert h.manager._retired_descendants == [] and h.manager._retired_stop_unresolved is False

    def test_legacy_fails_on_listener_identity_still_reaches_gated_force(self, monkeypatch):
        """实录形态甲:监听者(真解释器)过不了乡土判据,既有停旧一发信号都没发 → 同样走到三道闸。"""
        h = _LegacyRetireHarness(monkeypatch, legacy_ok=False, listener_is_home=False)
        assert h.manager._retire_orphan_for_restart(PORT, extra_pids=[LAUNCHER]) is True
        assert h.legacy_calls == []
        assert h.force_calls == [(PORT, [LAUNCHER, INTERP])]

    def test_legacy_calls_engine_with_its_original_argument_shape(self, monkeypatch):
        """薄壳调既有停旧的参数形态与原先逐字一致(既有用例按 (port) / (port, extra_pids=[…]) 记调用)。"""
        h = _LegacyRetireHarness(monkeypatch, legacy_ok=True)
        calls: list[tuple] = []
        original = EngineManager._retire_orphan_engine

        def record(self_, port, **kwargs):
            calls.append((port, tuple(sorted(kwargs.items()))))
            return original(self_, port, **kwargs)

        monkeypatch.setattr(EngineManager, "_retire_orphan_engine", record)
        assert h.manager._retire_orphan_for_restart(17001) is True
        assert h.manager._retire_orphan_for_restart(17005, extra_pids=[7, 8]) is True
        assert calls == [(17001, ()), (17005, (("extra_pids", [7, 8]),))]

    def test_gated_force_refuses_result_stays_failure_and_keeps_legacy_state(self, monkeypatch):
        h = _LegacyRetireHarness(monkeypatch, legacy_ok=False)
        h.force_result = False
        assert h.manager._retire_orphan_for_restart(PORT, extra_pids=[LAUNCHER]) is False
        assert h.force_calls == [(PORT, [LAUNCHER, INTERP])]
        assert h.manager._retired_descendants == [(LAUNCHER, LAUNCHER_CREATED), (INTERP, INTERP_CREATED)]

    def test_unattended_convergence_path_never_falls_back(self, monkeypatch):
        """守卫节拍/快路径的额外实例收敛照旧直调 _retire_orphan_engine:停旧失败如实回报,不碰三道闸。"""
        h = _LegacyRetireHarness(monkeypatch, legacy_ok=False)
        assert h.manager._retire_orphan_engine(PORT, extra_pids=[LAUNCHER]) is False
        assert h.force_calls == []

    def test_own_managed_pid_exempt_from_force_roots(self, monkeypatch):
        h = _LegacyRetireHarness(monkeypatch, legacy_ok=False)
        h.manager._proc = SimpleNamespace(pid=LAUNCHER, poll=lambda: None)
        assert h.manager._retire_orphan_for_restart(PORT, extra_pids=[LAUNCHER]) is True
        assert h.force_calls == [(PORT, [INTERP])], "自持存活的引擎不在强停名单(既有豁免纪律)"

    def test_posix_branch_never_calls_gated_force(self, monkeypatch):
        """非 Windows:停旧照旧走 _terminate_pids(SIGTERM→SIGKILL 既有升级),三道闸不接入。"""
        monkeypatch.setattr(os, "name", "posix")
        monkeypatch.setattr(em, "_port_listener_pids", lambda port: [INTERP])
        monkeypatch.setattr(em, "_pid_is_home_engine", lambda pid: True)
        monkeypatch.setattr(em, "_pid_alive", lambda pid, pid_created=None: True)
        terminated: list[list[int]] = []
        monkeypatch.setattr(em, "_terminate_pids", lambda pids: terminated.append(list(pids)) or True)
        force_calls: list[object] = []
        monkeypatch.setattr(EngineManager, "_force_retire_unhealthy",
                            lambda self_, port, roots, **_k: force_calls.append((port, roots)) or True)
        assert EngineManager()._retire_orphan_for_restart(PORT, extra_pids=[LAUNCHER]) is True
        assert terminated == [[LAUNCHER, INTERP]] and force_calls == []


# ── 强停原语:TerminateProcess 前按句柄复核创建时间 ─────────────────

class _Kernel32:
    """伪造 kernel32:句柄=1000+pid;WaitForSingleObject 按存活表回答(wait_results 为强制应答队列)。
    各出口必须是普通函数(不能是绑定方法):被测代码会往 kernel32.OpenProcess.argtypes 这类属性上赋值。"""

    def __init__(self, *, created=CREATED, alive=None, open_ok=True, wait_results=()) -> None:
        self.created = dict(created)
        self.alive = set(alive if alive is not None else created)
        self.open_ok = open_ok
        self.wait_results = list(wait_results)
        self.opened: list[tuple[int, int]] = []
        self.closed: list[int] = []
        self.terminated: list[tuple[int, int]] = []
        kernel = self

        def open_process(access, inherit, pid):
            kernel.opened.append((access, pid))
            return 1000 + pid if (kernel.open_ok and pid in kernel.created) else None

        def close_handle(handle):
            kernel.closed.append(handle)
            return 1

        def wait_for_single_object(handle, milliseconds):
            if kernel.wait_results:
                return kernel.wait_results.pop(0)
            return 0 if (handle - 1000) not in kernel.alive else 258

        def get_process_times(handle, creation, exit_time, kernel_time, user_time):
            value = kernel.created.get(handle - 1000)
            if value is None:
                return 0
            for pointer, part in ((creation, value), (exit_time, 1), (kernel_time, 2), (user_time, 3)):
                target = getattr(pointer, "_obj", None)
                if target is None:
                    raise OSError("exception: access violation writing 0x0000000000000000")
                target.dwHighDateTime = part >> 32
                target.dwLowDateTime = part & 0xFFFFFFFF
            return 1

        def terminate_process(handle, exit_code):
            kernel.terminated.append((handle - 1000, exit_code))
            kernel.alive.discard(handle - 1000)
            return 1

        self.OpenProcess = open_process
        self.CloseHandle = close_handle
        self.WaitForSingleObject = wait_for_single_object
        self.GetProcessTimes = get_process_times
        self.TerminateProcess = terminate_process


def _install_kernel32(monkeypatch: pytest.MonkeyPatch, kernel) -> None:
    monkeypatch.setattr(ctypes, "WinDLL", lambda *_args, **_kwargs: kernel, raising=False)


class TestTerminateIdentity:
    def test_terminates_with_terminate_access_and_closes_handle(self, monkeypatch, as_windows):
        kernel = _Kernel32()
        _install_kernel32(monkeypatch, kernel)
        assert em._windows_terminate_identity(LAUNCHER, LAUNCHER_CREATED) is True
        assert kernel.opened[0][0] & 0x0001, "须带 PROCESS_TERMINATE 权限"
        assert kernel.terminated == [(LAUNCHER, 1)]
        assert kernel.closed and LAUNCHER + 1000 in kernel.closed

    def test_refuses_when_creation_time_on_handle_differs(self, monkeypatch, as_windows):
        """pid 被别的进程复用:句柄上的创建时间对不上=绝不 TerminateProcess。"""
        kernel = _Kernel32()
        _install_kernel32(monkeypatch, kernel)
        assert em._windows_terminate_identity(LAUNCHER, LAUNCHER_CREATED + 1) is False
        assert kernel.terminated == [] and kernel.closed == [LAUNCHER + 1000]

    def test_reports_false_when_process_cannot_be_opened(self, monkeypatch, as_windows):
        kernel = _Kernel32(open_ok=False)
        _install_kernel32(monkeypatch, kernel)
        assert em._windows_terminate_identity(LAUNCHER, LAUNCHER_CREATED) is False
        assert kernel.terminated == []

    def test_reports_false_when_it_does_not_exit_in_time(self, monkeypatch, as_windows):
        kernel = _Kernel32(wait_results=(258, 258))
        _install_kernel32(monkeypatch, kernel)
        assert em._windows_terminate_identity(LAUNCHER, LAUNCHER_CREATED) is False

    def test_already_exited_process_counts_as_stopped(self, monkeypatch, as_windows):
        kernel = _Kernel32(alive=set())
        _install_kernel32(monkeypatch, kernel)
        assert em._windows_terminate_identity(LAUNCHER, LAUNCHER_CREATED) is True
        assert kernel.terminated == []

    @pytest.mark.parametrize("pid", [0, -1, None, "7"])
    def test_rejects_non_positive_or_non_integer_pids(self, monkeypatch, as_windows, pid):
        kernel = _Kernel32()
        _install_kernel32(monkeypatch, kernel)
        assert em._windows_terminate_identity(pid, LAUNCHER_CREATED) is False  # type: ignore[arg-type]
        assert kernel.opened == []

    def test_refuses_without_creation_time(self, monkeypatch, as_windows):
        kernel = _Kernel32()
        _install_kernel32(monkeypatch, kernel)
        assert em._windows_terminate_identity(LAUNCHER, None) is False
        assert kernel.opened == []

    def test_off_windows_refuses(self, monkeypatch):
        kernel = _Kernel32()
        _install_kernel32(monkeypatch, kernel)
        monkeypatch.setattr(os, "name", "posix")
        assert em._windows_terminate_identity(LAUNCHER, LAUNCHER_CREATED) is False
        assert kernel.opened == []


# ── 全链:真发信代码(_signal_from_helper / _bind_tree)+ 伪造 kernel32 + 虚拟时钟 ──

class _TreeKernel32(_Kernel32):
    """启动器 410 → 真解释器 411(控制台在 411 那一层);记下控制台事件广播与进程快照。"""

    def __init__(self) -> None:
        super().__init__(created={410: 111, 411: 444})
        self.events: list[tuple[int, int]] = []
        self.snapshots = 0
        kernel = self
        rows = ((410, 420), (411, 410))
        cursor = [-1]

        def fill(entry):
            if cursor[0] >= len(rows):
                return 0
            entry._obj.th32ProcessID = rows[cursor[0]][0]
            entry._obj.th32ParentProcessID = rows[cursor[0]][1]
            return 1

        def process_first(handle, entry):
            cursor[0] = 0
            return fill(entry)

        def process_next(handle, entry):
            cursor[0] += 1
            return fill(entry)

        def generate_console_ctrl_event(event, group):
            kernel.events.append((event, group))
            return 1

        def create_snapshot(flags, pid):
            kernel.snapshots += 1
            return 2000

        self.AttachConsole = lambda pid: 1
        self.FreeConsole = lambda: 1
        self.GenerateConsoleCtrlEvent = generate_console_ctrl_event
        self.CreateToolhelp32Snapshot = create_snapshot
        self.Process32FirstW = process_first
        self.Process32NextW = process_next


def _full_chain(monkeypatch: pytest.MonkeyPatch, kernel: _TreeKernel32) -> tuple[list[dict], EngineManager]:
    _install_kernel32(monkeypatch, kernel)
    monkeypatch.setattr(os, "name", "nt")
    monkeypatch.setattr(ctypes, "get_last_error", lambda: 18, raising=False)
    broadcasts: list[dict] = []

    def runner(source, payload):
        broadcasts.append(payload)
        return {"generated": True}, 0

    monkeypatch.setattr(em, "_run_windows_signal_helper", runner)
    monkeypatch.setattr(em, "_pid_is_home_engine", lambda pid: pid == 410)
    monkeypatch.setattr(em, "_port_listener_pids", lambda port: [411] if 411 in kernel.alive else [])
    probes = iter([
        _http_error("http://127.0.0.1:41000/system_stats", 500), EMPTY_QUEUE,  # 三道闸(闸③只读 /queue)
        _http_error("http://127.0.0.1:41000/system_stats", 500), EMPTY_QUEUE,  # 强停前复核
    ])
    monkeypatch.setattr(em, "_get_json", lambda url, timeout=5.0: _raise_or_return(next(probes)))
    return broadcasts, EngineManager()


def test_full_windows_chain_signals_waits_then_force_stops_the_bound_tree(monkeypatch, clock):
    """真发信代码在环:Ctrl-C →(等)→ Ctrl-Break →(等满宽限期)仍活着 → 按 _bind_tree 绑定的
    身份逐个 TerminateProcess(后代先);全程身份=创建时间。"""
    kernel = _TreeKernel32()
    broadcasts, manager = _full_chain(monkeypatch, kernel)
    assert manager._force_retire_unhealthy(41000, [411, 410]) is True
    assert [(b["event"], b["candidates"]) for b in broadcasts] == [
        (0, [410, 411]), (1, [410, 411])], "先 Ctrl-C 再 Ctrl-Break,候选=根进程及其绑定的后代"
    assert kernel.terminated == [(411, 1), (410, 1)], "后代先、启动器后"
    assert kernel.alive == set()
    assert clock.now - 1_000.0 >= em.STOP_TERM_WAIT_S, "等满现有宽限期才强停"
    opened = {1000 + pid for _access, pid in kernel.opened}
    assert opened and opened <= set(kernel.closed), "开过的进程句柄全部关掉"


def test_bind_only_helper_verifies_tree_without_broadcasting(monkeypatch, clock):
    """只核对不发信的那一步:走现有 _bind_tree,返回根+后代的 (pid, 创建时间);根身份变了=None。"""
    kernel = _TreeKernel32()
    _install_kernel32(monkeypatch, kernel)
    monkeypatch.setattr(os, "name", "nt")
    monkeypatch.setattr(ctypes, "get_last_error", lambda: 18, raising=False)
    broadcasts: list[dict] = []
    monkeypatch.setattr(em, "_run_windows_signal_helper",
                        lambda source, payload: (broadcasts.append(payload) or {"generated": True}, 0)[1])
    assert em._windows_bound_identities(410, 111) == {410: 111, 411: 444}
    assert em._windows_bound_identities(410, 999) is None
    assert em._windows_bound_identities(411, 444) == {411: 444}
    assert broadcasts == [], "不发任何控制台事件"


# ── 「重启引擎」job 与路由 ──────────────────────────────────────────

def _plant_installed_engine(tmp_path, monkeypatch, port: int = PORT) -> None:
    home = tmp_path / "comfyui"
    monkeypatch.setenv("MYSTUDIO_COMFYUI_HOME", str(home))
    cm.mutate_manifest(lambda m: m.update({"engine": {"version": "v0.9.2", "port": port}}))
    src = cm.engine_source_dir()
    src.mkdir(parents=True, exist_ok=True)
    (src / "main.py").write_text("print('engine')\n", encoding="utf-8")


@pytest.fixture()
def restart_rig(tmp_path, monkeypatch):
    """重启 job 的替身盘:队列读数、执行历史、停旧、强停、start_sync 都可拨;job 跑完即收。

    _get_json 一律打桩(只认 /history,默认空历史):重启 job 停旧前会读一次执行历史,不打桩就会真连本机口。
    """
    _plant_installed_engine(tmp_path, monkeypatch)
    rig = SimpleNamespace(home=tmp_path / "comfyui", queue={"state": "empty", "running": 0, "pending": 0},
                          history=EMPTY_HISTORY, history_probes=[], stopped=True,
                          force_calls=[], stop_calls=0, starts=[], start_error=None, boom=None,
                          queue_ports=[])
    manager = EngineManager()

    def queue_state(port):
        rig.queue_ports.append(port)
        return dict(rig.queue)

    def get_json(url: str, timeout: float = 5.0):
        if urlparse(url).path == "/history":
            rig.history_probes.append(url)
            return _raise_or_return(rig.history)
        raise AssertionError(f"意外的探测口: {url}")

    def stop(*, claim_unmanaged=False):
        rig.stop_calls += 1
        return 100 + rig.stop_calls, rig.stopped

    def force(port, roots, **kwargs):
        rig.force_calls.append((port, list(roots), kwargs))
        return True

    def start_sync(progress=None, from_guard=False, *, expected_generation=None, allow_adoption=True):
        rig.starts.append({"expected_generation": expected_generation, "allow_adoption": allow_adoption})
        if rig.boom:
            raise rig.boom
        if rig.start_error:
            raise rig.start_error
        return {"running": True, "port": PORT}

    monkeypatch.setattr(manager, "_queue_state", queue_state)
    monkeypatch.setattr(em, "_get_json", get_json)
    monkeypatch.setattr(manager, "_stop_managed_process", stop)
    monkeypatch.setattr(manager, "_force_retire_unhealthy", force)
    monkeypatch.setattr(manager, "start_sync", start_sync)
    rig.manager = manager
    return rig


def _run_job(rig) -> dict:
    job_id = rig.manager.restart_job()
    job = jobs.get(job_id)
    for _ in range(500):  # jobs.start 起线程,这里等它落地(替身盘不真等,毫秒级)
        if job is not None and job["status"] != "running":
            break
        time.sleep(0.01)
        job = jobs.get(job_id)
    assert job is not None and job["status"] != "running"
    return job


def _history_files(rig) -> list[Path]:
    """引擎家 logs 目录里落下的执行历史存档(按文件名排序;目录不在=没有)。
    只认 .json 结尾的正式件:存档是整份写完才换上正式名,写一半的 .partial 不算存下了。"""
    logs = rig.home / "logs"
    return sorted(p for p in logs.glob("history-before-restart-*.json") if p.is_file()) if logs.is_dir() else []


def _engine_log_text(rig) -> str:
    """引擎日志(<引擎家>/logs/engine.log)的全文;文件不在=空串。"""
    path = rig.home / "logs" / "engine.log"
    return path.read_text(encoding="utf-8") if path.is_file() else ""


def _arm_unstoppable_owned_engine(rig, monkeypatch) -> None:
    """名下那台停不掉的 Windows 引擎:停旧如实回报没停掉,回退强停(桩)成功后才收摊成功。"""
    # os.name 打桩成 nt 后 pathlib 新建实例会炸(同「绑运行口」那条注释的道理),引擎日志路径改由
    # 这里钉死(改 os.name 之前先拼好 PosixPath):仍是「引擎家/logs/engine.log」,存档落它的同级。
    engine_log = rig.home / "logs" / "engine.log"
    monkeypatch.setattr(cm, "engine_log_path", lambda: engine_log)
    monkeypatch.setattr(os, "name", "nt")
    rig.stopped = False
    rig.manager._running_port = PORT  # 绑运行口:os.name=nt 下不再走 pathlib 读账本
    rig.manager._proc = SimpleNamespace(pid=LAUNCHER, poll=lambda: None)
    monkeypatch.setattr(em, "_windows_process_created", lambda pid: LAUNCHER_CREATED)
    monkeypatch.setattr(em, "_pid_alive", lambda pid, pid_created=None: True)

    def force(port, roots, **kwargs):
        rig.force_calls.append((port, list(roots), kwargs))
        rig.stopped = True  # 强停成功后再停一次=收摊成功
        return True

    monkeypatch.setattr(rig.manager, "_force_retire_unhealthy", force)


class TestRestartJob:
    def test_job_kind_and_dedup(self, restart_rig):
        rig = restart_rig
        monkey_manager = rig.manager

        def slow(job_id):
            time.sleep(0.3)  # 让第二次 restart_job 撞上「在跑」
            jobs.update(job_id, result={"message": "ok"})

        monkey_manager._restart_job = slow
        first = monkey_manager.restart_job()
        again = monkey_manager.restart_job()
        assert first == again, "同一类别在跑的 job 复用(照 start_job 的去重口径)"
        job = jobs.get(first)
        assert job["kind"] == "engine-restart"
        assert job["message"] == "正在重启 ComfyUI 引擎…"
        for _ in range(500):
            if jobs.get(first)["status"] != "running":
                break
            time.sleep(0.01)
        assert jobs.get(first)["status"] == "complete"

    @pytest.mark.parametrize("queue,expected", [
        ({"state": "busy", "running": 1, "pending": 0}, "先处理队列里的任务再重启"),
        ({"state": "busy", "running": 0, "pending": 2}, "先处理队列里的任务再重启"),
        ({"state": "unknown", "running": None, "pending": None}, "读不到引擎队列"),
    ])
    def test_queue_not_provably_empty_refuses_before_touching_engine(self, restart_rig, queue, expected):
        rig = restart_rig
        rig.queue = queue
        job = _run_job(rig)
        assert job["status"] == "error"
        assert expected in job["error"] and "内部错误" not in job["error"]
        assert rig.queue_ports == [PORT]
        assert rig.stop_calls == 0 and rig.starts == [] and rig.force_calls == [], "不碰引擎"
        assert rig.history_probes == [], "队列闸就拒了:引擎不被停,执行历史不必存,也不去读"

    def test_queue_empty_stops_then_starts_via_normal_start_chain(self, restart_rig):
        rig = restart_rig
        job = _run_job(rig)
        assert job["status"] == "complete", job
        assert rig.stop_calls == 1
        assert rig.starts == [{"expected_generation": 101, "allow_adoption": True}], "停旧的代数带进启动"
        assert job["result"]["message"] == "ComfyUI 引擎已重启" and job["result"]["port"] == PORT
        assert rig.force_calls == [], "停旧成功就不碰三道闸"

    def test_owned_engine_that_will_not_stop_is_force_stopped_via_gates_then_restarted(self, restart_rig, monkeypatch):
        """名下那台停不掉(Windows 只发安全退出信号):经三道闸强停后再收摊一次,再启动。"""
        rig = restart_rig
        monkeypatch.setattr(os, "name", "nt")
        rig.stopped = False
        rig.manager._running_port = PORT  # 绑运行口:os.name=nt 下不再走 pathlib 读账本
        rig.manager._proc = SimpleNamespace(pid=LAUNCHER, poll=lambda: None)
        rig.manager._adopted_pid = INTERP
        rig.manager._adopted_created = INTERP_CREATED
        rig.manager._retired_descendants = [(4242, 9)]
        monkeypatch.setattr(em, "_windows_process_created", lambda pid: {LAUNCHER: LAUNCHER_CREATED}.get(pid))
        monkeypatch.setattr(em, "_pid_alive", lambda pid, pid_created=None: True)

        def force(port, roots, **kwargs):
            rig.force_calls.append((port, list(roots), kwargs))
            rig.stopped = True  # 强停成功后再停一次=收摊成功
            return True

        monkeypatch.setattr(rig.manager, "_force_retire_unhealthy", force)
        job = _run_job(rig)
        assert job["status"] == "complete", job
        assert rig.force_calls == [(PORT, [LAUNCHER, INTERP, 4242], {"allow_owned": True})], "名下登记的引擎进程逐个过闸"
        assert rig.stop_calls == 2
        assert rig.starts == [{"expected_generation": 102, "allow_adoption": True}]

    def test_owned_engine_stop_refused_off_windows_reports_without_force(self, restart_rig, monkeypatch):
        rig = restart_rig
        monkeypatch.setattr(os, "name", "posix")
        rig.stopped = False
        rig.manager._proc = SimpleNamespace(pid=LAUNCHER, poll=lambda: None)
        job = _run_job(rig)
        assert job["status"] == "error"
        assert "引擎进程未能停止" in job["error"]
        assert rig.force_calls == [] and rig.starts == []

    def test_force_gate_refusal_explains_why_in_plain_language(self, restart_rig, monkeypatch):
        rig = restart_rig
        monkeypatch.setattr(os, "name", "nt")
        rig.stopped = False
        rig.manager._running_port = PORT
        rig.manager._proc = SimpleNamespace(pid=LAUNCHER, poll=lambda: None)
        monkeypatch.setattr(em, "_windows_process_created", lambda pid: LAUNCHER_CREATED)
        monkeypatch.setattr(em, "_pid_alive", lambda pid, pid_created=None: True)

        def refuse(port, roots, **kwargs):
            rig.force_calls.append((port, list(roots), kwargs))
            rig.manager._force_stop_refusal = "queue_busy"
            return False

        monkeypatch.setattr(rig.manager, "_force_retire_unhealthy", refuse)
        job = _run_job(rig)
        assert job["status"] == "error"
        assert rig.force_calls == [(PORT, [LAUNCHER], {"allow_owned": True})]
        assert "引擎进程未能停止" in job["error"]
        assert "引擎队列不空" in job["error"], "为什么没强停要说人话"
        assert rig.starts == []

    def test_unexpected_exception_yields_friendly_message_not_internal_text(self, restart_rig, capsys):
        rig = restart_rig
        rig.boom = RuntimeError("Traceback (most recent call last): secret /internal/path.py")
        job = _run_job(rig)
        assert job["status"] == "error"
        assert job["error"] == em.ENGINE_RESTART_FAILED_MESSAGE
        assert "内部错误" not in job["error"] and "Traceback" not in job["error"] and "/internal/path" not in job["error"]
        assert "Traceback (most recent call last)" in capsys.readouterr().out, "细节只进侧车日志"

    def test_engine_op_error_keeps_its_plain_language_message(self, restart_rig):
        rig = restart_rig
        rig.start_error = EngineOpError("端口 17000 的漫影 ComfyUI 实例未过收编门且无法停止;请手动关闭该 ComfyUI 进程后重试")
        job = _run_job(rig)
        assert job["status"] == "error"
        assert job["error"].startswith("端口 17000") and "内部错误" not in job["error"]


# ── 「重启引擎」job 停旧前存档执行历史(1230 用户裁定:闸③只看队列,执行历史改为保全)──

class TestRestartJobHistoryArchive:
    def test_history_archived_whole_before_stopping_engine(self, restart_rig, monkeypatch, capsys):
        """正常停旧这条路径:停旧之前把 GET /history 的完整应答存进引擎家 logs——整份(不带
        max_items,不是最近一条)、内容与引擎应答逐项一致、文件名带 UTC 时间戳。"""
        rig = restart_rig
        rig.history = HISTORY
        files_at_stop: list[list[str]] = []
        legacy_stop = rig.manager._stop_managed_process

        def stop(**kwargs):
            files_at_stop.append([p.name for p in _history_files(rig)])
            return legacy_stop(**kwargs)

        monkeypatch.setattr(rig.manager, "_stop_managed_process", stop)
        job = _run_job(rig)
        assert job["status"] == "complete", job
        assert rig.history_probes == [f"{BASE}/history"], "读的是不带 max_items 的完整执行历史"
        files = _history_files(rig)
        assert len(files) == 1, "落一个存档文件"
        assert HISTORY_FILE_RE.fullmatch(files[0].name), f"文件名带 UTC 时间戳: {files[0].name}"
        stamped = datetime.strptime(files[0].name, "history-before-restart-%Y%m%dT%H%M%S_%fZ.json").replace(
            tzinfo=timezone.utc)
        assert abs(datetime.now(timezone.utc) - stamped) < timedelta(minutes=5), "时间戳是 UTC,不是本地时间"
        assert json.loads(files[0].read_text(encoding="utf-8")) == HISTORY, "内容完整:与引擎应答逐项一致"
        assert files_at_stop == [[files[0].name]], "存档落在停旧之前(停旧时文件已在盘上)"
        sidecar = capsys.readouterr().out
        assert "执行历史没存下来" not in sidecar and str(files[0]) in sidecar, "侧车日志记下存档落在了哪"

    def test_history_archived_before_force_stop_fallback(self, restart_rig, monkeypatch):
        """停不掉回退强停这条路径同样先存档:强停动手之前文件已在盘上;一次重启只存一份。"""
        rig = restart_rig
        _arm_unstoppable_owned_engine(rig, monkeypatch)
        rig.history = HISTORY
        files_at_force: list[list[str]] = []
        legacy_force = rig.manager._force_retire_unhealthy

        def force(port, roots, **kwargs):
            files_at_force.append([p.name for p in _history_files(rig)])
            return legacy_force(port, roots, **kwargs)

        monkeypatch.setattr(rig.manager, "_force_retire_unhealthy", force)
        job = _run_job(rig)
        assert job["status"] == "complete", job
        assert len(rig.force_calls) == 1 and rig.stop_calls == 2, "走的是回退强停"
        files = _history_files(rig)
        assert len(files) == 1 and files_at_force == [[files[0].name]], "强停之前存档已在盘上,且只存一份"
        assert json.loads(files[0].read_text(encoding="utf-8")) == HISTORY, "内容完整"

    @pytest.mark.parametrize("failure", [
        error.URLError(TimeoutError("timed out")),  # 超时
        _http_error(f"{BASE}/history", 500),        # 接口报错
        REFUSED,                                    # 拒连
        json.JSONDecodeError("Expecting value", "doc", 0),  # 应答不是 JSON
    ])
    def test_unreadable_history_does_not_block_restart_but_is_logged(self, restart_rig, capsys, failure):
        """读不到执行历史(超时/报错/拒连):不拦重启;侧车日志与引擎日志里都明说「执行历史没存下来」。"""
        rig = restart_rig
        rig.history = failure
        job = _run_job(rig)
        assert job["status"] == "complete", job
        assert rig.stop_calls == 1 and rig.starts, "照常停旧、照常重启"
        assert _history_files(rig) == [], "读不到不落文件"
        assert "执行历史没存下来" in capsys.readouterr().out, "侧车日志明说"
        assert "执行历史没存下来" in _engine_log_text(rig), "引擎日志里明说"

    @pytest.mark.parametrize("blocker", [
        "logs_dir_is_a_file",   # 引擎家的 logs 目录被一个同名文件占着
        "log_path_unavailable",  # 连引擎日志的路径都定不下来(engine_log_path 自己抛)
    ])
    def test_history_archive_write_failure_does_not_block_restart_but_is_logged(
            self, restart_rig, capsys, monkeypatch, blocker):
        """写盘失败:不拦重启、不抛;侧车日志明说「执行历史没存下来」,引擎日志也写不进时再说一声。"""
        rig = restart_rig
        rig.history = HISTORY
        if blocker == "logs_dir_is_a_file":
            (rig.home / "logs").write_text("占位", encoding="utf-8")
        else:
            def no_log_path():
                raise NotImplementedError("probe: log path unavailable")

            monkeypatch.setattr(cm, "engine_log_path", no_log_path)
        job = _run_job(rig)
        assert job["status"] == "complete", job
        assert rig.stop_calls == 1 and rig.starts, "照常停旧、照常重启"
        sidecar = capsys.readouterr().out
        assert "执行历史没存下来" in sidecar
        assert "引擎日志追加失败" in sidecar, "引擎日志也写不进时照旧不抛,只在侧车日志里说一声"
        assert _history_files(rig) == []

    def test_empty_history_writes_no_file(self, restart_rig, capsys):
        """执行历史为空(本次启动后没执行过任务):不落空文件,也不算「没存下来」。"""
        rig = restart_rig  # 替身盘默认 /history = {}
        job = _run_job(rig)
        assert job["status"] == "complete", job
        assert rig.history_probes == [f"{BASE}/history"], "照旧读一遍,读完才知道是空的"
        assert _history_files(rig) == [], "历史为空不落空文件"
        assert "执行历史没存下来" not in capsys.readouterr().out, "空不是存不到"

    def test_unrecognized_history_shape_is_stored_as_is(self, restart_rig, capsys):
        """应答形状认不出(数不出条数)不等于空:能拿到就原样存,别当成空历史放过。"""
        rig = restart_rig
        rig.history = {"History": []}  # 裹在 History 键下、清单却不是对象:数不出条数
        job = _run_job(rig)
        assert job["status"] == "complete", job
        files = _history_files(rig)
        assert len(files) == 1 and json.loads(files[0].read_text(encoding="utf-8")) == {"History": []}
        assert "执行历史没存下来" not in capsys.readouterr().out


class TestRestartRoute:
    def test_post_restart_returns_job_id(self, monkeypatch):
        from image_gen import server

        class _Handler(server.Handler):
            def __init__(self) -> None:
                self.response = None

            def _send_json(self, payload, status: HTTPStatus = HTTPStatus.OK) -> None:
                self.response = (payload, status)

        fake = SimpleNamespace(restart_job=lambda: "job-restart-1")
        monkeypatch.setattr(em, "engine_manager", lambda: fake)
        handler = _Handler()
        handler._comfy("POST", "/comfy/engine/restart", {}, {})
        assert handler.response == ({"jobId": "job-restart-1"}, HTTPStatus.OK)


# ── status:不健康时附带队列读数(给界面决定「重启引擎」能不能点)─────

class TestStatusQueueState:
    def _status(self, tmp_path, monkeypatch, queue) -> dict:
        _plant_installed_engine(tmp_path, monkeypatch)
        probes = iter([_http_error(f"{BASE}/system_stats", 500), queue])
        monkeypatch.setattr(em, "_get_json", lambda url, timeout=5.0: _raise_or_return(next(probes)))
        return EngineManager().status()

    def test_unhealthy_with_empty_queue(self, tmp_path, monkeypatch):
        status = self._status(tmp_path, monkeypatch, EMPTY_QUEUE)
        assert status["state"] == "unhealthy"
        assert status["queueState"] == "empty"

    def test_unhealthy_with_busy_queue(self, tmp_path, monkeypatch):
        assert self._status(tmp_path, monkeypatch, BUSY_QUEUE)["queueState"] == "busy"

    def test_unhealthy_with_unreadable_queue_reads_unknown(self, tmp_path, monkeypatch):
        """队列读不到按「不空」处理(保守):界面不给点。"""
        assert self._status(tmp_path, monkeypatch, error.URLError(TimeoutError()))["queueState"] == "unknown"

    def test_stopped_status_has_no_queue_state_and_no_queue_probe(self, tmp_path, monkeypatch):
        _plant_installed_engine(tmp_path, monkeypatch)
        probes: list[str] = []

        def get_json(url, timeout=5.0):
            probes.append(urlparse(url).path)
            raise REFUSED

        monkeypatch.setattr(em, "_get_json", get_json)
        status = EngineManager().status()
        assert status["state"] == "stopped" and status["queueState"] is None
        assert probes == ["/system_stats"], "只在不健康时多发一发 /queue"


def test_queue_state_pure_reading(tmp_path, monkeypatch):
    _plant_installed_engine(tmp_path, monkeypatch)
    probes = iter([EMPTY_QUEUE, BUSY_QUEUE, {"queue_running": []}, REFUSED])
    monkeypatch.setattr(em, "_get_json", lambda url, timeout=5.0: _raise_or_return(next(probes)))
    manager = EngineManager()
    assert manager._queue_state(PORT) == {"state": "empty", "running": 0, "pending": 0}
    assert manager._queue_state(PORT) == {"state": "busy", "running": 1, "pending": 0}
    assert manager._queue_state(PORT) == {"state": "unknown", "running": None, "pending": None}
    assert manager._queue_state(PORT) == {"state": "unknown", "running": None, "pending": None}
    assert manager._queue_state(None) == {"state": "unknown", "running": None, "pending": None}
