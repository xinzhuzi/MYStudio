#!/usr/bin/env python3
"""campaigns/ 脚本仓库根层级核验(1217)。

1123 的 babb5da9e 把顶层带日期脚本 git mv 进 apps/build/scripts/campaigns/,目录深了一层。
仍按旧层数算仓库根的脚本把根算到 apps/(或把 apps 算到 apps/build/),运行即找不到文件,
而 --dry-run 往往只打印不读文件,照样报成功。

覆盖三种写法:NAME = Path(__file__).resolve().parents[N] …、NAME = os.path.dirname(os.path.dirname(…__file__))、
以及函数体内同样写法的绑定。判法不看写法、看用法:收集 NAME 在同一文件里(含绑定行)拼接的字面路径首段——
  - 首段是仓库顶层条目而不是 apps 的下一层(apps、docs、.trellis、.agents …)→ 当仓库根用,深度必须是 4;
  - 首段是 apps 的下一层而不是仓库顶层(backend、frontend、build、output)→ 当 apps/ 用,深度必须是 3;
  - 两层同名或都没有时,按完整字面路径在哪一层实际存在判;
  - 两种都有,或全文没有拼接字面路径 → 列出待人工看,不自动改。
深度按 Path.parents 的下标记:文件所在目录 = 0。

用法:python3 apps/build/scripts/campaigns_repo_root_check.py [--fix] [--json]
  默认只报告;--fix 把判错的绑定改成正确深度(只改下标,或给 dirname 套层数)。
退出码:有待修或待人工看的绑定时 1,否则 0。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
CAMPAIGNS = REPO / "apps" / "build" / "scripts" / "campaigns"
DEPTH = {"repo": 4, "apps": 3}  # campaigns/ 下脚本的 parents 下标
PARENTS_RE = r"Path\(__file__\)\.resolve\(\)\.parents\[(?P<n>\d+)\]"
DIRNAME_RE = r"(?:os\.path\.)?dirname\("
# 模块级或函数体内的绑定行(等号左侧单个名字)
BINDING_RE = re.compile(
    r"^(?P<indent>[ \t]*)(?P<name>[A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*[^=]+)?=\s*(?P<rhs>[^\n]+)$"
)


def top_level_sets() -> tuple[set[str], set[str]]:
    return {p.name for p in REPO.iterdir()}, {p.name for p in (REPO / "apps").iterdir()}


def classify(lit: str, repo_top: set[str], apps_children: set[str]) -> str:
    first = lit.strip().split("/")[0].split("\\")[0]
    # 工具点目录(.zcode/.trellis/.claude …)按仓库顶层算;apps 下偶有的同名件是本机杂物
    if first.startswith(".") and first in repo_top:
        return "repo"
    if first in repo_top and first not in apps_children:
        return "repo"
    if first in apps_children and first not in repo_top:
        return "apps"
    here, there = (REPO / lit).exists(), (REPO / "apps" / lit).exists()
    if here and not there:
        return "repo"
    if there and not here:
        return "apps"
    return "unknown"


def binding_depth(line: str) -> tuple[int, str, int] | None:
    """返回 (深度, 写法 'parents'|'dirname', 表达式起始列);不是路径绑定则 None。"""
    m = re.search(PARENTS_RE, line)
    if m:
        return int(m.group("n")), "parents", m.start()
    m = re.search(r"(?:os\.path\.)?dirname\((?:os\.path\.)?dirname\(", line)
    if m:
        k = line.count("dirname(")
        return k - 1, "dirname", m.start()
    return None


def scan_file(path: Path, repo_top: set[str], apps_children: set[str]) -> dict | None:
    lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    for lineno, line in enumerate(lines, 1):
        m = BINDING_RE.match(line)
        if not m:
            continue
        bd = binding_depth(line)
        if not bd:
            continue
        depth, form, col = bd
        name = m.group("name")
        lits: list[str] = [x for x in re.findall(r"/\s*[\"']([^\"']+)[\"']", line[col:])]
        body = "\n".join(lines)
        lits += re.findall(r"\b%s\s*/\s*[\"']([^\"']+)[\"']" % re.escape(name), body)
        lits += re.findall(r"join\(\s*%s\s*,\s*[\"']([^\"']+)[\"']" % re.escape(name), body)
        inferred = False
        if not lits:
            # 绑定名不直接拼字面路径(经函数参数间接拼):退而看全文里形如仓库相对路径的字符串字面量
            lits = [s for s in re.findall(r"[\"']([^\"'\n]+)[\"']", body) if "/" in s and not s.startswith(("http", "/"))]
            inferred = True
        uses: dict[str, list[str]] = {"repo": [], "apps": [], "unknown": []}
        for lit in lits:
            uses[classify(lit, repo_top, apps_children)].append(lit)
        has_repo, has_apps = bool(uses["repo"]), bool(uses["apps"])
        kind = "repo" if has_repo and not has_apps else "apps" if has_apps and not has_repo else "mixed" if has_repo else "none"
        target = DEPTH.get(kind)
        verdict = "manual" if target is None else ("ok" if depth == target else "needs_fix")
        return {
            "file": path.name, "line": lineno, "name": name, "form": form, "depth": depth, "kind": kind,
            "target": target, "verdict": verdict, "inferred": inferred, "repo_lits": sorted(set(uses["repo"]))[:5],
            "apps_lits": sorted(set(uses["apps"]))[:5], "unknown_lits": sorted(set(uses["unknown"]))[:5],
            "text": line.strip(),
        }
    return None


def apply_fix(p: Path, r: dict) -> None:
    lines = p.read_text(encoding="utf-8").splitlines(keepends=True)
    i = r["line"] - 1
    line = lines[i]
    if r["form"] == "parents":
        new = re.sub(r"Path\(__file__\)\.resolve\(\)\.parents\[%d\]" % r["depth"],
                     "Path(__file__).resolve().parents[%d]" % r["target"], line, count=1)
    else:
        start = re.search(r"(?:os\.path\.)?dirname\(", line).start()
        style = "os.path.dirname(" if line[start:].startswith("os.path.dirname(") else "dirname("
        bal, end, seen = 0, None, False
        for j in range(start, len(line)):
            if line[j] == "(":
                bal, seen = bal + 1, True
            elif line[j] == ")":
                bal -= 1
            if seen and bal == 0:
                end = j + 1
                break
        assert end is not None, (p.name, r["line"])
        extra = r["target"] + 1 - (r["depth"] + 1)
        assert extra > 0, (p.name, r["line"])
        new = line[:start] + style * extra + line[start:end] + ")" * extra + line[end:]
    assert new != line, (p.name, r["line"])
    lines[i] = new
    p.write_text("".join(lines), encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--fix", action="store_true")
    ap.add_argument("--json", action="store_true", help="machine-readable output")
    args = ap.parse_args()
    repo_top, apps_children = top_level_sets()
    files = sorted(CAMPAIGNS.glob("*.py"))
    rows = [r for r in (scan_file(f, repo_top, apps_children) for f in files) if r]
    by_verdict: dict[str, list[dict]] = {}
    for r in rows:
        by_verdict.setdefault(r["verdict"], []).append(r)
    summary = {k: len(v) for k, v in sorted(by_verdict.items())}
    summary["files_scanned"] = len(files)
    summary["bindings"] = len(rows)
    if args.json:
        print(json.dumps({"summary": summary, "rows": rows}, ensure_ascii=False, indent=1))
    else:
        print("campaigns_repo_root_check: 扫 %d 个 .py,%d 处路径绑定" % (len(files), len(rows)))
        print("  判定:", ", ".join("%s=%d" % kv for kv in summary.items() if not kv[0].startswith(("files", "bindings"))))
        for verdict in ("needs_fix", "manual"):
            for r in by_verdict.get(verdict, []):
                print("  [%s] %s:%d  %s  (深度 %d,当 %s 用,应为 %s · 拼仓库顶层 %s · 拼 apps 下层 %s)" % (
                    verdict, r["file"], r["line"], r["text"][:96], r["depth"], r["kind"], r["target"],
                    r["repo_lits"][:3], r["apps_lits"][:3]))
    if args.fix and by_verdict.get("needs_fix"):
        for r in by_verdict["needs_fix"]:
            apply_fix(CAMPAIGNS / r["file"], r)
        print("已改 %d 处绑定" % len(by_verdict["needs_fix"]))
    bad = len(by_verdict.get("needs_fix", [])) + len(by_verdict.get("manual", []))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
