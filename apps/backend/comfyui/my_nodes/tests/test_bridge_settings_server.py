"""Exercise the registered route without reading a real user's bridge config."""

import asyncio
import sys
from types import SimpleNamespace

import pytest

from comfyui.my_nodes import bridge_settings_server as server


@pytest.mark.parametrize("status", [200, 500])
def test_config_route_never_cached(monkeypatch, status):
    handlers = {}
    routes = SimpleNamespace(get=lambda path: lambda fn: handlers.setdefault(path, fn))
    prompt = SimpleNamespace(instance=SimpleNamespace(routes=routes))
    monkeypatch.setitem(sys.modules, "server", SimpleNamespace(PromptServer=prompt))
    monkeypatch.setattr(server, "_installed", False)

    def payload():
        if status == 500:
            raise OSError("fixture unavailable")
        return {"bridgeUrl": "http://127.0.0.1:17595", "bridgeToken": ""}

    monkeypatch.setattr(server, "config_payload", payload)
    server.install()
    response = asyncio.run(handlers["/my_bridge/config"](None))
    assert response.status == status
    assert response.headers.get("Cache-Control") == "no-store"
