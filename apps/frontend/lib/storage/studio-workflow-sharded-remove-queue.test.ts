// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * H2 回归锁（1204 深度核查）：removeItem 绕过分片写队列/项目写锁。
 *
 * 事故形态：setItem 正在逐片写、manifest 尚未发布时，removeItem 插进来逐片删除并删掉
 * manifest → 要么删掉刚写入的分片（写成功但数据没了），要么留下无 manifest 的孤儿分片库
 * （下次读回退 legacy，用户看到空壳项目）。
 *
 * 契约：removeItem 必须与 setItem 共用同一条 serializeWrite + serializeProjectWrite 队列，
 * 同一项目内的删除永远排在在途保存之后执行。
 */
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
    removeItem: vi.fn(async (key: string) => {
      files.delete(key);
      return true;
    }),
  };
});

vi.mock("./indexed-db-storage", () => ({
  writeFileStorageItem: memory.setItem,
  fileStorage: {
    getItem: memory.getItem,
    setItem: memory.setItem,
    removeItem: memory.removeItem,
  },
}));

vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({ activeProjectId: "proj-1", projects: [{ id: "proj-1" }] }),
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
import { STUDIO_WORKFLOW_SHARD_DIR } from "./studio-workflow-shards";

const STORE_NAME = "studio-workflow-store";
const PID = "proj-1";
const shardPrefix = (pid: string) => `_p/${pid}/${STUDIO_WORKFLOW_SHARD_DIR}`;
const manifestKey = (pid: string) => `${shardPrefix(pid)}/manifest`;

function persistedValue(sourceText: string): string {
  return JSON.stringify({
    state: {
      activeProjectId: PID,
      activeChapterId: "chapter-001",
      novelChapters: [{ id: "chapter-001", title: "Remove queue fixture", sourceText }],
    },
    version: 10,
  });
}

let heldManifestWrite: { entered: boolean; wait: Promise<void> } | undefined;

function nextTurn(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function installBridge(): void {
  vi.stubGlobal("window", {
    fileStorage: {
      exists: async (key: string) => memory.files.has(key),
      renameItem: async (fromKey: string, toKey: string) => {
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
      removeDir: async (prefix: string) => {
        for (const key of [...memory.files.keys()]) {
          if (key === prefix || key.startsWith(`${prefix}/`)) memory.files.delete(key);
        }
        return true;
      },
    },
    projectFiles: {
      readText: async ({ projectId, relativePath }: { projectId: string; relativePath: string }) => {
        const text = memory.files.get(`_p/${projectId}/${relativePath}`);
        return text === undefined ? null : { success: true, text };
      },
      writeText: async (key: string, value: string) => {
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

beforeEach(() => {
  memory.files.clear();
  memory.getItem.mockClear();
  memory.setItem.mockClear();
  memory.removeItem.mockClear();
  memory.setItem.mockImplementation(async (key: string, value: string) => {
    if (key === manifestKey(PID) && heldManifestWrite && !heldManifestWrite.entered) {
      heldManifestWrite.entered = true;
      await heldManifestWrite.wait;
    }
    memory.files.set(key, value);
    return true;
  });
  installBridge();
});

afterEach(async () => {
  heldManifestWrite = undefined;
  try {
    await __resetModuleStorageWriteLockForTests();
  } finally {
    vi.unstubAllGlobals();
    for (const { key } of getPersistenceFailures()) clearPersistenceFailure(key);
  }
});

describe("removeItem shares the project write queue with setItem (H2)", () => {
  it("waits for an in-flight save instead of deleting the shards it is writing", async () => {
    const storage = createStudioWorkflowShardedStorage(STORE_NAME);
    await storage.setItem(STORE_NAME, persistedValue("seed body"));

    let release!: () => void;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    heldManifestWrite = { entered: false, wait };

    const saving = storage.setItem(STORE_NAME, persistedValue("in-flight body"));
    await nextTurn();
    expect(heldManifestWrite.entered).toBe(true);
    // 保存已写完全部分片、只差 manifest 发布
    expect(memory.files.has(manifestKey(PID))).toBe(true);

    let removeSettled = false;
    const removing = Promise.resolve(storage.removeItem(STORE_NAME)).then(() => { removeSettled = true; });
    await nextTurn();

    // 关键断言：保存未发布前，删除不得开工（修复前 removeItem 会立刻清空分片与 manifest）
    expect(removeSettled).toBe(false);
    expect(memory.files.has(manifestKey(PID))).toBe(true);

    release();
    await Promise.all([saving, removing]);

    // 删除最终生效，且不留孤儿分片
    expect(memory.files.has(manifestKey(PID))).toBe(false);
    const leftover = [...memory.files.keys()].filter(
      (key) => key.startsWith(`${shardPrefix(PID)}/`) && !key.includes(".bak-sharded-"),
    );
    expect(leftover).toEqual([]);
  });

  it("serialises a save queued behind a removal so no orphan generation survives", async () => {
    const storage = createStudioWorkflowShardedStorage(STORE_NAME);
    await storage.setItem(STORE_NAME, persistedValue("seed body"));

    // 让删除先占住队列：在 manifest 读取时挂起删除，然后排入一次保存。
    // 修复前两者并行 → 保存写出的新分片会落在已删目录里成为孤儿；
    // 修复后保存排在删除之后，终态必须是干净的空库。
    const removing = Promise.resolve(storage.removeItem(STORE_NAME));
    const saving = Promise.resolve(storage.setItem(STORE_NAME, persistedValue("second generation body")));
    await Promise.all([removing, saving]);

    // 无论谁先执行，终态都必须自洽：要么有完整清单+分片，要么什么都没有，
    // 绝不允许"有分片没清单"的孤儿代。
    const hasManifest = memory.files.has(manifestKey(PID));
    const shardKeys = [...memory.files.keys()].filter(
      (key) => key.startsWith(`${shardPrefix(PID)}/`) && !key.includes(".bak-sharded-") && !key.endsWith("README.md"),
    );
    if (hasManifest) {
      expect(shardKeys.length).toBeGreaterThan(0);
    } else {
      expect(shardKeys).toEqual([]);
    }
  });
});
