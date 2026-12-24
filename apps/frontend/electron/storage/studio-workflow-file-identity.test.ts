// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { planStudioWorkflowShards, STUDIO_WORKFLOW_SHARD_LAYOUT } from "../../lib/storage/studio-workflow-shards";
import { createStudioWorkflowMainSaveService } from "./studio-workflow-main-save";
import { createStudioWorkflowDirectoryListings, probeStudioWorkflowAttribute } from "./studio-workflow-path-probe";
import { createStudioWorkflowProjectGate } from "./studio-workflow-project-gate";
import { captureStudioWorkflowWindow } from "./studio-workflow-read-window";
import { recycleSupersededStudioWorkflowShards } from "./studio-workflow-shard-recycle";

/**
 * 文件身份按 64 位精确读(1225)。NTFS 的文件号 = 高 16 位记录序号 + 低 48 位记录号;一条记录用到第 32 次,数值就超过 2^53,
 * JS 数字在这一段只能表示偶数,相邻两条记录上的两个文件会被读成同一个数。1225 Windows 真库(卷号 1996075154)上就是这一对:
 * chapters/chapter-808/entity-extractions-001-d97a1cc0.json 与 chapters/chapter-809/entity-extractions-001-776edfeb.json,
 * 只差最后一位,应用把它们当成同一件的别名,整个项目读不了。
 * APFS 上造不出这样的文件号,所以在系统调用这一层换读数:照调用方要的读法给(要精确读法给精确值,要普通读法给普通数字)。
 * 普通数字读法下这一对读出来相等,所以这几条在修复前是红的。
 */
const NEIGHBOURS = [9288674232607972n, 9288674232607973n] as const;

const fixtures = createStorageTestFixtures();
afterEach(() => vi.restoreAllMocks());

type AnyStat = fs.Stats | fs.BigIntStats;
type Reading = { bigint?: boolean } | undefined;

/** 同一份读数,只把文件号换掉:类型跟着原读数走(精确读法给 bigint,普通读法给 number——普通读法下这一对相等,正是要复现的)。 */
function withFileNumber(stat: AnyStat, ino: bigint): AnyStat {
  return Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { ino: typeof stat.ino === "bigint" ? ino : Number(ino) });
}

/** 一次按调用方给的读法读(`bigint` 开关照传)。Node 的重载只认字面量,这里按运行时的开关转一道。 */
type Read = (target: string, options: Reading) => AnyStat;
const readWith = (call: typeof fs.lstatSync): Read => (target, options) => call(target, options as never);

/**
 * 从这一刻起,凡是对 targets 里的路径做 lstat / stat / fstat(fstat 认打开它时记下的路径),交回的读数由 answer 给;
 * 别的路径、认不出的描述符照旧。real 是原来那一次读。
 */
function answerStats(targets: ReadonlySet<string>, answer: (target: string, real: () => AnyStat, options: Reading) => AnyStat): void {
  const lstat = readWith(fs.lstatSync);
  const stat = readWith(fs.statSync);
  const realFstat = fs.fstatSync;
  const fstat = (descriptor: number, options: Reading): AnyStat => realFstat(descriptor, options as never);
  const open = fs.openSync;
  const descriptors = new Map<number, string>();
  const read = (target: string, real: () => AnyStat, options: Reading): AnyStat =>
    targets.has(target) ? answer(target, real, options) : real();
  vi.spyOn(fs, "openSync").mockImplementation(((...args: Parameters<typeof fs.openSync>) => {
    const descriptor = open(...args);
    if (typeof args[0] === "string") descriptors.set(descriptor, args[0]);
    return descriptor;
  }) as typeof fs.openSync);
  vi.spyOn(fs, "lstatSync").mockImplementation(((target: fs.PathLike, options?: { bigint?: boolean }) =>
    read(String(target), () => lstat(String(target), options), options)) as unknown as typeof fs.lstatSync);
  vi.spyOn(fs, "statSync").mockImplementation(((target: fs.PathLike, options?: { bigint?: boolean }) =>
    read(String(target), () => stat(String(target), options), options)) as unknown as typeof fs.statSync);
  vi.spyOn(fs, "fstatSync").mockImplementation(((descriptor: number, options?: { bigint?: boolean }) =>
    read(descriptors.get(descriptor) ?? "", () => fstat(descriptor, options), options)) as unknown as typeof fs.fstatSync);
}

/** 读数还是路径自己的,只把文件号换成给定的那一个。 */
function restateFileNumbers(files: ReadonlyMap<string, bigint>): void {
  answerStats(new Set(files.keys()), (target, real) => withFileNumber(real(), files.get(target)!));
}

/** 读数一律取 model 那一个文件的(长度、时刻、连接数都相同),只把文件号换成给定的那一个。 */
function answerTwinsOf(model: string, files: ReadonlyMap<string, bigint>): void {
  // 先记下原来的 lstat:answerStats 一装上替换,fs.lstatSync 就不是它了。
  const lstat = readWith(fs.lstatSync);
  answerStats(new Set(files.keys()), (target, _real, options) => withFileNumber(lstat(model, options), files.get(target)!));
}

const CHAPTERS = [
  { id: "chapter-1", index: 1, title: "first", sourceText: "body1 of the first chapter" },
  { id: "chapter-2", index: 2, title: "second", sourceText: "body2 of the second chapter" },
];
const ADJACENT = ["core-001-a1a1.json", "materials-001-b1b1.json"] as const;

/** 两章的常规分片库,激活 chapter-2;根层两片就是要换成相邻文件号的那一对。 */
function store(): { root: string; store: string; names: string[] } {
  const root = fs.realpathSync(fixtures.makeDir("studio-file-identity-"));
  const store = path.join(root, "store", "studio-workflow");
  const write = (relative: string, raw: string) => {
    fs.mkdirSync(path.dirname(path.join(store, relative)), { recursive: true });
    fs.writeFileSync(path.join(store, relative), raw);
  };
  const shards: Array<readonly [string, Record<string, unknown>]> = [
    [ADJACENT[0], { sourceBible: { title: "core" }, activeChapterId: "chapter-2", workflowConfig: { grade: "a" } }],
    [ADJACENT[1], { materials: [{ id: "global", name: "iron" }] }],
    ["chapters/chapter-1/novel-chapters-001-d1d1.json", { novelChapters: [CHAPTERS[0]] }],
    ["chapters/chapter-2/novel-chapters-001-1212.json", { novelChapters: [CHAPTERS[1]] }],
    ["chapters/chapter-2/storyboards-001-3232.json", { storyboards: [{ id: "s2", episodeId: "chapter-2" }] }],
  ];
  for (const [name, state] of shards) write(name, `${JSON.stringify({ state, version: 7 })}\n`);
  write("manifest.json", `${JSON.stringify({
    layout: "studio-workflow-shards-v1", version: 7, shards: shards.map(([name]) => name),
    chapterIndex: CHAPTERS.map(({ id, index, title }) => ({ id, index, title })), activeChapterId: "chapter-2",
  }, null, 2)}\n`);
  return { root, store, names: shards.map(([name]) => name) };
}

const pairUnder = (directory: string, names: readonly [string, string]) =>
  new Map([[path.join(directory, names[0]), NEIGHBOURS[0]!], [path.join(directory, names[1]), NEIGHBOURS[1]!]]);

describe("文件身份按 64 位精确读:两个文件号只差最后一位、都在 2^53 以上,是两个文件", () => {
  it("属性签名:长度、时刻、连接数都相同、只有文件号相邻的两个文件,给出两个不同的签名", () => {
    const dir = fs.realpathSync(fixtures.makeDir("studio-file-identity-attribute-"));
    const model = path.join(dir, "model.json");
    const names = ["first.json", "second.json"] as const;
    for (const name of [model, ...names.map((name) => path.join(dir, name))]) fs.writeFileSync(name, "{}");
    const first = path.join(dir, names[0]);
    const second = path.join(dir, names[1]);
    answerTwinsOf(model, pairUnder(dir, names));
    // 夹具确实生效:精确读法下两个文件号就是那一对,普通读法下两者相等。
    expect(fs.lstatSync(first, { bigint: true }).ino).toBe(NEIGHBOURS[0]);
    expect(fs.lstatSync(second, { bigint: true }).ino).toBe(NEIGHBOURS[1]);
    expect(fs.lstatSync(first).ino).toBe(fs.lstatSync(second).ino);
    const listings = createStudioWorkflowDirectoryListings(() => 26);
    const [firstSignature, secondSignature] = [first, second].map((file) => probeStudioWorkflowAttribute(file, listings));
    expect(firstSignature).toBeTypeOf("string");
    expect(secondSignature).toBeTypeOf("string");
    expect(firstSignature).not.toBe(secondSignature);
  });

  it("读窗口:两个登记片落在相邻文件记录上,照旧读得出来", () => {
    const f = store();
    restateFileNumbers(pairUnder(f.store, ADJACENT));
    const captured = captureStudioWorkflowWindow({ projectId: "project", readId: "read-1" }, (() => ({ project: f.root })) as never);
    expect(captured.response.kind).toBe("project-shards");
    expect(captured.response.value).toContain('"id":"s2"');
    expect(captured.snapshot?.shards.map((shard) => shard.name)).toEqual(f.names);
    // 产品登记的身份就是那一对(登记次序:清单,然后各片按清单次序)。
    expect(captured.registeredIdentities[1]?.endsWith(`:${NEIGHBOURS[0]}`)).toBe(true);
    expect(captured.registeredIdentities[2]?.endsWith(`:${NEIGHBOURS[1]}`)).toBe(true);
  });

  it("项目登记:两个项目目录落在相邻文件记录上,不是同一个项目登记了两遍", () => {
    const first = fs.realpathSync(fixtures.makeDir("studio-file-identity-project-"));
    const second = fs.realpathSync(fixtures.makeDir("studio-file-identity-project-"));
    restateFileNumbers(new Map([[first, NEIGHBOURS[0]!], [second, NEIGHBOURS[1]!]]));
    const allLocations = (() => ({ first, second })) as never;
    const firstCapture = captureStudioWorkflowWindow({ projectId: "first", readId: "read-1" }, allLocations);
    const secondCapture = captureStudioWorkflowWindow({ projectId: "second", readId: "read-1" }, allLocations);
    expect(firstCapture.project.identity.endsWith(`:${NEIGHBOURS[0]}`)).toBe(true);
    expect(secondCapture.project.identity.endsWith(`:${NEIGHBOURS[1]}`)).toBe(true);
  });

  it("保存:两个登记片落在相邻文件记录上,窗口保存照旧发布", { timeout: 120_000 }, async () => {
    // 与 studio-workflow-main-save-recycle.test.ts 同一种夹具:规划器切出来的真分片;头两片换成相邻文件号。
    const pid = `project-${crypto.randomUUID()}`;
    const root = fs.realpathSync(fixtures.makeDir("studio-file-identity-save-"));
    const store = path.join(root, "store", "studio-workflow");
    const state = { activeChapterId: "chapter-2", sourceBible: "bible",
      novelChapters: [CHAPTERS[0], CHAPTERS[1]],
      storyboards: [{ id: "s1", episodeId: "chapter-1", text: "one" }, { id: "s2", episodeId: "chapter-2", text: "two" }] };
    const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 7 }), { emitChapterIndex: true });
    fs.mkdirSync(store, { recursive: true });
    for (const file of plan.files) {
      fs.mkdirSync(path.dirname(path.join(store, file.name)), { recursive: true });
      fs.writeFileSync(path.join(store, file.name), file.content);
    }
    fs.writeFileSync(path.join(store, "manifest.json"), JSON.stringify(plan.manifest));
    restateFileNumbers(new Map(plan.manifest.shards.slice(0, 2).map((name, index) => [path.join(store, name), NEIGHBOURS[index]!])));
    const allLocations = (() => ({ [pid]: root })) as never;
    const service = createStudioWorkflowMainSaveService({ gate: createStudioWorkflowProjectGate(allLocations), allLocations });
    const owner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true } as never;
    const response = await service.read({ projectId: pid, readId: crypto.randomUUID() }, owner);
    const value = JSON.parse(response.value!);
    value.state.storyboards = [{ id: "s2", episodeId: "chapter-2", text: "saved" }];
    const receipt = await service.save({ protocol: 1, projectId: pid, readId: response.readId, sourceToken: response.sourceToken!, requestId: "r1",
      predecessorRequestId: null, value: JSON.stringify(value) }, owner);
    expect(receipt).toMatchObject({ status: "published", reason: null });
  });

  it("回收:旧片与在用片落在相邻文件记录上,不是它的硬链接,照旧挪进回收目录", () => {
    const root = fs.realpathSync(fixtures.makeDir("studio-file-identity-recycle-"));
    const store = path.join(root, "store", "studio-workflow");
    fs.mkdirSync(store, { recursive: true });
    fs.writeFileSync(path.join(store, "kept.json"), "bytes of kept.json");
    fs.writeFileSync(path.join(store, "old.json"), "bytes of old.json");
    fs.writeFileSync(path.join(store, "manifest.json"), JSON.stringify({ layout: STUDIO_WORKFLOW_SHARD_LAYOUT, version: 1, shards: ["kept.json"] }));
    restateFileNumbers(pairUnder(store, ["kept.json", "old.json"]));
    expect(recycleSupersededStudioWorkflowShards({ projectRoot: root, shardDirectory: store, names: ["old.json"] })).toEqual({ moved: ["old.json"], failed: [] });
    expect(fs.existsSync(path.join(store, "old.json"))).toBe(false);
    expect(fs.existsSync(path.join(store, "kept.json"))).toBe(true);
  });
});
