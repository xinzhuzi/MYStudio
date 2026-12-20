#!/usr/bin/env ts
/**
 * 三件套合规入库器(1129,任务 11-29-three-artifacts-ingest;1220 按独立复核 1130 修 W1–W3、W8、I1、I2、I4、I5;
 * 同日二轮按独立评审的六条该修意见加固:逐行 episodeId、换清单前留后手、复用件再核、信号说明)。
 *
 * 做什么:把 staging(IP/MA/three-artifacts/volN_batch/ch/)里已过门、但 Mac 库还没有的章,
 * 按已装机章同款数据模型组成分片,经应用自己的规划器切分命名,按名并入 Mac 现行清单。
 * 纯增量:清单只增不删不动他名;新分片只写新名;chapterIndex/activeChapterId/version 不变。
 *
 * 本文件只是命令行入口:读环境变量与盘、调应用的路径解析、把应用侧能力(查在驾、规划器、整库读取)注入库。
 * 判断与写入阶段都在 three_artifacts_ingest_1129.lib.ts,测试在同目录 .test.ts。
 *
 * 数据模型(已装机章 chapter-1500 开箱实证;组装规则沿用旧链 drive.py build):
 *   agentWorkData 3 条(key=scriptDraft/directorPlan/storyboardTable,episodeId=chapter-NNNN,
 *   id=work-{ts}-ep{n}v1 / -dp1 / -sbt1,ts=1794822000000+n*1000)+ storyboards 行(= rows.json)。
 *   每章先断言 rows[0].sourceScript.entryId == work-{ts}-ep{n}v1,再对 rows.json 的每一行断言 episodeId == 本章,
 *   不一致即中止(不绕)。两条都在读 staging 时做,早于取锁与写盘。
 *
 * 章号(I5):
 *   章号须是 1–9999 的整数;列表自动去重、升序;去重后非空且不超过 200 章(单批上限,去重后计)。
 *   章目录与 episodeId = "chapter-" + 四位数字,不足四位在左边补 0(第 7 章 → chapter-0007,
 *   第 1558 章 → chapter-1558);四位放不下的章号(≥ 10000)在读任何文件之前就拒绝。
 *
 * 写入方式(样板:apps/build/scripts/campaigns/ch001_rebuild_import_1128.ts,1128 实战):
 *   分片交给 planStudioWorkflowShards(应用写回路径同款函数),只喂差集章的域;
 *   不用 writeStudioWorkflowStore(会把一万多片全部重写换名,1128 演练差异 14,963 条)。
 *
 * 十二道保险:
 *   1.  真项目下应用在驾即拒写(演练目录只记录不拦)。实写时写第一片之前、换清单之前各再查一次;
 *       在驾即中止,并把本次已写的分片撤掉,存盘回到写前。
 *   2.  按应用同一套路径解析算出的存盘目录,真实路径(realpath)必须等于 <项目目录>/store/studio-workflow 的真实路径,
 *       否则中止(应用只认已登记的项目 ID:演练必须用未登记的假 ID)。「真项目」也按存盘的真实路径判定。
 *   3.  规划器产物必须全部落在差集章的 chapters/<ch>/(agent-work-data|storyboards)- 之内,且不撞现有分片名。
 *   4.  差集章在清单里不得已有 agent-work-data 分片(有则跳过——幂等;防一章两套分片)。
 *   5.  清单逐字节比对两次:读完到写之前一次;写完分片、换清单之前再一次。变了就中止,不覆盖。
 *   6.  缺省只出计划;INGEST_APPLY=1 才写。计划模式零写盘:项目目录里一个字节不动,不建锁。
 *   7.  实写期间持排它锁(见下「排它锁」);取不到就中止,此时尚未写任何东西。
 *   8.  真项目实写前,写前快照必须在位(见下「写前快照」);演练目录不做这项。写完分片、换清单之前再核一次——
 *       外接盘中途被拔、快照变得不合格,都在动清单之前拦下。
 *   9.  只写新名,不覆盖任何已有文件:盘上已有同名未登记分片时,逐字节相同才复用(不重写),不同就中止。
 *       复用件在换清单之前再核一次:不在了就重写并计入本次新写(撤回时一并撤掉);内容变了就中止,不覆盖。
 *   10. 写完复核:登记的分片都在盘上;清单除新增外逐条相同;chapterIndex/activeChapterId/version 不变;
 *       每个差集章读回的 agentWorkData 与 storyboards 与喂进去的逐字相同。三个条件各算到底,任一不过即报错。
 *   11. INGEST_FULL_READ_CHECK=1:再用应用整库读取接口把存盘整份读一遍,确认应用读得回去、读到的就是这些行。
 *   12. 出错留痕与撤回:开写之前先把报告(含将要写的新片名清单)落盘,并把写前清单的原始字节留底(见下「写前清单留底」);
 *       分片、清单、报告都是「临时文件 + fsync + 改名」;清单换上之前任何一步中止都撤回本次新写的分片(本次建的留底一并收走);
 *       换上之后出错不撤、也不再动存盘(撤了就成了「登记了、文件不在」;真存盘不自动回滚),报告与错误消息里写清
 *       现场和回退办法(报告的 recovery 字段),回退用写前清单留底或写前快照,人工触发。
 *
 * 排它锁(W2):
 *   锁目录 = <项目目录>/backups/store/three-artifacts-ingest.lock ——固定名,不随批次标签变,不同批次才会互斥。
 *   用「独占建目录」取得:这个路径上已经有任何东西(目录、文件、链接)都算被占,实写在取锁处中止、存盘不变。
 *   取得后在里面写持有人文件 held-by-<批次标签>-pid<进程号>.json(标签里的路径字符与空白换成下划线)。
 *   正常结束与出错都会释放(删持有人文件与锁目录)。被占时会报出占锁的批次、进程号、开始时间、该进程是否还在;
 *   持有人进程已结束的是中断残留,人工删除锁目录后再跑。
 *
 * 写前快照(W3;规范第六节「外接盘不在=不许写存盘」):
 *   真项目 INGEST_APPLY=1 时读 /Volumes/郑冰津/MA/快照/ 下现有那一份快照(名字最靠后的可见目录)的 _meta.json,
 *   要求 verified 为 true、manifestSha256 等于现行清单的 SHA-256,且快照里的 studio-workflow/manifest.json 确在、
 *   哈希相符。外接盘不在、没有快照、任何一项不符都中止。写完分片、换清单之前按同一判法再核一次。
 *
 * 写前清单留底(换清单之前;清单换上之后的本机退路):
 *   取到锁、写前快照校验之后,把写前清单的原始字节原子落到
 *   <项目目录>/backups/store/manifest-before-<批次标签>-<时间>-<清单哈希前 12 位>.json
 *   (存盘之外,应用的清孤儿扫不到;写完读回核对过才算数)。清单哈希进了文件名:重跑同一批时沿用同一份,不同清单永不撞名,
 *   留底之间不会互相覆盖;那个路径上已有同名却不同内容的文件时中止、不覆盖。
 *   清单没换就中止的,本次建的留底随撤回一并收走;清单换上之后出错,它留在原地,回退办法见报告的 recovery.steps。
 *
 * 报告(JSON;字段只增不改):实写报告带 writePhase(planned / verified / aborted / failed)、guards(在驾复核、锁、
 *   清单第二次比对、快照两次核对、复用件再核的结果)、applied.written(本次新写,含重写的复用件)、applied.reused(复用)、
 *   applied.rewritten(原打算复用、换清单前发现已不在而重写的)、applied.rolledBack(已撤回)、
 *   manifestBackup(写前清单留底的位置与哈希)、recovery(清单换上之后出错时的现场与回退办法),
 *   以及每章的 sourceSha256(四个源文件的 SHA-256)。入库之后用 three_artifacts_ingest_reconcile_1129.ts 对账。
 *
 * 被信号打断 / 被强杀:
 *   入口不拦信号,也没有「收到信号就撤回」这条路——整条写盘流程是同步的,信号回调要等它跑完才轮得到;
 *   注册信号处理只会让 Ctrl-C 停不下来。1220 在克隆存盘上实测(vite-node 6.0.0,给整组进程发信号):
 *   - SIGINT / SIGTERM(启动后 1 秒、3 秒、5 秒各发过一次):流程都没有被打断,整批照常写完并复核通过、锁已放、
 *     最终报告照常落盘,进程随后才以信号退出(退出码是 130 / 143 那一类)。所以按了 Ctrl-C 之后不要看退出码下结论,
 *     更不要再跑一批;看报告的 writePhase。
 *   - kill -9、断电或重启、被系统杀掉:这才是强杀现场,收尾路径(放锁、落最终报告)不会执行。会留下:
 *       · 锁目录 <项目目录>/backups/store/three-artifacts-ingest.lock(里面的持有人进程已结束);
 *       · 写前清单留底 <项目目录>/backups/store/manifest-before-<批次标签>-….json;
 *       · 清单还没换上时:存盘目录里已写完、尚未登记的新分片,可能有 .tmp-ingest-<进程号> 临时件;
 *       · 报告停在 writePhase=planned。
 *     清单与分片本身不会是半截的(临时文件 + fsync + 改名)。1220 实测过两种现场并按下面的办法恢复:写分片中被杀
 *     (286 片未登记、清单未换、锁目录与留底都在)、换清单之后被杀(400 片都已登记、存盘自洽、报告停在 planned)。
 *   清理办法(应用保持退出),做完再重跑同一批(已在库的章会跳过):
 *     1. 确认没有导入器在跑(ps 里没有 three_artifacts_ingest_1129),再删掉上面那个锁目录;
 *     2. 看清单换上没有:报告 plan.newShards 里的分片名是否都已登记在 <项目目录>/store/studio-workflow/manifest.json 里;
 *     3. 清单还没换上(新片未登记):新片不用删,重跑同一批时逐字节核对相同就复用并登记(实测:重跑新写 114 片、
 *        复用 286 片,复核通过)。要把存盘清干净,就把这些新片和 .tmp-ingest-* 临时件挪进
 *        <项目目录>/backups/store/shard-trash/<时间戳>/(保留 chapters/… 相对路径)。未登记的分片留着的话,应用下次存盘
 *        会当孤儿清走;.tmp-ingest-* 不以 .json 结尾,守卫的 audit 看不见它,要用 find <存盘目录> -name '*.tmp-ingest-*' 找;
 *     4. 清单已换上(新片都已登记):分片齐全、存盘自洽,只是复核没跑完——用对账命令核这一批的报告,一致即算完成
 *        (实测:200 章不一致 0;再跑同一批报 0 章需导入)。要退,按写前清单留底或写前快照回退,办法同失败报告的 recovery.steps;
 *     5. 跑 store_snapshot_guard.py audit,登记数 = 盘上分片数之后再启动应用。
 *
 * 环境变量:
 *   MYSTUDIO_PROJECT_DIR   项目目录(真项目 = /Users/zhengbingjin/Project/IP/MA;演练 = 克隆夹)
 *   MYSTUDIO_PROJECT_ID    项目 ID(演练用未登记的假 ID)
 *   INGEST_CHAPTERS_JSON   待导入章号列表(JSON 数组,如 [1558,1559,...]);缺省读 tools/_ingest_gap_1129.json 的 gap
 *   INGEST_STAGING_ROOT    staging 根(缺省 = 真项目下 three-artifacts)
 *   INGEST_BATCH_LABEL     批标签(写进报告与锁的持有人文件名;缺省 unlabeled)
 *   INGEST_REPORT_JSON     报告落盘路径。计划模式可选;实写必须有(开写之前先落盘)。不得落在存盘目录内。
 *   INGEST_APPLY=1         实写(缺省只出计划)
 *   INGEST_FULL_READ_CHECK=1  写后用应用整库读取接口复核(演练用)
 * 运行(在 apps/ 下):
 *   NODE_OPTIONS=--max-old-space-size=12288 npx vite-node --config build/timeline/vite-node.config.ts \
 *     build/scripts/campaigns/three_artifacts_ingest_1129.ts
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { deriveStorageRoots, readStudioWorkflowStoreState } from "../../timeline/storage-paths";
import { resolveProjectRootPath } from "@/electron/storage/storage-paths";
import { storeLayoutBase } from "@/electron/storage/project-store-layout";
import { isSafeShardFileName, planStudioWorkflowShards, STUDIO_WORKFLOW_SHARD_DIR } from "@/lib/storage/studio-workflow-shards";

import {
  DEFAULT_SNAPSHOT_ROOT,
  REAL_PROJECT_DIR,
  checkStoreDir,
  makeAppRunningChecker,
  resolveIsRealProject,
  runIngest,
} from "./three_artifacts_ingest_1129.lib";

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`缺少环境变量 ${name}`);
  return value;
}

function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/** INGEST_FULL_READ_CHECK 用:应用自己的整库读取接口(CLI 侧统一入口)。 */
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
  const projectDir = path.resolve(requiredEnv("MYSTUDIO_PROJECT_DIR"));
  const projectId = requiredEnv("MYSTUDIO_PROJECT_ID");
  const stagingRoot = path.resolve(process.env.INGEST_STAGING_ROOT?.trim() || path.join(REAL_PROJECT_DIR, "three-artifacts"));
  const batchLabel = process.env.INGEST_BATCH_LABEL?.trim() || "unlabeled";
  const apply = process.env.INGEST_APPLY?.trim() === "1";
  const fullReadCheck = process.env.INGEST_FULL_READ_CHECK?.trim() === "1";
  const reportPath = process.env.INGEST_REPORT_JSON?.trim() || "";

  // 保险 2:按应用同一套路径解析算出存盘目录,真实路径必须是 <项目目录>/store/studio-workflow。
  const dataRoot = deriveStorageRoots(projectDir).dataRoot;
  const targetDir = path.join(storeLayoutBase(resolveProjectRootPath(dataRoot, projectId)), STUDIO_WORKFLOW_SHARD_DIR);
  const dirCheck = checkStoreDir({ targetDir, expectedDir: path.join(projectDir, "store", STUDIO_WORKFLOW_SHARD_DIR) });
  if (!dirCheck.ok) throw new Error(`中止:${dirCheck.reason}`);
  // 真项目判定(I1):看要写的存盘的真实路径是不是真库那一个。
  const isRealProject = resolveIsRealProject({ targetDir, realProjectDir: REAL_PROJECT_DIR });

  // 待导入章号列表(去重、升序、校验、200 上限都在库的 runIngest 开头做)。
  let requestedRaw: unknown;
  if (process.env.INGEST_CHAPTERS_JSON?.trim()) {
    requestedRaw = JSON.parse(process.env.INGEST_CHAPTERS_JSON.trim()) as unknown;
  } else {
    const gapFile = readJson(path.join(stagingRoot, "tools", "_ingest_gap_1129.json")) as { gap?: unknown };
    if (!Array.isArray(gapFile.gap)) throw new Error("缺 INGEST_CHAPTERS_JSON 且 _ingest_gap_1129.json 无 gap");
    requestedRaw = gapFile.gap;
  }

  runIngest({
    projectDir,
    projectId,
    targetDir,
    isRealProject,
    stagingRoot,
    requestedRaw,
    batchLabel,
    apply,
    fullReadCheck,
    reportPath,
    snapshotRoot: DEFAULT_SNAPSHOT_ROOT,
    // 每次调用都现跑 ps(I2:判法与快照守卫对齐,并认开发实例)。
    checkAppRunning: makeAppRunningChecker(() => execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" })),
    planShards: (awd, rows, version) =>
      planStudioWorkflowShards(JSON.stringify({ state: { agentWorkData: awd, storyboards: rows }, version }), { emitChapterIndex: true })
        .files.map((file) => ({ name: file.name, content: file.content })),
    isSafeShardName: isSafeShardFileName,
    readWholeStore: fullReadCheck ? readWholeStoreViaApp(projectDir) : undefined,
  });
}

try {
  main();
} catch (error: unknown) {
  process.stderr.write(`[ingest] 失败: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
