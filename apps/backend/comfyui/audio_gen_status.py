"""音乐/音效就绪状态(1216 音乐/音效生成改走引擎)。

GET /comfy/audio-gen/status:当前引擎上有没有自研节点 MyMusicGen、节点自己报的
MusicGen 模型状态。主进程据此决定音乐/音效生成走引擎还是回退本机进程,设置区
据此显示「在哪个引擎上生成、模型是否就绪」。

四态可区分(reason):
  ready                   节点在、模型就绪
  model-missing           节点在、引擎上没有完整的模型(只提示,绝不触发下载)
  node-missing            引擎应答但没有这个节点(自研节点包没同步 / 引擎没重启)
  engine-unreachable      引擎不可达
节点在而状态路由取不到(旧版节点包)另记 node-status-unavailable,模型按未就绪算。

探测只读:两次 GET(object_info 单类 + 节点状态路由),不动引擎、不入队。
引擎地址沿用执行口的同一套解析(bridge_url:设置页引擎地址最高 → 环境变量 →
本机账本端口 → 回落),所以「状态里说的引擎」与「执行口投单的引擎」是同一台。
"""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

NODE_CLASS = "MyMusicGen"
STATUS_ROUTE = "/my-nodes/musicgen/status"

REASON_READY = "ready"
REASON_MODEL_MISSING = "model-missing"
REASON_NODE_MISSING = "node-missing"
REASON_ENGINE_UNREACHABLE = "engine-unreachable"
REASON_NODE_STATUS_UNAVAILABLE = "node-status-unavailable"

HttpJson = Callable[..., dict[str, Any]]


def engine_label(engine_url: str, remote: bool) -> str:
    """给人看的引擎名:远端=主机名[:端口],本机=「本机引擎」。"""
    if not remote:
        return "本机引擎"
    try:
        from urllib import parse

        parts = parse.urlparse(engine_url)
        return parts.netloc or engine_url
    except ValueError:
        return engine_url


def build_status(
    engine_url: str,
    remote: bool,
    *,
    node_present: bool,
    node_status: dict[str, Any] | None,
    reason: str | None = None,
) -> dict[str, Any]:
    """纯函数:把探测结果拼成应答(四态 + 节点状态取不到的边角态)。"""
    label = engine_label(engine_url, remote)
    model_ready = bool(isinstance(node_status, dict) and node_status.get("modelReady") is True)
    if reason is None:
        if node_present and model_ready:
            reason = REASON_READY
        elif node_present and node_status is None:
            reason = REASON_NODE_STATUS_UNAVAILABLE
        elif node_present:
            reason = REASON_MODEL_MISSING
        else:
            reason = REASON_NODE_MISSING
    messages = {
        REASON_READY: f"音乐/音效在引擎 {label} 上生成",
        REASON_MODEL_MISSING: (
            f"引擎 {label} 上没有音乐/音效模型(MusicGen)。模型只放在 Windows 引擎所在的机器上;"
            "当前不是那台引擎时,请到 设置 → 本地配置 切换引擎地址"
        ),
        REASON_NODE_MISSING: f"引擎 {label} 还没有音乐/音效生成节点(自研节点包未同步或引擎未重启),已回退到本机生成",
        REASON_NODE_STATUS_UNAVAILABLE: f"引擎 {label} 的音乐/音效生成节点版本过旧,读不到模型状态,已回退到本机生成",
        REASON_ENGINE_UNREACHABLE: f"ComfyUI 引擎不可达({label}),已回退到本机生成",
    }
    return {
        # 节点在=生成可以投给这台引擎(模型缺时节点会报「模型未就绪」,主进程照样能映射)
        "available": node_present,
        "engineUrl": engine_url,
        "remote": remote,
        "engineLabel": label,
        "modelReady": model_ready,
        "modelDir": node_status.get("modelDir") if isinstance(node_status, dict) else None,
        "device": node_status.get("device") if isinstance(node_status, dict) else None,
        "reason": reason,
        "message": messages[reason],
    }


def probe_engine_audio_gen(base: str | None = None, http_json: HttpJson | None = None) -> dict[str, Any]:
    """探测当前引擎(或指定 base):有没有节点、模型是否就绪。永不抛。"""
    from comfyui import execute as comfy_execute

    fetch = http_json or comfy_execute._http_json
    engine_base = (base if base is not None else comfy_execute._engine_url()).rstrip("/")
    remote = not comfy_execute._is_local_base(engine_base)
    try:
        info = fetch("GET", f"{engine_base}/object_info/{NODE_CLASS}", timeout=10)
    except Exception as exc:  # noqa: BLE001 — 探测口永不抛,不可达如实上报
        status = build_status(engine_base, remote, node_present=False, node_status=None, reason=REASON_ENGINE_UNREACHABLE)
        status["detail"] = str(exc)[:300]
        return status
    node_present = isinstance(info, dict) and isinstance(info.get(NODE_CLASS), dict)
    node_status: dict[str, Any] | None = None
    if node_present:
        try:
            reply = fetch("GET", f"{engine_base}{STATUS_ROUTE}", timeout=15)
        except Exception:  # noqa: BLE001 — 状态路由取不到按未就绪算
            reply = None
        node_status = reply if isinstance(reply, dict) and "error" not in reply else None
    return build_status(engine_base, remote, node_present=node_present, node_status=node_status)
