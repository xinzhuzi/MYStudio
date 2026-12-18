#!/usr/bin/env python3
# Copyright (c) 2026 MYStudio
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""加速子图·混动档负向接真编码(1218 提示词刷新役,任务 12-18-qi21-lora-prompt-refresh)。

病灶:「3 · 混动 40步+缓存」的 KSampler [7045] cfg=4,负向输入接的是边界 negative 槽——宿主喂的是
MyQi21FastEncode 的负面出口(正向 conditioning 直通),正负相同,cfg4 实为空转,负面词零效果。
同 seed 对拍:接官方 TextEncodeQwenImage21 真编码后,线密度 7.5→4.29,耗时 +15 秒。

手术(t2i / i2i 两件画布 + 各自蓝图,共四件;edit/局部重绘无负面词文本源,不在范围):
  - 子图定义:边界槽尾加「clip」(CLIP)、「负面文本」(STRING)两口;新增 [7050]
    TextEncodeQwenImage21(prompt←负面文本槽,clip←clip 槽,negative_prompt 空,resolution 0);
    [7045].negative 改接 [7050]:0。边界 negative 槽自此只喂 [7010](原生档 cfg1,不参与采样)——
    其余档位连线与耗时不变。
  - 画布宿主 [7]:clip←[2] CLIPLoader:「负面文本」←[6] 装配子图 negative 出(STRING)。
  - 蓝图宿主:两口留空待接(拖入画布后由使用者接线)。
  - [7016] 说明 Note 末尾追加一段记档(原文一字不动)。

护栏:前置形态逐项断言(任一不符即拒续,零写入);已施态幂等跳过;写前复读防并行覆写;
带备份与台账(apps/output/automation/qi21-refresh-1218/,复用 qi21_base_swap_tool.Tool)。
不分发、不提交、不动引擎。

用法:
  python3 apps/build/scripts/campaigns/qi21_speed_negative_1218.py          # 干跑:只验形态与将改之处
  python3 apps/build/scripts/campaigns/qi21_speed_negative_1218.py --apply  # 手术并写台账
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from qi21_base_swap_tool import ROOT, Tool  # noqa: E402

CAMPAIGN = "qi21-refresh-1218"
WF = "apps/backend/comfyui/workflows/1_图片/QwenImage2.1"
BP = "apps/backend/comfyui/my_nodes/subgraphs"
NEG_NODE_ID = 7050
KS_ID = 7045
NOTE_ID = 7016
NEW_INPUTS = (("clip", "CLIP"), ("负面文本", "STRING"))
NOTE_APPEND = (
    "\n1218 提示词刷新(任务 12-18-qi21-lora-prompt-refresh):⑤支路负向改真编码——新增 [7050] TextEncodeQwenImage21,"
    "吃宿主引入的「负面文本」(装配层负面词)与 clip,出 CONDITIONING 接 [7045].negative;边界 negative 槽自此只喂"
    "档1 [7010](原生 cfg1,负向不参与采样)。此前 [7045] 的负向是 FastEncode 直通出口,cfg4 实为空转;"
    "同 seed 对拍线密度 7.5→4.29,耗时约 +15 秒。其余档位连线与耗时不变。"
)
# 落点(test_workflow_layout_gate 的 spacing_far 棘轮只降不升;下列落点按同一判据实算:
# t2i 24→23、i2i 23→23,组框互遮/出组/贴边皆 0;首版落点各 +1,已校准)。
CONFIG = {
    "t2i": {
        "canvas": f"{WF}/1_文生图/qi21-道劫-t2i.json",
        "blueprint": f"{BP}/qi21-道劫-加速子图.json",
        "uuid": "e7b9d4a2-3c5f-4e61-8d70-9f2a5c8b4d6e",
        "ks_negative_link": 7482,
        "input_ids": ("e8c1d2f3-0009-4d09-9a09-e7b9d4a2a009",
                      "e8c1d2f3-000a-4d0a-9a0a-e7b9d4a2a00a"),  # 沿用本件边界槽 id 族
        "input_pos": ([40.0, 265.0], [40.0, 285.0]),
        "group_title": "⑤混动 40步+缓存",
        "orig_group_bbox": [2070, 1300, 812, 474],
        "group_bbox": [2070, 1300, 812, 610],   # 只向下加高,收 [7050]
        "node_pos": [2100.0, 1640.0],           # [7040] LazyCache 正下方、[7045] 左下
        "node_size": [360.0, 240.0],
    },
    "i2i": {
        "canvas": f"{WF}/2_图生图/qi21-道劫-i2i.json",
        "blueprint": f"{BP}/qi21-道劫-加速子图-i2i.json",
        "uuid": "b3f5a1c2-9d4e-4f60-8a7b-5c6d7e8f9a0b",
        "ks_negative_link": 7524,
        "input_ids": ("a1b2c3d4-0009-4d09-8d09-b3f5a1c2a009",
                      "a1b2c3d4-000a-4d0a-8d0a-b3f5a1c2a00a"),
        "input_pos": ([40.0, 1275.0], [40.0, 1405.0]),
        "group_title": "⑤混动 40步+缓存",
        "orig_group_bbox": [2170, 1780, 840, 342],
        "group_bbox": [1770, 1610, 1240, 512],   # 向左上加宽,收 [7050]
        "node_pos": [1800.0, 1660.0],           # [7040] 左侧、[7028] 正下方
        "node_size": [360.0, 240.0],
    },
}


def _subgraph(doc: dict, uuid_: str) -> dict:
    hits = [s for s in doc["definitions"]["subgraphs"] if s["id"] == uuid_]
    assert len(hits) == 1, f"加速子图定义应恰一份(uuid={uuid_}),得 {len(hits)}"
    return hits[0]


def _host(doc: dict, uuid_: str) -> dict:
    hits = [n for n in doc["nodes"] if n.get("type") == uuid_]
    assert len(hits) == 1, f"加速宿主应恰一件(uuid={uuid_}),得 {len(hits)}"
    return hits[0]


def _link_by_target(links: list, target_id: int, slot: int) -> dict:
    hits = [l for l in links if l["target_id"] == target_id and l["target_slot"] == slot]
    assert len(hits) == 1, f"子图内线应恰一根→[{target_id}].{slot},得 {len(hits)}"
    return hits[0]


def patch_subgraph(sg: dict, cfg: dict) -> str:
    """改子图定义本体;返回 'patched' / 'already'。"""
    names = [i["name"] for i in sg["inputs"]]
    if NEW_INPUTS[0][0] in names:
        # 已施态复核:两口在尾、[7050] 在、连线登记与真实端点逐项对上——半成品不许当成已完成
        assert names[-2:] == [n for n, _t in NEW_INPUTS], f"已施态边界槽尾应={NEW_INPUTS},得 {names[-2:]}"
        by_id = {n["id"]: n for n in sg["nodes"]}
        assert NEG_NODE_ID in by_id and by_id[NEG_NODE_ID]["type"] == "TextEncodeQwenImage21"
        ks = by_id[KS_ID]
        neg = next(i for i in ks["inputs"] if i["name"] == "negative")
        ks_cond = _link_by_target(sg["links"], KS_ID, ks["inputs"].index(neg))
        assert ks_cond["origin_id"] == NEG_NODE_ID and ks_cond["origin_slot"] == 0, \
            f"已施态 [{KS_ID}].negative 应接 [{NEG_NODE_ID}]:0,得 {ks_cond}"
        assert neg.get("link") == ks_cond["id"], \
            f"已施态 [{KS_ID}].negative 入口登记的线号应={ks_cond['id']},得 {neg.get('link')}"
        link_by_id = {l["id"]: l for l in sg["links"]}
        node = by_id[NEG_NODE_ID]
        for slot_name, boundary_name, slot in (("clip", "clip", 0), ("prompt", "负面文本", 1)):
            b_idx = names.index(boundary_name)
            _in = next(i for i in node["inputs"] if i["name"] == slot_name)
            l = link_by_id.get(_in.get("link"))
            assert l is not None and (l["origin_id"], l["origin_slot"], l["target_id"], l["target_slot"]) \
                == (-10, b_idx, NEG_NODE_ID, slot), \
                f"已施态 [{NEG_NODE_ID}].{slot_name} 应接边界「{boundary_name}」槽,得线 {_in.get('link')}→{l}"
            registered = sg["inputs"][b_idx].get("linkIds") or []
            assert l["id"] in registered, f"已施态边界「{boundary_name}」槽 linkIds 未登记线 {l['id']},得 {registered}"
        assert node["outputs"][0].get("links") == [ks_cond["id"]], \
            f"已施态 [{NEG_NODE_ID}] 出口登记应恰 [{ks_cond['id']}],得 {node['outputs'][0].get('links')}"
        assert NOTE_APPEND in by_id[NOTE_ID]["widgets_values"][0], "已施态说明 Note 缺记档段"
        # 落点校准:已施但几何/槽 id 与现行配置不符(首版落点过不了间距棘轮)→ 改到现行配置
        drifted = []
        node = by_id[NEG_NODE_ID]
        if node["pos"] != list(cfg["node_pos"]) or node["size"] != list(cfg["node_size"]):
            node["pos"], node["size"] = list(cfg["node_pos"]), list(cfg["node_size"])
            drifted.append("[7050]落点")
        for inp, want_id in zip(sg["inputs"][-2:], cfg["input_ids"]):
            if inp["id"] != want_id:
                assert want_id not in {i["id"] for i in sg["inputs"]}, f"槽 id 已被占用 {want_id}"
                inp["id"] = want_id
                drifted.append(f"槽id:{inp['name']}")
        group = next(g for g in sg["groups"] if g.get("title") == cfg["group_title"])
        if group["bounding"] != list(cfg["group_bbox"]):
            group["bounding"] = list(cfg["group_bbox"])
            drifted.append("⑤组框")
        return "relocated" if drifted else "already"
    # ── 前置形态(逐项断言,失配即中止)──
    assert NEG_NODE_ID not in {n["id"] for n in sg["nodes"]}, "子图内已存在 [7050]"
    neg_idx = names.index("negative")
    by_id = {n["id"]: n for n in sg["nodes"]}
    ks = by_id[KS_ID]
    assert ks["type"] == "KSampler", f"[{KS_ID}] 应=KSampler"
    neg_in = next(i for i in ks["inputs"] if i["name"] == "negative")
    ks_neg_slot = ks["inputs"].index(neg_in)
    old = _link_by_target(sg["links"], KS_ID, ks_neg_slot)
    assert old["id"] == cfg["ks_negative_link"] and old["origin_id"] == -10 \
        and old["origin_slot"] == neg_idx and old["type"] == "CONDITIONING", \
        f"[{KS_ID}].negative 前置形态不符:{old}"
    max_link = max(l["id"] for l in sg["links"])
    assert max_link == sg["state"]["lastLinkId"] == 7910, f"子图内链接计数器前置形态不符:max={max_link}"
    clip_idx, text_idx = len(sg["inputs"]), len(sg["inputs"]) + 1
    l_clip, l_text, l_cond = max_link + 1, max_link + 2, max_link + 3
    # ── 连线:摘旧线、[7045].negative 改接 [7050]、登记边界两口 ──
    sg["links"] = [l for l in sg["links"] if l["id"] != old["id"]]
    neg_in["link"] = l_cond
    sg["links"] += [
        {"id": l_clip, "origin_id": -10, "origin_slot": clip_idx, "target_id": NEG_NODE_ID, "target_slot": 0, "type": "CLIP"},
        {"id": l_text, "origin_id": -10, "origin_slot": text_idx, "target_id": NEG_NODE_ID, "target_slot": 1, "type": "STRING"},
        {"id": l_cond, "origin_id": NEG_NODE_ID, "origin_slot": 0, "target_id": KS_ID, "target_slot": ks_neg_slot, "type": "CONDITIONING"},
    ]
    neg_boundary = sg["inputs"][neg_idx]
    assert old["id"] in neg_boundary["linkIds"], "边界 negative 槽 linkIds 未登记旧线"
    neg_boundary["linkIds"] = [x for x in neg_boundary["linkIds"] if x != old["id"]]
    assert neg_boundary["linkIds"], "边界 negative 槽摘线后不应为空(仍喂 [7010])"
    for (name, type_), pos, lid, slot_id in zip(NEW_INPUTS, cfg["input_pos"], (l_clip, l_text), cfg["input_ids"]):
        assert slot_id not in {i["id"] for i in sg["inputs"]}, f"槽 id 已被占用 {slot_id}"
        sg["inputs"].append({"id": slot_id, "name": name, "type": type_, "linkIds": [lid], "pos": list(pos)})
    # ── 新节点 [7050] ──
    sg["nodes"].append({
        "id": NEG_NODE_ID, "type": "TextEncodeQwenImage21",
        "pos": list(cfg["node_pos"]), "size": list(cfg["node_size"]), "flags": {},
        "order": max(n.get("order", 0) for n in sg["nodes"]), "mode": 0,
        "inputs": [
            {"localized_name": "clip", "name": "clip", "type": "CLIP", "link": l_clip},
            {"localized_name": "提示词", "name": "prompt", "type": "STRING", "widget": {"name": "prompt"}, "link": l_text},
            {"localized_name": "负面提示词", "name": "negative_prompt", "type": "STRING",
             "widget": {"name": "negative_prompt"}, "link": None},
            {"localized_name": "分辨率", "name": "resolution", "type": "INT", "widget": {"name": "resolution"}, "link": None},
        ],
        "outputs": [{"localized_name": "条件", "name": "CONDITIONING", "type": "CONDITIONING", "links": [l_cond]}],
        "title": "[7050] 混动档·真负向编码",
        "properties": {"Node name for S&R": "TextEncodeQwenImage21", "cnr_id": "comfy-core",
                       "ue_properties": {"widget_ue_connectable": {}, "version": "7.8", "input_ue_unconnectable": {}}},
        "widgets_values": ["", "", 0], "widgets_values_named": {},
    })
    sg["state"]["lastNodeId"] = max(sg["state"].get("lastNodeId", 0), NEG_NODE_ID)
    sg["state"]["lastLinkId"] = l_cond
    # ── 组框按配置调整,把 [7050] 收进 ⑤混动 组 ──
    group = next(g for g in sg["groups"] if g.get("title") == cfg["group_title"])
    assert group["bounding"] == cfg["orig_group_bbox"], \
        f"⑤组框前置形态不符:{group['bounding']}"
    group["bounding"] = list(cfg["group_bbox"])
    # ── 说明 Note 追加记档(原文不动) ──
    note = by_id[NOTE_ID]
    assert NOTE_APPEND not in note["widgets_values"][0], "Note 已含记档而结构未施=半成品,人工核"
    note["widgets_values"][0] += NOTE_APPEND
    if isinstance(note.get("widgets_values_named"), dict) and "内容" in note["widgets_values_named"]:
        note["widgets_values_named"]["内容"] = note["widgets_values"][0]
    return "patched"


def patch_canvas_host(doc: dict, sg: dict, cfg: dict) -> str:
    """画布宿主接线:clip←[2] CLIPLoader,负面文本←[6] 装配子图 negative 出。"""
    host = _host(doc, cfg["uuid"])
    have = [i["name"] for i in host["inputs"]]
    if NEW_INPUTS[0][0] in have:
        assert have[-2:] == [n for n, _t in NEW_INPUTS], f"宿主两口应在输入尾,得 {have[-2:]}"
        # 已施态复核到真实端点:线要在根图连线表里、起点/终点/类型对得上、对端出口有登记
        # ——悬空线号或接错源都算半成品,不许当成已完成
        assert all(isinstance(l, list) and len(l) == 6 for l in doc["links"]), "根图 links 应为数组形态"
        link_by_id = {l[0]: l for l in doc["links"]}
        by_id = {n["id"]: n for n in doc["nodes"]}
        # clip:固定吃 [2] 槽 0;负面文本:吃 [6] 名为 negative 的 STRING 出口(槽号随件)——
        # 两口各按各的源核,不许混
        for inp, src_node, want_type, want_slot in ((host["inputs"][-2], 2, "CLIP", 0),
                                                    (host["inputs"][-1], 6, "STRING", None)):
            l = link_by_id.get(inp.get("link"))
            assert l is not None, f"宿主 {inp['name']} 的线号 {inp.get('link')} 不在根图连线表"
            assert (l[1], l[3], l[5]) == (src_node, host["id"], want_type) and l[4] == host["inputs"].index(inp), \
                f"宿主 {inp['name']} 接线端点不符,得 {l}"
            out = by_id[src_node]["outputs"][l[2]]
            assert out["type"] == want_type and (l[2] == want_slot if want_slot is not None
                                                 else out["name"] == "negative"), \
                f"宿主 {inp['name']} 的源出口不符:{src_node}.{l[2]} {out.get('name')}:{out.get('type')}"
            assert l[0] in (out.get("links") or []), f"宿主 {inp['name']} 的线未登记到源出口 {src_node}.{l[2]}"
        return "already"
    assert have[-1] == "型名" and "negative" in have, f"宿主输入前置形态不符:{have}"
    links = doc["links"]
    assert all(isinstance(l, list) and len(l) == 6 for l in links), "根图 links 应为数组形态"
    max_link = max(l[0] for l in links)
    assert max_link == doc["last_link_id"], "根图链接计数器前置形态不符"
    by_id = {n["id"]: n for n in doc["nodes"]}
    clip_node, asm_node = by_id[2], by_id[6]
    assert clip_node["type"] == "CLIPLoader" and clip_node["outputs"][0]["type"] == "CLIP"
    assert asm_node["id"] == 6 and asm_node["type"] in {s["id"] for s in doc["definitions"]["subgraphs"]}
    neg_slot = next(i for i, o in enumerate(asm_node["outputs"]) if o["name"] == "negative" and o["type"] == "STRING")
    r_clip, r_text = max_link + 1, max_link + 2
    slot_clip, slot_text = len(host["inputs"]), len(host["inputs"]) + 1
    host["inputs"] += [{"name": "clip", "type": "CLIP", "link": r_clip},
                       {"name": "负面文本", "type": "STRING", "link": r_text}]
    links += [[r_clip, 2, 0, host["id"], slot_clip, "CLIP"],
              [r_text, 6, neg_slot, host["id"], slot_text, "STRING"]]
    clip_node["outputs"][0]["links"].append(r_clip)
    asm_node["outputs"][neg_slot]["links"].append(r_text)
    doc["last_link_id"] = r_text
    return "patched"


def patch_blueprint_host(doc: dict, sg: dict, cfg: dict) -> str:
    """蓝图宿主:两口追加在输入尾,留空待接。"""
    host = _host(doc, cfg["uuid"])
    have = [i["name"] for i in host["inputs"]]
    if NEW_INPUTS[0][0] in have:
        assert have[-2:] == [n for n, _t in NEW_INPUTS], f"蓝图宿主两口应在输入尾,得 {have[-2:]}"
        return "already"
    assert "型名" not in have or have[-1] == "型名", f"蓝图宿主输入前置形态不符:{have}"
    host["inputs"] += [{"name": name, "type": type_, "link": None} for name, type_ in NEW_INPUTS]
    return "patched"


def main(argv: list[str] | None = None) -> int:
    apply = "--apply" in (argv if argv is not None else sys.argv[1:])
    tool = Tool({"out_dir": CAMPAIGN, "positive_new": "", "positive_old": ""})
    tool.out.mkdir(parents=True, exist_ok=True)
    for domain, cfg in CONFIG.items():
        for kind in ("canvas", "blueprint"):
            path = ROOT / cfg[kind]
            text = path.read_text(encoding="utf-8")
            doc = json.loads(text)
            sg = _subgraph(doc, cfg["uuid"])
            states = [f"subgraph={patch_subgraph(sg, cfg)}"]
            states.append("host=" + (patch_canvas_host(doc, sg, cfg) if kind == "canvas" else patch_blueprint_host(doc, sg, cfg)))
            # 自证:改后 JSON 回读一致,且根图/子图 id 空间不撞
            if kind == "canvas":
                root_ids = {n["id"] for n in doc["nodes"]}
                assert not (root_ids & {n["id"] for n in sg["nodes"]}), "主图∩子图 id 相撞"
                ids = [l[0] for l in doc["links"]]
                assert len(ids) == len(set(ids)), "根图链接 id 重复"
            inner = [l["id"] for l in sg["links"]]
            assert len(inner) == len(set(inner)), "子图内链接 id 重复"
            print(f"[{CAMPAIGN}] {domain}/{kind}: {', '.join(states)}")
            if apply and any(state.endswith(("=patched", "=relocated")) for state in states):
                if path.read_text(encoding="utf-8") != text:
                    raise SystemExit(f"拒续:{path.name} 读写窗口内被并行役改写")
                tool.ledger_write(path, (json.dumps(doc, ensure_ascii=False, indent=2) + "\n").encode("utf-8"),
                                  "混动档负向接真编码:子图+[7050]+边界两口+宿主接线(带备份台账)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
