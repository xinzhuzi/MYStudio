// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

/**
 * open-workflow 默认视口修法测试(1213,第五期 P1「默认打开时节点被 ComfyUI 界面压住」
 * 真机没收口的那一项)。
 * 跑法:node --test apps/backend/comfyui/my_nodes/web/open-workflow-default-view.test.mjs
 * (后缀必须是 .test.mjs:引擎前端会把扩展目录下的 .js 当插件脚本加载,测试件一被加载就报错;
 * 同目录惯例见 web/*.test.mjs)
 *
 * 双 runner 适配(同 open-workflow-decision.test.mjs 头注口径):VT 全量(apps/ 根)按 vitest
 * 默认测试 glob 也会拾取本文件,而 node:test 注册的用例不被 vitest 认领 →「No test suite
 * found」套件红;按 runner 取注册 API,两门禁锁同一份断言。
 *
 * 毛病(1212 真机时间线坐实,第五期 research/real-machine-acceptance-1211.md §4.1):ComfyUI
 * 前端 1.59.15 每次装载,开头给当前页签的视口拍快照(ChangeTracker.deactivate → store),
 * 收尾写回(resetAndRestoreTracker → reset → restore)——页签自己记的位置优先于图里的
 * extra.ds。进画布那一刻页签里记的是空白画布的 100%/原点,模板自带的视口(分镜工作流.json
 * 的 extra.ds)中段写上去、收尾被盖掉,画布按 100% 打开。
 * 修法:本文档头一回装载阶段图之前,先把画布摆到图自带的视口,快照拍到的就是模板
 * 视口。只管头一回,之后用户摆过的视口照旧保留(装载本身就会保留);头一回走了不装载
 * 的短路(主线签有未保存修改 / 同章不重开)同样算用过,头一回在装载之前抛了错不算用过。
 *
 * 被测对象 = open-workflow.js 真源(剥 import/export 后 vm 直跑;判定与绑定的纯函数用真件,
 * 提示与收据全桩)。假 ComfyUI 只照搬与视口有关的三步可见次序。断言面 = loadGraphData 被
 * 调用那一刻画布的位置(本修法唯一管得到的东西)+ 照三步次序推出来的收尾位置。
 * 假件里「切到别的页签时上一张页签拍快照」是一个保守模型(装机 1.59.15 的快照点只在
 * 装载开头;更早的前端在切签时也拍)——A7 关于「上一张页签不被污染」的那句断言靠的是
 * 这个模型,A7 真正咬得住顺序的是「openWorkflow 被调用的那一刻画布还没摆」那句。
 *
 * A 组(修法主件,改前红):A1 本机现状(页签草稿停在 100%/原点)  A2 别的机器草稿冻在旧模板值
 *   A3 库条目形态(摆在装进去的那份图自带的视口)  A4 字符串名装回本签·路径异  A5 同前·路径同
 *   A6 没有活跃签、走字符串名兜底  A7 摆在 openWorkflow 之后(上一张页签不被污染)
 *   A8 头一回在装载之前抛了错不算用过,重发那一次照摆
 * B 组(不动面,改前改后都绿——锁范围):B1 之后用户摆过的视口保留  B2 头一回没装载就算用过
 *   B3 非阶段图不摆  B4 图自带的视口无效或缩放越界不摆  B5 活跃签不是我们的签、走字符串名兜底时不摆
 *   B6 排队前的新鲜度闸不摆  B7 非阶段图先打开不消耗头一回  B8 头一回走了同章不重开的短路也算用过
 */

const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import {
  resolveOpenWorkflowDecision,
  resolveEntryBinding,
  extractContentAnchor,
} from "./open-workflow-decision.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(path.join(HERE, "open-workflow.js"), "utf8");

const NAME = "分镜工作流.json";
const LIBRARY_PATH = `workflows/${NAME}`;
const TEMPLATE_VIEW = { scale: 0.273, offset: [840, 800] }; // 分镜工作流.json 现值(4e0646b0c)
const OLD_TEMPLATE_VIEW = { scale: 0.273, offset: [19, 207] }; // 1210 14:03 之前的模板值
const BLANK_VIEW = { scale: 1, offset: [0, 0] }; // 空白画布
const USER_VIEW = { scale: 0.8, offset: [-300, -120] }; // 用户自己摆的视口

/** 阶段图(含漫影环节节点,带章戳与图自带视口)。 */
function stageGraph(view = TEMPLATE_VIEW, episode = "chapter-001") {
  return {
    extra: { ds: view },
    nodes: [{ type: "MyStage", properties: { myOriginEpisodeId: episode, myStage: { key: "script" } } }],
  };
}

/** 非阶段图(单镜视频那类),可以带图自带视口。 */
function plainGraph(view) {
  return { extra: { ds: view }, nodes: [{ type: "KSampler", properties: { seed: 1 } }] };
}

/** 页签条目(开着的签与索引里的库条目同一个形状)。 */
function tab(fields) {
  return { path: "", isTemporary: false, isLoaded: false, isModified: false, activeState: null, async load() {}, ...fields };
}

const viewOf = (ds) => ({ scale: ds.scale, offset: [...ds.offset] });

/**
 * 假 ComfyUI:画布 + 页签服务 + 装载。装载照搬上游与视口有关的三步(见头注)。
 * @param view   画布此刻的位置(进文档时 = 页签草稿里恢复出来的那个)
 * @param tabs   开着的签
 * @param active 活跃签
 * @param index  索引里有、没开着的条目(上游 loadWorkflows 的索引)
 */
function makeComfy({ view = BLANK_VIEW, tabs = [], active = null, index = [] } = {}) {
  const canvas = { ds: { scale: view.scale, offset: [...view.offset] }, dirtyCalls: 0, setDirty() { canvas.dirtyCalls += 1; } };
  const loads = []; // 每次 loadGraphData:调用那一刻画布的位置、装进哪张签、收尾位置
  const opens = []; // 每次 svc.openWorkflow:调用那一刻画布的位置
  const store = (wf) => { wf.changeTracker = { ...(wf.changeTracker || {}), ds: viewOf(canvas.ds) }; };
  const known = [...tabs, ...index];
  const svc = {
    openWorkflows: tabs,
    activeWorkflow: active,
    async loadWorkflows() {},
    getWorkflowByPath(p) { return known.find((wf) => wf.path === p) || null; },
    isActive(wf) { return svc.activeWorkflow === wf; },
    async openWorkflow(entry) {
      opens.push({ path: entry.path, view: viewOf(canvas.ds) });
      if (svc.activeWorkflow && svc.activeWorkflow !== entry) store(svc.activeWorkflow);
      if (!tabs.includes(entry)) tabs.push(entry);
      svc.activeWorkflow = entry;
    },
    async closeWorkflow(wf) {
      const i = tabs.indexOf(wf);
      if (i >= 0) tabs.splice(i, 1);
      if (svc.activeWorkflow === wf) svc.activeWorkflow = tabs[0] ?? null;
    },
  };
  const app = {
    canvas,
    extensionManager: { workflow: svc },
    async loadGraphData(graph, clean, restoreView, wf) {
      const viewAtLoad = viewOf(canvas.ds);
      let target = wf && typeof wf === "object" ? wf : null;
      if (!target) {
        // 字符串名:上游另起一张临时签
        if (svc.activeWorkflow) store(svc.activeWorkflow);
        target = tab({ path: `workflows/${String(wf)}`, isTemporary: true });
        tabs.push(target);
        svc.activeWorkflow = target;
      }
      store(target); // ① 开头:当前页签拍快照
      const own = graph?.extra?.ds; // ② 中段:按图自带的 extra.ds 摆相机
      if (restoreView && own && Number.isFinite(own.scale) && Array.isArray(own.offset)) {
        canvas.ds.scale = own.scale;
        canvas.ds.offset = [...own.offset];
      }
      canvas.ds.scale = target.changeTracker.ds.scale; // ③ 收尾:把①记下的写回
      canvas.ds.offset = [...target.changeTracker.ds.offset];
      target.activeState = graph;
      target.isLoaded = true;
      loads.push({ viewAtLoad, path: target.path, final: viewOf(canvas.ds) });
    },
  };
  return { app, svc, canvas, loads, opens };
}

/** 剥 ES import 与 export 行(sidebar_shots_panel.test.mjs 同款),放进一个新文档(vm 上下文)直跑真源。 */
function loadDocument(comfy) {
  const lines = [];
  for (const line of SOURCE.split("\n")) {
    if (/^\s*import\s.+from\s+"[^"]+";\s*$/.test(line)) continue;
    lines.push(line
      .replace(/^\s*export\s+\{[^}]*\};?\s*$/, "")
      .replace(/^export\s+(async\s+)?function\b/, "$1function"));
  }
  const document = {
    app: comfy.app,
    console: { log() {}, warn() {}, error() {} },
    setTimeout() { return 0; },
    clearTimeout() {},
    myToast() {},
    emitOpenReceipt() {},
    resolveOpenWorkflowDecision,
    resolveEntryBinding,
    extractContentAnchor,
  };
  document.window = document;
  vm.createContext(document);
  vm.runInContext(lines.join("\n"), document, { filename: "open-workflow.js" });
  assert.strictEqual(typeof document.__myOpenWorkflow, "function", "真源装进文档后 window.__myOpenWorkflow 应可用");
  return document;
}

const open = (document, graph, name = NAME) => document.__myOpenWorkflow({ name, graph });

/** 打开收据(ok + mode 两个字段)。真源在 vm 里造的对象原型与本件不同,取字段重建再比。 */
const receiptOf = (result) => ({ ok: result?.ok, mode: result?.mode });

// ── A. 修法主件 ──────────────────────────────────────────────────────

test("A1 本机现状:页签草稿停在 100%/原点,进画布头一回打开阶段图 → 装载前画布已摆到模板视口,收尾留在模板视口", async () => {
  // 1212 真机形态:活跃签 = 临时条目 workflows/分镜工作流.json,草稿里的图自带 100%/原点
  const stale = tab({ path: LIBRARY_PATH, isTemporary: true, isLoaded: true, activeState: stageGraph(BLANK_VIEW) });
  const comfy = makeComfy({ view: BLANK_VIEW, tabs: [stale], active: stale });
  const document = loadDocument(comfy);

  const result = await open(document, stageGraph());

  assert.deepEqual(receiptOf(result), { ok: true, mode: "named-temp-refreshed" }); // 与 1212 真机收据同款
  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, TEMPLATE_VIEW, "装载被调用的那一刻,画布应当在模板视口");
  assert.deepEqual(viewOf(comfy.canvas.ds), TEMPLATE_VIEW, "收尾位置 = 模板视口");
  assert.deepEqual(stale.changeTracker.ds, TEMPLATE_VIEW, "页签记下的位置 = 模板视口(下次装载写回的也是它)");
  assert.ok(comfy.canvas.dirtyCalls >= 1, "摆过之后要标脏重画");
});

test("A2 别的机器:页签草稿冻在旧模板值 0.273/[19, 207],头一回打开照样摆到现行模板视口", async () => {
  const stale = tab({ path: LIBRARY_PATH, isTemporary: true, isLoaded: true, activeState: stageGraph(OLD_TEMPLATE_VIEW) });
  const comfy = makeComfy({ view: OLD_TEMPLATE_VIEW, tabs: [stale], active: stale });
  const document = loadDocument(comfy);

  await open(document, stageGraph());

  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, TEMPLATE_VIEW);
  assert.deepEqual(viewOf(comfy.canvas.ds), TEMPLATE_VIEW);
});

test("A3 库条目形态(非临时签):摆在装进去的那份图自带的视口上", async () => {
  // 库条目装的是 entry.activeState(不是宿主送来的图):两份图自带视口不同时,以装进去的为准
  const entry = tab({ path: LIBRARY_PATH, isLoaded: true, activeState: stageGraph(TEMPLATE_VIEW) });
  const comfy = makeComfy({ view: BLANK_VIEW, tabs: [entry], active: entry });
  const document = loadDocument(comfy);

  const result = await open(document, stageGraph(OLD_TEMPLATE_VIEW));

  assert.deepEqual(receiptOf(result), { ok: true, mode: "library-bound" });
  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, TEMPLATE_VIEW);
  assert.deepEqual(viewOf(comfy.canvas.ds), TEMPLATE_VIEW);
});

test("A4 字符串名装回本签·路径异(章翻转:活跃签是上一章的带号复本,库里没条目):头一回也摆", async () => {
  const previous = tab({ path: "workflows/分镜工作流 (1).json", isTemporary: true, isLoaded: true, activeState: stageGraph(OLD_TEMPLATE_VIEW, "chapter-002") });
  const comfy = makeComfy({ view: BLANK_VIEW, tabs: [previous], active: previous });
  const document = loadDocument(comfy);

  const result = await open(document, stageGraph());

  assert.deepEqual(receiptOf(result), { ok: true, mode: "named-active-refreshed" });
  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, TEMPLATE_VIEW);
  assert.deepEqual(viewOf(comfy.canvas.ds), TEMPLATE_VIEW);
});

test("A5 字符串名装回本签·路径同、内容锚不符(签里停在旧章):头一回也摆", async () => {
  // 开着的签走这个路径,但索引里查不到(getWorkflowByPath 落空)
  const previous = tab({ path: LIBRARY_PATH, isTemporary: true, isLoaded: true, activeState: stageGraph(OLD_TEMPLATE_VIEW, "chapter-002") });
  const comfy = makeComfy({ view: BLANK_VIEW, tabs: [previous], active: previous });
  comfy.svc.getWorkflowByPath = () => null;
  const document = loadDocument(comfy);

  const result = await open(document, stageGraph());

  assert.deepEqual(receiptOf(result), { ok: true, mode: "named-active-content-refreshed" });
  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, TEMPLATE_VIEW);
  assert.deepEqual(viewOf(comfy.canvas.ds), TEMPLATE_VIEW);
});

test("A6 没有活跃签、走字符串名兜底:头一回摆(没有哪张页签的快照会被污染)", async () => {
  const comfy = makeComfy({ view: BLANK_VIEW, tabs: [], active: null });
  const document = loadDocument(comfy);

  const result = await open(document, stageGraph());

  assert.deepEqual(receiptOf(result), { ok: true, mode: "named-temp" });
  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, TEMPLATE_VIEW);
  assert.deepEqual(viewOf(comfy.canvas.ds), TEMPLATE_VIEW);
});

test("A7 摆在 svc.openWorkflow 之后:上一张页签记下的位置还是它自己的,没被摆过的画布污染", async () => {
  // 文档一开始活跃的是别人的签(用户那张签的视图 = USER_VIEW),阶段图的条目在索引里、没开着
  const entry = tab({ path: LIBRARY_PATH, isTemporary: true, isLoaded: true, activeState: stageGraph(BLANK_VIEW) });
  const other = tab({ path: "workflows/其他.json", isTemporary: true, isLoaded: true, activeState: plainGraph(BLANK_VIEW) });
  const comfy = makeComfy({ view: USER_VIEW, tabs: [other], active: other, index: [entry] });
  const document = loadDocument(comfy);

  await open(document, stageGraph());

  assert.strictEqual(comfy.opens.length, 1);
  assert.deepEqual(comfy.opens[0].view, USER_VIEW, "openWorkflow 被调用的那一刻画布还没摆(它先给上一张页签拍快照)");
  assert.deepEqual(other.changeTracker.ds, USER_VIEW, "上一张页签记下的位置 = 它自己的视图");
  assert.deepEqual(comfy.loads[0].viewAtLoad, TEMPLATE_VIEW);
  assert.deepEqual(viewOf(comfy.canvas.ds), TEMPLATE_VIEW);
});

test("A8 头一回打开在装载之前就抛了错(宿主会吞掉异常、5 秒后重发):不算用过,重发那一次照摆", async () => {
  const stale = tab({ path: LIBRARY_PATH, isTemporary: true, isLoaded: true, activeState: stageGraph(BLANK_VIEW) });
  const comfy = makeComfy({ view: BLANK_VIEW, tabs: [stale], active: stale });
  const realOpen = comfy.svc.openWorkflow;
  comfy.svc.openWorkflow = async () => { throw new Error("装载之前就抛了"); };
  const document = loadDocument(comfy);

  await assert.rejects(open(document, stageGraph()), /装载之前就抛了/);
  assert.strictEqual(comfy.loads.length, 0, "没走到装载");
  assert.deepEqual(viewOf(comfy.canvas.ds), BLANK_VIEW, "没装载,画布没动");

  comfy.svc.openWorkflow = realOpen; // 宿主重发
  const result = await open(document, stageGraph());

  assert.deepEqual(receiptOf(result), { ok: true, mode: "named-temp-refreshed" });
  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, TEMPLATE_VIEW, "重发这一次是头一回装载,要摆");
  assert.deepEqual(viewOf(comfy.canvas.ds), TEMPLATE_VIEW);
});

// ── B. 不动面(锁范围) ────────────────────────────────────────────────

test("B1 头一回之后用户摆过的视口保留:同文档再打开(切章/宿主重发)照旧装载,画布不动", async () => {
  const stale = tab({ path: LIBRARY_PATH, isTemporary: true, isLoaded: true, activeState: stageGraph(BLANK_VIEW) });
  const comfy = makeComfy({ view: BLANK_VIEW, tabs: [stale], active: stale });
  const document = loadDocument(comfy);
  await open(document, stageGraph());
  // 用户自己把画布摆到别的位置
  comfy.canvas.ds.scale = USER_VIEW.scale;
  comfy.canvas.ds.offset = [...USER_VIEW.offset];

  const result = await open(document, stageGraph(TEMPLATE_VIEW, "chapter-002"));

  assert.strictEqual(comfy.loads.length, 2, "第二次照旧装载");
  assert.deepEqual(receiptOf(result), { ok: true, mode: "named-temp-refreshed" });
  assert.deepEqual(comfy.loads[1].viewAtLoad, USER_VIEW, "装载被调用的那一刻,画布还是用户摆的位置");
  assert.deepEqual(viewOf(comfy.canvas.ds), USER_VIEW);
});

test("B2 头一回打开没装载(主线签有未保存修改,保留用户态)就算用过:之后画布哪怕是 100%/原点也不摆", async () => {
  // 之后的装载每 5 秒就来一次(宿主重发);用户按了重置视图得到 100%/原点,不该被摆回去
  const draft = tab({ path: LIBRARY_PATH, isTemporary: true, isLoaded: true, isModified: true, activeState: stageGraph(BLANK_VIEW) });
  const comfy = makeComfy({ view: BLANK_VIEW, tabs: [draft], active: draft });
  const document = loadDocument(comfy);

  const first = await open(document, stageGraph());
  assert.deepEqual(receiptOf(first), { ok: true, mode: "kept-modified" });
  assert.strictEqual(comfy.loads.length, 0, "保留用户态:不装载");
  assert.deepEqual(viewOf(comfy.canvas.ds), BLANK_VIEW, "不装载就不动画布");
  assert.strictEqual(comfy.canvas.dirtyCalls, 0);

  draft.isModified = false; // 用户存掉/撤回之后,下一次重发会装载
  await open(document, stageGraph());

  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, BLANK_VIEW, "头一回已经用过,不摆");
  assert.deepEqual(viewOf(comfy.canvas.ds), BLANK_VIEW);
});

test("B3 非阶段图不摆:别的库里工作流自带视口,打开时的画布位置照旧", async () => {
  const entry = tab({ path: "workflows/其他.json", isLoaded: true, activeState: plainGraph(TEMPLATE_VIEW) });
  const comfy = makeComfy({ view: BLANK_VIEW, tabs: [entry], active: entry });
  const document = loadDocument(comfy);

  const result = await open(document, plainGraph(TEMPLATE_VIEW), "其他.json");

  assert.deepEqual(receiptOf(result), { ok: true, mode: "library-bound" });
  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, BLANK_VIEW);
  assert.deepEqual(viewOf(comfy.canvas.ds), BLANK_VIEW);
  assert.strictEqual(comfy.canvas.dirtyCalls, 0);
});

test("B4 阶段图自带的视口无效(缺/缩放非正数/非数/平移不是两个数)或缩放越界(上游装载时钳在 0.1–10)就不摆,打开本身照常", async () => {
  const bad = [
    (g) => { delete g.extra; },
    (g) => { g.extra = null; },
    (g) => { g.extra.ds = undefined; },
    (g) => { g.extra.ds = { scale: 0, offset: [0, 0] }; },
    (g) => { g.extra.ds = { scale: -0.5, offset: [0, 0] }; },
    (g) => { g.extra.ds = { scale: Number.NaN, offset: [0, 0] }; },
    (g) => { g.extra.ds = { scale: "0.273", offset: [840, 800] }; },
    (g) => { g.extra.ds = { scale: 0.273, offset: [840] }; },
    (g) => { g.extra.ds = { scale: 0.273, offset: [840, "800"] }; },
    (g) => { g.extra.ds = { scale: 0.273, offset: null }; },
    (g) => { g.extra.ds = { scale: 0.273, offset: "840,800" }; },
    (g) => { g.extra.ds = { scale: 0.273 }; },
    (g) => { g.extra.ds = { scale: 0.02, offset: [840, 800] }; },
    (g) => { g.extra.ds = { scale: 20, offset: [840, 800] }; },
  ];
  for (const [i, breakIt] of bad.entries()) {
    const stale = tab({ path: LIBRARY_PATH, isTemporary: true, isLoaded: true, activeState: stageGraph(BLANK_VIEW) });
    const comfy = makeComfy({ view: BLANK_VIEW, tabs: [stale], active: stale });
    const document = loadDocument(comfy);
    const graph = stageGraph();
    breakIt(graph);

    const result = await open(document, graph);

    assert.deepEqual(receiptOf(result), { ok: true, mode: "named-temp-refreshed" }, `第 ${i + 1} 种:打开照常`);
    assert.strictEqual(comfy.loads.length, 1);
    assert.deepEqual(comfy.loads[0].viewAtLoad, BLANK_VIEW, `第 ${i + 1} 种(${JSON.stringify(graph?.extra?.ds)}):不摆`);
    assert.deepEqual(viewOf(comfy.canvas.ds), BLANK_VIEW, `第 ${i + 1} 种:收尾位置不变`);
  }
});

test("B5 活跃签不是我们的签、走字符串名兜底时不摆(这条路上没有 openWorkflow 先给上一张页签拍快照)", async () => {
  // 库里没条目 → 落到字符串名兜底;摆了的话,上一张页签在装载开头拍到的就是摆过的画布
  const other = tab({ path: "workflows/其他.json", isTemporary: true, isLoaded: true, activeState: plainGraph(BLANK_VIEW) });
  const comfy = makeComfy({ view: USER_VIEW, tabs: [other], active: other });
  const document = loadDocument(comfy);

  const result = await open(document, stageGraph());

  assert.deepEqual(receiptOf(result), { ok: true, mode: "named-temp" });
  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, USER_VIEW, "装载被调用的那一刻画布没动");
  assert.deepEqual(other.changeTracker.ds, USER_VIEW, "上一张页签记下的位置 = 它自己的视图");
  assert.deepEqual(viewOf(comfy.canvas.ds), USER_VIEW);
});

test("B6 排队前的新鲜度闸(干活途中的静默刷新)不摆:用户当前的视口保留", async () => {
  const entry = tab({
    path: LIBRARY_PATH, isLoaded: true, activeState: stageGraph(OLD_TEMPLATE_VIEW),
    async load() { this.activeState = stageGraph(TEMPLATE_VIEW, "chapter-002"); }, // 库文件变了
  });
  const comfy = makeComfy({ view: USER_VIEW, tabs: [entry], active: entry });
  const document = loadDocument(comfy);

  const refreshed = await document.queueFreshnessGate();

  assert.strictEqual(refreshed, true);
  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, USER_VIEW);
  assert.deepEqual(viewOf(comfy.canvas.ds), USER_VIEW);
});

test("B7 非阶段图先打开不消耗头一回:之后头一回装载阶段图照摆", async () => {
  const plainEntry = tab({ path: "workflows/其他.json", isLoaded: true, activeState: plainGraph(BLANK_VIEW) });
  const stageEntry = tab({ path: LIBRARY_PATH, isTemporary: true, isLoaded: true, activeState: stageGraph(BLANK_VIEW) });
  const comfy = makeComfy({ view: BLANK_VIEW, tabs: [plainEntry], active: plainEntry, index: [stageEntry] });
  const document = loadDocument(comfy);

  await open(document, plainGraph(BLANK_VIEW), "其他.json");
  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, BLANK_VIEW, "非阶段图不摆");

  await open(document, stageGraph());
  assert.strictEqual(comfy.loads.length, 2);
  assert.deepEqual(comfy.loads[1].viewAtLoad, TEMPLATE_VIEW, "阶段图的头一回装载,要摆");
  assert.deepEqual(viewOf(comfy.canvas.ds), TEMPLATE_VIEW);
});

test("B8 头一回打开走了「同章不重开」的短路(named-active,不装载)也算用过:之后切章装载不摆", async () => {
  // 开着的签与本次同路径、同章,索引里查不到 → 命名活跃短路,不装载
  const draft = tab({ path: LIBRARY_PATH, isTemporary: true, isLoaded: true, activeState: stageGraph(BLANK_VIEW, "chapter-001") });
  const comfy = makeComfy({ view: BLANK_VIEW, tabs: [draft], active: draft });
  comfy.svc.getWorkflowByPath = () => null;
  const document = loadDocument(comfy);

  const first = await open(document, stageGraph());
  assert.deepEqual(receiptOf(first), { ok: true, mode: "named-active" });
  assert.strictEqual(comfy.loads.length, 0, "不装载");
  assert.deepEqual(viewOf(comfy.canvas.ds), BLANK_VIEW, "不装载就不动画布");

  comfy.canvas.ds.scale = USER_VIEW.scale; // 用户自己摆
  comfy.canvas.ds.offset = [...USER_VIEW.offset];
  const second = await open(document, stageGraph(TEMPLATE_VIEW, "chapter-002")); // 切章:内容锚不符 → 装回本签
  assert.deepEqual(receiptOf(second), { ok: true, mode: "named-active-content-refreshed" });
  assert.strictEqual(comfy.loads.length, 1);
  assert.deepEqual(comfy.loads[0].viewAtLoad, USER_VIEW, "头一回已经用过,不摆");
  assert.deepEqual(viewOf(comfy.canvas.ds), USER_VIEW);
});
