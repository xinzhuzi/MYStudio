"""Upscale intent and legacy graph protection: no model/GPU required."""
import importlib.util
import sys
import types
from pathlib import Path
from unittest.mock import Mock

import pytest

ROOT = Path(__file__).resolve().parents[1]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def policy():
    return load("qi21_upscale_policy_test", ROOT / "qi21_upscale_policy.py")


@pytest.mark.parametrize("mode,kind,base,expected", [
    (None, "", "道具", False), ("自动", "tool", "自由", False),
    ("自动", "prop", "人物海报", False), ("自动", "role", "人物海报", True),
    ("自动", "", "自由", True), ("开启", "tool", "道具", True),
    ("关闭", "role", "人物海报", False), ("关闭", "prop", "道具", False),
])
def test_intent_matrix(policy, mode, kind, base, expected):
    assert policy.resolve_upscale(mode, kind, base) is expected


def test_invalid_mode_rejected(policy):
    with pytest.raises(ValueError, match="超分"):
        policy.resolve_upscale("yes", "tool", "道具")


def old_graph():
    return {
        "type": {"class_type": "MyQi21DaojieBase", "inputs": {"base": "道具"}},
        "tile": {"class_type": "GemTiledUpscale", "inputs": {"image": ["decode", 0]}},
        "decode": {"class_type": "VAEDecode", "inputs": {"samples": ["type", 0]}},
        "save": {"class_type": "SaveImage", "inputs": {"images": ["tile", 0], "filename_prefix": "up"}},
        "base": {"class_type": "SaveImage", "inputs": {"images": ["decode", 0], "filename_prefix": "base"}},
    }


def test_legacy_guard_is_copy_on_write_and_idempotent(policy):
    original = old_graph()
    guarded = policy.guard_upscale_graph(original, asset_kind="tool")
    assert original["save"]["class_type"] == "SaveImage"
    assert guarded["base"] == original["base"]
    assert guarded["save"]["class_type"] == "MyQi21UpscaleGate"
    assert guarded["save"]["inputs"]["型名"] == ["type", 5]
    assert guarded["save"]["inputs"]["mode"] == "自动"
    assert policy.guard_upscale_graph(guarded) == guarded
    assert policy.guard_upscale_graph(guarded, mode="开启")["save"]["inputs"]["mode"] == "开启"


def test_unrelated_graph_unchanged(policy):
    graph = {"1": {"class_type": "SaveImage", "inputs": {"images": ["2", 0]}}}
    assert policy.guard_upscale_graph(graph) is graph


def test_lazy_gate_never_requests_or_saves_disabled_branch(monkeypatch, policy):
    pkg = types.ModuleType("qi21_gate_test")
    pkg.__path__ = [str(ROOT)]
    monkeypatch.setitem(sys.modules, "qi21_gate_test", pkg)
    node = load("qi21_gate_test.nodes.my_qi21_upscale_gate", ROOT / "nodes/my_qi21_upscale_gate.py")
    saver = Mock()
    saver.save_images.return_value = {"ui": {"images": [{"filename": "up.png"}]}}
    monkeypatch.setitem(sys.modules, "nodes", types.SimpleNamespace(SaveImage=lambda: saver))
    gate = node.MyQi21UpscaleGate()
    assert gate.INPUT_TYPES()["required"]["images"][1]["lazy"] is True
    assert gate.check_lazy_status(mode="自动", 型名="道具", images=None) == []
    assert gate.save(mode="自动", 型名="道具", images=None) == {"ui": {"images": []}}
    saver.save_images.assert_not_called()
    assert gate.check_lazy_status(mode="开启", 型名="道具", images=None) == ["images"]
    image = object()
    assert gate.check_lazy_status(mode="开启", 型名="道具", images=image) == []
    gate.save(mode="开启", 型名="道具", images=image, filename_prefix="explicit")
    saver.save_images.assert_called_once_with(image, "explicit", None, None)


def test_product_templates_cannot_bypass_gate():
    import json
    workflows = ROOT.parent / "workflows"
    paths = list(workflows.rglob("qwen21-*-api.json"))
    paths = [p for p in paths if p.name in ("qwen21-道劫-t2i-api.json", "qwen21-道劫-i2i-api.json")]
    assert len(paths) == 2
    for path in paths:
        graph = json.loads(path.read_text())["graph"]
        assert graph["504"]["class_type"] == "MyQi21UpscaleGate"
        assert graph["504"]["inputs"]["mode"] == "自动"
        assert graph["504"]["inputs"]["型名"] == ["6:4010", 5]


def test_prompt_hook_rewrites_old_graph_and_rejects_ambiguous_type(policy):
    payload = {"prompt": old_graph(), "client_id": "test"}
    guarded = policy.guard_prompt(payload)
    assert guarded["client_id"] == "test"
    assert guarded["prompt"]["save"]["class_type"] == "MyQi21UpscaleGate"
    assert payload["prompt"]["save"]["class_type"] == "SaveImage"
    ambiguous = old_graph()
    ambiguous["other_type"] = {"class_type": "MyQi21DaojieBase", "inputs": {"base": "人物海报"}}
    ambiguous["tile"]["inputs"]["other"] = ["other_type", 0]
    assert policy.guard_prompt({"prompt": ambiguous})["prompt"] == {}


def test_prompt_hook_install_is_idempotent(monkeypatch, policy):
    server = types.SimpleNamespace(add_on_prompt_handler=Mock())
    monkeypatch.setitem(sys.modules, "server", types.SimpleNamespace(
        PromptServer=types.SimpleNamespace(instance=server)))
    assert policy.install() is True
    assert policy.install() is True
    server.add_on_prompt_handler.assert_called_once_with(policy.guard_prompt)


def test_legacy_guard_restores_actual_type_link(policy):
    graph = old_graph()
    graph["save"]["class_type"] = "MyQi21UpscaleGate"
    graph["save"]["inputs"].update(mode="开启", 型名="人物海报")
    guarded = policy.guard_upscale_graph(graph)
    assert guarded["save"]["inputs"]["mode"] == "开启"
    assert guarded["save"]["inputs"]["型名"] == ["type", 5]
    assert policy.guard_upscale_graph(guarded, mode="关闭")["save"]["inputs"]["mode"] == "关闭"
