// @vitest-environment node
// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowSaveQuery, StudioWorkflowWindowSaveRequest } from "@/types/studio-workflow-window";

const io = vi.hoisted(() => ({
  getItem: vi.fn(async (_key: string): Promise<string | null> => null),
  setItem: vi.fn(async (_key: string, _value: string): Promise<void> => undefined),
  removeItem: vi.fn(async (_key: string): Promise<void> => { throw new Error("Fixture deletion is forbidden"); }),
}));
vi.mock("./indexed-db-storage", () => ({ fileStorage: io, writeFileStorageItem: io.setItem }));
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({ activeProjectId: "stale-window-project", projects: [{ id: "stale-window-project" }] }),
    persist: { hasHydrated: () => true },
  },
}));
vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: { getState: () => ({ resourceSharing: {} }) },
}));

import { readStudioWorkflowWindow } from "../../electron/storage/studio-workflow-read-window";
import { createStudioWorkflowMainSaveService } from "../../electron/storage/studio-workflow-main-save";
import { createStudioWorkflowProjectGate } from "../../electron/storage/studio-workflow-project-gate";
import { captureStudioWorkflowSnapshot } from "../../electron/storage/studio-workflow-store-snapshot";
import {
  __resetModuleStorageWriteLockForTests,
  createStudioWorkflowShardedStorage,
  type StudioWorkflowReadSource,
} from "./storage-project-sharded";
import { clearPersistenceFailure, getPersistenceFailures } from "./persistence-status";
import { planStudioWorkflowShards } from "./studio-workflow-shards";

const fixtures = createStorageTestFixtures();
const PID = "stale-window-project";
const STORE = "studio-workflow-store";
const CHAPTER = "chapter-001";
const G0_PROMPT = "G0 original window storyboard";
const G1_PROMPT = "G1 newer published storyboard";
type Envelope = { state: { storyboards: Array<{ id: string; episodeId: string; prompt: string }> }; version: number };
type Mutation = { kind: string; from: string; to?: string };

function seedValue(): string {
  return JSON.stringify({ state: {
    activeChapterId: CHAPTER,
    novelChapters: [{ id: CHAPTER, index: 1, title: "Isolated stale save", sourceText: "G0 chapter body" }],
    storyboards: [{ id: "storyboard-001", episodeId: CHAPTER, prompt: G0_PROMPT }],
    sourceBible: "fixture core must survive",
    materials: [{ id: "fixture-global-material" }],
  }, version: 10 });
}

function changePrompt(value: string, prompt: string): string {
  const envelope = JSON.parse(value) as Envelope;
  envelope.state.storyboards[0]!.prompt = prompt;
  return JSON.stringify(envelope);
}

function storyboardFiles(value: string) {
  return planStudioWorkflowShards(value, { emitChapterIndex: true }).files.filter((file) => {
    const envelope = JSON.parse(file.content) as { state: { storyboards?: unknown[] } };
    return Array.isArray(envelope.state.storyboards) && envelope.state.storyboards.length > 0;
  });
}

function recordEvidence(name: string, evidence: unknown): void {
  const directory = process.env.MYSTUDIO_STALE_WINDOW_RED_EVIDENCE_DIR;
  if (!directory) return;
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, `${name}.json`), JSON.stringify(evidence, null, 2));
}

function fixture(options: { legacyBridge?: boolean } = {}) {
  const root = fixtures.makeDir("studio-stale-window-red-");
  // All bridge paths remain inside this new temporary root; no registry is imported.
  const shardDirectory = path.join(root, "store/studio-workflow");
  const mutations: Mutation[] = [];
  const write = (target: string, raw: string) => {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, raw);
  };
  const relativeKey = (key: string) => {
    const prefix = `_p/${PID}/`;
    if (!key.startsWith(prefix)) throw new Error(`Fixture rejects nonproject key: ${key}`);
    const relative = key.slice(prefix.length);
    if (path.isAbsolute(relative) || relative.split("/").some((part) => !part || part === "." || part === "..")) {
      throw new Error(`Fixture rejects unsafe key: ${key}`);
    }
    return relative;
  };
  const jsonPath = (key: string) => path.join(root, "store", `${relativeKey(key)}.json`);
  const projectPath = (key: string) => {
    const relative = relativeKey(key);
    return path.join(root, relative.startsWith("studio-workflow/") ? `store/${relative}` : relative);
  };
  const readText = (target: string) => {
    try { return fs.readFileSync(target, "utf8"); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  };
  const entries = (key: string) => {
    const directory = path.join(root, "store", relativeKey(key));
    return fs.existsSync(directory) ? fs.readdirSync(directory, { withFileTypes: true }) : [];
  };
  const plan = planStudioWorkflowShards(seedValue(), { emitChapterIndex: true });
  for (const file of plan.files) write(path.join(shardDirectory, file.name), file.content);
  write(path.join(shardDirectory, "manifest.json"), JSON.stringify(plan.manifest, null, 2));

  io.getItem.mockImplementation(async (key) => readText(jsonPath(key)));
  io.setItem.mockImplementation(async (key, raw) => {
    mutations.push({ kind: "file-write", from: key });
    write(jsonPath(key), raw);
  });
  // Observe real service mutations, retaining the original public-adapter
  // assertions; the new main save itself is never replaced with a fake writer.
  const nativeWrite = fs.writeFileSync.bind(fs);
  vi.spyOn(fs, "writeFileSync").mockImplementation((...args) => {
    if (typeof args[0] === "string" && args[0].startsWith(`${root}${path.sep}`)) {
      mutations.push({ kind: "file-write", from: path.relative(root, args[0]) });
    } else if (typeof args[0] === "number") {
      mutations.push({ kind: "file-write", from: `fd:${args[0]}` });
    }
    nativeWrite(...args);
  });
  const nativeRename = fs.renameSync.bind(fs);
  vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (typeof from === "string" && from.startsWith(`${root}${path.sep}`)) {
      mutations.push({ kind: "rename", from: path.relative(root, from), to: String(to) });
    }
    nativeRename(from, to);
  });
  const allLocations = () => ({ [PID]: root });
  const owner = { sender: {}, frame: {}, url: "app://fixture", isCurrent: () => true };
  const gate = createStudioWorkflowProjectGate(allLocations);
  const service = createStudioWorkflowMainSaveService({ gate, allLocations });
  const mainRead = vi.fn(async (request: StudioWorkflowWindowReadRequest) => options.legacyBridge
    ? readStudioWorkflowWindow(request, allLocations) : service.read(request, owner));
  const mainSave = vi.fn((request: StudioWorkflowWindowSaveRequest) => service.save(request, owner));
  const mainQuery = vi.fn((request: StudioWorkflowWindowSaveQuery) => service.query(request, owner));
  vi.stubGlobal("window", {
    fileStorage: {
      readStudioWorkflowWindow: mainRead,
      ...(!options.legacyBridge ? { saveStudioWorkflowWindow: mainSave, queryStudioWorkflowWindowSave: mainQuery } : {}),
      exists: async (key: string) => fs.existsSync(jsonPath(key)),
      renameItem: async (from: string, to: string) => {
        mutations.push({ kind: "rename", from, to });
        if (!fs.existsSync(jsonPath(from)) || fs.existsSync(jsonPath(to))) return false;
        fs.mkdirSync(path.dirname(jsonPath(to)), { recursive: true });
        fs.renameSync(jsonPath(from), jsonPath(to));
        return true;
      },
      listKeys: async (key: string) => entries(key).filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
        .map((entry) => `${key}/${entry.name.slice(0, -5)}`),
      listDirs: async (key: string) => entries(key).filter((entry) => entry.isDirectory()).map((entry) => entry.name),
      removeDir: async () => { throw new Error("Fixture directory deletion is forbidden"); },
    },
    projectFiles: {
      writeBinary: async ({ projectId, relativePath, bytes }: { projectId: string; relativePath: string; bytes: Uint8Array }) => {
        const key = `_p/${projectId}/${relativePath}`;
        mutations.push({ kind: "lock-write", from: key });
        write(projectPath(key), Buffer.from(bytes).toString("utf8"));
        return { success: true };
      },
      readText: async ({ projectId, relativePath }: { projectId: string; relativePath: string }) => {
        const raw = readText(projectPath(`_p/${projectId}/${relativePath}`));
        return raw === null ? null : { success: true, text: raw };
      },
      writeText: async (key: string, raw: string) => {
        mutations.push({ kind: "readme-write", from: key });
        write(projectPath(key), raw);
        return { success: true };
      },
    },
  });
  const adapter = () => {
    let source: StudioWorkflowReadSource | null = null;
    const storage = createStudioWorkflowShardedStorage(STORE, {
      isHydrated: () => true,
      onReadSource: (next) => { source = next; },
      getReadOwnership: () => ({ memory: source, read: source }),
      adoptRecoveredWindowRead: () => undefined,
      requestResave: () => undefined,
    });
    return { storage, source: () => source };
  };
  const tree = () => {
    const result: Array<{ relative: string; kind: "directory" | "file"; base64?: string }> = [];
    const visit = (directory: string) => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const absolute = path.join(directory, entry.name);
        const relative = path.relative(root, absolute);
        if (entry.isDirectory()) { result.push({ relative, kind: "directory" }); visit(absolute); }
        else {
          if (!entry.isFile()) throw new Error("Fixture contains a nonregular file");
          result.push({ relative, kind: "file", base64: fs.readFileSync(absolute).toString("base64") });
        }
      }
    };
    visit(root);
    return result;
  };
  return { root, shardDirectory, mutations, mainRead, mainSave, mainQuery, adapter, tree };
}

afterEach(async () => {
  await __resetModuleStorageWriteLockForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const { key } of getPersistenceFailures()) clearPersistenceFailure(key);
  vi.clearAllMocks();
});

describe("ordinary window save source generation admission", { timeout: 15_000 }, () => {
  it("preserves the missing-capability compatibility save through the original generic bridge", async () => {
    const f = fixture({ legacyBridge: true });
    const current = f.adapter();
    const raw = await current.storage.getItem(STORE);
    expect(current.source()?.windowRead?.sourceToken).toBeUndefined();
    await current.storage.setItem(STORE, changePrompt(raw!, G1_PROMPT));
    expect(io.setItem).toHaveBeenCalled();
    expect(f.mainSave).not.toHaveBeenCalled();
    expect(f.mainQuery).not.toHaveBeenCalled();
    const readback = readStudioWorkflowWindow({ projectId: PID, readId: "legacy-compat-readback" }, () => ({ [PID]: f.root }));
    expect((JSON.parse(readback.value!) as Envelope).state.storyboards[0]!.prompt).toBe(G1_PROMPT);
  });

  it("captures the first payload at the actual setItem entry and dispatches the held one after it lands, latest wins", async () => {
    const f = fixture();
    const current = f.adapter();
    const raw = await current.storage.getItem(STORE);
    const firstValue = changePrompt(raw!, "first held-behind edit");
    const secondValue = changePrompt(raw!, "second latest edit");
    const first = current.storage.setItem(STORE, firstValue);
    const second = current.storage.setItem(STORE, secondValue);
    // 存盘请求合并(1230):入口处只发出首笔;第二笔在首笔在途期间暂存。
    expect(f.mainSave).toHaveBeenCalledTimes(1);
    const firstRequest = f.mainSave.mock.calls[0]![0];
    expect(firstRequest.value).toBe(firstValue);
    expect(firstRequest.predecessorRequestId).toBeNull();
    expect(firstRequest.sourceToken).toBe(current.source()?.windowRead?.sourceToken);
    expect(Object.isFrozen(firstRequest)).toBe(true);
    await first;
    // 首笔落定后才发出,前驱是首笔,读号与凭证都来自同一次读。
    expect(f.mainSave).toHaveBeenCalledTimes(2);
    const secondRequest = f.mainSave.mock.calls[1]![0];
    expect(secondRequest.value).toBe(secondValue);
    expect(secondRequest.predecessorRequestId).toBe(firstRequest.requestId);
    expect(secondRequest.readId).toBe(firstRequest.readId);
    await second;
    expect(io.setItem).not.toHaveBeenCalled();
    expect(f.mainRead).toHaveBeenCalledTimes(1);
    const readback = readStudioWorkflowWindow({ projectId: PID, readId: "held-readback" }, () => ({ [PID]: f.root }));
    expect((JSON.parse(readback.value!) as Envelope).state.storyboards[0]!.prompt).toBe("second latest edit");
  }, 105_000);

  it("publishes only the first and the latest of three quick saves from one read window, leaving two bundles", async () => {
    const f = fixture();
    const current = f.adapter();
    const raw = await current.storage.getItem(STORE);
    const bundleDirectory = path.join(f.root, ".studio-workflow-save-bundles");
    const bundleCount = () => (fs.existsSync(bundleDirectory) ? fs.readdirSync(bundleDirectory).length : 0);
    const saves = [
      current.storage.setItem(STORE, changePrompt(raw!, "burst A")),
      current.storage.setItem(STORE, changePrompt(raw!, "burst B")),
      current.storage.setItem(STORE, changePrompt(raw!, "burst C")),
    ];
    expect(f.mainSave).toHaveBeenCalledTimes(1);
    // 暂存的派发发生在首笔落定之后的微任务里:先等适配器的 promise,再数包。
    await Promise.all(saves);
    expect(f.mainSave).toHaveBeenCalledTimes(2);
    expect(f.mainSave.mock.calls[1]![0]).toMatchObject({ value: changePrompt(raw!, "burst C"),
      predecessorRequestId: f.mainSave.mock.calls[0]![0].requestId });
    expect(bundleCount()).toBe(2);
    const readback = readStudioWorkflowWindow({ projectId: PID, readId: "burst-readback" }, () => ({ [PID]: f.root }));
    expect((JSON.parse(readback.value!) as Envelope).state.storyboards[0]!.prompt).toBe("burst C");
    expect(io.setItem).not.toHaveBeenCalled();
  }, 105_000);

  it("does not send a save whose payload equals the last published one, leaving bundles and bytes unchanged", async () => {
    const f = fixture();
    const current = f.adapter();
    const raw = await current.storage.getItem(STORE);
    const updated = changePrompt(raw!, G1_PROMPT);
    await current.storage.setItem(STORE, updated);
    const bundleDirectory = path.join(f.root, ".studio-workflow-save-bundles");
    const bundles = fs.readdirSync(bundleDirectory).length;
    const before = f.tree();
    const mutationCount = f.mutations.length;
    await current.storage.setItem(STORE, updated);
    expect(f.mainSave).toHaveBeenCalledTimes(1);
    expect(fs.readdirSync(bundleDirectory).length).toBe(bundles);
    expect(f.tree()).toEqual(before);
    expect(f.mutations.slice(mutationCount)).toEqual([]);
    expect(f.mainRead).toHaveBeenCalledTimes(1);
    expect(io.setItem).not.toHaveBeenCalled();
  }, 30_000);

  it("rejects a present capability with missing whole-save bridge before any mutation", async () => {
    const f = fixture();
    const current = f.adapter();
    const raw = await current.storage.getItem(STORE);
    expect(current.source()?.windowRead?.sourceToken).toEqual(expect.any(String));
    Object.assign(window.fileStorage!, { saveStudioWorkflowWindow: undefined });
    const before = f.tree();
    const mutationCount = f.mutations.length;
    await expect(current.storage.setItem(STORE, changePrompt(raw!, G1_PROMPT))).rejects.toThrow("whole-save bridge");
    expect(f.tree()).toEqual(before);
    expect(f.mutations.slice(mutationCount)).toEqual([]);
    expect(io.setItem).not.toHaveBeenCalled();
    expect(f.mainRead).toHaveBeenCalledTimes(1);
  });

  it("queries the actual main receipt once after a lost publication reply without replay", async () => {
    const f = fixture();
    const current = f.adapter();
    const raw = await current.storage.getItem(STORE);
    const actualSave = window.fileStorage!.saveStudioWorkflowWindow!;
    Object.assign(window.fileStorage!, { saveStudioWorkflowWindow: async (request: StudioWorkflowWindowSaveRequest) => {
      await actualSave(request);
      throw new Error("lost publication reply");
    } });
    await current.storage.setItem(STORE, changePrompt(raw!, G1_PROMPT));
    expect(f.mainSave).toHaveBeenCalledTimes(1);
    expect(f.mainQuery).toHaveBeenCalledTimes(1);
    expect(f.mainRead).toHaveBeenCalledTimes(1);
    expect(io.setItem).not.toHaveBeenCalled();
    const readback = readStudioWorkflowWindow({ projectId: PID, readId: "queried-readback" }, () => ({ [PID]: f.root }));
    expect((JSON.parse(readback.value!) as Envelope).state.storyboards[0]!.prompt).toBe(G1_PROMPT);
  }, 30_000);

  it("rejects a changed receipt from the actual save and closes that source without generic fallback", async () => {
    const f = fixture();
    const current = f.adapter();
    const raw = await current.storage.getItem(STORE);
    const actualSave = window.fileStorage!.saveStudioWorkflowWindow!;
    Object.assign(window.fileStorage!, { saveStudioWorkflowWindow: async (request: StudioWorkflowWindowSaveRequest) => ({
      ...await actualSave(request), requestId: "changed-publication-receipt",
    }) });
    await expect(current.storage.setItem(STORE, changePrompt(raw!, G1_PROMPT))).rejects.toThrow("receipt");
    const afterPublished = f.tree();
    const mutationCount = f.mutations.length;
    await expect(current.storage.setItem(STORE, raw!)).rejects.toThrow("closed");
    expect(f.tree()).toEqual(afterPublished);
    expect(f.mutations.slice(mutationCount)).toEqual([]);
    expect(f.mainSave).toHaveBeenCalledTimes(1);
    expect(f.mainQuery).not.toHaveBeenCalled();
    expect(f.mainRead).toHaveBeenCalledTimes(1);
    expect(io.setItem).not.toHaveBeenCalled();
  }, 30_000);

  it("allows a normal same-source save through the real public adapter and planner", async () => {
    const f = fixture();
    const current = f.adapter();
    const raw = await current.storage.getItem(STORE);
    expect(typeof raw).toBe("string");
    expect(current.source()?.kind).toBe("project-shards");
    const updated = changePrompt(raw!, G1_PROMPT);
    expect(storyboardFiles(raw!)).toHaveLength(1);
    expect(storyboardFiles(updated)).toHaveLength(1);
    expect(storyboardFiles(updated)[0]!.name).not.toBe(storyboardFiles(raw!)[0]!.name);

    await current.storage.setItem(STORE, updated);

    const snapshot = captureStudioWorkflowSnapshot(f.shardDirectory);
    const readback = readStudioWorkflowWindow({ projectId: PID, readId: "positive-readback" }, () => ({ [PID]: f.root }));
    expect((JSON.parse(readback.value!) as Envelope).state.storyboards[0]!.prompt).toBe(G1_PROMPT);
    expect(snapshot.shards.find((file) => file.name === storyboardFiles(updated)[0]!.name)?.raw).toBe(storyboardFiles(updated)[0]!.content);
    expect(f.mainRead).toHaveBeenCalledTimes(1);
    expect(f.mutations.some((mutation) => mutation.kind === "file-write")).toBe(true);
    recordEvidence("same-source-positive", { root: f.root, source: current.source(), snapshot, mutations: f.mutations });
  }, 30_000);

  it("rejects A's unreloaded G0 window after B fully publishes G1 and leaves all G1 bytes and directories untouched", async () => {
    const f = fixture();
    const a = f.adapter();
    const b = f.adapter();
    const aG0 = await a.storage.getItem(STORE);
    const bG0 = await b.storage.getItem(STORE);
    expect(typeof aG0).toBe("string");
    expect(aG0).toBe(bG0);
    expect(a.source()?.windowRead?.fingerprint).toBe(b.source()?.windowRead?.fingerprint);
    const g1 = changePrompt(bG0!, G1_PROMPT);
    const g0Domain = storyboardFiles(aG0!);
    const g1Domain = storyboardFiles(g1);
    expect(g0Domain).toHaveLength(1);
    expect(g1Domain).toHaveLength(1);
    expect(g0Domain[0]!.name).not.toBe(g1Domain[0]!.name);
    await b.storage.setItem(STORE, g1);
    const before = captureStudioWorkflowSnapshot(f.shardDirectory);
    expect(before.shards.find((file) => file.name === g1Domain[0]!.name)?.raw).toBe(g1Domain[0]!.content);
    expect(before.shards.some((file) => file.name === g0Domain[0]!.name)).toBe(false);
    const beforeTree = f.tree();
    const mutationCount = f.mutations.length;
    const sourceAtSubmission = a.source();

    // B's entire save has settled. A submits its original G0 bytes with no reread.
    const outcome = await Promise.resolve(a.storage.setItem(STORE, aG0!)).then(
      () => ({ status: "fulfilled" }),
      (error: unknown) => ({ status: "rejected", message: String(error) }),
    );

    const after = captureStudioWorkflowSnapshot(f.shardDirectory);
    const afterTree = f.tree();
    const staleMutations = f.mutations.slice(mutationCount);
    expect(f.mainRead).toHaveBeenCalledTimes(2);
    expect(a.source()).toBe(sourceAtSubmission);
    recordEvidence("stale-window-behavior", {
      root: f.root, outcome, g0Domain, g1Domain, sourceAtSubmission,
      before, after, beforeTree, afterTree, staleMutations,
      mainReadCalls: f.mainRead.mock.calls.map(([request]) => request),
    });
    expect.soft(outcome, "The stale G0 save must explicitly reject").toMatchObject({ status: "rejected" });
    expect.soft(after.manifest.raw, "G1 manifest original bytes and registration order must remain unchanged").toBe(before.manifest.raw);
    expect.soft(after.shards, "Every G1 registered shard must retain its original name, raw bytes, hash and length").toEqual(before.shards);
    expect.soft(afterTree, "G1 complete file bytes and directory inventory must remain unchanged").toEqual(beforeTree);
    expect.soft(staleMutations, "Conflict must precede every shard, manifest, backup, trash and README mutation").toEqual([]);
  }, 30_000);

  it("reports the receipt cause as user-facing text through the real save bridge, with an explicit confirmation", async () => {
    const f = fixture();
    const a = f.adapter(); const b = f.adapter();
    const aG0 = await a.storage.getItem(STORE); const bG0 = await b.storage.getItem(STORE);
    await b.storage.setItem(STORE, changePrompt(bG0!, G1_PROMPT));
    await expect(a.storage.setItem(STORE, aG0!)).rejects.toThrow("conflict");
    const failure = getPersistenceFailures().find((item) => item.key === `write:_p/${PID}/studio-workflow/manifest`);
    expect(failure?.message).toBe("盘上这个项目的工作流文件被别处改过。");
    expect(failure?.retry).toBeUndefined();
    expect(failure?.confirmRetry).toBeTypeOf("function");
    expect(failure?.confirmMessage).toBe("盘上有别的改动，继续会把盘上这一份覆盖掉。");
  }, 30_000);

  it("E1 quit-save handshake end to end: in-flight a, held b, then z after the freeze — main publishes two generations, two bundles, readback is b, z never sent", async () => {
    const f = fixture();
    const current = f.adapter();
    const raw = await current.storage.getItem(STORE);
    const a = changePrompt(raw!, "E1 in-flight A");
    const b = changePrompt(raw!, "E1 held B");
    const z = changePrompt(raw!, "E1 after freeze Z");
    const bundleDirectory = path.join(f.root, ".studio-workflow-save-bundles");
    const bundleCount = () => (fs.existsSync(bundleDirectory) ? fs.readdirSync(bundleDirectory).length : 0);
    const bridge = await import("./studio-workflow-window-save-bridge");
    let bSettled = false;
    try {
      const writeA = current.storage.setItem(STORE, a);
      const writeB = Promise.resolve(current.storage.setItem(STORE, b)).then(() => { bSettled = true; });
      // 入口处只发出 a;b 在 a 在途期间暂存。
      expect(f.mainSave).toHaveBeenCalledTimes(1);
      // 关窗:主进程要求冻结并排空。冻结后 z 不入链,调用方立刻成功。
      bridge.freezeStudioWorkflowWindowSaves();
      const writeZ = current.storage.setItem(STORE, z);
      await writeZ;
      expect(f.mainSave).toHaveBeenCalledTimes(1);
      expect(bridge.getFrozenStudioWorkflowSaveDrops()).toEqual({ count: 1, chars: z.length });
      // 排空:等到 a 落定、暂存的 b 派发**并落定**。排空一回来 b 必须已经落定(不能只等链尾)。
      const report = await bridge.drainStudioWorkflowWindowSaves(Date.now() + 60_000);
      expect(bSettled).toBe(true);
      expect(f.mainSave).toHaveBeenCalledTimes(2);
      await Promise.all([writeA, writeB]);
      expect(report).toEqual({ outcome: "settled", chains: [{ projectId: PID, readId: expect.any(String), inFlightRequestId: null, heldChars: 0, outcome: "settled" }] });
      // 主进程只发布两代(a、b),保存包 2 个;z 没发。
      expect(f.mainSave).toHaveBeenCalledTimes(2);
      expect(f.mainSave.mock.calls[1]![0]).toMatchObject({ value: b, predecessorRequestId: f.mainSave.mock.calls[0]![0].requestId });
      expect(f.mainSave.mock.calls.some(([request]) => request.value === z)).toBe(false);
      expect(bundleCount()).toBe(2);
      const readback = readStudioWorkflowWindow({ projectId: PID, readId: "e1-readback" }, () => ({ [PID]: f.root }));
      expect((JSON.parse(readback.value!) as Envelope).state.storyboards[0]!.prompt).toBe("E1 held B");
      expect(io.setItem).not.toHaveBeenCalled();
    } finally {
      bridge.unfreezeStudioWorkflowWindowSaves();
      bridge.resetFrozenStudioWorkflowSaveDrops();
    }
  }, 105_000);
});
