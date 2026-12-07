// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: IpcMainInvokeEvent, ...keys: string[]) => Promise<unknown>>(),
  fromWebContents: vi.fn(),
}));
vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: IpcMainInvokeEvent, ...keys: string[]) => Promise<unknown>) => {
      electron.handlers.set(channel, handler);
    },
  },
  BrowserWindow: { fromWebContents: electron.fromWebContents },
}));

import { registerFileStorageIpcHandlers, withFileStorageMutationLock } from "./file-storage-ipc";
import { createStudioWorkflowProjectGate } from "../../storage/studio-workflow-project-gate";

function fixture() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "file-storage-queued-owner-")));
  const projectRoot = path.join(root, "project");
  fs.mkdirSync(projectRoot);
  const source = path.join(projectRoot, "notes.json");
  const target = path.join(projectRoot, "renamed.json");
  const untouched = path.join(projectRoot, "untouched.json");
  const bytes = Buffer.from('{ "source": "original bytes" }\n');
  const untouchedBytes = Buffer.from('{ "neighbor": "must survive" }\n');
  fs.writeFileSync(source, bytes);
  fs.writeFileSync(untouched, untouchedBytes);
  const frame = { url: "file:///application/renderer/index.html" };
  const sender = { mainFrame: frame, isDestroyed: () => false, getURL: (): string => sender.mainFrame.url };
  const window = { webContents: sender, isDestroyed: () => false };
  const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  electron.fromWebContents.mockImplementation((value: unknown) => value === sender ? window : null);
  const getDataDir = vi.fn(() => { throw new Error("Scoped handler must not use native storage resolver"); });
  registerFileStorageIpcHandlers({
    getDataDir,
    studioWorkflowProjectGate: createStudioWorkflowProjectGate(() => ({ project: projectRoot })),
    getWindow: () => window as unknown as BrowserWindow,
  });
  return { root, projectRoot, source, target, untouched, bytes, untouchedBytes, frame, sender, event, getDataDir };
}

// Observe only: this is the singleton table used by the real exported locks.
// Its changed tail proves actual contention, without replacing any production helper.
function mutationTails(): Map<string, Promise<void>> {
  const state = globalThis as typeof globalThis & {
    [key: symbol]: Map<string, Promise<void>> | undefined;
  };
  const tails = state[Symbol.for("mystudio.storage-mutation-tails")];
  if (!tails) throw new Error("Production mutation lock table missing");
  return tails;
}

async function holdContentLock(filePath: string) {
  let release!: () => void;
  let started!: () => void;
  const entered = new Promise<void>((resolve) => { started = resolve; });
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const done = withFileStorageMutationLock(filePath, async () => { started(); await blocked; });
  await entered;
  return { release, done, tail: mutationTails().get(filePath) };
}

type Operation = "remove" | "rename";
const operations: { operation: Operation; locked: "source" | "target" }[] = [
  { operation: "remove", locked: "source" },
  { operation: "rename", locked: "source" },
  { operation: "rename", locked: "target" },
];

async function exerciseQueuedHandler(operation: Operation, locked: "source" | "target", change: "url" | "frame" | "none") {
  const f = fixture();
  const held = await holdContentLock(f[locked]);
  let pending: Promise<unknown> | undefined;
  let settled = false;
  try {
    const handler = electron.handlers.get(`file-storage-${operation}`);
    if (!handler) throw new Error(`Missing actual ${operation} IPC handler`);
    pending = handler(f.event, "_p/project/notes", ...(operation === "rename" ? ["_p/project/renamed"] : []));
    void pending.then(() => { settled = true; }, () => { settled = true; });
    await vi.waitFor(() => {
      expect(mutationTails().get(f[locked])).not.toBe(held.tail);
      expect(mutationTails().has(f[locked])).toBe(true);
    });
    expect(settled).toBe(false);
    expect(fs.readFileSync(f.source)).toEqual(f.bytes);
    expect(fs.existsSync(f.target)).toBe(false);
    if (change === "url") f.frame.url = "file:///navigated/renderer/index.html";
    if (change === "frame") {
      const nextFrame = { url: f.frame.url };
      f.sender.mainFrame = nextFrame;
      Object.assign(f.event, { senderFrame: nextFrame });
    }
    held.release();
    await held.done;
    await expect(pending).resolves.toBe(change === "none");
    if (change !== "none") {
      expect(fs.readFileSync(f.source)).toEqual(f.bytes);
      expect(fs.existsSync(f.target)).toBe(false);
      expect(fs.readdirSync(f.projectRoot).sort()).toEqual(["notes.json", "untouched.json"]);
    } else if (operation === "rename") {
      expect(fs.existsSync(f.source)).toBe(false);
      expect(fs.readFileSync(f.target)).toEqual(f.bytes);
      expect(fs.readdirSync(f.projectRoot).sort()).toEqual(["renamed.json", "untouched.json"]);
    } else {
      expect(fs.existsSync(f.source)).toBe(false);
      expect(fs.existsSync(f.target)).toBe(false);
      expect(fs.readdirSync(f.projectRoot)).toEqual(["untouched.json"]);
    }
    expect(fs.readFileSync(f.untouched)).toEqual(f.untouchedBytes);
    expect(f.getDataDir).not.toHaveBeenCalled();
  } finally {
    held.release();
    await held.done;
    await pending;
    // Keep only this test's isolated temp evidence; never touch App/Store data.
  }
}

describe("file-storage owner captured before content-lock wait", { timeout: 15_000 }, () => {
  beforeEach(() => {
    electron.handlers.clear();
    electron.fromWebContents.mockReset();
    vi.stubEnv("ELECTRON_RENDERER_URL", "");
    vi.stubEnv("VITE_DEV_SERVER_URL", "");
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  for (const { operation, locked } of operations) {
    it.each(["url", "frame"] as const)(`${operation} rejects changed %s after waiting on ${locked} and preserves bytes`, async (change) => {
      await exerciseQueuedHandler(operation, locked, change);
    });
    it(`${operation} succeeds for unchanged owner after waiting on ${locked}`, async () => {
      await exerciseQueuedHandler(operation, locked, "none");
    });
  }
});
