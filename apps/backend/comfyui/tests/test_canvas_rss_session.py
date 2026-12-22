"""canvas_rss_session 单测(1221 画布重挂 RSS 测量会话·切片 B):派发口封住。

测量会话由唯一的环境变量 MYSTUDIO_CANVAS_RSS_SESSION_DIR 开启,只在监督器拉起的
诊断版应用进程上设置,不设即常规模式。本文件先落「派发口」一组:
  会话中:execute._http_json 与 comfyui_bridge._http_json 对「POST 且 url 去尾
          斜杠后以 /prompt 结尾」的调用不发任何网络请求,直接抛各自模块的既有
          错误类型;GET /prompt(只读队列计数)与其他路由照常到引擎;
  不在会话(变量缺席或为空串):两个 _http_json 的行为与改前相同。
另单测模块自己的两件公共的事:会话变量的读取、「POST 且以 /prompt 结尾」的判别式。

再加引擎管理器在会话里的四件事(管理器用假体,拉起路径零真进程、零真拷贝;夹具写法沿用
test_engine_start_serialization.py 的 home):
  拒绝外来引擎:名下没有存活的子进程时,枚举到自家实例、或账本口有引擎应答,start_sync 直接
      报错,不收编、不停旧;名下有存活子进程的照旧走快路径;不在会话时收编行为与改前相同;
  只许守卫拉起:「只许守卫」期间(置位函数由测试直接调,单次 TERM 在下一片才接上)非守卫的
      start_sync 在取启动锁之前被拒;守卫的照常;新一代验封通过之前仍拒,通过之后恢复放行;
  逐代验封:健康之后监听进程集合恰为自持 pid、封口状态路由 intact 且 remaining=0,任一不成立
      回收刚拉的引擎再报错;同一进程句柄只记首条 engine-sealed,其后只记 engine-reverified;
  会话中不收敛:守卫节拍与快路径都不枚举、不停别人的实例,记一条回执后返回。
再加单次 TERM、信箱线程与清理回执(握手第 5 步;计划 5.1、5.2、9.2):
  前置核对:term-once 必须带 beginSeq;renderer-events.jsonl 里必须有同号的 remount-armed,它之后没有
      作废记录,离武装截止还有 60 秒以上——任一不成立写 term-refused,不发信号;
  单次 TERM:名下引擎活着、不在停机、监听进程集合恰为它、封口完好、出生身份读得到,才对子进程句柄
      恰好发一次 SIGTERM(不打进程组、不升级 KILL、不走常规停机),回执依次 term-sent、engine-exited,
      退出码等于 wait 的返回值;每代只许一次;超时不补杀;
  信箱:会话线程每 250 毫秒读 commands.jsonl,只认 seq 递增的整行;坏行与未知操作只记 command-refused,
      线程不退出;begin-remount 与 sample 是主进程的命令,略过不写回执;
  清理回执:_shutdown_sequence 在会话中写出 engine-shutdown {engineStopped, events} 并让会话线程收工;
      run 在会话变量存在时才起会话线程(早于 SSH 启动钩子),会话外不起、不写。
网络函数全部打桩(request.urlopen 只记调用、回假应答),零真进程、零真引擎;出生身份探测在发信号的
用例里打桩,另有一条在 macOS 上对本进程真读一次(只读,不起进程)。
"""
from __future__ import annotations

import io
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
import types
from unittest.mock import Mock, patch
from urllib import error, request

import pytest
from comfyui import canvas_rss_session
from comfyui import engine_manager as em
from comfyui import execute as comfy_execute
from comfyui import manifest as cm
from comfyui import plugin_manager as pm
from comfyui.engine_manager import EngineOpError
from engines.image_engine import comfyui_bridge, qwen21, qwen21_sheet
from image_gen import server as image_server
from image_gen.pipeline import PipelineError

_SESSION_VAR = "MYSTUDIO_CANVAS_RSS_SESSION_DIR"
_SESSION_DIR = "/tmp/canvas-rss-session"
_ENGINE = "http://127.0.0.1:17001"

# 两个派发口:被测函数与它各自的既有错误类型
_HTTP_JSON_SITES = (
    pytest.param(comfy_execute._http_json, EngineOpError, id="execute"),
    pytest.param(comfyui_bridge._http_json, PipelineError, id="comfyui_bridge"),
)


class _FakeResponse:
    """urlopen 返回的假应答(上下文管理器 + read)。"""

    def __init__(self, body: dict):
        self._body = json.dumps(body).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False

    def read(self) -> bytes:
        return self._body


class _HttpRecorder:
    """request.urlopen 的假体:记下每次调用的方法与地址,回预设应答或抛预设异常。"""

    def __init__(self):
        self.calls: list[tuple[str, str]] = []
        self.reply: dict = {"prompt_id": "pid-1", "node_errors": []}
        self.raise_on_call: Exception | None = None

    def __call__(self, req, timeout=None, *_args, **_kwargs):
        self.calls.append((req.get_method().upper(), req.full_url))
        if self.raise_on_call is not None:
            raise self.raise_on_call
        return _FakeResponse(self.reply)


def _http_error(url: str, code: int, body: dict) -> error.HTTPError:
    return error.HTTPError(url, code, "err", None, io.BytesIO(json.dumps(body).encode("utf-8")))


@pytest.fixture(autouse=True)
def _no_session_inherited_from_shell(monkeypatch):
    """环境里若带着会话变量(例如在测量会话里跑测试),先摘掉;用例各自显式设置。"""
    monkeypatch.delenv(_SESSION_VAR, raising=False)


@pytest.fixture(autouse=True)
def http(monkeypatch) -> _HttpRecorder:
    """整文件零真网络:两个模块都在调用时取 request.urlopen,记调用即可断言去没去引擎。"""
    recorder = _HttpRecorder()
    monkeypatch.setattr(request, "urlopen", recorder)
    return recorder


@pytest.fixture(autouse=True)
def _no_real_process_or_socket(monkeypatch):
    """整文件零真进程、零真套接字:引擎管理器的 Popen、lsof、ps 一律要打桩,漏桩即刻报错。"""
    def forbid(operation):
        def unexpected(*args, **kwargs):
            pytest.fail(f"漏了打桩,真的要起 {operation}")
        return unexpected

    monkeypatch.setattr(subprocess, "Popen", forbid("子进程(subprocess.Popen)"))
    monkeypatch.setattr(em.socket, "socket", forbid("套接字(socket.socket)"))


class TestDispatchSealedInSession:
    """会话变量在场:两个派发口对「POST 且以 /prompt 结尾」不发网络请求。"""

    @pytest.mark.parametrize("method", ["POST", "post"])
    @pytest.mark.parametrize("path", ["/prompt", "/prompt/", "/api/prompt"])
    @pytest.mark.parametrize("http_json,error_type", _HTTP_JSON_SITES)
    def test_post_to_prompt_is_refused_before_any_network_call(
        self, monkeypatch, http, http_json, error_type, path, method
    ):
        monkeypatch.setenv(_SESSION_VAR, _SESSION_DIR)
        with pytest.raises(error_type) as caught:
            http_json(method, f"{_ENGINE}{path}", {"prompt": {}, "client_id": "c1"}, timeout=30)
        assert str(caught.value)
        assert http.calls == []

    def test_bridge_refusal_carries_the_sealed_code(self, monkeypatch, http):
        monkeypatch.setenv(_SESSION_VAR, _SESSION_DIR)
        with pytest.raises(PipelineError) as caught:
            comfyui_bridge._http_json("POST", f"{_ENGINE}/prompt", {"prompt": {}}, timeout=20)
        assert caught.value.code == "canvas-rss-sealed"
        assert http.calls == []

    @pytest.mark.parametrize("path", ["/prompt", "/api/prompt"])
    @pytest.mark.parametrize("http_json,_error_type", _HTTP_JSON_SITES)
    def test_get_to_prompt_still_reaches_the_engine(self, monkeypatch, http, http_json, _error_type, path):
        """GET /prompt 是只读的队列计数,不是提交,不封。"""
        monkeypatch.setenv(_SESSION_VAR, _SESSION_DIR)
        queue = {"queue_running": [], "queue_pending": []}
        http.reply = queue
        assert http_json("GET", f"{_ENGINE}{path}") == queue
        assert http.calls == [("GET", f"{_ENGINE}{path}")]

    @pytest.mark.parametrize("http_json,_error_type", _HTTP_JSON_SITES)
    def test_post_to_other_routes_still_reaches_the_engine(self, monkeypatch, http, http_json, _error_type):
        """按 ID 取消、释放显存这类 POST 不是提交,不封。"""
        monkeypatch.setenv(_SESSION_VAR, _SESSION_DIR)
        for path in ("/api/jobs/pid-1/cancel", "/free"):
            http_json("POST", f"{_ENGINE}{path}", {}, timeout=5)
        assert http.calls == [
            ("POST", f"{_ENGINE}/api/jobs/pid-1/cancel"),
            ("POST", f"{_ENGINE}/free"),
        ]


class TestDispatchUnchangedWithoutSession:
    """会话变量缺席(或为空串):两个派发口的行为与改前相同。"""

    @pytest.mark.parametrize("raw", [None, ""], ids=["absent", "empty"])
    @pytest.mark.parametrize("http_json,_error_type", _HTTP_JSON_SITES)
    def test_post_to_prompt_reaches_the_engine(self, monkeypatch, http, http_json, _error_type, raw):
        if raw is not None:
            monkeypatch.setenv(_SESSION_VAR, raw)
        url = f"{_ENGINE}/prompt"
        assert http_json("POST", url, {"prompt": {}, "client_id": "c1"}, timeout=30) == http.reply
        assert http.calls == [("POST", url)]

    @pytest.mark.parametrize("http_json,_error_type", _HTTP_JSON_SITES)
    def test_prompt_400_body_is_passed_through_as_before(self, monkeypatch, http, http_json, _error_type):
        """/prompt 400 = 节点校验失败,JSON 体透传给上层翻译(封口的判别式与这一句相同)。"""
        rejected = {"node_errors": {"6": {"errors": [{"message": "必填项缺失"}]}}}
        http.raise_on_call = _http_error(f"{_ENGINE}/prompt", 400, rejected)
        assert http_json("POST", f"{_ENGINE}/prompt", {"prompt": {}}, timeout=30) == rejected
        assert http.calls == [("POST", f"{_ENGINE}/prompt")]

    @pytest.mark.parametrize("http_json,_error_type", _HTTP_JSON_SITES)
    def test_get_still_reaches_the_engine(self, monkeypatch, http, http_json, _error_type):
        assert http_json("GET", f"{_ENGINE}/system_stats") == http.reply
        assert http.calls == [("GET", f"{_ENGINE}/system_stats")]

    def test_connection_failure_keeps_execute_error_type(self, monkeypatch, http):
        http.raise_on_call = error.URLError("connection refused")
        with pytest.raises(EngineOpError):
            comfy_execute._http_json("POST", f"{_ENGINE}/prompt", {"prompt": {}}, timeout=30)
        assert http.calls == [("POST", f"{_ENGINE}/prompt")]

    def test_connection_failure_keeps_bridge_unreachable_code(self, monkeypatch, http):
        http.raise_on_call = error.URLError("connection refused")
        with pytest.raises(PipelineError) as caught:
            comfyui_bridge._http_json("POST", f"{_ENGINE}/prompt", {"prompt": {}}, timeout=20)
        assert caught.value.code == "bridge-unreachable"
        assert http.calls == [("POST", f"{_ENGINE}/prompt")]


def test_every_prompt_submission_goes_through_the_two_sealed_helpers():
    """四处提交调用(execute、桥、qwen21、设定卡 B 线)全走这两个 _http_json,封口才盖得住。"""
    assert comfy_execute._http_json is not comfyui_bridge._http_json
    assert qwen21._http_json is comfyui_bridge._http_json
    assert qwen21_sheet._http_json is comfyui_bridge._http_json


class TestSessionDir:
    """会话变量的读取:缺席或空串 = 不在会话;在场 = 原样返回会话目录。"""

    def test_absent_variable_means_no_session(self):
        assert canvas_rss_session.session_dir() is None

    def test_empty_variable_means_no_session(self, monkeypatch):
        monkeypatch.setenv(_SESSION_VAR, "")
        assert canvas_rss_session.session_dir() is None

    def test_set_variable_is_returned_as_is(self, monkeypatch):
        monkeypatch.setenv(_SESSION_VAR, _SESSION_DIR)
        assert canvas_rss_session.session_dir() == _SESSION_DIR


class TestIsPromptSubmit:
    """「POST 且以 /prompt 结尾」的判别式,与两个 _http_json 里 /prompt 400 透传那一句同式。"""

    @pytest.mark.parametrize("method,path,expected", [
        ("POST", "/prompt", True),
        ("post", "/prompt", True),
        ("POST", "/prompt/", True),
        ("POST", "/api/prompt", True),
        ("GET", "/prompt", False),
        ("POST", "/api/jobs/pid-1/cancel", False),
        ("POST", "/upload/image", False),
        ("POST", "/prompting", False),
    ])
    def test_matches_the_discriminant_shared_by_both_http_json(self, method, path, expected):
        assert canvas_rss_session.is_prompt_submit(method, f"{_ENGINE}{path}") is expected


class TestDispatchSealed:
    """派发口封住 = 在测量会话里,且这次调用是向 /prompt 提交;两条缺一不封。"""

    def test_needs_both_session_and_prompt_submit(self, monkeypatch):
        monkeypatch.delenv(_SESSION_VAR, raising=False)
        assert canvas_rss_session.dispatch_sealed("POST", f"{_ENGINE}/prompt") is False
        monkeypatch.setenv(_SESSION_VAR, _SESSION_DIR)
        assert canvas_rss_session.dispatch_sealed("GET", f"{_ENGINE}/prompt") is False
        assert canvas_rss_session.dispatch_sealed("POST", f"{_ENGINE}/api/jobs/pid-1/cancel") is False
        assert canvas_rss_session.dispatch_sealed("POST", f"{_ENGINE}/prompt") is True


# ── 引擎管理器在会话里的四件事 ──────────────────────────────────────────

_FAKE_PID = 5001  # 自持引擎替身的 pid
_SEAL_URL = f"{_ENGINE}/my-nodes/canvas-rss/seal"
_HOME_EXTRA = {"pid": 61399, "port": 17005, "args": "venv/bin/python main.py --port 17005"}
_SEALED = {"intact": True, "remaining": 0}


class _Proc:
    """自持引擎替身:活着、带 pid;stopped 置位后 poll 回 0(停机桩的「已回收」)。"""

    def __init__(self, pid=_FAKE_PID):
        self.pid = pid
        self.stopped = False

    def poll(self):
        return 0 if self.stopped else None


class _CountingLock:
    """记下 acquire 次数的锁替身:被拒的调用连启动锁都不该去取。"""

    def __init__(self, log: list):
        self._lock = threading.Lock()
        self._log = log

    def acquire(self, blocking=True, timeout=-1):
        self._log.append(1)
        return self._lock.acquire(blocking, timeout)

    def release(self):
        self._lock.release()

    def __enter__(self):
        self.acquire()
        return self

    def __exit__(self, *_exc):
        self.release()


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


def _reset_session_state(monkeypatch):
    """会话模块的进程内状态(只许守卫期间、轮次、已记回执的句柄)换成一份干净的,用完还原。"""
    monkeypatch.setattr(canvas_rss_session, "_state", canvas_rss_session._new_state())


@pytest.fixture()
def session(tmp_path, monkeypatch):
    """在会话里:会话目录已建好,会话模块的进程内状态是干净的。"""
    directory = tmp_path / "session"
    directory.mkdir()
    monkeypatch.setenv(_SESSION_VAR, str(directory))
    _reset_session_state(monkeypatch)
    return directory


def _events(directory) -> list[dict]:
    """会话目录里 sidecar 写的全部回执(engine-events.jsonl 每行一个 JSON 对象)。"""
    path = directory / canvas_rss_session.ENGINE_EVENTS_FILE
    assert path.exists(), "sidecar 没有写出任何回执"
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line]


def _record(record: dict) -> dict:
    """核对信封是主进程回执的同款(墙钟毫秒、进程号、sidecar-<进程号>-<毫秒>、轮次),摘掉
    信封,只留结构化字段。"""
    assert type(record["atWallMs"]) is int and abs(record["atWallMs"] - time.time() * 1000) < 60_000
    assert re.fullmatch(rf"sidecar-{os.getpid()}-\d+", record["sessionId"]), record["sessionId"]
    record.pop("atWallMs")
    record.pop("sessionId")
    return record


def _stub_engine(monkeypatch, mgr, *, home_procs=()) -> list:
    """start_sync 拉起路径的桩(零真进程、零真拷贝):Popen 回 _Proc 替身并记数;端口决议、
    枚举、监听者、健康、守卫、看门狗、节点数、种子漂移全替身。默认「全机无别的自家实例、
    端口监听者恰为自持 pid」。返回 spawn 计数表(每 spawn 一次追加一个替身)。"""
    spawned: list[_Proc] = []

    def popen(_argv, **_kwargs):
        spawned.append(_Proc())
        return spawned[-1]

    subprocess_stub = types.SimpleNamespace(**vars(subprocess))
    subprocess_stub.Popen = popen
    monkeypatch.setattr(em, "subprocess", subprocess_stub)
    monkeypatch.setattr(em, "resolve_launch_port", lambda *args, **kwargs: 17001)
    monkeypatch.setattr(em, "_engine_home_processes", lambda: list(home_procs))
    monkeypatch.setattr(em, "_port_listener_pids", lambda port: [_FAKE_PID])
    monkeypatch.setattr(em, "_spawn_engine_watchdog", lambda *args: None)
    monkeypatch.setattr(em, "_write_extra_model_paths", lambda *args: None)
    for name in ("my_nodes_drifted", "daojie_data_drifted", "seeded_custom_nodes_drifted"):
        monkeypatch.setattr(pm, name, lambda: False)
    monkeypatch.setattr(mgr, "_orphan_is_comfyui", lambda port: False)
    monkeypatch.setattr(mgr, "is_healthy", lambda port=None, timeout=2.0: True)
    # 守卫在岗但不真起线程:start_sync(from_guard=True) 要求守卫已启用(engine_manager 既有检查)
    monkeypatch.setattr(mgr, "_enable_guard", lambda: setattr(mgr, "_guard_enabled", True))
    monkeypatch.setattr(mgr, "node_count", lambda: 0)
    return spawned


def _count_reaps(monkeypatch, mgr) -> tuple[list, list]:
    """_reap_current_process 真跑但记次数;停机桩只把替身标成已回收。返回(回收次数,停过的替身)。"""
    reaps: list[int] = []
    stopped: list[_Proc] = []
    real_reap = mgr._reap_current_process
    monkeypatch.setattr(mgr, "_reap_current_process",
                        lambda *args, **kwargs: reaps.append(1) or real_reap(*args, **kwargs))
    monkeypatch.setattr(em, "_stop_engine_proc",
                        lambda proc: stopped.append(proc) or setattr(proc, "stopped", True))
    return reaps, stopped


def _seal_probes(http) -> list[tuple[str, str]]:
    """状态路由被请求的记录(健康探针等其余调用已全部打桩,这里只剩验封的 GET)。"""
    return [call for call in http.calls if call[1] == _SEAL_URL]


class TestForeignEngineRefused:
    """拒绝接管外来引擎:会话中名下没有存活的子进程时,枚举到自家实例、或账本口有引擎应答,
    start_sync 直接报错——不收编、不停旧。"""

    def test_enumerated_home_instance_is_refused_without_retire(self, home, session, monkeypatch, http):
        mgr = em.EngineManager()
        spawned = _stub_engine(monkeypatch, mgr, home_procs=[_HOME_EXTRA])
        retired: list[int] = []
        monkeypatch.setattr(mgr, "_retire_orphan_engine",
                            lambda port, *, extra_pids=None: retired.append(port) or True)
        probes: list[int] = []
        monkeypatch.setattr(mgr, "_orphan_is_comfyui", lambda port: probes.append(port) or True)

        with pytest.raises(EngineOpError) as caught:
            mgr.start_sync()

        assert str(caught.value)
        assert retired == [], "不停旧"
        assert probes == [], "枚举已命中,不再探账本口,更不收编"
        assert spawned == [] and mgr._proc is None
        assert [_record(e) for e in _events(session)] == [
            {"pid": os.getpid(), "round": "r0", "event": "engine-start-refused", "reason": "home-instance"}]

    def test_ledger_port_answering_is_refused_without_adoption(self, home, session, monkeypatch, http):
        mgr = em.EngineManager()
        spawned = _stub_engine(monkeypatch, mgr)
        monkeypatch.setattr(mgr, "_orphan_is_comfyui", lambda port: True)

        with pytest.raises(EngineOpError):
            mgr.start_sync()

        assert spawned == []
        assert mgr._running_port is None and mgr._adopted_pid is None, "没有收编"
        assert [_record(e) for e in _events(session)] == [
            {"pid": os.getpid(), "round": "r0", "event": "engine-start-refused",
             "reason": "ledger-port-occupied"}]

    @pytest.mark.parametrize("raw", [None, ""], ids=["absent", "empty"])
    @pytest.mark.parametrize("where", ["drifted", "ledger"])
    def test_without_session_adoption_is_unchanged(self, home, monkeypatch, http, raw, where):
        """不在会话(变量缺席或为空串):既有的收编行为与改前相同——漂移实例收编并回写账本口,
        账本口上的实例照旧收编,都不停旧、不 spawn。"""
        if raw is not None:
            monkeypatch.setenv(_SESSION_VAR, raw)
        port = 17005 if where == "drifted" else 17001
        mgr = em.EngineManager()
        spawned = _stub_engine(monkeypatch, mgr, home_procs=[_HOME_EXTRA] if where == "drifted" else [])
        retired: list[int] = []
        monkeypatch.setattr(mgr, "_retire_orphan_engine",
                            lambda port, *, extra_pids=None: retired.append(port) or True)
        monkeypatch.setattr(mgr, "_orphan_is_comfyui", lambda probed: probed == port)
        monkeypatch.setattr(mgr, "_adopt_token_mismatch", lambda probed: False)

        result = mgr.start_sync()

        assert result == {"running": True, "port": port, "adopted": True}
        assert cm.recorded_port() == port
        assert retired == [] and spawned == []


class TestGuardOnlyStarts:
    """重挂轮次只许崩溃守卫拉起。「只许守卫」期间的置位函数由测试直接调(单次 TERM 在下一片才接上)。"""

    def test_before_any_term_non_guard_start_is_untouched(self, home, session, monkeypatch, http):
        """没发过 TERM 就不在「只许守卫」期间:非守卫的启动照常,第一代验封记 engine-sealed(fromGuard 假)。"""
        mgr = em.EngineManager()
        spawned = _stub_engine(monkeypatch, mgr)
        http.reply = _SEALED

        assert mgr.start_sync() == {"running": True, "port": 17001}

        assert len(spawned) == 1
        assert [_record(e) for e in _events(session)] == [
            {"pid": _FAKE_PID, "round": "r0", "event": "engine-sealed", "port": 17001, "fromGuard": False}]

    def test_non_guard_start_is_refused_before_touching_any_state(self, home, session, monkeypatch, http):
        """非守卫的调用在函数头被拒:不取启动锁、不进启动尝试、不取引擎管理权、不 spawn。"""
        mgr = em.EngineManager()
        spawned = _stub_engine(monkeypatch, mgr)
        lock_takes: list[int] = []
        monkeypatch.setattr(mgr, "_start_lock", _CountingLock(lock_takes))
        attempts: list[int] = []
        real_attempt = mgr._start_attempt
        monkeypatch.setattr(mgr, "_start_attempt",
                            lambda generation: attempts.append(generation) or real_attempt(generation))
        ownership_takes: list[str] = []
        real_acquire = em.acquire_engine_lock
        monkeypatch.setattr(em, "acquire_engine_lock",
                            lambda note="": ownership_takes.append(note) or real_acquire(note))
        holder_before = em.engine_lock_holder()

        canvas_rss_session.begin_guard_only()
        with pytest.raises(EngineOpError) as caught:
            mgr.start_sync()

        assert str(caught.value)
        assert lock_takes == [] and attempts == [] and ownership_takes == []
        assert em.engine_lock_holder() == holder_before
        assert spawned == [] and mgr._proc is None
        assert [_record(e) for e in _events(session)] == [
            {"pid": os.getpid(), "round": "r0", "event": "engine-start-refused", "reason": "guard-only"}]

    def test_guard_start_passes_and_verification_clears_the_period(self, home, session, monkeypatch, http):
        """同一状态下守卫的调用照常进入;它拉起的那一代记 engine-sealed(fromGuard 真);验封通过
        之后非守卫的调用恢复放行(走快路径:先让过收敛,同一句柄再过验封只记 engine-reverified)。"""
        mgr = em.EngineManager()
        spawned = _stub_engine(monkeypatch, mgr)
        http.reply = _SEALED
        assert mgr.start_sync() == {"running": True, "port": 17001}  # 第一代:守卫由此在岗
        spawned[-1].stopped = True  # 本代引擎已退出(单次 TERM 的结果;发信号在下一片接上)
        canvas_rss_session.begin_guard_only()
        with pytest.raises(EngineOpError):
            mgr.start_sync()  # 验封通过之前

        assert mgr.start_sync(from_guard=True) == {"running": True, "port": 17001}
        assert mgr.start_sync() == {"running": True, "port": 17001}

        assert len(spawned) == 2
        assert [_record(e) for e in _events(session)] == [
            {"pid": _FAKE_PID, "round": "r0", "event": "engine-sealed", "port": 17001, "fromGuard": False},
            {"pid": os.getpid(), "round": "r0", "event": "engine-start-refused", "reason": "guard-only"},
            {"pid": _FAKE_PID, "round": "r0", "event": "engine-sealed", "port": 17001, "fromGuard": True},
            {"pid": os.getpid(), "round": "r0", "event": "engine-converge-skipped", "source": "快路径"},
            {"pid": _FAKE_PID, "round": "r0", "event": "engine-reverified"},
        ]

    def test_non_guard_start_stays_refused_until_the_new_generation_is_verified(
        self, home, session, monkeypatch, http
    ):
        """先后次序:守卫拉起的新一代还卡在健康等待里(尚未验封)时,非守卫的调用仍被拒且
        不等启动锁;守卫那一代验封通过之后才放行。"""
        mgr = em.EngineManager()
        spawned = _stub_engine(monkeypatch, mgr)
        http.reply = _SEALED
        assert mgr.start_sync() == {"running": True, "port": 17001}  # 第一代:守卫由此在岗
        spawned[-1].stopped = True
        gate = threading.Event()
        monkeypatch.setattr(mgr, "is_healthy", lambda port=None, timeout=2.0: gate.wait(10) and True)
        canvas_rss_session.begin_guard_only()
        guard_errors: list[Exception] = []

        def guard_start():
            try:
                mgr.start_sync(from_guard=True)
            except EngineOpError as exc:  # noqa: BLE001 — 测试收集守卫线程的失败
                guard_errors.append(exc)

        guard = threading.Thread(target=guard_start)
        guard.start()
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline and len(spawned) < 2:
            time.sleep(0.01)
        assert len(spawned) == 2, "守卫应已 spawn 并进入健康等待"
        late_errors: list[Exception] = []

        def late_start():
            try:
                mgr.start_sync()
            except EngineOpError as exc:  # noqa: BLE001 — 测试收集后到调用的结局
                late_errors.append(exc)

        late = threading.Thread(target=late_start)
        late.start()
        late.join(timeout=5)
        gate.set()
        guard.join(timeout=15)

        assert not guard.is_alive() and guard_errors == []
        assert len(late_errors) == 1, "新一代验封通过之前,非守卫的拉起立即被拒,而不是等启动锁"
        assert len(spawned) == 2
        assert [(e["event"], e.get("reason"), e.get("fromGuard")) for e in _events(session)] == [
            ("engine-sealed", None, False),
            ("engine-start-refused", "guard-only", None),
            ("engine-sealed", None, True),
        ]


class TestSealVerifiedEveryGeneration:
    """逐代验封:健康之后核对监听进程集合与封口状态路由;任一不成立回收刚拉的引擎再报错。"""

    @pytest.mark.parametrize("listeners,reply,unreachable,queried,reason,facts", [
        pytest.param([_FAKE_PID], {"intact": False, "remaining": None}, None, True, "seal-status",
                     {"status": {"intact": False, "remaining": None}}, id="not-intact"),
        pytest.param([_FAKE_PID], None, error.URLError("connection refused"), True, "seal-status-unreachable",
                     {"status": None}, id="route-unreachable"),
        pytest.param([_FAKE_PID], None, _http_error(_SEAL_URL, 404, {"error": "no route"}), True,
                     "seal-status-unreachable", {"status": None}, id="route-missing"),
        pytest.param([_FAKE_PID, 61399], _SEALED, None, False, "seal-listeners",
                     {"listeners": [5001, 61399]}, id="extra-listener"),
        pytest.param([], _SEALED, None, False, "seal-listeners", {"listeners": []}, id="no-listener"),
        pytest.param([_FAKE_PID], {"intact": True, "remaining": 2}, None, True, "seal-status",
                     {"status": {"intact": True, "remaining": 2}}, id="queue-not-empty"),
    ])
    def test_unverified_generation_is_reaped_and_reported(
        self, home, session, monkeypatch, http, listeners, reply, unreachable, queried, reason, facts
    ):
        """健康不等于封住:核对不过就回收刚拉的引擎(恰一次)再报错,并记一条带事实的拒绝回执。"""
        mgr = em.EngineManager()
        proc = mgr._proc = _Proc()
        monkeypatch.setattr(mgr, "is_healthy", lambda port=None, timeout=2.0: True)
        monkeypatch.setattr(em, "_port_listener_pids", lambda port: list(listeners))
        http.raise_on_call = unreachable
        http.reply = reply or {}
        reaps, stopped = _count_reaps(monkeypatch, mgr)

        with pytest.raises(EngineOpError) as caught:
            mgr._await_startup_health(17001, stop_generation=mgr._stop_generation)

        assert str(caught.value)
        assert reaps == [1] and stopped == [proc] and mgr._proc is None
        assert _seal_probes(http) == ([("GET", _SEAL_URL)] if queried else []), "监听者不对就不再读状态路由"
        (refusal,) = _events(session)
        assert _record(refusal) == {"pid": _FAKE_PID, "round": "r0", "event": "engine-start-refused",
                                    "reason": reason, "port": 17001, **facts}

    def test_sealed_generation_passes_and_each_handle_is_sealed_once(self, home, session, monkeypatch, http):
        """核对都过:正常返回、不回收;同一个进程句柄只记首条 engine-sealed,再过验封只记
        engine-reverified;换了句柄(新一代)再记一条 engine-sealed——新旧两代同样封口。"""
        mgr = em.EngineManager()
        proc = mgr._proc = _Proc()
        monkeypatch.setattr(mgr, "is_healthy", lambda port=None, timeout=2.0: True)
        monkeypatch.setattr(em, "_port_listener_pids", lambda port: [_FAKE_PID])
        http.reply = _SEALED
        reaps, stopped = _count_reaps(monkeypatch, mgr)

        mgr._await_startup_health(17001, stop_generation=mgr._stop_generation)
        mgr._await_startup_health(17001, stop_generation=mgr._stop_generation)  # 同一句柄再过验封(快路径)
        next_generation = mgr._proc = _Proc(pid=5002)
        monkeypatch.setattr(em, "_port_listener_pids", lambda port: [5002])
        mgr._await_startup_health(17001, stop_generation=mgr._stop_generation)

        assert reaps == [] and stopped == [] and mgr._proc is next_generation
        assert _seal_probes(http) == [("GET", _SEAL_URL)] * 3
        first, again, second = _events(session)
        assert _record(first) == {"pid": _FAKE_PID, "round": "r0", "event": "engine-sealed",
                                  "port": 17001, "fromGuard": False}
        assert _record(again) == {"pid": _FAKE_PID, "round": "r0", "event": "engine-reverified"}
        assert _record(second) == {"pid": 5002, "round": "r0", "event": "engine-sealed",
                                   "port": 17001, "fromGuard": False}

    @pytest.mark.parametrize("raw", [None, ""], ids=["absent", "empty"])
    def test_without_session_health_wait_does_not_verify(self, home, monkeypatch, http, raw):
        """不在会话(变量缺席或为空串):健康即返回,不枚举监听者、不读状态路由(与改前相同)。"""
        if raw is not None:
            monkeypatch.setenv(_SESSION_VAR, raw)
        mgr = em.EngineManager()
        proc = mgr._proc = _Proc()
        monkeypatch.setattr(mgr, "is_healthy", lambda port=None, timeout=2.0: True)
        listener_probes: list[int] = []
        monkeypatch.setattr(em, "_port_listener_pids", lambda port: listener_probes.append(port) or [61399])
        http.raise_on_call = error.URLError("connection refused")
        reaps, stopped = _count_reaps(monkeypatch, mgr)

        mgr._await_startup_health(17001, stop_generation=mgr._stop_generation)

        assert listener_probes == [] and http.calls == []
        assert reaps == [] and stopped == [] and mgr._proc is proc


class TestNoConvergenceInSession:
    """会话中不按单实例纪律停别人的实例:记一条回执后直接返回,不枚举、不停旧;
    守卫节拍与快路径两处调用同一处生效。"""

    def _stub_discovery(self, monkeypatch, mgr):
        enumerations: list[int] = []
        retired: list[int] = []
        monkeypatch.setattr(em, "_engine_home_processes",
                            lambda: enumerations.append(1) or [_HOME_EXTRA])
        monkeypatch.setattr(mgr, "_retire_orphan_engine",
                            lambda port, *, extra_pids=None: retired.append(port) or True)
        return enumerations, retired

    def test_converge_neither_enumerates_nor_retires(self, session, monkeypatch):
        mgr = em.EngineManager()
        enumerations, retired = self._stub_discovery(monkeypatch, mgr)

        mgr._converge_extra_home_instances(_Proc())
        mgr._converge_extra_home_instances(_Proc())  # 同一来源只记首条

        assert enumerations == [] and retired == []
        assert [_record(e) for e in _events(session)] == [
            {"pid": os.getpid(), "round": "r0", "event": "engine-converge-skipped", "source": "快路径"}]

    def test_guard_beat_skips_convergence_too(self, session, monkeypatch):
        mgr = em.EngineManager()
        enumerations, retired = self._stub_discovery(monkeypatch, mgr)

        mgr._guard_beat_converge(_Proc())

        assert enumerations == [] and retired == []
        assert [_record(e) for e in _events(session)] == [
            {"pid": os.getpid(), "round": "r0", "event": "engine-converge-skipped", "source": "守卫节拍"}]
        assert mgr._start_lock.acquire(blocking=False), "节拍让路后启动锁必须已释放"
        mgr._start_lock.release()

    def test_fast_path_with_live_child_leaves_other_instances_alone(self, home, session, monkeypatch, http):
        """名下有存活的子进程:走既有快路径(不到枚举后拒绝的那一段),别人的实例一台不停。"""
        mgr = em.EngineManager()
        mgr._proc = _Proc()
        mgr._running_port = 17001
        spawned = _stub_engine(monkeypatch, mgr, home_procs=[_HOME_EXTRA])
        http.reply = _SEALED
        retired: list[int] = []
        monkeypatch.setattr(mgr, "_retire_orphan_engine",
                            lambda port, *, extra_pids=None: retired.append(port) or True)

        assert mgr.start_sync() == {"running": True, "port": 17001}

        assert retired == [] and spawned == []
        assert [(e["event"], e.get("source")) for e in _events(session)] == [
            ("engine-converge-skipped", "快路径"), ("engine-sealed", None)]

    @pytest.mark.parametrize("raw", [None, ""], ids=["absent", "empty"])
    def test_without_session_extras_are_retired_as_before(self, monkeypatch, raw):
        """不在会话(变量缺席或为空串):多余的实例照旧停掉,与改前相同。"""
        if raw is not None:
            monkeypatch.setenv(_SESSION_VAR, raw)
        mgr = em.EngineManager()
        enumerations, retired = self._stub_discovery(monkeypatch, mgr)

        mgr._converge_extra_home_instances(_Proc())

        assert enumerations == [1] and retired == [17005]


class TestGuardOnlyPeriod:
    """「只许守卫」期间的置位、判断与解除;回执信封与轮次标签;回执写失败不拖垮引擎管理。"""

    def test_outside_session_every_entry_is_a_no_op(self, monkeypatch):
        monkeypatch.delenv(_SESSION_VAR, raising=False)
        _reset_session_state(monkeypatch)
        before = dict(canvas_rss_session._state)

        canvas_rss_session.begin_guard_only()
        canvas_rss_session.set_round("r1")
        canvas_rss_session.write_event("engine-sealed", pid=1, port=17001, fromGuard=False)

        assert canvas_rss_session.guard_only_active() is False
        assert canvas_rss_session.start_refusal(False) is None
        assert canvas_rss_session.converge_skipped("快路径") is False
        assert canvas_rss_session.session_id() is None
        assert canvas_rss_session._state == before, "不在会话不碰任何状态"

    def test_period_runs_until_verification_or_its_limit(self, session, monkeypatch):
        clock = {"now": 1000.0}
        monkeypatch.setattr(canvas_rss_session, "time", types.SimpleNamespace(
            monotonic=lambda: clock["now"], time=time.time))

        canvas_rss_session.begin_guard_only()
        assert canvas_rss_session.guard_only_active() is True
        canvas_rss_session.end_guard_only()
        assert canvas_rss_session.guard_only_active() is False, "验封通过即解除"

        canvas_rss_session.begin_guard_only()
        clock["now"] += canvas_rss_session.GUARD_ONLY_LIMIT_S - 1
        assert canvas_rss_session.guard_only_active() is True, "上限之内仍然只许守卫"
        clock["now"] += 1
        assert canvas_rss_session.guard_only_active() is False, "守卫拉起失败时到期自动解除,不永久挡住"
        assert canvas_rss_session.start_refusal(False) is None

    def test_only_the_guard_passes_and_refusal_carries_the_round_label(self, session):
        canvas_rss_session.set_round("r1")
        canvas_rss_session.begin_guard_only()

        assert canvas_rss_session.start_refusal(True) is None, "守卫的调用照常"
        assert canvas_rss_session.start_refusal(False) == canvas_rss_session.GUARD_ONLY_MESSAGE

        assert [_record(e) for e in _events(session)] == [
            {"pid": os.getpid(), "round": "r1", "event": "engine-start-refused", "reason": "guard-only"}]

    def test_receipt_write_failure_never_breaks_engine_management(self, home, tmp_path, monkeypatch, http):
        """会话目录写不进回执:启动照常成功(缺回执由监督器按超时作废),不抛给引擎管理。"""
        missing = tmp_path / "not-created"
        monkeypatch.setenv(_SESSION_VAR, str(missing))
        _reset_session_state(monkeypatch)
        mgr = em.EngineManager()
        spawned = _stub_engine(monkeypatch, mgr)
        http.reply = _SEALED

        assert mgr.start_sync() == {"running": True, "port": 17001}

        assert len(spawned) == 1 and not missing.exists()


# ── 单次 TERM、信箱线程与清理回执(握手第 5 步;计划 5.1、5.2)────────────────

_BEGIN_SEQ = 6                      # 本轮 begin-remount 命令的 seq,即 term-once 的 beginSeq
_TERM_SEQ = 7                       # 本轮 term-once 命令的 seq
_ARM_WINDOW_MS = 240_000            # 武装窗口(计划 5.1 第 3 步)
_FAR_WALL_MS = 4_102_444_800_000    # 2100-01-01 的墙钟毫秒:远未截止
_BIRTH = "170:5001"                 # 自持引擎替身的出生身份(量测工具同款「秒:微秒」)
# 主进程回执件的时间戳(Stamp,canvas-rss-renderer-receipts.ts):会话标识、同一个计数器递增的序号、主进程单调钟的
# 读数(亚毫秒浮点)。remount-armed 真件带 started;第一轮重挂前已有第一代的 guest-attached 与 sample-ok,序号从 3 起
_STARTED = {"sessionId": "main-61001-1", "sequence": 3, "monotonicMs": 4321.5}
_VOIDING_RECORDS = ("sample-ok", "remount-refused", "sample-failed", "session-invalid")


def _forbid(operation):
    """漏桩即报错的桩:单次 TERM 绝不许走到的路径(进程组信号、常规停机)。"""
    def unexpected(*args, **kwargs):
        pytest.fail(f"不得调用 {operation}")
    return unexpected


def _append(path, text):
    with open(path, "a", encoding="utf-8") as handle:
        handle.write(text)


def _command(session, **fields):
    """监督器写进 commands.jsonl 的一行命令。"""
    _append(session / canvas_rss_session.COMMANDS_FILE, json.dumps(fields) + "\n")


def _mail(session, text):
    """监督器追加的原文(坏行、没写完的行都用它)。"""
    _append(session / canvas_rss_session.COMMANDS_FILE, text)


def _renderer_event(session, event, **fields):
    """主进程回执的一行(renderer-events.jsonl,信封同款);文件里的先后就是写入的先后。"""
    line = json.dumps({"atWallMs": int(time.time() * 1000), "pid": 61001, "sessionId": "main-61001-1",
                       "round": "r1", "event": event, **fields})
    _append(session / canvas_rss_session.RENDERER_EVENTS_FILE, line + "\n")


def _armed(session, **overrides):
    """主进程已对第 _BEGIN_SEQ 号命令回武装回执(截止在 240 秒后;overrides 可改写任一字段)。

    照主进程真实写出来的形状(canvas-rss-session.ts 的 beginRemount 写出):cmdSeq、deadlineWallMs、started。
    """
    _renderer_event(session, "remount-armed",
                    **{"cmdSeq": _BEGIN_SEQ, "deadlineWallMs": int(time.time() * 1000) + _ARM_WINDOW_MS,
                       "started": dict(_STARTED), **overrides})


def _term_once(session, **overrides):
    _command(session, **{"seq": _TERM_SEQ, "op": "term-once", "round": "r1", "beginSeq": _BEGIN_SEQ, **overrides})


def _poll():
    """会话线程的一拍(不起线程):读信箱新增的整行并执行。"""
    canvas_rss_session.Mailbox().poll()


def _event_names(session):
    """sidecar 回执文件里已有的记录名(线程还在写的那半行不算)。"""
    path = session / canvas_rss_session.ENGINE_EVENTS_FILE
    if not path.exists():
        return []
    names = []
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            names.append(json.loads(line)["event"])
        except ValueError:
            continue
    return names


def _wait_until(condition, timeout=5.0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if condition():
            return
        time.sleep(0.02)
    pytest.fail("会话线程在时限内没有处理命令")


class _TermProc:
    """自持引擎替身(单次 TERM 用):记下发到它身上的信号与 wait 的每次调用。

    活着时 poll 回 None;polls_left 给整数 = 再 poll 那么多次就报已退出;wait 回 exit_code
    (默认「被 SIGTERM 带走」)并从此报已退出,hangs 为真则等到超时也不退。
    """

    def __init__(self, pid=_FAKE_PID):
        self.pid = pid
        self.signals: list[int] = []
        self.waits: list = []
        self.exit_code = -signal.SIGTERM
        self.hangs = False
        self.exited = False
        self.polls_left: int | None = None
        self.signal_error: OSError | None = None
        self.wait_error: OSError | None = None
        self.on_wait = None  # 每次 wait 开头的回调(给先后次序留证)

    def poll(self):
        if self.polls_left is not None:
            if self.polls_left == 0:
                return self.exit_code
            self.polls_left -= 1
        return self.exit_code if self.exited else None

    def send_signal(self, sig):
        self.signals.append(sig)
        if self.signal_error is not None:
            raise self.signal_error

    def wait(self, timeout=None):
        self.waits.append(timeout)
        if self.on_wait is not None:
            self.on_wait()
        if self.hangs:
            raise subprocess.TimeoutExpired("engine", timeout)
        if self.wait_error is not None:
            raise self.wait_error
        self.exited = True
        return self.exit_code


@pytest.fixture()
def armed_engine(session, monkeypatch, http):
    """一把「可发单次 TERM」的自持引擎:名下在册、活着、监听者恰为它、封口完好、出生身份读得到;
    进程组信号与常规停机路径禁止调用(漏桩即报错)。"""
    mgr = em.EngineManager()
    proc = mgr._proc = _TermProc()
    mgr._running_port = 17001
    monkeypatch.setattr(em, "_manager", mgr)  # 会话线程经 engine_manager() 取到的就是它
    monkeypatch.setattr(em, "_port_listener_pids", lambda port: [_FAKE_PID])
    monkeypatch.setattr(canvas_rss_session, "read_birth_identity", lambda pid: _BIRTH)
    monkeypatch.setattr(os, "killpg", _forbid("进程组信号(os.killpg)"))
    monkeypatch.setattr(em, "_stop_engine_proc", _forbid("常规停机(_stop_engine_proc)"))
    http.reply = _SEALED
    return mgr, proc


@pytest.fixture()
def session_thread():
    """收下一个真起的会话线程(登记后原样交回);用完让它停下并等它退出,免得它活到下一个用例。"""
    started = []

    def keep(thread):
        started.append(thread)
        return thread

    yield keep
    canvas_rss_session.stop_session_thread()
    for thread in started:
        thread.join(timeout=10)


def _term_refusal(reason, **fields):
    """一条 term-refused 的期望(引擎在册之后的拒绝:pid、port 指向那台引擎;round 取 r0)。"""
    return {"pid": _FAKE_PID, "port": 17001, "round": "r0", "event": "term-refused",
            "cmdSeq": _TERM_SEQ, "reason": reason, **fields}


class TestTermOnceHandshake:
    """单次 TERM 的前置核对(握手第 5 步):term-once 必须带 beginSeq;renderer-events.jsonl 里
    必须有同号的 remount-armed,它之后没有作废记录,离武装截止还有 60 秒以上。任一不成立写
    term-refused,send_signal 一次都不调;全部成立才走到发信号。"""

    def test_term_once_without_begin_seq_is_refused(self, session, armed_engine):
        mgr, proc = armed_engine
        _armed(session)
        _command(session, seq=_TERM_SEQ, op="term-once", round="r1")

        _poll()

        assert proc.signals == [] and proc.waits == []
        assert [_record(e) for e in _events(session)] == [
            {"pid": os.getpid(), "round": "r0", "event": "term-refused",
             "cmdSeq": _TERM_SEQ, "reason": "remount-not-armed"}]

    @pytest.mark.parametrize("lines", [
        pytest.param([], id="no-armed-record"),
        pytest.param([("navigation", {"role": "guest", "isSameDocument": False})], id="unrelated-records"),
        pytest.param([("remount-armed", {"cmdSeq": _BEGIN_SEQ - 1, "deadlineWallMs": _FAR_WALL_MS,
                                         "started": dict(_STARTED)})],
                     id="other-cmd-seq"),
        pytest.param([("remount-armed", {"cmdSeq": str(_BEGIN_SEQ), "deadlineWallMs": _FAR_WALL_MS})],
                     id="cmd-seq-not-an-integer"),
    ])
    def test_without_a_same_seq_remount_armed_nothing_is_probed(
        self, session, armed_engine, http, monkeypatch, lines
    ):
        """先后次序:核对不过,连引擎都还没去碰(不枚举监听者、不读状态路由),更不发信号。"""
        mgr, proc = armed_engine
        probes: list[int] = []
        monkeypatch.setattr(em, "_port_listener_pids", lambda port: probes.append(port) or [_FAKE_PID])
        for event, fields in lines:
            _renderer_event(session, event, **fields)
        _term_once(session)

        _poll()

        assert proc.signals == [] and probes == [] and http.calls == []
        refusal, = _events(session)
        assert _record(refusal) == {"pid": os.getpid(), "round": "r1", "event": "term-refused",
                                    "cmdSeq": _TERM_SEQ, "reason": "remount-not-armed"}

    @pytest.mark.parametrize("voiding", _VOIDING_RECORDS)
    def test_voiding_record_after_the_arming_receipt_means_not_armed(self, session, armed_engine, voiding):
        mgr, proc = armed_engine
        _armed(session)
        _renderer_event(session, voiding, cmdSeq=8)
        _term_once(session)

        _poll()

        assert proc.signals == []
        refusal, = _events(session)
        assert _record(refusal) == {"pid": os.getpid(), "round": "r1", "event": "term-refused",
                                    "cmdSeq": _TERM_SEQ, "reason": "remount-not-armed"}

    def test_records_before_the_arming_receipt_do_not_void_it(self, session, armed_engine):
        """上一轮的 sample-ok 在同号 remount-armed 之前(主进程回执跨轮累积):不算作废。"""
        mgr, proc = armed_engine
        _renderer_event(session, "remount-armed", cmdSeq=3, deadlineWallMs=_FAR_WALL_MS,
                        started={**_STARTED, "sequence": 1})
        _renderer_event(session, "sample-ok", cmdSeq=4, receipt={
            **_STARTED, "sequence": 2,
            "host": {"role": "host", "targetId": "HOST", "contentsId": 1, "pid": 61011, "birthIdentity": "170:5011"},
            "guest": {"role": "guest", "targetId": "GUEST-5", "contentsId": 5, "pid": 61041, "birthIdentity": "170:5041"}})
        _armed(session)
        _term_once(session)

        _poll()

        assert proc.signals == [signal.SIGTERM]
        assert _event_names(session) == ["term-sent", "engine-exited"]

    @pytest.mark.parametrize("left_ms,armed", [(70_000, True), (50_000, False), (0, False), (-60_000, False)])
    def test_arming_deadline_must_leave_a_minute(self, session, armed_engine, left_ms, armed):
        mgr, proc = armed_engine
        _armed(session, deadlineWallMs=int(time.time() * 1000) + left_ms)
        _term_once(session)

        _poll()

        assert (proc.signals == [signal.SIGTERM]) is armed
        assert (_event_names(session) == ["term-sent", "engine-exited"]) is armed

    @pytest.mark.parametrize("deadline", [None, str(_FAR_WALL_MS), _FAR_WALL_MS + 0.5])
    def test_arming_deadline_must_be_an_integer(self, session, armed_engine, deadline):
        mgr, proc = armed_engine
        _armed(session, deadlineWallMs=deadline)
        _term_once(session)

        _poll()

        assert proc.signals == []
        refusal, = _events(session)
        assert refusal["reason"] == "remount-not-armed"

    def test_unfinished_receipt_line_is_not_counted(self, session, armed_engine):
        """主进程的最后一行还没写完:只认整行,没写完的那行不算数。"""
        mgr, proc = armed_engine
        _append(session / canvas_rss_session.RENDERER_EVENTS_FILE,
                json.dumps({"event": "remount-armed", "cmdSeq": _BEGIN_SEQ,
                            "deadlineWallMs": _FAR_WALL_MS}) + "\n" + '{"event": "session-inva')
        _term_once(session)

        _poll()

        assert proc.signals == [signal.SIGTERM]
        assert _event_names(session) == ["term-sent", "engine-exited"]

    def test_passing_the_check_sends_exactly_one_term_and_receipts_follow_in_order(self, session, armed_engine):
        """核对通过才发信号;回执依次 term-sent {cmdSeq, round, pid, 出生身份}、engine-exited
        {pid, returncode, round};term-sent 在 wait 之前已落盘;发完即进入「只许守卫」期间。"""
        mgr, proc = armed_engine
        seen_at_wait: list = []
        proc.on_wait = lambda: seen_at_wait.append(_event_names(session))
        _armed(session)
        _term_once(session)

        _poll()

        assert proc.signals == [signal.SIGTERM] and proc.waits == [em.STOP_TERM_WAIT_S]
        assert seen_at_wait == [["term-sent"]]
        first, second = _events(session)
        assert _record(first) == {"pid": _FAKE_PID, "round": "r1", "event": "term-sent",
                                  "cmdSeq": _TERM_SEQ, "birthIdentity": _BIRTH}
        assert _record(second) == {"pid": _FAKE_PID, "round": "r1", "event": "engine-exited",
                                   "returncode": -signal.SIGTERM}
        assert canvas_rss_session.guard_only_active() is True

    def test_round_label_follows_the_term_once_command(self, session, armed_engine):
        """轮次标签:命令之前是 r0(第一代);读到命令里的 round 之后,本轮回执都带 r1。"""
        mgr, proc = armed_engine
        canvas_rss_session.write_event("engine-reverified", pid=_FAKE_PID)
        _armed(session)
        _term_once(session)

        _poll()
        canvas_rss_session.write_event("engine-sealed", pid=_FAKE_PID, port=17001, fromGuard=True)

        assert [(e["event"], e["round"]) for e in _events(session)] == [
            ("engine-reverified", "r0"), ("term-sent", "r1"), ("engine-exited", "r1"), ("engine-sealed", "r1")]

    def test_engine_is_probed_then_signalled_in_that_order(self, session, armed_engine, monkeypatch):
        """先后次序:同号武装在案 → 核对监听者 → 读状态路由(此时还没发信号)→ 发信号 → 等退出。"""
        mgr, proc = armed_engine
        order: list = []
        monkeypatch.setattr(em, "_port_listener_pids", lambda port: order.append("listeners") or [_FAKE_PID])
        urlopen = request.urlopen

        def spying_urlopen(req, timeout=None, *_args, **_kwargs):
            order.append(("seal-route", list(proc.signals)))
            return urlopen(req, timeout, *_args, **_kwargs)

        monkeypatch.setattr(request, "urlopen", spying_urlopen)
        proc.on_wait = lambda: order.append(("wait", list(proc.signals)))
        _armed(session)
        _term_once(session)

        _poll()

        assert order == ["listeners", ("seal-route", []), ("wait", [signal.SIGTERM])]


class TestTermOnce:
    """单次 TERM(EngineManager.measurement_term_once):入口条件逐一不满足时不发信号并记拒绝回执;
    满足时对子进程句柄恰好发一次 SIGTERM,从不打进程组、不升级 KILL、不走常规停机。"""

    def test_no_owned_engine_is_refused(self, session, armed_engine):
        mgr, proc = armed_engine
        mgr._proc = None

        mgr.measurement_term_once(_TERM_SEQ)

        assert proc.signals == []
        refusal, = _events(session)
        assert _record(refusal) == {"pid": os.getpid(), "round": "r0", "event": "term-refused",
                                    "cmdSeq": _TERM_SEQ, "reason": "no-owned-engine"}

    def test_stopping_manager_is_refused(self, session, armed_engine):
        mgr, proc = armed_engine
        mgr._stopping = True

        mgr.measurement_term_once(_TERM_SEQ)

        assert proc.signals == []
        refusal, = _events(session)
        assert _record(refusal) == _term_refusal("stopping")

    @pytest.mark.parametrize("polls_left", [0, 1], ids=["already-exited", "exits-before-the-signal"])
    def test_engine_that_has_exited_is_not_signalled(self, session, armed_engine, polls_left):
        """0 = 一取到就已退出;1 = 读完状态路由、发信号之前退出(所以发信号前再确认一次)。"""
        mgr, proc = armed_engine
        proc.polls_left = polls_left

        mgr.measurement_term_once(_TERM_SEQ)

        assert proc.signals == [] and proc.waits == []
        refusal, = _events(session)
        assert _record(refusal) == _term_refusal("engine-exited")

    @pytest.mark.parametrize("listeners", [[_FAKE_PID, 61399], [], [61399]], ids=["extra", "none", "other"])
    def test_listener_set_must_be_exactly_the_engine(self, session, armed_engine, http, monkeypatch, listeners):
        """监听进程集合不是恰为自持 pid:不再读状态路由,不发信号。"""
        mgr, proc = armed_engine
        monkeypatch.setattr(em, "_port_listener_pids", lambda port: list(listeners))

        mgr.measurement_term_once(_TERM_SEQ)

        assert proc.signals == [] and http.calls == []
        refusal, = _events(session)
        assert _record(refusal) == _term_refusal("seal-listeners", listeners=sorted(set(listeners)))

    @pytest.mark.parametrize("unreachable", [
        error.URLError("connection refused"), _http_error(_SEAL_URL, 404, {"error": "no route"})],
        ids=["connection-refused", "route-missing"])
    def test_unreachable_status_route_is_refused(self, session, armed_engine, http, unreachable):
        mgr, proc = armed_engine
        http.raise_on_call = unreachable

        mgr.measurement_term_once(_TERM_SEQ)

        assert proc.signals == []
        assert _seal_probes(http) == [("GET", _SEAL_URL)]
        refusal, = _events(session)
        assert _record(refusal) == _term_refusal("seal-status-unreachable", status=None)

    @pytest.mark.parametrize("reply,expected", [
        pytest.param({"intact": False, "remaining": 0}, {"intact": False, "remaining": 0}, id="not-intact"),
        pytest.param({"intact": True, "remaining": 2}, {"intact": True, "remaining": 2}, id="queue-not-empty"),
        pytest.param({"intact": True, "remaining": None}, {"intact": True, "remaining": None},
                     id="remaining-unknown"),
        pytest.param({"intact": True}, {"intact": True}, id="remaining-missing"),
        pytest.param("sealed", None, id="not-an-object"),
    ])
    def test_seal_must_be_intact_with_an_empty_queue(self, session, armed_engine, http, reply, expected):
        mgr, proc = armed_engine
        http.reply = reply

        mgr.measurement_term_once(_TERM_SEQ)

        assert proc.signals == []
        refusal, = _events(session)
        assert _record(refusal) == _term_refusal("seal-status", status=expected)

    def test_unreadable_birth_identity_is_refused(self, session, armed_engine, monkeypatch):
        """term-sent 要带出生身份(监督器拿它对自己的清点):读不到就不发信号。"""
        mgr, proc = armed_engine
        monkeypatch.setattr(canvas_rss_session, "read_birth_identity", lambda pid: None)

        mgr.measurement_term_once(_TERM_SEQ)

        assert proc.signals == []
        refusal, = _events(session)
        assert _record(refusal) == _term_refusal("birth-identity-unavailable")

    def test_one_term_to_the_child_handle_and_the_real_exit_code(self, session, armed_engine):
        """满足时:对子进程句柄恰好调一次 send_signal(SIGTERM),wait 的超时是 STOP_TERM_WAIT_S,
        回执里的退出码等于 wait 的返回值;管理器的进程状态不动(拉起只归崩溃守卫)。"""
        mgr, proc = armed_engine
        proc.exit_code = 0

        mgr.measurement_term_once(_TERM_SEQ)

        assert proc.signals == [signal.SIGTERM] and proc.waits == [em.STOP_TERM_WAIT_S]
        sent, exited = _events(session)
        assert _record(sent) == {"pid": _FAKE_PID, "round": "r0", "event": "term-sent",
                                 "cmdSeq": _TERM_SEQ, "birthIdentity": _BIRTH}
        assert _record(exited) == {"pid": _FAKE_PID, "round": "r0", "event": "engine-exited", "returncode": 0}
        assert mgr._proc is proc and mgr._stopping is False

    def test_second_term_on_the_same_generation_is_refused(self, session, armed_engine):
        mgr, proc = armed_engine
        mgr.measurement_term_once(_TERM_SEQ)

        mgr.measurement_term_once(_TERM_SEQ + 1)

        assert proc.signals == [signal.SIGTERM] and proc.waits == [em.STOP_TERM_WAIT_S]
        *_, refusal = _events(session)
        assert _record(refusal) == {**_term_refusal("already-termed"), "cmdSeq": _TERM_SEQ + 1}

    def test_a_new_generation_may_be_termed_once(self, session, armed_engine, monkeypatch):
        mgr, proc = armed_engine
        mgr.measurement_term_once(_TERM_SEQ)
        monkeypatch.setattr(em, "_port_listener_pids", lambda port: [5002])
        canvas_rss_session.end_guard_only()  # 新一代已验封(守卫拉起后由验封解除)
        successor = mgr._proc = _TermProc(pid=5002)

        mgr.measurement_term_once(_TERM_SEQ + 1)

        assert successor.signals == [signal.SIGTERM]
        assert [(e["event"], e["pid"]) for e in _events(session)] == [
            ("term-sent", _FAKE_PID), ("engine-exited", _FAKE_PID), ("term-sent", 5002), ("engine-exited", 5002)]

    def test_exit_timeout_never_escalates(self, session, armed_engine):
        """超时不补杀:只发过那一次 SIGTERM,不等第二次 wait、不打进程组、不升级 KILL;
        记「超时未退」,本轮作废;「只许守卫」期间仍在(它若退了,拉起只归守卫)。"""
        mgr, proc = armed_engine
        proc.hangs = True

        mgr.measurement_term_once(_TERM_SEQ)

        assert proc.signals == [signal.SIGTERM] and proc.waits == [em.STOP_TERM_WAIT_S]
        sent, timeout = _events(session)
        assert _record(sent)["event"] == "term-sent"
        assert _record(timeout) == _term_refusal("exit-timeout")
        assert canvas_rss_session.guard_only_active() is True

    @pytest.mark.parametrize("where,reason", [("signal", "signal-failed"), ("wait", "exit-unverified")])
    def test_os_error_is_reported_without_a_second_attempt(self, session, armed_engine, where, reason):
        """发信号或等退出时系统调用报错:如实记拒绝回执,不再试第二次,不升级。"""
        mgr, proc = armed_engine
        if where == "signal":
            proc.signal_error = OSError("kill failed")
        else:
            proc.wait_error = OSError("waitpid failed")

        mgr.measurement_term_once(_TERM_SEQ)

        assert proc.signals == [signal.SIGTERM]
        assert proc.waits == ([] if where == "signal" else [em.STOP_TERM_WAIT_S])
        assert _event_names(session) == (["term-refused"] if where == "signal" else ["term-sent", "term-refused"])
        assert _events(session)[-1]["reason"] == reason

    @pytest.mark.parametrize("raw", [None, ""], ids=["absent", "empty"])
    def test_without_session_nothing_is_signalled_or_written(self, tmp_path, monkeypatch, raw):
        """不在会话(变量缺席或为空串):不发信号、不等退出、不写回执,与改前相同。"""
        if raw is not None:
            monkeypatch.setenv(_SESSION_VAR, raw)
        _reset_session_state(monkeypatch)
        mgr = em.EngineManager()
        proc = mgr._proc = _TermProc()
        probes: list = []
        monkeypatch.setattr(em, "_port_listener_pids", lambda port: probes.append(port) or [])

        mgr.measurement_term_once(_TERM_SEQ)

        assert proc.signals == [] and proc.waits == [] and probes == []
        assert canvas_rss_session.session_id() is None
        assert not (tmp_path / canvas_rss_session.ENGINE_EVENTS_FILE).exists()

    def test_full_round_only_the_guard_revives_the_engine(self, home, session, monkeypatch, http):
        """一整轮:第一代验封在册 → term-once → term-sent、engine-exited → 非守卫的拉起(渲染层的自动
        拉起链)被拒 → 守卫拉起的新一代验封通过(记 engine-sealed,fromGuard 真、带本轮标签)→
        「只许守卫」期间解除,之后的非守卫调用走快路径。"""
        mgr = em.EngineManager()
        spawned = _stub_engine(monkeypatch, mgr)
        monkeypatch.setattr(em, "_manager", mgr)
        monkeypatch.setattr(canvas_rss_session, "read_birth_identity", lambda pid: _BIRTH)
        monkeypatch.setattr(os, "killpg", _forbid("进程组信号(os.killpg)"))
        monkeypatch.setattr(em, "_stop_engine_proc", _forbid("常规停机(_stop_engine_proc)"))
        http.reply = _SEALED
        assert mgr.start_sync() == {"running": True, "port": 17001}  # 第一代:守卫由此在岗
        first = mgr._proc = _TermProc()  # 第一代的句柄
        _armed(session)
        _term_once(session)

        _poll()

        assert first.signals == [signal.SIGTERM]
        with pytest.raises(EngineOpError):
            mgr.start_sync()
        assert mgr.start_sync(from_guard=True) == {"running": True, "port": 17001}
        assert mgr.start_sync() == {"running": True, "port": 17001}
        assert len(spawned) == 2 and mgr._proc is spawned[1], "第一代一次、守卫拉起一次,别无其他拉起"
        assert canvas_rss_session.guard_only_active() is False
        assert [(e["event"], e["round"], e.get("fromGuard"), e.get("reason")) for e in _events(session)] == [
            ("engine-sealed", "r0", False, None),
            ("term-sent", "r1", None, None),
            ("engine-exited", "r1", None, None),
            ("engine-start-refused", "r1", None, "guard-only"),
            ("engine-sealed", "r1", True, None),
            ("engine-converge-skipped", "r1", None, None),
            ("engine-reverified", "r1", None, None),
        ]


class TestMailbox:
    """信箱(5.2 通则):只认 seq 递增的整行;坏行与未知操作只记 command-refused;
    begin-remount 与 sample 是主进程的命令,略过不写回执。"""

    def test_bad_line_is_refused_and_later_lines_are_still_handled(self, session, armed_engine):
        mgr, proc = armed_engine
        _mail(session, "{not json\n")
        _command(session, seq="1", op="term-once")
        _command(session, seq=1, op="noop")
        _armed(session)
        _term_once(session)

        _poll()

        assert proc.signals == [signal.SIGTERM]
        assert [_record(e) for e in _events(session)] == [
            {"pid": os.getpid(), "round": "r0", "event": "command-refused", "reason": "malformed",
             "line": "{not json"},
            {"pid": os.getpid(), "round": "r0", "event": "command-refused", "seq": "1", "op": "term-once",
             "reason": "malformed"},
            {"pid": os.getpid(), "round": "r0", "event": "command-refused", "seq": 1, "op": "noop",
             "reason": "unknown-op"},
            {"pid": _FAKE_PID, "round": "r1", "event": "term-sent", "cmdSeq": _TERM_SEQ, "birthIdentity": _BIRTH},
            {"pid": _FAKE_PID, "round": "r1", "event": "engine-exited", "returncode": -signal.SIGTERM},
        ]

    @pytest.mark.parametrize("line", [
        pytest.param("[1, 2]\n", id="not-an-object"),
        pytest.param('{"op": "term-once"}\n', id="no-seq"),
        pytest.param('{"seq": 1}\n', id="no-op"),
        pytest.param('{"seq": 0, "op": "term-once"}\n', id="seq-zero"),
        pytest.param('{"seq": -3, "op": "term-once"}\n', id="seq-negative"),
        pytest.param('{"seq": 1.5, "op": "term-once"}\n', id="seq-fraction"),
        pytest.param('{"seq": "1", "op": "term-once"}\n', id="seq-string"),
        pytest.param('{"seq": true, "op": "term-once"}\n', id="seq-boolean"),
    ])
    def test_malformed_line_is_refused_with_what_came_in(self, session, armed_engine, line):
        mgr, proc = armed_engine
        parsed = json.loads(line)
        _mail(session, line)

        _poll()

        assert proc.signals == []
        refusal, = _events(session)
        fields = parsed if isinstance(parsed, dict) else {}
        assert _record(refusal) == {"pid": os.getpid(), "round": "r0", "event": "command-refused",
                                    "seq": fields.get("seq"), "op": fields.get("op"), "reason": "malformed"}

    def test_absurdly_nested_bad_line_is_refused_like_any_other(self, session, armed_engine):
        """嵌套极深的坏行(本机解释器在这一档报的是 RecursionError,不是 ValueError):同样只记
        拒绝回执,不当内部错误、不让线程退出。"""
        mgr, proc = armed_engine
        _mail(session, "[" * 1_000_000 + "\n")

        _poll()

        refusal, = _events(session)
        assert _record(refusal) == {"pid": os.getpid(), "round": "r0", "event": "command-refused",
                                    "reason": "malformed", "line": "[" * 200}

    def test_only_increasing_seq_is_executed(self, session, armed_engine):
        """更小的 seq、同号再来一次:都是重放,略过(不发第二次信号,也不记拒绝)。"""
        mgr, proc = armed_engine
        _armed(session)
        _term_once(session, seq=9)
        _term_once(session, seq=4)
        _term_once(session, seq=9)

        _poll()

        assert proc.signals == [signal.SIGTERM]
        assert _event_names(session) == ["term-sent", "engine-exited"]
        assert _events(session)[0]["cmdSeq"] == 9

    @pytest.mark.parametrize("op,fields", [
        ("begin-remount", {"round": "r2", "windowMs": 240000}), ("sample", {"round": "r2"})],
        ids=["begin-remount", "sample"])
    def test_commands_owned_by_the_main_process_are_skipped(self, session, armed_engine, op, fields):
        mgr, proc = armed_engine

        _command(session, seq=5, op=op, **fields)
        _poll()

        assert not (session / canvas_rss_session.ENGINE_EVENTS_FILE).exists()
        assert canvas_rss_session._state["round"] == "r0", "轮次标签取自 term-once,不取自别的命令"

    def test_unfinished_last_line_waits_for_its_newline(self, session, armed_engine):
        mgr, proc = armed_engine
        _armed(session)
        _mail(session, json.dumps({"seq": _TERM_SEQ, "op": "term-once", "round": "r1", "beginSeq": _BEGIN_SEQ}))
        _poll()
        assert proc.signals == []

        _mail(session, "\n")
        _poll()

        assert proc.signals == [signal.SIGTERM]

    def test_mailbox_created_later_is_picked_up(self, session, armed_engine):
        mgr, proc = armed_engine
        _poll()  # 监督器还没写信箱
        _armed(session)
        _term_once(session)

        _poll()

        assert proc.signals == [signal.SIGTERM]

    def test_mailbox_rewritten_from_scratch_is_reread(self, session, armed_engine):
        """信箱被重写(文件比游标短):从头再读;重放仍由 seq 递增那一条把关。"""
        mgr, proc = armed_engine
        _armed(session)
        path = session / canvas_rss_session.COMMANDS_FILE
        path.write_text(json.dumps({"seq": 3, "op": "noop", "padding": "x" * 40}) + "\n", encoding="utf-8")
        _poll()
        assert _event_names(session) == ["command-refused"]
        path.write_text(json.dumps({"seq": _TERM_SEQ, "op": "term-once", "round": "r1", "beginSeq": _BEGIN_SEQ})
                        + "\n", encoding="utf-8")

        _poll()

        assert proc.signals == [signal.SIGTERM]


class TestSessionThread:
    """会话线程:会话变量存在才起(守护线程),每 250 毫秒读一拍信箱;坏行、拒绝都不让它退出。"""

    def test_thread_polls_the_mailbox_and_survives_bad_lines(self, session, armed_engine, session_thread):
        mgr, proc = armed_engine
        thread = session_thread(canvas_rss_session.start_session_thread())
        assert thread.daemon is True and thread.name == "canvas-rss-session"
        _mail(session, "{not json\n")
        _command(session, seq=1, op="noop")
        _armed(session)
        _term_once(session)

        _wait_until(lambda: _event_names(session)[-1:] == ["engine-exited"])

        assert thread.is_alive()
        _command(session, seq=8, op="sample", round="r1")
        _term_once(session, seq=9)  # 同一代第二次:线程还活着,照常拒绝
        _wait_until(lambda: _event_names(session)[-1:] == ["term-refused"])
        assert thread.is_alive()
        assert [(e["event"], e.get("reason")) for e in _events(session)] == [
            ("command-refused", "malformed"), ("command-refused", "unknown-op"),
            ("term-sent", None), ("engine-exited", None), ("term-refused", "already-termed")]

    def test_thread_starts_only_once_per_process(self, session, session_thread):
        first = session_thread(canvas_rss_session.start_session_thread())

        again = canvas_rss_session.start_session_thread()

        assert again is first
        assert [t.name for t in threading.enumerate() if t.name == "canvas-rss-session"] == ["canvas-rss-session"]

    @pytest.mark.parametrize("raw", [None, ""], ids=["absent", "empty"])
    def test_without_session_no_thread_is_started(self, monkeypatch, raw):
        if raw is not None:
            monkeypatch.setenv(_SESSION_VAR, raw)
        _reset_session_state(monkeypatch)
        before = threading.active_count()

        assert canvas_rss_session.start_session_thread() is None
        canvas_rss_session.stop_session_thread()

        assert threading.active_count() == before

    def test_poll_interval_is_250_ms(self):
        assert canvas_rss_session.POLL_INTERVAL_S == 0.25


@pytest.mark.skipif(sys.platform != "darwin", reason="出生身份探测是 macOS 的 proc_pidinfo")
class TestBirthIdentity:
    """出生身份:与量测工具 PID_BIRTH_PROBE 同一探测(proc_pidinfo,形状「秒:微秒」);只读本进程,不起进程。"""

    def test_own_process_reads_as_seconds_colon_micros(self):
        birth = canvas_rss_session.read_birth_identity(os.getpid())

        assert birth is not None and re.fullmatch(r"\d{1,12}:\d{1,6}", birth), birth
        seconds, micros = birth.split(":")
        assert 0 < int(seconds) < 10 ** 12 and 0 <= int(micros) < 1_000_000

    def test_process_that_cannot_exist_has_no_birth(self):
        assert canvas_rss_session.read_birth_identity(2_147_483_647) is None

    @pytest.mark.parametrize("pid", [0, -1, None, "5001", 5001.0, True])
    def test_bad_pid_is_not_probed(self, pid):
        assert canvas_rss_session.read_birth_identity(pid) is None


class _FakeHttpServer:
    def __init__(self, calls: list) -> None:
        self._calls = calls

    def shutdown(self) -> None:
        self._calls.append("shutdown")

    def server_close(self) -> None:
        self._calls.append("server_close")


class _FakeEngineStop:
    def __init__(self, calls: list, *, stopped: bool = True, fail: bool = False) -> None:
        self._calls = calls
        self._stopped = stopped
        self._fail = fail

    def stop(self) -> dict:
        self._calls.append("engine_stop")
        if self._fail:
            raise RuntimeError("boom")
        return {"running": not self._stopped, "stopped": self._stopped}


class _FakeSshService:
    def __init__(self, calls: list) -> None:
        self._calls = calls

    def stop(self) -> None:
        self._calls.append("ssh_stop")


def _shutdown(*, stopped: bool = True, fail: bool = False):
    """跑一遍 sidecar 的退出序列(引擎管理器、锁释放、SSH 收摊全用假体),回(事件表,调用记录)。"""
    calls: list = []
    with patch("comfyui.engine_manager.engine_manager",
               return_value=_FakeEngineStop(calls, stopped=stopped, fail=fail)), \
            patch("comfyui.engine_manager.release_engine_lock",
                  lambda: calls.append("release_lock")), \
            patch("remote_ssh.service.ssh_service", return_value=_FakeSshService(calls)):
        events = image_server._shutdown_sequence(_FakeHttpServer(calls), log=lambda *_: None)
    return events, calls


@pytest.fixture()
def runtime_shutdown_state():
    """退出序列会动 image_gen.server 的模块级停机标志;用完复位,不漏到别的用例。"""
    yield
    image_server._shutdown_request_started = False
    image_server._runtime_shutdown_result = None
    for flag in (image_server._runtime_stop_requested, image_server._runtime_shutdown_complete,
                 image_server._shutdown_via_http, image_server._shutdown_response_sent):
        flag.clear()


class TestShutdownReceipt:
    """清理回执:_shutdown_sequence 在会话中把事件表连同引擎停机结果写成 engine-shutdown,并让会话
    线程收工;会话外不写、不起线程。"""

    def test_engine_stopped_receipt_records_the_event_table(self, session, runtime_shutdown_state):
        events, calls = _shutdown()

        assert events == ["port-released", "engine-stopped", "ssh-stopped"]
        assert calls == ["shutdown", "server_close", "engine_stop", "ssh_stop", "release_lock"]
        receipt, = _events(session)
        assert _record(receipt) == {"pid": os.getpid(), "round": "r0", "event": "engine-shutdown",
                                    "engineStopped": True, "events": events}
        assert image_server._wait_for_runtime_shutdown(0) == (True, events)

    def test_engine_stop_failure_is_recorded_as_not_stopped(self, session, runtime_shutdown_state):
        events, calls = _shutdown(fail=True)

        assert events == ["port-released", "engine-stop-failed", "ssh-stopped"]
        assert "release_lock" not in calls
        receipt, = _events(session)
        assert _record(receipt) == {"pid": os.getpid(), "round": "r0", "event": "engine-shutdown",
                                    "engineStopped": False, "events": events}
        assert image_server._wait_for_runtime_shutdown(0) == (False, events)

    def test_receipt_carries_the_session_round(self, session, runtime_shutdown_state):
        canvas_rss_session.set_round("r3")

        _shutdown()

        receipt, = _events(session)
        assert receipt["round"] == "r3"

    def test_shutdown_stops_the_session_thread(self, session, armed_engine, runtime_shutdown_state, session_thread):
        mgr, proc = armed_engine
        thread = session_thread(canvas_rss_session.start_session_thread())

        _shutdown()
        thread.join(timeout=10)
        _armed(session)
        _term_once(session)
        time.sleep(3 * canvas_rss_session.POLL_INTERVAL_S + 0.1)

        assert not thread.is_alive()
        assert proc.signals == [] and _event_names(session) == ["engine-shutdown"], "收摊之后信箱里的命令不再执行"

    @pytest.mark.parametrize("raw", [None, ""], ids=["absent", "empty"])
    def test_without_session_no_receipt_is_written(self, tmp_path, monkeypatch, runtime_shutdown_state, raw):
        """不在会话(变量缺席或为空串):不写回执文件,事件表与改前相同。"""
        if raw is not None:
            monkeypatch.setenv(_SESSION_VAR, raw)
        _reset_session_state(monkeypatch)
        directory = tmp_path / "session"
        directory.mkdir()

        events, _calls = _shutdown()

        assert events == ["port-released", "engine-stopped", "ssh-stopped"]
        assert list(directory.iterdir()) == []

    def test_receipt_write_failure_never_breaks_shutdown(self, tmp_path, monkeypatch, runtime_shutdown_state):
        """会话目录写不进回执:收摊照常走完、照常释放锁。"""
        missing = tmp_path / "not-created"
        monkeypatch.setenv(_SESSION_VAR, str(missing))
        _reset_session_state(monkeypatch)

        events, calls = _shutdown()

        assert events == ["port-released", "engine-stopped", "ssh-stopped"] and "release_lock" in calls
        assert not missing.exists()


class TestSessionThreadWiring:
    """起会话线程(run):会话变量存在才起,且早于 SSH 启动钩子那一行;会话外与改前相同。"""

    def _run(self):
        order: list = []

        class _Thread:
            def __init__(self, target=None, name=None, daemon=None):
                order.append(name)

            def start(self):
                pass

        via_http = Mock()
        via_http.is_set.return_value = True
        shutdown = Mock(side_effect=lambda _server: image_server._publish_runtime_shutdown(
            True, ["engine-stopped"]))
        with patch.object(image_server, "ThreadingHTTPServer", return_value=Mock()), \
                patch.object(image_server, "_runtime_stop_requested", Mock()), \
                patch.object(image_server, "_shutdown_via_http", via_http), \
                patch.object(image_server, "_shutdown_response_sent", Mock()), \
                patch.object(image_server, "_shutdown_signals", return_value=[]), \
                patch.object(image_server.threading, "Thread", _Thread), \
                patch.object(image_server, "_shutdown_sequence", shutdown), \
                patch.object(image_server, "_retain_runtime_ownership"):
            image_server.run()
        return order

    def test_in_session_the_thread_starts_before_the_ssh_bootstrap(self, session, runtime_shutdown_state):
        assert self._run() == ["image-sidecar-http", "canvas-rss-session", "remote-ssh-bootstrap"]

    @pytest.mark.parametrize("raw", [None, ""], ids=["absent", "empty"])
    def test_without_session_no_thread_is_started(self, monkeypatch, runtime_shutdown_state, raw):
        if raw is not None:
            monkeypatch.setenv(_SESSION_VAR, raw)
        _reset_session_state(monkeypatch)

        assert self._run() == ["image-sidecar-http", "remote-ssh-bootstrap"]

