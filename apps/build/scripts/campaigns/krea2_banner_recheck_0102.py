#!/usr/bin/env python3
"""krea2_banner_recheck_0102.py — krea2 库内 28 件旧横幅「标缺·不可跑(1127…)」按 Windows 引擎现状逐件复核改写。

用法:
  python3 krea2_banner_recheck_0102.py <object_info.json> [--apply] [--only <文件名>…]
  缺省只读试算,逐件打印分类;--apply 写盘。

判据(全部来自引擎 /object_info 现查,不看旧快照):
  - 节点:根层与子图内节点类型不在 object_info = 缺节点(前端虚拟件 Note/MarkdownNote/Reroute 不计)
  - 模型:加载器控件值不在该类引擎选项里 = 缺模型;同名件在别的路径串下 = 路径不同(件在,串不同)
  - 控件:引擎有的节点,其 COMBO 控件值不在选项里 = 控件值不在选项
只做替换:把 Note 节点文本开头到第一个空行的旧横幅块换成新块,其余字节原样(raw 串替换 + 唯一性断言,
不重排 JSON)。幂等:旧块→新块;已是新块→按现查刷新。不改任何控件值(缺的件要补/要改指由用户裁)。
"""
import json, os, sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
KREA2 = REPO / "apps/backend/comfyui/workflows/1_图片/krea2"
OLD_HEAD = "【标缺·不可跑(1127 P2;"
NEW_HEAD = "【0102 复核:Windows 引擎 /object_info 现查"
OLD_BASIS = ".trellis/tasks/11-26-image-workflow-engine-reconcile/research/image-reconcile-1126.md"

FRONTEND_ONLY = {"Note", "MarkdownNote", "Reroute", "PrimitiveNode", "SetNode", "GetNode"}
# 缺件在引擎里的现成替代(0102 按 /object_info 核过;只作提示,脚本不改指)
HINT = {
    "krea2_turbo_bf16.safetensors": "引擎现有 int8 版 Krea2\\krea2_turbo_int8_convrot.safetensors",
    "Krea2-Engineer-V1-bf16.safetensors": "引擎现有官方 qwen3vl_4b_fp8_scaled.safetensors",
    "qwen_image_HDR_vae_fp32_comfy.safetensors": "引擎现有 qwen_image_vae.safetensors",
}
LOADER_FIELD = {
    "UNETLoader": ["unet_name"], "CheckpointLoaderSimple": ["ckpt_name"], "CheckpointLoader": ["ckpt_name"],
    "CLIPLoader": ["clip_name"], "DualCLIPLoader": ["clip_name1", "clip_name2"],
    "TripleCLIPLoader": ["clip_name1", "clip_name2", "clip_name3"],
    "QuadrupleCLIPLoader": ["clip_name1", "clip_name2", "clip_name3", "clip_name4"],
    "VAELoader": ["vae_name"], "LoraLoader": ["lora_name"], "LoraLoaderModelOnly": ["lora_name"],
    "CLIPLoaderGGUF": ["clip_name"], "DualCLIPLoaderGGUF": ["clip_name1", "clip_name2"],
    "UnetLoaderGGUF": ["unet_name"], "UnetLoaderGGUFAdvanced": ["unet_name"],
    "UpscaleModelLoader": ["model_name"], "CLIPVisionLoader": ["clip_name"], "ControlNetLoader": ["control_net_name"],
    "StyleModelLoader": ["style_model_name"],
}
WIDGET_TYPES = {"INT", "FLOAT", "STRING", "BOOLEAN", "COMBO", "COMFY_DYNAMICCOMBO_V3"}
CTRL = {"fixed", "randomize", "increment", "decrement"}


def engine_field_options(oi, cls, field):
    spec = oi.get(cls, {}).get("input", {})
    for grp in ("required", "optional"):
        v = (spec.get(grp) or {}).get(field)
        if v and isinstance(v[0], list):
            return v[0]
    return None


def widget_order(oi, cls):
    out = []
    for grp in ("required", "optional"):
        for k, v in ((oi.get(cls, {}).get("input", {}).get(grp)) or {}).items():
            s = v[1] if len(v) > 1 and isinstance(v[1], dict) else {}
            t = v[0]
            if s.get("forceInput"):
                continue
            if isinstance(t, list) or (isinstance(t, str) and t in WIDGET_TYPES):
                out.append((k, t))
    return out


def all_nodes(wf):
    for n in wf.get("nodes", []):
        yield n, ""
    for sg in (wf.get("definitions") or {}).get("subgraphs", []) or []:
        for n in sg.get("nodes", []) or []:
            yield n, f"子图「{sg.get('name')}」"


def virtual_types(wf, oi):
    """前端虚拟/非后端节点类型:常驻件 + 子图宿主(类型=子图 id)+ rgthree 纯前端件(引擎装了 Image Comparer 即算在)。"""
    v = set(FRONTEND_ONLY) | {sg.get("id") for sg in (wf.get("definitions") or {}).get("subgraphs", []) or []}
    if "Image Comparer (rgthree)" in oi:
        v |= {n.get("type") for n, _ in all_nodes(wf) if str(n.get("type", "")).endswith(" (rgthree)")}
    return v


def classify(wf, oi):
    missing_nodes, missing_models, path_models, bad_combo = [], [], [], []
    seen_models = set()
    virt = virtual_types(wf, oi)
    for n, where in all_nodes(wf):
        t = n.get("type", "")
        if t in virt or t.startswith("PrimitiveNode"):
            continue
        cls = t.split("<")[0] if "<" in t and ">" in t else t
        if cls not in oi:
            missing_nodes.append(f"{t}" + (f"@{where}" if where else ""))
            continue
        wv = [v for v in (n.get("widgets_values") or []) if not (isinstance(v, str) and v in CTRL)]
        order = widget_order(oi, cls)
        fields = LOADER_FIELD.get(cls, [])
        byfield = {k: (wv[i] if i < len(wv) else None) for i, (k, _ty) in enumerate(order)}
        for f in fields:
            ref = byfield.get(f)
            if not isinstance(ref, str) or not ref or ref in seen_models:
                continue
            seen_models.add(ref)
            opts = engine_field_options(oi, cls, f)
            if opts is None:
                continue
            if ref in opts:
                continue
            base = ref.replace("\\", "/").split("/")[-1].lower()
            near = [o for o in opts if o.replace("\\", "/").split("/")[-1].lower() == base]
            (path_models if near else missing_models).append(ref)
        for i, (k, ty) in enumerate(order):
            if ty != "COMBO" or i >= len(wv) or k in fields:
                continue
            opts = engine_field_options(oi, cls, k)
            val = wv[i]
            if opts and len(opts) <= 2000 and isinstance(val, str) and val not in opts:
                bad_combo.append(f"{t}.{k}={val!r}" + (f"@{where}" if where else ""))
    return missing_nodes, missing_models, path_models, bad_combo


def new_banner(wf, oi):
    mn, mm, pm, bc = classify(wf, oi)
    lines = [
        f"{NEW_HEAD};1127「两台均不可跑」已过时,旧判据见 {OLD_BASIS})】",
        "- Mac:Krea2 权重 09-24 已退役,不可跑。",
    ]
    if not mn and not mm and not pm and not bc:
        lines.append("- Windows:件齐——引用的模型与节点引擎全有;未记录实弹。")
    else:
        hints = sorted({HINT[m] for m in mm if m in HINT})
        lines.append("- Windows:" + ";".join(
            [f"缺节点 {('、'.join(mn))}"] * bool(mn)
            + [f"缺模型 {('、'.join(mm))}"] * bool(mm)
            + [f"路径不同(件在、串不同,要用需改指) {('、'.join(pm))}"] * bool(pm)
            + [f"控件值不在选项 {('、'.join(bc))}"] * bool(bc)) + "。")
        if hints:
            lines.append("- 替代件(未改指):" + ";".join(hints) + "。")
        lines.append("- 缺的件未补、在的件未改指:本件控件值原样;要用时按上列补/改,下载模型逐件请示(D7),装插件另行明令(D6)。")
    return "\n".join(lines)


def split_block(text):
    """返回 (首块, 余文):首块=开头到第一个空行(不含空行)。"""
    parts = text.split("\n\n", 1)
    return parts[0], ("\n\n" + parts[1] if len(parts) > 1 else "")


def main(argv):
    args = [a for a in argv[1:] if not a.startswith("--")]
    apply = "--apply" in argv
    only = set()
    if "--only" in argv:
        only = set(args[1:])
    oi_path = Path(args[0])
    oi = json.loads(oi_path.read_text(encoding="utf-8"))
    rows = []
    for p in sorted(KREA2.rglob("*.json")):
        raw = p.read_text(encoding="utf-8")
        if OLD_HEAD not in raw and NEW_HEAD not in raw:
            continue
        if only and p.name not in only:
            continue
        wf = json.loads(raw)
        hits = [n for n in wf.get("nodes", []) if n.get("type") in ("Note", "MarkdownNote")
                and isinstance((n.get("widgets_values") or [None])[0], str)
                and ((n["widgets_values"][0].startswith(OLD_HEAD)) or n["widgets_values"][0].startswith(NEW_HEAD))]
        if len(hits) != 1:
            print(f"FAIL {p.name}: 横幅节点 {len(hits)} 个(应恰 1)"); return 2
        node = hits[0]
        old_text = node["widgets_values"][0]
        old_block, rest = split_block(old_text)
        new_block = new_banner(wf, oi)
        new_text = new_block + rest
        mn, mm, pm, bc = classify(wf, oi)
        rows.append((p.name, node["id"], mn, mm, pm, bc))
        if old_text == new_text:
            continue
        if apply:
            # raw 串替换:旧串(两种转义形态)在全文的出现次数必须等于它在该节点序列化里的次数
            # (新版前端把同一段文字存成 widgets_values[0] 与 widgets_named.text 两份),相等才整节点替换
            replaced = 0
            node_enc = json.dumps(node, ensure_ascii=False)
            for enc in (json.dumps(old_text, ensure_ascii=False), json.dumps(old_text, ensure_ascii=True)):
                cnt = raw.count(enc)
                if cnt == 0:
                    continue
                if cnt != node_enc.count(enc):
                    print(f"FAIL {p.name}: 旧横幅串全文 {cnt} 次、节点内 {node_enc.count(enc)} 次,不一致"); return 2
                raw = raw.replace(enc, json.dumps(new_text, ensure_ascii=False)); replaced += cnt
                break
            if not replaced:
                print(f"FAIL {p.name}: 文件里找不到旧横幅串(转义形态未知)"); return 2
            p.write_text(raw, encoding="utf-8")
    for name, nid, mn, mm, pm, bc in rows:
        tag = "件齐" if not (mn or mm or pm or bc) else "有缺"
        print(f"  {tag}  {name} [Note {nid}]  节点缺={len(mn)} 模型缺={len(mm)} 路径={len(pm)} 控件={len(bc)}")
        for x in (mm[:6] + pm[:3] + mn[:4] + bc[:2]):
            print(f"          · {x}")
    print(f"{len(rows)} 件{'已写盘' if apply else '试算'}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
