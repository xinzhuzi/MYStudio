#!/usr/bin/env python3
"""白膜九宫格实弹 · 参考图路第二步:4 图编辑出整版(1207)。

视频原法=空白宫格模板 + 人物甲 + 人物乙 + 场景,一次出整版。图结构照仓内
workflows/1_图片/QwenImage2.1/2_图生图/qwen21-multiref-edit.json(UNETLoader →
QwenImage21Cache → KSampler;TextEncodeQwenImage21 槽0/1/2=positive/negative/latent,
latent 直进 KSampler=画布跟随 image_1);采样=该件口径 25 步/cfg 1/euler/simple,
TE resolution=0(官方编辑模板同款)。入参名以引擎 /object_info 实查为准。
参考图先经 /upload/image 传引擎 input。提示词结构照源包模板(参考素材职责/
全局一致性/9 格剧情/排版)+ 真源 §三 白膜 style 段。
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import w_gen  # noqa: E402

PROMPT = (
    "一幅 3×3 的九宫格电影分镜预演图,九格的内容全部重新绘制。\n\n"
    "【参考素材职责】(各管各,不混用)\n"
    "<image1>是空白九宫格模板:只定 3×3 网格结构与分隔线,九格的位置、大小和分隔线完全照它,格内原有内容全部覆盖重画。\n"
    "<image2>只定人物甲的身份:脸、黑色短发、体型,以及连帽卫衣、束脚运动裤、运动鞋的款式。\n"
    "<image3>只定人物乙的身份:束成马尾的长发、体型,以及过膝长风衣、皮靴的款式;必须与甲一眼可区分。\n"
    "<image4>只定场景:窄巷的空间结构、两侧砖墙、左侧门洞、右侧排水管、湿滑的地面。\n"
    "三张参考图只提供形状、服装款式、发型和空间结构,成图一律按下面的白模画风重画。\n\n"
    "【画风·白膜预演】\n"
    "整张图是纯灰阶的单色白模渲染(未上色的石膏素模):人物、服装、道具和场景都是哑光灰白的石膏材质,"
    "只靠形体、轮廓、衣褶起伏和明暗关系塑形,从纯白到深黑之间过渡;整张图只有黑、白、灰三种明暗。"
    "单一柔和主光从画面左上方照下,九格的投影方向一致。每格用 35 到 50mm 电影镜头拍摄,九格镜头语言统一,"
    "画面呈现干净的石膏雕塑摄影质感。\n\n"
    "【全局一致性】\n"
    "九格是同两个人、同一场景、同一时段:脸、发型、服装款式、场景陈设完全一致,画面里只有甲乙两个人。"
    "甲始终站在画面左侧,乙始终站在画面右侧,镜头始终在两人连线的同一侧,九格屏幕方向保持一致。\n\n"
    "【9 格剧情】(从左到右、从上到下)\n"
    "第 1 格 大全景:窄巷纵深,甲在左、乙在右,相距约五步对峙,巷子尽头透出一块亮光。\n"
    "第 2 格 中景:甲向前迈出一步,甲自己的右手推向乙的胸口。\n"
    "第 3 格 近景:乙被推得上身后仰,束起的长发向后甩开。\n"
    "第 4 格 手部特写:乙的右手紧紧抓住甲伸来的手腕。\n"
    "第 5 格 中景:乙顺势转身别住甲的手臂,甲被带得身体前倾。\n"
    "第 6 格 脚部特写:甲的运动鞋在湿滑的地面上打滑。\n"
    "第 7 格 中景:甲挥出一记右摆拳,打向乙的脸。\n"
    "第 8 格 低机位中景:乙被击中后仰,倒向右侧墙根。\n"
    "第 9 格 大全景:乙靠着右侧墙根坐在地上,甲背对镜头朝巷口走远。\n\n"
    "【排版】\n"
    "九格画面填满 <image1> 的每个格子,格与格之间保留模板的细线分隔,每格画面完整待在格内,不跨格、不缺格;"
    "格子内部只有画面本身。"
)


def upload(path: Path, name: str) -> str:
    boundary = "----wg1207"
    body = b""
    for key, val in (("type", "input"), ("overwrite", "true")):
        body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{key}\"\r\n\r\n{val}\r\n".encode()
    body += (f"--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{name}\"\r\n"
             "Content-Type: image/png\r\n\r\n").encode() + path.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(f"{w_gen.ENGINE}/upload/image", data=body, method="POST",
                                 headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())["name"]


def build(names: list[str], seed: int, steps: int) -> dict:
    imgs = {f"images.image_{i + 1}": [str(10 + i), 0] for i in range(len(names))}
    return {
        "1": {"class_type": "UNETLoader", "inputs": {
            "unet_name": "qwen_image_2.1_bf16.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {
            "clip_name": "qwen3vl_8b_bf16_heretic.safetensors", "type": "qwen_image", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {
            "vae_name": "texture_fix_vae_for_qwen_image_2.1_bf16.safetensors"}},
        "7": {"class_type": "QwenImage21Cache", "inputs": {"model": ["1", 0], "device": "auto", "dtype": "default"}},
        **{str(10 + i): {"class_type": "LoadImage", "inputs": {"image": n}} for i, n in enumerate(names)},
        "8": {"class_type": "TextEncodeQwenImage21", "inputs": {
            "clip": ["2", 0], "prompt": PROMPT, "negative_prompt": "", "resolution": 0,
            "vae": ["3", 0], **imgs}},
        "9": {"class_type": "KSampler", "inputs": {
            "model": ["7", 0], "seed": seed, "steps": steps, "cfg": 1.0,
            "sampler_name": "euler", "scheduler": "simple",
            "positive": ["8", 0], "negative": ["8", 1], "latent_image": ["8", 2], "denoise": 1.0}},
        "14": {"class_type": "VAEDecode", "inputs": {"samples": ["9", 0], "vae": ["3", 0]}},
        "15": {"class_type": "SaveImage", "inputs": {"filename_prefix": "MYStudio", "images": ["14", 0]}},
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=20261207)
    ap.add_argument("--steps", type=int, default=25)
    ap.add_argument("--tag", default="R1-refroute")
    args = ap.parse_args()
    here = Path(__file__).resolve().parent
    out = w_gen.OUT
    files = [
        (here / "refs" / "wg1207_grid3x3.png", "wg1207_grid3x3.png"),
        (out / "refA-s20261207-768x1024.png", "wg1207_refA.png"),
        (out / "refB-s20261207-768x1024.png", "wg1207_refB.png"),
        (out / "refScene-s20261207-1280x720.png", "wg1207_refScene.png"),
    ]
    for p, _ in files:
        if not p.exists():
            raise SystemExit(f"缺参考图 {p}")
    names = [upload(p, n) for p, n in files]
    print(f"[{time.strftime('%H:%M:%S')}] 已上传 {names}", flush=True)
    graph = build(names, args.seed, args.steps)
    (out / f"{args.tag}.prompt.txt").write_text(PROMPT, encoding="utf-8")
    (out / f"{args.tag}.graph.json").write_text(json.dumps(graph, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[{time.strftime('%H:%M:%S')}] 提交 {args.tag} 提示词 {len(PROMPT)} 字", flush=True)
    t0 = time.time()
    code, resp = w_gen.http("POST", "/prompt", {"prompt": graph, "client_id": "whitegrid-1207"}, timeout=60)
    if code != 200 or not isinstance(resp.get("prompt_id"), str):
        print(f"提交失败 HTTP {code}: {json.dumps(resp, ensure_ascii=False)[:1500]}", flush=True)
        raise SystemExit(2)
    pid = resp["prompt_id"]
    print(f"任务号 {pid}", flush=True)
    last = 0.0
    while True:
        time.sleep(5)
        _, hist = w_gen.http("GET", f"/history/{pid}", timeout=20)
        entry = (hist or {}).get(pid) if isinstance(hist, dict) else None
        if entry:
            if (entry.get("status") or {}).get("status_str") == "error":
                print(f"引擎报错: {json.dumps(entry.get('status'), ensure_ascii=False)[:2000]}", flush=True)
                raise SystemExit(3)
            images = (((entry.get("outputs") or {}).get("15") or {}).get("images")) or []
            if images:
                break
        if time.time() - last >= 60:
            print(f"[{time.strftime('%H:%M:%S')}] {args.tag} 已等 {time.time() - t0:.0f}s", flush=True)
            last = time.time()
        if time.time() - t0 > 1700:
            print("1700s 未出图,停", flush=True)
            raise SystemExit(4)
    img = images[0]
    qs = urllib.parse.urlencode({"filename": img["filename"], "subfolder": img.get("subfolder", ""),
                                 "type": img.get("type", "output")})
    with urllib.request.urlopen(f"{w_gen.ENGINE}/view?{qs}", timeout=120) as r:
        blob = r.read()
    (out / f"{args.tag}.png").write_bytes(blob)
    print(f"[{time.strftime('%H:%M:%S')}] 完成 {args.tag}.png {len(blob)}B,耗时 {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
