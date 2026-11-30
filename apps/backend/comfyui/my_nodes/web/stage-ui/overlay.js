// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 富内容统一浮层壳(stage-ui/overlay,1128 二期 R4 方案 B)。
 *
 * 从 detail.js 浮层壳(OVERLAY_STYLES 壳段 + openDetail 的挂载/Esc/关闭纪律)
 * 提取;零 ComfyUI import(node --test 可直跑)。取舍依据=探针
 * comfy-dialog-probe.md ②:官方 showExtensionDialog 对手工 DOM render 静默
 * 不渲染(本版前端未暴露 Vue),富内容回落自绘壳;文本类走 ui-feedback.js
 * 官方服务(裁定见 design §9.0)。
 *
 * 壳规则(1128 二期 §9.2.2):
 * - 遮罩 position:fixed;inset:0;background:rgba(3,6,12,.82);backdrop-filter:
 *   blur(10px);padding:0(与 R3 定稿一致);面板常态=窗口式
 *   width:min(92vw,860px);max-height:84vh,最大化态=铺满
 *   calc(100vw - 48px)/calc(100vh - 48px)——detail 四模式默认开在铺满态
 *   (保持 AC7 成果),picker/video/image-feed 默认窗口态(C5 若按字面收敛,
 *   改 open() 的 maximized 缺省一行即可)。
 * - 标题栏(title+sub+最大化钮+✕)flex:none 恒可见;body flex:1 1 auto;
 *   min-height:0 滚动;字号基准 var(--my-fs-body)(R10 代币,随设置缩放)。
 * - 关闭三途径:✕ / Esc / 点遮罩空白(onRootClick 判 target===mask 同款)。
 *   第四期 P2 补:三条路都收口到 closeLayer;层可带 beforeClose 守卫(可编辑面用,
 *   如后期制作工作台)——守卫返回 false=这次不拆,由守卫在存盘/确认放弃后以
 *   {force:true} 再关。无守卫的层关闭行为与从前一致。
 * - 零内边距层(flush:true):body 去内边距、纵向弹性布局、相对定位——承载铺满的
 *   iframe(工作台页面)用;普通层不受影响。
 * - 多层栈式:每层一个 root;Esc 只关栈顶层(监听挂 opened 层、随关注销,
 *   detail 现行纪律);z-index 按开序递增(99998 起步 +1/层,不越 100000;
 *   99997 保给 ComfyUI 原生次层)。
 * - 双轨:文件尾挂 window.MyStageOverlay——IIFE 消费方(picker/video 等)
 *   读全局,缺席回落消费方自持旧壳,装载顺序不巧也不空窗(ui-feedback 同款
 *   回落纪律)。
 */

const BASE_Z = 99998;
const MAX_Z = 100000;
const FONT_STACK = `-apple-system,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif`;

const SHELL_STYLES = `
.ov-mask{position:fixed;inset:0;background:rgba(3,6,12,.82);
  backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
  display:flex;align-items:center;justify-content:center;padding:0;}
.ov-panel{display:flex;flex-direction:column;
  background:linear-gradient(180deg,rgba(17,26,42,.97),rgba(10,16,28,.97));
  border:1px solid rgba(110,168,254,.35);border-radius:14px;
  box-shadow:0 24px 64px -8px rgba(0,0,0,.75);overflow:hidden;
  font:400 var(--my-fs-body)/1.7 ${FONT_STACK};
  color:rgba(226,232,242,.92);}
.ov-panel:not(.ov-panel--max){width:min(92vw,860px);max-height:84vh;}
.ov-panel--max{width:calc(100vw - 48px);height:calc(100vh - 48px);}
.ov-head{display:flex;align-items:center;gap:10px;padding:12px 16px;flex:none;
  border-bottom:1px solid rgba(110,168,254,.18);}
.ov-title{font-size:var(--my-fs-14);font-weight:700;color:#9ec5fe;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ov-sub{font-size:var(--my-fs-secondary);color:rgba(160,172,190,.75);margin-right:auto;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ov-max,.ov-x{pointer-events:auto;cursor:pointer;background:transparent;border:none;
  color:rgba(160,172,190,.85);line-height:1;padding:2px 8px;border-radius:5px;flex:none;}
.ov-max{font-size:var(--my-fs-15);}
.ov-x{font-size:var(--my-fs-15);}
.ov-max:hover,.ov-x:hover{color:#fff;background:rgba(255,255,255,.1);}
.ov-body{padding:14px 16px 16px;overflow-y:auto;flex:1 1 auto;min-height:0;}
.ov-body::-webkit-scrollbar{width:5px;}
.ov-body::-webkit-scrollbar-thumb{background:rgba(255,255,255,.16);border-radius:999px;}
/* 零内边距层(第四期 P2):承载铺满的 iframe——body 去内边距、纵向弹性、相对定位
   (工作台的未存改动追问条绝对定位压在 iframe 之上) */
.ov-body--flush{padding:0;display:flex;flex-direction:column;position:relative;overflow:hidden;}
`;

const STYLE_ID = "my-stage-overlay-styles";

function ensureStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = SHELL_STYLES;
  document.head.append(style);
}

// ── 层栈(开序即栈序;state()=机器断言面) ─────────────────────────────
const layers = []; // [{id,title,sub,maximizable,maximized,mask,panel,body,onClose,escHandler}]

function layerById(id) {
  return layers.find((layer) => layer.id === id) || null;
}

function topLayer() {
  return layers[layers.length - 1] || null;
}

function escText(event) {
  // Esc 只关栈顶层:每层自带监听,非栈顶层一律让路(多层同开不连关)
  return event && event.key === "Escape";
}

function unmountLayer(layer) {
  const index = layers.indexOf(layer);
  if (index >= 0) layers.splice(index, 1);
  if (layer.escHandler && typeof document !== "undefined") {
    try { document.removeEventListener("keydown", layer.escHandler); } catch (error) { /* stub 容错 */ }
  }
  if (layer.mask && layer.mask.remove) {
    try { layer.mask.remove(); } catch (error) { /* stub 容错 */ }
  }
}

/** 拆层唯一收口:✕ / Esc / 点遮罩 / handle.close / 直关 / 关栈顶六条路都从这里过。
 *  层带 beforeClose 守卫时(第四期 P2,可编辑面用):守卫返回 false=这次不拆,由守卫在
 *  存盘/确认放弃后以 {force:true} 再关;守卫抛错=放行(消费方故障不把层变成关不掉,
 *  与 onClose 同款纪律)。{force:true}=不再问守卫。 */
function closeLayer(id, options) {
  const layer = layerById(id);
  if (!layer) return false;
  if (!(options && options.force) && typeof layer.beforeClose === "function") {
    let allowed = true;
    try { allowed = layer.beforeClose(layer) !== false; } catch (error) { allowed = true; }
    if (!allowed) return false;
  }
  unmountLayer(layer);
  if (typeof layer.onClose === "function") {
    try { layer.onClose(); } catch (error) { /* 消费方 onClose 故障不挡拆层 */ }
  }
  return true;
}

function setFlush(layer, value) {
  layer.flush = Boolean(value);
  layer.body.classList.toggle("ov-body--flush", layer.flush);
}

function setMaximized(layer, value) {
  layer.maximized = Boolean(value);
  layer.panel.classList.toggle("ov-panel--max", layer.maximized);
  if (layer.maxBtn) layer.maxBtn.textContent = layer.maximized ? "⤡" : "⤢";
}

function fillBody(layer, content) {
  if (content == null) return;
  if (typeof content === "string") {
    layer.body.innerHTML = content;
  } else if (content.nodeType === 1 /* Element */) {
    if (content.parentElement !== layer.body) layer.body.append(content);
  }
}

function mountLayer(layer) {
  const { mask, panel, head } = layer;
  mask.className = "ov-mask";
  mask.style.zIndex = String(Math.min(MAX_Z, BASE_Z + layers.length));
  panel.className = "ov-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", String(layer.title || "浮层"));
  head.className = "ov-head";
  const title = document.createElement("span");
  title.className = "ov-title";
  title.textContent = String(layer.title || "");
  const sub = document.createElement("span");
  sub.className = "ov-sub";
  sub.textContent = String(layer.sub || "");
  head.append(title, sub);
  if (layer.maximizable) {
    const maxBtn = document.createElement("button");
    maxBtn.type = "button";
    maxBtn.className = "ov-max";
    maxBtn.title = "铺满 ⇄ 窗口";
    maxBtn.textContent = "⤢";
    maxBtn.addEventListener("click", () => setMaximized(layer, !layer.maximized));
    head.append(maxBtn);
    layer.maxBtn = maxBtn;
  }
  const xBtn = document.createElement("button");
  xBtn.type = "button";
  xBtn.className = "ov-x";
  xBtn.title = "关闭 (Esc)";
  xBtn.textContent = "✕";
  xBtn.addEventListener("click", () => closeLayer(layer.id));
  head.append(xBtn);
  layer.body.className = "ov-body";
  panel.append(head, layer.body);
  mask.append(panel);
  // 点遮罩空白=关(panel 内不关;onRootClick 判 target===mask 同款)
  mask.addEventListener("click", (event) => {
    if (event.target === mask) closeLayer(layer.id);
  });
  // Esc 只关栈顶:本层监听在非栈顶时让路,随层注销(detail 现行纪律)
  layer.escHandler = (event) => {
    if (!escText(event)) return;
    if (topLayer() !== layer) return;
    closeLayer(layer.id);
  };
  document.addEventListener("keydown", layer.escHandler);
  document.body.append(mask);
}

/**
 * 开一层(同 id=原位更新标题/副题/内容,不重建不重挂——详情下钻/返回复用)。
 * @param {object} options {id, title, sub, content(string|Element),
 *   maximizable=true, maximized=false, onClose,
 *   flush=false(零内边距层,承载铺满 iframe 用),
 *   beforeClose(layer)(关闭守卫:返回 false=这次不拆,第四期 P2;同 id 重开时传入即换守卫)}
 * @returns {object} handle {id, el(mask), body, close(), setMaximized()}
 */
export function open(options) {
  const opts = options || {};
  const id = String(opts.id || `ov-${Date.now()}`);
  if (typeof document === "undefined") return { id, close: () => false, setMaximized: () => undefined, el: null, body: null };
  ensureStyles();
  let layer = layerById(id);
  if (layer) {
    // 原位更新(detail 四模式下钻/返回重渲;内容宿主同节点不重挂)
    if (opts.title !== undefined) {
      layer.title = opts.title;
      layer.head.querySelector(".ov-title").textContent = String(opts.title || "");
      layer.panel.setAttribute("aria-label", String(opts.title || "浮层"));
    }
    if (opts.sub !== undefined) {
      layer.sub = opts.sub;
      layer.head.querySelector(".ov-sub").textContent = String(opts.sub || "");
    }
    if (opts.maximized !== undefined) setMaximized(layer, opts.maximized);
    if (opts.flush !== undefined && Boolean(opts.flush) !== layer.flush) setFlush(layer, opts.flush);
    if (opts.beforeClose !== undefined) {
      layer.beforeClose = typeof opts.beforeClose === "function" ? opts.beforeClose : null;
    }
    fillBody(layer, opts.content);
    return handleFor(layer);
  }
  layer = {
    id,
    title: opts.title || "",
    sub: opts.sub || "",
    maximizable: opts.maximizable !== false,
    maximized: Boolean(opts.maximized),
    onClose: typeof opts.onClose === "function" ? opts.onClose : null,
    beforeClose: typeof opts.beforeClose === "function" ? opts.beforeClose : null,
    flush: false,
    mask: document.createElement("div"),
    panel: document.createElement("div"),
    head: document.createElement("div"),
    body: document.createElement("div"),
    maxBtn: null,
    escHandler: null,
  };
  mountLayer(layer);
  layers.push(layer);
  setMaximized(layer, layer.maximized);
  if (opts.flush) setFlush(layer, true);
  fillBody(layer, opts.content);
  return handleFor(layer);
}

function handleFor(layer) {
  return {
    id: layer.id,
    el: layer.mask,
    body: layer.body,
    close: () => closeLayer(layer.id),
    setMaximized: (value) => setMaximized(layer, value),
  };
}

/** 关指定层(✕/Esc/遮罩同口;测试与外部动作亦可直调)。
 *  options.force=true 越过 beforeClose 守卫(守卫自己在存盘/确认放弃后用) */
export function close(id, options) { return closeLayer(String(id), options); }

/** 关栈顶层 */
export function closeTop() {
  const top = topLayer();
  return top ? closeLayer(top.id) : false;
}

/** 层栈快照(机器断言面:纯数据进出) */
export function state() {
  return layers.map((layer) => ({
    id: layer.id,
    title: layer.title,
    maximized: layer.maximized,
    maximizable: layer.maximizable,
  }));
}

const api = { open, close, closeTop, state };
// 双轨:IIFE 消费方(picker/video/image-feed)读全局;缺席回落自持旧壳
if (typeof window !== "undefined") window.MyStageOverlay = api;
