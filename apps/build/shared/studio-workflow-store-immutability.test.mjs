// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
// Real MJS planner/writer seam; every mutation stays inside a new isolated fixture.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, it, vi } from "vitest";
import {
  BACKUPS_README_TEMPLATE,
  PROJECT_README_TEMPLATE,
  README_TEMPLATE,
  planStudioWorkflowShards,
  readStudioWorkflowStore,
  writeStudioWorkflowStore,
} from "./studio-workflow-store.mjs";

const envelope = (state) => JSON.stringify({ state, version: 10 });
// 12-17:夹具路径仍逐件打印备查;夹具登记在册,套件结束即清,不再堆在系统临时目录。
const fixtures = [];
afterAll(() => {
  for (const dir of fixtures) fs.rmSync(dir, { recursive: true, force: true });
});
const newFixture = (label) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-mjs-immutable-"));
  console.info(`[immutability fixture] ${label}: ${dir}`);
  fixtures.push(dir);
  return dir;
};
const put = (root, relative, content) => {
  const target = path.join(root, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
};

function captureTree(root) {
  const entries = new Map();
  const walk = (dir, prefix = "") => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        entries.set(relative, { kind: "directory" });
        walk(full, relative);
      } else if (entry.isSymbolicLink()) {
        entries.set(relative, { kind: "symlink", target: fs.readlinkSync(full) });
      } else {
        entries.set(relative, { kind: "file", bytes: fs.readFileSync(full) });
      }
    }
  };
  walk(root);
  return entries;
}

function treeChanges(before, after) {
  const changes = [];
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(name);
    const current = after.get(name);
    if (!old) changes.push(`${name}: created`);
    else if (!current) changes.push(`${name}: removed`);
    else if (old.kind !== current.kind) changes.push(`${name}: kind changed`);
    else if (old.kind === "file" && !old.bytes.equals(current.bytes)) changes.push(`${name}: bytes changed`);
    else if (old.kind === "symlink" && old.target !== current.target) changes.push(`${name}: target changed`);
  }
  return changes.sort();
}

function assertRefusedWithoutMutation(projectDir, raw) {
  const before = captureTree(projectDir);
  // Call-through observation catches even transient temp files or redundant mkdir.
  const methods = ["mkdirSync", "writeFileSync", "renameSync", "rmSync", "rmdirSync", "unlinkSync", "copyFileSync", "appendFileSync", "truncateSync"];
  const spies = methods.map((method) => ({ method, spy: vi.spyOn(fs, method) }));
  let error;
  let mutationCalls;
  try {
    writeStudioWorkflowStore(projectDir, raw);
  } catch (caught) {
    error = caught;
  } finally {
    mutationCalls = spies.flatMap(({ method, spy }) => spy.mock.calls
      .filter((args) => args.some((arg) => typeof arg === "string" && (arg === projectDir || arg.startsWith(`${projectDir}${path.sep}`))))
      .map((args) => `${method}: ${String(args[0])}`));
    for (const { spy } of spies) spy.mockRestore();
  }
  const changedEntries = treeChanges(before, captureTree(projectDir));
  assert.deepEqual(
    { refused: Boolean(error), mutationCalls, changedEntries },
    { refused: true, mutationCalls: [], changedEntries: [] },
    `Existing shard must be refused before any explicit filesystem mutation; error=${error?.code ?? error?.message ?? "none"}`,
  );
}

function collisionFor(oldState, incomingState, shardPrefix) {
  const before = planStudioWorkflowShards(envelope(oldState));
  const next = planStudioWorkflowShards(envelope(incomingState));
  const oldFile = before.files.find((file) => file.name.startsWith(shardPrefix));
  const incomingFile = next.files.find((file) => file.name.startsWith(shardPrefix));
  assert.ok(oldFile && incomingFile, "Real planner must emit both collision fixtures");
  assert.equal(incomingFile.name, oldFile.name, "Aa/B@ must collide through the real MJS planner");
  assert.notEqual(incomingFile.content, oldFile.content, "Same name must carry different normalized JSON");
  assert.notDeepEqual(JSON.parse(incomingFile.content), JSON.parse(oldFile.content));
  return { oldFile, incomingFile, next };
}

function seedProtectedStore(projectDir, oldFile) {
  put(projectDir, `studio-workflow/${oldFile.name}`, oldFile.content);
  put(projectDir, "studio-workflow/manifest.json", JSON.stringify({ layout: "studio-workflow-shards-v1", version: 9, shards: [oldFile.name] }));
  put(projectDir, "studio-workflow/orphan-to-preserve-on-refusal.json", '{"previous":"generation"}');
  put(projectDir, "studio-workflow-store.json", '{"state":{"legacy":"keep"},"version":9}');
}

describe("studio-workflow-store MJS immutable collision preflight", () => {
  it("refuses a real Aa/B@ root-shard collision without changing bytes or entries", () => {
    const projectDir = newFixture("root collision");
    const raw = envelope({ sourceBible: "B@" });
    const { oldFile } = collisionFor({ sourceBible: "Aa" }, { sourceBible: "B@" }, "core-");
    seedProtectedStore(projectDir, oldFile);
    put(projectDir, "README.md", "existing root README\n");
    put(projectDir, "studio-workflow/README.md", "existing shard README\n");
    assertRefusedWithoutMutation(projectDir, raw);
  });

  it("refuses a real Aa/B@ chapter-shard collision without changing bytes or entries", () => {
    const projectDir = newFixture("chapter collision");
    const oldState = { novelChapters: [{ id: "chapter-001", sourceText: "Aa" }] };
    const nextState = { novelChapters: [{ id: "chapter-001", sourceText: "B@" }] };
    const { oldFile } = collisionFor(oldState, nextState, "chapters/chapter-001/novel-chapters-");
    seedProtectedStore(projectDir, oldFile);
    assertRefusedWithoutMutation(projectDir, envelope(nextState));
  });

  it("preflights a late root collision before creating an earlier new chapter shard or README, migrating legacy, or pruning", () => {
    const projectDir = newFixture("late root collision");
    const oldState = { sourceBible: "Aa" };
    const nextState = {
      storyboards: [{ id: "sb-new", episodeId: "chapter-new", prompt: "new shard" }],
      sourceBible: "B@",
    };
    const { oldFile, incomingFile, next } = collisionFor(oldState, nextState, "core-");
    assert.ok(next.files.findIndex((file) => file.name === incomingFile.name) > 0, "Collision must occur after a new planned shard");
    seedProtectedStore(projectDir, oldFile);
    assert.equal(fs.existsSync(path.join(projectDir, "studio-workflow", next.files[0].name)), false);
    assertRefusedWithoutMutation(projectDir, envelope(nextState));
  });

  it("preflights a late chapter collision before mutating an earlier new chapter", () => {
    const projectDir = newFixture("late chapter collision");
    const oldState = { novelChapters: [{ id: "chapter-locked", sourceText: "Aa" }] };
    const nextState = {
      storyboards: [{ id: "sb-new", episodeId: "chapter-new", prompt: "new shard" }],
      novelChapters: [{ id: "chapter-locked", sourceText: "B@" }],
    };
    const { oldFile, incomingFile, next } = collisionFor(oldState, nextState, "chapters/chapter-locked/novel-chapters-");
    assert.ok(next.files.findIndex((file) => file.name === incomingFile.name) > 0);
    seedProtectedStore(projectDir, oldFile);
    assertRefusedWithoutMutation(projectDir, envelope(nextState));
  });

  it("treats a real non-ENOENT shard read error as refusal before mkdir or temp writes", () => {
    const projectDir = newFixture("EISDIR read refusal");
    const raw = envelope({ sourceBible: "new content" });
    const [file] = planStudioWorkflowShards(raw).files;
    const target = path.join(projectDir, "studio-workflow", file.name);
    fs.mkdirSync(target, { recursive: true });
    put(target, "keep.txt", "directory occupying the shard name\n");
    assert.throws(() => fs.readFileSync(target, "utf8"), { code: "EISDIR" });
    assertRefusedWithoutMutation(projectDir, raw);
  });

  it("writes genuinely new root and chapter shards through the real writer", () => {
    const projectDir = newFixture("new shard positive");
    const state = {
      novelChapters: [{ id: "chapter-001", sourceText: "brand new" }],
      sourceBible: "new root",
    };
    const raw = envelope(state);
    const plan = planStudioWorkflowShards(raw);
    const result = writeStudioWorkflowStore(projectDir, raw);
    assert.deepEqual(result.shardNames, plan.manifest.shards);
    for (const file of plan.files) {
      assert.equal(fs.readFileSync(path.join(projectDir, "studio-workflow", file.name), "utf8"), file.content);
    }
    assert.deepEqual(readStudioWorkflowStore(projectDir).state, state);
  });

  it("keeps manifest, legacy migration, README repair and true-orphan pruning mutable", () => {
    const projectDir = newFixture("mutable surfaces positive");
    const oldState = { sourceBible: "previous value" };
    const nextState = { sourceBible: "new value" };
    const [oldFile] = planStudioWorkflowShards(envelope(oldState)).files;
    const [nextFile] = planStudioWorkflowShards(envelope(nextState)).files;
    assert.notEqual(nextFile.name, oldFile.name, "Positive fixture must not collide");
    seedProtectedStore(projectDir, oldFile);
    put(projectDir, "README.md", "stale root README\n");
    put(projectDir, "studio-workflow/README.md", "stale shard README\n");
    put(projectDir, "backups/README.md", "stale backups README\n");
    const result = writeStudioWorkflowStore(projectDir, envelope(nextState));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(projectDir, "studio-workflow/manifest.json"), "utf8")), planStudioWorkflowShards(envelope(nextState)).manifest);
    assert.equal(fs.existsSync(path.join(projectDir, "studio-workflow", oldFile.name)), false);
    assert.equal(fs.existsSync(path.join(projectDir, "studio-workflow/orphan-to-preserve-on-refusal.json")), false);
    assert.equal(fs.existsSync(path.join(projectDir, "studio-workflow-store.json")), false);
    assert.ok(result.legacyBackupPath);
    assert.equal(fs.readFileSync(result.legacyBackupPath, "utf8"), '{"state":{"legacy":"keep"},"version":9}');
    assert.equal(fs.readFileSync(path.join(projectDir, "README.md"), "utf8"), PROJECT_README_TEMPLATE);
    assert.equal(fs.readFileSync(path.join(projectDir, "studio-workflow/README.md"), "utf8"), README_TEMPLATE);
    assert.equal(fs.readFileSync(path.join(projectDir, "backups/README.md"), "utf8"), BACKUPS_README_TEMPLATE);
  });
});
