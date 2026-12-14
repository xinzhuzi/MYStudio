# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""业务侧栏数据面:快照推/拉/清洗/上限。"""

from __future__ import annotations

import json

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


# ── 1210 第五期第二段:章节音频面板现态块(audio)与分镜行的三个音频字段 ──────────
# 传递通道=同端点同节奏只加键:宿主 5 秒 tick 的快照推送多带 payload.audio(面板现态)与
# 每行的 voiceBound / sfxBound / queueAction(单镜详情音频区),本件清洗后存、snapshot() 带出。
# 缺省不带 audio(旧宿主零改,既有键的形状不变;缺省形状见 test_snapshot_defaults_empty);
# 不带 audio 的推送把旧值清掉(整体替换,同 lastActions)。清洗=只留详设 §3.6 第 4 步列的键
# + 类型(类型不对的键丢弃,不补零值)+ 上限(字符串截 256、bindings 至多 4 条、
# batch.candidates 至多 8 条、cover.assets 至多 200 条、score.abcText 至多 65,536 字、整块
# 序列化超 256 KiB 丢弃)。画布不经手路径:表外的 source / filePath / url 不进快照。

_AUDIO_LYRICS_IRON = "[intro]\n[verse]\n[chorus]\n[bridge]\n[outro]"


def _audio_block(**overrides):
    """一份合法的 audio 块(键照详设 §3.6 第 4 步;defaults 两个串的长度同真值 110 与 41)。"""
    block = {
        "manifestReady": True,
        "revision": 3,
        "status": "已加载",
        "error": None,
        "busy": False,
        "bindings": [{
            "role": "bgm",
            "bindingId": "bind-1",
            "sourceDurationUs": 180_000_000,
            "sourceStartUs": 0,
            "chapterStartUs": 0,
            "durationUs": 180_000_000,
            "volume": 0.8,
            "fadeInUs": 2_000_000,
            "fadeOutUs": 2_000_000,
            "envelopeGain": 0.9,
            "ducking": {"enabled": True, "reductionDb": -18, "attackUs": 250_000, "releaseUs": 400_000},
        }],
        "generating": None,
        "batch": {"phase": "selecting", "total": 2, "done": 2, "candidates": [
            {"index": 0, "filename": "bgm-42.flac", "durationSeconds": 183.2, "seed": 42},
            {"index": 1, "filename": "bgm-43.flac", "durationSeconds": None, "seed": 43},
        ]},
        "score": {"phase": "idle", "abcText": None, "error": None},
        "cover": {"phase": "ready", "assets": [{"id": "asset-1", "name": "参考曲.mp3"}],
                  "selectedAssetId": "asset-1", "error": None},
        "defaults": {"style": "国风" * 55, "lyrics": _AUDIO_LYRICS_IRON},
    }
    block.update(overrides)
    return block


def test_audio_block_and_shot_audio_fields_roundtrip():
    """推送带一份合法 audio 与行内三字段:回读带出且清洗过(300 字的串截 256、9 条候选只留 8、
    queueAction 闭集外的丢弃);合法部分逐键原样(含 defaults);宿主没给的字段不带键(画布读作
    未知态),既有键的形状不变。"""
    candidates = [{"index": index, "filename": f"bgm-{42 + index}.flac", "durationSeconds": 180.0 + index,
                   "seed": 42 + index} for index in range(9)]
    block = _audio_block(status="状" * 300,
                         batch={"phase": "selecting", "total": 9, "done": 9, "candidates": candidates})
    result = bridge_sidepanel.update(
        [
            {"id": "sb-1", "label": "S01", "voiceBound": True, "sfxBound": False, "queueAction": "retry"},
            {"id": "sb-2", "label": "S02", "voiceBound": False, "sfxBound": True, "queueAction": "cancel"},
            {"id": "sb-3", "label": "S03", "voiceBound": True, "sfxBound": True, "queueAction": "bogus"},
            {"id": "sb-4", "label": "S04"},  # 宿主没挂取数回调:三个键都不带
        ],
        {"currentEpisodeId": "chapter-001", "audio": block},
    )
    snap = bridge_sidepanel.snapshot()
    audio = snap["audio"]
    assert len(audio["status"]) == 256 and audio["status"] == "状" * 256      # 字符串截 256
    assert len(audio["batch"]["candidates"]) == 8                              # 候选至多 8 条(保前 8)
    assert [entry["seed"] for entry in audio["batch"]["candidates"]] == list(range(42, 50))
    expected = _audio_block(status="状" * 256,
                            batch={"phase": "selecting", "total": 9, "done": 9, "candidates": candidates[:8]})
    assert audio == expected                                                 # 其余合法部分逐键原样(含 defaults)
    assert audio["defaults"] == {"style": "国风" * 55, "lyrics": _AUDIO_LYRICS_IRON}
    shots = {shot["id"]: shot for shot in snap["shots"]}
    assert shots["sb-1"]["voiceBound"] is True and shots["sb-1"]["sfxBound"] is False
    assert shots["sb-1"]["queueAction"] == "retry"
    assert shots["sb-2"]["voiceBound"] is False and shots["sb-2"]["sfxBound"] is True
    assert shots["sb-2"]["queueAction"] == "cancel"
    assert shots["sb-3"]["voiceBound"] is True and "queueAction" not in shots["sb-3"]   # 闭集外的丢弃
    # 既有键的形状不变:没带新字段的行与此前逐键相同;带了的只多出给的键
    assert set(shots["sb-4"]) == {"id", "label", "episodeId", "videoReady", "imageReady", "humanApproved"}
    assert set(shots["sb-3"]) == {"id", "label", "episodeId", "videoReady", "imageReady",
                                  "humanApproved", "voiceBound", "sfxBound"}
    assert {shot["id"]: shot for shot in result["shots"]} == shots          # 回包里的行=回读到的行
    bridge_sidepanel.reset_for_tests()


def test_audio_block_absent_by_default_and_cleared_by_legacy_push():
    """缺省回读不带 audio;先带 audio 推一次、再不带地推一次(旧宿主/没挂取数回调的宿主),
    回读不带——整体替换,同 lastActions。类型不对的 audio(不是对象)同样无值,不留上一拍的。"""
    assert "audio" not in bridge_sidepanel.snapshot()
    bridge_sidepanel.update([], {"audio": _audio_block()})
    assert bridge_sidepanel.snapshot()["audio"] == _audio_block()
    bridge_sidepanel.update([{"id": "sb-1", "label": "S01"}], {"currentEpisodeId": "chapter-001"})
    snap = bridge_sidepanel.snapshot()
    assert "audio" not in snap
    assert snap["currentEpisodeId"] == "chapter-001"                            # 同一拍的其余键照常
    for bad in ("junk", 7, [{"manifestReady": True}]):
        bridge_sidepanel.update([], {"audio": _audio_block()})
        bridge_sidepanel.update([], {"audio": bad})
        assert "audio" not in bridge_sidepanel.snapshot()
    bridge_sidepanel.update([], {"audio": _audio_block()})
    bridge_sidepanel.reset_for_tests()
    assert "audio" not in bridge_sidepanel.snapshot()
    bridge_sidepanel.reset_for_tests()


def test_audio_block_oversize_dropped():
    """整块序列化超 256 KiB:整块丢弃(回读不带 audio),不是截一段存下;同一块少一些资产
    (线下、条数与串长都各在上限内)照常带出——丢的原因是超限,不是这块本身不合法。"""
    def cover_block(count: int) -> dict:
        # 每条资产 id、name 各 256 个汉字(UTF-8 每个 3 字节):200 条约 300 KiB、120 条约 180 KiB
        assets = [{"id": "曲" * 256, "name": "名" * 256}] * count
        return _audio_block(cover={"phase": "ready", "assets": assets, "selectedAssetId": None, "error": None})

    light, heavy = cover_block(120), cover_block(200)
    assert len(json.dumps(light, ensure_ascii=False).encode("utf-8")) < 256 * 1024
    assert len(json.dumps(heavy, ensure_ascii=False).encode("utf-8")) > 256 * 1024
    bridge_sidepanel.update([], {"audio": light})
    assert len(bridge_sidepanel.snapshot()["audio"]["cover"]["assets"]) == 120  # 线下:整块带出
    bridge_sidepanel.update([], {"audio": heavy})
    assert "audio" not in bridge_sidepanel.snapshot()                           # 超限:整块丢
    bridge_sidepanel.reset_for_tests()


def test_audio_block_drops_mistyped_and_unlisted_keys():
    """类型不对的键丢弃、其余照带(不补零值);表外的键不进快照——含路径键 source / filePath /
    url(画布不经手路径)。U-5B-9:defaults 两个串照「字符串截 256」清洗,类型不对的丢弃。"""
    base = _audio_block()
    block = _audio_block(
        manifestReady="yes",                         # 非布尔 → 丢弃
        revision="3",                                # 非数 → 丢弃
        error=7,                                     # 非「串或空」 → 丢弃
        bindings=[{**base["bindings"][0], "source": {"relativePath": "media/audio/x.mp3"}},
                  "junk",
                  {"role": "ambience"}],             # 部分键合法:只留合法的
        generating={"mode": "batch", "message": "抽卡 2/4", "progress": 55},
        batch="junk",                                # 非对象 → 丢弃
        defaults={"style": "风" * 300, "lyrics": 7},
        unexpected={"nested": [1, 2, 3]},
    )
    bridge_sidepanel.update([], {"audio": block})
    assert bridge_sidepanel.snapshot()["audio"] == {
        "status": "已加载",
        "busy": False,
        "bindings": [base["bindings"][0], {"role": "ambience"}],
        "generating": {"mode": "batch", "message": "抽卡 2/4"},
        "score": base["score"],
        "cover": base["cover"],
        "defaults": {"style": "风" * 256},
    }
    bridge_sidepanel.update([], {"audio": _audio_block(
        batch={"phase": "selecting", "total": 1, "done": 1, "candidates": [
            {"index": 0, "filename": "bgm-42.flac", "durationSeconds": 183.2, "seed": 42,
             "filePath": "/proj/media/audio/bgm-42.flac", "url": "asset-file://x"}]},
        cover={"phase": "ready", "assets": [{"id": "asset-1", "name": "参考曲.mp3",
                                             "url": "asset-file://y", "filename": "y.mp3"}],
               "selectedAssetId": "asset-1", "error": None,
               "result": {"filePath": "/proj/a.flac", "url": None}},
    )})
    audio = bridge_sidepanel.snapshot()["audio"]
    assert audio["batch"]["candidates"] == [{"index": 0, "filename": "bgm-42.flac",
                                             "durationSeconds": 183.2, "seed": 42}]
    assert audio["cover"] == {"phase": "ready", "assets": [{"id": "asset-1", "name": "参考曲.mp3"}],
                              "selectedAssetId": "asset-1", "error": None}
    bridge_sidepanel.reset_for_tests()


def test_audio_block_caps_bindings_assets_and_abc_text():
    """bindings 至多 4 条、cover.assets 至多 200 条、score.abcText 至多 65,536 字(都保前段)。"""
    base = _audio_block()
    bridge_sidepanel.update([], {"audio": _audio_block(
        bindings=[{**base["bindings"][0], "bindingId": f"bind-{index}"} for index in range(5)],
        score={"phase": "editing", "abcText": "X" * (65_536 + 1), "error": None},
        cover={"phase": "ready",
               "assets": [{"id": f"asset-{index}", "name": "参考曲.mp3"} for index in range(201)],
               "selectedAssetId": None, "error": None},
    )})
    audio = bridge_sidepanel.snapshot()["audio"]
    assert [entry["bindingId"] for entry in audio["bindings"]] == [f"bind-{index}" for index in range(4)]
    assert len(audio["cover"]["assets"]) == 200
    assert audio["cover"]["assets"][-1]["id"] == "asset-199"
    assert len(audio["score"]["abcText"]) == 65_536 and audio["score"]["phase"] == "editing"
    bridge_sidepanel.reset_for_tests()


def test_audio_block_drops_hollow_and_non_object_entries():
    """条目不是对象的丢弃;条目里一个合法键都不剩的也丢弃(不给画布出空卡);audio 是空对象
    或清洗后一个键不剩=无值(回读不带)。"""
    base = _audio_block()
    candidate = base["batch"]["candidates"][0]
    bridge_sidepanel.update([], {"audio": _audio_block(
        bindings=[{}, "junk", 3, base["bindings"][0]],
        batch={"phase": "selecting", "total": 1, "done": 1, "candidates": ["junk", {"filename": 7}, candidate]},
    )})
    audio = bridge_sidepanel.snapshot()["audio"]
    assert audio["bindings"] == [base["bindings"][0]]
    assert audio["batch"]["candidates"] == [candidate]
    for hollow in ({}, {"manifestReady": "yes", "unexpected": 1}):
        bridge_sidepanel.update([], {"audio": _audio_block()})
        bridge_sidepanel.update([], {"audio": hollow})
        assert "audio" not in bridge_sidepanel.snapshot()
    bridge_sidepanel.reset_for_tests()


def test_audio_block_nullable_fields_and_generating_roundtrip():
    """可空字段原样(revision/error/selectedAssetId/abcText/durationSeconds 的空值照带);
    generating 在途时带 {mode, message},错误串带出。"""
    block = _audio_block(
        revision=None,
        error="章清单读取失败",
        generating={"mode": "score", "message": "出谱中…"},
        score={"phase": "error", "abcText": None, "error": "引擎超时"},
        cover={"phase": "generating", "assets": [], "selectedAssetId": None, "error": None},
    )
    bridge_sidepanel.update([], {"audio": block})
    assert bridge_sidepanel.snapshot()["audio"] == block
    bridge_sidepanel.reset_for_tests()


def test_last_actions_keep_audio_entry_kinds():
    """回执环的 kind 白名单同 ALLOWED_KINDS:新十种的回执入环带出(画布据此知道宿主接没接下),
    note(暂存 saveId)原样带;相近但没收录的 kind 照旧剔除。"""
    kinds = (
        "chapter-audio-import", "chapter-audio-generate", "chapter-audio-bind-batch",
        "chapter-audio-update", "chapter-audio-discard-batch", "chapter-audio-refresh-assets",
        "shot-sfx-import", "shot-sfx-generate", "shot-queue-retry", "shot-queue-cancel",
    )
    entries = [{"kind": kind, "ok": True, "message": "", "at": 100 + index,
                "originProjectId": "p1", "originEpisodeId": "chapter-001",
                "note": "a" * 32 if kind.endswith("-generate") else ""}
               for index, kind in enumerate(kinds)]
    entries.append({"kind": "chapter-audio", "ok": True, "at": 200})  # 相近但未收录:剔除
    bridge_sidepanel.update([], {"lastActions": entries})
    kept = bridge_sidepanel.snapshot()["lastActions"]
    assert [entry["kind"] for entry in kept] == list(kinds)
    assert kept[1]["note"] == "a" * 32 and "note" not in kept[0]
    bridge_sidepanel.reset_for_tests()


def test_episode_title_roundtrip_clean_and_cap():
    """1214(1204 详设 X2):当前章章名(画布侧栏章节徽章显示章名)——只认字符串、去首尾空白、
    截 64 字(同 currentEpisodeId 的上限);有值才带键(同 originProjectId/lastActions 的约定);
    不带键或清洗后为空的推送把上一拍的清掉(章名跟着同一拍的代号走,不给下一章挂上一章的名字)。"""
    result = bridge_sidepanel.update([], {"currentEpisodeId": "chapter-001", "currentEpisodeTitle": "  第一章 雨夜  "})
    assert result["currentEpisodeTitle"] == "第一章 雨夜"                      # POST 回包
    assert bridge_sidepanel.snapshot()["currentEpisodeTitle"] == "第一章 雨夜"  # GET 回包
    # 截 64 字
    bridge_sidepanel.update([], {"currentEpisodeId": "chapter-001", "currentEpisodeTitle": "章" * 80})
    assert bridge_sidepanel.snapshot()["currentEpisodeTitle"] == "章" * 64
    # 不是字符串 / 纯空白:不带键,且把上一拍的章名清掉
    for bad in (123, True, None, ["第一章 雨夜"], {"title": "第一章 雨夜"}, "   "):
        bridge_sidepanel.update([], {"currentEpisodeId": "chapter-001", "currentEpisodeTitle": bad})
        assert "currentEpisodeTitle" not in bridge_sidepanel.snapshot(), bad
    # 换章后的推送不带章名(旧宿主):新代号照常,不沿用上一章的章名
    bridge_sidepanel.update([], {"currentEpisodeId": "chapter-001", "currentEpisodeTitle": "第一章 雨夜"})
    bridge_sidepanel.update([], {"currentEpisodeId": "chapter-002"})
    snap = bridge_sidepanel.snapshot()
    assert snap["currentEpisodeId"] == "chapter-002" and "currentEpisodeTitle" not in snap
    # reset 同步清
    bridge_sidepanel.update([], {"currentEpisodeId": "chapter-001", "currentEpisodeTitle": "第一章 雨夜"})
    bridge_sidepanel.reset_for_tests()
    assert "currentEpisodeTitle" not in bridge_sidepanel.snapshot()
