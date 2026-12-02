/** Isolated GET-only browser; loads and exports both product canvases. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('/Users/zhengbingjin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const output = fileURLToPath(new URL('../../output/automation/qi21-upscale-1128/', import.meta.url));
const config = JSON.parse(readFileSync(output + 'browser-config.json', 'utf8'));
const report = { cases: [], blocked: [], pageErrors: [], submitted: false };
const browser = await chromium.launch({ headless: true, executablePath: '/Users/zhengbingjin/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell' });
try {
  const context = await browser.newContext();
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET' || url.origin !== config.origin || url.pathname === '/prompt') {
      report.blocked.push({ method: request.method(), path: url.pathname });
      return route.abort();
    }
    return route.continue();
  });
  await context.routeWebSocket('**/*', route => {
    route.onMessage(message => {
      try {
        if (JSON.parse(String(message)).type === 'feature_flags') route.send(JSON.stringify({ type: 'feature_flags', data: {} }));
      } catch {}
    });
    route.send(JSON.stringify({ type: 'status', data: { status: { exec_info: { queue_remaining: 0 } }, sid: 'isolated-upscale-check' } }));
  });
  const page = await context.newPage();
  page.on('pageerror', e => report.pageErrors.push(String(e)));
  await page.goto(config.origin, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.comfyAPI?.app?.app?.isGraphReady === true, null, { timeout: 45000 });
  for (const file of config.files) {
    const graph = JSON.parse(readFileSync(file, 'utf8'));
    const result = await page.evaluate(async graph => {
      const { app } = await import('/scripts/app.js');
      await app.loadGraphData(graph, true, false, null, { skipAssetScans: true });
      const gate = app.graph.getNodeById(504);
      const control = gate.widgets.find(w => w.name === 'mode');
      if (!control) throw new Error(JSON.stringify({ type: gate.type, widgets: gate.widgets?.map(w => ({ name: w.name, value: w.value })), missing: app.graph._nodes.filter(n => n.has_errors).map(n => ({id:n.id,type:n.type})) }));
      const rows = [];
      for (const mode of ['自动', '开启', '关闭']) {
        control.value = mode;
        const { output } = await app.graphToPrompt();
        rows.push({ mode, gate: output['504'], base: output['8']?.class_type });
      }
      return { widgets: gate.widgets.map(w => ({ name: w.name, value: w.value })), rows };
    }, graph);
    for (const row of result.rows) {
      if (row.gate.class_type !== 'MyQi21UpscaleGate' || row.gate.inputs.mode !== row.mode || row.base !== 'SaveImage') throw Error('gate export mismatch: ' + file);
      if (JSON.stringify(row.gate.inputs['型名']) !== JSON.stringify(['6:4010', 5])) throw Error('type link mismatch: ' + file);
    }
    report.cases.push({ file, ...result });
  }
  report.pass = report.cases.length === 2;
  console.log(JSON.stringify(report));
} catch (error) {
  report.pass = false;
  report.error = String(error);
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  writeFileSync(output + 'canvas-browser.json', JSON.stringify(report, null, 2));
}
