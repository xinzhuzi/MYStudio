"""engine_queue_probe.py — 远端引擎队列探针的纯函数(1209 AC68)。

curl.exe 查引擎 /queue 的回执解析:逐单的单号、在跑还是在排、一句能认出是谁的
单的概要。自 service_remote_app 拆出(件不过 500 行);不依赖 SSHService,入参是
「发远端命令的函数」,便于单测。重启守卫与只读清单端点共用这一份解析。
"""

from __future__ import annotations

import json
from collections.abc import Sequence

QUEUE_PROBE_COMMAND = "curl.exe -s -m 5 http://127.0.0.1:17000/queue"
QUEUE_DELETE_URL = "http://127.0.0.1:17000/queue"
_SUMMARY_MAX_PARTS = 3
_SUMMARY_VALUE_MAX_CHARS = 60
# 超长的值留头 34 字、尾 25 字,中间用省略号(共 60 字)
_SUMMARY_HEAD_CHARS = 34
_SUMMARY_TAIL_CHARS = 25
# 概要的取料(池有先后,池内按图里节点先后):存盘前缀 → 分镜号 → 装载的图/音频名 → 自起的节点标题
_PREFIX_KEYS = ("filename_prefix", "prefix")
_ID_KEYS = ("shot_id",)
_LOADER_CLASSES = {"LoadImage": ("image",), "LoadAudio": ("audio",)}


def queue_entry_prompt_id(entry: object) -> str | None:
    """/queue 一条单的单号(第 2 项 prompt_id;条目形如 [序号, 单号, 图, 附加数据, 输出节点])。

    形状认不出回 None——带清单重启时,认不出单号的单一律按清单外的单处理。
    """
    if isinstance(entry, (list, tuple)) and len(entry) >= 2 and isinstance(entry[1], str) and entry[1]:
        return entry[1]
    return None


def _clip(value: str) -> str:
    value = value.strip()
    if len(value) <= _SUMMARY_VALUE_MAX_CHARS:
        return value
    # 超长的头尾都留:存盘前缀的头部是役名/项目名,尾段(镜号/片段名)最能认出是谁的单
    return f"{value[:_SUMMARY_HEAD_CHARS]}…{value[-_SUMMARY_TAIL_CHARS:]}"


def queue_entry_summary(entry: object) -> str:
    """/queue 一条单的概要:从图里认得出的输入——存盘前缀(filename_prefix=…,只列第一处:
    真实单镜图里三个存盘节点前缀同目录、只差末段,全列会把名额占满)、分镜号
    (shot_id=…)、装载的图/音频名(只取最后一段)、自起的节点标题(「…」)——最多
    3 段,每段的值截到 60 字(超长的留头尾);一个都认不出回「N 个节点」;形状认不
    出的单回空串。

    图=条目第 3 项,接口格式 {节点号: {class_type, inputs, _meta}}。只读输入值
    (存盘前缀、分镜号、文件名、标题),不碰提示词正文。
    """
    if not isinstance(entry, (list, tuple)) or len(entry) < 3 or not isinstance(entry[2], dict):
        return ""
    pools: list[list[str]] = [[], [], [], []]
    count = 0
    for node in entry[2].values():
        if not isinstance(node, dict):
            continue
        count += 1
        class_type = node.get("class_type")
        inputs = node.get("inputs")
        if not isinstance(inputs, dict):
            continue
        if not isinstance(class_type, str):
            # 概要解析挂在重启守卫链上:类名是列表、字典这类怪形状只当认不出,不许多出一条会抛的路
            class_type = None
        if not pools[0]:
            for key in _PREFIX_KEYS:
                value = inputs.get(key)
                if isinstance(value, str) and value.strip():
                    pools[0].append(f"{key}={_clip(value)}")
                    break
        for key in _ID_KEYS:
            value = inputs.get(key)
            if isinstance(value, str) and value.strip():
                part = f"{key}={_clip(value)}"
                if part not in pools[1]:
                    pools[1].append(part)
        for key in _LOADER_CLASSES.get(class_type, ()):
            value = inputs.get(key)
            if isinstance(value, str) and value.strip():
                name = _clip(value.replace("\\", "/").rsplit("/", 1)[-1])
                if name not in pools[2]:
                    pools[2].append(name)
        meta = node.get("_meta")
        title = meta.get("title") if isinstance(meta, dict) else None
        if isinstance(title, str) and title.strip() and title != class_type:
            part = f"「{_clip(title)}」"
            if part not in pools[3]:
                pools[3].append(part)
    parts = [part for pool in pools for part in pool][:_SUMMARY_MAX_PARTS]
    return " · ".join(parts) if parts else f"{count} 个节点"


def build_queue_delete_command(prompt_ids: Sequence[str]) -> str:
    """Build a bounded PowerShell command for exact pending prompt deletion."""
    ids = [prompt_id for prompt_id in prompt_ids if isinstance(prompt_id, str) and prompt_id.strip()]
    if not ids:
        raise ValueError("队列撤回单号不能为空")
    body = json.dumps({"delete": ids}, ensure_ascii=False, separators=(",", ":"))
    # PowerShell single-quoted string escapes by doubling apostrophes; JSON prompt IDs
    # are sent as data, never interpolated into a command token.
    escaped = body.replace("'", "''")
    return (
        "$ErrorActionPreference='Stop'; "
        f"$body='{escaped}'; "
        f"Invoke-RestMethod -Method Delete -Uri '{QUEUE_DELETE_URL}' "
        "-ContentType 'application/json' -Body $body -TimeoutSec 10 | Out-Null; "
        "Write-Output '{\"ok\":true}'"
    )


def parse_queue_delete_reply(raw: str) -> bool:
    """Parse the explicit success marker emitted after the remote DELETE."""
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("ok") is not True:
        raise ValueError("/queue DELETE 回执无效")
    return True


def probe_engine_queue(run_remote_command, timeout_s: float) -> tuple[int, bool, list[dict]]:
    """查 /queue → (running+pending 总数, 是否拿到有效回执, 逐单清单)。

    引擎没在跑时 curl 连接被拒(exit!=0)→ (0, False, []);回执 JSON 解析不出
    同样——调用方在引擎仍在应答时把 False 视为「核实不了队列空」,不许在无证据
    下硬杀。逐单清单:{"promptId": 单号(认不出回空串), "state": "running"|
    "pending", "number": 引擎序号(认不出回 None), "summary": 一句概要};
    在跑的在前、在排的在后,与队列里的单一一对应。
    """
    code, out = run_remote_command(QUEUE_PROBE_COMMAND, timeout_s)
    if code != 0:
        return 0, False, []
    try:
        data = json.loads(out)
    except ValueError:
        return 0, False, []
    if not isinstance(data, dict):
        return 0, False, []
    depth = 0
    entries: list[dict] = []
    for key, state in (("queue_running", "running"), ("queue_pending", "pending")):
        value = data.get(key)
        if not isinstance(value, list):
            continue
        depth += len(value)
        for item in value:
            head = item[0] if isinstance(item, (list, tuple)) and item else None
            entries.append({
                "promptId": queue_entry_prompt_id(item) or "",
                "state": state,
                "number": head if isinstance(head, int) and not isinstance(head, bool) else None,
                "summary": queue_entry_summary(item),
            })
    return depth, True, entries
