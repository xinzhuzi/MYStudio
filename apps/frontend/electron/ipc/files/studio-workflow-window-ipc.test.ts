// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

const mocks = vi.hoisted(() => ({ handle: vi.fn(), on: vi.fn(), trusted: vi.fn(() => true) }));
vi.mock("electron", () => ({ ipcMain: { handle: mocks.handle, on: mocks.on } }));
vi.mock("../trusted-sender", () => ({ isTrustedSenderFrame: mocks.trusted }));
import { registerStudioWorkflowQuitSaveIpcHandlers, registerStudioWorkflowWindowIpcHandlers } from "./studio-workflow-window-ipc";
import { createStudioHeldDirtyRegistry, type QuitSaveHandshake } from "../../main/quit-save-handshake";

function fixture() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "studio-window-ipc-")));
  const frame = { url: "file:///application/renderer/index.html" };
  const sender = { mainFrame: frame, isDestroyed: () => false, getURL: () => frame.url };
  const window = { webContents: sender, isDestroyed: () => false };
  const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  const allLocations = vi.fn(() => ({ project: root }));
  const getWindow = vi.fn(() => window as unknown as BrowserWindow);
  registerStudioWorkflowWindowIpcHandlers({ allLocations, getWindow });
  const handler = mocks.handle.mock.calls[0][1] as (event: IpcMainInvokeEvent, input: unknown) => unknown;
  return { root, frame, sender, window, event, allLocations, getWindow, handler, request: { projectId: "project", readId: "read-1" } };
}

beforeEach(() => { mocks.handle.mockReset(); mocks.on.mockReset(); mocks.trusted.mockReset().mockReturnValue(true); });

describe("workflow read IPC owner boundary", () => {
  it("registers once and returns a real isolated reader result", () => {
    const f = fixture();
    expect(mocks.handle).toHaveBeenCalledWith("studio-workflow-read-window", expect.any(Function));
    expect(f.handler(f.event, f.request)).toMatchObject({ projectId: "project", readId: "read-1", kind: "empty", value: null });
    expect(mocks.trusted).toHaveBeenCalledTimes(2);
  });

  it.each(["untrusted", "different-window", "child-frame", "destroyed-window", "sender-url"])("rejects %s before any registry/disk read", (mode) => {
    const f = fixture();
    if (mode === "untrusted") mocks.trusted.mockReturnValue(false);
    if (mode === "different-window") f.getWindow.mockReturnValue({ ...f.window, webContents: {} } as BrowserWindow);
    if (mode === "child-frame") Object.assign(f.event, { senderFrame: { url: f.frame.url } });
    if (mode === "destroyed-window") f.window.isDestroyed = () => true;
    if (mode === "sender-url") f.sender.getURL = () => "file:///different/renderer/index.html";
    expect(() => f.handler(f.event, f.request)).toThrow(/sender|window|frame/i);
    expect(f.allLocations).not.toHaveBeenCalled();
  });

  it.each(["window", "frame", "url", "trusted"])("rechecks %s after capture", (mode) => {
    const f = fixture();
    f.allLocations.mockImplementation(() => {
      if (mode === "window") f.getWindow.mockReturnValue({ ...f.window } as BrowserWindow);
      if (mode === "frame") Object.assign(f.event, { senderFrame: { url: f.frame.url } });
      if (mode === "url") f.frame.url = "file:///new/renderer/index.html";
      if (mode === "trusted") mocks.trusted.mockReturnValue(false);
      return { project: f.root };
    });
    expect(() => f.handler(f.event, f.request)).toThrow(/sender|window|frame/i);
  });

  it("keeps malformed requests out of project authorization", () => {
    const f = fixture();
    for (const request of [null, {}, { projectId: "project", readId: "" }, { ...f.request, relativePath: "secret" }, { ...f.request, chapterId: "../x" }]) {
      expect(() => f.handler(f.event, request)).toThrow(/request|chapter/i);
    }
    expect(f.allLocations).not.toHaveBeenCalled();
  });
});


describe("workflow whole-save IPC integration", () => {
  it("delegates read/save/query to the injected service with an exact main owner", async () => {
    const f = fixture(); mocks.handle.mockReset();
    const read = vi.fn(async () => ({ projectId: "project", readId: "r", kind: "empty" as const,
      value: null, activeChapterId: null, previousAgentWorkData: [], canonical: null, fingerprint: "a".repeat(64) }));
    const receipt = { projectId: "project", readId: "r", requestId: "q", status: "published" as const,
      cause: null, fingerprint: "b".repeat(64), reason: null, durable: false as const };
    const save = vi.fn(async () => receipt); const query = vi.fn(async () => receipt);
    const pending = vi.fn(() => []); const receiptsFor = vi.fn(() => [receipt]);
    const mutateWholeStore = vi.fn(async () => ({ status: "unchanged" as const }));
    registerStudioWorkflowWindowIpcHandlers({ allLocations: f.allLocations, getWindow: f.getWindow, saveService: { read, save, query, pending, receiptsFor, mutateWholeStore } });
    const handlers = new Map(mocks.handle.mock.calls.map(([channel, handler]) => [channel, handler]));
    expect([...handlers.keys()]).toEqual(["studio-workflow-read-window", "studio-workflow-save-window", "studio-workflow-save-status"]);
    await handlers.get("studio-workflow-read-window")!(f.event, { projectId: "project", readId: "r" });
    const request = { protocol: 1, projectId: "project", readId: "r", sourceToken: "opaque", requestId: "q", predecessorRequestId: null, value: "fixed" };
    expect(await handlers.get("studio-workflow-save-window")!(f.event, request)).toEqual(receipt);
    expect(await handlers.get("studio-workflow-save-status")!(f.event, request)).toEqual(receipt);
    expect(save).toHaveBeenCalledWith(request, expect.objectContaining({ sender: f.sender, frame: f.frame, url: f.frame.url, isCurrent: expect.any(Function) }));
    expect(read).toHaveBeenCalledOnce(); expect(query).toHaveBeenCalledOnce(); expect(f.allLocations).not.toHaveBeenCalled();
  });

  it("fails closed for missing service and rejects wrong owners before dispatch", () => {
    const f = fixture();
    const handlers = new Map(mocks.handle.mock.calls.map(([channel, handler]) => [channel, handler]));
    for (const channel of ["studio-workflow-save-window", "studio-workflow-save-status"]) {
      expect(() => handlers.get(channel)!(f.event, {})).toThrow(/unavailable/);
      mocks.trusted.mockReturnValue(false);
      expect(() => handlers.get(channel)!(f.event, {})).toThrow(/sender|window|frame/);
      mocks.trusted.mockReturnValue(true);
    }
    expect(f.allLocations).not.toHaveBeenCalled();
  });
});

describe("quit-save handshake IPC", () => {
  function handshakeFixture() {
    const frame = { url: "file:///application/renderer/index.html" };
    const sender = { mainFrame: frame, isDestroyed: () => false, getURL: () => frame.url };
    const window = { webContents: sender, isDestroyed: () => false };
    const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent;
    const registry = createStudioHeldDirtyRegistry();
    const handshake = { onReport: vi.fn(), onReady: vi.fn(), noteHeldDirty: vi.fn((notice) => registry.note(notice)) } as unknown as QuitSaveHandshake;
    const quitHandshake = vi.fn((e: { sender: unknown }) => (e.sender === sender ? handshake : null));
    const getWindow = vi.fn(() => window as unknown as BrowserWindow);
    registerStudioWorkflowQuitSaveIpcHandlers({ getWindow, quitHandshake });
    const handlers = new Map(mocks.handle.mock.calls.map(([channel, handler]) => [channel, handler]));
    const listeners = new Map(mocks.on.mock.calls.map(([channel, listener]) => [channel, listener]));
    return { frame, sender, window, event, registry, handshake, quitHandshake, getWindow, handlers, listeners };
  }

  it("registers exactly the three handshake channels, separate from the read/save/status trio", () => {
    const f = handshakeFixture();
    expect([...f.handlers.keys()]).toEqual(["studio-workflow-quit-handshake-settled"]);
    expect([...f.listeners.keys()]).toEqual(["studio-workflow-quit-handshake-ready", "studio-workflow-held-dirty"]);
    // 原三条通道的登记不受影响(它们自己那个函数不登记握手通道)。
    mocks.handle.mockReset();
    registerStudioWorkflowWindowIpcHandlers({ allLocations: () => ({}), getWindow: f.getWindow });
    expect(mocks.handle.mock.calls.map(([channel]) => channel)).toEqual(["studio-workflow-read-window", "studio-workflow-save-window", "studio-workflow-save-status"]);
  });

  it("delivers a well-formed report to the handshake owning the sender and accepts it; a wrong-shape report is not delivered", async () => {
    const f = handshakeFixture();
    const report = { handshakeId: "quit-save-1", outcome: "settled", waitedMs: 3, chains: [], writesInFlight: 0, frozenDropped: { count: 0, chars: 0 }, failedWrites: 0, persistenceFailures: 0 };
    const handler = f.handlers.get("studio-workflow-quit-handshake-settled")!;
    expect(await handler(f.event, report)).toEqual({ accepted: true });
    expect(f.handshake.onReport).toHaveBeenCalledWith(report);
    expect(await handler(f.event, { ...report, value: "ENVELOPE" })).toEqual({ accepted: true });
    expect(await handler(f.event, { handshakeId: "quit-save-1", outcome: "settled" })).toEqual({ accepted: true });
    expect(f.handshake.onReport).toHaveBeenCalledTimes(1);
    // 号不对的回报照交(状态机按号忽略);没有所属握手(窗口已关)回 accepted: false。
    await handler(f.event, { ...report, handshakeId: "quit-save-999" });
    expect(f.handshake.onReport).toHaveBeenCalledTimes(2);
    f.quitHandshake.mockReturnValue(null);
    expect(await handler(f.event, report)).toEqual({ accepted: false });
  });

  it("rejects reports from untrusted senders or child frames before dispatch", () => {
    const f = handshakeFixture();
    const handler = f.handlers.get("studio-workflow-quit-handshake-settled")!;
    const shape = { handshakeId: "x", outcome: "settled", waitedMs: 0, chains: [], writesInFlight: 0, frozenDropped: { count: 0, chars: 0 }, failedWrites: 0, persistenceFailures: 0 };
    mocks.trusted.mockReturnValue(false);
    expect(() => handler(f.event, shape)).toThrow(/sender|window|frame/i);
    mocks.trusted.mockReturnValue(true);
    const child = { ...f.event, senderFrame: { url: f.frame.url } } as unknown as IpcMainInvokeEvent;
    expect(() => handler(child, shape)).toThrow(/sender|window|frame/i);
    expect(f.handshake.onReport).not.toHaveBeenCalled();
  });

  it("ready and held-dirty notices are dropped silently for untrusted senders; held enters the registry and cleared leaves it", () => {
    const f = handshakeFixture();
    const ready = f.listeners.get("studio-workflow-quit-handshake-ready")!;
    const held = f.listeners.get("studio-workflow-held-dirty")!;
    ready(f.event);
    expect(f.handshake.onReady).toHaveBeenCalledTimes(1);
    // 暂存通报:held 入册、cleared 出册;多出来的键与凭证一律拒。
    held(f.event, { phase: "held", projectId: "p", readId: "r", chars: 12 });
    expect(f.registry.snapshot()).toEqual([{ projectId: "p", readId: "r", chars: 12 }]);
    held(f.event, { phase: "held", projectId: "p", readId: "r", chars: 12, sourceToken: "secret" });
    held(f.event, { phase: "held", projectId: "p", readId: "r", chars: 12, value: "ENVELOPE" });
    expect(f.registry.snapshot()).toEqual([{ projectId: "p", readId: "r", chars: 12 }]);
    expect(f.handshake.noteHeldDirty).toHaveBeenCalledTimes(1);
    held(f.event, { phase: "cleared", projectId: "p", readId: "r" });
    expect(f.registry.snapshot()).toEqual([]);
    // 不可信的帧:单向消息静默丢弃,不抛。
    mocks.trusted.mockReturnValue(false);
    expect(() => ready(f.event)).not.toThrow();
    expect(() => held(f.event, { phase: "held", projectId: "p", readId: "r", chars: 1 })).not.toThrow();
    expect(f.handshake.onReady).toHaveBeenCalledTimes(1);
    expect(f.registry.snapshot()).toEqual([]);
  });
});
