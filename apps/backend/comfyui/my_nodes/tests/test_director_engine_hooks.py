# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""Exercise the director's real hooks with only ComfyUI's modules stubbed."""

import sys
from types import SimpleNamespace

import pytest

from comfyui.my_nodes.nodes.director_run import NEEDED_CLASSES, bind_engine_hooks


@pytest.fixture
def engine(monkeypatch, tmp_path):
    classes = dict.fromkeys(NEEDED_CLASSES, object)
    sent = []

    class PromptServer:
        instance = SimpleNamespace(send_sync=lambda event, data: sent.append((event, data)))

    monkeypatch.setitem(sys.modules, "server", SimpleNamespace(PromptServer=PromptServer))
    monkeypatch.setitem(sys.modules, "nodes", SimpleNamespace(NODE_CLASS_MAPPINGS=classes))
    monkeypatch.setitem(sys.modules, "folder_paths", SimpleNamespace(
        get_output_directory=lambda: str(tmp_path / "output"),
        get_input_directory=lambda: str(tmp_path / "input"),
    ))
    return classes, sent


def test_send_event_forwards_all_director_events(engine):
    _, sent = engine
    _, hooks = bind_engine_hooks()
    assert hooks.send_event is not None
    events = [
        ("daoyan_progress", {"node_id": "7", "done": 1, "total": 2}),
        ("daoyan_preview", {"node_id": "7", "url": "/view?filename=frame.png"}),
        ("daoyan_artifacts", {"node_id": "7", "artifacts": {"p1": "draft.mp4"}}),
    ]
    for event, payload in events:
        hooks.send_event(event, payload)

    assert sent == events


def test_save_image_returns_first_preview_metadata(engine):
    classes, _ = engine
    frames = [object(), object()]
    first = {"filename": "ch01_00001_.png", "subfolder": "daoyan_preview", "type": "output"}
    second = {**first, "filename": "ch01_00002_.png"}

    class SaveImage:
        def save_images(self, images, filename_prefix):
            assert images is frames
            assert filename_prefix == "daoyan_preview/ch01"
            return {"ui": {"images": [first, second]}, "result": (images,)}

    classes["SaveImage"] = SaveImage
    _, hooks = bind_engine_hooks()
    assert hooks.save_image is not None
    assert hooks.save_image(frames, "daoyan_preview/ch01") == first
