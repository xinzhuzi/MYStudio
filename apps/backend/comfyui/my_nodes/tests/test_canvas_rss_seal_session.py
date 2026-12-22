# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.

from __future__ import annotations

import asyncio
import heapq
import importlib
import importlib.util
import itertools
import json
import sys
from pathlib import Path
from threading import Condition, RLock
from types import ModuleType, SimpleNamespace

import pytest
from aiohttp import StreamReader, web
from aiohttp.base_protocol import BaseProtocol
from aiohttp.test_utils import make_mocked_request

_NODES = Path(__file__).resolve().parents[1]
_SESSION_VAR = "MYSTUDIO_CANVAS_RSS_SESSION_DIR"
_STATUS_ROUTE = "/my-nodes/canvas-rss/seal"
_DENIED = "Canvas RSS measurement does not accept prompt submissions"
_ITEM = (0, "synthetic-job", {"prompt": "synthetic-body"}, {}, [], {})
_SESSION_DIR = "/tmp/canvas-rss-seal-session-fixture"
_PACKAGE_NAMES = itertools.count()


def _load(path: Path) -> ModuleType:
    spec = importlib.util.spec_from_file_location(path.stem, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def seal(request):
    # Load under a throwaway package name so that the module's relative import
    # of the guard resolves to a sibling copy, as it does in custom_nodes/my-nodes.
    package_name = f"_seal_session_uut_{next(_PACKAGE_NAMES)}"
    package = ModuleType(package_name)
    package.__path__ = [str(_NODES)]
    sys.modules[package_name] = package
    spec = importlib.util.spec_from_file_location(
        f"{package_name}.canvas_rss_seal_session", _NODES / "canvas_rss_seal_session.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    request.addfinalizer(
        lambda: [
            sys.modules.pop(name)
            for name in list(sys.modules)
            if name == package_name or name.startswith(f"{package_name}.")
        ]
    )
    guard_name = f"{package_name}.canvas_rss_queue_guard"
    return SimpleNamespace(
        module=module,
        guard_name=guard_name,
        guard=lambda: importlib.import_module(guard_name),
    )


class FakePromptQueue:
    def __init__(self, server):
        self.server = server
        self.mutex = RLock()
        self.not_empty = Condition(self.mutex)
        self.queue = []
        self.currently_running = {}

    def put(self, item):
        with self.mutex:
            heapq.heappush(self.queue, item)
            self.not_empty.notify()

    def get_tasks_remaining(self):
        with self.mutex:
            return len(self.queue) + len(self.currently_running)


@pytest.fixture
def engine(monkeypatch):
    class PromptQueue(FakePromptQueue):
        # Fresh class per test; the guard requires both own methods on the exact class.
        put = FakePromptQueue.put
        get_tasks_remaining = FakePromptQueue.get_tasks_remaining

    body_log_calls = []
    prompt_log = _load(_NODES / "prompt_log_server.py")
    monkeypatch.setitem(sys.modules, "execution", SimpleNamespace(PromptQueue=PromptQueue))
    monkeypatch.setattr(prompt_log, "_log_prompt", lambda _: body_log_calls.append(True))
    prompt_log.install()

    @web.middleware
    async def existing_middleware(request, handler):
        return await handler(request)

    app = web.Application(middlewares=[existing_middleware])
    server = SimpleNamespace(app=app, routes=web.RouteTableDef())
    server.prompt_queue = PromptQueue(server)
    monkeypatch.setitem(
        sys.modules, "server", SimpleNamespace(PromptServer=SimpleNamespace(instance=server))
    )

    async def submit(request):
        body = await request.json()
        server.prompt_queue.put((0, "synthetic-job", body, {}, [], {}))
        return web.Response(status=200)

    for path in ("/prompt", "/api/prompt"):
        app.router.add_post(path, submit)
    return SimpleNamespace(
        server=server, app=app, queue=server.prompt_queue, queue_class=PromptQueue,
        body_log_calls=body_log_calls, existing_middleware=existing_middleware,
    )


def _request(app, method, path):
    async def dispatch():
        loop = asyncio.get_running_loop()
        payload = StreamReader(BaseProtocol(loop), limit=1024, loop=loop)
        payload.feed_data(b'{"prompt":"synthetic-body"}')
        payload.feed_eof()
        request = make_mocked_request(method, path, app=app, payload=payload)
        app.freeze()
        return await app._handle(request)

    return asyncio.run(dispatch())


@pytest.mark.parametrize("raw", [None, ""], ids=["absent", "empty"])
def test_absent_session_variable_changes_nothing(seal, engine, monkeypatch, raw):
    # An empty value cannot be a directory; the 1222 ruling counts it as absent.
    if raw is None:
        monkeypatch.delenv(_SESSION_VAR, raising=False)
    else:
        monkeypatch.setenv(_SESSION_VAR, raw)
    monkeypatch.delitem(sys.modules, "execution")
    monkeypatch.delitem(sys.modules, "server")
    logging_put = engine.queue_class.put

    assert seal.module.install_if_requested() is None

    assert engine.queue_class.put is logging_put
    assert engine.app.middlewares == [engine.existing_middleware]
    assert not engine.server.routes
    assert seal.guard_name not in sys.modules
    assert "server" not in sys.modules and "execution" not in sys.modules
    response = _request(engine.app, "POST", "/prompt")
    assert response.status == 200
    assert engine.queue.get_tasks_remaining() == 1
    assert engine.body_log_calls == [True]


def test_present_session_variable_seals_queue_middleware_and_status_route(seal, engine, monkeypatch):
    monkeypatch.setenv(_SESSION_VAR, _SESSION_DIR)

    proof = seal.module.install_if_requested()

    guard = seal.guard()
    assert callable(proof)
    assert engine.queue_class.put is guard._reject_put
    assert engine.app.middlewares[0] is guard._reject_prompt_requests
    registered = [(route.method, route.path) for route in engine.server.routes]
    assert registered == [("GET", _STATUS_ROUTE)]
    engine.app.add_routes(engine.server.routes)  # As PromptServer.add_routes() does after custom nodes.

    response = _request(engine.app, "GET", _STATUS_ROUTE)
    assert response.status == 200
    assert json.loads(response.text) == {"intact": True, "remaining": 0}
    assert response.headers["Cache-Control"] == "no-store"
    assert _request(engine.app, "POST", "/api/prompt").status == 503
    assert not engine.body_log_calls
    assert engine.queue.get_tasks_remaining() == 0
    assert proof(engine.queue) is True


def test_seal_replaces_the_logging_put_wrapper_without_calling_it(seal, engine, monkeypatch, capsys):
    monkeypatch.setenv(_SESSION_VAR, _SESSION_DIR)
    logging_put = engine.queue_class.put
    assert logging_put is not FakePromptQueue.put
    capsys.readouterr()

    seal.module.install_if_requested()
    with pytest.raises(RuntimeError, match=_DENIED):
        engine.queue.put(_ITEM)
    assert engine.queue_class.put is not logging_put
    assert not engine.body_log_calls
    assert engine.queue.get_tasks_remaining() == 0
    assert capsys.readouterr() == ("", "")
    assert _request(engine.app, "POST", "/prompt").status == 503
    assert not engine.body_log_calls


def test_bystander_holding_the_queue_instance_is_rejected_too(seal, engine, monkeypatch, capsys):
    # comfyui-videohelpersuite/videohelpersuite/utils.py grabs the queue instance at
    # import (:167) and looks put up on it at the call site (:192).
    bystander = SimpleNamespace(prompt_queue=engine.server.prompt_queue)
    monkeypatch.setenv(_SESSION_VAR, _SESSION_DIR)
    capsys.readouterr()

    seal.module.install_if_requested()
    with pytest.raises(RuntimeError, match=_DENIED):
        bystander.prompt_queue.put(_ITEM)

    assert not engine.body_log_calls
    assert engine.queue.get_tasks_remaining() == 0
    assert capsys.readouterr() == ("", "")


@pytest.mark.parametrize("failure", ["frozen-middlewares", "missing-instance"])
def test_install_failure_stops_startup_with_system_exit(seal, engine, monkeypatch, capsys, failure):
    monkeypatch.setenv(_SESSION_VAR, _SESSION_DIR)
    logging_put = engine.queue_class.put
    if failure == "frozen-middlewares":
        engine.app.pre_freeze()  # aiohttp pre_freeze alone freezes the middleware stack.
    else:
        monkeypatch.setitem(
            sys.modules, "server", SimpleNamespace(PromptServer=SimpleNamespace(instance=None))
        )

    with pytest.raises(SystemExit) as excinfo:
        seal.module.install_if_requested()

    assert excinfo.value.code not in (None, 0)
    assert engine.queue_class.put is logging_put
    assert not engine.server.routes
    assert "[MYcanvasRSS]" in capsys.readouterr().err


def test_status_route_exposes_only_intact_and_remaining(seal, engine, monkeypatch):
    monkeypatch.setenv(_SESSION_VAR, _SESSION_DIR)
    seal.module.install_if_requested()
    engine.app.add_routes(engine.server.routes)

    intact = json.loads(_request(engine.app, "GET", _STATUS_ROUTE).text)

    assert set(intact) == {"intact", "remaining"}
    assert intact == {"intact": True, "remaining": 0}

    monkeypatch.setattr(engine.queue_class, "put", FakePromptQueue.put)
    drifted = json.loads(_request(engine.app, "GET", _STATUS_ROUTE).text)
    assert set(drifted) == {"intact", "remaining"}
    assert drifted == {"intact": False, "remaining": None}


def test_seal_is_installed_after_every_existing_put_wrapper():
    source = (_NODES / "__init__.py").read_text(encoding="utf-8")
    seal_call = source.rfind("_canvas_rss_seal_session.install_if_requested()")

    assert seal_call != -1
    assert source.rfind("_prompt_log_server.install()") < seal_call
    assert source.rfind("_line_mode_server.install()") < seal_call
