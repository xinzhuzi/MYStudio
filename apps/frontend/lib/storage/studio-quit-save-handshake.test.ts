import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DiagnosticsLogEntryInput } from "@/types/diagnostics";
import type { QuitSaveHandshakeAborted, QuitSaveHandshakeDeadline, QuitSaveHandshakeStart, StudioHeldDirtyNotice } from "@/types/studio-quit-save-handshake";
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowSaveQuery, StudioWorkflowWindowSaveRequest, StudioWorkflowWindowSaveResult } from "@/types/studio-workflow-window";

/**
 * 退出前保存握手的渲染层编排与包装器(design.md §3.3、§3.4、§10.1 R1–R9)。
 * 每条用例重置模块登记后先桩好 window.quitSaveHandshake 再动态 import——`ready` 是模块求值时发的。
 */

type Listener<T> = (payload: T) => void;

function receipt(request: StudioWorkflowWindowSaveQuery): StudioWorkflowWindowSaveResult {
  return { projectId: request.projectId, readId: request.readId, requestId: request.requestId, status: "published", cause: null, fingerprint: "a".repeat(64), reason: null, durable: false };
}

const loaded: Array<{ disposeQuitSaveHandshakeForTests(): void }> = [];

async function load(options: { bridge?: boolean } = {}) {
  // 每次加载都重新求值模块:订阅是在求值时绑到当时的 window.quitSaveHandshake 上的。
  vi.resetModules();
  const listeners: { start?: Listener<QuitSaveHandshakeStart>; deadline?: Listener<QuitSaveHandshakeDeadline>; aborted?: Listener<QuitSaveHandshakeAborted> } = {};
  const ready = vi.fn();
  const settled = vi.fn(async (_report: unknown) => ({ accepted: true }));
  const noteHeldDirty = vi.fn();
  const writes: DiagnosticsLogEntryInput[] = [];
  const pending: Array<{ request: StudioWorkflowWindowSaveRequest; resolve: (value: unknown) => void }> = [];
  const save = vi.fn((request: StudioWorkflowWindowSaveRequest) => new Promise<unknown>((resolve) => { pending.push({ request, resolve }); }));
  const query = vi.fn(async (request: StudioWorkflowWindowSaveQuery): Promise<unknown> => receipt(request));
  const read = vi.fn(async (request: StudioWorkflowWindowReadRequest) => ({
    projectId: request.projectId, readId: request.readId, kind: "project-shards" as const, activeChapterId: null,
    value: JSON.stringify({ state: { activeProjectId: request.projectId, activeChapterId: null }, version: 10 }),
    canonical: null, previousAgentWorkData: [], fingerprint: "b".repeat(64), sourceToken: "main-only-capability",
  }));
  vi.stubGlobal("window", {
    quitSaveHandshake: options.bridge === false ? undefined : {
      ready,
      settled,
      onStart: (listener: Listener<QuitSaveHandshakeStart>) => { listeners.start = listener; return () => undefined; },
      onDeadline: (listener: Listener<QuitSaveHandshakeDeadline>) => { listeners.deadline = listener; return () => undefined; },
      onAborted: (listener: Listener<QuitSaveHandshakeAborted>) => { listeners.aborted = listener; return () => undefined; },
    },
    fileStorage: { noteHeldDirty, readStudioWorkflowWindow: read, saveStudioWorkflowWindow: save, queryStudioWorkflowWindowSave: query },
    diagnosticsLog: { write: vi.fn(async (entry: DiagnosticsLogEntryInput) => { writes.push(entry); }) },
  });
  const mod = await import("./studio-quit-save-handshake");
  loaded.push(mod);
  const bridge = await import("./studio-workflow-window-save-bridge");
  const { readStudioWorkflowWindowFromMain } = await import("./studio-workflow-window-bridge");
  const response = await readStudioWorkflowWindowFromMain("quit-handshake-renderer");
  if (!response) throw new Error("fixture read missing");
  const start = (overrides: Partial<QuitSaveHandshakeStart> = {}) => {
    const payload: QuitSaveHandshakeStart = { handshakeId: "quit-save-1", deadlineAt: Date.now() + 30_000, hintAfterMs: 500, ...overrides };
    listeners.start!(payload);
    return payload;
  };
  return { mod, bridge, ready, settled, noteHeldDirty, writes, pending, save, response, listeners, start };
}

beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); });
afterEach(() => {
  for (const mod of loaded.splice(0)) mod.disposeQuitSaveHandshakeForTests();
  vi.unstubAllGlobals(); vi.useRealTimers();
});

describe("quit-save handshake: renderer orchestration", () => {
  it("R1 ready is sent synchronously when the module evaluates, before any setItem can run", async () => {
    const f = await load();
    expect(f.ready).toHaveBeenCalledTimes(1);
    const inner = vi.fn(async (_name: string, _value: unknown) => undefined);
    const storage = f.mod.withQuitSaveGuard({ setItem: inner }, { resave: () => undefined });
    await storage.setItem("k", "{}");
    expect(f.ready.mock.invocationCallOrder[0]!).toBeLessThan(inner.mock.invocationCallOrder[0]!);
    // 没有桥(非 Electron)也不抛。
    vi.resetModules();
    vi.stubGlobal("window", {});
    const bare = await import("./studio-quit-save-handshake");
    expect(typeof bare.withQuitSaveGuard).toBe("function");
  });

  it("R2 start freezes first, then drains; the report carries the same handshake id and the frozen drops", async () => {
    const f = await load();
    const x = f.bridge.submitStudioWorkflowWindowSave(f.response, "x");
    f.start();
    expect(f.bridge.isStudioWorkflowWindowSaveFrozen()).toBe(true);
    const dropped = f.bridge.submitStudioWorkflowWindowSave(f.response, "zz");
    await expect(dropped).resolves.toBeUndefined();
    expect(f.save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.settled).not.toHaveBeenCalled();
    f.pending[0]!.resolve(receipt(f.pending[0]!.request));
    await x;
    await vi.advanceTimersByTimeAsync(0);
    expect(f.settled).toHaveBeenCalledTimes(1);
    const report = f.settled.mock.calls[0]![0] as Record<string, any>;
    expect(report).toMatchObject({ handshakeId: "quit-save-1", outcome: "settled", writesInFlight: 0, frozenDropped: { count: 1, chars: 2 }, failedWrites: 0, persistenceFailures: 0 });
    expect(report.chains).toEqual([{ projectId: f.response.projectId, readId: f.response.readId, inFlightRequestId: null, heldChars: 0, outcome: "settled" }]);
  });

  it("R3 the drain also waits for the adapter's in-flight setItem to return", async () => {
    const f = await load();
    const inner = vi.fn((_name: string, _value: unknown) => new Promise<void>((resolve) => { (f as any).releaseWrite = resolve; }));
    const storage = f.mod.withQuitSaveGuard({ setItem: inner }, { resave: () => undefined });
    const writing = storage.setItem("k", "{}");
    expect(f.mod.quitSaveWritesInFlight()).toBe(1);
    f.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(f.settled).not.toHaveBeenCalled();
    (f as any).releaseWrite();
    await writing;
    await vi.advanceTimersByTimeAsync(10);
    expect(f.settled).toHaveBeenCalledTimes(1);
    expect((f.settled.mock.calls[0]![0] as Record<string, any>).outcome).toBe("settled");
    expect(f.mod.quitSaveWritesInFlight()).toBe(0);
  });

  it("R4 the deadline comes from main and a deadline message moves it: the drain keeps waiting, the UI's deadline follows", async () => {
    const f = await load();
    const t0 = Date.now();
    const x = f.bridge.submitStudioWorkflowWindowSave(f.response, "x");
    f.start({ deadlineAt: t0 + 30_000 });
    expect(f.mod.getQuitSaveUi().deadlineAt).toBe(t0 + 30_000);
    f.listeners.deadline!({ handshakeId: "quit-save-1", deadlineAt: t0 + 60_000 });
    expect(f.mod.getQuitSaveUi().deadlineAt).toBe(t0 + 60_000);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(f.settled).not.toHaveBeenCalled();
    f.pending[0]!.resolve(receipt(f.pending[0]!.request));
    await x;
    await vi.advanceTimersByTimeAsync(0);
    expect((f.settled.mock.calls[0]![0] as Record<string, any>).outcome).toBe("settled");
    expect(f.mod.getQuitSaveUi().phase).toBe("exiting");

    // 不顺延:截止到就按超时回报,快照带在途请求号。
    const g = await load();
    const y = g.bridge.submitStudioWorkflowWindowSave(g.response, "y");
    g.start({ deadlineAt: Date.now() + 30_000 });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(g.settled).toHaveBeenCalledTimes(1);
    const report = g.settled.mock.calls[0]![0] as Record<string, any>;
    expect(report.outcome).toBe("timeout");
    expect(report.chains).toEqual([{ projectId: g.response.projectId, readId: g.response.readId, inFlightRequestId: g.pending[0]!.request.requestId, heldChars: 0, outcome: "timeout" }]);
    g.pending[0]!.resolve(receipt(g.pending[0]!.request));
    await y;
  });

  it("R5 the guard counts adapter setItem in and out for both paths, including rejections, and never goes negative", async () => {
    const f = await load();
    const seen: number[] = [];
    let calls = 0;
    const inner = vi.fn((_name: string, _value: string) => {
      const index = ++calls;
      return new Promise<void>((_resolve, reject) => { seen.push(f.mod.quitSaveWritesInFlight()); setTimeout(() => (index === 2 ? reject(new Error("disk")) : _resolve()), 10); });
    });
    const storage = f.mod.withQuitSaveGuard({ setItem: inner }, { resave: () => undefined });
    const a = storage.setItem("k", "{}");
    const b = storage.setItem("k2", "{}");
    expect(f.mod.quitSaveWritesInFlight()).toBe(2);
    const bRejected = expect(b).rejects.toThrow("disk");
    await vi.advanceTimersByTimeAsync(10);
    await bRejected;
    await a;
    expect(f.mod.quitSaveWritesInFlight()).toBe(0);
    expect(seen).toEqual([1, 2]);
    // 内层同步抛:计数也减。
    const boom = f.mod.withQuitSaveGuard({ setItem: (_name: string, _value: unknown) => { throw new Error("sync"); } }, { resave: () => undefined });
    await expect(boom.setItem("k", "{}")).rejects.toThrow("sync");
    expect(f.mod.quitSaveWritesInFlight()).toBe(0);
  });

  it("R6 while frozen a setItem never reaches the inner storage and resolves at once; with nothing in flight the report says settled", async () => {
    const f = await load();
    const inner = vi.fn(async (_name: string, _value: unknown) => undefined);
    const storage = f.mod.withQuitSaveGuard({ setItem: inner }, { resave: () => undefined });
    await storage.setItem("k", "{}");
    expect(inner).toHaveBeenCalledTimes(1);
    f.start();
    await storage.setItem("k", "frozen-value");
    expect(inner).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.settled).toHaveBeenCalledTimes(1);
    expect(f.settled.mock.calls[0]![0]).toMatchObject({ outcome: "settled", chains: [], frozenDropped: { count: 1, chars: 12 } });
  });

  it("R7 aborted (matching id) unfreezes, later setItems reach the inner storage again, and resave runs exactly once", async () => {
    const f = await load();
    const resave = vi.fn();
    const inner = vi.fn(async (_name: string, _value: unknown) => undefined);
    const storage = f.mod.withQuitSaveGuard({ setItem: inner }, { resave });
    f.start();
    // 号不对的 aborted 不理。
    f.listeners.aborted!({ handshakeId: "quit-save-999", reason: "window-survived" });
    expect(f.bridge.isStudioWorkflowWindowSaveFrozen()).toBe(true);
    expect(resave).not.toHaveBeenCalled();
    f.listeners.aborted!({ handshakeId: "quit-save-1", reason: "window-survived" });
    expect(f.bridge.isStudioWorkflowWindowSaveFrozen()).toBe(false);
    expect(resave).toHaveBeenCalledTimes(1);
    await storage.setItem("k", "after");
    expect(inner).toHaveBeenCalledTimes(1);
    expect(f.mod.getQuitSaveUi()).toEqual({ phase: "idle", handshakeId: null, startedAt: 0, deadlineAt: 0, visible: false });
    expect(f.writes.some((entry) => entry.operationId === "quitSaveHandshakeAborted" && entry.level === "info")).toBe(true);
  });

  it("R8 self-release: 65 s after the report with no aborted and the window still open, the renderer unfreezes and resaves once (warn); an early handshake leaves the guard far from firing", async () => {
    const f = await load();
    const resave = vi.fn();
    f.mod.withQuitSaveGuard({ setItem: async (_name: string, _value: unknown) => undefined }, { resave });
    f.start();
    await vi.advanceTimersByTimeAsync(600);
    expect(f.settled).toHaveBeenCalledTimes(1);
    // 没有在途:回报立刻发出,提示延迟没到——卡片始终不显示,状态已是 exiting。
    expect(f.mod.getQuitSaveUi()).toEqual(expect.objectContaining({ phase: "exiting", visible: false }));
    // 回报之后 10 秒:还冻着(自保远未到点)。
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.bridge.isStudioWorkflowWindowSaveFrozen()).toBe(true);
    expect(resave).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(55_000);
    expect(f.bridge.isStudioWorkflowWindowSaveFrozen()).toBe(false);
    expect(resave).toHaveBeenCalledTimes(1);
    expect(f.writes.some((entry) => entry.operationId === "quitSaveHandshakeSelfRelease" && entry.level === "warn")).toBe(true);
    expect(f.mod.getQuitSaveUi().phase).toBe("idle");
  });

  it("R9 the UI state switches to exiting once the report is sent, and stays frozen and visible until aborted or close", async () => {
    const f = await load();
    f.mod.withQuitSaveGuard({ setItem: async (_name: string, _value: unknown) => undefined }, { resave: () => undefined });
    const x = f.bridge.submitStudioWorkflowWindowSave(f.response, "x");
    f.start({ hintAfterMs: 500 });
    expect(f.mod.getQuitSaveUi()).toMatchObject({ phase: "waiting", visible: false, handshakeId: "quit-save-1" });
    await vi.advanceTimersByTimeAsync(500);
    expect(f.mod.getQuitSaveUi()).toMatchObject({ phase: "waiting", visible: true });
    expect(f.settled).not.toHaveBeenCalled();
    f.pending[0]!.resolve(receipt(f.pending[0]!.request));
    await x;
    await vi.advanceTimersByTimeAsync(0);
    expect(f.settled).toHaveBeenCalledTimes(1);
    expect(f.mod.getQuitSaveUi()).toMatchObject({ phase: "exiting", visible: true, deadlineAt: expect.any(Number) });
    expect(f.bridge.isStudioWorkflowWindowSaveFrozen()).toBe(true);
    f.listeners.aborted!({ handshakeId: "quit-save-1", reason: "continuation-stalled" });
    expect(f.mod.getQuitSaveUi().phase).toBe("idle");
  });

  it("held-dirty notices from the bridge reach main through fileStorage.noteHeldDirty, never carrying the token", async () => {
    const f = await load();
    const x = f.bridge.submitStudioWorkflowWindowSave(f.response, "x");
    const y = f.bridge.submitStudioWorkflowWindowSave(f.response, "yy");
    expect(f.noteHeldDirty).toHaveBeenCalledTimes(1);
    const notice = f.noteHeldDirty.mock.calls[0]![0] as StudioHeldDirtyNotice;
    expect(notice).toEqual({ phase: "held", projectId: f.response.projectId, readId: f.response.readId, chars: 2 });
    expect(JSON.stringify(notice)).not.toContain("main-only-capability");
    f.pending[0]!.resolve(receipt(f.pending[0]!.request));
    await x;
    f.pending[1]!.resolve(receipt(f.pending[1]!.request));
    await y;
    expect(f.noteHeldDirty.mock.calls.map(([notice]) => notice.phase)).toEqual(["held", "cleared"]);
  });
});
