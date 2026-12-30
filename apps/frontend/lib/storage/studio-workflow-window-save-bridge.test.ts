import { afterEach, describe, expect, it, vi } from "vitest";
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowSaveQuery, StudioWorkflowWindowSaveRequest } from "@/types/studio-workflow-window";
import { novelChapterMirrorRelativePath } from "@/lib/studio/novel";
import { readStudioWorkflowWindowFromMain } from "./studio-workflow-window-bridge";
import { armStudioWorkflowActiveTarget, readChapterWindowAfterSettledSaves, settleStudioWorkflowWindowSave, submitStudioWorkflowWindowSave, StudioWorkflowWindowSaveFailure } from "./studio-workflow-window-save-bridge";

function receipt(request: StudioWorkflowWindowSaveQuery) {
  return { projectId: request.projectId, readId: request.readId, requestId: request.requestId,
    status: "published", cause: null, fingerprint: "a".repeat(64), reason: null, durable: false };
}

async function fixture() {
  const save = vi.fn(async (request: StudioWorkflowWindowSaveRequest): Promise<unknown> => receipt(request));
  const query = vi.fn(async (request: StudioWorkflowWindowSaveQuery): Promise<unknown> => receipt(request));
  const read = vi.fn(async (request: StudioWorkflowWindowReadRequest) => ({
    projectId: request.projectId, readId: request.readId, kind: "project-shards", activeChapterId: null,
    value: JSON.stringify({ state: { activeProjectId: request.projectId, activeChapterId: null }, version: 10 }),
    canonical: null, previousAgentWorkData: [], fingerprint: "b".repeat(64), sourceToken: "main-only-capability",
  }));
  const bridge = { readStudioWorkflowWindow: read, saveStudioWorkflowWindow: save, queryStudioWorkflowWindowSave: query };
  vi.stubGlobal("window", { fileStorage: bridge });
  const response = await readStudioWorkflowWindowFromMain("project-save");
  if (!response) throw new Error("Fixture read bridge is missing");
  return { response, save, query, read, bridge };
}

afterEach(() => vi.unstubAllGlobals());

describe("studio whole-window save bridge", () => {
  it("captures value, read, capability and request synchronously, and holds a second submit until the first lands", async () => {
    const f = await fixture();
    const pending: Array<{ request: StudioWorkflowWindowSaveRequest; resolve: (value: unknown) => void }> = [];
    f.save.mockImplementation((request) => new Promise((resolve) => { pending.push({ request, resolve }); }));
    const first = submitStudioWorkflowWindowSave(f.response, "first serialized payload");
    // 静止链的首笔同步派发:值、读、凭证、请求都是提交那一刻捕获的。
    expect(pending).toHaveLength(1);
    expect(pending[0]!.request).toMatchObject({ protocol: 1, value: "first serialized payload", predecessorRequestId: null,
      projectId: f.response.projectId, readId: f.response.readId, sourceToken: f.response.sourceToken });
    expect(Object.isFrozen(pending[0]!.request)).toBe(true);
    const second = submitStudioWorkflowWindowSave(f.response, "second serialized payload");
    // 首笔在途期间不逐个派发:第二笔暂存,等首笔落定。
    expect(pending).toHaveLength(1);
    let secondSettled = false;
    const observedSecond = second.then(() => { secondSettled = true; });
    await Promise.resolve();
    expect(secondSettled).toBe(false);
    pending[0]!.resolve(receipt(pending[0]!.request));
    await first;
    // 首笔落定后才发出,前驱是首笔,请求号是新的;第二笔自己还没落定。
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request).toMatchObject({ value: "second serialized payload", predecessorRequestId: pending[0]!.request.requestId });
    expect(pending[1]!.request.requestId).not.toBe(pending[0]!.request.requestId);
    expect(secondSettled).toBe(false);
    pending[1]!.resolve(receipt(pending[1]!.request));
    await observedSecond;
    const third = submitStudioWorkflowWindowSave(f.response, "third serialized payload");
    expect(pending[2]!.request.predecessorRequestId).toBe(pending[1]!.request.requestId);
    pending[2]!.resolve(receipt(pending[2]!.request));
    await third;
    expect(f.read).toHaveBeenCalledTimes(1);
    expect(f.query).not.toHaveBeenCalled();
  });

  it("captures bridge functions at submission and queries once after transport uncertainty without replay", async () => {
    const f = await fixture();
    f.save.mockRejectedValueOnce(new Error("transport lost after dispatch"));
    const saving = submitStudioWorkflowWindowSave(f.response, "fixed payload");
    const replacementQuery = vi.fn();
    Object.assign(f.bridge, { queryStudioWorkflowWindowSave: replacementQuery });
    await saving;
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.query).toHaveBeenCalledTimes(1);
    expect(replacementQuery).not.toHaveBeenCalled();
    const request = f.save.mock.calls[0]![0];
    expect(f.query.mock.calls[0]![0]).toEqual({ protocol: 1, projectId: request.projectId, readId: request.readId,
      sourceToken: request.sourceToken, requestId: request.requestId });
    expect(Object.isFrozen(f.query.mock.calls[0]![0])).toBe(true);
    expect(f.read).toHaveBeenCalledTimes(1);
  });

  it.each(["queued", "applying", "not-published", "conflict", "unknown"])("rejects %s and closes the source chain", async (status) => {
    const f = await fixture();
    f.save.mockImplementation(async (request) => ({ ...receipt(request), status, fingerprint: null, reason: "unconfirmed",
      cause: status === "queued" || status === "applying" ? null : "not-published" }));
    await expect(submitStudioWorkflowWindowSave(f.response, "one")).rejects.toThrow(status);
    expect(() => submitStudioWorkflowWindowSave(f.response, "two")).toThrow("closed");
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.query).not.toHaveBeenCalled();
    expect(f.read).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["project", { projectId: "another-project" }], ["read", { readId: "another-read" }],
    ["request", { requestId: "another-request" }], ["durability", { durable: true }],
    ["missing durability", { durable: undefined }], ["missing fingerprint", { fingerprint: null }],
    ["invalid fingerprint", { fingerprint: "not-sha256" }], ["published reason", { reason: "unexpected" }],
    ["invalid status", { status: "saved" }],
  ] as const)("rejects wrong %s receipt without query or reread", async (_name, patch) => {
    const f = await fixture();
    f.save.mockImplementation(async (request) => ({ ...receipt(request), ...patch }));
    await expect(submitStudioWorkflowWindowSave(f.response, "payload")).rejects.toThrow("receipt");
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.query).not.toHaveBeenCalled();
    expect(f.read).toHaveBeenCalledTimes(1);
  });

  it("rejects a held submit after a malformed predecessor receipt, without dispatching it, and closes the chain", async () => {
    const f = await fixture();
    const pending: Array<{ request: StudioWorkflowWindowSaveRequest; resolve: (value: unknown) => void }> = [];
    f.save.mockImplementation((request) => new Promise((resolve) => { pending.push({ request, resolve }); }));
    const first = submitStudioWorkflowWindowSave(f.response, "one");
    const second = submitStudioWorkflowWindowSave(f.response, "two");
    // 第二笔在途期间暂存,还没发出去。
    expect(pending).toHaveLength(1);
    const firstRejected = expect(first).rejects.toThrow("receipt");
    const secondRejected = expect(second).rejects.toThrow("receipt");
    pending[0]!.resolve({ ...receipt(pending[0]!.request), readId: "wrong" });
    await firstRejected;
    await secondRejected;
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(() => submitStudioWorkflowWindowSave(f.response, "three")).toThrow("closed");
  });

  it.each(["pending", "wrong", "rejected"])("keeps %s query outcome an observable failure", async (outcome) => {
    const f = await fixture();
    f.save.mockRejectedValueOnce(new Error("uncertain transport"));
    if (outcome === "rejected") f.query.mockRejectedValueOnce(new Error("query unavailable"));
    else f.query.mockImplementation(async (request) => outcome === "pending"
      ? { ...receipt(request), status: "applying", fingerprint: null }
      : { ...receipt(request), requestId: "other" });
    await expect(submitStudioWorkflowWindowSave(f.response, "payload")).rejects.toThrow();
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.query).toHaveBeenCalledTimes(1);
    expect(f.read).toHaveBeenCalledTimes(1);
  });

  it("fails closed when the capability exists but the whole-save bridge is missing", async () => {
    const f = await fixture();
    Object.assign(f.bridge, { saveStudioWorkflowWindow: undefined });
    expect(() => submitStudioWorkflowWindowSave(f.response, "payload")).toThrow("whole-save bridge");
    Object.assign(f.bridge, { saveStudioWorkflowWindow: f.save });
    expect(() => submitStudioWorkflowWindowSave(f.response, "later payload")).toThrow("closed");
    expect(f.save).not.toHaveBeenCalled();
    expect(f.query).not.toHaveBeenCalled();
  });

  it("does not accept a shape-only copy of the admitted source", async () => {
    const f = await fixture();
    expect(() => submitStudioWorkflowWindowSave({ ...f.response }, "payload")).toThrow("Unaccepted");
    expect(f.save).not.toHaveBeenCalled();
  });
});

describe("studio whole-window save receipt cause contract", () => {
  it.each([
    ["missing cause", (value: Record<string, unknown>) => { delete value.cause; }],
    ["unknown cause", (value: Record<string, unknown>) => { value.cause = "mystery-cause"; }],
    ["published with a cause", (value: Record<string, unknown>) => { value.cause = "not-published"; }],
    ["conflict with a null cause", (value: Record<string, unknown>) => {
      Object.assign(value, { status: "conflict", cause: null, fingerprint: null, reason: "unconfirmed" });
    }],
    ["not-published with a null cause", (value: Record<string, unknown>) => {
      Object.assign(value, { status: "not-published", cause: null, fingerprint: null, reason: "unconfirmed" });
    }],
  ])("rejects %s without querying or rereading", async (_name, patch) => {
    const f = await fixture();
    f.save.mockImplementation(async (request) => {
      const value: Record<string, unknown> = { ...receipt(request) };
      patch(value);
      return value;
    });
    await expect(submitStudioWorkflowWindowSave(f.response, "payload")).rejects.toThrow("receipt");
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.query).not.toHaveBeenCalled();
    expect(f.read).toHaveBeenCalledTimes(1);
  });

  it("throws a typed failure carrying the receipt's status, cause, reason and fingerprint", async () => {
    const f = await fixture();
    f.save.mockImplementation(async (request) => ({ ...receipt(request), status: "conflict", cause: "source-changed",
      fingerprint: null, reason: "external rewrite" }));
    const error: unknown = await submitStudioWorkflowWindowSave(f.response, "payload").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StudioWorkflowWindowSaveFailure);
    expect(error).toMatchObject({ status: "conflict", cause: "source-changed", reason: "external rewrite", fingerprint: null,
      message: "Studio window save conflict: external rewrite" });
  });
});

describe("studio whole-window save active target arming", () => {
  /** 带活动章的读窗口(活动章 chapter-1)。登记要求 response.activeChapterId 等于目标章;非空活动章的包须带章条目与正文文件证据。 */
  async function chapterFixture() {
    const chapterId = "chapter-1";
    const save = vi.fn(async (request: StudioWorkflowWindowSaveRequest): Promise<unknown> => receipt(request));
    const query = vi.fn(async (request: StudioWorkflowWindowSaveQuery): Promise<unknown> => receipt(request));
    const read = vi.fn(async (request: StudioWorkflowWindowReadRequest) => ({
      projectId: request.projectId, readId: request.readId, kind: "project-shards", activeChapterId: chapterId,
      value: JSON.stringify({ state: { activeProjectId: request.projectId, activeChapterId: chapterId,
        novelChapters: [{ id: chapterId, index: 1, title: "One", sourceText: "body" }] }, version: 10 }),
      canonical: { chapterId, relativePath: novelChapterMirrorRelativePath(1), raw: null },
      previousAgentWorkData: [], fingerprint: "b".repeat(64), sourceToken: "main-only-capability",
    }));
    const bridge = { readStudioWorkflowWindow: read, saveStudioWorkflowWindow: save, queryStudioWorkflowWindowSave: query };
    vi.stubGlobal("window", { fileStorage: bridge });
    const response = await readStudioWorkflowWindowFromMain("project-save");
    if (!response) throw new Error("Fixture read bridge is missing");
    return { response, save, query, read, bridge };
  }

  it("sends the armed activeTarget with the first save after registration and none with the save after its publication", async () => {
    const f = await chapterFixture();
    expect(armStudioWorkflowActiveTarget(f.response, "chapter-1")).toBe(true);
    await submitStudioWorkflowWindowSave(f.response, "first payload");
    await submitStudioWorkflowWindowSave(f.response, "second payload");
    expect(f.save).toHaveBeenCalledTimes(2);
    expect(f.save.mock.calls[0]![0].activeTarget).toEqual({ chapterId: "chapter-1" });
    expect(f.save.mock.calls[1]![0].activeTarget).toBeUndefined();
    expect(Object.hasOwn(f.save.mock.calls[1]![0], "activeTarget")).toBe(false);
  });

  it("refuses to arm a shape-only copy of an admitted read, leaving the admitted window's saves unarmed", async () => {
    const f = await chapterFixture();
    expect(armStudioWorkflowActiveTarget({ ...f.response }, "chapter-1")).toBe(false);
    await submitStudioWorkflowWindowSave(f.response, "later payload");
    expect(f.save.mock.calls[0]![0].activeTarget).toBeUndefined();
  });

  it("refuses to arm a read whose active chapter is not the named chapter, leaving its saves unarmed", async () => {
    const f = await chapterFixture();
    expect(armStudioWorkflowActiveTarget(f.response, "chapter-2")).toBe(false);
    await submitStudioWorkflowWindowSave(f.response, "later payload");
    expect(f.save.mock.calls[0]![0].activeTarget).toBeUndefined();
  });

  it("refuses to arm a read whose save chain is already closed", async () => {
    const f = await chapterFixture();
    f.save.mockImplementationOnce(async (request) => ({ ...receipt(request), status: "conflict", cause: "not-published", fingerprint: null, reason: "external rewrite" }));
    await expect(submitStudioWorkflowWindowSave(f.response, "failed payload")).rejects.toThrow("conflict");
    expect(armStudioWorkflowActiveTarget(f.response, "chapter-1")).toBe(false);
    // 链已关闭:之后的保存发不出去,也就没有带得上凭证的请求。
    expect(() => submitStudioWorkflowWindowSave(f.response, "later payload")).toThrow("closed");
    expect(f.save).toHaveBeenCalledTimes(1);
  });
});

describe("studio whole-window save chain settling", () => {
  it("returns null for a window that never saved and the tail request id once its submitted saves have landed", async () => {
    const f = await fixture();
    expect(await settleStudioWorkflowWindowSave(f.response)).toBe(null);
    await submitStudioWorkflowWindowSave(f.response, "landed payload");
    expect(await settleStudioWorkflowWindowSave(f.response)).toBe(f.save.mock.calls[0]![0].requestId);
    const pending: Array<{ request: StudioWorkflowWindowSaveRequest; resolve: (value: unknown) => void }> = [];
    f.save.mockImplementation((request) => new Promise((resolve) => { pending.push({ request, resolve }); }));
    const inFlight = submitStudioWorkflowWindowSave(f.response, "in-flight payload");
    const settling = settleStudioWorkflowWindowSave(f.response);
    // 链上还有在途的保存:只能给等静止的 promise,不能同步报一个链尾。
    if (!(settling instanceof Promise)) throw new Error("An in-flight save chain was reported as settled");
    let settled: string | null | undefined;
    const observed = settling.then((value) => { settled = value; return value; });
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBeUndefined();
    pending[0]!.resolve(receipt(pending[0]!.request));
    expect(await observed).toBe(pending[0]!.request.requestId);
    await inFlight;
  });

  it("counts a failed save as landed and returns its request id without throwing", async () => {
    const f = await fixture();
    f.save.mockImplementationOnce(async (request) => ({ ...receipt(request), status: "conflict", cause: "not-published", fingerprint: null, reason: "external rewrite" }));
    const failed = submitStudioWorkflowWindowSave(f.response, "failed payload").catch(() => undefined);
    expect(await settleStudioWorkflowWindowSave(f.response)).toBe(f.save.mock.calls[0]![0].requestId);
    await failed;
  });
});

describe("chapter switch read after the previous window's saves have settled", () => {
  function deferredSaves() {
    const pending: Array<{ request: StudioWorkflowWindowSaveRequest; resolve: (value: unknown) => void }> = [];
    return { pending, save: vi.fn((request: StudioWorkflowWindowSaveRequest): Promise<unknown> => new Promise((resolve) => { pending.push({ request, resolve }); })) };
  }

  it("reads in the same turn as the call when the previous window's save chain is still, returning that read", async () => {
    const f = await fixture();
    let reads = 0;
    // 旧链静止就不让出:调用返回之前读已经发起(切章的读照旧同步发起)。
    const switching = readChapterWindowAfterSettledSaves(f.response, async () => { reads += 1; return "window"; }, () => false);
    expect(reads).toBe(1);
    expect(await switching).toEqual({ loaded: "window" });
    expect(f.save).not.toHaveBeenCalled();
  });

  it("waits for the previous window's in-flight save before reading, then rereads when the previous window saves again across the read", async () => {
    const f = await fixture();
    const { pending, save } = deferredSaves();
    f.save.mockImplementation(save);
    const inFlight = submitStudioWorkflowWindowSave(f.response, "in-flight payload");
    const reads: string[] = [];
    const switching = readChapterWindowAfterSettledSaves(f.response, async () => {
      reads.push("read");
      // 读在途时旧窗口又落一笔:读完复核链尾必变。
      if (reads.length === 1) submitStudioWorkflowWindowSave(f.response, "across-the-read payload");
      return `window ${reads.length}`;
    }, () => false);
    // 旧链还有保存在途:还没读。
    expect(reads).toEqual([]);
    pending[0]!.resolve(receipt(pending[0]!.request));
    await inFlight;
    // 落定后才读;读在途时旧窗口那笔提交了,复核链尾要等它落定。
    await vi.waitFor(() => { expect(pending).toHaveLength(2); });
    pending[1]!.resolve(receipt(pending[1]!.request));
    expect(await switching).toEqual({ loaded: "window 2" });
    expect(reads).toEqual(["read", "read"]);
  });

  it("yields without reading once superseded while waiting for the previous window", async () => {
    const f = await fixture();
    const { pending, save } = deferredSaves();
    f.save.mockImplementation(save);
    const inFlight = submitStudioWorkflowWindowSave(f.response, "in-flight payload").catch(() => undefined);
    let superseded = false;
    let reads = 0;
    const switching = readChapterWindowAfterSettledSaves(f.response, async () => { reads += 1; return "window"; }, () => superseded);
    // 等旧链期间来了更新的切章:旧链一落定就让路,不再读。
    superseded = true;
    pending[0]!.resolve(receipt(pending[0]!.request));
    expect(await switching).toBe(null);
    expect(reads).toBe(0);
    await inFlight;
  });

  it("tells a read that returned null apart from yielding", async () => {
    // 读到的为 null(没有读窗口、盘上没有这章的分片)也算读到:门店照旧往下装窗,不能当成让路。
    expect(await readChapterWindowAfterSettledSaves(undefined, async () => null, () => false)).toEqual({ loaded: null });
  });
});
