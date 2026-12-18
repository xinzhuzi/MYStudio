#!/usr/bin/env python3
# Copyright (c) 2026 MYStudio
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""道劫底座字符串叶子镜像同步(1218 提示词刷新役,任务 12-18-qi21-lora-prompt-refresh)。

真源 qi21_bases.json#art_style_base.positive_text 已追加平色面句;本脚本把工作流库与
蓝图夹里**逐字等于旧底座全文**的字符串叶子换成现行底座全文(做法同 1018
qi21_anime_snapshots_1018.py:整串标量替换,连线/参数/拓扑零触碰)。

护栏:
  - 真源须已是新稿(含平色面句);旧底座全文=新稿去掉末句,不另立副本;
  - 只换 json.dumps(旧, ensure_ascii=False) 整串标量,长文内部片段不命中;
  - 换后 json.loads(新文本) 须等于「按树遍历只替换该标量」的结果(双路互证);
  - 写前复读原文防并行覆写;带备份与台账(apps/output/automation/qi21-refresh-1218/,
    复用 qi21_base_swap_tool.Tool);
  - 不分发、不提交、不动引擎与 models。

用法:
  python3 apps/build/scripts/campaigns/qi21_refresh_snapshots_1218.py          # 干跑:只报命中,零写入
  python3 apps/build/scripts/campaigns/qi21_refresh_snapshots_1218.py --apply  # 换血并写台账
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from qi21_base_swap_tool import ROOT, SOURCE, Tool  # noqa: E402

CAMPAIGN = "qi21-refresh-1218"
SCAN_DIRS = [ROOT / "apps/backend/comfyui/workflows", ROOT / "apps/backend/comfyui/my_nodes/subgraphs"]
FLAT_SENTENCE = "设色以平整色面为主体：每个物象先铺一整块固有色面，分染只在明暗交界处薄施一层、宽度约占该物象的两成，其余部位保持单色平整；全图渐变只出现在天空与雾霭。"


def base_texts() -> tuple[str, str]:
    """返回 (旧底座全文, 新底座全文);真源不在新稿形态即拒续。"""
    new = json.loads(SOURCE.read_text(encoding="utf-8"))["art_style_base"]["positive_text"]
    if not new.endswith(FLAT_SENTENCE) or new.count(FLAT_SENTENCE) != 1:
        raise SystemExit("拒续:真源 art_style_base.positive_text 不是「旧底座+平色面句」形态(并行态又变了)")
    return new[: -len(FLAT_SENTENCE)], new


def replace_leaves(value, old: str, new: str, at: str, hits: list):
    """按树遍历替换逐字等于旧底座的字符串叶子,记录字段路径。"""
    if isinstance(value, str):
        if value == old:
            hits.append(at)
            return new
        return value
    if isinstance(value, dict):
        return {k: replace_leaves(v, old, new, f"{at}.{k}", hits) for k, v in value.items()}
    if isinstance(value, list):
        return [replace_leaves(v, old, new, f"{at}[{i}]", hits) for i, v in enumerate(value)]
    return value


# 底座全文作为片段嵌在整段装配提示词里的画布(设定卡/MiniMax 文生图:提示词=生成器按
# 真源现装配,契约测试钉「件内提示词==生成器 _prompts()」);份数=改前实测,失配即拒续。
COMPOSED = {
    "apps/backend/comfyui/workflows/1_图片/QwenImage2.1/5_角色设定卡/道劫-角色设定卡-t2i.json": 6,
    "apps/backend/comfyui/workflows/1_图片/QwenImage2.1/5_角色设定卡/道劫-角色设定卡-i2i.json": 4,
    "apps/backend/comfyui/workflows/1_图片/MiniMax/5_角色设定卡/道劫-角色设定卡.json": 6,
    "apps/backend/comfyui/workflows/1_图片/MiniMax/1_文生图/道劫-t2i.json": 4,
}


_KEEP = "\x00已是新底座\x00"  # 旧底座是新底座的前缀:先护住已是新稿的片段,重跑幂等且不会叠句


def replace_inside(value, old: str, new: str, at: str, hits: list):
    """按树遍历替换字符串叶子内部的旧底座片段(整段装配提示词),记录字段路径与处数。"""
    if isinstance(value, str):
        guarded = value.replace(new, _KEEP)
        n = guarded.count(old)
        if n:
            hits.append((at, n))
            return guarded.replace(old, new).replace(_KEEP, new)
        return value
    if isinstance(value, dict):
        return {k: replace_inside(v, old, new, f"{at}.{k}", hits) for k, v in value.items()}
    if isinstance(value, list):
        return [replace_inside(v, old, new, f"{at}[{i}]", hits) for i, v in enumerate(value)]
    return value


def sync_composed(tool: Tool, old: str, new: str, apply: bool) -> list[dict]:
    rows: list[dict] = []
    for rel, expect in COMPOSED.items():
        path = ROOT / rel
        text = path.read_text(encoding="utf-8")
        hits: list = []
        expected = replace_inside(json.loads(text), old, new, "", hits)
        total = sum(n for _at, n in hits)
        if total == 0:
            if text.count(new) >= expect:
                continue  # 已是新稿,幂等跳过
            raise SystemExit(f"拒续:{path.name} 新旧底座片段皆不足 {expect}(并行态又变了)")
        if total != expect:
            raise SystemExit(f"拒续:{path.name} 旧底座片段 {total} 处 != 期望 {expect}(并行态又变了)")
        updated = text.replace(new, _KEEP).replace(old, new).replace(_KEEP, new)
        if json.loads(updated) != expected:
            raise SystemExit(f"拒续:{path.name} 整文替换结果与树遍历结果不一致")
        rows.append({"file": rel, "count": total, "fields": [at for at, _n in hits]})
        if apply:
            if path.read_text(encoding="utf-8") != text:
                raise SystemExit(f"拒续:{path.name} 读写窗口内被并行役改写")
            tool.ledger_write(path, updated.encode("utf-8"),
                              "装配提示词内底座片段镜像:只换字符串叶子内部,拓扑/参数零变动")
    return rows


def main(argv: list[str] | None = None) -> int:
    apply = "--apply" in (argv if argv is not None else sys.argv[1:])
    old, new = base_texts()
    old_scalar = json.dumps(old, ensure_ascii=False)
    new_scalar = json.dumps(new, ensure_ascii=False)
    tool = Tool({"out_dir": CAMPAIGN, "positive_new": new, "positive_old": old})
    tool.out.mkdir(parents=True, exist_ok=True)
    rows: list[dict] = []
    for directory in SCAN_DIRS:
        for path in sorted(directory.rglob("*.json")):
            text = path.read_text(encoding="utf-8")
            count = text.count(old_scalar)
            if not count:
                continue
            walked_hits: list[str] = []
            expected = replace_leaves(json.loads(text), old, new, "", walked_hits)
            updated = text.replace(old_scalar, new_scalar)
            if json.loads(updated) != expected:
                raise SystemExit(f"拒续:{path.name} 整串替换结果与树遍历结果不一致(并行态又变了)")
            rows.append({"file": str(path.relative_to(ROOT)), "count": count, "fields": walked_hits})
            if apply:
                if path.read_text(encoding="utf-8") != text:
                    raise SystemExit(f"拒续:{path.name} 读写窗口内被并行役改写")
                tool.ledger_write(path, updated.encode("utf-8"),
                                  "底座字符串叶子镜像:只换整串标量,拓扑/参数零变动")
    for row in rows:
        print(f"[{CAMPAIGN}] {row['file']}: {row['count']} 处 -> {row['fields']}")
    print(f"[{CAMPAIGN}] {'apply' if apply else 'dry-run'} 整串标量合计 {sum(r['count'] for r in rows)} 处 / {len(rows)} 件")
    composed = sync_composed(tool, old, new, apply)
    for row in composed:
        print(f"[{CAMPAIGN}] (装配提示词内片段) {row['file']}: {row['count']} 处 -> {row['fields']}")
    print(f"[{CAMPAIGN}] {'apply' if apply else 'dry-run'} 片段合计 {sum(r['count'] for r in composed)} 处 / {len(composed)} 件")
    if apply:
        (tool.out / "workflow-fields.json").write_text(
            json.dumps(rows + composed, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
