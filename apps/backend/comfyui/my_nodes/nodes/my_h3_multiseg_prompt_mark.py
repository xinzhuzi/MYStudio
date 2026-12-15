# Copyright (c) 2026 MYStudio
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
"""分段线提示词扩写·标记(MyH3MultisegPromptMark,12-15-multiseg-pe-in-graph)。

输入 = 画布上 3030/100 的标签行长提示词全文:「段1:{秒}秒\\n[Shot 1] …」各段以空行
相连,末行 overall_soundscape。输出:
  raw_prompt    → 扩写器(6102)的 prompt:整镜原文,第 2 段起换成
                  「[Shot N] At MM:SS.mmm, the same continuous shot goes on without any cut: 段体」
  plan          → JSON 分段计划,供 rebuild(6104)
  total_seconds → 各段秒文本之和(6103 的 {c})
  total_frames  → round(total_seconds×24)
  note          → 解析失败的原因(正常为空)
  aspect_w/h    → 固定 16/9(分段线 960×544 档的宽高比,6103 的 {a}/{b})

解析失败不抛错:raw_prompt 原样返回、plan 置空、rebuild 因计划缺失回退原文。
纯文本节点,无模型调用。实现见 _h3_multiseg_pe_core。
"""
from __future__ import annotations

from typing import Any

try:  # 包内装载(my_nodes/__init__)
    from ._h3_multiseg_pe_core import (
        build_raw_prompt,
        parse_multiseg_prompt,
        plan_json,
    )
except ImportError:  # 单测按文件直载(无包上下文;tests 把 nodes/ 加进 sys.path)
    from _h3_multiseg_pe_core import (  # type: ignore[no-redef]
        build_raw_prompt,
        parse_multiseg_prompt,
        plan_json,
    )


class MyH3MultisegPromptMark:
    DESCRIPTION = "分段提示词 → 扩写器整镜原文 + 分段计划(失败原样返回并留痕)"
    CATEGORY = "漫影"
    RETURN_TYPES = ("STRING", "STRING", "FLOAT", "INT", "STRING", "INT", "INT")
    RETURN_NAMES = ("raw_prompt", "plan", "total_seconds", "total_frames", "note",
                    "aspect_w", "aspect_h")
    FUNCTION = "mark"

    @classmethod
    def INPUT_TYPES(cls) -> dict[str, Any]:
        return {
            "required": {
                "text": ("STRING", {
                    "multiline": True,
                    "default": "",
                    "tooltip": "分段线的标签行长提示词全文(段N:{秒}秒 + [Shot 1] …,末行 overall_soundscape)",
                }),
            },
        }

    def mark(self, text: str) -> tuple[str, str, float, int, str, int, int]:
        parsed = parse_multiseg_prompt(text)
        if "error" in parsed:
            return (text or "", "", 0.0, 0, parsed["error"], 16, 9)
        segments = parsed["segments"]
        soundscape = parsed["soundscape"]
        total_seconds = sum(float(segment["secondsText"]) for segment in segments)
        total_frames = int((total_seconds * 24) + 0.5)
        return (
            build_raw_prompt(segments, soundscape),
            plan_json(segments, soundscape),
            total_seconds,
            total_frames,
            "",
            16,
            9,
        )
