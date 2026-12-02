# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""my_nodes 拷入链(plugin_manager.sync_my_nodes)测试。"""

from __future__ import annotations

import stat
from types import SimpleNamespace

import pytest

from comfyui import manifest as cm
from comfyui import plugin_manager as pm


@pytest.fixture()
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("MYSTUDIO_COMFYUI_HOME", str(tmp_path / "comfyui"))
    cm._read_cache.clear()
    yield tmp_path / "comfyui"
    cm._read_cache.clear()


def test_sync_copies_source_into_custom_nodes(home):
    result = pm.sync_my_nodes()
    target = home / "ComfyUI" / "custom_nodes" / pm.MY_DIR
    assert (target / "__init__.py").is_file()
    assert (target / "nodes" / "my_prompt.py").is_file()
    assert (target / "windows_process_identity.py").read_bytes() == (
        pm.my_source_dir() / "windows_process_identity.py"
    ).read_bytes()
    # 登录遮蔽扩展(09-10 云端收编):缺席=引擎侧封登录入口失效
    assert (target / "web" / "my_login_cloak.js").is_file()
    assert result["copied"] >= 4
    assert not (target / "tests").exists()  # 测试不进引擎
    assert not list(target.rglob("__pycache__"))  # 缓存不进引擎
    assert pm.my_sync_state()["synced"] is True


def test_sync_is_idempotent(home):
    pm.sync_my_nodes()
    first = pm.sync_my_nodes()
    assert first["copied"] >= 4  # 二次同步不炸不重复


def test_sync_overwrites_managed_files_and_preserves_extras(home):
    target = home / "ComfyUI" / "custom_nodes" / pm.MY_DIR
    extra = target / "nodes" / "external_1128_gate.py"
    extra.parent.mkdir(parents=True)
    extra.write_text("external node\n", encoding="utf-8")
    (target / "external").mkdir()
    (target / "external" / "keep.txt").write_text("keep\n", encoding="utf-8")
    (target / "__init__.py").write_text("stale\n", encoding="utf-8")
    (target / "nodes" / "my_prompt.py").write_text("stale\n", encoding="utf-8")
    (target / "tests").mkdir()
    (target / "tests" / "stale.py").write_text("stale test\n", encoding="utf-8")
    cache = target / "__pycache__"
    cache.mkdir()
    (cache / "stale.pyc").write_bytes(b"stale")

    pm.sync_my_nodes()

    source = pm.my_source_dir()
    assert (target / "__init__.py").read_bytes() == (source / "__init__.py").read_bytes()
    assert (target / "nodes" / "my_prompt.py").read_bytes() == (
        source / "nodes" / "my_prompt.py"
    ).read_bytes()
    assert extra.read_text(encoding="utf-8") == "external node\n"
    assert (target / "external" / "keep.txt").read_text(encoding="utf-8") == "keep\n"
    assert not (target / "tests").exists()
    assert not cache.exists()


def test_my_nodes_drifted_ignores_target_only_files(home):
    pm.sync_my_nodes()
    target = home / "ComfyUI" / "custom_nodes" / pm.MY_DIR
    (target / "nodes" / "external.py").write_text("external\n", encoding="utf-8")

    assert pm.my_nodes_drifted() is False


def test_my_nodes_drifted_detects_managed_file_change(home):
    pm.sync_my_nodes()
    target = home / "ComfyUI" / "custom_nodes" / pm.MY_DIR
    (target / "nodes" / "my_prompt.py").write_text("changed\n", encoding="utf-8")

    assert pm.my_nodes_drifted() is True


def test_sync_rejects_non_directory_target(home):
    target = home / "ComfyUI" / "custom_nodes" / pm.MY_DIR
    target.parent.mkdir(parents=True)
    target.write_text("keep\n", encoding="utf-8")

    with pytest.raises(pm.EngineOpError, match="运行位须为目录"):
        pm.sync_my_nodes()

    assert target.read_text(encoding="utf-8") == "keep\n"
    assert not list(target.parent.glob(f".{pm.MY_DIR}.tmp-*"))


def test_sync_rejects_managed_path_type_conflict(home):
    target = home / "ComfyUI" / "custom_nodes" / pm.MY_DIR
    conflict = target / "nodes" / "my_prompt.py"
    conflict.mkdir(parents=True)
    extra = conflict / "keep.txt"
    extra.write_text("keep\n", encoding="utf-8")

    with pytest.raises(pm.EngineOpError, match="托管路径类型冲突"):
        pm.sync_my_nodes()

    assert extra.read_text(encoding="utf-8") == "keep\n"
    assert not list(target.parent.glob(f".{pm.MY_DIR}.tmp-*"))


def test_sync_rejects_source_symlink_without_touching_target(home, tmp_path, monkeypatch):
    source = tmp_path / "source"
    source.mkdir()
    (source / "__init__.py").write_text("source\n", encoding="utf-8")
    external = tmp_path / "external.py"
    external.write_text("external\n", encoding="utf-8")
    (source / "linked.py").symlink_to(external)
    monkeypatch.setattr(pm, "my_source_dir", lambda: source)
    target = home / "ComfyUI" / "custom_nodes" / pm.MY_DIR

    with pytest.raises(pm.EngineOpError, match="源码位不可含链接"):
        pm.sync_my_nodes()

    assert external.read_text(encoding="utf-8") == "external\n"
    assert not target.exists()
    assert pm.my_nodes_drifted() is True


def test_sync_rejects_nested_target_symlink_and_preserves_extras(home, tmp_path):
    target = home / "ComfyUI" / "custom_nodes" / pm.MY_DIR
    target.mkdir(parents=True)
    extra = target / "keep.txt"
    extra.write_text("keep\n", encoding="utf-8")
    external = tmp_path / "external"
    external.mkdir()
    (external / "payload.py").write_text("external\n", encoding="utf-8")
    (target / "nodes").symlink_to(external, target_is_directory=True)

    with pytest.raises(pm.EngineOpError, match="运行位不可含链接"):
        pm.sync_my_nodes()

    assert extra.read_text(encoding="utf-8") == "keep\n"
    assert (external / "payload.py").read_text(encoding="utf-8") == "external\n"
    assert not list(target.parent.glob(f".{pm.MY_DIR}.tmp-*"))
    assert pm.my_nodes_drifted() is True


def test_sync_rejects_linked_custom_nodes_parent(home, tmp_path):
    external = tmp_path / "external"
    external.mkdir()
    custom_nodes = home / "ComfyUI" / "custom_nodes"
    custom_nodes.parent.mkdir(parents=True)
    custom_nodes.symlink_to(external, target_is_directory=True)

    with pytest.raises(pm.EngineOpError, match="运行位祖先不可含链接"):
        pm.sync_my_nodes()

    assert not (external / pm.MY_DIR).exists()
    assert not list(external.glob(f".{pm.MY_DIR}.tmp-*"))


def test_sync_rejects_windows_reparse_point(home, monkeypatch):
    target = home / "ComfyUI" / "custom_nodes" / pm.MY_DIR
    target.mkdir(parents=True)
    linked = target / "junction"
    linked.mkdir()
    original_lstat = type(home).lstat

    def lstat(path):
        if path == linked:
            return SimpleNamespace(st_mode=stat.S_IFDIR, st_file_attributes=0x400)
        return original_lstat(path)

    monkeypatch.setattr(type(home), "lstat", lstat)

    with pytest.raises(pm.EngineOpError, match="运行位不可含链接"):
        pm.sync_my_nodes()
    assert linked.is_dir()
    assert not list(target.parent.glob(f".{pm.MY_DIR}.tmp-*"))


def test_sync_rolls_back_when_stage_swap_fails(home, monkeypatch):
    target = home / "ComfyUI" / "custom_nodes" / pm.MY_DIR
    target.mkdir(parents=True)
    (target / "__init__.py").write_text("old\n", encoding="utf-8")
    extra = target / "external.txt"
    extra.write_text("keep\n", encoding="utf-8")
    original_rename = type(home).rename

    def fail_stage_rename(path, destination):
        if path.name.startswith(f".{pm.MY_DIR}.tmp-"):
            raise OSError("stage swap failed")
        return original_rename(path, destination)

    monkeypatch.setattr(type(home), "rename", fail_stage_rename)

    with pytest.raises(OSError, match="stage swap failed"):
        pm.sync_my_nodes()

    assert (target / "__init__.py").read_text(encoding="utf-8") == "old\n"
    assert extra.read_text(encoding="utf-8") == "keep\n"
    assert not list(target.parent.glob(f".{pm.MY_DIR}.tmp-*"))
    assert not list(target.parent.glob(f".{pm.MY_DIR}.previous-*"))
