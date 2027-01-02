// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const files = new Map<string, string>();
  return {
    files,
    // project-store 水合旗标(超时护栏用例翻 false,默认恒 true=既有用例零改)
    projectHydrated: true,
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
  writeFileStorageItem: hoisted.setItem,
  fileStorage: {
    getItem: hoisted.getItem,
    setItem: hoisted.setItem,
    removeItem: hoisted.removeItem,
  },
}));

vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({ activeProjectId: "proj-1", projects: [{ id: "proj-1" }] }),
    persist: { hasHydrated: () => hoisted.projectHydrated, onFinishHydration: () => () => undefined },
  },
}));

vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: {
    getState: () => ({ resourceSharing: { shareCharacters: true, shareScenes: true, shareMedia: true } }),
  },
}));

import { createStudioWorkflowShardedStorage, __resetModuleStorageWriteLockForTests } from "./project-storage";
import { clearPersistenceFailure, getPersistenceFailures } from "./persistence-status";

interface FileStorageBridgeForTest {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<boolean>;
  removeItem: (key: string) => Promise<boolean>;
  exists: (key: string) => Promise<boolean>;
  renameItem: (fromKey: string, toKey: string) => Promise<boolean>;
  listKeys: (prefix: string) => Promise<string[]>;
  listDirs: (prefix: string) => Promise<string[]>;
  removeDir: (prefix: string) => Promise<boolean>;
}

type ProjectFilesBridgeForTest = {
  writeText: (key: string, value: string) => Promise<unknown>;
  writeBinary: (payload: { projectId: string; relativePath: string; bytes: Uint8Array }) => Promise<unknown>;
  deleteFile: (payload: { projectId: string; relativePath: string }) => Promise<unknown>;
  readText: (payload: { projectId: string; relativePath: string }) =>
    Promise<{ success?: boolean; text?: string } | null>;
};
type WindowWithBridge = {
  window?: { fileStorage?: FileStorageBridgeForTest; projectFiles?: ProjectFilesBridgeForTest };
};

function installWindowBridge() {
  (globalThis as unknown as WindowWithBridge).window = {
    projectFiles: {
      // writeText(位置参)=App 影子目录语义(生产实测),测试里同样不落 _p/ 真根
      writeText: async (key: string, value: string) => {
        hoisted.files.set(key, value);
        return { success: true };
      },
      // 真项目根三件套(D41 锁面):writeBinary/deleteFile 与 readText 同键形
      writeBinary: async ({ projectId, relativePath, bytes }: { projectId: string; relativePath: string; bytes: Uint8Array }) => {
        hoisted.files.set(`_p/${projectId}/${relativePath}`, new TextDecoder().decode(bytes));
        return { success: true };
      },
      deleteFile: async ({ projectId, relativePath }: { projectId: string; relativePath: string }) => {
        hoisted.files.delete(`_p/${projectId}/${relativePath}`);
        return { success: true };
      },
      readText: async ({ projectId, relativePath }: { projectId: string; relativePath: string }) => {
        const text = hoisted.files.get(`_p/${projectId}/${relativePath}`) ?? null;
        return text === null ? null : { success: true, text };
      },
    },
    fileStorage: {
      getItem: hoisted.getItem,
      setItem: hoisted.setItem,
      removeItem: hoisted.removeItem,
      exists: async (key) => hoisted.files.has(key),
      renameItem: async (fromKey, toKey) => {
        if (!hoisted.files.has(fromKey) || hoisted.files.has(toKey)) return false;
        hoisted.files.set(toKey, hoisted.files.get(fromKey)!);
        hoisted.files.delete(fromKey);
        return true;
      },
      // 以下三项对齐主进程 file-storage-ipc 的真实契约：listKeys 只列直接子级 .json、
      // listDirs 只列直接子目录、removeDir 递归删（假桥比真桥宽松会测不出清孤儿的问题）
      listKeys: async (prefix) =>
        [...hoisted.files.keys()].filter((key) => {
          if (!key.startsWith(`${prefix}/`)) return false;
          const rest = key.slice(prefix.length + 1);
          return !rest.includes("/") && !rest.includes(".");
        }),
      listDirs: async (prefix) => {
        const dirs = new Set<string>();
        for (const key of hoisted.files.keys()) {
          if (!key.startsWith(`${prefix}/`)) continue;
          const [first, ...rest] = key.slice(prefix.length + 1).split("/");
          if (rest.length > 0) dirs.add(first!);
        }
        return [...dirs];
      },
      removeDir: async (prefix) => {
        for (const key of [...hoisted.files.keys()]) {
          if (key === prefix || key.startsWith(`${prefix}/`)) hoisted.files.delete(key);
        }
        return true;
      },
    },
  };
}

function buildPersistedValue() {
  return JSON.stringify({
    state: {
      novelChapters: [
        { id: "chapter-001", title: "第一章", sourceText: "正文".repeat(50) },
        { id: "chapter-002", title: "第二章", sourceText: "正文".repeat(50) },
      ],
      storyboards: [
        { id: "sb-1", episodeId: "chapter-001", index: 1, prompt: "镜头一" },
        { id: "sb-2", episodeId: "chapter-002", index: 2, prompt: "镜头二" },
      ],
      sourceBible: "# 原著圣经",
      workflowConfig: { autoAnalyzeEventsOnImport: false, episodeDurationMin: 3 },
      mediaTasks: [],
    },
    version: 10,
  });
}


/** 窗口化 v1 契约：读回=激活章全文 + 非激活章轻索引（无 sourceText）+ state.activeChapterId */
function windowedExpectation(envelope: { state: Record<string, unknown> }): Record<string, unknown> {
  const state = envelope.state as Record<string, unknown> & { novelChapters?: Array<Record<string, unknown>> };
  const chapters = (state.novelChapters ?? []).map((chapter) => {
    if (chapter.id === "chapter-001") return chapter;
    const { sourceText: _dropped, ...rest } = chapter;
    return rest;
  });
  // 章级域：只留激活章条目（chapter-002 的分镜/任务等不在窗口）
  const nextState: Record<string, unknown> = { ...state, novelChapters: chapters, activeChapterId: "chapter-001" };
  for (const [key, value] of Object.entries(state)) {
    if (key === "novelChapters" || !Array.isArray(value)) continue;
    const hasForeign = value.some((item) => (
      item && typeof item === "object"
      && ((item as Record<string, unknown>).episodeId === "chapter-002"
        || (item as Record<string, unknown>).chapterId === "chapter-002")
    ));
    if (hasForeign) {
      nextState[key] = value.filter((item) => !(
        item && typeof item === "object"
        && ((item as Record<string, unknown>).episodeId === "chapter-002"
          || (item as Record<string, unknown>).chapterId === "chapter-002")
      ));
    }
  }
  return { ...envelope, state: nextState };
}

/** 回收目录键前缀：存盘孤儿分片只挪不删（1128 存盘事故），挪到这里并保持分片目录内的相对路径 */
const TRASH_PREFIX = "_p/proj-1/backups/store/shard-trash/";

/** 按分片目录内的相对路径找回收件（找不到返回 undefined） */
function trashedKeyFor(relativePath: string): string | undefined {
  return [...hoisted.files.keys()].find((key) => key.startsWith(TRASH_PREFIX) && key.endsWith(`/${relativePath}`));
}

describe("createStudioWorkflowShardedStorage", () => {
  let storage: ReturnType<typeof createStudioWorkflowShardedStorage>;

  beforeEach(() => {
    hoisted.files.clear();
    hoisted.projectHydrated = true;
    vi.clearAllMocks();
    installWindowBridge();
    storage = createStudioWorkflowShardedStorage("studio-workflow-store");
  });

  afterEach(() => {
    (globalThis as unknown as WindowWithBridge).window = undefined;
    for (const { key } of getPersistenceFailures()) clearPersistenceFailure(key);
  });

  it("setItem shards the envelope, writes manifest last, and getItem merges back losslessly", async () => {
    const value = buildPersistedValue();
    await storage.setItem("studio-workflow-store", value);

    const manifestRaw = hoisted.files.get("_p/proj-1/studio-workflow/manifest");
    expect(manifestRaw).toBeTruthy();
    const manifest = JSON.parse(manifestRaw!) as { shards: string[]; version: number };
    expect(manifest.version).toBe(10);
    expect(manifest.shards.some((name) => name.startsWith("chapters/chapter-001/novel-chapters-001-"))).toBe(true);
    expect(manifest.shards.some((name) => name.startsWith("chapters/chapter-002/novel-chapters-001-"))).toBe(true);
    expect(manifest.shards.some((name) => name.startsWith("chapters/chapter-001/storyboards-001-"))).toBe(true);
    expect(manifest.shards.some((name) => name.startsWith("chapters/chapter-002/storyboards-001-"))).toBe(true);
    expect(manifest.shards.some((name) => name.startsWith("core-"))).toBe(true);
    for (const shardName of manifest.shards) {
      expect(hoisted.files.get(`_p/proj-1/studio-workflow/${shardName.replace(/\.json$/, "")}`)).toBeTruthy();
    }

    const restored = await storage.getItem("studio-workflow-store");
    expect(restored).toBeTruthy();
    expect(JSON.parse(restored!)).toEqual(windowedExpectation(JSON.parse(value)));
  });

  it("renames the legacy single file to .bak-sharded-* after a successful shard write (保留不删)", async () => {
    const legacyKey = "_p/proj-1/studio-workflow-store";
    hoisted.files.set(legacyKey, buildPersistedValue());

    await storage.setItem("studio-workflow-store", buildPersistedValue());

    expect(hoisted.files.has(legacyKey)).toBe(false);
    // 08-18 起：分片化改名备份落 backups/store/（IPC 侧自动补 .json 后缀）
    const bakKeys = [...hoisted.files.keys()].filter(
      (key) => key.startsWith(`_p/proj-1/backups/store/studio-workflow-store.bak-sharded-`),
    );
    expect(bakKeys).toHaveLength(1);
    // bak 内容未被删除
    expect(hoisted.files.get(bakKeys[0]!)).toBeTruthy();
  });

  it("falls back to the legacy project file when no manifest exists (MA 无损升级)", async () => {
    const value = buildPersistedValue();
    hoisted.files.set("_p/proj-1/studio-workflow-store", value);

    const restored = await storage.getItem("studio-workflow-store");
    expect(restored).toBe(value);
  });

  it("falls back to the root-level legacy key when the project has no store", async () => {
    hoisted.files.set("studio-workflow-store", buildPersistedValue());
    const restored = await storage.getItem("studio-workflow-store");
    expect(restored).toBe(hoisted.files.get("studio-workflow-store"));
  });

  it("falls back to the legacy single file when a manifested shard goes missing (不半合并)", async () => {
    const legacyValue = buildPersistedValue();
    hoisted.files.set("_p/proj-1/studio-workflow-store", legacyValue);

    await storage.setItem("studio-workflow-store", buildPersistedValue());
    // 模拟分片损坏：删掉一片（保留 manifest 与 legacy 兜底不存在 → 再造一个 legacy）
    hoisted.files.set("_p/proj-1/studio-workflow-store", legacyValue);
    const manifest = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[] };
    hoisted.files.delete(`_p/proj-1/studio-workflow/${manifest.shards[0]!.replace(/\.json$/, "")}`);

    const restored = await storage.getItem("studio-workflow-store");
    expect(restored).toBe(legacyValue);
  });

  it("moves orphan shards from a previous generation into backups/store/shard-trash/ instead of deleting (1128 存盘事故)", async () => {
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    // 模拟上一代残留
    const orphanKey = "_p/proj-1/studio-workflow/chapters/chapter-001/storyboards-0000dead";
    const orphanContent = '{"state":{"storyboards":[{"id":"sb-dead"}]},"version":9}';
    hoisted.files.set(orphanKey, orphanContent);

    await storage.setItem("studio-workflow-store", buildPersistedValue());

    // 原位已让出；内容原样进了回收目录（保持分片目录内的相对路径）；没有删除调用
    expect(hoisted.files.has(orphanKey)).toBe(false);
    const recycled = trashedKeyFor("chapters/chapter-001/storyboards-0000dead");
    expect(recycled).toMatch(/^_p\/proj-1\/backups\/store\/shard-trash\/\d+\/chapters\/chapter-001\/storyboards-0000dead$/);
    expect(hoisted.files.get(recycled!)).toBe(orphanContent);
    expect(hoisted.removeItem).not.toHaveBeenCalledWith(orphanKey);
    const manifest = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[] };
    const lingering = [...hoisted.files.keys()].filter(
      (key) => key.startsWith("_p/proj-1/studio-workflow/")
        && key !== "_p/proj-1/studio-workflow/manifest"
        && key !== "_p/proj-1/studio-workflow/README.md"
        && !manifest.shards.some((name) => key.endsWith(name.replace(/\.json$/, ""))),
    );
    expect(lingering).toEqual([]);
  });

  it("真实换代：被新名顶替的上一代分片原样进回收目录（字节相同，可原样挪回）", async () => {
    const gen1 = buildPersistedValue();
    await storage.setItem("studio-workflow-store", gen1);
    const manifest1 = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[] };
    const oldShard = manifest1.shards.find((name) => name.startsWith("chapters/chapter-002/novel-chapters-"))!;
    const oldKey = `_p/proj-1/studio-workflow/${oldShard.replace(/\.json$/, "")}`;
    const oldContent = hoisted.files.get(oldKey)!;

    const gen2 = JSON.parse(gen1) as { state: { novelChapters: Array<{ id: string; sourceText?: string }> } };
    gen2.state.novelChapters[1]!.sourceText = "第二章正文已修订";
    await storage.setItem("studio-workflow-store", JSON.stringify(gen2));

    expect(hoisted.files.has(oldKey)).toBe(false);
    const recycled = trashedKeyFor(oldShard.replace(/\.json$/, ""));
    expect(recycled).toMatch(/^_p\/proj-1\/backups\/store\/shard-trash\/\d+\/chapters\/chapter-002\/novel-chapters-/);
    expect(hoisted.files.get(recycled!)).toBe(oldContent);
  });

  it("根层孤儿分片（core / materials / shared 桶的上一代）挪进回收目录，不删除", async () => {
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const orphanKey = "_p/proj-1/studio-workflow/core-0000dead";
    const orphanContent = '{"state":{"workflowConfig":{"gone":true}},"version":9}';
    hoisted.files.set(orphanKey, orphanContent);

    await storage.setItem("studio-workflow-store", buildPersistedValue());

    expect(hoisted.files.has(orphanKey)).toBe(false);
    const recycled = trashedKeyFor("core-0000dead");
    expect(recycled).toMatch(/^_p\/proj-1\/backups\/store\/shard-trash\/\d+\/core-0000dead$/);
    expect(hoisted.files.get(recycled!)).toBe(orphanContent);
  });

  it("清单里没有的章目录：分片逐个挪进回收目录，目录空了才移除（1127 事故形态：清单被外部换掉后，本机独有的章被整目录销毁）", async () => {
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const goneDir = "_p/proj-1/studio-workflow/chapters/chapter-gone";
    const novelBody = '{"state":{"novelChapters":[{"id":"chapter-gone"}]},"version":9}';
    const boardsBody = '{"state":{"storyboards":[{"id":"sb-gone"}]},"version":9}';
    hoisted.files.set(`${goneDir}/novel-chapters-001-aaaa1111`, novelBody);
    hoisted.files.set(`${goneDir}/storyboards-001-bbbb2222`, boardsBody);
    const bridge = (globalThis as unknown as WindowWithBridge).window!.fileStorage!;
    const removeDirSpy = vi.spyOn(bridge, "removeDir");

    await storage.setItem("studio-workflow-store", buildPersistedValue());

    const trashedNovel = trashedKeyFor("chapters/chapter-gone/novel-chapters-001-aaaa1111");
    const trashedBoards = trashedKeyFor("chapters/chapter-gone/storyboards-001-bbbb2222");
    expect(trashedNovel).toMatch(/^_p\/proj-1\/backups\/store\/shard-trash\/\d+\/chapters\/chapter-gone\/novel-chapters-001-aaaa1111$/);
    expect(hoisted.files.get(trashedNovel!)).toBe(novelBody);
    expect(hoisted.files.get(trashedBoards!)).toBe(boardsBody);
    // 一次保存的回收件落在同一个时间戳目录（原样挪回时按相对路径整体搬回）
    expect(trashedBoards!.slice(0, trashedBoards!.indexOf("/chapters/"))).toBe(trashedNovel!.slice(0, trashedNovel!.indexOf("/chapters/")));
    // 目录已空 → 从分片目录移除；没有删除分片的调用
    expect(removeDirSpy).toHaveBeenCalledWith(goneDir);
    expect(hoisted.removeItem).not.toHaveBeenCalled();
  });

  it("分片根下的非 chapters 目录：里面的分片挪进回收目录，不再整目录删除", async () => {
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const orphanKey = "_p/proj-1/studio-workflow/old-bucket/shared-001-cccc3333";
    hoisted.files.set(orphanKey, '{"state":{},"version":9}');

    await storage.setItem("studio-workflow-store", buildPersistedValue());

    expect(hoisted.files.has(orphanKey)).toBe(false);
    const recycled = trashedKeyFor("old-bucket/shared-001-cccc3333");
    expect(recycled).toMatch(/^_p\/proj-1\/backups\/store\/shard-trash\/\d+\/old-bucket\/shared-001-cccc3333$/);
    expect(hoisted.files.get(recycled!)).toBe('{"state":{},"version":9}');
  });

  it("改名失败：孤儿分片留在原位、不删除、记错误（下次保存再试）", async () => {
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const orphanKey = "_p/proj-1/studio-workflow/core-0000dead";
    const orphanContent = '{"state":{},"version":9}';
    hoisted.files.set(orphanKey, orphanContent);
    const bridge = (globalThis as unknown as WindowWithBridge).window!.fileStorage!;
    bridge.renameItem = async () => false;
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await storage.setItem("studio-workflow-store", buildPersistedValue());
      expect(errSpy).toHaveBeenCalledWith(expect.stringContaining(orphanKey));
    } finally {
      errSpy.mockRestore();
    }

    expect(hoisted.files.get(orphanKey)).toBe(orphanContent);
    expect(hoisted.removeItem).not.toHaveBeenCalledWith(orphanKey);
  });

  it("目录里有分片挪不动：挪得走的进回收目录，整个目录留在原位不移除", async () => {
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const goneDir = "_p/proj-1/studio-workflow/chapters/chapter-gone";
    const boardsBody = '{"state":{"storyboards":[{"id":"sb-gone"}]},"version":9}';
    hoisted.files.set(`${goneDir}/novel-chapters-001-aaaa1111`, '{"state":{"novelChapters":[{"id":"chapter-gone"}]},"version":9}');
    hoisted.files.set(`${goneDir}/storyboards-001-bbbb2222`, boardsBody);
    const bridge = (globalThis as unknown as WindowWithBridge).window!.fileStorage!;
    const renameItem = bridge.renameItem!;
    bridge.renameItem = async (fromKey, toKey) => (fromKey.endsWith("bbbb2222") ? false : renameItem(fromKey, toKey));
    const removeDirSpy = vi.spyOn(bridge, "removeDir");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await storage.setItem("studio-workflow-store", buildPersistedValue());
    } finally {
      errSpy.mockRestore();
    }

    expect(trashedKeyFor("chapters/chapter-gone/novel-chapters-001-aaaa1111")).toBeTruthy();
    expect(hoisted.files.get(`${goneDir}/storyboards-001-bbbb2222`)).toBe(boardsBody);
    expect(removeDirSpy).not.toHaveBeenCalled();
  });

  it("removeItem deletes shards, manifest, legacy project file, and the root key", async () => {
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    hoisted.files.set("_p/proj-1/studio-workflow-store", buildPersistedValue());
    hoisted.files.set("studio-workflow-store", buildPersistedValue());

    await storage.removeItem("studio-workflow-store");

    const remaining = [...hoisted.files.keys()].filter(
      (key) => key.includes("studio-workflow") && !key.endsWith("/README.md") && key !== "_p/proj-1/README.md",
    );
    // 分片、manifest、项目级/根级旧键全清；.bak-sharded-* 备份与 README 模板守护件按铁律保留
    expect(remaining.every((key) => key.includes(".bak-sharded-"))).toBe(true);
    expect(hoisted.files.has("_p/proj-1/studio-workflow-store")).toBe(false);
    expect(hoisted.files.has("studio-workflow-store")).toBe(false);
    expect(hoisted.files.has("_p/proj-1/studio-workflow/manifest")).toBe(false);
  });

  it("falls back to the legacy single-file write when the payload cannot be planned", async () => {
    await storage.setItem("studio-workflow-store", "not-json");
    expect(hoisted.files.get("_p/proj-1/studio-workflow-store")).toBe("not-json");
    expect(hoisted.files.has("_p/proj-1/studio-workflow/manifest")).toBe(false);
  });

  it("skips rewriting unchanged shards on subsequent saves (增量写)", async () => {
    const value = buildPersistedValue();
    await storage.setItem("studio-workflow-store", value);
    const writesAfterFirst = hoisted.setItem.mock.calls.length;

    // 完全相同的值再保存 → 零分片/manifest 写入（逐片名+内容比对全部命中）
    await storage.setItem("studio-workflow-store", value);
    expect(hoisted.setItem.mock.calls.length).toBe(writesAfterFirst);

    // 只改第 1 章正文 → 仅该章新分片 + manifest；其他分片零重写
    const changed = JSON.parse(value) as {
      state: { novelChapters: Array<{ id: string; sourceText: string }> };
    };
    changed.state.novelChapters[0]!.sourceText = "正文被编辑";
    const changedValue = JSON.stringify(changed);
    await storage.setItem("studio-workflow-store", changedValue);
    const newWrites = hoisted.setItem.mock.calls
      .slice(writesAfterFirst)
      .map(([key]) => key as string);
    expect(newWrites.some((key) => key.includes("chapters/chapter-001/novel-chapters-"))).toBe(true);
    expect(newWrites).toContain("_p/proj-1/studio-workflow/manifest");
    // 未变化域零写入
    expect(newWrites.some((key) => key.includes("storyboards-"))).toBe(false);
    expect(newWrites.some((key) => key.includes("chapters/chapter-002/novel-chapters-"))).toBe(false);
    expect(newWrites.some((key) => key.includes("core-"))).toBe(false);
    // 数据无损：读回等于本次保存值
    const restored = await storage.getItem("studio-workflow-store");
    expect(JSON.parse(restored!)).toEqual(windowedExpectation(JSON.parse(changedValue)));
  });

  it("writes and repairs both READMEs via the text channel (项目根全目录 + 分片目录)", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const rootTemplate = readFileSync(
      resolve(__dirname, "../../assets/docs/project/README.md"),
      "utf-8",
    );
    const shardTemplate = readFileSync(
      resolve(__dirname, "../../assets/docs/studio-workflow/README.md"),
      "utf-8",
    );

    const backupsTemplate = readFileSync(
      resolve(__dirname, "../../assets/docs/backups/README.md"),
      "utf-8",
    );
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    expect(hoisted.files.get("_p/proj-1/README.md")).toBe(rootTemplate);
    expect(hoisted.files.get("_p/proj-1/studio-workflow/README.md")).toBe(shardTemplate);
    expect(hoisted.files.get("_p/proj-1/backups/README.md")).toBe(backupsTemplate);

    // 篡改两者 → 下次保存自动修复
    hoisted.files.set("_p/proj-1/README.md", "被手改");
    hoisted.files.set("_p/proj-1/studio-workflow/README.md", "被手改");
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    expect(hoisted.files.get("_p/proj-1/README.md")).toBe(rootTemplate);
    expect(hoisted.files.get("_p/proj-1/studio-workflow/README.md")).toBe(shardTemplate);
    expect(hoisted.files.get("_p/proj-1/backups/README.md")).toBe(backupsTemplate);
  });

  it("README 模板数据地图：novel/ 行含 drama/ 剧本库与「唯一真源」正文口径（11-27 数据对齐）", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const rootTemplate = readFileSync(
      resolve(__dirname, "../../assets/docs/project/README.md"),
      "utf-8",
    );
    expect(rootTemplate).toContain("drama/");
    expect(rootTemplate).toContain("唯一真源");
  });

  it("CPU 增量：域复用生效 + 原地突变由周期全量自愈（fullSaveEvery）", async () => {
    const live: Record<string, unknown> = {
      novelChapters: [
        { id: "chapter-001", title: "第一章", sourceText: "正".repeat(100) },
        { id: "chapter-002", title: "第二章", sourceText: "文".repeat(100) },
      ],
      storyboards: [{ id: "sb-1", episodeId: "chapter-001", index: 1 }],
    };
    const incrementalStorage = createStudioWorkflowShardedStorage("studio-workflow-store", {
      getLiveState: () => live,
      fullSaveEvery: 3,
    });
    const value = () => JSON.stringify({ state: live, version: 10 });

    await incrementalStorage.setItem("studio-workflow-store", value());
    const chapterShard = [...hoisted.files.keys()].find((k) => k.includes("chapters/chapter-001/novel-chapters"))!;
    expect(hoisted.files.get(chapterShard)).toContain("第一章");

    // 原地突变（违反不可变约定）：引用没变 → 第 2 次保存仍复用旧分片（已知窗口）
    (live.novelChapters as Array<{ title: string }>)[0]!.title = "第一章被原地改";
    await incrementalStorage.setItem("studio-workflow-store", value());
    expect(hoisted.files.get([...hoisted.files.keys()].find((k) => k.includes("chapters/chapter-001/novel-chapters"))!)).not.toContain("第一章被原地改");

    // 第 3 次保存 = 周期全量自愈 → 内容纠正
    await incrementalStorage.setItem("studio-workflow-store", value());
    expect(hoisted.files.get([...hoisted.files.keys()].find((k) => k.includes("chapters/chapter-001/novel-chapters"))!)).toContain("第一章被原地改");
    // 读回无损
    const restored = await incrementalStorage.getItem("studio-workflow-store");
    expect(JSON.parse(restored!)).toEqual(windowedExpectation(JSON.parse(value())));
  });

  it("窗口化写：只含激活章的窗口保存保留归档章分片（归档抄录，不误删）", async () => {
    // 第一代：两章全量落盘
    const both = buildPersistedValue();
    await storage.setItem("studio-workflow-store", both);
    const manifest1 = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[]; chapterIndex?: unknown[] };
    expect(manifest1.shards.some((n) => n.startsWith("chapters/chapter-002/"))).toBe(true);

    // 第二代：窗口 state（只有 chapter-001 条目 + 两章轻索引，模拟切章后保存）
    const windowed = JSON.parse(both) as {
      state: {
        novelChapters: Array<Record<string, unknown>>;
        storyboards: Array<Record<string, unknown>>;
        activeChapterId?: string;
      };
    };
    windowed.state.activeChapterId = "chapter-001";
    windowed.state.novelChapters = windowed.state.novelChapters.map((c) => (
      c.id === "chapter-001" ? c : { id: c.id, title: c.title }
    ));
    windowed.state.storyboards = windowed.state.storyboards.filter((sb) => sb.episodeId === "chapter-001");
    await storage.setItem("studio-workflow-store", JSON.stringify(windowed));

    const manifest2 = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as {
      shards: string[]; chapterIndex?: Array<{ id: string }>; activeChapterId?: string;
    };
    // 归档章分片名保留
    expect(manifest2.shards.some((n) => n.startsWith("chapters/chapter-002/"))).toBe(true);
    // 文件仍在磁盘（孤儿清理未删）
    const kept = [...hoisted.files.keys()].some((k) => k.startsWith("_p/proj-1/studio-workflow/chapters/chapter-002/"));
    expect(kept).toBe(true);
    // 索引=两章全量视图 + 激活章
    expect(manifest2.chapterIndex?.map((e) => e.id).sort()).toEqual(["chapter-001", "chapter-002"]);
    expect(manifest2.activeChapterId).toBe("chapter-001");
    // 窗口读回：章 2 为轻索引（无正文）、章 1 全文在
    const restored = await storage.getItem("studio-workflow-store");
    const parsed = JSON.parse(restored!) as { state: { novelChapters: Array<Record<string, unknown>>; activeChapterId: string } };
    expect(parsed.state.activeChapterId).toBe("chapter-001");
    const ch1 = parsed.state.novelChapters.find((c) => c.id === "chapter-001")!;
    const ch2 = parsed.state.novelChapters.find((c) => c.id === "chapter-002")!;
    expect(typeof ch1.sourceText).toBe("string");
    expect("sourceText" in ch2).toBe(false);
  });

  it("激活章窗口为空时保存:盘上激活章分片名保留(10-20 ch1 整目录回收事件回归)", async () => {
    // 第一代:两章全量落盘,激活章=chapter-001 带全量
    const both = buildPersistedValue();
    await storage.setItem("studio-workflow-store", both);
    const manifest1 = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[] };
    expect(manifest1.shards.some((n) => n.startsWith("chapters/chapter-001/"))).toBe(true);

    // 第二代:事故形态——activeChapterId 仍指 chapter-001,但内存窗口为空(该章
    // 无任何条目:切章装载竞态/CDP 直写/水合窗口期),novelChapters 全轻索引
    const hollow = JSON.parse(both) as {
      state: {
        novelChapters: Array<Record<string, unknown>>;
        storyboards: Array<Record<string, unknown>>;
        activeChapterId?: string;
      };
    };
    hollow.state.activeChapterId = "chapter-001";
    hollow.state.novelChapters = hollow.state.novelChapters.map((c) => ({ id: c.id, title: c.title }));
    hollow.state.storyboards = [];
    await storage.setItem("studio-workflow-store", JSON.stringify(hollow));

    // 期望:manifest 仍列 chapter-001 盘上分片名(缺则保留守卫),文件未被回收;
    // 读回自愈——激活章全文从盘上分片回归窗口
    const manifest2 = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[] };
    expect(manifest2.shards.some((n) => n.startsWith("chapters/chapter-001/"))).toBe(true);
    const ch1Files = [...hoisted.files.keys()].filter((k) => k.startsWith("_p/proj-1/studio-workflow/chapters/chapter-001/"));
    expect(ch1Files.length).toBeGreaterThan(0);
    const restored = await storage.getItem("studio-workflow-store");
    const parsed = JSON.parse(restored!) as { state: { novelChapters: Array<Record<string, unknown>> } };
    const ch1 = parsed.state.novelChapters.find((c) => c.id === "chapter-001")!;
    expect(typeof ch1.sourceText).toBe("string");
  });

  it("激活章窗口半空(仅部分域在内存)时保存:未重规划域的盘上分片名保留(08:54 二阶实杀形态)", async () => {    // 第一代:ch1 落盘 novel-chapters + storyboards 两域
    const both = buildPersistedValue();
    await storage.setItem("studio-workflow-store", both);

    // 第二代:竞态窗口形态——ch1 的正文在(novel-chapters 域会重规划),但
    // storyboards 已被窗口交换清空(plan 不会产出 ch1 storyboards 分片)
    const halfHollow = JSON.parse(both) as {
      state: {
        novelChapters: Array<Record<string, unknown>>;
        storyboards: Array<Record<string, unknown>>;
        activeChapterId?: string;
      };
    };
    halfHollow.state.activeChapterId = "chapter-001";
    halfHollow.state.novelChapters = halfHollow.state.novelChapters.map((c) => (
      c.id === "chapter-001" ? c : { id: c.id, title: c.title }
    ));
    halfHollow.state.storyboards = halfHollow.state.storyboards.filter((sb) => sb.episodeId !== "chapter-001");
    await storage.setItem("studio-workflow-store", JSON.stringify(halfHollow));

    // 期望(域粒度守卫):ch1 的 novel-chapters 新名在(plan 重规划),且
    // storyboards 旧名仍被携带(未被按章粗粒度跳过)→ 文件存活、读回自愈
    const manifest2 = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[] };
    const ch1Shards = manifest2.shards.filter((n) => n.startsWith("chapters/chapter-001/"));
    expect(ch1Shards.some((n) => n.includes("/novel-chapters-"))).toBe(true);
    expect(ch1Shards.some((n) => n.includes("/storyboards-"))).toBe(true);
    const sbFile = [...hoisted.files.keys()].find((k) => k.startsWith("_p/proj-1/studio-workflow/chapters/chapter-001/storyboards-"));
    expect(sbFile).toBeTruthy();
    const restored = await storage.getItem("studio-workflow-store");
    const parsed = JSON.parse(restored!) as { state: { storyboards: Array<{ id: string; episodeId: string }> } };
    expect(parsed.state.storyboards.some((sb) => sb.id === "sb-1" && sb.episodeId === "chapter-001")).toBe(true);
  });

  it("同章正文分片不再累积：非激活章正文域重规划后旧分片名让位（清单只留新名）", async () => {
    // 第一代：两章全量落盘 → chapter-002 的旧正文分片名进 manifest
    const gen1 = buildPersistedValue();
    await storage.setItem("studio-workflow-store", gen1);
    const manifest1 = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[] };
    const oldShard = manifest1.shards.find((n) => n.startsWith("chapters/chapter-002/novel-chapters-"));
    expect(oldShard).toBeTruthy();

    // 第二代：chapter-002 仍是内存完整章（带正文）但正文已改 → plan 产出新名；
    // activeChapterId 仍指 chapter-001（非激活章带完整正文=导入后未切章形态）
    const gen2 = JSON.parse(gen1) as {
      state: {
        novelChapters: Array<{ id: string; sourceText?: string }>;
        activeChapterId?: string;
      };
    };
    gen2.state.novelChapters[1]!.sourceText = "第二章正文已修订";
    gen2.state.activeChapterId = "chapter-001";
    await storage.setItem("studio-workflow-store", JSON.stringify(gen2));

    // 旧名不再抄录：该章正文分片在清单里只有新名（11-27 同章正文分片不累积）
    const manifest2 = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[] };
    const ch2NovelShards = manifest2.shards.filter((n) => n.startsWith("chapters/chapter-002/novel-chapters-"));
    expect(ch2NovelShards).toHaveLength(1);
    expect(ch2NovelShards[0]).not.toBe(oldShard);
  });

  it("agent-work-data 域旧名仍抄录：非激活章该域重规划不让位（现行行为回归锚）", async () => {
    // 第一代：两章全量 + agentWorkData 每章两条 → chapter-002 旧 agent-work-data 分片名
    const gen1 = JSON.parse(buildPersistedValue()) as {
      state: {
        novelChapters: Array<Record<string, unknown>>;
        agentWorkData?: Array<Record<string, unknown>>;
        activeChapterId?: string;
      };
    };
    gen1.state.agentWorkData = [
      { id: "awd-1", episodeId: "chapter-001", eventSummary: "第一章事件旧" },
      { id: "awd-2", episodeId: "chapter-002", eventSummary: "第二章事件旧-甲" },
      { id: "awd-3", episodeId: "chapter-002", eventSummary: "第二章事件旧-乙" },
    ];
    gen1.state.activeChapterId = "chapter-001";
    await storage.setItem("studio-workflow-store", JSON.stringify(gen1));
    const manifest1 = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[] };
    const oldAwd = manifest1.shards.find((n) => n.startsWith("chapters/chapter-002/agent-work-data-"));
    expect(oldAwd).toBeTruthy();

    // 第二代：chapter-002 轻索引（正文域正常窗口化），其 agentWorkData 只有 1 条
    // 新数据（saveAgentWorkData 只写该章形态）→ plan 重规划该域产出新名
    const gen2 = JSON.parse(JSON.stringify(gen1)) as typeof gen1;
    gen2.state.novelChapters = gen2.state.novelChapters.map((c) => (
      (c as { id?: string }).id === "chapter-001" ? c : { id: (c as { id?: string }).id, title: (c as { title?: unknown }).title }
    ));
    gen2.state.agentWorkData = [{ id: "awd-2", episodeId: "chapter-002", eventSummary: "第二章事件新" }];
    await storage.setItem("studio-workflow-store", JSON.stringify(gen2));

    // 旧名仍在清单：agent-work-data 域不让位——否则该章其余条目（awd-3）随旧分片
    // 被孤儿清理整域删除（design §1.4 单向门）
    const manifest2 = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[] };
    expect(manifest2.shards).toContain(oldAwd!);
  });

  it("空态覆写守卫：读链损坏（分片缺失）后的空工作区保存被拒；健康重置放行", async () => {
    const emptyValue = JSON.stringify({ state: { novelChapters: [], storyboards: [], mediaTasks: [] }, version: 10 });
    // 健康读链上的合法重置：空工作区保存放行（resetStudioWorkflow 流程）
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    await storage.setItem("studio-workflow-store", emptyValue);

    // 损坏场景：重新铺数据 → 删除一片 → getItem 回退（hydrationDamaged 置位）→ 空保存被拒
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const manifest = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[] };
    hoisted.files.delete(`_p/proj-1/studio-workflow/${manifest.shards[0]!.replace(/\.json$/, "")}`);
    await storage.getItem("studio-workflow-store");
    await storage.setItem("studio-workflow-store", emptyValue);
    expect(hoisted.files.has("_p/proj-1/studio-workflow/manifest")).toBe(true);
  });

  it("10-20 悬空引用韧性:激活章有死片名时部分态水合(章列表+存活域在),空保存仍被拒", async () => {
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const manifest = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[]; activeChapterId?: string };
    // 杀掉激活章的一个分片文件,manifest 名悬空(10-20 ch2 事件形态)
    const activeId = manifest.activeChapterId ?? "chapter-001";
    const victim = manifest.shards.find((n) => n.startsWith(`chapters/${activeId}/`))!;
    hoisted.files.delete(`_p/proj-1/studio-workflow/${victim.replace(/\.json$/, "")}`);
    // 旧例:getItem 抛→回退旧单文件(null)→空水合;新例:跳片部分态水合
    const restored = await storage.getItem("studio-workflow-store");
    expect(restored).toBeTruthy();
    const parsed = JSON.parse(restored!) as {
      state: { novelChapters: Array<Record<string, unknown>>; activeChapterId: string; storyboards?: unknown[] };
    };
    // 章列表(chapterIndex)与激活章标记仍在=页面不白屏
    expect(parsed.state.novelChapters.length).toBe(2);
    expect(parsed.state.activeChapterId).toBe(activeId);
    // 部分态水合仍视作损坏:空工作区覆写被拒(manifest 保住)
    await storage.setItem("studio-workflow-store", JSON.stringify({ state: { novelChapters: [], storyboards: [], mediaTasks: [] }, version: 10 }));
    expect(hoisted.files.has("_p/proj-1/studio-workflow/manifest")).toBe(true);
  });

  it("reads an empty-state manifest (zero shards) as an empty envelope", async () => {
    hoisted.files.set(
      "_p/proj-1/studio-workflow/manifest",
      JSON.stringify({ layout: "studio-workflow-shards-v1", version: 10, shards: [] }),
    );
    const restored = await storage.getItem("studio-workflow-store");
    expect(JSON.parse(restored!)).toEqual({ state: {}, version: 10 });
  });

  it("isHydrated 守卫：水合未完成(isHydrated=false)时对非空磁盘分片库的保存被拒（T4 启动/切项目竞态）", async () => {
    // 铺非空分片库（正常实例，视为已水合）
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const manifestBefore = hoisted.files.get("_p/proj-1/studio-workflow/manifest");

    // 水合窗口内的盲保存（空态+误建 free 图形态）→ 拒写
    const racing = createStudioWorkflowShardedStorage("studio-workflow-store", {
      isHydrated: () => false,
    });
    const racingValue = JSON.stringify({
      state: {
        novelChapters: [],
        storyboards: [],
        mediaTasks: [],
        imageWorkflows: [{ id: "wf-free-1", target: { kind: "free" }, nodes: [], edges: [] }],
      },
      version: 10,
    });
    await racing.setItem("studio-workflow-store", racingValue);
    expect(hoisted.files.get("_p/proj-1/studio-workflow/manifest")).toBe(manifestBefore);

    // 水合完成后同一保存放行（守卫只拦窗口期）
    const settled = createStudioWorkflowShardedStorage("studio-workflow-store", {
      isHydrated: () => true,
    });
    await settled.setItem("studio-workflow-store", racingValue);
    const manifestAfter = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as {
      shards: string[];
    };
    expect(manifestAfter.shards.some((name) => name.startsWith("image-workflows"))).toBe(true);
  });

  it("isHydrated 守卫：磁盘为空（无 manifest）时未水合保存不拦——首装/新项目正常落盘", async () => {
    const fresh = createStudioWorkflowShardedStorage("studio-workflow-store", {
      isHydrated: () => false,
    });
    await fresh.setItem("studio-workflow-store", buildPersistedValue());
    expect(hoisted.files.has("_p/proj-1/studio-workflow/manifest")).toBe(true);
  });

  it("onHydrationSaveDropped 通知：守卫拒写时每次必回调（studio-store 据此布防水合后补存），磁盘为空不通知", async () => {
    // 铺非空分片库
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const manifestBefore = hoisted.files.get("_p/proj-1/studio-workflow/manifest");

    const dropped = vi.fn();
    const racing = createStudioWorkflowShardedStorage("studio-workflow-store", {
      isHydrated: () => false,
      onHydrationSaveDropped: dropped,
    });
    const racingValue = JSON.stringify({
      state: { novelChapters: [], storyboards: [], mediaTasks: [] },
      version: 10,
    });
    // 两次窗口期保存 → 两次拒写、两次通知（每次必通知；去重职责在 store 布防侧）
    await racing.setItem("studio-workflow-store", racingValue);
    await racing.setItem("studio-workflow-store", racingValue);
    expect(hoisted.files.get("_p/proj-1/studio-workflow/manifest")).toBe(manifestBefore);
    expect(dropped).toHaveBeenCalledTimes(2);

    // 磁盘为空（新项目）不拒写 → 不通知
    hoisted.files.clear();
    const freshDropped = vi.fn();
    const fresh = createStudioWorkflowShardedStorage("studio-workflow-store", {
      isHydrated: () => false,
      onHydrationSaveDropped: freshDropped,
    });
    await fresh.setItem("studio-workflow-store", buildPersistedValue());
    expect(hoisted.files.has("_p/proj-1/studio-workflow/manifest")).toBe(true);
    expect(freshDropped).not.toHaveBeenCalled();
  });

  it("getItem 兜底：桥全面 reject 时返回 null 不抛（hasHydrated 不卡死恒拒），损坏位生效后续空工作区保存仍被拒", async () => {
    // 铺非空分片库
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const manifestBefore = hoisted.files.get("_p/proj-1/studio-workflow/manifest");

    // 读链全面 reject（模拟 IPC 桥故障）——旧例此处 getItem reject → zustand 5
    // catch 路径不置位 hasHydrated → 水合守卫恒拒整会话保存
    const originalGetItem = hoisted.getItem.getMockImplementation()!;
    hoisted.getItem.mockImplementation(async () => {
      throw new Error("bridge reject");
    });
    await expect(storage.getItem("studio-workflow-store")).resolves.toBeNull();
    hoisted.getItem.mockImplementation(originalGetItem);

    // 损坏位已置：空工作区保存被空态守卫拒，旧分片库保命
    await storage.setItem("studio-workflow-store", JSON.stringify({
      state: { novelChapters: [], storyboards: [], mediaTasks: [] },
      version: 10,
    }));
    expect(hoisted.files.get("_p/proj-1/studio-workflow/manifest")).toBe(manifestBefore);
  });

  it("getItem 超时护栏：project-store 恒未水合时 10s 后照常返回不挂死（防 hasHydrated 卡死=整会话保存恒拒）", async () => {
    const value = buildPersistedValue();
    await storage.setItem("studio-workflow-store", value);

    hoisted.projectHydrated = false;
    vi.useFakeTimers();
    try {
      const pending = storage.getItem("studio-workflow-store");
      await vi.advanceTimersByTimeAsync(10_000);
      const restored = await pending;
      expect(JSON.parse(restored!)).toEqual(windowedExpectation(JSON.parse(value)));
    } finally {
      vi.useRealTimers();
      hoisted.projectHydrated = true;
    }
  });

  it("分片读取不完整时，非空编辑也不能覆盖旧清单", async () => {
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const key = "_p/proj-1/studio-workflow/manifest";
    const before = hoisted.files.get(key)!;
    const manifest = JSON.parse(before) as { shards: string[] };
    hoisted.files.delete(`_p/proj-1/studio-workflow/${manifest.shards[0]!.replace(/\.json$/, "")}`);
    await storage.getItem("studio-workflow-store");

    hoisted.setItem.mockClear();
    await storage.setItem("studio-workflow-store", JSON.stringify({
      state: { imageWorkflows: [{ id: "wf-sb-1", target: { kind: "storyboard", id: "sb-1" }, nodes: [], edges: [] }] },
      version: 10,
    }));

    expect(hoisted.setItem).not.toHaveBeenCalled();
    expect(hoisted.files.get(key)).toBe(before);
    expect(getPersistenceFailures()).toContainEqual(expect.objectContaining({ operation: "read" }));
  });

  // 0102 R8:读不完整的上报带原因——横幅的建议句让人「按上面各条写的原因排除」,这一类不能没有原因;上报键 read:<前缀> 不变。
  const DAMAGE_KEY = "read:_p/proj-1/studio-workflow";
  const damageMessage = (reason: string) => `工作流存盘读取不完整，已阻止覆盖。（原因：${reason}）`;
  const readFailures = () => getPersistenceFailures().filter((entry) => entry.key === DAMAGE_KEY);
  /** 这几条路上适配器会往控制台打错;只留断言要的那一行,别的不看。 */
  const quiet = (level: "error" | "warn") => vi.spyOn(console, level).mockImplementation(() => undefined);

  it("主进程窗口读抛错：上报带底层原因，错照原样抛回，之后的保存照旧丢弃", async () => {
    const reason = "Error invoking remote method 'file-storage-read-studio-workflow-window': Error: Read requires canonical path segments, without alias: /tmp → /private/tmp";
    const bridge = (globalThis as unknown as WindowWithBridge).window!.fileStorage as FileStorageBridgeForTest & {
      readStudioWorkflowWindow?: (request: unknown) => Promise<unknown>;
    };
    bridge.readStudioWorkflowWindow = async () => { throw new Error(reason); };
    await expect(storage.getItem("studio-workflow-store")).rejects.toThrow(reason);
    expect(readFailures()).toEqual([{ key: DAMAGE_KEY, operation: "read", message: damageMessage(reason) }]);
    hoisted.setItem.mockClear();
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    expect(hoisted.setItem).not.toHaveBeenCalled();
  });

  it("清单读不出来：上报带底层原因", async () => {
    hoisted.getItem.mockRejectedValueOnce(new Error("temporary manifest read failure"));
    await expect(storage.getItem("studio-workflow-store")).resolves.toBeNull();
    expect(readFailures()).toEqual([{ key: DAMAGE_KEY, operation: "read", message: damageMessage("temporary manifest read failure") }]);
  });

  it("旧单文件也读不出来：上报带底层原因，按空工作区预览", async () => {
    const read = hoisted.getItem.getMockImplementation()!;
    hoisted.getItem.mockImplementation(async (key: string) => {
      if (key === "_p/proj-1/studio-workflow-store") throw new Error("legacy snapshot unreadable: EACCES");
      return null;
    });
    const error = quiet("error");
    try {
      await expect(storage.getItem("studio-workflow-store")).resolves.toBeNull();
      expect(readFailures()).toEqual([{ key: DAMAGE_KEY, operation: "read", message: damageMessage("legacy snapshot unreadable: EACCES") }]);
    } finally {
      error.mockRestore();
      hoisted.getItem.mockImplementation(read);
    }
  });

  it("分片缺失：没有单一的错，上报说明是清单里的一部分分片读不到", async () => {
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const manifest = JSON.parse(hoisted.files.get("_p/proj-1/studio-workflow/manifest")!) as { shards: string[] };
    hoisted.files.delete(`_p/proj-1/studio-workflow/${manifest.shards[0]!.replace(/\.json$/, "")}`);
    const warn = quiet("warn");
    try {
      await storage.getItem("studio-workflow-store");
      expect(readFailures()).toEqual([{ key: DAMAGE_KEY, operation: "read", message: damageMessage("清单里列出的分片有一部分读不到") }]);
    } finally {
      warn.mockRestore();
    }
  });

  it("一个项目的分片损坏不会阻塞另一个项目保存", async () => {
    const firstKey = "_p/proj-1/studio-workflow/manifest";
    const secondKey = "_p/proj-2/studio-workflow/manifest";
    const initial = buildPersistedValue();
    await storage.setItem("studio-workflow-store", initial);
    const before = hoisted.files.get(firstKey)!;
    const { shards } = JSON.parse(before) as { shards: string[] };
    hoisted.files.delete(`_p/proj-1/studio-workflow/${shards[0]!.replace(/\.json$/, "")}`);
    await storage.getItem("studio-workflow-store");

    const second = JSON.parse(initial);
    second.state.activeProjectId = "proj-2";
    await storage.setItem("studio-workflow-store", JSON.stringify(second));

    expect(hoisted.files.get(firstKey)).toBe(before);
    expect(hoisted.files.has(secondKey)).toBe(true);
  });

  it("无清单项目恢复读取后可以再次保存", async () => {
    hoisted.getItem.mockRejectedValueOnce(new Error("temporary manifest read failure"));
    await expect(storage.getItem("studio-workflow-store")).resolves.toBeNull();
    expect(getPersistenceFailures()).toHaveLength(1);
    await expect(storage.getItem("studio-workflow-store")).resolves.toBeNull();
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    expect(hoisted.files.has("_p/proj-1/studio-workflow/manifest")).toBe(true);
    expect(getPersistenceFailures()).toHaveLength(0);
  });

  it("清单发布失败后只报告整次保存失败，不能重试单个清单", async () => {
    const key = "_p/proj-1/studio-workflow/manifest";
    const initial = buildPersistedValue();
    await storage.setItem("studio-workflow-store", initial);
    const before = hoisted.files.get(key);
    const write = hoisted.setItem.getMockImplementation()!;
    hoisted.setItem.mockImplementation(async (name, value) => {
      if (name === key) throw new Error("manifest write failed");
      return write(name, value);
    });
    try {
      await expect(storage.setItem("studio-workflow-store", initial.replace("镜头一", "编辑后的镜头")))
        .rejects.toThrow("manifest write failed");
      expect(hoisted.files.get(key)).toBe(before);
      expect(getPersistenceFailures()).toEqual([
        expect.objectContaining({ key: `write:${key}`, operation: "write" }),
      ]);
      expect(getPersistenceFailures()[0]?.retry).toBeUndefined();
    } finally {
      hoisted.setItem.mockImplementation(write);
    }
    await storage.setItem("studio-workflow-store", initial);
    expect(hoisted.files.get(key)).toBe(before);
    expect(getPersistenceFailures()).toHaveLength(0);
  });

  it("旧清单读取失败时不发布新一代，未编辑章节仍可重新读取", async () => {
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const key = "_p/proj-1/studio-workflow/manifest";
    const before = hoisted.files.get(key)!;
    const writer = createStudioWorkflowShardedStorage("studio-workflow-store");
    const current = await writer.getItem("studio-workflow-store");
    const read = hoisted.getItem.getMockImplementation()!;
    hoisted.getItem.mockImplementation(async (name) => {
      if (name === key) throw new Error("manifest unavailable");
      return read(name);
    });
    hoisted.setItem.mockClear();
    try {
      await expect(writer.setItem("studio-workflow-store", current!)).rejects.toThrow("manifest unavailable");
      expect(hoisted.setItem).not.toHaveBeenCalled();
      expect(hoisted.files.get(key)).toBe(before);
    } finally {
      hoisted.getItem.mockImplementation(read);
    }
    const manifest = JSON.parse(before);
    hoisted.files.set(key, JSON.stringify({ ...manifest, activeChapterId: "chapter-002" }));
    const reopened = await writer.getItem("studio-workflow-store");
    expect(JSON.parse(reopened!).state.storyboards).toContainEqual(expect.objectContaining({ id: "sb-2" }));
  });

  // P3(10-15 livefire18)写侧压实(A 清存量):章归属数组域按条目 id 去重 keep-last
  // (追加语义「后者新」),借既有每-50-保存强制全量自愈(fullSaveEvery=3 加速)把
  // 切章泵入的存量重复行压回唯一——全程 App 自身持久化管线,零外部触碰 store。
  it("P3 写侧压实:章归属数组域重复 id 借周期全量自愈压回唯一(keep-last)", async () => {
    const live: Record<string, unknown> = {
      novelChapters: [{ id: "chapter-001", title: "第一章", sourceText: "正".repeat(100) }],
      // videoCandidates 病灶形态:trackId 悬空 → 恒落根层 shared 桶,切章泵入 ×N
      videoCandidates: [
        { id: "vc-1", trackId: "", createdAt: 1 },
        { id: "vc-1", trackId: "", createdAt: 1 },
        { id: "vc-1", trackId: "", createdAt: 1 },
        { id: "vc-2", trackId: "", createdAt: 2 },
      ],
      // 章归属域重复:同 id 三份,keep-last=保末位(后者新)
      storyboards: [
        { id: "sb-1", episodeId: "chapter-001", index: 1, prompt: "旧版" },
        { id: "sb-1", episodeId: "chapter-001", index: 1, prompt: "旧版" },
        { id: "sb-1", episodeId: "chapter-001", index: 1, prompt: "新版" },
      ],
    };
    const compacting = createStudioWorkflowShardedStorage("studio-workflow-store", {
      getLiveState: () => live,
      fullSaveEvery: 3,
    });
    const value = () => JSON.stringify({ state: live, version: 10 });

    await compacting.setItem("studio-workflow-store", value());
    await compacting.setItem("studio-workflow-store", value());
    await compacting.setItem("studio-workflow-store", value()); // 第 3 次=周期全量自愈

    const restored = await compacting.getItem("studio-workflow-store");
    const state = (JSON.parse(restored!) as { state: Record<string, unknown> }).state;
    expect((state.storyboards as Array<{ id: string }>).map((item) => item.id)).toEqual(["sb-1"]);
    expect((state.storyboards as Array<{ prompt: string }>)[0]!.prompt).toBe("新版");
    expect((state.videoCandidates as Array<{ id: string }>).map((item) => item.id)).toEqual(["vc-1", "vc-2"]);
  });

  it("D41 项目写锁:他例新鲜持锁→拒写留痕(分片/manifest 不动);无桥→放行旧行为", async () => {
    // 隔离前置:清残留桥+复位模块锁(前序测试可能装桥/持锁)
    delete (window as unknown as { projectFiles?: unknown }).projectFiles;
    await __resetModuleStorageWriteLockForTests();

    // 无桥环境:锁 fail-open,写正常落盘
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    expect(hoisted.files.has("_p/proj-1/studio-workflow/manifest")).toBe(true);

    // 装对象签名桥并预置他例新鲜锁:写被拒,manifest 内容不动
    const lockKey = "store/.storage-write-lock.json";
    const projBridge = {
      readText: async ({ relativePath }: { projectId: string; relativePath: string }) =>
        relativePath === lockKey
          ? { success: true, text: JSON.stringify({ id: "other-app-instance", ts: Date.now() }) }
          : null,
      writeBinary: async () => ({ success: true }),
      deleteFile: async () => ({ success: true }),
    };
    (window as unknown as { projectFiles?: unknown }).projectFiles = projBridge;
    try {
      const manifestBefore = hoisted.files.get("_p/proj-1/studio-workflow/manifest");
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      await storage.setItem("studio-workflow-store", buildPersistedValue());
      expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("拒写"));
      expect(hoisted.files.get("_p/proj-1/studio-workflow/manifest")).toBe(manifestBefore);
      errSpy.mockRestore();
    } finally {
      delete (window as unknown as { projectFiles?: unknown }).projectFiles;
      await __resetModuleStorageWriteLockForTests();
    }
  });

  it("1114 章序修复：盘上 manifest.chapterIndex 乱序 → 水合按章号数值升序（激活章全量对象落位正确）", async () => {
    // 复刻用户实盘形态：chapterIndex 物理数组序已乱（历史保存链恒抄内存序自固化）
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const manifestKey = "_p/proj-1/studio-workflow/manifest";
    const manifest = JSON.parse(hoisted.files.get(manifestKey)!) as {
      shards: string[];
      chapterIndex?: Array<Record<string, unknown>>;
    };
    // 真实数据形态：条目带数值 index（截图实测乱序样本 1,800,3815,404,193,99,6,500,97）
    manifest.chapterIndex = [1, 800, 3815, 404, 193, 99, 6, 500, 97].map((n) => ({
      id: `chapter-${String(n).padStart(3, "0")}`,
      index: n,
      title: `第${n}章`,
    }));
    hoisted.files.set(manifestKey, JSON.stringify(manifest));

    const restored = await storage.getItem("studio-workflow-store");
    const parsed = JSON.parse(restored!) as {
      state: { novelChapters: Array<{ id: string; index?: number; sourceText?: string }> };
    };
    expect(parsed.state.novelChapters.map((c) => c.id)).toEqual([
      "chapter-001", "chapter-006", "chapter-097", "chapter-099", "chapter-193",
      "chapter-404", "chapter-500", "chapter-800", "chapter-3815",
    ]);
    // 激活章（chapter-001）从分片找回全量对象并落位第一，其余为轻索引项
    expect(parsed.state.novelChapters[0]).toMatchObject({ id: "chapter-001" });
    expect(typeof parsed.state.novelChapters[0]!.sourceText).toBe("string");
    expect(parsed.state.novelChapters[1]!.sourceText).toBeUndefined();
  });

  it("1114 章序修复：条目缺 index 时按 id 数字回退，无数字条目稳定排尾", async () => {
    await storage.setItem("studio-workflow-store", buildPersistedValue());
    const manifestKey = "_p/proj-1/studio-workflow/manifest";
    const manifest = JSON.parse(hoisted.files.get(manifestKey)!) as {
      shards: string[];
      chapterIndex?: Array<Record<string, unknown>>;
    };
    manifest.chapterIndex = [
      { id: "chapter-500" },
      { id: "chapter-006" },
      { id: "chapter-无数字-a" },
      { id: "chapter-001" },
      { id: "chapter-无数字-b" },
    ];
    hoisted.files.set(manifestKey, JSON.stringify(manifest));

    const restored = await storage.getItem("studio-workflow-store");
    const parsed = JSON.parse(restored!) as { state: { novelChapters: Array<{ id: string }> } };
    expect(parsed.state.novelChapters.map((c) => c.id)).toEqual([
      "chapter-001", "chapter-006", "chapter-500", "chapter-无数字-a", "chapter-无数字-b",
    ]);
  });
});
