#!/usr/bin/env python3
"""文件清单记录与对照(任务 11-28-ip-ma-cnb-git-repo,Phase 2/3 用)。

用法:
  python3 -I manifest_tool.py make <root> <out.tsv>
      记「路径、大小、SHA-256」清单;跳过根层 .git 目录与所有 .DS_Store。
  python3 -I manifest_tool.py compare <before.tsv> <after.tsv> [--allow-changes]
      退出 0:gone 与 changed 均为空,且 added 恰为 ['.gitattributes', '.gitignore']。
      退出 1:任何数据文件消失或变化,或出现别的新增。
      --allow-changes:只报不拦(真库对照用,应用期间本来有文件在变),仍退出 0。
"""
from __future__ import annotations

import argparse
import hashlib
import os
import sys

ALLOWED_ADDED = [".gitattributes", ".gitignore"]


def make(root: str, out: str) -> int:
    n = 0
    with open(out, "w", encoding="utf-8") as fh:
        for dp, dn, fn in os.walk(root):
            if dp == root and ".git" in dn:
                dn.remove(".git")  # 清单只描述数据文件,不含仓库自身
            for name in sorted(fn):
                if name == ".DS_Store":
                    continue
                p = os.path.join(dp, name)
                h = hashlib.sha256()
                with open(p, "rb") as f:
                    for chunk in iter(lambda: f.read(1 << 20), b""):
                        h.update(chunk)
                fh.write("%s\t%d\t%s\n" % (os.path.relpath(p, root), os.path.getsize(p), h.hexdigest()))
                n += 1
    print("files:", n)
    return 0


def load(path: str) -> dict[str, tuple[str, str]]:
    d: dict[str, tuple[str, str]] = {}
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            parts = line.rstrip("\n").split("\t")
            if len(parts) == 3:
                d[parts[0]] = (parts[1], parts[2])
    return d


def compare(before_path: str, after_path: str, allow: bool) -> int:
    before, after = load(before_path), load(after_path)
    gone = sorted(set(before) - set(after))
    added = sorted(set(after) - set(before))
    changed = sorted(k for k in set(before) & set(after) if before[k] != after[k])
    print("gone:", gone if len(gone) <= 50 else gone[:50] + ["…(%d 件)" % len(gone)])
    print("added:", added)
    print("changed:", changed if len(changed) <= 50 else changed[:50] + ["…(%d 件)" % len(changed)])
    ok = not gone and not changed and added == ALLOWED_ADDED
    if ok:
        print("COMPARE_OK")
        return 0
    if allow:
        print("ALLOW-CHANGES: 只报告,不拦截")
        return 0
    print("COMPARE_FAIL: 数据文件被动过")
    return 1


def main() -> int:
    ap = argparse.ArgumentParser(description="文件清单记录与对照")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p_make = sub.add_parser("make", help="记清单(路径、大小、SHA-256)")
    p_make.add_argument("root")
    p_make.add_argument("out")
    p_cmp = sub.add_parser("compare", help="对照两份清单")
    p_cmp.add_argument("before")
    p_cmp.add_argument("after")
    p_cmp.add_argument("--allow-changes", action="store_true", help="只报不拦")
    ns = ap.parse_args()
    if ns.cmd == "make":
        return make(ns.root, ns.out)
    return compare(ns.before, ns.after, ns.allow_changes)


if __name__ == "__main__":
    sys.exit(main())
