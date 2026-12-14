// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 画布侧栏章节徽章显示章名(1214;1204 详设 X2 裁定的交接件)。
 * 跑法:node --test apps/backend/comfyui/my_nodes/web/sidebar-chapter-badge.test.mjs
 *
 * 被测对象 = my_nodes/web/sidebar.js 真源的 renderShotsPane(剥 ES import/export 后
 * vm 直跑,theme/open-workflow helper 全桩;装载法同 tests/sidebar_shots_panel.test.mjs)。
 * 断言面=徽章文案:快照带章名(currentEpisodeTitle)显示章名;拿不到章名(键缺席、空串、
 * 纯空白、不是字符串)照旧显示代号,不留空白;代号与章名都没有仍是「未获取到章节」;
 * 章名只跟同一份快照的代号走——换成没带章名的另一章,不沿用上一章的章名。
 * 另钉一条样式契约(胶囊不超侧栏宽、单行省略)——vm 桩不做排版,只能钉内联样式本身。
 *
 * 双 runner 适配(同 sidebar_shots_panel.test.mjs 头注口径):VT 全量默认 glob 拾取
 * *.test.mjs,node:test 用例不被 vitest 认领→套套红;按 runner 取注册 API,断言面零改。
 */
const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SIDEBAR = path.join(HERE, "sidebar.js");

/** 最小 DOM stub:append 记序、textContent/title/style 直存、closest 可注入 */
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

const SHOT = { id: "sb-1", label: "S01 · 开篇", episodeId: "chapter-001", videoReady: false, imageReady: true };

/**
 * 一份桥快照,顶层键同 sidecar GET /comfy/bridge/storyboards 的回包(apps/backend/comfyui/bridge_sidepanel.py):
 * currentEpisodeTitle 自 1214 起「有值才带」——宿主取到章名才带,旧宿主 / 旧 sidecar / 章记录不在内存时不带这个键,
 * 两条路本件都测。本件只量侧栏这一层(喂的是造的快照);「真宿主 → 真门面 → 真 sidecar → 真侧栏」的贯通例在
 * apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.test.tsx。
 */
const snapshot = (extra) => ({ updatedAt: Date.now(), staleAfterMs: 900000, shots: [SHOT], ...extra });

/**
 * 装载真源 + 跑 renderShotsPane + 等异步链沉淀 → { pane, barActions, rec }
 * first=首轮回包;nextOnRefresh=点刷新键那一回 fetchShots 给的快照(缺省 null=每回同一份)。
 */
async function renderPane({ first, nextOnRefresh = null } = {}) {
  const rec = { fetchShots: 0 };
  const pane = stubElement();
  const barActions = stubElement();
  const barHost = stubElement();
  barHost.querySelector = (sel) => (String(sel).includes("data-my-bar-actions") ? barActions : null);
  pane.closest = (sel) => (String(sel).includes("data-my-ui") ? barHost : null);

  const sandbox = {
    console, Date, JSON, Math, Number, String, Boolean, Array, Object,
    Map, Set, Promise, isFinite, parseInt, parseFloat, Error,
    setTimeout: (fn) => { if (typeof fn === "function") fn(); }, clearTimeout() {},
    THEME: { accent: "#6ea8fe", accentDim: "rgba(0,0,0,.2)", text2: "#9aa4b2", line: "#333a45", ok: "#4ade80", pending: "#fbbf24", idle: "#7d8ba1" },
    ICONS: new Proxy({}, { get: () => "M0 0" }),
    icon: () => stubElement("svg"),
    sectionLabel: () => stubElement(),
    paneStatus: (text) => { const el = stubElement("p"); el.textContent = text; return el; },
    statusBadge: () => stubElement("span"),
    progressBar: () => stubElement(),
    collapseGroup: () => stubElement("details"),
    actionButton: () => stubElement("button"),
    fetchJson: async () => first, // 章节那一回(fetchJson)与列表那一回(fetchShots)读同一端点
    fetchShots: async () => {
      rec.fetchShots += 1;
      return rec.fetchShots > 1 && nextOnRefresh ? nextOnRefresh : first;
    },
    bindSelectedProject: async () => ({ ok: true, message: "已绑定" }),
    BRIDGE_URL: "http://bridge.test",
    myScope: () => "studio",
    syncMySettingsFlags: () => {},
    app: { registerExtension() {} },
    document: { createElement: (tag) => stubElement(tag) },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(stripModuleSyntax(readFileSync(SIDEBAR, "utf8")), ctx, { filename: "sidebar.js" });
  sandbox.renderShotsPane(pane);
  await new Promise((resolve) => setTimeout(resolve, 10)); // void 异步链(章节拉取+load)沉淀
  return { pane, barActions, rec };
}

/** 章节徽章 = pane 首子(dot + text) */
const pillOf = (pane) => pane.children[0];
const badgeText = (pane) => pillOf(pane).children[1].textContent;

test("快照带章名:徽章显示章名,悬停提示给全章名与代号", async () => {
  const { pane } = await renderPane({ first: snapshot({ currentEpisodeId: "chapter-001", currentEpisodeTitle: "第一章 雨夜" }) });
  assert.equal(pillOf(pane).children.length, 2); // dot + text(结构不变)
  assert.equal(badgeText(pane), "第一章 雨夜");
  assert.equal(pillOf(pane).title, "第一章 雨夜 · chapter-001");
});

test("快照不带章名(旧宿主 / 旧 sidecar):照旧显示代号", async () => {
  const { pane } = await renderPane({ first: snapshot({ currentEpisodeId: "chapter-001" }) });
  assert.equal(badgeText(pane), "chapter-001");
});

test("章名取不到值(空串 / 纯空白 / 不是字符串):回落显示代号,不留空白", async () => {
  for (const currentEpisodeTitle of ["", "   ", 123, null, { name: "第一章" }]) {
    const { pane } = await renderPane({ first: snapshot({ currentEpisodeId: "chapter-001", currentEpisodeTitle }) });
    const shown = badgeText(pane);
    assert.equal(shown, "chapter-001", `章名为 ${JSON.stringify(currentEpisodeTitle)} 时应回落代号,实际:${JSON.stringify(shown)}`);
    assert.ok(String(shown).trim(), "徽章不许显示空白");
  }
});

test("代号与章名都没有:仍是「未获取到章节」", async () => {
  const { pane } = await renderPane({ first: snapshot({ currentEpisodeId: "", currentEpisodeTitle: "", shots: [] }) });
  assert.equal(badgeText(pane), "未获取到章节");
});

test("刷新后换成没带章名的另一章:徽章换成新章代号,不沿用上一章的章名", async () => {
  const { pane, barActions, rec } = await renderPane({
    first: snapshot({ currentEpisodeId: "chapter-001", currentEpisodeTitle: "第一章 雨夜" }),
    nextOnRefresh: snapshot({ currentEpisodeId: "chapter-002", shots: [] }),
  });
  assert.equal(badgeText(pane), "第一章 雨夜");
  barActions.children[0].onclick(); // 刷新键
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(rec.fetchShots, 2, "点刷新应重取一次快照");
  assert.equal(badgeText(pane), "chapter-002");
  assert.equal(pillOf(pane).title, "", "只显示代号时不挂悬停提示");
});

test("长章名不撑破侧栏(样式契约;vm 桩不做排版,钉的是内联样式):胶囊 border-box+max-width、文字单行省略、圆点不缩", async () => {
  const { pane } = await renderPane({ first: snapshot({ currentEpisodeId: "chapter-001", currentEpisodeTitle: "第一章 雨夜" }) });
  const pillCss = pane.children[0].style.cssText;
  // 胶囊默认 content-box:max-width 只管内容区,连内边距描边一起算才不超出侧栏(无头浏览器静态复现实测:缺它超出 22px)
  assert.match(pillCss, /box-sizing:border-box/, "胶囊应 border-box");
  assert.match(pillCss, /max-width:100%/, "胶囊不应超过侧栏宽");
  const textCss = pillOf(pane).children[1].style.cssText;
  assert.match(textCss, /white-space:nowrap/, "章名单行");
  assert.match(textCss, /text-overflow:ellipsis/, "超宽章名省略号收尾");
  assert.match(textCss, /min-width:0/, "文字在弹性盒里可缩");
  assert.match(pillOf(pane).children[0].style.cssText, /flex:none/, "圆点不被长章名挤扁");
});

test("同一章的章名后来才到(章记录后进内存):刷新后徽章换成章名", async () => {
  const { pane, barActions } = await renderPane({
    first: snapshot({ currentEpisodeId: "chapter-001" }),
    nextOnRefresh: snapshot({ currentEpisodeId: "chapter-001", currentEpisodeTitle: "第一章 雨夜" }),
  });
  assert.equal(badgeText(pane), "chapter-001");
  barActions.children[0].onclick();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(badgeText(pane), "第一章 雨夜");
});
