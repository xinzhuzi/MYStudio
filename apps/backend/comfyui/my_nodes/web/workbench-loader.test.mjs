// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 后期制作工作台·画布内承载契约(workbench-loader,第四期 P2)。
 *
 * 跑法①:node --test apps/backend/comfyui/my_nodes/web/workbench-loader.test.mjs
 * 跑法②(cwd=apps/):npx vitest run --config frontend/config/vite.config.ts \
 *   backend/comfyui/my_nodes/web/workbench-loader.test.mjs
 * (后缀必须是 .mjs:引擎前端会把扩展目录下的 .js 当插件脚本加载,同目录惯例见
 *  stage-ui/detail.test.mjs 头注。双 runner 适配同 open-workflow-decision.test.mjs。)
 *
 * 钉面(任务档 prd.md 附「P2 画布内打开」做法与 AC-P2 的机器可钉部分;真机读数另验):
 *  A C23 平台开关:载荷 workbenchAvailable===true 才可用;false/缺席=不可用;
 *    P2–P4 自验走显式调试开关(localStorage 键,缺省关)。
 *  B 地址:同源相对地址 /extensions/my-nodes/workbench/index.html——节点包网页目录
 *    (=WEB_DIRECTORY)整体挂在 /extensions/my-nodes 下,目录名 web 不进 URL(P1 实读更正,
 *    详设原写多一段 web/);带 project/episode 参数,取值经白名单校验与编码。
 *  C 消息协议:只认本工作台 iframe 窗口发来的、带固定来源标记的已知类型消息。
 *  D 脏数据守卫:页面报有未存改动时三种关闭不得直接拆层——先让页面存盘或让用户
 *    确认放弃;存盘失败/超时保持打开。
 *  E 承载:铺满态挂同源 iframe、body 零内边距;重复打开不重建不重载;关闭=拆层并
 *    移除 iframe、注销监听。打开零写入(不碰浏览器存储写入、不过桥)。
 *  F 统一壳守卫回归:无 beforeClose 的层关闭行为与从前一致(✕/Esc/遮罩/handle/直关/关栈顶);
 *    有守卫且被拦时六条路全部不拆层;force 直关越过守卫;守卫抛错不困住用户。
 *  G 源码契约:stage-node.js 不可直 import(顶层 import /scripts/app.js),走源码串。
 */

const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)); // apps/backend/comfyui/my_nodes/web
const loader = await import("./workbench-loader.js");
const overlay = await import("./stage-ui/overlay.js");
const workbenchUI = (await import("./stage-ui/workbench.js")).default;

const {
  WORKBENCH_LAYER_ID,
  WORKBENCH_PAGE_PATH,
  WORKBENCH_DEBUG_KEY,
  WORKBENCH_UNAVAILABLE_TEXT,
  WORKBENCH_TITLE,
  WORKBENCH_MESSAGES,
  WORKBENCH_EXPORT_BUTTON_LABEL,
  EXPORT_TERMINAL_STATES,
  DEFAULT_SAVE_TIMEOUT_MS,
  sanitizeOriginId,
  buildWorkbenchUrl,
  debugOpenEnabled,
  workbenchAvailability,
  readPageMessage,
  createWorkbenchGuard,
  createWorkbenchHost,
} = loader;

// ── 夹具:最小假 DOM(壳与承载只用到的面)+ 手动计时器 ─────────────────────

class FakeElement {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.nodeType = 1;
    this.children = [];
    this.parentElement = null;
    this.attributes = {};
    this.listeners = {};
    this.style = {};
    this.dataset = {};
    this.textContent = "";
    this._className = "";
    this.classList = {
      toggle: (name, force) => {
        const set = new Set(this._className.split(/\s+/).filter(Boolean));
        const on = force === undefined ? !set.has(name) : Boolean(force);
        if (on) set.add(name); else set.delete(name);
        this._className = [...set].join(" ");
        return on;
      },
      contains: (name) => this._className.split(/\s+/).includes(name),
    };
  }
  get className() { return this._className; }
  set className(value) { this._className = String(value); }
  append(...nodes) {
    for (const node of nodes) {
      if (node.parentElement) node.parentElement.children = node.parentElement.children.filter((c) => c !== node);
      node.parentElement = this;
      this.children.push(node);
    }
  }
  appendChild(node) { this.append(node); return node; }
  setAttribute(name, value) { this.attributes[name] = String(value); if (name === "id") this.id = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
    this.parentElement = null;
  }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
  dispatch(type, event = {}) {
    event.target ??= this;
    for (const fn of [...(this.listeners[type] || [])]) fn(event);
  }
  /** 只支持「.类名」单选择器(壳与承载只用到这里) */
  querySelector(selector) {
    const cls = selector.replace(/^\./, "");
    const stack = [...this.children];
    while (stack.length) {
      const el = stack.shift();
      if (el.classList.contains(cls)) return el;
      stack.push(...el.children);
    }
    return null;
  }
  focus() { this.focused = true; }
}

function fakeDom() {
  const doc = new FakeElement("#document");
  doc.head = new FakeElement("head");
  doc.body = new FakeElement("body");
  doc.createElement = (tag) => new FakeElement(tag);
  doc.getElementById = (id) => {
    const find = (el) => {
      for (const child of el.children) {
        if (child.id === id) return child;
        const hit = find(child);
        if (hit) return hit;
      }
      return null;
    };
    return find(doc.head) ?? find(doc.body);
  };
  return doc;
}

function fakeWindow() {
  const win = new FakeElement("window");
  win.location = { origin: "http://127.0.0.1:17001" };
  return win;
}

function manualTimers() {
  let next = 0;
  const pending = new Map();
  return {
    set(fn, ms) { next += 1; pending.set(next, { fn, ms }); return next; },
    clear(id) { pending.delete(id); },
    fireFirst() { const [id, t] = [...pending.entries()][0]; pending.delete(id); t.fn(); },
    msOf(id) { return pending.get(id)?.ms; },
    get size() { return pending.size; },
  };
}

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), map };
}

const memoryStorage = (value) => ({ getItem: (key) => (key === WORKBENCH_DEBUG_KEY ? value : null) });

/** 假 iframe 的 contentWindow:记录宿主发来的消息 */
function attachContentWindow(iframe) {
  const posted = [];
  iframe.contentWindow = {
    posted,
    postMessage(message, targetOrigin) { posted.push({ message, targetOrigin }); },
  };
  return iframe.contentWindow;
}

/** 壳(overlay.js)读全局 document,ui-feedback 读全局 window:装上假件,用完还原 */
function installGlobals(doc, win) {
  const prev = { document: globalThis.document, window: globalThis.window };
  globalThis.document = doc;
  globalThis.window = win;
  return () => {
    if (prev.document === undefined) delete globalThis.document; else globalThis.document = prev.document;
    if (prev.window === undefined) delete globalThis.window; else globalThis.window = prev.window;
  };
}

/** 跑一段需要全局 DOM 的用例:装假件 → fn → 还原(异常也还原) */
async function withHost(options, fn) {
  const fx = mountHost(options);
  try {
    await fn(fx);
  } finally {
    for (const layer of overlay.state()) overlay.close(layer.id, { force: true });
    fx.restore();
  }
}

function mountHost({ storage = fakeStorage() } = {}) {
  const doc = fakeDom();
  const win = fakeWindow();
  const restore = installGlobals(doc, win);
  const timers = manualTimers();
  const toasts = [];
  const host = createWorkbenchHost({
    overlay,
    feedback: { toast: (message, options) => toasts.push({ message, kind: options?.kind }) },
    doc,
    win,
    storage,
    timers,
    newRequestId: (() => { let n = 0; return () => `wb-save-${++n}`; })(),
  });
  const layer = () => overlay.state().find((l) => l.id === WORKBENCH_LAYER_ID) ?? null;
  const mask = () => doc.body.children.find((c) => c.classList.contains("ov-mask")) ?? null;
  const head = () => mask()?.children.find((c) => c.classList.contains("ov-panel"))?.children.find((c) => c.classList.contains("ov-head")) ?? null;
  const body = () => mask()?.children.find((c) => c.classList.contains("ov-panel"))?.children.find((c) => c.classList.contains("ov-body")) ?? null;
  const iframe = () => body()?.children.find((c) => c.tagName === "IFRAME") ?? null;
  const headButton = (cls) => head()?.children.find((c) => c.tagName === "BUTTON" && c.classList.contains(cls)) ?? null;
  const guardBar = () => body()?.children.find((c) => c.classList.contains("ov-wb-guard")) ?? null;
  const guardChoice = (choice) => guardBar()?.children.find((c) => c.dataset.wbChoice === choice) ?? null;
  const pageSays = (data) => win.dispatch("message", { source: iframe()?.contentWindow ?? {}, data });
  return { host, doc, win, timers, toasts, layer, mask, body, iframe, headButton, guardBar, guardChoice, pageSays, restore };
}

// ── A C23 平台开关 ─────────────────────────────────────────────────────────

test("A1 C23 平台开关:载荷 workbenchAvailable===true 才可用;false/缺席=不可用;文案=本机暂未开放", () => {
  assert.equal(WORKBENCH_UNAVAILABLE_TEXT, "本机暂未开放");
  assert.deepEqual(workbenchAvailability({ workbenchAvailable: true }, { storage: fakeStorage() }), { available: true, source: "payload" });
  assert.deepEqual(workbenchAvailability({ workbenchAvailable: false }, { storage: fakeStorage() }), { available: false, source: "none" });
  // 载荷缺席/非对象/真值字符串:一律按不可用处理(不把 "true" 之类的字符串当真)
  assert.deepEqual(workbenchAvailability({}, { storage: fakeStorage() }), { available: false, source: "none" });
  assert.deepEqual(workbenchAvailability(null, { storage: fakeStorage() }), { available: false, source: "none" });
  assert.deepEqual(workbenchAvailability({ workbenchAvailable: "true" }, { storage: fakeStorage() }), { available: false, source: "none" });
});

test("A2 C23 调试开关:仅 localStorage 键 manying.workbench.debugOpen=\"1\" 放开;缺省关,别的值不算", () => {
  assert.equal(WORKBENCH_DEBUG_KEY, "manying.workbench.debugOpen");
  assert.equal(debugOpenEnabled(fakeStorage()), false);
  assert.equal(debugOpenEnabled(fakeStorage({ [WORKBENCH_DEBUG_KEY]: "1" })), true);
  assert.equal(debugOpenEnabled(fakeStorage({ [WORKBENCH_DEBUG_KEY]: "true" })), false);
  assert.equal(debugOpenEnabled(fakeStorage({ "other.key": "1" })), false);
  // 存储不可用(隐私模式抛错/缺席):按关处理,不抛
  assert.equal(debugOpenEnabled({ getItem() { throw new Error("denied"); } }), false);
  assert.equal(debugOpenEnabled(undefined), false);
  assert.deepEqual(workbenchAvailability({}, { storage: fakeStorage({ [WORKBENCH_DEBUG_KEY]: "1" }) }), { available: true, source: "debug" });
});

test("A3 节点面消费开关:载荷不可用且无调试开关 → 节点体显示「本机暂未开放」;可用 → 不显示", () => {
  const off = workbenchUI.render({ key: "workbench", tracks: [] });
  assert.match(off, /本机暂未开放/);
  assert.match(off, /data-workbench-state="unavailable"/);
  const on = workbenchUI.render({ key: "workbench", workbenchAvailable: true, tracks: [] });
  assert.doesNotMatch(on, /本机暂未开放/);
  // 轨道行照旧直渲(在役行为不动)
  const rows = workbenchUI.render({ key: "workbench", workbenchAvailable: true, tracks: [{ name: "轨道一", state: "ready", count: 3, mediaCount: 2, duration: 65 }] });
  assert.match(rows, /轨道一/);
});

// ── B 地址 ─────────────────────────────────────────────────────────────────

test("B1 地址:同源相对路径 /extensions/my-nodes/workbench/index.html(目录名 web 不进 URL)", () => {
  assert.equal(WORKBENCH_PAGE_PATH, "/extensions/my-nodes/workbench/index.html");
  assert.doesNotMatch(WORKBENCH_PAGE_PATH, /\/web\/workbench/);
});

test("B2 地址参数:project/episode 白名单校验后编码带上;非法/缺席省略", () => {
  assert.equal(sanitizeOriginId(" proj-01 "), "proj-01");
  assert.equal(sanitizeOriginId("chapter_001.1"), "chapter_001.1");
  assert.equal(sanitizeOriginId(""), "");
  assert.equal(sanitizeOriginId(null), "");
  assert.equal(sanitizeOriginId("<script>alert(1)</script>"), "");
  assert.equal(sanitizeOriginId("a/b?c=#d"), "");
  assert.equal(sanitizeOriginId("x".repeat(129)), "");
  assert.equal(buildWorkbenchUrl({ projectId: "proj-01", episodeId: "chapter-001" }),
    "/extensions/my-nodes/workbench/index.html?project=proj-01&episode=chapter-001");
  assert.equal(buildWorkbenchUrl({ projectId: "p&1", episodeId: "" }),
    "/extensions/my-nodes/workbench/index.html?project=p%261");
  assert.equal(buildWorkbenchUrl({ projectId: "<bad>", episodeId: "<bad>" }), WORKBENCH_PAGE_PATH);
  assert.equal(buildWorkbenchUrl(), WORKBENCH_PAGE_PATH);
});

// ── C 消息协议 ─────────────────────────────────────────────────────────────

test("C1 消息协议:只认本 iframe 窗口 + 固定来源标记 + 已知类型;其余一概不认", () => {
  assert.deepEqual(WORKBENCH_MESSAGES, {
    PAGE_SOURCE: "manying-workbench-page",
    HOST_SOURCE: "manying-workbench-host",
    DIRTY: "dirty",
    SAVED: "saved",
    SAVE_REQUESTED: "save-requested",
    CLOSE_REQUEST: "close-request",
    CONTEXT: "context",
    SAVE: "save",
    EXPORT_STATUS: "export-status", // P4 导出状态流转(宿主 → 页面)
    READY: "ready", // P6(1201)就绪握手:页面监听挂好 → 宿主才投上下文
    OPEN_FAILED: "open-failed", // P6(1201)U-P6-1(a) 呈现层:宿主 → 页面,打开失败说明(含宿主可读拒的逐条清单)
  });
  // 协议全集按方向钉死(1201 U-P6-1(a) 呈现层):页面 → 宿主恰五型=readPageMessage 白名单;
  // 宿主 → 页面四型——从页面方向发来一律不认(页面不得伪造宿主的上下文/存盘请求/拒答)。
  const PAGE_TO_HOST = ["ready", "dirty", "saved", "close-request", "save"];
  const HOST_TO_PAGE = ["save-requested", "context", "export-status", "open-failed"];
  const typeValues = Object.entries(WORKBENCH_MESSAGES)
    .filter(([key]) => key !== "PAGE_SOURCE" && key !== "HOST_SOURCE")
    .map(([, value]) => value)
    .sort();
  assert.deepEqual(typeValues, [...PAGE_TO_HOST, ...HOST_TO_PAGE].sort(), "协议全集:新增类型必须在此登记方向");
  const mine = {};
  const foreign = {};
  const page = (data) => readPageMessage({ source: mine, data }, mine);
  assert.deepEqual(page({ source: "manying-workbench-page", type: "ready" }), { type: "ready" }, "ready 无载荷,归一为 {type}(P6 就绪握手)");
  assert.deepEqual(page({ source: "manying-workbench-page", type: "dirty", dirty: true }), { type: "dirty", dirty: true });
  assert.deepEqual(page({ source: "manying-workbench-page", type: "dirty" }), { type: "dirty", dirty: false });
  assert.deepEqual(page({ source: "manying-workbench-page", type: "saved", requestId: "r1", ok: true }), { type: "saved", requestId: "r1", ok: true });
  assert.deepEqual(page({ source: "manying-workbench-page", type: "close-request" }), { type: "close-request" });
  // 别的窗口发来的同款消息:不认(防串台)
  assert.equal(readPageMessage({ source: foreign, data: { source: "manying-workbench-page", type: "dirty", dirty: true } }, mine), null);
  // 来源标记不对/类型未知/非对象:不认
  assert.equal(page({ source: "other", type: "dirty", dirty: true }), null);
  assert.equal(page({ source: "manying-workbench-page", type: "save-now" }), null);
  assert.equal(page("dirty"), null);
  assert.deepEqual(page({ source: "manying-workbench-page", type: "save", requestId: "r1", project: { tracks: [] } }),
    { type: "save", requestId: "r1", project: { tracks: [] } });
  assert.equal(page({ source: "manying-workbench-page", type: "save", requestId: "r1" }).project, null);
  assert.equal(page(null), null);
  assert.equal(page({ source: "manying-workbench-host", type: "save-requested", requestId: "x" }), null);
  // 方向全集:五个页面 → 宿主类型全部受理;四个宿主 → 页面类型从页面方向发来全部不认
  for (const type of PAGE_TO_HOST) {
    assert.notEqual(page({ source: "manying-workbench-page", type, requestId: "r1", ok: true }), null, `页面 → 宿主类型 ${type} 须受理`);
  }
  for (const type of HOST_TO_PAGE) {
    assert.equal(
      page({ source: "manying-workbench-page", type, requestId: "r1", ok: true, dirty: true, project: {}, context: {}, status: {}, message: "伪造" }),
      null,
      `宿主 → 页面类型 ${type} 从页面方向发来不认`,
    );
  }
});

// ── D 脏数据守卫(纯逻辑,端口全假) ────────────────────────────────────────

function guardFixture() {
  const timers = manualTimers();
  const log = [];
  let choice = null;
  const guard = createWorkbenchGuard({
    askUser: (onChoice) => { log.push("ask"); choice = onChoice; },
    requestSave: (requestId) => log.push(`save:${requestId}`),
    close: () => log.push("close"),
    toast: (message, kind) => log.push(`toast:${kind}:${message}`),
    timers,
    saveTimeoutMs: 15000,
    newRequestId: () => "req-1",
  });
  return { guard, log, timers, choose: (value) => choice(value) };
}

test("D1 守卫:页面没报未存改动 → 关闭放行(不问、不存)", () => {
  const { guard, log } = guardFixture();
  assert.equal(guard.dirty, false);
  assert.equal(guard.beforeClose(), true);
  assert.deepEqual(log, []);
  guard.setDirty(true);
  guard.setDirty(false);
  assert.equal(guard.beforeClose(), true, "页面报已存盘后恢复直接关闭");
  assert.deepEqual(log, []);
});

test("D2 守卫:有未存改动 → 三种关闭都不直接拆层:放弃→关;继续编辑→留着;存盘→先经 postMessage 让页面存", () => {
  // 放弃改动
  let f = guardFixture();
  f.guard.setDirty(true);
  assert.equal(f.guard.beforeClose(), false);
  assert.equal(f.guard.dirty, true, "被拦下时层仍在,未存状态不变");
  assert.deepEqual(f.log, ["ask"]);
  f.choose("discard");
  assert.equal(f.log.at(-1), "close");
  assert.equal(f.guard.dirty, false);
  // 继续编辑
  f = guardFixture();
  f.guard.setDirty(true);
  f.guard.beforeClose();
  f.choose("cancel");
  assert.deepEqual(f.log, ["ask"], "继续编辑:不关、不存");
  assert.equal(f.guard.dirty, true);
  // 存盘并关闭
  f = guardFixture();
  f.guard.setDirty(true);
  f.guard.beforeClose();
  f.choose("save");
  assert.deepEqual(f.log, ["ask", "save:req-1"], "存盘请求经消息端口发出");
  assert.equal(f.log.includes("close"), false, "页面还没回话,不拆层");
  assert.equal(f.timers.size, 1, "存盘等待挂超时");
  assert.equal(f.timers.msOf(1), 15000);
});

test("D3 守卫:存盘回执 ok→关;失败→报错保持打开;requestId 对不上→不理;超时→报错保持打开", () => {
  // ok
  let f = guardFixture();
  f.guard.setDirty(true);
  f.guard.beforeClose();
  f.choose("save");
  assert.equal(f.guard.handleSaved({ type: "saved", requestId: "req-1", ok: false }), true, "失败回执被受理");
  assert.equal(f.log.at(-1).startsWith("toast:error:"), true, f.log.at(-1));
  assert.equal(f.log.includes("close"), false);
  assert.equal(f.guard.dirty, true);
  assert.equal(f.timers.size, 0, "失败回执到账即撤超时");
  // 失败后没有新的存盘请求在等:迟到的 ok 回执不被受理(不误关)
  assert.equal(f.guard.handleSaved({ type: "saved", requestId: "req-1", ok: true }), false);
  assert.equal(f.log.includes("close"), false);
  // 用户再关一次 → 再存 → ok 回执 → 拆层
  f.guard.beforeClose();
  f.choose("save");
  assert.equal(f.guard.handleSaved({ type: "saved", requestId: "req-1", ok: true }), true);
  assert.equal(f.log.at(-1), "close");
  assert.equal(f.timers.size, 0, "回执到账即撤超时");
  // requestId 对不上
  f = guardFixture();
  f.guard.setDirty(true);
  f.guard.beforeClose();
  f.choose("save");
  assert.equal(f.guard.handleSaved({ type: "saved", requestId: "other", ok: true }), false);
  assert.equal(f.log.includes("close"), false);
  // 超时
  f.timers.fireFirst();
  assert.equal(f.log.at(-1).startsWith("toast:error:"), true, f.log.at(-1));
  assert.equal(f.log.includes("close"), false, "超时不拆层、不丢改动");
  // 超时后迟到的回执不再触发关闭
  assert.equal(f.guard.handleSaved({ type: "saved", requestId: "req-1", ok: true }), false);
  assert.equal(f.log.includes("close"), false);
});

test("D4 守卫:追问条已摆出时不重复追问;存盘等待中用户改选放弃→撤超时并关;dispose 撤超时", () => {
  const f = guardFixture();
  f.guard.setDirty(true);
  f.guard.beforeClose();
  f.guard.beforeClose();
  assert.deepEqual(f.log, ["ask"], "第二次关闭请求不重复追问");
  f.choose("save");
  f.guard.beforeClose();
  f.choose("discard");
  assert.equal(f.timers.size, 0);
  assert.equal(f.log.at(-1), "close");
  const g = guardFixture();
  g.guard.setDirty(true);
  g.guard.beforeClose();
  g.choose("save");
  g.guard.dispose();
  assert.equal(g.timers.size, 0);
  assert.equal(g.guard.beforeClose(), false, "已销毁的守卫不再放行关闭(层已不存在)");
  g.choose = null;
});

// ── E 承载(假 DOM 上跑真壳) ──────────────────────────────────────────────

test("E1 承载:打开=铺满态同源 iframe,body 零内边距,标题/副题在案", async () => {
  await withHost(undefined, (fx) => {
  assert.equal(fx.host.isOpen(), false);
  assert.equal(fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" }), true);
  assert.equal(fx.host.isOpen(), true);
  assert.equal(fx.layer()?.maximized, true, "默认铺满态");
  assert.equal(fx.layer()?.title, WORKBENCH_TITLE);
  assert.equal(WORKBENCH_TITLE, "后期制作工作台");
  const frame = fx.iframe();
  assert.ok(frame, "iframe 挂在层 body 里");
  assert.equal(frame.getAttribute("src"), "/extensions/my-nodes/workbench/index.html?project=proj-01&episode=chapter-001");
  assert.equal(frame.getAttribute("title"), WORKBENCH_TITLE);
  assert.equal(frame.parentElement, fx.body());
  assert.ok(fx.body().classList.contains("ov-body--flush"), "工作台层 body 走零内边距样式");
  assert.equal(fx.body().style.padding ?? "", "", "零内边距由样式类给,不叠内联内边距");
  // 壳样式表里零内边距规则在案(不是只挂了类名)
  const style = fx.doc.getElementById("my-stage-overlay-styles");
  assert.match(style.textContent, /\.ov-body--flush\{[^}]*padding:0/);
  assert.match(style.textContent, /\.ov-panel--max\{width:calc\(100vw - 48px\);height:calc\(100vh - 48px\)/);
  // 关闭即拆层并移除 iframe
  assert.equal(fx.host.close(), true);
  assert.equal(fx.layer(), null);
  assert.equal(frame.parentElement, null, "iframe 随层移除");
  assert.equal(fx.mask(), null);
  });
});

test("E2 承载:重复打开不重建不重载(同一个 iframe、src 不变、层栈仍一层)", async () => {
  await withHost(undefined, (fx) => {
  fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
  const frame = fx.iframe();
  const src = frame.getAttribute("src");
  assert.equal(fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" }), true);
  assert.equal(fx.iframe(), frame);
  assert.equal(frame.getAttribute("src"), src);
  assert.equal(overlay.state().length, 1);
  fx.host.close();
  });
});

test("E3 脏数据守卫端到端:页面报未存改动 → ✕/Esc/遮罩都先追问;存盘经 postMessage 到本 iframe;回执 ok 才拆层", async () => {
  await withHost(undefined, (fx) => {
  fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
  const frame = fx.iframe();
  const cw = attachContentWindow(frame);
  fx.pageSays({ source: "manying-workbench-page", type: "dirty", dirty: true });
  // ✕
  fx.headButton("ov-x").dispatch("click");
  assert.ok(fx.layer(), "✕ 被拦下,层仍在");
  assert.ok(fx.guardBar(), "追问条摆出");
  assert.equal(cw.posted.length, 0, "还没选,不发存盘请求");
  // Esc(栈顶层)与点遮罩:同样不拆层,且不重复追问
  fx.doc.dispatch("keydown", { key: "Escape" });
  assert.ok(fx.layer());
  fx.mask().dispatch("click", { target: fx.mask() });
  assert.ok(fx.layer());
  // 选「存盘并关闭」→ 消息只发给本 iframe 窗口、目标来源=本页来源
  fx.guardChoice("save").dispatch("click");
  assert.equal(cw.posted.length, 1);
  assert.deepEqual(cw.posted[0].message, { source: "manying-workbench-host", type: "save-requested", requestId: "wb-save-1" });
  assert.equal(cw.posted[0].targetOrigin, "http://127.0.0.1:17001");
  assert.ok(fx.layer(), "存盘回执未到,不拆层");
  // 回执失败:报错保持打开
  fx.pageSays({ source: "manying-workbench-page", type: "saved", requestId: "wb-save-1", ok: false, error: "基线过期" });
  assert.ok(fx.layer());
  assert.equal(fx.toasts.at(-1).kind, "error");
  assert.match(fx.toasts.at(-1).message, /基线过期/);
  // 再关一次 → 追问 → 存盘 → 回执 ok → 拆层
  fx.headButton("ov-x").dispatch("click");
  fx.guardChoice("save").dispatch("click");
  fx.pageSays({ source: "manying-workbench-page", type: "saved", requestId: "wb-save-2", ok: true });
  assert.equal(fx.layer(), null, "存盘成功后拆层");
  assert.equal(frame.parentElement, null);
  assert.equal(fx.guardBar(), null, "追问条随层清掉");
  assert.equal(fx.win.listeners.message?.length ?? 0, 0, "消息监听随层注销");
  });
});

test("E4 脏数据守卫端到端:放弃改动→直接拆层;继续编辑→留着并收起追问条;存盘超时→报错保持打开", async () => {
  await withHost(undefined, (fx) => {
  fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
  const frame = fx.iframe();
  attachContentWindow(frame);
  fx.pageSays({ source: "manying-workbench-page", type: "dirty", dirty: true });
  fx.headButton("ov-x").dispatch("click");
  fx.guardChoice("cancel").dispatch("click");
  assert.ok(fx.layer());
  assert.equal(fx.guardBar(), null, "继续编辑:收起追问条");
  // 存盘超时
  fx.headButton("ov-x").dispatch("click");
  fx.guardChoice("save").dispatch("click");
  fx.timers.fireFirst();
  assert.ok(fx.layer(), "超时不拆层");
  assert.equal(fx.toasts.at(-1).kind, "error");
  // 放弃改动
  fx.headButton("ov-x").dispatch("click");
  fx.guardChoice("discard").dispatch("click");
  assert.equal(fx.layer(), null);
  assert.equal(frame.parentElement, null);
  });
});

test("E5 串台防护:别的窗口发来的 dirty 消息不认,关闭照旧直接拆层;页面主动请求关闭经守卫", async () => {
  await withHost(undefined, (fx) => {
  fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
  attachContentWindow(fx.iframe());
  fx.win.dispatch("message", { source: {}, data: { source: "manying-workbench-page", type: "dirty", dirty: true } });
  assert.equal(fx.host.close(), true, "串台消息没把层置脏");
  assert.equal(fx.layer(), null);
  // 页面主动请求关闭(iframe 内的 Esc 到不了父文档,由页面转发):有未存改动时同样先追问
  fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
  attachContentWindow(fx.iframe());
  fx.pageSays({ source: "manying-workbench-page", type: "dirty", dirty: true });
  fx.pageSays({ source: "manying-workbench-page", type: "close-request" });
  assert.ok(fx.layer());
  assert.ok(fx.guardBar());
  fx.guardChoice("discard").dispatch("click");
  assert.equal(fx.layer(), null);
  assert.equal(fx.host.close(), false, "层已不在:关无可关");
  });
});

test("E6 打开零写入:承载件不写浏览器存储;save 存盘只经宿主互斥锁段(写入口唯一)", async () => {
  const storage = fakeStorage();
  await withHost({ storage }, (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    fx.host.close();
  });
  assert.equal(storage.map.size, 0, "打开/关闭不写 localStorage");
  const src = readFileSync(path.join(HERE, "workbench-loader.js"), "utf8");
  assert.doesNotMatch(src, /\.setItem\(/, "承载件不得写浏览器存储");
  // P3 桥面:open/save 只经 bridgeFetch(带令牌/401 重取)与可等待动作提交
  assert.match(src, /bridgeFetch\(/, "存盘/open 走 bridgeFetch 统一鉴权口");
  assert.match(src, /postActionAwaitable\(/, "存盘动作走可等待提交");
  assert.doesNotMatch(src, /openStageWorkflowIntoCanvas|openShotVideoWorkflowIntoCanvas/, "不另开画布/不切工作流");
  // P6 装机验收定谳(1201 §9):bridgeFetch 不补前缀,相对路径请求落引擎 origin(17001)而非
  // sidecar(17595)——上下文暂存恒 404、页面 15s 空态。所有 bridgeFetch 调用必带 ${BRIDGE_URL} 前缀。
  const relativeCalls = [...src.matchAll(/bridgeFetch\(\s*"\/[^`$]*"/g)].map((m) => m[0]);
  assert.deepEqual(relativeCalls, [], "bridgeFetch 不得用相对路径(会落引擎 origin)");
  assert.match(src, /import \{[^}]*BRIDGE_URL[^}]*\} from "\.\/bridge-action\.js"/, "从 bridge-action 导入 BRIDGE_URL");
  assert.ok((src.match(/bridgeFetch\(`\$\{BRIDGE_URL\}\/comfy\/bridge\/workbench/g) || []).length >= 2, "上下文/导出状态轮询走 sidecar 绝对地址");
  assert.match(src, /bridgeFetch\(`\$\{BRIDGE_URL\}\/comfy\/bridge\/workbench\/project`/, "存盘暂存 POST 走 sidecar 绝对地址");
  // P6 第四轮定谳(1201 §11):loader 取到上下文即 postMessage,而页面在 useEffect 里才挂监听——
  // 重开时上下文已暂存 t+10ms 即到,消息落在监听挂上之前而丢,页面恒空态。须就绪握手:
  // 收到页面 ready 才投递;上下文先到则挂起待 ready。
  assert.ok(/READY:\s*"ready"/.test(src), "消息常量须含页面→宿主的 READY");
  assert.match(src, /message\.type === WORKBENCH_MESSAGES\.READY/, "loader 须处理页面 ready 回声");
  assert.match(src, /deliverContextWhenReady|pendingContext/, "上下文须按就绪握手投递(未就绪则挂起)");
  // 1201 评审修订(P0):open 动作的回包是 sidecar 的入队回执 {id,kind,duplicate}(bridge_actions.submit,
  // 无 ok/message),不是宿主结果——宿主结果经上下文暂存端点回(成功=上下文+openId;拒答/失败=
  // {…,openId,openFailed:{message}})。d67f8a108/d5d8bf933 把回包当结果判 ok:回包没有 ok 字段 →
  // 生产缺省桥下每次打开都被判成拒答、宿主却照常建会话暂存(悬空)。
  const openPipeline = src.slice(src.indexOf("const openId = newOpenId();"), src.indexOf("deliverContextWhenReady(stash);\n        } catch"));
  assert.ok(openPipeline.length > 0, "open 管线段定位在案");
  assert.doesNotMatch(openPipeline, /reply\?\.ok/, "入队回执不得当宿主结果判 ok");
  assert.match(openPipeline, /await bridge\.openWorkbenchAction\(projectId, episodeId, openId\);/, "open 动作带本次 openId(经 note 往返)");
  assert.match(openPipeline, /await bridge\.fetchContext\(openId\)/, "按本次 openId 取结果");
  assert.match(openPipeline, /deliverOpenFailedWhenReady\(/, "拒答须经 open-failed 投给页面空态");
  assert.match(openPipeline, /toast\("工作台未能打开:原因见工作台内说明", "error"\);/, "提示条只留一句指路");
  assert.match(openPipeline, /toast\("工作台未能打开[\s\S]*return;/, "拒答后不得投上下文");
  assert.match(src, /postActionAwaitable\("workbench-open", openId, originProjectId, originEpisodeId\)/, "动作 note=openId(渲染层 item.note 透传)");
  assert.match(src, /stash\.openId === openId/, "轮询只认本次 openId 的暂存(上次拒答/旧上下文不被首轮询误读)");
  // 宿主 → 页面的打开失败说明走就绪握手(页面未 ready 则挂起),与上下文同一投递口
  assert.match(src, /OPEN_FAILED:\s*"open-failed"/, "消息常量须含宿主 → 页面的 OPEN_FAILED");
  assert.match(src, /type: WORKBENCH_MESSAGES\.OPEN_FAILED, message \}/, "open-failed 载荷={message}(拒答原文,逐字)");
});

test("E7 副题(1210 甲-9):工作台层副题只留章代号,不带项目编号;项目编号仍随地址参数交给页面", async () => {
  await withHost(undefined, (fx) => {
    assert.equal(fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" }), true);
    // 壳头部的副题元素就是用户看到的那一行(层栈快照 state() 不带 sub,读渲染结果)
    const panel = fx.mask()?.children.find((child) => child.classList.contains("ov-panel"));
    const sub = panel?.children.find((child) => child.classList.contains("ov-head"))?.querySelector(".ov-sub");
    assert.ok(sub, "壳头部有副题元素");
    assert.equal(sub.textContent, "chapter-001");
    assert.equal(sub.textContent.includes("proj-01"), false, "副题不带项目编号");
    // 副题去编号不等于页面拿不到项目:地址参数照旧
    assert.equal(fx.iframe()?.getAttribute("src"), "/extensions/my-nodes/workbench/index.html?project=proj-01&episode=chapter-001");
    fx.host.close();
  });
});

// ── H 第四期 P4 导出(通道 b):壳栏入口 → 存盘管线 → workbench-export ────────

/** 带假桥的承载夹具:记录导出链每一步;页面回执/轮询全注入,零网络 */
function mountExportHost(overrides = {}) {
  const calls = { openAction: [], fetchContext: 0, saveProject: [], exportProject: [], pollStatuses: [] };
  const doc = fakeDom();
  const win = fakeWindow();
  const restore = installGlobals(doc, win);
  const timers = manualTimers();
  const toasts = [];
  let requestSeq = 0;
  const host = createWorkbenchHost({
    overlay,
    feedback: { toast: (message, options) => toasts.push({ message, kind: options?.kind }) },
    doc,
    win,
    timers,
    saveTimeoutMs: overrides.saveTimeoutMs,
    newRequestId: () => `wb-save-${++requestSeq}`,
    bridge: {
      // 新契约(评审修订):openWorkbenchAction 回入队回执(不是结果);fetchContext(openId) 回本次暂存
      async openWorkbenchAction(projectId, episodeId, openId) {
        calls.openAction.push({ projectId, episodeId, openId });
        if (overrides.openAction) return overrides.openAction(projectId, episodeId);
        return { id: 1, kind: "workbench-open", duplicate: false };
      },
      async fetchContext(openId) {
        calls.fetchContext += 1;
        if (overrides.fetchContextError) throw new Error(overrides.fetchContextError);
        return overrides.context ?? { exportStatus: null };
      },
      async saveProject(projectId, episodeId, project) {
        calls.saveProject.push({ projectId, episodeId, project });
        if (overrides.saveFails) throw new Error(overrides.saveFails);
        return { ok: true, message: `已保存 revision ${overrides.revision ?? 1}(摘要)`, saveId: overrides.saveId ?? "a".repeat(32) };
      },
      async exportProject(projectId, episodeId, saveId) {
        calls.exportProject.push({ projectId, episodeId, saveId });
        if (overrides.exportFails) return { ok: false, message: overrides.exportFails };
        return { ok: true, message: "导出已入队: job-1" };
      },
      async pollExportStatus(onStatus) {
        const statuses = overrides.statuses ?? [
          { state: "queued", progress: 0, message: "已入持久队列: job-1" },
          { state: "running", progress: 0.4, message: "持久队列 running" },
          { state: "succeeded", progress: 1, message: "成片渲染完成(已登记)", finalPath: "/data/output.mp4" },
        ];
        for (const status of statuses) {
          calls.pollStatuses.push(status);
          onStatus(status);
          if (EXPORT_TERMINAL_STATES.has(status.state)) return status;
        }
        return null;
      },
    },
  });
  const layer = () => overlay.state().find((l) => l.id === WORKBENCH_LAYER_ID) ?? null;
  const iframe = () => {
    const mask = doc.body.children.find((c) => c.classList.contains("ov-mask")) ?? null;
    const body = mask?.children.find((c) => c.classList.contains("ov-panel"))?.children.find((c) => c.classList.contains("ov-body")) ?? null;
    return body?.children.find((c) => c.tagName === "IFRAME") ?? null;
  };
  const exportButton = () => {
    const mask = doc.body.children.find((c) => c.classList.contains("ov-mask")) ?? null;
    const body = mask?.children.find((c) => c.classList.contains("ov-panel"))?.children.find((c) => c.classList.contains("ov-body")) ?? null;
    const bar = body?.children.find((c) => c.classList.contains("ov-wb-actions")) ?? null;
    return bar?.children.find((c) => c.tagName === "BUTTON" && c.classList.contains("ov-wb-export")) ?? null;
  };
  const pageSays = (data) => win.dispatch("message", { source: iframe()?.contentWindow ?? {}, data });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return { host, doc, win, timers, toasts, calls, layer, iframe, exportButton, pageSays, settle, restore };
}

async function withExportHost(overrides, fn) {
  const fx = mountExportHost(overrides);
  try {
    await fn(fx);
  } finally {
    for (const layer of overlay.state()) overlay.close(layer.id, { force: true });
    fx.restore();
  }
}

test("H1 导出链:壳栏「导出成片」→ save-requested 带 exportAfterSave → 存盘回执 → workbench-export(note=saveId) → export-status 转发 → 终态 toast", async () => {
  await withExportHost(undefined, async (fx) => {
    assert.equal(fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" }), true);
    const button = fx.exportButton();
    assert.ok(button, "壳栏有「导出成片」按钮");
    assert.equal(button.textContent, WORKBENCH_EXPORT_BUTTON_LABEL);
    const cw = attachContentWindow(fx.iframe());
    button.dispatch("click");
    assert.equal(cw.posted.length, 1);
    assert.equal(cw.posted[0].message.type, "save-requested");
    assert.equal(cw.posted[0].message.exportAfterSave, true, "存盘请求带导出标记");
    const requestId = cw.posted[0].message.requestId;
    // 页面按原 requestId 回 SAVE(P3 既有行为,页面侧零改动)
    fx.pageSays({ source: "manying-workbench-page", type: "save", requestId, project: { id: "wb" } });
    await fx.settle(); await fx.settle(); await fx.settle();
    // 存盘走文件暂存管线;导出动作带同一 saveId
    assert.equal(fx.calls.saveProject.length, 1);
    assert.equal(fx.calls.exportProject.length, 1);
    assert.equal(fx.calls.exportProject[0].saveId, "a".repeat(32));
    assert.equal(fx.calls.exportProject[0].projectId, "proj-01");
    assert.equal(fx.calls.exportProject[0].episodeId, "chapter-001");
    // 回执与状态流都到页面:SAVED + export-status×3(页面零 fetch,由承载件代理;
    // open 管线的 context 消息与导出链无关,不进这个断言)
    const chain = cw.posted.map((p) => p.message.type).filter((t) => t !== "context");
    assert.deepEqual(chain, ["save-requested", "saved", "export-status", "export-status", "export-status"]);
    const savedReply = cw.posted.find((p) => p.message.type === "saved");
    assert.equal(savedReply.message.ok, true);
    const statuses = cw.posted.filter((p) => p.message.type === "export-status").map((p) => p.message.status);
    assert.deepEqual(statuses.at(-1), { state: "succeeded", progress: 1, message: "成片渲染完成(已登记)", finalPath: "/data/output.mp4" });
    // 终态 toast 收口
    const lastToast = fx.toasts.at(-1);
    assert.match(lastToast.message, /成片渲染完成,已登记/);
    assert.match(lastToast.message, /\/data\/output\.mp4/);
  });
});

test("H2 导出链:存盘失败(暂存/动作抛错)→ SAVED ok:false,不接导出动作", async () => {
  await withExportHost({ saveFails: "基线过期" }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    fx.exportButton().dispatch("click");
    fx.pageSays({ source: "manying-workbench-page", type: "save", requestId: cw.posted[0].message.requestId, project: {} });
    await fx.settle(); await fx.settle();
    assert.equal(fx.calls.exportProject.length, 0, "存盘失败绝不接导出");
    const saved = cw.posted.find((p) => p.message.type === "saved");
    assert.equal(saved.message.ok, false);
    assert.match(saved.message.message, /基线过期/);
  });
});

test("H3 导出链:前置清单未过(逐项可读拒)→ toast 完整清单,不做状态轮询", async () => {
  await withExportHost({ exportFails: "前置清单 1/4 项未满足: ① 本章工程已存盘且可编译、全镜 current slot 身份一致(全镜 slot 未成功)" }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    fx.exportButton().dispatch("click");
    fx.pageSays({ source: "manying-workbench-page", type: "save", requestId: cw.posted[0].message.requestId, project: {} });
    await fx.settle(); await fx.settle(); await fx.settle();
    assert.equal(fx.calls.exportProject.length, 1);
    assert.equal(fx.calls.pollStatuses.length, 0, "未入队不轮询");
    assert.ok(cw.posted.every((p) => p.message.type !== "export-status"));
    const lastToast = fx.toasts.at(-1);
    assert.equal(lastToast.kind, "error");
    assert.match(lastToast.message, /前置清单 1\/4 项未满足/);
    assert.match(lastToast.message, /全镜 slot 未成功/, "逐项可读信息完整透出,不静默");
  });
});

test("H4 导出链:页面未响应导出存盘请求(空态无工程)→ 有界超时报可读错误,不静默", async () => {
  await withExportHost({ saveTimeoutMs: 5000 }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    attachContentWindow(fx.iframe());
    fx.exportButton().dispatch("click");
    assert.equal(fx.toasts.length, 0, "窗口未到不报");
    fx.timers.fireFirst();
    assert.equal(fx.toasts.length, 1);
    assert.match(fx.toasts[0].message, /工作台未响应导出存盘请求/);
    // 页面这时才回 SAVE:认领已撤,不接导出
    fx.pageSays({ source: "manying-workbench-page", type: "save", requestId: "wb-save-1", project: {} });
    await fx.settle(); await fx.settle();
    assert.equal(fx.calls.exportProject.length, 0, "超时后迟到的存盘不接导出动作");
  });
});

test("H5 导出纪律:动作 kind 串与白名单一致;导出零浏览器存储写;导出状态只经上下文端点(工程体不经 note)", async () => {
  const src = readFileSync(path.join(HERE, "workbench-loader.js"), "utf8");
  assert.match(src, /postActionAwaitable\("workbench-export", String\(saveId \?\? ""\)/, "导出动作 note=saveId");
  assert.doesNotMatch(src, /\.setItem\(/, "导出入口不写浏览器存储");
  assert.match(src, /\$\{BRIDGE_URL\}\/comfy\/bridge\/workbench`/, "导出状态轮询走上下文端点(1201:必带 BRIDGE_URL 前缀落 sidecar)");
});

// ── J 1201 U-P6-1(a) 呈现层 + 评审修订(P0):open 结果经上下文暂存回,拒答说明投给页面空态 ──
//
// 真系统形态(评审进程内实调 bridge_actions.submit 核实;sidecar 实钉 test_bridge_actions.py:307-311):
// loader POST /comfy/bridge/actions 拿到的是 sidecar 入队回执 {id,kind,duplicate}(无 ok/message);
// 宿主算完把结果推到 POST /comfy/bridge/workbench/context(成功=上下文+openId;拒答/失败=
// {…,openId,openFailed:{message}}),loader GET /comfy/bridge/workbench 轮询取,只认本次 openId。

/** 宿主可读拒的逐条清单样例(main-workbench-chapter assertWorkbenchMediaPresent 同形:多行、含处置建议) */
const REJECT_MESSAGE = [
  "本章有 2/2 条素材盘上不存在或为空,工作台无法打开:",
  "  · sb-chapter-001-001(video;盘上不存在)",
  "  · sb-chapter-001-002(video;盘上不存在)",
  "素材路径:/data/remotion/outputs/shots/…",
  "处置:在产品里重跑本章分镜渲染队列补齐 slot 输出,或改用素材齐全的章节。",
].join("\n");

const openFailedPosts = (cw) => cw.posted.filter((p) => p.message.type === "open-failed");
const contextPosts = (cw) => cw.posted.filter((p) => p.message.type === "context");
const PAGE_READY = { source: "manying-workbench-page", type: "ready" };
const settleAll = async () => { for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

/** 桩桥夹具(新契约):openWorkbenchAction(projectId, episodeId, openId) 回入队回执;
 *  fetchContext(openId) 由 overrides.resolve(openId) 决定(桩桥自己负责对号)。 */
function mountOpenHost(overrides = {}) {
  const calls = { openAction: [], fetchContext: [] };
  const doc = fakeDom();
  const win = fakeWindow();
  const restore = installGlobals(doc, win);
  const timers = manualTimers();
  const toasts = [];
  const host = createWorkbenchHost({
    overlay,
    feedback: { toast: (message, options) => toasts.push({ message, kind: options?.kind }) },
    doc,
    win,
    timers,
    newOpenId: overrides.newOpenId ?? (() => "open-1"),
    bridge: {
      async openWorkbenchAction(projectId, episodeId, openId) {
        calls.openAction.push({ projectId, episodeId, openId });
        if (overrides.openActionError) throw new Error(overrides.openActionError);
        return { id: 1, kind: "workbench-open", duplicate: false };
      },
      async fetchContext(openId) {
        calls.fetchContext.push(openId);
        return overrides.resolve(openId);
      },
      async saveProject() { throw new Error("unused"); },
      async exportProject() { throw new Error("unused"); },
      async pollExportStatus() { return null; },
    },
  });
  const iframe = () => findIn(doc.body, (el) => el.tagName === "IFRAME");
  const pageSays = (data) => win.dispatch("message", { source: iframe()?.contentWindow ?? {}, data });
  const layer = () => overlay.state().find((l) => l.id === WORKBENCH_LAYER_ID) ?? null;
  return { host, calls, toasts, iframe, pageSays, layer, restore };
}

async function withOpenHost(overrides, fn) {
  const fx = mountOpenHost(overrides);
  try {
    await fn(fx);
  } finally {
    for (const layer of overlay.state()) overlay.close(layer.id, { force: true });
    fx.restore();
  }
}

/** sidecar 桩(按真路由语义):POST /comfy/bridge/actions → 入队回执 {id,kind,duplicate};
 *  GET /comfy/bridge/workbench → 按 script.workbenchGets 逐步回(404 或暂存对象/函数(openId))。 */
function sidecarStub(script = {}) {
  const calls = { actionsPosts: [], actionsReplies: [], workbenchGets: [] };
  let nextId = 1;
  const respond = (status, body) => ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => {
      if (status >= 400) { const error = new Error(String(status)); error.status = status; throw error; }
      return body;
    },
  });
  const steps = script.workbenchGets ?? [404];
  const fetch = async (url, init = {}) => {
    const method = String(init.method || "GET").toUpperCase();
    if (method === "POST" && String(url).endsWith("/comfy/bridge/actions")) {
      const body = JSON.parse(String(init.body));
      calls.actionsPosts.push(body);
      const receipt = { id: nextId++, kind: body.kind, duplicate: false };
      calls.actionsReplies.push(receipt);
      return respond(200, receipt);
    }
    if (method === "GET" && String(url).endsWith("/comfy/bridge/workbench")) {
      calls.workbenchGets.push(String(url));
      const step = steps[Math.min(calls.workbenchGets.length - 1, steps.length - 1)];
      if (step === 404) return respond(404, { error: "工作台上下文未暂存(先从节点打开工作台)", status: 404 });
      const openId = calls.actionsPosts[0]?.note ?? "";
      return respond(200, typeof step === "function" ? step(openId) : step);
    }
    throw new Error(`sidecar 桩未预料的请求 ${method} ${url}`);
  };
  return { fetch, calls };
}

/** 缺省真桥(不注入 bridge)+ sidecar 桩:走真 postActionAwaitable/bridgeFetch 与真轮询逻辑 */
async function withDefaultBridgeHost({ sidecar, newOpenId, now }, fn) {
  const doc = fakeDom();
  const win = fakeWindow();
  win.MY_BRIDGE_TOKEN = "test-token"; // bridgeFetch 取令牌口(window 注入优先)
  const restore = installGlobals(doc, win);
  const prevFetch = globalThis.fetch;
  globalThis.fetch = sidecar.fetch;
  const toasts = [];
  const timers = manualTimers();
  const host = createWorkbenchHost({
    overlay,
    feedback: { toast: (message, options) => toasts.push({ message, kind: options?.kind }) },
    doc,
    win,
    timers,
    sleep: async () => {}, // 轮询间隔即时(时间由 now 注入驱动)
    now: now ?? (() => 0),
    newOpenId,
  });
  const iframe = () => findIn(doc.body, (el) => el.tagName === "IFRAME");
  const pageSays = (data) => win.dispatch("message", { source: iframe()?.contentWindow ?? {}, data });
  const layer = () => overlay.state().find((l) => l.id === WORKBENCH_LAYER_ID) ?? null;
  try {
    await fn({ host, toasts, iframe, pageSays, layer });
  } finally {
    for (const layer of overlay.state()) overlay.close(layer.id, { force: true });
    globalThis.fetch = prevFetch;
    restore();
  }
}

test("J1 宿主拒答:暂存 {openId,openFailed:{message}} 的 message 原文(多行)经 open-failed 投给页面,不投上下文;入队回执不当结果;提示条一句指路", async () => {
  const stash = { originProjectId: "proj-01", originEpisodeId: "chapter-001", baseRevision: 0, mediaUrls: [], openId: "open-1", openFailed: { message: REJECT_MESSAGE } };
  // 页面已 ready,拒答后到 → 立即投递
  await withOpenHost({ resolve: async () => stash }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    fx.pageSays(PAGE_READY);
    await settleAll();
    assert.deepEqual(fx.calls.openAction, [{ projectId: "proj-01", episodeId: "chapter-001", openId: "open-1" }], "动作 note=openId");
    assert.deepEqual(fx.calls.fetchContext, ["open-1"], "按本次 openId 取结果,取到即止");
    const failed = openFailedPosts(cw);
    assert.equal(failed.length, 1, "拒答恰投一次");
    assert.equal(failed[0].message.source, "manying-workbench-host");
    assert.equal(failed[0].message.message, REJECT_MESSAGE, "拒答原文逐字(多行)投给页面,由空态承接");
    assert.equal(failed[0].targetOrigin, "http://127.0.0.1:17001");
    assert.equal(contextPosts(cw).length, 0, "拒答后没有上下文可投");
    const errors = fx.toasts.filter((toast) => toast.kind === "error");
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /工作台未能打开/, "提示条一句指路");
    assert.equal(errors[0].message.includes("\n"), false, "多行清单不再塞进 12px 提示条");
    assert.ok(fx.layer(), "层保持打开:页面空态承接说明");
  });
  // 拒答先到、页面未 ready → 挂起;ready 回声后才投(与上下文同一就绪握手)
  await withOpenHost({ resolve: async () => stash }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    await settleAll();
    assert.equal(openFailedPosts(cw).length, 0, "页面未 ready:挂起不投");
    fx.pageSays(PAGE_READY);
    assert.equal(openFailedPosts(cw).length, 1, "ready 后投递");
    assert.equal(openFailedPosts(cw)[0].message.message, REJECT_MESSAGE);
    assert.equal(contextPosts(cw).length, 0);
  });
});

test("J2 打开失败的其它形态也进同一说明面:拒答暂存缺 message → 兜底句;取结果超时/抛错、动作提交抛错 → 原因原文;提示条照报", async () => {
  await withOpenHost({ resolve: async () => ({ openId: "open-1", openFailed: {} }) }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    fx.pageSays(PAGE_READY);
    await settleAll();
    assert.equal(openFailedPosts(cw).length, 1);
    assert.match(openFailedPosts(cw)[0].message.message, /宿主拒绝了打开工作台的请求/);
    assert.equal(contextPosts(cw).length, 0);
  });
  for (const overrides of [
    { resolve: async () => { throw new Error("工作台上下文暂存超时未就绪(宿主未消费 workbench-open?)"); }, expected: /工作台上下文就绪失败\(工作台上下文暂存超时未就绪/ },
    { openActionError: "HTTP 500", expected: /工作台上下文就绪失败\(HTTP 500\)/ },
  ]) {
    await withOpenHost(overrides, async (fx) => {
      fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
      const cw = attachContentWindow(fx.iframe());
      fx.pageSays(PAGE_READY);
      await settleAll();
      assert.equal(contextPosts(cw).length, 0);
      const failed = openFailedPosts(cw);
      assert.equal(failed.length, 1);
      assert.match(failed[0].message.message, overrides.expected);
      assert.equal(fx.toasts.at(-1).kind, "error");
      assert.match(fx.toasts.at(-1).message, overrides.expected);
    });
  }
});

test("J3 打开成功路径:暂存=上下文+openId → 经就绪握手投 context(原样),零 open-failed、零 error toast", async () => {
  const stash = { openId: "open-1", originEpisodeId: "chapter-001", chapterProject: { clips: [] }, mediaUrls: [], chapterAudio: [] };
  await withOpenHost({ resolve: async () => stash }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    fx.pageSays(PAGE_READY);
    await settleAll();
    assert.equal(openFailedPosts(cw).length, 0);
    const posted = contextPosts(cw);
    assert.equal(posted.length, 1);
    assert.equal(posted[0].message.context, stash);
    assert.equal(fx.toasts.length, 0);
  });
});

test("J4 缺省真桥 × 真回包形:POST /comfy/bridge/actions 回 {id,kind,duplicate}(无 ok)不得判成拒答;note=openId;轮询到本次 openFailed 暂存即投 open-failed 并停轮询", async () => {
  const sidecar = sidecarStub({
    workbenchGets: [404, 404, (openId) => ({ originProjectId: "proj-01", originEpisodeId: "chapter-001", baseRevision: 0, mediaUrls: [], openId, openFailed: { message: REJECT_MESSAGE } })],
  });
  await withDefaultBridgeHost({ sidecar, newOpenId: () => "open-7" }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    fx.pageSays(PAGE_READY);
    await settleAll();
    assert.deepEqual(sidecar.calls.actionsPosts, [{ kind: "workbench-open", note: "open-7", originProjectId: "proj-01", originEpisodeId: "chapter-001" }], "动作载荷:note=本次 openId");
    assert.deepEqual(sidecar.calls.actionsReplies, [{ id: 1, kind: "workbench-open", duplicate: false }], "真回包形(入队回执,无 ok/message)");
    assert.equal(sidecar.calls.workbenchGets.length, 3, "404,404,取到本次结果即停");
    const failed = openFailedPosts(cw);
    assert.equal(failed.length, 1);
    assert.equal(failed[0].message.message, REJECT_MESSAGE, "拒答原文进页面");
    assert.equal(contextPosts(cw).length, 0);
    assert.equal(fx.toasts.length, 1);
    assert.match(fx.toasts[0].message, /工作台未能打开/, "不是「宿主拒绝了打开工作台的请求」那种误判,也不是 15s 超时");
    assert.doesNotMatch(fx.toasts[0].message, /宿主拒绝了|宿主未消费/);
  });
});

test("J5 缺省真桥:上次打开留下的旧暂存(别的 openId:旧拒答/旧上下文)首轮询被跳过,只投本次 openId 的上下文", async () => {
  const sidecar = sidecarStub({
    workbenchGets: [
      { openId: "open-6", openFailed: { message: "上次的拒答" } },
      { openId: "open-6", originEpisodeId: "chapter-001", chapterProject: { clips: ["stale"] }, mediaUrls: [] },
      (openId) => ({ openId, originEpisodeId: "chapter-001", chapterProject: { clips: ["fresh"] }, mediaUrls: [], chapterAudio: [] }),
    ],
  });
  await withDefaultBridgeHost({ sidecar, newOpenId: () => "open-8" }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    fx.pageSays(PAGE_READY);
    await settleAll();
    assert.equal(sidecar.calls.workbenchGets.length, 3);
    assert.equal(openFailedPosts(cw).length, 0, "旧拒答不被误读");
    const posted = contextPosts(cw);
    assert.equal(posted.length, 1);
    assert.equal(posted[0].message.context.openId, "open-8");
    assert.deepEqual(posted[0].message.context.chapterProject, { clips: ["fresh"] }, "不是旧上下文");
    assert.equal(fx.toasts.length, 0);
  });
});

test("J6 缺省真桥:只有 404/旧暂存、本次结果迟迟不到 → 有界超时(15s)报可读原因进页面与提示条,不永远轮询", async () => {
  const sidecar = sidecarStub({ workbenchGets: [{ openId: "open-6", openFailed: { message: "上次的拒答" } }] });
  let clock = 1_000_000;
  const now = () => (clock += 1000);
  await withDefaultBridgeHost({ sidecar, newOpenId: () => "open-9", now }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    fx.pageSays(PAGE_READY);
    await settleAll();
    assert.ok(sidecar.calls.workbenchGets.length >= 14 && sidecar.calls.workbenchGets.length <= 16, `轮询到窗口关闭为止(${sidecar.calls.workbenchGets.length} 次)`);
    const failed = openFailedPosts(cw);
    assert.equal(failed.length, 1);
    assert.doesNotMatch(failed[0].message.message, /上次的拒答/, "旧拒答不被误读");
    assert.match(failed[0].message.message, /^工作台上下文就绪失败\(工作台上下文暂存超时未就绪\(宿主未消费 workbench-open\?\)\)$/);
    assert.equal(contextPosts(cw).length, 0);
    assert.equal(fx.toasts.at(-1).kind, "error");
    assert.match(fx.toasts.at(-1).message, /工作台上下文暂存超时未就绪/);
  });
});

// ── K 第六轮呈现微瑕(§13.5 观察 / §13.11 C):可读拒空态下「导出成片」仍可点,点了 15s 后才报 ──
//
// 页面已写明拒因,导出键却还能点:点了只发一个注定无人应的存盘请求,等满存盘窗口(15s)才报
// 「未响应」——与页面拒因不呼应。改法两头:①导出键随打开结果翻态(拒答=禁用,title 指路;
// 上下文送达=启用);②空态没有工程时页面即时回绝(saved ok:false),宿主立即给可读提示、撤超时。

const OK_STASH = { openId: "open-1", originProjectId: "proj-01", originEpisodeId: "chapter-001", chapterProject: { clips: [] }, mediaUrls: [], chapterAudio: [] };
const REJECT_STASH = { originProjectId: "proj-01", originEpisodeId: "chapter-001", baseRevision: 0, mediaUrls: [], openId: "open-1", openFailed: { message: REJECT_MESSAGE } };

test("K1 导出键翻态:打开中=禁用(title 载入后可导出);拒答=保持禁用(title 指路),点键立即一句可读提示——不发 save-requested、不挂超时;上下文送达=启用", async () => {
  // 拒答态(第六轮产品路径同形:素材盘上缺失的可读拒)
  await withExportHost({ context: REJECT_STASH }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    const button = fx.exportButton();
    assert.ok(button, "壳栏有「导出成片」按钮");
    assert.equal(button.textContent, WORKBENCH_EXPORT_BUTTON_LABEL);
    assert.equal(button.disabled, true, "打开中(页面空态):禁用");
    assert.match(button.getAttribute("title") ?? "", /载入后/, "禁用态 title 说明何时可导出");
    fx.pageSays(PAGE_READY);
    await settleAll();
    assert.equal(openFailedPosts(cw).length, 1, "拒答已投给页面空态");
    assert.equal(button.disabled, true, "拒答态:保持禁用");
    assert.match(button.getAttribute("title") ?? "", /未能打开/, "拒答态 title 指路");
    const postedBefore = cw.posted.length;
    fx.toasts.length = 0;
    // 程序触发(真浏览器里禁用键用户点不动;这里是兜底:点了也不许发无人应的存盘请求)
    button.dispatch("click");
    assert.equal(cw.posted.length, postedBefore, "拒答态点键:不发 save-requested");
    assert.equal(fx.timers.size, 0, "不挂存盘窗口计时器");
    assert.equal(fx.toasts.length, 1, "立即提示,不等 15s");
    assert.equal(fx.toasts[0].kind, "error");
    assert.match(fx.toasts[0].message, /导出未开始/);
    assert.match(fx.toasts[0].message, /未能打开/, "与页面拒因呼应");
    assert.equal(fx.toasts[0].message.includes("\n"), false, "一句指路,不重复页面里的多行清单");
    await fx.settle(); await fx.settle();
    assert.equal(fx.calls.saveProject.length, 0);
    assert.equal(fx.calls.exportProject.length, 0, "不入导出");
  });
  // 成功路径:上下文送达后导出键启用,说明回到常态
  await withExportHost({ context: OK_STASH }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    const button = fx.exportButton();
    assert.equal(button.disabled, true, "打开中:禁用");
    await settleAll();
    assert.equal(contextPosts(cw).length, 0, "页面未 ready:上下文挂着");
    assert.equal(button.disabled, true, "上下文没送达前仍禁用");
    fx.pageSays(PAGE_READY);
    await settleAll();
    assert.equal(contextPosts(cw).length, 1);
    assert.equal(button.disabled, false, "上下文送达:启用");
    assert.match(button.getAttribute("title") ?? "", /先存盘再导出/, "启用态 title 回到常态说明");
  });
});

test("K2 打开失败的其它形态(取结果超时/抛错)同属拒答态:导出键禁用、title 指路", async () => {
  await withExportHost({ fetchContextError: "工作台上下文暂存超时未就绪(宿主未消费 workbench-open?)" }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    fx.pageSays(PAGE_READY);
    await settleAll();
    assert.equal(openFailedPosts(cw).length, 1, "失败原因已投页面");
    assert.equal(fx.exportButton().disabled, true);
    assert.match(fx.exportButton().getAttribute("title") ?? "", /未能打开/);
  });
});

test("K3 页面即时回绝:导出触发的存盘请求被页面以 saved ok:false 回绝(空态没有工程)→ 立即 toast 可读提示、撤超时,不接存盘与导出动作", async () => {
  await withExportHost({ saveTimeoutMs: 15000 }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    fx.exportButton().dispatch("click");
    assert.equal(cw.posted[0].message.type, "save-requested");
    assert.equal(cw.posted[0].message.exportAfterSave, true);
    assert.equal(fx.timers.size, 1, "照常挂存盘窗口计时器兜底");
    fx.pageSays({
      source: "manying-workbench-page",
      type: "saved",
      requestId: cw.posted[0].message.requestId,
      ok: false,
      error: "本章工作台未载入工程,没有可导出的内容",
    });
    assert.equal(fx.timers.size, 0, "回绝即撤计时器");
    assert.equal(fx.toasts.length, 1, "立即提示,不等 15s");
    assert.equal(fx.toasts[0].kind, "error");
    assert.match(fx.toasts[0].message, /^导出未开始:本章工作台未载入工程,没有可导出的内容$/);
    await fx.settle(); await fx.settle();
    assert.equal(fx.calls.saveProject.length, 0, "不接存盘");
    assert.equal(fx.calls.exportProject.length, 0, "不接导出");
    // 认领已撤:迟到的 SAVE 不接导出动作
    fx.pageSays({ source: "manying-workbench-page", type: "save", requestId: cw.posted[0].message.requestId, project: {} });
    await fx.settle(); await fx.settle();
    assert.equal(fx.calls.exportProject.length, 0);
  });
});

test("K4 回绝只认导出触发的 requestId:别的 requestId 的 saved ok:false 仍走关闭守卫(存盘失败保持打开),不误当导出回绝", async () => {
  await withExportHost({ saveTimeoutMs: 15000 }, async (fx) => {
    fx.host.open({ projectId: "proj-01", episodeId: "chapter-001" });
    const cw = attachContentWindow(fx.iframe());
    fx.exportButton().dispatch("click");
    const exportRequestId = cw.posted[0].message.requestId;
    fx.toasts.length = 0;
    fx.pageSays({ source: "manying-workbench-page", type: "saved", requestId: "wb-guard-9", ok: false, error: "基线过期" });
    assert.equal(fx.timers.size, 1, "导出计时器不受影响");
    assert.equal(fx.toasts.length, 0, "关闭守卫没在等的 requestId:不理");
    // 导出请求照旧等页面;窗口到点仍按超时兜底报
    fx.timers.fireFirst();
    assert.match(fx.toasts[0].message, /工作台未响应导出存盘请求/);
    assert.equal(exportRequestId, "wb-save-1");
  });
});

test("K5 缺项目/章标识:导出键禁用(title 说明),点键立即报「缺少项目/章节标识,无法导出」,不发 save-requested、不挂计时器", async () => {
  await withExportHost({ context: OK_STASH }, async (fx) => {
    fx.host.open({});
    const cw = attachContentWindow(fx.iframe());
    const button = fx.exportButton();
    assert.equal(button.disabled, true, "没有章标识:页面永远空态,禁用");
    assert.match(button.getAttribute("title") ?? "", /缺少项目\/章节标识/);
    const postedBefore = cw.posted.length;
    fx.toasts.length = 0;
    button.dispatch("click");
    assert.equal(fx.toasts.length, 1);
    assert.match(fx.toasts[0].message, /缺少项目\/章节标识,无法导出/);
    assert.equal(cw.posted.length, postedBefore, "不发 save-requested");
    assert.equal(fx.timers.size, 0, "不挂计时器");
  });
});

test("K6 导出键禁用态有可见样式(禁用不是只有属性):样式表含 .ov-wb-actions button:disabled 规则", () => {
  const src = readFileSync(path.join(HERE, "workbench-loader.js"), "utf8");
  assert.match(src, /\.ov-wb-actions button:disabled\{/, "禁用态要有样式规则(opacity/cursor),否则禁用键看起来与可用无异");
});

// ── I 第四期 P5a:Remotion Studio 跨源承载层(C8/C19) ────────────────────────

test("I1 Studio 层:openStudioLayer 挂独立层(跨源 iframe src=会话地址,标题/层 id 在案);非 http(s) 地址拒", () => {
  const { openStudioLayer, STUDIO_LAYER_ID, STUDIO_TITLE } = loader;
  assert.equal(STUDIO_LAYER_ID, "my-remotion-studio");
  assert.equal(STUDIO_TITLE, "Remotion Studio");
  assert.equal(openStudioLayer({ sessionUrl: "not-a-url" }), false, "非法地址拒,不静默半开");
  assert.equal(openStudioLayer({ sessionUrl: "" }), false);
  assert.equal(openStudioLayer(undefined), false);
  const restore = withShellDom((fx) => {
    assert.equal(openStudioLayer({ sessionUrl: "http://127.0.0.1:9" }), true);
    const layer = overlay.state().find((l) => l.id === STUDIO_LAYER_ID);
    assert.ok(layer, "Studio 层挂上(独立 id,不与工作台层混)");
    assert.equal(layer.title, STUDIO_TITLE);
    const iframe = findIn(fx.doc.body, (el) => el.tagName === "IFRAME" && el.getAttribute("data-my-studio") === "1");
    assert.ok(iframe, "跨源 iframe 在层内并带标记");
    assert.equal(iframe.getAttribute("src"), "http://127.0.0.1:9");
    // 重复打开=不重建(同一层)
    assert.equal(openStudioLayer({ sessionUrl: "http://127.0.0.1:9" }), true);
    assert.equal(overlay.state().filter((l) => l.id === STUDIO_LAYER_ID).length, 1);
    overlay.close(STUDIO_LAYER_ID, { force: true });
    assert.equal(iframe.parentElement, null, "关闭随层移除 iframe");
  });
  restore();
});

test("I2 注入点:模块加载即挂 window.__myWorkbenchOpenStudioLayer(node 无 window 跳过);调用直通 openStudioLayer", () => {
  const src = readFileSync(path.join(HERE, "workbench-loader.js"), "utf8");
  assert.match(src, /window\.__myWorkbenchOpenStudioLayer/, "画布宿主 executeJavaScript 注入点在案");
  assert.match(src, /typeof globalThis\.window === "undefined"\) return/, "node 直跑面守卫在案");
});

// 壳层用假 DOM 直跑的小夹具(与 withShell 同构,供 I1 用)
function withShellDom(fn) {
  const doc = fakeDom();
  const win = fakeWindow();
  const restore = installGlobals(doc, win);
  try {
    fn({ doc, win });
  } finally {
    for (const layer of overlay.state()) overlay.close(layer.id, { force: true });
    restore();
  }
  return () => undefined;
}

function findIn(root, predicate) {
  const stack = [...(root?.children ?? [])];
  while (stack.length) {
    const el = stack.shift();
    if (predicate(el)) return el;
    stack.push(...el.children);
  }
  return null;
}

// ── F 统一壳守卫回归(overlay.js 直跑) ───────────────────────────────────

function shellFixture(beforeClose) {
  const doc = fakeDom();
  const restore = installGlobals(doc);
  const layer = overlay.open({ id: "t-layer", title: "T", content: doc.createElement("div"), beforeClose, flush: true });
  const mask = doc.body.children.find((c) => c.classList.contains("ov-mask")) ?? null;
  const panel = () => mask?.children.find((c) => c.classList.contains("ov-panel")) ?? null;
  const head = () => panel()?.children.find((c) => c.classList.contains("ov-head")) ?? null;
  const button = (cls) => head()?.children.find((c) => c.tagName === "BUTTON" && c.classList.contains(cls)) ?? null;
  const body = () => panel()?.children.find((c) => c.classList.contains("ov-body")) ?? null;
  return { doc, layer, mask, button, body, restore };
}

/** 跑一段需要全局 DOM 的壳用例:装假件 → fn → 还原(异常也还原) */
function withShell(fn) {
  const fx = shellFixture(null);
  try {
    fn(fx);
  } finally {
    for (const layer of overlay.state()) overlay.close(layer.id, { force: true });
    fx.restore();
  }
}

test("F1 壳回归:无守卫的层,六条关闭路与从前一致(各关一次)", () => {
  const ways = [
    (fx) => fx.button("ov-x").dispatch("click"),
    (fx) => fx.doc.dispatch("keydown", { key: "Escape" }),
    (fx) => fx.mask.dispatch("click", { target: fx.mask }),
    (fx) => fx.layer.close(),
    () => overlay.close("t-layer"),
    () => overlay.closeTop(),
  ];
  for (const [i, way] of ways.entries()) {
    withShell((fx) => {
      assert.equal(overlay.state().length, 1, `路 ${i}`);
      way(fx);
      assert.equal(overlay.state().length, 0, `路 ${i} 应拆层`);
      assert.equal(fx.mask.parentElement, null, `路 ${i} 层应从文档移除`);
      assert.equal(fx.doc.listeners.keydown?.length ?? 0, 0, `路 ${i} Esc 监听应注销`);
    });
  }
  withShell((fx) => {
    // 壳只对显式 flush 的层挂零内边距类;普通层不挂
    assert.ok(fx.body().classList.contains("ov-body--flush"));
    overlay.open({ id: "plain", content: null });
    const plain = overlay.state().find((l) => l.id === "plain");
    assert.equal(plain.maximized, false);
    overlay.close("plain");
  });
});

test("F2 壳守卫:守卫拦下时六条路全部不拆层(✕/Esc/遮罩/handle.close/直关/关栈顶);force 直关越过守卫", () => {
  let allow = false;
  const ways = [
    (fx) => fx.button("ov-x").dispatch("click"),
    (fx) => fx.doc.dispatch("keydown", { key: "Escape" }),
    (fx) => fx.mask.dispatch("click", { target: fx.mask }),
    (fx) => fx.layer.close(),
    () => overlay.close("t-layer"),
    () => overlay.closeTop(),
  ];
  for (const [i, way] of ways.entries()) {
    allow = false;
    withShell((fx) => {
      overlay.open({ id: "t-layer", beforeClose: () => allow });
      way(fx);
      assert.equal(overlay.state().length, 1, `路 ${i}:守卫说不行就不拆`);
      assert.ok(fx.mask.parentElement, `路 ${i}:层仍在文档里`);
      allow = true;
      way(fx);
      assert.equal(overlay.state().length, 0, `路 ${i}:守卫放行即拆`);
    });
  }
  // force 直关(守卫自己在存盘/确认放弃后用):不再问守卫
  withShell((fx) => {
    let asked = 0;
    overlay.open({ id: "t-layer", beforeClose: () => { asked += 1; return false; } });
    fx.layer.close();
    assert.equal(asked, 1);
    assert.equal(overlay.close("t-layer", { force: true }), true);
    assert.equal(asked, 1, "force 直关不问守卫");
    assert.equal(overlay.state().length, 0);
  });
});

test("F3 壳守卫:守卫抛错不困住用户(照拆);同 id 重开可换守卫;onClose 照常触发", () => {
  withShell((fx) => {
    overlay.open({ id: "t-layer", beforeClose: () => { throw new Error("guard bug"); } });
    fx.layer.close();
    assert.equal(overlay.state().length, 0, "守卫故障=放行,层不变成关不掉");
  });
  withShell((fx) => {
    let asked = 0;
    overlay.open({ id: "t-layer", title: "T2", beforeClose: () => { asked += 1; return false; } });
    assert.equal(overlay.state()[0].title, "T2", "同 id 重开=原位更新");
    fx.layer.close();
    assert.equal(asked, 1, "重开时换上的守卫生效");
    overlay.close("t-layer", { force: true });
  });
  withShell((fx) => {
    overlay.close("t-layer", { force: true });
    let closed = 0;
    overlay.open({ id: "t-layer", content: fx.doc.createElement("div"), onClose: () => { closed += 1; } });
    overlay.close("t-layer");
    assert.equal(closed, 1, "onClose 随拆层触发(与从前一致)");
  });
});

// ── G 源码契约(stage-node.js 顶层 import /scripts/app.js,不可直 import) ────

// 按花括号配对截出函数体(只用于无嵌套字符串花括号的短函数;同 detail.test.mjs)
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

const STAGE_NODE_SRC = readFileSync(path.join(HERE, "stage-node.js"), "utf8");
const LOADER_SRC = readFileSync(path.join(HERE, "workbench-loader.js"), "utf8");
const WORKBENCH_UI_SRC = readFileSync(path.join(HERE, "stage-ui", "workbench.js"), "utf8");

test("G1 节点入口:「后期制作」节点加常驻主操作「打开工作台」,排在「详情」前;原「详情→轨道概览」保留(新增入口,不替换在役入口)", () => {
  const docButtons = STAGE_NODE_SRC.slice(STAGE_NODE_SRC.indexOf("const docButtons"), STAGE_NODE_SRC.indexOf("function stageHTML"));
  assert.match(docButtons, /kind: "open-workbench",\s*label: "打开工作台"/);
  assert.match(docButtons, /kind: "view-doc", label: DOC_VIEW_LABELS\[key\]/, "在役入口保留");
  assert.match(docButtons, /key === "workbench"/);
  // 打开工作台排在详情前(主操作在前)
  assert.ok(docButtons.indexOf("open-workbench") < docButtons.indexOf("view-doc"));
});

test("G2 节点入口:按钮禁用态与「本机暂未开放」取自同一开关;点击与右键菜单走本地动作 openWorkbench,不过桥", () => {
  assert.match(STAGE_NODE_SRC, /import \{[^}]*openWorkbench[^}]*\} from "\.\/workbench-loader\.js"/);
  assert.match(STAGE_NODE_SRC, /import \{[^}]*workbenchAvailability[^}]*\} from "\.\/workbench-loader\.js"/);
  assert.match(STAGE_NODE_SRC,
    /const availability = workbenchAvailability\(payload\);\s*buttons\.push\(\{\s*kind: "open-workbench",[\s\S]*?disabled: !availability\.available,[\s\S]*?title: availability\.available \? [^\n]* : WORKBENCH_UNAVAILABLE_TEXT,/);
  assert.match(STAGE_NODE_SRC, /WORKBENCH_UNAVAILABLE_TEXT/);
  // DOM 点击:本地动作分支在 view-doc 分支之前、postAction 兜底之前
  const wire = STAGE_NODE_SRC.slice(STAGE_NODE_SRC.indexOf("function wireActions"), STAGE_NODE_SRC.indexOf("function openComposer"));
  const openAt = wire.indexOf('kind0 === "open-workbench"');
  assert.ok(openAt >= 0, "点击分支在案");
  assert.ok(openAt < wire.indexOf('kind0 === "view-doc"'));
  assert.match(wire.slice(openAt, wire.indexOf('kind0 === "view-doc"')), /openWorkbenchFor\(node\);\s*return;/);
  assert.doesNotMatch(wire.slice(openAt, wire.indexOf('kind0 === "view-doc"')), /postAction\(/);
  // openWorkbenchFor:点击时再核一次开关;项目/章戳取自节点盖戳;不过桥
  const openFor = fnBody(STAGE_NODE_SRC, "openWorkbenchFor");
  assert.match(openFor, /workbenchAvailability\(payload\)\.available/);
  assert.match(openFor, /openWorkbench\(\{/);
  assert.match(openFor, /myOriginProjectId/);
  assert.match(openFor, /myOriginEpisodeId/);
  assert.doesNotMatch(openFor, /postAction\(/);
  // 右键菜单同款(双入口一致):禁用项灰显且回调不触发
  const menu = STAGE_NODE_SRC.slice(STAGE_NODE_SRC.indexOf("getExtraMenuOptions"), STAGE_NODE_SRC.indexOf("onNodeCreated"));
  assert.match(menu, /action\.kind === "open-workbench"/);
  assert.match(menu, /disabled: Boolean\(action\.disabled\)/);
  assert.match(menu, /if \(!action\.disabled\) openWorkbenchFor\(this\)/);
  // P5a:「更多」与「Remotion Studio」菜单入口在其后(Studio 走桥动作 postAction,
  // 切片到该标记为止——open-workbench 本地动作段内不过桥的原意保持)
  const studioMenuAt = menu.indexOf('action.kind === "workbench-open-studio"');
  assert.ok(studioMenuAt > 0, "P5a 更多入口在案");
  assert.doesNotMatch(menu.slice(menu.indexOf('action.kind === "open-workbench"'), studioMenuAt), /postAction\(/);
  assert.match(menu, /postAction\("workbench-open-studio", null, null, originProjectId, originEpisodeId, this\)/);
});

test("G3 节点面:未开放态样式类在案;按钮 title 取动作自带的说明;节点包内无多写一段 web/ 的旧地址", () => {
  assert.match(STAGE_NODE_SRC, /\.ms-wb-state\{/);
  assert.match(STAGE_NODE_SRC, /title="\$\{esc\(action\.title \|\| action\.label\)\}"/);
  const files = ["stage-node.js", "workbench-loader.js", "stage-ui/workbench.js", "stage-ui/overlay.js", "stage-ui/detail.js"];
  for (const name of files) {
    assert.doesNotMatch(readFileSync(path.join(HERE, name), "utf8"), /\/extensions\/my-nodes\/web\//, `${name} 不得出现带 web/ 段的旧地址`);
  }
});

test("G4 C16:节点包三件的节点名是「后期制作」,不再叫「视频工作台」", () => {
  for (const [name, src] of [["stage-node.js", STAGE_NODE_SRC], ["stage-ui/workbench.js", WORKBENCH_UI_SRC], ["workbench-loader.js", LOADER_SRC]]) {
    assert.doesNotMatch(src, /视频工作台/, `${name} 残留旧节点名`);
  }
  assert.match(WORKBENCH_UI_SRC, /后期制作/);
});
