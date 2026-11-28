# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""流程环节节点(旧分镜画布工作流链迁移,09-11):

旧 React Flow 分镜画布的环节链(主线六环节:剧本→导演规划→分镜表→
分镜面板→单镜视频生产→视频工作台;衍生资产是剧本的分支,上游=剧本、
无下游,1128 起,拓扑真源=模板连线)迁入 ComfyUI 的展示锚点。不参与
执行:环节名/实时摘要/状态随 widget 展示;upstream→output 的
MY_FLOW 链只作连线语义(Queue 空跑无害,同 MyShot 先例)。
环节动作(生成/生图/渲染)不在节点上触发——归「漫影」侧栏与悬浮球
阶段直达(design.md D4)。
"""

from __future__ import annotations


class MyStage:
    CATEGORY = "漫影"

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "stage_key": ("STRING", {"default": ""}),
                "title": ("STRING", {"default": ""}),
                "summary": ("STRING", {"multiline": True, "default": ""}),
            },
            "optional": {
                "status": ("STRING", {"default": ""}),
                "upstream": ("MY_FLOW",),
            },
        }

    RETURN_TYPES = ("MY_FLOW",)
    FUNCTION = "run"
    OUTPUT_NODE = True

    def run(self, stage_key, title, summary, status="", upstream=None):
        return {
            "ui": {"my_stage": {"stageKey": stage_key, "title": title, "status": status}},
            "result": ("flow",),
        }
