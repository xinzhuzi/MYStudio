// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 「章节音频」面板契约钉(stage-ui/chapter-audio,第五期第二段 WP-4;AC-21.1 / 21.2 / 21.5)。
 * 跑法:node --test apps/backend/comfyui/my_nodes/web/stage-ui/chapter-audio.test.mjs
 * (后缀必须是 .mjs:引擎前端会把扩展目录下的 .js 当插件脚本加载,测试件一被加载就报错;
 * 同目录惯例见 web/*.test.mjs)
 *
 * 钉面(编号照施工案 WP-4 的 RED ①–⑩):
 * ① 后期制作自带钮与派生两面  ② 点击分支与右键分支都不过桥  ③ 轮询守卫探针与派发
 * ④ audioPanelHTML 三族标记闭集 / 各恰一次 / 禁用条件十六行逐行(详设 §3.11 逐行锚表)
 * ⑤ mapAudioAction 与暂存件(六个章节音频种类;五种生成模式各一次;预填;风格为空不发)
 * ⑥ 三条零(零浏览器存储、零定时器、构造结果不带路径)  ⑦ 发行件与经典脚本装载
 * ⑧ AC-21.5 的 stage-node.js 半边(只钉不回退)  ⑨ chapterAudioOnSnapshot(没开面板不碰 DOM;采谱规则)
 * ⑩ 层 id 常量与铺满(源文本钉;无 DOM 环境=false)
 *
 * 行为例走真链:真 DOM(jsdom)+真 openChapterAudioFor+真点击委托+真暂存/动作/回执骨架;只有取数
 * (fetch 替身)是测试给的,零真盘、零真网络。让出事件循环几轮只为等未 await 的链收尾(detail.test.mjs 同款)。
 *
 * 双 runner 适配(detail.test.mjs 头注同口径)。
 */
const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const audio = await import("./chapter-audio.js");
const AUDIO_SRC = readFileSync(path.resolve(HERE, "./chapter-audio.js"), "utf8");
/** 代码面=剥掉块注释与整行注释(compare.test.mjs 同款写法) */
const CODE = AUDIO_SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const STAGE_NODE_SRC = readFileSync(path.resolve(HERE, "../stage-node.js"), "utf8");
const { resolveStageSurfaces, popoverItemsOf, runningSignalOf } = await import("../stage-actions.mjs");

/** 按花括号配对截出函数体(workbench-loader.test.mjs 同款;只用于字符串里没有落单花括号的函数) */
function fnBody(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} 在案`);
  const open = src.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}" && (depth -= 1) === 0) return src.slice(start, i + 1);
  }
  throw new Error(`${name} 函数体未闭合`);
}

// ── 详设 §3.11 逐行锚表(A 部分:节点侧 35 个值;WP-6 用同一张表)────────────
const ATTR = { act: "data-audio-act", field: "data-audio-field", ui: "data-audio-ui" };
const OWN_BUTTON = { kind: "open-chapter-audio", label: "章节音频", more: true };
/** [编号, 族, 标记值];A24 一行七个数值、A26 一行三个数值 */
const ANCHORS = [
  ["A01", "ui", "status"],
  ["A02", "act", "import-bgm"],
  ["A03", "act", "import-ambience"],
  ["A04", "act", "toggle-generate"],
  ["A05", "field", "style"],
  ["A06", "field", "lyrics"],
  ["A07", "act", "run-single"],
  ["A08", "act", "collapse"],
  ["A09", "act", "run-score"],
  ["A10", "act", "render-by-score"],
  ["A11", "act", "clear-score"],
  ["A12", "field", "abcText"],
  ["A13", "ui", "score-preview"],
  ["A14", "field", "count"],
  ["A15", "act", "run-batch"],
  ["A16", "ui", "batch-candidates"],
  ["A17", "act", "bind-batch"],
  ["A18", "act", "discard-batch"],
  ["A19", "field", "assetId"],
  ["A20", "act", "refresh-assets"],
  ["A21", "field", "coverStyle"],
  ["A22", "field", "coverLyrics"],
  ["A23", "act", "run-cover"],
  ["A24", "field", "sourceStart"],
  ["A24", "field", "chapterStart"],
  ["A24", "field", "duration"],
  ["A24", "field", "volume"],
  ["A24", "field", "fadeIn"],
  ["A24", "field", "fadeOut"],
  ["A24", "field", "envelopeGain"],
  ["A25", "field", "ducking.enabled"],
  ["A26", "field", "ducking.reductionDb"],
  ["A26", "field", "ducking.attackMs"],
  ["A26", "field", "ducking.releaseMs"],
  ["A27", "ui", "error"],
];
/** 载荷键十一个(详设 §3.5 的表;绑定卡每张一组) */
const PAYLOAD_KEYS = [
  "sourceStart", "chapterStart", "duration", "volume", "fadeIn", "fadeOut", "envelopeGain",
  "ducking.enabled", "ducking.reductionDb", "ducking.attackMs", "ducking.releaseMs",
];
const ofFamily = (family) => ANCHORS.filter((row) => row[1] === family).map((row) => row[2]);

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MARKER_RE = /\sdata-audio-(act|field|ui)="([^"]*)"/g;
/** 输出里全部标记:[族, 值](按出现次序) */
const markersOf = (html) => [...html.matchAll(MARKER_RE)].map((match) => [match[1], match[2]]);
/** 带某个标记的整个标签(标签内属性值不含尖括号) */
function tagOf(html, [family, value]) {
  const match = html.match(new RegExp(`<[^<>]*\\s${ATTR[family]}="${escapeRe(value)}"[^<>]*>`));
  return match ? match[0] : null;
}
const isDisabled = (tag) => /\sdisabled(?:\s|>|=)/.test(tag);
const allKeys = () => ANCHORS.map(([, family, value]) => [family, value]);
const sorted = (rows) => rows.map((row) => row.join(":")).sort();
/** 输出里被禁用的标记(只看在场的) */
const disabledOf = (html) => markersOf(html).filter((key) => isDisabled(tagOf(html, key)));
const countOf = (html, [family, value]) =>
  (html.match(new RegExp(`\\s${ATTR[family]}="${escapeRe(value)}"`, "g")) || []).length;

/** 全开夹具 F0(施工案 WP-4 RED ④):一条绑定、一个候选、有谱、有参考曲 */
const F0 = {
  manifestReady: true,
  revision: 3,
  status: "已加载",
  error: null,
  busy: false,
  bindings: [{
    role: "bgm", bindingId: "b-1", sourceDurationUs: 180_000_000, sourceStartUs: 0, chapterStartUs: 0,
    durationUs: 60_000_000, volume: 0.8, fadeInUs: 2_000_000, fadeOutUs: 3_000_000, envelopeGain: 1,
    ducking: { enabled: true, reductionDb: -12, attackUs: 50_000, releaseUs: 400_000 },
  }],
  generating: null,
  batch: { phase: "selecting", total: 2, done: 2, candidates: [{ index: 1, filename: "cand-1.flac", durationSeconds: 95, seed: 43 }] },
  score: { phase: "editing", abcText: "X:1\n" },
  cover: { phase: "ready", assets: [{ id: "asset-1", name: "ref.wav" }], selectedAssetId: "asset-1", error: null },
};
const clone = (value) => JSON.parse(JSON.stringify(value));
const F0_LOCAL = () => ({ open: true, abcText: "X:1\n", scoreCleared: false });
/** 在 F0 上改一处:顶层 / cover / score / batch 四个落点 */
const fixture = (top = {}, cover = {}, score = {}, batch = {}) => ({
  ...clone(F0), ...clone(top),
  cover: { ...clone(F0.cover), ...clone(cover) },
  score: { ...clone(F0.score), ...clone(score) },
  batch: { ...clone(F0.batch), ...clone(batch) },
});
const GENERATING = { mode: "single", message: "引擎执行中…" };

// ── ① 入口两处都在 ────────────────────────────────────────────────────────

test("AC-21.1 ① 入口: 后期制作自带钮含「章节音频」(more),排在 Remotion Studio 那一行之后;派生后「更多」与右键两面都含它", () => {
  const docButtons = STAGE_NODE_SRC.slice(
    STAGE_NODE_SRC.indexOf("const docButtons"), STAGE_NODE_SRC.indexOf("function stageHTML"));
  assert.match(docButtons, /kind: "open-chapter-audio", label: "章节音频", more: true/);
  assert.ok(docButtons.indexOf('"workbench-open-studio"') < docButtons.indexOf('"open-chapter-audio"'),
    "排在 Remotion Studio 那一行之后");
  // 只给后期制作节点:自带钮那一段的 workbench 块里
  const workbenchBlock = docButtons.slice(docButtons.indexOf('if (key === "workbench") {'), docButtons.indexOf("if (DOC_VIEWER_KEYS.has(key))"));
  assert.match(workbenchBlock, /"open-chapter-audio"/);
  const surfaces = resolveStageSurfaces({ key: "workbench", own: [OWN_BUTTON] });
  assert.deepEqual(surfaces.more, [OWN_BUTTON]);
  assert.ok(surfaces.context.some((action) => action.kind === OWN_BUTTON.kind));
  assert.deepEqual(popoverItemsOf(surfaces, "more").map((item) => [item.text, item.disabled, item.note]),
    [["章节音频", false, ""]]);
});

// ── ② 两个分支都不过桥 ────────────────────────────────────────────────────

test("AC-21.1 ② 点击分支: wireActions 里 open-chapter-audio 在 view-doc 之前、调 openChapterAudioFor(node),分支内没有 postAction(", () => {
  const wire = STAGE_NODE_SRC.slice(
    STAGE_NODE_SRC.indexOf("function wireActions"), STAGE_NODE_SRC.indexOf("function openComposer"));
  const at = wire.indexOf('kind0 === "open-chapter-audio"');
  assert.ok(at >= 0, "点击分支在案");
  assert.ok(at < wire.indexOf('kind0 === "view-doc"'), "在 view-doc 分支之前");
  const branch = wire.slice(at, wire.indexOf('kind0 === "view-doc"'));
  assert.match(branch, /openChapterAudioFor\(node\);\s*return;/);
  assert.doesNotMatch(branch, /postAction\(/);
});

test("AC-21.1 ② 右键分支: 菜单里 open-chapter-audio 调 openChapterAudioFor(this)(包在 try/catch 里),到 workbench-open-studio 分支之间不过桥;import 是单行", () => {
  const menu = STAGE_NODE_SRC.slice(
    STAGE_NODE_SRC.indexOf("getExtraMenuOptions"), STAGE_NODE_SRC.indexOf("onNodeCreated"));
  const from = menu.indexOf('action.kind === "open-chapter-audio"');
  const to = menu.indexOf('action.kind === "workbench-open-studio"');
  assert.ok(from > 0, "右键分支在案");
  assert.ok(to > from, "分支落在 open-workbench 之后、workbench-open-studio 之前");
  const branch = menu.slice(from, to);
  assert.match(branch, /try \{\s*openChapterAudioFor\(this\);\s*\} catch \(error\) \{/);
  assert.doesNotMatch(branch, /postAction\(/);
  // 右键项文案照既有格式「漫影 · <标签>」
  assert.match(branch, /content: `漫影 · \$\{action\.label\}`/);
  // 新 import 单行(三件 vm 装载件用 /^import .*;$/gm 剥 import 行,多行剥不掉)
  assert.match(STAGE_NODE_SRC,
    /^import \{ openChapterAudioFor, chapterAudioOnSnapshot \} from "\.\/stage-ui\/chapter-audio\.js";$/m);
  assert.equal((STAGE_NODE_SRC.match(/from "\.\/stage-ui\/chapter-audio\.js"/g) || []).length, 1,
    "只 import 一次");
  assert.doesNotMatch(STAGE_NODE_SRC, /^import \{[^}\n]*$/m, "没有开了花括号不在同一行收尾的 import");
});

// ── ③ 轮询守卫与派发 ──────────────────────────────────────────────────────

test("AC-21.1 ③ 轮询守卫与派发(源文本·本包新增): installQueuePoller 认面板探针,回调末尾把整份快照交给 chapterAudioOnSnapshot(data) 且带缺席守卫", () => {
  const poller = fnBody(STAGE_NODE_SRC, "installQueuePoller");
  assert.match(poller, /\[data-live="chapter-audio"\]/);
  assert.match(poller, /chapterAudioOnSnapshot\(data\)/);
  assert.match(poller, /if \(typeof chapterAudioOnSnapshot === "function"\) chapterAudioOnSnapshot\(data\);/);
  // 派发在 applyLastActions(data) 之后
  assert.ok(poller.indexOf("chapterAudioOnSnapshot(data)") > poller.indexOf("applyLastActions(data)"));
});

test("AC-21.1 ③ 轮询守卫(只钉不回退·既有两个探针): 队列活位与已提交反馈行两个探针还在——改前就绿,靠突变见红", () => {
  const poller = fnBody(STAGE_NODE_SRC, "installQueuePoller");
  assert.match(poller, /data-live="queue"/);
  assert.match(poller, /ms-action-note\[data-state="submitted"\]/);
});

test("AC-21.1 ③ 轮询节奏(只钉不回退·间隔与定时器): 间隔字面量 }, 2000); 还在,全件 setInterval( 恒一处——改前就绿,靠突变见红", () => {
  const poller = fnBody(STAGE_NODE_SRC, "installQueuePoller");
  assert.match(poller, /\}, 2000\);/);
  assert.equal((STAGE_NODE_SRC.match(/setInterval\(/g) || []).length, 1);
});

const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));
/** 让出事件循环几轮,等未 await 的链(取数 → 回执 → 再读快照 → 重画)收尾 */
async function settle(turns = 8) {
  for (let turn = 0; turn < turns; turn += 1) await nextTurn();
}

/** 装一份 stage-node.js 进 vm 上下文(三件既有装载件同款:剥掉 import 行后整件跑);
 *  上下文里默认没有 chapterAudioOnSnapshot——要挂由 hooks 给。 */
async function loadStageNodeVm(snapshot, hooks = {}) {
  const jsdom = await import("jsdom");
  const JSDOM = jsdom.JSDOM ?? jsdom.default?.JSDOM;
  const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "http://canvas.test/" });
  const win = dom.window;
  win.app = { canvas: { graph: { _nodes: [] } } };
  const extensions = [];
  const ticks = [];
  const fetched = [];
  const ui = { key: "test", render: () => "" };
  const context = vm.createContext({
    window: win, document: win.document, Element: win.Element,
    postAction() {}, openDetail() {}, myPrompt: async () => null, myToast() {},
    localStorage: { getItem: () => null, setItem() {} },
    onMarkdownReady() {}, renderMarkdown: (markdown) => markdown,
    openStagePopover() {}, closeStagePopover() {}, syncStagePopover() {},
    popoverItemsOf, resolveStageSurfaces, runningSignalOf,
    app: { registerExtension: (extension) => extensions.push(extension), canvas: {} },
    THEME: {}, CINEMA_TOKENS: { status: {} }, SIZE: { hardMax: 760, defaultSize: 520 },
    esc: (value) => String(value ?? ""),
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    workbenchAvailability: () => ({ available: true }), WORKBENCH_UNAVAILABLE_TEXT: "", openWorkbench() {},
    openDocEditor() {}, openDocView() {}, openFinalVideo() {},
    scriptUI: ui, directorPlanUI: ui, assetsUI: ui, storyboardTableUI: ui,
    storyboardPanelUI: ui, shotProductionUI: ui, workbenchUI: ui,
    BRIDGE_URL: "http://bridge.test",
    bridgeFetch: async (url) => { fetched.push(String(url)); return { ok: true, json: async () => snapshot() }; },
    CustomEvent: win.CustomEvent,
    setInterval: (callback) => { ticks.push(callback); return 1; },
    ...hooks,
  });
  vm.runInContext(STAGE_NODE_SRC.replace(/^import .*;$/gm, ""), context);
  return { win, doc: win.document, extensions, ticks, fetched };
}

test("AC-21.1 ③ 轮询守卫与派发(行为): 面板在场时轮询那一拍才取数,并把整份快照原样交给 chapterAudioOnSnapshot;上下文里没有这个名字时那一拍照过(不抛)", async () => {
  const snapshot = () => ({ currentEpisodeId: "chapter-001", shots: [], queue: [],
    lastActions: [], audio: { manifestReady: true } });
  // 上下文里没有派发出口(三件 vm 装载件同款):面板探针在场、那一拍走完不抛
  const bare = await loadStageNodeVm(snapshot);
  await bare.extensions[0].setup();
  bare.doc.body.innerHTML = '<div data-live="chapter-audio"></div>';
  bare.ticks[0]();
  await settle();
  assert.equal(bare.fetched.length, 1, "探针在场=那一拍取数");
  // 挂了出口:整份快照原样交到
  const received = [];
  const hooked = await loadStageNodeVm(snapshot, { chapterAudioOnSnapshot: (data) => received.push(data) });
  await hooked.extensions[0].setup();
  hooked.doc.body.innerHTML = '<div data-live="chapter-audio"></div>';
  hooked.ticks[0]();
  await settle();
  assert.equal(received.length, 1, "派发到了");
  assert.deepEqual(received[0], snapshot());
  assert.equal(hooked.fetched.length, 1);
  // 面板关了、也没有在途动作与队列活位:照旧空转不取数
  hooked.doc.body.innerHTML = "";
  hooked.ticks[0]();
  await settle();
  assert.equal(hooked.fetched.length, 1, "探针不在场=空转");
});

// ── ④ audioPanelHTML:锚表驱动 ────────────────────────────────────────────

test("锚表自检: A 部分三十五个值(动作 13、输入 18、显示 4),编号 A01–A27 连号,标记值不重复;载荷键十一个都在表里", () => {
  assert.equal(ANCHORS.length, 35);
  assert.deepEqual([ofFamily("act").length, ofFamily("field").length, ofFamily("ui").length], [13, 18, 4]);
  assert.equal(new Set(ANCHORS.map((row) => row[2])).size, 35);
  assert.deepEqual([...new Set(ANCHORS.map((row) => row[0]))],
    Array.from({ length: 27 }, (unused, index) => `A${String(index + 1).padStart(2, "0")}`));
  for (const key of PAYLOAD_KEYS) assert.ok(ofFamily("field").includes(key), key);
});

test("AC-21.2 ④(a) 闭集: 全开夹具 F0 下三族标记的取值全集恰等于锚表的 35 个值——多一个、少一个都红", () => {
  const html = audio.audioPanelHTML(F0, F0_LOCAL());
  assert.match(html, /^<div[^>]*\sdata-live="chapter-audio"/, "面板根带在场标记");
  assert.deepEqual(sorted([...new Set(markersOf(html).map(([family, value]) => `${family}:${value}`))].map((row) => row.split(":"))),
    sorted(allKeys()));
});

test("AC-21.2 ④(b) 各恰一次: F0 下 35 个值各恰一次;两条绑定→十一个数值键各两次、其余不变;没有绑定→十一个数值键零次", () => {
  const once = F0.bindings[0];
  const two = fixture({ bindings: [once, { ...clone(once), role: "ambience", bindingId: "b-2" }] });
  const none = fixture({ bindings: [] });
  for (const key of allKeys()) {
    const numeric = PAYLOAD_KEYS.includes(key[1]);
    assert.equal(countOf(audio.audioPanelHTML(F0, F0_LOCAL()), key), 1, `F0:${key[1]}`);
    assert.equal(countOf(audio.audioPanelHTML(two, F0_LOCAL()), key), numeric ? 2 : 1, `两条绑定:${key[1]}`);
    assert.equal(countOf(audio.audioPanelHTML(none, F0_LOCAL()), key), numeric ? 0 : 1, `没有绑定:${key[1]}`);
  }
  // 两个候选→「绑定为背景音乐」两枚
  const twoCandidates = fixture({}, {}, {}, {
    candidates: [F0.batch.candidates[0], { index: 2, filename: "cand-2.flac", durationSeconds: 80, seed: 44 }],
  });
  assert.equal(countOf(audio.audioPanelHTML(twoCandidates, F0_LOCAL()), ["act", "bind-batch"]), 2);
  // 纯函数:不改入参
  const frozen = JSON.parse(JSON.stringify([F0, F0_LOCAL()]));
  audio.audioPanelHTML(frozen[0], frozen[1]);
  assert.deepEqual(frozen, [F0, F0_LOCAL()]);
});

const UNKNOWN_KEYS = [
  ["ui", "status"], ["act", "import-bgm"], ["act", "import-ambience"], ["act", "toggle-generate"],
  ["field", "style"], ["field", "lyrics"], ["act", "run-single"], ["act", "collapse"], ["act", "run-score"],
  ["field", "count"], ["act", "run-batch"], ["field", "assetId"], ["act", "refresh-assets"],
  ["field", "coverStyle"], ["field", "coverLyrics"], ["act", "run-cover"], ["ui", "error"],
];
test("AC-21.2 ④ 没有快照(快照里没有音频块=未知态): 没有谱、没有候选、没有绑定卡;两枚导入与本地生成灰显(未就绪),参考曲与生成翻唱灰显(没有资产、没有选中项),其余照常", () => {
  const unknownDisabled = [
    ["act", "import-bgm"], ["act", "import-ambience"], ["act", "toggle-generate"], ["field", "assetId"], ["act", "run-cover"],
  ];
  for (const state of [null, undefined]) {
    const html = audio.audioPanelHTML(state, { open: true, abcText: "", scoreCleared: false });
    assert.deepEqual(sorted(markersOf(html)), sorted(UNKNOWN_KEYS));
    assert.deepEqual(sorted(disabledOf(html)), sorted(unknownDisabled));
    assert.match(html, /共 0 条/);
  }
  // 键被改坏也不抛:类型不对的段一律按缺省算
  const junk = audio.audioPanelHTML({ bindings: "x", batch: 3, score: [], cover: null, defaults: "y" }, { open: true });
  assert.deepEqual(sorted(markersOf(junk)), sorted(UNKNOWN_KEYS));
  const collapsedUnknown = audio.audioPanelHTML(null, { open: false, abcText: "", scoreCleared: false });
  assert.deepEqual(sorted(markersOf(collapsedUnknown)), sorted([
    ["ui", "status"], ["act", "import-bgm"], ["act", "import-ambience"], ["act", "toggle-generate"], ["ui", "error"],
  ]));
});

test("AC-21.2 ④ 生成面板收起: 只剩状态行、导入行、绑定卡与错误行(生成面板里的键都不出)", () => {
  const html = audio.audioPanelHTML(F0, { open: false, abcText: "X:1\n", scoreCleared: false });
  assert.deepEqual(sorted(markersOf(html)), sorted([
    ["ui", "status"], ["act", "import-bgm"], ["act", "import-ambience"], ["act", "toggle-generate"], ["ui", "error"],
    ...PAYLOAD_KEYS.map((key) => ["field", key]),
  ]));
});

test("AC-21.2 ④ 数值换算与转义: 秒位取微秒除一百万、毫秒位取微秒除一千;名字与状态句里的尖括号引号转义", () => {
  const html = audio.audioPanelHTML(F0, F0_LOCAL());
  const valueOf = (key) => tagOf(html, ["field", key]).match(/\svalue="([^"]*)"/)[1];
  assert.deepEqual(PAYLOAD_KEYS.map((key) => (key === "ducking.enabled" ? "checked" : valueOf(key))), [
    "0.000", "0.000", "60.000", "0.800", "2.000", "3.000", "1.000", "checked", "-12", "50", "400",
  ]);
  assert.match(tagOf(html, ["field", "ducking.enabled"]), /\stype="checkbox"[^>]*\schecked/);
  assert.match(tagOf(html, ["field", "ducking.enabled"]), /\stype="checkbox"/);
  const evil = audio.audioPanelHTML(fixture({
    status: '已<加载>"', error: "<script>alert(1)</script>",
    bindings: [{ ...clone(F0.bindings[0]), role: 'x" onclick="evil' }],
  }, { assets: [{ id: 'a"><x>', name: '<b>名</b>' }], error: "<i>坏</i>" }), F0_LOCAL());
  assert.doesNotMatch(evil, /<script>alert|<b>名|<i>坏|onclick="evil"/);
  assert.match(evil, /&lt;script&gt;alert/);
});

test("AC-21.2 版面: 纵向排的字段盒(风格、歌词槽、谱文本、翻唱两个文本域)没有写死的 flex 基准;两个下拉所在的内联字段是 0 1 auto", async () => {
  const fx = await mountPanel();
  try {
    await fx.open(ORIGIN, { expand: true });
    const flexOf = (key) => fx.win.getComputedStyle(fx.el(["field", key]).closest(".ca-field")).getPropertyValue("flex");
    for (const key of ["style", "lyrics", "abcText", "coverStyle", "coverLyrics"]) {
      assert.equal(flexOf(key), "", `${key} 的字段盒不吃 280px 那一档(纵向排,高度跟内容走)`);
    }
    for (const key of ["count", "assetId"]) {
      assert.equal(flexOf(key), "0 1 auto", `${key}(下拉所在的内联字段)照旧是 0 1 auto`);
    }
  } finally { fx.restore(); }
});

test("AC-21.2 版面: 按键行是弹性行——面板里每个 .ca-row 算过样式的 display 都是 flex(导入行与裸 div 的单发、出谱、抽卡、翻唱两行);张数、参考曲两个下拉是行里不伸长的内联字段、下拉最长 480px,宽度按内容走、不撑满整行(这里量的是算过样式;真实宽度另在无头 Chrome 里量)", async () => {
  const fx = await mountPanel();
  try {
    await fx.open(ORIGIN, { expand: true });
    const rows = [...fx.doc.querySelectorAll(".ca-row")];
    assert.equal(rows.length, 6, "导入行 + 单发、出谱、抽卡、翻唱两处,共六行");
    rows.forEach((row, i) => {
      assert.equal(fx.win.getComputedStyle(row).display, "flex",
        `第 ${i + 1} 行(<${row.tagName.toLowerCase()} class="${row.className}">) 是弹性行`);
    });
    for (const key of ["count", "assetId"]) {
      const box = fx.el(["field", key]).closest(".ca-field");
      assert.equal(box.parentElement.classList.contains("ca-row"), true, `${key} 的字段盒是弹性行的直接子元素`);
      assert.equal(fx.win.getComputedStyle(box).flex, "0 1 auto", `${key} 的字段盒在行里不伸长(宽度按内容走)`);
      assert.equal(fx.win.getComputedStyle(fx.el(["field", key])).maxWidth, "480px", `${key} 的下拉最长 480px`);
    }
  } finally { fx.restore(); }
});

/** 禁用条件逐行(详设 §3.3 的表十六行)。每行的禁用全集是照那张表逐键读出来的:
 *  期望栏点名的键必须禁用,没点名的键必须照 F0 可用。 */
const IMP = [["act", "import-bgm"], ["act", "import-ambience"]];
const TOG = [["act", "toggle-generate"]];
const STY = [["field", "style"], ["field", "lyrics"]];
const RUN1 = [["act", "run-single"]];
const COL = [["act", "collapse"]];
const SCORE_KEYS = [["act", "run-score"], ["act", "render-by-score"], ["act", "clear-score"], ["field", "abcText"]];
const CNT = [["field", "count"]];
const RUNB = [["act", "run-batch"]];
const PICK = [["act", "bind-batch"], ["act", "discard-batch"]];
const AST = [["field", "assetId"]];
const REF = [["act", "refresh-assets"]];
const CST = [["field", "coverStyle"], ["field", "coverLyrics"]];
const RUNC = [["act", "run-cover"]];
const NUM = PAYLOAD_KEYS.map((key) => ["field", key]);
/** 判据里含「写入中」的全部键 */
const BUSY_ALL = [...IMP, ...TOG, ...RUN1, ...SCORE_KEYS, ...RUNB, ...PICK, ...AST, ...REF, ...RUNC, ...NUM];
/** 判据里含「生成中」(单发/出谱/按谱渲染/抽卡在途)的全部键 */
const GEN_ALL = [...TOG, ...STY, ...RUN1, ...COL, ...SCORE_KEYS, ...CNT, ...RUNB, ...AST, ...REF, ...RUNC];
/** 只看翻唱在途的键 */
const COVER_ALL = [...AST, ...REF, ...CST, ...RUNC];

const DISABLE_ROWS = [
  { name: "行 1 导入两键·未就绪(行 2 的「上行再加」:本地生成那枚一起灰)", state: fixture({ manifestReady: false }),
    disabled: [...IMP, ...TOG] },
  { name: "写入中(行 1、2、4、6、7、8、10、11、12、13、15、16 的「写入中」夹具):判据含写入中的键全灰,其余照常",
    state: fixture({ busy: true }), disabled: BUSY_ALL, enabled: [...STY, ...COL, ...CNT, ...CST] },
  { name: "生成中(行 2、3、4、5、6、9、10、12、13、15 的「生成中」夹具):判据含生成中的键全灰,只看翻唱在途的键照常",
    state: fixture({ generating: GENERATING }), disabled: GEN_ALL, enabled: [...CST] },
  { name: "行 3、5、9 反向·翻唱在途加写入中:风格、歌词槽、收起、抽卡张数不带", state: fixture({ busy: true }, { phase: "generating" }),
    disabled: [...BUSY_ALL, ...CST], enabled: [...STY, ...COL, ...CNT] },
  { name: "行 4、12、13、14、15·翻唱在途", state: fixture({}, { phase: "generating" }), disabled: COVER_ALL },
  { name: "行 14 反向·生成中时翻唱两个文本域不带", state: fixture({ generating: GENERATING }),
    disabled: GEN_ALL, enabled: [...CST] },
  { name: "行 6、8·出谱中", state: fixture({}, {}, { phase: "scoring" }), disabled: SCORE_KEYS },
  { name: "行 6、8·按谱渲染中", state: fixture({}, {}, { phase: "rendering" }), disabled: SCORE_KEYS },
  { name: "行 7、8 出现条件·本地谱文本去空白后为空:四个都不出", state: fixture(), local: { abcText: "  \n " }, disabled: [],
    absent: [["act", "render-by-score"], ["act", "clear-score"], ["field", "abcText"], ["ui", "score-preview"]] },
  { name: "行 11 出现条件·不在点选期:三个都不出", state: fixture({}, {}, {}, { phase: "idle" }), disabled: [],
    absent: [["act", "bind-batch"], ["act", "discard-batch"], ["ui", "batch-candidates"]] },
  { name: "行 12、15·没有可选音频资产", state: fixture({}, { assets: [] }), disabled: [...AST, ...RUNC] },
  { name: "行 15·没有选中的参考曲", state: fixture({}, { selectedAssetId: null }), disabled: [...RUNC],
    enabled: [...AST, ...REF, ...CST] },
  { name: "行 15·画布本地选了参考曲(WP-3 卡点 1):宿主没有选中项也可点", state: fixture({}, { selectedAssetId: null }),
    local: { assetId: "asset-1" }, disabled: [], enabled: [...RUNC] },
];
for (const row of DISABLE_ROWS) {
  test(`AC-21.2 ④(c) 禁用逐行·${row.name}`, () => {
    const html = audio.audioPanelHTML(row.state, { ...F0_LOCAL(), ...(row.local || {}) });
    for (const key of row.absent || []) assert.equal(tagOf(html, key), null, `${key[1]} 不该出现`);
    for (const key of row.disabled) {
      const tag = tagOf(html, key);
      assert.ok(tag, `${key[1]} 在输出里`);
      assert.ok(isDisabled(tag), `${key[1]} 应禁用`);
    }
    // 期望栏没点名的键都照 F0 可用(禁用全集逐键相等)
    assert.deepEqual(sorted(disabledOf(html)), sorted(row.disabled));
    for (const key of row.enabled || []) assert.ok(!isDisabled(tagOf(html, key)), `${key[1]} 应可用`);
  });
}

test("独立评审点③ 给人看的字: 面板全开输出里(标记属性除外)没有 BGM / ducking / reduction;候选行的键名是「绑定为背景音乐」", () => {
  const html = audio.audioPanelHTML(F0, F0_LOCAL());
  const visible = html.replace(/\sdata-[\w-]+="[^"]*"/g, ""); // 标记类属性不算给人看的字
  assert.doesNotMatch(visible, /BGM|ducking|reduction/i);
  for (const word of ["导入背景音乐", "导入环境声", "本地生成背景音乐", "开始生成并绑定", "绑定为背景音乐", "生成翻唱并绑定",
    "源起点", "章节起点", "时长", "音量", "淡入", "淡出", "包络增益", "对白闪避", "压低量", "起压", "释放"]) {
    assert.ok(visible.includes(word), word);
  }
});

// ── ⑤ mapAudioAction 与暂存件 ─────────────────────────────────────────────

const STYLE_HINT = "请先填写风格描述";
const COVER_STYLE_HINT = "请先填写翻唱新风格描述";
const NO_ASSET_HINT = "请先选择翻唱参考曲";
const CTX = { projectId: "p1", episodeId: "chapter-001" };
const TYPED = { style: "  guzheng, slow  ", lyrics: "[intro]\n[verse]", abcText: "  X:1\nT:改过的谱\n  ",
  coverStyle: "piano cover", coverLyrics: "", assetId: "asset-1" };

test("AC-21.2 ⑤ mapAudioAction 纯函数面(表驱动): 六个种类各自的 note 与暂存件;三个本地键不过桥", () => {
  const map = (act, extra = {}) => audio.mapAudioAction({ act, ...CTX, ...extra });
  // 导入:动作 note 是角色,不发暂存
  assert.deepEqual(map("import-bgm"), { kind: "chapter-audio-import", note: "bgm", stash: null });
  assert.deepEqual(map("import-ambience"), { kind: "chapter-audio-import", note: "ambience", stash: null });
  // 五种生成模式:都是暂存件(note 由暂存路由回的 saveId 填,这里留空)
  const base = { kind: "chapter-audio-generate", note: "" };
  assert.deepEqual(map("run-single", { fields: TYPED }), { ...base,
    stash: { ...CTX, mode: "single", style: TYPED.style, lyrics: TYPED.lyrics } });
  assert.deepEqual(map("run-score", { fields: TYPED }), { ...base,
    stash: { ...CTX, mode: "score", style: TYPED.style, lyrics: TYPED.lyrics } });
  assert.deepEqual(map("render-by-score", { fields: TYPED }), { ...base,
    stash: { ...CTX, mode: "render-by-score", style: TYPED.style, lyrics: TYPED.lyrics, abcText: "X:1\nT:改过的谱" } });
  for (const count of [2, 4, 8]) {
    assert.deepEqual(map("run-batch", { fields: { ...TYPED, count } }), { ...base,
      stash: { ...CTX, mode: "batch", style: TYPED.style, lyrics: TYPED.lyrics, count } });
  }
  assert.deepEqual(map("run-cover", { fields: TYPED }), { ...base,
    stash: { ...CTX, mode: "cover", style: "piano cover", lyrics: "", assetId: "asset-1" } });
  // 绑定候选:note 是该候选的种子号(十进制整数字符串),不发暂存
  assert.deepEqual(map("bind-batch", { seed: 43 }), { kind: "chapter-audio-bind-batch", note: "43", stash: null });
  assert.deepEqual(map("bind-batch", { seed: "44" }), { kind: "chapter-audio-bind-batch", note: "44", stash: null });
  // 数值修改:note 是 JSON,单键(秒、毫秒不换算;开关是布尔)
  for (const key of PAYLOAD_KEYS) {
    const value = key === "ducking.enabled" ? false : 1.5;
    assert.deepEqual(map("update", { role: "bgm", key, value }), { kind: "chapter-audio-update",
      note: JSON.stringify({ role: "bgm", patch: { [key]: value } }), stash: null });
  }
  assert.deepEqual(map("update", { role: "ambience", key: "volume", value: 0.33 }),
    { kind: "chapter-audio-update", note: '{"role":"ambience","patch":{"volume":0.33}}', stash: null });
  // 清空抽卡结果、刷新资产:note 是空串,不发暂存
  assert.deepEqual(map("discard-batch"), { kind: "chapter-audio-discard-batch", note: "", stash: null });
  assert.deepEqual(map("refresh-assets"), { kind: "chapter-audio-refresh-assets", note: "", stash: null });
  // 三个本地键:不过桥、不发暂存
  for (const act of ["toggle-generate", "collapse", "clear-score"]) assert.deepEqual(map(act), { local: true });
  assert.equal(map("no-such-act"), null);
});

test("AC-21.2 ⑤ 本地拦下(mapAudioAction): 风格为空不暂存;翻唱新风格为空、没选参考曲也不暂存", () => {
  const map = (act, extra = {}) => audio.mapAudioAction({ act, ...CTX, ...extra });
  for (const act of ["run-single", "run-score", "render-by-score", "run-batch"]) {
    assert.deepEqual(map(act, { fields: { ...TYPED, style: "   " } }), { blocked: STYLE_HINT }, act);
  }
  assert.deepEqual(map("run-cover", { fields: { ...TYPED, coverStyle: " " } }), { blocked: COVER_STYLE_HINT });
  assert.deepEqual(map("run-cover", { fields: { ...TYPED, assetId: "" } }), { blocked: NO_ASSET_HINT });
  // 歌词为空照空发(回退在宿主)
  assert.equal(map("run-single", { fields: { ...TYPED, lyrics: "" } }).stash.lyrics, "");
});

// 行为例的夹具与替身(真 DOM + fetch 替身;零真盘、零真网络)
const SNAPSHOT = (audioBlock = F0, extra = {}) => ({ currentEpisodeId: "chapter-001", shots: [], queue: [], audio: audioBlock, ...extra });
const ORIGIN = { originProjectId: "p1", originEpisodeId: "chapter-001" };

let mountSeq = 0;
/** 装真 DOM(jsdom)并重装一份 chapter-audio.js(每次换查询串=新模块实例,模块级状态不串例)。
 *  fetch 替身记下:暂存路由收到的入参(calls.stashes / calls.stashRequests)、动作路由收到的请求体
 *  (calls.actions)、读了几次快照(calls.snapshots)。回执环由替身代发:动作一到即视作宿主处理完那条
 *  (onAction 可改回执的 ok / message;noReceipt=永不见回执;holdAction=动作请求悬着,由例手动放行)。 */
async function mountPanel({ snapshot = SNAPSHOT(), onAction, noReceipt = false, holdAction = false, actionStatus = 200 } = {}) {
  const jsdom = await import("jsdom");
  const JSDOM = jsdom.JSDOM ?? jsdom.default?.JSDOM;
  const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "http://canvas.test/" });
  const win = dom.window;
  win.MY_BRIDGE_URL = "http://bridge.test";
  win.MY_BRIDGE_TOKEN = "test-token";
  const prev = { document: globalThis.document, window: globalThis.window, fetch: globalThis.fetch };
  globalThis.document = win.document;
  globalThis.window = win;
  const calls = { stashes: [], stashRequests: [], actions: [], snapshots: 0 };
  const receipts = [];
  let saveSeq = 0;
  let releaseAction = null;
  const snapshotOf = () => (typeof snapshot === "function" ? snapshot(calls) : snapshot);
  const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  globalThis.fetch = async (url, init = {}) => {
    const { pathname } = new URL(String(url), "http://canvas.test");
    if (pathname === "/comfy/bridge/storyboards") {
      calls.snapshots += 1;
      return reply({ ...snapshotOf(), lastActions: noReceipt ? [] : receipts.map((item) => ({ ...item })) });
    }
    if (pathname === "/comfy/bridge/stage/chapter-audio") {
      const body = JSON.parse(init.body);
      calls.stashes.push(body);
      calls.stashRequests.push(`${init.method} ${pathname}`);
      const saveId = `save-${++saveSeq}`;
      receipts.push({ kind: "chapter-audio-generate", note: saveId, ok: true, message: "", at: 0 });
      return reply({ saveId, bytes: 1 });
    }
    if (pathname === "/comfy/bridge/actions") {
      const body = JSON.parse(init.body);
      calls.actions.push(body);
      if (holdAction) await new Promise((resolve) => { releaseAction = resolve; });
      const note = body.note || "";
      const verdict = { ok: true, message: "", ...(onAction ? onAction(body) : {}) };
      const open = receipts.find((item) => item.kind === body.kind && item.note === note);
      if (actionStatus >= 400) return reply({ error: "宿主侧出错" }, actionStatus);
      if (open) Object.assign(open, verdict, { at: Date.now() });
      else receipts.push({ kind: body.kind, note, ...verdict, at: Date.now() });
      return reply({ id: receipts.length, kind: body.kind, duplicate: false });
    }
    return reply({ error: "not found" }, 404);
  };
  const mod = await import(/* @vite-ignore */ `./chapter-audio.js?case=${++mountSeq}`);
  const doc = win.document;
  const q = (selector) => doc.querySelector(selector);
  const selectorOf = ([family, value]) => `[${ATTR[family]}="${value}"]`;
  const all = (key) => [...doc.querySelectorAll(selectorOf(key))];
  const restore = () => {
    try { mod.closeChapterAudio(); } catch (error) { /* 已关 */ }
    globalThis.fetch = prev.fetch;
    if (prev.document === undefined) delete globalThis.document; else globalThis.document = prev.document;
    if (prev.window === undefined) delete globalThis.window; else globalThis.window = prev.window;
  };
  const fx = {
    mod, win, doc, calls, restore, settle,
    root: () => q('[data-live="chapter-audio"]'),
    /** 开面板(expand=true 再点一下「本地生成背景音乐」把生成面板展开——旧页与画布都缺省收着) */
    open: async (properties = ORIGIN, { expand = false } = {}) => {
      const opened = mod.openChapterAudioFor({ properties: { myOriginProjectId: properties.originProjectId, myOriginEpisodeId: properties.originEpisodeId } });
      await settle();
      if (expand) await fx.click(["act", "toggle-generate"]);
      return opened;
    },
    el: (key, nth = 0) => all(key)[nth] || null,
    push: async (data) => { mod.chapterAudioOnSnapshot(data); await settle(); },
    click: async (key, nth = 0) => {
      const el = all(key)[nth];
      assert.ok(el, `${key[1]} 第 ${nth} 枚在场`);
      el.click();
      await settle();
      return el;
    },
    type: async (key, value, nth = 0) => {
      const el = all(key)[nth];
      assert.ok(el, `${key[1]} 第 ${nth} 枚在场`);
      el.focus();
      el.value = value;
      el.dispatchEvent(new win.Event("input", { bubbles: true }));
      await nextTurn();
      return el;
    },
    change: async (key, value) => {
      const el = fx.el(key);
      assert.ok(el, `${key[1]} 在场`);
      if (typeof value === "boolean") el.checked = value; else el.value = value;
      el.dispatchEvent(new win.Event("change", { bubbles: true }));
      await settle();
      return el;
    },
    blur: async (key, nth = 0) => {
      const el = all(key)[nth];
      assert.ok(el, `${key[1]} 第 ${nth} 枚在场`);
      el.focus();
      el.dispatchEvent(new win.FocusEvent("focusout", { bubbles: true }));
      await settle();
      return el;
    },
    notice: () => q('[data-audio-ui="error"]')?.textContent ?? "",
    release: () => { releaseAction?.(); releaseAction = null; },
  };
  return fx;
}

test("AC-21.2 ⑤ 导入: 点「导入背景音乐」「导入环境声」→ 动作 chapter-audio-import,note 是 bgm / ambience;不发暂存", async () => {
  const fx = await mountPanel();
  try {
    assert.equal(await fx.open(), true);
    await fx.click(["act", "import-bgm"]);
    await fx.click(["act", "import-ambience"]);
    assert.deepEqual(fx.calls.actions, [
      { kind: "chapter-audio-import", note: "bgm", ...ORIGIN },
      { kind: "chapter-audio-import", note: "ambience", ...ORIGIN },
    ]);
    assert.deepEqual(fx.calls.stashes, []);
  } finally { fx.restore(); }
});

/** 五种生成模式:点了各暂存一次 → 动作 note 是暂存回的 saveId */
const GENERATE_CASES = [
  { name: "单发", act: "run-single", select: null,
    stash: (typed) => ({ mode: "single", style: typed.style, lyrics: typed.lyrics }) },
  { name: "出谱", act: "run-score", select: null,
    stash: (typed) => ({ mode: "score", style: typed.style, lyrics: typed.lyrics }) },
  { name: "按谱渲染", act: "render-by-score", select: null,
    stash: (typed) => ({ mode: "render-by-score", style: typed.style, lyrics: typed.lyrics, abcText: "X:1\nT:改过的谱" }) },
  { name: "抽卡(下拉选 8)", act: "run-batch", select: [["field", "count"], "8"],
    stash: (typed) => ({ mode: "batch", style: typed.style, lyrics: typed.lyrics, count: 8 }) },
  { name: "翻唱(风格与歌词取翻唱两个文本域,参考曲取下拉)", act: "run-cover", select: null,
    stash: () => ({ mode: "cover", style: "piano cover", lyrics: "", assetId: "asset-1" }) },
];
for (const item of GENERATE_CASES) {
  test(`AC-21.2 ⑤ 生成·${item.name}: 暂存 POST /comfy/bridge/stage/chapter-audio 一次(身份取自开面板时的上下文),动作 note 是暂存回的 saveId`, async () => {
    const fx = await mountPanel();
    try {
      await fx.open(ORIGIN, { expand: true });
      await fx.type(["field", "style"], TYPED.style);
      await fx.type(["field", "lyrics"], TYPED.lyrics);
      await fx.type(["field", "abcText"], TYPED.abcText);
      await fx.type(["field", "coverStyle"], TYPED.coverStyle);
      await fx.type(["field", "coverLyrics"], TYPED.coverLyrics);
      if (item.select) await fx.change(...item.select);
      await fx.click(["act", item.act]);
      assert.deepEqual(fx.calls.stashes, [{ projectId: "p1", episodeId: "chapter-001", ...item.stash(TYPED) }]);
      assert.deepEqual(fx.calls.stashRequests, ["POST /comfy/bridge/stage/chapter-audio"]);
      assert.equal(fx.calls.actions.length, 1, "只发一次动作");
      const action = fx.calls.actions[0];
      assert.equal(action.kind, "chapter-audio-generate");
      assert.match(action.note, /^save-\d+$/, "note 是暂存回的 saveId");
      assert.equal(action.originProjectId, "p1");
      assert.equal(action.originEpisodeId, "chapter-001");
    } finally { fx.restore(); }
  });
}

test("AC-21.2 ⑤ 抽卡张数: 下拉是 2 / 4 / 8 三档,缺省 4;选中的数进暂存件", async () => {
  const fx = await mountPanel();
  try {
    await fx.open(ORIGIN, { expand: true });
    const select = fx.el(["field", "count"]);
    assert.deepEqual([...select.options].map((option) => option.value), ["2", "4", "8"]);
    assert.equal(select.value, "4");
    assert.equal(fx.doc.querySelectorAll('[data-audio-field="count"]').length, 1, "下拉恰一个");
    await fx.type(["field", "style"], "guzheng");
    await fx.click(["act", "run-batch"]);
    assert.equal(fx.calls.stashes[0].count, 4);
  } finally { fx.restore(); }
});

test("AC-21.2 ⑤ 选完参考曲、换完抽卡张数不用等下一份快照: 下拉的 change 之后当场重画——「生成翻唱并绑定」当场亮、批量抽卡的键文当场换(宿主没有选中项时)", async () => {
  const fx = await mountPanel({ snapshot: SNAPSHOT(fixture({}, { selectedAssetId: null })) });
  try {
    await fx.open(ORIGIN, { expand: true });
    assert.equal(fx.el(["act", "run-cover"]).disabled, true, "前提:宿主没有选中项,键是灰的");
    assert.match(fx.el(["act", "run-batch"]).textContent, /批量抽卡 4 连抽/);
    const before = fx.calls.snapshots;
    await fx.change(["field", "assetId"], "asset-1");
    assert.equal(fx.calls.snapshots, before, "期间没有新快照(不等轮询那一拍)");
    assert.equal(fx.el(["act", "run-cover"]).disabled, false, "选完当场亮");
    assert.equal(fx.el(["field", "assetId"]).value, "asset-1", "选中的那条还选着");
    await fx.change(["field", "count"], "8");
    assert.match(fx.el(["act", "run-batch"]).textContent, /批量抽卡 8 连抽/, "张数换了,键文当场换");
    assert.equal(fx.el(["field", "count"]).value, "8");
    assert.equal(fx.calls.snapshots, before);
  } finally { fx.restore(); }
});

test("AC-21.2 参考曲失效或手动取消选择后，不能用旧选择或另一首宿主曲提交翻唱", async () => {
  const two = SNAPSHOT(fixture({}, { assets: [...F0.cover.assets, { id: "asset-2", name: "second.wav" }] }));
  const fx = await mountPanel({ snapshot: two });
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.type(["field", "coverStyle"], TYPED.coverStyle);
    const selected = () => fx.el(["field", "assetId"]).value;
    assert.equal(selected(), "asset-1");
    await fx.change(["field", "assetId"], "asset-2");
    await fx.push(SNAPSHOT());
    assert.equal(selected(), "");
    assert.equal(fx.el(["act", "run-cover"]).disabled, true);
    await fx.click(["act", "run-cover"]);
    await fx.push(two);
    assert.equal(selected(), "", "失效后不自动复选");
    await fx.change(["field", "assetId"], "asset-1");
    await fx.change(["field", "assetId"], "");
    await fx.push(two);
    assert.equal(selected(), "");
    await fx.click(["act", "run-cover"]);
    assert.deepEqual(fx.calls.stashes, []);
    assert.deepEqual(fx.calls.actions, []);
    await fx.change(["field", "assetId"], "asset-2");
    await fx.click(["act", "run-cover"]);
    assert.deepEqual(fx.calls.stashes.map((item) => item.assetId), ["asset-2"]);
  } finally { fx.restore(); }
});

test("AC-21.2 ⑤ 绑定候选: 点某候选的「绑定为背景音乐」→ chapter-audio-bind-batch,note 是该候选的种子号;不发暂存", async () => {
  const two = fixture({}, {}, {}, {
    candidates: [F0.batch.candidates[0], { index: 2, filename: "cand-2.flac", durationSeconds: 80, seed: 57, filePath: "/Users/ nobody/cand-2.flac" }],
  });
  const fx = await mountPanel({ snapshot: SNAPSHOT(two) });
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.click(["act", "bind-batch"], 1);
    assert.deepEqual(fx.calls.actions, [{ kind: "chapter-audio-bind-batch", note: "57", ...ORIGIN }]);
    await fx.click(["act", "bind-batch"], 0);
    assert.equal(fx.calls.actions[1].note, "43");
    assert.deepEqual(fx.calls.stashes, []);
  } finally { fx.restore(); }
});

const UPDATE_CASES = [
  ["sourceStart", "12.5", 12.5], ["chapterStart", "3", 3], ["duration", "45.25", 45.25], ["volume", "0.55", 0.55],
  ["fadeIn", "1.5", 1.5], ["fadeOut", "2.5", 2.5], ["envelopeGain", "0.9", 0.9],
  ["ducking.enabled", false, false], ["ducking.reductionDb", "-18", -18],
  ["ducking.attackMs", "120", 120], ["ducking.releaseMs", "300", 300],
];
for (const [key, typed, sent] of UPDATE_CASES) {
  test(`AC-21.2 ⑤ 数值修改·${key}: 失焦即发 chapter-audio-update,note 是单键 JSON(输入框里的原数,秒/毫秒不换算)`, async () => {
    const fx = await mountPanel();
    try {
      await fx.open();
      // 没改动的失焦不发(照旧页:只在值变了且有效时发)
      await fx.blur(["field", key]);
      assert.deepEqual(fx.calls.actions, [], "没改动不发");
      if (typeof typed === "boolean") await fx.change(["field", key], typed);
      else { await fx.type(["field", key], typed); await fx.blur(["field", key]); }
      assert.deepEqual(fx.calls.actions, [{ kind: "chapter-audio-update",
        note: JSON.stringify({ role: "bgm", patch: { [key]: sent } }), ...ORIGIN }]);
      assert.deepEqual(fx.calls.stashes, []);
      // 发出去之后显示已写入的值,直到新版本随快照回来(旧页同款)
      const committed = tagOf(audio.audioPanelHTML(F0, F0_LOCAL()), ["field", key]);
      const shown = fx.el(["field", key]);
      if (typeof typed === "boolean") {
        assert.equal(shown.checked, /\schecked[\s>]/.test(committed), "开关回到已写入的状态");
      } else {
        assert.equal(shown.value, committed.match(/\svalue="([^"]*)"/)[1], "输入框回到已写入的值");
      }
    } finally { fx.restore(); }
  });
}

test("AC-21.2 ⑤ 数值修改·环境声绑定卡: role 是 ambience;填不出数(空、越界)不发", async () => {
  const once = F0.bindings[0];
  const fx = await mountPanel({ snapshot: SNAPSHOT(fixture({ bindings: [once, { ...clone(once), role: "ambience", bindingId: "b-2" }] })) });
  try {
    await fx.open();
    await fx.type(["field", "volume"], "0.33", 1);
    await fx.blur(["field", "volume"], 1);
    assert.deepEqual(fx.calls.actions, [{ kind: "chapter-audio-update", note: '{"role":"ambience","patch":{"volume":0.33}}', ...ORIGIN }]);
    await fx.type(["field", "ducking.reductionDb"], "", 1);
    await fx.blur(["field", "ducking.reductionDb"], 1);
    await fx.type(["field", "ducking.reductionDb"], "-80", 1);
    await fx.blur(["field", "ducking.reductionDb"], 1);
    assert.equal(fx.calls.actions.length, 1, "空值与越界值不发");
  } finally { fx.restore(); }
});

test("AC-21.2 ⑤ 宿主重排绑定(改过的那条挪到列表末尾)之后角色不串: 在显示「环境声」的卡里改数,note 的 role 是 ambience;在显示「背景音乐」的卡里改数,role 是 bgm", async () => {
  const bgm = F0.bindings[0];
  const ambience = { ...clone(bgm), role: "ambience", bindingId: "b-2" };
  const fx = await mountPanel({ snapshot: SNAPSHOT(fixture({ bindings: [bgm, ambience] })) });
  try {
    await fx.open();
    const cards = () => [...fx.doc.querySelectorAll('[data-audio-part^="card"]')];
    const heads = () => cards().map((card) => card.querySelector(".ca-card-head").textContent);
    const fieldOf = (label, key) => cards()
      .find((section) => section.querySelector(".ca-card-head")?.textContent === label)
      ?.querySelector(`[data-audio-field="${key}"]`);
    /** 在某张卡(按卡头文字认)里改一个数值:失焦即发 */
    const edit = async (label, key, value) => {
      const field = fieldOf(label, key);
      assert.ok(field, `${label}卡的 ${key} 在场`);
      field.focus();
      field.value = value;
      field.dispatchEvent(new fx.win.FocusEvent("focusout", { bubbles: true }));
      await settle();
    };
    const lastNote = () => JSON.parse(fx.calls.actions.at(-1).note);
    assert.deepEqual(heads(), ["背景音乐", "环境声"], "前提:背景音乐在前、环境声在后");
    // 改背景音乐的音量:发出 role 是 bgm
    await edit("背景音乐", "volume", "0.5");
    assert.deepEqual(lastNote(), { role: "bgm", patch: { volume: 0.5 } });
    // 宿主每写一笔就把改过的那条挪到列表末尾(与旧页同一份保存逻辑):现在环境声在前
    await fx.push(SNAPSHOT(fixture({ bindings: [ambience, { ...bgm, volume: 0.5 }] })));
    assert.deepEqual(heads(), ["环境声", "背景音乐"], "前提:卡跟着宿主重排");
    assert.equal(fieldOf("背景音乐", "volume").value, "0.500", "改过的值落在背景音乐那张卡上");
    // 在显示「环境声」的卡里把时长改成 45:发出 role 是 ambience
    await edit("环境声", "duration", "45");
    assert.deepEqual(lastNote(), { role: "ambience", patch: { duration: 45 } });
    // 对偶:在显示「背景音乐」的卡里改数
    await edit("背景音乐", "fadeIn", "1.5");
    assert.deepEqual(lastNote(), { role: "bgm", patch: { fadeIn: 1.5 } });
    assert.equal(fx.calls.actions.length, 3);
  } finally { fx.restore(); }
});

test("AC-21.2 刷新资产被拒保留选择，成功后即使旧快照仍有同一首曲也要重选", async () => {
  let ok = false;
  const fx = await mountPanel({ onAction: () => ({ ok }) });
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.change(["field", "assetId"], "asset-1");
    await fx.click(["act", "refresh-assets"]);
    assert.equal(fx.el(["field", "assetId"]).value, "asset-1");
    ok = true;
    await fx.click(["act", "refresh-assets"]);
    await fx.push(SNAPSHOT());
    assert.equal(fx.el(["field", "assetId"]).value, "");
    assert.equal(fx.el(["act", "run-cover"]).disabled, true);
    assert.deepEqual(fx.calls.stashes, []);
  } finally { fx.restore(); }
});

test("AC-21.2 ⑤ 清空抽卡结果、刷新资产: note 是空串(请求体不带 note 键);不发暂存", async () => {
  const fx = await mountPanel();
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.click(["act", "discard-batch"]);
    await fx.click(["act", "refresh-assets"]);
    assert.deepEqual(fx.calls.actions, [
      { kind: "chapter-audio-discard-batch", ...ORIGIN },
      { kind: "chapter-audio-refresh-assets", ...ORIGIN },
    ]);
    assert.deepEqual(fx.calls.stashes, []);
  } finally { fx.restore(); }
});

test("AC-21.2 ⑤ 三个本地键: 「本地生成背景音乐」开合、「收起」、「清空乐谱」点了不过桥、不发暂存", async () => {
  const fx = await mountPanel();
  try {
    await fx.open();
    assert.equal(fx.el(["field", "style"]), null, "刚开:生成面板收着(旧页同款)");
    await fx.click(["act", "toggle-generate"]);
    assert.ok(fx.el(["field", "style"]), "点「本地生成背景音乐」展开");
    assert.ok(fx.el(["field", "abcText"]), "有谱:谱文本域在场");
    await fx.click(["act", "collapse"]);
    assert.equal(fx.el(["field", "style"]), null, "收起后生成面板里的键不出");
    await fx.click(["act", "toggle-generate"]);
    assert.ok(fx.el(["field", "style"]), "再点「本地生成背景音乐」展开");
    await fx.click(["act", "clear-score"]);
    assert.equal(fx.el(["field", "abcText"]), null, "清空乐谱:谱文本域与预览都不出");
    assert.equal(fx.el(["ui", "score-preview"]), null);
    assert.equal(fx.el(["act", "render-by-score"]), null);
    assert.equal(fx.calls.actions.length + fx.calls.stashes.length, 0, "不过桥、不发暂存");
  } finally { fx.restore(); }
});

test("AC-21.2 ⑤ 另: 风格为空点「开始生成并绑定」→ 不发、回提示句(暂存段的必填校验是第二道);歌词槽清空照空发", async () => {
  const fx = await mountPanel();
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.click(["act", "run-single"]);
    assert.equal(fx.calls.actions.length + fx.calls.stashes.length, 0, "风格为空:不暂存、不发动作");
    assert.equal(fx.notice(), STYLE_HINT);
    await fx.click(["act", "run-cover"]);
    assert.equal(fx.notice(), COVER_STYLE_HINT, "翻唱新风格为空同样本地拦下");
    // 填了风格、歌词留空:照空发(默认词在宿主补)
    await fx.type(["field", "style"], "guzheng");
    await fx.click(["act", "run-single"]);
    assert.deepEqual(fx.calls.stashes, [{ projectId: "p1", episodeId: "chapter-001", mode: "single", style: "guzheng", lyrics: "" }]);
    assert.equal(fx.notice(), "", "发出后提示句清掉");
  } finally { fx.restore(); }
});

test("AC-21.2 ⑤ 另 / A27 错误行看得见: 提示句出现时错误行的状态跟着变、算过样式的 display 不是 none;清掉之后隐藏;宿主给的错同款", async () => {
  const fx = await mountPanel();
  try {
    await fx.open(ORIGIN, { expand: true });
    const row = () => fx.el(["ui", "error"]).closest("[data-audio-part]");
    const shown = () => fx.win.getComputedStyle(row()).display !== "none";
    assert.equal(row().getAttribute("data-state"), "none", "开面板时没有错:状态是 none");
    assert.equal(shown(), false, "开面板时错误行隐藏");
    // 风格为空点「开始生成并绑定」:本地拦下、回提示句——提示句要看得见
    await fx.click(["act", "run-single"]);
    assert.equal(fx.notice(), STYLE_HINT);
    assert.equal(row().getAttribute("data-state"), "error", "提示句出现:错误行的状态跟着变");
    assert.equal(shown(), true, "算过样式的 display 不是 none");
    // 填了风格再点:发出去了,提示句清掉——错误行重新隐藏
    await fx.type(["field", "style"], "guzheng");
    await fx.click(["act", "run-single"]);
    assert.equal(fx.notice(), "");
    assert.equal(row().getAttribute("data-state"), "none", "清掉之后状态回到 none");
    assert.equal(shown(), false, "清掉之后隐藏");
    // 宿主给的错同款
    await fx.push(SNAPSHOT(fixture({ error: "宿主给的一句错" })));
    assert.equal(row().getAttribute("data-state"), "error");
    assert.equal(shown(), true);
    await fx.push(SNAPSHOT(F0));
    assert.equal(row().getAttribute("data-state"), "none");
    assert.equal(shown(), false);
  } finally { fx.restore(); }
});

test("U-5B-9 ⑤ 预填: 快照带 defaults 时开面板,风格、歌词槽、翻唱新风格三个文本域初值等于它(翻唱歌词留空);用户改过或清空后不被覆盖;不带 defaults 都留空", async () => {
  const defaults = { style: "默认风格串", lyrics: "[intro]\n[verse]" };
  const first = await mountPanel({ snapshot: SNAPSHOT(fixture({ defaults })) });
  try {
    await first.open(ORIGIN, { expand: true });
    assert.equal(first.el(["field", "style"]).value, defaults.style);
    assert.equal(first.el(["field", "lyrics"]).value, defaults.lyrics);
    assert.equal(first.el(["field", "coverStyle"]).value, defaults.style);
    assert.equal(first.el(["field", "coverLyrics"]).value, "", "翻唱歌词不预填(留空=纯音乐翻唱)");
    // 用户改过 / 清空:之后再来的 defaults(哪怕变了)不覆盖
    await first.type(["field", "style"], "");
    await first.type(["field", "lyrics"], "我的词");
    await first.push(SNAPSHOT(fixture({ defaults: { style: "后来变的", lyrics: "后来变的" } })));
    assert.equal(first.el(["field", "style"]).value, "");
    assert.equal(first.el(["field", "lyrics"]).value, "我的词");
    assert.equal(first.el(["field", "coverStyle"]).value, defaults.style, "没碰过的仍是第一次读到的那份");
    // 清空风格后点生成:不发、回提示句
    await first.click(["act", "run-single"]);
    assert.equal(first.calls.actions.length + first.calls.stashes.length, 0);
    assert.equal(first.notice(), STYLE_HINT);
  } finally { first.restore(); }
  const later = await mountPanel({ snapshot: SNAPSHOT(F0) });
  try {
    // 快照先不带 defaults、之后才带:用户没碰过的文本域在第一次读到时填上;碰过的不填
    await later.open(ORIGIN, { expand: true });
    assert.equal(later.el(["field", "style"]).value, "");
    await later.type(["field", "lyrics"], "手填");
    await later.push(SNAPSHOT(fixture({ defaults })));
    assert.equal(later.el(["field", "style"]).value, defaults.style);
    assert.equal(later.el(["field", "lyrics"]).value, "手填", "碰过的不覆盖");
    assert.equal(later.el(["field", "coverStyle"]).value, defaults.style);
  } finally { later.restore(); }
  const legacy = await mountPanel({ snapshot: SNAPSHOT(F0) });
  try {
    await legacy.open(ORIGIN, { expand: true });
    for (const key of ["style", "lyrics", "coverStyle", "coverLyrics"]) assert.equal(legacy.el(["field", key]).value, "", key);
  } finally { legacy.restore(); }
});

test("U-5B-9 ⑤ 预填(带 defaults 的快照到之前已碰过风格): 没碰过的翻唱新风格填的是 defaults.style,不拿用户碰过的风格串顶——逐域看碰过没(详设 §3.6 预填规则)", async () => {
  const defaults = { style: "默认风格串", lyrics: "[intro]\n[verse]" };
  const fx = await mountPanel({ snapshot: SNAPSHOT(F0) });
  try {
    // 开面板读到的头几份快照不带 defaults(首读没带 / 旧宿主),用户先在风格文本域里打了字
    await fx.open(ORIGIN, { expand: true });
    await fx.type(["field", "style"], "用户打的半截");
    await fx.push(SNAPSHOT(fixture({ defaults })));
    assert.equal(fx.el(["field", "style"]).value, "用户打的半截", "碰过的风格:不覆盖");
    assert.equal(fx.el(["field", "lyrics"]).value, defaults.lyrics, "没碰过的歌词槽照填");
    assert.equal(fx.el(["field", "coverStyle"]).value, defaults.style, "没碰过的翻唱新风格填 defaults.style");
    assert.equal(fx.el(["field", "coverLyrics"]).value, "", "翻唱歌词不预填");
  } finally { fx.restore(); }
});

test("AC-21.2 ⑤ 回执与处理中: 等回执时那枚键置「处理中…」并禁用;宿主拒绝回执句进错误行;提交失败、没有回执各给可读句", async () => {
  // 处理中
  const held = await mountPanel({ holdAction: true });
  try {
    await held.open();
    held.el(["act", "import-bgm"]).click();
    await settle(2);
    const busy = held.el(["act", "import-bgm"]);
    assert.equal(busy.disabled, true, "处理中:禁用");
    assert.equal(busy.textContent, "处理中…");
    assert.deepEqual(busy.tagName, "BUTTON");
    assert.deepEqual(held.calls.actions, [{ kind: "chapter-audio-import", note: "bgm", ...ORIGIN }], "动作已发出(不等回执)");
    held.release();
    await settle();
    assert.equal(held.el(["act", "import-bgm"]).disabled, false, "回执到:恢复");
    assert.match(held.el(["act", "import-bgm"]).textContent, /导入背景音乐/);
  } finally { held.restore(); }
  // 宿主拒绝
  const refused = await mountPanel({ onAction: () => ({ ok: false, message: "本章还没有音频配置，暂时不能写入或修改" }) });
  try {
    await refused.open();
    await refused.click(["act", "import-ambience"]);
    assert.equal(refused.notice(), "宿主已拒绝:本章还没有音频配置，暂时不能写入或修改");
    assert.equal(refused.el(["act", "import-ambience"]).disabled, false);
  } finally { refused.restore(); }
  // 没有回执(20 秒有界;例里把上限与间隔换成零、睡眠换成即回,不占真时间)
  const silent = await mountPanel({ noReceipt: true });
  try {
    silent.mod.setChapterAudioReceiptOptionsForTests({ timeoutMs: 0, intervalMs: 0, sleep: async () => undefined });
    await silent.open(ORIGIN, { expand: true });
    await silent.click(["act", "refresh-assets"]);
    assert.match(silent.notice(), /宿主还没有回执/);
    assert.equal(silent.el(["act", "refresh-assets"]).disabled, false, "超时也恢复");
    assert.ok(silent.calls.snapshots >= 2, "等到或超时都立刻再读一次快照");
  } finally { silent.restore(); }
  // 提交失败(桥回 500)
  const broken = await mountPanel({ actionStatus: 500 });
  try {
    await broken.open(ORIGIN, { expand: true });
    await broken.click(["act", "refresh-assets"]);
    assert.match(broken.notice(), /^提交失败\(/);
    assert.equal(broken.el(["act", "refresh-assets"]).disabled, false, "失败也恢复");
  } finally { broken.restore(); }
});

test("AC-21.2 ⑤ 没有回执的提示句: 全文是「已提交，宿主还没有回执；处理结果稍后会更新到这里的显示」,不带「状态行」(界面上没有东西叫这个名;与单镜详情音频区同口径)", async () => {
  // 永不见回执;上限与间隔换成零、睡眠换成即回,不占真时间
  const silent = await mountPanel({ noReceipt: true });
  try {
    silent.mod.setChapterAudioReceiptOptionsForTests({ timeoutMs: 0, intervalMs: 0, sleep: async () => undefined });
    await silent.open(ORIGIN, { expand: true });
    await silent.click(["act", "refresh-assets"]);
    assert.equal(silent.notice(), "已提交，宿主还没有回执；处理结果稍后会更新到这里的显示", "提示句全文");
    assert.doesNotMatch(silent.notice(), /状态行/, "提示句不带开发叫法「状态行」");
  } finally { silent.restore(); }
});

test("AC-21.2 ⑤ 没绑定来源项目与章节的画布: 不发,错误行给一句可读话", async () => {
  const fx = await mountPanel();
  try {
    await fx.open({ originProjectId: "", originEpisodeId: "chapter-001" });
    await fx.click(["act", "import-bgm"]);
    assert.deepEqual(fx.calls.actions, []);
    assert.match(fx.notice(), /此工作流未绑定来源项目与章节/);
  } finally { fx.restore(); }
});

// ── ⑥ 三条零 ──────────────────────────────────────────────────────────────

test("AC-21.5 ⑥ 三条零(源文本): 面板件零浏览器存储、零定时器、零 ComfyUI import(只从同目录公共件、浮层壳、详情件与桥件取)", () => {
  assert.doesNotMatch(AUDIO_SRC, /localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(CODE, /setInterval\(|setTimeout\(/);
  assert.doesNotMatch(CODE, /requestAnimationFrame\(|\.cookie\b/);
  const sources = [...CODE.matchAll(/^import .*? from "([^"]+)";$/gm)].map((match) => match[1]);
  assert.deepEqual([...sources].sort(), ["../bridge-action.js", "./common.js", "./detail.js", "./overlay.js"]);
  assert.doesNotMatch(CODE, /\/scripts\/|app\.registerExtension|addDOMWidget|LiteGraph/);
});

test("AC-21.5 ⑥ 三条零(构造结果): 六个章节音频种类的动作与暂存件里不出现 /Users、/Volumes、filePath、relativePath;面板输出也不带宿主多给的路径", async () => {
  const leaky = fixture({
    bindings: [{ ...clone(F0.bindings[0]), source: { relativePath: "remotion/audio/shared/bgm/x.wav", filePath: "/Users/nobody/x.wav" } }],
  }, { assets: [{ id: "asset-1", name: "ref.wav", url: "asset-file:///Volumes/disk/ref.wav" }] },
  {}, { candidates: [{ index: 1, filename: "cand-1.flac", durationSeconds: 95, seed: 43, filePath: "/Volumes/disk/cand-1.flac" }] });
  const fx = await mountPanel({ snapshot: SNAPSHOT(leaky) });
  try {
    await fx.open(ORIGIN, { expand: true });
    assert.doesNotMatch(fx.root().outerHTML, /\/Users|\/Volumes|filePath|relativePath/, "面板输出不带路径");
    await fx.click(["act", "import-bgm"]);
    await fx.click(["act", "import-ambience"]);
    await fx.click(["act", "bind-batch"]);
    await fx.click(["act", "discard-batch"]);
    await fx.click(["act", "refresh-assets"]);
    await fx.change(["field", "assetId"], "asset-1");
    await fx.type(["field", "style"], "guzheng");
    await fx.type(["field", "coverStyle"], "piano");
    for (const act of ["run-single", "run-score", "render-by-score", "run-batch", "run-cover"]) await fx.click(["act", act]);
    await fx.type(["field", "volume"], "0.5");
    await fx.blur(["field", "volume"]);
    assert.equal(fx.calls.actions.length, 11);
    assert.equal(fx.calls.stashes.length, 5);
    assert.doesNotMatch(JSON.stringify({ actions: fx.calls.actions, stashes: fx.calls.stashes }),
      /\/Users|\/Volumes|filePath|relativePath/);
    // 每个动作都带来源项目与章,暂存件也是
    for (const action of fx.calls.actions) assert.deepEqual([action.originProjectId, action.originEpisodeId], ["p1", "chapter-001"]);
    for (const stash of fx.calls.stashes) assert.deepEqual([stash.projectId, stash.episodeId], ["p1", "chapter-001"]);
  } finally { fx.restore(); }
});

// ── ⑦ 发行件 ──────────────────────────────────────────────────────────────

/** 放进 vendor 那一刻登记的指纹(与应用依赖里的 abcjs-basic-min.js 同一字节串) */
const VENDOR_MD5 = "cf8003f992efbe2b6cf7dbae61aad2e9";

test("U-5B-7 ⑦ 发行件: vendor/abcjs.min.mjs(后缀必须是 .mjs——引擎前端把扩展目录下的 .js 逐个当扩展模块装载,这件当模块装载会抛;旧名件不在)与应用依赖里的 abcjs-basic-min.js 字节相同(依赖没装时比对登记过的指纹);许可伴件在;按经典脚本语义求值后 ABCJS.renderAbc 是函数;画布件走经典脚本装载", () => {
  const vendorPath = path.resolve(HERE, "./vendor/abcjs.min.mjs");
  assert.ok(existsSync(vendorPath), "发行件在,后缀是 .mjs(不进引擎 /extensions 清单:当模块装载会抛的件不能叫 .js)");
  assert.equal(existsSync(path.resolve(HERE, "./vendor/abcjs.min.js")), false, "旧名件(.js)不在:留着就会被引擎前端当扩展模块装载并抛错");
  const vendor = readFileSync(vendorPath);
  // 应用依赖在:逐字节相同
  const upstreamPath = path.resolve(HERE, "../../../../../node_modules/abcjs/dist/abcjs-basic-min.js");
  if (existsSync(upstreamPath)) {
    assert.ok(vendor.equals(readFileSync(upstreamPath)), "与 apps/node_modules/abcjs/dist/abcjs-basic-min.js 字节相同");
  } else {
    // 依赖没装(只装源码的机器):比对放进去那一刻登记下的指纹与件头版本行
    assert.equal(createHash("md5").update(vendor).digest("hex"), VENDOR_MD5);
  }
  assert.equal(createHash("md5").update(vendor).digest("hex"), VENDOR_MD5);
  assert.match(vendor.toString("utf8").slice(0, 200), /^\/\*! abcjs_basic v6\.7\.1 Copyright © 2009-2026 Paul Rosen and Gregory Dyke/);
  const license = readFileSync(path.resolve(HERE, "./vendor/abcjs.LICENSE"), "utf8");
  assert.match(license, /Copyright \(c\) 2009-2026 Paul Rosen and Gregory Dyke/);
  assert.match(license, /Permission is hereby granted, free of charge/);
  assert.match(license, /MIT/);
  // 按经典脚本语义求值(顶层 this=全局对象):挂上全局 ABCJS
  const sandbox = vm.createContext({});
  vm.runInContext(vendor.toString("utf8"), sandbox);
  assert.equal(typeof sandbox.ABCJS, "object");
  assert.equal(typeof sandbox.ABCJS.renderAbc, "function");
  // 画布件装载走经典脚本(注入 <script>,onload 后用全局),不动态 import
  assert.match(CODE, /document\.createElement\("script"\)/);
  assert.match(CODE, /new URL\("\.\/vendor\/abcjs\.min\.mjs", import\.meta\.url\)/);
  assert.doesNotMatch(CODE, /import\(\s*["'`][^)"'`]*abcjs/);
});

// ── ⑧ AC-21.5 的 stage-node.js 半边(改前就绿、只钉不回退)──────────────────

test("AC-21.5 ⑧ stage-node.js 半边: localStorage 恰 3 处(速查卡关闭记忆)、sessionStorage 0 处、indexedDB 0 处——与改动前逐字相同", () => {
  const count = (word) => STAGE_NODE_SRC.split(word).length - 1;
  assert.equal(count("localStorage"), 3);
  assert.equal(count("sessionStorage"), 0);
  assert.equal(count("indexedDB"), 0);
});

// ── ⑨ chapterAudioOnSnapshot ──────────────────────────────────────────────

test("AC-21.1 ⑨ 没开面板时直接返回(不碰 DOM): 没有 document 的环境不抛、回 false;有 DOM 时一次查询都不做", async () => {
  const bare = await import(/* @vite-ignore */ `./chapter-audio.js?bare=${++mountSeq}`);
  assert.equal(typeof globalThis.document, "undefined", "本例的前提:当前没有 document");
  assert.equal(bare.chapterAudioOnSnapshot(SNAPSHOT()), false);
  const fx = await mountPanel();
  try {
    let queries = 0;
    for (const name of ["querySelector", "querySelectorAll", "getElementById", "createElement"]) {
      const real = fx.doc[name].bind(fx.doc);
      fx.doc[name] = (...args) => { queries += 1; return real(...args); };
    }
    assert.equal(fx.mod.chapterAudioOnSnapshot(SNAPSHOT()), false);
    assert.equal(queries, 0, "没开面板:一次 DOM 查询都不做");
    assert.equal(fx.root(), null);
  } finally { fx.restore(); }
});

test("AC-21.1 ⑨ 开面板读一次、开着时随快照刷新: 状态行是「状态 · 第 N 版 · 共 K 条」,快照变了面板跟着变;关面板后层拆掉、在场标记消失", async () => {
  const fx = await mountPanel();
  try {
    await fx.open(ORIGIN, { expand: true });
    assert.equal(fx.calls.snapshots, 1, "开面板读一次");
    assert.equal(fx.el(["ui", "status"]).textContent, "已加载 · 第 3 版 · 共 1 条");
    assert.equal(fx.doc.querySelectorAll('[data-live="chapter-audio"]').length, 1, "在场标记恰一个");
    assert.match(fx.doc.querySelector(".ov-title").textContent, /章节音频/);
    await fx.push(SNAPSHOT(fixture({ status: "已更新", revision: 4 }, { assets: [] })));
    assert.equal(fx.el(["ui", "status"]).textContent, "已更新 · 第 4 版 · 共 1 条");
    assert.equal(fx.el(["field", "assetId"]).disabled, true, "禁用态跟着快照走");
    await fx.push(SNAPSHOT(fixture({ error: "宿主给的一句错" })));
    assert.equal(fx.el(["ui", "error"]).textContent, "宿主给的一句错");
    fx.mod.closeChapterAudio();
    await settle();
    assert.equal(fx.root(), null, "关面板:层拆掉");
    assert.equal(fx.doc.querySelector(".ov-mask"), null);
  } finally { fx.restore(); }
});

test("AC-21.1 ⑨ 宿主当前不在本章(快照顶层 currentEpisodeId 对不上): 状态行如实说未知,导入键灰;对得上时照常", async () => {
  const fx = await mountPanel({ snapshot: SNAPSHOT(F0, { currentEpisodeId: "chapter-009" }) });
  try {
    await fx.open();
    assert.match(fx.el(["ui", "status"]).textContent, /宿主当前不在本章/);
    assert.equal(fx.el(["act", "import-bgm"]).disabled, true);
    assert.equal(fx.el(["field", "volume"]), null, "别章的绑定卡不显示");
  } finally { fx.restore(); }
});

test("AC-21.1 ⑨ 初次出谱跳过 scoring: 空拍后采第一份有效 editing,后续快照不改手填谱", async () => {
  const fx = await mountPanel({ snapshot: SNAPSHOT(fixture({}, {}, { phase: "idle", abcText: null })) });
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.push(SNAPSHOT(fixture({}, {}, { abcText: "  \n" })));
    assert.equal(fx.el(["field", "abcText"]), null);
    await fx.push(SNAPSHOT());
    assert.equal(fx.el(["field", "abcText"])?.value, "X:1\n");
    assert.ok(fx.el(["ui", "score-preview"]));
    await fx.type(["field", "abcText"], "X:2");
    await fx.push(SNAPSHOT(fixture({ status: "已更新" }, {}, { abcText: "X:3" })));
    assert.equal(fx.el(["field", "abcText"]).value, "X:2");
    assert.deepEqual(fx.calls.actions, []);
  } finally { fx.restore(); }
});

test("AC-21.1 ⑨ 首次出谱失败后不采无关谱,主动重试仍可出谱", async () => {
  let current = SNAPSHOT(fixture({}, {}, { phase: "idle", abcText: null }));
  const fx = await mountPanel({ snapshot: () => current });
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.type(["field", "style"], TYPED.style);
    await fx.click(["act", "run-score"]);
    await fx.push(SNAPSHOT(fixture({}, {}, { phase: "error", error: "失败", abcText: null })));
    current = SNAPSHOT();
    await fx.push(current);
    assert.equal(fx.el(["field", "abcText"]), null);
    await fx.click(["act", "run-score"]);
    await fx.push(SNAPSHOT(fixture({}, {}, { abcText: "X:2" })));
    assert.equal(fx.el(["field", "abcText"])?.value, "X:2");
  } finally { fx.restore(); }
});

test("AC-21.1 ⑨ 再出谱跳过 scoring: 受理和重复的旧谱不算结果,只采一次新谱,清空后也能再出", async () => {
  let current = SNAPSHOT();
  const fx = await mountPanel({ snapshot: () => current });
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.type(["field", "style"], TYPED.style);
    await fx.type(["field", "abcText"], "手填谱");
    await fx.click(["act", "run-score"]);
    assert.equal(fx.calls.stashes[0].mode, "score");
    await fx.push(SNAPSHOT(fixture({ revision: 4 })));
    assert.equal(fx.el(["field", "abcText"]).value, "手填谱", "受理后仍是旧谱");
    current = SNAPSHOT(fixture({}, {}, { abcText: "X:2" }));
    await fx.push(current);
    assert.equal(fx.el(["field", "abcText"]).value, "X:2");
    await fx.type(["field", "abcText"], "改过第二份");
    await fx.push(current);
    await fx.push(SNAPSHOT(fixture({}, {}, { abcText: "无关变化" })));
    assert.equal(fx.el(["field", "abcText"]).value, "改过第二份");
    await fx.push(current);
    await fx.click(["act", "clear-score"]);
    await fx.click(["act", "run-score"]);
    assert.equal(fx.el(["field", "abcText"]), null, "受理后不复活已清空的谱");
    await fx.push(SNAPSHOT(fixture({}, {}, { abcText: "X:3" })));
    assert.equal(fx.el(["field", "abcText"])?.value, "X:3");
    assert.equal(fx.calls.actions.length, 2);
  } finally { fx.restore(); }
});

test("AC-21.1 ⑨ 失败后重试: 重复旧错误不吞新谱,本次的新错误仍终止等待", async () => {
  let current = SNAPSHOT();
  const fx = await mountPanel({ snapshot: () => current });
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.type(["field", "style"], TYPED.style);
    await fx.click(["act", "run-score"]);
    current = SNAPSHOT(fixture({}, {}, { phase: "error", error: "第一次失败" }));
    await fx.push(current);
    await fx.click(["act", "run-score"]);
    await fx.push(current);
    await fx.push(SNAPSHOT(fixture({}, {}, { abcText: "X:2" })));
    assert.equal(fx.el(["field", "abcText"]).value, "X:2");

    await fx.push(current);
    await fx.click(["act", "run-score"]);
    await fx.push(SNAPSHOT(fixture({}, {}, { phase: "error", error: "另外一次失败" })));
    await fx.push(SNAPSHOT(fixture({}, {}, { abcText: "无关的谱" })));
    assert.equal(fx.el(["field", "abcText"]).value, "X:2");
  } finally { fx.restore(); }
});

test("AC-21.1 ⑨ 出谱后又手改、清空或出谱失败: 不再认领后续无关的 editing", async () => {
  let refuse = false;
  const fx = await mountPanel({ onAction: () => ({ ok: !refuse }) });
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.type(["field", "style"], TYPED.style);
    for (const reason of ["手改", "失败", "拒绝", "清空"]) {
      refuse = reason === "拒绝";
      await fx.push(SNAPSHOT());
      await fx.click(["act", "run-score"]);
      if (reason === "手改") await fx.type(["field", "abcText"], "继续手填");
      if (reason === "失败") await fx.push(SNAPSHOT(fixture({}, {}, { phase: "error", error: "出谱失败" })));
      if (reason === "清空") await fx.click(["act", "clear-score"]);
      await fx.push(SNAPSHOT(fixture({}, {}, { abcText: "无关的谱" })));
      assert.equal(fx.el(["field", "abcText"])?.value, reason === "清空" ? undefined : "继续手填", reason);
    }
    assert.equal(fx.calls.actions.length, 4);
  } finally { fx.restore(); }
});

for (const edit of ["手改", "清空"]) {
  test(`AC-21.1 ⑨ 出谱中快照断档时${edit}: 同轮进度和结果不能覆盖用户操作`, async () => {
    const fx = await mountPanel();
    try {
      await fx.open(ORIGIN, { expand: true });
      const scoring = SNAPSHOT(fixture({}, {}, { phase: "scoring" }));
      await fx.push(scoring);
      await fx.push(SNAPSHOT(null));
      if (edit === "手改") await fx.type(["field", "abcText"], "手填谱");
      else await fx.click(["act", "clear-score"]);
      await fx.push(scoring);
      await fx.push(SNAPSHOT(fixture({}, {}, { abcText: "迟到的谱" })));
      assert.equal(fx.el(["field", "abcText"])?.value, edit === "手改" ? "手填谱" : undefined);
      await fx.push(scoring);
      await fx.push(SNAPSHOT(fixture({}, {}, { abcText: "下一轮新谱" })));
      assert.equal(fx.el(["field", "abcText"])?.value, "下一轮新谱");
    } finally { fx.restore(); }
  });
}

test("AC-21.1 ⑨ 清空后快照断档再出谱: 旧谱先返回不能顶掉新结果", async () => {
  const fx = await mountPanel();
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.type(["field", "style"], TYPED.style);
    await fx.click(["act", "clear-score"]);
    await fx.push(SNAPSHOT(null));
    await fx.click(["act", "run-score"]);
    assert.equal(fx.calls.stashes[0].mode, "score");
    assert.equal(fx.el(["field", "abcText"])?.value, undefined);
    await fx.push(SNAPSHOT(fixture({}, {}, { abcText: "X:2" })));
    assert.equal(fx.el(["field", "abcText"])?.value, "X:2");
  } finally { fx.restore(); }
});

test("AC-21.1 ⑨ 失败快照没有谱文时重试: 仍以最近的有效谱区分新旧", async () => {
  const fx = await mountPanel();
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.type(["field", "style"], TYPED.style);
    await fx.click(["act", "clear-score"]);
    await fx.click(["act", "run-score"]);
    await fx.push(SNAPSHOT(fixture({}, {}, { phase: "error", error: "失败", abcText: null })));
    await fx.push(SNAPSHOT(null));
    await fx.click(["act", "run-score"]);
    assert.equal(fx.el(["field", "abcText"])?.value, undefined);
    await fx.push(SNAPSHOT(fixture({}, {}, { abcText: "X:2" })));
    assert.equal(fx.el(["field", "abcText"])?.value, "X:2");
  } finally { fx.restore(); }
});

test("AC-21.1 ⑨ 重新出谱: 乱序、过期、跨章、同章号的别项目都不采,也不消耗本次请求", async () => {
  const before = Date.now() - 10_000;
  const fx = await mountPanel({ snapshot: SNAPSHOT(F0, { updatedAt: before }) });
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.type(["field", "style"], TYPED.style);
    await fx.type(["field", "abcText"], "手填谱");
    await fx.click(["act", "run-score"]);
    const other = fixture({}, {}, { abcText: "过期或别章的谱" });
    for (const extra of [
      { updatedAt: before - 1 },
      { updatedAt: before + 1, staleAfterMs: 1000 },
      { currentEpisodeId: "chapter-009" },
      { originProjectId: "p2" },
    ]) {
      await fx.push(SNAPSHOT(other, extra));
      assert.equal(fx.el(["field", "abcText"]).value, "手填谱");
    }
    await fx.push(SNAPSHOT(fixture({}, {}, { abcText: "X:4" }), { updatedAt: Date.now(), originProjectId: "p1" }));
    assert.equal(fx.el(["field", "abcText"]).value, "X:4");
    await fx.click(["act", "clear-score"]);
    await fx.push(SNAPSHOT(fixture({}, {}, { phase: "scoring" }), { updatedAt: before }));
    await fx.push(SNAPSHOT());
    assert.equal(fx.el(["field", "abcText"]), null, "乱序的 scoring 不能复活已清空的谱");
  } finally { fx.restore(); }
});

test("AC-21.1 ⑨ 采谱规则: 先出谱那一次(phase 由 scoring 变 editing)把谱文本填进文本域;之后文本域归用户,快照不再覆盖;清空乐谱后同一页面内不再采回", async () => {
  const fx = await mountPanel({ snapshot: SNAPSHOT(fixture({}, {}, { phase: "idle", abcText: null })) });
  try {
    await fx.open(ORIGIN, { expand: true });
    assert.equal(fx.el(["field", "abcText"]), null, "还没出谱:没有谱文本域");
    await fx.push(SNAPSHOT(fixture({}, {}, { phase: "scoring", abcText: null })));
    assert.equal(fx.el(["field", "abcText"]), null, "出谱中:还没有");
    await fx.push(SNAPSHOT(fixture({}, {}, { phase: "editing", abcText: "X:1\nT:新谱\n" })));
    assert.equal(fx.el(["field", "abcText"]).value, "X:1\nT:新谱\n", "scoring→editing 那一次采进文本域");
    assert.ok(fx.el(["ui", "score-preview"]), "谱面预览区跟着出");
    await fx.type(["field", "abcText"], "X:1\nT:我改过的\n");
    await fx.push(SNAPSHOT(fixture({}, {}, { phase: "editing", abcText: "X:1\nT:宿主又变了\n" })));
    assert.equal(fx.el(["field", "abcText"]).value, "X:1\nT:我改过的\n", "之后文本域归用户");
    // 清空乐谱:本地清;宿主那份还在 editing,也不再采回
    await fx.click(["act", "clear-score"]);
    assert.equal(fx.el(["field", "abcText"]), null);
    await fx.push(SNAPSHOT(fixture({}, {}, { phase: "editing", abcText: "X:1\nT:宿主又变了\n" })));
    assert.equal(fx.el(["field", "abcText"]), null, "清空后不再采回");
    // 关了再开:仍不采回(「已清空」记到页面生命周期结束)
    fx.mod.closeChapterAudio();
    await settle();
    await fx.open(ORIGIN, { expand: true });
    assert.equal(fx.el(["field", "abcText"]), null, "重开面板仍不采回已清空的那份");
    // 又出了一次谱:新的那份照采
    await fx.push(SNAPSHOT(fixture({}, {}, { phase: "scoring", abcText: "X:1\nT:宿主又变了\n" })));
    await fx.push(SNAPSHOT(fixture({}, {}, { phase: "editing", abcText: "X:1\nT:第二次的谱\n" })));
    assert.equal(fx.el(["field", "abcText"]).value, "X:1\nT:第二次的谱\n");
  } finally { fx.restore(); }
});

test("AC-21.1 ⑨ 清空只作用于本项目本章: 换章、换项目能读谱,切回原章仍保持清空", async () => {
  let scope = ORIGIN;
  const fx = await mountPanel({ snapshot: () => SNAPSHOT(F0, {
    originProjectId: scope.originProjectId, currentEpisodeId: scope.originEpisodeId,
  }) });
  try {
    await fx.open(scope, { expand: true });
    await fx.click(["act", "clear-score"]);
    for (scope of [{ ...ORIGIN, originEpisodeId: "chapter-002" }, { ...ORIGIN, originProjectId: "p2" }, ORIGIN]) {
      fx.mod.closeChapterAudio();
      await settle();
      await fx.open(scope, { expand: true });
      assert.equal(fx.el(["field", "abcText"])?.value, scope === ORIGIN ? undefined : "X:1\n");
    }
    assert.deepEqual(fx.calls.actions, []);
  } finally { fx.restore(); }
});

test("AC-21.1 ⑨ 重开面板时宿主已有乐谱(editing): 开面板那一次带进文本域;关面板再开、文本域里手填的内容清掉(只住画布内存)", async () => {
  const fx = await mountPanel();
  try {
    await fx.open(ORIGIN, { expand: true });
    assert.equal(fx.el(["field", "abcText"]).value, "X:1\n", "宿主已有的谱在开面板那一次带进来");
    await fx.type(["field", "style"], "手填的风格");
    await fx.type(["field", "abcText"], "X:1\nT:我改过的\n");
    fx.mod.closeChapterAudio();
    await settle();
    await fx.open(ORIGIN, { expand: true });
    assert.equal(fx.el(["field", "style"]).value, "", "关面板即清:手填的风格没了");
    assert.equal(fx.el(["field", "abcText"]).value, "X:1\n", "谱回到宿主那一份(本地改过的那份不保留)");
  } finally { fx.restore(); }
});

test("AC-21.2 手动删空乐谱后刷新仍能编辑，空白不渲染，点清空才收起", async () => {
  const fx = await mountPanel();
  try {
    await fx.open(ORIGIN, { expand: true });
    await fx.type(["field", "style"], TYPED.style);
    await fx.type(["field", "abcText"], "");
    await fx.push(SNAPSHOT());
    const editor = fx.el(["field", "abcText"]);
    assert.equal(editor?.value, "");
    assert.equal(fx.doc.activeElement, editor);
    assert.equal(fx.el(["act", "render-by-score"]).disabled, true);
    await fx.type(["field", "abcText"], " \n ");
    await fx.click(["act", "render-by-score"]);
    assert.deepEqual(fx.calls.stashes, []);
    await fx.type(["field", "abcText"], "X:2");
    assert.equal(fx.el(["act", "render-by-score"]).disabled, false);
    await fx.click(["act", "clear-score"]);
    await fx.push(SNAPSHOT());
    assert.equal(fx.el(["field", "abcText"]), null);
    assert.deepEqual(fx.calls.actions, []);
  } finally { fx.restore(); }
});

test("AC-21.2 谱面预览(A13): 预览失败只清空预览区、不挡文本编辑;预览文本没变不重画", async () => {
  const fx = await mountPanel();
  try {
    let renders = 0;
    let fail = false;
    globalThis.ABCJS = { renderAbc: (container, text) => { renders += 1; if (fail) throw new Error("坏谱"); container.textContent = `谱面:${text.trim()}`; } };
    await fx.open(ORIGIN, { expand: true });
    assert.equal(renders, 1, "开面板画一次");
    assert.equal(fx.el(["ui", "score-preview"]).textContent, "谱面:X:1");
    await fx.push(SNAPSHOT(fixture({ status: "已更新" })));
    assert.equal(renders, 1, "谱文本没变:不重画");
    await fx.type(["field", "abcText"], "X:1\nT:改了\n");
    assert.equal(renders, 2, "谱文本变了:重画");
    // 谱文本没变、但它所在的那一块因为禁用态变了而整块重建:新的预览区要重新画上,不能空着
    await fx.push(SNAPSHOT(fixture({}, {}, { phase: "scoring" })));
    assert.equal(fx.el(["act", "run-score"]).disabled, true, "前提:那一块确实重建了(出谱中=禁用)");
    assert.equal(fx.el(["ui", "score-preview"]).textContent, "谱面:X:1\nT:改了", "重建后的预览区重新画上");
    assert.equal(renders, 3);
    // 回到可编辑(宿主那份与本地相同):又重建一次,预览照样在
    await fx.push(SNAPSHOT(fixture({}, {}, { phase: "editing", abcText: "X:1\nT:改了\n" })));
    assert.equal(fx.el(["field", "abcText"]).disabled, false);
    assert.equal(fx.el(["ui", "score-preview"]).textContent, "谱面:X:1\nT:改了");
    assert.equal(renders, 4);
    fail = true;
    await fx.type(["field", "abcText"], "X:1\nT:改坏了\n");
    assert.equal(fx.el(["ui", "score-preview"]).textContent, "", "解析失败:预览区清空");
    assert.equal(fx.el(["field", "abcText"]).value, "X:1\nT:改坏了\n", "文本域照常可编辑");
    assert.equal(fx.el(["field", "abcText"]).disabled, false);
    assert.equal(fx.notice(), "", "预览失败不算错");
    delete globalThis.ABCJS;
  } finally { delete globalThis.ABCJS; fx.restore(); }
});

test("AC-21.2 面板开着时用户输入不被刷新冲掉: 快照变了只换变了的那一块——正在输入的文本域不在变动块里就原样不动;它那一块真要重建时,内容与焦点回到同一个键上", async () => {
  // ① 别处变了(状态句、候选列表):正在输入的那一块不重建
  const fx = await mountPanel();
  try {
    await fx.open(ORIGIN, { expand: true });
    const style = fx.el(["field", "style"]);
    style.focus();
    style.value = "正在输入的风格";
    style.dispatchEvent(new fx.win.Event("input", { bubbles: true }));
    await fx.push(SNAPSHOT(fixture({ status: "已更新", revision: 4 }, {}, {}, {
      candidates: [F0.batch.candidates[0], { index: 2, filename: "cand-2.flac", durationSeconds: 80, seed: 44 }],
    })));
    assert.equal(fx.el(["ui", "status"]).textContent, "已更新 · 第 4 版 · 共 1 条", "变了的那一块换了");
    assert.equal(fx.doc.querySelectorAll('[data-audio-act="bind-batch"]').length, 2, "候选列表跟着换");
    assert.equal(fx.el(["field", "style"]), style, "正在输入的文本域还是同一个元素(没被重建)");
    assert.equal(fx.doc.activeElement, style, "焦点还在");
    assert.equal(style.value, "正在输入的风格");
  } finally { fx.restore(); }
  // ② 它那一块自己变了(同块的键置「处理中…」):整块重建,内容与焦点回到同一个键上
  const held = await mountPanel({ holdAction: true });
  try {
    await held.open(ORIGIN, { expand: true });
    await held.type(["field", "style"], "guzheng");
    const typing = held.el(["field", "lyrics"]);
    typing.focus();
    typing.value = "正在输入的词";
    typing.dispatchEvent(new held.win.Event("input", { bubbles: true }));
    held.el(["act", "run-single"]).click();
    assert.equal(held.el(["act", "run-single"]).textContent, "处理中…", "同块的键置处理中=这一块重建了");
    const after = held.el(["field", "lyrics"]);
    assert.notEqual(after, typing, "这一块重建过");
    assert.equal(after.value, "正在输入的词", "内容回到同一个键上");
    assert.equal(held.doc.activeElement, after, "焦点回到同一个键上");
    held.release();
    await settle();
  } finally { held.restore(); }
});

test("AC-21.2 绑定卡重建时数值框里还没发出去的半截输入不丢: 焦点与内容都在(失焦才发);别的数值换成宿主新值", async () => {
  const fx = await mountPanel();
  try {
    await fx.open();
    const volume = fx.el(["field", "volume"]);
    volume.focus();
    volume.value = "0.5";
    // 别的数值的修改回来了(宿主那份变了):整张卡重建
    await fx.push(SNAPSHOT(fixture({ bindings: [{ ...clone(F0.bindings[0]), fadeInUs: 9_000_000 }] })));
    const after = fx.el(["field", "volume"]);
    assert.notEqual(after, volume, "前提:这张卡重建过");
    assert.equal(fx.el(["field", "fadeIn"]).value, "9.000", "别的数值换成宿主新值");
    assert.equal(after.value, "0.5", "半截输入跟着回来");
    assert.equal(fx.doc.activeElement, after, "焦点还在这个数值框上");
    assert.deepEqual(fx.calls.actions, [], "还没失焦:没发");
    await fx.blur(["field", "volume"]);
    assert.equal(fx.calls.actions.length, 1, "失焦才发");
    assert.equal(JSON.parse(fx.calls.actions[0].note).patch.volume, 0.5);
  } finally { fx.restore(); }
});

test("AC-21.2 数值框聚焦时它所在的绑定卡重画不抛: Chromium 里数值框读 selectionStart / selectionEnd 会抛 InvalidStateError——照它的行为替上,重画照成,焦点与新值都对", async () => {
  // 依据:Chromium 对 type=number 的框读选区属性就抛(数值框不支持选区);jsdom 不抛,所以这里替上同一行为
  const fx = await mountPanel();
  try {
    await fx.open();
    const volume = fx.el(["field", "volume"]);
    volume.focus();
    for (const prop of ["selectionStart", "selectionEnd"]) {
      Object.defineProperty(volume, prop, { configurable: true, get() {
        throw new DOMException(`Failed to read the '${prop}' property from 'HTMLInputElement': `
          + "The input element's type ('number') does not support selection.", "InvalidStateError");
      } });
    }
    assert.throws(() => volume.selectionStart, (error) => error.name === "InvalidStateError", "前提:替身装上了");
    // 别的数值的修改回来了(宿主那份变了):整张卡重建
    await fx.push(SNAPSHOT(fixture({ bindings: [{ ...clone(F0.bindings[0]), fadeInUs: 9_000_000 }] })));
    const after = fx.el(["field", "volume"]);
    assert.notEqual(after, volume, "前提:这张卡重建过");
    assert.equal(fx.el(["field", "fadeIn"]).value, "9.000", "卡换了新值");
    assert.equal(fx.doc.activeElement, after, "焦点还在这个数值框上");
    assert.equal(fx.calls.actions.length, 0, "没发");
  } finally { fx.restore(); }
});

test("AC-21.2 数值框失焦那一拍不重建它所在的卡: 改完音量把焦点移到同卡下一个框(真的 focus 转移,不手派 focusout)——接焦点的框还是同一个元素、焦点落在它上面;宿主的新值回来那一拍才重建,焦点回到同一个键上;没改值的对照照常", async () => {
  const fx = await mountPanel();
  try {
    await fx.open();
    const volume = fx.el(["field", "volume"]);
    const next = fx.el(["field", "chapterStart"]);
    volume.focus();
    volume.value = "0.5";
    next.focus(); // 焦点转移:由它派发 focusout(改了值=失焦即发)
    assert.equal(next.isConnected, true, "接焦点的框没被拆走");
    assert.equal(fx.doc.activeElement, next, "焦点落在接焦点的那个框上");
    await settle();
    assert.equal(fx.calls.actions.length, 1, "改了的值发出去了");
    assert.deepEqual(JSON.parse(fx.calls.actions[0].note), { role: "bgm", patch: { volume: 0.5 } });
    assert.equal(fx.el(["field", "chapterStart"]), next, "回执到了也没有白重建");
    assert.equal(fx.doc.activeElement, next);
    // 宿主的新值随快照回来:这一拍才重建,焦点回到同一个键上
    await fx.push(SNAPSHOT(fixture({ bindings: [{ ...clone(F0.bindings[0]), volume: 0.5 }] })));
    const after = fx.el(["field", "chapterStart"]);
    assert.notEqual(after, next, "前提:卡重建过");
    assert.equal(fx.el(["field", "volume"]).value, "0.500", "宿主的新值落在卡上");
    assert.equal(fx.doc.activeElement, after, "焦点回到同一个键上");
    // 对照:没改值,焦点转移照常、不发
    const again = fx.el(["field", "volume"]);
    const target = fx.el(["field", "chapterStart"]);
    again.focus();
    target.focus();
    assert.equal(fx.doc.activeElement, target);
    assert.equal(fx.calls.actions.length, 1, "没改值不发");
  } finally { fx.restore(); }
});

test("AC-21.2 对白闪避开关切一下不丢焦点(与数值框失焦那一拍同一个修法): 点了开关之后焦点还在开关上、开关没被换成禁用态的新元素;宿主的新值回来那一拍才重建,焦点回到开关上", async () => {
  const fx = await mountPanel();
  try {
    await fx.open();
    const box = fx.el(["field", "ducking.enabled"]);
    assert.equal(box.checked, true, "前提:清单里已写入的状态是开");
    box.focus();
    box.click();
    await settle();
    assert.deepEqual(JSON.parse(fx.calls.actions[0].note), { role: "bgm", patch: { "ducking.enabled": false } });
    assert.equal(fx.doc.activeElement, box, "焦点还在开关上");
    assert.equal(fx.el(["field", "ducking.enabled"]), box, "开关没被换掉");
    assert.equal(box.disabled, false);
    assert.equal(box.checked, true, "发出去之后显示已写入的状态");
    // 宿主的新值随快照回来:这一拍才重建,焦点回到开关上
    const first = F0.bindings[0];
    await fx.push(SNAPSHOT(fixture({ bindings: [{ ...clone(first), ducking: { ...clone(first.ducking), enabled: false } }] })));
    const after = fx.el(["field", "ducking.enabled"]);
    assert.notEqual(after, box, "前提:卡重建过");
    assert.equal(after.checked, false, "宿主的新值");
    assert.equal(fx.doc.activeElement, after, "焦点回到开关上");
  } finally { fx.restore(); }
});

// ── ⑩ 层 id 与铺满 ────────────────────────────────────────────────────────

test("AC-21.1 ⑩ 层 id 与铺满(源文本钉): 导出常量等于 my-stage-chapter-audio;开层带它并且 maximized: true 与它同在一次 open({…}) 调用里;无 DOM 环境=false", async () => {
  assert.equal(audio.CHAPTER_AUDIO_LAYER_ID, "my-stage-chapter-audio");
  assert.match(CODE, /export const CHAPTER_AUDIO_LAYER_ID = "my-stage-chapter-audio";/);
  assert.match(CODE, /id: CHAPTER_AUDIO_LAYER_ID/);
  assert.match(CODE, /maximized: true/);
  const call = CODE.slice(CODE.indexOf("id: CHAPTER_AUDIO_LAYER_ID"));
  const segment = call.slice(0, call.indexOf("})"));
  assert.match(segment, /maximized: true/, "同在一次 open({…}) 调用里");
  assert.match(CODE, /overlayOpen\(\{\s*id: CHAPTER_AUDIO_LAYER_ID,/, "确实是开层那一次调用");
  assert.doesNotMatch(CODE, /my-stage-detail|my-stage-doc|my-stage-compare|my-stage-final-video/, "不借用别的层的 id");
  // node 没有 document:不浮层、不抛
  const bare = await import(/* @vite-ignore */ `./chapter-audio.js?nodom=${++mountSeq}`);
  assert.equal(typeof globalThis.document, "undefined");
  assert.equal(bare.openChapterAudioFor({ properties: { myOriginProjectId: "p1", myOriginEpisodeId: "chapter-001" } }), false);
  assert.equal(bare.closeChapterAudio(), false);
});
