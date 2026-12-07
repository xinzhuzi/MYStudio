#!/usr/bin/env python3
"""白膜九宫格实弹 · 道劫资产偏差证据条(1208 重出,更正 R4 第 3 格判读)。

从 out/ 的原片 PNG 按模板边界切格(640×352),不改动画面内容;每格上方一行说明。
用法:python3 w_dev_dj.py <目标目录>
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
XS = (0, 640, 1280, 1920)
YS = (0, 352, 704, 1056)
ITEMS = [
    ("R3-daojie-s20261207", 2, 0, "① R3 第 3 格:后仰的人袍肩有撕口=甲,画反了(应为乙后仰)"),
    ("R4-daojie-s20261208", 2, 0, "② R4 第 3 格:后仰的人穿整齐道袍、无背带=乙,画对了(甲的推胸手势没画出来)"),
    ("R3-daojie-s20261207", 1, 2, "③ R3 第 8 格:靠墙的乙两只手腕都戴着甲的腕环(小件互串,1208 复看补记)"),
    ("R3-daojie-s20261207", 2, 1, "④ R3 第 6 格:甲的草鞋在"),
    ("R4-daojie-s20261208", 2, 1, "⑤ R4 第 6 格:甲的草鞋漂成了靴子"),
    ("R4-daojie-s20261208", 2, 2, "⑥ R4 第 9 格:招牌字被带进成图,远景有极淡青绿残留"),
]


def main() -> None:
    dest = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT
    font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Songti.ttc", 20)
    w, h, pad, head = 944, 512, 12, 34
    sheet = Image.new("RGB", (pad + (w + pad) * 2, pad + (head + h + pad) * 3), (30, 30, 30))
    draw = ImageDraw.Draw(sheet)
    for i, (tag, c, r, label) in enumerate(ITEMS):
        im = Image.open(OUT / f"{tag}.png").convert("RGB")
        crop = im.crop((XS[c] + 4, YS[r] + 4, XS[c + 1] - 4, YS[r + 1] - 4)).resize((w, h), Image.LANCZOS)
        x = pad + (i % 2) * (w + pad)
        y = pad + (i // 2) * (head + h + pad)
        sheet.paste(crop, (x, y + head))
        draw.text((x, y + 4), label, fill=(255, 255, 255), font=font)
    dest.mkdir(parents=True, exist_ok=True)
    dst = dest / "deviations-daojie.jpg"
    sheet.save(dst, quality=90)
    print(f"写出 {dst} {dst.stat().st_size}B")


if __name__ == "__main__":
    main()
