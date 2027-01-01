// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DiagnosticsLogEntryInput } from "../../types/diagnostics";
import type { PendingStudioSave, QuitSaveChainOutcome, QuitSaveDrainReport, StudioHeldDirtyNotice } from "../../types/studio-quit-save-handshake";
import { createDiagnosticsLogService } from "../diagnostics/diagnostics-log";
import {
  attachQuitSaveHandshake,
  bindQuitSaveRendererEvents,
  bindQuitSaveSessionEnd,
  createQuitSaveHandshake,
  createQuitIntent,
  createStudioHeldDirtyRegistry,
  type QuitSaveHandshake,
  type QuitSaveReceipt,
} from "./quit-save-handshake";

/**
 * 退出前保存握手的主进程状态机(design.md §3.1、§10.1 M1–M20)。假 pendingSaves / receiptsFor、假渲染层、
 * 假计时器(vitest fake timers 连 Date 一起假)、注入 defer;M13 用真实临时目录上的真实 writeSync。
 */

type Pending = PendingStudioSave;

function pendingSave(requestId: string, status: "queued" | "applying" = "queued", readId = "read-1"): Pending {
  return { projectId: "project-1", readId, requestId, status };
}

function settled(handshakeId: string, chains: QuitSaveChainOutcome[] = []): QuitSaveDrainReport {
  return { handshakeId, outcome: "settled", waitedMs: 0, chains, writesInFlight: 0, frozenDropped: { count: 0, chars: 0 }, failedWrites: 0, persistenceFailures: 0 };
}

function held(projectId: string, readId: string, chars: number): StudioHeldDirtyNotice {
  return { phase: "held", projectId, readId, chars };
}

function harness(options: {
  platform?: string;
  alive?: boolean;
  env?: Record<string, string | undefined>;
  writeRecord?: (entry: DiagnosticsLogEntryInput) => void;
  receipts?: (ids: readonly string[]) => QuitSaveReceipt[];
} = {}) {
  let pending: Pending[] = [];
  let alive = options.alive ?? true;
  let cleanup = false;
  const writes: DiagnosticsLogEntryInput[] = [];
  const starts: Array<{ handshakeId: string; deadlineAt: number }> = [];
  const deadlines: Array<{ handshakeId: string; deadlineAt: number }> = [];
  const aborteds: Array<{ handshakeId: string; reason: string }> = [];
  const macrotasks: Array<() => void> = [];
  const appQuit = vi.fn();
  const windowClose = vi.fn();
  const quitIntent = createQuitIntent();
  const registry = createStudioHeldDirtyRegistry();
  const handshake = createQuitSaveHandshake({
    pendingSaves: () => pending,
    receiptsFor: (ids) => (options.receipts ?? (() => []))(ids),
    registry,
    renderer: {
      alive: () => alive,
      sendStart: (handshakeId, deadlineAt) => { starts.push({ handshakeId, deadlineAt }); },
      sendDeadline: (handshakeId, deadlineAt) => { deadlines.push({ handshakeId, deadlineAt }); },
      sendAborted: (handshakeId, reason) => { aborteds.push({ handshakeId, reason }); },
    },
    writeRecord: (entry) => { writes.push(entry); options.writeRecord?.(entry); },
    quitIntent, appQuit, windowClose,
    cleanupInProgress: () => cleanup,
    platform: options.platform ?? "darwin",
    env: options.env ?? {},
    now: () => Date.now(),
    defer: (run) => { macrotasks.push(run); },
  });
  const close = () => {
    const event = { preventDefault: vi.fn() };
    handshake.onClose(event);
    return event;
  };
  const flush = () => { for (const run of macrotasks.splice(0)) run(); };
  return {
    handshake, quitIntent, registry, writes, starts, deadlines, aborteds, appQuit, windowClose, close, flush,
    setPending: (next: Pending[]) => { pending = next; },
    setAlive: (value: boolean) => { alive = value; },
    setCleanup: (value: boolean) => { cleanup = value; },
    records: (operationId: string) => writes.filter((entry) => entry.operationId === operationId),
    context: (operationId: string, index = 0) => harnessContext(writes, operationId, index),
  };
}

function harnessContext(writes: DiagnosticsLogEntryInput[], operationId: string, index: number): Record<string, any> {
  const entry = writes.filter((candidate) => candidate.operationId === operationId)[index];
  if (!entry) throw new Error(`No record ${operationId}[${index}]`);
  return entry.context as Record<string, any>;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("quit-save handshake: release conditions", () => {
  it("M1 a ready renderer that reports nothing pending and an empty main queue release the close once, continuing with win.close() only after onClose returned", () => {
    const h = harness();
    h.handshake.onReady();
    const event = h.close();
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(h.starts).toHaveLength(1);
    expect(h.handshake.state).toBe("waiting");
    h.handshake.onReport(settled(h.starts[0]!.handshakeId));
    expect(h.handshake.state).toBe("released");
    // 续走不在回报处理里同步发生:排在宏任务里。
    expect(h.windowClose).not.toHaveBeenCalled();
    expect(h.appQuit).not.toHaveBeenCalled();
    expect(h.records("quitSaveHandshake")).toHaveLength(1);
    expect(h.records("quitSaveHandshake")[0]).toMatchObject({ level: "info", category: "storage", requestId: h.starts[0]!.handshakeId, message: "退出前保存握手：idle" });
    expect(h.context("quitSaveHandshake")).toMatchObject({ trigger: "window-close", continuation: "window-close", platform: "darwin", outcome: "idle", renderer: "replied", rendererSnapshot: "present", unpersisted: [] });
    h.flush();
    expect(h.windowClose).toHaveBeenCalledTimes(1);
    expect(h.appQuit).not.toHaveBeenCalled();
    // 放行后的 close 直接过。
    const second = h.close();
    expect(second.preventDefault).not.toHaveBeenCalled();
  });

  it("M2a main queue drains first, report arrives later: not released when the queue drains, released when the report arrives", () => {
    const h = harness();
    h.handshake.onReady();
    h.setPending([pendingSave("a")]);
    h.close();
    h.setPending([]);
    vi.advanceTimersByTime(1_000);
    expect(h.handshake.state).toBe("waiting");
    expect(h.records("quitSaveHandshake")).toHaveLength(0);
    h.handshake.onReport(settled(h.starts[0]!.handshakeId));
    expect(h.handshake.state).toBe("released");
    expect(h.context("quitSaveHandshake")).toMatchObject({ outcome: "saved", unpersisted: [] });
  });

  it("M2b report arrives first, main queue still busy: not released at that moment, released only once the queue is empty", () => {
    const h = harness();
    h.handshake.onReady();
    h.setPending([pendingSave("a")]);
    h.close();
    h.handshake.onReport(settled(h.starts[0]!.handshakeId));
    expect(h.handshake.state).toBe("waiting");
    expect(h.records("quitSaveHandshake")).toHaveLength(0);
    h.setPending([]);
    vi.advanceTimersByTime(200);
    expect(h.handshake.state).toBe("released");
    expect(h.context("quitSaveHandshake")).toMatchObject({ outcome: "saved", unpersisted: [], expectedSaves: 1 });
  });

  it("M2c a report whose chain failed is released as failed (warn) with the receipt's cause and reason in unpersisted", () => {
    const h = harness();
    h.handshake.onReady();
    h.setPending([pendingSave("a")]);
    h.close();
    h.setPending([]);
    h.handshake.onReport(settled(h.starts[0]!.handshakeId, [
      { projectId: "project-1", readId: "read-1", inFlightRequestId: null, heldChars: 0, outcome: "failed", status: "conflict", cause: "session-changed", reason: "owner changed" },
      { projectId: "project-1", readId: "read-2", inFlightRequestId: null, heldChars: 0, outcome: "settled" },
    ]));
    expect(h.handshake.state).toBe("released");
    expect(h.records("quitSaveHandshake")[0]).toMatchObject({ level: "warn", message: "退出前保存握手：failed" });
    expect(h.context("quitSaveHandshake")).toMatchObject({ outcome: "failed", renderer: "replied", rendererSnapshot: "present" });
    expect(h.context("quitSaveHandshake").unpersisted).toEqual([{ projectId: "project-1", readId: "read-1", requestId: null, stage: "failed", chars: 0, cause: "session-changed", reason: "owner changed" }]);
  });

  it("M3 at the deadline the close is released with outcome timeout, and unpersisted names the main request and the held save", () => {
    const h = harness();
    h.handshake.onReady();
    h.setPending([pendingSave("a")]);
    h.registry.note(held("project-1", "read-1", 4321));
    h.close();
    // n = 1 在途 + 1 暂存 = 2 → 5 + 25×2 = 55 秒。
    expect(h.starts[0]!.deadlineAt - Date.now()).toBe(55_000);
    vi.advanceTimersByTime(54_000);
    expect(h.handshake.state).toBe("waiting");
    vi.advanceTimersByTime(1_000);
    expect(h.handshake.state).toBe("released");
    const record = h.records("quitSaveHandshake")[0];
    expect(record).toMatchObject({ level: "warn", message: "退出前保存握手：timeout" });
    expect(record.durationMs).toBe(55_000);
    expect(h.context("quitSaveHandshake")).toMatchObject({ outcome: "timeout", continuation: "window-close", renderer: "silent", rendererSnapshot: "unavailable", budgetMs: 55_000, expectedSaves: 2, deadlineExtended: false });
    expect(h.context("quitSaveHandshake").unpersisted).toEqual([
      { projectId: "project-1", readId: "read-1", requestId: "a", stage: "queued", chars: 0, cause: null, reason: null },
      { projectId: "project-1", readId: "read-1", requestId: null, stage: "held", chars: 4321, cause: null, reason: null },
    ]);
    h.flush();
    expect(h.windowClose).toHaveBeenCalledTimes(1);
  });

  it("M4a a renderer that never became ready, with nothing pending and an empty registry, is released after 3 seconds without waiting out the budget", () => {
    const h = harness();
    h.close();
    vi.advanceTimersByTime(2_900);
    expect(h.handshake.state).toBe("waiting");
    vi.advanceTimersByTime(200);
    expect(h.handshake.state).toBe("released");
    expect(h.context("quitSaveHandshake")).toMatchObject({ outcome: "renderer-not-ready", renderer: "not-ready", rendererSnapshot: "unavailable", unpersisted: [] });
    expect(h.records("quitSaveHandshake")[0]).toMatchObject({ level: "info" });
  });

  it("M4b a ready renderer that stays silent is not released at 3 seconds: it waits to the deadline and records the registry as lost with snapshot unavailable", () => {
    const h = harness();
    h.handshake.onReady();
    h.registry.note(held("project-1", "read-1", 99));
    h.close();
    vi.advanceTimersByTime(3_000);
    expect(h.handshake.state).toBe("waiting");
    expect(h.records("quitSaveHandshake")).toHaveLength(0);
    vi.advanceTimersByTime(27_000);
    expect(h.handshake.state).toBe("released");
    expect(h.context("quitSaveHandshake")).toMatchObject({ outcome: "timeout", renderer: "silent", rendererSnapshot: "unavailable", budgetMs: 30_000 });
    expect(h.context("quitSaveHandshake").unpersisted).toEqual([{ projectId: "project-1", readId: "read-1", requestId: null, stage: "held", chars: 99, cause: null, reason: null }]);
  });

  it("M5 the renderer dying mid-wait stops the wait for a report: released as soon as the main queue empties, registry held saves recorded as lost", () => {
    const h = harness();
    h.handshake.onReady();
    h.setPending([pendingSave("a")]);
    h.registry.note(held("project-1", "read-2", 7));
    h.close();
    vi.advanceTimersByTime(1_000);
    h.handshake.onRendererGone();
    expect(h.handshake.state).toBe("waiting");
    h.setPending([]);
    vi.advanceTimersByTime(200);
    expect(h.handshake.state).toBe("released");
    const context = h.context("quitSaveHandshake");
    expect(context).toMatchObject({ outcome: "renderer-gone", renderer: "gone", rendererSnapshot: "unavailable" });
    expect(context.unpersisted).toEqual([{ projectId: "project-1", readId: "read-2", requestId: null, stage: "held", chars: 7, cause: null, reason: null }]);
    expect(h.records("quitSaveHandshake")[0]).toMatchObject({ level: "warn" });
    // 远在截止之前就放行了。
    expect(h.records("quitSaveHandshake")[0]!.durationMs).toBeLessThan(30_000);
  });

  it("M6 a renderer already gone at onClose gets no start message and only the main queue is waited for", () => {
    const h = harness({ alive: false });
    h.setPending([pendingSave("a")]);
    h.close();
    expect(h.starts).toHaveLength(0);
    expect(h.handshake.state).toBe("waiting");
    h.setPending([]);
    vi.advanceTimersByTime(200);
    expect(h.handshake.state).toBe("released");
    expect(h.context("quitSaveHandshake")).toMatchObject({ outcome: "renderer-gone" });
  });
});

describe("quit-save handshake: trigger, continuation, budget", () => {
  it("M7 the quit intent decides the continuation: set → app.quit(), unset → win.close(); a change mid-wait is honoured at consumption", () => {
    const a = harness();
    a.quitIntent.request("app-quit");
    a.handshake.onReady();
    a.close();
    a.handshake.onReport(settled(a.starts[0]!.handshakeId));
    a.flush();
    expect(a.appQuit).toHaveBeenCalledTimes(1);
    expect(a.windowClose).not.toHaveBeenCalled();
    expect(a.context("quitSaveHandshake")).toMatchObject({ trigger: "app-quit", continuation: "app-quit" });

    const b = harness();
    b.handshake.onReady();
    b.close();
    b.handshake.onReport(settled(b.starts[0]!.handshakeId));
    b.flush();
    expect(b.windowClose).toHaveBeenCalledTimes(1);
    expect(b.appQuit).not.toHaveBeenCalled();
    expect(b.context("quitSaveHandshake")).toMatchObject({ trigger: "window-close", continuation: "window-close" });

    // 红钮 → 等待中选了「退出」:触发记 window-close,续走按消费那一刻的位(app-quit)。
    const c = harness();
    c.handshake.onReady();
    c.close();
    c.quitIntent.request("app-quit");
    c.handshake.onReport(settled(c.starts[0]!.handshakeId));
    c.flush();
    expect(c.appQuit).toHaveBeenCalledTimes(1);
    expect(c.context("quitSaveHandshake")).toMatchObject({ trigger: "window-close", continuation: "app-quit" });

    // 按住 Q:先记 hold-q,随后的 before-quit 不改写它。
    const d = harness();
    d.quitIntent.request("hold-q");
    d.quitIntent.request("app-quit");
    d.handshake.onReady();
    d.close();
    d.handshake.onReport(settled(d.starts[0]!.handshakeId));
    expect(d.context("quitSaveHandshake")).toMatchObject({ trigger: "hold-q", continuation: "app-quit" });
  });

  it("M8 a second close during the wait is swallowed without starting a second handshake; after release a close passes", () => {
    const h = harness();
    h.handshake.onReady();
    const first = h.close();
    const second = h.close();
    expect(first.preventDefault).toHaveBeenCalledTimes(1);
    expect(second.preventDefault).toHaveBeenCalledTimes(1);
    expect(h.starts).toHaveLength(1);
    h.handshake.onReport(settled(h.starts[0]!.handshakeId));
    h.flush();
    const third = h.close();
    expect(third.preventDefault).not.toHaveBeenCalled();
    expect(h.records("quitSaveHandshake")).toHaveLength(1);
  });

  it("M9 budget = base + per-save × n, capped: darwin n=2 → 55 s; win32 n=4 → 240 s cap; the renderer gets the same deadline", () => {
    const mac = harness();
    mac.handshake.onReady();
    mac.setPending([pendingSave("a"), pendingSave("b", "queued", "read-2")]);
    const t0 = Date.now();
    mac.close();
    expect(mac.starts[0]!.deadlineAt).toBe(t0 + 55_000);
    mac.handshake.onReport(settled(mac.starts[0]!.handshakeId));
    mac.setPending([]);
    vi.advanceTimersByTime(200);
    expect(mac.context("quitSaveHandshake")).toMatchObject({ budgetMs: 55_000, expectedSaves: 2, outcome: "saved" });

    const win = harness({ platform: "win32" });
    win.setPending([pendingSave("a"), pendingSave("b", "queued", "read-2"), pendingSave("c"), pendingSave("d")]);
    win.close();
    expect(win.starts[0]!.deadlineAt - Date.now()).toBe(240_000);
    vi.advanceTimersByTime(239_000);
    expect(win.handshake.state).toBe("waiting");
    vi.advanceTimersByTime(1_000);
    expect(win.handshake.state).toBe("released");
    expect(win.context("quitSaveHandshake")).toMatchObject({ platform: "win32", budgetMs: 240_000, expectedSaves: 4, outcome: "timeout" });

    // 环境变量覆盖:封顶低于「一笔的完整预算」时抬到一笔(5000 + 1000),n=2 两笔的预算被它截住。
    const overridden = harness({ env: { MYSTUDIO_QUIT_SAVE_PER_SAVE_MS: "1000", MYSTUDIO_QUIT_SAVE_CAP_MS: "1500" } });
    overridden.setPending([pendingSave("a"), pendingSave("b", "queued", "read-2")]);
    overridden.close();
    expect(overridden.starts[0]!.deadlineAt - Date.now()).toBe(6_000);
    const roomy = harness({ env: { MYSTUDIO_QUIT_SAVE_PER_SAVE_MS: "1000" } });
    roomy.setPending([pendingSave("a"), pendingSave("b", "queued", "read-2")]);
    roomy.close();
    expect(roomy.starts[0]!.deadlineAt - Date.now()).toBe(7_000);
  });

  it("M9b a request first seen applying after the wait began extends the deadline by one save and tells the renderer; one already applying at start does not", () => {
    const h = harness();
    h.handshake.onReady();
    h.setPending([pendingSave("a", "queued")]);
    const t0 = Date.now();
    h.close();
    expect(h.starts[0]!.deadlineAt).toBe(t0 + 30_000);
    h.setPending([pendingSave("a", "applying")]);
    vi.advanceTimersByTime(200);
    expect(h.deadlines).toEqual([{ handshakeId: h.starts[0]!.handshakeId, deadlineAt: t0 + 200 + 25_000 + 5_000 }]);
    // 旧截止到点不放行。
    vi.advanceTimersByTime(29_800);
    expect(h.handshake.state).toBe("waiting");
    h.setPending([]);
    vi.advanceTimersByTime(200);
    expect(h.handshake.state).toBe("released");
    expect(h.context("quitSaveHandshake")).toMatchObject({ deadlineExtended: true, outcome: "timeout" });

    const seeded = harness();
    seeded.handshake.onReady();
    seeded.setPending([pendingSave("x", "applying")]);
    seeded.close();
    vi.advanceTimersByTime(1_000);
    expect(seeded.deadlines).toHaveLength(0);
    seeded.handshake.onReport(settled(seeded.starts[0]!.handshakeId));
    seeded.setPending([]);
    vi.advanceTimersByTime(200);
    expect(seeded.context("quitSaveHandshake")).toMatchObject({ deadlineExtended: false });
  });

  it("M10 session-end writes one synchronous record and does nothing else: no quit, no IPC, no wait, query-session-end not prevented", () => {
    const h = harness({ platform: "win32" });
    h.setPending([pendingSave("a")]);
    h.registry.note(held("project-1", "read-9", 12));
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const target = { on: (event: string, listener: (...args: never[]) => void) => { listeners.set(event, listener as (...args: unknown[]) => void); } };
    bindQuitSaveSessionEnd(target, h.handshake);
    expect([...listeners.keys()]).toEqual(["query-session-end", "session-end"]);
    const query = { preventDefault: vi.fn() };
    listeners.get("query-session-end")!(query);
    expect(query.preventDefault).not.toHaveBeenCalled();
    expect(h.writes).toHaveLength(0);
    listeners.get("session-end")!({ preventDefault: vi.fn() });
    expect(h.writes).toHaveLength(1);
    expect(h.records("quitSaveHandshake")[0]).toMatchObject({ level: "warn", durationMs: 0 });
    expect(h.context("quitSaveHandshake")).toMatchObject({ trigger: "session-end", continuation: "none", outcome: "session-end", platform: "win32", renderer: "gone", rendererSnapshot: "unavailable" });
    expect(h.context("quitSaveHandshake").unpersisted).toEqual([
      { projectId: "project-1", readId: "read-1", requestId: "a", stage: "queued", chars: 0, cause: null, reason: null },
      { projectId: "project-1", readId: "read-9", requestId: null, stage: "held", chars: 12, cause: null, reason: null },
    ]);
    vi.advanceTimersByTime(300_000);
    h.flush();
    expect(h.starts).toHaveLength(0);
    expect(h.aborteds).toHaveLength(0);
    expect(h.appQuit).not.toHaveBeenCalled();
    expect(h.windowClose).not.toHaveBeenCalled();
    expect(h.writes).toHaveLength(1);
  });
});

describe("quit-save handshake: records and correlation", () => {
  it("M11 the record never carries a source token or an envelope value", () => {
    const h = harness();
    h.handshake.onReady();
    h.setPending([pendingSave("a")]);
    h.close();
    // 回报在截止那一刻到达(墙钟拨到截止,计时器还没跑):不算「早于截止」。
    vi.setSystemTime(h.starts[0]!.deadlineAt);
    h.handshake.onReport({
      handshakeId: h.starts[0]!.handshakeId, outcome: "timeout", waitedMs: 30_000,
      chains: [{ projectId: "project-1", readId: "read-1", inFlightRequestId: "a", heldChars: 10, outcome: "failed", status: "conflict", cause: "session-changed", reason: "external rewrite" }],
      writesInFlight: 2, frozenDropped: { count: 2, chars: 20 }, failedWrites: 1, persistenceFailures: 0,
    });
    const serialized = JSON.stringify(h.writes);
    expect(serialized).not.toMatch(/sourceToken/);
    expect(serialized).not.toMatch(/"value"/);
    expect(h.context("quitSaveHandshake")).toMatchObject({ writesInFlight: 2, frozenDropped: { count: 2, chars: 20 }, persistenceFailures: 0 });
    // 同一请求号:带 cause / reason 的失败链胜过主进程在途那一行;旧路写在途两笔就记两条 stage: write(不去重)。
    expect(h.context("quitSaveHandshake").unpersisted).toEqual([
      { projectId: "project-1", readId: "read-1", requestId: "a", stage: "failed", chars: 10, cause: "session-changed", reason: "external rewrite" },
      { projectId: "", readId: "", requestId: null, stage: "write", chars: 0, cause: null, reason: null },
      { projectId: "", readId: "", requestId: null, stage: "write", chars: 0, cause: null, reason: null },
    ]);
  });

  it("M11b a timeout chain's stage follows main's own view of that request (queued / applying), and a request main never saw is recorded as queued", () => {
    const h = harness();
    h.handshake.onReady();
    const t0 = Date.now();
    h.setPending([pendingSave("queued-one", "queued"), pendingSave("applying-one", "applying", "read-2")]);
    h.close();
    vi.setSystemTime(t0 + 90_000);
    h.handshake.onReport({
      handshakeId: h.starts[0]!.handshakeId, outcome: "timeout", waitedMs: 90_000,
      chains: [
        { projectId: "project-1", readId: "read-1", inFlightRequestId: "queued-one", heldChars: 0, outcome: "timeout" },
        { projectId: "project-1", readId: "read-2", inFlightRequestId: "applying-one", heldChars: 0, outcome: "timeout" },
        { projectId: "project-1", readId: "read-3", inFlightRequestId: "never-arrived", heldChars: 4, outcome: "timeout" },
      ],
      writesInFlight: 0, frozenDropped: { count: 0, chars: 0 }, failedWrites: 0, persistenceFailures: 0,
    });
    expect(h.context("quitSaveHandshake")).toMatchObject({ outcome: "timeout", rendererSnapshot: "present" });
    expect(h.context("quitSaveHandshake").unpersisted).toEqual([
      { projectId: "project-1", readId: "read-1", requestId: "queued-one", stage: "queued", chars: 0, cause: null, reason: null },
      { projectId: "project-1", readId: "read-2", requestId: "applying-one", stage: "applying", chars: 0, cause: null, reason: null },
      { projectId: "project-1", readId: "read-3", requestId: "never-arrived", stage: "queued", chars: 4, cause: null, reason: null },
    ]);
  });

  it("M21 a renderer timeout report that arrives before main's extended deadline is set aside: the wait continues to the extended deadline and the stale snapshot is not merged", () => {
    const h = harness();
    h.handshake.onReady();
    h.setPending([pendingSave("a", "queued")]);
    h.close();
    // 旧截止前一个轮询拍内 a 进入 applying:主进程顺延到 t0 + 30 200,并通知渲染层。
    h.setPending([pendingSave("a", "applying")]);
    vi.advanceTimersByTime(200);
    expect(h.deadlines).toHaveLength(1);
    // 渲染层自己的计时器却在旧截止(t0 + 30 000)先到点,报了超时。
    vi.advanceTimersByTime(29_800);
    h.handshake.onReport({
      handshakeId: h.starts[0]!.handshakeId, outcome: "timeout", waitedMs: 30_000,
      chains: [{ projectId: "project-1", readId: "read-1", inFlightRequestId: "a", heldChars: 0, outcome: "timeout" }],
      writesInFlight: 2, frozenDropped: { count: 1, chars: 1 }, failedWrites: 0, persistenceFailures: 0,
    });
    expect(h.handshake.state).toBe("waiting");
    expect(h.records("quitSaveHandshake")).toHaveLength(0);
    // 这段时间里 a 落定了:到顺延后的截止,主进程在途已空——按超时放行,但那一笔不在 unpersisted 里。
    h.setPending([]);
    vi.advanceTimersByTime(199);
    expect(h.handshake.state).toBe("waiting");
    vi.advanceTimersByTime(1);
    expect(h.handshake.state).toBe("released");
    const context = h.context("quitSaveHandshake");
    expect(context).toMatchObject({ outcome: "timeout", renderer: "replied", rendererSnapshot: "stale", deadlineExtended: true, writesInFlight: 0, chains: [], unpersisted: [] });
  });

  it("M12 a report with the wrong handshake id, or arriving after release, changes nothing", () => {
    const h = harness();
    h.handshake.onReady();
    h.close();
    h.handshake.onReport(settled("quit-save-999"));
    expect(h.handshake.state).toBe("waiting");
    h.handshake.onReport(settled(h.starts[0]!.handshakeId));
    expect(h.handshake.state).toBe("released");
    const before = h.writes.length;
    h.handshake.onReport(settled(h.starts[0]!.handshakeId));
    h.handshake.onReport(settled("quit-save-999"));
    expect(h.handshake.state).toBe("released");
    expect(h.writes).toHaveLength(before);
    h.flush();
    expect(h.windowClose).toHaveBeenCalledTimes(1);
  });

  it("M13 the handshake record is on disk before the continuation runs (real temp dir, real writeSync)", () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-quit-save-"));
    try {
      const service = createDiagnosticsLogService({ rootDir });
      const h = harness({ writeRecord: (entry) => { service.writeSync(entry); } });
      h.handshake.onReady();
      h.close();
      h.handshake.onReport(settled(h.starts[0]!.handshakeId));
      const readLog = () => {
        const file = fs.readdirSync(rootDir).find((name) => name.startsWith("diagnostics-"));
        return file ? fs.readFileSync(path.join(rootDir, file), "utf8") : "";
      };
      expect(readLog()).toContain('"operationId":"quitSaveHandshake"');
      let seenInContinuation = "";
      h.windowClose.mockImplementation(() => { seenInContinuation = readLog(); });
      h.flush();
      expect(seenInContinuation).toContain('"operationId":"quitSaveHandshake"');
      expect(seenInContinuation).toContain(`"requestId":"${h.starts[0]!.handshakeId}"`);
      expect(h.windowClose).toHaveBeenCalledTimes(1);
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it("M14 a handshake that completes synchronously (renderer gone, nothing pending) still continues only after a macrotask, exactly once", () => {
    const h = harness({ alive: false });
    h.close();
    expect(h.handshake.state).toBe("released");
    expect(h.records("quitSaveHandshake")).toHaveLength(1);
    expect(h.context("quitSaveHandshake")).toMatchObject({ outcome: "renderer-gone" });
    // onClose 已返回:续走尚未发生。
    expect(h.windowClose).not.toHaveBeenCalled();
    expect(h.appQuit).not.toHaveBeenCalled();
    h.flush();
    expect(h.windowClose).toHaveBeenCalledTimes(1);
    h.flush();
    expect(h.windowClose).toHaveBeenCalledTimes(1);
  });

  it("M15 the state machine is per window: a released instance is discarded on closed, a new window's close is intercepted again and inherits no registry", () => {
    const a = harness();
    a.handshake.onReady();
    a.registry.note(held("project-1", "read-old", 5));
    a.setPending([pendingSave("old")]);
    a.close();
    a.handshake.onRendererGone();
    a.setPending([]);
    vi.advanceTimersByTime(200);
    expect(a.handshake.state).toBe("released");
    expect(a.context("quitSaveHandshake").unpersisted).toEqual([{ projectId: "project-1", readId: "read-old", requestId: null, stage: "held", chars: 5, cause: null, reason: null }]);
    a.handshake.onClosed();
    expect(a.registry.size).toBe(0);

    const b = harness();
    b.handshake.onReady();
    const event = b.close();
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(b.handshake.state).toBe("waiting");
    b.handshake.onReport(settled(b.starts[0]!.handshakeId));
    expect(b.context("quitSaveHandshake")).toMatchObject({ outcome: "idle", expectedSaves: 1, unpersisted: [] });
  });

  it("M16 quit intent lifecycle: consumed on continuation, cleared on closed and on abort; after consumption a red-button close continues with win.close()", () => {
    const h = harness();
    h.quitIntent.request("app-quit");
    h.handshake.onReady();
    h.close();
    h.handshake.onReport(settled(h.starts[0]!.handshakeId));
    expect(h.quitIntent.peek()).toBeNull();
    h.flush();
    expect(h.appQuit).toHaveBeenCalledTimes(1);

    const closedCase = harness();
    closedCase.quitIntent.request("app-quit");
    closedCase.handshake.onReady();
    closedCase.close();
    closedCase.handshake.onClosed();
    expect(closedCase.quitIntent.peek()).toBeNull();

    const aborted = harness();
    aborted.quitIntent.request("app-quit");
    aborted.handshake.onReady();
    aborted.close();
    aborted.handshake.onReport(settled(aborted.starts[0]!.handshakeId));
    aborted.flush();
    vi.advanceTimersByTime(5_000);
    expect(aborted.aborteds).toEqual([{ handshakeId: aborted.starts[0]!.handshakeId, reason: "continuation-stalled" }]);
    expect(aborted.quitIntent.peek()).toBeNull();
    expect(aborted.handshake.state).toBe("idle");
  });
});

describe("quit-save handshake: watchdogs after release", () => {
  it("M17a F1 timing — red button, user picks Quit during the wait, quit cleanup runs 7 s: no abort, no error record, one handshake round, watchdog A cancelled on closed", () => {
    const h = harness();
    h.handshake.onReady();
    h.close();
    h.quitIntent.request("app-quit");
    h.setCleanup(true);
    h.handshake.onReport(settled(h.starts[0]!.handshakeId));
    h.flush();
    expect(h.appQuit).toHaveBeenCalledTimes(1);
    // 续走被清理闭包吸收:5 秒过去(旧锚点会在这里误报)。
    vi.advanceTimersByTime(5_000);
    expect(h.aborteds).toHaveLength(0);
    expect(h.records("quitSaveHandshakeAborted")).toHaveLength(0);
    expect(h.handshake.state).toBe("released");
    vi.advanceTimersByTime(2_000);
    // 清理完的 close 在 released 态直接放行;之后窗口关闭。
    const late = h.close();
    expect(late.preventDefault).not.toHaveBeenCalled();
    h.handshake.onClosed();
    vi.advanceTimersByTime(120_000);
    expect(h.aborteds).toHaveLength(0);
    expect(h.records("quitSaveHandshakeAborted")).toHaveLength(0);
    expect(h.records("quitSaveHandshake")).toHaveLength(1);
    expect(h.starts).toHaveLength(1);
    expect(h.appQuit).toHaveBeenCalledTimes(1);
  });

  it("M17b a swallowed continuation (cleanup not running) aborts after 5 s with continuation-stalled, level error, back to idle, intent cleared", () => {
    const h = harness();
    h.handshake.onReady();
    h.quitIntent.request("app-quit");
    h.close();
    h.handshake.onReport(settled(h.starts[0]!.handshakeId));
    h.flush();
    expect(h.appQuit).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(4_900);
    expect(h.aborteds).toHaveLength(0);
    vi.advanceTimersByTime(200);
    expect(h.aborteds).toEqual([{ handshakeId: h.starts[0]!.handshakeId, reason: "continuation-stalled" }]);
    expect(h.records("quitSaveHandshakeAborted")[0]).toMatchObject({ level: "error", requestId: h.starts[0]!.handshakeId });
    expect(h.context("quitSaveHandshakeAborted")).toMatchObject({ reason: "continuation-stalled", cleanupInProgress: false, handshakeOutcome: "idle", trigger: "app-quit" });
    expect(h.handshake.state).toBe("idle");
    expect(h.quitIntent.peek()).toBeNull();
    // 回到 idle:再关窗重新握手。
    const again = h.close();
    expect(again.preventDefault).toHaveBeenCalledTimes(1);
    expect(h.starts).toHaveLength(2);
  });

  it("M17c cleanup that never finishes aborts only at the 60 s cap, as a warning", () => {
    const h = harness();
    h.handshake.onReady();
    h.setCleanup(true);
    h.close();
    h.handshake.onReport(settled(h.starts[0]!.handshakeId));
    h.flush();
    vi.advanceTimersByTime(59_000);
    expect(h.aborteds).toHaveLength(0);
    vi.advanceTimersByTime(1_000);
    expect(h.aborteds).toEqual([{ handshakeId: h.starts[0]!.handshakeId, reason: "continuation-stalled" }]);
    expect(h.records("quitSaveHandshakeAborted")[0]).toMatchObject({ level: "warn" });
    expect(h.context("quitSaveHandshakeAborted")).toMatchObject({ cleanupInProgress: true });
    expect(h.handshake.state).toBe("idle");
  });

  it("M17d a window that survives the released close aborts after 5 s (window-survived, error); a continuation that throws aborts as continuation-threw", () => {
    const survived = harness();
    survived.handshake.onReady();
    survived.close();
    survived.handshake.onReport(settled(survived.starts[0]!.handshakeId));
    survived.flush();
    expect(survived.windowClose).toHaveBeenCalledTimes(1);
    // close 放行(beforeunload 却取消了关闭):窗口还在。
    const passed = survived.close();
    expect(passed.preventDefault).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4_900);
    expect(survived.aborteds).toHaveLength(0);
    vi.advanceTimersByTime(200);
    expect(survived.aborteds).toEqual([{ handshakeId: survived.starts[0]!.handshakeId, reason: "window-survived" }]);
    expect(survived.records("quitSaveHandshakeAborted")[0]).toMatchObject({ level: "error" });
    expect(survived.handshake.state).toBe("idle");

    const threw = harness();
    threw.handshake.onReady();
    threw.quitIntent.request("app-quit");
    threw.appQuit.mockImplementation(() => { throw new Error("quit exploded"); });
    threw.close();
    threw.handshake.onReport(settled(threw.starts[0]!.handshakeId));
    threw.flush();
    expect(threw.aborteds).toEqual([{ handshakeId: threw.starts[0]!.handshakeId, reason: "continuation-threw" }]);
    expect(threw.records("quitSaveHandshakeAborted")[0]).toMatchObject({ level: "error" });
    expect(threw.context("quitSaveHandshakeAborted")).toMatchObject({ reason: "continuation-threw", error: "quit exploded" });
    expect(threw.handshake.state).toBe("idle");
  });
});

describe("quit-save handshake: final record, readiness, teardown", () => {
  it("M18 a macOS window-close that timed out polls receipts after closed and writes quitSaveHandshakeFinal; other cases write none", () => {
    let receipts: QuitSaveReceipt[] = [];
    const h = harness({ receipts: () => receipts });
    h.handshake.onReady();
    h.setPending([pendingSave("a")]);
    h.close();
    vi.advanceTimersByTime(30_000);
    expect(h.handshake.state).toBe("released");
    h.flush();
    h.close();
    receipts = [{ projectId: "project-1", readId: "read-1", requestId: "a", status: "queued", cause: null, reason: null }];
    h.handshake.onClosed();
    expect(h.records("quitSaveHandshakeFinal")).toHaveLength(0);
    receipts = [{ projectId: "project-1", readId: "read-1", requestId: "a", status: "conflict", cause: "session-changed", reason: "owner changed" }];
    vi.advanceTimersByTime(200);
    expect(h.records("quitSaveHandshakeFinal")).toHaveLength(1);
    expect(h.records("quitSaveHandshakeFinal")[0]).toMatchObject({ level: "info", requestId: h.starts[0]!.handshakeId });
    expect(h.context("quitSaveHandshakeFinal")).toEqual({ trigger: "window-close", allTerminal: true, receipts: [{ projectId: "project-1", readId: "read-1", requestId: "a", status: "conflict", cause: "session-changed", reason: "owner changed" }] });

    // 终态迟迟不来:5 秒封顶,写一条 allTerminal: false。
    const slow = harness({ receipts: () => [{ projectId: "project-1", readId: "read-1", requestId: "a", status: "queued", cause: null, reason: null }] });
    slow.setPending([pendingSave("a")]);
    slow.close();
    vi.advanceTimersByTime(30_000);
    slow.flush();
    slow.close();
    slow.handshake.onClosed();
    vi.advanceTimersByTime(4_900);
    expect(slow.records("quitSaveHandshakeFinal")).toHaveLength(0);
    vi.advanceTimersByTime(200);
    expect(slow.context("quitSaveHandshakeFinal")).toMatchObject({ allTerminal: false });

    // 不是关窗触发(应用退出)或不是 timeout:不写。
    const quit = harness();
    quit.quitIntent.request("app-quit");
    quit.setPending([pendingSave("a")]);
    quit.close();
    vi.advanceTimersByTime(30_000);
    quit.flush();
    quit.close();
    quit.handshake.onClosed();
    vi.advanceTimersByTime(10_000);
    expect(quit.records("quitSaveHandshakeFinal")).toHaveLength(0);

    const idle = harness();
    idle.handshake.onReady();
    idle.close();
    idle.handshake.onReport(settled(idle.starts[0]!.handshakeId));
    idle.flush();
    idle.close();
    idle.handshake.onClosed();
    vi.advanceTimersByTime(10_000);
    expect(idle.records("quitSaveHandshakeFinal")).toHaveLength(0);
  });

  it("M19 readiness: reads isMainFrame/isSameDocument off the event's details (positional args are deprecated), only a main-frame cross-document navigation clears it, render-process-gone clears it, ready resets gone", () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const target = { on: (event: string, listener: (...args: never[]) => void) => { listeners.set(event, listener as (...args: unknown[]) => void); } };
    const spy = { onMainFrameNavigation: vi.fn(), onRendererGone: vi.fn() };
    const unbind = bindQuitSaveRendererEvents(target, spy);
    expect([...listeners.keys()]).toEqual(["did-start-navigation", "render-process-gone"]);
    const navigate = listeners.get("did-start-navigation")!;
    // 44.5.1 的事件对象自带 details;位置参数(已标 @deprecated)故意给成相反的值,证明没在用它。
    navigate({ url: "file:///frame.html", isSameDocument: false, isMainFrame: false }, "file:///frame.html", false, true);
    expect(spy.onMainFrameNavigation).not.toHaveBeenCalled();
    navigate({ url: "file:///index.html", isSameDocument: false, isMainFrame: true }, "file:///index.html", true, false);
    expect(spy.onMainFrameNavigation).toHaveBeenLastCalledWith(false);
    // 同文档锚点跳转:isSameDocument=true → 状态机不清。
    navigate({ url: "file:///index.html#top", isSameDocument: true, isMainFrame: true }, "file:///index.html#top", false, true);
    expect(spy.onMainFrameNavigation).toHaveBeenLastCalledWith(true);
    // 兜底:事件对象上没有 details(将来形状变了)才退回位置参数。
    navigate(undefined, "file:///index.html", false, true);
    expect(spy.onMainFrameNavigation).toHaveBeenLastCalledWith(false);
    navigate({}, "file:///index.html#top", true, true);
    expect(spy.onMainFrameNavigation).toHaveBeenLastCalledWith(true);
    listeners.get("render-process-gone")!({}, "crashed", 1);
    expect(spy.onRendererGone).toHaveBeenCalledTimes(1);
    unbind();
  });

  it("M19b in the state machine: main-frame navigation drops readiness (3 s release applies again), in-place keeps it, gone resets on ready", () => {
    const h = harness();
    h.handshake.onReady();
    h.setPending([pendingSave("a")]);
    h.close();
    h.handshake.onRendererGone();
    expect(h.deadlines).toHaveLength(0);
    h.setPending([]);
    vi.advanceTimersByTime(200);
    expect(h.handshake.state).toBe("released");
    expect(h.context("quitSaveHandshake")).toMatchObject({ outcome: "renderer-gone" });
    h.handshake.onClosed();

    const nav = harness();
    nav.handshake.onReady();
    nav.handshake.onMainFrameNavigation(false);
    nav.close();
    vi.advanceTimersByTime(3_000);
    expect(nav.context("quitSaveHandshake")).toMatchObject({ outcome: "renderer-not-ready", renderer: "not-ready" });

    const anchor = harness();
    anchor.handshake.onReady();
    anchor.handshake.onMainFrameNavigation(true);
    anchor.close();
    vi.advanceTimersByTime(3_000);
    expect(anchor.handshake.state).toBe("waiting");
    vi.advanceTimersByTime(27_000);
    expect(anchor.context("quitSaveHandshake")).toMatchObject({ outcome: "timeout", renderer: "silent" });

    const back = harness();
    back.handshake.onReady();
    back.close();
    back.handshake.onRendererGone();
    back.setPending([]);
    vi.advanceTimersByTime(200);
    expect(back.context("quitSaveHandshake")).toMatchObject({ outcome: "renderer-gone", renderer: "gone" });
    back.handshake.onClosed();
    // gone 之后 ready 又到了(渲染层重启):gone 复位——下一轮握手照发 start、照等回报,不当成已毁。
    back.handshake.onReady();
    back.close();
    expect(back.starts).toHaveLength(2);
    vi.advanceTimersByTime(1_000);
    expect(back.handshake.state).toBe("waiting");
    back.handshake.onReport(settled(back.starts[1]!.handshakeId));
    expect(back.context("quitSaveHandshake", 1)).toMatchObject({ outcome: "idle", renderer: "replied", rendererSnapshot: "present" });
  });

  it("M20 onClosed cancels the poll, the deadline and both watchdogs; a deferred continuation finds the window gone and calls nothing; the registry is emptied", () => {
    const h = harness();
    h.handshake.onReady();
    h.setPending([pendingSave("a")]);
    h.registry.note(held("project-1", "read-1", 3));
    h.close();
    h.handshake.onClosed();
    expect(h.registry.size).toBe(0);
    vi.advanceTimersByTime(300_000);
    expect(h.writes).toHaveLength(0);
    expect(h.windowClose).not.toHaveBeenCalled();
    expect(h.appQuit).not.toHaveBeenCalled();

    const released = harness();
    released.handshake.onReady();
    released.close();
    released.handshake.onReport(settled(released.starts[0]!.handshakeId));
    expect(released.handshake.state).toBe("released");
    // 续走还在宏任务队列里,窗口先没了。
    released.handshake.onClosed();
    released.flush();
    expect(released.windowClose).not.toHaveBeenCalled();
    expect(released.appQuit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(120_000);
    expect(released.aborteds).toHaveLength(0);
    expect(released.records("quitSaveHandshakeAborted")).toHaveLength(0);
  });
});

/**
 * 装配层(评审必改):`closed` 发出时 BrowserWindow 已销毁,读 `window.webContents` 抛 TypeError——
 * 原实现把 `quitSaveHandshakes.delete(window.webContents)` 放在 closed 处理器第一句,onClosed() 永远跑不到。
 */
describe("quit-save handshake: window wiring", () => {
  function wiredWindow() {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    let destroyed = false;
    const contents = { on: vi.fn(), isDestroyed: () => destroyed };
    // 照 Electron:窗口销毁后读 webContents 抛「Object has been destroyed」。
    const window = {
      on: (event: string, listener: (...args: never[]) => void) => { listeners.set(event, listener as (...args: unknown[]) => void); },
      get webContents(): unknown { if (destroyed) throw new TypeError("Object has been destroyed"); return contents; },
    };
    const handshake = { onClose: vi.fn(), onClosed: vi.fn(), onMainFrameNavigation: vi.fn(), onRendererGone: vi.fn(), onSessionEnd: vi.fn() };
    const table = new Map<unknown, string>([[contents, "handshake"]]);
    attachQuitSaveHandshake(window, contents, handshake as unknown as QuitSaveHandshake, () => { table.delete(contents); });
    const destroy = () => { destroyed = true; };
    return { listeners, contents, window, handshake, table, destroy };
  }

  it("M22 the closed handler runs onClosed() and handshake.onClosed() even though window.webContents throws after destruction; the table entry is cleared", () => {
    const w = wiredWindow();
    w.listeners.get("close")!({ preventDefault: vi.fn() });
    expect(w.handshake.onClose).toHaveBeenCalledTimes(1);
    w.destroy();
    expect(() => (w.window as { webContents: unknown }).webContents).toThrow("Object has been destroyed");
    expect(() => w.listeners.get("closed")!()).not.toThrow();
    expect(w.handshake.onClosed).toHaveBeenCalledTimes(1);
    expect(w.table.size).toBe(0);
    // 导航与崩溃挂在 contents 上,session-end 挂在窗口上;窗口上一共四条监听。
    expect(w.contents.on.mock.calls.map(([event]) => event)).toEqual(["did-start-navigation", "render-process-gone"]);
    expect([...w.listeners.keys()]).toEqual(["close", "closed", "query-session-end", "session-end"]);
  });

  it("M23 a real state machine through the wiring: the closed that follows a released close cancels watchdog A (no window-survived after 5 s), clears the intent and the table entry", () => {
    const h = harness();
    // 装配面的四条窗口监听直接挂在真状态机上(评审必改的现场:closed 到来时窗口已销毁)。
    const listeners = new Map<string, (...args: unknown[]) => void>();
    let destroyed = false;
    const contents = { on: vi.fn(), isDestroyed: () => destroyed };
    const window = {
      on: (event: string, listener: (...args: never[]) => void) => { listeners.set(event, listener as (...args: unknown[]) => void); },
      get webContents(): unknown { if (destroyed) throw new TypeError("Object has been destroyed"); return contents; },
    };
    const table = new Map<unknown, string>([[contents, "handshake"]]);
    attachQuitSaveHandshake(window, contents, h.handshake, () => { table.delete(contents); });
    h.handshake.onReady();
    h.quitIntent.request("app-quit");
    listeners.get("close")!({ preventDefault: vi.fn() });
    expect(h.starts).toHaveLength(1);
    h.handshake.onReport(settled(h.starts[0]!.handshakeId));
    h.flush();
    expect(h.handshake.state).toBe("released");
    expect(h.appQuit).toHaveBeenCalledTimes(1);
    // 窗口真关了:closed 到来(此刻读 window.webContents 抛)——不抛、看门狗 A 撤销、位与表项清零。
    destroyed = true;
    expect(() => listeners.get("closed")!()).not.toThrow();
    expect(table.size).toBe(0);
    expect(h.quitIntent.peek()).toBeNull();
    vi.advanceTimersByTime(120_000);
    expect(h.aborteds).toHaveLength(0);
    expect(h.records("quitSaveHandshakeAborted")).toHaveLength(0);
  });

  it("M24 main-window wires the handshake through attachQuitSaveHandshake with the contents captured at creation and never reads window.webContents again in that block", () => {
    const source = fs.readFileSync(new URL("./main-window.ts", import.meta.url), "utf8");
    const capture = source.indexOf("const contents = window.webContents\n");
    expect(capture).toBeGreaterThan(-1);
    const end = source.indexOf("bindCanvasRssSession(window)", capture);
    expect(end).toBeGreaterThan(capture);
    const block = source.slice(capture + "const contents = window.webContents\n".length, end);
    // 建窗之后那一段里再没有 window.webContents:表项、三处 send、alive 都用手里的 contents。
    expect(block).not.toContain("window.webContents");
    expect(block).toContain("attachQuitSaveHandshake(window, contents, quitSave, () => { quitSaveHandshakes.delete(contents) })");
    expect(block).toContain("quitSaveHandshakes.set(contents, quitSave)");
    expect(block).toContain("alive: () => !contents.isDestroyed()");
    expect(block.match(/contents\.send\(/g)).toHaveLength(3);
    // closed 处理器不在 main-window 里手写(走了 attachQuitSaveHandshake)。
    expect(source).not.toMatch(/window\.on\('closed', \(\) => \{\s*quitSaveHandshakes/);
  });
});
