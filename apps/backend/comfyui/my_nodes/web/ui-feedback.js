// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 官方服务薄包装+回落(1128 二期 R4 §9.2.1):文本类弹层统一入口。
 *
 * 裁定依据=探针 comfy-dialog-probe.md ①:app.extensionManager.toast 有
 * add/addAlert/dismiss/dismissAll/error/info/loading/success/warning 十法,
 * dialog 有 prompt({title,message,defaultValue})/confirm({title,message,type})
 * ——文本类走官方(方案 A)。返回形态按「Promise 化适配」消化(第 0 步真机实调
 * 结论若为回调式/句柄式,适配封在本件,消费方签名恒 Promise,AC22 口径)。
 *
 * 回落纪律(与 overlay.js 同款):官方服务缺席(旧前端/装载顺序不巧)回落
 * 自绘右下角提示条 / window.confirm / window.prompt,绝不空窗。
 * 双轨装载:ESM export + 文件尾挂 window.MyFeedback(IIFE 消费方读全局)。
 * 零 ComfyUI 顶层 import(window.app 运行时才读)——node --test 可直跑。
 */

function extManager() {
  return (typeof window !== "undefined" && window.app?.extensionManager) || null;
}

/** 探测缓存口径:官方 toast.add 与 dialog.confirm 双在场才算官方路可用 */
export function officialAvailable() {
  const em = extManager();
  return Boolean(em?.toast?.add && em?.dialog?.confirm);
}

// 回落:右下角自绘提示条(三处退役 toast 的现行观感;字号随 R10 字阶代币)
function fallbackToast(message, kind, durationMs) {
  if (typeof document === "undefined" || !document.body) return false;
  const el = document.createElement("div");
  el.textContent = String(message ?? "");
  el.setAttribute("data-my-feedback-kind", String(kind || "info"));
  el.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:100000;"
    + "max-width:70vw;pointer-events:none;padding:8px 14px;border-radius:8px;"
    + "background:rgba(10,14,24,0.92);color:rgba(240,244,250,0.95);"
    + "border:1px solid rgba(110,168,254,.25);font-size:var(--my-fs-secondary);";
  if (kind === "error") {
    el.style.color = "#f2c1c6";
    el.style.borderColor = "rgba(224,108,117,.5)";
  } else if (kind === "warning") {
    el.style.color = "#f5d9a8";
    el.style.borderColor = "rgba(251,191,36,.5)";
  }
  document.body.appendChild(el);
  setTimeout(() => {
    try { el.remove(); } catch (error) { /* stub 容错 */ }
  }, Number(durationMs) > 0 ? Number(durationMs) : 3600);
  return true;
}

/**
 * 提示气泡:主路官方 toast[kind](info/success/warning/error…);缺席回落自绘。
 * @param {string} message 文案
 * @param {{kind?:string, durationMs?:number}} [options]
 * @returns {boolean} 是否走上官方路(回落也送达,恒不抛)
 */
export function myToast(message, { kind = "info", durationMs, autoHide = false, top = false } = {}) {
  const text = String(message ?? "");
  // 1201 P6 第三轮定谳:官方 toast 层级 9999,会被工作台遮罩(99998 起步)盖住——
  // 遮罩之上报的错(上下文就绪失败/导出未入队等)必须让用户看见:top 模式跳过
  // 官方委托,强制走自绘回落条(层级 100000)。
  const toastSvc = top ? null : extManager()?.toast;
  const fn = toastSvc?.[kind];
  if (typeof fn === "function") {
    try {
      // 1210 P2(甲-3,评审改口径):官方 toast 不传 duration=不自动消失;只有调用方显式带了自动消失开关
      // autoHide 且时长是有限正数才下传 {duration}(信息类限定照留),其余调用哪怕带了 durationMs 也只传文字。
      const ms = Number(durationMs);
      if (autoHide === true && kind === "info" && Number.isFinite(ms) && ms > 0) fn.call(toastSvc, text, { duration: ms });
      else fn.call(toastSvc, text);
      return true; // 官方路已送达
    } catch (error) { /* 官方路故障回落 */ }
  }
  fallbackToast(text, kind, durationMs); // 回落送达(自绘条);不炸恒返回
  return false;
}

// Promise 化适配:官方返回 Promise 则直通,同步值/异常按各自语义归一
function asPromise(producer, fallbackValue) {
  try {
    const value = producer();
    if (value && typeof value.then === "function") return value;
    return Promise.resolve(value);
  } catch (error) {
    return Promise.resolve(fallbackValue);
  }
}

/**
 * 确认框:主路官方 dialog.confirm → Promise<boolean>;缺席回落 window.confirm。
 * 取消/异常一律 false(消费方「不同意=停」语义稳定)。
 */
export function myConfirm({ title = "", message = "" } = {}) {
  const dialog = extManager()?.dialog;
  if (typeof dialog?.confirm === "function") {
    return asPromise(
      () => dialog.confirm({ title, message }),
      false,
    ).then((value) => Boolean(value), () => false);
  }
  if (typeof window !== "undefined" && typeof window.confirm === "function") {
    try { return Promise.resolve(Boolean(window.confirm(message || title))); } catch (error) { /* 回落故障 */ }
  }
  return Promise.resolve(false);
}

/**
 * 输入框:主路官方 dialog.prompt → Promise<string|null>;缺席回落 window.prompt。
 * 取消/异常一律 null(消费方「取消=不改」语义稳定)。
 */
export function myPrompt({ title = "", message = "", defaultValue = "" } = {}) {
  const dialog = extManager()?.dialog;
  if (typeof dialog?.prompt === "function") {
    return asPromise(
      () => dialog.prompt({ title, message, defaultValue }),
      null,
    ).then((value) => (value == null ? null : String(value)), () => null);
  }
  if (typeof window !== "undefined" && typeof window.prompt === "function") {
    try {
      const value = window.prompt(message || title, defaultValue);
      return Promise.resolve(value == null ? null : String(value));
    } catch (error) { /* 回落故障 */ }
  }
  return Promise.resolve(null);
}

const api = { myToast, myConfirm, myPrompt, officialAvailable };
// 双轨:IIFE 消费方读全局;ESM 消费方直 import(本包五件均走 import)
if (typeof window !== "undefined") window.MyFeedback = api;
