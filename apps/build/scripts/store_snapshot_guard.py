#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""存盘快照守卫——IP/MA/store/studio-workflow 的「快照 / 审计 / 比对 / 锁死备份」。

为什么要有它(1128 事故):量产装机脚本把 Windows 存盘的清单整本盖到 Mac 在用存盘上,
应用启动存盘时按「清单未列=孤儿」清掉了首章 19 镜定稿分镜表;此前没有任何一份存盘快照,
丢失的分片无处可捞。规范见 .trellis/spec/guides/live-store-no-direct-write-guide.md。

快照放哪、留几份(2026-11-28 用户裁定):一律放外接盘 /Volumes/郑冰津/MA/快照/,给 Mac 本机盘省空间;
**任何时刻只保留一份最新快照**。新快照逐文件校验(数量/字节数/SHA-256)通过后才替换旧的;
新状态若比现有快照少东西(某章某域整域变少)则拒绝覆盖,除非显式 --force。
与快照比对只读快照说明里的小索引(presentByDomain),不扫外接盘上的上万个文件。

四件事:
  snapshot  把整份存盘拷到 <快照根>/<时间>-<标签>/。同一块 APFS 卷上用克隆(秒级、不占空间);
            跨盘(如外接 ExFAT 盘)是实拷。默认先审计:存盘不自洽(有登记缺失)时不给快照,
            除非 --allow-inconsistent 并把缺口记进 _meta.json。
  audit     只读核对:清单登记的分片是否都在盘上;盘上是否有未登记的分片;
            与现有快照比,有没有「某章某域整域变少」。任一项不对退出码非 0。
  lock      给一份备份加系统级「不可变」标记(chflags uchg):不可改、不可删。
            只对 APFS 卷上的备份件有效;ExFAT 外接盘不支持,会如实报失败。
  list      列出现有快照。

真存盘只读;本工具只往快照根(缺省外接盘)和被锁定的备份目录写。
退出码:0=正常;1=存盘不自洽或与快照比有丢失;3=参数/环境/拷贝校验失败。

外接盘不在(没挂上 /Volumes/郑冰津)时:snapshot 直接拒绝、不退回本机盘;此时也不许任何东西写存盘
(没有快照就没有回退路,见规范「盘不在=不写存盘」)。

用法:
  python3 -I -B store_snapshot_guard.py snapshot [--root <项目根>] [--label <标签>] [--allow-inconsistent] [--force]
  python3 -I -B store_snapshot_guard.py audit    [--root <项目根>] [--against <快照目录>]
  python3 -I -B store_snapshot_guard.py lock|unlock <目录>
  python3 -I -B store_snapshot_guard.py list
"""
from __future__ import annotations

import argparse
import datetime
import glob
import hashlib
import json
import os
import shutil
import subprocess
import sys

# 项目根:环境变量 MYSTUDIO_PROJECT_DIR 或 --root 可覆盖(换机器/换项目不必改脚本)
DEFAULT_ROOT = os.environ.get("MYSTUDIO_PROJECT_DIR") or "/Users/zhengbingjin/Project/IP/MA"
# 快照根:按用户裁定写死外接盘,不留可改参数(见文件头)
SNAPSHOT_DIR = "/Volumes/郑冰津/MA/快照"
STORE_REL = os.path.join("store", "studio-workflow")
META_NAME = "_meta.json"
APP_MARKS = ("漫影工作室.app/Contents/MacOS", "MYStudio.app/Contents/MacOS")
# pnpm dev 起的开发实例:进程是 …/Electron.app/Contents/MacOS/Electron,装机标记罩不到(1130 独立评审
# I2 指出的盲区,1230 补)。只认「可执行文件那一段以 Electron 二进制路径结尾、且整行带 mystudio」的行
# (小写比对):mystudio 来自检出目录名,别的项目的 Electron 不算;锚在可执行段是为了不让恰好带着这两个
# 词的检索/签名命令(rg、codesign…)被当成在驾(1230 评审建议 1)。
# 前提:Electron 二进制路径不含空白(按 ps 的空白切分取可执行段;本机检出路径都不含,含空白时会漏判)。
DEV_EXE_SUFFIX = "electron.app/contents/macos/electron"
DEV_APP_MARK = "mystudio"


def is_live_shard(name: str) -> bool:
    """存盘里参与清单核对的分片文件:排除清单自身、备份件、临时件。"""
    if not name.endswith(".json") or name == "manifest.json":
        return False
    return ".bak" not in name and ".tmp" not in name


def store_dir(root: str) -> str:
    return os.path.join(root, STORE_REL)


def app_running() -> list[str]:
    """应用是否在驾。排除 shell 包装行(检索命令文本里也含这些路径,1124 实录自匹配误停)。"""
    try:
        out = subprocess.run(["ps", "-axo", "pid=,command="], capture_output=True, text=True,
                             errors="replace", timeout=20).stdout
    except Exception as exc:  # noqa: BLE001 - ps 失败按「不知道」处理,交调用方判断
        return ["ps 失败: %r" % (exc,)]
    hits = []
    for line in out.splitlines():
        low = line.lower()
        parts = line.strip().split(None, 2)
        is_dev = len(parts) >= 2 and parts[1].lower().endswith(DEV_EXE_SUFFIX) and DEV_APP_MARK in low
        if not any(mark in line for mark in APP_MARKS) and not is_dev:
            continue
        if any(word in low for word in (" zsh -c", " bash -c", "ps -axo", "pgrep", "shell-snapshots", "grep ")):
            continue
        hits.append(line.strip()[:140])
    return hits


def scan(base: str) -> tuple[set[str], set[str]]:
    """返回 (清单登记的分片, 盘上实际的分片),均为相对 base 的正斜杠路径。"""
    with open(os.path.join(base, "manifest.json"), encoding="utf-8") as fh:
        manifest = json.load(fh)
    registered = {name for name in manifest["shards"] if is_live_shard(name)}
    on_disk = set()
    for path in glob.glob(os.path.join(base, "**", "*.json"), recursive=True):
        if is_live_shard(os.path.basename(path)):
            on_disk.add("/".join(os.path.relpath(path, base).split(os.sep)))
    return registered, on_disk


def domain_key(path: str) -> tuple[str, str]:
    """(章, 域):chapters/<章>/<域>-NNN-<哈希>.json → (<章>, <域>);根级分片 → ('(根)', <域>)。"""
    parts = path.split("/")
    domain = parts[-1][:-5].rsplit("-", 2)[0]
    chapter = parts[1] if len(parts) == 3 and parts[0] == "chapters" else "(根)"
    return chapter, domain


def domain_counts(paths) -> dict:
    """{ '章/域': 片数 }。分片换名(内容哈希变)不影响计数,所以按它比才不会把正常换代误报成丢失。"""
    out: dict = {}
    for path in paths:
        key = "%s/%s" % domain_key(path)
        out[key] = out.get(key, 0) + 1
    return out


def domain_losses(before: dict, after: dict) -> tuple[dict, dict]:
    """与快照比,返回 (丢失, 归并说明)。入参都是 domain_counts 的结果。

    章节域:分片数变少就算丢失(应用的窗口式写盘只重写当前章,其余章按名抄录,片数不该变)。
    根层域(core / *-shared 等由应用每次存盘重新归并的投影):片数变少多半是应用把重复副本并掉了
    (1128 实测:共享图工作流 2 片→1 片,是 19 个重复副本被清,对象一个没少),只有整域消失才算丢失;
    片数变少只作说明,不报警。"""
    lost, merged = {}, {}
    for key, count in before.items():
        now = after.get(key, 0)
        if now >= count:
            continue
        chapter = key.split("/", 1)[0]
        if chapter == "(根)" and now > 0:
            merged[key] = (count, now)
        else:
            lost[key] = (count, now)
    return lost, merged


def snapshot_present_counts(against: str) -> dict:
    """读一份快照的「每章每域几片」。优先读 _meta.json 里的小索引(快);
    旧快照没有索引时才退回逐个扫盘(外接盘上会很慢)。"""
    meta_path = os.path.join(against, META_NAME)
    if os.path.isfile(meta_path):
        with open(meta_path, encoding="utf-8") as fh:
            meta = json.load(fh)
        if isinstance(meta.get("presentByDomain"), dict):
            return meta["presentByDomain"]
    prev_reg, prev_disk = scan(os.path.join(against, "studio-workflow"))
    return domain_counts(prev_reg & prev_disk)


def sha256(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def is_locked(path: str) -> bool:
    try:
        return bool(os.stat(path).st_flags & 0x00000002)  # UF_IMMUTABLE
    except OSError:
        return False


def existing_snapshots(snap_root: str) -> list[str]:
    return sorted(p for p in glob.glob(os.path.join(snap_root, "*"))
                  if os.path.isdir(p) and not os.path.basename(p).startswith("."))


def check_store(base: str, against: str | None) -> tuple[int, dict]:
    """只读核对。返回 (状态码, 摘要)。状态码:0 一致;1 不自洽或有丢失;3 读不了。"""
    registered, on_disk = scan(base)
    missing = sorted(registered - on_disk)
    extra = sorted(on_disk - registered)
    summary = {"registered": len(registered), "onDisk": len(on_disk),
               "missing": len(missing), "extra": len(extra), "missingByDomain": {}, "losses": {}, "merged": {}}
    status = 0
    for path in missing:
        key = domain_key(path)
        summary["missingByDomain"]["%s/%s" % key] = summary["missingByDomain"].get("%s/%s" % key, 0) + 1
    if missing or extra:
        status = 1
    if against:
        losses, merged = domain_losses(snapshot_present_counts(against), domain_counts(registered & on_disk))
        summary["losses"] = losses
        summary["merged"] = merged
        if losses:
            status = 1
    return status, summary


def cmd_snapshot(args: argparse.Namespace) -> int:
    root = os.path.abspath(args.root)
    src = store_dir(root)
    snap_root = SNAPSHOT_DIR
    if not os.path.isfile(os.path.join(src, "manifest.json")):
        print("找不到存盘清单: %s" % os.path.join(src, "manifest.json"), file=sys.stderr)
        return 3
    if not os.path.isdir(snap_root):
        print("外接盘不在或快照目录不存在,不存快照(也不退回本机盘): %s" % snap_root, file=sys.stderr)
        return 3

    # 快照前审计:不自洽、或比现有快照还少东西,都不许拿它覆盖唯一的那份快照。
    previous = existing_snapshots(snap_root)
    against = previous[-1] if previous else None
    # --force 的本意是「不与现有快照比」。旧快照没有小索引时,比对要逐个扫外接盘(极慢),
    # 所以必须在比对之前就按开关短路,不能先比完再看开关。
    status, summary = check_store(src, None if args.force else against)
    if status != 0 and not (args.allow_inconsistent or args.force):
        print("拒绝快照:存盘当前不自洽或比现有快照少东西(见下)。确认要照这个状态留档,请加 --allow-inconsistent;"
              " 确认要用它替换现有快照,请加 --force。", file=sys.stderr)
        print(json.dumps(summary, ensure_ascii=False)[:1500], file=sys.stderr)
        return 1

    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    label = args.label or "snap"
    final = os.path.join(snap_root, "%s-%s" % (stamp, label))
    work = os.path.join(snap_root, ".incomplete-%s-%s" % (stamp, label))
    dest_store = os.path.join(work, "studio-workflow")
    os.makedirs(dest_store)
    try:
        same_volume = os.stat(src).st_dev == os.stat(snap_root).st_dev
        if same_volume:
            result = subprocess.run(["cp", "-cR", src + "/.", dest_store], capture_output=True, text=True)
            mode = "apfs-clone" if result.returncode == 0 else "copy"
            if result.returncode != 0:
                subprocess.run(["cp", "-R", src + "/.", dest_store], check=True)
        else:
            mode = "copy"
            subprocess.run(["cp", "-R", src + "/.", dest_store], check=True)
        # 逐文件校验:数量、字节数、SHA-256 全部一致才算数。
        src_files = sorted(os.path.relpath(p, src) for p in glob.glob(os.path.join(src, "**", "*"), recursive=True) if os.path.isfile(p))
        bad = []
        for rel in src_files:
            copied = os.path.join(dest_store, rel)
            if not os.path.isfile(copied) or os.path.getsize(copied) != os.path.getsize(os.path.join(src, rel)):
                bad.append(rel)
                continue
            if sha256(copied) != sha256(os.path.join(src, rel)):
                bad.append(rel)
        dst_files = [p for p in glob.glob(os.path.join(dest_store, "**", "*"), recursive=True) if os.path.isfile(p)]
        if bad or len(dst_files) != len(src_files):
            print("快照校验失败:不一致 %d 件,源 %d 件/副本 %d 件。示例: %s" % (
                len(bad), len(src_files), len(dst_files), bad[:5]), file=sys.stderr)
            return 3
        running = app_running()
        meta = {
            "createdAt": datetime.datetime.now().isoformat(timespec="seconds"),
            "label": label, "mode": mode, "verified": True, "files": len(src_files),
            "manifestSha256": sha256(os.path.join(dest_store, "manifest.json")),
            "registered": summary["registered"], "onDisk": summary["onDisk"],
            "registeredButMissing": summary["missing"], "unregisteredExtra": summary["extra"],
            "missingByDomain": summary["missingByDomain"], "appRunning": bool(running),
            "replaced": [os.path.basename(p) for p in previous],
        }
        # 「每章每域有几片」小索引:以后审计/快照前比对只读这个小文件,不必再扫外接盘上的上万个文件。
        _src_reg, _src_disk = scan(src)
        meta["presentByDomain"] = domain_counts(_src_reg & _src_disk)
        with open(os.path.join(work, META_NAME), "w", encoding="utf-8") as fh:
            json.dump(meta, fh, ensure_ascii=False, indent=1)
        os.rename(work, final)
    except Exception:
        shutil.rmtree(work, ignore_errors=True)
        raise
    print("快照完成并已逐文件校验: %s" % final)
    print("  方式 %s | 文件 %d | 登记 %d | 盘上 %d | 登记缺失 %d | 应用%s" % (
        mode, meta["files"], meta["registered"], meta["onDisk"], meta["registeredButMissing"],
        "在驾" if running else "未在驾"))
    # 只保留这一份:新的已校验通过,才删旧的。加了不可变标记的不动。
    for old in previous:
        if os.path.abspath(old) == os.path.abspath(final) or is_locked(old):
            continue
        shutil.rmtree(old, ignore_errors=True)
        print("  已替换旧快照: %s" % os.path.basename(old))
    return 0


def cmd_audit(args: argparse.Namespace) -> int:
    root = os.path.abspath(args.root)
    base = store_dir(root)
    if not os.path.isfile(os.path.join(base, "manifest.json")):
        print("找不到存盘清单: %s" % os.path.join(base, "manifest.json"), file=sys.stderr)
        return 3
    against = args.against or None
    if not against:
        previous = existing_snapshots(SNAPSHOT_DIR) if os.path.isdir(SNAPSHOT_DIR) else []
        against = previous[-1] if previous else None
    running = app_running()
    print("存盘: %s | 应用%s" % (base, "在驾" if running else "未在驾"))
    if against:
        print("对照快照: %s" % against)
    status, summary = check_store(base, against)
    print("清单登记 %d | 盘上实际 %d | 登记了但文件不在 %d | 盘上有但未登记 %d" % (
        summary["registered"], summary["onDisk"], summary["missing"], summary["extra"]))
    if summary["missingByDomain"]:
        print("  【登记缺失】按章/域:", "; ".join("%s×%d" % (k, v) for k, v in sorted(summary["missingByDomain"].items())))
    for key, (n, a) in sorted(summary.get("merged", {}).items()):
        print("  【说明·不算丢失】%s 分片 %d → %d:根层投影被应用重新归并(重复副本并掉);对象是否齐全要看该域内容" % (key, n, a))
    if summary["losses"]:
        total = sum(n - a for n, a in summary["losses"].values())
        print("  【与快照比有丢失】%d 个章/域变少,共少 %d 个分片:" % (len(summary["losses"]), total))
        for key, (n, a) in sorted(summary["losses"].items()):
            print("     %s: %d → %d" % (key, n, a))
    print("结论: %s" % ("一致" if status == 0 else "不一致(见上)"))
    return status


def _walk_paths(target: str, bottom_up: bool) -> list[str]:
    """锁定:由内到外(文件 → 子目录 → 目标目录本身,最外层也要锁,否则还能往里放新文件);解锁:由外到内。"""
    files, dirs = [], []
    for dirpath, dirpath_dirnames, filenames in os.walk(target):
        files.extend(os.path.join(dirpath, name) for name in filenames)
        dirs.extend(os.path.join(dirpath, name) for name in dirpath_dirnames)
    return files + dirs + [target] if bottom_up else [target] + dirs + files


def cmd_lock(args: argparse.Namespace, lock: bool) -> int:
    target = os.path.abspath(args.target)
    if not os.path.exists(target):
        print("目录不存在: %s" % target, file=sys.stderr)
        return 3
    real_store = store_dir(os.path.abspath(args.root))
    if target == real_store or target.startswith(real_store + os.sep):
        print("拒绝:目标在真存盘内(%s)。真存盘应用要写,只能锁备份件。" % target, file=sys.stderr)
        return 3
    flag = "uchg" if lock else "nouchg"
    paths = _walk_paths(target, bottom_up=lock)
    failed = [p for p in paths if subprocess.run(["chflags", flag, p], capture_output=True).returncode != 0]
    if failed:
        print("%s失败 %d/%d 项(卷不支持不可变标记时会这样,例如 ExFAT 外接盘)。示例: %s" % (
            "锁定" if lock else "解锁", len(failed), len(paths), failed[:2]), file=sys.stderr)
        return 3
    print("%s %s:处理 %d 项,全部成功" % ("已锁定" if lock else "已解锁", target, len(paths)))
    return 0


def cmd_list(args: argparse.Namespace) -> int:
    snap_root = SNAPSHOT_DIR
    snapshots = existing_snapshots(snap_root)
    if not snapshots:
        print("暂无快照: %s" % snap_root)
        return 0
    for entry in snapshots:
        meta = {}
        meta_path = os.path.join(entry, META_NAME)
        if os.path.isfile(meta_path):
            with open(meta_path, encoding="utf-8") as fh:
                meta = json.load(fh)
        print("%s | %s | 校验 %s | 文件 %s | 登记 %s 盘上 %s 登记缺失 %s | %s" % (
            os.path.basename(entry), meta.get("mode", "?"), "过" if meta.get("verified") else "未", meta.get("files", "?"),
            meta.get("registered", "?"), meta.get("onDisk", "?"), meta.get("registeredButMissing", "?"),
            "已锁定" if is_locked(entry) else "未锁"))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="存盘快照守卫(真存盘只读)")
    sub = parser.add_subparsers(dest="command", required=True)

    def add_common(p):
        # 快照根写死为外接盘(2026-11-28 用户裁定),不提供改到别处的参数:盘不在就不存快照。
        p.add_argument("--root", default=DEFAULT_ROOT, help="项目根(缺省 %s)" % DEFAULT_ROOT)

    p = sub.add_parser("snapshot", help="把整份存盘存为唯一的一份最新快照")
    add_common(p)
    p.add_argument("--label", default="")
    p.add_argument("--allow-inconsistent", action="store_true", help="存盘不自洽时仍快照(缺口记进 _meta.json)")
    p.add_argument("--force", action="store_true", help="新状态比现有快照少东西时仍替换")
    p = sub.add_parser("audit", help="核对清单与盘上文件,并与现有快照比")
    add_common(p)
    p.add_argument("--against", default="", help="对照哪份快照(缺省=现有那份)")
    for name in ("lock", "unlock"):
        p = sub.add_parser(name, help="给 APFS 卷上的备份件加/去不可变标记")
        p.add_argument("target")
        add_common(p)  # --root 只用来判「目标是否在真存盘内」
    p = sub.add_parser("list", help="列出现有快照")
    add_common(p)
    args = parser.parse_args()
    if args.command == "snapshot":
        return cmd_snapshot(args)
    if args.command == "audit":
        return cmd_audit(args)
    if args.command in ("lock", "unlock"):
        return cmd_lock(args, lock=args.command == "lock")
    return cmd_list(args)


if __name__ == "__main__":
    sys.exit(main())
