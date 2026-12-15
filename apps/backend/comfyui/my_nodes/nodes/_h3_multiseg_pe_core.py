# Copyright (c) 2026 MYStudio
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
"""一镜到底-分段 图内提示词扩写的纯文本核心(12-15-multiseg-pe-in-graph)。

两个引擎节点(MyH3MultisegPromptMark / MyH3MultisegPromptRebuild)共用本件:
  · Mark:把分段线的标签行长提示词(「段N:{秒}秒\\n[Shot 1] …」+ 末行声景)改写成
    扩写器认的「整镜连续镜头 + [Shot N] At 00:xx.xxx」多镜头标记原文;顺带产出
    rebuild 要用的分段计划(段序、秒文本、原段体、声景)与总时长/总帧。
  · Rebuild:把扩写稿按标记切回各段,按原秒文本/声景重拼回标签行;对不上就回退原文。

口径逐字对齐 App 的 TypeScript 实现(AC2 同输入对拍):
  apps/frontend/lib/comfyui/h3/h3-multiseg-prompt-extender.ts
    buildMultisegExpandRawPrompt / formatMultisegMarkerTime / extractExpandedDescription /
    splitMultisegExpandedDraft / resolveMultisegSegmentTexts
  apps/frontend/lib/comfyui/h3/h3-shot-prompt.ts
    renderMultisegLongPrompt(经 withMultisegSegmentTexts 暴露) / MULTISEG_CONTINUATION_PREFIX
特别注意:
  · 交给扩写器的后继镜头引语是英文 TS 常量 MULTISEG_CONTINUATION_LEAD(design 正文里的
    中文引语是同一句话的说明,不是真值;以 TS 为准才能逐字对拍)。
  · 时间写法用 Math.round 同语义(floor(x + 0.5)),不用 Python 的银行家舍入。
  · 两个节点都不抛错:解析/校验失败一律回退,交由 status/note 留痕。
"""
from __future__ import annotations

import json
import math
import re
from typing import Any

SHOT_PREFIX = "[Shot 1] "
SHOT_PREFIX_LEN = len(SHOT_PREFIX)  # 9,与 TS "[Shot 1] ".length 同值
CONTINUATION_PREFIX = "承接上段结尾画面与人物状态"
CONTINUATION_LEAD = "the same continuous shot goes on without any cut: "

_SEGMENT_ANCHOR = re.compile(r"^段(\d+):([0-9]+(?:\.[0-9]+)?)秒[ \t]*$")
_SOUNDSCAPE_LINE = re.compile(r"^overall_soundscape:(.*)$")
_DESCRIPTION = re.compile(
    r"integrated_multimodal_description:\s*([\s\S]*?)(?:\n\s*overall_soundscape:|\n\s*non_diegetic_music:|$)"
)
_SHOT_MARKER = re.compile(r"\[Shot (\d+)\] At (\d{2}:\d{2}\.\d{3}),?")
# 行首标签:插件切标签的正则是 Python 的,「\d」连全角数字也认(与 TS \p{Nd} 对齐)。
_LABEL_LINE = re.compile(r"^[ \t]*段\d+", re.M)
# 句中标签:TS 用的是 ASCII \d,这里也必须是 ASCII(全角「段２:5.000秒」TS 放行)。
_LABEL_INLINE = re.compile(r"段[0-9]+:[0-9.]+秒")
_DIALOGUE_BLOCK = re.compile(r"<d>[^<]*</d>")


def format_marker_time(seconds: float) -> str:
    """秒 → 扩写器约定的 MM:SS.mmm;Math.round 同语义(TS formatMultisegMarkerTime)。"""
    whole = math.floor(seconds)
    millis = math.floor((seconds - whole) * 1000 + 0.5)
    return f"{whole // 60:02d}:{whole % 60:02d}.{millis:03d}"


def _segment_start_seconds(segments: list[dict], index: int) -> float:
    return sum(float(segment["secondsText"]) for segment in segments[:index])


def parse_multiseg_prompt(text: str) -> dict[str, Any]:
    """标签行长提示词 → {segments, soundscape}。解析不出 → {"error": 原因}。

    形状 = TS renderMultisegLongPrompt:各段「段{N}:{秒}秒」独占一行 + 段体,段间空行,
    末行「overall_soundscape: {声景}」。按 `^段N:` 锚点切块,段体里的空行原样保留。
    """
    normalized = (text or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not normalized:
        return {"error": "分段提示词为空"}
    lines = normalized.split("\n")
    while lines and not lines[-1].strip():
        lines.pop()
    soundscape: str | None = None
    last = _SOUNDSCAPE_LINE.match(lines[-1]) if lines else None
    if last:
        soundscape = last.group(1).strip()
        lines = lines[:-1]
    else:
        return {"error": "缺少 overall_soundscape 末行"}
    starts = [(i, match) for i, line in enumerate(lines)
              if (match := _SEGMENT_ANCHOR.match(line))]
    if not starts:
        return {"error": "没有分段块"}
    if starts[0][0] != 0:
        return {"error": "首个分段块前有多余文本"}
    segments: list[dict] = []
    for k, (start, match) in enumerate(starts):
        end = starts[k + 1][0] if k + 1 < len(starts) else len(lines)
        body = "\n".join(lines[start + 1:end]).strip("\n")
        segments.append({
            "index": int(match.group(1)),
            "secondsText": match.group(2),
            "text": body,
        })
    return {"segments": segments, "soundscape": soundscape}


def build_raw_prompt(segments: list[dict], soundscape: str) -> str:
    """给扩写器的整镜原文(TS buildMultisegExpandRawPrompt 逐字同款)。"""
    parts: list[str] = []
    for i, segment in enumerate(segments):
        if i == 0:
            parts.append(segment["text"])
        else:
            start = _segment_start_seconds(segments, i)
            body = segment["text"][SHOT_PREFIX_LEN:]
            parts.append(
                f"[Shot {segment['index']}] At {format_marker_time(start)}, "
                f"{CONTINUATION_LEAD}{body}"
            )
    return "\n\n".join(parts)


def plan_json(segments: list[dict], soundscape: str) -> str:
    return json.dumps(
        {"segments": segments, "soundscape": soundscape},
        ensure_ascii=False,
    )


def _load_plan(plan: str) -> dict[str, Any] | None:
    try:
        data = json.loads(plan) if (plan or "").strip() else None
    except (TypeError, ValueError):
        return None
    if not isinstance(data, dict):
        return None
    segments = data.get("segments")
    soundscape = data.get("soundscape")
    if not isinstance(segments, list) or not segments or not isinstance(soundscape, str):
        return None
    for segment in segments:
        if not isinstance(segment, dict):
            return None
        if not isinstance(segment.get("index"), int):
            return None
        if not isinstance(segment.get("secondsText"), str):
            return None
        if not isinstance(segment.get("text"), str):
            return None
    return {"segments": segments, "soundscape": soundscape}


def render_plan(segments: list[dict], soundscape: str, texts: list[str]) -> str:
    """各段正文重拼回标签行(TS renderMultisegLongPrompt 逐字同款)。"""
    return "\n\n".join(
        f"段{segment['index']}:{segment['secondsText']}秒\n{texts[i]}"
        for i, segment in enumerate(segments)
    ) + f"\n\noverall_soundscape: {soundscape}"


def extract_description(draft: str) -> str:
    match = _DESCRIPTION.search(draft or "")
    return match.group(1).strip() if match else ""


def split_expanded_draft(draft: str, segments: list[dict]) -> tuple[list[str] | None, str]:
    """扩写稿 → 各段正文(TS splitMultisegExpandedDraft 逐字同款)。

    返回 (texts, "") 或 (None, 回退原因)。
    """
    description = extract_description(draft)
    if not description:
        return None, "空稿或无描述段"
    if not description.startswith("[Shot 1]"):
        return None, "扩写稿缺 [Shot 1] 开头"
    if _LABEL_LINE.search(description) or _LABEL_INLINE.search(description):
        return None, "扩写稿正文混进标签行"
    marks = [
        {"index": int(m.group(1)), "time": m.group(2), "at": m.start(), "end": m.end()}
        for m in _SHOT_MARKER.finditer(description)
    ]
    if len(marks) != len(segments) - 1:
        return None, "多镜头标记数与分段计划不符"
    planned = [
        {
            "index": segment["index"],
            "time": format_marker_time(_segment_start_seconds(segments, i + 1)),
        }
        for i, segment in enumerate(segments[1:])
    ]
    if any(
        mark["index"] != want["index"] or mark["time"] != want["time"]
        for mark, want in zip(marks, planned)
    ):
        return None, "多镜头标记的段序或时间与分段计划不符"
    parts = [description[len("[Shot 1]"):marks[0]["at"] if marks else len(description)]]
    parts += [
        description[mark["end"]:marks[i + 1]["at"] if i + 1 < len(marks) else len(description)]
        for i, mark in enumerate(marks)
    ]
    cleaned = [re.sub(r"^[\s,]+", "", part).strip() for part in parts]
    if any(not part for part in cleaned):
        return None, "某段切出来为空"
    planned_dialogue = [
        block for segment in segments for block in _DIALOGUE_BLOCK.findall(segment["text"])
    ]
    if any(block not in description for block in planned_dialogue):
        return None, "台词块与分段计划不符"
    texts = [
        f"[Shot 1] {part}"
        if i == 0 or part.startswith(CONTINUATION_PREFIX)
        else f"[Shot 1] {CONTINUATION_PREFIX},{part}"
        for i, part in enumerate(cleaned)
    ]
    return texts, ""


def rebuild_text(draft: str, plan: str, original: str) -> tuple[str, bool, str]:
    """扩写稿 → 标签行全文。返回 (text, status, note);status=True 表示用了原文本。"""
    fallback = original or ""
    loaded = _load_plan(plan)
    if loaded is None:
        return fallback, True, "分段计划缺失或无法解析"
    try:
        texts, reason = split_expanded_draft(draft or "", loaded["segments"])
        if texts is None:
            return fallback, True, reason
        return render_plan(loaded["segments"], loaded["soundscape"], texts), False, ""
    except Exception as exc:  # noqa: BLE001 节点不中断整图
        return fallback, True, f"扩写稿解析异常: {type(exc).__name__}"
