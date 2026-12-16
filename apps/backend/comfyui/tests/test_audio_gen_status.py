"""audio_gen_status 单测(1216 音乐/音效生成改走引擎):假引擎 HTTP stub 驱动四态。

覆盖:就绪 / 模型缺 / 引擎没有节点(且不去打状态路由)/ 引擎不可达 / 节点在但
状态路由取不到 / 本机与远端的引擎名 / 缺省探测当前生效引擎 / 服务端注册了路由。
"""
from __future__ import annotations

import json
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

import pytest
from comfyui import audio_gen_status
from comfyui import execute as comfy_execute

_SERVER_PY = Path(__file__).resolve().parents[2] / "image_gen" / "server.py"


class FakeEngine:
    """假 ComfyUI 引擎:/object_info/MyMusicGen 与 /my-nodes/musicgen/status 可编程。"""

    def __init__(self, node_present: bool = True, status_reply=None, status_code: int = 200):
        self.node_present = node_present
        self.status_reply = status_reply if status_reply is not None else {"modelReady": False, "modelDir": None}
        self.status_code = status_code
        self.status_calls = 0
        engine = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                return

            def do_GET(self):
                path = urlparse(self.path).path
                if path == "/object_info/MyMusicGen":
                    body = {"MyMusicGen": {"input": {}}} if engine.node_present else {}
                    self._reply(HTTPStatus.OK if engine.node_present else HTTPStatus.NOT_FOUND, body)
                    return
                if path == audio_gen_status.STATUS_ROUTE:
                    engine.status_calls += 1
                    self._reply(engine.status_code, engine.status_reply)
                    return
                self._reply(HTTPStatus.NOT_FOUND, {})

            def _reply(self, code, body):
                payload = json.dumps(body).encode("utf-8")
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.base = f"http://127.0.0.1:{self.server.server_port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *_exc):
        self.server.shutdown()
        self.server.server_close()
        return False


def _probe(engine: FakeEngine, **kwargs):
    return audio_gen_status.probe_engine_audio_gen(engine.base, comfy_execute._http_json, **kwargs)


def test_ready_when_node_and_model_are_present():
    with FakeEngine(status_reply={"modelReady": True, "modelDir": "E:/models/TTS/snapshots/main", "device": "cuda"}) as engine:
        status = _probe(engine)
    assert status["reason"] == "ready"
    assert status["available"] is True and status["modelReady"] is True
    assert status["modelDir"] == "E:/models/TTS/snapshots/main" and status["device"] == "cuda"
    assert status["engineUrl"] == engine.base and status["remote"] is False
    assert status["engineLabel"] == "本机引擎"
    assert status["message"] == "音乐/音效在引擎 本机引擎 上生成"


def test_model_missing_keeps_the_node_usable_and_never_downloads():
    with FakeEngine(status_reply={"modelReady": False, "modelDir": None, "device": "cuda"}) as engine:
        status = _probe(engine)
    assert status["reason"] == "model-missing"
    assert status["available"] is True and status["modelReady"] is False
    assert status["modelDir"] is None
    assert "设置" in status["message"] and "切换引擎地址" in status["message"]


def test_node_missing_does_not_call_the_status_route():
    with FakeEngine(node_present=False) as engine:
        status = _probe(engine)
    assert status["reason"] == "node-missing"
    assert status["available"] is False and status["modelReady"] is False
    assert engine.status_calls == 0
    assert "回退到本机生成" in status["message"]


def test_engine_unreachable_is_reported_not_raised():
    dead = FakeEngine()
    base = dead.base
    dead.server.server_close()  # 端口已关:连接被拒
    status = audio_gen_status.probe_engine_audio_gen(base, comfy_execute._http_json)
    assert status["reason"] == "engine-unreachable"
    assert status["available"] is False and status["modelReady"] is False
    assert status["detail"]


def test_node_present_but_status_route_broken_counts_as_not_ready():
    with FakeEngine(status_reply={"error": "boom"}, status_code=HTTPStatus.INTERNAL_SERVER_ERROR) as engine:
        status = _probe(engine)
    assert status["reason"] == "node-status-unavailable"
    assert status["available"] is True and status["modelReady"] is False


def test_remote_engine_is_labelled_by_host():
    status = audio_gen_status.build_status(
        "http://192.168.1.5:17000/", True, node_present=True,
        node_status={"modelReady": True, "modelDir": "x", "device": "cuda"})
    assert status["remote"] is True
    assert status["engineLabel"] == "192.168.1.5:17000"
    assert status["reason"] == "ready"


def test_reason_is_forced_when_given():
    status = audio_gen_status.build_status(
        "http://h:1", True, node_present=False, node_status=None,
        reason=audio_gen_status.REASON_ENGINE_UNREACHABLE)
    assert status["reason"] == "engine-unreachable" and status["available"] is False


def test_probe_defaults_to_the_effective_engine(monkeypatch: pytest.MonkeyPatch):
    with FakeEngine(status_reply={"modelReady": True, "modelDir": "d", "device": "cuda"}) as engine:
        monkeypatch.setattr(comfy_execute, "_engine_url", lambda: engine.base + "/")
        status = audio_gen_status.probe_engine_audio_gen(http_json=comfy_execute._http_json)
    assert status["engineUrl"] == engine.base and status["reason"] == "ready"


def test_server_registers_the_status_route():
    source = _SERVER_PY.read_text(encoding="utf-8")
    assert 'path == "/comfy/audio-gen/status"' in source
    assert "audio_gen_status.probe_engine_audio_gen()" in source
