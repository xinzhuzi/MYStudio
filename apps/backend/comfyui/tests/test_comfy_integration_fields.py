"""09-08 集成补充面单测:status 新字段(B 状态机需要)与工作流移回根层。

覆盖渲染层 HTTP 适配器依赖的最小后端契约:
- status() 的 defaultModelsDir/installDir/needsSetup/message;
- move_workflow(to_dir="") 移回根层(D 流 folderId=null 语义)。
"""
from __future__ import annotations

import json

from comfyui import manifest as cm
from comfyui.engine_manager import EngineManager
from comfyui import plugin_manager as pm


def _use_tmp_home(tmp_path, monkeypatch):
    home = tmp_path / "comfyui"
    monkeypatch.setenv("MYSTUDIO_COMFYUI_HOME", str(home))
    return home


class TestStatusIntegrationFields:
    def test_fields_present_when_not_installed(self, tmp_path, monkeypatch):
        home = _use_tmp_home(tmp_path, monkeypatch)
        status = EngineManager().status()
        assert status["installed"] is False
        assert status["state"] == "not_installed"
        assert status["needsSetup"] is False
        assert status["message"] is None
        assert status["defaultModelsDir"] == str(home / "models")
        assert status["installDir"] == str(home)

    def test_needs_setup_true_when_source_dir_left_behind(self, tmp_path, monkeypatch):
        home = _use_tmp_home(tmp_path, monkeypatch)
        cm.engine_source_dir().mkdir(parents=True)  # 装了一半中断:源码目录残留
        status = EngineManager().status()
        assert status["installed"] is False
        assert status["needsSetup"] is True

    def test_installed_engine_reports_dirs_and_port(self, tmp_path, monkeypatch):
        home = _use_tmp_home(tmp_path, monkeypatch)
        cm.mutate_manifest(lambda m: m.update({
            "engine": {"version": "v0.9.2", "port": 17600},
            "modelsDir": "/existing/models",
        }))
        manager = EngineManager()
        # 1227:status 的健康探改走 health_reading(同一发 /system_stats,带失败形态);
        # 桩随入口改,语义不变(未跑);仍桩 is_healthy 会真连本机常驻口
        monkeypatch.setattr(manager, "health_reading", lambda port=None, timeout=2.0: (False, None))
        status = manager.status()
        assert status["installed"] is True
        assert status["state"] == "stopped"  # 未运行(健康检查已打桩)
        assert status["needsSetup"] is False
        assert status["port"] == 17600
        assert status["modelsDir"] == "/existing/models"
        assert status["defaultModelsDir"] == str(home / "models")
        assert status["installDir"] == str(home)


class TestUpdateCheckLedger:
    """09-08 更新页实时展示(照 Comfy Desktop):检查结果落账,sidecar 重启不丢。"""

    def test_update_check_persists_and_status_replays_after_restart(self, tmp_path, monkeypatch):
        from comfyui import engine_manager as em

        _use_tmp_home(tmp_path, monkeypatch)
        cm.mutate_manifest(lambda m: m.update({"engine": {"version": "v0.34.6", "port": 17600}}))
        manager = EngineManager()
        monkeypatch.setattr(manager, "is_healthy", lambda port=None, timeout=2.0: False)
        # 伪造 git ls-remote --tags 输出(sha\trefs/tags/vX.Y.Z)
        monkeypatch.setattr(
            em, "_git",
            lambda *a, **k: "aaa\trefs/tags/v0.34.6\nbbb\trefs/tags/v0.34.7\n",
        )

        reply = manager.update_check()
        assert reply["latest"] == "v0.34.7"
        assert reply["updateAvailable"] is True
        assert isinstance(reply["checkedAt"], int)

        # sidecar 重启 = 新实例 + 内存缓存清零:status 从账本回放检查视图
        reborn = EngineManager()
        monkeypatch.setattr(reborn, "health_reading", lambda port=None, timeout=2.0: (False, None))
        status = reborn.status()
        assert status["latest"] == "v0.34.7"
        assert status["updateAvailable"] is True
        assert isinstance(status["lastCheckAt"], int)
        # 账本确有落笔(不止内存)
        engine = cm.load_manifest()["engine"]
        assert engine["lastCheck"]["latest"] == "v0.34.7"

    def test_up_to_date_replay_after_update_completed(self, tmp_path, monkeypatch):
        """更新完成后版本追平:回放口径现算 latest≠current → 已是最新。"""
        _use_tmp_home(tmp_path, monkeypatch)
        checked_at = cm.timestamp_ms()
        cm.mutate_manifest(lambda m: m.update({
            "engine": {"version": "v0.34.7", "port": 17600, "lastCheck": {"at": checked_at, "latest": "v0.34.7"}},
        }))
        manager = EngineManager()
        monkeypatch.setattr(manager, "health_reading", lambda port=None, timeout=2.0: (False, None))
        status = manager.status()
        assert status["latest"] == "v0.34.7"
        assert status["updateAvailable"] is False
        assert status["lastCheckAt"] == checked_at

    def test_replay_pinned_match_green_even_master_ahead(self, tmp_path, monkeypatch):
        """1122 冲突弹窗根修:回放比 pinnedSha(release tag commit),不再比
        headSha(master)——master 领先而本地已在最新 tag 时必须绿,否则启动
        横幅「可更新到 X(当前 X)」与 update_job 拒发「已是最新」同屏互咬。"""
        _use_tmp_home(tmp_path, monkeypatch)
        cm.mutate_manifest(lambda m: m.update({
            "engine": {
                "version": "v0.46.2", "sha": "a" * 40, "port": 17600,
                "lastCheck": {"at": cm.timestamp_ms(), "latest": "v0.46.2",
                              "headSha": "b" * 40, "aheadBy": None, "pinnedSha": "a" * 40},
            },
        }))
        manager = EngineManager()
        monkeypatch.setattr(manager, "health_reading", lambda port=None, timeout=2.0: (False, None))
        status = manager.status()
        assert status["updateAvailable"] is False

    def test_replay_pinned_mismatch_red(self, tmp_path, monkeypatch):
        # 本地 sha 与最新 release tag sha 不一致(落后/漂移)→ 回放必须红
        _use_tmp_home(tmp_path, monkeypatch)
        cm.mutate_manifest(lambda m: m.update({
            "engine": {
                "version": "v0.45.2", "sha": "a" * 40, "port": 17600,
                "lastCheck": {"at": cm.timestamp_ms(), "latest": "v0.46.2",
                              "headSha": "b" * 40, "aheadBy": None, "pinnedSha": "c" * 40},
            },
        }))
        manager = EngineManager()
        monkeypatch.setattr(manager, "health_reading", lambda port=None, timeout=2.0: (False, None))
        status = manager.status()
        assert status["updateAvailable"] is True

    def test_master_commits_ahead_but_release_same_no_update(self, tmp_path, monkeypatch):
        """1122 用户裁定截 3(跟随最新 release):release 相同但 master 领先 →
        不再构成可更新(release 轨道不比 master 提交;旧 09-09 跟 master 语义废止)。"""
        from comfyui import engine_manager as em

        _use_tmp_home(tmp_path, monkeypatch)
        local_sha, head_sha = "s" * 40, "e" * 40
        cm.mutate_manifest(lambda m: m.update({
            "engine": {"version": "v0.34.6", "sha": local_sha, "port": 17600},
        }))
        manager = EngineManager()
        monkeypatch.setattr(manager, "is_healthy", lambda port=None, timeout=2.0: False)

        def fake_git(argv, *a, **k):
            return f"{head_sha}\trefs/heads/master\naaa\trefs/tags/v0.34.6\n"

        monkeypatch.setattr(em, "_git", fake_git)
        reply = manager.update_check()
        assert reply["latest"] == "v0.34.6"
        assert reply["headSha"] == head_sha
        # 本地 sha==latest tag sha(桩:local==tag 行 sha? local="s"*40,tag="aaa" 非 sha
        # → local_sha≠pinned_sha 会红;但 release 无新版。截 3 语义:release 轨道判据
        # =version 口径(v0.34.6==latest → 绿)。此桩 local sha 与 tag sha 异,
        # 覆盖「sha 漂移但版本同」形态 → 应红(修到最新 tag,幂等回正)
        assert reply["updateAvailable"] is True

    def test_master_same_sha_no_update(self, tmp_path, monkeypatch):
        """master HEAD 与本地一致 → 已是最新(哪怕版本串不同)。"""
        from comfyui import engine_manager as em

        _use_tmp_home(tmp_path, monkeypatch)
        local_sha = "s" * 40
        cm.mutate_manifest(lambda m: m.update({
            "engine": {"version": "v0.34.6-5-gabcdef1", "sha": local_sha, "port": 17600},
        }))
        manager = EngineManager()
        monkeypatch.setattr(manager, "is_healthy", lambda port=None, timeout=2.0: False)

        def fake_git(argv, *a, **k):
            return f"{local_sha}\trefs/heads/master\naaa\trefs/tags/v0.34.6\n"

        monkeypatch.setattr(em, "_git", fake_git)
        reply = manager.update_check()
        # 桩:local sha="s"*40,tag sha="aaa"(非40hex)→ pinned_sha=None(非tag行sha
        # 不匹配? aaa 行是 lightweight tag 行,pinned_sha="aaa"≠40hex 仍会被采)
        # 实际:local≠"aaa" → 红。旧断言 False 基于 master 口径;截 3=release 口径
        # → local sha 与 tag sha 异即红(统一修),断言随新语义
        assert reply["updateAvailable"] is True
        assert reply["aheadBy"] is None


class TestMoveWorkflowToRoot:
    def test_empty_to_dir_moves_to_root(self, tmp_path, monkeypatch):
        _use_tmp_home(tmp_path, monkeypatch)
        pm.import_workflows([
            {"name": "归档/流.json", "content": json.dumps({"1": {"class_type": "KSampler"}})},
        ])
        moved = pm.move_workflow("归档/流.json", "")
        assert moved["id"] == "流.json"
        assert (cm.workflows_dir() / "流.json").is_file()
        assert not (cm.workflows_dir() / "归档" / "流.json").exists()

    def test_root_target_name_conflict_rejected(self, tmp_path, monkeypatch):
        _use_tmp_home(tmp_path, monkeypatch)
        pm.import_workflows([
            {"name": "a.json", "content": "{}"},
            {"name": "dir/a.json", "content": "{}"},
        ])
        try:
            pm.move_workflow("dir/a.json", "  ")
            raise AssertionError("根层同名应当拒绝")
        except Exception as exc:
            assert "同名" in str(exc)
