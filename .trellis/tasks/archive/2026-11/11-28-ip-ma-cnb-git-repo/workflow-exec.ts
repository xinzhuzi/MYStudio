// 执行任务 11-28-ip-ma-cnb-git-repo:IP/MA 数据家纳入 git 并推送 cnb 私有仓库
// 规划真源:.trellis/tasks/11-28-ip-ma-cnb-git-repo/{prd,design,implement}.md
// 2026-11-28 用户裁定:视频不上传、缓存备份不上传(删除另行下令,不在本任务内)。

interface Finding {
  /** 位置:file:line,或段名/路径。 */
  where: string;
  /** 一句话:发现了什么。 */
  what: string;
  /** 证据:命令与输出摘要。 */
  evidence: string;
  /** 独立复核或命令已证实的为 verified;否则 unconfirmed。 */
  status: "verified" | "unconfirmed";
  /** 严重度:数据丢失/崩溃/错结果才用 high。 */
  severity: "low" | "medium" | "high";
}

interface WorkflowReport {
  /** 两三句话回答用户要什么。 */
  conclusion: string;
  findings: Finding[];
  /** 本次跑了哪些检查、怎么跑的。 */
  verified: string[];
  /** 没查什么、为什么。 */
  notCovered: string[];
}

interface SegmentOutcome {
  /** 段标签,如 store/assets;收尾段为 (收尾)。 */
  segment: string;
  /** 工具退出码,0 = 该段已核验。 */
  exitCode: number;
  /** 失败时日志末尾。 */
  tail: string;
}

interface ReviewFinding {
  /** ma_git_sync.py 里的 file:line。 */
  where: string;
  /** 一句话:哪里不符合 PRD/design。 */
  what: string;
  severity: "low" | "medium" | "high";
}

interface RehearsalResult {
  /** 演练副本的文件数。 */
  files: number;
  /** 对照退出码,0 = 数据文件零变化。 */
  compareExit: number;
  /** 对照输出摘要。 */
  summary: string;
}

interface DrillResult {
  /** 克隆是否成功。 */
  cloned: boolean;
  /** 抽样比对的 LFS 文件数。 */
  sampledLfs: number;
  /** 抽样比对的文本文件数。 */
  sampledText: number;
  /** 哈希不一致的文件路径。 */
  mismatches: string[];
}

const TOOL = "apps/build/scripts/ma_git_sync.py";
const MA = "/Users/zhengbingjin/Project/IP/MA";
const MYSSIA = "/Users/zhengbingjin/Project/Github/MYSSIA";
const TASK = ".trellis/tasks/11-28-ip-ma-cnb-git-repo";
const REH = "/Users/zhengbingjin/Library/Caches/mystudio/ma-sync-rehearsal";
const SEGMENTS: string[][] = [
  ["store/studio-workflow", "store/*.json", "store/_store-layout-v1.json", "store/extraction", "store/image-studio", "README.md", "image-studio.json", "数据来源记录.md", "孤儿分片清单与说明-1127.md", "continuity-bibles"],
  ["novel", ":(exclude)novel/source-memory/generations"],
  ["three-artifacts", "scripts", "skills", "TTS", "exports", "hyperframes", "music", "novel/source-memory/generations"],
  ["store/assets"],
  ["workflow-images", "store/media"],
  ["remotion", "video-use"],
];
const SEGMENT_LABELS = SEGMENTS.map((s) => s[0]).concat(["(收尾)"]);

artifact.board("segments", {
  title: "分段推送进度",
  key: "segment",
  status: "state",
  columns: ["待推", "已核验", "失败"],
  cardTitle: "segment",
  detail: [{ field: "exitCode", label: "退出码" }],
});

function reportFrom(conclusion: string, findings: Finding[], verified: string[], notCovered: string[]): WorkflowReport {
  return { conclusion, findings, verified, notCovered };
}

function tailOf(res: { stdout: string; stderr: string }): string {
  return (res.stdout + "\n" + res.stderr).slice(-2000);
}

async function pushSegment(paths: string[] | null, label: string): Promise<SegmentOutcome> {
  const argv = ["-I", "-B", TOOL, "push", "--root", MA];
  if (paths) argv.push("--paths", ...paths);
  const res = await world.run("python3", argv, { timeoutMs: 7_200_000, output: { tail: 16384 } });
  const state = res.exitCode === 0 ? "已核验" : "失败";
  report({ segment: label, state, exitCode: res.exitCode }, "segments");
  return { segment: label, exitCode: res.exitCode, tail: tailOf(res) };
}

phase("写同步工具与单测");
const dev = agent("实现工程师", {
  system:
    "你是本仓的 Python 工程师,按任务档实现工具与测试,最小改动、复用既有件。" +
    "只许编辑 apps/build/scripts/ 下的 ma_git_sync.py、test_ma_git_sync.py 与 run-python-tests.mjs 三件;" +
    "绝不碰真实数据家 /Users/zhengbingjin/Project/IP/MA,不改任何全局配置,禁 rm -rf、git add -A、amend、push。" +
    "某步不可能完成或指令自相矛盾时,停下来如实上报,不要绕过或伪造结果。",
});
let lastFail = "";
for (let round = 1; round <= 3; round++) {
  await dev.ask<{ testsPassed: boolean; note: string }>(
    `按 ${TASK}/implement.md 1.1–1.3.5 执行:先建测试文件看它失败,再实现 ma_git_sync.py 到单文件 pytest 全绿,并把测试登记进 run-python-tests.mjs(改清单与基线两处)。` +
      (round === 1 ? "" : `上一轮失败输出:${lastFail}`),
  );
  const gate = await world.run("python3", ["-m", "pytest", "apps/build/scripts/test_ma_git_sync.py", "-q"], { timeoutMs: 600_000, output: { tail: 16384 } });
  if (gate.exitCode === 0) break;
  lastFail = tailOf(gate);
  if (round === 3) {
    return reportFrom(
      "单测三轮未绿,运行终止;真实数据家未被动过。",
      [{ where: "apps/build/scripts/test_ma_git_sync.py", what: "测试未通过", evidence: lastFail, status: "verified", severity: "high" }],
      [],
      ["后续全部阶段(均未执行)"],
    );
  }
}

phase("独立评审工具与门禁");
const reviewer = agent("独立评审员", {
  system: "只读评审,不改任何文件。对照任务档逐条检查,结论给 file:line 与一句话说明;核实不了的明说,不要猜。",
});
const review = await reviewer.ask<ReviewFinding[]>(
  `通读 apps/build/scripts/ma_git_sync.py 与 test_ma_git_sync.py,对照 ${TASK}/prd.md 的 R5–R21 与 ${TASK}/design.md 的 D3–D11 找不符合处。重点:四道闸门与提交自洽门、git 子命令白名单(源码里绝无 checkout/reset/clean/stash/rebase/--force 的调用)、数据库一致副本与 skip-worktree、视频与备份被 .gitignore 完全挡住、首行 * -text 逐字节入库、路径不写死、init 幂等、失败标记行(MA-SYNC: 前缀)。`,
);
const serious = review.filter((f) => f.severity !== "low");
if (serious.length > 0) {
  await dev.ask(`评审发现以下问题,逐条修复,改完重跑单文件 pytest 到绿:${JSON.stringify(serious)}`);
  const recheck = await world.run("python3", ["-m", "pytest", "apps/build/scripts/test_ma_git_sync.py", "-q"], { timeoutMs: 600_000, output: { tail: 16384 } });
  if (recheck.exitCode !== 0) {
    const failedFindings: Finding[] = serious.map((f) => ({ where: f.where, what: f.what, evidence: "修复后 pytest 未绿", status: "unconfirmed", severity: f.severity }));
    return reportFrom("评审问题修复后测试仍未绿,运行终止;真实数据家未被动过。", failedFindings, ["单文件 pytest 曾绿"], ["后续全部阶段(均未执行)"]);
  }
}
const domainGate = await world.run("node", ["apps/build/scripts/run-python-tests.mjs", "--domain", "build_scripts"], { timeoutMs: 900_000, output: { tail: 16384 } });
if (domainGate.exitCode !== 0) {
  return reportFrom(
    "build_scripts 域测试未过,运行终止;真实数据家未被动过。",
    [{ where: "apps/build/scripts/run-python-tests.mjs", what: "域测试失败", evidence: tailOf(domainGate), status: "verified", severity: "high" }],
    ["单文件 pytest 已绿"],
    ["后续全部阶段(均未执行)"],
  );
}

phase("副本演练:验证数据零改动");
const rehearser = agent("演练执行员", {
  system:
    "严格按 implement.md 的命令执行;拷贝、哈希、推送这类长命令一律后台+exit 文件,读 exit 文件判结果,不 sleep 轮询。" +
    "对真实数据家只读,写入只落在演练目录与本地替身裸仓。任何不合预期立即停下如实报告。",
});
const rehearsal = await rehearser.ask<RehearsalResult>(
  `执行 ${TASK}/implement.md Phase 2 的 2.1–2.8:写时复制副本 → manifest_tool.py 记清单 → init(远端=本地替身裸仓 file://) → plan(密钥命中应为 0) → 按 design.md §4 的段推送到替身裸仓 → manifest_tool.py 再记清单并 compare。做完 2.8 即停,不要清理目录。`,
);
const compareGate = await world.run("python3", ["-I", `${TASK}/research/manifest_tool.py`, "compare", `${REH}/before.tsv`, `${REH}/after.tsv`], { timeoutMs: 300_000 });
if (rehearsal.compareExit !== 0 || compareGate.exitCode !== 0) {
  return reportFrom(
    "副本演练对照未通过:演练副本里数据文件出现变化,已停止,绝不进入真库。演练目录保留待查,未清理。",
    [{ where: REH, what: "清单对照非 0", evidence: `${rehearsal.summary} | 主会话复跑 compare 退出码 ${compareGate.exitCode}`, status: "verified", severity: "high" }],
    ["工具单测与域测试已绿"],
    ["真库全部阶段(未执行)"],
  );
}
await rehearser.ask(`对照已通过,现执行 ${TASK}/implement.md 2.9 清理演练目录(带路径断言的 Python 清理,不用 rm -rf)。`);

phase("建 cnb 私有仓库并推送第 1 段");
for (const label of SEGMENT_LABELS) report({ segment: label, state: "待推", exitCode: null }, "segments");
const initRes = await world.run("python3", ["-I", "-B", TOOL, "init", "--root", MA, "--repo", "MA", "--create-remote", "--credential-from", MYSSIA], { timeoutMs: 300_000, output: { tail: 16384 } });
if (initRes.exitCode !== 0) {
  const initTail = tailOf(initRes);
  const needUser = initTail.includes("remote-permission-missing");
  return reportFrom(
    needUser
      ? "令牌没有建仓权限:请你在 cnb.cool 网页手动建私有仓库 zhuhaichenjin/MA(不勾任何初始化项),回复一声后重跑本工作流——前面的阶段全部走缓存,会从这一步继续。"
      : "初始化失败,未推送任何数据;失败段可重跑本工作流续做。",
    [{ where: "ma_git_sync.py init", what: "init 退出码 " + initRes.exitCode, evidence: initTail, status: "verified", severity: "high" }],
    ["工具单测、域测试、副本演练对照均已绿"],
    ["真库推送全部阶段(未执行)"],
  );
}
report({ segment: "初始化", state: "已核验", exitCode: 0 }, "segments");
const seg1 = await pushSegment(SEGMENTS[0], SEGMENT_LABELS[0]);
if (seg1.exitCode !== 0) {
  return reportFrom(
    "第 1 段(存盘与文字,兼 LFS 探针)推送失败,后续段未推;重跑本工作流会从失败段续推。",
    [{ where: seg1.segment, what: "推送退出码 " + seg1.exitCode, evidence: seg1.tail, status: "verified", severity: "medium" }],
    ["init 已成,远端已核为私有"],
    ["第 2 段及以后"],
  );
}

phase("推送其余各段并收尾");
const failedSegments: SegmentOutcome[] = [];
for (let i = 1; i < SEGMENTS.length; i++) {
  let outcome = await pushSegment(SEGMENTS[i], SEGMENT_LABELS[i]);
  if (outcome.exitCode !== 0) outcome = await pushSegment(SEGMENTS[i], SEGMENT_LABELS[i]); // 网络类失败原地重试一次
  if (outcome.exitCode !== 0) failedSegments.push(outcome);
}
const finalPush = await pushSegment(null, "(收尾)");
if (finalPush.exitCode !== 0) failedSegments.push(finalPush);

phase("全量核验");
const verifyRes = await world.run("python3", ["-I", "-B", TOOL, "verify", "--root", MA, "--full"], { timeoutMs: 3_600_000, output: { tail: 16384 } });
const guardRes = await world.run("python3", ["-I", "-B", "apps/build/scripts/store_snapshot_guard.py", "audit"], { timeoutMs: 300_000, output: { tail: 4096 } });

phase("恢复演练与文档收尾");
// 两件事互不依赖(一个只读远端+临时目录,一个只写文档),并行做;收尾报告需要两者结果,故在此 join 一次。
const [drill, docs] = await Promise.all([
  agent("恢复演练员", {
    system: "只在临时目录克隆与抽样,绝不写数据家;凭据从 MYSSIA 本地配置只读取,不外传;结果如实,不对就说不对;完成后带路径断言清理临时目录。",
  }).ask<DrillResult>(
    `按 ${TASK}/implement.md 3.8 做恢复演练:在 ~/Library/Caches/mystudio/ma-restore-drill/ 克隆 https://cnb.cool/zhuhaichenjin/MA(用户名 cnb,令牌只读自 ${MYSSIA}/.git/config),git lfs fetch 抽 30 个 LFS 文件(必含 novel/source-memory 下最大的 index.sqlite)与 30 个文本文件,逐个与数据家原文件比 SHA-256,报告抽样数与不一致清单。`,
  ),
  agent("文档收尾员", {
    system: "只编辑任务档、.trellis/spec/guides/live-store-no-direct-write-guide.md 与 /Users/zhengbingjin/Project/IP/MA/数据来源记录.md;不改代码;不做 git 提交(留给主会话);如实勾选,证据贴命令输出摘要。",
  }).ask<{ done: boolean; note: string }>(
    `按 ${TASK}/implement.md Phase 4 的 4.1–4.3 执行;另把 MYSSIA 前后状态(implement.md 执行记录 0.4 基线 vs 现在 git status -sb / remote -v)对比写进执行记录,并勾选 3.13。`,
  ),
]);

const verified: string[] = [
  "单文件 pytest 与 build_scripts 域测试均绿(命令由工作流执行,读退出码)",
  `副本演练对照退出码 0(数据文件零差异;主会话复跑 compare 亦为 0)`,
  `真库 ${SEGMENTS.length + 1} 段推送(含收尾)逐段以工具退出码核验`,
  `verify --full 退出码 ${verifyRes.exitCode}`,
  `存盘守卫 audit 退出码 ${guardRes.exitCode}`,
  `恢复演练:抽样 LFS ${drill.sampledLfs} 件、文本 ${drill.sampledText} 件,克隆 ${drill.cloned ? "成功" : "失败"}`,
];
const findings: Finding[] = [];
for (const f of failedSegments) findings.push({ where: f.segment, what: "该段推送未成", evidence: f.tail, status: "verified", severity: "medium" });
if (verifyRes.exitCode !== 0) findings.push({ where: "ma_git_sync.py verify", what: "全量核验未过", evidence: tailOf(verifyRes), status: "verified", severity: "high" });
if (guardRes.exitCode !== 0) findings.push({ where: "store_snapshot_guard audit", what: "存盘守卫报警", evidence: tailOf(guardRes), status: "verified", severity: "high" });
for (const mism of drill.mismatches) findings.push({ where: mism, what: "恢复抽样哈希不一致", evidence: "恢复演练员比对", status: "verified", severity: "high" });
if (!docs.done) findings.push({ where: TASK, what: "文档收尾未完成", evidence: docs.note, status: "unconfirmed", severity: "low" });

await artifact.markdown(
  "report",
  [
    "# IP/MA → cnb 备份收尾报告",
    "",
    "- 远端:https://cnb.cool/zhuhaichenjin/MA(私有)",
    `- 分段:${SEGMENT_LABELS.join("、")} 共 ${SEGMENTS.length + 1} 段;失败 ${failedSegments.length} 段`,
    `- 核验:verify --full 退出码 ${verifyRes.exitCode};存盘守卫 audit 退出码 ${guardRes.exitCode}`,
    `- 恢复演练:LFS ${drill.sampledLfs} 件、文本 ${drill.sampledText} 件抽样,不一致 ${drill.mismatches.length} 件`,
    "- 未上传:视频(633 件 / 3.38 GB)与 backups/、散落备份;均未删除,候用户单独下令",
    "",
    "详情与证据见 .trellis/tasks/11-28-ip-ma-cnb-git-repo/implement.md 的执行记录。",
  ].join("\n"),
  { title: "IP/MA → cnb 备份收尾报告", description: "分段推送、全量核验与恢复演练的结果", primary: true },
);

return reportFrom(
  failedSegments.length === 0 && verifyRes.exitCode === 0 && guardRes.exitCode === 0 && drill.mismatches.length === 0 && drill.cloned
    ? `完成:MA 已作为独立私有仓库推上 cnb(${SEGMENTS.length + 1} 段全部核验),数据零改动,恢复抽样全一致。视频与缓存备份按裁定未上传、也未删除。`
    : `部分完成:推送失败 ${failedSegments.length} 段、verify=${verifyRes.exitCode}、audit=${guardRes.exitCode}、恢复不一致 ${drill.mismatches.length} 件;失败段重跑本工作流即可续推。`,
  findings,
  verified,
  [
    "视频与缓存备份只排除、未删除(候用户单独下令,删前将呈逐件清单)",
    "两个 >40MB JSON 的密钥扫描由工具推送闸门覆盖,未单独出报告",
    "上行带宽与 758 MB 单文件上限以第 1 段实测为准,未单独测量",
  ],
);
