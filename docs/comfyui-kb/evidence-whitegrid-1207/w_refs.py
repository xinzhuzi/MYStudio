#!/usr/bin/env python3
"""白膜九宫格实弹 · 参考图路第一步:出三张彩色参考图(1207)。

视频原法=4 图输入:空白宫格模板 + 人物甲 + 人物乙 + 场景。本仓盘上没有对应
人物素材,先用中性 t2i 图(同 w_gen.build)现出三张**彩色**参考图——刻意用
高饱和、互不相同的主色(甲=鲜红卫衣,乙=藏青风衣),后面好量化「漏色」。
参数同 A 版(25 步/cfg 1/euler/simple),尺寸缩到约 1MP 省时间。
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import w_gen  # noqa: E402

REFS = [
    ("refA", 768, 1024,
     "一张人物参考照:一名二十岁左右的年轻男子全身站姿,正面朝向镜头,双臂自然下垂,表情平静,"
     "站在纯浅灰背景前,均匀柔和的棚拍光。他留利落的黑色短发,穿鲜红色连帽卫衣(帽子垂在背后)、"
     "深蓝色束脚运动裤、白色运动鞋,身材偏高偏瘦。写实摄影,细节清晰。"),
    ("refB", 768, 1024,
     "一张人物参考照:一名二十五岁左右的男子全身站姿,正面朝向镜头,双臂自然下垂,表情平静,"
     "站在纯浅灰背景前,均匀柔和的棚拍光。他把黑色长发束成一条马尾,穿藏青色长风衣(下摆过膝)、"
     "浅灰色长裤、棕色皮靴,身材偏矮结实。写实摄影,细节清晰。"),
    ("refScene", 1280, 720,
     "一张场景参考照:雨后的一条窄巷,两侧是红砖墙,左侧墙中间有一个深色门洞,右侧墙立着一根竖直的"
     "金属排水管,地面湿滑并映出倒影,巷子尽头透出明亮的天光。写实摄影,横幅,细节清晰。"),
]


def run(graph: dict, tag: str) -> Path:
    out = w_gen.OUT
    (out / f"{tag}.graph.json").write_text(__import__("json").dumps(graph, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[{time.strftime('%H:%M:%S')}] 提交 {tag}", flush=True)
    t0 = time.time()
    code, resp = w_gen.http("POST", "/prompt", {"prompt": graph, "client_id": "whitegrid-1207"}, timeout=60)
    if code != 200 or not isinstance(resp.get("prompt_id"), str):
        print(f"提交失败 HTTP {code}: {__import__('json').dumps(resp, ensure_ascii=False)[:1500]}", flush=True)
        raise SystemExit(2)
    pid = resp["prompt_id"]
    last = 0.0
    while True:
        time.sleep(5)
        _, hist = w_gen.http("GET", f"/history/{pid}", timeout=20)
        entry = (hist or {}).get(pid) if isinstance(hist, dict) else None
        if entry:
            if (entry.get("status") or {}).get("status_str") == "error":
                print(f"引擎报错: {__import__('json').dumps(entry.get('status'), ensure_ascii=False)[:2000]}", flush=True)
                raise SystemExit(3)
            images = (((entry.get("outputs") or {}).get("9") or {}).get("images")) or []
            if images:
                break
        if time.time() - last >= 60:
            print(f"[{time.strftime('%H:%M:%S')}] {tag} 已等 {time.time() - t0:.0f}s", flush=True)
            last = time.time()
        if time.time() - t0 > 1500:
            print("1500s 未出图,停", flush=True)
            raise SystemExit(4)
    import urllib.parse
    import urllib.request
    img = images[0]
    qs = urllib.parse.urlencode({"filename": img["filename"], "subfolder": img.get("subfolder", ""),
                                 "type": img.get("type", "output")})
    with urllib.request.urlopen(f"{w_gen.ENGINE}/view?{qs}", timeout=120) as r:
        blob = r.read()
    path = out / f"{tag}.png"
    path.write_bytes(blob)
    print(f"[{time.strftime('%H:%M:%S')}] 完成 {tag}.png {len(blob)}B,耗时 {time.time() - t0:.0f}s", flush=True)
    return path


def main() -> None:
    for name, w, h, prompt in REFS:
        tag = f"{name}-s20261207-{w}x{h}"
        (w_gen.OUT / f"{tag}.prompt.txt").write_text(prompt, encoding="utf-8")
        run(w_gen.build(prompt, 20261207, 25, w, h), tag)


if __name__ == "__main__":
    main()
