/**
 * 说话人修复器(1220)的测试——只测库 three_artifacts_speaker_fix_1220.lib.ts。
 *
 * 纪律:
 *   - 不读、不写真存盘(/Users/zhengbingjin/Project/IP/MA/store/studio-workflow):所有夹具建在系统临时目录,
 *     每个写入口都过 inScratch() 一道,用完自清。
 *   - 不导入命令行入口 three_artifacts_speaker_fix_1220.ts(它一加载就跑 main)。入口在克隆存盘上的演练里实跑验证。
 *   - 应用侧能力用真函数:分镜表解析与行生成(frontend/lib/studio/storyboard-table)、口播校验与旁白声线判定
 *     (frontend/lib/studio/chapter-voiceover)、规划器(frontend/lib/storage/studio-workflow-shards)。
 *     「应该写成什么」由测试自己拿同一对应用函数直算,不借库的产出。
 *   - 在驾、写盘故障都用注入的假函数与钩子制造。
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isSafeShardFileName, planStudioWorkflowShards } from "@/lib/storage/studio-workflow-shards";
import { parseStoryboardTable, toStoryboardItems, type StoryboardTableRow } from "@/lib/studio/storyboard-table";
import type { VoiceoverCharacterIdentity } from "@/lib/studio/chapter-voiceover";

import { buildChapterWorkItems, ingestLockDir, type Manifest, type PlannedFile, type Row, type WorkItem } from "./three_artifacts_ingest_1129.lib";
import type { AppParseStoryboardTable, AppToStoryboardItems } from "./three_artifacts_vol1_restore_1220.lib";
import {
  countStoreJsonFiles,
  mergeManifestReplace,
  moveRetiredShards,
  auditRows,
  buildRowsFromTable,
  charactersOf,
  checkPlannedReplace,
  danglingEntityIds,
  fallbackReport,
  outputRows,
  parseFixSpec,
  recomputeSpeech,
  restyleStyleLead,
  rowDiffKeys,
  styleLeadTarget,
  applyTableFixes,
  runSpeakerFix,
  type ChapterSpec,
  type EntityTable,
  type FixReport,
  type ReplacePair,
  type SpeakerFixDeps,
  type TableFix,
} from "./three_artifacts_speaker_fix_1220.lib";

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `speaker-fix-test-${prefix}-`));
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

/** 目录树的内容指纹(只算路径与内容,不算 mtime):「存盘一个字节没动」用它证。 */
function contentFingerprint(root: string): string {
  const lines: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        lines.push(`d ${path.relative(root, full)}`);
        walk(full);
      } else {
        lines.push(`f ${path.relative(root, full)} ${sha(fs.readFileSync(full))}`);
      }
    }
  };
  walk(root);
  return sha(lines.join("\n"));
}

// ---------- 夹具数据 ----------

interface Character { characterId: string; name: string; aliases: string[]; note?: string }

const pad3 = (n: number): string => String(n).padStart(3, "0");
const chapterId = (n: number): string => `chapter-${String(n).padStart(4, "0")}`;

function semanticsCell(person: boolean): string {
  return person
    ? JSON.stringify({ sceneViewpointId: "sv-workshop-day-v1", personFree: false, visibleCharacters: [{ name: "鲁械", position: "铁桌前", orientation: "正面", actionIn: "俯身锉铜", actionOut: "抬头" }], visibleProps: [], actionIn: "俯身锉铜", actionOut: "抬头" })
    : JSON.stringify({ sceneViewpointId: "sv-workshop-day-v1", personFree: true, visibleCharacters: [], visibleProps: [], actionIn: "门开", actionOut: "门合" });
}

/** 一份能过应用解析门的分镜表文本(15 列 + 场头);台词格逐行给。 */
function storyboardTableText(n: number, lines: string[]): string {
  const header = "| 序号 | 画面描述 | 场景 | 关联资产名称 | 时长 | 景别 | 运镜 | 角色动作 | 朝向 | 空间关系 | 情绪 | 台词 | 音效 | 关联资产ID | 出镜语义JSON |";
  const separator = `| ${Array.from({ length: 16 }, () => "---").join(" | ")} |`;
  const row = (i: number): string =>
    `| ${i} | 鲁械在货仓地下工坊俯身锉铜(第${n}章第${i}镜) | 货仓地下工坊 | [鲁械] | 8.4 | 中景 | 固定 | 鲁械俯身锉铜 | 正面 | 中景人形 | 沉潜 | ${lines[i - 1]} | 音效：钢锉刮铜 | [char_luxie] | ${semanticsCell(true)} |`;
  return [
    "## 第 3 步 · 结构化草案",
    "",
    "<storyboardTable>",
    "## 场1：货仓地下工坊 ｜ 时辰:日·内 ｜ 参演角色：鲁械",
    header,
    separator,
    ...Array.from({ length: lines.length }, (_, i) => row(i + 1)),
    "</storyboardTable>",
    "",
  ].join("\n");
}

function extraction(id: string, characters: Character[], extra: Record<string, unknown> = {}): EntityTable {
  return { id: `ext-${id}`, episodeId: id, characters, scenes: [{ sceneId: `scene-${id}-1`, name: "货仓地下工坊", note: "", aliases: [] }], props: [{ assetId: "prop_knife", name: "短刀", note: "", aliases: [] }], sourceId: id, revision: 1, ...extra };
}

const appParse: AppParseStoryboardTable = (output, episodeId, options) => parseStoryboardTable(output, episodeId, options);
const appToItems: AppToStoryboardItems = (rows, episodeId, characters, identity, options) =>
  toStoryboardItems(rows as StoryboardTableRow[], episodeId, characters as VoiceoverCharacterIdentity[], identity, options) as unknown as Row[];

/** 测试自己拿应用函数直算的行,再把 voiceStyle 换成「量产精修」的样子(真库里量产行的 voiceStyle 与应用通式不同)。 */
function productionRows(n: number, lines: string[], characters: Character[], id: string = chapterId(n)): Row[] {
  const draft = buildChapterWorkItems(n, { drama: "# 剧本", directorPlan: "# 规划", sbt: "表" })[0]!;
  const parsed = parseStoryboardTable(storyboardTableText(n, lines), id, { requireShotSemantics: true });
  const rows = toStoryboardItems(parsed.rows, id, characters, { sourceId: id, revision: 1 }, { unknownSpeaker: "narrator", sourceScript: { entryId: draft.id, updatedAt: draft.updatedAt } }) as unknown as Row[];
  return rows.map((row) => ({ ...row, voiceStyle: `精修演绎说明-${row.index}` }));
}

interface ChapterFixture {
  n: number;
  id: string;
  lines: string[];
  /** 库内角色表 */
  storeCharacters: Character[];
  /** 生成库内行时用的角色表(缺省同库内) */
  rowsCharacters?: Character[];
  /** 待导入区角色表(缺省同库内) */
  stagingCharacters?: Character[];
  /** 是否已入库(有剧本条目与分镜片) */
  inStore: boolean;
}

/** 四个章:6=补待导入区多出来的说话人;7=登记名是变体、加别名;9=还没入库(覆盖件);12=只修角色表行不动。 */
function chapterFixture(n: number, options: Partial<ChapterFixture> = {}): ChapterFixture {
  const ghost: Character = { characterId: `char-${chapterId(n)}-9`, name: "鬼修", aliases: [] };
  const luxie: Character = { characterId: "char_luxie", name: "鲁械", aliases: [] };
  const young: Character = { characterId: "char_luxie", name: "少年鲁械", aliases: [] };
  const presets: Record<number, Pick<ChapterFixture, "lines" | "storeCharacters" | "rowsCharacters" | "stagingCharacters" | "inStore">> = {
    6: { lines: ["鬼修（怯）：若天庭不许呢？", "鲁械（低声）：传令。", "旁白：夜色压下来。"], storeCharacters: [luxie], rowsCharacters: [luxie, ghost], stagingCharacters: [luxie, ghost], inStore: true },
    7: { lines: ["鲁械（咬牙）：破铜烂铁。", "晏燎（OS、沉）：归宗海归来。", "路人甲（喊）：让让。"], storeCharacters: [young], stagingCharacters: [young], inStore: true },
    9: { lines: ["鲁械（咬牙）：破铜烂铁。", "旁白：夜色压下来。"], storeCharacters: [young], stagingCharacters: [young], inStore: false },
    12: { lines: ["鬼修（怯）：若天庭不许呢？", "鲁械（低声）：传令。"], storeCharacters: [luxie], rowsCharacters: [luxie, ghost], stagingCharacters: [luxie, ghost], inStore: true },
  };
  return { n, id: chapterId(n), ...presets[n]!, ...options };
}

interface Harness {
  root: string;
  projectDir: string;
  store: string;
  stagingRoot: string;
  overlayRoot: string;
  manifestPath: string;
  reportPath: string;
  chapters: ChapterFixture[];
}

/** 一个克隆形状的项目目录(<夹>/projects/_p/speaker-fix/store/studio-workflow)+ 待导入区根,分片用应用规划器切出规范名。 */
function harness(chapters: ChapterFixture[]): Harness {
  const root = scratch("case");
  const projectDir = path.join(root, "projects", "_p", "speaker-fix");
  const store = path.join(projectDir, "store", "studio-workflow");
  const stagingRoot = path.join(root, "staging");
  const overlayRoot = path.join(root, "overlay");
  const novelChapters = chapters.map((chapter) => ({ id: chapter.id, index: chapter.n, sourceId: chapter.id, revision: 1, sourceText: `第${chapter.n}章正文`, title: `第${chapter.n}章：测试` }));
  const agentWorkData: WorkItem[] = [];
  const storyboards: Row[] = [];
  for (const chapter of chapters) {
    if (!chapter.inStore) continue;
    // 章在存盘里的编号以夹具给的为准(真库里 1000 以前是三位:chapter-068),三个域与分镜行都用它。
    const items = buildChapterWorkItems(chapter.n, { drama: `# 第${chapter.n}章 剧本\n`, directorPlan: `# 第${chapter.n}章 规划\n`, sbt: storyboardTableText(chapter.n, chapter.lines) })
      .map((item) => ({ ...item, episodeId: chapter.id, sourceId: chapter.id }));
    agentWorkData.push(...items);
    storyboards.push(...productionRows(chapter.n, chapter.lines, chapter.rowsCharacters ?? chapter.storeCharacters, chapter.id));
  }
  const state: Record<string, unknown> = {
    novelChapters,
    agentWorkData,
    storyboards,
    entityExtractions: chapters.map((chapter) => extraction(chapter.id, chapter.storeCharacters)),
  };
  const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 11 }), { emitChapterIndex: true });
  for (const file of plan.files) writeFileRecursive(path.join(store, file.name), file.content);
  const manifest: Record<string, unknown> = {
    layout: "studio-workflow-shards-v1",
    version: 11,
    shards: ["core-aaaaaaaa.json", ...plan.files.map((file) => file.name)],
    chapterIndex: novelChapters.map(({ sourceText: _dropped, ...rest }) => rest),
    activeChapterId: chapters[0]!.id,
  };
  writeFileRecursive(path.join(store, "manifest.json"), Buffer.from(JSON.stringify(manifest, null, 2), "utf8"));
  writeFileRecursive(path.join(store, "core-aaaaaaaa.json"), JSON.stringify({ state: { materials: [] }, version: 11 }));
  // 待导入区:每章一个目录,放实体表;已入库的章没有四个源件也不影响(它们不走覆盖件)。
  for (const chapter of chapters) {
    const dir = path.join(stagingRoot, `vol4_batch`, "ch", chapter.id);
    const table = extraction(chapter.id, chapter.stagingCharacters ?? chapter.storeCharacters);
    writeFileRecursive(path.join(dir, "entities.json"), JSON.stringify({ state: { entityExtractions: [table] }, version: 11 }, null, 1));
    if (!chapter.inStore) {
      writeFileRecursive(path.join(dir, "drama.md"), `# 第${chapter.n}章 剧本\n`);
      writeFileRecursive(path.join(dir, "directorPlan.md"), `# 第${chapter.n}章 规划\n`);
      writeFileRecursive(path.join(dir, "sbt.md"), storyboardTableText(chapter.n, chapter.lines));
      // 量产件的行:按库内(没修的)角色表算,所以「鲁械」解析不到、归旁白。
      writeFileRecursive(path.join(dir, "rows.json"), JSON.stringify(productionRows(chapter.n, chapter.lines, chapter.storeCharacters), null, 1));
    }
  }
  return { root, projectDir, store, stagingRoot, overlayRoot, manifestPath: path.join(store, "manifest.json"), reportPath: path.join(root, "reports", "report.json"), chapters };
}

const fullSpec = (chapters: ChapterFixture[]): ChapterSpec[] => {
  const byNumber = new Map(chapters.map((chapter) => [chapter.n, chapter]));
  const spec: ChapterSpec[] = [];
  if (byNumber.has(6)) spec.push({ n: 6, tableFixes: [{ kind: "appendStaging" }], rows: "recomputeStore" });
  if (byNumber.has(7)) spec.push({ n: 7, tableFixes: [{ kind: "alias", characterId: "char_luxie", add: ["鲁械"] }], rows: "recomputeStore" });
  if (byNumber.has(9)) spec.push({ n: 9, tableFixes: [{ kind: "alias", characterId: "char_luxie", add: ["鲁械"] }], rows: "importOverlay" });
  if (byNumber.has(12)) spec.push({ n: 12, tableFixes: [{ kind: "appendStaging" }], rows: "keep" });
  return spec;
};

function planWithAppPlanner(state: Record<string, unknown[]>): PlannedFile[] {
  return planStudioWorkflowShards(JSON.stringify({ state, version: 11 }), { emitChapterIndex: true }).files.map((file) => ({ name: file.name, content: file.content }));
}

function deps(h: Harness, spec: ChapterSpec[], overrides: Partial<SpeakerFixDeps> = {}): SpeakerFixDeps {
  return {
    projectDir: h.projectDir,
    projectId: "speaker-fix-test",
    targetDir: h.store,
    isRealProject: false,
    stagingRoot: h.stagingRoot,
    overlayRoot: h.overlayRoot,
    writeOverlay: false,
    spec: { chapters: spec },
    batchLabel: "测试批",
    apply: true,
    reportPath: h.reportPath,
    snapshotRoot: path.join(h.root, "snapshot-root"),
    checkAppRunning: () => [],
    parseStoryboardTable: appParse,
    toStoryboardItems: appToItems,
    planShards: planWithAppPlanner,
    isSafeShardName: isSafeShardFileName,
    log: () => {},
    now: () => new Date("2026-12-20T01:02:03Z"),
    ...overrides,
  };
}

/** 一份合格的写前快照:verified=true,清单哈希与给定清单相同,快照里确有那份清单。 */
function makeSnapshotRoot(h: Harness, meta: Record<string, unknown> = {}): string {
  const snapshotRoot = path.join(inScratch(h.root), "snapshot-root");
  const dir = path.join(snapshotRoot, "20261220-010203-test-label");
  const manifestBytes = fs.readFileSync(h.manifestPath);
  writeFileRecursive(path.join(dir, "studio-workflow", "manifest.json"), manifestBytes);
  writeFileRecursive(path.join(dir, "_meta.json"), JSON.stringify({ createdAt: "2026-12-20T01:02:03", label: "test-label", verified: true, files: 3, manifestSha256: sha(manifestBytes), ...meta }, null, 1));
  return snapshotRoot;
}

/** 假的在驾探针:第 N 次调用返回什么由脚本给。 */
function fakeChecker(script: (call: number) => string[]): { check: () => string[]; calls: () => number } {
  let count = 0;
  return {
    check: () => {
      count += 1;
      return script(count);
    },
    calls: () => count,
  };
}

function captureFailure(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }
  return "";
}

/**
 * 照着失败报告的回退步骤做一遍:每一步按它点名的动作执行(名单与路径都取自报告;步骤写了「临时名」才按临时名 + 改名换清单,
 * 没写就照字面直接拷),做完一步核一次「清单登记的分片是不是都在盘上」。返回每一步之后的缺口数。
 */
function followRecoverySteps(h: Harness, report: FixReport): number[] {
  const manualTrash = path.join(h.projectDir, "backups", "store", "shard-trash", "manual-rollback");
  const move = (from: string, to: string): void => {
    if (!fs.existsSync(from)) return;
    fs.mkdirSync(inScratch(path.dirname(to)), { recursive: true });
    fs.renameSync(inScratch(from), inScratch(to));
  };
  const gaps: number[] = [];
  for (const step of report.recovery!.steps) {
    if (step.includes(report.plan.trashDir)) {
      for (const pair of report.plan.pairs) move(path.join(report.plan.trashDir, pair.retire), path.join(h.store, pair.retire));
    } else if (step.includes(report.manifestBackup!.path)) {
      const temp = path.join(h.store, "manifest.json.tmp-rollback");
      const atomic = step.includes("临时名");
      fs.copyFileSync(inScratch(report.manifestBackup!.path), inScratch(atomic ? temp : h.manifestPath));
      if (atomic) fs.renameSync(inScratch(temp), inScratch(h.manifestPath));
    } else if (step.includes("plan.newShards")) {
      for (const name of report.plan.newShards) move(path.join(h.store, name), path.join(manualTrash, name));
    }
    gaps.push(readManifest(h).shards.filter((name) => !fs.existsSync(path.join(h.store, name))).length);
  }
  return gaps;
}

const readManifest = (h: Harness): Manifest => JSON.parse(fs.readFileSync(h.manifestPath, "utf8")) as Manifest;
const shardItems = (h: Harness, name: string, domain: string): unknown[] => (JSON.parse(fs.readFileSync(path.join(h.store, name), "utf8")) as { state: Record<string, unknown> }).state[domain] as unknown[];
const registeredOf = (manifest: Manifest, chapter: string, slug: string): string[] => manifest.shards.filter((name) => name.startsWith(`chapters/${chapter}/${slug}-`));
const reportOf = (h: Harness): FixReport => JSON.parse(fs.readFileSync(h.reportPath, "utf8")) as FixReport;
const APP_HIT = ["  501 /Applications/漫影工作室.app/Contents/MacOS/漫影工作室"];

// ---------- 规格 ----------

describe("parseFixSpec", () => {
  it("合法规格按章号升序返回,五种改动与四种行处理都认", () => {
    const spec = parseFixSpec({ chapters: [
      { n: 12, tableFixes: [{ kind: "rename", characterId: "c", from: "a", to: "b" }, { kind: "note", characterId: "c", from: "旧备注", to: "新备注" }], rows: "keep" },
      { n: 3, tableFixes: [{ kind: "appendStaging" }], rows: "importOverlay" },
      { n: 7, tableFixes: [{ kind: "alias", characterId: "c", add: ["x"] }, { kind: "append", characterId: "d", name: "n", aliases: ["a"], note: "注" }], rows: "recomputeStore" },
      { n: 5, tableFixes: [], rows: "styleLead", styleRows: [{ index: 2, from: "中文画外配音" }] },
    ] });
    expect(spec.chapters.map((chapter) => chapter.n)).toEqual([3, 5, 7, 12]);
    expect(spec.chapters[3]!.tableFixes[0]).toEqual({ kind: "rename", characterId: "c", from: "a", to: "b" });
    expect(spec.chapters[3]!.tableFixes[1]).toEqual({ kind: "note", characterId: "c", from: "旧备注", to: "新备注" });
    expect(spec.chapters[2]!.tableFixes[1]).toEqual({ kind: "append", characterId: "d", name: "n", aliases: ["a"], note: "注" });
  });

  it("没有角色表改动也允许重算行;既没改动又不动行的章拒收", () => {
    expect(() => parseFixSpec({ chapters: [{ n: 1, tableFixes: [], rows: "recomputeStore" }] })).not.toThrow();
    expect(() => parseFixSpec({ chapters: [{ n: 1, tableFixes: [], rows: "keep" }] })).toThrow("无事可做");
  });

  it("rows=styleLead:必须给出非空的 styleRows(行号是正整数且不重复,from 只认「中文画外配音/中文角色对白」);别的行处理不许带 styleRows", () => {
    const parsed = parseFixSpec({ chapters: [{ n: 7, tableFixes: [], rows: "styleLead", styleRows: [{ index: 2, from: "中文画外配音" }] }] });
    expect(parsed.chapters[0]!.rows).toBe("styleLead");
    expect(parsed.chapters[0]!.styleRows).toEqual([{ index: 2, from: "中文画外配音" }]);
    expect(() => parseFixSpec({ chapters: [{ n: 7, tableFixes: [], rows: "styleLead" }] })).toThrow("styleRows");
    expect(() => parseFixSpec({ chapters: [{ n: 7, tableFixes: [], rows: "styleLead", styleRows: [] }] })).toThrow("styleRows");
    expect(() => parseFixSpec({ chapters: [{ n: 7, tableFixes: [], rows: "styleLead", styleRows: [{ index: 2, from: "中文画外配音" }, { index: 2, from: "中文角色对白" }] }] })).toThrow("点了两遍");
    expect(() => parseFixSpec({ chapters: [{ n: 7, tableFixes: [], rows: "styleLead", styleRows: [{ index: 0, from: "中文画外配音" }] }] })).toThrow("index");
    expect(() => parseFixSpec({ chapters: [{ n: 7, tableFixes: [], rows: "styleLead", styleRows: [{ index: 2, from: "中文旁白配音" }] }] })).toThrow("from");
    expect(() => parseFixSpec({ chapters: [{ n: 7, tableFixes: [{ kind: "appendStaging" }], rows: "keep", styleRows: [{ index: 2, from: "中文画外配音" }] }] })).toThrow("styleRows 只跟 rows=styleLead");
  });

  it("顶层 manifestSha256(可选):写了必须是 64 位小写 sha256、原样保留;不写就没有这个键", () => {
    const sha = "a".repeat(64);
    const parsed = parseFixSpec({ manifestSha256: sha, chapters: [{ n: 7, tableFixes: [], rows: "styleLead", styleRows: [{ index: 2, from: "中文画外配音" }] }] });
    expect(parsed.manifestSha256).toBe(sha);
    expect("manifestSha256" in parseFixSpec({ chapters: [{ n: 1, tableFixes: [], rows: "recomputeStore" }] })).toBe(false);
    expect(() => parseFixSpec({ manifestSha256: "abc", chapters: [{ n: 1, tableFixes: [], rows: "recomputeStore" }] })).toThrow("manifestSha256");
    expect(() => parseFixSpec({ manifestSha256: "A".repeat(64), chapters: [{ n: 1, tableFixes: [], rows: "recomputeStore" }] })).toThrow("manifestSha256");
  });

  it.each([
    ["不是对象", "x", "修复规格必须是 JSON 对象"],
    ["chapters 为空", { chapters: [] }, "非空数组"],
    ["章号不合法", { chapters: [{ n: 0, tableFixes: [], rows: "keep" }] }, "章号不合法"],
    ["章号重复", { chapters: [{ n: 1, tableFixes: [{ kind: "appendStaging" }], rows: "keep" }, { n: 1, tableFixes: [{ kind: "appendStaging" }], rows: "keep" }] }, "出现了两次"],
    ["rows 不认识", { chapters: [{ n: 1, tableFixes: [{ kind: "appendStaging" }], rows: "replace" }] }, "rows 必须是"],
    ["改动类型不认识", { chapters: [{ n: 1, tableFixes: [{ kind: "delete" }], rows: "keep" }] }, "kind 不认识"],
    ["别名改动没给别名", { chapters: [{ n: 1, tableFixes: [{ kind: "alias", characterId: "c", add: [] }], rows: "keep" }] }, "add 必须是非空数组"],
    ["改名缺字段", { chapters: [{ n: 1, tableFixes: [{ kind: "rename", characterId: "c", from: "a" }], rows: "keep" }] }, "to 必须是非空字符串"],
    ["改备注缺字段", { chapters: [{ n: 1, tableFixes: [{ kind: "note", characterId: "c", to: "新" }], rows: "keep" }] }, "from 必须是非空字符串"],
    ["改备注新旧都缺(先报缺字段,不报相同)", { chapters: [{ n: 1, tableFixes: [{ kind: "note", characterId: "c" }], rows: "keep" }] }, "from 必须是非空字符串"],
    ["改备注的新旧相同", { chapters: [{ n: 1, tableFixes: [{ kind: "note", characterId: "c", from: "同", to: "同" }], rows: "keep" }] }, "无事可做"],
    ["改备注的新备注不是字符串", { chapters: [{ n: 1, tableFixes: [{ kind: "note", characterId: "c", from: "旧", to: 3 }], rows: "keep" }] }, "to 必须是非空字符串"],
    ["删条目的改动缺 from", { chapters: [{ n: 1, tableFixes: [{ kind: "drop", characterId: "c" }], rows: "keep" }] }, "from 必须是非空字符串"],
    ["删条目的改动缺 characterId", { chapters: [{ n: 1, tableFixes: [{ kind: "drop", from: "残片）" }], rows: "keep" }] }, "characterId 必须是非空字符串"],
    ["别名整修的 list 不是场景或道具", { chapters: [{ n: 1, tableFixes: [{ kind: "aliasEdit", list: "characters", entityId: "s", remove: ["a"], add: ["b"] }], rows: "keep" }] }, "list 只能是 scenes 或 props"],
    ["别名整修的要删要加不是数组", { chapters: [{ n: 1, tableFixes: [{ kind: "aliasEdit", list: "scenes", entityId: "s", remove: "a", add: ["b"] }], rows: "keep" }] }, "remove 与 add 必须是数组"],
    ["别名整修缺编号", { chapters: [{ n: 1, tableFixes: [{ kind: "aliasEdit", list: "props", remove: ["a"], add: [] }], rows: "keep" }] }, "entityId 必须是非空字符串"],
    ["清空备注缺 from", { chapters: [{ n: 1, tableFixes: [{ kind: "clearNote", characterId: "c" }], rows: "keep" }] }, "from 必须是非空字符串"],
    ["清空备注缺 characterId", { chapters: [{ n: 1, tableFixes: [{ kind: "clearNote", from: "旧" }], rows: "keep" }] }, "characterId 必须是非空字符串"],
    ["场景道具改备注的 list 不是场景或道具", { chapters: [{ n: 1, tableFixes: [{ kind: "listNote", list: "characters", entityId: "s", from: "旧", to: "新" }], rows: "keep" }] }, "list 只能是 scenes 或 props"],
    ["场景道具改备注缺编号", { chapters: [{ n: 1, tableFixes: [{ kind: "listNote", list: "scenes", from: "旧", to: "新" }], rows: "keep" }] }, "entityId 必须是非空字符串"],
    ["场景道具改备注缺 from", { chapters: [{ n: 1, tableFixes: [{ kind: "listNote", list: "props", entityId: "p", to: "新" }], rows: "keep" }] }, "from 必须是非空字符串"],
    ["场景道具改备注的新旧都是空串", { chapters: [{ n: 1, tableFixes: [{ kind: "listNote", list: "props", entityId: "p", from: "", to: "" }], rows: "keep" }] }, "无事可做"],
    ["noteOnly 的章没有改动", { chapters: [{ n: 1, tableFixes: [], rows: "noteOnly" }] }, "rows=noteOnly 只许做 note/clearNote"],
    ["noteOnly 的章带删条目", { chapters: [{ n: 1, tableFixes: [{ kind: "note", characterId: "c", from: "旧", to: "新" }, { kind: "drop", characterId: "d", from: "残片" }], rows: "noteOnly" }] }, "rows=noteOnly 只许做"],
    ["noteOnly 的章带改名", { chapters: [{ n: 1, tableFixes: [{ kind: "rename", characterId: "c", from: "旧名", to: "新名" }], rows: "noteOnly" }] }, "rows=noteOnly 只许做"],
    ["noteOnly 的章带场景别名整修", { chapters: [{ n: 1, tableFixes: [{ kind: "aliasEdit", list: "scenes", entityId: "s", remove: ["a"], add: ["b"] }], rows: "noteOnly" }] }, "rows=noteOnly 只许做"],
  ])("拒收:%s", (_name, raw, expected) => {
    expect(() => parseFixSpec(raw)).toThrow(expected);
  });

  it("改备注的 from 写空串 = 现在没有备注:收;别名整修解析成固定形状", () => {
    const spec = parseFixSpec({ chapters: [{ n: 1, tableFixes: [
      { kind: "note", characterId: "c", from: "", to: "新" },
      { kind: "aliasEdit", list: "scenes", entityId: "scene-1", remove: ["论道崖（第一", "二日）"], add: ["论道崖（第一日、第二日）"] },
    ], rows: "keep" }] });
    expect(spec.chapters[0]!.tableFixes).toEqual([
      { kind: "note", characterId: "c", from: "", to: "新" },
      { kind: "aliasEdit", list: "scenes", entityId: "scene-1", remove: ["论道崖（第一", "二日）"], add: ["论道崖（第一日、第二日）"] },
    ]);
  });

  it("rows=noteOnly:note、clearNote 与 listNote(场景/道具改备注)都收、原样保留;两端空串各解析成空串", () => {
    const spec = parseFixSpec({ chapters: [{ n: 1, tableFixes: [
      { kind: "note", characterId: "c", from: "旧", to: "新" },
      { kind: "clearNote", characterId: "d", from: "第681章人物行/台词出场" },
      { kind: "listNote", list: "scenes", entityId: "scene-1", from: "", to: "旧河床下的黑市，缠舌铜铃、尸油灵灯" },
      { kind: "listNote", list: "props", entityId: "prop_knife", from: "鲁械（摸出铜管）：能碾么？", to: "" },
    ], rows: "noteOnly" }] });
    expect(spec.chapters[0]!.rows).toBe("noteOnly");
    expect(spec.chapters[0]!.tableFixes).toEqual([
      { kind: "note", characterId: "c", from: "旧", to: "新" },
      { kind: "clearNote", characterId: "d", from: "第681章人物行/台词出场" },
      { kind: "listNote", list: "scenes", entityId: "scene-1", from: "", to: "旧河床下的黑市，缠舌铜铃、尸油灵灯" },
      { kind: "listNote", list: "props", entityId: "prop_knife", from: "鲁械（摸出铜管）：能碾么？", to: "" },
    ]);
  });
});

// ---------- 角色表改动 ----------

const luxie: Character = { characterId: "char_luxie", name: "鲁械", aliases: [] };
const ghost: Character = { characterId: "char-9", name: "鬼修", aliases: [] };
const wu: Character = { characterId: "char_wu", name: "巫千面", aliases: ["小巫"] };

describe("applyTableFixes", () => {
  it("appendStaging:库内每条都在待导入区里时,整表照待导入区原样(多出来的插在中间也认)", () => {
    const store = extraction("c1", [luxie, wu]);
    const staging = extraction("c1", [luxie, ghost, wu]);
    const result = applyTableFixes({ chapter: "c1", store, staging, fixes: [{ kind: "appendStaging" }] });
    expect(result.touched).toBe(true);
    expect((result.table.characters as Character[]).map((person) => person.characterId)).toEqual(["char_luxie", "char-9", "char_wu"]);
    expect(result.changes).toEqual(["补 鬼修(char-9),与待导入区一致"]);
    // 原对象不动
    expect((store.characters as Character[]).length).toBe(2);
  });

  it("appendStaging:两边已经相同 = 已做过;库内有待导入区没有的条目 = 拒;别的字段不同 = 拒;没有待导入区 = 拒", () => {
    const same = applyTableFixes({ chapter: "c1", store: extraction("c1", [luxie]), staging: extraction("c1", [luxie]), fixes: [{ kind: "appendStaging" }] });
    expect(same.touched).toBe(false);
    expect(same.alreadyApplied).toBe(1);
    expect(() => applyTableFixes({ chapter: "c1", store: extraction("c1", [luxie, ghost]), staging: extraction("c1", [luxie]), fixes: [{ kind: "appendStaging" }] })).toThrow("待导入区没有的条目");
    expect(() => applyTableFixes({ chapter: "c1", store: extraction("c1", [luxie]), staging: extraction("c1", [luxie], { revision: 2 }), fixes: [{ kind: "appendStaging" }] })).toThrow("别的字段不同");
    expect(() => applyTableFixes({ chapter: "c1", store: extraction("c1", [luxie]), staging: null, fixes: [{ kind: "appendStaging" }] })).toThrow("无从同步");
  });

  it("alias:给点名的条目加别名;已有 = 已做过;编号不存在或出现两次 = 拒", () => {
    const result = applyTableFixes({ chapter: "c1", store: extraction("c1", [luxie, wu]), fixes: [{ kind: "alias", characterId: "char_luxie", add: ["少年鲁械"] }] });
    expect(((result.table.characters as Character[])[0]!.aliases)).toEqual(["少年鲁械"]);
    expect(result.changes).toEqual(["给 鲁械(char_luxie) 加别名:少年鲁械"]);
    const again = applyTableFixes({ chapter: "c1", store: result.table, fixes: [{ kind: "alias", characterId: "char_luxie", add: ["少年鲁械"] }] });
    expect(again.touched).toBe(false);
    expect(again.alreadyApplied).toBe(1);
    expect(() => applyTableFixes({ chapter: "c1", store: extraction("c1", [luxie]), fixes: [{ kind: "alias", characterId: "nope", add: ["x"] }] })).toThrow("不存在");
    const twin = extraction("c1", [luxie, { ...wu, characterId: "char_luxie" }]);
    expect(() => applyTableFixes({ chapter: "c1", store: twin, fixes: [{ kind: "alias", characterId: "char_luxie", add: ["x"] }] })).toThrow("出现 2 次");
  });

  it("append:补一条;编号或名字被占 = 拒;同一条已在 = 已做过", () => {
    const result = applyTableFixes({ chapter: "c1", store: extraction("c1", [luxie]), fixes: [{ kind: "append", characterId: "char-9", name: "鬼修", aliases: [], note: "第1章出场" }] });
    expect((result.table.characters as Character[])[1]).toEqual({ characterId: "char-9", name: "鬼修", aliases: [], note: "第1章出场" });
    expect(() => applyTableFixes({ chapter: "c1", store: extraction("c1", [luxie]), fixes: [{ kind: "append", characterId: "char_luxie", name: "鬼修", aliases: [] }] })).toThrow("编号 char_luxie 已被");
    expect(() => applyTableFixes({ chapter: "c1", store: extraction("c1", [luxie]), fixes: [{ kind: "append", characterId: "char-9", name: "鲁械", aliases: [] }] })).toThrow("名字「鲁械」已被");
    const again = applyTableFixes({ chapter: "c1", store: result.table, fixes: [{ kind: "append", characterId: "char-9", name: "鬼修", aliases: [] }] });
    expect(again.touched).toBe(false);
    expect(again.alreadyApplied).toBe(1);
  });

  it("rename:只改名字;现名与规格不符 = 拒;新名被占 = 拒;已改过 = 已做过", () => {
    const broken = extraction("c1", [{ characterId: "char-5", name: "台词:苏霸霸", aliases: [], note: "台词:苏霸霸（急）" }, luxie]);
    const result = applyTableFixes({ chapter: "c1", store: broken, fixes: [{ kind: "rename", characterId: "char-5", from: "台词:苏霸霸", to: "苏霸霸" }] });
    expect((result.table.characters as Character[])[0]).toEqual({ characterId: "char-5", name: "苏霸霸", aliases: [], note: "台词:苏霸霸（急）" });
    expect(() => applyTableFixes({ chapter: "c1", store: broken, fixes: [{ kind: "rename", characterId: "char-5", from: "错", to: "苏霸霸" }] })).toThrow("不是规格写的");
    expect(() => applyTableFixes({ chapter: "c1", store: broken, fixes: [{ kind: "rename", characterId: "char-5", from: "台词:苏霸霸", to: "鲁械" }] })).toThrow("已被别的条目占用");
    const again = applyTableFixes({ chapter: "c1", store: result.table, fixes: [{ kind: "rename", characterId: "char-5", from: "台词:苏霸霸", to: "苏霸霸" }] });
    expect(again.touched).toBe(false);
  });

  it("note:只改一条条目的备注;已是新备注 = 已做过;现备注与规格写的不符 / 本来没有备注 / 编号不存在或出现两次 = 拒", () => {
    const process = "第 1 章补的说话人条目:标签「鬼修」等 1 段台词,原按未注册说话人兜底成旁白";
    const store = extraction("c1", [{ ...ghost, note: process, importance: "npc" }, luxie]);
    const fix: TableFix = { kind: "note", characterId: "char-9", from: process, to: "鬼修（怯）：若天庭不许呢？" };
    const result = applyTableFixes({ chapter: "c1", store, staging: null, fixes: [fix] });
    expect(result.touched).toBe(true);
    // 只有 note 变;名字、别名、别的键、条目序都不动;原对象不动
    expect((result.table.characters as Character[])[0]).toEqual({ characterId: "char-9", name: "鬼修", aliases: [], note: "鬼修（怯）：若天庭不许呢？", importance: "npc" });
    expect((result.table.characters as Character[])[1]).toEqual(luxie);
    expect((store.characters as Character[])[0]!.note).toBe(process);
    expect(result.changes).toEqual([`改 鬼修(char-9) 的备注:「${process.slice(0, 16)}…」→「鬼修（怯）：若天庭不许呢？」`]);
    const again = applyTableFixes({ chapter: "c1", store: result.table, staging: null, fixes: [fix] });
    expect(again.touched).toBe(false);
    expect(again.alreadyApplied).toBe(1);
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...fix, from: "别的备注" }] })).toThrow(`备注现在不是规格写的那一句(「${process.slice(0, 24)}…」)`);
    expect(() => applyTableFixes({ chapter: "c1", store: extraction("c1", [ghost]), staging: null, fixes: [fix] })).toThrow("备注现在不是规格写的那一句(没有备注)");
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...fix, characterId: "nope" }] })).toThrow("不存在");
    expect(() => applyTableFixes({ chapter: "c1", store: extraction("c1", [ghost, { ...ghost }]), staging: null, fixes: [fix] })).toThrow("出现 2 次");
  });

  // 三种非字符串各自见红:空值走「没有备注」、数字与数组报各自的类型;数组要是被当成对象或被硬 slice,报出来的字样就不同
  it.each([
    ["空值", null, "没有备注"],
    ["数字", 7, "不是字符串(number)"],
    ["数组", ["a", "b"], "不是字符串(数组)"],
  ])("note:现值不是字符串(%s)= 拒,报的还是「不是规格写的那一句」而不是看不懂的类型错", (_title, note, reported) => {
    const process = "第 1 章补的说话人条目:标签「鬼修」等 1 段台词,原按未注册说话人兜底成旁白";
    const fix: TableFix = { kind: "note", characterId: "char-9", from: process, to: "鬼修" };
    const store = extraction("c1", [{ ...ghost, note } as Character, luxie]);
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [fix] })).toThrow(`备注现在不是规格写的那一句(${reported})`);
  });

  it("note:旧备注不超过 16 字时,改动说明不拼省略号;同章两条,一条已做过、另一条过期 = 拒(不因前一条记了「已做过」就放行)", () => {
    const process = "第 1 章补的说话人条目:标签「鬼修」等 1 段台词,原按未注册说话人兜底成旁白";
    const fix: TableFix = { kind: "note", characterId: "char-9", from: process, to: "鬼修" };
    const withNote = (note: unknown): EntityTable => extraction("c1", [{ ...ghost, note } as Character, luxie]);
    const short = applyTableFixes({ chapter: "c1", store: withNote("旧注"), staging: null, fixes: [{ ...fix, from: "旧注" }] });
    expect(short.changes).toEqual(["改 鬼修(char-9) 的备注:「旧注」→「鬼修」"]);
    // 鬼修那条已是新备注,鲁械那条的旧备注对不上(原对象不动的断言在成功路径上,见上一条用例)
    const halfDone = extraction("c1", [{ ...ghost, note: "鬼修" }, { ...luxie, note: "别的备注" }]);
    expect(() => applyTableFixes({ chapter: "c1", store: halfDone, staging: null, fixes: [fix, { kind: "note", characterId: "char_luxie", from: process, to: "鲁械" }] })).toThrow("鲁械(char_luxie) 的备注现在不是规格写的那一句(「别的备注」)");
  });

  it("改完的完整性:别名与别人的名字撞 = 拒(应用解析说话人会不唯一)", () => {
    expect(() => applyTableFixes({ chapter: "c1", store: extraction("c1", [luxie, wu]), fixes: [{ kind: "alias", characterId: "char_wu", add: ["鲁械"] }] })).toThrow("应用解析说话人会不唯一");
  });

  it("别名与自己的名字相同不算撞(应用解析先按名字命中);rename 之后就是这么一种情形", () => {
    const broken: Character = { characterId: "char-5", name: "（陈英", aliases: ["陈英"], note: "V.S.（陈英、哽咽）" };
    const result = applyTableFixes({ chapter: "c1", store: extraction("c1", [broken, luxie]), fixes: [{ kind: "rename", characterId: "char-5", from: "（陈英", to: "陈英" }] });
    expect((result.table.characters as Character[])[0]!.name).toBe("陈英");
    expect((result.table.characters as Character[])[0]!.aliases).toEqual(["陈英"]);
    expect(result.changes).toEqual(["改名 char-5:「（陈英」→「陈英」"]);
  });

  it("drop:删掉点名的残留条目(只少这一条,其余原样、原对象不动);已不在 = 已做过;现名与规格写的不符 / 出现两次 = 拒", () => {
    const junk: Character = { characterId: "char-9", name: "画外）", aliases: [], note: "第1398章人物行/台词出场" };
    const store = extraction("c1", [luxie, junk, wu]);
    const fix: TableFix = { kind: "drop", characterId: "char-9", from: "画外）" };
    const result = applyTableFixes({ chapter: "c1", store, staging: null, fixes: [fix] });
    expect(result.touched).toBe(true);
    expect((result.table.characters as Character[]).map((person) => person.characterId)).toEqual(["char_luxie", "char_wu"]);
    expect(result.changes).toEqual(["删 画外）(char-9)"]);
    expect((store.characters as Character[]).length).toBe(3);
    const again = applyTableFixes({ chapter: "c1", store: result.table, staging: null, fixes: [fix] });
    expect(again.touched).toBe(false);
    expect(again.alreadyApplied).toBe(1);
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...fix, from: "别的名字" }] })).toThrow("现在叫「画外）」,不是规格写的「别的名字」");
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [fix, { kind: "appendStaging" }] })).toThrow("两样不能同一章混用");
    expect(() => applyTableFixes({ chapter: "c1", store: extraction("c1", [luxie, { ...junk, characterId: "char-9" }, { ...junk, characterId: "char-9" }]), staging: null, fixes: [fix] })).toThrow("出现 2 次");
  });

  it("note 的 from 写空串:现在没有备注(undefined / null / 空串)才改;现有一句的拒(规格过期);已是新备注 = 已做过", () => {
    const bare: Character = { characterId: "c-bare", name: "甲", aliases: [] };
    const empty: Character = { characterId: "c-empty", name: "乙", aliases: [], note: "" };
    const nothing: Character = { characterId: "c-null", name: "丙", aliases: [], note: null as unknown as string };
    const has: Character = { characterId: "c-has", name: "丁", aliases: [], note: "旧的一句" };
    const store = extraction("c1", [bare, empty, nothing, has]);
    const fix: TableFix = { kind: "note", characterId: "c-bare", from: "", to: "新的一句" };
    const result = applyTableFixes({ chapter: "c1", store, staging: null, fixes: [fix] });
    const after = result.table.characters as Character[];
    expect(after.find((person) => person.characterId === "c-bare")!.note).toBe("新的一句");
    expect(after.find((person) => person.characterId === "c-empty")!.note).toBe("");
    expect(result.changes).toEqual(["改 甲(c-bare) 的备注:「」→「新的一句」"]);
    expect(applyTableFixes({ chapter: "c1", store: result.table, staging: null, fixes: [fix] }).alreadyApplied).toBe(1);
    const nullFixed = applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...fix, characterId: "c-null" }] });
    expect((nullFixed.table.characters as Character[]).find((person) => person.characterId === "c-null")!.note).toBe("新的一句");
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...fix, characterId: "c-has" }] })).toThrow("备注现在不是规格写的那一句(「旧的一句」)");
  });

  it("clearNote:去掉点名条目的备注(note 这个键没了,其余键、条目序、原对象不动);本来没有备注 / 空串 / null = 已做过;现备注与规格写的不符 / 编号不存在或出现两次 / 现值不是字符串 = 拒", () => {
    const stub = "第681章人物行/台词出场";
    const store = extraction("c1", [{ ...ghost, note: stub, importance: "npc" }, luxie]);
    const fix: TableFix = { kind: "clearNote", characterId: "char-9", from: stub };
    const result = applyTableFixes({ chapter: "c1", store, staging: null, fixes: [fix] });
    expect(result.touched).toBe(true);
    expect((result.table.characters as Character[])[0]).toEqual({ characterId: "char-9", name: "鬼修", aliases: [], importance: "npc" });
    expect("note" in (result.table.characters as Character[])[0]!).toBe(false);
    expect((result.table.characters as Character[])[1]).toEqual(luxie);
    expect((store.characters as Character[])[0]!.note).toBe(stub);
    expect(result.changes).toEqual(["清空 鬼修(char-9) 的备注:「第681章人物行/台词出场」"]);
    const again = applyTableFixes({ chapter: "c1", store: result.table, staging: null, fixes: [fix] });
    expect(again.touched).toBe(false);
    expect(again.alreadyApplied).toBe(1);
    for (const bare of [{ ...ghost }, { ...ghost, note: "" }, { ...ghost, note: null } as unknown as Character]) {
      const done = applyTableFixes({ chapter: "c1", store: extraction("c1", [bare, luxie]), staging: null, fixes: [fix] });
      expect(done.touched).toBe(false);
      expect(done.alreadyApplied).toBe(1);
      expect(done.changes).toEqual([]);
    }
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...fix, from: "别的备注" }] })).toThrow("备注现在不是规格写的那一句(「第681章人物行/台词出场」)");
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...fix, characterId: "nope" }] })).toThrow("不存在");
    expect(() => applyTableFixes({ chapter: "c1", store: extraction("c1", [ghost, { ...ghost }]), staging: null, fixes: [fix] })).toThrow("出现 2 次");
    expect(() => applyTableFixes({ chapter: "c1", store: extraction("c1", [{ ...ghost, note: 7 } as unknown as Character]), staging: null, fixes: [fix] })).toThrow("不是字符串(number)");
  });

  it("只改备注的章(onlyNewIdentityClashes):修前就有的撞名不挡;本次改动新添的撞名照拒;不带这个开关时修前就有的撞名照拒", () => {
    const process = "第 1 章补的说话人条目:标签「铁山」等 1 段台词,原按未注册说话人兜底成旁白";
    // 试制章第 1 章的样子:「断臂散修」的别名里登记着「铁山」,同章另有一条就叫「铁山」
    const oneArmed: Character = { characterId: "char-armed", name: "断臂散修", aliases: ["铁山"] };
    const tieShan: Character = { characterId: "char-tieshan", name: "铁山", aliases: [], note: process };
    const store = extraction("c1", [oneArmed, tieShan]);
    const fix: TableFix = { kind: "note", characterId: "char-tieshan", from: process, to: "铁山（沙哑）" };
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [fix] })).toThrow("「铁山」既是 断臂散修 的别名、又是别人的名字");
    const result = applyTableFixes({ chapter: "c1", store, staging: null, fixes: [fix], onlyNewIdentityClashes: true });
    expect(result.touched).toBe(true);
    expect((result.table.characters as Character[])[1]!.note).toBe("铁山（沙哑）");
    expect((result.table.characters as Character[])[0]!.aliases).toEqual(["铁山"]);
    // 新添的撞名照拒——做法是「身份清单一变就拒」:改名撞上别人的名字(rename 自己那道先拦)、加别名(身份清单变了,开关那道拦;不拿报错句子逐条比——
    // 「编号重复」「名字重复」那两句不带次数,条数变多也认不出来)
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ kind: "rename", characterId: "char-armed", from: "断臂散修", to: "铁山" }], onlyNewIdentityClashes: true })).toThrow("名字「铁山」已被别的条目占用");
    const addAlias: TableFix = { kind: "alias", characterId: "char-tieshan", add: ["断臂散修"] };
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [addAlias], onlyNewIdentityClashes: true })).toThrow("这次改动却动了角色身份清单(编号、名字、别名),拒绝");
    // 同一条改动不带开关:报的是头一处撞名——这张表修前就撞(「铁山」),所以先报它
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [addAlias] })).toThrow("改动后「铁山」既是 断臂散修 的别名、又是别人的名字");
    // 修前就有「名字重复」的表:只改备注照过(存量不挡);不带开关照拒
    const twins = extraction("c1", [{ characterId: "t1", name: "甲", aliases: [] }, { characterId: "t2", name: "甲", aliases: [], note: "旧的一句" }]);
    const twinNote: TableFix = { kind: "note", characterId: "t2", from: "旧的一句", to: "新的一句" };
    expect(applyTableFixes({ chapter: "c1", store: twins, staging: null, fixes: [twinNote], onlyNewIdentityClashes: true }).touched).toBe(true);
    expect(() => applyTableFixes({ chapter: "c1", store: twins, staging: null, fixes: [twinNote] })).toThrow("改动后名字「甲」重复");
  });

  it("aliasEdit(场景/道具别名整修):要删的都在才改,删掉的位置上补上要加的;角色表与别的 list 原对象不动;重跑 = 已做过;对不上、撞名都拒", () => {
    type Scene = { sceneId: string; name: string; aliases: string[]; note: string };
    const store = extraction("c1", [luxie, wu]);
    (store.scenes as Scene[])[0] = { sceneId: "scene-c1-1", name: "论道崖", aliases: ["论道崖（第一", "二日）", "论道崖（第三日）", "崖上石台"], note: "" };
    const charactersBefore = store.characters;
    const propsBefore = store.props;
    const fix: TableFix = { kind: "aliasEdit", list: "scenes", entityId: "scene-c1-1", remove: ["论道崖（第一", "二日）"], add: ["论道崖（第一日、第二日）"] };
    const result = applyTableFixes({ chapter: "c1", store, staging: null, fixes: [fix] });
    expect(result.touched).toBe(true);
    expect((result.table.scenes as Scene[])[0]!.aliases).toEqual(["论道崖（第一日、第二日）", "论道崖（第三日）", "崖上石台"]);
    expect(result.table.characters).toBe(charactersBefore);
    expect(result.table.props).toBe(propsBefore);
    expect((store.scenes as Scene[])[0]!.aliases).toEqual(["论道崖（第一", "二日）", "论道崖（第三日）", "崖上石台"]);
    const again = applyTableFixes({ chapter: "c1", store: result.table, staging: null, fixes: [fix] });
    expect(again.touched).toBe(false);
    expect(again.alreadyApplied).toBe(1);
    expect(again.table).toBe(result.table);
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...fix, entityId: "scene-x" }] })).toThrow("在 scenes 里不存在");
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...fix, remove: ["论道崖（第一", "不在的"] }] })).toThrow("要删的别名里有现在不在的:不在的");
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...fix, add: ["崖上石台"] }] })).toThrow("要加的别名已经有了:崖上石台");
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...fix, remove: ["别的"], add: ["也不在"] }] })).toThrow("拒绝(规格过期)");
    const two = extraction("c1", [luxie, wu]);
    (two.scenes as Scene[])[0] = { sceneId: "scene-c1-1", name: "论道崖", aliases: ["论道崖（第一", "二日）"], note: "" };
    (two.scenes as Scene[]).push({ sceneId: "scene-c1-2", name: "崖顶", aliases: [], note: "" });
    expect(() => applyTableFixes({ chapter: "c1", store: two, staging: null, fixes: [{ ...fix, add: ["崖顶"] }] })).toThrow("又是 scenes 里别人的名字");
  });

  it("listNote(场景/道具改备注):现值对得上才改,from 空串=现在没有备注,to 空串=去掉 note 键;角色表与别的 list 原对象不动;重跑 = 已做过;对不上、编号不对都拒", () => {
    type Scene = { sceneId: string; name: string; aliases: string[]; note?: string };
    type Prop = { assetId: string; name: string; aliases: string[]; note?: string };
    const store = extraction("c1", [luxie, wu]);
    (store.scenes as Scene[])[0] = { sceneId: "scene-c1-1", name: "旧河床黑市", aliases: [], note: "晏燎（闷）：干粮。" };
    const { note: _dropped, ...bareProp } = (store.props as Prop[])[0]!;
    (store.props as Prop[])[0] = bareProp;
    const charactersBefore = store.characters;
    const sceneFix: TableFix = { kind: "listNote", list: "scenes", entityId: "scene-c1-1", from: "晏燎（闷）：干粮。", to: "" };
    const propFix: TableFix = { kind: "listNote", list: "props", entityId: "prop_knife", from: "", to: "鲁械的短刀，刀柄缠麻绳" };
    const result = applyTableFixes({ chapter: "c1", store, staging: null, fixes: [sceneFix, propFix] });
    expect(result.touched).toBe(true);
    expect("note" in (result.table.scenes as Scene[])[0]!).toBe(false);
    expect((result.table.props as Prop[])[0]!.note).toBe("鲁械的短刀，刀柄缠麻绳");
    expect(result.table.characters).toBe(charactersBefore);
    expect(result.table.scenes).not.toBe(store.scenes);
    expect(result.table.props).not.toBe(store.props);
    expect((store.scenes as Scene[])[0]!.note).toBe("晏燎（闷）：干粮。");
    expect("note" in (store.props as Prop[])[0]!).toBe(false);
    const again = applyTableFixes({ chapter: "c1", store: result.table, staging: null, fixes: [sceneFix, propFix] });
    expect(again.touched).toBe(false);
    expect(again.alreadyApplied).toBe(2);
    expect(again.table).toBe(result.table);
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...sceneFix, from: "别的旧备注" }] })).toThrow("备注现在不是规格写的那一句(「晏燎（闷）：干粮。」),拒绝(规格过期)");
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...propFix, from: "其实有备注" }] })).toThrow("备注现在不是规格写的那一句(没有备注),拒绝(规格过期)");
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...sceneFix, entityId: "scene-x" }] })).toThrow("编号 scene-x 在 scenes 里不存在");
    expect(() => applyTableFixes({ chapter: "c1", store, staging: null, fixes: [{ ...propFix, entityId: "prop-x" }] })).toThrow("编号 prop-x 在 props 里不存在");
    // 只动了场景那一条时,道具那份拷贝不该被建出来(没碰的 list 原对象不动)
    const onlyScene = applyTableFixes({ chapter: "c1", store, staging: null, fixes: [sceneFix] });
    expect(onlyScene.table.props).toBe(store.props);
  });

  it("charactersOf:只取编号、名字、别名", () => {
    expect(charactersOf(extraction("c1", [luxie, wu]))).toEqual([
      { characterId: "char_luxie", name: "鲁械", aliases: [] },
      { characterId: "char_wu", name: "巫千面", aliases: ["小巫"] },
    ]);
  });
});

// ---------- 行的核对与口播重算 ----------

function rowWith(overrides: Partial<Row>): Row {
  return {
    id: "sb-chapter-0007-001", episodeId: "chapter-0007", index: 1, lines: "鲁械（咬牙）：破铜烂铁。", speaker: "鲁械（咬牙）", speakerId: "narrator",
    line: "破铜烂铁。", ttsSpokenText: "破铜烂铁。", voiceStyle: "精修演绎说明-1",
    speechUtterances: [{ speaker: "鲁械（咬牙）", speakerId: "narrator", text: "破铜烂铁。" }],
    ...overrides,
  } as Row;
}

describe("recomputeSpeech", () => {
  const fresh = rowWith({ speakerId: "character:char_luxie", speechUtterances: [{ speaker: "鲁械（咬牙）", speakerId: "character:char_luxie", text: "破铜烂铁。" }], voiceStyle: "中文角色对白，套话。" });

  it("只换 speakerId 与逐段声音的 speakerId;voiceStyle 等其余键保持原值", () => {
    const result = recomputeSpeech([rowWith({})], [fresh], "c");
    expect(result.changed).toBe(true);
    expect(result.rows[0]!.speakerId).toBe("character:char_luxie");
    expect((result.rows[0]!.speechUtterances as Array<Record<string, unknown>>)[0]!.speakerId).toBe("character:char_luxie");
    expect(result.rows[0]!.voiceStyle).toBe("精修演绎说明-1");
    expect(result.rowChanges).toEqual([{ index: 1, parts: [{ speaker: "鲁械（咬牙）", before: "narrator", after: "character:char_luxie" }] }]);
    expect(result.otherDiffKeys).toEqual([{ key: "voiceStyle", rows: 1 }]);
  });

  it("说话人没变的行原样保留(同一个对象)", () => {
    const same = rowWith({ speakerId: "narrator", voiceStyle: "精修演绎说明-1" });
    const result = recomputeSpeech([same], [rowWith({ voiceStyle: "套话" })], "c");
    expect(result.changed).toBe(false);
    expect(result.rows[0]).toBe(same);
    expect(result.rowChanges).toEqual([]);
  });

  it("显式无词行两边一致就不动", () => {
    const silent = rowWith({ speechMode: "none", speakerId: undefined, speaker: undefined, speechUtterances: undefined, line: undefined, ttsSpokenText: undefined, lines: "无台词" });
    const result = recomputeSpeech([silent], [{ ...silent, voiceStyle: undefined }], "c");
    expect(result.rows[0]).toBe(silent);
  });

  it.each([
    ["行数不同", [rowWith({})], [], "行数不同"],
    ["行对不上", [rowWith({})], [rowWith({ id: "sb-chapter-0007-002", index: 2 })], "行对不上"],
    ["没有逐段声音", [rowWith({ speechUtterances: undefined })], [fresh], "没有逐段声音"],
    ["逐段声音数不同", [rowWith({})], [rowWith({ speakerId: "character:char_luxie", speechUtterances: [{ speaker: "鲁械（咬牙）", speakerId: "character:char_luxie", text: "破铜烂铁。" }, { speaker: "鲁械（冷笑）", speakerId: "character:char_luxie", text: "哼。" }] })], "逐段声音数不同"],
    ["正文不同", [rowWith({})], [{ ...fresh, line: "别的词。", ttsSpokenText: "别的词。", speechUtterances: [{ speaker: "鲁械（咬牙）", speakerId: "character:char_luxie", text: "别的词。" }] }], "口播文本与重算结果不同"],
    ["行首标签不同", [rowWith({})], [{ ...fresh, speaker: "鲁械（冷笑）" }], "行首标签或口播文本与重算结果不同"],
    ["无词标记不同", [rowWith({})], [{ ...fresh, speechMode: "none" }], "无词标记与重算结果不同"],
  ])("拒:%s", (_name, before, after, expected) => {
    expect(() => recomputeSpeech(before, after, "c")).toThrow(expected);
  });
});

// ---------- 演绎说明开头(1221 第五份规格:旁白声线的内心独白行) ----------

/** 旁白声线的内心独白行(真库里这一类行的样子:逐段声音、归旁白、行上有兜底标记、演绎说明是量产精修的)。 */
function innerRow(overrides: Partial<Row>): Row {
  return rowWith({
    id: "sb-chapter-0007-002", index: 2, lines: "晏燎（OS、沉）：归宗海归来。", speaker: "晏燎（OS、沉）", speakerId: "narrator",
    line: "归宗海归来。", ttsSpokenText: "归宗海归来。", voiceStyle: "中文画外配音，音量压低，语速放缓。",
    speechUtterances: [{ speaker: "晏燎（OS、沉）", speakerId: "narrator", text: "归宗海归来。" }],
    speechSpeakerFallback: "narrator",
    ...overrides,
  } as Row);
}

describe("restyleStyleLead", () => {
  it("命中规则:有词行 + 每段都是旁白声线 + 首段标签是应用认定的旁白声线行(内心独白 / 旁白标签 / V.S.)+ 行上没有产出 + 开头是那两种;画外人声行、未注册兜底行、角色行、有产出的行、已是旁白开头的行、无词行都不算", () => {
    const voiced = (label: string): Row => innerRow({ speaker: label, speechUtterances: [{ speaker: label, speakerId: "narrator", text: "夜色压下来。" }] });
    expect(styleLeadTarget(innerRow({}))).toBe(true);
    expect(styleLeadTarget(innerRow({ voiceStyle: "中文角色对白，压着嗓子。" }))).toBe(true);
    expect(styleLeadTarget(innerRow({ voiceStyle: "中文画外配音转厉喝，渐强。" }))).toBe(true);
    // 真旁白标签行(带括注的按剥掉括注后的底名算)与 V.S. 开头的行:同是应用按设计交给旁白声线的
    expect(styleLeadTarget(voiced("旁白"))).toBe(true);
    expect(styleLeadTarget(voiced("旁白（缓）"))).toBe(true);
    expect(styleLeadTarget(voiced("画外音"))).toBe(true);
    expect(styleLeadTarget(voiced("V.S.（低）"))).toBe(true);
    // 多段都是旁白声线、首段是旁白声线行的,也命中
    expect(styleLeadTarget(innerRow({ speechUtterances: [{ speaker: "晏燎（OS、沉）", speakerId: "narrator", text: "归宗海归来。" }, { speaker: "旁白", speakerId: "narrator", text: "夜色压下来。" }] }))).toBe(true);
    expect(styleLeadTarget(innerRow({ voiceStyle: "中文旁白配音，音量压低。" }))).toBe(false);
    expect(styleLeadTarget(innerRow({ voiceStyle: "精修演绎说明-2" }))).toBe(false);
    expect(styleLeadTarget(innerRow({ mediaRef: { kind: "image" } }))).toBe(false);
    expect(styleLeadTarget(voiced("路人甲（喊）"))).toBe(false);
    expect(styleLeadTarget(innerRow({ speaker: "晏燎（画外、沉）", speechUtterances: [{ speaker: "晏燎（画外、沉）", speakerId: "narrator", text: "归宗海归来。" }] }))).toBe(false);
    expect(styleLeadTarget(innerRow({ speakerId: "character:char_yanliao", speechUtterances: [{ speaker: "晏燎（OS、沉）", speakerId: "character:char_yanliao", text: "归宗海归来。" }] }))).toBe(false);
    expect(styleLeadTarget(innerRow({ speechUtterances: [{ speaker: "晏燎（OS、沉）", speakerId: "narrator", text: "归宗海归来。" }, { speaker: "路人甲（喊）", speakerId: "character:char_jia", text: "让让。" }] }))).toBe(false);
    expect(styleLeadTarget(innerRow({ speechMode: "none" }))).toBe(false);
    expect(styleLeadTarget(innerRow({ speechUtterances: undefined }))).toBe(false);
  });

  it("只换点名行 voiceStyle 的开头,后面的演绎文字与其余键不动;没点名的行原样(同一个对象)", () => {
    const other = rowWith({ index: 1 });
    const result = restyleStyleLead([other, innerRow({})], [{ index: 2, from: "中文画外配音" }], "c");
    expect(result.changed).toBe(true);
    expect(result.rows[0]).toBe(other);
    expect(result.rows[1]!.voiceStyle).toBe("中文旁白配音，音量压低，语速放缓。");
    const { voiceStyle: _before, ...beforeRest } = innerRow({});
    const { voiceStyle: _after, ...afterRest } = result.rows[1]! as Row;
    expect(afterRest).toEqual(beforeRest);
    expect(result.styleChanges).toEqual([{ index: 2, before: "中文画外配音，音量压低，语速放缓。", after: "中文旁白配音，音量压低，语速放缓。" }]);
  });

  it("「中文角色对白」「中文画外配音转厉喝」各按规格写的那个开头换", () => {
    const result = restyleStyleLead(
      [innerRow({ index: 2, voiceStyle: "中文角色对白，低而涩。" }), innerRow({ index: 3, voiceStyle: "中文画外配音转厉喝，渐强。" })],
      [{ index: 2, from: "中文角色对白" }, { index: 3, from: "中文画外配音" }], "c",
    );
    expect(result.rows.map((row) => row.voiceStyle)).toEqual(["中文旁白配音，低而涩。", "中文旁白配音转厉喝，渐强。"]);
  });

  it("已是「中文旁白配音」开头的点名行记已做过;全部做过 = 不变(幂等)", () => {
    const rows = [innerRow({ voiceStyle: "中文旁白配音，音量压低，语速放缓。" })];
    const result = restyleStyleLead(rows, [{ index: 2, from: "中文画外配音" }], "c");
    expect(result.changed).toBe(false);
    expect(result.rows[0]).toBe(rows[0]);
    expect(result.styleChanges).toEqual([]);
  });

  it("同一章里一部分行已做过:已做过的跳过,其余照换", () => {
    const done = innerRow({ voiceStyle: "中文旁白配音，音量压低，语速放缓。" });
    const todo = innerRow({ index: 3, voiceStyle: "中文角色对白，低而涩。" });
    const result = restyleStyleLead([done, todo], [{ index: 2, from: "中文画外配音" }, { index: 3, from: "中文角色对白" }], "c");
    expect(result.changed).toBe(true);
    expect(result.rows[0]).toBe(done);
    expect(result.rows[1]!.voiceStyle).toBe("中文旁白配音，低而涩。");
    expect(result.styleChanges).toEqual([{ index: 3, before: "中文角色对白，低而涩。", after: "中文旁白配音，低而涩。" }]);
  });

  it.each([
    ["规格没点名的行也命中规则", [innerRow({ index: 2 }), innerRow({ index: 3 })], [{ index: 2, from: "中文画外配音" }], "规格却没点名"],
    ["点名的行开头与规格写的不一样", [innerRow({ voiceStyle: "中文角色对白，低。" })], [{ index: 2, from: "中文画外配音" }], "不是规格写的"],
    ["点名的行开头既不是那两种、也不是修后的", [innerRow({ voiceStyle: "精修演绎说明-2" })], [{ index: 2, from: "中文画外配音" }], "不是规格写的"],
    ["点名的行演绎说明不是字符串", [innerRow({ voiceStyle: undefined })], [{ index: 2, from: "中文画外配音" }], "不是规格写的"],
    ["点名的行号不存在", [innerRow({})], [{ index: 9, from: "中文画外配音" }], "不在这一章里"],
    ["点名的行有了产出", [innerRow({ mediaRef: { kind: "image" } })], [{ index: 2, from: "中文画外配音" }], "不满足命中规则"],
    ["点名的行不是旁白声线", [innerRow({ speakerId: "character:char_yanliao", speechUtterances: [{ speaker: "晏燎（OS、沉）", speakerId: "character:char_yanliao", text: "归宗海归来。" }] })], [{ index: 2, from: "中文画外配音" }], "不满足命中规则"],
    ["点名的行首段不是旁白声线行(未注册说话人兜底成旁白)", [innerRow({ speaker: "路人甲（喊）", speechUtterances: [{ speaker: "路人甲（喊）", speakerId: "narrator", text: "让让。" }] })], [{ index: 2, from: "中文画外配音" }], "不满足命中规则"],
    ["点名的行没有逐段声音", [innerRow({ speechUtterances: undefined })], [{ index: 2, from: "中文画外配音" }], "不满足命中规则"],
    ["规格把同一行点了两遍", [innerRow({})], [{ index: 2, from: "中文画外配音" }, { index: 2, from: "中文角色对白" }], "点了两遍"],
    ["库里的行号出现了两次", [innerRow({}), innerRow({ id: "sb-chapter-0007-002-again" })], [], "出现了两次"],
  ] as const)("拒:%s", (_name, rows, styleRows, expected) => {
    expect(() => restyleStyleLead([...rows], styleRows, "c")).toThrow(expected);
  });
});

describe("rowDiffKeys / fallbackReport / danglingEntityIds / outputRows", () => {
  it("rowDiffKeys:值变了的键与只有旧行有的键", () => {
    expect(rowDiffKeys({ id: "a", x: 1, only: true }, { id: "a", x: 2 })).toEqual({ changed: ["x"], storedOnly: ["only"] });
  });

  it("fallbackReport:旁白声线的行与未注册说话人的行分开列;角色自己的行不算", () => {
    const report = fallbackReport([
      rowWith({ index: 1, speaker: "旁白（沉）", speakerId: "narrator", speechUtterances: [] }),
      rowWith({ index: 2, speaker: "晏燎（OS、沉）", speakerId: "narrator", speechUtterances: [] }),
      rowWith({ index: 3, speaker: "路人甲（喊）", speakerId: "narrator", speechUtterances: [] }),
      rowWith({ index: 4, speaker: "鲁械（咬牙）", speakerId: "character:char_luxie", speechUtterances: [] }),
    ]);
    expect(report.narratorVariants).toEqual(["#1 旁白（沉）", "#2 晏燎（OS、沉）"]);
    expect(report.unregistered).toEqual(["#3 路人甲（喊）"]);
  });

  it("danglingEntityIds:关联资产里像编号却不在角色/场景/道具里的", () => {
    const rows = [rowWith({ assetIds: ["char_luxie", "char-chapter-0007-9", "scene-chapter-0007-1", "prop_knife", "prop_missing", "鲁械"] })];
    expect(danglingEntityIds(rows, extraction("chapter-0007", [luxie]))).toEqual(["char-chapter-0007-9", "prop_missing"]);
  });

  it("outputRows:带图/视频/配音等产物的行", () => {
    expect(outputRows([rowWith({ index: 1 }), rowWith({ index: 2, mediaRef: { kind: "image" } }), rowWith({ index: 3, ttsJob: {} }), rowWith({ index: 4, audioRef: undefined, shotAudioBindings: [] })])).toEqual([
      { index: 2, keys: ["mediaRef"] },
      { index: 3, keys: ["ttsJob"] },
    ]);
  });
});

describe("buildRowsFromTable 与 auditRows(应用真函数)", () => {
  it("内心独白(OS 记法)归旁白;登记名是变体时标签解析不到、兜底成旁白;加了别名就归角色", () => {
    const id = "chapter-0007";
    const tableText = storyboardTableText(7, ["鲁械（咬牙）：破铜烂铁。", "晏燎（OS、沉）：归宗海归来。"]);
    const draft = buildChapterWorkItems(7, { drama: "a", directorPlan: "b", sbt: "c" })[0]!;
    const input = { chapterId: id, tableText, identity: { sourceId: id, revision: 1 }, sourceScript: { entryId: draft.id, updatedAt: draft.updatedAt }, parseStoryboardTable: appParse, toStoryboardItems: appToItems };
    const young = extraction(id, [{ characterId: "char_luxie", name: "少年鲁械", aliases: [] }, { characterId: "char_yan", name: "晏燎", aliases: [] }]);
    const before = buildRowsFromTable({ ...input, characters: charactersOf(young) }).rows;
    expect(before.map((row) => row.speakerId)).toEqual(["narrator", "narrator"]);
    expect(fallbackReport(before)).toEqual({ narratorVariants: ["#2 晏燎（OS、沉）"], unregistered: ["#1 鲁械（咬牙）"] });
    const fixed = buildRowsFromTable({ ...input, characters: charactersOf({ ...young, characters: [{ characterId: "char_luxie", name: "少年鲁械", aliases: ["鲁械"] }, { characterId: "char_yan", name: "晏燎", aliases: [] }] }) }).rows;
    expect(fixed.map((row) => row.speakerId)).toEqual(["character:char_luxie", "narrator"]);
  });

  it("auditRows:行里的 speakerId 与标签解析结果对不上就报;修好的不报", () => {
    const young = charactersOf(extraction("chapter-0007", [{ characterId: "char_luxie", name: "少年鲁械", aliases: [] }]));
    // 行是按「认得鲁械」的角色表生成的,拿到「不认得」的角色表下审:标签解析不到、按兜底归旁白,而行里记的是角色——应用视为不匹配。
    const bad = rowWith({ speechSpeakerFallback: "narrator", speakerId: "character:char_luxie", speechUtterances: [{ speaker: "鲁械（咬牙）", speakerId: "character:char_luxie", text: "破铜烂铁。" }] });
    expect(auditRows([bad], young)).toEqual([expect.stringContaining("声音 speakerId 与原始标签不匹配")]);
    // 行上没开兜底时,应用直接报「解析不到角色」。
    expect(auditRows([{ ...bad, speechSpeakerFallback: undefined }], young)).toEqual([expect.stringContaining("无法解析到角色资产")]);
    // 旁白行自洽:不报。
    expect(auditRows([rowWith({ speaker: "旁白", lines: "旁白：夜色压下来。", line: "夜色压下来。", ttsSpokenText: "夜色压下来。", speechUtterances: [{ speaker: "旁白", speakerId: "narrator", text: "夜色压下来。" }] })], young)).toEqual([]);
  });

  it("分镜表过不了应用解析就拒", () => {
    const draft = buildChapterWorkItems(7, { drama: "a", directorPlan: "b", sbt: "c" })[0]!;
    expect(() => buildRowsFromTable({ chapterId: "chapter-0007", tableText: "<storyboardTable>\n| 坏表 |\n</storyboardTable>", characters: [], identity: { sourceId: "x", revision: 1 }, sourceScript: { entryId: draft.id, updatedAt: draft.updatedAt }, parseStoryboardTable: appParse, toStoryboardItems: appToItems })).toThrow("过不了应用自己的解析");
  });
});

// ---------- 清单按位换名、挪旧片、规划产物核对 ----------

describe("mergeManifestReplace", () => {
  const before: Manifest = { version: 11, shards: ["core.json", "chapters/chapter-0006/entity-extractions-001-aaaa.json", "chapters/chapter-0007/storyboards-001-bbbb.json", "chapters/chapter-0009/entity-extractions-001-cccc.json"], chapterIndex: [{ id: "chapter-0006" }], activeChapterId: "chapter-0006" };

  it("旧片名在原位置换成新片名,其余逐条不动,条数不变", () => {
    const merge = mergeManifestReplace(before, [{ chapter: "chapter-0007", domain: "storyboards", retire: "chapters/chapter-0007/storyboards-001-bbbb.json", add: "chapters/chapter-0007/storyboards-001-dddd.json" }]);
    expect(merge.next.shards).toEqual(["core.json", "chapters/chapter-0006/entity-extractions-001-aaaa.json", "chapters/chapter-0007/storyboards-001-dddd.json", "chapters/chapter-0009/entity-extractions-001-cccc.json"]);
    expect(merge.othersUnchanged).toBe(true);
    expect(merge.chapterIndexUnchanged).toBe(true);
    expect(merge.activeChapterUnchanged).toBe(true);
    expect(merge.versionUnchanged).toBe(true);
  });

  it.each([
    ["退役的片不在清单里", [{ chapter: "chapter-0006", domain: "entity-extractions", retire: "chapters/chapter-0006/entity-extractions-001-ffff.json", add: "chapters/chapter-0006/entity-extractions-001-abcd.json" }], "不在清单里"],
    ["新片名已在清单里", [{ chapter: "chapter-0006", domain: "entity-extractions", retire: "chapters/chapter-0006/entity-extractions-001-aaaa.json", add: "core.json" }], "形态"],
    ["片名不在点名的章下", [{ chapter: "chapter-0006", domain: "entity-extractions", retire: "chapters/chapter-0006/entity-extractions-001-aaaa.json", add: "chapters/chapter-0007/entity-extractions-001-abcd.json" }], "形态"],
    ["同一片退役两次", [
      { chapter: "chapter-0006", domain: "entity-extractions", retire: "chapters/chapter-0006/entity-extractions-001-aaaa.json", add: "chapters/chapter-0006/entity-extractions-001-abcd.json" },
      { chapter: "chapter-0006", domain: "entity-extractions", retire: "chapters/chapter-0006/entity-extractions-001-aaaa.json", add: "chapters/chapter-0006/entity-extractions-001-abce.json" },
    ], "退役两次"],
  ] as Array<[string, ReplacePair[], string]>)("拒:%s", (_name, pairs, expected) => {
    expect(() => mergeManifestReplace(before, pairs)).toThrow(expected);
  });
});

describe("moveRetiredShards / checkPlannedReplace / countStoreJsonFiles", () => {
  it("moveRetiredShards:旧片挪进回收夹(保留相对路径);源件已不在也算已挪;名字不合法记失败", () => {
    const dir = scratch("move");
    const store = path.join(dir, "store");
    const name = "chapters/chapter-0006/entity-extractions-001-aaaa.json";
    writeFileRecursive(path.join(store, name), "{}");
    const result = moveRetiredShards(store, path.join(dir, "trash"), [name, "chapters/chapter-0007/storyboards-001-bbbb.json", "core.json"]);
    expect(result.moved).toEqual([name, "chapters/chapter-0007/storyboards-001-bbbb.json"]);
    expect(result.failed).toEqual(["core.json"]);
    expect(fs.existsSync(path.join(store, name))).toBe(false);
    expect(fs.existsSync(path.join(dir, "trash", name))).toBe(true);
  });

  it("checkPlannedReplace:域、唯一、不撞现有名、每章每域一片、逐字往返、片数都要过", () => {
    const table = extraction("chapter-0006", [luxie]);
    const content = JSON.stringify({ state: { entityExtractions: [table] }, version: 11 });
    const planned: PlannedFile[] = [{ name: "chapters/chapter-0006/entity-extractions-001-abcd1234.json", content }];
    const expected = [{ chapter: "chapter-0006", domain: "entity-extractions", items: [table] }];
    expect(checkPlannedReplace({ planned, expected, existingNames: new Set(), isSafeShardName: isSafeShardFileName }).ok).toBe(true);
    expect(checkPlannedReplace({ planned, expected, existingNames: new Set([planned[0]!.name]), isSafeShardName: isSafeShardFileName }).ok).toBe(false);
    expect(checkPlannedReplace({ planned: [], expected, existingNames: new Set(), isSafeShardName: isSafeShardFileName }).ok).toBe(false);
    expect(checkPlannedReplace({ planned: [{ ...planned[0]!, content: JSON.stringify({ state: { entityExtractions: [{ ...table, revision: 9 }] }, version: 11 }) }], expected, existingNames: new Set(), isSafeShardName: isSafeShardFileName }).ok).toBe(false);
  });

  it("countStoreJsonFiles:根层清单不算", () => {
    const dir = scratch("count");
    writeFileRecursive(path.join(dir, "manifest.json"), "{}");
    writeFileRecursive(path.join(dir, "chapters", "chapter-0006", "entity-extractions-001-aaaa.json"), "{}");
    writeFileRecursive(path.join(dir, "chapters", "chapter-0006", "x.tmp-ingest-1"), "{}");
    expect(countStoreJsonFiles(dir)).toBe(1);
  });
});

// ---------- 主流程 ----------

describe("runSpeakerFix:计划与实写", () => {
  const four = () => harness([chapterFixture(6), chapterFixture(7), chapterFixture(9), chapterFixture(12)]);

  it("计划模式:存盘一个字节不动;换名 5 对(角色表 4、分镜行 1);逐章审计修后为 0", () => {
    const h = four();
    const before = contentFingerprint(h.store);
    const report = runSpeakerFix(deps(h, fullSpec(h.chapters), { apply: false }));
    expect(contentFingerprint(h.store)).toBe(before);
    expect(report.mode).toBe("plan");
    expect(report.plan.pairs.map((pair) => `${pair.chapter}:${pair.domain}`)).toEqual([
      "chapter-0006:entity-extractions", "chapter-0007:entity-extractions", "chapter-0009:entity-extractions", "chapter-0012:entity-extractions", "chapter-0007:storyboards",
    ]);
    expect(report.plan.newShards).toHaveLength(5);
    expect(report.store.onDiskJsonBefore).toBe(readManifest(h).shards.length);
    for (const chapter of report.chapters) expect(chapter.auditAfter).toEqual([]);
    expect(report.chapters.map((chapter) => chapter.auditBefore.length)).toEqual([1, 0, 0, 1]);
    // 第 7 章只有第 1 行换说话人;第 9 章是待导入章,行换在覆盖件里。
    expect(report.chapters[1]!.rowChanges).toEqual([{ index: 1, parts: [{ speaker: "鲁械（咬牙）", before: "narrator", after: "character:char_luxie" }] }]);
    expect(report.chapters[2]!.rowChanges).toHaveLength(1);
    expect(report.chapters[0]!.rowChanges).toEqual([]);
    expect(fs.existsSync(h.reportPath)).toBe(true);
    // 没开 writeOverlay 就不落覆盖件
    expect(fs.existsSync(h.overlayRoot)).toBe(false);
  });

  it("章号 1000 以前:存盘里的章目录是三位(chapter-068),按清单里的目录名定位,不按量产的四位去找", () => {
    const young: Character = { characterId: "char_luxie", name: "少年鲁械", aliases: [] };
    const h = harness([chapterFixture(68, { id: "chapter-068", lines: ["鲁械（咬牙）：破铜烂铁。", "旁白：夜色压下来。"], storeCharacters: [young], stagingCharacters: [young], inStore: true })]);
    const before = contentFingerprint(h.store);
    const report = runSpeakerFix(deps(h, [{ n: 68, tableFixes: [{ kind: "alias", characterId: "char_luxie", add: ["鲁械"] }], rows: "recomputeStore" }], { apply: false }));
    expect(contentFingerprint(h.store)).toBe(before);
    expect(report.plan.pairs.map((pair) => `${pair.chapter}:${pair.domain}`)).toEqual(["chapter-068:entity-extractions", "chapter-068:storyboards"]);
    expect(report.chapters[0]!.rowChanges).toEqual([{ index: 1, parts: [{ speaker: "鲁械（咬牙）", before: "narrator", after: "character:char_luxie" }] }]);
    expect(report.chapters[0]!.auditAfter).toEqual([]);
  });

  it("按章号找到两个章目录(chapter-068 与 chapter-68)= 分不清是哪一章,拒", () => {
    const young: Character = { characterId: "char_luxie", name: "少年鲁械", aliases: [] };
    const h = harness([chapterFixture(68, { id: "chapter-068", lines: ["鲁械（咬牙）：破铜烂铁。", "旁白：夜色压下来。"], storeCharacters: [young], stagingCharacters: [young], inStore: true })]);
    const manifest = readManifest(h);
    const entity = manifest.shards.find((name) => name.includes("/entity-extractions-"))!;
    const twin = entity.replace("chapter-068/", "chapter-68/");
    const twinPath = inScratch(path.join(h.store, twin));
    fs.mkdirSync(inScratch(path.dirname(twinPath)), { recursive: true });
    fs.copyFileSync(inScratch(path.join(h.store, entity)), twinPath);
    manifest.shards.push(twin);
    fs.writeFileSync(h.manifestPath, JSON.stringify(manifest, null, 2));
    const before = contentFingerprint(h.store);
    expect(() => runSpeakerFix(deps(h, [{ n: 68, tableFixes: [{ kind: "alias", characterId: "char_luxie", add: ["鲁械"] }], rows: "recomputeStore" }], { apply: false })))
      .toThrow(/第 68 章:清单里按章号找到的章目录不是恰好 1 个\(实际 2:chapter-068,chapter-68\)/);
    expect(contentFingerprint(h.store)).toBe(before);
  });

  it("计划模式开 writeOverlay:待导入章的覆盖件落盘,存盘仍然不动;三个源件按原始字节,rows.json 换了说话人", () => {
    const h = four();
    const before = contentFingerprint(h.store);
    runSpeakerFix(deps(h, fullSpec(h.chapters), { apply: false, writeOverlay: true }));
    expect(contentFingerprint(h.store)).toBe(before);
    const dir = path.join(h.overlayRoot, "vol4_batch", "ch", "chapter-0009");
    const stagingDir = path.join(h.stagingRoot, "vol4_batch", "ch", "chapter-0009");
    for (const name of ["drama.md", "directorPlan.md", "sbt.md"]) {
      expect(fs.readFileSync(path.join(dir, name)).equals(fs.readFileSync(path.join(stagingDir, name)))).toBe(true);
    }
    const overlayRows = JSON.parse(fs.readFileSync(path.join(dir, "rows.json"), "utf8")) as Row[];
    expect(overlayRows.map((row) => row.speakerId)).toEqual(["character:char_luxie", "narrator"]);
    expect(overlayRows.map((row) => row.voiceStyle)).toEqual(["精修演绎说明-1", "精修演绎说明-2"]);
    // 量产的源件没被盖掉
    expect((JSON.parse(fs.readFileSync(path.join(stagingDir, "rows.json"), "utf8")) as Row[])[0]!.speakerId).toBe("narrator");
    // 覆盖件里的实体表带别名
    const overlayTable = (JSON.parse(fs.readFileSync(path.join(dir, "entities.json"), "utf8")) as { state: { entityExtractions: EntityTable[] } }).state.entityExtractions[0]!;
    expect((overlayTable.characters as Character[])[0]!.aliases).toEqual(["鲁械"]);
  });

  it("实写:新片落盘、清单原位换名、旧片挪进回收夹、盘上数=登记数、写后复核通过、锁已放", () => {
    const h = four();
    const manifestBytesBefore = fs.readFileSync(h.manifestPath);
    const manifestBefore = readManifest(h);
    const report = runSpeakerFix(deps(h, fullSpec(h.chapters)));
    expect(report.writePhase).toBe("verified");
    expect(report.applied?.verified).toBe(true);
    expect(report.applied?.written).toHaveLength(5);
    const manifestAfter = readManifest(h);
    expect(manifestAfter.shards).toHaveLength(manifestBefore.shards.length);
    // 原位换名:每个位置要么没变,要么就是计划里的那对
    const swap = new Map(report.plan.pairs.map((pair) => [pair.retire, pair.add]));
    expect(manifestAfter.shards).toEqual(manifestBefore.shards.map((name) => swap.get(name) ?? name));
    expect(manifestAfter.chapterIndex).toEqual(manifestBefore.chapterIndex);
    expect(manifestAfter.activeChapterId).toBe(manifestBefore.activeChapterId);
    expect(countStoreJsonFiles(h.store)).toBe(manifestAfter.shards.length);
    // 旧片不在存盘里,在回收夹里
    for (const pair of report.plan.pairs) {
      expect(fs.existsSync(path.join(h.store, pair.retire))).toBe(false);
      expect(fs.existsSync(path.join(report.plan.trashDir, pair.retire))).toBe(true);
      expect(fs.existsSync(path.join(h.store, pair.add))).toBe(true);
    }
    expect(report.applied?.retiredMoved).toHaveLength(5);
    // 读回:第 7 章第 1 行归鲁械,演绎说明还是量产那份;第 6、12 章角色表多了鬼修
    const rows7 = shardItems(h, registeredOf(manifestAfter, "chapter-0007", "storyboards")[0]!, "storyboards") as Row[];
    expect(rows7.map((row) => row.speakerId)).toEqual(["character:char_luxie", "narrator", "narrator"]);
    expect(rows7.map((row) => row.voiceStyle)).toEqual(["精修演绎说明-1", "精修演绎说明-2", "精修演绎说明-3"]);
    for (const id of ["chapter-0006", "chapter-0012"]) {
      const table = shardItems(h, registeredOf(manifestAfter, id, "entity-extractions")[0]!, "entityExtractions")[0] as EntityTable;
      expect((table.characters as Character[]).map((person) => person.name)).toEqual(["鲁械", "鬼修"]);
    }
    // 待导入章在库里仍然只有角色表被换
    expect(registeredOf(manifestAfter, "chapter-0009", "storyboards")).toEqual([]);
    expect(fs.existsSync(ingestLockDir(h.projectDir))).toBe(false);
    // 写前清单留底在,内容就是写前清单的原始字节
    expect(fs.existsSync(report.manifestBackup!.path)).toBe(true);
    expect(fs.readFileSync(report.manifestBackup!.path).equals(manifestBytesBefore)).toBe(true);
  });

  it("重跑同一份规格:全部已是修后状态,无事可做,存盘不动", () => {
    const h = four();
    runSpeakerFix(deps(h, fullSpec(h.chapters)));
    const before = contentFingerprint(h.store);
    const report = runSpeakerFix(deps(h, fullSpec(h.chapters)));
    expect(report.plan.pairs).toEqual([]);
    expect(contentFingerprint(h.store)).toBe(before);
  });

  it("真项目下应用在驾:开跑就拒,存盘不动", () => {
    const h = four();
    const before = contentFingerprint(h.store);
    const message = captureFailure(() => runSpeakerFix(deps(h, fullSpec(h.chapters), { isRealProject: true, checkAppRunning: () => APP_HIT })));
    expect(message).toContain("应用正在运行");
    expect(contentFingerprint(h.store)).toBe(before);
  });

  it("真项目下写前快照不合格:拒,存盘不动", () => {
    const h = four();
    makeSnapshotRoot(h, { manifestSha256: "0".repeat(64) });
    const before = contentFingerprint(h.store);
    const message = captureFailure(() => runSpeakerFix(deps(h, fullSpec(h.chapters), { isRealProject: true, snapshotRoot: path.join(h.root, "snapshot-root") })));
    expect(message).toContain("写前快照校验不过");
    expect(contentFingerprint(h.store)).toBe(before);
  });

  it("真项目、快照合格:实写通过,两次快照核对都过", () => {
    const h = four();
    const snapshotRoot = makeSnapshotRoot(h);
    const passed = runSpeakerFix(deps(h, fullSpec(h.chapters), { isRealProject: true, snapshotRoot }));
    expect(passed.writePhase).toBe("verified");
    expect(passed.guards?.snapshot?.ok).toBe(true);
    expect(passed.guards?.snapshotRecheck?.ok).toBe(true);
  });

  it("写分片的这几秒里快照坏了(外接盘被拔):换清单之前再核拦下,新写的分片撤掉、存盘回到写前", () => {
    const h = four();
    const snapshotRoot = makeSnapshotRoot(h);
    const manifestBefore = fs.readFileSync(h.manifestPath);
    const before = contentFingerprint(h.store);
    const metaPath = path.join(snapshotRoot, "20261220-010203-test-label", "_meta.json");
    // 在驾复核①(写第一片之前)之后把快照说明改成「没过校验」,模拟写到一半外接盘出事。
    let calls = 0;
    const message = captureFailure(() => runSpeakerFix(deps(h, fullSpec(h.chapters), {
      isRealProject: true, snapshotRoot,
      checkAppRunning: () => {
        calls += 1;
        if (calls === 2) writeFileRecursive(metaPath, JSON.stringify({ verified: false, manifestSha256: "0".repeat(64) }));
        return [];
      },
    })));
    expect(message).toContain("换清单之前再核写前快照不过");
    // 在驾探针共调三次:起点、写第一片之前、换清单之前;快照在第二次之后被弄坏,换清单之前的那道核对才拦下。
    expect(calls).toBe(3);
    expect(reportOf(h).writePhase).toBe("aborted");
    expect(reportOf(h).applied?.rolledBack).toHaveLength(5);
    expect(fs.readFileSync(h.manifestPath).equals(manifestBefore)).toBe(true);
    expect(contentFingerprint(h.store)).toBe(before);
  });

  it("清单换上之前被拦(在驾复核②):新写的分片撤掉、清单没换、留底收走、锁放掉", () => {
    const h = four();
    makeSnapshotRoot(h);
    const manifestBefore = fs.readFileSync(h.manifestPath);
    const before = contentFingerprint(h.store);
    const checker = fakeChecker((call) => (call >= 3 ? APP_HIT : []));
    const message = captureFailure(() => runSpeakerFix(deps(h, fullSpec(h.chapters), { isRealProject: true, snapshotRoot: path.join(h.root, "snapshot-root"), checkAppRunning: checker.check })));
    expect(message).toContain("应用在写入期间被拉起");
    const report = reportOf(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.applied?.rolledBack).toHaveLength(5);
    expect(fs.readFileSync(h.manifestPath).equals(manifestBefore)).toBe(true);
    expect(contentFingerprint(h.store)).toBe(before);
    expect(report.manifestBackup?.removed).toBe(true);
    expect(fs.existsSync(report.manifestBackup!.path)).toBe(false);
    expect(fs.existsSync(ingestLockDir(h.projectDir))).toBe(false);
    expect(fs.existsSync(report.plan.trashDir)).toBe(false);
  });

  it("清单换上之后出错:不撤分片、清单保持换后,报告写清现场与回退办法", () => {
    const h = four();
    const message = captureFailure(() => runSpeakerFix(deps(h, fullSpec(h.chapters), {
      afterManifestSwap: () => {
        const manifest = readManifest(h);
        fs.rmSync(inScratch(path.join(h.store, registeredOf(manifest, "chapter-0007", "storyboards")[0]!)));
      },
    })));
    expect(message).toContain("写后复核失败");
    expect(message).toContain("回退办法");
    const report = reportOf(h);
    expect(report.writePhase).toBe("failed");
    expect(report.recovery?.steps.length).toBe(5);
    expect(report.recovery?.manifestShardsBefore).toBe(readManifest(h).shards.length);
    // 清单保持换后:新名都在清单里
    for (const pair of report.plan.pairs) expect(readManifest(h).shards).toContain(pair.add);
    expect(fs.existsSync(report.manifestBackup!.path)).toBe(true);
    expect(fs.existsSync(ingestLockDir(h.projectDir))).toBe(false);
  });

  it("清单换上之后出错的回退步骤:先挪回旧片、再原子换回清单、最后收走新片——照着做,任何一步之后都没有「登记了、文件不在」,做完回到写前", () => {
    const h = four();
    const manifestBefore = fs.readFileSync(h.manifestPath);
    const before = contentFingerprint(h.store);
    // 换清单之后盘上多出一件未登记件 → 写后复核失败(盘上数 ≠ 登记数),进「清单已换」的出错分支。
    const extra = path.join(h.store, "chapters", "chapter-0006", "zz-extra-001-eeee.json");
    const message = captureFailure(() => runSpeakerFix(deps(h, fullSpec(h.chapters), { afterManifestSwap: () => writeFileRecursive(extra, "{}") })));
    expect(message).toContain("写后复核失败");
    expect(message).toContain("回退办法");
    const report = reportOf(h);
    const steps = report.recovery!.steps;
    // 次序与做法写在步骤里:挪回旧片(点名本次回收夹)在换回清单(点名写前清单留底)之前,换回清单在收走新片之前;换回清单是「临时名 + 改名」。
    const oldBack = steps.findIndex((step) => step.includes(report.plan.trashDir));
    const manifestBack = steps.findIndex((step) => step.includes(report.manifestBackup!.path));
    const newAway = steps.findIndex((step) => step.includes("plan.newShards"));
    expect(oldBack).toBeGreaterThanOrEqual(0);
    expect(manifestBack).toBeGreaterThan(oldBack);
    expect(newAway).toBeGreaterThan(manifestBack);
    expect(steps[manifestBack]).toContain("临时名");
    expect(steps[manifestBack]).toContain("改名");
    expect(steps[manifestBack]).toContain(report.recovery!.manifestBackupSha256);
    // 照着做:每一步之后,清单登记的分片都在盘上。
    expect(followRecoverySteps(h, report)).toEqual(steps.map(() => 0));
    // 做完 = 写前:清单是原来那份字节,旧片都在,新片都挪进了回收夹;盘上只剩那件惹祸的未登记件。
    expect(fs.readFileSync(h.manifestPath).equals(manifestBefore)).toBe(true);
    for (const pair of report.plan.pairs) {
      expect(fs.existsSync(path.join(h.store, pair.retire))).toBe(true);
      expect(fs.existsSync(path.join(h.store, pair.add))).toBe(false);
    }
    const manualTrash = path.join(h.projectDir, "backups", "store", "shard-trash", "manual-rollback");
    for (const name of report.plan.newShards) expect(fs.existsSync(path.join(manualTrash, name))).toBe(true);
    fs.rmSync(inScratch(extra));
    expect(contentFingerprint(h.store)).toBe(before);
  });

  it("盘上已有同名未登记件且内容不同:开写之前就拒,存盘不动", () => {
    const h = four();
    // 先出计划拿到将要写的新片名(内容寻址,同一份存盘再跑还是这个名字),在那里放一个内容不同的未登记件。
    const plan = runSpeakerFix(deps(h, fullSpec(h.chapters), { apply: false }));
    writeFileRecursive(path.join(h.store, plan.plan.newShards[0]!), "不一样的内容");
    const before = contentFingerprint(h.store);
    const message = captureFailure(() => runSpeakerFix(deps(h, fullSpec(h.chapters))));
    expect(message).toContain("盘上已有同名分片且内容不同");
    expect(contentFingerprint(h.store)).toBe(before);
  });

  it("盘上已有同名未登记件且逐字节相同:复用,不重写,换清单之后登记上", () => {
    const h = four();
    // 先跑一次实写拿到新片内容,再还原存盘,把其中一片原样放回去当「上次写到一半的残件」。
    const first = runSpeakerFix(deps(h, fullSpec(h.chapters)));
    const name = first.plan.newShards[0]!;
    const bytes = fs.readFileSync(path.join(h.store, name));
    for (const pair of first.plan.pairs) {
      fs.rmSync(inScratch(path.join(h.store, pair.add)));
      writeFileRecursive(path.join(h.store, pair.retire), fs.readFileSync(path.join(first.plan.trashDir, pair.retire)));
    }
    writeFileRecursive(path.join(h.store, name), bytes);
    const manifest = readManifest(h);
    const swap = new Map(first.plan.pairs.map((pair) => [pair.add, pair.retire]));
    writeFileRecursive(h.manifestPath, Buffer.from(JSON.stringify({ ...manifest, shards: manifest.shards.map((shard) => swap.get(shard) ?? shard) }, null, 2), "utf8"));
    const report = runSpeakerFix(deps(h, fullSpec(h.chapters), { now: () => new Date("2026-12-20T02:00:00Z") }));
    expect(report.writePhase).toBe("verified");
    expect(report.applied?.reused).toEqual([name]);
    expect(report.applied?.written).toHaveLength(4);
  });

  it("库内的行上有产出就不许重算", () => {
    const h = harness([chapterFixture(7)]);
    const manifest = readManifest(h);
    const name = registeredOf(manifest, "chapter-0007", "storyboards")[0]!;
    const parsed = JSON.parse(fs.readFileSync(path.join(h.store, name), "utf8")) as { state: { storyboards: Row[] }; version: number };
    parsed.state.storyboards[0]!.mediaRef = { kind: "image", url: "project-file://x" };
    writeFileRecursive(path.join(h.store, name), JSON.stringify(parsed));
    const message = captureFailure(() => runSpeakerFix(deps(h, [{ n: 7, tableFixes: [{ kind: "alias", characterId: "char_luxie", add: ["鲁械"] }], rows: "recomputeStore" }])));
    expect(message).toContain("已有产出");
  });

  it("rows=keep 但角色表修完行仍过不了校验:拒", () => {
    const h = harness([chapterFixture(6)]);
    const message = captureFailure(() => runSpeakerFix(deps(h, [{ n: 6, tableFixes: [{ kind: "alias", characterId: "char_luxie", add: ["小鲁"] }], rows: "keep" }])));
    expect(message).toContain("应把这一章的 rows 设为 recomputeStore");
  });

  it("待导入章已在库里:跳过并说明原因;待导入区缺源件:拒", () => {
    const h = harness([chapterFixture(6)]);
    const report = runSpeakerFix(deps(h, [{ n: 6, tableFixes: [{ kind: "appendStaging" }], rows: "importOverlay" }], { apply: false }));
    expect(report.chapters[0]!.skipped).toContain("已在库");
    expect(report.plan.pairs).toEqual([]);
    const h2 = harness([chapterFixture(9)]);
    fs.rmSync(inScratch(path.join(h2.stagingRoot, "vol4_batch", "ch", "chapter-0009", "sbt.md")));
    expect(captureFailure(() => runSpeakerFix(deps(h2, [{ n: 9, tableFixes: [{ kind: "appendStaging" }], rows: "importOverlay" }], { apply: false })))).toContain("待导入区没有");
  });

  it("报告路径落进存盘目录、覆盖件根落进待导入区:都拒", () => {
    const h = four();
    expect(captureFailure(() => runSpeakerFix(deps(h, fullSpec(h.chapters), { apply: false, reportPath: path.join(h.store, "report.json") })))).toContain("报告路径落在存盘目录内");
    expect(captureFailure(() => runSpeakerFix(deps(h, fullSpec(h.chapters), { apply: false, writeOverlay: true, overlayRoot: h.stagingRoot })))).toContain("覆盖件根落在待导入区之内");
  });

  // ---- rows=styleLead(1221 第五份规格) ----

  /** 把第 7 章库内分镜分片里的行按给定的改法改掉,整片写回夹具(真库里这一类行的样子由测试自己摆)。 */
  function restyleFixture(h: Harness, edit: (rows: Row[]) => void): void {
    const name = registeredOf(readManifest(h), "chapter-0007", "storyboards")[0]!;
    const parsed = JSON.parse(fs.readFileSync(path.join(h.store, name), "utf8")) as { state: { storyboards: Row[] }; version: number };
    edit(parsed.state.storyboards);
    writeFileRecursive(path.join(h.store, name), JSON.stringify(parsed));
  }
  const innerOnly: ChapterSpec = { n: 7, tableFixes: [], rows: "styleLead", styleRows: [{ index: 2, from: "中文画外配音" }] };

  it("rows=styleLead:只换点名行演绎说明的开头,只换分镜分片(角色表不换);读回只有那一行的 voiceStyle 变;重跑无事可做", () => {
    const h = harness([chapterFixture(7)]);
    // 第 2 行是内心独白(旁白声线),第 3 行是未注册说话人兜底的旁白(不是内心独白)
    restyleFixture(h, (rows) => {
      rows[1]!.voiceStyle = "中文画外配音，音量压低，语速放缓。";
      rows[2]!.voiceStyle = "中文角色对白，远远喊。";
    });
    const manifestBefore = readManifest(h);
    const beforeRows = shardItems(h, registeredOf(manifestBefore, "chapter-0007", "storyboards")[0]!, "storyboards") as Row[];
    const before = contentFingerprint(h.store);
    const planned = runSpeakerFix(deps(h, [innerOnly], { apply: false }));
    expect(planned.plan.pairs.map((pair) => pair.domain)).toEqual(["storyboards"]);
    expect(planned.chapters[0]!.styleChanges).toEqual([{ index: 2, before: "中文画外配音，音量压低，语速放缓。", after: "中文旁白配音，音量压低，语速放缓。" }]);
    expect(contentFingerprint(h.store)).toBe(before);

    const report = runSpeakerFix(deps(h, [innerOnly]));
    expect(report.writePhase).toBe("verified");
    expect(report.applied?.written).toHaveLength(1);
    const manifestAfter = readManifest(h);
    expect(registeredOf(manifestAfter, "chapter-0007", "entity-extractions")).toEqual(registeredOf(manifestBefore, "chapter-0007", "entity-extractions"));
    // 读回的行 = 修前的行只改第 2 行的 voiceStyle(逐键相等:别的行、别的键、行序都没动)
    const rows = shardItems(h, registeredOf(manifestAfter, "chapter-0007", "storyboards")[0]!, "storyboards") as Row[];
    expect(rows).toEqual(beforeRows.map((row) => (row.index === 2 ? { ...row, voiceStyle: "中文旁白配音，音量压低，语速放缓。" } : row)));
    expect(report.chapters[0]!.tableTouched).toBe(false);
    const again = runSpeakerFix(deps(h, [innerOnly]));
    expect(again.plan.pairs).toEqual([]);
    expect(countStoreJsonFiles(h.store)).toBe(manifestAfter.shards.length);
  });

  it("rows=styleLead:规格过期(点名的行写前有了产出 / 命中规则的行规格没点名)或行本来就过不了校验:拒,存盘不动", () => {
    const drift = harness([chapterFixture(7)]);
    restyleFixture(drift, (rows) => {
      rows[1]!.voiceStyle = "中文画外配音，低。";
      rows[1]!.mediaRef = { kind: "image", url: "project-file://x" };
    });
    const driftBefore = contentFingerprint(drift.store);
    expect(captureFailure(() => runSpeakerFix(deps(drift, [innerOnly])))).toContain("不满足命中规则");
    expect(contentFingerprint(drift.store)).toBe(driftBefore);

    const stale = harness([chapterFixture(7, { lines: ["鲁械（咬牙）：破铜烂铁。", "晏燎（OS、沉）：归宗海归来。", "晏燎（内心）：又是此声。", "路人甲（喊）：让让。"] })]);
    restyleFixture(stale, (rows) => {
      rows[1]!.voiceStyle = "中文画外配音，音量压低。";
      rows[2]!.voiceStyle = "中文角色对白，气声。";
    });
    const staleBefore = contentFingerprint(stale.store);
    expect(captureFailure(() => runSpeakerFix(deps(stale, [innerOnly])))).toContain("规格却没点名");
    expect(contentFingerprint(stale.store)).toBe(staleBefore);

    const broken = harness([chapterFixture(7)]);
    restyleFixture(broken, (rows) => {
      rows[1]!.voiceStyle = "中文画外配音，低。";
      // 第 3 行:未注册说话人归旁白却没有兜底标记,应用校验本来就不过
      rows[2]!.speechSpeakerFallback = undefined;
    });
    const brokenBefore = contentFingerprint(broken.store);
    // 口播校验不读 voiceStyle:这条报错说的是这一章现有的行本来就不合格,与换演绎说明无关
    expect(captureFailure(() => runSpeakerFix(deps(broken, [innerOnly])))).toContain("本来就不合格,与换演绎说明无关");
    expect(contentFingerprint(broken.store)).toBe(brokenBefore);
  });

  it("rows=styleLead 且没有角色表改动:角色表不写也不核完整性(库里原有的别名与别人的名字相撞,不该挡住只换演绎说明的章);别的行带产出也不挡", () => {
    const h = harness([chapterFixture(7, { storeCharacters: [{ characterId: "char_luxie", name: "鲁械", aliases: ["鬼修"] }, ghost], rowsCharacters: [luxie] })]);
    restyleFixture(h, (rows) => {
      rows[1]!.voiceStyle = "中文画外配音，低。";
      rows[2]!.mediaRef = { kind: "image" };
    });
    const entityBefore = registeredOf(readManifest(h), "chapter-0007", "entity-extractions");
    const report = runSpeakerFix(deps(h, [innerOnly]));
    expect(report.writePhase).toBe("verified");
    expect(report.chapters[0]!.tableTouched).toBe(false);
    expect(registeredOf(readManifest(h), "chapter-0007", "entity-extractions")).toEqual(entityBefore);
    const rows = shardItems(h, registeredOf(readManifest(h), "chapter-0007", "storyboards")[0]!, "storyboards") as Row[];
    expect(rows[2]!.mediaRef).toEqual({ kind: "image" });
    expect(rows[1]!.voiceStyle).toBe("中文旁白配音，低。");
  });

  it("rows=styleLead 配角色表改动:同批换角色表与分镜两片;行只换演绎说明开头,说话人编号不重算", () => {
    const h = harness([chapterFixture(7)]);
    restyleFixture(h, (rows) => {
      rows[1]!.voiceStyle = "中文画外配音，音量压低，语速放缓。";
    });
    // 补的是本章行里没有的说话人:不让任何现有行的解析结果变化
    const spec: ChapterSpec = { n: 7, tableFixes: [{ kind: "append", characterId: "char-chapter-0007-5", name: "掌柜", aliases: [] }], rows: "styleLead", styleRows: [{ index: 2, from: "中文画外配音" }] };
    const report = runSpeakerFix(deps(h, [spec]));
    expect(report.writePhase).toBe("verified");
    expect(report.plan.pairs.map((pair) => pair.domain).sort()).toEqual(["entity-extractions", "storyboards"]);
    expect(report.chapters[0]!.tableTouched).toBe(true);
    expect(report.chapters[0]!.styleChanges).toHaveLength(1);
    const manifestAfter = readManifest(h);
    const table = shardItems(h, registeredOf(manifestAfter, "chapter-0007", "entity-extractions")[0]!, "entityExtractions")[0] as { characters: Character[] };
    expect(table.characters.map((character) => character.name)).toContain("掌柜");
    const rows = shardItems(h, registeredOf(manifestAfter, "chapter-0007", "storyboards")[0]!, "storyboards") as Row[];
    expect(rows[1]!.voiceStyle).toBe("中文旁白配音，音量压低，语速放缓。");
    expect(rows.map((row) => row.speakerId)).toEqual(["narrator", "narrator", "narrator"]);
  });

  it("rows=styleLead 配会改变现有行解析结果的角色表改动:加了别名之后原来兜底成旁白的行对不上了,拒(这种章该用 recomputeStore)", () => {
    const h = harness([chapterFixture(7)]);
    restyleFixture(h, (rows) => {
      rows[1]!.voiceStyle = "中文画外配音，低。";
    });
    const before = contentFingerprint(h.store);
    const spec: ChapterSpec = { n: 7, tableFixes: [{ kind: "alias", characterId: "char_luxie", add: ["鲁械"] }], rows: "styleLead", styleRows: [{ index: 2, from: "中文画外配音" }] };
    expect(captureFailure(() => runSpeakerFix(deps(h, [spec])))).toContain("是本批的角色表改动让行对不上了");
    expect(contentFingerprint(h.store)).toBe(before);
  });

  it("规格记了清单指纹(manifestSha256):写之前核,对不上就拒、存盘不动;对得上通过;写完重跑(清单已换)仍按无事可做处理", () => {
    const h = harness([chapterFixture(7)]);
    restyleFixture(h, (rows) => {
      rows[1]!.voiceStyle = "中文画外配音，音量压低，语速放缓。";
    });
    const manifestSha = (): string => createHash("sha256").update(fs.readFileSync(h.manifestPath)).digest("hex");
    const chapters: ChapterSpec[] = [{ n: 7, tableFixes: [], rows: "styleLead", styleRows: [{ index: 2, from: "中文画外配音" }] }];
    const good = parseFixSpec({ manifestSha256: manifestSha(), chapters });
    const wrong = parseFixSpec({ manifestSha256: "0".repeat(64), chapters });
    const before = contentFingerprint(h.store);
    expect(captureFailure(() => runSpeakerFix(deps(h, [innerOnly], { spec: wrong })))).toContain("规格记的清单指纹");
    expect(contentFingerprint(h.store)).toBe(before);

    const report = runSpeakerFix(deps(h, [innerOnly], { spec: good }));
    expect(report.writePhase).toBe("verified");
    // 写完清单已换(sha 不是 good 记的那个):同一份规格再跑是幂等重跑,只报无事可做,不拒
    const again = runSpeakerFix(deps(h, [innerOnly], { spec: good }));
    expect(again.plan.pairs).toEqual([]);
    expect(again.applied).toBeUndefined();
  });

  it("rows=keep 配 note 改动:只换角色表分片(分镜分片片名与字节不变);读回的角色表只差那一条的备注;行上带产出也不挡(行不动);重跑无事可做", () => {
    const process = "第 7 章补的说话人条目:标签「鲁械」等 1 段台词,原按未注册说话人兜底成旁白";
    const noted: Character = { characterId: "char_luxie", name: "鲁械", aliases: [], note: process };
    const h = harness([chapterFixture(7, { storeCharacters: [noted], stagingCharacters: [noted] })]);
    // 给第 1 镜添一处产出(原地改写这片;这一类章不碰分镜分片,有产出不该挡)
    const rowsName = registeredOf(readManifest(h), "chapter-0007", "storyboards")[0]!;
    const rowsShard = JSON.parse(fs.readFileSync(path.join(h.store, rowsName), "utf8")) as { state: { storyboards: Row[] } };
    rowsShard.state.storyboards[0]!.mediaRef = { kind: "image", url: "project-file://x" };
    fs.writeFileSync(inScratch(path.join(h.store, rowsName)), JSON.stringify(rowsShard));
    const spec: ChapterSpec = { n: 7, tableFixes: [{ kind: "note", characterId: "char_luxie", from: process, to: "鲁械（咬牙）：破铜烂铁。" }], rows: "keep" };
    const manifestBefore = readManifest(h);
    const tableBefore = shardItems(h, registeredOf(manifestBefore, "chapter-0007", "entity-extractions")[0]!, "entityExtractions") as EntityTable[];
    const rowsBytes = fs.readFileSync(path.join(h.store, rowsName));
    const before = contentFingerprint(h.store);
    const planned = runSpeakerFix(deps(h, [spec], { apply: false }));
    expect(planned.plan.pairs.map((pair) => pair.domain)).toEqual(["entity-extractions"]);
    expect(contentFingerprint(h.store)).toBe(before);

    const report = runSpeakerFix(deps(h, [spec]));
    expect(report.writePhase).toBe("verified");
    expect(report.chapters[0]!.tableChanges).toEqual([`改 鲁械(char_luxie) 的备注:「${process.slice(0, 16)}…」→「鲁械（咬牙）：破铜烂铁。」`]);
    expect(report.chapters[0]!.auditAfter).toEqual([]);
    const manifestAfter = readManifest(h);
    expect(registeredOf(manifestAfter, "chapter-0007", "storyboards")).toEqual([rowsName]);
    expect(fs.readFileSync(path.join(h.store, rowsName))).toEqual(rowsBytes);
    const tableAfter = shardItems(h, registeredOf(manifestAfter, "chapter-0007", "entity-extractions")[0]!, "entityExtractions") as EntityTable[];
    expect(tableAfter).toEqual([{ ...tableBefore[0], characters: [{ ...noted, note: "鲁械（咬牙）：破铜烂铁。" }] }]);
    const again = runSpeakerFix(deps(h, [spec]));
    expect(again.plan.pairs).toEqual([]);
    expect(countStoreJsonFiles(h.store)).toBe(manifestAfter.shards.length);

    // 规格过期:规格写的旧备注与库里现在的对不上,拒,存盘不动
    const stale = harness([chapterFixture(7, { storeCharacters: [noted], stagingCharacters: [noted] })]);
    const staleBefore = contentFingerprint(stale.store);
    const staleSpec: ChapterSpec = { n: 7, tableFixes: [{ kind: "note", characterId: "char_luxie", from: "别的备注", to: "新备注" }], rows: "keep" };
    expect(captureFailure(() => runSpeakerFix(deps(stale, [staleSpec])))).toContain("备注现在不是规格写的那一句");
    expect(contentFingerprint(stale.store)).toBe(staleBefore);
  });

  it("rows=keep 配两条 note:一条已做过、另一条过期 → 整批拒,存盘不动(不因前一条记了「已做过」就放行)", () => {
    const process = "第 7 章补的说话人条目:标签「鲁械」等 1 段台词,原按未注册说话人兜底成旁白";
    const done: Character = { characterId: "char_luxie", name: "鲁械", aliases: [], note: "鲁械（咬牙）：破铜烂铁。" };
    const pending: Character = { characterId: "char_wu", name: "巫千面", aliases: [], note: "别的备注" };
    const h = harness([chapterFixture(7, { storeCharacters: [done, pending], stagingCharacters: [done, pending] })]);
    const before = contentFingerprint(h.store);
    const spec: ChapterSpec = { n: 7, tableFixes: [
      { kind: "note", characterId: "char_luxie", from: process, to: "鲁械（咬牙）：破铜烂铁。" },
      { kind: "note", characterId: "char_wu", from: process, to: "巫千面（低）：来了。" },
    ], rows: "keep" };
    expect(captureFailure(() => runSpeakerFix(deps(h, [spec])))).toContain("巫千面(char_wu) 的备注现在不是规格写的那一句(「别的备注」)");
    expect(contentFingerprint(h.store)).toBe(before);
  });

  it("rows=keep 配 drop + rename(第八份规格的形状):整表读回少了那条残片、另一条改了名;只换角色表分片;重跑无事可做", () => {
    const broken: Character = { characterId: "char_luxie", name: "鲁械）", aliases: [], note: "第7章人物行/台词出场" };
    const junk: Character = { characterId: "char-chapter-0007-9", name: "画外）", aliases: [], note: "第7章人物行/台词出场" };
    const h = harness([chapterFixture(7, { lines: ["旁白：夜色压下来。"], storeCharacters: [broken, junk], stagingCharacters: [broken, junk] })]);
    const manifestBefore = readManifest(h);
    const rowsName = registeredOf(manifestBefore, "chapter-0007", "storyboards")[0]!;
    const rowsBytes = fs.readFileSync(path.join(h.store, rowsName));
    const spec: ChapterSpec = { n: 7, tableFixes: [
      { kind: "rename", characterId: "char_luxie", from: "鲁械）", to: "鲁械" },
      { kind: "drop", characterId: "char-chapter-0007-9", from: "画外）" },
    ], rows: "keep" };
    const report = runSpeakerFix(deps(h, [spec]));
    expect(report.writePhase).toBe("verified");
    expect(report.chapters[0]!.tableChanges).toEqual(["改名 char_luxie:「鲁械）」→「鲁械」", "删 画外）(char-chapter-0007-9)"]);
    expect(report.chapters[0]!.auditAfter).toEqual([]);
    const manifestAfter = readManifest(h);
    expect(manifestAfter.shards).toHaveLength(manifestBefore.shards.length);
    expect(fs.readFileSync(path.join(h.store, rowsName)).equals(rowsBytes)).toBe(true);
    const tableAfter = shardItems(h, registeredOf(manifestAfter, "chapter-0007", "entity-extractions")[0]!, "entityExtractions") as EntityTable[];
    expect((tableAfter[0]!.characters as Character[]).map((person) => person.name)).toEqual(["鲁械"]);
    const again = runSpeakerFix(deps(h, [spec]));
    expect(again.plan.pairs).toEqual([]);
  });

  it("rows=keep 配 aliasEdit(场景别名整修):只换角色表分片,场景别名按规格改,行一字不动;重跑无事可做", () => {
    const h = harness([chapterFixture(7, { lines: ["鲁械（咬牙）：破铜烂铁。"] })]);
    const entName = registeredOf(readManifest(h), "chapter-0007", "entity-extractions")[0]!;
    const entShard = JSON.parse(fs.readFileSync(path.join(h.store, entName), "utf8")) as { state: { entityExtractions: Array<{ scenes: Array<{ sceneId: string }> }> } };
    const sceneId = entShard.state.entityExtractions[0]!.scenes[0]!.sceneId;
    entShard.state.entityExtractions[0]!.scenes[0]!.aliases = ["货仓（第一", "二日）"];
    fs.writeFileSync(inScratch(path.join(h.store, entName)), JSON.stringify(entShard));
    const rowsName = registeredOf(readManifest(h), "chapter-0007", "storyboards")[0]!;
    const rowsBytes = fs.readFileSync(path.join(h.store, rowsName));
    // 改成残片再修回去时加一个正当别名:修后的内容要与原片不同(内容寻址,改回原样会撞现有片名)
    const spec: ChapterSpec = { n: 7, tableFixes: [{ kind: "aliasEdit", list: "scenes", entityId: sceneId, remove: ["货仓（第一", "二日）"], add: ["货仓（第一日、第二日）"] }], rows: "keep" };
    const report = runSpeakerFix(deps(h, [spec]));
    expect(report.writePhase).toBe("verified");
    expect(report.chapters[0]!.tableChanges).toEqual([`别名整整 ${sceneId}(scenes):去「货仓（第一、二日）」,加「货仓（第一日、第二日）」`]);
    const entAfter = registeredOf(readManifest(h), "chapter-0007", "entity-extractions")[0]!;
    expect(entAfter).not.toBe(entName);
    expect((shardItems(h, entAfter, "entityExtractions") as EntityTable[])[0]!.scenes).toEqual([{ sceneId, name: "货仓地下工坊", note: "", aliases: ["货仓（第一日、第二日）"] }]);
    expect(fs.readFileSync(path.join(h.store, rowsName)).equals(rowsBytes)).toBe(true);
    expect(runSpeakerFix(deps(h, [spec])).plan.pairs).toEqual([]);
  });

  it("drop 的条目还被本章分镜行的 assetIds 引着:拒(修前找得到、修后找不到的实体编号),存盘不动;修前就悬空的编号不算新添的", () => {
    const junk: Character = { characterId: "char-chapter-0007-9", name: "画外）", aliases: [], note: "第7章人物行/台词出场" };
    const h = harness([chapterFixture(7, { lines: ["旁白：夜色压下来。"], storeCharacters: [junk], stagingCharacters: [junk] })]);
    const rowsName = registeredOf(readManifest(h), "chapter-0007", "storyboards")[0]!;
    const rowsShard = JSON.parse(fs.readFileSync(path.join(h.store, rowsName), "utf8")) as { state: { storyboards: Row[] } };
    rowsShard.state.storyboards[0]!.assetIds = ["char-chapter-0007-9", "char-old"]; // char-old 修前就悬空
    fs.writeFileSync(inScratch(path.join(h.store, rowsName)), JSON.stringify(rowsShard));
    const spec: ChapterSpec = { n: 7, tableFixes: [{ kind: "drop", characterId: "char-chapter-0007-9", from: "画外）" }], rows: "keep" };
    const before = contentFingerprint(h.store);
    const message = captureFailure(() => runSpeakerFix(deps(h, [spec])));
    expect(message).toContain("1 个实体编号在表里找不到了(修前找得到):char-chapter-0007-9——");
    expect(contentFingerprint(h.store)).toBe(before);
  });

  it("drop 的条目在本章分镜里有台词指向它:拒,报的是「有台词的条目不删」,不再叫人改用 recomputeStore;存盘不动", () => {
    const junk: Character = { characterId: "char-chapter-0007-9", name: "画外）", aliases: [], note: "第7章人物行/台词出场" };
    const h = harness([chapterFixture(7, { lines: ["旁白：夜色压下来。"], storeCharacters: [junk], stagingCharacters: [junk] })]);
    const rowsName = registeredOf(readManifest(h), "chapter-0007", "storyboards")[0]!;
    const rowsShard = JSON.parse(fs.readFileSync(path.join(h.store, rowsName), "utf8")) as { state: { storyboards: Row[] } };
    rowsShard.state.storyboards[0]!.speakerId = "character:char-chapter-0007-9";
    rowsShard.state.storyboards[0]!.speechUtterances = [{ speaker: "画外）", speakerId: "character:char-chapter-0007-9", text: "来了。" }];
    fs.writeFileSync(inScratch(path.join(h.store, rowsName)), JSON.stringify(rowsShard));
    const spec: ChapterSpec = { n: 7, tableFixes: [{ kind: "drop", characterId: "char-chapter-0007-9", from: "画外）" }], rows: "keep" };
    const before = contentFingerprint(h.store);
    const message = captureFailure(() => runSpeakerFix(deps(h, [spec])));
    expect(message).toContain("char-chapter-0007-9 在本章分镜里有台词指向它");
    expect(message).not.toContain("rows 设为 recomputeStore");
    expect(contentFingerprint(h.store)).toBe(before);
  });

  it("rows=keep 配 note 改动,这一章现有的行本来就不合格:拒;报的是「现有的行本来就不合格、与本次改动无关」,不再叫人改用 recomputeStore;存盘不动", () => {
    const process = "第 7 章补的说话人条目:标签「鲁械」等 1 段台词,原按未注册说话人兜底成旁白";
    const noted: Character = { characterId: "char_luxie", name: "鲁械", aliases: [], note: process };
    const h = harness([chapterFixture(7, { storeCharacters: [noted], stagingCharacters: [noted] })]);
    // 把第 1 镜的说话人换成角色表里没有的编号:修前就过不了
    const rowsName = registeredOf(readManifest(h), "chapter-0007", "storyboards")[0]!;
    const rowsShard = JSON.parse(fs.readFileSync(path.join(h.store, rowsName), "utf8")) as { state: { storyboards: Row[] } };
    rowsShard.state.storyboards[0]!.speakerId = "character:char-new";
    rowsShard.state.storyboards[0]!.speechUtterances = [{ speaker: "新人（喊）", speakerId: "character:char-new", text: "来了。" }];
    fs.writeFileSync(inScratch(path.join(h.store, rowsName)), JSON.stringify(rowsShard));
    const before = contentFingerprint(h.store);
    const spec: ChapterSpec = { n: 7, tableFixes: [{ kind: "note", characterId: "char_luxie", from: process, to: "鲁械（咬牙）：破铜烂铁。" }], rows: "keep" };
    const message = captureFailure(() => runSpeakerFix(deps(h, [spec])));
    expect(message).toContain("角色身份清单没变");
    expect(message).toContain("现有的行本来就不合格,与本次改动无关");
    expect(message).not.toContain("rows 设为 recomputeStore");
    expect(contentFingerprint(h.store)).toBe(before);
  });

  /** 第 7 章弄成试制章的样子:角色表两条(一条流程话备注、一条存根备注);分镜行一片之外再登记两片,第 1 镜的说话人换成角色表里没有的编号(修前就过不了校验)。 */
  const NOTE_ONLY_PROCESS = "第 7 章补的说话人条目:标签「鲁械」等 1 段台词,原按未注册说话人兜底成旁白";
  const NOTE_ONLY_SPEC: ChapterSpec = { n: 7, tableFixes: [
    { kind: "note", characterId: "char_luxie", from: NOTE_ONLY_PROCESS, to: "鲁械（咬牙）" },
    { kind: "clearNote", characterId: "char-chapter-0007-9", from: "第681章人物行/台词出场" },
  ], rows: "noteOnly" };
  function trialLikeChapter(): { h: Harness; allRows: string[]; rowsBytes: Map<string, Buffer> } {
    const stub: Character = { characterId: "char-chapter-0007-9", name: "两追尸犬", aliases: [], note: "第681章人物行/台词出场" };
    const noted: Character = { characterId: "char_luxie", name: "鲁械", aliases: [], note: NOTE_ONLY_PROCESS };
    const h = harness([chapterFixture(7, { lines: ["鲁械（咬牙）：破铜烂铁。", "旁白：夜色压下来。", "鲁械（低声）：走。"], storeCharacters: [noted, stub], stagingCharacters: [noted, stub] })]);
    const manifest = readManifest(h);
    const rowsNames = registeredOf(manifest, "chapter-0007", "storyboards");
    const rowsShard = JSON.parse(fs.readFileSync(path.join(h.store, rowsNames[0]!), "utf8")) as { state: { storyboards: Row[] } };
    rowsShard.state.storyboards[0]!.speakerId = "character:char-new";
    rowsShard.state.storyboards[0]!.speechUtterances = [{ speaker: "新人（喊）", speakerId: "character:char-new", text: "来了。" }];
    fs.writeFileSync(inScratch(path.join(h.store, rowsNames[0]!)), JSON.stringify(rowsShard));
    const extra = ["chapters/chapter-0007/storyboards-002-aaaaaaaa.json", "chapters/chapter-0007/storyboards-003-bbbbbbbb.json"];
    for (const name of extra) writeFileRecursive(path.join(h.store, name), JSON.stringify({ state: { storyboards: [] }, version: 11 }));
    manifest.shards = [...manifest.shards.filter((name) => !extra.includes(name)), ...extra];
    fs.writeFileSync(inScratch(h.manifestPath), JSON.stringify(manifest, null, 2));
    const allRows = [...rowsNames, ...extra];
    return { h, allRows, rowsBytes: new Map(allRows.map((name) => [name, fs.readFileSync(path.join(h.store, name))])) };
  }

  it("rows=noteOnly(只改备注):分镜分片不止一片、行本来就不合格的章照样只换角色表这一片——不读行、不跑校验;分镜分片名与字节不变;重跑无事可做", () => {
    const { h, allRows, rowsBytes } = trialLikeChapter();
    const spec = NOTE_ONLY_SPEC;
    const process = NOTE_ONLY_PROCESS;
    // 同一份改动按 rows=keep 走:分镜分片不是恰好 1 片,拒,存盘不动
    const before = contentFingerprint(h.store);
    expect(captureFailure(() => runSpeakerFix(deps(h, [{ ...spec, rows: "keep" }])))).toContain("分镜分片不是恰好 1 片(实际 3)");
    expect(contentFingerprint(h.store)).toBe(before);
    const report = runSpeakerFix(deps(h, [spec]));
    expect(report.writePhase).toBe("verified");
    expect(report.plan.pairs.map((pair) => `${pair.chapter}:${pair.domain}`)).toEqual(["chapter-0007:entity-extractions"]);
    expect(report.chapters[0]!.rowsAction).toBe("noteOnly");
    expect(report.chapters[0]!.untouchedRowsShards).toEqual(allRows);
    expect(report.chapters[0]!.rowsShardOld).toBeNull();
    expect(report.chapters[0]!.auditBefore).toEqual([]);
    expect(report.chapters[0]!.auditAfter).toEqual([]);
    expect(report.chapters[0]!.tableChanges).toEqual([`改 鲁械(char_luxie) 的备注:「${process.slice(0, 16)}…」→「鲁械（咬牙）」`, "清空 两追尸犬(char-chapter-0007-9) 的备注:「第681章人物行/台词出场」"]);
    // 分镜分片三片名字没换、不在换名对里、字节一个没动;角色表那一片换了,读回没有 note 键
    const after = readManifest(h);
    expect(registeredOf(after, "chapter-0007", "storyboards")).toEqual(allRows);
    for (const name of allRows) expect(fs.readFileSync(path.join(h.store, name)).equals(rowsBytes.get(name)!)).toBe(true);
    const entAfter = shardItems(h, registeredOf(after, "chapter-0007", "entity-extractions")[0]!, "entityExtractions")[0] as EntityTable;
    expect(entAfter.characters).toEqual([
      { characterId: "char_luxie", name: "鲁械", aliases: [], note: "鲁械（咬牙）" },
      { characterId: "char-chapter-0007-9", name: "两追尸犬", aliases: [] },
    ]);
    expect(runSpeakerFix(deps(h, [spec])).plan.pairs).toEqual([]);
  });

  it("rows=noteOnly 的章被直接喂进动身份的改动(绕过规格解析那一道):拒,报「动了角色身份清单」,存盘一个字节不动", () => {
    const { h, allRows, rowsBytes } = trialLikeChapter();
    const spec: ChapterSpec = { ...NOTE_ONLY_SPEC, tableFixes: [...NOTE_ONLY_SPEC.tableFixes, { kind: "alias", characterId: "char_luxie", add: ["新人"] }] };
    const before = contentFingerprint(h.store);
    const message = captureFailure(() => runSpeakerFix(deps(h, [spec])));
    expect(message).toContain("动了角色身份清单(编号、名字、别名),拒绝");
    expect(contentFingerprint(h.store)).toBe(before);
    for (const name of allRows) expect(fs.readFileSync(path.join(h.store, name)).equals(rowsBytes.get(name)!)).toBe(true);
  });

  it("rows=noteOnly 配 listNote(场景/道具改备注):试制章照样只换实体表这一片——场景与道具的备注按规格写,角色表不动;分镜分片名与字节不变;重跑无事可做", () => {
    const { h, allRows, rowsBytes } = trialLikeChapter();
    const spec: ChapterSpec = { n: 7, tableFixes: [
      { kind: "listNote", list: "scenes", entityId: "scene-chapter-0007-1", from: "", to: "货仓深处的地下工坊，油灯昏黄、四壁挂满铁器" },
      { kind: "listNote", list: "props", entityId: "prop_knife", from: "", to: "鲁械的短刀，刀柄缠麻绳" },
    ], rows: "noteOnly" };
    const charactersBefore = shardItems(h, registeredOf(readManifest(h), "chapter-0007", "entity-extractions")[0]!, "entityExtractions")[0] as EntityTable;
    const report = runSpeakerFix(deps(h, [spec]));
    expect(report.writePhase).toBe("verified");
    expect(report.plan.pairs.map((pair) => `${pair.chapter}:${pair.domain}`)).toEqual(["chapter-0007:entity-extractions"]);
    expect(report.chapters[0]!.rowsAction).toBe("noteOnly");
    expect(report.chapters[0]!.untouchedRowsShards).toEqual(allRows);
    expect(report.chapters[0]!.tableChanges).toEqual([
      "改 scene-chapter-0007-1(scenes) 的备注:原无备注→「货仓深处的地下工坊，油灯昏黄、四壁挂满铁器」",
      "改 prop_knife(props) 的备注:原无备注→「鲁械的短刀，刀柄缠麻绳」",
    ]);
    const after = readManifest(h);
    expect(registeredOf(after, "chapter-0007", "storyboards")).toEqual(allRows);
    for (const name of allRows) expect(fs.readFileSync(path.join(h.store, name)).equals(rowsBytes.get(name)!)).toBe(true);
    const entAfter = shardItems(h, registeredOf(after, "chapter-0007", "entity-extractions")[0]!, "entityExtractions")[0] as EntityTable;
    expect(entAfter.characters).toEqual(charactersBefore.characters);
    expect((entAfter.scenes as { note: string }[])[0]!.note).toBe("货仓深处的地下工坊，油灯昏黄、四壁挂满铁器");
    expect((entAfter.props as { note: string }[])[0]!.note).toBe("鲁械的短刀，刀柄缠麻绳");
    expect(runSpeakerFix(deps(h, [spec])).plan.pairs).toEqual([]);
  });

  it("rows=noteOnly 的章,角色表里修前就有别名撞名:照样只改备注;同一份改动按 rows=keep 走,被那处撞名拦下", () => {
    const process = "第 1 章补的说话人条目:标签「铁山」等 1 段台词,原按未注册说话人兜底成旁白";
    const armed: Character = { characterId: "char-armed", name: "断臂散修", aliases: ["铁山"] };
    const tieShan: Character = { characterId: "char-tieshan", name: "铁山", aliases: [], note: process };
    const h = harness([chapterFixture(7, { lines: ["铁山（沙哑）：凝血草要不要。"], storeCharacters: [armed, tieShan], stagingCharacters: [armed, tieShan] })]);
    const spec: ChapterSpec = { n: 7, tableFixes: [{ kind: "note", characterId: "char-tieshan", from: process, to: "铁山（沙哑）" }], rows: "noteOnly" };
    const before = contentFingerprint(h.store);
    expect(captureFailure(() => runSpeakerFix(deps(h, [{ ...spec, rows: "keep" }])))).toContain("「铁山」既是 断臂散修 的别名、又是别人的名字");
    expect(contentFingerprint(h.store)).toBe(before);
    const report = runSpeakerFix(deps(h, [spec]));
    expect(report.writePhase).toBe("verified");
    expect(report.chapters[0]!.tableChanges).toEqual([`改 铁山(char-tieshan) 的备注:「${process.slice(0, 16)}…」→「铁山（沙哑）」`]);
  });

  it("rows=styleLead 配角色表改动:按行比集合归因——修前就不合格的行还在、另修好一行时,报「现有行本来就不合格」而不是「角色表改动所致」", () => {
    const h = harness([chapterFixture(7, { lines: ["鲁械（咬牙）：破铜烂铁。", "晏燎（OS、沉）：归宗海归来。", "路人甲（喊）：让让。", "新人（喊）：来了。"] })]);
    restyleFixture(h, (rows) => {
      rows[1]!.voiceStyle = "中文画外配音，低。";
      rows[2]!.speechSpeakerFallback = undefined; // 路人甲:兜底成旁白却没有兜底标记,修前就过不了
      rows[3]!.speakerId = "character:char-new"; // 新人:编号不在角色表,修前也过不了
      rows[3]!.speechUtterances = [{ speaker: "新人（喊）", speakerId: "character:char-new", text: "来了。" }];
    });
    const spec: ChapterSpec = { n: 7, tableFixes: [{ kind: "append", characterId: "char-new", name: "新人", aliases: [] }], rows: "styleLead", styleRows: [{ index: 2, from: "中文画外配音" }] };
    const message = captureFailure(() => runSpeakerFix(deps(h, [spec])));
    expect(message).toContain("修前 2 条");
    expect(message).toContain("没有新增");
    expect(message).toContain("本来就不合格,与换演绎说明无关");
    expect(message).not.toContain("是本批的角色表改动让行对不上了");
  });

  it("rows=styleLead 配角色表改动:修好一行又弄坏一行(条数不变)也按行比集合——报角色表改动所致,并点名新增的那一行", () => {
    const h = harness([chapterFixture(7, { lines: ["鲁械（咬牙）：破铜烂铁。", "晏燎（OS、沉）：归宗海归来。", "路人甲（喊）：让让。", "新人（喊）：来了。"] })]);
    restyleFixture(h, (rows) => {
      rows[1]!.voiceStyle = "中文画外配音，低。";
      rows[3]!.speakerId = "character:char-new"; // 修前不过;补上条目后变过
      rows[3]!.speechUtterances = [{ speaker: "新人（喊）", speakerId: "character:char-new", text: "来了。" }];
    });
    // 补上新人(修好第 4 行);再给鲁械加别名,让第 1 行(原本兜底成旁白)对不上
    const spec: ChapterSpec = { n: 7, tableFixes: [{ kind: "append", characterId: "char-new", name: "新人", aliases: [] }, { kind: "alias", characterId: "char_luxie", add: ["鲁械"] }], rows: "styleLead", styleRows: [{ index: 2, from: "中文画外配音" }] };
    const message = captureFailure(() => runSpeakerFix(deps(h, [spec])));
    expect(message).toContain("修前 1 条");
    expect(message).toContain("是修前没报错、修后新增的(第 sb-chapter-0007-001 行)");
    expect(message).toContain("是本批的角色表改动让行对不上了");
  });
});

// ---------- 文件头「被信号打断 / 被强杀」一节,与它描述的现场对得上 ----------

const campaignDir = path.dirname(fileURLToPath(import.meta.url));

/** 库文件头(文件开头那一段块注释)。 */
function libHeader(): string {
  const source = fs.readFileSync(path.join(campaignDir, "three_artifacts_speaker_fix_1220.lib.ts"), "utf8");
  return source.slice(0, source.indexOf("*/"));
}

describe("文件头「被信号打断 / 被强杀」与强杀现场", () => {
  const four = () => harness([chapterFixture(6), chapterFixture(7), chapterFixture(9), chapterFixture(12)]);
  const registeredMissing = (h: Harness): string[] => readManifest(h).shards.filter((name) => !fs.existsSync(path.join(h.store, name)));

  it("库文件头有这一节,写的是本工具自己的现场与办法(入口的文件头说它在这里)", () => {
    const entryHead = fs.readFileSync(path.join(campaignDir, "three_artifacts_speaker_fix_1220.ts"), "utf8").split("\n").slice(0, 8).join("\n");
    expect(entryHead).toContain("被信号打断的现场与恢复办法,都在 three_artifacts_speaker_fix_1220.lib.ts 的文件头");
    const header = libHeader();
    const start = header.indexOf("被信号打断 / 被强杀");
    expect(start).toBeGreaterThan(0);
    const section = header.slice(start);
    // 留下的东西与每一步办法都要点名到报告字段与路径,照着做才找得到东西。
    for (const text of [
      "Command failed: ps", "writePhase=aborted",
      "three-artifacts-ingest.lock", "writePhase=planned", "plan.newShards", ".tmp-ingest-", "plan.pairs[].retire", "plan.trashDir",
      "不能照搬主导入器", "无事可做", "排它锁被占", "store_snapshot_guard.py audit", "speakerfix_verify_1220.py", "speakerfix_real_1220.sh",
    ]) {
      expect(section, `文件头缺:${text}`).toContain(text);
    }
    // 办法的次序:先看清单换上没有;没换上 → 重跑;已换上 → 不能照搬主导入器,按 plan.pairs[].retire 收旧片。
    expect(section.indexOf("plan.newShards 里的名字是否都已登记")).toBeLessThan(section.indexOf("重跑同一份规格即可"));
    expect(section.indexOf("重跑同一份规格即可")).toBeLessThan(section.indexOf("不能照搬主导入器"));
    expect(section.indexOf("不能照搬主导入器")).toBeLessThan(section.indexOf("plan.pairs[].retire"));
  });

  it("被强杀时报告停在哪:开写之前落盘的那份(writePhase=planned)里已经有这一批的分片名与回收夹位置", () => {
    const h = four();
    let atFirstShard: FixReport | null = null;
    runSpeakerFix(deps(h, fullSpec(h.chapters), {
      checkAppRunning: () => {
        // 第二次查在驾 = 写第一片之前:此刻盘上的报告就是被强杀时会留下的那一份。
        if (atFirstShard === null) atFirstShard = fs.existsSync(h.reportPath) ? reportOf(h) : null;
        return [];
      },
    }));
    expect(atFirstShard).not.toBeNull();
    expect(atFirstShard!.writePhase).toBe("planned");
    expect(atFirstShard!.applied).toBeUndefined();
    expect(atFirstShard!.plan.pairs).toHaveLength(5);
    expect(atFirstShard!.plan.newShards).toHaveLength(5);
    for (const pair of atFirstShard!.plan.pairs) expect(pair.retire).toMatch(/^chapters\/chapter-\d{4}\/(entity-extractions|storyboards)-\d{3}-[0-9a-f]+\.json$/);
    expect(atFirstShard!.plan.trashDir).toContain(path.join("backups", "store", "shard-trash"));
    expect(atFirstShard!.plan).toEqual(reportOf(h).plan);
  });

  it("强杀在换清单之后、挪旧片之前:登记的件都在;重跑只报无事可做、不会去收;按文件头的办法把 plan.pairs[].retire 挪进 plan.trashDir 之后登记数 = 盘上数,且与一次正常跑完逐字节相同", () => {
    const h = four();
    // 钩子正好在「清单换上之后、挪旧片之前」这一刻把流程掐断:盘上留下与强杀相同的现场(锁与报告的收尾不同,那两样另见上面的测试)。
    expect(captureFailure(() => runSpeakerFix(deps(h, fullSpec(h.chapters), { afterManifestSwap: () => { throw new Error("在这一刻被杀"); } })))).toContain("在这一刻被杀");
    const killed = reportOf(h);
    // 现场 B:清单登记的是新片名,新片都在;退役的旧片还在存盘里,成了未登记件;回收夹还没建。
    expect(registeredMissing(h)).toEqual([]);
    expect(killed.plan.pairs.every((pair) => readManifest(h).shards.includes(pair.add))).toBe(true);
    expect(countStoreJsonFiles(h.store)).toBe(readManifest(h).shards.length + killed.plan.pairs.length);
    for (const pair of killed.plan.pairs) {
      expect(fs.existsSync(path.join(h.store, pair.retire))).toBe(true);
      expect(readManifest(h).shards).not.toContain(pair.retire);
    }
    expect(fs.existsSync(killed.plan.trashDir)).toBe(false);
    // 重跑同一份规格:无事可做、换名 0 对,存盘一个字节不动——旧片不会被收走。
    const stranded = contentFingerprint(h.store);
    const again = runSpeakerFix(deps(h, fullSpec(h.chapters)));
    expect(again.plan.pairs).toEqual([]);
    expect(again.applied).toBeUndefined();
    expect(contentFingerprint(h.store)).toBe(stranded);
    // 对照:同一份存盘正常跑完一遍,看它的旧片落在哪(回收夹在存盘之外、<项目目录>/backups/store/shard-trash/ 下)。
    const control = four();
    const controlReport = runSpeakerFix(deps(control, fullSpec(control.chapters)));
    expect(controlReport.writePhase).toBe("verified");
    expect(path.relative(h.projectDir, killed.plan.trashDir)).toBe(path.relative(control.projectDir, controlReport.plan.trashDir));
    expect(path.relative(h.projectDir, killed.plan.trashDir).startsWith(path.join("backups", "store", "shard-trash"))).toBe(true);
    expect(killed.plan.trashDir.startsWith(`${h.store}${path.sep}`)).toBe(false);
    // 按文件头的办法:旧片名取被掐断那一次报告的 plan.pairs[].retire,还在存盘里的挪进它的 plan.trashDir(保留 chapters/… 相对路径)。
    for (const pair of killed.plan.pairs) {
      const from = path.join(h.store, pair.retire);
      if (!fs.existsSync(from)) continue;
      const to = path.join(killed.plan.trashDir, pair.retire);
      fs.mkdirSync(inScratch(path.dirname(to)), { recursive: true });
      fs.renameSync(inScratch(from), inScratch(to));
    }
    expect(countStoreJsonFiles(h.store)).toBe(readManifest(h).shards.length);
    expect(registeredMissing(h)).toEqual([]);
    for (const pair of killed.plan.pairs) expect(fs.existsSync(path.join(killed.plan.trashDir, pair.retire))).toBe(true);
    // 收完的存盘与正常跑完的存盘逐字节相同。
    expect(contentFingerprint(h.store)).toBe(contentFingerprint(control.store));
  });

  it("查在驾的探针自己抛错(信号打在子进程 ps 上就是这一种):开写之前 = 存盘不动、不落报告;清单换上之前 = 新写的片撤掉、存盘回到写前、报告 aborted、锁放掉", () => {
    const h = four();
    const before = contentFingerprint(h.store);
    const boom = (): string[] => { throw new Error("Command failed: ps -axo pid=,command="); };
    expect(captureFailure(() => runSpeakerFix(deps(h, fullSpec(h.chapters), { checkAppRunning: boom })))).toContain("Command failed: ps");
    expect(contentFingerprint(h.store)).toBe(before);
    expect(fs.existsSync(h.reportPath)).toBe(false);
    expect(fs.existsSync(ingestLockDir(h.projectDir))).toBe(false);
    // 第二次查在驾 = 写第一片之前(还没写);第三次 = 换清单之前(5 片都写了)。
    for (const [call, written] of [[2, 0], [3, 5]] as const) {
      const probe = fakeChecker((n) => (n === call ? boom() : []));
      expect(captureFailure(() => runSpeakerFix(deps(h, fullSpec(h.chapters), { checkAppRunning: probe.check })))).toContain("Command failed: ps");
      const report = reportOf(h);
      expect(report.writePhase).toBe("aborted");
      expect(report.applied?.written).toHaveLength(written);
      expect(report.applied?.rolledBack).toHaveLength(written);
      expect(contentFingerprint(h.store)).toBe(before);
      expect(fs.existsSync(ingestLockDir(h.projectDir))).toBe(false);
    }
  });
});
