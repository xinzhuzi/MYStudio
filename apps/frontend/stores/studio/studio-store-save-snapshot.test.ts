// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { StateStorage } from "zustand/middleware";

type Factory = typeof import("@/lib/storage/project-storage").createStudioWorkflowShardedStorage;
const production = vi.hoisted(() => ({ options: undefined as Parameters<Factory>[1] }));
const memory = vi.hoisted(() => {
  const files = new Map<string, string>();
  const publications: Array<{ key: string; files: Map<string, string> }> = [];
  const controls = {
    projectId: "proj-a",
    beforeRead: undefined as ((key: string) => Promise<void>) | undefined,
  };
  const read = vi.fn(async (key: string) => {
    await controls.beforeRead?.(key);
    return files.get(key) ?? null;
  });
  const write = vi.fn(async (key: string, value: string) => {
    files.set(key, value);
    if (key.endsWith("/manifest")) publications.push({ key, files: new Map(files) });
    return true;
  });
  return { files, publications, controls, read, write };
});

vi.mock("@/lib/storage/indexed-db-storage", () => {
  const storage = { getItem: memory.read, setItem: memory.write, removeItem: vi.fn(async () => undefined) };
  return {
    fileStorage: storage,
    indexedDBStorage: storage,
    writeFileStorageItem: memory.write,
    migrateFromLocalStorage: vi.fn(async () => undefined),
  };
});
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({
      activeProjectId: memory.controls.projectId,
      projects: [{ id: "proj-a" }, { id: "proj-b" }],
    }),
    persist: { hasHydrated: () => true, onFinishHydration: () => () => undefined },
  },
}));
vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: {
    getState: () => ({ resourceSharing: { shareCharacters: true, shareScenes: true, shareMedia: true } }),
  },
}));
vi.mock("@/lib/storage/project-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/project-storage")>();
  return {
    ...actual,
    createStudioWorkflowShardedStorage: (...args: Parameters<Factory>) => {
      production.options = args[1];
      return actual.createStudioWorkflowShardedStorage(...args);
    },
  };
});

import { useStudioStore } from "./studio-store";
import { STUDIO_WORKFLOW_PERSIST_VERSION, STUDIO_WORKFLOW_STORAGE_KEY } from "./studio-store-persistence";
import { __resetModuleStorageWriteLockForTests, createStudioWorkflowShardedStorage } from "@/lib/storage/storage-project-sharded";
import { mergeStudioWorkflowShards, parseStudioWorkflowShardManifest, STUDIO_WORKFLOW_SHARD_DIR } from "@/lib/storage/studio-workflow-shards";

const prefix = (pid: string) => `_p/${pid}/${STUDIO_WORKFLOW_SHARD_DIR}`;
const manifestKey = (pid: string) => `${prefix(pid)}/manifest`;
const originalOptions = useStudioStore.persist.getOptions();

function state(text: string) {
  return {
    activeChapterId: "chapter-001",
    sourceBible: `Bible ${text}`,
    materials: [{ id: `material-${text}`, name: text, kind: "image" as const, localPath: `/fixture/${text}.png`, sourceName: `${text}.png`, size: 1, importedAt: 1 }],
    novelChapters: [{ id: "chapter-001", index: 1, title: `Chapter ${text}`, sourceText: text, importedAt: 1 }],
  };
}

function envelope(value: ReturnType<typeof state>): string {
  return JSON.stringify({ state: value, version: STUDIO_WORKFLOW_PERSIST_VERSION });
}

function registeredState(files: Map<string, string>, pid = "proj-a") {
  const raw = files.get(manifestKey(pid));
  if (!raw) throw new Error("Fixture manifest missing");
  const manifest = parseStudioWorkflowShardManifest(raw);
  if (!manifest) throw new Error("Fixture manifest invalid");
  return mergeStudioWorkflowShards(manifest.shards.map((name) => {
    const content = files.get(`${prefix(pid)}/${name.replace(/\.json$/, "")}`);
    if (content === undefined) throw new Error(`Registered fixture shard missing: ${name}`);
    return content;
  })).state;
}

function storageWithProductionOptions(): StateStorage {
  const options = production.options;
  if (!options) throw new Error("Actual studio-store persistence options were not captured");
  return createStudioWorkflowShardedStorage(STUDIO_WORKFLOW_STORAGE_KEY, options);
}

type SaveResult = PromiseSettledResult<unknown>;
async function whileManifestReadPaused(
  storage: StateStorage,
  value: string,
  exercise: (queue: (next: string) => void) => Promise<void> | void,
): Promise<SaveResult[]> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let entered = false;
  memory.controls.beforeRead = async (key) => {
    if (key !== manifestKey("proj-a") || entered) return;
    entered = true;
    await gate;
  };
  const pending: Array<Promise<SaveResult>> = [];
  const queue = (next: string) => {
    pending.push(Promise.resolve(storage.setItem(STUDIO_WORKFLOW_STORAGE_KEY, next)).then(
      (result): SaveResult => ({ status: "fulfilled", value: result }),
      (reason: unknown): SaveResult => ({ status: "rejected", reason }),
    ));
  };
  queue(value);
  let results: SaveResult[];
  try {
    await vi.waitFor(() => expect(entered).toBe(true), { timeout: 1000, interval: 5 });
    await exercise(queue);
  } finally {
    release();
    results = await Promise.all(pending);
    memory.controls.beforeRead = undefined;
  }
  return results;
}

beforeAll(async () => {
  await useStudioStore.persist.rehydrate();
  // State updates exercise the actual production getter. Suppress their unrelated
  // automatic persistence; the submitted JSON below still uses the real adapter.
  useStudioStore.persist.setOptions({
    storage: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
  });
});

beforeEach(async () => {
  memory.controls.projectId = "proj-a";
  memory.controls.beforeRead = undefined;
  memory.files.clear();
  memory.publications.length = 0;
  memory.read.mockClear();
  memory.write.mockClear();
  vi.stubGlobal("window", {});
  useStudioStore.setState(useStudioStore.getInitialState(), true);
  // Each case establishes ownership by reading this case's synthetic disk through
  // the production JSON adapter; resetting state alone is not read provenance.
  const previous = useStudioStore.persist.getOptions();
  useStudioStore.persist.setOptions(originalOptions);
  try {
    await useStudioStore.persist.rehydrate();
    expect(useStudioStore.persist.hasHydrated()).toBe(true);
  } finally {
    useStudioStore.persist.setOptions(previous);
  }
});

afterEach(async () => {
  try { await __resetModuleStorageWriteLockForTests(); }
  finally { vi.unstubAllGlobals(); }
});

afterAll(() => { useStudioStore.persist.setOptions(originalOptions); });

describe("production studio save snapshot authority", () => {
  it("keeps a queued A save isolated from the later B live arrays", async () => {
    const submitted = state("A");
    useStudioStore.setState(submitted);
    const storage = storageWithProductionOptions();
    const results = await whileManifestReadPaused(storage, envelope(submitted), () => {
      memory.controls.projectId = "proj-b";
      useStudioStore.setState(state("B"));
    });
    expect(results.map((result) => result.status)).toEqual(["fulfilled"]);
    expect(registeredState(memory.files)).toEqual(submitted);
    expect(memory.files.has(manifestKey("proj-b"))).toBe(false);
  });

  it("publishes each queued same-project snapshot in order", async () => {
    const first = state("first");
    const second = state("second");
    useStudioStore.setState(first);
    const storage = storageWithProductionOptions();
    const results = await whileManifestReadPaused(storage, envelope(first), (queue) => {
      useStudioStore.setState(second);
      queue(envelope(second));
    });
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(memory.publications.map((item) => registeredState(item.files))).toEqual([first, second]);
    expect(registeredState(memory.files)).toEqual(second);
  });

  it("does not adopt in-place live mutations made after JSON submission", async () => {
    const submitted = state("before");
    const value = envelope(submitted);
    useStudioStore.setState(submitted);
    const storage = storageWithProductionOptions();
    const results = await whileManifestReadPaused(storage, value, () => {
      submitted.materials[0].name = "after";
      submitted.novelChapters[0].sourceText = "after";
    });
    expect(results.map((result) => result.status)).toEqual(["fulfilled"]);
    expect(registeredState(memory.files)).toEqual(JSON.parse(value).state);
  });

  it("still skips unchanged file content on a stable second save", async () => {
    const submitted = state("stable");
    useStudioStore.setState(submitted);
    const storage = storageWithProductionOptions();
    await storage.setItem(STUDIO_WORKFLOW_STORAGE_KEY, envelope(submitted));
    const writes = memory.write.mock.calls.length;
    expect(writes).toBeGreaterThan(0);
    await storage.setItem(STUDIO_WORKFLOW_STORAGE_KEY, envelope(submitted));
    expect(memory.write.mock.calls).toHaveLength(writes);
    expect(registeredState(memory.files)).toEqual(submitted);
  });
});

describe("production snapshot hydration admission", () => {
  // Generic adapter compatibility intentionally omits production ownership:
  // these cases retain the original disk-aware, two-stage hydration contract.
  it.each([
    { name: "still unhydrated", initial: false, completed: false, bypass: false, dropped: true },
    { name: "hydrated during the manifest read", initial: false, completed: true, bypass: false, dropped: true },
    { name: "became unhydrated during the manifest read", initial: true, completed: false, bypass: false, dropped: true },
    { name: "explicit reset bypass", initial: false, completed: true, bypass: true, dropped: false },
  ])("preserves the admission contract: $name", async ({ initial, completed, bypass, dropped }) => {
    const disk = state("restored");
    const submitted = state("pre-hydration");
    useStudioStore.setState(disk);
    await storageWithProductionOptions().setItem(STUDIO_WORKFLOW_STORAGE_KEY, envelope(disk));
    const beforeShards = [...memory.files].filter(([key]) => key.startsWith(`${prefix("proj-a")}/`));
    const writeCursor = memory.write.mock.calls.length;
    let hydrated = initial;
    const onDropped = vi.fn();
    const storage = createStudioWorkflowShardedStorage(STUDIO_WORKFLOW_STORAGE_KEY, {
      isHydrated: () => hydrated,
      allowEmptyOverwrite: bypass,
      onHydrationSaveDropped: onDropped,
    });
    const results = await whileManifestReadPaused(storage, envelope(submitted), () => {
      hydrated = completed;
    });
    expect(results.map((result) => result.status)).toEqual(["fulfilled"]);
    expect(registeredState(memory.files)).toEqual(dropped ? disk : submitted);
    expect(onDropped).toHaveBeenCalledTimes(dropped ? 1 : 0);
    if (dropped) {
      expect([...memory.files].filter(([key]) => key.startsWith(`${prefix("proj-a")}/`))).toEqual(beforeShards);
      expect(memory.write.mock.calls.slice(writeCursor).filter(([key]) => key.startsWith(`${prefix("proj-a")}/`))).toEqual([]);
      hydrated = true;
      const merged = state("merged-edit");
      await storage.setItem(STUDIO_WORKFLOW_STORAGE_KEY, envelope(merged));
      expect(registeredState(memory.files)).toEqual(merged);
      expect(onDropped).toHaveBeenCalledTimes(1);
    }
  });

  it("remembers an unhydrated submission while it waits behind another save", async () => {
    const disk = state("restored");
    const first = state("first");
    useStudioStore.setState(disk);
    await storageWithProductionOptions().setItem(STUDIO_WORKFLOW_STORAGE_KEY, envelope(disk));
    memory.publications.length = 0;
    let hydrated = true;
    const onDropped = vi.fn();
    const storage = createStudioWorkflowShardedStorage(STUDIO_WORKFLOW_STORAGE_KEY, {
      isHydrated: () => hydrated,
      onHydrationSaveDropped: onDropped,
    });
    const results = await whileManifestReadPaused(storage, envelope(first), (queue) => {
      hydrated = false;
      queue(envelope(state("queued-before-hydration")));
      hydrated = true;
    });
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(memory.publications.map((item) => registeredState(item.files))).toEqual([first]);
    expect(registeredState(memory.files)).toEqual(first);
    expect(onDropped).toHaveBeenCalledTimes(1);
    const firstPublication = memory.publications[0];
    if (!firstPublication) throw new Error("Admitted first save was not published");
    expect([...memory.files].filter(([key]) => key.startsWith(`${prefix("proj-a")}/`))).toEqual(
      [...firstPublication.files].filter(([key]) => key.startsWith(`${prefix("proj-a")}/`)),
    );
  });

  it("preserves first-save bootstrap on an empty project", async () => {
    const submitted = state("new-project");
    const onDropped = vi.fn();
    const storage = createStudioWorkflowShardedStorage(STUDIO_WORKFLOW_STORAGE_KEY, {
      isHydrated: () => false,
      onHydrationSaveDropped: onDropped,
    });
    await storage.setItem(STUDIO_WORKFLOW_STORAGE_KEY, envelope(submitted));
    expect(registeredState(memory.files)).toEqual(submitted);
    expect(onDropped).not.toHaveBeenCalled();
  });

  it("preserves bootstrap with a valid manifest containing no registered shards", async () => {
    const storage = storageWithProductionOptions();
    await storage.setItem(STUDIO_WORKFLOW_STORAGE_KEY, envelope(state("old")));
    const raw = memory.files.get(manifestKey("proj-a"));
    if (!raw) throw new Error("Seed manifest missing");
    const manifest = parseStudioWorkflowShardManifest(raw);
    if (!manifest) throw new Error("Seed manifest invalid");
    memory.files.set(manifestKey("proj-a"), JSON.stringify({ ...manifest, shards: [], chapterIndex: [], activeChapterId: null }));
    const onDropped = vi.fn();
    const unhydrated = createStudioWorkflowShardedStorage(STUDIO_WORKFLOW_STORAGE_KEY, {
      isHydrated: () => false,
      onHydrationSaveDropped: onDropped,
    });
    const submitted = state("empty-manifest-bootstrap");
    await unhydrated.setItem(STUDIO_WORKFLOW_STORAGE_KEY, envelope(submitted));
    expect(registeredState(memory.files)).toEqual(submitted);
    expect(onDropped).not.toHaveBeenCalled();
  });

  it("preserves the no-project legacy path without evaluating hydration", async () => {
    memory.controls.projectId = "";
    const storage = createStudioWorkflowShardedStorage(STUDIO_WORKFLOW_STORAGE_KEY, {
      isHydrated: () => { throw new Error("Legacy path must not evaluate hydration"); },
    });
    const value = envelope(state("legacy"));
    await storage.setItem(STUDIO_WORKFLOW_STORAGE_KEY, value);
    expect(memory.files.get(STUDIO_WORKFLOW_STORAGE_KEY)).toBe(value);
    expect(memory.publications).toHaveLength(0);
  });

  it("uses real persist partialize, JSON storage and the public read path", async () => {
    const originalStorage = originalOptions.storage;
    if (!originalStorage) throw new Error("Original JSON storage missing");
    const previous = useStudioStore.persist.getOptions();
    const submitted = state("middleware");
    const pending: Promise<unknown>[] = [];
    useStudioStore.persist.setOptions({
      ...originalOptions,
      storage: {
        ...originalStorage,
        setItem: (key, value) => {
          const done = Promise.resolve(originalStorage.setItem(key, value));
          pending.push(done);
          return done;
        },
      },
    });
    try {
      useStudioStore.setState({ ...submitted, chapterSwitchLoading: true });
      expect(pending).toHaveLength(1);
      await Promise.all(pending);
      const persisted = registeredState(memory.files) as Record<string, unknown>;
      expect(persisted.materials).toEqual(submitted.materials);
      expect(persisted.sourceBible).toBe(submitted.sourceBible);
      expect(persisted).not.toHaveProperty("chapterSwitchLoading");
      const raw = memory.files.get(manifestKey("proj-a"));
      if (!raw) throw new Error("Actual persist manifest missing");
      const manifest = parseStudioWorkflowShardManifest(raw);
      expect(manifest?.version).toBe(STUDIO_WORKFLOW_PERSIST_VERSION);
      expect(manifest?.activeChapterId).toBe(submitted.activeChapterId);
      expect(manifest?.chapterIndex?.map((chapter) => chapter.id)).toEqual(["chapter-001"]);
      const readback = await originalStorage.getItem(STUDIO_WORKFLOW_STORAGE_KEY);
      expect(readback?.version).toBe(STUDIO_WORKFLOW_PERSIST_VERSION);
      expect(readback?.state).toHaveProperty("materials", submitted.materials);
      expect(readback?.state).toHaveProperty("activeChapterId", submitted.activeChapterId);
      expect(readback?.state).toHaveProperty("novelChapters", [expect.objectContaining({ id: "chapter-001" })]);
    } finally {
      useStudioStore.persist.setOptions(previous);
    }
  });

  it("automatically resaves the real hydrated state after a delayed stale submission is dropped", async () => {
    const disk = state("hydrated");
    useStudioStore.setState(disk);
    await storageWithProductionOptions().setItem(STUDIO_WORKFLOW_STORAGE_KEY, envelope(disk));
    memory.publications.length = 0;
    useStudioStore.setState(state("stale-memory"));
    const originalStorage = originalOptions.storage;
    if (!originalStorage) throw new Error("Original JSON storage missing");
    const previous = useStudioStore.persist.getOptions();
    const pending: Promise<unknown>[] = [];
    let releaseHydration!: () => void;
    let releaseSave!: () => void;
    const hydrationGate = new Promise<void>((resolve) => { releaseHydration = resolve; });
    const saveGate = new Promise<void>((resolve) => { releaseSave = resolve; });
    let manifestReads = 0;
    memory.controls.beforeRead = async (key) => {
      if (key !== manifestKey("proj-a")) return;
      const readNumber = ++manifestReads;
      if (readNumber === 1) await hydrationGate;
      if (readNumber === 2) await saveGate;
    };
    useStudioStore.persist.setOptions({
      ...originalOptions,
      storage: {
        ...originalStorage,
        setItem: (key, value) => {
          const done = Promise.resolve(originalStorage.setItem(key, value));
          pending.push(done);
          return done;
        },
      },
    });
    const rehydrating = useStudioStore.persist.rehydrate();
    try {
      await vi.waitFor(() => expect(manifestReads).toBe(1), { timeout: 1000, interval: 5 });
      expect(useStudioStore.persist.hasHydrated()).toBe(false);
      useStudioStore.setState({ sourceBible: "pre-hydration-submission" });
      expect(pending).toHaveLength(1);
      await pending[0];
      // Production admission drops the stale submission before its first await;
      // the second manifest read belongs to the automatic post-hydration resave.
      expect(manifestReads).toBe(1);
      expect(memory.publications).toHaveLength(0);
      releaseHydration();
      await rehydrating;
      expect(useStudioStore.persist.hasHydrated()).toBe(true);
      await vi.waitFor(() => expect(manifestReads).toBe(2), { timeout: 1000, interval: 5 });
      releaseSave();
      await pending[0];
      await vi.waitFor(() => expect(pending).toHaveLength(2), { timeout: 1000, interval: 5 });
      await Promise.all(pending);
      expect(pending).toHaveLength(2);
      expect(registeredState(memory.files)).toMatchObject(disk);
      for (const item of memory.publications) expect(registeredState(item.files)).toMatchObject(disk);
      const readback = await originalStorage.getItem(STUDIO_WORKFLOW_STORAGE_KEY);
      expect(readback?.version).toBe(STUDIO_WORKFLOW_PERSIST_VERSION);
      expect(readback?.state).toMatchObject(disk);
    } finally {
      releaseHydration();
      releaseSave();
      await rehydrating;
      await Promise.allSettled(pending);
      memory.controls.beforeRead = undefined;
      useStudioStore.persist.setOptions(previous);
    }
  });
});
