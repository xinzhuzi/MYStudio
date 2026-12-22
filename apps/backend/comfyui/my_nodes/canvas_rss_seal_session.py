# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.

"""Seal prompt submission only for a canvas RSS measurement session."""

from __future__ import annotations

import os
import sys
from collections.abc import Callable

SESSION_ENV_VAR = "MYSTUDIO_CANVAS_RSS_SESSION_DIR"
STATUS_ROUTE = "/my-nodes/canvas-rss/seal"
_INSTALL_FAILED_EXIT = 78  # sysexits.h EX_CONFIG


def install_if_requested() -> Callable[..., bool] | None:
    """Leave the engine untouched without the session variable; otherwise seal it.

    With the variable set, seal the prompt queue through canvas_rss_queue_guard,
    register the read-only status route, and return the guard's empty-queue
    proof. Any failure raises SystemExit: the node loader swallows Exception
    and would otherwise let an unsealed engine start listening.
    """
    if not os.environ.get(SESSION_ENV_VAR):
        return None
    try:
        return _install()
    except Exception as error:  # noqa: BLE001 - Startup must stop for every failure.
        print(
            f"[MYcanvasRSS] 封口安装失败,引擎在监听前退出(退出码 {_INSTALL_FAILED_EXIT}):"
            f" {type(error).__name__}: {str(error)[:300]}",
            file=sys.stderr,
            flush=True,
        )
        raise SystemExit(_INSTALL_FAILED_EXIT) from error


def _install() -> Callable[..., bool]:
    from aiohttp import web
    from server import PromptServer
    import execution

    from . import canvas_rss_queue_guard

    server = PromptServer.instance
    queue = server.prompt_queue
    prove_empty = canvas_rss_queue_guard.install(server.app, execution.PromptQueue, queue)
    status = getattr(prove_empty, "status", None)
    if not callable(status):
        raise RuntimeError("Canvas RSS submission seal provides no status")

    @server.routes.get(STATUS_ROUTE)
    async def _seal_status(_request):
        return web.json_response(status(queue), headers={"Cache-Control": "no-store"})

    return prove_empty
