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
 *                     (存盘回执;空态没有工程可存时,页面也用它对导出触发的存盘请求即时回绝)
 *                   {source:"manying-workbench-page", type:"close-request"}
 *     宿主 → 页面 {source:"manying-workbench-host", type:"save-requested", requestId, exportAfterSave?:true}
 *                   {source:"manying-workbench-host", type:"context", context}
 *                   {source:"manying-workbench-host", type:"export-status", requestId, status}
 *                   {source:"manying-workbench-host", type:"open-failed", message}(1201 U-P6-1(a):
 *                     打开失败说明——宿主可读拒的逐条清单/取上下文失败原因,页面呈现在空态)
 *   只认本工作台 iframe 窗口发来的、来源标记对得上的已知类型消息(页面 → 宿主方向恒五型;
 *   宿主 → 页面的类型从页面方向发来一律不认,见 readPageMessage)。
 * - 第四期 P4 导出(通道 b):壳栏「导出成片」先走 P3 存盘管线(save-requested 带
 *   exportAfterSave,页面按原 requestId 回 SAVE),存盘回执 ok 后发 workbench-export
 *   动作(note=saveId,宿主读存盘工程+前置清单+持久队列),再轮询上下文端点把导出状态
 *   {state,progress,message,finalPath} 以 export-status 消息转给页面(页面零 fetch;终态 toast 收口)。
 * - 导出键随打开结果翻态(1202 第六轮 C,第六轮验收 §13.7/§13.11 C):上下文送达前 /
 *   打开被拒或失败 / 缺项目章标识 = 禁用(title 说明何时可导出)。此前可读拒空态下导出键
 *   照样可点,点了只发一个注定无人应的存盘请求,等满存盘窗口(15s)才报「未响应」——与页面
 *   已写明的拒因不呼应。两头修:拒答态点键(程序触发)立即一句可读提示,不发存盘请求;
 *   空态没有工程时页面即时回绝(saved ok:false),宿主立即提示并撤计时器。
 * - 键盘:iframe 内的按键不会冒泡到父文档——焦点在工作台里时画布快捷键本就不触发;
 *   焦点回到父页而浮层仍开着时的画布快捷键属真机点验项(AC-P2),本件不做拦断。
 * - open 的结果通道(1201 评审修订 P0):workbench-open 动作 POST /comfy/bridge/actions 回的是
 *   sidecar 的入队回执 {id,kind,duplicate}(bridge_actions.submit,无 ok/message)——不是宿主结果,
 *   宿主的 {ok,message} 只回到渲染层。宿主算完把结果推到上下文暂存端点:成功=上下文+openId;
 *   拒答/失败={…,openId,openFailed:{message}}。本件给每次打开生成 openId(经动作 note 往返),
 *   轮询只认本次 openId 的暂存——上次打开留下的旧拒答/旧上下文(关层不清)不会被首轮询误读。
 *   (此前把回执当结果判 ok:回执没有 ok 字段 → 缺省桥下每次打开都被判成拒答。)
 *
 * 零 ComfyUI 顶层 import(window.app 运行时才读)——node --test 可直跑。
 */
import { open as overlayOpen, close as overlayClose, state as overlayState } from "./stage-ui/overlay.js";
import { myToast } from "./ui-feedback.js";
import { BRIDGE_URL, bridgeFetch, postActionAwaitable } from "./bridge-action.js";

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
  /** 页面 → 宿主:存盘回执(P2 协议保留;P3 实际存盘走 SAVE) */
  SAVED: "saved",
  /** 宿主 → 页面:请存盘(存盘并关闭) */
  SAVE_REQUESTED: "save-requested",
  /** 页面 → 宿主:页面主动请求关闭(iframe 内的按键到不了父文档,Esc 由页面转发) */
  CLOSE_REQUEST: "close-request",
  /** 第四期 P3:宿主 → 页面:本章上下文(open 动作现算后经 sidecar 暂存取回) */
  CONTEXT: "context",
  /** 第四期 P3:页面 → 宿主:存盘请求(requestId+工作台工程 JSON;宿主经文件
   *  暂存+workbench-save 动作走宿主互斥锁,绝不走 note) */
  SAVE: "save",
  /** 第四期 P4:宿主 → 页面:导出状态流转(页面轮询面经本件代理转发) */
  EXPORT_STATUS: "export-status",
  /** 第四期 P6(1201 定谳):页面 → 宿主:监听已挂好(就绪握手;宿主收到才投上下文) */
  READY: "ready",
  /** 第四期 P6(1201 U-P6-1(a) 呈现层):宿主 → 页面:打开失败说明(message=宿主可读拒的逐条清单
   *  或取上下文失败原因;页面呈现在空态,多行可读、含处置建议——不再只进 12px 右下提示条) */
  OPEN_FAILED: "open-failed",
});

/** P4 导出终态(状态轮询停止条件;与宿主 main-workbench-export-pure 对齐) */
export const EXPORT_TERMINAL_STATES = Object.freeze(new Set(["precheck-failed", "succeeded", "failed", "rejected"]));
/** 壳栏导出入口文案 */
export const WORKBENCH_EXPORT_BUTTON_LABEL = "导出成片";
/** 导出键说明,随打开结果翻态(禁用不是只有属性:title 说清何时可导出、为何不可):
 *  waiting=上下文送达前;ready=上下文已送达;blocked=打开被拒或失败;no-origin=缺项目/章标识 */
export const WORKBENCH_EXPORT_TITLES = Object.freeze({
  ready: "先存盘再导出:前置清单全过才入持久队列",
  waiting: "本章工作台载入后可导出成片",
  blocked: "本章工作台未能打开,没有可导出的工程(原因见工作台内说明)",
  "no-origin": "缺少项目/章节标识,无法导出",
});
/** 拒答态点导出键(程序触发;禁用键用户点不动)的即时提示:一句指路,不重复页面里的多行清单 */
export const WORKBENCH_EXPORT_BLOCKED_TOAST = "导出未开始:本章工作台未能打开,没有可导出的工程(原因见工作台内说明)";

/** P3 上下文轮询:open 动作送达宿主到上下文暂存就绪有延迟,404 重试窗口 */
export const CONTEXT_POLL_TIMEOUT_MS = 15000;
export const CONTEXT_POLL_INTERVAL_MS = 600;

/** 存盘请求等待回执的上限;超时=保持打开并报错 */
export const DEFAULT_SAVE_TIMEOUT_MS = 15000;

/** P4 导出状态轮询:间隔与有界窗口(对齐宿主 followChapterJob 的 1500s 桥墙) */
export const EXPORT_STATUS_POLL_INTERVAL_MS = 2000;
export const EXPORT_STATUS_POLL_TIMEOUT_MS = 1500000;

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

/** 每次打开的标识:经 workbench-open 动作 note 往返,宿主写进暂存;轮询只认本次 openId 的暂存 */
let openSeq = 0;
const defaultNewOpenId = () => `wb-open-${Date.now().toString(36)}-${++openSeq}`;
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 上下文暂存里的「本次打开失败」说明({…,openId,openFailed:{message}}):不是这个形状=空串;
 *  有 openFailed 但缺 message=兜底句 */
function readOpenFailed(stash) {
  if (!stash || typeof stash !== "object" || !stash.openFailed || typeof stash.openFailed !== "object") return "";
  const message = stash.openFailed.message;
  return typeof message === "string" && message.trim() ? message : "宿主拒绝了打开工作台的请求";
}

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
    case WORKBENCH_MESSAGES.READY:
      // 1201 P6 就绪握手:页面→宿主,无载荷
      return { type: WORKBENCH_MESSAGES.READY };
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
    case WORKBENCH_MESSAGES.SAVE:
      return {
        type: WORKBENCH_MESSAGES.SAVE,
        requestId: String(data.requestId ?? ""),
        project: data.project && typeof data.project === "object" ? data.project : null,
      };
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
.ov-wb-actions{flex:none;display:flex;justify-content:flex-end;align-items:center;gap:8px;
  padding:6px 12px;background:rgba(10,16,28,.97);border-top:1px solid rgba(255,255,255,.08);}
.ov-wb-actions button{pointer-events:auto;cursor:pointer;font-weight:600;font-size:var(--my-fs-secondary);font-family:inherit;
  padding:4px 12px;border-radius:7px;color:#9ec5fe;background:rgba(110,168,254,.13);border:1px solid rgba(110,168,254,.4);}
.ov-wb-actions button:hover{background:rgba(110,168,254,.22);}
.ov-wb-actions button:disabled{cursor:not-allowed;opacity:.45;background:rgba(110,168,254,.06);border-color:rgba(110,168,254,.2);}
`;

function ensureStyles(doc) {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement("style");
  style.id = STYLE_ID;
  style.textContent = GUARD_STYLES;
  doc.head.append(style);
}

/**
 * P3/P4 桥面(缺省=真桥):open 提交动作 + 结果轮询 + save 文件暂存与动作 + 导出动作/状态轮询。
 * 测试可整件注入替换(createWorkbenchHost deps.bridge),也可只注入 sleep/now 直跑真轮询逻辑。
 * @param {object} [ports] {sleep?(ms):Promise, now?():number}
 */
export function createWorkbenchBridge(ports = {}) {
  const sleep = ports.sleep ?? defaultSleep;
  const now = ports.now ?? Date.now;
  return {
    /** open 动作入队:回的是 sidecar 入队回执 {id,kind,duplicate}——不是宿主结果(结果经暂存回)。
     *  note=本次 openId(渲染层 item.note 原样透传给宿主)。 */
    openWorkbenchAction(originProjectId, originEpisodeId, openId) {
      return postActionAwaitable("workbench-open", openId, originProjectId, originEpisodeId);
    },
    /** 轮询上下文暂存,只认本次 openId 的结果:成功=上下文+openId;宿主拒答/失败=openId+openFailed。
     *  别的 openId 的暂存(上次打开留下的旧拒答/旧上下文,关层不清)跳过继续轮;404=宿主还没算完。 */
    async fetchContext(openId) {
      const deadline = now() + CONTEXT_POLL_TIMEOUT_MS;
      while (now() < deadline) {
        const response = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/workbench`);
        if (response.status === 200) {
          const stash = await response.json();
          if (stash && typeof stash === "object" && stash.openId === openId) return stash;
        } else if (response.status !== 404) throw new Error(`工作台上下文取数失败(HTTP ${response.status})`);
        await sleep(CONTEXT_POLL_INTERVAL_MS);
      }
      throw new Error("工作台上下文暂存超时未就绪(宿主未消费 workbench-open?)");
    },
    async saveProject(originProjectId, originEpisodeId, project) {
      const stash = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/workbench/project`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: originProjectId, episodeId: originEpisodeId, project }),
      });
      if (stash.status === 413) throw new Error("工作台工程超过 2 MiB 上限,拒绝保存(绝不截断)");
      if (!stash.ok) throw new Error(`工作台工程暂存失败(HTTP ${stash.status})`);
      const { saveId } = await stash.json();
      const action = await postActionAwaitable("workbench-save", saveId, originProjectId, originEpisodeId);
      return {
        ok: true,
        message: typeof action?.message === "string" ? action.message : "已提交存盘",
        saveId,
      };
    },
    // P4 导出动作(note=saveId;宿主读存盘工程+前置清单+持久队列)
    async exportProject(originProjectId, originEpisodeId, saveId) {
      const action = await postActionAwaitable("workbench-export", String(saveId ?? ""), originProjectId, originEpisodeId);
      return {
        ok: action?.ok !== false,
        message: typeof action?.message === "string" ? action.message : "",
      };
    },
    // P4 导出状态轮询:上下文端点(页面零 fetch,由本件代理)→ onStatus 逐次回放,
    // 终态或有界窗口到点返回最后一个状态(没有状态=null)
    async pollExportStatus(onStatus) {
      const deadline = now() + EXPORT_STATUS_POLL_TIMEOUT_MS;
      let last = null;
      while (now() < deadline) {
        const response = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/workbench`);
        if (response.status === 200) {
          const context = await response.json();
          const status = context && typeof context === "object" ? context.exportStatus : null;
          if (status && typeof status === "object" && typeof status.state === "string") {
            last = status;
            try { onStatus(status); } catch (error) { /* 消费方故障不拦轮询 */ }
            if (EXPORT_TERMINAL_STATES.has(status.state)) return last;
          }
        } else if (response.status !== 404) {
          throw new Error(`导出状态取数失败(HTTP ${response.status})`);
        }
        await sleep(EXPORT_STATUS_POLL_INTERVAL_MS);
      }
      return last;
    },
  };
}

/**
 * 建一个工作台宿主(承载+守卫的 DOM 胶水)。依赖全注入,测试用假 DOM 直跑。
 * @param {object} deps {overlay{open,close,state}, feedback{toast}, doc, win,
 *   storage?, timers?{set,clear}, saveTimeoutMs?, newRequestId?(), bridge?, newOpenId?(),
 *   sleep?(ms):Promise, now?():number}
 * @returns {{open({projectId,episodeId}):boolean, close():boolean, isOpen():boolean}}
 */
export function createWorkbenchHost(deps) {
  const shell = deps.overlay;
  const doc = deps.doc ?? globalThis.document;
  const win = deps.win ?? globalThis.window;
  const timers = deps.timers ?? defaultTimers;
  const toast = (message, kind) => { try { deps.feedback.toast(message, { kind, top: true }); } catch (error) { /* 提示故障不拦流程 */ } };
  // P3 桥面(可注入;缺省=真桥)
  const bridge = deps.bridge ?? createWorkbenchBridge({ sleep: deps.sleep, now: deps.now });
  const newOpenId = deps.newOpenId ?? defaultNewOpenId;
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

    // ── P4 导出(通道 b):壳栏「导出成片」→ 存盘管线 → workbench-export ──────
    const newRequestId = deps.newRequestId ?? defaultNewRequestId;
    // 导出触发的存盘请求:requestId → 存盘窗口计时器(页面回 SAVE / 即时回绝 / 超时,任一先到即认领撤计时器)
    const pendingExportRequests = new Map();
    const claimExportRequest = (requestId) => {
      const timer = pendingExportRequests.get(requestId);
      if (!pendingExportRequests.delete(requestId)) return false;
      timers.clear(timer);
      return true;
    };
    // 导出键随打开结果翻态(1202 第六轮 C):上下文送达前 / 打开被拒或失败 / 缺项目章标识 = 禁用
    let exportState = projectId && episodeId ? "waiting" : "no-origin";
    let exportButton = null;
    const syncExportButton = () => {
      if (!exportButton) return;
      exportButton.disabled = exportState !== "ready";
      exportButton.setAttribute("title", WORKBENCH_EXPORT_TITLES[exportState]);
    };
    const postSavedToPage = (requestId, ok, message) => {
      try {
        iframe.contentWindow?.postMessage(
          { source: WORKBENCH_MESSAGES.HOST_SOURCE, type: WORKBENCH_MESSAGES.SAVED, requestId, ok, message },
          targetOrigin(),
        );
      } catch (error) { /* stub 容错 */ }
    };
    const runExportAfterSave = async (requestId, saveId) => {
      try {
        const exportReply = await bridge.exportProject(projectId, episodeId, saveId);
        const text = typeof exportReply?.message === "string" ? exportReply.message : "";
        if (exportReply?.ok === false) {
          // 前置清单未过:逐项可读清单在 message 里,toast 收口,不静默
          toast(text ? `导出未入队:${text}` : "导出未入队(前置清单未过)", "error");
          return;
        }
        toast(text || "导出已入队", "info");
        // 状态流:上下文端点轮询(页面零 fetch)→ export-status 消息转给页面
        const lastStatus = await bridge.pollExportStatus((status) => {
          try {
            iframe.contentWindow?.postMessage(
              { source: WORKBENCH_MESSAGES.HOST_SOURCE, type: WORKBENCH_MESSAGES.EXPORT_STATUS, requestId, status },
              targetOrigin(),
            );
          } catch (error) { /* 页面已关:宿主侧状态照常推进 */ }
        });
        if (lastStatus?.state === "succeeded") {
          toast(`成片渲染完成,已登记:${lastStatus.finalPath || ""}`, "info");
        } else if (lastStatus && EXPORT_TERMINAL_STATES.has(lastStatus.state)) {
          toast(`导出未完成:${lastStatus.message || lastStatus.state}`, "error");
        }
      } catch (error) {
        toast(`导出失败:${error?.message || error}`, "error");
      }
    };
    const requestExportSave = () => {
      if (!projectId || !episodeId) {
        toast("缺少项目/章节标识,无法导出", "error");
        return;
      }
      if (exportState === "blocked") {
        // 拒答态(可读拒清单已在页面空态):立即一句指路——不发注定无人应的存盘请求、不挂计时器
        toast(WORKBENCH_EXPORT_BLOCKED_TOAST, "error");
        return;
      }
      const requestId = newRequestId();
      let posted = false;
      try {
        iframe.contentWindow?.postMessage(
          { source: WORKBENCH_MESSAGES.HOST_SOURCE, type: WORKBENCH_MESSAGES.SAVE_REQUESTED, requestId, exportAfterSave: true },
          targetOrigin(),
        );
        posted = true;
      } catch (error) { /* 页面窗口不可用 */ }
      if (!posted) {
        toast("工作台页面未就绪,无法导出", "error");
        return;
      }
      // 兜底:页面在存盘窗口内既不回 SAVE 也不回绝(空态下页面本应即时回绝,1202 第六轮 C)→ 到点报可读超时,不静默
      pendingExportRequests.set(requestId, timers.set(() => {
        if (!current) return;
        if (!claimExportRequest(requestId)) return;
        toast("工作台未响应导出存盘请求(没有可导出的工程?)", "error");
      }, Number(deps.saveTimeoutMs) > 0 ? Number(deps.saveTimeoutMs) : DEFAULT_SAVE_TIMEOUT_MS));
    };

    // 就绪握手状态(1201 P6 第四轮定谳):页面回声 ready 前到达的宿主投递挂起于此
    // (一次打开只产生一个结果:上下文,或打开失败说明——单槽够用)
    let pageReady = false;
    let pendingDelivery = null;
    const deliverWhenReady = (post) => {
      if (!pageReady) {
        pendingDelivery = post;
        return;
      }
      try { post(); } catch (error) { /* stub 容错 */ }
    };
    const deliverContextWhenReady = (context) => deliverWhenReady(() => {
      try {
        iframe.contentWindow?.postMessage(
          { source: WORKBENCH_MESSAGES.HOST_SOURCE, type: WORKBENCH_MESSAGES.CONTEXT, context },
          targetOrigin(),
        );
      } finally {
        // 上下文已交页面(页面自此刻起才有工程,导出才有物可存):导出键启用。就绪握手前不启用——
        // 那时投递挂起,点键发出的存盘请求会落在页面监听挂上之前而丢。
        exportState = "ready"; syncExportButton();
      }
    });
    /** 打开失败说明 → 页面空态(1201 U-P6-1(a) 呈现层):与上下文同一就绪握手口 */
    const deliverOpenFailedWhenReady = (message) => deliverWhenReady(() => {
      iframe.contentWindow?.postMessage(
        { source: WORKBENCH_MESSAGES.HOST_SOURCE, type: WORKBENCH_MESSAGES.OPEN_FAILED, message },
        targetOrigin(),
      );
    });

    const onMessage = (event) => {
      const message = readPageMessage(event, iframe.contentWindow);
      if (!message) return;
      if (message.type === WORKBENCH_MESSAGES.READY) {
        pageReady = true;
        if (pendingDelivery) {
          const post = pendingDelivery;
          pendingDelivery = null;
          deliverWhenReady(post);
        }
      }
      else if (message.type === WORKBENCH_MESSAGES.DIRTY) guard.setDirty(message.dirty);
      else if (message.type === WORKBENCH_MESSAGES.SAVED) {
        // 导出触发的存盘被页面即时回绝(空态没有工程,页面回 saved ok:false):立即给可读提示、
        // 撤计时器,不再等满存盘窗口才报「未响应」(1202 第六轮 C)。别的 requestId 仍走关闭守卫。
        if (message.ok !== true && pendingExportRequests.has(message.requestId)) {
          claimExportRequest(message.requestId);
          toast(`导出未开始:${message.error || "工作台没有可导出的工程"}`, "error");
          return;
        }
        guard.handleSaved(message);
      }
      else if (message.type === WORKBENCH_MESSAGES.CLOSE_REQUEST) close();
      else if (message.type === WORKBENCH_MESSAGES.SAVE) {
        // P3 存盘:工程体经文件暂存路由(≤2MiB,绝不截断)+ workbench-save 动作;
        // 回执 postMessage 回页面。打开零写入纪律不破:写只发生在宿主互斥锁段。
        // P4 导出附带:壳「导出成片」触发的存盘(save-requested 带 exportAfterSave,
        // 按 requestId 认领)在回执 ok 后接 workbench-export 动作(note=saveId)。
        const exportAfterSave = claimExportRequest(message.requestId);
        bridge.saveProject(projectId, episodeId, message.project)
          .then(async (reply) => {
            postSavedToPage(message.requestId, reply.ok, reply.message);
            if (exportAfterSave && reply.ok) await runExportAfterSave(message.requestId, reply.saveId);
          })
          .catch((error) => {
            postSavedToPage(message.requestId, false, error?.message || String(error));
          });
      }
    };
    win.addEventListener("message", onMessage);
    iframe.addEventListener("load", () => { try { iframe.focus(); } catch (error) { /* stub 容错 */ } });
    // P3 上下文管线:open 动作入队 → 轮询取本次结果(上下文或打开失败说明)→ postMessage 给页面
    // (fire-and-forget;失败说明投给页面空态 + 提示条,页面保持空态可读)
    if (projectId && episodeId) {
      void (async () => {
        try {
          // 动作入队的回包是 sidecar 的 {id,kind,duplicate}(入队回执),不是宿主结果——不读它。
          // 宿主结果经上下文暂存回:成功=上下文+openId;拒答/失败={…,openId,openFailed:{message}}
          // (U-P6-1(a):素材盘上缺失的可读拒逐条清单走这条,由页面空态承接,多行可读、含处置建议)。
          const openId = newOpenId();
          await bridge.openWorkbenchAction(projectId, episodeId, openId);
          const stash = await bridge.fetchContext(openId);
          const failed = readOpenFailed(stash);
          if (failed) {
            // 提示条只留一句指路——12px 右下条装不下逐条清单、3.6s 即逝
            deliverOpenFailedWhenReady(failed);
            toast("工作台未能打开:原因见工作台内说明", "error");
            // 没有可导出的工程:导出键保持禁用并指路(点键兜底见 requestExportSave)
            exportState = "blocked"; syncExportButton();
            return;
          }
          // P6 第四轮定谳(1201 §11):页面在 useEffect 里才挂监听,重开时结果 t+10ms 即到会
          // 落在监听之前而丢。就绪握手:页面回声 ready 后才投;结果先到则挂起待 ready。
          // (导出键在投递成功那一刻启用,见 deliverContextWhenReady)
          deliverContextWhenReady(stash);
        } catch (error) {
          // 宿主侧打开失败的其它形态(动作提交失败/取结果超时/HTTP 错):同一说明面——
          // 原因投给页面空态,提示条照报(不只靠 3.6s 即逝的条)
          const message = `工作台上下文就绪失败(${error?.message || error})`;
          deliverOpenFailedWhenReady(message);
          toast(message, "error");
          exportState = "blocked"; syncExportButton();
        }
      })();
    }

    current = { iframe, guard, onMessage, body: null, bar: null };
    let exportBar = null;
    const handle = shell.open({
      id: WORKBENCH_LAYER_ID,
      title: WORKBENCH_TITLE,
      // 1210 P5(甲-9):副题只留章代号,不带项目编号(画布内别的浮层副题同款);项目编号仍随地址参数交给页面
      sub: episodeId || "",
      content: iframe,
      maximized: true,
      flush: true,
      beforeClose: guard.beforeClose,
      onClose: () => {
        win.removeEventListener("message", onMessage);
        removeBar();
        guard.dispose();
        // 关闭=拆层并移除 iframe(显式摘下,页面随之下线)
        try { exportBar?.remove(); } catch (error) { /* stub 容错 */ }
        try { iframe.remove(); } catch (error) { /* stub 容错 */ }
        current = null;
      },
    });
    current.body = handle.body;
    // P4 导出入口:壳栏「导出成片」(先存盘再走前置清单入持久队列;头部协议注)。
    // 建出来即按本次打开的翻态定禁用与 title(上下文送达前/拒答/缺章标识=禁用)。
    try {
      exportBar = doc.createElement("div");
      exportBar.className = "ov-wb-actions";
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "ov-wb-export";
      button.textContent = WORKBENCH_EXPORT_BUTTON_LABEL;
      button.addEventListener("click", () => requestExportSave());
      exportBar.append(button);
      handle.body.append(exportBar);
      current.exportBar = exportBar;
      exportButton = button;
      syncExportButton();
    } catch (error) { /* stub 容错:导出入口摆不出来不拦承载 */ }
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

// ── 第四期 P5a:Remotion Studio 跨源承载层(画布内打开;C8/C19) ──────────────

/** Studio 层 id 与标题(独立于工作台层:跨源会话,无脏数据守卫——
 *  Studio 侧自管状态,编辑经 editingUpdated→宿主 rehydrate 同步) */
export const STUDIO_LAYER_ID = "my-remotion-studio";
export const STUDIO_TITLE = "Remotion Studio";

/** 会话地址取值面:引擎代理只发 http(s) 绝对地址,别的一律拒(不静默半开) */
function sanitizeSessionUrl(value) {
  const text = String(value ?? "").trim();
  return /^https?:\/\/\S+$/.test(text) ? text : "";
}

/**
 * 在统一壳里挂跨源 iframe 承载 Remotion Studio 会话(同壳复用;零写入)。
 * @param {{sessionUrl: string, doc?: Document, win?: Window}} input
 * @returns {boolean} true=层已开着(重复调用=只把焦点交回,不重建不重载)
 */
export function openStudioLayer(input) {
  const sessionUrl = sanitizeSessionUrl(input?.sessionUrl);
  if (!sessionUrl) return false;
  const doc = input?.doc ?? globalThis.document;
  const win = input?.win ?? globalThis.window;
  const existing = overlayState().some((layer) => layer.id === STUDIO_LAYER_ID);
  if (existing) {
    try { win.document.querySelector(`[data-my-studio="1"]`)?.focus(); } catch (error) { /* stub 容错 */ }
    return true;
  }
  ensureStyles(doc);
  const iframe = doc.createElement("iframe");
  iframe.className = "ov-embed";
  iframe.setAttribute("title", STUDIO_TITLE);
  iframe.setAttribute("src", sessionUrl);
  iframe.setAttribute("data-my-studio", "1");
  iframe.style.cssText = "display:block;flex:1 1 auto;min-height:min(60vh,520px);width:100%;border:0;margin:0;padding:0;background:#121215;";
  overlayOpen({
    id: STUDIO_LAYER_ID,
    title: STUDIO_TITLE,
    sub: sessionUrl.replace(/^https?:\/\//, "").slice(0, 60),
    content: iframe,
    maximized: true,
    flush: true,
    onClose: () => {
      // 关闭=拆层并移除 iframe(显式摘下;Studio 会话由宿主 closeSession 生命周期管理)
      try { iframe.remove(); } catch (error) { /* stub 容错 */ }
    },
  });
  try { iframe.focus(); } catch (error) { /* stub 容错 */ }
  return true;
}

/** 画布宿主注入点(第四期 P5a):ComfyCanvasStudio 经 webview.executeJavaScript 调;
 *  模块加载即挂(node --test 无 window 时跳过)。 */
function attachStudioGlobal() {
  try {
    if (typeof globalThis.window === "undefined") return;
    globalThis.window.__myWorkbenchOpenStudioLayer = (sessionUrl) => openStudioLayer({ sessionUrl });
  } catch (error) { /* 宿主故障静默:打开走 openWorkbench 原路 */ }
}
attachStudioGlobal();
