// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 量高同步栈契约钉(1130 冒烟根修 A;任务 11-29-smoke-second-canvas-coldstart-timeout
 * 真源 research/observed-runs-1129.md §7.5.2/§7.5.3/§7.10):
 * run-3 实测图装载同步链 measureNatural ← renderDomBody ← onConfigure ←
 * LGraph.configure 上的一次强制同步布局(探针 offsetHeight)31-35s、97.5% self
 * time——本件钉三条根修契约:
 * - A-a 量高不在 configure/装载同步栈(renderDomBody 同步前缀零量高,只在
 *   rAF 回调内,且量(naturalH 写)先于 syncSize 读);
 * - A-c 超限正文(assets 全量胶囊,innerHTML ≈2MB/34,230 个)建探针前早退
 *   回退高度——同时治装载栈与交互栈(refreshBodyScroll 同函数);
 * - 调用点白名单:measureNatural 全文件恰两处调用,新同步调用点进不来。
 * 评审剥离项(1130):A-b「弃探针改量 live .ms-body」不做——与代码内两条实测
 * 注释冲突(视口外 widget display:none→live 量高恒 0;clone 继承拉伸态两态
 * 漂移 0/1080),探针保留给阈值内节点。
 * 跑法:node --test apps/backend/comfyui/my_nodes/web/stage-ui/measure-sync.test.mjs
 * (stage-node.js 顶层 import /scripts/app.js 不可直跑,走源码串断言——
 * detail.test.mjs D4/D5 同款口径;fnBody 花括号截取同款。)
 */
const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.resolve(HERE, "../stage-node.js"), "utf8");

// 按花括号配对截出函数体(detail.test.mjs 同款思路,补一处:先跳过参数表再
// 取体的开花括号——measureNatural(node, el, { fitToNode = false } = {}) 的
// 签名自带解构花括号,直接 indexOf("{") 会把体截停在参数表里;
// 返回文本与全文件起止位,供调用点白名单做位置判定)
function fnSpan(name) {
  const start = SRC.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} 在案`);
  const paramsOpen = SRC.indexOf("(", start);
  let parens = 0;
  let bodyOpen = -1;
  for (let i = paramsOpen; i < SRC.length; i += 1) {
    if (SRC[i] === "(") parens += 1;
    else if (SRC[i] === ")" && (parens -= 1) === 0) { bodyOpen = SRC.indexOf("{", i); break; }
  }
  assert.ok(bodyOpen > 0, `${name} 函数体开花括号在案`);
  let depth = 0;
  for (let i = bodyOpen; i < SRC.length; i += 1) {
    if (SRC[i] === "{") depth += 1;
    else if (SRC[i] === "}" && (depth -= 1) === 0) {
      return { text: SRC.slice(start, i + 1), start, end: i + 1 };
    }
  }
  throw new Error(`${name} 函数体未闭合`);
}
const fnBody = (name) => fnSpan(name).text;

// ── 契约一(A-a):量高不在 configure/装载同步栈 ────────────────────────
test("A-a 量高出栈:renderDomBody 同步前缀零 measureNatural,量高只在 rAF 回调内且先量后 syncSize", () => {
  const body = fnBody("renderDomBody");
  const rafAt = body.indexOf("requestAnimationFrame(");
  assert.ok(rafAt >= 0, "renderDomBody 有 rAF 调度标记(量高出同步栈)");
  const syncPrefix = body.slice(0, rafAt);
  assert.doesNotMatch(syncPrefix, /measureNatural\(/,
    "同步前缀不得量高(旧形 naturalH = max(80, measureNatural(…)) 即 31s 卡死点,run-3 §7.5.2)");
  const deferred = body.slice(rafAt);
  const measureAt = deferred.indexOf("measureNatural(");
  assert.ok(measureAt >= 0, "rAF 回调内量高在案");
  assert.ok(deferred.indexOf("syncSize(node)") > measureAt,
    "次序钉:量(naturalH 写)先于 syncSize 读 naturalH");
  // detail.test.mjs 既有钉面不回退:naturalH 写与 syncSize 调用仍在 renderDomBody 内
  assert.match(body, /state\.naturalH = /);
  assert.match(body, /syncSize\(node\)/);
});

// ── 契约二(A-a 必办点一):调度帧空窗防塌——首挂载先垫回退高度 ──────────
test("A-a 必办点一:getHeight 逐帧同步消费 naturalH,调度前按序列化尺寸垫高(仅 80 地板时),热补丁重渲保留旧值不闪", () => {
  const body = fnBody("renderDomBody");
  const rafAt = body.indexOf("requestAnimationFrame(");
  const prefix = body.slice(0, rafAt);
  assert.match(prefix, /if \(state\.naturalH <= 80\) \{/,
    "垫高以 naturalH 仍处 80 地板为门(首挂载);热补丁重渲旧值保留");
  assert.match(prefix, /state\.naturalH = Math\.max\(80, Math\.min\(SIZE\.hardMax/,
    "回退高度按序列化尺寸(hardMax 帽)估,不塌底");
});

// ── 契约三(A-a 必办点二):合并/取消——装载期多次重渲不叠加后台量高 ──────
test("A-a 必办点二:待跑帧合并——新调度前取消上一帧(onNodeCreated+onConfigure+markdown 重渲不叠加量高)", () => {
  const body = fnBody("renderDomBody");
  assert.match(body, /cancelAnimationFrame\(state\.measureFrame\)/);
  assert.match(body, /state\.measureFrame = requestAnimationFrame\(/);
  assert.match(body, /state\.measureFrame = 0;/);
});

// ── 契约四(A-c):超限正文不进探针——建探针前早退回退高度 ────────────────
test("A-c 超限早退:measureNatural 建探针前按 el.innerHTML 长度阈值早退,回退高度+滚动态照写", () => {
  assert.match(SRC, /const STAGE_MEASURE_HTML_LIMIT = \d+;/, "阈值常量在案");
  const span = fnSpan("measureNatural");
  const limitAt = span.text.indexOf("STAGE_MEASURE_HTML_LIMIT");
  const probeAt = span.text.indexOf('document.createElement("div")');
  assert.ok(limitAt >= 0 && probeAt > limitAt,
    "阈值判定在探针创建之前(innerHTML 整份拷贝+强制布局都不发生)");
  const early = span.text.slice(0, probeAt);
  assert.match(early, /innerHTML/, "以正文规模(el.innerHTML 长度)为判据");
  assert.match(early, /return /, "早退分支直接回退高度");
  assert.match(early, /ms-scroll/, "超限正文滚动交互照开(外观与量出超高被帽一致)");
  assert.match(early, /maxHeight/, "正文滚动区按帽截断");
});

// ── 契约五:调用点白名单——全文件 measureNatural 调用点仅两处 ────────────
test("调用点白名单:measureNatural 恰两处调用(renderDomBody/refreshBodyScroll),交互路径仍走同函数吃 A-c 早退", () => {
  const zones = [fnSpan("renderDomBody"), fnSpan("refreshBodyScroll")];
  let calls = 0;
  for (const m of SRC.matchAll(/measureNatural\(/g)) {
    if (SRC.slice(Math.max(0, m.index - 9), m.index) === "function ") continue; // 定义处非调用
    calls += 1;
    assert.ok(zones.some((z) => m.index >= z.start && m.index < z.end),
      `measureNatural 调用点(${m.index})不在白名单函数体内`);
  }
  assert.equal(calls, 2, "恰两处调用;新同步调用点进不来");
  assert.match(fnBody("refreshBodyScroll"), /measureNatural\(node, el, \{ fitToNode: true \}\)/,
    "交互重排(技能胶囊/组稿器)仍经 measureNatural——A-c 早退同治这条 35s 交互卡死路");
});
