"""QI21 upscale policy shared by the sidecar and ComfyUI prompt hook.

No torch/ComfyUI imports here: request validation uses the same decision as
the lazy output node. Existing non-upscale outputs are never rewritten.
"""
from __future__ import annotations

from copy import deepcopy

UPSCALE_MODES = ("自动", "开启", "关闭")
GATE_CLASS = "MyQi21UpscaleGate"
_UPSCALERS = {"GemTiledUpscale", "SeedVR2VideoUpscaler"}


def resolve_upscale(mode=None, asset_kind="", type_name="") -> bool:
    mode = "自动" if mode is None else mode
    if mode not in UPSCALE_MODES:
        raise ValueError(f"未知超分模式 {mode!r}，请选择自动／开启／关闭")
    if mode == "开启":
        return True
    if mode == "关闭":
        return False
    return asset_kind not in ("tool", "prop") and type_name != "道具"


def guard_upscale_graph(graph: dict, *, mode=None, asset_kind=None) -> dict:
    """Convert QI21 upscale savers to lazy gates, including legacy graphs.

    Explicit arguments override saved controls; absent arguments preserve them.
    Match actual ancestry, not fragile node IDs or filename prefixes.
    """
    if mode is not None:
        resolve_upscale(mode)
    bases = {key for key, node in graph.items()
             if isinstance(node, dict) and node.get("class_type") == "MyQi21DaojieBase"}
    if not bases:
        return graph

    def ancestors(key):
        reached, pending = set(), [key]
        while pending:
            current = pending.pop()
            if current in reached or current not in graph:
                continue
            reached.add(current)
            node = graph[current]
            if not isinstance(node, dict):
                continue
            for value in node.get("inputs", {}).values():
                if isinstance(value, list) and len(value) == 2 and isinstance(value[0], str):
                    pending.append(value[0])
        return reached

    result = graph
    for key, node in graph.items():
        if not isinstance(node, dict) or node.get("class_type") not in ("SaveImage", GATE_CLASS):
            continue
        upstream = ancestors(key)
        if node["class_type"] != GATE_CLASS and not any(
            graph[n].get("class_type") in _UPSCALERS for n in upstream
            if isinstance(graph[n], dict)
        ):
            continue
        sources = bases & upstream
        if not sources and len(bases) == 1:
            sources = bases
        if len(sources) != 1:
            raise ValueError(f"超分出口 {key} 无法唯一关联道劫型名，拒绝提交")
        if result is graph:
            result = deepcopy(graph)
        target = result[key]
        target["class_type"] = GATE_CLASS
        inputs = target.setdefault("inputs", {})
        inputs["mode"] = mode if mode is not None else inputs.get("mode", "自动")
        inputs["asset_kind"] = asset_kind if asset_kind is not None else inputs.get("asset_kind", "")
        inputs["型名"] = [next(iter(sources)), 5]
        # Literal controls fail before submission; linked controls are validated
        # by ComfyUI and resolved by the node with the actual runtime type name.
        if isinstance(inputs["mode"], str):
            resolve_upscale(inputs["mode"])
    return result


def guard_prompt(payload):
    graph = payload.get("prompt") if isinstance(payload, dict) else None
    if not isinstance(graph, dict):
        return payload
    try:
        guarded = guard_upscale_graph(graph)
    except ValueError as exc:
        # ComfyUI catches handler exceptions and would continue with the unsafe
        # graph. Return no outputs instead so its normal validator rejects it.
        print(f"[QI21超分] 拒绝提交: {exc}", flush=True)
        return {**payload, "prompt": {}}
    return {**payload, "prompt": guarded} if guarded is not graph else payload


def install():
    """Use ComfyUI's public pre-validation hook; never patch core files."""
    try:
        from server import PromptServer
        server = PromptServer.instance
    except (ImportError, AttributeError):
        return False  # sidecar/unit-test imports have no ComfyUI server
    if getattr(server, "_my_qi21_upscale_policy", False):
        return True
    server.add_on_prompt_handler(guard_prompt)
    server._my_qi21_upscale_policy = True
    return True
