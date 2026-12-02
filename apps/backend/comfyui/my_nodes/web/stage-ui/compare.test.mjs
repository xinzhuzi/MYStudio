// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 画布内对比浮层契约钉(stage-ui/compare,1201 第三期 T2;R6/U-P7①)。
 * 跑法:node --test apps/backend/comfyui/my_nodes/web/stage-ui/compare.test.mjs
 * (后缀必须是 .mjs:引擎前端会把扩展目录下的 .js 当插件脚本加载,测试件一被
 * 加载就报错;同目录惯例见 web/*.test.mjs)
 *
 * 钉面:对比配对纯函数(两帧=关键帧前两帧;上一版=当前版+最新非当前版)、
 * HTML 结构(图片叠图滑帘/视频双 video 并排/不可用可读面)、滑帘裁切换算、
 * 源码契约(统一壳承载/零浏览器持久化/不 import 节点对比件本体)。
 * 滑帘拖动与双视频同步播放的真 DOM 行为=真机点验项(另由验收员量)。
 *
 * 双 runner 适配(detail.test.mjs 头注同口径)。
 */
const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const compare = await import("./compare.js");
const COMPARE_SRC = readFileSync(path.resolve(HERE, "./compare.js"), "utf8");

const SHOT = {
  id: "sb-c1-001",
  imageUrl: "/my_daoyan/chapter_image?project=p1&rel=cur.png",
  videoUrl: "/my_daoyan/chapter_image?project=p1&rel=cur.mp4",
  keyframeUrls: ["/k1.png", "/k2.png", "/k3.png"],
  videoVersions: [
    { id: "v3", createdAt: 300, url: "/v3.mp4", current: true },
    { id: "v2", createdAt: 200, url: "/v2.mp4", current: false },
    { id: "v1", createdAt: 100, url: "/v1.mp4", current: false },
  ],
};

test("T2 resolveComparePair: 两帧=关键帧前两帧;上一版=当前版+最新一条非当前版;缺数据=可读原因不静默", () => {
  const { resolveComparePair } = compare;
  assert.equal(typeof resolveComparePair, "function");
  assert.deepEqual(resolveComparePair("frames", SHOT), { ok: true, mode: "frames",
    a: { label: "第 1 帧", url: "/k1.png" }, b: { label: "第 2 帧", url: "/k2.png" } });
  assert.deepEqual(resolveComparePair("video", SHOT), { ok: true, mode: "video",
    a: { label: "当前版", url: SHOT.videoUrl }, b: { label: "上一版", url: "/v2.mp4" } });
  // 只有一帧关键帧
  const one = resolveComparePair("frames", { ...SHOT, keyframeUrls: ["/k1.png"] });
  assert.equal(one.ok, false);
  assert.match(one.reason, /只有 1 帧/);
  // 关键帧缺席
  const noFrames = resolveComparePair("frames", { ...SHOT, keyframeUrls: [] });
  assert.equal(noFrames.ok, false);
  assert.match(noFrames.reason, /关键帧/);
  // 无上一版(只有当前版)
  const none = resolveComparePair("video", { ...SHOT,
    videoVersions: [{ id: "v1", createdAt: 1, url: "/v1.mp4", current: true }] });
  assert.equal(none.ok, false);
  assert.match(none.reason, /上一版/);
  // 当前版缺视频 URL(图期镜)
  const noCurrent = resolveComparePair("video", { ...SHOT, videoUrl: "" });
  assert.equal(noCurrent.ok, false);
  assert.match(noCurrent.reason, /视频/);
  // 候选乱序:按 createdAt 降序取最新非当前版(与 App 面 shot-compare-dialogs 同口径)
  const unsorted = resolveComparePair("video", { ...SHOT, videoVersions: [
    { id: "v1", createdAt: 100, url: "/v1.mp4", current: false },
    { id: "v3", createdAt: 300, url: "/v3.mp4", current: true },
    { id: "v2b", createdAt: 250, url: "/v2b.mp4", current: false },
  ] });
  assert.equal(unsorted.ok, true);
  assert.equal(unsorted.b.url, "/v2b.mp4");
  // 缺 createdAt=排尾;未知模式/空镜=不可用
  assert.equal(resolveComparePair("nope", SHOT).ok, false);
  assert.equal(resolveComparePair("frames", null).ok, false);
  // 纯函数:不改入参
  const frozen = JSON.parse(JSON.stringify(SHOT));
  resolveComparePair("video", frozen);
  assert.deepEqual(frozen, SHOT);
});

test("T2 compareHTML: 图片=叠图滑帘(clip-path)+拖杆+帧标签;视频=双 video 并排+同步钮(不自动播);不可用=可读面", () => {
  const { compareHTML, resolveComparePair } = compare;
  assert.equal(typeof compareHTML, "function");
  const frames = compareHTML(resolveComparePair("frames", SHOT));
  assert.match(frames, /class="cp-stage cp-stage--image"/);
  assert.equal((frames.match(/<img /g) || []).length, 2);
  assert.match(frames, /data-live="cp-b"/);
  assert.match(frames, /type="range" data-live="cp-ratio"/);
  assert.match(frames, /第 1 帧/);
  assert.match(frames, /第 2 帧/);
  const video = compareHTML(resolveComparePair("video", SHOT));
  assert.match(video, /class="cp-stage cp-stage--video"/);
  assert.equal((video.match(/<video /g) || []).length, 2);
  assert.match(video, /<video[^>]*data-live="cp-video-a"[^>]*controls/);
  assert.match(video, /<video[^>]*data-live="cp-video-b"[^>]*controls/);
  assert.match(video, /data-act="cp-sync"/);
  assert.doesNotMatch(video, /autoplay/); // 用户点了才播
  // 不可用=可读说明面(不摆空对比框)
  const miss = compareHTML({ ok: false, reason: "本镜只有 1 帧关键帧" });
  assert.match(miss, /class="cp-unavailable"/);
  assert.match(miss, /只有 1 帧/);
  assert.doesNotMatch(miss, /<video|<img/);
  // URL 进属性前转义(引号/尖括号不破属性)
  const evil = compareHTML({ ok: true, mode: "frames",
    a: { label: "A", url: '/x?a=1&b="<">' }, b: { label: "B", url: "/y" } });
  assert.doesNotMatch(evil, /b="<">/);
  assert.match(evil, /b=&quot;&lt;&quot;&gt;/);
});

test("T2 clipStyle: 回 clip-path 属性值(不带属性名——赋 style.clipPath 才合法);叠图只露分界线右侧(左=A 右=B);比例钳 0..1", () => {
  const { clipStyle } = compare;
  assert.equal(typeof clipStyle, "function");
  // inset(上 右 下 左):叠图裁掉左侧 ratio 比例
  assert.equal(clipStyle(0), "inset(0 0 0 0.0%)");     // 把手在最左=B 全露
  assert.equal(clipStyle(1), "inset(0 0 0 100.0%)");   // 把手在最右=B 全遮
  assert.equal(clipStyle(0.5), "inset(0 0 0 50.0%)");
  assert.equal(clipStyle(1.7), clipStyle(1));
  assert.equal(clipStyle(-3), clipStyle(0));
  assert.equal(clipStyle("0.25"), "inset(0 0 0 25.0%)");
  assert.equal(clipStyle("坏值"), clipStyle(0.5)); // 非数=居中
  // 不带属性名(带名的整条声明赋 style.clipPath 会被浏览器丢弃)
  assert.doesNotMatch(clipStyle(0.3), /^clip-path:/);
  // HTML 面拼出完整内联声明
  assert.match(compare.compareHTML({ ok: true, mode: "frames",
    a: { label: "A", url: "/a" }, b: { label: "B", url: "/b" } }), /style="clip-path:inset\(0 0 0 50\.0%\)"/);
});

test("T2 open/close 契约: 统一壳承载、同层 id 原位更新;无 DOM 环境=false;零浏览器持久化、零定时器、不 import 节点对比件", () => {
  const { openCompare, closeCompare, COMPARE_LAYER_ID } = compare;
  assert.equal(typeof openCompare, "function");
  assert.equal(typeof closeCompare, "function");
  assert.equal(COMPARE_LAYER_ID, "my-stage-compare");
  // node 无 document:不浮层、不抛
  assert.equal(openCompare({ mode: "frames", shot: SHOT }), false);
  assert.equal(closeCompare(), false);
  // 源码契约(代码面=剥掉注释后再断言:头注里点名节点对比件是说明,不是引用)
  const CODE = COMPARE_SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(CODE, /from "\.\/overlay\.js"/);
  assert.match(COMPARE_SRC, /id: COMPARE_LAYER_ID/);
  assert.match(CODE, /maximized: true/);
  assert.match(CODE, /flush: true/);
  assert.doesNotMatch(CODE, /localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(CODE, /setInterval\(/);
  assert.doesNotMatch(CODE, /autoplay/);
  // U-P7①:不 import 引擎节点对比件本体(不造 A-B 引用落 temp,零引擎写入)
  assert.doesNotMatch(CODE, /my-image-ab-compare|my-video-ab-compare|addDOMWidget|abCompare/i);
  // 滑帘只改 clip-path(不重建层、不换 src)
  assert.match(CODE, /style\.clipPath = clipStyle\(/);
});
