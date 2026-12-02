// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 画布内对比浮层(stage-ui/compare,1201 第三期 T2;R6/U-P7①)。
 *
 * 取代详情浮层原「对比两帧/对比上一版」两个桥动作(compare-frames/compare-video
 * → 宿主开 App 窗口):现由详情浮层本地直开本件,在画布内完成(AC-T2-6)。
 *
 * 数据面(U-P7①:浮层内嵌只吃 URL,零新增引擎写入、不动在役图、不动 temp):
 * 配对所需 URL 全部来自 /my_daoyan/shot_detail 的只读字段——
 *   两帧   =keyframeUrls[0] 与 [1](关键帧前两帧)
 *   上一版 =videoUrl(当前版)与 videoVersions 里最新一条非当前版
 * (口径照 App 面 shot-compare-dialogs 的配对逻辑)。缺数据=可读说明面,不静默空框。
 *
 * 对比形态=DOM 版(不 import 引擎节点对比件本体 MyImageABCompare/MyVideoABCompare
 * ——那两件靠引擎图节点执行 ui.abCompare 驱动,按镜对比要先造图/造 A-B 引用
 * 落 temp=新增引擎写入面,F4):图片=叠图滑帘(clip-path,拖杆控制);视频=双
 * video 并排+「同步播放」(以当前版时间线为准对齐)。用户点了才播,不自动播。
 *
 * 形态纪律同 detail.js:统一壳挂自持 DOM(body 外挂),data-act/data-live 委托;
 * 零浏览器持久化(对比位置不落盘);零定时器。
 */
import { esc } from "./common.js";
import { open as overlayOpen, close as overlayClose } from "./overlay.js";

/** compare 在统一壳里的层 id */
export const COMPARE_LAYER_ID = "my-stage-compare";

const TITLES = { frames: "对比两帧", video: "对比上一版" };

const STYLES = `
/* 层内容宿主:走统一壳零内边距层,本件自持纵向弹性(对比区撑满铺满浮层) */
.cp-root{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;padding:14px 16px 16px;}
.cp-stage{flex:1 1 auto;min-height:0;position:relative;display:flex;align-items:center;justify-content:center;}
.cp-stage--image{overflow:hidden;border-radius:10px;background:rgba(0,0,0,.4);border:1px solid rgba(110,168,254,.22);}
.cp-stage--image img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block;
  pointer-events:none;user-select:none;-webkit-user-drag:none;}
.cp-tag{position:absolute;bottom:8px;padding:1px 8px;border-radius:999px;font-size:var(--my-fs-minor);
  font-weight:600;background:rgba(10,16,28,.84);border:1px solid rgba(255,255,255,.14);pointer-events:none;}
.cp-tag--a{left:10px;color:#9ec5fe;}
.cp-tag--b{right:10px;color:#f5cd6d;}
.cp-slider{position:absolute;top:0;bottom:0;left:0;width:100%;margin:0;cursor:ew-resize;
  pointer-events:auto;display:block;}
.cp-slider input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:ew-resize;}
.cp-handle{position:absolute;top:0;bottom:0;left:var(--cp-x,50%);width:2px;margin-left:-1px;
  background:#9ec5fe;box-shadow:0 0 8px rgba(110,168,254,.8);pointer-events:none;}
.cp-handle::after{content:"⇔";position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);
  width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;
  font-size:var(--my-fs-secondary);color:#0b0f16;background:#9ec5fe;}
.cp-stage--video{gap:12px;align-items:stretch;}
.cp-cell{flex:1 1 0;min-width:0;min-height:0;margin:0;display:flex;flex-direction:column;gap:6px;}
.cp-cell video{flex:1 1 auto;min-height:0;width:100%;object-fit:contain;border-radius:10px;
  background:rgba(0,0,0,.4);border:1px solid rgba(110,168,254,.22);pointer-events:auto;}
.cp-cell figcaption{flex:none;text-align:center;font-size:var(--my-fs-secondary);color:rgba(226,232,242,.85);}
.cp-bar{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-top:10px;}
.cp-btn{pointer-events:auto;cursor:pointer;font-weight:600;font-size:var(--my-fs-secondary);font-family:inherit;
  height:28px;padding:0 14px;border-radius:8px;color:#9ec5fe;
  background:rgba(110,168,254,.13);border:1px solid rgba(110,168,254,.4);}
.cp-btn:hover{background:rgba(110,168,254,.22);}
.cp-hint{font-size:var(--my-fs-secondary);color:rgba(160,172,190,.8);}
.cp-unavailable{flex:1 1 auto;display:flex;align-items:center;justify-content:center;padding:30px 16px;
  border-radius:10px;text-align:center;font-size:var(--my-fs-body);color:rgba(160,172,190,.8);
  background:rgba(255,255,255,.03);border:1px dashed rgba(110,168,254,.3);}
`;

function ensureStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("my-stage-compare-styles")) return;
  const style = document.createElement("style");
  style.id = "my-stage-compare-styles";
  style.textContent = STYLES;
  document.head.append(style);
}

/**
 * 对比配对(纯函数):mode=frames(关键帧前两帧)|video(当前版+最新非当前版)。
 * @returns {{ok:true,mode:string,a:{label,url},b:{label,url}}|{ok:false,reason:string}}
 */
export function resolveComparePair(mode, shot) {
  const source = shot && typeof shot === "object" ? shot : {};
  if (mode === "frames") {
    const frames = (Array.isArray(source.keyframeUrls) ? source.keyframeUrls : [])
      .filter((url) => typeof url === "string" && url);
    if (frames.length < 2) {
      return { ok: false, reason: frames.length === 1
        ? "本镜只有 1 帧关键帧,没有可对比的第二帧(抽帧回灌后再比)"
        : "本镜暂无关键帧,无法对比两帧" };
    }
    return { ok: true, mode, a: { label: "第 1 帧", url: frames[0] }, b: { label: "第 2 帧", url: frames[1] } };
  }
  if (mode === "video") {
    const current = typeof source.videoUrl === "string" ? source.videoUrl : "";
    if (!current) return { ok: false, reason: "本镜当前没有视频,无法对比上一版(先出片)" };
    // 最新一条非当前版:createdAt 降序(缺 createdAt 排尾);与 App 面配对同口径
    const previous = (Array.isArray(source.videoVersions) ? source.videoVersions : [])
      .filter((item) => item && typeof item === "object" && item.current !== true
        && typeof item.url === "string" && item.url)
      .map((item) => ({ url: item.url, createdAt: Number(item.createdAt) || 0 }))
      .sort((x, y) => y.createdAt - x.createdAt)[0];
    if (!previous) return { ok: false, reason: "本镜只有当前版视频,没有上一版可比" };
    return { ok: true, mode, a: { label: "当前版", url: current }, b: { label: "上一版", url: previous.url } };
  }
  return { ok: false, reason: "未知的对比模式" };
}

/** 滑帘裁切值(clip-path 属性值,不带属性名——赋 style.clipPath 用)。惯例:分界线
 *  左侧=A(底图,第 1 帧/当前版),右侧=B(叠图,第 2 帧/上一版)——叠图裁掉左侧
 *  ratio 比例只露右侧,与底部左右角标、把手位置一致。ratio 钳 0..1,非数=居中。
 *  (自检实测两处:带属性名的整条声明赋 style.clipPath 是非法值会被浏览器丢弃;
 *  叠图露左则左右画面与角标相反。) */
export function clipStyle(ratio) {
  const parsed = Number(ratio);
  const value = Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0.5;
  return `inset(0 0 0 ${(value * 100).toFixed(1)}%)`;
}

/** 对比正文 HTML(纯函数;不可用=可读说明面) */
export function compareHTML(pair, options = {}) {
  if (!pair || pair.ok !== true) {
    return `<div class="cp-unavailable">${esc(pair?.reason || "暂无可对比的内容")}</div>`;
  }
  const { a, b } = pair;
  if (pair.mode === "video") {
    return `
    <div class="cp-stage cp-stage--video">
      <figure class="cp-cell"><video data-live="cp-video-a" src="${esc(a.url)}" controls preload="metadata" playsinline></video><figcaption>${esc(a.label)}</figcaption></figure>
      <figure class="cp-cell"><video data-live="cp-video-b" src="${esc(b.url)}" controls preload="metadata" playsinline></video><figcaption>${esc(b.label)}</figcaption></figure>
    </div>
    <div class="cp-bar">
      <button type="button" class="cp-btn" data-act="cp-sync" title="两版同步播放/暂停(以当前版时间线为准)">⏯ 同步播放</button>
      <span class="cp-hint">两版各自可拖动;点「同步播放」先把上一版对齐到当前版进度再一起播</span>
    </div>`;
  }
  return `
    <div class="cp-stage cp-stage--image">
      <img class="cp-a" src="${esc(a.url)}" alt="${esc(a.label)}">
      <img class="cp-b" data-live="cp-b" src="${esc(b.url)}" alt="${esc(b.label)}" style="clip-path:${clipStyle(0.5)}">
      <span class="cp-tag cp-tag--a">${esc(a.label)}</span>
      <span class="cp-tag cp-tag--b">${esc(b.label)}</span>
      <label class="cp-slider" title="拖动对比"><span class="cp-handle" aria-hidden="true"></span><input type="range" data-live="cp-ratio" min="0" max="100" step="1" value="50" aria-label="对比位置"></label>
    </div>`;
}

// ── 浮层壳(统一壳;同 id 原位更新;Esc/✕/遮罩关闭归壳)────────────────────
let root = null;

function onRootInput(event) {
  const slider = event.target?.closest?.('[data-live="cp-ratio"]');
  if (!slider || !root) return;
  // 滑帘只改裁切(不重建层、不换 src);把手位置随拖杆
  const layered = root.querySelector('[data-live="cp-b"]');
  if (layered) layered.style.clipPath = clipStyle(Number(slider.value) / 100);
  const sliderBox = root.querySelector(".cp-slider");
  if (sliderBox) sliderBox.style.setProperty("--cp-x", `${slider.value}%`);
}

function onRootClick(event) {
  const button = event.target?.closest?.('[data-act="cp-sync"]');
  if (!button || !root) return;
  const current = root.querySelector('[data-live="cp-video-a"]');
  const previous = root.querySelector('[data-live="cp-video-b"]');
  if (!current || !previous) return;
  const willPlay = current.paused;
  try { previous.currentTime = current.currentTime; } catch (error) { /* 元数据未就绪=忽略对齐 */ }
  if (willPlay) {
    void current.play?.().catch(() => undefined);
    void previous.play?.().catch(() => undefined);
  } else {
    current.pause?.();
    previous.pause?.();
  }
}

/**
 * 开对比浮层(入口=详情浮层「对比两帧/对比上一版」;输入 {mode,shot,sub})。
 * @returns {boolean} 无 DOM 环境=false 不浮层
 */
export function openCompare(input = {}) {
  if (typeof document === "undefined") return false;
  const mode = input.mode === "video" ? "video" : "frames";
  const pair = resolveComparePair(mode, input.shot);
  ensureStyles();
  if (!root) {
    root = document.createElement("div");
    root.className = "cp-root";
    root.addEventListener("input", onRootInput);
    root.addEventListener("click", onRootClick);
  }
  overlayOpen({
    id: COMPARE_LAYER_ID,
    title: `单镜对比 · ${TITLES[mode]}`,
    sub: String(input.sub || ""),
    content: root,
    maximized: true,
    flush: true,
    onClose: () => {
      if (root && root.remove) { try { root.remove(); } catch (error) { /* stub 容错 */ } }
      root = null;
    },
  });
  root.innerHTML = compareHTML(pair, { mode });
  return true;
}

/** 关对比浮层(测试与外部动作亦可直调) */
export function closeCompare() {
  if (!root) return false;
  overlayClose(COMPARE_LAYER_ID); // 壳拆层(onClose 兜底清 root)
  return true;
}
