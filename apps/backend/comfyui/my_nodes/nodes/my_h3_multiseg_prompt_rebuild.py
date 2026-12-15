# Copyright (c) 2026 MYStudio
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
"""分段线提示词扩写·重建(MyH3MultisegPromptRebuild,12-15-multiseg-pe-in-graph)。

输入:draft = 扩写器 6102 生成文本出口;plan = 6100 的分段计划 JSON;original = 3030
标签行全文。输出:
  text   → 重拼回的标签行全文(段序/秒文本/声景按计划,段正文按扩写稿切片)
  status → True = 用的是原文本(空稿/对不上),False = 重建稿
  note   → 回退原因(正常为空)

校验口径逐条移植 App 的 TS splitMultisegExpandedDraft:标记数、段序/时间、空段、
台词块逐字、正文不得混进标签行。任何失败都回退原文,永不抛错(节点不中断整图)。
"""
from __future__ import annotations

from typing import Any

try:  # 包内装载(my_nodes/__init__)
    from ._h3_multiseg_pe_core import rebuild_text
except ImportError:  # 单测按文件直载(无包上下文;tests 把 nodes/ 加进 sys.path)
    from _h3_multiseg_pe_core import rebuild_text  # type: ignore[no-redef]


class MyH3MultisegPromptRebuild:
    DESCRIPTION = "扩写稿按多镜头标记切回各段并重拼标签行;对不上回退原文并留痕"
    CATEGORY = "漫影"
    RETURN_TYPES = ("STRING", "BOOLEAN", "STRING")
    RETURN_NAMES = ("text", "status", "note")
    FUNCTION = "rebuild"

    @classmethod
    def INPUT_TYPES(cls) -> dict[str, Any]:
        return {
            "required": {
                "draft": ("STRING", {
                    "multiline": True,
                    "default": "",
                    "tooltip": "扩写器生成文本出口(6102 出口 0)",
                }),
                "plan": ("STRING", {
                    "multiline": True,
                    "default": "",
                    "tooltip": "分段计划 JSON(6100 的 plan 出口)",
                }),
                "original": ("STRING", {
                    "multiline": True,
                    "default": "",
                    "tooltip": "原始标签行长提示词(3030),回退时原样输出",
                }),
            },
        }

    def rebuild(self, draft: str, plan: str, original: str) -> tuple[str, bool, str]:
        return rebuild_text(draft, plan, original)
