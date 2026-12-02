// 按 trellis 方式做完两个新任务(2026-11-29,用户 /workflow「按照trellis的方式做完」):
// 役A bridge 403(根因未定谳→取证→洞定修法→修→独立复核→真机验→归档)
// 役B 第四期 ShotCraft 并入(详设独立评审过门→P1–P5 施工,每阶段独立评审→真机验收→双机装机→归档)
// 两役并发起步(文件面不重叠);真机步骤守「用户在机不抢」;提交恒按路径。

interface Finding {
  /** 相关文件或步骤,带行号时写 path:line。 */
  where: string;
  /** 一句话:发现了什么。 */
  what: string;
  /** 依据:读到的代码/实拍,或命令与输出。 */
  evidence: string;
  /** "verified"=独立复核或命令判定过;"unconfirmed"=没能复核。 */
  status: "verified" | "unconfirmed";
  /** low/medium;high 只留给丢数据、崩溃、错结果。 */
  severity: "low" | "medium" | "high";
}
interface WorkflowReport {
  conclusion: string;
  findings: Finding[];
  verified: string[];
  notCovered: string[];
}
interface AcResult {
  ac: string;
  state: "通过" | "未过" | "未做";
  detail: string;
}
interface Evidence403 {
  /** true=拿到了一条 403 请求的完整头+sidecar 拒绝日志。 */
  captured: boolean;
  /** 请求头原文(Origin/X-Manying-Image-Token 前 8 位/目标 URL 端口/Referer)。 */
  requestHeaders: string;
  /** sidecar 日志里的拒绝原因码与原文(invalid_local_token / CORS 拒绝等)。 */
  sidecarLog: string;
  /** /my_bridge/config 实际返回的 bridgeUrl 与 bridgeToken 前 8 位。 */
  configPayload: string;
  /** 本机 local_token() 真值来源与前 8 位;远端令牌文件真源与前 8 位。 */
  tokenSources: string;
  /** 生效引擎是本机还是远端;冒烟会话(无 403)与此会话的差异点。 */
  engineMode: string;
  /** 一句话:H1 令牌分叉 / H2 Origin 拒绝 / H3 sidebar 裸请求——哪个(些)成立,依据。 */
  verdict: string;
  /** 用户在机/实例在驾导致未取证时的原因。 */
  blockedReason: string;
}
interface FixOut {
  /** 改了什么(file:line)。 */
  done: string[];
  /** 测试命令与末行(含验红)。 */
  testTail: string;
  /** 提交号。 */
  commits: string[];
  /** 偏差。 */
  deviations: string[];
}
interface Review {
  /** true=可放行。 */
  approved: boolean;
  /** 问题清单,逐条带 file:line 或条款证据。 */
  issues: string[];
}
interface DesignReview extends Review {
  /** 修订后的详设摘要(若有修订)。 */
  revisedSummary: string;
}
interface BuildOut {
  /** 本阶段完成项。 */
  done: string[];
  /** 提交号。 */
  commits: string[];
  /** 机器门命令与末行。 */
  testTail: string;
  /** 偏差/需上报事项。 */
  deviations: string[];
}
interface VerifyOut {
  /** true=验收执行完毕。 */
  ok: boolean;
  /** true=用户在机延后。 */
  deferred: boolean;
  reason: string;
  acs: AcResult[];
  notes: string;
}
interface DeployOut {
  /** true=Mac 打包装机+Win 同步全绿。 */
  ok: boolean;
  reason: string;
  /** 三件 md5 双机对照、特征串、smoke 结论。 */
  notes: string;
}
interface ArchiveOut {
  /** 归档命令退出码(0=成功)。 */
  exitCode: number;
  notes: string;
}

const T403 = ".trellis/tasks/11-29-bridge-storyboards-403-remote-token";
const T4 = ".trellis/tasks/11-29-shotcraft-workbench-comfyui-merge";
const ARCH = ".trellis/tasks/archive/2026-11/11-28-stage-canvas-assets-branch-ui";

artifact.board("board", {
  title: "两役验收进度",
  key: "ac",
  status: "state",
  columns: ["通过", "未过", "未做"],
  cardTitle: "ac",
  detail: [{ field: "detail" }],
});

const findings: Finding[] = [];
const verified: string[] = [];
const notCovered: string[] = [
  "ComfyUI guest 缩放性能探针(新任务,不复活旧件);第三、五期各候令",
];

function tail(s: string, n: number): string {
  return s.slice(Math.max(0, s.length - n));
}

const COMMON_RULES =
  "通用纪律:产品代码只改白名单;提交恒 git commit -m 信息 -- 路径(暂存区有他会话暂存件绝不吸走,新文件先 add -f);禁 push、禁 worktree、禁破坏性 git 命令;同一思路失败两次停手上报(escalate);证据对不上、指令冲突如实上报不绕过。";

// ═══════════ 役A:bridge 403 ═══════════════════════════════════════════════
const task403 = future(async () => {
  phase("403 役:带调试口抓一条 403 的一手证据");
  const detective = agent("403 取证员", {
    system:
      "你是只读取证员:不改任何产品代码、不杀任何进程,凭一手证据定谳。" +
      "任务档 " + T403 + "/prd.md 列了现象、已核事实与三个假设(H1 令牌分叉/H2 Origin 拒绝/H3 sidebar 裸请求)——**不要预设哪个成立**,让证据说话。" +
      "动手前查用户是否在机(ioreg HIDIdleTime<120s)或有他会话调试实例在驾(pgrep remote-debugging-port):在机/在驾则等(每 2–3 分钟探一次,最多 60 分钟),仍不满足就 blockedReason 写明返回,绝不硬抢。" +
      "取证配方:按归档档侦探同款起一个指向远端引擎的实例(克隆 userData 可用 /tmp/keep-clone-report.json 的 cloneSeed.userDataDir,调试口 9398,MYSTUDIO_SMOKE_PROJECT_NAME=道劫;参考 apps/build/smoke/measure-workflow-zoom-performance.mjs 的启动段设 env),CDP 连宿主,等分镜画布出来后观察 60 秒:抓**一条** GET /comfy/bridge/storyboards 403 的完整请求头、同时间段本机 sidecar 日志的拒绝记录、引擎同源 /my_bridge/config 的实际返回、本机 local_token 真值来源与远端令牌文件真源(都只记前 8 位,禁整份打印)。" +
      "用完 NSRunningApplication.terminate 优雅退出实例,确认 9398 与 17595 释放。**禁用 JXA/AppleScript 探测法去碰访达等系统进程**(上一轮误发 terminate 重启了访达)。返回 Evidence403。",
  });
  const ev = await detective.ask<Evidence403>(
    "按上述配方取证并返回。verdict 必须是三家(请求头/拒绝日志/令牌来源)对上后的一手结论;对不上就写「未定谳」并说明缺哪一块。"
  );
  if (!ev.captured) {
    findings.push({ where: "403 取证", what: "未取证:" + ev.blockedReason.slice(0, 120), evidence: ev.blockedReason, status: "unconfirmed", severity: "medium" });
    notCovered.push("403 役取证与修复:" + ev.blockedReason.slice(0, 80));
    return "403 役未取证(" + ev.blockedReason.slice(0, 60) + "),修复未做";
  }
  findings.push({ where: "403 取证", what: "定谳:" + ev.verdict.slice(0, 160), evidence: "请求头:" + ev.requestHeaders.slice(0, 300) + " | sidecar:" + ev.sidecarLog.slice(0, 300) + " | config:" + ev.configPayload.slice(0, 200) + " | 令牌源:" + ev.tokenSources.slice(0, 250) + " | 引擎态:" + ev.engineMode.slice(0, 120), status: "verified", severity: "medium" });
  report({ ac: "403 取证", state: "通过", detail: ev.verdict.slice(0, 200) }, "board");
  verified.push("403 一手证据:" + ev.verdict.slice(0, 160));

  // 修法由一手证据决定——形状未知,留洞
  const fixOut = await hole<FixOut>("403 役:按一手证据定修法并施工", `取证结论:${ev.verdict}\n请求头:${ev.requestHeaders}\nsidecar 日志:${ev.sidecarLog}\nconfig 返回:${ev.configPayload}\n令牌源:${ev.tokenSources}\n引擎态:${ev.engineMode}`, async () => {
    // 定谳(主会话独立核实补的一验):真源家两处 remote-image-token.txt 均在且前 8 位 39440165
    // =取证抓到的令牌;1108 远端放行分支读的正是此文件 → 真机不应 403。403 只发生在冒烟克隆:
    // run-visible-workflow-smoke.mjs:506-537 的「引擎机器级事实带进克隆」只拷 remote-engine.json
    // 与 manifest.json,漏拷 remote-image-token.txt。修法落点=冒烟克隆补拷该文件(白名单 apps/build/smoke/**),
    // 产品令牌链零改动;并立契约例钉住「三件齐拷」,防回潮。
    const cloner = agent("冒烟克隆修复工", {
      system:
        "你是严格按证据施工的工人,TDD 先红后绿。" +
        "已定谳:bridge/storyboards 403 根因=冒烟克隆漏拷 remote-image-token.txt(run-visible-workflow-smoke.mjs:506-537 只拷 remote-engine.json+manifest.json),产品令牌链(image_gen/server.py 的 _authorized 远端放行分支、bridge-action.js 令牌链)**零改动**——真源家有该文件,真机不应 403。" +
        "白名单:apps/build/smoke/run-visible-workflow-smoke.mjs、apps/build/smoke/*.test.*、apps/frontend/config/build-scripts.test.ts(仅当其字面串锁测需要随改)。" +
        "修法:在该「引擎机器级事实带进克隆」段同款口径补拷 remote-image-token.txt(源=真源 comfyui 家,与 remote-engine.json 同源解析;目标=克隆 comfyui 家;文件不存在则跳过并打一行警告,不拦冒烟);加契约例钉「三件齐拷」(源码契约式,验红:撤补拷看红)。" +
        "实弹验证:MYSTUDIO_SMOKE_KEEP_CLONE=1 跑一次真项目冒烟(在 apps/ 下;带 MYSTUDIO_BACKGROUND_WORKFLOW_REPORT_PATH;先查用户在机 ioreg HIDIdleTime<120s 或他会话调试实例在驾则等,最多 30 分钟仍不满足就上报),冒烟 ok 后按取证员同款 CDP 法观察克隆实例 60 秒:GET /comfy/bridge/storyboards 零 403(sidecar 日志同窗核对)。禁 JXA/AppleScript 碰系统进程。" +
        "完工按路径提交。禁 push、禁 worktree、禁破坏性 git 命令;暂存区有他会话暂存件绝不吸走。同一思路失败两次停手上报。",
    });
    const fixOut = await cloner.ask<FixOut>(
      "按上述修法施工并实弹验证,返回 done/testTail(含验红与 60 秒零 403 读数)/commits/deviations。"
    );
    report({ ac: "403 修复", state: fixOut.commits.length > 0 ? "通过" : "未过", detail: fixOut.done.join(";").slice(0, 200) }, "board");return fixOut;
  });
  for (const d of fixOut.deviations) findings.push({ where: "403 修复", what: "偏差:" + d, evidence: fixOut.done.join(";"), status: "unconfirmed", severity: "low" });
  if (fixOut.commits.length > 0) verified.push("403 修复提交:" + fixOut.commits.join(",") + ";" + fixOut.testTail.slice(0, 160));

  phase("403 役:独立复核修法与真机验收");
  const checker = agent("403 独立复核员", {
    system: "你是没看过修复过程的独立复核员,只挑毛病不夸:读任务档 " + T403 + "/prd.md 的 AC-403-1/2/3 与「已核事实」,对照修复提交(git show)与源码,回答:修法是否对准取证定谳的根因?有没有叠层(在旧缓解上再加一层)而非除根?fail-closed 语义(无令牌全拒)有没有被破?契约例是否真能验红(撤修复看红不红)?不编辑任何文件。",
  });
  const review = await checker.ask<Review>("复核 403 修复提交 " + fixOut.commits.join(",") + ",返回 approved/issues。");
  if (!review.approved) {
    findings.push({ where: "403 复核", what: "独立复核未过:" + review.issues.join(";").slice(0, 300), evidence: review.issues.join("\n"), status: "verified", severity: "medium" });
  }
  const verifier = agent("403 役真机验收员", {
    system:
      "你负责真机验收:自起带调试口实例、只截目标窗口、量读数、用完优雅退出并确认端口释放;产品代码只读。" +
      "用户在机(空闲<120s)或他会话调试实例在驾→上报问一次「现在让出还是等空闲自动跑」,答等待每 2–3 分钟探一次(最多 60 分钟到点再报),绝不硬抢;禁 JXA/AppleScript 碰系统进程。异常如实上报,绝不编造读数。",
  });
  const v = await verifier.ask<VerifyOut>(
    "读 " + T403 + "/prd.md 验收三条。真机验:AC-403-1=远端引擎态+本机引擎态各开一次分镜画布,CDP 观察 60 秒,GET /comfy/bridge/storyboards 零 403(修复在引擎家 my-nodes 同步后验,同步参考归档档 implement.md 的同步配方);AC-403-2=侧栏镜清单与七类节点状态文字随 5 秒保鲜刷新;AC-403-3=源码契约例在案且验红成立、既有鉴权测试全绿、fail-closed 不变。返回 ok/deferred/reason/acs。"
  );
  for (const a of v.acs) report({ ...a, ac: "403·" + a.ac }, "board");
  verified.push(...v.acs.filter((a) => a.state === "通过").map((a) => a.ac + ":" + a.detail.slice(0, 80)));
  for (const a of v.acs.filter((a) => a.state === "未过")) findings.push({ where: "403 真机验收", what: a.ac + " 未过", evidence: a.detail, status: "verified", severity: "medium" });
  if (v.deferred) notCovered.push("403 真机验收:用户在机延后——" + v.reason.slice(0, 80));

  phase("403 役:归档");
  const allPass = v.acs.length > 0 && v.acs.every((a) => a.state === "通过") && review.approved;
  let archNote = "未归档:验收未全过或复核未过";
  if (allPass) {
    const scribe = agent("403 收尾文书", {
      system: "你负责 trellis 收尾:回写 AC 勾选(逐条对证据)、写 research/archive_precheck_日期.md(并行在途件逐件定性,不裹挟)、补 task.json notes、然后跑官方命令归档。" + COMMON_RULES,
    });
    const arch = await scribe.ask<ArchiveOut>(
      "任务 " + T403 + ":①prd.md 三条 AC 勾选附证据(真机结果:" + v.acs.map((a) => a.ac + "=" + a.state).join(",") + ";修复提交 " + fixOut.commits.join(",") + ";复核 approved=" + review.approved + ");②写 archive_precheck;③跑 python3 .trellis/scripts/task.py validate 与 archive <任务> --skip-branch-validation --no-commit,退出码直取不经管道;返回 exitCode/notes。"
    );
    archNote = arch.exitCode === 0 ? "已归档" : "归档失败:" + arch.notes.slice(0, 120);
    verified.push("403 役归档:" + archNote);
  }
  return "403 役:" + (v.acs.length > 0 ? v.acs.map((a) => a.ac + "=" + a.state).join(",") : "验收未执行") + ";" + archNote;
});

// ═══════════ 役B:第四期 ShotCraft 并入 ═══════════════════════════════════
const task4 = future(async () => {
  phase("第四期:详设独立评审过门");
  const designReviewer = agent("第四期详设评审员", {
    system:
      "你是没看过设计过程的独立评审员,只挑毛病不夸。审的是任务档 " + T4 + "/prd.md(含附的六阶段详设),对照归档档 " + ARCH + "/design.md §8.9、research/c17-report.md、research/post-production-plugins.md §9–§10,以及详设点名的源码(my_nodes/web/bridge-action.js、stage-ui/*、electron/rendering/plugins/remotion/studio/*、WorkbenchTab.tsx)。" +
      "回答:照这个设计做会破什么?哪条 AC 量不出来?白名单闭合吗?P5 退役旧页会不会丢独有逻辑(对照归档档 research/workbench-logic.md §7 去处表逐区块)?与既有裁定(C19 默认走工作台/C21 路线 b/C22 可选通道/打开不重载 ComfyUI/GPL 禁嫁接/存盘只经 App)冲突吗?每阶段可独立回退吗?C17 报告里「导出需正式并入」的接线点在 P4 写实了吗?可修订设计(只改 prd.md 的详设附文,不改裁定),修订后返回 revisedSummary。不碰产品代码。",
  });
  const dr = await designReviewer.ask<DesignReview>("评审并(必要时)修订第四期详设,返回 approved/issues/revisedSummary。");
  if (!dr.approved) {
    findings.push({ where: "第四期详设评审", what: "未过门:" + dr.issues.join(";").slice(0, 400), evidence: dr.issues.join("\n"), status: "verified", severity: "medium" });
    notCovered.push("第四期施工:详设评审未过门(issues 在 findings),候用户裁");
    return "第四期:详设评审未过门,未开工";
  }
  verified.push("第四期详设独立评审过门" + (dr.revisedSummary ? "(修订:" + dr.revisedSummary.slice(0, 160) + ")" : "(一次过)"));
  log("第四期详设过门,开工。");

  // 一个施工员贯穿 P1–P5(各阶段衔接靠同一上下文);每阶段一双新眼睛评审
  const builder = agent("第四期施工员", {
    system:
      "你是严格按详设施工的工程师,贯穿 P1–P5 五阶段(任务档 " + T4 + "/prd.md 附的六阶段施工案)。每阶段:先读该节(白名单/TDD 步骤/AC),TDD 先红后绿,跑该阶段机器门(detail 契约 node --test + typecheck + 涉及工作流时 npm run test:workflow 与布局不动点),按路径提交(一阶段一笔或数笔,信息带阶段号)。" +
      "硬约束:存盘铁律——工作台时间线一律经桥→App 写入,节点包零存盘写;GPL 红线——班长等第三方只参照交互设计代码禁嫁接;Apache-2.0 的 ShotCraft 源码并入时保留许可证与出处;P5 退役旧页前逐区块对账归档档 research/workbench-logic.md §7(独有逻辑漏迁=丢功能);每阶段不破坏在役路径(P5 退役前全是增量)。" +
      COMMON_RULES + " 遇到不可解的冲突 escalate。",
  });
  const stages: string[] = ["P1 源码落位与构建", "P2 画布内打开", "P3 素材喂入与双向翻译", "P4 导出双通道", "P5 Studio 按钮与旧件退役"];
  let stageFail = "";
  phase("第四期施工:五阶段逐段推进并逐阶段独立评审");
  for (const st of stages) {
    const bo = await builder.ask<BuildOut>(
      "施工 " + st + "(任务档 " + T4 + "/prd.md 附详设对应节)。返回 done/commits/testTail/deviations。"
    );
    for (const d of bo.deviations) findings.push({ where: "第四期 " + st, what: "偏差:" + d, evidence: bo.done.join(";"), status: "unconfirmed", severity: "low" });
    if (bo.commits.length > 0) verified.push(st + " 提交:" + bo.commits.join(",") + ";" + bo.testTail.slice(0, 120));
    log(st + " 完工," + bo.commits.length + " 笔提交。");
    // 每阶段一双新眼睛(名字带阶段=各自身份,评审员之间不共享上下文)
    const sr = await agent("阶段评审员·" + st, {
      system: "你是独立评审员,只挑毛病不夸:读任务档 " + T4 + "/prd.md 里「" + st + "」一节与它的 AC,对照提交 " + bo.commits.join(",") + "(git show)与源码,回答:这阶段的 AC 量出来了吗?TDD 真先红后绿?有没有碰白名单外的文件?有没有破坏在役路径(该阶段应为纯增量,除非详设明说)?存盘/GPL 红线有没有破?不编辑任何文件。",
    }).ask<Review>("评审阶段「" + st + "」,返回 approved/issues。");
    if (!sr.approved) {
      // 一轮修订机会
      await builder.ask("阶段评审未过,按 issues 修订并提交(仍只许动本阶段白名单):" + sr.issues.join(";"));
      const sr2 = await agent("阶段评审员·" + st, {
        system: "你是独立评审员,只挑毛病不夸:读任务档 " + T4 + "/prd.md 里「" + st + "」一节与它的 AC,对照最新提交与源码,回答:issues 是否已解决?AC 量出来了吗?不编辑任何文件。",
      }).ask<Review>("复审阶段「" + st + "」修订后,返回 approved/issues。");
      if (!sr2.approved) {
        stageFail = st;
        findings.push({ where: "第四期 " + st, what: "两轮评审未过,按两击律停手", evidence: sr2.issues.join("\n"), status: "verified", severity: "medium" });
        break;
      }
    }
    report({ ac: st, state: "通过", detail: bo.commits.join(",").slice(0, 200) }, "board");
  }
  if (stageFail !== "") {
    notCovered.push("第四期自「" + stageFail + "」起未完成(两轮评审未过,issues 在 findings)");
    return "第四期:施工在「" + stageFail + "」停手,前序阶段已提交";
  }

  phase("第四期:真机验收 AC13–AC15 与阶段 AC");
  const verifier4 = agent("第四期真机验收员", {
    system:
      "你负责真机验收:自起带调试口实例、只截目标窗口、量读数、用完优雅退出并确认端口释放;产品代码只读。" +
      "用户在机(空闲<120s)或他会话调试实例在驾→上报问一次「现在让出还是等空闲自动跑」,答等待每 2–3 分钟探一次(最多 60 分钟到点再报),绝不硬抢;禁 JXA/AppleScript 碰系统进程。异常如实上报,绝不编造读数;读数落任务档 research/。",
  });
  const v4 = await verifier4.ask<VerifyOut>(
    "读 " + T4 + "/prd.md 的 AC13/AC14/AC15 与各阶段 AC。真机验:AC13=打开/关闭工作台前后 ComfyUI 页面 timeOrigin 不变、工作流节点 id/pos 一致、视口不变、打开零文件写;AC14=默认路线从点「后期制作」到成片导出全程不进 Remotion Studio、成片入账可查;AC15=节点「更多」里有「Remotion Studio」按钮、点击可进可编辑、不点不自动进;阶段 AC 按各节(P1 构建可重复/产物可达、P3 往返翻译零差异、P5 退役清单逐件核对含 Mac 装机面)。返回 ok/deferred/reason/acs。"
  );
  for (const a of v4.acs) report({ ...a, ac: "4期·" + a.ac }, "board");
  verified.push(...v4.acs.filter((a) => a.state === "通过").map((a) => a.ac + ":" + a.detail.slice(0, 80)));
  for (const a of v4.acs.filter((a) => a.state === "未过")) findings.push({ where: "第四期真机验收", what: a.ac + " 未过", evidence: a.detail, status: "verified", severity: "medium" });
  if (v4.deferred) notCovered.push("第四期真机验收:用户在机延后——" + v4.reason.slice(0, 80));
  const acCore = v4.acs.filter((a) => ["AC13", "AC14", "AC15"].includes(a.ac));
  if (!(acCore.length === 3 && acCore.every((a) => a.state === "通过"))) {
    notCovered.push("第四期打包与双机装机:AC13–15 未全过,未执行");
    return "第四期:真机验收未全过(" + v4.acs.map((a) => a.ac + "=" + a.state).join(",") + "),未装机";
  }

  phase("第四期:打包覆盖安装并同步 Windows");
  const deployer = agent("打包部署员", {
    system:
      "你负责双机装机:Mac 唯一入口 sh apps/build/packaging/build-mac.sh(带 ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ 与 ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/ 绕 GitHub,守卫变量 MANYYING_ALLOW_APP_LAUNCH=1 MYSTUDIO_SMOKE_PREKILL_FORCE=1);Win 用 DEPLOY_SCP_MAX_FILES=400 bash apps/build/packaging/deploy-dual.sh --skip-mac --skip-push(先 unset 六个代理变量)。" +
      "前置:用户在机且 App 在驾→上报征询一次;查他会话无并发打包链。装完核:Mac 与 Win 装机 Resources 下 stage-node.js/detail.js/theme.js md5==仓库,工作台产物特征串在包内;Win 用 PowerShell EncodedCommand 码点法(参考归档档 implement.md「AC10 收口记录」)。任一校验失败即停并原文留证,绝不谎报装好。" + COMMON_RULES,
  });
  const dep = await deployer.ask<DeployOut>("执行双机装机并返回 ok/reason/notes。");
  report({ ac: "第四期装机", state: dep.ok ? "通过" : "未过", detail: dep.notes.slice(0, 200) }, "board");
  if (dep.ok) verified.push("第四期双机装机:" + dep.notes.slice(0, 200));
  else findings.push({ where: "第四期装机", what: "装机未成:" + dep.reason.slice(0, 160), evidence: dep.reason, status: "verified", severity: "medium" });

  phase("第四期:归档");
  let archNote4 = "未归档:装机未成";
  if (dep.ok) {
    const scribe4 = agent("第四期收尾文书", {
      system: "你负责 trellis 收尾:回写 AC 勾选(逐条对证据)、写 research/archive_precheck_日期.md(并行在途件逐件定性,不裹挟)、补 task.json notes(含退役件清单与备份位置)、然后跑官方命令归档。" + COMMON_RULES,
    });
    const arch4 = await scribe4.ask<ArchiveOut>(
      "任务 " + T4 + ":①prd.md 全部 AC 勾选附证据(真机:" + v4.acs.map((a) => a.ac + "=" + a.state).join(",") + ";装机:" + dep.notes.slice(0, 200) + ");②写 archive_precheck;③validate 与 archive <任务> --skip-branch-validation --no-commit,退出码直取;返回 exitCode/notes。"
    );
    archNote4 = arch4.exitCode === 0 ? "已归档" : "归档失败:" + arch4.notes.slice(0, 120);
    verified.push("第四期归档:" + archNote4);
  }
  return "第四期:AC13–15 全过,装机" + (dep.ok ? "全绿" : "未成") + "," + archNote4;
});

// 两役并发;在此 join(两役都要完成后才出终报)
const [r403, r4] = await Promise.all([task403, task4]);

await artifact.markdown(
  "report",
  [
    "# 两役执行报告",
    "",
    "- **bridge 403 役**:" + r403,
    "- **第四期 ShotCraft 并入役**:" + r4,
    "",
    "## 验证过的",
    ...verified.map((s) => "- " + s),
    "",
    "## 发现",
    ...findings.map((f) => "- [" + f.status + "/" + f.severity + "] " + f.where + ":" + f.what),
    "",
    "## 未覆盖",
    ...notCovered.map((s) => "- " + s),
  ].join("\n"),
  { title: "两役执行报告", description: "bridge 403 役与第四期 ShotCraft 并入役的执行、验收与归档结果。", primary: true }
);

return {
  conclusion: r403 + "。" + r4 + "。",
  findings: findings,
  verified: verified,
  notCovered: notCovered,
};
