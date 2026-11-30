# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
"""制作动作通道测试:提交/去重/游标/ack/上限。"""

from __future__ import annotations

import importlib
import json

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
