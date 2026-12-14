// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
const source = readFileSync(new URL("./run-visible-workflow-smoke.mjs", import.meta.url), "utf8");
const base = "http://127.0.0.1:17595";
const origin = "https://engine.example";
const snapshot = { originProjectId: "p", currentEpisodeId: "e", updatedAt: Date.now(), shots: [{ id: "s", episodeId: "e" }] };
const remote = { source: "settings", effective: origin, url: origin };

// Run only the serialized renderer probe and the script it sends to the guest. Never import the launcher.
async function probe({ route = remote, guest = snapshot, status = 200, views = 1, hung = false, host = snapshot, scope = "workflow", count = 1 } = {}) {
  const start = source.indexOf("async function probeStoryboardBridge(");
  assert.notEqual(start, -1, "remote storyboard probe missing");
  const code = source.slice(start, source.indexOf("\n}\n", start) + 2);
  const privateValue = randomUUID();
  let reads = 0;
  const view = {
    getURL: () => origin + "/",
    getAttribute: () => origin + "/?myScope=" + scope,
    getBoundingClientRect: () => ({ width: 800, height: 600 }),
    executeJavaScript: async (script) => {
      assert.equal(script.includes(privateValue), false);
      assert.match(script, /import\(["']\/extensions\/my-nodes\/bridge-action\.js["']\)/);
      if (hung) return new Promise(() => {});
      return vm.runInNewContext(script.replace(/import\([^)]+\)/, "extension"), {
        location: { origin }, AbortSignal,
        extension: {
          BRIDGE_URL: base,
          bridgeFetch: async (url, options) => {
            reads++;
            assert.equal(url, base + "/comfy/bridge/storyboards");
            assert.equal(options.allowChapterOnly, true);
            return { ok: status === 200, status, json: async () => guest };
          },
        },
      });
    },
  };
  const run = vm.runInNewContext("(" + code + ")", {
    window: { imageGenRuntime: { localImageToken: async () => privateValue } },
    document: { querySelectorAll: () => Array(views).fill(view) },
    URL, AbortSignal, clearTimeout, setTimeout: (callback) => setTimeout(callback, 30),
    fetch: async (url, init) => {
      assert.equal(init.headers.Authorization === "Bearer " + privateValue, true);
      if (url === base + "/comfy/engine/remote") return { ok: true, json: async () => route };
      assert.equal(url, base + "/comfy/bridge/storyboards");
      return { ok: true, json: async () => host };
    },
  });
  const result = await run("p", "e", count);
  assert.equal(JSON.stringify(result).includes(privateValue), false);
  return { ...result, reads };
}

test("remote storyboard gate requires a guest bridge read as well as the host snapshot", async () => {
  const report = await probe();
  assert.equal(report.ready, true);
  assert.equal(report.reads, 1);
  assert.equal(report.guestStatus, 200);
  assert.equal(report.guestShots, 1);
  assert.equal((await probe({ status: 403 })).guestStatus, 403);
  assert.equal((await probe({ status: 403 })).ready, false);
  assert.equal((await probe({ host: { ...snapshot, originProjectId: "other" } })).ready, false);
});

test("wrong scope, malformed rows, missing guest and indeterminate routing fail closed", async () => {
  for (const guest of [
    { ...snapshot, currentEpisodeId: "other" }, { ...snapshot, originProjectId: "other" },
    { ...snapshot, shots: [{ id: "s", episodeId: "other" }] }, { ...snapshot, shots: [null] },
    { ...snapshot, shots: [] }, { ...snapshot, shots: { length: 1 } },
  ]) assert.equal((await probe({ guest })).ready, false);
  for (const options of [{ views: 0 }, { hung: true }, { route: {} }, { route: { ...remote, effective: "https://elsewhere.example" } }]) {
    assert.equal((await probe(options)).ready, false);
  }
});

test("an explicitly local managed engine keeps the host-only route", async () => {
  const result = await probe({ route: { source: "managed", url: null, effective: "http://127.0.0.1:17001" } });
  assert.equal(result.ready, true);
  assert.equal(result.reads, 0);
});

test("same count is not enough: check live chapter membership, unique identities and explicit routing", async () => {
  const wrong = { ...snapshot, shots: [{ id: "other", episodeId: "e" }] };
  const twice = { ...snapshot, shots: [...snapshot.shots, ...snapshot.shots] };
  for (const options of [
    { guest: wrong }, { guest: { ...snapshot, updatedAt: 1 } }, { host: twice, guest: twice, count: 2 },
    { scope: "models" }, { scope: "" }, { views: 2 },
    ...["env", "fallback"].map((source) => ({ route: { source, effective: "http://localhost:17001", url: null } })),
  ]) assert.equal((await probe(options)).ready, false);
  const mixed = { ...snapshot, shots: [...snapshot.shots, { id: "next", episodeId: "e2" }] };
  assert.equal((await probe({ host: mixed })).ready, true);
});

test("the real-project stage relies on the probe and retains its redacted evidence", () => {
  const body = source.slice(source.indexOf("function realProjectWorkflowExpression("));
  assert.match(body, /probeStoryboardBridge\.toString\(\)/);
  assert.match(body, /await probeBridge\(projectId, chapterId, expectedStoryboards\)/);
  assert.match(body, /bridgeEvidence\?\.ready === true/);
  assert.match(body, /storyboardDetail: lastStoryboardDetail/);
});
