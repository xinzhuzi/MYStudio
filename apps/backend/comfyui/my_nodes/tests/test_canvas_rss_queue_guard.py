# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.

from __future__ import annotations

import asyncio
import heapq
import sys
from concurrent.futures import ThreadPoolExecutor
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from threading import Condition, Event, RLock
from types import ModuleType, SimpleNamespace

import pytest
from aiohttp import StreamReader, web
from aiohttp.base_protocol import BaseProtocol
from aiohttp.test_utils import make_mocked_request

_NODES = Path(__file__).resolve().parents[1]
_GUARD = _NODES / "canvas_rss_queue_guard.py"
_DENIED = "Canvas RSS measurement does not accept prompt submissions"
_ITEM = (0, "synthetic-job", {"prompt": "synthetic-body"}, {}, [], {})


def _load(path: Path) -> ModuleType:
    spec = spec_from_file_location(path.stem, path)
    assert spec is not None and spec.loader is not None
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def guard_module():
    return _load(_GUARD)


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
    class QueueMeta(type):
        def __setattr__(cls, name, value):
            if name == "put" and getattr(cls, "ignore_put_patch", False):
                return
            super().__setattr__(name, value)
            if name == "put" and (after_patch := getattr(cls, "after_put_patch", None)):
                after_patch()

    class PromptQueue(FakePromptQueue, metaclass=QueueMeta):
        # Fresh class for each permanent installation, with the same own methods.
        put = FakePromptQueue.put
        get_tasks_remaining = FakePromptQueue.get_tasks_remaining

    body_log_calls = []
    prompt_log = _load(_NODES / "prompt_log_server.py")
    monkeypatch.setitem(sys.modules, "execution", SimpleNamespace(PromptQueue=PromptQueue))
    monkeypatch.setattr(prompt_log, "_log_prompt", lambda _: body_log_calls.append(True))
    prompt_log.install()

    events = []

    @web.middleware
    async def existing_middleware(request, handler):
        events.append("middleware")
        return await handler(request)

    app = web.Application(middlewares=[existing_middleware])
    server = SimpleNamespace(app=app)
    server.prompt_queue = PromptQueue(server)

    async def submit(request):
        events.append("handler")
        body = await request.json()
        server.prompt_queue.put((0, "synthetic-job", body, {}, [], {}))
        return web.Response(status=200)

    async def queue_status(request):
        return web.json_response({"remaining": server.prompt_queue.get_tasks_remaining()})

    for path in ("/prompt", "/api/prompt"):
        app.router.add_post(path, submit)
        app.router.add_get(path, queue_status)
    return SimpleNamespace(
        server=server, app=app, queue=server.prompt_queue, queue_class=PromptQueue,
        events=events, body_log_calls=body_log_calls,
    )


def _request(app, method, path):
    async def dispatch():
        loop = asyncio.get_running_loop()
        payload = StreamReader(BaseProtocol(loop), limit=1024, loop=loop)
        payload.feed_data(b'{"prompt":"synthetic-body"}')
        payload.feed_eof()
        request = make_mocked_request(method, path, app=app, payload=payload)
        app.freeze()
        return await app._handle(request), payload

    return asyncio.run(dispatch())


@pytest.mark.parametrize("path", ["/prompt", "/api/prompt?fixture=1"])
def test_explicit_seal_rejects_before_middleware_json_and_body_log(engine, guard_module, path, capsys):
    capsys.readouterr()
    guard_module.install(engine.app, engine.queue_class, engine.queue)

    response, payload = _request(engine.app, "POST", path)

    assert response.status == 503
    assert response.text == _DENIED
    assert not engine.events
    assert not payload.at_eof()
    assert not engine.body_log_calls
    assert engine.queue.get_tasks_remaining() == 0
    assert capsys.readouterr() == ("", "")


def test_uninstalled_stack_still_parses_logs_and_enqueues(engine, guard_module):
    response, payload = _request(engine.app, "POST", "/prompt")

    assert response.status == 200
    assert payload.at_eof()
    assert engine.events == ["middleware", "handler"]
    assert engine.body_log_calls == [True]
    assert engine.queue.get_tasks_remaining() == 1


def test_direct_put_rejects_validated_item_before_body_logging(engine, guard_module, capsys):
    capsys.readouterr()
    guard_module.install(engine.app, engine.queue_class, engine.queue)

    with pytest.raises(RuntimeError, match=_DENIED):
        engine.queue.put(_ITEM)

    assert not engine.body_log_calls
    assert engine.queue.get_tasks_remaining() == 0
    assert capsys.readouterr() == ("", "")


def test_validated_producer_resuming_after_install_cannot_enqueue(engine, guard_module):
    validated = Event()
    resume = Event()

    def finish_submission():
        item = _ITEM
        validated.set()
        assert resume.wait(timeout=3)
        engine.server.prompt_queue.put(item)

    with ThreadPoolExecutor(max_workers=1) as pool:
        submission = pool.submit(finish_submission)
        try:
            assert validated.wait(timeout=3)
            prove_empty = guard_module.install(engine.app, engine.queue_class, engine.queue)
            assert prove_empty(engine.queue)
        finally:
            resume.set()
        with pytest.raises(RuntimeError, match=_DENIED):
            submission.result(timeout=3)

    assert not engine.body_log_calls
    assert prove_empty(engine.queue)


def test_sealed_app_preserves_read_only_prompt_status(engine, guard_module):
    guard_module.install(engine.app, engine.queue_class, engine.queue)

    response, payload = _request(engine.app, "GET", "/api/prompt")

    assert response.status == 200
    assert response.text == '{"remaining": 0}'
    assert engine.events == ["middleware"]
    assert not payload.at_eof()


@pytest.mark.parametrize("running", [False, True], ids=["pending", "running"])
def test_empty_proof_is_for_the_registered_queue_and_counts_all_work(engine, guard_module, running):
    with engine.queue.mutex:
        if running:
            engine.queue.currently_running[0] = _ITEM
        else:
            engine.queue.queue.append(_ITEM)
    prove_empty = guard_module.install(engine.app, engine.queue_class, engine.queue)

    assert not prove_empty(engine.queue)
    assert not prove_empty(engine.queue_class(engine.server))
    with engine.queue.mutex:
        engine.queue.queue.clear()
        engine.queue.currently_running.clear()
    assert prove_empty(engine.queue)
    assert not engine.body_log_calls


@pytest.mark.parametrize("count", [False, 0.0, -1, "0"])
def test_empty_proof_requires_exact_int_zero(engine, guard_module, count):
    engine.queue_class.get_tasks_remaining = lambda _: count
    prove_empty = guard_module.install(engine.app, engine.queue_class, engine.queue)

    assert not prove_empty(engine.queue)


def test_frozen_middleware_stack_rejects_late_installation(engine, guard_module):
    # aiohttp pre_freeze alone prepares and freezes the middleware stack.
    engine.app.pre_freeze()
    assert not engine.app.frozen

    with pytest.raises(RuntimeError, match="unfrozen app"):
        guard_module.install(engine.app, engine.queue_class, engine.queue)


def test_install_rejects_a_queue_not_registered_on_the_injected_app(engine, guard_module):
    with pytest.raises(RuntimeError, match="queue registration"):
        guard_module.install(web.Application(), engine.queue_class, engine.queue)
    with pytest.raises(RuntimeError, match="queue registration"):
        guard_module.install(engine.app, engine.queue_class, engine.queue_class(engine.server))
    with pytest.raises(RuntimeError, match="exact queue class"):
        guard_module.install(engine.app, FakePromptQueue, engine.queue)


def test_duplicate_installation_rejects_without_unsealing(engine, guard_module):
    prove_empty = guard_module.install(engine.app, engine.queue_class, engine.queue)

    with pytest.raises(RuntimeError, match="already attempted"):
        guard_module.install(engine.app, engine.queue_class, engine.queue)

    assert prove_empty(engine.queue)
    with pytest.raises(RuntimeError, match=_DENIED):
        engine.queue.put(_ITEM)
    response, _ = _request(engine.app, "POST", "/api/prompt")
    assert response.status == 503
    assert not engine.body_log_calls


def test_partial_install_retains_put_seal_and_cannot_be_retried(engine, guard_module):
    engine.queue_class.after_put_patch = engine.app.pre_freeze

    with pytest.raises(RuntimeError, match="installation incomplete"):
        guard_module.install(engine.app, engine.queue_class, engine.queue)
    with pytest.raises(RuntimeError, match=_DENIED):
        engine.queue.put(_ITEM)
    with pytest.raises(RuntimeError, match="already attempted"):
        guard_module.install(engine.app, engine.queue_class, engine.queue)
    assert not engine.body_log_calls


def test_silent_class_patch_failure_cannot_return_an_installation_proof(engine, guard_module):
    engine.queue_class.ignore_put_patch = True

    with pytest.raises(RuntimeError, match="installation incomplete"):
        guard_module.install(engine.app, engine.queue_class, engine.queue)


@pytest.mark.parametrize(
    "drift",
    ["class_put", "instance_put", "class_count", "instance_count", "registered_queue", "mutex", "middleware"],
)
def test_observed_installation_drift_permanently_invalidates_proof(engine, guard_module, monkeypatch, drift):
    prove_empty = guard_module.install(engine.app, engine.queue_class, engine.queue)
    assert prove_empty(engine.queue)

    with monkeypatch.context() as patch:
        if drift == "class_put":
            patch.setattr(engine.queue_class, "put", FakePromptQueue.put)
        elif drift == "instance_put":
            patch.setattr(engine.queue, "put", engine.queue.put)
        elif drift == "class_count":
            patch.setattr(engine.queue_class, "get_tasks_remaining", lambda _: 0)
        elif drift == "instance_count":
            patch.setattr(engine.queue, "get_tasks_remaining", lambda: 0)
        elif drift == "registered_queue":
            patch.setattr(engine.server, "prompt_queue", engine.queue_class(engine.server))
        elif drift == "mutex":
            patch.setattr(engine.queue, "mutex", RLock())
        else:
            engine.app.middlewares.reverse()
        assert not prove_empty(engine.queue)
    if drift == "middleware":
        engine.app.middlewares.reverse()
    assert not prove_empty(engine.queue)


def test_status_reports_intact_with_an_exact_remaining_count(engine, guard_module):
    prove_empty = guard_module.install(engine.app, engine.queue_class, engine.queue)

    assert prove_empty.status(engine.queue) == {"intact": True, "remaining": 0}
    unregistered = prove_empty.status(engine.queue_class(engine.server))
    assert unregistered == {"intact": False, "remaining": None}
    assert prove_empty.status(engine.queue) == {"intact": True, "remaining": 0}
    with engine.queue.mutex:
        engine.queue.queue.append(_ITEM)
        engine.queue.currently_running[0] = _ITEM

    state = prove_empty.status(engine.queue)
    assert state == {"intact": True, "remaining": 2}
    assert type(state["remaining"]) is int
    assert not prove_empty(engine.queue)
    with engine.queue.mutex:
        engine.queue.queue.clear()
        engine.queue.currently_running.clear()
    assert prove_empty.status(engine.queue) == {"intact": True, "remaining": 0}
    assert prove_empty(engine.queue)


@pytest.mark.parametrize("count", [False, 0.0, -1, "0"])
def test_status_latches_an_unreadable_count_like_the_empty_proof(engine, guard_module, count):
    prove_empty = guard_module.install(engine.app, engine.queue_class, engine.queue)
    engine.queue_class.get_tasks_remaining = lambda _: count

    assert prove_empty.status(engine.queue) == {"intact": False, "remaining": None}
    engine.queue_class.get_tasks_remaining = FakePromptQueue.get_tasks_remaining
    assert prove_empty.status(engine.queue) == {"intact": False, "remaining": None}
    assert not prove_empty(engine.queue)


def test_status_reports_removed_middleware_without_consulting_the_count(engine, guard_module):
    counted = []

    def counting(self):
        counted.append(True)
        return FakePromptQueue.get_tasks_remaining(self)

    engine.queue_class.get_tasks_remaining = counting
    prove_empty = guard_module.install(engine.app, engine.queue_class, engine.queue)
    assert prove_empty.status(engine.queue) == {"intact": True, "remaining": 0}
    assert counted == [True]
    engine.app.middlewares.remove(engine.app.middlewares[0])
    counted.clear()

    assert prove_empty.status(engine.queue) == {"intact": False, "remaining": None}
    assert not counted
    engine.app.middlewares.insert(0, guard_module._reject_prompt_requests)
    assert prove_empty.status(engine.queue) == {"intact": False, "remaining": None}
    assert not counted
    assert not prove_empty(engine.queue)
