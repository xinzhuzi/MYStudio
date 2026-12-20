/**
 * 三件套受控导入器(1129,任务 11-29-three-artifacts-ingest)的库。
 *
 * 命令行入口 three_artifacts_ingest_1129.ts 只做三件事:读环境变量与盘、调应用的路径解析、把能力注入这里。
 * 判断与写入阶段都在本文件,所以每道保险都能在系统临时目录里用测试证明(同目录 .test.ts)。
 *
 * 分三层:
 *   1. 纯函数(不碰盘):在驾判法、章号归一、只增并入、清单逐字节比对、规划产物核对、路径/真项目判定入参、
 *      快照说明校验、对账比对。
 *   2. 只认显式路径的小件:原子写、排它锁、快照在位核对、写前清单留底、撤回、真实路径解析。
 *   3. runIngest:整条流程。读盘、写盘、查在驾、切分都从 deps 进来,测试用临时目录和假函数替换。
 *
 * 本文件不导入应用的任何模块(应用侧能力由入口注入),也不含任何写死的真库路径操作。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// ---------- 常量 ----------

/** 真项目目录(道劫数据必存家)。只用来算「真存盘」的真实路径,本库不往里写任何东西。 */
export const REAL_PROJECT_DIR = "/Users/zhengbingjin/Project/IP/MA";
/** 快照根(用户裁定写死外接盘,不留可改参数;与 apps/build/scripts/store_snapshot_guard.py 同一处)。 */
export const DEFAULT_SNAPSHOT_ROOT = "/Volumes/郑冰津/MA/快照";
export const SNAPSHOT_META_NAME = "_meta.json";
/** 快照里存盘所在的子目录(守卫 snapshot 把整份存盘拷到这里)。 */
export const SNAPSHOT_STORE_DIR_NAME = "studio-workflow";
export const STORE_DIR_NAME = "studio-workflow";
/** 分片文件名里的域片段(chapters/<章>/<域>-NNN-<哈希>.json) */
export const AWD = "agent-work-data";
export const SB = "storyboards";
/** 分片正文 state 里的键(与文件名里的域片段拼写不同,别混用) */
export const DOMAIN_AWD = "agentWorkData";
export const DOMAIN_SB = "storyboards";
export const TS_BASE = 1794822000000;
/** 单批章数上限(按去重后的章数算)。 */
export const MAX_CHAPTERS_PER_BATCH = 200;
/** 章号上限:章目录名是四位数字,放不下更大的章号。 */
export const MAX_CHAPTER_NUMBER = 9999;
/** 每章入库时记哈希的四个源文件(W8)。 */
export const SOURCE_FILES = ["drama.md", "directorPlan.md", "sbt.md", "rows.json"] as const;
export type SourceFileName = (typeof SOURCE_FILES)[number];
/**
 * 排它锁的锁目录名(W2)。锁目录本身是固定名——两批不同标签的导入器才会被同一把锁挡住;
 * 取得后在里面写持有人文件,文件名带批次标签与进程号(INGEST_LOCK_HOLDER_PREFIX)。
 */
export const LOCK_DIR_NAME = "three-artifacts-ingest.lock";
export const LOCK_HOLDER_PREFIX = "held-by-";
/** 写前清单留底的文件名前缀(1220 评审意见 2;落在 <项目目录>/backups/store/ 下,与锁同一处)。 */
export const MANIFEST_BACKUP_PREFIX = "manifest-before-";

// ---------- 类型 ----------

export type Row = Record<string, unknown> & { id: string; index: number; episodeId?: string };
export interface Manifest { layout?: string; shards: string[]; chapterIndex?: unknown; activeChapterId?: unknown; version?: number; [key: string]: unknown }
export interface PlannedFile { name: string; content: string }
export interface WorkItem { id: string; key: string; episodeId: string; data: string; sourceId: string; revision: number; createdAt: number; updatedAt: number }
/** writeAtomicSync 用到的盘操作;默认是 node:fs,测试可换成带记录的实现。 */
export interface AtomicWriteIo {
  mkdirSync(dir: string, options: { recursive: true }): string | undefined;
  openSync(file: string, flags: "w"): number;
  /** data 给 Buffer 时原样写字节(写前清单留底用),encoding 不起作用 */
  writeFileSync(file: number, data: string | Buffer, encoding: "utf8"): void;
  fsyncSync(fd: number): void;
  closeSync(fd: number): void;
  renameSync(from: string, to: string): void;
  existsSync(file: string): boolean;
  rmSync(file: string, options: { force: true }): void;
}

export interface SnapshotCheck {
  ok: boolean;
  /** 不过的原因(ok 时为空串) */
  reason: string;
  snapshotRoot: string;
  /** 现有那一份快照的目录(没找到时为空串) */
  snapshotDir: string;
  /** _meta.json 的 verified(读不到为 null) */
  verified: boolean | null;
  /** _meta.json 记的清单哈希(读不到为 null) */
  snapshotManifestSha256: string | null;
  /** 现行清单的哈希 */
  currentManifestSha256: string;
}

export interface ReportChapter {
  n: number; id: string; rows: number; awdShard: string; sbShards: string[];
  /** 入库时四个源文件的 SHA-256(原始字节)。1220 新增;旧报告没有。 */
  sourceSha256?: Record<SourceFileName, string>;
}

export type WritePhase = "planned" | "verified" | "aborted" | "failed";

/** 写前清单留底(1220 新增):换清单之前落在 <项目目录>/backups/store/ 下,内容是写前清单的原始字节。 */
export interface ManifestBackupInfo {
  path: string;
  /** 写前清单原始字节的 SHA-256 */
  sha256: string;
  bytes: number;
  /** 清单没换就中止时,本次建的留底随撤回一并删掉 */
  removed?: boolean;
}

/**
 * 清单换上之后出错的现场与回退办法(1220 新增):导入器到这一步不再动存盘(任务档硬约束 7:真存盘不自动回滚),
 * 由人按 steps 回退;报告与错误消息里都写全,免得到时候再去翻代码。
 */
export interface IngestRecovery {
  /** 存盘清单此刻登记的分片数(清单读不出时为 null) */
  manifestShardsNow: number | null;
  /** 写前清单登记的分片数 */
  manifestShardsBefore: number;
  /** 本次新写到盘上的分片(相对存盘目录;含重写的复用件) */
  written: string[];
  reused: string[];
  targetDir: string;
  /** 写前清单留底;没留成为空串 */
  manifestBackupPath: string;
  manifestBackupSha256: string;
  /** 写前快照目录(真项目才有;演练目录为空串) */
  snapshotDir: string;
  /** 回退步骤 */
  steps: string[];
}

export interface Report {
  mode: "plan" | "apply";
  batchLabel: string;
  projectDir: string;
  projectId: string;
  targetDir: string;
  isRealProject: boolean;
  appRunning: boolean;
  requested: number;
  skippedAlreadyInStore: string[];
  chapters: ReportChapter[];
  store: { version: number; manifestShardsBefore: number; manifestBytesBefore: number; manifestSha256Before: string };
  plan: {
    newShards: string[];
    totalNewShards: number;
    totalBytes: number;
    manifestOthersUnchanged: boolean;
    chapterIndexUnchanged: boolean;
    activeChapterUnchanged: boolean;
    versionUnchanged: boolean;
    manifestShardsAfter: number;
  };
  applied?: {
    /** 本次新写到盘上的分片名(盘上已有且逐字节相同、没有重写的不算,见 reused;换清单之前发现复用件不在了而重写的算,见 rewritten) */
    written: string[];
    manifestShardsAfter: number;
    verified: boolean;
    fullReadOk?: boolean;
    chaptersVerified: number;
    reused?: string[];
    /** 原打算复用、换清单之前再核时已不在盘上、本次重写的分片(也在 written 里) */
    rewritten?: string[];
    /** 清单换上之前中止时,已从盘上撤掉的分片名 */
    rolledBack?: string[];
  };
  // ---- 1220 新增字段(只增不改;旧报告没有) ----
  /** 请求里的原始条数(去重前) */
  requestedBeforeDedupe?: number;
  /** 实写走到哪一步:planned=开写前报告已落盘;verified=写完复核过;aborted=清单换上之前中止(存盘回到写前);failed=清单换上之后出错 */
  writePhase?: WritePhase;
  /** 实写阶段各道保险的核对结果(取到锁之后才有) */
  guards?: ApplyGuards;
  /** 中止或失败的原因(成功时没有) */
  failure?: string;
  /** 写前清单留底(实写才有;清单没换就中止时带 removed) */
  manifestBackup?: ManifestBackupInfo;
  /** 清单换上之后出错时的现场与回退办法(只在 writePhase=failed 时有) */
  recovery?: IngestRecovery;
}

export interface ApplyGuards {
  appRunningRechecks: Array<{ at: "before-first-shard" | "before-manifest-swap"; blocked: boolean; hits: string[] }>;
  lock: { dir: string; holderFile: string; released: boolean };
  manifestRecheck?: { unchanged: boolean; sha256AtStart: string; sha256Now: string };
  snapshot?: SnapshotCheck;
  /** 换清单之前对写前快照的第二次核对(真项目才有) */
  snapshotRecheck?: SnapshotCheck;
  /** 换清单之前对复用件的再核:查了几片、几片不在了(已重写)、几片被改了(中止) */
  reusedRecheck?: { checked: number; missing: string[]; changed: string[] };
}

export interface IngestDeps {
  projectDir: string;
  projectId: string;
  /** 存盘目录(入口按应用同一套路径解析算出,并已过 checkStoreDir) */
  targetDir: string;
  /** 入口按真实路径判定(resolveIsRealProject) */
  isRealProject: boolean;
  stagingRoot: string;
  /** 章号列表(JSON 数组或 gap 文件的 gap) */
  requestedRaw: unknown;
  batchLabel: string;
  apply: boolean;
  fullReadCheck: boolean;
  /** 报告落盘路径;"" = 不落报告(实写时必须有) */
  reportPath: string;
  snapshotRoot: string;
  /** 查应用是否在驾,返回命中的进程行;每次调用都现查 */
  checkAppRunning: () => string[];
  /** 应用的规划器(只喂差集章的两个域) */
  planShards: (awd: WorkItem[], rows: Row[], version: number) => PlannedFile[];
  isSafeShardName: (name: string) => boolean;
  /** 应用的整库读取接口(INGEST_FULL_READ_CHECK) */
  readWholeStore?: () => { agentWorkData: unknown[]; storyboards: unknown[] } | null;
  /**
   * 只给测试用的钩子:清单换上之后、写后复核之前调用一次(入口不传)。
   * 用来在这段窗口里把盘上弄坏,证明复核的三个条件各自真的在起作用。它抛错就按「清单换上之后出错」处理。
   */
  afterManifestSwap?: () => void;
  log?: (text: string) => void;
  now?: () => Date;
}

// ---------- 小工具 ----------

function stable(value: unknown): string {
  return JSON.stringify(value);
}

/** 键按字典序排好再序列化:不受对象键顺序影响,用来比「逐字相同」。 */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function recordString(item: unknown, field: string): string | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const value = (item as Record<string, unknown>)[field];
  return typeof value === "string" ? value : null;
}

export function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function tryRealpath(target: string): string | null {
  try {
    return fs.realpathSync(target);
  } catch {
    return null;
  }
}

// ---------- I2 在驾判法(纯函数) ----------

/**
 * 命令行里出现这些片段就算应用在驾:装机版(漫影工作室.app)、旧名包(MYStudio.app)、
 * 开发实例(pnpm dev / vite 起的 node_modules/electron/dist/Electron.app)。不分大小写——只会多拦,不会漏拦。
 */
export const APP_PROCESS_MARKS: readonly string[] = [
  "漫影工作室.app/Contents/MacOS",
  "MYStudio.app/Contents/MacOS",
  "electron/dist/Electron.app/Contents/MacOS/Electron",
];
/**
 * 排除词:命令文本里带着上面路径、但不是应用本身的行(检索命令、agent 外壳行)。
 * 与 apps/build/scripts/store_snapshot_guard.py 的 app_running 逐词相同,测试逐词比对,不许再漂移。
 * 注意本机 zcode 外壳行是 `/bin/zsh -c …shell-snapshots…`(zsh 前是斜杠),靠的是 shell-snapshots 这个词。
 */
export const APP_PROCESS_EXCLUDE_WORDS: readonly string[] = [" zsh -c", " bash -c", "ps -axo", "pgrep", "shell-snapshots", "grep "];

/** 从 `ps -axo pid=,command=` 的输出里挑出应用进程行(每行截到 140 字符)。 */
export function findAppProcesses(psOutput: string): string[] {
  const marks = APP_PROCESS_MARKS.map((mark) => mark.toLowerCase());
  const hits: string[] = [];
  for (const line of psOutput.split("\n")) {
    const lower = line.toLowerCase();
    if (!marks.some((mark) => lower.includes(mark))) continue;
    if (APP_PROCESS_EXCLUDE_WORDS.some((word) => lower.includes(word))) continue;
    hits.push(line.trim().slice(0, 140));
  }
  return hits;
}

/** 入口用的在驾探针:每次调用都重新跑一次 ps,不缓存(写第一片之前、换清单之前要的是当下的结果)。 */
export function makeAppRunningChecker(runPs: () => string): () => string[] {
  return () => findAppProcesses(runPs());
}

// ---------- I5 章号(纯函数) ----------

/**
 * 章号补足四位的规则:章号 n 是 1–9999 的整数;章目录与 episodeId 写作 `chapter-` 加四位数字,
 * 不足四位在左边补 0(第 7 章 → chapter-0007,第 1558 章 → chapter-1558,第 9999 章 → chapter-9999)。
 * 超过 9999 的章号四位放不下(规划器产物落在 chapter-NNNNN 目录,本导入器的产物核对也对不上),
 * 所以在 normalizeChapterList 里直接拒绝,不会走到补位这一步。
 */
export function chapterIdOf(n: number): string {
  return `chapter-${String(n).padStart(4, "0")}`;
}

/** staging 的卷目录:与量产工位的分卷一致。 */
export function volOf(n: number): number {
  if (n <= 1723) return 4;
  if (n <= 2142) return 5;
  if (n <= 2546) return 6;
  if (n <= 2953) return 7;
  if (n <= 3354) return 8;
  if (n <= 3740) return 9;
  return 10;
}

/**
 * 章号列表归一:必须是数字数组;每项是 1–9999 的整数;去重;升序;去重后非空且不超过单批上限。
 * 去重放在上限之前——重复章号以前会让同一章被拼进两遍(条目翻倍),现在既不会翻倍也不占上限名额。
 */
export function normalizeChapterList(raw: unknown): number[] {
  if (!Array.isArray(raw)) throw new Error("章号列表必须是数字数组(JSON 数组,如 [1558,1559])");
  const bad = raw.filter((x) => typeof x !== "number" || !Number.isInteger(x) || (x as number) <= 0 || (x as number) > MAX_CHAPTER_NUMBER);
  if (bad.length > 0) {
    throw new Error(`章号必须是 1–${MAX_CHAPTER_NUMBER} 的整数,不合法的有:${bad.slice(0, 5).map((x) => JSON.stringify(x)).join(",")}${bad.length > 5 ? "…" : ""}`);
  }
  const unique = Array.from(new Set(raw as number[])).sort((a, b) => a - b);
  if (unique.length === 0) throw new Error("待导入章列表为空");
  if (unique.length > MAX_CHAPTERS_PER_BATCH) throw new Error(`单批不得超过 ${MAX_CHAPTERS_PER_BATCH} 章(去重后 ${unique.length});请分批`);
  return unique;
}

// ---------- 数据模型(纯函数) ----------

/** 一章的三条 agentWorkData(已装机章 chapter-1500 开箱实证的数据模型)。 */
export function buildChapterWorkItems(n: number, texts: { drama: string; directorPlan: string; sbt: string }): WorkItem[] {
  const ch = chapterIdOf(n);
  const ts = TS_BASE + n * 1000;
  return [
    { id: `work-${ts}-ep${n}v1`, key: "scriptDraft", episodeId: ch, data: texts.drama, sourceId: ch, revision: 1, createdAt: ts, updatedAt: ts },
    { id: `work-${ts + 600}-ep${n}dp1`, key: "directorPlan", episodeId: ch, data: texts.directorPlan, sourceId: ch, revision: 1, createdAt: ts + 600, updatedAt: ts + 600 },
    { id: `work-${ts + 1200}-ep${n}sbt1`, key: "storyboardTable", episodeId: ch, data: texts.sbt, sourceId: ch, revision: 1, createdAt: ts + 1200, updatedAt: ts + 1200 },
  ];
}

/** 从分片正文里取出域数组(分片 = {"state":{"<域>":[...]},"version":N})。 */
export function itemsOfShardContent(content: string, domain: string): unknown[] {
  const parsed = JSON.parse(content) as { state?: Record<string, unknown> };
  const value = parsed.state?.[domain];
  return Array.isArray(value) ? value : [];
}

export interface ManifestMerge {
  next: Manifest;
  rawNext: string;
  othersUnchanged: boolean;
  chapterIndexUnchanged: boolean;
  activeChapterUnchanged: boolean;
  versionUnchanged: boolean;
}

/**
 * 只增并入:新片名接在清单末尾,原有条目逐条不动,其余键原样保留。
 * 新片名已在清单里、或自己有重复,都拒绝——同一片登记两次会让应用读回重复条目。
 * 四个「不变」是对序列化之后的清单再读回来比的,不是比内存对象。
 */
export function mergeManifestAddOnly(before: Manifest, newNames: string[]): ManifestMerge {
  if (!Array.isArray(before.shards)) throw new Error("清单没有 shards 数组,拒绝并入");
  if (new Set(newNames).size !== newNames.length) throw new Error(`新增的分片名里有重复,拒绝并入:${newNames.slice(0, 3).join(",")}`);
  const existing = new Set(before.shards);
  const clash = newNames.filter((name) => existing.has(name));
  if (clash.length > 0) throw new Error(`新增的分片名已在清单里(只增并入拒绝重复登记):${clash.slice(0, 3).join(",")}`);
  const next: Manifest = { ...before, shards: [...before.shards, ...newNames] };
  const rawNext = JSON.stringify(next, null, 2);
  const back = JSON.parse(rawNext) as Manifest;
  return {
    next,
    rawNext,
    othersUnchanged: back.shards.length === before.shards.length + newNames.length && stable(back.shards.slice(0, before.shards.length)) === stable(before.shards),
    chapterIndexUnchanged: canonical(back.chapterIndex) === canonical(before.chapterIndex),
    activeChapterUnchanged: canonical(back.activeChapterId) === canonical(before.activeChapterId),
    versionUnchanged: back.version === before.version,
  };
}

/** 清单逐字节比对。拿字符串比会漏掉「解码后相同、字节不同」的变化,所以这里只认字节。 */
export function manifestUnchanged(before: Buffer, now: Buffer): boolean {
  return Buffer.isBuffer(before) && Buffer.isBuffer(now) && before.equals(now);
}

export interface PlannedShardsCheck {
  ok: boolean;
  reason: string;
}

/**
 * 保险 3:规划器产物必须全部落在本批章的 chapters/<ch>/(agent-work-data|storyboards)- 之内、名唯一、不撞现有名、
 * 条目原样往返(给了 fed 时逐条相同)、每章两域都有片。
 */
export function checkPlannedShards(input: {
  planned: PlannedFile[];
  importChapters: string[];
  existingNames: ReadonlySet<string>;
  isSafeShardName: (name: string) => boolean;
  fed?: { agentWorkData: unknown[]; storyboards: unknown[] };
}): PlannedShardsCheck {
  const { planned, importChapters, existingNames, isSafeShardName } = input;
  const importSet = new Set(importChapters);
  const namesLegal = planned.every((file) => {
    const match = /^chapters\/(chapter-\d{4})\/(agent-work-data|storyboards)-\d{3}-[0-9a-f]+\.json$/.exec(file.name);
    return !!match && importSet.has(match[1]!) && isSafeShardName(file.name);
  });
  const dupWithExisting = planned.filter((file) => existingNames.has(file.name)).map((file) => file.name);
  const nameUniq = new Set(planned.map((file) => file.name)).size === planned.length;
  const plannedAwd = planned.filter((file) => file.name.includes(`/${AWD}-`)).flatMap((file) => itemsOfShardContent(file.content, DOMAIN_AWD));
  const plannedSb = planned.filter((file) => file.name.includes(`/${SB}-`)).flatMap((file) => itemsOfShardContent(file.content, DOMAIN_SB));
  const roundTripAwd = input.fed ? canonical(plannedAwd) === canonical(input.fed.agentWorkData) : plannedAwd.length > 0;
  const roundTripSb = input.fed ? canonical(plannedSb) === canonical(input.fed.storyboards) : plannedSb.length > 0;
  const perChapterOk = importChapters.every((ch) =>
    planned.some((file) => file.name.startsWith(`chapters/${ch}/${AWD}-`)) && planned.some((file) => file.name.startsWith(`chapters/${ch}/${SB}-`)));
  const ok = namesLegal && nameUniq && dupWithExisting.length === 0 && roundTripAwd && roundTripSb && perChapterOk;
  return {
    ok,
    reason: ok ? "" : `产物域合法=${namesLegal}; 名唯一=${nameUniq}; 撞现有名=${dupWithExisting.length}(${dupWithExisting.slice(0, 3).join(",")}); awd逐字往返=${roundTripAwd}(${plannedAwd.length}); sb逐字往返=${roundTripSb}(${plannedSb.length}); 每章两域齐=${perChapterOk}`,
  };
}

// ---------- I1 真实路径 ----------

export interface StoreDirCheck { ok: boolean; realTarget: string; realExpected: string; reason: string }

/**
 * 保险 2:按应用同一套路径解析算出的存盘目录,真实路径必须等于 <项目目录>/store/studio-workflow 的真实路径。
 * 两边都走 realpath:应用解析经过了符号链接不会误中止;指定目录被换成通往别处的链接会被拦下。
 */
export function checkStoreDir(input: { targetDir: string; expectedDir: string }): StoreDirCheck {
  const realTarget = tryRealpath(input.targetDir);
  if (realTarget === null) return { ok: false, realTarget: "", realExpected: "", reason: `存盘目录不存在: ${input.targetDir}` };
  const realExpected = tryRealpath(input.expectedDir);
  if (realExpected === null) return { ok: false, realTarget, realExpected: "", reason: `指定的存盘目录不存在: ${input.expectedDir}` };
  if (realTarget !== realExpected) {
    return { ok: false, realTarget, realExpected, reason: `应用的路径解析会把存盘定到 ${realTarget},而不是指定的 ${realExpected}。` };
  }
  return { ok: true, realTarget, realExpected, reason: "" };
}

/**
 * 真项目判定(I1):看要写的存盘目录,真实路径是不是真库的那一个。
 * 项目目录是通往真库的符号链接、或克隆夹里只有存盘是指向真库的链接,都算真项目——写进去的就是用户的在用数据。
 */
export function resolveIsRealProject(input: { targetDir: string; realProjectDir: string }): boolean {
  const realStore = path.join(input.realProjectDir, "store", STORE_DIR_NAME);
  if (!fs.existsSync(realStore)) return false;
  const realTarget = tryRealpath(input.targetDir);
  const realStorePath = tryRealpath(realStore);
  return realTarget !== null && realTarget === realStorePath;
}

/** 报告路径是否落在存盘目录内(按写出来的路径和真实路径各查一遍;存盘里只许本工具写分片与清单)。 */
export function reportPathInsideStore(input: { reportPath: string; storeDir: string }): boolean {
  const report = path.resolve(input.reportPath);
  const storeCandidates = new Set<string>([path.resolve(input.storeDir)]);
  const realStore = tryRealpath(input.storeDir);
  if (realStore !== null) storeCandidates.add(realStore);
  const realParent = tryRealpath(path.dirname(report)) ?? path.dirname(report);
  for (const store of storeCandidates) {
    if (report === store || report.startsWith(`${store}${path.sep}`)) return true;
    if (realParent === store || realParent.startsWith(`${store}${path.sep}`)) return true;
  }
  return false;
}

// ---------- W3 写前快照 ----------

export interface SnapshotMetaCheck { ok: boolean; reason?: string }

/** 校验快照说明:verified 必须是布尔真,manifestSha256 必须等于现行清单的 SHA-256。 */
export function verifySnapshotMeta(meta: unknown, expectedManifestSha256: string): SnapshotMetaCheck {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return { ok: false, reason: "快照 _meta.json 不是对象" };
  const record = meta as Record<string, unknown>;
  if (record.verified !== true) return { ok: false, reason: `快照 _meta.json 的 verified 不是 true(实际 ${JSON.stringify(record.verified)}),这份快照没过逐文件校验` };
  const recorded = typeof record.manifestSha256 === "string" ? record.manifestSha256.trim().toLowerCase() : "";
  if (!/^[0-9a-f]{64}$/.test(recorded)) return { ok: false, reason: "快照 _meta.json 的 manifestSha256 缺失或不是 64 位十六进制" };
  const expected = expectedManifestSha256.trim().toLowerCase();
  if (recorded !== expected) {
    return { ok: false, reason: `快照记的清单哈希 ${recorded} 与现行清单 ${expected} 不同(快照过期,或清单在快照之后被改过;请先重做快照)` };
  }
  return { ok: true };
}

/**
 * 写前快照在位核对(W3;规范第六节「外接盘不在=不许写存盘」):
 *   快照根在 → 现有那一份快照(名字最靠后的可见目录,与守卫 existing_snapshots 同口径)→ _meta.json 过 verifySnapshotMeta
 *   → 快照里的 studio-workflow/manifest.json 确在,且哈希等于说明里记的。
 * 只读。任何一步不过都返回 ok=false 与原因,交调用方中止。
 */
export function checkSnapshotInPlace(input: { snapshotRoot: string; manifestSha256: string }): SnapshotCheck {
  const current = input.manifestSha256.trim().toLowerCase();
  const base = { snapshotRoot: input.snapshotRoot, snapshotDir: "", verified: null, snapshotManifestSha256: null, currentManifestSha256: current };
  const fail = (reason: string, extra: Partial<SnapshotCheck> = {}): SnapshotCheck => ({ ...base, ok: false, reason, ...extra });
  let rootStat: fs.Stats;
  try {
    rootStat = fs.statSync(input.snapshotRoot);
  } catch {
    return fail(`快照根目录不在(外接盘没挂上,或目录不存在):${input.snapshotRoot}`);
  }
  if (!rootStat.isDirectory()) return fail(`快照根不是目录:${input.snapshotRoot}`);
  let entries: string[];
  try {
    entries = fs.readdirSync(input.snapshotRoot).filter((name) => !name.startsWith(".")).sort();
  } catch (error) {
    return fail(`快照根读不了:${errorText(error)}`);
  }
  const snapshotDirs = entries.filter((name) => {
    try {
      return fs.statSync(path.join(input.snapshotRoot, name)).isDirectory();
    } catch {
      return false;
    }
  });
  if (snapshotDirs.length === 0) return fail(`快照根下没有快照目录:${input.snapshotRoot}`);
  const snapshotDir = path.join(input.snapshotRoot, snapshotDirs[snapshotDirs.length - 1]!);
  const metaPath = path.join(snapshotDir, SNAPSHOT_META_NAME);
  let meta: unknown;
  try {
    meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as unknown;
  } catch (error) {
    return fail(`快照的 _meta.json 读不了(${metaPath}):${errorText(error)}`, { snapshotDir });
  }
  const record = meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Record<string, unknown>) : null;
  const recorded = typeof record?.manifestSha256 === "string" ? record.manifestSha256.toLowerCase() : null;
  const metaCheck = verifySnapshotMeta(meta, current);
  if (!metaCheck.ok) return fail(`现有快照过不了校验:${metaCheck.reason}`, { snapshotDir, verified: record?.verified === true, snapshotManifestSha256: recorded });
  const snapshotManifestPath = path.join(snapshotDir, SNAPSHOT_STORE_DIR_NAME, "manifest.json");
  let snapshotManifestSha: string;
  try {
    snapshotManifestSha = sha256Hex(fs.readFileSync(snapshotManifestPath));
  } catch {
    return fail(`快照里的清单不在(${snapshotManifestPath}),这份快照回退不了`, { snapshotDir, verified: true, snapshotManifestSha256: recorded });
  }
  if (snapshotManifestSha !== recorded) {
    return fail(`快照里的清单与 _meta.json 记的哈希不符(${snapshotManifestSha} ≠ ${recorded})`, { snapshotDir, verified: true, snapshotManifestSha256: recorded });
  }
  return { ...base, ok: true, reason: "", snapshotDir, verified: true, snapshotManifestSha256: recorded };
}

// ---------- W2 排它锁 ----------

export class IngestLockHeldError extends Error {
  constructor(message: string, readonly lockDir: string) {
    super(message);
    this.name = "IngestLockHeldError";
  }
}

export interface IngestLock {
  /** 锁目录;它在盘上就表示「有导入器在写」 */
  dir: string;
  /** 持有人文件;文件名带批次标签与进程号 */
  holderFile: string;
  /** 释放:删持有人文件、删锁目录、收走本次顺手建出来的空上级目录。不抛错,结果如实返回。 */
  release(): { ok: boolean; problems: string[] };
}

/** 锁目录:<项目目录>/backups/store/three-artifacts-ingest.lock(固定名,不随批次标签变)。 */
export function ingestLockDir(projectDir: string): string {
  return path.join(projectDir, "backups", "store", LOCK_DIR_NAME);
}

/** 批次标签进出文件名之前的清洗:路径字符与空白换成下划线,长于 64 字符截断,空的记为 unlabeled(锁的持有人文件与写前清单留底共用)。 */
export function sanitizeBatchLabel(batchLabel: string): string {
  return batchLabel.trim().replace(/[^\p{Script=Han}A-Za-z0-9._-]/gu, "_").slice(0, 64) || "unlabeled";
}

/** 持有人文件名:held-by-<批次标签>-pid<进程号>.json。 */
export function ingestLockHolderName(batchLabel: string, pid: number): string {
  return `${LOCK_HOLDER_PREFIX}${sanitizeBatchLabel(batchLabel)}-pid${pid}.json`;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** 把占着锁的那一位说清楚:是哪个批次、哪个进程、什么时候起的、现在还在不在。 */
function describeLockHolder(lockDir: string): string {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(lockDir);
  } catch {
    return `${lockDir}(刚被释放)`;
  }
  if (!stat.isDirectory()) {
    let head = "";
    try {
      head = fs.readFileSync(lockDir, "utf8").slice(0, 120);
    } catch {
      head = "";
    }
    return `${lockDir}(是一个同名文件,不是本导入器写的锁目录${head ? `;内容开头:${JSON.stringify(head)}` : ""})`;
  }
  let holders: string[];
  try {
    holders = fs.readdirSync(lockDir).filter((name) => name.startsWith(LOCK_HOLDER_PREFIX)).sort();
  } catch {
    holders = [];
  }
  if (holders.length === 0) return `${lockDir}(锁目录里没有持有人文件:取锁中途中断残留,或别的工具占位)`;
  return holders
    .map((name) => {
      let info: { batchLabel?: unknown; pid?: unknown; startedAt?: unknown } | null = null;
      try {
        info = JSON.parse(fs.readFileSync(path.join(lockDir, name), "utf8")) as { batchLabel?: unknown; pid?: unknown; startedAt?: unknown };
      } catch {
        info = null;
      }
      const pid = typeof info?.pid === "number" ? info.pid : null;
      const label = typeof info?.batchLabel === "string" ? info.batchLabel : "(标签读不出)";
      const started = typeof info?.startedAt === "string" ? info.startedAt : "(开始时间读不出)";
      const alive = pid === null ? "进程号读不出" : isProcessAlive(pid) ? "该进程仍在运行" : "该进程已结束(多半是中断残留)";
      return `${path.join(lockDir, name)}:批次 ${label}、进程号 ${pid ?? "?"}、开始于 ${started};${alive}`;
    })
    .join(";");
}

/**
 * 取排它锁(W2):用「独占建目录」取得——锁目录路径上已经有东西(目录、文件、链接)一律失败。
 * 固定锁目录名保证不同批次的导入器互斥;批次标签写进锁目录里的持有人文件名与内容。
 * 被占时抛 IngestLockHeldError,说明被哪个批次占着。锁目录在 backups/store/ 下,不在存盘里,应用清孤儿扫不到。
 */
export function acquireIngestLock(input: { projectDir: string; batchLabel: string; pid?: number; now?: () => Date }): IngestLock {
  const pid = input.pid ?? process.pid;
  const startedAt = (input.now ?? (() => new Date()))().toISOString();
  const lockDir = ingestLockDir(input.projectDir);
  const createdParents: string[] = [];
  const dropCreatedParents = (): void => {
    for (const dir of createdParents.splice(0).reverse()) {
      try {
        fs.rmdirSync(dir);
      } catch {
        // 非空就留着(别的批次也在用)
      }
    }
  };
  for (const parent of [path.join(input.projectDir, "backups"), path.join(input.projectDir, "backups", "store")]) {
    if (fs.existsSync(parent)) continue;
    fs.mkdirSync(parent, { recursive: true });
    createdParents.push(parent);
  }
  try {
    fs.mkdirSync(lockDir);
  } catch (error) {
    dropCreatedParents();
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new IngestLockHeldError(`排它锁被占,中止:${describeLockHolder(lockDir)}。等它结束再跑;确认是中断残留后,人工删除 ${lockDir} 再重跑。`, lockDir);
    }
    throw error;
  }
  const holderFile = path.join(lockDir, ingestLockHolderName(input.batchLabel, pid));
  try {
    fs.writeFileSync(holderFile, JSON.stringify({ tool: "three_artifacts_ingest_1129", batchLabel: input.batchLabel, pid, startedAt, hostname: os.hostname() }, null, 1), { flag: "wx" });
  } catch (error) {
    try {
      fs.rmdirSync(lockDir);
    } catch {
      // 留给下一次取锁时报出来
    }
    dropCreatedParents();
    throw error;
  }
  return {
    dir: lockDir,
    holderFile,
    release(): { ok: boolean; problems: string[] } {
      const problems: string[] = [];
      try {
        fs.rmSync(holderFile, { force: true });
      } catch (error) {
        problems.push(`持有人文件没删掉:${errorText(error)}`);
      }
      try {
        fs.rmdirSync(lockDir);
      } catch (error) {
        problems.push(`锁目录没删掉:${errorText(error)}`);
      }
      dropCreatedParents();
      return { ok: problems.length === 0, problems };
    },
  };
}

// ---------- I4 原子写、撤回 ----------

/**
 * 原子写:写临时文件 → fsync(内容确实落盘) → 改名到位。任何一步出错都不留临时文件,目标文件保持原样。
 * content 给 Buffer 时原样写字节(写前清单留底要的是原始字节,不经解码再编码)。
 */
export function writeAtomicSync(target: string, content: string | Buffer, io: AtomicWriteIo = fs): void {
  io.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.tmp-ingest-${process.pid}`;
  let fd: number | null = null;
  try {
    fd = io.openSync(temp, "w");
    io.writeFileSync(fd, content, "utf8");
    io.fsyncSync(fd);
    io.closeSync(fd);
    fd = null;
    io.renameSync(temp, target);
  } finally {
    if (fd !== null) {
      try {
        io.closeSync(fd);
      } catch {
        // 关不上就算了,进程随后会退出
      }
    }
    if (io.existsSync(temp)) io.rmSync(temp, { force: true });
  }
}

/**
 * 写前清单留底的文件名:manifest-before-<批次标签>-<时间>-<清单哈希前 12 位>.json。
 * 清单哈希进了名字:同名的必是同一份清单(重跑同一批时沿用,不重写),不同的清单永不撞名,所以留底之间永远不会互相覆盖。
 */
export function manifestBackupName(batchLabel: string, startedAt: Date, manifestSha256: string): string {
  const stamp = startedAt.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return `${MANIFEST_BACKUP_PREFIX}${sanitizeBatchLabel(batchLabel)}-${stamp}-${manifestSha256.trim().toLowerCase().slice(0, 12)}.json`;
}

/**
 * 写前清单留底(1220 评审意见 2):把写前清单的原始字节原子落到 <项目目录>/backups/store/ 下(存盘之外,应用的清孤儿扫不到)。
 * 那个路径上已有同名文件时不覆盖:名字里带清单哈希,同名的本该是同一份清单——逐字节相同就沿用,不同就中止交人看。
 * 写完读回核对一遍,才说留底在了;读回对不上就把这次写的删掉、中止(不敢带着一份对不上的留底去换清单)。
 * io 只为测试能模拟「写坏」而开(默认 node:fs);读回核对读的是盘上的真实内容。
 */
export function keepManifestBackup(
  input: { projectDir: string; batchLabel: string; startedAt: Date; manifestBytes: Buffer },
  io: AtomicWriteIo = fs,
): { info: ManifestBackupInfo; created: boolean } {
  const digest = sha256Hex(input.manifestBytes);
  const target = path.join(input.projectDir, "backups", "store", manifestBackupName(input.batchLabel, input.startedAt, digest));
  const info: ManifestBackupInfo = { path: target, sha256: digest, bytes: input.manifestBytes.length };
  if (fs.existsSync(target)) {
    let same = false;
    try {
      same = fs.readFileSync(target).equals(input.manifestBytes);
    } catch {
      same = false;
    }
    if (!same) throw new Error(`中止不写:写前清单留底 ${target} 已存在,但内容不是这份写前清单;不覆盖任何已有文件,请人工核对、移走它再重跑`);
    return { info, created: false };
  }
  writeAtomicSync(target, input.manifestBytes, io);
  let back: Buffer | null = null;
  try {
    back = fs.readFileSync(target);
  } catch {
    back = null;
  }
  if (back === null || !back.equals(input.manifestBytes)) {
    let cleaned = true;
    try {
      fs.rmSync(target, { force: true });
    } catch {
      cleaned = false;
    }
    throw new Error(`中止不写:写前清单留底写好之后读回与写前清单不同(${target}${cleaned ? ",已删掉" : ",没删掉,请人工处理"}),不敢带着它去换清单`);
  }
  return { info, created: true };
}

/** 写前核对:规划产物在盘上是否已有同名文件。有且逐字节相同 → 可复用(不重写);有但不同 → 冲突,调用方中止。 */
export function inspectPlannedTargets(targetDir: string, planned: PlannedFile[]): { reusable: Set<string>; conflicts: string[] } {
  const reusable = new Set<string>();
  const conflicts: string[] = [];
  for (const file of planned) {
    const full = path.join(targetDir, file.name);
    if (!fs.existsSync(full)) continue;
    let same = false;
    try {
      same = fs.readFileSync(full).equals(Buffer.from(file.content, "utf8"));
    } catch {
      same = false;
    }
    if (same) reusable.add(file.name);
    else conflicts.push(file.name);
  }
  return { reusable, conflicts };
}

/** 这次写盘会新建哪些章目录(写之前查,撤回时好收走)。 */
export function chapterDirsToCreate(targetDir: string, files: PlannedFile[]): string[] {
  const dirs: string[] = [];
  for (const file of files) {
    const dir = path.dirname(path.join(targetDir, file.name));
    if (!dirs.includes(dir) && !fs.existsSync(dir)) dirs.push(dir);
  }
  return dirs;
}

/**
 * 撤回本次新写的分片(只在清单还没换上的时候用):只删点名的新文件,只删本次建的空章目录;
 * 越界的名字、没点名的文件、非空目录一律不动,结果如实返回。
 */
export function rollbackCreatedShards(targetDir: string, written: string[], chapterDirsCreated: string[]): { removed: string[]; failed: string[] } {
  const base = path.resolve(targetDir);
  const removed: string[] = [];
  const failed: string[] = [];
  for (const name of written) {
    const full = path.resolve(base, name);
    if (full.startsWith(`${base}${path.sep}`)) {
      try {
        fs.rmSync(full, { force: true });
        removed.push(name);
        continue;
      } catch {
        // 落到下面记为没删掉
      }
    }
    failed.push(name);
  }
  for (const dir of chapterDirsCreated) {
    try {
      fs.rmdirSync(dir);
    } catch {
      // 非空(里面有别人的文件)就留着
    }
  }
  return { removed, failed };
}

function writeReportFile(report: Report, reportPath: string): void {
  writeAtomicSync(reportPath, JSON.stringify(report, null, 1));
}

/** 清单换上之后出错时的回退步骤:写进报告与错误消息,由人执行;导入器到那一步不再动存盘(真存盘不自动回滚)。 */
function recoverySteps(input: {
  projectDir: string;
  targetDir: string;
  manifestShardsBefore: number;
  writtenCount: number;
  reusedCount: number;
  manifestBackupPath: string;
  snapshotDir: string;
}): string[] {
  const steps = ["保持应用退出,确认没有导入器在跑;回退做完之前不要启动应用、不要手工改分片。"];
  if (input.manifestBackupPath) {
    const trash = path.join(input.projectDir, "backups", "store", "shard-trash", "<时间戳>");
    const reusedNote = input.reusedCount > 0 ? `;复用的 ${input.reusedCount} 片(applied.reused)换回清单后成了未登记件,同样挪走` : "";
    steps.push(
      `只退这一批(清单回到写前):把 ${path.join(input.targetDir, "manifest.json")} 换成写前清单留底 ${input.manifestBackupPath}` +
        `(先拷成存盘目录下的临时名,再改名到位;换回后清单登记 ${input.manifestShardsBefore} 片),` +
        `再把本次新写的 ${input.writtenCount} 片(名单见 applied.written)挪出存盘,放进 ${trash} 并保留 chapters/… 相对路径,不要直接删${reusedNote}。`,
    );
  } else {
    steps.push(`写前清单留底没有落成,不能只退这一批:按下面的整库回退办;或人工取回写前的清单(登记 ${input.manifestShardsBefore} 片)换回去,再挪走本次新写的 ${input.writtenCount} 片。`);
  }
  if (input.snapshotDir) steps.push(`或整库回退:应用退出状态下,从写前快照 ${path.join(input.snapshotDir, SNAPSHOT_STORE_DIR_NAME)} 整份拷回 ${input.targetDir}(规范 live-store-no-direct-write-guide 第六节「恢复」)。`);
  steps.push(`回退之后跑 python3 -I -B apps/build/scripts/store_snapshot_guard.py audit,登记数应回到写前的 ${input.manifestShardsBefore};查清这次失败的原因之后再重跑同一批(已在库的章会跳过)。`);
  return steps;
}

/** 清单换上之后出错的现场与回退办法,拼成一段人读的文字(报告 failure 字段与抛出的错误消息里都是它)。 */
function describeRecovery(recovery: IngestRecovery): string {
  const now = recovery.manifestShardsNow === null ? "(清单读不出)" : `${recovery.manifestShardsNow} 片`;
  return [
    "清单已换上,本次没有再动存盘;回退由人工做,导入器不自动回滚真存盘。",
    `现场:存盘清单现在登记 ${now}(写前 ${recovery.manifestShardsBefore} 片);本次新写 ${recovery.written.length} 片、复用 ${recovery.reused.length} 片,都在 ${recovery.targetDir} 下(名单见报告 applied);` +
      `写前清单留底 ${recovery.manifestBackupPath || "(没有留成)"}${recovery.snapshotDir ? `;写前快照 ${recovery.snapshotDir}` : ""}。`,
    "回退办法:",
    ...recovery.steps.map((step, index) => `  ${index + 1}. ${step}`),
  ].join("\n");
}

// ---------- 主流程 ----------

/**
 * 整条入库流程。计划模式(apply=false)零写盘:不建锁、不碰项目目录,只把报告落到 reportPath(若给了)。
 * 实写阶段的次序:盘上同名核对 → 取排它锁 → 写前快照校验(真项目) → 写前清单留底 → 开写前报告落盘 → 清单比对① →
 * 在驾复核① → 写分片 → 在驾复核② → 写前快照再核(真项目) → 清单比对② → 复用件再核 → 换清单 → 写后复核。
 * 清单换上之前任何一步中止,都把本次新写的分片撤掉(本次建的留底一并收走),存盘回到写前;
 * 换上之后出错不撤、也不再动存盘(撤了就成了「登记了、文件不在」),报告与错误消息里写清现场和回退办法。
 */
export function runIngest(deps: IngestDeps): Report {
  const log = deps.log ?? ((text: string) => process.stdout.write(text));
  const manifestPath = path.join(deps.targetDir, "manifest.json");

  // I5 + 上限:章号归一(去重、升序、正整数、≤ 9999、去重后 ≤ 200)。放在读任何文件、查任何进程之前。
  const requested = normalizeChapterList(deps.requestedRaw);
  const requestedBeforeDedupe = Array.isArray(deps.requestedRaw) ? deps.requestedRaw.length : requested.length;

  // 报告不得落进存盘目录:存盘里只许本工具写分片与清单。
  if (deps.reportPath && reportPathInsideStore({ reportPath: deps.reportPath, storeDir: deps.targetDir })) {
    throw new Error(`中止:报告路径落在存盘目录内(${deps.reportPath})。存盘里只许写分片与清单,报告请落到存盘之外(如 three-artifacts/ingest-*/ 或 backups/store/ 下)`);
  }

  // 保险 1:起点查在驾。
  const runningAtStart = deps.checkAppRunning();
  if (runningAtStart.length > 0 && deps.isRealProject) {
    throw new Error(`应用正在运行,不写真存盘。请先退出应用:\n  ${runningAtStart.join("\n  ")}`);
  }
  if (!fs.existsSync(manifestPath)) throw new Error(`存盘清单不存在: ${manifestPath}`);
  const manifestBytesBefore = fs.readFileSync(manifestPath);
  const manifestRawBefore = manifestBytesBefore.toString("utf8");
  const manifestBefore = JSON.parse(manifestRawBefore) as Manifest;
  const version = typeof manifestBefore.version === "number" ? manifestBefore.version : 11;
  const existing = new Set(manifestBefore.shards);
  const storeInfo = {
    version,
    manifestShardsBefore: manifestBefore.shards.length,
    manifestBytesBefore: manifestBytesBefore.length,
    manifestSha256Before: sha256Hex(manifestRawBefore),
  };

  // 组装每章数据;保险 4:已在库的章跳过。顺手记四个源文件的哈希(W8),哈希与喂进去的内容出自同一份字节。
  const skippedAlreadyInStore: string[] = [];
  const awdAll: WorkItem[] = [];
  const rowsAll: Row[] = [];
  const chapterMeta: ReportChapter[] = [];
  for (const n of requested) {
    const ch = chapterIdOf(n);
    if ([...existing].some((name) => name.startsWith(`chapters/${ch}/${AWD}-`))) {
      skippedAlreadyInStore.push(ch);
      continue;
    }
    const dir = path.join(deps.stagingRoot, `vol${volOf(n)}_batch`, "ch", ch);
    const readRaw = (file: SourceFileName): Buffer => fs.readFileSync(path.join(dir, file));
    const drama = readRaw("drama.md");
    const directorPlan = readRaw("directorPlan.md");
    const sbt = readRaw("sbt.md");
    const rowsRaw = readRaw("rows.json");
    const rows = JSON.parse(rowsRaw.toString("utf8")) as Row[];
    const ts = TS_BASE + n * 1000;
    const expectedEntry = `work-${ts}-ep${n}v1`;
    if (!Array.isArray(rows) || rows.length === 0) throw new Error(`${ch}: rows.json 为空`);
    const got = (rows[0]?.sourceScript as { entryId?: string } | undefined)?.entryId;
    if (got !== expectedEntry) throw new Error(`${ch}: rows.json sourceScript.entryId=${got},期望 ${expectedEntry}(不绕断言)`);
    // 逐行归属(1220 评审意见 1):只看 rows[0] 的 entryId 挡不住「别章的行混进本章 rows.json」——那种数据一路通过写前检查,
    // 到写后复核才报失败,而那时错章的行已经登记进在用存盘。所以每一行的 episodeId 都必须等于本章,读到就走不动了。
    // 这一步在读 staging 里、取锁与写盘之前;写后复核按 episodeId 挑行比对,也靠它才挑得对。
    const rowItems: unknown[] = rows;
    const strays = rowItems.map((row, index) => ({ row, index })).filter(({ row }) => !row || typeof row !== "object" || (row as { episodeId?: unknown }).episodeId !== ch);
    if (strays.length > 0) {
      const first = strays[0]!;
      const episodeId = (first.row as { episodeId?: unknown } | null)?.episodeId;
      throw new Error(`${ch}: rows.json 第 ${first.index + 1} 行的 episodeId=${JSON.stringify(episodeId) ?? "undefined"},应为 ${ch}(共 ${strays.length} 行不等;不绕断言)`);
    }
    awdAll.push(...buildChapterWorkItems(n, { drama: drama.toString("utf8"), directorPlan: directorPlan.toString("utf8"), sbt: sbt.toString("utf8") }));
    rowsAll.push(...rows);
    chapterMeta.push({
      n, id: ch, rows: rows.length, awdShard: "", sbShards: [],
      sourceSha256: { "drama.md": sha256Hex(drama), "directorPlan.md": sha256Hex(directorPlan), "sbt.md": sha256Hex(sbt), "rows.json": sha256Hex(rowsRaw) },
    });
  }
  const identity = {
    batchLabel: deps.batchLabel, projectDir: deps.projectDir, projectId: deps.projectId, targetDir: deps.targetDir,
    isRealProject: deps.isRealProject, appRunning: runningAtStart.length > 0,
  };
  const toImport = chapterMeta.map((chapter) => chapter.id);
  if (toImport.length === 0) {
    const report0: Report = {
      mode: "plan", ...identity, requested: requested.length, requestedBeforeDedupe, skippedAlreadyInStore, chapters: [],
      store: storeInfo,
      plan: { newShards: [], totalNewShards: 0, totalBytes: 0, manifestOthersUnchanged: true, chapterIndexUnchanged: true, activeChapterUnchanged: true, versionUnchanged: true, manifestShardsAfter: manifestBefore.shards.length },
    };
    if (deps.reportPath) writeReportFile(report0, deps.reportPath);
    log(`${JSON.stringify(report0, null, 1)}\n`);
    log("[ingest] 0 章需导入(全部已在库),存盘无变化。\n");
    return report0;
  }

  // 保险 3:交给规划器切分,核对产物。
  const planned = deps.planShards(awdAll, rowsAll, version);
  const planCheck = checkPlannedShards({ planned, importChapters: toImport, existingNames: existing, isSafeShardName: deps.isSafeShardName, fed: { agentWorkData: awdAll, storyboards: rowsAll } });
  if (!planCheck.ok) throw new Error(`中止不写: ${planCheck.reason}`);

  // 清单:按名并入(只增)。
  const newNames = planned.map((file) => file.name);
  const merge = mergeManifestAddOnly(manifestBefore, newNames);
  for (const chapter of chapterMeta) {
    chapter.awdShard = planned.find((file) => file.name.startsWith(`chapters/${chapter.id}/${AWD}-`))?.name ?? "";
    chapter.sbShards = planned.filter((file) => file.name.startsWith(`chapters/${chapter.id}/${SB}-`)).map((file) => file.name);
  }
  const report: Report = {
    mode: deps.apply ? "apply" : "plan", ...identity,
    requested: requested.length, requestedBeforeDedupe, skippedAlreadyInStore, chapters: chapterMeta,
    store: storeInfo,
    plan: {
      newShards: newNames, totalNewShards: newNames.length,
      totalBytes: planned.reduce((sum, file) => sum + Buffer.byteLength(file.content, "utf8"), 0),
      manifestOthersUnchanged: merge.othersUnchanged, chapterIndexUnchanged: merge.chapterIndexUnchanged,
      activeChapterUnchanged: merge.activeChapterUnchanged, versionUnchanged: merge.versionUnchanged,
      manifestShardsAfter: merge.next.shards.length,
    },
  };
  if (!merge.othersUnchanged || !merge.chapterIndexUnchanged || !merge.activeChapterUnchanged || !merge.versionUnchanged) {
    if (deps.reportPath) writeReportFile(report, deps.reportPath);
    log(`${JSON.stringify(report, null, 1)}\n`);
    throw new Error(`中止不写: 清单其余不变=${merge.othersUnchanged}; chapterIndex不变=${merge.chapterIndexUnchanged}; activeChapter不变=${merge.activeChapterUnchanged}; version不变=${merge.versionUnchanged}`);
  }
  if (!deps.apply) {
    // 计划模式到此为止:项目目录里一个字节没动,不建锁。
    if (deps.reportPath) writeReportFile(report, deps.reportPath);
    log(`${JSON.stringify(report, null, 1)}\n`);
    log(`[ingest] 计划模式,未写盘:${toImport.length} 章需导入,新增 ${newNames.length} 片,清单 ${manifestBefore.shards.length} → ${merge.next.shards.length}。 skipped=${skippedAlreadyInStore.length}\n`);
    return report;
  }

  // ================= 实写阶段 =================
  // I4:开写之前要把新片名清单落到报告文件,所以实写必须有报告路径。
  if (!deps.reportPath) throw new Error("实写必须用 INGEST_REPORT_JSON 指定报告落盘路径:开写之前要先把将要写的新分片名清单落到报告文件");
  // 写前核对:本次只写新名,不覆盖任何已有文件——撤回时才敢只删本次新建的。
  // 盘上已有同名未登记文件:逐字节相同(上次写到一半断了的残件)就复用;内容不同就中止,交人看。
  const onDisk = inspectPlannedTargets(deps.targetDir, planned);
  if (onDisk.conflicts.length > 0) {
    throw new Error(`中止不写:盘上已有同名分片且内容不同(未登记的旧件?),不覆盖:${onDisk.conflicts.slice(0, 3).join(",")}${onDisk.conflicts.length > 3 ? "…" : ""}。请先人工核对、移走这些文件`);
  }
  const toWrite = planned.filter((file) => !onDisk.reusable.has(file.name));
  // 复用件(上次中断留下的同名未登记残件):这里核的是「取锁之前」;换清单之前还要再核一次(1220 评审意见 3)。
  const reusedFiles = planned.filter((file) => onDisk.reusable.has(file.name));
  const reused = new Set(reusedFiles.map((file) => file.name));
  // 原打算复用、换清单之前再核时已不在盘上、本次重写的分片(也在 written 里)。
  const rewritten: string[] = [];

  // W2:取排它锁。取不到就中止,此时尚未写任何东西。
  const lock = acquireIngestLock({ projectDir: deps.projectDir, batchLabel: deps.batchLabel, pid: process.pid, now: deps.now });
  const guards: ApplyGuards = { appRunningRechecks: [], lock: { dir: lock.dir, holderFile: lock.holderFile, released: false } };
  report.guards = guards;
  const written: string[] = [];
  const dirsToCreate = chapterDirsToCreate(deps.targetDir, toWrite);
  let manifestSwapped = false;
  // 本次建的写前清单留底:清单没换就中止时随撤回一并删掉(沿用已有那份时保持为空串,不删别人的文件)。
  let manifestBackupCreatedPath = "";
  const assertManifestUnchanged = (when: string): void => {
    const now = fs.readFileSync(manifestPath);
    if (!manifestUnchanged(manifestBytesBefore, now)) {
      throw new Error(`${when}存盘清单已变化(开跑时 sha256 ${sha256Hex(manifestBytesBefore)},现在 ${sha256Hex(now)}),拒绝覆盖`);
    }
  };
  // W1:真项目下在驾即中止。演练目录只记录不拦。
  const recheckApp = (at: "before-first-shard" | "before-manifest-swap"): void => {
    const hits = deps.checkAppRunning();
    const blocked = hits.length > 0 && deps.isRealProject;
    guards.appRunningRechecks.push({ at, blocked, hits });
    if (blocked) throw new Error(`应用在写入期间被拉起,中止(此前本次新写的分片已撤掉,存盘回到写前):\n  ${hits.join("\n  ")}`);
  };
  const reusedField = (): Pick<NonNullable<Report["applied"]>, "reused" | "rewritten"> => ({
    ...(reused.size > 0 ? { reused: [...reused] } : {}),
    ...(rewritten.length > 0 ? { rewritten: [...rewritten] } : {}),
  });

  try {
    // W3:真项目实写前,写前快照必须在位且与现行清单对得上;演练目录不做。
    if (deps.isRealProject) {
      const snapshot = checkSnapshotInPlace({ snapshotRoot: deps.snapshotRoot, manifestSha256: sha256Hex(fs.readFileSync(manifestPath)) });
      guards.snapshot = snapshot;
      if (!snapshot.ok) throw new Error(`中止不写:写前快照校验不过——${snapshot.reason}`);
    }
    // 换清单之前留后手(1220 评审意见 2):写前清单的原始字节先落到 <项目目录>/backups/store/ 下。
    // 清单换上之后若出错,退路就是它(外接盘快照是另一条);留底落不成就不换清单。
    const backup = keepManifestBackup({ projectDir: deps.projectDir, batchLabel: deps.batchLabel, startedAt: (deps.now ?? (() => new Date()))(), manifestBytes: manifestBytesBefore });
    if (backup.created) manifestBackupCreatedPath = backup.info.path;
    report.manifestBackup = backup.info;
    // I4:开写之前,报告(含将要写的新片名清单与留底位置)先落盘。
    report.writePhase = "planned";
    writeReportFile(report, deps.reportPath);
    // 保险 5:清单比对①——读完到写之前,清单不许被别的东西动过。
    assertManifestUnchanged("读取之后");
    // W1:在驾复核①——写第一片之前。
    recheckApp("before-first-shard");
    // 写分片(原子 + fsync),最后写清单(原子 + fsync)。
    for (const file of toWrite) {
      writeAtomicSync(path.join(deps.targetDir, file.name), file.content);
      written.push(file.name);
    }
    // W1:在驾复核②——换清单之前。
    recheckApp("before-manifest-swap");
    // W3:换清单之前再核一次写前快照(1220 评审意见 2)。第一次核对之后写盘的这几秒里外接盘可能被拔;
    // 清单一旦换上,回退全靠这份快照(或上面的留底),所以动清单之前再看它一眼。演练目录不做,与第一次同理。
    if (deps.isRealProject) {
      const recheck = checkSnapshotInPlace({ snapshotRoot: deps.snapshotRoot, manifestSha256: sha256Hex(manifestBytesBefore) });
      guards.snapshotRecheck = recheck;
      if (!recheck.ok) throw new Error(`中止不写:换清单之前再核写前快照不过——${recheck.reason}(本次新写的分片已撤掉,存盘回到写前;外接盘恢复、快照合格后再重跑)`);
    }
    // W2:清单比对②——写分片这几秒里,清单不许变。
    const manifestBytesNow = fs.readFileSync(manifestPath);
    const unchanged = manifestUnchanged(manifestBytesBefore, manifestBytesNow);
    guards.manifestRecheck = { unchanged, sha256AtStart: sha256Hex(manifestBytesBefore), sha256Now: sha256Hex(manifestBytesNow) };
    if (!unchanged) throw new Error("写分片期间存盘清单已变化,拒绝覆盖(本次新写的分片已撤掉)");
    // 复用件再核(1220 评审意见 3):取锁之前核过一次,写盘这几秒里它可能被动过;清单一换上就登记它,
    // 所以换清单之前再看一眼——不在了就重写并计入 written(中止撤回时一并撤掉);内容变了就中止,不覆盖。
    const reusedMissing: string[] = [];
    const reusedChanged: string[] = [];
    for (const file of reusedFiles) {
      const full = path.join(deps.targetDir, file.name);
      if (!fs.existsSync(full)) {
        reusedMissing.push(file.name);
        continue;
      }
      if (!fs.readFileSync(full).equals(Buffer.from(file.content, "utf8"))) reusedChanged.push(file.name);
    }
    guards.reusedRecheck = { checked: reusedFiles.length, missing: reusedMissing, changed: reusedChanged };
    if (reusedChanged.length > 0) {
      throw new Error(`中止不写:复用的分片在换清单之前被改动了(内容与规划产物不同),不覆盖:${reusedChanged.slice(0, 3).join(",")}${reusedChanged.length > 3 ? "…" : ""}(本次新写的分片已撤掉,存盘回到写前;请人工核对这些文件)`);
    }
    for (const name of reusedMissing) {
      const file = reusedFiles.find((candidate) => candidate.name === name)!;
      const dir = path.dirname(path.join(deps.targetDir, name));
      // 章目录也没了的,重写时会建回来:记下,撤回时才收得走。
      if (!fs.existsSync(dir) && !dirsToCreate.includes(dir)) dirsToCreate.push(dir);
      writeAtomicSync(path.join(deps.targetDir, name), file.content);
      written.push(name);
      rewritten.push(name);
      reused.delete(name);
    }
    if (rewritten.length > 0) {
      log(`[ingest] 注意:${rewritten.length} 片原打算复用的分片在换清单之前已不在盘上,已重写并计入本次新写(有别的进程在写盘期间动过存盘,请查清):\n  ${rewritten.join("\n  ")}\n`);
    }
    writeAtomicSync(manifestPath, merge.rawNext);
    manifestSwapped = true;
    deps.afterManifestSwap?.();

    // 保险 7:写后复核。三个条件各算各的、都算到底:读不回的分片算该章不通过(不让一条 ENOENT 把另外两个条件的结果盖掉)。
    const manifestAfter = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
    const missing = manifestAfter.shards.filter((name) => !fs.existsSync(path.join(deps.targetDir, name)));
    const afterOthersSame = stable(manifestAfter.shards.slice(0, manifestBefore.shards.length)) === stable(manifestBefore.shards);
    const readItems = (name: string, domain: string): unknown[] | null => {
      try {
        return itemsOfShardContent(fs.readFileSync(path.join(deps.targetDir, name), "utf8"), domain);
      } catch {
        return null;
      }
    };
    let chaptersVerified = 0;
    for (const chapter of chapterMeta) {
      const awdBack = readItems(chapter.awdShard, DOMAIN_AWD);
      const sbParts = chapter.sbShards.map((name) => readItems(name, DOMAIN_SB));
      if (awdBack === null || sbParts.some((part) => part === null)) continue;
      const sbBack = sbParts.flatMap((part) => part as unknown[]);
      const awdExp = awdAll.filter((item) => item.episodeId === chapter.id);
      const sbExp = rowsAll.filter((row) => row.episodeId === chapter.id);
      if (canonical(awdBack) === canonical(awdExp) && canonical(sbBack) === canonical(sbExp) && sbBack.length === chapter.rows) chaptersVerified++;
    }
    // 保险 8:INGEST_FULL_READ_CHECK——再用应用整库读取接口把存盘整份读一遍。
    let fullReadOk: boolean | undefined;
    if (deps.fullReadCheck) {
      try {
        const whole = deps.readWholeStore?.();
        const awdWhole = (whole?.agentWorkData ?? []) as WorkItem[];
        const sbWhole = (whole?.storyboards ?? []) as Row[];
        const awdImported = awdWhole.filter((item) => toImport.includes(item.episodeId));
        const sbImported = sbWhole.filter((row) => toImport.includes(row.episodeId ?? ""));
        let ok = awdImported.length === awdAll.length && sbImported.length === rowsAll.length;
        for (const chapter of chapterMeta) {
          const awdChapter = awdWhole.filter((item) => item.episodeId === chapter.id);
          const sbChapter = sbWhole.filter((row) => row.episodeId === chapter.id);
          if (canonical(awdChapter) !== canonical(awdAll.filter((item) => item.episodeId === chapter.id)) || canonical(sbChapter) !== canonical(rowsAll.filter((row) => row.episodeId === chapter.id))) ok = false;
        }
        fullReadOk = ok;
      } catch (error) {
        fullReadOk = false;
        log(`[ingest] 整库读取复核出错: ${errorText(error)}\n`);
      }
    }
    const verified = missing.length === 0 && afterOthersSame && chaptersVerified === chapterMeta.length && fullReadOk !== false;
    report.applied = { written, manifestShardsAfter: manifestAfter.shards.length, verified, fullReadOk, chaptersVerified, ...reusedField() };
    report.writePhase = verified ? "verified" : "failed";
    if (!verified) {
      throw new Error(`写后复核失败: 登记缺失 ${missing.length}; 清单其余${afterOthersSame ? "未变" : "变了"}; 逐章核对 ${chaptersVerified}/${chapterMeta.length}; 整库读取${fullReadOk === undefined ? "未做" : fullReadOk ? "过" : "不过"}`);
    }
  } catch (error) {
    const original = errorText(error);
    report.failure = original;
    if (!manifestSwapped) {
      // 清单还没换:撤回本次新写的分片,存盘回到写前,不留「已写、未登记」的文件。
      const rollback = rollbackCreatedShards(deps.targetDir, written, dirsToCreate);
      report.writePhase = "aborted";
      report.applied = { written, manifestShardsAfter: manifestBefore.shards.length, verified: false, chaptersVerified: 0, ...reusedField(), rolledBack: rollback.removed };
      let failure = original;
      if (rollback.failed.length > 0) failure += `;撤回失败:${rollback.failed.join(",")}(这些是「已写、未登记」的分片,请人工处理)`;
      // 写前清单留底:清单没换,它用不上了;本次建的那份随撤回一并收走(项目目录里不留这次的中途件)。
      if (manifestBackupCreatedPath !== "") {
        try {
          fs.rmSync(manifestBackupCreatedPath, { force: true });
          if (report.manifestBackup) report.manifestBackup.removed = true;
        } catch (backupError) {
          failure += `;写前清单留底没删掉:${manifestBackupCreatedPath}(${errorText(backupError)};内容与现行清单相同,可人工删除)`;
        }
      }
      report.failure = failure;
      // 撤回或收留底有没做成的地方:原始错误的消息还写着「已撤掉,存盘回到写前」,只打印它会让人误判——
      // 这时抛带现场的那条,原始错误留在 cause 里(1220 卷一评审该修项 1;恢复工具同款)。
      if (failure !== original) throw new Error(failure, { cause: error });
      throw error;
    }
    // 清单已换:不撤分片(撤了就成了「登记了、文件不在」),也不再动存盘(任务档硬约束 7:真存盘不自动回滚)。
    // 现场与回退办法写进报告和错误消息,交人处理(1220 评审意见 2)。
    report.writePhase = "failed";
    report.applied ??= { written, manifestShardsAfter: manifestBefore.shards.length + newNames.length, verified: false, chaptersVerified: 0, ...reusedField() };
    let manifestShardsNow: number | null = null;
    try {
      const manifestNow = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
      if (Array.isArray(manifestNow.shards)) manifestShardsNow = manifestNow.shards.length;
    } catch {
      manifestShardsNow = null;
    }
    const recovery: IngestRecovery = {
      manifestShardsNow,
      manifestShardsBefore: manifestBefore.shards.length,
      written: [...written],
      reused: [...reused],
      targetDir: deps.targetDir,
      manifestBackupPath: report.manifestBackup?.path ?? "",
      manifestBackupSha256: report.manifestBackup?.sha256 ?? "",
      snapshotDir: guards.snapshot?.ok ? guards.snapshot.snapshotDir : "",
      steps: recoverySteps({
        projectDir: deps.projectDir,
        targetDir: deps.targetDir,
        manifestShardsBefore: manifestBefore.shards.length,
        writtenCount: written.length,
        reusedCount: reused.size,
        manifestBackupPath: report.manifestBackup?.path ?? "",
        snapshotDir: guards.snapshot?.ok ? guards.snapshot.snapshotDir : "",
      }),
    };
    report.recovery = recovery;
    report.failure = `${original}\n${describeRecovery(recovery)}`;
    throw new Error(report.failure);
  } finally {
    // W2:正常结束与出错都释放锁;I4:最终报告(含已写清单)总落盘。
    const released = lock.release();
    guards.lock.released = released.ok;
    if (!released.ok) report.failure = `${report.failure ? `${report.failure};` : ""}排它锁没释放干净:${released.problems.join(";")}(下一批会被它挡住;确认没有导入在跑后人工删除 ${lock.dir})`;
    try {
      writeReportFile(report, deps.reportPath);
    } catch (error) {
      log(`[ingest] 最终报告写不进 ${deps.reportPath}: ${errorText(error)}\n`);
    }
    log(`${JSON.stringify(report, null, 1)}\n`);
  }
  const finalMessage = `[ingest] 写回完成并复核通过:${toImport.length} 章,新写 ${written.length} 片${reused.size > 0 ? `,复用 ${reused.size} 片` : ""}${rewritten.length > 0 ? `(其中 ${rewritten.length} 片是原打算复用、换清单之前发现已不在而重写的)` : ""},清单 ${manifestBefore.shards.length} → ${report.applied?.manifestShardsAfter}。 skipped=${skippedAlreadyInStore.length}\n`;
  log(finalMessage);
  return report;
}

// ---------- W8 只读对账 ----------

export type ReconcileMismatchKind =
  | "report-invalid"
  | "staging-missing"
  | "staging-unparseable"
  | "source-hash"
  | "shard-unregistered"
  | "shard-missing"
  | "shard-unparseable"
  | "store-content";

export interface ReconcileMismatch { report: string; chapter: string; kind: ReconcileMismatchKind; detail: string }

export interface ReconcileResult {
  /** 没有任何不一致才算 true */
  ok: boolean;
  storeDir: string;
  stagingRoot: string;
  reports: Array<{ path: string; mode?: string; verified: boolean | null; chapters: number; chaptersWithoutSourceHash: number }>;
  chaptersChecked: number;
  mismatches: ReconcileMismatch[];
  notes: string[];
}

function reconcileChapter(input: { reportLabel: string; chapter: ReportChapter; stagingRoot: string; storeDir: string; registered: ReadonlySet<string> }): { mismatches: ReconcileMismatch[]; hasSourceHash: boolean } {
  const { reportLabel, chapter, stagingRoot, storeDir, registered } = input;
  const label = chapter?.id ?? "(章记录读不出)";
  const mismatches: ReconcileMismatch[] = [];
  const add = (kind: ReconcileMismatchKind, detail: string): void => {
    mismatches.push({ report: reportLabel, chapter: label, kind, detail });
  };
  const fromId = typeof chapter?.id === "string" ? /^chapter-(\d+)$/.exec(chapter.id) : null;
  const n = Number.isInteger(chapter?.n) && chapter.n > 0 ? chapter.n : fromId ? Number(fromId[1]) : Number.NaN;
  if (!Number.isInteger(n) || n <= 0 || n > MAX_CHAPTER_NUMBER || typeof chapter?.id !== "string" || chapterIdOf(n) !== chapter.id || typeof chapter.awdShard !== "string" || chapter.awdShard === "" || !Array.isArray(chapter.sbShards)) {
    add("report-invalid", "章记录缺章号、章 id、awdShard 或 sbShards,或章号与章 id 对不上");
    return { mismatches, hasSourceHash: false };
  }
  // staging:四个源文件都在吗,哈希与报告记的一样吗。
  const dir = path.join(stagingRoot, `vol${volOf(n)}_batch`, "ch", chapter.id);
  const raws = new Map<SourceFileName, Buffer>();
  const missingFiles: string[] = [];
  for (const file of SOURCE_FILES) {
    const full = path.join(dir, file);
    if (!fs.existsSync(full)) {
      missingFiles.push(file);
      continue;
    }
    raws.set(file, fs.readFileSync(full));
  }
  if (missingFiles.length > 0) add("staging-missing", `staging 里没有 ${missingFiles.join("、")}:${dir}`);
  const hashes = chapter.sourceSha256;
  const hasSourceHash = hashes !== undefined && hashes !== null && typeof hashes === "object";
  if (hasSourceHash) {
    for (const file of SOURCE_FILES) {
      const raw = raws.get(file);
      if (!raw) continue;
      const now = sha256Hex(raw);
      const recorded = hashes[file];
      if (typeof recorded !== "string") add("source-hash", `报告没记 ${file} 的哈希`);
      else if (recorded.trim().toLowerCase() !== now) add("source-hash", `${file}:入库时 ${recorded},staging 现为 ${now}(入库之后 staging 被改过)`);
    }
  }
  // 存盘:报告点名的分片都要登记在清单里、在盘上、读得出。
  const readShard = (name: string): string | null => {
    if (!registered.has(name)) {
      add("shard-unregistered", `分片不在清单登记里(成了孤儿,应用下次存盘会清走):${name}`);
      return null;
    }
    const full = path.join(storeDir, name);
    if (!fs.existsSync(full)) {
      add("shard-missing", `清单登记了但文件不在:${name}`);
      return null;
    }
    try {
      return fs.readFileSync(full, "utf8");
    } catch (error) {
      add("shard-unparseable", `${name} 读不了:${errorText(error)}`);
      return null;
    }
  };
  const domainOf = (content: string, domain: string): unknown[] => {
    try {
      return itemsOfShardContent(content, domain);
    } catch (error) {
      add("shard-unparseable", `分片不是 {"state":{…},"version":N} 形状:${errorText(error)}`);
      return [];
    }
  };
  const awdContent = readShard(chapter.awdShard);
  const sbContents = chapter.sbShards.map((name) => readShard(name)).filter((content): content is string => content !== null);
  if (awdContent !== null && raws.size === SOURCE_FILES.length) {
    const texts = { drama: raws.get("drama.md")!.toString("utf8"), directorPlan: raws.get("directorPlan.md")!.toString("utf8"), sbt: raws.get("sbt.md")!.toString("utf8") };
    const actual = domainOf(awdContent, DOMAIN_AWD).filter((item) => recordString(item, "episodeId") === chapter.id);
    const expected = buildChapterWorkItems(n, texts);
    const sameItems = canonical(actual) === canonical(expected);
    const rawOfKey = (key: string | null): Buffer | undefined =>
      key === "scriptDraft" ? raws.get("drama.md") : key === "directorPlan" ? raws.get("directorPlan.md") : key === "storyboardTable" ? raws.get("sbt.md") : undefined;
    const sameBytes = actual.every((item) => {
      const data = recordString(item, "data");
      const raw = rawOfKey(recordString(item, "key"));
      return data !== null && raw !== undefined && Buffer.from(data, "utf8").equals(raw);
    });
    if (!sameItems || !sameBytes) {
      const why = sameItems ? "条目相同但 data 字节与源文件不同" : sameBytes ? "条目的字段与入库时不同" : "条目内容与入库时不同(data 与源文件对不上)";
      add("store-content", `agentWorkData 与 staging 不一致:存盘里本章 ${actual.length} 条,入库时应为 ${expected.length} 条;${why}`);
    }
  }
  if (sbContents.length > 0 && raws.has("rows.json")) {
    let expectedList: unknown[] | null = null;
    try {
      const parsed = JSON.parse(raws.get("rows.json")!.toString("utf8")) as unknown;
      if (!Array.isArray(parsed)) throw new Error("rows.json 不是数组");
      expectedList = parsed;
    } catch (error) {
      add("staging-unparseable", `staging 的 rows.json 解析不了:${errorText(error)}`);
    }
    if (expectedList !== null) {
      const actualRows = sbContents.flatMap((content) => domainOf(content, DOMAIN_SB)).filter((row) => recordString(row, "episodeId") === chapter.id);
      const countOk = typeof chapter.rows !== "number" || actualRows.length === chapter.rows;
      if (canonical(actualRows) !== canonical(expectedList) || !countOk) {
        add("store-content", `分镜行与 staging 不一致:存盘里本章 ${actualRows.length} 行,staging ${expectedList.length} 行,报告记 ${String(chapter.rows)} 行`);
      }
    }
  }
  return { mismatches, hasSourceHash };
}

/**
 * 只读对账(W8):给它一份或多份入库报告,逐章
 *   1. 重算 staging 四个源文件的 SHA-256,与报告里记的比(报告没记的如实计数,不算不一致);
 *   2. 从存盘读回报告点名的分片,与 staging 逐字比(三条剧本条目的 data 字节、分镜行逐条);
 *   3. 顺带核对这些分片是否仍登记在清单里、是否都在盘上。
 * 只读盘,不写任何东西;报告或清单读不了直接抛错,不产出半份结论。
 */
export function reconcileIngestReports(input: { reportPaths: string[]; stagingRoot: string; storeDir: string }): ReconcileResult {
  const result: ReconcileResult = { ok: true, storeDir: input.storeDir, stagingRoot: input.stagingRoot, reports: [], chaptersChecked: 0, mismatches: [], notes: [] };
  const manifestPath = path.join(input.storeDir, "manifest.json");
  let registered: Set<string>;
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
    if (!Array.isArray(manifest.shards)) throw new Error("清单没有 shards 数组");
    registered = new Set(manifest.shards);
  } catch (error) {
    throw new Error(`存盘清单读不了:${manifestPath}:${errorText(error)}`);
  }
  for (const reportPath of input.reportPaths) {
    let report: Report;
    try {
      report = JSON.parse(fs.readFileSync(reportPath, "utf8")) as Report;
    } catch (error) {
      throw new Error(`入库报告读不了:${reportPath}:${errorText(error)}`);
    }
    if (!report || typeof report !== "object" || !Array.isArray(report.chapters)) throw new Error(`入库报告没有 chapters 数组:${reportPath}`);
    const reportLabel = path.basename(reportPath);
    if (typeof report.targetDir === "string" && path.resolve(report.targetDir) !== path.resolve(input.storeDir)) {
      result.notes.push(`${reportLabel}:报告记录的存盘目录是 ${report.targetDir},本次核对的是 ${input.storeDir}`);
    }
    if (report.mode !== "apply" || report.applied?.verified !== true) {
      result.notes.push(`${reportLabel}:不是一份通过的实写报告(mode=${String(report.mode)},verified=${String(report.applied?.verified)}),只核存盘与 staging 现在是否一致`);
    }
    const summary = { path: reportPath, mode: report.mode, verified: report.applied?.verified ?? null, chapters: report.chapters.length, chaptersWithoutSourceHash: 0 };
    for (const chapter of report.chapters) {
      result.chaptersChecked += 1;
      const outcome = reconcileChapter({ reportLabel, chapter, stagingRoot: input.stagingRoot, storeDir: input.storeDir, registered });
      if (!outcome.hasSourceHash && !outcome.mismatches.some((m) => m.kind === "report-invalid")) summary.chaptersWithoutSourceHash += 1;
      result.mismatches.push(...outcome.mismatches);
    }
    result.reports.push(summary);
  }
  result.ok = result.mismatches.length === 0;
  return result;
}
