"""
清理缓存-Heihe
==============
一个支持任意连线接入并输出的透传节点，同时提供两个开关：
  - 清除缓存 : 对应 ComfyUI-Manager 的「释放模型和节点缓存」
  - 清除模型 : 对应 ComfyUI-Manager 的「释放模型」

功能与 ComfyUI-Manager 顶部那两个按钮完全相同，底层都调用 ComfyUI 原生的
`POST /free` 所触发的同一套机制（向 prompt_queue 写入标志位）：
  - 释放模型            -> {"unload_models": true}
  - 释放模型和节点缓存  -> {"unload_models": true, "free_memory": true}

无额外依赖，仅用 ComfyUI 自带模块。
"""

from server import PromptServer

NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}


class ClearCacheHeihe:
    """任意内容透传 + 按开关清理模型 / 执行缓存。"""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "任意内容": ("*",),
                "清除缓存": ("BOOLEAN", {"default": True}),
                "清除模型": ("BOOLEAN", {"default": True}),
            }
        }

    # "*" 即 any 类型，可接任意输出、也可输出给任意输入
    RETURN_TYPES = ("*",)
    # 把透传值原样输出，保证下游连线不断
    FUNCTION = "clear_cache"
    CATEGORY = "Heihe"
    OUTPUT_NODE = False

    def clear_cache(self, 任意内容, 清除缓存, 清除模型):
        # 与 ComfyUI-Manager 按钮调用 `POST /free` 后服务端执行的代码完全一致：
        #   server.py:  self.prompt_queue.set_flag("unload_models", ...)
        #              self.prompt_queue.set_flag("free_memory", ...)
        #   main.py  :  flags.get("unload_models") -> unload_all_models()
        #              flags.get("free_memory")    -> e.reset()  (执行/节点缓存)
        try:
            prompt_queue = PromptServer.instance.prompt_queue
            if 清除模型:
                prompt_queue.set_flag("unload_models", True)
            if 清除缓存:
                prompt_queue.set_flag("free_memory", True)
        except Exception:
            # 无队列时静默跳过，避免影响透传
            pass

        return (任意内容,)


NODE_CLASS_MAPPINGS["清理缓存-Heihe"] = ClearCacheHeihe
NODE_DISPLAY_NAME_MAPPINGS["清理缓存-Heihe"] = "清理缓存-Heihe"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
