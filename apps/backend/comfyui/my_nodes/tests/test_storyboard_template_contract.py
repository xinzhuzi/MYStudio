# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""分镜通用模板 9999 说明节点契约(1115 详情入 ComfyUI:写死文案退役)。

被测对象 = workflows/0_分镜/分镜工作流.json(分镜域唯一真源模板):
- 恒 7 环节锚点不破:MyStage×7(ids 1-7)+六条 MY_FLOW 链原样;
- 9999 MarkdownNote 在案(id=9999 唯一、无 inputs/outputs/零连线——
  不进执行图,不碰 widgets_values 序列化契约之外的任何链);
- last_node_id==9999(单镜.json 同款先例;LiteGraph 落库要求
  last_node_id 覆盖最大节点 id,App 克隆注入照旧);
- md 内容=五条速查文案(导航/节点按钮/分镜内容/正文滚动/进度与技能,
  stage-node.js 渲染器按图内 9999 md 直读,缺节点=优雅退化不浮卡)。

独立新件(避开存量 2 败的 test_my_nodes.py=已知红:注册表+道劫底座
3.0MP≠1.5MP,非本役引入)。
"""
from __future__ import annotations

import json
from pathlib import Path

_TEMPLATE = (Path(__file__).resolve().parents[2]
             / "workflows" / "0_分镜" / "分镜工作流.json")

# 五条速查锚(stage-node.js 9999 渲染器消费面;文案真源=模板 md 本体)
_HINT_ANCHORS = ("导航", "节点按钮", "分镜内容", "正文滚动", "进度与技能")


def _load() -> dict:
    return json.loads(_TEMPLATE.read_text(encoding="utf-8"))


def test_template_keeps_seven_stage_anchors():
    data = _load()
    stages = [n for n in data["nodes"] if n["type"] in ("MyStage", "ManyingStage")]
    assert sorted(n["id"] for n in stages) == [1, 2, 3, 4, 5, 6, 7]
    # 六条 MY_FLOW 链原样(端点见 test_template_wiring_matches_production_flow_edges)
    flow_links = [l for l in data["links"] if l[5] == "MY_FLOW"]
    assert len(flow_links) == 6


def test_template_has_9999_markdown_note():
    data = _load()
    notes = [n for n in data["nodes"] if n["type"] == "MarkdownNote"]
    assert len(notes) == 1
    note = notes[0]
    assert note["id"] == 9999
    assert note["inputs"] == [] and note["outputs"] == []  # 零连线不进执行图
    # 无任何 link 引用 9999(链表 [id, origin_id, slot, target_id, slot, type])
    assert all(9999 not in (l[1], l[3]) for l in data["links"])
    # last_node_id 同步覆盖(LiteGraph 落库要求,单镜同款先例)
    assert data["last_node_id"] == 9999
    assert len(data["nodes"]) == 8  # 7 MyStage + 1 MarkdownNote


def test_template_note_md_carries_five_hints():
    note = next(n for n in _load()["nodes"] if n["type"] == "MarkdownNote")
    values = note["widgets_values"]
    md = values[0] if isinstance(values, list) else str(values)
    assert isinstance(md, str) and len(md) > 50
    for anchor in _HINT_ANCHORS:
        assert anchor in md, anchor
    # 1115 详情语义:文案须说「详情」为画布内浮层(旧「直达对应阶段页」退役)
    assert "画布内浮层" in md or "浮层" in md


# 环节 key ↔ 模板节点 id(与 storyboard-pipeline-comfy.ts buildStageInjections 同款)
_STAGE_BY_ID = {1: "script", 2: "scriptPlan", 7: "assets", 3: "storyboardTable",
                4: "storyboard", 5: "remotionProduction", 6: "workbench"}


def _stages(data: dict) -> dict:
    return {n["id"]: n for n in data["nodes"] if n["type"] in ("MyStage", "ManyingStage")}


def test_template_wiring_matches_production_flow_edges():
    """1128:连线端点与老画布 PRODUCTION_FLOW_EDGES 逐条一致——衍生资产是剧本的
    分支(上游=剧本、无下游),分镜表上游=导演规划;两端槽位登记与链表互指。"""
    data = _load()
    flow_links = [l for l in data["links"] if l[5] == "MY_FLOW"]
    edges = sorted((_STAGE_BY_ID[l[1]], _STAGE_BY_ID[l[3]]) for l in flow_links)
    assert edges == sorted([
        ("script", "scriptPlan"), ("script", "assets"),
        ("scriptPlan", "storyboardTable"), ("storyboardTable", "storyboard"),
        ("storyboard", "remotionProduction"), ("remotionProduction", "workbench"),
    ])
    stages = _stages(data)
    for lid, origin, _, target, _, _ in flow_links:
        assert lid in stages[origin]["outputs"][0]["links"]
        assert stages[target]["inputs"][0]["link"] == lid


def test_template_assets_node_hangs_below_script():
    """1128:衍生资产在剧本下方第二行(顶边=剧本底边+180,右错 80);第一行六
    节点同 y 且相邻步距恒 960;说明节点落第二行空位,不压任何环节。"""
    data = _load()
    stages = _stages(data)
    script, assets = stages[1], stages[7]
    assert assets["pos"] == [160.0, 960.0]
    assert assets["pos"][1] == script["pos"][1] + script["size"][1] + 180
    row1 = [stages[i]["pos"] for i in (1, 2, 3, 4, 5, 6)]
    assert {pos[1] for pos in row1} == {100.0}
    assert [row1[i + 1][0] - row1[i][0] for i in range(5)] == [960.0] * 5
    note = next(n for n in data["nodes"] if n["type"] == "MarkdownNote")
    assert note["pos"] == [1010.0, 960.0]
