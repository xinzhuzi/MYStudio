// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 后期制作工作台·画布内承载(workbench-loader,第四期 P2)。
 *
 * 「后期制作」节点的常驻主操作「打开工作台」落到这里:在统一壳(stage-ui/overlay.js)
 * 里挂一个同源 iframe 承载并入版工作台页面(P1 入库产物,ComfyUI 以节点包静态目录
 * 提供),默认铺满态;关闭=拆层并移除 iframe。
 *
 * 纪律(任务档 prd.md「P2 画布内打开」):
 * - 打开是本地动作:不过桥、不另开画布、不切工作流、不重载页面、不写任何文件;
 *   本件不写浏览器存储(零 setItem)。工程数据怎么来、怎么存是 P3 的事。
 * - 地址:节点包网页目录(=WEB_DIRECTORY)整体挂在 /extensions/my-nodes 下,目录名 web
 *   不进 URL(P1 实读引擎更正;详设原写多一段)。
 * - C23 平台开关:节点面是否可用由 workbenchAvailability 判——载荷 workbenchAvailable
 *   ===true 才可用;false/缺席=「本机暂未开放」。P2–P4 自验阶段用显式调试开关
 *   (localStorage 键 WORKBENCH_DEBUG_KEY,缺省关)在本机放开,该开关不进装机默认值。
 * - 脏数据守卫:工作台是可编辑面。壳的三条关闭路(✕/Esc/点遮罩)都过 closeLayer,层带
 *   beforeClose 守卫:页面报有未存改动时不得直接拆层,先经 postMessage 让页面存盘
 *   (存盘并关闭),或让用户确认放弃;存盘失败/超时保持打开,绝不丢改动。
 * - 消息协议(与页面约定;本阶段只立宿主侧,页面侧随 P3 接上):
 *     页面 → 宿主 {source:"manying-workbench-page", type:"dirty", dirty:boolean}
 *                   {source:"manying-workbench-page", type:"saved", requestId, ok, error?}
 *                   {source:"manying-workbench-page", type:"close-request"}
 *     宿主 → 页面 {source:"manying-workbench-host", type:"save-requested", requestId}
 *   只认本工作台 iframe 窗口发来的、来源标记对得上的已知类型消息。
 * - 键盘:iframe 内的按键不会冒泡到父文档——焦点在工作台里时画布快捷键本就不触发;
 *   焦点回到父页而浮层仍开着时的画布快捷键属真机点验项(AC-P2),本件不做拦断。
 *
 * 零 ComfyUI 顶层 import(window.app 运行时才读)——node --test 可直跑。
 */
import { open as overlayOpen, close as overlayClose, state as overlayState } from "./stage-ui/overlay.js";
import { myToast } from "./ui-feedback.js";

export const WORKBENCH_LAYER_ID = "my-workbench";
/** 并入版工作台页面(同源相对地址,带 project/episode 查询参数) */
export const WORKBENCH_PAGE_PATH = "/extensions/my-nodes/workbench/index.html";
export const WORKBENCH_TITLE = "后期制作工作台";
/** C23:未开放时节点体与按钮说明的文案 */
export const WORKBENCH_UNAVAILABLE_TEXT = "本机暂未开放";
/** C23 自验期调试开关(缺省关;只在 localStorage 读,本件从不写) */
export const WORKBENCH_DEBUG_KEY = "manying.workbench.debugOpen";

export const WORKBENCH_MESSAGES = Object.freeze({
  PAGE_SOURCE: "manying-workbench-page",
  HOST_SOURCE: "manying-workbench-host",
  /** 页面 → 宿主:未存改动状态 */
  DIRTY: "dirty",
  /** 页面 → 宿主:存盘回执 */
  SAVED: "saved",
  /** 宿主 → 页面:请存盘(存盘并关闭) */
  SAVE_REQUESTED: "save-requested",
  /** 页面 → 宿主:页面主动请求关闭(iframe 内的按键到不了父文档,Esc 由页面转发) */
  CLOSE_REQUEST: "close-request",
});

/** 存盘请求等待回执的上限;超时=保持打开并报错 */
export const DEFAULT_SAVE_TIMEOUT_MS = 15000;

const ORIGIN_ID_MAX = 128;
// 项目/章 id 的取值面:字母数字与少量符号;别的一律当没有(不进 URL)
const ORIGIN_ID_RE = /^[\w.:&-]{1,128}$/;

/** 调试开关的存储面:只在浏览器环境取(Node 26 的实验性全局 localStorage 不碰) */
function safeStorage() {
  try { return typeof globalThis.window !== "undefined" ? (globalThis.localStorage ?? null) : null; } catch (error) { return null; }
}

const defaultTimers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) };

let requestSeq = 0;
const defaultNewRequestId = () => `wb-save-${Date.now().toString(36)}-${++requestSeq}`;

// ── 取值与地址 ───────────────────────────────────────────────────────────

/** 项目/章 id 白名单校验:合格原样返回,不合格="" */
export function sanitizeOriginId(value) {
  const text = String(value ?? "").trim();
  return text.length <= ORIGIN_ID_MAX && ORIGIN_ID_RE.test(text) ? text : "";
}

/** 工作台页面地址:路径 + project/episode 查询参数(缺一项省一项,编码带上) */
export function buildWorkbenchUrl({ projectId, episodeId } = {}) {
  const params = [];
  const project = sanitizeOriginId(projectId);
  const episode = sanitizeOriginId(episodeId);
  if (project) params.push(`project=${encodeURIComponent(project)}`);
  if (episode) params.push(`episode=${encodeURIComponent(episode)}`);
  return params.length ? `${WORKBENCH_PAGE_PATH}?${params.join("&")}` : WORKBENCH_PAGE_PATH;
}

/** C23 调试开关是否打开(只读;存储不可用按关处理) */
export function debugOpenEnabled(storage) {
  const store = storage === undefined ? safeStorage() : storage;
  try { return store?.getItem(WORKBENCH_DEBUG_KEY) === "1"; } catch (error) { return false; }
}

/**
 * C23 平台开关:载荷 workbenchAvailable===true → 可用(来源 payload);
 * 否则看本机调试开关(来源 debug);都没有=不可用(载荷缺席按不可用处理)。
 * @returns {{available:boolean, source:"payload"|"debug"|"none"}}
 */
export function workbenchAvailability(payload, env = {}) {
  if (payload && typeof payload === "object" && payload.workbenchAvailable === true) {
    return { available: true, source: "payload" };
  }
  if (debugOpenEnabled(env.storage)) return { available: true, source: "debug" };
  return { available: false, source: "none" };
}

// ── 消息协议 ─────────────────────────────────────────────────────────────

/**
 * 读页面发来的消息:只认 event.source===本工作台 iframe 窗口、来源标记为页面标记、
 * 类型已知;归一成 {type, …},别的一律 null。
 */
export function readPageMessage(event, iframeWindow) {
  if (!event || !iframeWindow || event.source !== iframeWindow) return null;
  const data = event.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  if (data.source !== WORKBENCH_MESSAGES.PAGE_SOURCE) return null;
  switch (data.type) {
    case WORKBENCH_MESSAGES.DIRTY:
      return { type: WORKBENCH_MESSAGES.DIRTY, dirty: data.dirty === true };
    case WORKBENCH_MESSAGES.SAVED: {
      const saved = {
        type: WORKBENCH_MESSAGES.SAVED,
        requestId: String(data.requestId ?? ""),
        ok: data.ok === true,
      };
      if (typeof data.error === "string" && data.error) saved.error = data.error;
      return saved;
    }
    case WORKBENCH_MESSAGES.CLOSE_REQUEST:
      return { type: WORKBENCH_MESSAGES.CLOSE_REQUEST };
    default:
      return null;
  }
}

// ── 脏数据守卫(纯逻辑;端口全注入,node --test 直跑) ───────────────────

/**
 * 关闭守卫:给统一壳的 beforeClose 用。
 * @param {object} ports {askUser(onChoice)("save"|"discard"|"cancel"),
 *   requestSave(requestId), close()(守卫确认后以 force 拆层),
 *   toast(message, kind), timers?{set,clear}, saveTimeoutMs?, newRequestId?()}
 */
export function createWorkbenchGuard(ports) {
  const timers = ports.timers ?? defaultTimers;
  const timeoutMs = Number(ports.saveTimeoutMs) > 0 ? Number(ports.saveTimeoutMs) : DEFAULT_SAVE_TIMEOUT_MS;
  const newRequestId = ports.newRequestId ?? defaultNewRequestId;
  const toast = (message, kind) => { try { ports.toast(message, kind); } catch (error) { /* 提示故障不拦流程 */ } };
  let dirty = false;
  let pending = null; // {requestId, timer}
  let prompting = false;
  let disposed = false;

  const clearPending = () => {
    if (pending) timers.clear(pending.timer);
    pending = null;
  };

  const onChoice = (choice) => {
    prompting = false; // 追问条已收起:下次关闭可再追问
    if (disposed) return;
    if (choice === "discard") {
      clearPending();
      dirty = false;
      ports.close();
    } else if (choice === "save") {
      clearPending();
      const requestId = newRequestId();
      pending = { requestId, timer: null };
      pending.timer = timers.set(() => {
        if (!pending || pending.requestId !== requestId) return;
        pending = null;
        toast("工作台未响应存盘请求,已保持打开", "error");
      }, timeoutMs);
      ports.requestSave(requestId);
    }
    // cancel(继续编辑)/未知选择:什么都不做
  };

  return {
    /** 页面报未存改动状态 */
    setDirty(value) { dirty = value === true; },
    get dirty() { return dirty; },
    /** 给壳的 beforeClose:没报未存改动=放行;有=追问并拦下这次关闭 */
    beforeClose() {
      if (disposed) return false;
      if (!dirty) return true;
      if (!prompting) {
        prompting = true;
        try {
          ports.askUser(onChoice);
        } catch (error) {
          // 追问条摆不出来(宿主故障):不把用户困在层里——放行并报错(与壳的守卫抛错同款纪律)
          prompting = false;
          dirty = false;
          toast("无法确认未存改动,工作台已关闭(改动可能丢失)", "error");
          ports.close();
        }
      }
      return false;
    },
    /** 页面的存盘回执:只认在等的那个 requestId;ok→关,失败→报错保持打开 */
    handleSaved(message) {
      if (!pending || !message || message.requestId !== pending.requestId) return false;
      clearPending();
      if (message.ok === true) {
        dirty = false;
        ports.close();
      } else {
        toast(`存盘失败:${message.error || "未知原因"},工作台保持打开`, "error");
      }
      return true;
    },
    /** 层已拆:撤超时、此后不再放行 */
    dispose() {
      clearPending();
      disposed = true;
    },
  };
}

// ── 承载(DOM 胶水;依赖全注入) ──────────────────────────────────────────

const STYLE_ID = "my-workbench-loader-styles";
const GUARD_STYLES = `
.ov-wb-guard{position:absolute;left:0;right:0;top:0;z-index:3;display:flex;align-items:center;gap:8px;
  padding:8px 12px;background:rgba(10,16,28,.97);border-bottom:1px solid rgba(230,176,84,.45);
  font:400 var(--my-fs-body)/1.5 -apple-system,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  color:rgba(240,244,250,.95);}
.ov-wb-guard span{margin-right:auto;}
.ov-wb-guard button{pointer-events:auto;cursor:pointer;font-weight:600;font-size:var(--my-fs-secondary);font-family:inherit;
  padding:4px 12px;border-radius:7px;color:#9ec5fe;background:rgba(110,168,254,.13);border:1px solid rgba(110,168,254,.4);}
.ov-wb-guard button:hover{background:rgba(110,168,254,.22);}
.ov-wb-guard button[data-wb-choice="discard"]{color:#f2c1c6;border-color:rgba(224,108,117,.5);background:rgba(224,108,117,.12);}
`;

function ensureStyles(doc) {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement("style");
  style.id = STYLE_ID;
  style.textContent = GUARD_STYLES;
  doc.head.append(style);
}

/**
 * 建一个工作台宿主(承载+守卫的 DOM 胶水)。依赖全注入,测试用假 DOM 直跑。
 * @param {object} deps {overlay{open,close,state}, feedback{toast}, doc, win,
 *   storage?, timers?{set,clear}, saveTimeoutMs?, newRequestId?()}
 * @returns {{open({projectId,episodeId}):boolean, close():boolean, isOpen():boolean}}
 */
export function createWorkbenchHost(deps) {
  const shell = deps.overlay;
  const doc = deps.doc ?? globalThis.document;
  const win = deps.win ?? globalThis.window;
  const timers = deps.timers ?? defaultTimers;
  const toast = (message, kind) => { try { deps.feedback.toast(message, { kind }); } catch (error) { /* 提示故障不拦流程 */ } };
  let current = null; // {iframe, guard, onMessage, body, bar}

  const isOpen = () => shell.state().some((layer) => layer.id === WORKBENCH_LAYER_ID);

  const removeBar = () => {
    if (current?.bar) { try { current.bar.remove(); } catch (error) { /* stub 容错 */ } }
    if (current) current.bar = null;
  };

  /** 未存改动追问条:压在 iframe 之上,三个出口(存盘并关闭 / 放弃改动 / 继续编辑) */
  const askUser = (onChoice) => {
    removeBar();
    if (!current?.body) { onChoice("cancel"); return; }
    const bar = doc.createElement("div");
    bar.className = "ov-wb-guard";
    bar.setAttribute("role", "alertdialog");
    bar.setAttribute("aria-label", "工作台有未存改动");
    const text = doc.createElement("span");
    text.textContent = "工作台有未存改动";
    bar.append(text);
    for (const [choice, label] of [["save", "存盘并关闭"], ["discard", "放弃改动"], ["cancel", "继续编辑"]]) {
      const button = doc.createElement("button");
      button.type = "button";
      button.dataset.wbChoice = choice;
      button.textContent = label;
      button.addEventListener("click", () => {
        removeBar();
        onChoice(choice);
      });
      bar.append(button);
    }
    current.bar = bar;
    current.body.append(bar);
  };

  const targetOrigin = () => {
    const origin = win?.location?.origin;
    return typeof origin === "string" && origin ? origin : "*";
  };

  const close = () => shell.close(WORKBENCH_LAYER_ID); // 过守卫:有未存改动先追问

  const open = (input) => {
    const projectId = sanitizeOriginId(input?.projectId);
    const episodeId = sanitizeOriginId(input?.episodeId);
    if (isOpen()) {
      // 已开着:只把焦点交回工作台,不重建不重载(重载=丢未存改动)
      try { current?.iframe?.focus(); } catch (error) { /* stub 容错 */ }
      return true;
    }
    ensureStyles(doc);
    const iframe = doc.createElement("iframe");
    iframe.className = "ov-embed";
    iframe.setAttribute("title", WORKBENCH_TITLE);
    iframe.setAttribute("src", buildWorkbenchUrl({ projectId, episodeId }));
    iframe.setAttribute("allow", "autoplay");
    iframe.setAttribute("data-my-workbench", "1");
    // 层 body 零内边距、iframe 撑满:高走弹性,窗口态给个下限免得压成一条
    iframe.style.cssText = "display:block;flex:1 1 auto;min-height:min(60vh,520px);width:100%;border:0;margin:0;padding:0;background:#121215;";

    const guard = createWorkbenchGuard({
      askUser,
      requestSave: (requestId) => {
        try {
          iframe.contentWindow?.postMessage(
            { source: WORKBENCH_MESSAGES.HOST_SOURCE, type: WORKBENCH_MESSAGES.SAVE_REQUESTED, requestId },
            targetOrigin(),
          );
        } catch (error) { /* 页面窗口已不可用:等超时报错,保持打开 */ }
      },
      close: () => shell.close(WORKBENCH_LAYER_ID, { force: true }),
      toast,
      timers,
      saveTimeoutMs: deps.saveTimeoutMs,
      newRequestId: deps.newRequestId,
    });

    const onMessage = (event) => {
      const message = readPageMessage(event, iframe.contentWindow);
      if (!message) return;
      if (message.type === WORKBENCH_MESSAGES.DIRTY) guard.setDirty(message.dirty);
      else if (message.type === WORKBENCH_MESSAGES.SAVED) guard.handleSaved(message);
      else if (message.type === WORKBENCH_MESSAGES.CLOSE_REQUEST) close();
    };
    win.addEventListener("message", onMessage);
    iframe.addEventListener("load", () => { try { iframe.focus(); } catch (error) { /* stub 容错 */ } });

    current = { iframe, guard, onMessage, body: null, bar: null };
    const handle = shell.open({
      id: WORKBENCH_LAYER_ID,
      title: WORKBENCH_TITLE,
      sub: [projectId, episodeId].filter(Boolean).join(" · "),
      content: iframe,
      maximized: true,
      flush: true,
      beforeClose: guard.beforeClose,
      onClose: () => {
        win.removeEventListener("message", onMessage);
        removeBar();
        guard.dispose();
        // 关闭=拆层并移除 iframe(显式摘下,页面随之下线)
        try { iframe.remove(); } catch (error) { /* stub 容错 */ }
        current = null;
      },
    });
    current.body = handle.body;
    try { iframe.focus(); } catch (error) { /* stub 容错 */ }
    return true;
  };

  return { open, close, isOpen };
}

// ── 默认宿主(绑真实环境;首次使用才建) ─────────────────────────────────

let defaultHost = null;
const host = () => {
  if (!defaultHost) {
    defaultHost = createWorkbenchHost({
      overlay: { open: overlayOpen, close: overlayClose, state: overlayState },
      feedback: { toast: myToast },
    });
  }
  return defaultHost;
};

/** 打开工作台(已开着=只把焦点交回,不重建不重载)。
 *  @returns {true} 调用后工作台已开着 */
export function openWorkbench(input) { return host().open(input); }

/** 关工作台(✕/Esc/遮罩同口;有未存改动先追问) */
export function closeWorkbench() { return host().close(); }

/** 工作台层是否开着 */
export function isWorkbenchOpen() { return host().isOpen(); }
