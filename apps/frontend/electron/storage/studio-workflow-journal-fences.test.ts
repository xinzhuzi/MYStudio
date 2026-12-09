// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";

const boundary = vi.hoisted(() => ({ handlers: new Map<string, (...args: unknown[]) => unknown>() }));
vi.mock("electron", () => ({ ipcMain: { handle: (name: string, handler: (...args: unknown[]) => unknown) => boundary.handlers.set(name, handler) } }));
vi.mock("../ipc/trusted-sender", () => ({ isTrustedSenderFrame: () => true }));

import { registerFileStorageIpcHandlers } from "../ipc/files/file-storage-ipc";
import { setProjectLocationResolver, type ProjectLocationResolver } from "./storage-paths";
import { createStudioWorkflowProjectGate, isStudioWorkflowProjectProtected } from "./studio-workflow-project-gate";
import { readStudioWorkflowStore, studioWorkflowStoreExists, writeStudioWorkflowStore } from "./studio-workflow-store-io";

const JOURNAL = ".studio-workflow-save-journal.json";
const BUNDLES = ".studio-workflow-save-bundles";
const BEFORE = '{"state":{"workflowConfig":{"name":"original"}},"version":10}';
const AFTER = '{"state":{"workflowConfig":{"name":"new"}},"version":10}';
const resolverKey = Symbol.for("mystudio.project-location-resolver");
const fixtures = createStorageTestFixtures();
const fixtureCleanups: Array<() => void> = [];
afterEach(() => {
  let failure: unknown;
  for (const cleanup of fixtureCleanups.splice(0).reverse()) {
    try { cleanup(); } catch (error) { failure ??= error; }
  }
  vi.restoreAllMocks();
  if (failure !== undefined) throw failure;
});

function fixture(options: { external?: boolean; locations?: (id: string, root: string) => Record<string, string> } = {}) {
  const dataRoot = fs.realpathSync(fixtures.makeDir("workflow-journal-fences-"));
  const id = `journal-fences-${crypto.randomUUID()}`;
  const root = options.external ? path.join(dataRoot, "external-project") : path.join(dataRoot, "_p", id);
  fs.mkdirSync(path.join(root, "store"), { recursive: true });
  fs.writeFileSync(path.join(root, "store", "_store-layout-v1.json"), '{"version":1}');
  fs.writeFileSync(path.join(root, "store", "studio-workflow-store.json"), BEFORE);
  const globals = globalThis as typeof globalThis & { [resolverKey]?: ProjectLocationResolver };
  const previousResolver = globals[resolverKey];
  const allLocations = () => options.locations ? options.locations(id, root) : { [id]: root };
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    try { expect(isStudioWorkflowProjectProtected(id)).toBe(false); }
    finally {
      const projects = Reflect.get(globalThis, Symbol.for("mystudio.studio-workflow-protected-projects")) as Map<string, unknown> | undefined;
      projects?.delete(id);
      const authorities = Reflect.get(globalThis, Symbol.for("mystudio.studio-workflow-journal-authorities")) as Set<WeakRef<typeof allLocations>> | undefined;
      for (const reference of authorities ?? []) if (reference.deref() === allLocations) authorities?.delete(reference);
      setProjectLocationResolver(previousResolver ?? null);
    }
  };
  // Register cleanup before installing globals or registering handlers: setup can throw.
  fixtureCleanups.push(restore);
  const gate = createStudioWorkflowProjectGate(allLocations);
  setProjectLocationResolver((projectId) => projectId === id ? root : previousResolver?.(projectId));
  const frame = { url: "file:///application/renderer/index.html" };
  const sender = { mainFrame: frame, isDestroyed: () => false, getURL: () => frame.url };
  const window = { webContents: sender, isDestroyed: () => false };
  const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  registerFileStorageIpcHandlers({ getDataDir: () => dataRoot, studioWorkflowProjectGate: gate, getWindow: () => window as unknown as BrowserWindow });
  const handlers = new Map(boundary.handlers);
  const invoke = (channel: string, ...args: string[]) => {
    const handler = handlers.get(channel);
    if (!handler) throw new Error(`Missing registered handler ${channel}`);
    return handler(event, ...args);
  };
  expect(isStudioWorkflowProjectProtected(id)).toBe(false);
  return { dataRoot, root, id, gate, invoke, restore };
}
type Fixture = ReturnType<typeof fixture>;

/** Byte image includes all names and directories, so even empty mkdir is visible. */
function diskImage(root: string): Record<string, string> {
  const image: Record<string, string> = {};
  const visit = (directory: string) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      const relative = path.relative(root, target);
      image[relative] = entry.isSymbolicLink() ? `symlink:${fs.readlinkSync(target)}`
        : entry.isDirectory() ? "directory" : fs.readFileSync(target).toString("base64");
      if (entry.isDirectory()) visit(target);
    }
  };
  visit(root);
  return image;
}

/** RED must record attempted effects without deleting or replacing fixture bytes. */
function mutationTripwire() {
  const reject = () => { throw new Error("fixture mutation tripwire reached action"); };
  const spies = [
    vi.spyOn(fs, "writeFileSync").mockImplementation(reject),
    vi.spyOn(fs, "mkdirSync").mockImplementation(reject),
    vi.spyOn(fs, "renameSync").mockImplementation(reject),
    vi.spyOn(fs, "unlinkSync").mockImplementation(reject),
    vi.spyOn(fs, "rmSync").mockImplementation(reject),
    vi.spyOn(fs, "rmdirSync").mockImplementation(reject),
    vi.spyOn(fs.promises, "rm").mockImplementation(async () => reject()),
  ];
  return {
    expectNone: () => { for (const spy of spies) expect(spy).not.toHaveBeenCalled(); },
    restore: () => { for (const spy of spies) spy.mockRestore(); },
  };
}

function pendingJournal(f: Fixture, mode: "corrupt" | "missing-bundle") {
  if (mode === "corrupt") {
    fs.writeFileSync(path.join(f.root, JOURNAL), "{broken-journal");
    return;
  }
  const transactionId = crypto.randomUUID();
  // Negative input only: exact staged journal schema, but no bundle exists.
  fs.writeFileSync(path.join(f.root, JOURNAL), JSON.stringify({
    protocol: 1, transactionId, projectId: f.id, projectIdentity: f.gate.admit(f.id).identity,
    phase: "prepared", bundleFile: `${BUNDLES}/${transactionId}.json`, bundleSha256: "0".repeat(64),
  }));
}

async function expectNoEffects(f: Fixture, action: () => void | Promise<void>) {
  const before = diskImage(f.dataRoot);
  const writes = mutationTripwire();
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    await action();
    writes.expectNone();
    expect(diskImage(f.dataRoot)).toEqual(before);
  } finally {
    writes.restore();
    errors.mockRestore();
    // Preserve and inspect fixture even when the behavioral assertion is RED.
    expect(diskImage(f.dataRoot)).toEqual(before);
  }
}

function useParentAlias(f: Fixture): string {
  // Model /var as a parent-component alias, outside the project image.
  const parentLink = path.join(fixtures.makeDir("workflow-journal-alias-"), "parent");
  fs.symlinkSync(path.dirname(f.root), parentLink, "junction");
  const alias = path.join(parentLink, path.basename(f.root));
  expect(alias).not.toBe(f.root);
  expect(fs.realpathSync(alias)).toBe(f.root);
  setProjectLocationResolver((id) => id === f.id ? alias : undefined);
  return alias;
}

function protectFixture(f: Fixture): () => void {
  const projects = Reflect.get(globalThis, Symbol.for("mystudio.studio-workflow-protected-projects")) as Map<string, unknown>;
  const previous = projects.get(f.id);
  f.gate.protect(f.id);
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    if (previous === undefined) projects.delete(f.id);
    else projects.set(f.id, previous);
  };
  fixtureCleanups.push(restore);
  return restore;
}

describe("journal review regressions through existing raw and IPC APIs", { timeout: 10_000 }, () => {
  it("allows an ordinary unscoped parent alias without a journal", async () => {
    const f = fixture();
    try {
      fs.symlinkSync(f.root, path.join(f.dataRoot, "alias"), "dir");
      expect(await f.invoke("file-storage-set", "alias/notes", '{"alias":true}')).toBe(true);
      expect(JSON.parse(fs.readFileSync(path.join(f.root, "notes.json"), "utf8"))).toEqual({ alias: true });
      expect(fs.existsSync(path.join(f.root, JOURNAL))).toBe(false);
    } finally { f.restore(); }
  });

  for (const mode of ["corrupt", "missing-bundle"] as const) {
    it(`refuses an unscoped parent alias into a ${mode} project including a missing final parent`, async () => {
      const f = fixture();
      try {
        fs.symlinkSync(f.root, path.join(f.dataRoot, "alias"), "dir");
        pendingJournal(f, mode);
        await expectNoEffects(f, async () => {
          expect(await f.invoke("file-storage-set", "alias/notes", AFTER)).toBe(false);
          expect(await f.invoke("file-storage-set", "alias/not-created/notes", AFTER)).toBe(false);
        });
      } finally { f.restore(); }
    });
  }

  it("refuses an unscoped physical alias to a reserved journal even before it exists", async () => {
    const f = fixture();
    try {
      fs.symlinkSync(f.root, path.join(f.dataRoot, "alias"), "dir");
      await expectNoEffects(f, async () => {
        expect(await f.invoke("file-storage-set", `alias/${JOURNAL.slice(0, -5)}`, AFTER)).toBe(false);
        expect(await f.invoke("file-storage-set", `alias/${BUNDLES}/new`, AFTER)).toBe(false);
      });
    } finally { f.restore(); }
  });

  it("keeps unbound /var alias raw read, exists and write compatible without a journal", () => {
    const f = fixture();
    try {
      useParentAlias(f);
      expect(readStudioWorkflowStore(f.dataRoot, f.id)).toMatchObject({ raw: BEFORE, source: "legacy" });
      expect(studioWorkflowStoreExists(f.dataRoot, f.id)).toBe(true);
      expect(writeStudioWorkflowStore(f.dataRoot, f.id, AFTER).shardNames.length).toBeGreaterThan(0);
      expect(readStudioWorkflowStore(f.dataRoot, f.id)).toMatchObject({ state: { workflowConfig: { name: "new" } }, source: "sharded" });
      expect(fs.existsSync(path.join(f.root, JOURNAL))).toBe(false);
    } finally { f.restore(); }
  });

  for (const mode of ["corrupt", "missing-bundle"] as const) {
    for (const operation of ["read", "write", "exists"] as const) {
      it(`refuses unbound /var alias raw ${operation} with ${mode} journal before any mutation`, async () => {
        const f = fixture();
        try {
          pendingJournal(f, mode);
          useParentAlias(f);
          await expectNoEffects(f, () => {
            const call = () => operation === "read" ? readStudioWorkflowStore(f.dataRoot, f.id)
              : operation === "write" ? writeStudioWorkflowStore(f.dataRoot, f.id, AFTER)
              : studioWorkflowStoreExists(f.dataRoot, f.id);
            expect(call).toThrow(/journal|bundle/i);
          });
        } finally { f.restore(); }
      });
    }
  }

  it("retains nonexistent unbound raw root read, exists and first-write behavior", () => {
    const f = fixture();
    try {
      const root = path.join(f.dataRoot, "not-created", "new-project");
      setProjectLocationResolver((id) => id === f.id ? root : undefined);
      expect(fs.existsSync(root)).toBe(false);
      const before = diskImage(f.dataRoot);
      expect(readStudioWorkflowStore(f.dataRoot, f.id)).toBeNull();
      expect(studioWorkflowStoreExists(f.dataRoot, f.id)).toBe(false);
      expect(diskImage(f.dataRoot)).toEqual(before);
      expect(writeStudioWorkflowStore(f.dataRoot, f.id, AFTER).shardNames.length).toBeGreaterThan(0);
      expect(studioWorkflowStoreExists(f.dataRoot, f.id)).toBe(true);
      expect(readStudioWorkflowStore(f.dataRoot, f.id)).toMatchObject({ state: { workflowConfig: { name: "new" } } });
      expect(fs.existsSync(path.join(root, JOURNAL))).toBe(false);
    } finally { f.restore(); }
  });

  for (const mode of ["throws", "invalid-root"] as const) {
    it(`isolates two simultaneously live gate registries when the other callback ${mode}`, async () => {
      const good = fixture();
      let invalid = false;
      const bad = fixture({ locations: (id, root) => {
        if (!invalid) return { [id]: root };
        if (mode === "throws") throw new Error("fixture registry callback unavailable");
        return { [id]: "relative-invalid-root" };
      } });
      const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
        // Both gates remain strongly referenced and admitted before one changes.
        expect(good.gate.admit(good.id).root).toBe(good.root);
        expect(bad.gate.admit(bad.id).root).toBe(bad.root);
        invalid = true;
        expect(await good.invoke("file-storage-set", `_p/${good.id}/notes`, '{"isolated":true}')).toBe(true);
        expect(await good.invoke("file-storage-set", "ordinary", '{"isolated":true}')).toBe(true);
        expect(JSON.parse(fs.readFileSync(path.join(good.root, "notes.json"), "utf8"))).toEqual({ isolated: true });
        expect(JSON.parse(fs.readFileSync(path.join(good.dataRoot, "ordinary.json"), "utf8"))).toEqual({ isolated: true });
        await expectNoEffects(bad, async () => {
          expect(await bad.invoke("file-storage-set", `_p/${bad.id}/notes`, AFTER)).toBe(false);
          // Unscoped mutation still belongs to this bad gate's own authority.
          expect(await bad.invoke("file-storage-set", "ordinary", AFTER)).toBe(false);
        });
      } finally {
        errors.mockRestore();
        bad.restore();
        good.restore();
      }
    });
  }

  for (const protectedProject of [false, true]) {
    it(`sets exact _p.json beside an external no-journal project with protection=${protectedProject}`, async () => {
      const f = fixture({ external: true });
      const unprotect = protectedProject ? protectFixture(f) : () => undefined;
      try {
        const projectBefore = diskImage(f.root);
        expect(await f.invoke("file-storage-set", "_p", '{"nativeFile":true}')).toBe(true);
        expect(JSON.parse(fs.readFileSync(path.join(f.dataRoot, "_p.json"), "utf8"))).toEqual({ nativeFile: true });
        expect(diskImage(f.root)).toEqual(projectBefore);
        expect(fs.existsSync(path.join(f.root, JOURNAL))).toBe(false);
      } finally { unprotect(); f.restore(); }
    });
  }

  it("blocks the actual _p directory when it overlaps a pending registered project", async () => {
    const f = fixture();
    try {
      pendingJournal(f, "missing-bundle");
      await expectNoEffects(f, async () => {
        expect(await f.invoke("file-storage-remove-dir", "_p")).toBe(false);
      });
    } finally { f.restore(); }
  });

  it("allows a disjoint native _p directory with an external no-journal registry without deleting it", async () => {
    const f = fixture({ external: true });
    try {
      const directory = path.join(f.dataRoot, "_p");
      fs.mkdirSync(directory);
      fs.writeFileSync(path.join(directory, "retained.txt"), "must remain");
      const before = diskImage(f.dataRoot);
      const writes = mutationTripwire();
      // Record the authorized deletion API call, and deliberately perform no I/O.
      const removal = vi.spyOn(fs.promises, "rm").mockResolvedValue(undefined);
      try {
        expect(await f.invoke("file-storage-remove-dir", "_p")).toBe(true);
        expect(removal).toHaveBeenCalledExactlyOnceWith(directory, { recursive: true, force: true });
        removal.mockClear();
        writes.expectNone();
        expect(diskImage(f.dataRoot)).toEqual(before);
      } finally { writes.restore(); }
    } finally { f.restore(); }
  });
});

describe("disk journal fences through actual raw, gate and file-storage entry points", { timeout: 10_000 }, () => {
  for (const mode of ["corrupt", "missing-bundle"] as const) {
    for (const operation of ["read", "write", "exists"] as const) {
      it(`refuses raw ${operation} with ${mode} journal and no memory protection`, async () => {
        const f = fixture();
        try {
          pendingJournal(f, mode);
          await expectNoEffects(f, () => {
            const call = () => operation === "read" ? readStudioWorkflowStore(f.dataRoot, f.id)
              : operation === "write" ? writeStudioWorkflowStore(f.dataRoot, f.id, AFTER)
              : studioWorkflowStoreExists(f.dataRoot, f.id);
            expect(call).toThrow(/journal|bundle/i);
          });
        } finally { f.restore(); }
      });
    }
  }

  it("rejects corrupt pending journal before the project gate action and preserves bytes", async () => {
    const f = fixture();
    try {
      pendingJournal(f, "corrupt");
      const action = vi.fn(() => "entered");
      await expectNoEffects(f, async () => {
        await expect(f.gate.withProject(f.id, action)).rejects.toThrow(/journal|JSON|invalid/i);
        expect(action).not.toHaveBeenCalled();
      });
    } finally { f.restore(); }
  });

  for (const operation of ["set", "remove", "rename-source", "rename-destination", "remove-dir"] as const) {
    it(`refuses ${operation} on reserved journal and bundle paths without memory protection`, async () => {
      const f = fixture();
      try {
        // No pending record: reserved names must be blocked independently of recovery.
        fs.mkdirSync(path.join(f.root, BUNDLES));
        fs.writeFileSync(path.join(f.root, BUNDLES, "retained.json"), "immutable-bundle");
        fs.writeFileSync(path.join(f.root, "ordinary.json"), "ordinary-original");
        const reserved = operation === "remove-dir" ? [BUNDLES, `${BUNDLES}/nested`]
          : [JOURNAL.slice(0, -5), `${BUNDLES}/retained`];
        for (const target of reserved) {
          const key = `_p/${f.id}/${target}`;
          await expectNoEffects(f, async () => {
            const result = operation === "set" ? await f.invoke("file-storage-set", key, AFTER)
              : operation === "remove" ? await f.invoke("file-storage-remove", key)
              : operation === "rename-source" ? await f.invoke("file-storage-rename", key, `_p/${f.id}/moved`)
              : operation === "rename-destination" ? await f.invoke("file-storage-rename", `_p/${f.id}/ordinary`, key)
              : await f.invoke("file-storage-remove-dir", key);
            expect(result).toBe(false);
          });
        }
      } finally { f.restore(); }
    });
  }

  it("refuses project and unscoped native ancestor removal without project memory protection", async () => {
    const f = fixture();
    try {
      pendingJournal(f, "corrupt");
      for (const prefix of [`_p/${f.id}`, "_p"]) {
        await expectNoEffects(f, async () => {
          expect(await f.invoke("file-storage-remove-dir", prefix)).toBe(false);
        });
      }
    } finally { f.restore(); }
  });

  it("retains raw legacy read/write/exists and ordinary IPC behavior when no journal exists", async () => {
    const f = fixture();
    try {
      expect(readStudioWorkflowStore(f.dataRoot, f.id)).toMatchObject({ raw: BEFORE, source: "legacy" });
      expect(studioWorkflowStoreExists(f.dataRoot, f.id)).toBe(true);
      const result = writeStudioWorkflowStore(f.dataRoot, f.id, AFTER);
      expect(result.shardNames.length).toBeGreaterThan(0);
      expect(readStudioWorkflowStore(f.dataRoot, f.id)).toMatchObject({ source: "sharded", state: { workflowConfig: { name: "new" } } });
      expect(await f.invoke("file-storage-set", `_p/${f.id}/notes`, '{"safe":true}')).toBe(true);
      expect(JSON.parse(fs.readFileSync(path.join(f.root, "notes.json"), "utf8"))).toEqual({ safe: true });
      expect(await f.gate.withProject(f.id, () => "ordinary action")).toBe("ordinary action");
      expect(fs.existsSync(path.join(f.root, JOURNAL))).toBe(false);
    } finally { f.restore(); }
  });
});
