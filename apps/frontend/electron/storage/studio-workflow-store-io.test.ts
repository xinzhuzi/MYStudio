import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { readStudioWorkflowStore, studioWorkflowStoreExists, writeStudioWorkflowStore } from "./studio-workflow-store-io";
import { createStudioWorkflowProjectGate } from "./studio-workflow-project-gate";
import { setProjectLocationResolver } from "./storage-paths";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";

const fixtures = createStorageTestFixtures();
let dataRoot: string;
const projectId = "proj-f4-test";

function writeFixture(state: Record<string, unknown>): void {
  writeStudioWorkflowStore(dataRoot, projectId, JSON.stringify({ state, version: 10 }));
}

beforeEach(() => {
  dataRoot = fixtures.makeDir("mystudio-workflow-io-");
});

afterEach(() => {
  if (dataRoot) fs.rmSync(dataRoot, { recursive: true, force: true });
});

describe("readStudioWorkflowStore chapter-scoped read (1109 审计 F-4)", { timeout: 10_000 }, () => {
  const state = {
    workflowConfig: { chapterGrade: "warm", subtitleFont: "default" },
    storyboards: [
      { id: "s1", episodeId: "chA", prompt: "甲镜一" },
      { id: "s2", episodeId: "chB", prompt: "乙镜一" },
      { id: "s3", episodeId: "chA", prompt: "甲镜二" },
    ],
    agentWorkData: [
      { id: "w1", episodeId: "chA", draft: "甲章剧本" },
      { id: "w2", episodeId: "chB", draft: "乙章剧本" },
    ],
  };

  it("全量读（不传 chapterId）合并所有章分片", () => {
    writeFixture(state);
    const store = readStudioWorkflowStore(dataRoot, projectId);
    expect(store?.source).toBe("sharded");
    expect((store?.state.storyboards as unknown[]).map((s) => (s as { id: string }).id)).toEqual(["s1", "s2", "s3"]);
  });

  it("按章读只返回该章章归属域条目，项目级 workflowConfig 保留", () => {
    writeFixture(state);
    const store = readStudioWorkflowStore(dataRoot, projectId, "chA");
    expect((store?.state.storyboards as unknown[]).map((s) => (s as { id: string }).id)).toEqual(["s1", "s3"]);
    expect((store?.state.agentWorkData as unknown[]).map((s) => (s as { id: string }).id)).toEqual(["w1"]);
    expect(store?.state.workflowConfig).toEqual({ chapterGrade: "warm", subtitleFont: "default" });
  });

  it("按章读切换到另一章只返回该章条目", () => {
    writeFixture(state);
    const store = readStudioWorkflowStore(dataRoot, projectId, "chB");
    expect((store?.state.storyboards as unknown[]).map((s) => (s as { id: string }).id)).toEqual(["s2"]);
    expect((store?.state.agentWorkData as unknown[]).map((s) => (s as { id: string }).id)).toEqual(["w2"]);
  });

  it("无分片的章返回空章归属域，但项目级数据仍在", () => {
    writeFixture(state);
    const store = readStudioWorkflowStore(dataRoot, projectId, "chMissing");
    expect(store?.state.storyboards ?? []).toEqual([]);
    expect(store?.state.workflowConfig).toEqual({ chapterGrade: "warm", subtitleFont: "default" });
  });

  it("按章读不读取他章分片（他章分片损坏也不影响本章读）", () => {
    writeFixture(state);
    const projectRoot = path.join(dataRoot, "_p", projectId);
    const shardDir = fs.existsSync(path.join(projectRoot, "store"))
      ? path.join(projectRoot, "store", "studio-workflow")
      : path.join(projectRoot, "studio-workflow");
    const manifest = JSON.parse(fs.readFileSync(path.join(shardDir, "manifest.json"), "utf-8")) as { shards: string[] };
    const chBShard = manifest.shards.find((name) => name.startsWith("chapters/chB/"));
    expect(chBShard).toBeTruthy();
    // 损坏 chB 分片：全量读会抛错，按 chA 读应跳过 chB 正常返回
    fs.writeFileSync(path.join(shardDir, chBShard!), "{ broken json", "utf-8");
    expect(() => readStudioWorkflowStore(dataRoot, projectId)).toThrow();
    const store = readStudioWorkflowStore(dataRoot, projectId, "chA");
    expect((store?.state.storyboards as unknown[]).map((s) => (s as { id: string }).id)).toEqual(["s1", "s3"]);
  });

  it("legacy 单文件无分片可选，传 chapterId 照旧全量返回", () => {
    const legacyDir = path.join(dataRoot, "_p", projectId);
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(path.join(legacyDir, "studio-workflow-store.json"), JSON.stringify({ state, version: 10 }), "utf-8");
    const store = readStudioWorkflowStore(dataRoot, projectId, "chA");
    expect(store?.source).toBe("legacy");
    expect((store?.state.storyboards as unknown[]).length).toBe(3);
  });

  it("无保护会话时 exists 保持空项目、legacy 与分片兼容行为", () => {
    expect(studioWorkflowStoreExists(dataRoot, projectId)).toBe(false);
    const legacyDir = path.join(dataRoot, "_p", projectId);
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(path.join(legacyDir, "studio-workflow-store.json"), JSON.stringify({ state, version: 10 }));
    expect(studioWorkflowStoreExists(dataRoot, projectId)).toBe(true);
    writeFixture(state);
    expect(studioWorkflowStoreExists(dataRoot, projectId)).toBe(true);
    expect(readStudioWorkflowStore(dataRoot, projectId)?.source).toBe("sharded");
  });
});

describe("writeStudioWorkflowStore 清孤儿只挪不删（1128 存盘事故：清单被外部换坏后，孤儿清理把在用数据直接删了）", { timeout: 10_000 }, () => {
  const generationA = {
    workflowConfig: { chapterGrade: "warm" },
    storyboards: [
      { id: "s1", episodeId: "chA", prompt: "甲镜一" },
      { id: "s2", episodeId: "chA", prompt: "甲镜二" },
    ],
  };
  const generationB = {
    workflowConfig: { chapterGrade: "cool" },
    storyboards: [{ id: "s1", episodeId: "chA", prompt: "甲镜一（改）" }],
  };

  function projectRoot(): string {
    return path.join(dataRoot, "_p", projectId);
  }

  function shardDir(): string {
    const root = projectRoot();
    return fs.existsSync(path.join(root, "store"))
      ? path.join(root, "store", "studio-workflow")
      : path.join(root, "studio-workflow");
  }

  function trashRoot(): string {
    return path.join(projectRoot(), "backups", "store", "shard-trash");
  }

  function manifestShards(): string[] {
    return (JSON.parse(fs.readFileSync(path.join(shardDir(), "manifest.json"), "utf-8")) as { shards: string[] }).shards;
  }

  /** 分片目录内的全部 .json（相对路径，正斜杠） */
  function jsonUnder(dir: string): string[] {
    const out: string[] = [];
    const walk = (current: string) => {
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".json")) out.push(path.relative(dir, full).split(path.sep).join("/"));
      }
    };
    walk(dir);
    return out.sort();
  }

  /** 在回收目录里按相对路径找回收件 */
  function findTrashed(relativePath: string): string | undefined {
    for (const batch of fs.existsSync(trashRoot()) ? fs.readdirSync(trashRoot()) : []) {
      const candidate = path.join(trashRoot(), batch, ...relativePath.split("/"));
      if (fs.existsSync(candidate)) return candidate;
    }
    return undefined;
  }

  it("换代后被顶替的上一代分片原样进回收目录：原位让出、字节相同、分片目录内只剩清单登记的", () => {
    writeFixture(generationA);
    const dir = shardDir();
    const namesA = manifestShards();
    const bytesA = new Map(namesA.map((name) => [name, fs.readFileSync(path.join(dir, name))] as const));
    expect(namesA.length).toBeGreaterThan(1);
    expect(fs.existsSync(trashRoot())).toBe(false); // 首次写入没有孤儿，不建回收目录

    writeFixture(generationB);

    const namesB = new Set(manifestShards());
    const retired = namesA.filter((name) => !namesB.has(name));
    expect(retired.length).toBeGreaterThan(0);
    expect(fs.readdirSync(trashRoot())).toHaveLength(1); // 一次写回一批
    expect(/^\d+$/.test(fs.readdirSync(trashRoot())[0]!)).toBe(true);
    for (const name of namesA) {
      // 每个上一代分片：要么仍在原位且字节相同，要么在回收目录且字节相同——没有任何一个被销毁
      const live = fs.existsSync(path.join(dir, name));
      const trashed = findTrashed(name);
      expect(live === namesB.has(name)).toBe(true);
      expect(trashed !== undefined).toBe(!namesB.has(name));
      const body = live ? fs.readFileSync(path.join(dir, name)) : fs.readFileSync(trashed!);
      expect(body.equals(bytesA.get(name)!)).toBe(true);
    }
    expect(jsonUnder(dir)).toEqual([...manifestShards(), "manifest.json"].sort());
    // 存盘自身读回 = B 代
    const store = readStudioWorkflowStore(dataRoot, projectId);
    expect(store?.state.storyboards).toEqual(generationB.storyboards);
    expect(store?.state.workflowConfig).toEqual(generationB.workflowConfig);
  });

  it("清单里没有的章目录：里面的分片按原相对路径挪走，目录空了才剪除", () => {
    writeFixture(generationB);
    const goneDir = path.join(shardDir(), "chapters", "chGone");
    fs.mkdirSync(goneDir, { recursive: true });
    const body = '{"state":{"storyboards":[{"id":"sg","episodeId":"chGone"}]},"version":9}';
    fs.writeFileSync(path.join(goneDir, "storyboards-001-0000dead.json"), body);

    writeFixture(generationB);

    expect(fs.existsSync(goneDir)).toBe(false);
    expect(fs.readFileSync(findTrashed("chapters/chGone/storyboards-001-0000dead.json")!, "utf-8")).toBe(body);
    expect(jsonUnder(shardDir())).toEqual([...manifestShards(), "manifest.json"].sort());
  });

  it("挪不动的孤儿留在原位、不删除、记错误", () => {
    writeFixture(generationB);
    const orphanPath = path.join(shardDir(), "chapters", "chA", "storyboards-001-0000dead.json");
    const body = '{"state":{"storyboards":[{"id":"s-dead","episodeId":"chA"}]},"version":9}';
    fs.writeFileSync(orphanPath, body);
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    try {
      // 占住它的回收目标（非空目录）→ 改名必然失败
      const occupied = path.join(trashRoot(), "1700000000000", "chapters", "chA", "storyboards-001-0000dead.json");
      fs.mkdirSync(occupied, { recursive: true });
      fs.writeFileSync(path.join(occupied, "occupied.txt"), "x");
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
        writeFixture(generationB);
        expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("storyboards-001-0000dead.json"), expect.anything());
      } finally {
        errSpy.mockRestore();
      }
      expect(fs.readFileSync(orphanPath, "utf-8")).toBe(body);
    } finally {
      nowSpy.mockRestore();
    }
  });
});

describe("session-admitted raw IO side effects and existence", { timeout: 10_000 }, () => {
  let sequence = 0;
  const envelope = JSON.stringify({ state: { storyboards: [{ id: "s1", episodeId: "chA", prompt: "retained" }] }, version: 10 });

  function seedShards(root: string, envelopeRaw: string = envelope): string {
    const dir = path.join(root, "studio-workflow");
    const plan = planStudioWorkflowShards(envelopeRaw, { emitChapterIndex: true });
    for (const file of plan.files) {
      const target = path.join(dir, file.name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file.content);
    }
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(plan.manifest));
    return path.join(dir, plan.manifest.shards[0]!);
  }

  function fixture(protectedEnvelope: string = envelope) {
    const root = fs.realpathSync(dataRoot);
    const protectedRoot = path.join(root, "protected");
    const otherRoot = path.join(root, "other");
    fs.mkdirSync(protectedRoot);
    fs.mkdirSync(otherRoot);
    const protectedId = `raw-protected-${++sequence}`;
    const otherId = `raw-other-${sequence}`;
    const locations: Record<string, string> = { [protectedId]: protectedRoot, [otherId]: otherRoot };
    const protectedShard = seedShards(protectedRoot, protectedEnvelope);
    const gate = createStudioWorkflowProjectGate(() => locations);
    gate.protect(protectedId);
    const resolver = vi.fn(() => { throw new Error("native resolver must not run"); });
    setProjectLocationResolver(resolver);
    return { root, protectedRoot, otherRoot, protectedId, otherId, protectedShard, locations, resolver, gate };
  }

  function tree(root: string): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    const walk = (target: string) => {
      const stat = fs.lstatSync(target);
      result[path.relative(root, target)] = {
        mode: stat.mode, ino: stat.ino, nlink: stat.nlink, size: stat.size,
        mtime: stat.mtimeMs, ctime: stat.ctimeMs,
        body: stat.isSymbolicLink() ? fs.readlinkSync(target) : stat.isFile() ? fs.readFileSync(target).toString("hex") : null,
      };
      if (stat.isDirectory()) for (const name of fs.readdirSync(target).sort()) walk(path.join(target, name));
    };
    walk(root);
    return result;
  }

  afterEach(() => {
    setProjectLocationResolver(null);
    vi.restoreAllMocks();
  });

  it.each(["flat", "store"])("accepts a legitimate admitted %s write with the real planner", (layout) => {
    const f = fixture();
    if (layout === "store") fs.mkdirSync(path.join(f.otherRoot, "store"));
    const protectedBefore = tree(f.protectedRoot);
    const prune = vi.spyOn(fs, "rmdirSync").mockImplementation(() => { throw new Error("fixture pruning forbidden"); });
    const result = writeStudioWorkflowStore("/must-not-resolve", f.otherId, envelope);
    expect(result.shardNames).toEqual(planStudioWorkflowShards(envelope, { emitChapterIndex: true }).manifest.shards);
    expect(readStudioWorkflowStore("/must-not-resolve", f.otherId)?.state.storyboards).toEqual(JSON.parse(envelope).state.storyboards);
    expect(fs.existsSync(path.join(f.otherRoot, layout === "store" ? "store" : "", "studio-workflow", "README.md"))).toBe(true);
    expect(tree(f.protectedRoot)).toEqual(protectedBefore);
    expect(prune).not.toHaveBeenCalled();
    expect(f.resolver).not.toHaveBeenCalled();
  });

  it.each([
    ["flat", "hardlink", "studio-workflow/README.md"],
    ["flat", "symlink", "studio-workflow/README.md"],
    ["store", "hardlink", "studio-workflow/README.md"],
    ["store", "symlink", "studio-workflow/README.md"],
    ["flat", "hardlink", "README.md"],
    ["flat", "hardlink", "backups/README.md"],
  ])("rejects %s %s maintenance target %s before any mkdir or store mutation", (layout, mode, relative) => {
    const f = fixture();
    if (layout === "store") fs.mkdirSync(path.join(f.otherRoot, "store"));
    const base = layout === "store" ? path.join(f.otherRoot, "store") : f.otherRoot;
    const target = path.join(relative.startsWith("studio-workflow/") ? base : f.otherRoot, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (mode === "hardlink") fs.linkSync(f.protectedShard, target);
    else fs.symlinkSync(f.protectedShard, target);
    const before = tree(f.root);
    const bytes = fs.readFileSync(f.protectedShard);
    const mkdir = vi.spyOn(fs, "mkdirSync");
    // This regression must never exercise directory pruning, even against old code.
    const prune = vi.spyOn(fs, "rmdirSync").mockImplementation(() => { throw new Error("fixture pruning forbidden"); });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let failure: unknown;
    try { writeStudioWorkflowStore("/must-not-resolve", f.otherId, envelope); } catch (error) { failure = error; }
    expect.soft(failure).toBeInstanceOf(Error);
    expect.soft(String(failure)).toMatch(/alias|hard-link/);
    expect.soft(mkdir).not.toHaveBeenCalled();
    expect.soft(prune).not.toHaveBeenCalled();
    expect.soft(fs.readFileSync(f.protectedShard)).toEqual(bytes);
    expect.soft(tree(f.root)).toEqual(before);
    expect(f.resolver).not.toHaveBeenCalled();
  });

  it.each(["empty", "sharded", "legacy", "store-legacy"])("probes admitted %s without migration or native resolver", (mode) => {
    const f = fixture();
    if (mode === "sharded") seedShards(f.otherRoot);
    if (mode === "legacy" || mode === "store-legacy") {
      const base = mode === "store-legacy" ? path.join(f.otherRoot, "store") : f.otherRoot;
      fs.mkdirSync(base, { recursive: true });
      fs.writeFileSync(path.join(base, "studio-workflow-store.json"), envelope);
    }
    const before = tree(f.root);
    expect(studioWorkflowStoreExists("/must-not-resolve", f.otherId)).toBe(mode !== "empty");
    expect(readStudioWorkflowStore("/must-not-resolve", f.otherId)?.source ?? null).toBe(mode === "empty" ? null : mode === "sharded" ? "sharded" : "legacy");
    expect(studioWorkflowStoreExists("/must-not-resolve", f.protectedId)).toBe(true);
    expect(tree(f.root)).toEqual(before);
    expect(f.resolver).not.toHaveBeenCalled();
  });

  it("keeps a protected legacy-only project ineligible for exists or raw fallback", () => {
    const f = fixture();
    fs.writeFileSync(path.join(f.otherRoot, "studio-workflow-store.json"), envelope);
    f.gate.protect(f.otherId);
    expect(studioWorkflowStoreExists("/must-not-resolve", f.otherId)).toBe(false);
    expect(() => readStudioWorkflowStore("/must-not-resolve", f.otherId)).toThrow(/legacy fallback/);
    expect(f.resolver).not.toHaveBeenCalled();
  });

  it.each(["file", "directory", "broken-symlink"])("requires strict journal absence for admitted and protected probes: %s", (mode) => {
    const f = fixture();
    seedShards(f.otherRoot);
    for (const root of [f.protectedRoot, f.otherRoot]) {
      const journal = path.join(root, ".artifact-delete-journal.json");
      if (mode === "file") fs.writeFileSync(journal, "{");
      else if (mode === "directory") fs.mkdirSync(journal);
      else fs.symlinkSync(path.join(root, "missing"), journal);
    }
    const before = tree(f.root);
    for (const id of [f.protectedId, f.otherId]) expect(() => studioWorkflowStoreExists("/must-not-resolve", id)).toThrow(/journal|alias/);
    expect(tree(f.root)).toEqual(before);
    expect(f.resolver).not.toHaveBeenCalled();
  });

  it.each(["manifest-hardlink", "manifest-symlink", "legacy-hardlink", "legacy-symlink", "root-alias"])("rejects admitted %s without mutation or native resolver", (mode) => {
    const f = fixture();
    if (mode === "root-alias") f.locations[f.otherId] = f.protectedRoot;
    else {
      const target = mode.startsWith("manifest") ? path.join(f.otherRoot, "studio-workflow", "manifest.json") : path.join(f.otherRoot, "studio-workflow-store.json");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (mode.endsWith("hardlink")) fs.linkSync(f.protectedShard, target);
      else fs.symlinkSync(f.protectedShard, target);
    }
    const before = tree(f.root);
    expect(() => studioWorkflowStoreExists("/must-not-resolve", f.otherId)).toThrow(/alias|hard-link/);
    expect(tree(f.root)).toEqual(before);
    expect(f.resolver).not.toHaveBeenCalled();
  });

  // —— 受保护会话的按章读(1205 回归:受保护分支曾对全库逐片探路径、再把整库快照读两遍,装机主进程一次 36–45 秒)——
  const multiChapterEnvelope = JSON.stringify({
    state: {
      workflowConfig: { name: "scoped" },
      storyboards: [
        { id: "s-a", episodeId: "chA", prompt: "甲镜一" },
        { id: "s-b", episodeId: "chB", prompt: "乙镜一" },
      ],
    },
    version: 10,
  });
  // 只有章归属域、没有项目级键:规划出的清单里一片项目级分片都没有
  const chapterOnlyEnvelope = JSON.stringify({
    state: {
      storyboards: [
        { id: "s-a", episodeId: "chA", prompt: "甲镜一" },
        { id: "s-b", episodeId: "chB", prompt: "乙镜一" },
      ],
    },
    version: 10,
  });

  function protectedShards(f: ReturnType<typeof fixture>): string[] {
    const manifestPath = path.join(f.protectedRoot, "studio-workflow", "manifest.json");
    return (JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as { shards: string[] }).shards;
  }

  /** 透传 spy:记下这次读实际打开了哪些文件、列了哪些目录 */
  function watchReads() {
    const open = fs.openSync;
    const readdirSync = fs.readdirSync;
    const opened: string[] = [];
    const listed: string[] = [];
    vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
      opened.push(String(file));
      return open(file, flags, mode);
    });
    vi.spyOn(fs, "readdirSync").mockImplementation(((target: fs.PathLike) => {
      listed.push(String(target));
      return readdirSync(target);
    }) as unknown as typeof fs.readdirSync);
    return { opened, listed };
  }

  it.each(["corrupted", "removed"])(
    "reads only project-level and own-chapter shards in a protected session: an other-chapter shard left %s does not fail the chapter read while the full read still fails",
    (damage) => {
      const f = fixture(multiChapterEnvelope);
      const shardDir = path.join(f.protectedRoot, "studio-workflow");
      const shards = protectedShards(f);
      const otherChapter = shards.filter((name) => name.startsWith("chapters/chB/"));
      expect(shards.filter((name) => name.startsWith("chapters/chA/"))).toHaveLength(1);
      expect(otherChapter).toHaveLength(1);
      const otherShard = path.join(shardDir, otherChapter[0]!);
      if (damage === "corrupted") fs.writeFileSync(otherShard, "{ broken json");
      else fs.rmSync(otherShard);
      // 同一布置下全量读(不传章)照旧报错:整库完整性检查没有因按章读而放松
      expect(() => readStudioWorkflowStore("/must-not-resolve", f.protectedId)).toThrow();
      const store = readStudioWorkflowStore("/must-not-resolve", f.protectedId, "chA");
      expect(store?.state).toEqual({
        workflowConfig: { name: "scoped" },
        storyboards: [{ id: "s-a", episodeId: "chA", prompt: "甲镜一" }],
      });
      expect(store).toMatchObject({ source: "sharded", version: 10 });
    },
  );

  it("opens only the project-level and own-chapter shards in a protected session, each twice, and never lists another chapter's directory", () => {
    const f = fixture(multiChapterEnvelope);
    const shardDir = path.join(f.protectedRoot, "studio-workflow");
    const manifestPath = path.join(shardDir, "manifest.json");
    const inScope = protectedShards(f).filter((name) => !name.startsWith("chapters/chB/"));
    const reads = watchReads();
    readStudioWorkflowStore("/must-not-resolve", f.protectedId, "chA");
    // 除清单外,打开过的文件恰好是「项目级 + 本章」的片,每片两遍(首读 + 抽查重读);他章的分片不打开
    expect(reads.opened.filter((file) => file !== manifestPath).sort()).toEqual(
      inScope.flatMap((name) => [path.join(shardDir, name), path.join(shardDir, name)]).sort(),
    );
    // 逐片探路径只探本章的片,不进他章的章目录(装机存盘的章目录下有 4,126 个条目,反复列它正是开销的大头)
    expect(reads.listed).not.toContain(path.join(shardDir, "chapters", "chB"));
  });

  it("keeps per-shard path validation for the shards a protected chapter read does touch: a hard-linked own-chapter shard is still rejected", () => {
    const f = fixture(multiChapterEnvelope);
    const shardDir = path.join(f.protectedRoot, "studio-workflow");
    const ownChapter = protectedShards(f).find((name) => name.startsWith("chapters/chA/"));
    expect(ownChapter).toBeTruthy();
    const target = path.join(shardDir, ownChapter!);
    const outside = path.join(f.root, "outside.json");
    fs.copyFileSync(target, outside);
    fs.rmSync(target);
    fs.linkSync(outside, target);
    // 硬链接别名只有逐片路径校验那一关认得(快照件不查 nlink):按章读也必须照旧拒绝本章片上的别名
    expect(() => readStudioWorkflowStore("/must-not-resolve", f.protectedId, "chA")).toThrow(/hard-link/);
  });

  it("refuses a chapter read when the manifest changes between choosing the shard scope and the snapshot instead of returning a partial chapter", () => {
    const f = fixture(multiChapterEnvelope);
    const shardDir = path.join(f.protectedRoot, "studio-workflow");
    const manifestPath = path.join(shardDir, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as { shards: string[] };
    // 新一代清单多登记一片本章分片(内容合法):按旧清单挑的范围读不到它,读出来就是少了片的半份章数据
    const added = "chapters/chA/storyboards-002-0000adde.json";
    fs.writeFileSync(path.join(shardDir, added), JSON.stringify({ state: { storyboards: [{ id: "s-a2", episodeId: "chA", prompt: "甲镜二" }] }, version: 10 }));
    const readFileSync = fs.readFileSync;
    let swapped = false;
    vi.spyOn(fs, "readFileSync").mockImplementation(((file: unknown, options?: unknown) => {
      const content = readFileSync(file as string, options as Parameters<typeof fs.readFileSync>[1]);
      // 读法按路径读清单(它手里拿到的仍是旧清单)之后、快照件读之前,新一代清单按真实写法的样子
      // 原子换上去(临时件 + 改名)。快照件随后读清单走的是句柄,这里不拦
      if (!swapped && file === manifestPath) {
        swapped = true;
        const next = `${manifestPath}.next`;
        fs.writeFileSync(next, JSON.stringify({ ...manifest, shards: [...manifest.shards, added] }));
        fs.renameSync(next, manifestPath);
      }
      return content;
    }) as unknown as typeof fs.readFileSync);
    expect(() => readStudioWorkflowStore("/must-not-resolve", f.protectedId, "chA")).toThrow(/manifest changed/);
  });

  it("returns only project-level data for a chapter without shards in a protected session and opens only the project-level shard", () => {
    const f = fixture(multiChapterEnvelope);
    const shardDir = path.join(f.protectedRoot, "studio-workflow");
    const manifestPath = path.join(shardDir, "manifest.json");
    const projectLevel = protectedShards(f).filter((name) => !name.startsWith("chapters/"));
    const reads = watchReads();
    const store = readStudioWorkflowStore("/must-not-resolve", f.protectedId, "chMissing");
    expect(store?.state).toEqual({ workflowConfig: { name: "scoped" } });
    expect(reads.opened.filter((file) => file !== manifestPath)).toEqual(
      projectLevel.flatMap((name) => [path.join(shardDir, name), path.join(shardDir, name)]),
    );
  });

  it("honours an empty chapter scope in a protected session: no project-level and no own-chapter shard leaves only the manifest read", () => {
    const f = fixture(chapterOnlyEnvelope);
    expect(protectedShards(f).every((name) => name.startsWith("chapters/"))).toBe(true);
    const reads = watchReads();
    const manifestPath = path.join(f.protectedRoot, "studio-workflow", "manifest.json");
    expect(readStudioWorkflowStore("/must-not-resolve", f.protectedId, "chMissing")).toEqual({
      raw: JSON.stringify({ state: {}, version: 10 }),
      state: {},
      version: 10,
      source: "sharded",
    });
    expect(reads.opened.filter((file) => file !== manifestPath)).toEqual([]);
  });
});
