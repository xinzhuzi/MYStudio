// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { TextEncoder as NodeTextEncoder, TextDecoder as NodeTextDecoder } from "node:util";
import type { NovelChapter } from "@/types/studio";
import type { StudioWorkflowReadSource } from "@/lib/storage/storage-project-sharded";

type Factory = typeof import("@/lib/storage/project-storage").createStudioWorkflowShardedStorage;
const io = vi.hoisted(() => {
  const files = new Map<string, string>();
  const controls = { projectId: "proj-a", beforeRead: undefined as ((key: string) => Promise<void>) | undefined };
  const events: string[] = [];
  const stack: string[] = [];
  const mirrorFiles = new Map<string, string>();
  const bridgePending = new Set<Promise<unknown>>();
  const bridgeResult = <T>(value: T): Promise<T> => {
    const promise = Promise.resolve(value);
    bridgePending.add(promise);
    void promise.catch(() => undefined);
    return promise;
  };
  return {
    files, controls, events, stack, mirrorFiles, bridgePending, sources: [] as StudioWorkflowReadSource[],
    read: vi.fn(async (key: string) => { await controls.beforeRead?.(key); return files.get(key) ?? null; }),
    write: vi.fn(async (key: string, value: string) => { files.set(key, value); return true; }),
    mirrorWrite: vi.fn((key: string, value: string) => {
      events.push(`mirror:write:${stack.at(-1) ?? "outside"}:${key}`);
      mirrorFiles.set(key, value);
      return bridgeResult({ success: true });
    }),
    mirrorRemove: vi.fn((key: string) => {
      events.push(`mirror:remove:${stack.at(-1) ?? "outside"}:${key}`);
      mirrorFiles.delete(key);
      return bridgeResult({ success: true });
    }),
    mirrorRead: vi.fn(() => bridgeResult({ success: false })),
  };
});
vi.mock("@/lib/storage/indexed-db-storage", () => {
  const storage = { getItem: io.read, setItem: io.write, removeItem: vi.fn(async () => undefined) };
  return { fileStorage: storage, indexedDBStorage: storage, writeFileStorageItem: io.write, migrateFromLocalStorage: vi.fn(async () => undefined) };
});
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({ activeProjectId: io.controls.projectId, projects: [{ id: "proj-a" }, { id: "proj-b" }] }),
    persist: { hasHydrated: () => true, onFinishHydration: () => () => undefined },
  },
}));
vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: { getState: () => ({ resourceSharing: { shareCharacters: true, shareScenes: true, shareMedia: true } }) },
}));
// Transparent observers forward both real factories and all original callbacks.
vi.mock("@/lib/storage/project-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/project-storage")>();
  return { ...actual, createStudioWorkflowShardedStorage: (...args: Parameters<Factory>) => {
    const options = args[1];
    return actual.createStudioWorkflowShardedStorage(args[0], { ...options, onReadSource: (source) => {
      io.events.push(`source:${source.projectId}:${source.generation}:${source.kind}`);
      io.sources.push(source);
      options?.onReadSource?.(source);
    } });
  } };
});
vi.mock("./novel-slice", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./novel-slice")>();
  const createNovelSliceActions: typeof actual.createNovelSliceActions = (set, get, mirrors, loader) => (
    actual.createNovelSliceActions((update) => {
      const label = io.stack.at(-1) ?? "outside";
      io.events.push(`slice:set:enter:${label}`);
      set(update);
      io.events.push(`slice:set:return:${label}`);
    }, get, mirrors, loader)
  );
  return { ...actual, createNovelSliceActions };
});

import { useStudioStore } from "./studio-store";
import { STUDIO_WORKFLOW_PERSIST_VERSION, STUDIO_WORKFLOW_STORAGE_KEY } from "./studio-store-persistence";
import { __resetModuleStorageWriteLockForTests } from "@/lib/storage/storage-project-sharded";
import { planStudioWorkflowShards, STUDIO_WORKFLOW_SHARD_DIR } from "@/lib/storage/studio-workflow-shards";

type State = ReturnType<typeof useStudioStore.getState>;
const actions = ["importNovelText", "appendNovelText", "replaceNovelText", "updateNovelChapter", "saveSourceBible"] as const;
type Action = typeof actions[number];
const originalOptions = useStudioStore.persist.getOptions();
const jsonStorage = originalOptions.storage;
if (!jsonStorage) throw new Error("Production JSONStorage missing");
const productionStorage = jsonStorage;
const noPersistence = { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined };
const pending = new Set<Promise<unknown>>();
const releases = new Set<() => void>();
const subscriptions = new Set<() => void>();
let cross01Lock: { files: Map<string, string>; events: string[] } | undefined;
const lockRuns: Array<{ name: string; filesRemaining: number; events: string[] }> = [];
const traces: Array<{ name: string; events: string[]; cleanup: { subscriptions: number; gates: number; pending: number; bridgePending: number; drainStatuses: string[] } }> = [];
const evidencePath = process.env.STUDIO_MIRROR_EVENT_PATH
  ? resolve(process.env.STUDIO_MIRROR_EVENT_PATH)
  : undefined;
const manifestKey = (pid: string) => `_p/${pid}/${STUDIO_WORKFLOW_SHARD_DIR}/manifest`;
const novelText = "第一章 新稿一\n新稿正文一。\n第二章 新稿二\n新稿正文二。";

function track<T>(value: Promise<T>): Promise<T> {
  pending.add(value);
  void value.catch(() => undefined);
  return value;
}
async function fulfilled<T>(value: Promise<T>): Promise<T> {
  // Ordinary awaits propagate rejection; cleanup's allSettled only drains.
  const result = await value;
  pending.delete(value);
  io.bridgePending.delete(value);
  return result;
}
function chapter(label: string, index: number): NovelChapter {
  return { id: `chapter-${String(index).padStart(3, "0")}`, sourceId: `${label}-source-${index}`, revision: 3, index, title: `${label} title ${index}`, sourceText: `${label} body ${index}`, importedAt: 1 };
}
function seed(pid: string, label: string) {
  const state = { ...useStudioStore.getInitialState(), activeChapterId: "chapter-001", novelChapters: [chapter(label, 1), chapter(label, 2), chapter(label, 3)], sourceBible: `${label} bible` };
  // A genuine pre-windowed shard generation preserves full nonactive bodies,
  // making unintended full-store slimming visible without replacing it.
  const plan = planStudioWorkflowShards(JSON.stringify({ state, version: STUDIO_WORKFLOW_PERSIST_VERSION }));
  io.files.set(manifestKey(pid), JSON.stringify(plan.manifest));
  for (const file of plan.files) io.files.set(`_p/${pid}/${STUDIO_WORKFLOW_SHARD_DIR}/${file.name.slice(0, -5)}`, file.content);
}
async function hydrate(pid: string, label: string) {
  io.controls.projectId = pid;
  await fulfilled(track(Promise.resolve(useStudioStore.persist.rehydrate())));
  expect(useStudioStore.persist.hasHydrated()).toBe(true);
  expect(useStudioStore.getState().sourceBible).toBe(`${label} bible`);
  expect(io.sources.at(-1)).toMatchObject({ projectId: pid, kind: "project-shards" });
  expect(io.read.mock.calls.some(([key]) => key === manifestKey(pid))).toBe(true);
}
function invoke(action: Action, label: string = action) {
  io.stack.push(label);
  io.events.push(`action:enter:${label}`);
  try {
    const state = useStudioStore.getState();
    switch (action) {
      case "importNovelText": state.importNovelText(novelText); break;
      case "appendNovelText": state.appendNovelText("第四章 追加\n追加正文。", "append.md"); break;
      case "replaceNovelText": state.replaceNovelText(novelText, "replace.md"); break;
      case "updateNovelChapter": state.updateNovelChapter(state.novelChapters[0]!.id, { sourceText: "更新正文。" }); break;
      case "saveSourceBible": state.saveSourceBible(`${label} bible changed`); break;
    }
  } finally {
    io.events.push(`action:return:${label}`);
    io.stack.pop();
  }
}
function subscribe(listener: Parameters<typeof useStudioStore.subscribe>[0]) {
  const unsubscribe = useStudioStore.subscribe(listener);
  subscriptions.add(unsubscribe);
}
function blockNextRead() {
  let release!: () => void;
  const gate = track(new Promise<void>((resolveGate) => { release = resolveGate; }));
  releases.add(release);
  io.controls.beforeRead = async (key) => {
    if (key !== manifestKey("proj-a")) return;
    io.events.push("read:manifest:blocked");
    await gate;
  };
  return () => { release(); releases.delete(release); };
}
function trackProductionSaves() {
  useStudioStore.persist.setOptions({ ...originalOptions, storage: {
    ...productionStorage,
    setItem: (key, value) => track(Promise.resolve(productionStorage.setItem(key, value))),
  } });
}
async function settleExpected() {
  while (pending.size > 0 || io.bridgePending.size > 0) {
    const batch = [...pending, ...io.bridgePending];
    for (const value of batch) await fulfilled(value);
    await Promise.resolve();
  }
}
function expectSynchronousBoundary(label: string, marker: string) {
  const entered = io.events.indexOf(`slice:set:enter:${label}`);
  const invalidated = io.events.indexOf(marker);
  const returned = io.events.indexOf(`slice:set:return:${label}`);
  expect(entered).toBeGreaterThanOrEqual(0);
  expect(invalidated).toBeGreaterThan(entered);
  expect(returned).toBeGreaterThan(invalidated);
  expect(io.events.indexOf(`action:return:${label}`)).toBeGreaterThan(returned);
}

beforeAll(async () => { await Promise.resolve(useStudioStore.persist.rehydrate()); });
beforeEach(async () => {
  useStudioStore.persist.setOptions({ storage: noPersistence });
  await __resetModuleStorageWriteLockForTests();
  io.controls.projectId = "proj-a";
  io.controls.beforeRead = undefined;
  io.files.clear(); io.mirrorFiles.clear(); io.sources.length = 0; io.events.length = 0; io.stack.length = 0;
  io.read.mockClear(); io.write.mockClear(); io.mirrorWrite.mockClear(); io.mirrorRemove.mockClear(); io.mirrorRead.mockClear();
  vi.stubGlobal("window", { projectFiles: { writeText: io.mirrorWrite, removeText: io.mirrorRemove, readText: io.mirrorRead } });
  useStudioStore.setState(useStudioStore.getInitialState(), true);
  trackProductionSaves();
  seed("proj-a", "A");
  await hydrate("proj-a", "A");
  await settleExpected();
  expect(useStudioStore.getState().novelChapters.map((item) => item.sourceText)).toEqual(["A body 1", "A body 2", "A body 3"]);
  io.events.length = 0;
  io.mirrorWrite.mockClear(); io.mirrorRemove.mockClear();
});
afterEach(async (context) => {
  try {
    for (const unsubscribe of subscriptions) unsubscribe();
    subscriptions.clear();
    io.controls.beforeRead = undefined;
    for (const release of releases) release();
    releases.clear();
    // Failure-path drain only, never an all-fulfilled assertion.
    const drainStatuses: string[] = [];
    while (pending.size > 0 || io.bridgePending.size > 0) {
      const batch = [...pending, ...io.bridgePending]; pending.clear(); io.bridgePending.clear();
      const results = await Promise.allSettled(batch);
      drainStatuses.push(...results.map((result) => result.status));
    }
    traces.push({ name: context.task.name, events: [...io.events], cleanup: { subscriptions: subscriptions.size, gates: releases.size, pending: pending.size, bridgePending: io.bridgePending.size, drainStatuses } });
  } finally {
    useStudioStore.persist.setOptions({ storage: noPersistence });
    try {
      await __resetModuleStorageWriteLockForTests();
      if (cross01Lock) {
        lockRuns.push({ name: context.task.name, filesRemaining: cross01Lock.files.size, events: [...cross01Lock.events] });
        expect(cross01Lock.files.size).toBe(0);
      }
    } finally {
      cross01Lock = undefined;
      vi.unstubAllGlobals();
    }
  }
});
afterAll(() => {
  useStudioStore.persist.setOptions(originalOptions);
  vi.restoreAllMocks();
  if (evidencePath) {
    writeFileSync(evidencePath, `${JSON.stringify(traces, null, 2)}\n`, { flag: "wx" });
    writeFileSync(`${evidencePath}.locks.json`, `${JSON.stringify(lockRuns, null, 2)}\n`, { flag: "wx" });
  }
});

describe("real Studio synchronous mirror source reentrancy", () => {
  it.each(actions)("stops %s mirrors after its first real set synchronously routes to B", async (action) => {
    let boundary: State | undefined;
    const later: State[] = [];
    subscribe((state) => {
      if (boundary) { later.push(state); io.events.push("subscription:later-state"); return; }
      boundary = state;
      io.events.push("subscription:router:B");
      io.controls.projectId = "proj-b";
    });
    invoke(action);
    expectSynchronousBoundary(action, "subscription:router:B");
    expect.soft(io.mirrorWrite.mock.calls, JSON.stringify(io.events)).toEqual([]);
    expect.soft(io.mirrorRemove.mock.calls, JSON.stringify(io.events)).toEqual([]);
    expect.soft(later, "windowHook must not mutate stale memory after invalidation").toEqual([]);
    expect(useStudioStore.getState()).toBe(boundary);
    await settleExpected();
  });

  it.each(actions)("stops %s after its first real set starts a same-project read generation", async (action) => {
    const release = blockNextRead();
    const previous = io.sources.at(-1)!;
    let boundary: State | undefined;
    let rehydrating: Promise<void> | undefined;
    const later: State[] = [];
    subscribe((state) => {
      if (boundary) { later.push(state); io.events.push("subscription:later-state"); return; }
      boundary = state;
      io.events.push("subscription:new-read:start");
      rehydrating = track(Promise.resolve(useStudioStore.persist.rehydrate()));
      io.events.push("subscription:new-read:returned");
      // No await: real adapter publishes pending before returning control.
      expect(io.sources.at(-1)).toMatchObject({ projectId: "proj-a", kind: "pending" });
      expect(io.sources.at(-1)!.generation).toBeGreaterThan(previous.generation);
    });
    invoke(action);
    expectSynchronousBoundary(action, "subscription:new-read:start");
    expect.soft(io.mirrorWrite.mock.calls, JSON.stringify(io.events)).toEqual([]);
    expect.soft(io.mirrorRemove.mock.calls, JSON.stringify(io.events)).toEqual([]);
    expect.soft(later, "pending generation must guard the later full-store slim").toEqual([]);
    expect.soft(useStudioStore.getState()).toBe(boundary);
    release();
    expect(rehydrating).toBeDefined();
    await fulfilled(rehydrating!);
    await settleExpected();
  });

  it.each(["importNovelText", "appendNovelText", "replaceNovelText"] as const)("%s cannot perform the later active-chapter set after synchronous invalidation", async (action) => {
    useStudioStore.setState({ activeChapterId: null });
    await settleExpected();
    io.events.length = 0;
    let boundary: State | undefined;
    subscribe((state) => {
      if (boundary) return;
      boundary = state;
      io.events.push("subscription:anchor-invalidated");
      io.controls.projectId = "proj-b";
    });
    invoke(action);
    expectSynchronousBoundary(action, "subscription:anchor-invalidated");
    expect.soft(useStudioStore.getState().activeChapterId).toBeNull();
    expect.soft(useStudioStore.getState()).toBe(boundary);
    expect.soft(io.mirrorWrite.mock.calls).toEqual([]);
    expect(io.mirrorRemove.mock.calls).toEqual([]);
    await settleExpected();
  });

  it.each(["importNovelText", "appendNovelText", "replaceNovelText"] as const)("%s cannot slim replacement memory installed by a synchronous subscriber", async (action) => {
    let entered = false;
    let replacement: State | undefined;
    subscribe(() => {
      if (entered) return;
      entered = true;
      io.events.push("subscription:replacement:B");
      io.controls.projectId = "proj-b";
      // Explicit synthetic subscriber memory, not synchronous B hydration.
      useStudioStore.setState({ activeChapterId: "chapter-001", novelChapters: [chapter("B", 1), chapter("B", 2)], sourceBible: "B subscriber memory" });
      replacement = useStudioStore.getState();
    });
    invoke(action);
    expectSynchronousBoundary(action, "subscription:replacement:B");
    expect.soft(useStudioStore.getState()).toBe(replacement);
    expect.soft(useStudioStore.getState().novelChapters.map((item) => item.sourceText)).toEqual(["B body 1", "B body 2"]);
    expect.soft(io.mirrorWrite.mock.calls).toEqual([]);
    expect(io.mirrorRemove.mock.calls).toEqual([]);
    await settleExpected();
  });

  it.each(actions)("keeps the ordinary %s synchronous mirror path admitted", async (action) => {
    const references = actions.map((key) => useStudioStore.getState()[key]);
    invoke(action);
    const writes = io.mirrorWrite.mock.calls;
    expect(writes.length).toBe(action === "importNovelText" || action === "replaceNovelText" ? 2 : 1);
    expect(writes.every(([key]) => key.startsWith("_p/proj-a/novel/"))).toBe(true);
    expect(io.mirrorRemove.mock.calls.map(([key]) => key)).toEqual(action === "replaceNovelText" ? ["_p/proj-a/novel/chapters/chapter-003.md"] : []);
    expect(actions.map((key) => useStudioStore.getState()[key])).toEqual(references);
    await settleExpected();
    await fulfilled(track(Promise.resolve(useStudioStore.persist.rehydrate())));
    expect(useStudioStore.persist.hasHydrated()).toBe(true);
    expect(actions.map((key) => useStudioStore.getState()[key])).toEqual(references);
    await settleExpected();
  });

  it("does not let an inadmissible nested invocation overwrite the valid outer source", async () => {
    const outer = useStudioStore.getState().appendNovelText;
    let entered = false;
    subscribe(() => {
      if (entered) return;
      entered = true;
      io.events.push("subscription:nested-invalid:start");
      io.controls.projectId = "proj-b";
      invoke("saveSourceBible", "nested-invalid");
      io.controls.projectId = "proj-a";
      io.events.push("subscription:nested-invalid:return-A");
    });
    invoke("appendNovelText", "outer");
    expectSynchronousBoundary("outer", "subscription:nested-invalid:start");
    expect.soft(useStudioStore.getState().sourceBible).toBe("A bible");
    expect(io.mirrorWrite.mock.calls.map(([key]) => key)).toEqual(["_p/proj-a/novel/chapters/chapter-004.md"]);
    expect(useStudioStore.getState().appendNovelText).toBe(outer);
    await settleExpected();
  });

  it("preserves independent nested valid actions and stable outer action identity", async () => {
    const outer = useStudioStore.getState().appendNovelText;
    const inner = useStudioStore.getState().saveSourceBible;
    let entered = false;
    subscribe(() => {
      if (entered) return;
      entered = true;
      io.events.push("subscription:nested:start");
      invoke("saveSourceBible", "nested");
      io.events.push("subscription:nested:return");
    });
    invoke("appendNovelText", "outer");
    expectSynchronousBoundary("outer", "subscription:nested:start");
    expect(io.events.indexOf("action:return:nested")).toBeLessThan(io.events.indexOf("slice:set:return:outer"));
    expect(io.mirrorWrite.mock.calls.map(([key]) => key)).toEqual(["_p/proj-a/novel/source-memory/MEMORY.md", "_p/proj-a/novel/chapters/chapter-004.md"]);
    expect(useStudioStore.getState().sourceBible).toBe("nested bible changed");
    expect(useStudioStore.getState().appendNovelText).toBe(outer);
    expect(useStudioStore.getState().saveSourceBible).toBe(inner);
    expect(io.mirrorRemove).not.toHaveBeenCalled();
    await settleExpected();
  });
});

// Complete only this suite's synthetic project-root bridge; original23 cases
// intentionally retain their existing mirror-only boundary and assertions.
function installCross01LockBridge() {
  vi.stubGlobal("TextEncoder", NodeTextEncoder);
  const files = new Map<string, string>();
  const events: string[] = [];
  cross01Lock = { files, events };
  const keyOf = (payload: { projectId: string; relativePath: string }) => JSON.stringify([payload.projectId, payload.relativePath]);
  vi.stubGlobal("window", { projectFiles: {
    writeText: io.mirrorWrite,
    removeText: io.mirrorRemove,
    readText: (payload: { projectId: string; relativePath: string }) => {
      const key = keyOf(payload);
      events.push(`read:${key}`);
      const text = files.get(key);
      return Promise.resolve(text === undefined ? { success: false } : { success: true, text });
    },
    writeBinary: (payload: { projectId: string; relativePath: string; bytes: Uint8Array }) => {
      const key = keyOf(payload);
      events.push(`write:${key}`);
      files.set(key, new NodeTextDecoder().decode(payload.bytes));
      return Promise.resolve({ success: true });
    },
    deleteFile: (payload: { projectId: string; relativePath: string }) => {
      const key = keyOf(payload);
      events.push(`release:${key}`);
      files.delete(key);
      return Promise.resolve({ success: true });
    },
  } });
}
function novelMirrorWrites() {
  // Production shard saves also maintain README through writeText.
  return io.mirrorWrite.mock.calls.filter(([key]) => key.startsWith("_p/proj-a/novel/"));
}
async function readCross01PersistedState() {
  await settleExpected();
  expect(cross01Lock?.files.size).toBe(1);
  const persisted = await productionStorage.getItem(STUDIO_WORKFLOW_STORAGE_KEY);
  await settleExpected();
  const state = persisted?.state;
  if (!state || typeof state !== "object" || !("sourceBible" in state)) {
    throw new Error("Persisted Studio sourceBible missing");
  }
  return state;
}

describe("CROSS-01 same-source source-bible mirror coherence", () => {
  it("keeps nested differing text coherent in memory, shards and mirror", async () => {
    installCross01LockBridge();
    const source = io.sources.at(-1);
    const save = useStudioStore.getState().saveSourceBible;
    let entered = false;
    subscribe(() => {
      if (entered) return;
      entered = true;
      save("inner");
    });
    expect(save("outer")).toBeUndefined();
    expect(io.sources.at(-1)).toBe(source);
    const persisted = await readCross01PersistedState();
    expect(useStudioStore.getState().sourceBible).toBe("inner");
    expect(persisted?.sourceBible).toBe("inner");
    expect(io.mirrorFiles.get("_p/proj-a/novel/source-memory/MEMORY.md")).toBe("inner");
    expect(novelMirrorWrites().map(([, value]) => value)).toEqual(["inner"]);
    expect(useStudioStore.getState().saveSourceBible).toBe(save);
    expect(io.mirrorRemove).not.toHaveBeenCalled();
  });

  it("does not publish stale B when nested saves return A to B to A", async () => {
    installCross01LockBridge();
    let step = 0;
    subscribe(() => {
      if (step === 0) { step = 1; useStudioStore.getState().saveSourceBible("B"); }
      else if (step === 1) { step = 2; useStudioStore.getState().saveSourceBible("A"); }
    });
    useStudioStore.getState().saveSourceBible("A");
    const persisted = await readCross01PersistedState();
    expect(useStudioStore.getState().sourceBible).toBe("A");
    expect(persisted?.sourceBible).toBe("A");
    expect(io.mirrorFiles.get("_p/proj-a/novel/source-memory/MEMORY.md")).toBe("A");
    const writes = novelMirrorWrites().map(([, value]) => value);
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((value) => value === "A")).toBe(true);
  });

  it("preserves admitted same-text nested saves", async () => {
    installCross01LockBridge();
    let entered = false;
    subscribe(() => { if (entered) return; entered = true; useStudioStore.getState().saveSourceBible("same"); });
    useStudioStore.getState().saveSourceBible("same");
    const persisted = await readCross01PersistedState();
    expect(useStudioStore.getState().sourceBible).toBe("same");
    expect(persisted?.sourceBible).toBe("same");
    expect(novelMirrorWrites().map(([, value]) => value)).toEqual(["same", "same"]);
    expect(io.mirrorFiles.get("_p/proj-a/novel/source-memory/MEMORY.md")).toBe("same");
  });

  it("preserves nested chapter mirrors alongside the valid outer bible", async () => {
    installCross01LockBridge();
    const append = useStudioStore.getState().appendNovelText;
    let entered = false;
    subscribe(() => { if (entered) return; entered = true; invoke("appendNovelText", "nested-chapter"); });
    useStudioStore.getState().saveSourceBible("outer bible");
    const persisted = await readCross01PersistedState();
    expect(useStudioStore.getState().sourceBible).toBe("outer bible");
    expect(persisted?.sourceBible).toBe("outer bible");
    expect(novelMirrorWrites().map(([key]) => key)).toEqual(["_p/proj-a/novel/chapters/chapter-004.md", "_p/proj-a/novel/source-memory/MEMORY.md"]);
    expect(io.mirrorFiles.get("_p/proj-a/novel/source-memory/MEMORY.md")).toBe("outer bible");
    expect(useStudioStore.getState().appendNovelText).toBe(append);
    expect(io.mirrorRemove).not.toHaveBeenCalled();
  });
});


import { parseNovelChapterMirror } from "@/lib/studio/novel";
const cross02Observations: Array<Record<string, unknown>> = [];
afterAll(() => {
  const path = process.env.STUDIO_CROSS02_OBSERVATION_PATH;
  if (path) writeFileSync(path, `${JSON.stringify(cross02Observations, null, 2)}\n`, { flag: "wx" });
});
async function observeCross02(name: string, index: number) {
  await settleExpected();
  expect(cross01Lock?.files.size).toBe(1);
  const memory = useStudioStore.getState().novelChapters.find((c) => c.index === index);
  const key = `_p/proj-a/novel/chapters/chapter-${String(index).padStart(3, "0")}.md`;
  const mirror = parseNovelChapterMirror(io.mirrorFiles.get(key) ?? "");
  const persisted = await readCross01PersistedState();
  if (!("novelChapters" in persisted) || !Array.isArray(persisted.novelChapters)) {
    throw new Error("Persisted novelChapters missing");
  }
  const persistedChapters: unknown[] = persisted.novelChapters;
  cross02Observations.push({ name, index, memory, mirror, persistedChapters, writes: novelMirrorWrites(), removes: io.mirrorRemove.mock.calls });
  return { memory, mirror, persistedChapters };
}
describe("CROSS-02 chapter mirror same-source reentry", () => {
  it.each(["importNovelText", "appendNovelText", "replaceNovelText"] as const)("%s cannot overwrite a nested chapter update", async (action) => {
    installCross01LockBridge();
    const index = action === "appendNovelText" ? 4 : 1;
    let entered = false;
    subscribe((state) => {
      if (entered) return;
      entered = true;
      const current = state.novelChapters.find((c) => c.index === index);
      if (!current) throw new Error("Nested update target absent");
      state.updateNovelChapter(current.id, { sourceText: "inner chapter body", eventSummary: "inner event" });
    });
    invoke(action, `CROSS-02-${action}`);
    const {memory,mirror,persistedChapters} = await observeCross02(action,index);
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index, revision: 2, eventSummary: "inner event"})]));
    expect(memory?.revision).toBe(2);
    expect(mirror?.revision).toBe(2);
    expect(mirror?.sourceText).toBe("inner chapter body");
    expect(mirror?.eventSummary).toBe("inner event");
  });
  it("outer replace cannot remove a chapter reintroduced by nested append", async () => {
    installCross01LockBridge();
    let entered = false;
    subscribe((state) => {
      if (entered) return;
      entered = true;
      state.appendNovelText("第三章 内层恢复\ninner restored body", "inner.md");
    });
    invoke("replaceNovelText", "CROSS-02-outer-replace");
    const {memory,mirror,persistedChapters} = await observeCross02("delete-restored",3);
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index: 3})]));
    expect(memory?.index).toBe(3);
    expect(mirror?.sourceText).toBe("inner restored body");
    expect(io.mirrorRemove.mock.calls.map(([key]) => key)).not.toContain("_p/proj-a/novel/chapters/chapter-003.md");
  });
  it("outer import cannot overwrite nested unversioned event fields", async () => {
    installCross01LockBridge();
    let entered = false;
    subscribe((state) => {
      if (entered) return;
      entered = true;
      state.updateNovelChapter(state.novelChapters[0]!.id, {eventSummary: "new event summary", eventState: "new event state", eventRawOutput: "new raw output"});
    });
    invoke("importNovelText", "CROSS-02-event-update");
    const {memory,mirror,persistedChapters} = await observeCross02("unversioned-event-update",1);
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index: 1, revision: 1})]));
    expect(memory?.revision).toBe(1);
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index: 1, eventSummary: "new event summary", eventState: "new event state", eventRawOutput: "new raw output"})]));
    expect(mirror?.eventSummary).toBe("new event summary");
    expect(mirror?.eventState).toBe("new event state");
    expect(mirror?.eventRawOutput).toBe("new raw output");
  });
  it("outer import cannot overwrite nested replacement with the same id and revision", async () => {
    installCross01LockBridge();
    let entered = false;
    subscribe((state) => {
      if (entered) return;
      entered = true;
      state.replaceNovelText("第一章 内层替换\ninner replacement body", "inner.md");
    });
    invoke("importNovelText", "CROSS-02-inner-replace");
    const {memory,mirror,persistedChapters} = await observeCross02("same-id-revision-replacement",1);
    expect(memory?.id).toBe("chapter-001");
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index: 1, revision: 1})]));
    expect(memory?.revision).toBe(1);
    expect(mirror?.sourceText).toBe("inner replacement body");
    expect(mirror?.sourceName).toBe("inner.md");
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index: 1, sourceText: "inner replacement body", sourceName: "inner.md"})]));
    expect(persistedChapters).not.toEqual(expect.arrayContaining([expect.objectContaining({index: 2})]));
    expect(useStudioStore.getState().novelChapters.some((c) => c.index === 2)).toBe(false);
    expect(io.mirrorFiles.has("_p/proj-a/novel/chapters/chapter-002.md")).toBe(false);
  });
  it("preserves a valid appended mirror when another chapter changes", async () => {
    installCross01LockBridge();
    let entered = false;
    subscribe((state) => {
      if (entered) return;
      entered = true;
      state.updateNovelChapter("chapter-001", {sourceText: "independent chapter body"});
    });
    invoke("appendNovelText", "CROSS-02-independent-update");
    const {memory,mirror,persistedChapters} = await observeCross02("independent-update-positive",4);
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index: 4})]));
    expect(memory?.index).toBe(4);
    expect(mirror?.sourceText).toBe("追加正文。");
    expect(parseNovelChapterMirror(io.mirrorFiles.get("_p/proj-a/novel/chapters/chapter-001.md") ?? "")?.sourceText).toBe("independent chapter body");
  });

  it("retains complete imported nonactive bodies while memory and shards are slim", async () => {
    installCross01LockBridge();
    invoke("importNovelText");
    const { memory, mirror, persistedChapters } = await observeCross02("ordinary-slim-positive", 2);
    expect(memory?.sourceText).toBeUndefined();
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index: 2, revision: 1})]));
    expect(persistedChapters).not.toEqual(expect.arrayContaining([expect.objectContaining({index: 2, sourceText: expect.any(String)})]));
    expect(mirror?.sourceText).toBe("新稿正文二。");
  });

  it("rejects same-metadata nonactive replacement even with the clock frozen", async () => {
    installCross01LockBridge();
    const clock = vi.spyOn(Date, "now").mockReturnValue(123456);
    try {
      let entered = false;
      let outer: NovelChapter | undefined;
      subscribe((state) => {
        if (entered) return;
        entered = true;
        outer = state.novelChapters[1];
        state.replaceNovelText("第一章 新稿一\n新稿正文一。\n第二章 新稿二\ninner nonactive body");
      });
      invoke("importNovelText");
      const { memory, mirror, persistedChapters } = await observeCross02("frozen-same-metadata", 2);
      expect(outer).toBeDefined();
      expect(memory).toMatchObject({id: outer!.id, sourceId: outer!.sourceId, revision: outer!.revision, title: outer!.title, importedAt: outer!.importedAt, updatedAt: outer!.updatedAt});
      expect(memory?.sourceText).toBeUndefined();
      expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index: 2, revision: 1})]));
      expect(mirror?.sourceText).toBe("inner nonactive body");
    } finally { clock.mockRestore(); }
  });

  it("protects a restored physical index when the old and new ids differ", async () => {
    installCross01LockBridge();
    useStudioStore.getState().updateNovelChapter("chapter-003", {id: "old-custom-id"});
    await settleExpected();
    let entered = false;
    subscribe((state) => {
      if (entered) return;
      entered = true;
      state.appendNovelText("第三章 恢复\nrestored same physical path");
      useStudioStore.getState().updateNovelChapter("chapter-003", {id: "new-custom-id", sourceText: "restored same physical path"});
    });
    invoke("replaceNovelText");
    const { memory, mirror, persistedChapters } = await observeCross02("different-id-same-index", 3);
    expect(memory?.id).toBe("new-custom-id");
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index: 3, id: "new-custom-id"})]));
    expect(mirror?.sourceText).toBe("restored same physical path");
    expect(io.mirrorRemove.mock.calls.map(([key]) => key)).not.toContain("_p/proj-a/novel/chapters/chapter-003.md");
  });

  it("rechecks remaining chapter writes after the first mirror sink reenters", async () => {
    installCross01LockBridge();
    const write = io.mirrorWrite.getMockImplementation()!;
    io.mirrorWrite.mockImplementationOnce((key, value) => {
      const result = write(key, value);
      useStudioStore.getState().replaceNovelText("第一章 sink内层\nnew sink body", "sink.md");
      return result;
    });
    invoke("importNovelText");
    const { mirror, persistedChapters } = await observeCross02("sink-reentry", 1);
    expect(mirror?.sourceText).toBe("new sink body");
    expect(persistedChapters).toEqual([expect.objectContaining({index: 1, sourceText: "new sink body"})]);
    expect(io.mirrorFiles.has("_p/proj-a/novel/chapters/chapter-002.md")).toBe(false);
  });

  it("rechecks the source before each individual chapter write", async () => {
    installCross01LockBridge();
    const write = io.mirrorWrite.getMockImplementation()!;
    io.mirrorWrite.mockImplementationOnce((key, value) => {
      const result = write(key, value);
      io.controls.projectId = "proj-b";
      return result;
    });
    invoke("importNovelText");
    await settleExpected();
    expect(novelMirrorWrites().map(([key]) => key)).toEqual(["_p/proj-a/novel/chapters/chapter-001.md"]);
    expect(io.mirrorRemove).not.toHaveBeenCalled();
  });

  it("retains unrelated slim-body mirrors when slimming notification updates the active chapter", async () => {
    installCross01LockBridge();
    let entered = false;
    subscribe((state) => {
      if (entered || typeof state.novelChapters[1]?.sourceText === "string") return;
      entered = true;
      state.updateNovelChapter("chapter-001", {sourceText: "inner during slimming"});
    });
    invoke("importNovelText");
    const { mirror, persistedChapters } = await observeCross02("slim-notification-reentry", 2);
    expect(entered).toBe(true);
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index: 1, sourceText: "inner during slimming", revision: 2})]));
    expect(mirror?.sourceText).toBe("新稿正文二。");
    expect(parseNovelChapterMirror(io.mirrorFiles.get("_p/proj-a/novel/chapters/chapter-001.md") ?? "")?.sourceText).toBe("inner during slimming");
  });

  it("rechecks remaining removals after the first removal sink restores them", async () => {
    installCross01LockBridge();
    useStudioStore.setState({novelChapters: [chapter("A", 1), chapter("A", 2), chapter("A", 3), chapter("A", 4)]});
    await settleExpected();
    const remove = io.mirrorRemove.getMockImplementation()!;
    io.mirrorRemove.mockImplementationOnce((key) => {
      const result = remove(key);
      useStudioStore.getState().appendNovelText("第三章 回补三\nrestored three\n第四章 回补四\nrestored four");
      return result;
    });
    invoke("replaceNovelText");
    const { mirror, persistedChapters } = await observeCross02("remove-sink-reentry", 4);
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index: 4})]));
    expect(mirror?.sourceText).toBe("restored four");
    expect(io.mirrorRemove.mock.calls.map(([key]) => key)).toEqual(["_p/proj-a/novel/chapters/chapter-003.md"]);
  });
});


describe("CROSS-02 slim metadata body continuity", () => {
  it("preserves the full imported body and latest events during nonactive slimming notification", async () => {
    installCross01LockBridge();
    let entered = false;
    subscribe((state) => {
      const target = state.novelChapters.find((item) => item.index === 2);
      if (entered || !target || typeof target.sourceText === "string") return;
      entered = true;
      state.updateNovelChapter(target.id, {eventSummary: "latest slim summary", eventState: "latest slim state", eventRawOutput: "latest slim raw"});
    });
    invoke("importNovelText");
    const { memory, mirror, persistedChapters } = await observeCross02("slim-event-import", 2);
    expect(entered).toBe(true);
    const metadata = {index: 2, revision: 1, eventSummary: "latest slim summary", eventState: "latest slim state", eventRawOutput: "latest slim raw"};
    expect(memory).toMatchObject(metadata);
    expect(memory?.sourceText).toBeUndefined();
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining(metadata)]));
    const persistedTarget = persistedChapters.find((item) => typeof item === "object" && item !== null && "index" in item && item.index === 2);
    expect(persistedTarget).toBeDefined();
    expect(persistedTarget).not.toHaveProperty("sourceText");
    expect(mirror?.sourceText).toBe("新稿正文二。");
    expect(mirror).toMatchObject({revision: 1, eventSummary: "latest slim summary", eventState: "latest slim state", eventRawOutput: "latest slim raw"});
  });

  it("carries sequential light metadata edits and explicit event clearing onto the admitted full body", async () => {
    installCross01LockBridge();
    let entered = false;
    subscribe((state) => {
      const target = state.novelChapters.find((item) => item.index === 4);
      if (entered || !target || typeof target.sourceText === "string") return;
      entered = true;
      state.updateNovelChapter(target.id, {eventSummary: "intermediate summary", eventState: "intermediate state"});
      useStudioStore.getState().updateNovelChapter(target.id, {eventSummary: undefined, eventState: "latest light state", sourceName: "latest-light.md"});
    });
    invoke("appendNovelText");
    const { memory, mirror, persistedChapters } = await observeCross02("slim-event-append-sequential", 4);
    expect(entered).toBe(true);
    expect(memory).toMatchObject({revision: 1, eventState: "latest light state", sourceName: "latest-light.md"});
    expect(memory?.sourceText).toBeUndefined();
    expect(memory?.eventSummary).toBeUndefined();
    expect(persistedChapters).toEqual(expect.arrayContaining([expect.objectContaining({index: 4, revision: 1, eventState: "latest light state", sourceName: "latest-light.md"})]));
    const persistedTarget = persistedChapters.find((item) => typeof item === "object" && item !== null && "index" in item && item.index === 4);
    expect(persistedTarget).toBeDefined();
    expect(persistedTarget).not.toHaveProperty("sourceText");
    expect(persistedTarget).not.toHaveProperty("eventSummary");
    expect(mirror?.sourceText).toBe("追加正文。");
    expect(mirror?.eventState).toBe("latest light state");
    expect(mirror?.sourceName).toBe("latest-light.md");
    expect(mirror?.eventSummary).toBeUndefined();
  });
});
