/**
 * 卷一 8 章缺件恢复工具(1220)的测试——只测库 three_artifacts_vol1_restore_1220.lib.ts。
 *
 * 纪律:
 *   - 不读、不写真存盘(/Users/zhengbingjin/Project/IP/MA/store/studio-workflow):所有夹具建在系统临时目录,
 *     每个写入口都过 inScratch() 一道,用完自清。
 *   - 不导入命令行入口 three_artifacts_vol1_restore_1220.ts(它一加载就跑 main)。入口里只剩读环境变量、调应用的
 *     路径解析和落盘;那部分在克隆存盘上的演练里实跑验证,不在这里测。
 *   - 应用侧能力用真函数:分镜表解析与行生成(frontend/lib/studio/storyboard-table)、规划器
 *     (frontend/lib/storage/studio-workflow-shards)、整库读取(build/timeline/storage-paths)。
 *     「应该写成什么」由测试自己拿同一对应用函数直算,不借库的产出。
 *   - 在驾、写盘故障都用注入的假函数/夹具手续制造。
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isSafeShardFileName, planStudioWorkflowShards } from "@/lib/storage/studio-workflow-shards";
import { parseStoryboardTable, toStoryboardItems, type StoryboardTableRow } from "@/lib/studio/storyboard-table";
import type { VoiceoverCharacterIdentity } from "@/lib/studio/chapter-voiceover";

import { readStudioWorkflowStoreState } from "../../timeline/storage-paths";

import {
  acquireIngestLock,
  ingestLockDir,
  IngestLockHeldError,
  type Manifest,
  type PlannedFile,
  type Row,
  type WorkItem,
} from "./three_artifacts_ingest_1129.lib";
import {
  EXPECTED_ROWS,
  buildGapChapter,
  buildRegenerateRows,
  chapterDirNamesByNumber,
  checkPlannedRestore,
  normalizeRequested,
  plannerInput,
  reconcileRestoreReports,
  registeredShardsOf,
  resolveChapterId,
  runRestore,
  type AppParseStoryboardTable,
  type AppToStoryboardItems,
  type RestoreDeps,
  type RestoreReconcileResult,
  type RestoreReport,
} from "./three_artifacts_vol1_restore_1220.lib";

// ---------- 夹具底座:系统临时目录、指纹 ----------

const scratchDirs: string[] = [];

/** 测试只许在系统临时目录里读写:夹具的每个写入口都过这一道。路径可以还不存在(按已有的最近一级祖先求真实路径)。 */
function inScratch(target: string): string {
  const tmp = fs.realpathSync(os.tmpdir());
  let existing = path.resolve(target);
  const rest: string[] = [];
  while (!fs.existsSync(existing)) {
    rest.unshift(path.basename(existing));
    existing = path.dirname(existing);
  }
  const real = path.join(fs.realpathSync(existing), ...rest);
  if (real !== tmp && !real.startsWith(`${tmp}${path.sep}`)) throw new Error(`测试只许碰系统临时目录,拒绝:${target}`);
  return target;
}

function scratch(prefix: string): string {
  inScratch(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `vol1-restore-test-${prefix}-`));
  scratchDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of scratchDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const sha = (data: Buffer | string): string => createHash("sha256").update(data).digest("hex");

function writeFileRecursive(file: string, content: string | Buffer): void {
  fs.mkdirSync(inScratch(path.dirname(file)), { recursive: true });
  fs.writeFileSync(inScratch(file), content);
}

/** 目录树指纹。hash 连文件 mtime 一起算(重写一遍同内容也会变);contentHash 只算路径与内容。 */
function fingerprint(root: string): { hash: string; contentHash: string; entries: number } {
  const contentLines: string[] = [];
  const lines: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full);
      if (entry.isDirectory()) {
        contentLines.push(`d ${rel}`);
        lines.push(`d ${rel}`);
        walk(full);
      } else {
        const digest = sha(fs.readFileSync(full));
        contentLines.push(`f ${rel} ${digest}`);
        lines.push(`f ${rel} ${digest} ${fs.statSync(full, { bigint: true }).mtimeNs}`);
      }
    }
  };
  walk(root);
  return { hash: sha(lines.join("\n")), contentHash: sha(contentLines.join("\n")), entries: contentLines.length };
}

// ---------- 夹具数据:合成分镜表文本、两类章 ----------

interface Character { characterId: string; name: string; aliases: string[] }

interface RegenFixture {
  n: number;
  id: string;
  sourceId: string;
  revision: number;
  draftId: string;
  draftUpdatedAt: number;
  tableText: string;
  rows: number;
  characters: Character[];
}

interface GapFixture { n: number; id: string; entries: Record<string, unknown>[]; rows: Row[] }

const pad3 = (n: number): string => String(n).padStart(3, "0");

function semanticsCell(person: boolean): string {
  return person
    ? JSON.stringify({ sceneViewpointId: "sv-workshop-day-v1", personFree: false, visibleCharacters: [{ name: "鲁械", position: "铁桌前", orientation: "正面", actionIn: "俯身锉铜", actionOut: "抬头" }], visibleProps: [], actionIn: "俯身锉铜", actionOut: "抬头" })
    : JSON.stringify({ sceneViewpointId: "sv-workshop-day-v1", personFree: true, visibleCharacters: [], visibleProps: [], actionIn: "门开", actionOut: "门合" });
}

/**
 * 一份能过应用解析门的在役分镜表文本(16 列 + 场头;N 镜)。三类台词轮着来:在册角色说话、未注册说话人、旁白。
 * 三列都不带光影词(带了应用会剔除并给告警)。
 */
function storyboardTableText(n: number, count: number, salt = ""): string {
  const header = "| 序号 | 画面描述 | 场景 | 关联资产名称 | 时长 | 景别 | 运镜 | 角色动作 | 朝向 | 空间关系 | 情绪 | 台词 | 音效 | 关联资产ID | 出镜语义JSON |";
  const separator = `| ${Array.from({ length: 16 }, () => "---").join(" | ")} |`;
  const row = (i: number): string => {
    const lines = i % 3 === 1 ? `鲁械（咬牙低骂）：第${n}章第${i}镜破铜烂铁。${salt}` : i % 3 === 2 ? `路人甲（喊）：让让。${salt}` : `旁白：夜色压下来。${salt}`;
    const person = i % 3 !== 0;
    return `| ${i} | 鲁械在货仓地下工坊俯身锉铜,因掌心磨破故指节发白,铜屑落了满桌(第${n}章第${i}镜${salt}) | 货仓地下工坊 | [鲁械] | 8.4 | 中景 | 固定 | 鲁械俯身锉铜 | 正面 | 中景人形 | 沉潜 | ${lines} | 音效：钢锉刮铜 | [char_luxie] | ${semanticsCell(person)} |`;
  };
  return [
    "## 第 3 步 · 结构化草案",
    "",
    "<storyboardTable>",
    "## 场1：货仓地下工坊 ｜ 时辰:日·内 ｜ 参演角色：鲁械",
    header,
    separator,
    ...Array.from({ length: count }, (_, i) => row(i + 1)),
    "</storyboardTable>",
    "",
  ].join("\n");
}

function regenChapter(n: number, rows: number, overrides: Partial<Pick<RegenFixture, "sourceId" | "revision">> = {}): RegenFixture {
  const id = `chapter-${pad3(n)}`;
  const ts = 1794822000000 + n * 1000;
  return {
    n, id, sourceId: id, revision: 1, ...overrides,
    draftId: `work-${ts}-ep${pad3(n)}v1`, draftUpdatedAt: ts,
    tableText: storyboardTableText(n, rows), rows,
    characters: [
      { characterId: "char_luxie", name: "鲁械", aliases: [] },
      { characterId: "char_wu", name: "巫千面", aliases: ["小巫"] },
    ],
  };
}

/** 一章在库里的三条剧本条目(草稿、导演规划、分镜表),与真库同款字段。 */
function workItems(c: RegenFixture): WorkItem[] {
  const ts = c.draftUpdatedAt;
  const base = { episodeId: c.id, sourceId: c.sourceId, revision: c.revision };
  return [
    { id: c.draftId, key: "scriptDraft", ...base, data: `# 第${c.n}章 剧本\n`, createdAt: ts, updatedAt: ts },
    { id: `work-${ts + 600}-ep${pad3(c.n)}dp1`, key: "directorPlan", ...base, data: `<scriptPlan>\n# 第${c.n}章 导演规划\n</scriptPlan>\n`, createdAt: ts + 600, updatedAt: ts + 600 },
    { id: `work-${ts + 1200}-ep${pad3(c.n)}sbt1`, key: "storyboardTable", ...base, data: c.tableText, createdAt: ts + 1200, updatedAt: ts + 1200 },
  ];
}

function extraction(id: string, characters: Character[]): Record<string, unknown> {
  return { id: `ext-${id}`, episodeId: id, characters, props: [], scenes: [], sourceId: id, revision: 1 };
}

/** 备份里两章的样子:三条条目只有 key、data、updatedAt、id 四个键;分镜行的 sourceScript 指向已不在库的条目。 */
function gapChapter(n: number, rowCount: number, options: { rowsSourceId?: string } = {}): GapFixture {
  const id = `chapter-${pad3(n)}`;
  const base = 1794886100000 + n * 5000;
  const data = (title: string, body: string): string => `# 道劫 EP${n}：${title}\n${body}\n`;
  const entries: Record<string, unknown>[] = [
    { key: "scriptDraft", data: data("凝时咳血隐寒光", `第${n}章剧本草稿正文`), updatedAt: base + 52, id: `work-${base + 52}-gap` },
    { key: "directorPlan", data: data("导演创作规划", `<scriptPlan>\n第${n}章规划\n</scriptPlan>`), updatedAt: base + 62, id: `work-${base + 62}-gap` },
    { key: "storyboardTable", data: data("结构化草案", `第${n}章结构化草案`), updatedAt: base + 72, id: `work-${base + 72}-gap` },
  ];
  const oldEntry = `work-${1794822000000 + n * 1000}-ep${pad3(n)}v1`;
  const rows: Row[] = Array.from({ length: rowCount }, (_, i) => ({
    sourceId: options.rowsSourceId ?? id,
    revision: 1,
    id: `sb-${id}-${pad3(i + 1)}`,
    episodeId: id,
    index: i + 1,
    trackKey: `${n}-${i + 1}`,
    trackId: "",
    duration: 8 + i * 0.5,
    prompt: `第${n}章第${i + 1}镜画面`,
    videoDesc: "俯身锉铜",
    assetIds: ["char_luxie"],
    sceneName: "货仓地下工坊",
    timeOfDay: "夜",
    sourceEvidence: { source: "storyboard-table", scene: { index: 1, name: "货仓地下工坊" } },
    shouldGenerateImage: true,
    state: "idle",
    emotion: "冷",
    orientation: "正面",
    spatialRelation: "中景",
    associateAssetsNames: ["鲁械"],
    lines: "晏燎（低声）：走。",
    speechUtterances: [],
    speechSpeakerFallback: [],
    speaker: "晏燎（低声）",
    speakerId: "narrator",
    line: "走。",
    ttsSpokenText: "走。",
    durationTarget: 8,
    voiceStyle: "沉稳",
    requiresFixedVoice: false,
    sound: "音效：风",
    shotSemantics: { sceneViewpointId: "sv-x", personFree: false, visibleCharacters: [], visibleProps: [], actionIn: "入", actionOut: "出" },
    sourceScript: { entryId: oldEntry, updatedAt: 1794822000000 + n * 1000 },
  }));
  return { n, id, entries, rows };
}

/** 测试自己拼的「应当写进去的条目」:备份原值 + 四个补上的字段(不借库函数)。 */
function expectedGapEntries(g: GapFixture): WorkItem[] {
  const sourceId = g.rows[0]!.sourceId as string;
  return g.entries.map((entry) => ({ ...entry, episodeId: g.id, sourceId, revision: 1, createdAt: entry.updatedAt as number }) as WorkItem);
}

/** 测试自己拼的「应当写进去的分镜行」:备份原值,只有 sourceScript 改指 gap 草稿条目。 */
function expectedGapRows(g: GapFixture): Row[] {
  const draft = g.entries.find((entry) => entry.key === "scriptDraft")!;
  return g.rows.map((row) => ({ ...row, sourceScript: { entryId: draft.id as string, updatedAt: draft.updatedAt as number } }));
}

/** 测试自己拿应用函数直算的「应当写进去的分镜行」(入参照 useProductionPlanningActions.ts:540–567)。 */
function oracleRows(c: RegenFixture): Row[] {
  const parsed = parseStoryboardTable(c.tableText, c.id, { requireShotSemantics: true });
  return toStoryboardItems(parsed.rows, c.id, c.characters, { sourceId: c.sourceId, revision: c.revision }, { unknownSpeaker: "narrator", sourceScript: { entryId: c.draftId, updatedAt: c.draftUpdatedAt } }) as unknown as Row[];
}

// ---------- 夹具:一个克隆形状的项目目录 + 备份夹 ----------

interface Harness {
  root: string;
  projectDir: string;
  store: string;
  manifestPath: string;
  manifestBytes: Buffer;
  backupChapters: string;
  reportPath: string;
  regenerate: RegenFixture[];
  gap: GapFixture[];
}

interface HarnessOptions {
  regenerate?: RegenFixture[];
  gap?: GapFixture[];
  /** 这些章号在库里已带着分镜片(已在位的样子) */
  storyboardsInStore?: number[];
  /** 这些章号在库里已带着剧本条目片 */
  agentWorkDataInStore?: number[];
  manifestPatch?: (manifest: Record<string, unknown>) => void;
}

/** 把一串 gap 章写进备份夹 <root>/backup/chapters/<章目录名>/(紧凑件原名,与真备份同形)。 */
function writeBackup(root: string, gap: GapFixture[]): string {
  const chaptersDir = path.join(inScratch(root), "backup", "chapters");
  for (const chapter of gap) {
    const dir = path.join(chaptersDir, chapter.id);
    const stamp = (Number(chapter.id.slice(8)) * 7919).toString(16).padStart(8, "0").slice(0, 8);
    writeFileRecursive(path.join(dir, `agent-work-data-001-${stamp}a.json`), JSON.stringify({ state: { agentWorkData: chapter.entries }, version: 11 }));
    writeFileRecursive(path.join(dir, `storyboards-001-${stamp}b.json`), JSON.stringify({ state: { storyboards: chapter.rows }, version: 11 }));
  }
  return chaptersDir;
}

/** 备份夹里某章的条目片 / 分镜片文件名(与 writeBackup 同一套命名)。 */
function backupFile(chapterId: string, part: "agent-work-data" | "storyboards"): string {
  const stamp = (Number(chapterId.slice(8)) * 7919).toString(16).padStart(8, "0").slice(0, 8);
  return `${part}-001-${stamp}${part === "agent-work-data" ? "a" : "b"}.json`;
}

/** 一个克隆形状的项目目录(<夹>/projects/_p/vol1-test/store/studio-workflow),分片用应用规划器切出规范名。 */
function harness(options: HarnessOptions = {}): Harness {
  const root = scratch("case");
  const regenerate = options.regenerate ?? [regenChapter(6, 3)];
  const gap = options.gap ?? [gapChapter(94, 2)];
  const projectDir = path.join(root, "projects", "_p", "vol1-test");
  const store = path.join(projectDir, "store", "studio-workflow");
  const chapters = [
    ...regenerate.map((chapter) => ({ id: chapter.id, n: chapter.n, sourceId: chapter.sourceId, revision: chapter.revision, characters: chapter.characters as Character[] })),
    ...gap.map((chapter) => ({ id: chapter.id, n: chapter.n, sourceId: chapter.id, revision: 1, characters: [] as Character[] })),
  ];
  const novelChapters = chapters.map((chapter) => ({ id: chapter.id, index: chapter.n, sourceId: chapter.sourceId, revision: chapter.revision, sourceText: `第${chapter.n}章正文`, title: `第${chapter.n}章：测试` }));
  const agentWorkData: unknown[] = regenerate.flatMap(workItems);
  for (const n of options.agentWorkDataInStore ?? []) {
    const id = `chapter-${pad3(n)}`;
    agentWorkData.push({ id: `work-existing-${n}`, key: "scriptDraft", episodeId: id, data: "库里已有的条目", sourceId: id, revision: 1, createdAt: 1, updatedAt: 1 });
  }
  const state: Record<string, unknown> = {
    novelChapters,
    agentWorkData,
    entityExtractions: chapters.map((chapter) => extraction(chapter.id, chapter.characters)),
  };
  if (options.storyboardsInStore?.length) {
    state.storyboards = options.storyboardsInStore.map((n) => {
      const id = `chapter-${pad3(n)}`;
      return { id: `sb-${id}-001`, episodeId: id, index: 1, sourceId: id, revision: 1, prompt: "库里已有的分镜行" };
    });
  }
  const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 11 }), { emitChapterIndex: true });
  for (const file of plan.files) writeFileRecursive(path.join(store, file.name), file.content);
  const manifest: Record<string, unknown> = {
    layout: "studio-workflow-shards-v1",
    version: 11,
    shards: ["materials-aaaaaaaa.json", ...plan.files.map((file) => file.name)],
    chapterIndex: novelChapters.map(({ sourceText: _dropped, ...rest }) => rest),
    activeChapterId: "chapter-001",
  };
  options.manifestPatch?.(manifest);
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2), "utf8");
  writeFileRecursive(path.join(store, "manifest.json"), manifestBytes);
  // 根层分片也写成应用的分片信封形状:应用的整库读取接口要求每一片都是 {"state":{…},"version":N}
  writeFileRecursive(path.join(store, "materials-aaaaaaaa.json"), JSON.stringify({ state: { materials: [] }, version: 11 }));
  const backupChapters = writeBackup(root, gap);
  return { root, projectDir, store, manifestPath: path.join(store, "manifest.json"), manifestBytes, backupChapters, reportPath: path.join(root, "reports", "report.json"), regenerate, gap };
}

/** 一份合格的写前快照:verified=true,清单哈希与给定清单相同,快照里确有那份清单。 */
function makeSnapshotRoot(root: string, manifestBytes: Buffer, meta: Record<string, unknown> = {}): string {
  const snapshotRoot = path.join(inScratch(root), "snapshot-root");
  const dir = path.join(snapshotRoot, "20261220-010203-test-label");
  writeFileRecursive(path.join(dir, "studio-workflow", "manifest.json"), manifestBytes);
  writeFileRecursive(
    path.join(dir, "_meta.json"),
    JSON.stringify({ createdAt: "2026-12-20T01:02:03", label: "test-label", mode: "copy", verified: true, files: 3, manifestSha256: sha(manifestBytes), ...meta }, null, 1),
  );
  return snapshotRoot;
}

// ---------- 应用侧真函数、deps、小工具 ----------

const appParse: AppParseStoryboardTable = (output, episodeId, options) => parseStoryboardTable(output, episodeId, options);
const appToItems: AppToStoryboardItems = (rows, episodeId, characters, identity, options) =>
  toStoryboardItems(rows as StoryboardTableRow[], episodeId, characters as VoiceoverCharacterIdentity[], identity, options) as unknown as Row[];

function planWithAppPlanner(awd: WorkItem[], rows: Row[]): PlannedFile[] {
  return planStudioWorkflowShards(plannerInput(awd, rows, 11), { emitChapterIndex: true }).files.map((file) => ({ name: file.name, content: file.content }));
}

function deps(h: Harness, overrides: Partial<RestoreDeps> = {}): RestoreDeps {
  const expectedRows: Record<number, number> = {};
  for (const chapter of h.regenerate) expectedRows[chapter.n] = chapter.rows;
  for (const chapter of h.gap) expectedRows[chapter.n] = chapter.rows.length;
  return {
    projectDir: h.projectDir,
    projectId: "vol1-test",
    targetDir: h.store,
    isRealProject: false,
    backupChaptersDir: h.backupChapters,
    batchLabel: "测试批",
    apply: true,
    fullReadCheck: false,
    reportPath: h.reportPath,
    snapshotRoot: path.join(h.root, "snapshot-root"),
    checkAppRunning: () => [],
    parseStoryboardTable: appParse,
    toStoryboardItems: appToItems,
    planShards: planWithAppPlanner,
    isSafeShardName: isSafeShardFileName,
    requested: { regenerate: h.regenerate.map((chapter) => chapter.n), gap: h.gap.map((chapter) => chapter.n) },
    expectedRows,
    log: () => {},
    now: () => new Date("2026-12-20T01:02:03Z"),
    ...overrides,
  };
}

function readReport(h: Harness): RestoreReport {
  return JSON.parse(fs.readFileSync(h.reportPath, "utf8")) as RestoreReport;
}

function readManifest(h: Harness): Manifest {
  return JSON.parse(fs.readFileSync(h.manifestPath, "utf8")) as Manifest;
}

function shardItems(h: Harness, name: string, domain: string): unknown[] {
  return (JSON.parse(fs.readFileSync(path.join(h.store, name), "utf8")) as { state: Record<string, unknown> }).state[domain] as unknown[];
}

/** 某章目录下某个域的分片文件名(换清单前后都找得到:看的是盘,不是清单)。 */
function dirFiles(h: Harness, chapter: string, part: "agent-work-data" | "storyboards"): string[] {
  return fs.readdirSync(path.join(h.store, "chapters", chapter)).filter((name) => name.startsWith(`${part}-`)).sort();
}

/** 假的在驾探针:第 N 次调用返回什么由脚本给;记下每次调用时要做的事。 */
function fakeChecker(script: (call: number) => string[], onCall?: (call: number) => void): { check: () => string[]; calls: () => number } {
  let count = 0;
  return {
    check: () => {
      count += 1;
      onCall?.(count);
      return script(count);
    },
    calls: () => count,
  };
}

/** 抓 runRestore 抛出的错误消息(不抛就返回空串)。 */
function captureFailure(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }
  return "";
}

const APP_HIT = ["  501 /Applications/漫影工作室.app/Contents/MacOS/漫影工作室"];
const lockPath = (h: Harness): string => ingestLockDir(h.projectDir);
const backupsDir = (h: Harness): string => path.join(h.projectDir, "backups", "store");
/** deps.now 固定在 2026-12-20T01:02:03Z,留底文件名里的时间也取自它。 */
const manifestBackupPath = (h: Harness, label = "测试批"): string =>
  path.join(backupsDir(h), `manifest-before-${label}-20261220T010203Z-${sha(h.manifestBytes).slice(0, 12)}.json`);

/**
 * 从「另一个批次」(主导入器同款)的角度试取一次锁:流程走到这里时锁必须还握在恢复工具手里,所以应当取不到。
 * 万一取到了(= 锁被提前放掉),立刻放掉不留污染,并如实返回 free。
 */
function probeLock(h: Harness): "held" | "free" {
  try {
    acquireIngestLock({ projectDir: h.projectDir, batchLabel: "probe-另一批", pid: process.pid }).release();
    return "free";
  } catch (error) {
    return error instanceof IngestLockHeldError ? "held" : "free";
  }
}

/** 应用自己的整库读取接口读回来的两个域。 */
function readWholeViaApp(h: Harness): { agentWorkData: unknown[]; storyboards: unknown[] } {
  const whole = readStudioWorkflowStoreState(h.projectDir);
  const state = (whole?.state ?? {}) as Record<string, unknown>;
  return { agentWorkData: Array.isArray(state.agentWorkData) ? state.agentWorkData : [], storyboards: Array.isArray(state.storyboards) ? state.storyboards : [] };
}

// ---------- 硬约束 3:章目录名以清单为准 ----------

describe("硬约束 3 章目录名与 episodeId 以清单里该章现有分片的目录名为准", () => {
  it("三位章目录名照清单原样取,不补零成四位;四位的照旧四位", () => {
    const shards = ["core-1.json", "chapters/chapter-006/agent-work-data-001-aaaa.json", "chapters/chapter-1558/storyboards-001-bbbb.json"];
    expect(resolveChapterId(shards, 6)).toBe("chapter-006");
    expect(resolveChapterId(shards, 1558)).toBe("chapter-1558");
    expect([...chapterDirNamesByNumber(shards).keys()].sort((a, b) => a - b)).toEqual([6, 1558]);
  });

  it("清单里没有这一章的任何分片 → 拒(不自己补零硬造一个目录名)", () => {
    expect(() => resolveChapterId(["core-1.json", "chapters/chapter-006/agent-work-data-001-aaaa.json"], 94)).toThrow(/第 94 章.*无从取/);
  });

  it("同一章号在清单里有两个目录名(chapter-006 与 chapter-0006 并存)→ 拒,不猜", () => {
    expect(() => resolveChapterId(["chapters/chapter-006/agent-work-data-001-aaaa.json", "chapters/chapter-0006/novel-chapters-001-bbbb.json"], 6)).toThrow(/两个章目录名/);
  });

  it("按目录名 + 域片段的前缀查已登记分片:不会把 chapter-0060 或别的域算进来", () => {
    const shards = ["chapters/chapter-006/agent-work-data-001-aaaa.json", "chapters/chapter-0060/agent-work-data-001-bbbb.json", "chapters/chapter-006/storyboards-001-cccc.json"];
    expect(registeredShardsOf(shards, "chapter-006", "agent-work-data")).toEqual(["chapters/chapter-006/agent-work-data-001-aaaa.json"]);
    expect(registeredShardsOf(shards, "chapter-006", "entity-extractions")).toEqual([]);
  });

  it("主流程里章目录名取自清单:三位就是三位,写出的分片落在 chapters/chapter-006/ 与 chapters/chapter-094/", () => {
    const h = harness();
    const report = runRestore(deps(h));
    expect(report.requestedChapters).toEqual(["chapter-006", "chapter-094"]);
    expect(report.chapters.map((chapter) => chapter.id)).toEqual(["chapter-006", "chapter-094"]);
    for (const chapter of report.chapters) {
      for (const name of chapter.shards) expect(name.startsWith(`chapters/${chapter.id}/`)).toBe(true);
    }
    for (const name of report.plan.newShards) expect(name).toMatch(/^chapters\/chapter-0(?:06|94)\//);
  });
});

// ---------- 方案 A:由在役分镜表文本生成行 ----------

interface RegenInputs { chapterId: string; agentWorkData: unknown[]; entityExtractions: unknown[]; novelChapters: unknown[] }

/** 与 prepareRegenerate 从盘上读出来等价的内存输入。 */
function regenInputs(c: RegenFixture): RegenInputs {
  return {
    chapterId: c.id,
    agentWorkData: workItems(c),
    entityExtractions: [extraction(c.id, c.characters)],
    novelChapters: [{ id: c.id, sourceId: c.sourceId, revision: c.revision, sourceText: "正文" }],
  };
}

describe("夹具自检", () => {
  it("合成的在役分镜表文本过应用解析门(0 错 0 警),行生成函数认得出在册角色与未注册说话人", () => {
    const c = regenChapter(6, 23);
    const parsed = parseStoryboardTable(c.tableText, c.id, { requireShotSemantics: true });
    expect(parsed.errors).toEqual([]);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.rows).toHaveLength(23);
    const items = oracleRows(c);
    expect(items).toHaveLength(23);
    expect(items[0]).toMatchObject({ id: "sb-chapter-006-001", speakerId: "character:char_luxie", speaker: "鲁械（咬牙低骂）" });
    expect(items[1]).toMatchObject({ speakerId: "narrator", speaker: "路人甲（喊）", speechSpeakerFallback: "narrator" });
    expect(items[2]).toMatchObject({ speakerId: "narrator", speaker: "旁白" });
  });
});

describe("方案 A 六章:在役分镜表文本 → 应用解析函数 → 分镜行 buildRegenerateRows", () => {
  it("行数 = 解析出的镜数;每一行与应用函数直算的结果逐字相同;行 id = sb-<章>-<三位序号>", () => {
    const c = regenChapter(6, 23);
    const built = buildRegenerateRows({ ...regenInputs(c), parseStoryboardTable: appParse, toStoryboardItems: appToItems });
    expect(built.rows).toHaveLength(23);
    expect(JSON.stringify(built.rows)).toBe(JSON.stringify(oracleRows(c)));
    expect(built.rows[0]!.id).toBe("sb-chapter-006-001");
    expect(built.rows[22]!.id).toBe("sb-chapter-006-023");
    expect(built.tableEntries).toBe(1);
    expect(built.parseWarnings).toBe(0);
  });

  it("角色表取本章 entityExtractions.characters(在册角色归本人声线);未注册说话人按 unknownSpeaker=narrator 归旁白", () => {
    const c = regenChapter(6, 3);
    const built = buildRegenerateRows({ ...regenInputs(c), parseStoryboardTable: appParse, toStoryboardItems: appToItems });
    // 角色表没传的话,在册角色也解析不到角色资产(会落到旁白或抛错)——第一条归到 char_luxie 就证明角色表传进去了
    expect(built.rows[0]).toMatchObject({ speakerId: "character:char_luxie", speaker: "鲁械（咬牙低骂）" });
    // 未注册说话人:unknownSpeaker 没传 "narrator" 的话应用函数会直接抛错;传了才归旁白
    expect(built.rows[1]).toMatchObject({ speakerId: "narrator", speaker: "路人甲（喊）", speechSpeakerFallback: "narrator" });
    expect(built.rows[2]).toMatchObject({ speakerId: "narrator", speaker: "旁白" });
  });

  it("章身份取本章 novelChapters 条目的 sourceId 与 revision(不写死成章目录名与 1),逐行落 sourceId/revision", () => {
    const c = regenChapter(6, 3, { sourceId: "chapter-006-r3", revision: 3 });
    const built = buildRegenerateRows({ ...regenInputs(c), parseStoryboardTable: appParse, toStoryboardItems: appToItems });
    expect(built.identity).toEqual({ sourceId: "chapter-006-r3", revision: 3 });
    expect(built.rows.every((row) => row.sourceId === "chapter-006-r3" && row.revision === 3)).toBe(true);
  });

  it("sourceScript 对齐本章最新的 scriptDraft 条目(按 updatedAt 取最新,不按数组先后;别章的条目不算)", () => {
    const c = regenChapter(6, 3);
    const input = regenInputs(c);
    // 数组序故意乱放:原草稿在前,更旧与更新的草稿在后;最前面再塞一条别章的、时间最新的草稿
    input.agentWorkData.unshift({ id: "work-other-chapter", key: "scriptDraft", episodeId: "chapter-009", data: "别章草稿", updatedAt: c.draftUpdatedAt + 99999 });
    input.agentWorkData.push({ id: "work-older", key: "scriptDraft", episodeId: c.id, data: "更旧的草稿", updatedAt: c.draftUpdatedAt - 5000 });
    input.agentWorkData.push({ id: "work-newest", key: "scriptDraft", episodeId: c.id, data: "最新的草稿", updatedAt: c.draftUpdatedAt + 5000 });
    const built = buildRegenerateRows({ ...input, parseStoryboardTable: appParse, toStoryboardItems: appToItems });
    const expected = { entryId: "work-newest", updatedAt: c.draftUpdatedAt + 5000 };
    expect(built.sourceScript).toEqual(expected);
    expect(built.draftEntries).toBe(4);
    expect(built.rows.every((row) => JSON.stringify(row.sourceScript) === JSON.stringify(expected))).toBe(true);
  });

  it("在役分镜表文本过不了应用解析门(序号断档、出镜语义不合法)→ 拒,不出行", () => {
    const c = regenChapter(6, 3);
    const gapIndex = c.tableText.replace("| 2 |", "| 5 |");
    const badSemantics = c.tableText.replace('"sceneViewpointId":"sv-workshop-day-v1","personFree":false', '"sceneViewpointId":"","personFree":false');
    expect(parseStoryboardTable(gapIndex, c.id, { requireShotSemantics: true }).errors.length).toBeGreaterThan(0);
    expect(parseStoryboardTable(badSemantics, c.id, { requireShotSemantics: true }).errors.length).toBeGreaterThan(0);
    expect(() => buildRegenerateRows({ ...regenInputs({ ...c, tableText: gapIndex }), parseStoryboardTable: appParse, toStoryboardItems: appToItems })).toThrow(/过不了应用自己的解析/);
    expect(() => buildRegenerateRows({ ...regenInputs({ ...c, tableText: badSemantics }), parseStoryboardTable: appParse, toStoryboardItems: appToItems })).toThrow(/过不了应用自己的解析/);
  });

  const refuseCases: Array<[string, (input: RegenInputs) => RegenInputs, RegExp]> = [
    ["没有 novelChapters 条目(章身份无从取)", (input) => ({ ...input, novelChapters: [] }), /novelChapters 条目/],
    ["没有 storyboardTable 条目(在役文本无从取)", (input) => ({ ...input, agentWorkData: input.agentWorkData.filter((item) => (item as { key: string }).key !== "storyboardTable") }), /storyboardTable 条目/],
    ["没有 scriptDraft 条目(sourceScript 无从对齐)", (input) => ({ ...input, agentWorkData: input.agentWorkData.filter((item) => (item as { key: string }).key !== "scriptDraft") }), /scriptDraft 条目/],
    ["条目都挂在别章名下", (input) => ({ ...input, agentWorkData: input.agentWorkData.map((item) => ({ ...(item as object), episodeId: "chapter-009" })) }), /storyboardTable 条目/],
  ];

  it.each(refuseCases)("取不到依据就拒,不绕:%s", (_label, tamper, pattern) => {
    const c = regenChapter(6, 3);
    expect(() => buildRegenerateRows({ ...tamper(regenInputs(c)), parseStoryboardTable: appParse, toStoryboardItems: appToItems })).toThrow(pattern);
  });
});

// ---------- 方案 C:补字段 + 对齐指纹 ----------

describe("方案 C 两章:补字段 + 对齐指纹 buildGapChapter", () => {
  it("条目的编号、updatedAt、正文与备份逐字相同;补上的四个字段齐:episodeId=章目录名、sourceId=分镜行的 sourceId、revision=1、createdAt=updatedAt", () => {
    const root = scratch("gap");
    const chapter = gapChapter(94, 2, { rowsSourceId: "chapter-094-win" });
    const chaptersDir = writeBackup(root, [chapter]);
    // 备份原值取自盘上(不是夹具内存),比的是「落盘的备份件」
    const backup = (JSON.parse(fs.readFileSync(path.join(chaptersDir, chapter.id, backupFile(chapter.id, "agent-work-data")), "utf8")) as { state: { agentWorkData: Record<string, unknown>[] } }).state.agentWorkData;
    const built = buildGapChapter({ chapterId: chapter.id, backupChaptersDir: chaptersDir });
    expect(built.entries).toHaveLength(3);
    built.entries.forEach((entry, i) => {
      const original = backup[i]!;
      expect(entry.id).toBe(original.id);
      expect(entry.key).toBe(original.key);
      expect(entry.updatedAt).toBe(original.updatedAt);
      expect(entry.data).toBe(original.data);
      expect(entry).toMatchObject({ episodeId: "chapter-094", sourceId: "chapter-094-win", revision: 1, createdAt: original.updatedAt });
      // 备份里原有的键一个不少、一个没改;补的四个键接在后面
      expect(Object.keys(entry)).toEqual([...Object.keys(original), "episodeId", "sourceId", "revision", "createdAt"]);
    });
    expect(built.entries.map((entry) => entry.key)).toEqual(["scriptDraft", "directorPlan", "storyboardTable"]);
    expect(built.entries).toEqual(expectedGapEntries(chapter));
    expect(built.files).toEqual([backupFile(chapter.id, "agent-work-data"), backupFile(chapter.id, "storyboards")]);
  });

  it("分镜行:除 sourceScript 外逐字段与备份原值相同(键序也不动);sourceScript 逐行改指 gap 草稿条目", () => {
    const root = scratch("gap");
    const chapter = gapChapter(95, 23);
    const chaptersDir = writeBackup(root, [chapter]);
    const built = buildGapChapter({ chapterId: chapter.id, backupChaptersDir: chaptersDir });
    const draft = chapter.entries.find((entry) => entry.key === "scriptDraft")!;
    expect(built.sourceScript).toEqual({ entryId: draft.id, updatedAt: draft.updatedAt });
    expect(built.sourceId).toBe("chapter-095");
    expect(built.rows).toHaveLength(23);
    built.rows.forEach((row, i) => {
      const { sourceScript: previous, ...restOriginal } = chapter.rows[i]!;
      const { sourceScript: now, ...restNow } = row;
      expect(restNow).toEqual(restOriginal);
      expect(now).toEqual({ entryId: draft.id, updatedAt: draft.updatedAt });
      expect(previous).toEqual({ entryId: "work-1794822095000-ep095v1", updatedAt: 1794822095000 });
      expect(Object.keys(row)).toEqual(Object.keys(chapter.rows[i]!));
    });
    expect(built.rows).toEqual(expectedGapRows(chapter));
    // 读回来的原行也原样(没被就地改写)
    expect(built.original.rows[0]!.sourceScript).toEqual({ entryId: "work-1794822095000-ep095v1", updatedAt: 1794822095000 });
  });

  type GapTamper = (chapter: GapFixture) => GapFixture;
  const refuseCases: Array<[string, GapTamper, RegExp]> = [
    ["条目带着约定之外的键", (chapter) => ({ ...chapter, entries: chapter.entries.map((entry, i) => (i === 0 ? { ...entry, episodeId: "chapter-999" } : entry)) }), /约定之外的键/],
    ["条目不是三个 key 各一条(多出一条 scriptDraft)", (chapter) => ({ ...chapter, entries: [...chapter.entries, { key: "scriptDraft", data: "第二条草稿", updatedAt: 3, id: "work-dup-gap" }] }), /各一条/],
    ["条目的 updatedAt 不是数字", (chapter) => ({ ...chapter, entries: chapter.entries.map((entry, i) => (i === 0 ? { ...entry, updatedAt: String(entry.updatedAt) } : entry)) }), /不合法/],
    ["分镜行的 episodeId 不是本章", (chapter) => ({ ...chapter, rows: chapter.rows.map((row, i) => (i === 1 ? { ...row, episodeId: "chapter-095" } : row)) }), /episodeId/],
    ["分镜行序号不是 1..N 连续升序", (chapter) => ({ ...chapter, rows: chapter.rows.map((row, i) => (i === 1 ? { ...row, index: 5 } : row)) }), /序号/],
    ["分镜行 id 有重复", (chapter) => ({ ...chapter, rows: chapter.rows.map((row, i) => (i === 1 ? { ...row, id: chapter.rows[0]!.id } : row)) }), /id 有重复/],
    ["分镜行的 sourceId 不全相同", (chapter) => ({ ...chapter, rows: chapter.rows.map((row, i) => (i === 1 ? { ...row, sourceId: "chapter-094-other" } : row)) }), /sourceId 不全相同/],
    ["分镜片没有行", (chapter) => ({ ...chapter, rows: [] }), /没有行/],
  ];

  it.each(refuseCases)("备份不合约定就拒,不改备份去迁就:%s", (_label, tamper, pattern) => {
    const root = scratch("gap");
    const chaptersDir = writeBackup(root, [tamper(gapChapter(94, 3))]);
    expect(() => buildGapChapter({ chapterId: "chapter-094", backupChaptersDir: chaptersDir })).toThrow(pattern);
  });

  it("备份夹里没有这一章的目录、或缺分镜片 → 拒", () => {
    const root = scratch("gap");
    const chaptersDir = writeBackup(root, [gapChapter(94, 2)]);
    expect(() => buildGapChapter({ chapterId: "chapter-095", backupChaptersDir: chaptersDir })).toThrow(/备份夹里没有这一章的目录/);
    fs.rmSync(path.join(chaptersDir, "chapter-094", backupFile("chapter-094", "storyboards")));
    expect(() => buildGapChapter({ chapterId: "chapter-094", backupChaptersDir: chaptersDir })).toThrow(/没有 storyboards-/);
  });
});

// ---------- 规划产物核对(纯函数 + 主流程) ----------

describe("保险 3 规划器产物核对:落错章或撞名即拒", () => {
  const regen = regenChapter(6, 2);
  const gap = gapChapter(94, 2);
  const chapters = [
    { id: regen.id, kind: "regenerate" as const, rows: oracleRows(regen), entries: [] as WorkItem[] },
    { id: gap.id, kind: "gap" as const, rows: expectedGapRows(gap), entries: expectedGapEntries(gap) },
  ];
  const legal = planWithAppPlanner(chapters[1]!.entries, [...chapters[0]!.rows, ...chapters[1]!.rows]);
  const check = (planned: PlannedFile[], existing: ReadonlySet<string> = new Set()): { ok: boolean; reason: string } =>
    checkPlannedRestore({ planned, chapters, existingNames: existing, isSafeShardName: isSafeShardFileName });

  it("合规产物(章目录对、名唯一、不撞现有名、逐字往返、每章域形状对、片数对得上)才过", () => {
    expect(legal.map((file) => file.name)).toEqual([
      expect.stringMatching(/^chapters\/chapter-094\/agent-work-data-001-[0-9a-f]+\.json$/),
      expect.stringMatching(/^chapters\/chapter-006\/storyboards-001-[0-9a-f]+\.json$/),
      expect.stringMatching(/^chapters\/chapter-094\/storyboards-001-[0-9a-f]+\.json$/),
    ]);
    expect(check(legal)).toEqual({ ok: true, reason: "" });
    expect(check(legal, new Set(["core-1.json"])).ok).toBe(true);
  });

  it("产物落到别的章目录就不过(哪怕那个章也在本批里)", () => {
    const misplacedInBatch = legal.map((file) => (file.name.includes("/chapter-006/") ? { ...file, name: file.name.replace("chapter-006", "chapter-094") } : file));
    const misplacedOutside = legal.map((file) => (file.name.includes("/chapter-006/") ? { ...file, name: file.name.replace("chapter-006", "chapter-1558") } : file));
    expect(check(misplacedInBatch).ok).toBe(false);
    expect(check(misplacedInBatch).reason).toMatch(/条目逐字往返=false/);
    expect(check(misplacedOutside).ok).toBe(false);
    expect(check(misplacedOutside).reason).toMatch(/^产物名合法=false; 名唯一=true;/);
  });

  it("撞上现有分片名就不过", () => {
    const result = check(legal, new Set([legal[1]!.name]));
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/^产物名合法=true; 名唯一=true; 撞现有名=1\(/);
  });

  it("产物名有重复就不过(并进去就是清单重复登记)", () => {
    const result = check([...legal, legal[1]!]);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/名唯一=false/);
  });

  it("往返里少了一行、或混进了别章的行,都不过(同一章只许登记这一套行)", () => {
    const dropped = legal.map((file, i) => (i === 1 ? { ...file, content: JSON.stringify({ state: { storyboards: chapters[0]!.rows.slice(1) }, version: 11 }) } : file));
    const extra = legal.map((file, i) => (i === 2 ? { ...file, content: JSON.stringify({ state: { storyboards: [...chapters[1]!.rows, chapters[0]!.rows[0]] }, version: 11 }) } : file));
    for (const result of [check(dropped), check(extra)]) {
      expect(result.ok).toBe(false);
      expect(result.reason).toMatch(/条目逐字往返=false/);
    }
  });

  it("regenerate 章多出条目片、gap 章缺条目片、多出来一片(不在任何章的账上),都不过", () => {
    // regenerate 章(chapter-006)名下多了一片条目片
    const regenWithAwd = checkPlannedRestore({ planned: [legal[1]!, { ...legal[0]!, name: legal[0]!.name.replace("chapter-094", "chapter-006") }], chapters: [chapters[0]!], existingNames: new Set(), isSafeShardName: isSafeShardFileName });
    expect(regenWithAwd.ok).toBe(false);
    expect(regenWithAwd.reason).toMatch(/^产物名合法=true; 名唯一=true; 撞现有名=0\(\); 条目逐字往返=false; 每章域形状=false; 片内容形状=true; 片数对得上=true$/);
    // gap 章(chapter-094)只有分镜片、没有条目片
    const gapWithoutAwd = checkPlannedRestore({ planned: [legal[2]!], chapters: [chapters[1]!], existingNames: new Set(), isSafeShardName: isSafeShardFileName });
    expect(gapWithoutAwd.ok).toBe(false);
    expect(gapWithoutAwd.reason).toMatch(/^产物名合法=true; 名唯一=true; 撞现有名=0\(\); 条目逐字往返=false; 每章域形状=false; 片内容形状=true; 片数对得上=true$/);
    // 多出来一片:名合法、不撞,但正文不是分片信封(空片)
    const orphan = check([...legal, { name: "chapters/chapter-006/storyboards-002-abcdef01.json", content: "{}" }]);
    expect(orphan.ok).toBe(false);
    expect(orphan.reason).toMatch(/^产物名合法=true; 名唯一=true; 撞现有名=0\(\); 条目逐字往返=true; 每章域形状=true; 片内容形状=false; 片数对得上=true$/);
  });

  it("片正文与文件名里的域不一致、域是空数组、或不是 JSON,都不过(哪怕名合法、不撞、行数对得上)", () => {
    const extra = "chapters/chapter-006/storyboards-002-abcdef01.json";
    // 多出的第二片:名字说 storyboards,正文却是条目域(非空)——只有「片内容形状」这一个条件不过
    const crossDomain = check([...legal, { name: extra, content: legal[0]!.content }]);
    expect(crossDomain.ok).toBe(false);
    expect(crossDomain.reason).toMatch(/^产物名合法=true; 名唯一=true; 撞现有名=0\(\); 条目逐字往返=true; 每章域形状=true; 片内容形状=false; 片数对得上=true$/);
    // 多出的第二片:域是空数组
    const empty = check([...legal, { name: extra, content: JSON.stringify({ state: { storyboards: [] }, version: 11 }) }]);
    expect(empty.ok).toBe(false);
    expect(empty.reason).toMatch(/^产物名合法=true; 名唯一=true; 撞现有名=0\(\); 条目逐字往返=true; 每章域形状=true; 片内容形状=false; 片数对得上=true$/);
    // 正文不是 JSON
    const notJson = check([...legal, { name: extra, content: "{ 不是 json" }]);
    expect(notJson.ok).toBe(false);
    expect(notJson.reason).toMatch(/片内容形状=false/);
  });

  it("每个产物名都要过应用的 isSafeShardFileName:应用说哪一片不安全就不过(正则对得上也不行)", () => {
    const asked: string[] = [];
    const unsafe = legal[1]!.name;
    const result = checkPlannedRestore({ planned: legal, chapters, existingNames: new Set(), isSafeShardName: (name) => {
      asked.push(name);
      return name !== unsafe;
    } });
    expect(asked).toEqual(legal.map((file) => file.name));
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/^产物名合法=false; 名唯一=true; 撞现有名=0\(/);
  });

  it("主流程里规划器把一片落到了别的章目录(本批之外的章 / 本批之内的章)→ 中止不写,项目目录一个字节不动", () => {
    const misplace = (to: string) => (awd: WorkItem[], rows: Row[]): PlannedFile[] =>
      planWithAppPlanner(awd, rows).map((file) => (file.name.includes("/chapter-006/") ? { ...file, name: file.name.replace("chapter-006", to) } : file));
    const outside = harness({ regenerate: [regenChapter(6, 3), regenChapter(9, 4)], gap: [] });
    const outsideBefore = fingerprint(outside.projectDir);
    expect(captureFailure(() => runRestore(deps(outside, { planShards: misplace("chapter-1558") })))).toMatch(/^中止不写: 产物名合法=false; 名唯一=true;/);
    expect(fingerprint(outside.projectDir)).toEqual(outsideBefore);
    expect(fs.existsSync(lockPath(outside))).toBe(false);
    const inside = harness({ regenerate: [regenChapter(6, 3), regenChapter(9, 4)], gap: [] });
    const insideBefore = fingerprint(inside.projectDir);
    expect(captureFailure(() => runRestore(deps(inside, { planShards: misplace("chapter-009") })))).toMatch(/^中止不写: 产物名合法=true; 名唯一=true; 撞现有名=0\(\); 条目逐字往返=false; 每章域形状=false/);
    expect(fingerprint(inside.projectDir)).toEqual(insideBefore);
    expect(fs.existsSync(lockPath(inside))).toBe(false);
  });

  it("主流程里规划器给的某章少了一行 → 中止不写", () => {
    const h = harness({ regenerate: [regenChapter(6, 3)], gap: [] });
    const before = fingerprint(h.projectDir);
    const message = captureFailure(() => runRestore(deps(h, {
      planShards: (awd, rows) => planWithAppPlanner(awd, rows.slice(1)),
    })));
    expect(message).toMatch(/条目逐字往返=false/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });
});

// ---------- 杂项纯函数 ----------

describe("杂项纯函数", () => {
  it("normalizeRequested:两类章号并成升序去重的一串;同一章号同时列在两类里就拒;缺省就是 8 章", () => {
    expect(normalizeRequested({ regenerate: [45, 6, 6], gap: [95, 94] })).toEqual([
      { n: 6, kind: "regenerate" }, { n: 45, kind: "regenerate" }, { n: 94, kind: "gap" }, { n: 95, kind: "gap" },
    ]);
    expect(normalizeRequested()).toHaveLength(8);
    expect(normalizeRequested()[0]).toEqual({ n: 6, kind: "regenerate" });
    expect(normalizeRequested()[7]).toEqual({ n: 95, kind: "gap" });
    expect(() => normalizeRequested({ regenerate: [94], gap: [94] })).toThrow(/同时列在/);
  });

  it("plannerInput:空域不放进去(放了,规划器会把空数组当成 core 键另出一片)", () => {
    expect(JSON.parse(plannerInput([], [{ id: "sb-1", index: 1, episodeId: "chapter-006" }], 11))).toEqual({ state: { storyboards: [{ id: "sb-1", index: 1, episodeId: "chapter-006" }] }, version: 11 });
    expect(JSON.parse(plannerInput([], [], 11))).toEqual({ state: {}, version: 11 });
  });

  it("取证预期行数表就是 1220 的取证结果(六章 23/20/22/24/24/22,两章 18/23)", () => {
    expect(EXPECTED_ROWS).toEqual({ 6: 23, 9: 20, 11: 22, 24: 24, 26: 24, 45: 22, 94: 18, 95: 23 });
  });
});

// ---------- 计划模式 ----------

describe("计划模式:零写盘", () => {
  it("不带 VOL1_APPLY:项目目录与备份夹一个字节都不变(连修改时间),不建锁,报告只落在指定路径", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    const backupBefore = fingerprint(h.backupChapters);
    const checker = fakeChecker(() => []);
    const report = runRestore(deps(h, { apply: false, checkAppRunning: checker.check }));
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fingerprint(h.backupChapters)).toEqual(backupBefore);
    expect(fs.existsSync(path.join(h.projectDir, "backups"))).toBe(false);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    expect(report.mode).toBe("plan");
    expect(report.writePhase).toBeUndefined();
    expect(report.applied).toBeUndefined();
    expect(report.guards).toBeUndefined();
    expect(report.plan.totalNewShards).toBe(3);
    expect(report.plan.manifestShardsAfter).toBe(JSON.parse(h.manifestBytes.toString("utf8")).shards.length + 3);
    expect(readReport(h).mode).toBe("plan");
    expect(checker.calls()).toBe(1);
  });

  it("计划模式不给报告路径就哪里都不写", () => {
    const h = harness();
    const before = fingerprint(h.root);
    runRestore(deps(h, { apply: false, reportPath: "" }));
    expect(fingerprint(h.root)).toEqual(before);
  });

  it("真项目、计划模式、应用在驾:中止,存盘不变", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    expect(() => runRestore(deps(h, { apply: false, isRealProject: true, checkAppRunning: () => APP_HIT }))).toThrow(/应用正在运行/);
    expect(fingerprint(h.projectDir)).toEqual(before);
  });
});

// ---------- 实写成功路径 ----------

describe("实写成功路径", () => {
  it("清单只增、其余键不变、分片落盘且逐章读回逐字相同、锁已释放、报告按契约记全", () => {
    const h = harness();
    const before = JSON.parse(h.manifestBytes.toString("utf8")) as Manifest;
    const report = runRestore(deps(h));
    expect(report.mode).toBe("apply");
    expect(report.writePhase).toBe("verified");
    // 契约字段
    expect(report.isRealProject).toBe(false);
    expect(report.requested).toBe(2);
    expect(report.skippedAlreadyInStore).toEqual([]);
    expect(report.chapters.map((chapter) => [chapter.id, chapter.kind, chapter.rows])).toEqual([["chapter-006", "regenerate", 3], ["chapter-094", "gap", 2]]);
    expect(report.store.manifestShardsBefore).toBe(before.shards.length);
    expect(report.plan).toMatchObject({
      totalNewShards: 3, manifestShardsAfter: before.shards.length + 3,
      manifestOthersUnchanged: true, chapterIndexUnchanged: true, activeChapterUnchanged: true, versionUnchanged: true,
    });
    expect(report.applied).toMatchObject({ written: report.plan.newShards, verified: true, manifestShardsAfter: before.shards.length + 3 });
    expect(report.applied?.fullReadOk).toBeUndefined();
    expect(report.guards?.lock).toMatchObject({ dir: lockPath(h), released: true });
    expect(path.basename(report.guards?.lock?.holderFile ?? "")).toContain("测试批");
    expect(report.guards?.appRunningRechecks).toEqual([
      { at: "before-first-shard", blocked: false, hits: [] },
      { at: "before-manifest-swap", blocked: false, hits: [] },
    ]);
    expect(report.guards?.manifestRecheck).toMatchObject({ unchanged: true, sha256AtStart: sha(h.manifestBytes), sha256Now: sha(h.manifestBytes) });
    expect(report.guards?.snapshot).toBeUndefined();
    expect(report.guards?.sourceRecheck).toEqual({ checked: 5, changed: [] });
    expect(report.failure).toBeUndefined();
    // 盘上:清单只增
    const after = readManifest(h);
    expect(after.shards).toEqual([...before.shards, ...report.plan.newShards]);
    const { shards: _afterShards, ...restAfter } = after;
    const { shards: _beforeShards, ...restBefore } = before;
    expect(restAfter).toEqual(restBefore);
    for (const name of report.plan.newShards) expect(fs.existsSync(path.join(h.store, name))).toBe(true);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    // 每章:分片名、行数、逐字往返
    const [ch6, ch94] = report.chapters;
    expect(ch6?.shards).toHaveLength(1);
    expect(ch6?.shards[0]).toMatch(/^chapters\/chapter-006\/storyboards-001-[0-9a-f]+\.json$/);
    expect(shardItems(h, ch6?.shards[0] ?? "", "storyboards")).toEqual(oracleRows(h.regenerate[0]!));
    expect(ch6?.sourceScript).toEqual({ entryId: h.regenerate[0]!.draftId, updatedAt: h.regenerate[0]!.draftUpdatedAt });
    expect(ch6?.rowsExpected).toBe(3);
    expect(ch94?.shards).toHaveLength(2);
    const awdShard = ch94?.shards.find((name) => name.includes("/agent-work-data-")) ?? "";
    const sbShard = ch94?.shards.find((name) => name.includes("/storyboards-")) ?? "";
    expect(shardItems(h, awdShard, "agentWorkData")).toEqual(expectedGapEntries(h.gap[0]!));
    expect(shardItems(h, sbShard, "storyboards")).toEqual(expectedGapRows(h.gap[0]!));
    expect(ch94?.previousSourceScripts).toEqual(h.gap[0]!.rows.map((row) => row.sourceScript));
    // 报告文件与返回的一致
    expect(readReport(h)).toEqual(report);
  });

  it("六章的行数与逐字往返:每章 1 片 storyboards-001-<戳>.json,库里的行 = 应用函数对在役文本直算的行;写前就在盘上的分片一个字节没动", () => {
    const fixtures = [regenChapter(6, 5), regenChapter(9, 4), regenChapter(45, 7)];
    const h = harness({ regenerate: fixtures, gap: [] });
    const shardsBefore = JSON.parse(h.manifestBytes.toString("utf8")) as Manifest;
    const existing = new Map(shardsBefore.shards.map((name) => [name, fs.readFileSync(path.join(h.store, name))] as const));
    const report = runRestore(deps(h));
    expect(report.applied?.verified).toBe(true);
    expect(report.chapters.map((chapter) => [chapter.id, chapter.rows])).toEqual([["chapter-006", 5], ["chapter-009", 4], ["chapter-045", 7]]);
    expect(report.plan.totalNewShards).toBe(3);
    for (const chapter of report.chapters) {
      expect(chapter.shards).toHaveLength(1);
      expect(chapter.shards[0]).toMatch(new RegExp(`^chapters/${chapter.id}/storyboards-001-[0-9a-f]+\\.json$`));
      const fixture = fixtures.find((item) => item.id === chapter.id)!;
      const rows = shardItems(h, chapter.shards[0]!, "storyboards");
      expect(rows).toHaveLength(fixture.rows);
      expect(JSON.stringify(rows)).toBe(JSON.stringify(oracleRows(fixture)));
    }
    for (const [name, bytes] of existing) expect(fs.readFileSync(path.join(h.store, name)).equals(bytes)).toBe(true);
  });


  it("只增合并与 chapterIndex/activeChapterId 不变:清单原有条目逐条不动(含顺序),三个键原样,写前清单留底逐字节相同", () => {
    const h = harness({
      manifestPatch: (manifest) => {
        manifest.shards = ["core-1.json", "materials-aaaaaaaa.json", ...(manifest.shards as string[]).slice(1), "agent-runs-001-deadbeef.json"];
        manifest.chapterIndex = [{ id: "chapter-001", title: "第1章" }, { id: "chapter-006", title: "第6章" }, { id: "chapter-094", title: "第94章" }];
        manifest.activeChapterId = "chapter-094";
      },
    });
    writeFileRecursive(path.join(h.store, "core-1.json"), JSON.stringify({ state: {}, version: 11 }));
    writeFileRecursive(path.join(h.store, "agent-runs-001-deadbeef.json"), JSON.stringify({ state: { agentRuns: [] }, version: 11 }));
    const before = readManifest(h);
    const beforeBytes = fs.readFileSync(h.manifestPath);
    const report = runRestore(deps(h));
    expect(report.writePhase).toBe("verified");
    const after = readManifest(h);
    expect(after.shards.slice(0, before.shards.length)).toEqual(before.shards);
    expect(after.shards.slice(before.shards.length)).toEqual(report.plan.newShards);
    expect(after.chapterIndex).toEqual(before.chapterIndex);
    expect(after.activeChapterId).toBe("chapter-094");
    expect(after.version).toBe(11);
    expect(Object.keys(after)).toEqual(Object.keys(before));
    expect(fs.readFileSync(manifestBackupPath(h)).equals(beforeBytes)).toBe(true);
  });

  it("整库读回复核(VOL1_FULL_READ_CHECK)开着时:用应用整库读取接口读得回,报告记 fullReadOk", () => {
    const h = harness({ regenerate: [regenChapter(6, 3), regenChapter(9, 4)], gap: [gapChapter(94, 2)] });
    let reads = 0;
    const report = runRestore(deps(h, {
      fullReadCheck: true,
      readWholeStore: () => {
        reads += 1;
        return readWholeViaApp(h);
      },
    }));
    expect(reads).toBe(1);
    expect(report.applied?.fullReadOk).toBe(true);
    expect(report.applied?.verified).toBe(true);
  });

  it("整库读回的内容与喂进去的不一致(少了两章的行)→ 判复核不过", () => {
    const h = harness();
    expect(() => runRestore(deps(h, { fullReadCheck: true, readWholeStore: () => ({ agentWorkData: [], storyboards: [] }) }))).toThrow(/整库读取不过/);
    expect(readReport(h).applied).toMatchObject({ verified: false, fullReadOk: false });
  });

  it("已在位的章跳过:六章看分镜片、两章看剧本条目片;其余章照常恢复", () => {
    const h = harness({
      regenerate: [regenChapter(6, 3), regenChapter(9, 4)],
      gap: [gapChapter(94, 2), gapChapter(95, 3)],
      storyboardsInStore: [6],
      agentWorkDataInStore: [94],
    });
    const report = runRestore(deps(h));
    expect(report.skippedAlreadyInStore).toEqual(["chapter-006", "chapter-094"]);
    expect(report.chapters.map((chapter) => [chapter.id, chapter.kind])).toEqual([["chapter-009", "regenerate"], ["chapter-095", "gap"]]);
    expect(report.requested).toBe(4);
    expect(report.applied?.verified).toBe(true);
    expect(report.plan.totalNewShards).toBe(3);
  });

  it("重跑一遍:全部已在位,chapters 为空数组、skippedAlreadyInStore 记全、存盘不动、不建锁", () => {
    const h = harness();
    runRestore(deps(h));
    const before = fingerprint(h.projectDir);
    const again = runRestore(deps(h));
    expect(again.chapters).toEqual([]);
    expect(again.skippedAlreadyInStore).toEqual(["chapter-006", "chapter-094"]);
    expect(again.requested).toBe(2);
    expect(again.mode).toBe("plan");
    expect(again.writePhase).toBeUndefined();
    expect(again.plan.totalNewShards).toBe(0);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("同一章不许登记两套行:两章在库里已有分镜片却没有条目片 → 拒,一个字节不写", () => {
    const h = harness({ storyboardsInStore: [94] });
    const before = fingerprint(h.projectDir);
    expect(() => runRestore(deps(h))).toThrow(/chapter-094.*两套行/);
    expect(fingerprint(h.projectDir)).toEqual(before);
  });

  it("行数与取证预期不符 → 拒(取证之后源件或解析函数变过),不写", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    expect(() => runRestore(deps(h, { expectedRows: { 6: 23, 94: 18 } }))).toThrow(/chapter-006.*取证预期/);
    expect(fingerprint(h.projectDir)).toEqual(before);
  });
});

// ---------- W1 在驾 ----------

describe("W1 在驾拒写与换清单前复查(真项目)", () => {
  it("两次复核的时点:第二次调用时分片还没落盘、清单没动;第三次调用时分片已落盘、清单还没换", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const seen: Array<{ call: number; newShardOnDisk: boolean; manifestUntouched: boolean }> = [];
    const checker = fakeChecker(
      () => [],
      (call) => {
        seen.push({ call, newShardOnDisk: dirFiles(h, "chapter-006", "storyboards").length > 0, manifestUntouched: fs.readFileSync(h.manifestPath).equals(h.manifestBytes) });
      },
    );
    runRestore(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }));
    expect(checker.calls()).toBe(3);
    expect(seen).toEqual([
      { call: 1, newShardOnDisk: false, manifestUntouched: true },
      { call: 2, newShardOnDisk: false, manifestUntouched: true },
      { call: 3, newShardOnDisk: true, manifestUntouched: true },
    ]);
  });

  it("起点就在驾:中止,存盘不变,不建锁,不落报告", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker(() => APP_HIT);
    expect(() => runRestore(deps(h, { isRealProject: true, snapshotRoot: makeSnapshotRoot(h.root, h.manifestBytes), checkAppRunning: checker.check }))).toThrow(/应用正在运行/);
    expect(checker.calls()).toBe(1);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(h.reportPath)).toBe(false);
  });

  it("写第一片之前发现在驾:中止,存盘不变,不建残留,报告记中止且已写清单为空", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker((call) => (call === 2 ? APP_HIT : []));
    expect(() => runRestore(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }))).toThrow(/写入期间被拉起/);
    expect(checker.calls()).toBe(2);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.applied).toMatchObject({ written: [], verified: false });
    expect(report.failure).toContain("写入期间被拉起");
    expect(report.guards?.appRunningRechecks).toEqual([{ at: "before-first-shard", blocked: true, hits: APP_HIT }]);
    expect(report.guards?.lock?.released).toBe(true);
  });

  it("换清单之前发现在驾:中止,本次已写的分片全部撤掉,存盘不变,锁已释放,报告保留已写清单与撤回清单", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker((call) => (call === 3 ? APP_HIT : []));
    expect(() => runRestore(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }))).toThrow(/写入期间被拉起/);
    expect(checker.calls()).toBe(3);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.applied?.written).toEqual(report.plan.newShards);
    expect(report.applied?.written.length).toBeGreaterThan(0);
    expect(report.applied?.rolledBack).toEqual(report.plan.newShards);
    expect(report.applied?.verified).toBe(false);
    expect(report.failure).toContain("写入期间被拉起");
    for (const name of report.plan.newShards) expect(fs.existsSync(path.join(h.store, name))).toBe(false);
  });

  it("真项目实写:快照合格时全程放行,报告记下三次在驾查询与快照两次核对结果", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const checker = fakeChecker(() => []);
    const report = runRestore(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }));
    expect(report.isRealProject).toBe(true);
    expect(report.applied?.verified).toBe(true);
    expect(checker.calls()).toBe(3);
    expect(report.guards?.snapshot).toMatchObject({ ok: true, verified: true, currentManifestSha256: sha(h.manifestBytes) });
    expect(report.guards?.snapshotRecheck).toMatchObject({ ok: true, verified: true });
  });

  it("演练目录(非真项目)只记录不拦:应用全程在驾也照常写完", () => {
    const h = harness();
    const report = runRestore(deps(h, { checkAppRunning: () => APP_HIT }));
    expect(report.appRunning).toBe(true);
    expect(report.applied?.verified).toBe(true);
    expect(report.guards?.appRunningRechecks).toEqual([
      { at: "before-first-shard", blocked: false, hits: APP_HIT },
      { at: "before-manifest-swap", blocked: false, hits: APP_HIT },
    ]);
  });
});

// ---------- W2 排它锁与清单比对、源件再核 ----------

describe("W2 排它锁、清单逐字节比对两次、源件再核", () => {
  it("锁目录与主导入器是同一个,写入期间一直持有:写第一片之前、换清单之前、换清单之后、整库读回时,另一批来取都取不到", () => {
    const h = harness();
    expect(lockPath(h)).toBe(path.join(h.projectDir, "backups", "store", "three-artifacts-ingest.lock"));
    const seen: string[] = [];
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call >= 2) seen.push(`在驾查询${call}:${probeLock(h)}`);
      },
    );
    const report = runRestore(
      deps(h, {
        fullReadCheck: true,
        checkAppRunning: checker.check,
        afterManifestSwap: () => {
          seen.push(`换清单之后:${probeLock(h)}`);
        },
        readWholeStore: () => {
          seen.push(`整库读回:${probeLock(h)}`);
          return readWholeViaApp(h);
        },
      }),
    );
    expect(checker.calls()).toBe(3);
    expect(seen).toEqual(["在驾查询2:held", "在驾查询3:held", "换清单之后:held", "整库读回:held"]);
    expect(report.applied?.verified).toBe(true);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    // 写前清单留底也在:文件名带批次标签
    expect(fs.readdirSync(backupsDir(h))).toEqual([path.basename(manifestBackupPath(h))]);
    expect(fs.readFileSync(manifestBackupPath(h)).equals(h.manifestBytes)).toBe(true);
  });

  it("出错的路径上锁同样握到最后一刻:换清单之前判定在驾的那一刻锁还在手里,中止收尾之后才放", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const seen: string[] = [];
    const checker = fakeChecker(
      (call) => (call === 3 ? APP_HIT : []),
      (call) => {
        if (call === 3) seen.push(`判定在驾的那一刻:${probeLock(h)}`);
      },
    );
    expect(() => runRestore(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }))).toThrow(/写入期间被拉起/);
    expect(seen).toEqual(["判定在驾的那一刻:held"]);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("主导入器持锁期间(同一个锁目录):恢复工具取不到就中止,点名占锁的批次,自己一个字节不写;锁放了之后照常写完", () => {
    const h = harness();
    const holder = acquireIngestLock({ projectDir: h.projectDir, batchLabel: "batch-A", pid: 424242 });
    const before = fingerprint(h.projectDir);
    let caught: unknown;
    try {
      runRestore(deps(h, { batchLabel: "batch-B" }));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(IngestLockHeldError);
    expect((caught as Error).message).toContain("batch-A");
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(h.reportPath)).toBe(false);
    expect(holder.release().ok).toBe(true);
    expect(runRestore(deps(h, { batchLabel: "batch-B" })).applied?.verified).toBe(true);
  });

  it("清单在开跑之后、首次比对之前变了:中止,不覆盖清单,除清单被别人改过之外什么都没动", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    const outsider = Buffer.concat([h.manifestBytes, Buffer.from("\n")]);
    const checker = fakeChecker(() => []);
    expect(() =>
      runRestore(
        deps(h, {
          checkAppRunning: checker.check,
          planShards: (awd, rows) => {
            fs.writeFileSync(h.manifestPath, outsider);
            return planWithAppPlanner(awd, rows);
          },
        }),
      ),
    ).toThrow(/读取之后存盘清单已变化/);
    expect(checker.calls()).toBe(1);
    expect(fs.readFileSync(h.manifestPath).equals(outsider)).toBe(true);
    expect(dirFiles(h, "chapter-006", "storyboards")).toEqual([]);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.applied?.written).toEqual([]);
    fs.writeFileSync(h.manifestPath, h.manifestBytes);
    fs.rmSync(path.dirname(h.reportPath), { recursive: true, force: true });
    expect(fingerprint(h.projectDir).contentHash).toBe(before.contentHash);
    expect(fingerprint(h.projectDir).entries).toBe(before.entries);
  });

  it("清单在分片写完之后、换清单之前变了(哪怕只多一个换行):中止,不覆盖清单,撤回本次新片;报告记第二次比对", () => {
    const h = harness();
    const outsider = Buffer.concat([h.manifestBytes, Buffer.from("\n")]);
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call === 3) fs.writeFileSync(h.manifestPath, outsider);
      },
    );
    expect(() => runRestore(deps(h, { checkAppRunning: checker.check }))).toThrow(/清单已变化/);
    expect(fs.readFileSync(h.manifestPath).equals(outsider)).toBe(true);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.guards?.manifestRecheck).toMatchObject({ unchanged: false, sha256AtStart: sha(h.manifestBytes), sha256Now: sha(outsider) });
    expect(report.applied?.rolledBack).toEqual(report.plan.newShards);
    for (const name of report.plan.newShards) expect(fs.existsSync(path.join(h.store, name))).toBe(false);
  });

  it("源件再核:在役分镜表所在的已登记分片在换清单之前被改了 → 中止,撤回新片,清单不换,报告点名", () => {
    const h = harness();
    const tableShard = registeredShardsOf(JSON.parse(h.manifestBytes.toString("utf8")).shards, "chapter-006", "agent-work-data")[0]!;
    const original = fs.readFileSync(path.join(h.store, tableShard));
    const tampered = Buffer.concat([original, Buffer.from("\n")]);
    const checker = fakeChecker(
      () => [],
      (call) => {
        // 第 3 次在驾查询 = 分片已写完、清单还没换:这时源件被别的东西改了
        if (call === 3) fs.writeFileSync(path.join(h.store, tableShard), tampered);
      },
    );
    expect(() => runRestore(deps(h, { checkAppRunning: checker.check }))).toThrow(/源件在换清单之前变了/);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    expect(fs.readFileSync(path.join(h.store, tableShard)).equals(tampered)).toBe(true);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.guards?.sourceRecheck).toEqual({ checked: 5, changed: [tableShard] });
    expect(report.applied?.rolledBack).toEqual(report.plan.newShards);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("源件再核:备份件在换清单之前被改了 → 同样中止", () => {
    const h = harness();
    const backupPath = path.join(h.backupChapters, "chapter-094", backupFile("chapter-094", "storyboards"));
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call === 3) fs.writeFileSync(backupPath, "{}");
      },
    );
    expect(() => runRestore(deps(h, { checkAppRunning: checker.check }))).toThrow(/源件在换清单之前变了/);
    expect(fs.readFileSync(backupPath, "utf8")).toBe("{}");
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    expect(readReport(h).guards?.sourceRecheck?.changed).toEqual([`chapter-094/${backupFile("chapter-094", "storyboards")}`]);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });
});

// ---------- W3 写前快照 ----------

describe("W3 真项目实写前核写前快照(verified 为真、清单哈希相等)", () => {
  it("外接盘不在:中止,存盘不变,锁已释放,报告记下原因", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    expect(() => runRestore(deps(h, { isRealProject: true }))).toThrow(/写前快照校验不过/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.guards?.snapshot?.ok).toBe(false);
    expect(report.guards?.snapshot?.reason).toMatch(/外接盘/);
  });

  it("快照的 verified 为假:写第一片之前就中止(不等换清单前那道兜底),存盘不变,报告记下第一次核对的结果", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes, { verified: false });
    const before = fingerprint(h.projectDir);
    expect(() => runRestore(deps(h, { isRealProject: true, snapshotRoot })))
      .toThrow(/写前快照校验不过——现有快照过不了校验:快照 _meta\.json 的 verified 不是 true\(实际 false\)/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.guards?.snapshot).toMatchObject({ ok: false, verified: false });
    expect(report.guards?.snapshotRecheck).toBeUndefined();
    expect(report.applied).toMatchObject({ written: [], rolledBack: [] });
  });

  it("快照的清单哈希与现行清单不符(快照过期):中止", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, Buffer.from('{"shards":["别的"]}', "utf8"));
    expect(() => runRestore(deps(h, { isRealProject: true, snapshotRoot }))).toThrow(/写前快照校验不过/);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    expect(dirFiles(h, "chapter-006", "storyboards")).toEqual([]);
  });

  it("分片写完之后外接盘被拔:换清单之前再核不过,清单不换,新片撤回,存盘内外都回到写前", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call === 3) fs.rmSync(snapshotRoot, { recursive: true, force: true });
      },
    );
    expect(() => runRestore(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }))).toThrow(/换清单之前再核写前快照不过.*快照根目录不在/);
    expect(checker.calls()).toBe(3);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    expect(fingerprint(h.projectDir)).toEqual(before);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.guards?.snapshot?.ok).toBe(true);
    expect(report.guards?.snapshotRecheck).toMatchObject({ ok: false, reason: expect.stringMatching(/快照根目录不在/) });
    expect(report.applied?.rolledBack).toEqual(report.plan.newShards);
  });

  it("演练目录(非真项目)不做快照校验(两次都不做)", () => {
    const h = harness();
    const report = runRestore(deps(h));
    expect(report.guards?.snapshot).toBeUndefined();
    expect(report.guards?.snapshotRecheck).toBeUndefined();
    expect(report.applied?.verified).toBe(true);
  });
});

// ---------- I4 写前清单留底、只写新名、出错撤回 ----------

describe("I4 写前清单留底、只写新名不覆盖、出错撤回与留痕", () => {
  it("实写必须指定报告路径(VOL1_REPORT_JSON),否则在取锁和写盘之前就中止", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker(() => []);
    expect(() => runRestore(deps(h, { reportPath: "", checkAppRunning: checker.check }))).toThrow(/VOL1_REPORT_JSON/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    expect(checker.calls()).toBe(1);
  });

  it("报告路径落在存盘目录内就拒(存盘里只许写分片与清单)", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    expect(() => runRestore(deps(h, { reportPath: path.join(h.store, "ingest", "report.json") }))).toThrow(/报告路径落在存盘目录内/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(path.join(h.store, "ingest"))).toBe(false);
  });

  it("写前清单的原始字节在换清单之前已落到 <项目目录>/backups/store/ 下,文件名带批次标签;开写前的报告就记着它", () => {
    const h = harness();
    // 清单里带一个孤立的 0xFF 字节(解码再编码就变了),证明留的是原始字节
    const text = h.manifestBytes.toString("utf8");
    const cut = Buffer.byteLength(text.slice(0, text.indexOf("第6章") + 3));
    const raw = Buffer.concat([h.manifestBytes.subarray(0, cut), Buffer.from([0xff]), h.manifestBytes.subarray(cut)]);
    fs.writeFileSync(h.manifestPath, raw);
    h.manifestBytes = raw;
    expect(Buffer.from(raw.toString("utf8"), "utf8").equals(raw)).toBe(false);
    let beforeFirstShard: RestoreReport | undefined;
    let atSwap: string[] = [];
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call === 2) beforeFirstShard = readReport(h);
        if (call === 3) atSwap = fs.readdirSync(backupsDir(h));
      },
    );
    const report = runRestore(deps(h, { batchLabel: "卷一补件 1", checkAppRunning: checker.check }));
    const expected = manifestBackupPath(h, "卷一补件_1");
    // 第 3 次在驾查询 = 分片已写完、清单还没换:那时留底已在盘上(锁目录也还在,所以用 contain)
    expect(atSwap).toContain(path.basename(expected));
    expect(fs.readFileSync(expected).equals(raw)).toBe(true);
    expect(report.manifestBackup).toEqual({ path: expected, sha256: sha(raw), bytes: raw.length });
    // 写第一片之前,报告(planned)里已经记着留底在哪
    expect(beforeFirstShard?.writePhase).toBe("planned");
    expect(beforeFirstShard?.manifestBackup).toEqual(report.manifestBackup);
    expect(beforeFirstShard?.plan.newShards).toEqual(report.plan.newShards);
    expect(fs.readdirSync(backupsDir(h))).toEqual([path.basename(expected)]);
  });

  it("清单没换就中止时,留底随撤回一并收走,项目目录回到写前,报告如实记下", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const before = fingerprint(h.projectDir);
    expect(() => runRestore(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: fakeChecker((call) => (call === 3 ? APP_HIT : [])).check }))).toThrow(/写入期间被拉起/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    const report = readReport(h);
    expect(report.manifestBackup).toMatchObject({ removed: true });
    expect(fs.existsSync(report.manifestBackup!.path)).toBe(false);
    expect(fs.existsSync(path.join(h.projectDir, "backups"))).toBe(false);
  });

  it("盘上已有同名未登记文件且内容不同:不覆盖,写第一片之前就中止", () => {
    const h = harness();
    const names = runRestore(deps(h)).plan.newShards;
    // 还原成「上一次写到一半断了」的样子:清单回到写前,新片还留在盘上,其中一片被改过
    fs.writeFileSync(h.manifestPath, h.manifestBytes);
    const conflict = names.find((name) => name.includes("/chapter-094/"))!;
    fs.writeFileSync(path.join(h.store, conflict), "被别人改过的同名文件");
    const before = fingerprint(h.projectDir);
    expect(() => runRestore(deps(h))).toThrow(/同名/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.readFileSync(path.join(h.store, conflict), "utf8")).toBe("被别人改过的同名文件");
  });

  it("盘上已有同名未登记文件但逐字节相同(上次写到一半断了的残件):不重写,直接复用并如实登记", () => {
    const h = harness();
    const first = runRestore(deps(h));
    fs.writeFileSync(h.manifestPath, h.manifestBytes);
    const mtimesBefore = new Map(first.plan.newShards.map((name) => [name, fs.statSync(path.join(h.store, name), { bigint: true }).mtimeNs]));
    const second = runRestore(deps(h));
    expect(second.applied).toMatchObject({ verified: true, written: [], reused: first.plan.newShards });
    expect(second.applied?.rolledBack).toBeUndefined();
    for (const name of first.plan.newShards) expect(fs.statSync(path.join(h.store, name), { bigint: true }).mtimeNs).toBe(mtimesBefore.get(name));
    const before = JSON.parse(h.manifestBytes.toString("utf8")) as Manifest;
    expect(readManifest(h).shards).toEqual([...before.shards, ...first.plan.newShards]);
  });

  /** 把夹具弄成「上一次写到一半断了」的样子:清单回到写前,第一章那一片留着当复用件,其余新片删掉走新写。 */
  function halfWritten(h: Harness): { reusedNames: string[]; freshNames: string[] } {
    const first = runRestore(deps(h));
    fs.writeFileSync(h.manifestPath, h.manifestBytes);
    const reusedNames = first.plan.newShards.filter((name) => name.includes("/chapter-006/"));
    const freshNames = first.plan.newShards.filter((name) => !name.includes("/chapter-006/"));
    for (const name of freshNames) fs.rmSync(path.join(h.store, name));
    return { reusedNames, freshNames };
  }

  it("复用件在换清单之前被改了内容:不覆盖,中止;清单不换,本次新写的撤回,复用件原样留着(1220 评审该修项 2)", () => {
    const h = harness();
    const { reusedNames, freshNames } = halfWritten(h);
    const tampered = reusedNames[0];
    const checker = fakeChecker(
      () => [],
      (call) => {
        // 第 3 次在驾查询 = 新片已写完、清单还没换:这时复用件被改了
        if (call === 3) fs.writeFileSync(path.join(h.store, tampered), "被别人改了");
      },
    );
    expect(() => runRestore(deps(h, { checkAppRunning: checker.check }))).toThrow(/复用的分片.*被改动/);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    for (const name of freshNames) expect(fs.existsSync(path.join(h.store, name))).toBe(false);
    expect(fs.readFileSync(path.join(h.store, tampered), "utf8")).toBe("被别人改了");
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.applied?.written).toEqual(freshNames);
    expect(report.applied?.reused).toEqual(reusedNames);
    expect(report.applied?.rolledBack).toEqual(freshNames);
    expect(report.guards?.reusedRecheck).toEqual({ checked: reusedNames.length, missing: [], changed: [tampered] });
  });

  it("撤回只删本次新写的,复用件留原地:一部分复用、一部分新写,换清单之前发现在驾(1220 评审该修项 2)", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const { reusedNames, freshNames } = halfWritten(h);
    const reusedContent = new Map(reusedNames.map((name) => [name, fs.readFileSync(path.join(h.store, name), "utf8")]));
    expect(() => runRestore(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: fakeChecker((call) => (call === 3 ? APP_HIT : [])).check }))).toThrow(/写入期间被拉起/);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    for (const name of freshNames) expect(fs.existsSync(path.join(h.store, name))).toBe(false);
    for (const name of reusedNames) expect(fs.readFileSync(path.join(h.store, name), "utf8")).toBe(reusedContent.get(name));
    const report = readReport(h);
    expect(report.applied?.written).toEqual(freshNames);
    expect(report.applied?.reused).toEqual(reusedNames);
    expect(report.applied?.rolledBack).toEqual(freshNames);
  });

  it("中止时撤回有一片没删掉:抛出去的错误要带上「撤回失败」与片名,报告同样记下(1220 评审该修项 1)", () => {
    const h = harness();
    const { reusedNames, freshNames } = halfWritten(h);
    const tampered = reusedNames[0];
    const stuck = freshNames[0];
    const checker = fakeChecker(
      () => [],
      (call) => {
        // 第 3 次在驾查询 = 新片已写完、清单还没换:一片复用件被改(触发中止),一片新写的被换成删不掉的目录(撤回会失败)
        if (call === 3) {
          fs.writeFileSync(path.join(h.store, tampered), "被别人改了");
          fs.rmSync(path.join(h.store, stuck));
          fs.mkdirSync(path.join(h.store, stuck));
          fs.writeFileSync(path.join(h.store, stuck, "别人的文件"), "x");
        }
      },
    );
    try {
      const message = captureFailure(() => runRestore(deps(h, { checkAppRunning: checker.check })));
      expect(message).toMatch(/复用的分片.*被改动/);
      expect(message).toContain("撤回失败:" + stuck);
      expect(fs.statSync(path.join(h.store, stuck)).isDirectory()).toBe(true);
      const report = readReport(h);
      expect(report.writePhase).toBe("aborted");
      expect(report.applied?.rolledBack).toEqual(freshNames.filter((name) => name !== stuck));
      expect(report.failure).toContain("撤回失败");
    } finally {
      fs.rmSync(path.join(h.store, stuck), { recursive: true, force: true });
    }
  });

  it("写到一半抛错:清单没换,本次已写的分片撤掉,存盘回到写前,报告保留已写清单与撤回清单", () => {
    const h = harness();
    // 第一章的目录设成只读:规划器先出两章的条目片(写得进去),写到第一章的分镜片时报错
    const firstDir = path.join(h.store, "chapters", "chapter-006");
    fs.chmodSync(firstDir, 0o500);
    const before = fingerprint(h.projectDir);
    let message = "";
    try {
      message = captureFailure(() => runRestore(deps(h)));
    } finally {
      fs.chmodSync(firstDir, 0o755);
    }
    expect(message).toMatch(/EACCES/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    // 规划器的次序:先条目片、后分镜片——条目片那一片写成了,第一章的分镜片没写成
    expect(report.applied?.written).toEqual(report.plan.newShards.slice(0, 1));
    expect(report.applied?.written.length).toBeLessThan(report.plan.newShards.length);
    expect(report.applied?.written.every((name) => name.includes("/agent-work-data-"))).toBe(true);
    expect(report.applied?.rolledBack).toEqual(report.applied?.written);
    expect(report.failure).toBe(message);
  });
});

// ---------- 写后复核 ----------

describe("写后复核:任一条件不过即报错(清单换上之后不撤分片、不再动存盘,报告记 failed 与回退办法)", () => {
  /** 报告里某章的某一片(开写前的报告落盘之后才找得到)。 */
  function newShard(h: Harness, chapter: string, part: "agent-work-data" | "storyboards"): string {
    const record = readReport(h).chapters.find((item) => item.id === chapter);
    const name = record?.shards.find((item) => item.includes(`/${part}-`));
    if (!name) throw new Error(`报告里没有 ${chapter} 的 ${part} 片`);
    return name;
  }

  it("① 登记的分片必须都在盘上:换清单之后、复核之前有一片登记的文件不在了 → 复核不过", () => {
    const h = harness();
    let registeredAtHook = -1;
    const message = captureFailure(() => runRestore(deps(h, { afterManifestSwap: () => {
      // 钩子的时点:清单已经换上(登记数已是「写前 + 新增」),复核还没开始
      registeredAtHook = readManifest(h).shards.length;
      fs.rmSync(path.join(h.store, "materials-aaaaaaaa.json"));
    } })));
    const report = readReport(h);
    expect(registeredAtHook).toBe(JSON.parse(h.manifestBytes.toString("utf8")).shards.length + report.plan.totalNewShards);
    expect(message).toMatch(/写后复核失败: 登记缺失 1; 清单其余逐条未变; chapterIndex未变; activeChapterId未变; version未变; 逐章读回 2\/2/);
    expect(report.writePhase).toBe("failed");
    expect(report.applied).toMatchObject({ verified: false, chaptersVerified: 2 });
    expect(report.applied?.rolledBack).toBeUndefined();
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("① 本次写的分镜片在换清单之后不在了:复核不过,各条件的结果都报出来", () => {
    const h = harness();
    const message = captureFailure(() => runRestore(deps(h, { afterManifestSwap: () => {
      fs.rmSync(path.join(h.store, newShard(h, "chapter-006", "storyboards")));
    } })));
    expect(message).toMatch(/写后复核失败: 登记缺失 1; 清单其余逐条未变; chapterIndex未变; activeChapterId未变; version未变; 逐章读回 1\/2/);
    expect(readReport(h).writePhase).toBe("failed");
  });

  const manifestTampers: Array<[string, (shards: string[]) => string[]]> = [
    ["原有条目少了一条", (shards) => shards.slice(1)],
    ["原有条目的顺序变了", (shards) => [...shards.slice(1), shards[0]!]],
    ["新增的片名被换成了别的", (shards) => [...shards.slice(0, -1), "chapters/chapter-006/storyboards-001-00000000.json"]],
  ];

  it.each(manifestTampers)("② 清单除新增外必须逐条相同:换清单之后、复核之前清单被动过(%s)→ 复核不过", (_label, tamper) => {
    const h = harness();
    const message = captureFailure(() => runRestore(deps(h, { afterManifestSwap: () => {
      fs.writeFileSync(h.manifestPath, JSON.stringify({ ...readManifest(h), shards: tamper(readManifest(h).shards) }, null, 2));
    } })));
    expect(message).toMatch(/写后复核失败: 登记缺失 \d+; 清单其余变了; chapterIndex未变; activeChapterId未变; version未变; 逐章读回 2\/2/);
    expect(readReport(h).writePhase).toBe("failed");
  });

  const keyTampers: Array<[string, Record<string, unknown>, RegExp]> = [
    ["chapterIndex 被改", { chapterIndex: [] }, /chapterIndex变了; activeChapterId未变; version未变/],
    ["activeChapterId 被改", { activeChapterId: "chapter-094" }, /chapterIndex未变; activeChapterId变了; version未变/],
    ["version 被改", { version: 12 }, /chapterIndex未变; activeChapterId未变; version变了/],
  ];

  it.each(keyTampers)("③ 清单的 %s → 复核不过(只增合并不许动这三个键;换上去之后被改了也一样报)", (_label, patch, pattern) => {
    const h = harness();
    const message = captureFailure(() => runRestore(deps(h, { afterManifestSwap: () => {
      fs.writeFileSync(h.manifestPath, JSON.stringify({ ...readManifest(h), ...patch }, null, 2));
    } })));
    expect(message).toMatch(pattern);
    expect(readReport(h).writePhase).toBe("failed");
  });

  it("④ 每章读回必须与喂进去的逐字相同:换清单之后分镜片少了一行 → 复核不过", () => {
    const h = harness();
    const message = captureFailure(() => runRestore(deps(h, { afterManifestSwap: () => {
      const shardPath = path.join(h.store, newShard(h, "chapter-094", "storyboards"));
      const shard = JSON.parse(fs.readFileSync(shardPath, "utf8")) as { state: { storyboards: unknown[] }; version: number };
      shard.state.storyboards.pop();
      fs.writeFileSync(shardPath, JSON.stringify(shard));
    } })));
    expect(message).toMatch(/登记缺失 0; 清单其余逐条未变; chapterIndex未变; activeChapterId未变; version未变; 逐章读回 1\/2/);
    expect(readReport(h).writePhase).toBe("failed");
  });

  it("复核失败之后存盘一个字节不动;报告与错误消息写清现场与回退办法(留底、回收目录、audit)", () => {
    const h = harness();
    let storeAtFailure = "";
    const message = captureFailure(() => runRestore(deps(h, {
      fullReadCheck: true,
      afterManifestSwap: () => { storeAtFailure = fingerprint(h.store).hash; },
      readWholeStore: () => ({ agentWorkData: [], storyboards: [] }),
    })));
    expect(message).toMatch(/整库读取不过/);
    expect(fingerprint(h.store).hash).toBe(storeAtFailure);
    const report = readReport(h);
    expect(report.writePhase).toBe("failed");
    const before = JSON.parse(h.manifestBytes.toString("utf8")) as Manifest;
    expect(report.recovery).toMatchObject({
      manifestShardsNow: before.shards.length + report.plan.totalNewShards,
      manifestShardsBefore: before.shards.length,
      written: report.plan.newShards,
      reused: [],
      targetDir: h.store,
      manifestBackupPath: report.manifestBackup?.path,
      manifestBackupSha256: sha(h.manifestBytes),
    });
    expect(fs.existsSync(report.recovery!.manifestBackupPath)).toBe(true);
    const steps = report.recovery!.steps.join("\n");
    expect(steps).toContain(report.recovery!.manifestBackupPath);
    expect(steps).toContain("shard-trash");
    expect(steps).toMatch(/store_snapshot_guard\.py audit/);
    expect(message).toContain("清单已换上");
    expect(message).toContain("回退");
    for (const name of report.plan.newShards) expect(fs.existsSync(path.join(h.store, name))).toBe(true);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });
});

// ---------- W8 只读对账 ----------

describe("W8 只读对账:只读盘,逐章比源件哈希、登记与内容", () => {
  /** 真跑一遍实写(六章 6/9 + 两章 94),拿到一份通过的实写报告与写好的存盘。 */
  function applied(): { h: Harness; report: RestoreReport } {
    const h = harness({ regenerate: [regenChapter(6, 3), regenChapter(9, 4)], gap: [gapChapter(94, 2)] });
    const report = runRestore(deps(h));
    expect(report.applied?.verified).toBe(true);
    return { h, report };
  }

  function reconcile(h: Harness, reportPath: string = h.reportPath): RestoreReconcileResult {
    return reconcileRestoreReports({
      reportPaths: [reportPath],
      deps: { targetDir: h.store, backupChaptersDir: h.backupChapters, parseStoryboardTable: appParse, toStoryboardItems: appToItems },
    });
  }

  function chapterOf(report: RestoreReport, id: string) {
    return report.chapters.find((item) => item.id === id)!;
  }

  /** 一片分片的宽松形状(这里只改其中几个字段)。 */
  type LooseShard = { state: Record<string, Array<Record<string, unknown>>> };

  /** 改一片分片(读出来、改、写回去)。 */
  function editShard(file: string, edit: (shard: LooseShard) => void): void {
    const shard = JSON.parse(fs.readFileSync(file, "utf8")) as LooseShard;
    edit(shard);
    fs.writeFileSync(file, JSON.stringify(shard));
  }

  it("实写之后对账:三章全部一致;对账前后项目目录与备份夹一个字节不动(连修改时间),不建锁", () => {
    const { h } = applied();
    const beforeProject = fingerprint(h.projectDir);
    const beforeBackup = fingerprint(h.backupChapters);
    const result = reconcile(h);
    expect(result.ok).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(result.chaptersChecked).toBe(3);
    expect(result.storeDir).toBe(h.store);
    expect(result.backupChaptersDir).toBe(h.backupChapters);
    expect(result.reports).toEqual([{ path: h.reportPath, mode: "apply", writePhase: "verified", verified: true, chapters: 3, chaptersWithoutSourceHash: 0 }]);
    expect(fingerprint(h.projectDir)).toEqual(beforeProject);
    expect(fingerprint(h.backupChapters)).toEqual(beforeBackup);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("六章的源件(在役分镜表所在的已登记分片)在入库之后被改了:报 source-hash;由改过的源件算出的行与此刻库里的不同,再报 store-content", () => {
    const { h, report } = applied();
    const source = Object.keys(chapterOf(report, "chapter-006").sourceSha256).find((label) => label.includes("/agent-work-data-"))!;
    const file = path.join(h.store, source);
    editShard(file, (shard) => {
      const table = shard.state.agentWorkData.find((item) => item.key === "storyboardTable")!;
      table.data = String(table.data).replace("铜屑落了满桌", "铜屑落了满桌(入库之后被人改了一笔)");
    });
    const result = reconcile(h);
    expect(result.ok).toBe(false);
    expect(result.mismatches.map((m) => [m.report, m.chapter, m.kind])).toEqual([["report.json", "chapter-006", "source-hash"], ["report.json", "chapter-006", "store-content"]]);
    expect(result.mismatches[0]?.detail).toMatch(new RegExp(`^${source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:入库时 [0-9a-f]{64},现在 [0-9a-f]{64}\\(入库之后源件被改过\\)`));
    expect(result.mismatches[1]?.detail).toMatch(/存盘里本章 3 行,源件现在算出 3 行,报告记 3 行/);
  });

  it("两章的源件(备份件)在入库之后被改了:报 source-hash;由改过的备份算出的条目与此刻库里的不同,再报 store-content", () => {
    const { h, report } = applied();
    const label = Object.keys(chapterOf(report, "chapter-094").sourceSha256).find((item) => item.includes("/agent-work-data-"))!;
    editShard(path.join(h.backupChapters, label), (shard) => {
      const draft = shard.state.agentWorkData.find((item) => item.key === "scriptDraft")!;
      draft.data = `${String(draft.data)}(入库之后被人改了一笔)\n`;
    });
    const result = reconcile(h);
    expect(result.ok).toBe(false);
    expect(result.mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-094", "source-hash"], ["chapter-094", "store-content"]]);
    expect(result.mismatches[1]?.detail).toMatch(/剧本条目与备份现在读出来的不一致.*存盘里本章 3 条,应为 3 条/);
  });

  it("库里的分镜行在入库之后被人动了一行的内容(行数没变、源件没变):报 store-content", () => {
    const { h, report } = applied();
    const name = chapterOf(report, "chapter-006").shards.find((item) => item.includes("/storyboards-"))!;
    editShard(path.join(h.store, name), (shard) => {
      shard.state.storyboards[1]!.touchedAfterIngest = true;
    });
    const result = reconcile(h);
    expect(result.mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-006", "store-content"]]);
    expect(result.mismatches[0]?.detail).toMatch(/存盘里本章 3 行,源件现在算出 3 行,报告记 3 行/);
  });

  it("报告点名的分片不在清单登记里(成了孤儿):报 shard-unregistered;按清单已读不到这一章的行,再报 store-content", () => {
    const { h, report } = applied();
    const name = chapterOf(report, "chapter-006").shards[0];
    const manifest = readManifest(h);
    fs.writeFileSync(h.manifestPath, JSON.stringify({ ...manifest, shards: manifest.shards.filter((item) => item !== name) }, null, 2));
    const result = reconcile(h);
    expect(result.ok).toBe(false);
    expect(result.mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-006", "shard-unregistered"], ["chapter-006", "store-content"]]);
    expect(result.mismatches[0]?.detail).toContain(`分片不在清单登记里(成了孤儿,应用下次存盘会清走):${name}`);
    expect(result.mismatches[1]?.detail).toMatch(/存盘里本章 0 行,源件现在算出 3 行,报告记 3 行/);
  });

  it("清单登记了但文件不在:报 shard-missing(同一片只报一次,不再叠一条读不出)", () => {
    const { h, report } = applied();
    const name = chapterOf(report, "chapter-009").shards[0];
    fs.rmSync(path.join(h.store, name));
    const result = reconcile(h);
    expect(result.mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-009", "shard-missing"]]);
  });

  it("分片成了半截 JSON:报 shard-unparseable(同一片只报一次)", () => {
    const { h, report } = applied();
    const name = chapterOf(report, "chapter-094").shards.find((item) => item.includes("/storyboards-"))!;
    fs.writeFileSync(path.join(h.store, name), '{"state":{"storyboards":[{"id":"sb-');
    const result = reconcile(h);
    expect(result.mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-094", "shard-unparseable"]]);
  });

  it("备份件不在了:逐个报 source-missing;算不出应有的行与条目,如实报 source-unparseable,不拿半份结论充数", () => {
    const { h, report } = applied();
    for (const label of Object.keys(chapterOf(report, "chapter-094").sourceSha256)) fs.rmSync(path.join(h.backupChapters, label));
    const result = reconcile(h);
    expect(result.ok).toBe(false);
    const kinds = result.mismatches.filter((m) => m.chapter === "chapter-094").map((m) => m.kind).sort();
    expect(kinds).toEqual(["source-missing", "source-missing", "source-unparseable"]);
    expect(result.mismatches.find((m) => m.kind === "source-unparseable")?.detail).toMatch(/备份夹 .*chapter-094.* 里没有 agent-work-data-\*\.json/);
    // 别的章不受牵连
    expect(result.mismatches.filter((m) => m.chapter !== "chapter-094")).toEqual([]);
  });

  it("不是一份通过的实写报告(计划报告):记一句注,照核存盘与源件——还没写进去的分片如实报不在登记里", () => {
    const h = harness();
    const planReport = runRestore(deps(h, { apply: false }));
    expect(planReport.mode).toBe("plan");
    const result = reconcile(h);
    expect(result.ok).toBe(false);
    expect(result.notes).toEqual(["report.json:不是一份通过的实写报告(mode=plan,verified=undefined),只核存盘与源件现在是否一致"]);
    expect(result.reports[0]).toMatchObject({ mode: "plan", writePhase: null, verified: null, chapters: 2, chaptersWithoutSourceHash: 0 });
    expect([...new Set(result.mismatches.map((m) => m.chapter))]).toEqual(["chapter-006", "chapter-094"]);
    expect(result.mismatches.every((m) => m.kind === "shard-unregistered" || m.kind === "store-content")).toBe(true);
    for (const chapter of planReport.chapters) {
      for (const name of chapter.shards) {
        expect(result.mismatches.some((m) => m.chapter === chapter.id && m.kind === "shard-unregistered" && m.detail.endsWith(name))).toBe(true);
      }
    }
  });

  it("章记录读不出(没有分片、章号与章 id 对不上):报 report-invalid,这一章不再往下比,也不算进「报告未记源哈希」", () => {
    const { h } = applied();
    const report = JSON.parse(fs.readFileSync(h.reportPath, "utf8")) as RestoreReport;
    report.chapters[0] = { ...report.chapters[0]!, shards: [] };
    report.chapters[1] = { ...report.chapters[1]!, n: 11 };
    const broken = path.join(h.root, "reports", "broken.json");
    fs.writeFileSync(inScratch(broken), JSON.stringify(report));
    const result = reconcile(h, broken);
    expect(result.ok).toBe(false);
    expect(result.mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-006", "report-invalid"], ["chapter-009", "report-invalid"]]);
    expect(result.reports[0]).toMatchObject({ chapters: 3, chaptersWithoutSourceHash: 0 });
  });

  it("报告记的章目录名与清单里现在的对不上(或清单里已没有这一章的分片):报 report-invalid", () => {
    const { h } = applied();
    const report = JSON.parse(fs.readFileSync(h.reportPath, "utf8")) as RestoreReport;
    report.chapters[0] = { ...report.chapters[0]!, id: "chapter-0006" };
    const other = path.join(h.root, "reports", "other.json");
    fs.writeFileSync(inScratch(other), JSON.stringify(report));
    const result = reconcile(h, other);
    expect(result.mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-0006", "report-invalid"]]);
    expect(result.mismatches[0]?.detail).toBe("清单里第 6 章现在的目录名是 chapter-006,报告记的是 chapter-0006");
  });

  it("报告没记源哈希(旧报告):照核存盘与源件,如实计数「报告未记源哈希」的章,不算不一致", () => {
    const { h } = applied();
    const report = JSON.parse(fs.readFileSync(h.reportPath, "utf8")) as RestoreReport;
    for (const chapter of report.chapters) delete chapter.sourceSha256;
    const legacy = path.join(h.root, "reports", "legacy.json");
    fs.writeFileSync(inScratch(legacy), JSON.stringify(report));
    const result = reconcile(h, legacy);
    expect(result.ok).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(result.reports[0]).toMatchObject({ chapters: 3, chaptersWithoutSourceHash: 3 });
  });

  it("报告或清单读不了:直接抛错,不产出半份结论", () => {
    const { h } = applied();
    expect(() => reconcile(h, path.join(h.root, "reports", "nope.json"))).toThrow(/恢复报告读不了/);
    fs.writeFileSync(h.reportPath, '{"chapters":"不是数组"}');
    expect(() => reconcile(h)).toThrow(/恢复报告没有 chapters 数组/);
    const h2 = harness();
    fs.writeFileSync(h2.manifestPath, "not json");
    expect(() => reconcile(h2)).toThrow(/存盘清单读不了/);
  });

  it("多份报告一起核:哪份报告、哪一章、哪一种不一致点得清;章数按份累计", () => {
    const { h, report } = applied();
    const copy = path.join(h.root, "reports", "copy.json");
    fs.writeFileSync(inScratch(copy), JSON.stringify(report));
    const name = chapterOf(report, "chapter-009").shards.find((item) => item.includes("/storyboards-"))!;
    editShard(path.join(h.store, name), (shard) => {
      shard.state.storyboards.pop();
    });
    const result = reconcileRestoreReports({
      reportPaths: [h.reportPath, copy],
      deps: { targetDir: h.store, backupChaptersDir: h.backupChapters, parseStoryboardTable: appParse, toStoryboardItems: appToItems },
    });
    expect(result.reports.map((item) => path.basename(item.path))).toEqual(["report.json", "copy.json"]);
    expect(result.chaptersChecked).toBe(6);
    expect(result.mismatches.map((m) => `${m.report}:${m.chapter}:${m.kind}`)).toEqual([
      "report.json:chapter-009:store-content",
      "copy.json:chapter-009:store-content",
    ]);
    expect(result.mismatches[0]?.detail).toMatch(/存盘里本章 3 行,源件现在算出 4 行,报告记 4 行/);
  });

  it("应用存盘给分片换了名之后:报告点名的旧片名如实报不在登记里;内容按清单现在登记的分片读,照样对得上(不误报内容不一致)", () => {
    const { h, report } = applied();
    const oldName = chapterOf(report, "chapter-006").shards[0];
    const newName = oldName.replace(/storyboards-001-[0-9a-f]+\.json$/, "storyboards-001-0badf00d.json");
    fs.renameSync(path.join(h.store, oldName), path.join(h.store, newName));
    const manifest = readManifest(h);
    fs.writeFileSync(h.manifestPath, JSON.stringify({ ...manifest, shards: manifest.shards.map((item) => (item === oldName ? newName : item)) }, null, 2));
    const result = reconcile(h);
    expect(result.ok).toBe(false);
    expect(result.mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-006", "shard-unregistered"]]);
  });

  it("六章读过的源件分片不再在清单登记里(应用存盘换名之后):按名字如实报 source-missing;内容按清单现在登记的分片重算、照比,不误报", () => {
    const { h, report } = applied();
    const oldName = Object.keys(chapterOf(report, "chapter-006").sourceSha256).find((label) => label.includes("/agent-work-data-"))!;
    const newName = oldName.replace(/agent-work-data-001-[0-9a-f]+\.json$/, "agent-work-data-001-0badf00d.json");
    fs.renameSync(path.join(h.store, oldName), path.join(h.store, newName));
    const manifest = readManifest(h);
    fs.writeFileSync(h.manifestPath, JSON.stringify({ ...manifest, shards: manifest.shards.map((item) => (item === oldName ? newName : item)) }, null, 2));
    const result = reconcile(h);
    expect(result.ok).toBe(false);
    expect(result.mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-006", "source-missing"]]);
    expect(result.mismatches[0]?.detail).toBe(`源件分片已不在清单登记里:${oldName}`);
  });

  it.each([
    ["新名字的分片读不出来", "shard-unparseable", "not json"],
    ["新名字的分片不在盘上", "shard-missing", null],
  ] as const)("应用存盘换名之后,%s:报 %s——不因为旧片名已报过就静默跳过内容比对", (_case, kind, content) => {
    const { h, report } = applied();
    const oldName = chapterOf(report, "chapter-006").shards[0];
    const newName = oldName.replace(/storyboards-001-[0-9a-f]+\.json$/, "storyboards-001-0badf00d.json");
    if (content !== null) fs.writeFileSync(path.join(h.store, newName), content);
    const manifest = readManifest(h);
    fs.writeFileSync(h.manifestPath, JSON.stringify({ ...manifest, shards: manifest.shards.map((item) => (item === oldName ? newName : item)) }, null, 2));
    const result = reconcile(h);
    expect(result.ok).toBe(false);
    expect(result.mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-006", "shard-unregistered"], ["chapter-006", kind]]);
    expect(result.mismatches[1]?.detail).toContain(newName);
  });

  it("报告记录的存盘目录与这次核对的不同:记一句注(防拿错项目的报告来对)", () => {
    const { h } = applied();
    const result = reconcileRestoreReports({
      reportPaths: [h.reportPath],
      deps: { targetDir: h.store, backupChaptersDir: h.backupChapters, parseStoryboardTable: appParse, toStoryboardItems: appToItems },
    });
    expect(result.notes).toEqual([]);
    const report = JSON.parse(fs.readFileSync(h.reportPath, "utf8")) as RestoreReport;
    const elsewhere = path.join(h.root, "reports", "elsewhere.json");
    fs.writeFileSync(inScratch(elsewhere), JSON.stringify({ ...report, targetDir: path.join(h.root, "elsewhere", "store") }));
    const notes = reconcile(h, elsewhere).notes;
    expect(notes).toEqual([`elsewhere.json:报告记录的存盘目录是 ${path.join(h.root, "elsewhere", "store")},本次核对的是 ${h.store}`]);
  });
});
