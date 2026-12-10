# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
"""制作动作通道测试:提交/去重/游标/ack/上限。"""

from __future__ import annotations

import importlib
import json
import re

import pytest

from comfyui import bridge_actions


def setup_function(_):
    bridge_actions.reset_for_tests()


def test_stale_epoch_ack_cannot_delete_restarted_queue():
    bridge_actions.submit("view-doc", origin_project_id="project-a", origin_episode_id="episode-1")
    old_queue = bridge_actions.list_since(0)["queueId"]
    importlib.reload(bridge_actions)
    new_item = bridge_actions.submit("view-doc", origin_project_id="project-a", origin_episode_id="episode-1")
    new_queue = bridge_actions.list_since(0)["queueId"]
    assert new_queue != old_queue
    assert bridge_actions.ack(new_item["id"], old_queue, ids=[new_item["id"]]) == 0
    assert len(bridge_actions.list_since(0)["items"]) == 1


def test_exact_ack_retains_other_project_and_requires_epoch_and_ids():
    first = bridge_actions.submit("generate-images", origin_project_id="project-a", origin_episode_id="episode-1")
    second = bridge_actions.submit("generate-images", origin_project_id="project-b", origin_episode_id="episode-1")
    listing = bridge_actions.list_since(0)
    assert second["duplicate"] is False
    assert [item["originProjectId"] for item in listing["items"]] == ["project-a", "project-b"]
    assert bridge_actions.ack(second["id"]) == 0
    assert bridge_actions.ack(second["id"], listing["queueId"]) == 0
    assert bridge_actions.ack(second["id"], listing["queueId"], ids=[second["id"]]) == 1
    assert [item["id"] for item in bridge_actions.list_since(0)["items"]] == [first["id"]]


@pytest.mark.parametrize("origin", [None, "", " ", 17])
def test_submit_rejects_missing_or_invalid_origin(origin):
    with pytest.raises(ValueError, match="来源项目"):
        bridge_actions.submit("generate-images", origin_project_id=origin)
    assert bridge_actions.list_since(0)["items"] == []


@pytest.mark.parametrize("ids", [[True], [0], [-1], [1.5], ["1"], "1", [1, None], [2 ** 53]])
def test_invalid_action_ack_does_not_delete_any_item(ids):
    item = bridge_actions.submit("view-doc", origin_project_id="project-a", origin_episode_id="episode-1")
    listing = bridge_actions.list_since(0)
    with pytest.raises(ValueError, match="确认"):
        bridge_actions.ack(queue_id=listing["queueId"], ids=ids)
    assert bridge_actions.list_since(0)["items"][0]["id"] == item["id"]


def test_dedup_update_is_confined_to_exact_project_origin():
    first = bridge_actions.submit("generate-images", "a", origin_project_id="project-a", origin_episode_id="episode-1")
    second = bridge_actions.submit("generate-images", "b", origin_project_id="project-b", origin_episode_id="episode-1")
    updated = bridge_actions.submit("generate-images", "updated a", origin_project_id="project-a", origin_episode_id="episode-1")
    assert updated["id"] == first["id"]
    assert updated["duplicate"] is True
    assert [(entry["id"], entry["note"]) for entry in bridge_actions.list_since(0)["items"]] == [
        (first["id"], "updated a"), (second["id"], "b"),
    ]


def test_same_project_different_episodes_keep_independent_actions():
    first = bridge_actions.submit("generate-images", "first", origin_project_id="project-a", origin_episode_id="episode-1")
    second = bridge_actions.submit("generate-images", "second", origin_project_id="project-a", origin_episode_id="episode-2")
    updated = bridge_actions.submit("generate-images", "new first", origin_project_id="project-a", origin_episode_id="episode-1")
    assert second["duplicate"] is False
    assert updated["id"] == first["id"]
    assert [(item["originEpisodeId"], item["note"]) for item in bridge_actions.list_since(0)["items"]] == [
        ("episode-1", "new first"), ("episode-2", "second"),
    ]


@pytest.mark.parametrize("episode", [None, "", " ", 17])
def test_submit_rejects_missing_or_invalid_episode(episode):
    with pytest.raises(ValueError, match="来源章节"):
        bridge_actions.submit("generate-images", origin_project_id="project-a", origin_episode_id=episode)
    assert bridge_actions.list_since(0)["items"] == []


def test_submit_roundtrip_and_ack():
    first = bridge_actions.submit("generate-images", origin_project_id="project-a", origin_episode_id="episode-1")
    second = bridge_actions.submit("generate-videos", origin_project_id="project-a", origin_episode_id="episode-1")
    assert first["duplicate"] is False and second["duplicate"] is False
    listed = bridge_actions.list_since(0)
    assert [item["kind"] for item in listed["items"]] == ["generate-images", "generate-videos"]
    # 游标只取增量
    assert bridge_actions.list_since(first["id"])["items"][0]["kind"] == "generate-videos"
    # ack 清理
    deleted = bridge_actions.ack(second["id"], listed["queueId"], ids=[first["id"], second["id"]])
    assert deleted == 2
    assert bridge_actions.list_since(0)["items"] == []


def test_submit_dedupes_same_kind():
    bridge_actions.submit("generate-images", origin_project_id="project-a", origin_episode_id="episode-1")
    again = bridge_actions.submit("generate-images", origin_project_id="project-a", origin_episode_id="episode-1")
    assert again["duplicate"] is True
    assert len(bridge_actions.list_since(0)["items"]) == 1


@pytest.mark.parametrize("kind", ["generate-director-plan", "generate-storyboard-table"])
def test_submit_dedupes_paid_kinds_before_ack(kind):
    """1206 R-A 付费动作防连点(时刻甲):两个付费 kind 不在去重豁免集里——同 kind 同项目
    同章的第二下落在宿主取走第一下之前时,桥服务去重(双花钱的防线之一,只钉不回退)。"""
    try:
        first = bridge_actions.submit(kind, origin_project_id="project-a", origin_episode_id="episode-1")
        second = bridge_actions.submit(kind, origin_project_id="project-a", origin_episode_id="episode-1")
        assert first["duplicate"] is False
        assert second["duplicate"] is True
        assert second["id"] == first["id"]
        assert len(bridge_actions.list_since(0)["items"]) == 1
    finally:
        bridge_actions.reset_for_tests()


def test_full_queue_rejection_does_not_enqueue_or_consume_id():
    for index in range(bridge_actions.CAP):
        bridge_actions.submit("view-doc", str(index), origin_project_id="project-a", origin_episode_id="episode-1")
    before = bridge_actions.list_since(0)
    for _ in range(3):
        with pytest.raises(ValueError, match="上限"):
            bridge_actions.submit("edit-doc", "rejected", origin_project_id="project-a", origin_episode_id="episode-1")
    assert bridge_actions.list_since(0) == before
    bridge_actions.ack(queue_id=before["queueId"], ids=[item["id"] for item in before["items"]])
    assert bridge_actions.submit("edit-doc", origin_project_id="project-a", origin_episode_id="episode-1")["id"] == bridge_actions.CAP + 1


def test_full_queue_still_allows_updating_duplicate():
    original = bridge_actions.submit("generate-images", "old", origin_project_id="project-a", origin_episode_id="episode-1")
    for index in range(bridge_actions.CAP - 1):
        bridge_actions.submit("view-doc", str(index), origin_project_id="project-a", origin_episode_id="episode-1")
    result = bridge_actions.submit("generate-images", "new", origin_project_id="project-a", origin_episode_id="episode-1")
    assert result == {"id": original["id"], "kind": "generate-images", "duplicate": True}
    assert bridge_actions.list_since(0)["items"][0]["note"] == "new"
    assert len(bridge_actions.list_since(0)["items"]) == bridge_actions.CAP


def test_doc_kinds_exempt_from_dedupe():
    """09-13 用户裁定:全文/编辑=幂等 UI 开合,逐击送达(同 kind 不同节点常态)。"""
    bridge_actions.reset_for_tests()
    first = bridge_actions.submit("view-doc", "script", origin_project_id="project-a", origin_episode_id="episode-1")
    second = bridge_actions.submit("view-doc", "storyboardTable", origin_project_id="project-a", origin_episode_id="episode-1")
    third = bridge_actions.submit("edit-doc", "script", origin_project_id="project-a", origin_episode_id="episode-1")
    assert first["duplicate"] is False
    assert second["duplicate"] is False and second["id"] != first["id"]
    assert third["duplicate"] is False and third["id"] not in (first["id"], second["id"])
    items = bridge_actions.list_since(0)["items"]
    assert [(i["kind"], i.get("note")) for i in items] == [
        ("view-doc", "script"),
        ("view-doc", "storyboardTable"),
        ("edit-doc", "script"),
    ]


def test_shot_video_kinds_are_exempt_from_dedupe():
    first = bridge_actions.submit("open-shot-video", "shot-a", origin_project_id="project-a", origin_episode_id="episode-1")
    second = bridge_actions.submit("open-shot-video", "shot-b", origin_project_id="project-a", origin_episode_id="episode-1")
    assert first["duplicate"] is False
    assert second["duplicate"] is False
    assert [item.get("note") for item in bridge_actions.list_since(0)["items"]] == ["shot-a", "shot-b"]


def test_submit_rejects_unknown_kind():
    try:
        bridge_actions.submit("format-disk")
    except ValueError as exc:
        assert "未知动作类型" in str(exc)
    else:
        raise AssertionError("未知动作未拒")


def test_panel_migration_kinds_allowed():
    """1120 分镜面板退役迁引擎:面板批量/单镜动作全量收编为桥 kind。"""
    for kind in (
        "generate-images-force",
        "generate-images-stop",
        "h3-start",
        "h3-stop",
        "h3-import-orphans",
        "h3-archive-backfill",
        "open-final-video",
        "daoyan-import",
        "chapter-pipeline-start",
        "auto-bind-assets",
        "generate-shot-image",
        "open-shot-image",
        "keyframe-extract",
        "compare-frames",
        "compare-video",
        "set-audio-mix",
    ):
        result = bridge_actions.submit(kind, origin_project_id="project-a", origin_episode_id="episode-1")
        assert result["duplicate"] is False
    kinds = {item["kind"] for item in bridge_actions.list_since(0)["items"]}
    assert kinds >= {
        "generate-images-force", "generate-images-stop", "h3-start", "h3-stop",
        "h3-import-orphans", "h3-archive-backfill", "open-final-video", "daoyan-import",
        "chapter-pipeline-start", "auto-bind-assets", "generate-shot-image", "open-shot-image",
        "keyframe-extract", "compare-frames", "compare-video", "set-audio-mix",
    }


def test_panel_migration_kinds_still_reject_unknown_variants():
    """白名单是精确匹配:相近但未收录的 kind 仍拒(防猜测放行)。"""
    for kind in ("generate-images-all", "h3", "open-shot", "auto-bind"):
        with pytest.raises(ValueError, match="未知动作类型"):
            bridge_actions.submit(kind, origin_project_id="project-a", origin_episode_id="episode-1")


def test_stop_and_batch_kinds_dedupe_by_kind():
    """停止/发车/写值类不豁免:同类在途重提=去重(防连点)。"""
    bridge_actions.submit("generate-images-stop", origin_project_id="project-a", origin_episode_id="episode-1")
    again = bridge_actions.submit("generate-images-stop", origin_project_id="project-a", origin_episode_id="episode-1")
    assert again["duplicate"] is True
    assert len(bridge_actions.list_since(0)["items"]) == 1


def test_shot_open_and_compare_kinds_exempt_from_dedupe():
    """单镜 UI 开合类(open-shot-image/compare-*):同 kind 不同镜逐击送达。"""
    first = bridge_actions.submit("open-shot-image", "shot-a", origin_project_id="project-a", origin_episode_id="episode-1")
    second = bridge_actions.submit("open-shot-image", "shot-b", origin_project_id="project-a", origin_episode_id="episode-1")
    third = bridge_actions.submit("compare-frames", "shot-a", origin_project_id="project-a", origin_episode_id="episode-1")
    fourth = bridge_actions.submit("compare-video", "shot-a", origin_project_id="project-a", origin_episode_id="episode-1")
    assert first["duplicate"] is False and second["duplicate"] is False
    assert second["id"] != first["id"]
    assert third["duplicate"] is False and fourth["duplicate"] is False
    assert [item.get("note") for item in bridge_actions.list_since(0)["items"]] == ["shot-a", "shot-b", "shot-a", "shot-a"]


def test_set_audio_mix_and_keyframe_extract_dedupe_by_kind():
    """混音/截帧写值类:同 kind 在途重提=note 更新胜出(最新意图)。"""
    bridge_actions.submit("set-audio-mix", "shot-a|voice", origin_project_id="project-a", origin_episode_id="episode-1")
    updated = bridge_actions.submit("set-audio-mix", "shot-a|dual", origin_project_id="project-a", origin_episode_id="episode-1")
    assert updated["duplicate"] is True
    assert bridge_actions.list_since(0)["items"][0]["note"] == "shot-a|dual"
    keyframe = bridge_actions.submit("keyframe-extract", "shot-a|manual", origin_project_id="project-a", origin_episode_id="episode-1")
    assert keyframe["duplicate"] is False
    keyframe_again = bridge_actions.submit("keyframe-extract", "shot-a|auto:6", origin_project_id="project-a", origin_episode_id="episode-1")
    assert keyframe_again["duplicate"] is True
    assert bridge_actions.list_since(0)["items"][1]["note"] == "shot-a|auto:6"


def test_set_h3_audio_ref_drive_keeps_latest_intent_in_flight():
    first = bridge_actions.submit(
        "set-h3-audio-ref-drive", "1",
        origin_project_id="project-a", origin_episode_id="episode-1",
    )
    updated = bridge_actions.submit(
        "set-h3-audio-ref-drive", "0",
        origin_project_id="project-a", origin_episode_id="episode-1",
    )
    assert first["duplicate"] is False
    assert updated["duplicate"] is True
    assert updated["id"] == first["id"]
    items = bridge_actions.list_since(0)["items"]
    assert len(items) == 1
    assert items[0]["note"] == "0"


def test_set_h3_prompt_extend_keeps_latest_intent_in_flight():
    """1207 提示词扩写开关:与音频参考同款——放行,且在途只留最后一次意图。"""
    first = bridge_actions.submit(
        "set-h3-prompt-extend", "1",
        origin_project_id="project-a", origin_episode_id="episode-1",
    )
    updated = bridge_actions.submit(
        "set-h3-prompt-extend", "0",
        origin_project_id="project-a", origin_episode_id="episode-1",
    )
    assert first["duplicate"] is False
    assert updated["duplicate"] is True
    assert updated["id"] == first["id"]
    items = [item for item in bridge_actions.list_since(0)["items"] if item["kind"] == "set-h3-prompt-extend"]
    assert [item["note"] for item in items] == ["0"]


def test_stage_node_action_kinds_allowed():
    """09-12 功能完备:老画布环节动作全量收编(节点按钮→宿主老派发器)。"""
    for kind in (
        "generate-images",
        "generate-videos",
        "generate-director-plan",
        "generate-storyboard-table",
        "rebuild-workbench-tracks",
        "open-shot-video",
    ):
        result = bridge_actions.submit(kind, origin_project_id="project-a", origin_episode_id="episode-1")
        assert result["duplicate"] is False
    kinds = [item["kind"] for item in bridge_actions.list_since(0)["items"]]
    assert set(kinds) >= {
        "generate-images",
        "generate-videos",
        "generate-director-plan",
        "generate-storyboard-table",
        "rebuild-workbench-tracks",
        "open-shot-video",
    }


def test_legacy_enqueue_remotion_shots_allowed():
    """1121 bug2 存量兜底:旧注入画布仍发老画布派发 kind enqueue-remotion-shots
    (宿主 ComfyCanvasStudio 归一到 onGenerateVideos,与 generate-videos 同钩)——
    白名单收录使其提交腿不再被拒;去重语义同发车类(防连点,不豁免)。"""
    result = bridge_actions.submit("enqueue-remotion-shots", origin_project_id="project-a", origin_episode_id="episode-1")
    assert result["duplicate"] is False
    again = bridge_actions.submit("enqueue-remotion-shots", origin_project_id="project-a", origin_episode_id="episode-1")
    assert again["duplicate"] is True
    assert len(bridge_actions.list_since(0)["items"]) == 1


def test_note_roundtrip_and_dedup_update():
    """09-12 B1 补充要求:note 随动作入队/回读;同类在途重提=note 更新胜出。"""
    bridge_actions.reset_for_tests()
    reply = bridge_actions.submit("generate-director-plan", "  多加两个反派伏笔  ", origin_project_id="project-a", origin_episode_id="episode-1")
    assert reply["duplicate"] is False
    listed = bridge_actions.list_since(0)["items"]
    assert listed[0]["note"] == "多加两个反派伏笔"
    # 同类在途 + 新 note → duplicate 但 note 更新
    bridge_actions.submit("generate-director-plan", "改成三个伏笔", origin_project_id="project-a", origin_episode_id="episode-1")
    listed = bridge_actions.list_since(0)["items"]
    assert len(listed) == 1
    assert listed[0]["note"] == "改成三个伏笔"
    # 无 note 提交不带 note 键(消费侧 userInstruction 回落空串)
    bridge_actions.ack(queue_id=bridge_actions.list_since(0)["queueId"], ids=[item["id"] for item in listed])
    bridge_actions.submit("generate-storyboard-table", origin_project_id="project-a", origin_episode_id="episode-1")
    listed = bridge_actions.list_since(0)["items"]
    assert "note" not in listed[0]
    # 超长截断
    bridge_actions.ack(queue_id=bridge_actions.list_since(0)["queueId"], ids=[item["id"] for item in listed])
    bridge_actions.submit("generate-storyboard-table", "长" * 5000, origin_project_id="project-a", origin_episode_id="episode-1")
    listed = bridge_actions.list_since(0)["items"]
    assert len(listed[0]["note"]) == 2000
    bridge_actions.reset_for_tests()

# ── 第四期 P3:工作台桥动作与工程体暂存(AC-P3 ③④⑤ 的 sidecar 面) ─────────────

def _fake_stash_dir(tmp_path):
    """monkeypatch 替身:对齐真实 _workbench_stash_dir 的 mkdir 副作用。"""
    directory = tmp_path / "workbench"
    directory.mkdir(parents=True, exist_ok=True)
    return directory


class TestWorkbenchKinds:
    def test_open_save_are_allowed_kinds(self):
        assert "workbench-open" in bridge_actions.ALLOWED_KINDS
        assert "workbench-save" in bridge_actions.ALLOWED_KINDS

    def test_open_not_deduped(self):
        first = bridge_actions.submit("workbench-open", origin_project_id="project-a", origin_episode_id="episode-1")
        second = bridge_actions.submit("workbench-open", origin_project_id="project-a", origin_episode_id="episode-1")
        assert first["duplicate"] is False
        assert second["duplicate"] is False

    def test_save_not_deduped_even_same_chapter(self):
        # 每次存盘 note=不同 saveId:同 kind 同章去重会吞存盘,必须豁免
        first = bridge_actions.submit("workbench-save", "a" * 32, origin_project_id="project-a", origin_episode_id="episode-1")
        second = bridge_actions.submit("workbench-save", "b" * 32, origin_project_id="project-a", origin_episode_id="episode-1")
        assert first["duplicate"] is False
        assert second["duplicate"] is False


class TestWorkbenchProjectStash:
    def _payload(self, project_id="proj-1", episode="chapter-001", pad=""):
        return {
            "projectId": project_id,
            "episodeId": episode,
            "project": {
                "projectId": project_id,
                "episodeId": episode,
                "name": "工作台工程",
                "tracks": [],
                "clips": [],
                # >2000 字的填充:F4 回归例——工程体完整到达,不经 note 截断
                "pad": pad,
            },
        }

    def test_stash_returns_save_id_and_writes_atomically(self, tmp_path, monkeypatch):
        monkeypatch.setattr(bridge_actions, "_workbench_stash_dir", lambda: _fake_stash_dir(tmp_path))
        reply = bridge_actions.stash_workbench_project(self._payload())
        assert set(reply) == {"saveId", "bytes"}
        target = tmp_path / "workbench" / f"{reply['saveId']}.json"
        assert target.is_file()
        stored = json.loads(target.read_text(encoding="utf-8"))
        assert stored["projectId"] == "proj-1"
        assert not list(tmp_path.glob("*.tmp"))  # 原子写无临时残留

    def test_body_over_2000_chars_arrives_intact(self, tmp_path, monkeypatch):
        # AC-P3 ⑤:F4 回归例——>2000 字的工作台工程体完整到达(动作 note 通道会截断,
        # 文件暂存通道不许)
        pad = "章" * 4000
        monkeypatch.setattr(bridge_actions, "_workbench_stash_dir", lambda: _fake_stash_dir(tmp_path))
        reply = bridge_actions.stash_workbench_project(self._payload(pad=pad))
        target = tmp_path / "workbench" / f"{reply['saveId']}.json"
        stored = json.loads(target.read_text(encoding="utf-8"))
        assert stored["project"]["pad"] == pad

    def test_identity_mismatch_rejected(self, tmp_path, monkeypatch):
        monkeypatch.setattr(bridge_actions, "_workbench_stash_dir", lambda: _fake_stash_dir(tmp_path))
        payload = self._payload(project_id="proj-1")
        payload["project"]["projectId"] = "proj-2"  # 信封与工程体身份错配
        with pytest.raises(ValueError, match="不一致"):
            bridge_actions.stash_workbench_project(payload)

    def test_missing_project_rejected(self, tmp_path, monkeypatch):
        with pytest.raises(ValueError, match="project"):
            bridge_actions.stash_workbench_project({"projectId": "proj-1", "episodeId": "chapter-001"})

    def test_over_2mib_rejected_never_truncated(self, tmp_path, monkeypatch):
        huge = self._payload(pad="x" * bridge_actions.WORKBENCH_PROJECT_MAX_BYTES)
        with pytest.raises(ValueError, match="超过"):
            bridge_actions.stash_workbench_project(huge)
        assert list((tmp_path / "workbench").glob("*.json")) == []

    def test_read_consumes_stash_idempotent(self, tmp_path, monkeypatch):
        # AC-P3 ④(sidecar 半边):同一 saveId 的重复 workbench-save 只能落一个修订版
        # ——宿主第一次取件即摘除,第二次取件得 None(空回执),不重复消费
        reply = bridge_actions.stash_workbench_project(self._payload())
        first = bridge_actions.read_workbench_project(reply["saveId"])
        assert first is not None and first["projectId"] == "proj-1"
        assert bridge_actions.read_workbench_project(reply["saveId"]) is None

    def test_read_rejects_malformed_save_id(self, tmp_path, monkeypatch):
        with pytest.raises(ValueError, match="saveId 无效"):
            bridge_actions.read_workbench_project("../escape")


class TestWorkbenchContextStash:
    def _context(self, project_id="proj-1", episode="chapter-001"):
        return {
            "originProjectId": project_id,
            "originEpisodeId": episode,
            "baseRevision": 3,
            "chapterProject": {"projectId": project_id, "episodeId": episode, "revision": 3},
            "chapterAudio": [],
            "mediaUrls": [{"path": "/a.mp4", "url": "http://127.0.0.1:1/m/a", "kind": "video", "label": "a"}],
            "updatedAt": 123,
        }

    def test_push_then_read_roundtrip(self):
        bridge_actions.stash_workbench_context(self._context())
        assert bridge_actions.read_workbench_context()["baseRevision"] == 3

    def test_missing_fields_rejected(self):
        with pytest.raises(ValueError, match="缺字段"):
            bridge_actions.stash_workbench_context({"originProjectId": "p"})

    def test_identity_mismatch_rejected(self):
        context = self._context(project_id="proj-1")
        context["chapterProject"]["projectId"] = "proj-9"
        with pytest.raises(ValueError, match="不一致"):
            bridge_actions.stash_workbench_context(context)

    def test_overwrite_semantics_single_session(self):
        bridge_actions.stash_workbench_context(self._context(episode="chapter-001"))
        bridge_actions.stash_workbench_context(self._context(episode="chapter-002"))
        assert bridge_actions.read_workbench_context()["originEpisodeId"] == "chapter-002"

    def test_empty_read_is_none(self):
        bridge_actions.reset_for_tests()
        assert bridge_actions.read_workbench_context() is None

class TestWorkbenchExportKind:
    def test_export_kind_allowed_and_exempt(self):
        assert "workbench-export" in bridge_actions.ALLOWED_KINDS
        first = bridge_actions.submit("workbench-export", "a" * 32, origin_project_id="project-a", origin_episode_id="episode-1")
        second = bridge_actions.submit("workbench-export", "a" * 32, origin_project_id="project-a", origin_episode_id="episode-1")
        assert first["duplicate"] is False
        assert second["duplicate"] is False  # 每次导出点击都送达(宿主侧自拒重入)

    def test_export_status_stash_and_context_merge(self):
        context = {
            "originProjectId": "proj-1", "originEpisodeId": "chapter-001", "baseRevision": 2,
            "chapterProject": {"projectId": "proj-1", "episodeId": "chapter-001", "revision": 2},
            "chapterAudio": [], "mediaUrls": [], "updatedAt": 1,
        }
        bridge_actions.stash_workbench_context(context)
        bridge_actions.stash_workbench_export_status({"state": "queued", "progress": 0, "message": "已入队"})
        merged = bridge_actions.read_workbench_context()
        assert merged["exportStatus"] == {"state": "queued", "progress": 0, "message": "已入队"}

    def test_export_status_missing_state_rejected(self):
        with pytest.raises(ValueError, match="state"):
            bridge_actions.stash_workbench_export_status({"progress": 0})

    def test_new_session_context_invalidates_previous_export_status(self):
        """重新打开工作台(新 context)= 新导出生命周期:上一会话导出状态绝不残留。"""
        context = {
            "originProjectId": "proj-1", "originEpisodeId": "chapter-001", "baseRevision": 1,
            "chapterProject": {"projectId": "proj-1", "episodeId": "chapter-001", "revision": 1},
            "chapterAudio": [], "mediaUrls": [], "updatedAt": 1,
        }
        bridge_actions.stash_workbench_context(context)
        assert "exportStatus" not in bridge_actions.read_workbench_context()

class TestWorkbenchOpenStudioKind:
    def test_studio_kind_allowed_and_dedupe_exempt(self):
        """第四期 P5a:Remotion Studio 画布内打开——kind 入白名单且豁免去重(每次点击都送达)。"""
        assert "workbench-open-studio" in bridge_actions.ALLOWED_KINDS
        assert "workbench-open-studio" in bridge_actions.DEDUPE_EXEMPT_KINDS
        first = bridge_actions.submit("workbench-open-studio", "", origin_project_id="project-a", origin_episode_id="episode-1")
        second = bridge_actions.submit("workbench-open-studio", "", origin_project_id="project-a", origin_episode_id="episode-1")
        assert first["duplicate"] is False
        assert second["duplicate"] is False


# ── 1201 第三期 T2(R6):画布内图片人审写路 ─────────────────────────────────
# U-P5①:新 kind 进 ALLOWED_KINDS 且进 DEDUPE_EXEMPT_KINDS(审核是写操作不是状态
# 同步,逐镜逐次点击都必须送达——不豁免=连点/两镜同拍连审丢中间次=审错镜);
# 结构化载荷 {shotId,status,singleAppearancePassed,reasons} 不走 note 编码,经
# /comfy/bridge/stage/review 文件暂存(≤2MiB,超限 413 绝不截断)→ saveId → 动作 note。

def _review_payload(**overrides):
    payload = {
        "projectId": "project-a",
        "episodeId": "chapter-001",
        "shotId": "sb-c1-001",
        "status": "approved",
        "singleAppearancePassed": True,
        "reasons": [],
    }
    payload.update(overrides)
    return payload


def _fake_stage_dir(tmp_path, section):
    """monkeypatch 替身:对齐真实 _stage_stash_dir(段)的 mkdir 副作用。"""
    directory = tmp_path / "stage" / section
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _patch_stage_dir(monkeypatch, tmp_path):
    monkeypatch.setattr(bridge_actions, "_stage_stash_dir",
                        lambda section: _fake_stage_dir(tmp_path, section))


class TestStoryboardReviewKind:
    def test_review_kind_allowed_and_dedupe_exempt(self):
        assert "storyboard-review" in bridge_actions.ALLOWED_KINDS
        assert "storyboard-review" in bridge_actions.DEDUPE_EXEMPT_KINDS
        notes = ["a" * 32, "b" * 32, "a" * 32]  # 两镜同拍连审 + 同镜重审
        replies = [bridge_actions.submit("storyboard-review", note, origin_project_id="project-a",
                                         origin_episode_id="chapter-001") for note in notes]
        assert [reply["duplicate"] for reply in replies] == [False, False, False]
        # 类用例不吃模块级 setup_function,队列里可能残留前面类的项——按 kind 取本例的
        items = [item for item in bridge_actions.list_since(0)["items"] if item["kind"] == "storyboard-review"]
        assert [item["note"] for item in items] == notes  # 逐次送达,saveId 原样透传

    def test_review_kind_requires_origin(self):
        with pytest.raises(ValueError, match="来源章节"):
            bridge_actions.submit("storyboard-review", "a" * 32, origin_project_id="project-a")


class TestStageReviewStash:
    def test_stash_returns_save_id_and_writes_atomically(self, tmp_path, monkeypatch):
        _patch_stage_dir(monkeypatch, tmp_path)
        payload = _review_payload(status="rejected", singleAppearancePassed=False, reasons=["眼神不对"])
        reply = bridge_actions.stash_stage_payload("storyboard-review", payload)
        assert set(reply) == {"saveId", "bytes"}
        assert re.fullmatch(r"[0-9a-f]{32}", reply["saveId"])
        target = tmp_path / "stage" / "storyboard-review" / f"{reply['saveId']}.json"
        assert json.loads(target.read_text(encoding="utf-8")) == payload
        assert not list(target.parent.glob("*.tmp"))  # 原子写无临时残留

    def test_long_reason_arrives_intact(self, tmp_path, monkeypatch):
        """驳回原因 >2000 字(note 上限)=结构化暂存的立项理由;完整到达不截断。"""
        _patch_stage_dir(monkeypatch, tmp_path)
        reason = "驳" * 3000
        reply = bridge_actions.stash_stage_payload(
            "storyboard-review", _review_payload(status="rejected", reasons=[reason]))
        stored = bridge_actions.read_stage_payload("storyboard-review", reply["saveId"])
        assert stored["reasons"] == [reason]
        assert reply["bytes"] > 2000

    @pytest.mark.parametrize(("overrides", "match"), [
        ({"shotId": ""}, "shotId"),
        ({"shotId": 7}, "shotId"),
        ({"episodeId": ""}, "episodeId"),
        ({"projectId": None}, "projectId"),
        ({"status": "pending"}, "status"),
        ({"singleAppearancePassed": "yes"}, "singleAppearancePassed"),
        ({"reasons": "原因"}, "reasons"),
        ({"reasons": [1]}, "reasons"),
    ])
    def test_invalid_payload_rejected_and_not_written(self, tmp_path, monkeypatch, overrides, match):
        _patch_stage_dir(monkeypatch, tmp_path)
        with pytest.raises(ValueError, match=match):
            bridge_actions.stash_stage_payload("storyboard-review", _review_payload(**overrides))
        assert list((tmp_path / "stage").rglob("*.json")) == []  # 拒收件不落盘

    def test_over_2mib_rejected_never_truncated(self, tmp_path, monkeypatch):
        _patch_stage_dir(monkeypatch, tmp_path)
        huge = _review_payload(status="rejected", reasons=["x" * (2 * 1024 * 1024 + 1)])
        with pytest.raises(ValueError, match="超过"):
            bridge_actions.stash_stage_payload("storyboard-review", huge)
        assert list((tmp_path / "stage").rglob("*.json")) == []

    def test_read_consumes_once_and_scoped_to_section(self, tmp_path, monkeypatch):
        _patch_stage_dir(monkeypatch, tmp_path)
        payload = _review_payload()
        save_id = bridge_actions.stash_stage_payload("storyboard-review", payload)["saveId"]
        assert bridge_actions.read_stage_payload("storyboard-review", save_id) == payload
        assert bridge_actions.read_stage_payload("storyboard-review", save_id) is None  # 取件即摘除

    def test_read_rejects_malformed_save_id_and_unknown_section(self, tmp_path, monkeypatch):
        _patch_stage_dir(monkeypatch, tmp_path)
        with pytest.raises(ValueError, match="saveId"):
            bridge_actions.read_stage_payload("storyboard-review", "../escape")
        with pytest.raises(ValueError, match="暂存段"):
            bridge_actions.read_stage_payload("no-such-section", "a" * 32)
        with pytest.raises(ValueError, match="暂存段"):
            bridge_actions.stash_stage_payload("no-such-section", _review_payload())
        with pytest.raises(ValueError, match="JSON 对象"):
            bridge_actions.stash_stage_payload("storyboard-review", [1, 2])


def _sidecar_stub():
    from image_gen.server import Handler

    stub = Handler.__new__(Handler)
    sent: list[tuple[int, dict]] = []
    stub._send_json = lambda payload, status=200: sent.append((int(status), payload))
    stub._send_error_json = lambda status, message, code="error": sent.append(
        (int(status), {"error": {"message": message, "code": code}}))
    return stub, sent


class TestStageReviewRoutes:
    def test_review_stash_post_then_host_get_consumes(self, tmp_path, monkeypatch):
        _patch_stage_dir(monkeypatch, tmp_path)
        stub, sent = _sidecar_stub()
        stub._comfy("POST", "/comfy/bridge/stage/review", _review_payload(status="rejected", reasons=["重出"]), {})
        assert sent[-1][0] == 200 and set(sent[-1][1]) == {"saveId", "bytes"}
        save_id = sent[-1][1]["saveId"]
        stub._comfy("GET", "/comfy/bridge/stage/review", {}, {"saveId": [save_id]})
        assert sent[-1][0] == 200 and sent[-1][1]["shotId"] == "sb-c1-001"
        assert sent[-1][1]["reasons"] == ["重出"]
        # 取件即摘除:再取=404(宿主消费一次;重复动作幂等空回执)
        stub._comfy("GET", "/comfy/bridge/stage/review", {}, {"saveId": [save_id]})
        assert sent[-1][0] == 404 and sent[-1][1]["error"]["code"] == "bridge-stage-review-missing"

    def test_review_stash_invalid_is_400_and_oversize_is_413(self, tmp_path, monkeypatch):
        _patch_stage_dir(monkeypatch, tmp_path)
        stub, sent = _sidecar_stub()
        stub._comfy("POST", "/comfy/bridge/stage/review", {"projectId": "project-a"}, {})
        assert sent[-1][0] == 400 and sent[-1][1]["error"]["code"] == "bridge-stage-review-invalid"
        huge = _review_payload(status="rejected", reasons=["x" * (2 * 1024 * 1024 + 1)])
        stub._comfy("POST", "/comfy/bridge/stage/review", huge, {})
        assert sent[-1][0] == 413 and sent[-1][1]["error"]["code"] == "bridge-stage-review-too-large"

    def test_review_stash_get_malformed_save_id_is_400(self, tmp_path, monkeypatch):
        _patch_stage_dir(monkeypatch, tmp_path)
        stub, sent = _sidecar_stub()
        stub._comfy("GET", "/comfy/bridge/stage/review", {}, {"saveId": ["../escape"]})
        assert sent[-1][0] == 400 and sent[-1][1]["error"]["code"] == "bridge-stage-review-invalid"

    def test_post_body_over_cap_rejected_before_reading(self):
        """do_POST 读体前按 Content-Length 拒 413:绝不读体、绝不截断。"""
        from image_gen import server

        stub, sent = _sidecar_stub()
        stub._authorized = lambda: True
        stub.headers = {"Content-Length": str(2 * 1024 * 1024 + 1)}
        stub.path = "/comfy/bridge/stage/review"

        class _NoRead:
            def read(self, *_args, **_kwargs):
                raise AssertionError("超限请求体不得被读取")

        stub.rfile = _NoRead()
        stub.do_POST()
        # 前置拒收=段无关的通用码(读体前,尚不知是哪一段的载荷)
        assert sent[-1][0] == 413 and sent[-1][1]["error"]["code"] == "bridge-stage-stash-too-large"
        assert "绝不截断" in sent[-1][1]["error"]["message"]
        assert server.STAGE_STASH_MAX_BYTES == 2 * 1024 * 1024


# ── 1201 第三期 T3(R7;U-P8①):画布内文档编辑保存写路 ─────────────────────────
# kind stage-doc-save(note=文档暂存 saveId)进白名单且豁免去重(每次保存都必须送达);
# 结构化载荷 {stageKey,text} 不走 note(文档全文必超 NOTE_CAP 2000),经
# /comfy/bridge/stage/doc 文件暂存(≤2MiB,超限 413 绝不截断)→ saveId → 动作 note。

def _doc_payload(**overrides):
    payload = {
        "projectId": "project-a",
        "episodeId": "chapter-001",
        "stageKey": "scriptPlan",
        "text": "<scriptPlan>\n## 分场汇总表\n</scriptPlan>",
    }
    payload.update(overrides)
    return payload


class TestStageDocSaveKind:
    def test_doc_save_kind_allowed_and_dedupe_exempt(self):
        assert "stage-doc-save" in bridge_actions.ALLOWED_KINDS
        assert "stage-doc-save" in bridge_actions.DEDUPE_EXEMPT_KINDS
        notes = ["c" * 32, "d" * 32, "c" * 32]  # 连续保存(同章同 kind)逐次送达
        replies = [bridge_actions.submit("stage-doc-save", note, origin_project_id="project-a",
                                         origin_episode_id="chapter-001") for note in notes]
        assert [reply["duplicate"] for reply in replies] == [False, False, False]
        items = [item for item in bridge_actions.list_since(0)["items"] if item["kind"] == "stage-doc-save"]
        assert [item["note"] for item in items] == notes


class TestStageDocStash:
    @pytest.mark.parametrize("stage_key", ["script", "scriptPlan", "storyboardTable"])
    def test_three_writable_kinds_stash_and_read_once(self, tmp_path, monkeypatch, stage_key):
        _patch_stage_dir(monkeypatch, tmp_path)
        payload = _doc_payload(stageKey=stage_key)
        reply = bridge_actions.stash_stage_payload("stage-doc-save", payload)
        assert set(reply) == {"saveId", "bytes"}
        assert bridge_actions.read_stage_payload("stage-doc-save", reply["saveId"]) == payload
        assert bridge_actions.read_stage_payload("stage-doc-save", reply["saveId"]) is None

    def test_long_document_arrives_intact(self, tmp_path, monkeypatch):
        """剧本全文 >2000 字(note 上限)=暂存的立项理由;逐字到达不截断。"""
        _patch_stage_dir(monkeypatch, tmp_path)
        text = ("第一场 夜 街外\n" + "台词语录。\n" * 900)  # ~4500 字
        reply = bridge_actions.stash_stage_payload("stage-doc-save", _doc_payload(stageKey="script", text=text))
        assert bridge_actions.read_stage_payload("stage-doc-save", reply["saveId"])["text"] == text
        assert reply["bytes"] > 2000

    @pytest.mark.parametrize(("overrides", "match"), [
        ({"stageKey": "storyboard"}, "stageKey"),     # 只读型不可写
        ({"stageKey": "assets"}, "stageKey"),
        ({"stageKey": ""}, "stageKey"),
        ({"text": 123}, "text"),
        ({"text": None}, "text"),
        ({"episodeId": ""}, "episodeId"),
        ({"projectId": " "}, "projectId"),
    ])
    def test_invalid_payload_rejected(self, tmp_path, monkeypatch, overrides, match):
        _patch_stage_dir(monkeypatch, tmp_path)
        with pytest.raises(ValueError, match=match):
            bridge_actions.stash_stage_payload("stage-doc-save", _doc_payload(**overrides))
        assert list((tmp_path / "stage").rglob("*.json")) == []

    def test_empty_text_is_valid(self, tmp_path, monkeypatch):
        """清空文档也是一次合法保存(App 编辑器允许存空串);空串≠缺字段。"""
        _patch_stage_dir(monkeypatch, tmp_path)
        reply = bridge_actions.stash_stage_payload("stage-doc-save", _doc_payload(text=""))
        assert bridge_actions.read_stage_payload("stage-doc-save", reply["saveId"])["text"] == ""

    def test_over_2mib_rejected_never_truncated(self, tmp_path, monkeypatch):
        _patch_stage_dir(monkeypatch, tmp_path)
        with pytest.raises(ValueError, match="超过"):
            bridge_actions.stash_stage_payload("stage-doc-save", _doc_payload(text="文" * (2 * 1024 * 1024)))
        assert list((tmp_path / "stage").rglob("*.json")) == []

    def test_sections_are_isolated(self, tmp_path, monkeypatch):
        """同管线不同段:文档段与人审段互不可读(同 saveId 也读不到别的段)。"""
        _patch_stage_dir(monkeypatch, tmp_path)
        doc_id = bridge_actions.stash_stage_payload("stage-doc-save", _doc_payload())["saveId"]
        assert bridge_actions.read_stage_payload("storyboard-review", doc_id) is None


class TestStageDocRoutes:
    def test_doc_stash_post_then_host_get_consumes(self, tmp_path, monkeypatch):
        _patch_stage_dir(monkeypatch, tmp_path)
        stub, sent = _sidecar_stub()
        stub._comfy("POST", "/comfy/bridge/stage/doc", _doc_payload(), {})
        assert sent[-1][0] == 200 and set(sent[-1][1]) == {"saveId", "bytes"}
        save_id = sent[-1][1]["saveId"]
        stub._comfy("GET", "/comfy/bridge/stage/doc", {}, {"saveId": [save_id]})
        assert sent[-1][0] == 200 and sent[-1][1]["stageKey"] == "scriptPlan"
        stub._comfy("GET", "/comfy/bridge/stage/doc", {}, {"saveId": [save_id]})
        assert sent[-1][0] == 404 and sent[-1][1]["error"]["code"] == "bridge-stage-doc-missing"

    def test_doc_stash_invalid_is_400_and_oversize_is_413(self, tmp_path, monkeypatch):
        _patch_stage_dir(monkeypatch, tmp_path)
        stub, sent = _sidecar_stub()
        stub._comfy("POST", "/comfy/bridge/stage/doc", _doc_payload(stageKey="assets"), {})
        assert sent[-1][0] == 400 and sent[-1][1]["error"]["code"] == "bridge-stage-doc-invalid"
        huge = _doc_payload(text="文" * (2 * 1024 * 1024))
        stub._comfy("POST", "/comfy/bridge/stage/doc", huge, {})
        assert sent[-1][0] == 413 and sent[-1][1]["error"]["code"] == "bridge-stage-doc-too-large"

    def test_doc_stash_get_malformed_save_id_is_400(self, tmp_path, monkeypatch):
        _patch_stage_dir(monkeypatch, tmp_path)
        stub, sent = _sidecar_stub()
        stub._comfy("GET", "/comfy/bridge/stage/doc", {}, {"saveId": ["../escape"]})
        assert sent[-1][0] == 400 and sent[-1][1]["error"]["code"] == "bridge-stage-doc-invalid"


# ── 1201 第三期 R8(T4;主会话 1202 当场裁定):画布内预看成片——宿主暂存独立槽 ──
# kind final-video-open(note=requestId 对号)进白名单且豁免去重(每次打开都必须送达);
# 版本清单(1–2 个版本的媒体桥能力 URL+显示名+mtime+size)由宿主经
# POST /comfy/bridge/final-video 推进内存独立槽,页面 GET /comfy/bridge/final-video
# ?requestId=&projectId=&episodeId= 取:身份+requestId 对号才给,取件即摘;404=未就绪/不对号。
# 全程只读(宿主不写 exports/、不写 job 记录、不写存盘);槽载荷几十 KB 级上限。
# 读不到成片时宿主推「失败暂存」{failed:{message}}(照第四期 openFailed 先例),页面免等超时。

def _fv_payload(**overrides):
    payload = {
        "projectId": "project-a",
        "episodeId": "chapter-001",
        "requestId": "0f1e2d3c-4b5a-4968-8777-66554433aabb",
        "versions": [
            {"url": "http://127.0.0.1:43110/" + "a" * 64 + "/fv-0-1a2b",
             "label": "道劫EP01-断剑为谁而鸣-4K.mp4", "mtime": 1761900000000, "size": 755000000,
             "current": True},
            {"url": "http://127.0.0.1:43110/" + "a" * 64 + "/fv-1-3c4d",
             "label": "道劫EP01-断剑为谁而鸣-1080P.mp4", "mtime": 1761800000000, "size": 321000000,
             "current": False},
        ],
    }
    payload.update(overrides)
    return payload


class TestFinalVideoOpenKind:
    def test_kind_allowed_and_dedupe_exempt(self):
        assert "final-video-open" in bridge_actions.ALLOWED_KINDS
        assert "final-video-open" in bridge_actions.DEDUPE_EXEMPT_KINDS
        # 同章连开两次(不同 requestId)逐次送达——去重会吞掉第二次打开
        first = bridge_actions.submit("final-video-open", "req-1", origin_project_id="project-a",
                                      origin_episode_id="chapter-001")
        second = bridge_actions.submit("final-video-open", "req-2", origin_project_id="project-a",
                                       origin_episode_id="chapter-001")
        assert first["duplicate"] is False and second["duplicate"] is False


class TestFinalVideoSlot:
    def test_push_then_read_once_bound_to_identity_and_request(self):
        bridge_actions.stash_final_video(_fv_payload())
        assert bridge_actions.read_final_video("project-a", "chapter-001", _fv_payload()["requestId"]) \
            == _fv_payload()
        # 取件即摘:再取=未就绪(页面不会拿到上一轮的旧清单)
        assert bridge_actions.read_final_video("project-a", "chapter-001", _fv_payload()["requestId"]) is None

    def test_read_requires_exact_identity_and_request(self):
        bridge_actions.stash_final_video(_fv_payload())
        rid = _fv_payload()["requestId"]
        assert bridge_actions.read_final_video("project-b", "chapter-001", rid) is None  # 异项目
        assert bridge_actions.read_final_video("project-a", "chapter-002", rid) is None  # 异章
        assert bridge_actions.read_final_video("project-a", "chapter-001", "other-request") is None  # 不对号
        # 不对号的取件不摘槽:真正对号的那次仍取得到
        assert bridge_actions.read_final_video("project-a", "chapter-001", rid) is not None

    def test_slot_is_single_and_overwritten_by_next_push(self):
        bridge_actions.stash_final_video(_fv_payload())
        bridge_actions.stash_final_video(_fv_payload(requestId="r2"))
        assert bridge_actions.read_final_video("project-a", "chapter-001", _fv_payload()["requestId"]) is None
        assert bridge_actions.read_final_video("project-a", "chapter-001", "r2") is not None

    def test_at_most_two_versions(self):
        with pytest.raises(ValueError, match="1..2"):
            bridge_actions.stash_final_video(_fv_payload(versions=[]))
        with pytest.raises(ValueError, match="1..2"):
            bridge_actions.stash_final_video(_fv_payload(versions=_fv_payload()["versions"] * 2))
        one = _fv_payload(versions=_fv_payload()["versions"][:1])
        bridge_actions.stash_final_video(one)
        assert bridge_actions.read_final_video("project-a", "chapter-001", one["requestId"]) == one

    @pytest.mark.parametrize("url", [
        "file:///Users/x/secret.mp4",                  # 只许 http(s)
        "http://192.168.0.9:8000/tok/a.mp4",           # 非回环主机
        "http://127.0.0.1:43110/only-token",           # 不是 /<token>/<assetId> 两段
        "javascript:alert(1)",
    ])
    def test_non_loopback_capability_urls_rejected(self, url):
        with pytest.raises(ValueError, match="url"):
            bridge_actions.stash_final_video(_fv_payload(versions=[{**_fv_payload()["versions"][0], "url": url}]))

    @pytest.mark.parametrize(("overrides", "match"), [
        ({"projectId": ""}, "projectId"),
        ({"episodeId": ""}, "episodeId"),
        ({"requestId": ""}, "requestId"),
        ({"versions": [{"url": _fv_payload()["versions"][0]["url"], "label": "x.mp4",
                        "mtime": "昨天", "size": 1, "current": True}]}, "mtime"),
        ({"versions": [{"url": _fv_payload()["versions"][0]["url"], "label": "x.mp4",
                        "mtime": 1, "size": -1, "current": True}]}, "size"),
        ({"versions": [{"url": _fv_payload()["versions"][0]["url"], "label": "x.mp4",
                        "mtime": 1, "size": 1, "current": "yes"}]}, "current"),
        ({"versions": [{"url": _fv_payload()["versions"][0]["url"], "mtime": 1, "size": 1, "current": True}]}, "label"),
    ])
    def test_invalid_payload_rejected(self, overrides, match):
        with pytest.raises(ValueError, match=match):
            bridge_actions.stash_final_video(_fv_payload(**overrides))
        # 拒收不落槽
        assert bridge_actions.read_final_video("project-a", "chapter-001", _fv_payload()["requestId"]) is None

    def test_exactly_one_current_flag(self):
        two_current = [_fv_payload()["versions"][0], {**_fv_payload()["versions"][1], "current": True}]
        with pytest.raises(ValueError, match="current"):
            bridge_actions.stash_final_video(_fv_payload(versions=two_current))
        none_current = [{**v, "current": False} for v in _fv_payload()["versions"]]
        with pytest.raises(ValueError, match="current"):
            bridge_actions.stash_final_video(_fv_payload(versions=none_current))

    def test_payload_over_cap_rejected(self):
        big = _fv_payload(versions=[{**_fv_payload()["versions"][0],
                                     "label": "片" * (bridge_actions.FINAL_VIDEO_STASH_MAX_BYTES + 1)}])
        with pytest.raises(ValueError, match="超过"):
            bridge_actions.stash_final_video(big)

    def test_failed_stash_shape(self):
        """读不到成片:宿主推失败暂存(无 versions),页面据此即时报可读失败。"""
        failed = _fv_payload(versions=None, failed={"message": "本章尚无成片:请先导出"})
        bridge_actions.stash_final_video(failed)
        assert bridge_actions.read_final_video("project-a", "chapter-001", failed["requestId"]) == failed
        with pytest.raises(ValueError, match="failed"):
            bridge_actions.stash_final_video(_fv_payload(versions=None))  # 既无版本也无失败原因

    def test_reset_for_tests_clears_slot(self):
        bridge_actions.stash_final_video(_fv_payload())
        bridge_actions.reset_for_tests()
        assert bridge_actions.read_final_video("project-a", "chapter-001", _fv_payload()["requestId"]) is None


class TestFinalVideoRoutes:
    def test_host_push_then_page_get_consumes(self):
        stub, sent = _sidecar_stub()
        stub._comfy("POST", "/comfy/bridge/final-video", _fv_payload(), {})
        assert sent[-1][0] == 200 and sent[-1][1] == {"stashed": True}
        stub._comfy("GET", "/comfy/bridge/final-video", {}, {
            "projectId": ["project-a"], "episodeId": ["chapter-001"], "requestId": [_fv_payload()["requestId"]]})
        assert sent[-1][0] == 200 and sent[-1][1]["requestId"] == _fv_payload()["requestId"]
        # 取件即摘:再取 404
        stub._comfy("GET", "/comfy/bridge/final-video", {}, {
            "projectId": ["project-a"], "episodeId": ["chapter-001"], "requestId": [_fv_payload()["requestId"]]})
        assert sent[-1][0] == 404 and sent[-1][1]["error"]["code"] == "bridge-final-video-missing"

    def test_page_get_mismatch_is_404(self):
        stub, sent = _sidecar_stub()
        bridge_actions.stash_final_video(_fv_payload())
        stub._comfy("GET", "/comfy/bridge/final-video", {}, {
            "projectId": ["project-b"], "episodeId": ["chapter-001"], "requestId": [_fv_payload()["requestId"]]})
        assert sent[-1][0] == 404 and sent[-1][1]["error"]["code"] == "bridge-final-video-missing"
        # 缺参=400(不把缺参当「未就绪」让页面白等)
        stub._comfy("GET", "/comfy/bridge/final-video", {}, {})
        assert sent[-1][0] == 400 and sent[-1][1]["error"]["code"] == "bridge-final-video-invalid"

    def test_host_push_invalid_is_400_and_oversize_is_400(self):
        stub, sent = _sidecar_stub()
        stub._comfy("POST", "/comfy/bridge/final-video", _fv_payload(requestId=""), {})
        assert sent[-1][0] == 400 and sent[-1][1]["error"]["code"] == "bridge-final-video-invalid"
        big = _fv_payload(versions=[{**_fv_payload()["versions"][0],
                                     "label": "片" * (bridge_actions.FINAL_VIDEO_STASH_MAX_BYTES + 1)}])
        stub._comfy("POST", "/comfy/bridge/final-video", big, {})
        # 裁定口径:超限 400(绝不截断)
        assert sent[-1][0] == 400 and sent[-1][1]["error"]["code"] == "bridge-final-video-too-large"

    def test_post_body_over_guard_rejected_before_reading(self):
        """do_POST 读体前按 Content-Length 粗拒:大包不进内存、不读体。"""
        from image_gen import server

        stub, sent = _sidecar_stub()
        stub._authorized = lambda: True
        stub.headers = {"Content-Length": str(server.FINAL_VIDEO_BODY_GUARD_BYTES + 1)}
        stub.path = "/comfy/bridge/final-video"

        class _NoRead:
            def read(self, *_args, **_kwargs):
                raise AssertionError("超限请求体不得被读取")

        stub.rfile = _NoRead()
        stub.do_POST()
        assert sent[-1][0] == 400 and sent[-1][1]["error"]["code"] == "bridge-final-video-too-large"
        assert server.FINAL_VIDEO_BODY_GUARD_BYTES > bridge_actions.FINAL_VIDEO_STASH_MAX_BYTES


# ── 1210 第五期第二段:章节音频与分镜音频入口迁入画布节点 ────────────────────────
# 十种动作进 ALLOWED_KINDS 且全进 DEDUPE_EXEMPT_KINDS:去重键=种类+项目+章,不带角色/镜号/
# 字段(同窗先改背景音乐音量再改环境声音量,后一笔会顶掉前一笔的 note;两镜各点一次重试
# 同理),逐次类逐次送达,连点由宿主在途锁挡(规格 comfy-canvas-bridge.md「防连点不能指望
# sidecar 去重」)。两类生成的载荷不走 note(歌词/谱文本/提示词必超 NOTE_CAP 2000):经
# /comfy/bridge/stage/chapter-audio、/comfy/bridge/stage/shot-sfx 文件暂存(≤2MiB,超限 413
# 绝不截断)→ saveId → 动作 note。暂存段校验 fail-closed:缺字段/类型不对即拒收,不补默认
# (默认歌词在宿主补)。两组路由的例在 apps/backend/tests/test_image_gen_server.py。

AUDIO_ENTRY_KINDS = (
    "chapter-audio-import",
    "chapter-audio-generate",
    "chapter-audio-bind-batch",
    "chapter-audio-update",
    "chapter-audio-discard-batch",
    "chapter-audio-refresh-assets",
    "shot-sfx-import",
    "shot-sfx-generate",
    "shot-queue-retry",
    "shot-queue-cancel",
)

# note 载荷照详设 §3.5 表第二列:角色 / 暂存 saveId / 候选种子号 / 补丁 JSON / 空 / 镜号
_AUDIO_ENTRY_NOTES = {
    "chapter-audio-import": "bgm",
    "chapter-audio-generate": "a" * 32,
    "chapter-audio-bind-batch": "43",
    "chapter-audio-update": '{"role":"bgm","patch":{"volume":0.8}}',
    "chapter-audio-discard-batch": "",
    "chapter-audio-refresh-assets": "",
    "shot-sfx-import": "sb-c1-001",
    "shot-sfx-generate": "b" * 32,
    "shot-queue-retry": "sb-c1-001",
    "shot-queue-cancel": "sb-c1-001",
}

# 本段之前就在豁免表里的十三种(独立评审点②:豁免表只多十种、既有条目没动)
_DEDUPE_EXEMPT_KINDS_BEFORE_AUDIO_ENTRY = frozenset({
    "view-doc", "edit-doc", "open-shot-video",
    "open-shot-image", "compare-frames", "compare-video",
    "workbench-open", "workbench-save", "workbench-export", "workbench-open-studio",
    "storyboard-review", "stage-doc-save", "final-video-open",
})


def test_audio_entry_kinds_allowed():
    """十种各提交一次都不抛:白名单收录(名字与详设 §3.5 表第一列逐字一致),note 原样入队。"""
    assert len(AUDIO_ENTRY_KINDS) == len(set(AUDIO_ENTRY_KINDS)) == 10
    for kind in AUDIO_ENTRY_KINDS:
        result = bridge_actions.submit(
            kind, _AUDIO_ENTRY_NOTES[kind], origin_project_id="project-a", origin_episode_id="chapter-001")
        assert result["duplicate"] is False
    items = [item for item in bridge_actions.list_since(0)["items"] if item["kind"] in AUDIO_ENTRY_KINDS]
    assert [(item["kind"], item.get("note", "")) for item in items] == list(_AUDIO_ENTRY_NOTES.items())


def test_audio_entry_kinds_exempt_from_dedupe():
    """十种全进豁免表:各连提两次(同 note),第二次拿到不同的 id、回执不是 duplicate。"""
    for kind in AUDIO_ENTRY_KINDS:
        bridge_actions.reset_for_tests()  # 逐种清队:本例量的是豁免,不撞队列 20 条上限
        first = bridge_actions.submit(
            kind, _AUDIO_ENTRY_NOTES[kind], origin_project_id="project-a", origin_episode_id="chapter-001")
        second = bridge_actions.submit(
            kind, _AUDIO_ENTRY_NOTES[kind], origin_project_id="project-a", origin_episode_id="chapter-001")
        assert first["duplicate"] is False
        assert second.get("duplicate") is not True and second["id"] != first["id"]
        assert [item["id"] for item in bridge_actions.list_since(0)["items"]] == [first["id"], second["id"]]
        assert kind in bridge_actions.DEDUPE_EXEMPT_KINDS


def test_audio_entry_dedupe_exempt_table_only_adds_the_ten_kinds():
    """独立评审点②:豁免表=原十三种加本段十种,既有条目一条没动;白名单是精确匹配,相近名仍拒。"""
    assert bridge_actions.DEDUPE_EXEMPT_KINDS == (
        _DEDUPE_EXEMPT_KINDS_BEFORE_AUDIO_ENTRY | frozenset(AUDIO_ENTRY_KINDS))
    for kind in ("chapter-audio", "shot-sfx", "chapter-audio-generate-force", "shot-queue"):
        with pytest.raises(ValueError, match="未知动作类型"):
            bridge_actions.submit(kind, origin_project_id="project-a", origin_episode_id="chapter-001")


def _chapter_audio_payload(mode="single", **overrides):
    """章节音频生成暂存件:五模式共用的底,按 mode 补齐各自的必填项(overrides 可整体换掉键)。"""
    payload = {
        "projectId": "project-a",
        "episodeId": "chapter-001",
        "mode": mode,
        "style": "国风管弦,中速,庄重",
        "lyrics": "[intro]\n[verse]\n[chorus]\n[bridge]\n[outro]",
    }
    if mode == "batch":
        payload["count"] = 2
    if mode == "render-by-score":
        payload["abcText"] = "X:1\nT:示例谱\nK:G\n|:GABc d2 e2 |"
    if mode == "cover":
        payload["assetId"] = "asset-cover-1"
    payload.update(overrides)
    return payload


def _chapter_audio_payload_with(mode: str, overrides: dict) -> dict:
    """在 mode 的底上整体换键(overrides 里可以带 mode 本身)。"""
    payload = _chapter_audio_payload(mode)
    payload.update(overrides)
    return payload


def _shot_sfx_payload(**overrides):
    """分镜音效生成暂存件(默认值照旧页对话框 S/SfxGenerateDialog.tsx:46-48)。"""
    payload = {
        "projectId": "project-a",
        "episodeId": "chapter-001",
        "shotId": "sb-c1-001",
        "prompt": "短促的呼啸声,快速掠过",
        "seed": 42,
        "seconds": 2,
    }
    payload.update(overrides)
    return payload


def _without(payload: dict, *keys: str) -> dict:
    return {key: value for key, value in payload.items() if key not in keys}


def test_stage_audio_sections_validate(tmp_path, monkeypatch):
    """两个暂存段各自带校验(fail-closed:缺字段/取值不对即抛,不补默认);合法件往返一致。"""
    _patch_stage_dir(monkeypatch, tmp_path)
    with pytest.raises(ValueError, match="style"):
        bridge_actions.stash_stage_payload(
            "chapter-audio-generate", _without(_chapter_audio_payload("single"), "style"))
    with pytest.raises(ValueError, match="count"):
        bridge_actions.stash_stage_payload("chapter-audio-generate", _chapter_audio_payload("batch", count=3))
    with pytest.raises(ValueError, match="seed"):
        bridge_actions.stash_stage_payload("shot-sfx-generate", _shot_sfx_payload(seed="42"))
    with pytest.raises(ValueError, match="abcText"):
        bridge_actions.stash_stage_payload(
            "chapter-audio-generate", _chapter_audio_payload("render-by-score", abcText="X" * (65_536 + 1)))
    assert list((tmp_path / "stage").rglob("*.json")) == []  # 拒收件不落盘
    legal = [
        ("chapter-audio-generate", _chapter_audio_payload("single")),
        ("chapter-audio-generate", _chapter_audio_payload("score")),
        ("chapter-audio-generate", _chapter_audio_payload("render-by-score")),
        ("chapter-audio-generate", _chapter_audio_payload("batch")),
        ("chapter-audio-generate", _chapter_audio_payload("cover")),
        ("shot-sfx-generate", _shot_sfx_payload()),
    ]
    for section, payload in legal:
        reply = bridge_actions.stash_stage_payload(section, payload)
        assert set(reply) == {"saveId", "bytes"} and re.fullmatch(r"[0-9a-f]{32}", reply["saveId"])
        assert bridge_actions.read_stage_payload(section, reply["saveId"]) == payload  # 往返一致
        assert bridge_actions.read_stage_payload(section, reply["saveId"]) is None     # 取件即摘除


@pytest.mark.parametrize(("mode", "overrides", "match"), [
    ("single", {"projectId": ""}, "projectId"),
    ("single", {"projectId": 7}, "projectId"),
    ("single", {"episodeId": " "}, "episodeId"),
    ("single", {"mode": "remix"}, "mode"),
    ("single", {"mode": None}, "mode"),
    ("single", {"style": ""}, "style"),              # 空风格:旧页也是「请先填写 BGM 风格描述」不起生成
    ("single", {"style": "   "}, "style"),
    ("single", {"style": 7}, "style"),
    ("single", {"lyrics": None}, "lyrics"),
    ("single", {"lyrics": 7}, "lyrics"),
    ("batch", {"count": 3}, "count"),                # 张数只认 2/4/8
    ("batch", {"count": "2"}, "count"),
    ("batch", {"count": 2.0}, "count"),              # JSON 里的 2.0 是浮点,不是整数
    ("batch", {"count": True}, "count"),             # 布尔不是整数
    ("render-by-score", {"abcText": " \n\t "}, "abcText"),   # 去空白后为空=没有可渲染的谱
    ("render-by-score", {"abcText": 7}, "abcText"),
    ("cover", {"assetId": ""}, "assetId"),
    ("cover", {"assetId": 7}, "assetId"),
])
def test_chapter_audio_stash_rejects_wrong_values(tmp_path, monkeypatch, mode, overrides, match):
    """按 mode 的取值校验:类型不对/取值不对即拒收(fail-closed),不改成缺省值收下。"""
    _patch_stage_dir(monkeypatch, tmp_path)
    with pytest.raises(ValueError, match=match):
        bridge_actions.stash_stage_payload(
            "chapter-audio-generate", _chapter_audio_payload_with(mode, overrides))
    assert list((tmp_path / "stage").rglob("*.json")) == []  # 拒收件不落盘


@pytest.mark.parametrize(("mode", "missing", "match"), [
    ("single", "projectId", "projectId"),
    ("single", "episodeId", "episodeId"),
    ("single", "mode", "mode"),
    ("single", "style", "style"),
    ("score", "lyrics", "lyrics"),
    ("batch", "count", "count"),
    ("render-by-score", "abcText", "abcText"),
    ("cover", "assetId", "assetId"),
])
def test_chapter_audio_stash_rejects_missing_fields_without_defaulting(tmp_path, monkeypatch, mode, missing, match):
    """缺字段抛错、不补默认:五种模式都要 style 与 lyrics(宿主的编排器五个都收 lyrics 串),
    batch 另要 count、render-by-score 另要 abcText、cover 另要 assetId。"""
    _patch_stage_dir(monkeypatch, tmp_path)
    with pytest.raises(ValueError, match=match):
        bridge_actions.stash_stage_payload(
            "chapter-audio-generate", _without(_chapter_audio_payload(mode), missing))
    assert list((tmp_path / "stage").rglob("*.json")) == []


@pytest.mark.parametrize(("mode", "overrides"), [
    ("single", {"lyrics": ""}),                      # 歌词清空照空发(默认歌词在宿主补):空串≠缺字段
    ("score", {}),
    ("render-by-score", {"abcText": "X" * 65_536}),  # 谱文本恰在上限:整件收下、不截断
    ("batch", {"count": 4}),
    ("batch", {"count": 8}),
    ("cover", {"lyrics": ""}),                       # 翻唱歌词留空=纯音乐翻唱
])
def test_chapter_audio_stash_accepts_legal_variants_and_roundtrips(tmp_path, monkeypatch, mode, overrides):
    _patch_stage_dir(monkeypatch, tmp_path)
    payload = _chapter_audio_payload(mode, **overrides)
    save_id = bridge_actions.stash_stage_payload("chapter-audio-generate", payload)["saveId"]
    assert bridge_actions.read_stage_payload("chapter-audio-generate", save_id) == payload


@pytest.mark.parametrize(("overrides", "match"), [
    ({"shotId": ""}, "shotId"),
    ({"shotId": 7}, "shotId"),
    ({"prompt": "  "}, "prompt"),                    # 旧页空提示词=「请输入音效描述」,不起生成
    ({"prompt": 7}, "prompt"),
    ({"seed": "42"}, "seed"),
    ({"seed": 42.5}, "seed"),
    ({"seed": True}, "seed"),                        # 布尔不是整数
    ({"seconds": 0}, "seconds"),
    ({"seconds": -1}, "seconds"),
    ({"seconds": "2"}, "seconds"),
    ({"seconds": True}, "seconds"),
])
def test_shot_sfx_stash_rejects_wrong_values(tmp_path, monkeypatch, overrides, match):
    """音效件取值校验:seed 须为整数、seconds 须为正数;类型不对即拒收,不转成缺省值收下。"""
    _patch_stage_dir(monkeypatch, tmp_path)
    with pytest.raises(ValueError, match=match):
        bridge_actions.stash_stage_payload("shot-sfx-generate", _shot_sfx_payload(**overrides))
    assert list((tmp_path / "stage").rglob("*.json")) == []


@pytest.mark.parametrize(("missing", "match"), [
    ("projectId", "projectId"),
    ("episodeId", "episodeId"),
    ("shotId", "shotId"),
    ("prompt", "prompt"),
    ("seed", "seed"),
    ("seconds", "seconds"),
])
def test_shot_sfx_stash_rejects_missing_fields_without_defaulting(tmp_path, monkeypatch, missing, match):
    _patch_stage_dir(monkeypatch, tmp_path)
    with pytest.raises(ValueError, match=match):
        bridge_actions.stash_stage_payload("shot-sfx-generate", _without(_shot_sfx_payload(), missing))
    assert list((tmp_path / "stage").rglob("*.json")) == []


@pytest.mark.parametrize("overrides", [
    {"seconds": 2.5},                                # 秒数是正数(可为小数),不换算、不封顶(封顶在宿主)
    {"seconds": 1},
    {"seed": 0},
    {"seed": -7},
])
def test_shot_sfx_stash_accepts_legal_variants_and_roundtrips(tmp_path, monkeypatch, overrides):
    _patch_stage_dir(monkeypatch, tmp_path)
    payload = _shot_sfx_payload(**overrides)
    save_id = bridge_actions.stash_stage_payload("shot-sfx-generate", payload)["saveId"]
    assert bridge_actions.read_stage_payload("shot-sfx-generate", save_id) == payload


def test_stage_audio_sections_are_isolated_from_each_other_and_older_sections(tmp_path, monkeypatch):
    """同管线不同段:两个新段与原两段互不可读(同 saveId 也读不到别的段);不对号的取件不摘件。"""
    _patch_stage_dir(monkeypatch, tmp_path)
    chapter_id = bridge_actions.stash_stage_payload("chapter-audio-generate", _chapter_audio_payload())["saveId"]
    sfx_id = bridge_actions.stash_stage_payload("shot-sfx-generate", _shot_sfx_payload())["saveId"]
    for section in ("storyboard-review", "stage-doc-save", "shot-sfx-generate"):
        assert bridge_actions.read_stage_payload(section, chapter_id) is None
    for section in ("storyboard-review", "stage-doc-save", "chapter-audio-generate"):
        assert bridge_actions.read_stage_payload(section, sfx_id) is None
    assert bridge_actions.read_stage_payload("chapter-audio-generate", chapter_id) == _chapter_audio_payload()
    assert bridge_actions.read_stage_payload("shot-sfx-generate", sfx_id) == _shot_sfx_payload()
