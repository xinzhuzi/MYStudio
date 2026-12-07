#!/usr/bin/env python3
"""白膜九宫格实弹 · 收图量化(1207)。

量化项(禁纯目测口头 PASS):
- 尺寸/色彩模式/透明占比(alpha 门禁:透明像素 >1% 记为异常)
- 彩度:逐像素 max(R,G,B)-min(R,G,B);白模应≈0,报 >12 的占比与均值
- 亮部占比(近白像素)与暗部占比
- 分隔线探测:逐列/逐行相邻差能量(灰度),报峰值位置(占宽/高百分比)
- 等三分切九格 + 带编号对照板(整图只核版式,细节看切格)
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw

try:
    import numpy as np
except Exception:  # pragma: no cover
    np = None


def peaks(energy, top: int = 10, radius: int = 6) -> list[tuple[int, float]]:
    idx = sorted(range(len(energy)), key=lambda i: energy[i], reverse=True)
    picked: list[int] = []
    for i in idx:
        if energy[i] <= 0:
            break
        if all(abs(i - p) > radius for p in picked):
            picked.append(i)
        if len(picked) >= top:
            break
    return sorted((i, float(energy[i])) for i in picked)


def main() -> None:
    path = Path(sys.argv[1])
    tag = path.stem
    out = path.parent / "panels"
    out.mkdir(exist_ok=True)
    im = Image.open(path)
    print(f"文件 {path.name} | 模式 {im.mode} | 尺寸 {im.size[0]}x{im.size[1]}")
    alpha_ratio = 0.0
    if im.mode in ("RGBA", "LA"):
        a = np.asarray(im.getchannel("A"), dtype=np.uint8)
        alpha_ratio = float((a < 250).mean())
    print(f"透明占比 {alpha_ratio:.4%}")
    rgb = np.asarray(im.convert("RGB"), dtype=np.int16)
    chroma = rgb.max(axis=2) - rgb.min(axis=2)
    gray = (rgb.astype(np.float64).mean(axis=2))
    print(f"彩度 均值 {chroma.mean():.2f} | >12 占比 {(chroma > 12).mean():.4%} | >24 占比 {(chroma > 24).mean():.4%}")
    print(f"灰度 均值 {gray.mean():.1f} | 近白(>=245) {(gray >= 245).mean():.2%} | 暗部(<=40) {(gray <= 40).mean():.2%}")
    small = np.asarray(im.convert("RGB").resize((256, 256))).reshape(-1, 3)
    print(f"唯一颜色数(缩到 256 宽采样) {len(np.unique(small, axis=0))}")

    col_e = np.abs(np.diff(gray, axis=1)).mean(axis=0)
    row_e = np.abs(np.diff(gray, axis=0)).mean(axis=1)
    cp = peaks(list(col_e))
    rp = peaks(list(row_e))
    print("竖分隔候选(位置px 占宽% 能量):", [(x, round(x / im.width * 100, 1), round(e, 1)) for x, e in cp])
    print("横分隔候选(位置px 占高% 能量):", [(y, round(y / im.height * 100, 1), round(e, 1)) for y, e in rp])

    w, h = im.size
    cw, ch = w // 3, h // 3
    names = ["大全景", "中景", "近景", "手特写", "中景", "脚特写", "中景", "低机位", "大全景"]
    sheet = Image.new("RGB", (cw * 3 + 32, ch * 3 + 96), (30, 30, 30))
    draw = ImageDraw.Draw(sheet)
    for r in range(3):
        for c in range(3):
            i = r * 3 + c
            crop = im.convert("RGB").crop((c * cw, r * ch, (c + 1) * cw, (r + 1) * ch))
            crop.save(out / f"{tag}_P0{i + 1}.png")
            x = 8 + c * (cw + 8)
            y = 28 + r * (ch + 36)
            sheet.paste(crop, (x, y))
            draw.text((x, y - 14), f"P0{i + 1} 应为:{names[i]}", fill=(255, 255, 255))
    sheet.save(path.parent / f"contact-{tag}.png")
    print(f"切格 {cw}x{ch} ×9 → panels/{tag}_P01..P09.png;对照板 contact-{tag}.png")


if __name__ == "__main__":
    main()
