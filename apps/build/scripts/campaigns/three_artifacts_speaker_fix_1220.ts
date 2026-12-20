#!/usr/bin/env ts
/**
 * 说话人修复器(1220;任务 11-29-three-artifacts-ingest 余项:先不入的 18 章 + 库内原有 4 章)。
 *
 * 做什么、每道保险、被信号打断的现场与恢复办法,都在 three_artifacts_speaker_fix_1220.lib.ts 的文件头;
 * 本文件只是命令行入口:读环境变量与盘、调应用的路径解析、把应用侧能力(查在驾、解析、行生成、规划器)注入库。
 * 判断与写入阶段都在库,测试在同目录 .test.ts。
 *
 * 一次运行分两步看:
 *   1) 计划模式(缺省):只读存盘与待导入区,逐章核对规格的前提、重算口播、出计划报告。项目存盘一个字节不动,不建锁。
 *      SPEAKER_FIX_WRITE_OVERLAY=1 时把待导入章重算后的源文件落到覆盖件目录(存盘之外)。
 *   2) 实写(SPEAKER_FIX_APPLY=1):写新分片 → 清单按位换名 → 退役旧片挪进回收夹 → 写后复核。
 *      待导入章的入库不在这一步——角色表修好之后,另跑主导入器 three_artifacts_ingest_1129.ts,
 *      INGEST_STAGING_ROOT 指向覆盖件目录、INGEST_CHAPTERS_JSON 给这些章号。
 *
 * 环境变量:
 *   MYSTUDIO_PROJECT_DIR      项目目录(真项目 = /Users/zhengbingjin/Project/IP/MA;演练 = 克隆夹)
 *   MYSTUDIO_PROJECT_ID       项目 ID(演练用未登记的假 ID)
 *   SPEAKER_FIX_SPEC          修复规格 JSON 的路径(chapters 数组,逐章写明角色表改动与行怎么处理;格式见库的 parseFixSpec)
 *   SPEAKER_FIX_STAGING_ROOT  待导入区根(缺省 = 真项目下 three-artifacts)
 *   SPEAKER_FIX_OVERLAY_ROOT  覆盖件目录根(缺省 = <项目目录>/backups/store/speaker-fix-1220/overlay-staging;
 *                             必须在待导入区 three-artifacts 与存盘目录之外——落进待导入区会盖掉量产的源件)
 *   SPEAKER_FIX_WRITE_OVERLAY =1 落覆盖件(计划模式也能落;它在存盘之外)
 *   SPEAKER_FIX_BATCH_LABEL   批标签(写进报告、锁的持有人文件名、回收夹目录名;缺省 speaker-fix)
 *   SPEAKER_FIX_REPORT_JSON   报告落盘路径。计划模式可选;实写必须有。不得落在存盘目录内。
 *   SPEAKER_FIX_APPLY=1       实写(缺省只出计划)
 * 运行(在 apps/ 下):
 *   NODE_OPTIONS=--max-old-space-size=12288 npx vite-node --config build/timeline/vite-node.config.ts \
 *     build/scripts/campaigns/three_artifacts_speaker_fix_1220.ts
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { deriveStorageRoots } from "../../timeline/storage-paths";
import { resolveProjectRootPath } from "@/electron/storage/storage-paths";
import { storeLayoutBase } from "@/electron/storage/project-store-layout";
import { isSafeShardFileName, planStudioWorkflowShards, STUDIO_WORKFLOW_SHARD_DIR } from "@/lib/storage/studio-workflow-shards";
import { parseStoryboardTable, toStoryboardItems, type StoryboardTableRow } from "@/lib/studio/storyboard-table";
import type { VoiceoverCharacterIdentity } from "@/lib/studio/chapter-voiceover";

import { REAL_PROJECT_DIR, STORE_DIR_NAME, checkStoreDir, makeAppRunningChecker, resolveIsRealProject } from "./three_artifacts_ingest_1129.lib";
import type { AppParseStoryboardTable, AppToStoryboardItems } from "./three_artifacts_vol1_restore_1220.lib";
import type { Row } from "./three_artifacts_ingest_1129.lib";
import { DEFAULT_SNAPSHOT_ROOT, parseFixSpec, runSpeakerFix } from "./three_artifacts_speaker_fix_1220.lib";

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`缺少环境变量 ${name}`);
  return value;
}

/** 应用自己的解析函数与行生成函数(与 useProductionPlanningActions.ts:501–567 同一对)。 */
const appParse: AppParseStoryboardTable = (output, episodeId, options) => parseStoryboardTable(output, episodeId, options);
const appToItems: AppToStoryboardItems = (rows, episodeId, characters, identity, options) =>
  toStoryboardItems(rows as StoryboardTableRow[], episodeId, characters as VoiceoverCharacterIdentity[], identity, options) as unknown as Row[];

function main(): void {
  const projectDir = path.resolve(requiredEnv("MYSTUDIO_PROJECT_DIR"));
  const projectId = requiredEnv("MYSTUDIO_PROJECT_ID");
  const specPath = path.resolve(requiredEnv("SPEAKER_FIX_SPEC"));
  const stagingRoot = path.resolve(process.env.SPEAKER_FIX_STAGING_ROOT?.trim() || path.join(REAL_PROJECT_DIR, "three-artifacts"));
  const overlayRoot = path.resolve(process.env.SPEAKER_FIX_OVERLAY_ROOT?.trim() || path.join(projectDir, "backups", "store", "speaker-fix-1220", "overlay-staging"));
  const writeOverlay = process.env.SPEAKER_FIX_WRITE_OVERLAY?.trim() === "1";
  const batchLabel = process.env.SPEAKER_FIX_BATCH_LABEL?.trim() || "speaker-fix";
  const apply = process.env.SPEAKER_FIX_APPLY?.trim() === "1";
  const reportPath = process.env.SPEAKER_FIX_REPORT_JSON?.trim() || "";
  const spec = parseFixSpec(JSON.parse(fs.readFileSync(specPath, "utf8")) as unknown);

  // 保险 2:按应用同一套路径解析算出存盘目录,真实路径必须是 <项目目录>/store/studio-workflow。
  const dataRoot = deriveStorageRoots(projectDir).dataRoot;
  const targetDir = path.join(storeLayoutBase(resolveProjectRootPath(dataRoot, projectId)), STUDIO_WORKFLOW_SHARD_DIR);
  const dirCheck = checkStoreDir({ targetDir, expectedDir: path.join(projectDir, "store", STORE_DIR_NAME) });
  if (!dirCheck.ok) throw new Error(`中止:${dirCheck.reason}`);
  // 真项目判定:看要写的存盘的真实路径是不是真库那一个。
  const isRealProject = resolveIsRealProject({ targetDir, realProjectDir: REAL_PROJECT_DIR });

  runSpeakerFix({
    projectDir,
    projectId,
    targetDir,
    isRealProject,
    stagingRoot,
    overlayRoot,
    writeOverlay,
    spec,
    batchLabel,
    apply,
    reportPath,
    snapshotRoot: DEFAULT_SNAPSHOT_ROOT,
    // 每次调用都现跑 ps(与主导入器同一判法:装机版、旧名包、开发实例都认)。
    checkAppRunning: makeAppRunningChecker(() => execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" })),
    parseStoryboardTable: appParse,
    toStoryboardItems: appToItems,
    // 应用的规划器:只喂本次要换的域。
    planShards: (state, version) =>
      planStudioWorkflowShards(JSON.stringify({ state, version }), { emitChapterIndex: true })
        .files.map((file) => ({ name: file.name, content: file.content })),
    isSafeShardName: isSafeShardFileName,
  });
}

try {
  main();
} catch (error: unknown) {
  process.stderr.write(`[speaker-fix] 失败: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
