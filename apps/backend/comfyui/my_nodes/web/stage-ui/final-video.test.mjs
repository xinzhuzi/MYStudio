// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 画布内预看成片契约钉(stage-ui/final-video,1201 第三期 R8/T4;主会话 1202 当场裁定)。
 * 跑法:node --test apps/backend/comfyui/my_nodes/web/stage-ui/final-video.test.mjs
 * (后缀必须是 .mjs:引擎前端会把扩展目录下的 .js 当插件脚本加载,测试件一被
 * 加载就报错;同目录惯例见 web/*.test.mjs)
 *
 * 钉面(裁定口径逐条):
 *  - 入口本地化:节点「打开预看成片」(载荷 action kind open-final-video 零改)在
 *    stage-node 改本地动作,不再 postAction 过桥(旧路=宿主 toast/外部播放器);
 *  - 等待有上限 ≤10s:postActionAwaitable 当触发,动作受理后 GET 一次,
 *    头 1 秒每 100 毫秒取一次,之后每秒一次;零常驻轮询(无 setInterval);
 *    超时/宿主失败暂存=浮层内可读失败,不静默;
 *  - 画布→sidecar 一律 bridgeFetch(带令牌);零浏览器持久化;
 *  - 当前版/上一版切换:仅一版=切换钮置灰+可读原因;
 *  - 统一壳铺满+原生 video(跨源 Range 由媒体桥能力 URL 供给)。
 * 真机点验项(AC-R8-1…5)另由验收员量。
 *
 * 双 runner 适配(detail.test.mjs 头注同口径)。
 */
const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const stripComments = (source) => source
  .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const fv = await import("./final-video.js");
const FV_SRC = readFileSync(path.resolve(HERE, "./final-video.js"), "utf8");
const FV_CODE = stripComments(FV_SRC);
const STAGE_NODE_SRC = readFileSync(path.resolve(HERE, "../stage-node.js"), "utf8");

const stashOf = (versions, failed) => ({ projectId: "p1", episodeId: "chapter-001", requestId: "r-1", versions, failed });
const CURRENT = { url: "http://127.0.0.1:43110/aaaa/fv-0-1", label: "current.mp4", mtime: 1761900000000, size: 755000000, current: true };
const PREVIOUS = { url: "http://127.0.0.1:43110/aaaa/fv-1-9", label: "v2.mp4", mtime: 1761800000000, size: 321000000, current: false };

test("R8 playbackState: 当前版=current 标记件(缺标记取首件),上一版=另一件;仅一版=无上一版+可读原因", () => {
  const { playbackState } = fv;
  assert.equal(typeof playbackState, "function");
  const two = playbackState(stashOf([PREVIOUS, CURRENT]));
  assert.equal(two.current, CURRENT);
  assert.equal(two.previous, PREVIOUS);
  assert.equal(two.previousUnavailableReason, "");
  const one = playbackState(stashOf([CURRENT]));
  assert.equal(one.current, CURRENT);
  assert.equal(one.previous, null);
  assert.match(one.previousUnavailableReason, /没有上一版/);
  // 无 current 标记(坏件)取首件;空清单/坏形状=null
  assert.equal(playbackState(stashOf([{ ...CURRENT, current: false }])).current.url, CURRENT.url);
  assert.equal(playbackState(stashOf([])), null);
  assert.equal(playbackState(stashOf(null)), null);
  assert.equal(playbackState(null), null);
});

test("R8 格式化:字节数/时间可读(显示名旁给人看的量)", () => {
  const { formatBytes, formatTime } = fv;
  assert.equal(formatBytes(755000000), "720.0 MB");
  assert.equal(formatBytes(321 * 1024 * 1024), "321.0 MB");
  assert.equal(formatBytes(4096), "4.0 KB");
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(-1), "—");
  assert.equal(typeof formatTime(1761900000000), "string");
  assert.ok(formatTime(1761900000000).length >= 10);
  assert.equal(formatTime(undefined), "—");
});

test("R8 playerHTML: 原生 video(controls,不自动播)+当前版/上一版切换钮;仅一版=上一版置灰+可读原因;URL/显示名转义", () => {
  const { playerHTML, playbackState } = fv;
  const two = playerHTML(playbackState(stashOf([CURRENT, PREVIOUS])), "current");
  assert.match(two, /<video[^>]*controls/);
  assert.doesNotMatch(two, /autoplay/);
  assert.match(two, /src="http:\/\/127\.0\.0\.1:43110\/aaaa\/fv-0-1"/);
  assert.match(two, /data-act="fv-switch" data-version="previous"/);
  assert.match(two, /data-act="fv-switch" data-version="current"[^>]*aria-pressed="true"/);
  assert.match(two, /v2\.mp4/);
  // 切到上一版:video 源随之换,钮态对调
  const prev = playerHTML(playbackState(stashOf([CURRENT, PREVIOUS])), "previous");
  assert.match(prev, /src="http:\/\/127\.0\.0\.1:43110\/aaaa\/fv-1-9"/);
  assert.match(prev, /data-version="previous"[^>]*aria-pressed="true"/);
  // 仅一版:上一版钮 disabled + 可读原因
  const one = playerHTML(playbackState(stashOf([CURRENT])), "current");
  assert.match(one, /data-act="fv-switch" data-version="previous"[^>]*\sdisabled/);
  assert.match(one, /没有上一版/);
  // 显示名进属性/文本前转义
  const evil = playerHTML(playbackState(stashOf([{ ...CURRENT, label: '<img src=x onerror="alert(1)">' }])), "current");
  assert.doesNotMatch(evil, /<img src=x/);
});

test("R8 可读面:读取中/失败暂存/超时——失败不摆空播放器", () => {
  const { loadingHTML, failedHTML } = fv;
  assert.match(loadingHTML(), /data-live="fv-loading"/);
  const failed = failedHTML("本章尚无可播放的成片:请先导出");
  assert.match(failed, /data-live="fv-failed"/);
  assert.match(failed, /本章尚无可播放的成片/);
  assert.doesNotMatch(failed, /<video/);
  assert.match(failedHTML('<b onclick="x()">'), /&lt;b onclick/);
});

test("R8 waitForFinalVideoStash: 未就绪(404)按秒有界重试,就绪即回;到上限回 null;宿主失败暂存原样回;取件出错如实抛", async () => {
  const { waitForFinalVideoStash, FINAL_VIDEO_WAIT_TIMEOUT_MS, FINAL_VIDEO_RETRY_INTERVAL_MS, FINAL_VIDEO_FAST_INTERVAL_MS, FINAL_VIDEO_FAST_WINDOW_MS } = fv;
  assert.ok(FINAL_VIDEO_WAIT_TIMEOUT_MS <= 10000, "等待上限 ≤10s(裁定)");
  assert.ok(FINAL_VIDEO_RETRY_INTERVAL_MS >= 200);
  const identity = { projectId: "p1", episodeId: "chapter-001", requestId: "r-1" };
  // 假时钟:sleep 推进虚拟时间
  const clock = () => {
    let now = 1_000_000;
    return { now: () => now, sleep: async (ms) => { now += ms; } };
  };
  // 第 3 次才就绪
  {
    const c = clock(); let calls = 0;
    const stash = stashOf([CURRENT]);
    const out = await waitForFinalVideoStash(identity, { ...c, fetchStash: async () => { calls += 1; return calls < 3 ? null : stash; } });
    assert.equal(out, stash);
    assert.equal(calls, 3);
  }
  // 一直未就绪:到上限回 null,重试次数有界(不留常驻循环)
  {
    const c = clock(); let calls = 0;
    const out = await waitForFinalVideoStash(identity, { ...c, fetchStash: async () => { calls += 1; return null; } });
    assert.equal(out, null);
    assert.ok(calls <= FINAL_VIDEO_FAST_WINDOW_MS / FINAL_VIDEO_FAST_INTERVAL_MS + Math.floor((FINAL_VIDEO_WAIT_TIMEOUT_MS - FINAL_VIDEO_FAST_WINDOW_MS) / FINAL_VIDEO_RETRY_INTERVAL_MS) + 1, `calls=${calls}`);
    assert.ok(calls >= 3, `calls=${calls}`);
  }
  // 宿主失败暂存:原样回(由调用方回显)
  {
    const c = clock(); const failed = stashOf(undefined, { message: "本章尚无可播放的成片" });
    assert.equal(await waitForFinalVideoStash(identity, { ...c, fetchStash: async () => failed }), failed);
  }
  // 取件出错(非 404):如实抛,不当「未就绪」白等
  {
    const c = clock(); let calls = 0;
    await assert.rejects(
      () => waitForFinalVideoStash(identity, { ...c, fetchStash: async () => { calls += 1; throw new Error("HTTP 500"); } }),
      /HTTP 500/);
    assert.equal(calls, 1);
  }
});

test("R8 waitForFinalVideoStash 取件节奏(R-C): 头 1 秒每 100 毫秒取一次,之后每秒一次", async () => {
  const { waitForFinalVideoStash, FINAL_VIDEO_RETRY_INTERVAL_MS } = fv;
  const identity = { projectId: "p1", episodeId: "chapter-001", requestId: "r-1" };
  // 假时钟:sleep 推进虚拟时间,并记下每次睡的毫秒数;一直取不到
  let now = 1_000_000; const sleeps = [];
  const out = await waitForFinalVideoStash(identity, {
    now: () => now,
    sleep: async (ms) => { sleeps.push(ms); now += ms; },
    fetchStash: async () => null,
  });
  assert.equal(out, null);
  // 首秒内 10 次取件(0、100、…、900 毫秒)之后睡的都是快档 100
  assert.deepEqual(sleeps.slice(0, 10), Array(10).fill(100), `sleeps=${sleeps.join(",")}`);
  // 之后每秒一次:睡的都是慢档
  assert.deepEqual(sleeps.slice(10), Array(9).fill(FINAL_VIDEO_RETRY_INTERVAL_MS), `sleeps=${sleeps.join(",")}`);
});

test("R8 waitForFinalVideoStash 取件节奏(R-C): 备好在第 600 毫秒时 7 次拿到", async () => {
  const { waitForFinalVideoStash } = fv;
  const identity = { projectId: "p1", episodeId: "chapter-001", requestId: "r-1" };
  // 假时钟:宿主在第 600 毫秒备好清单(now() ≥ 600 才给)
  let now = 1_000_000; let calls = 0;
  const stash = stashOf([CURRENT]);
  const out = await waitForFinalVideoStash(identity, {
    now: () => now,
    sleep: async (ms) => { now += ms; },
    fetchStash: async () => { calls += 1; return now - 1_000_000 >= 600 ? stash : null; },
  });
  assert.equal(out, stash);
  assert.equal(calls, 7, `calls=${calls}`);
});

test("R8 waitForFinalVideoStash 取件节奏(R-C): 一直没备好,到上限回空且取件次数恰为上界(10+9+1=20)", async () => {
  const {
    waitForFinalVideoStash, FINAL_VIDEO_WAIT_TIMEOUT_MS, FINAL_VIDEO_FAST_WINDOW_MS,
    FINAL_VIDEO_FAST_INTERVAL_MS, FINAL_VIDEO_RETRY_INTERVAL_MS,
  } = fv;
  const identity = { projectId: "p1", episodeId: "chapter-001", requestId: "r-1" };
  // 假时钟:sleep 推进虚拟时间
  let now = 1_000_000; let calls = 0;
  const out = await waitForFinalVideoStash(identity, {
    now: () => now,
    sleep: async (ms) => { now += ms; },
    fetchStash: async () => { calls += 1; return null; },
  });
  assert.equal(out, null);
  // 20 = 首秒内的次数(窗口 / 快档间隔)+ 此后到点前每秒一次 + 到点那一次
  assert.equal(calls, 20, `calls=${calls}`);
  const bound = FINAL_VIDEO_FAST_WINDOW_MS / FINAL_VIDEO_FAST_INTERVAL_MS
    + Math.floor((FINAL_VIDEO_WAIT_TIMEOUT_MS - FINAL_VIDEO_FAST_WINDOW_MS) / FINAL_VIDEO_RETRY_INTERVAL_MS) + 1;
  assert.equal(bound, 20);
  assert.equal(now - 1_000_000, FINAL_VIDEO_WAIT_TIMEOUT_MS, "到上限那一刻才回空(上限不变)");
});

test("R8 取件期限: 10000 毫秒的末次机会仍可命中，10001 毫秒才返回的清单不采纳", async () => {
  const identity = { projectId: "p1", episodeId: "chapter-001", requestId: "r-1" };
  const stash = stashOf([]);
  for (const latency of [0, 1]) {
    let now = 0;
    let calls = 0;
    const out = await fv.waitForFinalVideoStash(identity, {
      now: () => now,
      sleep: async (ms) => { now += ms; },
      fetchStash: async () => {
        calls += 1;
        if (now < 10000) return null;
        now += latency;
        return stash;
      },
    });
    assert.equal(calls, 20);
    assert.equal(out, latency ? null : stash);
  }
});

test("R8 取件期限: 时钟停滞也不发第 21 次请求", async () => {
  const identity = { projectId: "p1", episodeId: "chapter-001", requestId: "r-1" };
  let calls = 0;
  const out = await fv.waitForFinalVideoStash(identity, {
    now: () => 0,
    sleep: async () => {},
    fetchStash: async () => { calls += 1; return calls === 21 ? stashOf([]) : null; },
  });
  assert.equal(calls, 20);
  assert.equal(out, null);
});

async function expectBoundedTimeout(result, guardMs) {
  let guard;
  try {
    const stuck = new Promise((resolve) => { guard = setTimeout(() => resolve("仍在等待"), guardMs); });
    assert.equal(await Promise.race([result, stuck]), null);
  } finally {
    clearTimeout(guard);
  }
}

async function withStashFetch(respond, check) {
  const { BRIDGE_URL, invalidateBridgeToken } = await import("../bridge-action.js");
  const previous = { fetch: globalThis.fetch, window: globalThis.window };
  globalThis.window = {};
  globalThis.fetch = async (url, init) => {
    if (url === "/my_bridge/config") return { ok: false };
    assert.equal(url, `${BRIDGE_URL}/comfy/bridge/final-video?projectId=p1&episodeId=chapter-001&requestId=r-1`);
    return respond(init);
  };
  try {
    await check({ projectId: "p1", episodeId: "chapter-001", requestId: "r-1" });
  } finally {
    invalidateBridgeToken();
    globalThis.fetch = previous.fetch;
    if (previous.window === undefined) delete globalThis.window;
    else globalThis.window = previous.window;
  }
}

for (const phase of ["请求", "读体"]) {
  test(`R8 取件期限: ${phase}挂起且忽略取消，仍到期回空并中止桥请求`, async () => {
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    let signal;
    let reading = false;
    const response = { ok: true, status: 200, json: () => { reading = true; return pending; } };
    await withStashFetch((init) => {
      signal = init.signal;
      return phase === "请求" ? pending : response;
    }, async (identity) => {
      await expectBoundedTimeout(fv.waitForFinalVideoStash(identity, { timeoutMs: 25 }), 140);
      assert.equal(reading, phase === "读体");
      assert.ok(signal instanceof AbortSignal && signal.aborted);
      release(phase === "请求" ? response : stashOf([]));
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.equal(reading, phase === "读体", "迟到的响应不再启动读体");
    });
  });
}

test("R8 取件期限: 超时前的读体错误原样抛出，非 2xx 无可读错误时仍报 HTTP 状态", async () => {
  const failure = new TypeError("读取中断");
  for (const status of [200, 500]) {
    await withStashFetch(() => ({ status, ok: status === 200, json: async () => { throw failure; } }), async (identity) => {
      const result = fv.waitForFinalVideoStash(identity, { timeoutMs: 25 });
      await assert.rejects(result, status === 200 ? (error) => error === failure : /HTTP 500/);
    });
  }
});

test("R8 取件期限: 睡眠超时即回空，之后唤醒也不再取件", async () => {
  const identity = { projectId: "p1", episodeId: "chapter-001", requestId: "r-1" };
  let wake;
  let calls = 0;
  const result = fv.waitForFinalVideoStash(identity, {
    timeoutMs: 100,
    now: () => 0,
    sleep: () => new Promise((resolve) => { wake = resolve; }),
    fetchStash: async () => { calls += 1; return null; },
  });
  try {
    await expectBoundedTimeout(result, 350);
    assert.equal(typeof wake, "function");
  } finally {
    wake?.();
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls, 1);
});

test("R8 取件期限: 睡过截止点或关层，醒来不再发请求", async () => {
  const identity = { projectId: "p1", episodeId: "chapter-001", requestId: "r-1" };
  for (const closed of [true, false]) {
    let now = 0;
    let calls = 0;
    const out = await fv.waitForFinalVideoStash(identity, {
      now: () => now,
      shouldStop: () => closed && now > 0,
      sleep: async () => { now = closed ? 100 : 10001; },
      fetchStash: async () => { calls += 1; return null; },
    });
    assert.equal(out, null);
    assert.equal(calls, 1);
  }
});

test("R8 取件期限: 到期前的异常原样抛出，迟到的异常不能盖过超时", async () => {
  const identity = { projectId: "p1", episodeId: "chapter-001", requestId: "r-1" };
  for (const phase of ["fetchStash", "sleep"]) {
    const failure = new Error(phase);
    for (const at of [9999, 10001]) {
      let now = 0;
      const result = fv.waitForFinalVideoStash(identity, {
        now: () => now,
        fetchStash: async () => null,
        [phase]: async () => { now = at; throw failure; },
      });
      if (at < 10000) await assert.rejects(result, (error) => error === failure);
      else assert.equal(await result, null);
    }
  }
});

test("R8 open/close 契约: 统一壳承载铺满;无 DOM 环境=false;零浏览器持久化、零 setInterval;画布→sidecar 一律 bridgeFetch;写路唯一触发=本地动作", async () => {
  const { openFinalVideo, closeFinalVideo, FINAL_VIDEO_LAYER_ID } = fv;
  assert.equal(typeof openFinalVideo, "function");
  assert.equal(typeof closeFinalVideo, "function");
  assert.equal(FINAL_VIDEO_LAYER_ID, "my-stage-final-video");
  assert.equal(await openFinalVideo({ projectId: "p1", episodeId: "chapter-001" }), false);
  assert.equal(closeFinalVideo(), false);
  assert.match(FV_CODE, /from "\.\/overlay\.js"/);
  assert.match(FV_CODE, /maximized: true/);
  assert.match(FV_CODE, /from "\.\.\/bridge-action\.js"/);
  assert.match(FV_CODE, /bridgeFetch\(`\$\{BRIDGE_URL\}\/comfy\/bridge\/final-video\?\$\{query\}`, \{ signal \}\)/);
  assert.equal((FV_CODE.match(/postActionAwaitable\("final-video-open", requestId, projectId, episodeId\)/g) || []).length, 1);
  assert.match(FV_CODE, /projectId, episodeId, requestId/); // 取件带身份+对号
  assert.doesNotMatch(FV_CODE, /localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(FV_CODE, /setInterval\(/);
  assert.doesNotMatch(FV_CODE, /window\.open\(|openPath/); // 不唤外部播放器
});

test("R8 关层释放片源: 暂停、去掉 src、重新加载；暂停失败仍卸载", () => {
  const { releasePlayerVideo } = fv;
  assert.equal(typeof releasePlayerVideo, "function");
  assert.equal(releasePlayerVideo({ querySelector: () => null }), false);

  for (const pauseThrows of [false, true]) {
    const calls = [];
    const video = {
      pause() {
        calls.push("pause");
        if (pauseThrows) throw new Error("pause failed");
      },
      removeAttribute(attribute) { calls.push(`removeAttribute:${attribute}`); },
      load() { calls.push("load"); },
    };
    const container = {
      querySelector(selector) {
        return selector === '[data-live="fv-video"]' ? video : null;
      },
    };
    assert.equal(releasePlayerVideo(container), true);
    assert.deepEqual(calls, ["pause", "removeAttribute:src", "load"]);
  }
});

test("R8 关层先作废等待，再释放片源，最后拆播放器容器", () => {
  const onClose = FV_CODE.slice(FV_CODE.indexOf("onClose: () => {"), FV_CODE.indexOf("root.innerHTML = html"));
  const invalidate = onClose.indexOf("runSeq += 1");
  const release = onClose.indexOf("releasePlayerVideo(root)");
  const remove = onClose.indexOf("root.remove()");
  assert.ok(invalidate >= 0 && release > invalidate && remove > release,
    "onClose must invalidate the request and release the video before removing the player");
});

test("R8 关层释放片源出错也拆播放器容器(try/finally 兜底)", () => {
  const onClose = FV_CODE.slice(FV_CODE.indexOf("onClose: () => {"), FV_CODE.indexOf("root.innerHTML = html"));
  const order = ["try {", "releasePlayerVideo(root)", "} finally {", "root.remove()", "root = null"]
    .map((mark) => onClose.indexOf(mark));
  assert.ok(order.every((index) => index >= 0) && order.every((index, i) => i === 0 || index > order[i - 1]),
    "onClose must release the video inside try and remove the player in finally");
});

test("R8 stage-node 入口契约: 「打开预看成片」改本地动作(DOM 钮+右键菜单双入口),不再 postAction 过桥", () => {
  assert.match(STAGE_NODE_SRC, /import \{ openFinalVideo \} from "\.\/stage-ui\/final-video\.js"/);
  const wire = STAGE_NODE_SRC.slice(
    STAGE_NODE_SRC.indexOf("function wireActions("), STAGE_NODE_SRC.indexOf("// ── 第四期 P5a"));
  assert.match(wire, /kind0 === "open-final-video"/);
  assert.match(wire, /openFinalVideoFor\(node\)/);
  const menu = STAGE_NODE_SRC.slice(
    STAGE_NODE_SRC.indexOf("getExtraMenuOptions"),
    STAGE_NODE_SRC.indexOf("onNodeCreated"),
  );
  assert.match(menu, /action\.kind === "open-final-video"/);
  assert.match(menu, /openFinalVideoFor\(this\)/);
  // 载荷动作 kind 不改(模板/装配零改):stage-node 代码面(剥注释)里不出现桥 kind
  // final-video-open——该 kind 只由 final-video.js 发,节点包只做本地分派
  assert.equal((stripComments(STAGE_NODE_SRC).match(/final-video-open/g) || []).length, 0);
  assert.match(stripComments(FV_SRC), /final-video-open/);
});
