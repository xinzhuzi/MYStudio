# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""bridge 制作动作通道(09-11 旧画布功能迁移收口):引擎漫影侧栏 → 宿主。

旧 React Flow 画布的批量制作动作(一键生图/一键生成所有视频)随渲染层退役
迁入了分镜面板;侧栏要完整体现这些功能,需要引擎 webview 能向宿主提交动作。
本箱只转运(内存队列,容量上限,不落盘):侧栏 POST 提交,宿主渲染层
cursor 轮询消费、ack 清理;执行仍在宿主既有批量钩子(零新语义)。
"""
from __future__ import annotations

import json
import math
import re
import threading
import time
import uuid
from pathlib import Path
from urllib.parse import urlsplit

_LOCK = threading.Lock()
_STATE: dict = {"actions": [], "nextId": 1, "queueId": uuid.uuid4().hex}

# 09-12 功能完备(用户终裁:节点功能要像之前):环节节点动作全量收编——
# 老画布 ProductionFlowNodeAction 的四个批量动作(导演规划/分镜表=付费 LLM,
# 一键生图/一键视频=既有) + 工作台重建轨道。
# 09-13 用户裁定:节点「全文/编辑」回流(每型节点查看完全+可编辑)。
ALLOWED_KINDS = (
    "generate-images",
    "generate-videos",
    # 1121 bug2 存量兜底:旧注入画布的「一键生成所有视频」仍发老画布派发 kind
    # (宿主 ComfyCanvasStudio 归一到 onGenerateVideos,与 generate-videos 同钩)
    "enqueue-remotion-shots",
    "generate-director-plan",
    "generate-storyboard-table",
    "rebuild-workbench-tracks",
    "view-doc",
    "edit-doc",
    "extract-assets",
    "open-shot-video",
    # 1120 分镜面板退役迁引擎:面板批量/单镜动作全量收编为桥 kind
    "generate-images-force",      # 批量全量重出(forceRegenerate)
    "generate-images-stop",       # 批量生图停止(宿主侧幂等:运行中才停)
    "h3-start",                   # H3 出片发车(note=tier)
    "h3-stop",                    # H3 出片停止
    "h3-import-orphans",          # 导入盘上 H3 孤儿片
    "h3-archive-backfill",        # H3 存量回流
    "open-final-video",           # 打开预看成片(无成品则宿主 toast)
    "daoyan-import",              # 导演台视频导入
    "chapter-pipeline-start",     # 章流水线发车
    "auto-bind-assets",           # 分镜素材自动绑定
    "generate-shot-image",        # 1120 单镜重出(面板退役迁移的单镜出口补齐;note=shotId)
    "open-shot-image",            # 单镜进图工作流(note=shotId)
    "keyframe-extract",           # 单镜截帧回灌(note=shotId|mode)
    "compare-frames",             # 单镜对比两帧(note=shotId)
    "compare-video",              # 单镜对比上一版(note=shotId)
    "set-audio-mix",              # 单镜混音选择(note=shotId|value)
    # 第四期 P3:后期制作工作台画布内打开与存盘
    # (open:note 空=按动作的 origin 取章;save:note=workbench 暂存 saveId;
    #  工程体不经 note——2000 字上限会截断,走 /comfy/bridge/workbench/project 文件暂存)
    "workbench-open",             # 打开工作台(note 空;宿主现算上下文推 sidecar 暂存)
    "workbench-save",             # 工作台存盘(note=saveId;宿主取暂存件校验后追加修订)
    # 第四期 P4:导出成片(note=P3 存盘 saveId;宿主前置清单全绿后入持久队列)
    "workbench-export",
    # 第四期 P5a:Remotion Studio 画布内打开(note 空;宿主 ensureSession→跨源 iframe)
    "workbench-open-studio",
    # 1201 第三期 T2(R6):画布内图片人审(note=审核载荷暂存 saveId;宿主取件校验后调
    #  既有唯一写入口 reviewStoryboardImage)。载荷结构化 {shotId,status,
    #  singleAppearancePassed,reasons} 不走 note 编码——经 /comfy/bridge/stage/review
    #  文件暂存(驳回原因可含分隔符/长文,note 2000 字上限会截断)
    "storyboard-review",
    # 1201 第三期 T3(R7):画布内文档编辑保存(note=文档暂存 saveId;宿主取件校验后调抽出的
    #  三型保存管线——scriptPlan 结构审计不过即拦、分镜表校验不过禁存)。载荷 {stageKey,text}
    #  走 /comfy/bridge/stage/doc 文件暂存(文档全文必超 note 2000 字上限)
    "stage-doc-save",
    # 1201 第三期 R8(T4;主会话 1202 当场裁定):画布内预看成片(note=requestId 对号)。
    # 宿主按三源并集(productionPlan 登记行/exports/<章> 实盘/remotion 章 job 单槽记录)只读
    # 解析 1–2 个成片版本,开独立媒体桥会话出能力 URL,推进内存独立槽
    # (POST /comfy/bridge/final-video);页面 GET 同路由取件后在统一壳内原生 video 播放。
    "final-video-open",
    "set-h3-audio-ref-drive",
    # 1207 提示词扩写开关(同款:note=1 / 0,在途同 kind 只留最后一次意图)
    "set-h3-prompt-extend",
    # 1210 第五期第二段:章节音频与分镜音频入口迁入画布节点(十种,全进豁免表)。note 只带
    # 角色/镜号/种子号/暂存 saveId/补丁 JSON,不带文件路径(选框在宿主开);生成类的载荷
    # (歌词/谱文本/提示词)会超 note 2000 字上限,不走 note,经 /comfy/bridge/stage/<段> 文件暂存
    "chapter-audio-import",          # 章节音频面板:导入背景音乐/环境声(note=bgm|ambience)
    "chapter-audio-generate",        # 章节音频面板:本地生成五模式(note=chapter-audio-generate 段暂存 saveId)
    "chapter-audio-bind-batch",      # 章节音频面板:候选绑定为背景音乐(note=候选种子号的十进制串)
    "chapter-audio-update",          # 章节音频面板:绑定数值修改(note=JSON {"role","patch"})
    "chapter-audio-discard-batch",   # 章节音频面板:清空抽卡结果(note 空;宿主清自己的候选表)
    "chapter-audio-refresh-assets",  # 章节音频面板:重列翻唱参考曲(note 空)
    "shot-sfx-import",               # 单镜详情音频区:导入音效(note=shotId;选框在宿主链内开)
    "shot-sfx-generate",             # 单镜详情音频区:生成音效(note=shot-sfx-generate 段暂存 saveId)
    "shot-queue-retry",              # 单镜详情音频区:重试分镜渲染队列任务(note=shotId)
    "shot-queue-cancel",             # 单镜详情音频区:取消分镜渲染队列任务(note=shotId)
)
CAP = 20

# 幂等 UI 开合类:每次点击都必须送达(同 kind 不同节点/单镜是常态),豁免去重
DEDUPE_EXEMPT_KINDS = frozenset({
    "view-doc", "edit-doc", "open-shot-video",
    "open-shot-image", "compare-frames", "compare-video",
    # P3/P4/P5a:每次打开/存盘/导出都必须送达(save 的 note=不同 saveId)
    "workbench-open", "workbench-save", "workbench-export", "workbench-open-studio",
    # 1201 第三期 T2(U-P5①):审核是写操作不是状态同步——逐镜逐次点击都必须送达;
    # 不豁免=逐镜连点/两镜同拍连审丢中间次=审错镜风险
    "storyboard-review",
    # 1201 第三期 T3(U-P8①):每次保存都必须送达(同章连续保存=不同 saveId,去重会吞保存)
    "stage-doc-save",
    # 1201 第三期 R8:每次打开都必须送达(note=不同 requestId,去重会吞掉第二次打开)
    "final-video-open",
    # 1210 第五期第二段:章节音频/分镜音频十种全豁免——去重键是「种类+项目+章」,不带角色/
    # 镜号/字段:不豁免=同窗先改背景音乐音量再改环境声音量,后一笔会顶掉前一笔的 note;
    # 两镜各点一次重试同理。逐次类逐次送达,连点由宿主在途锁挡(同上条规格)
    "chapter-audio-import", "chapter-audio-generate", "chapter-audio-bind-batch",
    "chapter-audio-update", "chapter-audio-discard-batch", "chapter-audio-refresh-assets",
    "shot-sfx-import", "shot-sfx-generate", "shot-queue-retry", "shot-queue-cancel",
})


NOTE_CAP = 2000  # 补充要求字符上限(付费生成的附加指令,09-12 功能差异补齐)


def submit(
    kind: str, note: str = "", *, origin_project_id: str | None = None,
    origin_episode_id: str | None = None,
) -> dict:
    kind = str(kind or "")
    if kind not in ALLOWED_KINDS:
        raise ValueError(f"未知动作类型:{kind}(允许:{'/'.join(ALLOWED_KINDS)})")
    if not isinstance(origin_project_id, str) or not origin_project_id.strip():
        raise ValueError("制作动作缺少有效来源项目")
    if not isinstance(origin_episode_id, str) or not origin_episode_id.strip():
        raise ValueError("制作动作缺少有效来源章节")
    note = str(note or "").strip()[:NOTE_CAP]
    now = int(time.time() * 1000)
    with _LOCK:
        # 同类未消费动作去重(付费生成类防连点双花钱;带新补充要求重提=
        # 更新在途 note,最新意图胜出,老画布同语义);文档开合类豁免
        existing = next((item for item in _STATE["actions"]
                         if item["kind"] == kind and item["originProjectId"] == origin_project_id
                         and item["originEpisodeId"] == origin_episode_id), None)
        if kind not in DEDUPE_EXEMPT_KINDS and existing is not None:
            if note:
                existing["note"] = note
            return {"id": existing["id"], "kind": kind, "duplicate": True}
        if len(_STATE["actions"]) >= CAP:
            raise ValueError(f"动作队列超过 {CAP} 条上限(宿主未消费)")
        item_id = _STATE["nextId"]
        _STATE["nextId"] += 1
        item = {
            "id": item_id, "kind": kind, "submittedAt": now,
            "originProjectId": origin_project_id, "originEpisodeId": origin_episode_id,
        }
        if note:
            item["note"] = note
        _STATE["actions"].append(item)
        return {"id": item_id, "kind": kind, "duplicate": False}


def list_since(cursor: int) -> dict:
    with _LOCK:
        items = [item for item in _STATE["actions"] if item["id"] > cursor]
        return {"cursor": cursor, "queueId": _STATE["queueId"], "items": [dict(item) for item in items]}


def ack(up_to: int = 0, queue_id: str | None = None, *, ids: list[int] | None = None) -> int:
    if ids is not None and (not isinstance(ids, list) or any(type(item_id) is not int or not 0 < item_id <= 2 ** 53 - 1 for item_id in ids)):
        raise ValueError("动作确认 ids 必须是正安全整数列表")
    with _LOCK:
        # The in-memory counter restarts with the sidecar. A late ack from an
        # earlier instance must never delete an unrelated action with that ID.
        if not queue_id or queue_id != _STATE["queueId"] or ids is None:
            return 0
        acknowledged = set(ids)
        before = len(_STATE["actions"])
        _STATE["actions"] = [item for item in _STATE["actions"] if item["id"] not in acknowledged]
        return before - len(_STATE["actions"])


def reset_for_tests() -> None:
    with _LOCK:
        _STATE["actions"] = []
        _STATE["nextId"] = 1
        _STATE["queueId"] = uuid.uuid4().hex
        _STATE.pop("workbenchContext", None)
        _STATE.pop("workbenchContextStashedAt", None)
        _STATE.pop("workbenchExportStatus", None)
        _STATE.pop("finalVideo", None)


# ── 第四期 P3:工作台上下文暂存(内存) ──────────────────────────────────────
# 宿主现算上下文(含整份章节工程,可达百 KB 级)后推到 sidecar;页面 GET
# /comfy/bridge/workbench 轮询取。工程体不经动作 note(2000 字上限会截断,F4)。
# 单会话覆盖式:再次 open 覆盖上一章的暂存(同刻只有一个工作台会话)。零存盘写
# ——章节数据的存盘只由宿主互斥锁段写入(P0 铁律)。

_CONTEXT_KEYS_REQUIRED = ("originProjectId", "originEpisodeId", "baseRevision", "chapterProject", "mediaUrls", "updatedAt")


def stash_workbench_context(context: dict) -> None:
    if not isinstance(context, dict):
        raise ValueError("工作台上下文必须是 JSON 对象")
    missing = [key for key in _CONTEXT_KEYS_REQUIRED if key not in context]
    if missing:
        raise ValueError(f"工作台上下文缺字段: {'/'.join(missing)}")
    project = context["chapterProject"]
    if not isinstance(project, dict):
        raise ValueError("工作台上下文的 chapterProject 必须是章节工程 JSON 对象")
    if str(project.get("projectId") or "") != str(context["originProjectId"])         or str(project.get("episodeId") or "") != str(context["originEpisodeId"]):
        raise ValueError("工作台上下文的章节工程与来源项目/章不一致")
    with _LOCK:
        _STATE["workbenchContext"] = dict(context)
        _STATE["workbenchContextStashedAt"] = int(time.time() * 1000)
        # 新会话上下文使旧导出状态失效(P4):导出状态从属一次工作台会话,
        # 重新打开工作台(新 context)绝不残留上一会话的导出进度。
        _STATE.pop("workbenchExportStatus", None)


def stash_workbench_export_status(status: dict) -> None:
    """第四期 P4:导出状态 {state,progress,message,finalPath} 进上下文端点。

    结果环 message 200 字上限带不了进度——导出状态走本暂存,页面经
    GET /comfy/bridge/workbench 轮询合并读取。零存盘写(内存,随 sidecar 生命周期)。
    """
    if not isinstance(status, dict):
        raise ValueError("导出状态必须是 JSON 对象")
    if not isinstance(status.get("state"), str) or not status["state"]:
        raise ValueError("导出状态缺 state")
    with _LOCK:
        _STATE["workbenchExportStatus"] = dict(status)


def read_workbench_context() -> dict | None:
    with _LOCK:
        context = _STATE.get("workbenchContext")
        if not isinstance(context, dict):
            return None
        merged = dict(context)
        export_status = _STATE.get("workbenchExportStatus")
        if isinstance(export_status, dict):
            merged["exportStatus"] = dict(export_status)
        return merged


# ── 第四期 P3:工作台工程体暂存(文件,原子写;宿主按 saveId 取件) ─────────────
# 页面 POST /comfy/bridge/workbench/project(≤2MiB,超限 413 绝不截断)→ 原子落
# <comfyui-home>/bridge-inbox/workbench/<saveId>.json → 回 saveId;页面发
# workbench-save 动作(note=saveId),宿主取件并校验项目/章一致后追加修订。
# 幂等:同一 saveId 重复提交=同内容覆写同一文件,宿主消费一次后摘除,第二次
# workbench-save 找不到件即回执「已应用」,不落第二个修订版。

WORKBENCH_PROJECT_MAX_BYTES = 2 * 1024 * 1024
_WORKBENCH_STASH_DIR = "workbench"


def _workbench_stash_dir() -> Path:
    from comfyui import manifest as cm
    directory = cm.comfy_home() / "bridge-inbox" / _WORKBENCH_STASH_DIR
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def stash_workbench_project(payload: dict) -> dict:
    from comfyui.bridge_inbox import _write_atomic
    if not isinstance(payload, dict):
        raise ValueError("工作台工程体必须是 JSON 对象")
    project = payload.get("project")
    if not isinstance(project, dict):
        raise ValueError("工作台工程体缺 project(JSON 对象)")
    project_id = str(payload.get("projectId") or "")
    episode_id = str(payload.get("episodeId") or "")
    if not project_id or not episode_id:
        raise ValueError("工作台工程体缺 projectId/episodeId")
    if str(project.get("projectId") or "") != project_id         or str(project.get("episodeId") or "") != episode_id:
        raise ValueError("工作台工程体与 projectId/episodeId 不一致")
    serialized = json.dumps(payload, ensure_ascii=False)
    if len(serialized.encode("utf-8")) > WORKBENCH_PROJECT_MAX_BYTES:
        raise ValueError(f"工作台工程体 {len(serialized.encode('utf-8'))} 字节超过上限 {WORKBENCH_PROJECT_MAX_BYTES}(绝不截断)")
    save_id = uuid.uuid4().hex
    target = _workbench_stash_dir() / f"{save_id}.json"
    with _LOCK:
        _write_atomic(target, payload)
    return {"saveId": save_id, "bytes": len(serialized.encode("utf-8"))}


def read_workbench_project(save_id: str) -> dict | None:
    """宿主按 saveId 取暂存工程体;消费后摘除(重复 workbench-save=幂等空回执)。"""
    if not isinstance(save_id, str) or not re.fullmatch(r"[0-9a-f]{32}", save_id or ""):
        raise ValueError("工作台暂存 saveId 无效")
    target = _workbench_stash_dir() / f"{save_id}.json"
    with _LOCK:
        try:
            payload = json.loads(target.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return None
        target.unlink(missing_ok=True)
    return payload if isinstance(payload, dict) else None


# ── 1201 第三期 T2/T3:画布侧结构化载荷暂存(文件,原子写;宿主按 saveId 取件)────
# 与工作台工程体暂存同管线不同段:页面 POST /comfy/bridge/stage/<段>(≤2 MiB,超限
# 413 绝不截断)→ 原子落 <comfyui-home>/bridge-inbox/stage/<段>/<saveId>.json → 回
# saveId;页面随后发对应动作(note=saveId),宿主按段取件、校验身份一致后执行。
# 幂等:同一 saveId 重复提交动作=宿主取不到件(已消费)即回执「已应用」。
# 各段载荷形状由本段校验器钉死(结构化载荷不走 note 编码——驳回原因/文档全文
# 可含分隔符与长文,NOTE_CAP 会截断)。零存盘写:暂存件是中间面,宿主消费即摘除。

STAGE_STASH_MAX_BYTES = 2 * 1024 * 1024
# 1210 第五期第二段:谱文本字数上限(章音频暂存件的 abcText;快照回程的 audio.score.abcText 同数,
# bridge_sidepanel._clean_audio 取用)
ABC_TEXT_MAX_CHARS = 65_536
_STAGE_STASH_DIR = "stage"


def _validate_storyboard_review(payload: dict) -> None:
    """T2 人审载荷:身份三项非空串;status 二值;单次出现勾选为布尔;reasons 字符串数组。
    (通过须勾选/驳回须填原因的业务不变式仍在写入口 reviewStoryboardImage 把关,
    本处只钉形状。)"""
    for key in ("projectId", "episodeId", "shotId"):
        value = payload.get(key)
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"人审暂存件缺有效 {key}")
    if payload.get("status") not in ("approved", "rejected"):
        raise ValueError("人审暂存件 status 须为 approved/rejected")
    if type(payload.get("singleAppearancePassed")) is not bool:
        raise ValueError("人审暂存件 singleAppearancePassed 须为布尔")
    reasons = payload.get("reasons")
    if not isinstance(reasons, list) or any(not isinstance(item, str) for item in reasons):
        raise ValueError("人审暂存件 reasons 须为字符串数组")


_STAGE_DOC_KEYS = ("script", "scriptPlan", "storyboardTable")  # 编辑器状态机可写集合(与 App 面一致)


def _validate_stage_doc_save(payload: dict) -> None:
    """T3 文档载荷:身份两项非空串;stageKey 限三型可写文档(只读型/未知型拒收——宿主保存
    管线也只认这三型);text 为字符串(空串合法=清空文档也是一次保存;缺字段/非串拒收)。"""
    for key in ("projectId", "episodeId"):
        value = payload.get(key)
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"文档暂存件缺有效 {key}")
    if payload.get("stageKey") not in _STAGE_DOC_KEYS:
        raise ValueError(f"文档暂存件 stageKey 须为 {'/'.join(_STAGE_DOC_KEYS)}")
    if not isinstance(payload.get("text"), str):
        raise ValueError("文档暂存件 text 须为字符串")


# 1210 第五期第二段:章节音频面板/单镜详情音频区的生成载荷暂存段(路由 /comfy/bridge/stage/
# chapter-audio、/comfy/bridge/stage/shot-sfx)。校验 fail-closed:缺字段/类型不对即拒收,
# 不补默认、不转成缺省值——默认歌词、秒数封顶都归宿主;宿主取件后再核一次项目/章与动作来源一致。
_CHAPTER_AUDIO_MODES = ("single", "score", "render-by-score", "batch", "cover")
_CHAPTER_AUDIO_BATCH_COUNTS = (2, 4, 8)  # 抽卡张数档位(旧页 YUE2_BGM_BATCH_COUNT_OPTIONS 同数)


def _validate_chapter_audio_generate(payload: dict) -> None:
    """章音频生成载荷:身份两项非空串;mode 限五模式;五种都要 style(去空白非空——空风格旧页
    也是「请先填写 BGM 风格描述」不起生成)与 lyrics(串;空串合法=歌词清空照空发,默认词在
    宿主补)。按 mode 另收:batch 的 count 须为 2/4/8 的整数;render-by-score 的 abcText 须为
    去空白非空的串且至多 65,536 字(超了整件拒收,绝不截断);cover 的 assetId 须为非空串。"""
    for key in ("projectId", "episodeId"):
        value = payload.get(key)
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"章节音频暂存件缺有效 {key}")
    if payload.get("mode") not in _CHAPTER_AUDIO_MODES:
        raise ValueError(f"章节音频暂存件 mode 须为 {'/'.join(_CHAPTER_AUDIO_MODES)}")
    style = payload.get("style")
    if not isinstance(style, str) or not style.strip():
        raise ValueError("章节音频暂存件缺有效 style(风格描述)")
    if not isinstance(payload.get("lyrics"), str):
        raise ValueError("章节音频暂存件 lyrics 须为字符串(空串合法)")
    if payload["mode"] == "batch":
        count = payload.get("count")
        if type(count) is not int or count not in _CHAPTER_AUDIO_BATCH_COUNTS:
            raise ValueError(
                f"章节音频暂存件 count 须为 {'/'.join(str(item) for item in _CHAPTER_AUDIO_BATCH_COUNTS)} 的整数")
    if payload["mode"] == "render-by-score":
        abc_text = payload.get("abcText")
        if not isinstance(abc_text, str) or not abc_text.strip():
            raise ValueError("章节音频暂存件缺有效 abcText(谱文本)")
        if len(abc_text) > ABC_TEXT_MAX_CHARS:
            raise ValueError(f"章节音频暂存件 abcText {len(abc_text)} 字超过上限 {ABC_TEXT_MAX_CHARS}(绝不截断)")
    if payload["mode"] == "cover":
        asset_id = payload.get("assetId")
        if not isinstance(asset_id, str) or not asset_id.strip():
            raise ValueError("章节音频暂存件缺有效 assetId(参考曲资产)")


def _validate_shot_sfx_generate(payload: dict) -> None:
    """分镜音效生成载荷:身份三项非空串;prompt 须为去空白非空的串(旧页空提示词=「请输入音效
    描述」,不起生成);seed 须为整数(布尔不算);seconds 须为正的有限数(可为小数,不换算)。"""
    for key in ("projectId", "episodeId", "shotId"):
        value = payload.get(key)
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"音效暂存件缺有效 {key}")
    prompt = payload.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip():
        raise ValueError("音效暂存件缺有效 prompt(音效描述)")
    if type(payload.get("seed")) is not int:
        raise ValueError("音效暂存件 seed 须为整数")
    seconds = payload.get("seconds")
    if type(seconds) is int:
        positive = seconds > 0
    elif type(seconds) is float:
        positive = math.isfinite(seconds) and seconds > 0
    else:
        positive = False
    if not positive:
        raise ValueError("音效暂存件 seconds 须为正数")


_STAGE_STASH_SECTIONS = {
    "storyboard-review": _validate_storyboard_review,
    "stage-doc-save": _validate_stage_doc_save,
    # 1210 第五期第二段:章节音频生成(五模式)/分镜音效生成;页面暂存 → 动作 note=saveId
    "chapter-audio-generate": _validate_chapter_audio_generate,
    "shot-sfx-generate": _validate_shot_sfx_generate,
}


def _stage_stash_dir(section: str) -> Path:
    from comfyui import manifest as cm
    directory = cm.comfy_home() / "bridge-inbox" / _STAGE_STASH_DIR / section
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def stash_stage_payload(section: str, payload: dict) -> dict:
    """页面暂存:按段校验形状+2 MiB 帽(绝不截断)→ 原子写 → {saveId, bytes}。"""
    from comfyui.bridge_inbox import _write_atomic
    validator = _STAGE_STASH_SECTIONS.get(str(section or ""))
    if validator is None:
        raise ValueError(f"未知的暂存段:{section}")
    if not isinstance(payload, dict):
        raise ValueError("暂存载荷必须是 JSON 对象")
    validator(payload)
    serialized = json.dumps(payload, ensure_ascii=False)
    size = len(serialized.encode("utf-8"))
    if size > STAGE_STASH_MAX_BYTES:
        raise ValueError(f"暂存载荷 {size} 字节超过上限 {STAGE_STASH_MAX_BYTES}(绝不截断)")
    save_id = uuid.uuid4().hex
    with _LOCK:
        _write_atomic(_stage_stash_dir(section) / f"{save_id}.json", payload)
    return {"saveId": save_id, "bytes": size}


def read_stage_payload(section: str, save_id: str) -> dict | None:
    """宿主按段+saveId 取暂存件;消费后摘除(重复动作=幂等空回执)。
    件只认自己的段:别的段同 saveId 读不到。"""
    if str(section or "") not in _STAGE_STASH_SECTIONS:
        raise ValueError(f"未知的暂存段:{section}")
    if not isinstance(save_id, str) or not re.fullmatch(r"[0-9a-f]{32}", save_id or ""):
        raise ValueError("暂存 saveId 无效")
    target = _stage_stash_dir(section) / f"{save_id}.json"
    with _LOCK:
        try:
            payload = json.loads(target.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return None
        target.unlink(missing_ok=True)
    return payload if isinstance(payload, dict) else None


# ── 1201 第三期 R8(T4;主会话 1202 当场裁定):预看成片版本清单·内存独立槽 ──────────
# 方向与 T2/T3 的文件暂存相反——这是「宿主 → 页面」的回程:宿主解析成片版本清单并开好
# 独立媒体桥会话后,POST /comfy/bridge/final-video 推进本槽;页面 GET 同路由按
# projectId/episodeId(身份)+requestId(对号)取件,取件即摘(页面不会拿到上一轮的旧清单;
# 宿主晚到的推送被下一次打开覆盖=单槽)。与工作台上下文槽物理隔开(_STATE["finalVideo"]),
# 互不吊销。载荷只放 1–2 个版本的媒体桥能力 URL+显示名+mtime+size,几十 KB 级上限;
# URL 只收回环 http(s) 能力 URL(形如 http://127.0.0.1:<port>/<token>/<assetId>)——
# 本槽是给画布页喂 <video src> 的唯一入口,不放行其它 scheme/主机。
# 读不到成片时宿主推「失败暂存」{…,failed:{message}}(照第四期 openFailed 先例),
# 页面据此即时报可读失败,不必等到超时。

FINAL_VIDEO_STASH_MAX_BYTES = 64 * 1024
_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})


def _is_loopback_capability_url(url) -> bool:
    """媒体桥能力 URL 形状校验:回环 http(s) + 恰两段路径 /<token>/<assetId>,无 query。"""
    if not isinstance(url, str) or not url:
        return False
    try:
        parts = urlsplit(url)
    except ValueError:
        return False
    if parts.scheme not in ("http", "https") or parts.hostname not in _LOOPBACK_HOSTS:
        return False
    if parts.query or parts.fragment or parts.username or parts.password:
        return False
    segments = [seg for seg in parts.path.split("/") if seg]
    return len(segments) == 2


def _validate_final_video(payload: dict) -> None:
    for key in ("projectId", "episodeId", "requestId"):
        value = payload.get(key)
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"成片清单暂存件缺有效 {key}")
    versions = payload.get("versions")
    failed = payload.get("failed")
    if versions is None:
        if not isinstance(failed, dict) or not isinstance(failed.get("message"), str) or not failed["message"].strip():
            raise ValueError("成片清单暂存件既无版本也无 failed.message(读不到成片须给可读原因)")
        return
    if not isinstance(versions, list) or not 1 <= len(versions) <= 2:
        raise ValueError("成片清单暂存件 versions 须为 1..2 个版本")
    current_count = 0
    for version in versions:
        if not isinstance(version, dict):
            raise ValueError("成片清单暂存件 versions 项须为对象")
        if not _is_loopback_capability_url(version.get("url")):
            raise ValueError("成片清单暂存件 url 须为回环 http(s) 媒体桥能力 URL(/<token>/<assetId>)")
        label = version.get("label")
        if not isinstance(label, str) or not label.strip():
            raise ValueError("成片清单暂存件 version 缺有效 label(显示名)")
        mtime = version.get("mtime")
        if isinstance(mtime, bool) or not isinstance(mtime, int) or mtime < 0:
            raise ValueError("成片清单暂存件 version mtime 须为非负整数(毫秒时间戳)")
        size = version.get("size")
        if isinstance(size, bool) or not isinstance(size, int) or size <= 0:
            raise ValueError("成片清单暂存件 version size 须为正整数(字节)")
        if not isinstance(version.get("current"), bool):
            raise ValueError("成片清单暂存件 version current 须为布尔")
        current_count += int(version["current"])
    if current_count != 1:
        raise ValueError("成片清单暂存件须恰有一个 current=true 的版本(当前版)")


def stash_final_video(payload: dict) -> None:
    """宿主推:校验形状 + 几十 KB 级上限 → 覆盖式写入内存独立槽。"""
    if not isinstance(payload, dict):
        raise ValueError("成片清单暂存件必须是 JSON 对象")
    _validate_final_video(payload)
    size = len(json.dumps(payload, ensure_ascii=False).encode("utf-8"))
    if size > FINAL_VIDEO_STASH_MAX_BYTES:
        raise ValueError(f"成片清单暂存件 {size} 字节超过上限 {FINAL_VIDEO_STASH_MAX_BYTES}")
    with _LOCK:
        _STATE["finalVideo"] = dict(payload)


def read_final_video(project_id: str, episode_id: str, request_id: str) -> dict | None:
    """页面取:身份+requestId 全对号才给且取件即摘;任一不符/未就绪=None(路由回 404)。
    不对号的取件不摘槽(真正对号的那次仍取得到)。"""
    if not all(isinstance(value, str) and value.strip() for value in (project_id, episode_id, request_id)):
        raise ValueError("成片清单取件缺 projectId/episodeId/requestId")
    with _LOCK:
        stash = _STATE.get("finalVideo")
        if not isinstance(stash, dict):
            return None
        if (stash.get("projectId") != project_id or stash.get("episodeId") != episode_id
                or stash.get("requestId") != request_id):
            return None
        _STATE["finalVideo"] = None
        return stash
