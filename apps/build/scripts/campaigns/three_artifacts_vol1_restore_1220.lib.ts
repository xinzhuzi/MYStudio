/**
 * 卷一 8 章缺件恢复工具(1220)的库。
 *
 * 命令行入口 three_artifacts_vol1_restore_1220.ts 只做三件事:读环境变量与盘、调应用的路径解析、把应用侧能力注入这里。
 * 判断与写入阶段都在本文件,所以每道保险都能在系统临时目录里用测试证明(同目录 .test.ts)。
 *
 * 做什么(用户 1220 裁定的两种做法):
 *   方案 A·六章补分镜行(chapter-006/009/011/024/026/045,kind=regenerate):章有剧本条目(含在役分镜表文本)却没有分镜行。
 *     以在役分镜表文本为准,经应用自己的解析函数 parseStoryboardTable + toStoryboardItems 生成行,入参照应用生成
 *     分镜表的那一段(components/panels/studio/useProductionPlanningActions.ts:540–567):角色表 = 本章
 *     entityExtractions.characters;章身份 = 本章 novelChapters 条目的 sourceId 与 revision;unknownSpeaker 传 "narrator";
 *     sourceScript = 本章最新 scriptDraft 条目的 id 与 updatedAt。解析出错与应用生成时同样拒写(同一道门)。
 *   方案 C·两章补字段 + 对齐指纹(chapter-094/095,kind=gap):连剧本条目都没有。源件在备份夹
 *     (backups/store/mac-registered-win-orphans-backup-1127/chapters/<章>/):三条剧本条目只有 key、data、updatedAt、id
 *     四个键,分镜行的 sourceScript 指向已不在库的条目。并入时条目的 id、updatedAt、data 保持备份原值,补上 episodeId、
 *     sourceId、revision=1、createdAt(=updatedAt);分镜行除 sourceScript 外逐字段保持备份原值,sourceScript 统一改指
 *     真正入库的那份草稿条目(gap 的 scriptDraft)。不改条目编号去迁就旧行。
 *   两类都交应用规划器 planStudioWorkflowShards 切分命名(落成 chapters/<章>/ 下的规范名),清单只增并入。
 *
 * 章目录名与 episodeId 以清单里该章现有分片的目录名为准(卷一是三位:chapter-006),本库不补零、不归一。
 *
 * 写入路径的保险与主导入器 three_artifacts_ingest_1129 同款——取锁、查在驾、快照校验、原子写、清单留底、只增合并、
 * 逐字节比对、同名核对、撤回,用的就是那边导出的同一批函数;那边没有导出的小件(canonical 等)、规划产物核对、
 * 失败现场的回退办法,照抄过来并注明出处。实写次序(与主导入器相同,多一道「源件再核」):
 *   盘上同名核对 → 取排它锁 → 写前快照校验(真项目) → 写前清单留底 → 开写前报告落盘 → 清单比对① → 在驾复核① →
 *   写分片 → 在驾复核② → 写前快照再核(真项目) → 清单比对② → 源件再核 → 复用件再核 → 换清单 → 写后复核 → 整库读回。
 * 清单换上之前任何一步中止,都把本次新写的分片撤掉(本次建的留底一并收走),存盘回到写前;换上之后出错不撤、也不再动
 * 存盘(撤了就成了「登记了、文件不在」),报告与错误消息里写清现场和回退办法。
 *
 * 本文件只导入主导入器库,不导入应用的任何模块(应用侧能力由入口注入),也不含任何写死的真库路径操作。
 */
import fs from "node:fs";
import path from "node:path";

import {
  AWD,
  DOMAIN_AWD,
  DOMAIN_SB,
  SB,
  SNAPSHOT_STORE_DIR_NAME,
  acquireIngestLock,
  chapterDirsToCreate,
  checkSnapshotInPlace,
  inspectPlannedTargets,
  itemsOfShardContent,
  keepManifestBackup,
  manifestUnchanged,
  mergeManifestAddOnly,
  reportPathInsideStore,
  rollbackCreatedShards,
  sha256Hex,
  writeAtomicSync,
  type IngestLock,
  type Manifest,
  type ManifestBackupInfo,
  type PlannedFile,
  type Row,
  type SnapshotCheck,
  type WorkItem,
  type WritePhase,
} from "./three_artifacts_ingest_1129.lib";

/** 入口要用的件都来自主导入器库,原样转出(入口不必引两处)。 */
export {
  DEFAULT_SNAPSHOT_ROOT,
  REAL_PROJECT_DIR,
  STORE_DIR_NAME,
  checkStoreDir,
  makeAppRunningChecker,
  resolveIsRealProject,
} from "./three_artifacts_ingest_1129.lib";

// ---------- 常量 ----------

/** 方案 A 的六章(章号)。 */
export const REGENERATE_NUMBERS: readonly number[] = [6, 9, 11, 24, 26, 45];
/** 方案 C 的两章(章号)。 */
export const GAP_NUMBERS: readonly number[] = [94, 95];
/** 备份夹的 chapters 目录(VOL1_BACKUP_CHAPTERS 的缺省值)。 */
export const DEFAULT_BACKUP_CHAPTERS_DIR =
  "/Users/zhengbingjin/Project/IP/MA/backups/store/mac-registered-win-orphans-backup-1127/chapters";
/** gap 章备份里该有的三条剧本条目的 key(各一条)。 */
export const GAP_ENTRY_KEYS: readonly string[] = ["scriptDraft", "directorPlan", "storyboardTable"];
/**
 * 取证预期行数(章号 → 行):六章 = 1220 用应用解析函数对真库在役分镜表文本的试算结果,两章 = 备份里的行数。
 * 对不上就拒——说明在役文本、备份件或解析函数自取证之后变过,不能再按这份取证写。
 */
export const EXPECTED_ROWS: Readonly<Record<number, number>> = { 6: 23, 9: 20, 11: 22, 24: 24, 26: 24, 45: 22, 94: 18, 95: 23 };

// ---------- 类型 ----------

export type RestoreKind = "regenerate" | "gap";

/** 应用的解析函数(frontend/lib/studio/storyboard-table.ts parseStoryboardTable)在本库眼里的形状。 */
export type AppParseStoryboardTable = (
  output: string,
  episodeId: string,
  options: { requireShotSemantics: boolean },
) => { rows: unknown[]; errors: string[]; warnings: string[] };
/** 应用的行生成函数(同文件 toStoryboardItems)在本库眼里的形状。 */
export type AppToStoryboardItems = (
  rows: unknown[],
  episodeId: string,
  characters: unknown[],
  identity: { sourceId: string; revision: number },
  options: { unknownSpeaker: "narrator"; sourceScript: { entryId: string; updatedAt: number } },
) => Row[];

export interface ReportChapter {
  id: string;
  n: number;
  kind: RestoreKind;
  rows: number;
  /** 本次为这一章新写的分片名(相对存盘目录) */
  shards: string[];
  /** 取证预期行数(对不上在出计划之前就拒了,这里只是留痕) */
  rowsExpected: number | null;
  /** 分镜行的 sourceScript 对齐到的草稿条目 */
  sourceScript: { entryId: string; updatedAt: number };
  /** 源件的 SHA-256:存盘里已登记的分片记分片名,备份件记相对备份夹 chapters 目录的路径 */
  sourceSha256: Record<string, string>;
  /** regenerate:应用解析函数给出的告警条数(告警不拦,与应用生成时一样) */
  parseWarnings?: number;
  /** gap:备份分镜行原来的 sourceScript(逐行,指向已不在库的条目) */
  previousSourceScripts?: unknown[];
}

export interface RestoreRecovery {
  /** 存盘清单此刻登记的分片数(清单读不出时为 null) */
  manifestShardsNow: number | null;
  /** 写前清单登记的分片数 */
  manifestShardsBefore: number;
  /** 本次新写到盘上的分片(相对存盘目录) */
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

export interface RestoreGuards {
  appRunningRechecks: Array<{ at: "before-first-shard" | "before-manifest-swap"; blocked: boolean; hits: string[] }>;
  lock: { dir: string; holderFile: string; released: boolean };
  manifestRecheck?: { unchanged: boolean; sha256AtStart: string; sha256Now: string };
  snapshot?: SnapshotCheck;
  /** 换清单之前对写前快照的第二次核对(真项目才有) */
  snapshotRecheck?: SnapshotCheck;
  /** 换清单之前对源件的再核:查了几个、几个变了(变了就中止) */
  sourceRecheck?: { checked: number; changed: string[] };
  /** 换清单之前对复用件的再核:查了几片、几片不在了(已重写)、几片被改了(中止) */
  reusedRecheck?: { checked: number; missing: string[]; changed: string[] };
}

/**
 * 报告(JSON)。字段只增不改:mode、isRealProject、writePhase、requested、skippedAlreadyInStore、chapters、plan、store、
 * applied、guards、failure 是与驱动脚本约定的字段;其余是留痕。requested 是请求的章数(与主导入器报告同型),
 * 各章的目录名在 requestedChapters。全部跳过时 chapters 为空数组、报告的 mode 记 plan、不建锁、不写盘
 * (与主导入器「0 章需导入」同款)。
 */
export interface RestoreReport {
  mode: "plan" | "apply";
  batchLabel: string;
  projectDir: string;
  projectId: string;
  targetDir: string;
  isRealProject: boolean;
  appRunning: boolean;
  requested: number;
  requestedChapters: string[];
  skippedAlreadyInStore: string[];
  chapters: ReportChapter[];
  store: { version: number; manifestShardsBefore: number; manifestBytesBefore: number; manifestSha256Before: string };
  plan: {
    newShards: string[];
    totalNewShards: number;
    manifestShardsAfter: number;
    manifestOthersUnchanged: boolean;
    chapterIndexUnchanged: boolean;
    activeChapterUnchanged: boolean;
    versionUnchanged: boolean;
  };
  /** 实写才有:planned=开写前报告已落盘;verified=写完复核过;aborted=清单换上之前中止(存盘回到写前);failed=清单换上之后出错 */
  writePhase?: WritePhase;
  applied?: {
    /** 本次新写到盘上的分片名(盘上已有且逐字节相同、没有重写的不算,见 reused) */
    written: string[];
    manifestShardsAfter: number;
    verified: boolean;
    /** VOL1_FULL_READ_CHECK 的结果;没开就没有这个键 */
    fullReadOk?: boolean;
    chaptersVerified: number;
    reused?: string[];
    /** 原打算复用、换清单之前再核时已不在盘上、本次重写的分片(也在 written 里) */
    rewritten?: string[];
    /** 清单换上之前中止时,已从盘上撤掉的分片名 */
    rolledBack?: string[];
  };
  /** 实写阶段各道保险的核对结果(取到锁之后才有) */
  guards?: RestoreGuards;
  /** 写前清单留底(实写才有;清单没换就中止时带 removed) */
  manifestBackup?: ManifestBackupInfo;
  /** 清单换上之后出错时的现场与回退办法(只在 writePhase=failed 时有) */
  recovery?: RestoreRecovery;
  /** 中止或失败的原因(成功时没有) */
  failure?: string;
}

export interface RestoreDeps {
  projectDir: string;
  projectId: string;
  /** 存盘目录(入口按应用同一套路径解析算出,并已过 checkStoreDir) */
  targetDir: string;
  /** 入口按真实路径判定(resolveIsRealProject) */
  isRealProject: boolean;
  /** 备份夹的 chapters 目录(VOL1_BACKUP_CHAPTERS) */
  backupChaptersDir: string;
  batchLabel: string;
  apply: boolean;
  fullReadCheck: boolean;
  /** 报告落盘路径;"" = 不落报告(实写时必须有) */
  reportPath: string;
  snapshotRoot: string;
  /** 查应用是否在驾,返回命中的进程行;每次调用都现查 */
  checkAppRunning: () => string[];
  // ---- 应用侧能力(入口注入;测试用真函数) ----
  parseStoryboardTable: AppParseStoryboardTable;
  toStoryboardItems: AppToStoryboardItems;
  /** 应用的规划器 */
  planShards: (awd: WorkItem[], rows: Row[], version: number) => PlannedFile[];
  isSafeShardName: (name: string) => boolean;
  /** 应用的整库读取接口(VOL1_FULL_READ_CHECK) */
  readWholeStore?: () => { agentWorkData: unknown[]; storyboards: unknown[] } | null;
  // ---- 只给测试改的三项;入口不传 ----
  /** 要处理的章;缺省 = 方案 A 六章 + 方案 C 两章 */
  requested?: Readonly<Record<RestoreKind, readonly number[]>>;
  /** 取证预期行数;缺省 = EXPECTED_ROWS */
  expectedRows?: Readonly<Record<number, number>>;
  /** 清单换上之后、写后复核之前调用一次:用来在这段窗口里把盘上弄坏,证明复核的各个条件真的在起作用。它抛错就按「清单换上之后出错」处理。 */
  afterManifestSwap?: () => void;
  log?: (text: string) => void;
  now?: () => Date;
}

/** 一章备好的数据(出计划之前的一切都已核对过)。 */
interface PreparedChapter {
  n: number;
  id: string;
  kind: RestoreKind;
  /** 要登记的分镜行 */
  rows: Row[];
  /** 要登记的剧本条目(gap 三条;regenerate 为空) */
  entries: WorkItem[];
  sourceScript: { entryId: string; updatedAt: number };
  sourceSha256: Record<string, string>;
  parseWarnings?: number;
  previousSourceScripts?: unknown[];
}

/** 读过的一个源件:盘上路径与当时的哈希(换清单之前再核用)。 */
interface SourceFile { file: string; sha256: string }
type SourceHashMap = Map<string, SourceFile>;

// ---------- 小工具 ----------
// stable、canonical、errorText、recordString、写报告这五个小件在 three_artifacts_ingest_1129.lib.ts 里没有导出,
// 照抄过来(那边 :222–243、:835–837)。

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

/** 有限数字才算(UpdatedAt、序号这一类);NaN、字符串数字都不算。 */
function recordNumber(item: unknown, field: string): number | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const value = (item as Record<string, unknown>)[field];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function writeReportFile(report: RestoreReport, reportPath: string): void {
  writeAtomicSync(reportPath, JSON.stringify(report, null, 1));
}

/** 读一个源件的字节并记下哈希(换清单之前要再核一遍),返回文本。 */
function readSource(file: string, sourceHashes: SourceHashMap, label: string): string {
  const raw = fs.readFileSync(file);
  sourceHashes.set(label, { file, sha256: sha256Hex(raw) });
  return raw.toString("utf8");
}

/**
 * 最新条目单源选择器:照抄 frontend/lib/studio/workflow-helpers.ts 的 latestAgentWorkEntry(:86–100)——
 * 按 updatedAt 取最新,平局取数组序靠后(与数组序是不是时间序无关)。
 */
function latestEntry(items: readonly unknown[], key: string, episodeId: string): Record<string, unknown> | undefined {
  let best: Record<string, unknown> | undefined;
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (record.key !== key || record.episodeId !== episodeId) continue;
    if (!best || (record.updatedAt as number) >= (best.updatedAt as number)) best = record;
  }
  return best;
}

// ---------- 章目录名(硬约束 3) ----------

const CHAPTER_SHARD_RE = /^chapters\/(chapter-(\d+))\/[^/]+$/;

/** 从清单登记的分片名里数出每个章号对应的章目录名(不补零、不归一:清单写几位就是几位)。 */
export function chapterDirNamesByNumber(shards: readonly string[]): Map<number, Set<string>> {
  const byNumber = new Map<number, Set<string>>();
  for (const name of shards) {
    const match = CHAPTER_SHARD_RE.exec(name);
    if (!match) continue;
    const number = Number.parseInt(match[2]!, 10);
    const names = byNumber.get(number) ?? new Set<string>();
    names.add(match[1]!);
    byNumber.set(number, names);
  }
  return byNumber;
}

/**
 * 第 n 章的章目录名与 episodeId:以清单里该章现有分片的目录名为准(卷一三位:chapter-006;别的卷四位:chapter-1558)。
 * 清单里没有这一章的任何分片,或者同一章号有两个目录名(chapter-006 与 chapter-0006 并存),都拒绝——不自己补零,不猜。
 */
export function resolveChapterId(shards: readonly string[], n: number): string {
  const names = chapterDirNamesByNumber(shards).get(n);
  if (!names || names.size === 0) throw new Error(`清单里没有任何分片落在第 ${n} 章的目录下,章目录名无从取(本工具不自己补零),拒绝`);
  if (names.size > 1) throw new Error(`第 ${n} 章在清单里有两个章目录名:${[...names].sort().join("、")},不敢猜用哪个,拒绝`);
  return [...names][0]!;
}

/** 清单里这一章某个域的已登记分片(按目录名 + 域片段的前缀查)。 */
export function registeredShardsOf(shards: readonly string[], chapterId: string, slug: string): string[] {
  const prefix = `chapters/${chapterId}/${slug}-`;
  return shards.filter((name) => name.startsWith(prefix));
}

/** 要处理的章:两类章号并成升序去重的一串;同一章号同时出现在两类里就拒。 */
export function normalizeRequested(requested?: RestoreDeps["requested"]): Array<{ n: number; kind: RestoreKind }> {
  const source = requested ?? { regenerate: REGENERATE_NUMBERS, gap: GAP_NUMBERS };
  const out: Array<{ n: number; kind: RestoreKind }> = [];
  const seen = new Map<number, RestoreKind>();
  for (const kind of ["regenerate", "gap"] as const) {
    for (const n of source[kind]) {
      if (!Number.isInteger(n) || n <= 0) throw new Error(`章号必须是正整数:${String(n)}`);
      const prior = seen.get(n);
      if (prior && prior !== kind) throw new Error(`第 ${n} 章同时列在 ${prior} 与 ${kind} 两类里,拒绝`);
      if (prior) continue;
      seen.set(n, kind);
      out.push({ n, kind });
    }
  }
  return out.sort((a, b) => a.n - b.n);
}

// ---------- 方案 A:由在役分镜表文本生成行(纯函数,应用函数从入参进) ----------

export interface RegenerateBuild {
  rows: Row[];
  sourceScript: { entryId: string; updatedAt: number };
  identity: { sourceId: string; revision: number };
  tableEntryId: string;
  tableEntries: number;
  draftEntries: number;
  parseWarnings: number;
}

/**
 * 六章的做法:在役分镜表文本 → 应用解析函数 → 分镜行。入参与应用的生成段逐项对齐(useProductionPlanningActions.ts:540–567):
 * 角色表 = 本章 entityExtractions.characters;章身份 = 本章 novelChapters 条目的 sourceId 与 revision;unknownSpeaker 传
 * "narrator";sourceScript = 本章最新 scriptDraft 条目的 id 与 updatedAt。
 * 任何一样取不到、解析有错、行身份不对,都抛错(不绕)。
 */
export function buildRegenerateRows(input: {
  chapterId: string;
  agentWorkData: unknown[];
  entityExtractions: unknown[];
  novelChapters: unknown[];
  parseStoryboardTable: AppParseStoryboardTable;
  toStoryboardItems: AppToStoryboardItems;
}): RegenerateBuild {
  const { chapterId } = input;
  const novel = input.novelChapters.find((item) => recordString(item, "id") === chapterId);
  if (!novel) throw new Error(`${chapterId}:存盘里没有本章的 novelChapters 条目,章身份(sourceId 与 revision)无从取,拒绝`);
  const identity = { sourceId: recordString(novel, "sourceId") ?? chapterId, revision: recordNumber(novel, "revision") ?? 1 };

  const table = latestEntry(input.agentWorkData, "storyboardTable", chapterId);
  if (!table) throw new Error(`${chapterId}:存盘里没有本章的 storyboardTable 条目(在役分镜表文本),无从生成分镜行,拒绝`);
  const tableText = table.data;
  if (typeof tableText !== "string" || tableText.trim() === "") throw new Error(`${chapterId}:在役分镜表文本不是非空字符串,拒绝`);
  const tableEntryId = recordString(table, "id");
  if (!tableEntryId) throw new Error(`${chapterId}:storyboardTable 条目没有字符串 id,拒绝`);

  const draft = latestEntry(input.agentWorkData, "scriptDraft", chapterId);
  if (!draft) throw new Error(`${chapterId}:存盘里没有本章的 scriptDraft 条目,分镜行的 sourceScript 无从对齐,拒绝`);
  const draftId = recordString(draft, "id");
  const draftUpdatedAt = recordNumber(draft, "updatedAt");
  if (!draftId || draftUpdatedAt === null) throw new Error(`${chapterId}:scriptDraft 条目的 id 或 updatedAt 不合法,拒绝`);

  // 与应用生成时同一道门:解析出错即拒(应用:throw new Error(`分镜表结构无效:${parsed.errors.join(";")}`))。告警不拦,与应用一样。
  const parsed = input.parseStoryboardTable(tableText, chapterId, { requireShotSemantics: true });
  if (!Array.isArray(parsed.rows)) throw new Error(`${chapterId}:应用解析函数没有给出 rows 数组,拒绝`);
  if (parsed.errors.length > 0) {
    throw new Error(`${chapterId}:在役分镜表文本过不了应用自己的解析(与应用生成时同一道门),拒绝:${parsed.errors.slice(0, 3).join(";")}${parsed.errors.length > 3 ? "…" : ""}`);
  }
  const extraction = input.entityExtractions.find((item) => recordString(item, "episodeId") === chapterId);
  const rawCharacters = extraction ? (extraction as Record<string, unknown>).characters : undefined;
  const characters = Array.isArray(rawCharacters) ? rawCharacters : [];

  const sourceScript = { entryId: draftId, updatedAt: draftUpdatedAt };
  const items = input.toStoryboardItems(parsed.rows, chapterId, characters, identity, { unknownSpeaker: "narrator", sourceScript });
  if (!Array.isArray(items) || items.length !== parsed.rows.length) {
    throw new Error(`${chapterId}:应用行生成函数给出 ${Array.isArray(items) ? items.length : "非数组"} 行,解析出 ${parsed.rows.length} 行,拒绝`);
  }
  // 行身份逐行核对:id = sb-<章>-<三位序号>、序号 1..N 连续、episodeId = 本章、sourceScript = 上面那条草稿。
  items.forEach((item, offset) => {
    const expectedId = `sb-${chapterId}-${String(offset + 1).padStart(3, "0")}`;
    if (!item || typeof item !== "object" || item.id !== expectedId || item.index !== offset + 1 || recordString(item, "episodeId") !== chapterId) {
      throw new Error(`${chapterId}:生成的第 ${offset + 1} 行身份不对(id=${recordString(item, "id")},index=${String(item?.index)},episodeId=${String(recordString(item, "episodeId"))}),应为 ${expectedId},拒绝`);
    }
    if (canonical(item.sourceScript) !== canonical(sourceScript)) throw new Error(`${chapterId}:生成的第 ${offset + 1} 行的 sourceScript 没有对齐草稿条目,拒绝`);
  });
  return {
    rows: items, sourceScript, identity, tableEntryId,
    tableEntries: input.agentWorkData.filter((item) => recordString(item, "key") === "storyboardTable").length,
    draftEntries: input.agentWorkData.filter((item) => recordString(item, "key") === "scriptDraft").length,
    parseWarnings: parsed.warnings.length,
  };
}

// ---------- 方案 C:补字段 + 对齐指纹(只认显式路径) ----------

const BACKUP_SHARD_RE = /^(agent-work-data|storyboards)-\d{3}-[0-9a-f]+\.json$/;
const GAP_REQUIRED_KEYS: readonly string[] = ["id", "key", "data", "updatedAt"];

export interface GapBuild {
  /** 补齐字段的剧本条目(id、updatedAt、data 与备份逐字相同) */
  entries: WorkItem[];
  /** sourceScript 对齐后的分镜行 */
  rows: Row[];
  /** 备份里的原值,留痕与核对用 */
  original: { entries: Record<string, unknown>[]; rows: Row[] };
  sourceScript: { entryId: string; updatedAt: number };
  /** 条目补上的 sourceId(= 本章分镜行的 sourceId) */
  sourceId: string;
  /** 读过的备份件(相对备份夹 chapters 目录) */
  files: string[];
}

/**
 * 两章的做法:读备份夹 <backupChaptersDir>/<章目录名>/ 下的剧本条目片与分镜片。
 *   条目:恰好 scriptDraft、directorPlan、storyboardTable 各一条;原键恰好是 id、key、data、updatedAt 四个(多一个键就拒:
 *         不敢丢,也不敢带着来路不明的值入库)。保持原值,补上 episodeId、sourceId、revision=1、createdAt(=updatedAt)。
 *   分镜行:逐行 episodeId = 本章、序号 1..N 连续升序、id 唯一、sourceId 全章一致;除 sourceScript 外逐字段保持备份原值,
 *         sourceScript 统一改指 gap 草稿条目 { entryId: scriptDraft 的 id, updatedAt: scriptDraft 的 updatedAt }。
 * 任何一条不满足都抛错(不绕、不改条目编号去迁就旧行)。sourceHashes 给了就把读过的备份件哈希记进去。
 */
export function buildGapChapter(input: { chapterId: string; backupChaptersDir: string; sourceHashes?: SourceHashMap }): GapBuild {
  const { chapterId } = input;
  const dir = path.join(input.backupChaptersDir, chapterId);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(dir);
  } catch {
    throw new Error(`${chapterId}:备份夹里没有这一章的目录(${dir}),拒绝`);
  }
  if (!stat.isDirectory()) throw new Error(`${chapterId}:备份夹里的 ${dir} 不是目录,拒绝`);
  const files = fs.readdirSync(dir).filter((name) => BACKUP_SHARD_RE.test(name)).sort();
  const read = (slug: string, domain: string): unknown[] => {
    const picked = files.filter((name) => name.startsWith(`${slug}-`));
    if (picked.length === 0) throw new Error(`${chapterId}:备份夹 ${dir} 里没有 ${slug}-*.json,拒绝`);
    return picked.flatMap((name) => {
      const text = input.sourceHashes
        ? readSource(path.join(dir, name), input.sourceHashes, `${chapterId}/${name}`)
        : fs.readFileSync(path.join(dir, name), "utf8");
      return itemsOfShardContent(text, domain);
    });
  };
  const originalEntries = read(AWD, DOMAIN_AWD).map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${chapterId}:备份里的剧本条目不是对象,拒绝`);
    return item as Record<string, unknown>;
  });
  const originalRows = read(SB, DOMAIN_SB).map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${chapterId}:备份里的分镜行不是对象,拒绝`);
    return item as Row;
  });

  // 条目:三条,三个 key 各一条,原键只有那四个。
  const keys = originalEntries.map((entry) => entry.key);
  const keysOk = originalEntries.length === GAP_ENTRY_KEYS.length && GAP_ENTRY_KEYS.every((key) => keys.filter((item) => item === key).length === 1);
  if (!keysOk) throw new Error(`${chapterId}:备份里的剧本条目应恰好是 ${GAP_ENTRY_KEYS.join("/")} 各一条,实际 ${originalEntries.length} 条(key=${JSON.stringify(keys)}),拒绝`);
  // 分镜行的 sourceId:全章同一个,条目的 sourceId 就取它。
  if (originalRows.length === 0) throw new Error(`${chapterId}:备份里的分镜片没有行,拒绝`);
  const sourceIds = new Set(originalRows.map((row) => recordString(row, "sourceId")));
  if (sourceIds.size !== 1 || sourceIds.has(null)) throw new Error(`${chapterId}:备份分镜行的 sourceId 不全相同(${JSON.stringify([...sourceIds])}),条目的 sourceId 无从取,拒绝`);
  const sourceId = [...sourceIds][0] as string;

  const entries: WorkItem[] = originalEntries.map((entry) => {
    for (const key of GAP_REQUIRED_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(entry, key)) throw new Error(`${chapterId}:备份剧本条目缺 ${key}(id=${String(entry.id)}),拒绝`);
    }
    for (const key of Object.keys(entry)) {
      if (!GAP_REQUIRED_KEYS.includes(key)) throw new Error(`${chapterId}:备份剧本条目带着约定之外的键 ${key}(id=${String(entry.id)}),不敢丢也不敢带,拒绝`);
    }
    const id = recordString(entry, "id");
    const key = recordString(entry, "key");
    const data = entry.data;
    const updatedAt = recordNumber(entry, "updatedAt");
    if (!id || !key || typeof data !== "string" || updatedAt === null) {
      throw new Error(`${chapterId}:备份剧本条目的 id/key/data/updatedAt 不合法(id=${String(entry.id)}),拒绝`);
    }
    return { ...entry, id, key, data, updatedAt, episodeId: chapterId, sourceId, revision: 1, createdAt: updatedAt };
  });

  // 分镜行:逐行归属、序号、唯一性。
  originalRows.forEach((row, offset) => {
    if (row.episodeId !== chapterId) throw new Error(`${chapterId}:备份分镜第 ${offset + 1} 行的 episodeId=${JSON.stringify(row.episodeId) ?? "undefined"},应为 ${chapterId}(不绕断言),拒绝`);
    if (typeof row.id !== "string" || row.id === "") throw new Error(`${chapterId}:备份分镜第 ${offset + 1} 行没有字符串 id,拒绝`);
    if (row.index !== offset + 1) throw new Error(`${chapterId}:备份分镜行序号不是 1..N 连续升序(第 ${offset + 1} 行 index=${String(row.index)}),拒绝`);
  });
  if (new Set(originalRows.map((row) => row.id)).size !== originalRows.length) throw new Error(`${chapterId}:备份分镜行的 id 有重复(那就是两套行),拒绝`);

  const draft = entries.find((entry) => entry.key === "scriptDraft")!;
  const sourceScript = { entryId: draft.id, updatedAt: draft.updatedAt };
  const rows = originalRows.map((row) => ({ ...row, sourceScript }));
  return { entries, rows, original: { entries: originalEntries, rows: originalRows }, sourceScript, sourceId, files };
}

// ---------- 规划产物核对 ----------

export interface PlannedRestoreCheck { ok: boolean; reason: string }

const PLANNED_NAME_RE = /^chapters\/(chapter-\d+)\/(agent-work-data|storyboards)-\d{3}-[0-9a-f]+\.json$/;

/**
 * 保险 3(照主导入器 checkPlannedShards 的骨架改:章目录名不限定位数、按 kind 定每章该有哪些域):
 * 规划器产物必须全部落在本批章的 chapters/<章目录名>/(agent-work-data|storyboards)- 之内、每一片都过应用的
 * isSafeShardFileName(一片一片都问,不因前一片不安全就跳过后面的)、名唯一、不撞现有名;
 * 每片的正文恰好一个域、与文件名里的域一致、非空(空片、串了域的片、读不出 JSON 的片都不过);
 * 每章的分镜片读回来与喂进去的行逐字相同(= 这一章只登记这一套行),gap 章的条目片读回来与喂进去的条目逐字相同;
 * regenerate 章不许有条目片、gap 章不许缺条目片;片数对不上(落错章、落错域)一律不过。
 */
export function checkPlannedRestore(input: {
  planned: PlannedFile[];
  chapters: ReadonlyArray<{ id: string; kind: RestoreKind; rows: readonly Row[]; entries: readonly WorkItem[] }>;
  existingNames: ReadonlySet<string>;
  isSafeShardName: (name: string) => boolean;
}): PlannedRestoreCheck {
  const { planned, chapters, existingNames, isSafeShardName } = input;
  const byId = new Map(chapters.map((chapter) => [chapter.id, chapter]));
  const matches = planned.map((file) => PLANNED_NAME_RE.exec(file.name));
  const safeNames = planned.map((file) => isSafeShardName(file.name));
  const namesLegal = matches.every((match, index) => !!match && byId.has(match[1]!) && safeNames[index] === true);
  const contentOk = planned.every((file, index) => {
    const match = matches[index];
    if (!match) return false;
    const domain = match[2] === AWD ? DOMAIN_AWD : DOMAIN_SB;
    let parsed: { state?: unknown } | null = null;
    try {
      parsed = JSON.parse(file.content) as { state?: unknown };
    } catch {
      return false;
    }
    const state = parsed?.state;
    if (!state || typeof state !== "object" || Array.isArray(state)) return false;
    const keys = Object.keys(state);
    const items = (state as Record<string, unknown>)[domain];
    return keys.length === 1 && keys[0] === domain && Array.isArray(items) && items.length > 0;
  });
  const dupWithExisting = planned.filter((file) => existingNames.has(file.name)).map((file) => file.name);
  const nameUniq = new Set(planned.map((file) => file.name)).size === planned.length;
  const filesOf = (id: string, slug: string): PlannedFile[] =>
    planned.filter((file) => file.name.startsWith(`chapters/${id}/${slug}-`)).sort((left, right) => (left.name < right.name ? -1 : 1));
  const itemsOf = (files: PlannedFile[], domain: string): unknown[] =>
    files.flatMap((file) => {
      try {
        return itemsOfShardContent(file.content, domain);
      } catch {
        return [null];
      }
    });
  let roundTrip = true;
  let shape = true;
  let accounted = 0;
  for (const chapter of chapters) {
    const sbFiles = filesOf(chapter.id, SB);
    const awdFiles = filesOf(chapter.id, AWD);
    accounted += sbFiles.length + awdFiles.length;
    if (canonical(itemsOf(sbFiles, DOMAIN_SB)) !== canonical(chapter.rows)) roundTrip = false;
    if (canonical(itemsOf(awdFiles, DOMAIN_AWD)) !== canonical(chapter.entries)) roundTrip = false;
    if (sbFiles.length === 0) shape = false;
    if (chapter.kind === "gap" ? awdFiles.length === 0 : awdFiles.length > 0) shape = false;
  }
  const allAccounted = accounted === planned.length;
  const ok = namesLegal && nameUniq && dupWithExisting.length === 0 && roundTrip && shape && contentOk && allAccounted;
  return {
    ok,
    reason: ok
      ? ""
      : `产物名合法=${namesLegal}; 名唯一=${nameUniq}; 撞现有名=${dupWithExisting.length}(${dupWithExisting.slice(0, 3).join(",")}); 条目逐字往返=${roundTrip}; 每章域形状=${shape}; 片内容形状=${contentOk}; 片数对得上=${allAccounted}`,
  };
}

/** 喂给应用规划器的落盘串:只放非空的域(空数组域会被规划器当成 core 键另出一片)。 */
export function plannerInput(awd: readonly WorkItem[], rows: readonly Row[], version: number): string {
  const state: Record<string, unknown> = {};
  if (awd.length > 0) state.agentWorkData = awd;
  if (rows.length > 0) state.storyboards = rows;
  return JSON.stringify({ state, version });
}

// ---------- 失败现场的回退办法 ----------
// recoverySteps 与 describeRecovery 照主导入器抄写(three_artifacts_ingest_1129.lib.ts :839–876;那边没有导出),只换了工具名与重跑提示。

function recoverySteps(input: {
  projectDir: string;
  targetDir: string;
  manifestShardsBefore: number;
  writtenCount: number;
  reusedCount: number;
  manifestBackupPath: string;
  snapshotDir: string;
}): string[] {
  const steps = ["保持应用退出,确认没有导入器/恢复工具在跑;回退做完之前不要启动应用、不要手工改分片。"];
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
  steps.push(`回退之后跑 python3 -I -B apps/build/scripts/store_snapshot_guard.py audit,登记数应回到写前的 ${input.manifestShardsBefore};查清这次失败的原因之后再重跑(已在位的章会跳过)。`);
  return steps;
}

/** 清单换上之后出错的现场与回退办法,拼成一段人读的文字(报告 failure 字段与抛出的错误消息里都是它)。 */
function describeRecovery(recovery: RestoreRecovery): string {
  const now = recovery.manifestShardsNow === null ? "(清单读不出)" : `${recovery.manifestShardsNow} 片`;
  return [
    "清单已换上,本次没有再动存盘;回退由人工做,恢复工具不自动回滚真存盘。",
    `现场:存盘清单现在登记 ${now}(写前 ${recovery.manifestShardsBefore} 片);本次新写 ${recovery.written.length} 片、复用 ${recovery.reused.length} 片,都在 ${recovery.targetDir} 下(名单见报告 applied);` +
      `写前清单留底 ${recovery.manifestBackupPath || "(没有留成)"}${recovery.snapshotDir ? `;写前快照 ${recovery.snapshotDir}` : ""}。`,
    "回退办法:",
    ...recovery.steps.map((step, index) => `  ${index + 1}. ${step}`),
  ].join("\n");
}

// ---------- 出计划之前的逐章备料 ----------

/** 六章:从存盘里本章已登记的分片读出条目、角色表、章条目,交应用函数生成行。读过的分片哈希记进 sourceHashes。 */
function prepareRegenerate(
  deps: Pick<RestoreDeps, "targetDir" | "parseStoryboardTable" | "toStoryboardItems">,
  shards: readonly string[],
  n: number,
  chapterId: string,
  sourceHashes: SourceHashMap,
): PreparedChapter {
  const readDomain = (slug: string, domain: string): unknown[] =>
    registeredShardsOf(shards, chapterId, slug).flatMap((name) => itemsOfShardContent(readSource(path.join(deps.targetDir, name), sourceHashes, name), domain));
  const built = buildRegenerateRows({
    chapterId,
    agentWorkData: readDomain(AWD, DOMAIN_AWD),
    entityExtractions: readDomain("entity-extractions", "entityExtractions"),
    novelChapters: readDomain("novel-chapters", "novelChapters"),
    parseStoryboardTable: deps.parseStoryboardTable,
    toStoryboardItems: deps.toStoryboardItems,
  });
  const prefix = `chapters/${chapterId}/`;
  return {
    n, id: chapterId, kind: "regenerate",
    rows: built.rows, entries: [], sourceScript: built.sourceScript,
    sourceSha256: Object.fromEntries([...sourceHashes].filter(([label]) => label.startsWith(prefix)).map(([label, source]) => [label, source.sha256])),
    parseWarnings: built.parseWarnings,
  };
}

/** 两章:从备份夹读条目与分镜行,补字段、对齐指纹。读过的备份件哈希记进 sourceHashes。 */
function prepareGap(deps: RestoreDeps, n: number, chapterId: string, sourceHashes: SourceHashMap): PreparedChapter {
  const built = buildGapChapter({ chapterId, backupChaptersDir: deps.backupChaptersDir, sourceHashes });
  const prefix = `${chapterId}/`;
  return {
    n, id: chapterId, kind: "gap",
    rows: built.rows, entries: built.entries, sourceScript: built.sourceScript,
    sourceSha256: Object.fromEntries([...sourceHashes].filter(([label]) => label.startsWith(prefix)).map(([label, source]) => [label, source.sha256])),
    previousSourceScripts: built.original.rows.map((row) => row.sourceScript),
  };
}

// ---------- 主流程 ----------

/**
 * 整条恢复流程。计划模式(apply=false)零写盘:不建锁、不碰项目目录,只把报告落到 reportPath(若给了)。
 * 出计划之前的任何拒绝都是抛错、不落报告(与主导入器同款);取到锁之后的中止/失败都落报告并抛错。
 */
export function runRestore(deps: RestoreDeps): RestoreReport {
  const log = deps.log ?? ((text: string) => process.stdout.write(text));
  const manifestPath = path.join(deps.targetDir, "manifest.json");
  const requested = normalizeRequested(deps.requested);
  const expectedRows = deps.expectedRows ?? EXPECTED_ROWS;

  // 报告不得落进存盘目录:存盘里只许本工具写分片与清单。
  if (deps.reportPath && reportPathInsideStore({ reportPath: deps.reportPath, storeDir: deps.targetDir })) {
    throw new Error(`中止:报告路径落在存盘目录内(${deps.reportPath})。存盘里只许写分片与清单,报告请落到存盘之外(如 backups/store/ 下)`);
  }

  // 保险 1:起点查在驾。
  const runningAtStart = deps.checkAppRunning();
  if (runningAtStart.length > 0 && deps.isRealProject) {
    throw new Error(`应用正在运行,不写真存盘。请先退出应用:\n  ${runningAtStart.join("\n  ")}`);
  }
  if (!fs.existsSync(manifestPath)) throw new Error(`存盘清单不存在: ${manifestPath}`);
  const manifestBytesBefore = fs.readFileSync(manifestPath);
  const manifestBefore = JSON.parse(manifestBytesBefore.toString("utf8")) as Manifest;
  if (!Array.isArray(manifestBefore.shards)) throw new Error("清单没有 shards 数组,拒绝");
  const shardsBefore: string[] = manifestBefore.shards;
  const version = typeof manifestBefore.version === "number" ? manifestBefore.version : 11;
  const existing = new Set<string>(shardsBefore);
  const storeInfo = {
    version,
    manifestShardsBefore: shardsBefore.length,
    manifestBytesBefore: manifestBytesBefore.length,
    manifestSha256Before: sha256Hex(manifestBytesBefore),
  };

  // 逐章定位、读源件、备数据。章目录名取自清单(硬约束 3);已在位的章跳过(幂等)。
  const sourceHashes: SourceHashMap = new Map();
  const skippedAlreadyInStore: string[] = [];
  const prepared: PreparedChapter[] = [];
  const requestedChapters: string[] = [];
  for (const target of requested) {
    const chapterId = resolveChapterId(shardsBefore, target.n);
    requestedChapters.push(chapterId);
    const hasSb = registeredShardsOf(shardsBefore, chapterId, SB).length > 0;
    const hasAwd = registeredShardsOf(shardsBefore, chapterId, AWD).length > 0;
    // 六章:已有分镜片 = 已在位,跳过。两章:已有剧本条目片 = 已在位,跳过。
    if (target.kind === "regenerate" ? hasSb : hasAwd) {
      skippedAlreadyInStore.push(chapterId);
      continue;
    }
    // 保险 4:同一章不许登记两套行——两章若已有分镜片却没有条目片,再并入就是第二套行,拒绝。
    if (hasSb) throw new Error(`${chapterId}:清单里已有本章的分镜分片、却没有剧本条目分片;再并入就成了同一章两套行,拒绝`);
    const chapter = target.kind === "regenerate"
      ? prepareRegenerate(deps, shardsBefore, target.n, chapterId, sourceHashes)
      : prepareGap(deps, target.n, chapterId, sourceHashes);
    // 取证交叉核对:行数与取证预期不符,说明源件或解析函数变过,拒绝。
    const expected = expectedRows[target.n];
    if (expected !== undefined && chapter.rows.length !== expected) {
      throw new Error(`${chapterId}:本次算出 ${chapter.rows.length} 行,与取证预期的 ${expected} 行不符(在役文本、备份件或解析函数自取证之后变过),拒绝`);
    }
    prepared.push(chapter);
  }

  const identity = {
    batchLabel: deps.batchLabel, projectDir: deps.projectDir, projectId: deps.projectId, targetDir: deps.targetDir,
    isRealProject: deps.isRealProject, appRunning: runningAtStart.length > 0,
  };
  if (prepared.length === 0) {
    const report0: RestoreReport = {
      mode: "plan", ...identity,
      requested: requested.length, requestedChapters, skippedAlreadyInStore, chapters: [],
      store: storeInfo,
      plan: { newShards: [], totalNewShards: 0, manifestShardsAfter: shardsBefore.length, manifestOthersUnchanged: true, chapterIndexUnchanged: true, activeChapterUnchanged: true, versionUnchanged: true },
    };
    if (deps.reportPath) writeReportFile(report0, deps.reportPath);
    log(`${JSON.stringify(report0, null, 1)}\n`);
    log(`[vol1-restore] 0 章需恢复(全部已在位),存盘无变化。 skipped=${skippedAlreadyInStore.length}\n`);
    return report0;
  }

  // 保险 3:交给规划器切分,核对产物。
  const awdAll = prepared.flatMap((chapter) => chapter.entries);
  const rowsAll = prepared.flatMap((chapter) => chapter.rows);
  const planned = deps.planShards(awdAll, rowsAll, version);
  const planCheck = checkPlannedRestore({ planned, chapters: prepared, existingNames: existing, isSafeShardName: deps.isSafeShardName });
  if (!planCheck.ok) throw new Error(`中止不写: ${planCheck.reason}`);

  // 清单:按名并入(只增)。
  const newNames = planned.map((file) => file.name);
  const merge = mergeManifestAddOnly(manifestBefore, newNames);
  const chapterMeta: ReportChapter[] = prepared.map((chapter) => ({
    id: chapter.id, n: chapter.n, kind: chapter.kind, rows: chapter.rows.length,
    shards: newNames.filter((name) => name.startsWith(`chapters/${chapter.id}/`)),
    rowsExpected: expectedRows[chapter.n] ?? null,
    sourceScript: chapter.sourceScript,
    sourceSha256: chapter.sourceSha256,
    ...(chapter.parseWarnings !== undefined ? { parseWarnings: chapter.parseWarnings } : {}),
    ...(chapter.previousSourceScripts !== undefined ? { previousSourceScripts: chapter.previousSourceScripts } : {}),
  }));
  const report: RestoreReport = {
    mode: deps.apply ? "apply" : "plan", ...identity,
    requested: requested.length, requestedChapters, skippedAlreadyInStore, chapters: chapterMeta,
    store: storeInfo,
    plan: {
      newShards: newNames, totalNewShards: newNames.length,
      manifestShardsAfter: merge.next.shards.length,
      manifestOthersUnchanged: merge.othersUnchanged, chapterIndexUnchanged: merge.chapterIndexUnchanged,
      activeChapterUnchanged: merge.activeChapterUnchanged, versionUnchanged: merge.versionUnchanged,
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
    log(`[vol1-restore] 计划模式,未写盘:${prepared.length} 章需恢复,新增 ${newNames.length} 片,清单 ${shardsBefore.length} → ${merge.next.shards.length}。 skipped=${skippedAlreadyInStore.length}\n`);
    return report;
  }

  // ================= 实写阶段 =================
  // I4:开写之前要把新片名清单落到报告文件,所以实写必须有报告路径。
  if (!deps.reportPath) throw new Error("实写必须用 VOL1_REPORT_JSON 指定报告落盘路径:开写之前要先把将要写的新分片名清单落到报告文件");
  // 写前核对:本次只写新名,不覆盖任何已有文件——撤回时才敢只删本次新建的。
  // 盘上已有同名未登记文件:逐字节相同(上次写到一半断了的残件)就复用;内容不同就中止,交人看。
  const onDisk = inspectPlannedTargets(deps.targetDir, planned);
  if (onDisk.conflicts.length > 0) {
    throw new Error(`中止不写:盘上已有同名分片且内容不同(未登记的旧件?),不覆盖:${onDisk.conflicts.slice(0, 3).join(",")}${onDisk.conflicts.length > 3 ? "…" : ""}。请先人工核对、移走这些文件`);
  }
  const toWrite = planned.filter((file) => !onDisk.reusable.has(file.name));
  // 复用件(上次中断留下的同名未登记残件):这里核的是「取锁之前」;换清单之前还要再核一次。
  const reusedFiles = planned.filter((file) => onDisk.reusable.has(file.name));
  const reused = new Set(reusedFiles.map((file) => file.name));
  // 原打算复用、换清单之前再核时已不在盘上、本次重写的分片(也在 written 里)。
  const rewritten: string[] = [];

  // W2:取排它锁(与主导入器同一个锁目录,两边互斥)。取不到就中止,此时尚未写任何东西。
  const lock: IngestLock = acquireIngestLock({ projectDir: deps.projectDir, batchLabel: deps.batchLabel, pid: process.pid, now: deps.now });
  const guards: RestoreGuards = { appRunningRechecks: [], lock: { dir: lock.dir, holderFile: lock.holderFile, released: false } };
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
  const reusedField = (): Pick<NonNullable<RestoreReport["applied"]>, "reused" | "rewritten"> => ({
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
    // 换清单之前留后手:写前清单的原始字节先落到 <项目目录>/backups/store/ 下(文件名带批次标签)。留底落不成就不换清单。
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
    // W3:换清单之前再核一次写前快照。第一次核对之后写盘的这几秒里外接盘可能被拔;清单一旦换上,回退全靠这份快照
    // (或上面的留底),所以动清单之前再看它一眼。演练目录不做,与第一次同理。
    if (deps.isRealProject) {
      const recheck = checkSnapshotInPlace({ snapshotRoot: deps.snapshotRoot, manifestSha256: sha256Hex(manifestBytesBefore) });
      guards.snapshotRecheck = recheck;
      if (!recheck.ok) throw new Error(`中止不写:换清单之前再核写前快照不过——${recheck.reason}(本次新写的分片已撤掉,存盘回到写前;外接盘恢复、快照合格后再重跑)`);
    }
    // 保险 5:清单比对②——写分片这几秒里,清单不许变。
    const manifestBytesNow = fs.readFileSync(manifestPath);
    const unchanged = manifestUnchanged(manifestBytesBefore, manifestBytesNow);
    guards.manifestRecheck = { unchanged, sha256AtStart: sha256Hex(manifestBytesBefore), sha256Now: sha256Hex(manifestBytesNow) };
    if (!unchanged) throw new Error("写分片期间存盘清单已变化,拒绝覆盖(本次新写的分片已撤掉)");
    // 源件再核:行与条目是从存盘里已登记的分片与备份件读出来的,读完这几秒里它们不许变(变了,按旧内容写进去的行
    // 就与盘上现状对不上)。逐个重算哈希,变了就中止。
    const sourceChanged = [...sourceHashes]
      .filter(([, source]) => {
        let now: string;
        try {
          now = sha256Hex(fs.readFileSync(source.file));
        } catch {
          return true;
        }
        return now !== source.sha256;
      })
      .map(([label]) => label);
    guards.sourceRecheck = { checked: sourceHashes.size, changed: sourceChanged };
    if (sourceChanged.length > 0) {
      throw new Error(`中止不写:读过的源件在换清单之前变了:${sourceChanged.slice(0, 3).join(",")}${sourceChanged.length > 3 ? "…" : ""}(本次新写的分片已撤掉,存盘回到写前)`);
    }
    // 复用件再核:取锁之前核过一次,写盘这几秒里它可能被动过;清单一换上就登记它,所以换清单之前再看一眼——
    // 不在了就重写并计入 written(中止撤回时一并撤掉);内容变了就中止,不覆盖。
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
      log(`[vol1-restore] 注意:${rewritten.length} 片原打算复用的分片在换清单之前已不在盘上,已重写并计入本次新写(有别的进程在写盘期间动过存盘,请查清):\n  ${rewritten.join("\n  ")}\n`);
    }
    writeAtomicSync(manifestPath, merge.rawNext);
    manifestSwapped = true;
    deps.afterManifestSwap?.();

    // 保险 7:写后复核。各个条件各算各的、都算到底:读不回的分片算该章不通过(不让一条 ENOENT 把其余条件的结果盖掉)。
    let manifestAfter: Manifest;
    try {
      manifestAfter = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
    } catch {
      manifestAfter = {} as Manifest;
    }
    const shardsAfter: unknown = manifestAfter?.shards;
    const shardsAfterList = Array.isArray(shardsAfter) ? (shardsAfter as string[]) : null;
    const missing = shardsAfterList ? shardsAfterList.filter((name) => !fs.existsSync(path.join(deps.targetDir, name))) : ["(清单读不出 shards 数组)"];
    const afterOthersSame = shardsAfterList !== null
      && shardsAfterList.length === shardsBefore.length + newNames.length
      && stable(shardsAfterList.slice(0, shardsBefore.length)) === stable(shardsBefore)
      && stable(shardsAfterList.slice(shardsBefore.length)) === stable(newNames);
    const chapterIndexSame = canonical(manifestAfter?.chapterIndex) === canonical(manifestBefore.chapterIndex);
    const activeChapterSame = canonical(manifestAfter?.activeChapterId) === canonical(manifestBefore.activeChapterId);
    const versionSame = manifestAfter?.version === manifestBefore.version;
    const readItems = (name: string, domain: string): unknown[] | null => {
      try {
        return itemsOfShardContent(fs.readFileSync(path.join(deps.targetDir, name), "utf8"), domain);
      } catch {
        return null;
      }
    };
    let chaptersVerified = 0;
    for (const chapter of chapterMeta) {
      const sbParts = chapter.shards.filter((name) => name.includes(`/${SB}-`)).map((name) => readItems(name, DOMAIN_SB));
      const awdParts = chapter.shards.filter((name) => name.includes(`/${AWD}-`)).map((name) => readItems(name, DOMAIN_AWD));
      if (sbParts.some((part) => part === null) || awdParts.some((part) => part === null)) continue;
      const sbBack = sbParts.flatMap((part) => part as unknown[]);
      const awdBack = awdParts.flatMap((part) => part as unknown[]);
      const fed = prepared.find((item) => item.id === chapter.id);
      if (fed && canonical(sbBack) === canonical(fed.rows) && canonical(awdBack) === canonical(fed.entries) && sbBack.length === chapter.rows) chaptersVerified++;
    }
    // 保险 8:VOL1_FULL_READ_CHECK——再用应用整库读取接口把存盘整份读一遍。
    let fullReadOk: boolean | undefined;
    if (deps.fullReadCheck) {
      try {
        const whole = deps.readWholeStore?.();
        const awdWhole = (whole?.agentWorkData ?? []) as WorkItem[];
        const sbWhole = (whole?.storyboards ?? []) as Row[];
        const restoredIds = chapterMeta.map((chapter) => chapter.id);
        // regenerate 章本来就有三条剧本条目(草稿/导演规划/分镜表),整库读回时按「喂进去的条目 id」挑,不按章挑。
        const fedEntryIds = new Set(awdAll.map((item) => item.id));
        let ok = sbWhole.filter((row) => restoredIds.includes(row.episodeId ?? "")).length === rowsAll.length
          && awdWhole.filter((item) => fedEntryIds.has(item.id)).length === awdAll.length;
        for (const chapter of chapterMeta) {
          const fed = prepared.find((item) => item.id === chapter.id)!;
          const sbChapter = sbWhole.filter((row) => row.episodeId === chapter.id);
          const awdChapter = awdWhole.filter((item) => fed.entries.some((entry) => entry.id === item.id));
          if (canonical(sbChapter) !== canonical(fed.rows) || canonical(awdChapter) !== canonical(fed.entries)) ok = false;
        }
        fullReadOk = ok;
      } catch (error) {
        fullReadOk = false;
        log(`[vol1-restore] 整库读取复核出错: ${errorText(error)}\n`);
      }
    }
    const verified = missing.length === 0 && afterOthersSame && chapterIndexSame && activeChapterSame && versionSame
      && chaptersVerified === chapterMeta.length && fullReadOk !== false;
    report.applied = { written, manifestShardsAfter: shardsAfterList ? shardsAfterList.length : shardsBefore.length, verified, fullReadOk, chaptersVerified, ...reusedField() };
    report.writePhase = verified ? "verified" : "failed";
    if (!verified) {
      throw new Error(
        `写后复核失败: 登记缺失 ${missing.length}; 清单其余${afterOthersSame ? "逐条未变" : "变了"}; chapterIndex${chapterIndexSame ? "未变" : "变了"}; ` +
          `activeChapterId${activeChapterSame ? "未变" : "变了"}; version${versionSame ? "未变" : "变了"}; 逐章读回 ${chaptersVerified}/${chapterMeta.length}; ` +
          `整库读取${fullReadOk === undefined ? "未做" : fullReadOk ? "过" : "不过"}`,
      );
    }
  } catch (error) {
    const original = errorText(error);
    report.failure = original;
    if (!manifestSwapped) {
      // 清单还没换:撤回本次新写的分片,存盘回到写前,不留「已写、未登记」的文件。
      const rollback = rollbackCreatedShards(deps.targetDir, written, dirsToCreate);
      report.writePhase = "aborted";
      report.applied = { written, manifestShardsAfter: shardsBefore.length, verified: false, chaptersVerified: 0, ...reusedField(), rolledBack: rollback.removed };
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
      // 这时抛带现场的那条,原始错误留在 cause 里(1220 评审该修项 1;主导入器同款)。
      if (failure !== original) throw new Error(failure, { cause: error });
      throw error;
    }
    // 清单已换:不撤分片(撤了就成了「登记了、文件不在」),也不再动存盘(真存盘不自动回滚)。
    // 现场与回退办法写进报告和错误消息,交人处理。
    report.writePhase = "failed";
    report.applied ??= { written, manifestShardsAfter: shardsBefore.length + newNames.length, verified: false, chaptersVerified: 0, ...reusedField() };
    let manifestShardsNow: number | null = null;
    try {
      const manifestNow = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
      if (Array.isArray(manifestNow.shards)) manifestShardsNow = manifestNow.shards.length;
    } catch {
      manifestShardsNow = null;
    }
    const snapshotDir = guards.snapshot?.ok ? guards.snapshot.snapshotDir : "";
    const manifestBackupPath = report.manifestBackup?.path ?? "";
    const recovery: RestoreRecovery = {
      manifestShardsNow,
      manifestShardsBefore: shardsBefore.length,
      written: [...written],
      reused: [...reused],
      targetDir: deps.targetDir,
      manifestBackupPath,
      manifestBackupSha256: report.manifestBackup?.sha256 ?? "",
      snapshotDir,
      steps: recoverySteps({
        projectDir: deps.projectDir,
        targetDir: deps.targetDir,
        manifestShardsBefore: shardsBefore.length,
        writtenCount: written.length,
        reusedCount: reused.size,
        manifestBackupPath,
        snapshotDir,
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
      log(`[vol1-restore] 最终报告写不进 ${deps.reportPath}: ${errorText(error)}\n`);
    }
    log(`${JSON.stringify(report, null, 1)}\n`);
  }
  const finalMessage = `[vol1-restore] 写回完成并复核通过:${prepared.length} 章,新写 ${written.length} 片${reused.size > 0 ? `,复用 ${reused.size} 片` : ""}${rewritten.length > 0 ? `(其中 ${rewritten.length} 片是原打算复用、换清单之前发现已不在而重写的)` : ""},清单 ${shardsBefore.length} → ${report.applied?.manifestShardsAfter}。 skipped=${skippedAlreadyInStore.length}\n`;
  log(finalMessage);
  return report;
}

// ---------- W8 只读对账 ----------
// 骨架照主导入器的 reconcileIngestReports(three_artifacts_ingest_1129.lib.ts :1246–1418)改:那边拿 staging 的四个源文件与
// 报告里的 awdShard/sbShards 对账,只认它自己的报告格式;这里换成本工具的报告与两类章的源件(六章 = 存盘里读过的
// 已登记分片,两章 = 备份件),判法相同——重算源件哈希、读回报告点名的分片、存盘内容与由源件现在算出来的逐字比。

export type RestoreReconcileMismatchKind =
  | "report-invalid"
  | "source-missing"
  | "source-unparseable"
  | "source-hash"
  | "shard-unregistered"
  | "shard-missing"
  | "shard-unparseable"
  | "store-content";

export interface RestoreReconcileMismatch { report: string; chapter: string; kind: RestoreReconcileMismatchKind; detail: string }

export interface RestoreReconcileResult {
  /** 没有任何不一致才算 true */
  ok: boolean;
  storeDir: string;
  backupChaptersDir: string;
  reports: Array<{ path: string; mode?: string; writePhase?: string | null; verified: boolean | null; chapters: number; chaptersWithoutSourceHash: number }>;
  chaptersChecked: number;
  mismatches: RestoreReconcileMismatch[];
  notes: string[];
}

/** 对账要用的件:两个目录与应用的两个函数。这里没有写入能力——对账只读盘。 */
export interface RestoreReconcileDeps {
  targetDir: string;
  backupChaptersDir: string;
  parseStoryboardTable: AppParseStoryboardTable;
  toStoryboardItems: AppToStoryboardItems;
}

function reconcileRestoreChapter(input: {
  reportLabel: string;
  chapter: unknown;
  deps: RestoreReconcileDeps;
  shards: readonly string[];
  registered: ReadonlySet<string>;
}): { mismatches: RestoreReconcileMismatch[]; hasSourceHash: boolean } {
  const { reportLabel, deps, shards, registered } = input;
  // 报告是从盘上读回来的 JSON,形状不保证:一律当 unknown 逐项验。
  const record = (input.chapter ?? {}) as Record<string, unknown>;
  const label = typeof record.id === "string" ? record.id : "(章记录读不出)";
  const mismatches: RestoreReconcileMismatch[] = [];
  const add = (kind: RestoreReconcileMismatchKind, detail: string): void => {
    mismatches.push({ report: reportLabel, chapter: label, kind, detail });
  };
  /** 同一片、同一种不一致只报一次(第 3 步与第 4 步都会碰到读不出来的片)。 */
  const addOnce = (kind: RestoreReconcileMismatchKind, name: string, detail: string): void => {
    if (!mismatches.some((item) => item.kind === kind && item.detail.includes(name))) add(kind, detail);
  };

  // 1. 报告里的章记录要齐全、自洽;章目录名以清单为准(硬约束 3)。
  const idMatch = typeof record.id === "string" ? /^chapter-(\d+)$/.exec(record.id) : null;
  const shardList = Array.isArray(record.shards) ? record.shards : null;
  if (
    !idMatch || (record.kind !== "regenerate" && record.kind !== "gap")
    || !Number.isInteger(record.n) || record.n !== Number(idMatch[1])
    || typeof record.rows !== "number" || record.rows <= 0
    || !shardList || shardList.length === 0 || shardList.some((name) => typeof name !== "string")
  ) {
    add("report-invalid", "章记录缺章号、章 id、kind、rows 或 shards,或章号与章 id 对不上");
    return { mismatches, hasSourceHash: false };
  }
  const chapterId = record.id;
  const kind = record.kind as RestoreKind;
  let chapterIdNow = "";
  try {
    chapterIdNow = resolveChapterId(shards, record.n as number);
  } catch {
    chapterIdNow = "";
  }
  if (chapterIdNow !== chapterId) {
    add("report-invalid", `清单里第 ${String(record.n)} 章现在的目录名是 ${chapterIdNow || "(清单里已没有这一章的分片)"},报告记的是 ${chapterId}`);
    return { mismatches, hasSourceHash: false };
  }

  // 2. 源件:还在不在,哈希与报告里记的一样不一样。六章的源件 = 存盘里读过的已登记分片(标签就是相对存盘目录的分片名);
  //    两章的源件 = 备份件(标签相对备份夹 chapters 目录)。
  const hashes: unknown = record.sourceSha256;
  const hasSourceHash = !!hashes && typeof hashes === "object" && !Array.isArray(hashes);
  if (hasSourceHash) {
    for (const sourceLabel of Object.keys(hashes as Record<string, unknown>)) {
      if (kind === "regenerate" && !registered.has(sourceLabel)) {
        add("source-missing", `源件分片已不在清单登记里:${sourceLabel}`);
        continue;
      }
      const full = kind === "gap" ? path.join(deps.backupChaptersDir, sourceLabel) : path.join(deps.targetDir, sourceLabel);
      let raw: Buffer;
      try {
        raw = fs.readFileSync(full);
      } catch {
        add("source-missing", `源件不在:${full}`);
        continue;
      }
      const now = sha256Hex(raw);
      const recorded = (hashes as Record<string, unknown>)[sourceLabel];
      if (typeof recorded !== "string") add("source-hash", `报告没记 ${sourceLabel} 的哈希`);
      else if (recorded.trim().toLowerCase() !== now) add("source-hash", `${sourceLabel}:入库时 ${recorded},现在 ${now}(入库之后源件被改过)`);
    }
  }

  // 3. 存盘:报告点名的分片都要登记在清单里、在盘上、读得出。
  for (const name of shardList as string[]) {
    if (!registered.has(name)) {
      add("shard-unregistered", `分片不在清单登记里(成了孤儿,应用下次存盘会清走):${name}`);
      continue;
    }
    const full = path.join(deps.targetDir, name);
    if (!fs.existsSync(full)) {
      add("shard-missing", `清单登记了但文件不在:${name}`);
      continue;
    }
    try {
      itemsOfShardContent(fs.readFileSync(full, "utf8"), name.includes(`/${AWD}-`) ? DOMAIN_AWD : DOMAIN_SB);
    } catch (error) {
      add("shard-unparseable", `分片读不出或不是 {"state":{…},"version":N} 形状:${name}:${errorText(error)}`);
    }
  }

  // 4. 内容:库里这一章现在登记的行(两章还有剧本条目)与由源件现在重新算出来的逐字比。
  //    按清单里该章现在登记的分片读,不认报告里的片名——应用一存盘就会给分片换名,换了名这一条照样比得了。
  const nowHashes: SourceHashMap = new Map();
  let expected: { rows: Row[]; entries: WorkItem[] } | null = null;
  try {
    if (kind === "regenerate") {
      expected = { rows: prepareRegenerate(deps, shards, record.n as number, chapterId, nowHashes).rows, entries: [] };
    } else {
      const built = buildGapChapter({ chapterId, backupChaptersDir: deps.backupChaptersDir, sourceHashes: nowHashes });
      expected = { rows: built.rows, entries: built.entries };
    }
  } catch (error) {
    add("source-unparseable", `源件现在算不出这一章应有的行/条目:${errorText(error)}`);
  }
  if (expected) {
    const readAll = (slug: string, domain: string): unknown[] | null => {
      let readable = true;
      const parts = registeredShardsOf(shards, chapterId, slug).map((name) => {
        const full = path.join(deps.targetDir, name);
        if (!fs.existsSync(full)) {
          addOnce("shard-missing", name, `清单登记了但文件不在:${name}`);
          readable = false;
          return [];
        }
        try {
          return itemsOfShardContent(fs.readFileSync(full, "utf8"), domain);
        } catch (error) {
          addOnce("shard-unparseable", name, `分片读不出或不是 {"state":{…},"version":N} 形状:${name}:${errorText(error)}`);
          readable = false;
          return [];
        }
      });
      return readable ? parts.flatMap((part) => part as unknown[]) : null;
    };
    const rowsNowAll = readAll(SB, DOMAIN_SB);
    if (rowsNowAll !== null) {
      const rowsNow = rowsNowAll.filter((row) => recordString(row, "episodeId") === chapterId);
      if (canonical(rowsNow) !== canonical(expected.rows) || rowsNow.length !== record.rows) {
        add("store-content", `分镜行与源件现在算出来的不一致:存盘里本章 ${rowsNow.length} 行,源件现在算出 ${expected.rows.length} 行,报告记 ${String(record.rows)} 行`);
      }
    }
    if (kind === "gap") {
      const entryIds = new Set(expected.entries.map((entry) => entry.id));
      const entriesNowAll = readAll(AWD, DOMAIN_AWD);
      if (entriesNowAll !== null) {
        const entriesNow = entriesNowAll.filter((item) => entryIds.has(recordString(item, "id") ?? ""));
        if (canonical(entriesNow) !== canonical(expected.entries)) {
          add("store-content", `剧本条目与备份现在读出来的不一致(补上四个字段之后应有的样子):存盘里本章 ${entriesNow.length} 条,应为 ${expected.entries.length} 条`);
        }
      }
    }
  }
  return { mismatches, hasSourceHash };
}

/**
 * 只读对账(W8):给它一份或多份恢复报告(VOL1_REPORT_JSON 落下的那份),逐章
 *   1. 重算源件的 SHA-256(六章:存盘里读过的已登记分片;两章:备份件),与报告里记的比——报出「入库之后源件又被改过」的章;
 *   2. 从存盘读回本章现在登记的行(两章还有剧本条目),与由源件现在重新算出来的逐字比;
 *   3. 顺带核对:报告点名的分片是否仍登记在清单里、是否都在盘上、读得出。
 * 只读盘,不写任何东西,不建锁;报告或清单读不了直接抛错,不产出半份结论。
 * 在入库之后、下次启动应用之前跑:应用一存盘就会给分片换名,那时第 3 项会如实报「不在清单登记里」;
 * 第 2 项按清单里该章现在登记的分片读,换了名也照比。
 */
export function reconcileRestoreReports(input: { reportPaths: string[]; deps: RestoreReconcileDeps }): RestoreReconcileResult {
  const { deps } = input;
  const result: RestoreReconcileResult = {
    ok: true, storeDir: deps.targetDir, backupChaptersDir: deps.backupChaptersDir, reports: [], chaptersChecked: 0, mismatches: [], notes: [],
  };
  const manifestPath = path.join(deps.targetDir, "manifest.json");
  let shards: string[];
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
    if (!Array.isArray(manifest.shards)) throw new Error("清单没有 shards 数组");
    shards = manifest.shards;
  } catch (error) {
    throw new Error(`存盘清单读不了:${manifestPath}:${errorText(error)}`);
  }
  const registered = new Set(shards);
  for (const reportPath of input.reportPaths) {
    let report: Record<string, unknown>;
    try {
      report = JSON.parse(fs.readFileSync(reportPath, "utf8")) as Record<string, unknown>;
    } catch (error) {
      throw new Error(`恢复报告读不了:${reportPath}:${errorText(error)}`);
    }
    if (!report || typeof report !== "object" || !Array.isArray(report.chapters)) throw new Error(`恢复报告没有 chapters 数组:${reportPath}`);
    const reportLabel = path.basename(reportPath);
    if (typeof report.targetDir === "string" && path.resolve(report.targetDir) !== path.resolve(deps.targetDir)) {
      result.notes.push(`${reportLabel}:报告记录的存盘目录是 ${String(report.targetDir)},本次核对的是 ${deps.targetDir}`);
    }
    const applied = (report.applied ?? {}) as Record<string, unknown>;
    const verified = applied.verified === true;
    if (report.mode !== "apply" || !verified) {
      result.notes.push(`${reportLabel}:不是一份通过的实写报告(mode=${String(report.mode)},verified=${String(applied.verified)}),只核存盘与源件现在是否一致`);
    }
    const summary = {
      path: reportPath,
      mode: typeof report.mode === "string" ? report.mode : undefined,
      writePhase: typeof report.writePhase === "string" ? report.writePhase : null,
      verified: typeof applied.verified === "boolean" ? applied.verified : null,
      chapters: report.chapters.length,
      chaptersWithoutSourceHash: 0,
    };
    for (const chapter of report.chapters) {
      result.chaptersChecked += 1;
      const outcome = reconcileRestoreChapter({ reportLabel, chapter, deps, shards, registered });
      if (!outcome.hasSourceHash && !outcome.mismatches.some((item) => item.kind === "report-invalid")) summary.chaptersWithoutSourceHash += 1;
      result.mismatches.push(...outcome.mismatches);
    }
    result.reports.push(summary);
  }
  result.ok = result.mismatches.length === 0;
  return result;
}
