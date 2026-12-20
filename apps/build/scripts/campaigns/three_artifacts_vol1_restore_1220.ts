#!/usr/bin/env ts
/**
 * 卷一 8 章缺件恢复工具(1220)——命令行入口。
 *
 * 做什么:Mac 主库卷一有 8 章缺件,按用户 1220 裁定的两种做法补齐(做法、数据模型、各道保险写在库里:
 * three_artifacts_vol1_restore_1220.lib.ts 文件头;测试在同目录 .test.ts):
 *   方案 A·六章(chapter-006/009/011/024/026/045):有剧本条目(含在役分镜表文本)却没有分镜行。以在役分镜表文本为准,
 *     经应用自己的解析函数 parseStoryboardTable + toStoryboardItems 生成行(入参照应用生成分镜表的那一段:
 *     components/panels/studio/useProductionPlanningActions.ts:540–567),每章应得 1 片 storyboards-001-<戳>.json,
 *     行数依次 23、20、22、24、24、22(1220 对真库在役文本试算;工具拿这份取证当交叉核对,对不上即拒)。
 *   方案 C·两章(chapter-094/095):连剧本条目都没有。源件取备份夹 mac-registered-win-orphans-backup-1127/chapters/<章>/
 *     下的三条剧本条目(18 行、23 行分镜):条目 id、updatedAt、data 保持备份原值,补上 episodeId、sourceId、revision=1、
 *     createdAt;分镜行除 sourceScript 外逐字段保持备份原值,sourceScript 统一改指真正入库的 gap 草稿条目。
 *   两类都交应用规划器 planStudioWorkflowShards 切分命名(不用 writeStudioWorkflowStore:那会把一万多片全部重写换名),
 *   清单按名只增并入:原有条目逐条不动;chapterIndex/activeChapterId/version 不变;新片只写新名。
 *
 * 章目录名与 episodeId 以清单里该章现有分片的目录名为准(卷一是三位:chapter-006),不补零。
 *
 * 写入路径的保险与主导入器 three_artifacts_ingest_1129 同款(库与函数都是同一批):
 *   1.  真项目下应用在驾即拒写(演练目录只记录不拦)。实写时写第一片之前、换清单之前各再查一次;
 *       在驾即中止,并把本次已写的分片撤掉,存盘回到写前。
 *   2.  按应用同一套路径解析算出的存盘目录,真实路径(realpath)必须等于 <项目目录>/store/studio-workflow 的真实路径,
 *       否则中止(应用只认已登记的项目 ID:演练必须用未登记的假 ID)。「真项目」也按存盘的真实路径判定。
 *   3.  规划器产物必须全部落在本批章的 chapters/<章目录名>/(agent-work-data|storyboards)- 之内,不撞现有分片名;
 *       每章的分镜片读回来与喂进去的行逐字相同(同一章只登记一套行)。
 *   4.  已在位的章跳过(六章:已有分镜片;两章:已有剧本条目片);两章若已有分镜片却没有条目片,拒绝(否则成了两套行)。
 *   5.  清单逐字节比对两次:读完到写之前一次;写完分片、换清单之前再一次。变了就中止,不覆盖。
 *       换清单之前再把读过的源件(本章已登记的分片、备份件)重算一遍哈希,变了就中止。
 *   6.  缺省只出计划;VOL1_APPLY=1 才写。计划模式零写盘:项目目录里一个字节不动,不建锁。
 *   7.  实写期间持排它锁:与主导入器同一个锁目录 <项目目录>/backups/store/three-artifacts-ingest.lock,两边互斥。
 *   8.  真项目实写前,写前快照必须在位(/Volumes/郑冰津/MA/快照/ 下现有那一份:verified 为真、清单哈希等于现行清单、
 *       快照里的清单确在)。换清单之前再核一次。演练目录不做这项。
 *   9.  只写新名,不覆盖任何已有文件:盘上已有同名未登记分片时,逐字节相同才复用(不重写),不同就中止。
 *   10. 换清单之前把写前清单的原始字节原子落到 <项目目录>/backups/store/manifest-before-<批次标签>-<时间>-<哈希>.json。
 *   11. 写后复核:登记的分片都在盘上;清单除新增外逐条相同;chapterIndex/activeChapterId/version 不变;每章读回与喂进去的
 *       逐字相同。各条件都算到底,任一不过即报错(清单换上之后出错不撤分片、不再动存盘,报告 recovery 字段写清回退办法)。
 *   12. VOL1_FULL_READ_CHECK=1:再用应用整库读取接口把存盘整份读一遍,确认应用读得回去、读到的就是这些行与条目。
 *
 * 出错留痕与撤回、被信号打断/被强杀的现场与清理办法:与主导入器文件头「被信号打断 / 被强杀」一节相同
 * (临时件后缀同为 .tmp-ingest-<进程号>;锁目录同名;本工具的持有人文件批次标签缺省为 vol1-restore)。
 *
 * 报告(JSON;字段只增不改;详见库里 RestoreReport 的注释):mode、isRealProject、writePhase(planned / verified / aborted /
 * failed)、requested(请求的章数)、skippedAlreadyInStore(已在位的章)、chapters(每章 id、kind、rows、shards)、
 * plan、store、applied(written、verified、fullReadOk)、guards(lock、appRunningRechecks、manifestRecheck、snapshot)、failure。
 * 全部跳过时 chapters 为空数组。
 *
 * 环境变量:
 *   MYSTUDIO_PROJECT_DIR    项目目录(真项目 = /Users/zhengbingjin/Project/IP/MA;演练 = 克隆夹下的 projects/_p/<假 ID>)
 *   MYSTUDIO_PROJECT_ID     项目 ID(演练用未登记的假 ID)
 *   VOL1_APPLY=1            实写(缺省只出计划)
 *   VOL1_REPORT_JSON        报告落盘路径。计划模式可选;实写必须有(开写之前先落盘)。不得落在存盘目录内。
 *   VOL1_FULL_READ_CHECK=1  写后用应用整库读取接口复核
 *   VOL1_BATCH_LABEL        批标签(写进报告、锁的持有人文件名、写前清单留底的文件名;缺省 vol1-restore)
 *   VOL1_BACKUP_CHAPTERS    备份夹 chapters 目录(缺省 = 真项目 backups/store/mac-registered-win-orphans-backup-1127/chapters)
 * 运行(在 apps/ 下):
 *   npx vite-node --config build/timeline/vite-node.config.ts build/scripts/campaigns/three_artifacts_vol1_restore_1220.ts
 *   开着 VOL1_FULL_READ_CHECK 时整库读回吃内存,与主导入器一样可加 NODE_OPTIONS=--max-old-space-size=12288。
 *
 * 只读对账(W8;用法与主导入器的 three_artifacts_ingest_reconcile_1129.ts 相同):带着报告路径参数进来就是对账——
 *   npx vite-node --config build/timeline/vite-node.config.ts build/scripts/campaigns/three_artifacts_vol1_restore_1220.ts \
 *     <报告.json> [<报告.json> ...]
 * 逐章重算源件哈希、读回本章现在登记的行(两章还有条目)与由源件现在算出来的逐字比,并核对报告点名的分片仍在清单里、在盘上。
 * 它绝不写任何东西:只读盘、只往标准输出打印;不建锁、不落报告、不查在驾。入库收尾时跑一次,挂在 audit 后面;
 * 要在下次启动应用之前跑(应用存盘会给分片换名,详见库里 reconcileRestoreReports 的说明)。
 * 退出码:0 = 全部一致;1 = 有不一致;2 = 参数或读盘错误。恢复模式的退出码不变:0 = 成功,1 = 失败。
 */
import { execFileSync } from "node:child_process";
import path from "node:path";

import { deriveStorageRoots, readStudioWorkflowStoreState } from "../../timeline/storage-paths";
import { resolveProjectRootPath } from "@/electron/storage/storage-paths";
import { storeLayoutBase } from "@/electron/storage/project-store-layout";
import { isSafeShardFileName, planStudioWorkflowShards, STUDIO_WORKFLOW_SHARD_DIR } from "@/lib/storage/studio-workflow-shards";
import { parseStoryboardTable, toStoryboardItems, type StoryboardTableRow } from "@/lib/studio/storyboard-table";
import type { VoiceoverCharacterIdentity } from "@/lib/studio/chapter-voiceover";

import {
  DEFAULT_BACKUP_CHAPTERS_DIR,
  DEFAULT_SNAPSHOT_ROOT,
  REAL_PROJECT_DIR,
  STORE_DIR_NAME,
  checkStoreDir,
  makeAppRunningChecker,
  plannerInput,
  reconcileRestoreReports,
  resolveIsRealProject,
  runRestore,
  type AppParseStoryboardTable,
  type AppToStoryboardItems,
  type RestoreReconcileResult,
  type Row,
} from "./three_artifacts_vol1_restore_1220.lib";

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`缺少环境变量 ${name}`);
  return value;
}

/** 应用自己的解析函数与行生成函数(与 useProductionPlanningActions.ts:501–567 同一对);恢复与对账共用。 */
const appParse: AppParseStoryboardTable = (output, episodeId, options) => parseStoryboardTable(output, episodeId, options);
const appToItems: AppToStoryboardItems = (rows, episodeId, characters, identity, options) =>
  toStoryboardItems(rows as StoryboardTableRow[], episodeId, characters as VoiceoverCharacterIdentity[], identity, options) as unknown as Row[];

/** 对账进没进对账模式:只决定读盘出错时的退出码(对账 2 = 参数或读盘错误,与主导入器的对账脚本相同)。 */
let reconcileMode = false;

/** VOL1_FULL_READ_CHECK 用:应用自己的整库读取接口(CLI 侧统一入口)。 */
function readWholeStoreViaApp(projectDir: string): () => { agentWorkData: unknown[]; storyboards: unknown[] } | null {
  return () => {
    const whole = readStudioWorkflowStoreState(projectDir);
    const state = (whole?.state ?? {}) as Record<string, unknown>;
    return {
      agentWorkData: Array.isArray(state.agentWorkData) ? state.agentWorkData : [],
      storyboards: Array.isArray(state.storyboards) ? state.storyboards : [],
    };
  };
}

function main(): void {
  const backupChaptersDir = path.resolve(process.env.VOL1_BACKUP_CHAPTERS?.trim() || DEFAULT_BACKUP_CHAPTERS_DIR);

  // 只读对账(W8):带着报告路径参数进来就是对账。只读盘、只打印,不建锁、不落报告、不查在驾。
  const reportPaths = process.argv.slice(2).map((arg) => arg.trim()).filter(Boolean);
  if (reportPaths.length > 0) {
    reconcileMode = true;
    const projectDir = path.resolve(requiredEnv("MYSTUDIO_PROJECT_DIR"));
    const result = reconcileRestoreReports({
      reportPaths,
      deps: {
        targetDir: path.join(projectDir, "store", STORE_DIR_NAME),
        backupChaptersDir,
        parseStoryboardTable: appParse,
        toStoryboardItems: appToItems,
      },
    });
    printReconcile(result);
    if (!result.ok) process.exit(1);
    return;
  }

  const projectDir = path.resolve(requiredEnv("MYSTUDIO_PROJECT_DIR"));
  const projectId = requiredEnv("MYSTUDIO_PROJECT_ID");
  const batchLabel = process.env.VOL1_BATCH_LABEL?.trim() || "vol1-restore";
  const apply = process.env.VOL1_APPLY?.trim() === "1";
  const fullReadCheck = process.env.VOL1_FULL_READ_CHECK?.trim() === "1";
  const reportPath = process.env.VOL1_REPORT_JSON?.trim() || "";

  // 保险 2:按应用同一套路径解析算出存盘目录,真实路径必须是 <项目目录>/store/studio-workflow。
  const dataRoot = deriveStorageRoots(projectDir).dataRoot;
  const targetDir = path.join(storeLayoutBase(resolveProjectRootPath(dataRoot, projectId)), STUDIO_WORKFLOW_SHARD_DIR);
  const dirCheck = checkStoreDir({ targetDir, expectedDir: path.join(projectDir, "store", STORE_DIR_NAME) });
  if (!dirCheck.ok) throw new Error(`中止:${dirCheck.reason}`);
  // 真项目判定:看要写的存盘的真实路径是不是真库那一个。
  const isRealProject = resolveIsRealProject({ targetDir, realProjectDir: REAL_PROJECT_DIR });

  runRestore({
    projectDir,
    projectId,
    targetDir,
    isRealProject,
    backupChaptersDir,
    batchLabel,
    apply,
    fullReadCheck,
    reportPath,
    snapshotRoot: DEFAULT_SNAPSHOT_ROOT,
    // 每次调用都现跑 ps(与主导入器同一判法:装机版、旧名包、开发实例都认)。
    checkAppRunning: makeAppRunningChecker(() => execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" })),
    // 应用自己的解析函数与行生成函数(与 useProductionPlanningActions.ts:501–567 同一对)。
    parseStoryboardTable: appParse,
    toStoryboardItems: appToItems,
    planShards: (awd, rows, version) =>
      planStudioWorkflowShards(plannerInput(awd, rows, version), { emitChapterIndex: true })
        .files.map((file) => ({ name: file.name, content: file.content })),
    isSafeShardName: isSafeShardFileName,
    readWholeStore: fullReadCheck ? readWholeStoreViaApp(projectDir) : undefined,
  });
}

/** 只读对账的结果打印(版式与主导入器的对账脚本相同,只换了前缀)。 */
function printReconcile(result: RestoreReconcileResult): void {
  const out = process.stdout;
  out.write(`[vol1-reconcile] 存盘 ${result.storeDir}\n`);
  out.write(`[vol1-reconcile] 备份夹 ${result.backupChaptersDir}\n`);
  for (const report of result.reports) {
    out.write(`[vol1-reconcile] 报告 ${report.path}:${report.chapters} 章(mode=${String(report.mode)},verified=${String(report.verified)}),其中 ${report.chaptersWithoutSourceHash} 章报告未记源哈希\n`);
  }
  for (const note of result.notes) out.write(`[vol1-reconcile] 注:${note}\n`);
  for (const mismatch of result.mismatches) {
    out.write(`[vol1-reconcile] 不一致 ${mismatch.chapter} [${mismatch.kind}](${mismatch.report}):${mismatch.detail}\n`);
  }
  out.write(`[vol1-reconcile] 核对 ${result.chaptersChecked} 章,不一致 ${result.mismatches.length} 条;结论:${result.ok ? "一致" : "不一致"}\n`);
  out.write(`${JSON.stringify(result, null, 1)}\n`);
}

try {
  main();
} catch (error: unknown) {
  process.stderr.write(`[vol1-restore] 失败: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(reconcileMode ? 2 : 1);
}
