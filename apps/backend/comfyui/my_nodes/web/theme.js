// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";

/**
 * 漫影共享主题与工具(theme 模块,09-13 模块拆分)。
 * 设计系统(照 apple-design/frontend-design 技能);桥接面=sidecar
 * /comfy/bridge/*;模块内容策略在 my_module_policy.js 由消费方直连。
 */

// 双读注入变量:新名 MY_* 优先,旧名 MANYING_* 兼容(装机旧 asar 注入期防漂)
// 设置旗标桥(09-15):承接 Comfy.Appearance.DisableAnimations 与 Comfy.EnableTooltips;
// app.ui 就绪后同步(侧栏 setup 里调用),失败保底全开。
export let myAnimationsEnabled = true;
export let myTooltipsEnabled = true;
export async function syncMySettingsFlags() {
  try {
    const settings = window.app?.ui?.settings;
    const read = typeof settings?.getSettingValue === "function" ? settings.getSettingValue : settings?.getSettingValueAsync;
    if (typeof read === "function") {
      myAnimationsEnabled = (await read.call(settings, "Comfy.Appearance.DisableAnimations")) !== true;
      myTooltipsEnabled = (await read.call(settings, "Comfy.EnableTooltips")) !== false;
    }
    document.documentElement.dataset.myNoAnim = myAnimationsEnabled ? "" : "1";
  } catch (error) { /* 保底全开 */ }
}

// 字体承接桥(09-15):一次性注入派生变量表(幂等)
if (typeof document !== "undefined" && !document.getElementById("my-font-bridge")) {
  const style = document.createElement("style");
  style.id = "my-font-bridge";
  style.textContent = `:root {
  /* 09-15 设置桥批次:调色板派生(基=ComfyUI 调色板变量,回落=现深色值零漂移)——
     切浅色主题时文字/线/悬停自动换相;树密度=TreeExplorer.ItemPadding 官方变量 */
  --my-text: var(--fg-color, rgba(255,255,255,0.92));
  --my-text-2: color-mix(in srgb, var(--fg-color, #ffffff) 55%, transparent);
  --my-text-dim: color-mix(in srgb, var(--fg-color, #ffffff) 35%, transparent);
  --my-text-soft: color-mix(in srgb, var(--fg-color, #ffffff) 78%, transparent);
  --my-line: color-mix(in srgb, var(--fg-color, #ffffff) 10%, transparent);
  --my-hover: color-mix(in srgb, var(--fg-color, #ffffff) 5%, transparent);
  --my-hover-2: color-mix(in srgb, var(--fg-color, #ffffff) 8%, transparent);
  --my-accent-soft: color-mix(in srgb, var(--fg-color, #ffffff) 85%, #6ea8fe 15%);
  --my-tree-pad: var(--comfy-tree-explorer-item-padding, 4px);
  --my-border: var(--border-color, var(--my-line));
  --my-card-bg: var(--comfy-menu-secondary-bg, color-mix(in srgb, var(--bg-color, #12161f) 92%, #ffffff));
  --my-pop-bg: var(--comfy-menu-bg, color-mix(in srgb, var(--bg-color, #0a0e18) 96%, #ffffff));
  --my-pop-bg-deep: color-mix(in srgb, var(--bg-color, #080b12) 100%, transparent);
  /* 09-15 字体承接桥:基=ComfyUI 设置 Comfy.TextareaWidget.FontSize
     (watcher 写入根变量 --comfy-textarea-font-size,默认10px)。派生档位
     calc 自动重算——用户改设置,漫影全部DOM字体即时跟随,零JS订阅。 */
    --my-fs-8-5: calc(var(--comfy-textarea-font-size, 10px) * 0.85);
  --my-fs-9: calc(var(--comfy-textarea-font-size, 10px) * 0.9);
  --my-fs-9-5: calc(var(--comfy-textarea-font-size, 10px) * 0.95);
  --my-fs-10: calc(var(--comfy-textarea-font-size, 10px) * 1);
  --my-fs-10-5: calc(var(--comfy-textarea-font-size, 10px) * 1.05);
  --my-fs-11: calc(var(--comfy-textarea-font-size, 10px) * 1.1);
  --my-fs-11-5: calc(var(--comfy-textarea-font-size, 10px) * 1.15);
  --my-fs-12: calc(var(--comfy-textarea-font-size, 10px) * 1.2);
  --my-fs-13: calc(var(--comfy-textarea-font-size, 10px) * 1.3);
    --my-fs-14: calc(var(--comfy-textarea-font-size, 10px) * 1.4);
    --my-fs-15: calc(var(--comfy-textarea-font-size, 10px) * 1.5);
  /* 1128 二期 R10 字阶:语义别名三档(正文 13/次要 12/最小信息 11 @默认基准
     10px),追加在数字档之后——数字档定义保留(标题/折叠组等达标档继续消费),
     低档(8.5–11.5)消费在 web/ 四件清零,用法纪律=信息性文字 ≥secondary、
     阅读面 body、徽章/标号/占位字 minor(design §9.1.1)。 */
  --my-fs-body: calc(var(--comfy-textarea-font-size, 10px) * 1.3);
  --my-fs-secondary: calc(var(--comfy-textarea-font-size, 10px) * 1.2);
  --my-fs-minor: calc(var(--comfy-textarea-font-size, 10px) * 1.1);
  }
  .my-tree-root{width:100%!important;box-sizing:border-box;margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:2px;}
  .my-tree-children{width:100%!important;box-sizing:border-box;margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:1px;}
  .my-tree-item{width:100%!important;box-sizing:border-box;list-style:none;margin:0;}
  .my-tree-row{display:flex!important;align-items:center!important;width:100%!important;box-sizing:border-box!important;
    padding:4px 6px!important;border-radius:6px!important;cursor:pointer!important;
    transition:background 120ms ease,color 120ms ease!important;user-select:none!important;text-align:left!important;}
  .my-tree-row:hover{background:var(--my-hover,rgba(255,255,255,.06))!important;}
  .my-tree-row:active{transform:scale(.99)!important;}
  .my-tree-row--active{background:rgba(110,168,254,.14)!important;box-shadow:inset 2.5px 0 0 #6ea8fe!important;}
  .my-tree-label{flex:1!important;min-width:0!important;overflow:hidden!important;text-overflow:ellipsis!important;white-space:nowrap!important;}
  .my-tree-badge{margin-left:auto!important;flex:none!important;font-size:var(--my-fs-minor)!important;font-weight:500!important;
    padding:1px 7px!important;border-radius:999px!important;background:rgba(255,255,255,.07)!important;color:var(--my-text-2)!important;}`;
  // 禁动画桥(09-15):html[data-my-no-anim] 域内 !important 盖过内联 transition/animation
  style.textContent += '\n[data-my-no-anim="1"] [data-my-ui], [data-my-no-anim="1"] [data-my-ui] *{transition:none !important;animation:none !important;}';
  document.head.append(style);
}

import { bridgeFetch } from "./bridge-action.js";
import { assertHumanReviewForQueue, hasVideoOutputInScope } from "./human-review-gate.js";
// 1128 二期 R4-反馈:确认/警示走官方服务薄包装(原生框清零)
import { myConfirm, myToast } from "./ui-feedback.js";

const BRIDGE_URL = (window.MY_BRIDGE_URL || window.MANYING_BRIDGE_URL || "http://127.0.0.1:17595").replace(/\/$/, "");

async function fetchShots(options) {
  // 1105 根治:统一走 bridgeFetch(令牌陈旧自愈)
  const response = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/storyboards`, options);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function writebackMeta(value) {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : { raw: value };
  } catch {
    return { raw: value };
  }
}

function bindWritebackProject(node, originProjectId) {
  const widget = node.widgets?.find((item) => item.name === "meta");
  if (!widget || typeof originProjectId !== "string" || !originProjectId.trim()) {
    return { ok: false, message: "请打开漫影项目后刷新，再绑定回写项目" };
  }
  widget.value = JSON.stringify({ ...writebackMeta(widget.value), originProjectId });
  if (node.__myWritebackOriginButton) node.__myWritebackOriginButton.name = `回写项目：${originProjectId}`;
  node.setDirtyCanvas?.(true, true);
  app.graph?.change?.();
  return { ok: true, message: `已绑定回写项目：${originProjectId}` };
}

function snapshotOrigin(data) {
  const origin = data?.originProjectId;
  if (typeof origin !== "string" || !origin.trim() || !Number.isFinite(data.updatedAt)
      || Date.now() - data.updatedAt > (data.staleAfterMs || 900000)) {
    throw new Error("项目快照已过期,请点右上角刷新后再点分镜");
  }
  return origin;
}

function selectedWritebackNode(canvas) {
  // 1.59.15 的 selectedItems 还包含组等非节点项。空选和多选都不能回落到旧单选。
  const selection = canvas?.selectedItems ?? canvas?.selectionView?.selectedNodes
    ?? canvas?.selectedNodes ?? canvas?.selected_nodes ?? [canvas?.selected_node];
  const nodes = typeof selection.values === "function" ? [...selection.values()] : Object.values(selection);
  const node = nodes.length === 1 ? nodes[0] : null;
  return ["MyGenerated", "ManyingGenerated"].includes(node?.comfyClass) ? node : null;
}

async function bindSelectedProject() {
  const node = selectedWritebackNode(app.canvas);
  if (!node) {
    return { ok: false, message: "请先选中一个「漫影 成图回写」节点" };
  }
  const origin = snapshotOrigin(await fetchShots());
  // 1128 二期 R4:官方 dialog.confirm(Promise 化;缺席回落浏览器原生确认框)
  const confirmed = await myConfirm({
    title: "绑定回写项目",
    message: `将成图回写绑定到项目：${origin}？\n切换项目不会自动改变此绑定。`,
  });
  if (!confirmed || selectedWritebackNode(app.canvas) !== node) {
    return { ok: false, message: "已取消绑定" };
  }
  return bindWritebackProject(node, origin);
}

function applyShotToSelection(shotId, label, originProjectId) {
  const node = selectedWritebackNode(app.canvas);
  if (!node) {
    return { ok: false, message: "请先选中一个「漫影 成图回写」节点再点分镜" };
  }
  const widget = (node.widgets || []).find((item) => item.name === "shot_target");
  if (!widget) return { ok: false, message: "节点缺少 shot_target 挂件" };
  const bound = bindWritebackProject(node, originProjectId);
  if (!bound.ok) return bound;
  widget.value = shotId;
  if (node.setDirtyCanvas) node.setDirtyCanvas(true, true);
  if (app.graph?.change) app.graph.change();
  return { ok: true, message: `已回填回写目标:${label} · 项目:${originProjectId}` };
}

// Validate the serialized submission, never infer origin from the active project
// after generation. Non-serialized buttons preserve existing widget positions.
app.registerExtension({
  name: "my.writeback.origin",
  setup() {
    if (api.__myWritebackOriginHooked) return;
    api.__myWritebackOriginHooked = true;
    const queuePrompt = api.queuePrompt.bind(api);
    api.queuePrompt = async (number, data, ...rest) => {
      const targets = rest[0]?.partialExecutionTargets;
      for (const [id, node] of Object.entries(data?.output ?? {})) {
        if (Array.isArray(targets) && targets.length > 0 && !targets.some((target) => String(target) === id)) continue;
        let origin;
        if (["MyGenerated", "ManyingGenerated"].includes(node.class_type)) {
          origin = writebackMeta(node.inputs?.meta).originProjectId;
        } else if (["MyShot", "ManyingShot"].includes(node.class_type) && node.inputs?.video) {
          origin = data.workflow?.nodes?.find((item) => String(item.id) === id)?.properties?.myOriginProjectId;
        } else continue;
        if (typeof origin !== "string" || !origin.trim()) {
          throw new Error(`节点 ${id} 未绑定回写项目：请点成图节点或漫影侧栏的「绑定当前项目」；视频请从漫影重新打开单镜工作流`);
        }
      }
      // 1125 人审硬门(引擎侧兜底):视频产出节点(MyShot 带 video/导演台)发车前
      // 按宿主快照的 humanApproved 位对账;不通过=抛错拦队列(GPU 零花费)。
      // 快照拉取失败按「无法对账」处理=拦(宁可误拦不漏放);非视频提交零快照往返。
      if (hasVideoOutputInScope({ output: data?.output, partialExecutionTargets: targets })) {
        try {
          let snapshot;
          try {
            snapshot = await fetchShots();
          } catch {
            snapshot = null;
          }
          assertHumanReviewForQueue({ output: data?.output, partialExecutionTargets: targets }, snapshot);
        } catch (error) {
          throw new Error(`[人审硬门] ${error?.message || String(error)}`);
        }
      }
      return queuePrompt(number, data, ...rest);
    };
  },
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (!["MyGenerated", "ManyingGenerated"].includes(nodeData?.name)) return;
    const onCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function (...args) {
      const result = onCreated?.apply(this, args);
      const button = this.addWidget("button", "绑定当前项目", null, async () => {
        try {
          const origin = snapshotOrigin(await fetchShots());
          const confirmed = await myConfirm({
            title: "绑定回写项目",
            message: `将成图回写绑定到项目：${origin}？\n切换项目不会自动改变此绑定。`,
          });
          if (!confirmed) return;
          const bound = bindWritebackProject(this, origin);
          if (!bound.ok) throw new Error(bound.message);
          button.name = `回写项目：${origin}`;
        } catch (error) { myToast(error.message || String(error), { kind: "error" }); }
      }, { serialize: false });
      this.__myWritebackOriginButton = button;
      const onConfigured = this.onConfigure;
      this.onConfigure = function (...configArgs) {
        const configured = onConfigured?.apply(this, configArgs);
        const origin = writebackMeta(this.widgets?.find((item) => item.name === "meta")?.value).originProjectId;
        button.name = origin ? `回写项目：${origin}` : "绑定当前项目";
        return configured;
      };
      return result;
    };
  },
});

// ── 漫影侧栏 v2:两页签按模块分工(09-11 用户裁定:所有模块都展示漫影标签,
// 内容随当前模块;模型页签撤——模型只在画布节点上呈现)────────────────
// 页签:分镜(分镜工作流主线点击即开+镜列表回填,工作流模块默认)· 工作流
// (漫影库按域→功能夹两级分组点击即开,大模型模块默认)。模块标记由宿主
// webview 双通道传入:URL 参数 myScope(首载一瞬)+ useragent 尾缀
// myScope=<scope>(09-22:端口漂移后唯一可靠通道;workflow/models,外部
// 直访两者皆无=分镜)。
function myScope() {
  // 09-15 深排根修(用户报障:大模型模块侧栏跳「分镜阶段」):ComfyUI 是
  // SPA,打开工作流会改写 URL(丢 myScope 参数);webview persist partition
  // 会话恢复的是改写后的无参 URL → scope 判空 → 侧栏回落「外部直访=分镜」。
  // 修=首次带参加载把 scope 落 localStorage(partition 持久);URL 无参时
  // 以其兜底。workflow(默认会话)与 models(persist:my-comfy-models)是
  // 不同 storage 域,各记各的,互不污染。
  // 09-22 二次根修(端口漂移实录 17000→17001→17002):localStorage 按
  // origin(=引擎端口)隔离,引擎换口即全新 storage 域,旧域种子全部搁浅;
  // 且新域会话恢复首载就是无参 URL,种子永远落不上(myScope 恒 null)→
  // 大模型模块侧栏再次回落「分镜阶段」。增补端口无关通道:宿主 webview
  // useragent 尾缀 myScope=<scope>(宿主每次挂载必设,先于页面任何脚本
  // 可读,SPA 改写/引擎换口均不受影响);命中亦落 localStorage(同域后续
  // 无 UA 场景兜底)。解析序:URL 参数 → UA 尾缀 → localStorage。外部
  // 浏览器直访无 UA 尾缀,行为不变(=分镜)。
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("myScope") || params.get("manyingScope");
    if (fromUrl) {
      try { localStorage.setItem("my-scope", fromUrl); } catch (error) { /* 私隐模式等 */ }
      return fromUrl;
    }
    const fromUa = (navigator.userAgent.match(/myScope=([A-Za-z0-9_-]+)/) || [])[1] || null;
    if (fromUa) {
      try { localStorage.setItem("my-scope", fromUa); } catch (error) { /* 私隐模式等 */ }
      return fromUa;
    }
    return localStorage.getItem("my-scope") || null;
  } catch (error) {
    return null;
  }
}

async function fetchJson(url) {
  // 1105 根治:走 bridgeFetch(401/403=令牌陈旧→作废缓存→重取→重试一次)
  const response = await bridgeFetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function postJson(url, body) {
  const response = await bridgeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

// ── 侧栏设计系统(09-12 用户裁定:美术要用技能好好设计)──────────────────────
// 原则(照 apple-design/frontend-design 技能):层级清晰(分区标签小写间距)、
// 强调色系统(主色=漫影蓝,状态色=绿/琥珀/灰)、图标代替文字堆叠、
// 按压即时反馈(:active 缩放)、克制(无弹跳动画)。
const THEME = {
  accent: "#6ea8fe",       // 漫影蓝(品牌 accent,深浅主题恒色)
  accentDim: "rgba(110,168,254,0.14)",
  ok: "#4ade80",            // 已出视频(语义色,双主题可读)
  pending: "#fbbf24",       // 待出/进行中
  // 09-15 设置桥:以下三槽=调色板派生(随 ComfyUI.ColorPalette 换相,回落=原深色值)
  idle: "var(--my-text-2)",
  line: "var(--my-line, var(--my-line))",
  text2: "var(--my-text-2, var(--my-text-2))",
};

/** 东方影视设计代币系统(Cinema Tokens):环节节点磨砂质感与正方形常理尺寸规范 */
export const STAGE_SIZE_CONSTRAINTS = {
  minSize: 540,      // 紧凑正方形下限 (px)
  defaultSize: 600,  // 标准正方形基准 (px)
  largeSize: 680,    // 充实正方形档位 (px)
  maxSize: 720,      // 正常最大上限 (px)
  hardMax: 760,      // 绝对硬天花板 (px)
  targetRatio: 1.0,  // 目标宽高比 (1:1 正方形)
  maxBodyH: 480,     // 正文内滚动区最大高度 (px)
};

export const CINEMA_TOKENS = {
  glassBg: "linear-gradient(180deg, rgba(18, 24, 38, 0.78) 0%, rgba(10, 14, 24, 0.84) 100%)",
  glassBorder: "rgba(255, 255, 255, 0.09)",
  glassHighlight: "inset 0 1px 0 rgba(255, 255, 255, 0.08)",
  glassShadow: "0 12px 32px -6px rgba(0, 0, 0, 0.65), 0 4px 12px rgba(0, 0, 0, 0.4)",
  glassRadius: "12px",
  status: {
    ready: { accent: "#34d399", dim: "rgba(52, 211, 153, 0.14)", border: "rgba(52, 211, 153, 0.35)", glow: "0 0 10px rgba(52, 211, 153, 0.55)" },
    running: { accent: "#fbbf24", dim: "rgba(251, 191, 36, 0.14)", border: "rgba(251, 191, 36, 0.35)", glow: "0 0 10px rgba(251, 191, 36, 0.55)" },
    warning: { accent: "#f87171", dim: "rgba(248, 113, 113, 0.14)", border: "rgba(248, 113, 113, 0.35)", glow: "0 0 10px rgba(248, 113, 113, 0.55)" },
    empty: { accent: "#94a3b8", dim: "rgba(148, 163, 184, 0.10)", border: "rgba(148, 163, 184, 0.22)", glow: "none" },
  },
  fontSans: '-apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  fontMono: 'ui-monospace, "SF Mono", Menlo, "Cascadia Code", monospace',
};

/** A/B 对比审片双件代币(0929 TE-MAN B2):滑帘/放大镜/双视频同步的尺寸与
 * 配色单源——消费方 my-image-ab-compare.js(canvas 路)/my-video-ab-compare.js
 * (DOM 路),禁在消费文件复刻魔法数。accent 系色复用 THEME(同文件单源)。 */
export const AB_COMPARE_TOKENS = {
  stageMinW: 430,        // 节点宽下限(px;对比舞台再小没法审片)
  titleH: 30,            // litegraph 节点标题栏高(px)
  widgetRowH: 24,        // 原生 widget 单行高(px)=litegraph NODE_WIDGET_HEIGHT+4(0930 B2 实测校准 20→24;仅作首排布前回落值,主路=消费方 stageTopFor 读运行时实距)
  labelStageGap: 6,      // 标签行底 → 舞台顶间距(px;舞台动态让位标签行)
  stageH: 260,           // 对比舞台净高(px;图/视频两路同面)
  pad: 10,               // 舞台外边距
  hitSlop: 6,            // 命中矩形外扩(px;拖帘手柄容差)
  buttonRowH: 26,        // 底部按钮/读数行高(px)
  minStageH: 120,        // onResize 守的最小舞台净高(px;用户手缩不塌底)
  minStageFace: 40,      // 舞台宽/高退化下限(px;防负几何)
  barGap: 6,             // 视频件 DOM 舞台↔控制行间距(px)
  barBtnH: 20,           // 视频件控制按钮高(px)
  // 滑动帘
  dividerW: 2,           // 帘线宽(px)
  handleR: 11,           // 帘手柄半径(px)
  // 放大镜(图对比件;倍率区间=设计真源 2-7x,steps 与 py 侧 ZOOM_STEPS 同源)
  lensR: 62,             // 镜头半径(px)
  lensBorderW: 2,        // 镜圈描边宽(px)
  zoom: { min: 2, max: 7, steps: [2, 3, 4, 5, 7] },
  // 双视频同步(视频对比件;漂移容限秒数与 py 侧 FRAME_DRIFT_TOLERANCE 同源)
  driftTolerance: 0.5,
  rateClamp: [0.25, 4],  // 帧率不同路的 playbackRate 夹取区间(浏览器安全带)
  // 配色(canvas/DOM 两路共用;画布深底可读)
  colors: {
    stageBg: "rgba(0, 0, 0, 0.32)",
    stageBorder: "rgba(255, 255, 255, 0.10)",
    divider: "rgba(255, 255, 255, 0.92)",
    dividerGlow: "rgba(110, 168, 254, 0.55)",
    handleBg: THEME.accent,
    handleIcon: "rgba(8, 14, 26, 0.92)",
    badgeBg: "rgba(8, 14, 26, 0.72)",
    badgeText: "rgba(240, 244, 250, 0.94)",
    pillBg: "rgba(110, 168, 254, 0.14)",
    pillBorder: "rgba(110, 168, 254, 0.42)",
    pillText: THEME.accent,
    pillOffBg: "rgba(255, 255, 255, 0.06)",
    pillOffBorder: "rgba(255, 255, 255, 0.14)",
    pillOffText: "rgba(178, 188, 204, 0.85)",
    readout: "rgba(178, 188, 204, 0.85)",
  },
};

/** 并发运行描边代币(0930 TE-MAN 排查 B6 仿写件):画布节点「正在执行」描边尺寸单源。
 *  既有 token 无描边宽语义槽(AB_COMPARE_TOKENS.dividerW=对比件帘线宽,语义错位禁挪用);
 *  档位对齐引擎内置 running 描边(同为 3px)保证视觉可辨。颜色禁在此复刻——
 *  消费方一律引 THEME.pending(进行中语义色,同文件单源)。最小追加单槽。 */
export const PROGRESS_HIGHLIGHT_TOKENS = {
  lineWidth: 3,            // 正在执行节点描边宽(px;strokeShape 默认 1 过细)
};

/** lucide 风格 stroke 图标(自绘路径,零依赖;14px 视口) */
function icon(pathD, size = 14) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.style.cssText = "flex:none;vertical-align:-2px;";
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  return svg;
}
const ICONS = {
  clap: "M20.2 6 3 11l-.7-2.6a2 2 0 0 1 1.4-2.5l13.5-3.6a2 2 0 0 1 2.5 1.4Z", // 场记板=分镜
  film: "M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z M9 7v2 M15 7v2 M9 11v2 M15 11v2 M9 15v2 M15 15v2",
  zap: "M13 2 3 14h9l-1 8 10-12h-9l1-8Z", // 一键生图
  play: "M6 4l14 8-14 8V4Z", // 一键视频
  refresh: "M21 12a9 9 0 1 1-2.6-6.4L21 8 M21 3v5h-5",
  folder: "M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-6l-2-2H5a2 2 0 0 0-2 2Z",
  folderOpen: "M3 8V6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8Z",
  music: "M9 18V5l12-2v13 M9 9l12-2 M6 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M18 16a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  chevron: "M9 18l6-6-6-6",
};

/** 分区标签:小字号+字间距+弱色(不与内容抢层级) */
function sectionLabel(text, iconPath) {
  const el = document.createElement("div");
  el.style.cssText = `display:flex;align-items:center;gap:6px;font-size:var(--my-fs-secondary);font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${THEME.text2};margin:12px 0 6px;`;
  if (iconPath) el.append(icon(iconPath, 12));
  const span = document.createElement("span");
  span.textContent = text;
  el.append(span);
  return el;
}

/** 状态徽章:彩点+文字(视频✓/待出/未生图)。1115 grill:idle 原「未绑定」
 * 语义错(该态=图未生,与项目绑定无关,误导),正名「未生图」。 */
function statusBadge(kind) {
  const map = { done: [THEME.ok, "视频✓"], pending: [THEME.pending, "待出"], idle: [THEME.idle, "未生图"] };
  const [color, label] = map[kind] || map.idle;
  const el = document.createElement("span");
  el.style.cssText = `display:inline-flex;align-items:center;gap:4px;font-size:var(--my-fs-minor);color:${color};flex:none;`;
  const dot = document.createElement("span");
  dot.style.cssText = `width:6px;height:6px;border-radius:50%;background:${color};`;
  el.append(dot, document.createTextNode(label));
  return el;
}

/** 视频进度条:翠绿流光渐变填充+计数文本 */
function progressBar(done, total) {
  const wrap = document.createElement("div");
  wrap.style.cssText = "margin:4px 0 2px;";
  const bar = document.createElement("div");
  bar.style.cssText = `height:5px;border-radius:3px;background:rgba(255,255,255,0.08);overflow:hidden;box-shadow:inset 0 1px 2px rgba(0,0,0,0.5);`;
  const fill = document.createElement("div");
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  fill.style.cssText = `height:100%;width:${pct}%;border-radius:3px;background:linear-gradient(90deg,#3b82f6,#34d399);box-shadow:0 0 6px rgba(52,211,153,0.6);transition:width 400ms ease;`;
  bar.append(fill);
  const label = document.createElement("div");
  label.style.cssText = `display:flex;justify-content:space-between;font-size:var(--my-fs-secondary);color:${THEME.text2};margin-top:3px;`;
  const left = document.createElement("span");
  left.textContent = `已出视频 ${done}/${total}`;
  const right = document.createElement("span");
  right.textContent = `${pct}%`;
  label.append(left, right);
  wrap.append(bar, label);
  return wrap;
}

/** 折叠组(两页签共用):chevron 旋转+标题+计数徽章(tone 定色) */
/** ComfyUI 图标体系桥(09-15):复用其 iconify 类(tailwind 构建期 CSS,
 * 坑1 先例=侧栏 tab 同款机制);尺寸/颜色随行内联,mask 单色随 currentColor。
 * 探测类 CSS 缺席(裸环境)则回落自绘 svg,永不空框。 */
function comfyIconify(cls, fallbackPathD, size = 14) {
  const span = document.createElement("span");
  span.className = cls;
  span.style.cssText = `display:inline-block;width:${size}px;height:${size}px;flex:none;background-color:currentColor;`;
  const fallback = icon(fallbackPathD, size);
  fallback.style.display = "none";
  const host = document.createElement("span");
  host.style.cssText = `display:inline-flex;flex:none;`;
  host.append(span, fallback);
  requestAnimationFrame(() => {
    try {
      const probe = span.cloneNode(true);
      probe.style.cssText += "position:absolute;visibility:hidden;";
      document.body.append(probe);
      const styled = getComputedStyle(probe).maskImage !== "none" || getComputedStyle(probe).backgroundImage !== "none";
      probe.remove();
      if (!styled) { span.style.display = "none"; fallback.style.display = ""; }
    } catch (error) { /* 保底显示类图标位 */ }
  });
  return host;
}

function collapseGroup(title, count, { tone, indent = 0, open = false } = {}) {
  const color = tone === "ok" ? THEME.ok : tone === "pending" ? THEME.pending : THEME.accent;
  const bg = tone === "ok" ? "rgba(74,222,128,0.15)"
    : tone === "pending" ? "rgba(251,191,36,0.15)"
    : THEME.accentDim;
  const details = document.createElement("details");
  if (open) details.open = true;
  if (indent > 0) details.style.paddingLeft = `${indent * 12}px`;
  const summary = document.createElement("summary");
  summary.style.cssText = `display:flex;align-items:center;gap:6px;padding:calc(var(--my-tree-pad, 4px) + 1px) 6px;cursor:pointer;list-style:none;font-size:var(--my-fs-14);font-weight:600;color:var(--my-text-soft);border-radius:6px;transition:background 100ms ease;`;
  summary.onmouseenter = () => { summary.style.background = "rgba(255,255,255,0.05)"; };
  summary.onmouseleave = () => { summary.style.background = ""; };
  // 09-15 用户裁定:折叠箭头「>」不展示(文件夹图标+计数徽章已足够示意)
  const text = document.createElement("span");
  text.textContent = title;
  const badge = document.createElement("span");
  badge.style.cssText = `margin-left:auto;font-size:var(--my-fs-minor);font-weight:500;padding:1px 7px;border-radius:999px;background:${bg};color:${color};flex:none;`;
  badge.textContent = String(count);
  const folderIcon = comfyIconify("icon-[lucide--folder]", ICONS.folderOpen, 14);
  summary.append(folderIcon, text, badge);
  details.append(summary);
  return details;
}

/** 主按钮(深蓝微光漫射)/次按钮(金属冷金微边):按压弹性反馈与立体质感 */
function actionButton({ label, iconPath, primary }) {
  const btn = document.createElement("button");
  btn.style.cssText = [
    "flex:1", "display:flex", "align-items:center", "justify-content:center", "gap:6px",
    "padding:8px 8px", "cursor:pointer", "border-radius:8px", "font-size:var(--my-fs-12)", "font-weight:600",
    primary
      ? "border:1px solid #3b82f6;background:linear-gradient(135deg,#3b82f6 0%,#2563eb 100%);color:#fff;box-shadow:0 3px 12px rgba(59,130,246,0.35);"
      : "border:1px solid rgba(251,191,36,0.45);background:rgba(251,191,36,0.08);color:#fbbf24;box-shadow:0 2px 8px rgba(0,0,0,0.3);",
    "transition:transform 80ms cubic-bezier(0.16,1,0.3,1),box-shadow 150ms ease,filter 120ms ease",
  ].join(";");
  btn.append(icon(iconPath, 13));
  const span = document.createElement("span");
  span.textContent = label;
  btn.append(span);
  btn.onpointerdown = () => { btn.style.transform = "scale(0.96)"; };
  btn.onpointerup = btn.onpointerleave = () => { btn.style.transform = ""; };
  btn.onmouseenter = () => {
    btn.style.filter = "brightness(1.15)";
    if (primary) btn.style.boxShadow = "0 4px 16px rgba(59,130,246,0.55)";
  };
  btn.onmouseleave = () => {
    btn.style.filter = "";
    if (primary) btn.style.boxShadow = "0 3px 12px rgba(59,130,246,0.35)";
  };
  return btn;
}

function paneStatus(text) {
  const p = document.createElement("p");
  p.style.cssText = `font-size:var(--my-fs-secondary);color:${THEME.text2};margin:4px 0 6px;`;
  p.textContent = text;
  return p;
}

// ── 单实例打开协议(09-12 任务 workflow-single-open)────────────────────────
// 侧栏点击与宿主自动打开共用的唯一通道:永不重复建签/永不出现 Unsaved Workflow。
// 语义基础(ComfyUI_frontend 1.51.x TS 源+实弹双钉死):
//   · store.openWorkflow(entry)=注册签+激活+载内容,但不渲染画布(渲染只走 loadGraphData)
//   · loadGraphData(图, true, true, name) 字符串分支:name 须为 workflows/ 下的
//     完整相对路径(含子目录+.json)才能命中库内条目;同路径已激活且 id 相容→
//     复用既有签(id 相容=任一侧无 id 字段;我们生成的图恒无 id→恒相容)
//   · 条目内容懒载:须先 await entry.load() 才有 activeState
// 降级底线:扩展面缺席(旧前端)→带名临时打开(零 Unsaved 仍成立,仅失去文件绑定)。

export {
  BRIDGE_URL, fetchShots, selectedWritebackNode, applyShotToSelection, bindSelectedProject, snapshotOrigin, myScope,
  fetchJson, postJson, THEME, icon, ICONS, sectionLabel, statusBadge,
  progressBar, collapseGroup, actionButton, paneStatus,
};
