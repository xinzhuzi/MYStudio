#!/usr/bin/env ts
/**
 * 首章与项目配置修复(1128,任务 11-28-ch001-storyboard-rebuild 的补件)。做三件事:
 *
 * 1) 第一章有 12 镜被应用的自愈逻辑标成「过期」。原因:重建导入时,这 12 镜的文字底版是 Windows 行,
 *    行里存的来源指纹是旧算法算出来的;应用一读,发现「存档指纹 ≠ 现算指纹」,就标过期并写了理由
 *    「分镜源已变化（离线写入未重算指纹），需重新生成」。过期的镜会被批量生图当成缺帧重出,有盖掉定稿的风险。
 *    修法:用应用自己的 storyboardSourceFingerprint 重算存档指纹(恢复「存档指纹 == 现算指纹」这条不变量),
 *    并清除仅因这一条原因产生的 stale / staleReason / staleSince。别的过期原因不碰;审核状态不动。
 * 2) 把已经放回存盘根层、但清单里还没登记的分片,登记进清单
 *    (事故中丢失、从 Windows 按原名取回的运行记录 agent-runs-*)。
 * 3) 项目配置(core 分片)补回事故中丢失的字段。事故前 Mac 的 core 分片(core-25beb2d8.json,17,236 字节,
 *    11-15 00:33 写)与 Windows 上同一项目的 core(17,235 字节)几乎逐字节相同;Mac 的那份被清掉了,
 *    平台规格 / 小说类型 / 小说简介 / 系列圣经 跟着没了。从给定的 Windows core 分片里,只把 Mac 上
 *    「缺失」的这几项补回来;Mac 上现有的值一律保留(不覆盖、不删)。
 *
 * 只写三处:第一章分镜域的分片、core 分片、清单(对应登记原位替换 + 指定的根层登记)。
 * 分片的切分、序列化、命名交给应用自己的规划器 planStudioWorkflowShards。
 *
 * 保险:
 *   1. 真项目目录下应用在驾即拒写。
 *   2. 按应用同一套路径解析算出的存盘目录,必须等于 <项目目录>/store/studio-workflow,否则中止。
 *   3. 指纹与过期标记:重算后逐镜必须「不漂移、不过期」,否则中止;只有因那一条原因过期的才清除;
 *      仓库里的指纹函数对「应用没标过期」的镜必须也判不漂移(证明函数版本与装机版一致),否则中止。
 *   4. core:先用规划器对「现在的 core」重算一遍,分片名必须与应用自己写出来的那个名字相同(证明写法一致),否则中止;
 *      补回只增不删,补回后逐键核对。
 *   5. 读完到写之前,清单与相关文件不许被别的东西动过,否则拒写。
 *   6. 缺省只出计划、不写;CH001_APPLY=1 才写。
 *   7. 写后复核:清单登记的分片都在盘上;被取代的旧分片已不在;读回的 19 镜逐镜不漂移、不过期;
 *      core 读回逐键等于计划;清单除「第一章分镜域」「core」「新登记的根层分片」外逐条相同;chapterIndex 不变。
 *
 * 环境变量:
 *   MYSTUDIO_PROJECT_DIR    项目目录(真项目 = /Users/zhengbingjin/Project/IP/MA)
 *   MYSTUDIO_PROJECT_ID     项目 ID(演练用未登记的假 ID)
 *   CH001_ROOT_ADD          要登记的根层分片文件名,逗号分隔(文件须已在存盘根层);可空
 *   CH001_CORE_FROM_WIN     Windows 那份 core 分片的本地路径(补项目配置用);可空=不动 core
 *   CH001_REPORT_JSON       报告落盘路径(可选)
 *   CH001_APPLY=1           实写(缺省只出计划)
 * 运行(在 apps/ 下):
 *   npx vite-node --config build/timeline/vite-node.config.ts build/scripts/campaigns/ch001_repair_stale_1128.ts
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { deriveStorageRoots } from "../../timeline/storage-paths";
import { resolveProjectRootPath } from "@/electron/storage/storage-paths";
import { storeLayoutBase } from "@/electron/storage/project-store-layout";
import { isSafeShardFileName, planStudioWorkflowShards, STUDIO_WORKFLOW_SHARD_DIR } from "@/lib/storage/studio-workflow-shards";
import { storyboardSourceFingerprint, storyboardSourceFingerprintDrifted } from "@/stores/studio/studio-store-continuity-helpers";

type Row = Record<string, unknown> & { id: string; index: number; episodeId?: string };
interface Manifest { shards: string[]; chapterIndex?: unknown; version?: number; [key: string]: unknown }
interface PlannedFile { name: string; content: string }

interface Report {
  mode: "plan" | "apply";
  projectDir: string;
  projectId: string;
  targetDir: string;
  appRunning: boolean;
  rows: Array<{ index: number; driftedBefore: boolean; staleBefore: unknown; changedFields: string[] }>;
  core: { shardBefore: string; shardAfter: string; plannerReproducesCurrent: boolean; added: string[]; keptMacValues: string[] };
  plan: {
    chapterShardsBefore: string[];
    chapterShardsAfter: string[];
    rootAdd: string[];
    allHealthyAfter: boolean;
    manifestOthersUnchanged: boolean;
    chapterIndexUnchanged: boolean;
  };
  applied?: { written: string[]; removed: string[]; manifestShardsAfter: number; verified: boolean };
}

const REAL_PROJECT_DIR = "/Users/zhengbingjin/Project/IP/MA";
const CHAPTER_ID = "chapter-001";
const CHAPTER_STORYBOARDS_PREFIX = `chapters/${CHAPTER_ID}/storyboards-`;
const EXPECTED_SHOTS = 19;
/** 应用自愈逻辑写进去的过期理由(studio-store-continuity-helpers.ts healStaleFingerprintDrift)。只清这一种。 */
const HEAL_REASON = "分镜源已变化（离线写入未重算指纹），需重新生成";
/** core 顶层只补这两处;workflowConfig 里只补这三个键。 */
const CORE_KEYS_TO_ADD = ["seriesBible"] as const;
const WORKFLOW_CONFIG_KEYS_TO_ADD = ["platformSpec", "novelGenre", "novelSynopsis"] as const;

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`缺少环境变量 ${name}`);
  return value;
}

function sha256(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function appRunning(): string[] {
  const out = execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" });
  const hits: string[] = [];
  for (const line of out.split("\n")) {
    if (!line.includes("漫影工作室.app/Contents/MacOS/漫影工作室") && !line.includes("MYStudio.app/Contents/MacOS")) continue;
    const lower = line.toLowerCase();
    if ([" zsh -c", " bash -c", "ps -axo", "pgrep", "grep "].some((mark) => lower.includes(mark))) continue;
    hits.push(line.trim().slice(0, 140));
  }
  return hits;
}

function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function stable(value: unknown): string {
  return JSON.stringify(value);
}

function writeAtomic(target: string, content: string): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.tmp-ch001fix-${process.pid}`;
  try {
    fs.writeFileSync(temp, content, "utf8");
    fs.renameSync(temp, target);
  } finally {
    if (fs.existsSync(temp)) fs.rmSync(temp, { force: true });
  }
}

function rowsOfShardContent(content: string): Row[] {
  const parsed = JSON.parse(content) as { state?: { storyboards?: Row[] } };
  return parsed.state?.storyboards ?? [];
}

function readChapterRows(targetDir: string, names: string[]): Row[] {
  return names.flatMap((name) => rowsOfShardContent(fs.readFileSync(path.join(targetDir, name), "utf8")));
}

/** 让应用的规划器只算第一章分镜域:喂它一个只含这些行的迷你 state,取落在该域的产物。 */
function planChapterShards(rows: Row[], version: number): PlannedFile[] {
  const plan = planStudioWorkflowShards(JSON.stringify({ state: { storyboards: rows }, version }), { emitChapterIndex: true });
  return plan.files
    .filter((file) => file.name.startsWith(CHAPTER_STORYBOARDS_PREFIX))
    .map((file) => ({ name: file.name, content: file.content }));
}

/** 让应用的规划器只算 core:喂它 core 的 state,取名为 core-*.json 的那一片。 */
function planCoreShard(coreState: Record<string, unknown>, version: number): PlannedFile | null {
  const plan = planStudioWorkflowShards(JSON.stringify({ state: coreState, version }), { emitChapterIndex: true });
  const file = plan.files.find((item) => /^core(-\d{3})?-[0-9a-f]{8}\.json$/.test(item.name));
  return file ? { name: file.name, content: file.content } : null;
}

function main(): void {
  const projectDir = path.resolve(requiredEnv("MYSTUDIO_PROJECT_DIR"));
  const projectId = requiredEnv("MYSTUDIO_PROJECT_ID");
  const rootAdd = (process.env.CH001_ROOT_ADD ?? "").split(",").map((name) => name.trim()).filter(Boolean);
  const coreFromWin = (process.env.CH001_CORE_FROM_WIN ?? "").trim();
  const apply = process.env.CH001_APPLY?.trim() === "1";
  const reportPath = process.env.CH001_REPORT_JSON?.trim() || "";
  const isRealProject = projectDir === path.resolve(REAL_PROJECT_DIR);

  // 保险 1:应用在驾不写真存盘。
  const running = appRunning();
  if (running.length && isRealProject) {
    throw new Error(`应用正在运行,不写真存盘。请先退出应用:\n  ${running.join("\n  ")}`);
  }

  // 保险 2:存盘目录必须是 <项目目录>/store/studio-workflow(按应用自己的解析算)。
  const dataRoot = deriveStorageRoots(projectDir).dataRoot;
  const targetDir = path.join(storeLayoutBase(resolveProjectRootPath(dataRoot, projectId)), STUDIO_WORKFLOW_SHARD_DIR);
  const expectedDir = path.join(projectDir, "store", STUDIO_WORKFLOW_SHARD_DIR);
  if (path.resolve(targetDir) !== path.resolve(expectedDir)) {
    throw new Error(`中止:应用的路径解析会把存盘定到 ${targetDir},而不是指定的 ${expectedDir}。`);
  }
  const manifestPath = path.join(targetDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) throw new Error(`存盘清单不存在: ${manifestPath}`);

  const manifestRawBefore = fs.readFileSync(manifestPath, "utf8");
  const manifestBefore = JSON.parse(manifestRawBefore) as Manifest;
  const version = typeof manifestBefore.version === "number" ? manifestBefore.version : 0;
  const chapterShardsBefore = manifestBefore.shards.filter((name) => name.startsWith(CHAPTER_STORYBOARDS_PREFIX));
  if (chapterShardsBefore.length === 0) throw new Error("清单里没有第一章的分镜分片");
  const coreShardsBefore = manifestBefore.shards.filter((name) => /^core(-\d{3})?-[0-9a-f]{8}\.json$/.test(name));
  if (coreShardsBefore.length !== 1) throw new Error(`清单里 core 分片应恰有一片,实为 ${coreShardsBefore.length} 片`);
  const coreShardBefore = coreShardsBefore[0]!;
  const registered = new Set(manifestBefore.shards);
  // 要登记的根层分片:名字合法、能解析、尚未登记。
  for (const name of rootAdd) {
    if (!isSafeShardFileName(name) || name.includes("/")) throw new Error(`根层分片名不合法: ${name}`);
    if (registered.has(name)) throw new Error(`根层分片已在清单里,不应重复登记: ${name}`);
    const parsed = readJson(path.join(targetDir, name)) as { state?: unknown };
    if (!parsed || typeof parsed.state !== "object" || parsed.state === null) throw new Error(`根层分片没有 state: ${name}`);
  }
  const watchedHash = new Map<string, string>();
  for (const name of [...chapterShardsBefore, ...rootAdd, coreShardBefore]) {
    const target = path.join(targetDir, name);
    if (!fs.existsSync(target)) throw new Error(`分片不在盘上: ${name}`);
    watchedHash.set(name, sha256(fs.readFileSync(target, "utf8")));
  }

  // ── 一、第一章:只动「应用自己标了过期、且理由是那一条」的镜;其余镜一个字段不碰 ──
  // 顺便验证仓库里的指纹函数与装机版应用一致:没被应用标过期的镜,这个函数也必须判它「不漂移」;
  // 被应用标了过期的镜,这个函数必须判它「漂移」。任何一条对不上,说明函数版本可能不一致,中止。
  const currentRows = readChapterRows(targetDir, chapterShardsBefore);
  if (currentRows.length !== EXPECTED_SHOTS) throw new Error(`第一章分镜行不是 ${EXPECTED_SHOTS} 行,而是 ${currentRows.length} 行`);
  const rowReports: Report["rows"] = [];
  const nextRows = currentRows.map((row) => {
    const drifted = storyboardSourceFingerprintDrifted(row);
    const healed = row.stale === true && row.staleReason === HEAL_REASON;
    if (healed !== drifted) {
      throw new Error(`S${row.index}:应用${healed ? "标了过期" : "没标过期"},而仓库里的指纹函数判它${drifted ? "漂移" : "不漂移"}——函数版本可能与装机版应用不一致,中止。`);
    }
    let next: Row = row;
    let changedFields: string[] = [];
    if (healed) {
      next = { ...row, sourceFingerprint: storyboardSourceFingerprint(row), stale: false };
      delete next.staleReason;
      delete next.staleSince;
      const keys = new Set([...Object.keys(row), ...Object.keys(next)]);
      changedFields = [...keys].filter((key) => stable(row[key]) !== stable(next[key])).sort();
    }
    rowReports.push({ index: row.index, driftedBefore: drifted, staleBefore: row.stale, reasonBefore: row.staleReason, changedFields });
    return next;
  });
  const allHealthyAfter = nextRows.every((row) => !storyboardSourceFingerprintDrifted(row) && row.stale !== true);
  const planned = planChapterShards(nextRows, version);
  const plannedNames = new Set(planned.map((file) => file.name));
  const plannedRows = planned.flatMap((file) => rowsOfShardContent(file.content));
  const rowsRoundTrip = stable(plannedRows) === stable(nextRows) && plannedRows.length === EXPECTED_SHOTS;
  const namesLegal = planned.length >= 1 && planned.length <= 6 && plannedNames.size === planned.length
    && planned.every((file) => file.name.startsWith(CHAPTER_STORYBOARDS_PREFIX) && isSafeShardFileName(file.name));

  // ── 二、core(项目配置):只补缺失,不覆盖现有值 ──
  const coreStateBefore = (readJson(path.join(targetDir, coreShardBefore)) as { state: Record<string, unknown> }).state;
  // 保险 4:规划器对「现在的 core」重算,名字必须与应用自己写的那片相同,证明写法一致。
  const coreReproduced = planCoreShard(coreStateBefore, version);
  const plannerReproducesCurrent = coreReproduced !== null && coreReproduced.name === coreShardBefore;
  const coreAdded: string[] = [];
  const coreKept: string[] = [];
  let coreStateNext: Record<string, unknown> = coreStateBefore;
  if (coreFromWin) {
    const winState = (readJson(coreFromWin) as { state: Record<string, unknown> }).state;
    coreStateNext = { ...coreStateBefore };
    for (const key of CORE_KEYS_TO_ADD) {
      const mine = coreStateNext[key];
      const theirs = winState[key];
      const mineEmpty = mine === undefined || mine === null || (Array.isArray(mine) && mine.length === 0)
        || (typeof mine === "string" && mine.trim() === "");
      if (!mineEmpty) { coreKept.push(key); continue; }
      if (theirs === undefined || theirs === null) { coreKept.push(`${key}(两边都没有)`); continue; }
      coreStateNext[key] = theirs;
      coreAdded.push(key);
    }
    const mineConfig = (coreStateNext.workflowConfig ?? {}) as Record<string, unknown>;
    const theirsConfig = (winState.workflowConfig ?? {}) as Record<string, unknown>;
    const nextConfig: Record<string, unknown> = { ...mineConfig };
    for (const key of WORKFLOW_CONFIG_KEYS_TO_ADD) {
      const mine = nextConfig[key];
      const mineEmpty = mine === undefined || mine === null || (typeof mine === "string" && mine.trim() === "");
      if (!mineEmpty) { coreKept.push(`workflowConfig.${key}`); continue; }
      if (theirsConfig[key] === undefined || theirsConfig[key] === null || theirsConfig[key] === "") { coreKept.push(`workflowConfig.${key}(两边都没有)`); continue; }
      nextConfig[key] = theirsConfig[key];
      coreAdded.push(`workflowConfig.${key}`);
    }
    coreStateNext.workflowConfig = nextConfig;
  }
  const coreChanged = stable(coreStateNext) !== stable(coreStateBefore);
  const corePlanned = coreChanged ? planCoreShard(coreStateNext, version) : null;
  const coreShardAfter = coreChanged && corePlanned ? corePlanned.name : coreShardBefore;

  // ── 清单:第一章分镜域与 core 原位替换;根层新登记插在第一个章节分片之前 ──
  const firstOld = manifestBefore.shards.indexOf(chapterShardsBefore[0]!);
  const afterChapterSwap = [
    ...manifestBefore.shards.slice(0, firstOld),
    ...planned.map((file) => file.name),
    ...manifestBefore.shards.slice(firstOld).filter((name) => !chapterShardsBefore.includes(name)),
  ];
  const afterCoreSwap = afterChapterSwap.map((name) => (name === coreShardBefore ? coreShardAfter : name));
  const firstChapter = afterCoreSwap.findIndex((name) => name.startsWith("chapters/"));
  const insertAt = firstChapter < 0 ? afterCoreSwap.length : firstChapter;
  const nextShards = [...afterCoreSwap.slice(0, insertAt), ...rootAdd, ...afterCoreSwap.slice(insertAt)];
  const manifestNext: Manifest = { ...manifestBefore, shards: nextShards };
  const manifestRawNext = JSON.stringify(manifestNext, null, 2);
  const allowed = new Set([...chapterShardsBefore, ...planned.map((file) => file.name), ...rootAdd, coreShardBefore, coreShardAfter]);
  const manifestOthersUnchanged = stable(
    [...manifestBefore.shards, ...rootAdd].filter((name) => !allowed.has(name)).sort(),
  ) === stable(nextShards.filter((name) => !allowed.has(name)).sort());
  const chapterIndexUnchanged = stable(JSON.parse(manifestRawNext).chapterIndex) === stable(manifestBefore.chapterIndex);

  const report: Report = {
    mode: apply ? "apply" : "plan",
    projectDir, projectId, targetDir,
    appRunning: running.length > 0,
    rows: rowReports,
    core: { shardBefore: coreShardBefore, shardAfter: coreShardAfter, plannerReproducesCurrent, added: coreAdded, keptMacValues: coreKept },
    plan: {
      chapterShardsBefore, chapterShardsAfter: planned.map((file) => file.name), rootAdd,
      allHealthyAfter, manifestOthersUnchanged, chapterIndexUnchanged,
    },
  };
  const emit = () => {
    const text = JSON.stringify(report, null, 1);
    if (reportPath) fs.writeFileSync(reportPath, text, "utf8");
    process.stdout.write(`${text}\n`);
  };
  if (!namesLegal || !rowsRoundTrip || !allHealthyAfter || !manifestOthersUnchanged || !chapterIndexUnchanged || !plannerReproducesCurrent) {
    emit();
    throw new Error(`中止不写:分片名合法=${namesLegal}; 行逐字往返=${rowsRoundTrip}; 重算后全部健康=${allHealthyAfter}; 清单其余不变=${manifestOthersUnchanged}; 章节索引不变=${chapterIndexUnchanged}; 规划器能复现现有 core=${plannerReproducesCurrent}`);
  }
  if (!apply) {
    emit();
    process.stdout.write("[ch001-repair] 计划模式,未写盘。\n");
    return;
  }

  // 保险 5:读完到写之前,清单与相关文件不许被别的东西动过。
  if (fs.readFileSync(manifestPath, "utf8") !== manifestRawBefore) throw new Error("读取之后存盘清单已变化,拒绝覆盖");
  for (const [name, hash] of watchedHash) {
    if (sha256(fs.readFileSync(path.join(targetDir, name), "utf8")) !== hash) throw new Error(`读取之后分片 ${name} 已变化,拒绝覆盖`);
  }

  const written: string[] = [];
  for (const file of planned) {
    if (chapterShardsBefore.includes(file.name)) continue; // 内容未变的片不重写
    writeAtomic(path.join(targetDir, file.name), file.content);
    written.push(file.name);
  }
  if (coreChanged && corePlanned) {
    writeAtomic(path.join(targetDir, corePlanned.name), corePlanned.content);
    written.push(corePlanned.name);
  }
  writeAtomic(manifestPath, manifestRawNext);
  const removed: string[] = [];
  for (const name of [...chapterShardsBefore, coreShardBefore]) {
    if (plannedNames.has(name) || name === coreShardAfter) continue;
    const target = path.join(targetDir, name);
    if (fs.existsSync(target)) {
      fs.rmSync(target, { force: true });
      removed.push(name);
    }
  }

  // 保险 7:写后复核。
  const manifestAfter = readJson(manifestPath) as Manifest;
  const missing = manifestAfter.shards.filter((name) => !fs.existsSync(path.join(targetDir, name)));
  const staleLeft = [...chapterShardsBefore, coreShardBefore].filter(
    (name) => !plannedNames.has(name) && name !== coreShardAfter && fs.existsSync(path.join(targetDir, name)),
  );
  const afterRows = readChapterRows(targetDir, manifestAfter.shards.filter((name) => name.startsWith(CHAPTER_STORYBOARDS_PREFIX)));
  const rowsHealthy = afterRows.length === EXPECTED_SHOTS
    && afterRows.every((row) => !storyboardSourceFingerprintDrifted(row) && row.stale !== true);
  const coreStateAfter = (readJson(path.join(targetDir, manifestAfter.shards.find((name) => /^core(-\d{3})?-[0-9a-f]{8}\.json$/.test(name))!)) as { state: Record<string, unknown> }).state;
  const coreVerified = stable(coreStateAfter) === stable(coreStateNext);
  const afterOthersSame = stable(
    [...manifestBefore.shards, ...rootAdd].filter((name) => !allowed.has(name)).sort(),
  ) === stable(manifestAfter.shards.filter((name) => !allowed.has(name)).sort());
  const verified = missing.length === 0 && staleLeft.length === 0 && rowsHealthy && coreVerified && afterOthersSame;
  report.applied = { written, removed, manifestShardsAfter: manifestAfter.shards.length, verified };
  emit();
  if (!verified) {
    throw new Error(`写后复核失败: 登记缺失 ${missing.length}; 旧分片仍在 ${staleLeft.length}; 逐镜健康${rowsHealthy ? "过" : "不过"}; core 读回${coreVerified ? "一致" : "不一致"}; 清单其余${afterOthersSame ? "未变" : "变了"}`);
  }
  process.stdout.write(`[ch001-repair] 写回完成并复核通过:新写 ${written.length} 片,移除旧分片 ${removed.length} 片,登记根层分片 ${rootAdd.length} 片,core 补回 ${coreAdded.length} 项,清单 ${manifestBefore.shards.length} → ${manifestAfter.shards.length}。\n`);
}

try {
  main();
} catch (error: unknown) {
  process.stderr.write(`[ch001-repair] 失败: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
