// quark_tab_dl.cjs — 借夸克客户端(Quark.app)里已登录的 pan.quark.cn 网页标签页,下载夸克网盘分享里的文件。
// 前提(缺一不可):
//   1. Quark.app 带调试口启动: open -a /Applications/Quark.app --args --remote-debugging-port=9333
//   2. 在该客户端里开标签页打开 https://pan.quark.cn 并登录网页版。
//      客户端自带云盘页的登录不算:那条路取直链是游客态,会被 31001 拒。
// 用法:
//   PAGE_MATCH=pan.quark.cn node quark_tab_dl.cjs <分享链接> --out <dir> --list                         只列目录,给出每个文件的 fid
//   PAGE_MATCH=pan.quark.cn node quark_tab_dl.cjs <分享链接> --out <dir> --fid <fid> [--fid <fid> ...]  下载指定文件
//   不带 --fid 会下载分享里的全部文件;网盘包里带模型时先 --list 挑 fid,不要整包下。
//   调试口不是 9333 时用环境变量 QUARK_PORT 改;PAGE_MATCH 是选标签页用的匹配串。
//   加 --tree 落盘保留分享内相对路径(默认只认文件名,不同夹的同名件会互相覆盖;0101 补)。
// 做法: 连上调试口里的目标页 → 页内请求三步(取 token → 递归列目录 → 取下载直链)→ 取该页 Cookie
//       → 在本进程带 客户端 UA + Referer + Cookie 三个请求头下载落盘(少 Cookie 头实测返回 412)。
//       Cookie 只留在内存,不打印、不写盘。
// 出处: 2026-12-06 Krea2 收官包下载役(常驻工具)。用户裁定「有令才下模型」,并要求把下载办法留存。
// 1206 实测: 上面第 2 条的路线,Krea2 收官包 8 个文件全部下到。
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

const PORT = Number(process.env.QUARK_PORT || 9333);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) quark-cloud-drive/3.20.0 Chrome/112.0.5615.165 Electron/24.1.3.8 Safari/537.36 Channel/pckk_other_ch';

const argv = process.argv.slice(2);
const SHARE = argv.find((a) => /^https?:\/\//.test(a));
if (!SHARE) { console.error('缺分享链接'); process.exit(1); }
const PWD_ID = SHARE.match(/\/s\/([a-zA-Z0-9]+)/)[1];
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = opt('--out', process.cwd());
const WANT = [];
for (let i = 0; i < argv.length; i++) if (argv[i] === '--fid') WANT.push(argv[i + 1]);
const ONLY_LIST = argv.includes('--list');
// --tree: 落盘保留分享内相对路径(默认只认文件名,不同夹的同名件会互相覆盖)
const TREE = argv.includes('--tree');

let _ws, _sid, _cookie, _seq = 0; const _pend = new Map();
async function connect() {
  const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const MATCH = process.env.PAGE_MATCH || 'clouddrive';
  const page = list.find((t) => t.type === 'page' && (t.url || '').includes(MATCH));
  if (!page) throw new Error('没有匹配 ' + MATCH + ' 的页面');
  _ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r, j) => { _ws.onopen = r; _ws.onerror = j; });
  _ws.onmessage = (e) => { const d = JSON.parse(e.data); if (_pend.has(d.id)) { _pend.get(d.id)(d); _pend.delete(d.id); } };
  const send = (m, p = {}, sid) => new Promise((res) => { const i = ++_seq; _pend.set(i, res); const msg = { id: i, method: m, params: p }; if (sid) msg.sessionId = sid; _ws.send(JSON.stringify(msg)); });
  _ws._send = send;
  const att = await send('Target.attachToTarget', { targetId: page.id, flatten: true });
  _sid = att.result.sessionId;
  await send('Runtime.enable', {}, _sid);
  // 下载直链要三件套头(UA+Referer+Cookie),Cookie 从这个已登录标签页取,不打印
  const ck = await send('Network.getCookies', { urls: ['https://pan.quark.cn', 'https://drive-pc.quark.cn'] }, _sid);
  _cookie = ((ck.result && ck.result.cookies) || []).map((c) => `${c.name}=${c.value}`).join('; ');
  if (!_cookie) throw new Error('该标签页没有 pan.quark.cn 的 Cookie(未登录?)');
}
async function pageEval(fnBody) {
  const expr = `(async()=>{${fnBody}})()`;
  const ev = await _ws._send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, _sid);
  const r = ev.result || {};
  if (r.exceptionDetails) throw new Error('page exception: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result ? r.result.value : undefined;
}

const LIST_JS = `
const H = {'Content-Type':'application/json'};
const t = await fetch('https://drive-pc.quark.cn/1/clouddrive/share/sharepage/token?pr=ucpro&fr=pc',{method:'POST',headers:H,credentials:'include',body:JSON.stringify({pwd_id:'${PWD_ID}',passcode:''})}).then(r=>r.json());
if (t.code !== 0) return {err:'token',code:t.code,msg:t.message};
const st = t.data.stoken;
const base = 'https://drive-pc.quark.cn/1/clouddrive/share/sharepage/detail?pr=ucpro&fr=pc&pwd_id=${PWD_ID}&stoken=' + encodeURIComponent(st) + '&_page=1&_size=100&_fetch_banner=0&_fetch_share=0&_sort=file_type:asc,file_name:asc';
const files = [];
async function walk(pdir, prefix) {
  const d = await fetch(base + '&pdir_fid=' + pdir, {headers:H, credentials:'include'}).then(r=>r.json());
  if (d.code !== 0) return;
  for (const f of d.data.list || []) {
    const rel = prefix ? prefix + '/' + f.file_name : f.file_name;
    if (f.file) files.push({fid:f.fid, token:f.share_fid_token, rel, size:f.size});
    else await walk(f.fid, rel);
  }
}
await walk('0','');
return {stoken: st, files};
`;

async function linksFor(stoken, batch) {
  const body = JSON.stringify({ fids: batch.map((f) => f.fid), fids_token: batch.map((f) => f.token), pwd_id: PWD_ID, stoken });
  const js = `
const r = await fetch('https://drive-pc.quark.cn/1/clouddrive/file/download?entry=ft&fr=pc&pr=ucpro', {method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',body:${JSON.stringify(body)}}).then(x=>x.json());
if (r.code !== 0) return {err:r.code, msg:r.message};
return {urls: r.data.map(d=>d.download_url)};
`;
  const out = await pageEval(js);
  if (out && out.err) throw new Error('直链失败 code=' + out.err + ' ' + out.msg);
  return out.urls;
}

async function fetchTo(url, dest, expectSize, label) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://pan.quark.cn/', Cookie: _cookie } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const total = Number(res.headers.get('content-length') || expectSize || 0);
  let got = 0, lastPct = -10;
  await new Promise((resolve, reject) => {
    const ws = fs.createWriteStream(dest);
    Readable.fromWeb(res.body).on('data', (c) => {
      got += c.length;
      const pct = total ? Math.floor(got * 100 / total) : 0;
      if (pct >= lastPct + 10) { lastPct = pct; process.stdout.write(`${label} ${pct}% `); }
    }).pipe(ws).on('finish', resolve).on('error', reject);
  });
  const size = fs.statSync(dest).size;
  console.log(`\n✓ ${path.basename(dest)} ${(size / 1073741824).toFixed(2)}GB ${expectSize && size === expectSize ? '大小一致' : (expectSize ? `≠${expectSize}` : '')}`);
  return size;
}

(async () => {
  await connect();
  const listed = await pageEval(LIST_JS);
  if (!listed || listed.err) { console.error('列表失败', JSON.stringify(listed)); process.exit(2); }
  const files = listed.files;
  console.log('文件数', files.length);
  for (const f of files) console.log(`${f.fid}  ${(f.size / 1048576).toFixed(1)}MB  ${f.rel}`);
  if (ONLY_LIST) { _ws.close(); return; }
  const targets = WANT.length ? files.filter((f) => WANT.includes(f.fid)) : files;
  if (!targets.length) { console.error('没有匹配的目标'); _ws.close(); process.exit(3); }
  fs.mkdirSync(OUT, { recursive: true });
  let ok = 0, fail = 0;
  for (let i = 0; i < targets.length; i += 15) {
    const batch = targets.slice(i, i + 15);
    const urls = await linksFor(listed.stoken, batch);
    for (let j = 0; j < batch.length; j++) {
      const f = batch[j];
      if (TREE && (path.isAbsolute(f.rel) || f.rel.split('/').includes('..'))) throw new Error('可疑相对路径,拒落盘: ' + f.rel);
      const dest = TREE ? path.join(OUT, f.rel) : path.join(OUT, path.basename(f.rel));
      if (TREE) fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (fs.existsSync(dest) && fs.statSync(dest).size === f.size) { console.log(`= 跳过已存在 ${path.basename(dest)}`); ok++; continue; }
      console.log(`↓ ${f.rel} (${(f.size / 1048576).toFixed(1)}MB)`);
      try { await fetchTo(urls[j], dest, f.size, path.basename(dest)); ok++; }
      catch (e) { console.error('× 失败', path.basename(dest), String(e).slice(0, 120)); fail++; }
    }
  }
  console.log(`ALL_DONE ok=${ok} fail=${fail}`);
  _ws.close();
})().catch((e) => { console.error('FATAL:', String(e).slice(0, 300)); process.exit(1); });
