// @vitest-environment node
// Public MJS-writer contract: equal shards retain bytes and physical live aliases.
// Fixtures are isolated under os.tmpdir(); no application Store is accessed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  planStudioWorkflowShards,
  readStudioWorkflowStore,
  writeStudioWorkflowStore,
} from "./studio-workflow-store.mjs";

const exercises = { fixtures: [], aliases: [], equality: [], positive: [] };
const envelope = (state) => JSON.stringify({ state, version: 3 });
const stateFor = (layout, chapterId = "chapter-a") => layout === "root"
  ? { sourceBible: "same retained bytes" }
  : { storyboards: [{ id: "storyboard-a", episodeId: chapterId, prompt: "same retained bytes" }] };

function fixture(shardDirectory = "studio-workflow") {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-mjs-retention-"));
  const shardRoot = path.join(project, shardDirectory);
  fs.mkdirSync(shardRoot);
  exercises.fixtures.push(project);
  return { project, shardRoot };
}

function seed(shardRoot, name, raw) {
  const target = path.join(shardRoot, ...name.split("/"));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, raw, "utf8");
  return target;
}

function listFiles(root, prefix = "") {
  const names = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) names.push(...listFiles(path.join(root, entry.name), relative));
    else names.push(relative);
  }
  return names;
}

function assertReadable(project, state) {
  let read;
  let error;
  try { read = readStudioWorkflowStore(project); } catch (caught) { error = caught; }
  expect.soft(error, "published manifest must remain readable").toBeUndefined();
  if (!error) {
    expect.soft(read?.state).toEqual(state);
    expect.soft(read?.version).toBe(3);
  }
}

afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => {
  // 证据随下面的 RETENTION_EXERCISE 行带走(回执只解析这一行);12-17 起夹具套件结束即清,
  // 不再逐用例堆在系统临时目录。
  const summary = {
    aliasAttempted: exercises.aliases.length,
    aliasSupported: exercises.aliases.filter((entry) => entry.nativePhysicalEqual).length,
    aliasWriterExercises: exercises.aliases.reduce((total, entry) => total + entry.writerExercises, 0),
    aliasUnsupported: exercises.aliases.filter((entry) => entry.unsupported).length,
    equalityWriterExercises: exercises.equality.length,
    positiveWriterExercises: exercises.positive.length,
  };
  console.info(`RETENTION_EXERCISE ${JSON.stringify({ summary, ...exercises })}`);
  for (const project of exercises.fixtures) fs.rmSync(project, { recursive: true, force: true });
});

describe("MJS writer reuses normalized-equal JSON", () => {
  for (const layout of ["root", "chapter"]) {
    it(`retains exact original ${layout} bytes and never rewrites the existing shard`, () => {
      const { project, shardRoot } = fixture();
      const state = stateFor(layout);
      const plan = planStudioWorkflowShards(envelope(state));
      expect(plan.files).toHaveLength(1);
      const file = plan.files[0];
      const original = layout === "root"
        ? ` \r\n${JSON.stringify(JSON.parse(file.content))}\r\n`
        : `\t${JSON.stringify(JSON.parse(file.content), null, "\t")}\r\n\r\n`;
      expect(original).not.toBe(file.content);
      expect(JSON.parse(original)).toEqual(JSON.parse(file.content));
      const target = seed(shardRoot, file.name, original);
      seed(shardRoot, "manifest.json", JSON.stringify(plan.manifest));
      const write = vi.spyOn(fs, "writeFileSync");
      const rename = vi.spyOn(fs, "renameSync");
      writeStudioWorkflowStore(project, envelope(state));
      const writes = write.mock.calls.filter(([name]) => String(name) === target || String(name).startsWith(`${target}.tmp-`));
      const replacements = rename.mock.calls.filter(([, name]) => String(name) === target);
      exercises.equality.push({ layout, target, shardWrites: writes.length, shardReplacements: replacements.length });
      expect.soft(fs.readFileSync(target, "utf8"), "reuse must preserve the original bytes").toBe(original);
      expect.soft(writes, "reuse must not write the shard or a shard temp file").toEqual([]);
      expect.soft(replacements, "reuse must not replace the existing shard").toEqual([]);
      assertReadable(project, state);
    });
  }
});

const aliasCases = [];
for (const shardDirectory of ["studio-workflow", "STUDIO-WORKFLOW"]) {
  for (const layout of ["root", "chapter"]) aliasCases.push({ shardDirectory, layout, spelling: "filename" });
  aliasCases.push({ shardDirectory, layout: "chapter", spelling: "chapters-directory" });
  for (const originalCase of ["lower", "upper"]) {
    aliasCases.push({ shardDirectory, layout: "chapter", spelling: "chapter-directory", originalCase });
  }
}
for (const layout of ["root", "chapter"]) {
  aliasCases.push({ shardDirectory: "studio-workflow", layout, spelling: "symlink" });
}

describe("MJS writer retains physically registered live aliases while pruning", () => {
  for (const scenario of aliasCases) {
    const { shardDirectory, layout, spelling, originalCase } = scenario;
    it(`retains ${layout} ${spelling} in original ${shardDirectory}${originalCase ? ` / ${originalCase} chapter directory` : ""}`, ({ skip }) => {
      const { project, shardRoot } = fixture(shardDirectory);
      const chapterId = spelling === "chapter-directory" && originalCase === "lower" ? "CHAPTER-A" : "chapter-a";
      const state = stateFor(layout, chapterId);
      const plan = planStudioWorkflowShards(envelope(state));
      expect(plan.files).toHaveLength(1);
      const file = plan.files[0];
      let originalName;
      if (spelling === "filename") {
        originalName = file.name.split("/").map((part, index, parts) => index === parts.length - 1
          ? `${part.slice(0, -5).toUpperCase()}.json` : part).join("/");
      } else if (spelling === "chapters-directory") {
        originalName = file.name.replace("chapters/", "CHAPTERS/");
      } else if (spelling === "chapter-directory") {
        originalName = file.name.replace(`/${chapterId}/`, originalCase === "lower" ? "/chapter-a/" : "/CHAPTER-A/");
      } else {
        originalName = layout === "root" ? "live-alias-12345678.json" : "chapters/chapter-a/live-alias-12345678.json";
      }
      expect(originalName).not.toBe(file.name);
      const canonicalTarget = path.join(project, "studio-workflow", ...file.name.split("/"));
      const originalTarget = path.join(shardRoot, ...originalName.split("/"));
      const exercise = { ...scenario, project, plannedName: file.name, originalName, writerExercises: 0, nativePhysicalEqual: false };
      exercises.aliases.push(exercise);
      if (spelling === "symlink") {
        seed(shardRoot, file.name, file.content);
        try {
          fs.symlinkSync(path.relative(path.dirname(originalTarget), canonicalTarget), originalTarget, "file");
        } catch (error) {
          if (error && ["EACCES", "EPERM", "ENOSYS", "ENOTSUP"].includes(error.code)) {
            exercise.unsupported = `symlink creation: ${error.code}`;
            skip(exercise.unsupported);
            return;
          }
          throw error;
        }
      } else {
        seed(shardRoot, originalName, file.content);
      }
      seed(shardRoot, "manifest.json", JSON.stringify(plan.manifest));
      if (!fs.existsSync(canonicalTarget)) {
        exercise.unsupported = "actual filesystem does not resolve this case alias";
        skip(exercise.unsupported);
        return;
      }
      exercise.originalPhysicalPath = fs.realpathSync.native(originalTarget);
      exercise.registeredPhysicalPath = fs.realpathSync.native(canonicalTarget);
      exercise.nativePhysicalEqual = exercise.originalPhysicalPath === exercise.registeredPhysicalPath;
      if (!exercise.nativePhysicalEqual) {
        exercise.unsupported = "native realpaths differ; no physical alias was exercised";
        skip(exercise.unsupported);
        return;
      }
      const removal = vi.spyOn(fs, "rmSync");
      exercise.writerExercises += 1;
      writeStudioWorkflowStore(project, envelope(state));
      const removedAliases = removal.mock.calls.filter(([name]) => path.resolve(String(name)) === path.resolve(originalTarget));
      exercise.removedAliasEntries = removedAliases.map(([name]) => String(name));
      exercise.originalExistsAfter = fs.existsSync(originalTarget);
      exercise.registeredExistsAfter = fs.existsSync(canonicalTarget);
      exercise.filesAfter = listFiles(shardRoot);
      expect.soft(exercise.originalExistsAfter, "physical live alias must survive prune").toBe(true);
      expect.soft(exercise.registeredExistsAfter, "registered physical shard must survive prune").toBe(true);
      expect.soft(exercise.filesAfter, "reuse must retain the original directory-entry spelling").toContain(originalName);
      expect.soft(removedAliases, "physical live aliases must not be removed as orphans").toEqual([]);
      if (exercise.originalExistsAfter) expect.soft(fs.readFileSync(originalTarget, "utf8")).toBe(file.content);
      assertReadable(project, state);
    });
  }
});

describe("MJS retention changes preserve ordinary writer behavior", () => {
  it("writes a new root/chapter generation and publishes a readable manifest", () => {
    const { project, shardRoot } = fixture();
    const state = { ...stateFor("root"), ...stateFor("chapter") };
    const plan = planStudioWorkflowShards(envelope(state));
    const result = writeStudioWorkflowStore(project, envelope(state));
    exercises.positive.push({ behavior: "new-generation", project, writerExercises: 1 });
    expect(result.shardNames).toEqual(plan.manifest.shards);
    expect(JSON.parse(fs.readFileSync(path.join(shardRoot, "manifest.json"), "utf8"))).toEqual(plan.manifest);
    for (const file of plan.files) expect(fs.readFileSync(path.join(shardRoot, file.name), "utf8")).toBe(file.content);
    assertReadable(project, state);
  });

  it("still removes genuine root/chapter orphans and keeps registered shard contents", () => {
    const { project, shardRoot } = fixture();
    const state = { ...stateFor("root"), ...stateFor("chapter") };
    const plan = planStudioWorkflowShards(envelope(state));
    for (const file of plan.files) seed(shardRoot, file.name, file.content);
    seed(shardRoot, "manifest.json", JSON.stringify(plan.manifest));
    const orphans = ["obsolete-12345678.json", "chapters/obsolete-chapter/obsolete-12345678.json"]
      .map((name) => seed(shardRoot, name, '{"orphan":true}'));
    writeStudioWorkflowStore(project, envelope(state));
    exercises.positive.push({ behavior: "genuine-orphans", project, writerExercises: 1, orphanCount: orphans.length });
    for (const orphan of orphans) expect(fs.existsSync(orphan)).toBe(false);
    for (const file of plan.files) expect(fs.readFileSync(path.join(shardRoot, file.name), "utf8")).toBe(file.content);
    assertReadable(project, state);
  });
});
