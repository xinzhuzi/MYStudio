# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""In-memory, chapter-only reads for remote canvases paired by the local renderer."""

import hashlib
import re
import threading
from time import monotonic, time

from . import bridge_sidepanel

_LOCK = threading.Lock()
_READERS: dict[str, tuple[str, str, str, float]] = {}
_TTL = 20


def _configured(origin: str) -> bool:
    from engines.image_engine.comfyui_bridge import remote_engine_url_from_settings

    try:
        remote = remote_engine_url_from_settings()
        return bool(remote and origin and origin == remote.rstrip("/"))
    except (ValueError, OSError):
        return False


def register(payload: dict) -> bool:
    """Caller must authenticate the local renderer, not just a remote bridge client."""
    origin, project, chapter, digest = (
        payload.get(key) for key in ("origin", "originProjectId", "currentEpisodeId", "digest")
    )
    if not all(isinstance(value, str) and 0 < len(value.strip()) <= 512
               for value in (origin, project, chapter, digest)):
        return False
    if not re.fullmatch("[a-f0-9]{64}", digest) or not _configured(origin):
        return False
    with _LOCK:
        now = monotonic()
        for key, (_, _, _, deadline) in list(_READERS.items()):
            if deadline <= now:
                del _READERS[key]
        if len(_READERS) >= 8 and digest not in _READERS:
            del _READERS[min(_READERS, key=lambda key: _READERS[key][3])]
        _READERS[digest] = (origin, project, chapter, now + _TTL)
    return True


def read(origin: str, header: str) -> dict | None:
    match = re.fullmatch(r"Storyboard ([a-f0-9]{64})", header)
    if not match or not _configured(origin):
        return None
    digest = hashlib.sha256(match[1].encode("ascii")).hexdigest()
    with _LOCK:
        scope = _READERS.get(digest)
    if not scope or scope[0] != origin or scope[3] <= monotonic():
        return None
    snapshot = bridge_sidepanel.snapshot()
    if (scope[1] != snapshot.get("originProjectId") or scope[2] != snapshot.get("currentEpisodeId")
            or not 0 <= time() * 1000 - snapshot["updatedAt"] <= _TTL * 1000):
        return None
    result = {key: snapshot[key] for key in (
        "originProjectId", "currentEpisodeId", "currentEpisodeTitle", "updatedAt", "staleAfterMs",
    ) if key in snapshot}
    fields = ("id", "episodeId", "label", "imageReady", "videoReady")
    result["shots"] = [
        {key: row[key] for key in fields if key in row}
        for row in snapshot["shots"] if row.get("episodeId") == scope[2]
    ]
    return result
