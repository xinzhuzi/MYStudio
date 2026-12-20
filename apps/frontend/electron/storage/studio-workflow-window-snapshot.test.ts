// @vitest-environment node
/**
 * 读窗口「读完即放」的见红例(R0–R6)与对照例(C1–C5)。
 * 缺陷档 `.trellis/tasks/12-08-installed-app-open-oom`,例的清单在它的 `implement.md` §4。
 *
 * 快照件用命名空间引入(`import * as snapshotModule`),新函数在例里现取:改前的代码上这个文件照常加载得起来,
 * 每一见红例各自在「新函数还不存在」或「旧实现还留着全文」处红,对照例则在改前改后都要绿。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadConfigFromFile } from "electron-vite";
import { build } from "vite";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import {
  buildAttributionContextFromState,
  chapterKeyOfDomainItem,
  mergeStudioWorkflowShards,
  parseStudioWorkflowShardManifest,
} from "../../lib/storage/studio-workflow-shards";
import { novelChapterMirrorRelativePath, parseNovelChapterMirror } from "../../lib/studio/novel";
import type { StudioWorkflowWindowReadRequest } from "../../types/studio-workflow-window";
import { captureStudioWorkflowWindow } from "./studio-workflow-read-window";
import * as snapshotModule from "./studio-workflow-store-snapshot";
import { captureStudioWorkflowSnapshot } from "./studio-workflow-store-snapshot";

const fixtures = createStorageTestFixtures();
/** 本测试所属的应用根（apps/）：不依赖 process.cwd()——确定性门可能从仓库根带 --root apps 跑。 */
const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

// ---------------------------------------------------------------- 夹具

interface ShardSpec { readonly name: string; readonly state: Record<string, unknown> }
interface StoreSpec {
  readonly shards: readonly ShardSpec[];
  /** null = 旧的全量分片布局(清单不带章索引)。 */
  readonly chapterIndex?: Array<Record<string, unknown>> | null;
  readonly activeChapterId?: string | null;
}
/** 一个夹具项目在盘上的布局:分片目录与旧单文件路径,二者至多一个非空。 */
interface Layout { readonly root: string; readonly shardDirectory: string | null; readonly legacyPath: string | null }

const VERSION = 7;
const OTHER_SHARD = "chapters/chapter-3/storyboards-002-6565.json";
const WINDOW_SHARD = "chapters/chapter-2/storyboards-001-3232.json";
const PREVIOUS_WORK_SHARD = "chapters/chapter-1/agent-work-data-001-e1e1.json";
const SHARED_WORK_SHARD = "agent-work-data-shared-001-c1c1.json";
const OVERRIDING_WORK_SHARD = "chapters/chapter-3/agent-work-data-001-7777.json";
const LATE_WORK_SHARD = "agent-work-data-shared-002-8888.json";
const MIRROR = "# second\r\n\r\n> 源ID：source2\r\n\r\ncanonical body\r\n";

const CHAPTERS = [
  { id: "chapter-1", index: 1, title: "first", sourceText: "body1 of the first chapter" },
  { id: "chapter-2", index: 2, title: "second", sourceText: "body2 of the second chapter" },
  { id: "chapter-3", index: 3, title: "third", sourceText: "body3 of the third chapter" },
];
const CHAPTER_IDS = CHAPTERS.map((chapter) => chapter.id);
const light = ({ id, index, title }: (typeof CHAPTERS)[number]) => ({ id, index, title });

function writeFile(target: string, raw: string): string {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, raw);
  return target;
}
const shardRaw = (state: Record<string, unknown>) => `${JSON.stringify({ state, version: VERSION })}\n`;

function writeStore(root: string, spec: StoreSpec): string {
  const store = path.join(root, "store", "studio-workflow");
  for (const shard of spec.shards) writeFile(path.join(store, shard.name), shardRaw(shard.state));
  const manifest: Record<string, unknown> = { layout: "studio-workflow-shards-v1", version: VERSION, shards: spec.shards.map((shard) => shard.name) };
  if (spec.chapterIndex) manifest.chapterIndex = spec.chapterIndex;
  if (spec.activeChapterId !== undefined) manifest.activeChapterId = spec.activeChapterId;
  writeFile(path.join(store, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return store;
}

/** 带章索引的常规库:3 章,激活 chapter-2,上一章 chapter-1 有 agentWorkData;每章多片,根层三片。 */
function regularShards(): ShardSpec[] {
  return [
    { name: "core-001-a1a1.json", state: { sourceBible: { title: "core" }, activeChapterId: "chapter-2", workflowConfig: { grade: "a" } } },
    { name: "materials-001-b1b1.json", state: { materials: [{ id: "global", name: "iron" }] } },
    { name: SHARED_WORK_SHARD, state: { agentWorkData: [{ id: "w0", content: "shared, no chapter" }] } },
    { name: "chapters/chapter-1/novel-chapters-001-d1d1.json", state: { novelChapters: [CHAPTERS[0]] } },
    { name: PREVIOUS_WORK_SHARD, state: { agentWorkData: [{ id: "w1", episodeId: "chapter-1", content: "previous" }] } },
    { name: "chapters/chapter-1/storyboards-001-f1f1.json", state: { storyboards: [{ id: "s1", episodeId: "chapter-1" }] } },
    { name: "chapters/chapter-2/novel-chapters-001-1212.json", state: { novelChapters: [CHAPTERS[1]] } },
    { name: "chapters/chapter-2/agent-work-data-001-2222.json", state: { agentWorkData: [{ id: "w2", episodeId: "chapter-2", content: "current" }] } },
    { name: WINDOW_SHARD, state: { storyboards: [{ id: "s2", episodeId: "chapter-2" }] } },
    { name: "chapters/chapter-3/novel-chapters-001-4343.json", state: { novelChapters: [CHAPTERS[2]] } },
    { name: "chapters/chapter-3/storyboards-001-5454.json", state: { storyboards: [{ id: "s3", episodeId: "chapter-3" }] } },
    { name: OTHER_SHARD, state: { storyboards: [{ id: "s3b", episodeId: "chapter-3", note: "second shard of the chapter" }] } },
  ];
}
const without = (shards: readonly ShardSpec[], ...names: string[]) => shards.filter((shard) => !names.includes(shard.name));

/** 旧的全量分片布局用的完整状态:章记录、直接归属域、间接归属域、非章节数组域、未知数组域、标量键都有。 */
function fullState(): Record<string, unknown> {
  return {
    sourceBible: { title: "core" }, activeChapterId: "chapter-2", workflowConfig: { grade: "a" }, unknownScalar: { keep: true },
    novelChapters: CHAPTERS,
    storyboards: [{ id: "s1", episodeId: "chapter-1" }, { id: "s2", episodeId: "chapter-2" }, { id: "s3", episodeId: "chapter-3" }],
    productionTracks: [{ id: "t1", episodeId: "chapter-1" }, { id: "t2", episodeId: "chapter-2" }],
    videoCandidates: [{ id: "v1", trackId: "t1" }, { id: "v2", trackId: "t2" }, { id: "v-orphan", trackId: "t-missing" }],
    imageWorkflows: [{ id: "iw1", target: { kind: "storyboard", id: "s1" } }, { id: "iw2", target: { kind: "free" } }],
    agentWorkData: [{ id: "w1", episodeId: "chapter-1", content: "previous" }, { id: "w2", episodeId: "chapter-2", content: "current" }, { id: "w0", content: "shared" }],
    materials: [{ id: "global", name: "iron" }],
    futureDomain: [{ id: "f1" }, { id: "f2" }],
  };
}
function fullLayoutShards(): ShardSpec[] {
  const state = fullState();
  const groups = [
    ["core-001-f001.json", ["sourceBible", "activeChapterId", "workflowConfig", "unknownScalar"]],
    ["novel-chapters-001-f002.json", ["novelChapters"]],
    ["storyboards-001-f003.json", ["storyboards"]],
    ["production-tracks-001-f004.json", ["productionTracks"]],
    ["video-candidates-001-f005.json", ["videoCandidates"]],
    ["image-workflows-001-f006.json", ["imageWorkflows"]],
    ["agent-work-data-001-f007.json", ["agentWorkData"]],
    ["materials-001-f008.json", ["materials"]],
    ["future-001-f009.json", ["futureDomain"]],
  ] as const;
  return groups.map(([name, keys]) => ({ name, state: Object.fromEntries(keys.map((key) => [key, state[key]])) }));
}

const sharded =
  (spec: StoreSpec) =>
  (root: string): Layout => ({ root, shardDirectory: writeStore(root, spec), legacyPath: null });
const legacyStore =
  (state: Record<string, unknown>) =>
  (root: string): Layout => ({
    root, shardDirectory: null,
    legacyPath: writeFile(path.join(root, "store", "studio-workflow-store.json"), JSON.stringify({ state, version: VERSION })),
  });
const emptyProject = () => (root: string): Layout => ({ root, shardDirectory: null, legacyPath: null });
const windowed = (shards: readonly ShardSpec[], activeChapterId: string | null = "chapter-2") =>
  sharded({ shards, chapterIndex: CHAPTERS.map(light), activeChapterId });
const regular = () => windowed(regularShards());

function fixture(build: (root: string) => Layout, mirror?: string) {
  const root = fixtures.makeDir("studio-window-snapshot-");
  const layout = build(root);
  if (mirror) writeFile(path.join(root, "novel", "chapters", mirror), MIRROR);
  return {
    layout,
    allLocations: () => ({ project: root }),
    request: { projectId: "project", readId: "read-1" } as StudioWorkflowWindowReadRequest,
  };
}

/** 从一个值出发,递归收集可达的全部字符串(清单与正文镜像的全文也在里面,由调用方排除)。 */
function reachableStrings(value: unknown): Set<string> {
  const strings = new Set<string>();
  const seen = new Set<object>();
  const visit = (node: unknown): void => {
    if (typeof node === "string") { strings.add(node); return; }
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    for (const child of Object.values(node)) visit(child);
  };
  visit(value);
  return strings;
}

/** 透传 spy,记下全部打开的路径。 */
function watchOpens(): string[] {
  const open = fs.openSync;
  const opened: string[] = [];
  vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
    opened.push(String(file));
    return open(file, flags, mode);
  });
  return opened;
}

/**
 * 把墙钟拨后一小时，令符合条件的父目录超过 5 秒安静门槛，可走缓存。
 * 这里不测目录探查次数；既有用例已核对有无缓存时的捕获一致。
 */
const pastQuietWindow = () => vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);

/** 让文件系统报实测类型码(APFS 的 26)或不认识的类型码(24):信不信属性签名只看这个,与跑测试的机器无关(1214 D)。 */
const filesystemType = (type: number) =>
  vi.spyOn(fs, "statfsSync").mockImplementation((() => ({ type })) as unknown as typeof fs.statfsSync);

/** 原地改一片的内容(同一个 inode、同一个长度、仍是合法 JSON),再把修改时刻拨回原值;变更时刻拨不回去。 */
function rewriteInPlace(target: string) {
  const before = fs.statSync(target);
  const raw = fs.readFileSync(target, "utf8");
  const literal = /"([^"\\\n]{8,})"/.exec(raw)!;
  const changed = literal[1].endsWith("a") ? "b" : "a";
  const descriptor = fs.openSync(target, "r+");
  try { fs.writeSync(descriptor, `"${literal[1].slice(0, -1)}${changed}"`, literal.index, "utf8"); } finally { fs.closeSync(descriptor); }
  // 时刻按「秒(小数)」传:Node 传 Date 只回到毫秒,传小数才回到纳秒(1214 实测),否则修改时刻对不上、前提不成立。
  fs.utimesSync(target, before.atimeMs / 1000, before.mtimeMs / 1000);
  const after = fs.statSync(target);
  expect([after.ino, after.size, after.mtimeMs]).toEqual([before.ino, before.size, before.mtimeMs]);
  expect(after.ctimeMs).not.toBe(before.ctimeMs);
}

/** 「修改时刻原值拨回」在本机文件系统上成不成立:改写后按同一读数调 utimes,读回应逐位相同。
 * 不成立的文件系统上(时刻精度只到毫秒并向下截断:Linux CI runner 上读回比原值早 1 毫秒)
 * rewriteInPlace 的前提——修改时刻不变、只有变更时刻动了——无从建立,依赖它的用例跳过。
 * 加载本文件时探一次;只看本机,不模拟。 */
const mtimeRoundTrip = (() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mtime-roundtrip-"));
  try {
    const file = path.join(dir, "probe.json");
    fs.writeFileSync(file, "{}");
    const before = fs.statSync(file);
    fs.utimesSync(file, before.atimeMs / 1000, before.mtimeMs / 1000);
    const after = fs.statSync(file);
    return {
      exact: Object.is(after.mtimeMs, before.mtimeMs) && Object.is(after.atimeMs, before.atimeMs),
      before: [before.atimeMs, before.mtimeMs],
      after: [after.atimeMs, after.mtimeMs],
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();

const manifestPath = (store: string) => path.join(store, "manifest.json");
/** 原地重写清单(同一个 inode),登记名换成 `names`。 */
function reregister(store: string, names: string[]): void {
  const manifest = JSON.parse(fs.readFileSync(manifestPath(store), "utf8")) as Record<string, unknown>;
  fs.writeFileSync(manifestPath(store), `${JSON.stringify({ ...manifest, shards: names }, null, 2)}\n`);
}

// ---------------------------------------------------------------- R0

describe("R0 小堆读得完大库", { timeout: 240_000 }, () => {
  // 改前的代码上,这一例的子进程会内存溢出退出;系统可能因此留一份 node 的崩溃报告,属预期。
  const owned: string[] = [];
  let bundle = "";
  let projectRoot = "";
  let shardCount = 0;
  let otherChapterBytes = 0;

  beforeAll(async () => {
    // 子进程跑的是工作树里的 TypeScript:照 studio-workflow-main-save-durability.test.ts 的办法,
    // 用 electron-vite 的别名配置经 Vite 打一个 cjs 包;入口只导出 captureStudioWorkflowWindow。
    const { config } = await loadConfigFromFile({ command: "build", mode: "production" },
      path.join(APP_ROOT, "frontend/config/electron-vite.config.ts"));
    if (!config.main?.resolve?.alias) throw new Error("Production main-process aliases are required");
    const output = fixtures.makeDir("studio-window-small-heap-loader-");
    owned.push(output);
    const bundleFile = path.join(output, "window-read.cjs");
    const entry = path.join(output, "window-read-entry.ts");
    fs.writeFileSync(entry, 'export { captureStudioWorkflowWindow } from "@/electron/storage/studio-workflow-read-window";\n');
    await build({ configFile: false, root: APP_ROOT, publicDir: false, envDir: false,
      logLevel: "silent", resolve: config.main.resolve, ssr: { noExternal: true },
      build: { ssr: true, target: "node22", outDir: output, emptyOutDir: false, minify: false,
        lib: { entry, formats: ["cjs"] },
        rolldownOptions: { output: { entryFileNames: path.basename(bundleFile) } } } });
    bundle = bundleFile;

    // 合成存盘:3 章,激活 chapter-003;别章 chapter-001、chapter-002 各 1,050 片、每片约 48 KB、正文以中文为主、
    // 都是合法信封,合计 100 MB 上下;清单带章索引、登记名合法。
    const project = fixtures.makeDir("studio-window-small-heap-store-");
    owned.push(project);
    projectRoot = project;
    const storeRoot = path.join(project, "store", "studio-workflow");
    const sentence = "刀光起处风声骤紧，长街尽头的灯笼在雨里摇晃，少年握紧剑柄，听见远处传来第三通鼓响。";
    const body = sentence.repeat(Math.ceil((48 * 1024) / Buffer.byteLength(sentence)));
    const names: string[] = [];
    const put = (name: string, state: Record<string, unknown>, otherChapter = false): void => {
      const raw = shardRaw(state);
      writeFile(path.join(storeRoot, name), raw);
      names.push(name);
      if (otherChapter) otherChapterBytes += Buffer.byteLength(raw);
    };
    put("core-001-synthetic.json", { sourceBible: { title: "合成存盘" }, activeChapterId: "chapter-003" });
    put("agent-work-data-shared-001-synthetic.json", { agentWorkData: [
      { id: "w-prev", episodeId: "chapter-002", content: "上一章的工作" }, { id: "w0", content: "无章归属" }] });
    put("chapters/chapter-003/novel-chapters-001-synthetic.json", { novelChapters: [{ id: "chapter-003", index: 3, title: "第三章", sourceText: "第三章的正文。" }] });
    put("chapters/chapter-003/storyboards-001-synthetic.json", { storyboards: [{ id: "s-003-1", episodeId: "chapter-003", prompt: "本章的镜" }] });
    for (const chapter of ["chapter-001", "chapter-002"]) {
      for (let index = 0; index < 1_050; index += 1) {
        put(`chapters/${chapter}/storyboards-${String(index).padStart(4, "0")}-synthetic.json`,
          { storyboards: [{ id: `s-${chapter}-${index}`, episodeId: chapter, prompt: `${index}:${body}` }] }, true);
      }
    }
    writeFile(manifestPath(storeRoot), `${JSON.stringify({
      layout: "studio-workflow-shards-v1", version: VERSION, shards: names,
      chapterIndex: [{ id: "chapter-001", index: 1, title: "第一章" }, { id: "chapter-002", index: 2, title: "第二章" },
        { id: "chapter-003", index: 3, title: "第三章" }],
      activeChapterId: "chapter-003",
    }, null, 2)}\n`);
    shardCount = names.length;
  }, 180_000);

  afterAll(() => {
    // 只清这一例自己建的两个目录。
    for (const directory of owned) fs.rmSync(directory, { recursive: true, force: true });
  });

  it("R0 子进程 --max-old-space-size=64 对别章合计 60 MB 以上的窗口化存盘读得完、做完退出", () => {
    expect(shardCount).toBe(2_104);
    expect(otherChapterBytes).toBeGreaterThanOrEqual(60 * 1024 * 1024);
    // 读两回:一回不带章号(启动那一段),一回带激活章(点开项目那一段);两回的捕获都留到进程结束,
    // 对应保存服务把基线留在会话里(studio-workflow-main-save.ts 的 sources)。
    // 夹具不再经过共享临时根，子进程照真实目录执行探查。
    const program = String.raw`
const { captureStudioWorkflowWindow } = require(process.env.WINDOW_SNAPSHOT_TEST_BUNDLE);
const allLocations = () => ({ project: process.env.WINDOW_SNAPSHOT_TEST_ROOT });
const first = captureStudioWorkflowWindow({ projectId: "project", readId: "small-heap-startup" }, allLocations);
const second = captureStudioWorkflowWindow({ projectId: "project", readId: "small-heap-open", chapterId: first.response.activeChapterId }, allLocations);
globalThis.__kept = [first, second];
globalThis.gc(); globalThis.gc();
const heap = require("node:v8").getHeapStatistics();
process.stdout.write(JSON.stringify({ ok: true, used: heap.used_heap_size, total: heap.total_heap_size,
  shards: first.snapshot.shards.length, activeChapterId: first.response.activeChapterId }) + "\n");
`;
    const child = spawnSync(process.execPath, ["--max-old-space-size=64", "--expose-gc", "-e", program], {
      encoding: "utf8", timeout: 200_000, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, WINDOW_SNAPSHOT_TEST_BUNDLE: bundle, WINDOW_SNAPSHOT_TEST_ROOT: projectRoot },
    });
    // 标准错误的开头是 V8 的致命错误那一行(内存溢出时是「FATAL ERROR: … JavaScript heap out of memory」),末尾是原生栈。
    const fatal = child.stderr.split("\n").filter((line) => /FATAL ERROR|out of memory|Allocation failed/.test(line)).join(" | ");
    const tail = `${child.stderr}\n${child.stdout}`.slice(-600);
    expect(child.error, `子进程起不来:${String(child.error)} ${tail}`).toBeUndefined();
    expect(child.signal, `子进程被信号 ${child.signal} 结束${fatal ? `(${fatal})` : "(多半是内存溢出)"}:${tail}`).toBeNull();
    expect(child.status, `子进程退出码不是 0:${tail}`).toBe(0);
    const result = JSON.parse(child.stdout.trim().split("\n").at(-1)!) as { used: number; shards: number; activeChapterId: string };
    expect(result.shards).toBe(shardCount);
    expect(result.activeChapterId).toBe("chapter-003");
    expect(result.used, "回收后的堆占用(字节)").toBeLessThan(24 * 1024 * 1024);
  });
});

// ---------------------------------------------------------------- R1、R3、R4

describe("R1 捕获不再留登记片全文", { timeout: 30_000 }, () => {
  it("R1 捕获里可达的字符串没有任何一片登记片的盘上全文;每片只留名、sha256、字节数", () => {
    pastQuietWindow();
    const f = fixture(regular(), "chapter-002.md");
    const capture = captureStudioWorkflowWindow(f.request, f.allLocations);
    const snapshot = capture.snapshot!;
    expect(snapshot.shards.map((file) => file.name)).toEqual(regularShards().map((shard) => shard.name));
    for (const file of snapshot.shards) {
      expect(Object.keys(file).sort()).toEqual(["byteLength", "name", "sha256"]);
      const bytes = fs.readFileSync(path.join(f.layout.shardDirectory!, file.name));
      expect(file.sha256).toBe(crypto.createHash("sha256").update(bytes).digest("hex"));
      expect(file.byteLength).toBe(bytes.length);
    }
    const strings = reachableStrings(capture);
    for (const file of snapshot.shards) {
      expect(strings.has(fs.readFileSync(path.join(f.layout.shardDirectory!, file.name), "utf8")),
        `捕获里还留着 ${file.name} 的全文`).toBe(false);
    }
  });
});

describe("R3 别章的片只解析一次", { timeout: 30_000 }, () => {
  it("R3 别章某片的盘上全文经 JSON.parse 的次数是 1,本章某片是 2", () => {
    pastQuietWindow();
    const f = fixture(regular(), "chapter-002.md");
    const text = (name: string) => fs.readFileSync(path.join(f.layout.shardDirectory!, name), "utf8");
    const other = text(OTHER_SHARD);
    const window = text(WINDOW_SHARD);
    const parse = JSON.parse;
    const parsed = new Map<string, number>();
    vi.spyOn(JSON, "parse").mockImplementation((...args: Parameters<typeof JSON.parse>) => {
      const input = String(args[0]);
      parsed.set(input, (parsed.get(input) ?? 0) + 1);
      return parse(...args);
    });
    captureStudioWorkflowWindow(f.request, f.allLocations);
    expect(parsed.get(other)).toBe(1);
    expect(parsed.get(window)).toBe(2);
  });
});

describe("R4 每片只解码一次", { timeout: 30_000 }, () => {
  it("R4 别章某片与本章某片的字节经 Buffer.prototype.toString 解码的次数都是 1", () => {
    pastQuietWindow();
    const f = fixture(regular(), "chapter-002.md");
    const bytes = (name: string) => fs.readFileSync(path.join(f.layout.shardDirectory!, name));
    const other = bytes(OTHER_SHARD);
    const window = bytes(WINDOW_SHARD);
    const decode = Buffer.prototype.toString;
    const decodes = new Map<Buffer, number>();
    const passthrough = function (this: Buffer, ...args: unknown[]): string {
      if (Buffer.isBuffer(this)) {
        for (const target of [other, window]) if (this.equals(target)) decodes.set(target, (decodes.get(target) ?? 0) + 1);
      }
      return decode.apply(this, args as Parameters<Buffer["toString"]>);
    };
    vi.spyOn(Buffer.prototype, "toString").mockImplementation(passthrough);
    captureStudioWorkflowWindow(f.request, f.allLocations);
    expect(decodes.get(other)).toBe(1);
    expect(decodes.get(window)).toBe(1);
  });
});

// ---------------------------------------------------------------- R5、R6(快照件的新函数)

describe("R5 加载器按摘要核对", () => {
  it("R5 盘上没动 → 返回的文本逐字节等于盘上;追加字节、同长改内容都抛,文案含 shard changed since baseline", () => {
    const f = fixture(regular());
    const target = path.join(f.layout.shardDirectory!, OTHER_SHARD);
    const baseline = snapshotModule.captureStudioWorkflowWindowSnapshot(f.layout.shardDirectory!);
    const file = baseline.shards.find((entry) => entry.name === OTHER_SHARD)!;
    const windowFile = baseline.shards.find((entry) => entry.name === WINDOW_SHARD)!;
    const original = fs.readFileSync(target);
    expect(snapshotModule.readStudioWorkflowWindowShardText(baseline, file)).toBe(original.toString("utf8"));
    expect(snapshotModule.readStudioWorkflowWindowShardText(baseline, windowFile))
      .toBe(fs.readFileSync(path.join(f.layout.shardDirectory!, WINDOW_SHARD), "utf8"));

    fs.appendFileSync(target, "\n");
    expect(() => snapshotModule.readStudioWorkflowWindowShardText(baseline, file)).toThrow(/shard changed since baseline/);
    fs.writeFileSync(target, original);
    fs.writeFileSync(target, Buffer.from(original.toString("utf8").replace("second shard of the chapter", "second shard lf the chapter")));
    expect(fs.statSync(target).size, "同长不同内容").toBe(original.length);
    expect(() => snapshotModule.readStudioWorkflowWindowShardText(baseline, file)).toThrow(/shard changed since baseline/);
  });
});

describe("R6 读窗口采样不留全文、重采比摘要;基线漂移一律拒", () => {
  const captureWindowSnapshot = (store: string) => snapshotModule.captureStudioWorkflowWindowSnapshot(store);
  const other = (store: string) => path.join(store, OTHER_SHARD);

  it("R6 例一 读窗口采样每片只有三个字段、可达字符串里没有片的全文;没动时重采的返回值与基线逐项相同;打开次序不变", () => {
    // 未实测的文件系统上复核读照旧读字节(1214 D),打开次序才与原来相同;实测的文件系统上见「D」那一组。
    filesystemType(24);
    const f = fixture(regular());
    const store = f.layout.shardDirectory!;
    const names = regularShards().map((shard) => shard.name);
    const sample = ["manifest.json", ...names, "manifest.json", ...names, "manifest.json"];
    const opened = watchOpens();
    const baseline = captureWindowSnapshot(store);
    const inStore = () => opened.filter((file) => file.startsWith(`${store}${path.sep}`)).map((file) => path.relative(store, file));
    expect(inStore()).toEqual(sample);
    expect(baseline).toMatchObject({ shardDirectory: store, version: VERSION, consistency: "sampled-byte-stable" });
    expect(Object.isFrozen(baseline)).toBe(true);
    expect(Object.isFrozen(baseline.shards)).toBe(true);
    for (const file of baseline.shards) {
      expect(Object.keys(file).sort()).toEqual(["byteLength", "name", "sha256"]);
      const bytes = fs.readFileSync(path.join(store, file.name));
      expect(file.sha256).toBe(crypto.createHash("sha256").update(bytes).digest("hex"));
      expect(file.byteLength).toBe(bytes.length);
      expect(Object.isFrozen(file)).toBe(true);
    }
    const strings = reachableStrings(baseline);
    for (const name of names) {
      expect(strings.has(fs.readFileSync(path.join(store, name), "utf8")), `采样里还留着 ${name} 的全文`).toBe(false);
    }
    // 没动:重采的返回值与 baseline 逐项相同(清单四样、片数、逐片摘要)
    opened.length = 0;
    const current = snapshotModule.assertStudioWorkflowWindowSnapshotCurrent(baseline);
    expect(inStore()).toEqual(sample);
    expect(current).toEqual(baseline);
    expect(current.manifest).toMatchObject({
      name: baseline.manifest.name, raw: baseline.manifest.raw, sha256: baseline.manifest.sha256, byteLength: baseline.manifest.byteLength,
    });
    // 两份采样之间某片被改:不同长、同长不同内容各一
    const target = other(store);
    const original = fs.readFileSync(target);
    fs.appendFileSync(target, "\n");
    expect(() => snapshotModule.assertStudioWorkflowWindowSnapshotCurrent(baseline)).toThrow(/changed since baseline/);
    fs.writeFileSync(target, original);
    fs.writeFileSync(target, Buffer.from(original.toString("utf8").replace("second shard of the chapter", "second shard lf the chapter")));
    expect(() => snapshotModule.assertStudioWorkflowWindowSnapshotCurrent(baseline)).toThrow(/changed since baseline/);
  });

  const drifts: ReadonlyArray<readonly [string, (store: string) => void]> = [
    ["清单末尾追加换行", (store) => fs.appendFileSync(manifestPath(store), "\n")],
    ["增登记", (store) => {
      writeFile(path.join(store, "extra-001-z9z9.json"), shardRaw({}));
      reregister(store, [...regularShards().map((shard) => shard.name), "extra-001-z9z9.json"]);
    }],
    ["退登记", (store) => reregister(store, regularShards().map((shard) => shard.name).filter((name) => name !== OTHER_SHARD))],
    ["别章字节变了", (store) => fs.appendFileSync(other(store), "\n")],
  ];
  it.each(drifts)("R6 例二 基线漂移一律拒:%s", (kind, drift) => {
    const f = fixture(regular());
    const store = f.layout.shardDirectory!;
    const baseline = captureWindowSnapshot(store);
    const before = fs.lstatSync(manifestPath(store));
    drift(store);
    if (kind === "别章字节变了") {
      expect(fs.lstatSync(manifestPath(store)).ino).toBe(before.ino);
    } else {
      // 清单漂移是原地改写:同一个 inode。身份重探只比 dev:ino,拦得住它的只有清单原文的比对。
      const after = fs.lstatSync(manifestPath(store));
      expect(after.ino).toBe(before.ino);
      if (kind === "清单末尾追加换行") expect(after.size).toBe(before.size + 1);
    }
    expect(() => snapshotModule.assertStudioWorkflowWindowSnapshotCurrent(baseline)).toThrow(/changed since baseline/);
  });

  it("R6 例二 基线漂移一律拒:只改清单里的 activeChapterId", () => {
    const f = fixture(regular());
    const store = f.layout.shardDirectory!;
    const baseline = captureWindowSnapshot(store);
    const before = fs.lstatSync(manifestPath(store));
    const manifest = JSON.parse(fs.readFileSync(manifestPath(store), "utf8")) as Record<string, unknown>;
    fs.writeFileSync(manifestPath(store), `${JSON.stringify({ ...manifest, activeChapterId: "chapter-1" }, null, 2)}\n`);
    expect(fs.lstatSync(manifestPath(store)).ino).toBe(before.ino);
    expect(() => snapshotModule.assertStudioWorkflowWindowSnapshotCurrent(baseline)).toThrow(/changed since baseline/);
  });

  const damages: ReadonlyArray<readonly [string, (target: string) => void, RegExp]> = [
    ["坏 JSON", (target) => fs.writeFileSync(target, "{broken"), /Invalid studio-workflow shard JSON/],
    ["信封版本不对", (target) => fs.writeFileSync(target, `{"state":{},"version":${VERSION - 1}}`), /Invalid studio-workflow shard envelope or version/],
    ["非法 UTF-8", (target) => fs.appendFileSync(target, Buffer.from([0xff])), /Invalid UTF-8 in snapshot file/],
  ];
  it.each(damages)("R6 例三 读窗口采样的首读照旧拒绝:%s", (_label, damage, message) => {
    const f = fixture(regular());
    const store = f.layout.shardDirectory!;
    damage(other(store));
    expect(() => captureWindowSnapshot(store)).toThrow(message);
  });

  it("R6 例三 读窗口采样的首读照旧拒绝同 inode 别名", () => {
    const f = fixture(regular());
    const store = f.layout.shardDirectory!;
    fs.linkSync(path.join(store, regularShards()[0]!.name), path.join(store, "alias-001-a9a9.json"));
    reregister(store, [...regularShards().map((shard) => shard.name), "alias-001-a9a9.json"]);
    expect(() => captureWindowSnapshot(store)).toThrow(/Snapshot registration alias/);
  });

  it("R6 例三 只读字节的那一份采样仍带读保护:打开前被追加过字节,读前身份核对就拒", () => {
    const f = fixture(regular());
    const store = f.layout.shardDirectory!;
    const baseline = captureWindowSnapshot(store);
    const target = other(store);
    const open = fs.openSync;
    let opened = false;
    vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
      if (file === target && !opened) { opened = true; fs.appendFileSync(target, "\n"); }
      return open(file, flags, mode);
    });
    expect(() => snapshotModule.assertStudioWorkflowWindowSnapshotCurrent(baseline)).toThrow(/Snapshot file changed/);
  });

  it.each([1, 2] as const)("R6 例三 只读字节的那一份采样靠 sha256 认出内容变了(未实测的文件系统上):第 %i 次打开前同长改内容、身份读数照旧", (beforeOpen) => {
    // 未实测的文件系统上复核读照旧读字节(1214 D);实测的文件系统上复核读只比属性签名,这种造出来的改动见「D」那一组。
    filesystemType(24);
    const f = fixture(regular());
    const store = f.layout.shardDirectory!;
    const baseline = captureWindowSnapshot(store);
    const target = other(store);
    const original = fs.readFileSync(target);
    const corrupt = () => fs.writeFileSync(target,
      Buffer.from(original.toString("utf8").replace("second shard of the chapter", "second shard lf the chapter")));
    // 同长改内容只会动时间戳。这里让 lstat/fstat 对这一片仍报改之前的读数(模拟时间戳粒度盖不住的那种改动),
    // 「内容变了」就只剩 sha256 认得出——改在那一份采样的首读之前:与基线对不上;改在复核读之前:同一份采样里前后对不上。
    const lstat = fs.lstatSync;
    const fstat = fs.fstatSync;
    const close = fs.closeSync;
    const unchangedStat = lstat(target);
    // 描述符号会被复用(逐个打开、读完即关),所以只在这一片打开着的时候认它。
    let targetDescriptor: number | null = null;
    let opens = 0;
    const open = fs.openSync;
    vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
      if (file === target && ++opens === beforeOpen) corrupt();
      const descriptor = open(file, flags, mode);
      if (file === target) targetDescriptor = descriptor;
      return descriptor;
    });
    vi.spyOn(fs, "closeSync").mockImplementation(((...args: Parameters<typeof fs.closeSync>) => {
      if (args[0] === targetDescriptor) targetDescriptor = null;
      return close(...args);
    }) as typeof fs.closeSync);
    vi.spyOn(fs, "lstatSync").mockImplementation(((...args: Parameters<typeof fs.lstatSync>) =>
      args[0] === target ? unchangedStat : lstat(...args)) as typeof fs.lstatSync);
    vi.spyOn(fs, "fstatSync").mockImplementation(((...args: Parameters<typeof fs.fstatSync>) =>
      args[0] === targetDescriptor ? unchangedStat : fstat(...args)) as typeof fs.fstatSync);
    expect(() => snapshotModule.assertStudioWorkflowWindowSnapshotCurrent(baseline))
      .toThrow(beforeOpen === 1 ? /changed since baseline/ : /Snapshot file changed during capture/);
    expect(fs.statSync(target).size).toBe(original.length);
  });

  it("R6 例四 采样把验过的东西交给采集器:清单读完、登记名查完之后、读任何片之前调一次 begin;每片首读过了别名与信封检查之后按清单顺序调一次 shard", () => {
    // 未实测的文件系统上复核读照旧读字节(1214 D),事件序列才与原来相同;实测的文件系统上复核读不再打开片。
    filesystemType(24);
    const f = fixture(regular());
    const store = f.layout.shardDirectory!;
    const names = regularShards().map((shard) => shard.name);
    // 盘上字节先读好:回调里不再碰文件系统,免得混进打开记录。
    const disk = new Map(names.map((name) => [name, fs.readFileSync(path.join(store, name))] as const));
    const events: string[] = [];
    const open = fs.openSync;
    vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
      events.push(`open:${path.relative(store, String(file))}`);
      return open(file, flags, mode);
    });
    let begins = 0;
    snapshotModule.captureStudioWorkflowWindowSnapshot(store, {
      begin(manifest) {
        begins += 1;
        events.push("begin");
        expect(manifest).toMatchObject({ layout: "studio-workflow-shards-v1", version: VERSION, shards: names, activeChapterId: "chapter-2" });
        expect(manifest.chapterIndex).toEqual(CHAPTERS.map(light));
      },
      shard(file, state) {
        events.push(`shard:${file.name}`);
        const bytes = disk.get(file.name)!;
        expect(file.raw).toBe(bytes.toString("utf8"));
        expect(file.sha256).toBe(crypto.createHash("sha256").update(bytes).digest("hex"));
        expect(file.byteLength).toBe(bytes.length);
        expect(state).toEqual(JSON.parse(file.raw).state);
      },
    });
    expect(begins).toBe(1);
    expect(events).toEqual([
      "open:manifest.json", "begin",
      ...names.flatMap((name) => [`open:${name}`, `shard:${name}`]),
      "open:manifest.json", ...names.map((name) => `open:${name}`), "open:manifest.json",
    ]);
  });
});

// ---------------------------------------------------------------- C1(对照例:改前改后都要绿)

/** 下面四个是 HEAD a6ca62945 的 studio-workflow-read-window.ts:22-24、:241-268 的原样照抄,尺子要用。 */
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function envelope(raw: string) {
  const parsed: unknown = JSON.parse(raw);
  if (!record(parsed) || !Object.hasOwn(parsed, "state") || !record(parsed.state) ||
      !Object.hasOwn(parsed, "version") || !Number.isSafeInteger(parsed.version) || (parsed.version as number) < 0) {
    throw new Error("Invalid studio-workflow legacy envelope or version");
  }
  return { state: parsed.state, version: parsed.version as number };
}
// Keep the existing hydration order: finite index, first id digits, then stable tail.
function chapterOrder(chapter: Record<string, unknown>): number {
  if (typeof chapter.index === "number" && Number.isFinite(chapter.index)) return chapter.index;
  const fromId = typeof chapter.id === "string" ? Number.parseInt(chapter.id.match(/(\d+)/)?.[1] ?? "", 10) : NaN;
  return Number.isFinite(fromId) ? fromId : Number.POSITIVE_INFINITY;
}
function chapterRecords(value: unknown): Record<string, unknown>[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Invalid novel chapter index");
  const seen = new Set<string>();
  return value.map((chapter) => {
    if (!record(chapter) || !Object.hasOwn(chapter, "id") || typeof chapter.id !== "string" || !chapter.id ||
        chapter.id === "." || chapter.id === ".." || chapter.id.includes("/") || chapter.id.includes("\\") || chapter.id.includes("\0") ||
        seen.has(chapter.id)) {
      throw new Error("Invalid or duplicate novel chapter index");
    }
    seen.add(chapter.id);
    return chapter;
  }).sort((left, right) => chapterOrder(left) - chapterOrder(right));
}

/**
 * 改前算法的尺子:`read-window.ts:303-335`、`:336-347`、`:364-365`(HEAD a6ca62945)的推导原样照抄,
 * 第一份快照用全文式 `captureStudioWorkflowSnapshot` 取;布局(`:284-286`)由调用方给。
 */
function beforeAlgorithm(request: StudioWorkflowWindowReadRequest, layout: Layout) {
  const snapshot = layout.shardDirectory ? captureStudioWorkflowSnapshot(layout.shardDirectory) : null;
  const legacy = layout.legacyPath ? fs.readFileSync(layout.legacyPath, "utf8") : null;
  const manifest = snapshot ? parseStudioWorkflowShardManifest(snapshot.manifest.raw) : null;
  if (snapshot && !manifest) throw new Error("Invalid sampled manifest");
  const complete: { state: Record<string, unknown>; version: number } = snapshot ? mergeStudioWorkflowShards(snapshot.shards.map((file) => file.raw))
    : legacy !== null ? envelope(legacy) : { state: {}, version: 0 };
  const chapters = chapterRecords(manifest?.chapterIndex ?? complete.state.novelChapters);
  const storedActive = manifest ? manifest.activeChapterId : complete.state.activeChapterId;
  const activeChapterId = request.chapterId ?? (typeof storedActive === "string" && storedActive ? storedActive : chapters[0]?.id as string | undefined) ?? null;
  const chapter = chapters.find((entry) => entry.id === activeChapterId);
  if (activeChapterId !== null && !chapter) throw new Error("Requested active chapter is not registered");
  const position = chapter ? chapters.indexOf(chapter) : -1;
  const previousId = position > 0 ? chapters[position - 1].id : null;
  const previousAgentWorkData = Array.isArray(complete.state.agentWorkData)
    ? complete.state.agentWorkData.filter((item) => previousId !== null && record(item) && item.episodeId === previousId)
    : [];
  let windowState: Record<string, unknown>;
  if (snapshot && manifest?.chapterIndex !== undefined) {
    windowState = mergeStudioWorkflowShards(snapshot.shards
      .filter((file) => !file.name.startsWith("chapters/") || file.name.split("/")[1] === activeChapterId)
      .map((file) => file.raw)).state;
  } else {
    const context = buildAttributionContextFromState(complete.state);
    windowState = Object.fromEntries(Object.entries(complete.state).map(([key, value]) => [key, Array.isArray(value)
      ? value.filter((item) => {
        const owner = chapterKeyOfDomainItem(key, item, context);
        return owner === null || owner === activeChapterId;
      }) : value]));
  }
  const fullChapters = chapterRecords(windowState.novelChapters);
  const novelChapters = chapters.map((entry) => {
    if (entry.id === activeChapterId) return fullChapters.find((full) => full.id === activeChapterId) ?? entry;
    // Do not expose other chapter bodies from a legacy/non-windowed store.
    return Object.fromEntries(Object.entries(entry).filter(([key]) => key !== "sourceText"));
  });
  let canonical: { chapterId: string; relativePath: string; raw: string | null } | null = null;
  if (chapter) {
    if (!Number.isSafeInteger(chapter.index) || (chapter.index as number) < 1) throw new Error("Canonical chapter requires a sampled positive index");
    const relativePath = novelChapterMirrorRelativePath(chapter.index as number);
    const mirror = path.join(layout.root, relativePath);
    const raw = fs.existsSync(mirror) ? fs.readFileSync(mirror, "utf8") : null;
    if (raw !== null && !parseNovelChapterMirror(raw)?.title) throw new Error("Invalid canonical chapter Markdown");
    canonical = { chapterId: activeChapterId as string, relativePath, raw };
  }
  const kind = snapshot ? "project-shards" : legacy !== null ? "project-legacy" : "empty";
  const value = layout.shardDirectory !== null || layout.legacyPath !== null
    ? JSON.stringify({ state: { ...windowState, novelChapters, activeChapterId }, version: snapshot?.version ?? complete.version })
    : null;
  return { kind, value, activeChapterId, previousAgentWorkData, canonical };
}

/** 改后的读窗口与尺子逐项比:去掉指纹后 kind、value(比字符串)、activeChapterId、previousAgentWorkData、canonical(比 JSON.stringify)都相同;要么两边抛同一条错。 */
function expectSameAsBefore(request: StudioWorkflowWindowReadRequest, layout: Layout): void {
  pastQuietWindow();
  const allLocations = () => ({ project: layout.root });
  const outcome = (() => {
    try { return { ok: true as const, expected: beforeAlgorithm(request, layout) }; }
    catch (error) { return { ok: false as const, message: (error as Error).message }; }
  })();
  if (!outcome.ok) {
    let thrown: string | null = null;
    try { captureStudioWorkflowWindow(request, allLocations); } catch (error) { thrown = (error as Error).message; }
    expect(thrown, "两边抛的错不同").toBe(outcome.message);
    return;
  }
  const { fingerprint, ...actual } = captureStudioWorkflowWindow(request, allLocations).response;
  const expected = outcome.expected;
  expect(fingerprint).toMatch(/^[a-f0-9]{64}$/);
  expect({
    projectId: actual.projectId, readId: actual.readId, kind: actual.kind, value: actual.value,
    activeChapterId: JSON.stringify(actual.activeChapterId),
    previousAgentWorkData: JSON.stringify(actual.previousAgentWorkData),
    canonical: JSON.stringify(actual.canonical),
  }).toEqual({
    projectId: request.projectId, readId: request.readId, kind: expected.kind, value: expected.value,
    activeChapterId: JSON.stringify(expected.activeChapterId),
    previousAgentWorkData: JSON.stringify(expected.previousAgentWorkData),
    canonical: JSON.stringify(expected.canonical),
  });
}

const sharedFirst = { id: "w-shared", episodeId: "chapter-1", content: "shared previous" };
const c1Scenarios: ReadonlyArray<{
  readonly name: string;
  readonly build: (root: string) => Layout;
  readonly mirror?: string;
  readonly chapters: readonly string[];
}> = [
  {
    name: "带章索引的常规库(上一章有 agentWorkData)", build: regular(), mirror: "chapter-002.md", chapters: CHAPTER_IDS,
  },
  {
    name: "上一章没有 agentWorkData",
    build: windowed(without(regularShards(), PREVIOUS_WORK_SHARD)), chapters: CHAPTER_IDS,
  },
  {
    name: "根层 agent-work-data-shared 片里有上一章的条目(排在章片之前)",
    build: windowed(without(regularShards(), PREVIOUS_WORK_SHARD).map((shard) => shard.name === SHARED_WORK_SHARD
      ? { name: shard.name, state: { agentWorkData: [sharedFirst, { id: "w0", content: "no chapter" }] } } : shard)),
    chapters: CHAPTER_IDS,
  },
  {
    name: "根层 agent-work-data-shared 片里有上一章的条目(排在章片之后)",
    build: windowed([...without(regularShards(), SHARED_WORK_SHARD),
      { name: SHARED_WORK_SHARD, state: { agentWorkData: [{ id: "w0", content: "no chapter" }, sharedFirst] } }]),
    chapters: CHAPTER_IDS,
  },
  {
    name: "别章片带着非数组的 agentWorkData,且是最后一个带这个键的片(覆盖,结果应是空)",
    build: windowed([...regularShards(), { name: OVERRIDING_WORK_SHARD, state: { agentWorkData: { not: "an array" } } }]),
    chapters: CHAPTER_IDS,
  },
  {
    name: "非数组的 agentWorkData 在中间,后面还有数组片(只留后面的)",
    build: windowed([...regularShards(), { name: OVERRIDING_WORK_SHARD, state: { agentWorkData: { not: "an array" } } },
      { name: LATE_WORK_SHARD, state: { agentWorkData: [{ id: "w-late", episodeId: "chapter-1", content: "late previous" },
        { id: "w-late-current", episodeId: "chapter-2", content: "late current" }] } }]),
    chapters: CHAPTER_IDS,
  },
  {
    name: "清单没登记激活章(回落索引首章)",
    build: windowed(regularShards(), null), chapters: CHAPTER_IDS,
  },
  {
    name: "没有章索引的全量分片布局", build: sharded({ shards: fullLayoutShards() }), mirror: "chapter-002.md", chapters: CHAPTER_IDS,
  },
  {
    name: "旧单文件", build: legacyStore(fullState()), mirror: "chapter-002.md", chapters: CHAPTER_IDS,
  },
  {
    name: "空项目", build: emptyProject(), chapters: [],
  },
];

describe("C1 返回值与改前算法的尺子逐字节相同", { timeout: 60_000 }, () => {
  it.each(c1Scenarios.map((scenario) => [scenario.name, scenario] as const))("C1 存盘矩阵:%s", (_name, scenario) => {
    const f = fixture(scenario.build, scenario.mirror);
    // 请求:不带章号;带各个已登记的章(本章、别章都有)
    for (const request of [f.request, ...scenario.chapters.map((chapterId) => ({ ...f.request, chapterId }))]) {
      expectSameAsBefore(request, f.layout);
    }
  });

  it("C1 请求矩阵:首章为激活章(无上一章)、带不存在的章号(两边抛同一条错)", () => {
    const f = fixture(regular(), "chapter-002.md");
    for (const chapterId of CHAPTER_IDS) expectSameAsBefore({ ...f.request, chapterId }, f.layout);
    expectSameAsBefore({ ...f.request, chapterId: "not-registered" }, f.layout);
    const empty = fixture(emptyProject());
    expectSameAsBefore({ ...empty.request, chapterId: "chapter-1" }, empty.layout);
  });

  it("C1 override 那一格:别章片带着非数组的 agentWorkData 时上一章的工作是空数组", () => {
    pastQuietWindow();
    const f = fixture(windowed([...regularShards(), { name: OVERRIDING_WORK_SHARD, state: { agentWorkData: { not: "an array" } } }]));
    expect(captureStudioWorkflowWindow(f.request, f.allLocations).response.previousAgentWorkData).toEqual([]);
  });
});

// ---------------------------------------------------------------- C2–C5(对照例:改前改后都要绿)

describe("C2 读的次数与次序不变", { timeout: 30_000 }, () => {
  const names = regularShards().map((shard) => shard.name);
  const sample = ["manifest.json", ...names, "manifest.json", ...names, "manifest.json"];

  it("C2 读窗口一回(未实测的文件系统上,复核读照旧读字节):每片开 2 次、清单开 3 次,次序是「清单、各片、清单」", () => {
    pastQuietWindow();
    // 未实测的文件系统上不信属性签名(1214 D):读数与 D 之前相同。实测的文件系统上见下面「D」那一组。
    filesystemType(24);
    const f = fixture(regular(), "chapter-002.md");
    const store = f.layout.shardDirectory!;
    const opened = watchOpens();
    captureStudioWorkflowWindow(f.request, f.allLocations);
    const inStore = opened.filter((file) => file.startsWith(`${store}${path.sep}`)).map((file) => path.relative(store, file));
    // 采样器首读加复核读之后不再整库重采(1214 C):读窗口一回与全文式采样同一个次序。
    expect(inStore).toEqual(sample);
    expect(inStore.filter((name) => name === "manifest.json")).toHaveLength(3);
    for (const name of names) expect(inStore.filter((entry) => entry === name)).toHaveLength(2);
  });

  it("C2 全文式采样的打开次序等于写死的清单(清单、各片、清单、各片、清单)", () => {
    const f = fixture(regular());
    const store = f.layout.shardDirectory!;
    const opened = watchOpens();
    captureStudioWorkflowSnapshot(store);
    expect(opened.filter((file) => file.startsWith(`${store}${path.sep}`)).map((file) => path.relative(store, file))).toEqual(sample);
  });
});

// ---------------------------------------------------------------- D(实测文件系统上复核读只比属性签名;1214)

describe("D 实测的文件系统上,采样的复核读只比属性签名", { timeout: 30_000 }, () => {
  const names = regularShards().map((shard) => shard.name);

  beforeAll(() => {
    if (!mtimeRoundTrip.exact) {
      // eslint-disable-next-line no-console -- 跳过原因须明示(默认报告器不列跳过原因),带上实测读数
      console.warn(`[window-snapshot] 本机文件系统上修改时刻拨不回原值(atime/mtime 改前 ${mtimeRoundTrip.before} 读回 ${mtimeRoundTrip.after}):依赖这一前提的用例跳过`);
    }
  });

  it("D 读窗口一回:每片只开 1 次、清单开 3 次,次序是「清单、各片、清单」", () => {
    pastQuietWindow();
    filesystemType(26);
    const f = fixture(regular(), "chapter-002.md");
    const store = f.layout.shardDirectory!;
    const opened = watchOpens();
    captureStudioWorkflowWindow(f.request, f.allLocations);
    const inStore = opened.filter((file) => file.startsWith(`${store}${path.sep}`)).map((file) => path.relative(store, file));
    // 复核读只 lstat 比签名(设备号、inode、长度、修改时刻、变更时刻、连接数),不再读;清单三遍照读(清单会被原地改写,拦它的只有原文)。
    expect(inStore).toEqual(["manifest.json", ...names, "manifest.json", "manifest.json"]);
    for (const name of names) expect(inStore.filter((entry) => entry === name)).toHaveLength(1);
  });

  it("D 退路开着(MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD=1):回到每片 2 次、清单 3 次", () => {
    vi.stubEnv("MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD", "1");
    pastQuietWindow();
    filesystemType(26);
    const f = fixture(regular(), "chapter-002.md");
    const store = f.layout.shardDirectory!;
    const opened = watchOpens();
    captureStudioWorkflowWindow(f.request, f.allLocations);
    const inStore = opened.filter((file) => file.startsWith(`${store}${path.sep}`)).map((file) => path.relative(store, file));
    expect(inStore).toEqual(["manifest.json", ...names, "manifest.json", ...names, "manifest.json"]);
  });

  it.skipIf(!mtimeRoundTrip.exact)(
    "D 首读之后、复核读之前片被原地改写并拨回修改时刻(变更时刻动了)→ 报采样期间变了,不交回采样",
    () => {
      filesystemType(26);
      const f = fixture(regular(), "chapter-002.md");
      const target = path.join(f.layout.shardDirectory!, OTHER_SHARD);
      // 这一片首读的描述符关上之后动手:这时它读过了,复核遍还没到。
      const open = fs.openSync;
      const close = fs.closeSync;
      let targetDescriptor: number | null = null;
      let rewritten = false;
      vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
        const descriptor = open(file, flags, mode);
        if (file === target) targetDescriptor = descriptor;
        return descriptor;
      });
      vi.spyOn(fs, "closeSync").mockImplementation(((...args: Parameters<typeof fs.closeSync>) => {
        if (args[0] === targetDescriptor && !rewritten) { rewritten = true; rewriteInPlace(target); }
        return close(...args);
      }) as typeof fs.closeSync);
      expect(() => captureStudioWorkflowWindow(f.request, f.allLocations))
        .toThrow(/Snapshot file changed during capture: chapters\/chapter-3\/storyboards-002-6565\.json/);
    });

  it("D 复核读时这一片的 inode 已经换了、时刻读数却照旧(伪造)→ 也报采样期间变了:签名里有 inode", () => {
    filesystemType(26);
    const f = fixture(regular(), "chapter-002.md");
    const target = path.join(f.layout.shardDirectory!, OTHER_SHARD);
    const open = fs.openSync;
    const close = fs.closeSync;
    const lstat = fs.lstatSync;
    // 这一片首读的描述符关上之后,对它的 lstat 报一个 inode 不同的读数,其余照旧。
    let targetDescriptor: number | null = null;
    let read = false;
    vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
      const descriptor = open(file, flags, mode);
      if (file === target) targetDescriptor = descriptor;
      return descriptor;
    });
    vi.spyOn(fs, "closeSync").mockImplementation(((...args: Parameters<typeof fs.closeSync>) => {
      if (args[0] === targetDescriptor) { targetDescriptor = null; read = true; }
      return close(...args);
    }) as typeof fs.closeSync);
    vi.spyOn(fs, "lstatSync").mockImplementation(((...args: Parameters<typeof fs.lstatSync>) => {
      const stat = lstat(...args) as fs.Stats;
      return read && args[0] === target ? Object.defineProperty(Object.create(stat), "ino", { value: stat.ino + 1 }) : stat;
    }) as typeof fs.lstatSync);
    expect(() => snapshotModule.captureStudioWorkflowWindowSnapshot(f.layout.shardDirectory!)).toThrow(/Snapshot file changed during capture: /);
  });

  /**
   * 与 R6 例三同一种改动:各片都首读过之后(清单第二遍打开之前)把 OTHER_SHARD 同长改了内容,lstat/fstat 对它仍报改之前的读数。
   * 回来改动之前的字节,与一个做采样的函数。
   */
  function forgedAfterFirstRead() {
    const f = fixture(regular(), "chapter-002.md");
    const store = f.layout.shardDirectory!;
    const target = path.join(store, OTHER_SHARD);
    const original = fs.readFileSync(target);
    const corrupt = () => fs.writeFileSync(target,
      Buffer.from(original.toString("utf8").replace("second shard of the chapter", "second shard lf the chapter")));
    const lstat = fs.lstatSync;
    const fstat = fs.fstatSync;
    const close = fs.closeSync;
    const unchangedStat = lstat(target);
    // 描述符号会被复用(逐个打开、读完即关),所以只在这一片打开着的时候认它。
    let targetDescriptor: number | null = null;
    let manifestOpens = 0;
    const open = fs.openSync;
    vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
      if (file === manifestPath(store) && ++manifestOpens === 2) corrupt();
      const descriptor = open(file, flags, mode);
      if (file === target) targetDescriptor = descriptor;
      return descriptor;
    });
    vi.spyOn(fs, "closeSync").mockImplementation(((...args: Parameters<typeof fs.closeSync>) => {
      if (args[0] === targetDescriptor) targetDescriptor = null;
      return close(...args);
    }) as typeof fs.closeSync);
    vi.spyOn(fs, "lstatSync").mockImplementation(((...args: Parameters<typeof fs.lstatSync>) =>
      args[0] === target ? unchangedStat : lstat(...args)) as typeof fs.lstatSync);
    vi.spyOn(fs, "fstatSync").mockImplementation(((...args: Parameters<typeof fs.fstatSync>) =>
      args[0] === targetDescriptor ? unchangedStat : fstat(...args)) as typeof fs.fstatSync);
    return { original, capture: () => snapshotModule.captureStudioWorkflowWindowSnapshot(store) };
  }

  it("D 边界:实测的文件系统上,改动者连 lstat/fstat 的读数也伪造成原样时复核读认不出——交回的是首读时那批字节的摘要", () => {
    // 设计第 13 节写明会漏的一类:能伪造变更时刻的写者。真实的 APFS 上原地改写一定动变更时刻(上一条例),这里是造出来的情形。
    filesystemType(26);
    const forged = forgedAfterFirstRead();
    const captured = forged.capture();
    expect(captured.shards.find((shard) => shard.name === OTHER_SHARD)?.sha256)
      .toBe(crypto.createHash("sha256").update(forged.original).digest("hex"));
  });

  it("D 退路开着:同一种伪造改动靠复核读的 sha256 认得出", () => {
    vi.stubEnv("MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD", "1");
    filesystemType(26);
    expect(() => forgedAfterFirstRead().capture()).toThrow(/Snapshot file changed during capture: /);
  });
});

describe("C3 指纹语义", { timeout: 30_000 }, () => {
  it("C3 内容不变读两次指纹相同;改一片指纹就变,value 不变", () => {
    pastQuietWindow();
    const f = fixture(regular(), "chapter-002.md");
    const first = captureStudioWorkflowWindow(f.request, f.allLocations).response;
    const second = captureStudioWorkflowWindow(f.request, f.allLocations).response;
    expect(second.fingerprint).toBe(first.fingerprint);
    expect(second.value).toBe(first.value);
    const target = path.join(f.layout.shardDirectory!, OTHER_SHARD);
    fs.writeFileSync(target, fs.readFileSync(target, "utf8").replace("second shard of the chapter", "second shard of a chapter"));
    const third = captureStudioWorkflowWindow(f.request, f.allLocations).response;
    expect(third.value).toBe(first.value);
    expect(third.fingerprint).not.toBe(first.fingerprint);
  });
});

describe("C4 捕获的形状", { timeout: 30_000 }, () => {
  it("C4 返回值六项不变、能 JSON.stringify", () => {
    pastQuietWindow();
    const f = fixture(regular(), "chapter-002.md");
    const capture = captureStudioWorkflowWindow(f.request, f.allLocations);
    expect(Object.keys(capture).sort()).toEqual(["canonicalFile", "layout", "project", "registeredIdentities", "response", "snapshot"].sort());
    expect(Object.keys(capture.response))
      .toEqual(["projectId", "readId", "kind", "value", "activeChapterId", "previousAgentWorkData", "canonical", "fingerprint"]);
    const roundTrip = JSON.parse(JSON.stringify(capture)) as { snapshot: { shards: unknown[] } & Record<string, unknown> };
    expect(roundTrip.snapshot.shards).toHaveLength(regularShards().length);
    expect(roundTrip.snapshot).toMatchObject({ shardDirectory: f.layout.shardDirectory, version: VERSION, consistency: "sampled-byte-stable" });
    expect(capture.registeredIdentities).toHaveLength(regularShards().length + 1);
  });
});

describe("C5 读窗口层的清单漂移", { timeout: 30_000 }, () => {
  const names = regularShards().map((shard) => shard.name);
  const drifts: ReadonlyArray<readonly [string, (store: string) => void]> = [
    ["清单原地追加一个换行", (store) => fs.appendFileSync(manifestPath(store), "\n")],
    ["增登记", (store) => {
      writeFile(path.join(store, "extra-001-z9z9.json"), shardRaw({}));
      reregister(store, [...names, "extra-001-z9z9.json"]);
    }],
    ["退登记", (store) => reregister(store, names.filter((name) => name !== OTHER_SHARD))],
  ];
  // 1214 C 起采样器读完之后不再整库重采:采样之后、返回之前清单漂移,读窗口交回采样时的样子,自己不拦;
  // 拦它在保存入口(进项目门那次比对清单原文),见 studio-workflow-main-save.test.ts。原先这里断言读窗口拒。
  it.each(drifts)("C5 采样之后、返回之前 %s(清单同一个 inode)→ 读窗口照采样时的样子返回,下一回才看得出", (_kind, drift) => {
    pastQuietWindow();
    const f = fixture(regular(), "chapter-002.md");
    const store = f.layout.shardDirectory!;
    const before = fs.lstatSync(manifestPath(store));
    const sampled = fs.readFileSync(manifestPath(store), "utf8");
    const read = fs.readFileSync;
    let changed = false;
    // 在正文镜像读完后动手:这时采样与第一遍身份登记都已做完。
    vi.spyOn(fs, "readFileSync").mockImplementation((...args: Parameters<typeof fs.readFileSync>) => {
      const result = read(...args);
      if (!changed && typeof args[0] === "number" && String(result).startsWith("# second")) {
        changed = true;
        drift(store);
      }
      return result;
    });
    const capture = captureStudioWorkflowWindow(f.request, f.allLocations);
    expect(changed).toBe(true);
    expect(capture.snapshot!.manifest.raw).toBe(sampled);
    expect(capture.snapshot!.shards.map((shard) => shard.name)).toEqual(names);
    expect(fs.lstatSync(manifestPath(store)).ino).toBe(before.ino);
    expect(fs.readFileSync(manifestPath(store), "utf8")).not.toBe(sampled);
  });
});
