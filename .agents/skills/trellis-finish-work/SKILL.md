---
name: trellis-finish-work
description: "Wrap up the current session: verify quality gate passed, remind user to commit, archive completed tasks, and record session progress to the developer journal. Use when done coding and ready to end the session."
---

# Finish Work

Wrap up the current session: archive the active task (and any other completed-but-unarchived tasks the user wants to clean up) and record the session journal. Code commits are NOT done here — those happen in workflow Phase 3.4 before you invoke this command.

## Step 1: Survey current state

```bash
python3 ./.trellis/scripts/get_context.py --mode record
```

This prints:

- **My active tasks** — review whether any besides the current one are actually done (code merged, AC met) and should be archived this round.
- **Git status** — quick visual on what's dirty.
- **Recent commits** — you'll need their hashes in Step 4 for `--commit`.

Consider each task independently. Offer archive only for a task that passed its precheck and still needs approval. Carry forward any approval already granted for that task.

## Step 2: Sanity check — classify dirty paths

Run:

```bash
git status --porcelain
```

Filter out paths under `.trellis/workspace/` and `.trellis/tasks/` — those are managed by `add_session.py` and `task.py archive` auto-commits and will appear dirty as part of this skill's own work.

Use PRD scope, worker receipts, and current changes to identify the owner of each changed hunk. A path listed in the task or edited earlier is a lead, never proof of ownership of the whole file. Match shared-file hunks to their section or field.

- **This task has uncommitted changes** — return to Phase 3.4 with the exact scope. Keep other sessions' hunks outside the task's commit even when the path is shared.
- **The outstanding changes belong to parallel work outside the archive scope** — preserve them and continue the precheck.
- **Ownership is unclear** — verify the specific hunk with the latest task evidence or its owner. Report any uncertainty that affects this archive or a commit.

## Step 2.5: Multi-AI archive precheck

Before archiving ANY task, run the A1–A5 checklist from `.trellis/spec/guides/multi-agent-task-archive-gate-guide.md` (MYSTUDIO port 2026-08-31):

- **A1 active write conflicts and dependencies**: Use `task.py list` to find related tasks, then verify the actual section, JSON field, or artifact in scope. Block only for an overlapping in-flight write, a missing acceptance deliverable, or a live reference that the archive move would break. Treat shared paths and task status as leads to verify. Independent scopes and already delivered artifacts that remain accessible can pass A1. Keep ZCode and other sessions running. Coordinate only the affected work, and record the exact conflict, evidence, and release condition.
- **A2 dirty hunks**: `git status --porcelain` — hunks outside this task's scope with unknown ownership (parallel-session WIP) → report and leave untouched; never sweep them into this task's commits.
- **A3 artifact mtime**: this task's files written by another session in the recent window → not quiescent.
- **A4 commit completeness**: this task's outputs are committed (path-scoped) before archive.
- **A5 AC matrix**: every PRD acceptance criterion closed, or scope formally reduced / handed off.

Write evidence to the task's `research/archive_precheck_<YYYYMMDD>.md`. Any red = no archive, and do not offer archive as an option; report open items and parallel blockers instead.

## Step 2.6: Target Acceptance gate(装机/双机交付任务,2026-11-11)

Before archiving, if the task's PRD / `implement.md` declares a delivery surface beyond this working tree — installed app (/Applications), the Windows machine, or a remote engine — the acceptance state must be reported explicitly as one of the four states from `.trellis/spec/guides/verification-loop-guide.md`:

- **VERIFIED** — acceptance evidence from the target environment itself (Mac: `verify:installed` two-way asar hash equal; Win: `certutil` hash computed on the installed file, not a status board).
- **FAILED** — target-environment run failed; attach the raw output. Fix first; FAILED blocks archive.
- **NOT PERFORMED** — not yet verified; must state the next permitted step (e.g. 候打包令 / 候 deploy-dual 窗 — whose order, what window). Does not block archive, but only when written down.
- **NOT APPLICABLE** — pure local task with no installed surface.

**Local green is never acceptance.** Append the verdict as a `Target Acceptance` line in the Step 2.5 evidence file; an unreported target state is a red — a reported NOT PERFORMED with its next step is honest bookkeeping.

## Step 2.7: Campaign closeout gate(战役清账门,2026-10-05 用户裁定)

Applies when the task being archived was executed via dynamic-workflow runs(战役型任务). Full rules in `.claude/CLAUDE.md` 铁律 8. Before `task.py archive`:

0. **C1 机检先行**:`python3 apps/build/scripts/campaign_closeout_audit.py --task <task-name>` —— 输出(--json 同步留档)贴进 `research/archive_precheck_<YYYYMMDD>.md` 作 C1 证据;**exit 2(任何红)= no archive**;warn 项=候令/候窗,须在四标清单中写明等谁的令/什么窗。

1. **Run 终态核验**:`ListWorkflowRuns` —— 本战役全部 run 须已终态;被停且仍有在飞步骤的 run ≤24h 须 `ResumeWorkflowRun` 续跑或把剩余步转记进任务档,不许带活归档。
2. **notCovered 接力核对**:最后一条 run 的 notCovered 清单逐项有着落——`done / 候令 / 候窗 / 归档于X` 四类之一;悬空项=欠账,**欠账非零不得归档**。
3. **四标清单落档**:收官四标(done/候令/候窗/欠账)清单写进任务档(implement.md 尾部或 check 记录),不只留在会话报告散文里。
4. **清账四查②③④**:git 账面 M/未 push 归零或写明归属、/tmp 易失证据已回收、自起引擎/App 已 pgrep 验死。

Evidence 并入 Step 2.5 的 `research/archive_precheck_<YYYYMMDD>.md`(A1–A5 之外加「C1 战役清账」一节)。Any red = no archive.

## Step 3: Archive task(s)

```bash
python3 ./.trellis/scripts/task.py archive <task-name> --skip-branch-validation
```

(Flag is mandatory in this repo: 0.6.16 `create` defaults `base_branch=main` + remote present → branch validation refuses archive; tasks here are never PR-backed.)

Archive only the tasks with all applicable gates passed and user approval. Each archive produces a `chore(task): archive ...` commit via the script's auto-commit — **unless `session_auto_commit: false`**(本仓 2026-10-05 实测口径:config 关自动提交时脚本整体跳过 git,归档/日志的落盘仍生效,提交按需手动,pathspec 圈 `.trellis` 之外零波及).

If there is no active task and the user did not confirm any cleanup archives, skip this step.

## Step 4: Record session journal

```bash
python3 ./.trellis/scripts/add_session.py \
  --title "Session Title" \
  --commit "hash1,hash2" \
  --summary "Brief summary"
```

Use the work-commit hashes produced in Phase 3.4 (visible in Step 1's `Recent commits` list, or via `git log --oneline`) for `--commit`. Do not include the archive commit hashes from Step 3. This produces a `chore: record journal` commit.

Final git log order: `<work commits from 3.4>` → `chore(task): archive ...` (one or more) → `chore: record journal`.

<!-- MYSTUDIO-FUSION: superpowers (finishing-a-development-branch), 2026-08-31 -->

## Integration Decision Discipline

- **Verify on the tree you are about to integrate, now.** "Tests passed earlier this session" is not evidence — a green run only proves the tree it ran on. Before archiving a task whose AC include checks, those checks must have been run after the last code change.
- **The integration decision belongs to the user.** Archive / keep-open / extra cleanup are presented as options and waited on — never assumed from enthusiasm, silence, or "they obviously want it done". Discarding work happens only on an explicit request, confirmed in so many words.
- **Known rationalizations — treat each as a stop sign**:

| Rationalization | Reality |
|---|---|
| "Tests passed earlier this session" | Re-run on the final tree; earlier green proves nothing now |
| "They obviously want it archived" | Present the state and wait for the explicit choice |
| "This other dirty area looks stale — I'll clean it too" | Only what Step 2 classified as this task's; everything else gets reported, not touched |
| "Unsure whether a dirty path is mine — commit it to be safe" | Ask once (Step 2), then route by the answer; committing another window's WIP corrupts both |
