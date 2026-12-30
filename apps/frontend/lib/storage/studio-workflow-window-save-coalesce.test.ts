import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  StudioWorkflowWindowReadRequest,
  StudioWorkflowWindowSaveQuery,
  StudioWorkflowWindowSaveRequest,
  StudioWorkflowWindowSaveResult,
} from "@/types/studio-workflow-window";
import type { DiagnosticsLogEntryInput } from "@/types/diagnostics";
import { novelChapterMirrorRelativePath } from "@/lib/studio/novel";
import { readStudioWorkflowWindowFromMain } from "./studio-workflow-window-bridge";
import {
  armStudioWorkflowActiveTarget,
  readChapterWindowAfterSettledSaves,
  settleStudioWorkflowWindowSave,
  submitStudioWorkflowWindowSave,
  StudioWorkflowWindowSaveFailure,
} from "./studio-workflow-window-save-bridge";

/**
 * 存盘请求合并(1230)的桥层用例:在途期间只留最新一笔、逐字节相同的提交不发出、被合并的请求随其后那一笔成败。
 * 主进程存盘服务不动,所以这里用桩桥钉渲染层这一侧的时序与结局;真适配器 + 真主进程的端到端在
 * studio-workflow-stale-window-save.test.ts(T13、T14)。
 */

function receipt(request: StudioWorkflowWindowSaveQuery): StudioWorkflowWindowSaveResult {
  return { projectId: request.projectId, readId: request.readId, requestId: request.requestId,
    status: "published", cause: null, fingerprint: "a".repeat(64), reason: null, durable: false };
}

function conflict(request: StudioWorkflowWindowSaveQuery): StudioWorkflowWindowSaveResult {
  return { ...receipt(request), status: "conflict", cause: "not-published", fingerprint: null, reason: "external rewrite" };
}

type Pending = { request: StudioWorkflowWindowSaveRequest; resolve: (value: unknown) => void };

async function fixture(options: { chapter?: boolean } = {}) {
  const chapterId = "chapter-1";
  const writes = vi.fn(async (_entry: DiagnosticsLogEntryInput) => undefined);
  const save = vi.fn(async (request: StudioWorkflowWindowSaveRequest): Promise<unknown> => receipt(request));
  const query = vi.fn(async (request: StudioWorkflowWindowSaveQuery): Promise<unknown> => receipt(request));
  const read = vi.fn(async (request: StudioWorkflowWindowReadRequest) => ({
    projectId: request.projectId, readId: request.readId, kind: "project-shards" as const,
    activeChapterId: options.chapter ? chapterId : null,
    value: JSON.stringify({ state: { activeProjectId: request.projectId, activeChapterId: options.chapter ? chapterId : null,
      ...(options.chapter ? { novelChapters: [{ id: chapterId, index: 1, title: "One", sourceText: "body" }] } : {}) }, version: 10 }),
    canonical: options.chapter ? { chapterId, relativePath: novelChapterMirrorRelativePath(1), raw: null } : null,
    previousAgentWorkData: [], fingerprint: "b".repeat(64), sourceToken: "main-only-capability",
  }));
  const bridge = { readStudioWorkflowWindow: read, saveStudioWorkflowWindow: save, queryStudioWorkflowWindowSave: query };
  vi.stubGlobal("window", { fileStorage: bridge, diagnosticsLog: { write: writes } });
  const response = await readStudioWorkflowWindowFromMain("coalesce-project");
  if (!response) throw new Error("Fixture read bridge is missing");
  return { response, save, query, read, bridge, writes };
}

/** 让保存接口挂着不回,测试自己放行每一笔。 */
function deferredSaves(f: Awaited<ReturnType<typeof fixture>>): Pending[] {
  const pending: Pending[] = [];
  f.save.mockImplementation((request) => new Promise((resolve) => { pending.push({ request, resolve }); }));
  return pending;
}

/** 一笔 promise 在给定时限内落定了没有:落定了就报成功还是失败,没落定报 pending(用完清掉计时器)。 */
async function settledWithin(promise: Promise<unknown>, ms = 1000): Promise<"fulfilled" | "rejected" | "pending"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise.then(() => "fulfilled" as const, () => "rejected" as const),
      new Promise<"pending">((resolve) => { timer = setTimeout(() => resolve("pending"), ms); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const stillSettling = (promise: Promise<unknown>) => settledWithin(promise.then(() => undefined, () => undefined), 20);

afterEach(() => vi.unstubAllGlobals());

describe("window save coalescing: one in flight, at most one held", () => {
  it("holds every submit while the tail is in flight and dispatches only the latest one after it lands", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const first = submitStudioWorkflowWindowSave(f.response, "v1");
    const rest = ["v2", "v3", "v4", "v5"].map((value) => submitStudioWorkflowWindowSave(f.response, value));
    expect(pending).toHaveLength(1);
    pending[0]!.resolve(receipt(pending[0]!.request));
    await first;
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request).toMatchObject({ value: "v5", predecessorRequestId: pending[0]!.request.requestId });
    // 被取代的四笔都还没落定:它们随第 5 笔成败。
    expect(await Promise.all(rest.map((saving) => stillSettling(saving)))).toEqual(["pending", "pending", "pending", "pending"]);
    pending[1]!.resolve(receipt(pending[1]!.request));
    await Promise.all(rest);
    expect(f.save).toHaveBeenCalledTimes(2);
  });

  it("lets a submit identical to the in-flight tail ride on it, for better or for worse", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const first = submitStudioWorkflowWindowSave(f.response, "same");
    const joined = submitStudioWorkflowWindowSave(f.response, "same");
    expect(pending).toHaveLength(1);
    pending[0]!.resolve(receipt(pending[0]!.request));
    await Promise.all([first, joined]);
    expect(f.save).toHaveBeenCalledTimes(1);

    const g = await fixture();
    g.save.mockImplementation(async (request) => conflict(request));
    const failures: unknown[] = [];
    await Promise.all([
      submitStudioWorkflowWindowSave(g.response, "same").catch((error: unknown) => { failures.push(error); }),
      submitStudioWorkflowWindowSave(g.response, "same").catch((error: unknown) => { failures.push(error); }),
    ]);
    expect(g.save).toHaveBeenCalledTimes(1);
    expect(failures).toHaveLength(2);
    expect(failures[0]).toBeInstanceOf(StudioWorkflowWindowSaveFailure);
    expect(failures[1]).toBe(failures[0]);
  });

  it("settles a caller riding on the tail when the tail lands, even if a different submit is held behind it", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const first = submitStudioWorkflowWindowSave(f.response, "same");
    const joined = submitStudioWorkflowWindowSave(f.response, "same");
    const held = submitStudioWorkflowWindowSave(f.response, "later");
    pending[0]!.resolve(receipt(pending[0]!.request));
    // 随链尾的调用方在链尾发布时就落定:后面暂存的另一笔还没落定,也不该拖住它。
    await Promise.all([first, joined]);
    expect(await stillSettling(held)).toBe("pending");
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request.value).toBe("later");
    // 那一笔失败只连累它自己的调用方。
    pending[1]!.resolve(conflict(pending[1]!.request));
    await expect(held).rejects.toBeInstanceOf(StudioWorkflowWindowSaveFailure);
    expect(f.save).toHaveBeenCalledTimes(2);
  });

  it("folds a submit identical to the held one into the held slot", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const first = submitStudioWorkflowWindowSave(f.response, "a");
    const held = submitStudioWorkflowWindowSave(f.response, "b");
    const joined = submitStudioWorkflowWindowSave(f.response, "b");
    expect(pending).toHaveLength(1);
    pending[0]!.resolve(receipt(pending[0]!.request));
    await first;
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request.value).toBe("b");
    expect(await Promise.all([stillSettling(held), stillSettling(joined)])).toEqual(["pending", "pending"]);
    pending[1]!.resolve(receipt(pending[1]!.request));
    await Promise.all([held, joined]);
    expect(f.save).toHaveBeenCalledTimes(2);
  });

  it("closes a submit identical to the last published value as success without sending anything", async () => {
    const f = await fixture();
    await submitStudioWorkflowWindowSave(f.response, "a");
    const saves = f.save.mock.calls.length;
    await submitStudioWorkflowWindowSave(f.response, "a");
    expect(f.save.mock.calls.length).toBe(saves);
    expect(f.query).not.toHaveBeenCalled();
    expect(f.read).toHaveBeenCalledTimes(1);
  });

  it("does not drop a resubmission of an older published value while a different save is in flight", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const first = submitStudioWorkflowWindowSave(f.response, "a");
    pending[0]!.resolve(receipt(pending[0]!.request));
    await first;
    const second = submitStudioWorkflowWindowSave(f.response, "b");
    const back = submitStudioWorkflowWindowSave(f.response, "a");
    expect(pending).toHaveLength(2);
    pending[1]!.resolve(receipt(pending[1]!.request));
    await second;
    expect(pending).toHaveLength(3);
    expect(pending[2]!.request).toMatchObject({ value: "a", predecessorRequestId: pending[1]!.request.requestId });
    pending[2]!.resolve(receipt(pending[2]!.request));
    await back;
    expect(f.save).toHaveBeenCalledTimes(3);
  });

  it("settles a replaced held submit with the submit that replaced it", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const first = submitStudioWorkflowWindowSave(f.response, "x");
    const replaced = submitStudioWorkflowWindowSave(f.response, "y");
    const replacement = submitStudioWorkflowWindowSave(f.response, "z");
    pending[0]!.resolve(receipt(pending[0]!.request));
    await first;
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request.value).toBe("z");
    pending[1]!.resolve(receipt(pending[1]!.request));
    await Promise.all([replaced, replacement]);
    expect(f.save).toHaveBeenCalledTimes(2);

    const g = await fixture();
    const later = deferredSaves(g);
    const failures: unknown[] = [];
    const one = submitStudioWorkflowWindowSave(g.response, "x").catch((error: unknown) => { failures.push(error); });
    const two = submitStudioWorkflowWindowSave(g.response, "y").catch((error: unknown) => { failures.push(error); });
    const three = submitStudioWorkflowWindowSave(g.response, "z").catch((error: unknown) => { failures.push(error); });
    later[0]!.resolve(receipt(later[0]!.request));
    await one;
    later[1]!.resolve(conflict(later[1]!.request));
    await Promise.all([two, three]);
    expect(failures).toHaveLength(2);
    expect(failures[1]).toBe(failures[0]);
    expect(failures[0]).toBeInstanceOf(StudioWorkflowWindowSaveFailure);
    expect(() => submitStudioWorkflowWindowSave(g.response, "later")).toThrow("closed");
  });

  it("checks the held slot before the in-flight tail, so a return to the in-flight value replaces the held one", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const inFlight = submitStudioWorkflowWindowSave(f.response, "X");
    const held = submitStudioWorkflowWindowSave(f.response, "H");
    const back = submitStudioWorkflowWindowSave(f.response, "X");
    expect(pending).toHaveLength(1);
    expect(await stillSettling(held)).toBe("pending");
    pending[0]!.resolve(receipt(pending[0]!.request));
    await Promise.all([inFlight, held, back]);
    // 在途 X 发布后,暂存的 X 等于刚发布的值:并掉,不再派发 H。
    expect(pending).toHaveLength(1);
    expect(f.save).toHaveBeenCalledTimes(1);
  });

  it("dispatches a credentialed submit at once and lets it replace the held slot", async () => {
    const f = await fixture({ chapter: true });
    const pending = deferredSaves(f);
    const inFlight = submitStudioWorkflowWindowSave(f.response, "X");
    const held = submitStudioWorkflowWindowSave(f.response, "H");
    expect(armStudioWorkflowActiveTarget(f.response, "chapter-1")).toBe(true);
    const credentialed = submitStudioWorkflowWindowSave(f.response, "C");
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request).toMatchObject({ value: "C", predecessorRequestId: pending[0]!.request.requestId,
      activeTarget: { chapterId: "chapter-1" } });
    pending[0]!.resolve(receipt(pending[0]!.request));
    await inFlight;
    // 暂存值不再发出:它是更早的快照,不能排在凭证请求之后。
    expect(pending).toHaveLength(2);
    expect(await stillSettling(held)).toBe("pending");
    pending[1]!.resolve(receipt(pending[1]!.request));
    await Promise.all([held, credentialed]);
    expect(f.save).toHaveBeenCalledTimes(2);
    // 链尾值是 C:再提交 C 不发出。
    await submitStudioWorkflowWindowSave(f.response, "C");
    expect(f.save).toHaveBeenCalledTimes(2);
  });

  it("rejects every held and joined caller when the in-flight save fails, leaving nothing pending", async () => {
    const f = await fixture();
    f.save.mockImplementationOnce(async (request) => conflict(request));
    const failures: unknown[] = [];
    const observed = Promise.all([
      submitStudioWorkflowWindowSave(f.response, "x").catch((error: unknown) => { failures.push(error); }),
      submitStudioWorkflowWindowSave(f.response, "h").catch((error: unknown) => { failures.push(error); }),
      submitStudioWorkflowWindowSave(f.response, "h").catch((error: unknown) => { failures.push(error); }),
    ]);
    expect(await settledWithin(observed)).toBe("fulfilled");
    expect(failures).toHaveLength(3);
    expect(failures[0]).toBeInstanceOf(StudioWorkflowWindowSaveFailure);
    expect(failures[1]).toBe(failures[0]);
    expect(failures[2]).toBe(failures[0]);
    expect(() => submitStudioWorkflowWindowSave(f.response, "later")).toThrow("closed");
    expect(f.save).toHaveBeenCalledTimes(1);
  });

  it("always dispatches a held value that differs from the in-flight one once the tail lands", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const first = submitStudioWorkflowWindowSave(f.response, "x");
    const held = submitStudioWorkflowWindowSave(f.response, "y");
    pending[0]!.resolve(receipt(pending[0]!.request));
    await first;
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request).toMatchObject({ value: "y", predecessorRequestId: pending[0]!.request.requestId });
    pending[1]!.resolve(receipt(pending[1]!.request));
    await held;
  });

  it("keeps the chain unsettled while a value is held and until that value lands", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const first = submitStudioWorkflowWindowSave(f.response, "x");
    const held = submitStudioWorkflowWindowSave(f.response, "y");
    const settling = settleStudioWorkflowWindowSave(f.response);
    if (!(settling instanceof Promise)) throw new Error("A chain with a held value was reported as settled");
    pending[0]!.resolve(receipt(pending[0]!.request));
    await first;
    expect(await stillSettling(settling)).toBe("pending");
    expect(pending).toHaveLength(2);
    pending[1]!.resolve(receipt(pending[1]!.request));
    expect(await settling).toBe(pending[1]!.request.requestId);
    await held;
  });

  it("reads a switched chapter only after the previous window's held value has landed", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const inFlight = submitStudioWorkflowWindowSave(f.response, "in-flight payload");
    const held = submitStudioWorkflowWindowSave(f.response, "held payload");
    const savesAtRead: number[] = [];
    const switching = readChapterWindowAfterSettledSaves(f.response, async () => {
      savesAtRead.push(f.save.mock.calls.length);
      return "window";
    }, () => false);
    expect(await stillSettling(switching)).toBe("pending");
    pending[0]!.resolve(receipt(pending[0]!.request));
    await inFlight;
    expect(await stillSettling(switching)).toBe("pending");
    expect(pending).toHaveLength(2);
    pending[1]!.resolve(receipt(pending[1]!.request));
    expect(await switching).toEqual({ loaded: "window" });
    expect(savesAtRead).toEqual([2]);
    await held;
  });

  it("dispatches a held value through the bridge functions captured when it was submitted", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const first = submitStudioWorkflowWindowSave(f.response, "x");
    const held = submitStudioWorkflowWindowSave(f.response, "y");
    const replacement = vi.fn(async (request: StudioWorkflowWindowSaveRequest) => receipt(request));
    Object.assign(f.bridge, { saveStudioWorkflowWindow: replacement, queryStudioWorkflowWindowSave: replacement });
    pending[0]!.resolve(receipt(pending[0]!.request));
    await first;
    expect(pending).toHaveLength(2);
    expect(replacement).not.toHaveBeenCalled();
    pending[1]!.resolve(receipt(pending[1]!.request));
    await held;
  });

  it("rejects the held callers at once with the same error when a later submit closes the chain for a missing bridge", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const inFlight = submitStudioWorkflowWindowSave(f.response, "X");
    const held = submitStudioWorkflowWindowSave(f.response, "H");
    const failures: unknown[] = [];
    const observed = held.catch((error: unknown) => { failures.push(error); });
    Object.assign(f.bridge, { saveStudioWorkflowWindow: undefined });
    let thrown: unknown = undefined;
    try { submitStudioWorkflowWindowSave(f.response, "z"); } catch (error) { thrown = error; }
    expect(String(thrown)).toMatch(/whole-save bridge/);
    await observed;
    expect(failures).toEqual([thrown]);
    pending[0]!.resolve(receipt(pending[0]!.request));
    await inFlight;
    expect(pending).toHaveLength(1);
    expect(() => submitStudioWorkflowWindowSave(f.response, "later")).toThrow("closed");
  });

  it("never attaches a credential to a held value when it is dispatched", async () => {
    const f = await fixture({ chapter: true });
    const pending = deferredSaves(f);
    const first = submitStudioWorkflowWindowSave(f.response, "X");
    const held = submitStudioWorkflowWindowSave(f.response, "H");
    expect(armStudioWorkflowActiveTarget(f.response, "chapter-1")).toBe(true);
    pending[0]!.resolve(receipt(pending[0]!.request));
    await first;
    expect(pending).toHaveLength(2);
    expect(Object.hasOwn(pending[1]!.request, "activeTarget")).toBe(false);
    pending[1]!.resolve(receipt(pending[1]!.request));
    await held;
  });

  it("sends the first save of a fresh chain even when it equals the read window's own value", async () => {
    const f = await fixture();
    const envelope = f.response.value;
    if (typeof envelope !== "string") throw new Error("Fixture read value is missing");
    await submitStudioWorkflowWindowSave(f.response, envelope);
    expect(f.save).toHaveBeenCalledTimes(1);
  });

  it("dispatches a submit made the moment an earlier caller's promise resolves, instead of stranding it in the held slot", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const first = submitStudioWorkflowWindowSave(f.response, "x");
    const held = submitStudioWorkflowWindowSave(f.response, "y");
    pending[0]!.resolve(receipt(pending[0]!.request));
    await first;
    expect(pending).toHaveLength(2);
    // 暂存的 y 发布、它的调用方一醒来就在同一个微任务里提交 z:链此时必须已经静止,z 立即发出。
    const chained = held.then(() => submitStudioWorkflowWindowSave(f.response, "z"));
    pending[1]!.resolve(receipt(pending[1]!.request));
    await vi.waitFor(() => { expect(pending).toHaveLength(3); });
    expect(pending[2]!.request).toMatchObject({ value: "z", predecessorRequestId: pending[1]!.request.requestId });
    pending[2]!.resolve(receipt(pending[2]!.request));
    await chained;
    expect(f.save).toHaveBeenCalledTimes(3);
  });

  it("refuses a submit made the moment an earlier caller's save fails, because the chain is already closed", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const first = submitStudioWorkflowWindowSave(f.response, "x").catch((error: unknown) => error);
    const held = submitStudioWorkflowWindowSave(f.response, "y");
    let next: unknown = "not submitted";
    // 暂存的 y 在被拒后的第一个回调里就醒来提交 z(只隔一层,不多让微任务):那时链必须已经关闭。
    // 关链若晚一个微任务(比如挪到 .finally),多让一层就看不出来了。
    const woken = held.then(() => "held resolved", (error: unknown) => {
      try { void submitStudioWorkflowWindowSave(f.response, "z"); next = "submitted"; } catch (refused) { next = refused; }
      return error;
    });
    pending[0]!.resolve(conflict(pending[0]!.request));
    const failure = await first;
    expect(await woken).toBe(failure);
    expect(String(next)).toMatch(/closed/);
    expect(pending).toHaveLength(1);
  });
});

describe("window save coalescing with several credentialed requests in flight", () => {
  function credentialedTrio() {
    const armed = fixture({ chapter: true }).then(async (f) => {
      const pending = deferredSaves(f);
      expect(armStudioWorkflowActiveTarget(f.response, "chapter-1")).toBe(true);
      const a = submitStudioWorkflowWindowSave(f.response, "a");
      const b = submitStudioWorkflowWindowSave(f.response, "b");
      const c = submitStudioWorkflowWindowSave(f.response, "c");
      // 凭证登记在首笔发布之前对每一笔提交都生效:三笔都立即发出、都带凭证、前驱成链。
      expect(pending).toHaveLength(3);
      expect(pending.map((entry) => entry.request.value)).toEqual(["a", "b", "c"]);
      expect(pending.every((entry) => entry.request.activeTarget?.chapterId === "chapter-1")).toBe(true);
      expect(pending.map((entry) => entry.request.predecessorRequestId))
        .toEqual([null, pending[0]!.request.requestId, pending[1]!.request.requestId]);
      return { f, pending, a, b, c };
    });
    return armed;
  }

  it("keeps the chain unsettled until the last of the credentialed requests lands, then compares against that one", async () => {
    const { f, pending, a, b, c } = await credentialedTrio();
    pending[0]!.resolve(receipt(pending[0]!.request));
    await a;
    expect(await stillSettling(settleStudioWorkflowWindowSave(f.response) as Promise<string | null>)).toBe("pending");
    pending[1]!.resolve(receipt(pending[1]!.request));
    await b;
    expect(await stillSettling(settleStudioWorkflowWindowSave(f.response) as Promise<string | null>)).toBe("pending");
    pending[2]!.resolve(receipt(pending[2]!.request));
    await c;
    expect(await settleStudioWorkflowWindowSave(f.response)).toBe(pending[2]!.request.requestId);
    // 最近发布的是 c,不是更早落定的 a:再提交 a 不并掉。
    const again = submitStudioWorkflowWindowSave(f.response, "a");
    expect(pending).toHaveLength(4);
    expect(pending[3]!.request.value).toBe("a");
    pending[3]!.resolve(receipt(pending[3]!.request));
    await again;
  });

  it("waits for the tail of several in-flight requests before dispatching a value held behind them", async () => {
    const { f, pending, a, b, c } = await credentialedTrio();
    pending[0]!.resolve(receipt(pending[0]!.request));
    await a;
    // a 一发布登记就撤销,b、c 仍在途:这时候的非凭证提交进暂存。
    const held = submitStudioWorkflowWindowSave(f.response, "s");
    expect(pending).toHaveLength(3);
    pending[1]!.resolve(receipt(pending[1]!.request));
    await b;
    // b 落定不是链尾:不派发。
    expect(pending).toHaveLength(3);
    expect(await stillSettling(settleStudioWorkflowWindowSave(f.response) as Promise<string | null>)).toBe("pending");
    pending[2]!.resolve(receipt(pending[2]!.request));
    await c;
    expect(pending).toHaveLength(4);
    expect(pending[3]!.request).toMatchObject({ value: "s", predecessorRequestId: pending[2]!.request.requestId });
    expect(Object.hasOwn(pending[3]!.request, "activeTarget")).toBe(false);
    pending[3]!.resolve(receipt(pending[3]!.request));
    await held;
  });

  it("holds a resubmission of an earlier settled value instead of riding on the tail, so the disk ends at the latest", async () => {
    const { f, pending, a, b, c } = await credentialedTrio();
    pending[0]!.resolve(receipt(pending[0]!.request));
    await a;
    const back = submitStudioWorkflowWindowSave(f.response, "a");
    // 链尾是 c,值不同:不随链尾,进暂存。
    expect(pending).toHaveLength(3);
    pending[1]!.resolve(receipt(pending[1]!.request));
    await b;
    expect(pending).toHaveLength(3);
    pending[2]!.resolve(receipt(pending[2]!.request));
    await c;
    expect(pending).toHaveLength(4);
    expect(pending[3]!.request).toMatchObject({ value: "a", predecessorRequestId: pending[2]!.request.requestId });
    pending[3]!.resolve(receipt(pending[3]!.request));
    await back;
  });
});

describe("window save coalescing diagnostics", () => {
  it("logs one storage event per coalescing decision with its kind and the number of folded submits, and nothing sensitive", async () => {
    const f = await fixture({ chapter: true });
    const pending = deferredSaves(f);
    submitStudioWorkflowWindowSave(f.response, "a");
    submitStudioWorkflowWindowSave(f.response, "a");
    submitStudioWorkflowWindowSave(f.response, "h");
    submitStudioWorkflowWindowSave(f.response, "h");
    submitStudioWorkflowWindowSave(f.response, "h2");
    expect(armStudioWorkflowActiveTarget(f.response, "chapter-1")).toBe(true);
    const credentialed = submitStudioWorkflowWindowSave(f.response, "c");
    const kinds = () => f.writes.mock.calls.map(([entry]) => `${String(entry.context?.kind)}:${String(entry.context?.folded)}`).sort();
    // 暂存槽被取代时,随它走的等待方全算进去:h、h(并入)、h2 自己共 3 个调用方搭上了凭证请求。
    expect(kinds()).toEqual(["armed-replace:3", "held-join:0", "held-replace:2", "piggyback:0"]);
    pending[0]!.resolve(receipt(pending[0]!.request));
    pending[1]!.resolve(receipt(pending[1]!.request));
    await credentialed;
    await submitStudioWorkflowWindowSave(f.response, "c");
    expect(kinds()).toEqual(["armed-replace:3", "dedupe:0", "held-join:0", "held-replace:2", "piggyback:0"]);
    for (const [entry] of f.writes.mock.calls) {
      expect(entry).toMatchObject({ level: "info", category: "storage", operationId: "windowSaveCoalesced",
        context: { projectId: f.response.projectId, readId: f.response.readId } });
      expect(Object.keys(entry.context ?? {}).sort()).toEqual(["folded", "kind", "projectId", "readId"]);
      // 能力凭证与信封内容都不进日志。
      expect(JSON.stringify(entry)).not.toContain(f.response.sourceToken ?? "no-token");
      expect(JSON.stringify(entry)).not.toContain("h2");
    }
  });
});
