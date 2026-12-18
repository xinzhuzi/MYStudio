"""工作流两槽一致性契约(12-17-workflow-slot-consistency-audit)。

ComfyUI 前端给每个控件存两份值(列表槽 widgets_values / 具名槽 widgets_values_named)。
引擎画布按位置恢复读列表槽(实验开关 Comfy.Workflow.NamedValuesRestore 两机都没开),
桥模板生成器 flatten_canvas 读具名槽——分叉即「画布上看到的 ≠ 某条路径实际跑的」。
本契约钉住:三个根(workflows/、my_nodes/subgraphs/、前端发车模板夹)下全部 GUI 件零分叉。
前端发车模板夹 12-18 补进门的根(12-18-frontend-template-two-slot):App 发车读的 .api.json 与引擎
画布都取列表槽,但只改一槽的脚本会在这里悄悄留下分叉,所以同门同判。

判法层 = apps/build/scripts/workflow_two_slot_gate.py(按路径载入;载入失败只让用到它的
测试失败)。钉现状件(gate.PINNED)只降不升:条数与键位钉在 PINNED_ROWS,恶化即红。
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[4]
GATE = REPO / "apps" / "build" / "scripts" / "workflow_two_slot_gate.py"
FRONTEND_TEMPLATES = REPO / "apps" / "frontend" / "lib" / "comfyui" / "h3" / "templates"


def _load_gate():
    spec = importlib.util.spec_from_file_location("workflow_two_slot_gate", GATE)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


gate = _load_gate()

# 钉现状件的分叉键(作用域, 节点号, 控件名);出处与不动的理由见 gate.PINNED。
# 1217 深夜两件钉现状件已按用户令对齐(flux3-文生图 收据锚同笔重钉、SenseNova 官方模板一行),
# 现为空;再出现须暂不动的件时在这里按键钉条数。
PINNED_ROWS = {}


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


def test_position_map_named_slot_missing_trailing_widgets():
    """具名槽比列表槽少末尾控件(前端发车模板夹的两个形状,12-18):按控件声明序对位;长度对不上仍拒判。"""
    ref2v = ["", 1344, 768, 124, "max"]  # prompt, width, height, length, ref_image_size
    assert gate.position_map(["prompt", "width", "height", "length"], ref2v, "MiniMaxH3ReferenceToVideo") == [0, 1, 2, 3]
    assert gate.position_map(["audio"], ["x.wav", "audio"], "LoadAudio") == [0]
    assert gate.position_map(["prompt", "width", "height", "length"], ["", 1, 2, 3, 4, 5], "MiniMaxH3ReferenceToVideo") is None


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


def test_gate_covers_frontend_template_folder():
    """前端发车模板夹在门内(12-18 补根):相对键带 frontend/ 前缀,不与库内同名件混淆;发车用的 .api.json 不在门内。"""
    rels = [rel for rel, _ in gate.iter_gui_files()]
    assert "frontend/h3-shot-template.json" in rels
    assert "frontend/h3-single-shot-template.json" in rels
    assert not any(rel.startswith("frontend/") and rel.endswith(".api.json") for rel in rels)
    assert gate.path_of("frontend/h3-shot-template.json") == FRONTEND_TEMPLATES / "h3-shot-template.json"
    assert gate.path_of("workflows/x.json") == gate.COMFYUI / "workflows" / "x.json"
    assert gate.path_of("my_nodes/subgraphs/x.json") == gate.COMFYUI / "my_nodes" / "subgraphs" / "x.json"


def test_frontend_template_divergence_is_reported():
    """该夹任一件两槽分叉都会被 scan_doc 报出:盘上件本身零分叉;把一个控件的两槽改坏即报那一行。"""
    import copy
    import json

    exercised = 0
    for path in sorted(FRONTEND_TEMPLATES.glob("*.json")):
        doc = json.loads(path.read_text(encoding="utf-8"))
        if not (isinstance(doc, dict) and isinstance(doc.get("nodes"), list) and doc["nodes"]):
            continue
        rows, unmapped = gate.scan_doc(doc)
        assert not rows and not unmapped, f"{path.name}: {sorted(_keys(rows))} / {len(unmapped)} 个对不上形状"
        broken = copy.deepcopy(doc)
        # 找第一个「首个具名控件是字符串」的节点,把它的具名槽改坏(列表槽不动 = 发车值不动)
        hit = next(((scope, n) for scope, nodes in gate.iter_scopes(broken) for n in nodes
                    if isinstance(n.get("widgets_values_named"), dict) and n["widgets_values_named"]
                    and isinstance(next(iter(n["widgets_values_named"].values())), str)), None)
        if hit is None:
            continue
        scope, node = hit
        key = next(iter(node["widgets_values_named"]))
        node["widgets_values_named"][key] = "__two_slot_gate_sentinel__"
        rows, unmapped = gate.scan_doc(broken)
        assert not unmapped and _keys(rows) == {(scope, node["id"], key)}, path.name
        exercised += 1
    assert exercised >= 3, "该夹带具名槽的界面图不足三件,补根前先核夹内现状"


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
        path = gate.path_of(rel)
        assert path.exists(), rel
        rows, unmapped = gate.scan_doc(__import__("json").loads(path.read_text(encoding="utf-8")))
        assert rows and not unmapped, f"{rel} 已无分叉或出现对不上形状的节点:钉条目该复核(删钉或补 unmapped)"
        assert _keys(rows) == PINNED_ROWS[rel], rel
