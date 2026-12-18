// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planStudioWorkflowShards } from "../../../lib/storage/studio-workflow-shards";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>());
vi.mock("electron", () => ({ ipcMain: { handle: (name: string, handler: (...args: unknown[]) => unknown) => handlers.set(name, handler) } }));
vi.mock("../../storage/storage-paths", async () => {
  const nodePath = await import("node:path");
  const normalize = (key: string) => key.replace(/\\/g, "/").replace(/^\/+/, "").replace(/^(_p\/[^/]+\/)(studio-workflow\/)/, "$1store/$2");
  return {
    resolveDataFilePath: (root: string, key: string) => nodePath.resolve(root, `${normalize(key)}.json`),
    resolveDataDirPath: (root: string, key: string) => nodePath.resolve(root, normalize(key)),
  };
});
import { registerFileStorageIpcHandlers } from "./file-storage-ipc";

let root: string;
// 12-17:夹具走独占私根、套件结束回收(此前每个用例在系统临时目录漏一个夹具)
const fixtures = createStorageTestFixtures();
const prefix = "_p/project-a/studio-workflow/";
const diskPath = (key: string) => path.resolve(root, `${key.replace(/\\/g, "/").replace(/^\/+/, "").replace(/^(_p\/[^/]+\/)(studio-workflow\/)/, "$1store/$2")}.json`);
const plan = (state: Record<string, unknown>) => planStudioWorkflowShards(JSON.stringify({ state, version: 1 }));
function seed(key: string, raw: string) {
  const target = diskPath(key);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, raw, "utf8");
  return target;
}
const set = (key: string, value: string) => handlers.get("file-storage-set")!({}, key, value);
beforeEach(() => {
  root = fixtures.makeDir("mystudio-immutable-ipc-");
  handlers.clear();
  registerFileStorageIpcHandlers({ getDataDir: () => root });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); });

describe("stamped workflow shards are immutable through the real IPC handler", () => {
  it.each(["root", "chapter"])("refuses a real planner collision in the %s layout without changing registered bytes", async (layout) => {
    const state = (value: string) => layout === "root" ? { sourceBible: value } : { storyboards: [{ id: "s1", episodeId: "chapter-a", prompt: value }] };
    const old = plan(state("Aa"));
    const next = plan(state("B@"));
    expect(next.files.map((f) => f.name)).toEqual(old.files.map((f) => f.name));
    const before = old.files[0]!;
    expect(next.files[0]!.content).not.toBe(before.content);
    const key = prefix + before.name.replace(/\.json$/, "");
    const shard = seed(key, before.content);
    const manifest = seed(prefix + "manifest", JSON.stringify(old.manifest));
    const oldManifest = fs.readFileSync(manifest, "utf8");
    const result = await set(key, next.files[0]!.content);
    expect({ result, shard: fs.readFileSync(shard, "utf8"), manifest: fs.readFileSync(manifest, "utf8") })
      .toEqual({ result: false, shard: before.content, manifest: oldManifest });
  });

  it("reuses normalized-equal content while retaining the exact original shard bytes", async () => {
    const file = plan({ sourceBible: "Aa" }).files[0]!;
    const original = JSON.stringify(JSON.parse(file.content));
    const key = prefix + file.name.replace(/\.json$/, "");
    const target = seed(key, original);
    const write = vi.spyOn(fs, "writeFileSync");
    const rename = vi.spyOn(fs, "renameSync");
    expect(await set(key, file.content)).toBe(true);
    expect(fs.readFileSync(target, "utf8")).toBe(original);
    expect(write).not.toHaveBeenCalled();
    expect(rename).not.toHaveBeenCalled();
  });

  it.each(["/_p/project-a/studio-workflow/./core-f0ba53fa", "_p\\project-a\\studio-workflow\\core-f0ba53fa", "_p/project-a/store/studio-workflow/core-f0ba53fa"])("protects the resolved shard for key alias %s", async (key) => {
    const before = plan({ sourceBible: "Aa" }).files[0]!;
    const after = plan({ sourceBible: "B@" }).files[0]!;
    const target = seed(prefix + before.name.replace(/\.json$/, ""), before.content);
    expect(await set(key, after.content)).toBe(false);
    expect(fs.readFileSync(target, "utf8")).toBe(before.content);
  });

  it("writes a previously absent stamped shard", async () => {
    const file = plan({ sourceBible: "new" }).files[0]!;
    const key = prefix + file.name.replace(/\.json$/, "");
    expect(await set(key, file.content)).toBe(true);
    expect(JSON.parse(fs.readFileSync(diskPath(key), "utf8"))).toEqual(JSON.parse(file.content));
  });

  it.each([prefix + "manifest", prefix + "draft", "projects/cache-12345678"])("preserves established mutable behavior for %s", async (key) => {
    const target = seed(key, '{"state":{"before":true}}');
    expect(await set(key, '{"state":{"after":true}}')).toBe(true);
    expect(JSON.parse(fs.readFileSync(target, "utf8"))).toEqual({ state: { after: true } });
  });

  it("refuses a non-ENOENT shard read error without replacing the old file", async () => {
    const file = plan({ sourceBible: "Aa" }).files[0]!;
    const key = prefix + file.name.replace(/\.json$/, "");
    const target = seed(key, file.content);
    const read = vi.spyOn(fs, "readFileSync").mockImplementationOnce(() => { throw Object.assign(new Error("denied fixture"), { code: "EACCES" }); });
    const result = await set(key, file.content);
    read.mockRestore();
    expect(result).toBe(false);
    expect(fs.readFileSync(target, "utf8")).toBe(file.content);
  });
});

it("refuses a stamped shard collision through an in-root directory symlink alias", async () => {
  const old = plan({ sourceBible: "Aa" }).files[0]!;
  const next = plan({ sourceBible: "B@" }).files[0]!;
  const target = seed(prefix + old.name.replace(/\.json$/, ""), old.content);
  const alias = path.join(root, "projects", "alias");
  fs.mkdirSync(path.dirname(alias), { recursive: true });
  fs.symlinkSync(path.dirname(target), alias, "dir");
  expect(await set("projects/alias/" + old.name.replace(/\.json$/, ""), next.content)).toBe(false);
  expect(fs.readFileSync(target, "utf8")).toBe(old.content);
});

it("refuses a case-folded stamped filename alias on a case-insensitive filesystem", async ({ skip }) => {
  const old = plan({ sourceBible: "Aa" }).files[0]!;
  const next = plan({ sourceBible: "B@" }).files[0]!;
  const target = seed(prefix + old.name.replace(/\.json$/, ""), old.content);
  const aliasKey = prefix + old.name.replace(/([a-f0-9]{8})\.json$/, (_match, stamp: string) => stamp.toUpperCase());
  const aliasTarget = diskPath(aliasKey);
  if (!fs.existsSync(aliasTarget)) { skip(); return; }
  expect(fs.statSync(aliasTarget).ino).toBe(fs.statSync(target).ino);
  expect(await set(aliasKey, next.content)).toBe(false);
  expect(fs.readFileSync(target, "utf8")).toBe(old.content);
});


for (const [layout, directory] of [["root", "namespace"], ["chapter", "namespace"], ["chapter", "chapters"]] as const) {
  it(`refuses a case-folded ${layout} shard ${directory} directory alias on a case-insensitive filesystem`, async ({ skip }) => {
    const state = (value: string) => layout === "root" ? { sourceBible: value } : { storyboards: [{ id: "s1", episodeId: "chapter-a", prompt: value }] };
    const old = plan(state("Aa")).files[0]!;
    const next = plan(state("B@")).files[0]!;
    const target = seed(prefix + old.name.replace(/\.json$/, ""), old.content);
    const physicalKey = path.relative(root, target).split(path.sep).join("/").replace(/\.json$/, "");
    const aliasKey = directory === "namespace"
      ? physicalKey.replace("/studio-workflow/", "/STUDIO-WORKFLOW/")
      : physicalKey.replace("/chapters/", "/CHAPTERS/");
    const aliasTarget = diskPath(aliasKey);
    if (!fs.existsSync(aliasTarget)) { skip(); return; }
    expect(fs.statSync(aliasTarget).ino).toBe(fs.statSync(target).ino);
    expect(await set(aliasKey, next.content)).toBe(false);
    expect(fs.readFileSync(target, "utf8")).toBe(old.content);
  });
}

for (const [layout, directory] of [["root", "namespace"], ["chapter", "namespace"], ["chapter", "chapters"]] as const) {
  it(`protects a ${layout} shard when its original ${directory} directory spelling is uppercase`, async ({ skip }) => {
    const state = (value: string) => layout === "root" ? { sourceBible: value } : { storyboards: [{ id: "s1", episodeId: "chapter-a", prompt: value }] };
    const old = plan(state("Aa")).files[0]!;
    const next = plan(state("B@")).files[0]!;
    const canonicalKey = prefix + old.name.replace(/\.json$/, "");
    const physicalKey = ("_p/project-a/store/studio-workflow/" + old.name.replace(/\.json$/, ""));
    const originalKey = directory === "namespace"
      ? physicalKey.replace("/studio-workflow/", "/STUDIO-WORKFLOW/")
      : physicalKey.replace("/chapters/", "/CHAPTERS/");
    const target = seed(originalKey, old.content);
    const canonicalTarget = diskPath(canonicalKey);
    if (!fs.existsSync(canonicalTarget)) { skip(); return; }
    expect(fs.statSync(canonicalTarget).ino).toBe(fs.statSync(target).ino);
    expect(await set(canonicalKey, next.content)).toBe(false);
    expect(fs.readFileSync(target, "utf8")).toBe(old.content);
  });
}
