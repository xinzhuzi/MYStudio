// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 画布内「章节音频」面板(stage-ui/chapter-audio,第五期第二段 WP-4;AC-21.1 / 21.2 / 21.5)。
 *
 * 入口=后期制作节点「更多」与右键菜单的「章节音频」(stage-node.js 本地分派,不过桥);点开是
 * 统一壳的铺满面板。对照表 A01–A27 每项一枚键:导入背景音乐/环境声、本地生成(单发、出谱、
 * 按谱渲染、抽卡、翻唱)、候选绑定、绑定卡的七个数值与对白闪避四项。
 *
 * 纪律:
 *  - 画布只发意图:面板发的动作与暂存件里不带文件路径(详设 §3.2);选文件、生成、存盘全在宿主。
 *    导入与清空抽卡结果、刷新资产、候选绑定、数值修改直接发桥动作;五种生成先暂存
 *    (歌词、谱文本不走 note),note=saveId。
 *  - 回执对号(详设 §3.5):note 每次都不同的(生成,note=saveId)按 note 认;其余八种 note 会重复,
 *    一律按提交时刻认。等到或超时都立刻再读一次快照;等的时候把那枚键置「处理中…」。
 *  - 状态回画布走快照:开面板读一次,开着时由页面 2 秒单例轮询把整份快照交到
 *    chapterAudioOnSnapshot(本件零定时器)。
 *  - 零浏览器持久化:文本域、下拉、碰过没都只住画布内存,关面板即清(例外见采谱规则)。
 *  - 零 ComfyUI import(原生 ES Module;node 可直跑)。
 *
 * 三族标记(逐行对照见详设 §3.11;标记名是内部说法,可以带 bgm):动作键、输入控件、只读显示件。
 * 给人看的字另算:写「背景音乐」「对白闪避」「压低量 / 起压 / 释放」,不写内部词。
 */
import { esc } from "./common.js";
import { open as overlayOpen, close as overlayClose } from "./overlay.js";
import { BRIDGE_URL, bridgeFetch, postActionAwaitable } from "../bridge-action.js";
// 回执对号骨架住 detail.js(与读回快照同件;它自带有界的按秒重试,本件不再另起)
import { waitForActionReceipt } from "./detail.js";

/** 本件在统一壳里的层 id */
export const CHAPTER_AUDIO_LAYER_ID = "my-stage-chapter-audio";

const STYLES = `
.ca-root{display:flex;flex-direction:column;gap:14px;max-width:1120px;
  font-size:var(--my-fs-body);line-height:1.7;}
.ca-sec{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;border:0;min-width:0;}
.ca-status{flex-direction:row;flex-wrap:wrap;align-items:baseline;gap:4px 14px;
  padding-bottom:10px;border-bottom:1px solid rgba(110,168,254,.18);}
.ca-status-text{font-weight:700;color:#9ec5fe;}
.ca-progress,.ca-hint{font-size:var(--my-fs-secondary);color:rgba(160,172,190,.88);}
.ca-error{padding:0;}
.ca-error[data-state="none"]{display:none;}
.ca-error p{margin:0;font-size:var(--my-fs-secondary);color:#e06c75;}
.ca-row{display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;gap:8px 10px;}
.ca-gen,.ca-card{padding:12px 14px;border-radius:10px;border:1px solid rgba(110,168,254,.22);
  background:rgba(255,255,255,.03);}
.ca-subtitle,.ca-card-head{font-size:var(--my-fs-secondary);font-weight:700;color:#f5cd6d;}
.ca-field{display:flex;flex-direction:column;gap:4px;min-width:0;}
/* 弹性行里的内联字段(张数、参考曲两个下拉):不伸长,宽度跟内容走;下拉最长 480px——
   参考曲的选项是资产名,长文件名不至于把下拉拉成一整行、把旁边的键挤到下一行 */
.ca-row>.ca-field--inline{flex:0 1 auto;}
.ca-row>.ca-field--inline .ca-select{max-width:480px;}
.ca-label{font-size:var(--my-fs-secondary);color:rgba(160,172,190,.88);}
.ca-textarea{pointer-events:auto;box-sizing:border-box;width:100%;resize:vertical;outline:none;
  padding:8px 10px;border-radius:8px;font-weight:400;font-family:inherit;
  font-size:var(--my-fs-body);line-height:1.6;color:rgba(235,240,248,.92);
  background:rgba(0,0,0,.3);border:1px solid rgba(110,168,254,.35);white-space:pre-wrap;overflow-wrap:anywhere;}
.ca-mono{font-family:var(--font-mono,ui-monospace,Menlo,monospace);font-size:var(--my-fs-secondary);}
.ca-textarea:focus,.ca-select:focus,.ca-input:focus{border-color:rgba(110,168,254,.7);}
.ca-btn{pointer-events:auto;cursor:pointer;font-weight:600;font-size:var(--my-fs-secondary);font-family:inherit;
  height:30px;padding:0 14px;border-radius:8px;color:#9ec5fe;
  background:rgba(110,168,254,.13);border:1px solid rgba(110,168,254,.4);}
.ca-btn:hover{background:rgba(110,168,254,.22);}
.ca-btn--ghost{color:rgba(226,232,242,.85);background:transparent;border-color:rgba(160,172,190,.35);}
.ca-btn:disabled{opacity:.38;cursor:not-allowed;}
.ca-select,.ca-input{pointer-events:auto;box-sizing:border-box;height:30px;outline:none;
  padding:0 8px;border-radius:8px;font-family:inherit;font-size:var(--my-fs-secondary);
  color:rgba(235,240,248,.92);background:rgba(0,0,0,.3);border:1px solid rgba(110,168,254,.35);}
.ca-select option{color:#0b0f16;background:#e8edf5;}
.ca-select:disabled,.ca-input:disabled,.ca-textarea:disabled{opacity:.55;cursor:not-allowed;}
.ca-candidates{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-radius:8px;
  border:1px dashed rgba(110,168,254,.3);background:rgba(0,0,0,.18);}
.ca-candidate{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;}
.ca-candidate-name{font-family:var(--font-mono,ui-monospace,Menlo,monospace);
  font-size:var(--my-fs-secondary);color:rgba(226,232,242,.9);overflow-wrap:anywhere;}
.ca-card-head{font-size:var(--my-fs-body);}
.ca-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px 12px;}
.ca-check-row{display:flex;flex-direction:row;align-items:center;gap:8px;
  font-size:var(--my-fs-secondary);color:rgba(160,172,190,.88);}
.ca-check{pointer-events:auto;accent-color:#9ec5fe;}
.ca-preview-box{padding:8px 10px;border-radius:8px;border:1px solid rgba(110,168,254,.22);
  background:rgba(0,0,0,.18);}
.ca-preview-cap{margin-bottom:4px;font-size:var(--my-fs-minor);color:rgba(160,172,190,.78);}
.ca-preview{overflow-x:auto;color:#e8edf5;}
`;

function ensureStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("my-stage-chapter-audio-styles")) return;
  const style = document.createElement("style");
  style.id = "my-stage-chapter-audio-styles";
  style.textContent = STYLES;
  document.head.append(style);
}

// ── 纯函数面 ─────────────────────────────────────────────────────────────

const ROLE_LABELS = { bgm: "背景音乐", ambience: "环境声" };
/** 数值修改认的十一个载荷键(详设 §3.5 的表;点路径的平铺键) */
const UPDATE_KEYS = new Set([
  "sourceStart", "chapterStart", "duration", "volume", "fadeIn", "fadeOut", "envelopeGain",
  "ducking.enabled", "ducking.reductionDb", "ducking.attackMs", "ducking.releaseMs",
]);
const BATCH_COUNTS = [2, 4, 8];
const STYLE_HINT = "请先填写风格描述";
const COVER_STYLE_HINT = "请先填写翻唱新风格描述";
const NO_ASSET_HINT = "请先选择翻唱参考曲";
const UNBOUND_HINT = "此工作流未绑定来源项目与章节，请从漫影项目重新打开后再执行";
const NO_RECEIPT_HINT = "已提交，宿主还没有回执；处理结果稍后会更新到这里的显示";

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const listOf = (value) => (Array.isArray(value) ? value.filter((item) => isObject(item)) : []);
const textOf = (value, fallback = "") => (typeof value === "string" ? value : fallback);
const numOf = (value, fallback = 0) => (typeof value === "number" || typeof value === "string") && value !== ""
  && Number.isFinite(Number(value)) ? Number(value) : fallback;

/** 快照里的 audio 块 → 渲染用的现态。缺键、类型不对的段一律按缺省算(入参整个缺席=未知态:
 *  旧宿主不带这个块,或宿主当前不在本章)。只读认白名单里的键,宿主多给的一概不带进输出。 */
function normalize(state) {
  const source = isObject(state) ? state : {};
  const batch = isObject(source.batch) ? source.batch : {};
  const score = isObject(source.score) ? source.score : {};
  const cover = isObject(source.cover) ? source.cover : {};
  const seconds = (value) => {
    const parsed = numOf(value, Number.NaN);
    return Number.isFinite(parsed) ? parsed : null;
  };
  return {
    manifestReady: source.manifestReady === true,
    revision: Number.isFinite(numOf(source.revision, Number.NaN)) ? numOf(source.revision) : null,
    status: textOf(source.status, "未读取"),
    error: textOf(source.error),
    busy: source.busy === true,
    bindings: listOf(source.bindings).slice(0, 4).map((binding) => {
      const ducking = isObject(binding.ducking) ? binding.ducking : {};
      return {
        role: textOf(binding.role),
        sourceStartUs: numOf(binding.sourceStartUs),
        chapterStartUs: numOf(binding.chapterStartUs),
        durationUs: numOf(binding.durationUs),
        volume: numOf(binding.volume),
        fadeInUs: numOf(binding.fadeInUs),
        fadeOutUs: numOf(binding.fadeOutUs),
        envelopeGain: numOf(binding.envelopeGain, 1),
        duckingEnabled: ducking.enabled === true,
        duckingReductionDb: numOf(ducking.reductionDb),
        duckingAttackUs: numOf(ducking.attackUs),
        duckingReleaseUs: numOf(ducking.releaseUs),
      };
    }),
    generating: isObject(source.generating)
      ? { mode: textOf(source.generating.mode), message: textOf(source.generating.message) } : null,
    batch: {
      phase: textOf(batch.phase, "idle"),
      total: numOf(batch.total),
      done: numOf(batch.done),
      candidates: listOf(batch.candidates).slice(0, 8).map((candidate, index) => ({
        index: numOf(candidate.index, index + 1),
        filename: textOf(candidate.filename),
        durationSeconds: seconds(candidate.durationSeconds),
        seed: numOf(candidate.seed),
      })),
    },
    score: {
      phase: textOf(score.phase, "idle"),
      abcText: typeof score.abcText === "string" ? score.abcText : null,
      error: textOf(score.error),
    },
    cover: {
      phase: textOf(cover.phase, "idle"),
      assets: listOf(cover.assets).slice(0, 200).map((asset) => ({ id: textOf(asset.id), name: textOf(asset.name) })),
      selectedAssetId: textOf(cover.selectedAssetId),
      error: textOf(cover.error),
    },
    defaults: isObject(source.defaults) ? source.defaults : null,
  };
}

/** 画布本地态的读法:open=生成面板展开(对照 A04 / A08),abcText=本地谱文本,scoreCleared=清空过乐谱 */
function normalizeLocal(local) {
  const source = isObject(local) ? local : {};
  const count = Number(source.count);
  return {
    open: source.open === true,
    abcText: textOf(source.abcText),
    editingScore: source.touched?.abcText === true,
    scoreCleared: source.scoreCleared === true,
    foreign: source.foreign === true,
    busy: textOf(source.busy),
    notice: textOf(source.notice),
    count: BATCH_COUNTS.includes(count) ? count : 4,
    assetId: textOf(source.assetId, null),
  };
}

/** null 表示还没动过下拉框；主动选空或选项失效时不能退回宿主的旧曲。 */
function selectedAssetId(s, ui) {
  const id = ui.assetId ?? s.cover.selectedAssetId;
  return s.cover.assets.some((asset) => asset.id === id) ? id : "";
}

/** 动作键标签=写死的标记 + 这一段(禁用态与「处理中…」文案) */
const actTail = (busyKey, label, disabled, ui) => `${disabled || ui.busy === busyKey ? " disabled" : ""}>${
  ui.busy === busyKey ? "处理中…" : esc(label)}</button>`;
/** 数值输入=写死的标记 + 这段(值、步进与禁用态) */
const numTail = (value, attrs, locked) => ` value="${value}"${attrs}${locked ? " disabled" : ""}>`;

function statusHTML(s, ui) {
  const head = ui.foreign
    ? "宿主当前不在本章，音频状态未知"
    : `${s.status.trim() || "未读取"}${s.revision !== null ? ` · 第 ${s.revision} 版` : ""} · 共 ${s.bindings.length} 条`;
  const notes = [];
  if (s.generating) notes.push(s.generating.message || "生成中…");
  if (s.score.phase === "scoring") notes.push("出谱中（秒到分钟级）…");
  if (s.score.phase === "rendering") notes.push("按谱渲染中（整曲分钟级）…");
  if (s.batch.phase === "generating") notes.push(`抽卡第 ${Math.min(s.batch.done + 1, s.batch.total)}/${s.batch.total} 首`);
  if (s.cover.phase === "generating") notes.push("翻唱生成中（记谱加重渲，分钟级）…");
  return `<section class="ca-sec ca-status" data-audio-part="status"><span class="ca-status-text" data-audio-ui="status">${esc(head)}</span>${
    notes.length ? `<span class="ca-progress">${esc(notes.join(" · "))}</span>` : ""}</section>`;
}

/** 错误行:本地的提示句与回执结果在前,其次是宿主给的错(章音频、出谱、翻唱三处) */
function errorHTML(s, ui) {
  const message = ui.notice || s.error || s.score.error || s.cover.error;
  return `<div class="ca-sec ca-error" data-audio-part="error" data-state="${message ? "error" : "none"}"><p data-audio-ui="error">${esc(message)}</p></div>`;
}

function importsHTML(s, ui) {
  const locked = !s.manifestReady || s.busy;
  const generating = s.generating !== null;
  return `<section class="ca-sec ca-row" data-audio-part="imports"><button type="button" class="ca-btn" data-audio-act="import-bgm"${
    actTail("import-bgm", "导入背景音乐", locked, ui)}<button type="button" class="ca-btn" data-audio-act="import-ambience"${
    actTail("import-ambience", "导入环境声", locked, ui)}<button type="button" class="ca-btn" data-audio-act="toggle-generate"${
    actTail("toggle-generate", generating ? "背景音乐生成中…" : "本地生成背景音乐", locked || generating, ui)}</section>`;
}

function singleHTML(s, ui) {
  const generating = s.generating !== null;
  return `<section class="ca-sec ca-gen" data-audio-part="gen-single"><label class="ca-field"><span class="ca-label">风格（英文逗号描述）</span><textarea class="ca-textarea" data-audio-field="style" rows="3" spellcheck="false"${generating ? " disabled" : ""}></textarea></label><label class="ca-field"><span class="ca-label">歌词槽（纯音乐留空；要唱的词写在这里）</span><textarea class="ca-textarea ca-mono" data-audio-field="lyrics" rows="4" spellcheck="false"${generating ? " disabled" : ""}></textarea></label><div class="ca-row"><button type="button" class="ca-btn" data-audio-act="run-single"${
    actTail("run-single", "开始生成并绑定", generating || s.busy, ui)}<button type="button" class="ca-btn ca-btn--ghost" data-audio-act="collapse"${
    actTail("collapse", "收起", generating, ui)}</div></section>`;
}

function scoreHTML(s, ui) {
  const scoreBusy = s.generating !== null || s.busy || s.score.phase === "scoring" || s.score.phase === "rendering";
  const renderable = ui.abcText.trim() !== "";
  const hasScore = renderable || ui.editingScore; // 手动删空仍可继续编辑，只有「清空乐谱」收起
  return `<section class="ca-sec ca-gen" data-audio-part="gen-score"><div class="ca-row"><button type="button" class="ca-btn" data-audio-act="run-score"${
    actTail("run-score", s.score.phase === "scoring" ? "出谱中…" : "先出谱（生成乐谱）", scoreBusy, ui)}${
    hasScore ? `<button type="button" class="ca-btn" data-audio-act="render-by-score"${
      actTail("render-by-score", s.score.phase === "rendering" ? "按谱渲染中…" : "按谱渲染并绑定", scoreBusy || !renderable, ui)
    }<button type="button" class="ca-btn ca-btn--ghost" data-audio-act="clear-score"${
      actTail("clear-score", "清空乐谱", scoreBusy, ui)}` : ""}</div>${
    hasScore ? `<label class="ca-field"><span class="ca-label">谱文本（可编辑；改完再按谱渲染）</span><textarea class="ca-textarea ca-mono" data-audio-field="abcText" rows="10" spellcheck="false"${scoreBusy ? " disabled" : ""}></textarea></label><div class="ca-preview-box"><div class="ca-preview-cap">谱面预览（解析失败时留空，不影响文本编辑）</div><div class="ca-preview" data-audio-ui="score-preview"></div></div>` : ""}</section>`;
}

function batchHTML(s, ui) {
  const generating = s.generating !== null;
  const selecting = s.batch.phase === "selecting";
  const candidates = selecting ? s.batch.candidates : [];
  const summary = `已产出 ${candidates.length}/${s.batch.total} 首，点选一首绑定为背景音乐`;
  return `<section class="ca-sec ca-gen" data-audio-part="gen-batch"><div class="ca-row"><label class="ca-field ca-field--inline"><span class="ca-label">抽卡张数</span><select class="ca-select" data-audio-field="count"${generating ? " disabled" : ""}>${
    BATCH_COUNTS.map((count) => `<option value="${count}"${ui.count === count ? " selected" : ""}>${count} 连抽</option>`).join("")
    }</select></label><button type="button" class="ca-btn" data-audio-act="run-batch"${
    actTail("run-batch", s.batch.phase === "generating"
      ? `抽卡 ${s.batch.done}/${s.batch.total}…` : `批量抽卡 ${ui.count} 连抽`, generating || s.busy, ui)}</div>${
    selecting ? `<div class="ca-candidates" data-audio-ui="batch-candidates"><span class="ca-hint">${esc(summary)}</span>${
      candidates.map((candidate) => {
        const seed = String(candidate.seed);
        const duration = candidate.durationSeconds === null ? "时长未知"
          : `${Math.floor(Math.round(candidate.durationSeconds) / 60)}:${String(Math.round(candidate.durationSeconds) % 60).padStart(2, "0")}`;
        return `<div class="ca-candidate"><span class="ca-candidate-name">${
          esc(`#${candidate.index} · ${candidate.filename} · ${duration} · 种子 ${seed}`)}</span><button type="button" class="ca-btn ca-btn--ghost" data-audio-act="bind-batch" data-seed="${esc(seed)}"${
          actTail(`bind-batch@${seed}`, "绑定为背景音乐", s.busy, ui)}</div>`;
      }).join("")
    }<div><button type="button" class="ca-btn ca-btn--ghost" data-audio-act="discard-batch"${
      actTail("discard-batch", "清空抽卡结果", s.busy, ui)}</div></div>` : ""}</section>`;
}

/** 参考曲那一行的提示句(照旧页 formatBgmCoverHint 的三种情形) */
function coverHint(s) {
  if (s.cover.phase === "loading-assets") return "正在列举项目音频资产…";
  if (s.cover.assets.length > 0) return "";
  return s.cover.phase === "ready"
    ? "项目内暂无音频资产（先在资产库导入音频，再点「刷新资产」）"
    : "参考曲清单还没取，点「刷新资产」列出项目内音频";
}

function coverHTML(s, ui) {
  const coverBusy = s.cover.phase === "generating";
  const generating = s.generating !== null;
  const locked = coverBusy || s.busy || generating;
  const assets = s.cover.assets;
  const selected = selectedAssetId(s, ui);
  const hint = coverHint(s);
  return `<section class="ca-sec ca-gen" data-audio-part="gen-cover"><span class="ca-subtitle">翻唱（参考曲记谱保旋律 → 新风格重渲）</span><div class="ca-row"><label class="ca-field ca-field--inline"><span class="ca-label">参考曲（项目内音频资产）</span><select class="ca-select" data-audio-field="assetId"${locked || assets.length === 0 ? " disabled" : ""}><option value="">${assets.length === 0 ? (s.cover.phase === "loading-assets" ? "列举中…" : "暂无可选音频资产") : "选择参考曲…"}</option>${
    assets.map((asset) => `<option value="${esc(asset.id)}"${asset.id === selected ? " selected" : ""}>${esc(asset.name)}</option>`).join("")
    }</select></label><button type="button" class="ca-btn ca-btn--ghost" data-audio-act="refresh-assets"${
    actTail("refresh-assets", "刷新资产", locked, ui)}${hint ? `<span class="ca-hint">${esc(hint)}</span>` : ""}</div><label class="ca-field"><span class="ca-label">新风格（翻唱的新编曲；参考曲只保旋律）</span><textarea class="ca-textarea" data-audio-field="coverStyle" rows="3" spellcheck="false"${coverBusy ? " disabled" : ""}></textarea></label><label class="ca-field"><span class="ca-label">歌词（可选；留空=纯音乐翻唱）</span><textarea class="ca-textarea ca-mono" data-audio-field="coverLyrics" rows="4" spellcheck="false"${coverBusy ? " disabled" : ""}></textarea></label><div class="ca-row"><button type="button" class="ca-btn" data-audio-act="run-cover"${
    actTail("run-cover", coverBusy ? "翻唱生成中…" : "生成翻唱并绑定", locked || !selected, ui)}</div></section>`;
}

/** 绑定卡(每条绑定一张):七个数值、对白闪避开关、三个闪避数值;单位照输入框(秒 / 毫秒),宿主换算。
 *  分区名按角色定、不按次序:宿主每写一笔就把改过的那条挪到列表末尾(次序会变,角色不会),
 *  按次序定名的话重排后卡头换了角色、元素上的 data-role 还是旧的,在卡里改数就写到别的绑定上。 */
function cardHTML(binding, s, ui) {
  const role = binding.role;
  const lock = (key) => s.busy || ui.busy === `update@${role}.${key}`;
  const sec = (us) => (us / 1_000_000).toFixed(3);
  return `<section class="ca-sec ca-card" data-audio-part="card:${esc(role)}" data-role="${esc(role)}"><div class="ca-card-head">${esc(ROLE_LABELS[role] || role || "音频")}</div><div class="ca-grid"><label class="ca-field"><span class="ca-label">源起点（秒）</span><input type="number" class="ca-input" data-audio-field="sourceStart"${
    numTail(sec(binding.sourceStartUs), ' min="0" step="any"', lock("sourceStart"))}</label><label class="ca-field"><span class="ca-label">章节起点（秒）</span><input type="number" class="ca-input" data-audio-field="chapterStart"${
    numTail(sec(binding.chapterStartUs), ' min="0" step="any"', lock("chapterStart"))}</label><label class="ca-field"><span class="ca-label">时长（秒）</span><input type="number" class="ca-input" data-audio-field="duration"${
    numTail(sec(binding.durationUs), ' min="0" step="0.001"', lock("duration"))}</label><label class="ca-field"><span class="ca-label">音量</span><input type="number" class="ca-input" data-audio-field="volume"${
    numTail(binding.volume.toFixed(3), ' min="0" step="0.01"', lock("volume"))}</label><label class="ca-field"><span class="ca-label">淡入（秒）</span><input type="number" class="ca-input" data-audio-field="fadeIn"${
    numTail(sec(binding.fadeInUs), ' min="0" step="0.01"', lock("fadeIn"))}</label><label class="ca-field"><span class="ca-label">淡出（秒）</span><input type="number" class="ca-input" data-audio-field="fadeOut"${
    numTail(sec(binding.fadeOutUs), ' min="0" step="0.01"', lock("fadeOut"))}</label><label class="ca-field"><span class="ca-label">包络增益</span><input type="number" class="ca-input" data-audio-field="envelopeGain"${
    numTail(binding.envelopeGain.toFixed(3), ' min="0" step="0.01"', lock("envelopeGain"))}</label></div><label class="ca-check-row"><input type="checkbox" class="ca-check" data-audio-field="ducking.enabled"${
    binding.duckingEnabled ? " checked" : ""}${lock("ducking.enabled") ? " disabled" : ""}>对白闪避</label><div class="ca-grid"><label class="ca-field"><span class="ca-label">压低量（分贝，−60 到 0）</span><input type="number" class="ca-input" data-audio-field="ducking.reductionDb"${
      numTail(String(binding.duckingReductionDb), ' min="-60" max="0" step="0.5"', lock("ducking.reductionDb"))}</label><label class="ca-field"><span class="ca-label">起压（毫秒）</span><input type="number" class="ca-input" data-audio-field="ducking.attackMs"${
      numTail(String(binding.duckingAttackUs / 1000), ' min="0" step="1"', lock("ducking.attackMs"))}</label><label class="ca-field"><span class="ca-label">释放（毫秒）</span><input type="number" class="ca-input" data-audio-field="ducking.releaseMs"${
      numTail(String(binding.duckingReleaseUs / 1000), ' min="0" step="1"', lock("ducking.releaseMs"))}</label></div></section>`;
}

/** 面板里的一块块(分区原位更新用:每块是面板根的直接子元素,带分区名) */
function partsHTML(state, local) {
  const s = normalize(state);
  const ui = normalizeLocal(local);
  const parts = [statusHTML(s, ui), errorHTML(s, ui), importsHTML(s, ui)];
  if (ui.open) parts.push(singleHTML(s, ui), scoreHTML(s, ui), batchHTML(s, ui), coverHTML(s, ui));
  s.bindings.forEach((binding) => parts.push(cardHTML(binding, s, ui)));
  return parts.join("");
}

/**
 * 面板正文(纯函数):state=快照里的 audio 块(没有=null),local=画布本地态
 * { open, abcText, scoreCleared } 加上预填要的碰过没等运行态。禁用判据照详设 §3.3 的表。
 * 文本域的值不进这里(只经 .value 赋,不经 innerHTML)。
 */
export function audioPanelHTML(state, local) {
  return `<div class="ca-root" data-live="chapter-audio">${partsHTML(state, local)}</div>`;
}

/**
 * 动作键 → 过桥的形状(纯函数;宿主处理器与暂存段照 WP-2 / WP-3)。
 * 回 {local:true}=本地键,不过桥、不发暂存;{blocked:提示句}=本地拦下(风格为空等),不发;
 * {kind, note, stash}=过桥:stash 是暂存件(生成的五种模式,note 留空、由暂存路由回的 saveId 填),
 * 其余 note 直接可用、stash 为空。
 */
export function mapAudioAction(input) {
  const act = textOf(input?.act);
  const fields = isObject(input?.fields) ? input.fields : {};
  const projectId = textOf(input?.projectId);
  const episodeId = textOf(input?.episodeId);
  const value = (key) => textOf(fields[key]);
  const generate = (stash) => ({ kind: "chapter-audio-generate", note: "", stash: { projectId, episodeId, ...stash } });
  const needsStyle = () => (value("style").trim() === "" ? { blocked: STYLE_HINT } : null);
  switch (act) {
    case "import-bgm":
      return { kind: "chapter-audio-import", note: "bgm", stash: null };
    case "import-ambience":
      return { kind: "chapter-audio-import", note: "ambience", stash: null };
    case "run-single":
      return needsStyle() || generate({ mode: "single", style: value("style"), lyrics: value("lyrics") });
    case "run-score":
      return needsStyle() || generate({ mode: "score", style: value("style"), lyrics: value("lyrics") });
    case "render-by-score": {
      const abcText = value("abcText").trim();
      return needsStyle() || (abcText === "" ? { blocked: "谱文本是空的，不能按谱渲染" }
        : generate({ mode: "render-by-score", style: value("style"), lyrics: value("lyrics"), abcText }));
    }
    case "run-batch": {
      const count = Number(fields.count);
      return needsStyle() || generate({ mode: "batch", style: value("style"), lyrics: value("lyrics"),
        count: BATCH_COUNTS.includes(count) ? count : 4 });
    }
    case "run-cover":
      return (value("coverStyle").trim() === "" ? { blocked: COVER_STYLE_HINT } : null)
        || (value("assetId") === "" ? { blocked: NO_ASSET_HINT } : null)
        || generate({ mode: "cover", style: value("coverStyle"), lyrics: value("coverLyrics"), assetId: value("assetId") });
    case "bind-batch": {
      const seed = Number(input?.seed);
      return { kind: "chapter-audio-bind-batch", stash: null,
        note: Number.isInteger(seed) ? String(seed) : textOf(input?.seed) };
    }
    case "update": {
      const key = textOf(input?.key);
      if (!UPDATE_KEYS.has(key)) return null;
      return { kind: "chapter-audio-update", stash: null,
        note: JSON.stringify({ role: textOf(input?.role), patch: { [key]: input?.value } }) };
    }
    case "discard-batch":
      return { kind: "chapter-audio-discard-batch", note: "", stash: null };
    case "refresh-assets":
      return { kind: "chapter-audio-refresh-assets", note: "", stash: null };
    case "toggle-generate":
    case "collapse":
    case "clear-score":
      return { local: true };
    default:
      return null;
  }
}

// ── 浮层壳(统一壳;铺满;关面板即清本地态)──────────────────────────────────

let root = null; // 内容宿主(面板根;在场标记就是它)
let ctx = null; // { projectId, episodeId } 开面板时的上下文(动作与暂存件的身份取自这里)
let state = null; // 最近一份快照里的 audio 块(没有=未知态)
let session = 0; // 开合计数:关了再开=新一轮,上一轮没跑完的收尾不碰新面板
let freshOpen = false; // 刚开面板,还没采到第一份可编辑的谱(快照可能跳过出谱中)
let scoreRequest = null; // 观察到出谱或本面板发起的请求；手改和清空都结束本轮采谱
let previewText = null; // 预览区已画的谱文本(没变不重画)
let previewBox = null; // 画着谱面的那一个预览区元素(它所在分区重建后换成了新元素=要重画)
let abcLoading = null; // 谱面库装载中的一次性凭据
let refreshSeq = 0; // 读快照的对号(叠着的旧回包丢弃)
let receiptOptions = {}; // 等回执的参数(生产用缺省的 20 秒有界;例里换成零)
const painted = new Map(); // 分区名 → 上次画进去的 HTML(只换变了的那一块)
const clearedScores = new Set(); // 本页清空过的项目与章；不保存谱文
let holdPart = null; // 刚失焦的数值框所在的那一块:失焦那一拍不重建它(缓存不更新,下一次重画再换)
let reordering = false; // 归位(移动既有的那一块)进行中:浏览器若因此给里面的数值框派发失焦,不当作用户失焦
/** 画布本地态(只住内存;关面板即清,只有 scoreCleared 记到页面生命周期结束) */
const local = {
  open: false, abcText: "", scoreCleared: false, foreign: false, busy: "", notice: "",
  style: "", lyrics: "", coverStyle: "", coverLyrics: "", count: 4, assetId: null,
  touched: { style: false, lyrics: false, coverStyle: false, abcText: false }, defaultsSeen: false,
};

function resetLocal(scoreScope) {
  const scoreCleared = clearedScores.has(scoreScope);
  const touched = local.touched;
  Object.assign(local, {
    open: false, abcText: "", foreign: false, busy: "", notice: "",
    style: "", lyrics: "", coverStyle: "", coverLyrics: "", count: 4, assetId: null, defaultsSeen: false,
  });
  Object.assign(touched, { style: false, lyrics: false, coverStyle: false, abcText: false });
  local.scoreCleared = scoreCleared;
}

function readableError(error) {
  if (error instanceof TypeError) return "无法连接桥服务(宿主未启动或网络不通)";
  const text = String(error?.message ?? error ?? "").trim();
  return text && text !== "[object Object]" ? text : "未知错误";
}

function sidecarError(data, status) {
  if (typeof data?.error === "string") return data.error;
  if (typeof data?.error?.message === "string") return data.error.message;
  return `HTTP ${status}`;
}

// ── 渲染(分区原位更新)────────────────────────────────────────────────────

/** 重建一块之前记下焦点在哪一个输入控件上、选区在哪、数值框里还没发出去的半截输入 */
function focusMemo(part) {
  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (!active || !part.contains(active)) return null;
  const key = active.getAttribute?.("data-audio-field");
  if (!key) return null;
  let start = null;
  let end = null;
  try {
    // 数值框不支持选区:Chromium 读 selectionStart 就抛 InvalidStateError(jsdom 不抛),按没有选区算
    if (typeof active.selectionStart === "number") {
      start = active.selectionStart;
      end = active.selectionEnd;
    }
  } catch (error) { /* 没有选区可恢复 */ }
  return {
    key,
    start,
    end,
    typed: active.type === "number" && active.value !== active.defaultValue ? active.value : undefined,
  };
}

function restoreFocus(part, memo) {
  if (!memo) return;
  const again = [...part.querySelectorAll("[data-audio-field]")]
    .find((field) => field.getAttribute("data-audio-field") === memo.key);
  if (!again || again.disabled) return;
  if (memo.typed !== undefined) again.value = memo.typed; // 半截输入跟着回来(失焦时才发)
  try {
    again.focus();
    if (typeof again.setSelectionRange === "function" && Number.isInteger(memo.start)) {
      again.setSelectionRange(memo.start, memo.end);
    }
  } catch (error) { /* 选区恢复失败无碍 */ }
}

/** 分区元素自身的属性跟着新内容走:只换 innerHTML 换不到它们(错误行的 data-state、绑定卡的 data-role)。
 *  属性值都是渲染函数写死的标记或转义过的串,用户输入不从这里进 DOM。 */
function syncAttributes(el, from) {
  for (const { name } of [...el.attributes]) {
    if (!from.hasAttribute(name)) el.removeAttribute(name);
  }
  for (const { name, value } of from.attributes) {
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }
}

/** 值只经 .value 赋,不经 innerHTML(文本域、下拉) */
function applyValues(part) {
  for (const field of part.querySelectorAll("textarea[data-audio-field]")) {
    const key = field.getAttribute("data-audio-field");
    const value = key === "abcText" ? local.abcText : local[key];
    if (typeof value === "string") field.value = value;
  }
  for (const select of part.querySelectorAll("select[data-audio-field]")) {
    const key = select.getAttribute("data-audio-field");
    if (key === "count") select.value = String(local.count);
    else if (key === "assetId") select.value = selectedAssetId(normalize(state), normalizeLocal(local));
  }
}

/** 谱面库按经典脚本装载(地址取本件旁边的发行件;装不上=预览区空着,不挡文本编辑)。
 *  发行件后缀必须是 .mjs:引擎前端把扩展目录下的 .js 逐个当扩展模块 import(),这件的包装末分支
 *  写的是 e.ABCJS=t()(e 绑 this),当模块装载时顶层 this 是 undefined、一装就抛;同夹 markdown-it
 *  挂的是 globalThis,所以它能留 .js。改回 .js 会让每次打开引擎前端都报一条装载失败(1210 评审第一轮第 6 条)。 */
function ensureAbc() {
  if (typeof globalThis.ABCJS?.renderAbc === "function") return Promise.resolve(true);
  if (abcLoading) return abcLoading;
  abcLoading = new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      if (!ok) abcLoading = null;
      resolve(ok);
    };
    try {
      if (typeof document === "undefined") return done(false);
      const script = document.createElement("script");
      script.src = new URL("./vendor/abcjs.min.mjs", import.meta.url).href;
      script.onload = () => done(typeof globalThis.ABCJS?.renderAbc === "function");
      script.onerror = () => done(false);
      document.head.append(script);
    } catch (error) {
      done(false);
    }
  });
  return abcLoading;
}

function renderPreview() {
  const box = root ? root.querySelector(".ca-preview") : null;
  const text = local.abcText;
  if (!box) {
    previewText = null;
    previewBox = null;
    return;
  }
  // 谱文本没变、预览区也还是原来那个元素=不重画(预览区里是库画的谱面,不参与分区的比对);
  // 它所在的分区重建过=预览区是新的空元素,要重新画上
  if (previewBox === box && previewText === text) return;
  previewText = text;
  previewBox = box;
  box.replaceChildren();
  if (text.trim() === "") return;
  const round = session;
  void ensureAbc().then((ready) => {
    if (!ready || !root || session !== round || !box.isConnected || previewText !== text || previewBox !== box) return;
    try {
      globalThis.ABCJS.renderAbc(box, text, { responsive: "resize" });
    } catch (error) {
      box.replaceChildren(); // 改坏的谱:预览降级为空,文本域仍可继续编辑
    }
  });
}

function paint() {
  if (!root) return;
  const template = document.createElement("template");
  template.innerHTML = partsHTML(state, local);
  const incoming = [...template.content.children];
  const current = new Map([...root.children].map((el) => [el.getAttribute("data-audio-part"), el]));
  const keep = new Set();
  let cursor = root.firstChild;
  for (const next of incoming) {
    const name = next.getAttribute("data-audio-part");
    const inner = next.innerHTML;
    const existing = current.get(name);
    const el = existing || next;
    keep.add(name);
    let carried = null; // 归位(移动既有的那一块)之前记下的焦点:移动节点会让它失焦
    if (el !== cursor) {
      // 归位:可出的块出没后次序不变;宿主重排绑定卡时也是走这一步(分区按角色定名,被挪到末尾的
      // 那张不用动,动的是排到它前面去的)
      if (existing) carried = focusMemo(el);
      reordering = true;
      try { root.insertBefore(el, cursor); } finally { reordering = false; }
    }
    cursor = el.nextSibling;
    if (painted.get(name) === inner && existing) { // 没变的那一块不动(正在输入的文本域不被重建)
      restoreFocus(el, carried);
      continue;
    }
    if (existing) {
      if (el === holdPart) { // 刚失焦的那一拍先不重建它:焦点正转到别处,重建会把接焦点的元素换掉
        restoreFocus(el, carried);
        continue; // 缓存不更新,回执到了或下一份快照来的时候再换
      }
      const memo = focusMemo(el) || carried;
      syncAttributes(el, next);
      el.innerHTML = inner;
      painted.set(name, inner);
      applyValues(el);
      restoreFocus(el, memo);
    } else {
      painted.set(name, inner);
      applyValues(el);
    }
  }
  for (const [name, el] of current) {
    if (keep.has(name)) continue;
    el.remove();
    painted.delete(name);
  }
  renderPreview();
}

// ── 快照 → 面板 ───────────────────────────────────────────────────────────

/** 预填规则:第一次读到带 defaults 的快照那一次,没碰过的文本域填上;之后文本域归用户 */
function adoptDefaults(block) {
  const defaults = isObject(block?.defaults) ? block.defaults : null;
  if (!defaults || local.defaultsSeen) return; // 旧宿主不带、或已经采过那一次
  local.defaultsSeen = true;
  if (!local.touched.style) local.style = textOf(defaults.style);
  if (!local.touched.lyrics) local.lyrics = textOf(defaults.lyrics);
  if (!local.touched.coverStyle) local.coverStyle = textOf(defaults.style); // 翻唱新风格同预填(两处都取 defaults.style);翻唱歌词留空
  invalidate("gen-single", "gen-cover"); // 模型里的值变了:拿着这几个文本域的分区重画(值经 .value 赋)
}

/** 让指定的分区下一帧重画(模型里的值变了、而那块 HTML 本身没变的时候用) */
function invalidate(...names) {
  for (const name of names) painted.delete(name);
}

/** 开面板采第一份谱,此后文本域归用户。两拍之间可能已出完谱,回执本身不算新谱。 */
function adoptScore(block) {
  const score = block?.score;
  if (!isObject(score) || !score.phase) return;
  const phase = textOf(score.phase);
  const text = textOf(score.abcText);
  // 重试回执可能先于宿主下一拍。重复读到上一轮的失败不代表重试也失败了。
  const previous = ctx.lastScore;
  const repeatedError = previous?.phase === "error" && previous.error === score.error && previous.abcText === score.abcText;
  if (phase === "error" && !repeatedError) {
    if (scoreRequest) freshOpen = false; // 本次出谱已失败，不能再借开面板的机会采谱
    scoreRequest = null;
  }
  if (phase === "rendering") scoreRequest = null;
  // 只在进入 scoring 时认领一次。断档期间用户改过谱，重复进度不能重新认领。
  if (phase === "scoring" && previous?.phase !== "scoring") scoreRequest = { observed: true };
  const arrived = scoreRequest?.observed && previous?.phase === "scoring";
  const requested = scoreRequest?.accepted && text !== scoreRequest.previous;
  if (phase === "editing" && text.trim() !== ""
      && (arrived || (freshOpen && !local.scoreCleared) || requested)) {
    local.abcText = text;
    local.scoreCleared = false;
    clearedScores.delete(ctx.scoreScope);
    freshOpen = false;
    scoreRequest = null;
    invalidate("gen-score");
  }
  ctx.lastScore = score;
  if (text.trim()) ctx.lastScoreText = text; // 缺谱的错误拍不改重试基线
}

/**
 * 页面 2 秒轮询交来的整份快照 → 面板。没开面板=直接返回(不碰 DOM)。
 * 快照来自面板自拉和页面轮询，旧包不能覆盖新包；异项目、异章或过期数据读作未知态。
 * @returns {boolean} 是否刷新了面板
 */
export function chapterAudioOnSnapshot(data) {
  if (!root || !ctx) return false;
  const updatedAt = numOf(data?.updatedAt);
  if (updatedAt && updatedAt < ctx.lastSnapshotAt) return false;
  const project = textOf(data?.originProjectId);
  const episode = textOf(data?.currentEpisodeId);
  local.foreign = Boolean((ctx.projectId && project && project !== ctx.projectId)
    || (ctx.episodeId && episode && episode !== ctx.episodeId));
  const ttl = numOf(data?.staleAfterMs);
  const stale = updatedAt > 0 && ttl > 0 && Date.now() - updatedAt > ttl;
  state = !local.foreign && !stale && isObject(data?.audio) ? data.audio : null;
  if (updatedAt && !local.foreign && !stale) ctx.lastSnapshotAt = updatedAt;
  if (state?.cover && local.assetId && !selectedAssetId(normalize(state), local)) local.assetId = "";
  adoptDefaults(state);
  if (state) adoptScore(state);
  paint();
  return true;
}

/** 开面板读一次 / 动作收到回执或超时后再读一次(写法照 detail.js 的读回快照) */
async function refresh() {
  if (!root || !ctx) return false;
  const round = session;
  const seq = ++refreshSeq;
  let data = null;
  try {
    const response = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/storyboards`);
    if (!response.ok) return false;
    data = await response.json();
  } catch (error) {
    return false;
  }
  if (!root || session !== round || seq !== refreshSeq) return false; // 期间关过面板、或又读过一次=这份过期
  return chapterAudioOnSnapshot(data);
}

// ── 发动作(唯一发起点=用户本人点击 / 失焦)────────────────────────────────

/** 读屏上的输入(文本域的原串、下拉的选中项);面板收起时文本域不在,取本地态 */
function readFields() {
  const fields = { ...local, count: local.count, assetId: selectedAssetId(normalize(state), normalizeLocal(local)) };
  for (const field of root?.querySelectorAll("textarea[data-audio-field]") || []) {
    fields[field.getAttribute("data-audio-field")] = field.value;
  }
  return fields;
}

async function stashGenerate(payload) {
  const response = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/stage/chapter-audio`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data?.saveId !== "string" || !data.saveId) throw new Error(sidecarError(data, response.status));
  return data.saveId;
}

/** 暂存 → 动作 → 等回执 → 再读一次快照。busyKey=置「处理中…」的那枚键。 */
async function runBridge(busyKey, mapped) {
  if (!ctx || !root) return false;
  const { projectId, episodeId } = ctx;
  if (!projectId || !episodeId) {
    local.notice = UNBOUND_HINT;
    paint();
    return false;
  }
  const round = session;
  const alive = () => Boolean(root) && session === round;
  const request = busyKey === "run-score" ? { previous: ctx.lastScoreText, accepted: false } : null;
  if (request) scoreRequest = request;
  local.busy = busyKey;
  local.notice = "";
  paint();
  let note = mapped.note;
  let receiptNote = "";
  let submittedAt = 0;
  try {
    if (mapped.stash) {
      receiptNote = await stashGenerate(mapped.stash);
      note = receiptNote;
    }
    submittedAt = Date.now();
    await postActionAwaitable(mapped.kind, note, projectId, episodeId);
  } catch (error) {
    if (alive()) {
      if (request && request === scoreRequest) scoreRequest = null;
      local.busy = "";
      local.notice = `提交失败(${readableError(error)})`;
      paint();
    }
    return false;
  }
  let receipt = null;
  try {
    receipt = await waitForActionReceipt(mapped.kind, submittedAt, { ...receiptOptions, note: receiptNote });
  } catch (error) {
    receipt = null;
  }
  if (alive()) {
    local.busy = "";
    if (busyKey === "refresh-assets" && receipt?.ok === true) local.assetId = "";
    if (request && request === scoreRequest) {
      if (receipt?.ok === true) request.accepted = true;
      else scoreRequest = null;
    }
    // 「起了就走」的回执只表示宿主已接下;生成的成败看状态行(宿主给的错随快照回来)
    local.notice = !receipt ? NO_RECEIPT_HINT
      : receipt.ok !== true ? `宿主已拒绝:${receipt.message || "未知原因"}` : "";
    paint();
  }
  await refresh();
  return true;
}

function sendUpdate(role, key, value) {
  if (!ctx) return;
  const mapped = mapAudioAction({ act: "update", role, key, value, projectId: ctx.projectId, episodeId: ctx.episodeId });
  if (mapped?.kind) void runBridge(`update@${role}.${key}`, mapped);
}

function cardRole(el) {
  return textOf(el.closest("[data-role]")?.getAttribute("data-role"));
}

/** 数值框失焦:变了且有效才发;发出去之后显示清单里已落账的值(原值),直到新版本随快照回来(旧页同款;
 *  写失败也一样停在原值) */
function readNumberInput(input) {
  const raw = String(input.value ?? "").trim();
  const parsed = Number(raw);
  const changed = raw !== String(input.defaultValue ?? "").trim();
  const min = input.min === "" ? null : Number(input.min);
  const max = input.max === "" ? null : Number(input.max);
  const outOfRange = (min !== null && Number.isFinite(min) && parsed < min)
    || (max !== null && Number.isFinite(max) && parsed > max);
  input.value = input.defaultValue;
  return changed && raw !== "" && Number.isFinite(parsed) && !outOfRange ? parsed : undefined;
}

function onRootClick(event) {
  const button = event.target?.closest?.("[data-audio-act]");
  if (!button || button.disabled || !root || !ctx) return;
  const act = button.getAttribute("data-audio-act");
  if (act === "toggle-generate") {
    local.open = !local.open;
    paint();
    return;
  }
  if (act === "collapse") {
    local.open = false;
    paint();
    return;
  }
  if (act === "clear-score") {
    local.abcText = "";
    local.touched.abcText = false;
    local.scoreCleared = true;
    clearedScores.add(ctx.scoreScope);
    scoreRequest = null;
    paint();
    return;
  }
  const mapped = mapAudioAction({
    act, seed: button.getAttribute("data-seed"), fields: readFields(), projectId: ctx.projectId, episodeId: ctx.episodeId,
  });
  if (!mapped) return;
  if (mapped.blocked) {
    local.notice = mapped.blocked;
    paint();
    return;
  }
  void runBridge(act + (mapped.kind === "chapter-audio-bind-batch" ? `@${mapped.note}` : ""), mapped);
}

function onRootInput(event) {
  const field = event.target?.closest?.("textarea[data-audio-field]");
  if (!field) return;
  const key = field.getAttribute("data-audio-field");
  const renderabilityChanged = key === "abcText" && Boolean(local.abcText.trim()) !== Boolean(field.value.trim());
  if (key in local.touched) local.touched[key] = true;
  if (key in local) local[key] = field.value;
  if (key === "abcText") {
    scoreRequest = null;
    if (renderabilityChanged) paint();
    else renderPreview();
  }
}

function onRootChange(event) {
  const target = event.target;
  const box = target?.closest?.('input[type="checkbox"][data-audio-field]');
  if (box && root) {
    const value = box.checked;
    box.checked = box.defaultChecked;
    holdPart = box.closest("[data-audio-part]"); // 同失焦那一拍:这一拍不重建它所在的卡(重建会把开关换成禁用态的新元素,焦点回不来)
    try {
      sendUpdate(cardRole(box), box.getAttribute("data-audio-field"), value);
    } finally {
      holdPart = null;
    }
    return;
  }
  const select = target?.closest?.("select[data-audio-field]");
  if (select && root) {
    const key = select.getAttribute("data-audio-field");
    if (key === "count") {
      const count = Number(select.value);
      if (BATCH_COUNTS.includes(count)) local.count = count;
    } else if (key === "assetId") {
      local.assetId = select.value;
    }
    paint(); // 选完当场重画:张数的键文、「生成翻唱并绑定」亮不亮,不等下一份快照
  }
}

function onRootFocusOut(event) {
  if (reordering) return;
  const input = event.target?.closest?.('input[type="number"][data-audio-field]');
  if (!input || !root) return;
  const parsed = readNumberInput(input);
  holdPart = input.closest("[data-audio-part]"); // 这一拍不重建它所在的卡(焦点正转到别处)
  try {
    if (parsed !== undefined) sendUpdate(cardRole(input), input.getAttribute("data-audio-field"), parsed);
  } finally {
    holdPart = null;
  }
}

// ── 开关面板 ──────────────────────────────────────────────────────────────

/**
 * 开「章节音频」铺满面板(入口=stage-node.js 的点击分支与右键菜单;输入 {properties} 即环节节点)。
 * 项目 / 章戳取自节点盖戳,动作与暂存件的身份取自这里。
 * @returns {boolean} 无 DOM 环境=false 不浮层
 */
export function openChapterAudioFor(node) {
  if (typeof document === "undefined") return false;
  const projectId = textOf(node?.properties?.myOriginProjectId);
  const episodeId = textOf(node?.properties?.myOriginEpisodeId);
  ensureStyles();
  session += 1;
  const scoreScope = JSON.stringify([projectId, episodeId]);
  resetLocal(scoreScope);
  ctx = { projectId, episodeId, scoreScope, lastScore: null, lastScoreText: "", lastSnapshotAt: 0 };
  state = null;
  freshOpen = true;
  scoreRequest = null;
  if (!root) {
    root = document.createElement("div");
    root.className = "ca-root";
    root.setAttribute("data-live", "chapter-audio"); // 在场标记(页面轮询守卫的探针认它;关面板随层移除)
    root.addEventListener("click", onRootClick);
    root.addEventListener("input", onRootInput);
    root.addEventListener("change", onRootChange);
    root.addEventListener("focusout", onRootFocusOut);
  }
  overlayOpen({
    id: CHAPTER_AUDIO_LAYER_ID,
    title: "章节音频",
    sub: episodeId,
    content: root,
    maximized: true,
    onClose: () => {
      if (root && root.remove) { try { root.remove(); } catch (error) { /* stub 容错 */ } }
      root = null;
      ctx = null;
      state = null;
      painted.clear();
      previewText = null;
      previewBox = null;
      session += 1;
    },
  });
  paint();
  void refresh(); // 开面板读一次(首帧是未知态)
  return true;
}

/** 关面板(测试与外部动作亦可直调) */
export function closeChapterAudio() {
  if (!root) return false;
  overlayClose(CHAPTER_AUDIO_LAYER_ID); // 壳拆层(onClose 兜底清本地态)
  return true;
}

/** 测试注入面:等回执的参数(超时、间隔、睡眠;生产恒用 detail.js 的缺省,本件不改) */
export function setChapterAudioReceiptOptionsForTests(options) {
  receiptOptions = isObject(options) ? { ...options } : {};
}
