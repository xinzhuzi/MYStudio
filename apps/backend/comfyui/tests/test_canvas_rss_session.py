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
网络函数全部打桩(request.urlopen 只记调用、回假应答),零真进程、零真引擎。
"""
from __future__ import annotations

import io
import json
import os
import re
import subprocess
import threading
import time
import types
from urllib import error, request

import pytest
from comfyui import canvas_rss_session
from comfyui import engine_manager as em
from comfyui import execute as comfy_execute
from comfyui import manifest as cm
from comfyui import plugin_manager as pm
from comfyui.engine_manager import EngineOpError
from engines.image_engine import comfyui_bridge, qwen21, qwen21_sheet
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

