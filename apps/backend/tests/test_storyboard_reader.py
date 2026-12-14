# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""Remote workflow webviews get a short-lived read of one chapter, never a control token."""

import hashlib
import secrets
import time

import pytest

from comfyui import bridge_sidepanel
from engines.image_engine import comfyui_bridge
from image_gen import server

ORIGIN = "https://engine.example"
SHOTS = "/comfy/bridge/storyboards"


class Request(server.Handler):
    def __init__(self, path, headers, payload=None):
        self.path = path
        self.headers = headers
        self.payload = payload

    def _read_json(self):
        return self.payload

    def _send_json(self, payload, status=200):
        self.result = status, payload


@pytest.fixture
def reader(monkeypatch):
    local, page = secrets.token_hex(32), secrets.token_hex(32)
    monkeypatch.setattr(server, "local_token", lambda: local)
    monkeypatch.setattr(server, "_remote_sidecar_base_url", lambda: None)
    monkeypatch.setattr(comfyui_bridge, "remote_engine_url_from_settings", lambda: ORIGIN)
    snapshot = {
        "originProjectId": "p", "currentEpisodeId": "e", "updatedAt": int(time.time() * 1000),
        "shots": [{"id": "s", "episodeId": "e"}, {"id": "s2", "episodeId": "other"}],
        "audio": {"assets": []}, "lastActions": [{"id": 1}],
    }
    monkeypatch.setattr(bridge_sidepanel, "snapshot", lambda: snapshot)
    host = Request(SHOTS + "/reader", {"Authorization": "Bearer " + local}, {
        "origin": ORIGIN, "originProjectId": "p", "currentEpisodeId": "e",
        "digest": hashlib.sha256(page.encode()).hexdigest(),
    })
    guest = Request(SHOTS, {"Origin": ORIGIN, "Authorization": "Storyboard " + page})
    return host, guest, snapshot


def test_only_authenticated_host_can_enable_a_chapter_read(reader):
    host, guest, _ = reader
    guest.do_GET()
    assert guest.result[0] == 403
    host.do_POST()
    assert host.result == (200, {"accepted": True})
    assert not guest._authorized()
    guest.do_GET()
    status, data = guest.result
    assert status == 200
    assert data["shots"] == [{"id": "s", "episodeId": "e"}]
    assert "audio" not in data and "lastActions" not in data
    guest.headers["X-Manying-Image-Token"] = server.local_token()
    guest.do_GET()
    assert guest.result == (200, data)
    guest.headers.pop("X-Manying-Image-Token")
    guest.do_POST()
    assert guest.result[0] == 403
    guest.path = "/comfy/bridge/actions"
    guest.do_GET()
    assert guest.result[0] == 403


@pytest.mark.parametrize("change", ["project", "chapter", "site", "disabled", "expired", "wrong", "local", "stale"])
def test_read_scope_is_checked_against_live_snapshot_and_engine(reader, monkeypatch, change):
    host, guest, snapshot = reader
    host.do_POST()
    assert host.result[0] == 200
    if change == "project":
        snapshot["originProjectId"] = "other"
    elif change == "chapter":
        snapshot["currentEpisodeId"] = "other"
    elif change == "site":
        guest.headers["Origin"] = "https://other.example"
    elif change == "disabled":
        monkeypatch.setattr(comfyui_bridge, "remote_engine_url_from_settings", lambda: None)
    elif change == "expired":
        from comfyui import storyboard_reader
        monkeypatch.setattr(storyboard_reader, "monotonic", lambda: time.monotonic() + 30)
    elif change == "local":
        monkeypatch.setattr(server, "local_token", lambda: "")
    elif change == "stale":
        snapshot["updatedAt"] = 1
    else:
        guest.headers["Authorization"] = "Storyboard " + secrets.token_hex(32)
    guest.do_GET()
    assert guest.result[0] == 403


def test_chapter_list_projects_only_fields_needed_for_display(reader):
    host, guest, snapshot = reader
    snapshot["shots"][0].update(label="S01", imageReady=True, videoReady=False,
                                humanApproved=True, voiceBound=True, sfxBound=False, queueAction="retry")
    host.do_POST()
    guest.do_GET()
    assert guest.result[1]["shots"] == [{
        "id": "s", "episodeId": "e", "label": "S01", "imageReady": True, "videoReady": False,
    }]
    assert snapshot["shots"][0]["humanApproved"] is True


def test_remote_control_header_cannot_enrol_a_reader(reader, monkeypatch):
    host, guest, _ = reader
    remote = secrets.token_hex(32)
    monkeypatch.setattr(server, "_remote_sidecar_base_url", lambda: ORIGIN)
    monkeypatch.setattr(server, "_remote_sidecar_token_from_file", lambda: remote)
    host.headers = {"X-Manying-Image-Token": remote, "Origin": ORIGIN}
    assert host._authorized()
    host.do_POST()
    assert host.result[0] == 403
    guest.do_GET()
    assert guest.result[0] == 403
