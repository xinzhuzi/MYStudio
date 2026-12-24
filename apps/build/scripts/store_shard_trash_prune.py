#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""回收目录清理——IP/MA/backups/store/shard-trash/ 下应用自建的时间戳夹,过期的先归档、后删掉。

为什么要有它(1225):应用内保存发布新清单后,把被替掉的旧代次分片挪进 <项目根>/backups/store/shard-trash/<毫秒时间戳>/
(只挪不删,应用不自动清理)。活跃编辑时每分钟两三个夹,不清会一直涨(1225 实测 59 个夹 715 MB)。

清理口径:
  - 只认「应用自建」的夹:回收目录的直接子目录,名字是 13 位 ASCII 数字(毫秒时间戳)。别的名字(各场役自己挪进来的,如 speakerfix-*、
    app-save-orphans-*)、散件一律不碰,列在「将留」里。
  - 过期 = 夹的修改时间早于 --keep-days 天(缺省 7)。这段时间里的夹是「刚被替掉、可能还要回看」的。
  - 先归档后删:--archive-to <目录> 给了才允许删(--run)。归档目录不能落在回收目录里面,也不能落在 <项目根>/store 下面
    (那是真存盘)。归档件是一个 tar(保持夹内的相对路径),旁边一份逐文件 SHA-256 清单;两样落盘同步后回读校验——清单从盘上读,
    与归档逐件对(件数、名字、哈希),对不上一件不删。
  - 不带 --run 只干跑:把「将删」「将留」两份清单打出来。回收目录不存在时只打一行 {"absent": true}。
  - 删之前逐夹再核一遍盘上现状与定计划时一致(修改时间、件数、逐件大小与哈希);有一样对不上,这一个夹整个不删。
  - 删法:按清单逐件核哈希后删文件,再自下而上移除空目录。删的那一刻某一件内容变了,这一件留着、同夹其余照删(删掉的都在归档里);
    夹里出现清单外的东西,那东西留着、夹不拆。
  - 符号链接不跟、不删:过期夹里有符号链接或别的非常规文件(管道、设备),或回收目录路径上有任何一级是链接(Windows 上还有联结点,
    认联结点要 Python 3.12 起),整体停下、一件不删。

真存盘(IP/MA/store/studio-workflow)连读都不读——回收目录在存盘目录之外。
退出码:0=正常;1=有该删的没删成,删后核对不上,或碰上没料到的异常;2=命令行参数不合用法(argparse 自己给);
3=参数、环境、归档没写成或校验不过(一件不删)。

用法:
  python3 -I -B store_shard_trash_prune.py [--root <项目根>] [--keep-days 7]                        # 干跑
  python3 -I -B store_shard_trash_prune.py --archive-to <归档目录> [--keep-days 7] --run             # 归档后删
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import os
import re
import stat
import sys
import tarfile
import time
from pathlib import Path
from typing import NoReturn

DEFAULT_ROOT = os.environ.get("MYSTUDIO_PROJECT_DIR") or "/Users/zhengbingjin/Project/IP/MA"
TRASH_REL = os.path.join("backups", "store", "shard-trash")
STORE_REL = "store"
APP_FOLDER = re.compile(r"[0-9]{13}")
ENV_FAIL, DELETE_FAIL = 3, 1
LINK, ODD_FILE = -1, -2


def refuse(message: str) -> NoReturn:
    """参数、环境、归档没写成或校验不过:消息打到标准错误,退出码 3,一件不删。"""
    print(message, file=sys.stderr)
    raise SystemExit(ENV_FAIL)


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def is_link(path: Path) -> bool:
    """符号链接,或 Windows 上的联结点(Python 3.12 起 os.path.isjunction;更早的版本认不出,只认符号链接)。"""
    return os.path.islink(path) or getattr(os.path, "isjunction", lambda _p: False)(path)


def folder_files(path: Path) -> dict[str, int]:
    """夹内常规文件的相对路径 → 字节数。链接(文件的或目录的)记成 LINK、别的非常规文件记成 ODD_FILE:调用方据此整体停下。"""
    out: dict[str, int] = {}
    for current, dirs, files in os.walk(path):
        for name in dirs + files:
            full = Path(current) / name
            if is_link(full):
                out[full.relative_to(path).as_posix()] = LINK
        for name in files:
            full = Path(current) / name
            if is_link(full):
                continue
            if not stat.S_ISREG(full.lstat().st_mode):
                out[full.relative_to(path).as_posix()] = ODD_FILE
                continue
            out[full.relative_to(path).as_posix()] = full.stat().st_size
    return out


def classify(trash: Path, keep_days: int, now: float) -> dict:
    """回收目录下的每一项归到两类:expired(应用自建且过期)、kept(其余)。"""
    if is_link(trash) or not trash.is_dir():
        refuse(f"回收目录不是常规目录: {trash}")
    cutoff = now - keep_days * 86_400
    expired, kept = [], []
    for entry in sorted(os.scandir(trash), key=lambda e: e.name):
        if is_link(Path(entry.path)) or not entry.is_dir(follow_symlinks=False) or not APP_FOLDER.fullmatch(entry.name):
            kept.append(entry.name)
            continue
        mtime = entry.stat(follow_symlinks=False).st_mtime
        if mtime < cutoff:
            expired.append({"name": entry.name, "mtime": mtime})
        else:
            kept.append(entry.name)
    return {"expired": expired, "kept": kept}


def plan_removals(trash: Path, expired: list[dict]) -> list[dict]:
    """给每个过期夹记下删前要核对的现状:修改时间、逐件大小与哈希。"""
    plan = []
    for item in expired:
        folder = trash / item["name"]
        sizes = folder_files(folder)
        if any(size < 0 for size in sizes.values()):
            refuse(f"夹里有符号链接或非常规文件,说不清它是什么,整体停下、一件不删: {folder}")
        plan.append({**item, "files": {rel: {"size": size, "sha256": sha256_of(folder / rel)} for rel, size in sorted(sizes.items())}})
    return plan


def archive(plan: list[dict], trash: Path, archive_dir: Path, stamp: str) -> tuple[Path, Path]:
    """把将删的夹打成一个 tar,旁边写逐件哈希清单;两样落盘同步后回读校验。返回 (归档件, 清单)。"""
    archive_dir.mkdir(parents=True, exist_ok=True)
    archive_path = archive_dir / f"shard-trash-prune-{stamp}.tar"
    manifest_path = archive_dir / f"shard-trash-prune-{stamp}.sha256.json"
    if os.path.lexists(archive_path) or os.path.lexists(manifest_path):
        refuse(f"归档位置已经有东西,不覆盖: {archive_path}")
    # 硬链接按常规文件整份存(不存成「同另一件」的链接成员),回读校验才对得上。
    with tarfile.open(archive_path, "w", format=tarfile.PAX_FORMAT, dereference=True) as tar:
        for item in plan:
            tar.add(trash / item["name"], arcname=item["name"], recursive=True)
    manifest = {"created": stamp, "trash": str(trash), "folders": [item["name"] for item in plan],
                "files": {f"{item['name']}/{rel}": meta["sha256"] for item in plan for rel, meta in item["files"].items()}}
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    for target in (archive_path, manifest_path):
        with open(target, "rb") as handle:
            os.fsync(handle.fileno())
    verify_archive(archive_path, manifest_path)
    return archive_path, manifest_path


def verify_archive(archive_path: Path, manifest_path: Path) -> None:
    """回读校验:清单从盘上读(不认内存里那一份),与归档逐件对——件数、名字、哈希都得一致。"""
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        planned = manifest["files"]
    except (OSError, ValueError, KeyError, TypeError) as error:
        refuse(f"归档清单读不回来,校验不过: {manifest_path}({error})")
    seen: dict[str, str] = {}
    with tarfile.open(archive_path, "r") as tar:
        for member in tar:
            if member.isdir():
                continue
            if not member.isfile():
                refuse(f"归档里有非常规文件,校验不过: {member.name}")
            digest = hashlib.sha256()
            handle = tar.extractfile(member)
            assert handle is not None
            for chunk in iter(lambda: handle.read(1 << 20), b""):
                digest.update(chunk)
            seen[member.name] = digest.hexdigest()
    if seen == planned:
        return
    missing = sorted(set(planned) - set(seen))
    extra = sorted(set(seen) - set(planned))
    changed = sorted(name for name in seen if name in planned and seen[name] != planned[name])
    refuse(f"归档校验不过:清单里有而归档里没有 {len(missing)} 件、归档里多出 {len(extra)} 件、哈希不同 {len(changed)} 件;"
           f"例如 {', '.join((missing + extra + changed)[:3]) or '无'}")


def still_as_planned(folder: Path, item: dict) -> bool:
    """删前核对:还是那个夹、修改时间没动、逐件大小与哈希与定计划时相同。"""
    try:
        stat_of = os.lstat(folder)
    except OSError:
        return False
    if not os.path.isdir(folder) or is_link(folder) or abs(stat_of.st_mtime - item["mtime"]) >= 1:
        return False
    sizes = folder_files(folder)
    if sizes != {rel: meta["size"] for rel, meta in item["files"].items()}:
        return False
    return all(sha256_of(folder / rel) == meta["sha256"] for rel, meta in item["files"].items())


def remove_folder(folder: Path, item: dict, trash: Path) -> list[str]:
    """按清单逐件删,再自下而上移除空目录。删不动的、内容变了的、清单外的,都留着并报出来。"""
    if folder.parent != trash or not APP_FOLDER.fullmatch(folder.name) or is_link(folder):
        raise RuntimeError(f"不是回收目录下的应用自建夹,不删: {folder}")
    problems = []
    for rel in sorted(item["files"], reverse=True):
        target = folder / rel
        if is_link(target) or not target.is_file():
            problems.append(f"不在了或不是常规文件: {rel}")
            continue
        if sha256_of(target) != item["files"][rel]["sha256"]:
            problems.append(f"内容变了,留着: {rel}")
            continue
        try:
            target.unlink()
        except OSError as error:
            problems.append(f"删不掉,留着: {rel}({error.strerror})")
    # 自下而上。os.walk 交回的子目录名单是进来时记的(下面的可能刚被移走),所以只看此刻目录里还有没有东西。
    for current, _dirs, _files in os.walk(folder, topdown=False):
        here = Path(current)
        if any(here.iterdir()):
            problems.append(f"目录里还有清单外的东西或没删掉的件,留着: {here.relative_to(folder).as_posix() or '.'}")
            continue
        if here != folder or not problems:
            try:
                here.rmdir()
            except OSError as error:
                problems.append(f"目录移不掉,留着: {here.relative_to(folder).as_posix() or '.'}({error.strerror})")
    return problems


def inside(path: Path, directory: Path) -> bool:
    return path == directory or directory in path.parents


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="回收目录里应用自建的过期时间戳夹:先归档、后删。")
    parser.add_argument("--root", default=DEFAULT_ROOT, help="项目根(缺省 IP/MA;或用环境变量 MYSTUDIO_PROJECT_DIR)")
    parser.add_argument("--keep-days", type=int, default=7, help="最近多少天以内的夹留着(缺省 7)")
    parser.add_argument("--archive-to", help="归档目录:给了才允许 --run")
    parser.add_argument("--run", action="store_true", help="真删(必须同时给 --archive-to);不给只干跑")
    args = parser.parse_args(argv)
    if args.keep_days < 1:
        refuse("--keep-days 至少 1")
    root = Path(args.root).resolve()
    trash = root / TRASH_REL
    # 回收目录路径上一级是链接(Windows 上还有联结点;悬空的也算)就不进:说不清它指向哪里。
    for step in [root.joinpath(*TRASH_REL.split(os.sep)[:index]) for index in range(1, len(TRASH_REL.split(os.sep)) + 1)]:
        if os.path.lexists(step) and is_link(step):
            refuse(f"回收目录路径上有链接,不进: {step}")
    archive_dir = Path(args.archive_to).resolve() if args.archive_to else None
    # 参数先查完再说回收目录在不在:目录不在不是「没事」,参数不对照样得报出来。
    if args.run and archive_dir is None:
        refuse("--run 必须同时给 --archive-to(先归档后删)")
    if archive_dir is not None and (inside(archive_dir, trash) or inside(archive_dir, root / STORE_REL)):
        refuse(f"归档目录不能落在回收目录里面,也不能落在真存盘 {root / STORE_REL} 下面: {archive_dir}")
    if os.path.lexists(trash) and not trash.is_dir():
        refuse(f"回收目录的位置上不是目录: {trash}")
    if not trash.is_dir():
        print(json.dumps({"trash": str(trash), "absent": True}, ensure_ascii=False))
        return 0
    now = time.time()
    try:
        groups = classify(trash, args.keep_days, now)
        plan = plan_removals(trash, groups["expired"])
    except (OSError, tarfile.TarError) as error:
        refuse(f"回收目录读不了,整体停下、一件不删: {error}")
    summary = {"trash": str(trash), "keepDays": args.keep_days, "run": args.run,
               "remove": [{"name": item["name"], "modified": datetime.datetime.fromtimestamp(item["mtime"]).isoformat(timespec="seconds"),
                           "files": len(item["files"]), "bytes": sum(meta["size"] for meta in item["files"].values())} for item in plan],
               "keep": groups["kept"]}
    summary["removeTotals"] = {"folders": len(summary["remove"]), "files": sum(item["files"] for item in summary["remove"]),
                               "bytes": sum(item["bytes"] for item in summary["remove"])}
    if not args.run or not plan:
        print(json.dumps(summary, ensure_ascii=False, indent=1))
        return 0
    assert archive_dir is not None
    stamp = datetime.datetime.now().strftime("%Y%m%dT%H%M%S")
    try:
        archive_path, manifest_path = archive(plan, trash, archive_dir, stamp)
    except (OSError, tarfile.TarError) as error:
        refuse(f"归档没写成或读不回来,一件不删: {error}")
    summary["archive"] = {"tar": str(archive_path), "manifest": str(manifest_path), "bytes": archive_path.stat().st_size}
    failed = []
    for item in plan:
        folder = trash / item["name"]
        try:
            if not still_as_planned(folder, item):
                failed.append({"name": item["name"], "why": ["定计划之后盘上变了,整个夹没删"]})
                continue
            problems = remove_folder(folder, item, trash)
        except OSError as error:
            problems = [f"读不了或删不动,留着: {error}"]
        if problems:
            failed.append({"name": item["name"], "why": problems})
    # 删后只对计划里的夹:删成了的不在了,没删成的还在。这段时间里应用新存的夹不在对账之列(它在「将留」之外,本来就不该动)。
    remaining = {entry.name for entry in os.scandir(trash)}
    failed_names = {item["name"] for item in failed}
    summary["failed"] = failed
    summary["afterMatches"] = all((item["name"] in remaining) == (item["name"] in failed_names) for item in plan)
    print(json.dumps(summary, ensure_ascii=False, indent=1))
    return DELETE_FAIL if failed or not summary["afterMatches"] else 0


if __name__ == "__main__":
    sys.exit(main())
