#!/usr/bin/env python3
"""krea2_aiden_chain_build_0102.py — 把 Aiden_0 的 Krea2 四段链(BV1UsGK6YEvg 夸克包原件)改造成本库件。

用法: python3 krea2_aiden_chain_build_0102.py [作者原件.json]
       缺省读仓内逐字节存档 docs/comfyui-kb/krea2-Aiden-全方位美学-2026-08/1-Aiden-KREA2模型测试工作流.json
输出: apps/backend/comfyui/workflows/1_图片/krea2/1_文生图/K2-全方位美学-四段链.json
幂等:每跑都从原件重放;语义面变换全在本文件,布局交给 workflow_layout_normalize_campaign.py
     (--apply --only workflows/1_图片/krea2/1_文生图/K2-全方位美学-四段链.json,整理只动坐标)。

变换清单(与横幅「入库时对引擎做的替换」一表同步):
  1. 模型路径改为 Windows 引擎家布局;turbo mxfp8 → 已在的 int8_convrot(不重复装 12.9G)
  2. 作者的 9 节点手工 SeedVR2 段 → 官方 SeedVR2LoadDiTModel / SeedVR2LoadVAEModel / SeedVR2VideoUpscaler
     (ComfyUI 0.46 的 SeedVR2 模型住专用 seedvr2 夹,UNETLoader/VAELoader 读不到)
  3. llama_cpp 反推组(7)→ MarkdownNote 存两段系统词;TE_MAN_Batch_Prompt → PrimitiveStringMultiline;
     TE_MAN 存图 → SaveImage;孤海注释×4/忽略多组孤海/作者测试图×5 → 删(要点并入横幅)
"""
import json, sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else REPO / "docs/comfyui-kb/krea2-Aiden-全方位美学-2026-08/1-Aiden-KREA2模型测试工作流.json"
OUT = REPO / "apps/backend/comfyui/workflows/1_图片/krea2/1_文生图/K2-全方位美学-四段链.json"

# ---- 1. 模型路径(作者串 → 本机引擎家串) ----
REMAP = {
    169: "Krea2\\krea2_raw_int8_convrot.safetensors",
    120: "Krea2\\krea2_turbo_int8_convrot.safetensors",
    2:   "qwen3vl_4b_fp8_scaled.safetensors",
    3:   "qwen_image_vae.safetensors",
    208: "Flux2\\Flux2-Klein-9B-True-V3-fp8mixed.safetensors",
    211: "qwen_3_8b_fp8mixed.safetensors",
    209: "flux2-vae.safetensors",
    210: "flux2lora\\Flux2-Klein-9B-consistency-V2.safetensors",
    182: "Krea2_TextFusion_Refusal_Reduction.safetensors",
    83:  "krea2-Cc-MJ-风格滤镜.safetensors",
    228: "RebelMidjourney_29.safetensors",
    224: "Afterlight_v1.safetensors",
    219: "krea2-Cc-天魔-身材.safetensors",
    220: "krea2-Cc风情万种-风格.safetensors",
    230: "GLOWk2_epoch_4.safetensors",
}
# ---- 2. 删 ----
DEL = {15, 16, 10, 100, 13, 11, 221,           # llama_cpp 反推组 + easy positive/showAnything
       222,                                     # 未接线的第二组批量提示词
       154, 149, 150, 152, 242,                 # 作者测试图(未接线)
       70, 67, 243, 244, 142,                   # 孤海注释×4 + 忽略多组孤海
       112, 113, 109, 117, 110, 111, 116, 107, 115}  # 手工 SeedVR2 段

ID_DIT, ID_VAE, ID_UP = 300, 301, 302
ID_BANNER, ID_TMPL = 310, 311
SEEDVR2_RESOLUTION = 2304   # 16:9 1MP 档:1366×768 → ×1.5 ≈ 2048×1152 → ×2 短边
LIVE = """2026-01-02,Windows 引擎(RTX PRO 4000 Blackwell 24G,ComfyUI 0.46.3):把本件展平成 API 图经 `/prompt` 直投;seed [161] 随机、[162]=210、[202]=210、[302]=42。
- **A 人物组**(开关 true,作者首条提示词,摘放大段):执行 **111 秒**;一采 1360×768 → 二采 2040×1152 → f2k 2032×1152。Raw 出构图与素衣,Turbo 段长出发冠/银纱刺绣/轮廓光/云海,f2k 段皮肤质感与细节明显加密,回配后色调与二采一致。
- **B 整链**(放大短边 2304):前三段命中缓存,放大段 **57 秒**,成图 **4064×2304**(12 MB);与二采 2K 图做 100% 裁切对比,睫毛/发丝/珍珠更细、无伪影。
- **C 场景组**(开关 false,作者悬浮城市提示词,整链):**125 秒**(加载器等 18 节点命中缓存),成图 4064×2304(13 MB);MJ 风格滤镜 + Afterlight 的场景观感成立。
- 冷跑全程估约 170 秒(111 + 57);三发显存未溢出(跑后常驻 8–9 GB)。
- 未验:画布端「运行」按钮(只验了 API 直投);[230] GLOW 按作者默认旁路未参与(件 0102 下午已装,见模型清单)。"""


def widget_inputs(pairs):
    return [{"name": w, "type": t, "link": None, "widget": {"name": w}} for w, t in pairs]


def main():
    d = json.loads(SRC.read_text(encoding="utf-8"))
    nodes = {n["id"]: n for n in d["nodes"]}

    # 作者两段反推系统词、首条提示词(删节点前先取)
    sys_easy = nodes[221]["widgets_values"][0]
    sys_llama = nodes[10]["widgets_values"][1]
    first_prompt = json.loads(nodes[223]["widgets_values"][0])[0]

    for nid, val in REMAP.items():
        nodes[nid]["widgets_values"][0] = val

    # ---- 连线:删触及 DEL 的 ----
    links = [l for l in d["links"] if l[1] not in DEL and l[3] not in DEL]
    l_108_237 = next(i["link"] for i in nodes[237]["inputs"] if i["name"] == "images")  # PurgeVRAM → 存图,保留
    d["nodes"] = [n for n in d["nodes"] if n["id"] not in DEL]

    # ---- 223:TE_MAN_Batch_Prompt → PrimitiveStringMultiline(保留到 [7].text 的出线) ----
    n223 = nodes[223]
    n223.update(type="PrimitiveStringMultiline", title="正向提示词",
                properties={"Node name for S&R": "PrimitiveStringMultiline"},
                widgets_values=[first_prompt],
                inputs=widget_inputs([("value", "STRING")]),
                outputs=[{"name": "STRING", "type": "STRING", "links": n223["outputs"][0].get("links"), "slot_index": 0}],
                size=[520, 320])

    # ---- 237:TE_image_pro_save_image_with_output → SaveImage ----
    nodes[237].update(type="SaveImage", title="存图", properties={"Node name for S&R": "SaveImage"},
                      widgets_values=["K2/全方位美学"],
                      inputs=[{"name": "images", "type": "IMAGE", "link": l_108_237}] + widget_inputs([("filename_prefix", "STRING")]),
                      outputs=[{"name": "images", "type": "IMAGE", "links": None, "slot_index": 0}], size=[420, 380])

    # ---- 新放大段四条线:[217]→[UP].image,[DIT]→.dit,[VAE]→.vae,[UP]→[108].anything ----
    lid = d["last_link_id"]
    l_img, l_dit, l_vae, l_out = lid + 1, lid + 2, lid + 3, lid + 4
    links += [[l_img, 217, 0, ID_UP, 0, "IMAGE"], [l_dit, ID_DIT, 0, ID_UP, 1, "SEEDVR2_DIT"],
              [l_vae, ID_VAE, 0, ID_UP, 2, "SEEDVR2_VAE"], [l_out, ID_UP, 0, 108, 0, "IMAGE"]]
    nodes[108]["inputs"] = [{"name": "anything", "type": "*", "link": l_out}]

    def node(nid, t, title, wv, inputs, outputs, pos, size):
        return {"id": nid, "type": t, "title": title, "properties": {"Node name for S&R": t}, "widgets_values": wv,
                "inputs": inputs, "outputs": outputs, "pos": pos, "size": size, "flags": {}, "order": 0, "mode": 0}
    d["nodes"] += [
        node(ID_DIT, "SeedVR2LoadDiTModel", "SeedVR2 7B(加载)",
             ["seedvr2_7b_sharp_fp8_e4m3fn.safetensors", "cuda:0", 0, False, "none", False, "sdpa"],
             [{"name": "torch_compile_args", "type": "TORCH_COMPILE_ARGS", "link": None}] + widget_inputs([
                 ("model", "COMBO"), ("device", "COMBO"), ("blocks_to_swap", "INT"), ("swap_io_components", "BOOLEAN"),
                 ("offload_device", "COMBO"), ("cache_model", "BOOLEAN"), ("attention_mode", "COMBO")]),
             [{"name": "SEEDVR2_DIT", "type": "SEEDVR2_DIT", "links": [l_dit], "slot_index": 0}], [2440, -200], [340, 340]),
        node(ID_VAE, "SeedVR2LoadVAEModel", "SeedVR2 VAE(加载)",
             ["ema_vae_fp16.safetensors", "cuda:0", True, 512, 160, True, 512, 160, "false", "none", False],
             [{"name": "torch_compile_args", "type": "TORCH_COMPILE_ARGS", "link": None}] + widget_inputs([
                 ("model", "COMBO"), ("device", "COMBO"), ("encode_tiled", "BOOLEAN"), ("encode_tile_size", "INT"),
                 ("encode_tile_overlap", "INT"), ("decode_tiled", "BOOLEAN"), ("decode_tile_size", "INT"),
                 ("decode_tile_overlap", "INT"), ("tile_debug", "COMBO"), ("offload_device", "COMBO"), ("cache_model", "BOOLEAN")]),
             [{"name": "SEEDVR2_VAE", "type": "SEEDVR2_VAE", "links": [l_vae], "slot_index": 0}], [2440, 180], [340, 420]),
        node(ID_UP, "SeedVR2VideoUpscaler", "SeedVR2 放大(短边=resolution)",
             [42, "fixed", SEEDVR2_RESOLUTION, 0, 1, False, "lab", 0, 0, 0.0, 0.0, "none", False],
             [{"name": "image", "type": "IMAGE", "link": l_img}, {"name": "dit", "type": "SEEDVR2_DIT", "link": l_dit},
              {"name": "vae", "type": "SEEDVR2_VAE", "link": l_vae}] + widget_inputs([
                 ("seed", "INT"), ("resolution", "INT"), ("max_resolution", "INT"), ("batch_size", "INT"),
                 ("uniform_batch_size", "BOOLEAN"), ("color_correction", "COMBO"), ("temporal_overlap", "INT"),
                 ("prepend_frames", "INT"), ("input_noise_scale", "FLOAT"), ("latent_noise_scale", "FLOAT"),
                 ("offload_device", "COMBO"), ("enable_debug", "BOOLEAN")]),
             [{"name": "IMAGE", "type": "IMAGE", "links": [l_out], "slot_index": 0}], [2820, -200], [380, 560]),
        node(ID_BANNER, "MarkdownNote", "说明(先读我)", [BANNER.replace("{{RES}}", str(SEEDVR2_RESOLUTION)).replace("{{LIVE}}", LIVE)],
             [], [], [-450, -1180], [1250, 900]),
        node(ID_TMPL, "MarkdownNote", "提示词反推模板(作者)",
             [TMPL.replace("{{SYS1}}", sys_easy).replace("{{SYS2}}", sys_llama)], [], [], [-2030, -200], [1000, 520]),
    ]
    for n in d["nodes"]:
        if n["id"] in (ID_DIT, ID_VAE, ID_UP, ID_BANNER, ID_TMPL): n["mode"] = 0

    # ---- 以 links 数组为准重算每个节点 outputs.links ----
    by_src = {}
    for l in links: by_src.setdefault(l[1], []).append(l)
    for n in d["nodes"]:
        for k, o in enumerate(n.get("outputs") or []):
            ids = [l[0] for l in by_src.get(n["id"], []) if l[2] == k]
            o["links"] = ids or None

    for g in d["groups"]:
        if g["title"] == "llama反推": g["title"] = "提示词反推模板(旁路说明)"
        if g["title"] == "seedvr放大": g["title"] = "seedvr放大(官方三节点)"
    d["last_node_id"] = max(n["id"] for n in d["nodes"]); d["last_link_id"] = l_out
    d["extra"] = {"ds": {"scale": 0.55, "offset": [2200, 1300]}, "frontendVersion": "1.42.8"}
    d["links"] = links
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(d, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {OUT}  nodes={len(d['nodes'])} links={len(links)}")


BANNER = r"""# K2-全方位美学-四段链(Raw → Turbo → FLUX.2 Klein → SeedVR2)

**来源**:B 站 Aiden_0「ComfyUI-96-Krea2 RAW+Turbo实测:简直是全能艺术家」(BV1UsGK6YEvg,2026-08-01);作者夸克包 `pan.quark.cn/s/0005dab8299d`;2026-01-02 入库,用户裁「全链落实」。作者原件逐字节存 `docs/comfyui-kb/krea2-Aiden-全方位美学-2026-08/`,本件由生成器 `apps/build/scripts/campaigns/krea2_aiden_chain_build_0102.py` 从原件重放。

## 四段怎么走
1. **一采样 [161]** Raw int8 + 破限 LoRA `TextFusion_Refusal_Reduction` 0.8:12 步表跑 0→8 = **8 步**,cfg **1.5**,带负向 [172];空潜 1MP(画幅在 [23])。出构图草稿,[165] 可预览。
2. **二采样 [162]** latent ×1.5 后 Turbo + 风格 LoRA:12 步表跑 6→12 = **6 步**,cfg 1,负向零化。
   - 开关 [233]:**true = 人物组**(天魔-身材 1.0 → 风情万种-风格 0.65 → GLOW 0.35 旁路);**false = 场景组**(MJ-风格滤镜 0.5 → RebelMJ 旁路 → Afterlight 0.35)。
   - 作者注:LoRA 数值别调大;GLOW ≤0.5,高了破画面。
3. **f2k [202]** FLUX.2 Klein 9B(True V3 fp8)+ consistency V2 0.85:**4 步**,参考 latent = 二采出图再编码,正向 [207]「4K,高清,增强真实质感」。**做动漫关掉 f2k**(旁路 [202],把 [217] 的 image_target 改接 [166])。出图后 [217] 按二采原色回配 0.85。
4. **放大 [302]** SeedVR2 7B sharp:`resolution` = 成图**短边**目标像素(16:9 1MP 档二采后短边 ≈1152 → 填 {{RES}} 即 ×2);批大小 1;色彩校正 lab。

## 入库时对引擎做的替换(作者件 → 本机)
| 作者件 | 本机 | 为什么 |
|---|---|---|
| `krea2_turbo_mxfp8` | `Krea2\krea2_turbo_int8_convrot` | 引擎已有 int8,不重复装 12.9G |
| 手工放大 9 节点(UNETLoader/VAELoader + KSampler 1 步 + Tiled 编解码 + Pre/PostProcess) | `SeedVR2LoadDiTModel` / `SeedVR2LoadVAEModel` / `SeedVR2VideoUpscaler` | ComfyUI 0.46 的 SeedVR2 模型住专用 `seedvr2` 夹,通用加载器读不到;官方一站式节点等价(1 步、lab 校色) |
| llama_cpp 反推组(7 节点)+ TE_MAN 批量提示词 | 注记 [311] 存两段系统词;[223] 换核心多行文本 | 引擎无 llama_cpp / TE_MAN 节点;反推在 App 侧做 |
| TE_MAN 存图 / 孤海注释 ×4 / 忽略多组孤海 / 作者测试图 ×5 | `SaveImage` / 要点并入本注记 / 删 | 画布整洁 |

## 模型与 LoRA(Windows 引擎家 `E:\IP\dhp\comfyui\ComfyUI\models\`)
- `diffusion_models\Krea2\krea2_raw_int8_convrot`(13.5G,Comfy-Org/Krea-2)、`Krea2\krea2_turbo_int8_convrot`
- `diffusion_models\Flux2\Flux2-Klein-9B-True-V3-fp8mixed`(9.4G,wikeeyang/Flux2-Klein-9B-True-V3)
- `text_encoders\qwen_3_8b_fp8mixed`(8.7G,Comfy-Org/Flux-2-Klein-9B;Klein 9B 的官方编码器就是 Qwen3-8B)、`qwen3vl_4b_fp8_scaled`
- `vae\qwen_image_vae`、`flux2-vae`;`seedvr2\seedvr2_7b_sharp_fp8_e4m3fn`、`ema_vae_fp16`
- `loras\`:`Krea2_TextFusion_Refusal_Reduction`、`krea2-Cc-天魔-身材`、`krea2-Cc风情万种-风格`、`krea2-Cc-MJ-风格滤镜`、`Afterlight_v1`、`RebelMidjourney_29`、`GLOWk2_epoch_4`(CivitAI「[BSS] - Styles for Krea2」,0102 下午补装,SHA256 `e18f2076…cb10e3`)、`flux2lora\Flux2-Klein-9B-consistency-V2`
- **GLOW 已装、默认不启用**:[230] 保持作者的旁路态;要发光/霓虹观感就取消 [230] 旁路,强度 0.35 起、别超 0.5。

## 实弹记录
{{LIVE}}
"""

TMPL = r"""# 提示词反推模板(作者 Aiden_0,原为 llama_cpp + Qwen3.5-9B 无审查 gguf 旁路组)

作者件里这组是**旁路工具**:VLM 按系统词把一句主题扩写成 Krea 2 提示词,输出没接进采样器,靠手工拷到 [223]。本机引擎没装 llama_cpp 节点,故留模板、去节点——要用就在 App 侧的扩写/任意 VLM 里贴这两段。

## 系统词 A(`easy positive [221]`,主题→提示词)
{{SYS1}}

## 系统词 B(`llama_cpp_instruct_adv [10]`,「Prompt Style - Extreme Detailed」)
{{SYS2}}

用法:在「核心主题」处填一句话,「创作模式/画幅方向/视觉倾向」按需改;输出直接粘到 [223]。
"""

if __name__ == "__main__":
    main()
