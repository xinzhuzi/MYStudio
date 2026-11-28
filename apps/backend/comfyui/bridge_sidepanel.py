# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""业务侧栏数据面(09-09 swap 阶段2 批3):渲染层推、引擎前端拉。

渲染层周期 POST 分镜快照({shots:[{id,label}]});my sidebar 扩展
(webview 内)GET 同一地址(CORS 回显+令牌头)——分镜列表由此注入
ComfyUI 原生画布侧栏,点选即回填 MyGenerated.shot_target。
09-12 功能差异补齐 B2:载荷再带队列实时快照(queue:[{index,status,progress}])
——宿主 tick 从 window.remotionQueue 投影,画布 stage-node 轮询活更徽章。
"""

from __future__ import annotations

import threading
import time

from .bridge_actions import ALLOWED_KINDS as ACTION_KINDS

_LOCK = threading.Lock()
_STATE: dict = {"updatedAt": 0, "shots": [], "currentEpisodeId": "", "queue": [], "lastActions": []}

STALE_S = 900.0  # 渲染层停推 15 分钟后侧栏仍可显示旧快照(标注时间)
QUEUE_STATUS = ("pending", "blocked", "ready", "running", "succeeded", "failed", "canceled")

# 1128 二期 R4-反馈(design §9.2.4 第 1 条):动作结果环——宿主随 5s 推送附带
# 「最近动作结果」,画布 2s 轮询同端点读取归因到发起节点。环容 20 条 FIFO。
LAST_ACTIONS_CAP = 20
LAST_ACTION_MESSAGE_CAP = 200


def _clean_queue(raw) -> list:
    if not isinstance(raw, list):
        return []
    clean: list = []
    for item in raw[:500]:
        if not isinstance(item, dict):
            continue
        status = str(item.get("status") or "")
        if status not in QUEUE_STATUS:
            continue
        try:
            progress = min(1.0, max(0.0, float(item.get("progress") or 0.0)))
        except (TypeError, ValueError):
            progress = 0.0
        entry = {"index": int(item.get("index") or 0), "status": status, "progress": round(progress, 4)}
        if entry not in clean:
            clean.append(entry)
    return clean


def _clean_last_actions(raw) -> list:
    """动作结果环清洗:kind 白名单同 bridge_actions.ALLOWED_KINDS;message 截
    200 字;环容 20 条 FIFO(超容截最旧)。缺省字段按零值补齐(ok=False/at=0)。"""
    if not isinstance(raw, list):
        return []
    clean: list = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        kind = str(item.get("kind") or "")
        if kind not in ACTION_KINDS:
            continue
        try:
            at = int(item.get("at") or 0)
        except (TypeError, ValueError):
            at = 0
        clean.append({
            "kind": kind,
            "ok": bool(item.get("ok")),
            "message": str(item.get("message") or "")[:LAST_ACTION_MESSAGE_CAP],
            "at": at,
            "originProjectId": str(item.get("originProjectId") or "")[:64],
            "originEpisodeId": str(item.get("originEpisodeId") or "")[:64],
        })
    return clean[-LAST_ACTIONS_CAP:]


def update(shots: list, payload: dict | None = None) -> dict:
    if not isinstance(shots, list):
        raise ValueError("shots 必须是数组")
    clean = []
    for item in shots:
        if isinstance(item, dict) and isinstance(item.get("id"), str) and item["id"]:
            clean.append({
                "id": item["id"],
                "label": str(item.get("label") or item["id"])[:64],
                "episodeId": str(item.get("episodeId") or "")[:64],
                # 09-11 续:视频/画面就绪标记(分镜页签的视频分类展示)
                "videoReady": bool(item.get("videoReady")),
                "imageReady": bool(item.get("imageReady")),
                # 1125 人审硬门:宿主门禁现算的图片人审结论位(引擎队列钩子对
                # MyShot/导演台发车按此对账;缺字段/False 一律按未审处理)
                "humanApproved": bool(item.get("humanApproved")),
            })
    if len(clean) > 500:
        raise ValueError("shots 超过 500 条上限")
    queue = _clean_queue((payload or {}).get("queue"))
    last_actions = _clean_last_actions((payload or {}).get("lastActions"))
    origin = (payload or {}).get("originProjectId")
    origin = origin if isinstance(origin, str) and origin.strip() else ""
    now = int(time.time() * 1000)
    with _LOCK:
        # 锁内直接组装返回值:snapshot() 也取 _LOCK,非重入 Lock 嵌套=自死锁
        _STATE["shots"] = clean
        _STATE["updatedAt"] = now
        _STATE["currentEpisodeId"] = str((payload or {}).get("currentEpisodeId") or "")[:64]
        _STATE["queue"] = queue
        _STATE["originProjectId"] = origin
        _STATE["lastActions"] = last_actions
        return {
            "updatedAt": now,
            "staleAfterMs": int(STALE_S * 1000),
            "shots": list(clean),
            "currentEpisodeId": _STATE["currentEpisodeId"],
            "queue": list(queue),
            **({"originProjectId": origin} if origin else {}),
            **({"lastActions": list(last_actions)} if last_actions else {}),
        }


def snapshot() -> dict:
    with _LOCK:
        return {
            "updatedAt": _STATE["updatedAt"],
            "staleAfterMs": int(STALE_S * 1000),
            "shots": list(_STATE["shots"]),
            "currentEpisodeId": _STATE.get("currentEpisodeId", ""),
            "queue": list(_STATE.get("queue", [])),
            **({"originProjectId": _STATE["originProjectId"]} if _STATE.get("originProjectId") else {}),
            **({"lastActions": list(_STATE.get("lastActions", []))} if _STATE.get("lastActions") else {}),
        }


def reset_for_tests() -> None:
    with _LOCK:
        _STATE["shots"] = []
        _STATE["updatedAt"] = 0
        _STATE["currentEpisodeId"] = ""
        _STATE["queue"] = []
        _STATE["originProjectId"] = ""
        _STATE["lastActions"] = []
