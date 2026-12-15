// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createJSONStorage } from "zustand/middleware";

const io = vi.hoisted(() => {
  const files = new Map<string, string>();
  return {
    files,
    read: vi.fn(async (key: string) => files.get(key) ?? null),
    write: vi.fn(async (key: string, value: string) => { files.set(key, value); return true; }),
  };
});

vi.mock("@/lib/storage/indexed-db-storage", () => {
  const storage = { getItem: io.read, setItem: io.write, removeItem: vi.fn(async () => undefined) };
  return {
    fileStorage: storage,
    indexedDBStorage: storage,
    writeFileStorageItem: io.write,
    migrateFromLocalStorage: vi.fn(async () => undefined),
  };
});
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({
      activeProjectId: "proj-a",
      activeProject: { id: "proj-a", name: "测试项目" },
      projects: [{ id: "proj-a" }],
    }),
    persist: { hasHydrated: () => true, onFinishHydration: () => () => undefined },
  },
}));
vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: { getState: () => ({ resourceSharing: {} }) },
}));

import { useStudioStore } from "./studio-store";
import { serializeStudioRescueSnapshot } from "./studio-store-rescue";
import { STUDIO_WORKFLOW_PERSIST_VERSION } from "./studio-store-persistence";

const originalOptions = useStudioStore.persist.getOptions();

beforeEach(() => {
  useStudioStore.setState(useStudioStore.getInitialState(), true);
  io.files.clear();
  io.read.mockClear();
  io.write.mockClear();
});

afterEach(() => {
  useStudioStore.persist.setOptions(originalOptions);
});

describe("serializeStudioRescueSnapshot (B 1215 救援文件)", () => {
  it("writes the exact envelope the persist middleware writes on a real save", () => {
    const written: string[] = [];
    useStudioStore.persist.setOptions({
      ...originalOptions,
      storage: createJSONStorage<unknown>(() => ({
        getItem: async () => null,
        setItem: async (_key: string, value: string) => { written.push(value); },
        removeItem: async () => undefined,
      })),
    });
    useStudioStore.setState({
      activeChapterId: "chapter-001",
      sourceBible: "救援正文",
      materials: [{ id: "material-1", name: "素材", kind: "image", localPath: "/fixture/a.png", sourceName: "a.png", size: 1, importedAt: 1 }],
      novelChapters: [{ id: "chapter-001", index: 1, title: "第一章", sourceText: "正文", importedAt: 1 }],
      chapterSwitchLoading: true,
      workflowConfig: { episodeDurationMin: 3, workflowStage: "script" } as never,
    });
    expect(written).toHaveLength(1);
    // 逐字节同构:文件名/键序/去字段都照同一 partialize 与 version。
    expect(serializeStudioRescueSnapshot()).toBe(written[0]);
  });

  it("drops chapterSwitchLoading and workflowStage, keeps the rest of the persisted state", () => {
    useStudioStore.setState({
      activeChapterId: "chapter-001",
      sourceBible: "救援正文",
      chapterSwitchLoading: true,
      workflowConfig: { episodeDurationMin: 3, workflowStage: "script" } as never,
    });
    const parsed = JSON.parse(serializeStudioRescueSnapshot()) as { state: Record<string, unknown>; version: number };
    expect(Object.keys(parsed)).toEqual(["state", "version"]);
    expect(parsed.version).toBe(STUDIO_WORKFLOW_PERSIST_VERSION);
    expect(parsed.state).not.toHaveProperty("chapterSwitchLoading");
    expect(parsed.state.workflowConfig).not.toHaveProperty("workflowStage");
    expect(parsed.state.workflowConfig).toEqual({ episodeDurationMin: 3 });
    expect(parsed.state.sourceBible).toBe("救援正文");
    expect(parsed.state.activeChapterId).toBe("chapter-001");
  });
});
