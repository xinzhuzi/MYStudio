// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ pid: "retry-project" }));
// 保存桥整体用真实现,只让「登记凭证」在个别用例里按需失败(新读到的窗口实际上总能登记上)。
const bridgeState = vi.hoisted(() => ({ refuseArming: false }));
vi.mock("./studio-workflow-window-save-bridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./studio-workflow-window-save-bridge")>();
  return {
    ...actual,
    armStudioWorkflowActiveTarget: (
      response: Parameters<typeof actual.armStudioWorkflowActiveTarget>[0],
      chapterId: string,
    ) => (bridgeState.refuseArming ? false : actual.armStudioWorkflowActiveTarget(response, chapterId)),
  };
});

vi.mock("./indexed-db-storage", () => ({
  fileStorage: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => undefined), removeItem: vi.fn(async () => { throw new Error("deletion forbidden"); }) },
  writeFileStorageItem: vi.fn(async () => undefined),
}));
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({ activeProjectId: state.pid, projects: [{ id: state.pid }] }),
    persist: { hasHydrated: () => true },
  },
}));
vi.mock("@/stores/app/app-settings-store", () => ({ useAppSettingsStore: { getState: () => ({ resourceSharing: {} }) } }));

import {
  createStudioWorkflowShardedStorage,
  createStudioWorkflowWindowReadSource,
  type StudioWorkflowReadSource,
} from "./storage-project-sharded";
import { clearPersistenceFailure, getPersistenceFailures } from "./persistence-status";

const STORE = "studio-workflow-store";
const CHAPTER = "chapter-001";
const FAILURE_KEY = `write:_p/${state.pid}/studio-workflow/manifest`;
const BASELINE = "b".repeat(64);
const MOVED = "c".repeat(64);
const PUBLISHED = "d".repeat(64);

type Receipt = { projectId: string; readId: string; requestId: string; status: string; cause: string | null;
  fingerprint: string | null; reason: string | null; durable: false };

function envelope(text: string): string {
  return JSON.stringify({ state: {
    activeChapterId: CHAPTER,
    novelChapters: [{ id: CHAPTER, index: 1, title: "one", sourceText: "body" }],
    storyboards: [{ id: "s1", episodeId: CHAPTER, text }],
  }, version: 10 });
}

function chapterEnvelope(chapterId: string, text: string): string {
  return JSON.stringify({ state: {
    activeChapterId: chapterId,
    novelChapters: [{ id: CHAPTER, index: 1, title: "one", sourceText: "body" }, { id: "chapter-002", index: 2, title: "two", sourceText: "body" }],
    storyboards: [{ id: "s1", episodeId: CHAPTER, text }, { id: "s2", episodeId: "chapter-002", text }],
  }, version: 10 });
}

type ReadRequest = { projectId: string; readId: string; chapterId?: string };

function readResponse(request: ReadRequest, fingerprint: string, token: string, chapterId: string = CHAPTER) {
  return { projectId: request.projectId, readId: request.readId, kind: "project-shards" as const,
    value: chapterId === CHAPTER ? envelope("baseline") : chapterEnvelope(chapterId, "baseline"),
    activeChapterId: chapterId, previousAgentWorkData: [], canonical: { chapterId, relativePath: `novel/chapters/${chapterId}.md`, raw: null },
    fingerprint, sourceToken: token };
}

function receipt(
  request: { projectId: string; readId: string; requestId: string },
  status: string,
  cause: string | null,
  fingerprint: string | null = status === "published" ? PUBLISHED : null,
): Receipt {
  return { projectId: request.projectId, readId: request.readId, requestId: request.requestId, status, cause,
    fingerprint, reason: status === "published" ? null : "conflict", durable: false };
}

function fixture() {
  const read = vi.fn(async (request: ReadRequest) => readResponse(request, BASELINE, request.chapterId ? "token-2" : "token-1", request.chapterId));
  const save = vi.fn(async (request: { projectId: string; readId: string; requestId: string }) => receipt(request, "conflict", "not-published"));
  const query = vi.fn(async (request: { projectId: string; readId: string; requestId: string }) => receipt(request, "published", null));
  vi.stubGlobal("window", { fileStorage: { readStudioWorkflowWindow: read, saveStudioWorkflowWindow: save, queryStudioWorkflowWindowSave: query } });
  let source: StudioWorkflowReadSource | null = null;
  let adopted: unknown = null;
  let resaves = 0;
  let resaveEnabled = true;
  let nextValue = envelope("retried");
  let active: string | null = CHAPTER;
  const storage = createStudioWorkflowShardedStorage(STORE, {
    isHydrated: () => true,
    retryWaitMs: 20,
    onReadSource: (next) => { source = next; },
    getReadOwnership: () => ({ memory: source, read: source }),
    adoptRecoveredWindowRead: (fresh) => {
      adopted = fresh;
      source = createStudioWorkflowWindowReadSource(fresh);
    },
    requestResave: () => { resaves += 1; if (resaveEnabled) void Promise.resolve(storage.setItem(STORE, nextValue)).catch(() => undefined); },
    getActiveChapterId: () => active,
  });
  return { read, save, query, storage, source: () => source, adopted: () => adopted, resaves: () => resaves,
    setResaveEnabled: (value: boolean) => { resaveEnabled = value; },
    setNextValue: (value: string) => { nextValue = value; },
    setActiveChapter: (value: string | null) => { active = value; } };
}

function failure() {
  const entry = getPersistenceFailures().find((item) => item.key === FAILURE_KEY);
  if (!entry) throw new Error("Missing workflow save failure");
  return entry;
}

beforeEach(() => { state.pid = "retry-project"; });
afterEach(() => { for (const item of getPersistenceFailures()) clearPersistenceFailure(item.key); vi.unstubAllGlobals(); vi.clearAllMocks(); bridgeState.refuseArming = false; });

async function conflictOnce(f: ReturnType<typeof fixture>): Promise<void> {
  const raw = await f.storage.getItem(STORE);
  await expect(f.storage.setItem(STORE, envelope("first edit"))).rejects.toThrow("conflict");
  expect(raw).toBe(envelope("baseline"));
}

describe("studio workflow window save retry", () => {
  it("retries with a fresh read, adopts it and resaves the in-memory state", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    expect(first.retry).toBeTypeOf("function");
    expect(first.confirmMessage).toBeUndefined();
    f.save.mockImplementation(async (request) => receipt(request, "published", null));
    await first.retry!();
    expect(f.adopted()).toMatchObject({ fingerprint: BASELINE, sourceToken: "token-1" });
    expect(f.resaves()).toBe(1);
    expect(f.save).toHaveBeenCalledTimes(2);
    expect(getPersistenceFailures().find((item) => item.key === FAILURE_KEY)).toBeUndefined();
    // The adopted source is the chain's new source.
    await f.storage.setItem(STORE, envelope("after retry"));
    expect(f.save).toHaveBeenCalledTimes(3);
  });

  it("does not ask for confirmation while the disk fingerprint is unchanged", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    await first.retry!();
    expect(f.adopted()).not.toBeNull();
    expect(f.resaves()).toBe(1);
  });

  it("uses the failure-time disk fingerprint as the baseline after earlier saves published", async () => {
    const f = fixture();
    await f.storage.getItem(STORE);
    f.save.mockImplementation(async (request) => receipt(request, "published", null));
    await f.storage.setItem(STORE, envelope("published once"));
    // 第二笔失败时盘面停在上一次发布后的样子:回执带着失败时刻的盘面指纹。
    f.save.mockImplementation(async (request) => receipt(request, "conflict", "not-published", PUBLISHED));
    await expect(f.storage.setItem(STORE, envelope("second edit"))).rejects.toThrow("conflict");
    const failed = failure();
    expect(failed.retry).toBeTypeOf("function");
    expect(failed.confirmMessage).toBeUndefined();
    // 重读看到的盘面就是应用自己上一笔写下的那一份(指纹等于失败时刻),不该再要确认。
    f.read.mockImplementation(async (request) => readResponse(request, PUBLISHED, "token-2"));
    f.save.mockImplementation(async (request) => receipt(request, "published", null));
    await failed.retry!();
    expect(f.adopted()).toMatchObject({ fingerprint: PUBLISHED, sourceToken: "token-2" });
    expect(f.resaves()).toBe(1);
    expect(getPersistenceFailures().find((item) => item.key === FAILURE_KEY)).toBeUndefined();
  });

  it("turns into an explicit confirmation, without writing, when the disk moved again", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    f.read.mockImplementation(async (request) => readResponse(request, MOVED, "token-2"));
    await first.retry!();
    const second = failure();
    expect(f.resaves()).toBe(0);
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(second.confirmMessage).toBe("盘上有别的改动，继续会把盘上这一份覆盖掉。");
    expect(second.confirmRetry).toBeTypeOf("function");
    f.save.mockImplementation(async (request) => receipt(request, "published", null));
    await second.confirmRetry!();
    expect(f.adopted()).toMatchObject({ fingerprint: MOVED, sourceToken: "token-2" });
    expect(f.resaves()).toBe(1);
    expect(f.save).toHaveBeenCalledTimes(2);
    expect(getPersistenceFailures().find((item) => item.key === FAILURE_KEY)).toBeUndefined();
  });

  it("retries through the in-memory active chapter when it diverges from the persisted one", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    f.setActiveChapter("chapter-002");
    f.setNextValue(chapterEnvelope("chapter-002", "edited in chapter two"));
    f.save.mockImplementation(async (request) => receipt(request, "published", null));
    await first.retry!();
    // The first save failed without a credential; by retry time the in-memory active chapter is another one.
    // The retry reads that chapter's window and the resave carries its credential, like the first save after a switch.
    expect(f.read.mock.calls.at(-1)![0]).toMatchObject({ chapterId: "chapter-002" });
    expect(f.adopted()).toMatchObject({ activeChapterId: "chapter-002", sourceToken: "token-2" });
    expect(f.resaves()).toBe(1);
    expect(f.save.mock.calls[0]![0]).not.toHaveProperty("activeTarget");
    expect(f.save.mock.calls[1]![0]).toMatchObject({ activeTarget: { chapterId: "chapter-002" } });
    expect(getPersistenceFailures().find((item) => item.key === FAILURE_KEY)).toBeUndefined();
  });

  it("asks for confirmation first, without writing, when the disk also moved and the active chapter diverged", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    f.setActiveChapter("chapter-002");
    f.read.mockImplementation(async (request) => readResponse(request, request.chapterId ? MOVED : BASELINE, request.chapterId ? "token-2" : "token-1", request.chapterId));
    await first.retry!();
    const second = failure();
    expect(f.resaves()).toBe(0);
    expect(f.adopted()).toBeNull();
    expect(second.confirmMessage).toBe("盘上有别的改动，继续会把盘上这一份覆盖掉。");
    f.save.mockImplementation(async (request) => receipt(request, "published", null));
    await second.confirmRetry!();
    expect(f.adopted()).toMatchObject({ fingerprint: MOVED, sourceToken: "token-2", activeChapterId: "chapter-002" });
    expect(f.resaves()).toBe(1);
    expect(f.save.mock.calls.at(-1)![0]).toMatchObject({ activeTarget: { chapterId: "chapter-002" } });
    expect(getPersistenceFailures().find((item) => item.key === FAILURE_KEY)).toBeUndefined();
  });

  it("refuses, without writing, when the switched chapter's window cannot be read", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    f.setActiveChapter("chapter-002");
    f.read.mockImplementation(async (request) => {
      if (request.chapterId === "chapter-002") throw new Error("chapter window unavailable");
      return readResponse(request, BASELINE, "token-1");
    });
    await first.retry!();
    expect(f.adopted()).toBeNull();
    expect(f.resaves()).toBe(0);
    const after = failure();
    expect(after.retry).toBeUndefined();
    expect(after.confirmRetry).toBeUndefined();
    expect(after.message).toContain("章节");
  });

  it("refuses, without writing, when the credential cannot be armed on the switched chapter's window", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    f.setActiveChapter("chapter-002");
    // A freshly read window always arms in practice; the refusal branch is pinned by forcing arming to fail.
    bridgeState.refuseArming = true;
    await first.retry!();
    expect(f.read.mock.calls.at(-1)![0]).toMatchObject({ chapterId: "chapter-002" });
    expect(f.adopted()).toBeNull();
    expect(f.resaves()).toBe(0);
    const after = failure();
    expect(after.retry).toBeUndefined();
    expect(after.confirmRetry).toBeUndefined();
    expect(after.message).toContain("章节");
  });

  it("does not adopt the switched chapter's window when the project source changed while it was being read", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    f.setActiveChapter("chapter-002");
    f.read.mockImplementation(async (request) => {
      if (request.chapterId !== "chapter-002") return readResponse(request, BASELINE, "token-1");
      await f.storage.getItem(STORE);
      return readResponse(request, BASELINE, "token-2", request.chapterId);
    });
    await first.retry!();
    const after = failure();
    expect(f.adopted()).toBeNull();
    expect(f.resaves()).toBe(0);
    expect(after.message).toContain("无法再保存");
  });

  it("refuses, without reading a chapter window, when there is no in-memory active chapter", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    f.setActiveChapter(null);
    await first.retry!();
    expect(f.read.mock.calls.at(-1)![0]).not.toHaveProperty("chapterId");
    expect(f.adopted()).toBeNull();
    expect(f.resaves()).toBe(0);
    const after = failure();
    expect(after.retry).toBeUndefined();
    expect(after.message).toContain("章节");
  });

  it("does not read or write after the project switched, and offers no retry", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    const readsBefore = f.read.mock.calls.length;
    state.pid = "other-project";
    await first.retry!();
    const after = failure();
    expect(f.read).toHaveBeenCalledTimes(readsBefore);
    expect(f.resaves()).toBe(0);
    expect(after.retry).toBeUndefined();
    expect(after.message).toContain("无法再保存");
  });

  it("asks for confirmation up front for an external rewrite", async () => {
    const f = fixture();
    await f.storage.getItem(STORE);
    f.save.mockImplementation(async (request) => receipt(request, "conflict", "source-changed"));
    await expect(f.storage.setItem(STORE, envelope("rewrite"))).rejects.toThrow("conflict");
    const external = failure();
    expect(external.retry).toBeUndefined();
    expect(external.confirmMessage).toBe("盘上有别的改动，继续会把盘上这一份覆盖掉。");
    expect(external.confirmRetry).toBeTypeOf("function");
    expect(f.resaves()).toBe(0);
    f.save.mockImplementation(async (request) => receipt(request, "published", null));
    await external.confirmRetry!();
    expect(f.resaves()).toBe(1);
    expect(f.save).toHaveBeenCalledTimes(2);
  });

  it("keeps the fatal classification when a follow-up save hits the closed chain", async () => {
    const f = fixture();
    await f.storage.getItem(STORE);
    f.save.mockImplementation(async (request) => receipt(request, "unknown", "unknown-image"));
    await expect(f.storage.setItem(STORE, envelope("fatal"))).rejects.toThrow("unknown");
    const fatal = failure();
    expect(fatal.message).toContain("重启会丢编辑");
    await expect(f.storage.setItem(STORE, envelope("after fatal"))).rejects.toThrow("closed");
    const after = failure();
    expect(after.message).toBe(fatal.message);
    expect(after.retry).toBeUndefined();
    expect(after.confirmRetry).toBeUndefined();
  });

  it("replaces a stale retry with a fatal receipt on a fresh source", async () => {
    const f = fixture();
    await conflictOnce(f);
    expect(failure().retry).toBeTypeOf("function");
    await f.storage.getItem(STORE);
    f.save.mockImplementation(async (request) => receipt(request, "unknown", "unknown-image"));
    await expect(f.storage.setItem(STORE, envelope("fatal later"))).rejects.toThrow("unknown");
    const after = failure();
    expect(after.retry).toBeUndefined();
    expect(after.confirmRetry).toBeUndefined();
    expect(after.message).toContain("重启会丢编辑");
  });

  it("does not adopt the read when the project source changed while it was in flight", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    f.read.mockImplementationOnce(async (request) => {
      await f.storage.getItem(STORE);
      return readResponse(request, BASELINE, "token-late");
    });
    await first.retry!();
    const after = failure();
    expect(f.adopted()).toBeNull();
    expect(f.resaves()).toBe(0);
    expect(after.message).toContain("无法再保存");
  });

  it("keeps the retryable failure when a follow-up save hits the closed chain", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    expect(first.retry).toBeTypeOf("function");
    await expect(f.storage.setItem(STORE, envelope("second edit after conflict"))).rejects.toThrow("closed");
    const after = failure();
    expect(after.retry).toBeTypeOf("function");
    expect(after.message).toBe(first.message);
  });

  it("refuses to retry after the project was rehydrated (a new read source)", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    const resaves = f.resaves();
    await f.storage.getItem(STORE);
    await first.retry!();
    const after = failure();
    expect(f.resaves()).toBe(resaves);
    expect(after.retry).toBeUndefined();
    expect(after.confirmRetry).toBeUndefined();
    expect(after.message).toContain("无法再保存");
  });

  it("hands the retry back instead of hanging when the resave never reaches the window branch", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    f.setResaveEnabled(false);
    await first.retry!();
    const after = failure();
    expect(after.retry).toBeTypeOf("function");
    // The handed-back retry must use the adopted source as its baseline, not the stale pre-adopt one.
    f.setResaveEnabled(true);
    f.save.mockImplementation(async (request) => receipt(request, "published", null));
    await after.retry!();
    expect(f.resaves()).toBe(2);
    expect(getPersistenceFailures().find((item) => item.key === FAILURE_KEY)).toBeUndefined();
  });

  it("re-registers a retryable failure when the retry save fails again", async () => {
    const f = fixture();
    await conflictOnce(f);
    const first = failure();
    await first.retry!();
    const after = failure();
    expect(after.retry).toBeTypeOf("function");
    expect(after.message).toBe(first.message);
  });

  it("offers no retry for a fatal cause", async () => {
    const f = fixture();
    await f.storage.getItem(STORE);
    f.save.mockImplementation(async (request) => receipt(request, "unknown", "unknown-image"));
    await expect(f.storage.setItem(STORE, envelope("fatal"))).rejects.toThrow("unknown");
    const fatal = failure();
    expect(fatal.retry).toBeUndefined();
    expect(fatal.message).toContain("重启会丢编辑");
  });
});
