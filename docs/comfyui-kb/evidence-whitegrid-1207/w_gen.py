#!/usr/bin/env python3
"""白膜九宫格实弹 · 直投引擎(1207)。

中性 Qwen-Image-2.1 文生图 API 图(零道劫底座、零 LoRA):节点与参数照仓内
官方模板 workflows/1_图片/QwenImage2.1/1_文生图/qwen21-t2i.json(UNETLoader +
CLIPLoader + VAELoader + TextEncodeQwenImage21 + EmptyLatentImage + KSampler
25 步 cfg1 euler/simple + VAEDecode + SaveImage);入参名以引擎 /object_info 实查为准。
画幅 1920×1056(16 整除;切 3×3=640×352,同 KB 真源尺寸链)。
直投 http://127.0.0.1:17001/prompt(与仓内直投器同法,不经 sidecar 生成链),
轮询 /history 取图落 out/。提示词=KB 真源 §三 白膜 style 段 + 自拟九格节拍。
"""
from __future__ import annotations

import argparse
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ENGINE = "http://127.0.0.1:17001"
HERE = Path(__file__).resolve().parent
OUT = HERE / "out"

STYLE = (
    "一张 3×3 的九宫格电影分镜预演图,九格横向排列成三行三列。"
    "整张图是纯灰阶的单色白模渲染(未上色的石膏素模):人物、服装、道具和场景都是哑光灰白的石膏材质,"
    "只靠形体、轮廓、衣褶起伏和明暗关系塑形,从纯白到深黑之间过渡。"
    "单一柔和主光从画面左上方照下,九格的投影方向一致。"
    "每格是 16:9 的横向画幅,用 35 到 50mm 电影镜头拍摄,九格的镜头语言统一;"
    "画面呈现干净的石膏雕塑摄影质感。"
)

LAYOUT_WITH_LABELS = (
    "版式:整张图分三行三列,格与格之间是细而直的白色分隔线,每格画面完整地待在自己的格子里。"
    "整张图顶部是一条横贯的窄标题带,居中排一行大写英文标题「RAIN ALLEY」,"
    "标题下方一行小号英文副标题「Close-quarters fight study」。"
    "每格正下方的分隔带里居中排一个小编号,九格依次为 P01、P02、P03、P04、P05、P06、P07、P08、P09。"
    "格子内部只有画面本身。"
)

LAYOUT_PLAIN = (
    "版式:整张图分三行三列,九格从左到右、从上到下连续阅读,格与格之间是细而直的白色分隔线,"
    "每格画面完整地待在自己的格子里,格子内部只有画面本身。"
)

CAST = (
    "人物与场景(九格保持完全一致):甲是一名短发年轻男子,穿连帽卫衣(帽子垂在背后)、束脚长裤和运动鞋,身材偏高;"
    "乙是一名束长发的男子,穿下摆过膝的长风衣和皮靴,身材偏矮。"
    "两人处于同一条雨后的窄巷:两侧是砖墙,左侧墙有一个门洞,右侧墙立着一根竖直的排水管,"
    "地面湿滑并映出倒影。九格里甲始终站在画面左侧,乙始终站在画面右侧,镜头始终在两人连线的同一侧。"
)

BEATS = (
    "九格内容按从左到右、从上到下的顺序:"
    "第一格 大全景,窄巷纵深,甲在左、乙在右,相距约五步对峙,巷子尽头透出一块亮光。"
    "第二格 中景,甲向前迈出一步,右手推向乙的胸口。"
    "第三格 近景,乙被推得上身后仰,束起的长发向后甩开。"
    "第四格 手部特写,乙的右手紧紧抓住甲伸来的手腕。"
    "第五格 中景,乙顺势转身别住甲的手臂,甲被带得身体前倾。"
    "第六格 脚部特写,甲的运动鞋在湿滑的地面上打滑。"
    "第七格 中景,甲挣脱后挥出一记右摆拳。"
    "第八格 低机位中景,乙被击中后仰倒向右侧墙根。"
    "第九格 大全景,乙靠着右侧墙根坐在地上,甲背对镜头朝巷口走远。"
)


def build(prompt: str, seed: int, steps: int, width: int, height: int) -> dict:
    return {
        "1": {"class_type": "UNETLoader", "inputs": {
            "unet_name": "qwen_image_2.1_bf16.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {
            "clip_name": "qwen3vl_8b_bf16_heretic.safetensors", "type": "qwen_image", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {
            "vae_name": "texture_fix_vae_for_qwen_image_2.1_bf16.safetensors"}},
        "4": {"class_type": "TextEncodeQwenImage21", "inputs": {
            "clip": ["2", 0], "prompt": prompt, "negative_prompt": "", "resolution": 1024}},
        "5": {"class_type": "TextEncodeQwenImage21", "inputs": {
            "clip": ["2", 0], "prompt": "", "negative_prompt": "", "resolution": 1024}},
        "6": {"class_type": "EmptyLatentImage", "inputs": {
            "width": width, "height": height, "batch_size": 1}},
        "7": {"class_type": "KSampler", "inputs": {
            "model": ["1", 0], "seed": seed, "steps": steps, "cfg": 1.0,
            "sampler_name": "euler", "scheduler": "simple",
            "positive": ["4", 0], "negative": ["5", 0],
            "latent_image": ["6", 0], "denoise": 1.0}},
        "8": {"class_type": "VAEDecode", "inputs": {"samples": ["7", 0], "vae": ["3", 0]}},
        "9": {"class_type": "SaveImage", "inputs": {
            "filename_prefix": "MYStudio", "images": ["8", 0]}},
    }


def http(method: str, path: str, payload: dict | None = None, timeout: float = 30):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        ENGINE + path, data=data, method=method,
        headers={"Content-Type": "application/json"} if data else {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        try:
            return exc.code, json.loads(exc.read().decode("utf-8"))
        except Exception:
            return exc.code, {}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--variant", choices=["A", "B"], required=True,
                    help="A=带标题行与 P01–P09 编号(视频 frame_0009 规格);B=纯九格无文字")
    ap.add_argument("--seed", type=int, default=20261207)
    ap.add_argument("--steps", type=int, default=25)
    ap.add_argument("--width", type=int, default=1920)
    ap.add_argument("--height", type=int, default=1056)
    args = ap.parse_args()

    prompt = STYLE + (LAYOUT_WITH_LABELS if args.variant == "A" else LAYOUT_PLAIN) + CAST + BEATS
    graph = build(prompt, args.seed, args.steps, args.width, args.height)
    OUT.mkdir(parents=True, exist_ok=True)
    tag = f"whitegrid-{args.variant}-s{args.seed}-{args.steps}st-{args.width}x{args.height}"
    (OUT / f"{tag}.prompt.txt").write_text(prompt, encoding="utf-8")
    (OUT / f"{tag}.graph.json").write_text(json.dumps(graph, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[{time.strftime('%H:%M:%S')}] 提交 {tag} 提示词 {len(prompt)} 字", flush=True)
    t0 = time.time()
    code, resp = http("POST", "/prompt", {"prompt": graph, "client_id": "whitegrid-1207"}, timeout=60)
    if code != 200 or not isinstance(resp.get("prompt_id"), str):
        print(f"提交失败 HTTP {code}: {json.dumps(resp, ensure_ascii=False)[:1500]}", flush=True)
        raise SystemExit(2)
    pid = resp["prompt_id"]
    print(f"任务号 {pid}(已落 {tag}.pid)", flush=True)
    (OUT / f"{tag}.pid").write_text(pid, encoding="utf-8")
    last = 0.0
    while True:
        time.sleep(5)
        code, hist = http("GET", f"/history/{pid}", timeout=20)
        entry = (hist or {}).get(pid) if isinstance(hist, dict) else None
        if entry:
            status = entry.get("status", {})
            if status.get("status_str") == "error":
                print(f"引擎报错: {json.dumps(status, ensure_ascii=False)[:2000]}", flush=True)
                raise SystemExit(3)
            images = (((entry.get("outputs") or {}).get("9") or {}).get("images")) or []
            if images:
                break
        if time.time() - last >= 30:
            try:
                _, q = http("GET", "/queue", timeout=10)
                pos = "running" if any(x[1] == pid for x in q.get("queue_running", [])) else "pending"
            except Exception:
                pos = "?"
            print(f"[{time.strftime('%H:%M:%S')}] 已等 {time.time() - t0:.0f}s({pos})", flush=True)
            last = time.time()
        if time.time() - t0 > 1500:
            print("1500s 未出图,停", flush=True)
            raise SystemExit(4)
    img = images[0]
    qs = urllib.parse.urlencode({"filename": img["filename"], "subfolder": img.get("subfolder", ""),
                                 "type": img.get("type", "output")})
    with urllib.request.urlopen(f"{ENGINE}/view?{qs}", timeout=120) as r:
        blob = r.read()
    (OUT / f"{tag}.png").write_bytes(blob)
    print(f"[{time.strftime('%H:%M:%S')}] 完成 {tag}.png {len(blob)}B,耗时 {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
