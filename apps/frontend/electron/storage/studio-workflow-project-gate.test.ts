// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
const mocks = vi.hoisted(() => ({ handlers: new Map<string, (...args: unknown[]) => unknown>() }));
vi.mock("electron", () => ({ ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => mocks.handlers.set(channel, handler) } }));
vi.mock("../ipc/trusted-sender", () => ({ isTrustedSenderFrame: () => true }));
import { createStudioWorkflowProjectGate, resolveStudioWorkflowProjectPath } from "./studio-workflow-project-gate";
import { withFileStorageMutationLock } from "./storage-mutation-locks";
import { registerFileStorageIpcHandlers } from "../ipc/files/file-storage-ipc";
import { registerProjectFileIpcHandlers } from "../ipc/files/project-file-ipc";
import { readStudioWorkflowStore, writeStudioWorkflowStore } from "./studio-workflow-store-io";
import { setProjectLocationResolver } from "./storage-paths";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";

let sequence = 0;
function fixture() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workflow-gate-")));
  const id = `gate-${++sequence}`;
  const allLocations = vi.fn(() => ({ [id]: root }));
  const gate = createStudioWorkflowProjectGate(allLocations);
  const frame = { url: "file:///application/renderer/index.html" };
  const sender = { mainFrame: frame, isDestroyed: () => false, getURL: () => frame.url };
  const window = { webContents: sender, isDestroyed: () => false };
  const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  const getWindow = () => window as unknown as BrowserWindow;
  const getDataDir = vi.fn((): string => { throw new Error("native resolver must not run"); });
  const readImageSource = vi.fn(async () => ({ buffer: Buffer.from("overwrite"), mimeType: "image/png" }));
  registerFileStorageIpcHandlers({ getDataDir, studioWorkflowProjectGate: gate, getWindow });
  registerProjectFileIpcHandlers({ getDataDir, getAssetsRoot: () => root, readImageSource, getMimeType: () => "text/plain", studioWorkflowProjectGate: gate, getWindow });
  return { root, id, allLocations, gate, frame, event, getDataDir, readImageSource };
}
afterEach(() => { vi.restoreAllMocks(); });

describe("strict project gate", { timeout: 15_000 }, () => {
  it("admits only own canonical registered roots and rejects symlink/duplicate aliases", () => {
    const f = fixture();
    expect(f.gate.admit(f.id).root).toBe(f.root);
    expect(() => f.gate.admit("missing")).toThrow(/registered/);
    const alias = `${f.root}-alias`;
    fs.symlinkSync(f.root, alias);
    expect(() => createStudioWorkflowProjectGate(() => ({ alias })).admit("alias")).toThrow(/canonical|alias/);
    expect(() => createStudioWorkflowProjectGate(() => ({ a: f.root, b: f.root })).admit("a")).toThrow(/alias/);
  });
  it.each(["file", "directory", "symlink", "invalid-json"])("rejects a %s deletion journal without recovery or mutation", async (mode) => {
    const f = fixture();
    const journal = path.join(f.root, ".artifact-delete-journal.json");
    if (mode === "directory") fs.mkdirSync(journal);
    else if (mode === "symlink") fs.symlinkSync(path.join(f.root, "missing"), journal);
    else fs.writeFileSync(journal, mode === "invalid-json" ? "{" : "{}");
    const action = vi.fn();
    await expect(f.gate.withProject(f.id, action)).rejects.toThrow(/journal|canonical|alias/);
    expect(action).not.toHaveBeenCalled();
    expect(fs.lstatSync(journal)).toBeDefined();
  });
  it("rechecks owner before registry/disk after waiting for the deletion sentinel", async () => {
    const f = fixture();
    let release!: () => void;
    let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const held = withFileStorageMutationLock(path.join(f.root, ".artifact-delete-project.lock"), async () => {
      started(); await new Promise<void>((resolve) => { release = resolve; });
    });
    await entered;
    let current = true;
    const action = vi.fn();
    const pending = f.gate.withProject(f.id, action, () => { if (!current) throw new Error("owner changed"); });
    await Promise.resolve();
    const calls = f.allLocations.mock.calls.length;
    const disk = vi.spyOn(fs, "lstatSync");
    current = false;
    release(); await held;
    await expect(pending).rejects.toThrow("owner changed");
    expect(f.allLocations).toHaveBeenCalledTimes(calls);
    expect(disk).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
  });
  it("re-admits root identity after waiting and honors quarantine", async () => {
    const f = fixture();
    const replacement = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workflow-gate-other-")));
    let calls = 0;
    f.allLocations.mockImplementation(() => ({ [f.id]: ++calls === 1 ? f.root : replacement }));
    await expect(f.gate.withProject(f.id, () => true)).rejects.toThrow(/registration changed/);
    f.gate.block(f.id, "partial write");
    expect(() => f.gate.admit(f.id)).toThrow(/partial write/);
  });
  it("rejects replacement of the directory inode at the same registered spelling", async () => {
    const f = fixture();
    const action = vi.fn();
    const pending = f.gate.withProject(f.id, action);
    fs.renameSync(f.root, `${f.root}-original`);
    fs.mkdirSync(f.root);
    await expect(pending).rejects.toThrow(/registration changed/);
    expect(action).not.toHaveBeenCalled();
  });
  it("reads an allowed scoped file through the common gate without invoking migration", async () => {
    const f = fixture();
    fs.writeFileSync(path.join(f.root, "notes.json"), "safe");
    f.gate.protect(f.id);
    expect(await mocks.handlers.get("file-storage-get")!(f.event, `_p/${f.id}/notes`)).toBe("safe");
    expect(f.getDataDir).not.toHaveBeenCalled();
    expect(fs.readdirSync(f.root)).toEqual(["notes.json"]);
  });
  it.each(["file-storage-get", "project-file-read-text"])("rejects %s owner loss while queued before the next registry or disk access", async (channel) => {
    const f = fixture();
    fs.writeFileSync(path.join(f.root, "notes.json"), "safe");
    let release!: () => void;
    let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const held = withFileStorageMutationLock(path.join(f.root, ".artifact-delete-project.lock"), async () => {
      started(); await new Promise<void>((resolve) => { release = resolve; });
    });
    await entered;
    const input = channel === "file-storage-get" ? `_p/${f.id}/notes` : { projectId: f.id, relativePath: "notes.json" };
    const pending = Promise.resolve(mocks.handlers.get(channel)!(f.event, input));
    await Promise.resolve();
    const calls = f.allLocations.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    const disk = vi.spyOn(fs, "lstatSync");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    f.frame.url = "file:///navigated/renderer/index.html";
    release(); await held;
    if (channel === "file-storage-get") await expect(pending).rejects.toThrow(/owner changed/);
    else expect(await pending).toMatchObject({ success: false, error: expect.stringMatching(/owner changed/) });
    expect(f.allLocations).toHaveBeenCalledTimes(calls);
    expect(disk).not.toHaveBeenCalled();
    expect(f.getDataDir).not.toHaveBeenCalled();
  });
  it.each(["file-storage-get", "project-file-read-text"])("rejects untrusted %s before registry, resolver and disk access", async (channel) => {
    const f = fixture();
    Object.assign(f.event, { senderFrame: { url: f.frame.url } });
    const input = channel === "file-storage-get" ? `_p/${f.id}/notes` : { projectId: f.id, relativePath: "notes.json" };
    const disk = vi.spyOn(fs, "lstatSync");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const pending = Promise.resolve(mocks.handlers.get(channel)!(f.event, input));
    if (channel === "file-storage-get") await expect(pending).rejects.toThrow(/sender|frame/);
    else expect(await pending).toMatchObject({ success: false, error: expect.stringMatching(/sender|frame/) });
    expect(f.allLocations).not.toHaveBeenCalled();
    expect(disk).not.toHaveBeenCalled();
    expect(f.getDataDir).not.toHaveBeenCalled();
  });
  it("rejects raw writers before resolver work and protected raw reads before legacy fallback", () => {
    const f = fixture();
    fs.writeFileSync(path.join(f.root, "studio-workflow-store.json"), '{"state":{},"version":0}');
    f.gate.protect(f.id);
    const writes = vi.spyOn(fs, "mkdirSync");
    expect(() => writeStudioWorkflowStore("/must-not-resolve", f.id, "invalid")).toThrow(/main whole-save/);
    expect(() => readStudioWorkflowStore("/must-not-resolve", f.id)).toThrow(/legacy fallback/);
    expect(writes).not.toHaveBeenCalled();
    expect(fs.readdirSync(f.root)).toEqual(["studio-workflow-store.json"]);
  });
  it("rejects a newly registered project ID aliasing a protected physical root before the raw writer resolver", () => {
    const f = fixture();
    f.gate.protect(f.id);
    const alias = `${f.id}-alias`;
    f.allLocations.mockReturnValue({ [f.id]: f.root, [alias]: f.root });
    const resolver = vi.fn(() => f.root);
    setProjectLocationResolver(resolver);
    const mkdir = vi.spyOn(fs, "mkdirSync");
    try {
      expect(() => writeStudioWorkflowStore("/must-not-resolve", alias, '{"state":{},"version":10}')).toThrow(/alias/);
      expect(resolver).not.toHaveBeenCalled();
      expect(mkdir).not.toHaveBeenCalled();
    } finally {
      f.allLocations.mockReturnValue({ [f.id]: f.root });
      setProjectLocationResolver(null);
    }
  });
  it("keeps protected raw sharded reads available without consulting native layout resolution", () => {
    const f = fixture();
    const input = JSON.stringify({ state: { workflowConfig: { name: "strict" }, storyboards: [{ id: "s", episodeId: "chapter" }] }, version: 10 });
    const fixtureData = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workflow-raw-read-")));
    const generatedRoot = path.join(fixtureData, "_p", f.id);
    const shardRoot = path.join(generatedRoot, "studio-workflow");
    const plan = planStudioWorkflowShards(input, { emitChapterIndex: true });
    for (const file of plan.files) {
      const target = path.join(shardRoot, file.name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file.content);
    }
    fs.writeFileSync(path.join(shardRoot, "manifest.json"), JSON.stringify(plan.manifest));
    const gate = createStudioWorkflowProjectGate(() => ({ [f.id]: generatedRoot }));
    gate.protect(f.id);
    expect(readStudioWorkflowStore("/must-not-resolve", f.id, "chapter")).toMatchObject({ source: "sharded", version: 10, state: { workflowConfig: { name: "strict" } } });
    expect(fs.existsSync(path.join(generatedRoot, "store", "_store-layout-v1.json"))).toBe(false);
  });
  it("uses an admitted different raw project root without a native resolver or migration", () => {
    const f = fixture();
    const otherId = `${f.id}-other`;
    const other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workflow-raw-other-")));
    f.allLocations.mockReturnValue({ [f.id]: f.root, [otherId]: other });
    f.gate.protect(f.id);
    const resolver = vi.fn(() => f.root);
    setProjectLocationResolver(resolver);
    try {
      writeStudioWorkflowStore("/must-not-resolve", otherId, '{"state":{"workflowConfig":{"name":"other"}},"version":10}');
      expect(readStudioWorkflowStore("/must-not-resolve", otherId)?.state.workflowConfig).toEqual({ name: "other" });
      expect(resolver).not.toHaveBeenCalled();
      expect(fs.existsSync(path.join(other, "studio-workflow", "manifest.json"))).toBe(true);
      expect(fs.existsSync(path.join(other, "store"))).toBe(false);
      expect(fs.readdirSync(f.root)).toEqual([]);
    } finally { setProjectLocationResolver(null); }
  });
  it("preserves a pre-existing raw temporary alias when exclusive creation rejects", () => {
    const f = fixture();
    const otherId = `${f.id}-temp-owner`;
    const other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workflow-raw-temp-")));
    f.allLocations.mockReturnValue({ [f.id]: f.root, [otherId]: other });
    const protectedFile = path.join(f.root, "protected.json");
    fs.writeFileSync(protectedFile, "original");
    f.gate.protect(f.id);
    const input = '{"state":{"workflowConfig":{"name":"temp-alias"}},"version":10}';
    const plan = planStudioWorkflowShards(input, { emitChapterIndex: true });
    const temporary = path.join(other, "studio-workflow", `${plan.files[0]!.name}.tmp-${process.pid}-42`);
    fs.mkdirSync(path.dirname(temporary), { recursive: true });
    fs.linkSync(protectedFile, temporary);
    vi.spyOn(Date, "now").mockReturnValue(42);
    expect(() => writeStudioWorkflowStore("/must-not-resolve", otherId, input)).toThrow(/EEXIST/);
    expect(fs.readFileSync(protectedFile, "utf8")).toBe("original");
    expect(fs.lstatSync(temporary).nlink).toBe(2);
  });
  it("rejects an unregistered raw ID whose old fallback directory is a protected registered root", () => {
    const f = fixture();
    const unknownId = `${f.id}-unregistered`;
    const dataRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workflow-raw-fallback-")));
    const protectedRoot = path.join(dataRoot, "_p", unknownId);
    fs.mkdirSync(protectedRoot, { recursive: true });
    f.allLocations.mockReturnValue({ [f.id]: protectedRoot });
    f.gate.protect(f.id);
    const resolver = vi.fn(() => protectedRoot);
    setProjectLocationResolver(resolver);
    const mkdir = vi.spyOn(fs, "mkdirSync");
    try {
      expect(() => writeStudioWorkflowStore(dataRoot, unknownId, '{"state":{},"version":10}')).toThrow(/own strict registered/);
      expect(() => readStudioWorkflowStore(dataRoot, unknownId)).toThrow(/own strict registered/);
      expect(resolver).not.toHaveBeenCalled();
      expect(mkdir).not.toHaveBeenCalled();
      expect(fs.readdirSync(protectedRoot)).toEqual([]);
    } finally { setProjectLocationResolver(null); }
  });
  it("does not let an unrelated retired protection force a valid registered raw project through the old resolver", () => {
    const f = fixture();
    f.gate.protect(f.id);
    const otherId = `${f.id}-current`;
    const other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workflow-raw-current-")));
    fs.renameSync(f.root, `${f.root}-retired`);
    f.allLocations.mockReturnValue({ [otherId]: other });
    const resolver = vi.fn(() => { throw new Error("resolver must not run"); });
    setProjectLocationResolver(resolver);
    try {
      writeStudioWorkflowStore("/must-not-resolve", otherId, '{"state":{},"version":10}');
      expect(resolver).not.toHaveBeenCalled();
      expect(fs.existsSync(path.join(other, "studio-workflow", "manifest.json"))).toBe(true);
    } finally { setProjectLocationResolver(null); }
  });
  it("rechecks image ownership after an awaited source read before creating or writing a target", async () => {
    const f = fixture();
    f.gate.protect(f.id);
    f.readImageSource.mockImplementation(async () => {
      f.frame.url = "file:///navigated/renderer/index.html";
      return { buffer: Buffer.from("image"), mimeType: "image/png" };
    });
    const mkdir = vi.spyOn(fs, "mkdirSync");
    const result = await mocks.handlers.get("project-file-save-image")!(f.event, { projectId: f.id, relativePath: "images/new.png", source: "image" });
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/owner changed/) });
    expect(mkdir).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(f.root, "images"))).toBe(false);
  });
  it.each(["project-file-write-text", "project-file-write-binary", "project-file-save-image", "project-file-delete", "project-file-move"])("rejects hard-link aliases before %s mutates a protected shard", async (channel) => {
    const f = fixture();
    const dir = path.join(f.root, "store", "studio-workflow");
    fs.mkdirSync(dir, { recursive: true });
    const shard = path.join(dir, "core.json");
    fs.writeFileSync(shard, "original");
    fs.linkSync(shard, path.join(f.root, "notes.json"));
    f.gate.protect(f.id);
    const payload = channel === "project-file-write-text" ? `_p/${f.id}/notes.json` : {
      projectId: f.id, relativePath: "notes.json", bytes: new Uint8Array([1]), source: "image",
      fromRelative: "notes.json", toRelative: "renamed.json",
    };
    const result = await mocks.handlers.get(channel)!(f.event, payload, "overwrite");
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/hard-link/) });
    expect(fs.readFileSync(shard, "utf8")).toBe("original");
    expect(f.readImageSource).not.toHaveBeenCalled();
    expect(f.getDataDir).not.toHaveBeenCalled();
  });
  it("rejects case aliases and missing descendants before mkdir on this filesystem", async () => {
    const f = fixture();
    fs.mkdirSync(path.join(f.root, "store", "studio-workflow"), { recursive: true });
    fs.writeFileSync(path.join(f.root, "store", "studio-workflow", "manifest.json"), "original");
    f.gate.protect(f.id);
    if (!fs.existsSync(path.join(f.root, "STORE"))) return;
    const mkdir = vi.spyOn(fs, "mkdirSync");
    const result = await mocks.handlers.get("project-file-write-text")!(f.event, `_p/${f.id}/STORE/STUDIO-WORKFLOW/missing.json`, "overwrite");
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/canonical|alias/) });
    expect(mkdir).not.toHaveBeenCalled();
    expect(() => resolveStudioWorkflowProjectPath(f.gate.admit(f.id), "STORE/STUDIO-WORKFLOW/missing.json")).toThrow(/canonical|alias/);
  });
  it.each(["from", "to"])("rejects a case-aliased store directory at the %s side of a move", async (side) => {
    const f = fixture();
    fs.mkdirSync(path.join(f.root, "store", "studio-workflow"), { recursive: true });
    f.gate.protect(f.id);
    if (!fs.existsSync(path.join(f.root, "STORE"))) return;
    const rename = vi.spyOn(fs, "renameSync");
    const result = await mocks.handlers.get("project-file-move")!(f.event, {
      projectId: f.id, fromRelative: side === "from" ? "STORE" : "notes", toRelative: side === "to" ? "STORE" : "notes",
    });
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/canonical|alias/) });
    expect(rename).not.toHaveBeenCalled();
  });
  it("rejects a legacy filename case alias before file-storage temp creation", async () => {
    const f = fixture();
    fs.writeFileSync(path.join(f.root, "studio-workflow-store.json"), "original");
    f.gate.protect(f.id);
    if (!fs.existsSync(path.join(f.root, "Studio-Workflow-Store.json"))) return;
    const writes = vi.spyOn(fs, "writeFileSync");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await mocks.handlers.get("file-storage-set")!(f.event, `_p/${f.id}/Studio-Workflow-Store`, "overwrite")).toBe(false);
    expect(writes).not.toHaveBeenCalled();
    expect(fs.readFileSync(path.join(f.root, "studio-workflow-store.json"), "utf8")).toBe("original");
  });
  it("does not truncate a protected shard through a pre-existing file-storage temporary alias", async () => {
    const f = fixture();
    const dir = path.join(f.root, "store", "studio-workflow");
    fs.mkdirSync(dir, { recursive: true });
    const shard = path.join(dir, "core.json");
    fs.writeFileSync(shard, "original");
    fs.linkSync(shard, path.join(f.root, `notes.json.${process.pid}.tmp`));
    f.gate.protect(f.id);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await mocks.handlers.get("file-storage-set")!(f.event, `_p/${f.id}/notes`, "overwrite")).toBe(false);
    expect(fs.readFileSync(shard, "utf8")).toBe("original");
    expect(fs.existsSync(path.join(f.root, "notes.json"))).toBe(false);
  });
});

describe("protected physical roots and mutation ownership regressions", { timeout: 15_000 }, () => {
  function nestedFixture() {
    const f = fixture();
    const inner = path.join(f.root, "inner");
    const sibling = path.join(f.root, "inner-neighbor");
    const descendant = path.join(inner, "child");
    fs.mkdirSync(descendant, { recursive: true });
    fs.mkdirSync(sibling);
    const outerId = `${f.id}-outer`;
    const childId = `${f.id}-child`;
    const siblingId = `${f.id}-sibling`;
    f.allLocations.mockReturnValue({ [f.id]: inner, [outerId]: f.root, [childId]: descendant, [siblingId]: sibling });
    f.gate.protect(f.id);
    return { ...f, inner, sibling, descendant, outerId, childId, siblingId };
  }
  it("rejects registered ancestors and descendants through gate and raw writers while allowing prefix siblings", () => {
    const f = nestedFixture();
    const resolver = vi.fn(() => { throw new Error("must not resolve"); });
    setProjectLocationResolver(resolver);
    const mkdir = vi.spyOn(fs, "mkdirSync");
    try {
      for (const id of [f.outerId, f.childId]) {
        expect(() => f.gate.admit(id)).toThrow(/overlap|protected/);
        expect(() => writeStudioWorkflowStore("/must-not-resolve", id, '{"state":{},"version":10}')).toThrow(/overlap|protected/);
      }
      expect(f.gate.admit(f.siblingId).root).toBe(f.sibling);
      expect(mkdir).not.toHaveBeenCalled();
      expect(resolver).not.toHaveBeenCalled();
    } finally { setProjectLocationResolver(null); }
  });
  it("keeps independent unprotected nested roots admissible", () => {
    const f = fixture();
    const nested = path.join(f.root, "nested");
    fs.mkdirSync(nested);
    f.allLocations.mockReturnValue({ [f.id]: f.root, [`${f.id}-nested`]: nested });
    expect(f.gate.admit(`${f.id}-nested`).root).toBe(nested);
    expect(f.gate.admit(f.id).root).toBe(f.root);
  });
  it("rejects ancestor project writes, remove-dir and both rename ends before mutation", async () => {
    const f = nestedFixture();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const remove = vi.spyOn(fs.promises, "rm").mockResolvedValue(undefined);
    const rename = vi.spyOn(fs, "renameSync").mockImplementation(() => undefined);
    const write = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    expect(await mocks.handlers.get("project-file-write-text")!(f.event, `_p/${f.outerId}/inner/store/studio-workflow/manifest.json`, "overwrite")).toMatchObject({ success: false });
    expect(await mocks.handlers.get("file-storage-remove-dir")!(f.event, `_p/${f.outerId}/inner`)).toBe(false);
    for (const [from, to] of [[`_p/${f.outerId}/inner/notes`, `_p/${f.siblingId}/notes`], [`_p/${f.siblingId}/notes`, `_p/${f.outerId}/inner/notes`]]) {
      expect(await mocks.handlers.get("file-storage-rename")!(f.event, from, to)).toBe(false);
    }
    expect(remove).not.toHaveBeenCalled();
    expect(rename).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
  it("rejects unscoped physical protected targets and ancestors before native resolution effects", async () => {
    const f = nestedFixture();
    f.getDataDir.mockImplementation(() => f.root);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const mkdir = vi.spyOn(fs, "mkdirSync");
    const write = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    const syncWrite = vi.spyOn(fs, "writeFileSync");
    const remove = vi.spyOn(fs.promises, "rm").mockResolvedValue(undefined);
    const unlink = vi.spyOn(fs.promises, "unlink").mockResolvedValue(undefined);
    const rename = vi.spyOn(fs, "renameSync").mockImplementation(() => undefined);
    expect(await mocks.handlers.get("project-file-write-text")!(f.event, "inner/store/studio-workflow/manifest.json", "overwrite")).toMatchObject({ success: false });
    expect(await mocks.handlers.get("project-file-remove-text")!(f.event, "inner/store/studio-workflow/manifest.json")).toMatchObject({ success: false });
    expect(await mocks.handlers.get("file-storage-set")!(f.event, "inner/store/studio-workflow/manifest", "overwrite")).toBe(false);
    expect(await mocks.handlers.get("file-storage-remove-dir")!(f.event, "inner")).toBe(false);
    for (const [from, to] of [["inner/notes", "inner-neighbor/notes"], ["inner-neighbor/notes", "inner/notes"]]) {
      expect(await mocks.handlers.get("file-storage-rename")!(f.event, from, to)).toBe(false);
    }
    expect(mkdir).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(syncWrite).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(unlink).not.toHaveBeenCalled();
    expect(rename).not.toHaveBeenCalled();
  });
  it.each([".artifact-delete-project.lock", ".artifact-delete-journal.json"])("rejects reserved %s writes and both move ends without wedging the gate", async (reserved) => {
    const f = fixture();
    const write = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    const rename = vi.spyOn(fs, "renameSync").mockImplementation(() => undefined);
    const attempts = [
      mocks.handlers.get("project-file-write-text")!(f.event, `_p/${f.id}/${reserved}`, "overwrite"),
      ...["from", "to"].map((side) => mocks.handlers.get("project-file-move")!(f.event, {
        projectId: f.id, fromRelative: side === "from" ? reserved : "notes", toRelative: side === "to" ? reserved : "notes",
      })),
    ];
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const results = await Promise.race([Promise.all(attempts), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("reserved mutation self-wait")), 1000); })]);
      for (const result of results) expect(result).toMatchObject({ success: false, error: expect.stringMatching(/reserved|sentinel|journal/) });
      await expect(f.gate.withProject(f.id, () => "usable")).resolves.toBe("usable");
      expect(write).not.toHaveBeenCalled();
      expect(rename).not.toHaveBeenCalled();
    } finally { clearTimeout(timer); }
  });
  it("rejects unscoped symbolic aliases before mutations and keeps adjacent-prefix writes available", async () => {
    const f = nestedFixture();
    f.getDataDir.mockImplementation(() => f.root);
    fs.symlinkSync(f.inner, path.join(f.root, "alias"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const write = vi.spyOn(fs.promises, "writeFile");
    const syncWrite = vi.spyOn(fs, "writeFileSync");
    expect(await mocks.handlers.get("project-file-write-text")!(f.event, "alias/new.json", "blocked")).toMatchObject({ success: false });
    expect(await mocks.handlers.get("file-storage-set")!(f.event, "alias/new", "blocked")).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(syncWrite).not.toHaveBeenCalled();
    expect(await mocks.handlers.get("project-file-write-text")!(f.event, "inner-neighbor/notes.json", "text")).toMatchObject({ success: true });
    expect(await mocks.handlers.get("file-storage-set")!(f.event, "inner-neighbor/other", "json")).toBe(true);
    expect(fs.readFileSync(path.join(f.sibling, "notes.json"), "utf8")).toBe("text");
    expect(fs.readFileSync(path.join(f.sibling, "other.json"), "utf8")).toBe("json");
    expect(fs.existsSync(path.join(f.inner, "new.json"))).toBe(false);
  });
  it("rejects the original file-storage owner after a content-lock wait and accepts a new request", async () => {
    const f = fixture();
    let release!: () => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const held = withFileStorageMutationLock(path.join(f.root, "notes.json"), async () => {
      entered(); await new Promise<void>((resolve) => { release = resolve; });
    });
    await started;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const write = vi.spyOn(fs, "writeFileSync");
    let reachedContent!: () => void;
    const contentResolved = new Promise<void>((resolve) => { reachedContent = resolve; });
    const lstat = fs.lstatSync;
    vi.spyOn(fs, "lstatSync").mockImplementation((...args: Parameters<typeof fs.lstatSync>) => {
      try { return lstat(...args); }
      finally { if (args[0] === path.join(f.root, "notes.json")) reachedContent(); }
    });
    const pending = Promise.resolve(mocks.handlers.get("file-storage-set")!(f.event, `_p/${f.id}/notes`, "old"));
    await contentResolved;
    f.frame.url = "file:///navigated/renderer/index.html";
    release(); await held;
    expect(await pending).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(f.root, "notes.json"))).toBe(false);
    expect(await mocks.handlers.get("file-storage-set")!(f.event, `_p/${f.id}/notes`, "fresh")).toBe(true);
    expect(fs.readFileSync(path.join(f.root, "notes.json"), "utf8")).toBe("fresh");
  });
});
