// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 画布内文档视图与编辑浮层(stage-ui/doc,1201 第三期 T3;R7;U-P8①)。
 *
 * 取代两处过桥的 App 弹窗:script/scriptPlan「全文」(原 view-doc → 宿主
 * NodeDocViewer)与三型「编辑」(原 edit-doc → 宿主 ScriptEditorDialog)。二者现由
 * stage-node 本地直开本件,在画布内铺满完成;宿主侧旧弹窗组件与钩子保留不删
 * (kept-modified 存量画布兜底,在役入口不替换)。
 *
 * 全文视图:markdown 复用 common.js renderMarkdown(首帧纯文本回落+就绪回调重渲,
 * 与节点正文同机制);文本源优先载荷原文 docText,老载荷回落 previewLines。
 *
 * 编辑保存(U-P8①=复用第四期暂存+saveId+可等待动作范式;R-B 根修不叠层):
 *   用户本人点「保存」→ POST /comfy/bridge/stage/doc {stageKey,text}(文档全文
 *   必超 note 2000 字上限,故走结构化暂存;≤2 MiB,超限 413 绝不截断)→ saveId →
 *   postActionAwaitable("stage-doc-save", saveId)→ 宿主取件校验身份 → 既有三型保存
 *   管线(saveWorkflowNodeDocument:script→scriptDraft;scriptPlan→结构审计不过即拦
 *   +parseDirectorPlan;storyboardTable→校验不过禁存)→ 回执(1128 R4 动作结果环)
 *   → 失败原因原样回显(审计文案与 App 面同源,不静默)。
 * 读回校验:回执 ok 后按秒比对「节点现载荷 docText」(宿主 5s 保鲜链回注的新载荷)
 * 与已存文本——一致=已回注;超时=如实提示尚未回注,不冒充一致。
 *
 * 预填保真(U-P8 补充裁定:从载荷带原文,不照抄重排版):预填=载荷 docText(App 存盘
 * 原文,与 App 编辑器同一解析单源)。老载荷未带 docText 时不拿重排版的节点正文
 * 冒充原文——给可读提示,并以原入口(App 编辑浮层)兜底。
 *
 * 形态纪律同 detail.js:统一壳挂自持 DOM(body 外挂),data-act/data-live 委托。
 * 零浏览器持久化(草稿只住内存,刷新即失);关闭有未存改动=画布内确认条(壳的
 * beforeClose 守卫),不用浏览器原生 confirm;零定时器(读回/回执的按秒重试是一次性
 * setTimeout 链,随浮层关闭即停)。
 */
import { esc, onMarkdownReady, renderMarkdown } from "./common.js";
import { open as overlayOpen, close as overlayClose } from "./overlay.js";
import { BRIDGE_URL, bridgeFetch, postAction, postActionAwaitable } from "../bridge-action.js";
// F-2(1202 晚整改):保存回执对号骨架(同 kind 可并发在途;按 note 精确对号;仅结局未知时下次提交前
// 两次只读;住 detail.js 与读回快照同件)
import { submitWithReceipt } from "./detail.js";

/** doc 在统一壳里的层 id */
export const DOC_LAYER_ID = "my-stage-doc";

/** 可写文档三型(=stage-node DOC_EDITOR_KEYS;只读型无编辑器) */
const DOC_TITLES = { script: "剧本", scriptPlan: "导演规划", storyboardTable: "分镜表" };
const DOC_WRITABLE = new Set(Object.keys(DOC_TITLES));

const STYLES = `
.dc-flush{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;}
.dc-doc{font-size:var(--my-fs-body);line-height:1.85;max-width:88ch;padding:6px 4px 18px;}
.dc-doc table{display:block;max-width:100%;overflow-x:auto;}
.dc-empty{padding:40px 16px;text-align:center;font-size:var(--my-fs-body);
  color:rgba(160,172,190,.65);background:rgba(255,255,255,.03);
  border:1px dashed rgba(110,168,254,.3);border-radius:10px;}
.dc-editor{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:8px;padding:14px 16px 16px;}
.dc-bar{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;}
.dc-source{font-size:var(--my-fs-secondary);color:rgba(160,172,190,.8);}
.dc-count{font-size:var(--my-fs-secondary);color:rgba(160,172,190,.65);
  font-family:var(--font-mono,ui-monospace,Menlo,monospace);margin-right:auto;}
.dc-btn{pointer-events:auto;cursor:pointer;font-weight:600;font-size:var(--my-fs-secondary);font-family:inherit;
  display:inline-flex;align-items:center;height:28px;padding:0 14px;border-radius:8px;
  color:#9ec5fe;background:rgba(110,168,254,.13);border:1px solid rgba(110,168,254,.4);}
.dc-btn:hover{background:rgba(110,168,254,.22);}
.dc-btn:disabled{opacity:.38;cursor:not-allowed;}
.dc-btn--danger{color:#e06c75;background:rgba(224,108,117,.13);border-color:rgba(224,108,117,.5);}
.dc-textarea{pointer-events:auto;flex:1 1 auto;min-height:0;width:100%;resize:none;outline:none;
  padding:10px 12px;border-radius:10px;font-weight:400;font-size:var(--my-fs-body);font-family:inherit;
  line-height:1.7;color:rgba(235,240,248,.92);background:rgba(0,0,0,.3);
  border:1px solid rgba(110,168,254,.35);white-space:pre-wrap;overflow-wrap:anywhere;}
.dc-textarea:focus{border-color:rgba(110,168,254,.7);}
.dc-status{flex:none;min-height:14px;font-size:var(--my-fs-secondary);color:rgba(160,172,190,.8);}
.dc-status[data-state="error"]{color:#e06c75;}
.dc-status[data-state="ok"]{color:#4ec9a8;}
.dc-confirm{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:8px 12px;
  border-radius:8px;background:rgba(245,205,109,.1);border:1px solid rgba(245,205,109,.45);
  font-size:var(--my-fs-body);color:rgba(245,205,109,.95);}
.dc-confirm[hidden]{display:none;}
.dc-legacy{flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
  padding:30px 16px;text-align:center;font-size:var(--my-fs-body);color:rgba(226,232,242,.85);
  background:rgba(255,255,255,.03);border:1px dashed rgba(110,168,254,.3);border-radius:10px;}
.dc-legacy p{margin:0;max-width:70ch;}
`;

function ensureStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("my-stage-doc-styles")) return;
  const style = document.createElement("style");
  style.id = "my-stage-doc-styles";
  style.textContent = STYLES;
  document.head.append(style);
}

// ── 纯函数面 ─────────────────────────────────────────────────────────────

/**
 * 编辑预填原文(U-P8 补充裁定):载荷带 docText=取 App 存盘原文(空串也是原文);
 * 老载荷无 docText=回落 previewLines(归一化重排版)并如实标注来源,不冒充原文。
 * @returns {{text:string, source:"docText"|"previewLines"|"none"}}
 */
export function resolveEditorPrefill(payload) {
  const docText = payload?.docText;
  if (typeof docText === "string") return { text: docText, source: "docText" };
  const lines = Array.isArray(payload?.previewLines) ? payload.previewLines : [];
  const text = lines.map((line) => String(line ?? "")).join("\n");
  return { text, source: text ? "previewLines" : "none" };
}

/** 文档视图正文:markdown 渲染(未就位=转义纯文本回落,就绪后由壳重渲);空文档=可读空态 */
export function docViewHTML(payload) {
  const { text } = resolveEditorPrefill(payload);
  if (!text.trim()) {
    return `<div class="dc-empty">暂无文档内容（尚未生成，或该环节为空）</div>`;
  }
  return `<div class="dc-doc ms-md">${renderMarkdown(text)}</div>`;
}

/** 保存钮可用性:有未存改动且非提交中才可用(未改动不许保存=不拿归一化/旧文本改写存盘) */
export function saveButtonState({ dirty, busy }) {
  return dirty === true && busy !== true;
}

/**
 * 读回校验(纯函数):已存文本 vs 节点现载荷原文(保鲜链回注后翻新)。
 * 载荷未带原文(undefined/null)=无从比对,如实「unavailable」。
 */
export function readBackState(savedText, currentDocText) {
  if (typeof currentDocText !== "string") return "unavailable";
  return currentDocText === savedText ? "match" : "mismatch";
}

/** 编辑器骨架(文本域;值由壳以 .value 赋,不走 innerHTML)。只读型/未知型=空串不浮层。 */
export function editorHTML({ kind, source }) {
  if (!DOC_WRITABLE.has(kind)) return "";
  return `
    <div class="dc-editor" data-live="doc-editor" data-kind="${esc(kind)}" data-dirty="false" data-busy="false" data-source="${esc(source)}">
      <div class="dc-bar">
        <span class="dc-source">${
          source === "docText" ? "预填=App 存盘原文" : "预填=节点正文（载荷未带存盘原文）"}</span>
        <span class="dc-count" data-live="doc-count"></span>
        <button type="button" class="dc-btn" data-act="doc-save" disabled
          title="保存到 App 存盘（走既有保存管线：导演规划结构审计、分镜表校验不过即拦）">保存</button>
      </div>
      <textarea class="dc-textarea" data-live="doc-text" spellcheck="false"
        aria-label="编辑${esc(DOC_TITLES[kind])}"></textarea>
      <div class="dc-confirm" data-live="doc-confirm" hidden>
        <span>有未保存的修改。</span>
        <button type="button" class="dc-btn dc-btn--danger" data-act="doc-discard">放弃修改并关闭</button>
        <button type="button" class="dc-btn" data-act="doc-save-close">保存并关闭</button>
        <button type="button" class="dc-btn" data-act="doc-stay">继续编辑</button>
      </div>
      <div class="dc-status" data-live="doc-status"></div>
    </div>`;
}

/** 老载荷(未带存盘原文):不照抄重排版,给原入口(App 编辑浮层)兜底 */
export function legacyNoticeHTML() {
  return `
    <div class="dc-legacy" data-live="doc-legacy">
      <p>本节点载荷未携带存盘原文（老画布或未刷新的节点）。画布内编辑的预填必须取 App 存盘原文，
        不拿重排版的节点正文冒充——请重开工作流刷新节点后再在此编辑，或走原入口：</p>
      <button type="button" class="dc-btn" data-act="doc-legacy-edit"
        title="在 App 的编辑浮层中编辑（原入口）">在 App 中编辑</button>
    </div>`;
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

// ── 浮层壳(统一壳;同层 id 原位更新)────────────────────────────────────────
let root = null;
/** 编辑态内存态:草稿/改动位/提交中/已存文本只住这里(零浏览器持久化) */
let state = null;

function setStatus(text, kind = "") {
  const el = root?.querySelector?.('[data-live="doc-status"]');
  if (!el) return;
  el.textContent = text;
  el.dataset.state = kind;
}

function textareaEl() {
  return root?.querySelector?.('[data-live="doc-text"]') || null;
}

function syncEditorChrome() {
  const editor = root?.querySelector?.('[data-live="doc-editor"]');
  const textarea = textareaEl();
  if (!editor || !textarea || !state) return;
  const dirty = textarea.value !== state.baseline;
  state.dirty = dirty;
  editor.dataset.dirty = dirty ? "true" : "false";
  editor.dataset.busy = state.busy ? "true" : "false";
  const save = editor.querySelector('[data-act="doc-save"]');
  const saveClose = editor.querySelector('[data-act="doc-save-close"]');
  const enabled = saveButtonState({ dirty, busy: state.busy });
  if (save) save.disabled = !enabled;
  if (saveClose) saveClose.disabled = !enabled;
  const count = editor.querySelector('[data-live="doc-count"]');
  if (count) count.textContent = `${textarea.value.length} 字`;
}

/** 关闭守卫:有未存改动=画布内确认条(一次),不放行也不弹原生框 */
function guardClose() {
  if (state?.mode !== "editor" || !state.dirty || state.busy) {
    if (state?.mode === "editor" && state?.busy) {
      setStatus("保存进行中，请稍候再关闭", "");
      return false;
    }
    return true;
  }
  const confirm = root?.querySelector?.('[data-live="doc-confirm"]');
  if (confirm) confirm.hidden = false;
  return false;
}

function mount(title, sub, html, { flush = false } = {}) {
  ensureStyles();
  if (!root) {
    root = document.createElement("div");
    root.addEventListener("input", onRootInput);
    root.addEventListener("click", onRootClick);
  }
  overlayOpen({
    id: DOC_LAYER_ID,
    title: String(title || ""),
    sub: String(sub || ""),
    content: root,
    maximized: true,
    flush,
    beforeClose: guardClose,
    onClose: () => {
      state = null;
      if (root && root.remove) { try { root.remove(); } catch (error) { /* stub 容错 */ } }
      root = null;
    },
  });
  root.classList.toggle("dc-flush", flush);
  root.innerHTML = html;
}

/** 打开「全文」铺满文档视图(入口=stage-node;输入 {kind,payload,projectId,episodeId})。 */
export function openDocView(input = {}) {
  if (typeof document === "undefined") return false;
  const kind = String(input?.kind || "");
  if (!DOC_WRITABLE.has(kind)) return false;
  const payload = input.payload || null;
  state = { mode: "view", kind, payload };
  mount(`${DOC_TITLES[kind]} · 全文`, String(input.episodeId || ""), docViewHTML(payload));
  // markdown-it 就位→重渲成型(首帧纯文本回落;已就位时 onMarkdownReady 立即回调=幂等重渲)
  onMarkdownReady(() => {
    if (state?.mode === "view" && root) root.innerHTML = docViewHTML(state.payload);
  });
  return true;
}

/**
 * 打开「编辑」铺满文本域浮层(入口=stage-node;输入 {kind,payload,projectId,episodeId,
 * readBack})。readBack()=节点现载荷的 docText(读回校验取数口)。
 */
export function openDocEditor(input = {}) {
  if (typeof document === "undefined") return false;
  const kind = String(input?.kind || "");
  if (!DOC_WRITABLE.has(kind)) return false;
  const payload = input.payload || null;
  const prefill = resolveEditorPrefill(payload);
  const title = `编辑${DOC_TITLES[kind]}`;
  const sub = String(input.episodeId || "");
  if (prefill.source !== "docText") {
    // 老载荷:不照抄重排版——可读提示+原入口兜底(不建编辑态;项目/章身份必须带上——
    // 兜底桥动作 edit-doc 靠它过 postAction 的来源校验,缺=死钮。自检实测抓出)
    state = {
      mode: "legacy", kind, payload,
      projectId: String(input.projectId || ""), episodeId: String(input.episodeId || ""),
    };
    mount(title, sub, legacyNoticeHTML());
    return true;
  }
  state = {
    mode: "editor", kind, payload, baseline: prefill.text, dirty: false, busy: false,
    projectId: String(input.projectId || ""), episodeId: String(input.episodeId || ""),
    readBack: typeof input.readBack === "function" ? input.readBack : null,
  };
  mount(title, sub, editorHTML({ kind, source: prefill.source }), { flush: true });
  const textarea = textareaEl();
  textarea.value = prefill.text; // 值只经 .value 赋,不经 innerHTML
  syncEditorChrome();
  return true;
}

/** 关文档浮层(经壳的 beforeClose 守卫;测试与外部动作亦可直调) */
export function closeDoc() {
  if (!root) return false;
  overlayClose(DOC_LAYER_ID);
  return true;
}

// ── 编辑态交互(用户本人操作触发;零自动写面)────────────────────────────────

function onRootInput(event) {
  if (state?.mode !== "editor") return;
  const textarea = textareaEl();
  if (!textarea || event?.target !== textarea) return;
  const confirm = root?.querySelector?.('[data-live="doc-confirm"]');
  if (confirm) confirm.hidden = true;
  syncEditorChrome();
}

/** 读回校验:按秒比对节点现载荷原文(保鲜链 ≤10s 回注);超时如实提示,不冒充一致 */
async function verifyReadBack(savedText, attempts = 15) {
  for (let i = 0; i < attempts; i += 1) {
    const current = state?.readBack ? state.readBack() : undefined;
    const verdict = readBackState(savedText, current);
    if (verdict === "match") {
      setStatus("已保存，节点已回注一致", "ok");
      return "match";
    }
    if (i < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  setStatus("已保存；节点尚未回注新文本（保鲜链约 5–10 秒，或该节点载荷未带原文）", "");
  return "pending";
}

/** 保存(唯一调用点=用户点击「保存/保存并关闭」):对号骨架(暂存→可等待动作→等回执)→读回校验。
 *  F-2(1202 晚整改;D-7):经 detail.js 的 submitWithReceipt——同 kind 可并发在途(不拒任何一次
 *  点击);按 note(=saveId)精确对号,不把别笔回执当自己的;仅结局未知(上一笔超时未回执)时
 *  下次提交前两次只读定它的结局,仍未明才拒;被拒=不置 busy、不暂存,状态行给可读原因。 */
async function saveDoc({ closeAfter = false } = {}) {
  if (state?.mode !== "editor" || state.busy) return false;
  const textarea = textareaEl();
  if (!textarea) return false;
  const { kind, projectId, episodeId } = state;
  if (!projectId || !episodeId) {
    setStatus("此工作流未绑定来源项目与章节，无法保存（请从漫影项目重新打开工作流）", "error");
    return false;
  }
  const text = textarea.value;
  let outcome;
  try {
    outcome = await submitWithReceipt({
      kind: "stage-doc-save", label: "文档保存",
      onRefused: (message) => setStatus(message, "error"),
      onClaimed: () => {
        state.busy = true;
        syncEditorChrome();
        setStatus("保存中…");
      },
      onSettled: () => {
        if (state) {
          state.busy = false;
          syncEditorChrome();
        }
      },
      // ① 结构化载荷暂存(≤2 MiB;统一走 bridge-action.js bridgeFetch,令牌陈旧自愈)
      stash: async () => {
        const stashed = await bridgeFetch(`${BRIDGE_URL}/comfy/bridge/stage/doc`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId, episodeId, stageKey: kind, text }),
        });
        const stashData = await stashed.json().catch(() => ({}));
        if (!stashed.ok || !stashData?.saveId) throw new Error(sidecarError(stashData, stashed.status));
        return String(stashData.saveId);
      },
      // ② 可等待动作(note=saveId;每次保存都必须送达=kind 豁免去重)
      post: (saveId) => postActionAwaitable("stage-doc-save", saveId, projectId, episodeId),
    });
  } catch (error) {
    setStatus(`保存失败：${readableError(error)}`, "error");
    return false;
  }
  if (!outcome.submitted) return false;
  // ③ 宿主回执(审计/校验不过的拒绝原因原样回显,与 App 面同源;对号见 waitForActionReceipt)
  const receipt = outcome.receipt;
  if (!receipt) {
    setStatus("已提交，但宿主 20 秒内未回执（结果未知；在其回执前不能再次保存；不会自动重发）", "error");
    return false;
  }
  if (!receipt.ok) {
    setStatus(`保存被拒：${receipt.message || "未知原因"}`, "error");
    return false;
  }
  // ④ 已存:基线前移(此后无改动=不许再保存),读回校验
  state.baseline = text;
  setStatus("已保存", "ok");
  if (closeAfter) {
    // 保存成功后的关闭=程序性关闭:若走带守卫的 closeDoc 会被 guardClose 当「保存进行中」
    // 拦下=「保存并关闭」关不掉(自检实测抓出)。守卫要保的「未存改动」此刻已不存在
    // (基线已前移),故走壳的 force 关闭。
    state.dirty = false;
    state.busy = false;
    overlayClose(DOC_LAYER_ID, { force: true });
  } else {
    void verifyReadBack(text);
  }
  return true;
}

function onRootClick(event) {
  const button = event.target?.closest?.("[data-act]");
  const act = button?.getAttribute("data-act") || "";
  if (state?.mode === "editor") {
    if (act === "doc-save") { void saveDoc(); return; }
    if (act === "doc-save-close") { void saveDoc({ closeAfter: true }); return; }
    if (act === "doc-stay") {
      const confirm = root?.querySelector?.('[data-live="doc-confirm"]');
      if (confirm) confirm.hidden = true;
      return;
    }
    if (act === "doc-discard") {
      // 用户本人点「放弃修改并关闭」=明确放弃草稿(草稿只住内存,随层销毁)
      state.dirty = false;
      closeDoc();
      return;
    }
  }
  // 老载荷兜底:原入口(App 编辑浮层;在役桥动作 edit-doc,宿主侧保留)
  if (act === "doc-legacy-edit" && state) {
    postAction("edit-doc", state.kind, button, state.projectId || undefined, state.episodeId || undefined);
  }
}
