#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ma_git_sync.py — 漫影数据家的 git「只进不退」备份工具(init / plan / push / verify)。

出处:.trellis/tasks/11-28-ip-ma-cnb-git-repo(prd.md R5–R22;design.md D2–D12、§4、§5)。

铁律:
- 数据零改动(R5):git 只读数据文件,只写数据家根下的 .git/、.gitignore、.gitattributes。
- 只进不退(R15/D8):一切 git 调用都过 run_git() 白名单;会改写工作区或历史的子命令一律拒绝。
- 逐字节入库(D4):.gitattributes 首行 `* -text` + 仓库本地 core.autocrlf=false,不做任何换行转换。
- 数据库一致副本(D5):SQLite 备份接口、30 秒上限、skip-worktree,不提交半截库。
- 密钥永不外发(R6/D7):提交前扫暂存区新增/变化文本,命中即拦(只报文件/行号/变量名)。
- 单件上限(R22/D12):不走 LFS 的普通 git 对象单件 ≤ 256 MiB(cnb 实测);超了提交前就拦,
  推送前再查一遍本地领先远端的提交(兜住工具之外的手工提交——超限对象一旦进了提交就永远推不上)。
- 正规路径守卫(R13/D7):推送前核对 realpath == 建仓时登记的 ma-sync.canonical-root,副本拒推。
- 代码不写死路径(R9):数据家位置由 --root / MYSTUDIO_PROJECT_DIR / 当前目录向上找。

闸门次序说明(按 implement.md §1.2 测试契约定):路径 → 控制文件(.gitignore/.gitattributes/仓库本地配置,
R16 三件)→ 远端地址 → [暂存] →
数据库 → 体积 → 密钥 → 提交自洽 → 提交 → 路径/远端地址/远端可见性重核 → 未推提交体积 → 推送 → 核验。
远端「可见性」固定在提交之后、推送之前核对(以及无变化分支里核对),不在暂存之前——
这既是 design D7「推送前重核」的落点,也让「被拦的推送不留半截工作区状态」可被测试断言。

用法:
  python3 -I -B apps/build/scripts/ma_git_sync.py init   --root <数据家> --repo <仓库名> \
      [--create-remote] [--credential-from <MYSSIA 路径>] [--remote-url <地址>]
  python3 -I -B apps/build/scripts/ma_git_sync.py plan   [--root <数据家>] [--paths <路径规格>...]
  python3 -I -B apps/build/scripts/ma_git_sync.py push   [--root <数据家>] [--paths <路径规格>...] [--message <说明>]
  python3 -I -B apps/build/scripts/ma_git_sync.py verify [--root <数据家>] [--full]

退出码:0 成功 / 1 被拦截或失败 / 3 环境错(找不到数据家、缺 git-lfs 等)。
可分支的失败在输出里打固定标记行:MA-SYNC: remote-permission-missing / remote-not-private /
store-inconsistent / secret-found / blob-too-large。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

# -I 模式下脚本目录不在 sys.path,手工补上以复用同目录的存盘守卫(不另写一套清单解析)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from store_snapshot_guard import is_live_shard  # noqa: E402

# ---------- 常量(design D3/D6/D8/D10/D11) ----------

ORG = "zhuhaichenjin"
CNB_HOST = "cnb.cool"
API_BASE = "https://api.cnb.cool"
BRANCH = "main"
STORE_REL = "store/studio-workflow"
REMOTE_DESC = "漫影工作室·道劫项目数据家的 git 备份(只进不退)"

EXIT_OK, EXIT_BLOCKED, EXIT_ENV = 0, 1, 3

GITATTRIBUTES_TEXT = """\
* -text
*.[pP][nN][gG] filter=lfs diff=lfs merge=lfs -text
*.[jJ][pP][gG] filter=lfs diff=lfs merge=lfs -text
*.[jJ][pP][eE][gG] filter=lfs diff=lfs merge=lfs -text
*.[wW][eE][bB][pP] filter=lfs diff=lfs merge=lfs -text
*.[gG][iI][fF] filter=lfs diff=lfs merge=lfs -text
*.[wW][aA][vV] filter=lfs diff=lfs merge=lfs -text
*.[mM][pP]3 filter=lfs diff=lfs merge=lfs -text
*.[fF][lL][aA][cC] filter=lfs diff=lfs merge=lfs -text
*.[oO][gG][gG] filter=lfs diff=lfs merge=lfs -text
*.[mM]4[aA] filter=lfs diff=lfs merge=lfs -text
*.[aA][aA][cC] filter=lfs diff=lfs merge=lfs -text
*.[sS][qQ][lL][iI][tT][eE] filter=lfs diff=lfs merge=lfs -text
*.[dD][bB] filter=lfs diff=lfs merge=lfs -text
*.[tT][aA][rR] filter=lfs diff=lfs merge=lfs -text
"""

GITIGNORE_TEXT = """\
# ---- macOS 系统缓存(2026-11-28 用户令:缓存不上传) ----
.DS_Store
._*
.Spotlight-V100
.fseventsd
.Trashes
.TemporaryItems
Thumbs.db
# ---- Python / 工具缓存 ----
__pycache__/
*.pyc
.pytest_cache/
.mypy_cache/
.ruff_cache/
# ---- 备份与副本一律不上传(2026-11-28 用户令「好好搞一下忽略」) ----
# 对齐应用自身约定(inventory-shared.ts BACKUP_SUFFIX_RE / BACKUP_ROOT_DIRS)并加宽:
# 任意层级的 backups/、visual-continuity-backups/、名字含 backup 的目录;应用与脚本会落的各类旧件后缀。
backups/
visual-continuity-backups/
*backup*/
*.bak
*.bak-*
*.pre-*
*.before-*
*.codex-*
*.smoke-*
*.old
*.orig
*.prev
*.backup
*~
*.swp
*.rej
*.tmp
*.temp
*.part
*.crdownload
# ---- 数据库临时件 ----
*.sqlite-journal
*.sqlite-wal
*.sqlite-shm
*.db-journal
*.db-wal
*.db-shm
# ---- 视频不上传(2026-11-28 用户裁定:太大,不适合;历史备份与视频已同日清理,取回办法见 数据来源记录.md) ----
*.mp4
*.mov
*.webm
*.avi
*.mkv
*.m4v
*.mpg
*.wmv
*.flv
# 这一个脚本里写死了 API 密钥(2026-11-28 扫描),永不入库
three-artifacts/tools/probe_private4.sh
"""

# 只进不退(R15 / design D8):只允许白名单内的 git 子命令;一切会改写工作区或历史的
# 子命令(checkout/reset/clean/stash/rebase/merge/pull/rm/mv/switch/restore、branch -D)
# 一律不在表内;push 的 --force/--mirror/--delete 由 _git_raw() 里的拒绝逻辑单独拦下。
ALLOWED_GIT = frozenset({
    "init", "config", "lfs", "remote", "add", "status", "ls-files", "diff",
    "ls-remote", "rev-parse", "show", "cat-file", "hash-object", "update-index",
    "commit", "push", "log", "rev-list", "check-attr", "check-ignore", "count-objects",
})

_LFS_POINTER_HEAD = b"version https://git-lfs.github.com/spec/v1"

# R22 / design D12:cnb 对不走 LFS 的普通 git 对象有单件 256 MiB 上限——官方文档没载,2026-11-28
# 留存推送被整次拒收实测(「the blob … size 348 MiB exceeded limit 256 MiB」)。LFS 对象不受此限
# (758 MB 的数据库走 LFS 正常上传)。超限对象一旦进了本地提交就永远推不上去,所以提交前必须拦。
MAX_PLAIN_BLOB = 256 * 1024 * 1024

# R16 的第三个控制文件「仓库配置」:建仓时写下的固定键值(单一真源,init 写入、闸门核对)。
# filter.lfs.required=true 是 git lfs install --local 写入的关键位——丢了它,大文件会以普通
# blob 混入普通 git 对象,破坏 D3/R8;ma-sync.canonical-root / ma-sync.remote-url 是每仓各异的
# 登记值,由路径闸门与远端闸门单独核对,不在此列。
_FIXED_LOCAL_CONFIG = (
    ("core.autocrlf", "false"),
    ("core.precomposeunicode", "true"),
    ("core.quotepath", "false"),
    ("lfs.concurrenttransfers", "8"),
    ("lfs.dialtimeout", "30"),
    ("lfs.tlstimeout", "30"),
    ("lfs.activitytimeout", "60"),
    ("lfs.transfer.maxretries", "8"),
    ("lfs.transfer.maxretrydelay", "10"),
    ("filter.lfs.required", "true"),
)


# ---------- 异常 ----------

class EnvError(Exception):
    """环境错(找不到数据家、git 失败、缺 git-lfs)→ 退出 3。"""


class Blocked(Exception):
    """被闸门拦下 → 退出 1;.gate 记是哪道闸门。"""

    def __init__(self, msg: str, gate: str = ""):
        super().__init__(msg)
        self.gate = gate


def _emit(msg: str) -> None:
    print(msg, flush=True)


# ---------- git 包装(白名单 + push 旗标拒绝) ----------

def _git_raw(root: str, args: tuple, input_bytes: bytes | None = None) -> bytes:
    if not args or args[0] not in ALLOWED_GIT:
        raise EnvError("git 子命令不在白名单,拒绝执行:%s" % (args[0] if args else "(空)"))
    if args[0] == "push":
        for a in args[1:]:
            # 拒绝逻辑:push 永不带这些旗标(只进不退,不做历史改写)
            if a == "-f" or a == "--mirror" or a == "--delete" or a.startswith("--force"):
                raise EnvError("push 永不允许 %s(只进不退)" % a)
    proc = subprocess.run(["git", "-C", root, *args], input=input_bytes, capture_output=True)
    if proc.returncode != 0:
        raise EnvError("git %s 失败(退出码 %d):%s"
                       % (args[0], proc.returncode, proc.stderr.decode("utf-8", "replace")[:500]))
    return proc.stdout


def run_git(root: str, *args: str, input_bytes: bytes | None = None) -> str:
    return _git_raw(root, args, input_bytes).decode("utf-8", "replace")


def run_git_bytes(root: str, *args: str) -> bytes:
    return _git_raw(root, args)


# ---------- 纯函数 ----------

def resolve_root(arg_root: str | None, env: dict, cwd: str) -> str:
    """数据家位置的解析顺序(D10):--root → MYSTUDIO_PROJECT_DIR → 当前目录向上找 git 仓。"""
    if arg_root:
        return arg_root
    given = env.get("MYSTUDIO_PROJECT_DIR") if env else None
    if given:
        return given
    cur = os.path.abspath(cwd)
    while True:
        if os.path.exists(os.path.join(cur, ".git")):
            return cur
        parent = os.path.dirname(cur)
        if parent == cur:
            raise EnvError("请指定数据家位置:--root <数据家> 或环境变量 MYSTUDIO_PROJECT_DIR")
        cur = parent


_SECRET_SHAPE_RULES = (
    ("智谱密钥形状", re.compile(r"[0-9a-fA-F]{32}\.[A-Za-z0-9]{16}\b")),
    ("sk- 前缀令牌", re.compile(r"\bsk-[A-Za-z0-9_-]{16,}\b")),
    ("JWT 形状", re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")),
    ("HF 令牌", re.compile(r"\bhf_[A-Za-z0-9]{20,}\b")),
    ("Bearer 令牌", re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._+/=-]{20,}")),
)
# 名字含 key/token/secret/password 的字面量赋值;值要够长,免得业务域键名(如 {"key": "storyboards"})误报
_ASSIGN_RE = re.compile(r"(?i)\b([A-Za-z_][A-Za-z0-9_]*(?:key|token|secret|password)[A-Za-z0-9_]*)\b\s*[=:]\s*[\"']([^\"']{16,})[\"']")
_LHS_RE = re.compile(r"([A-Za-z_][A-Za-z0-9_]*)\s*[=:]\s*[\"']?\s*$")


def _var_before(line: str, pos: int) -> str:
    m = _LHS_RE.search(line[:pos])
    return m.group(1) if m else ""


def find_secret_hits(data: bytes, extra_literals=()) -> list:
    """逐行扫密钥形状;返回 [(规则, 行号, 变量名)]。只报位置,调用方不得打印值。"""
    hits = []
    text = data.decode("utf-8", "replace")
    for lineno, line in enumerate(text.splitlines(), 1):
        for rule, rx in _SECRET_SHAPE_RULES:
            m = rx.search(line)
            if m:
                hits.append((rule, lineno, _var_before(line, m.start())))
        if "PRIVATE KEY-----" in line:
            hits.append(("私钥块", lineno, _var_before(line, 0)))
        m = _ASSIGN_RE.search(line)
        if m:
            hits.append(("敏感名赋值", lineno, m.group(1)))
        for lit in extra_literals:
            if lit and lit in line:
                hits.append(("仓库自有令牌", lineno, _var_before(line, line.find(lit))))
    return hits


def is_db_path(relpath: str) -> bool:
    return relpath.lower().endswith((".sqlite", ".db"))


def control_files_status(root: str) -> dict:
    out = {}
    for name, text in ((".gitignore", GITIGNORE_TEXT), (".gitattributes", GITATTRIBUTES_TEXT)):
        try:
            with open(os.path.join(root, name), encoding="utf-8") as fh:
                cur = fh.read()
        except FileNotFoundError:
            out[name] = "missing"
            continue
        out[name] = "ok" if cur == text else "changed"
    return out


def parse_pointer(text: str):
    """LFS 指针文本 → (oid, size);不是指针返回 None。"""
    if not text.startswith("version https://git-lfs.github.com/spec/v1"):
        return None
    oid = size = None
    for ln in text.splitlines():
        if ln.startswith("oid sha256:"):
            oid = ln.split(":", 1)[1].strip()
        elif ln.startswith("size "):
            try:
                size = int(ln.split(None, 1)[1])
            except (IndexError, ValueError):
                return None
    if oid is None or size is None:
        return None
    return oid, size


# ---------- 小工具 ----------

def _remove(path: str) -> None:
    try:
        os.remove(path)
    except FileNotFoundError:
        pass


def _sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while True:
            chunk = fh.read(1 << 20)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _sqlite_quick_check(path: str) -> str:
    if not os.path.isfile(path):
        return "(对象缺失)"
    try:
        con = sqlite3.connect(Path(os.path.abspath(path)).as_uri() + "?mode=ro", uri=True)
        try:
            return con.execute("PRAGMA quick_check").fetchone()[0]
        finally:
            con.close()
    except sqlite3.Error as exc:
        return "sqlite 错误:%s" % exc


def _lfs_object_path(root: str, oid: str) -> str:
    return os.path.join(root, ".git", "lfs", "objects", oid[0:2], oid[2:4], oid)


def _config_get(repo: str, key: str):
    try:
        val = run_git(repo, "config", "--local", "--get", key)
    except EnvError:
        return None
    val = val.strip()
    return val or None


def _require_repo(root: str) -> None:
    if not os.path.isdir(root):
        raise EnvError("数据家目录不存在:%s" % root)
    if not os.path.exists(os.path.join(root, ".git")):
        raise EnvError("%s 不是 git 仓库,请先运行 init" % root)


def _require_lfs() -> None:
    if shutil.which("git-lfs") is None:
        raise EnvError("本机没有 git-lfs,大文件链路不可用(安装后再来)")


# ---------- 部件:数据库一致副本(D5) ----------

def snapshot_sqlite(src: str, dst: str, deadline_s: float = 30.0) -> str:
    """SQLite 备份接口取一致副本写到 dst,返回副本 sha256;超时抛 Blocked(gate=数据库)。

    源库以只读 URI 打开(不写、不在数据家产生任何临时文件);超限即中止并清掉半截副本。
    """
    stop_at = time.monotonic() + deadline_s

    def _deadline(*_progress_args):
        if time.monotonic() >= stop_at:
            raise Blocked("数据库正被应用写入,取一致副本超过 %.0f 秒上限,本次不推" % deadline_s,
                          gate="数据库")

    parent = os.path.dirname(dst)
    if parent:
        os.makedirs(parent, exist_ok=True)
    src_con = sqlite3.connect(Path(os.path.abspath(src)).as_uri() + "?mode=ro", uri=True)
    dst_con = sqlite3.connect(dst)
    try:
        src_con.backup(dst_con, pages=512, progress=_deadline, sleep=0.2)
    except Exception:
        dst_con.close()
        src_con.close()
        _remove(dst)
        raise
    dst_con.close()
    src_con.close()
    return _sha256_file(dst)


def _staged_blobs(root: str, rels, chunk: int = 256) -> dict:
    """一次 cat-file --batch 取一批暂存区 blob(首推几万件时分批,内存有界)。"""
    out = {}
    for i in range(0, len(rels), chunk):
        part = rels[i:i + chunk]
        data = _git_raw(root, ("cat-file", "--batch"),
                        "".join(":%s\n" % r for r in part).encode("utf-8"))
        pos = 0
        for rel in part:
            nl = data.find(b"\n", pos)
            if nl < 0:
                break
            header = data[pos:nl].decode("utf-8", "replace").split()
            pos = nl + 1
            if len(header) == 2 and header[1] == "missing":
                out[rel] = None
                continue
            if len(header) < 3:
                out[rel] = None
                continue
            try:
                size = int(header[2])
            except ValueError:
                out[rel] = None
                continue
            out[rel] = data[pos:pos + size]
            pos += size + 1
    return out


def _stage_db_snapshots(root: str) -> None:
    """对每个入库数据库:取一致副本 → 与索引指针比 → 变了才重新入库;恒打 skip-worktree。"""
    tmpdir = os.path.join(root, ".git", "ma-sync", "tmp")
    tracked = [ln for ln in run_git(root, "ls-files").splitlines() if ln]
    for rel in [p for p in tracked if is_db_path(p)]:
        src = os.path.join(root, rel)
        if not os.path.isfile(src):
            continue
        dst = os.path.join(tmpdir, "db-" + rel.replace("/", "__"))
        sha = snapshot_sqlite(src, dst)
        try:
            cur = run_git_bytes(root, "show", ":%s" % rel)
        except EnvError:
            cur = b""
        ptr = parse_pointer(cur.decode("utf-8", "replace")) if cur else None
        if ptr and ptr[0] == sha:
            # 内容没变:一致副本已在库里,只保证 skip-worktree 位(普通 git add 不拿工作区文件盖它)
            run_git(root, "update-index", "--skip-worktree", rel)
            _remove(dst)
            continue
        with open(dst, "rb") as fh:
            payload = fh.read()
        blob = run_git(root, "hash-object", "-w", "--path=%s" % rel, "--stdin",
                       input_bytes=payload).strip()
        run_git(root, "update-index", "--add", "--cacheinfo", "100644,%s,%s" % (blob, rel))
        run_git(root, "update-index", "--skip-worktree", rel)
        state = _sqlite_quick_check(_lfs_object_path(root, sha))
        if state != "ok":
            raise Blocked("数据库 %s 的一致副本核验失败(quick_check=%s)" % (rel, state), gate="数据库")
        _emit("数据库已取一致副本入库:%s(sha256 %s…,quick_check ok)" % (rel, sha[:12]))
        _remove(dst)


# ---------- 部件:提交自洽门(R17/D7) ----------

def staged_store_consistency(root: str):
    """返回 (清单登记的分片, 暂存区的分片),均为相对 store/studio-workflow 的正斜杠路径。

    清单从暂存区读(git show :store/studio-workflow/manifest.json),不读工作区;
    索引里没有清单时返回两个空集(本次不核,如库里根本没有存盘)。
    """
    try:
        raw = run_git_bytes(root, "show", ":%s/manifest.json" % STORE_REL)
    except EnvError:
        return set(), set()
    try:
        names = json.loads(raw.decode("utf-8-sig")).get("shards", [])
    except ValueError:
        raise Blocked("存盘清单不是合法 JSON,不给提交", gate="存盘")
    registered = {n for n in names if isinstance(n, str) and is_live_shard(os.path.basename(n))}
    staged = set()
    prefix = STORE_REL + "/"
    for line in run_git(root, "ls-files", "--", STORE_REL).splitlines():
        rel = line[len(prefix):] if line.startswith(prefix) else line
        if is_live_shard(os.path.basename(rel)):
            staged.add(rel)
    return registered, staged


def _gate_store_consistency(root: str) -> None:
    reg = staged = set()
    for attempt in range(5):
        reg, staged = staged_store_consistency(root)
        if reg == staged:
            if reg or staged:
                _emit("提交自洽:登记 %d = 分片 %d" % (len(reg), len(staged)))
            return
        _emit("存盘不自洽:登记 %d ≠ 分片 %d,等 2 秒重新暂存重核(第 %d/5 次)"
              % (len(reg), len(staged), attempt + 1))
        if attempt < 4:
            time.sleep(2)
            run_git(root, "add", "-A", "--", STORE_REL)
    _emit("MA-SYNC: store-inconsistent")
    raise Blocked("提交自洽门拦下:清单登记 %d 件 ≠ 暂存分片 %d 件;仅登记 %s / 未登记 %s"
                  % (len(reg), len(staged), sorted(reg - staged)[:5], sorted(staged - reg)[:5]),
                  gate="存盘")


# ---------- 部件:密钥闸门(R6/D7) ----------

def _has_head(root: str) -> bool:
    try:
        run_git(root, "rev-parse", "--verify", "--quiet", "HEAD")
        return True
    except EnvError:
        return False


def _remote_head(root: str) -> str:
    out = run_git(root, "ls-remote", "origin", "refs/heads/%s" % BRANCH).split()
    return out[0] if out else ""


def _changed_staged(root: str):
    if _has_head(root):
        return [ln for ln in run_git(root, "diff", "--cached", "--name-only").splitlines() if ln]
    return [ln for ln in run_git(root, "ls-files", "--cached").splitlines() if ln]


# 误报白名单(2026-12-26 加,配 _gate_secrets)。逐条查过:11 处是「查密钥用的正则表达式原文」里含
# PRIVATE KEY----- 那串字样(剧本转译线的证据/审计脚本与报告),8 处是名字里带 key 的普通变量
# (model_key 一个文件路径、screen_keys 一个词表、nKeyError 是测试输出里的片段、onset_key /
# continuation_key 是词表键名)。没有一处是真密钥。
# 钉住方式:整份内容的 SHA-256 + 行号 + 规则。文件内容变了(哈希对不上)或新的行命中,一律照旧拦。
# 不改规则本身;只放这一份名单里的 (文件, 内容哈希, 行号, 规则)。
_SECRET_WHITE = {
    ("novel/adaptations/volume-03/chapter867/repair-r4-20261208/author-report.json", "f52240f4f0802b62153fc34dbcdacda4190996caad5b7f2e82105a45e159ef08"):
        {(1572, "私钥块"), (1585, "私钥块")},
    ("novel/adaptations/volume-03/chapter867/repair-r4-20261208/receipts/security-grep.json", "46a5b42e4dfac68f338085c863171f699814e7040cf06fa94327d5f2b03ac067"):
        {(10, "私钥块"), (23, "私钥块")},
    ("novel/adaptations/volume-03/chapter870/evidence/independent-r8/audit.py", "4f9f2eace7071fb4c784850ef30453cf890c0e42997f0ce7479f61c75ba11941"):
        {(223, "私钥块")},
    ("novel/adaptations/volume-03/chapter870/evidence/independent-r8/run01-audit.py", "3d94a7bb271e6fb3346334ceb954da6f8f77b3ed35c6bffcc7bafec3fa2f49db"):
        {(187, "私钥块")},
    ("novel/adaptations/volume-03/chapter870/evidence/independent-r8/run02-audit.py", "8316474a3b6c3106a8d189bb037b61c687bfc8e841b8503abe0dca156f4c11c1"):
        {(223, "私钥块")},
    ("novel/adaptations/volume-03/chapter870/evidence/independent-r8/run03-audit.py", "4f9f2eace7071fb4c784850ef30453cf890c0e42997f0ce7479f61c75ba11941"):
        {(223, "私钥块")},
    ("novel/adaptations/volume-03/chapter870/evidence/independent-r8/security-grep.json", "fd1494984bc28c0ef3456bfd4e8bc085158239b655b36f06680bad5be48e0199"):
        {(6, "私钥块")},
    ("novel/adaptations/volume-03/chapter894/evidence/research/chapter894-thread-author-20261212/repair_s15_6f41.py", "4150e07131e1de28a6d9558cb84d418a97a0946d50fcb6aade16e4696031cee5"):
        {(20, "敏感名赋值")},
    ("novel/adaptations/volume-03/chapter899/evidence/research/chapter899-independent-restarted-20261214/replay.py", "b78c8ab45f5781dfaa17e34f01732a0e33876891ace5897116ac7e34d7148cee"):
        {(29, "敏感名赋值")},
    ("novel/adaptations/volume-03/chapter906/evidence/research/chapter906-r3c-independent-20261205/commands.json", "fdae4b25fc23e9ea81a6b56b8a9825be5d20093598d122cf730f7d8ddb5c827b"):
        {(22, "私钥块")},
    ("novel/adaptations/volume-03/chapter906/evidence/research/chapter906-r3c-independent-20261205/finalize_evidence.py", "fbabd78b9ea511430136bb4563aa626214649f02872f3ad449472ac385cf3068"):
        {(103, "私钥块")},
    ("novel/adaptations/volume-03/chapter995/evidence/task/research/chapter995-native-actual-author-development-20261224/native-TDD-history.json", "6e39d44b4dd022205511535b6a1d431cd4b0336527214df3588c72fd80129e45"):
        {(202, "敏感名赋值"), (236, "敏感名赋值"), (531, "敏感名赋值"), (565, "敏感名赋值")},
    ("novel/adaptations/volume-03/chapter995/evidence/tools/vol3_chapter995_continuation_author_native_preflight_20261224.py", "fee49e141aec0baf7bc92b64d39d945940457604ca43ac444dea253b6a2b0186"):
        {(141, "敏感名赋值"), (142, "敏感名赋值")},
}


def _blob_sha256(blob: bytes) -> str:
    h = hashlib.sha256()
    h.update(blob)
    return h.hexdigest()


def _is_whitelisted(rel: str, blob: bytes, lineno: int, rule: str) -> bool:
    for (path, digest), lines in _SECRET_WHITE.items():
        if path == rel:
            return _blob_sha256(blob) == digest and (lineno, rule) in lines
    return False


def _gate_secrets(root: str) -> None:
    extra = []
    tok = local_token(root) or os.environ.get("CNB_TOKEN")
    if tok:
        extra.append(tok)
    changed = _changed_staged(root)
    problems = []
    for rel, blob in _staged_blobs(root, changed).items():
        if blob is None:
            continue
        if blob.startswith(_LFS_POINTER_HEAD):
            continue  # LFS 指针背后是媒体与数据库(库已逐格查过),不做文本规则扫描
        if b"\x00" in blob[:8192]:
            continue  # 二进制
        for rule, lineno, var in find_secret_hits(blob, extra_literals=extra):
            if _is_whitelisted(rel, blob, lineno, rule):
                continue
            problems.append("%s:%d 变量「%s」命中规则「%s」" % (rel, lineno, var or "?", rule))
    if problems:
        _emit("MA-SYNC: secret-found")
        for p in problems[:20]:
            _emit("  " + p)
        raise Blocked("密钥闸门拦下:%d 处命中(只报文件/行号/变量名,不报值)" % len(problems),
                      gate="密钥")
    _emit("密钥闸门:暂存新增/变化内容 0 命中(扫 %d 件)" % len(changed))


# ---------- 部件:体积闸门(R22/D12) ----------

_OID_RE = re.compile(r"[0-9a-f]{40}|[0-9a-f]{64}")


def _mib(n: float) -> str:
    return "%.0f MiB" % (n / 1024 / 1024)


def _added_staged(root: str) -> list:
    """暂存区里新增/改写的路径(不含删除);首次提交尚无 HEAD 时取全部已暂存路径。"""
    if _has_head(root):
        raw = _git_raw(root, ("diff", "--cached", "--name-only", "--diff-filter=AM", "-z"))
    else:
        raw = _git_raw(root, ("ls-files", "--cached", "-z"))
    return [p for p in raw.decode("utf-8", "replace").split("\0") if p]


def oversize_blobs(root: str, specs: dict, limit: int | None = None) -> list:
    """specs:{对象名或「:路径」: 给人看的名字};返回其中字节数超过 limit 的 blob [(名字, 字节数)]。

    只用 cat-file --batch-check 读对象头取大小,不读内容——几百 MiB 的对象也只是一次头读。
    LFS 指针只有百来字节,天然不会超限,不必单独判断。
    """
    limit = MAX_PLAIN_BLOB if limit is None else limit
    names = list(specs)
    big = []
    for i in range(0, len(names), 4096):
        part = names[i:i + 4096]
        out = _git_raw(root, ("cat-file", "--batch-check"),
                       "".join(s + "\n" for s in part).encode("utf-8"))
        for spec, line in zip(part, out.decode("utf-8", "replace").splitlines()):
            fields = line.split()
            if len(fields) >= 3 and fields[1] == "blob" and int(fields[2]) > limit:
                big.append((specs[spec], int(fields[2])))
    return big


def _report_oversize(big: list) -> None:
    _emit("MA-SYNC: blob-too-large")
    for name, size in big[:20]:
        _emit("  %s  %s" % (name, _mib(size)))
    if len(big) > 20:
        _emit("  …(共 %d 件)" % len(big))


def _gate_blob_size(root: str) -> None:
    """提交前:暂存区里新增/改写的普通对象不许超限——超限对象一进提交就永远推不上去。"""
    big = oversize_blobs(root, {":%s" % p: p for p in _added_staged(root)})
    if big:
        _report_oversize(big)
        raise Blocked("体积闸门拦下:%d 件普通对象超过单件上限 %s,远端会整次拒收;"
                      "给它们加 LFS 规则(.gitattributes)或排除后再推" % (len(big), _mib(MAX_PLAIN_BLOB)),
                      gate="体积")


def _ref_exists(root: str, ref: str) -> bool:
    try:
        run_git(root, "rev-parse", "--verify", "--quiet", ref)
        return True
    except EnvError:
        return False


def _unpushed_oversize(root: str) -> list:
    """本地领先远端的提交里超限的普通对象 [(路径或对象名, 字节数)];远端跟踪引用还不存在时查全部历史。

    rev-list --objects -z 的输出有两种形态,都认:本机 git 是「对象名」与「path=路径」各占一段;
    旧式 git 是「对象名 空格 路径」同一段。
    """
    base = "refs/remotes/origin/%s" % BRANCH
    rng = ("%s..HEAD" % base) if _ref_exists(root, base) else "HEAD"
    names, cur = {}, ""
    for field in _git_raw(root, ("rev-list", "--objects", "-z", rng)).decode("utf-8", "replace").split("\0"):
        if not field:
            continue
        oid, sep, rest = field.partition(" ")
        if not sep and _OID_RE.fullmatch(field):
            cur = field
            names.setdefault(field, field)
        elif sep and _OID_RE.fullmatch(oid):
            names[oid] = rest or oid
        elif field.startswith("path=") and cur:
            names[cur] = field[5:]
    return oversize_blobs(root, names)


def _lfs_filter_attrs(root: str, rels) -> dict:
    """{路径: filter 属性值}(走 LFS 的路径值为 lfs);check-attr -z,路径含空格/中文也稳。"""
    out = {}
    for i in range(0, len(rels), 256):
        part = rels[i:i + 256]
        raw = _git_raw(root, ("check-attr", "-z", "filter", "--", *part))
        items = raw.decode("utf-8", "replace").split("\0")
        for j in range(0, len(items) - 2, 3):
            out[items[j]] = items[j + 2]
    return out


# ---------- 部件:其余闸门(路径 / 控制文件 / 远端) ----------

def _gate_path(root: str) -> None:
    real = os.path.realpath(root)
    canonical = _config_get(root, "ma-sync.canonical-root")
    if not canonical:
        raise Blocked("这个仓库不是 ma_git_sync 初始化的数据家(缺 ma-sync.canonical-root)", gate="路径")
    top = os.path.realpath(run_git(root, "rev-parse", "--show-toplevel").strip())
    if canonical != real or top != real:
        raise Blocked("当前目录不是登记的正规路径(登记=%s,当前=%s),副本不许推" % (canonical, real),
                      gate="路径")


def _local_config_status(root: str) -> dict:
    """R16 第三件控制文件(仓库本地配置)的核对结果:{键: ok|missing|changed}。"""
    out = {}
    for key, want in _FIXED_LOCAL_CONFIG:
        got = _config_get(root, key)
        out[key] = "ok" if got == want else ("missing" if got is None else "changed")
    return out


def _repair_local_config(root: str) -> None:
    for key, val in _FIXED_LOCAL_CONFIG:
        run_git(root, "config", "--local", key, val)
    run_git(root, "lfs", "install", "--local")  # 重装过滤器,补全 clean/smudge/process/required


def _gate_control_files(root: str) -> None:
    status = control_files_status(root)
    texts = {".gitignore": GITIGNORE_TEXT, ".gitattributes": GITATTRIBUTES_TEXT}
    for name, state in status.items():
        if state != "ok":
            with open(os.path.join(root, name), "w", encoding="utf-8") as fh:
                fh.write(texts[name])
            _emit("控制文件 %s 状态=%s,已写回内置全文后继续" % (name, state))
    cfg_bad = [k for k, s in _local_config_status(root).items() if s != "ok"]
    if cfg_bad:
        _emit("仓库本地配置被改动或缺失:%s,已写回建仓值" % ", ".join(cfg_bad))
        _repair_local_config(root)
    bad = ([n for n, s in control_files_status(root).items() if s != "ok"]
           + [k for k, s in _local_config_status(root).items() if s != "ok"])
    if bad:
        raise Blocked("控制文件无法恢复:%s" % bad, gate="控制文件")


def _gate_remote_address(root: str) -> str:
    origin = run_git(root, "remote", "get-url", "origin").strip()
    reg = _config_get(root, "ma-sync.remote-url")
    if not reg or origin != reg:
        raise Blocked("远端地址与登记不一致(origin=%s,登记=%s)" % (origin, reg), gate="远端")
    if reg.startswith("https://"):
        if not re.match(r"^https://%s/%s/[A-Za-z0-9._-]+$" % (re.escape(CNB_HOST), ORG), reg):
            raise Blocked("https 远端必须正好是 https://%s/%s/<仓库名>,现在是 %s" % (CNB_HOST, ORG, reg),
                          gate="远端")
    elif not reg.startswith("file://"):
        # D10:--remote-url 只用于副本演练的 file:// 本地替身裸仓;其余协议(ssh 等)无私有性可言,一律拦
        raise Blocked("远端地址只允许 https://%s/%s/<仓库名> 或 file:// 本地演练裸仓,现在是 %s"
                      % (CNB_HOST, ORG, reg), gate="远端")
    return reg


def _gate_visibility(root: str) -> None:
    reg = _config_get(root, "ma-sync.remote-url")
    if not reg or not reg.startswith("https://"):
        return  # file:// 本地替身裸仓(副本演练)没有可见性可言
    name = reg.rstrip("/").split("/")[-1]
    token = local_token(root) or os.environ.get("CNB_TOKEN")
    if not token:
        _emit("MA-SYNC: remote-not-private")
        raise Blocked("没有配置令牌,无法核对远端可见性,拒绝推送(失败关闭)", gate="远端")
    vis = remote_visibility(token, "%s/%s" % (ORG, name))
    if not isinstance(vis, dict) or vis.get("visibility_level") != "Private":
        _emit("MA-SYNC: remote-not-private")
        raise Blocked("远端 %s/%s 不是私有仓库(或查不到),拒绝推送" % (ORG, name), gate="远端")
    _emit("远端已确认私有")


# ---------- 部件:并发锁(R20) ----------

def _pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


class _Lock:
    def __init__(self, root: str):
        self.path = os.path.join(root, ".git", "ma-sync", "lock")
        self.held = False

    def acquire(self):
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        if os.path.exists(self.path):
            try:
                with open(self.path, encoding="utf-8") as fh:
                    pid = int(fh.read().strip() or "0")
            except (OSError, ValueError):
                pid = 0
            if pid > 0 and _pid_alive(pid):
                raise Blocked("已有推送在进行(pid %d),本次拒绝" % pid, gate="并发")
        with open(self.path, "w", encoding="utf-8") as fh:
            fh.write("%d\n" % os.getpid())
        self.held = True

    def release(self):
        if self.held:
            _remove(self.path)
            self.held = False


# ---------- 部件:进度与体积报告 ----------

def _record(root: str, entry: dict) -> None:
    d = os.path.join(root, ".git", "ma-sync")
    fp = os.path.join(d, "progress.json")
    try:
        os.makedirs(d, exist_ok=True)
        logs = []
        if os.path.exists(fp):
            with open(fp, encoding="utf-8") as fh:
                logs = json.load(fh)
        logs.append(dict({"time": time.strftime("%Y-%m-%d %H:%M:%S")}, **entry))
        with open(fp, "w", encoding="utf-8") as fh:
            json.dump(logs, fh, ensure_ascii=False, indent=1)
    except (OSError, ValueError):
        pass  # 记录失败不影响推送本身


def _report_sizes(root: str) -> None:
    for label, sub in (("git 对象", ("objects",)), ("LFS 对象", ("lfs", "objects"))):
        p = os.path.join(root, ".git", *sub)
        if not os.path.isdir(p):
            _emit("%s 体积:0.00 GiB(尚无)" % label)
            continue
        try:
            out = subprocess.run(["du", "-sk", p], capture_output=True, text=True, check=True).stdout
            gib = int(out.split()[0]) / 1024 / 1024
        except (subprocess.SubprocessError, ValueError, IndexError):
            _emit("%s 体积:(du 失败,略)" % label)
            continue
        warn = ";已 ≥ 80 GiB,接近免费额度上限" if gib >= 80 else ""
        _emit("%s 体积:%.2f GiB%s" % (label, gib, warn))


# ---------- 部件:cnb API(D11) ----------

def _request_json(method: str, url: str, token: str, body=None):
    data = None
    headers = {"Authorization": "Bearer %s" % token}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            code, raw = resp.status, resp.read()
    except urllib.error.HTTPError as exc:
        code, raw = exc.code, exc.read()
    except urllib.error.URLError as exc:
        raise EnvError("访问 cnb API 失败:%s" % exc.reason)
    try:
        parsed = json.loads(raw.decode("utf-8", "replace")) if raw else None
    except ValueError:
        parsed = raw.decode("utf-8", "replace")
    return code, parsed


def _post_json(url: str, token: str, body: dict):
    return _request_json("POST", url, token, body)


def _get_json(url: str, token: str):
    return _request_json("GET", url, token)


def remote_visibility(token: str, repo_path: str):
    """GET /user/repos?search= 找组织下该仓库,返回仓库描述或 None。"""
    name = repo_path.split("/")[-1]
    code, data = _get_json("%s/user/repos?search=%s&page_size=50"
                           % (API_BASE, urllib.parse.quote(name)), token)
    if code != 200 or not isinstance(data, list):
        return None
    for item in data:
        if isinstance(item, dict) and item.get("path") == repo_path:
            return item
    return None


def create_private_remote(token: str, name: str):
    """POST /{组织}/-/repos,显式 visibility=private;返回 (是否成功, 说明)。"""
    code, data = _post_json("%s/%s/-/repos" % (API_BASE, ORG), token,
                            {"name": name, "description": REMOTE_DESC, "visibility": "private"})
    if code == 201:
        return True, "远端已创建(私有):%s/%s" % (ORG, name)
    if code in (401, 403) or "permission" in str(data).lower():
        _emit("MA-SYNC: remote-permission-missing")
        return False, ("令牌权限不足(建仓需要 group-resource:rw)。请在网页建仓:登录 cnb.cool → "
                       "右上角「+」→ 创建仓库 → 所属组织选 %s → 仓库名填 %s → 可见性选【私有】→ "
                       "不要勾选初始化 README/.gitignore → 创建;建好后去掉 --create-remote 重跑 init"
                       % (ORG, name))
    return False, "建仓失败(HTTP %s):%s" % (code, data)


def local_token(root: str):
    """读仓库本地配置里的令牌;从不打印。"""
    url = _config_get(root, "ma-sync.remote-url")
    candidates = []
    if url and url.startswith("https://"):
        parts = url.rstrip("/").split("/")
        if len(parts) >= 5:
            candidates.append("credential.%s//%s/%s.password" % (parts[0], parts[2], parts[3]))
        if len(parts) >= 3:
            candidates.append("credential.%s//%s.password" % (parts[0], parts[2]))
    for key in candidates:
        val = _config_get(root, key)
        if val:
            return val
    return None


# ---------- 子命令 ----------

def _token_from(cred_from: str):
    if cred_from:
        if not os.path.exists(os.path.join(cred_from, ".git")):
            raise EnvError("--credential-from 指向的不是 git 仓库:%s" % cred_from)
        tok = (_config_get(cred_from, "credential.https://%s/%s.password" % (CNB_HOST, ORG))
               or _config_get(cred_from, "credential.https://%s.password" % CNB_HOST))
        if tok:
            return tok
        raise EnvError("在 %s 的仓库本地配置里没找到 cnb 令牌" % cred_from)
    return os.environ.get("CNB_TOKEN")


def _write_credentials(root: str, token: str) -> None:
    for scope in ("https://%s" % CNB_HOST, "https://%s/%s" % (CNB_HOST, ORG)):
        run_git(root, "config", "--local", "credential.%s.username" % scope, "cnb")
        run_git(root, "config", "--local", "credential.%s.password" % scope, token)


def _cmd_init(args) -> int:
    root = resolve_root(args.root, os.environ, os.getcwd())
    if not os.path.isdir(root):
        raise EnvError("数据家目录不存在:%s" % root)
    _require_lfs()
    repo = args.repo
    remote_url = args.remote_url or ("https://%s/%s/%s" % (CNB_HOST, ORG, repo) if repo else None)
    if not remote_url:
        raise EnvError("init 需要 --repo <仓库名> 或 --remote-url <地址>")
    if repo and not re.fullmatch(r"[A-Za-z0-9._-]+", repo):
        raise EnvError("仓库名只能用字母/数字/点/下划线/连字符:%s" % repo)
    if not (remote_url.startswith("https://") or remote_url.startswith("file://")):
        # D10:--remote-url 只用于副本演练的 file:// 本地替身裸仓;ssh 等其他协议一概不收
        raise EnvError("远端地址只允许 https://%s/%s/<仓库名> 或 file:// 本地演练裸仓:%s"
                       % (CNB_HOST, ORG, remote_url))
    if remote_url.startswith("https://"):
        if remote_url != "https://%s/%s/%s" % (CNB_HOST, ORG, repo):
            raise EnvError("https 远端必须正好是 https://%s/%s/<仓库名>(--remote-url 只用于"
                           "副本演练的 file:// 本地替身裸仓)" % (CNB_HOST, ORG))
    if os.path.exists(os.path.join(root, ".git")):
        # 幂等(D10):已初始化则核对配置一致即退出 0,不一致报差异退出 1
        diffs = []
        if _config_get(root, "ma-sync.canonical-root") != os.path.realpath(root):
            diffs.append("ma-sync.canonical-root")
        if _config_get(root, "ma-sync.remote-url") != remote_url:
            diffs.append("ma-sync.remote-url")
        try:
            origin = run_git(root, "remote", "get-url", "origin").strip()
        except EnvError:
            origin = ""
        if origin != remote_url:
            diffs.append("origin 远端地址")
        if diffs:
            _emit("数据家已是 git 仓,但与本次 init 参数不一致:%s(不改已有配置,请人工核对)" % ", ".join(diffs))
            return EXIT_BLOCKED
        _emit("数据家已初始化过,配置一致,无需重复 init")
        return EXIT_OK
    # 建远端(D11):先试接口,权限不够就转网页步骤
    if args.create_remote:
        token = _token_from(args.credential_from)
        if not token:
            raise EnvError("--create-remote 需要 --credential-from <MYSSIA 路径> 或环境变量 CNB_TOKEN")
        ok, msg = create_private_remote(token, repo)
        _emit(msg)
        if not ok:
            return EXIT_BLOCKED
    run_git(root, "init", "-q", "-b", BRANCH)
    run_git(root, "lfs", "install", "--local")  # 过滤器与钩子都只写本仓,不动全局配置
    # 凭据与提交身份(D2):从 MYSSIA 的仓库本地配置只读取回,写进新仓自己的配置
    if args.credential_from:
        for key in ("user.name", "user.email"):
            val = _config_get(args.credential_from, key)
            if val:
                run_git(root, "config", "--local", key, val)
        tok = _token_from(args.credential_from)
        if tok and remote_url.startswith("https://"):
            _write_credentials(root, tok)
    elif os.environ.get("CNB_TOKEN") and remote_url.startswith("https://"):
        _write_credentials(root, os.environ["CNB_TOKEN"])
    run_git(root, "remote", "add", "origin", remote_url)
    for key, val in _FIXED_LOCAL_CONFIG + (
            ("ma-sync.canonical-root", os.path.realpath(root)),
            ("ma-sync.remote-url", remote_url)):
        run_git(root, "config", "--local", key, val)
    for name, text in ((".gitignore", GITIGNORE_TEXT), (".gitattributes", GITATTRIBUTES_TEXT)):
        fp = os.path.join(root, name)
        need = True
        if os.path.exists(fp):
            with open(fp, encoding="utf-8") as fh:
                need = fh.read() != text
        if need:
            with open(fp, "w", encoding="utf-8") as fh:
                fh.write(text)
    if args.create_remote:
        _gate_visibility(root)  # 建完复核(D11 第 4 步),成功会打印「远端已确认私有」
    _emit("初始化完成:分支 %s,远端 %s,正规路径已登记" % (BRANCH, remote_url))
    return EXIT_OK


def _worktree_candidates(root: str, paths):
    argv = ["ls-files", "--cached", "--others", "--exclude-standard"]
    if paths:
        argv.append("--")
        argv.extend(paths)
    return [ln for ln in run_git(root, *argv).splitlines() if ln]


def _cmd_plan(args) -> int:
    root = resolve_root(args.root, os.environ, os.getcwd())
    _require_repo(root)
    _require_lfs()
    _gate_path(root)
    _gate_control_files(root)
    _gate_remote_address(root)
    paths = list(args.paths or [])
    dry_argv = ["add", "-A", "--dry-run"] + (["--"] + paths if paths else [])
    lines = [ln for ln in run_git(root, *dry_argv).splitlines() if ln.strip()]
    _emit("计划入库变更:%d 项%s" % (len(lines), ("(路径规格:%s)" % " ".join(paths)) if paths else ""))
    for ln in lines[:30]:
        _emit("  " + ln)
    if len(lines) > 30:
        _emit("  …(共 %d 项)" % len(lines))
    # 密钥预扫(将要入库的文本件;忽略件与二进制不在内)
    extra = []
    tok = local_token(root) or os.environ.get("CNB_TOKEN")
    if tok:
        extra.append(tok)
    candidates = _worktree_candidates(root, paths)
    hits = []
    relaxed = 0
    for rel in candidates:
        try:
            with open(os.path.join(root, rel), "rb") as fh:
                blob = fh.read()
        except OSError:
            continue
        if b"\x00" in blob[:8192]:
            continue
        for rule, lineno, var in find_secret_hits(blob, extra_literals=extra):
            # 预扫读的是工作树字节,闸门读的是暂存 blob:定向推(--paths)、skip-worktree、预演之后又改动时两边会不一致,
            # 以闸门为准(预扫只是预演)。名单放行的处数单独计数,预演里看得出名单起了作用。
            if _is_whitelisted(rel, blob, lineno, rule):
                relaxed += 1
                continue
            hits.append((rel, rule, lineno, var))
    relaxed_note = (";其中 %d 处名单放行" % relaxed) if relaxed else ""
    _emit("密钥预扫:%d 命中(候选 %d 件%s)" % (len(hits), len(candidates), relaxed_note))
    for rel, rule, lineno, var in hits[:20]:
        _emit("  %s:%d 变量「%s」命中规则「%s」" % (rel, lineno, var or "?", rule))
    # 体积预扫(R22):不走 LFS 的普通对象单件上限 256 MiB,超了推送时会被拦;只对超限的候选查属性
    heavy = []
    for rel in candidates:
        try:
            size = os.path.getsize(os.path.join(root, rel))
        except OSError:
            continue
        if size > MAX_PLAIN_BLOB:
            heavy.append((rel, size))
    attrs = _lfs_filter_attrs(root, [rel for rel, _ in heavy])
    heavy = [(rel, size) for rel, size in heavy if attrs.get(rel) != "lfs"]
    _emit("体积预扫:不走 LFS 且超过单件上限 %s 的 %d 件(推送时会被拦)" % (_mib(MAX_PLAIN_BLOB), len(heavy)))
    for rel, size in heavy[:20]:
        _emit("  %s  %s" % (rel, _mib(size)))
    dbs = [p for p in _worktree_candidates(root, None) if is_db_path(p)]
    tail = "…" if len(dbs) > 8 else ""
    _emit("数据库 %d 个(入库前逐个取一致副本):%s%s" % (len(dbs), ", ".join(dbs[:8]), tail))
    _report_sizes(root)
    return EXIT_OK


def _commit_message(root: str, note, changed) -> str:
    total = 0
    for rel in changed:
        try:
            total += os.path.getsize(os.path.join(root, rel))
        except OSError:
            pass
    extra = (" %s" % note) if note else ""
    return "backup: %s%s — %d 件, %.1f MB" % (time.strftime("%Y-%m-%d %H:%M:%S"), extra,
                                              len(changed), total / 1024 / 1024)


def _cmd_push(args) -> int:
    root = resolve_root(args.root, os.environ, os.getcwd())
    _require_repo(root)
    _require_lfs()
    lock = _Lock(root)
    lock.acquire()
    try:
        _gate_path(root)
        _gate_control_files(root)
        _gate_remote_address(root)
        paths = list(args.paths or [])
        if paths:
            run_git(root, "add", "-A", "--", *paths)
        else:
            run_git(root, "add", "-A")
        _stage_db_snapshots(root)
        _gate_blob_size(root)
        _gate_secrets(root)
        _gate_store_consistency(root)
        changed = _changed_staged(root)
        if changed:
            run_git(root, "commit", "-m", _commit_message(root, args.message, changed))
            head = run_git(root, "rev-parse", "HEAD").strip()
            _emit("已提交 %s(%d 件)" % (head[:12], len(changed)))
        else:
            # 无新增变更:先过可见性闸(被拦的推送不碰远端),再看远端指针——
            # 本地领先(上次推送被拦/断了)→ 重跑即续(design §5「已提交未推」)
            _gate_visibility(root)
            head = run_git(root, "rev-parse", "HEAD").strip() if _has_head(root) else ""
            if not head or _remote_head(root) == head:
                _emit("无变化,不产生提交")
                _report_sizes(root)
                _record(root, {"cmd": "push", "paths": paths, "result": "无变化"})
                return EXIT_OK
            _emit("无新增变更,但有已提交未推的内容,重跑即续:%s" % head[:12])
        # 推送前重核(D7):路径、远端地址、远端可见性
        _gate_path(root)
        _gate_remote_address(root)
        _gate_visibility(root)
        # 推送前:本地领先远端的提交里不许有超限普通对象(兜住工具之外的手工提交;
        # 本次运行产生的提交已由上面的体积闸门保证干净)
        stale = _unpushed_oversize(root)
        if stale:
            _report_oversize(stale)
            _record(root, {"cmd": "push", "paths": paths, "commit": head, "result": "已提交未推(超限普通对象)"})
            raise Blocked("体积闸门拦下:本地已提交未推的内容里有 %d 件普通对象超过单件上限 %s,推不上去;"
                          "本地未推送的提交需要人工处理(改走 LFS 后重新提交),不要反复重推"
                          % (len(stale), _mib(MAX_PLAIN_BLOB)), gate="体积")
        run_git(root, "push", "origin", BRANCH)
        pending = run_git(root, "lfs", "push", "--dry-run", "origin", BRANCH)
        if pending.strip():
            # 钩子没传完的大文件补传一次(对象级幂等,不重推分支)
            run_git(root, "lfs", "push", "origin", BRANCH)
            pending = run_git(root, "lfs", "push", "--dry-run", "origin", BRANCH)
        out = run_git(root, "ls-remote", "origin", "refs/heads/%s" % BRANCH).split()
        remote_head = out[0] if out else ""
        if remote_head != head or pending.strip():
            _emit("核验不符:远端指针=%s 本地=%s;待传大文件 %d 行。不自动反复重推,人工看过后重跑"
                  % (remote_head[:12] or "(空)", head[:12], len(pending.splitlines())))
            _record(root, {"cmd": "push", "paths": paths, "commit": head, "result": "已提交未推(核验不符)"})
            return EXIT_BLOCKED
        _emit("已核验:远端指针 = 本地提交,无待传大文件")
        _record(root, {"cmd": "push", "paths": paths, "commit": head, "result": "已核验"})
        _report_sizes(root)
        return EXIT_OK
    finally:
        lock.release()


def _lfs_entries(root: str):
    entries = []
    for line in run_git(root, "lfs", "ls-files", "-l").splitlines():
        m = re.match(r"^(.*?)\s*([*-])\s*(\S.*)$", line)
        if not m:
            continue
        left, _marker, right = m.groups()
        oid = left if re.fullmatch(r"[0-9a-f]{64}", left) else (right if re.fullmatch(r"[0-9a-f]{64}", right) else "")
        if not oid:
            continue
        path = right if oid == left else left
        entries.append((oid, path.strip()))
    return entries


def _cmd_verify(args) -> int:
    root = resolve_root(args.root, os.environ, os.getcwd())
    _require_repo(root)
    _require_lfs()
    _gate_control_files(root)
    reg = _gate_remote_address(root)
    ok = True
    try:
        head = run_git(root, "rev-parse", "HEAD").strip()
    except EnvError:
        _emit("推送到位:FAIL(本地没有提交)")
        return EXIT_BLOCKED
    out = run_git(root, "ls-remote", "origin", "refs/heads/%s" % BRANCH).split()
    remote_head = out[0] if out else ""
    good = remote_head == head
    ok = ok and good
    _emit("推送到位:%s(远端 %s,本地 %s)" % ("OK" if good else "FAIL", remote_head[:12] or "(空)", head[:12]))
    pending = run_git(root, "lfs", "push", "--dry-run", "origin", BRANCH)
    good = not pending.strip()
    ok = ok and good
    _emit("无待传大文件:%s(%d 行待传)" % ("OK" if good else "FAIL", len(pending.splitlines())))
    all_entries = _lfs_entries(root)
    entries = all_entries
    if not args.full and len(entries) > 30:
        def _sz(_oid, path):
            try:
                return os.path.getsize(os.path.join(root, path))
            except OSError:
                return 0
        entries = sorted(all_entries, key=lambda e: _sz(*e), reverse=True)[:30]  # 抽样必含最大的
    bad = []
    for oid, path in entries:
        if is_db_path(path):
            state = _sqlite_quick_check(_lfs_object_path(root, oid))
            if state != "ok":
                bad.append("%s quick_check=%s" % (path, state))
        elif os.path.isfile(os.path.join(root, path)):
            if _sha256_file(os.path.join(root, path)) != oid:
                bad.append("%s sha256 与指针不符" % path)
        else:
            bad.append("%s 工作区缺失" % path)
    good = not bad
    ok = ok and good
    _emit("大文件完好:%s(核对 %d/%d 件%s)" % ("OK" if good else "FAIL", len(entries), len(all_entries),
                                              ",全量" if args.full else ",抽样含最大"))
    for b in bad[:10]:
        _emit("  " + b)
    dbs = [p for p in run_git(root, "ls-files").splitlines() if is_db_path(p)]
    bad = []
    for rel in dbs:
        cur = run_git_bytes(root, "show", ":%s" % rel)
        ptr = parse_pointer(cur.decode("utf-8", "replace"))
        if not ptr:
            bad.append("%s 索引里不是 LFS 指针" % rel)
            continue
        state = _sqlite_quick_check(_lfs_object_path(root, ptr[0]))
        if state != "ok":
            bad.append("%s quick_check=%s" % (rel, state))
    good = not bad
    ok = ok and good
    _emit("数据库完好:%s(%d 个,quick_check 全 ok)" % ("OK" if good else "FAIL", len(dbs)))
    for b in bad[:10]:
        _emit("  " + b)
    if reg.startswith("https://"):
        name = reg.rstrip("/").split("/")[-1]
        vis = remote_visibility(local_token(root) or os.environ.get("CNB_TOKEN"),
                                "%s/%s" % (ORG, name))
        good = isinstance(vis, dict) and vis.get("visibility_level") == "Private"
        ok = ok and good
        _emit("远端私有:%s(%s)" % ("OK" if good else "FAIL",
                                    (vis or {}).get("visibility_level", "查不到") if isinstance(vis, dict) else "查不到"))
    else:
        _emit("远端私有:略(file:// 演练远端)")
    st = run_git(root, "status", "--porcelain")
    if st.strip():
        _emit("工作区干净:NO(应用期间写过?逐条列出,前 10 条)")
        for ln in st.splitlines()[:10]:
            _emit("  " + ln)
    else:
        _emit("工作区干净:OK")
    _report_sizes(root)
    _emit("总结论:%s" % ("OK" if ok else "FAIL"))
    return EXIT_OK if ok else EXIT_BLOCKED


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    ap = argparse.ArgumentParser(prog="ma_git_sync.py",
                                 description="漫影数据家的 git 只进不退备份工具(init/plan/push/verify)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p_init = sub.add_parser("init", help="建仓:git init + 控制文件 + 仓库本地配置 + 远端")
    p_init.add_argument("--root")
    p_init.add_argument("--repo")
    p_init.add_argument("--remote-url")
    p_init.add_argument("--create-remote", action="store_true")
    p_init.add_argument("--credential-from")
    p_plan = sub.add_parser("plan", help="只读预演:闸门自检 + 变更集 + 密钥预扫")
    p_plan.add_argument("--root")
    p_plan.add_argument("--paths", nargs="*")
    p_push = sub.add_parser("push", help="检查→提交→推送→核验(一条命令)")
    p_push.add_argument("--root")
    p_push.add_argument("--paths", nargs="*")
    p_push.add_argument("--message")
    p_verify = sub.add_parser("verify", help="逐项核验并给总结论")
    p_verify.add_argument("--root")
    p_verify.add_argument("--full", action="store_true")
    args = ap.parse_args(argv)
    handlers = {"init": _cmd_init, "plan": _cmd_plan, "push": _cmd_push, "verify": _cmd_verify}
    try:
        return handlers[args.cmd](args)
    except Blocked as exc:
        _emit("已拦截·%s:%s" % (exc.gate or "?", exc))
        return EXIT_BLOCKED
    except EnvError as exc:
        _emit("环境错:%s" % exc)
        return EXIT_ENV


if __name__ == "__main__":
    sys.exit(main())
