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

import json
import math
import threading
import time

from .bridge_actions import ABC_TEXT_MAX_CHARS
from .bridge_actions import ALLOWED_KINDS as ACTION_KINDS

_LOCK = threading.Lock()
_STATE: dict = {"updatedAt": 0, "shots": [], "currentEpisodeId": "", "currentEpisodeTitle": "", "queue": [], "lastActions": [], "audio": None}

STALE_S = 900.0  # 渲染层停推 15 分钟后侧栏仍可显示旧快照(标注时间)
QUEUE_STATUS = ("pending", "blocked", "ready", "running", "succeeded", "failed", "canceled")

# 1128 二期 R4-反馈(design §9.2.4 第 1 条):动作结果环——宿主随 5s 推送附带
# 「最近动作结果」,画布 2s 轮询同端点读取归因到发起节点。环容 20 条 FIFO。
LAST_ACTIONS_CAP = 20
LAST_ACTION_MESSAGE_CAP = 200
# 1202 晚整改 F-2:回执对号键上限(动作 note=暂存 saveId 32 位十六进制 / requestId;留裕量)
LAST_ACTION_NOTE_CAP = 200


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
    200 字;环容 20 条 FIFO(超容截最旧)。缺省字段按零值补齐(ok=False/at=0)。
    1202 晚整改 F-2:环项带对号键 note(=动作 note,如 T2 人审/T3 文档保存的暂存
    saveId;非空串才带、截 200)——画布侧据此把回执对回自己那一次提交;缺 note 的
    旧宿主零改(键不出现,环项形状不变)。"""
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
        entry = {
            "kind": kind,
            "ok": bool(item.get("ok")),
            "message": str(item.get("message") or "")[:LAST_ACTION_MESSAGE_CAP],
            "at": at,
            "originProjectId": str(item.get("originProjectId") or "")[:64],
            "originEpisodeId": str(item.get("originEpisodeId") or "")[:64],
        }
        note = item.get("note")
        if isinstance(note, str) and note:
            entry["note"] = note[:LAST_ACTION_NOTE_CAP]
        clean.append(entry)
    return clean[-LAST_ACTIONS_CAP:]


# 1210 第五期第二段:章节音频面板现态块(payload.audio)——宿主 5 秒 tick 的快照推送多带,画布开
# 面板读一次、开着时挂既有 2 秒轮询读。只加键:缺省不带 audio(旧宿主零改);不带 audio 的推送
# 把旧值清掉(整体替换,同 lastActions)。块全部有界,清洗只做减法(丢键、截串、截条目),不添键、
# 不改值:只留约定的键(键表见 _AUDIO_*_SPEC)、类型不对的键丢弃(不补零值)、字符串截 256、
# bindings 至多 4 条、batch.candidates 至多 8 条、cover.assets 至多 200 条(旧页 limit:200)、
# score.abcText 至多 65,536 字、整块序列化超 256 KiB 丢弃。表外的键不进快照——含绑定里的
# source、候选里的 filePath(画布不经手路径)。
AUDIO_STRING_CAP = 256
AUDIO_BINDINGS_CAP = 4
AUDIO_CANDIDATES_CAP = 8
AUDIO_COVER_ASSETS_CAP = 200
AUDIO_BLOCK_MAX_BYTES = 256 * 1024
# 分镜行 queueAction 的闭集:出不出「重试分镜」「取消分镜」由宿主算好随行下发,别的值丢弃
AUDIO_QUEUE_ACTIONS = ("retry", "cancel")


def _audio_str(value, cap: int = AUDIO_STRING_CAP):
    """→ (保留?, 值):字符串截 cap(空串合法);别的类型不保留。"""
    if not isinstance(value, str):
        return False, None
    return True, value[:cap]


def _audio_nullable_str(value, cap: int = AUDIO_STRING_CAP):
    """→ (保留?, 值):string | null。"""
    if value is None:
        return True, None
    return _audio_str(value, cap)


def _audio_bool(value):
    return type(value) is bool, value


def _audio_number(value):
    """→ (保留?, 值):number=int 或有限 float(布尔不算;NaN/Infinity 不是合法 JSON)。"""
    if type(value) is int or (type(value) is float and math.isfinite(value)):
        return True, value
    return False, None


def _audio_nullable_number(value):
    if value is None:
        return True, None
    return _audio_number(value)


def _audio_object(raw, spec: dict) -> dict:
    """按 {键: 取值函数} 清洗一个对象:入参不是对象=空;源里没有的键不添;类型不对的键丢弃。"""
    cleaned: dict = {}
    if not isinstance(raw, dict):
        return cleaned
    for key, take in spec.items():
        if key in raw:
            keep, value = take(raw[key])
            if keep:
                cleaned[key] = value
    return cleaned


def _clean_audio_list(raw, clean_item, cap: int) -> list | None:
    """→ 清洗后的条目(先丢不是对象的与清洗后空了的,再保前 cap 条);入参不是数组=None(该键不带)。"""
    if not isinstance(raw, list):
        return None
    clean = []
    for item in raw:
        if isinstance(item, dict):
            entry = clean_item(item)
            if entry:
                clean.append(entry)
    return clean[:cap]


_AUDIO_BINDING_SPEC = {
    "role": _audio_str, "bindingId": _audio_str,
    "sourceDurationUs": _audio_number, "sourceStartUs": _audio_number,
    "chapterStartUs": _audio_number, "durationUs": _audio_number,
    "volume": _audio_number, "fadeInUs": _audio_number, "fadeOutUs": _audio_number,
    "envelopeGain": _audio_number,
}
_AUDIO_DUCKING_SPEC = {
    "enabled": _audio_bool, "reductionDb": _audio_number, "attackUs": _audio_number, "releaseUs": _audio_number,
}
_AUDIO_GENERATING_SPEC = {"mode": _audio_str, "message": _audio_str}
_AUDIO_BATCH_SPEC = {"phase": _audio_str, "total": _audio_number, "done": _audio_number}
_AUDIO_CANDIDATE_SPEC = {
    "index": _audio_number, "filename": _audio_str,
    "durationSeconds": _audio_nullable_number, "seed": _audio_number,
}
_AUDIO_SCORE_SPEC = {
    "phase": _audio_str,
    "abcText": lambda value: _audio_nullable_str(value, ABC_TEXT_MAX_CHARS),
    "error": _audio_nullable_str,
}
_AUDIO_COVER_SPEC = {"phase": _audio_str, "selectedAssetId": _audio_nullable_str, "error": _audio_nullable_str}
_AUDIO_ASSET_SPEC = {"id": _audio_str, "name": _audio_str}
_AUDIO_DEFAULTS_SPEC = {"style": _audio_str, "lyrics": _audio_str}


def _clean_audio_binding(raw) -> dict:
    entry = _audio_object(raw, _AUDIO_BINDING_SPEC)
    ducking = _audio_object(raw.get("ducking"), _AUDIO_DUCKING_SPEC)
    if ducking:
        entry["ducking"] = ducking
    return entry


def _clean_audio_candidate(raw) -> dict:
    return _audio_object(raw, _AUDIO_CANDIDATE_SPEC)


def _clean_audio_asset(raw) -> dict:
    return _audio_object(raw, _AUDIO_ASSET_SPEC)


def _audio_section(raw, spec: dict) -> dict | None:
    """→ 清洗后的段对象;入参不是对象、或清洗后空了=None(该段不带)。"""
    return _audio_object(raw, spec) or None


def _clean_audio(raw) -> dict | None:
    """章节音频面板现态块清洗(规则见 AUDIO_STRING_CAP 上方那段)。回 None=无值:入参不是对象、
    清洗后一个键不剩、或整块序列化超上限——update() 据此把旧值清掉。"""
    if not isinstance(raw, dict):
        return None
    clean = _audio_object(raw, {
        "manifestReady": _audio_bool, "revision": _audio_nullable_number, "status": _audio_str,
        "error": _audio_nullable_str, "busy": _audio_bool,
    })
    bindings = _clean_audio_list(raw.get("bindings"), _clean_audio_binding, AUDIO_BINDINGS_CAP)
    if bindings is not None:
        clean["bindings"] = bindings
    if "generating" in raw:
        if raw["generating"] is None:
            clean["generating"] = None
        else:
            generating = _audio_section(raw["generating"], _AUDIO_GENERATING_SPEC)
            if generating is not None:
                clean["generating"] = generating
    batch = _audio_section(raw.get("batch"), _AUDIO_BATCH_SPEC)
    if isinstance(raw.get("batch"), dict):
        candidates = _clean_audio_list(
            raw["batch"].get("candidates"), _clean_audio_candidate, AUDIO_CANDIDATES_CAP)
        if candidates is not None:
            batch = {**(batch or {}), "candidates": candidates}
    if batch:
        clean["batch"] = batch
    score = _audio_section(raw.get("score"), _AUDIO_SCORE_SPEC)
    if score is not None:
        clean["score"] = score
    cover = _audio_section(raw.get("cover"), _AUDIO_COVER_SPEC)
    if isinstance(raw.get("cover"), dict):
        assets = _clean_audio_list(raw["cover"].get("assets"), _clean_audio_asset, AUDIO_COVER_ASSETS_CAP)
        if assets is not None:
            cover = {**(cover or {}), "assets": assets}
    if cover:
        clean["cover"] = cover
    defaults = _audio_section(raw.get("defaults"), _AUDIO_DEFAULTS_SPEC)
    if defaults is not None:
        clean["defaults"] = defaults
    if not clean:
        return None
    if len(json.dumps(clean, ensure_ascii=False).encode("utf-8")) > AUDIO_BLOCK_MAX_BYTES:
        return None
    return clean


# 1214(1204 详设 X2):当前章章名——画布侧栏章节徽章显示章名。宿主从内存里的章记录取 title 随推;本层只认字符串、
# 去首尾空白、截 EPISODE_TITLE_CAP 字(同 currentEpisodeId 的上限);有值才带键(同 originProjectId/lastActions/audio
# 的约定,旧宿主零改);不带键或清洗后为空的推送把上一拍的清掉——章名跟着同一拍的代号走,不给下一章挂上一章的名字。
EPISODE_TITLE_CAP = 64


def _clean_episode_title(value) -> str:
    if not isinstance(value, str):
        return ""
    return value.strip()[:EPISODE_TITLE_CAP]


def update(shots: list, payload: dict | None = None) -> dict:
    if not isinstance(shots, list):
        raise ValueError("shots 必须是数组")
    clean = []
    for item in shots:
        if isinstance(item, dict) and isinstance(item.get("id"), str) and item["id"]:
            row = {
                "id": item["id"],
                "label": str(item.get("label") or item["id"])[:64],
                "episodeId": str(item.get("episodeId") or "")[:64],
                # 09-11 续:视频/画面就绪标记(分镜页签的视频分类展示)
                "videoReady": bool(item.get("videoReady")),
                "imageReady": bool(item.get("imageReady")),
                # 1125 人审硬门:宿主门禁现算的图片人审结论位(引擎队列钩子对
                # MyShot/导演台发车按此对账;缺字段/False 一律按未审处理)
                "humanApproved": bool(item.get("humanApproved")),
            }
            # 1210 第五期第二段:单镜详情音频区三个可选字段——宿主没给=不带键(画布读作未知态);
            # 类型不对的丢弃,queueAction 只认 retry / cancel(闭集外的丢弃)
            if type(item.get("voiceBound")) is bool:
                row["voiceBound"] = item["voiceBound"]
            if type(item.get("sfxBound")) is bool:
                row["sfxBound"] = item["sfxBound"]
            if item.get("queueAction") in AUDIO_QUEUE_ACTIONS:
                row["queueAction"] = item["queueAction"]
            clean.append(row)
    if len(clean) > 500:
        raise ValueError("shots 超过 500 条上限")
    queue = _clean_queue((payload or {}).get("queue"))
    last_actions = _clean_last_actions((payload or {}).get("lastActions"))
    audio = _clean_audio((payload or {}).get("audio"))
    origin = (payload or {}).get("originProjectId")
    origin = origin if isinstance(origin, str) and origin.strip() else ""
    now = int(time.time() * 1000)
    with _LOCK:
        # 锁内直接组装返回值:snapshot() 也取 _LOCK,非重入 Lock 嵌套=自死锁
        _STATE["shots"] = clean
        _STATE["updatedAt"] = now
        _STATE["currentEpisodeId"] = str((payload or {}).get("currentEpisodeId") or "")[:64]
        _STATE["currentEpisodeTitle"] = _clean_episode_title((payload or {}).get("currentEpisodeTitle"))
        _STATE["queue"] = queue
        _STATE["originProjectId"] = origin
        _STATE["lastActions"] = last_actions
        _STATE["audio"] = audio  # 整体替换:本拍不带 audio(或清洗后无值)=把上一拍的清掉
        return {
            "updatedAt": now,
            "staleAfterMs": int(STALE_S * 1000),
            "shots": list(clean),
            "currentEpisodeId": _STATE["currentEpisodeId"],
            **({"currentEpisodeTitle": _STATE["currentEpisodeTitle"]} if _STATE["currentEpisodeTitle"] else {}),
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
            # 1214:章名有值才带(缺省不带,同 lastActions 的约定;旧宿主零改)
            **({"currentEpisodeTitle": _STATE["currentEpisodeTitle"]} if _STATE.get("currentEpisodeTitle") else {}),
            "queue": list(_STATE.get("queue", [])),
            **({"originProjectId": _STATE["originProjectId"]} if _STATE.get("originProjectId") else {}),
            **({"lastActions": list(_STATE.get("lastActions", []))} if _STATE.get("lastActions") else {}),
            # 1210 第五期第二段:有 audio 才带(缺省不带,同 lastActions 的约定;旧宿主零改)
            **({"audio": dict(_STATE["audio"])} if _STATE.get("audio") else {}),
        }


def reset_for_tests() -> None:
    with _LOCK:
        _STATE["shots"] = []
        _STATE["updatedAt"] = 0
        _STATE["currentEpisodeId"] = ""
        _STATE["currentEpisodeTitle"] = ""
        _STATE["queue"] = []
        _STATE["originProjectId"] = ""
        _STATE["lastActions"] = []
        _STATE["audio"] = None
