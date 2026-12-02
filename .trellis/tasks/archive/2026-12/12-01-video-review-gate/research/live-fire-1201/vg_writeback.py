#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""投一条视频回写项到 sidecar 收件箱(= 引擎回写节点调用的同一 HTTP 正门
POST /comfy/bridge/writeback);应用自己的消费器轮询到后写盘+落待审候选+机检。
用法: python3 -I -B vg_writeback.py <token> <mp4> <storyboardId> <episodeId> <projectId> <shotTarget>
"""
import base64
import json
import sys
import time
import urllib.request

PORT = 17595


def main():
    token, mp4, storyboard_id, episode_id, project_id, shot_target = sys.argv[1:7]
    raw = open(mp4, "rb").read()
    payload = {
        "videoB64": base64.b64encode(raw).decode("ascii"),
        "client": "my-nodes",
        "shotTarget": shot_target,
        "prompt": "1201 B 役 UI 全链走查:离线已出候选经回写正门入待审(测试克隆)",
        "meta": {
            "kind": "video",
            "subfolder": f"video/漫影/{episode_id}/{storyboard_id}",
            "policy": "full",
            "originProjectId": project_id,
        },
        "ts": int(time.time() * 1000),
    }
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        f"http://127.0.0.1:{PORT}/comfy/bridge/writeback",
        data=body,
        method="POST",
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            print(resp.status, resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        print("HTTP", exc.code, exc.read().decode("utf-8", "replace"))
        sys.exit(1)


if __name__ == "__main__":
    main()
