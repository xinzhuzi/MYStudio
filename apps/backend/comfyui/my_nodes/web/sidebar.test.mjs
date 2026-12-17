// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { JSDOM } from "jsdom";

const { test } = await import(process.env.VITEST ? "vitest" : "node:test");

// 两件真源在同一 VM 装载,不接引擎、真实桥或确认框。
const scripts = ["theme.js", "sidebar.js"].map((file) => {
  const source = readFileSync(new URL(file, import.meta.url), "utf8")
    .replace(/^import\s+[\s\S]*?from\s+"[^"]+";\s*$/gm, "")
    .replace(/export\s*\{[^}]+\};/g, "")
    .replace(/\bexport (?=(?:const|let|async|function)\b)/g, "");
  return new vm.Script(source, { filename: file });
});

function writebackNode(comfyClass = "MyGenerated") {
  return { comfyClass, widgets: [{ name: "meta", value: '{"seed":3}' }, { name: "shot_target", value: "" }] };
}

async function renderPane(canvas, graph) {
  const { document } = new JSDOM().window;
  const app = { canvas, graph, registerExtension() {} };
  const snapshot = { originProjectId: "project-a", updatedAt: Date.now(), shots: [{ id: "shot-1", label: "S01" }] };
  const requests = [];
  // 1217:状态行摘节点清理用 setInterval 半秒一拍;vm 里只登记回调,由用例手动 tick
  const intervals = [];
  const context = vm.createContext({
    app, document, window: { app }, requestAnimationFrame() {},
    myConfirm: async () => true,
    setInterval: (fn) => { intervals.push(fn); return intervals.length; },
    clearInterval: (id) => { intervals[id - 1] = null; },
    bridgeFetch: async (_url, options) => {
      requests.push(options?.allowChapterOnly === true);
      return { ok: true, json: async () => snapshot };
    },
  });
  for (const script of scripts) script.runInContext(context);
  const pane = document.createElement("div");
  context.renderShotsPane(pane);
  await new Promise((resolve) => setImmediate(resolve));
  const bind = [...pane.querySelectorAll("button")].find((button) => button.textContent === "绑定当前项目");
  const row = pane.querySelector("details button");
  assert.ok(bind && row, "绑定键和分镜行应已渲染");
  return {
    bind, row, pane, reads: () => requests.length, requests,
    tick: () => intervals.forEach((fn) => { if (fn) fn(); }),
  };
}

test("章名和镜列表可用本章只读快照，绑定动作仍要求完整快照", async () => {
  const { requests, row, bind } = await renderPane({ selectedItems: new Set([writebackNode()]) });
  await row.onclick();
  await bind.onclick();
  assert.deepEqual(requests, [true, true, false]);
});

test("现装画布单选:侧栏绑定当前项目,保留节点原有元数据", async () => {
  const node = writebackNode();
  const { bind } = await renderPane({ selectedItems: new Set([node]) });
  await bind.onclick();
  assert.deepEqual(JSON.parse(node.widgets[0].value), { seed: 3, originProjectId: "project-a" });
});

test("渲染后才单选旧名回写节点:点镜行现取快照,回填镜号和项目", async () => {
  const node = writebackNode("ManyingGenerated");
  const selectedItems = new Set();
  const { row, reads } = await renderPane({ selectedItems });
  const before = reads();
  selectedItems.add(node);
  await row.onclick();
  assert.equal(reads(), before + 1);
  assert.equal(node.widgets[1].value, "shot-1");
  assert.equal(JSON.parse(node.widgets[0].value).originProjectId, "project-a");});

test("选区节点字典与旧单选接口都能回填", async () => {
  for (const canvasOf of [
    (node) => ({ selectionView: { selectedNodes: { 7: node } } }),
    (node) => ({ selectedNodes: { 7: node } }),
    (node) => ({ selected_nodes: { 7: node } }),
    (node) => ({ selected_node: node }),
  ]) {
    const node = writebackNode();
    const { row } = await renderPane(canvasOf(node));
    await row.onclick();
    assert.equal(node.widgets[1].value, "shot-1");
  }
});

test("未选、选错或多选时不取数不写入,不回落到残留的旧单选", async () => {
  const node = writebackNode();
  const other = writebackNode();
  for (const selection of [
    { selectedItems: new Set() },
    { selectedItems: new Set([{ comfyClass: "MyShot" }]) },
    { selectedItems: new Set([node, {}]), selectionView: { selectedNodes: { 7: node } } },
    { selectedNodes: { 7: node, 8: other } },
  ]) {
    const { bind, row, reads } = await renderPane({ ...selection, selected_node: node });
    const before = reads();
    await bind.onclick();
    await row.onclick();
    assert.equal(reads(), before);
    assert.deepEqual(node, writebackNode());
    assert.deepEqual(other, writebackNode());
  }
});

test("等快照或确认期间变成多选,绑定和回填都不写入", async () => {
  const canvas = {};
  const { bind, row } = await renderPane(canvas);
  for (const button of [row, bind]) {
    const node = writebackNode();
    const other = writebackNode();
    canvas.selectedItems = new Set([node]);
    const pending = button.onclick();
    canvas.selectedItems.add(other);
    await pending;
    assert.deepEqual(node, writebackNode());
    assert.deepEqual(other, writebackNode());
  }
});

test("取镜途中改选另一个节点，不把上一笔点击回填到新节点", async () => {
  const first = writebackNode();
  const second = writebackNode();
  const canvas = { selectedItems: new Set([first]) };
  const { row } = await renderPane(canvas);
  const pending = row.onclick();
  canvas.selectedItems = new Set([second]);
  await pending;
  assert.deepEqual(first, writebackNode());
  assert.deepEqual(second, writebackNode());
});

// 1217(1216 收尾档 §10 T3b 收尾):回写节点摘掉后,状态行里那句「已回填回写目标」要清
test("摘掉回写节点后,状态行里那句回填消息清掉", async () => {
  const node = writebackNode();
  const graph = { _nodes: [node] };
  const { row, pane, tick } = await renderPane({ selectedItems: new Set([node]) }, graph);
  await row.onclick();
  const status = [...pane.querySelectorAll("p")].find((p) => p.textContent.startsWith("已回填回写目标"));
  assert.ok(status, "回填后状态行应出现回填句");
  graph._nodes = [];  // 节点被摘掉
  tick();
  assert.equal(status.textContent, "");
});

test("节点还在不动;消息被别的动作覆盖也不清", async () => {
  const node = writebackNode();
  const graph = { _nodes: [node] };
  const { row, pane, tick } = await renderPane({ selectedItems: new Set([node]) }, graph);
  await row.onclick();
  const status = [...pane.querySelectorAll("p")].find((p) => p.textContent.startsWith("已回填回写目标"));
  tick();
  assert.match(status.textContent, /^已回填回写目标/);
  status.textContent = "别的消息";
  graph._nodes = [];
  tick();
  assert.equal(status.textContent, "别的消息");
});
