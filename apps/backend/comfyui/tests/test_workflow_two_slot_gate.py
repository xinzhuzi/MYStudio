"""工作流两槽一致性契约(12-17-workflow-slot-consistency-audit)。

ComfyUI 前端给每个控件存两份值(列表槽 widgets_values / 具名槽 widgets_values_named)。
引擎画布按位置恢复读列表槽(实验开关 Comfy.Workflow.NamedValuesRestore 两机都没开),
桥模板生成器 flatten_canvas 读具名槽——分叉即「画布上看到的 ≠ 某条路径实际跑的」。
本契约钉住:两个根(workflows/、my_nodes/subgraphs/)下全部 GUI 件零分叉。

判法层 = apps/build/scripts/workflow_two_slot_gate.py(按路径载入;载入失败只让用到它的
测试失败)。钉现状件(gate.PINNED)只降不升:条数与键位钉在 PINNED_ROWS,恶化即红。
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[4]
GATE = REPO / "apps" / "build" / "scripts" / "workflow_two_slot_gate.py"


def _load_gate():
    spec = importlib.util.spec_from_file_location("workflow_two_slot_gate", GATE)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


gate = _load_gate()

# 钉现状件的分叉键(作用域, 节点号, 控件名);出处与不动的理由见 gate.PINNED 与任务档裁定表。
PINNED_ROWS = {
    "workflows/1_图片/Flux.3/flux3-文生图.json": {
        ("top", 12, "clip_name"), ("top", 9, "filename_prefix"), ("top", 20, "text"), ("top", 21, "text")},
    "workflows/1_图片/SenseNova/0_官方模板/image_sensenova_u16_t2i.json": {
        ("top", 42, "aspect_ratio")},
}


def _keys(rows):
    return {(r["scope"], r["id"], r["widget"]) for r in rows}


@pytest.mark.parametrize("a,b,same", [
    (True, 1, False), (False, 0, False), (True, True, True),
    (2, 2.0, True), (2, 3, False), ("x", "x", True), (None, None, True), ("1", 1, False),
])
def test_widget_eq_does_not_confuse_bool_with_number(a, b, same):
    assert gate.widget_eq(a, b) is same


def test_position_map_equal_lengths_is_positional():
    assert gate.position_map(["a", "b", "c"], [1, 2, 3], "X") == [0, 1, 2]


def test_position_map_list_carries_seed_control():
    assert gate.position_map(["seed", "steps"], [7, "fixed", 20], "KSampler") == [0, 2]


def test_position_map_power_lora_loader_add_button_is_last():
    keys = ["divider", "lora_1", "strength_1", gate.POWER_LORA_ADD_BUTTON]
    wv = ["", "a.safetensors", 1.0, "", gate.POWER_LORA_ADD_BUTTON]
    assert gate.position_map(keys, wv, gate.POWER_LORA_LOADER) == [0, 1, 2, 4]


def test_position_map_known_type_without_control_after_generate():
    order = gate.WIDGET_ORDER["ReCaVSRUpscale"]
    wv = [2.667, "none", 1, "fp16", "a", True, "b", 24]  # 8 项:少 control_after_generate
    assert len(wv) == len(order) - 1
    pos = gate.position_map(["scale", "seed", "decoder", "fps"], wv, "ReCaVSRUpscale")
    assert pos == [0, 2, 3, 7]


def test_position_map_unknown_shape_is_refused_not_guessed():
    assert gate.position_map(["a", "b"], [1, 2, 3, 4], "NeverSeenNode") is None


def test_comparer_same_ignores_the_img_key_only():
    named = {"images": [{"name": "A", "selected": True, "url": "u", "img": {}}]}   # 该控件在列表槽的值 = 图片数组本身
    assert gate.comparer_same(named, [{"name": "A", "selected": True, "url": "u"}]) is True
    assert gate.comparer_same(named, [{"name": "A", "selected": True, "url": "other"}]) is False
    assert gate.comparer_same({"images": []}, []) is True
    assert gate.comparer_same(named, []) is False
    assert gate.comparer_same("not a dict", []) is False


def test_scan_doc_reports_only_real_disagreements():
    doc = {
        "nodes": [
            {"id": 1, "type": "KSampler", "widgets_values": [7, "fixed", 20, 1.0],
             "widgets_values_named": {"seed": 7, "steps": 20, "denoise": 1.0}},            # 只有 control_after_generate 之差
            {"id": 2, "type": "LoadImage", "widgets_values": ["a.png"],
             "widgets_values_named": {"image": "b.png"}},                                  # 真分叉
            {"id": 3, "type": "LoadImage", "widgets_values": ["a.png"]},                   # 只有列表槽
            {"id": 4, "type": "Image Comparer (rgthree)", "widgets_values": [[{"name": "A", "url": "u"}]],
             "widgets_values_named": {"rgthree_comparer": {"images": [{"name": "A", "url": "u", "img": {}}]}}},
            {"id": 5, "type": "BoolNode", "widgets_values": [1], "widgets_values_named": {"flag": True}},
            {"id": 6, "type": "NeverSeenNode", "widgets_values": [1, 2, 3, 4],
             "widgets_values_named": {"a": 1, "b": 2}},
        ],
        "definitions": {"subgraphs": [{"id": "s1", "name": "内层", "nodes": [
            {"id": 9, "type": "LoadImage", "widgets_values": ["x.png"], "widgets_values_named": {"image": "y.png"}},
        ]}]},
    }
    rows, unmapped = gate.scan_doc(doc)
    assert _keys(rows) == {("top", 2, "image"), ("top", 5, "flag"), ("sg:内层", 9, "image")}
    assert [(u["scope"], u["id"]) for u in unmapped] == [("top", 6)]
    row = next(r for r in rows if r["id"] == 2)
    assert (row["list_index"], row["list"], row["named"]) == (0, "a.png", "b.png")


def test_gate_covers_both_roots():
    rels = [rel for rel, _ in gate.iter_gui_files()]
    assert len(rels) > 150
    assert any(rel.startswith("my_nodes/subgraphs/") for rel in rels)
    assert any(rel.startswith("workflows/") for rel in rels)


def test_library_has_no_two_slot_disagreements():
    problems = []
    for rel, path in gate.iter_gui_files():
        rows, unmapped = gate.scan_doc(__import__("json").loads(path.read_text(encoding="utf-8")))
        if rel in gate.PINNED:
            keys = _keys(rows)
            if unmapped or not keys <= PINNED_ROWS.get(rel, set()):
                problems.append(f"{rel}: 钉现状件恶化(现有 {sorted(keys)},钉 {sorted(PINNED_ROWS.get(rel, ()))})")
            continue
        if rows or unmapped:
            where = sorted(_keys(rows)) + [("UNMAPPED", u["id"], str(u["type"])) for u in unmapped]
            problems.append(f"{rel}: {where}")
    assert not problems, "两槽分叉(作用域, 节点号, 控件名):\n" + "\n".join(problems)


def test_pinned_files_exist_and_still_carry_their_disagreements():
    for rel in gate.PINNED:
        path = gate.COMFYUI / rel
        assert path.exists(), rel
        rows, unmapped = gate.scan_doc(__import__("json").loads(path.read_text(encoding="utf-8")))
        assert rows and not unmapped, f"{rel} 已无分叉或出现对不上形状的节点:钉条目该复核(删钉或补 unmapped)"
        assert _keys(rows) == PINNED_ROWS[rel], rel
