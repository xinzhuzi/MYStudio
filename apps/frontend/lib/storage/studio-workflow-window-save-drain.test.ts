import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  StudioWorkflowWindowReadRequest,
  StudioWorkflowWindowSaveQuery,
  StudioWorkflowWindowSaveRequest,
  StudioWorkflowWindowSaveResult,
} from "@/types/studio-workflow-window";
import type { StudioHeldDirtyNotice } from "@/types/studio-quit-save-handshake";
import { novelChapterMirrorRelativePath } from "@/lib/studio/novel";
import { readStudioWorkflowWindowFromMain } from "./studio-workflow-window-bridge";
import {
  armStudioWorkflowActiveTarget,
  drainStudioWorkflowWindowSaves,
  freezeStudioWorkflowWindowSaves,
  getFrozenStudioWorkflowSaveDrops,
  isStudioWorkflowWindowSaveFrozen,
  noteFrozenStudioWorkflowSaveDrop,
  resetFrozenStudioWorkflowSaveDrops,
  setStudioWorkflowHeldDirtyNotifier,
  settleStudioWorkflowWindowSave,
  submitStudioWorkflowWindowSave,
  unfreezeStudioWorkflowWindowSaves,
} from "./studio-workflow-window-save-bridge";

/**
 * 退出前保存握手在桥这一层的记账(design.md §3.3、§10.1 B1–B8):活链登记册、关闭冻结、排空、暂存通报。
 * 桩桥沿用合并那件的 fixture 手法;真适配器 + 真主进程的端到端在 studio-workflow-stale-window-save.test.ts(E1)。
 */

function receipt(request: StudioWorkflowWindowSaveQuery): StudioWorkflowWindowSaveResult {
  return { projectId: request.projectId, readId: request.readId, requestId: request.requestId,
    status: "published", cause: null, fingerprint: "a".repeat(64), reason: null, durable: false };
}

function conflict(request: StudioWorkflowWindowSaveQuery): StudioWorkflowWindowSaveResult {
  return { ...receipt(request), status: "conflict", cause: "not-published", fingerprint: null, reason: "external rewrite" };
}

type Pending = { request: StudioWorkflowWindowSaveRequest; resolve: (value: unknown) => void; reject: (error: unknown) => void };

async function fixture(options: { chapter?: boolean } = {}) {
  const chapterId = "chapter-1";
  const writes = vi.fn(async (_entry: unknown) => undefined);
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
  const response = await readStudioWorkflowWindowFromMain("quit-handshake-project");
  if (!response) throw new Error("Fixture read bridge is missing");
  return { response, save, query, read, bridge, writes };
}

function deferredSaves(f: Awaited<ReturnType<typeof fixture>>): Pending[] {
  const pending: Pending[] = [];
  f.save.mockImplementation((request) => new Promise((resolve, reject) => { pending.push({ request, resolve, reject }); }));
  return pending;
}

const farFuture = () => Date.now() + 60_000;

afterEach(() => {
  unfreezeStudioWorkflowWindowSaves();
  setStudioWorkflowHeldDirtyNotifier(null);
  resetFrozenStudioWorkflowSaveDrops();
  vi.unstubAllGlobals();
});

describe("quit-save handshake bookkeeping in the window save bridge", () => {
  it("B1 drains an in-flight x plus a held y: y is dispatched after x lands with x as predecessor and the drain resolves only after y settles", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    let ySettled = false;
    const x = submitStudioWorkflowWindowSave(f.response, "x");
    const y = submitStudioWorkflowWindowSave(f.response, "y").then(() => { ySettled = true; });
    expect(pending).toHaveLength(1);
    freezeStudioWorkflowWindowSaves();
    let drained = false;
    const drain = drainStudioWorkflowWindowSaves(farFuture()).then((report) => { drained = true; return report; });
    await Promise.resolve();
    expect(drained).toBe(false);
    pending[0]!.resolve(receipt(pending[0]!.request));
    await x;
    // 让微任务全部跑完:链尾落定、暂存的 y 已派发但还没落定——排空必须还在等。
    await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request).toMatchObject({ value: "y", predecessorRequestId: pending[0]!.request.requestId });
    expect(drained).toBe(false);
    pending[1]!.resolve(receipt(pending[1]!.request));
    const report = await drain;
    expect(ySettled).toBe(true);
    expect(report).toEqual({ outcome: "settled", chains: [{ projectId: f.response.projectId, readId: f.response.readId, inFlightRequestId: null, heldChars: 0, outcome: "settled" }] });
    await y;
    expect(f.save).toHaveBeenCalledTimes(2);
  });

  it("B2 a submit made after the freeze does not reach the save bridge: its caller resolves at once, the drop counter gains one entry with the right chars", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const x = submitStudioWorkflowWindowSave(f.response, "x");
    freezeStudioWorkflowWindowSaves();
    expect(isStudioWorkflowWindowSaveFrozen()).toBe(true);
    const z = submitStudioWorkflowWindowSave(f.response, "zzzz");
    expect(await z).toBeUndefined();
    expect(pending).toHaveLength(1);
    expect(getFrozenStudioWorkflowSaveDrops()).toEqual({ count: 1, chars: 4 });
    // 旧路整库写的丢弃也记在同一个计数上(包装器调)。
    resetFrozenStudioWorkflowSaveDrops();
    noteFrozenStudioWorkflowSaveDrop(123);
    expect(getFrozenStudioWorkflowSaveDrops()).toEqual({ count: 1, chars: 123 });
    pending[0]!.resolve(receipt(pending[0]!.request));
    await x;
    // 链已静止、离开了活链登记册:排空报空。
    expect(await drainStudioWorkflowWindowSaves(farFuture())).toEqual({ outcome: "settled", chains: [] });
    unfreezeStudioWorkflowWindowSaves();
    expect(isStudioWorkflowWindowSaveFrozen()).toBe(false);
    const after = submitStudioWorkflowWindowSave(f.response, "after");
    expect(pending).toHaveLength(2);
    pending[1]!.resolve(receipt(pending[1]!.request));
    await after;
  });

  it("B3 an in-flight failure is reported as failed with the receipt's status/cause/reason, and the held caller is rejected", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const x = submitStudioWorkflowWindowSave(f.response, "x");
    const h = submitStudioWorkflowWindowSave(f.response, "h");
    const hFailed = h.catch((error: unknown) => error);
    freezeStudioWorkflowWindowSaves();
    const drain = drainStudioWorkflowWindowSaves(farFuture());
    pending[0]!.resolve(conflict(pending[0]!.request));
    await expect(x).rejects.toThrow("conflict");
    expect(await hFailed).toBeInstanceOf(Error);
    expect(await drain).toEqual({ outcome: "settled", chains: [{ projectId: f.response.projectId, readId: f.response.readId, inFlightRequestId: null, heldChars: 0, outcome: "failed", status: "conflict", cause: "not-published", reason: "external rewrite" }] });
  });

  it("B4 when the deadline comes first the drain reports timeout with the held chars and the in-flight request id, and later dispatch is unaffected", async () => {
    const f = await fixture();
    const pending = deferredSaves(f);
    const x = submitStudioWorkflowWindowSave(f.response, "x");
    const y = submitStudioWorkflowWindowSave(f.response, "yyy");
    freezeStudioWorkflowWindowSaves();
    const report = await drainStudioWorkflowWindowSaves(Date.now() + 30);
    expect(report.outcome).toBe("timeout");
    expect(report.chains).toHaveLength(1);
    expect(report.chains[0]).toMatchObject({ projectId: f.response.projectId, readId: f.response.readId, inFlightRequestId: pending[0]!.request.requestId, heldChars: 3, outcome: "timeout" });
    // 已经过期的截止:同步就回 timeout。
    expect((await drainStudioWorkflowWindowSaves(Date.now() - 1)).outcome).toBe("timeout");
    pending[0]!.resolve(receipt(pending[0]!.request));
    await x;
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request.value).toBe("yyy");
    pending[1]!.resolve(receipt(pending[1]!.request));
    await y;
  });

  it("B5 a quiescent chain and a closed chain both leave the live registry; draining over quiescent chains returns an empty list", async () => {
    const f = await fixture();
    await submitStudioWorkflowWindowSave(f.response, "a");
    expect(await drainStudioWorkflowWindowSaves(farFuture())).toEqual({ outcome: "settled", chains: [] });
    // 静止链上排空很快返回,不再等截止。
    const started = Date.now();
    expect(await drainStudioWorkflowWindowSaves(Date.now() + 5_000)).toEqual({ outcome: "settled", chains: [] });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(settleStudioWorkflowWindowSave(f.response) instanceof Promise).toBe(false);

    const g = await fixture();
    g.save.mockImplementation(async (request) => conflict(request));
    await expect(submitStudioWorkflowWindowSave(g.response, "b")).rejects.toThrow("conflict");
    expect(await drainStudioWorkflowWindowSaves(farFuture())).toEqual({ outcome: "settled", chains: [] });
    // 没有在途的链:同步给出,不让出。
    expect(settleStudioWorkflowWindowSave(g.response) instanceof Promise).toBe(false);

    // 关链的另一条路:链尾在途时桥缺席,提交当场关链——链立刻出登记册,排空不等那笔注定被拒的尾巴。
    const h = await fixture();
    const hung = deferredSaves(h);
    const inFlight = submitStudioWorkflowWindowSave(h.response, "x").catch(() => undefined);
    Object.assign(h.bridge, { saveStudioWorkflowWindow: undefined });
    expect(() => submitStudioWorkflowWindowSave(h.response, "y")).toThrow(/bridge/);
    const closedStarted = Date.now();
    expect(await drainStudioWorkflowWindowSaves(farFuture())).toEqual({ outcome: "settled", chains: [] });
    expect(Date.now() - closedStarted).toBeLessThan(1_000);
    hung[0]!.resolve(conflict(hung[0]!.request));
    await inFlight;
  });

  it("B6 held notices: held when the slot is filled (project, read, chars, never the token) and cleared on each of the four clearing paths", async () => {
    const notices: StudioHeldDirtyNotice[] = [];
    setStudioWorkflowHeldDirtyNotifier((notice) => notices.push(notice));
    const expected = { projectId: expect.any(String), readId: expect.any(String) };

    // 路一:被派发。
    let f = await fixture(); let pending = deferredSaves(f);
    const a1 = submitStudioWorkflowWindowSave(f.response, "x"); const a2 = submitStudioWorkflowWindowSave(f.response, "yy");
    expect(notices).toEqual([{ phase: "held", ...expected, chars: 2 }]);
    expect(JSON.stringify(notices)).not.toContain("main-only-capability");
    pending[0]!.resolve(receipt(pending[0]!.request)); await a1;
    pending[1]!.resolve(receipt(pending[1]!.request)); await a2;
    expect(notices.map((n) => n.phase)).toEqual(["held", "cleared"]);
    expect(notices[1]).toEqual({ phase: "cleared", projectId: f.response.projectId, readId: f.response.readId });

    // 路二:被并掉(暂存值等于链尾在途的值)。
    notices.length = 0; f = await fixture(); pending = deferredSaves(f);
    const b1 = submitStudioWorkflowWindowSave(f.response, "X"); const b2 = submitStudioWorkflowWindowSave(f.response, "H"); const b3 = submitStudioWorkflowWindowSave(f.response, "X");
    pending[0]!.resolve(receipt(pending[0]!.request)); await Promise.all([b1, b2, b3]);
    expect(notices.map((n) => n.phase)).toEqual(["held", "held", "cleared"]);
    expect(f.save).toHaveBeenCalledTimes(1);

    // 路三:被带凭证的提交取代。
    notices.length = 0; f = await fixture({ chapter: true }); pending = deferredSaves(f);
    const c1 = submitStudioWorkflowWindowSave(f.response, "X"); const c2 = submitStudioWorkflowWindowSave(f.response, "H");
    expect(armStudioWorkflowActiveTarget(f.response, "chapter-1")).toBe(true);
    const c3 = submitStudioWorkflowWindowSave(f.response, "C");
    pending[0]!.resolve(receipt(pending[0]!.request)); await c1;
    pending[1]!.resolve(receipt(pending[1]!.request)); await Promise.all([c2, c3]);
    expect(notices.map((n) => n.phase)).toEqual(["held", "cleared"]);

    // 路四:关链(链尾失败)。
    notices.length = 0; f = await fixture(); pending = deferredSaves(f);
    const d1 = submitStudioWorkflowWindowSave(f.response, "x").catch(() => undefined); const d2 = submitStudioWorkflowWindowSave(f.response, "h").catch(() => undefined);
    pending[0]!.resolve(conflict(pending[0]!.request)); await Promise.all([d1, d2]);
    expect(notices.map((n) => n.phase)).toEqual(["held", "cleared"]);
  });

  it("B7 the freeze flag does not change the four-step decisions: with the flag off the same sequences coalesce exactly as before", async () => {
    expect(isStudioWorkflowWindowSaveFrozen()).toBe(false);
    // 复用合并那件的桩序列:有暂存先比暂存、再比链尾、链静止比最近发布值。
    const f = await fixture(); const pending = deferredSaves(f);
    const inFlight = submitStudioWorkflowWindowSave(f.response, "X");
    const held = submitStudioWorkflowWindowSave(f.response, "H");
    const back = submitStudioWorkflowWindowSave(f.response, "X");
    pending[0]!.resolve(receipt(pending[0]!.request));
    await Promise.all([inFlight, held, back]);
    expect(pending).toHaveLength(1);
    const again = submitStudioWorkflowWindowSave(f.response, "X");
    expect(pending).toHaveLength(1);
    await again;
    const next = submitStudioWorkflowWindowSave(f.response, "N");
    expect(pending).toHaveLength(2);
    expect(pending[1]!.request).toMatchObject({ value: "N", predecessorRequestId: pending[0]!.request.requestId });
    pending[1]!.resolve(receipt(pending[1]!.request));
    await next;
    // 冻结位开过一次(期间没有提交)再关掉:判定次序不变。
    freezeStudioWorkflowWindowSaves(); unfreezeStudioWorkflowWindowSaves();
    const last = submitStudioWorkflowWindowSave(f.response, "N");
    expect(pending).toHaveLength(2);
    await last;
    expect(f.save).toHaveBeenCalledTimes(2);
    expect(getFrozenStudioWorkflowSaveDrops()).toEqual({ count: 0, chars: 0 });
  });

  it("B8 the registry never lies: in-flight x, held h, resubmit x — the held slot now equals the tail's value, and the notice sequence ends cleared", async () => {
    const notices: StudioHeldDirtyNotice[] = [];
    setStudioWorkflowHeldDirtyNotifier((notice) => notices.push(notice));
    const f = await fixture(); const pending = deferredSaves(f);
    const inFlight = submitStudioWorkflowWindowSave(f.response, "x");
    const held = submitStudioWorkflowWindowSave(f.response, "h");
    const back = submitStudioWorkflowWindowSave(f.response, "x");
    expect(notices.map((n) => [n.phase, n.chars])).toEqual([["held", 1], ["held", 1]]);
    freezeStudioWorkflowWindowSaves();
    const drain = drainStudioWorkflowWindowSaves(farFuture());
    pending[0]!.resolve(receipt(pending[0]!.request));
    await Promise.all([inFlight, held, back]);
    expect(await drain).toEqual({ outcome: "settled", chains: [{ projectId: f.response.projectId, readId: f.response.readId, inFlightRequestId: null, heldChars: 0, outcome: "settled" }] });
    expect(notices.map((n) => n.phase)).toEqual(["held", "held", "cleared"]);
    // 第二条 held 是「取代」(槽里还是一笔),不是又开一笔:按读窗口记开关,收尾必须全关。
    const open = new Set<string>();
    for (const n of notices) { const key = `${n.projectId}/${n.readId}`; if (n.phase === "held") open.add(key); else open.delete(key); }
    expect([...open]).toEqual([]);
    expect(f.save).toHaveBeenCalledTimes(1);
  });
});
