// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadConfigFromFile } from "electron-vite";
import { build } from "vite";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import type { StudioWorkflowWindowSaveRequest } from "../../types/studio-workflow-window";
import { normalizeStoredJson } from "./pretty-json";
import { createStudioWorkflowMainSaveService } from "./studio-workflow-main-save";
import { createStudioWorkflowProjectGate } from "./studio-workflow-project-gate";
import { setProjectLocationResolver, type ProjectLocationResolver } from "./storage-paths";
import { writeStudioWorkflowStore } from "./studio-workflow-store-io";

const DURABILITY_TEST_TIMEOUT_MS = 65_000;
/** 本测试所属的应用根（apps/）：不依赖 process.cwd()——确定性门可能从仓库根带 --root apps 跑。 */
const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const fixtures = createStorageTestFixtures();
const ownedProjects: string[] = [];
const ownedLocations: (() => Record<string, string>)[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  const state = globalThis as typeof globalThis & { [key: symbol]: Map<string, unknown> | undefined };
  const protectedProjects = state[Symbol.for("mystudio.studio-workflow-protected-projects")];
  for (const projectId of ownedProjects.splice(0)) protectedProjects?.delete(projectId);
  const authorityKey = Symbol.for("mystudio.studio-workflow-journal-authorities");
  const authorities = (globalThis as typeof globalThis & { [authorityKey]?: Set<WeakRef<() => Record<string, string>>> })[authorityKey];
  const owned = ownedLocations.splice(0);
  for (const reference of authorities ?? []) {
    const locations = reference.deref();
    if (locations && owned.includes(locations)) authorities?.delete(reference);
  }
});

it("synchronizes an actual main save and retains a terminal journal with its complete bundle", async () => {
  const projectId = `durability-${crypto.randomUUID()}`;
  ownedProjects.push(projectId);
  const root = fs.realpathSync(fixtures.makeDir("workflow-durable-"));
  const shardRoot = path.join(root, "store", "studio-workflow");
  const plan = planStudioWorkflowShards(JSON.stringify({ version: 10, state: {
    activeChapterId: "chapter-a", novelChapters: [{ id: "chapter-a", index: 1, title: "A", sourceText: "body" }],
    storyboards: [{ id: "shot-a", episodeId: "chapter-a", text: "before" }],
    unknownKey: { preserve: true },
  } }), { emitChapterIndex: true });
  for (const file of plan.files) {
    const target = path.join(shardRoot, file.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  }
  fs.writeFileSync(path.join(shardRoot, "manifest.json"), JSON.stringify(plan.manifest));
  const allLocations = () => ({ [projectId]: root });
  ownedLocations.push(allLocations);
  const service = createStudioWorkflowMainSaveService({ gate: createStudioWorkflowProjectGate(allLocations), allLocations });
  const owner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
  const sampled = await service.read({ projectId, readId: "initial" }, owner);
  const value = JSON.parse(sampled.value!);
  value.state.storyboards[0].text = "after";
  const synchronize = vi.spyOn(fs, "fsyncSync");
  const receipt = await service.save({ protocol: 1, projectId, readId: sampled.readId, sourceToken: sampled.sourceToken!,
    requestId: "save-a", predecessorRequestId: null, value: JSON.stringify(value) }, owner);
  expect(receipt).toMatchObject({ status: "published", durable: false });
  expect(synchronize).toHaveBeenCalled();
  const journal = JSON.parse(fs.readFileSync(path.join(root, ".studio-workflow-save-journal.json"), "utf8"));
  expect(journal).toMatchObject({ protocol: 2, projectId, phase: "committed" });
  const bundle = fs.readFileSync(path.join(root, journal.bundleFile));
  expect(crypto.createHash("sha256").update(bundle).digest("hex")).toBe(journal.bundleSha256);
  // 包只留前后镜像的证据与本次新建的片路径,不带全文
  const witness = JSON.parse(bundle.toString("utf8"));
  expect(witness).toMatchObject({ protocol: 2, projectId, requestId: "save-a", transactionId: journal.transactionId });
  expect(witness.createdShards.length).toBeGreaterThan(0);
  expect(witness).not.toHaveProperty("before.shards");
}, DURABILITY_TEST_TIMEOUT_MS);

const journalName = ".studio-workflow-save-journal.json";
let childBundle: string;

// Bundle current production TypeScript, without depending on local Trellis files.
// Each spawn is a genuinely new Node process with empty capabilities/protections.
beforeAll(async () => {
  const { config } = await loadConfigFromFile({ command: "build", mode: "production" },
    path.join(APP_ROOT, "frontend/config/electron-vite.config.ts"));
  if (!config.main?.resolve?.alias) throw new Error("Production main-process aliases are required");
  const output = fs.realpathSync(fixtures.makeDir("workflow-durable-loader-"));
  childBundle = path.join(output, "current-main-save.cjs");
  const entry = path.join(output, "actual-main-save-loader.ts");
  fs.writeFileSync(entry, [
    'export { createStudioWorkflowMainSaveService } from "@/electron/storage/studio-workflow-main-save";',
    'export { createStudioWorkflowProjectGate } from "@/electron/storage/studio-workflow-project-gate";',
  ].join("\n"));
  // Reuse production's ordered aliases, including its images-only stub; Vite
  // still transforms the real manuals' import.meta.glob and raw text imports.
  await build({ configFile: false, root: APP_ROOT, publicDir: false, envDir: false,
    logLevel: "silent", resolve: config.main.resolve, ssr: { noExternal: true },
    build: { ssr: true, target: "node22", outDir: output, emptyOutDir: false, minify: false,
      lib: { entry, formats: ["cjs"] },
      rolldownOptions: { output: { entryFileNames: path.basename(childBundle) } } } });
});

const childProgram = String.raw`
const fs = require("node:fs"), path = require("node:path");
const { createStudioWorkflowMainSaveService, createStudioWorkflowProjectGate } = require(process.env.WORKFLOW_TEST_BUNDLE);
const root = process.env.WORKFLOW_TEST_ROOT, projectId = process.env.WORKFLOW_TEST_PROJECT;
const mode = process.env.WORKFLOW_TEST_MODE;
const allLocations = () => ({ [projectId]: root });
const service = createStudioWorkflowMainSaveService({ gate: createStudioWorkflowProjectGate(allLocations), allLocations });
const owner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
const journalPath = path.join(root, ".studio-workflow-save-journal.json");
const oldPath = path.join(root, "test-old-request.json");
(async () => {
  if (mode.startsWith("crash:")) {
    const sampled = await service.read({ projectId, readId: "child-original" }, owner);
    const value = JSON.parse(sampled.value);
    if (!mode.endsWith(":noop")) value.state.storyboards[0].text = "after";
    const request = { protocol: 1, projectId, readId: sampled.readId, sourceToken: sampled.sourceToken,
      requestId: "child-save", predecessorRequestId: null, value: JSON.stringify(value) };
    fs.writeFileSync(oldPath, JSON.stringify(request));
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      rename(from, to);
      if (String(to) === journalPath) {
        const journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));
        if (mode.split(":")[1] === journal.phase) process.exit(86);
      }
      if (mode.split(":")[1] === "manifest" && String(to) === path.join(root, "store", "studio-workflow", "manifest.json")) process.exit(86);
    };
    const receipt = await service.save(request, owner);
    process.stdout.write(JSON.stringify({ interrupted: false, receipt }));
    return;
  }
  const old = fs.existsSync(oldPath) ? JSON.parse(fs.readFileSync(oldPath, "utf8")) : null;
  let oldSaveError = null, oldQueryError = null;
  if (old) {
    try { await service.save(old, owner); } catch (error) { oldSaveError = String(error); }
    const { protocol, projectId, readId, sourceToken, requestId } = old;
    try { await service.query({ protocol, projectId, readId, sourceToken, requestId }, owner); } catch (error) { oldQueryError = String(error); }
  }
  try {
    const read = await service.read({ projectId, readId: "child-restarted" }, owner);
    process.stdout.write(JSON.stringify({ ok: true, pid: process.pid, token: read.sourceToken, value: JSON.parse(read.value), oldSaveError, oldQueryError }));
  } catch (error) { process.stdout.write(JSON.stringify({ ok: false, error: String(error), oldSaveError, oldQueryError })); }
})().catch(error => { process.stderr.write(String(error.stack || error)); process.exitCode = 1; });
`;

function durabilityFixture() {
  const projectId = `durability-${crypto.randomUUID()}`;
  ownedProjects.push(projectId);
  const root = fs.realpathSync(fixtures.makeDir("workflow-durable-restart-"));
  const shardRoot = path.join(root, "store", "studio-workflow");
  const state = { activeChapterId: "chapter-a", unknownKey: { keep: "shared-unknown" }, materials: [{ id: "shared", text: "preserve" }],
    novelChapters: [{ id: "chapter-a", index: 1, title: "A", sourceText: "body-a" }, { id: "chapter-b", index: 2, title: "B", sourceText: "body-b" }],
    storyboards: [{ id: "shot-a", episodeId: "chapter-a", text: "before" }, { id: "shot-b", episodeId: "chapter-b", text: "other" }] };
  const plan = planStudioWorkflowShards(JSON.stringify({ version: 10, state }), { emitChapterIndex: true });
  for (const file of plan.files) {
    const target = path.join(shardRoot, file.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  }
  const manifestPath = path.join(shardRoot, "manifest.json");
  fs.writeFileSync(manifestPath, normalizeStoredJson(JSON.stringify({ ...plan.manifest, unknownManifest: { keep: true } })));
  const allLocations = () => ({ [projectId]: root });
  ownedLocations.push(allLocations);
  const service = createStudioWorkflowMainSaveService({ gate: createStudioWorkflowProjectGate(allLocations), allLocations });
  const owner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
  const request = async (text = "after"): Promise<StudioWorkflowWindowSaveRequest> => {
    const sample = await service.read({ projectId, readId: crypto.randomUUID() }, owner);
    const value = JSON.parse(sample.value!);
    value.state.storyboards[0].text = text;
    return { protocol: 1, projectId, readId: sample.readId, sourceToken: sample.sourceToken!, requestId: crypto.randomUUID(), predecessorRequestId: null, value: JSON.stringify(value) };
  };
  return { root, projectId, shardRoot, manifestPath, plan, service, owner, request };
}

type Fixture = ReturnType<typeof durabilityFixture>;
type Witness = { sha256: string; byteLength: number; identity: string | null };
/** 磁盘协议 2 的保存包:前后镜像各留清单文件的证据与登记片的顺序投影,另列本次新建的片路径。 */
type Bundle = { protocol: number; projectId: string; transactionId: string; createdShards: string[];
  before: { manifest: Witness; projectionSha256: string }; after: { manifest: Witness; projectionSha256: string } };
function journalAt(f: Fixture): { protocol: number; projectId: string; phase: string; bundleFile: string; bundleSha256: string } {
  return JSON.parse(fs.readFileSync(path.join(f.root, journalName), "utf8"));
}
function bundleAt(f: Fixture): Bundle {
  const journal = journalAt(f);
  const raw = fs.readFileSync(path.join(f.root, journal.bundleFile));
  expect(crypto.createHash("sha256").update(raw).digest("hex")).toBe(journal.bundleSha256);
  return JSON.parse(raw.toString("utf8"));
}
/** 按包自己的编码独立重算一个镜像的证据:清单文件的身份,加上登记片逐项 [路径, 字节数, sha256, 身份] 的顺序投影。 */
function imageWitness(f: Fixture, created: readonly string[] = []): { manifest: Witness; projectionSha256: string } {
  const manifestRaw = fs.readFileSync(f.manifestPath);
  // 身份按 64 位精确读(与产品同一个读法,1225);字节数照旧记数字。
  const manifestStat = fs.statSync(f.manifestPath, { bigint: true });
  const digest = crypto.createHash("sha256").update("mystudio.workflow.save-image.v2\n");
  for (const name of JSON.parse(manifestRaw.toString("utf8")).shards as string[]) {
    const target = path.join(f.shardRoot, name);
    const stat = fs.statSync(target, { bigint: true });
    digest.update(`${JSON.stringify([name, Number(stat.size), crypto.createHash("sha256").update(fs.readFileSync(target)).digest("hex"),
      created.includes(name) ? null : `${stat.dev}:${stat.ino}`])}\n`);
  }
  return { manifest: { sha256: crypto.createHash("sha256").update(manifestRaw).digest("hex"), byteLength: Number(manifestStat.size), identity: `${manifestStat.dev}:${manifestStat.ino}` },
    projectionSha256: digest.digest("hex") };
}
function diskImage(root: string): Record<string, string> {
  const image: Record<string, string> = {};
  const visit = (directory: string) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      image[path.relative(root, target)] = entry.isDirectory() ? "directory" : fs.readFileSync(target).toString("base64");
      if (entry.isDirectory()) visit(target);
    }
  };
  visit(root);
  return image;
}
function runChild(f: Fixture, mode: string) {
  const child = spawnSync(process.execPath, ["-e", childProgram], { encoding: "utf8", timeout: 25_000,
    env: { ...process.env, WORKFLOW_TEST_BUNDLE: childBundle, WORKFLOW_TEST_ROOT: f.root, WORKFLOW_TEST_PROJECT: f.projectId, WORKFLOW_TEST_MODE: mode } });
  expect(child.error, `Child loader error: ${String(child.error)} ${child.stderr}`).toBeUndefined();
  expect(child.signal, `Child timed out or was signalled: ${child.stderr}`).toBeNull();
  return child;
}
function interrupt(f: Fixture, stage: string) {
  const child = runChild(f, `crash:${stage}`);
  expect(child.status, `Actual save did not reach ${stage}: ${child.stdout} ${child.stderr}`).toBe(86);
  expect(fs.existsSync(path.join(f.root, journalName))).toBe(true);
}
function restart(f: Fixture) {
  const child = runChild(f, "recover");
  expect(child.status, child.stderr).toBe(0);
  return JSON.parse(child.stdout) as { ok: boolean; pid: number; token: string; error?: string; value: { state: { storyboards: { text: string }[]; unknownKey: unknown; materials: unknown } }; oldSaveError: string; oldQueryError: string };
}

it("syncs bundle and manifest files before rename, then their parent directories before terminal publication", async () => {
  const f = durabilityFixture(); const input = await f.request(); const before = imageWitness(f);
  const events: { type: string; target: string; directory?: boolean; phase?: string }[] = [];
  const descriptors = new Map<number, string>();
  const open = fs.openSync, close = fs.closeSync, sync = fs.fsyncSync, rename = fs.renameSync;
  try {
    vi.spyOn(fs, "openSync").mockImplementation((...args: Parameters<typeof fs.openSync>) => { const fd = open(...args); descriptors.set(fd, String(args[0])); return fd; });
    vi.spyOn(fs, "closeSync").mockImplementation((fd) => { descriptors.delete(fd); return close(fd); });
    vi.spyOn(fs, "fsyncSync").mockImplementation((fd) => { events.push({ type: "sync", target: descriptors.get(fd) ?? "unknown-descriptor", directory: fs.fstatSync(fd).isDirectory() }); sync(fd); });
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => { rename(from, to); events.push({ type: "rename", target: String(to), phase: String(to) === path.join(f.root, journalName) ? journalAt(f).phase : undefined }); });
    expect(await f.service.save(input, f.owner)).toMatchObject({ status: "published", durable: false });
  } finally { vi.restoreAllMocks(); }
  const prepared = events.findIndex(e => e.phase === "prepared"), manifest = events.findIndex(e => e.type === "rename" && e.target === f.manifestPath), committed = events.findIndex(e => e.phase === "committed");
  expect(prepared).toBeGreaterThan(-1); expect(manifest).toBeGreaterThan(prepared); expect(committed).toBeGreaterThan(manifest);
  expect(events.slice(0, prepared).some(e => e.type === "sync" && !e.directory && e.target.includes(".studio-workflow-save-bundles"))).toBe(true);
  expect(events.slice(0, prepared).some(e => e.type === "sync" && e.directory && e.target === path.join(f.root, ".studio-workflow-save-bundles"))).toBe(true);
  expect(events.slice(0, manifest).some(e => e.type === "sync" && !e.directory && path.basename(e.target).startsWith(".manifest-"))).toBe(true);
  expect(events.slice(manifest + 1, committed).some(e => e.type === "sync" && e.directory && e.target === f.shardRoot)).toBe(true);
  let previousJournal = -1;
  for (const phase of ["prepared", "commit-ready", "committed"]) {
    const renamed = events.findIndex(e => e.type === "rename" && e.phase === phase);
    expect(renamed).toBeGreaterThan(previousJournal);
    expect(events.slice(previousJournal + 1, renamed).some(e => e.type === "sync" && !e.directory && path.basename(e.target).startsWith(".studio-workflow-save-journal-"))).toBe(true);
    const nextRename = events.findIndex((e, index) => index > renamed && e.type === "rename");
    expect(events.slice(renamed + 1, nextRename === -1 ? undefined : nextRename).some(e => e.type === "sync" && e.directory && e.target === f.root)).toBe(true);
    previousJournal = renamed;
  }
  const bundle = bundleAt(f);
  const newShards = bundle.createdShards.map((name) => ({ name }));
  expect(newShards).not.toHaveLength(0);
  const commitReady = events.findIndex(e => e.phase === "commit-ready");
  for (const file of newShards) {
    const target = path.join(f.shardRoot, file.name);
    const synced = events.findIndex(e => e.type === "sync" && !e.directory && e.target === target);
    expect(synced).toBeGreaterThan(prepared); expect(synced).toBeLessThan(commitReady);
    expect(events.slice(synced + 1, commitReady).some(e => e.type === "sync" && e.directory && e.target === path.dirname(target))).toBe(true);
  }
  // 包里的证据与按它自己的编码从盘面独立重算的一致:前镜像取保存前的盘面,后镜像取现在的盘面,新建片的身份不进投影
  const publishedNames = (JSON.parse(fs.readFileSync(f.manifestPath, "utf8")) as { shards: string[] }).shards;
  expect(publishedNames.filter((name) => bundle.createdShards.includes(name))).toEqual(bundle.createdShards);
  expect(bundle.before).toEqual(before);
  const after = imageWitness(f, bundle.createdShards);
  expect(bundle.after).toEqual({ manifest: { sha256: after.manifest.sha256, byteLength: after.manifest.byteLength, identity: null }, projectionSha256: after.projectionSha256 });
  expect(bundle).toMatchObject({ protocol: 2, projectId: f.projectId });
}, DURABILITY_TEST_TIMEOUT_MS);

it.each(["prepared", "commit-ready", "manifest"])("recovers actual %s interruption in a fresh Node process and rejects old save/query tokens", (stage) => {
  const f = durabilityFixture(); interrupt(f, stage);
  const pending = journalAt(f); expect(pending.phase).toBe(stage === "manifest" ? "commit-ready" : stage);
  const old = JSON.parse(fs.readFileSync(path.join(f.root, "test-old-request.json"), "utf8"));
  const recovered = restart(f);
  expect(recovered.ok, recovered.error).toBe(true); expect(recovered.pid).not.toBe(process.pid);
  expect(recovered.value.state.storyboards[0].text).toBe(stage === "manifest" ? "after" : "before");
  expect(journalAt(f).phase).toBe(stage === "manifest" ? "committed" : "aborted");
  expect(recovered.token).toMatch(/^[A-Za-z0-9_-]{43}$/); expect(recovered.token).not.toBe(old.sourceToken);
  expect(recovered.oldSaveError).toMatch(/capability|expired/); expect(recovered.oldQueryError).toMatch(/capability|expired/);
  expect(bundleAt(f)).toHaveProperty("before.projectionSha256");
}, DURABILITY_TEST_TIMEOUT_MS);

it.each(["corrupt", "missing"])("refuses a %s bundle left by actual interrupted save without changing the pending journal", (mode) => {
  const f = durabilityFixture(); interrupt(f, "commit-ready");
  const before = fs.readFileSync(path.join(f.root, journalName)); const bundlePath = path.join(f.root, journalAt(f).bundleFile);
  if (mode === "corrupt") fs.appendFileSync(bundlePath, "tampered");
  else fs.renameSync(bundlePath, `${bundlePath}.preserved-missing-fixture`);
  const completeBefore = diskImage(f.root);
  const recovered = restart(f); expect(recovered.ok).toBe(false); expect(recovered.error).toMatch(/bundle|journal|ENOENT|hash/i);
  expect(fs.readFileSync(path.join(f.root, journalName))).toEqual(before);
  expect(diskImage(f.root)).toEqual(completeBefore);
}, DURABILITY_TEST_TIMEOUT_MS);

it("refuses a mixed image after actual manifest publication and preserves the evidence without rollback", () => {
  const f = durabilityFixture(); interrupt(f, "manifest");
  const bundle = bundleAt(f); expect(bundle.createdShards).not.toHaveLength(0); const after = { name: bundle.createdShards[0] };
  const published = fs.readFileSync(path.join(f.shardRoot, after.name), "utf8");
  fs.appendFileSync(path.join(f.shardRoot, after.name), " ");
  const manifest = fs.readFileSync(f.manifestPath), journal = fs.readFileSync(path.join(f.root, journalName));
  const beforeRecovery = diskImage(f.root);
  const recovered = restart(f); expect(recovered.ok).toBe(false);
  expect(fs.readFileSync(f.manifestPath)).toEqual(manifest); expect(fs.readFileSync(path.join(f.root, journalName))).toEqual(journal);
  expect(fs.readFileSync(path.join(f.shardRoot, after.name), "utf8")).toBe(`${published} `);
  expect(diskImage(f.root)).toEqual(beforeRecovery);
}, DURABILITY_TEST_TIMEOUT_MS);

it("chooses committed when an actual no-op interruption has identical complete before and after images", async () => {
  const f = durabilityFixture(); expect((await f.service.save(await f.request("before"), f.owner)).status).toBe("published");
  interrupt(f, "commit-ready:noop"); const bundle = bundleAt(f);
  expect(bundle.after).toEqual(bundle.before);
  expect(bundle.createdShards).toEqual([]);
  expect(restart(f).ok).toBe(true); expect(journalAt(f).phase).toBe("committed");
}, DURABILITY_TEST_TIMEOUT_MS);

it("keeps published bytes and durable:false when the manifest parent fsync fails, then recovers on restart", async () => {
  const f = durabilityFixture(); const input = await f.request(); let published = false, failed = false;
  const rename = fs.renameSync, sync = fs.fsyncSync;
  try {
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => { rename(from, to); if (String(to) === f.manifestPath) published = true; });
    vi.spyOn(fs, "fsyncSync").mockImplementation(fd => { if (published && fs.fstatSync(fd).isDirectory()) { failed = true; throw new Error("fixture parent fsync failed"); } sync(fd); });
    const receipt = await f.service.save(input, f.owner);
    expect(failed).toBe(true); expect(receipt).toMatchObject({ status: "published", durable: false });
  } finally { vi.restoreAllMocks(); }
  const manifest = fs.readFileSync(f.manifestPath); expect(journalAt(f).phase).toBe("commit-ready");
  const recovered = restart(f); expect(recovered.ok, recovered.error).toBe(true);
  expect(recovered.value.state.storyboards[0].text).toBe("after"); expect(fs.readFileSync(f.manifestPath)).toEqual(manifest);
  expect(journalAt(f).phase).toBe("committed");
}, DURABILITY_TEST_TIMEOUT_MS);

it("does not publish when the initial durable bundle fsync fails", async () => {
  const f = durabilityFixture(); const input = await f.request(); const before = fs.readFileSync(f.manifestPath);
  const sync = vi.spyOn(fs, "fsyncSync").mockImplementation(() => { throw new Error("fixture initial fsync failure"); });
  try { expect(await f.service.save(input, f.owner)).toMatchObject({ status: "not-published", durable: false }); expect(sync).toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); }
  expect(fs.readFileSync(f.manifestPath)).toEqual(before);
}, 40_000);

it("retains other chapters, unknown shared fields, old shards and unrelated files through actual restart recovery", () => {
  const f = durabilityFixture(); const old = f.plan.files.map(file => [file.name, fs.readFileSync(path.join(f.shardRoot, file.name))] as const);
  const unrelated = path.join(f.shardRoot, "unregistered-preserved.json"); fs.writeFileSync(unrelated, "{\"preserve\":true}\n");
  interrupt(f, "manifest"); const recovered = restart(f); expect(recovered.ok, recovered.error).toBe(true);
  expect(recovered.value.state.unknownKey).toEqual({ keep: "shared-unknown" }); expect(recovered.value.state.materials).toEqual([{ id: "shared", text: "preserve" }]);
  expect(JSON.parse(fs.readFileSync(f.manifestPath, "utf8")).unknownManifest).toEqual({ keep: true });
  for (const [name, bytes] of old) expect(fs.readFileSync(path.join(f.shardRoot, name))).toEqual(bytes);
  const manifest = JSON.parse(fs.readFileSync(f.manifestPath, "utf8"));
  expect(f.plan.manifest.shards.filter(name => name.startsWith("chapters/chapter-b/"))).not.toHaveLength(0);
  expect(manifest.shards.filter((name: string) => name.startsWith("chapters/chapter-b/"))).toEqual(f.plan.manifest.shards.filter(name => name.startsWith("chapters/chapter-b/")));
  expect(fs.readFileSync(unrelated, "utf8")).toBe("{\"preserve\":true}\n"); expect(fs.existsSync(path.join(f.root, "README.md"))).toBe(false);
}, DURABILITY_TEST_TIMEOUT_MS);

it("allows a complete independent raw writer after a terminal save without permanently pinning historical identities", async () => {
  const f = durabilityFixture();
  expect(await f.service.save(await f.request(), f.owner)).toMatchObject({ status: "published" });
  expect(journalAt(f).phase, "Prerequisite: actual save must first create a terminal journal").toBe("committed");
  const terminal = fs.readFileSync(path.join(f.root, journalName));
  const sampled = await f.service.read({ projectId: f.projectId, readId: "before-independent-writer" }, f.owner);
  expect(sampled.canonical).not.toBeNull();
  const canonicalPath = path.join(f.root, sampled.canonical!.relativePath);
  fs.mkdirSync(path.dirname(canonicalPath), { recursive: true });
  fs.writeFileSync(canonicalPath, "# Independent chapter A\n\nindependent body\n");
  const resolverKey = Symbol.for("mystudio.project-location-resolver");
  const protectedKey = Symbol.for("mystudio.studio-workflow-protected-projects");
  const globals = globalThis as typeof globalThis & { [resolverKey]?: ProjectLocationResolver; [protectedKey]?: Map<string, unknown> };
  const previousResolver = globals[resolverKey], protections = globals[protectedKey];
  const previousProtection = protections?.get(f.projectId);
  try {
    protections?.delete(f.projectId);
    setProjectLocationResolver(id => id === f.projectId ? f.root : previousResolver?.(id));
    const written = writeStudioWorkflowStore(f.root, f.projectId, JSON.stringify({ version: 10, state: {
      activeChapterId: "chapter-a", unknownKey: { keep: "independent-writer" },
      novelChapters: [{ id: "chapter-a", index: 1, title: "Independent chapter A", sourceText: "independent body" }, { id: "chapter-b", index: 2, title: "B", sourceText: "body-b" }],
      storyboards: [{ id: "shot-a", episodeId: "chapter-a", text: "independent-write" }, { id: "shot-b", episodeId: "chapter-b", text: "other" }],
    } }));
    expect(written.shardNames).not.toHaveLength(0);
    const allLocations = () => ({ [f.projectId]: f.root });
    ownedLocations.push(allLocations);
    const fresh = createStudioWorkflowMainSaveService({ gate: createStudioWorkflowProjectGate(allLocations), allLocations });
    const read = await fresh.read({ projectId: f.projectId, readId: "after-independent-writer" }, f.owner);
    expect(JSON.parse(read.value!).state.storyboards[0].text).toBe("independent-write");
    expect(read.canonical?.raw).toBe("# Independent chapter A\n\nindependent body\n");
    expect(fs.readFileSync(path.join(f.root, journalName))).toEqual(terminal);
  } finally {
    setProjectLocationResolver(previousResolver ?? null);
    if (previousProtection !== undefined) protections?.set(f.projectId, previousProtection);
  }
}, 40_000);

it("preserves the previous terminal journal when a second save fails at its new bundle's first file fsync", async () => {
  const f = durabilityFixture();
  expect(await f.service.save(await f.request(), f.owner)).toMatchObject({ status: "published" });
  expect(journalAt(f).phase, "Prerequisite: actual save must first create a terminal journal").toBe("committed");
  const terminal = fs.readFileSync(path.join(f.root, journalName));
  const previousBundle = path.join(f.root, journalAt(f).bundleFile);
  const input = await f.request("second-save");
  const descriptors = new Map<number, string>();
  const open = fs.openSync, close = fs.closeSync, sync = fs.fsyncSync;
  let failedBundle: string | null = null;
  try {
    vi.spyOn(fs, "openSync").mockImplementation((...args: Parameters<typeof fs.openSync>) => { const fd = open(...args); descriptors.set(fd, String(args[0])); return fd; });
    vi.spyOn(fs, "closeSync").mockImplementation(fd => { descriptors.delete(fd); return close(fd); });
    vi.spyOn(fs, "fsyncSync").mockImplementation(fd => {
      const target = descriptors.get(fd);
      if (target && path.dirname(target) === path.dirname(previousBundle) && target !== previousBundle && fs.fstatSync(fd).isFile()) {
        failedBundle = target;
        throw new Error("fixture second bundle file fsync failure");
      }
      sync(fd);
    });
    const receipt = await f.service.save(input, f.owner);
    expect(failedBundle, "The second save must reach its own bundle file fsync").not.toBeNull();
    expect(receipt.status).not.toBe("published");
  } finally { vi.restoreAllMocks(); }
  expect(fs.readFileSync(path.join(f.root, journalName))).toEqual(terminal);
  expect(fs.existsSync(failedBundle!)).toBe(true);
  const recovered = restart(f); expect(recovered.ok, recovered.error).toBe(true);
  expect(recovered.value.state.storyboards[0].text).toBe("after");
  expect(fs.readFileSync(path.join(f.root, journalName))).toEqual(terminal);
  expect(fs.existsSync(failedBundle!)).toBe(true);
}, DURABILITY_TEST_TIMEOUT_MS);

it("rejects a registered-shard byte change injected during manifest staging file sync without publishing or rolling it back", async () => {
  const f = durabilityFixture(); const input = await f.request();
  const beforeManifest = fs.readFileSync(f.manifestPath);
  const beforeShard = path.join(f.shardRoot, f.plan.manifest.shards[0]);
  const injected = Buffer.concat([fs.readFileSync(beforeShard), Buffer.from(" \n")]);
  const descriptors = new Map<number, string>();
  const open = fs.openSync, close = fs.closeSync, sync = fs.fsyncSync;
  let injectedAtSync = false;
  try {
    vi.spyOn(fs, "openSync").mockImplementation((...args: Parameters<typeof fs.openSync>) => { const fd = open(...args); descriptors.set(fd, String(args[0])); return fd; });
    vi.spyOn(fs, "closeSync").mockImplementation(fd => { descriptors.delete(fd); return close(fd); });
    vi.spyOn(fs, "fsyncSync").mockImplementation(fd => {
      sync(fd);
      const target = descriptors.get(fd);
      if (!injectedAtSync && target && path.dirname(target) === f.shardRoot && path.basename(target).startsWith(".manifest-") && fs.fstatSync(fd).isFile()) {
        injectedAtSync = true;
        fs.writeFileSync(beforeShard, injected);
      }
    });
    const receipt = await f.service.save(input, f.owner);
    expect(injectedAtSync, "The actual manifest staging file must be synchronized before injection").toBe(true);
    expect(receipt.status).not.toBe("published");
    expect(receipt.status).not.toBe("not-published");
  } finally { vi.restoreAllMocks(); }
  expect(fs.readFileSync(f.manifestPath)).toEqual(beforeManifest);
  expect(fs.readFileSync(beforeShard)).toEqual(injected);
  expect(journalAt(f).phase).toBe("commit-ready");
  const pending = fs.readFileSync(path.join(f.root, journalName));
  const recovered = restart(f); expect(recovered.ok).toBe(false);
  expect(fs.readFileSync(f.manifestPath)).toEqual(beforeManifest);
  expect(fs.readFileSync(beforeShard)).toEqual(injected);
  expect(fs.readFileSync(path.join(f.root, journalName))).toEqual(pending);
}, DURABILITY_TEST_TIMEOUT_MS);

it.each(["commit-ready", "committed"])("rejects a %s journal bundle with a lone-surrogate canonical raw and a valid recomputed hash without changing any evidence", async (phase) => {
  const f = durabilityFixture();
  const sampled = await f.service.read({ projectId: f.projectId, readId: "canonical-location", chapterId: "chapter-a" }, f.owner);
  expect(sampled.canonical).toMatchObject({ chapterId: "chapter-a", raw: null });
  const canonicalPath = path.join(f.root, sampled.canonical!.relativePath);
  fs.mkdirSync(path.dirname(canonicalPath), { recursive: true });
  const canonicalRaw = "# A\n\nbody-a\n";
  fs.writeFileSync(canonicalPath, canonicalRaw);
  expect(await f.service.save(await f.request(), f.owner)).toMatchObject({ status: "published", durable: false });
  const journal = journalAt(f);
  expect(journal.phase, "Prerequisite: actual ordinary save must create its committed journal").toBe("committed");
  const bundle = bundleAt(f) as Bundle & { canonical: { relativePath: string; evidence: Witness } };
  const canonicalStat = fs.statSync(canonicalPath, { bigint: true });
  expect(bundle.canonical).toEqual({ relativePath: sampled.canonical!.relativePath,
    evidence: { sha256: crypto.createHash("sha256").update(canonicalRaw).digest("hex"), byteLength: Buffer.byteLength(canonicalRaw), identity: `${canonicalStat.dev}:${canonicalStat.ino}` } });
  // 协议 2 的包里规范文本位置只留证据、不带正文:这里把证据的摘要换成一个孤立代理
  bundle.canonical.evidence.sha256 = "\ud800";
  const raw = JSON.stringify(bundle);
  fs.writeFileSync(path.join(f.root, journal.bundleFile), raw);
  journal.phase = phase;
  journal.bundleSha256 = crypto.createHash("sha256").update(Buffer.from(raw, "utf8")).digest("hex");
  fs.writeFileSync(path.join(f.root, journalName), JSON.stringify(journal));
  expect(bundleAt(f)).toMatchObject({ canonical: { evidence: { sha256: "\ud800" } } });
  const before = diskImage(f.root);
  const recovered = restart(f);
  expect(recovered.ok).toBe(false);
  expect(recovered.error).toContain("Invalid canonical journal evidence");
  expect(diskImage(f.root)).toEqual(before);
}, DURABILITY_TEST_TIMEOUT_MS);

it("aborts on a fresh actual main read after an immutable new shard partial write while retaining the orphan bytes", async () => {
  const f = durabilityFixture(); const input = await f.request();
  const beforeManifest = fs.readFileSync(f.manifestPath);
  const oldShards = f.plan.files.map(file => [file.name, fs.readFileSync(path.join(f.shardRoot, file.name))] as const);
  const descriptors = new Map<number, string>();
  const open = fs.openSync, close = fs.closeSync, write = fs.writeFileSync;
  let orphan: string | null = null;
  const partial = Buffer.from("{\"part");
  try {
    vi.spyOn(fs, "openSync").mockImplementation((...args: Parameters<typeof fs.openSync>) => { const fd = open(...args); descriptors.set(fd, String(args[0])); return fd; });
    vi.spyOn(fs, "closeSync").mockImplementation(fd => { descriptors.delete(fd); return close(fd); });
    vi.spyOn(fs, "writeFileSync").mockImplementation((file, data, options) => {
      const target = typeof file === "number" ? descriptors.get(file) : undefined;
      if (!orphan && target?.startsWith(`${f.shardRoot}${path.sep}`) && !path.basename(target).startsWith(".manifest-") && !oldShards.some(([name]) => target === path.join(f.shardRoot, name))) {
        orphan = target;
        write(file, partial);
        throw new Error("fixture immutable shard partial write failure");
      }
      write(file, data, options);
    });
    expect(await f.service.save(input, f.owner)).toMatchObject({ status: "not-published", durable: false });
    expect(orphan, "Actual immutable shard write must be interrupted after partial bytes land").not.toBeNull();
  } finally { vi.restoreAllMocks(); }
  expect(fs.readFileSync(f.manifestPath)).toEqual(beforeManifest);
  expect(fs.readFileSync(orphan!)).toEqual(partial);
  expect(journalAt(f).phase).toBe("prepared");
  const beforeRecovery = diskImage(f.root);
  const recovered = restart(f);
  expect(recovered.ok, recovered.error).toBe(true);
  expect(recovered.value.state.storyboards[0].text).toBe("before");
  expect(journalAt(f).phase).toBe("aborted");
  expect(fs.readFileSync(f.manifestPath)).toEqual(beforeManifest);
  for (const [name, bytes] of oldShards) expect(fs.readFileSync(path.join(f.shardRoot, name))).toEqual(bytes);
  expect(fs.readFileSync(orphan!)).toEqual(partial);
  expect(Object.fromEntries(Object.entries(diskImage(f.root)).filter(([name]) => name !== journalName)))
    .toEqual(Object.fromEntries(Object.entries(beforeRecovery).filter(([name]) => name !== journalName)));
}, DURABILITY_TEST_TIMEOUT_MS);

it("reports and queries published session bytes when committed journal publication fails, then settles committed on a fresh actual read", async () => {
  const f = durabilityFixture(); const input = await f.request();
  const rename = fs.renameSync;
  let published = false, failed = false;
  try {
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (published && String(to) === path.join(f.root, journalName) && JSON.parse(fs.readFileSync(from, "utf8")).phase === "committed") {
        failed = true;
        throw new Error("fixture committed journal rename failure");
      }
      rename(from, to);
      if (String(to) === f.manifestPath) published = true;
    });
    expect(await f.service.save(input, f.owner)).toMatchObject({ status: "published", durable: false });
    expect(published).toBe(true); expect(failed).toBe(true);
    const { protocol, projectId, readId, sourceToken, requestId } = input;
    expect(await f.service.query({ protocol, projectId, readId, sourceToken, requestId }, f.owner)).toMatchObject({ status: "published", durable: false });
  } finally { vi.restoreAllMocks(); }
  expect(journalAt(f).phase).toBe("commit-ready");
  const beforeRecovery = diskImage(f.root);
  const recovered = restart(f);
  expect(recovered.ok, recovered.error).toBe(true);
  expect(recovered.value.state.storyboards[0].text).toBe("after");
  expect(journalAt(f).phase).toBe("committed");
  expect(Object.fromEntries(Object.entries(diskImage(f.root)).filter(([name]) => name !== journalName)))
    .toEqual(Object.fromEntries(Object.entries(beforeRecovery).filter(([name]) => name !== journalName)));
}, DURABILITY_TEST_TIMEOUT_MS);

it.each(["before-rename", "after-rename"])("distinguishes owner loss at manifest %s fsync from publication and recovers only the observed image", async (timing) => {
  const f = durabilityFixture();
  let current = true;
  f.owner.isCurrent = () => current;
  const input = await f.request();
  const beforeManifest = fs.readFileSync(f.manifestPath);
  const descriptors = new Map<number, string>();
  const open = fs.openSync, close = fs.closeSync, sync = fs.fsyncSync, rename = fs.renameSync;
  let published = false, lostAtSync = false;
  try {
    vi.spyOn(fs, "openSync").mockImplementation((...args: Parameters<typeof fs.openSync>) => { const fd = open(...args); descriptors.set(fd, String(args[0])); return fd; });
    vi.spyOn(fs, "closeSync").mockImplementation(fd => { descriptors.delete(fd); return close(fd); });
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => { rename(from, to); if (String(to) === f.manifestPath) published = true; });
    vi.spyOn(fs, "fsyncSync").mockImplementation(fd => {
      sync(fd);
      const target = descriptors.get(fd);
      const manifestStaging = target && path.dirname(target) === f.shardRoot && path.basename(target).startsWith(".manifest-") && fs.fstatSync(fd).isFile();
      const publishedParent = published && target === f.shardRoot && fs.fstatSync(fd).isDirectory();
      if (!lostAtSync && (timing === "before-rename" ? manifestStaging : publishedParent)) {
        lostAtSync = true;
        current = false;
      }
    });
    const receipt = await f.service.save(input, f.owner);
    expect(lostAtSync, "Owner loss must occur at the exact manifest file/directory fsync").toBe(true);
    expect(receipt).toMatchObject({ status: timing === "before-rename" ? "not-published" : "published", durable: false });
    expect(published).toBe(timing === "after-rename");
  } finally { vi.restoreAllMocks(); }
  if (timing === "before-rename") {
    expect(fs.readFileSync(f.manifestPath)).toEqual(beforeManifest);
    expect(journalAt(f).phase).toBe("commit-ready");
  } else expect(journalAt(f).phase).toBe("committed");
  const beforeRecovery = diskImage(f.root);
  const recovered = restart(f);
  expect(recovered.ok, recovered.error).toBe(true);
  expect(recovered.value.state.storyboards[0].text).toBe(timing === "before-rename" ? "before" : "after");
  expect(journalAt(f).phase).toBe(timing === "before-rename" ? "aborted" : "committed");
  expect(Object.fromEntries(Object.entries(diskImage(f.root)).filter(([name]) => name !== journalName)))
    .toEqual(Object.fromEntries(Object.entries(beforeRecovery).filter(([name]) => name !== journalName)));
}, DURABILITY_TEST_TIMEOUT_MS);
