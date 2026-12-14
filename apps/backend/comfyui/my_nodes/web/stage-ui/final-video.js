// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 画布内预看成片(stage-ui/final-video,1201 第三期 R8/T4;主会话 1202 当场裁定;
 * 归档 prd R8/design §8.6「画布内铺满播放器,当前版/上一版切换」)。
 *
 * 取代旧路:节点「打开预看成片」原 postAction 过桥 → 宿主 onOpenFinalVideo → 系统
 * 外部播放器,且其数据源 status.finalPath 从未被赋值(点击恒 toast「暂无预看成片」)。
 * 现由 stage-node 把该钮改本地动作(载荷 action kind open-final-video 零改),直开本件:
 *   1. 统一壳铺满,先出「读取中」;
 *   2. 发桥动作 final-video-open(note=requestId)当触发——宿主(主进程 main-final-video)
 *      按三源并集只读解析成片版本,开独立媒体桥会话(能力 URL,Range 206),把
 *      1–2 个版本推进 sidecar 内存独立槽;
 *   3. 页面有界等待(≤10s:动作受理后 GET 一次,头 1 秒每 100 毫秒取一次,
 *      之后每秒一次;零常驻轮询)按身份+requestId 取件(取件即摘)→ 原生 <video>
 *      播放当前版,可切上一版;
 *   4. 超时/宿主失败暂存=浮层内可读失败,不静默、不摆空播放器。
 * 第四期工作台的 Remotion Player 渲染的是编辑中时间线,与「已导出成片」不重复
 * (归档 prd:139),本件不借它;可复用的只有媒体桥字节通道与统一壳。
 *
 * 形态纪律同 detail.js:统一壳挂自持 DOM(body 外挂),data-act/data-live 委托;
 * 画布→sidecar 一律 bridgeFetch(带令牌);零浏览器持久化;零 setInterval。
 */
import { esc } from "./common.js";
import { open as overlayOpen, close as overlayClose } from "./overlay.js";
import { BRIDGE_URL, bridgeFetch, postActionAwaitable } from "../bridge-action.js";

/** final-video 在统一壳里的层 id */
export const FINAL_VIDEO_LAYER_ID = "my-stage-final-video";
/** 等待宿主清单的上限(裁定 ≤10s,与 T2 的 AC 口径一致) */
export const FINAL_VIDEO_WAIT_TIMEOUT_MS = 10000;
/** 未就绪时的重试间隔 */
export const FINAL_VIDEO_RETRY_INTERVAL_MS = 1000;
/** 等待开头 FINAL_VIDEO_FAST_WINDOW_MS 毫秒内的取件间隔(快档;窗口过后回到上面的重试间隔) */
export const FINAL_VIDEO_FAST_INTERVAL_MS = 100;
/** 快档窗口:离开起点不足这个时长时,未就绪的取件间隔用 FINAL_VIDEO_FAST_INTERVAL_MS */
export const FINAL_VIDEO_FAST_WINDOW_MS = 1000;
/** 0–900 毫秒 10 次，1–10 秒 10 次；时钟回拨也不追加取件。 */
const FINAL_VIDEO_MAX_ATTEMPTS = 20;

// ── 纯函数面 ─────────────────────────────────────────────────────────────

/**
 * 版本清单 → 播放态:当前版=current 标记件(缺标记取首件),上一版=另一件;
 * 仅一版=无上一版+可读原因(切换钮置灰)。空清单/坏形状=null。
 */
export function playbackState(stash) {
  const versions = Array.isArray(stash?.versions) ? stash.versions.filter((v) => v && v.url) : [];
  if (!versions.length) return null;
  const current = versions.find((v) => v.current === true) || versions[0];
  const previous = versions.find((v) => v !== current) || null;
  return {
    current,
    previous,
    previousUnavailableReason: previous ? "" : "本章只有一个成片版本,没有上一版可切换",
  };
}

/** 字节数 → 人读量(1024 进制;负数/非数=「—」) */
export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? String(size) : size.toFixed(1)} ${units[unit]}`;
}

/** 毫秒时间戳 → 本地日期时间(缺=「—」) */
export function formatTime(mtime) {
  const value = Number(mtime);
  if (!Number.isFinite(value) || value <= 0) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function loadingHTML() {
  return `<div class="fv-state" data-live="fv-loading">正在读取本章成片清单…</div>`;
}

export function failedHTML(message) {
  return `<div class="fv-state fv-state--failed" data-live="fv-failed">${esc(message || "成片清单读取失败")}</div>`;
}

function versionTabHTML(version, key, label, showing, disabled, reason) {
  return `
      <button type="button" class="fv-tab" data-act="fv-switch" data-version="${key}" aria-pressed="${showing === version}"${disabled ? " disabled" : ""}${reason ? ` title="${esc(reason)}"` : ""}>
        <b>${label}</b>
        ${version ? `<small>${esc(version.label)} · ${esc(formatTime(version.mtime))} · ${esc(formatBytes(version.size))}</small>` : ""}
        ${disabled && reason ? `<small class="fv-tab-reason">${esc(reason)}</small>` : ""}
      </button>`;
}

/** 播放器正文:原生 video(用户自己点播,不自动播)+当前版/上一版切换钮。 */
export function playerHTML(state, active) {
  if (!state) return failedHTML("成片清单为空");
  const { current, previous, previousUnavailableReason } = state;
  const showing = active === "previous" && previous ? previous : current;
  return `
    <div class="fv-bar" data-live="fv-bar">
      ${versionTabHTML(current, "current", "当前版", showing, false, "")}
      ${versionTabHTML(previous, "previous", "上一版", showing, !previous, previousUnavailableReason)}
    </div>
    <div class="fv-stage">
      <video class="fv-video" controls preload="metadata" playsinline src="${esc(showing.url)}" data-live="fv-video"></video>
    </div>`;
}

function sidecarError(data, status) {
  if (typeof data?.error === "string") return data.error;
  if (typeof data?.error?.message === "string") return data.error.message;
  return `HTTP ${status}`;
}

function readableError(error) {
  if (error instanceof TypeError) return "无法连接桥服务(宿主未启动或网络不通)";
  const text = String(error?.message ?? error ?? "").trim();
  return text && text !== "[object Object]" ? text : "未知错误";
}

/** 取件(画布→sidecar 一律 bridgeFetch):身份+requestId 全对号才给且取件即摘;
 *  404=未就绪/不对号→null(调用方有界重试);其余非 2xx=如实抛(不当未就绪白等)。 */
export async function fetchFinalVideoStash({ projectId, episodeId, requestId }, signal) {
  const query = new URLSearchParams({ projectId, episodeId, requestId });
  const response = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/final-video?${query}`, { signal });
  if (signal?.aborted || response.status === 404) return null;
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}));
    throw new Error(sidecarError(failure, response.status));
  }
  const data = await response.json();
  if (signal?.aborted || data?.requestId !== requestId) return null; // 不对号的件不认
  return data;
}

/**
 * 有界等待宿主清单(≤ FINAL_VIDEO_WAIT_TIMEOUT_MS):动作受理后 GET 一次,
 * 头 1 秒每 100 毫秒取一次,之后每秒一次;到上限回 null;宿主失败暂存原样回
 * (由调用方回显);取件出错如实抛。
 * 这是一次性有界重试链(sleep 可注入/可取消),不是常驻轮询。
 */
export async function waitForFinalVideoStash(identity, deps = {}) {
  const timeoutMs = Number(deps.timeoutMs ?? FINAL_VIDEO_WAIT_TIMEOUT_MS);
  const intervalMs = Number(deps.intervalMs ?? FINAL_VIDEO_RETRY_INTERVAL_MS);
  const now = deps.now || Date.now;
  let sleepTimer;
  const sleep = deps.sleep || ((ms) => new Promise((resolve) => { sleepTimer = setTimeout(resolve, ms); }));
  const fetchStash = deps.fetchStash || fetchFinalVideoStash;
  const startedAt = now();
  const deadline = startedAt + timeoutMs;
  const controller = new AbortController();
  const expired = () => controller.signal.aborted || now() > deadline;
  let timer;
  // 请求、读体和睡眠共用一个期限；即使在途操作忽略取消，等待也要结束。
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
      controller.abort();
    }, timeoutMs);
  });
  try {
    for (let attempt = 1; ; attempt += 1) {
      if (expired() || deps.shouldStop?.()) return null; // 超时、浮层已关或已换一次打开
      const stash = await Promise.race([fetchStash(identity, controller.signal), timeout]);
      if (expired()) return null;
      if (stash) return stash;
      // 按「离开起点多久」选间隔:头 1 秒快档,之后慢档;剩下时间不够一个间隔就放弃
      const wait = now() - startedAt < FINAL_VIDEO_FAST_WINDOW_MS ? FINAL_VIDEO_FAST_INTERVAL_MS : intervalMs;
      if (attempt >= FINAL_VIDEO_MAX_ATTEMPTS || now() + wait > deadline) return null;
      await Promise.race([sleep(wait), timeout]);
    }
  } catch (error) {
    if (expired()) return null;
    throw error;
  } finally {
    clearTimeout(timer);
    clearTimeout(sleepTimer);
  }
}

// ── 浮层壳(统一壳;同层 id 原位更新)────────────────────────────────────────
const STYLES = `
.fv-root{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:10px;padding:14px 16px 16px;}
.fv-bar{flex:none;display:flex;flex-wrap:wrap;align-items:stretch;gap:8px;}
.fv-tab{pointer-events:auto;cursor:pointer;display:flex;flex-direction:column;align-items:flex-start;gap:1px;
  padding:6px 12px;border-radius:8px;font-family:inherit;text-align:left;
  color:rgba(226,232,242,.88);background:rgba(110,168,254,.07);border:1px solid rgba(110,168,254,.25);}
.fv-tab b{font-size:var(--my-fs-body);font-weight:600;}
.fv-tab small{font-size:var(--my-fs-minor);color:rgba(160,172,190,.8);}
.fv-tab[aria-pressed="true"]{background:rgba(110,168,254,.2);border-color:rgba(110,168,254,.6);}
.fv-tab:hover:not(:disabled){background:rgba(110,168,254,.16);}
.fv-tab:disabled{opacity:.5;cursor:not-allowed;}
.fv-tab-reason{color:#f5cd6d;}
.fv-stage{flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center;
  border-radius:10px;background:#000;border:1px solid rgba(110,168,254,.22);overflow:hidden;}
.fv-video{pointer-events:auto;display:block;max-width:100%;max-height:100%;object-fit:contain;}
.fv-state{flex:1 1 auto;display:flex;align-items:center;justify-content:center;padding:30px 16px;
  border-radius:10px;text-align:center;font-size:var(--my-fs-body);color:rgba(160,172,190,.8);
  background:rgba(255,255,255,.03);border:1px dashed rgba(110,168,254,.3);}
.fv-state--failed{color:#f2c1c6;background:rgba(224,108,117,.1);border-color:rgba(224,108,117,.45);}
`;

let root = null;
let runSeq = 0;      // 每次打开一个序号:旧一次的等待/回包一律作废
let playback = null;
let activeVersion = "current";

function ensureRoot() {
  if (typeof document === "undefined") return;
  if (document.getElementById("my-stage-final-video-styles") === null) {
    const style = document.createElement("style");
    style.id = "my-stage-final-video-styles";
    style.textContent = STYLES;
    document.head.append(style);
  }
  if (!root) {
    root = document.createElement("div");
    root.className = "fv-root";
    root.addEventListener("click", onRootClick);
  }
}

export function releasePlayerVideo(container) {
  const video = container?.querySelector('[data-live="fv-video"]');
  if (!video) return false;
  try { video.pause(); } catch { /* 暂停失败仍卸载片源 */ }
  video.removeAttribute("src");
  video.load();
  return true;
}

function mount(episodeId, html) {
  overlayOpen({
    id: FINAL_VIDEO_LAYER_ID,
    title: "预看成片",
    sub: String(episodeId || ""),
    content: root,
    maximized: true,
    flush: true,
    onClose: () => {
      runSeq += 1; // 关浮层=在途等待作废
      playback = null;
      try {
        releasePlayerVideo(root);
      } finally {
        if (root && root.remove) { try { root.remove(); } catch (error) { /* stub 容错 */ } }
        root = null;
      }
    },
  });
  root.innerHTML = html;
}

function onRootClick(event) {
  const button = event.target?.closest?.('[data-act="fv-switch"]');
  if (!button || button.disabled || !playback || !root) return;
  const key = button.getAttribute("data-version") || "current";
  const target = key === "previous" ? playback.previous : playback.current;
  if (!target || key === activeVersion) return;
  activeVersion = key;
  // 只换源+钮态(不重建层)
  const video = root.querySelector('[data-live="fv-video"]');
  if (video) {
    video.setAttribute("src", target.url);
    video.load();
  }
  for (const tab of root.querySelectorAll('[data-act="fv-switch"]')) {
    const tabTarget = tab.getAttribute("data-version") === "previous" ? playback.previous : playback.current;
    tab.setAttribute("aria-pressed", String(tabTarget === target));
  }
}

function newRequestId() {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch (error) { /* 无 crypto=回落 */ }
  return `fv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * 开预看成片(入口=stage-node「打开预看成片」本地动作;输入 {projectId, episodeId})。
 * @returns {Promise<boolean>} 无 DOM 环境=false
 */
export async function openFinalVideo(input = {}) {
  if (typeof document === "undefined") return false;
  ensureRoot();
  const projectId = String(input.projectId || "");
  const episodeId = String(input.episodeId || "");
  const run = ++runSeq;
  playback = null;
  activeVersion = "current";
  mount(episodeId, loadingHTML());
  try {
    if (!projectId || !episodeId) {
      throw new Error("此工作流未绑定来源项目与章节,请从漫影项目重新打开后再看");
    }
    // 触发:桥动作 final-video-open(note=requestId)。宿主在它的消费 tick 上处理
    // (action 的受理 ≠ 处理完),所以下面还要有界等清单。
    const requestId = newRequestId();
    await postActionAwaitable("final-video-open", requestId, projectId, episodeId);
    const stash = await waitForFinalVideoStash(
      { projectId, episodeId, requestId },
      { shouldStop: () => run !== runSeq },
    );
    if (run !== runSeq || !root) return true; // 已关闭/已换一次打开:这次的结果不落
    if (!stash) {
      mount(episodeId, failedHTML(`等待宿主返回成片清单超时(${Math.round(FINAL_VIDEO_WAIT_TIMEOUT_MS / 1000)} 秒):宿主可能未响应,请稍后重试`));
      return true;
    }
    if (stash.failed) {
      mount(episodeId, failedHTML(stash.failed.message));
      return true;
    }
    playback = playbackState(stash);
    if (!playback) {
      mount(episodeId, failedHTML("宿主返回的成片清单为空,无法播放"));
      return true;
    }
    activeVersion = "current";
    mount(episodeId, playerHTML(playback, activeVersion));
    return true;
  } catch (error) {
    if (run === runSeq && root) mount(episodeId, failedHTML(`成片清单读取失败:${readableError(error)}`));
    return true;
  }
}

/** 关预看成片浮层(测试与外部动作亦可直调;在途等待随层关闭作废) */
export function closeFinalVideo() {
  if (!root) return false;
  overlayClose(FINAL_VIDEO_LAYER_ID);
  return true;
}
