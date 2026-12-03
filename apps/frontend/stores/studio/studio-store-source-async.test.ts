// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NovelChapter } from "@/types/studio";
import type { NovelChapterMirror } from "@/lib/studio/novel";

type Workspace = Awaited<ReturnType<typeof import("@/lib/storage/project-storage").loadStudioChapterWorkspace>>;
const io = vi.hoisted(() => {
  const files = new Map<string, string>();
  const router = { projectId: "proj-a" };
  return {
    files, router,
    read: vi.fn(async (key: string) => files.get(key) ?? null),
    write: vi.fn(async (key: string, value: string) => { files.set(key, value); return true; }),
    workspace: vi.fn<(...args: [string, string]) => Promise<Workspace>>(),
    mirror: vi.fn<(chapter: Pick<NovelChapter, "index">) => Promise<NovelChapterMirror | null>>(),
    toastError: vi.fn(),
    onInjectedMirrorFulfilled: null as ((chapter: NovelChapter, value: NovelChapterMirror | null) => void) | null,
    boundaryEvents: [] as string[],
    sliceSet: vi.fn<(before: unknown, after: unknown) => void>(),
  };
});
vi.mock("@/lib/storage/indexed-db-storage", () => {
  const storage = { getItem: io.read, setItem: io.write, removeItem: vi.fn(async () => undefined) };
  return { fileStorage: storage, indexedDBStorage: storage, writeFileStorageItem: io.write, migrateFromLocalStorage: vi.fn(async () => undefined) };
});
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({ activeProjectId: io.router.projectId, projects: [{ id: "proj-a" }, { id: "proj-b" }] }),
    persist: { hasHydrated: () => true, onFinishHydration: () => () => undefined },
  },
}));
vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: { getState: () => ({ resourceSharing: { shareCharacters: true, shareScenes: true, shareMedia: true } }) },
}));
vi.mock("@/lib/storage/project-storage", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/storage/project-storage")>(),
  loadStudioChapterWorkspace: io.workspace,
}));
vi.mock("./studio-store-runtime", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-store-runtime")>(),
  loadNovelChapterMirrorForActiveProject: io.mirror,
}));
vi.mock("./novel-slice", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./novel-slice")>();
  const createNovelSliceActions: typeof actual.createNovelSliceActions = (set, get, mirrors, loadChapterMirror) => (
    actual.createNovelSliceActions((update) => {
      io.boundaryEvents.push("real slice attempts set");
      const before = get();
      set(update);
      io.sliceSet(before, get());
    }, get, mirrors, loadChapterMirror ? (item) => {
      const pending = loadChapterMirror(item);
      // Register before the real slice awaits this same, unchanged promise.
      trackPending(pending.then((value) => io.onInjectedMirrorFulfilled?.(item, value), () => undefined));
      return pending;
    } : undefined)
  );
  return { ...actual, createNovelSliceActions };
});
vi.mock("sonner", () => ({ toast: { error: io.toastError, success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import { useStudioStore } from "./studio-store";
import { STUDIO_WORKFLOW_PERSIST_VERSION } from "./studio-store-persistence";
import { planStudioWorkflowShards, STUDIO_WORKFLOW_SHARD_DIR } from "@/lib/storage/studio-workflow-shards";
import { __resetModuleStorageWriteLockForTests } from "@/lib/storage/storage-project-sharded";

const cleanupReleases = new Set<() => void>();
const cleanupPending = new Set<Promise<unknown>>();
function trackPending<T>(promise: Promise<T>): Promise<T> {
  cleanupPending.add(promise);
  // Attach immediately, including when an assertion fails before its await.
  void promise.catch(() => undefined);
  return promise;
}
function deferred<T>(cleanupValue: T) {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  const release = () => resolve(cleanupValue);
  cleanupReleases.add(release);
  void promise.then(() => cleanupReleases.delete(release), () => cleanupReleases.delete(release));
  return { promise: trackPending(promise), resolve, reject };
}
function chapter(label: string, index: number, sourceText?: string): NovelChapter {
  return { id: `chapter-${String(index).padStart(3, "0")}`, index, title: `${label} chapter ${index}`, sourceText, revision: 1, importedAt: 1 };
}
function mirror(label: string, revision = 1): NovelChapterMirror {
  return { title: `${label} mirror`, sourceText: `${label} file body`, revision, eventSummary: `${label} events` };
}
function fixture(label: string) {
  const { chapterSwitchLoading: _loading, ...defaults } = useStudioStore.getInitialState();
  return { ...defaults, activeChapterId: "chapter-001", sourceBible: `${label} bible`, novelChapters: [chapter(label, 1, `${label} active body`), chapter(label, 2)] };
}
function seed(pid: string, label: string) {
  const plan = planStudioWorkflowShards(JSON.stringify({ state: fixture(label), version: STUDIO_WORKFLOW_PERSIST_VERSION }), { emitChapterIndex: true });
  const prefix = `_p/${pid}/${STUDIO_WORKFLOW_SHARD_DIR}`;
  io.files.set(`${prefix}/manifest`, JSON.stringify(plan.manifest));
  for (const file of plan.files) io.files.set(`${prefix}/${file.name.slice(0, -5)}`, file.content);
}
function hydrate(pid: string, label?: string) {
  return trackPending((async () => {
    if (label) seed(pid, label);
    io.router.projectId = pid;
    await useStudioStore.persist.rehydrate();
    expect(useStudioStore.persist.hasHydrated()).toBe(true);
    expect(io.read.mock.calls.some(([key]) => key === `_p/${pid}/${STUDIO_WORKFLOW_SHARD_DIR}/manifest`)).toBe(true);
    expect(useStudioStore.getState().sourceBible).toBe(`${label ?? (pid === "proj-a" ? "A" : "B")} bible`);
  })());
}
function workspace(label: string): NonNullable<Workspace> {
  return { novelChapter: chapter(label, 2, `${label} workspace body`), domains: {} } as NonNullable<Workspace>;
}

beforeAll(async () => { await trackPending(Promise.resolve(useStudioStore.persist.rehydrate())); });
beforeEach(async () => {
  await __resetModuleStorageWriteLockForTests();
  io.files.clear();
  io.onInjectedMirrorFulfilled = null;
  io.boundaryEvents.length = 0;
  io.sliceSet.mockClear();
  io.read.mockClear(); io.write.mockClear(); io.toastError.mockClear();
  io.workspace.mockReset().mockResolvedValue(null);
  io.mirror.mockReset().mockResolvedValue(null);
  await hydrate("proj-a", "A");
});
afterEach(async () => {
  try {
    // A failed entered/hydrate/assertion path still releases every gate and
    // drains actions, hydration and observers before the next fixture starts.
    while (cleanupReleases.size > 0 || cleanupPending.size > 0) {
      const releases = [...cleanupReleases];
      cleanupReleases.clear();
      for (const release of releases) release();
      const pending = [...cleanupPending];
      cleanupPending.clear();
      await Promise.allSettled(pending);
    }
  } finally {
    io.onInjectedMirrorFulfilled = null;
    await __resetModuleStorageWriteLockForTests();
  }
});
afterAll(() => { vi.restoreAllMocks(); });

describe("real Studio async source isolation", () => {
  it.each(["target workspace", "previous workspace", "mirror"] as const)("discards A switchChapter after %s resolves in hydrated B", async (stage) => {
    const entered = deferred<void>(undefined);
    const loaded = deferred<Workspace>(null);
    const mirrored = deferred<NovelChapterMirror | null>(null);
    io.workspace.mockImplementation(async (pid, id) => {
      const pause = pid === "proj-a" && id === (stage === "previous workspace" ? "chapter-001" : "chapter-002") && stage !== "mirror";
      if (pause) { entered.resolve(); return loaded.promise; }
      return id === "chapter-002" ? workspace("A") : null;
    });
    io.mirror.mockImplementation(async (item) => {
      if (stage === "mirror" && item.index === 2) { entered.resolve(); return mirrored.promise; }
      return null;
    });
    const pending = trackPending(useStudioStore.getState().switchChapter("chapter-002"));
    try {
      await entered.promise;
      await hydrate("proj-b", "B");
      const currentB = useStudioStore.getState();
      loaded.resolve(stage === "previous workspace" ? null : workspace("A"));
      mirrored.resolve(mirror("A"));
      await pending;
      expect.soft(useStudioStore.getState().activeChapterId).toBe("chapter-001");
      expect.soft(useStudioStore.getState().novelChapters).toEqual(currentB.novelChapters);
      expect.soft(useStudioStore.getState().sourceBible).toBe("B bible");
      expect.soft(useStudioStore.getState().chapterSwitchLoading).toBe(false);
      expect(io.toastError).not.toHaveBeenCalled();
    } finally { loaded.resolve(null); mirrored.resolve(null); await pending; }
  });

  it("discards A reconcile result after B hydrates the same chapter ID", async () => {
    const gate = deferred<NovelChapterMirror | null>(null);
    io.mirror.mockReturnValueOnce(gate.promise);
    const pending = trackPending(useStudioStore.getState().reconcileActiveChapterText());
    await hydrate("proj-b", "B");
    const currentB = useStudioStore.getState();
    gate.resolve(mirror("A"));
    expect.soft(await pending).toBeNull();
    expect(useStudioStore.getState()).toBe(currentB);
  });

  it("does not return A's old body when its ensure loader returns null after B hydration", async () => {
    const gate = deferred<NovelChapterMirror | null>(null);
    io.mirror.mockReturnValueOnce(gate.promise);
    const pending = trackPending(useStudioStore.getState().ensureNovelChapterBody("chapter-001"));
    await hydrate("proj-b", "B");
    const currentB = useStudioStore.getState();
    gate.resolve(null);
    expect.soft(await pending).toBeNull();
    expect(useStudioStore.getState()).toBe(currentB);
  });
});

describe("Studio async read generation", () => {
  it.each(["same A rehydrate", "A to B to A"] as const)("invalidates old ensure body read across %s", async (route) => {
    const gate = deferred<NovelChapterMirror | null>(null);
    io.mirror.mockReturnValueOnce(gate.promise);
    const pending = trackPending(useStudioStore.getState().ensureNovelChapterBody("chapter-002"));
    if (route === "A to B to A") await hydrate("proj-b", "B");
    await hydrate("proj-a", "A-new");
    const current = useStudioStore.getState();
    gate.resolve(mirror("A-old"));
    expect.soft(await pending).toBeNull();
    expect(useStudioStore.getState()).toBe(current);
  });

  it.each(["same A rehydrate", "A to B to A"] as const)("invalidates old reconcile read across %s", async (route) => {
    const gate = deferred<NovelChapterMirror | null>(null);
    io.mirror.mockReturnValueOnce(gate.promise);
    const pending = trackPending(useStudioStore.getState().reconcileActiveChapterText());
    if (route === "A to B to A") await hydrate("proj-b", "B");
    await hydrate("proj-a", "A-new");
    const current = useStudioStore.getState();
    gate.resolve(mirror("A-old"));
    expect.soft(await pending).toBeNull();
    expect(useStudioStore.getState()).toBe(current);
  });

  it.each(["same A rehydrate", "A to B to A"] as const)("invalidates old switch read across %s without stuck loading", async (route) => {
    const gate = deferred<Workspace>(null);
    io.workspace.mockReturnValueOnce(gate.promise);
    const pending = trackPending(useStudioStore.getState().switchChapter("chapter-002"));
    if (route === "A to B to A") await hydrate("proj-b", "B");
    await hydrate("proj-a", "A-new");
    const current = useStudioStore.getState();
    gate.resolve(workspace("A-old"));
    await pending;
    expect.soft(useStudioStore.getState().activeChapterId).toBe("chapter-001");
    expect.soft(useStudioStore.getState().novelChapters).toEqual(current.novelChapters);
    expect(useStudioStore.getState().chapterSwitchLoading).toBe(false);
  });

  it("invalidates ensure when B starts before the injected loader settles", async () => {
    let rehydrating: Promise<void> | undefined;
    io.mirror.mockImplementationOnce(() => {
      // This queued switch precedes the production async loader's fulfillment;
      // retain it as a separate, earlier invalidation boundary.
      queueMicrotask(() => { rehydrating = hydrate("proj-b", "B"); });
      return Promise.resolve(mirror("A"));
    });
    const result = await trackPending(useStudioStore.getState().ensureNovelChapterBody("chapter-002"));
    await rehydrating;
    expect.soft(result).toBeNull();
    expect(useStudioStore.getState().novelChapters.find((item) => item.id === "chapter-002")?.sourceText).toBeUndefined();
    expect(useStudioStore.getState().sourceBible).toBe("B bible");
  });
  it("blocks a real slice write when B starts after its injected loader fulfills", async () => {
    let rehydrating: Promise<void> | undefined;
    const fulfilled: Array<NovelChapterMirror | null> = [];
    io.mirror.mockResolvedValueOnce(mirror("A"));
    io.onInjectedMirrorFulfilled = (item, value) => {
      if (item.id !== "chapter-002") return;
      fulfilled.push(value);
      io.boundaryEvents.push("injected loader fulfilled");
      io.boundaryEvents.push("B starts");
      rehydrating = hydrate("proj-b", "B");
    };
    const result = await trackPending(useStudioStore.getState().ensureNovelChapterBody("chapter-002"));
    await rehydrating;
    expect(fulfilled).toEqual([mirror("A")]);
    expect(io.boundaryEvents).toEqual(["injected loader fulfilled", "B starts", "real slice attempts set"]);
    expect(io.sliceSet).toHaveBeenCalledTimes(1);
    const [before, after] = io.sliceSet.mock.calls[0];
    expect(after).toBe(before);
    expect.soft(result).toBeNull();
    expect(useStudioStore.getState().novelChapters.find((item) => item.id === "chapter-002")?.sourceText).toBeUndefined();
    expect(useStudioStore.getState().sourceBible).toBe("B bible");
  });
});

describe("Studio current-source async behavior", () => {
  it("keeps automatic startup alignment and original action identities after real hydration", async () => {
    const actions = Object.fromEntries(Object.entries(useStudioStore.getState()).filter(([, value]) => typeof value === "function"));
    io.mirror.mockResolvedValueOnce(mirror("B-startup", 2));
    await hydrate("proj-b", "B");
    expect(useStudioStore.getState().novelChapters[0]).toMatchObject({ sourceText: "B-startup file body", revision: 2, eventSummary: "B-startup events" });
    for (const [key, action] of Object.entries(actions)) {
      expect((useStudioStore.getState() as unknown as Record<string, unknown>)[key]).toBe(action);
    }
  });

  it("still switches the current source and aligns its target with the current mirror", async () => {
    io.workspace.mockResolvedValueOnce(workspace("A"));
    io.mirror.mockResolvedValueOnce(mirror("A-current", 2));
    await trackPending(useStudioStore.getState().switchChapter("chapter-002"));
    expect(useStudioStore.getState().activeChapterId).toBe("chapter-002");
    expect(useStudioStore.getState().novelChapters[1]).toMatchObject({ sourceText: "A-current file body", revision: 2 });
    expect(useStudioStore.getState().chapterSwitchLoading).toBe(false);
    expect(io.toastError).not.toHaveBeenCalled();
  });

  it("still ensures a current-source lightweight chapter body and events", async () => {
    io.mirror.mockResolvedValueOnce(mirror("A-current", 2));
    const result = await trackPending(useStudioStore.getState().ensureNovelChapterBody("chapter-002"));
    expect(result).toMatchObject({ id: "chapter-002", sourceText: "A-current file body", eventSummary: "A-current events" });
    expect(useStudioStore.getState().novelChapters[1]).toBe(result);
  });

  it("preserves the current-source body fallback when its mirror is absent", async () => {
    const current = useStudioStore.getState().novelChapters[0];
    expect(await trackPending(useStudioStore.getState().ensureNovelChapterBody("chapter-001"))).toBe(current);
  });

  it("merges a delayed same-source reconciliation against the latest edited chapter", async () => {
    const gate = deferred<NovelChapterMirror | null>(null);
    io.mirror.mockReturnValueOnce(gate.promise);
    const pending = trackPending(useStudioStore.getState().reconcileActiveChapterText());
    useStudioStore.getState().updateNovelChapter("chapter-001", {
      sourceText: "A user revised body", title: "A user revised title", eventSummary: "current events", eventState: "current state",
    });
    const latest = useStudioStore.getState().novelChapters[0];
    expect(latest.revision).toBe(2);
    gate.resolve({ ...mirror("A-old", 1), eventState: "old state" });
    await pending;
    expect(useStudioStore.getState().novelChapters[0]).toEqual(latest);
  });
});

describe("Studio stale switch feedback", () => {
  it("suppresses a late A workspace error after B has hydrated", async () => {
    const gate = deferred<Workspace>(null);
    io.workspace.mockReturnValueOnce(gate.promise);
    const pending = trackPending(useStudioStore.getState().switchChapter("chapter-002"));
    await hydrate("proj-b", "B");
    const currentB = useStudioStore.getState().novelChapters;
    gate.reject(new Error("old A read failed"));
    await pending;
    expect.soft(io.toastError).not.toHaveBeenCalled();
    expect.soft(useStudioStore.getState().novelChapters).toEqual(currentB);
    expect(useStudioStore.getState().chapterSwitchLoading).toBe(false);
  });

  it.each(["success", "error"] as const)("does not clear B's own pending switch loading on late A %s", async (outcome) => {
    const gateA = deferred<Workspace>(null);
    const gateB = deferred<Workspace>(null);
    io.workspace.mockImplementation(async (pid, id) => {
      if (id !== "chapter-002") return null;
      return pid === "proj-a" ? gateA.promise : gateB.promise;
    });
    const pendingA = trackPending(useStudioStore.getState().switchChapter("chapter-002"));
    await hydrate("proj-b", "B");
    const currentB = useStudioStore.getState().novelChapters;
    const pendingB = trackPending(useStudioStore.getState().switchChapter("chapter-002"));
    try {
      expect(useStudioStore.getState().chapterSwitchLoading).toBe(true);
      if (outcome === "error") gateA.reject(new Error("old A read failed"));
      else gateA.resolve(workspace("A"));
      await pendingA;
      expect.soft(useStudioStore.getState().chapterSwitchLoading).toBe(true);
      expect.soft(useStudioStore.getState().novelChapters).toEqual(currentB);
      expect(io.toastError).not.toHaveBeenCalled();
    } finally {
      gateA.resolve(null); gateB.resolve(workspace("B"));
      await Promise.all([pendingA, pendingB]);
    }
    expect(useStudioStore.getState().chapterSwitchLoading).toBe(false);
    expect(useStudioStore.getState().novelChapters[1]?.sourceText).toBe("B workspace body");
  });
});
