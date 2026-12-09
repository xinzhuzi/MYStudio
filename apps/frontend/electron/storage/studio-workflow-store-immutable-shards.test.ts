// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
vi.mock("./storage-paths", async () => {
  const nodePath = await import("node:path");
  return {
    resolveProjectRootPath: (root: string, pid: string) => nodePath.join(root, "_p", pid),
    resolveDataFilePath: (root: string, key: string) => nodePath.join(root, `${key}.json`),
  };
});
vi.mock("./project-store-layout", async () => {
  const nodePath = await import("node:path");
  return { storeLayoutBase: (projectRoot: string) => nodePath.join(projectRoot, "store") };
});
import { writeStudioWorkflowStore } from "./studio-workflow-store-io";

const fixtures = createStorageTestFixtures();
let root: string;
const pid = "project-fixture";
const envelope = (state: Record<string, unknown>) => JSON.stringify({ state, version: 1 });
const plan = (state: Record<string, unknown>) => planStudioWorkflowShards(envelope(state), { emitChapterIndex: true });
const shardRoot = () => path.join(root, "_p", pid, "store", "studio-workflow");
function seedFile(name: string, raw: string) {
  const target = path.join(shardRoot(), name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, raw, "utf8");
  return target;
}
beforeEach(() => { root = fixtures.makeDir("mystudio-immutable-writer-"); });
afterEach(() => { vi.restoreAllMocks(); });

describe("full-store writer retains immutable stamped shards", () => {
  it("rejects a real planner filename collision and preserves the original registered generation", () => {
    const old = plan({ sourceBible: "Aa" });
    const next = plan({ sourceBible: "B@" });
    expect(next.files[0]!.name).toBe(old.files[0]!.name);
    expect(next.files[0]!.content).not.toBe(old.files[0]!.content);
    const target = seedFile(old.files[0]!.name, old.files[0]!.content);
    const manifestRaw = JSON.stringify(old.manifest);
    const manifest = seedFile("manifest.json", manifestRaw);
    expect(() => writeStudioWorkflowStore(root, pid, envelope({ sourceBible: "B@" }))).toThrow(/immutable|collision|不可变|碰撞/i);
    expect(fs.readFileSync(target, "utf8")).toBe(old.files[0]!.content);
    expect(fs.readFileSync(manifest, "utf8")).toBe(manifestRaw);
  });

  it("preflights a later collision before creating earlier newly planned shards", () => {
    const old = plan({ sourceBible: "Aa" });
    const state = { storyboards: [{ id: "s1", episodeId: "chapter-a", prompt: "new" }], sourceBible: "B@" };
    const next = plan(state);
    const collisionIndex = next.files.findIndex((file) => file.name === old.files[0]!.name);
    expect(collisionIndex).toBeGreaterThan(0);
    const target = seedFile(old.files[0]!.name, old.files[0]!.content);
    const manifestRaw = JSON.stringify(old.manifest);
    seedFile("manifest.json", manifestRaw);
    const write = vi.spyOn(fs, "writeFileSync");
    const rename = vi.spyOn(fs, "renameSync");
    const mkdir = vi.spyOn(fs, "mkdirSync");
    expect(() => writeStudioWorkflowStore(root, pid, envelope(state))).toThrow(/immutable|collision|不可变|碰撞/i);
    expect(write).not.toHaveBeenCalled();
    expect(rename).not.toHaveBeenCalled();
    expect(mkdir).not.toHaveBeenCalled();
    expect(fs.readFileSync(target, "utf8")).toBe(old.files[0]!.content);
    expect(fs.readFileSync(path.join(shardRoot(), "manifest.json"), "utf8")).toBe(manifestRaw);
    for (const file of next.files.slice(0, collisionIndex)) expect(fs.existsSync(path.join(shardRoot(), file.name))).toBe(false);
  });

  it("retains exact bytes for an existing normalized-equal shard without rewriting that shard", () => {
    const state = { sourceBible: "same" };
    const file = plan(state).files[0]!;
    const original = JSON.stringify(JSON.parse(file.content));
    const target = seedFile(file.name, original);
    const write = vi.spyOn(fs, "writeFileSync");
    writeStudioWorkflowStore(root, pid, envelope(state));
    expect(fs.readFileSync(target, "utf8")).toBe(original);
    expect(write.mock.calls.filter(([name]) => String(name) === target || String(name).startsWith(`${target}.tmp-`))).toEqual([]);
  });

  it("writes newly named shards and a readable manifest", () => {
    const state = { sourceBible: "new", storyboards: [{ id: "s2", episodeId: "chapter-b", prompt: "new shot" }] };
    const expected = plan(state);
    const result = writeStudioWorkflowStore(root, pid, envelope(state));
    expect(result.shardNames).toEqual(expected.manifest.shards);
    expect(JSON.parse(fs.readFileSync(path.join(shardRoot(), "manifest.json"), "utf8"))).toEqual(expected.manifest);
    for (const file of expected.files) expect(fs.readFileSync(path.join(shardRoot(), file.name), "utf8")).toBe(file.content);
  });

  it("propagates a non-ENOENT existing-shard read error before explicit writer mutations", () => {
    const state = { sourceBible: "same" };
    const file = plan(state).files[0]!;
    const target = seedFile(file.name, file.content);
    const read = vi.spyOn(fs, "readFileSync").mockImplementationOnce(() => { throw Object.assign(new Error("denied fixture"), { code: "EACCES" }); });
    const write = vi.spyOn(fs, "writeFileSync");
    expect(() => writeStudioWorkflowStore(root, pid, envelope(state))).toThrow("denied fixture");
    expect(write).not.toHaveBeenCalled();
    read.mockRestore();
    expect(fs.readFileSync(target, "utf8")).toBe(file.content);
  });
});

for (const [layout, spelling] of [["root", "filename"], ["chapter", "filename"], ["chapter", "directory"]] as const) {
  it(`retains a reused ${layout} shard with uppercase ${spelling} spelling during orphan pruning`, ({ skip }) => {
    const state = layout === "root" ? { sourceBible: "Aa" } : { storyboards: [{ id: "s1", episodeId: "chapter-a", prompt: "Aa" }] };
    const expected = plan(state);
    const file = expected.files[0]!;
    const originalName = spelling === "filename"
      ? file.name.replace(/([a-f0-9]{8})\.json$/, (_match, stamp: string) => stamp.toUpperCase() + ".json")
      : file.name.replace("chapters/", "CHAPTERS/");
    expect(originalName).not.toBe(file.name);
    const target = seedFile(originalName, file.content);
    seedFile("manifest.json", JSON.stringify(expected.manifest));
    const canonicalTarget = path.join(shardRoot(), file.name);
    if (!fs.existsSync(canonicalTarget)) { skip(); return; }
    expect(fs.statSync(canonicalTarget).ino).toBe(fs.statSync(target).ino);
    writeStudioWorkflowStore(root, pid, envelope(state));
    expect(fs.existsSync(canonicalTarget)).toBe(true);
    expect(fs.readFileSync(target, "utf8")).toBe(file.content);
    const manifest = JSON.parse(fs.readFileSync(path.join(shardRoot(), "manifest.json"), "utf8"));
    for (const name of manifest.shards) expect(fs.existsSync(path.join(shardRoot(), name))).toBe(true);
  });
}

it("still moves real and broken-symlink orphans while retaining the registered shard", () => {
  const state = { sourceBible: "same" };
  const file = plan(state).files[0]!;
  const target = seedFile(file.name, file.content);
  const orphan = seedFile("obsolete-12345678.json", '{"orphan":true}');
  const broken = path.join(shardRoot(), "broken-12345678.json");
  fs.symlinkSync(path.join(shardRoot(), "missing-target.json"), broken, "file");
  writeStudioWorkflowStore(root, pid, envelope(state));
  expect(fs.readFileSync(target, "utf8")).toBe(file.content);
  expect(fs.readdirSync(shardRoot())).not.toContain(path.basename(orphan));
  expect(fs.readdirSync(shardRoot())).not.toContain(path.basename(broken));
  const trashRoot = path.join(root, "_p", pid, "backups", "store", "shard-trash");
  const batches = fs.readdirSync(trashRoot);
  expect(batches).toHaveLength(1);
  const trash = path.join(trashRoot, batches[0]!);
  expect(fs.readFileSync(path.join(trash, path.basename(orphan)), "utf8")).toBe('{"orphan":true}');
  expect(fs.lstatSync(path.join(trash, path.basename(broken))).isSymbolicLink()).toBe(true);
});
