// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { mergeStudioWorkflowShards, planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import { createStudioWorkflowProjectGate } from "./studio-workflow-project-gate";
import { mutateStudioWorkflowStore, type StudioWorkflowStoreEnvelope } from "./studio-workflow-store-io";
import { withFileStorageMutationLock } from "./storage-mutation-locks";
import { setProjectLocationResolver, type ProjectLocationResolver } from "./storage-paths";

const protectionKey = Symbol.for("mystudio.studio-workflow-protected-projects");
const resolverKey = Symbol.for("mystudio.project-location-resolver");
const globals = globalThis as typeof globalThis & { [key: symbol]: unknown };
const protections = globals[protectionKey] as Map<string, unknown>;
let savedProtections: Map<string, unknown>;
let savedResolver: unknown;
let serial = 0;
const events: Record<string, unknown>[] = [];

beforeEach(() => {
  savedProtections = new Map(protections);
  savedResolver = globals[resolverKey];
  setProjectLocationResolver(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  protections.clear();
  for (const [key, value] of savedProtections) protections.set(key, value);
  globals[resolverKey] = savedResolver;
});
afterAll(() => {
  const evidencePath = process.env.MYSTUDIO_STORE_MUTATION_EVIDENCE;
  if (evidencePath) fs.writeFileSync(evidencePath, JSON.stringify({ events }, null, 2), { flag: "wx" });
});

const fixtures = createStorageTestFixtures();
function fixture(layout: "flat" | "store" = "flat") {
  const dataRoot = fixtures.makeDir("store-mutation-");
  const id = `mutation-${++serial}`;
  const root = path.join(dataRoot, "project");
  const base = layout === "flat" ? root : path.join(root, "store");
  const state = {
    sourceBible: "retained source",
    workflowConfig: { subtitleFont: "retained font" },
    unknownState: { nested: ["keep", 31] },
    storyboards: [{ id: "other-shot", episodeId: "chapter-other", prompt: "retain shot" }],
    agentWorkData: [
      { id: "shared-plan", key: "productionPlan", data: "retain shared" },
      { id: "other-plan", key: "productionPlan", episodeId: "chapter-other", data: "retain chapter" },
    ],
  };
  const raw = JSON.stringify({ state, version: 47 });
  const plan = planStudioWorkflowShards(raw, { emitChapterIndex: true });
  const shardDir = path.join(base, "studio-workflow");
  for (const file of plan.files) {
    const target = path.join(shardDir, file.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  }
  fs.writeFileSync(path.join(shardDir, "manifest.json"), JSON.stringify(plan.manifest));
  const locations: Record<string, string> = { [id]: root };
  const resolver: ProjectLocationResolver = () => { throw new Error("registered mutation must not consult native resolver"); };
  setProjectLocationResolver(resolver);
  return { dataRoot, id, root, base, shardDir, state, locations, options: { dataRoot, projectId: id, allLocations: () => locations } };
}
type Fixture = ReturnType<typeof fixture>;

function tree(root: string): Record<string, string> {
  const result: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const relative = path.relative(root, full);
      const stat = fs.lstatSync(full);
      if (stat.isSymbolicLink()) result[relative] = `symlink:${fs.readlinkSync(full)}`;
      else if (stat.isDirectory()) { result[`${relative}/`] = "directory"; walk(full); }
      else result[relative] = fs.readFileSync(full).toString("base64");
    }
  };
  walk(root);
  return result;
}
function watchMutations() {
  // Pass-through spies: the real filesystem and production writer remain active.
  const spies = {
    writeFileSync: vi.spyOn(fs, "writeFileSync"), mkdirSync: vi.spyOn(fs, "mkdirSync"),
    renameSync: vi.spyOn(fs, "renameSync"), rmSync: vi.spyOn(fs, "rmSync"),
    rmdirSync: vi.spyOn(fs, "rmdirSync"), unlinkSync: vi.spyOn(fs, "unlinkSync"),
    copyFileSync: vi.spyOn(fs, "copyFileSync"),
  };
  return () => Object.fromEntries(Object.entries(spies).map(([name, spy]) => [name, spy.mock.calls.map((args) => args.map(String))]));
}
function changedEnvelope(envelope: StudioWorkflowStoreEnvelope | null): string {
  expect(envelope?.source).toBe("sharded");
  expect(envelope?.version).toBe(47);
  return JSON.stringify({ state: { ...envelope!.state, mutationMarker: "complete update" }, version: envelope!.version });
}
async function expectRefusedAfterUpdate(name: string, inject: (f: Fixture) => void) {
  const f = fixture();
  let baseline: Record<string, string> | undefined;
  let readCalls: (() => Record<string, string[][]>) | undefined;
  let updateCalls = 0;
  const outcome = await mutateStudioWorkflowStore(f.options, (envelope) => {
    updateCalls++;
    const next = changedEnvelope(envelope);
    inject(f);
    // Injection belongs to the test; only subsequent production effects count.
    baseline = tree(f.dataRoot);
    readCalls = watchMutations();
    return next;
  }).then(() => ({ rejected: false, error: null }), (error: unknown) => ({ rejected: true, error: String(error) }));
  const mutations = readCalls?.() ?? {};
  const after = tree(f.dataRoot);
  events.push({ name, root: f.dataRoot, updateCalls, outcome, mutations, baseline, after });
  expect.soft(updateCalls).toBe(1);
  expect.soft(baseline, "must reach the real synchronous update callback").toBeDefined();
  expect.soft(outcome.rejected, "write must be refused after synchronous updater drift").toBe(true);
  for (const [method, calls] of Object.entries(mutations)) expect.soft(calls, `${method} after injection`).toEqual([]);
  expect.soft(after, "complete file bytes and directory entries after injection").toEqual(baseline);
}

async function expectNoWrite(name: string, update: (envelope: StudioWorkflowStoreEnvelope | null) => string | null, rejected: boolean) {
  const f = fixture("store");
  const baseline = tree(f.dataRoot);
  const calls = watchMutations();
  let updateCalls = 0;
  const outcome = await mutateStudioWorkflowStore(f.options, (envelope) => { updateCalls++; return update(envelope); })
    .then(() => ({ rejected: false, error: null }), (error: unknown) => ({ rejected: true, error: String(error) }));
  const mutations = calls();
  const after = tree(f.dataRoot);
  events.push({ name, root: f.dataRoot, updateCalls, outcome, mutations, baseline, after });
  expect(updateCalls).toBe(1);
  expect(outcome.rejected).toBe(rejected);
  for (const [method, recorded] of Object.entries(mutations)) expect(recorded, method).toEqual([]);
  expect(after).toEqual(baseline);
  return outcome;
}

describe("mutateStudioWorkflowStore synchronous updater admission", { timeout: 15_000 }, () => {
  it("refuses flat-to-store layout creation inside updateWhole before every writer effect", async () => {
    await expectRefusedAfterUpdate("flat-to-store", (f) => { fs.mkdirSync(path.join(f.root, "store")); });
  });
  it("refuses a new registered root installed inside updateWhole before every writer effect", async () => {
    await expectRefusedAfterUpdate("registered-root", (f) => {
      const replacement = path.join(f.dataRoot, "replacement");
      fs.mkdirSync(replacement);
      f.locations[f.id] = replacement;
    });
  });
  it("refuses protection installed inside updateWhole before every writer effect", async () => {
    await expectRefusedAfterUpdate("protection", (f) => { createStudioWorkflowProjectGate(() => f.locations).protect(f.id); });
  });
  it("refuses a journal created inside updateWhole before every writer effect", async () => {
    await expectRefusedAfterUpdate("journal", (f) => { fs.writeFileSync(path.join(f.root, ".artifact-delete-journal.json"), "{"); });
  });
  it("accepts null as no update without any file or directory mutation", async () => {
    await expectNoWrite("null", (envelope) => { expect(envelope?.version).toBe(47); return null; }, false);
  });
  it("rejects a runtime Promise result before any file or directory mutation", async () => {
    const outcome = await expectNoWrite("promise", (envelope) => Promise.resolve(changedEnvelope(envelope)) as unknown as string, true);
    expect(outcome.error).toMatch(/synchronously/);
  });
  it("rejects invalid JSON before any file or directory mutation", async () => {
    const outcome = await expectNoWrite("invalid-json", () => "{", true);
    expect(outcome.error).toMatch(/parse|解析/);
  });
  it("waits for the real shared sentinel, then writes a complete update preserving version and other state", async () => {
    const f = fixture("store");
    let release!: () => void;
    let entered!: () => void;
    const enteredLock = new Promise<void>((resolve) => { entered = resolve; });
    const held = withFileStorageMutationLock(path.join(f.root, ".artifact-delete-project.lock"), async () => {
      entered();
      await new Promise<void>((resolve) => { release = resolve; });
    });
    await enteredLock;
    let updateCalls = 0;
    let pending: Promise<void> | undefined;
    try {
      const baseline = tree(f.dataRoot);
      pending = mutateStudioWorkflowStore(f.options, (envelope) => { updateCalls++; return changedEnvelope(envelope); });
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(updateCalls).toBe(0);
      expect(tree(f.dataRoot)).toEqual(baseline);
    } finally {
      release();
      await Promise.allSettled([held, pending]);
    }
    await pending;
    expect(updateCalls).toBe(1);
    const manifest = JSON.parse(fs.readFileSync(path.join(f.shardDir, "manifest.json"), "utf8")) as { shards: string[]; version: number };
    const actual = mergeStudioWorkflowShards(manifest.shards.map((name) => fs.readFileSync(path.join(f.shardDir, name), "utf8")));
    expect(manifest.version).toBe(47);
    expect(actual.version).toBe(47);
    expect(actual.state).toEqual({ ...f.state, mutationMarker: "complete update" });
    events.push({ name: "valid-update", root: f.dataRoot, updateCalls, version: actual.version, state: actual.state });
  });
});
