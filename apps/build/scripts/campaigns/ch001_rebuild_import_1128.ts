#!/usr/bin/env ts
/**
 * 首章分镜表重建·导入(1128,任务 11-28-ch001-storyboard-rebuild)。
 *
 * 做什么:把第一章(chapter-001)19 镜分镜行换成重建后的行——文字层取最新底版
 * (S08–S14 = Mac 11-26 备份行,其余 = 存盘里的 Windows 行),每镜绑回定稿图与手写提示词;
 * 配音字段原样不动。只动两处:第一章分镜域的分片文件,和清单里对应的那几条登记。其余一律不碰。
 *
 * 怎么写:分片的切分、序列化、命名全部交给应用自己的规划器 planStudioWorkflowShards
 * (应用的写回路径用的同一个函数),但只喂它第一章的分镜行,所以它只算这一域;
 * 清单按「原位替换」改:旧分片名所在位置换成新分片名,清单的其余内容与格式不变。
 * 不用应用那个全量写回函数 writeStudioWorkflowStore:它会把一万多个分片全部重写并换名
 * (Windows 来的旧分片是一空格缩进的老格式,重算后名字全变),1128 演练实测差异 14,963 条。
 *
 * 七道保险:
 *   1. 真项目目录下应用在驾即拒写(演练目录只记录不拦)。
 *   2. 按应用同一套路径解析算出的存盘目录,必须等于 <项目目录>/store/studio-workflow,否则中止
 *      (应用解析时只认已登记的项目 ID:拿真 ID 指向别的目录,它会回到真存盘——演练必须用未登记的假 ID)。
 *   3. 规划器给出的分片必须全部落在 chapters/chapter-001/storyboards- 之内,数量合理(1–6 片),
 *      解析出的行数仍是 19,否则中止。
 *   4. 读完到写之前,清单和本章分镜文件不许被别的东西动过,否则拒写。
 *   5. 缺省只出计划、不写;CH001_APPLY=1 才写。
 *   6. 写完复核:清单登记的分片都在盘上;被取代的旧分片已不在;新分片解析出的 19 镜与叠加层逐镜一致;
 *      清单除这一域外逐条相同;chapterIndex 不变。任一不过即报错。
 *   7. 演练时可加 CH001_FULL_READ_CHECK=1:再用应用自己的整库读取接口把演练存盘整份读一遍,
 *      确认应用读得回去、读到的就是这 19 行。
 *
 * 前置:存盘必须自洽(清单登记的分片都在盘上),否则应用读写接口直接报错——先补齐「登记了但文件不在」的分片。
 *
 * 环境变量:
 *   MYSTUDIO_PROJECT_DIR  项目目录(真项目 = /Users/zhengbingjin/Project/IP/MA)
 *   MYSTUDIO_PROJECT_ID   项目 ID(演练用未登记的假 ID)
 *   CH001_OVERLAY_JSON    叠加层(build_overlay.py 产出)
 *   CH001_BAK_ROWS_JSON   S08–S14 备份行(同上)
 *   CH001_MEDIA_ROOT      定稿图所在项目根(演练时图仍在真项目下,缺省 = 真项目根)
 *   CH001_REPORT_JSON     报告落盘路径(可选)
 *   CH001_APPLY=1         实写(缺省只出计划)
 *   CH001_FULL_READ_CHECK=1  写后用应用整库读取接口复核一遍(演练用)
 * 运行(在 apps/ 下):
 *   NODE_OPTIONS=--max-old-space-size=12288 npx vite-node --config build/timeline/vite-node.config.ts \
 *     build/scripts/campaigns/ch001_rebuild_import_1128.ts
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { deriveStorageRoots, readStudioWorkflowStoreState } from "../../timeline/storage-paths";
import { resolveProjectRootPath } from "@/electron/storage/storage-paths";
import { storeLayoutBase } from "@/electron/storage/project-store-layout";
import { isSafeShardFileName, planStudioWorkflowShards, STUDIO_WORKFLOW_SHARD_DIR } from "@/lib/storage/studio-workflow-shards";

type Row = Record<string, unknown> & { id: string; index: number; episodeId?: string };
interface Manifest { shards: string[]; chapterIndex?: unknown; version?: number; [key: string]: unknown }
interface PlannedFile { name: string; content: string }

interface OverlayShot {
  index: number;
  base: "bak" | "store";
  mediaPath: string;
  imageWorkflowId: string;
  imageWorkflowNodeId: string | null;
  promptOverride: string;
  imageSha256: string;
}

interface Report {
  mode: "plan" | "apply";
  projectDir: string;
  projectId: string;
  targetDir: string;
  appRunning: boolean;
  shots: Array<{ index: number; base: string; nodeId: string | null; promptLength: number; changedFields: string[] }>;
  store: { version: number; manifestShardsBefore: number; chapterShardsBefore: string[] };
  plan: {
    chapterShardsAfter: string[];
    fileBytes: Record<string, number>;
    totalRows: number;
    manifestOthersUnchanged: boolean;
    chapterIndexUnchanged: boolean;
  };
  applied?: { written: string[]; removed: string[]; manifestShardsAfter: number; verified: boolean; fullReadOk?: boolean };
}

const REAL_PROJECT_DIR = "/Users/zhengbingjin/Project/IP/MA";
const CHAPTER_ID = "chapter-001";
const CHAPTER_STORYBOARDS_PREFIX = `chapters/${CHAPTER_ID}/storyboards-`;
const EXPECTED_SHOTS = 19;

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
    if (!line.includes("漫影工作室.app/Contents/MacOS") && !line.includes("MYStudio.app/Contents/MacOS")) continue;
    const lower = line.toLowerCase();
    // 排除 shell 包装行:检索命令的文本里也含这些路径(1124 实录:守卫自匹配误停)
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

function projectFileToDisk(projectFileUrl: string, mediaRoot: string): string {
  const match = /^project-file:\/\/[^/]+\/(.+)$/.exec(projectFileUrl);
  if (!match) throw new Error(`不是项目文件地址: ${projectFileUrl.slice(0, 120)}`);
  return path.join(mediaRoot, decodeURIComponent(match[1]!));
}

function writeAtomic(target: string, content: string): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.tmp-ch001-${process.pid}`;
  try {
    fs.writeFileSync(temp, content, "utf8");
    fs.renameSync(temp, target);
  } finally {
    if (fs.existsSync(temp)) fs.rmSync(temp, { force: true });
  }
}

/** 从分片正文里取出分镜行(分片 = {"state":{"storyboards":[...]},"version":N})。 */
function rowsOfShardContent(content: string): Row[] {
  const parsed = JSON.parse(content) as { state?: { storyboards?: Row[] } };
  return parsed.state?.storyboards ?? [];
}

function readChapterRows(targetDir: string, names: string[]): Row[] {
  return names.flatMap((name) => rowsOfShardContent(fs.readFileSync(path.join(targetDir, name), "utf8")));
}

function applyOverlay(base: Row, shot: OverlayShot): { row: Row; changedFields: string[] } {
  const reference: Record<string, unknown> = { kind: "image", path: shot.mediaPath, imageWorkflowId: shot.imageWorkflowId };
  if (shot.imageWorkflowNodeId) reference.imageWorkflowNodeId = shot.imageWorkflowNodeId;
  const row: Row = { ...base, mediaRef: reference, imageWorkflowId: shot.imageWorkflowId, promptOverride: shot.promptOverride };
  if (shot.imageWorkflowNodeId) row.imageWorkflowNodeId = shot.imageWorkflowNodeId;
  else delete row.imageWorkflowNodeId;
  const frames = Array.isArray(row.keyframes) ? (row.keyframes as unknown[]) : [];
  if (frames.length && frames[0] && typeof frames[0] === "object") {
    frames[0] = { ...(frames[0] as Record<string, unknown>), mediaRef: { ...reference } };
    row.keyframes = frames;
  }
  const keys = new Set([...Object.keys(base), ...Object.keys(row)]);
  const changedFields = [...keys].filter((key) => stable(base[key]) !== stable(row[key])).sort();
  return { row, changedFields };
}

/** 让应用的规划器只算第一章分镜域:喂它一个只含这些行的迷你 state,取落在该域的产物。 */
function planChapterShards(rows: Row[], version: number): PlannedFile[] {
  const plan = planStudioWorkflowShards(JSON.stringify({ state: { storyboards: rows }, version }), { emitChapterIndex: true });
  return plan.files
    .filter((file) => file.name.startsWith(CHAPTER_STORYBOARDS_PREFIX))
    .map((file) => ({ name: file.name, content: file.content }));
}

function main(): void {
  const projectDir = path.resolve(requiredEnv("MYSTUDIO_PROJECT_DIR"));
  const projectId = requiredEnv("MYSTUDIO_PROJECT_ID");
  const overlayPath = requiredEnv("CH001_OVERLAY_JSON");
  const bakRowsPath = requiredEnv("CH001_BAK_ROWS_JSON");
  const mediaRoot = path.resolve(process.env.CH001_MEDIA_ROOT?.trim() || REAL_PROJECT_DIR);
  const apply = process.env.CH001_APPLY?.trim() === "1";
  const fullReadCheck = process.env.CH001_FULL_READ_CHECK?.trim() === "1";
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

  // 叠加层自检:每镜定稿图在盘、字节与盘点时相同。
  const overlay = readJson(overlayPath) as { shots: OverlayShot[] };
  const bakRows = readJson(bakRowsPath) as Record<string, Row>;
  if (overlay.shots.length !== EXPECTED_SHOTS) throw new Error(`叠加层不是 ${EXPECTED_SHOTS} 镜: ${overlay.shots.length}`);
  for (const shot of overlay.shots) {
    const disk = projectFileToDisk(shot.mediaPath, mediaRoot);
    if (!fs.existsSync(disk)) throw new Error(`S${shot.index} 定稿图不在盘上: ${disk}`);
    if (sha256(fs.readFileSync(disk)) !== shot.imageSha256) throw new Error(`S${shot.index} 定稿图字节与叠加层记录不同`);
  }

  // 只读清单和第一章分镜域的几片,不整库读。
  const manifestRawBefore = fs.readFileSync(manifestPath, "utf8");
  const manifestBefore = JSON.parse(manifestRawBefore) as Manifest;
  const version = typeof manifestBefore.version === "number" ? manifestBefore.version : 0;
  const chapterShardsBefore = manifestBefore.shards.filter((name) => name.startsWith(CHAPTER_STORYBOARDS_PREFIX));
  if (chapterShardsBefore.length === 0) throw new Error("清单里没有第一章的分镜分片(补件做了吗?)");
  const chapterShardHashBefore = new Map<string, string>();
  for (const name of chapterShardsBefore) {
    const target = path.join(targetDir, name);
    if (!fs.existsSync(target)) throw new Error(`清单登记的第一章分镜分片不在盘上: ${name}`);
    chapterShardHashBefore.set(name, sha256(fs.readFileSync(target, "utf8")));
  }
  const currentRows = readChapterRows(targetDir, chapterShardsBefore);
  if (currentRows.length !== EXPECTED_SHOTS) {
    throw new Error(`存盘里第一章的分镜行不是 ${EXPECTED_SHOTS} 行,而是 ${currentRows.length} 行(补件做了吗?)`);
  }
  const byIndex = new Map<number, Row>();
  for (const row of currentRows) {
    if (byIndex.has(row.index)) throw new Error(`第一章镜号重复: ${row.index}`);
    byIndex.set(row.index, row);
  }

  // 逐镜重建。
  const rebuilt = new Map<number, Row>();
  const shotReports: Report["shots"] = [];
  for (const shot of overlay.shots) {
    const current = byIndex.get(shot.index);
    if (!current) throw new Error(`存盘第一章缺第 ${shot.index} 镜`);
    const expectedId = `sb-${CHAPTER_ID}-${String(shot.index).padStart(3, "0")}`;
    if (current.id !== expectedId) throw new Error(`第 ${shot.index} 镜的 id 不是 ${expectedId}: ${current.id}`);
    const base = shot.base === "bak" ? bakRows[String(shot.index)] : current;
    if (!base) throw new Error(`S${shot.index} 的底版行缺失(base=${shot.base})`);
    if (base.id !== expectedId || base.index !== shot.index) throw new Error(`S${shot.index} 底版行身份不符`);
    const { row, changedFields } = applyOverlay(base, shot);
    rebuilt.set(shot.index, row);
    shotReports.push({
      index: shot.index, base: shot.base, nodeId: shot.imageWorkflowNodeId,
      promptLength: shot.promptOverride.length, changedFields,
    });
  }

  // 保险 3:交给应用规划器切这一域,并核对产物。
  const nextRows = [...rebuilt.keys()].sort((a, b) => a - b).map((index) => rebuilt.get(index)!);
  const planned = planChapterShards(nextRows, version);
  const plannedRows = planned.flatMap((file) => rowsOfShardContent(file.content));
  const plannedNames = new Set(planned.map((file) => file.name));
  const namesLegal = planned.every((file) => file.name.startsWith(CHAPTER_STORYBOARDS_PREFIX) && isSafeShardFileName(file.name));
  const shapeOk = planned.length >= 1 && planned.length <= 6 && plannedNames.size === planned.length;
  const rowsOk = plannedRows.length === EXPECTED_SHOTS
    && stable(plannedRows) === stable(nextRows);

  // 清单:原位替换——旧分片名第一次出现的位置换成新分片名,其余逐条不动。
  const firstOld = manifestBefore.shards.indexOf(chapterShardsBefore[0]!);
  const nextShards = [
    ...manifestBefore.shards.slice(0, firstOld),
    ...planned.map((file) => file.name),
    ...manifestBefore.shards.slice(firstOld).filter((name) => !chapterShardsBefore.includes(name)),
  ];
  const manifestNext: Manifest = { ...manifestBefore, shards: nextShards };
  const manifestRawNext = JSON.stringify(manifestNext, null, 2);
  const manifestOthersUnchanged = stable(nextShards.filter((name) => !name.startsWith(CHAPTER_STORYBOARDS_PREFIX)))
    === stable(manifestBefore.shards.filter((name) => !name.startsWith(CHAPTER_STORYBOARDS_PREFIX)));
  const chapterIndexUnchanged = stable(JSON.parse(manifestRawNext).chapterIndex) === stable(manifestBefore.chapterIndex);

  const report: Report = {
    mode: apply ? "apply" : "plan",
    projectDir, projectId, targetDir,
    appRunning: running.length > 0,
    shots: shotReports,
    store: { version, manifestShardsBefore: manifestBefore.shards.length, chapterShardsBefore },
    plan: {
      chapterShardsAfter: planned.map((file) => file.name),
      fileBytes: Object.fromEntries(planned.map((file) => [file.name, Buffer.byteLength(file.content, "utf8")])),
      totalRows: plannedRows.length,
      manifestOthersUnchanged,
      chapterIndexUnchanged,
    },
  };
  const emit = () => {
    const text = JSON.stringify(report, null, 1);
    if (reportPath) fs.writeFileSync(reportPath, text, "utf8");
    process.stdout.write(`${text}\n`);
  };
  if (!namesLegal || !shapeOk || !rowsOk || !manifestOthersUnchanged || !chapterIndexUnchanged) {
    emit();
    throw new Error(`中止不写:分片名合法=${namesLegal}; 片数与唯一性=${shapeOk}; 行数与逐字往返=${rowsOk}; 清单其余不变=${manifestOthersUnchanged}; 章节索引不变=${chapterIndexUnchanged}`);
  }
  if (!apply) {
    emit();
    process.stdout.write("[ch001-import] 计划模式,未写盘。\n");
    return;
  }

  // 保险 4:读完到写之前,清单与本章分片不许被别的东西动过。
  if (fs.readFileSync(manifestPath, "utf8") !== manifestRawBefore) throw new Error("读取之后存盘清单已变化,拒绝覆盖");
  for (const [name, hash] of chapterShardHashBefore) {
    if (sha256(fs.readFileSync(path.join(targetDir, name), "utf8")) !== hash) {
      throw new Error(`读取之后第一章分镜 ${name} 已变化,拒绝覆盖`);
    }
  }

  const written: string[] = [];
  for (const file of planned) {
    writeAtomic(path.join(targetDir, file.name), file.content);
    written.push(file.name);
  }
  writeAtomic(manifestPath, manifestRawNext);
  // 被取代的旧分片:清单已不登记,删掉(原件在暂存区与快照里都有)。
  const removed: string[] = [];
  for (const name of chapterShardsBefore) {
    if (plannedNames.has(name)) continue;
    const target = path.join(targetDir, name);
    if (fs.existsSync(target)) {
      fs.rmSync(target, { force: true });
      removed.push(name);
    }
  }

  // 保险 6:写完复核。
  const manifestAfter = readJson(manifestPath) as Manifest;
  const missing = manifestAfter.shards.filter((name) => !fs.existsSync(path.join(targetDir, name)));
  const staleLeft = chapterShardsBefore.filter((name) => !plannedNames.has(name) && fs.existsSync(path.join(targetDir, name)));
  const afterRows = readChapterRows(targetDir, manifestAfter.shards.filter((name) => name.startsWith(CHAPTER_STORYBOARDS_PREFIX)));
  let chapterVerified = afterRows.length === EXPECTED_SHOTS;
  for (const shot of overlay.shots) {
    const row = afterRows.find((item) => item.index === shot.index);
    const reference = row?.mediaRef as { path?: string; imageWorkflowId?: string } | undefined;
    if (!row || reference?.path !== shot.mediaPath || reference?.imageWorkflowId !== shot.imageWorkflowId
      || row.imageWorkflowId !== shot.imageWorkflowId || row.promptOverride !== shot.promptOverride) {
      chapterVerified = false;
    }
    if (shot.imageWorkflowNodeId && row?.imageWorkflowNodeId !== shot.imageWorkflowNodeId) chapterVerified = false;
  }
  const afterOthersSame = stable(manifestAfter.shards.filter((name) => !name.startsWith(CHAPTER_STORYBOARDS_PREFIX)))
    === stable(manifestBefore.shards.filter((name) => !name.startsWith(CHAPTER_STORYBOARDS_PREFIX)));
  let fullReadOk: boolean | undefined;
  if (fullReadCheck) {
    try {
      const whole = readStudioWorkflowStoreState(projectDir);
      const rows = whole ? ((whole.state as { storyboards?: Row[] }).storyboards ?? []) : [];
      const chapter = rows.filter((row) => row?.episodeId === CHAPTER_ID);
      fullReadOk = chapter.length === EXPECTED_SHOTS && stable(chapter) === stable(nextRows);
    } catch (error) {
      fullReadOk = false;
      process.stderr.write(`[ch001-import] 整库读取复核出错: ${error instanceof Error ? error.message : String(error)}\n`);
    }
  }
  const verified = missing.length === 0 && staleLeft.length === 0 && chapterVerified && afterOthersSame && fullReadOk !== false;
  report.applied = { written, removed, manifestShardsAfter: manifestAfter.shards.length, verified, fullReadOk };
  emit();
  if (!verified) {
    throw new Error(`写后复核失败: 登记缺失 ${missing.length}; 旧分片仍在 ${staleLeft.length}; 本章逐镜核对${chapterVerified ? "过" : "不过"}; 清单其余${afterOthersSame ? "未变" : "变了"}; 整库读取${fullReadOk === undefined ? "未做" : fullReadOk ? "过" : "不过"}`);
  }
  process.stdout.write(`[ch001-import] 写回完成并复核通过:新写 ${written.length} 片,移除旧分片 ${removed.length} 片,清单 ${manifestBefore.shards.length} → ${manifestAfter.shards.length}。\n`);
}

try {
  main();
} catch (error: unknown) {
  process.stderr.write(`[ch001-import] 失败: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
