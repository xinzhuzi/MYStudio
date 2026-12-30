#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""test_store_snapshot_dev_app —— 「应用在驾」判法罩不罩得住 pnpm dev 起的开发实例(1230)。

1130 独立评审 I2 指出的盲区:pnpm dev 起的实例进程是 …/Electron.app/Contents/MacOS/Electron,
store_snapshot.py 与 store_snapshot_guard.py 原先都只认装机包名,罩不到。这里给两件各补用例:
开发实例(可执行段以 Electron 二进制路径结尾、整行带 mystudio)算在驾;别的项目的 Electron 不算;检索用的
shell 包装行、恰好带着这两个词的检索/签名命令都不算。绝不触碰生产 IP/MA,ps/pgrep 一律打桩。

跑法:python3 -m pytest -q test_store_snapshot_dev_app.py -p no:cacheprovider
"""
from __future__ import annotations

import importlib.util
import subprocess
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
# 打桩的 ps 输出:101/202 装机包,303 开发实例(真形态:apps/node_modules/.pnpm 下的 Electron 二进制,
# 参数是「. --remote-debugging-port=…」,mystudio 只出现在二进制路径的检出目录名里),404 别的项目的
# Electron,505 检索包装行,606 小写路径的开发实例,707/708 恰好带着这两个词的检索/签名命令(可执行段
# 不是 Electron,不算在驾)
PS_OUT = "\n".join([
    "  101 /Applications/漫影工作室.app/Contents/MacOS/漫影工作室",
    "  202 /Applications/MYStudio.app/Contents/MacOS/MYStudio",
    "  303 /Users/u/Project/Github/MYStudio/apps/node_modules/.pnpm/electron@44.5.1/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron . --remote-debugging-port=9222",
    "  404 /Users/u/Project/Github/MYSSIA/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron .",
    "  505 zsh -c pgrep -f Electron.app/Contents/MacOS/Electron /x/MYStudio",
    "  606 /Users/u/zcode/mystudio-local/clone/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron --inspect",
    "  707 rg -n electron.app/contents/macos/electron /Users/u/Project/Github/MYStudio/apps",
    "  708 codesign -dvv /Users/u/Project/Github/MYStudio/apps/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
]) + "\n"


def load(name):
    path = SCRIPTS / (name + ".py")
    spec = importlib.util.spec_from_file_location(name + "_dev_app_peer", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def fake_run(monkeypatch, module, ps_out):
    """ps 给打桩输出;pgrep 一律回「没找到」(装机包那一步不命中,只考开发实例这一步)。"""
    def run(argv, **kwargs):
        if list(argv)[:2] == ["ps", "-axo"]:
            return subprocess.CompletedProcess(argv, 0, ps_out, "")
        return subprocess.CompletedProcess(argv, 1, "", "")
    monkeypatch.setattr(module.subprocess, "run", run)


def test_guard_counts_dev_instance_but_not_other_electron(monkeypatch):
    guard = load("store_snapshot_guard")
    fake_run(monkeypatch, guard, PS_OUT)
    pids = {line.split()[0] for line in guard.app_running()}
    assert pids == {"101", "202", "303", "606"}, pids


def test_guard_quiet_when_only_other_electron(monkeypatch):
    guard = load("store_snapshot_guard")
    fake_run(monkeypatch, guard, "\n".join(PS_OUT.splitlines()[3:5]) + "\n")
    assert guard.app_running() == []


def test_snapshot_tool_detects_dev_instance(monkeypatch):
    tool = load("store_snapshot")
    fake_run(monkeypatch, tool, PS_OUT)
    assert tool.detect_app("/Users/u/Project/IP/MA") == (True, 303, False)


def test_snapshot_tool_quiet_when_only_other_electron(monkeypatch):
    tool = load("store_snapshot")
    fake_run(monkeypatch, tool, "\n".join(PS_OUT.splitlines()[3:5]) + "\n")
    assert tool.detect_app("/Users/u/Project/IP/MA") == (False, None, False)


def test_snapshot_tool_installed_pattern_covers_renamed_bundle():
    tool = load("store_snapshot")
    assert "MYStudio.app/Contents/MacOS" in tool.APP_PGREP_PATTERN


def test_search_or_sign_commands_carrying_both_marks_are_not_the_app(monkeypatch):
    """可执行段不是 Electron 的行(rg、codesign)恰好带着两个标记,不算在驾(1230 评审建议 1)。"""
    only_tools = "\n".join(PS_OUT.splitlines()[6:8]) + "\n"
    guard = load("store_snapshot_guard")
    fake_run(monkeypatch, guard, only_tools)
    assert guard.app_running() == []
    tool = load("store_snapshot")
    fake_run(monkeypatch, tool, only_tools)
    assert tool.detect_app("/Users/u/Project/IP/MA") == (False, None, False)


def test_both_scripts_share_the_same_dev_marks():
    """两支脚本的口径必须一致:同一个可执行段后缀、同一个应用标记。"""
    assert load("store_snapshot_guard").DEV_EXE_SUFFIX == load("store_snapshot").DEV_EXE_SUFFIX
    assert load("store_snapshot_guard").DEV_APP_MARK == load("store_snapshot").DEV_APP_MARK
