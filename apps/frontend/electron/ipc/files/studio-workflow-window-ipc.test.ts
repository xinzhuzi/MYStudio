// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

const mocks = vi.hoisted(() => ({ handle: vi.fn(), trusted: vi.fn(() => true) }));
vi.mock("electron", () => ({ ipcMain: { handle: mocks.handle } }));
vi.mock("../trusted-sender", () => ({ isTrustedSenderFrame: mocks.trusted }));
import { registerStudioWorkflowWindowIpcHandlers } from "./studio-workflow-window-ipc";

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

beforeEach(() => { mocks.handle.mockReset(); mocks.trusted.mockReset().mockReturnValue(true); });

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
    registerStudioWorkflowWindowIpcHandlers({ allLocations: f.allLocations, getWindow: f.getWindow, saveService: { read, save, query } });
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
