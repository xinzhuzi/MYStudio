// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 画布内文档视图与编辑浮层契约钉(stage-ui/doc,1201 第三期 T3;R7;U-P8①)。
 * 跑法:node --test apps/backend/comfyui/my_nodes/web/stage-ui/doc.test.mjs
 * (后缀必须是 .mjs:引擎前端会把扩展目录下的 .js 当插件脚本加载,测试件一被
 * 加载就报错;同目录惯例见 web/*.test.mjs)
 *
 * 钉面:预填原文解析(载荷带 docText=App 存盘原文,不照抄重排版的 previewLines)、
 * 文档视图 HTML、保存钮/读回校验纯函数、编辑器 HTML、统一壳与关闭守卫源码契约
 * (画布内确认,非原生框;零浏览器持久化;写路唯一发起点=用户点击保存)、
 * stage-node.js 入口契约(script/scriptPlan「全文」与三型「编辑」本地开浮层)。
 * 真机点验项(AC-T3-1 md 成型截图/timeOrigin、AC-T3-2 保存后 ≤10s 保鲜回注、
 * AC-T3-3 App 面回归)另由验收员量。
 *
 * 双 runner 适配(detail.test.mjs 头注同口径)。
 */
const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const stripComments = (source) => source
  .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const doc = await import("./doc.js");
const DOC_SRC = readFileSync(path.resolve(HERE, "./doc.js"), "utf8");
const DOC_CODE = stripComments(DOC_SRC);
const STAGE_NODE_SRC = readFileSync(path.resolve(HERE, "../stage-node.js"), "utf8");

/** 按花括号配对截出函数体(detail.test.mjs 同款) */
function fnBody(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} 在案`);
  const open = src.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}" && (depth -= 1) === 0) return src.slice(start, i + 1);
  }
  throw new Error(`${name} 函数体未闭合`);
}

test("T3 resolveEditorPrefill: 载荷带原文 docText=预填原文(U-P8 补充裁定:不照抄重排版);老载荷无 docText=回落并如实标注来源", () => {
  const { resolveEditorPrefill } = doc;
  assert.equal(typeof resolveEditorPrefill, "function");
  // 原文含空行/缩进;previewLines 是归一化重排版——必须取原文
  const original = "# 第一场\n\n  独孤剑尘(低声):\n  你来了。\n\n# 第二场\n";
  const payload = { docText: original, previewLines: ["# 第一场", "", "独孤剑尘(低声):", "你来了。", "", "# 第二场"] };
  assert.deepEqual(resolveEditorPrefill(payload), { text: original, source: "docText" });
  // 老载荷(无 docText 字段):回落 previewLines 接回,来源如实标注(不冒充原文)
  const legacy = { previewLines: ["# 第一场", "", "正文"] };
  assert.deepEqual(resolveEditorPrefill(legacy), { text: "# 第一场\n\n正文", source: "previewLines" });
  assert.deepEqual(resolveEditorPrefill({}), { text: "", source: "none" });
  assert.deepEqual(resolveEditorPrefill(null), { text: "", source: "none" });
  // 空串原文≠缺字段:App 原文就是空=可编辑(空文本域)
  assert.deepEqual(resolveEditorPrefill({ docText: "", previewLines: ["占位"] }), { text: "", source: "docText" });
  // 非串 docText(坏载荷)=按缺字段处理
  assert.equal(resolveEditorPrefill({ docText: 7, previewLines: ["x"] }).source, "previewLines");
});

test("T3 docViewHTML: 走 markdown 渲染器(禁裸排);空文档=可读空态", () => {
  const { docViewHTML } = doc;
  assert.equal(typeof docViewHTML, "function");
  const html = docViewHTML({ docText: "# 第一场\n\n正文有 <b>尖括号</b>", previewLines: ["# 第一场", "正文"] });
  assert.match(html, /class="dc-doc ms-md"/);
  // 首帧纯文本回落/markdown 成型两态都不得把源文当 HTML 执行
  assert.doesNotMatch(html, /<b>尖括号<\/b>/);
  assert.match(html, /第一场/);
  // 空文档:可读空态,不摆空白页
  assert.match(docViewHTML({}), /class="dc-empty"/);
  assert.match(docViewHTML({}), /暂无/);
});

test("T3 saveButtonState/readBackState: 保存钮=有改动且非提交中才可用;读回校验三态", () => {
  const { saveButtonState, readBackState } = doc;
  assert.equal(typeof saveButtonState, "function");
  assert.equal(typeof readBackState, "function");
  assert.equal(saveButtonState({ dirty: false, busy: false }), false);
  assert.equal(saveButtonState({ dirty: true, busy: false }), true);
  assert.equal(saveButtonState({ dirty: true, busy: true }), false);
  assert.equal(readBackState("a", "a"), "match");
  assert.equal(readBackState("a", "b"), "mismatch");
  assert.equal(readBackState("a", undefined), "unavailable"); // 载荷未带原文=无从比对
  assert.equal(readBackState("a", null), "unavailable");
  assert.equal(readBackState("", ""), "match");
});

test("T3 editorHTML: 文本域+保存钮(初始禁用=未改动)+状态行+来源标注;老载荷=可读提示+旧入口兜底", () => {
  const { editorHTML } = doc;
  assert.equal(typeof editorHTML, "function");
  const html = editorHTML({ kind: "scriptPlan", source: "docText" });
  assert.match(html, /<textarea[^>]*data-live="doc-text"/);
  assert.match(html, /data-act="doc-save"[^>]*\sdisabled/);
  assert.match(html, /data-live="doc-status"/);
  assert.match(html, /data-dirty="false"/);
  assert.match(html, /存盘原文/); // 来源标注:预填=App 存盘原文
  assert.doesNotMatch(html, /doc-legacy-edit/);
  // 坏 kind 不浮层(可写集合外的型无编辑器)
  assert.equal(editorHTML({ kind: "assets", source: "docText" }), "");
  assert.equal(editorHTML({ kind: "storyboard", source: "docText" }), "");
});

test("T3 legacyNoticeHTML: 老载荷(未带原文)=不照抄重排版,给旧入口(App 编辑浮层)兜底", () => {
  const { legacyNoticeHTML } = doc;
  assert.equal(typeof legacyNoticeHTML, "function");
  const html = legacyNoticeHTML({ kind: "script", source: "previewLines" });
  assert.match(html, /data-live="doc-legacy"/);
  assert.match(html, /未携带存盘原文/);
  assert.match(html, /data-act="doc-legacy-edit"/);
  assert.doesNotMatch(html, /<textarea/);
});

test("T3 open/close 契约: 统一壳承载铺满;无 DOM 环境=false;关闭守卫=画布内确认(非原生框);零浏览器持久化、零 setInterval", () => {
  const { openDocView, openDocEditor, closeDoc, DOC_LAYER_ID } = doc;
  assert.equal(typeof openDocView, "function");
  assert.equal(typeof openDocEditor, "function");
  assert.equal(DOC_LAYER_ID, "my-stage-doc");
  assert.equal(openDocView({ kind: "script", payload: { docText: "x" } }), false);
  assert.equal(openDocEditor({ kind: "script", payload: { docText: "x" } }), false);
  assert.equal(closeDoc(), false);
  assert.match(DOC_CODE, /from "\.\/overlay\.js"/);
  assert.match(DOC_CODE, /maximized: true/);
  assert.match(DOC_CODE, /beforeClose/);
  // 「保存并关闭」=保存成功后的程序性关闭,必须越过守卫(守卫会把 busy 态误判成「保存进行中」
  // 而拦下=关不掉;自检实测抓出,钉死)
  assert.match(DOC_CODE, /overlayClose\(DOC_LAYER_ID, \{ force: true \}\)/);
  assert.equal(fnBody(DOC_SRC, "closeDoc").includes("{ force: true }"), false); // 用户手动关闭仍过守卫
  // 原生框清零+零浏览器持久化(草稿只住内存;P0 三铁律)
  assert.doesNotMatch(DOC_CODE, /window\.confirm|window\.alert|window\.prompt/);
  assert.doesNotMatch(DOC_CODE, /localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(DOC_CODE, /setInterval\(/);
  // 写路:暂存 POST+可等待动作(统一走 bridge-action.js);全文件恰一处
  assert.match(DOC_CODE, /from "\.\.\/bridge-action\.js"/);
  assert.match(DOC_CODE, /\/comfy\/bridge\/stage\/doc/);
  assert.equal((DOC_CODE.match(/postActionAwaitable\("stage-doc-save"/g) || []).length, 1);
  // 旧入口兜底仍走既有桥动作 edit-doc(在役入口不替换,只作老载荷兜底);兜底态必须带
  // 项目/章身份——postAction 对缺来源的动作直接劝返,缺身份=死钮(自检实测抓出,钉死)
  assert.match(DOC_CODE, /postAction\("edit-doc"/);
  // (openDocEditor 的参数表带 `= {}` 缺省花括号,花括号配对截体会截停在参数表——直接对源码整段匹配)
  assert.match(DOC_CODE, /mode: "legacy", kind, payload,\s*projectId: String\(input\.projectId \|\| ""\), episodeId: String\(input\.episodeId \|\| ""\),/);
  assert.match(DOC_CODE, /postAction\("edit-doc", state\.kind, button, state\.projectId \|\| undefined, state\.episodeId \|\| undefined\)/);
});

test("T3 stage-node 入口契约: script/scriptPlan「全文」与三型「编辑」本地开浮层(不再过桥);详情五型入口不变", () => {
  assert.match(STAGE_NODE_SRC, /import \{ openDocEditor, openDocView \} from "\.\/stage-ui\/doc\.js"/);
  const wire = fnBody(STAGE_NODE_SRC, "wireActions");
  assert.match(wire, /openDocFor\(node, note, "view"\)/);
  assert.match(wire, /openDocFor\(node, note, "edit"\)/);
  // 详情五型(assets/storyboard/storyboardTable/remotionProduction/workbench)仍走 openDetail
  assert.match(wire, /if \(kind0 === "view-doc"\) \{\s*const note = button\.dataset\.note \|\| "";\s*if \(DOC_VIEW_LABELS\[note\]\) \{/);
  assert.match(wire, /openDetail\(\{ kind: button\.dataset\.note, \.\.\.detailContext\(node\) \}\)/);
  const menu = STAGE_NODE_SRC.slice(
    STAGE_NODE_SRC.indexOf("getExtraMenuOptions"),
    STAGE_NODE_SRC.indexOf("onNodeCreated"),
  );
  assert.match(menu, /openDocFor\(this, action\.noteKey, "view"\)/);
  assert.match(menu, /openDocFor\(this, action\.noteKey, "edit"\)/);
  // 读回校验取数口:传给编辑器的是「节点现载荷的 docText」(保鲜链回注后即翻新)
  assert.match(fnBody(STAGE_NODE_SRC, "openDocFor"), /docText/);
});

test("F-2(1202 晚整改)文档保存回执对号: 保存经 detail.js 的对号骨架 submitWithReceipt;被拒(结局未知清场不放)=不置 busy、不暂存、状态行可读提示;超时如实「结果未知」", () => {
  // (saveDoc 的参数表带 `= {}` 缺省花括号,花括号配对截体会截停在参数表——对代码面整段匹配)
  assert.match(DOC_CODE, /import \{ submitWithReceipt \} from "\.\/detail\.js";/);
  assert.doesNotMatch(DOC_CODE, /waitForActionReceipt\(/); // 等回执收进对号骨架,doc.js 不再直调
  const saveAt = DOC_CODE.indexOf("async function saveDoc(");
  const save = DOC_CODE.slice(saveAt, DOC_CODE.indexOf("function onRootClick", saveAt));
  assert.match(save, /await submitWithReceipt\(\{\s*kind: "stage-doc-save", label: "文档保存",/);
  assert.match(save, /post: \(saveId\) => postActionAwaitable\("stage-doc-save", saveId, projectId, episodeId\)/);
  assert.match(save, /onRefused: \(message\) => setStatus\(message, "error"\)/);
  // 提交中(busy)只在闸批下之后置位(onClaimed):被闸拒的保存不得把编辑器锁成「提交中」
  assert.match(save, /onClaimed: \(\) => \{\s*state\.busy = true;/);
  const claimAt = save.indexOf("await submitWithReceipt(");
  const busyAt = save.indexOf("state.busy = true");
  assert.ok(claimAt >= 0 && busyAt > claimAt, "busy 置位须在对号骨架调用之内(onClaimed)");
  // 超时=如实「结果未知」(不冒充已保存);被拒/超时都 return false(不前移基线、不关层)
  assert.match(save, /结果未知/);
  assert.match(save, /if \(!outcome\.submitted\) return false;/);
  // 评审意见(a,1203):注释与现行实现一致——同 kind 可并发在途、按 note 精确对号、仅结局未知时下次
  // 提交前两次只读(D-7)。钉在原文面 DOC_SRC(含注释):DOC_CODE 剥了注释,钉不到陈旧注释
  assert.doesNotMatch(DOC_SRC, /单飞闸|占闸/, "doc.js 全文(含注释)不再称「单飞闸/占闸」——单飞闸已随 D-7 退役");
  // F-6(1202 晚整改;备选 α,主会话代裁 D-8):宿主拒绝(审计/校验不过、画布 JSON 输入)的回执=
  // 状态行「保存被拒：…」并 return false——在基线前移与读回校验之前(被拒的保存不进读回,
  // 不会误报「尚未回注」);被接受的输入才进读回,读回对它恒精确
  const refuseAt = save.indexOf("setStatus(`保存被拒：");
  const readBackAt = save.indexOf("verifyReadBack(text)");
  assert.ok(refuseAt >= 0 && readBackAt > refuseAt, "拒绝分支须在读回校验之前");
  assert.match(save, /if \(!receipt\.ok\) \{\s*setStatus\(`保存被拒：\$\{receipt\.message \|\| "未知原因"\}`, "error"\);\s*return false;\s*\}/);
});

test("1205 装机读数修: 确认条带 hidden 时真的不显示——注入样式须有只管 .dc-confirm[hidden] 的不显示规则", () => {
  // 装机真机读数(evidence-accept-1205 p5-doc-d3):浮层一开、文本没改过、「保存」键是灰的,确认条
  // 却画着「有未保存的修改。…」——confirmHidden:true 而计算样式 display:flex。成因=STYLES 的
  // .dc-confirm{display:flex} 是作者样式,盖过浏览器对 hidden 的默认隐藏(UA 的 [hidden]{display:none})。
  // 显隐逻辑(切换 hidden 属性)不动;注入的样式里补一条带属性选择器、压得过它的规则
  const { editorHTML } = doc;
  // 骨架:确认条初始带 hidden 属性(关闭守卫触发才显)
  assert.match(editorHTML({ kind: "script", source: "docText" }), /<div class="dc-confirm" data-live="doc-confirm" hidden>/);
  // 注入的样式文本(const STYLES 模板串)
  const stylesAt = DOC_SRC.indexOf("const STYLES = `");
  assert.ok(stylesAt >= 0, "STYLES 在案");
  const styles = DOC_SRC.slice(stylesAt + "const STYLES = `".length, DOC_SRC.indexOf("`;", stylesAt));
  // 守卫放行后的显示态照旧(不靠拆掉 display:flex 来「修」)
  assert.match(styles, /\.dc-confirm\s*\{[^}]*display\s*:\s*flex/, ".dc-confirm 非 hidden 态仍须是 flex");
  assert.match(styles, /\.dc-confirm\[hidden\]\s*\{[^}]*display\s*:\s*none/, "确认条带 hidden 属性时必须不显示:注入样式缺 .dc-confirm[hidden]{display:none} 规则");
});
