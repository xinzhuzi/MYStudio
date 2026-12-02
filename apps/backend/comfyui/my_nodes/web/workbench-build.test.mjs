/**
 * 后期制作工作台(并入版)·P1 源码落位与构建契约(第四期 P1)。
 * 依据:.trellis/tasks/11-29-shotcraft-workbench-comfyui-merge/prd.md 附「P1 源码落位与构建」
 * (AC-P1 第 3、4 条;P0 三条铁律里 P1 负责的部分)。
 *
 * 跑法①:node --test apps/backend/comfyui/my_nodes/web/workbench-build.test.mjs
 * 跑法②(cwd=apps/):npx vitest run --config frontend/config/vite.config.ts \
 *   backend/comfyui/my_nodes/web/workbench-build.test.mjs
 * (后缀必须是 .mjs,同目录惯例见 stage-ui/detail.test.mjs 头注;node --test 扫 my_nodes/web
 *  目录亦收入。双 runner 适配同 open-workflow-decision.test.mjs:按 runner 取注册 API。)
 *
 * 零业务依赖:全部读盘上实物(源码包、入库产物、锁文件、仓库钉版),不 import 源码——源码是
 * TS/JSX。行为例(初始空态、无上下文时编辑空操作、闭集外的卡进不了工程、运行期零浏览器
 * 存储写)在源码包内的 vitest 件 src/workbench.contract.test.tsx,两件互补、缺一不算过。
 *
 * 钉面:
 *  A 保留卡闭集:注册表恰为 inkpress-caption / video-clip / audio-clip 三张,源码内再无其它卡 id。
 *  B 剔除项零残留:剔除件不在源码包内、源码零引用;cards/inkpress/ 仍在且只含字幕卡
 *    (评修:不得按「宣传片模板不进包」把 cards/inkpress 整目录删掉——会连字幕卡一起删)。
 *  C 铁律一(章节数据零浏览器持久化):store.ts 不碰任何浏览器存储;全源码浏览器存储只出现在
 *    UI 偏好两处,写入键 ⊆ 白名单(面板尺寸、界面语言);上游工程存盘键在源码与产物里都不存在。
 *  D 铁律二(无数据不开演示):store 初始态无工程、无演示回落;dnd.ts 不进包;无本地文件导入、
 *    无系统文件拖入、无外部素材库。
 *  E 铁律三(不可译不静默丢,P1 部分):闭集外的卡进不了工程——addClip 对未注册卡空操作。
 *    (翻译器与存盘拒绝在 P3,届时补 P3 部分。)
 *  F 产物契约:my_nodes/web/workbench/ 入库产物 = index.html + assets/,相对引用、特征串在案、
 *    每个引用都有实物且无陈旧件、零 .js、不含来源字样、未被 gitignore。
 *    零 .js 的理由(本役实读引擎):ComfyUI 的 GET /extensions 把每个节点包网页目录下
 *    递归到的一切 .js 文件全列出来(server.py get_extensions),前端 1.59.6 对每个条目做动态 import()
 *    (extensionLoader.ts importCustomExtension)。产物脚本若叫 .js,整个工作台 bundle 会在
 *    每次 ComfyUI 页面启动时被当作插件脚本拉进宿主页执行。.mjs 不被该 glob 命中,引擎的
 *    aiohttp(3.14.3 / Python 3.12.7)按 text/javascript 提供,浏览器按模块脚本正常加载。
 *  G my_nodes/ 下零 node_modules(sync_my_nodes 整目录硬拷进引擎家,不排除 node_modules)。
 *  H 版本钉:源码包 remotion 系 / react 系 / 工具链 == 仓库钉版;锁文件与已安装件同版。
 */

const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)); // apps/backend/comfyui/my_nodes/web
const MY_NODES = path.resolve(HERE, ".."); // …/comfyui/my_nodes
const APPS = path.resolve(MY_NODES, "..", "..", ".."); // my_nodes → comfyui → backend → apps
const PKG = path.join(APPS, "workbench-shotcraft");
const SRC = path.join(PKG, "src");
const ARTIFACT = path.join(HERE, "workbench");

const rel = (p) => path.relative(APPS, p).split(path.sep).join("/");
const relPkg = (p) => path.relative(PKG, p).split(path.sep).join("/");
const read = (p) => readFileSync(p, "utf8");
const mustRead = (p) => {
  assert.ok(existsSync(p), `缺件:${rel(p)}`);
  return read(p);
};
const json = (p) => JSON.parse(mustRead(p));

const skipNodeModules = (ent) => ent.isDirectory() && ent.name !== "node_modules";

/** 目录全量文件(符号链接按件计入不过内容;node_modules 整棵跳过)。 */
const walk = (dir) => {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isSymbolicLink()) out.push(p);
    else if (skipNodeModules(ent)) out.push(...walk(p));
    else if (ent.isDirectory()) continue;
    else out.push(p);
  }
  return out.sort();
};

/** 目录下的符号链接(不过内容)。 */
const symlinksUnder = (dir) => {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isSymbolicLink()) out.push(p);
    else if (skipNodeModules(ent)) out.push(...symlinksUnder(p));
  }
  return out.sort();
};

/** 去掉注释(块注释、行注释、HTML 注释):「零引用 / 零出现」类断言只看代码,说明性注释不算。 */
const stripComments = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, ""))
    .join("\n");

const isTestFile = (p) => /\.test\.(ts|tsx|mjs|js)$/.test(p) || /(?:^|\/)__tests__\//.test(p);

/** 页面件:进包的源码与配置(不含行为例)。「零残留」「零入口」类断言只对它们——
 *  构建脚本(scripts/)会以否定句式提到被禁的键(断言产物里不含它),不算残留。 */
const pageFiles = () =>
  [
    ...walk(SRC),
    path.join(PKG, "index.html"),
    path.join(PKG, "vite.config.ts"),
    path.join(PKG, "tsconfig.json"),
  ]
    .filter((p) => existsSync(p) && !isTestFile(p))
    .sort();

/** 源码包里的全部产品件(页面件 + 构建脚本)。 */
const productFiles = () =>
  [...pageFiles(), ...walk(path.join(PKG, "scripts"))].filter((p) => existsSync(p)).sort();

const MIN_PRODUCT_FILES = 12;

/** 源码包必须在场且成形:「零残留」类断言不得因为源码包不存在而空过。 */
const assertPackagePresent = () => {
  mustRead(path.join(PKG, "package.json"));
  mustRead(path.join(SRC, "store.ts"));
  const files = productFiles();
  assert.ok(files.length >= MIN_PRODUCT_FILES, `源码包产品件只有 ${files.length} 个(应 ≥ ${MIN_PRODUCT_FILES})`);
};

/** 入库产物必须在场且成形(F 段前置)。 */
const artifactFiles = () => {
  assert.ok(existsSync(path.join(ARTIFACT, "index.html")), "入库产物缺失(在源码包目录跑 npm run build 落产物)");
  return walk(ARTIFACT);
};

/** 页面件里逐件找 token,返回「件 × token」清单。 */
const findTokens = (tokens) => {
  const hits = [];
  for (const f of pageFiles()) {
    const text = stripComments(read(f));
    for (const token of tokens) if (text.includes(token)) hits.push(`${rel(f)} × ${token}`);
  }
  return hits;
};

const CARD_IDS = ["audio-clip", "inkpress-caption", "video-clip"];

// ── A 保留卡闭集 ───────────────────────────────────────────────────────────

test("A1 保留卡闭集:注册表只挂字幕卡与视频/音频两张媒体卡(逐张点名,无展开)", () => {
  const registry = mustRead(path.join(SRC, "cards", "registry.ts"));
  const imports = [...registry.matchAll(/import\s*\{([^}]+)\}\s*from\s*"([^"]+)"/g)].map((m) => [
    m[2],
    m[1].split(",").map((s) => s.trim()).filter(Boolean).sort(),
  ]);
  assert.deepEqual(
    imports.sort(),
    [
      ["./inkpress/caption-strip", ["captionStripCard"]],
      ["./media-cards", ["audioClipCard", "videoClipCard"]],
    ],
    "注册表 import 面变了:闭集只许字幕卡 + 媒体卡两件",
  );
  const all = /const ALL:\s*CardDef\[\]\s*=\s*\[([\s\S]*?)\];/.exec(registry);
  assert.ok(all, "registry.ts 找不到 ALL 数组");
  const entries = all[1]
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  assert.deepEqual(
    entries,
    ["captionStripCard", "videoClipCard", "audioClipCard"],
    "ALL 数组须恰为三张卡(闭集逐张点名)",
  );
});

test("A2 保留卡闭集:卡片定义里的 id 字面量恰为三张,别无其它", () => {
  const ids = new Set();
  for (const f of pageFiles()) {
    if (!f.startsWith(path.join(SRC, "cards") + path.sep)) continue;
    for (const m of stripComments(read(f)).matchAll(/\bid:\s*"([a-z0-9-]+)"/g)) ids.add(m[1]);
  }
  assert.deepEqual([...ids].sort(), CARD_IDS, "源码里出现了闭集外的卡 id");
});

test("A3 保留卡闭集:三张卡的 id 逐一在案(字幕卡留在 cards/inkpress 内)", () => {
  const caption = mustRead(path.join(SRC, "cards", "inkpress", "caption-strip.tsx"));
  const media = mustRead(path.join(SRC, "cards", "media-cards.tsx"));
  assert.match(caption, /\bid:\s*"inkpress-caption"/);
  assert.match(media, /\bid:\s*"video-clip"/);
  assert.match(media, /\bid:\s*"audio-clip"/);
});

// ── B 剔除项零残留 ─────────────────────────────────────────────────────────

/** 上游件里不并入的(相对源码包根)。动效卡库的四个生成件真源里本就不存在,这里一并钉住不落地。 */
const REMOVED_PATHS = [
  // inkpress 另三张 + 背景卡 + 成片单元卡及其清单
  "src/cards/inkpress/title-card.tsx",
  "src/cards/inkpress/digit-roll.tsx",
  "src/cards/inkpress/flash-cut.tsx",
  "src/cards/background-cards.tsx",
  "src/cards/projectCards.ts",
  "src/cards/manifest.ts",
  // 闭集外的原生卡与其专用 helper
  "src/cards/text-basic.tsx",
  "src/cards/shared.tsx",
  // 演示工程
  "src/demoProject.ts",
  // 动效卡库与四个生成件桩
  "src/cards/demoCards.ts",
  "src/cards/demo-index.ts",
  "src/cards/demoMeta.ts",
  "src/mediaManifest.ts",
  "src/projMeta.ts",
  // 按外部成片清单导入(P3 裁定前向只走章节工程一条路)
  "src/projectImport.ts",
  "src/proj.d.ts",
  "proj-stub/workbench.ts",
  "demosrc",
  // 上游 Remotion Studio/CLI 入口与配置(并入的工作台合成不加进合成入口)
  "src/remotion/Root.tsx",
  "src/remotion/index.ts",
  "src/remotion/zodFromCard.ts",
  "remotion.config.ts",
  // 主题/配色(数据源是外部成片清单的 themes,随成片单元卡一并失去来源)
  "src/theme.ts",
  "src/palettePresets.ts",
  "src/panels/ThemePanel.tsx",
  // 动效卡库的俄文词典
  "src/i18n/ru/categories.json",
  "src/i18n/ru/names.json",
  "src/i18n/ru/summaries.1.json",
  "src/i18n/ru/summaries.2.json",
  // 素材库 → 时间轨的拖拽负载协议(铁律二)
  "src/dnd.ts",
  // 上游工具链与演示素材位
  "scripts/gen-index.mjs",
  "scripts/open.mjs",
  "scripts/parity.mjs",
  "scripts/test-themes.mjs",
  "public/.gitkeep",
  "docs/overview.png",
  // 产物目录不得叫 dist(F8:仓库 .gitignore 忽略 dist,叫 dist 进不了库)
  "dist",
  "tsconfig.tsbuildinfo",
];

const RESIDUE = [
  ["demoProject", /demoProject/],
  ["DEMO_CARDS/DEMO_CATEGORIES/DEMO_META/DEMO_TEXT_RU/DEMO_CATEGORY_EN", /DEMO_[A-Z_]+/],
  ["PROJECT_CARDS", /PROJECT_CARDS/],
  ["外部成片清单常量", /\bMANIFEST\b/],
  ["buildProjectFromManifest", /buildProjectFromManifest/],
  ["@proj/ 与 @demos/ 别名", /@proj\/|@demos\//],
  ["BG_CARDS", /BG_CARDS/],
  ["text-basic / textBasicCard", /text-basic|textBasicCard/],
  ["image-clip / imageClipCard", /image-clip|imageClipCard/],
  ["inkpress-title-card / titleCardCard / DigitRoll", /inkpress-title-card|titleCardCard|DigitRoll/],
  ["inkpress-flash-cut / flashCutCard", /inkpress-flash-cut|flashCutCard/],
  ["HostSilhouette / FONT_STACK", /HostSilhouette|FONT_STACK/],
  [
    "主题/配色系统",
    /ThemePanel|palettePresets|themedProps|themedBackground|upgradeLegacyTheme|switchTheme|selectedTheme|themeLabel/,
  ],
  ["DRAG_MIME / readDragPayload / setDragPayload", /DRAG_MIME|readDragPayload|setDragPayload/],
  ["dnd 模块 import", /from\s+["'][./]*dnd["']/],
  ["PROJ_LINKED / PROJ_DIR / PROJ_HAS_MANIFEST", /PROJ_LINKED|PROJ_DIR|PROJ_HAS_MANIFEST/],
  ["MEDIA_ITEMS / SFX_LIB / BGM_LIB", /MEDIA_ITEMS|SFX_LIB|BGM_LIB/],
  ["registerRoot / zodFromCard / RemotionRoot", /registerRoot|zodFromCard|RemotionRoot/],
  ["上游工程存盘键", /shotcraft-workbench-project-v1/],
  ["上游界面语言存盘键", /shotcraft-workbench-locale/],
  ["上游配色存盘键", /shotcraft:palettes/],
  ["上游面板尺寸存盘键", /["']wb-(?:lib-w|insp-w|tl-h)["']/],
];

test("B1 剔除项零残留:剔除件逐件不在源码包内", () => {
  assertPackagePresent();
  const present = REMOVED_PATHS.filter((p) => existsSync(path.join(PKG, p)));
  assert.deepEqual(present, [], "剔除项又出现在源码包里");
});

test("B2 剔除项零残留:页面对剔除模块/导出/存储键零引用", () => {
  assertPackagePresent();
  const files = pageFiles();
  const hits = [];
  for (const f of files) {
    const text = stripComments(read(f));
    for (const [label, pattern] of RESIDUE) {
      if (pattern.test(text)) hits.push(`${rel(f)} × ${label}`);
    }
  }
  assert.deepEqual(hits, [], "剔除项残留引用");
});

test("B3 剔除项零残留:cards/inkpress 目录仍在,且只含字幕卡", () => {
  const dir = path.join(SRC, "cards", "inkpress");
  assert.ok(existsSync(dir), "cards/inkpress 目录被整目录删掉了(评修明令不得)");
  assert.deepEqual(
    readdirSync(dir).sort(),
    ["caption-strip.tsx"],
    "cards/inkpress 内应只剩字幕卡",
  );
});

test("B4 剔除项零残留:源码包内无符号链接(上游 demosrc 是断链,不跟)", () => {
  assertPackagePresent();
  assert.deepEqual(symlinksUnder(PKG).map(rel), [], "源码包内出现符号链接");
});

// ── C 铁律一:章节数据零浏览器持久化 ───────────────────────────────────────

const STORAGE_ALLOW_FILES = ["src/App.tsx", "src/i18n.ts"];
const PANEL_KEYS = [
  "manying.workbench.panel.insp-w",
  "manying.workbench.panel.lib-w",
  "manying.workbench.panel.tl-h",
];

test("C1 铁律一:store.ts 不读/写任何浏览器存储,不挂关页/切后台落盘钩子", () => {
  const store = stripComments(mustRead(path.join(SRC, "store.ts")));
  for (const token of [
    "localStorage",
    "sessionStorage",
    "indexedDB",
    "beforeunload",
    "visibilitychange",
    "flushSave",
  ]) {
    assert.ok(!store.includes(token), `store.ts 出现 ${token}:工程不得落浏览器存储`);
  }
});

test("C2 铁律一:浏览器存储只出现在 UI 偏好两处;sessionStorage/IndexedDB 全源码零出现", () => {
  assertPackagePresent();
  const offenders = [];
  for (const f of pageFiles()) {
    const hits = stripComments(read(f)).match(/localStorage|sessionStorage|indexedDB|openDatabase/g) ?? [];
    if (hits.length === 0) continue;
    if (!STORAGE_ALLOW_FILES.includes(relPkg(f))) offenders.push(`${rel(f)}:${hits.join(",")}`);
    for (const hit of hits) {
      if (hit !== "localStorage") offenders.push(`${rel(f)}:${hit}`);
    }
  }
  assert.deepEqual(offenders, [], "浏览器存储出现在白名单之外");
});

test("C3 铁律一:浏览器存储写入点逐个在案,写入键 ⊆ UI 偏好白名单", () => {
  const calls = [];
  for (const name of STORAGE_ALLOW_FILES) {
    const text = mustRead(path.join(PKG, name));
    for (const m of text.matchAll(/(localStorage|sessionStorage)\.(setItem|removeItem|clear)\(\s*([^,)]*)/g)) {
      calls.push(`${name}:${m[1]}.${m[2]}(${(m[3] ?? "").trim()})`);
    }
  }
  assert.deepEqual(
    calls.sort(),
    ["src/App.tsx:localStorage.setItem(key)", "src/i18n.ts:localStorage.setItem(STORAGE_KEY)"],
    "浏览器存储写入点变了:只许面板尺寸与界面语言两处",
  );
  // 写入键的取值面:语言键常量 + usePanelSize 的三处调用字面量
  const i18n = mustRead(path.join(PKG, "src", "i18n.ts"));
  assert.match(i18n, /const STORAGE_KEY = "manying\.workbench\.locale";/);
  const app = mustRead(path.join(PKG, "src", "App.tsx"));
  const panelKeys = [...app.matchAll(/usePanelSize\(\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...panelKeys].sort(), PANEL_KEYS, "面板尺寸键变了");
  // usePanelSize 的 key 只许来自上面三处字面量:调用数恰等于字面量数(定义写作 `usePanelSize = (`,不计入),
  // 即没有任何一处把变量当 key 传进来
  assert.match(app, /const usePanelSize = \(key: string, def: number\)/);
  assert.equal((stripComments(app).match(/usePanelSize\(/g) ?? []).length, panelKeys.length);
});

test("C4 铁律一:播放器自带的音量偏好持久化关掉(库内唯一会在播放器语境写 localStorage 的点)", () => {
  // remotion/@remotion/player 4.0.534 实读:Player 在 initialVolume 未给时,用户改音量即写
  // localStorage["remotion.volumePreference"](@remotion/player volume-persistence.ts);
  // 给定 initialVolume 则既不读也不写(SharedPlayerContexts: persistVolumeToStorage = initialVolume === undefined)。
  // remotion 核心里另外两处(remotion.time-all / remotion_inputPropsOverride)只有 Studio 代码会调,
  // 在 <Player> 语境不可达,但代码会留在 bundle 里——所以这一条按源码钉,不按产物串钉。
  const preview = mustRead(path.join(SRC, "preview", "PreviewPanel.tsx"));
  assert.match(preview, /<Player[\s\S]*?initialVolume=\{1\}[\s\S]*?\/>/, "PreviewPanel 的 <Player> 须给定 initialVolume={1}");
  assert.ok(!preview.includes("volumePersistenceKey"), "不得另设音量偏好持久化键");
});

test("C5 铁律一:上游工程存盘键在源码与入库产物里都不存在", () => {
  assertPackagePresent();
  assert.deepEqual(findTokens(["shotcraft-workbench-project-v1"]), [], "源码残留上游工程存盘键");
  assert.deepEqual(
    artifactFiles().filter((p) => read(p).includes("shotcraft-workbench-project-v1")).map(rel),
    [],
    "产物残留上游工程存盘键",
  );
});

// ── D 铁律二:无数据不开演示 ───────────────────────────────────────────────

test("D1 铁律二:store 初始态无工程(project: null),无演示回落、无按清单重导入", () => {
  const store = mustRead(path.join(SRC, "store.ts"));
  assert.match(store, /^\s*project:\s*null,/m, "store 初始 project 须为 null(没有本章上下文)");
  for (const token of ["demoProject", "resetProject", "importProject", "loadSaved", "loadInitial"]) {
    assert.ok(!store.includes(token), `store.ts 出现 ${token}`);
  }
});

test("D2 铁律二:无本地文件导入、无系统文件拖入", () => {
  assertPackagePresent();
  assert.deepEqual(
    findTokens(['type="file"', "FileReader", "dataTransfer.files", "showOpenFilePicker", "webkitdirectory"]),
    [],
    "出现本地文件入口",
  );
});

test("D3 铁律二:无外部素材库(仓库音效库/BGM 库/卡片预览视频)", () => {
  assertPackagePresent();
  assert.deepEqual(findTokens(["sfxlib", "bgmlib", "cardpreviews"]), [], "外部素材库引用残留");
});

// ── E 铁律三(P1 部分):闭集外的卡进不了工程 ───────────────────────────────

test("D4 过桥纪律(P0):页面零裸 fetch、零 /api/export 死路、零工程体经浏览器外发/下载", () => {
  // prd.md:105「P0 约束(全程有效)」+ prd.md:115「页面侧一律走 bridgeFetch…不裸 fetch」。
  // P1 页面是纯本地编辑面:没有任何网络动作(素材/上下文/存盘/导出都归 P3/P4 经 bridgeFetch)。
  // 上游 dev-server 导出中间件(/api/export*)在并入版不存在,整条死路于 1130 复核摘除(无裁定豁免)。
  assert.deepEqual(
    findTokens(["fetch(", "/api/export", "XMLHttpRequest", "WebSocket(", "EventSource("]),
    [],
    "页面源码出现网络出口(P1 页面零网络动作;P3 起只许 bridgeFetch)",
  );
  // 章节工程不得经浏览器下载落盘(Export JSON / Blob 下载;下载=浏览器持久化之外的工程体外流)
  assert.deepEqual(
    findTokens(["URL.createObjectURL", 'download =', "a.click()"]),
    [],
    "页面源码出现浏览器下载出口",
  );
});

test("D5 过桥纪律(P0):入库产物零 /api/export(上游 dev-server 死路不得进 bundle)", () => {
  assert.deepEqual(
    artifactFiles().filter((p) => read(p).includes("/api/export")).map(rel),
    [],
    "产物 bundle 残留 /api/export",
  );
});

test("E1 铁律三(P1 部分):addClip 对未注册卡空操作(闭集外的卡无从进工程)", () => {
  const store = mustRead(path.join(SRC, "store.ts"));
  assert.match(
    store,
    /addClip:\s*\(cardId[^)]*\)\s*=>\s*\{\s*const card = CARDS\[cardId\];\s*if \(!card\) return;/,
  );
});

// ── F 产物契约 ─────────────────────────────────────────────────────────────

test("F1 产物契约:入库产物 = index.html + assets/,assets 内只有 index-<hash>.mjs 与 .css", () => {
  artifactFiles();
  assert.deepEqual(readdirSync(ARTIFACT).sort(), ["assets", "index.html"]);
  const assets = readdirSync(path.join(ARTIFACT, "assets")).sort();
  assert.ok(assets.length >= 2, "assets 为空");
  for (const name of assets) {
    assert.match(name, /^index-[A-Za-z0-9_-]+\.(?:mjs|css)$/, `assets 内出现计划外文件:${name}`);
  }
  assert.equal(assets.filter((n) => n.endsWith(".mjs")).length, 1, "恰一个脚本件");
  assert.equal(assets.filter((n) => n.endsWith(".css")).length, 1, "恰一样式件");
});

test("F2 产物契约:零 .js(引擎前端会把扩展目录下的 .js 当插件脚本自动 import)", () => {
  const js = artifactFiles().filter((p) => p.endsWith(".js"));
  assert.deepEqual(js.map(rel), [], "产物里出现 .js:整个 bundle 会在 ComfyUI 页面启动时被当插件执行");
});

test("F3 产物契约:index.html 特征串在案、标题不含来源字样、注入 staticBase", () => {
  const html = mustRead(path.join(ARTIFACT, "index.html"));
  assert.match(html, /<meta name="manying-workbench" content="post-production" \/>/, "特征串缺失");
  const title = /<title>([^<]*)<\/title>/.exec(html);
  assert.ok(title, "index.html 无 <title>");
  assert.equal(title[1], "Post-production Workbench");
  assert.match(html, /window\.remotion_staticBase/, "缺 staticBase 注入:子路径下 staticFile() 会指到站点根");
});

test("F4 产物契约:资源一律相对引用,每个引用都有实物、assets 内无陈旧件", () => {
  const html = read(path.join(ARTIFACT, "index.html"));
  assert.ok(!/(?:src|href)="\/(?!\/)/.test(html), "index.html 出现根绝对引用:子路径挂载必 404");
  const refs = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 2, "index.html 未引用 assets/");
  const onDisk = readdirSync(path.join(ARTIFACT, "assets")).map((n) => `assets/${n}`).sort();
  assert.deepEqual([...new Set(refs)].sort(), onDisk, "引用与盘上实物不一致(缺件或陈旧件)");
});

test("F5 产物契约:产物任何文件都不含来源字样(C16:标题与可见文案不出现,出处只留声明文件)", () => {
  assert.deepEqual(
    artifactFiles().filter((p) => /shotcraft/i.test(read(p))).map(rel),
    [],
    "产物含来源字样",
  );
});

test("F6 产物契约:产物入库,未被 .gitignore 忽略", () => {
  const files = artifactFiles();
  // 本件会随节点包同步进引擎家;不在 git 检出里时无从查 ignore,该处本就不 commit,如实跳过。
  const inside = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: APPS });
  if (inside.status !== 0 || inside.stdout.toString().trim() !== "true") return;
  const ignored = files.filter((p) => spawnSync("git", ["check-ignore", "-q", p], { cwd: APPS }).status === 0);
  assert.deepEqual(ignored.map(rel), [], "产物被 gitignore 忽略,进不了库");
});

// ── G my_nodes/ 下零 node_modules ──────────────────────────────────────────

test("G1 my_nodes/ 下零 node_modules(sync_my_nodes 整目录硬拷进引擎家,不排除 node_modules)", () => {
  const found = [];
  const scan = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      if (ent.name === "node_modules") found.push(rel(path.join(dir, ent.name)));
      else scan(path.join(dir, ent.name));
    }
  };
  scan(MY_NODES);
  assert.deepEqual(found, [], "my_nodes/ 下出现 node_modules:会被整棵拷进引擎家");
});

// ── H 版本钉 ───────────────────────────────────────────────────────────────

test("H1 版本钉:源码包 remotion 系 == 仓库钉版,其余依赖 == 仓库已安装版(逐包精确)", () => {
  const root = json(path.join(APPS, "package.json"));
  const pkg = json(path.join(PKG, "package.json"));
  const expectedRemotion = root.dependencies.remotion;
  assert.match(expectedRemotion, /^\d+\.\d+\.\d+$/, "仓库 remotion 钉版须精确");
  const problems = [];
  for (const section of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    for (const [name, spec] of Object.entries(pkg[section] ?? {})) {
      if (!/^\d+\.\d+\.\d+$/.test(spec)) problems.push(`${section}.${name} 须精确版本,现为 ${spec}`);
      if (name === "remotion" || name.startsWith("@remotion/")) {
        if (spec !== expectedRemotion) {
          problems.push(`${section}.${name}=${spec} ≠ 仓库钉版 ${expectedRemotion}`);
        }
        continue;
      }
      // 其余依赖:与仓库已安装版逐包相等(两套依赖树不许漂)
      const installedPath = path.join(APPS, "node_modules", name, "package.json");
      if (!existsSync(installedPath)) {
        problems.push(`${section}.${name}:仓库未安装该包(两套依赖树漂移)`);
        continue;
      }
      const installed = json(installedPath).version;
      if (installed !== spec) problems.push(`${section}.${name}=${spec} ≠ 仓库已安装 ${installed}`);
    }
  }
  assert.deepEqual(problems, []);
  for (const name of ["remotion", "@remotion/player", "react", "react-dom"]) {
    assert.ok(pkg.dependencies?.[name], `dependencies 缺 ${name}`);
  }
});

test("H2 版本钉:源码包锁文件里 remotion 系 / react 系锁定版本与钉版一致", () => {
  const root = json(path.join(APPS, "package.json"));
  const lock = json(path.join(PKG, "package-lock.json"));
  assert.equal(lock.lockfileVersion, 3, "package-lock 须为 lockfileVersion 3");
  const rootInstalled = (name) => json(path.join(APPS, "node_modules", name, "package.json")).version;
  const expected = new Map([
    ["react", rootInstalled("react")],
    ["react-dom", rootInstalled("react-dom")],
  ]);
  const problems = [];
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    if (key === "") continue;
    const name = key.replace(/^.*node_modules\//, "");
    const want =
      name === "remotion" || name.startsWith("@remotion/") ? root.dependencies.remotion : expected.get(name);
    if (want === undefined) continue;
    if (entry.version !== want) problems.push(`${key}@${entry.version} ≠ ${want}`);
  }
  assert.deepEqual(problems, []);
  for (const name of ["remotion", ...expected.keys()]) {
    assert.ok(lock.packages[`node_modules/${name}`], `锁文件缺 ${name}`);
  }
});

test("H3 版本钉:源码包已安装的 remotion 系与仓库钉版一致(装了才查)", () => {
  const root = json(path.join(APPS, "package.json"));
  const pkgModules = path.join(PKG, "node_modules");
  if (!existsSync(pkgModules)) return; // 未装依赖:由构建脚本前置断言拦,这里不重复拦
  const pkg = json(path.join(PKG, "package.json"));
  const problems = [];
  for (const section of ["dependencies", "devDependencies"]) {
    for (const [name, spec] of Object.entries(pkg[section] ?? {})) {
      const installedPath = path.join(pkgModules, name, "package.json");
      if (!existsSync(installedPath)) {
        problems.push(`${name} 未装在源码包目录`);
        continue;
      }
      const installed = json(installedPath).version;
      const want = name === "remotion" || name.startsWith("@remotion/") ? root.dependencies.remotion : spec;
      if (installed !== want) problems.push(`${name} 已安装 ${installed} ≠ ${want}`);
    }
  }
  assert.deepEqual(problems, []);
});

// ── 1201 P6 第四轮定谳:上下文投递时序丢消息(页面 useEffect 才挂监听,loader 取到即投) ──

test("H4 就绪握手:页面 attachPageBridge 挂好监听后立刻回声 ready(宿主收到才投上下文)", () => {
  const bridge = stripComments(mustRead(path.join(SRC, "bridge.ts")));
  const listenAt = bridge.indexOf('window.addEventListener("message", onMessage)');
  assert.ok(listenAt > -1, "bridge.ts 须挂 message 监听");
  const readyAt = bridge.indexOf('type: "ready"');
  assert.ok(readyAt > -1, "bridge.ts 须回声 ready(P6 第四轮定谳:无握手则上下文落在监听挂上之前而丢)");
  assert.ok(readyAt > listenAt, "ready 回声须在监听挂上之后");
});

// ── 1201 P6 U-P6-1(a) 呈现层:宿主打开失败说明进页面空态(不再只进 12px 右下 toast) ──

test("H5 空态说明面(U-P6-1(a) 呈现层):桥受理宿主 open-failed、前向不可译不再裸 throw;App 把说明按纯文本多行渲染进空态,只存组件态", () => {
  const bridge = stripComments(mustRead(path.join(SRC, "bridge.ts")));
  const app = stripComments(mustRead(path.join(SRC, "App.tsx")));
  // 桥:宿主 open-failed → onOpenFailed(message 原文)
  const failedAt = bridge.indexOf('data.type === "open-failed"');
  assert.ok(failedAt > -1, "bridge.ts 须受理宿主的 open-failed(1201:拒答原文经此进空态)");
  assert.match(bridge.slice(failedAt, failedAt + 600), /handlers\.onOpenFailed\(\{ message \}\)/);
  // 桥:前向不可译(铁律三:不可译不静默丢、不半开)→ 拒因交说明面,不再在监听器里裸 throw
  // (第四轮 §9.4/§11.2 实读:裸 throw 的后果=用户只见「No chapter loaded」)
  const forwardAt = bridge.indexOf("if (!forward.success) {");
  assert.ok(forwardAt > -1, "bridge.ts:前向被拒须分流");
  assert.match(bridge.slice(forwardAt, forwardAt + 400), /handlers\.onOpenFailed\(\{ message: forward\.message \}\)/);
  assert.doesNotMatch(bridge, /throw new Error\(forward\.message\)/, "不可译不得只抛给控制台");
  assert.match(bridge, /onOpenFailed: OpenFailedHandler/, "onOpenFailed 是必需口(不设=说明静默丢)");
  // App:说明只存组件态(浏览器存储写入点不变,见 C3);空态把它渲染出来
  assert.match(app, /onOpenFailed: \(failure\) => \{\s*setOpenFailure\(failure\.message\);\s*\}/);
  assert.match(app, /onContext: \(ctx\) => \{\s*setOpenFailure\(null\);/, "后续上下文到达即清说明");
  assert.match(app, /if \(!project\) return <WorkbenchEmpty failure=\{openFailure\} \/>;/, "空态接说明");
  const empty = app.slice(app.indexOf("const WorkbenchEmpty"), app.indexOf("export const App"));
  assert.match(empty, /failure\?: string \| null/, "WorkbenchEmpty 收 failure");
  assert.match(empty, /<pre\s+className="empty-failure"/, "说明用 pre 承载(保留换行)");
  assert.match(empty, /whiteSpace: "pre-wrap"/, "多行清单保留换行、长路径可折行");
  assert.match(empty, /\{detail\}\s*<\/pre>/, "宿主原文按纯文本渲染(React 转义,不当 HTML)");
  assert.doesNotMatch(empty, /dangerouslySetInnerHTML/);
  assert.match(empty, /detail \? \(/, "有说明才渲染说明块");
});

// ── 1202 第六轮 C(§13.5 观察 / §13.11 C):可读拒空态的呈现微瑕 ──────────────
//
// 行为例在两处 jsdom 渲染件(源码包 src/workbench.contract.test.tsx D4/D5、仓库
// frontend/lib/studio/workbench-chapter/page-bridge.contract.test.ts R1–R3),本件只钉源码面与产物面。

test("H6 拒答态呈现(第六轮 C):空态标题在有打开失败说明时取中文可读标题(empty.failedTitle 三语在案);页面留即时回绝口 sendSaveDeclined;入库产物带这两句(产物不落后于源码)", () => {
  const i18n = mustRead(path.join(SRC, "i18n.ts"));
  assert.equal((i18n.match(/"empty\.failedTitle":/g) ?? []).length, 3, "empty.failedTitle 须三语都有(界面 chrome 文案三语都必须有)");
  assert.match(i18n, /"empty\.failedTitle": "本章工作台未能打开"/);
  const app = mustRead(path.join(SRC, "App.tsx"));
  const empty = app.slice(app.indexOf("const WorkbenchEmpty"), app.indexOf("export const App"));
  assert.match(empty, /detail \? STRINGS\.zh\["empty\.failedTitle"\] : t\("empty\.title"\)/, "拒答态标题取中文(与宿主的中文原因同语);默认空态照旧走界面语言");
  const bridge = stripComments(mustRead(path.join(SRC, "bridge.ts")));
  assert.match(bridge, /sendSaveDeclined: \(requestId: string, reason: string\) =>/, "桥须留即时回绝口");
  assert.match(bridge, /type: "saved", requestId, ok: false, error: reason/, "即时回绝复用页面→宿主的 saved 回执(ok:false),不新增消息类型");
  assert.match(stripComments(app), /sendSaveDeclined\(requestId, SAVE_DECLINED_NO_PROJECT\)/, "空态下宿主请求存盘不得静默(此前不回话,宿主等满 15s 才报)");
  // 产物契约:入库产物带新标题与回绝原因
  const bundles = artifactFiles().filter((p) => p.endsWith(".mjs"));
  assert.equal(bundles.length, 1, "入库产物须恰有一个脚本件");
  const bundle = mustRead(bundles[0]);
  assert.ok(bundle.includes("本章工作台未能打开"), "入库产物须带拒答态中文标题(产物落后于源码:跑 npm run build)");
  assert.ok(bundle.includes("本章工作台未载入工程,没有可导出的内容"), "入库产物须带即时回绝原因(产物落后于源码:跑 npm run build)");
});
