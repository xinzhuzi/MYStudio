// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import type { StudioWorkflowWindowReadResponse, StudioWorkflowWindowSaveRequest } from "../../types/studio-workflow-window";
import { createStudioWorkflowMainSaveService } from "./studio-workflow-main-save";
import {
  closeStudioWorkflowSection,
  createStudioWorkflowDirectoryListings,
  probeStudioWorkflowSectionPath,
  studioWorkflowFileAttribute,
  studioWorkflowNtfsFilesystem,
} from "./studio-workflow-path-probe";
import { createStudioWorkflowProjectGate, type StudioWorkflowSessionOwner } from "./studio-workflow-project-gate";
import { captureStudioWorkflowWindowSnapshot } from "./studio-workflow-store-snapshot";

/**
 * Windows 的 NTFS 算在实测文件系统上(1226):三条快路径——目录列表缓存、段内快探、属性签名——在 NTFS 上照 APFS 一样开。
 * 前提在真 NTFS 上量过(任务 `12-26-win-save-ntfs-path-probe` 的 `research/evidence/win-probe-*.jsonl`):目录增删改名,目录的
 * 修改时刻与变更时刻每次都立刻变;ctime 是变更时刻,文件同长改写再把修改时刻拨回去也遮不住。
 *
 * 前面几组在各平台都跑:平台用建段时的参数给,文件号按需要改成 NTFS 的样子或 FAT / exFAT 的样子,`statfs` 如实报 0
 * (libuv 在 Windows 上恒报 0)。最后一组只在真 Windows 上跑——平台、文件号、目录时刻都是真的,保存服务里 Windows 专属的
 * 打开方式(`studioWorkflowSyncOpenFlags`)也要真的能用;在别的系统上把平台说成 win32 会让目录的落盘同步报 EISDIR,所以不模拟。
 * 这一组在 CI 上由打包作业里的一步跑(build.yml 的 build-win:Storage tests that only run on Windows),质量门在 ubuntu 上跑不到它。
 */

const fixtures = createStorageTestFixtures();
const onWindows = process.platform === "win32";
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

/** 64 位文件号的高 16 位:NTFS 放的是 MFT 记录的序号(在用的不为 0);FAT / exFAT 的文件号是目录项的字节偏移,够不到这里。 */
const SEQUENCE = 1n << 48n;

/** 目录安静满 5 秒才记、才用:夹具刚建,把墙钟拨快一小时;真钟上刚建的目录永远不算安静。 */
const pastQuietWindow = () => vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);

type Calls = Record<"lstat" | "realpath" | "readdir" | "statfs", string[]>;

/**
 * 把这台机器的文件系统说得像 Windows:`statfs` 一律报 0;文件号按 `shape` 改——"ntfs" 高 16 位放一个序号(真 NTFS 上高 16 位本来就是序号,
 * 真库里是 2 到 38;这里统一写成 1:形状相同,数值变了),"flat" 高 16 位清零。lstat、fstat、stat 三种读法一起改:采样器拿 lstat 的读数与
 * 打开后 fstat 的读数比身份,只改一种会对不上。顺手记下 lstat、realpath、readdir、statfs 各碰过哪些路径。
 */
function likeWindows(shape: "ntfs" | "flat") {
  const calls: Calls = { lstat: [], realpath: [], readdir: [], statfs: [] };
  const restamp = (stat: unknown): unknown => {
    if (!stat || typeof stat !== "object" || !("ino" in (stat as object))) return stat;
    const ino = (stat as { ino: bigint | number }).ino;
    const next = typeof ino === "bigint"
      ? (shape === "ntfs" ? (ino & (SEQUENCE - 1n)) | SEQUENCE : ino & (SEQUENCE - 1n))
      : (shape === "ntfs" ? (ino % 2 ** 48) + Number(SEQUENCE) : ino % 2 ** 48);
    return Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { ino: next });
  };
  const lstatSync = fs.lstatSync;
  const fstatSync = fs.fstatSync;
  const statSync = fs.statSync;
  const realpathSync: (target: fs.PathLike) => string = fs.realpathSync;
  const readdirSync: (target: fs.PathLike) => string[] = fs.readdirSync;
  vi.spyOn(fs, "lstatSync").mockImplementation(((...args: Parameters<typeof fs.lstatSync>) => {
    calls.lstat.push(String(args[0]));
    return restamp(lstatSync(...args));
  }) as unknown as typeof fs.lstatSync);
  vi.spyOn(fs, "fstatSync").mockImplementation(((...args: Parameters<typeof fs.fstatSync>) => restamp(fstatSync(...args))) as unknown as typeof fs.fstatSync);
  vi.spyOn(fs, "statSync").mockImplementation(((...args: Parameters<typeof fs.statSync>) => restamp(statSync(...args))) as unknown as typeof fs.statSync);
  vi.spyOn(fs, "realpathSync").mockImplementation(((...args: Parameters<typeof fs.realpathSync>) => {
    calls.realpath.push(String(args[0]));
    return realpathSync(args[0]);
  }) as unknown as typeof fs.realpathSync);
  vi.spyOn(fs, "readdirSync").mockImplementation(((target: fs.PathLike) => {
    calls.readdir.push(String(target));
    return readdirSync(target);
  }) as unknown as typeof fs.readdirSync);
  vi.spyOn(fs, "statfsSync").mockImplementation(((target: fs.PathLike) => {
    calls.statfs.push(String(target));
    return { type: 0 };
  }) as unknown as typeof fs.statfsSync);
  return { calls, clear: () => { for (const list of Object.values(calls)) list.length = 0; } };
}

/** 一处目录,里面三个片:段探的是它们。 */
function section() {
  const root = fixtures.makeDir("studio-ntfs-section-");
  const dir = path.join(root, "d");
  fs.mkdirSync(dir, { recursive: true });
  for (const name of ["a.json", "b.json", "c.json"]) fs.writeFileSync(path.join(dir, name), "{}");
  return { root, dir, file: (name: string) => path.join(dir, name) };
}

/** 与 `studio-workflow-main-save.test.ts` 同一份项目状态:两章,各有一片分镜、一片导演数据。 */
function projectState() {
  return { activeChapterId: "chapter-2", sourceBible: "bible", unknownKey: { keep: true },
    novelChapters: [{ id: "chapter-1", index: 1, title: "one", sourceText: "first body" },
      { id: "chapter-2", index: 2, title: "two", sourceText: "second body" }],
    storyboards: [{ id: "s1", episodeId: "chapter-1", text: "archived" }, { id: "s2", episodeId: "chapter-2", text: "current" }],
    agentWorkData: [{ id: "w1", episodeId: "chapter-1", content: "previous agent" }],
    materials: [{ id: "global", text: "shared" }] };
}

/** 一个按清单分好片的存盘目录。 */
function store() {
  const root = fs.realpathSync(fixtures.makeDir("workflow-ntfs-store-"));
  const dir = path.join(root, "store", "studio-workflow");
  const plan = planStudioWorkflowShards(JSON.stringify({ state: projectState(), version: 10 }), { emitChapterIndex: true });
  for (const file of plan.files) {
    fs.mkdirSync(path.dirname(path.join(dir, file.name)), { recursive: true });
    fs.writeFileSync(path.join(dir, file.name), file.content);
  }
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(plan.manifest));
  return { root, dir, plan };
}

/** 透传 spy,按路径数打开次数。 */
function watchOpens(...targets: string[]) {
  const opened = new Map<string, number>(targets.map((target) => [target, 0]));
  const openSync = fs.openSync;
  vi.spyOn(fs, "openSync").mockImplementation(((...args: Parameters<typeof fs.openSync>) => {
    const target = String(args[0]);
    if (opened.has(target)) opened.set(target, opened.get(target)! + 1);
    return openSync(...args);
  }) as unknown as typeof fs.openSync);
  return (target: string) => opened.get(target)!;
}

/** 真保存服务的夹具:做法与 `studio-workflow-main-save.test.ts` 相同(那份夹具在测试文件里,引不出来,这里照抄一份)。 */
function saveFixture() {
  const pid = `project-${crypto.randomUUID()}`;
  const root = fs.realpathSync(fixtures.makeDir("workflow-ntfs-save-"));
  const write = (name: string, value: string) => {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, value);
    return target;
  };
  const plan = planStudioWorkflowShards(JSON.stringify({ state: projectState(), version: 10 }), { emitChapterIndex: true });
  for (const file of plan.files) write(`store/studio-workflow/${file.name}`, file.content);
  const manifestPath = write("store/studio-workflow/manifest.json", JSON.stringify({ ...plan.manifest, unknownManifest: { keep: "raw own field" } }));
  const allLocations = () => ({ [pid]: root });
  const gate = createStudioWorkflowProjectGate(allLocations);
  const service = createStudioWorkflowMainSaveService({ gate, allLocations });
  const owner: StudioWorkflowSessionOwner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
  const read = (readId = crypto.randomUUID()) => service.read({ projectId: pid, readId }, owner);
  const request = (response: StudioWorkflowWindowReadResponse, requestId: string): StudioWorkflowWindowSaveRequest => {
    const value = JSON.parse(response.value!);
    value.state.storyboards = [{ id: "s2", episodeId: "chapter-2", text: requestId }];
    return { protocol: 1, projectId: pid, readId: response.readId, sourceToken: response.sourceToken!, requestId, predecessorRequestId: null, value: JSON.stringify(value) };
  };
  return { pid, root, plan, manifestPath, service, owner, read, request };
}

/** 这一笔既不改写也不新写的一片(第一章的片):保存全程只核对它。 */
function retainedShardPath(f: ReturnType<typeof saveFixture>, input: StudioWorkflowWindowSaveRequest) {
  const planned = new Set(planStudioWorkflowShards(input.value, { emitChapterIndex: true }).files.map((file) => file.name));
  const retained = f.plan.manifest.shards.find((name) => name.startsWith("chapters/chapter-1/") && !planned.has(name))!;
  return path.join(f.root, "store/studio-workflow", retained);
}

/** 日志改成 phase 那一次改名之后做一次 action。prepared:写包之前那次核对已过,落盘循环还没开始。 */
function afterJournal(f: ReturnType<typeof saveFixture>, phase: "prepared" | "committed", action: () => void) {
  const journal = path.join(f.root, ".studio-workflow-save-journal.json");
  const original = fs.renameSync;
  vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    const reached = String(to) === journal && JSON.parse(fs.readFileSync(from, "utf8")).phase === phase;
    original(from, to);
    if (reached) action();
  });
}

/** 原地改一片的内容(同一个 inode、同一个长度、仍是合法 JSON),再把修改时刻拨回原值;变更时刻拨不回去。 */
function rewriteInPlace(target: string) {
  const before = fs.statSync(target);
  const raw = fs.readFileSync(target, "utf8");
  const literal = /"([^"\\\n]{8,})"/.exec(raw)!;
  const changed = literal[1].endsWith("a") ? "b" : "a";
  const descriptor = fs.openSync(target, "r+");
  try { fs.writeSync(descriptor, `"${literal[1].slice(0, -1)}${changed}"`, literal.index, "utf8"); } finally { fs.closeSync(descriptor); }
  // 时刻按「秒(小数)」传:Node 传 Date 只回到毫秒,传小数才回到纳秒,否则修改时刻对不上、前提不成立。
  fs.utimesSync(target, before.atimeMs / 1000, before.mtimeMs / 1000);
  const after = fs.statSync(target);
  expect([after.ino, after.size, after.mtimeMs]).toEqual([before.ino, before.size, before.mtimeMs]);
  expect(after.ctimeMs).not.toBe(before.ctimeMs);
}

describe("Windows NTFS is on the measured filesystem by its file numbers (1226)", () => {
  it("gives a file's attribute signature, asking the filesystem type of nothing", () => {
    const f = section(); pastQuietWindow(); const w = likeWindows("ntfs");
    const listings = createStudioWorkflowDirectoryListings(undefined, "win32");
    const before = fs.lstatSync(f.file("a.json"), { bigint: true });
    expect(studioWorkflowFileAttribute(listings, f.dir, before)).not.toBeNull();
    expect(w.calls.statfs).toEqual([]);
  });

  it("reuses a quiet directory's listing: a later probe of another entry in it does not list it again", () => {
    const f = section(); pastQuietWindow(); const w = likeWindows("ntfs");
    const listings = createStudioWorkflowDirectoryListings(undefined, "win32");
    expect(probeStudioWorkflowSectionPath(f.file("a.json"), listings)?.isFile()).toBe(true);
    w.clear();
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    expect(w.calls.readdir).toEqual([]);
  });

  it("fast-probes a remembered directory: lstats the directory and the entry only, no resolution", () => {
    const f = section(); pastQuietWindow(); const w = likeWindows("ntfs");
    const listings = createStudioWorkflowDirectoryListings(undefined, "win32");
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    w.clear();
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    expect(w.calls.lstat).toEqual([f.dir, f.file("b.json")]);
    expect(w.calls.realpath).toEqual([]);
  });

  it("still probes whole a directory that changed inside the five-second quiet window", () => {
    // 真钟:夹具刚建,目录 5 秒之内动过。NTFS 上同一拍连改两次时刻不变(实测),所以安静期对它一样要有。
    const f = section(); const w = likeWindows("ntfs");
    const listings = createStudioWorkflowDirectoryListings(undefined, "win32");
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    w.clear();
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    expect(w.calls.realpath).toEqual([f.file("b.json")]);
    expect(w.calls.readdir).toContain(f.dir);
  });

  it("probes whole again a remembered directory that gained an entry since it was remembered, even once it is quiet again", () => {
    const realNow = Date.now.bind(Date);
    const f = section(); const w = likeWindows("ntfs");
    const clock = vi.spyOn(Date, "now").mockReturnValue(realNow() + 3_600_000);
    const listings = createStudioWorkflowDirectoryListings(undefined, "win32");
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    w.clear();
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    expect(w.calls.lstat).toEqual([f.dir, f.file("b.json")]);
    expect(w.calls.realpath).toEqual([]);
    // NTFS 的时刻粒度约 1 毫秒:夹具刚建完就再往里写,两次改动可能落进同一拍,目录的时刻就不动(真 Windows 上跑变异体时见过这一条
    // 因此变红,与被改坏的代码无关)。这里要试的是「目录变了之后」,所以先让真时钟走过几拍;墙钟在测试里被拨过,只能拿 performance.now 等。
    const ticks = performance.now() + 30;
    while (performance.now() < ticks) { /* let the clock tick */ }
    const rememberedDir = fs.lstatSync(f.dir, { bigint: true });
    // 应用往这个目录里新写了一片:目录的时刻跟着变,记下的那一笔不再是它。墙钟往前拨过 5 秒安静期也不认:认的是「还是记下的那个样子」。
    fs.writeFileSync(f.file("d.json"), "{}");
    const changedDir = fs.lstatSync(f.dir, { bigint: true });
    // 前提先验:目录的时刻确实动了。没动是时序问题,报在这一行,别让它看着像产品的问题。
    expect([changedDir.mtimeNs, changedDir.ctimeNs]).not.toEqual([rememberedDir.mtimeNs, rememberedDir.ctimeNs]);
    clock.mockReturnValue(realNow() + 7_200_000);
    w.clear();
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    expect(w.calls.realpath).toEqual([f.file("b.json")]);
    expect(w.calls.lstat).not.toEqual([f.dir, f.file("b.json")]);
  });

  it("probes a remembered directory whole again once it is no longer what was remembered, then remembers it again", () => {
    const f = section(); pastQuietWindow(); const w = likeWindows("ntfs");
    const listings = createStudioWorkflowDirectoryListings(undefined, "win32");
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    w.clear();
    // 记下了:第二次只 lstat 目录与片自己。
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    expect(w.calls.lstat).toEqual([f.dir, f.file("b.json")]);
    expect(w.calls.realpath).toEqual([]);
    // 目录的时刻变了(这里是人为拨动;应用往里写一片时一样会变):记下的那一笔作废,整条路径重新解析。
    const twoHoursAgo = new Date(Date.now() - 7_200_000);
    fs.utimesSync(f.dir, twoHoursAgo, twoHoursAgo);
    w.clear();
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    expect(w.calls.realpath).toEqual([f.file("b.json")]);
    expect(w.calls.lstat).not.toEqual([f.dir, f.file("b.json")]);
    // 重新记下之后又是快探。
    w.clear();
    expect(probeStudioWorkflowSectionPath(f.file("a.json"), listings)?.isFile()).toBe(true);
    expect(w.calls.lstat).toEqual([f.dir, f.file("a.json")]);
    expect(w.calls.realpath).toEqual([]);
  });

  it("is not measured on Windows when the file numbers are flat, as FAT and exFAT report them: no signature, every probe lists afresh", () => {
    const f = section(); pastQuietWindow(); const w = likeWindows("flat");
    const listings = createStudioWorkflowDirectoryListings(undefined, "win32");
    expect(studioWorkflowFileAttribute(listings, f.dir, fs.lstatSync(f.file("a.json"), { bigint: true }))).toBeNull();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    w.clear();
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    expect(w.calls.readdir).toContain(f.dir);
  });

  it("is not measured off Windows whatever the file numbers look like", () => {
    const f = section(); pastQuietWindow(); likeWindows("ntfs");
    const listings = createStudioWorkflowDirectoryListings(undefined, "darwin");
    expect(studioWorkflowFileAttribute(listings, f.dir, fs.lstatSync(f.file("a.json"), { bigint: true }))).toBeNull();
  });

  it("takes the old path on Windows again while MYSTUDIO_WORKFLOW_NTFS_SLOW_PATH=1 is set", () => {
    vi.stubEnv("MYSTUDIO_WORKFLOW_NTFS_SLOW_PATH", "1");
    const f = section(); pastQuietWindow(); const w = likeWindows("ntfs");
    const listings = createStudioWorkflowDirectoryListings(undefined, "win32");
    expect(studioWorkflowFileAttribute(listings, f.dir, fs.lstatSync(f.file("a.json"), { bigint: true }))).toBeNull();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    w.clear();
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    expect(w.calls.readdir).toContain(f.dir);
  });
});

describe("a sample under the Windows NTFS criterion", () => {
  it("opens each registered shard once: the reread compares attribute signatures instead of reading again", () => {
    const s = store(); likeWindows("ntfs");
    const name = s.plan.manifest.shards[0];
    const shard = path.join(s.dir, name);
    const opens = watchOpens(shard);
    const snapshot = captureStudioWorkflowWindowSnapshot(s.dir, undefined, createStudioWorkflowDirectoryListings(undefined, "win32"));
    expect(snapshot.shards.map((file) => file.name)).toContain(name);
    expect(opens(shard)).toBe(1);
  });

  it("opens each registered shard twice off the criterion: once to sample, once for the reread", () => {
    const s = store(); likeWindows("ntfs");
    const name = s.plan.manifest.shards[0];
    const shard = path.join(s.dir, name);
    const opens = watchOpens(shard);
    captureStudioWorkflowWindowSnapshot(s.dir, undefined, createStudioWorkflowDirectoryListings(undefined, "darwin"));
    expect(opens(shard)).toBe(2);
  });
});

describe("studioWorkflowNtfsFilesystem: platform, path shape and file number", () => {
  it("is true on Windows for a local path whose file number is 2^48 or more, false below it", () => {
    const directory = "E:\\IP\\MA\\store\\studio-workflow\\chapters";
    expect(studioWorkflowNtfsFilesystem("win32", directory, SEQUENCE)).toBe(true);
    // 真库根目录的文件号就是这一种(序号 1,记录号 5,539,623)。
    expect(studioWorkflowNtfsFilesystem("win32", directory, SEQUENCE + 5_539_623n)).toBe(true);
    expect(studioWorkflowNtfsFilesystem("win32", directory, SEQUENCE - 1n)).toBe(false);
    expect(studioWorkflowNtfsFilesystem("win32", directory, 0n)).toBe(false);
  });

  it.each(["darwin", "linux"] as const)("is false on %s whatever the file number looks like", (platform) => {
    expect(studioWorkflowNtfsFilesystem(platform, "/Volumes/Data/store", SEQUENCE + 7n)).toBe(false);
  });

  it("is false for a UNC path: a share is not judged by what its server's file numbers look like", () => {
    expect(studioWorkflowNtfsFilesystem("win32", "\\\\nas\\share\\store\\studio-workflow", SEQUENCE)).toBe(false);
  });
});

describe("the attribute signature under the Windows NTFS criterion", () => {
  it("changes when a file is rewritten in place with the same length and its modification time put back: the change time is in it", () => {
    const f = section(); likeWindows("ntfs");
    const listings = createStudioWorkflowDirectoryListings(undefined, "win32");
    const target = f.file("a.json");
    // 修改时刻钉在同一个固定值上,两次都是它;身份、长度、连接数也不变。只有变更时刻能说出这个文件动过。
    const pinned = new Date(Date.UTC(2020, 0, 1));
    fs.utimesSync(target, pinned, pinned);
    const before = fs.lstatSync(target, { bigint: true });
    const first = studioWorkflowFileAttribute(listings, f.dir, before);
    expect(first).not.toBeNull();
    // 等时钟走过一拍(NTFS 实测约 1 毫秒):同一拍里连改两次,时刻不变,那就不是这一条要试的了。
    const until = Date.now() + 30;
    while (Date.now() < until) { /* let the clock tick */ }
    const text = fs.readFileSync(target, "utf8");
    const descriptor = fs.openSync(target, "r+");
    try { fs.writeSync(descriptor, text.replace("{}", "[]"), 0, "utf8"); } finally { fs.closeSync(descriptor); }
    fs.utimesSync(target, pinned, pinned);
    const after = fs.lstatSync(target, { bigint: true });
    expect([after.dev, after.ino, after.size, after.mtimeNs, after.nlink]).toEqual([before.dev, before.ino, before.size, before.mtimeNs, before.nlink]);
    expect(after.ctimeNs).not.toBe(before.ctimeNs);
    expect(studioWorkflowFileAttribute(listings, f.dir, after)).not.toBe(first);
  });
});

describe("the real save service on Windows NTFS", { timeout: 120_000 }, () => {
  /** 这三条的前提:这台 Windows 的临时目录在 NTFS 上——文件号带着记录序号。不在的话,下面量到的就不是 NTFS 的行为。 */
  function requireNtfs(root: string) {
    expect(studioWorkflowNtfsFilesystem("win32", root, fs.lstatSync(root, { bigint: true }).ino)).toBe(true);
  }

  it.skipIf(!onWindows)("opens a retained registered shard 4 times in one published save, as on APFS (10 before)", async () => {
    const f = saveFixture(); requireNtfs(f.root); const a = await f.read(); const input = f.request(a, "ntfs-shard-count");
    const shardPath = retainedShardPath(f, input);
    const opens = watchOpens(shardPath);
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    // 两次采样各首读一遍(进项目门、出回执),复核读只 lstat 比签名;保存日志预检整读一遍并记下签名,之后四处核对都比签名;fsync 那一次打开照旧。
    expect(opens(shardPath)).toBe(4);
  });

  it.skipIf(!onWindows)("opens it 10 times again while MYSTUDIO_WORKFLOW_NTFS_SLOW_PATH=1 is set: the old path, whole", async () => {
    vi.stubEnv("MYSTUDIO_WORKFLOW_NTFS_SLOW_PATH", "1");
    const f = saveFixture(); requireNtfs(f.root); const a = await f.read(); const input = f.request(a, "ntfs-slow-path-count");
    const shardPath = retainedShardPath(f, input);
    const opens = watchOpens(shardPath);
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    expect(opens(shardPath)).toBe(10);
  });

  it.skipIf(!onWindows)("still refuses, without publishing, a retained shard rewritten in place with its modification time restored after preflight", async () => {
    const f = saveFixture(); requireNtfs(f.root); const a = await f.read(); const input = f.request(a, "ntfs-forged-mtime");
    const target = retainedShardPath(f, input);
    // 写包之前那次核对已过,落盘循环还没开始:同一个 inode、同一个长度、修改时刻拨回原值,只有变更时刻动了——NTFS 上它照样动(实测)。
    afterJournal(f, "prepared", () => rewriteInPlace(target));
    expect((await f.service.save(input, f.owner)).status).toBe("unknown");
    expect(JSON.parse(fs.readFileSync(f.manifestPath, "utf8")).shards).toEqual(f.plan.manifest.shards);
  });

  it.skipIf(!onWindows)("says so when the section closes if the parent of a remembered directory was swapped for a junction back to its own place", () => {
    // 目录联接(junction)在 Windows 上不要特权就能建(目录符号链接要),映射盘、还原工具都会留下它。lstat 把它报成链接、
    // realpath 解到它指的地方,与符号链接走同一条判据。这一条在 Mac 上由符号链接那一条用例盖着(studio-workflow-path-probe.test.ts)。
    const root = fs.realpathSync(fixtures.makeDir("studio-ntfs-junction-"));
    requireNtfs(root);
    const parent = path.join(root, "p");
    const dir = path.join(parent, "d");
    fs.mkdirSync(dir, { recursive: true });
    for (const name of ["a.json", "b.json", "c.json"]) fs.writeFileSync(path.join(dir, name), "{}");
    pastQuietWindow();
    const listings = createStudioWorkflowDirectoryListings();
    expect(probeStudioWorkflowSectionPath(path.join(dir, "a.json"), listings)?.isFile()).toBe(true);
    // 纯别名:`p` 现在是指回原来那个目录的联接。片所在的目录还是原来那个,记下的那一笔还对得上。
    const moved = path.join(root, "moved-p");
    fs.renameSync(parent, moved);
    fs.symlinkSync(moved, parent, "junction");
    // 前提先验:这台机器把联接报成链接。不是的话,量到的就不是这一条要试的。
    expect(fs.lstatSync(parent).isSymbolicLink()).toBe(true);
    // 段进行中照旧快探:读到的仍是同一份物理文件,整条路径没有解析过;「这一串不是别名」由段尾把关。
    const realpath = vi.spyOn(fs, "realpathSync");
    expect(probeStudioWorkflowSectionPath(path.join(dir, "b.json"), listings)?.ino).toBe(fs.lstatSync(path.join(moved, "d", "b.json"), { bigint: true }).ino);
    expect(realpath).not.toHaveBeenCalled();
    expect(() => closeStudioWorkflowSection(listings)).toThrow("Read requires canonical path segments, without alias");
  });
});
