# Copyright (c) 2026 MYStudio
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
"""一镜到底-分段 图内扩写两节点契约 + 与 App TS 实现逐字对拍(12-15-multiseg-pe-in-graph)。

锁:
  ① 节点接口面:输入/输出名与类型、FUNCTION、永不抛错;
  ② Mark:真实标签行长提示词 → raw_prompt 与 TS buildMultisegExpandRawPrompt 逐字相同,
     plan 的段序/秒文本/段正文/声景与 TS 分段计划逐字相同;
  ③ Rebuild:各类扩写稿(正常两段/三段/带台词块/无台词段/空稿/标记数不符/时间不符/
     混进标签行/缺 [Shot 1])→ text 与 TS resolveMultisegSegmentTexts +
     withMultisegSegmentTexts 的产物逐字相同,status 与 TS fellBack 同值;
  ④ 解析失败回退:raw_prompt 原样、plan 置空、note 留痕;重建永不抛错。

对拍口径:用 node(经 apps/node_modules/.bin/vite-node 执行 TS)导出同一组夹具 JSON,
Python 在这里逐字比;不复制 TS 逻辑到 Python 侧。
"""
from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest

_HERE = Path(__file__).resolve()
_NODES = _HERE.parents[1] / "nodes"
_APPS = _HERE.parents[4]
sys.path.insert(0, str(_NODES))


def _load(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, _NODES / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_mark_module = _load("my_h3_multiseg_prompt_mark_under_test", "my_h3_multiseg_prompt_mark.py")
_rebuild_module = _load("my_h3_multiseg_prompt_rebuild_under_test", "my_h3_multiseg_prompt_rebuild.py")
MyH3MultisegPromptMark = _mark_module.MyH3MultisegPromptMark
MyH3MultisegPromptRebuild = _rebuild_module.MyH3MultisegPromptRebuild


@pytest.fixture(scope="module")
def ts_fixtures(tmp_path_factory: pytest.TempPathFactory) -> dict:
    """跑真实 TS 导出夹具(同一组输入,由前端实现给出期望值)。"""
    runner = _APPS / "node_modules" / ".bin" / "vite-node"
    assert runner.is_file(), f"缺少 TS 运行器 {runner}(前端依赖未安装?)"
    export = _HERE.parent / "h3_multiseg_pe_ts_export.ts"
    out = tmp_path_factory.mktemp("h3-pe-ts") / "fixtures.json"
    run = subprocess.run(
        [str(runner), "--config", "frontend/config/vite.config.ts",
         str(export.relative_to(_APPS)), str(out)],
        cwd=_APPS, capture_output=True, text=True, timeout=180,
    )
    assert run.returncode == 0, f"TS 夹具导出失败:\n{run.stderr[-3000:]}\n{run.stdout[-1000:]}"
    return json.loads(out.read_text(encoding="utf-8"))


def test_node_interface_contract():
    mark = MyH3MultisegPromptMark
    assert mark.RETURN_NAMES == ("raw_prompt", "plan", "total_seconds", "total_frames", "note",
                                 "aspect_w", "aspect_h")
    assert mark.RETURN_TYPES == ("STRING", "STRING", "FLOAT", "INT", "STRING", "INT", "INT")
    assert mark.FUNCTION == "mark"
    assert list(mark.INPUT_TYPES()["required"]) == ["text"]
    assert mark.INPUT_TYPES()["required"]["text"][0] == "STRING"

    rebuild = MyH3MultisegPromptRebuild
    assert rebuild.RETURN_NAMES == ("text", "status", "note")
    assert rebuild.RETURN_TYPES == ("STRING", "BOOLEAN", "STRING")
    assert rebuild.FUNCTION == "rebuild"
    assert list(rebuild.INPUT_TYPES()["required"]) == ["draft", "plan", "original"]


def test_mark_matches_ts(ts_fixtures: dict):
    node = MyH3MultisegPromptMark()
    for case in ts_fixtures["cases"]:
        raw_prompt, plan, total_seconds, total_frames, note, aspect_w, aspect_h = node.mark(case["longPrompt"])
        assert (aspect_w, aspect_h) == (16, 9), case["name"]
        assert note == "", case["name"]
        assert raw_prompt == case["markRawPrompt"], case["name"]
        parsed = json.loads(plan)
        assert parsed["segments"] == case["plan"]["segments"], case["name"]
        assert parsed["soundscape"] == case["plan"]["soundscape"], case["name"]
        expected_seconds = sum(float(segment["secondsText"]) for segment in case["plan"]["segments"])
        assert total_seconds == pytest.approx(expected_seconds), case["name"]
        assert total_frames == round(expected_seconds * 24), case["name"]


def test_rebuild_matches_ts(ts_fixtures: dict):
    mark = MyH3MultisegPromptMark()
    node = MyH3MultisegPromptRebuild()
    checks = 0
    for case in ts_fixtures["cases"]:
        _, plan, *_ = mark.mark(case["longPrompt"])
        for draft in case["drafts"]:
            text, status, note = node.rebuild(draft["draft"], plan, case["longPrompt"])
            assert text == draft["expectedText"], f"{case['name']}/{draft['label']}"
            assert status is draft["fellBack"], f"{case['name']}/{draft['label']}"
            if draft["fellBack"]:
                assert note, f"{case['name']}/{draft['label']} 回退须留痕"
            else:
                assert note == "", f"{case['name']}/{draft['label']}"
            checks += 1
    assert checks == 13, f"对拍用例数应为 13,实得 {checks}"
    # 守卫用例的期望方向(TS 给的值):ASCII 句中标签回退、全角句中标签放行、
    # 空段/台词改动回退、单段正常重建。
    drafts = {d["label"]: d for case in ts_fixtures["cases"] for d in case["drafts"]}
    assert drafts["label_ascii_in_body"]["fellBack"] is True
    assert drafts["label_fullwidth_in_body"]["fellBack"] is False
    assert drafts["empty_segment"]["fellBack"] is True
    assert drafts["dialogue_changed"]["fellBack"] is True
    assert drafts["valid"]["fellBack"] is False


def test_mark_keeps_blank_lines_in_segment_body():
    """段体里带空行时按 `^段N:` 锚点切块,不因空行误回退。"""
    text = (
        "段1:1.000秒\n[Shot 1] 第一行\n\n第二段体行\n\n"
        "段2:1.000秒\n[Shot 1] 第二段\n\n"
        "overall_soundscape: 静"
    )
    _, plan, _, _, note, _, _ = MyH3MultisegPromptMark().mark(text)
    assert note == ""
    segments = json.loads(plan)["segments"]
    assert len(segments) == 2
    assert segments[0]["text"] == "[Shot 1] 第一行\n\n第二段体行"
    assert segments[1]["text"] == "[Shot 1] 第二段"


def test_mark_falls_back_on_unparseable_text():
    node = MyH3MultisegPromptMark()
    text = "这是一段没有分段标签的普通提示词。"
    raw_prompt, plan, total_seconds, total_frames, note, aspect_w, aspect_h = node.mark(text)
    assert raw_prompt == text
    assert plan == ""
    assert (total_seconds, total_frames) == (0.0, 0)
    assert (aspect_w, aspect_h) == (16, 9)
    assert "overall_soundscape" in note or "分段" in note


def test_rebuild_never_raises_and_falls_back():
    node = MyH3MultisegPromptRebuild()
    original = "段1:1.000秒\n[Shot 1] 原文\n\noverall_soundscape: 静"
    for draft, plan in (("任意稿", "not json"), ("任意稿", ""), (None, None), ("", "{}")):
        text, status, note = node.rebuild(draft, plan, original)  # type: ignore[arg-type]
        assert (text, status) == (original, True)
        assert note
