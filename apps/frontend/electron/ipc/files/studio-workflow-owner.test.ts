// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
const trusted = vi.hoisted(() => vi.fn(() => true));
vi.mock("../trusted-sender", () => ({ isTrustedSenderFrame: trusted }));
import { requireStudioWorkflowMainOwner } from "./studio-workflow-owner";

function fixture() {
  trusted.mockReturnValue(true);
  const frame = { url: "file:///application/renderer/index.html" };
  const sender = { mainFrame: frame, isDestroyed: () => false, getURL: () => frame.url };
  const window = { webContents: sender, isDestroyed: () => false };
  const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  const getWindow = vi.fn(() => window as unknown as BrowserWindow);
  return { frame, sender, window, event, getWindow };
}

describe("main-window session owner", () => {
  it("binds exact sender/frame/URL and rechecks navigation", () => {
    const f = fixture();
    const owner = requireStudioWorkflowMainOwner(f.event, f.getWindow);
    expect(owner).toMatchObject({ sender: f.sender, frame: f.frame, url: f.frame.url });
    expect(owner.isCurrent()).toBe(true);
    f.frame.url = "file:///new/renderer/index.html";
    expect(owner.isCurrent()).toBe(false);
  });
  it.each(["untrusted", "window", "frame", "destroyed", "sender-url"])("rejects %s", (mode) => {
    const f = fixture();
    if (mode === "untrusted") trusted.mockReturnValue(false);
    if (mode === "window") f.getWindow.mockReturnValue({ ...f.window, webContents: {} } as BrowserWindow);
    if (mode === "frame") Object.assign(f.event, { senderFrame: { ...f.frame } });
    if (mode === "destroyed") f.window.isDestroyed = () => true;
    if (mode === "sender-url") f.sender.getURL = () => "file:///other/renderer/index.html";
    expect(() => requireStudioWorkflowMainOwner(f.event, f.getWindow)).toThrow(/sender|frame/);
  });
});
