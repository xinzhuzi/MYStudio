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


def test_template_default_viewport_clears_comfy_chrome():
    """1210 P1(甲-1):默认视口下,七个环节节点的标题条与剧本节点身都不被 ComfyUI
    自己的界面压住(标题条拖得动、右键点得到;「全文」「编辑」两键在剧本身内,身
    不撞则键不撞);同时钉住节点位置、尺寸与连线不动——这一包只动 extra.ds。

    常量写死在例内,出处=施工案 implement.md「P1 默认视口」读数表(原始读数
    research/evidence-accept-1205/p5-ctx-r2-wb.json 的 before.spot):
    屏上 = (图内坐标 + ds.offset) × ds.scale + 画布矩形左/上;视口 1920×1050、
    dpr 2,画布矩形 [0, 16, 1920, 988.5],标题条高 30(图内像素)。界面各块边界
    是 CSS 像素(对 evidence-accept-1205/p5-desc-base-0-page.png 按颜色分段量的;
    库面板与「任务队列」浮板是 ComfyUI 记住的开合状态,别的机器可能不同)。"""
    canvas_left, canvas_top = 0.0, 16.0
    title_h = 30.0
    # ComfyUI 界面各块:(x0, y0, x1, y1),单位 CSS 像素
    chrome = {
        "A1 左侧工具条": (0, 16, 64, 1014),
        "A2 顶部动作条左段": (56, 63, 199, 99),
        "A2 顶部动作条右段": (1176, 63, 1918, 99),
        "A3 顶部页签条": (0, 16, 1919, 62),
        "B1 左侧库面板": (56, 63, 237, 280),
        "B2 任务队列浮板": (1563, 100, 1910, 238),
        "B3 右下视图控制钮": (1672, 960, 1908, 994),
    }
    # 节点 id:(pos, size)——位置与尺寸
    geometry = {
        1: ([80.0, 100.0], [760, 680]), 2: ([1040.0, 100.0], [760, 680]),
        7: ([160.0, 960.0], [760, 680]), 3: ([2000.0, 100.0], [760, 680]),
        4: ([2960.0, 100.0], [760, 680]), 5: ([3920.0, 100.0], [760, 680]),
        6: ([4880.0, 100.0], [760, 680]),
    }
    # 六条链整行:[id, origin_id, slot, target_id, slot, type]
    flow_links = [
        [1, 1, 0, 2, 0, "MY_FLOW"], [2, 1, 0, 7, 0, "MY_FLOW"],
        [3, 2, 0, 3, 0, "MY_FLOW"], [4, 3, 0, 4, 0, "MY_FLOW"],
        [5, 4, 0, 5, 0, "MY_FLOW"], [6, 5, 0, 6, 0, "MY_FLOW"],
    ]
    data = _load()
    stages = _stages(data)
    scale = data["extra"]["ds"]["scale"]
    off_x, off_y = data["extra"]["ds"]["offset"]

    def body(node_id):
        """节点身在屏上的矩形 (x0, y0, x1, y1)。"""
        n = stages[node_id]
        x = (n["pos"][0] + off_x) * scale + canvas_left
        y = (n["pos"][1] + off_y) * scale + canvas_top
        return (x, y, x + n["size"][0] * scale, y + n["size"][1] * scale)

    def covered_by(rect):
        """与 rect 相交的界面块(贴边不算相交)。"""
        return [name for name, (x0, y0, x1, y1) in chrome.items()
                if rect[0] < x1 and x0 < rect[2] and rect[1] < y1 and y0 < rect[3]]

    # ① 标题条 = 节点身顶往上 title_h × scale 那一条,对各界块逐一不相交
    title_hits = {}
    for node_id in sorted(stages):
        b = body(node_id)
        hit = covered_by((b[0], b[1] - title_h * scale, b[2], b[1]))
        if hit:
            title_hits[_STAGE_BY_ID[node_id]] = hit
    assert not title_hits, f"节点标题条被 ComfyUI 界面压住: {title_hits}"
    # ② 剧本节点身对同上各块逐一不相交
    body_hits = covered_by(body(1))
    assert not body_hits, f"剧本节点身被 ComfyUI 界面压住: {body_hits}"
    # ③ 位置、尺寸、连线一字不动
    assert {nid: (n["pos"], n["size"]) for nid, n in stages.items()} == geometry
    assert [l for l in data["links"] if l[5] == "MY_FLOW"] == flow_links
