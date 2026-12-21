"""canvas_rss_session 单测(1221 画布重挂 RSS 测量会话·切片 B):派发口封住。

测量会话由唯一的环境变量 MYSTUDIO_CANVAS_RSS_SESSION_DIR 开启,只在监督器拉起的
诊断版应用进程上设置,不设即常规模式。本文件先落「派发口」一组:
  会话中:execute._http_json 与 comfyui_bridge._http_json 对「POST 且 url 去尾
          斜杠后以 /prompt 结尾」的调用不发任何网络请求,直接抛各自模块的既有
          错误类型;GET /prompt(只读队列计数)与其他路由照常到引擎;
  不在会话(变量缺席或为空串):两个 _http_json 的行为与改前相同。
另单测模块自己的两件公共的事:会话变量的读取、「POST 且以 /prompt 结尾」的判别式。
网络函数全部打桩(request.urlopen 只记调用、回假应答),零真进程、零真引擎。
"""
from __future__ import annotations

import io
import json
from urllib import error, request

import pytest
from comfyui import canvas_rss_session
from comfyui import execute as comfy_execute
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
