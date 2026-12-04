import { beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => {
  const files = new Map<string, string>();
  return {
    files,
    getItem: vi.fn(async (key: string) => files.get(key) ?? null),
    setItem: vi.fn(async () => undefined),
    removeItem: vi.fn(async () => undefined),
  };
});

vi.mock("./indexed-db-storage", () => ({
  fileStorage: { getItem: io.getItem, setItem: io.setItem, removeItem: io.removeItem },
  writeFileStorageItem: io.setItem,
}));
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({ activeProjectId: "workspace-project", projects: [{ id: "workspace-project" }] }),
    persist: { hasHydrated: () => true },
  },
}));
vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: { getState: () => ({ resourceSharing: {} }) },
}));

import { loadStudioChapterWorkspace } from "./project-storage";
import { planStudioWorkflowShards } from "./studio-workflow-shards";

const prefix = "_p/workspace-project/studio-workflow/";
const chapter = { id: "chapter-837", title: "test chapter", sourceText: "fixture source" };
const target = { id: "target-shot", episodeId: "chapter-837", index: 1, prompt: "target" };
const shared = { id: "shared-shot", index: 2, prompt: "shared" };

function keyFor(name: string): string {
  return prefix + name.replace(/\.json$/, "");
}

function installFixture() {
  const plan = planStudioWorkflowShards(JSON.stringify({
    state: { novelChapters: [chapter], storyboards: [target, shared] },
    version: 10,
  }));
  io.files.set(prefix + "manifest", JSON.stringify(plan.manifest));
  for (const file of plan.files) io.files.set(keyFor(file.name), file.content);
  return plan;
}

beforeEach(() => {
  io.files.clear();
  vi.clearAllMocks();
});

describe("loadStudioChapterWorkspace selected registered shards", () => {
  it("returns the complete target and shared workspace without writing", async () => {
    installFixture();
    const before = [...io.files];

    const result = await loadStudioChapterWorkspace("workspace-project", "chapter-837");

    expect(result?.novelChapter).toEqual(chapter);
    expect(result?.domains.storyboards).toEqual([target, shared]);
    expect([...io.files]).toEqual(before);
    expect(io.setItem).not.toHaveBeenCalled();
    expect(io.removeItem).not.toHaveBeenCalled();
  });

  it.each(["target", "shared"] as const)("rejects a missing registered %s shard", async (kind) => {
    const plan = installFixture();
    const missing = plan.files.find((file) => kind === "target"
      ? file.name.startsWith("chapters/chapter-837/storyboards-")
      : file.name.startsWith("storyboards-shared-"));
    if (!missing) throw new Error(`Fixture has no ${kind} shard`);
    io.files.delete(keyFor(missing.name));
    const before = [...io.files];

    await expect(loadStudioChapterWorkspace("workspace-project", "chapter-837"))
      .rejects.toThrow(missing.name);

    expect([...io.files]).toEqual(before);
    expect(io.setItem).not.toHaveBeenCalled();
    expect(io.removeItem).not.toHaveBeenCalled();
  });

  it("returns null when no manifest exists", async () => {
    await expect(loadStudioChapterWorkspace("workspace-project", "chapter-837")).resolves.toBeNull();
    expect(io.setItem).not.toHaveBeenCalled();
    expect(io.removeItem).not.toHaveBeenCalled();
  });
});
