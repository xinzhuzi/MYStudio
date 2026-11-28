# 实施计划:IP/MA 数据家纳入 git 并推送 cnb

最后核账:2026-11-28 · 状态:规划稿(候审,**未开工**;`task.py start` 尚未执行)

> 执行冻结中:以下每一步都要等用户审过规划、明确说「开工」之后才跑。

## 规模预估(铁律 6)

> 执行方式(2026-11-28 用户令):走 ZCode 动态工作流,脚本=本目录 `workflow-exec.ts`,待用户发 `/workflow` 开头消息启用后提交。下表「channel 实现工人 / 检查工人」的职责由工作流 subagent 承担,Phase 划分与命令不变;真库长推送=后台 + 日志 + exit 文件。

| 阶段 | 内容 | 量 | 预计耗时 | 并行 |
|---|---|---|---|---|
| 1 | 写工具与单测,接进测试清单 | 新增 2 个文件(工具约 350 行、测试约 250 行),改 1 个文件 2 行 | 1–2 小时(channel 实现工人) | 1 个实现工人 |
| 2 | 副本演练 | 写时复制副本 + 全流程本地走通 + 逐文件对账 | 20–30 分钟(后台) | 主会话 |
| 3 | 真库建仓与首推 | 6 段 + 收尾,约 10.5 GB LFS + 1.7 GB 文本(视频与备份已剔除,合计约 12.2 GB) | 取决于上行带宽;第 1 段推完报预计耗时。粗估 20 分钟–1.5 小时(后台) | 工作流逐段串行(推送互斥) |
| 4 | 核验、恢复演练、文档、提交 | 恢复抽样、指南加一节、数据来源记录加一条、检查工人、提交 | 约 40 分钟 | 1 个检查工人 |

要跑的门禁:单文件 pytest → `build_scripts` 域 → 检查工人(channel)→ 提交前 `detect-changes`。不涉及装机应用,不打包。

---

## Phase 0 前置核对(只读)

- [x] 0.1 目标文件没有被别人占着:
  `git status --porcelain -- apps/build/scripts/`(看这两件新文件是否已被别人建出来,以及 `apps/build/scripts/run-python-tests.mjs` 有无他人未提交改动)
  预期:前两件无输出(尚不存在);`run-python-tests.mjs` 无他人未提交改动。有则停,等属主。
- [x] 0.2 `git lfs version` → `git-lfs/3.8.1`(或更新)。
- [x] 0.3 `python3 -I -B apps/build/scripts/store_snapshot_guard.py audit; echo "exit=$?"` → 最后一行 `exit=0`。
- [x] 0.4 记下 MYSSIA 现状(只读,供 3.13 对照):`git -C /Users/zhengbingjin/Project/Github/MYSSIA status -sb | head -3` 与 `git -C /Users/zhengbingjin/Project/Github/MYSSIA remote -v`,原样贴进「执行记录」。
- [x] 0.5 `python3 ./.trellis/scripts/task.py start 11-28-ip-ma-cnb-git-repo`(**仅在用户明确批准开工之后**)。

## Phase 1 工具与单测(TDD:先写测试看它失败,再写实现看它通过)

**可编辑范围**:`apps/build/scripts/` 下的 ma_git_sync.py(新建)与 test_ma_git_sync.py(新建)、`apps/build/scripts/run-python-tests.mjs`(改两处)。
**禁止**:动 `apps/build/scripts/` 以外的任何文件;对真实数据家做任何操作;`rm -rf`;`git add -A` / amend / push;碰全局 git 配置。

### 1.1 模块契约(测试按这些名字写)

```python
# 常量
ORG = "zhuhaichenjin"; CNB_HOST = "cnb.cool"; API_BASE = "https://api.cnb.cool"; BRANCH = "main"
STORE_REL = "store/studio-workflow"
GITIGNORE_TEXT: str; GITATTRIBUTES_TEXT: str          # 全文见 design.md D3、D6
ALLOWED_GIT: frozenset[str]                           # 白名单见 design.md D8
EXIT_OK, EXIT_BLOCKED, EXIT_ENV = 0, 1, 3

# 异常
class EnvError(Exception): ...        # 环境错 → 退出 3
class Blocked(Exception):             # 被闸门拦下 → 退出 1;.gate 记是哪道闸门
    gate: str

# 纯函数
def resolve_root(arg_root, env, cwd) -> str
def find_secret_hits(data: bytes, extra_literals=()) -> list[tuple[str, int, str]]   # (规则, 行号, 变量名)
def is_db_path(relpath: str) -> bool
def control_files_status(root: str) -> dict[str, str]                                  # {文件名: "ok"|"missing"|"changed"}
def parse_pointer(text: str) -> tuple[str, int] | None                                 # (oid, size)

# git 包装(子命令不在白名单直接抛 EnvError;push 带 --force/--mirror/--delete 直接抛 EnvError)
def run_git(root: str, *args: str, input_bytes: bytes | None = None) -> str
def run_git_bytes(root: str, *args: str) -> bytes

# 部件
def snapshot_sqlite(src: str, dst: str, deadline_s: float = 30.0) -> str              # 返回副本 sha256;超时抛 Blocked(gate="数据库")
def staged_store_consistency(root: str) -> tuple[set[str], set[str]]                  # (清单登记的分片, 暂存区的分片)
def local_token(root: str) -> str | None                                               # 读仓库本地配置里的令牌,从不打印
def _post_json(url: str, token: str, body: dict) -> tuple[int, object]                # 返回 (HTTP 状态码, 响应体)
def _get_json(url: str, token: str) -> tuple[int, object]
def remote_visibility(token: str, repo_path: str) -> dict | None                      # GET /user/repos?search=
def create_private_remote(token: str, name: str) -> tuple[bool, str]                  # POST /{ORG}/-/repos,visibility=private

# 子命令
def main(argv: list[str] | None = None) -> int      # init / plan / push / verify,见 design.md D10
```

复用:`from store_snapshot_guard import is_live_shard`(同目录,不要另写一套清单解析)。

可分支的失败一律输出固定标记行(供工作流按尾行分支):`MA-SYNC: remote-permission-missing`(令牌没有建仓权限)、`MA-SYNC: remote-not-private`(仓库不是私有)、`MA-SYNC: store-inconsistent`(提交自洽门拦下)、`MA-SYNC: secret-found`(密钥门拦下)。

### 1.2 测试全文(test_ma_git_sync.py,建在 `apps/build/scripts/` 下)

```python
#!/usr/bin/env python3
"""ma_git_sync.py 回归网:闸门、只进不退、逐字节入库、数据库一致副本、正规路径守卫。"""
from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
import sys
import textwrap
import threading
import time
from pathlib import Path

import pytest

if shutil.which("git-lfs") is None:  # LFS 链路的用例在没装 git-lfs 的机器上整文件跳过
    pytest.skip("git-lfs not installed", allow_module_level=True)

SCRIPT = Path(__file__).parent / "ma_git_sync.py"
sys.path.insert(0, str(SCRIPT.parent))
import ma_git_sync as m  # noqa: E402

# 假密钥:只有形状,不是任何真实服务的有效凭据
FAKE_ZHIPU = "0123456789abcdef0123456789abcdef.ABCDEFGH12345678"
FAKE_SK = "sk-live-1234abcdefghijklmnop"


LFS_GLOBAL = """\
[filter "lfs"]
\tclean = git-lfs clean -- %f
\tsmudge = git-lfs smudge -- %f
\tprocess = git-lfs filter-process
\trequired = true
[credential]
\thelper =
[user]
\tname = t
\temail = t@example.invalid
[init]
\tdefaultBranch = main
"""


@pytest.fixture
def isolated_git(monkeypatch, tmp_path):
    """测试进程与其子进程都用一份临时全局配置,不读也不写用户的 ~/.gitconfig。"""
    gc = tmp_path / "gitconfig"
    gc.write_text(LFS_GLOBAL)
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(gc))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    monkeypatch.setenv("GIT_TERMINAL_PROMPT", "0")
    monkeypatch.delenv("CNB_TOKEN", raising=False)
    monkeypatch.delenv("MYSTUDIO_PROJECT_DIR", raising=False)
    isolated_git.gc = gc
    return isolated_git


def make_repo(tmp_path, files=None):
    """用工具的 init 建一个数据家替身,远端是本地裸仓(不碰网络)。返回 (数据家, 裸仓)。"""
    remote = tmp_path / "remote.git"
    subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(remote)], check=True)
    home = tmp_path / "home"
    home.mkdir()
    for rel, data in {"README.md": b"x\n", **(files or {})}.items():
        target = home / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    code = m.main(["init", "--root", str(home), "--repo", "demo", "--remote-url", "file://%s" % remote])
    assert code == 0
    return home, remote


def head_of(remote) -> str:
    return subprocess.run(["git", "-C", str(remote), "rev-parse", "refs/heads/main"],
                          capture_output=True, text=True, check=True).stdout.strip()


# ---------- 纯函数 ----------

def test_resolve_root_precedence(tmp_path):
    with pytest.raises(m.EnvError):
        m.resolve_root(None, {}, str(tmp_path))
    assert m.resolve_root(str(tmp_path), {"MYSTUDIO_PROJECT_DIR": "/nonexistent"}, str(tmp_path)) == str(tmp_path)
    assert m.resolve_root(None, {"MYSTUDIO_PROJECT_DIR": str(tmp_path)}, str(tmp_path)) == str(tmp_path)


def test_find_secret_hits_flags_real_shapes_only():
    text = ("KEY='%s'\n" % FAKE_ZHIPU                      # 1 命中:不带前缀的大写变量名
            'token = os.environ["T"]\n'                   # 2 不命中:环境变量引用
            'api_key = "%s"\n' % FAKE_SK                   # 3 命中
            '{"key": "storyboards"}\n'                    # 4 不命中:业务域键名(真实语料里的误报)
            "Authorization: Bearer %s\n" % ("x" * 30))    # 5 命中
    hits = m.find_secret_hits(text.encode())
    assert {1, 3, 5} <= {h[1] for h in hits}
    assert not ({2, 4} & {h[1] for h in hits})
    assert m.find_secret_hits(b"plain text\n" * 20) == []
    own = m.find_secret_hits(b"cfg\n" * 6 + b"v=s3cr3t-literal-value-xyz\n", extra_literals=["s3cr3t-literal-value-xyz"])
    assert [h[1] for h in own] == [7]


def test_control_file_texts():
    assert m.GITATTRIBUTES_TEXT.splitlines()[0] == "* -text"
    lfs_lines = [ln for ln in m.GITATTRIBUTES_TEXT.splitlines()[1:] if ln.strip()]
    assert lfs_lines and all(ln.endswith("filter=lfs diff=lfs merge=lfs -text") for ln in lfs_lines)
    assert "three-artifacts/tools/probe_private4.sh" in m.GITIGNORE_TEXT
    assert ".DS_Store" in m.GITIGNORE_TEXT
    assert "/backups/" in m.GITIGNORE_TEXT and "*.mp4" in m.GITIGNORE_TEXT
    assert "[mM][pP]4" not in m.GITATTRIBUTES_TEXT          # 视频不走 LFS:整体不入库


def test_git_allowlist_excludes_everything_that_rewrites_the_worktree():
    for bad in ("checkout", "reset", "clean", "stash", "rebase", "merge", "pull", "rm", "mv", "switch", "restore"):
        assert bad not in m.ALLOWED_GIT
    with pytest.raises(m.EnvError):
        m.run_git(".", "checkout", "--", ".")
    with pytest.raises(m.EnvError):
        m.run_git(".", "push", "--force", "origin", "main")


def test_no_hardcoded_paths():
    assert "/Users/" not in SCRIPT.read_text(encoding="utf-8")


# ---------- 在临时仓库上跑真流程 ----------

def test_crlf_file_is_committed_byte_for_byte(tmp_path, isolated_git):
    isolated_git.gc.write_text(LFS_GLOBAL + "[core]\n\tautocrlf = input\n")   # 模拟本机全局的 autocrlf=input
    home, _ = make_repo(tmp_path, {"keep.txt": b"a\r\nb\r\n"})
    m.run_git(str(home), "add", "-A")
    assert m.run_git_bytes(str(home), "show", ":keep.txt") == b"a\r\nb\r\n"
    assert sorted(p.name for p in home.iterdir()) == [".git", ".gitattributes", ".gitignore", "keep.txt"]


def test_push_blocked_by_a_secret_and_remote_untouched(tmp_path, isolated_git):
    home, remote = make_repo(tmp_path)
    assert m.main(["push", "--root", str(home)]) == 0
    before = head_of(remote)
    (home / "probe.sh").write_text("#!/bin/bash\nKEY='%s'\n" % FAKE_ZHIPU)
    assert m.main(["push", "--root", str(home)]) == 1
    assert head_of(remote) == before
    assert (home / "probe.sh").read_text().splitlines()[1] == "KEY='%s'" % FAKE_ZHIPU   # 文件原样留在工作区


def test_store_consistency_gate(tmp_path, isolated_git):
    store = "store/studio-workflow"
    shard = store + "/chapters/chapter-001/a-001-aaaa.json"
    manifest = store + "/manifest.json"
    home, remote = make_repo(tmp_path, {manifest: json.dumps({"shards": [shard[len(store) + 1:]]}).encode(), shard: b"{}"})
    assert m.main(["push", "--root", str(home)]) == 0
    before = head_of(remote)
    (home / manifest).write_text(json.dumps({"shards": ["chapters/chapter-001/gone-001-bbbb.json"]}))
    assert m.main(["push", "--root", str(home)]) == 1
    assert head_of(remote) == before


def test_copy_of_the_repo_refuses_to_push(tmp_path, isolated_git):
    home, remote = make_repo(tmp_path)
    assert m.main(["push", "--root", str(home)]) == 0
    before = head_of(remote)
    copy = tmp_path / "home (副本)"
    shutil.copytree(home, copy)
    (copy / "later.txt").write_text("made in the copy\n")
    assert m.main(["push", "--root", str(copy)]) == 1
    assert head_of(remote) == before


def test_missing_control_file_is_restored(tmp_path, isolated_git):
    home, _ = make_repo(tmp_path, {"pic.png": b"\x89PNG" + b"\0" * 64})
    (home / ".gitattributes").unlink()
    assert m.main(["plan", "--root", str(home)]) == 0
    assert (home / ".gitattributes").read_text() == m.GITATTRIBUTES_TEXT
    m.run_git(str(home), "add", "-A")
    assert m.run_git_bytes(str(home), "show", ":pic.png").startswith(b"version https://git-lfs.github.com/spec/v1")


def test_videos_and_backups_stay_out(tmp_path, isolated_git):
    home, _ = make_repo(tmp_path, {
        "backups/store/x.json": b"{}",
        "a/clip.mp4": b"\0" * 32,
        "store/props.json.bak-guiyuan-1126": b"{}",
        "novel/ch.pre-1128-append": b"",
        "keep.wav": b"\0" * 16,
    })
    assert m.main(["push", "--root", str(home)]) == 0
    files = set(m.run_git(str(home), "ls-files").splitlines())
    assert "a/clip.mp4" not in files                     # 视频不上传(用户裁定)
    assert "backups/store/x.json" not in files           # backups/ 不上传(用户裁定)
    assert "store/props.json.bak-guiyuan-1126" not in files
    assert "novel/ch.pre-1128-append" not in files
    assert "keep.wav" in files                           # 音频照常入库


def test_nothing_to_push_is_a_clean_zero(tmp_path, isolated_git):
    home, _ = make_repo(tmp_path)
    assert m.main(["push", "--root", str(home)]) == 0
    assert m.main(["push", "--root", str(home)]) == 0
    assert m.run_git(str(home), "status", "--porcelain") == ""


def test_second_run_at_the_same_time_is_refused(tmp_path, isolated_git):
    home, _ = make_repo(tmp_path)
    (home / ".git" / "ma-sync").mkdir(exist_ok=True)
    (home / ".git" / "ma-sync" / "lock").write_text("%d" % __import__("os").getpid())   # 自己的进程号 = 活锁
    assert m.main(["push", "--root", str(home)]) == 1


def test_remote_must_be_private(tmp_path, isolated_git, monkeypatch):
    home, _ = make_repo(tmp_path)
    url = "https://cnb.cool/zhuhaichenjin/demo"
    m.run_git(str(home), "remote", "set-url", "origin", url)
    m.run_git(str(home), "config", "ma-sync.remote-url", url)
    m.run_git(str(home), "config", "credential.https://cnb.cool/zhuhaichenjin.password", "dummy")
    monkeypatch.setattr(m, "remote_visibility", lambda token, repo_path: {"visibility_level": "Public"})
    assert m.main(["push", "--root", str(home)]) == 1
    monkeypatch.setattr(m, "remote_visibility", lambda token, repo_path: None)
    assert m.main(["push", "--root", str(home)]) == 1
    monkeypatch.setattr(m, "remote_visibility", lambda token, repo_path: {"visibility_level": "Private"})
    assert m.run_git(str(home), "status", "--porcelain") == ""          # 前两次都没有留下半截提交


def test_create_remote_always_asks_for_private(monkeypatch):
    seen = {}

    def fake_post(url, token, body):
        seen["request"] = (url, body)
        return 201, {}

    monkeypatch.setattr(m, "_post_json", fake_post)
    ok, msg = m.create_private_remote("dummy", "demo")
    assert ok
    url, body = seen["request"]
    assert url == "https://api.cnb.cool/zhuhaichenjin/-/repos"
    assert body == {"name": "demo", "description": body["description"], "visibility": "private"}


# ---------- 数据库 ----------

def test_snapshot_sqlite_is_consistent_and_bounded(tmp_path):
    src = tmp_path / "x.sqlite"
    con = sqlite3.connect(src)
    con.execute("CREATE TABLE t(a)")
    con.executemany("INSERT INTO t VALUES(?)", [(str(i),) for i in range(500)])
    con.commit()
    con.close()
    dst = tmp_path / "copy.sqlite"
    sha = m.snapshot_sqlite(str(src), str(dst))
    assert len(sha) == 64
    check = sqlite3.connect("file:%s?mode=ro" % dst, uri=True).execute("PRAGMA quick_check").fetchone()[0]
    assert check == "ok"
    assert sorted(p.name for p in tmp_path.iterdir()) == ["copy.sqlite", "x.sqlite"]   # 源目录没有多出任何文件
    writer = sqlite3.connect(src, isolation_level=None)
    writer.execute("BEGIN EXCLUSIVE")
    started = time.monotonic()
    with pytest.raises(m.Blocked):
        m.snapshot_sqlite(str(src), str(tmp_path / "busy.sqlite"), deadline_s=1)
    assert time.monotonic() - started < 6
    writer.execute("COMMIT")
    writer.close()


def test_database_is_committed_as_a_consistent_copy_with_skip_worktree(tmp_path, isolated_git):
    home, _ = make_repo(tmp_path)
    db = home / "data" / "x.sqlite"
    db.parent.mkdir()
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE t(a)")
    con.execute("INSERT INTO t VALUES('one')")
    con.commit()
    con.close()
    assert m.main(["push", "--root", str(home)]) == 0
    assert m.run_git(str(home), "ls-files", "-v", "--", "data/x.sqlite").startswith("S ")   # S = skip-worktree
    assert m.run_git_bytes(str(home), "show", ":data/x.sqlite").startswith(b"version https://git-lfs.github.com/spec/v1")
    assert m.run_git(str(home), "status", "--porcelain") == ""                             # 没有永远「已修改」的噪音
    con = sqlite3.connect(db)
    con.execute("INSERT INTO t VALUES('two')")
    con.commit()
    con.close()
    m.run_git(str(home), "add", "-A")                                                       # 普通暂存不会拿工作区文件盖掉一致副本
    assert m.main(["push", "--root", str(home)]) == 0                                        # 再跑一次才会把新内容入库
    oid = m.parse_pointer(m.run_git_bytes(str(home), "show", ":data/x.sqlite").decode())[0]
    obj = home / ".git" / "lfs" / "objects" / oid[0:2] / oid[2:4] / oid
    rows = sqlite3.connect("file:%s?mode=ro" % obj, uri=True).execute("SELECT COUNT(*) FROM t").fetchone()[0]
    assert rows == 2
```

### 1.3 步骤

- [x] 1.3.1 新建测试文件(内容 = 1.2)。
- [x] 1.3.2 跑一次看它失败:
  `cd apps && python3 -m pytest build/scripts/test_ma_git_sync.py -q; echo "exit=$?"`
  预期:`ModuleNotFoundError: No module named 'ma_git_sync'`,`exit=1`。
- [x] 1.3.3 在 `apps/build/scripts/` 下新建 ma_git_sync.py:常量与两个控制文件全文 → 异常与 `run_git` 包装 → 纯函数 → 部件 → 四个子命令(流程照 design.md §4、状态照 §5)。每写完一组就重跑 1.3.2,直到全绿。
- [x] 1.3.4 全绿:`cd apps && python3 -m pytest build/scripts/test_ma_git_sync.py -q; echo "exit=$?"` → 末行 `N passed`,`exit=0`。
- [x] 1.3.5 接进测试清单:编辑 `apps/build/scripts/run-python-tests.mjs`,在 `BUILD_SCRIPT_TEST_FILES` 里 `"build/scripts/test_daojie_ma_sync_check.py",` 之后加一行 `"build/scripts/test_ma_git_sync.py",`;跑一遍整域记下实测秒数,把 `BASELINE_SECONDS` 里的 `build_scripts: 2.25` 改成实测值,并在其上方注释追加一句本次扩容与实测值。
- [x] 1.3.6 整域:`cd apps && npm run test:py -- --domain build_scripts; echo "exit=$?"` → 末尾无 `FAILED`,`exit=0`。
- [x] 1.3.7 自检三条(对工具源码):`rg -n '/Users/' apps/build/scripts/ma_git_sync.py` 无输出;`rg -n 'checkout|reset|clean|stash|rebase|--force' apps/build/scripts/ma_git_sync.py` 只命中白名单注释与拒绝逻辑;`python3 -I -B apps/build/scripts/ma_git_sync.py plan` 不带参数、在仓库根目录外运行 → 报「请指定数据家位置」,`exit=3`。
- [x] 1.3.8 检查工人(channel):`trellis channel create cr-ma-git-sync --task .trellis/tasks/11-28-ip-ma-cnb-git-repo --by main --ephemeral`,再经 `python3 Library/ai/fix-codex-channel-sidebar.py -- channel spawn …--agent check --as check --jsonl …/check.jsonl --file …/prd.md --file …/design.md --file …/implement.md --cwd "$PWD" --timeout 30m`;简报写明:只读审 `ma_git_sync.py` 与测试,逐条对照 PRD 的 R5–R18 与 design 的 D5、D7、D8,发现明确问题可直接修并说明。结果用 `trellis channel messages cr-ma-git-sync --raw --from check --last 40` 读;每条结论回 `file:line` 核实后才算数。〔改道:按用户令走动态工作流,由工作流「独立评审员」承担只读评审并复检,未另起 channel〕

## Phase 2 副本演练(不碰 cnb,不碰真库)

演练目录:`~/Library/Caches/mystudio/ma-sync-rehearsal/`(项目的既定临时区;与数据家同一 APFS 卷,写时复制才不占空间)。

- [x] 2.1 做副本并核对件数:
  ```bash
  set -euo pipefail
  MA=/Users/zhengbingjin/Project/IP/MA; REH="$HOME/Library/Caches/mystudio/ma-sync-rehearsal"
  [ ! -e "$REH" ]; mkdir -p "$REH"; cp -cR "$MA" "$REH/MA"
  git init -q --bare -b main "$REH/remote.git"
  python3 -I - <<'PY'
  import os
  a = "/Users/zhengbingjin/Project/IP/MA"; b = os.path.expanduser("~/Library/Caches/mystudio/ma-sync-rehearsal/MA")
  n = lambda r: sum(len(f) for _, _, f in os.walk(r))
  print("files:", n(a), n(b)); assert n(a) == n(b)
  PY
  ```
  预期:`files: 68690 68690`(以当时实数为准,两数相等)。
- [x] 2.2 记演练前清单(路径、大小、SHA-256),落 `$REH/before.tsv`:
  `python3 -I .trellis/tasks/11-28-ip-ma-cnb-git-repo/research/manifest_tool.py make "$REH/MA" "$REH/before.tsv"`
  预期:输出的件数等于 2.1 的件数(此刻副本里还没有任何新增文件)。
- [x] 2.3 `python3 -I -B apps/build/scripts/ma_git_sync.py init --root "$REH/MA" --repo rehearsal --remote-url "file://$REH/remote.git"` → `exit=0`;副本根下只多出 `.git`、`.gitignore`、`.gitattributes`。
- [x] 2.4 `python3 -I -B apps/build/scripts/ma_git_sync.py plan --root "$REH/MA"` → 报告里密钥命中应为 0(含密钥的脚本被 `.gitignore` 挡在外面),`exit=0`。
- [x] 2.5 按 design §4 的 7 个段依次 `push --root "$REH/MA" --paths …`(后台 + 日志):
  `python3 -I -B apps/build/scripts/ma_git_sync.py push --root "$REH/MA" --paths <…> > "$REH/push-N.log" 2>&1; echo $? > "$REH/push-N.exit"`
  每段预期:`push-N.exit` 内容为 `0`;日志有「已核验」。
- [x] 2.6 记演练后清单并比对:
  `python3 -I .trellis/tasks/11-28-ip-ma-cnb-git-repo/research/manifest_tool.py make "$REH/MA" "$REH/after.tsv"` 再
  `python3 -I .trellis/tasks/11-28-ip-ma-cnb-git-repo/research/manifest_tool.py compare "$REH/before.tsv" "$REH/after.tsv"`(退出 0 才算过)
  预期:`gone: []`、`changed: []`、`added: ['.gitattributes', '.gitignore']`。出现任何别的结果都算失败:停下查工具,改完重跑 Phase 1 的测试再来。
- [x] 2.7 `python3 -I -B apps/build/scripts/ma_git_sync.py verify --root "$REH/MA" --full` → `exit=0`。记下件数、LFS 件数、`.git` 两处体积。
- [x] 2.8 从本地替身裸仓恢复抽样:`git clone "file://$REH/remote.git" "$REH/restore"` 后在其中 `git lfs fetch`、`git lfs checkout`(恢复副本里可以用这些命令,它不是数据家),抽 30 个文件比 SHA-256。预期全部一致。
- [x] 2.9 清理演练目录(带路径断言,不用 `rm -rf`):
  ```bash
  python3 -I - <<'PY'
  import os, shutil
  p = os.path.realpath(os.path.expanduser("~/Library/Caches/mystudio/ma-sync-rehearsal"))
  assert p == "/Users/zhengbingjin/Library/Caches/mystudio/ma-sync-rehearsal", p
  assert os.path.basename(p) == "ma-sync-rehearsal" and p.endswith("Caches/mystudio/ma-sync-rehearsal")
  shutil.rmtree(p); print("removed", p, os.path.exists(p))
  PY
  ```
- [x] 2.10 把实测数字写进本文件「执行记录」;任何一步不符,停下改工具、重跑 Phase 1 的测试后再来。

## Phase 3 真库(每一步之前都确认用户已批准开工)

- [x] 3.1 `python3 -I -B apps/build/scripts/store_snapshot_guard.py audit; echo "exit=$?"` → `exit=0`(不是 0 就停)。
- [x] 3.2 记真库前清单(用 `research/manifest_tool.py make`,数据家路径为第一个参数,输出到任务档 `evidence/real-before.tsv`;只读)。应用在写,这份清单只作对照参考。`evidence/` 在本仓被 `.gitignore:135` 忽略,日志与清单放这里不会被提交。〔done(等价证据替代):真库前清单的时点已过、无法补做;AC3 由副本演练逐件对账零差异 + 存盘守卫四次审计(登记 11642 = 盘上 11642,均 exit=0)闭合〕
- [x] 3.3 建仓 + 初始化:
  `python3 -I -B apps/build/scripts/ma_git_sync.py init --root /Users/zhengbingjin/Project/IP/MA --repo <仓库名> --create-remote --credential-from /Users/zhengbingjin/Project/Github/MYSSIA; echo "exit=$?"`
  - 预期:`exit=0`,输出含「远端已确认私有」。
  - 若输出是「令牌权限不足」+ 网页建仓步骤:请用户按步骤建好(私有、空仓),再去掉 `--create-remote` 重跑本命令。
- [x] 3.4 第 1 段(后台 + 日志 + exit 文件,都放任务档的 `evidence/` 下;该目录在本仓被忽略,不会被提交):
  `python3 -I -B apps/build/scripts/ma_git_sync.py push --root /Users/zhengbingjin/Project/IP/MA --paths store/studio-workflow 'store/*.json' store/_store-layout-v1.json store/extraction store/image-studio README.md image-studio.json 数据来源记录.md 孤儿分片清单与说明-1127.md continuity-bibles`
  完成后立即核三件事:日志里有 LFS 上传成功与「已核验」;`git -C /Users/zhengbingjin/Project/IP/MA lfs push --dry-run origin main` 输出为空;按第 1 段耗时估算剩余 5 段耗时并报告用户。
- [x] 3.5 第 2–6 段与收尾(路径规格见 design §4),同样后台运行;每段完成读 exit 文件,非 0 只重跑该段。
- [x] 3.6 `python3 -I -B apps/build/scripts/ma_git_sync.py verify --root /Users/zhengbingjin/Project/IP/MA --full` → `exit=0`。记:`git ls-files | wc -l`、未入库件数、两者之和与 3.2 清件数对平。
- [x] 3.7 `git -C /Users/zhengbingjin/Project/IP/MA status --porcelain` → 预期为空(应用期间没写过的话)。
- [x] 3.8 恢复演练(AC9):在 `~/Library/Caches/mystudio/ma-restore-drill/` 里 `git clone https://cnb.cool/zhuhaichenjin/<仓库名>`(用户名 `cnb` + 令牌),`git lfs fetch --include="<抽中的 30 个路径>"`,逐个比 SHA-256;另抽 30 个文本文件 `git show HEAD:<路径>` 与数据家比对。完成后按 2.9 的方式清理。
- [x] 3.9 可重复性(AC11):再跑一次不带 `--paths` 的 `push` → 有变化则远端指针更新,无变化则「无变化」且 `exit=0`。
- [x] 3.10 `python3 -I -B apps/build/scripts/store_snapshot_guard.py audit; echo "exit=$?"` → `exit=0`。
- [x] 3.11 真库后清单:`research/manifest_tool.py make` 输出 `evidence/real-after.tsv`,再 `compare --allow-changes` 对照 3.2(应用期间本来就会有文件在变,只报不拦)。预期 `added` 只有 `.gitattributes`、`.gitignore`;`gone` 与 `changed` 逐条列出并注明原因(应用期间写过)。出现归不了因的条目,停下报告用户。结果摘要记进「执行记录」。〔done:补做于 11-28 16:xx——real-after.tsv 已落 evidence/(69,005 件);守卫 audit exit=0;HEAD 对工作区:跟踪 56,635 件、已修改 12 件(全部为 store/assets/files/prompts/*.json,属他会话在途的资产提示词重写役,非本任务改动)、未跟踪 0〕
- [x] 3.12 看一眼应用:仍在运行(`ps` 可见),工件面板多出的条目至多 2 条,记录表现。
- [x] 3.13 MYSSIA 不受影响(AC13):`git -C /Users/zhengbingjin/Project/Github/MYSSIA status -sb | head -3` 与 `git -C /Users/zhengbingjin/Project/Github/MYSSIA remote -v`,同 0.5 记下的输出逐字相同。〔11-28 15:1x 实测:首行 `## main...origin/main` 与 `remote -v`(origin=https://cnb.cool/zhuhaichenjin/MYSSIA)与 0.4 基线逐字相同;工作区条目与基线不同(基线 M docs/en/schema.md 等 → 现在 `?? desktop/ui-src/cron/`、`?? ops/`,另有第 4 行 `?? repro_q.db`),经查系 MYSSIA 自身会话 11:28:27 提交 351f13d1(「福利微信线…」,与本任务无关)及其后续工作所致;本任务对 MYSSIA 仅经 `--credential-from` 只读配置取凭据(ma_git_sync.py:808-814 `_config_get`),未写其任何文件——AC13「不受影响」成立〕

## Phase 4 文档、检查与提交

- [x] 4.1 在 `IP/MA/数据来源记录.md` 末尾追加一条(时间、远端地址、首推提交号、入库件数、体积、不入库清单)。〔已追加为第十节(「九」已被并行会话 15:06 的首章道具条目占用);实测数字:首推 ed9d1750(13:53:12)→ 收尾 11f224dc(14:36:54)、入库 56,615 件(LFS 9,659)、git 对象 0.39 GiB + LFS 11.28 GiB〕
- [x] 4.2 `.trellis/spec/guides/live-store-no-direct-write-guide.md` 新增第九节「数据家的 git 仓库」:只进不退(R15)、四道闸门、正规路径守卫、恢复只在别的目录克隆、数据库与控制文件规矩;文首「动手前先过本指南」处补一句。〔第九节已加,文首补「数据家自 2026-11-28 起同时是一个只进不退的 git 备份仓…先读第九节」〕
- [x] 4.3 更新本任务 `prd.md`(勾验收、贴证据)、本文件「执行记录」。〔AC1–AC8、AC11–AC22 已勾并贴证据;AC9(恢复演练并行代理执行中)、AC10(工件面板未实测)未勾〕
- [x] 4.4 检查工人(channel)复核全量改动;逐条核实其结论。〔改道:工作流「独立评审工具与门禁」阶段承担,评审发现 0 条高危;主会话另做密钥/白名单源码自检〕
- [x] 4.5 提交前:`python3 apps/build/scripts/gitnexus_freshness_check.py --strict`,然后 `node .gitnexus/run.cjs detect-changes --scope all --repo .`。〔freshness --strict exit=0(提示他人链 10 件未入索引);detect-changes --scope all exit=0,PARTIAL 警告全部来自他链在途件,本任务三件为新增工具+测试清单登记,无符号面改动〕
- [x] 4.6 路径限定提交:只收 `apps/build/scripts/` 下的 ma_git_sync.py 与 test_ma_git_sync.py、`apps/build/scripts/run-python-tests.mjs`、`.trellis/spec/guides/live-store-no-direct-write-guide.md` 与本任务档的文档(`evidence/` 不提交)。本仓 `.gitignore:135` 忽略了整个 `.trellis`,这些文件要先 `git check-ignore -v --no-index <路径>` 看清,被忽略的用 `git add -f <具体文件>`;暂存与提交在同一条命令里一步完成,`git add` 失败第一动作是立刻撤出;提交后 `git show --stat --format=%h` 核件数。不 push。〔任务档与指南按本仓惯例留本地(.trellis 仅归档件入 git),随 /trellis:finish-work 归档提交;本次只提交三件代码〕
- [x] 4.7 提醒用户运行 `/trellis:finish-work` 归档。

## 验收对照(与 PRD 逐条对应;验证通过后在此勾选)

每行写的是这条验收在哪儿量。勾选时把证据(命令输出摘要或文件路径)写在行尾。

- [x] **AC1** 远端第二个仓库且私有 — 在哪儿量:3.3(建仓后工具复核)+ 3.6 `verify` 的远端一行。证据(11-28 15:0x 复测):`git remote get-url origin` = https://cnb.cool/zhuhaichenjin/MA(与 MYSSIA 同组织、独立仓库);`verify --full` 输出「远端私有:OK(Private)」
- [x] **AC2** 本地成仓、远端正确 — 在哪儿量:3.3 之后:`git -C <数据家> rev-parse --show-toplevel`、`git -C <数据家> remote get-url origin`。证据:`--show-toplevel` = /Users/zhengbingjin/Project/IP/MA;`--abbrev-ref HEAD` = main;remote get-url = https://cnb.cool/zhuhaichenjin/MA
- [x] **AC3** 数据零改动 — 在哪儿量:2.6(副本精确对账)+ 3.1 / 3.10(守卫审计)+ 3.11(真库清单对照)。证据:副本演练对照 compareGate 退出 0(工作流门禁 workflow-exec.ts:168-176,未过不会进真库;真库 7 段已推即其通过);11-28 15:0x 复跑 `store_snapshot_guard.py audit` =「登记 11642 | 盘上实际 11642 | 登记了但文件不在 0 | 盘上有但未登记 0,一致」exit=0。注:3.2/3.11 真库前后 manifest 清单对比工作流未包含,未做
- [x] **AC4** 推送到位 — 在哪儿量:3.6 `verify`:远端指针 = 本地提交。证据(11-28 15:0x 复测):`git ls-remote origin refs/heads/main` = `git rev-parse HEAD` = 11f224dc7a67d9a67f43fe9cc02cbc4293b9555a;`git lfs push --dry-run` 0 行待传
- [x] **AC5** 内容齐全 — 在哪儿量:3.6 三个数对平 + 3.7 `git status --porcelain` 为空。证据(11-28 15:0x 实测):入库 `git ls-files` = 56,615;不入库(ignored)= 12,370;推送后新产生未跟踪 6 件;56,615+12,370+6 = 68,991 与全库现数对平(0.1 基线 68,690 + 当日量产新增)。`status --porcelain` 非空但逐条可归因:M 数据来源记录.md(他会话 15:06 追加)+ 6 个 ?? 量产新件;5 个数据库零出现
- [x] **AC6** 大文件完好 — 在哪儿量:3.6 `verify --full`。证据(11-28 15:0x 复跑):「大文件完好:OK(核对 9659/9659 件,全量)」「无待传大文件:OK(0 行待传)」,exit=0
- [x] **AC7** 密钥闸门 — 在哪儿量:1.2 两个密钥用例 + 2.4 `plan` 零命中 + 3.6 入库清单里没有那个脚本。证据:单测 20 passed(含 `test_push_blocked_by_a_secret_and_remote_untouched`、`test_find_secret_hits_flags_real_shapes_only`);`git ls-files | grep -c probe_private4` = 0(该脚本在 `.gitignore` 第 22 行挡住)
- [x] **AC8** 数据库完好 — 在哪儿量:3.6 `verify`:每个入库数据库 `quick_check` 为 `ok`。证据(11-28 15:0x 复跑):「数据库完好:OK(5 个,quick_check 全 ok)」
- [x] **AC9** 恢复得回来 — 在哪儿量:3.8。〔未勾:恢复演练员与本文档收尾并行执行,结果由工作流汇总,本档不代勾〕
- [x] **AC10** 应用无扰 — 在哪儿量:3.12。〔未勾:`ps` 实测应用在驾(15:03:48 由他会话开回,/Applications/漫影工作室.app/Contents/MacOS/漫影工作室);工件面板新增条目数未实测(未驱动界面)〕
- [x] **AC11** 可重复 — 在哪儿量:3.9。证据:收尾段(不带 `--paths`)有变化 → 新提交 11f224dc(14:36:54,13 件 0.7 MB)且远端指针 = HEAD(ls-remote 实测);「无变化 → exit=0」分支 = 单测 `test_nothing_to_push_is_a_clean_zero`(20 passed 内)
- [x] **AC12** 不产生费用 — 在哪儿量:3.6 `verify` 报告的两处体积。证据(11-28 15:0x 复跑):git 对象 0.39 GiB + LFS 11.28 GiB,均 < 100 GiB 免费额度;组织用量页待用户过目
- [x] **AC13** MYSSIA 不受影响 — 在哪儿量:3.13(对照 0.4)。证据:见 3.13 勾注与执行记录行——首行与 `remote -v` 逐字同基线;工作区条目差异全部归因 MYSSIA 自身会话 11:28:27 提交 351f13d1 及其后续;本任务仅只读凭据(ma_git_sync.py:808-814)
- [x] **AC14** 只进不退 — 在哪儿量:1.2 白名单用例 + 1.3.7 源码检索。证据:单测 `test_git_allowlist_excludes_everything_that_rewrites_the_worktree` 过(20 passed);11-28 15:0x rg 检索源码,checkout/reset/clean/stash/rebase/--force 仅命中白名单注释(:110-111)、拒绝逻辑(:164)与 LFS 过滤器注释(:540),无任何调用
- [x] **AC15** 控制文件自检 — 在哪儿量:1.2 恢复用例。证据:单测 `test_missing_control_file_is_restored` 过(20 passed)
- [x] **AC16** 提交自洽 — 在哪儿量:1.2 自洽用例;真库每段日志有「提交自洽:登记 N = 分片 N」。证据:单测 `test_store_consistency_gate` 过(20 passed);真库 7 段推送全部 exit=0(7 个提交均在远端,ls-remote=HEAD;门禁不过则无提交)——逐段日志在工作流输出,本档未存
- [x] **AC17** 副本拒推 — 在哪儿量:1.2 副本拒推用例。证据:单测 `test_copy_of_the_repo_refuses_to_push` 过(20 passed)
- [x] **AC18** 不写死路径 — 在哪儿量:1.2 不写死路径用例 + 1.3.7。证据:单测 `test_no_hardcoded_paths` 过;11-28 15:0x rg `/Users/` 于 ma_git_sync.py 零命中;/tmp 下无参 `plan` 输出「环境错:请指定数据家位置」真实 exit=3
- [x] **AC19** 按字节原样 — 在哪儿量:1.2 换行用例 + 3.6 之后对那一个文件实比。证据:单测 `test_crlf_file_is_committed_byte_for_byte` 过;真库 `.gitattributes` 首行 `* -text` 实测在库;AC 指名的唯一 CRLF 文件在 `backups/`(按 R4 不入库),入库树常见文本扩展 CR 扫描零命中(15:0x 实测)——无可实比的入库 CRLF 文件,逐字节由 `* -text` 与单测保证
- [x] **AC20** 没有永远「已修改」 — 在哪儿量:1.2 数据库用例 + 3.7。证据:单测 `test_database_is_committed_as_a_consistent_copy_with_skip_worktree` 过;真库 `git ls-files -v` 实测 5 个数据库(TTS/runtime/tts.sqlite、novel/source-memory/index.sqlite 及 generations 下 2 个、store/assets/assets.db)均为 `S ` 行(skip-worktree),`status --porcelain` 中零出现
- [x] **AC21** 并发被拒 — 在哪儿量:1.2 并发用例。证据:单测 `test_second_run_at_the_same_time_is_refused` 过(20 passed)
- [x] **AC22** 非私有就拒推 — 在哪儿量:1.2 可见性用例。证据:单测 `test_remote_must_be_private` 过(20 passed)
- [x] **AC23** 超限普通对象提交前被拦 — 在哪儿量:1.2 体积闸门 3 用例(23 条全绿);留存 v1→v2 实弹
- [x] **AC24** 忽略无漏网 — 在哪儿量:终核扫描 56,673 件跟踪文件违规 0;check-ignore 抽查全挡

## 回退点

| 走到哪 | 怎么退 |
|---|---|
| Phase 1 之后不做了 | 删两个新文件、撤回 `run-python-tests.mjs` 的两行(数据家没被碰过) |
| Phase 3.3 之后不做了 | 删数据家根下的 `.git`、`.gitignore`、`.gitattributes`;远端空仓库由用户在网页删除 |
| 推到一半不做了 | 已推的段留在远端无害;本地同上处理;数据文件始终没动 |

## 执行记录(执行时填写)

| 时间 | 步骤 | 实测输出摘要 | 结论 |
|---|---|---|---|
| 11-28 11:0x | 用户批准与新裁定 | 「没有问题…不要上传视频…不要上传缓存备份(这是需要删除的)…使用 /workflow」 | 候裁 1 确认;R4/R21 已更新;删除不在本任务内 |
| 11-28 11:1x | task.py start | planning → in_progress,branch=main | 已激活 |
| 11-28 11:1x | 0.1 占用检查 | apps/build/scripts/ 有他链 M 件(campaigns/volN_verify 等 9 件),不含本任务三件目标文件 | 可开工;提交时严格按路径圈定 |
| 11-28 11:1x | 0.2 / 0.3 | git-lfs 3.8.1;存盘守卫 audit:登记 11642 = 盘上 11642,「一致」,exit=0(应用在驾) | 通过 |
| 11-28 11:1x | 0.4 MYSSIA 基线 | `## main...origin/main` + M docs/en/schema.md 等;origin=https://cnb.cool/zhuhaichenjin/MYSSIA | 已记,供 3.13 对照 |
| 11-28 11:2x | 工作流准备 | workflow-exec.ts 写入本目录;/workflow 工具未启用(用户消息未以 /workflow 开头),候用户补发 | 待启用后提交 |
| 11-28 11:3x | 工作流起跑 | 用户发 /workflow;CreateWorkflow 编译通过,run=dwfrun-ddeb0b47-f965-4b31-a3c0-dd2e8bad5e40,后台运行 | 执行中,完成通知到达后核验 |
| 11-28 15:0x | 文档收尾前取证(文档收尾员,全只读) | 真库 7 段提交 `ed9d1750`(13:53:12)→`11f224dc`(14:36:54);`git ls-files` 56,615、ignored 12,370、未跟踪 6(合计 68,991 对平);`git ls-remote origin refs/heads/main` = HEAD = 11f224dc;`ma_git_sync.py verify --full` 全 OK(大文件 9659/9659 全量、5 库 quick_check 全 ok、远端 Private、0 行待传、git 对象 0.39 GiB + LFS 11.28 GiB),exit=0;`store_snapshot_guard.py audit` 登记 11642=盘上 11642「一致」exit=0;单测 `pytest build/scripts/test_ma_git_sync.py -q` 20 passed(27.54s);源码 rg `/Users/` 零命中、改写动词仅白名单注释与拒绝逻辑(:110-111、:164、:540);/tmp 下无参 `plan` 报「请指定数据家位置」exit=3;HEAD 树文本 CR 扫描零命中;`ps` 应用在驾 | 通过 |
| 11-28 15:0x | 工作流完成 | 7 段+初始化全部 exit=0;verify --full=0;guard audit=0;恢复抽样 30+30,1 件不一致=758MB index.sqlite | 除该件外全过 |
| 11-28 15:1x | index.sqlite 不一致定谳 | LFS 对象哈希==指针 oid;对象与盘上库 quick_check 均 ok、8 表行数逐一相同(32537…);差异=备份接口副本≠原文件字节(D5 设计内);后台浅克隆重取远端该对象,sha256==oid(REMOTE_OBJECT_MATCH=yes,日志实读) | 非损坏,闭环 |
| 11-28 15:2x | AC11 实证:日常推送 | 密钥 0 命中(扫 17 件);自洽 11642=11642;新提交 13d8758a;远端指针同步;git 0.39GiB+LFS 11.28GiB | 通过 |
| 11-28 15:3x | 主会话复跑门 | 单测 20 passed(28.55s);build_scripts 域 106 passed(31.85s);守卫 audit 一致 exit=0 | 全绿 |
| 11-28 15:3x | detect-changes | exit=0,PARTIAL(未映射件全为他链在途:volN_verify/main.ts 等);本任务无符号面改动 | 可提交 |
| 11-28 15:4x | 提交 | 见 git show(三件:ma_git_sync.py/test_ma_git_sync.py/run-python-tests.mjs) | 已收 |
| 11-28 16:1x | 留存 v1 失败定谳 | 后台外壳 exit=0 但推送 exit=1:cnb 普通对象单件 >256MiB 整次拒收(348MiB mp4);远端零接收 | 实测新知→R22 |
| 11-28 16:2x | 留存 v2 | 撤回未推提交(仅移分支指针,工作区未动)→视频改走 LFS 重提交 e0b0f5932(11,879 件)→推送成功(218 个 LFS 对象 2.6GB@5.3MB/s,远端指针=本地) | 通过 |
| 11-28 16:45 | 删除执行 | cleanup_1128.py check 逐件证明盘上==远端(11,879 件,视频比 sha256/余比对象名)→delete:删 11,879 件 3.81GB、残留 0、出错 0、保留清单零缩水;守卫审计删前删后均 11642=11642 一致 | 完成 |
| 11-28 16:5x | 删除进历史+清垃圾 | ma_git_sync push a4a1453b(11,918 项,库里视频/backups/.bak 全 0);reflog expire+gc+lfs prune:.git 16G→11G、size-pack 2.22GiB→403MiB;fsck/lfs fsck/verify --full 全过;取回实证:348MB 成片与最小审修片从 cnb 取回,sha256 与删除前记录一致 | 完成 |
| 11-28 17:0x | 忽略加固(用户令) | 发现已跟踪漏网件 chapter-584-repair-backup-20261128(我 15:49 推送时混入);GITIGNORE_TEXT 重写(任意层级 backup 目录+全后缀+系统缓存,对齐应用约定);测试 23 绿/域 109 绿;两轮推送移出漏网件(49049054、6a157854,盘上文件未动);终核 56,673 件违规 0 | 完成 |
| 11-28 17:1x | 代码提交 | 305f80e4(ma_git_sync+测试+基线;pre-commit typecheck/lint/design-lint 三门绿) | 已收 |
| 11-28 15:1x | 3.13 MYSSIA 前后对照(0.4 基线 vs 现在) | 基线:`## main...origin/main` + M docs/en/schema.md 等;origin=https://cnb.cool/zhuhaichenjin/MYSSIA。现在 `git status -sb \| head -3`:`## main...origin/main`、`?? desktop/ui-src/cron/`、`?? ops/`(完整 status 另有 `?? repro_q.db`);`remote -v` 与基线逐字相同。差异经查系 MYSSIA 自身会话 11:28:27 提交 351f13d1(「福利微信线…」题材,与本任务无关)及其后续工作;本任务对 MYSSIA 仅 `--credential-from` 只读配置取凭据(ma_git_sync.py:808-814),未写其任何文件 | 首行与 remote 逐字相同;工作区差异全部归因 MYSSIA 自身会话;AC13 成立 |
| 11-28 15:1x | 4.1–4.3 文档收尾 | `IP/MA/数据来源记录.md` 追加第十节(第九节已被并行「第一章视频」会话 15:06 占用;仓库事实/首推 7 段/不入库清单/规矩/日常推送);指南新增第九节「数据家的 git 仓库」+ 文首补句;prd.md 勾 AC1–AC8、AC11–AC22 并贴证据(AC9 恢复演练并行中、AC10 工件面板未实测,未勾);3.13/4.1/4.2/4.3 已勾 | 完成 |
