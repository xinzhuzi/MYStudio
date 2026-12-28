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
    text = ("KEY='%s'\n" % FAKE_ZHIPU +                    # 1 命中:不带前缀的大写变量名(1.2 原文漏拼接号,补 +,语义不变)
            'token = os.environ["T"]\n' +                  # 2 不命中:环境变量引用
            'api_key = "%s"\n' % FAKE_SK +                 # 3 命中
            '{"key": "storyboards"}\n' +                   # 4 不命中:业务域键名(真实语料里的误报)
            "Authorization: Bearer %s\n" % ("x" * 30))     # 5 命中
    hits = m.find_secret_hits(text.encode())
    assert {1, 3, 5} <= {h[1] for h in hits}
    assert not ({2, 4} & {h[1] for h in hits})
    assert m.find_secret_hits(b"plain text\n" * 20) == []
    own = m.find_secret_hits(b"cfg\n" * 6 + b"v=s3cr3t-literal-value-xyz\n", extra_literals=["s3cr3t-literal-value-xyz"])
    assert [h[1] for h in own] == [7]


def test_whitelist_relaxes_a_pinned_false_positive_only():
    # 误报白名单(2026-12-26):只放「同一文件、同一内容哈希、同一行号、同一规则」的一条。
    blub = b"pat = r\"---- BEGIN (PEM |EC |OPENSSH )?PRIVATE KEY-----|sk-[A-Za-z0-9]{20,}\"\n"
    digest = m._blob_sha256(blub)
    hits = m.find_secret_hits(blub)
    assert len(hits) == 1
    rule, lineno, _var = hits[0]
    path = "some/where/an-audit.py"
    m._SECRET_WHITE[(path, digest)] = {(lineno, rule)}
    try:
        assert m._is_whitelisted(path, blub, lineno, rule) is True
        assert m._is_whitelisted(path, blub, lineno, "别种规则") is False
        assert m._is_whitelisted(path, blub, lineno + 1, rule) is False
        assert m._is_whitelisted("another/file.py", blub, lineno, rule) is False
        assert m._is_whitelisted(path, blub + b" ", lineno, rule) is False      # 内容变了:不再放行
        assert m._is_whitelisted(path, b"x\n" + blub, lineno, rule) is False    # 行号会错位,但哈希已变
    finally:
        del m._SECRET_WHITE[(path, digest)]
    assert m._is_whitelisted(path, blub, lineno, rule) is False


def test_real_pinned_entries_all_match_their_files():
    # 真名单:13 个文件、19 处;这正是 1226 全量推送被拦的那 19 处误报。逐个核「哈希对得上、每处命中都被放行」。
    # 关于跳过:数据家不在本机、或某个被列文件不在,用 return 跳过这一条(不在用例体内调 pytest.skip(allow_module_level=True),
    # 那个调用会跳过整个模块)。
    repo = Path("/Users/zhengbingjin/Project/IP/MA")
    if not repo.exists():
        return
    import hashlib
    total = 0
    for (rel, digest), lines in m._SECRET_WHITE.items():
        fp = repo / rel
        if not fp.exists():
            return
        blub = fp.read_bytes()
        assert hashlib.sha256(blub).hexdigest() == digest, rel
        hits = m.find_secret_hits(blub)
        assert {(ln, rule) for rule, ln, _ in hits} == lines, rel
        for rule, ln, _var in hits:
            assert m._is_whitelisted(rel, blub, ln, rule), (rel, ln, rule)
        total += len(hits)
    assert total == 19


def test_gate_secrets_relaxes_a_pinned_hit_through_the_real_gate(tmp_path, isolated_git):
    # 闸门层的钉子(评审 1226-12-26 必改项):走真 _gate_secrets,不直接调 _is_whitelisted。
    # ① 白名单里登记过的(文件、内容哈希、行号、规则)在闸门处不抛 Blocked;
    # ② 同一文件改一个字节(哈希对不上)→ 照样抛「密钥闸门拦下」;
    # ③ 名单外的普通命中(原名照旧)→ 照旧抛。
    home, _remote = make_repo(tmp_path)
    assert m.main(["push", "--root", str(home)]) == 0
    blob = b"pat = r\"---- BEGIN (PEM |EC |OPENSSH )?PRIVATE KEY-----|sk-[A-Za-z0-9]{20,}\"\n"
    hits = m.find_secret_hits(blob)
    assert len(hits) == 1
    rule, lineno, _var = hits[0]
    path = "some/where/an-audit.py"
    (home / path).parent.mkdir(parents=True, exist_ok=True)
    (home / path).write_bytes(blob)
    m.run_git(str(home), "add", "-A", "--", path)
    key = (path, m._blob_sha256(blob))
    m._SECRET_WHITE[key] = {(lineno, rule)}
    try:
        m._gate_secrets(str(home))                       # 登记过的:不抛
    finally:
        del m._SECRET_WHITE[key]
    with pytest.raises(m.Blocked) as raised:
        m._gate_secrets(str(home))                       # 没登记:照旧拦
    assert "密钥闸门拦下" in str(raised.value)
    # 登记了但文件内容改一个字节(哈希对不上)→ 仍照旧拦
    (home / path).write_bytes(blob + b"# changed\n")
    m.run_git(str(home), "add", "-A", "--", path)
    m._SECRET_WHITE[key] = {(lineno, rule)}
    try:
        with pytest.raises(m.Blocked):
            m._gate_secrets(str(home))
    finally:
        del m._SECRET_WHITE[key]
    # 名单外的普通命中:照旧拦(同一工作树换一个未登记的假密钥文件)
    (home / "probe.sh").write_text("#!/bin/bash\nKEY='%s'\n" % FAKE_ZHIPU)
    m.run_git(str(home), "add", "-A", "--", "probe.sh")
    with pytest.raises(m.Blocked) as raised:
        m._gate_secrets(str(home))
    assert "密钥闸门拦下" in str(raised.value)


def test_control_file_texts():
    assert m.GITATTRIBUTES_TEXT.splitlines()[0] == "* -text"
    lfs_lines = [ln for ln in m.GITATTRIBUTES_TEXT.splitlines()[1:] if ln.strip()]
    assert lfs_lines and all(ln.endswith("filter=lfs diff=lfs merge=lfs -text") for ln in lfs_lines)
    assert "three-artifacts/tools/probe_private4.sh" in m.GITIGNORE_TEXT
    assert ".DS_Store" in m.GITIGNORE_TEXT and "._*" in m.GITIGNORE_TEXT
    # 备份/副本(2026-11-28 用户令「好好搞一下忽略」):任意层级、含 backup 的目录名、各旧件后缀
    assert "backups/" in m.GITIGNORE_TEXT and "*backup*/" in m.GITIGNORE_TEXT
    assert "visual-continuity-backups/" in m.GITIGNORE_TEXT
    for suf in ("*.bak", "*.bak-*", "*.pre-*", "*.before-*", "*.codex-*", "*.smoke-*",
                "*.old", "*.orig", "*.prev", "*.backup", "*~", "*.swp", "*.tmp", "*.rej"):
        assert suf in m.GITIGNORE_TEXT, suf
    assert "*.mp4" in m.GITIGNORE_TEXT and "*.m4v" in m.GITIGNORE_TEXT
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
    # 1.2 原文的期望清单漏了 make_repo 预置的 README.md(与真实数据家一致,init 只多出三项,见 2.3 口径),补上
    assert sorted(p.name for p in home.iterdir()) == [".git", ".gitattributes", ".gitignore", "README.md", "keep.txt"]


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


def test_repo_config_drift_is_repaired(tmp_path, isolated_git):
    """仓库本地配置是 R16 的第三个控制文件(评审#2):被改动/缺失要自动写回建仓值。"""
    home, _ = make_repo(tmp_path)
    m.run_git(str(home), "config", "--local", "core.autocrlf", "input")            # 改动
    m.run_git(str(home), "config", "--local", "--unset", "filter.lfs.required")    # 删关键位
    assert m.main(["plan", "--root", str(home)]) == 0
    assert m.run_git(str(home), "config", "--local", "--get", "core.autocrlf").strip() == "false"
    assert m.run_git(str(home), "config", "--local", "--get", "filter.lfs.required").strip() == "true"


def test_videos_and_backups_stay_out(tmp_path, isolated_git):
    home, _ = make_repo(tmp_path, {
        "backups/store/x.json": b"{}",
        "a/clip.mp4": b"\0" * 32,
        "store/props.json.bak-guiyuan-1126": b"{}",
        "novel/ch.pre-1128-append": b"",
        "keep.wav": b"\0" * 16,
        "store/assets/backups/y.json": b"{}",                              # 嵌套 backups/(2026-11-28 审计发现的漏洞)
        "novel/drama-repaired/chapter-1-repair-backup-20261128/z.md": b"",  # 名字含 backup 的目录
        "visual-continuity-backups/v.json": b"{}",                          # 应用的第二个备份根
        "x/.DS_Store": b"\0" * 8, "x/._keep.md": b"macos-meta",
        "pkg.tar.old": b"", "clip.m4v": b"\0" * 8,
    })
    assert m.main(["push", "--root", str(home)]) == 0
    files = set(m.run_git(str(home), "ls-files").splitlines())
    assert "a/clip.mp4" not in files and "clip.m4v" not in files   # 视频不上传(用户裁定)
    assert "backups/store/x.json" not in files                     # backups/ 不上传(用户裁定)
    assert "store/assets/backups/y.json" not in files              # 任意层级的 backups/
    assert "novel/drama-repaired/chapter-1-repair-backup-20261128/z.md" not in files
    assert "visual-continuity-backups/v.json" not in files
    assert "store/props.json.bak-guiyuan-1126" not in files
    assert "novel/ch.pre-1128-append" not in files
    assert "pkg.tar.old" not in files
    assert "x/.DS_Store" not in files and "x/._keep.md" not in files
    assert "keep.wav" in files                                     # 音频照常入库


def test_nothing_to_push_is_a_clean_zero(tmp_path, isolated_git):
    home, _ = make_repo(tmp_path)
    assert m.main(["push", "--root", str(home)]) == 0
    assert m.main(["push", "--root", str(home)]) == 0
    assert m.run_git(str(home), "status", "--porcelain") == ""


def test_unpushed_commit_is_resumed_by_next_push(tmp_path, isolated_git):
    """已提交未推(评审#1):重跑 push 必须续推到远端指针=本地,不许误报「无变化」。"""
    home, remote = make_repo(tmp_path)
    assert m.main(["push", "--root", str(home)]) == 0
    (home / "later.txt").write_text("committed but not pushed\n")
    m.run_git(str(home), "add", "-A")
    m.run_git(str(home), "commit", "-m", "manual")
    local = m.run_git(str(home), "rev-parse", "HEAD").strip()
    assert head_of(remote) != local                       # 本地领先,远端落后
    assert m.main(["push", "--root", str(home)]) == 0     # 重跑即续(design §5)
    assert head_of(remote) == local                       # 续推后远端指针 = 本地提交
    assert m.main(["push", "--root", str(home)]) == 0     # 追平后再跑才是「无变化」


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


def test_non_https_non_file_remote_is_refused(tmp_path, isolated_git):
    """ssh 等其他协议远端(评审#3):init 就拒;已建仓的被远端闸门拦下,推不出去。"""
    home = tmp_path / "home2"
    home.mkdir()
    (home / "README.md").write_bytes(b"x\n")
    assert m.main(["init", "--root", str(home), "--repo", "demo",
                   "--remote-url", "git@somehost.example:u/public-repo.git"]) == 3
    home3, _ = make_repo(tmp_path)
    url = "git@somehost.example:u/public-repo.git"
    m.run_git(str(home3), "remote", "set-url", "origin", url)
    m.run_git(str(home3), "config", "ma-sync.remote-url", url)
    assert m.main(["push", "--root", str(home3)]) == 1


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


# ---------- 体积闸门(R22:cnb 普通对象单件上限 256 MiB,2026-11-28 实测) ----------

def test_oversize_plain_blob_is_blocked_before_commit(tmp_path, isolated_git, monkeypatch):
    monkeypatch.setattr(m, "MAX_PLAIN_BLOB", 2048)            # 把上限调小(高于两个控制文件、低于 4096 字节的测试件),免得测试真造 256 MiB
    home, remote = make_repo(tmp_path)
    assert m.main(["push", "--root", str(home)]) == 0
    before = head_of(remote)
    (home / "大 文件.bin").write_bytes(b"\0" * 4096)         # .bin 不走 LFS → 普通对象;路径带空格和中文
    assert m.main(["push", "--root", str(home)]) == 1
    assert head_of(remote) == before
    assert m.run_git(str(home), "rev-parse", "HEAD").strip() == before       # 提交前就拦下:本地也没多出提交
    assert (home / "大 文件.bin").exists()                                  # 文件原样留在工作区
    (home / "大 文件.bin").unlink()
    (home / "big.png").write_bytes(b"\x89PNG" + b"\0" * 4096)               # 走 LFS:指针很小,不受普通对象上限约束
    assert m.main(["push", "--root", str(home)]) == 0
    assert "big.png" in m.run_git(str(home), "ls-files").splitlines()


def test_unpushed_oversize_commit_is_blocked_before_push(tmp_path, isolated_git, monkeypatch):
    monkeypatch.setattr(m, "MAX_PLAIN_BLOB", 2048)
    home, remote = make_repo(tmp_path)
    assert m.main(["push", "--root", str(home)]) == 0
    before = head_of(remote)
    (home / "big.bin").write_bytes(b"\0" * 4096)
    m.run_git(str(home), "add", "big.bin")
    m.run_git(str(home), "commit", "-m", "manual")          # 工具之外的手工提交
    assert m.main(["push", "--root", str(home)]) == 1       # 推送前拦下
    assert head_of(remote) == before


def test_plan_prescans_oversize_plain_blobs(tmp_path, isolated_git, monkeypatch, capsys):
    monkeypatch.setattr(m, "MAX_PLAIN_BLOB", 2048)
    home, _ = make_repo(tmp_path)
    (home / "big.bin").write_bytes(b"\0" * 4096)
    (home / "big.png").write_bytes(b"\x89PNG" + b"\0" * 4096)
    assert m.main(["plan", "--root", str(home)]) == 0
    out = capsys.readouterr().out
    head_line = [ln for ln in out.splitlines() if ln.startswith("体积预扫")]
    assert head_line and head_line[0].endswith("的 1 件(推送时会被拦)")     # 只算不走 LFS 的那一件
    assert any(ln.startswith("  big.bin") for ln in out.splitlines())


def test_plan_prescan_relaxes_a_pinned_hit(tmp_path, isolated_git, capsys):
    # 预扫层的钉子(1226 实录:闸门认了白名单、plan 的预扫没认,预演仍报 19 命中,与真正推送的结果对不上)。
    # 没登记:预扫报 1 命中并逐条列出;登记后:报 0 命中、不再列出。
    home, _remote = make_repo(tmp_path)
    blob = b"pat = r\"---- BEGIN (PEM |EC |OPENSSH )?PRIVATE KEY-----|sk-[A-Za-z0-9]{20,}\"\n"
    hits = m.find_secret_hits(blob)
    assert len(hits) == 1
    rule, lineno, _var = hits[0]
    path = "some/where/an-audit.py"
    (home / path).parent.mkdir(parents=True, exist_ok=True)
    (home / path).write_bytes(blob)
    assert m.main(["plan", "--root", str(home)]) == 0
    out = capsys.readouterr().out
    assert "密钥预扫:1 命中" in out
    assert "名单放行" not in out                          # 没有放行就不提名单
    assert any(ln.startswith("  %s:%d " % (path, lineno)) for ln in out.splitlines())
    key = (path, m._blob_sha256(blob))
    m._SECRET_WHITE[key] = {(lineno, rule)}
    try:
        assert m.main(["plan", "--root", str(home)]) == 0
    finally:
        del m._SECRET_WHITE[key]
    out = capsys.readouterr().out
    assert "密钥预扫:0 命中" in out
    assert "其中 1 处名单放行" in out                      # 放行了几处要看得见
    assert not any(ln.startswith("  %s:%d " % (path, lineno)) for ln in out.splitlines())
