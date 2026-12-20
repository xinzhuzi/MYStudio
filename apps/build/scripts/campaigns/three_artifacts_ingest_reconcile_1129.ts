#!/usr/bin/env ts
/**
 * 三件套入库·只读对账(1129;独立复核 1130 的 W8)。
 *
 * 做什么:给它一份或多份入库报告(three_artifacts_ingest_1129.ts 的 INGEST_REPORT_JSON),逐章
 *   1. 重算 staging 四个源文件(drama.md、directorPlan.md、sbt.md、rows.json)的 SHA-256,与报告里记的比
 *      ——报出「入库之后 staging 又被改过」的章;
 *   2. 从存盘读回报告点名的分片,与 staging 逐字比(三条剧本条目的 data、分镜行逐条);
 *   3. 顺带核对:这些分片是否仍登记在清单里、是否都在盘上。
 * 输出不一致清单;有任何不一致退出码 1。每批入库收尾时跑一次,挂在 audit 后面。
 *
 * 它绝不写任何东西:只读盘、只往标准输出打印;不建锁、不落报告、不起子进程。
 * 旧版报告(没有 sourceSha256)照常核存盘与 staging,并如实计数「报告未记源哈希」的章数(不算不一致)。
 *
 * 环境变量:
 *   MYSTUDIO_PROJECT_DIR  存盘所在项目目录(缺省 = 真项目);存盘目录 = <项目目录>/store/studio-workflow
 *   INGEST_STAGING_ROOT   staging 根(缺省 = 真项目下 three-artifacts)
 * 用法(在 apps/ 下;参数 = 一份或多份入库报告):
 *   npx vite-node --config build/timeline/vite-node.config.ts \
 *     build/scripts/campaigns/three_artifacts_ingest_reconcile_1129.ts <报告.json> [<报告.json> ...]
 * 退出码:0 = 全部一致;1 = 有不一致;2 = 参数或读盘错误。
 */
import path from "node:path";

import { REAL_PROJECT_DIR, STORE_DIR_NAME, reconcileIngestReports, type ReconcileResult } from "./three_artifacts_ingest_1129.lib";

function printResult(result: ReconcileResult): void {
  const out = process.stdout;
  out.write(`[reconcile] 存盘 ${result.storeDir}\n`);
  out.write(`[reconcile] staging ${result.stagingRoot}\n`);
  for (const report of result.reports) {
    out.write(`[reconcile] 报告 ${report.path}:${report.chapters} 章(mode=${String(report.mode)},verified=${String(report.verified)}),其中 ${report.chaptersWithoutSourceHash} 章报告未记源哈希\n`);
  }
  for (const note of result.notes) out.write(`[reconcile] 注:${note}\n`);
  for (const mismatch of result.mismatches) {
    out.write(`[reconcile] 不一致 ${mismatch.chapter} [${mismatch.kind}](${mismatch.report}):${mismatch.detail}\n`);
  }
  out.write(`[reconcile] 核对 ${result.chaptersChecked} 章,不一致 ${result.mismatches.length} 条;结论:${result.ok ? "一致" : "不一致"}\n`);
  out.write(`${JSON.stringify(result, null, 1)}\n`);
}

function main(): void {
  const reportPaths = process.argv.slice(2).map((arg) => arg.trim()).filter(Boolean);
  if (reportPaths.length === 0) throw new Error("用法: three_artifacts_ingest_reconcile_1129.ts <入库报告 json> [<入库报告 json> ...]");
  const projectDir = path.resolve(process.env.MYSTUDIO_PROJECT_DIR?.trim() || REAL_PROJECT_DIR);
  const stagingRoot = path.resolve(process.env.INGEST_STAGING_ROOT?.trim() || path.join(REAL_PROJECT_DIR, "three-artifacts"));
  const result = reconcileIngestReports({ reportPaths, stagingRoot, storeDir: path.join(projectDir, "store", STORE_DIR_NAME) });
  printResult(result);
  if (!result.ok) process.exit(1);
}

try {
  main();
} catch (error: unknown) {
  process.stderr.write(`[reconcile] 失败: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(2);
}
