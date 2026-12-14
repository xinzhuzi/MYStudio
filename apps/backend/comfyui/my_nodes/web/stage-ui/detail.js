// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 环节详情浮层(stage-ui/detail,1115 详情入 ComfyUI:derived-asset-detail)。
 *
 * 形态纪律(先例=daoyan/picker.js:118-148 + daoyan/video.js:26-72):
 * 全屏遮罩+自持 DOM 挂 document.body+data-act 委托——不进环节节点重渲环
 * (live.js 纪律),不 portal 进 LiteGraph canvas DOM,禁 Radix;规避 1007
 * LegacyWidget 懒 materialize 刻碑(my-qi21-prompt-preview.js 反例:JS 自建
 * customtext/addDOMWidget 渲染不可靠,显示只走 body 外挂或自定义 type)。
 * 视频回看复用 window.DaoyanVideo(IIFE 全局件,零改 import);富文本复用
 * common.js renderMarkdown(markdown-it vendor 内嵌)。
 *
 * 四模式(resolveDetailRequest 单源分派):
 *   chapterShots 整章镜 id 清单(分镜表/分镜面板「详情」默认,点行下钻;
 *               旧行缺 id 时=行号对齐兜底入口,行数不符示换代警示禁错开镜)
 *   shot        单镜 16 列全量+台词+分镜图+单镜视频(数据走 /my_daoyan/
 *               shot_detail 引擎直读路由,零回 App 往返)
 *   asset       衍生资产卡详情(载荷直渲:cover 大图+prompt+state+父子血缘;
 *               不走新路由——引擎不复刻 asset-file:// 解析,防漂移)
 *   workbench   轨道概览+finalExport 徽章/逐镜队列(载荷直渲:数据已在
 *               workbench/remotionProduction 注入块,不走 shot_detail)
 *   chapterTable 1201 第三期 T1(R5):整章铺满真表(分镜表「详情」)——16 列一次取
 *               (/my_daoyan/shot_table 引擎直读)、全列横滚+首列冻结+表头排序;
 *               点行=左表右详情(右栏原位填充,下钻过 resolveDetailRequest 单源);
 *               取数失败降级=清单模式+可读提示,不静默空表
 * 真文档型(script/scriptPlan「全文」)不进本浮层——仍走宿主 NodeDocViewer。
 */
import { esc, renderMarkdown, inputImg, badge } from "./common.js";
// 1128 二期 R4:浮层壳迁统一壳 overlay.js(方案 B;探针②官方 showDialog
// 不承载手工 DOM)。detail 四模式默认铺满(保 AC7/R3 成果);内容段样式
// 留本件并按 §9.1.3 升档;关闭三途径/Esc 栈顶语义归壳。
import { open as overlayOpen, close as overlayClose } from "./overlay.js";
// 1201 第三期 T2(R6):新增写面(人审暂存 POST/快照读取/可等待动作)统一走
// bridge-action.js(P0:令牌双读 401/403 作废重取;存量 bridgePost 是 1128 既有例外,
// 留给老动作面不动)。本件顶层只读 window 的守卫已齐,node --test 直跑可 import
// (workbench-loader 同款先例)。
import { BRIDGE_URL, bridgeFetch, postActionAwaitable } from "../bridge-action.js";
// 1201 第三期 T2(U-P7①):对比两帧/上一版改画布内浮层本地直开(不再过桥)
import { openCompare } from "./compare.js";

/** detail 在统一壳里的层 id(下钻/返回原位更新复用同层) */
const DETAIL_LAYER_ID = "my-stage-detail";

/** view-doc 五型(「详情」标签型)→浮层;与 stage-node DOC_VIEW_LABELS 同源 */
const DETAIL_VIEW_KINDS = new Set([
  "assets", "storyboard", "storyboardTable",
  "remotionProduction", "workbench",
]);

/** 长文列走 markdown 渲染(分镜描述是 md 风格源);其余列纯转义 */
const MD_COLUMNS = new Set(["画面描述", "视频描述"]);

/**
 * 详情请求分派(纯函数,machine-test 面):
 * @param {object} input {kind, act?, shotId?, idx?, assetName?,
 *   projectId, chapter, payload, rowCount?}
 * @returns {object|null} {mode, ...ctx};null=不进浮层(script/scriptPlan 等)
 */
export function resolveDetailRequest(input) {
  const kind = String(input?.kind || "");
  const ctx = {
    projectId: String(input?.projectId || ""),
    chapter: String(input?.chapter || ""),
    payload: input?.payload || null,
  };
  if (input?.act === "shot-detail") {
    if (input.shotId) return { mode: "shot", shotId: String(input.shotId), fromList: true, ...ctx };
    // 旧行缺 id(D0 前载荷):清单+行号对齐兜底;对齐失败=换代警示
    return {
      mode: "chapterShots", needAlign: true,
      alignIndex: Number(input?.idx) || 0,
      rowCount: Number(input?.rowCount) || 0, ...ctx,
    };
  }
  if (input?.act === "asset-detail") {
    return { mode: "asset", assetName: input.assetName || null, ...ctx };
  }
  if (kind === "storyboardTable") {
    // 1201 第三期 T1(U-P1①/U-P2②):分镜表「详情」=整章铺满真表
    return { mode: "chapterTable", ...ctx };
  }
  if (kind === "storyboard") return { mode: "chapterShots", ...ctx };
  if (kind === "assets") {
    return { mode: "asset", assetName: null, ...ctx };
  }
  if (kind === "workbench" || kind === "remotionProduction") {
    return { mode: "workbench", ...ctx };
  }
  return null;
}

/**
 * 旧行行号对齐(纯函数):清单行数===表行数才放行(跨源一致性,禁行号直取
 * 错开镜);不符=null→上层示「表/分片换代不一致,请重开工作流」。
 */
export function alignShotId(list, rowCount, idx) {
  const shots = Array.isArray(list?.shots) ? list.shots : [];
  if (!shots.length || shots.length !== Number(rowCount)) return null;
  const hit = shots.find((s) => Number(s.index) === Number(idx));
  return hit?.id ? String(hit.id) : null;
}

// ── 纯 HTML 构建(机器断言面:关键字段/属性必须在案) ──────────────────

export function chapterListHTML(data, options = {}) {
  const shots = Array.isArray(data?.shots) ? data.shots : [];
  const rows = shots.map((s) => `
    <div class="dt-row${s.imageReady ? "" : " dt-row--wait"}"
         data-act="shot-detail" data-shot-id="${esc(s.id)}">
      <span class="dt-idx">#${String(s.index).padStart(2, "0")}</span>
      <span class="dt-main">${esc(s.title || `分镜 ${s.index}`)}
        <small>「${esc(s.lines || "—")}」</small></span>
      <span class="dt-meta">${esc(s.duration ?? "—")}s · ${esc(s.state || "—")}</span>
    </div>`).join("");
  const warn = options.mismatch
    ? `<div class="dt-warn">表/分片换代不一致，请重开工作流（本清单按最新分片渲染，点击行按镜 id 直达）</div>` : "";
  return `${warn}<div class="dt-list" data-live="detail-list">${rows}</div>`;
}

/** 人审态三值→条态(1201 第三期 T2):true=已通过/false=待审/null|undefined=未知
 *  (快照未取到、宿主当前章≠本浮层章、镜不在快照——如实「未知」,不冒充待审)。 */
function reviewStateOf(humanApproved) {
  if (humanApproved === true) return "approved";
  if (humanApproved === false) return "pending";
  return "unknown";
}
const REVIEW_STATE_TEXT = { approved: "已通过", pending: "待审", unknown: "未知" };

/** 人审条两钮可用性(纯函数;UI 启用规则——业务不变式「通过须勾选/驳回须填原因」
 *  仍在写入口 reviewStoryboardImage 把关,画布侧只透传不重复实现):
 *  通过=勾选「具名角色各只出现一次」才可用;驳回=原因非空(去空白)才可用;提交中皆禁。 */
export function reviewButtonsState({ single, reason, busy }) {
  if (busy) return { approve: false, reject: false };
  return { approve: single === true, reject: Boolean(String(reason ?? "").trim()) };
}

/** 人审条(1201 第三期 T2/R6):状态位数据=宿主 5s 快照 humanApproved(浮层自拉,
 *  F10);通过/驳回只由用户本人点击触发(1126 令),全链无自动写面。 */
function reviewBarHTML(humanApproved) {
  const state = reviewStateOf(humanApproved);
  return `
      <div class="dt-review" data-live="review-bar" data-state="${state}" data-busy="false">
        <span class="dt-review-state"><i class="dt-review-dot"></i>图片人审:<b data-live="review-state-text">${REVIEW_STATE_TEXT[state]}</b></span>
        <label class="dt-review-check"><input type="checkbox" data-live="review-single">具名角色各只出现一次</label>
        <input class="dt-review-reason" type="text" data-live="review-reason" maxlength="200"
          placeholder="驳回原因(驳回必填)" aria-label="驳回原因">
        <button type="button" class="dt-btn dt-btn--review dt-btn--ok" data-act="storyboard-review" data-status="approved"
          disabled title="通过人审(须先勾选「具名角色各只出现一次」)">通过</button>
        <button type="button" class="dt-btn dt-btn--review dt-btn--fail" data-act="storyboard-review" data-status="rejected"
          disabled title="驳回(须填写原因)">驳回</button>
        <div class="dt-act-status" data-live="review-status"></div>
      </div>`;
}

// ── 1210 第五期第二段(WP-5):单镜详情音频区(对照表 B01–B07;纯 HTML 面)──────────

/** 音频区认的五项 → 渲染用的态(纯函数)。audio 缺席或不是对象=未知态(快照没取到、宿主当前章≠本浮层章、
 *  镜不在快照、读失败——宁可不显示动作,不显示错的状态)。配音、音效两个绑定位三值:真/假/未知。 */
function audioStateOf(audio) {
  const source = audio && typeof audio === "object" ? audio : null;
  const tri = (value) => (value === true ? true : value === false ? false : null);
  const action = source?.queueAction;
  return {
    known: source !== null,
    manifestReady: source?.manifestReady === true,
    busy: source?.busy === true,
    voiceBound: tri(source?.voiceBound),
    sfxBound: tri(source?.sfxBound),
    queueAction: action === "retry" || action === "cancel" ? action : "",
  };
}

/** 音频区根里面的内容(状态字、四枚键、提示行)。local=画布本地态 { busyKey, notice, noticeError }
 *  (在途的那一枚键置「处理中…」、提示句);导出的 audioRowHTML 不带它。动作键只在已知态、且镜有 id
 *  时出(桥 note 按镜 id 编码;缺 id 无从编码=零动作面,与动作行同一条不变量)。可用条件照旧页:
 *  「导入音效」「生成音效」看 manifestReady 与 busy,「重试分镜」「取消分镜」只看 busy、出不出看 queueAction。 */
function audioRowInner(shot, audio, local) {
  const state = audioStateOf(audio);
  const busyKey = String(local?.busyKey || "");
  const notice = String(local?.notice || "");
  const voice = state.voiceBound === true ? "已绑定" : state.voiceBound === false ? "缺失" : "未知";
  const sfx = state.sfxBound === true ? "已绑定" : state.sfxBound === false ? "未添加" : "未知";
  const locked = !state.manifestReady || state.busy;
  const keys = !state.known || !shot?.id ? "" : `
          <button type="button" class="dt-btn dt-btn--act" data-audio-act="sfx-import"${locked || busyKey === "sfx-import" ? " disabled" : ""}>${busyKey === "sfx-import" ? "处理中…" : "导入音效"}</button>
          <button type="button" class="dt-btn dt-btn--act" data-audio-act="sfx-generate"${locked || busyKey === "sfx-generate" ? " disabled" : ""}>${busyKey === "sfx-generate" ? "处理中…" : "生成音效"}</button>
          ${state.queueAction === "retry" ? `<button type="button" class="dt-btn dt-btn--act" data-audio-act="queue-retry"${state.busy || busyKey === "queue-retry" ? " disabled" : ""}>${busyKey === "queue-retry" ? "处理中…" : "重试分镜"}</button>` : ""}
          ${state.queueAction === "cancel" ? `<button type="button" class="dt-btn dt-btn--act" data-audio-act="queue-cancel"${state.busy || busyKey === "queue-cancel" ? " disabled" : ""}>${busyKey === "queue-cancel" ? "处理中…" : "取消分镜"}</button>` : ""}`;
  return `
        <div class="dt-audio-row">
          <span class="dt-audio-state">旁白配音 <b data-audio-ui="voice-state">${voice}</b> · 音效 <b data-audio-ui="sfx-state">${sfx}</b></span>${keys}
        </div>
        <div class="dt-audio-notice${local?.noticeError === true ? " dt-audio-notice--error" : ""}" data-live="audio-notice">${esc(notice)}</div>`;
}

/** 音频区根里面那一段(纯函数;开浮层后 refreshAudioRow 把它换进根里,根节点不换)。不给 audio=
 *  未知态:只出两个状态字,四枚动作键都不出。 */
export function audioRowHTML(shot, audio) {
  return audioRowInner(shot, audio, null);
}

/**
 * 单镜详情正文。1201 第三期 T2(R6):左图右信息——图列占满可用高度保持原画幅
 * (contain),信息列(列值/台词/徽章/动作面/人审条)自己滚;无图镜=单栏。
 * 图源=分镜图(图片镜 mediaRef;视频镜=关键帧首图,亦是视频镜的审核所见)。
 * @param {object} options {humanApproved:boolean|null} 人审态(缺=未知);
 *   {audio:{manifestReady,busy,voiceBound,sfxBound,queueAction}|null} 音频区初值(缺=未知态;
 *   实际开浮层时初值一律未知,由 refreshAudioRow 事后自拉快照重画,见下文)
 */
export function shotHTML(shot, options = {}) {
  const columns = Array.isArray(shot?.columns) ? shot.columns : [];
  const rows = columns.map(([label, value]) => `
    <div class="dt-col"><dt>${esc(label)}</dt><dd>${
      MD_COLUMNS.has(label) && value ? renderMarkdown(String(value))
        : esc(value ?? "—")}</dd></div>`).join("");
  const sourceImage = String(shot?.imageUrl || "")
    || (Array.isArray(shot?.keyframeUrls) ? String(shot.keyframeUrls[0] || "") : "");
  const image = sourceImage
    ? `<div class="dt-shot-media"><img class="dt-shot-img" src="${esc(sourceImage)}" alt="分镜图"
         onerror="this.style.display='none'"></div>` : "";
  // 人审条只对「有分镜图且有镜 id」的镜出(写入口按镜 id 落库;无 id 无从编码)
  const review = sourceImage && shot?.id ? reviewBarHTML(options.humanApproved ?? null) : "";
  const video = shot?.videoUrl
    ? `<button type="button" class="dt-btn" data-act="shot-video"
         data-url="${esc(shot.videoUrl)}" data-title="${esc(shot.id || "")}">▶ 单镜视频</button>` : "";
  const badges = [
    shot?.state ? badge(shot.state === "ready" ? "ok" : "wait", esc(shot.state)) : "",
    Number(shot?.revision) > 1 ? badge("rev", `v${shot.revision}`) : "",
    shot?.stale ? badge("fail", "stale") : "",
  ].filter(Boolean).join("");
  // 1120 分镜面板退役迁引擎:单镜动作面(面板单镜卡出口全量收编为桥动作;
  // note 编码:open-shot-image=shotId;keyframe-extract=shotId|single|<ts>/
  // shotId|uniform|<count>;compare-*=shotId;set-audio-mix=shotId|value)
  const shotId = esc(shot?.id || "");
  // 1206:本镜 H3 的启用位=引擎专门给的 h3EntryReady(主素材是图片才算——宿主开单镜
  // H3 那一关只认图片);imageReady 不分图片/视频、整章镜清单行另在用,不再拿它当
  // 这枚钮的启用条件;旧引擎没带这个字段时回落到 imageReady
  const h3EntryReady = shot?.h3EntryReady ?? shot?.imageReady;
  const actBtn = (kind, label, note, title, disabled = false) => `
      <button type="button" class="dt-btn dt-btn--act" data-act="bridge-action"
        data-kind="${esc(kind)}" data-note="${esc(note)}"${title ? ` title="${esc(title)}"` : ""}${disabled ? " disabled" : ""}>${esc(label)}</button>`;
  // 1201 第三期 T2(U-P7①):对比两钮=本地动作,直开画布内对比浮层(不再发
  // compare-frames/compare-video 桥动作、不弹 App 窗口);有无对比面由浮层如实说明
  const localBtn = (mode, label, title) => `
      <button type="button" class="dt-btn dt-btn--act" data-act="compare-local" data-mode="${esc(mode)}"
        title="${esc(title)}">${esc(label)}</button>`;
  const actions = shot?.id ? `
    <div class="dt-act-row">
      ${actBtn("open-shot-image", "进入图工作流", shotId, "打开本镜图片工作流(编辑/生成)")}
      ${actBtn("open-shot-video", "本镜 H3 视频", shotId, h3EntryReady ? "打开该镜的漫影 H3 视频制作工作流" : "先生成画面", !h3EntryReady)}
      ${actBtn("generate-shot-image", "重出本镜", shotId, "重出本镜画面(当前画面入库为历史版本)")}
      ${shot?.videoUrl ? actBtn("keyframe-extract", "存为关键帧", `${shotId}|single|0`, "当前画面存为本镜关键帧") : ""}
      ${shot?.videoUrl ? actBtn("keyframe-extract", "自动抽帧", `${shotId}|uniform|3`, "均匀抽 3 帧回灌关键帧") : ""}
      ${localBtn("frames", "对比两帧", "在画布内滑帘对比本镜第 1、2 帧关键帧")}
      ${localBtn("video", "对比上一版", "在画布内并排对比当前版与上一版")}
      ${shot?.videoUrl ? `
      <label class="dt-mix"><span>混音</span>
        <select class="dt-select" data-act="audio-mix" data-shot-id="${shotId}">
          <option value="h3-baked"${shot?.audioMix === "h3-baked" ? " selected" : ""}>用片内声</option>
          <option value="tts-stack"${(shot?.audioMix ?? "tts-stack") === "tts-stack" ? " selected" : ""}>配音主导</option>
          <option value="mixed"${shot?.audioMix === "mixed" ? " selected" : ""}>双层混音</option>
        </select></label>` : ""}
    </div>` : "";
  // 1210 第五期第二段(WP-5):音频区根(在场标记,页面轮询的探针认它;初值未知,开浮层后由
  // refreshAudioRow 自拉重画根里的内容)。缺 id 的镜(换代兜底)查不到也写不了=不出,同动作行的规矩。
  // 位置(1214 首屏可达):人审条之后、信息列之前——信息列很长,排在它后面=一打开看不到音频区;
  // 动作行吸底、仍须是信息列最后一个直接子元素(见 .dt-act-row 注;1210 主会话裁定)
  const audioKnown = audioStateOf(options.audio ?? null).known;
  const audio = shot?.id || audioKnown ? `<div class="dt-audio" data-live="shot-audio" data-state="${
    audioKnown ? "known" : "unknown"}">${audioRowHTML(shot, options.audio ?? null)}</div>` : "";
  return `
    <div class="dt-shot${image ? " dt-shot--media" : ""}" data-live="shot-view" data-shot-id="${esc(shot?.id || "")}">
      ${image}
      <div class="dt-shot-info">
        <div class="dt-shot-head"><b>#${String(columns.find(([l]) => l === "镜号")?.[1] ?? "").padStart(2, "0")}</b>
          <code>${esc(shot?.id || "")}</code>${badges ? `<span class="dt-badges">${badges}</span>` : ""}</div>
        ${review}
        ${audio}
        <dl class="dt-cols">${rows}</dl>
        ${video}
        ${actions}
      </div>
    </div>`;
}

export function assetHTML(asset) {
  if (!asset) return `<div class="dt-empty">未找到该资产卡（载荷换代？请重开工作流）</div>`;
  const cover = asset.cover
    ? `<div class="dt-asset-cover">${inputImg(asset.cover)}</div>`
    : `<div class="dt-asset-cover"><span>🖼</span></div>`;
  const meta = [
    ["类型", asset.typeLabel],
    ["状态", asset.state],
    ["视图", asset.views ? `${asset.views} 视图` : null],
    // D0 载荷扩字段(prompt/血缘)——键缺席优雅退化「—」,不猜
    ["提示词", asset.prompt],
    ["源卡", asset.sourceName],
    ["衍生", Array.isArray(asset.derivedNames) && asset.derivedNames.length
      ? asset.derivedNames.join("、") : null],
  ].map(([label, value]) => `
    <div class="dt-col"><dt>${label}</dt><dd>${esc(value ?? "—")}</dd></div>`).join("");
  return `
    <div class="dt-asset">
      ${cover}
      <div class="dt-asset-head"><b>${esc(asset.name || "")}</b></div>
      <dl class="dt-cols">${meta}</dl>
    </div>`;
}

export function assetOverviewHTML(payload) {
  const cards = payload?.assets || [];
  if (!cards.length) return `<div class="dt-empty">暂无资产 · 详情需先「抽取资产」</div>`;
  const rows = cards.map((a) => `
    <div class="dt-row" data-act="asset-detail" data-asset-name="${esc(a.name)}">
      <span class="dt-main">${esc(a.name || "")}
        <small>${esc(a.typeLabel || "")}${a.state ? " · " + esc(a.state) : ""}</small></span>
    </div>`).join("");
  return `<div class="dt-list">${rows}</div>`;
}

export function workbenchHTML(payload) {
  const parts = [];
  if (payload?.finalExport) parts.push(
    `<div class="dt-export">${badge("ok", "已导出成片")}${payload.rendererLabel
      ? `<span class="dt-meta">${esc(payload.rendererLabel)}</span>` : ""}</div>`);
  const tracks = (payload?.tracks || []).map((t) => `
    <div class="dt-row"><span class="dt-main">${esc(t.name)}</span>
      <span class="dt-meta">${t.count > 0 ? esc(t.count) + " 镜 · " : ""}${
        t.mediaCount > 0 ? esc(t.mediaCount) + " 素材 · " : ""}${
        t.duration > 0 ? Math.floor(t.duration / 60) + ":" + String(t.duration % 60).padStart(2, "0") : ""}</span>
      ${t.state ? badge(t.state === "ready" ? "ok" : "wait", esc(t.state)) : ""}</div>`).join("");
  if (tracks) parts.push(`<div class="dt-list">${tracks}</div>`);
  const shots = (payload?.shots || []).map((s) => `
    <div class="dt-row"><span class="dt-idx">#${String(s.index).padStart(2, "0")}</span>
      <span class="dt-main">${esc(s.label)}</span>
      <span class="dt-meta">${s.videoReady ? "视频✓" : "待出"}${s.ttsReady ? " · 配音✓" : ""}${
        s.sfxReady ? " · 音效✓" : ""}${Number(s.revision) > 1 ? ` · v${s.revision}` : ""}</span></div>`).join("");
  if (shots) parts.push(`<div class="dt-list">${shots}</div>`);
  if (!parts.length) return `<div class="dt-empty">本章暂无轨道或分镜任务</div>`;
  return parts.join("");
}

// ── 1201 第三期 T1(R5):整章铺满真表(纯函数面;U-P1①/U-P2②)────────────
// 列集不在渲染端拼:表头=shot_table 路由回的 labels(引擎 _shot_columns 单源)。
// 排序态/选中态只住内存(P0 零浏览器持久化:刷新即失)。

/** 表格排序态流转:首点=升;同列再点=降⇄升;换列=升。 */
export function nextSort(sort, col) {
  if (sort && Number(sort.col) === Number(col) && sort.dir === "asc") {
    return { col: Number(col), dir: "desc" };
  }
  return { col: Number(col), dir: "asc" };
}

function ariaSortOf(sort, col) {
  if (!sort || Number(sort.col) !== Number(col)) return "none";
  return sort.dir === "desc" ? "descending" : "ascending";
}

const TABLE_COLLATOR = new Intl.Collator("zh-Hans-CN", { numeric: true, sensitivity: "base" });

/** 单元格可比形态:数字/「N 秒」→ 数;null/undefined/空串=缺值。 */
function tableCellKey(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  if (!text) return null;
  const num = Number.parseFloat(text);
  return Number.isFinite(num) && /^-?\d/.test(text) ? num : text;
}

/** 整章表按列排序(纯函数,不改入参):数值列按数序、文本列本地化序(数字感知);
 *  缺值恒沉底(与升降无关);同值保原序。无排序/越界列=原序。 */
export function sortTableRows(rows, sort) {
  const list = Array.isArray(rows) ? rows : [];
  const col = Number(sort?.col);
  if (!sort || !Number.isInteger(col) || col < 0) return list.slice();
  const sign = sort.dir === "desc" ? -1 : 1;
  return list
    .map((row, position) => ({ row, position, key: tableCellKey(row?.values?.[col]) }))
    .sort((a, b) => {
      if (a.key === null || b.key === null) {
        if (a.key === b.key) return a.position - b.position;
        return a.key === null ? 1 : -1;
      }
      if (typeof a.key === "number" && typeof b.key === "number") {
        return (a.key - b.key) * sign || a.position - b.position;
      }
      return TABLE_COLLATOR.compare(String(a.key), String(b.key)) * sign
        || a.position - b.position;
    })
    .map((entry) => entry.row);
}

function tableCellHTML(label, value) {
  if (value == null || value === "") return "<td>—</td>";
  // 长文列(画面/视频描述是 md 风格源)走 markdown;其余列纯转义(与 shotHTML 同口径)
  return `<td>${MD_COLUMNS.has(label) ? renderMarkdown(String(value)) : esc(value)}</td>`;
}

function tableRowsHTML(table, sort, selectedId) {
  const labels = Array.isArray(table?.labels) ? table.labels : [];
  const rows = sortTableRows(table?.rows, sort);
  if (!rows.length) {
    // 真空章(未生成分镜)=可读空态行,不挂下钻属性
    return `<tr class="dt-empty-row"><td class="dt-sticky">—</td><td colspan="${Math.max(1, labels.length)}">本章暂无分镜（尚未生成分镜表）</td></tr>`;
  }
  return rows.map((row) => {
    const values = Array.isArray(row?.values) ? row.values : [];
    const index = Number(row?.index ?? values[0]) || 0;
    const id = String(row?.id ?? "");
    const selected = Boolean(selectedId) && id === selectedId;
    const cells = labels.map((label, i) => (i === 0
      ? `<td class="dt-sticky">#${String(index).padStart(2, "0")}</td>`
      : tableCellHTML(label, values[i]))).join("");
    return `
      <tr data-act="shot-detail" data-shot-id="${esc(id)}" data-idx="${index}"${
      selected ? ' class="is-selected" aria-selected="true"' : ""}>${cells}</tr>`;
  }).join("");
}

/** 整章真表 HTML:表头=labels 单源(逐列可排序,aria-sort 如实);首列(镜号)
 *  sticky 冻结;行=下钻入口(既有 shot-detail 通道)。 */
export function chapterTableHTML(table, options = {}) {
  const labels = Array.isArray(table?.labels) ? table.labels : [];
  const sort = options.sort || null;
  const head = labels.map((label, i) => `
        <th${i === 0 ? ' class="dt-sticky"' : ""} data-sort="${i}" aria-sort="${ariaSortOf(sort, i)}"
          scope="col">${esc(label)}<span class="dt-sort" aria-hidden="true"></span></th>`).join("");
  return `
    <table class="dt-table" data-live="shot-table">
      <thead><tr>${head}</tr></thead>
      <tbody data-live="shot-table-body">${tableRowsHTML(table, sort, options.selectedId || "")}</tbody>
    </table>`;
}

/** 左表右详情双栏:左=表格滚动区,右=单镜详情栏(原位填充);无右栏=单栏整表。 */
export function chapterSplitHTML(tableHTML, paneHTML) {
  const right = paneHTML
    ? `<div class="dt-split-right" data-live="shot-pane">${paneHTML}</div>` : "";
  return `<div class="dt-split${right ? "" : " dt-split--only"}">`
    + `<div class="dt-split-left" data-live="shot-table-pane">${tableHTML}</div>${right}</div>`;
}

/** 节点载荷清单(第三级降级:引擎不可达时零网络可用;字段=tableRows 十字段) */
function payloadListHTML(rows) {
  const body = rows.map((row) => `
    <div class="dt-row" data-act="shot-detail" data-shot-id="${esc(row.id || "")}" data-idx="${Number(row.index) || 0}">
      <span class="dt-idx">#${String(Number(row.index) || 0).padStart(2, "0")}</span>
      <span class="dt-main">${esc(row.title || `分镜 ${row.index}`)}
        <small>「${esc(row.lines || "—")}」</small></span>
      <span class="dt-meta">${row.duration != null ? `${esc(row.duration)}s` : "—"} · ${esc(row.shotSize || "—")}</span>
    </div>`).join("");
  return `<div class="dt-list" data-live="detail-list">${body}</div>`;
}

function degradeNoticeHTML(message) {
  return `<div class="dt-warn" data-live="table-degrade">${esc(message)}</div>`;
}

/** 取数失败说人话:网络 TypeError→引擎不可达;其余取 message。 */
function readableLoadError(error) {
  if (error instanceof TypeError) return "引擎不可达(未启动或网络不通)";
  const text = String(error?.message ?? error ?? "").trim();
  return text && text !== "[object Object]" ? text : "未知错误";
}

/**
 * 整章表格视图取数与降级(纯函数面,fetcher 可注入):
 * ① /my_daoyan/shot_table 一次取整章 16 列 → table;
 * ② 失败 → 现清单模式(shot_detail 无 shot_id 数据面)+可读提示 → list;
 * ③ 清单路由也失败(引擎停)→ 节点载荷 tableRows 清单+可读提示 → payloadList;
 * ④ 连载荷都没有 → 可读错误面 → error。四级都不摆空表(AC-T1-3)。
 * @returns {Promise<{view:string, table?:object, list?:object, notice:string, html:string}>}
 */
export async function loadChapterTableView(request, deps = {}) {
  const fetchTable = deps.fetchTable || fetchShotTable;
  const fetchList = deps.fetchList || fetchShotDetail;
  const ctx = { project: request.projectId, chapter: request.chapter };
  let tableReason = "";
  try {
    const table = await fetchTable(ctx);
    if (!table || table.error || !Array.isArray(table.rows)) {
      throw new Error(table?.error || "整章表格数据缺行");
    }
    return { view: "table", table, list: null, notice: "", html: chapterTableHTML(table) };
  } catch (error) {
    tableReason = readableLoadError(error);
  }
  const notice = `整章 16 列表格暂不可读(${tableReason}),已降级为镜清单`;
  try {
    const list = await fetchList(ctx);
    if (!list || list.error || !Array.isArray(list.shots)) {
      throw new Error(list?.error || "镜清单数据缺行");
    }
    return { view: "list", table: null, list, notice,
      html: degradeNoticeHTML(notice) + chapterListHTML(list) };
  } catch (error) {
    const rows = request.payload?.tableRows;
    if (Array.isArray(rows) && rows.length) {
      const both = `${notice};镜清单路由亦不可读(${readableLoadError(error)}),改用节点载荷清单`;
      return { view: "payloadList", table: null, list: null, notice: both,
        html: degradeNoticeHTML(both) + payloadListHTML(rows) };
    }
    return { view: "error", table: null, list: null, notice: "", html: errorHTML(
      `整章分镜表暂不可读:表格路由(${tableReason});镜清单路由(${
        readableLoadError(error)})。请确认引擎已启动后重新打开「详情」`) };
  }
}

function loadingHTML() {
  return `<div class="dt-empty">详情读取中…</div>`;
}

function errorHTML(message) {
  return `<div class="dt-warn">${esc(message || "详情读取失败")}</div>`;
}

/** 回得去的清单(F-3b,1203 真机复验整改;纯函数):降级清单的已渲染 HTML 在场=回放它;否则
 *  现清单数据(镜清单路由取到的 shots)在=经 chapterListHTML 回放;都没有=""(没有清单可回,
 *  失败面不给返回钮)。两路都只用内存里已有的,不复取——引擎停时也回得去。 */
export function listReturnHTML(state) {
  if (typeof state?.degradeHTML === "string" && state.degradeHTML) return state.degradeHTML;
  const shots = Array.isArray(state?.listData?.shots) ? state.listData.shots : [];
  return shots.length ? chapterListHTML(state.listData) : "";
}

/** 返回钮(按来路):table=返回整章表(T1 表格态右栏);list=返回镜清单(降级清单/整章清单下钻)。
 *  纯函数,单镜详情正文与读取失败面共用一份。 */
function backButtonHTML(back) {
  if (back === "table") return `<button type="button" class="dt-back" data-act="back-table">◀ 返回整章表</button>`;
  if (back === "list") return `<button type="button" class="dt-back" data-act="back-list">◀ 返回镜清单</button>`;
  return "";
}

/** 下钻读取失败面(F-3,1202 晚整改;F-3b,1203 真机复验整改):有清单可回=带「返回镜清单」钮
 *  (back=回放内存里的清单,不复取——引擎停时也回得去;shot 与 chapterShots 对齐兜底两种下钻
 *  都适用);原因一律 readableLoadError(不吐裸 Failed to fetch)。 */
export function shotLoadFailureHTML({ back, error } = {}) {
  return `<div class="dt-shot-view">${backButtonHTML(back === "list" ? "list" : "")}${errorHTML(readableLoadError(error))}</div>`;
}

// ── 浮层壳(body 外挂自持 DOM;data-act 委托=picker.js 同款) ────────────

const OVERLAY_STYLES = `
/* 1128 二期 R4:壳段(mask/panel/head/title/sub/x/body)迁 overlay.js;本表只留内容段 */
.dt-list{display:flex;flex-direction:column;gap:2px;}
.dt-row{display:flex;align-items:baseline;gap:10px;padding:7px 10px;border-radius:8px;
  cursor:pointer;pointer-events:auto;transition:background 120ms ease;}
.dt-row:hover{background:rgba(110,168,254,.12);}
.dt-row--wait{opacity:.72;}
.dt-idx{flex:none;min-width:34px;font-weight:600;color:#9ec5fe;
  font-family:var(--font-mono,ui-monospace,Menlo,monospace);}
.dt-row .dt-main{flex:1;min-width:0;}
.dt-row .dt-main small{display:block;font-size:var(--my-fs-secondary);color:rgba(160,172,190,.75);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.dt-meta{flex:none;font-size:var(--my-fs-secondary);color:rgba(160,172,190,.8);
  font-family:var(--font-mono,ui-monospace,Menlo,monospace);}
.dt-warn{margin-bottom:10px;padding:8px 12px;border-radius:8px;font-size:var(--my-fs-secondary);
  color:#f2c1c6;background:rgba(224,108,117,.12);border:1px solid rgba(224,108,117,.4);}
.dt-empty{padding:26px 10px;text-align:center;font-size:var(--my-fs-secondary);color:rgba(160,172,190,.65);}
.dt-shot-head{display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;}
.dt-shot-head b{font-size:15px;color:#f5cd6d;}
.dt-shot-head code{font-size:var(--my-fs-secondary);color:rgba(160,172,190,.8);
  background:rgba(255,255,255,.06);border-radius:4px;padding:1px 6px;}
.dt-badges{display:flex;gap:4px;align-items:center;}
/* 1201 第三期 T2(R6):单镜详情=左图右信息——图列占满可用高度、保持原画幅
   (contain),320px 上限语义退役;信息列自己滚(长文/动作面不把图推走);无图镜=单栏。
   .dt-shot-view 是「单镜视图」的弹性宿主:表格右栏与整页单镜共用一份正文 */
.dt-shot-view{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;padding:14px 16px 16px;}
.dt-shot{flex:1 1 auto;min-height:0;display:grid;grid-template-rows:minmax(0,1fr);}
.dt-shot--media{grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:14px;}
.dt-shot-media{min-height:0;min-width:0;display:flex;align-items:center;justify-content:center;
  border-radius:10px;background:rgba(0,0,0,.35);border:1px solid rgba(110,168,254,.2);overflow:hidden;}
.dt-shot-media img{display:block;width:100%;height:100%;object-fit:contain;}
.dt-shot-info{min-height:0;min-width:0;overflow:auto;padding-right:2px;}
/* 1201 第三期 T2(R6):人审条——状态位=宿主快照 humanApproved(已通过/待审/未知);
   通过/驳回只由用户本人点击触发;驳回原因输入框与勾选框是 pointer-events:auto 的表单件 */
.dt-review{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:0 0 10px;padding:8px 10px;
  border-radius:8px;background:rgba(110,168,254,.07);border:1px solid rgba(110,168,254,.22);}
.dt-review-state{display:inline-flex;align-items:center;gap:6px;font-size:var(--my-fs-body);font-weight:600;
  color:rgba(226,232,242,.92);}
.dt-review-dot{flex:none;width:8px;height:8px;border-radius:50%;background:#7d8ba1;}
.dt-review[data-state="pending"] .dt-review-dot{background:#f5cd6d;box-shadow:0 0 6px rgba(245,205,109,.7);}
.dt-review[data-state="approved"] .dt-review-dot{background:#4ec9a8;box-shadow:0 0 6px rgba(78,201,168,.7);}
.dt-review-check{display:inline-flex;align-items:center;gap:4px;font-size:var(--my-fs-secondary);
  color:rgba(226,232,242,.88);pointer-events:auto;cursor:pointer;}
.dt-review-check input{margin:0;pointer-events:auto;cursor:pointer;}
.dt-review-reason{pointer-events:auto;flex:1 1 180px;min-width:0;height:26px;padding:0 8px;
  font-weight:400;font-size:var(--my-fs-secondary);font-family:inherit;color:rgba(226,232,242,.92);
  background:rgba(0,0,0,.3);border:1px solid rgba(110,168,254,.35);border-radius:6px;outline:none;}
.dt-review-reason:focus{border-color:rgba(110,168,254,.7);}
.dt-btn--ok{color:#4ec9a8;background:rgba(78,201,168,.13);border-color:rgba(78,201,168,.5);}
.dt-btn--ok:hover{background:rgba(78,201,168,.22);}
.dt-btn--fail{color:#e06c75;background:rgba(224,108,117,.13);border-color:rgba(224,108,117,.5);}
.dt-btn--fail:hover{background:rgba(224,108,117,.22);}
.dt-btn--review{margin-top:0;height:26px;padding:0 12px;}
.dt-btn--review:disabled{opacity:.38;cursor:not-allowed;}
.dt-review .dt-act-status{flex-basis:100%;margin-top:0;}
.dt-cols{display:flex;flex-direction:column;gap:0;margin:0;}
.dt-col{display:flex;gap:12px;padding:6px 2px;border-bottom:1px dashed rgba(110,168,254,.12);}
.dt-col dt{flex:none;width:64px;font-size:var(--my-fs-secondary);font-weight:600;color:#9ec5fe;}
.dt-col dd{flex:1;min-width:0;max-width:72ch;margin:0;color:rgba(226,232,242,.9);word-break:break-word;}
.dt-col dd p{margin:0 0 6px;}
.dt-col dd p:last-child{margin-bottom:0;}
.dt-btn{pointer-events:auto;cursor:pointer;margin-top:12px;font-weight:600;font-size:var(--my-fs-secondary);font-family:inherit;
  display:inline-flex;align-items:center;gap:6px;padding:0 14px;height:28px;border-radius:8px;
  color:#9ec5fe;background:rgba(110,168,254,.13);border:1px solid rgba(110,168,254,.4);}
.dt-btn:hover{background:rgba(110,168,254,.22);}
/* 1210 P3(甲-4):动作行吸底——它是自己滚的信息列(.dt-shot-info)的最后一个直接子元素;
   贴滚动容器底边显示,没滚到底时也看得见,滚到底回原位。只加 CSS,不动 HTML(shotHTML 输出逐字不变) */
.dt-act-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:10px;
  position:sticky;bottom:0;z-index:2;background:#121c2e;border-top:1px solid rgba(110,168,254,.18);
  box-shadow:0 -8px 12px -8px rgba(0,0,0,.6);}
.dt-act-row .dt-btn{margin-top:0;height:26px;padding:0 10px;font-size:var(--my-fs-secondary);}
.dt-mix{display:inline-flex;align-items:center;gap:5px;margin-left:auto;
  font-size:var(--my-fs-secondary);color:rgba(160,172,190,.85);}
.dt-select{pointer-events:auto;cursor:pointer;font-weight:600;font-size:var(--my-fs-secondary);font-family:inherit;color:rgba(226,232,242,.92);
  background:rgba(110,168,254,.1);border:1px solid rgba(110,168,254,.35);
  border-radius:6px;padding:4px 6px;height:26px;}
.dt-act-status{margin-top:8px;font-size:var(--my-fs-secondary);color:rgba(160,172,190,.8);min-height:14px;}
/* 1210 第五期第二段(WP-5):单镜详情音频区——状态字与四枚键一行、提示行一行(画布内画,零持久化);
   「生成音效」的小面是音频区根后面的一个本地块(点了才建,关了即拆;三个输入的值只住 DOM) */
.dt-audio{margin-top:8px;padding:8px 10px;border-radius:8px;
  background:rgba(110,168,254,.07);border:1px solid rgba(110,168,254,.22);}
/* 1214 首屏可达:音频区(与开着的小面)排在信息列前面——与信息列之间留 8px(原先由音频区自己的 margin-top 隔开上一块) */
.dt-audio+.dt-cols,.dt-sfx+.dt-cols{margin-top:8px;}
.dt-audio-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;}
.dt-audio-state{font-size:var(--my-fs-secondary);color:rgba(226,232,242,.92);}
.dt-audio-state b{font-weight:600;color:#9ec5fe;}
.dt-audio button{margin-top:0;height:26px;padding:0 10px;font-size:var(--my-fs-secondary);}
.dt-audio button:disabled,.dt-sfx button:disabled{opacity:.38;cursor:not-allowed;}
.dt-audio-notice{margin-top:6px;font-size:var(--my-fs-secondary);color:rgba(160,172,190,.9);}
.dt-audio-notice:empty{display:none;}
.dt-audio-notice--error{color:#e06c75;}
.dt-sfx{container-type:inline-size;margin-top:8px;padding:8px 10px;border-radius:8px;
  background:rgba(0,0,0,.18);border:1px dashed rgba(110,168,254,.3);}
.dt-sfx-fields{display:grid;grid-template-columns:minmax(0,1fr) 84px 84px;gap:8px;}
@container (max-width:320px){
  .dt-sfx-fields{grid-template-columns:repeat(2,minmax(0,1fr));}
  .dt-sfx-field:first-child{grid-column:1/-1;}
}
.dt-sfx-field{display:flex;flex-direction:column;gap:4px;min-width:0;
  font-size:var(--my-fs-secondary);color:rgba(160,172,190,.88);}
.dt-sfx-input{pointer-events:auto;box-sizing:border-box;min-width:0;height:26px;padding:0 8px;
  border-radius:6px;font-weight:400;font-size:var(--my-fs-secondary);font-family:inherit;
  color:rgba(226,232,242,.92);background:rgba(0,0,0,.3);border:1px solid rgba(110,168,254,.35);outline:none;}
.dt-sfx-input:focus{border-color:rgba(110,168,254,.7);}
.dt-sfx-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px;}
.dt-sfx button{margin-top:0;height:26px;padding:0 10px;font-size:var(--my-fs-secondary);}
.dt-back{pointer-events:auto;cursor:pointer;margin-bottom:10px;font-weight:600;font-size:var(--my-fs-secondary);font-family:inherit;
  background:transparent;border:none;color:#9ec5fe;padding:2px 0;}
.dt-back:hover{text-decoration:underline;}
.dt-asset{display:flex;flex-direction:column;gap:12px;}
.dt-asset-cover{display:flex;align-items:center;justify-content:center;
  min-height:200px;border-radius:10px;background:rgba(0,0,0,.3);
  border:1px solid rgba(110,168,254,.2);overflow:hidden;}
.dt-asset-cover img{max-width:100%;max-height:360px;object-fit:contain;display:block;}
.dt-asset-cover span{font-size:34px;opacity:.5;}
.dt-asset-head b{font-size:15px;color:#f5cd6d;}
.dt-export{display:flex;align-items:center;gap:8px;margin-bottom:10px;}
/* 1201 第三期 T1(R5):整章铺满真表——表格态走统一壳零内边距层(flush),
   本件自持两栏撑满(全链 flex/min-height:0,不依赖百分比高);左栏=表格滚动区
   (全列横滚),首列 sticky 冻结、表头吸顶;右栏=单镜详情(原位填充) */
.dt-flush{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;}
.dt-split{flex:1 1 auto;min-height:0;min-width:0;display:grid;
  grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:12px;padding:14px 16px 16px;}
.dt-split--only{grid-template-columns:minmax(0,1fr);}
.dt-split-left{min-height:0;min-width:0;overflow:auto;border:1px solid rgba(110,168,254,.18);
  border-radius:10px;background:rgba(0,0,0,.18);}
.dt-split-right{min-height:0;min-width:0;overflow:auto;padding-left:4px;display:flex;flex-direction:column;}
.dt-table{border-collapse:separate;border-spacing:0;width:max-content;min-width:100%;
  font-size:var(--my-fs-body);line-height:1.6;}
.dt-table th,.dt-table td{border-bottom:1px solid rgba(110,168,254,.14);
  border-right:1px solid rgba(110,168,254,.1);padding:5px 9px;text-align:left;
  vertical-align:top;white-space:normal;overflow-wrap:anywhere;scroll-margin-left:76px;}
.dt-table th{position:sticky;top:0;z-index:3;background:#121c2e;color:#9ec5fe;
  font-weight:600;white-space:nowrap;cursor:pointer;user-select:none;pointer-events:auto;}
.dt-table th:first-child,.dt-table td:first-child{position:sticky;left:0;z-index:2;
  background:#121c2e;white-space:nowrap;}
.dt-table th:first-child{z-index:4;}
.dt-table tbody td{max-width:340px;color:rgba(226,232,242,.9);}
.dt-table tbody td p{margin:0 0 4px;}
.dt-table tbody td p:last-child{margin-bottom:0;}
.dt-table tbody tr{cursor:pointer;pointer-events:auto;}
.dt-table tbody tr:hover td{background:rgba(110,168,254,.1);}
.dt-table tbody tr:hover td:first-child{background:#1a2a44;}
.dt-table tbody tr.is-selected td{background:rgba(110,168,254,.2);}
.dt-table tbody tr.is-selected td:first-child{background:#1f3356;}
.dt-table th[aria-sort="ascending"] .dt-sort::after{content:"▲";}
.dt-table th[aria-sort="descending"] .dt-sort::after{content:"▼";}
.dt-table th[aria-sort="none"] .dt-sort::after{content:"⇅";opacity:.45;}
.dt-table .dt-empty-row td{text-align:center;color:rgba(160,172,190,.65);padding:22px 10px;}
`;

function ensureStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("my-detail-styles")) return;
  const style = document.createElement("style");
  style.id = "my-detail-styles";
  style.textContent = OVERLAY_STYLES;
  document.head.append(style);
}

const TITLES = {
  chapterShots: "整章镜清单", shot: "单镜详情",
  asset: "资产详情", workbench: "轨道概览",
  chapterTable: "整章分镜表",
};

let root = null;      // 内容宿主(挂统一壳层 body 内;点击/change 委托在本件)
let current = null; // {request, listData, degradeHTML};degradeHTML=回得去的清单(下钻时接入,见 listReturnHTML;
// 降级清单/对齐兜底清单渲染出时同步成那份已渲染 HTML——返回恒回到用户刚才看到的那份)
/** 整章表格态(1201 第三期 T1):{data, sort:{col,dir}|null, selectedId, seq}。
 *  排序态与选中行只住内存(P0 零浏览器持久化);浮层关闭即清。seq=在途单镜
 *  回包的对号(连点两行/已返回=过期回包丢弃)。 */
let tableState = null;

// ── 1120 分镜面板退役迁引擎:单镜动作面桥提交 ─────────────────────────
// 1128 N1 修复:桥地址与令牌改经引擎同源路由 /my_bridge/config 现取
// (下发 {"bridgeUrl","bridgeToken"};bridge-action.js 口径=window 注入优先>
// 同源 config>fail-closed),不再写死本机桥端口也不再裸 fetch——裸发无
// X-Manying-Image-Token 恒 403(阶段 A 实锤,r3 复现)。不直接 import
// bridge-action.js:它顶层裸读 window,node --test 直跑会炸;此处运行时才触
// fetch,纯函数测试面零依赖(旧 BRIDGE_URL 常量同款纪律)。
let bridgeConfigPromise = null;
let lastBridgeInjection;
let lastBridgeAddress;

function bridgeConfig() {
  const win = typeof window !== "undefined" ? window : null;
  const injected = {
    bridgeUrl: String((win && (win.MY_BRIDGE_URL || win.MANYING_BRIDGE_URL)) || ""),
    bridgeToken: String((win && (win.MY_BRIDGE_TOKEN || win.MANYING_BRIDGE_TOKEN)) || ""),
  };
  if (injected.bridgeToken !== lastBridgeInjection || injected.bridgeUrl !== lastBridgeAddress) {
    lastBridgeInjection = injected.bridgeToken;
    lastBridgeAddress = injected.bridgeUrl;
    bridgeConfigPromise = injected.bridgeUrl && injected.bridgeToken ? Promise.resolve(injected) : null;
  }
  if (!bridgeConfigPromise) {
    const pending = fetch("/my_bridge/config", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : {}))
      .then((config) => ({
        bridgeUrl: String(config?.bridgeUrl || injected.bridgeUrl || ""),
        bridgeToken: String(config?.bridgeToken || ""),
      }))
      .catch(() => ({ bridgeUrl: "", bridgeToken: "" }))
      .then((value) => {
        if ((!value.bridgeUrl || !value.bridgeToken) && bridgeConfigPromise === pending) invalidateBridgeConfig();
        return value;
      });
    bridgeConfigPromise = pending;
  }
  return bridgeConfigPromise;
}

// 令牌陈旧自愈(bridge-action.js bridgeFetch 同款):401/403=陈旧指纹 →
// 作废缓存 → 重取 → 重试一次(POST 重放安全:403=请求被拒未执行)。
function invalidateBridgeConfig() { bridgeConfigPromise = null; }

async function bridgePost(url, init = {}) {
  const doFetch = async (pending) => {
    const { bridgeUrl, bridgeToken } = await pending;
    if (!bridgeToken || !bridgeUrl || new URL(url).origin !== new URL(bridgeUrl).origin) {
      throw new Error("桥配置已变更，请重新提交");
    }
    const headers = new Headers(init.headers || {});
    headers.set("X-Manying-Image-Token", bridgeToken);
    return fetch(url, { ...init, headers, redirect: "error" });
  };
  const initial = bridgeConfig();
  let response = await doFetch(initial);
  if (response.status === 401 || response.status === 403) {
    if (initial === bridgeConfigPromise) invalidateBridgeConfig();
    response = await doFetch(bridgeConfig());
  }
  return response;
}

/** 失败文案说人话(1128 N1):网络 TypeError→可读中文;其余取 message;
 * 永不吐 [object Object](旧实现实拍「提交失败([object Object])」)。 */
function readableBridgeError(error) {
  if (error instanceof TypeError) return "无法连接桥服务(宿主未启动或网络不通)";
  const text = String(error?.message ?? error ?? "").trim();
  return text && text !== "[object Object]" ? text : "未知错误";
}

function actStatusEl() {
  return root?.querySelector?.("[data-live='act-status']") || null;
}

function setActStatus(text, isError = false) {
  const el = actStatusEl();
  if (!el) return;
  el.textContent = text;
  el.style.color = isError ? "#e06c75" : "";
}

// ── 1210 P3(甲-6):宿主回执回到动作行状态字 ─────────────────────────────
// 状态字此前只有三个写点(提交中/已提交/提交失败),宿主执行完或拒绝之后一直停在「已提交,宿主执行中」。
// 回执由页面 2s 轮询器取回(W/stage-node.js applyLastActions 末尾派发 my:bridge-last-actions)。
// 对号键=note(动作请求里带的 note;回执项不带桥请求号):同一镜同一种类连点两次只认得出最新一条。
/** 在途动作等回执的窗:回执若永不来(宿主没消费、或滞留不入环),不让页面轮询器一直为它取数;
 *  超窗之后才到的回执也不认领(监听与可查询口用同一个窗) */
const PENDING_ACT_TIMEOUT_MS = 10 * 60 * 1000;

/** 在途动作 {kind, note, at, shotId}:桥收下后登记,只留最近一条(状态字只有一位);命中回执后清。
 *  shotId=登记时屏上这一镜——回执只写回这一镜自己的状态字(同件人审写路 gone() 守卫的同一条
 *  不变量:换了镜、关了浮层,就不往别镜的状态字上写) */
let pendingAct = null;

/** window.__myDetailPending:有在途且未超时回真;认领后、超时后回假(轮询器守卫的第三项) */
function detailPending() {
  return pendingAct !== null && Date.now() - pendingAct.at < PENDING_ACT_TIMEOUT_MS;
}

/** 登记在途动作(记下屏上这一镜),并在 window 上挂可查询口(与 W/stage-node.js 的 __myActionNoteRender 同款解耦手法) */
function markActPending(kind, note) {
  pendingAct = { kind, note, at: Date.now(), shotId: currentShotId() };
  if (typeof window !== "undefined") window.__myDetailPending = detailPending;
}

/** 回执对号:在途且未超时时,同 kind、同 note、at 不早于这次提交的几条里取最新一条。命中=这笔在途
 *  结清(先清);屏上已不是点钮的那一镜(换了镜、关了浮层、重开了别镜)就只清不写 */
function onBridgeLastActions(event) {
  const pending = pendingAct;
  if (!detailPending()) return;
  let hit = null;
  for (const act of (Array.isArray(event?.detail) ? event.detail : [])) {
    if (!act || act.kind !== pending.kind || act.note !== pending.note) continue;
    if (!hit || (Number(act.at) || 0) > (Number(hit.at) || 0)) hit = act;
  }
  // 早于这次提交的同号回执=上一次点的,不认领
  if (!hit || (Number(hit.at) || 0) < pending.at) return;
  pendingAct = null;
  if (!pending.shotId || currentShotId() !== pending.shotId) return;
  if (hit.ok === true) setActStatus("宿主已执行");
  else setActStatus(`宿主已拒绝:${String(hit.message || "未知原因")}`, true);
}

// 回执监听登记一次(模块装载时;window 在场且是事件目标才挂)
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("my:bridge-last-actions", onBridgeLastActions);
}

async function submitBridgeAction(kind, note) {
  const request = current?.request || {};
  setActStatus("提交中…");
  try {
    const { bridgeUrl } = await bridgeConfig();
    if (!bridgeUrl) throw new Error("桥地址未下发(/my_bridge/config 无 bridgeUrl)");
    const response = await bridgePost(`${bridgeUrl.replace(/\/$/, "")}/comfy/bridge/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind,
        note,
        originProjectId: request.projectId,
        originEpisodeId: request.chapter,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = typeof data?.error === "string" ? data.error : `HTTP ${response.status}`;
      throw new Error(detail);
    }
    setActStatus(data.duplicate ? "已提交过,等待宿主执行" : "已提交,宿主执行中");
    // 两个分支(新提交与 duplicate)都登记在途:宿主执行完或拒绝之后,回执回到状态字
    markActPending(kind, note);
  } catch (error) {
    setActStatus(`提交失败(${readableBridgeError(error)}),请检查宿主状态`, true);
  }
}

function renderShell(title, sub, body, options = {}) {
  if (!root) return "";
  // 统一壳承载(1128 二期 R4):同 id 原位更新标题/副题/内容,不重建层;
  // detail 四模式恒铺满(maximized:true,保 AC7/R3 成果);Esc/✕/遮罩关闭归壳。
  // 1201 第三期 T1:表格态走零内边距层(flush)——内滚动归本件两栏,铺满不塌
  const flush = Boolean(options.flush);
  overlayOpen({
    id: DETAIL_LAYER_ID,
    title: String(title || ""),
    sub: String(sub || ""),
    content: root,
    maximized: true,
    flush,
    onClose: () => {
      current = null;
      tableState = null;
      if (root && root.remove) { try { root.remove(); } catch (error) { /* stub 容错 */ } }
      root = null;
    },
  });
  root.classList.toggle("dt-flush", flush);
  root.innerHTML = body;
  return root.innerHTML;
}

function closeDetailInternal() {
  current = null;
  overlayClose(DETAIL_LAYER_ID); // 壳拆层(onClose 兜底清 root)
  if (root && root.remove) { try { root.remove(); } catch (error) { /* stub 容错 */ } }
  root = null;
  return true;
}

/** 关浮层(遮罩/✕/Esc 同口;测试与外部动作亦可直调) */
export function closeDetail() { return closeDetailInternal(); }

async function fetchShotDetail(params) {
  const query = new URLSearchParams(params);
  const response = await fetch(`/my_daoyan/shot_detail?${query.toString()}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

/** 整章 16 列一次取(1201 第三期 T1;引擎直读路由,无令牌,同 fetchShotDetail 范式) */
async function fetchShotTable(params) {
  const query = new URLSearchParams(params);
  const response = await fetch(`/my_daoyan/shot_table?${query.toString()}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

function requireCtx(request) {
  if (request.mode === "asset" || request.mode === "workbench") return true; // 载荷直渲分支
  if (!request.projectId || !request.chapter) {
    renderShell(TITLES[request.mode], "", errorHTML(
      "此工作流未绑定来源项目与章节，请从漫影项目重新打开后再查看"));
    return false;
  }
  return true;
}

/** 单镜详情正文(清单下钻整页与表格右栏共用一份;返回钮按来路)。
 *  1201 第三期 T2:视图走零内边距层的弹性宿主(图列才有确定高度可占满);人审态
 *  初值=未知,开浮层后由 refreshReviewBar 自拉快照回填(F10)。 */
function shotPaneHTML(shot, back, review = {}) {
  return `<div class="dt-shot-view">${backButtonHTML(back)}${shotHTML(shot, review)
    }<div class="dt-act-status" data-live="act-status"></div></div>`;
}

// ── 1201 第三期 T2(R6):画布内图片人审写路 ────────────────────────────────
// 链路:用户本人点击「通过/驳回」→ 暂存 POST(结构化载荷,bridgeFetch)→ saveId →
// postActionAwaitable("storyboard-review", saveId)→ 宿主取件校验身份 → 读存盘原图
// 字节 → 既有唯一写入口 reviewStoryboardImage → 回执(1128 R4 动作结果环,随 5s 快照
// 下发)→ 浮层自拉快照翻人审条。全链无定时器/轮询触发写:写路的唯一发起点是
// onRootClick 的点击分支(P0/1126 令;waitForActionReceipt 只是读回执)。

function reviewBarEl() {
  return root?.querySelector?.('[data-live="review-bar"]') || null;
}

function setReviewStatus(text, isError = false) {
  const el = root?.querySelector?.('[data-live="review-status"]');
  if (!el) return;
  el.textContent = text;
  el.style.color = isError ? "#e06c75" : "";
}

/** 两钮可用性重算(reviewButtonsState 单源):勾选/输入/提交中都走这里 */
function syncReviewButtons() {
  const bar = reviewBarEl();
  if (!bar) return;
  const state = reviewButtonsState({
    single: bar.querySelector('[data-live="review-single"]')?.checked === true,
    reason: bar.querySelector('[data-live="review-reason"]')?.value,
    busy: bar.dataset.busy === "true",
  });
  for (const button of bar.querySelectorAll('[data-act="storyboard-review"]')) {
    button.disabled = button.getAttribute("data-status") === "approved" ? !state.approve : !state.reject;
  }
}

function setReviewBusy(busy, text) {
  const bar = reviewBarEl();
  if (bar) bar.dataset.busy = busy ? "true" : "false";
  syncReviewButtons();
  if (text) setReviewStatus(text);
}

function currentShotId() {
  return String(root?.querySelector?.('[data-live="shot-view"]')?.getAttribute?.("data-shot-id") || "");
}

function paintReviewState(humanApproved) {
  const bar = reviewBarEl();
  if (!bar) return;
  const state = reviewStateOf(humanApproved);
  bar.dataset.state = state;
  const text = bar.querySelector('[data-live="review-state-text"]');
  if (text) text.textContent = REVIEW_STATE_TEXT[state];
}

/** 宿主 5s 快照(令牌双读自愈;浮层自拉——页面 2s 轮询有守卫空转且数据局部消费,F10)。 */
async function fetchReviewSnapshot() {
  const response = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/storyboards`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/** 快照→本镜人审态:宿主当前章≠本浮层章、镜不在快照、请求失败=null(未知,不冒充待审) */
async function humanApprovedFromSnapshot(shotId, chapter) {
  try {
    const data = await fetchReviewSnapshot();
    if (chapter && data?.currentEpisodeId && data.currentEpisodeId !== chapter) return null;
    const hit = (Array.isArray(data?.shots) ? data.shots : [])
      .find((item) => item && item.id === shotId);
    return hit ? hit.humanApproved === true : null;
  } catch (error) {
    return null;
  }
}

/** 人审条翻态:开浮层与人审回执后各拉一次(F10);期间已换镜=不误写 */
async function refreshReviewBar() {
  const shotId = currentShotId();
  if (!shotId) return null;
  const value = await humanApprovedFromSnapshot(shotId, current?.request?.chapter);
  if (!root || currentShotId() !== shotId) return value;
  paintReviewState(value);
  return value;
}

function sidecarError(data, status) {
  if (typeof data?.error === "string") return data.error;
  if (typeof data?.error?.message === "string") return data.error.message;
  return `HTTP ${status}`;
}

/**
 * 等宿主回执(1128 R4 动作结果环:lastActions 终态随 5s 快照下发;本浮层自拉快照)。
 * 这是读结果的轮询,不是写触发。
 * 对号(F-2,1202 晚整改):
 *  - 调用方给了 options.note(=暂存 saveId;宿主环项透传动作 note,主会话代裁 D-7;sidecar
 *    _clean_last_actions 保留)→ 只认同 note 的回执:同 kind 的别笔回执一律不认领,连审两镜
 *    各得各的回执、同 kind 可并发在途(U-P5① 逐次点击都必须送达)。环项不带 note=无从对号,
 *    不拿时刻冒认(宁可如实「结果未知」)。
 *  - 调用方没给 note → 按时刻认领:取 at≥提交时刻(**严格**;此前「提交时刻−1s」余量会领走
 *    上一笔的回执)的最早一条。
 * @returns {Promise<{ok:boolean,message:string,at:number}|null>} 超时=null
 */
export async function waitForActionReceipt(kind, since, options = {}) {
  const timeoutMs = Number(options.timeoutMs ?? 20000);
  const intervalMs = Number(options.intervalMs ?? 1000);
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const fetchSnapshot = options.fetchSnapshot || fetchReviewSnapshot;
  const now = options.now || Date.now;
  const note = typeof options.note === "string" ? options.note : "";
  const deadline = now() + timeoutMs;
  for (;;) {
    let data = null;
    try { data = await fetchSnapshot(); } catch (error) { data = null; }
    const sameKind = (Array.isArray(data?.lastActions) ? data.lastActions : [])
      .filter((item) => item && item.kind === kind);
    const hit = note
      ? sameKind.filter((item) => item.note === note).sort((a, b) => Number(a.at) - Number(b.at))[0]
      : sameKind.filter((item) => Number(item.at) >= since).sort((a, b) => Number(a.at) - Number(b.at))[0];
    if (hit) return { ok: hit.ok === true, message: String(hit.message || ""), at: Number(hit.at) || 0 };
    if (now() >= deadline) return null;
    await sleep(intervalMs);
  }
}

// ── 1202 晚整改 F-2:回执对号(按 note 精确对号+结局未知两次只读)────────────────
// 根因:动作结果环项此前不带对号键(宿主环项构造只带 kind/ok/message/at/origin),画布侧只按
// 「同 kind 且 at≥提交时刻−1s 取最早」认领——连审两镜时后一镜把前一次回执当自己的(前一笔
// 成功、后一笔失败=后一笔显示成成功)。现:宿主环项带 note(D-7,ComfyCanvasStudio.tsx)→ 画布
// 按 note 对号,同 kind 可并发在途,不拒任何一次点击;时刻认领只留给没带 note 的提交且恒严格
// (不减免 1s)。超时未回执(结局未知)的那笔记在内存里:下次同 kind 提交前只读两次定它的结局
// (快照一次、动作队列一次),见其回执或它已被宿主消费才放行(零定时器;只住内存=零浏览器
// 持久化)。写路的唯一发起点仍是用户点击(submitWithReceipt 只被点击 handler 的提交函数调用)。

/** kind → 结局未知(超时未回执/发出后异常)的提交 [{since:number, note:string}](只住内存) */
const uncertainSubmissions = new Map();

let submissionSeq = 0;

/** 一次性读动作队列里本 kind 在途动作的 note(同 bridgeFetch 令牌;只在「结局未知」态的下一次
 *  点击里读一次——零定时器零常驻轮询;读不到=回 null,调用方按「仍在途」保守处理)。 */
async function pendingActionNotes(kind) {
  const response = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/actions?cursor=0`);
  if (!response.ok) return null;
  const data = await response.json().catch(() => null);
  if (!Array.isArray(data?.items)) return null;
  return new Set(data.items.filter((item) => item && item.kind === kind && typeof item.note === "string")
    .map((item) => item.note));
}

/** 测试注入面:清对号态(不触任何 DOM/网络) */
export function resetReceiptStateForTests() {
  uncertainSubmissions.clear();
}

function markUncertain(kind, submission) {
  const list = uncertainSubmissions.get(kind) ?? [];
  list.push(submission);
  uncertainSubmissions.set(kind, list);
}

/**
 * 结局未知清场:本 kind 有超时未回执的提交时,只读两次定它们的结局(各至多一次,零定时器):
 *  ① 快照:环项带 note 按 note 认、不带 note 按 at≥其起点认(严格),已到=结局已明;
 *  ② 动作队列:那笔(note=saveId)仍在队列=宿主还没消费(可能离线/当前不在本项目章);
 *     已不在队列=宿主已消费(回执被挤出 20 环或宿主重启)=放行;队列读不到=保守不放。
 *  仍有结局未明的=不放行(不给「晚到的旧回执被新提交认领」留门),调 onRefused 给可读原因。
 * @returns {Promise<boolean>} true=可以提交
 */
export async function clearUncertainSubmissions(kind, label, onRefused, options = {}) {
  const held = uncertainSubmissions.get(kind);
  if (!held || held.length === 0) return true;
  const fetchSnapshot = options.fetchSnapshot || fetchReviewSnapshot;
  let data = null;
  try { data = await fetchSnapshot(); } catch (error) { data = null; }
  const sameKind = (Array.isArray(data?.lastActions) ? data.lastActions : [])
    .filter((item) => item && item.kind === kind);
  const keyedRing = sameKind.some((item) => typeof item.note === "string");
  let pending = null;
  let queueRead = false;
  const settled = async (submission) => {
    const byNote = keyedRing && sameKind.some((item) => item.note === submission.note);
    const byTime = !keyedRing && sameKind.some((item) => Number(item.at) >= submission.since);
    if (byNote || byTime) return true;
    if (!queueRead) {
      queueRead = true;
      try { pending = await (options.pendingNotes || pendingActionNotes)(kind); } catch (error) { pending = null; }
    }
    return pending !== null && !pending.has(submission.note);
  };
  const remaining = [];
  for (const submission of held) {
    if (!(await settled(submission))) remaining.push(submission);
  }
  if (remaining.length > 0) {
    uncertainSubmissions.set(kind, remaining);
    onRefused(`上一笔${label}结果未知(宿主尚未回执),在其回执前不能提交新的${label};请稍后再点`);
    return false;
  }
  uncertainSubmissions.delete(kind);
  return true;
}

/**
 * 一次「写动作+等回执」的对号骨架(T2 人审/T3 文档保存共用;依赖全注入=可机器例):
 *  结局未知清场 → onClaimed(token) → ① stash()(页面暂存,回 note=saveId)→ ② post(note)
 *  (可等待动作)→ ③ waitForActionReceipt(kind, 提交时刻, {note})→ 回执到=结清;超时=记为结局未知。
 *  ②起(动作可能已入队)的任何异常=记为结局未知;②前的异常(暂存都没成)=无事。
 *  同 kind 可并发在途(回执按 note 对号),不拒任何一次点击。零定时器(重试节奏只来自注入的
 *  sleep;收尾恒调 onSettled(token),token=本次提交的令牌,调用方据此让忙态各归各)。
 * @returns {Promise<{submitted:false}|{submitted:true,receipt:object|null}>}
 */
export async function submitWithReceipt(input) {
  const { kind, label, stash, post, onRefused = () => {} } = input;
  const receiptOptions = {
    fetchSnapshot: input.fetchSnapshot, sleep: input.sleep, now: input.now,
    timeoutMs: input.timeoutMs, intervalMs: input.intervalMs, pendingNotes: input.pendingNotes,
  };
  if (!(await clearUncertainSubmissions(kind, label, onRefused, receiptOptions))) return { submitted: false };
  const token = `${kind}:${(input.now || Date.now)()}:${++submissionSeq}`;
  let posted = false;
  let note = "";
  let submittedAt = 0;
  try {
    input.onClaimed?.(token);
    note = String(await stash());
    submittedAt = (input.now || Date.now)();
    posted = true;
    await post(note);
    const receipt = await waitForActionReceipt(kind, submittedAt, { ...receiptOptions, note });
    // 回执到=这笔结清;超时=结局未知(下次同 kind 提交前先两次只读定它的结局)
    if (!receipt) markUncertain(kind, { since: submittedAt, note });
    return { submitted: true, receipt };
  } catch (error) {
    if (posted) markUncertain(kind, { since: submittedAt, note });
    throw error;
  } finally {
    input.onSettled?.(token);
  }
}

/** 人审提交(唯一调用点=onRootClick 的 data-act="storyboard-review" 分支=用户本人点击)。
 *  F-2(1202 晚整改):经 submitWithReceipt 对号骨架(按 note 精确对号;同 kind 可并发在途,
 *  不拒任何一次点击——U-P5① 逐次点击都必须送达;超时=结局未知,下次提交前两次只读)。
 *  提交期间用户换镜=不往别镜的人审条上写状态、不改别镜的 busy(gone() 守卫;回执后
 *  refreshReviewBar 翻的是当下镜自己的态)。 */
async function submitStoryboardReview(status) {
  const request = current?.request || {};
  const { projectId, chapter } = request;
  const shotId = currentShotId();
  if (!shotId || !projectId || !chapter) {
    setReviewStatus("此工作流未绑定来源项目与章节/镜,无法提交人审", true);
    return false;
  }
  const single = root?.querySelector?.('[data-live="review-single"]')?.checked === true;
  const reasons = status === "approved" ? [] : [String(
    root?.querySelector?.('[data-live="review-reason"]')?.value || "").trim()];
  const gone = () => currentShotId() !== shotId;
  let outcome;
  try {
    outcome = await submitWithReceipt({
      kind: "storyboard-review", label: "人审",
      onRefused: (message) => { if (!gone()) setReviewStatus(message, true); },
      onClaimed: () => { if (!gone()) setReviewBusy(true, "提交中…"); },
      onSettled: () => { if (!gone()) setReviewBusy(false); },
      // ① 结构化载荷暂存(≤2 MiB;不走 note 编码——驳回原因可含分隔符/长文)
      stash: async () => {
        const stashed = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/stage/review`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectId, episodeId: chapter, shotId, status, singleAppearancePassed: single, reasons,
          }),
        });
        const stashData = await stashed.json().catch(() => ({}));
        if (!stashed.ok || !stashData?.saveId) throw new Error(sidecarError(stashData, stashed.status));
        return String(stashData.saveId);
      },
      // ② 可等待动作(note=saveId;审核 kind 豁免去重,逐次送达)
      post: (saveId) => postActionAwaitable("storyboard-review", saveId, projectId, chapter),
    });
  } catch (error) {
    if (!gone()) setReviewStatus(`人审提交失败:${readableBridgeError(error)}`, true);
    return false;
  }
  if (!outcome.submitted) return false;
  // ③ 宿主回执(宿主 5s tick 消费,结果随快照下发;对号见 waitForActionReceipt)
  const receipt = outcome.receipt;
  if (!receipt) {
    if (!gone()) setReviewStatus("已提交,但宿主 20 秒内未回执(结果未知;在其回执前不能提交新的人审;不会自动重发)", true);
  } else if (receipt.ok) {
    if (!gone()) setReviewStatus(status === "approved" ? "人审已记录:通过" : "人审已记录:驳回");
  } else {
    if (!gone()) setReviewStatus(`人审提交失败:${receipt.message || "未知原因"}`, true);
  }
  // ④ 回执后重拉快照,人审条翻态(F10;refreshReviewBar 自带「期间已换镜=不误写」守卫)
  await refreshReviewBar();
  return true;
}

// ── 1210 第五期第二段(WP-5):单镜详情音频区(对照表 B01–B07)────────────────
// 数据来路同人审条(F10):三个字段(配音、音效、队列动作)与可用条件由浮层自己读快照——开浮层、
// 浮层内换镜、音频动作收到回执后各拉一次,开着期间由页面 2 秒轮询把整份快照交到
// detailOnBridgeSnapshot(本件零定时器)。取不到=未知态,四枚动作键都不出。
// 四枚键只发意图,选文件、生成、存盘都在宿主:导入、重试、取消直接发桥动作(note=镜 id);
// 「生成并绑定」先把 {shotId,prompt,seed,seconds} 暂存到 /comfy/bridge/stage/shot-sfx,note=暂存回的 saveId。
// 回执对号(详设 §3.5):note 会重复的三种按提交时刻认;生成按 saveId 认。

/** 小面三个输入的默认值(同旧页对话框 S/SfxGenerateDialog.tsx 的初值) */
const SFX_DEFAULTS = { prompt: "短促的呼啸声,快速掠过", seed: "42", seconds: "2" };
const AUDIO_NO_RECEIPT_HINT = "已提交,宿主还没有回执;处理结果稍后会更新到这里的显示";
const AUDIO_UNBOUND_HINT = "此工作流未绑定来源项目与章节/镜,无法执行音频操作";
/** 音频区三枚直发键 → 桥动作种类 */
const AUDIO_ACTION_KINDS = {
  "sfx-import": "shot-sfx-import",
  "queue-retry": "shot-queue-retry",
  "queue-cancel": "shot-queue-cancel",
};

let audioLocal = { shotId: "", busyKey: "", notice: "", noticeError: false }; // 画布本地态(只住内存;换了镜、浮层关过再开=清)
let audioHostError = ""; // 最近一份快照里宿主回的章音频错误句(小面开着时显示到提示行)
let audioLatest = null; // 最近一份快照里本镜的音频态(本地态变了、小面开合时拿它重画)
let audioPainted = null; // { box, html }:音频区根上一次画进去的内容(没变不重建,键上的焦点与按压不丢)
let audioReceiptOptions = {}; // 等回执的参数(生产用 waitForActionReceipt 的缺省 20 秒有界;例里换成假时钟)

function audioRowEl() {
  return root?.querySelector?.('[data-live="shot-audio"]') || null;
}

function sfxPanelEl() {
  return root?.querySelector?.(".dt-sfx") || null;
}

/** 快照 → 本镜音频区认的五项(纯函数;data=整份快照)。宿主当前章≠本浮层章、镜不在快照、行上没有
 *  两个绑定位字段=null(未知态,不冒充);audio 块没带(旧宿主)按未就绪、不忙算。 */
function audioOfSnapshot(data, shotId, chapter) {
  if (chapter && data?.currentEpisodeId && data.currentEpisodeId !== chapter) return null;
  const hit = (Array.isArray(data?.shots) ? data.shots : [])
    .find((item) => item && item.id === shotId);
  if (!hit || typeof hit.voiceBound !== "boolean" || typeof hit.sfxBound !== "boolean") return null;
  const block = data?.audio && typeof data.audio === "object" ? data.audio : {};
  return {
    manifestReady: block.manifestReady === true,
    busy: block.busy === true,
    voiceBound: hit.voiceBound,
    sfxBound: hit.sfxBound,
    queueAction: hit.queueAction === "retry" || hit.queueAction === "cancel" ? hit.queueAction : "",
    error: typeof block.error === "string" ? block.error : "",
  };
}

/** 换了镜、或浮层关过又开(上一次画的那个根已不在文档里)=本地态清零 */
function syncAudioLocal() {
  if (audioLocal.shotId === currentShotId() && (!audioPainted?.box || audioPainted.box.isConnected)) return;
  audioLocal = { shotId: currentShotId(), busyKey: "", notice: "", noticeError: false };
  audioHostError = "";
}

/** 提示行显示什么:本地提示句在前;小面开着时其次显示宿主回的错误句(缺模型那一句只经它回来) */
function audioNoticeView() {
  if (audioLocal.notice) return { notice: audioLocal.notice, noticeError: audioLocal.noticeError };
  const host = sfxPanelEl() ? audioHostError : "";
  return { notice: host, noticeError: host !== "" };
}

/** 把一份音频态画到根上(根节点不换,动作行与「混音」下拉不受扰;内容没变不重建) */
function paintAudioRow() {
  const box = audioRowEl();
  if (!box) return false;
  syncAudioLocal();
  const known = audioStateOf(audioLatest).known;
  const html = audioRowInner(current?.shot || null, audioLatest,
    { busyKey: audioLocal.busyKey, ...audioNoticeView() });
  if (!audioPainted || audioPainted.box !== box || audioPainted.html !== html || box.dataset.state !== (known ? "known" : "unknown")) {
    box.dataset.state = known ? "known" : "unknown";
    box.innerHTML = html;
    audioPainted = { box, html };
  }
  syncSfxPanel();
  return true;
}

/** 记下一条本地提示句并显示到音频区(提交失败、宿主拒绝、没回执、小面输入不合法) */
function setAudioNotice(notice, isError = false) {
  audioLocal.notice = String(notice || "");
  audioLocal.noticeError = isError;
  paintAudioRow();
}

/** 一份快照落到音频区:记下宿主的错误句与本镜的音频态,重画 */
function applyAudioSnapshot(data) {
  const value = audioOfSnapshot(data, currentShotId(), current?.request?.chapter);
  audioHostError = typeof data?.audio?.error === "string" ? data.audio.error : "";
  audioLatest = value;
  paintAudioRow();
  return value;
}

/** 浮层开时、浮层内换镜后、音频动作收到回执后各拉一次(F10);期间已换镜=只回值不写。
 *  取数口可注入(showRequest 的 deps.fetchSnapshot;例里换替身)。 */
async function refreshAudioRow(fetchSnapshot = fetchReviewSnapshot) {
  const shotId = currentShotId();
  if (!shotId) return null;
  let data = null;
  try { data = await fetchSnapshot(); } catch (error) { data = null; }
  if (!root || currentShotId() !== shotId) return audioOfSnapshot(data, shotId, current?.request?.chapter);
  return applyAudioSnapshot(data);
}

/**
 * 页面 2 秒轮询交来的整份快照 → 音频区(W/stage-node.js 的 installQueuePoller 回调末尾派发)。
 * 没开浮层、或屏上不是单镜=直接返回(不取数、不碰 DOM)。
 * @returns {boolean} 是否重画了
 */
export function detailOnBridgeSnapshot(data) {
  if (!root) return false;
  if (!currentShotId() || !audioRowEl()) return false;
  applyAudioSnapshot(data);
  return true;
}

/** 「生成音效」小面正文(纯串;三个输入的值只经 .value 赋,初值见 SFX_DEFAULTS) */
function sfxPanelHTML() {
  return `
    <div class="dt-sfx-fields">
      <label class="dt-sfx-field"><span>音效描述</span><input type="text" class="dt-sfx-input" data-audio-field="prompt" aria-label="音效描述"></label>
      <label class="dt-sfx-field"><span>种子</span><input type="text" class="dt-sfx-input" data-audio-field="seed" inputmode="numeric" aria-label="种子"></label>
      <label class="dt-sfx-field"><span>秒数</span><input type="text" class="dt-sfx-input" data-audio-field="seconds" inputmode="decimal" aria-label="秒数"></label>
    </div>
    <div class="dt-sfx-actions">
      <button type="button" class="dt-btn dt-btn--act" data-audio-act="sfx-run">生成并绑定</button>
      <button type="button" class="dt-btn dt-btn--act" data-audio-act="sfx-cancel">取消</button>
    </div>`;
}

/** 小面的忙态(等回执期间两枚键都禁用,「生成并绑定」置「处理中…」;照旧页对话框) */
function syncSfxPanel() {
  const panel = sfxPanelEl();
  if (!panel) return;
  const busy = audioLocal.busyKey === "sfx-run";
  for (const button of panel.querySelectorAll("button[data-audio-act]")) {
    button.disabled = busy;
    if (button.getAttribute("data-audio-act") === "sfx-run") button.textContent = busy ? "处理中…" : "生成并绑定";
  }
}

/** 开小面(画布本地,不过桥、不取数):音频区根后面的一个块,每次开从默认值起。开了就滚进视野(1214
 *  首屏可达):调用点=小面自己的 scrollIntoView(测试环境没实现它,例里在元素原型上换替身;缺席不滚不抛)。
 *  取居中——吸底的动作行盖着信息列底边,贴底对齐会把小面下沿(「生成并绑定」那一行)压在它底下 */
function openSfxPanel() {
  const box = audioRowEl();
  if (!box || sfxPanelEl()) return false;
  const panel = document.createElement("div");
  panel.className = "dt-sfx";
  panel.innerHTML = sfxPanelHTML();
  for (const input of panel.querySelectorAll("[data-audio-field]")) {
    input.value = SFX_DEFAULTS[input.getAttribute("data-audio-field")] ?? "";
  }
  box.parentNode.insertBefore(panel, box.nextSibling);
  setAudioNotice("");
  panel.scrollIntoView?.({ block: "center" });
  return true;
}

/** 关小面(「取消」键;浮层重渲或换镜时随内容一起没了,只住 DOM 的输入随之清掉)。小面的提示句
 *  (输入不合法、宿主的错)跟着小面走:关了就清 */
function closeSfxPanel() {
  const panel = sfxPanelEl();
  if (!panel) return false;
  panel.remove();
  setAudioNotice("");
  return true;
}

/** 小面某个输入框的现值 */
function readSfxField(key) {
  for (const input of sfxPanelEl()?.querySelectorAll("[data-audio-field]") || []) {
    if (input.getAttribute("data-audio-field") === key) return String(input.value ?? "");
  }
  return "";
}

/** 页面暂存(结构化载荷,不走 note 编码)→ saveId */
async function stashShotSfx(payload) {
  const response = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/stage/shot-sfx`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data?.saveId !== "string" || !data.saveId) throw new Error(sidecarError(data, response.status));
  return data.saveId;
}

/**
 * 音频区一次「过桥 + 等回执 + 重拉快照」。唯一发起点=用户本人点击(onRootClick 的音频键分支)。
 *  等回执期间那一枚键置「处理中…」并禁用;回执到=宿主已执行(不留提示)或宿主已拒绝(回执句进
 *  提示行);超时=如实「没有回执」。提交期间换镜=不往别镜的音频区上写(同件人审写路的守卫)。
 * @returns {Promise<boolean>} 是否已提交
 */
async function runAudioAction(act, kind, note = "", stash = null) {
  const request = current?.request || {};
  const shotId = currentShotId();
  if (!shotId || !request.projectId || !request.chapter) {
    setAudioNotice(AUDIO_UNBOUND_HINT, true);
    return false;
  }
  const gone = () => currentShotId() !== shotId;
  syncAudioLocal();
  audioLocal.busyKey = act;
  setAudioNotice("");
  let receiptNote = "";
  let submittedAt = 0;
  try {
    if (stash) receiptNote = await stashShotSfx(stash);
    submittedAt = Date.now();
    await postActionAwaitable(kind, receiptNote || note, request.projectId, request.chapter);
  } catch (error) {
    if (audioLocal.busyKey === act) audioLocal.busyKey = "";
    if (!gone()) setAudioNotice(`提交失败(${readableBridgeError(error)})`, true);
    return false;
  }
  let receipt = null;
  try {
    // note 每次都不同的(生成,note=暂存 saveId)按 note 认;其余三种 note 会重复,按提交时刻认
    receipt = await waitForActionReceipt(kind, submittedAt, { ...audioReceiptOptions, note: receiptNote });
  } catch (error) {
    receipt = null;
  }
  if (!gone()) {
    audioLocal.busyKey = "";
    setAudioNotice(!receipt ? AUDIO_NO_RECEIPT_HINT
      : receipt.ok !== true ? `宿主已拒绝:${receipt.message || "未知原因"}` : "", receipt !== null && receipt.ok !== true);
  }
  await refreshAudioRow();
  return true;
}

/** 「生成并绑定」(小面唯一发起点=用户本人点击):三个输入照旧页对话框的判法本地校验——提示词
 *  去空白非空、种子是整数、秒数是正数(不换算、不封顶:封顶在宿主);不过=不发,回那句。 */
function submitSfxGenerate() {
  const prompt = readSfxField("prompt");
  const seed = Number.parseInt(readSfxField("seed"), 10);
  const seconds = Number.parseFloat(readSfxField("seconds"));
  const problem = prompt.trim() === "" ? "请输入音效描述"
    : !Number.isInteger(seed) ? "种子必须是整数"
      : !Number.isFinite(seconds) || seconds <= 0 ? "时长必须是正数" : "";
  if (problem) {
    setAudioNotice(problem, true);
    return Promise.resolve(false);
  }
  return runAudioAction("sfx-run", "shot-sfx-generate", "", {
    projectId: current?.request?.projectId, episodeId: current?.request?.chapter,
    shotId: currentShotId(), prompt, seed, seconds,
  });
}

/** 音频区的键:两枚本地的(开小面、关小面,不过桥);「生成并绑定」经暂存发 shot-sfx-generate;
 *  导入、重试、取消三枚直发桥动作,note 是镜 id */
function handleAudioAct(act) {
  if (act === "sfx-generate") return openSfxPanel();
  if (act === "sfx-cancel") return closeSfxPanel();
  if (act === "sfx-run") {
    void submitSfxGenerate();
    return undefined;
  }
  const kind = AUDIO_ACTION_KINDS[act];
  if (kind) void runAudioAction(act, kind, currentShotId());
  return undefined;
}

/** 测试注入面:等回执的参数(超时、间隔、睡眠;生产恒用 waitForActionReceipt 的缺省,本件不改) */
export function setAudioReceiptOptionsForTests(options) {
  audioReceiptOptions = options && typeof options === "object" ? { ...options } : {};
}

export async function showRequest(request, deps = {}) {
  // 可注入缝(F-3b 行为例用):渲染与取数可替换;生产恒走真函数
  const render = deps.renderShell || renderShell;
  const fetchDetail = deps.fetchShotDetail || fetchShotDetail;
  // 回得去的清单(F-3b):本请求若从清单下钻(清单行点进单镜,或载荷行无 id 走对齐兜底
  // chapterShots+needAlign),先把「清单」接过来存成 degradeHTML——降级清单已渲染的 HTML,
  // 或现清单数据经 chapterListHTML 的回放;下钻失败时失败面据此给「返回镜清单」(回放不复取,
  // 引擎不可达时也回得去)。新开其它模式即清。
  const carry = request.mode === "shot" || request.needAlign === true;
  const returnHTML = carry ? listReturnHTML(current) : "";
  current = {
    request,
    listData: current?.listData || null,
    degradeHTML: returnHTML || null,
    shot: request.mode === "shot" ? (current?.shot || null) : null, // 对比浮层的配对数据源
  };
  const sub = request.chapter || "";
  render(TITLES[request.mode] || "详情", sub, loadingHTML());
  try {
    if (request.mode === "chapterTable") {
      // 1201 第三期 T1:整章 16 列一次取;失败四级降级(loadChapterTableView)
      const view = await loadChapterTableView(request, deps);
      if (view.view === "table") {
        tableState = { data: view.table, sort: null, selectedId: "", seq: 0 };
        render(TITLES.chapterTable, sub,
          chapterSplitHTML(view.html, ""), { flush: true });
        return true;
      }
      tableState = null;
      // 降级=现清单模式:下钻/返回走既有链路(mode 切 chapterShots)
      current.request = { ...request, mode: "chapterShots", needAlign: false, fromList: false };
      current.listData = view.list;
      current.degradeHTML = view.view === "error" ? null : view.html;
      render(TITLES.chapterShots, sub, view.html);
      return view.view !== "error";
    }
    if (request.mode === "chapterShots") {
      const data = await fetchDetail(
        { project: request.projectId, chapter: request.chapter });
      current.listData = data;
      if (request.needAlign) {
        const rowCount = request.rowCount
          || (request.payload?.tableRows || request.payload?.tiles || []).length;
        const id = alignShotId(data, rowCount, request.alignIndex);
        // 对上镜=从清单下钻(fromList):单镜详情带「返回镜清单」、读取失败也有返回钮
        if (id) return showRequest({ ...request, mode: "shot", shotId: id, needAlign: false, fromList: true });
        const html = chapterListHTML(data, { mismatch: data.count !== rowCount });
        // 1203 评审①(返回钮边界残留):本次请求自己渲染出一份清单=屏上这份就是用户刚才看到的,
        // 回得去的清单同步成这份已渲染 HTML。此前 degradeHTML 仍是入口那份旧载荷清单(引擎在
        // 浮层开着时恢复→对不上镜渲染出行数不同的新清单),从新清单下钻再点返回,回到的是屏上
        // 从没显示过的旧清单。
        current.degradeHTML = html;
        render(TITLES.chapterShots, sub, html);
        return true;
      }
      render(TITLES.chapterShots, sub, chapterListHTML(data));
      return true;
    }
    if (request.mode === "shot") {
      const data = await fetchDetail({
        project: request.projectId, chapter: request.chapter,
        shot_id: request.shotId,
      });
      const back = request.fromList && (current.listData || current.degradeHTML) ? "list" : "";
      current.shot = data.shot || null;
      render(TITLES.shot, sub, shotPaneHTML(data.shot, back), { flush: true });
      void refreshReviewBar(); // 人审态:浮层开时自拉一次(F10)
      void refreshAudioRow(deps.fetchSnapshot); // 音频区:同上(渲染出的是未知态,取到快照后重画)
      return true;
    }
    if (request.mode === "asset") {
      const assets = request.payload?.assets || [];
      const asset = request.assetName
        ? assets.find((a) => a.name === request.assetName) : null;
      render(TITLES.asset, "", request.assetName
        ? assetHTML(asset) : assetOverviewHTML(request.payload));
      return true;
    }
    if (request.mode === "workbench") {
      render(TITLES.workbench, "", workbenchHTML(request.payload));
      return true;
    }
    return false;
  } catch (error) {
    // F-3(1202 晚整改)+F-3b(1203 真机复验整改):下钻读取失败——此前只认 mode==="shot" 且
    // degradeHTML 在场:载荷行无 id 走 chapterShots 对齐兜底时恒给空(真机未过),引擎取到清单
    // 后再停(清单数据在、降级 HTML 空)单镜失败面也无钮。现只要「有清单可回」(降级清单已渲染
    // 的 HTML,或现清单数据可经 chapterListHTML 回放)就给「返回镜清单」(回放不复取,引擎停时
    // 也回得去)+ 说人话的原因;没有清单可回(新开即失败)不给。
    const back = (request.mode === "shot" || request.needAlign === true) && listReturnHTML(current) ? "list" : "";
    render(TITLES[request.mode] || "详情", sub, shotLoadFailureHTML({ back, error }));
    return false;
  }
}

// ── 1201 第三期 T1:表格态交互(排序/左表右详情/返回;态只住内存)──────────

/** 表头点击排序:只重排 tbody 与 aria-sort,表内滚动位原样保留。 */
function applyTableSort(col) {
  if (!tableState || !root) return false;
  tableState.sort = nextSort(tableState.sort, col);
  for (const th of root.querySelectorAll("th[data-sort]")) {
    th.setAttribute("aria-sort", ariaSortOf(tableState.sort, Number(th.getAttribute("data-sort"))));
  }
  const body = root.querySelector('[data-live="shot-table-body"]');
  if (body) body.innerHTML = tableRowsHTML(tableState.data, tableState.sort, tableState.selectedId);
  return true;
}

function ensureTablePane() {
  const split = root?.querySelector?.(".dt-split");
  if (!split) return null;
  let pane = split.querySelector('[data-live="shot-pane"]');
  if (!pane) {
    pane = document.createElement("div");
    pane.className = "dt-split-right";
    pane.setAttribute("data-live", "shot-pane");
    split.append(pane);
  }
  split.classList.remove("dt-split--only");
  return pane;
}

function markSelectedRow(shotId) {
  for (const tr of root.querySelectorAll("tr[data-shot-id]")) {
    const hit = Boolean(shotId) && tr.getAttribute("data-shot-id") === shotId;
    tr.classList.toggle("is-selected", hit);
    if (hit) tr.setAttribute("aria-selected", "true");
    else tr.removeAttribute("aria-selected");
  }
}

/**
 * 表格态点行=左表右详情:表不动(排序/滚动位保留),右栏原位填充单镜详情。
 * 来路请求已过 resolveDetailRequest 单源(onRootClick);无表格态=回落整页
 * 单镜(清单链路同款)。
 */
async function showTableSelection(next) {
  const pane = tableState ? ensureTablePane() : null;
  if (!pane || !tableState) {
    showRequest(next);
    return true;
  }
  const token = ++tableState.seq;
  tableState.selectedId = next.shotId;
  markSelectedRow(next.shotId);
  pane.innerHTML = loadingHTML();
  try {
    const data = await fetchShotDetail({
      project: next.projectId, chapter: next.chapter, shot_id: next.shotId,
    });
    if (!tableState || tableState.seq !== token) return true; // 已换行/已返回:过期回包丢弃
    current.shot = data.shot || null;
    pane.innerHTML = shotPaneHTML(data.shot, "table");
    void refreshReviewBar(); // 人审态:开浮层时自拉一次(F10)
    void refreshAudioRow(); // 音频区:浮层内换镜后自拉一次
  } catch (error) {
    if (!tableState || tableState.seq !== token) return true;
    pane.innerHTML = errorHTML(readableLoadError(error)); // 引擎停=说人话,不吐裸 Failed to fetch
  }
  return true;
}

/** 返回整章表:右栏撤下、选中行清、在途单镜回包作废;表内滚动位原样保留。 */
function closeTableSelection() {
  if (!tableState || !root) return false;
  tableState.selectedId = "";
  tableState.seq += 1;
  markSelectedRow("");
  const split = root.querySelector(".dt-split");
  if (split) {
    split.querySelector('[data-live="shot-pane"]')?.remove();
    split.classList.add("dt-split--only");
  }
  return true;
}

/** 返回镜清单(「◀ 返回镜清单」钮的唯一处理;单镜详情与读取失败面同一个钮):回放内存里已有的
 *  清单——降级清单已渲染的 HTML,或现清单数据经 chapterListHTML(F-3b:两路都不复取,引擎停时
 *  也回得去;此前现清单那一路会重取,引擎停时返回即再败)。没有可回的清单=不渲、回 false。 */
export function returnToList(deps = {}) {
  const render = deps.renderShell || renderShell;
  const html = listReturnHTML(current);
  if (!current || !html) return false;
  current.request = { ...current.request, mode: "chapterShots", needAlign: false, fromList: false };
  current.shot = null;
  render(TITLES.chapterShots, current.request.chapter || "", html);
  return true;
}

function onRootClick(event) {
  const target = event.target;
  if (!target || !target.closest) return;
  // 遮罩空白/✕/Esc 关闭归统一壳(1128 二期 R4);此处只管内容动作
  // 1201 第三期 T1:表头点击排序(列下标=data-sort)
  const sortEl = target.closest("th[data-sort]");
  if (sortEl) {
    applyTableSort(Number(sortEl.getAttribute("data-sort")));
    return;
  }
  const actEl = target.closest("[data-act]");
  const act = actEl?.getAttribute("data-act") || "";
  if (act === "back-table") {
    closeTableSelection();
    return;
  }
  if (act === "back-list") {
    returnToList();
    return;
  }
  if (act === "shot-detail") {
    // 1128 N2 修复:清单行下钻必须过 resolveDetailRequest 单源分派(旧实现
    // 直拼对象进 showRequest 漏 mode——mode 停留 chapterShots,点行重渲清单,
    // 单镜详情进不去,真机两次实锤)。分派得 mode=shot+fromList=真,
    // 「◀ 返回镜清单」钮可回(current.listData 在清单态已缓存)。
    // 1203 评审②:行上的 data-idx 一并带进分派——载荷行无 id 走对齐兜底时 resolveDetailRequest
    // 拿它当 alignIndex(此前不带=恒 0;镜号从 1 起,永远对不上,行数相符也只渲染清单、进不去点的
    // 这一镜)。表格态与整页清单态同一分支,两条入口一致。
    const next = resolveDetailRequest({ ...(current?.request || {}),
      act: "shot-detail",
      shotId: actEl.getAttribute("data-shot-id") || "",
      idx: actEl.getAttribute("data-idx") || "" });
    // 1201 第三期 T1:表格态=左表右详情(右栏原位填充);清单态=整页单镜(既有)
    if (next && tableState && next.mode === "shot") {
      void showTableSelection(next);
      return;
    }
    if (next) showRequest(next);
    return;
  }
  if (act === "asset-detail") {
    showRequest({ ...(current?.request || {}), kind: "assets", act: "asset-detail",
      assetName: actEl.getAttribute("data-asset-name") || null });
    return;
  }
  // 1201 第三期 T2:人审写路唯一发起点=用户本人点击(通过/驳回;1126 令)
  if (act === "storyboard-review") {
    void submitStoryboardReview(
      actEl.getAttribute("data-status") === "approved" ? "approved" : "rejected");
    return;
  }
  // 1201 第三期 T2(U-P7①):对比两帧/上一版本地直开画布内浮层(AC-T2-6:不再发
  // compare-frames/compare-video,宿主钩子零触达,App 窗口零弹出)
  if (act === "compare-local") {
    openCompare({
      mode: actEl.getAttribute("data-mode") || "frames",
      shot: current?.shot || null,
      sub: `${current?.request?.chapter || ""} ${current?.shot?.id || ""}`.trim(),
    });
    return;
  }
  if (act === "shot-video") {
    const video = window.DaoyanVideo;
    if (video?.open) video.open(actEl.getAttribute("data-url") || "",
      actEl.getAttribute("data-title") || "单镜视频回看");
    return;
  }
  // 1210 第五期第二段(WP-5):音频区的键(两枚本地开合小面不过桥;四枚过桥的走 runAudioAction)
  const audioAct = target.closest("[data-audio-act]");
  if (audioAct) {
    if (!audioAct.disabled) handleAudioAct(audioAct.getAttribute("data-audio-act") || "");
    return;
  }
  // 1120 单镜动作面:桥动作直发宿主(与节点按钮同通道,note=镜 id 编码)
  if (act === "bridge-action") {
    void submitBridgeAction(actEl.getAttribute("data-kind") || "",
      actEl.getAttribute("data-note") || "");
  }
}

/** 测试面:root 的 click 委托处理直调(openDetail 把 onRootClick 挂在内容宿主上;行为例给
 *  {target:{closest}} 替身即走真分派链,零 DOM——未开浮层时 renderShell 空转、取数走全局 fetch)。 */
export { onRootClick as handleRootClickForTests };

function onRootInput(event) {
  const target = event.target;
  if (!target || !target.closest) return;
  // 1201 第三期 T2:驳回原因输入→两钮可用性重算(驳回须原因);输入态不落盘(P0)
  if (target.closest('[data-live="review-reason"]')) syncReviewButtons();
}

function onRootChange(event) {
  const target = event.target;
  if (!target || !target.closest) return;
  // 1201 第三期 T2:人审勾选→两钮可用性重算(通过须勾选)
  if (target.closest('[data-live="review-single"]')) {
    syncReviewButtons();
    return;
  }
  const select = target.closest('select[data-act="audio-mix"]');
  if (select) {
    void submitBridgeAction("set-audio-mix",
      `${select.getAttribute("data-shot-id") || ""}|${select.value}`);
  }
}

/**
 * 开详情浮层(入口=stage-node wireActions/右键菜单;输入面同
 * resolveDetailRequest)。分派失败(真文档型等)=false 不浮层。
 */
export function openDetail(input) {
  const request = resolveDetailRequest(input);
  if (!request) return false;
  if (typeof document === "undefined") return false;
  ensureStyles();
  if (!root) {
    root = document.createElement("div");
    root.addEventListener("click", onRootClick);
    // 1120 单镜动作面:混音下拉走 change(select 点击不选值)
    root.addEventListener("change", onRootChange);
    // 1201 第三期 T2:人审原因输入走 input(逐字重算两钮可用性)
    root.addEventListener("input", onRootInput);
  }
  if (!requireCtx(request)) return true;
  void showRequest(request);
  return true;
}
