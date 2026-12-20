/**
 * 三件套受控导入器(1129)的测试——只测抽出来的库 three_artifacts_ingest_1129.lib.ts。
 *
 * 纪律:
 *   - 不读、不写真存盘(/Users/zhengbingjin/Project/IP/MA/store/studio-workflow):所有夹具建在系统临时目录,
 *     每个写入口都过 inScratch() 一道。
 *   - 不导入命令行入口 three_artifacts_ingest_1129.ts(它一加载就跑 main)。入口里只剩读环境变量、调应用的
 *     路径解析和落盘;那部分在克隆存盘上的演练里实跑验证,不在这里测。
 *   - 在驾、写盘故障都用注入的假函数制造;分片的切分与命名用应用自己的规划器(真函数)。
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isSafeShardFileName, planStudioWorkflowShards } from "@/lib/storage/studio-workflow-shards";

import {
  APP_PROCESS_EXCLUDE_WORDS,
  MAX_CHAPTERS_PER_BATCH,
  acquireIngestLock,
  chapterIdOf,
  checkPlannedShards,
  checkSnapshotInPlace,
  checkStoreDir,
  findAppProcesses,
  ingestLockDir,
  ingestLockHolderName,
  IngestLockHeldError,
  inspectPlannedTargets,
  keepManifestBackup,
  makeAppRunningChecker,
  manifestUnchanged,
  mergeManifestAddOnly,
  normalizeChapterList,
  reconcileIngestReports,
  reportPathInsideStore,
  resolveIsRealProject,
  rollbackCreatedShards,
  runIngest,
  verifySnapshotMeta,
  volOf,
  writeAtomicSync,
  type AtomicWriteIo,
  type IngestDeps,
  type Manifest,
  type PlannedFile,
  type Report,
  type Row,
  type WorkItem,
} from "./three_artifacts_ingest_1129.lib";

// ---------- 夹具:系统临时目录、指纹、章数据 ----------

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ingest-1129-test-${prefix}-`));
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
  fs.writeFileSync(file, content);
}

/**
 * 目录树指纹。hash 连 mtime 一起算(重写一遍同内容也会变);contentHash 只算路径与内容
 * (测试自己改写过某个文件、再还原内容时用它比「除那个文件外没有别的变化」)。
 */
function fingerprint(root: string): { hash: string; contentHash: string; entries: number } {
  const contentLines: string[] = [];
  const lines: string[] = [];
  const walk = (dir: string): void => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full);
      if (entry.isDirectory()) {
        contentLines.push(`d ${rel}`);
        lines.push(`d ${rel}`);
        walk(full);
      } else if (entry.isSymbolicLink()) {
        const line = `l ${rel} -> ${fs.readlinkSync(full)}`;
        contentLines.push(line);
        lines.push(line);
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

interface Staged {
  n: number;
  drama: string;
  directorPlan: string;
  sbt: string;
  rows: Row[];
}

/** 一章 staging 数据。条目 id 与 rows[0].sourceScript.entryId 按导入器文件头写的规则造,测试自己拼,不借库函数。 */
function stagedChapter(n: number, shotCount = 2, salt = ""): Staged {
  const id = `chapter-${String(n).padStart(4, "0")}`;
  const ts = 1794822000000 + n * 1000;
  const rows: Row[] = Array.from({ length: shotCount }, (_, i) => ({
    sourceId: id,
    revision: 1,
    id: `sb-${id}-${String(i + 1).padStart(3, "0")}`,
    episodeId: id,
    index: i + 1,
    duration: 3.5 + i,
    prompt: `第${n}章第${i + 1}镜${salt}`,
    ...(i === 0 ? { sourceScript: { entryId: `work-${ts}-ep${n}v1` } } : {}),
  }));
  return {
    n,
    drama: `# 第${n}章 剧本\n${salt}\n`,
    directorPlan: `# 第${n}章 导演计划\n${salt}\n`,
    sbt: `# 第${n}章 分镜表\n${salt}\n`,
    rows,
  };
}

function stagingChapterDir(stagingRoot: string, n: number): string {
  // 测试用的章号都在卷四(≤1723),卷目录名写死,不借 volOf——映射错了测试不能跟着错。
  return path.join(stagingRoot, "vol4_batch", "ch", `chapter-${String(n).padStart(4, "0")}`);
}

function writeStaging(root: string, chapters: Staged[]): string {
  const stagingRoot = path.join(inScratch(root), "three-artifacts");
  for (const chapter of chapters) {
    const dir = stagingChapterDir(stagingRoot, chapter.n);
    writeFileRecursive(path.join(dir, "drama.md"), chapter.drama);
    writeFileRecursive(path.join(dir, "directorPlan.md"), chapter.directorPlan);
    writeFileRecursive(path.join(dir, "sbt.md"), chapter.sbt);
    writeFileRecursive(path.join(dir, "rows.json"), JSON.stringify(chapter.rows, null, 1));
  }
  return stagingRoot;
}

/** 按导入器文件头的数据模型拼一章的三条 agentWorkData(测试自己拼,不借库函数)。 */
function expectedWorkItems(chapter: Staged): WorkItem[] {
  const n = chapter.n;
  const id = `chapter-${String(n).padStart(4, "0")}`;
  const ts = 1794822000000 + n * 1000;
  return [
    { id: `work-${ts}-ep${n}v1`, key: "scriptDraft", episodeId: id, data: chapter.drama, sourceId: id, revision: 1, createdAt: ts, updatedAt: ts },
    { id: `work-${ts + 600}-ep${n}dp1`, key: "directorPlan", episodeId: id, data: chapter.directorPlan, sourceId: id, revision: 1, createdAt: ts + 600, updatedAt: ts + 600 },
    { id: `work-${ts + 1200}-ep${n}sbt1`, key: "storyboardTable", episodeId: id, data: chapter.sbt, sourceId: id, revision: 1, createdAt: ts + 1200, updatedAt: ts + 1200 },
  ];
}

function planWithAppPlanner(awd: WorkItem[], rows: Row[]): PlannedFile[] {
  return planStudioWorkflowShards(JSON.stringify({ state: { agentWorkData: awd, storyboards: rows }, version: 11 }), { emitChapterIndex: true })
    .files.map((file) => ({ name: file.name, content: file.content }));
}

interface Harness {
  root: string;
  projectDir: string;
  store: string;
  manifestPath: string;
  manifestBytes: Buffer;
  staging: string;
  reportPath: string;
  chapters: Staged[];
}

/** 一个克隆形状的项目目录(<夹>/projects/_p/<假 ID>/store/studio-workflow),已在库的是第 1500 章。 */
function harness(chapters: Staged[] = [stagedChapter(1558), stagedChapter(1559)]): Harness {
  const root = scratch("case");
  const existing = stagedChapter(1500, 3, "已在库");
  const staging = writeStaging(root, [existing, ...chapters]);
  const projectDir = path.join(root, "projects", "_p", "rehearsal-test");
  const store = path.join(projectDir, "store", "studio-workflow");
  const existingNames: string[] = [];
  for (const file of planWithAppPlanner(expectedWorkItems(existing), existing.rows)) {
    writeFileRecursive(path.join(store, file.name), file.content);
    existingNames.push(file.name);
  }
  const manifest: Manifest = {
    layout: "studio-workflow-shards-v1",
    version: 11,
    shards: ["materials-aaaaaaaa.json", ...existingNames],
    chapterIndex: [{ id: "chapter-1500", title: "已在库的章" }],
    activeChapterId: "chapter-1500",
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2), "utf8");
  writeFileRecursive(path.join(store, "manifest.json"), manifestBytes);
  writeFileRecursive(path.join(store, "materials-aaaaaaaa.json"), "{}");
  return { root, projectDir, store, manifestPath: path.join(store, "manifest.json"), manifestBytes, staging, reportPath: path.join(root, "reports", "report.json"), chapters };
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

const planShards: IngestDeps["planShards"] = (awd, rows) => planWithAppPlanner(awd, rows);

function deps(h: Harness, overrides: Partial<IngestDeps> = {}): IngestDeps {
  return {
    projectDir: h.projectDir,
    projectId: "rehearsal-test",
    targetDir: h.store,
    isRealProject: false,
    stagingRoot: h.staging,
    requestedRaw: h.chapters.map((chapter) => chapter.n),
    batchLabel: "测试批",
    apply: true,
    fullReadCheck: false,
    reportPath: h.reportPath,
    snapshotRoot: path.join(h.root, "snapshot-root"),
    checkAppRunning: () => [],
    planShards,
    isSafeShardName: isSafeShardFileName,
    log: () => {},
    now: () => new Date("2026-12-20T01:02:03Z"),
    ...overrides,
  };
}

function readReport(h: Harness): Report {
  return JSON.parse(fs.readFileSync(h.reportPath, "utf8")) as Report;
}

function readManifest(h: Harness): Manifest {
  return JSON.parse(fs.readFileSync(h.manifestPath, "utf8")) as Manifest;
}

/** 假的在驾探针:第 N 次调用返回什么由脚本给;记下每次调用时的现场。 */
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

function readWholeState(h: Harness): { agentWorkData: WorkItem[]; storyboards: Row[] } {
  const agentWorkData: WorkItem[] = [];
  const storyboards: Row[] = [];
  for (const name of readManifest(h).shards) {
    const parsed = JSON.parse(fs.readFileSync(path.join(h.store, name), "utf8")) as { state?: Record<string, unknown> };
    if (Array.isArray(parsed.state?.agentWorkData)) agentWorkData.push(...(parsed.state.agentWorkData as WorkItem[]));
    if (Array.isArray(parsed.state?.storyboards)) storyboards.push(...(parsed.state.storyboards as Row[]));
  }
  return { agentWorkData, storyboards };
}

const APP_HIT = ["  501 /Applications/漫影工作室.app/Contents/MacOS/漫影工作室"];
const lockPath = (h: Harness): string => ingestLockDir(h.projectDir);
/** 写前清单留底与锁都在这里(存盘之外,应用的清孤儿扫不到)。 */
const backupsDir = (h: Harness): string => path.join(h.projectDir, "backups", "store");

/**
 * 从「另一个批次」的角度试取一次锁(1220 评审意见 5):流程走到这里时锁必须还握在导入器手里,所以应当取不到。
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

/** 把夹具弄成「上一次写到一半断了」的样子:先完整写一遍,再把清单还原,新片留在盘上(未登记)。返回残件名与内容。 */
function leaveResidue(h: Harness): Map<string, string> {
  const first = runIngest(deps(h, { batchLabel: "上一次" }));
  fs.writeFileSync(h.manifestPath, h.manifestBytes);
  return new Map(first.plan.newShards.map((name) => [name, fs.readFileSync(path.join(h.store, name), "utf8")]));
}

/** 抓 runIngest 抛出的错误消息(不抛就返回空串)。 */
function captureFailure(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }
  return "";
}

// ---------- I2 在驾判法 ----------

const PS_LINES = {
  packaged: "  501 /Applications/漫影工作室.app/Contents/MacOS/漫影工作室",
  packagedHelper: "  512 /Applications/漫影工作室.app/Contents/MacOS/漫影工作室 --type=gpu-process --use-angle=metal",
  oldName: "  600 /Applications/MYStudio.app/Contents/MacOS/MYStudio",
  devMain: " 7001 /Users/u/proj/apps/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron .",
  devPnpm: " 7002 /Users/u/proj/node_modules/.pnpm/electron@33.4.11/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron . --no-sandbox",
  devHelper: " 7010 /Users/u/proj/apps/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron --type=renderer",
  devUpper: " 7020 /Users/u/proj/node_modules/Electron/Dist/Electron.app/Contents/MacOS/Electron .",
  unrelated: "  801 /Applications/Safari.app/Contents/MacOS/Safari",
  otherBundledElectron: "  900 /Applications/Some Other App.app/Contents/MacOS/Some Other App",
  zshWrap: "1200 zsh -c 'tail -f /Applications/漫影工作室.app/Contents/MacOS/nohup.out'",
  bashWrap: "1300 bash -c 'tail -f /Applications/漫影工作室.app/Contents/MacOS/nohup.out'",
  psWrap: ' 1700 sh -c "ps -axo pid=,command= > /tmp/x; echo MYStudio.app/Contents/MacOS"',
  pgrep: "1400 pgrep -fl 漫影工作室.app/Contents/MacOS",
  grep: "1500 grep MYStudio.app/Contents/MacOS",
  grepDev: "1501 grep electron/dist/Electron.app/Contents/MacOS/Electron",
  psSelf: "1600 ps -axo pid=,command=",
  shellSnapshotOnly:
    "/bin/zsh -lc . '/Users/u/.zcode/cli/exec/shell-snapshots/snapshot-zsh-1797703078937-lay17l.sh'; echo /Applications/漫影工作室.app/Contents/MacOS/漫影工作室",
  // 1220 本机 ps 实录的外壳行形态:命令是 /bin/zsh -c(「zsh」前是斜杠不是空格,靠 shell-snapshots 这个词才排得掉),
  // 命令文本里带着检索用的路径。
  zcodeWrapper:
    "12495 /bin/zsh -c . '/Users/zhengbingjin/.zcode/cli/exec/shell-snapshots/snapshot-zsh-1797703078937-lay17l.sh' 2>/dev/null || true\\012. '/Users/zhengbingjin/.zcode/cli/exec/bash-startup/sess_x/embedded-se.sh'; ps -axo pid=,command= | grep -E 'Electron.app/Contents/MacOS|MYStudio.app/Contents/MacOS'",
};

function psText(lines: string[]): string {
  return `${lines.join("\n")}\n`;
}

describe("I2 在驾判法 findAppProcesses(纯函数)", () => {
  it("装机版实例(漫影工作室.app)与它的子进程都算在驾", () => {
    expect(findAppProcesses(psText([PS_LINES.unrelated, PS_LINES.packaged]))).toEqual([PS_LINES.packaged.trim()]);
    expect(findAppProcesses(psText([PS_LINES.packagedHelper]))).toEqual([PS_LINES.packagedHelper.trim()]);
  });

  it("旧名包(MYStudio.app)算在驾", () => {
    expect(findAppProcesses(psText([PS_LINES.oldName]))).toEqual([PS_LINES.oldName.trim()]);
  });

  it.each([
    ["开发主进程", PS_LINES.devMain],
    ["pnpm 布局", PS_LINES.devPnpm],
    ["开发实例的渲染子进程", PS_LINES.devHelper],
    ["大小写变体", PS_LINES.devUpper],
  ])("开发实例算在驾:%s", (_label, line) => {
    expect(findAppProcesses(psText([line]))).toEqual([line.trim()]);
  });

  it("无关进程、别的 Electron 打包应用、空输出都不算在驾", () => {
    expect(findAppProcesses(psText([PS_LINES.unrelated, PS_LINES.otherBundledElectron]))).toEqual([]);
    expect(findAppProcesses("")).toEqual([]);
  });

  it.each([
    [" zsh -c", PS_LINES.zshWrap],
    [" bash -c", PS_LINES.bashWrap],
    ["ps -axo", PS_LINES.psWrap],
    ["pgrep", PS_LINES.pgrep],
    ["shell-snapshots", PS_LINES.shellSnapshotOnly],
    ["grep ", PS_LINES.grep],
  ])("排除词 %j 所在的检索/包装行不算在驾", (word, line) => {
    expect(line.toLowerCase()).toContain(word);
    expect(findAppProcesses(psText([line]))).toEqual([]);
  });

  it("检索开发实例路径的 grep 行也不算在驾", () => {
    expect(findAppProcesses(psText([PS_LINES.grepDev]))).toEqual([]);
  });

  it("本机实录的 zcode 外壳行(命令文本里带路径、带 shell-snapshots)不算在驾", () => {
    expect(findAppProcesses(psText([PS_LINES.zcodeWrapper, PS_LINES.psSelf]))).toEqual([]);
  });

  it("排除词表与 store_snapshot_guard.py 的 app_running 逐词相同(两份判法不许再漂移)", () => {
    const guardSource = fs.readFileSync(fileURLToPath(new URL("../store_snapshot_guard.py", import.meta.url)), "utf8");
    const tuple = /if any\(word in low for word in \(([^)]*)\)\):/.exec(guardSource);
    expect(tuple).not.toBeNull();
    const guardWords = Array.from(tuple![1]!.matchAll(/"([^"]*)"/g)).map((match) => match[1]);
    expect(guardWords.length).toBeGreaterThanOrEqual(6);
    expect(APP_PROCESS_EXCLUDE_WORDS).toEqual(guardWords);
  });

  it("守卫判为在驾的行,本判法一定也判为在驾(只许多拦,不许漏拦)", () => {
    const guardWords = [" zsh -c", " bash -c", "ps -axo", "pgrep", "shell-snapshots", "grep "];
    const guardMarks = ["漫影工作室.app/Contents/MacOS", "MYStudio.app/Contents/MacOS"];
    const lines = Object.values(PS_LINES).concat([
      "  11 /x/MYStudio.app/Contents/MacOS/MYStudio Helper (GPU)",
      "  13 rg -n 漫影工作室.app/Contents/MacOS apps/",
      `  14 /Applications/漫影工作室.app/Contents/MacOS/漫影工作室 ${"y".repeat(300)}`,
    ]);
    // 守卫 app_running 的判法原样照搬(store_snapshot_guard.py:75-81)
    const guardHits = lines
      .filter((line) => guardMarks.some((mark) => line.includes(mark)))
      .filter((line) => !guardWords.some((word) => line.toLowerCase().includes(word)))
      .map((line) => line.trim().slice(0, 140));
    expect(guardHits.length).toBeGreaterThanOrEqual(5);
    const ours = findAppProcesses(psText(lines));
    for (const hit of guardHits) expect(ours).toContain(hit);
  });

  it("超长行截到 140 字符,结果只留一行", () => {
    const long = `  501 /Applications/漫影工作室.app/Contents/MacOS/漫影工作室 ${"x".repeat(300)}`;
    const hits = findAppProcesses(psText([long]));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toHaveLength(140);
  });
});

describe("I2 makeAppRunningChecker(入口用的在驾探针)", () => {
  it("每次调用都重新跑一次 ps 并交给纯函数过滤(不缓存)", () => {
    let runs = 0;
    let text = psText([PS_LINES.unrelated]);
    const check = makeAppRunningChecker(() => {
      runs += 1;
      return text;
    });
    expect(check()).toEqual([]);
    text = psText([PS_LINES.devMain]);
    expect(check()).toEqual([PS_LINES.devMain.trim()]);
    expect(runs).toBe(2);
  });
});

// ---------- I5 章号列表 ----------

describe("I5 章号列表归一 normalizeChapterList", () => {
  it("去重并升序", () => {
    expect(normalizeChapterList([1559, 1558, 1559, 1558, 1560])).toEqual([1558, 1559, 1560]);
  });

  it.each([
    ["不是数组(单个数)", 1558],
    ["不是数组(对象)", { gap: [1558] }],
    ["元素不是数字(字符串)", [1558, "1559"]],
    ["元素不是数字(null)", [1558, null]],
    ["零", [0]],
    ["负数", [-3]],
    ["小数", [1558.5]],
    ["NaN", [Number.NaN]],
    ["无限大", [Number.POSITIVE_INFINITY]],
  ])("拒绝:%s(%j)", (_label, raw) => {
    expect(() => normalizeChapterList(raw)).toThrow(/章号|数字数组/);
  });

  it("拒绝空列表", () => {
    expect(() => normalizeChapterList([])).toThrow(/为空/);
  });

  it(`去重后恰好 ${MAX_CHAPTERS_PER_BATCH} 章可以,多一章就拒绝并点名上限`, () => {
    expect(MAX_CHAPTERS_PER_BATCH).toBe(200);
    expect(normalizeChapterList(Array.from({ length: MAX_CHAPTERS_PER_BATCH }, (_, i) => 1500 + i))).toHaveLength(MAX_CHAPTERS_PER_BATCH);
    const tooMany = Array.from({ length: MAX_CHAPTERS_PER_BATCH + 1 }, (_, i) => 1500 + i);
    expect(() => normalizeChapterList(tooMany)).toThrow(/不得超过 200 章/);
  });

  it("上限按去重后的章数算:原始 250 项、只有 150 个不同章号可以过", () => {
    const raw = Array.from({ length: 250 }, (_, i) => 1500 + (i % 150));
    expect(normalizeChapterList(raw)).toHaveLength(150);
  });

  it("章号补足四位的规则:1–9999 左边补 0 到四位,超出四位的章号在校验阶段就拒绝", () => {
    expect(chapterIdOf(7)).toBe("chapter-0007");
    expect(chapterIdOf(1558)).toBe("chapter-1558");
    expect(chapterIdOf(9999)).toBe("chapter-9999");
    expect(normalizeChapterList([1, 9999])).toEqual([1, 9999]);
    expect(() => normalizeChapterList([10000])).toThrow(/1–9999/);
  });

  it("卷目录映射:卷四到卷十的分界与量产工位一致", () => {
    expect([volOf(1723), volOf(1724), volOf(2142), volOf(2143), volOf(2546), volOf(2547), volOf(2953), volOf(2954), volOf(3354), volOf(3355), volOf(3740), volOf(3741)]).toEqual([
      4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10,
    ]);
  });
});

// ---------- 只增并入 / 清单比对 / 规划产物核对 ----------

describe("只增并入 mergeManifestAddOnly", () => {
  const newNames = ["chapters/chapter-1558/agent-work-data-001-bbbb.json", "chapters/chapter-1558/storyboards-001-cccc.json"];

  it("新片名接在清单末尾,原有条目逐条不动,其余键原样保留", () => {
    const before: Manifest = {
      layout: "studio-workflow-shards-v1",
      version: 11,
      shards: ["core-1.json", "chapters/chapter-0001/agent-work-data-001-aaaa.json"],
      chapterIndex: [{ id: "chapter-0001" }],
      activeChapterId: "chapter-0001",
      futureKey: { a: 1 },
    };
    const merge = mergeManifestAddOnly(before, newNames);
    expect(merge.next.shards).toEqual([...before.shards, ...newNames]);
    expect(before.shards).toHaveLength(2);
    const back = JSON.parse(merge.rawNext) as Manifest;
    expect(back).toEqual(merge.next);
    const { shards: _backShards, ...restBack } = back;
    const { shards: _beforeShards, ...restBefore } = before;
    expect(restBack).toEqual(restBefore);
    expect([merge.othersUnchanged, merge.chapterIndexUnchanged, merge.activeChapterUnchanged, merge.versionUnchanged]).toEqual([true, true, true, true]);
  });

  it("新片名已在清单里就拒绝(同一片不许登记两次)", () => {
    const before: Manifest = { shards: ["core-1.json", newNames[0]!] };
    expect(() => mergeManifestAddOnly(before, newNames)).toThrow(/已在清单里/);
  });

  it("新片名自己有重复就拒绝", () => {
    expect(() => mergeManifestAddOnly({ shards: [] }, [newNames[0]!, newNames[0]!])).toThrow(/重复/);
  });

  it("清单没有 shards 数组就拒绝", () => {
    expect(() => mergeManifestAddOnly({} as Manifest, newNames)).toThrow(/shards/);
  });
});

describe("清单变更即拒 manifestUnchanged(逐字节)", () => {
  it("字节相同才算没变", () => {
    const bytes = Buffer.from('{\n  "shards": ["a.json"]\n}', "utf8");
    expect(manifestUnchanged(bytes, Buffer.from(bytes))).toBe(true);
  });

  it("只多一个空格或一个换行也算变了", () => {
    const bytes = Buffer.from('{\n  "shards": ["a.json"]\n}', "utf8");
    expect(manifestUnchanged(bytes, Buffer.from('{\n   "shards": ["a.json"]\n}', "utf8"))).toBe(false);
    expect(manifestUnchanged(bytes, Buffer.concat([bytes, Buffer.from("\n")]))).toBe(false);
  });

  it("解码成文本相同、字节不同也算变了(所以不能拿字符串比)", () => {
    const before = Buffer.from([0x7b, 0xff, 0x7d]);
    const now = Buffer.from([0x7b, 0xfe, 0x7d]);
    expect(before.toString("utf8")).toBe(now.toString("utf8"));
    expect(manifestUnchanged(before, now)).toBe(false);
  });
});

describe("保险 3 规划器产物核对 checkPlannedShards", () => {
  const legal: PlannedFile[] = [
    { name: "chapters/chapter-1558/agent-work-data-001-aaaa.json", content: JSON.stringify({ state: { agentWorkData: expectedWorkItems(stagedChapter(1558)) }, version: 11 }) },
    { name: "chapters/chapter-1558/storyboards-001-bbbb.json", content: JSON.stringify({ state: { storyboards: stagedChapter(1558).rows }, version: 11 }) },
  ];

  it("只落在本批章的两个域里、条目原样往返、不撞现有名,才算过", () => {
    const check = checkPlannedShards({ planned: legal, importChapters: ["chapter-1558"], existingNames: new Set(["core-1.json"]), isSafeShardName: isSafeShardFileName });
    expect(check.ok).toBe(true);
  });

  it("产物落到别的章目录就不过", () => {
    const check = checkPlannedShards({ planned: legal, importChapters: ["chapter-1559"], existingNames: new Set(), isSafeShardName: isSafeShardFileName });
    expect(check.ok).toBe(false);
  });

  it("撞上现有分片名就不过", () => {
    const check = checkPlannedShards({ planned: legal, importChapters: ["chapter-1558"], existingNames: new Set([legal[0]!.name]), isSafeShardName: isSafeShardFileName });
    expect(check.ok).toBe(false);
  });

  it("条目在往返里丢了就不过", () => {
    const lossy = legal.map((file, i) => (i === 0 ? { ...file, content: JSON.stringify({ state: { agentWorkData: [] }, version: 11 }) } : file));
    const check = checkPlannedShards({ planned: lossy, importChapters: ["chapter-1558"], existingNames: new Set(), isSafeShardName: isSafeShardFileName });
    expect(check.ok).toBe(false);
  });

  // ---- 1220:下面几条逐项钉住产物核对的各个条件(评审用突变发现它们原先没有用例钉住) ----

  it("产物名有重复就不过(同一片出现两次,并进去就是清单重复登记)", () => {
    const check = checkPlannedShards({ planned: [...legal, legal[1]!], importChapters: ["chapter-1558"], existingNames: new Set(), isSafeShardName: isSafeShardFileName });
    expect(check.ok).toBe(false);
    // 只有「名唯一」这一个条件不过,其余都过
    expect(check.reason).toMatch(/^产物域合法=true; 名唯一=false; 撞现有名=0\(/);
    expect(check.reason).toMatch(/每章两域齐=true$/);
  });

  it.each([
    ["两个域的分片都没有", []],
    ["只有 agent-work-data、没有 storyboards", [{ name: "chapters/chapter-1559/agent-work-data-001-cccc.json", content: JSON.stringify({ state: { agentWorkData: expectedWorkItems(stagedChapter(1559)) }, version: 11 }) }]],
  ])("本批有章没凑齐两个域的分片(%s)就不过", (_label, extraFor1559) => {
    const check = checkPlannedShards({ planned: [...legal, ...extraFor1559], importChapters: ["chapter-1558", "chapter-1559"], existingNames: new Set(), isSafeShardName: isSafeShardFileName });
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/^产物域合法=true; 名唯一=true; 撞现有名=0\(/);
    expect(check.reason).toMatch(/每章两域齐=false$/);
  });

  it("每个产物名都要过应用的 isSafeShardFileName:应用说哪一片不安全就不过(正则对得上也不行)", () => {
    const asked: string[] = [];
    const unsafe = legal[1]!.name;
    const check = checkPlannedShards({ planned: legal, importChapters: ["chapter-1558"], existingNames: new Set(), isSafeShardName: (name) => {
      asked.push(name);
      return name !== unsafe;
    } });
    expect(asked).toEqual(legal.map((file) => file.name));
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/^产物域合法=false; 名唯一=true; 撞现有名=0\(/);
  });
});

describe("同名核对 inspectPlannedTargets 按字节比(不是按解码后的文本)", () => {
  const name = "chapters/chapter-1558/storyboards-001-aaaa.json";

  it("盘上同名文件解码成文本相同、字节不同(坏字节被解码成 U+FFFD):算冲突,不复用、不覆盖", () => {
    const root = scratch("inspect");
    const targetDir = path.join(root, "studio-workflow");
    const onDisk = Buffer.concat([Buffer.from("a"), Buffer.from([0xff]), Buffer.from("b")]);
    writeFileRecursive(path.join(targetDir, name), onDisk);
    const decoded = onDisk.toString("utf8");
    // 前提:解码再编码回不到原字节
    expect(decoded).toBe("a\uFFFDb");
    expect(Buffer.from(decoded, "utf8").equals(onDisk)).toBe(false);
    const result = inspectPlannedTargets(targetDir, [{ name, content: decoded }]);
    expect(result.conflicts).toEqual([name]);
    expect([...result.reusable]).toEqual([]);
    // 盘上文件原样没动
    expect(fs.readFileSync(path.join(targetDir, name)).equals(onDisk)).toBe(true);
  });

  it("对照:字节相同才可复用;文本就不同当然算冲突;盘上没有同名文件的两样都不算", () => {
    const root = scratch("inspect");
    const targetDir = path.join(root, "studio-workflow");
    const exact = Buffer.from('{"state":{"storyboards":[\u2028]},"version":11}', "utf8");
    writeFileRecursive(path.join(targetDir, name), exact);
    const result = inspectPlannedTargets(targetDir, [
      { name, content: exact.toString("utf8") },
      { name: "chapters/chapter-1558/agent-work-data-001-bbbb.json", content: "别的" },
    ]);
    expect([...result.reusable]).toEqual([name]);
    expect(result.conflicts).toEqual([]);
    fs.writeFileSync(path.join(targetDir, name), `${exact.toString("utf8")} `);
    const clash = inspectPlannedTargets(targetDir, [{ name, content: exact.toString("utf8") }]);
    expect(clash.reusable.size).toBe(0);
    expect(clash.conflicts).toEqual([name]);
  });
});

// ---------- I1 真实路径 ----------

describe("I1 路径断言与真项目判定按 realpath", () => {
  it("存盘目录就是指定目录时通过", () => {
    const root = scratch("realpath");
    const dir = path.join(root, "store", "studio-workflow");
    fs.mkdirSync(dir, { recursive: true });
    expect(checkStoreDir({ targetDir: dir, expectedDir: dir }).ok).toBe(true);
  });

  it("写出来的两串路径不同、真实路径相同(应用解析经过了符号链接)算一致——按字符串比会误中止", () => {
    const root = scratch("realpath");
    const store = path.join(root, "proj", "store", "studio-workflow");
    fs.mkdirSync(store, { recursive: true });
    const link = path.join(root, "link-to-proj");
    fs.symlinkSync(path.join(root, "proj"), link);
    const targetDir = path.join(link, "store", "studio-workflow");
    expect(path.resolve(targetDir)).not.toBe(path.resolve(store));
    expect(checkStoreDir({ targetDir, expectedDir: store }).ok).toBe(true);
  });

  it("指定目录被换成通往别处的符号链接就中止,报错里给出存盘真正落在哪", () => {
    const root = scratch("realpath");
    const target = path.join(root, "app-resolved", "store", "studio-workflow");
    fs.mkdirSync(target, { recursive: true });
    const elsewhere = path.join(root, "elsewhere");
    fs.mkdirSync(elsewhere, { recursive: true });
    fs.mkdirSync(path.join(root, "proj", "store"), { recursive: true });
    fs.symlinkSync(elsewhere, path.join(root, "proj", "store", "studio-workflow"));
    const check = checkStoreDir({ targetDir: target, expectedDir: path.join(root, "proj", "store", "studio-workflow") });
    expect(check.ok).toBe(false);
    expect(fs.realpathSync(check.realExpected)).toBe(fs.realpathSync(elsewhere));
    expect(check.realTarget).toBe(fs.realpathSync(target));
    expect(check.reason).toContain(fs.realpathSync(target));
  });

  it("存盘目录或指定目录不存在就中止", () => {
    const root = scratch("realpath");
    const dir = path.join(root, "store", "studio-workflow");
    fs.mkdirSync(dir, { recursive: true });
    expect(checkStoreDir({ targetDir: path.join(root, "nope"), expectedDir: dir }).ok).toBe(false);
    expect(checkStoreDir({ targetDir: dir, expectedDir: path.join(root, "nope") }).ok).toBe(false);
  });

  it("真项目判定看存盘的真实路径:项目目录是通往真库的符号链接也算真项目", () => {
    const root = scratch("realpath");
    const realProject = path.join(root, "IP-MA");
    const realStore = path.join(realProject, "store", "studio-workflow");
    fs.mkdirSync(realStore, { recursive: true });
    const alias = path.join(root, "alias-to-real");
    fs.symlinkSync(realProject, alias);
    expect(path.resolve(alias) === path.resolve(realProject)).toBe(false);
    expect(resolveIsRealProject({ targetDir: path.join(alias, "store", "studio-workflow"), realProjectDir: realProject })).toBe(true);
  });

  it("真项目判定看存盘的真实路径:克隆夹里只有存盘是指向真库的符号链接,也算真项目(不许借道写真库)", () => {
    const root = scratch("realpath");
    const realProject = path.join(root, "IP-MA");
    const realStore = path.join(realProject, "store", "studio-workflow");
    fs.mkdirSync(realStore, { recursive: true });
    const cloneStore = path.join(root, "clone", "store");
    fs.mkdirSync(cloneStore, { recursive: true });
    fs.symlinkSync(realStore, path.join(cloneStore, "studio-workflow"));
    expect(resolveIsRealProject({ targetDir: path.join(cloneStore, "studio-workflow"), realProjectDir: realProject })).toBe(true);
  });

  it("自带存盘的克隆夹不算真项目;真库不存在时也不算", () => {
    const root = scratch("realpath");
    const realProject = path.join(root, "IP-MA");
    const realStore = path.join(realProject, "store", "studio-workflow");
    fs.mkdirSync(realStore, { recursive: true });
    const cloneStore = path.join(root, "clone", "store", "studio-workflow");
    fs.mkdirSync(cloneStore, { recursive: true });
    expect(resolveIsRealProject({ targetDir: cloneStore, realProjectDir: realProject })).toBe(false);
    expect(resolveIsRealProject({ targetDir: cloneStore, realProjectDir: path.join(root, "missing") })).toBe(false);
  });

  it("报告路径落在存盘目录内(含经符号链接、含尚不存在的子目录)就拒,落在 backups/store 下可以", () => {
    const root = scratch("realpath");
    const projectDir = path.join(root, "proj");
    const store = path.join(projectDir, "store", "studio-workflow");
    fs.mkdirSync(store, { recursive: true });
    const link = path.join(root, "link-to-store");
    fs.symlinkSync(store, link);
    expect(reportPathInsideStore({ reportPath: path.join(store, "report.json"), storeDir: store })).toBe(true);
    expect(reportPathInsideStore({ reportPath: path.join(store, "ingest", "report.json"), storeDir: store })).toBe(true);
    expect(reportPathInsideStore({ reportPath: path.join(link, "report.json"), storeDir: store })).toBe(true);
    expect(reportPathInsideStore({ reportPath: path.join(projectDir, "backups", "store", "ingest", "report.json"), storeDir: store })).toBe(false);
    expect(reportPathInsideStore({ reportPath: path.join(root, "reports", "report.json"), storeDir: store })).toBe(false);
  });
});

// ---------- W3 写前快照校验 ----------

describe("W3 快照说明校验 verifySnapshotMeta(纯函数)", () => {
  const current = "a".repeat(64);

  it("verified 为真且清单哈希相同才过", () => {
    expect(verifySnapshotMeta({ verified: true, manifestSha256: current }, current)).toEqual({ ok: true });
    expect(verifySnapshotMeta({ verified: true, manifestSha256: current.toUpperCase() }, current).ok).toBe(true);
  });

  it("verified 为假就拒", () => {
    const result = verifySnapshotMeta({ verified: false, manifestSha256: current }, current);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/verified/);
  });

  it("verified 不是布尔真(字符串、1、缺)也算没过校验,拒", () => {
    expect(verifySnapshotMeta({ verified: "true", manifestSha256: current }, current).ok).toBe(false);
    expect(verifySnapshotMeta({ verified: 1, manifestSha256: current }, current).ok).toBe(false);
    expect(verifySnapshotMeta({ manifestSha256: current }, current).ok).toBe(false);
  });

  it("清单哈希不符就拒,并把两个哈希都报出来", () => {
    const result = verifySnapshotMeta({ verified: true, manifestSha256: "b".repeat(64) }, current);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("b".repeat(64));
    expect(result.reason).toContain(current);
  });

  it("说明不是对象、没有哈希、哈希不是 64 位十六进制,都拒", () => {
    expect(verifySnapshotMeta(null, current).ok).toBe(false);
    expect(verifySnapshotMeta([], current).ok).toBe(false);
    expect(verifySnapshotMeta({ verified: true }, current).ok).toBe(false);
    expect(verifySnapshotMeta({ verified: true, manifestSha256: "abc" }, current).ok).toBe(false);
  });
});

describe("W3 写前快照在位 checkSnapshotInPlace", () => {
  const manifestBytes = Buffer.from('{\n  "shards": []\n}', "utf8");

  it("外接盘不在(快照根目录不存在)就拒", () => {
    const root = scratch("snap");
    const check = checkSnapshotInPlace({ snapshotRoot: path.join(root, "Volumes-没有这块盘"), manifestSha256: sha(manifestBytes) });
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/外接盘/);
  });

  it("快照根下没有快照目录就拒", () => {
    const root = scratch("snap");
    fs.mkdirSync(path.join(root, "快照"));
    const check = checkSnapshotInPlace({ snapshotRoot: path.join(root, "快照"), manifestSha256: sha(manifestBytes) });
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/没有快照/);
  });

  it("verified 为真、清单哈希等于现行清单、快照里确有那份清单,才过", () => {
    const root = scratch("snap");
    const snapshotRoot = makeSnapshotRoot(root, manifestBytes);
    const check = checkSnapshotInPlace({ snapshotRoot, manifestSha256: sha(manifestBytes) });
    expect(check).toMatchObject({ ok: true, reason: "", verified: true, snapshotManifestSha256: sha(manifestBytes), currentManifestSha256: sha(manifestBytes) });
    expect(check.snapshotDir).toContain("20261220-010203-test-label");
  });

  it("快照的 verified 为假就拒", () => {
    const root = scratch("snap");
    const snapshotRoot = makeSnapshotRoot(root, manifestBytes, { verified: false });
    const check = checkSnapshotInPlace({ snapshotRoot, manifestSha256: sha(manifestBytes) });
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/verified/);
  });

  it("快照的清单哈希与现行清单不符(快照过期)就拒", () => {
    const root = scratch("snap");
    const snapshotRoot = makeSnapshotRoot(root, manifestBytes);
    const current = Buffer.concat([manifestBytes, Buffer.from("\n")]);
    const check = checkSnapshotInPlace({ snapshotRoot, manifestSha256: sha(current) });
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/不同/);
    expect(check.snapshotManifestSha256).toBe(sha(manifestBytes));
    expect(check.currentManifestSha256).toBe(sha(current));
  });

  it("说明合格但快照里的清单不在、或与说明记的哈希不符,也拒", () => {
    const root = scratch("snap");
    const snapshotRoot = makeSnapshotRoot(root, manifestBytes);
    const snapshotManifest = path.join(snapshotRoot, "20261220-010203-test-label", "studio-workflow", "manifest.json");
    fs.writeFileSync(snapshotManifest, Buffer.concat([manifestBytes, Buffer.from(" ")]));
    expect(checkSnapshotInPlace({ snapshotRoot, manifestSha256: sha(manifestBytes) }).ok).toBe(false);
    fs.rmSync(snapshotManifest);
    const check = checkSnapshotInPlace({ snapshotRoot, manifestSha256: sha(manifestBytes) });
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/快照里的清单/);
  });

  it("说明读不了(不是 JSON)就拒", () => {
    const root = scratch("snap");
    const snapshotRoot = makeSnapshotRoot(root, manifestBytes);
    fs.writeFileSync(path.join(snapshotRoot, "20261220-010203-test-label", "_meta.json"), "{ 不是 json");
    const check = checkSnapshotInPlace({ snapshotRoot, manifestSha256: sha(manifestBytes) });
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/_meta\.json/);
  });

  it("只认现有那一份:多个快照取名字最靠后的,隐藏的中途件(.incomplete-*)不算", () => {
    const root = scratch("snap");
    const snapshotRoot = makeSnapshotRoot(root, manifestBytes);
    const stale = path.join(snapshotRoot, "20261130-111412-old");
    writeFileRecursive(path.join(stale, "_meta.json"), JSON.stringify({ verified: true, manifestSha256: "0".repeat(64) }));
    const hidden = path.join(snapshotRoot, ".incomplete-20261220-111111-中途件");
    writeFileRecursive(path.join(hidden, "_meta.json"), JSON.stringify({ verified: true, manifestSha256: "0".repeat(64) }));
    const check = checkSnapshotInPlace({ snapshotRoot, manifestSha256: sha(manifestBytes) });
    expect(check.ok).toBe(true);
    expect(path.basename(check.snapshotDir)).toBe("20261220-010203-test-label");
  });

  it("现有那份是没校验过的中途件就拒", () => {
    const root = scratch("snap");
    const snapshotRoot = makeSnapshotRoot(root, manifestBytes);
    const newer = path.join(snapshotRoot, "20261221-000000-newer");
    writeFileRecursive(path.join(newer, "_meta.json"), JSON.stringify({ verified: false, manifestSha256: sha(manifestBytes) }));
    const check = checkSnapshotInPlace({ snapshotRoot, manifestSha256: sha(manifestBytes) });
    expect(check.ok).toBe(false);
    expect(path.basename(check.snapshotDir)).toBe("20261221-000000-newer");
  });
});

// ---------- W2 排它锁 ----------

describe("W2 排它锁 acquireIngestLock", () => {
  it("取锁 = 在 <项目目录>/backups/store/ 下独占建锁目录,持有人文件名带批次标签", () => {
    const h = harness();
    const lock = acquireIngestLock({ projectDir: h.projectDir, batchLabel: "卷四80", pid: 424242, now: () => new Date("2026-12-20T01:02:03Z") });
    expect(lock.dir).toBe(path.join(h.projectDir, "backups", "store", "three-artifacts-ingest.lock"));
    expect(fs.statSync(lock.dir).isDirectory()).toBe(true);
    expect(path.basename(lock.holderFile)).toBe("held-by-卷四80-pid424242.json");
    expect(JSON.parse(fs.readFileSync(lock.holderFile, "utf8"))).toMatchObject({ batchLabel: "卷四80", pid: 424242, startedAt: "2026-12-20T01:02:03.000Z" });
    expect(lock.release()).toEqual({ ok: true, problems: [] });
  });

  it("批次标签里的路径字符会被换掉,不会写出锁目录之外;空标签记为 unlabeled", () => {
    expect(ingestLockHolderName("../../evil/批次 1", 7)).toBe("held-by-.._.._evil_批次_1-pid7.json");
    expect(ingestLockHolderName("", 7)).toBe("held-by-unlabeled-pid7.json");
  });

  it("锁已存在就拒:另一个批次来取,报出是被哪个批次、哪个进程占着", () => {
    const h = harness();
    const holder = acquireIngestLock({ projectDir: h.projectDir, batchLabel: "batch-A", pid: process.pid, now: () => new Date("2026-12-20T01:02:03Z") });
    let caught: unknown;
    try {
      acquireIngestLock({ projectDir: h.projectDir, batchLabel: "batch-B", pid: 424242 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(IngestLockHeldError);
    const message = (caught as Error).message;
    expect(message).toContain("batch-A");
    expect(message).toContain(String(process.pid));
    expect(message).toContain("仍在运行");
    expect(message).toContain("three-artifacts-ingest.lock");
    expect(fs.readdirSync(holder.dir)).toEqual([`held-by-batch-A-pid${process.pid}.json`]);
    expect(holder.release().ok).toBe(true);
  });

  it("锁名不随批次标签变:换一个批次标签再来,照样被同一把锁挡住", () => {
    const h = harness();
    const first = acquireIngestLock({ projectDir: h.projectDir, batchLabel: "same", pid: 424242 });
    expect(() => acquireIngestLock({ projectDir: h.projectDir, batchLabel: "same", pid: 424243 })).toThrow(IngestLockHeldError);
    expect(() => acquireIngestLock({ projectDir: h.projectDir, batchLabel: "another", pid: 424244 })).toThrow(IngestLockHeldError);
    expect(fs.readdirSync(first.dir)).toHaveLength(1);
    first.release();
  });

  it("持有人进程已不在(中断残留)时,报错里说明已结束并给出锁目录位置", () => {
    const h = harness();
    const stale = acquireIngestLock({ projectDir: h.projectDir, batchLabel: "stale-batch", pid: 99999999 });
    let message = "";
    try {
      acquireIngestLock({ projectDir: h.projectDir, batchLabel: "next", pid: 424242 });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("stale-batch");
    expect(message).toContain("已结束");
    expect(message).toContain(lockPath(h));
    stale.release();
  });

  it("锁路径上被人手工放了一个占位文件(演练第 6 步的做法)也拒,并带出占位内容,占位文件不动", () => {
    const h = harness();
    fs.mkdirSync(path.dirname(lockPath(h)), { recursive: true });
    fs.writeFileSync(lockPath(h), "手工占位:rehearsal-lock");
    let message = "";
    try {
      acquireIngestLock({ projectDir: h.projectDir, batchLabel: "batch-B", pid: 424242 });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("手工占位");
    expect(fs.readFileSync(lockPath(h), "utf8")).toBe("手工占位:rehearsal-lock");
  });

  it("只有锁目录、没有持有人文件(取锁中途断电)也拒", () => {
    const h = harness();
    fs.mkdirSync(lockPath(h), { recursive: true });
    let message = "";
    try {
      acquireIngestLock({ projectDir: h.projectDir, batchLabel: "batch-B", pid: 424242 });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("没有持有人文件");
    expect(message).toContain("中断残留");
  });

  it("释放后锁目录消失,下一次可以再取;项目里原有的 backups/store 不受影响", () => {
    const h = harness();
    const keep = path.join(h.projectDir, "backups", "store", "ingest-1129", "real-apply-vol4.json");
    writeFileRecursive(keep, "{}");
    const before = fingerprint(h.projectDir);
    const lock = acquireIngestLock({ projectDir: h.projectDir, batchLabel: "batch-A", pid: 424242 });
    expect(fingerprint(h.projectDir)).not.toEqual(before);
    expect(lock.release().ok).toBe(true);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(acquireIngestLock({ projectDir: h.projectDir, batchLabel: "batch-B", pid: 424242 }).release().ok).toBe(true);
  });

  it("克隆夹原本没有 backups/ 目录:释放后把它顺手建出来的空目录一并收走", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    acquireIngestLock({ projectDir: h.projectDir, batchLabel: "batch-A", pid: 424242 }).release();
    expect(fingerprint(h.projectDir)).toEqual(before);
  });

  it("释放只动自己的持有人文件和锁目录:别人放进锁目录的文件留着,并如实报告没释放干净", () => {
    const h = harness();
    const lock = acquireIngestLock({ projectDir: h.projectDir, batchLabel: "batch-A", pid: 424242 });
    const foreign = path.join(lock.dir, "别人的文件.txt");
    fs.writeFileSync(foreign, "别删我");
    const released = lock.release();
    expect(released.ok).toBe(false);
    expect(released.problems.join("\n")).toContain("没删掉");
    expect(fs.readFileSync(foreign, "utf8")).toBe("别删我");
    expect(fs.existsSync(lock.holderFile)).toBe(false);
  });
});

// ---------- I4 原子写与撤回 ----------

function recordingIo(calls: string[], failWrite = false): AtomicWriteIo {
  return {
    mkdirSync: (dir, options) => {
      calls.push("mkdir");
      return fs.mkdirSync(dir, options);
    },
    openSync: (file, flags) => {
      calls.push(`open:${path.basename(file)}`);
      return fs.openSync(file, flags);
    },
    writeFileSync: (file, data, encoding) => {
      calls.push("write");
      if (failWrite) throw new Error("模拟写盘中断");
      fs.writeFileSync(file, data, encoding);
    },
    fsyncSync: (fd) => {
      calls.push("fsync");
      fs.fsyncSync(fd);
    },
    closeSync: (fd) => {
      calls.push("close");
      fs.closeSync(fd);
    },
    renameSync: (from, to) => {
      calls.push(`rename:${path.basename(to)}`);
      fs.renameSync(from, to);
    },
    existsSync: (file) => fs.existsSync(file),
    rmSync: (file, options) => {
      calls.push("rm");
      fs.rmSync(file, options);
    },
  };
}

describe("I4 原子写 writeAtomicSync", () => {
  it("先写临时文件、fsync、再改名到位;临时文件不留", () => {
    const root = scratch("atomic");
    const target = path.join(root, "a", "b", "shard.json");
    const calls: string[] = [];
    writeAtomicSync(target, "内容", recordingIo(calls));
    expect(fs.readFileSync(target, "utf8")).toBe("内容");
    expect(calls.indexOf("write")).toBeLessThan(calls.indexOf("fsync"));
    expect(calls.indexOf("fsync")).toBeLessThan(calls.indexOf("rename:shard.json"));
    expect(calls[1]).toMatch(/^open:shard\.json\.tmp-ingest-\d+$/);
    expect(calls).not.toContain("rm");
    expect(fs.readdirSync(path.dirname(target))).toEqual(["shard.json"]);
  });

  it("缺省的 io(真 fs)也先 fsync 再改名", () => {
    const root = scratch("atomic");
    const target = path.join(root, "shard.json");
    writeAtomicSync(target, "内容");
    expect(fs.readFileSync(target, "utf8")).toBe("内容");
    expect(fs.readdirSync(root)).toEqual(["shard.json"]);
  });

  it("写临时文件时出错:目标文件保持原样,临时文件不留", () => {
    const root = scratch("atomic");
    const target = path.join(root, "shard.json");
    fs.writeFileSync(target, "旧内容");
    const calls: string[] = [];
    expect(() => writeAtomicSync(target, "新内容", recordingIo(calls, true))).toThrow(/模拟写盘中断/);
    expect(fs.readFileSync(target, "utf8")).toBe("旧内容");
    expect(calls).not.toContain("fsync");
    expect(calls).not.toContain("rename:shard.json");
    expect(fs.readdirSync(root)).toEqual(["shard.json"]);
  });
});

describe("I4 撤回本次新写的分片 rollbackCreatedShards", () => {
  it("只删点名的新文件和本次建的空章目录;没点名的文件、非空目录、越界的名字不动", () => {
    const root = scratch("rollback");
    const store = path.join(root, "studio-workflow");
    const chapterDir = path.join(store, "chapters", "chapter-1558");
    writeFileRecursive(path.join(chapterDir, "agent-work-data-001-aaaa.json"), "新片");
    writeFileRecursive(path.join(chapterDir, "storyboards-001-bbbb.json"), "新片");
    writeFileRecursive(path.join(chapterDir, "别人的文件.json"), "不是本次写的");
    const other = path.join(store, "core-1.json");
    writeFileRecursive(other, "原有分片");
    const result = rollbackCreatedShards(store, ["chapters/chapter-1558/agent-work-data-001-aaaa.json", "chapters/chapter-1558/storyboards-001-bbbb.json", "../../core-1.json"], [chapterDir]);
    expect(result.removed).toEqual(["chapters/chapter-1558/agent-work-data-001-aaaa.json", "chapters/chapter-1558/storyboards-001-bbbb.json"]);
    expect(result.failed).toEqual(["../../core-1.json"]);
    expect(fs.existsSync(path.join(chapterDir, "agent-work-data-001-aaaa.json"))).toBe(false);
    expect(fs.readFileSync(path.join(chapterDir, "别人的文件.json"), "utf8")).toBe("不是本次写的");
    expect(fs.readFileSync(other, "utf8")).toBe("原有分片");
  });

  it("章目录空了就一并移除", () => {
    const root = scratch("rollback");
    const store = path.join(root, "studio-workflow");
    const chapterDir = path.join(store, "chapters", "chapter-1558");
    writeFileRecursive(path.join(chapterDir, "storyboards-001-bbbb.json"), "新片");
    rollbackCreatedShards(store, ["chapters/chapter-1558/storyboards-001-bbbb.json"], [chapterDir]);
    expect(fs.existsSync(chapterDir)).toBe(false);
  });

  it("文件已经不在(被应用当孤儿挪走)也不报错", () => {
    const root = scratch("rollback");
    const result = rollbackCreatedShards(root, ["chapters/chapter-1558/storyboards-001-bbbb.json"], []);
    expect(result.removed).toEqual(["chapters/chapter-1558/storyboards-001-bbbb.json"]);
    expect(result.failed).toEqual([]);
  });
});

// ---------- 计划模式 ----------

describe("计划模式:零写盘", () => {
  it("不带 INGEST_APPLY:项目目录一个字节都不变,不建锁,报告只落在指定路径", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker(() => []);
    const report = runIngest(deps(h, { apply: false, checkAppRunning: checker.check }));
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(path.join(h.projectDir, "backups"))).toBe(false);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    expect(report.mode).toBe("plan");
    expect(report.writePhase).toBeUndefined();
    expect(report.applied).toBeUndefined();
    expect(report.guards).toBeUndefined();
    expect(report.plan.totalNewShards).toBeGreaterThan(0);
    expect(readReport(h).mode).toBe("plan");
    expect(checker.calls()).toBe(1);
  });

  it("计划模式不给报告路径就哪里都不写", () => {
    const h = harness();
    const before = fingerprint(h.root);
    runIngest(deps(h, { apply: false, reportPath: "" }));
    expect(fingerprint(h.root)).toEqual(before);
  });

  it("真项目、计划模式、应用在驾:中止(沿用原行为),存盘不变", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    expect(() => runIngest(deps(h, { apply: false, isRealProject: true, checkAppRunning: () => APP_HIT }))).toThrow(/应用正在运行/);
    expect(fingerprint(h.projectDir)).toEqual(before);
  });
});

// ---------- 实写成功路径 ----------

describe("实写成功路径(回归守卫)", () => {
  it("清单只增、其余键不变、分片落盘、锁已释放、报告记了每章源文件哈希", () => {
    const h = harness();
    // 「写前清单」取自夹具留底的原始字节(不是写完之后再读盘)
    const before = JSON.parse(h.manifestBytes.toString("utf8")) as Manifest;
    const report = runIngest(deps(h));
    expect(report.mode).toBe("apply");
    expect(report.writePhase).toBe("verified");
    expect(report.applied).toMatchObject({ verified: true, manifestShardsAfter: before.shards.length + report.plan.totalNewShards, chaptersVerified: 2 });
    expect(report.applied?.written).toEqual(report.plan.newShards);
    expect(report.chapters.map((chapter) => chapter.id)).toEqual(["chapter-1558", "chapter-1559"]);
    for (const chapter of report.chapters) {
      const dir = stagingChapterDir(h.staging, chapter.n);
      expect(chapter.sourceSha256).toEqual({
        "drama.md": sha(fs.readFileSync(path.join(dir, "drama.md"))),
        "directorPlan.md": sha(fs.readFileSync(path.join(dir, "directorPlan.md"))),
        "sbt.md": sha(fs.readFileSync(path.join(dir, "sbt.md"))),
        "rows.json": sha(fs.readFileSync(path.join(dir, "rows.json"))),
      });
      expect(chapter.awdShard).toMatch(new RegExp(`^chapters/${chapter.id}/agent-work-data-\\d{3}-[0-9a-f]+\\.json$`));
      expect(chapter.sbShards.length).toBeGreaterThanOrEqual(1);
    }
    const after = readManifest(h);
    expect(after.shards.length).toBe(before.shards.length + report.plan.totalNewShards);
    expect(after.shards.slice(0, before.shards.length)).toEqual(before.shards);
    expect(after.shards.slice(before.shards.length)).toEqual(report.plan.newShards);
    const { shards: _afterShards, ...restAfter } = after;
    const { shards: _beforeShards, ...restBefore } = before;
    expect(restAfter).toEqual(restBefore);
    for (const name of report.plan.newShards) expect(fs.existsSync(path.join(h.store, name))).toBe(true);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    expect(report.guards?.lock).toMatchObject({ dir: lockPath(h), released: true });
    expect(path.basename(report.guards?.lock?.holderFile ?? "")).toContain("测试批");
    expect(report.guards?.appRunningRechecks).toEqual([
      { at: "before-first-shard", blocked: false, hits: [] },
      { at: "before-manifest-swap", blocked: false, hits: [] },
    ]);
    expect(report.guards?.manifestRecheck?.unchanged).toBe(true);
    expect(report.guards?.snapshot).toBeUndefined();
    expect(readReport(h)).toEqual(report);
  });

  it("整库读回复核(INGEST_FULL_READ_CHECK)开着时报告记 fullReadOk", () => {
    const h = harness();
    let reads = 0;
    const report = runIngest(
      deps(h, {
        fullReadCheck: true,
        readWholeStore: () => {
          reads += 1;
          return readWholeState(h);
        },
      }),
    );
    expect(reads).toBe(1);
    expect(report.applied?.fullReadOk).toBe(true);
  });

  it("整库读回的内容与喂进去的不一致时判复核不过", () => {
    const h = harness();
    expect(() => runIngest(deps(h, { fullReadCheck: true, readWholeStore: () => ({ agentWorkData: [], storyboards: [] }) }))).toThrow(/整库读取不过/);
    expect(readReport(h).applied).toMatchObject({ verified: false, fullReadOk: false });
  });
});

// ---------- 写后复核的三个条件(1220 评审意见 4) ----------

describe("写后复核的三个条件逐条钉住:登记的分片都在盘上 / 清单其余未变 / 逐章读回逐字相同", () => {
  /** 夹具里某章的某一片(换清单之后才找得到:那时新片已落盘)。 */
  function shardOf(h: Harness, chapter: string, part: "agent-work-data" | "storyboards"): string {
    const found = fs.readdirSync(path.join(h.store, "chapters", chapter)).find((name) => name.startsWith(`${part}-`));
    if (!found) throw new Error(`夹具里没有 ${chapter} 的 ${part} 片`);
    return `chapters/${chapter}/${found}`;
  }

  it("① 登记的分片必须都在盘上:换清单之后、复核之前有一片登记的文件不在了 → 复核不过,报「登记缺失 1」(哪怕它不在逐章读回的名单里)", () => {
    const h = harness();
    let registeredAtHook = -1;
    const message = captureFailure(() =>
      runIngest(
        deps(h, {
          afterManifestSwap: () => {
            // 钩子的时点:清单已经换上(登记数已是「写前 + 新增」),复核还没开始
            registeredAtHook = readManifest(h).shards.length;
            fs.rmSync(path.join(h.store, "materials-aaaaaaaa.json"));
          },
        }),
      ),
    );
    expect(registeredAtHook).toBe(JSON.parse(h.manifestBytes.toString("utf8")).shards.length + readReport(h).plan.totalNewShards);
    expect(message).toMatch(/写后复核失败: 登记缺失 1; 清单其余未变; 逐章核对 2\/2/);
    const report = readReport(h);
    expect(report.writePhase).toBe("failed");
    expect(report.applied).toMatchObject({ verified: false, chaptersVerified: 2 });
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("① 本次导入的分片在换清单之后不在了:复核不过,三个条件的结果都报出来(不因为读不回文件就只剩一条 ENOENT)", () => {
    const h = harness();
    const message = captureFailure(() =>
      runIngest(
        deps(h, {
          afterManifestSwap: () => {
            fs.rmSync(path.join(h.store, shardOf(h, "chapter-1558", "storyboards")));
          },
        }),
      ),
    );
    expect(message).toMatch(/写后复核失败: 登记缺失 1; 清单其余未变; 逐章核对 1\/2/);
    expect(message).not.toMatch(/^ENOENT/);
    expect(readReport(h).writePhase).toBe("failed");
  });

  it.each([
    ["原有条目少了一条", (shards: string[]) => shards.slice(1)],
    ["原有条目的顺序变了", (shards: string[]) => [...shards.slice(1), shards[0]!]],
  ])("② 清单其余必须逐条未变:换清单之后、复核之前清单被动过(%s)→ 复核不过,报「清单其余变了」", (_label, tamper) => {
    const h = harness();
    const message = captureFailure(() =>
      runIngest(
        deps(h, {
          afterManifestSwap: () => {
            const swapped = readManifest(h);
            fs.writeFileSync(h.manifestPath, JSON.stringify({ ...swapped, shards: tamper(swapped.shards) }, null, 2));
          },
        }),
      ),
    );
    expect(message).toMatch(/写后复核失败: 登记缺失 0; 清单其余变了; 逐章核对 2\/2/);
    expect(readReport(h).writePhase).toBe("failed");
  });

  it("③ 每个导入章读回必须与喂进去的逐字相同:换清单之后分镜片少了一行 → 复核不过,报「逐章核对 1/2」", () => {
    const h = harness();
    const message = captureFailure(() =>
      runIngest(
        deps(h, {
          afterManifestSwap: () => {
            const shardPath = path.join(h.store, shardOf(h, "chapter-1558", "storyboards"));
            const shard = JSON.parse(fs.readFileSync(shardPath, "utf8")) as { state: { storyboards: unknown[] }; version: number };
            shard.state.storyboards.pop();
            fs.writeFileSync(shardPath, JSON.stringify(shard));
          },
        }),
      ),
    );
    expect(message).toMatch(/写后复核失败: 登记缺失 0; 清单其余未变; 逐章核对 1\/2/);
    expect(readReport(h).writePhase).toBe("failed");
  });
});

// ---------- W1 ----------

describe("W1 在驾复核:真项目写第一片之前、换清单之前各再查一次", () => {
  it("两次复核的时点:第二次调用时分片还没落盘、清单没动;第三次调用时分片已落盘、清单还没换", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const seen: Array<{ call: number; newChapterOnDisk: boolean; manifestUntouched: boolean }> = [];
    const checker = fakeChecker(
      () => [],
      (call) => {
        seen.push({ call, newChapterOnDisk: fs.existsSync(path.join(h.store, "chapters", "chapter-1558")), manifestUntouched: fs.readFileSync(h.manifestPath).equals(h.manifestBytes) });
      },
    );
    runIngest(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }));
    expect(checker.calls()).toBe(3);
    expect(seen).toEqual([
      { call: 1, newChapterOnDisk: false, manifestUntouched: true },
      { call: 2, newChapterOnDisk: false, manifestUntouched: true },
      { call: 3, newChapterOnDisk: true, manifestUntouched: true },
    ]);
  });

  it("起点就在驾:中止,存盘不变,不建锁,不落报告", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker(() => APP_HIT);
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot: makeSnapshotRoot(h.root, h.manifestBytes), checkAppRunning: checker.check }))).toThrow(/应用正在运行/);
    expect(checker.calls()).toBe(1);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(h.reportPath)).toBe(false);
  });

  it("写第一片之前发现在驾:中止,存盘不变,不建锁,报告记中止且已写清单为空", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker((call) => (call === 2 ? APP_HIT : []));
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }))).toThrow(/写入期间被拉起/);
    expect(checker.calls()).toBe(2);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.applied).toMatchObject({ written: [], verified: false });
    expect(report.guards?.appRunningRechecks).toEqual([{ at: "before-first-shard", blocked: true, hits: APP_HIT }]);
    expect(report.guards?.lock?.released).toBe(true);
  });

  it("换清单之前发现在驾:中止,本次已写的分片全部撤掉,存盘不变,锁已释放,报告保留已写清单", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker((call) => (call === 3 ? APP_HIT : []));
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }))).toThrow(/写入期间被拉起/);
    expect(checker.calls()).toBe(3);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    expect(fs.existsSync(path.join(h.store, "chapters", "chapter-1558"))).toBe(false);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.applied?.written).toEqual(report.plan.newShards);
    expect(report.applied?.written.length).toBeGreaterThan(0);
    expect(report.applied?.rolledBack).toEqual(report.plan.newShards);
    expect(report.applied?.verified).toBe(false);
    expect(report.failure).toContain("写入期间被拉起");
  });

  it("真项目实写:快照合格时全程放行,报告记下三次在驾查询与快照核对结果", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const checker = fakeChecker(() => []);
    const report = runIngest(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }));
    expect(report.applied?.verified).toBe(true);
    expect(checker.calls()).toBe(3);
    expect(report.guards?.snapshot).toMatchObject({ ok: true, verified: true, currentManifestSha256: sha(h.manifestBytes) });
  });

  it("演练目录(非真项目)只记录不拦:应用全程在驾也照常写完", () => {
    const h = harness();
    const report = runIngest(deps(h, { checkAppRunning: () => APP_HIT }));
    expect(report.appRunning).toBe(true);
    expect(report.applied?.verified).toBe(true);
    expect(report.guards?.appRunningRechecks).toEqual([
      { at: "before-first-shard", blocked: false, hits: APP_HIT },
      { at: "before-manifest-swap", blocked: false, hits: APP_HIT },
    ]);
  });
});

// ---------- W2 ----------

describe("W2 换清单之前再把清单逐字节比对一次", () => {
  it("清单在开跑之后、首次比对之前变了:中止,除清单被别人改过之外什么都没动", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    const outsider = Buffer.concat([h.manifestBytes, Buffer.from("\n")]);
    expect(() =>
      runIngest(
        deps(h, {
          planShards: (awd, rows) => {
            fs.writeFileSync(h.manifestPath, outsider);
            return planWithAppPlanner(awd, rows);
          },
        }),
      ),
    ).toThrow(/清单已变化/);
    expect(fs.readFileSync(h.manifestPath).equals(outsider)).toBe(true);
    expect(fs.existsSync(path.join(h.store, "chapters", "chapter-1558"))).toBe(false);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    fs.writeFileSync(h.manifestPath, h.manifestBytes);
    expect(fingerprint(h.projectDir).contentHash).toBe(before.contentHash);
    expect(fingerprint(h.projectDir).entries).toBe(before.entries);
  });

  it("清单在分片写完之后、换清单之前变了(哪怕只多一个换行):中止,不覆盖清单,撤回本次新片", () => {
    const h = harness();
    const outsider = Buffer.concat([h.manifestBytes, Buffer.from("\n")]);
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call === 2) fs.writeFileSync(h.manifestPath, outsider);
      },
    );
    expect(() => runIngest(deps(h, { checkAppRunning: checker.check }))).toThrow(/清单已变化/);
    expect(fs.readFileSync(h.manifestPath).equals(outsider)).toBe(true);
    expect(fs.existsSync(path.join(h.store, "chapters", "chapter-1558"))).toBe(false);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.guards?.manifestRecheck?.unchanged).toBe(false);
    expect(report.guards?.manifestRecheck?.sha256AtStart).toBe(sha(h.manifestBytes));
    expect(report.guards?.manifestRecheck?.sha256Now).toBe(sha(outsider));
    expect(report.applied?.rolledBack).toEqual(report.plan.newShards);
  });

  it("两个导入器并发:前一个持锁期间,后一个取不到锁就中止,点名占锁的批次,自己一个字节不写", () => {
    const h = harness();
    const holder = acquireIngestLock({ projectDir: h.projectDir, batchLabel: "batch-A", pid: 424242 });
    // 指纹取在 batch-A 取锁之后:要比的是「batch-B 跑过之后,项目目录除了 A 的锁之外没有任何变化」
    const before = fingerprint(h.projectDir);
    let caught: unknown;
    try {
      runIngest(deps(h, { batchLabel: "batch-B" }));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(IngestLockHeldError);
    expect((caught as Error).message).toContain("batch-A");
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(h.reportPath)).toBe(false);
    expect(holder.release().ok).toBe(true);
    expect(runIngest(deps(h, { batchLabel: "batch-B" })).applied?.verified).toBe(true);
  });

  it("任何一种中止之后锁都已释放(出错的路径也一样)", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    // 真项目:写第一片之前发现在驾
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: fakeChecker((call) => (call === 2 ? APP_HIT : [])).check }))).toThrow();
    expect(fs.existsSync(lockPath(h))).toBe(false);
    // 真项目:换清单之前发现在驾
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: fakeChecker((call) => (call === 3 ? APP_HIT : [])).check }))).toThrow();
    expect(fs.existsSync(lockPath(h))).toBe(false);
    // 真项目:写前快照校验不过(外接盘不在)
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot: path.join(h.root, "没有这块盘") }))).toThrow();
    expect(fs.existsSync(lockPath(h))).toBe(false);
    // 写到一半抛错
    writeFileRecursive(path.join(h.store, "chapters", "chapter-1559"), "占位,不是目录");
    expect(() => runIngest(deps(h))).toThrow();
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("清单比对①在写第一片之前就拦:清单在读完之后变了,一片都不写,第二次在驾查询都不发生", () => {
    const h = harness();
    const outsider = Buffer.concat([h.manifestBytes, Buffer.from("\n")]);
    const checker = fakeChecker(() => []);
    const message = captureFailure(() =>
      runIngest(
        deps(h, {
          checkAppRunning: checker.check,
          planShards: (awd, rows) => {
            fs.writeFileSync(h.manifestPath, outsider);
            return planWithAppPlanner(awd, rows);
          },
        }),
      ),
    );
    expect(message).toMatch(/读取之后存盘清单已变化/);
    expect(checker.calls()).toBe(1);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.applied?.written).toEqual([]);
    expect(fs.readFileSync(h.manifestPath).equals(outsider)).toBe(true);
    expect(fs.existsSync(path.join(h.store, "chapters", "chapter-1558"))).toBe(false);
  });

  it("锁的窗口:写第一片之前、换清单之前、换清单之后、写后整库读回时,另一个批次来取锁都取不到(全程持有)", () => {
    const h = harness();
    const seen: string[] = [];
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call >= 2) seen.push(`在驾查询${call}:${probeLock(h)}`);
      },
    );
    const report = runIngest(
      deps(h, {
        fullReadCheck: true,
        checkAppRunning: checker.check,
        afterManifestSwap: () => {
          seen.push(`换清单之后:${probeLock(h)}`);
        },
        readWholeStore: () => {
          seen.push(`整库读回:${probeLock(h)}`);
          return readWholeState(h);
        },
      }),
    );
    expect(checker.calls()).toBe(3);
    expect(seen).toEqual(["在驾查询2:held", "在驾查询3:held", "换清单之后:held", "整库读回:held"]);
    expect(report.applied?.verified).toBe(true);
    expect(fs.existsSync(lockPath(h))).toBe(false);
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
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }))).toThrow(/写入期间被拉起/);
    expect(seen).toEqual(["判定在驾的那一刻:held"]);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });
});

// ---------- W3(主流程) ----------

describe("W3 真项目实写前校验写前快照在位", () => {
  it("外接盘不在:中止,存盘不变,锁已释放,报告记下原因", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    expect(() => runIngest(deps(h, { isRealProject: true }))).toThrow(/写前快照校验不过/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.guards?.snapshot?.ok).toBe(false);
    expect(report.guards?.snapshot?.reason).toMatch(/外接盘/);
  });

  it("快照的 verified 为假:中止", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes, { verified: false });
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot }))).toThrow(/verified/);
    expect(fs.existsSync(path.join(h.store, "chapters", "chapter-1558"))).toBe(false);
  });

  it("快照的清单哈希与现行清单不符(快照过期):中止", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, Buffer.from('{"shards":["别的"]}', "utf8"));
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot }))).toThrow(/写前快照校验不过/);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    expect(fs.existsSync(path.join(h.store, "chapters", "chapter-1558"))).toBe(false);
  });

  it("演练目录(非真项目)不做快照校验:没有快照也照常写完", () => {
    const h = harness();
    const report = runIngest(deps(h));
    expect(report.guards?.snapshot).toBeUndefined();
    expect(report.applied?.verified).toBe(true);
  });

  it("快照校验在开写前报告落盘之前:快照不合格时先核回退路,报告目录要到最后收尾落最终报告时才建", () => {
    const h = harness();
    const snapshotRoot = path.join(h.root, "没有这块盘");
    // 记下「查快照根」与「建报告目录」在时间线上的先后:快照校验只读不建,报告落盘要先建目录
    const calls: string[] = [];
    const realStatSync = fs.statSync as unknown as (target: fs.PathLike, options?: fs.StatSyncOptions) => fs.Stats;
    const realMkdirSync = fs.mkdirSync as unknown as (target: fs.PathLike, options?: fs.MakeDirectoryOptions) => string | undefined;
    vi.spyOn(fs, "statSync").mockImplementation(((target: fs.PathLike, options?: fs.StatSyncOptions) => {
      calls.push(`stat:${String(target)}`);
      return realStatSync(target, options);
    }) as typeof fs.statSync);
    vi.spyOn(fs, "mkdirSync").mockImplementation(((target: fs.PathLike, options?: fs.MakeDirectoryOptions) => {
      calls.push(`mkdir:${String(target)}`);
      return realMkdirSync(target, options);
    }) as typeof fs.mkdirSync);
    const message = captureFailure(() => runIngest(deps(h, { isRealProject: true, snapshotRoot })));
    expect(message).toMatch(/写前快照校验不过/);
    const snapshotCheckedAt = calls.indexOf(`stat:${snapshotRoot}`);
    const reportDirCreatedAt = calls.indexOf(`mkdir:${path.dirname(h.reportPath)}`);
    expect(snapshotCheckedAt).toBeGreaterThan(-1);
    expect(reportDirCreatedAt).toBeGreaterThan(snapshotCheckedAt);
    // 这个夹具里报告只落过一次(收尾那次):开写前的 planned 报告没轮到
    expect(calls.filter((call) => call === `mkdir:${path.dirname(h.reportPath)}`)).toHaveLength(1);
  });
});

// ---------- I4(主流程) ----------

describe("I4 开写之前先落报告,出错时保留已写清单", () => {
  it("实写必须指定报告路径,否则在取锁和写盘之前就中止", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker(() => []);
    expect(() => runIngest(deps(h, { reportPath: "", checkAppRunning: checker.check }))).toThrow(/INGEST_REPORT_JSON/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    expect(checker.calls()).toBe(1);
  });

  it("写第一片之前,报告文件已在盘上,带着将要写的新片名清单(阶段 planned)", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    let plannedReport: Report | undefined;
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call === 2) plannedReport = readReport(h);
      },
    );
    runIngest(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }));
    expect(plannedReport?.writePhase).toBe("planned");
    expect(plannedReport?.plan.newShards.length).toBeGreaterThan(0);
    const final = readReport(h);
    expect(final.plan.newShards).toEqual(plannedReport?.plan.newShards);
    expect(final.writePhase).toBe("verified");
  });

  it("写到一半抛错:清单没换,本次已写的分片撤掉,存盘回到写前,报告保留已写清单与撤回清单", () => {
    const h = harness();
    // 用一个普通文件占住第二章的章目录:第一章的分片写得进去,写到第二章时报错
    writeFileRecursive(path.join(h.store, "chapters", "chapter-1559"), "占位,不是目录");
    const before = fingerprint(h.projectDir);
    let message = "";
    try {
      runIngest(deps(h));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).not.toBe("");
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.applied?.written.length).toBeGreaterThanOrEqual(1);
    expect(report.applied?.written.length).toBeLessThan(report.plan.newShards.length);
    expect(report.applied?.written.every((name) => name.includes("/chapter-1558/"))).toBe(true);
    expect(report.applied?.rolledBack).toEqual(report.applied?.written);
    expect(report.failure).toBe(message);
  });

  it("盘上已有同名未登记文件且内容不同:不覆盖,写第一片之前就中止", () => {
    const h = harness();
    const names = runIngest(deps(h)).plan.newShards;
    // 还原成「上一次写到一半断了」的样子:清单回到写前,新片还留在盘上,其中一片被改过
    fs.writeFileSync(h.manifestPath, h.manifestBytes);
    const conflict = names.find((name) => name.includes("/chapter-1559/"))!;
    fs.writeFileSync(path.join(h.store, conflict), "被别人改过的同名文件");
    const before = fingerprint(h.projectDir);
    expect(() => runIngest(deps(h))).toThrow(/同名/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.readFileSync(path.join(h.store, conflict), "utf8")).toBe("被别人改过的同名文件");
  });

  it("盘上已有同名未登记文件但逐字节相同(上次写到一半断了的残件):不重写,直接复用并如实登记", () => {
    const h = harness();
    const first = runIngest(deps(h));
    fs.writeFileSync(h.manifestPath, h.manifestBytes);
    const mtimesBefore = new Map(first.plan.newShards.map((name) => [name, fs.statSync(path.join(h.store, name), { bigint: true }).mtimeNs]));
    const second = runIngest(deps(h));
    expect(second.applied).toMatchObject({ verified: true, written: [], reused: first.plan.newShards });
    expect(second.applied?.rolledBack).toBeUndefined();
    for (const name of first.plan.newShards) expect(fs.statSync(path.join(h.store, name), { bigint: true }).mtimeNs).toBe(mtimesBefore.get(name));
    const before = JSON.parse(h.manifestBytes.toString("utf8")) as Manifest;
    expect(readManifest(h).shards).toEqual([...before.shards, ...first.plan.newShards]);
  });

  it("清单换上之后复核不过:不撤回分片(撤了就成了「登记了、文件不在」),报告记 failed 与已写清单", () => {
    const h = harness();
    expect(() => runIngest(deps(h, { fullReadCheck: true, readWholeStore: () => ({ agentWorkData: [], storyboards: [] }) }))).toThrow(/复核/);
    const report = readReport(h);
    expect(report.writePhase).toBe("failed");
    expect(report.applied?.written).toEqual(report.plan.newShards);
    expect(report.applied?.rolledBack).toBeUndefined();
    for (const name of report.plan.newShards) expect(fs.existsSync(path.join(h.store, name))).toBe(true);
    expect(readManifest(h).shards.length).toBe(JSON.parse(h.manifestBytes.toString("utf8")).shards.length + report.plan.totalNewShards);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });
});

// ---------- 换清单之前留后手(1220 评审意见 2) ----------

describe("换清单之前留后手:写前清单留底、写前快照再核、失败时写清现场与回退办法", () => {
  /** deps.now 固定在 2026-12-20T01:02:03Z,留底文件名里的时间也取自它。 */
  const backupPath = (h: Harness, label: string, manifestBytes = h.manifestBytes): string =>
    path.join(backupsDir(h), `manifest-before-${label}-20261220T010203Z-${sha(manifestBytes).slice(0, 12)}.json`);

  it("写前清单的原始字节在换清单之前已落到 <项目目录>/backups/store/ 下:文件名带批次标签、内容逐字节相同;开写前的报告就记着它的路径与哈希", () => {
    const h = harness();
    let beforeFirstShard: Report | undefined;
    let namesAtSwap: string[] = [];
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call === 2) beforeFirstShard = readReport(h);
        if (call === 3) namesAtSwap = fs.readdirSync(backupsDir(h));
      },
    );
    const report = runIngest(deps(h, { batchLabel: "卷五批 1", checkAppRunning: checker.check }));
    const expected = backupPath(h, "卷五批_1");
    // 第 3 次在驾查询 = 分片已写完、清单还没换:那时留底已在盘上
    expect(namesAtSwap).toContain(path.basename(expected));
    expect(fs.readFileSync(expected).equals(h.manifestBytes)).toBe(true);
    expect(report.manifestBackup).toEqual({ path: expected, sha256: sha(h.manifestBytes), bytes: h.manifestBytes.length });
    // 写第一片之前,报告(planned)里已经记着留底在哪
    expect(beforeFirstShard?.writePhase).toBe("planned");
    expect(beforeFirstShard?.manifestBackup).toEqual(report.manifestBackup);
    // 成功之后:留底留着(回退要用),锁目录与顺手建的空上级目录不留
    expect(fs.readdirSync(backupsDir(h))).toEqual([path.basename(expected)]);
  });

  it("留底的是原始字节:清单里带着解码后会变的字节,留底仍与写前清单逐字节相同(解码再编码就变了)", () => {
    const h = harness();
    const text = h.manifestBytes.toString("utf8");
    const marker = "已在库的章";
    // 把 title 末尾换成一个孤立的 0xFF 字节(不是合法 UTF-8;解码成 U+FFFD,JSON 照样解析得出)
    const cut = Buffer.byteLength(text.slice(0, text.indexOf(marker) + marker.length));
    const raw = Buffer.concat([h.manifestBytes.subarray(0, cut), Buffer.from([0xff]), h.manifestBytes.subarray(cut)]);
    fs.writeFileSync(h.manifestPath, raw);
    expect(Buffer.from(raw.toString("utf8"), "utf8").equals(raw)).toBe(false);
    const report = runIngest(deps(h));
    expect(report.applied?.verified).toBe(true);
    expect(fs.readFileSync(report.manifestBackup!.path).equals(raw)).toBe(true);
    expect(report.manifestBackup?.bytes).toBe(raw.length);
  });

  it("留底是原子落的:与分片、清单同一个写法(临时文件 → fsync → 改名到位),目录里不留临时件", () => {
    const h = harness();
    const calls: string[] = [];
    const realRenameSync = fs.renameSync as unknown as (from: fs.PathLike, to: fs.PathLike) => void;
    const realFsyncSync = fs.fsyncSync as unknown as (fd: number) => void;
    vi.spyOn(fs, "renameSync").mockImplementation(((from: fs.PathLike, to: fs.PathLike) => {
      calls.push(`rename:${String(to)}`);
      realRenameSync(from, to);
    }) as typeof fs.renameSync);
    vi.spyOn(fs, "fsyncSync").mockImplementation(((fd: number) => {
      calls.push("fsync");
      realFsyncSync(fd);
    }) as typeof fs.fsyncSync);
    const report = runIngest(deps(h));
    const landedAt = calls.indexOf(`rename:${report.manifestBackup!.path}`);
    expect(landedAt).toBeGreaterThan(-1);
    // 改名到位之前刚 fsync 过;从写临时文件到改名,这中间没有别的盘上动作
    expect(calls[landedAt - 1]).toBe("fsync");
    expect(fs.readdirSync(backupsDir(h)).filter((name) => name.includes("tmp-ingest"))).toEqual([]);
  });

  it("keepManifestBackup:落一份逐字节相同的留底,文件名 = 前缀 + 批次标签 + 时间 + 清单哈希前 12 位;同名同内容的那份已在就沿用、不重写", () => {
    const root = scratch("backup");
    const projectDir = path.join(root, "proj");
    const manifestBytes = Buffer.from('{\n  "shards": ["a.json"]\n}\n', "utf8");
    const startedAt = new Date("2026-12-20T01:02:03Z");
    const first = keepManifestBackup({ projectDir, batchLabel: "批 1", startedAt, manifestBytes });
    expect(first.created).toBe(true);
    expect(first.info).toEqual({ path: path.join(projectDir, "backups", "store", `manifest-before-批_1-20261220T010203Z-${sha(manifestBytes).slice(0, 12)}.json`), sha256: sha(manifestBytes), bytes: manifestBytes.length });
    expect(fs.readFileSync(first.info.path).equals(manifestBytes)).toBe(true);
    const mtime = fs.statSync(first.info.path, { bigint: true }).mtimeNs;
    const second = keepManifestBackup({ projectDir, batchLabel: "批 1", startedAt, manifestBytes });
    expect(second.created).toBe(false);
    expect(second.info).toEqual(first.info);
    expect(fs.statSync(first.info.path, { bigint: true }).mtimeNs).toBe(mtime);
  });

  it("keepManifestBackup:写完读回与写前清单不同(模拟写盘写坏)→ 当场删掉坏文件并中止,不带它去换清单", () => {
    const root = scratch("backup");
    const projectDir = path.join(root, "proj");
    const manifestBytes = Buffer.from('{\n  "shards": ["a.json"]\n}\n', "utf8");
    const base = recordingIo([]);
    // 临时文件照常 fsync、改名,只是内容少一个字节:盘上就是一份坏的「留底」
    const truncating: AtomicWriteIo = { ...base, writeFileSync: (file, data, encoding) => base.writeFileSync(file, Buffer.isBuffer(data) ? data.subarray(0, data.length - 1) : data, encoding) };
    expect(() => keepManifestBackup({ projectDir, batchLabel: "批 1", startedAt: new Date("2026-12-20T01:02:03Z"), manifestBytes }, truncating)).toThrow(/读回与写前清单不同.*已删掉/);
    expect(fs.readdirSync(path.join(projectDir, "backups", "store"))).toEqual([]);
  });

  it("留底路径上已经有别的文件(同名却不是这份清单):不覆盖,换清单之前就中止,那个文件原样留着", () => {
    const h = harness();
    const existing = backupPath(h, "测试批");
    writeFileRecursive(existing, "别的工具留下的同名文件");
    const before = fingerprint(h.projectDir);
    expect(() => runIngest(deps(h))).toThrow(/写前清单留底.*已存在.*不覆盖/);
    expect(fs.readFileSync(existing, "utf8")).toBe("别的工具留下的同名文件");
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
  });

  it("清单没换就中止时,留底随撤回一并收走(它只对「换清单之后」才有用),项目目录回到写前,报告如实记下", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const before = fingerprint(h.projectDir);
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: fakeChecker((call) => (call === 3 ? APP_HIT : [])).check }))).toThrow(/写入期间被拉起/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.manifestBackup).toMatchObject({ removed: true });
    expect(fs.existsSync(report.manifestBackup!.path)).toBe(false);
    expect(fs.existsSync(path.join(h.projectDir, "backups"))).toBe(false);
  });

  it("换清单之前再核一次写前快照:分片写完之后外接盘被拔(快照根不在了)→ 中止,清单不换,新片撤回,存盘内外都回到写前", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker(
      () => [],
      (call) => {
        // 第 3 次在驾查询 = 分片已写完、清单还没换:这时外接盘被拔
        if (call === 3) fs.rmSync(snapshotRoot, { recursive: true, force: true });
      },
    );
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }))).toThrow(/换清单之前.*写前快照.*快照根目录不在/);
    expect(checker.calls()).toBe(3);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    expect(fs.existsSync(path.join(h.store, "chapters", "chapter-1558"))).toBe(false);
    expect(fingerprint(h.projectDir)).toEqual(before);
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.guards?.snapshot?.ok).toBe(true);
    expect(report.guards?.snapshotRecheck).toMatchObject({ ok: false, reason: expect.stringMatching(/快照根目录不在/) });
    expect(report.applied?.rolledBack).toEqual(report.plan.newShards);
  });

  it("换清单之前再核一次:快照的说明在这期间变得不合格(清单哈希对不上)→ 同样中止", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const metaPath = path.join(snapshotRoot, "20261220-010203-test-label", "_meta.json");
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call === 3) fs.writeFileSync(metaPath, JSON.stringify({ verified: true, manifestSha256: "0".repeat(64) }));
      },
    );
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: checker.check }))).toThrow(/换清单之前.*写前快照.*不同/);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    expect(readReport(h).guards?.snapshotRecheck?.ok).toBe(false);
  });

  it("演练目录(非真项目)不做第二次快照核对(与第一次同理)", () => {
    const h = harness();
    const report = runIngest(deps(h));
    expect(report.guards?.snapshotRecheck).toBeUndefined();
    expect(report.applied?.verified).toBe(true);
  });

  it("清单换上之后复核不过:存盘一个字节不动;报告与错误消息写清现场(登记了多少、新片在哪、写前清单留底在哪)和回退办法", () => {
    const h = harness();
    let storeAtFailure = "";
    const message = captureFailure(() =>
      runIngest(
        deps(h, {
          fullReadCheck: true,
          afterManifestSwap: () => {
            storeAtFailure = fingerprint(h.store).hash;
          },
          readWholeStore: () => ({ agentWorkData: [], storyboards: [] }),
        }),
      ),
    );
    expect(message).toMatch(/整库读取不过/);
    // 没有再动存盘:复核失败之后,存盘(连修改时间在内)与钩子那一刻完全相同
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
    // 留底确在,而且就是写前清单
    expect(fs.existsSync(report.recovery!.manifestBackupPath)).toBe(true);
    expect(fs.readFileSync(report.recovery!.manifestBackupPath).equals(h.manifestBytes)).toBe(true);
    // 回退办法:只退这一批(用留底换回清单、新片挪进回收目录)+ 回退后 audit
    const steps = report.recovery!.steps.join("\n");
    expect(steps).toContain(report.recovery!.manifestBackupPath);
    expect(steps).toContain(path.join(h.store, "manifest.json"));
    expect(steps).toContain("shard-trash");
    expect(steps).toContain(String(before.shards.length));
    expect(steps).toMatch(/store_snapshot_guard\.py audit/);
    // 错误消息里也有现场与回退办法(入口把它打到标准错误,人先看到的是它)
    expect(message).toContain("清单已换上");
    expect(message).toContain(report.recovery!.manifestBackupPath);
    expect(message).toContain("回退");
    // 新片都还在(没有撤),锁已释放
    for (const name of report.plan.newShards) expect(fs.existsSync(path.join(h.store, name))).toBe(true);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("真项目下失败的现场带写前快照目录,回退办法里有「整库回退」这一条", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const message = captureFailure(() =>
      runIngest(deps(h, { isRealProject: true, snapshotRoot, fullReadCheck: true, readWholeStore: () => ({ agentWorkData: [], storyboards: [] }) })),
    );
    const report = readReport(h);
    expect(report.recovery?.snapshotDir).toBe(path.join(snapshotRoot, "20261220-010203-test-label"));
    expect(report.recovery!.steps.join("\n")).toContain("整份拷回");
    expect(message).toContain("整份拷回");
    expect(readReport(h).guards?.snapshotRecheck).toMatchObject({ ok: true });
  });

  it("换清单之后的任何一步出错都一样(不限于复核):报告 failed、带现场与回退办法,不撤分片", () => {
    const h = harness();
    const message = captureFailure(() => runIngest(deps(h, { afterManifestSwap: () => { throw new Error("换清单之后某一步出错"); } })));
    expect(message).toContain("换清单之后某一步出错");
    const report = readReport(h);
    expect(report.writePhase).toBe("failed");
    expect(report.recovery).toMatchObject({ manifestShardsNow: expect.any(Number), written: report.plan.newShards });
    expect(report.applied?.rolledBack).toBeUndefined();
    for (const name of report.plan.newShards) expect(fs.existsSync(path.join(h.store, name))).toBe(true);
  });
});

// ---------- 复用件在换清单之前再核一次(1220 评审意见 3) ----------

describe("复用件在换清单之前再核一次", () => {
  it("复用件在同名核对之后、换清单之前不在了:重写并计入 written(不复用、不留下「登记了但文件不在」)", () => {
    const h = harness();
    const residue = leaveResidue(h);
    const names = [...residue.keys()];
    // 第 2 次在驾查询(写第一片之前)时,上次留下的残件被别的东西拿走了
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call === 2) for (const name of names) fs.rmSync(path.join(h.store, name), { force: true });
      },
    );
    const report = runIngest(deps(h, { batchLabel: "这一次", checkAppRunning: checker.check }));
    expect(report.writePhase).toBe("verified");
    // 全部残件都重写了:一片也没复用(reused 为空时报告里不出这个键),四片都在 written 里
    expect(report.applied).toMatchObject({ verified: true, rewritten: names });
    expect(report.applied?.reused).toBeUndefined();
    expect([...(report.applied?.written ?? [])].sort()).toEqual([...names].sort());
    for (const [name, content] of residue) expect(fs.readFileSync(path.join(h.store, name), "utf8")).toBe(content);
    const before = JSON.parse(h.manifestBytes.toString("utf8")) as Manifest;
    expect(readManifest(h).shards).toEqual([...before.shards, ...names]);
  });

  it("复用件连章目录一起没了:重写时把章目录建回,这一批照常写完并复核通过", () => {
    const h = harness();
    const residue = leaveResidue(h);
    const names = [...residue.keys()];
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call === 2) fs.rmSync(path.join(h.store, "chapters", "chapter-1558"), { recursive: true, force: true });
      },
    );
    const report = runIngest(deps(h, { batchLabel: "这一次", checkAppRunning: checker.check }));
    expect(report.applied?.verified).toBe(true);
    expect(report.applied?.rewritten).toEqual(names.filter((name) => name.includes("/chapter-1558/")));
    expect(fs.readdirSync(path.join(h.store, "chapters", "chapter-1558")).sort()).toEqual(names.filter((name) => name.includes("/chapter-1558/")).map((name) => path.basename(name)).sort());
  });

  it("复用件被改了内容:不覆盖,中止;清单不换,本次新写的撤回,复用件(被改的与没被改的)都原样留着", () => {
    const h = harness();
    const residue = leaveResidue(h);
    const reusedNames = [...residue.keys()].filter((name) => name.includes("/chapter-1558/"));
    const freshNames = [...residue.keys()].filter((name) => name.includes("/chapter-1559/"));
    // 第二章的残件先清掉:这一章走新写;第一章的两片留作复用件
    for (const name of freshNames) fs.rmSync(path.join(h.store, name));
    const tampered = reusedNames.find((name) => name.includes("/storyboards-"))!;
    const checker = fakeChecker(
      () => [],
      (call) => {
        // 第 3 次在驾查询 = 新片已写完、清单还没换:这时有一片复用件被改了
        if (call === 3) fs.writeFileSync(path.join(h.store, tampered), "被别人改了");
      },
    );
    expect(() => runIngest(deps(h, { batchLabel: "这一次", checkAppRunning: checker.check }))).toThrow(/复用的分片.*被改动/);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    for (const name of freshNames) expect(fs.existsSync(path.join(h.store, name))).toBe(false);
    expect(fs.readFileSync(path.join(h.store, tampered), "utf8")).toBe("被别人改了");
    const untouched = reusedNames.find((name) => name !== tampered)!;
    expect(fs.readFileSync(path.join(h.store, untouched), "utf8")).toBe(residue.get(untouched));
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.applied?.written).toEqual(freshNames);
    expect(report.applied?.rolledBack).toEqual(freshNames);
    expect(report.guards?.reusedRecheck).toEqual({ checked: 2, missing: [], changed: [tampered] });
  });

  it("复用件连章目录一起没了、重写之后这一批又中止(换清单写不进去):重建的目录随撤回一并收走,存盘回到写前", () => {
    const h = harness();
    const residue = leaveResidue(h);
    const rebuilt = [...residue.keys()].filter((name) => name.includes("/chapter-1558/"));
    const kept = [...residue.keys()].filter((name) => name.includes("/chapter-1559/"));
    const checker = fakeChecker(
      () => [],
      (call) => {
        if (call === 2) fs.rmSync(path.join(h.store, "chapters", "chapter-1558"), { recursive: true, force: true });
      },
    );
    // 存盘根目录设成只读:根下的清单写不进去(换清单失败),子目录里的分片照常能写
    fs.chmodSync(h.store, 0o500);
    let message = "";
    try {
      message = captureFailure(() => runIngest(deps(h, { batchLabel: "这一次", checkAppRunning: checker.check })));
    } finally {
      fs.chmodSync(h.store, 0o755);
    }
    expect(message).toMatch(/EACCES/);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    expect(fs.existsSync(path.join(h.store, "chapters", "chapter-1558"))).toBe(false);
    for (const name of kept) expect(fs.readFileSync(path.join(h.store, name), "utf8")).toBe(residue.get(name));
    const report = readReport(h);
    expect(report.writePhase).toBe("aborted");
    expect(report.applied?.rolledBack).toEqual(rebuilt);
    expect(report.applied?.reused).toEqual(kept);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("一部分复用、一部分新写,换清单之前发现在驾:撤回只删本次新写的,复用件留原地,清单不动", () => {
    const h = harness();
    const snapshotRoot = makeSnapshotRoot(h.root, h.manifestBytes);
    const residue = leaveResidue(h);
    const reusedNames = [...residue.keys()].filter((name) => name.includes("/chapter-1558/"));
    const freshNames = [...residue.keys()].filter((name) => name.includes("/chapter-1559/"));
    for (const name of freshNames) fs.rmSync(path.join(h.store, name));
    expect(() => runIngest(deps(h, { isRealProject: true, snapshotRoot, checkAppRunning: fakeChecker((call) => (call === 3 ? APP_HIT : [])).check }))).toThrow(/写入期间被拉起/);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
    for (const name of freshNames) expect(fs.existsSync(path.join(h.store, name))).toBe(false);
    for (const name of reusedNames) expect(fs.readFileSync(path.join(h.store, name), "utf8")).toBe(residue.get(name));
    const report = readReport(h);
    expect(report.applied?.written).toEqual(freshNames);
    expect(report.applied?.reused).toEqual(reusedNames);
    expect(report.applied?.rolledBack).toEqual(freshNames);
  });

  it("中止时撤回有一片没删掉:抛出去的错误要带上「撤回失败」与片名(不能只给写着「已撤掉」的原始错误;1220 卷一评审该修项 1)", () => {
    const h = harness();
    const residue = leaveResidue(h);
    const reusedNames = [...residue.keys()].filter((name) => name.includes("/chapter-1558/"));
    const freshNames = [...residue.keys()].filter((name) => name.includes("/chapter-1559/"));
    for (const name of freshNames) fs.rmSync(path.join(h.store, name));
    const tampered = reusedNames.find((name) => name.includes("/storyboards-"))!;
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
      const message = captureFailure(() => runIngest(deps(h, { batchLabel: "这一次", checkAppRunning: checker.check })));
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
});

// ---------- 200 上限、章号、幂等、报告路径 ----------

describe("200 上限与章号归一(主流程)", () => {
  it("去重后超过 200 章在读 staging、查在驾、取锁之前就中止,存盘不变", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker(() => []);
    expect(() => runIngest(deps(h, { requestedRaw: Array.from({ length: 201 }, (_, i) => 1500 + i), checkAppRunning: checker.check }))).toThrow(/不得超过 200 章/);
    expect(checker.calls()).toBe(0);
    expect(fingerprint(h.projectDir)).toEqual(before);
  });

  it("请求里章号重复:每章只导入一次(三条剧本条目、分镜行不翻倍),报告记去重前后个数", () => {
    const h = harness([stagedChapter(1558, 2)]);
    const report = runIngest(deps(h, { requestedRaw: [1558, 1558, 1558] }));
    expect(report.requested).toBe(1);
    expect(report.requestedBeforeDedupe).toBe(3);
    const state = readWholeState(h);
    expect(state.agentWorkData.filter((item) => item.episodeId === "chapter-1558").map((item) => item.key).sort()).toEqual(["directorPlan", "scriptDraft", "storyboardTable"]);
    expect(state.storyboards.filter((row) => row.episodeId === "chapter-1558")).toHaveLength(2);
  });

  it("章号不合法(0、小数、超过 9999、字符串)在取锁之前就中止", () => {
    const h = harness();
    for (const bad of [0, 1558.5, 10000, "1558"]) {
      expect(() => runIngest(deps(h, { requestedRaw: [1558, bad] }))).toThrow(/章号|数字数组/);
    }
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("幂等:已在库的章跳过;全部已在库时报 0 章需导入,存盘无变化", () => {
    const h = harness([stagedChapter(1500, 3, "已在库")]);
    const before = fingerprint(h.projectDir);
    const report = runIngest(deps(h));
    expect(report.chapters).toEqual([]);
    expect(report.skippedAlreadyInStore).toEqual(["chapter-1500"]);
    expect(report.plan.totalNewShards).toBe(0);
    expect(report.applied).toBeUndefined();
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("报告路径落在存盘目录内就中止(计划模式也一样)", () => {
    const h = harness();
    const before = fingerprint(h.projectDir);
    expect(() => runIngest(deps(h, { reportPath: path.join(h.store, "ingest", "report.json") }))).toThrow(/存盘目录内/);
    expect(() => runIngest(deps(h, { apply: false, reportPath: path.join(h.store, "report.json") }))).toThrow(/存盘目录内/);
    expect(fingerprint(h.projectDir)).toEqual(before);
  });

  it("staging 里 rows.json 的 sourceScript.entryId 对不上就中止该章,不绕", () => {
    const h = harness();
    const chapter = stagedChapter(1558);
    writeFileRecursive(path.join(stagingChapterDir(h.staging, 1558), "rows.json"), JSON.stringify([{ ...chapter.rows[0], sourceScript: { entryId: "work-错的" } }, ...chapter.rows.slice(1)], null, 1));
    expect(() => runIngest(deps(h))).toThrow(/entryId/);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("已在库的判据只认清单里有没有该章的 agent-work-data 片:只有分镜片(没有 agent-work-data)不算已在库,照常导入", () => {
    const h = harness();
    // 清单里登记着第 1559 章的一片分镜、没有它的 agent-work-data 片(半截导入留下的)
    const lone = "chapters/chapter-1559/storyboards-001-zzzz.json";
    writeFileRecursive(path.join(h.store, lone), JSON.stringify({ state: { storyboards: [] }, version: 11 }));
    const manifest = readManifest(h);
    fs.writeFileSync(h.manifestPath, JSON.stringify({ ...manifest, shards: [...manifest.shards, lone] }, null, 2));
    const report = runIngest(deps(h));
    expect(report.skippedAlreadyInStore).toEqual([]);
    expect(report.chapters.map((chapter) => chapter.id)).toEqual(["chapter-1558", "chapter-1559"]);
    expect(report.applied?.verified).toBe(true);
  });

  it("已在库的判据:清单里有该章的 agent-work-data 片就算已在库(哪怕没有分镜片),跳过不重导", () => {
    const h = harness();
    const lone = "chapters/chapter-1559/agent-work-data-001-zzzz.json";
    writeFileRecursive(path.join(h.store, lone), JSON.stringify({ state: { agentWorkData: [] }, version: 11 }));
    const manifest = readManifest(h);
    fs.writeFileSync(h.manifestPath, JSON.stringify({ ...manifest, shards: [...manifest.shards, lone] }, null, 2));
    const report = runIngest(deps(h));
    expect(report.skippedAlreadyInStore).toEqual(["chapter-1559"]);
    expect(report.chapters.map((chapter) => chapter.id)).toEqual(["chapter-1558"]);
    expect(report.applied?.verified).toBe(true);
  });
});

describe("rows.json 逐行归属:每一行的 episodeId 必须等于本章(1220 评审意见 1)", () => {
  function rewriteRows(h: Harness, n: number, rows: unknown[]): void {
    writeFileRecursive(path.join(stagingChapterDir(h.staging, n), "rows.json"), JSON.stringify(rows, null, 1));
  }

  it("同批另一章的 episodeId 混进本章 rows.json(首行的 entryId 仍然对得上):读 staging 时就中止——不取锁、不写盘、不落报告", () => {
    const h = harness();
    const chapter = stagedChapter(1558, 3);
    // 只看 rows[0].sourceScript.entryId 的旧断言对这份文件是满意的:首行原样,错在第二行
    const rows = chapter.rows.map((row, i) => (i === 1 ? { ...row, episodeId: "chapter-1559" } : row));
    rewriteRows(h, 1558, rows);
    const before = fingerprint(h.projectDir);
    const checker = fakeChecker(() => []);
    expect(() => runIngest(deps(h, { checkAppRunning: checker.check }))).toThrow(/rows\.json 第 2 行的 episodeId="chapter-1559",应为 chapter-1558/);
    expect(checker.calls()).toBe(1);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
    expect(fs.existsSync(h.reportPath)).toBe(false);
    expect(fs.readFileSync(h.manifestPath).equals(h.manifestBytes)).toBe(true);
  });

  it.each([
    ["指向不在本批的章", "chapter-1560"],
    ["缺 episodeId", undefined],
    ["大小写不对", "Chapter-1558"],
    ["不是章 id 的字符串", ""],
  ])("最后一行的 episodeId %s:同样在读 staging 时中止,存盘不变", (_label, episodeId) => {
    const h = harness();
    const chapter = stagedChapter(1559, 2);
    rewriteRows(h, 1559, chapter.rows.map((row, i) => (i === chapter.rows.length - 1 ? { ...row, episodeId } : row)));
    const before = fingerprint(h.projectDir);
    expect(() => runIngest(deps(h))).toThrow(/chapter-1559: rows\.json 第 2 行的 episodeId=.*应为 chapter-1559/);
    expect(fingerprint(h.projectDir)).toEqual(before);
    expect(fs.existsSync(lockPath(h))).toBe(false);
  });

  it("多行错章时报出第一处与不等的总行数", () => {
    const h = harness();
    const chapter = stagedChapter(1558, 4);
    rewriteRows(h, 1558, chapter.rows.map((row, i) => (i >= 2 ? { ...row, episodeId: "chapter-9999" } : row)));
    expect(() => runIngest(deps(h))).toThrow(/第 3 行的 episodeId="chapter-9999",应为 chapter-1558\(共 2 行不等/);
  });

  it("对照:每一行都归属本章的正常数据照常导入;首行 entryId 的断言还在(两条断言各管各的)", () => {
    const h = harness();
    expect(runIngest(deps(h, { requestedRaw: [1559] })).applied?.verified).toBe(true);
    const chapter = stagedChapter(1558);
    rewriteRows(h, 1558, chapter.rows.map((row) => ({ ...row, sourceScript: undefined })));
    expect(() => runIngest(deps(h, { requestedRaw: [1558] }))).toThrow(/entryId/);
    expect(fs.existsSync(path.join(h.store, "chapters", "chapter-1558"))).toBe(false);
  });
});

// ---------- W8 对账 ----------

describe("W8 只读对账 reconcileIngestReports", () => {
  function reconcile(h: Harness, reportPath = h.reportPath) {
    return reconcileIngestReports({ reportPaths: [reportPath], stagingRoot: h.staging, storeDir: h.store });
  }

  it("入库之后立刻对账:全部一致", () => {
    const h = harness();
    runIngest(deps(h));
    const result = reconcile(h);
    expect(result).toMatchObject({ ok: true, chaptersChecked: 2, mismatches: [], storeDir: h.store, stagingRoot: h.staging });
    expect(result.reports[0]).toMatchObject({ chapters: 2, chaptersWithoutSourceHash: 0, mode: "apply", verified: true });
  });

  it("对账只读:存盘与 staging 前后指纹不变,也不建锁", () => {
    const h = harness();
    runIngest(deps(h));
    const before = { project: fingerprint(h.projectDir), staging: fingerprint(h.staging) };
    reconcile(h);
    reconcileIngestReports({ reportPaths: [h.reportPath, h.reportPath], stagingRoot: h.staging, storeDir: h.store });
    expect({ project: fingerprint(h.projectDir), staging: fingerprint(h.staging) }).toEqual(before);
  });

  it("staging 源文件在入库之后被改过:报 source-hash(哈希对不上)与 store-content(存盘里还是旧内容)", () => {
    const h = harness();
    runIngest(deps(h));
    fs.appendFileSync(path.join(stagingChapterDir(h.staging, 1558), "drama.md"), "入库之后又改了一行\n");
    const result = reconcile(h);
    expect(result.ok).toBe(false);
    const kinds = result.mismatches.filter((m) => m.chapter === "chapter-1558").map((m) => m.kind).sort();
    expect(kinds).toContain("source-hash");
    expect(kinds).toContain("store-content");
    expect(result.mismatches.find((m) => m.kind === "source-hash")?.detail).toContain("drama.md");
    expect(result.mismatches.some((m) => m.chapter === "chapter-1559")).toBe(false);
  });

  it("存盘里的分片内容被改过:报 store-content", () => {
    const h = harness();
    const report = runIngest(deps(h));
    const shardPath = path.join(h.store, report.chapters[1]!.awdShard);
    const shard = JSON.parse(fs.readFileSync(shardPath, "utf8")) as { state: { agentWorkData: Array<{ data: string }> } };
    shard.state.agentWorkData[0]!.data += "被改了";
    fs.writeFileSync(shardPath, JSON.stringify(shard));
    const result = reconcile(h);
    expect(result.ok).toBe(false);
    expect(result.mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-1559", "store-content"]]);
  });

  it("存盘里分镜行少了一行:报 store-content", () => {
    const h = harness();
    const report = runIngest(deps(h));
    const shardPath = path.join(h.store, report.chapters[0]!.sbShards[0]!);
    const shard = JSON.parse(fs.readFileSync(shardPath, "utf8")) as { state: { storyboards: Row[] } };
    shard.state.storyboards.pop();
    fs.writeFileSync(shardPath, JSON.stringify(shard));
    expect(reconcile(h).mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-1558", "store-content"]]);
  });

  it("登记了但分片文件不在:报 shard-missing", () => {
    const h = harness();
    const report = runIngest(deps(h));
    fs.rmSync(path.join(h.store, report.chapters[0]!.sbShards[0]!));
    expect(reconcile(h).mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-1558", "shard-missing"]]);
  });

  it("分片在盘上但清单不再登记(成了孤儿):报 shard-unregistered", () => {
    const h = harness();
    runIngest(deps(h));
    const manifest = readManifest(h);
    fs.writeFileSync(h.manifestPath, JSON.stringify({ ...manifest, shards: manifest.shards.filter((name) => !name.includes("/chapter-1558/")) }, null, 2));
    const mismatches = reconcile(h).mismatches.filter((m) => m.chapter === "chapter-1558");
    expect(mismatches.length).toBeGreaterThan(0);
    expect(new Set(mismatches.map((m) => m.kind))).toEqual(new Set(["shard-unregistered"]));
  });

  it("staging 里的章目录没了:报 staging-missing", () => {
    const h = harness();
    runIngest(deps(h));
    fs.rmSync(stagingChapterDir(h.staging, 1559), { recursive: true });
    expect(reconcile(h).mismatches.map((m) => [m.chapter, m.kind])).toEqual([["chapter-1559", "staging-missing"]]);
  });

  it("旧版报告没记源文件哈希:不算不一致,但如实计数;存盘与 staging 仍逐字比", () => {
    const h = harness();
    runIngest(deps(h));
    const legacy = readReport(h);
    for (const chapter of legacy.chapters) delete (chapter as Partial<{ sourceSha256: unknown }>).sourceSha256;
    const legacyPath = path.join(h.root, "reports", "legacy.json");
    writeFileRecursive(legacyPath, JSON.stringify(legacy));
    const result = reconcile(h, legacyPath);
    expect(result.ok).toBe(true);
    expect(result.reports[0]?.chaptersWithoutSourceHash).toBe(2);
    fs.appendFileSync(path.join(stagingChapterDir(h.staging, 1558), "sbt.md"), "改了");
    expect(reconcile(h, legacyPath).mismatches.map((m) => m.kind)).toEqual(["store-content"]);
  });

  it("报告里的章记录缺字段:报 report-invalid", () => {
    const h = harness();
    runIngest(deps(h));
    const broken = readReport(h);
    delete (broken.chapters[0] as Partial<{ awdShard: string }>).awdShard;
    const brokenPath = path.join(h.root, "reports", "broken.json");
    writeFileRecursive(brokenPath, JSON.stringify(broken));
    const result = reconcile(h, brokenPath);
    expect(result.ok).toBe(false);
    expect(result.mismatches.map((m) => m.kind)).toEqual(["report-invalid"]);
  });

  it("报告读不了、存盘清单读不了:直接抛错(交命令行按参数错误退出),不产出半份结论", () => {
    const h = harness();
    runIngest(deps(h));
    expect(() => reconcile(h, path.join(h.root, "nope.json"))).toThrow(/读不了/);
    expect(() => reconcileIngestReports({ reportPaths: [h.reportPath], stagingRoot: h.staging, storeDir: path.join(h.root, "没有存盘") })).toThrow(/清单读不了/);
  });

  it("对账命令的源码里没有任何写盘或起子进程的调用(它只许读)", () => {
    const source = fs.readFileSync(fileURLToPath(new URL("./three_artifacts_ingest_reconcile_1129.ts", import.meta.url)), "utf8");
    // 去掉块注释与整行注释后,代码里不许出现任何写盘或起进程的调用
    const code = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("//"))
      .join("\n");
    const writeOrSpawn = /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|mkdirSync|mkdir|renameSync|rename|rmSync|rm|rmdirSync|rmdir|unlinkSync|unlink|copyFileSync|copyFile|symlinkSync|symlink|linkSync|truncateSync|chmodSync|chownSync|utimesSync|openSync|createWriteStream|mkdtempSync|execFileSync|execSync|exec|spawnSync|spawn)\s*\(/;
    expect(code.match(writeOrSpawn)).toBeNull();
    expect(source).toContain("process.exit(1)");
    expect(source).toContain("process.exit(2)");
  });
});
