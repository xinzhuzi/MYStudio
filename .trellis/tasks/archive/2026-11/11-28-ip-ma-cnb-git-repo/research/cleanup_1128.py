#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""清理役执行脚本(任务 11-28-ip-ma-cnb-git-repo;2026-11-28 用户令:删 .bak 副本、视频、11-27 历史备份)。

硬规矩:
- 只删「留存集」清单里的文件(--set,一行一条相对路径),且删之前逐件证明「盘上这份 == 已推上远端的提交里的
  那份」(LFS 件比 sha256,普通件比 git 对象名)。证明不了就不删——保证删了也取得回。
- 清单里只要出现 store/studio-workflow/(应用在用存盘)下的路径,或与保留清单(--keep)重叠,直接拒绝。
- 逐件 os.remove,不用 rm -rf;目录只在清空后 os.rmdir(仅限历史备份目录)。
- 可重入:已经不在盘上的件跳过。

用法:
  python3 -I -B cleanup_1128.py check  --root <数据家> --set <留存集> --keep <保留清单> [--evidence <输出目录>]
  python3 -I -B cleanup_1128.py delete --root <数据家> --set <留存集> --keep <保留清单> [--evidence <输出目录>]

退出码:0 成功 / 1 核验不过或删除有错。
"""
from __future__ import annotations

import argparse
import hashlib
import os
import re
import subprocess
import sys
import time

LFS_HEAD = b"version https://git-lfs.github.com/spec/v1"
FORBIDDEN_PREFIX = "store/studio-workflow/"  # 应用在用存盘:清单里一件都不许有


def git(root: str, *args, inp=None) -> bytes:
    proc = subprocess.run(["git", "-C", root, *args], input=inp, capture_output=True)
    if proc.returncode != 0:
        raise SystemExit("git %s 失败(rc=%d):%s" % (" ".join(args[:3]), proc.returncode,
                                                   proc.stderr.decode("utf-8", "replace")[:400]))
    return proc.stdout


def read_lines(path: str) -> list:
    with open(path, encoding="utf-8") as fh:
        return [line.rstrip("\n") for line in fh if line.strip()]


def validate(rels: list, keep: list) -> None:
    assert len(set(rels)) == len(rels), "留存集有重复路径"
    for rel in rels:
        assert rel and not os.path.isabs(rel) and ".." not in rel.split("/") and "\\" not in rel, rel
        assert not rel.startswith(FORBIDDEN_PREFIX), "留存集碰到了应用在用存盘:%s" % rel
        for k in keep:
            is_dir = k.endswith("/")
            assert rel != k and not (is_dir and rel.startswith(k)), "留存集与保留清单重叠:%s" % rel


def sha256_file(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def git_blob_id(path: str) -> str:
    digest = hashlib.sha1()
    digest.update(b"blob %d\0" % os.path.getsize(path))
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def check(root: str, rels: list) -> list:
    """逐件证明「盘上这份 == 远端 HEAD 提交里的那份」;返回 [(路径, lfs|plain, oid, 字节)](只含还在盘上的)。"""
    head = git(root, "rev-parse", "HEAD").decode().strip()
    remote = git(root, "ls-remote", "origin", "refs/heads/main").decode().split()
    assert remote and remote[0] == head, "远端指针 %s ≠ 本地 HEAD %s:留存提交还没推上去,不许删" % (
        remote[0][:12] if remote else "(空)", head[:12])
    pending = [ln for ln in git(root, "lfs", "push", "--dry-run", "origin", "main").decode("utf-8", "replace").splitlines()
               if ln.startswith("push ")]
    assert not pending, "还有 %d 个大文件没传上去,不许删" % len(pending)
    assert git(root, "rev-parse", "--show-object-format").decode().strip() == "sha1"
    tracked = {}
    for item in git(root, "ls-files", "--stage", "-z").decode("utf-8").split("\0"):
        if item:
            meta, _, path = item.partition("\t")
            _mode, blob, stage = meta.split()
            assert stage == "0", "索引里有未合并的路径:%s" % path
            tracked[path] = blob
    existing = [r for r in rels if os.path.lexists(os.path.join(root, r))]
    rows, mismatch = [], []
    for i in range(0, len(existing), 512):
        part = existing[i:i + 512]
        data = git(root, "cat-file", "--batch", inp="".join(tracked[r] + "\n" for r in part if r in tracked).encode())
        pos = 0
        for rel in part:
            path = os.path.join(root, rel)
            assert rel in tracked, "不在已推送的提交里,删了就找不回:%s" % rel
            nl = data.index(b"\n", pos)
            size = int(data[pos:nl].split()[2])
            pos = nl + 1
            body = data[pos:pos + size]
            pos += size + 1
            on_disk = os.path.getsize(path)
            if body.startswith(LFS_HEAD):
                oid = re.search(rb"oid sha256:([0-9a-f]{64})", body).group(1).decode()
                kind = "lfs"
                same = sha256_file(path) == oid
            else:
                oid, kind = tracked[rel], "plain"
                same = git_blob_id(path) == oid
            if not same or (kind == "lfs" and int(re.search(rb"size (\d+)", body).group(1)) != on_disk):
                mismatch.append(rel)
            rows.append((rel, kind, oid, on_disk))
    assert not mismatch, "盘上内容与已推送的那份不一致,不许删:%s" % mismatch[:5]
    return rows


def keep_state(root: str, keep: list) -> dict:
    state = {}
    for k in keep:
        path = os.path.join(root, k)
        if k.endswith("/"):
            state[k] = sum(len(files) for _, _, files in os.walk(path)) if os.path.isdir(path) else -1
        else:
            state[k] = os.path.getsize(path) if os.path.isfile(path) else -1
    return state


def remove_emptied_backup_dirs(root: str, rels: list) -> list:
    """历史备份目录:先清其中的 .DS_Store,再自下而上把空目录移除;还留着东西的目录原样不动。"""
    dirs = sorted({"/".join(r.split("/")[:3]) for r in rels if r.startswith("backups/store/")}, key=len, reverse=True)
    removed = []
    for rel in dirs:
        base = os.path.join(root, rel)
        if not os.path.isdir(base):
            continue
        for dirpath, _dn, files in os.walk(base, topdown=False):
            for name in files:
                if name == ".DS_Store":
                    os.remove(os.path.join(dirpath, name))
            try:
                os.rmdir(dirpath)
                removed.append(os.path.relpath(dirpath, root).replace(os.sep, "/"))
            except OSError:
                pass  # 非空:留着
    return removed


def group_of(rel: str) -> str:
    if rel.lower().endswith((".mp4", ".mov", ".webm", ".avi", ".mkv")):
        return "video"
    return "hist" if rel.startswith("backups/store/") else "bak"


def main() -> int:
    ap = argparse.ArgumentParser(description="清理役执行脚本(只删留存集里、已证明可取回的文件)")
    ap.add_argument("cmd", choices=("check", "delete"))
    ap.add_argument("--root", required=True)
    ap.add_argument("--set", required=True)
    ap.add_argument("--keep", required=True)
    ap.add_argument("--evidence", default="")
    args = ap.parse_args()
    root = os.path.realpath(args.root)
    assert os.path.isdir(os.path.join(root, ".git")), "不是 git 仓库:%s" % root
    rels, keep = read_lines(args.set), read_lines(args.keep)
    validate(rels, keep)
    rows = check(root, rels)
    skipped = len(rels) - len(rows)
    print("核验通过:远端 HEAD = 本地 HEAD;待删 %d 件(已不在盘上跳过 %d 件),逐件与已推送内容一致" % (len(rows), skipped))
    by = {}
    for rel, _kind, _oid, size in rows:
        n, s = by.get(group_of(rel), (0, 0))
        by[group_of(rel)] = (n + 1, s + size)
    for name, (n, s) in sorted(by.items()):
        print("  %-6s %6d 件 %8.1f MB" % (name, n, s / 1024 / 1024))
    stamp = time.strftime("%Y%m%d-%H%M%S")
    if args.evidence:
        os.makedirs(args.evidence, exist_ok=True)
        with open(os.path.join(args.evidence, "cleanup-manifest-%s.tsv" % stamp), "w", encoding="utf-8") as fh:
            fh.write("path\tkind\toid\tbytes\n")
            for rel, kind, oid, size in rows:
                fh.write("%s\t%s\t%s\t%d\n" % (rel, kind, oid, size))
    if args.cmd == "check":
        return 0
    before = keep_state(root, keep)
    errors, removed, freed = [], 0, 0
    for rel, _kind, _oid, size in rows:
        path = os.path.join(root, rel)
        try:
            assert not os.path.islink(path), "是符号链接,不删"
            os.remove(path)
            removed, freed = removed + 1, freed + size
        except OSError as exc:
            errors.append("%s: %s" % (rel, exc))
    emptied = remove_emptied_backup_dirs(root, rels)
    still = [rel for rel, _k, _o, _s in rows if os.path.lexists(os.path.join(root, rel))]
    after = keep_state(root, keep)
    shrunk = [k for k in keep if after[k] < before[k]]
    print("已删 %d 件,释放 %.2f GB;移除空备份目录 %d 个;残留 %d 件;出错 %d 条" % (
        removed, freed / 1024 ** 3, len(emptied), len(still), len(errors)))
    for line in errors[:10]:
        print("  出错:", line)
    for line in still[:10]:
        print("  残留:", line)
    for line in shrunk[:10]:
        print("  保留项变少!!:", line, before[line], "→", after[line])
    print("空目录已移除:", ", ".join(sorted(set("/".join(d.split("/")[:3]) for d in emptied))) or "(无)")
    if args.evidence:
        with open(os.path.join(args.evidence, "cleanup-result-%s.txt" % stamp), "w", encoding="utf-8") as fh:
            fh.write("deleted=%d freed_bytes=%d removed_dirs=%d leftover=%d errors=%d keep_shrunk=%d\n"
                     % (removed, freed, len(emptied), len(still), len(errors), len(shrunk)))
            for d in emptied:
                fh.write("rmdir %s\n" % d)
    return 0 if not (errors or still or shrunk) else 1


if __name__ == "__main__":
    sys.exit(main())
