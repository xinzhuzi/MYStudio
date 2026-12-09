// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>(),
  fromWebContents: vi.fn(),
}));
vi.mock("electron", () => ({
  ipcMain: { handle: (name: string, handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => electron.handlers.set(name, handler) },
  BrowserWindow: { fromWebContents: electron.fromWebContents },
}));

import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import { registerFileStorageIpcHandlers } from "../ipc/files/file-storage-ipc";
import { registerProjectFileIpcHandlers } from "../ipc/files/project-file-ipc";
import { requireStudioWorkflowMainOwner } from "../ipc/files/studio-workflow-owner";
import { withFileStorageMutationLock } from "./storage-mutation-locks";
import { setProjectLocationResolver, type ProjectLocationResolver } from "./storage-paths";
import { createStudioWorkflowProjectGate, isStudioWorkflowProjectProtected } from "./studio-workflow-project-gate";
import { readStudioWorkflowStore, studioWorkflowStoreExists, writeStudioWorkflowStore } from "./studio-workflow-store-io";

const JOURNAL = ".studio-workflow-save-journal.json";
const fixtures = createStorageTestFixtures();
const BEFORE = '{"state":{"workflowConfig":{"name":"original"}},"version":10}';
const AFTER = '{"state":{"workflowConfig":{"name":"changed"}},"version":10}';
const cleanups: Array<() => void> = [];

beforeEach(() => {
  electron.handlers.clear();
  electron.fromWebContents.mockReset();
  vi.stubEnv("ELECTRON_RENDERER_URL", "");
  vi.stubEnv("VITE_DEV_SERVER_URL", "");
});
afterEach(() => {
  let failure: unknown;
  try {
    for (const cleanup of cleanups.splice(0).reverse()) {
      try { cleanup(); } catch (error) { failure ??= error; }
    }
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  }
  if (failure !== undefined) throw failure;
});

function fixture() {
  const dataRoot = fs.realpathSync(fixtures.makeDir("workflow-path-drift-"));
  const id = `path-drift-${crypto.randomUUID()}`;
  const root = path.join(dataRoot, "project-a");
  const otherRoot = path.join(dataRoot, "project-b");
  for (const target of [root, otherRoot]) {
    fs.mkdirSync(path.join(target, "store"), { recursive: true });
    fs.mkdirSync(path.join(target, "assets"));
    fs.writeFileSync(path.join(target, "store", "_store-layout-v1.json"), '{"version":1}');
    fs.writeFileSync(path.join(target, "store", "studio-workflow-store.json"), BEFORE);
    fs.writeFileSync(path.join(target, "notes.json"), '{ "keep": "original bytes" }\n');
    fs.writeFileSync(path.join(target, "assets", "source.bin"), "source bytes");
  }
  const previousResolver = Reflect.get(globalThis, Symbol.for("mystudio.project-location-resolver")) as ProjectLocationResolver | undefined;
  const protections = Reflect.get(globalThis, Symbol.for("mystudio.studio-workflow-protected-projects")) as Map<string, unknown>;
  const previousProtection = protections.get(id);
  cleanups.push(() => {
    try { expect(isStudioWorkflowProjectProtected(id)).toBe(previousProtection !== undefined); }
    finally {
      if (previousProtection === undefined) protections.delete(id);
      else protections.set(id, previousProtection);
      setProjectLocationResolver(previousResolver ?? null);
    }
  });
  let registeredRoot = root;
  let nativeRoot = dataRoot;
  const gate = createStudioWorkflowProjectGate(() => ({ [id]: registeredRoot }));
  setProjectLocationResolver((projectId) => projectId === id ? registeredRoot : previousResolver?.(projectId));
  const frame = { url: "file:///application/renderer/index.html" };
  const sender = { mainFrame: frame, isDestroyed: () => false, getURL: () => frame.url };
  const window = { webContents: sender, isDestroyed: () => false } as unknown as BrowserWindow;
  const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  electron.fromWebContents.mockImplementation((value: unknown) => value === sender ? window : null);
  const readImageSource = vi.fn(async (_source: string): Promise<{ buffer: Buffer; mimeType: string }> => ({ buffer: Buffer.from("image bytes"), mimeType: "image/png" }));
  const context = { getDataDir: () => nativeRoot, studioWorkflowProjectGate: gate, getWindow: () => window };
  registerFileStorageIpcHandlers(context);
  registerProjectFileIpcHandlers({ ...context, getAssetsRoot: () => path.join(dataRoot, "assets"), readImageSource, getMimeType: () => "application/octet-stream" });
  const handlers = new Map(electron.handlers);
  const invoke = (channel: string, ...args: unknown[]) => {
    const handler = handlers.get(channel);
    if (!handler) throw new Error(`Actual IPC handler missing: ${channel}`);
    return Promise.resolve(handler(event, ...args));
  };
  const owner = requireStudioWorkflowMainOwner(event, () => window);
  expect(owner.isCurrent()).toBe(true);
  expect(isStudioWorkflowProjectProtected(id)).toBe(false);
  return { dataRoot, id, root, otherRoot, gate, invoke, readImageSource, owner,
    changeRegistration: () => { registeredRoot = otherRoot; },
    changeDataDir: () => { nativeRoot = otherRoot; } };
}
type Fixture = ReturnType<typeof fixture>;
type JournalMode = "corrupt" | "missing-bundle";

function pendingJournal(f: Fixture, root: string, mode: JournalMode) {
  const transactionId = crypto.randomUUID();
  fs.writeFileSync(path.join(root, JOURNAL), mode === "corrupt" ? "{broken-journal" : JSON.stringify({
    protocol: 1, transactionId, projectId: f.id,
    projectIdentity: createStudioWorkflowProjectGate(() => ({ [f.id]: root })).admit(f.id).identity,
    phase: "prepared", bundleFile: `.studio-workflow-save-bundles/${transactionId}.json`, bundleSha256: "0".repeat(64),
  }));
}

/** Includes inode/link counts, directories and links; never follows symlink trees. */
function diskImage(root: string): Record<string, string> {
  const image: Record<string, string> = {};
  const visit = (directory: string) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      const stat = fs.lstatSync(target);
      const prefix = `${stat.dev}:${stat.ino}:${stat.nlink}:`;
      image[path.relative(root, target)] = prefix + (entry.isSymbolicLink() ? `symlink:${fs.readlinkSync(target)}`
        : entry.isDirectory() ? "directory" : fs.readFileSync(target).toString("base64"));
      if (entry.isDirectory()) visit(target);
    }
  };
  visit(root);
  return image;
}

function mutationTripwire() {
  const reject = () => { throw new Error("Fixture mutation tripwire reached actual action"); };
  const spies = [
    vi.spyOn(fs, "mkdirSync").mockImplementation(reject),
    vi.spyOn(fs, "writeFileSync").mockImplementation(reject),
    vi.spyOn(fs, "renameSync").mockImplementation(reject),
    vi.spyOn(fs, "unlinkSync").mockImplementation(reject),
    vi.spyOn(fs, "rmSync").mockImplementation(reject),
    vi.spyOn(fs, "rmdirSync").mockImplementation(reject),
    vi.spyOn(fs.promises, "writeFile").mockImplementation(async () => reject()),
    vi.spyOn(fs.promises, "rename").mockImplementation(async () => reject()),
    vi.spyOn(fs.promises, "unlink").mockImplementation(async () => reject()),
    vi.spyOn(fs.promises, "rm").mockImplementation(async () => reject()),
    vi.spyOn(fs.promises, "mkdir").mockImplementation(async () => reject()),
  ];
  return {
    expectNone: () => { for (const spy of spies) expect(spy).not.toHaveBeenCalled(); },
    restore: () => { for (const spy of spies) spy.mockRestore(); },
  };
}

async function expectNoEffects(f: Fixture, action: () => Promise<void>) {
  const before = diskImage(f.dataRoot);
  const writes = mutationTripwire();
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    await action();
    writes.expectNone();
  } finally {
    writes.restore();
    errors.mockRestore();
    expect(diskImage(f.dataRoot)).toEqual(before);
  }
}

function tails(): Map<string, Promise<void>> {
  const value = Reflect.get(globalThis, Symbol.for("mystudio.storage-mutation-tails")) as Map<string, Promise<void>> | undefined;
  if (!value) throw new Error("Actual mutation lock table missing");
  return value;
}

async function holdContentLock(target: string) {
  let release!: () => void;
  let started!: () => void;
  const entered = new Promise<void>((resolve) => { started = resolve; });
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const done = withFileStorageMutationLock(target, async () => { started(); await blocked; });
  await entered;
  return { release, done, tail: tails().get(target) };
}

describe("unbound raw APIs capture one resolver root for fence and action", { timeout: 15_000 }, () => {
  for (const mode of ["corrupt", "missing-bundle"] as const) {
    for (const operation of ["read", "write", "exists"] as const) {
      it(`${operation} remains on first no-journal A when resolver next returns ${mode} B`, () => {
        const f = fixture();
        fs.writeFileSync(path.join(f.otherRoot, "store", "studio-workflow-store.json"), AFTER);
        if (operation === "exists") fs.renameSync(path.join(f.otherRoot, "store", "studio-workflow-store.json"), path.join(f.otherRoot, "retained-legacy.json"));
        pendingJournal(f, f.otherRoot, mode);
        const otherBefore = diskImage(f.otherRoot);
        const resolver = vi.fn((id: string) => id === f.id ? resolver.mock.calls.length === 1 ? f.root : f.otherRoot : undefined);
        setProjectLocationResolver(resolver);
        // Prevent RED from writing through the resolver drift into pending B.
        const mkdir = fs.mkdirSync.bind(fs);
        const write = vi.spyOn(fs, "mkdirSync").mockImplementation((target, options) => {
          if (String(target) === f.otherRoot || String(target).startsWith(f.otherRoot + path.sep)) throw new Error("Pending B mutation tripwire");
          return mkdir(target, options as fs.MakeDirectoryOptions & { recursive: true });
        });
        let result: unknown;
        let failure: unknown;
        try {
          try {
            result = operation === "read" ? readStudioWorkflowStore(f.dataRoot, f.id)
              : operation === "write" ? writeStudioWorkflowStore(f.dataRoot, f.id, AFTER)
              : studioWorkflowStoreExists(f.dataRoot, f.id);
          } catch (error) { failure = error; }
          expect.soft(failure).toBeUndefined();
          expect.soft(resolver).toHaveBeenCalledTimes(1);
          expect.soft(write.mock.calls.filter(([target]) => String(target).startsWith(f.otherRoot + path.sep))).toEqual([]);
          if (operation === "read") expect.soft(result).toMatchObject({ raw: BEFORE, source: "legacy" });
          else if (operation === "exists") expect.soft(result).toBe(true);
          else {
            expect.soft(result).toMatchObject({ shardNames: expect.any(Array) });
            const shardRoot = path.join(f.root, "store", "studio-workflow");
            const plan = planStudioWorkflowShards(AFTER, { emitChapterIndex: true });
            expect.soft(JSON.parse(fs.readFileSync(path.join(shardRoot, "manifest.json"), "utf8"))).toEqual(plan.manifest);
            for (const file of plan.files) expect.soft(fs.readFileSync(path.join(shardRoot, file.name), "utf8")).toBe(file.content);
          }
        } finally {
          write.mockRestore();
          expect(diskImage(f.otherRoot)).toEqual(otherBefore);
        }
      });
    }
  }

  for (const layout of ["missing-root", "legacy-flat", "migrated"] as const) {
    it(`keeps no-journal raw read/write/exists compatible for ${layout}`, () => {
      const f = fixture();
      let root = f.root;
      if (layout === "missing-root") root = path.join(f.dataRoot, "not-created", "new-project");
      if (layout === "legacy-flat") {
        root = path.join(f.dataRoot, "flat-project");
        fs.mkdirSync(root);
        fs.writeFileSync(path.join(root, "studio-workflow-store.json"), BEFORE);
      }
      setProjectLocationResolver((id) => id === f.id ? root : undefined);
      expect(readStudioWorkflowStore(f.dataRoot, f.id)).toEqual(layout === "missing-root" ? null : expect.objectContaining({ raw: BEFORE, source: "legacy" }));
      expect(studioWorkflowStoreExists(f.dataRoot, f.id)).toBe(layout !== "missing-root");
      expect(writeStudioWorkflowStore(f.dataRoot, f.id, AFTER).shardNames.length).toBeGreaterThan(0);
      expect(studioWorkflowStoreExists(f.dataRoot, f.id)).toBe(true);
      expect(readStudioWorkflowStore(f.dataRoot, f.id)).toMatchObject({ state: { workflowConfig: { name: "changed" } }, source: "sharded" });
      expect(fs.existsSync(path.join(root, JOURNAL))).toBe(false);
    });
  }
});

describe("unprotected project-file unscoped text cannot hardlink into pending registered bytes", { timeout: 15_000 }, () => {
  for (const mode of ["corrupt", "missing-bundle"] as const) {
    for (const kind of ["manifest", "legacy", "shard"] as const) {
      it(`refuses ${kind} hardlink with ${mode} journal before mkdir or write`, async () => {
        const f = fixture();
        const plan = planStudioWorkflowShards(BEFORE, { emitChapterIndex: true });
        const shardDir = path.join(f.root, "store", "studio-workflow");
        fs.mkdirSync(shardDir);
        for (const file of plan.files) {
          const target = path.join(shardDir, file.name);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, file.content);
        }
        const manifest = path.join(shardDir, "manifest.json");
        fs.writeFileSync(manifest, JSON.stringify(plan.manifest));
        const source = kind === "manifest" ? manifest : kind === "legacy"
          ? path.join(f.root, "store", "studio-workflow-store.json") : path.join(shardDir, plan.manifest.shards[0]!);
        const alias = path.join(f.dataRoot, "unscoped-alias.txt");
        fs.linkSync(source, alias);
        expect(fs.statSync(source).nlink).toBe(2);
        expect(fs.statSync(alias).ino).toBe(fs.statSync(source).ino);
        pendingJournal(f, f.root, mode);
        await expectNoEffects(f, async () => {
          expect(await f.invoke("project-file-write-text", "unscoped-alias.txt", AFTER)).toMatchObject({ success: false });
        });
        expect(fs.statSync(source).nlink).toBe(2);
        expect(fs.statSync(alias).nlink).toBe(2);
      });
    }
  }

  it("allows ordinary unaliased text without a journal or in-memory protection", async () => {
    const f = fixture();
    expect(await f.invoke("project-file-write-text", "ordinary.txt", "ordinary bytes")).toMatchObject({ success: true });
    expect(fs.readFileSync(path.join(f.dataRoot, "ordinary.txt"), "utf8")).toBe("ordinary bytes");
  });

  it("allows an ordinary parent symlink without a journal", async () => {
    const f = fixture();
    fs.symlinkSync(f.root, path.join(f.dataRoot, "ordinary-alias"), "dir");
    expect(await f.invoke("project-file-write-text", "ordinary-alias/notes.txt", "ordinary alias bytes")).toMatchObject({ success: true });
    expect(fs.readFileSync(path.join(f.root, "notes.txt"), "utf8")).toBe("ordinary alias bytes");
  });
});

type Drift = "registration" | "ancestor-symlink" | "journal";
function injectDrift(f: Fixture, drift: Drift) {
  if (drift === "registration") f.changeRegistration();
  else if (drift === "journal") pendingJournal(f, f.root, "corrupt");
  else {
    fs.renameSync(path.join(f.root, "assets"), path.join(f.root, "assets-retained"));
    fs.symlinkSync(path.join(f.otherRoot, "assets"), path.join(f.root, "assets"), "dir");
  }
}

type QueuedOperation = "storage-set" | "storage-rename" | "binary" | "move" | "image";
function queuedOperation(f: Fixture, operation: QueuedOperation): { target: string; invoke: () => Promise<unknown>; scalar: boolean } {
  if (operation === "storage-set") return { target: path.join(f.root, "assets", "target.json"), scalar: true,
    invoke: () => f.invoke("file-storage-set", `_p/${f.id}/assets/target`, AFTER) };
  if (operation === "storage-rename") return { target: path.join(f.root, "assets", "source.bin.json"), scalar: true,
    invoke: () => f.invoke("file-storage-rename", `_p/${f.id}/assets/source.bin`, `_p/${f.id}/assets/target`) };
  if (operation === "move") return { target: path.join(f.root, "assets", "source.bin"), scalar: false,
    invoke: () => f.invoke("project-file-move", { projectId: f.id, fromRelative: "assets/source.bin", toRelative: "assets/target.bin" }) };
  return { target: path.join(f.root, "assets", "target.bin"), scalar: false,
    invoke: () => operation === "binary"
      ? f.invoke("project-file-write-binary", { projectId: f.id, relativePath: "assets/target.bin", bytes: new Uint8Array([1, 2, 3]) })
      : f.invoke("project-file-save-image", { projectId: f.id, relativePath: "assets/target.bin", source: "data:image/png;base64,AQID" }) };
}

async function expectQueued(f: Fixture, operation: QueuedOperation, drift?: Drift) {
  if (operation === "storage-rename") fs.writeFileSync(path.join(f.root, "assets", "source.bin.json"), '{ "source": true }\n');
  const action = queuedOperation(f, operation);
  const held = await holdContentLock(action.target);
  let pending: Promise<unknown> | undefined;
  try {
    pending = action.invoke();
    await vi.waitFor(() => {
      expect(tails().has(action.target)).toBe(true);
      expect(tails().get(action.target)).not.toBe(held.tail);
    });
    // The actual IPC owns the project sentinel while awaiting the actual content lock.
    expect(tails().has(path.join(f.root, ".artifact-delete-project.lock"))).toBe(true);
    expect(f.owner.isCurrent()).toBe(true);
    if (drift) injectDrift(f, drift);
    const finish = async () => {
      held.release();
      await held.done;
      const result = await pending;
      expect(f.owner.isCurrent()).toBe(true);
      if (action.scalar) expect(result).toBe(!drift);
      else expect(result).toMatchObject({ success: !drift });
    };
    if (drift) await expectNoEffects(f, finish);
    else await finish();
  } finally {
    held.release();
    await held.done;
    await pending;
  }
}

describe("actual IPC repeats admission after waiting for the content lock", { timeout: 15_000 }, () => {
  for (const operation of ["storage-set", "storage-rename", "binary", "move", "image"] as const) {
    for (const drift of ["registration", "ancestor-symlink", "journal"] as const) {
      it(`${operation} refuses ${drift} after content-lock queue without changing any bytes`, async () => {
        await expectQueued(fixture(), operation, drift);
      });
    }
    it(`${operation} succeeds after a real content-lock queue when admission is unchanged`, async () => {
      const f = fixture();
      await expectQueued(f, operation);
      const target = path.join(f.root, "assets", operation.startsWith("storage-") ? "target.json" : "target.bin");
      expect(fs.existsSync(target)).toBe(true);
      if (operation === "move") expect(fs.readFileSync(target, "utf8")).toBe("source bytes");
      if (operation === "binary") expect(fs.readFileSync(target)).toEqual(Buffer.from([1, 2, 3]));
      if (operation === "image") expect(fs.readFileSync(target, "utf8")).toBe("image bytes");
    });
  }
});

describe("image source await is another admission boundary with an unchanged owner", { timeout: 15_000 }, () => {
  for (const drift of ["registration", "ancestor-symlink", "journal"] as const) {
    it(`refuses ${drift} injected during actual deferred readImageSource before mkdir/write`, async () => {
      const f = fixture();
      let release!: (value: { buffer: Buffer; mimeType: string }) => void;
      let entered!: () => void;
      const started = new Promise<void>((resolve) => { entered = resolve; });
      const image = new Promise<{ buffer: Buffer; mimeType: string }>((resolve) => { release = resolve; });
      f.readImageSource.mockImplementationOnce(() => { entered(); return image; });
      let pending: Promise<unknown> | undefined;
      try {
        pending = f.invoke("project-file-save-image", { projectId: f.id, relativePath: "assets/new-parent/image.png", source: "fixture-image-source" });
        await started;
        expect(f.readImageSource).toHaveBeenCalledExactlyOnceWith("fixture-image-source");
        expect(f.owner.isCurrent()).toBe(true);
        injectDrift(f, drift);
        await expectNoEffects(f, async () => {
          release({ buffer: Buffer.from("deferred image bytes"), mimeType: "image/png" });
          expect(await pending).toMatchObject({ success: false });
          expect(f.owner.isCurrent()).toBe(true);
        });
      } finally {
        release({ buffer: Buffer.from("deferred image bytes"), mimeType: "image/png" });
        await pending;
      }
    });
  }
});

describe("file-storage revalidates native root and store layout after content-lock wait", { timeout: 15_000 }, () => {
  it("refuses changed getDataDir while unscoped set waits for its actual content lock", async () => {
    const f = fixture();
    const target = path.join(f.dataRoot, "ordinary.json");
    const held = await holdContentLock(target);
    let pending: Promise<unknown> | undefined;
    try {
      pending = f.invoke("file-storage-set", "ordinary", AFTER);
      await vi.waitFor(() => { expect(tails().get(target)).not.toBe(held.tail); });
      expect(tails().has(target)).toBe(true);
      f.changeDataDir();
      await expectNoEffects(f, async () => {
        held.release();
        await held.done;
        expect(await pending).toBe(false);
        expect(f.owner.isCurrent()).toBe(true);
      });
    } finally {
      held.release();
      await held.done;
      await pending;
    }
  });

  it("refuses replaced store directory while project set waits for its actual content lock", async () => {
    const f = fixture();
    const target = path.join(f.root, "store", "studio-workflow-store.json");
    const held = await holdContentLock(target);
    let pending: Promise<unknown> | undefined;
    try {
      pending = f.invoke("file-storage-set", `_p/${f.id}/studio-workflow-store`, AFTER);
      await vi.waitFor(() => {
        expect(tails().has(target)).toBe(true);
        expect(tails().get(target)).not.toBe(held.tail);
      });
      expect(tails().has(path.join(f.root, ".artifact-delete-project.lock"))).toBe(true);
      fs.renameSync(path.join(f.root, "store"), path.join(f.root, "store-retained"));
      fs.mkdirSync(path.join(f.root, "store"));
      fs.writeFileSync(path.join(f.root, "store", "_store-layout-v1.json"), '{"version":1}');
      await expectNoEffects(f, async () => {
        held.release();
        await held.done;
        expect(await pending).toBe(false);
        expect(f.owner.isCurrent()).toBe(true);
      });
    } finally {
      held.release();
      await held.done;
      await pending;
    }
  });
});
