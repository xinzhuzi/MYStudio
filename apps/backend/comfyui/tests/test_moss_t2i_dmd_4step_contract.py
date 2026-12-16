# -*- coding: utf-8 -*-
"""MOSS DMD 4 步草稿线工作流契约测试(1216 LoRA 换件役立)。

背景:本件 1026 自母本件派生时只把 widgets_values 改成 4 步 DMD 配方,
widgets_values_named 仍是母本的 25 步/观澜值;引擎前端(1.59.6)装载时
具名槽优先,画布实际跑的是母本配方(1216 读前端包源码定谳)。
本测试钉两槽同值:4 步蒸馏 v3 LoRA / euler+4 步+CFG1.0 / SLG end 0。
"""
from __future__ import annotations

import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
WF = REPO / "apps/backend/comfyui/workflows/1_图片/MossImage/moss-t2i-dmd-4step.json"
LORA = "moss_sft_4step_chk60000_rank_64_lora_comfyui.safetensors"


def _nodes():
    d = json.loads(WF.read_text(encoding="utf-8"))
    return {n["id"]: n for n in d["nodes"]}


class TestDmd4StepWorkflow:
    def test_lora_in_both_slots(self):
        n = _nodes()[10]
        assert n["type"] == "LoraLoaderModelOnly"
        assert n["widgets_values"] == [LORA, 1.0]
        assert n["widgets_values_named"] == {"lora_name": LORA, "strength_model": 1.0}

    def test_sampler_recipe_in_both_slots(self):
        n = _nodes()[7]
        assert n["type"] == "KSampler"
        assert n["widgets_values"] == [10250001, "fixed", 4, 1.0, "euler", "simple", 1.0]
        assert n["widgets_values_named"] == {
            "seed": 10250001, "control_after_generate": "fixed", "steps": 4, "cfg": 1.0,
            "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0}

    def test_slg_passthrough_in_both_slots(self):
        n = _nodes()[20]
        assert n["type"] == "SkipLayerGuidanceDiTSimple"
        assert n["widgets_values"] == ["22", "22", 0.0, 0.0]
        assert n["widgets_values_named"] == {
            "double_layers": "22", "single_layers": "22", "start_percent": 0.0, "end_percent": 0.0}

    def test_note_slots_carry_current_recipe(self):
        n = _nodes()[110]
        listed, named = n["widgets_values"][0], n["widgets_values_named"]["text"]
        assert listed == named
        assert "依赖:loras/" + LORA in listed
        assert "观澜 LoRA,strength 1.0" not in named  # 具名槽不得再是母本说明

    def test_loaders(self):
        by = _nodes()
        assert by[1]["type"] == "UNETLoader" and by[1]["widgets_values"][0] == "moss_image_sft_bf16.safetensors"
        assert by[2]["type"] == "CLIPLoader" and by[2]["widgets_values"][0] == "qwen3.5_9b_bf16.safetensors"
        assert by[3]["type"] == "VAELoader" and by[3]["widgets_values"][0] == "flux2-vae.safetensors"
