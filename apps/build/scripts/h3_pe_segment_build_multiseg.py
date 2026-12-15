#!/usr/bin/env python3
"""一镜到底-分段:图内提示词扩写段(6100 段)生成器(12-15-multiseg-pe-in-graph)。

任务:.trellis/tasks/12-15-multiseg-pe-in-graph(design 甲方案:图内全自动)。
在三件里加同一段「提示词扩写」:
  apps/backend/comfyui/workflows/2_视频/H3视频/1_漫影自研/一镜到底-分段.json   画布件
  apps/frontend/lib/comfyui/h3/templates/h3-multiseg-template.api.json        App 发车模板
  apps/frontend/lib/comfyui/h3/templates/h3-multiseg-template.json            App 界面图
界面图由 multiseg_ui_template_build.py 的 build/verify 直接派生(单一真源)。

一段怎么工作
  3030 标签行原文 → 6100 Mark 改写成扩写器认的整镜多镜头标记原文(raw_prompt)并给出
  分段计划(plan);6101/6102 Gemma4 PE 只扩写一次;6103 说明模板(官方 FL2VA 原文派生的
  T2AV 变体,纯文生不接图;宽高比 16/9、时长取 6100.total_seconds);6104 Rebuild 把
  扩写稿按标记切回各段、按原秒文本/声景重拼标签行(对不上回退原文);6105 开关选
  原文/重建稿;6107 预览最终提示词;6108 预览「最终提示词是否等于原提示词」6110 的
  比较结果(进 API 面给 App 读痕迹);6109 使用说明。6104.note 输出口保留回退原因,
  图上不预览。
  接线只改两处:100 的 long_prompt 加输入接 6105;3031.prompt 由 3030 改接 6105。
  6103 的 {a}/{b} 用 6100 的两个常量出口 aspect_w/aspect_h(16/9;design 只写了
  「常量 16/9」,未给节点号——放在 Mark 节点出口,不另加常量节点)。

与 App 的关系(不双扩写)
  App 发车链的扩写仍由 h3-multiseg-prompt-extender.ts 完成;组装器
  h3-multiseg-video-workflow.ts 会删掉 6100–6110 并把 100/3031 恢复直填/直连。

幂等
  先剥本段既往添加(节点号 + 组框标题,类型核对不符即拒),恢复 3030→3031 原直连
  (连线号 26,原文件既有)后再整体重放;重跑字节稳定。
  多步链:multiseg_inline_facerefine_build_1118.py(会先剥离本段,见其 strip_canvas)→
  本脚本。单独重跑本脚本同样幂等。

fail-closed:终态断言不过退出码 1 且不写盘;--check 只验不写(盘上三件与重新生成
逐字节相同 + 结构断言 + 布局读数不劣于剥离前)。

用法
  python3 apps/build/scripts/h3_pe_segment_build_multiseg.py
  python3 apps/build/scripts/h3_pe_segment_build_multiseg.py --check
"""
from __future__ import annotations

import argparse
import copy
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
H3_LIB = REPO / "apps/backend/comfyui/workflows/2_视频/H3视频"
TEMPLATES = REPO / "apps/frontend/lib/comfyui/h3/templates"
SINGLE = H3_LIB / "1_漫影自研/单镜.json"
CANVAS = H3_LIB / "1_漫影自研/一镜到底-分段.json"
API = TEMPLATES / "h3-multiseg-template.api.json"
TWIN = TEMPLATES / "h3-multiseg-template.json"

sys.path.insert(0, str(HERE))
import multiseg_ui_template_build as UI  # noqa: E402  (界面图单一真源)
from h3_pe_segment_build import string_compare_shape, to_api_node as _pe_to_api_node  # noqa: E402

MARK, CLIP, GEN, FMT, REBUILD = 6100, 6101, 6102, 6103, 6104
SWITCH, BOOL, PREVIEW, STATUS, NOTE = 6105, 6106, 6107, 6108, 6109
COMPARE = 6110  # 最终提示词是否等于原提示词(6105 vs 3030);PreviewAny 是执行根,不能直接挂 6104.status
PE_IDS = (MARK, CLIP, GEN, FMT, REBUILD, SWITCH, BOOL, PREVIEW, STATUS, NOTE, COMPARE)
API_IDS = tuple(nid for nid in PE_IDS if nid not in (PREVIEW, NOTE))
NODE_TYPES = {
    MARK: "MyH3MultisegPromptMark",
    CLIP: "CLIPLoader",
    GEN: "TextGenerateV2",
    FMT: "StringFormat",
    REBUILD: "MyH3MultisegPromptRebuild",
    SWITCH: "ComfySwitchNode",
    BOOL: "PrimitiveBoolean",
    PREVIEW: "PreviewAny",
    STATUS: "PreviewAny",
    NOTE: "MarkdownNote",
    COMPARE: "StringCompare",
}
TITLES = {
    MARK: "分段扩写·标记(标签行→整镜原文)",
    CLIP: "扩写器 Gemma4 PE",
    GEN: "Gemma4 PE 扩写(分段)",
    FMT: "扩写·模板·T2AV(官方原文派生)",
    REBUILD: "分段扩写·重建(扩写稿→标签行)",
    SWITCH: "提示词选择(开=扩写/关=原文)",
    BOOL: "扩写开关:False=原提示词/True=扩写",
    PREVIEW: "最终提示词(开=扩写/关=原提示词)",
    STATUS: "扩写状态(True=原提示词)",
    NOTE: "使用说明",
    COMPARE: "最终提示词是否等于原提示词",
}
GROUP_TITLE = "提示词扩写(分段·Gemma4 PE)"
PE_WEIGHT = "gemma4_12b_h3_pe_fp8_scaled.safetensors"
# 分段线是纯文生分段(画布零图片节点),因此用官方 FL2VA 原文派生 T2AV 变体:
# 依据 = .trellis/tasks/12-07-h3-gemma4-pe-graft/research/template_fl2va.txt 第 28 行
# 「For T2AV, begin directly with the three core fields and do not add an image-alignment
#  instruction.」派生动作只有两处:去掉用户侧 <|image>… 与 Picture 1/2 首尾帧锚定段
# (原文第 88–90 行);task: FL2AV → task: T2AV。其余逐字不动。
# 派生件随生成器入库(本目录),SHA256 钉死;对不上即停(防手改/防来源漂移)。
T2AV_TEMPLATE = HERE / "h3_pe_t2av_template.txt"
T2AV_SHA256 = "a10320824238bf88d8405a12faa8627960bad20476304ec349747e99567e8c2e"

# 版面:主链路右侧、全部在役组框的下方空白带(x 在 4100/组 17 右缘之外,y 在组 16
# 底缘 5038 之下)。这样不新增任何「过远」读数(在役节点与该带没有列重叠),也不挡
# UI 生成器给 #103 收件箱锚留的 4100 右侧空位;组内横向/纵向净距都在 spacing_far
# 目标(320/180)以内。组框与组 17 仅 x 区间重叠、y 分离,互不压。
POS = {
    MARK: (17450, 5060, 360, 300),
    FMT: (17870, 5060, 400, 440),
    CLIP: (18330, 5060, 270, 178),
    GEN: (18400, 5310, 320, 646),
    REBUILD: (18800, 5060, 340, 300),
    BOOL: (18800, 5400, 300, 120),
    SWITCH: (19200, 5060, 270, 166),
    PREVIEW: (19530, 5060, 280, 260),
    STATUS: (19560, 5380, 280, 260),
    NOTE: (17450, 5760, 560, 460),
    COMPARE: (19250, 5380, 270, 190),
}
# 3030→3031.prompt 的原始直连线(原文件既有,编号 26);剥离时必须原号恢复,
# 否则每次重放都会重编号,字节幂等失效。
LINK_3031 = 26
NOTE_TEXT = """# 提示词扩写(Gemma4 PE·分段线)·使用说明

本组把「二采提示词」(节点 3030)先交扩写器扩写成 H3 官方格式的完整提示词,再按原来的
「段N:{秒}秒」标签行拼回去出片。分段线是同一个连续镜头,扩写器只在分段点按多镜头标记
切段,不切镜头。

## 怎么用
1. 「扩写开关」保持 True:先扩写、再出片。「最终提示词」显示真正送去出片的那段文字。
2. 改成 False 就用原标签行出片,扩写器不运行(分支是惰性输入,不会被拉起)。
3. 扩写稿是空的、或与分段计划对不上(标记数/时间/台词/混进标签行):本组自动改用原
   标签行出片,「扩写状态」显示 True(它比较「最终提示词」与原文,相等=用的原文本;
   正常出稿显示 False)。具体回退原因在「分段扩写·重建」节点的 note 输出口,图上不预览。
4. 分段时长/段数仍在节点 3030 与 100 的提示词里改;本组不改变分段口径。

## 要知道的事
- 本工作流是纯文生分段(画布没有首帧图):6103 用的是官方 FL2VA 原文派生的 T2AV
  变体(去掉图像对齐指令与首尾帧锚定段,task: T2AV),6102 不接图。
- 扩写器权重不在引擎 models/text_encoders 时整单会被拒;把「扩写开关」改成 False 并把
  本组各节点设为 Never(右键 → Mode → Never)再发。
- 扩写器写英文描述;台词按原语言原样保留。旁白不要写进提示词(本项目旁白走外部配音)。
- App 发车路的扩写由发车链完成,组装时本组会被整段摘除,不会双扩写。
"""


def die(msg: str) -> None:
    raise SystemExit(f"[FATAL] {msg}")


def _json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def load_t2av_template() -> str:
    import hashlib
    if not T2AV_TEMPLATE.exists():
        die(f"缺 T2AV 派生模板: {T2AV_TEMPLATE}")
    text = T2AV_TEMPLATE.read_text(encoding="utf-8")
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
    if digest != T2AV_SHA256:
        die(f"T2AV 派生模板 SHA256 不符: 盘上 {digest},钉死 {T2AV_SHA256}")
    return text


def _node(doc: dict, nid: int) -> dict:
    hits = [n for n in doc["nodes"] if n["id"] == nid]
    if len(hits) != 1:
        die(f"节点 {nid} 不是恰好一个(实得 {len(hits)})")
    return hits[0]


def _slot(node: dict, name: str) -> int:
    hits = [i for i, entry in enumerate(node.get("inputs") or []) if entry.get("name") == name]
    if len(hits) != 1:
        die(f"节点 {node['id']} 的输入口 {name} 不是恰好一个(实得 {len(hits)})")
    return hits[0]


def _src(doc: dict, nid: int, name: str):
    node = _node(doc, nid)
    entry = node["inputs"][_slot(node, name)]
    if entry.get("link") is None:
        return None
    row = next(l for l in doc["links"] if l[0] == entry["link"])
    return row[1], row[2]


class Links:
    def __init__(self, doc: dict):
        self.doc = doc
        self.next_id = max((l[0] for l in doc["links"]), default=0) + 1

    def drop(self, link_id: int) -> None:
        row = next((l for l in self.doc["links"] if l[0] == link_id), None)
        if row is None:
            die(f"待拆连线 {link_id} 不在连线表里")
        _, src, sslot, dst, dslot, _ = row
        entry = _node(self.doc, dst)["inputs"][dslot]
        out = _node(self.doc, src)["outputs"][sslot]
        if entry.get("link") != link_id or link_id not in (out.get("links") or []):
            die(f"待拆连线 {link_id} 两端登记不一致")
        entry["link"] = None
        out["links"] = [x for x in out["links"] if x != link_id]
        self.doc["links"].remove(row)

    def add(self, src: int, sslot: int, dst: int, dst_input: str) -> int:
        lid = self.next_id
        d = _node(self.doc, dst)
        idx = _slot(d, dst_input)
        if d["inputs"][idx].get("link") is not None:
            die(f"节点 {dst} 的输入口 {dst_input} 已有连线,不能再接")
        d["inputs"][idx]["link"] = lid
        out = _node(self.doc, src)["outputs"][sslot]
        out["links"] = [*(out.get("links") or []), lid]
        self.doc["links"].append([lid, src, sslot, dst, idx, d["inputs"][idx]["type"]])
        self.next_id += 1
        return lid


# ── 剥 / 建(画布) ─────────────────────────────────────────────────────

def strip_canvas_pe(doc: dict) -> dict:
    """剥掉本段既往添加;恢复 100.long_prompt 未提升、3031.prompt←3030(原连线号)。"""
    ids = set(PE_IDS)
    for node in list(doc["nodes"]):
        if node["id"] in ids:
            if node["type"] != NODE_TYPES[node["id"]]:
                die(f"画布节点 {node['id']} 已被他人占用为 {node['type']},拒剥")
            doc["nodes"].remove(node)
    removed = {l[0] for l in doc["links"] if l[1] in ids or l[3] in ids}
    doc["links"] = [l for l in doc["links"] if l[0] not in removed]
    for node in doc["nodes"]:
        for sec in ("inputs", "outputs"):
            for slot in node.get(sec, []):
                if slot.get("link") in removed:
                    slot["link"] = None
                if isinstance(slot.get("links"), list):
                    slot["links"] = [x for x in slot["links"] if x not in removed]
    doc["groups"] = [g for g in doc.get("groups", []) if g.get("title") != GROUP_TITLE]

    n100 = _node(doc, 100)
    n100["inputs"] = [e for e in (n100.get("inputs") or []) if e.get("name") != "long_prompt"]

    n3031 = _node(doc, 3031)
    idx = _slot(n3031, "prompt")
    if n3031["inputs"][idx].get("link") is None:
        if any(l[0] == LINK_3031 for l in doc["links"]):
            die(f"原直连线号 {LINK_3031} 已被占用")
        doc["links"].append([LINK_3031, 3030, 0, 3031, idx, "STRING"])
        _node(doc, 3030)["outputs"][0]["links"] = [*(_node(doc, 3030)["outputs"][0].get("links") or []), LINK_3031]
        n3031["inputs"][idx]["link"] = LINK_3031
    else:
        src = _src(doc, 3031, "prompt")
        if src != (3030, 0):
            die(f"3031.prompt 接着 {src},既不是本段产物也不是原直连 3030,拒改")
    doc["last_link_id"] = max((l[0] for l in doc["links"]), default=0)
    doc["last_node_id"] = max((n["id"] for n in doc["nodes"]), default=0)
    return doc


def _fresh(source: dict, nid: int, title: str, order: int, widgets=None) -> dict:
    x, y, w, h = POS[nid]
    node = copy.deepcopy(source)
    node.update({
        "id": nid, "title": title, "pos": [x, y], "size": [w, h],
        "flags": {}, "order": order, "mode": 0,
    })
    node.pop("widgets_values_named", None)
    if widgets is not None:
        node["widgets_values"] = copy.deepcopy(widgets)
    for entry in node.get("inputs") or []:
        entry["link"] = None
    for out in node.get("outputs") or []:
        out["links"] = []
    return node


def _mark_shape(nid: int, title: str, order: int) -> dict:
    return {
        "id": nid, "type": NODE_TYPES[nid], "title": title,
        "pos": [POS[nid][0], POS[nid][1]], "size": [POS[nid][2], POS[nid][3]],
        "flags": {}, "order": order, "mode": 0,
        "inputs": [{"name": "text", "type": "STRING", "widget": {"name": "text"}, "link": None}],
        "outputs": [
            {"name": "raw_prompt", "type": "STRING", "links": []},
            {"name": "plan", "type": "STRING", "links": []},
            {"name": "total_seconds", "type": "FLOAT", "links": []},
            {"name": "total_frames", "type": "INT", "links": []},
            {"name": "note", "type": "STRING", "links": []},
            {"name": "aspect_w", "type": "INT", "links": []},
            {"name": "aspect_h", "type": "INT", "links": []},
        ],
        "properties": {"Node name for S&R": NODE_TYPES[nid]},
        "widgets_values": [""],
    }


def _rebuild_shape(nid: int, title: str, order: int) -> dict:
    return {
        "id": nid, "type": NODE_TYPES[nid], "title": title,
        "pos": [POS[nid][0], POS[nid][1]], "size": [POS[nid][2], POS[nid][3]],
        "flags": {}, "order": order, "mode": 0,
        "inputs": [
            {"name": "draft", "type": "STRING", "widget": {"name": "draft"}, "link": None},
            {"name": "plan", "type": "STRING", "widget": {"name": "plan"}, "link": None},
            {"name": "original", "type": "STRING", "widget": {"name": "original"}, "link": None},
        ],
        "outputs": [
            {"name": "text", "type": "STRING", "links": []},
            {"name": "status", "type": "BOOLEAN", "links": []},
            {"name": "note", "type": "STRING", "links": []},
        ],
        "properties": {"Node name for S&R": NODE_TYPES[nid]},
        "widgets_values": ["", "", ""],
    }


def group_box(nodes: list[dict]) -> list:
    pad = (30, 50, 30, 30)
    x1 = min(n["pos"][0] for n in nodes) - pad[0]
    y1 = min(n["pos"][1] for n in nodes) - pad[1]
    x2 = max(n["pos"][0] + n["size"][0] for n in nodes) + pad[2]
    y2 = max(n["pos"][1] + n["size"][1] for n in nodes) + pad[3]
    return [x1, y1, x2 - x1, y2 - y1]


def build_canvas(doc: dict) -> dict:
    single = _json(SINGLE)
    shapes = {n["id"]: n for n in single["nodes"]}
    t2av = load_t2av_template()
    for nid, src in ((CLIP, 6021), (GEN, 6022), (FMT, 6006), (SWITCH, 6032),
                     (BOOL, 6031), (PREVIEW, 6023), (STATUS, 6023), (NOTE, 6041)):
        if src not in shapes:
            die(f"单镜.json 缺形状出处节点 {src}")
    links = Links(doc)
    # 3031.prompt 由 3030 改接 6105(设计指定的两处接线之一)
    row = next((l for l in doc["links"] if l[3] == 3031 and l[4] == _slot(_node(doc, 3031), "prompt")), None)
    if row is not None:
        links.drop(row[0])
    n100 = _node(doc, 100)
    n100.setdefault("inputs", []).append({
        "name": "long_prompt", "type": "STRING", "widget": {"name": "long_prompt"}, "link": None,
    })

    order = max((n.get("order") or 0) for n in doc["nodes"]) + 1
    built: dict[int, dict] = {}
    for i, nid in enumerate(PE_IDS):
        if nid == MARK:
            node = _mark_shape(nid, TITLES[nid], order + i)
        elif nid == REBUILD:
            node = _rebuild_shape(nid, TITLES[nid], order + i)
        elif nid == NOTE:
            node = _fresh(shapes[6041], nid, TITLES[nid], order + i, widgets=[NOTE_TEXT])
        elif nid == FMT:
            node = _fresh(shapes[6006], nid, TITLES[nid], order + i, widgets=[t2av])
        elif nid == COMPARE:
            node = string_compare_shape(COMPARE, ("string_a", "string_b"))
            node.update({
                "title": TITLES[nid], "pos": [POS[nid][0], POS[nid][1]],
                "size": [POS[nid][2], POS[nid][3]], "order": order + i, "mode": 0,
            })
        else:
            source = {CLIP: 6021, GEN: 6022, FMT: 6006, SWITCH: 6032,
                      BOOL: 6031, PREVIEW: 6023, STATUS: 6023}[nid]
            node = _fresh(shapes[source], nid, TITLES[nid], order + i,
                          widgets=list(shapes[source]["widgets_values"]))
        built[nid] = node
    doc["nodes"].extend(built[nid] for nid in PE_IDS)

    wiring = [
        (3030, 0, MARK, "text"),
        (MARK, 0, FMT, "values.d"),
        (MARK, 2, FMT, "values.c"),
        (MARK, 5, FMT, "values.a"),
        (MARK, 6, FMT, "values.b"),
        (CLIP, 0, GEN, "clip"),
        (FMT, 0, GEN, "prompt"),
        (GEN, 0, REBUILD, "draft"),
        (MARK, 1, REBUILD, "plan"),
        (3030, 0, REBUILD, "original"),
        (REBUILD, 0, SWITCH, "on_true"),
        (BOOL, 0, SWITCH, "switch"),
        (3030, 0, SWITCH, "on_false"),
        (SWITCH, 0, PREVIEW, "source"),
        (SWITCH, 0, COMPARE, "string_a"), (3030, 0, COMPARE, "string_b"),
        (COMPARE, 0, STATUS, "source"),
        (SWITCH, 0, 100, "long_prompt"),
        (SWITCH, 0, 3031, "prompt"),
    ]
    for src in wiring:
        links.add(*src)
    doc["last_link_id"] = links.next_id - 1
    doc["last_node_id"] = max(doc.get("last_node_id", 0), max(PE_IDS))
    doc.setdefault("groups", []).append({
        "id": max((g.get("id", 0) for g in doc["groups"]), default=0) + 1,
        "title": GROUP_TITLE,
        "bounding": group_box([built[nid] for nid in PE_IDS]),
        "color": "#335588", "flags": {},
        "order": max((g.get("order", 0) for g in doc["groups"]), default=0) + 1,
    })
    return doc


# ── 剥 / 建(API 面) ───────────────────────────────────────────────────

def strip_api_pe(api: dict) -> dict:
    for nid in PE_IDS:
        old = api.get(str(nid))
        if old is not None and old.get("class_type") != NODE_TYPES[nid]:
            die(f"API 节点 {nid} 已被他人占用为 {old.get('class_type')},拒剥")
        api.pop(str(nid), None)
    if isinstance(api.get("100", {}).get("inputs", {}).get("long_prompt"), list):
        if "3030" not in api:
            die("API 模板缺 3030,100.long_prompt 无处恢复直填")
        api["100"]["inputs"]["long_prompt"] = api["3030"]["inputs"]["value"]
    if isinstance(api.get("3031", {}).get("inputs", {}).get("prompt"), list):
        api["3031"]["inputs"]["prompt"] = ["3030", 0]
    return api


def _api_src(doc: dict, nid: int, name: str):
    node = _node(doc, nid)
    entry = node["inputs"][_slot(node, name)]
    if entry.get("link") is None:
        return None
    row = next(l for l in doc["links"] if l[0] == entry["link"])
    return [str(row[1]), row[2]]


def to_api_node(doc: dict, node: dict) -> dict:
    nid = node["id"]
    if node["type"] == "MyH3MultisegPromptMark":
        return {"class_type": node["type"], "inputs": {"text": _api_src(doc, nid, "text")}}
    if node["type"] == "MyH3MultisegPromptRebuild":
        return {"class_type": node["type"], "inputs": {
            "draft": _api_src(doc, nid, "draft"),
            "plan": _api_src(doc, nid, "plan"),
            "original": _api_src(doc, nid, "original"),
        }}
    return _pe_to_api_node(doc, node)

def build_api(api: dict, canvas: dict) -> dict:
    by_id = {n["id"]: n for n in canvas["nodes"]}
    for nid in API_IDS:
        api[str(nid)] = to_api_node(canvas, by_id[nid])
    api["100"]["inputs"]["long_prompt"] = [str(SWITCH), 0]
    api["3031"]["inputs"]["prompt"] = [str(SWITCH), 0]
    return api


# ── 断言 ──────────────────────────────────────────────────────────────

def _link_table(doc: dict) -> dict:
    nodes = {n["id"]: n for n in doc["nodes"]}
    return {l[0]: (l[1], l[2], l[3], nodes[l[3]]["inputs"][l[4]]["name"]) for l in doc["links"]}


def _layout():
    tools = REPO / ".agents/skills/node-graph/tools"
    if str(tools) not in sys.path:
        sys.path.insert(0, str(tools))
    import layout_check as lc  # noqa: PLC0415
    return lc


def _layout_readings(doc: dict) -> tuple:
    reports = _layout().check_workflow(doc, layout={}, checks=("group_overlap",))
    main = next((r for r in reports if r["name"] == "main"), None)
    lay = (main.get("layout") if main else None) or {}
    return (sum(r["counts"].get("group_overlap", 0) for r in reports),
            lay.get("spacing_far", 0), lay.get("node_out_of_group", 0), lay.get("edge_tight", 0))


def assert_canvas(doc: dict, stripped: dict, label: str) -> list[str]:
    problems: list[str] = []
    nodes = {n["id"]: n for n in doc["nodes"]}
    if set(nodes) != set(n["id"] for n in stripped["nodes"]) | set(PE_IDS):
        problems.append(f"{label}:节点集合不是 剥离 + 本段 11 件")
    for nid in PE_IDS:
        if nodes.get(nid, {}).get("type") != NODE_TYPES[nid]:
            problems.append(f"{label}:节点 {nid} 类型不对")
    table = _link_table(doc)
    if any(l[1] not in nodes or l[3] not in nodes for l in doc["links"]):
        problems.append(f"{label}:悬空连线")
    if doc["last_link_id"] != max((l[0] for l in doc["links"]), default=0):
        problems.append(f"{label}:last_link_id 不对齐")
    if _src(doc, 100, "long_prompt") != (SWITCH, 0):
        problems.append(f"{label}:100.long_prompt 没接 6105")
    if _src(doc, 3031, "prompt") != (SWITCH, 0):
        problems.append(f"{label}:3031.prompt 没接 6105")
    expect = {
        (MARK, "text"): (3030, 0),
        (FMT, "values.d"): (MARK, 0), (FMT, "values.c"): (MARK, 2),
        (FMT, "values.a"): (MARK, 5), (FMT, "values.b"): (MARK, 6),
        (GEN, "clip"): (CLIP, 0), (GEN, "prompt"): (FMT, 0),
        (REBUILD, "draft"): (GEN, 0), (REBUILD, "plan"): (MARK, 1), (REBUILD, "original"): (3030, 0),
        (SWITCH, "switch"): (BOOL, 0), (SWITCH, "on_true"): (REBUILD, 0), (SWITCH, "on_false"): (3030, 0),
        (PREVIEW, "source"): (SWITCH, 0),
        (COMPARE, "string_a"): (SWITCH, 0), (COMPARE, "string_b"): (3030, 0),
        (STATUS, "source"): (COMPARE, 0),
    }
    for (nid, slot), want in expect.items():
        if _src(doc, nid, slot) != want:
            problems.append(f"{label}:{nid}.{slot} ← {_src(doc, nid, slot)}(期望 {want})")
    if nodes[CLIP]["widgets_values"][0] != PE_WEIGHT:
        problems.append(f"{label}:扩写器加载器权重不对")
    if nodes[FMT]["widgets_values"][0] != load_t2av_template():
        problems.append(f"{label}:6103 不是钉死的 T2AV 派生模板")
    group = [g for g in doc["groups"] if g.get("title") == GROUP_TITLE]
    if len(group) != 1 or group[0]["bounding"] != group_box([nodes[nid] for nid in PE_IDS]):
        problems.append(f"{label}:组框缺失或与标准算式不符")
    box = group[0]["bounding"] if group else [0, 0, 0, 0]
    for n in doc["nodes"]:
        if n["id"] in PE_IDS:
            if not (box[0] <= n["pos"][0] and box[1] <= n["pos"][1]
                    and n["pos"][0] + n["size"][0] <= box[0] + box[2]
                    and n["pos"][1] + n["size"][1] <= box[1] + box[3]):
                problems.append(f"{label}:节点 {n['id']} 不在组框内")
        elif box[2] and n["pos"][0] < box[0] + box[2] and box[0] < n["pos"][0] + n["size"][0] \
                and n["pos"][1] < box[1] + box[3] and box[1] < n["pos"][1] + n["size"][1]:
            problems.append(f"{label}:原节点 {n['id']} 压进新组框")
    before, after = _layout_readings(stripped), _layout_readings(doc)
    if any(after[k] for k in (0, 2, 3)) and any(after[k] > before[k] for k in (0, 2, 3)):
        problems.append(f"{label}:布局硬门变差 {before} → {after}")
    if after[1] > before[1]:
        problems.append(f"{label}:间距过远 {before[1]} → {after[1]}(棘轮只降不升)")
    left = {(l[1], l[3]) for l in doc["links"]
            if nodes[l[3]]["pos"][0] <= nodes[l[1]]["pos"][0]}
    allowed = {(SWITCH, 100), (SWITCH, 3031)}
    if left != allowed:
        problems.append(f"{label}:左向线应恰为 6105→100/6105→3031,实得 {sorted(left)}")
    return problems


def assert_api(api: dict, stripped: dict) -> list[str]:
    problems: list[str] = []
    if set(api) != set(stripped) | {str(nid) for nid in API_IDS}:
        problems.append("API 节点集合不对")
    for key, node in stripped.items():
        want = copy.deepcopy(node)
        if key == "100":
            want["inputs"]["long_prompt"] = [str(SWITCH), 0]
        if key == "3031":
            want["inputs"]["prompt"] = [str(SWITCH), 0]
        if api.get(key) != want:
            problems.append(f"API 原节点 {key} 被改动")
    for nid in API_IDS:
        if api.get(str(nid), {}).get("class_type") != NODE_TYPES[nid]:
            problems.append(f"API 节点 {nid} 缺失或类型不对")
    for key, node in api.items():
        for slot, value in node["inputs"].items():
            if isinstance(value, list) and len(value) == 2 and str(value[0]) not in api:
                problems.append(f"API 悬空引用 {key}.{slot} → {value}")
    if api["100"]["inputs"]["long_prompt"] != [str(SWITCH), 0]:
        problems.append("API 100.long_prompt 没接 6105")
    if api["3031"]["inputs"]["prompt"] != [str(SWITCH), 0]:
        problems.append("API 3031.prompt 没接 6105")
    return problems


# ── 渲染 / 主流程 ──────────────────────────────────────────────────────

def render_canvas(doc: dict) -> str:
    return json.dumps(doc, ensure_ascii=False, indent=2)


def render_ui(doc: dict) -> str:
    return UI.render(doc)


def render_all() -> dict:
    canvas_disk = _json(CANVAS)
    api_disk = _json(API)
    canvas_stripped = strip_canvas_pe(copy.deepcopy(canvas_disk))
    api_stripped = strip_api_pe(copy.deepcopy(api_disk))
    canvas = build_canvas(copy.deepcopy(canvas_stripped))
    api = build_api(copy.deepcopy(api_stripped), canvas)
    twin = UI.build(canvas, api)
    return {
        "canvas": canvas, "canvas_stripped": canvas_stripped,
        "api": api, "api_stripped": api_stripped, "twin": twin,
        "outputs": {CANVAS: render_canvas(canvas), API: render_canvas(api), TWIN: render_ui(twin)},
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="一镜到底-分段 图内提示词扩写段生成器")
    parser.add_argument("--check", action="store_true", help="只验不写")
    args = parser.parse_args()
    state = render_all()
    problems = [
        *assert_canvas(state["canvas"], state["canvas_stripped"], "画布件"),
        *assert_api(state["api"], state["api_stripped"]),
        *[f"界面图:{p}" for p in UI.verify(state["twin"], state["canvas"], state["api"])],
    ]
    if args.check:
        for path, text in state["outputs"].items():
            if not path.exists() or path.read_text(encoding="utf-8") != text:
                problems.append(f"盘上件与重新生成的结果不逐字节相同: {path.relative_to(REPO)}")
    if problems:
        print("[FAIL]", file=sys.stderr)
        for problem in problems:
            print("  - " + problem, file=sys.stderr)
        return 1
    if args.check:
        for path in state["outputs"]:
            print(f"OK    {path.relative_to(REPO)}")
        return 0
    for path, text in state["outputs"].items():
        if not path.exists() or path.read_text(encoding="utf-8") != text:
            path.write_text(text, encoding="utf-8")
            print(f"已写  {path.relative_to(REPO)}")
        else:
            print(f"未改动  {path.relative_to(REPO)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
