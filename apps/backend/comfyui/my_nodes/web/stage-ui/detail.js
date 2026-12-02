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

export function shotHTML(shot) {
  const columns = Array.isArray(shot?.columns) ? shot.columns : [];
  const rows = columns.map(([label, value]) => `
    <div class="dt-col"><dt>${esc(label)}</dt><dd>${
      MD_COLUMNS.has(label) && value ? renderMarkdown(String(value))
        : esc(value ?? "—")}</dd></div>`).join("");
  const image = shot?.imageUrl
    ? `<img class="dt-shot-img" src="${esc(shot.imageUrl)}" alt="分镜图"
         onerror="this.style.display='none'">` : "";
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
  const actBtn = (kind, label, note, title) => `
      <button type="button" class="dt-btn dt-btn--act" data-act="bridge-action"
        data-kind="${esc(kind)}" data-note="${esc(note)}"${title ? ` title="${esc(title)}"` : ""}>${esc(label)}</button>`;
  const actions = shot?.id ? `
    <div class="dt-act-row">
      ${actBtn("open-shot-image", "进入图工作流", shotId, "打开本镜图片工作流(编辑/生成)")}
      ${actBtn("generate-shot-image", "重出本镜", shotId, "重出本镜画面(当前画面入库为历史版本)")}
      ${shot?.videoUrl ? actBtn("keyframe-extract", "存为关键帧", `${shotId}|single|0`, "当前画面存为本镜关键帧") : ""}
      ${shot?.videoUrl ? actBtn("keyframe-extract", "自动抽帧", `${shotId}|uniform|3`, "均匀抽 3 帧回灌关键帧") : ""}
      ${actBtn("compare-frames", "对比两帧", shotId, "左右对比本镜第 1、2 帧关键帧")}
      ${actBtn("compare-video", "对比上一版", shotId, "当前版与上一版并排对比")}
      ${shot?.videoUrl ? `
      <label class="dt-mix"><span>混音</span>
        <select class="dt-select" data-act="audio-mix" data-shot-id="${shotId}">
          <option value="h3-baked"${shot?.audioMix === "h3-baked" ? " selected" : ""}>用片内声</option>
          <option value="tts-stack"${(shot?.audioMix ?? "tts-stack") === "tts-stack" ? " selected" : ""}>配音主导</option>
          <option value="mixed"${shot?.audioMix === "mixed" ? " selected" : ""}>双层混音</option>
        </select></label>` : ""}
    </div>` : "";
  return `
    <div class="dt-shot">
      <div class="dt-shot-head"><b>#${String(columns.find(([l]) => l === "镜号")?.[1] ?? "").padStart(2, "0")}</b>
        <code>${esc(shot?.id || "")}</code>${badges ? `<span class="dt-badges">${badges}</span>` : ""}</div>
      ${image}
      <dl class="dt-cols">${rows}</dl>
      ${video}
      ${actions}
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
  if (!parts.length) return `<div class="dt-empty">暂无轨道/队列数据（载荷直渲分支）</div>`;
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
.dt-shot-img{width:100%;max-height:320px;object-fit:contain;border-radius:10px;
  background:rgba(0,0,0,.35);margin-bottom:12px;border:1px solid rgba(110,168,254,.2);}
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
.dt-act-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:10px;}
.dt-act-row .dt-btn{margin-top:0;height:26px;padding:0 10px;font-size:var(--my-fs-secondary);}
.dt-mix{display:inline-flex;align-items:center;gap:5px;margin-left:auto;
  font-size:var(--my-fs-secondary);color:rgba(160,172,190,.85);}
.dt-select{pointer-events:auto;cursor:pointer;font-weight:600;font-size:var(--my-fs-secondary);font-family:inherit;color:rgba(226,232,242,.92);
  background:rgba(110,168,254,.1);border:1px solid rgba(110,168,254,.35);
  border-radius:6px;padding:4px 6px;height:26px;}
.dt-act-status{margin-top:8px;font-size:var(--my-fs-secondary);color:rgba(160,172,190,.8);min-height:14px;}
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
.dt-split-right{min-height:0;min-width:0;overflow:auto;padding-left:4px;}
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
let current = null; // {request, listData, degradeHTML}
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

function bridgeConfig() {
  const win = typeof window !== "undefined" ? window : null;
  const injected = {
    bridgeUrl: String((win && (win.MY_BRIDGE_URL || win.MANYING_BRIDGE_URL)) || ""),
    bridgeToken: String((win && (win.MY_BRIDGE_TOKEN || win.MANYING_BRIDGE_TOKEN)) || ""),
  };
  if (injected.bridgeUrl && injected.bridgeToken) return Promise.resolve(injected);
  if (!bridgeConfigPromise) {
    bridgeConfigPromise = fetch("/my_bridge/config")
      .then((response) => (response.ok ? response.json() : {}))
      .then((config) => ({
        bridgeUrl: injected.bridgeUrl || String(config?.bridgeUrl || ""),
        bridgeToken: injected.bridgeToken || String(config?.bridgeToken || ""),
      }))
      .catch(() => injected);
  }
  return bridgeConfigPromise;
}

// 令牌陈旧自愈(bridge-action.js bridgeFetch 同款):401/403=陈旧指纹 →
// 作废缓存 → 重取 → 重试一次(POST 重放安全:403=请求被拒未执行)。
function invalidateBridgeConfig() { bridgeConfigPromise = null; }

async function bridgePost(url, init = {}) {
  const doFetch = async () => {
    const { bridgeToken } = await bridgeConfig();
    const headers = new Headers(init.headers || {});
    headers.set("X-Manying-Image-Token", bridgeToken);
    return fetch(url, { ...init, headers });
  };
  let response = await doFetch();
  if (response.status === 401 || response.status === 403) {
    invalidateBridgeConfig();
    response = await doFetch();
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

/** 单镜详情正文(清单下钻整页与表格右栏共用一份;返回钮按来路)。 */
function shotPaneHTML(shot, back) {
  const backHTML = back === "table"
    ? `<button type="button" class="dt-back" data-act="back-table">◀ 返回整章表</button>`
    : (back === "list"
      ? `<button type="button" class="dt-back" data-act="back-list">◀ 返回镜清单</button>` : "");
  return `${backHTML}${shotHTML(shot)}<div class="dt-act-status" data-live="act-status"></div>`;
}

async function showRequest(request) {
  // degradeHTML(降级清单的已渲染 HTML)只随下钻进单镜时带过去——返回清单
  // 回放它不复取(引擎不可达时也回得去);新开其它模式即清
  current = {
    request,
    listData: current?.listData || null,
    degradeHTML: request.mode === "shot" ? (current?.degradeHTML || null) : null,
  };
  const sub = request.chapter || "";
  renderShell(TITLES[request.mode] || "详情", sub, loadingHTML());
  try {
    if (request.mode === "chapterTable") {
      // 1201 第三期 T1:整章 16 列一次取;失败四级降级(loadChapterTableView)
      const view = await loadChapterTableView(request);
      if (view.view === "table") {
        tableState = { data: view.table, sort: null, selectedId: "", seq: 0 };
        renderShell(TITLES.chapterTable, sub,
          chapterSplitHTML(view.html, ""), { flush: true });
        return true;
      }
      tableState = null;
      // 降级=现清单模式:下钻/返回走既有链路(mode 切 chapterShots)
      current.request = { ...request, mode: "chapterShots", needAlign: false, fromList: false };
      current.listData = view.list;
      current.degradeHTML = view.view === "error" ? null : view.html;
      renderShell(TITLES.chapterShots, sub, view.html);
      return view.view !== "error";
    }
    if (request.mode === "chapterShots") {
      const data = await fetchShotDetail(
        { project: request.projectId, chapter: request.chapter });
      current.listData = data;
      if (request.needAlign) {
        const rowCount = request.rowCount
          || (request.payload?.tableRows || request.payload?.tiles || []).length;
        const id = alignShotId(data, rowCount, request.alignIndex);
        if (id) return showRequest({ ...request, mode: "shot", shotId: id, needAlign: false });
        renderShell(TITLES.chapterShots, sub,
          chapterListHTML(data, { mismatch: data.count !== rowCount }));
        return true;
      }
      renderShell(TITLES.chapterShots, sub, chapterListHTML(data));
      return true;
    }
    if (request.mode === "shot") {
      const data = await fetchShotDetail({
        project: request.projectId, chapter: request.chapter,
        shot_id: request.shotId,
      });
      const back = request.fromList && (current.listData || current.degradeHTML) ? "list" : "";
      renderShell(TITLES.shot, sub, shotPaneHTML(data.shot, back));
      return true;
    }
    if (request.mode === "asset") {
      const assets = request.payload?.assets || [];
      const asset = request.assetName
        ? assets.find((a) => a.name === request.assetName) : null;
      renderShell(TITLES.asset, "", request.assetName
        ? assetHTML(asset) : assetOverviewHTML(request.payload));
      return true;
    }
    if (request.mode === "workbench") {
      renderShell(TITLES.workbench, "", workbenchHTML(request.payload));
      return true;
    }
    return false;
  } catch (error) {
    renderShell(TITLES[request.mode] || "详情", sub, errorHTML(error?.message));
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
    pane.innerHTML = shotPaneHTML(data.shot, "table");
  } catch (error) {
    if (!tableState || tableState.seq !== token) return true;
    pane.innerHTML = errorHTML(error?.message);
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
    // 降级清单态:回放已渲染清单(不复取——引擎不可达时也回得去)
    if (current?.degradeHTML) {
      renderShell(TITLES.chapterShots, current.request.chapter || "", current.degradeHTML);
      return;
    }
    if (current?.listData) {
      showRequest({ ...current.request, mode: "chapterShots",
        needAlign: false, fromList: false });
    }
    return;
  }
  if (act === "shot-detail") {
    // 1128 N2 修复:清单行下钻必须过 resolveDetailRequest 单源分派(旧实现
    // 直拼对象进 showRequest 漏 mode——mode 停留 chapterShots,点行重渲清单,
    // 单镜详情进不去,真机两次实锤)。分派得 mode=shot+fromList=真,
    // 「◀ 返回镜清单」钮可回(current.listData 在清单态已缓存)。
    const next = resolveDetailRequest({ ...(current?.request || {}),
      act: "shot-detail",
      shotId: actEl.getAttribute("data-shot-id") || "" });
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
  if (act === "shot-video") {
    const video = window.DaoyanVideo;
    if (video?.open) video.open(actEl.getAttribute("data-url") || "",
      actEl.getAttribute("data-title") || "单镜视频回看");
    return;
  }
  // 1120 单镜动作面:桥动作直发宿主(与节点按钮同通道,note=镜 id 编码)
  if (act === "bridge-action") {
    void submitBridgeAction(actEl.getAttribute("data-kind") || "",
      actEl.getAttribute("data-note") || "");
  }
}

function onRootChange(event) {
  const target = event.target;
  if (!target || !target.closest) return;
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
  }
  if (!requireCtx(request)) return true;
  void showRequest(request);
  return true;
}
