// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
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
import { STUDIO_WORKFLOW_PERSIST_VERSION } from "./studio-store-persistence";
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
    await __resetModuleStorageWriteLockForTests();
    vi.unstubAllGlobals();
  }
});
afterAll(() => {
  useStudioStore.persist.setOptions(originalOptions);
  vi.restoreAllMocks();
  if (evidencePath) {
    writeFileSync(evidencePath, `${JSON.stringify(traces, null, 2)}\n`, { flag: "wx" });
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
