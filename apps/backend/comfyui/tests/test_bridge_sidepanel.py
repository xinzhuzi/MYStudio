# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""业务侧栏数据面:快照推/拉/清洗/上限。"""

from __future__ import annotations

from comfyui import bridge_sidepanel


def setup_function(_):
    bridge_sidepanel.reset_for_tests()


def test_update_and_snapshot_roundtrip():
    result = bridge_sidepanel.update(
        [
            {"id": "sb-1", "label": "S01 · 开篇", "episodeId": "ep-1", "videoReady": True, "imageReady": False},
            {"id": "sb-2", "label": "", "episodeId": "ep-1"},  # 空标签回落 id
        ],
        {"currentEpisodeId": "ep-1"},
    )
    assert result["updatedAt"] > 0
    snap = bridge_sidepanel.snapshot()
    assert snap["currentEpisodeId"] == "ep-1"
    shots = snap["shots"]
    assert [shot["id"] for shot in shots] == ["sb-1", "sb-2"]
    assert shots[0]["label"] == "S01 · 开篇"
    assert shots[1]["label"] == "sb-2"
    assert shots[0]["videoReady"] is True and shots[0]["imageReady"] is False
    assert shots[1]["videoReady"] is False


def test_update_filters_bad_entries_and_caps():
    bridge_sidepanel.update([{"id": "ok", "label": "x"}, {"label": "无id"}, "junk", 3])
    assert len(bridge_sidepanel.snapshot()["shots"]) == 1
    try:
        bridge_sidepanel.update([{"id": f"s{i}", "label": "x"} for i in range(501)])
    except ValueError as exc:
        assert "500" in str(exc)
    else:
        raise AssertionError("超上限未拒")


def test_snapshot_defaults_empty():
    snap = bridge_sidepanel.snapshot()
    assert snap == {"updatedAt": 0, "staleAfterMs": 900_000, "shots": [], "currentEpisodeId": "", "queue": []}


def test_origin_project_survives_empty_shot_snapshot_and_clears_on_legacy_push():
    result = bridge_sidepanel.update([], {"originProjectId": "project-a"})
    assert result["originProjectId"] == "project-a"
    assert bridge_sidepanel.snapshot()["originProjectId"] == "project-a"
    bridge_sidepanel.update([])
    assert bridge_sidepanel.snapshot().get("originProjectId", "") == ""


def test_queue_snapshot_roundtrip_and_clean():
    """09-12 B2 队列实时快照:合法条目清洗入库回读;非法状态/越界进度剔除。"""
    bridge_sidepanel.reset_for_tests()
    bridge_sidepanel.update(
        [{"id": "s1", "label": "S01", "episodeId": "chapter-001"}],
        {
            "currentEpisodeId": "chapter-001",
            "queue": [
                {"index": 3, "status": "running", "progress": 0.45},
                {"index": 4, "status": "failed", "progress": 9},      # 进度钳 1.0
                {"index": 5, "status": "bogus", "progress": 0.5},     # 状态非法剔除
                "junk",                                                # 非法条目剔除
            ],
        },
    )
    snap = bridge_sidepanel.snapshot()
    assert snap["queue"] == [
        {"index": 3, "status": "running", "progress": 0.45},
        {"index": 4, "status": "failed", "progress": 1.0},
    ]
    # 缺省=空队列
    bridge_sidepanel.update([{"id": "s1", "label": "S01"}], {"currentEpisodeId": "chapter-001"})
    assert bridge_sidepanel.snapshot()["queue"] == []
    bridge_sidepanel.reset_for_tests()


def test_human_approved_field_roundtrip_and_default_false():
    """1125 人审硬门:humanApproved 结论位白名单透传;缺字段一律 False(未审)。"""
    bridge_sidepanel.update([
        {"id": "sb-a", "label": "S01", "humanApproved": True},
        {"id": "sb-b", "label": "S02", "humanApproved": False},
        {"id": "sb-c", "label": "S03"},  # 旧宿主不带该字段
    ])
    shots = {shot["id"]: shot for shot in bridge_sidepanel.snapshot()["shots"]}
    assert shots["sb-a"]["humanApproved"] is True
    assert shots["sb-b"]["humanApproved"] is False
    assert shots["sb-c"]["humanApproved"] is False
    bridge_sidepanel.reset_for_tests()


# ── 1128 二期 R4-反馈:lastActions 动作结果环(design §9.2.4 第 1 条) ────

def test_last_actions_roundtrip_and_clean():
    """update 带 lastActions 写入/snapshot 带出;非法条目清洗。"""
    bridge_sidepanel.update(
        [{"id": "s1", "label": "S01", "episodeId": "chapter-001"}],
        {
            "currentEpisodeId": "chapter-001",
            "lastActions": [
                {"kind": "generate-images", "ok": True, "message": "", "at": 100,
                 "originProjectId": "p1", "originEpisodeId": "chapter-001"},
                {"kind": "bogus-kind", "ok": True, "at": 101},        # kind 非白名单剔除
                {"kind": "h3-start", "ok": False, "message": "x" * 500, "at": 102,
                 "originProjectId": "p1", "originEpisodeId": "chapter-001"},  # message 截 200
                "junk",                                               # 非法条目剔除
                {"kind": "view-doc"},                                  # 缺 ok/at 仍可清洗(缺省)
            ],
        },
    )
    snap = bridge_sidepanel.snapshot()
    assert [entry["kind"] for entry in snap["lastActions"]] == ["generate-images", "h3-start", "view-doc"]
    first = snap["lastActions"][0]
    assert first == {"kind": "generate-images", "ok": True, "message": "",
                     "at": 100, "originProjectId": "p1", "originEpisodeId": "chapter-001"}
    assert snap["lastActions"][1]["ok"] is False
    assert len(snap["lastActions"][1]["message"]) == 200
    assert snap["lastActions"][2]["ok"] is False and snap["lastActions"][2]["at"] == 0
    # 缺省=不带 lastActions(旧宿主零改;字段原样带出语义与 originProjectId 同款)
    bridge_sidepanel.update([{"id": "s1", "label": "S01"}], {"currentEpisodeId": "chapter-001"})
    assert "lastActions" not in bridge_sidepanel.snapshot()
    bridge_sidepanel.reset_for_tests()


def test_last_actions_fifo_cap_20():
    """环容 20 条 FIFO:超容截最旧,保最新 20 条。"""
    entries = [
        {"kind": "generate-images", "ok": bool(i % 2), "message": f"m{i}", "at": 1000 + i,
         "originProjectId": "p1", "originEpisodeId": "chapter-001"}
        for i in range(25)
    ]
    bridge_sidepanel.update([{"id": "s1", "label": "S01"}], {"lastActions": entries})
    kept = bridge_sidepanel.snapshot()["lastActions"]
    assert len(kept) == 20
    assert [entry["at"] for entry in kept] == [1005 + i for i in range(20)]  # 最旧 5 条被截


def test_last_actions_do_not_touch_queue_semantics():
    """queue 字段语义零改:lastActions 在场时 queue 照常清洗/带出。"""
    bridge_sidepanel.update(
        [{"id": "s1", "label": "S01"}],
        {
            "queue": [
                {"index": 3, "status": "running", "progress": 0.45},
                {"index": 5, "status": "bogus", "progress": 0.5},
            ],
            "lastActions": [{"kind": "generate-videos", "ok": True, "message": "", "at": 7,
                             "originProjectId": "p1", "originEpisodeId": "chapter-001"}],
        },
    )
    snap = bridge_sidepanel.snapshot()
    assert snap["queue"] == [{"index": 3, "status": "running", "progress": 0.45}]
    assert [entry["kind"] for entry in snap["lastActions"]] == ["generate-videos"]
    bridge_sidepanel.reset_for_tests()


def test_last_actions_keep_note_as_correlation_key():
    """F-2(1202 晚整改):动作结果环项带对号键 note(=动作 note,如 T2 人审/T3 文档保存的
    暂存 saveId)——画布侧据此把回执对回自己那一次提交(连审两镜不再把前一次回执当自己的)。
    缺 note 的旧宿主零改:键不出现(环项形状与此前逐键相同)。"""
    bridge_sidepanel.update([], {"lastActions": [
        {"kind": "storyboard-review", "ok": True, "message": "", "at": 100, "note": "a" * 32},
        {"kind": "stage-doc-save", "ok": False, "message": "审计不过", "at": 101, "note": "b" * 32},
        {"kind": "view-doc", "ok": True, "at": 102},                      # 旧宿主不带 note
        {"kind": "edit-doc", "ok": True, "at": 103, "note": "x" * 500},   # 截 200
        {"kind": "view-doc", "ok": True, "at": 104, "note": 7},           # 非串=不带
        {"kind": "view-doc", "ok": True, "at": 105, "note": ""},          # 空串=不带
    ]})
    kept = bridge_sidepanel.snapshot()["lastActions"]
    assert kept[0]["note"] == "a" * 32
    assert kept[1]["note"] == "b" * 32
    assert "note" not in kept[2]
    assert kept[3]["note"] == "x" * 200
    assert "note" not in kept[4] and "note" not in kept[5]
    bridge_sidepanel.reset_for_tests()
