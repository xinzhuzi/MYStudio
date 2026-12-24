// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import type { StudioWorkflowWindowReadResponse, StudioWorkflowWindowSaveRequest } from "../../types/studio-workflow-window";
import { createStudioWorkflowMainSaveService, type StudioWorkflowMainSaveContext } from "./studio-workflow-main-save";
import { createStudioWorkflowProjectGate, type StudioWorkflowSessionOwner } from "./studio-workflow-project-gate";
import { readStudioWorkflowWindow } from "./studio-workflow-read-window";
import { recycleSupersededStudioWorkflowShards, type SupersededShardRecycleInput } from "./studio-workflow-shard-recycle";

type Recycle = NonNullable<StudioWorkflowMainSaveContext["recycleSupersededShards"]>;

// 真发布照做，落盘之后、回执出来之前抛一次错：走「发布其实成了、后面的步骤抛了」那条失败路径。
const publishHooks = vi.hoisted(() => ({ after: null as null | (() => void) }));
vi.mock("./studio-workflow-save-journal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./studio-workflow-save-journal")>();
  return { ...actual,
    publishStudioWorkflowSaveBundleCooperative: async (...args: Parameters<typeof actual.publishStudioWorkflowSaveBundleCooperative>) => {
      await actual.publishStudioWorkflowSaveBundleCooperative(...args);
      publishHooks.after?.();
    } };
});

const fixtures = createStorageTestFixtures();

afterEach(() => { vi.restoreAllMocks(); publishHooks.after = null; });

function fixture(recycle?: Recycle) {
  const pid = `project-${crypto.randomUUID()}`;
  const root = fs.realpathSync(fixtures.makeDir("workflow-main-save-recycle-"));
  const write = (name: string, value: string) => {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, value);
    return target;
  };
  const state = { activeChapterId: "chapter-2", sourceBible: "bible", unknownKey: { keep: true },
    novelChapters: [{ id: "chapter-1", index: 1, title: "one", sourceText: "first body" },
      { id: "chapter-2", index: 2, title: "two", sourceText: "second body" }],
    storyboards: [{ id: "s1", episodeId: "chapter-1", text: "archived" }, { id: "s2", episodeId: "chapter-2", text: "current" }],
    agentWorkData: [{ id: "w1", episodeId: "chapter-1", content: "previous agent" }],
    materials: [{ id: "global", text: "shared" }] };
  const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 10 }), { emitChapterIndex: true });
  for (const file of plan.files) write(`store/studio-workflow/${file.name}`, file.content);
  const manifestPath = write("store/studio-workflow/manifest.json", JSON.stringify({ ...plan.manifest, unknownManifest: { keep: "raw own field" } }));
  const store = path.join(root, "store/studio-workflow");
  const recycleRoot = path.join(root, "backups", "store", "shard-trash");
  let locations: Record<string, string> = { [pid]: root };
  const allLocations = vi.fn(() => locations);
  const gate = createStudioWorkflowProjectGate(allLocations);
  const service = createStudioWorkflowMainSaveService({ gate, allLocations, ...(recycle ? { recycleSupersededShards: recycle } : {}) });
  let current = true;
  const owner: StudioWorkflowSessionOwner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => current };
  const read = (readId = crypto.randomUUID()) => service.read({ projectId: pid, readId }, owner);
  const request = (response: StudioWorkflowWindowReadResponse, requestId: string, text = requestId): StudioWorkflowWindowSaveRequest => {
    const value = JSON.parse(response.value!);
    value.state.storyboards = [{ id: "s2", episodeId: "chapter-2", text }];
    return { protocol: 1, projectId: pid, readId: response.readId, sourceToken: response.sourceToken!, requestId, predecessorRequestId: null, value: JSON.stringify(value) };
  };
  const disk = () => readStudioWorkflowWindow({ projectId: pid, readId: "verify" }, allLocations);
  /** 第二章（活动章）当前登记的分镜片：这笔窗口保存会把它替掉。 */
  const chapter2Storyboards = () => f.registeredOnDisk().find((name) => name.startsWith("chapters/chapter-2/storyboards-"))!;
  /** 第一章的分镜片：窗口保存不拥有别的章，照旧登记、原样留着。 */
  const chapter1Storyboards = plan.manifest.shards.find((name) => name.startsWith("chapters/chapter-1/storyboards-"))!;
  const bytesOf = (names: readonly string[]) =>
    new Map(names.map((name) => [name, fs.readFileSync(path.join(store, name), "utf8")] as const));
  const inStore = (name: string) => fs.existsSync(path.join(store, name));
  /** 回收目录里这一件的全文（任一时间戳目录下）；不在就返回 null。 */
  const trashed = (name: string) => {
    if (!fs.existsSync(recycleRoot)) return null;
    for (const stamp of fs.readdirSync(recycleRoot)) {
      const file = path.join(recycleRoot, stamp, name);
      if (fs.existsSync(file)) return fs.readFileSync(file, "utf8");
    }
    return null;
  };
  const registeredOnDisk = () => (JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { shards: string[] }).shards;
  const f = { pid, root, write, plan, manifestPath, store, recycleRoot, gate, service, owner, read, request, disk,
    chapter2Storyboards, chapter1Storyboards, bytesOf, inStore, trashed, registeredOnDisk,
    invalidate: () => { current = false; } };
  return f;
}

const sorted = (names: readonly string[]) => [...names].sort();
const namesOf = (calls: readonly [SupersededShardRecycleInput][]) => calls.map(([input]) => sorted(input.names));
/** 每件挪走之后：分片目录里没有它，回收目录里是同一份字节，清单登记的片全在。 */
function expectRecycled(f: ReturnType<typeof fixture>, names: readonly string[], bytes: ReadonlyMap<string, string>) {
  for (const name of names) {
    expect(f.inStore(name), name).toBe(false);
    expect(f.trashed(name), name).toBe(bytes.get(name));
  }
  for (const name of f.registeredOnDisk()) expect(f.inStore(name), name).toBe(true);
  expect(f.inStore(f.chapter1Storyboards)).toBe(true);
}

describe("a published save recycles the shards it superseded", { timeout: 120_000 }, () => {
  it("moves the shards a published window save replaced into backups/store/shard-trash/ and keeps every registered shard", async () => {
    const recycle = vi.fn(recycleSupersededStudioWorkflowShards);
    const f = fixture(recycle);
    const before = f.registeredOnDisk();
    const old = f.chapter2Storyboards();
    const bytes = f.bytesOf([old, f.chapter1Storyboards]);
    const response = await f.read();
    const receipt = await f.service.save(f.request(response, "r1"), f.owner);
    expect(receipt).toMatchObject({ status: "published", reason: null });
    expect(recycle).toHaveBeenCalledTimes(1);
    const input = recycle.mock.calls[0]![0];
    expect(fs.realpathSync(input.projectRoot)).toBe(f.root);
    expect(input.shardDirectory).toBe(f.store);
    expect(sorted(input.names)).toEqual([old]);
    expectRecycled(f, [old], bytes);
    expect(fs.readFileSync(path.join(f.store, f.chapter1Storyboards), "utf8")).toBe(bytes.get(f.chapter1Storyboards));
    // 被替掉的只有本章那一片：别的片一片不少，也不多出登记。
    expect(sorted(f.registeredOnDisk())).toEqual(sorted([...before.filter((name) => name !== old), f.chapter2Storyboards()]));
    expect(JSON.parse(f.disk().value!).state.storyboards).toEqual([{ id: "s2", episodeId: "chapter-2", text: "r1" }]);
  });

  it("does the same when the publication landed but a later step threw: the receipt stays published", async () => {
    const recycle = vi.fn(recycleSupersededStudioWorkflowShards);
    const f = fixture(recycle);
    const old = f.chapter2Storyboards();
    const bytes = f.bytesOf([old, f.chapter1Storyboards]);
    const response = await f.read();
    publishHooks.after = () => { publishHooks.after = null; throw new Error("terminal journal step failed after the manifest flip"); };
    const receipt = await f.service.save(f.request(response, "r1"), f.owner);
    expect(receipt).toMatchObject({ status: "published", reason: null });
    expect(recycle).toHaveBeenCalledTimes(1);
    expect(sorted(recycle.mock.calls[0]![0].names)).toEqual([old]);
    expectRecycled(f, [old], bytes);
    expect(JSON.parse(f.disk().value!).state.storyboards).toEqual([{ id: "s2", episodeId: "chapter-2", text: "r1" }]);
  });

  it("moves nothing when the save is not published", async () => {
    const recycle = vi.fn(recycleSupersededStudioWorkflowShards);
    const f = fixture(recycle);
    const a = await f.read(); const b = await f.read(); const c = await f.read();
    const old = f.chapter2Storyboards();
    const bytes = f.bytesOf([old]);
    const rejected = f.request(a, "rejected");
    const value = JSON.parse(rejected.value); value.state.activeChapterId = "chapter-1"; rejected.value = JSON.stringify(value);
    expect(await f.service.save(rejected, f.owner)).toMatchObject({ status: "not-published" });
    expect(recycle).not.toHaveBeenCalled();
    expect(f.inStore(old)).toBe(true);
    expect(await f.service.save(f.request(b, "stale-read"), f.owner)).toMatchObject({ status: "published" });
    expect(await f.service.save(f.request(c, "conflict"), f.owner)).toMatchObject({ status: "conflict" });
    // 只有中间那一笔发布了：回收只跟着它走一次。
    expect(recycle).toHaveBeenCalledTimes(1);
    expect(sorted(recycle.mock.calls[0]![0].names)).toEqual([old]);
    expectRecycled(f, [old], bytes);
  });

  it("moves nothing when the owner changed before the save applied", async () => {
    const recycle = vi.fn(recycleSupersededStudioWorkflowShards);
    const f = fixture(recycle);
    const response = await f.read();
    const pending = f.service.save(f.request(response, "owner-lost"), f.owner);
    f.invalidate();
    expect(await pending).toMatchObject({ status: "conflict", cause: "session-changed" });
    expect(recycle).not.toHaveBeenCalled();
    expect(f.inStore(f.chapter2Storyboards())).toBe(true);
    expect(fs.existsSync(f.recycleRoot)).toBe(false);
  });

  it("recycles after each publish of two chained per-chapter window saves from one read", async () => {
    // 应用里的常态：按章读一次，连着存两笔，第二笔接在第一笔后面。
    const recycle = vi.fn(recycleSupersededStudioWorkflowShards);
    const f = fixture(recycle);
    const first = f.chapter2Storyboards();
    const firstBytes = f.bytesOf([first]);
    const a = await f.service.read({ projectId: f.pid, readId: crypto.randomUUID(), chapterId: "chapter-2" }, f.owner);
    const one = f.request(a, "first", "r1");
    const two = f.request(a, "second", "r2"); two.predecessorRequestId = "first";
    const pendingOne = f.service.save(one, f.owner);
    const pendingTwo = f.service.save(two, f.owner);
    expect((await pendingOne).status).toBe("published");
    const middle = f.chapter2Storyboards();
    const middleBytes = f.bytesOf([middle]);
    expect((await pendingTwo).status).toBe("published");
    const last = f.chapter2Storyboards();
    expect(new Set([first, middle, last]).size).toBe(3);
    expect(namesOf(recycle.mock.calls)).toEqual([[first], [middle]]);
    expectRecycled(f, [first, middle], new Map([...firstBytes, ...middleBytes]));
    expect(f.trashed(last)).toBeNull();
    expect(JSON.parse(f.disk().value!).state.storyboards).toEqual([{ id: "s2", episodeId: "chapter-2", text: "r2" }]);
  });

  it("leaves files this save did not supersede exactly where they were", async () => {
    const recycle = vi.fn(recycleSupersededStudioWorkflowShards);
    const f = fixture(recycle);
    const strays = ["chapters/chapter-2/storyboards-never-registered.json", "chapters/chapter-1/storyboards-001-deadbeef.json", "stray-dir/note.json", "notes.txt"];
    for (const name of strays) f.write(`store/studio-workflow/${name}`, `stray bytes of ${name}`);
    const response = await f.read();
    expect((await f.service.save(f.request(response, "r1"), f.owner)).status).toBe("published");
    expect(recycle).toHaveBeenCalledTimes(1);
    for (const name of strays) {
      expect(sorted(recycle.mock.calls[0]![0].names)).not.toContain(name);
      expect(fs.readFileSync(path.join(f.store, name), "utf8")).toBe(`stray bytes of ${name}`);
    }
    expect(fs.existsSync(path.join(f.recycleRoot, "stray-dir"))).toBe(false);
  });

  it("does not call the recycler when the save supersedes no shard", async () => {
    const recycle = vi.fn(recycleSupersededStudioWorkflowShards);
    const f = fixture(recycle);
    const response = await f.read();
    // 原样提交盘上已有的内容：一片都没被替掉。
    const unchanged: StudioWorkflowWindowSaveRequest = { protocol: 1, projectId: f.pid, readId: response.readId,
      sourceToken: response.sourceToken!, requestId: "unchanged", predecessorRequestId: null, value: response.value! };
    expect((await f.service.save(unchanged, f.owner)).status).toBe("published");
    expect(recycle).not.toHaveBeenCalled();
    expect(sorted(f.registeredOnDisk())).toEqual(sorted(f.plan.manifest.shards));
    expect(fs.existsSync(f.recycleRoot)).toBe(false);
  });

  it("keeps the receipt published when a shard cannot be moved, leaves it in place, logs it and retries on the next publish", async () => {
    const recycle = vi.fn(recycleSupersededStudioWorkflowShards);
    const f = fixture(recycle);
    const first = f.chapter2Storyboards();
    const firstBytes = f.bytesOf([first]);
    fs.writeFileSync(path.join(f.root, "backups"), "not a directory");
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const a = await f.read();
    const receipt = await f.service.save(f.request(a, "r1"), f.owner);
    expect(receipt).toMatchObject({ status: "published", reason: null });
    expect(JSON.parse(f.disk().value!).state.storyboards).toEqual([{ id: "s2", episodeId: "chapter-2", text: "r1" }]);
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]![0])).toContain("保留原位");
    expect(fs.readFileSync(path.join(f.store, first), "utf8")).toBe(firstBytes.get(first));
    expect(f.trashed(first)).toBeNull();
    // 挪不动的那一片这一笔的清单已不再登记，下一次发布靠记下的名字接着挪。
    fs.unlinkSync(path.join(f.root, "backups"));
    const second = f.chapter2Storyboards();
    expect(second).not.toBe(first);
    const secondBytes = f.bytesOf([second]);
    const b = await f.read();
    expect((await f.service.save(f.request(b, "r2"), f.owner)).status).toBe("published");
    expect(recycle).toHaveBeenCalledTimes(2);
    expect(namesOf(recycle.mock.calls)).toEqual([[first], [first, second]]);
    expectRecycled(f, [first, second], new Map([...firstBytes, ...secondBytes]));
    // 第三笔：前两笔的旧片都挪成了，不再带着旧名字。
    const third = f.chapter2Storyboards();
    const thirdBytes = f.bytesOf([third]);
    const c = await f.read();
    expect((await f.service.save(f.request(c, "r3"), f.owner)).status).toBe("published");
    expect(namesOf(recycle.mock.calls)).toEqual([[first], [first, second], [third]]);
    expectRecycled(f, [first, second, third], new Map([...firstBytes, ...secondBytes, ...thirdBytes]));
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("keeps the receipt published when the recycler itself throws and retries those names on the next publish", async () => {
    let explode = true;
    const recycle = vi.fn<Recycle>((input) => {
      if (explode) throw new Error("recycler exploded");
      return recycleSupersededStudioWorkflowShards(input);
    });
    const f = fixture(recycle);
    const first = f.chapter2Storyboards();
    const firstBytes = f.bytesOf([first]);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const a = await f.read();
    expect((await f.service.save(f.request(a, "r1"), f.owner)).status).toBe("published");
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]![0])).toContain("保留原位");
    expect(JSON.parse(f.disk().value!).state.storyboards).toEqual([{ id: "s2", episodeId: "chapter-2", text: "r1" }]);
    expect(fs.readFileSync(path.join(f.store, first), "utf8")).toBe(firstBytes.get(first));
    explode = false;
    const second = f.chapter2Storyboards();
    const secondBytes = f.bytesOf([second]);
    const b = await f.read();
    expect((await f.service.save(f.request(b, "r2"), f.owner)).status).toBe("published");
    expect(namesOf(recycle.mock.calls)).toEqual([[first], [first, second]]);
    expectRecycled(f, [first, second], new Map([...firstBytes, ...secondBytes]));
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("moves nothing when the receipt is unknown: the publication could not be verified", async () => {
    const recycle = vi.fn(recycleSupersededStudioWorkflowShards);
    const f = fixture(recycle);
    const old = f.chapter2Storyboards();
    const bytes = f.bytesOf([old]);
    const retained = f.plan.manifest.shards.find((name) => name.startsWith("materials-"))!;
    const response = await f.read();
    publishHooks.after = () => {
      publishHooks.after = null;
      // 发布刚落盘，外部就把一片沿用的片整个换掉（换了文件本身，不只是内容）。
      const file = path.join(f.store, retained);
      fs.writeFileSync(`${file}.outside`, "rewritten from outside");
      fs.renameSync(`${file}.outside`, file);
    };
    const receipt = await f.service.save(f.request(response, "r1"), f.owner);
    expect(receipt).toMatchObject({ status: "unknown", cause: "unknown-image" });
    expect(recycle).not.toHaveBeenCalled();
    expect(fs.readFileSync(path.join(f.store, old), "utf8")).toBe(bytes.get(old));
    expect(fs.existsSync(f.recycleRoot)).toBe(false);
  });

  it("drops a name the next save registers again: it is neither passed to the recycler nor moved, and stops being retried", async () => {
    const recycle = vi.fn(recycleSupersededStudioWorkflowShards);
    const f = fixture(recycle);
    const first = f.chapter2Storyboards();
    const firstBytes = f.bytesOf([first]);
    fs.writeFileSync(path.join(f.root, "backups"), "not a directory");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const a = await f.read();
    expect((await f.service.save(f.request(a, "r1"), f.owner)).status).toBe("published");
    // 第二笔把分镜改回原样：规划器按内容哈希又给出原来那个片名。
    fs.unlinkSync(path.join(f.root, "backups"));
    const middle = f.chapter2Storyboards();
    const middleBytes = f.bytesOf([middle]);
    const b = await f.read();
    expect((await f.service.save(f.request(b, "unchanged", "current"), f.owner)).status).toBe("published");
    expect(f.registeredOnDisk()).toContain(first);
    expect(namesOf(recycle.mock.calls)).toEqual([[first], [middle]]);
    expect(fs.readFileSync(path.join(f.store, first), "utf8")).toBe(firstBytes.get(first));
    expect(f.trashed(first)).toBeNull();
    expectRecycled(f, [middle], middleBytes);
  });

  it("the main process hands the real recycler to the save service", () => {
    const main = fs.readFileSync(new URL("../main/main.ts", import.meta.url), "utf8");
    expect(main).toMatch(/\bimport\s*\{\s*recycleSupersededStudioWorkflowShards\s*\}\s*from\s*['"]\.\.\/storage\/studio-workflow-shard-recycle['"]/);
    expect(main).toMatch(/createStudioWorkflowMainSaveService\(\{[^}]*recycleSupersededShards:\s*recycleSupersededStudioWorkflowShards/);
  });
});
