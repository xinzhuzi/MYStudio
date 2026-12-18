#!/usr/bin/env python3
"""工作流两槽一致性门(12-17-workflow-slot-consistency-audit)。

ComfyUI 前端给每个控件存两份值:widgets_values(位置数组,下称列表槽)与
widgets_values_named(按控件名,下称具名槽)。界面保存时两槽同写;只有脚本改了其中一槽
时才会分叉。分叉后哪一槽生效取决于读取方(1217 读前端源码定谳):
  - 引擎画布(两台机器)按位置恢复 = 列表槽——实验开关 Comfy.Workflow.NamedValuesRestore
    默认关、两机用户设置都没开;子图实例的提升控件在该开关关闭时同样取列表槽;
  - apps/build/scripts/qwen21_bridge_template_build.py 的 flatten_canvas(qi21 道劫 t2i/i2i
    引擎模块的桥模板、验收脚本)= 具名槽优先。
所以任何分叉都等于「画布上看到的 ≠ 某条路径实际跑的」,一律不许有。

判法:逐节点(根层 + definitions.subgraphs 各子图定义)把具名键对回列表下标,值不同即一条
不一致。
  - 长度相同 → 按位;
  - 列表多一项且第 2 项是 seed 的 control_after_generate → 具名第 i 键对列表下标 i(i=0)
    或 i+1;
  - Power Lora Loader (rgthree):列表末项是「➕ Add Lora」按钮,具名里同名的键对末项;
  - 其余按 WIDGET_ORDER(控件声明顺序,取自 2026-12-17 引擎 /object_info 快照)。
  control_after_generate、SaveVideo 的动态子控件 format.codec 不比(界面态 / 列表旧形态无
  此项)。
  Image Comparer (rgthree) 的 rgthree_comparer 是节点自身的序列化约定:列表槽被其
  onSerialize 去掉 img 键,具名槽保留——去掉 img 后相同即不算不一致。
只有列表槽、没有具名槽的节点(生成器产的件的惯例)不算不一致。
对不上下标的形状一律报 unmapped(fail-closed),不猜。

CLI:
  --check(默认)   全库扫描;有不一致或 unmapped 退出 1
  --json          JSON 另打到标准输出
  --only <相对键>  只扫列出的件(可重复)

相对键 = 相对 apps/backend/comfyui/ 的 POSIX 路径(两个根:workflows/、my_nodes/subgraphs/);
第三个根是前端发车模板夹 apps/frontend/lib/comfyui/h3/templates/(12-18 补根,
12-18-frontend-template-two-slot),相对键带 frontend/ 前缀,免与库内同名件混淆。

PINNED:已知且暂不对齐的件,钉现状条数,只降不升(1217 深夜两件钉现状件已按用户令对齐,
现为空;机制保留——再出现须暂不动的件时在这里登记并写明理由)。
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
COMFYUI = REPO / "apps" / "backend" / "comfyui"
# (根目录, 相对键前缀)。前端发车模板夹 12-18 补进根:App 发车读的 .api.json 由列表槽派生、引擎画布
# 按位置读列表槽,所以那里的分叉不影响发车;但只改一槽的脚本会在这里留下分叉而没人看见,同门同判。
ROOTS = (
    (COMFYUI / "workflows", "workflows/"),
    (COMFYUI / "my_nodes" / "subgraphs", "my_nodes/subgraphs/"),
    (REPO / "apps" / "frontend" / "lib" / "comfyui" / "h3" / "templates", "frontend/"),
)

SKIP_WIDGETS = frozenset({"control_after_generate", "format.codec"})
SEED_CONTROLS = frozenset({"fixed", "increment", "decrement", "randomize"})
COMPARER_WIDGET = "rgthree_comparer"
POWER_LORA_LOADER = "Power Lora Loader (rgthree)"
POWER_LORA_ADD_BUTTON = "➕ Add Lora"

# 具名键数与列表长度对不上的节点类型的控件声明顺序(引擎 /object_info,2026-12-17 快照;
# 列表槽按此序排,具名槽可能少 control_after_generate 一项)。
WIDGET_ORDER = {
    "ReCaVSRUpscale": ("scale", "color_fix", "seed", "control_after_generate", "decoder", "kernels", "kv_offload", "encoder", "fps"),
    "SaveVideo": ("filename_prefix", "format", "codec"),
    "StringConcatenate": ("string_a", "string_b", "delimiter"),
    "AICG3DPromptStage": ("show_settings", "prompt_mode", "mode", "prompt_style", "prompt", "prompt_extra", "guide_frame", "audio_mode",
                         "ref_image_size", "downscale_source", "upscale_method", "steps", "sampler_name", "scheduler", "denoise", "seed",
                         "control_after_generate", "time_slots"),
    "AICG3DModelStage": ("base_model", "weight_dtype", "text_encoder", "clip_type", "video_vae", "audio_vae",
                        "lora_1", "lora_1_strength", "lora_1_enabled", "lora_2", "lora_2_strength", "lora_2_enabled",
                        "lora_3", "lora_3_strength", "lora_3_enabled", "lora_4", "lora_4_strength", "lora_4_enabled",
                        "sigma_shift_video", "sigma_shift_audio"),
    "AICG3DMediaStage": ("source_video", "trim_start_seconds", "duration_seconds", "split_count", "context_frames", "resolution",
                         "aspect_ratio", "width", "height", "scene_slot", "image_1", "image_2", "image_3", "image_4", "image_5",
                         "image_6", "image_7", "image_8", "image_9"),
    # 12-18 补(前端发车模板夹里的两个形状,具名槽比列表槽少末尾控件):顺序取自引擎 /object_info
    # 2026-12-18 的控件声明,并与库内引擎界面存盘件的同名节点形状一致(18 件 / 1 件)。
    # LoadAudio 的 upload 是前端给上传型控件加的按钮,不在 /object_info 里,以界面存盘件为据。
    "MiniMaxH3ReferenceToVideo": ("prompt", "width", "height", "length", "ref_image_size"),
    "LoadAudio": ("audio", "upload"),
}

# 1217 深夜用户令「继续做完」后两件钉现状件都已对齐:flux3-文生图(字节收据锚同笔重钉,见
# test_flux3_daojie_workflow_contract.FLUX_P2_SHA256 注释)与 SenseNova 官方模板(一行,引擎现值)。
PINNED = {}


def widget_eq(a, b) -> bool:
    """控件值相等:布尔与数字不算相等(Python 里 True == 1),数字按数值比(2 与 2.0 同值)。"""
    if isinstance(a, bool) or isinstance(b, bool):
        return a is b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b
    return a == b


def position_map(keys: list, wv: list, ntype) -> list | None:
    """具名键 → 列表下标(按具名键序;对不上的键为 None);形状认不出返回 None。"""
    n, m = len(keys), len(wv)
    if n == m:
        return list(range(m))
    if m == n + 1 and isinstance(wv[1], str) and wv[1] in SEED_CONTROLS \
            and keys[0] in ("seed", "noise_seed") and "control_after_generate" not in keys:
        return [i if i == 0 else i + 1 for i in range(n)]
    if ntype == POWER_LORA_LOADER and m == n + 1:
        return [m - 1 if k == POWER_LORA_ADD_BUTTON else i for i, k in enumerate(keys)]
    order = WIDGET_ORDER.get(ntype)
    if order:
        names = list(order)
        if len(wv) == len(order) - 1 and "control_after_generate" in order:
            names = [x for x in order if x != "control_after_generate"]
        if len(names) != len(wv):
            return None
        return [names.index(k) if k in names else None for k in keys]
    return None


def _strip_img(entry) -> str:
    """Image Comparer 的条目去掉 img 键(节点自身 onSerialize 对列表槽就是这么做的);
    键序不算差别,但 1 与 true 算,所以按定键序的 JSON 文本比。"""
    if isinstance(entry, dict):
        entry = {k: v for k, v in entry.items() if k != "img"}
    return json.dumps(entry, ensure_ascii=False, sort_keys=True)


def comparer_same(named, list_value) -> bool:
    """Image Comparer 的 rgthree_comparer:具名 {images: [...]} 对列表 [...],逐项去掉 img 后比。"""
    images = named.get("images") if isinstance(named, dict) else None
    if not isinstance(images, list) or not isinstance(list_value, list) or len(images) != len(list_value):
        return False
    return [_strip_img(x) for x in images] == [_strip_img(x) for x in list_value]


def iter_scopes(doc: dict):
    """(作用域名, 节点表):根层 + definitions.subgraphs 各子图定义。"""
    yield "top", doc.get("nodes") or []
    for sg in ((doc.get("definitions") or {}).get("subgraphs") or []):
        yield "sg:" + str(sg.get("name")), sg.get("nodes") or []


def scan_doc(doc: dict) -> tuple[list, list]:
    """扫一份工作流。返回 (不一致行, 对不上形状的节点)。

    行键 = (scope, id, widget);行带 list / named 两值与 list_index(对齐工具用,打印时须脱敏)。
    """
    rows, unmapped = [], []
    sg_ids = {sg.get("id") for sg in ((doc.get("definitions") or {}).get("subgraphs") or [])}
    for scope, nodes in iter_scopes(doc):
        for n in nodes:
            named, wv = n.get("widgets_values_named"), n.get("widgets_values")
            if not isinstance(named, dict) or not named or not isinstance(wv, list):
                continue
            ntype = n.get("type")
            kind = "instance:" + str(ntype)[:8] if ntype in sg_ids else ntype
            keys = list(named.keys())
            pos = position_map(keys, wv, ntype)
            if pos is None:
                unmapped.append({"scope": scope, "id": n.get("id"), "type": kind, "list_len": len(wv), "named_keys": keys})
                continue
            for k, j in zip(keys, pos):
                if k in SKIP_WIDGETS or j is None:
                    continue
                if k == COMPARER_WIDGET and comparer_same(named[k], wv[j]):
                    continue
                if not widget_eq(named[k], wv[j]):
                    rows.append({"scope": scope, "id": n.get("id"), "type": kind, "widget": k,
                                 "list_index": j, "list": wv[j], "named": named[k]})
    return rows, unmapped


def path_of(rel: str) -> Path:
    """相对键 → 盘上路径(与 iter_gui_files 的键互逆)。"""
    for root, prefix in ROOTS:
        if rel.startswith(prefix):
            return root / rel[len(prefix):]
    raise KeyError(f"不是门的根下的相对键: {rel}")


def iter_gui_files() -> list:
    """三个根下全部 GUI 件(带非空 nodes 列表),各根内按相对键排序;.api.json 没有 nodes,不进。"""
    out = []
    for root, prefix in ROOTS:
        for p in sorted(root.rglob("*.json")):
            rel = prefix + p.relative_to(root).as_posix()
            try:
                doc = json.loads(p.read_text(encoding="utf-8"))
            except Exception as e:
                raise RuntimeError(f"JSON 解析失败(两槽门拒绝在解析不了的库上跑): {rel}: {e}") from e
            if isinstance(doc, dict) and isinstance(doc.get("nodes"), list) and doc["nodes"]:
                out.append((rel, p))
    return out


def scan_library() -> dict:
    """全库扫描。返回 {相对键: {"rows": [...], "unmapped": [...]}}(只含有问题的件)。"""
    out = {}
    for rel, p in iter_gui_files():
        doc = json.loads(p.read_text(encoding="utf-8"))
        rows, unmapped = scan_doc(doc)
        if rows or unmapped:
            out[rel] = {"rows": rows, "unmapped": unmapped}
    return out


def _show(value) -> str:
    if isinstance(value, str) and len(value) > 80:
        return f"<文字 {len(value)} 字:{value[:28]!r}…>"
    text = json.dumps(value, ensure_ascii=False)
    return text if len(text) <= 110 else text[:106] + f"…({len(text)})"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="工作流两槽一致性门(默认 --check 只读)")
    ap.add_argument("--check", action="store_true", help="只读扫描(默认)")
    ap.add_argument("--json", action="store_true", help="JSON 另打到标准输出")
    ap.add_argument("--only", action="append", default=[], metavar="相对键", help="只扫列出的件(可重复)")
    args = ap.parse_args(argv)

    found = scan_library()
    if args.only:
        found = {rel: v for rel, v in found.items() if rel in set(args.only)}
    open_rows = sum(len(v["rows"]) + len(v["unmapped"]) for rel, v in found.items() if rel not in PINNED)
    pinned_rows = sum(len(v["rows"]) + len(v["unmapped"]) for rel, v in found.items() if rel in PINNED)
    for rel in sorted(found):
        v = found[rel]
        tag = " [钉现状]" if rel in PINNED else ""
        print(f"{rel}{tag}:{len(v['rows'])} 条不一致,{len(v['unmapped'])} 个对不上形状")
        for u in v["unmapped"]:
            print(f"  UNMAPPED {u['scope']}#{u['id']} {u['type']} 列表 {u['list_len']} 项 / 具名 {len(u['named_keys'])} 键")
        for r in v["rows"]:
            print(f"  {r['scope'][:24]}#{r['id']} {str(r['type'])[:28]}.{r['widget']} | 列表={_show(r['list'])} | 具名={_show(r['named'])}")
    print(f"合计 {len(found)} 件;未钉 {open_rows} 条;钉现状 {pinned_rows} 条")
    if args.json:
        print(json.dumps({rel: {"rows": [{k: v for k, v in r.items() if k not in ("list", "named")} for r in v["rows"]],
                              "unmapped": v["unmapped"]} for rel, v in sorted(found.items())}, ensure_ascii=False, indent=1))
    return 1 if open_rows else 0


if __name__ == "__main__":
    sys.exit(main())
