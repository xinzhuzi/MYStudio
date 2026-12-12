// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

/**
 * 漫影工作流单实例打开协议 v3(open-workflow 模块,09-13 模块拆分)。
 * window.__myOpenWorkflow 锚=ComfyCanvasStudio 探测助手契约。
 */

import { myToast } from "./ui-feedback.js";
import { resolveOpenWorkflowDecision, resolveEntryBinding, extractContentAnchor } from "./open-workflow-decision.mjs";
import { emitOpenReceipt } from "./open-receipt.mjs";

const MY_STORE_BASE = "workflows/";

function cloneGraph(graph) {
  return JSON.parse(JSON.stringify(graph));
}

/** 静默关掉匹配的旧签(跳过活跃签,避免关掉活跃工作流后 activeWorkflow 悬挂)。
 * 09-12 实弹修正:历史带号残留「…chapter-001 (N).json」也一并匹配(防复用
 * 分支失效期堆积的草稿跨重载恢复后长存)。 */
async function closeStaleWorkflows(svc, match) {
  for (const wf of [...(svc.openWorkflows || [])]) {
    if (!match(wf)) continue;
    if (typeof svc.isActive === "function" && svc.isActive(wf)) continue;
    try { await svc.closeWorkflow(wf); } catch (error) { /* 已关/失败:下一轮兜底 */ }
  }
}

/** 主线签匹配器:精确库路径 + 带号复本(base (N).json)。 */
function mainlineTabMatcher(libraryPath) {
  const base = libraryPath.replace(/\.json$/, "");
  const re = new RegExp("^" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "( \\(\\d+\\))?\\.json$");
  return (wf) => wf.path === libraryPath || (wf.isTemporary && re.test(wf.path));
}

/**
 * 1213 默认视口修法(第五期 P1「默认打开时节点被 ComfyUI 界面压住」真机没收口的
 * 那一项,取证见第五期 research/real-machine-acceptance-1211.md §4.1):ComfyUI
 * 前端每次装载,开头给当前页签的视口拍快照(ChangeTracker.deactivate → store),
 * 收尾写回(resetAndRestoreTracker → reset → restore)——页签自己记的位置优先于
 * 图里的 extra.ds。进画布那一刻页签里记的是空白画布的 100%/原点,模板自带的视口
 * (分镜工作流.json 的 extra.ds)中段写上去、收尾被盖掉,画布按 100% 打开。
 * 做法:本文档头一回装载阶段图之前,先把画布摆到图自带的视口,快照拍到的就是
 * 模板视口。
 * 只管头一回:之后用户摆过的视口照旧保留(装载本身就会保留;之后的装载每 5 秒
 * 就来一次,若按「画布是否空白」判,用户重置的视图会被摆回去)。头一回走了不装载
 * 的短路(主线签有未保存修改 / 同章不重开)同样算用过;头一回在装载之前抛了错
 * 不算用过(宿主吞掉异常后 5 秒重发,那一次照摆)。「用过」记在 window.__myStageViewOpened
 * (一个文档一个;重载画布页即重来)。旧前端没有页签服务的那条兜底不在此列。
 */

/** 阶段图 = 含漫影环节节点的图(与 cleanupLegacyUnsavedTabs 的 isOurStage 同款双型)。 */
function isStageGraph(graph) {
  return Array.isArray(graph?.nodes)
    && graph.nodes.some((n) => n && (n.type === "MyStage" || n.type === "ManyingStage"));
}

/** 本次打开要不要摆视口:是阶段图,且本文档还没为它装载过。调用处紧挨装载之前。 */
function stageViewSeedPending(graph) {
  return isStageGraph(graph) && window.__myStageViewOpened !== true;
}

/** 装载阶段图之前调:记下「本文档已装载过」,并把画布摆到图自带的视口。图自带的视口
 *  用不了(缺、缩放不在 0.1–10 之间〔上游装载时的钳制范围〕、平移不是两个有限数)就
 *  只记不摆,交给上游装载自己处理。 */
function seedStageView(app2, graph) {
  window.__myStageViewOpened = true;
  try {
    const view = graph?.extra?.ds;
    const ds = app2?.canvas?.ds;
    const offset = ds?.offset;
    if (!Array.isArray(offset) || !view || !Number.isFinite(view.scale) || !(view.scale >= 0.1 && view.scale <= 10)
      || !Array.isArray(view.offset) || !Number.isFinite(view.offset[0]) || !Number.isFinite(view.offset[1])) return false;
    ds.scale = view.scale;
    offset[0] = view.offset[0];
    offset[1] = view.offset[1];
    if (typeof app2.canvas.setDirty === "function") app2.canvas.setDirty(true, true);
    return true;
  } catch (error) { return false; /* 摆不了就按原样走 */ }
}

/** 字符串名装载(第 4 参是名字、不是条目)前摆视口:这条路上装载开头拍快照的是当时的
 *  活跃签,活跃签不是我们的签就不摆——否则那张页签记下的位置变成模板视口,用户切回去
 *  视图就错了。 */
function seedStageViewOnOwnTab(app2, graph, svc, matcher) {
  window.__myStageViewOpened = true;
  const active = svc.activeWorkflow;
  if (active && !matcher(active)) return false;
  return seedStageView(app2, graph);
}

/**
 * 打开漫影工作流(单实例,v3=实例分支)。
 * 09-12 实弹定谳:字符串名分支的 id 配对(activeState.id vs 画布 serialize id)
 * 在「库条目会被重派 id、画布 id 不随 configure 走」的现实下结构性不可满足
 * →每次落 createNewTemporary 叠 "(N)"。改走**实例分支**:loadGraphData 第 4 参
 * 传工作流实例(store 条目),activateLoadedWorkflow 直接 openWorkflow+reset,
 * 零临时签零 id 匹配;单实例由 store openWorkflow 的路径注册天然保证。
 * @param name 库内相对路径(含子目录与 .json)——兜底路径的命名与清扫锚点。
 * @param graph 库里还没有该文件时的兜底图内容(宿主生成器产物)。
 */
async function openWorkflowSingleInstanceInner({ name, graph }) {
  const app2 = window.app;
  const libraryPath = MY_STORE_BASE + name;
  const svc = app2?.extensionManager?.workflow;
  if (!app2 || typeof app2.loadGraphData !== "function") return { ok: false, mode: "no-app" };
  // 旧前端无扩展面:带名临时兜底(零 Unsaved Workflow 底线仍成立)
  if (!svc || typeof svc.loadWorkflows !== "function" || typeof svc.getWorkflowByPath !== "function"
    || typeof svc.openWorkflow !== "function") {
    await app2.loadGraphData(cloneGraph(graph), true, true, name);
    return { ok: true, mode: "named-temp" };
  }
  // 1213 本文档还没为阶段图装载过:下面各装载点紧挨 loadGraphData 之前把画布摆到模板视口
  const seedView = stageViewSeedPending(graph);
  // Q3a 顺带清场:自动打开的历史 Unsaved 产物(可从应用数据再生)静默关
  await cleanupLegacyUnsavedTabs();
  // 索引每页一次(重复 loadWorkflows 会重载条目重派 id,实例引用也会换——
  // 拿稳条目实例是实例分支的前提)
  if (!window.__myWfIndexed) {
    try { await svc.loadWorkflows(); } catch (error) { /* 索引失败→走兜底 */ }
    window.__myWfIndexed = true;
  }
  let entry = null;
  try { entry = svc.getWorkflowByPath(libraryPath) || null; } catch (error) { entry = null; }
  if (!entry) {
    // 保鲜链新写入的文件可能未入索引:重索引一次再找(仅条目缺失时)
    try { await svc.loadWorkflows(); } catch (error) { /* 二次失败→走兜底 */ }
    try { entry = svc.getWorkflowByPath(libraryPath) || null; } catch (error) { entry = null; }
  }
  const matcher = mainlineTabMatcher(libraryPath);
  const active = svc.activeWorkflow;
  // 陈旧修改标志自愈(09-12 同页切内容实测):上游装载序列在 loadGraphData 后
  // reset() 不重评 isModified,程序化装载恒带假 true → Q1a「保用户修改」会把
  // 主线刷新(切章/保鲜链重写后再点)全部误吞。图态确等时重评翻回 false;
  // 真用户修改(态不等)重评后仍 true,保用户态语义不受影响。自愈失败按原样走。
  try {
    const tracker = active && active.changeTracker;
    if (active && active.isModified && tracker && typeof tracker.updateModified === "function") {
      tracker.updateModified();
    }
  } catch (error) { /* 宁保勿丢 */ }
  // Q1a 刷新策略(用户裁定):我们的主线签已开且有未保存修改→保留用户状态,
  // 只确保激活,不重载(主线条目与同名临时签都算"我们的主线")
  if (active && (active.path === libraryPath || matcher(active)) && active.isModified) {
    try { await svc.openWorkflow(active); } catch (error) { /* 已活跃:幂等 */ }
    if (seedView) window.__myStageViewOpened = true; // 1213 不装载也算用过:之后用户摆的视口不再动
    return { ok: true, mode: "kept-modified" };
  }
  // 短路判定收进纯函数 resolveOpenWorkflowDecision(四审E组 L3,design §1.2 案A):
  // · kept-modified 已由上方 Q1a 分支返回,此处 decision 不会是该值;
  // · 名匹配且路径同(内容锚即本库路径)→ 维持旧短路 named-active 不重开;
  // · 名匹配但路径异(章翻转死点:每章同名临时签,活跃签=上一章,entry=null)
  //   且未过 kept-modified 门 → 不再短路,refresh-active:本次 graph 装进当前
  //   活跃签(loadGraphData 替换画布内容,不开新签——原短路「重复 open 恒一签」
  //   的防叠号语义保留),死点消除:每次 open 恒装载本次 graph,画布恒本章内容。
  // 1015 内容锚(甲案):named-active 短路面的残余窗守门——同路径+库无条目时,
  // 活跃签内容可能停在旧章(LF20 站5:ch003 空章态戳恒 chapter-002)。比锚:
  // 活跃签 activeState 的章戳 vs 本次 graph 的章戳(extractContentAnchor),
  // 两侧都有锚且不等 → contentAnchorMatch=false(交决策面破短路重注入);
  // 任一侧无戳(静态库流 qi21 等/缺戳旧图)=null → fail-open 维持旧短路零波及。
  // 全 try/catch,锚故障按 null 走,绝不咬打开主路。
  let contentAnchorMatch = null;
  try {
    const activeAnchor = extractContentAnchor(active?.activeState ?? null);
    const incomingAnchor = extractContentAnchor(graph ?? null);
    if (activeAnchor !== null && incomingAnchor !== null) {
      contentAnchorMatch = activeAnchor === incomingAnchor;
    }
  } catch (error) { contentAnchorMatch = null; /* 锚故障维持旧短路 */ }
  const decision = resolveOpenWorkflowDecision({
    hasEntry: !!entry,
    activeMatchesMainline: !!(active && matcher(active)),
    activeIsModified: !!(active && active.isModified),
    samePath: !!(active && active.path === libraryPath),
    contentAnchorMatch,
  });
  if (decision === "named-active") {
    if (seedView) window.__myStageViewOpened = true; // 1213 同上:不装载也算用过
    return { ok: true, mode: "named-active" };
  }
  if (decision === "refresh-active-content") {
    // 1015 甲案:同路径残余窗(签停旧章)——同款 loadGraphData 装当前签,不开新签
    // 零叠号;注入图自带新章戳,盖戳无需引擎侧补动作,mode 串即收据见证。
    if (seedView) seedStageViewOnOwnTab(app2, graph, svc, matcher);
    await app2.loadGraphData(cloneGraph(graph), true, true, name);
    return { ok: true, mode: "named-active-content-refreshed" };
  }
  if (decision === "refresh-active") {
    if (seedView) seedStageViewOnOwnTab(app2, graph, svc, matcher);
    await app2.loadGraphData(cloneGraph(graph), true, true, name);
    return { ok: true, mode: "named-active-refreshed" };
  }
  // 清带号残留与同名旧临时签(非活跃;活跃的由上面短路或下一轮收敛)
  await closeStaleWorkflows(svc, matcher);
  if (entry) {
    try {
      // 已载且未修改:load() 缓存命中不读盘(上游语义 Directly returns if already
      // loaded)——保鲜链同页重写库文件后(切章/后台生成落地),不 force 重读
      // activeState 永远停在旧内容,主线卡刷新拿不到新章。有未保存修改(草稿)
      // 不 force,保留用户态(Q1a 同理)。
      await entry.load(entry.isLoaded && !entry.isModified ? { force: true } : undefined);
    } catch (error) {
      entry = null; // 文件读失败(刚被删等)→按兜底图走
    }
    if (entry) {
      // L3b(mustFix 复审 1014)临时条目伪库条目形态:宿主每章同名(named-temp
      // 落地签被 deployed store 注册进索引,getWorkflowByPath 会捞到),
      // entry.load 对临时签原地早退不读盘,content 取 entry.activeState=上章旧图
      // →画布恒上章。binding 见 open-workflow-decision.mjs:临时条目 content=
      // 本次 graph(与 named-temp 兜底同源)、mode=named-temp-refreshed;
      // 库条目维持 entry.activeState+library-bound 语义零动。
      const binding = resolveEntryBinding({
        entryIsTemporary: !!entry.isTemporary,
        entryContent: entry.activeState,
        graph,
      });
      await svc.openWorkflow(entry); // 未开→注册+激活;已开→激活;活跃→早退(路径注册=单实例)
      if (seedView) seedStageView(app2, binding.content); // 1213 紧挨装载之前摆(条目没开着时 openWorkflow 先装载了一次,上一张页签的快照在那次装载开头已经拍完)
      await app2.loadGraphData(cloneGraph(binding.content), true, true, entry); // 实例分支:零临时签
      try { entry.changeTracker?.updateModified(); } catch (error) { /* 装载后重评:消程序化装载的假「未保存」点 */ }
      await cleanupLegacyUnsavedTabs(); // 主线接管活跃位后,再清一轮旧 Unsaved
      return { ok: true, mode: binding.mode };
    }
  }
  if (seedView) seedStageViewOnOwnTab(app2, graph, svc, matcher);
  await app2.loadGraphData(cloneGraph(graph), true, true, name);
  return { ok: true, mode: "named-temp" };
}

/** 1015 LF21 收据通道:await 内层→发射 mode 收据→原样 return。一处包裹
 *  覆盖全部 8 个 mode 分支(含 no-app;1015 甲案新增
 *  named-active-content-refreshed=内容锚不符的同路径残余窗重注入)。fire-and-
 *  forget 同源 fetch 落引擎侧 /my_bridge/open_receipt(双落盘 <comfy-home>/logs
 *  JSONL + engine.log,见 open-receipt.mjs / open_receipt_server.py)。收据故障
 *  全吞(发射器自身全容错),决策/装载语义零动;侧栏具名导入与宿主注入 window
 *  锚两条调用路都过本 wrapper。 */
async function openWorkflowSingleInstance(args) {
  const result = await openWorkflowSingleInstanceInner(args);
  try {
    emitOpenReceipt({ name: args?.name, mode: result?.mode, ok: result?.ok });
  } catch (error) { /* 收据失败绝不咬打开主路 */ }
  return result;
}
// ── 启动清扫器(09-15 协调档案:引擎 userdata 回写残留根治)─────────────
// ComfyUI workflow store 的持久化索引(localStorage)残留旧主线索引时,标签
// 恢复+自动保存会把图写回 分镜/** 或 漫影/** 旧路径。装载期扫一遍:旧路径
// 条目优先 deleteWorkflow(连文件带索引一并清),不可删则关签断引用。
function sweepStaleStoryboardEntries() {
  const svc = window.app?.extensionManager?.workflow;
  if (!svc || !Array.isArray(svc.openWorkflows)) return false;
  let swept = 0;
  for (const wf of [...svc.openWorkflows]) {
    const path = String(wf.path || "");
    if (!/^(workflows\/)?(分镜|漫影)\//.test(path)) continue;
    try {
      if (typeof svc.deleteWorkflow === "function" && !wf.isTemporary) {
        void svc.deleteWorkflow(wf); swept += 1; continue;
      }
      if (typeof svc.closeWorkflow === "function" && !(typeof svc.isActive === "function" && svc.isActive(wf))) {
        void svc.closeWorkflow(wf); swept += 1;
      }
    } catch (error) { /* 下一轮兜底 */ }
  }
  if (swept > 0) console.warn("[my] 清扫旧路径工作流索引", swept, "条");
  return true;
}
if (!window.__myStaleSweepScheduled) {
  window.__myStaleSweepScheduled = true;
  // window.app 异步赋值→轮询等服,拿到即扫(一次性;open 协议内还会再扫)
  let attempts = 0;
  const poll = () => {
    if (sweepStaleStoryboardEntries() || attempts > 40) return;
    attempts += 1;
    setTimeout(poll, 500);
  };
  poll();
}

window.__myOpenWorkflow = openWorkflowSingleInstance;
// 旧锚别名:装机旧 asar/旧探针脚本仍探测 __manyingOpenWorkflow(改名过渡期双导出)
window.__manyingOpenWorkflow = window.__myOpenWorkflow;

/**
 * 旧 "Unsaved Workflow(N)" 签清场(Q3a 用户裁定):只关「图内含漫影环节节点」
 * 的(自动打开历史产物,可从应用数据再生);用户手搭(无漫影节点)一律不动。
 * 幂等:每次协议打开都会再扫一遍;活跃签跳过(由打开流程接管后再清)。
 */
async function cleanupLegacyUnsavedTabs() {
  const svc = window.app?.extensionManager?.workflow;
  if (!svc || !Array.isArray(svc.openWorkflows)) return;
  for (const wf of [...svc.openWorkflows]) {
    const file = String(wf.path || "").split("/").pop() || "";
    // 09-12 标题改「分镜工作流」:旧命名形态(· 章 / (N 章))的标签一并清——
    // 库文件已由保鲜链删除,残留标签=孤儿临时签;09-14 `_my` 后缀裁定:
    // 无后缀与 _my 两种旧现名同样按旧名清,`MY-` 新名不命中(^锚定)
    const legacy =
      /^Unsaved Workflow( \(\d+\))?\.json$/.test(file) ||
      /^分镜工作流(_my)?( · .+| \(\d+ 章\))?\.json$/.test(file);
    if (!legacy) continue;
    const nodes = wf.activeState?.nodes;
    // 关闭判据两形态:①装过我们的图(含 MyStage)→孤儿主线签;
    // ②纯空白(零节点,引擎冷启自带的初始签)→关之无损,用户真在空白签
    // 上搭过的图(有节点但无 MyStage)不动。
    const isOurStage = (n) => n && (n.type === "MyStage" || n.type === "ManyingStage");
    if (!Array.isArray(nodes) || !(nodes.length === 0 || nodes.some(isOurStage))) continue;
    if (typeof svc.isActive === "function" && svc.isActive(wf)) continue;
    try { await svc.closeWorkflow(wf); } catch (error) { /* 下一轮兜底 */ }
  }
}

// ── 排队新鲜度闸(09-16 用户令:旧标签揣旧默认三次咬人,根除)──────
// 规则:排队瞬间,活跃签若是我们仓库库路径(workflows/ 前缀)且 changeTracker
// 判"干净"(=非用户修改;程序化装载的假脏已有 updateModified 自愈归一),
// force 重读库文件——文件内容已变(参数定档/打包/保鲜链落在背后)就静默
// 刷新画布到新版再排队,零用户损失;用户真改过的脏签只提醒不强刷。
// 闸自身全 try/except,任何故障绝不挡排队。
// 1128 二期 R4-反馈:自绘底部居中提示条退役,转发官方服务薄包装(缺席回落
// 右下角自绘,观感同款);保底纪律不变——本函数自身 try 全包,官方服务缺席
// 回落自绘,绝不挡排队(design §9.2.1 表末行)。
function myFreshnessToast(msg, warn = false) {
  try {
    myToast(msg, { kind: warn ? "warning" : "success" });
  } catch (error) { /* 提示失败无碍 */ }
}

export async function queueFreshnessGate() {
  const app2 = window.app;
  const svc = app2?.extensionManager?.workflow;
  const active = svc?.activeWorkflow;
  if (!active?.path || !String(active.path).startsWith(MY_STORE_BASE)) return false;
  let modified = false;
  try { modified = !!active.isModified; } catch (error) { /* 无碍 */ }
  try {
    const entry = svc.getWorkflowByPath(active.path) || null;
    if (!entry) return false;
    const before = JSON.stringify(active.activeState ?? null);
    await entry.load({ force: true });
    const fresh = JSON.stringify(entry.activeState ?? null);
    if (fresh === before) return false; // 文件没变,零动作
    if (modified) {
      myFreshnessToast("工作流文件已更新;你画布有自定义修改,未自动刷新——要新版默认请从侧栏重新打开", true);
      return false;
    }
    await app2.loadGraphData(cloneGraph(entry.activeState), true, true, entry);
    try { entry.changeTracker?.updateModified(); } catch (error) { /* 装载后重评 */ }
    myFreshnessToast("检测到工作流新版本:已自动刷新默认值(如提示词/参数)后再排队");
    return true;
  } catch (error) {
    return false; // 闸故障绝不挡排队
  }
}

if (!window.__myQueueFreshnessHooked) {
  window.__myQueueFreshnessHooked = true;
  const hook = async () => { try { await queueFreshnessGate(); } catch (error) { /* 无碍 */ } };
  const app2 = window.app;
  if (app2 && typeof app2.queuePrompt === "function") {
    const origQueue = app2.queuePrompt.bind(app2);
    // 先闸后队:刷新完成才放行序列化,本单即吃到新默认(竞态修正)
    app2.queuePrompt = async (...args) => { await hook(); return origQueue(...args); };
  }
}

export { MY_STORE_BASE, cloneGraph, closeStaleWorkflows, mainlineTabMatcher, openWorkflowSingleInstance, cleanupLegacyUnsavedTabs };
