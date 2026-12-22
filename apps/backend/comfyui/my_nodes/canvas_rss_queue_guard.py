# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.

"""Opt-in submission seal for an owned ComfyUI measurement process."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from threading import Lock, RLock
from types import FunctionType
from typing import Protocol
from weakref import WeakSet

from aiohttp import web

_PROMPT_PATHS = frozenset(("/prompt", "/api/prompt"))
_DENIED = "Canvas RSS measurement does not accept prompt submissions"
_INSTALL_LOCK = Lock()
_ATTEMPTED_APPS: WeakSet[web.Application] = WeakSet()
_ATTEMPTED_CLASSES: WeakSet[type[_PromptQueue]] = WeakSet()
_RLOCK_TYPE = type(RLock())


class _PromptServer(Protocol):
    app: web.Application
    prompt_queue: _PromptQueue


class _PromptQueue(Protocol):
    server: _PromptServer
    mutex: RLock

    def put(self, item: object) -> None: ...

    def get_tasks_remaining(self) -> int: ...


@web.middleware
async def _reject_prompt_requests(
    request: web.Request,
    handler: Callable[[web.Request], Awaitable[web.StreamResponse]],
) -> web.StreamResponse:
    if request.method == "POST" and request.path in _PROMPT_PATHS:
        return web.Response(status=503, text=_DENIED)
    return await handler(request)


def _reject_put(self: _PromptQueue, item: object) -> None:
    raise RuntimeError(_DENIED)


def _has_method(queue: _PromptQueue, name: str, fn: FunctionType) -> bool:
    bound = getattr(queue, name, None)
    return (
        name not in vars(queue)
        and getattr(bound, "__func__", None) is fn
        and getattr(bound, "__self__", None) is queue
    )


def install(
    app: web.Application,
    queue_class: type[_PromptQueue],
    queue: _PromptQueue,
) -> Callable[[_PromptQueue], bool]:
    """Seal once before aiohttp freezes and before any producer can cache put.

    Do not continue startup if installation raises. Existing hooks are never
    removed on failure. The returned function proves only the registered
    queue's sealed-and-empty state; it does not return queue items or IDs. Its
    status attribute reports that same check as intact with the remaining
    count, and no count once the check has failed.
    """
    with _INSTALL_LOCK:
        if app in _ATTEMPTED_APPS or queue_class in _ATTEMPTED_CLASSES:
            raise RuntimeError("Canvas RSS submission seal already attempted")
        if app.middlewares.frozen:
            raise RuntimeError("Canvas RSS submission seal requires an unfrozen app")
        if type(queue) is not queue_class:
            raise RuntimeError("Canvas RSS submission seal requires the exact queue class")

        server = getattr(queue, "server", None)
        mutex = getattr(queue, "mutex", None)
        original_put = vars(queue_class).get("put")
        count_remaining = vars(queue_class).get("get_tasks_remaining")

        def registered_queue_is_current() -> bool:
            return (
                type(queue) is queue_class
                and getattr(queue, "server", None) is server
                and getattr(server, "app", None) is app
                and getattr(server, "prompt_queue", None) is queue
                and getattr(queue, "mutex", None) is mutex
            )

        if (
            not registered_queue_is_current()
            or not isinstance(mutex, _RLOCK_TYPE)
            or not isinstance(original_put, FunctionType)
            or not isinstance(count_remaining, FunctionType)
            or not _has_method(queue, "put", original_put)
            or not _has_method(queue, "get_tasks_remaining", count_remaining)
        ):
            raise RuntimeError("Canvas RSS submission seal cannot verify queue registration")

        def hooks_intact() -> bool:
            return (
                registered_queue_is_current()
                and vars(queue_class).get("put") is _reject_put
                and vars(queue_class).get("get_tasks_remaining") is count_remaining
                and _has_method(queue, "put", _reject_put)
                and _has_method(queue, "get_tasks_remaining", count_remaining)
                and bool(app.middlewares)
                and app.middlewares[0] is _reject_prompt_requests
            )

        with mutex:
            _ATTEMPTED_APPS.add(app)
            _ATTEMPTED_CLASSES.add(queue_class)
            try:
                # Never call the previous put: its outer wrapper logs the prompt.
                queue_class.put = _reject_put
                app.middlewares.insert(0, _reject_prompt_requests)
                installed = hooks_intact()
            except Exception:  # noqa: BLE001 - Do not surface upstream exception contents.
                installed = False
            if not installed:
                raise RuntimeError("Canvas RSS submission seal installation incomplete")

    intact = True

    def status(current_queue: _PromptQueue) -> dict[str, object]:
        nonlocal intact
        if current_queue is not queue:
            return {"intact": False, "remaining": None}

        with mutex:
            if not intact:
                return {"intact": False, "remaining": None}
            try:
                intact = hooks_intact()
                if not intact:
                    return {"intact": False, "remaining": None}
                remaining = count_remaining(queue)
                counted = type(remaining) is int and remaining >= 0
                intact = hooks_intact() and counted
                return {"intact": intact, "remaining": remaining if counted else None}
            except Exception:  # noqa: BLE001 - An unreadable count is never proof.
                intact = False
                return {"intact": False, "remaining": None}

    def prove_empty(current_queue: _PromptQueue) -> bool:
        state = status(current_queue)
        return state["intact"] is True and state["remaining"] == 0

    prove_empty.status = status  # type: ignore[attr-defined]
    return prove_empty
