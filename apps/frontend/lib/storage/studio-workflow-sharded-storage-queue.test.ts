// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const memory = vi.hoisted(() => {
  const files = new Map<string, string>();
  return {
    files,
    getItem: vi.fn(async (key: string) => files.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      files.set(key, value);
      return true;
    }),
  };
});

vi.mock("./indexed-db-storage", () => ({
  writeFileStorageItem: memory.setItem,
  fileStorage: { getItem: memory.getItem, setItem: memory.setItem },
}));

vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({ activeProjectId: "proj-1", projects: [{ id: "proj-1" }, { id: "proj-2" }] }),
    persist: { hasHydrated: () => true, onFinishHydration: () => () => undefined },
  },
}));

vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: {
    getState: () => ({ resourceSharing: { shareCharacters: true, shareScenes: true, shareMedia: true } }),
  },
}));

import { __resetModuleStorageWriteLockForTests, createStudioWorkflowShardedStorage } from "./project-storage";
import { clearPersistenceFailure, getPersistenceFailures } from "./persistence-status";
import { parseStudioWorkflowShardManifest, STUDIO_WORKFLOW_SHARD_DIR } from "./studio-workflow-shards";

const STORE_NAME = "studio-workflow-store";
const PID = "proj-1";
const OTHER_PID = "proj-2";
const shardPrefix = (pid: string) => `_p/${pid}/${STUDIO_WORKFLOW_SHARD_DIR}`;
const manifestKey = (pid: string) => `${shardPrefix(pid)}/manifest`;
const backupsReadmeKey = (pid: string) => `_p/${pid}/backups/README.md`;
const orphanKey = `${shardPrefix(PID)}/core-0000dead`;

function persistedValue(pid: string, sourceText: string): string {
  return JSON.stringify({
    state: {
      activeProjectId: pid,
      activeChapterId: "chapter-001",
      novelChapters: [{ id: "chapter-001", title: "Queue fixture", sourceText }],
    },
    version: 10,
  });
}

type Storage = ReturnType<typeof createStudioWorkflowShardedStorage>;
type SaveResult = PromiseSettledResult<void>;
type StartSave = (storage: Storage, value: string) => void;
type IoKind = "file-write" | "rename" | "readme-write";
type HeldIo = {
  kind: IoKind;
  key: string;
  entered: boolean;
  wait: Promise<void>;
  error?: Error;
};

const fulfilled = { status: "fulfilled", value: undefined } as const;
let heldIo: HeldIo | undefined;

async function beforeIo(kind: IoKind, key: string): Promise<void> {
  const hold = heldIo;
  if (!hold || hold.entered || hold.kind !== kind || hold.key !== key) return;
  hold.entered = true;
  await hold.wait;
  if (hold.error) throw hold.error;
}

// All unblocked fixture I/O settles via microtasks. The timer just crosses one turn.
function nextTurn(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function withPausedIo(
  kind: IoKind,
  key: string,
  exercise: (hold: HeldIo, startSave: StartSave) => Promise<void>,
  error?: Error,
): Promise<SaveResult[]> {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  const hold: HeldIo = { kind, key, entered: false, wait, error };
  heldIo = hold;

  const pending: Promise<SaveResult>[] = [];
  const startSave: StartSave = (storage, value) => {
    // Observe rejections at submission time, even if an assertion fails before release.
    pending.push(Promise.resolve(storage.setItem(STORE_NAME, value)).then(
      (): SaveResult => fulfilled,
      (reason: unknown): SaveResult => ({ status: "rejected", reason }),
    ));
  };

  let results: SaveResult[];
  try {
    await exercise(hold, startSave);
  } finally {
    release();
    results = await Promise.all(pending);
    heldIo = undefined;
  }
  return results;
}

function installMemoryBridge(): void {
  vi.stubGlobal("window", {
    fileStorage: {
      exists: async (key: string) => memory.files.has(key),
      renameItem: async (fromKey: string, toKey: string) => {
        await beforeIo("rename", fromKey);
        const value = memory.files.get(fromKey);
        if (value === undefined || memory.files.has(toKey)) return false;
        memory.files.set(toKey, value);
        memory.files.delete(fromKey);
        return true;
      },
      listKeys: async (prefix: string) => [...memory.files.keys()].filter((key) => {
        if (!key.startsWith(`${prefix}/`)) return false;
        const relative = key.slice(prefix.length + 1);
        return !relative.includes("/") && !relative.includes(".");
      }),
      listDirs: async (prefix: string) => {
        const dirs = new Set<string>();
        for (const key of memory.files.keys()) {
          if (!key.startsWith(`${prefix}/`)) continue;
          const relative = key.slice(prefix.length + 1);
          const separator = relative.indexOf("/");
          if (separator > 0) dirs.add(relative.slice(0, separator));
        }
        return [...dirs];
      },
    },
    projectFiles: {
      readText: async ({ projectId, relativePath }: { projectId: string; relativePath: string }) => {
        const text = memory.files.get(`_p/${projectId}/${relativePath}`);
        return text === undefined ? null : { success: true, text };
      },
      writeText: async (key: string, value: string) => {
        await beforeIo("readme-write", key);
        memory.files.set(key, value);
        return { success: true };
      },
      writeBinary: async ({ projectId, relativePath, bytes }: {
        projectId: string; relativePath: string; bytes: Uint8Array;
      }) => {
        memory.files.set(`_p/${projectId}/${relativePath}`, new TextDecoder().decode(bytes));
        return { success: true };
      },
      deleteFile: async ({ projectId, relativePath }: { projectId: string; relativePath: string }) => {
        memory.files.delete(`_p/${projectId}/${relativePath}`);
        return { success: true };
      },
    },
  });
}

function manifestReadCount(pid: string): number {
  return memory.getItem.mock.calls.filter(([key]) => key === manifestKey(pid)).length;
}

function expectCompleteGeneration(pid: string, sourceText: string): void {
  const raw = memory.files.get(manifestKey(pid));
  const manifest = raw === undefined ? null : parseStudioWorkflowShardManifest(raw);
  if (!manifest) throw new Error(`Missing or invalid manifest for ${pid}`);
  expect(manifest.shards.length).toBeGreaterThan(0);
  const keys = manifest.shards.map((name) => `${shardPrefix(pid)}/${name.replace(/\.json$/, "")}`);
  expect(keys.filter((key) => !memory.files.has(key)), `missing registered shards for ${pid}`).toEqual([]);
  expect(keys.map((key) => memory.files.get(key)).join("\n")).toContain(sourceText);
}

beforeEach(() => {
  memory.files.clear();
  memory.getItem.mockClear();
  memory.setItem.mockClear();
  memory.setItem.mockImplementation(async (key, value) => {
    await beforeIo("file-write", key);
    memory.files.set(key, value);
    return true;
  });
  installMemoryBridge();
});

afterEach(async () => {
  try {
    await __resetModuleStorageWriteLockForTests();
  } finally {
    vi.unstubAllGlobals();
    for (const { key } of getPersistenceFailures()) clearPersistenceFailure(key);
  }
});

describe("createStudioWorkflowShardedStorage project save queue", () => {
  it("keeps every registered shard when two adapters save the same project", async () => {
    const first = createStudioWorkflowShardedStorage(STORE_NAME);
    const second = createStudioWorkflowShardedStorage(STORE_NAME);
    const results = await withPausedIo("file-write", manifestKey(PID), async (hold, startSave) => {
      startSave(first, persistedValue(PID, "first generation body"));
      await nextTurn();
      expect(hold.entered).toBe(true);
      expect(memory.files.has(manifestKey(PID))).toBe(false);
      expect([...memory.files.keys()].some((key) => key.startsWith(`${shardPrefix(PID)}/chapters/`))).toBe(true);

      startSave(second, persistedValue(PID, "second generation body"));
      // Original source lets the second adapter publish and recycle the first adapter's shards here.
      await nextTurn();
    });

    expect(results).toEqual([fulfilled, fulfilled]);
    expectCompleteGeneration(PID, "second generation body");
  });

  it("continues after a rejected publication and a queued hydration drop", async () => {
    const writer = createStudioWorkflowShardedStorage(STORE_NAME);
    const onHydrationSaveDropped = vi.fn();
    const unhydrated = createStudioWorkflowShardedStorage(STORE_NAME, {
      isHydrated: () => false,
      onHydrationSaveDropped,
    });
    await writer.setItem(STORE_NAME, persistedValue(PID, "seed generation body"));

    const failure = new Error("synthetic manifest publication failure");
    const results = await withPausedIo("file-write", manifestKey(PID), async (hold, startSave) => {
      startSave(writer, persistedValue(PID, "generation that must reject"));
      await nextTurn();
      expect(hold.entered).toBe(true);

      startSave(unhydrated, persistedValue(PID, "generation that must be dropped"));
      startSave(writer, persistedValue(PID, "recovery generation body"));
      await nextTurn();
    }, failure);

    expect(results).toEqual([{ status: "rejected", reason: failure }, fulfilled, fulfilled]);
    expect(onHydrationSaveDropped).toHaveBeenCalledTimes(1);
    expectCompleteGeneration(PID, "recovery generation body");
  });

  it.each([
    { label: "one adapter keeps FIFO across different projects", sameAdapter: true },
    { label: "separate adapters can finish different projects independently", sameAdapter: false },
  ])("$label", async ({ sameAdapter }) => {
    const first = createStudioWorkflowShardedStorage(STORE_NAME);
    const second = sameAdapter ? first : createStudioWorkflowShardedStorage(STORE_NAME);
    const results = await withPausedIo("file-write", manifestKey(PID), async (hold, startSave) => {
      startSave(first, persistedValue(PID, "project one body"));
      await nextTurn();
      expect(hold.entered).toBe(true);

      // state.activeProjectId selects proj-2 even though the mocked router remains on proj-1.
      startSave(second, persistedValue(OTHER_PID, "project two body"));
      await nextTurn();
      expect(manifestReadCount(OTHER_PID)).toBe(sameAdapter ? 0 : 1);
      expect(memory.files.has(backupsReadmeKey(OTHER_PID))).toBe(!sameAdapter);
    });

    expect(results).toEqual([fulfilled, fulfilled]);
    expectCompleteGeneration(PID, "project one body");
    expectCompleteGeneration(OTHER_PID, "project two body");
  });

  it.each([
    { label: "orphan rename", kind: "rename", key: orphanKey },
    { label: "last README write", kind: "readme-write", key: backupsReadmeKey(PID) },
  ] as const)("holds the project queue through the $label", async ({ kind, key }) => {
    if (kind === "rename") memory.files.set(orphanKey, '{"state":{},"version":9}');
    const first = createStudioWorkflowShardedStorage(STORE_NAME);
    const second = createStudioWorkflowShardedStorage(STORE_NAME);
    const results = await withPausedIo(kind, key, async (hold, startSave) => {
      startSave(first, persistedValue(PID, "first tail generation body"));
      await nextTurn();
      expect(hold.entered).toBe(true);
      expect(memory.files.has(manifestKey(PID))).toBe(true);
      expect(manifestReadCount(PID)).toBe(1);

      startSave(second, persistedValue(PID, "second tail generation body"));
      await nextTurn();
      expect(manifestReadCount(PID)).toBe(1);
    });

    expect(results).toEqual([fulfilled, fulfilled]);
    expect(manifestReadCount(PID)).toBe(2);
    expectCompleteGeneration(PID, "second tail generation body");
  });
});

// A completed predecessor must not remove a newer, still-running project tail.
it("retains a newer queued adapter after its predecessor rejects", async () => {
  const first = createStudioWorkflowShardedStorage(STORE_NAME);
  const second = createStudioWorkflowShardedStorage(STORE_NAME);
  const third = createStudioWorkflowShardedStorage(STORE_NAME);
  let releaseFirst!: () => void;
  let releaseSecond!: () => void;
  const firstWait = new Promise<void>((resolve) => { releaseFirst = resolve; });
  const secondWait = new Promise<void>((resolve) => { releaseSecond = resolve; });
  let manifestAttempts = 0;
  let secondEntered = false;
  const failure = new Error("synthetic predecessor failure");
  memory.setItem.mockImplementation(async (key, value) => {
    if (key === manifestKey(PID)) {
      manifestAttempts += 1;
      if (manifestAttempts === 1) {
        await firstWait;
        throw failure;
      }
      if (manifestAttempts === 2) {
        secondEntered = true;
        await secondWait;
      }
    }
    memory.files.set(key, value);
    return true;
  });
  const saves: Promise<SaveResult>[] = [];
  const start = (storage: Storage, text: string) => {
    saves.push(Promise.resolve(storage.setItem(STORE_NAME, persistedValue(PID, text))).then(
      (): SaveResult => fulfilled,
      (reason: unknown): SaveResult => ({ status: "rejected", reason }),
    ));
  };
  let results: SaveResult[];
  try {
    start(first, "first predecessor body");
    await nextTurn();
    expect(manifestAttempts).toBe(1);
    start(second, "second pending body");
    await nextTurn();
    releaseFirst();
    await nextTurn();
    expect(secondEntered).toBe(true);
    start(third, "third successor body");
    await nextTurn();
    expect(manifestAttempts).toBe(2);
  } finally {
    releaseFirst();
    releaseSecond();
    results = await Promise.all(saves);
  }
  expect(results).toEqual([{ status: "rejected", reason: failure }, fulfilled, fulfilled]);
  expectCompleteGeneration(PID, "third successor body");
});
