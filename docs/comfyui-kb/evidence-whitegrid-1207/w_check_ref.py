#!/usr/bin/env python3
"""白膜九宫格实弹 · 参考图路收图量化(1207)。

在 w_check.py 的量化项之上,加对「空白宫格模板」的对齐读数:
- 模板分隔线应在 x=640/1280、y=352/704(单格 640×352);实测输出里分隔线的位置与偏差
- 按模板边界切九格(640×352),逐格出彩度(定位漏色在哪一格)
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
import w_check  # noqa: E402

CUT_X = (640, 1280)
CUT_Y = (352, 704)


def main() -> None:
    path = Path(sys.argv[1])
    tag = path.stem
    w_check.main()
    im = Image.open(path).convert("RGB")
    g = np.asarray(im, dtype=np.float64).mean(axis=2)
    col_e = np.abs(np.diff(g, axis=1)).mean(axis=0)
    row_e = np.abs(np.diff(g, axis=0)).mean(axis=1)
    # 近白列/行占比(模板是白线):分隔线附近应接近整列/整行
    near_white = np.asarray(im, dtype=np.int16).min(axis=2) >= 235
    wf = near_white.mean(axis=0)
    hf = near_white.mean(axis=1)
    print("--- 对齐模板(期望竖线 640/1280,横线 352/704) ---")
    for exp in CUT_X:
        lo, hi = max(0, exp - 40), min(im.width, exp + 40)
        x = lo + int(np.argmax(col_e[lo:hi]))
        xw = lo + int(np.argmax(wf[lo:hi]))
        print(f"竖线 期望 {exp}: 边缘能量峰 {x}(偏 {x - exp:+d}px,能量 {col_e[x]:.1f}) | 近白占比峰 {xw}(偏 {xw - exp:+d}px,占比 {wf[xw]:.2f})")
    for exp in CUT_Y:
        lo, hi = max(0, exp - 40), min(im.height, exp + 40)
        y = lo + int(np.argmax(row_e[lo:hi]))
        yw = lo + int(np.argmax(hf[lo:hi]))
        print(f"横线 期望 {exp}: 边缘能量峰 {y}(偏 {y - exp:+d}px,能量 {row_e[y]:.1f}) | 近白占比峰 {yw}(偏 {yw - exp:+d}px,占比 {hf[yw]:.2f})")

    out = path.parent / "panels-ref"
    out.mkdir(exist_ok=True)
    names = ["大全景", "中景·甲推胸", "近景·乙后仰", "手特写·乙抓手腕", "中景·乙别臂", "脚特写·甲打滑",
             "中景·甲摆拳", "低机位·乙倒墙根", "大全景·甲走远"]
    xs = (0, 640, 1280, 1920)
    ys = (0, 352, 704, 1056)
    sheet = Image.new("RGB", (640 * 3 + 32, 352 * 3 + 96), (30, 30, 30))
    draw = ImageDraw.Draw(sheet)
    font = None
    for cand in ['/System/Library/Fonts/Supplemental/Songti.ttc', '/System/Library/Fonts/PingFang.ttc']:
        try:
            font = ImageFont.truetype(cand, 15); break
        except Exception:
            continue
    arr = np.asarray(im, dtype=np.int16)
    for r in range(3):
        for c in range(3):
            i = r * 3 + c
            box = (xs[c] + 4, ys[r] + 4, xs[c + 1] - 4, ys[r + 1] - 4)
            crop = im.crop(box)
            crop.save(out / f"{tag}_P0{i + 1}.png")
            sub = arr[ys[r] + 8:ys[r + 1] - 8, xs[c] + 8:xs[c + 1] - 8]
            ch = sub.max(axis=2) - sub.min(axis=2)
            print(f"P0{i + 1} 彩度均值 {ch.mean():.2f} | >12 占比 {(ch > 12).mean():.3%} | 应为:{names[i]}")
            x = 8 + c * (640 + 8)
            y = 28 + r * (352 + 36)
            sheet.paste(crop, (x, y))
            draw.text((x, y - 16), f"P0{i + 1} 应为:{names[i]}", fill=(255, 255, 255), font=font)
    sheet.save(path.parent / f"contact-{tag}.png")
    print(f"按模板边界切格 640×352(宽高比 {640 / 352:.3f};16:9={16 / 9:.3f})×9 → panels-ref/")


if __name__ == "__main__":
    main()
