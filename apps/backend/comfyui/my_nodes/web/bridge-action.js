// 双读注入变量:新名 MY_* 优先,旧名 MANYING_* 兼容(装机旧 asar 注入期防漂)
// node --test 直跑面(workbench-loader 契约测试注入桥,bridgeFetch 不被调):
// window 在 node 里不存在,取值加 typeof 守卫;引擎页面语境恒有 window,行为不变。
export const BRIDGE_URL = ((typeof window !== "undefined" && (window.MY_BRIDGE_URL || window.MANYING_BRIDGE_URL)) || "http://127.0.0.1:17595").replace(/\/$/, "");

// 1128 二期 R4-反馈:文本类弹层走官方服务薄包装(原生警告框清零)。
// 消费走双轨运行时读 window.MyFeedback 而非 ESM 直 import:本件会被
// comfy-action-origin.test 以剥 export 的 CommonJS 面装进 vm 直跑,import
// 语句装不进(ESM 报错);运行时读全局在装载顺序上亦无要求(ui-feedback.js
// 随扩展包装载,postAction 只在用户点击时才消费)。缺席=静默降级不炸。
function myToast(message, options) {
  const fn = (typeof window !== "undefined" && window.MyFeedback)?.myToast;
  if (typeof fn === "function") {
    try { return fn(message, options); } catch (error) { return false; }
  }
  return false;
}

// 0924 令牌随机化:装机随机令牌不再以固定字面量内嵌(公开仓库=令牌公开)。
// 优先级:window 注入(旧 asar 兼容)> 引擎同源 /my_bridge/config(主路径,
// 由 engine_manager launch_env 注入的 MYSTUDIO_BRIDGE_TOKEN 下发)> 空
// (fail-closed,sidecar 侧全 403)。结果按进程缓存。
let bridgeTokenPromise = null;
let lastInjection;

function readBridgeToken() {
  return fetch("/my_bridge/config", { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : {}))
    .then((config) => typeof config?.bridgeToken === "string" ? config.bridgeToken : "")
    .catch(() => "");
}

export function bridgeToken() {
  const injected = window.MY_BRIDGE_TOKEN || window.MANYING_BRIDGE_TOKEN;
  if (!bridgeTokenPromise || injected !== lastInjection) {
    lastInjection = injected;
    bridgeTokenPromise = injected ? Promise.resolve(injected) : readBridgeToken();
  }
  return bridgeTokenPromise;
}

// 1105 根治:App 重启→sidecar 令牌轮换→页面缓存令牌陈货→侧栏恒 403。
// 作废进程级令牌缓存,下一次 bridgeToken() 现取 /my_bridge/config(引擎侧
// 已改现读文件真源,见 my_nodes/bridge/settings.py)。
export function invalidateBridgeToken() {
  bridgeTokenPromise = null;
}

// Per document only. The renderer registers a digest, never its own control token.
let readerKey = "";
let readerGeneration = 0;
let readerFallbackFor = null;
const readerWaiters = new Set();

export function prepareStoryboardReader() {
  if (!readerKey) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    readerKey = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  return readerKey;
}

export function confirmStoryboardReader() {
  if (!readerKey) return;
  readerGeneration++;
  for (const resolve of readerWaiters) resolve();
}

function waitForStoryboardReader(rejected) {
  if (readerGeneration > rejected || !window.navigator?.userAgent?.includes("MYStudioEmbed/1 myScope=workflow")) return;
  if (!readerKey && ["localhost", "127.0.0.1", "[::1]"].includes(window.location?.hostname)) return;
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      readerWaiters.delete(done);
      resolve();
    };
    // 首次登记允许 3 秒；漏掉首轮时仍可等到宿主下一个 5 秒快照。
    const timer = setTimeout(done, 5500);
    readerWaiters.add(done);
  });
}

// 统一带令牌取数口:401/403=令牌陈旧指纹 → 作废缓存 → 重取 → 重试一次。
// 同一轮请求共用刷新；晚到的拒绝不能作废已刷新的配置。旧注入只在值变化时再用。
export async function bridgeFetch(url, { allowChapterOnly = false, ...init } = {}) {
  // 队列、音频、回执和人审也读这个 URL，不能拿精简的镜列表当作完整快照。
  const chapterRead = allowChapterOnly === true && url === "http://127.0.0.1:17595/comfy/bridge/storyboards" &&
    (init.method ?? "GET").toUpperCase() === "GET";
  const doFetch = async (pending, scoped) => {
    const headers = new Headers(init.headers || {});
    if (scoped && !headers.has("Authorization")) {
      headers.delete("X-Manying-Image-Token");
      headers.set("Authorization", "Storyboard " + readerKey);
      return fetch(url, { ...init, headers, redirect: "error", cache: "no-store" });
    }
    headers.set("X-Manying-Image-Token", await pending);
    return fetch(url, { ...init, headers });
  };
  const initial = bridgeToken();
  const used = chapterRead && initial === readerFallbackFor ? readerGeneration : 0;
  let response = await doFetch(initial, used);
  if (response.status === 401 || response.status === 403) {
    if (initial === bridgeTokenPromise) bridgeTokenPromise = readBridgeToken();
    if (chapterRead) await waitForStoryboardReader(used);
    const fresh = bridgeToken();
    const scoped = chapterRead && readerGeneration > used;
    response = await doFetch(fresh, scoped);
    if (scoped && response.status === 200) readerFallbackFor = fresh;
  }
  return response;
}

// ── 1128 二期 R4-反馈(design §9.2.4 第 3 条):动作反馈进画布 ──────────
// postAction 增第 6 参 originNode(可空;与 button 至少其一非空)。成功响应
// 后置 node.__myActionNote={state:"submitted",kind,at} 并经 stage-node 挂的
// 渲染钩子即时更新头区 .ms-action-note 行;失败置红字态。DOM 行渲染/重放归
// stage-node(桥件不碰节点 DOM 结构,经 window.__myActionNoteRender 解耦)。

/** 由按钮反查宿主节点(refreshBodyScroll 同款查找法:button→el→node 兜底) */
function resolveOriginNode(button) {
  if (!button) return null;
  if (button.__myOriginNode) return button.__myOriginNode;
  for (const node of (window.app?.canvas?.graph?._nodes || [])) {
    if (node?.__myDomBody?.el?.contains?.(button)) return node;
  }
  return null;
}

/** 动作中文名(气泡文案):按钮 label > title > 节点载荷标签 > kind */
function actionLabel(button, originNode, kind) {
  const fromButton = String(button?.dataset?.label || button?.title || "").replace(" ⭐", "").trim();
  if (fromButton) return fromButton;
  const actions = originNode?.properties?.myStage?.actions
    || originNode?.properties?.manyingStage?.actions || [];
  const hit = actions.find((action) => action && action.kind === kind);
  return hit?.label || String(kind || "");
}

function setActionNote(node, note) {
  if (!node) return;
  node.__myActionNote = note;
  try { window.__myActionNoteRender?.(node); } catch (error) { /* 渲染钩子故障不挡提交 */ }
}

/** 第四期 P3:可等待提交(工作台存盘用)——与 postAction 同通道同鉴权,但把
 *  成功/失败交回调用方 await;既有 postAction 行为不变(本函数是新增面)。 */
export async function postActionAwaitable(kind, note, originProjectId, originEpisodeId) {
  if (typeof originProjectId !== "string" || !originProjectId.trim()
    || typeof originEpisodeId !== "string" || !originEpisodeId.trim()) {
    throw new Error("此工作流未绑定来源项目与章节，请从漫影项目重新打开后再执行");
  }
  const response = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/actions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, ...(note ? { note } : {}), originProjectId, originEpisodeId }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json().catch(() => ({}));
}

export function postAction(kind, note, button, originProjectId, originEpisodeId, originNode) {
  if (typeof originProjectId !== "string" || !originProjectId.trim()
    || typeof originEpisodeId !== "string" || !originEpisodeId.trim()) {
    myToast("此工作流未绑定来源项目与章节，请从漫影项目重新打开后再执行", { kind: "warning" });
    return;
  }
  const node = originNode || resolveOriginNode(button) || null;
  if (button) {
    button.classList.remove("ms-btn--flash");
    void button.offsetWidth;
    button.classList.add("ms-btn--flash");
  }
  const label = actionLabel(button, node, kind);
  bridgeFetch(`${BRIDGE_URL}/comfy/bridge/actions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, ...(note ? { note } : {}), originProjectId, originEpisodeId }),
  }).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json().catch(() => ({}));
  }).then(() => {
    // 成功响应({id,kind,duplicate}):头区「已提交 HH:MM:SS」+画布内 info 气泡;
    // 「进行中」不在此行——由既有 5 秒保鲜状态行 running statusText 承担
    setActionNote(node, { state: "submitted", kind, at: Date.now() });
    myToast(`已提交·${label}`, { kind: "info", autoHide: true, durationMs: 5000 }); // 1210 P2(甲-3):全扩展只有这一句带自动消失开关(5 秒);官方 toast 不传 duration 不自动消失
  }).catch((error) => {
    setActionNote(node, { state: "failed", kind, at: Date.now(), message: error?.message || String(error) });
    myToast(`制作动作提交失败(${error?.message || error})，请检查宿主状态；确认动作未在执行后再重试`, { kind: "error" });
  });
}
