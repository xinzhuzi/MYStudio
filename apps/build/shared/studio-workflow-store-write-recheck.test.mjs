// @vitest-environment node
// Public writer regression: another actor changes a shard after whole-plan preflight.
// Call-through filesystem spies inject only in retained, isolated temporary fixtures.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, it, vi } from "vitest";
import { planStudioWorkflowShards, readStudioWorkflowStore, writeStudioWorkflowStore } from "./studio-workflow-store.mjs";

const exercises = [];
// 12-17:夹具登记在册、套件结束即清(证据走 WRITE_RECHECK_EXERCISE 行,回执只解析这一行)
const fixtures = [];
const newProject = () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-mjs-recheck-"));
  fixtures.push(project);
  return project;
};
const envelope = (state, version = 10) => JSON.stringify({ state, version });
const digest = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
const stateFor = (domain, text) => ({
  ...(domain === "root"
    ? { agentRuns: [{ id: "run-001", note: text }] }
    : { novelChapters: [{ id: "chapter-001", sourceText: text }] }),
  sourceBible: "a later planned shard must also pass preflight",
});

function put(root, relative, content) {
  const target = path.join(root, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, "utf8");
  return target;
}

function captureTree(root) {
  const entries = {};
  const walk = (directory, prefix = "") => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        entries[relative] = { kind: "directory" };
        walk(full, relative);
      } else {
        entries[relative] = { kind: "file", bytes: fs.readFileSync(full).toString("base64") };
      }
    }
  };
  walk(root);
  return entries;
}

afterAll(() => {
  console.info(`WRITE_RECHECK_EXERCISE ${JSON.stringify({ count: exercises.length, exercises })}`);
  for (const project of fixtures) fs.rmSync(project, { recursive: true, force: true });
});

describe("MJS writer rechecks immutable shards immediately before writing", () => {
  for (const storeLayout of ["flat", "store"]) {
    for (const domain of ["root", "chapter"]) {
      for (const change of ["appears", "changes"]) {
        it(`refuses a ${domain} shard that ${change} after full preflight in ${storeLayout} layout`, () => {
          const project = newProject();
          const base = storeLayout === "store" ? path.join(project, "store") : project;
          const shardRoot = path.join(base, "studio-workflow");
          const raw = envelope(stateFor(domain, "B@"));
          const plan = planStudioWorkflowShards(raw);
          const injectedPlan = planStudioWorkflowShards(envelope(stateFor(domain, "Aa")));
          assert.equal(plan.files.length, 2, "A later shard must participate in full-plan preflight");
          const file = plan.files[0];
          const injectedFile = injectedPlan.files[0];
          assert.equal(file.name.startsWith("chapters/"), domain === "chapter");
          assert.equal(injectedFile.name, file.name, "Real planner Aa/B@ collision supplies the injected bytes");
          assert.notDeepEqual(JSON.parse(injectedFile.content), JSON.parse(file.content));
          const target = path.join(shardRoot, file.name);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          const oldState = { sourceBible: "previous registered generation" };
          const oldName = "previous-generation-12345678.json";
          put(shardRoot, oldName, envelope(oldState, 9));
          put(shardRoot, "manifest.json", JSON.stringify({ layout: "studio-workflow-shards-v1", version: 9, shards: [oldName] }));
          put(shardRoot, "old-orphan-12345678.json", '{"unregistered":"keep on refusal"}');
          put(base, "studio-workflow-store.json", envelope({ legacy: "retain original" }, 8));
          put(project, "README.md", "retain project README\n");
          put(project, "backups/README.md", "retain backups README\n");
          put(shardRoot, "README.md", "retain shard README\n");
          if (change === "changes") {
            put(shardRoot, file.name, ` \r\n${JSON.stringify(JSON.parse(file.content))}\r\n`);
          }
          assert.deepEqual(readStudioWorkflowStore(project).state, oldState);
          const before = captureTree(project);
          const plannedPaths = plan.files.map((entry) => path.join(shardRoot, entry.name));
          const originalRead = fs.readFileSync;
          const originalMkdir = fs.mkdirSync;
          const originalWrite = fs.writeFileSync;
          const reads = [];
          const mutationCalls = [];
          const spies = [];
          let injected = false;
          let readsAtInjection;
          let writerError;
          try {
            spies.push(vi.spyOn(fs, "readFileSync").mockImplementation(function (...args) {
              const name = typeof args[0] === "string" ? args[0] : "";
              const observed = plannedPaths.includes(name)
                ? { name: path.relative(shardRoot, name), phase: injected ? "after-injection" : "preflight" } : null;
              try {
                const result = Reflect.apply(originalRead, fs, args);
                if (observed) reads.push({ ...observed, outcome: "read", sha256: digest(result) });
                return result;
              } catch (error) {
                if (observed) reads.push({ ...observed, outcome: error.code ?? error.message });
                throw error;
              }
            }));
            for (const method of ["writeFileSync", "renameSync", "rmSync", "rmdirSync", "unlinkSync", "copyFileSync", "appendFileSync", "truncateSync"]) {
              const original = fs[method];
              spies.push(vi.spyOn(fs, method).mockImplementation(function (...args) {
                mutationCalls.push({ method, name: String(args[0]) });
                return Reflect.apply(original, fs, args);
              }));
            }
            spies.push(vi.spyOn(fs, "mkdirSync").mockImplementation(function (...args) {
              mutationCalls.push({ method: "mkdirSync", name: String(args[0]) });
              const result = Reflect.apply(originalMkdir, fs, args);
              if (!injected && args[0] === shardRoot) {
                readsAtInjection = [...reads];
                // Bypass observation only for the explicitly controlled other-actor write.
                Reflect.apply(originalWrite, fs, [target, injectedFile.content, "utf8"]);
                injected = true;
              }
              return result;
            }));
            try { writeStudioWorkflowStore(project, raw); } catch (error) { writerError = error; }
          } finally {
            for (const spy of spies.reverse()) spy.mockRestore();
          }
          const injectedHash = digest(injectedFile.content);
          const expectedTree = { ...before, [path.relative(project, target).split(path.sep).join("/")]: {
            kind: "file", bytes: Buffer.from(injectedFile.content).toString("base64"),
          } };
          const after = captureTree(project);
          const proof = {
            storeLayout, domain, change, project, plannedNames: plan.manifest.shards,
            injected, readsAtInjection, readsAfterInjection: reads.filter((entry) => entry.phase === "after-injection"),
            injectedHash, retainedHash: fs.existsSync(target) ? digest(fs.readFileSync(target)) : null,
            error: writerError?.message ?? null, mutationCalls, treeMatchesInjectedOnly: JSON.stringify(Object.entries(after).sort()) === JSON.stringify(Object.entries(expectedTree).sort()),
          };
          exercises.push(proof);
          assert.equal(injected, true, "Writer must reach its first mkdir after successful preflight");
          assert.deepEqual(readsAtInjection?.map(({ name, phase, outcome }) => ({ name, phase, outcome })), [
            { name: plan.files[0].name, phase: "preflight", outcome: change === "appears" ? "ENOENT" : "read" },
            { name: plan.files[1].name, phase: "preflight", outcome: "ENOENT" },
          ], "Every planned shard must be observed before the injection hook");
          assert.deepEqual({
            error: proof.error,
            readsAfterInjection: proof.readsAfterInjection.map(({ name, outcome, sha256 }) => ({ name, outcome, sha256 })),
            mutationCalls, retainedHash: proof.retainedHash, after,
          }, {
            error: `Immutable studio-workflow shard collision: ${target}`,
            readsAfterInjection: [{ name: file.name, outcome: "read", sha256: injectedHash }],
            mutationCalls: [{ method: "mkdirSync", name: shardRoot }], retainedHash: injectedHash, after: expectedTree,
          }, "Per-shard recheck must refuse without overwriting injected bytes, publishing, migrating, pruning, or repairing README");
          assert.deepEqual(readStudioWorkflowStore(project).state, oldState, "Old published generation remains readable");
        });
      }
    }
  }
});
