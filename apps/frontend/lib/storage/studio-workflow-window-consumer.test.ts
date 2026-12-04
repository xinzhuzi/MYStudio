import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowReadResponse } from "@/types/studio-workflow-window";

const io = vi.hoisted(() => ({
  getItem: vi.fn(async (_key: string): Promise<string | null> => null),
  setItem: vi.fn(async () => undefined),
  removeItem: vi.fn(async () => undefined),
}));
vi.mock("./indexed-db-storage", () => ({
  fileStorage: io,
  writeFileStorageItem: io.setItem,
}));
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({ activeProjectId: "window-project", projects: [{ id: "window-project" }] }),
    persist: { hasHydrated: () => true },
  },
}));
vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: { getState: () => ({ resourceSharing: {} }) },
}));

import { loadStudioChapterWorkspace } from "./project-storage";
import { createStudioWorkflowShardedStorage, createStudioWorkflowWindowReadSource, type StudioWorkflowReadSource } from "./storage-project-sharded";
import { isAcceptedStudioWorkflowWindowRead } from "./studio-workflow-window-bridge";

const chapter = { id: "chapter-837", index: 837, title: "sampled chapter", sourceText: "main sampled body" };
const mainValue = JSON.stringify({ state: { novelChapters: [chapter], activeChapterId: chapter.id, storyboards: [] }, version: 10 });

function installMainBridge(overrides: Partial<StudioWorkflowWindowReadResponse> = {}) {
  const read = vi.fn(async (request: StudioWorkflowWindowReadRequest): Promise<StudioWorkflowWindowReadResponse> => ({
    projectId: request.projectId,
    readId: request.readId,
    kind: "project-shards",
    value: mainValue,
    activeChapterId: chapter.id,
    previousAgentWorkData: [],
    canonical: { chapterId: chapter.id, relativePath: "novel/chapters/chapter-837.md", raw: null },
    fingerprint: "a".repeat(64),
    ...overrides,
  }));
  vi.stubGlobal("window", { fileStorage: { readStudioWorkflowWindow: read } });
  return read;
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe("actual studio main-window consumers", () => {
  it("hydrates from the single main packet rather than generic storage reads", async () => {
    const bridge = installMainBridge();
    const sources: StudioWorkflowReadSource[] = [];
    const storage = createStudioWorkflowShardedStorage("mystudio-studio-workflow", { onReadSource: (source) => sources.push(source) });

    const result = await storage.getItem("mystudio-studio-workflow");

    expect(result).toBe(mainValue);
    expect(bridge).toHaveBeenCalledTimes(1);
    expect(io.getItem).not.toHaveBeenCalled();
    expect(sources.at(-1)?.kind).toBe("project-shards");
    expect(sources.map((source) => source.kind)).toEqual(["pending", "project-shards"]);
    expect(sources[0]?.generation).toBe(sources[1]?.generation);
    expect(sources[1]?.windowRead?.value).toBe(result);
    expect(isAcceptedStudioWorkflowWindowRead(sources[1]?.windowRead)).toBe(true);
  });

  it("loads the requested chapter body from the single main packet rather than generic storage reads", async () => {
    const bridge = installMainBridge();

    const result = await loadStudioChapterWorkspace("window-project", chapter.id);

    expect(result?.novelChapter).toEqual(chapter);
    expect(bridge).toHaveBeenCalledTimes(1);
    expect(io.getItem).not.toHaveBeenCalled();
    expect(result?.windowRead?.activeChapterId).toBe(chapter.id);
    expect(isAcceptedStudioWorkflowWindowRead(result?.windowRead)).toBe(true);
  });

  it("selects the exact requested chapter when another chapter appears first", async () => {
    installMainBridge({ value: JSON.stringify({ state: {
      activeChapterId: chapter.id,
      novelChapters: [{ ...chapter, id: "chapter-836", index: 836, sourceText: "unrelated" }, chapter],
      storyboards: [],
    }, version: 10 }) });

    const result = await loadStudioChapterWorkspace("window-project", chapter.id);

    expect(result?.novelChapter).toEqual(chapter);
    expect(io.getItem).not.toHaveBeenCalled();
  });

  it("does not turn an unrelated target window into a successful chapter load", async () => {
    installMainBridge();
    await expect(loadStudioChapterWorkspace("window-project", "chapter-838")).rejects.toThrow("window");
    expect(io.getItem).not.toHaveBeenCalled();
  });

  it.each(["failure", "wrong-project", "wrong-read", "damaged"] as const)("keeps initial %s blocked without generic fallback", async (failure) => {
    const read = installMainBridge();
    if (failure === "failure") read.mockRejectedValue(new Error("main read failed"));
    else read.mockImplementation(async (request) => ({
      projectId: failure === "wrong-project" ? "other-project" : request.projectId,
      readId: failure === "wrong-read" ? "other-read" : request.readId,
      kind: "project-shards", value: failure === "damaged" ? "{" : mainValue,
      activeChapterId: chapter.id, previousAgentWorkData: [],
      canonical: { chapterId: chapter.id, relativePath: "novel/chapters/chapter-837.md", raw: null },
      fingerprint: "d".repeat(64),
    }));
    const sources: StudioWorkflowReadSource[] = [];
    const storage = createStudioWorkflowShardedStorage("mystudio-studio-workflow", { onReadSource: (source) => sources.push(source) });

    await expect(storage.getItem("mystudio-studio-workflow")).rejects.toThrow();

    expect(io.getItem).not.toHaveBeenCalled();
    expect(sources.at(-1)?.kind).toBe("damaged-preview");
    expect(sources.at(-1)?.generation).toBe(sources[0]?.generation);
    expect(sources.at(-1)?.windowRead).toBeUndefined();
    await storage.setItem("mystudio-studio-workflow", mainValue);
    expect(io.setItem).not.toHaveBeenCalled();
  });

  it("mints a later registered source only from a privately accepted packet", async () => {
    installMainBridge();
    const sources: StudioWorkflowReadSource[] = [];
    const storage = createStudioWorkflowShardedStorage("mystudio-studio-workflow", { onReadSource: (source) => sources.push(source) });
    await storage.getItem("mystudio-studio-workflow");
    const loaded = await loadStudioChapterWorkspace("window-project", chapter.id);
    if (!loaded?.windowRead) throw new Error("Missing accepted window packet");

    expect(() => createStudioWorkflowWindowReadSource({ ...loaded.windowRead! })).toThrow("Unaccepted");
    const minted = createStudioWorkflowWindowReadSource(loaded.windowRead);

    expect(minted.generation).toBeGreaterThan(sources[1]!.generation);
    expect(minted.windowRead).toBe(loaded.windowRead);
    expect(Object.isFrozen(minted)).toBe(true);
    const nextSources: StudioWorkflowReadSource[] = [];
    const nextStorage = createStudioWorkflowShardedStorage("mystudio-studio-workflow", { onReadSource: (source) => nextSources.push(source) });
    await nextStorage.getItem("mystudio-studio-workflow");
    expect(nextSources[0]!.generation).toBeGreaterThan(minted.generation);
  });

  it("registers minted sources with the existing save ownership guard and rejects a copied source", async () => {
    installMainBridge();
    const loaded = await loadStudioChapterWorkspace("window-project", chapter.id);
    if (!loaded?.windowRead) throw new Error("Missing accepted window packet");
    const minted = createStudioWorkflowWindowReadSource(loaded.windowRead);
    let owned: StudioWorkflowReadSource = { ...minted };
    const storage = createStudioWorkflowShardedStorage("mystudio-studio-workflow", {
      isHydrated: () => true,
      getReadOwnership: () => ({ memory: owned, read: owned }),
    });

    await storage.setItem("mystudio-studio-workflow", mainValue);
    expect(io.setItem).not.toHaveBeenCalled();
    owned = minted;
    await storage.setItem("mystudio-studio-workflow", mainValue);

    expect(io.setItem).toHaveBeenCalledWith("_p/window-project/studio-workflow/manifest", expect.any(String));
  });
});
