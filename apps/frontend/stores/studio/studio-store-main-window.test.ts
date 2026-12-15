// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NovelChapter } from "@/types/studio";
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowReadResponse } from "@/types/studio-workflow-window";
import type { StudioWorkflowReadSource } from "@/lib/storage/storage-project-sharded";

type Factory = typeof import("@/lib/storage/project-storage").createStudioWorkflowShardedStorage;
const io = vi.hoisted(() => {
  const files = new Map<string, string>();
  return { files, router: { projectId: "proj-a" },
  sources: [] as StudioWorkflowReadSource[], options: undefined as Parameters<Factory>[1],
  read: vi.fn(async (key: string) => files.get(key) ?? null),
  write: vi.fn(async (key: string, value: string) => { files.set(key, value); return true; }),
  main: vi.fn<(request: StudioWorkflowWindowReadRequest) => Promise<StudioWorkflowWindowReadResponse>>(),
  mirror: vi.fn(async () => null), workspace: vi.fn(),
  };
});
vi.mock("@/lib/storage/indexed-db-storage", () => {
  const storage = { getItem: io.read, setItem: io.write, removeItem: vi.fn(async () => undefined) };
  return { fileStorage: storage, indexedDBStorage: storage, writeFileStorageItem: io.write, migrateFromLocalStorage: vi.fn(async () => undefined) };
});
vi.mock("@/stores/project/project-store", () => ({ useProjectStore: {
  getState: () => ({ activeProjectId: io.router.projectId, projects: [{ id: "proj-a" }, { id: "proj-b" }] }),
  persist: { hasHydrated: () => true, onFinishHydration: () => () => undefined },
} }));
vi.mock("@/stores/app/app-settings-store", () => ({ useAppSettingsStore: { getState: () => ({ resourceSharing: {} }) } }));
vi.mock("./studio-store-runtime", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-store-runtime")>(), loadNovelChapterMirrorForActiveProject: io.mirror,
}));
vi.mock("@/lib/storage/project-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/project-storage")>();
  return { ...actual,
    createStudioWorkflowShardedStorage: (...args: Parameters<Factory>) => {
      io.options = args[1];
      return actual.createStudioWorkflowShardedStorage(args[0], { ...args[1], onReadSource: (source) => {
        io.sources.push(source); args[1]?.onReadSource?.(source);
      } });
    },
    loadStudioChapterWorkspace: (...args: Parameters<typeof actual.loadStudioChapterWorkspace>) => {
      io.workspace(...args); return actual.loadStudioChapterWorkspace(...args);
    },
  };
});
import { useStudioStore } from "./studio-store";
import { STUDIO_WORKFLOW_PERSIST_VERSION } from "./studio-store-persistence";
import { readStudioWorkflowWindowFromMain } from "@/lib/storage/studio-workflow-window-bridge";
import { __resetModuleStorageWriteLockForTests } from "@/lib/storage/storage-project-sharded";
import { mergeStudioWorkflowShards, parseStudioWorkflowShardManifest, planStudioWorkflowShards, STUDIO_WORKFLOW_SHARD_DIR } from "@/lib/storage/studio-workflow-shards";

const original = useStudioStore.persist.getOptions();
const storage = original.storage!;
const noPersistence = { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined };
const pending: Promise<unknown>[] = [];
const releases: (() => void)[] = [];
const subscriptions: (() => void)[] = [];
const captures: Array<{ state: unknown; memory: StudioWorkflowReadSource | null | undefined; read: StudioWorkflowReadSource | null | undefined }> = [];
function savedEnvelope() {
  const prefix = `_p/proj-a/${STUDIO_WORKFLOW_SHARD_DIR}`;
  const manifest = parseStudioWorkflowShardManifest(io.files.get(`${prefix}/manifest`)!);
  if (!manifest) throw new Error("Missing synthetic persisted manifest");
  return mergeStudioWorkflowShards(manifest.shards.map((name) => {
    const raw = io.files.get(`${prefix}/${name.slice(0, -5)}`);
    if (raw === undefined) throw new Error(`Missing synthetic shard ${name}`);
    return raw;
  }));
}
function delayedChapter(id: string) {
  let entered!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => { entered = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  releases.push(release);
  io.main.mockImplementation(async (request) => {
    if (request.chapterId === id) { entered(); await gate; }
    return response(request);
  });
  return { started, release };
}
function chapter(index: number, body = "old shard body"): NovelChapter {
  return { id: `chapter-00${index}`, index, title: `Chapter ${index}`, sourceId: `source-${index}`, revision: 1, sourceText: body, importedAt: 1 };
}
function fixture() {
  return { ...useStudioStore.getInitialState(), activeChapterId: "chapter-001", novelChapters: [chapter(1), chapter(2), chapter(3)], sourceBible: "sampled bible" };
}
function response(request: StudioWorkflowWindowReadRequest, raw: string | null = `# Chapter ${request.chapterId?.at(-1) ?? "1"}\n\n> 修订：1\n\nsame packet canonical body`) {
  const activeChapterId = request.chapterId ?? "chapter-001";
  return { projectId: request.projectId, readId: request.readId, kind: "project-shards" as const,
    value: JSON.stringify({ state: { ...fixture(), activeChapterId }, version: STUDIO_WORKFLOW_PERSIST_VERSION }), activeChapterId,
    previousAgentWorkData: activeChapterId === "chapter-002" ? [{ id: "previous-work", key: "scriptDraft", episodeId: "chapter-001", data: "sampled previous", createdAt: 1, updatedAt: 1 }] : [],
    canonical: { chapterId: activeChapterId, relativePath: `novel/chapters/${activeChapterId}.md`, raw }, fingerprint: "a".repeat(64),
  };
}
function seed() {
  const plan = planStudioWorkflowShards(JSON.stringify({ state: fixture(), version: STUDIO_WORKFLOW_PERSIST_VERSION }), { emitChapterIndex: true });
  const prefix = `_p/proj-a/${STUDIO_WORKFLOW_SHARD_DIR}`;
  for (const file of plan.files) io.files.set(`${prefix}/${file.name.slice(0, -5)}`, file.content);
  io.files.set(`${prefix}/manifest`, JSON.stringify(plan.manifest));
}
async function hydrate() {
  await useStudioStore.persist.rehydrate();
  expect(useStudioStore.persist.hasHydrated()).toBe(true);
}
async function settle() {
  let count = -1;
  while (count !== pending.length) { count = pending.length; await Promise.all(pending); }
}
beforeAll(async () => { await useStudioStore.persist.rehydrate(); });
beforeEach(async () => {
  useStudioStore.persist.setOptions({ storage: noPersistence });
  await __resetModuleStorageWriteLockForTests();
  io.router.projectId = "proj-a"; io.files.clear(); io.sources.length = 0; pending.length = 0; captures.length = 0;
  io.read.mockClear(); io.write.mockClear(); io.workspace.mockClear(); io.mirror.mockClear();
  io.main.mockReset().mockImplementation(async (request) => response(request));
  vi.stubGlobal("window", { fileStorage: { readStudioWorkflowWindow: io.main } });
  useStudioStore.setState(useStudioStore.getInitialState(), true); seed();
  useStudioStore.persist.setOptions({ ...original, storage: { ...storage, setItem: (key, value) => {
    const ownership = io.options?.getReadOwnership?.();
    captures.push({ state: value.state, memory: ownership?.memory, read: ownership?.read });
    const done = Promise.resolve(storage.setItem(key, value)); pending.push(done); return done;
  } } });
});
afterEach(async () => {
  for (const release of releases.splice(0)) release();
  for (const unsubscribe of subscriptions.splice(0)) unsubscribe();
  await settle(); useStudioStore.persist.setOptions({ storage: noPersistence });
  await __resetModuleStorageWriteLockForTests(); vi.unstubAllGlobals();
});
afterAll(() => { useStudioStore.persist.setOptions(original); });

describe("actual Studio main window packet installation", () => {
  it("installs a recovered read on both sources and resaves through the real window chain", async () => {
    const windowSave = vi.fn(async (request: { projectId: string; readId: string; requestId: string; value: string }) => ({
      projectId: request.projectId, readId: request.readId, requestId: request.requestId, status: "published",
      cause: null, fingerprint: "a".repeat(64), reason: null, durable: false as const }));
    io.main.mockImplementation(async (request) => ({ ...response(request), sourceToken: "retry-token" }));
    vi.stubGlobal("window", { fileStorage: {
      readStudioWorkflowWindow: io.main, saveStudioWorkflowWindow: windowSave, queryStudioWorkflowWindowSave: windowSave,
    } });
    await hydrate();
    const before = io.options?.getReadOwnership?.();
    const fresh = await readStudioWorkflowWindowFromMain("proj-a");
    expect(fresh).toBeTruthy();
    io.options!.adoptRecoveredWindowRead!(fresh!);
    const adopted = io.options?.getReadOwnership?.();
    expect(adopted?.memory).toBe(adopted?.read);
    expect(adopted?.memory).not.toBe(before?.memory);
    expect(adopted?.memory?.windowRead).toBe(fresh);
    const writesBefore = io.write.mock.calls.length;
    useStudioStore.setState({ sourceBible: "edited in memory before retry" });
    await settle();
    io.options!.requestResave!();
    await settle();
    // Both saves took the window capability chain, not the generic shard writer.
    expect(windowSave).toHaveBeenCalled();
    expect(io.write.mock.calls.length).toBe(writesBefore);
    const last = windowSave.mock.calls.at(-1)![0] as { value: string };
    expect(JSON.parse(last.value).state.sourceBible).toBe("edited in memory before retry");
  });

  it("clears the chapter-switch loading flag when a retry adoption invalidates the in-flight switch", async () => {
    const windowSave = vi.fn(async (request: { projectId: string; readId: string; requestId: string }) => ({
      projectId: request.projectId, readId: request.readId, requestId: request.requestId, status: "published",
      cause: null, fingerprint: "a".repeat(64), reason: null, durable: false as const }));
    await hydrate();
    const delayed = delayedChapter("chapter-002");
    const slow = useStudioStore.getState().switchChapter("chapter-002"); pending.push(slow);
    await delayed.started;
    expect(useStudioStore.getState().chapterSwitchLoading).toBe(true);
    io.main.mockImplementation(async (request) => ({ ...response(request), sourceToken: "retry-token" }));
    vi.stubGlobal("window", { fileStorage: {
      readStudioWorkflowWindow: io.main, saveStudioWorkflowWindow: windowSave, queryStudioWorkflowWindowSave: windowSave,
    } });
    const fresh = await readStudioWorkflowWindowFromMain("proj-a");
    expect(fresh?.activeChapterId).toBe("chapter-001");
    io.options!.adoptRecoveredWindowRead!(fresh!);
    // 换来源让那次切章作废:它自己的收尾必须清掉装载中标志,否则章选择器与生成入口一直禁用。
    delayed.release(); await slow;
    expect(useStudioStore.getState().chapterSwitchLoading).toBe(false);
    expect(useStudioStore.getState().activeChapterId).toBe("chapter-001");
    const ownership = io.options?.getReadOwnership?.();
    expect(ownership?.memory).toBe(ownership?.read);
    expect(ownership?.memory?.windowRead).toBe(fresh);
  });

  it("hydrates canonical body from the same packet and skips independent reconcile", async () => {
    await hydrate();
    expect.soft(useStudioStore.getState().novelChapters[0]?.sourceText).toBe("same packet canonical body");
    expect.soft(io.mirror).not.toHaveBeenCalled();
    expect(io.main).toHaveBeenCalledTimes(1);
    // 1214 E:阶段位置住独立的小存储 workflow-stage,水合时另读它这一笔(只读项目键);
    // 大店铺自己的数据仍只来自主进程窗口包,不做独立读
    expect(io.read.mock.calls.map(([key]) => key)).toEqual(["_p/proj-a/workflow-stage"]);
  });
  it("uses packet previous work/canonical once and installs a matching fresh save source", async () => {
    await hydrate(); const before = io.options?.getReadOwnership?.().memory;
    io.workspace.mockClear(); io.mirror.mockClear(); io.main.mockClear();
    await useStudioStore.getState().switchChapter("chapter-002");
    expect.soft(io.workspace).toHaveBeenCalledTimes(1);
    expect.soft(io.mirror).not.toHaveBeenCalled();
    expect.soft(useStudioStore.getState().novelChapters[1]?.sourceText).toBe("same packet canonical body");
    expect.soft(useStudioStore.getState().agentWorkData).toEqual(expect.arrayContaining([expect.objectContaining({ id: "previous-work" })]));
    const ownership = io.options?.getReadOwnership?.();
    expect.soft(ownership?.memory).toBe(ownership?.read);
    expect.soft(ownership?.memory).not.toBe(before);
    expect.soft(ownership?.memory?.generation).toBeGreaterThan(before?.generation ?? 0);
    expect.soft(ownership?.memory?.windowRead?.activeChapterId).toBe("chapter-002");
    await settle();
    const saved = savedEnvelope();
    expect(saved?.state).toMatchObject({ activeChapterId: "chapter-002" });
    expect(useStudioStore.getState().chapterSwitchLoading).toBe(false);
    const captured = captures.find((item) => (item.state as { activeChapterId?: string }).activeChapterId === "chapter-002");
    expect(captured?.memory).toBe(ownership?.memory);
    expect(captured?.read).toBe(ownership?.read);
  });
  it("rejects an earlier window after a newer switch installs its source", async () => {
    await hydrate();
    const delayed = delayedChapter("chapter-002");
    const slow = useStudioStore.getState().switchChapter("chapter-002"); pending.push(slow);
    await delayed.started;
    await useStudioStore.getState().switchChapter("chapter-003");
    const ownership = io.options?.getReadOwnership?.();
    const latest = useStudioStore.getState();
    delayed.release(); await slow;
    expect(useStudioStore.getState()).toBe(latest);
    expect(io.options?.getReadOwnership?.()).toEqual(ownership);
    expect(latest.activeChapterId).toBe("chapter-003");
    expect(latest.chapterSwitchLoading).toBe(false);
  });
  it("preserves latest shared and target writes while the sampled window is pending", async () => {
    await hydrate();
    const delayed = delayedChapter("chapter-002");
    const slow = useStudioStore.getState().switchChapter("chapter-002"); pending.push(slow);
    await delayed.started;
    const items: ReturnType<typeof useStudioStore.getState>["agentWorkData"] = [
      { id: "shared-new", key: "scriptDraft", data: "shared", createdAt: 1, updatedAt: 1 },
      { id: "target-new", key: "scriptDraft", episodeId: "chapter-002", data: "target", createdAt: 1, updatedAt: 1 },
    ];
    useStudioStore.setState({ sourceBible: "latest bible", agentWorkData: items });
    delayed.release(); await slow;
    expect(useStudioStore.getState().sourceBible).toBe("latest bible");
    expect(useStudioStore.getState().agentWorkData).toEqual(expect.arrayContaining(items));
  });
  it("keeps installed ownership and current metadata when a subscriber mutates then throws", async () => {
    await hydrate(); let entered = false;
    subscriptions.push(useStudioStore.subscribe((state) => {
      if (entered || state.activeChapterId !== "chapter-002") return;
      entered = true;
      const ownership = io.options?.getReadOwnership?.();
      expect(ownership?.memory).toBe(ownership?.read);
      expect(ownership?.memory?.windowRead?.activeChapterId).toBe("chapter-002");
      state.updateNovelChapter("chapter-002", { eventSummary: "newest event", sourceName: "newest.md" });
      throw new Error("synthetic subscriber failure");
    }));
    await expect(useStudioStore.getState().switchChapter("chapter-002")).rejects.toThrow("synthetic subscriber failure");
    expect(useStudioStore.getState().novelChapters[1]).toMatchObject({ eventSummary: "newest event", sourceName: "newest.md" });
    expect(io.options?.getReadOwnership?.().memory?.windowRead?.activeChapterId).toBe("chapter-002");
    expect(useStudioStore.getState().chapterSwitchLoading).toBe(false);
    await settle(); expect(savedEnvelope().state).toMatchObject({ activeChapterId: "chapter-002" });
  });
  it("rejects late initial A after B has hydrated its complete packet", async () => {
    let entered!: () => void; let release!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; }); releases.push(release);
    io.main.mockImplementation(async (request) => {
      if (request.projectId === "proj-a") { entered(); await gate; }
      return response(request);
    });
    const slow = Promise.resolve(useStudioStore.persist.rehydrate()); pending.push(slow);
    await started; io.router.projectId = "proj-b"; await hydrate();
    const currentB = useStudioStore.getState(); const sourceB = io.options?.getReadOwnership?.().memory;
    release(); await slow;
    expect(useStudioStore.getState()).toBe(currentB);
    expect(io.options?.getReadOwnership?.().memory).toBe(sourceB);
    expect(sourceB?.projectId).toBe("proj-b");
    expect(sourceB?.windowRead?.projectId).toBe("proj-b");
  });
  it("keeps a newer in-memory revision under the existing file-wins policy", async () => {
    io.main.mockImplementation(async (request) => {
      const packet = response(request);
      const state = fixture(); state.novelChapters[0] = { ...chapter(1, "newer app body"), revision: 2 };
      return { ...packet, value: JSON.stringify({ state, version: STUDIO_WORKFLOW_PERSIST_VERSION }) };
    });
    await hydrate();
    expect(useStudioStore.getState().novelChapters[0]).toMatchObject({ sourceText: "newer app body", revision: 2, sourceId: "source-1" });
    expect(io.mirror).not.toHaveBeenCalled();
  });
  it("preserves the original secondary reads when the main bridge is unavailable", async () => {
    vi.stubGlobal("window", {}); await hydrate();
    expect(io.mirror).toHaveBeenCalledTimes(1); io.mirror.mockClear();
    await useStudioStore.getState().switchChapter("chapter-002");
    expect(io.workspace).toHaveBeenCalledTimes(2);
    expect(io.mirror).toHaveBeenCalledTimes(1);
    expect(io.main).not.toHaveBeenCalled();
    expect(useStudioStore.getState().activeChapterId).toBe("chapter-002");
    expect(useStudioStore.getState().chapterSwitchLoading).toBe(false);
  });
  it("consumes proven canonical absence without an independent mirror read", async () => {
    io.main.mockImplementation(async (request) => response(request, null));
    await hydrate();
    expect.soft(io.mirror).not.toHaveBeenCalled();
    expect(useStudioStore.getState().novelChapters[0]?.sourceText).toBe("old shard body");
  });
});
