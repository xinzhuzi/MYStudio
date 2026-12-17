# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available: see COMMERCIAL_LICENSE.md.
"""/comfy/engine/stop 路由契约(1217):用户显式点停止=带 claim_unmanaged 调 stop()。

应用没接管引擎时(Windows 常态:计划任务先于应用拉起)名下无进程,不带这个
标志的 stop() 是空操作——界面报「引擎仍在运行」而引擎没停。退出收摊、重启、
复位走的 stop() 不带标志(不认领名下没有的引擎)。
"""
from __future__ import annotations

from types import SimpleNamespace

from comfyui import engine_manager as em


def test_stop_route_passes_claim_unmanaged(monkeypatch):
    from image_gen.server import Handler

    calls = []

    def stop(**kwargs):
        calls.append(kwargs)
        return {"running": False, "stopped": True}

    monkeypatch.setattr(em, "engine_manager", lambda: SimpleNamespace(stop=stop))
    stub = Handler.__new__(Handler)
    sent: list[dict] = []
    stub._send_json = lambda payload, status=200: sent.append(payload)  # type: ignore[method-assign]
    stub._send_error_json = lambda status, message, code="error": sent.append({"error": message})  # type: ignore[method-assign]

    stub._comfy("POST", "/comfy/engine/stop", {}, {})

    assert calls == [{"claim_unmanaged": True}]
    assert sent == [{"running": False, "stopped": True}]
