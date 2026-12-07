#!/usr/bin/env python3
"""白膜九宫格实弹 · 第 3 格认人对照条(1208)。

把 R3/R4(原写法,两种子)与 R5a(单人镜)/R5b(区分物+左右动作句)的第 3 格并排放大,
供人眼核「受力后仰的是谁」。格子按模板边界切(640×352),不改画面内容。
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
DEST = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT
ITEMS = [
    ("R3-daojie-s20261207", "R3 原写法 seed20261207:后仰的人=甲(袍肩撕口),画反"),
    ("R4-daojie-s20261208", "R4 原写法 seed20261208:后仰的人=乙(整齐道袍),画对"),
    ("R5a-daojie-single-s20261207", "R5a 单人镜 seed20261207:只有乙一人,对"),
    ("R5b-daojie-marks-s20261207", "R5b 区分物+左右动作句 seed20261207:甲左推、乙右仰,对"),
]
BOX = (1280 + 4, 0 + 4, 1920 - 4, 352 - 4)  # 第 3 格 = 第 1 行第 3 列


def main() -> None:
    font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Songti.ttc", 22)
    w, h = 944, 512  # 936x344 格放大 1.0 倍不够看,统一缩到这个尺寸
    pad, head = 12, 36
    sheet = Image.new("RGB", (pad + (w + pad) * 2, pad + (head + h + pad) * 2), (30, 30, 30))
    draw = ImageDraw.Draw(sheet)
    for i, (tag, label) in enumerate(ITEMS):
        im = Image.open(OUT / f"{tag}.png").convert("RGB")
        crop = im.crop(BOX).resize((w, h), Image.LANCZOS)
        x = pad + (i % 2) * (w + pad)
        y = pad + (i // 2) * (head + h + pad)
        sheet.paste(crop, (x, y + head))
        draw.text((x, y + 4), label, fill=(255, 255, 255), font=font)
        sub = np.asarray(im.crop((1280 + 8, 8, 1920 - 8, 352 - 8)), dtype=np.int16)
        ch = sub.max(axis=2) - sub.min(axis=2)
        print(f"{tag}: 第 3 格 彩度均值 {ch.mean():.2f} | 最大彩度 {int(ch.max())} | >12 占比 {(ch > 12).mean():.3%}")
    DEST.mkdir(parents=True, exist_ok=True)
    dst = DEST / "p03-identity-R3-R4-R5a-R5b.jpg"
    sheet.save(dst, quality=90)
    print(f"写出 {dst} {dst.stat().st_size}B")


if __name__ == "__main__":
    main()
