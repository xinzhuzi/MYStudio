"""Lazy upscale output: disabled means no upscale dependency is requested."""
from __future__ import annotations

from ..qi21_upscale_policy import UPSCALE_MODES, resolve_upscale


class MyQi21UpscaleGate:
    CATEGORY = "漫影"
    RETURN_TYPES = ()
    FUNCTION = "save"
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE", {"lazy": True}),
                "mode": (list(UPSCALE_MODES), {"default": "自动"}),
                "filename_prefix": ("STRING", {"default": "道劫-超分"}),
            },
            "optional": {
                "型名": ("STRING", {"forceInput": True}),
                "asset_kind": ("STRING", {"default": ""}),
            },
            "hidden": {"prompt": "PROMPT", "extra_pnginfo": "EXTRA_PNGINFO"},
        }

    def check_lazy_status(self, mode="自动", 型名="", asset_kind="", images=None, **kwargs):
        return ["images"] if resolve_upscale(mode, asset_kind, 型名) and images is None else []

    def save(self, mode="自动", 型名="", asset_kind="", images=None,
             filename_prefix="道劫-超分", prompt=None, extra_pnginfo=None):
        if not resolve_upscale(mode, asset_kind, 型名):
            return {"ui": {"images": []}}
        if images is None:
            raise ValueError("超分已开启但没有连接超分图像")
        from nodes import SaveImage
        return SaveImage().save_images(images, filename_prefix, prompt, extra_pnginfo)
