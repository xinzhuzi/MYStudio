// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { STUDIO_WORKFLOW_SHARD_LAYOUT } from "../../lib/storage/studio-workflow-shards";
import {
  createSupersededShardRecycleRunner,
  recycleSupersededStudioWorkflowShards,
  supersededStudioWorkflowShardNames,
  type SupersededShardRecycle,
  type SupersededShardRecycleResult,
} from "./studio-workflow-shard-recycle";

const fixtures = createStorageTestFixtures();

afterEach(() => vi.restoreAllMocks());

/**
 * 一个最小的分片目录：manifest.json 只登记 registered 里的片；files 是盘上另有、没登记的片
 * （内容逐件给，缺省 `bytes of <名>`）。
 */
function fixture(registered: readonly string[], files: Record<string, string | null> = {}) {
  const root = fs.realpathSync(fixtures.makeDir("workflow-shard-recycle-"));
  const shardDirectory = path.join(root, "store/studio-workflow");
  const write = (relative: string, content: string) => {
    const target = path.join(shardDirectory, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
    return target;
  };
  for (const name of registered) write(name, `bytes of ${name}`);
  for (const [name, content] of Object.entries(files)) write(name, content ?? `bytes of ${name}`);
  write("manifest.json", JSON.stringify({ layout: STUDIO_WORKFLOW_SHARD_LAYOUT, version: 1, shards: registered }));
  const file = (relative: string) => path.join(shardDirectory, relative);
  const exists = (relative: string) => fs.existsSync(file(relative));
  const read = (relative: string) => fs.readFileSync(file(relative), "utf8");
  const recycleRoot = path.join(root, "backups", "store", "shard-trash");
  /** 回收目录里这一件的全文；回收目录或这一件不在就返回 null。 */
  const trashed = (relative: string) => {
    if (!fs.existsSync(recycleRoot)) return null;
    const stamps = fs.readdirSync(recycleRoot);
    expect(stamps, "回收目录下只该有一个时间戳目录").toHaveLength(1);
    expect(stamps[0]).toMatch(/^\d+$/);
    const target = path.join(recycleRoot, stamps[0]!, relative);
    return fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;
  };
  const recycle = (names: readonly string[]) =>
    recycleSupersededStudioWorkflowShards({ projectRoot: root, shardDirectory, names });
  return { root, shardDirectory, write, file, exists, read, recycleRoot, trashed, recycle };
}

describe("supersededStudioWorkflowShardNames", () => {
  it("lists what the previous manifest registered and the next one dropped, in order, each once", () => {
    expect(supersededStudioWorkflowShardNames(
      ["materials-a.json", "chapters/c1/storyboards-a.json", "chapters/c2/storyboards-a.json", "materials-a.json"],
      ["chapters/c2/storyboards-a.json", "materials-b.json", "materials-a.json"],
    )).toEqual(["chapters/c1/storyboards-a.json"]);
    expect(supersededStudioWorkflowShardNames([], ["a.json"])).toEqual([]);
    expect(supersededStudioWorkflowShardNames(["a.json"], [])).toEqual(["a.json"]);
  });
});

describe("recycleSupersededStudioWorkflowShards", () => {
  it("moves a superseded chapter shard into backups/store/shard-trash/<时间戳>/ with the same bytes and leaves registered shards alone", () => {
    const kept = "chapters/chapter-1/core-keep.json";
    const current = "chapters/chapter-2/storyboards-new.json";
    const old = "chapters/chapter-2/storyboards-old.json";
    const f = fixture([kept, current], { [old]: "old generation bytes" });
    expect(f.recycle([old])).toEqual({ moved: [old], failed: [] });
    expect(f.exists(old)).toBe(false);
    expect(f.trashed(old)).toBe("old generation bytes");
    expect(f.read(kept)).toBe(`bytes of ${kept}`);
    expect(f.read(current)).toBe(`bytes of ${current}`);
    expect(f.exists("manifest.json")).toBe(true);
  });

  it("moves a root-level shard the same way and keeps the relative path inside the recycle folder", () => {
    const f = fixture(["materials-new.json"], { "materials-old.json": "old materials" });
    expect(f.recycle(["materials-old.json"])).toEqual({ moved: ["materials-old.json"], failed: [] });
    expect(f.exists("materials-old.json")).toBe(false);
    expect(f.trashed("materials-old.json")).toBe("old materials");
    expect(f.read("materials-new.json")).toBe("bytes of materials-new.json");
  });

  it.each([
    "../escape.json", "/absolute.json", "manifest.json", "MANIFEST.json", "chapters/a/b/c.json", "chapters/a/b.txt",
    "a\\b.json", "chapters//x.json", "", "chapters/a/../x.json",
  ])("leaves a name that is not a safe shard path in place: %j", (name) => {
    const f = fixture(["a.json", "b.json"]);
    expect(f.recycle([name])).toEqual({ moved: [], failed: [name] });
    expect(f.read("a.json")).toBe("bytes of a.json");
    expect(f.read("b.json")).toBe("bytes of b.json");
    expect(fs.existsSync(f.recycleRoot)).toBe(false);
  });

  it("never reaches outside the shard directory for a traversing name", () => {
    const f = fixture(["a.json"]);
    const outside = path.join(f.root, "store", "escape.json");
    fs.writeFileSync(outside, "outside the shard directory");
    expect(f.recycle(["../escape.json"])).toEqual({ moved: [], failed: ["../escape.json"] });
    expect(fs.readFileSync(outside, "utf8")).toBe("outside the shard directory");
  });

  it("does not move a name the manifest on disk still registers", () => {
    const f = fixture(["a.json", "b.json"]);
    expect(f.recycle(["a.json"])).toEqual({ moved: [], failed: ["a.json"] });
    expect(f.read("a.json")).toBe("bytes of a.json");
    expect(fs.existsSync(f.recycleRoot)).toBe(false);
  });

  it.each([
    ["missing", null],
    ["empty", ""],
    ["not JSON", "{not json"],
    ["another layout", JSON.stringify({ layout: "another-layout", version: 1, shards: [] })],
    ["a broken shard list", JSON.stringify({ layout: STUDIO_WORKFLOW_SHARD_LAYOUT, version: 1, shards: ["../x.json"] })],
  ])("moves nothing when the manifest on disk cannot be read: %s", (_label, raw) => {
    const old = "materials-old.json";
    const f = fixture(["a.json"], { [old]: "old materials" });
    if (raw === null) fs.unlinkSync(f.file("manifest.json")); else f.write("manifest.json", raw);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(f.recycle([old, "materials-older.json"])).toEqual({ moved: [], failed: [old, "materials-older.json"] });
    expect(f.read(old)).toBe("old materials");
    expect(fs.existsSync(f.recycleRoot)).toBe(false);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it.skipIf(process.platform === "win32")("does not move a symbolic link (to a registered or an unregistered file, or dangling), a directory, a differently-cased alias or a hard link of a registered shard", () => {
    const f = fixture(["kept.json"], { "real.json": null, "free.json": null });
    const link = f.file("link.json");
    fs.symlinkSync("kept.json", link);
    const linkToFree = f.file("link-free.json");
    fs.symlinkSync("free.json", linkToFree);
    const dangling = f.file("dangling.json");
    fs.symlinkSync("nowhere.json", dangling);
    const directory = path.join(f.shardDirectory, "chapters", "chapter-9", "dir.json");
    fs.mkdirSync(directory, { recursive: true });
    const alias = f.file("alias.json");
    fs.linkSync(f.file("kept.json"), alias);
    // 大小写不敏感的盘上 KEPT.json 与登记片 kept.json 是同一个物理文件，改名挪走等于挪走在用的片。
    const cased = path.join(f.shardDirectory, "KEPT.json");
    const casedIsAlias = fs.existsSync(cased);
    const names = ["real.json", "link.json", "link-free.json", "dangling.json", "free.json", "chapters/chapter-9/dir.json", "alias.json"];
    const unmoved = ["link.json", "link-free.json", "dangling.json", "chapters/chapter-9/dir.json", "alias.json"];
    if (casedIsAlias) { names.push("KEPT.json"); unmoved.push("KEPT.json"); }
    expect(f.recycle(names)).toEqual({ moved: ["real.json", "free.json"], failed: unmoved });
    for (const [file, target] of [[link, "kept.json"], [linkToFree, "free.json"], [dangling, "nowhere.json"]] as const) {
      expect(fs.lstatSync(file).isSymbolicLink()).toBe(true);
      expect(fs.readlinkSync(file)).toBe(target);
    }
    expect(fs.statSync(directory).isDirectory()).toBe(true);
    expect(fs.lstatSync(alias).nlink).toBe(2);
    expect(f.read("kept.json")).toBe("bytes of kept.json");
    if (casedIsAlias) expect(fs.existsSync(cased)).toBe(true);
    expect(f.trashed("real.json")).toBe("bytes of real.json");
    expect(f.trashed("free.json")).toBe("bytes of free.json");
  });

  it("leaves a file alone when the name asked for is only a differently-cased spelling of it", () => {
    // 回收名单写 KEPT.json，盘上只有没登记的 kept.json：探到的是别的那一件，不挪。
    const f = fixture([], { "kept.json": "unregistered bytes" });
    const casedIsAlias = fs.existsSync(f.file("KEPT.json"));
    expect(f.recycle(["KEPT.json"])).toEqual(casedIsAlias ? { moved: [], failed: ["KEPT.json"] } : { moved: [], failed: [] });
    expect(f.read("kept.json")).toBe("unregistered bytes");
    expect(fs.existsSync(f.recycleRoot)).toBe(false);
  });

  it("does not move a registered shard reached through a symbolic-link directory", () => {
    const f = fixture(["chapters/chapter-1/core.json"]);
    fs.symlinkSync("chapter-1", path.join(f.shardDirectory, "chapters", "alias"), process.platform === "win32" ? "junction" : "dir");
    expect(f.recycle(["chapters/alias/core.json"])).toEqual({ moved: [], failed: ["chapters/alias/core.json"] });
    expect(f.read("chapters/chapter-1/core.json")).toBe("bytes of chapters/chapter-1/core.json");
    expect(fs.existsSync(f.recycleRoot)).toBe(false);
  });

  it("leaves the shard in place and logs when its physical location cannot be resolved", () => {
    const f = fixture(["a.json"], { "a-old.json": "old bytes" });
    vi.spyOn(fs.realpathSync, "native").mockImplementation(() => { throw new Error("EIO: physical location unavailable"); });
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(f.recycle(["a-old.json"])).toEqual({ moved: [], failed: ["a-old.json"] });
    expect(f.read("a-old.json")).toBe("old bytes");
    expect(fs.existsSync(f.recycleRoot)).toBe(false);
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]![0])).toContain("物理位置解析不了");
  });

  it("leaves the shard in place when the recycle folder already holds a file under that name (never overwrites)", () => {
    const f = fixture(["a.json"], { "a-old.json": "old bytes" });
    vi.spyOn(Date, "now").mockReturnValue(1798000000000);
    const occupied = path.join(f.recycleRoot, "1798000000000", "a-old.json");
    fs.mkdirSync(path.dirname(occupied), { recursive: true });
    fs.writeFileSync(occupied, "already there");
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(f.recycle(["a-old.json"])).toEqual({ moved: [], failed: ["a-old.json"] });
    expect(f.read("a-old.json")).toBe("old bytes");
    expect(fs.readFileSync(occupied, "utf8")).toBe("already there");
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]![0])).toContain("保留原位");
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("leaves the shard in place and logs when it cannot even be probed", () => {
    const old = "chapters/chapter-4/old.json";
    const f = fixture(["a.json"], { [old]: null });
    const directory = path.join(f.shardDirectory, "chapters", "chapter-4");
    fs.chmodSync(directory, 0o000);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(f.recycle([old])).toEqual({ moved: [], failed: [old] });
      expect(error).toHaveBeenCalledTimes(1);
      expect(String(error.mock.calls[0]![0])).toContain("探不了");
    } finally {
      fs.chmodSync(directory, 0o755);
    }
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("logs and keeps an emptied chapter directory that cannot be removed", () => {
    const old = "chapters/chapter-3/storyboards-old.json";
    const f = fixture(["a.json"], { [old]: null });
    const parent = path.join(f.shardDirectory, "chapters");
    fs.chmodSync(parent, 0o555);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(f.recycle([old])).toEqual({ moved: [old], failed: [] });
      expect(error).toHaveBeenCalledTimes(1);
      expect(String(error.mock.calls[0]![0])).toContain("章目录移除失败");
      expect(fs.statSync(path.join(parent, "chapter-3")).isDirectory()).toBe(true);
    } finally {
      fs.chmodSync(parent, 0o755);
    }
  });

  it("skips a superseded name that is already gone from disk without reporting a failure", () => {
    const f = fixture(["a.json"]);
    expect(f.recycle(["gone.json", "chapters/chapter-3/gone.json"])).toEqual({ moved: [], failed: [] });
    expect(fs.existsSync(f.recycleRoot)).toBe(false);
  });

  it("keeps a chapter directory that still holds something", () => {
    const old = "chapters/chapter-3/storyboards-old.json";
    const f = fixture(["a.json"], { [old]: null, "chapters/chapter-3/never-registered.json": "someone else's file" });
    expect(f.recycle([old])).toEqual({ moved: [old], failed: [] });
    expect(fs.statSync(path.join(f.shardDirectory, "chapters", "chapter-3")).isDirectory()).toBe(true);
    expect(f.read("chapters/chapter-3/never-registered.json")).toBe("someone else's file");
  });

  it("keeps a chapter directory emptied here while the manifest still registers a shard in it", () => {
    const old = "chapters/chapter-3/storyboards-old.json";
    const f = fixture(["chapters/chapter-3/core.json"], { [old]: null });
    fs.unlinkSync(f.file("chapters/chapter-3/core.json"));
    expect(f.recycle([old])).toEqual({ moved: [old], failed: [] });
    expect(fs.statSync(path.join(f.shardDirectory, "chapters", "chapter-3")).isDirectory()).toBe(true);
  });

  it("removes a chapter directory that this move emptied and the manifest no longer registers", () => {
    const old = "chapters/chapter-3/storyboards-old.json";
    const plans = "chapters/chapter-3/script-plans-old.json";
    const f = fixture(["chapters/chapter-1/a.json"], { [old]: null, [plans]: null });
    expect(f.recycle([old, plans])).toEqual({ moved: [old, plans], failed: [] });
    expect(fs.existsSync(path.join(f.shardDirectory, "chapters", "chapter-3"))).toBe(false);
    expect(fs.statSync(path.join(f.shardDirectory, "chapters", "chapter-1")).isDirectory()).toBe(true);
    expect(f.trashed(old)).toBe(`bytes of ${old}`);
  });

  it("leaves the shard in place and logs once per shard when the recycle folder cannot be written", () => {
    const f = fixture(["a.json"], { "a-old.json": null, "b-old.json": null });
    fs.writeFileSync(path.join(f.root, "backups"), "not a directory");
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(f.recycle(["a-old.json", "b-old.json"])).toEqual({ moved: [], failed: ["a-old.json", "b-old.json"] });
    expect(f.read("a-old.json")).toBe("bytes of a-old.json");
    expect(f.read("b-old.json")).toBe("bytes of b-old.json");
    expect(error).toHaveBeenCalledTimes(2);
    for (const [message] of error.mock.calls) expect(String(message)).toContain("保留原位");
    expect(fs.readFileSync(path.join(f.root, "backups"), "utf8")).toBe("not a directory");
  });

  it("moves the rest when only one shard cannot be moved", () => {
    const f = fixture(["a.json"], { "a-old.json": null, "b-old.json": null });
    const blocking = f.file("b-old.json");
    const original = fs.renameSync;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (String(from) === blocking) throw new Error("EBUSY: resource busy");
      return original(from, to);
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(f.recycle(["a-old.json", "b-old.json"])).toEqual({ moved: ["a-old.json"], failed: ["b-old.json"] });
    expect(f.exists("a-old.json")).toBe(false);
    expect(f.read("b-old.json")).toBe("bytes of b-old.json");
  });
});

describe("createSupersededShardRecycleRunner", () => {
  const input = { projectRoot: "/venue/project", shardDirectory: "/venue/project/store/studio-workflow" };
  const published = Object.freeze({ status: "published" as const });

  it("names: what this save supersedes plus what earlier publishes could not move, minus what this save registers again", () => {
    const outcome: SupersededShardRecycleResult = { moved: ["a-old.json"], failed: ["x.json", "y.json"] };
    const hook = vi.fn<SupersededShardRecycle>(() => outcome);
    const runner = createSupersededShardRecycleRunner(hook);
    expect(runner.names("p", ["a-old.json", "kept.json", "a-old.json"], ["kept.json", "b.json"])).toEqual(["a-old.json"]);
    expect(runner.run("p", input, ["a-old.json", "x.json", "y.json"], published)).toBe(published);
    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith({ ...input, names: ["a-old.json", "x.json", "y.json"] });
    // 上一笔没挪成的 x、y 接着挪；这一笔的清单又把 x 登记上了，x 就此不再传、不再挪。
    expect(runner.names("p", ["b-old.json"], ["x.json", "z.json"])).toEqual(["y.json", "b-old.json"]);
    expect(runner.names("p", [], ["x.json"])).toEqual(["y.json"]);
    // y 也被重新登记后延迟表清空，之后再也不会冒出来。
    expect(runner.names("p", [], ["x.json", "y.json"])).toEqual([]);
    expect(runner.names("p", [], ["x.json"])).toEqual([]);
    // 别的项目不串。
    expect(runner.names("other", ["c-old.json"], [])).toEqual(["c-old.json"]);
  });

  it("run: moves nothing unless the receipt is published and there are names, and leaves the deferred names untouched", () => {
    const hook = vi.fn<SupersededShardRecycle>(() => ({ moved: [], failed: ["x.json", "y.json"] }));
    const runner = createSupersededShardRecycleRunner(hook);
    // 先让延迟表里有两件。
    runner.run("p", input, ["x.json", "y.json"], published);
    expect(runner.names("p", [], [])).toEqual(["x.json", "y.json"]);
    for (const receipt of [{ status: "conflict" }, { status: "not-published" }, { status: "unknown" }, { status: "applying" }] as const) {
      expect(runner.run("p", input, ["x.json"], receipt)).toBe(receipt);
    }
    expect(runner.run("p", input, [], published)).toBe(published);
    expect(hook).toHaveBeenCalledTimes(1);
    expect(runner.names("p", [], [])).toEqual(["x.json", "y.json"]);
  });

  it("run: when the recycler itself throws, logs, keeps the receipt and hands every name to the next publish", () => {
    let explode = true;
    const hook = vi.fn<SupersededShardRecycle>(() => {
      if (explode) throw new Error("recycler exploded");
      return { moved: ["a-old.json"], failed: [] };
    });
    const runner = createSupersededShardRecycleRunner(hook);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(runner.run("p", input, ["a-old.json"], published)).toBe(published);
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]![0])).toContain("保留原位");
    expect(runner.names("p", [], [])).toEqual(["a-old.json"]);
    explode = false;
    expect(runner.run("p", input, ["a-old.json"], published)).toBe(published);
    // 挪成了就不再记着。
    expect(runner.names("p", [], [])).toEqual([]);
    expect(runner.names("p", ["b-old.json"], [])).toEqual(["b-old.json"]);
  });

  it("run: only what the recycler reports as not moved is carried to the next publish", () => {
    const hook = vi.fn<SupersededShardRecycle>(() => ({ moved: ["a-old.json"], failed: ["b-old.json"] }));
    const runner = createSupersededShardRecycleRunner(hook);
    runner.run("p", input, ["a-old.json", "b-old.json"], published);
    expect(runner.names("p", [], [])).toEqual(["b-old.json"]);
  });
});
