// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import assert from "node:assert/strict";
import { randomUUID, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
const source = readFileSync(new URL("./bridge-action.js", import.meta.url), "utf8");
const shots = "http://127.0.0.1:17595/comfy/bridge/storyboards";
const listOnly = { allowChapterOnly: true };

function client(window, fetch) {
  const context = vm.createContext({ window, fetch, Headers });
  vm.runInContext(source.replace(/\bexport /g, ""), context);
  return context.bridgeFetch;
}

test("并发取镜遭拒时只刷新一次同源配置，后续取镜不再用旧注入", async () => {
  const current = randomUUID();
  const configReads = [];
  const accepted = [];
  const get = client({ MY_BRIDGE_TOKEN: randomUUID() }, async (url, init) => {
    if (url === "/my_bridge/config") {
      configReads.push(init?.cache);
      return { ok: true, json: async () => ({ bridgeToken: current }) };
    }
    assert.equal(url, shots);
    const ok = init.headers.get("X-Manying-Image-Token") === current;
    accepted.push(ok);
    return { status: ok ? 200 : 403 };
  });
  const replies = await Promise.all([get(shots), get(shots)]);
  assert.deepEqual(replies.map((r) => r.status), [200, 200]);
  assert.equal((await get(shots)).status, 200);
  assert.deepEqual(accepted, [false, false, true, true, true]);
  assert.deepEqual(configReads, ["no-store"]);
});

test("配置轮换仅重取一次，持续拒绝或非鉴权失败照实返回", async () => {
  for (const [status, expected] of [[401, 2], [403, 2], [500, 1]]) {
    const reads = [];
    let attempts = 0;
    const get = client({}, async (url, init) => {
      if (url === "/my_bridge/config") {
        reads.push(init.cache);
        return { ok: true, json: async () => ({ bridgeToken: randomUUID() }) };
      }
      attempts++;
      assert.equal(init.headers.get("Accept"), "application/json");
      return { status };
    });
    assert.equal((await get(shots, { headers: { Accept: "application/json" } })).status, status);
    assert.equal(attempts, expected);
    assert.deepEqual(reads, Array(expected).fill("no-store"));
  }
});

test("未配 SSH：只给宿主登记过的画布清单 GET 带临时只读凭据", async () => {
  const sent = [];
  let page;
  const context = vm.createContext({
    window: { navigator: { userAgent: "MYStudioEmbed/1 myScope=workflow" } },
    crypto: webcrypto, Headers, setTimeout, clearTimeout,
    fetch: async (url, init) => {
      if (url === "/my_bridge/config") return { ok: true, json: async () => ({ bridgeToken: randomUUID() }) };
      const reader = init.headers.get("Authorization");
      sent.push(Boolean(reader));
      if (reader) {
        assert.equal(reader === "Storyboard " + page, true);
        assert.equal(init.headers.has("X-Manying-Image-Token"), false);
        assert.equal(init.redirect, "error");
        assert.equal(init.cache, "no-store");
      }
      return { status: sent.length === 1 ? 403 : 200 };
    },
  });
  vm.runInContext(source.replace(/\bexport /g, ""), context);
  const pending = context.bridgeFetch(shots, listOnly);
  await new Promise((resolve) => setTimeout(resolve, 0));
  page = context.prepareStoryboardReader();
  assert.equal(/^[a-f0-9]{64}$/.test(page), true);
  assert.equal(context.prepareStoryboardReader() === page, true);
  context.confirmStoryboardReader();
  assert.equal((await pending).status, 200);
  await context.bridgeFetch(shots, listOnly);
  await context.bridgeFetch(shots); // 队列、音频、人审仍读完整快照
  await context.bridgeFetch(shots, { ...listOnly, method: "POST" });
  await context.bridgeFetch(shots.replace("storyboards", "actions"), listOnly);
  await context.bridgeFetch(shots.replace("127.0.0.1", "other.example"), listOnly);
  assert.deepEqual(sent, [false, true, true, false, false, false, false]);
});

test("冷载登记在 2.8 秒完成时首轮取镜仍能恢复，不要求手动刷新", async () => {
  const context = vm.createContext({
    window: { navigator: { userAgent: "MYStudioEmbed/1 myScope=workflow" } },
    crypto: webcrypto, Headers, clearTimeout,
    setTimeout: (done, ms) => setTimeout(ms < 2800 ? done : () => context.confirmStoryboardReader(), 0),
    fetch: async (url, init) => url === "/my_bridge/config"
      ? { ok: true, json: async () => ({ bridgeToken: "" }) }
      : { status: init.headers.has("Authorization") ? 200 : 403 },
  });
  vm.runInContext(source.replace(/\bexport /g, ""), context);
  context.prepareStoryboardReader();
  assert.equal((await context.bridgeFetch(shots, listOnly)).status, 200);
});

test("只读凭据过期后等待下一次登记，不立即重放被拒的凭据", async () => {
  let generation = 0;
  const attempts = [];
  const context = vm.createContext({
    window: { navigator: { userAgent: "MYStudioEmbed/1 myScope=workflow" } },
    crypto: webcrypto, Headers, setTimeout, clearTimeout,
    fetch: async (url, init) => {
      if (url === "/my_bridge/config") return { ok: true, json: async () => ({ bridgeToken: "" }) };
      attempts.push([generation, init.headers.has("Authorization")]);
      return { status: generation > 0 && init.headers.has("Authorization") ? 200 : 403 };
    },
  });
  vm.runInContext(source.replace(/\bexport /g, ""), context);
  context.prepareStoryboardReader();
  generation = 1;
  context.confirmStoryboardReader();
  assert.equal((await context.bridgeFetch(shots, listOnly)).status, 200);
  generation = 0;
  const next = context.bridgeFetch(shots, listOnly);
  await new Promise((resolve) => setTimeout(resolve, 0));
  generation = 2;
  context.confirmStoryboardReader();
  assert.equal((await next).status, 200);
  assert.deepEqual(attempts.slice(-2), [[0, true], [2, true]]);
});

test("详情提交不永久缓存缺地址失败，旧注入被拒后重读同源配置", async () => {
  const detail = readFileSync(new URL("./stage-ui/detail.js", import.meta.url), "utf8");
  const code = detail.slice(detail.indexOf("let bridgeConfigPromise"), detail.indexOf("function readableBridgeError"));
  const current = randomUUID();
  const bridgeUrl = new URL(shots).origin;
  const window = {};
  let reads = 0;
  const ctx = vm.createContext({
    window, Headers, URL,
    fetch: async (url, init) => {
      if (url === "/my_bridge/config") {
        reads++;
        if (reads === 1) throw new Error("offline");
        return { ok: true, json: async () => ({ bridgeUrl, bridgeToken: current }) };
      }
      return { status: init.headers.get("X-Manying-Image-Token") === current ? 200 : 403 };
    },
  });
  vm.runInContext(code, ctx);
  assert.equal((await ctx.bridgeConfig()).bridgeUrl, "");
  assert.equal((await ctx.bridgeConfig()).bridgeUrl, bridgeUrl);
  Object.assign(window, { MY_BRIDGE_URL: bridgeUrl, MY_BRIDGE_TOKEN: randomUUID() });
  assert.equal((await ctx.bridgePost(bridgeUrl + "/comfy/bridge/actions")).status, 200);
  assert.equal(reads, 3);
});
