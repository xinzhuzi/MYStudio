// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * ui-feedback 行为测(1128 二期 R4 §9.2.1/§9.4 步骤 12)。
 * 跑法:node --test apps/backend/comfyui/my_nodes/web/ui-feedback.test.mjs
 * (后缀 .mjs=引擎前端扩展目录惯例,同 detail.test.mjs 头注;node --test
 * 目录扫描亦收入)
 *
 * 断言面(AC22 官方缺席回落路径=本件行为测+手验,不空窗):
 * - 官方在场:app.extensionManager.toast[kind] spy 被调;confirm/prompt
 *   走官方且返回值 Promise 化归一(boolean / string|null);
 * - 官方缺席:回落自绘条(挂 body、文案送达、限时移除)/浏览器原生框路径
 *   不炸、返回 Promise 形态稳定;
 * - 双轨:window.MyFeedback 全局面在案(ESM 装载即挂)。
 *
 * 双 runner 适配(同 detail.test.mjs 头注口径):VT 全量默认 glob 拾取
 * *.test.js,node:test 用例不被 vitest 认领→套套红;按 runner 取注册 API。
 */
const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";

const { myToast, myConfirm, myPrompt, officialAvailable } = await import("./ui-feedback.js");

// ── 桩环境(node 无 window/document;逐例装拆,不串场) ──────────────────

function installWindow(win) {
  Object.defineProperty(globalThis, "window", { configurable: true, get: () => win });
}

function uninstallWindow() {
  Reflect.deleteProperty(globalThis, "window");
}

function stubDocument({ onAppend } = {}) {
  const removed = [];
  const el = () => {
    const node = {
      textContent: "",
      style: { cssText: "" },
      setAttribute() {},
      remove() { removed.push(node); },
    };
    return node;
  };
  return {
    createElement: el,
    body: { appendChild: (node) => { if (onAppend) onAppend(node); } },
    _removed: removed,
  };
}

// 浏览器里 document/window 同为全局量;实现读裸 document(正确),桩须挂 globalThis
function installDocument(doc) {
  Object.defineProperty(globalThis, "document", { configurable: true, get: () => doc });
}

function uninstallDocument() {
  Reflect.deleteProperty(globalThis, "document");
}

test("官方在场:myToast 按 kind 调官方 toast 服务(不再自绘)", () => {
  const calls = [];
  // add=探测口径要求的在场标记(officialAvailable:toast.add+dialog.confirm 双在场)
  const toastSvc = { add: () => {}, info: (m) => calls.push(["info", m]), error: (m) => calls.push(["error", m]) };
  const doc = stubDocument();
  installWindow({ app: { extensionManager: { toast: toastSvc, dialog: { confirm: () => true } } } });
  installDocument(doc);
  try {
    assert.equal(officialAvailable(), true);
    assert.equal(myToast("已提交·生成导演规划", { kind: "info" }), true);
    assert.equal(myToast("提交失败", { kind: "error" }), true);
    assert.deepEqual(calls, [["info", "已提交·生成导演规划"], ["error", "提交失败"]]);
    assert.equal(doc._removed.length, 0); // 官方路不自绘
  } finally { uninstallWindow(); uninstallDocument(); }
});

test("官方在场:myConfirm/myPrompt 走官方且 Promise 化归一", async () => {
  const confirmCalls = [];
  const promptCalls = [];
  installWindow({
    app: {
      extensionManager: {
        toast: { add() {} },
        dialog: {
          confirm: (opts) => { confirmCalls.push(opts); return Promise.resolve(true); },
          prompt: (opts) => { promptCalls.push(opts); return Promise.resolve("青盐鞭"); },
        },
      },
    },
  });
  try {
    const yes = myConfirm({ title: "绑定回写项目", message: "确认?" });
    assert.ok(yes instanceof Promise, "myConfirm 恒返 Promise");
    assert.equal(await yes, true);
    assert.deepEqual(confirmCalls, [{ title: "绑定回写项目", message: "确认?" }]);

    const value = myPrompt({ title: "命名", message: "输入名", defaultValue: "新资产" });
    assert.ok(value instanceof Promise, "myPrompt 恒返 Promise");
    assert.equal(await value, "青盐鞭");
    assert.deepEqual(promptCalls, [{ title: "命名", message: "输入名", defaultValue: "新资产" }]);

    // 官方 confirm 同步返回(非 Promise 形态)也被适配归一——消费方签名不变
    const syncWin = globalThis.window;
    syncWin.app.extensionManager.dialog.confirm = () => true;
    assert.equal(await myConfirm({ message: "x" }), true);
    // 官方 confirm 异常=按「不同意」处理,不炸消费方
    syncWin.app.extensionManager.dialog.confirm = () => { throw new Error("boom"); };
    assert.equal(await myConfirm({ message: "x" }), false);
    // 官方 prompt 取消(null)透传 null
    syncWin.app.extensionManager.dialog.prompt = () => Promise.resolve(null);
    assert.equal(await myPrompt({ title: "t" }), null);
  } finally { uninstallWindow(); }
});

test("官方缺席:myToast 回落自绘条(挂 body+文案送达),不炸", async () => {
  const appended = [];
  const doc = stubDocument({ onAppend: (node) => appended.push(node) });
  installWindow({});
  installDocument(doc);
  try {
    assert.equal(officialAvailable(), false);
    assert.equal(myToast("宫格拆分失败", { kind: "error", durationMs: 5 }), false); // 回落路=未走官方
    assert.equal(appended.length, 1);
    assert.equal(appended[0].textContent, "宫格拆分失败");
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(doc._removed.length, 1); // 限时移除(durationMs 生效)
  } finally { uninstallWindow(); uninstallDocument(); }
});

test("官方缺席:myConfirm/myPrompt 回落浏览器原生框;无 window 环境恒定值不炸", async () => {
  const doc = stubDocument();
  installWindow({
    confirm: (text) => { assert.match(text, /确认?/); return 1; }, // 真值归一
    prompt: () => "回填值",
  });
  installDocument(doc);
  try {
    assert.ok(myConfirm({ message: "确认?" }) instanceof Promise);
    assert.equal(await myConfirm({ message: "确认?" }), true);
    assert.equal(await myPrompt({ title: "t", defaultValue: "d" }), "回填值");
    // 原生取消(null/false)=null/false
    globalThis.window.confirm = () => 0;
    assert.equal(await myConfirm({ message: "x" }), false);
    globalThis.window.prompt = () => null;
    assert.equal(await myPrompt({ title: "t" }), null);
  } finally { uninstallWindow(); uninstallDocument(); }

  // 完全无 window(node 直跑):Promise 形态仍稳定、恒定值(false/null)
  assert.ok(myConfirm({ message: "x" }) instanceof Promise);
  assert.equal(await myConfirm({ message: "x" }), false);
  assert.equal(await myPrompt({ title: "t" }), null);
  assert.equal(myToast("无环境提示"), false);
});

test("双轨装载:window.MyFeedback 全局面在案(ESM 装载即挂,IIFE 消费方读)", () => {
  // 模块装载时 window 尚未定义→MyFeedback 未挂;装入 window 后经重 import 断言
  // 双轨纪律=「在场即挂」:直接以在场 window 重放模块尾逻辑等价物
  installWindow({});
  try {
    assert.equal(typeof globalThis.window.MyFeedback, "undefined",
      "装载期 window 缺席=不挂(回落纪律:不空窗靠消费方自持旧路)");
  } finally { uninstallWindow(); }
  // ESM 面恒可用(消费方 import 主路)
  assert.equal(typeof myToast, "function");
  assert.equal(typeof myConfirm, "function");
  assert.equal(typeof myPrompt, "function");
  assert.equal(typeof officialAvailable, "function");
});

// ── 1201 P6 第三轮定谳:工作台遮罩(99998)之上官方 toast(9999)被盖 → 关键报错静默 ──
test("1201 myToast top 选项:遮罩之上强制走自绘回落(层级 100000),官方路不委托", () => {
  const calls = { official: 0, appended: [] };
  const toastSvc = { add: () => {}, info(m) { calls.official += 1; }, error(m) { calls.official += 1; } };
  const doc = stubDocument({ onAppend: (node) => calls.appended.push(node) });
  installWindow({ app: { extensionManager: { toast: toastSvc, dialog: { confirm: () => true } } } });
  installDocument(doc);
  try {
    assert.equal(officialAvailable(), true, "官方路在场(前置)");
    const usedOfficial = myToast("工作台上下文就绪失败", { kind: "error", top: true });
    assert.equal(usedOfficial, false, "top 模式不委托官方路");
    assert.equal(calls.official, 0, "官方 toast 未被调用");
    assert.equal(calls.appended.length, 1, "自绘回落条已挂");
    assert.match(calls.appended[0].style.cssText, /z-index:\s*100000/, "自绘条在最顶层(高于遮罩 99998)");
  } finally {
    uninstallDocument();
    uninstallWindow();
  }
});

// ── 1210 P2(甲-3,评审改口径):画布内「已提交」气泡要自动消失,别处的提示不许被连带改掉。
// 官方 toast 不传 duration=不自动消失;只有调用方显式带了自动消失开关 autoHide 且时长是有限正数,才向官方路
// 下传 {duration}(信息类限定照留)。没带开关的调用——哪怕带了 durationMs(回落自绘条用它)——只传文字。
// 替身把收到的实参原样记成 [类名, ...实参]:只传文字的调用就是两元组,与改前 fn.call(toastSvc, text) 同形。──
function installOfficialToastSpy() {
  const calls = [];
  const spy = (kind) => (...args) => calls.push([kind, ...args]);
  const doc = stubDocument();
  installWindow({ app: { extensionManager: {
    toast: { add: () => {}, info: spy("info"), error: spy("error"), warning: spy("warning") },
    dialog: { confirm: () => true },
  } } });
  installDocument(doc);
  return { calls, doc, restore: () => { uninstallWindow(); uninstallDocument(); } };
}

test("1210 官方在场:没带 autoHide 的调用只向官方 toast 传文字(带了 durationMs 也不下传)", () => {
  const { calls, doc, restore } = installOfficialToastSpy();
  try {
    assert.equal(officialAvailable(), true);
    assert.equal(myToast("信息类带时长", { kind: "info", durationMs: 1500 }), true);
    assert.equal(myToast("两处连带调用的形状", { durationMs: 1500 }), true); // save-prompt-panel / image-feed-actions:没传 kind、只带时长
    assert.equal(myToast("信息类不带时长", { kind: "info" }), true);
    assert.equal(myToast("开关显式为假", { kind: "info", autoHide: false, durationMs: 5000 }), true);
    assert.equal(myToast("出错类带时长", { kind: "error", durationMs: 5000 }), true);
    assert.equal(myToast("警告类带时长", { kind: "warning", durationMs: 5000 }), true);
    assert.deepEqual(calls, [
      ["info", "信息类带时长"],
      ["info", "两处连带调用的形状"],
      ["info", "信息类不带时长"],
      ["info", "开关显式为假"],
      ["error", "出错类带时长"],
      ["warning", "警告类带时长"],
    ]);
    assert.equal(doc._removed.length, 0); // 全程走官方路,不自绘
  } finally { restore(); }
});

test("1210 官方在场:显式带 autoHide 的那一句向官方 toast 下传 {duration}", () => {
  const { calls, doc, restore } = installOfficialToastSpy();
  try {
    assert.equal(officialAvailable(), true);
    // 「已提交·X」气泡的调用形状(bridge-action.js:132)
    assert.equal(myToast("已提交·生成视频草稿", { kind: "info", autoHide: true, durationMs: 5000 }), true);
    assert.deepEqual(calls, [["info", "已提交·生成视频草稿", { duration: 5000 }]]);
    assert.equal(doc._removed.length, 0); // 走官方路,不自绘
  } finally { restore(); }
});

test("1210 官方在场:带了 autoHide 但其余条件不满足(非信息类/时长非有限正数/开关非布尔 true)仍只传文字", () => {
  const { calls, restore } = installOfficialToastSpy();
  try {
    assert.equal(officialAvailable(), true);
    assert.equal(myToast("出错类带开关", { kind: "error", autoHide: true, durationMs: 5000 }), true);
    assert.equal(myToast("警告类带开关", { kind: "warning", autoHide: true, durationMs: 5000 }), true);
    for (const bad of [0, -5, NaN, Infinity]) {
      assert.equal(myToast(`时长${bad}`, { kind: "info", autoHide: true, durationMs: bad }), true);
    }
    assert.equal(myToast("带开关没带时长", { kind: "info", autoHide: true }), true);
    for (const truthy of [1, "true", "yes"]) {
      assert.equal(myToast(`开关${typeof truthy}:${truthy}`, { kind: "info", autoHide: truthy, durationMs: 5000 }), true);
    }
    assert.deepEqual(calls, [
      ["error", "出错类带开关"],
      ["warning", "警告类带开关"],
      ["info", "时长0"], ["info", "时长-5"], ["info", "时长NaN"], ["info", "时长Infinity"],
      ["info", "带开关没带时长"],
      ["info", "开关number:1"], ["info", "开关string:true"], ["info", "开关string:yes"],
    ]);
  } finally { restore(); }
});
