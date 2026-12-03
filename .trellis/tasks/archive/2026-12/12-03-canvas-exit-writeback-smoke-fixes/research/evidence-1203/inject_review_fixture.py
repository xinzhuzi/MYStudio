#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""1203 真机验证夹具:往**冒烟克隆**里该项目的视频候选分片补两条 h3 候选(一条已驳回、一条待审),
# 用来在真机页面核「待审区驳回行显示镜号」(前档问题④)。只认冒烟克隆目录(名字格式 + 系统临时目录
# 直系子目录 + 带 KEEP_CLONE 标记),生产数据目录一律拒跑;写前留 .before-fix-fixture 备份,幂等。
# 用法: python3 -I -B inject_review_fixture.py <克隆目录>
"""
import glob
import hashlib
import json
import os
import re
import shutil
import sys
import time

NAME_RE = re.compile(r"^mystudio-project-workflow-run-[A-Za-z0-9]{6}$")
STORYBOARD_ID = "sb-chapter-001-008"  # 克隆里实查 index=8 → 页面镜号 S08


def main():
    assert len(sys.argv) == 2, __doc__
    clone = os.path.realpath(sys.argv[1])
    assert NAME_RE.match(os.path.basename(clone)), "不是冒烟克隆目录名: %s" % clone
    assert os.path.realpath(os.path.dirname(clone)) == os.path.realpath(__import__("tempfile").gettempdir()), \
        "克隆不在系统临时目录直下: %s" % clone
    assert os.path.exists(os.path.join(clone, ".mystudio-smoke-keep-clone")), "克隆没有 KEEP_CLONE 标记,拒绝"
    pids_root = os.path.join(clone, "projects", "_p")
    pids = [d for d in os.listdir(pids_root) if os.path.isdir(os.path.join(pids_root, d))]
    assert len(pids) == 1, pids
    pid = pids[0]
    store = os.path.join(clone, "projects", "_p", pid, "store", "studio-workflow")
    cands = glob.glob(store + "/video-candidates-shared-*.json")
    assert len(cands) == 1, cands
    path = cands[0]
    data = json.load(open(path, encoding="utf-8"))
    rows = data["state"]["videoCandidates"]
    assert not any(c.get("id", "").endswith("-fix") for c in rows), "夹具已注入过(幂等保护)"
    ts = int(time.time() * 1000)
    base = {"trackId": "", "provider": "h3-comfyui", "createdAt": ts}

    def make(suffix, state, human_review):
        meta = {
            "policy": "ambient",
            "originProjectId": pid,
            "storyboardId": STORYBOARD_ID,
            "contentSha256": hashlib.sha256(("fixture-" + suffix).encode()).hexdigest(),
        }
        if human_review:
            meta["humanReview"] = human_review
        return {
            "id": "h3-sb-chapter-001-008-fix-" + suffix,
            "filePath": "project-file://%s/remotion/outputs/shots/chapter-001/%s/h3/fixture_%d.mp4" % (pid, STORYBOARD_ID, ts),
            "meta": meta,
            "state": state,
            **base,
        }

    rows.append(make("rejected", "rejected", {
        "status": "rejected", "reviewedAt": ts,
        "reasons": ["真机验证夹具:驳回行应显示镜号 S08"], "checklist": {},
    }))
    rows.append(make("pending", "pending-review", None))
    shutil.copy2(path, path + ".before-fix-fixture")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    print("已注入 2 条夹具候选(镜 S08:1 条已驳回、1 条待审);备份:", os.path.basename(path) + ".before-fix-fixture")
    print("候选总数:", len(rows))


if __name__ == "__main__":
    main()
