// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NovelChapter } from "@/types/studio";
import type { StudioWorkflowReadSource } from "@/lib/storage/storage-project-sharded";

type Factory = typeof import("@/lib/storage/project-storage").createStudioWorkflowShardedStorage;
const io = vi.hoisted(() => {
  const files = new Map<string, string>();
  const controls = {
    projectId: "proj-a",
    beforeRead: undefined as ((key: string) => Promise<void>) | undefined,
    afterRead: undefined as (() => Promise<void>) | undefined,
  };
  return {
    files, controls, sources: [] as StudioWorkflowReadSource[],
    read: vi.fn(async (key: string) => { await controls.beforeRead?.(key); return files.get(key) ?? null; }),
    write: vi.fn(async (key: string, text: string) => { files.set(key, text); return true; }),
    writeText: vi.fn<(key: string, text: string) => Promise<unknown>>(),
    removeText: vi.fn<(key: string) => Promise<unknown>>(),
    readText: vi.fn<() => Promise<null>>(),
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
vi.mock("@/lib/storage/project-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/project-storage")>();
  return {
    ...actual,
    createStudioWorkflowShardedStorage: (...args: Parameters<Factory>) => actual.createStudioWorkflowShardedStorage(args[0], {
      ...args[1],
      onReadSource: (source) => {
        // Observe the real adapter credential without replacing it or creating one.
        io.sources.push(source);
        args[1]?.onReadSource?.(source);
      },
    }),
  };
});

import { useStudioStore } from "./studio-store";
import { STUDIO_WORKFLOW_STORAGE_KEY, STUDIO_WORKFLOW_PERSIST_VERSION } from "./studio-store-persistence";
import { __resetModuleStorageWriteLockForTests } from "@/lib/storage/storage-project-sharded";
import { planStudioWorkflowShards, STUDIO_WORKFLOW_SHARD_DIR } from "@/lib/storage/studio-workflow-shards";
import { buildNovelChapterMirror, parseNovelChapters, parseNovelChapterMirror } from "@/lib/studio/novel";
import { sourceBibleMirrorKey } from "@/lib/studio/source-bible";

const originalOptions = useStudioStore.persist.getOptions();
const originalStorage = originalOptions.storage;
if (!originalStorage) throw new Error("Actual production JSONStorage missing");
const productionStorage = originalStorage;
const noPersistence = { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined };
const pending = new Set<Promise<unknown>>();
const releases = new Set<() => void>();
const NOW = 1_795_000_000_000;
const INPUT = "第一章 新正文\n真实动作写入的合成正文。";
const BIBLE = "新的合成原著圣经";
const actions = ["importNovelText", "appendNovelText", "replaceNovelText", "updateNovelChapter", "saveSourceBible"] as const;
type Action = typeof actions[number];
const validKinds = ["project-shards", "project-legacy", "empty"] as const;
type ValidKind = typeof validKinds[number];
const invalidWindows = ["router B / memory A", "pending read", "root legacy", "damaged preview", "A to B to A ready read before merge"] as const;
const prefix = (pid: string) => `_p/${pid}/${STUDIO_WORKFLOW_SHARD_DIR}`;
const manifestKey = (pid: string) => `${prefix(pid)}/manifest`;
const envelope = (state: unknown) => JSON.stringify({ state, version: STUDIO_WORKFLOW_PERSIST_VERSION });

function track<T>(promise: Promise<T>): Promise<T> {
  pending.add(promise);
  // Register at creation, including on early assertion or setup failure.
  void promise.catch(() => undefined);
  return promise;
}
async function drain(assertFulfilled = true) {
  while (pending.size > 0) {
    const batch = [...pending];
    pending.clear();
    const results = await Promise.allSettled(batch);
    if (assertFulfilled) for (const result of results) expect(result.status).toBe("fulfilled");
  }
}
function deferred() {
  let release!: () => void;
  const promise = track(new Promise<void>((resolve) => { release = resolve; }));
  const cleanup = () => { release(); releases.delete(cleanup); };
  releases.add(cleanup);
  return { promise, release: cleanup };
}
function chapter(index: number, label: string): NovelChapter {
  return {
    id: `chapter-${String(index).padStart(3, "0")}`, index, title: `${label} chapter ${index}`,
    sourceId: `${label}-canonical-${index}`, revision: 3, volume: `${label} volume`,
    sourceText: `${label} body ${index}`, eventSummary: `${label} events ${index}`,
    sourceName: `${label}.txt`, importedAt: 1, updatedAt: 2,
  };
}
function fixture(label: string, activeIndex = 1) {
  return {
    sourceBible: `${label} bible`, activeChapterId: chapter(activeIndex, label).id,
    novelChapters: [chapter(1, label), chapter(7, label)],
  };
}
function seed(pid: string, label: string, activeIndex = 1, damaged = false) {
  const plan = planStudioWorkflowShards(envelope(fixture(label, activeIndex)), { emitChapterIndex: true });
  for (const file of plan.files) io.files.set(`${prefix(pid)}/${file.name.slice(0, -5)}`, file.content);
  if (damaged) plan.manifest.shards.push("project/source-mirrors-missing.json");
  io.files.set(manifestKey(pid), JSON.stringify(plan.manifest));
}
function useTrackedProductionStorage() {
  useStudioStore.persist.setOptions({
    ...originalOptions,
    storage: {
      ...productionStorage,
      getItem: async (key) => {
        const actualEnvelope = await productionStorage.getItem(key);
        // A transparent post-read gate retains the exact JSONStorage result;
        // it exposes a genuine completed read before Zustand has merged it.
        await io.controls.afterRead?.();
        return actualEnvelope;
      },
      setItem: (key, value) => track(Promise.resolve(productionStorage.setItem(key, value))),
    },
  });
}
async function hydrate(pid: string) {
  io.controls.projectId = pid;
  await track(Promise.resolve(useStudioStore.persist.rehydrate()));
  expect(useStudioStore.persist.hasHydrated()).toBe(true);
  expect(io.read.mock.calls.some(([key]) => key === manifestKey(pid))).toBe(true);
  for (const name of actions) expect(useStudioStore.getState()[name]).toBe(useStudioStore.getInitialState()[name]);
  await drain();
}
function lastSource() {
  const source = io.sources.at(-1);
  if (!source) throw new Error("Real production adapter did not publish a read source");
  return source;
}
function invoke(action: Action) {
  const state = useStudioStore.getState();
  switch (action) {
    case "importNovelText": state.importNovelText(INPUT); break;
    case "appendNovelText": state.appendNovelText(INPUT, "append.txt"); break;
    case "replaceNovelText": state.replaceNovelText(INPUT, "replace.txt"); break;
    case "updateNovelChapter": state.updateNovelChapter(state.activeChapterId ?? "chapter-001", { sourceText: "Changed body", sourceId: "forged-id", revision: 999 }); break;
    case "saveSourceBible": state.saveSourceBible(BIBLE); break;
  }
}

beforeAll(async () => {
  await track(Promise.resolve(useStudioStore.persist.rehydrate()));
  await drain();
});
beforeEach(async () => {
  await __resetModuleStorageWriteLockForTests();
  useStudioStore.persist.setOptions({ storage: noPersistence });
  io.controls.beforeRead = undefined; io.controls.afterRead = undefined;
  io.controls.projectId = "proj-a";
  io.files.clear(); io.sources.length = 0;
  io.read.mockClear(); io.write.mockClear();
  io.writeText.mockReset().mockImplementation(() => track(Promise.resolve({ success: true })));
  io.removeText.mockReset().mockImplementation(() => track(Promise.resolve({ success: true })));
  io.readText.mockReset().mockImplementation(() => track(Promise.resolve(null)));
  vi.stubGlobal("window", { projectFiles: { writeText: io.writeText, removeText: io.removeText, readText: io.readText } });
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  useStudioStore.setState(useStudioStore.getInitialState(), true);
  useTrackedProductionStorage();
  seed("proj-a", "A");
  await hydrate("proj-a");
  expect(lastSource()).toMatchObject({ projectId: "proj-a", kind: "project-shards" });
  expect(useStudioStore.getState().sourceBible).toBe("A bible");
  io.writeText.mockClear(); io.removeText.mockClear();
});
afterEach(async () => {
  try {
    io.controls.beforeRead = undefined; io.controls.afterRead = undefined;
    for (const release of [...releases]) release();
    await drain(false);
  } finally {
    useStudioStore.persist.setOptions({ storage: noPersistence });
    await __resetModuleStorageWriteLockForTests();
    vi.restoreAllMocks(); vi.unstubAllGlobals();
  }
});
afterAll(() => { useStudioStore.persist.setOptions(originalOptions); });

describe.each(invalidWindows)("production mirror admission: %s", (windowKind) => {
  it.each(actions)("%s leaves the exact state, chapters, bible and file submissions unchanged", async (action) => {
    // A replacement must have a superseded full chapter so the broken
    // baseline really submits removeText, rather than only testing an empty list.
    if (action === "replaceNovelText") {
      seed("proj-a", "A", 7);
      await hydrate("proj-a");
    }
    let rehydrating: Promise<void> | undefined;
    const gate = deferred();
    const entered = deferred();
    try {
      // These variants do not use a gate; settle it before hydrate drains.
      if (windowKind !== "pending read" && windowKind !== "A to B to A ready read before merge") { gate.release(); entered.release(); }
      if (windowKind === "router B / memory A") {
        io.controls.projectId = "proj-b";
        expect(lastSource()).toMatchObject({ projectId: "proj-a", kind: "project-shards" });
      } else if (windowKind === "pending read") {
        io.controls.beforeRead = async (key) => {
          if (key === manifestKey("proj-a")) { entered.release(); await gate.promise; }
        };
        rehydrating = track(Promise.resolve(useStudioStore.persist.rehydrate()));
        await entered.promise;
        expect(lastSource()).toMatchObject({ projectId: "proj-a", kind: "pending" });
        expect(useStudioStore.persist.hasHydrated()).toBe(false);
      } else if (windowKind === "root legacy") {
        io.files.set(STUDIO_WORKFLOW_STORAGE_KEY, envelope(fixture("unassigned root")));
        await hydrate("proj-b");
        expect(lastSource()).toMatchObject({ projectId: "proj-b", kind: "root-legacy" });
        expect(useStudioStore.getState().novelChapters).toEqual([]);
      } else if (windowKind === "damaged preview") {
        seed("proj-b", "B preview", action === "replaceNovelText" ? 7 : 1, true);
        await hydrate("proj-b");
        expect(lastSource()).toMatchObject({ projectId: "proj-b", kind: "damaged-preview" });
      } else {
        const previousRead = lastSource();
        const previousMemory = useStudioStore.getState();
        seed("proj-b", "B read without merge");
        io.controls.projectId = "proj-b";
        // Complete a real B JSONStorage read without a Zustand merge. A still
        // owns memory; the next real A read has a third, distinct credential.
        const bEnvelope = await track(Promise.resolve(productionStorage.getItem(STUDIO_WORKFLOW_STORAGE_KEY)));
        expect(bEnvelope).toMatchObject({ state: { sourceBible: "B read without merge bible" } });
        expect(lastSource()).toMatchObject({ projectId: "proj-b", kind: "project-shards" });
        expect(lastSource().generation).toBeGreaterThan(previousRead.generation);
        expect(useStudioStore.getState()).toBe(previousMemory);
        io.controls.projectId = "proj-a";
        io.controls.afterRead = async () => { entered.release(); await gate.promise; };
        rehydrating = track(Promise.resolve(useStudioStore.persist.rehydrate()));
        await entered.promise;
        expect(lastSource()).toMatchObject({ projectId: "proj-a", kind: "project-shards" });
        expect(lastSource()).not.toBe(previousRead);
        expect(lastSource().generation).toBeGreaterThan(previousRead.generation);
        expect(useStudioStore.getState()).toBe(previousMemory);
        expect(useStudioStore.persist.hasHydrated()).toBe(false);
      }
      const before = useStudioStore.getState();
      const chapters = before.novelChapters;
      const bible = before.sourceBible;
      const mirrorWrites = io.writeText.mock.calls.length;
      const mirrorRemoves = io.removeText.mock.calls.length;
      invoke(action);
      // Soft assertions retain independent state and side-effect evidence in RED.
      expect.soft(useStudioStore.getState()).toBe(before);
      expect.soft(useStudioStore.getState().novelChapters).toBe(chapters);
      expect.soft(useStudioStore.getState().novelChapters).toEqual(chapters);
      expect.soft(useStudioStore.getState().sourceBible).toBe(bible);
      expect.soft(io.writeText.mock.calls.slice(mirrorWrites)).toEqual([]);
      expect.soft(io.removeText.mock.calls.slice(mirrorRemoves)).toEqual([]);
      io.controls.beforeRead = undefined; io.controls.afterRead = undefined;
      gate.release(); entered.release();
      if (rehydrating) expect((await Promise.allSettled([rehydrating]))[0].status).toBe("fulfilled");
      await drain();
      expect.soft(io.writeText.mock.calls.slice(mirrorWrites)).toEqual([]);
      expect.soft(io.removeText.mock.calls.slice(mirrorRemoves)).toEqual([]);
    } finally {
      io.controls.beforeRead = undefined; io.controls.afterRead = undefined;
      gate.release(); entered.release();
      if (rehydrating) await Promise.allSettled([rehydrating]);
      await drain(false);
    }
  });
});

async function admit(kind: ValidKind, activeIndex: number) {
  if (kind === "project-shards") seed("proj-b", "B", activeIndex);
  if (kind === "project-legacy") io.files.set(`_p/proj-b/${STUDIO_WORKFLOW_STORAGE_KEY}`, envelope(fixture("B", activeIndex)));
  await hydrate("proj-b");
  expect(lastSource()).toMatchObject({ projectId: "proj-b", kind });
  if (kind === "empty") {
    expect(useStudioStore.getState().novelChapters).toEqual([]);
    // A real admitted first import supplies an editable chapter. It does not
    // invent a read credential; the original confirmed-empty source remains.
    useStudioStore.getState().importNovelText("第一章 初次正文\nFirst admitted body");
    await drain();
    expect(lastSource().kind).toBe("empty");
  }
  io.writeText.mockClear(); io.removeText.mockClear();
}
function expectMirror(chapterValue: NovelChapter) {
  const expected = buildNovelChapterMirror("proj-b", chapterValue);
  expect(io.writeText).toHaveBeenCalledWith(expected.key, expected.content);
  const submitted = io.writeText.mock.calls.find(([key]) => key === expected.key);
  expect(submitted).toBeDefined();
  expect(parseNovelChapterMirror(submitted![1])).toMatchObject({
    title: chapterValue.title, sourceId: chapterValue.sourceId ?? chapterValue.id,
    revision: chapterValue.revision ?? 1, sourceText: chapterValue.sourceText,
  });
}

describe.each(validKinds)("admitted production mirror source: %s", (kind) => {
  it.each(actions)("keeps %s semantics through actual runtime and file helpers", async (action) => {
    await admit(kind, action === "replaceNovelText" ? 7 : 1);
    const source = lastSource();
    const before = useStudioStore.getState();
    invoke(action);
    const after = useStudioStore.getState();
    expect(after).not.toBe(before);
    expect(lastSource()).toBe(source);
    for (const name of actions) expect(after[name]).toBe(before[name]);
    if (action === "saveSourceBible") {
      expect(after.sourceBible).toBe(BIBLE);
      expect(after.novelChapters).toBe(before.novelChapters);
      expect(io.writeText).toHaveBeenCalledExactlyOnceWith(sourceBibleMirrorKey("proj-b"), BIBLE);
    } else if (action === "updateNovelChapter") {
      const original = before.novelChapters.find((item) => item.id === before.activeChapterId)!;
      const updated = after.novelChapters.find((item) => item.id === original.id)!;
      expect(updated).toMatchObject({
        id: original.id, index: original.index, sourceId: original.sourceId ?? original.id,
        revision: (original.revision ?? 1) + 1, sourceText: "Changed body", updatedAt: NOW,
        importedAt: original.importedAt,
      });
      expect(updated.sourceId).not.toBe("forged-id"); expect(updated.revision).not.toBe(999);
      expect(io.writeText).toHaveBeenCalledTimes(1);
      expectMirror(updated);
      after.updateNovelChapter(updated.id, { eventSummary: "Only the events change", sourceId: "forged-again", revision: 700 });
      const eventsOnly = useStudioStore.getState().novelChapters.find((item) => item.id === updated.id)!;
      expect(eventsOnly).toMatchObject({ sourceId: updated.sourceId, revision: updated.revision, sourceText: updated.sourceText, eventSummary: "Only the events change" });
      expect(io.writeText).toHaveBeenCalledTimes(2);
      const eventMirror = buildNovelChapterMirror("proj-b", eventsOnly);
      expect(io.writeText).toHaveBeenLastCalledWith(eventMirror.key, eventMirror.content);
    } else {
      const startIndex = action === "appendNovelText" ? Math.max(...before.novelChapters.map((item) => item.index)) + 1 : 1;
      const sourceName = action === "appendNovelText" ? "append.txt" : action === "replaceNovelText" ? "replace.txt" : undefined;
      const parsed = parseNovelChapters(INPUT, { startIndex, sourceName, importedAt: NOW });
      const imported = parsed[0];
      expect(io.writeText).toHaveBeenCalledTimes(1);
      expectMirror(imported);
      expect(after.novelChapters.find((item) => item.id === imported.id)).toMatchObject({
        id: imported.id, index: startIndex, sourceId: imported.id, revision: 1,
        sourceName, importedAt: NOW, updatedAt: NOW,
      });
      expect(after.novelChapters.map((item) => item.index)).toEqual(action === "appendNovelText" ? [...before.novelChapters.map((item) => item.index), startIndex] : [1]);
      if (action === "appendNovelText") expect(after.novelChapters[0]).toBe(before.novelChapters[0]);
      expect(after.sourceBible).toBe(before.sourceBible);
      if (action === "replaceNovelText" && kind !== "empty") {
        const superseded = before.novelChapters.find((item) => item.id === before.activeChapterId)!;
        expect(superseded).toMatchObject({ id: "chapter-007", sourceText: "B body 7" });
        expect(io.removeText).toHaveBeenCalledExactlyOnceWith(buildNovelChapterMirror("proj-b", superseded).key);
      }
    }
    if (action !== "replaceNovelText" || kind === "empty") expect(io.removeText).not.toHaveBeenCalled();
    expect(io.writeText.mock.calls.every(([key]) => key.startsWith("_p/proj-b/"))).toBe(true);
    expect(io.removeText.mock.calls.every(([key]) => key.startsWith("_p/proj-b/"))).toBe(true);
    await drain();
  });
});
