#!/bin/sh
# 拦截 .trellis/tasks/ 入库(2026-12-03 用户裁定:.trellis 下面的任务不应该上传)。
# 暂存集相对 HEAD 新增/改动/改名的路径里出现 .trellis/tasks/ 即退出 1 并点名路径;
# 删除(解除跟踪)不拦;其余退出 0。只读:只跑一次 git diff --cached,不改索引、不碰工作树。
# 供 .husky/pre-commit 与 commit_gate.sh 共用;自测见 reject_tracked_trellis_tasks.test.mjs。
set -eu

git rev-parse --is-inside-work-tree >/dev/null 2>&1 || {
  echo "❌ [trellis-tasks] 不在 git 工作树内,无法核对暂存集;拒绝放行" >&2
  exit 1
}

# 只认增改改名(A/C/M/R/T):解除跟踪的删除必须能提交,否则误入库的任务档摘不掉。
# 路径限定必须锚定仓库根(:(top)):钩子在 apps/ 下调用,裸相对路径会被解析成 apps/.trellis/tasks 而恒空。
STAGED="$(git diff --cached --name-only -z --diff-filter=ACMRT -- ':(top).trellis/tasks' | tr '\0' '\n')"
[ -n "$STAGED" ] || exit 0

echo "❌ [trellis-tasks] .trellis/tasks/ 不入库(2026-12-03 用户裁定:任务档只留本机,不上传)。" >&2
echo "   本次提交含以下任务档,请先移出暂存区(本地文件保留):" >&2
printf '%s\n' "$STAGED" | sed 's/^/     /' >&2
echo "   取消暂存: git restore --staged -- <路径>(已跟踪的用 git rm --cached -- <路径>)" >&2
echo "   归档/记日志不需要任何提交动作;禁止 git add -f 或 --no-verify 绕过。" >&2
exit 1
