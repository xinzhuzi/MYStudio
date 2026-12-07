// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const boundary = vi.hoisted(() => ({ locations: {} as Record<string, string> }));
vi.mock("./main-paths", () => ({ getDataDir: () => { throw new Error("explicit fixture dataRoot required"); }, projectLocationStore: { all: () => boundary.locations } }));
vi.mock("./main-chapter-projection", () => ({ loadChapterStudioProjection: vi.fn(), readEditingProjectSnapshot: vi.fn() }));
vi.mock("./main-native-bridge", () => ({ getRemotionChapterJob: vi.fn(), runChapterVideoEnqueueChain: vi.fn() }));
vi.mock("./main-workbench-chapter", () => ({ pushWorkbenchExportStatus: vi.fn() }));
import { registerFinalExport } from "./main-workbench-export";
import { withFileStorageMutationLock } from "../storage/storage-mutation-locks";
import { createStudioWorkflowProjectGate } from "../storage/studio-workflow-project-gate";
import { setProjectLocationResolver } from "../storage/storage-paths";
import { planStudioWorkflowShards, mergeStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
const protectionKey = Symbol.for("mystudio.studio-workflow-protected-projects");
const resolverKey = Symbol.for("mystudio.project-location-resolver");
const globals = globalThis as typeof globalThis & { [key: symbol]: unknown };
let savedResolver: unknown;
let savedProtections: Map<string, unknown>;
beforeEach(() => {
  savedResolver = globals[resolverKey];
  savedProtections = new Map(globals[protectionKey] as Map<string, unknown>);
});
let serial = 0;
function fixture(layout: "flat" | "store" = "store", format: "legacy" | "sharded" = "sharded") {
  const dataRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "export-admission-")));
  const id = `export-${++serial}`;
  const root = path.join(dataRoot, "_p", id);
  const base = layout === "store" ? path.join(root, "store") : root;
  fs.mkdirSync(base, { recursive: true });
  const state = {
    workflowConfig: { subtitleFont: "fixture-font" }, unknownEnvelopeState: { nested: ["retain", 17] },
    storyboards: [{ id: "other-shot", episodeId: "chapter-other", prompt: "retain" }],
    agentWorkData: [{ id: "shared", key: "productionPlan", data: "shared planning" }, { id: "other", key: "productionPlan", episodeId: "chapter-other", data: "other planning" }],
  };
  const raw = JSON.stringify({ state, version: 43 });
  if (format === "legacy") fs.writeFileSync(path.join(base, "studio-workflow-store.json"), raw);
  else {
    const plan = planStudioWorkflowShards(raw, { emitChapterIndex: true });
    for (const file of plan.files) {
      const target = path.join(base, "studio-workflow", file.name);
      fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, file.content);
    }
    fs.writeFileSync(path.join(base, "studio-workflow", "manifest.json"), JSON.stringify(plan.manifest));
  }
  boundary.locations = { [id]: root };
  const resolver = vi.fn(() => root); setProjectLocationResolver(resolver);
  return { root, dataRoot, base, id, state, resolver };
}
function readResult(base: string) {
  const dir = path.join(base, "studio-workflow");
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")) as { shards: string[]; version: number };
  return { state: mergeStudioWorkflowShards(manifest.shards.map((name) => fs.readFileSync(path.join(dir, name), "utf8"))).state, version: manifest.version };
}
function turn() { return new Promise<void>((resolve) => setImmediate(resolve)); }
function tree(root: string): Record<string, string> {
  const result: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const stat = fs.lstatSync(full);
      if (stat.isSymbolicLink()) result[path.relative(root, full)] = `symlink:${fs.readlinkSync(full)}`;
      else if (stat.isDirectory()) { result[`${path.relative(root, full)}/`] = "directory"; walk(full); }
      else result[path.relative(root, full)] = fs.readFileSync(full).toString("base64");
    }
  };
  walk(root); return result;
}
function preserve(actual: ReturnType<typeof readResult>, expected: ReturnType<typeof fixture>["state"]) {
  expect(actual.version).toBe(43);
  expect(actual.state.workflowConfig).toEqual(expected.workflowConfig);
  expect(actual.state.unknownEnvelopeState).toEqual(expected.unknownEnvelopeState);
  expect(actual.state.storyboards).toEqual(expected.storyboards);
  for (const entry of expected.agentWorkData) expect(actual.state.agentWorkData).toContainEqual(entry);
}
async function hold(root: string) {
  let release!: () => void; let entered!: () => void;
  const started = new Promise<void>((resolve) => { entered = resolve; });
  const held = withFileStorageMutationLock(path.join(root, ".artifact-delete-project.lock"), async () => { entered(); await new Promise<void>((resolve) => { release = resolve; }); });
  await started; return { held, release };
}
afterEach(() => {
  vi.restoreAllMocks(); globals[resolverKey] = savedResolver; boundary.locations = {};
  const protections = globals[protectionKey] as Map<string, unknown>;
  protections.clear();
  for (const [key, value] of savedProtections) protections.set(key, value);
});
describe("registerFinalExport whole-store admission", { timeout: 20_000 }, () => {
  it("first unprotected export queues behind the real project sentinel with zero content reads or writes", async () => {
    const f = fixture(); const lock = await hold(f.root);
    const reads = vi.spyOn(fs, "readFileSync"); const writes = vi.spyOn(fs, "writeFileSync");
    const renames = vi.spyOn(fs, "renameSync"); const mkdirs = vi.spyOn(fs, "mkdirSync");
    let settled = false;
    const pending = registerFinalExport(f.id, "chapter-a", "/fixture/first.mp4", f.dataRoot).finally(() => { settled = true; });
    let followerEntered = false;
    const follower = withFileStorageMutationLock(path.join(f.root, ".artifact-delete-project.lock"), () => { followerEntered = true; });
    try {
      await turn();
      expect(followerEntered, "independent real sentinel waiter must remain queued").toBe(false);
      expect({ settled, reads: reads.mock.calls.length, writes: writes.mock.calls.length, renames: renames.mock.calls.length, mkdirs: mkdirs.mock.calls.length })
        .toEqual({ settled: false, reads: 0, writes: 0, renames: 0, mkdirs: 0 });
    } finally { lock.release(); await Promise.allSettled([lock.held, pending, follower]); }
  });
  it("same real entry succeeds after sentinel release and retains the original envelope", async () => {
    const f = fixture(); const lock = await hold(f.root);
    const pending = registerFinalExport(f.id, "chapter-a", "/fixture/control.mp4", f.dataRoot);
    try { await turn(); } finally { lock.release(); await lock.held; }
    await pending;
    const actual = readResult(f.base);
    preserve(actual, f.state);
    expect(actual.state.agentWorkData).toContainEqual(expect.objectContaining({ episodeId: "chapter-a", data: "本地成片输出: /fixture/control.mp4" }));
  });
  it("two queued outputs survive together; repeating either output is a physical no-op", async () => {
    const f = fixture(); const lock = await hold(f.root);
    const first = registerFinalExport(f.id, "chapter-a", "/fixture/a.mp4", f.dataRoot);
    const second = registerFinalExport(f.id, "chapter-a", "/fixture/b.mp4", f.dataRoot);
    try { await turn(); } finally { lock.release(); await Promise.allSettled([lock.held, first, second]); }
    await Promise.all([first, second]);
    const actual = readResult(f.base); preserve(actual, f.state);
    for (const name of ["a", "b"]) expect(actual.state.agentWorkData).toContainEqual(expect.objectContaining({ episodeId: "chapter-a", data: `本地成片输出: /fixture/${name}.mp4` }));
    expect(actual.state.agentWorkData).toHaveLength(f.state.agentWorkData.length + 2);
    const before = tree(f.root);
    const writes = vi.spyOn(fs, "writeFileSync"); const renames = vi.spyOn(fs, "renameSync");
    await registerFinalExport(f.id, "chapter-a", "/fixture/a.mp4", f.dataRoot);
    await registerFinalExport(f.id, "chapter-a", "/fixture/b.mp4", f.dataRoot);
    expect(writes).not.toHaveBeenCalled(); expect(renames).not.toHaveBeenCalled();
    expect(tree(f.root)).toEqual(before);
  }, 45_000);
  it.each(["root", "inode", "protection", "journal", "late-registration"] as const)("refuses queued %s drift without content reads or mutations", async (mode) => {
    const f = fixture();
    if (mode === "late-registration") boundary.locations = {};
    const lock = await hold(f.root);
    let settled = false;
    const outcome = registerFinalExport(f.id, "chapter-a", "/fixture/denied.mp4", f.dataRoot).then(
      () => { settled = true; return null; }, (error: unknown) => { settled = true; return error; },
    );
    let wasSettled = false;
    let before: Record<string, string> = {};
    let contentReads = -1; let contentWrites = -1; let contentRenames = -1;
    try {
      await turn(); wasSettled = settled;
      if (mode === "root") { const replacement = path.join(f.dataRoot, "replacement"); fs.mkdirSync(replacement); boundary.locations[f.id] = replacement; }
      if (mode === "inode") { fs.renameSync(f.root, `${f.root}-original`); fs.mkdirSync(f.root); }
      if (mode === "protection") createStudioWorkflowProjectGate(() => boundary.locations).protect(f.id);
      if (mode === "journal") fs.writeFileSync(path.join(f.root, ".artifact-delete-journal.json"), "{");
      if (mode === "late-registration") boundary.locations[f.id] = f.root;
      before = tree(f.dataRoot);
      const reads = vi.spyOn(fs, "readFileSync"); const writes = vi.spyOn(fs, "writeFileSync"); const renames = vi.spyOn(fs, "renameSync");
      lock.release(); await Promise.allSettled([lock.held, outcome]);
      contentReads = reads.mock.calls.length; contentWrites = writes.mock.calls.length; contentRenames = renames.mock.calls.length;
      reads.mockRestore(); writes.mockRestore(); renames.mockRestore();
    } finally { lock.release(); await Promise.allSettled([lock.held, outcome]); }
    expect(wasSettled, "export must be pending before drift").toBe(false);
    expect(await outcome).toBeInstanceOf(Error);
    expect({ contentReads, contentWrites, contentRenames }).toEqual({ contentReads: 0, contentWrites: 0, contentRenames: 0 });
    expect(tree(f.dataRoot)).toEqual(before);
  });
  it.each([
    ["flat", "legacy"], ["store", "legacy"], ["flat", "sharded"], ["store", "sharded"],
  ] as const)("preserves registered %s/%s contents and physical layout", async (layout, format) => {
    const f = fixture(layout, format);
    await registerFinalExport(f.id, "chapter-a", "/fixture/layout.mp4", f.dataRoot);
    const actual = readResult(f.base); preserve(actual, f.state);
    expect(actual.state.agentWorkData).toHaveLength(f.state.agentWorkData.length + 1);
    expect(fs.existsSync(path.join(f.root, "store"))).toBe(layout === "store");
    expect(f.resolver).not.toHaveBeenCalled();
  });
  it("registered authority wins over a divergent native resolver without touching its root", async () => {
    const f = fixture();
    const otherRoot = path.join(f.dataRoot, "native-other"); fs.mkdirSync(otherRoot);
    fs.writeFileSync(path.join(otherRoot, "unrelated.json"), "retain-native");
    f.resolver.mockReturnValue(otherRoot);
    const before = tree(otherRoot);
    const reads = vi.spyOn(fs, "readFileSync"); const stats = vi.spyOn(fs, "lstatSync");
    await registerFinalExport(f.id, "chapter-a", "/fixture/authority.mp4", f.dataRoot);
    expect(f.resolver).not.toHaveBeenCalled();
    const touchedSecondRoot = [...reads.mock.calls, ...stats.mock.calls].some(([target]) => typeof target === "string" && target.startsWith(otherRoot));
    expect(touchedSecondRoot).toBe(false);
    reads.mockRestore(); stats.mockRestore();
    expect(tree(otherRoot)).toEqual(before); preserve(readResult(f.base), f.state);
  });
  it.each(["missing", "relative", "symlink", "duplicate"] as const)("malformed registered %s root refuses before native fallback or content access", async (mode) => {
    const f = fixture();
    if (mode === "missing") boundary.locations[f.id] = path.join(f.dataRoot, "absent");
    if (mode === "relative") boundary.locations[f.id] = "relative-root";
    if (mode === "symlink") { const alias = path.join(f.dataRoot, "alias"); fs.symlinkSync(f.root, alias); boundary.locations[f.id] = alias; }
    if (mode === "duplicate") boundary.locations[`${f.id}-alias`] = f.root;
    const before = tree(f.dataRoot);
    const reads = vi.spyOn(fs, "readFileSync"); const writes = vi.spyOn(fs, "writeFileSync"); const renames = vi.spyOn(fs, "renameSync");
    await expect(registerFinalExport(f.id, "chapter-a", "/fixture/no-fallback.mp4", f.dataRoot)).rejects.toThrow();
    expect(f.resolver).not.toHaveBeenCalled(); expect(reads).not.toHaveBeenCalled(); expect(writes).not.toHaveBeenCalled(); expect(renames).not.toHaveBeenCalled();
    reads.mockRestore(); expect(tree(f.dataRoot)).toEqual(before);
  });
  it("malformed registered legacy envelope refuses without overwriting or fallback", async () => {
    const f = fixture("store", "legacy");
    fs.writeFileSync(path.join(f.base, "studio-workflow-store.json"), '{"state":[],"version":43}');
    const before = tree(f.root); const writes = vi.spyOn(fs, "writeFileSync"); const renames = vi.spyOn(fs, "renameSync");
    await expect(registerFinalExport(f.id, "chapter-a", "/fixture/malformed.mp4", f.dataRoot)).rejects.toThrow();
    expect(writes).not.toHaveBeenCalled(); expect(renames).not.toHaveBeenCalled(); expect(f.resolver).not.toHaveBeenCalled();
    expect(tree(f.root)).toEqual(before);
  });
  it("already protected export refuses before any content access or native resolver", async () => {
    const f = fixture(); createStudioWorkflowProjectGate(() => boundary.locations).protect(f.id);
    const before = tree(f.root); const reads = vi.spyOn(fs, "readFileSync"); const writes = vi.spyOn(fs, "writeFileSync");
    await expect(registerFinalExport(f.id, "chapter-a", "/fixture/protected.mp4", f.dataRoot)).rejects.toThrow(/protected|whole-save/i);
    expect(reads).not.toHaveBeenCalled(); expect(writes).not.toHaveBeenCalled(); expect(f.resolver).not.toHaveBeenCalled();
    reads.mockRestore(); expect(tree(f.root)).toEqual(before);
  });
  it("existing unregistered legacy root still succeeds through the admitted export entry", async () => {
    const f = fixture("flat", "legacy"); boundary.locations = {};
    await registerFinalExport(f.id, "chapter-a", "/fixture/unregistered.mp4", f.dataRoot);
    preserve(readResult(f.base), f.state);
    expect(readResult(f.base).state.agentWorkData).toHaveLength(f.state.agentWorkData.length + 1);
  });
  it("mixed flat legacy and empty store refuses without publishing an empty state", async () => {
    const f = fixture("flat", "legacy");
    fs.mkdirSync(path.join(f.root, "store"));
    const before = tree(f.root);
    const writes = vi.spyOn(fs, "writeFileSync"); const renames = vi.spyOn(fs, "renameSync");
    await expect(registerFinalExport(f.id, "chapter-a", "/fixture/conflicting.mp4", f.dataRoot)).rejects.toThrow();
    expect(writes).not.toHaveBeenCalled(); expect(renames).not.toHaveBeenCalled();
    expect(tree(f.root)).toEqual(before);
  });
});
