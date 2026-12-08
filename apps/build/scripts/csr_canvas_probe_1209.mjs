#!/usr/bin/env node
/**
 * CSR 换人实测配置·真实前端对拍探针(1209;零发车零写引擎)
 *
 * 回答的问题:真源里的画布件 换人-单链四节点-1208.json 打开后「跑的」是不是实测投单的那份图
 *   ——API 绿≠画布绿;画布件是 1209 用真实 ComfyUI 前端按名回填生成的,本探针既是生成器也是验收门。
 *
 *   A. 加载 --base(原厂界面图),按控件名把 --expect(实测投单图)里的值逐个填进去,
 *      导出执行图(graphToPrompt)与 --expect 逐节点/逐连线/逐参数对拍;一致才序列化画布件写 --out-gui;
 *   B. 换一个干净页面从盘上重新加载 --out-gui,再导出执行图对拍一次(证明盘上那份打开后跑的就是实测那份);
 *   C. 截图供目检(四节点在位、无缺节点定义)。
 *   任一段对拍不过即非零退出,且不写 --out-gui。
 *
 * 隔离与就绪判据照抄 multiseg_ui_canvas_probe.mjs:
 *   发车/写类接口硬拦;其余非 GET 与跨源请求伪造 200 空响应;websocket 伪造(队列恒 0)。只读引擎前端与节点定义。
 *
 * 用法(仓库根;W=apps/backend/comfyui/workflows/2_视频/H3视频/7_测试):
 *   node apps/build/scripts/csr_canvas_probe_1209.mjs \
 *     --base "$W/社区-CSR-人物场景替换-单链四节点.json" --expect "$W/换人-单链四节点-1208-api.json" \
 *     --out-gui <输出画布件> --report <报告 json> --shot <截图 png> [--origin http://192.168.0.101:17000]
 *   只复验已入库的画布件(不重新生成、不写任何文件):加 --verify-only,把 --base 换成已入库的画布件、--expect 照旧。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const origin = arg('--origin', 'http://192.168.0.101:17000');
const basePath = resolve(arg('--base', ''));
const expectPath = resolve(arg('--expect', ''));
const outGui = resolve(arg('--out-gui', ''));
const reportPath = resolve(arg('--report', ''));
const shotPath = arg('--shot') ? resolve(arg('--shot')) : null;
// 只复验:--base 当作盘上画布件加载对拍,不按名回填、不写 --out-gui
const verifyOnly = args.includes('--verify-only');
for (const [name, ok] of [['--base', !!arg('--base') && existsSync(basePath)], ['--expect', !!arg('--expect') && existsSync(expectPath)],
  ['--out-gui', verifyOnly || !!arg('--out-gui')], ['--report', !!arg('--report')]]) {
  if (!ok) { console.error(`缺少参数或文件不存在: ${name}`); process.exit(2); }
}

let playwright;
try { playwright = require(join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')); }
catch { console.error('playwright 运行时缺失(~/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright)'); process.exit(2); }
const cache = join(homedir(), 'Library/Caches/ms-playwright');
const shellDir = existsSync(cache) ? readdirSync(cache).filter(n => n.startsWith('chromium_headless_shell-')).sort().at(-1) : null;
const executable = shellDir ? join(cache, shellDir, 'chrome-headless-shell-mac-arm64/chrome-headless-shell') : undefined;
if (!executable || !existsSync(executable)) { console.error('缺 chromium headless shell(~/Library/Caches/ms-playwright/chromium_headless_shell-*)'); process.exit(2); }

const report = { origin, generatedSubmitted: false, blockedRequests: [], pageErrors: [], console: [], stage: 'launch' };
const save = () => { mkdirSync(dirname(reportPath), { recursive: true }); writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n'); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DIFF_KEYS = ['missingNodes', 'extraNodes', 'classMismatch', 'linkMismatch', 'scalarMismatch', 'extraInputs'];

/** 导出执行图 vs 实测投单图:逐节点/逐连线/逐参数。 */
function compare(expect, got) {
  const out = { missingNodes: [], extraNodes: [], classMismatch: [], linkMismatch: [], scalarMismatch: [], extraInputs: [], okNodes: [] };
  for (const [id, node] of Object.entries(expect)) {
    const g = got[id];
    if (!g) { out.missingNodes.push(id); continue; }
    let ok = true;
    if (g.class_type !== node.class_type) { out.classMismatch.push({ id, expected: node.class_type, got: g.class_type }); ok = false; }
    for (const [name, value] of Object.entries(node.inputs)) {
      const gv = g.inputs[name];
      if (!same(gv, value)) {
        ok = false;
        (Array.isArray(value) ? out.linkMismatch : out.scalarMismatch).push({ id, name, expected: value, got: gv === undefined ? '<absent>' : gv });
      }
    }
    const extra = Object.keys(g.inputs).filter(name => !(name in node.inputs));
    for (const name of extra) out.extraInputs.push({ id, name, got: g.inputs[name] });
    if (extra.length) ok = false;
    if (ok) out.okNodes.push(id);
  }
  out.extraNodes = Object.keys(got).filter(id => !(id in expect));
  return out;
}

const READY = () => {
  const app = window.comfyAPI?.app?.app;
  return Boolean(app?.graph && Array.isArray(app.graph.nodes) && app.graph.nodes.length > 0
    && typeof app.loadGraphData === 'function' && typeof app.graphToPrompt === 'function' && !app.configuringGraphLevel
    && Object.keys(window.LiteGraph?.registered_node_types ?? {}).length > 200);
};

/** 页面内:加载界面图 → (可选)按名改控件值 → 导出执行图 + 序列化画布件。setValues 为 null 时只加载对拍(复验模式)。 */
const LOAD_AND_EXPORT = async ({ graph, setValues }) => {
  const { app } = await import('/scripts/app.js'); const row = {};
  const sameInPage = (a, b) => JSON.stringify(a) === JSON.stringify(b);  // 页内自有,Node 侧的同名函数带不进来
  const lid = l => l == null ? null : (typeof l === 'object' ? l.id : l);
  const short = v => typeof v === 'string' && v.length > 200 ? `${v.slice(0, 200)}…(${v.length})` : v;
  const dump = () => Object.fromEntries(app.graph.nodes.map(n => [n.id, { type: n.type, mode: n.mode, title: n.title,
    inputs: n.inputs.map(i => ({ name: i.name, type: i.type, link: lid(i.link) })),
    outputs: n.outputs.map(o => ({ name: o.name, type: o.type, links: (o.links || []).map(lid) })),
    widgets: (n.widgets || []).map(w => ({ name: w.name, type: w.type, value: short(w.value), serialize: w.serialize ?? true })) }]));
  try {
    const opts = { skipAssetScans: true };
    await Promise.race([
      app.loadGraphData(graph, true, false, null, opts).catch(e => { if (e instanceof TypeError) return app.loadGraphData(graph, true, false, null); throw e; }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('loadGraphData timeout')), 30000)),
    ]);
    row.loaded = true;
    row.graphNodes = app.graph.nodes.length;
    row.graphLinks = app.graph.links instanceof Map ? app.graph.links.size : (app.graph.links || []).length;
    // 缺节点定义:前端对未知类名只会造裸 LGraphNode
    row.missingDefinitions = app.graph.nodes.filter(n => n.constructor.name === 'LGraphNode').map(n => ({ id: n.id, type: n.type }));
    row.dumpBefore = dump();
    row.set = [];
    for (const [id, spec] of Object.entries(setValues || {})) {
      const n = app.graph.getNodeById(Number(id));
      if (!n) { row.set.push({ id, error: 'node not found' }); continue; }
      for (const [name, value] of Object.entries(spec)) {
        const slot = n.inputs.find(i => i.name === name);
        const w = (n.widgets || []).find(x => x.name === name);
        if (w) {
          const prev = short(w.value); w.value = value;
          row.set.push({ id, name, widget: true, prev, now: short(w.value), took: sameInPage(short(w.value), short(value)) });
        } else if (slot) row.set.push({ id, name, linkSlot: true });
        else row.set.push({ id, name, unmapped: true, value });
      }
    }
    row.dumpAfter = dump();
    const result = await app.graphToPrompt();
    row.output = result.output;
    row.serialized = app.graph.serialize();
  } catch (error) { row.error = String(error); row.stack = String(error.stack).slice(0, 900); }
  return row;
};

let browser;
// 截图取景=全节点全景:全选后调前端自带的「适配选中节点」(新版前端画布铺满窗口、侧栏顶栏是浮层,手推视口坐标会被盖住)
const takeShot = async (page, path) => {
  await page.evaluate(async () => {
    const app = window.comfyAPI?.app?.app; const c = app?.canvas; if (!c) return;
    for (const n of app.graph.nodes) n.selected = true;
    try { if (typeof c.fitViewToSelectionAnimated === 'function') await c.fitViewToSelectionAnimated(); } finally {}
    await new Promise(r => setTimeout(r, 800));
    for (const n of app.graph.nodes) n.selected = false;
    c.setDirty(true, true);
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path });
};
const deadline = setTimeout(() => { report.timeout = report.stage; save(); browser?.close().finally(() => process.exit(2)); }, 300000);
try {
  browser = await playwright.chromium.launch({ headless: true, executablePath: executable });
  const newPage = async () => {
    const context = await browser.newContext({ viewport: { width: 1800, height: 1100 } });
    // 隔离口径(照抄 multiseg_ui_canvas_probe):发车/写类接口硬拦;其余非 GET 与跨源请求伪造 200 空响应
    const HARD_BLOCK = u => u.pathname === '/prompt' || u.pathname.startsWith('/upload') || u.pathname.startsWith('/view_api') || u.pathname.startsWith('/interrupt');
    await context.route('**/*', async route => {
      const request = route.request(); const u = new URL(request.url());
      const kind = HARD_BLOCK(u) ? 'hard' : u.origin !== origin ? 'cross-origin' : request.method() !== 'GET' ? 'non-GET' : null;
      if (!kind) return route.continue();
      if (report.blockedRequests.length < 80) report.blockedRequests.push({ kind, method: request.method(), url: request.url().slice(0, 140) });
      if (kind === 'hard') return route.abort();
      return route.fulfill({ status: 200, contentType: 'application/json', body: kind === 'cross-origin' ? '[]' : '{}' });
    });
    await context.routeWebSocket('**/*', route => {
      route.onMessage(message => { try { if (JSON.parse(String(message)).type === 'feature_flags') route.send(JSON.stringify({ type: 'feature_flags', data: {} })); } catch {} });
      route.send(JSON.stringify({ type: 'status', data: { status: { exec_info: { queue_remaining: 0 } }, sid: 'csr-isolated-browser' } }));
    });
    const page = await context.newPage();
    page.on('pageerror', e => { report.pageErrors.push(`${String(e).slice(0, 300)}\n    ${String(e.stack).split('\n').slice(0, 4).join('\n    ')}`); });
    page.on('console', msg => { if (msg.type() === 'error' || msg.type() === 'warning') { const t = msg.text().slice(0, 300); if (!report.console.includes(t) && report.console.length < 80) report.console.push(t); } });
    report.stage = 'navigate'; save();
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 30000 });
    report.stage = 'app ready'; save();
    await page.waitForFunction(READY, null, { timeout: 90000 });
    return page;
  };

  const baseGraph = JSON.parse(readFileSync(basePath, 'utf8'));
  const expect = JSON.parse(readFileSync(expectPath, 'utf8'));
  const pass = row => Boolean(row.output) && DIFF_KEYS.every(k => row.diff[k].length === 0) && row.missingDefinitions.length === 0;
  report.base = basePath; report.expect = expectPath;

  if (verifyOnly) {
    // ── 只复验:盘上画布件 → 导出对拍(零写入) ──
    const page = await newPage();
    const row = await page.evaluate(LOAD_AND_EXPORT, { graph: baseGraph, setValues: null });
    row.diff = compare(expect, row.output);
    report.verify = { ...row, output: undefined, serialized: undefined, dumpBefore: undefined };
    report.verify.ok = pass(row);
    if (shotPath) { try { await takeShot(page, shotPath); report.shot = shotPath; } catch (e) { report.shotError = String(e); } }
    report.stage = report.verify.ok ? 'done' : 'verify mismatch';
    await page.context().close();
    console.log(JSON.stringify({ verify: { ok: pass(row), nodes: row.graphNodes, links: row.graphLinks, missingDefinitions: row.missingDefinitions, diff: row.diff } }, null, 1));
    if (!report.verify.ok) process.exitCode = 1;
  } else {
  // ── A. 加载 --base + 按名改值 → 导出对拍 + 序列化 ──
  const pageA = await newPage();
  const rowA = await pageA.evaluate(LOAD_AND_EXPORT, { graph: baseGraph, setValues: Object.fromEntries(Object.entries(expect).map(([id, n]) => [id, n.inputs])) });
  rowA.diff = compare(expect, rowA.output);
  report.phaseA = { ...rowA, output: undefined, serialized: undefined, dumpBefore: undefined, dumpAfter: undefined };
  report.phaseA.ok = pass(rowA) && !rowA.set.some(s => s.unmapped || s.error);
  report.stage = 'phase A done'; save();
  if (!report.phaseA.ok) { report.stage = 'phase A mismatch'; save(); throw new Error(`A 段对拍不过: ${JSON.stringify({ diff: rowA.diff, missing: rowA.missingDefinitions, unmapped: rowA.set.filter(s => s.unmapped || s.error) })}`); }
  // 画布件落盘:换一份独立工作流 id(前端序列化会沿用 --base 的 id,两件同 id 会被前端当成同一个工作流);
  // 视口沿用 --base 的(四节点全景)。这两处改在 B 段之前——B 段验的就是最终落盘的那份。
  const gui = rowA.serialized; gui.id = randomUUID();
  if (baseGraph.extra?.ds) gui.extra = { ...(gui.extra || {}), ds: baseGraph.extra.ds };
  mkdirSync(dirname(outGui), { recursive: true });
  writeFileSync(outGui, JSON.stringify(gui, null, 2) + '\n');
  report.outGui = outGui; report.guiNodes = gui.nodes?.length; report.guiLinks = gui.links?.length;
  await pageA.context().close();

  // ── B. 盘上文件 → 干净页面重新加载 → 再导出对拍 ──
  const pageB = await newPage();
  const disk = JSON.parse(readFileSync(outGui, 'utf8'));
  const rowB = await pageB.evaluate(LOAD_AND_EXPORT, { graph: disk, setValues: null });
  rowB.diff = compare(expect, rowB.output);
  report.phaseB = { ...rowB, output: undefined, serialized: undefined, dumpBefore: undefined };
  report.phaseB.ok = pass(rowB);
  // ── C. 截图目检(全节点全景) ──
  if (shotPath) { try { await takeShot(pageB, shotPath); report.shot = shotPath; } catch (e) { report.shotError = String(e); } }
  report.stage = report.phaseB.ok ? 'done' : 'phase B mismatch';
  await pageB.context().close();
  const brief = row => ({ ok: pass(row), nodes: row.graphNodes, links: row.graphLinks, missingDefinitions: row.missingDefinitions, diff: row.diff });
  console.log(JSON.stringify({ A: brief(rowA), B: brief(rowB), outGui }, null, 1));
  if (!report.phaseB.ok) process.exitCode = 1;
  }
} catch (error) {
  report.error = String(error); report.errorStack = String(error.stack).slice(0, 1200);
  console.error('PROBE FAILED:', String(error));
  process.exitCode = 1;
} finally {
  clearTimeout(deadline); save(); await browser?.close().catch(() => {});
}
