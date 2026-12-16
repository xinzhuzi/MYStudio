// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NovelChapter } from "@/types/studio";
import type {
  StudioWorkflowWindowReadRequest,
  StudioWorkflowWindowReadResponse,
  StudioWorkflowWindowSaveRequest,
  StudioWorkflowWindowSaveResult,
} from "@/types/studio-workflow-window";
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
import { getPersistenceFailures } from "@/lib/storage/persistence-status";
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
/**
 * 照主进程排队与漂移核对搭的桩:读一到就排项目闸;链式保存先等前驱落定再排闸;落盘时核对自己的基线是否仍是当前盘面
 * (盘面每落一笔就进一代,基线落后即 source-changed)。恒 published 的桩看不到这道核对。
 */
function gatedMain() {
  let diskEpoch = 0;
  let gate: Promise<unknown> = Promise.resolve();
  const readEpoch = new Map<string, number>();
  const landedEpoch = new Map<string, number>();
  const landed = new Map<string, Promise<void>>();
  const receipts: StudioWorkflowWindowSaveResult[] = [];
  const hooks = {
    beforeRead: undefined as (() => Promise<void>) | undefined,
    onSave: undefined as ((request: StudioWorkflowWindowSaveRequest) => Promise<void>) | undefined,
    /** 提交后、排项目闸之前卡住(模拟回执一直没回来的那类挂起:主进程那边其实早空了)。 */
    transport: undefined as ((request: StudioWorkflowWindowSaveRequest) => Promise<void>) | undefined,
  };
  const enqueue = <T>(task: () => T | Promise<T>): Promise<T> => {
    const run = gate.then(() => task());
    gate = run.catch(() => undefined);
    return run;
  };
  const read = vi.fn(async (request: StudioWorkflowWindowReadRequest): Promise<StudioWorkflowWindowReadResponse> => {
    const packet = { ...response(request), sourceToken: "window-token" };
    return enqueue(async () => {
      await hooks.beforeRead?.();
      readEpoch.set(request.readId, diskEpoch);
      return { ...packet, fingerprint: String(diskEpoch).padStart(64, "0") };
    });
  });
  const save = vi.fn((request: StudioWorkflowWindowSaveRequest): Promise<unknown> => {
    const run = (async () => {
      await hooks.transport?.(request);
      if (request.predecessorRequestId !== null) await landed.get(request.predecessorRequestId);
      return enqueue(async () => {
        await hooks.onSave?.(request);
        const base = request.predecessorRequestId === null ? readEpoch.get(request.readId) : landedEpoch.get(request.predecessorRequestId);
        const published = base === diskEpoch;
        if (published) { diskEpoch += 1; landedEpoch.set(request.requestId, diskEpoch); }
        const receipt: StudioWorkflowWindowSaveResult = { projectId: request.projectId, readId: request.readId, requestId: request.requestId,
          status: published ? "published" : "conflict", cause: published ? null : "source-changed",
          fingerprint: published ? String(diskEpoch).padStart(64, "0") : null,
          reason: published ? null : "Captured workflow source changed; a fresh read is required", durable: false };
        receipts.push(receipt);
        return receipt;
      });
    })();
    landed.set(request.requestId, run.then(() => undefined, () => undefined));
    return run;
  });
  return { read, save, receipts, readEpoch, hooks };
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
  it("arms the next save through a switched chapter window with that chapter's activeTarget", async () => {
    const windowSave = vi.fn(async (request: { projectId: string; readId: string; requestId: string; value: string; activeTarget?: { chapterId: string } }) => ({
      projectId: request.projectId, readId: request.readId, requestId: request.requestId, status: "published",
      cause: null, fingerprint: "a".repeat(64), reason: null, durable: false as const }));
    // 每次主进程读都带凭证:保存一律走窗口保存链(经真的保存桥),由 windowSave 记下请求。
    io.main.mockImplementation(async (request) => ({ ...response(request), sourceToken: "window-token" }));
    vi.stubGlobal("window", { fileStorage: {
      readStudioWorkflowWindow: io.main, saveStudioWorkflowWindow: windowSave, queryStudioWorkflowWindowSave: windowSave,
    } });
    await hydrate();
    await useStudioStore.getState().switchChapter("chapter-002");
    // 切章前的窗口活动章是 chapter-001;切过去之后装上的读窗口活动章是 chapter-002(不是切章前盘上登记的那一章)。
    const switched = io.options?.getReadOwnership?.().read?.windowRead;
    expect(switched?.activeChapterId).toBe("chapter-002");
    const sent = windowSave.mock.calls.map(([request]) => request).find((request) => request.readId === switched!.readId);
    expect(sent).toBeDefined();
    expect(sent!.activeTarget).toEqual({ chapterId: "chapter-002" });
  });
  it("retries a rejected first save after a chapter switch through that chapter's window and credential", async () => {
    // 切章后的首笔保存(带凭证)被拒:重试要按切到的章重读窗口,重存请求仍带该章凭证,不能停在章节提示上。
    let tokens = 0;
    let rejectArmed = true;
    const reads: StudioWorkflowWindowReadRequest[] = [];
    const sent: StudioWorkflowWindowSaveRequest[] = [];
    io.main.mockImplementation(async (request) => { reads.push(request); return { ...response(request), sourceToken: `window-token-${++tokens}` }; });
    const windowSave = vi.fn(async (request: StudioWorkflowWindowSaveRequest): Promise<StudioWorkflowWindowSaveResult> => {
      sent.push(request);
      const receiptId = { projectId: request.projectId, readId: request.readId, requestId: request.requestId };
      if (request.activeTarget && rejectArmed) {
        return { ...receiptId, status: "conflict", cause: "not-published", fingerprint: "a".repeat(64), reason: "rejected once", durable: false };
      }
      return { ...receiptId, status: "published", cause: null, fingerprint: "a".repeat(64), reason: null, durable: false };
    });
    vi.stubGlobal("window", { fileStorage: {
      readStudioWorkflowWindow: io.main, saveStudioWorkflowWindow: windowSave, queryStudioWorkflowWindowSave: windowSave,
    } });
    await hydrate();
    await useStudioStore.getState().switchChapter("chapter-002");
    await settle().catch(() => undefined);
    pending.splice(0);
    const failed = getPersistenceFailures().find((item) => item.key.endsWith("/studio-workflow/manifest"));
    expect(failed?.retry).toBeTypeOf("function");
    expect(sent.some((request) => request.activeTarget?.chapterId === "chapter-002")).toBe(true);
    const chapterReads = () => reads.filter((request) => request.chapterId === "chapter-002");
    const chapterReadsBefore = chapterReads().length;
    rejectArmed = false;
    await failed!.retry!();
    await settle();
    // 重试按切到的章重读了窗口;重存请求带该章凭证,读号是这次新读到的那个。
    expect(chapterReads().length).toBeGreaterThan(chapterReadsBefore);
    const retried = sent.at(-1)!;
    expect(retried.activeTarget).toEqual({ chapterId: "chapter-002" });
    expect(retried.readId).toBe(chapterReads().at(-1)!.readId);
    expect(JSON.parse(retried.value).state.activeChapterId).toBe("chapter-002");
    expect(getPersistenceFailures().find((item) => item.key.endsWith("/studio-workflow/manifest"))).toBeUndefined();
    expect(io.options?.getReadOwnership?.().read?.windowRead?.activeChapterId).toBe("chapter-002");
  });
  it("waits for the previous window's in-flight save chain before reading the switched chapter window", async () => {
    // 旧窗口一笔保存在途(占着项目闸)时切章:读若排进旧链中间,新窗口首笔带凭证保存会被判 source-changed。
    const main = gatedMain();
    let entered!: () => void;
    const firstEntered = new Promise<void>((resolve) => { entered = resolve; });
    let release!: () => void;
    const firstGate = new Promise<void>((resolve) => { release = resolve; }); releases.push(release);
    let saves = 0;
    main.hooks.onSave = async () => { if (saves++ === 0) { entered(); await firstGate; } };
    vi.stubGlobal("window", { fileStorage: {
      readStudioWorkflowWindow: main.read, saveStudioWorkflowWindow: main.save, queryStudioWorkflowWindowSave: main.save,
    } });
    await hydrate();
    useStudioStore.setState({ sourceBible: "edit before the switch" });
    await firstEntered;
    const switching = useStudioStore.getState().switchChapter("chapter-002"); pending.push(switching);
    useStudioStore.setState({ sourceBible: "edit queued behind the in-flight save" });
    release();
    await switching;
    await settle().catch(() => undefined);
    const switched = io.options?.getReadOwnership?.().read?.windowRead;
    expect(switched?.activeChapterId).toBe("chapter-002");
    const first = main.receipts.find((receipt) => receipt.readId === switched!.readId);
    expect.soft(first?.status).toBe("published");
    expect.soft(first?.cause).toBe(null);
    expect.soft(useStudioStore.getState().activeChapterId).toBe("chapter-002");
    // 旧实现下首笔被拒会让 afterEach 的 settle 再抛一次;这里已经看过结果。
    pending.splice(0);
  });
  it("rereads the switched chapter window when the previous window saves again while that read is in flight", async () => {
    const main = gatedMain();
    vi.stubGlobal("window", { fileStorage: {
      readStudioWorkflowWindow: main.read, saveStudioWorkflowWindow: main.save, queryStudioWorkflowWindowSave: main.save,
    } });
    await hydrate();
    useStudioStore.setState({ sourceBible: "edit before the switch" });
    await settle();
    let entered!: () => void;
    const readEntered = new Promise<void>((resolve) => { entered = resolve; });
    let release!: () => void;
    const readGate = new Promise<void>((resolve) => { release = resolve; }); releases.push(release);
    let reads = 0;
    main.hooks.beforeRead = async () => { if (reads++ === 0) { entered(); await readGate; } };
    const switching = useStudioStore.getState().switchChapter("chapter-002"); pending.push(switching);
    await readEntered;
    // 读在途时旧窗口又落一笔:它排在这张读之后,读到的就不是当前盘面。
    useStudioStore.setState({ sourceBible: "edit while the chapter window is being read" });
    release();
    await settle().catch(() => undefined);
    await switching;
    await settle().catch(() => undefined);
    const switched = io.options?.getReadOwnership?.().read?.windowRead;
    expect(switched?.activeChapterId).toBe("chapter-002");
    const first = main.receipts.find((receipt) => receipt.readId === switched!.readId);
    expect.soft(first?.status).toBe("published");
    expect.soft(first?.cause).toBe(null);
    // 装窗的是重读那张:第一张读到的盘面已被旧窗口后来那笔盖过。
    expect.soft(reads).toBe(2);
    expect.soft(useStudioStore.getState().activeChapterId).toBe("chapter-002");
    pending.splice(0);
  });
  it("stops waiting for a save chain that never settles once the limit passes, reading and installing as before", async () => {
    const main = gatedMain();
    // 旧窗口有一笔保存的回执一直没回来(主进程那边其实是空的):切章不能被它永久挂住。
    let stuck = 0;
    main.hooks.transport = async () => { if (stuck++ === 0) await new Promise<void>(() => undefined); };
    vi.stubGlobal("window", { fileStorage: {
      readStudioWorkflowWindow: main.read, saveStudioWorkflowWindow: main.save, queryStudioWorkflowWindowSave: main.save,
    } });
    await hydrate();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // 哨兵:总预算过半才触发。读发生时它已触发,才说明切章真等到总预算用完才读(而不是没等)。
      let halfLimitPassed = false;
      let readAfterHalfLimit: boolean | undefined;
      main.hooks.beforeRead = async () => { readAfterHalfLimit = halfLimitPassed; };
      setTimeout(() => { halfLimitPassed = true; }, 60_000);
      const switching = useStudioStore.getState().switchChapter("chapter-002"); pending.push(switching);
      await vi.advanceTimersByTimeAsync(120_000);
      await switching;
      const switched = io.options?.getReadOwnership?.().read?.windowRead;
      expect.soft(switched?.activeChapterId).toBe("chapter-002");
      expect.soft(readAfterHalfLimit).toBe(true);
      expect.soft(useStudioStore.getState().chapterSwitchLoading).toBe(false);
      // 只读了这一次:预算用完读的这一次就装窗,不再核链尾、不重读。
      expect.soft(main.read.mock.calls.length).toBe(2);
      expect.soft(main.receipts.find((receipt) => receipt.readId === switched!.readId)?.status).toBe("published");
    } finally {
      vi.useRealTimers();
    }
    // 那笔卡住的保存永远不落定:不等它。
    pending.splice(0);
  });
  it("keeps waiting past the old ten-second limit and installs the switched chapter window as before once the chapter switch's total 120-second budget runs out", async () => {
    const main = gatedMain();
    // 旧窗口有一笔保存的回执一直没回来。全量库上一笔保存要三十多秒,旧上限 10 秒等于没等:过了 10 秒还得接着等,
    // 直到整次切章共用的总预算(120 秒)用完。
    let stuck = 0;
    main.hooks.transport = async () => { if (stuck++ === 0) await new Promise<void>(() => undefined); };
    vi.stubGlobal("window", { fileStorage: {
      readStudioWorkflowWindow: main.read, saveStudioWorkflowWindow: main.save, queryStudioWorkflowWindowSave: main.save,
    } });
    await hydrate();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const switching = useStudioStore.getState().switchChapter("chapter-002"); pending.push(switching);
      await vi.advanceTimersByTimeAsync(10_000);
      // 旧上限 10 秒已过:还在等旧窗口那笔保存,没读、没装窗。
      expect.soft(main.read.mock.calls.length).toBe(1);
      expect.soft(io.options?.getReadOwnership?.().read?.windowRead?.activeChapterId).toBe("chapter-001");
      expect.soft(useStudioStore.getState().activeChapterId).toBe("chapter-001");
      expect.soft(useStudioStore.getState().chapterSwitchLoading).toBe(true);
      await vi.advanceTimersByTimeAsync(110_000);
      await switching;
      const switched = io.options?.getReadOwnership?.().read?.windowRead;
      expect.soft(switched?.activeChapterId).toBe("chapter-002");
      expect.soft(useStudioStore.getState().chapterSwitchLoading).toBe(false);
      expect.soft(useStudioStore.getState().activeChapterId).toBe("chapter-002");
      // 总预算用完读了这一次就装窗,不再核链尾、不重读。
      expect.soft(main.read.mock.calls.length).toBe(2);
    } finally {
      vi.useRealTimers();
    }
    // 那笔卡住的保存永远不落定:不等它。
    pending.splice(0);
  });
  it("shares one total wait budget across the waits of a single chapter switch, installing once it runs out", async () => {
    const main = gatedMain();
    vi.stubGlobal("window", { fileStorage: {
      readStudioWorkflowWindow: main.read, saveStudioWorkflowWindow: main.save, queryStudioWorkflowWindowSave: main.save,
    } });
    await hydrate();
    // 切章置装载中时经旧窗口提交的那笔 70 秒才落盘(读前等这一段);读在途时旧窗口又提交一笔,60 秒才落盘(读后复核等这一段)。
    // 两段单看都不到 120 秒,加起来 130 秒超过整次切章的总预算:第二段只剩 50 秒,等不到就按这次读到的装窗、不重读。
    let delayedOnce = false;
    main.hooks.onSave = async () => {
      if (delayedOnce || !useStudioStore.getState().chapterSwitchLoading) return;
      delayedOnce = true;
      await new Promise<void>((resolve) => { setTimeout(resolve, 70_000); });
    };
    let reads = 0;
    main.hooks.beforeRead = async () => {
      if (reads++ > 0) return;
      // 读在途时旧窗口又提交一笔:卡在提交之后、排项目闸之前,60 秒才落盘。
      let delayed = 0;
      main.hooks.transport = async () => { if (delayed++ === 0) await new Promise<void>((resolve) => { setTimeout(resolve, 60_000); }); };
      useStudioStore.setState({ sourceBible: "edit while the switched chapter window is being read" });
    };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const switching = useStudioStore.getState().switchChapter("chapter-002"); pending.push(switching);
      await vi.advanceTimersByTimeAsync(70_000);
      // 第一段等完了:切章的读已发起;读在途时旧窗口又提交的那笔,读后复核接着等。
      expect.soft(main.read.mock.calls.length).toBe(2);
      expect.soft(useStudioStore.getState().chapterSwitchLoading).toBe(true);
      await vi.advanceTimersByTimeAsync(49_000);
      // 总共 119 秒:总预算还剩 1 秒,第二段还在等,界面仍锁在装载中。
      expect.soft(useStudioStore.getState().chapterSwitchLoading).toBe(true);
      expect.soft(useStudioStore.getState().activeChapterId).toBe("chapter-001");
      await vi.advanceTimersByTimeAsync(1_000);
      // 总共 120 秒:整次切章的总预算用完,按这次读到的装窗,不再等第二段、不重读。
      // 不直接 await switching:第二段若另有一份预算,await 会一直挂着;要的是断言失败,不是挂死。
      let installed = false;
      void switching.then(() => { installed = true; }, () => { installed = true; });
      for (let turn = 0; turn < 20 && !installed; turn += 1) await Promise.resolve();
      expect.soft(installed).toBe(true);
      if (installed) await switching;
      const switched = io.options?.getReadOwnership?.().read?.windowRead;
      expect.soft(switched?.activeChapterId).toBe("chapter-002");
      expect.soft(useStudioStore.getState().chapterSwitchLoading).toBe(false);
      expect.soft(useStudioStore.getState().activeChapterId).toBe("chapter-002");
      expect.soft(main.read.mock.calls.length).toBe(2);
    } finally {
      vi.useRealTimers();
    }
    // 读在途时旧窗口那笔要到 130 秒才落盘:不等它。
    pending.splice(0);
  });
  it("stops rereading once the reread limit passes, installing the last switched chapter window read", async () => {
    const main = gatedMain();
    vi.stubGlobal("window", { fileStorage: {
      readStudioWorkflowWindow: main.read, saveStudioWorkflowWindow: main.save, queryStudioWorkflowWindowSave: main.save,
    } });
    await hydrate();
    useStudioStore.setState({ sourceBible: "edit before the switch" });
    await settle();
    // 切章的每张读(首读 + 两次重读)进闸后卡住,等测试放行;放行前让旧窗口再落一笔,读完后复核链尾必变。
    const readEntered: Array<() => void> = [];
    const readGates: Array<() => void> = [];
    const entered = [0, 1, 2].map(() => {
      let enter!: () => void;
      const started = new Promise<void>((resolve) => { enter = resolve; });
      readEntered.push(enter); return started;
    });
    const gates = [0, 1, 2].map(() => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      readGates.push(release); releases.push(release); return gate;
    });
    let reads = 0;
    main.hooks.beforeRead = async () => { const nth = reads++; if (nth < 3) { readEntered[nth]!(); await gates[nth]; } };
    const switching = useStudioStore.getState().switchChapter("chapter-002"); pending.push(switching);
    for (let nth = 0; nth < 3; nth += 1) {
      await entered[nth];
      // 读在途时旧窗口又落一笔(等它提交并排上项目闸再放行这张读)。
      const saves = main.save.mock.calls.length;
      useStudioStore.setState({ sourceBible: `edit while switched chapter window read ${nth + 1} is in flight` });
      await vi.waitFor(() => { expect(main.save.mock.calls.length).toBe(saves + 1); });
      await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
      readGates[nth]!();
    }
    await switching;
    // 到上限装窗时旧窗口那笔刚落盘:新窗口首笔照原行为被拒(source-changed),这个窗口之后的保存在关链上同步失败。
    // 这里只看读的次数与装的是哪张:被拒的保存一装完窗就接住(afterEach 不等它们),免得悬成未处理的拒绝。
    const rejected = pending.splice(0);
    for (const done of rejected) void Promise.resolve(done).catch(() => undefined);
    const switched = io.options?.getReadOwnership?.().read?.windowRead;
    expect.soft(switched?.activeChapterId).toBe("chapter-002");
    // 水合 1 张 + 切章首读 1 张 + 重读 2 张:第三张读在途时旧窗口照样又落了一笔,但重读次数到上限就停,不再读。
    expect.soft(main.read.mock.calls.length).toBe(4);
    // 装窗的是最后读到的那张。
    expect.soft(switched?.readId).toBe(main.read.mock.calls.at(-1)![0].readId);
    expect.soft(useStudioStore.getState().activeChapterId).toBe("chapter-002");
    expect.soft(useStudioStore.getState().chapterSwitchLoading).toBe(false);
    // 等那些保存落定,确认接住了:到上限后新窗口的首笔确实是原行为(被拒),不是又读了一次。
    await Promise.all(rejected.map((done) => Promise.resolve(done).catch(() => undefined)));
    await settle().catch(() => undefined);
    for (const done of pending.splice(0)) void Promise.resolve(done).catch(() => undefined);
  });
});
