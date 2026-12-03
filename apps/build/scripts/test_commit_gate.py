"""test_commit_gate —— commit_gate.sh 自测(R3;design §6;prd AC4)。

两例(design §6 规定):
  1. 无关暂存保护:跑前已有清单外 staged 件 → RED 且该件原样保留(未被 unstage)。
  2. 一致放行:staged 与 pathspec 完全一致 → green,提交成立且恰好含清单件。
外加防御例:pathspec 死路径 → RED(排除 WIP 后 HEAD 死路径事故的机器化)。
删除回归组(2026-09-29 坐实盲区:首版 P_SET 只看 git ls-files,清单内删除被误判
「清单外之件」RED——一切含删除的提交被拦):
  4. git rm 后 gate -- 目录 → green,删除入库。
  5. 未暂存 rm + gate -- 文件 → green(git add 暂存删除)。
  6. 混合(改件+git rm 删除件均列 pathspec)→ green,两件同笔入库。
  7. 子目录 cwd 调用(锁口径统一回归:ls-files 相对 cwd vs diff 全路径错位)。

任务档拦截组(2026-12-03 用户裁定:.trellis/tasks 不入库):
  8. pathspec 含未跟踪任务档 → RED、不提交、暂存保留。
  9. 已跟踪任务档的未暂存修改被 add 暂存后 → RED(锁住 add 之后、提交前那道拦截)。
  10. 解除跟踪的删除 → green,提交成立且本地文件保留。

全部在 mktemp 临时 git repo 内进行,绝不触碰本仓工作树与暂存区。
"""
from __future__ import annotations

import subprocess
import tempfile
import unittest
from pathlib import Path

GATE = Path(__file__).with_name("commit_gate.sh")


def git(repo: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["git", "-C", str(repo), *args],
                          capture_output=True, text=True, timeout=60)


def make_repo(base: Path) -> Path:
    repo = base / "repo"
    repo.mkdir()
    assert git(repo, "init", "-q", "-b", "main").returncode == 0
    # 本地身份与开关(测试自足:不依赖全局 git config;gpgsign 关防环境签名卡死)
    assert git(repo, "config", "user.email", "gate-test@local").returncode == 0
    assert git(repo, "config", "user.name", "gate-test").returncode == 0
    assert git(repo, "config", "commit.gpgsign", "false").returncode == 0
    return repo


def run_gate(repo: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["bash", str(GATE), *args], cwd=str(repo),
                          capture_output=True, text=True, timeout=180)


class CommitGateTest(unittest.TestCase):
    def test_unrelated_staging_blocks_red_and_preserved(self):
        """例1:无关暂存保护——RED、不提交、既有暂存原样保留。"""
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            (repo / "base.txt").write_text("base\n", encoding="utf-8")
            self.assertEqual(git(repo, "add", "--", "base.txt").returncode, 0)
            self.assertEqual(git(repo, "commit", "-qm", "base").returncode, 0)
            head_before = git(repo, "rev-parse", "HEAD").stdout.strip()
            # 模拟并行会话:与本次 pathspec 无关的件已在暂存区
            (repo / "other.txt").write_text("other\n", encoding="utf-8")
            self.assertEqual(git(repo, "add", "--", "other.txt").returncode, 0)
            # 本次要提交的件(工作树新件,未暂存)
            (repo / "mine.txt").write_text("mine\n", encoding="utf-8")

            proc = run_gate(repo, "-m", "只提 mine", "--", "mine.txt")
            self.assertNotEqual(proc.returncode, 0, "清单外 staged 件在场必须 RED")
            out = proc.stdout + proc.stderr
            self.assertIn("other.txt", out, "差集必须点名无关暂存件")
            self.assertIn("原样保留", out, "必须明示不动既有暂存")
            # 未提交:HEAD 未动
            self.assertEqual(
                git(repo, "rev-parse", "HEAD").stdout.strip(), head_before,
                "RED 时绝不 commit")
            # 既有暂存原样保留:other.txt 仍在 staged 集且内容仍在
            staged = git(repo, "diff", "--cached", "--name-only").stdout.split()
            self.assertIn("other.txt", staged, "既有暂存不得被 unstage")
            self.assertIn("other", git(repo, "diff", "--cached", "--", "other.txt").stdout,
                          "other.txt 暂存内容不得丢失")

    def test_matching_pathspec_commits_green(self):
        """例2:一致放行——green,提交成立且恰好含清单件,HEAD 抽验在场。"""
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            (repo / "a.txt").write_text("a\n", encoding="utf-8")
            (repo / "b.txt").write_text("b\n", encoding="utf-8")

            proc = run_gate(repo, "-m", "新增两件", "--", "a.txt", "b.txt")
            self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
            committed = git(repo, "show", "--name-only", "--format=", "HEAD").stdout.split()
            self.assertEqual(sorted(committed), ["a.txt", "b.txt"],
                             "提交必须恰好含 pathspec 件")
            self.assertIn("a.txt |", proc.stdout, "git show HEAD --stat 抽验输出必须在场")
            self.assertIn("b.txt |", proc.stdout, "git show HEAD --stat 抽验输出必须在场")
            self.assertEqual(git(repo, "status", "--porcelain").stdout.strip(), "",
                             "提交后工作树应干净")

    def test_dead_pathspec_red(self):
        """防御例:pathspec 死路径 → RED(git add 失败),不产生提交。"""
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            (repo / "base.txt").write_text("base\n", encoding="utf-8")
            self.assertEqual(git(repo, "add", "--", "base.txt").returncode, 0)
            self.assertEqual(git(repo, "commit", "-qm", "base").returncode, 0)
            head_before = git(repo, "rev-parse", "HEAD").stdout.strip()

            proc = run_gate(repo, "-m", "死路径", "--", "nope.txt")
            self.assertNotEqual(proc.returncode, 0, "死 pathspec 必须 RED")
            self.assertIn("git add 失败", proc.stdout + proc.stderr)
            self.assertEqual(git(repo, "rev-parse", "HEAD").stdout.strip(), head_before,
                             "RED 时绝不 commit")
            self.assertEqual(git(repo, "diff", "--cached", "--name-only").stdout.strip(), "",
                             "暂存区不得留痕")

    def test_tracked_trellis_task_red(self):
        """任务档不入库(2026-12-03 用户裁定):pathspec 含 .trellis/tasks/ 件 → RED、不提交、暂存原样保留。"""
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            (repo / "base.txt").write_text("base\n", encoding="utf-8")
            self.assertEqual(git(repo, "add", "--", "base.txt").returncode, 0)
            self.assertEqual(git(repo, "commit", "-qm", "base").returncode, 0)
            head_before = git(repo, "rev-parse", "HEAD").stdout.strip()
            # 照现实用法强制加入暂存(.trellis 被 .gitignore 挡,靠 -f 进来)
            task = repo / ".trellis" / "tasks" / "demo"
            task.mkdir(parents=True)
            (task / "prd.md").write_text("prd\n", encoding="utf-8")
            self.assertEqual(git(repo, "add", "-f", "--", ".trellis/tasks/demo/prd.md").returncode, 0)

            proc = run_gate(repo, "-m", "提任务档", "--", ".trellis/tasks/demo/prd.md")
            self.assertNotEqual(proc.returncode, 0, "任务档进暂存集必须 RED")
            self.assertIn(".trellis/tasks/demo/prd.md", proc.stdout + proc.stderr, "必须点名任务档路径")
            self.assertEqual(git(repo, "rev-parse", "HEAD").stdout.strip(), head_before,
                             "RED 时绝不 commit")
            self.assertIn(".trellis/tasks/demo/prd.md",
                          git(repo, "diff", "--cached", "--name-only").stdout.split(),
                          "既有暂存不得被 unstage")

    def test_tracked_trellis_task_unstaged_modification_red(self):
        """已跟踪任务档有未暂存修改并被列为 pathspec:add 会把它暂存,提交前那道拦截必须 RED(不提交)。"""
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            (repo / ".gitignore").write_text(".trellis\n", encoding="utf-8")
            self.assertEqual(git(repo, "add", "--", ".gitignore").returncode, 0)
            self.assertEqual(git(repo, "commit", "-qm", "gitignore").returncode, 0)
            task = repo / ".trellis" / "tasks" / "demo"
            task.mkdir(parents=True)
            (task / "prd.md").write_text("v1\n", encoding="utf-8")
            self.assertEqual(git(repo, "add", "-f", "--", ".trellis/tasks/demo/prd.md").returncode, 0)
            self.assertEqual(git(repo, "commit", "-qm", "tracked task").returncode, 0)
            head_before = git(repo, "rev-parse", "HEAD").stdout.strip()
            (task / "prd.md").write_text("v2\n", encoding="utf-8")  # 跑前未暂存

            proc = run_gate(repo, "-m", "改任务档", "--", ".trellis/tasks/demo/prd.md")
            self.assertNotEqual(proc.returncode, 0, "任务档的改动被 add 暂存后必须 RED")
            self.assertIn(".trellis/tasks/demo/prd.md", proc.stdout + proc.stderr, "必须点名任务档路径")
            self.assertEqual(git(repo, "rev-parse", "HEAD").stdout.strip(), head_before,
                             "RED 时绝不 commit")

    def test_tracked_trellis_task_untracking_deletion_green(self):
        """解除跟踪(删除已跟踪的任务档)放行:任务档消失的那笔提交必须能成立。"""
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            # 照本仓现实:.trellis 被 .gitignore 挡,任务档只能靠 -f 进来
            (repo / ".gitignore").write_text(".trellis\n", encoding="utf-8")
            self.assertEqual(git(repo, "add", "--", ".gitignore").returncode, 0)
            self.assertEqual(git(repo, "commit", "-qm", "gitignore").returncode, 0)
            task = repo / ".trellis" / "tasks" / "demo"
            task.mkdir(parents=True)
            (task / "prd.md").write_text("prd\n", encoding="utf-8")
            self.assertEqual(git(repo, "add", "-f", "--", ".trellis/tasks/demo/prd.md").returncode, 0)
            self.assertEqual(git(repo, "commit", "-qm", "tracked task").returncode, 0)
            self.assertEqual(git(repo, "rm", "-q", "--cached", "--", ".trellis/tasks/demo/prd.md").returncode, 0)

            proc = run_gate(repo, "-m", "解除任务档跟踪", "--", ".trellis/tasks/demo/prd.md")
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertEqual(git(repo, "ls-files", "--", ".trellis").stdout.strip(), "",
                             "提交后任务档应不再被跟踪")
            self.assertTrue((task / "prd.md").exists(), "本地文件必须保留")


    def _seed_repo_with_sub(self, base: Path) -> Path:
        """建含 sub/a.txt+sub/b.txt+root.txt 各一提交的 repo(删除组共用)。"""
        repo = make_repo(base)
        (repo / "sub").mkdir()
        for rel in ("sub/a.txt", "sub/b.txt", "root.txt"):
            target = repo / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(f"{rel}\n", encoding="utf-8")
            self.assertEqual(git(repo, "add", "--", rel).returncode, 0)
        self.assertEqual(git(repo, "commit", "-qm", "seed").returncode, 0)
        return repo

    def test_git_rm_staged_delete_commits_green(self):
        """删除例1:git rm 已暂存删除 + gate -- 目录 → green,删除入库(首版误判 RED)。"""
        with tempfile.TemporaryDirectory() as tmp:
            repo = self._seed_repo_with_sub(Path(tmp))
            self.assertEqual(git(repo, "rm", "-q", "--", "sub/a.txt").returncode, 0)

            proc = run_gate(repo, "-m", "删 sub/a.txt", "--", "sub")
            self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
            committed = git(repo, "show", "--name-only", "--format=", "HEAD").stdout.split()
            self.assertEqual(committed, ["sub/a.txt"], "提交必须恰好含删除件")
            self.assertEqual(git(repo, "status", "--porcelain").stdout.strip(), "",
                             "提交后工作树应干净")

    def test_unstaged_delete_commits_green(self):
        """删除例2:rm 未暂存 + gate -- 文件 → green(git add 暂存删除;首版误判 RED)。"""
        with tempfile.TemporaryDirectory() as tmp:
            repo = self._seed_repo_with_sub(Path(tmp))
            (repo / "root.txt").unlink()

            proc = run_gate(repo, "-m", "删 root.txt", "--", "root.txt")
            self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
            committed = git(repo, "show", "--name-only", "--format=", "HEAD").stdout.split()
            self.assertEqual(committed, ["root.txt"], "提交必须恰好含删除件")
            self.assertEqual(git(repo, "status", "--porcelain").stdout.strip(), "",
                             "提交后工作树应干净")

    def test_mixed_modify_and_delete_commits_green(self):
        """删除例3:改 sub/b.txt + git rm sub/a.txt 两件均列 pathspec → green 同笔入库。"""
        with tempfile.TemporaryDirectory() as tmp:
            repo = self._seed_repo_with_sub(Path(tmp))
            self.assertEqual(git(repo, "rm", "-q", "--", "sub/a.txt").returncode, 0)
            (repo / "sub" / "b.txt").write_text("modified\n", encoding="utf-8")

            proc = run_gate(repo, "-m", "改 b 删 a", "--", "sub/a.txt", "sub/b.txt")
            self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
            committed = git(repo, "show", "--name-only", "--format=", "HEAD").stdout.split()
            self.assertEqual(sorted(committed), ["sub/a.txt", "sub/b.txt"],
                             "混合提交必须恰好含删除件+修改件")
            self.assertEqual(git(repo, "status", "--porcelain").stdout.strip(), "",
                             "提交后工作树应干净")

    def test_gate_from_subdirectory_cwd_green(self):
        """删除例4(口径回归):cwd=子目录调 gate → green——ls-files 默认相对 cwd
        输出与 diff --name-only 全路径输出错位时 comm 恒不匹配(09-29 实遇)。"""
        with tempfile.TemporaryDirectory() as tmp:
            repo = self._seed_repo_with_sub(Path(tmp))
            (repo / "sub" / "b.txt").write_text("edited\n", encoding="utf-8")

            proc = subprocess.run(
                ["bash", str(GATE), "-m", "子目录改 b", "--", "b.txt"],
                cwd=str(repo / "sub"), capture_output=True, text=True, timeout=180)
            self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
            committed = git(repo, "show", "--name-only", "--format=", "HEAD").stdout.split()
            self.assertEqual(committed, ["sub/b.txt"], "子目录 pathspec 提交必须恰含该件")


if __name__ == "__main__":
    unittest.main()
