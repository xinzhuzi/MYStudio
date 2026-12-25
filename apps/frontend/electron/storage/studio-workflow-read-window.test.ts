// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import {
  captureStudioWorkflowWindow,
  createStudioWorkflowDirectoryListings,
  probeStudioWorkflowReadPath,
  readStudioWorkflowWindow,
} from "./studio-workflow-read-window";
import { STUDIO_WORKFLOW_REFERENCE_VOLUME } from "./studio-workflow-path-probe";

const fixtures = createStorageTestFixtures();
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

function fixture() {
  const root = fixtures.makeDir("studio-window-main-");
  const allLocations = () => ({ project: root });
  const request = { projectId: "project", readId: "read-1" };
  const state = {
    sourceBible: { title: "core authority" },
    activeChapterId: "chapter-2",
    novelChapters: [
      { id: "chapter-3", index: 3, title: "third", sourceText: "body3" },
      { id: "chapter-2", index: 2, title: "second", sourceText: "body2" },
      { id: "chapter-1", index: 1, title: "first", sourceText: "body1" },
    ],
    storyboards: [{ id: "s1", episodeId: "chapter-1" }, { id: "s2", episodeId: "chapter-2" }],
    agentWorkData: [
      { id: "w1", episodeId: "chapter-1", content: "previous" },
      { id: "w2", episodeId: "chapter-2", content: "current" },
      { id: "w0", content: "shared" },
    ],
    materials: [{ id: "global" }],
  };
  const write = (name: string, raw: string | Buffer) => {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, raw);
    return target;
  };
  const sharded = (modern = true) => {
    const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 10 }), { emitChapterIndex: true });
    const prefix = modern ? "store/studio-workflow" : "studio-workflow";
    for (const file of plan.files) write(`${prefix}/${file.name}`, file.content);
    write(`${prefix}/manifest.json`, JSON.stringify(plan.manifest));
    return { plan, prefix };
  };
  return { root, allLocations, request, state, write, sharded };
}

describe("main complete sampled workflow window", { timeout: 15_000 }, () => {
  it("returns core plus target window, complete sorted lightweight index and real predecessor work", () => {
    const f = fixture(); f.sharded();
    const mirror = "# second\r\n\r\n> 源ID：source2\r\n\r\ncanonical body\r\n";
    f.write("novel/chapters/chapter-002.md", mirror);
    const result = readStudioWorkflowWindow(f.request, f.allLocations);
    const value = JSON.parse(result.value!);
    expect(result.kind).toBe("project-shards");
    expect(result.activeChapterId).toBe("chapter-2");
    expect(value.state.novelChapters.map((chapter: { id: string }) => chapter.id)).toEqual(["chapter-1", "chapter-2", "chapter-3"]);
    expect(value.state.novelChapters[0]).not.toHaveProperty("sourceText");
    expect(value.state.novelChapters[1].sourceText).toBe("body2");
    expect(value.state.novelChapters[2]).not.toHaveProperty("sourceText");
    expect(value.state.storyboards).toEqual([{ id: "s2", episodeId: "chapter-2" }]);
    expect(value.state.materials).toEqual([{ id: "global" }]);
    expect(value.state.sourceBible).toEqual(f.state.sourceBible);
    expect(result.previousAgentWorkData).toEqual([f.state.agentWorkData[0]]);
    expect(result.canonical).toEqual({ chapterId: "chapter-2", relativePath: "novel/chapters/chapter-002.md", raw: mirror });
    expect(result.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.previousAgentWorkData[0])).toBe(true);
    expect(Object.isFrozen(result.canonical)).toBe(true);
  });

  it("selects exact requested chapter and returns proven canonical absence", () => {
    const f = fixture(); f.sharded(false);
    const result = readStudioWorkflowWindow({ ...f.request, chapterId: "chapter-1" }, f.allLocations);
    expect(result.activeChapterId).toBe("chapter-1");
    expect(result.previousAgentWorkData).toEqual([]);
    expect(result.canonical?.raw).toBeNull();
    expect(() => readStudioWorkflowWindow({ ...f.request, chapterId: "not-registered" }, f.allLocations)).toThrow(/chapter/);
  });

  it("returns empty only with strict project-owned layout absence", () => {
    const f = fixture();
    const result = readStudioWorkflowWindow(f.request, f.allLocations);
    expect(result).toMatchObject({ kind: "empty", value: null, activeChapterId: null, canonical: null, previousAgentWorkData: [] });
    expect(() => readStudioWorkflowWindow({ ...f.request, chapterId: "chapter-1" }, f.allLocations)).toThrow(/chapter/);
    fs.mkdirSync(path.join(f.root, "studio-workflow"));
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/manifest|orphan/);
  });

  it("accepts strict private legacy and projects only target chapter domains", () => {
    const f = fixture(); f.write("store/studio-workflow-store.json", JSON.stringify({ state: f.state, version: 10 }));
    const result = readStudioWorkflowWindow(f.request, f.allLocations);
    expect(result.kind).toBe("project-legacy");
    expect(JSON.parse(result.value!).state.storyboards).toEqual([f.state.storyboards[1]]);
    expect(result.previousAgentWorkData).toEqual([f.state.agentWorkData[0]]);
    expect(JSON.parse(result.value!).state.novelChapters[0]).not.toHaveProperty("sourceText");
  });

  it.each(["{broken", "{}", '{"state":[],"version":10}', '{"state":{},"version":-1}', '{"state":{}}'])("rejects invalid legacy %s", (raw) => {
    const f = fixture(); f.write("studio-workflow-store.json", raw);
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow();
  });

  it.each(["studio-workflow-store.json", "studio-workflow/core.json", "store/studio-workflow-store.json"])("rejects conflicting or orphan layout %s", (other) => {
    const f = fixture(); f.sharded(); f.write(other, JSON.stringify({ state: f.state, version: 10 }));
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/Conflicting|Orphan/);
  });

  it("rejects an unreadable registered other chapter rather than accepting the target window", () => {
    const f = fixture(); const { plan, prefix } = f.sharded();
    const other = plan.files.find((file) => file.name.startsWith("chapters/chapter-3/"))!;
    f.write(`${prefix}/${other.name}`, "{broken");
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/shard/);
  });

  it("rejects a missing registered shard without fallback", () => {
    const f = fixture(); const { plan, prefix } = f.sharded();
    fs.renameSync(path.join(f.root, prefix, plan.files[0].name), path.join(f.root, "preserved-shard.json"));
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow();
  });

  it.each(["broken markdown", "# \n\nbody", Buffer.from([0xff, 0xfe])])("rejects malformed canonical bytes %s", (raw) => {
    const f = fixture(); f.sharded(); f.write("novel/chapters/chapter-002.md", raw);
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/canonical|UTF-8/);
  });

  it("rejects canonical and registered file symlinks", () => {
    const f = fixture(); f.sharded();
    const external = f.write("preserved-canonical.md", "# mirror\n\nbody");
    fs.mkdirSync(path.join(f.root, "novel/chapters"), { recursive: true });
    fs.symlinkSync(external, path.join(f.root, "novel/chapters/chapter-002.md"));
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/canonical|alias/);
  });

  it("rejects inherited registry keys and duplicate physical roots", () => {
    const f = fixture();
    expect(() => readStudioWorkflowWindow(f.request, () => Object.create({ project: f.root }) as Record<string, string>)).toThrow(/registered/);
    expect(() => readStudioWorkflowWindow(f.request, () => ({ project: f.root, other: f.root }))).toThrow(/alias|duplicate/);
    const alias = path.join(path.dirname(f.root), `${path.basename(f.root)}-alias`);
    fs.symlinkSync(f.root, alias);
    expect(() => readStudioWorkflowWindow(f.request, () => ({ project: alias }))).toThrow(/canonical|alias/);
    expect(() => readStudioWorkflowWindow(f.request, () => ({ project: f.root, other: alias }))).toThrow(/alias|duplicate/);
  });

  it("rejects canonical change after first sampled read", () => {
    const f = fixture(); f.sharded(); const file = f.write("novel/chapters/chapter-002.md", "# mirror\n\nbefore");
    const read = fs.readFileSync; let saw = false;
    vi.spyOn(fs, "readFileSync").mockImplementation((...args: Parameters<typeof fs.readFileSync>) => {
      const result = read(...args);
      if (!saw && typeof args[0] === "number" && String(result).startsWith("# mirror")) {
        saw = true; fs.writeFileSync(file, "# mirror\n\nafter");
      }
      return result;
    });
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/changed/);
    expect(saw).toBe(true);
  });


  it.each(["created", "replaced", "removed", "content"])("rejects canonical %s between capture and its second read", (mode) => {
    const f = fixture(); f.sharded();
    const canonical = path.join(f.root, "novel/chapters/chapter-002.md");
    const raw = "# mirror\n\nstable";
    if (mode !== "created") f.write("novel/chapters/chapter-002.md", raw);
    let changed = false;
    const change = () => {
      changed = true;
      if (mode === "created") f.write("novel/chapters/chapter-002.md", raw);
      if (mode === "replaced") {
        const replacement = f.write("preserved-replacement.md", raw);
        fs.renameSync(canonical, path.join(f.root, "preserved-original.md"));
        fs.renameSync(replacement, canonical);
      }
      if (mode === "removed") fs.renameSync(canonical, path.join(f.root, "preserved-original.md"));
      if (mode === "content") fs.writeFileSync(canonical, "# mirror\n\nnew body");
    };
    // 动手的时刻:正文镜像头一回读完、它的描述符关上之后(头一回读已经验完);原先没有正文镜像的,探它的时候在 novel
    // 这一级就报缺席,报缺席之后动手。1214 C 之前挂在重采的第一次清单读上;读窗口不再重采,清单一回只读三遍。
    const open = fs.openSync; const close = fs.closeSync; const lstat = fs.lstatSync;
    let descriptor: number | null = null;
    vi.spyOn(fs, "openSync").mockImplementation(((...args: Parameters<typeof fs.openSync>) => {
      const opened = open(...args);
      if (String(args[0]) === canonical) descriptor = opened;
      return opened;
    }) as typeof fs.openSync);
    vi.spyOn(fs, "closeSync").mockImplementation(((...args: Parameters<typeof fs.closeSync>) => {
      close(...args);
      if (descriptor !== null && args[0] === descriptor && !changed) change();
    }) as typeof fs.closeSync);
    vi.spyOn(fs, "lstatSync").mockImplementation(((...args: Parameters<typeof fs.lstatSync>) => {
      try { return lstat(...args); } catch (error) {
        if (!changed && String(args[0]).startsWith(path.join(f.root, "novel"))) change();
        throw error;
      }
    }) as typeof fs.lstatSync);
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/Canonical file changed/);
    expect(changed).toBe(true);
  });

  it("binds the fingerprint to all registered bytes, including unselected chapters", () => {
    const f = fixture(); const { plan, prefix } = f.sharded();
    const before = readStudioWorkflowWindow(f.request, f.allLocations);
    const other = plan.files.find((file) => file.name.startsWith("chapters/chapter-3/"))!;
    f.write(`${prefix}/${other.name}`, other.content.replace("body3", "different body"));
    const after = readStudioWorkflowWindow(f.request, f.allLocations);
    expect(after.value).toBe(before.value);
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });

  it("rejects permission and non-directory errors instead of treating them as absent", () => {
    const f = fixture(); f.sharded();
    f.write("novel", "regular file, not a directory");
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/directory/);
    const stat = fs.lstatSync;
    vi.spyOn(fs, "lstatSync").mockImplementation((...args: Parameters<typeof fs.lstatSync>) => {
      if (String(args[0]) === path.join(f.root, "novel")) throw Object.assign(new Error("denied"), { code: "EACCES" });
      return stat(...args);
    });
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow("denied");
  });

  it("rejects registry movement during the sampled read", () => {
    const f = fixture(); f.sharded();
    const other = fixture(); let calls = 0;
    expect(() => readStudioWorkflowWindow(f.request, () => ({ project: ++calls === 1 ? f.root : other.root }))).toThrow(/registration|layout changed/);
  });

  it("rejects duplicate chapter identities and canonical index ambiguity", () => {
    const f = fixture();
    f.state.novelChapters[2].id = "chapter-2";
    f.write("studio-workflow-store.json", JSON.stringify({ state: f.state, version: 10 }));
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/duplicate/);
    f.state.novelChapters[2].id = "chapter-1";
    f.state.novelChapters[1].index = -1;
    f.write("studio-workflow-store.json", JSON.stringify({ state: f.state, version: 10 }));
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/positive index/);
  });

  it("does not recompare the store after the canonical read: a shard changed then is returned as sampled, and the next capture sees it", () => {
    // 1214 C 起采样器读完之后不再整库重采。采样之后、返回之前别章的片变了:这一回交回采样时的样子;
    // 拦它在保存入口(进项目门那次比对、预检、翻清单前的整像比对),见 studio-workflow-main-save.test.ts。
    const f = fixture(); const { plan, prefix } = f.sharded();
    f.write("novel/chapters/chapter-002.md", "# mirror\n\nbody");
    const other = plan.files.find((file) => file.name.startsWith("chapters/chapter-3/"))!;
    const before = readStudioWorkflowWindow(f.request, f.allLocations);
    const read = fs.readFileSync; let changed = false;
    vi.spyOn(fs, "readFileSync").mockImplementation((...args: Parameters<typeof fs.readFileSync>) => {
      const result = read(...args);
      if (!changed && typeof args[0] === "number" && String(result).startsWith("# mirror")) {
        changed = true; f.write(`${prefix}/${other.name}`, other.content.replace("body3", "new body3"));
      }
      return result;
    });
    const during = readStudioWorkflowWindow(f.request, f.allLocations);
    expect(changed).toBe(true);
    expect(during.fingerprint).toBe(before.fingerprint);
    expect(readStudioWorkflowWindow(f.request, f.allLocations).fingerprint).not.toBe(before.fingerprint);
  });
});

/** A multi-chapter SHARDED store: every chapter owns shards under `chapters/<id>/`, plus project-level shards. */
function windowedStore(chapters: number) {
  const root = fixtures.makeDir("studio-window-remembered-");
  const id = (index: number) => `chapter-${String(index).padStart(3, "0")}`;
  const state = {
    sourceBible: { title: "core" },
    activeChapterId: id(3),
    novelChapters: Array.from({ length: chapters }, (_, position) => {
      const index = position + 1;
      return { id: id(index), index, title: `第${index}章`, sourceText: `正文 ${index}:带非 ASCII 字符 "引号" 与反斜杠 \\。` };
    }),
    storyboards: Array.from({ length: chapters }, (_, position) => ({ id: `s-${position + 1}`, episodeId: id(position + 1), prompt: `镜 ${position + 1}` })),
    agentWorkData: [{ id: "w-2", episodeId: id(2), content: "上一章的工作" }, { id: "w-0", content: "无章归属" }],
    materials: [{ id: "global" }],
  };
  const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 7 }), { emitChapterIndex: true });
  const store = path.join(root, "store", "studio-workflow");
  for (const file of plan.files) {
    fs.mkdirSync(path.dirname(path.join(store, file.name)), { recursive: true });
    fs.writeFileSync(path.join(store, file.name), file.content);
  }
  fs.writeFileSync(path.join(store, "manifest.json"), JSON.stringify(plan.manifest));
  fs.mkdirSync(path.join(root, "novel", "chapters"), { recursive: true });
  fs.writeFileSync(path.join(root, "novel", "chapters", "chapter-003.md"), "# 第3章\r\n\r\n> 源ID：source3\r\n\r\n正文 3。\r\n");
  return { root, allLocations: () => ({ project: root }), store, plan, request: { projectId: "project", readId: "window-read" },
    chapterShards: plan.manifest.shards.filter((name) => name.startsWith("chapters/")) };
}

/** Pass-through spy on directory listings: which directories were listed, and how often. */
function watchListings() {
  const read = fs.readdirSync;
  const listed: string[] = [];
  vi.spyOn(fs, "readdirSync").mockImplementation(((target: fs.PathLike) => {
    listed.push(String(target));
    return read(target);
  }) as unknown as typeof fs.readdirSync);
  return { listed, of: (directory: string) => listed.filter((entry) => entry === directory).length };
}

/** Pass-through spy on path resolution: which paths `fs.realpathSync` was asked for, in order. */
function watchResolutions() {
  const realpathSync: (target: fs.PathLike) => string = fs.realpathSync;
  const resolved: string[] = [];
  vi.spyOn(fs, "realpathSync").mockImplementation(((...args: Parameters<typeof fs.realpathSync>) => {
    resolved.push(String(args[0]));
    return realpathSync(args[0]);
  }) as unknown as typeof fs.realpathSync);
  return resolved;
}

/** macOS/Windows default volumes resolve a name regardless of case; only there can a differently-spelled name resolve at all. */
function caseInsensitiveVolume(): boolean {
  const directory = fixtures.makeDir("studio-window-spelling-");
  try {
    fs.writeFileSync(path.join(directory, "Spelling.json"), "{}");
    return fs.existsSync(path.join(directory, "SPELLING.JSON"));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * `fs.statfsSync(path).type`: APFS answered 26 on this Mac's system disk on 2026-12-06 (measured on /, on
 * /System/Volumes/Data, on the store's directory and on the temp volume) and 25 after the 12-19 reboot — the
 * number is assigned per boot; the exFAT volume mounted on the same Mac answers 24. Tests inject these rather
 * than rely on the volume they happen to run on. Measured or not is "the reference volume's own code" (1220),
 * so the stand-in answers MEASURED_TYPE for the reference volume whatever it answers for the directories.
 */
const MEASURED_TYPE = 26;
const UNMEASURED_TYPE = 24;

/** Stands in for `fs.statfsSync`, which the window capture's own sections read the filesystem type through.
 *  报没实测过的类型码 = 「不在实测文件系统上」。真 Windows 上 NTFS 按文件号认、不看类型码(1226):说「没实测过」时把那一支也关掉,
 *  否则在 Windows 上它照样算实测。 */
function reportFilesystemType(type: number) {
  vi.stubEnv("MYSTUDIO_WORKFLOW_NTFS_SLOW_PATH", type === UNMEASURED_TYPE ? "1" : "");
  vi.spyOn(fs, "statfsSync").mockImplementation(((target: fs.PathLike) => ({
    type: String(target) === STUDIO_WORKFLOW_REFERENCE_VOLUME ? MEASURED_TYPE : type,
  })) as unknown as typeof fs.statfsSync);
}
function unreadableFilesystemType() {
  vi.stubEnv("MYSTUDIO_WORKFLOW_NTFS_SLOW_PATH", "1");
  vi.spyOn(fs, "statfsSync").mockImplementation((() => {
    throw Object.assign(new Error("statfs unavailable"), { code: "EIO" });
  }) as unknown as typeof fs.statfsSync);
}

describe("window capture with remembered directory listings", { timeout: 15_000 }, () => {
  // A directory's listing is remembered only once the directory has been quiet for a while, and only on the
  // one filesystem that was measured. A fixture's own directories are new, so moving the wall clock an hour
  // ahead is what exercises remembering for them; on the real clock they are listed afresh, exactly as before.
  const pastQuietWindow = () => vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);

  it("returns the complete sampled window it returned before any listing was remembered", () => {
    const f = windowedStore(6);
    const capture = captureStudioWorkflowWindow(f.request, f.allLocations);
    // Everything but the fingerprint is machine-independent bytes. This digest was produced by the
    // implementation before directory listings were remembered (HEAD 07eb05bca).
    const { fingerprint, ...stable } = capture.response;
    expect(crypto.createHash("sha256").update(JSON.stringify(stable)).digest("hex"))
      .toBe("75c9a20b770de4a116d98c87adb9bed91eab9aca81ad5d6b97e973a14c4a248c");
    // The fingerprint is sha256 of exactly these bytes: project, kind, every registered name with its byte
    // length and sha256 in manifest order, canonical. (1208 读窗口不再把登记片的全文留在堆里:指纹改为对各片的
    // 名、字节数、sha256 再哈希,值与改前的算法无关;「指纹绑定全部登记字节」的意图由「binds the fingerprint to
    // all registered bytes」一例继续。)
    const registered = [capture.snapshot!.manifest, ...capture.snapshot!.shards];
    expect(fingerprint).toBe(crypto.createHash("sha256").update(JSON.stringify([
      capture.project, capture.response.kind, registered.map((file) => [file.name, file.byteLength, file.sha256]), capture.response.canonical,
    ])).digest("hex"));
    // Registered identities: the manifest and every shard, in manifest order, each its own lstat identity.
    // 按 64 位精确读(1226):NTFS 的文件号过了 2^53,普通数字读会取整,而产品给的是精确值——期望值也得精确,否则真 Windows 上这一条假红。
    expect(capture.registeredIdentities).toEqual(registered.map((file) => {
      const stat = fs.lstatSync(path.join(f.store, file.name), { bigint: true });
      return `${stat.dev}:${stat.ino}`;
    }));
  });

  it("returns byte for byte the same capture whether listings are remembered or every directory is listed afresh", () => {
    const f = windowedStore(6);
    const chapters = path.join(f.store, "chapters");
    const listings = watchListings();
    const realNow = Date.now();
    // A wall clock earlier than every directory's own times (the fixture's and its ancestors') leaves
    // nothing quiet: this capture lists every parent afresh on every probe, as before any listing was
    // remembered (once per identity pass per shard).
    vi.spyOn(Date, "now").mockReturnValue(0);
    const listedAfresh = captureStudioWorkflowWindow(f.request, f.allLocations);
    expect(listings.of(chapters)).toBe(2 * f.chapterShards.length);
    vi.spyOn(Date, "now").mockReturnValue(realNow + 3_600_000);
    reportFilesystemType(MEASURED_TYPE);
    const remembered = captureStudioWorkflowWindow(f.request, f.allLocations);
    // The measured filesystem remembered within the section (1213 B 重钉,原为 +2): one section now covers the
    // samplers and both identity passes, and only its close lists `chapters`: once, not 2 × shards more.
    expect(listings.of(chapters)).toBe(2 * f.chapterShards.length + 1);
    // response, project, layout signature, snapshot bytes, registered identities and canonical file alike
    expect(JSON.stringify(remembered)).toBe(JSON.stringify(listedAfresh));
  });

  it("lists each shard directory a fixed number of times per capture instead of once per registered shard", () => {
    const f = windowedStore(12);
    expect(f.chapterShards.length).toBeGreaterThan(12);
    pastQuietWindow();
    reportFilesystemType(MEASURED_TYPE);
    const listings = watchListings();
    const capture = captureStudioWorkflowWindow(f.request, f.allLocations);
    expect(capture.registeredIdentities).toHaveLength(f.plan.manifest.shards.length + 1);
    // 1213 B 重钉(原为 2):采样器、两次身份登记共用一段。`chapters` 一次——段尾查各章节目录自己的名字时列一次;
    // 每个章节目录一次——采样器读完该目录第一片之后的快探查片名时列一次。之后都记住了。
    expect(listings.of(path.join(f.store, "chapters"))).toBe(1);
    for (const name of f.chapterShards) expect(listings.of(path.join(f.store, path.dirname(name)))).toBe(1);
  });

  it("on a filesystem that was not measured it lists every parent afresh on every probe and returns the same window", () => {
    const f = windowedStore(6);
    const chapters = path.join(f.store, "chapters");
    const listings = watchListings();
    pastQuietWindow();
    reportFilesystemType(UNMEASURED_TYPE);
    const unmeasured = captureStudioWorkflowWindow(f.request, f.allLocations);
    expect(listings.of(chapters)).toBe(2 * f.chapterShards.length);
    reportFilesystemType(MEASURED_TYPE);
    const remembered = captureStudioWorkflowWindow(f.request, f.allLocations);
    // The measured filesystem remembered within the section: one more (the close), not 2 × shards more.
    expect(listings.of(chapters)).toBe(2 * f.chapterShards.length + 1);
    expect(JSON.stringify(unmeasured)).toBe(JSON.stringify(remembered));
  });

  it("when the filesystem type cannot be read it lists every parent afresh on every probe and still returns the same window", () => {
    const f = windowedStore(6);
    const chapters = path.join(f.store, "chapters");
    const listings = watchListings();
    pastQuietWindow();
    unreadableFilesystemType();
    const unreadable = captureStudioWorkflowWindow(f.request, f.allLocations);
    expect(listings.of(chapters)).toBe(2 * f.chapterShards.length);
    reportFilesystemType(MEASURED_TYPE);
    const remembered = captureStudioWorkflowWindow(f.request, f.allLocations);
    expect(JSON.stringify(unreadable)).toBe(JSON.stringify(remembered));
  });

  it("resolves each shard directory's chain twice in a capture, however many registered shards it holds", () => {
    const f = windowedStore(6);
    pastQuietWindow();
    reportFilesystemType(MEASURED_TYPE);
    const resolved = watchResolutions();
    captureStudioWorkflowWindow(f.request, f.allLocations);
    // 一次采集一段(采样器与两次身份登记共用):采样器读每个章节目录的头一片之前把整条路径解析一次并记下这个目录,
    // 段尾把目录自己解析一次,共两次;目录里其余的片、复核读、两次身份登记都只在段内快探(lstat 目录与片自己),不解析。
    // 改之前每片六次:采样器首读、复核读各两次,两次身份登记各一次(本例实测 130 次)。
    const directories = new Set(f.chapterShards.map((name) => path.dirname(path.join(f.store, name))));
    expect(2 * directories.size).toBeLessThan(6 * f.chapterShards.length);
    expect(resolved.filter((target) => target.startsWith(`${path.join(f.store, "chapters")}${path.sep}`))).toHaveLength(2 * directories.size);
  });

  it("still rejects a registered directory that exists on disk under another spelling", (ctx) => {
    const f = windowedStore(4);
    if (!caseInsensitiveVolume()) { ctx.skip(); return; }
    fs.renameSync(path.join(f.store, "chapters"), path.join(f.store, "Chapters"));
    pastQuietWindow();
    expect(() => captureStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/alias/);
  });
});

describe("remembered directory listings last for one synchronous section of path probes", { timeout: 15_000 }, () => {
  const pastQuietWindow = () => vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);

  function section() {
    const root = fixtures.makeDir("studio-probe-listing-");
    const dir = path.join(root, "d");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "keep.json"), "{}");
    return { dir, keep: path.join(dir, "keep.json"), listings: watchListings() };
  }
  /** 同一份读数,只把 directoryKey 信的那几样之一改成不是原来那个(读数是 64 位精确读的,字段都是 bigint)。 */
  const restated = (stat: fs.BigIntStats, field: "dev" | "ino" | "size" | "mtimeNs" | "ctimeNs") =>
    Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { [field]: stat[field] + 1n });
  // A section whose filesystem type reader answers with the measured type, whatever volume the test runs on.
  const onMeasuredFilesystem = () => createStudioWorkflowDirectoryListings(() => MEASURED_TYPE);

  it("lists the parent afresh on every probe when no section is given", () => {
    const f = section(); pastQuietWindow();
    probeStudioWorkflowReadPath(f.keep);
    probeStudioWorkflowReadPath(f.keep);
    expect(f.listings.of(f.dir)).toBe(2);
  });

  it("asks fs.statfsSync for the parent's filesystem type when a section is given no reader of its own", () => {
    const f = section(); pastQuietWindow();
    // 这一条说的是类型码那条判据:平台给成 macOS。Windows 上 NTFS 按文件号认,不问类型码(1226,studio-workflow-ntfs.test.ts)。
    const statfs = vi.spyOn(fs, "statfsSync");
    probeStudioWorkflowReadPath(f.keep, createStudioWorkflowDirectoryListings(undefined, "darwin"));
    expect(statfs.mock.calls.map(([target]) => String(target))).toContain(f.dir);
  });

  it("on the measured filesystem itself a section given no reader remembers", (ctx) => {
    const f = section();
    // Means something only where the temp volume is on the reference volume's own filesystem, read through the
    // real `fs.statfsSync` on both and judged as the product judges it; elsewhere (no such volume, another
    // filesystem) it is skipped, not faked.
    let own = 0;
    let reference = 0;
    try { own = fs.statfsSync(f.dir).type; reference = fs.statfsSync(STUDIO_WORKFLOW_REFERENCE_VOLUME).type; } catch { ctx.skip(); return; }
    if (!(Number.isInteger(own) && own > 0 && own === reference)) { ctx.skip(); return; }
    pastQuietWindow();
    const listings = createStudioWorkflowDirectoryListings();
    probeStudioWorkflowReadPath(f.keep, listings);
    probeStudioWorkflowReadPath(f.keep, listings);
    expect(f.listings.of(f.dir)).toBe(1);
  });

  it("remembers on a filesystem answering any code, so long as it is the reference volume's own: 25 is this Mac's APFS since the 12-19 reboot", () => {
    const f = section(); pastQuietWindow();
    // 号码不写死,与参照卷相同就算(1220):写死 26 的时候这一条是红的。
    // 平台给成 macOS:这一条说的是类型码那条判据,Windows 上按文件号认 NTFS 的那一支不参与(1226,studio-workflow-ntfs.test.ts)。
    const listings = createStudioWorkflowDirectoryListings(() => 25, "darwin");
    probeStudioWorkflowReadPath(f.keep, listings);
    probeStudioWorkflowReadPath(f.keep, listings);
    expect(f.listings.of(f.dir)).toBe(1);
  });

  it("lists the parent afresh on every probe when its filesystem reports another type than the reference volume", () => {
    const f = section(); pastQuietWindow();
    // 平台给成 macOS:下面几条说的都是类型码那条判据,Windows 上按文件号认 NTFS 的那一支不参与。
    const listings = createStudioWorkflowDirectoryListings((directory) =>
      directory === STUDIO_WORKFLOW_REFERENCE_VOLUME ? MEASURED_TYPE : UNMEASURED_TYPE, "darwin");
    const first = probeStudioWorkflowReadPath(f.keep, listings);
    const second = probeStudioWorkflowReadPath(f.keep, listings);
    expect(second?.ino).toBe(first?.ino);
    expect(f.listings.of(f.dir)).toBe(2);
  });

  it.each([["undefined", undefined], ["NaN", Number.NaN]] as const)("lists the parent afresh on every probe when no type code can be had (%s)", (_label, code) => {
    const f = section(); pastQuietWindow();
    const listings = createStudioWorkflowDirectoryListings(() => code as number, "darwin");
    probeStudioWorkflowReadPath(f.keep, listings);
    probeStudioWorkflowReadPath(f.keep, listings);
    expect(f.listings.of(f.dir)).toBe(2);
  });

  it("lists the parent afresh on every probe when the filesystem type cannot be read, and still answers", () => {
    const f = section(); pastQuietWindow();
    const listings = createStudioWorkflowDirectoryListings(() => {
      throw Object.assign(new Error("statfs unavailable"), { code: "EIO" });
    }, "darwin");
    const first = probeStudioWorkflowReadPath(f.keep, listings);
    const second = probeStudioWorkflowReadPath(f.keep, listings);
    expect(first?.isFile()).toBe(true);
    expect(second?.ino).toBe(first?.ino);
    expect(f.listings.of(f.dir)).toBe(2);
  });

  it("lists an unchanged parent once within a section, and a new section remembers nothing", () => {
    const f = section(); pastQuietWindow();
    const listings = onMeasuredFilesystem();
    const first = probeStudioWorkflowReadPath(f.keep, listings);
    const second = probeStudioWorkflowReadPath(f.keep, listings);
    expect(second?.ino).toBe(first?.ino);
    expect(f.listings.of(f.dir)).toBe(1);
    probeStudioWorkflowReadPath(f.keep, onMeasuredFilesystem());
    expect(f.listings.of(f.dir)).toBe(2);
  });

  it.each(["dev", "ino", "size", "mtimeNs", "ctimeNs"] as const)("lists the parent again when its %s is not what it was", (field) => {
    const f = section(); pastQuietWindow();
    const listings = onMeasuredFilesystem();
    probeStudioWorkflowReadPath(f.keep, listings);
    expect(f.listings.of(f.dir)).toBe(1);
    const lstat = fs.lstatSync;
    // Nothing else changes on disk: the parent merely no longer answers with the remembered identity,
    // as a replaced or modified directory would not.
    vi.spyOn(fs, "lstatSync").mockImplementation(((target: fs.PathLike) =>
      target === f.dir ? restated(lstat(target as string, { bigint: true }), field) : lstat(target as string, { bigint: true })) as typeof fs.lstatSync);
    probeStudioWorkflowReadPath(f.keep, listings);
    expect(f.listings.of(f.dir)).toBe(2);
  });

  it("takes the parent's identity at the moment of the listing check, not from the segment's earlier stat", () => {
    const f = section(); pastQuietWindow();
    const listings = onMeasuredFilesystem();
    probeStudioWorkflowReadPath(f.keep, listings);
    expect(f.listings.of(f.dir)).toBe(1);
    const lstat = fs.lstatSync;
    let stats = 0;
    vi.spyOn(fs, "lstatSync").mockImplementation(((target: fs.PathLike) => {
      // 产品此刻一律按 64 位精确读;替换的那几次也照这个读法读。
      const stat = lstat(target as string, { bigint: true });
      // Within one probe the parent is stated twice: as the segment's parent, then for the listing check.
      return target === f.dir && ++stats === 2 ? restated(stat, "ctimeNs") : stat;
    }) as typeof fs.lstatSync);
    probeStudioWorkflowReadPath(f.keep, listings);
    expect(stats).toBe(2);
    expect(f.listings.of(f.dir)).toBe(2);
  });

  it("does not remember a parent changed inside the quiet window: it is listed afresh until its times are older", () => {
    const f = section();
    // Real clock: the directory was just created.
    const listings = onMeasuredFilesystem();
    probeStudioWorkflowReadPath(f.keep, listings);
    probeStudioWorkflowReadPath(f.keep, listings);
    expect(f.listings.of(f.dir)).toBe(2);
    pastQuietWindow();
    probeStudioWorkflowReadPath(f.keep, listings);
    probeStudioWorkflowReadPath(f.keep, listings);
    expect(f.listings.of(f.dir)).toBe(3);
  });

  it("admits an entry created after an earlier probe of the same section", () => {
    const f = section(); pastQuietWindow();
    const listings = onMeasuredFilesystem();
    expect(probeStudioWorkflowReadPath(f.keep, listings)?.isFile()).toBe(true);
    const added = path.join(f.dir, "added.json");
    fs.writeFileSync(added, "{}");
    expect(probeStudioWorkflowReadPath(added, listings)?.isFile()).toBe(true);
    expect(f.listings.of(f.dir)).toBe(2);
  });

  it("still rejects a name that resolves only under another spelling after that spelling replaced the real entry", (ctx) => {
    if (!caseInsensitiveVolume()) { ctx.skip(); return; }
    const f = section();
    const exact = path.join(f.dir, "Sub");
    fs.mkdirSync(exact);
    fs.writeFileSync(path.join(exact, "x.json"), "{}");
    pastQuietWindow();
    const listings = onMeasuredFilesystem();
    expect(probeStudioWorkflowReadPath(path.join(exact, "x.json"), listings)?.isFile()).toBe(true);
    fs.renameSync(exact, path.join(f.dir, "sub"));
    expect(fs.existsSync(path.join(exact, "x.json"))).toBe(true);
    expect(() => probeStudioWorkflowReadPath(path.join(exact, "x.json"), listings)).toThrow(/alias/);
  });

  it("resolves the whole path once per probe, however deep, and resolves what exists before answering absent", () => {
    const f = section();
    const resolved: string[] = [];
    const realpathSync: (target: fs.PathLike) => string = fs.realpathSync;
    vi.spyOn(fs, "realpathSync").mockImplementation(((...args: Parameters<typeof fs.realpathSync>) => {
      resolved.push(String(args[0]));
      return realpathSync(args[0]);
    }) as unknown as typeof fs.realpathSync);
    expect(probeStudioWorkflowReadPath(f.keep)?.isFile()).toBe(true);
    // Resolving the whole path judges every segment at once: none is resolved again per level.
    expect(resolved).toEqual([f.keep]);
    resolved.length = 0;
    expect(probeStudioWorkflowReadPath(path.join(f.dir, "absent.json"))).toBeNull();
    expect(resolved).toEqual([f.dir]);
  });

  it("asks a directory for its filesystem type once within a section, however many probes pass through it", () => {
    const f = section(); pastQuietWindow();
    const asked: string[] = [];
    // 参照卷每段问一次,那一次不算在目录里(1220)。
    // 平台给成 macOS:这一条数的是类型码读法被问过几次。Windows 上 NTFS 按文件号认、不问类型码,不写平台的话 asked 恒为空,这条计数就落空(1226)。
    const listings = createStudioWorkflowDirectoryListings((directory) => {
      if (directory !== STUDIO_WORKFLOW_REFERENCE_VOLUME) asked.push(directory);
      return MEASURED_TYPE;
    }, "darwin");
    // Every level from the root to the file's directory is asked once: the root, and one per directory below it.
    const levels = f.keep.split(path.sep).filter(Boolean).length;
    for (let probe = 0; probe < 3; probe += 1) expect(probeStudioWorkflowReadPath(f.keep, listings)?.isFile()).toBe(true);
    expect(asked).toHaveLength(levels);
    expect(new Set(asked).size).toBe(levels);
  });
});
