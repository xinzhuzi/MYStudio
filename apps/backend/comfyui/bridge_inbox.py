# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""bridge 回写收件箱(my_generated → sidecar;swap 阶段1)。

引擎侧自定义节点执行完成后 POST 图像(b64)+meta 到本 sidecar;逐条落盘
<comfyui-home>/bridge-inbox/(sidecar 重启不丢);渲染层 cursor 轮询消费、
ack 清理。台账/资产库/分镜落账仍在渲染层既有链(口径不变),本箱只转运。
"""
from __future__ import annotations

import json
import os
import threading
from pathlib import Path

from . import manifest as cm

_LOCK = threading.Lock()
_SEQUENCE_FILE = ".sequence.json"


def _inbox_dir() -> Path:
    directory = cm.comfy_home() / "bridge-inbox"
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _ids() -> list[int]:
    return [int(p.stem) for p in _inbox_dir().glob("*.json") if p.stem.isdigit()]


def _write_atomic(path: Path, payload: dict) -> None:
    # All callers hold _LOCK: a fixed, non-item temp name is safe in the
    # single ThreadingHTTPServer sidecar and survives interrupted publication.
    temporary = path.with_suffix(".json.tmp")
    with temporary.open("w", encoding="utf-8") as stream:
        json.dump(payload, stream, ensure_ascii=False)
        stream.flush()
        os.fsync(stream.fileno())
    temporary.replace(path)
    if os.name != "nt":
        # Persist the rename before publishing media or deleting legacy items.
        descriptor = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(descriptor)
        finally:
            os.close(descriptor)


def _last_id(directory: Path) -> int:
    try:
        state = json.loads((directory / _SEQUENCE_FILE).read_text(encoding="utf-8"))
    except FileNotFoundError:
        state = {"lastId": 0}  # First use, including pre-sequence inboxes.
    except (ValueError, OSError) as exc:
        raise RuntimeError("回写收件箱序号无法读取，已停止写入和清理") from exc
    last_id = state.get("lastId") if isinstance(state, dict) else None
    if type(last_id) is not int or last_id < 0:
        raise RuntimeError("回写收件箱序号无效，已停止写入和清理")
    return max(last_id, max(_ids(), default=0))


def append(meta: dict, blob_b64: str, field: str = "imageB64") -> int:
    if field not in {"imageB64", "videoB64"}:
        raise ValueError("回写载荷字段不支持")
    with _LOCK:
        directory = _inbox_dir()
        item_id = _last_id(directory) + 1
        payload = {**meta, "id": item_id, field: blob_b64}
        # Reserve durably first. An interrupted append may leave a gap, but
        # an ID already returned to a renderer must never be reused.
        _write_atomic(directory / _SEQUENCE_FILE, {"lastId": item_id})
        _write_atomic(directory / f"{item_id:08d}.json", payload)
        return item_id


# 1225:一页的字节上限。渲染层一口吞不下积压的整箱(Windows 实测 148 件 1.68 GB,渲染进程内存耗尽崩溃),
# 超出的留到下一页(游标接着取);单独一件就超限的照发,不然大视频永远送不出去。
PAGE_BUDGET_BYTES = 16 * 1024 * 1024
# 件 → (大小, 改动时间, 去掉载荷的那份, 原先带没带载荷)。件写好后不再改(确认=删除);渲染层每 5 秒来问一次,
# 记着就不用每次把整箱的载荷重新读一遍、解析一遍——轮询要的是每一件的来源项目,载荷只在排进这一页时才读。
_HEADS: dict[Path, tuple[int, int, dict, bool]] = {}


def _without_payload(data: dict, item_id: int) -> tuple[dict, bool]:
    carried = "imageB64" in data or "videoB64" in data
    head = {key: value for key, value in data.items() if key not in ("imageB64", "videoB64")}
    head["id"] = item_id  # Filename is the allocation/ack authority.
    return head, carried


def list_since(cursor: int, *, include_image: bool = True, project: str | None = None) -> dict:
    """游标之后的待取项。带了 project:不属于它的只回元数据(渲染层只会保留不导入,载荷不必送去),
    带图/视频的一页按字节封顶,游标停在页末,并带 more=True——下一页从游标接着取。
    不带 project 的调用面(没有跟着续取的老渲染层)不分页,照旧整箱一次回。"""
    with _LOCK:
        items = []
        carried = 0
        more = False
        paths = sorted(
            (path for path in _inbox_dir().glob("*.json") if path.stem.isdigit()),
            key=lambda path: int(path.stem),
        )
        for gone in set(_HEADS) - set(paths):
            del _HEADS[gone]  # 确认掉的件:记的那份一并丢
        for path in paths:
            item_id = int(path.stem)
            if item_id <= cursor:
                continue
            try:
                stat = path.stat()
                cached = _HEADS.get(path)
                if cached and cached[0] == stat.st_size and cached[1] == stat.st_mtime_ns:
                    head, has_payload, full = cached[2], cached[3], None
                else:
                    data = json.loads(path.read_text(encoding="utf-8"))
                    if not isinstance(data, dict):
                        break  # Never let cumulative ack skip an unreadable legacy item.
                    head, has_payload = _without_payload(data, item_id)
                    _HEADS[path] = (stat.st_size, stat.st_mtime_ns, head, has_payload)
                    full = data
            except (ValueError, OSError):
                break
            meta = head.get("meta")
            origin = meta.get("originProjectId") if isinstance(meta, dict) else None
            if include_image and project in (None, origin) and has_payload:
                if project is not None and carried and carried + stat.st_size > PAGE_BUDGET_BYTES:
                    more = True  # 这一件留到下一页(页里还没有带载荷的件时,单独一件再大也照发)
                    break
                if full is None:
                    try:
                        full = json.loads(path.read_text(encoding="utf-8"))
                    except (ValueError, OSError):
                        break
                    if not isinstance(full, dict):
                        break
                full["id"] = item_id
                carried += stat.st_size
                items.append(full)
            else:
                items.append(dict(head))
        listing = {"cursor": items[-1]["id"] if items else cursor, "items": items}
        if more:
            listing["more"] = True
        return listing


def ack(up_to: int = 0, *, ids: list[int] | None = None) -> int:
    if ids is not None and (not isinstance(ids, list) or any(type(item_id) is not int or not 0 < item_id <= 2 ** 53 - 1 for item_id in ids)):
        raise ValueError("回写确认 ids 必须是正安全整数列表")
    acknowledged = set(ids) if ids is not None else None
    deleted = 0
    with _LOCK:
        directory = _inbox_dir()
        # Upgrade legacy files before the last pending ID can disappear.
        _write_atomic(directory / _SEQUENCE_FILE, {"lastId": _last_id(directory)})
        for path in directory.glob("*.json"):
            if path.stem.isdigit() and (
                int(path.stem) in acknowledged if acknowledged is not None else int(path.stem) <= up_to
            ):
                path.unlink(missing_ok=True)
                deleted += 1
    return deleted
