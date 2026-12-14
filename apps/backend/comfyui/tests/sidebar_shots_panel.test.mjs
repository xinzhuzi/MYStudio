// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 分镜阶段面板(renderShotsPane)grill 门禁(11-15-shots-pane-grill)。
 * 跑法:node --test apps/backend/comfyui/tests/sidebar_shots_panel.test.mjs
 *
 * 被测对象 = my_nodes/web/sidebar.js 真源(剥 ES import/export 后 vm 直跑,
 * theme/open-workflow helper 全桩;断言面=行为:动作接线 kind/origin 双参、
 * 进度与画面真值计数、镜行回填参数、刷新键挂载位置与重拉、文案契约)。
 * theme.js statusBadge 文案(未生图)以源码契约钉(vm 不加载 theme.js,
 * 其含 /scripts/app.js 副作用)。
 * 双 runner 适配(同 daoyan_panel.test.mjs 头注口径):VT 全量默认 glob
 * 拾取 *.test.mjs,node:test 用例不被 vitest 认领→套套红;按 runner 取
 * 注册 API,断言面零改。
 */
const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, "../my_nodes/web");

/** 最小 DOM stub:append 记序、textContent/style 直存、closest 可注入 */
function stubElement(tag = "div") {
  const el = {
    tagName: tag, children: [], textContent: "", title: "", style: {},
    append(...nodes) { el.children.push(...nodes); },
    appendChild(node) { el.children.push(node); return node; },
    remove() {}, click() {},
    setAttribute() {}, getAttribute() { return null; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    closest() { return null; },
    addEventListener() {}, removeEventListener() {},
  };
  return el;
}

/** 剥 ES import(多行感知)与 export 行 → vm 可直跑的脚本体 */
function stripModuleSyntax(source) {
  const out = [];
  let inImport = false;
  for (const line of source.split("\n")) {
    const t = line.trim();
    if (inImport) {
      if (/from\s+"[^"]+";?$/.test(t)) inImport = false;
      continue;
    }
    if (t.startsWith("import ")) {
      if (!/from\s+"[^"]+";?$/.test(t)) inImport = true;
      continue;
    }
    if (t.startsWith("export ")) continue;
    out.push(line);
  }
  return out.join("\n");
}

const FIXTURE = {
  updatedAt: Date.now(), staleAfterMs: 900000,
  currentEpisodeId: "chapter-001", originProjectId: "project-a",
  shots: [
    { id: "sb-1", label: "S01 · 开篇", episodeId: "chapter-001", videoReady: true, imageReady: true },
    { id: "sb-2", label: "S02", episodeId: "chapter-001", videoReady: false, imageReady: true },
    { id: "sb-3", label: "S03", episodeId: "chapter-001", videoReady: false, imageReady: false },
  ],
};

/** 画布上选中的回写节点(comfyClass 判法同 theme.js applyShotToSelection);不给=没选回写节点 */
const WRITEBACK_NODE = { comfyClass: "MyGenerated" };

/**
 * 装载真源 + 跑 renderShotsPane + 等异步链沉淀 → { sandbox, pane, barActions, rec }
 * selectedNode=画布当前选中的节点(缺省 null=没选回写节点);
 * shotsOnNextFetch=第二回起取数给的那份快照(缺省 null=每回都给同一份;1210 甲-5 点行现取用)。
 */
async function renderPane({ snapshot = FIXTURE, withBarActions = true, selectedNode = null, shotsOnNextFetch = null } = {}) {
  const rec = {
    sections: [], buttons: [], badges: [], progress: [], groups: [],
    postJson: [], apply: [], binds: 0, fetchShots: 0, fetchJson: 0,
    calls: [], // 取数("fetchShots")与回填("apply")的先后次序
  };
  const pane = stubElement();
  const barActions = stubElement();
  const barHost = stubElement();
  barHost.querySelector = (sel) => (String(sel).includes("data-my-bar-actions") ? barActions : null);
  pane.closest = (sel) => (String(sel).includes("data-my-ui") && withBarActions ? barHost : null);

  const sandbox = {
    console, Date, JSON, Math, Number, String, Boolean, Array, Object,
    Map, Set, Promise, isFinite, parseInt, parseFloat, Error,
    setTimeout: (fn) => { if (typeof fn === "function") fn(); }, clearTimeout() {},
    THEME: { accent: "#6ea8fe", accentDim: "rgba(0,0,0,.2)", text2: "#9aa4b2", line: "#333a45", ok: "#4ade80", pending: "#fbbf24", idle: "#7d8ba1" },
    ICONS: new Proxy({}, { get: () => "M0 0" }),
    icon: () => stubElement("svg"),
    sectionLabel: (text) => { rec.sections.push(text); return stubElement(); },
    paneStatus: (text) => { const el = stubElement("p"); el.textContent = text; return el; },
    statusBadge: (kind) => { rec.badges.push(kind); const el = stubElement("span"); el.__kind = kind; return el; },
    progressBar: (done, total) => { rec.progress.push([done, total]); return stubElement(); },
    collapseGroup: (title, count, opts = {}) => { rec.groups.push({ title, count, tone: opts.tone, open: !!opts.open }); return stubElement("details"); },
    actionButton: ({ label, primary }) => { const el = stubElement("button"); el.__btn = { label, primary }; rec.buttons.push(el); return el; },
    fetchJson: async () => { rec.fetchJson += 1; return { currentEpisodeId: snapshot.currentEpisodeId }; },
    fetchShots: async () => {
      rec.fetchShots += 1;
      rec.calls.push("fetchShots");
      return rec.fetchShots > 1 && shotsOnNextFetch ? shotsOnNextFetch : snapshot;
    },
    postJson: async (url, body) => { rec.postJson.push({ url, body }); return { duplicate: false }; },
    bindSelectedProject: async () => { rec.binds += 1; return { ok: true, message: "已绑定回写项目:project-a" }; },
    applyShotToSelection: (...args) => { rec.calls.push("apply"); rec.apply.push(args); return { ok: true, message: "已回填" }; },
    snapshotOrigin: (data) => (data && data.originProjectId) || "",
    BRIDGE_URL: "http://bridge.test",
    myScope: () => "studio",
    syncMySettingsFlags: () => {},
    selectedWritebackNode: () => selectedNode,
    app: { registerExtension() {} },
    MY_STORE_BASE: "", cloneGraph: (g) => g,
    openWorkflowSingleInstance: async () => {}, cleanupLegacyUnsavedTabs: () => {},
    document: { createElement: (tag) => stubElement(tag) },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(stripModuleSyntax(readFileSync(path.join(WEB, "sidebar.js"), "utf8")), ctx, { filename: "sidebar.js" });
  sandbox.renderShotsPane(pane);
  await new Promise((resolve) => setTimeout(resolve, 10)); // void 异步链(章节拉取+load)沉淀
  return { sandbox, pane, barActions, rec };
}

/** 递归收集树内全部元素 */
function walk(el, out = []) {
  out.push(el);
  for (const child of el.children || []) walk(child, out);
  return out;
}

const findText = (root, needle) => walk(root).find((el) => String(el.textContent).includes(needle));

/** 镜行=list 树内带 onclick 且携带徽章子的 button(refresh 键无 __kind 子,天然排除) */
const shotRows = (pane) => walk(pane).filter((el) => el.tagName === "button" && el.onclick
  && el.children.length === 2 && el.children[1] && el.children[1].__kind);

test("章节徽章=真值(chapter-001 落位)", async () => {
  const { pane } = await renderPane();
  const pill = pane.children[0];
  assert.equal(pill.children.length, 2); // dot + text
  assert.equal(pill.children[1].textContent, "chapter-001");
});

test("退役块清零:无「分镜工作流」分区、无「主线随」叙述文案", async () => {
  const { pane, rec } = await renderPane();
  assert.deepEqual(rec.sections, ["制作动作", "视频进度"]); // 仅此二分区,顺序即渲染序
  const allText = walk(pane).map((el) => String(el.textContent)).join("|");
  assert.ok(!allText.includes("主线随"), `叙述文案应清场,实际:${allText}`);
  assert.ok(!allText.includes("加载主线"), "退役块的初始态文案不应再出现");
});

test("制作动作只保留绑定当前项目", async () => {
  const { rec } = await renderPane();
  assert.deepEqual(rec.buttons.map((b) => b.__btn), [
    { label: "绑定当前项目", primary: false },
  ]);
});

test("侧栏没有批量键且渲染不派发动作", async () => {
  const { rec } = await renderPane();
  assert.ok(!rec.buttons.some((button) => ["一键生图", "一键生成视频"].includes(button.__btn.label)));
  assert.deepEqual(rec.postJson, []);
});

test("空态不指向退役分镜面板", async () => {
  const chapter = await renderPane({ snapshot: { ...FIXTURE, shots: [] } });
  assert.ok(findText(chapter.pane, "本章还没有分镜"));
  const unbound = await renderPane({ snapshot: { ...FIXTURE, currentEpisodeId: "", shots: [] } });
  assert.ok(findText(unbound.pane, "漫影里还没有分镜"));
  for (const { pane } of [chapter, unbound]) {
    assert.ok(!walk(pane).some((el) => String(el.textContent).includes("打开漫影分镜面板")));
  }
});

test("绑定当前项目走 bindSelectedProject 通道", async () => {
  const { pane, rec } = await renderPane();
  await rec.buttons.find((button) => button.__btn.label === "绑定当前项目").onclick();
  assert.equal(rec.binds, 1);
  assert.ok(findText(pane, "已绑定回写项目"), "绑定结果应有状态反馈");
});

test("视频进度真值:已出视频 1/3 进度条 + 画面 2/3 文本 + 两折叠组计数", async () => {
  const { pane, rec } = await renderPane();
  assert.deepEqual(rec.progress, [[1, 3]]);
  assert.equal(findText(pane, "画面 2/3").textContent.startsWith("画面 2/3"), true);
  assert.deepEqual(rec.groups, [
    { title: "已出视频", count: 1, tone: "done", open: false },
    { title: "待出视频", count: 2, tone: "pending", open: false },
  ]);
});

test("镜行回填接线:参数三件套 + 徽章三态(done/pending/idle)", async () => {
  const { pane, rec } = await renderPane({ selectedNode: WRITEBACK_NODE });
  assert.deepEqual(rec.badges, ["done", "pending", "idle"]);
  // 镜行=list 树内带 onclick 且携带徽章子的 button(refresh 键无 __kind 子,天然排除)
  const rows = walk(pane).filter((el) => el.tagName === "button" && el.onclick
    && el.children.length === 2 && el.children[1] && el.children[1].__kind);
  assert.equal(rows.length, 3);
  const fetchedAfterRender = rec.fetchShots;
  await rows[0].onclick(); // 1210 甲-5:点行是异步的(先现取快照,再回填)
  assert.deepEqual(rec.apply, [["sb-1", "S01 · 开篇", "project-a"]]);
  assert.equal(rec.fetchShots, fetchedAfterRender + 1, "点行时应现取一次快照");
});

test("镜行现取(甲-5):装载后快照换过项目,回填带现取那一份的项目编号", async () => {
  const next = { ...FIXTURE, originProjectId: "project-b" };
  const { pane, rec } = await renderPane({ selectedNode: WRITEBACK_NODE, shotsOnNextFetch: next });
  await shotRows(pane)[0].onclick();
  assert.deepEqual(rec.apply, [["sb-1", "S01 · 开篇", "project-b"]]);
});

test("章号必须相等，旧镜移除、重号或切章后不能回填", async () => {
  const another = { ...FIXTURE.shots[0], episodeId: "chapter-0010" };
  const mixed = { ...FIXTURE, shots: [...FIXTURE.shots, another] };
  assert.equal(shotRows((await renderPane({ snapshot: mixed })).pane).length, 3);
  for (const next of [
    { ...FIXTURE, originProjectId: "project-b", shots: FIXTURE.shots.slice(1) },
    { ...FIXTURE, currentEpisodeId: another.episodeId, shots: [another] },
    { ...FIXTURE, shots: [another] },
    { ...FIXTURE, shots: [...FIXTURE.shots, FIXTURE.shots[0]] },
  ]) {
    const { pane, rec } = await renderPane({ selectedNode: WRITEBACK_NODE, shotsOnNextFetch: next });
    await shotRows(pane)[0].onclick();
    assert.deepEqual(rec.apply, []);
    assert.ok(findText(pane, "请刷新分镜列表"));
  }
});

test("镜行次序(甲-5):没选回写节点时点行,先报选中提示,不取数也不回填", async () => {
  const { pane, rec } = await renderPane();
  const fetchedAfterRender = rec.fetchShots;
  await shotRows(pane)[0].onclick();
  assert.equal(rec.fetchShots, fetchedAfterRender, "没选回写节点不应取数");
  assert.deepEqual(rec.apply, []);
  const line = findText(pane, "请先选中");
  assert.ok(line, "状态行应报先选中回写节点");
  assert.equal(line.textContent, "请先选中一个「漫影 成图回写」节点再点分镜");
  assert.equal(line.style.color, "#e06c75", "选中提示置红字");
});

test("镜行次序(甲-5):选了回写节点时点行,取数在前、回填在后", async () => {
  const { pane, rec } = await renderPane({ selectedNode: WRITEBACK_NODE });
  await shotRows(pane)[0].onclick();
  assert.deepEqual(rec.calls, ["fetchShots", "fetchShots", "apply"]); // 渲染取数 1 次 + 点行取数 1 次 + 回填
});

test("刷新键挂页签动作槽(不占 pane 体);点击真重拉;槽缺席回退 pane 底", async () => {
  const first = await renderPane();
  assert.equal(first.barActions.children.length, 1);
  assert.equal(first.barActions.children[0].title, "刷新分镜列表");
  assert.ok(!walk(first.pane).some((el) => el.title === "刷新分镜列表"), "pane 体不应再出现刷新键(槽在位时)");
  first.barActions.children[0].onclick();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(first.rec.fetchShots, 2, "初始拉取+点击重拉");

  const fallback = await renderPane({ withBarActions: false });
  assert.ok(walk(fallback.pane).some((el) => el.title === "刷新分镜列表"), "槽缺席应回退 pane 底");
});

test("快照较旧提示指向右上角刷新", async () => {
  const stale = { ...FIXTURE, updatedAt: Date.now() - 16 * 60 * 1000 };
  const { pane } = await renderPane({ snapshot: stale });
  const line = findText(pane, "数据可能不是最新");
  assert.ok(line, "应有较旧提示");
  assert.ok(line.textContent.includes("数据可能不是最新,点右上角刷新"), `措辞应为新口径,实际:${line.textContent}`);
  assert.ok(!line.textContent.includes("画布页"));
});

test("文案契约(theme.js 徽章正名 + sidebar.js 死物清零)", () => {
  const theme = readFileSync(path.join(WEB, "theme.js"), "utf8");
  assert.ok(theme.includes('"未生图"'), "statusBadge idle 应为「未生图」");
  assert.ok(!theme.includes('"未绑定"'), "「未绑定」误导文案应清场");
  const sidebar = readFileSync(path.join(WEB, "sidebar.js"), "utf8");
  assert.ok(!sidebar.includes("myTooltipsEnabled"), "死 import 应清");
  assert.ok(!sidebar.includes("主线随"), "退役叙述文案应清场");
});
