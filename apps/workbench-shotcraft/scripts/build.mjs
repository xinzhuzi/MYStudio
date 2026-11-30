#!/usr/bin/env node
/**
 * 后期制作工作台(并入版)构建脚本 —— 第四期 P1「源码落位与构建」。
 *
 * 用法(cwd = apps/workbench-shotcraft):
 *   npm run build          类型检查 → vite 构建到暂存目录 → 后置断言 → 发布到节点包网页目录
 *   npm run build:check    只构建与断言、不发布;入库产物与新鲜构建不一致即红(验「产物未落后于源码」)
 *   npm run build:repro    连续构建两遍,逐文件 sha256 必须一致(验「构建可重复」;不发布)
 *
 * 纪律:
 *  - 前置断言(任一不过即非零退出,不动任何产物):
 *      ① my_nodes/ 下零 node_modules(sync_my_nodes 整目录硬拷进引擎家,不排除 node_modules);
 *      ② 依赖装在源码包目录本处(不借用上级目录的依赖树);
 *      ③ remotion 系 / react 系 == 仓库钉版(apps/package.json dependencies.remotion);
 *      ④ 锁文件与 package.json 同步(锁的根条目须逐项等于 package.json)。
 *  - 只构建到暂存目录 .build-staging/,断言过了才发布;节点包目录 backend/comfyui/my_nodes/web/workbench/
 *    是唯一落点,且落点名不得叫 dist(仓库 .gitignore 忽略 dist,叫 dist 进不了库)。
 *  - 后置断言(对暂存产物):index.html + assets/;零 .js;资源相对引用且与实物一致;
 *    特征串在案;不含来源字样。
 *  - 发布只做三件事:写入新件、删除「上一版产物里已不再产出」的件(逐个 unlink,不递归删)、
 *    落点里出现计划外的条目即中止不碰。
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  statSync,
  unlinkSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APPS = path.resolve(PKG, "..");
const MY_NODES = path.join(APPS, "backend", "comfyui", "my_nodes");
const OUT_DIR_NAME = "workbench";
const OUT = path.join(MY_NODES, "web", OUT_DIR_NAME);
const STAGING = path.join(PKG, ".build-staging");
const FEATURE = '<meta name="manying-workbench" content="post-production" />';
const ASSET_NAME = /^index-[A-Za-z0-9_-]+\.(?:mjs|css)$/;

const mode = process.argv.includes("--repro")
  ? "repro"
  : process.argv.includes("--check")
    ? "check"
    : "publish";

const fail = (message) => {
  console.error(`[workbench-build] RED ${message}`);
  process.exit(1);
};
const log = (message) => console.log(`[workbench-build] ${message}`);
const rel = (p) => path.relative(APPS, p).split(path.sep).join("/");
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

// ── 前置断言 ───────────────────────────────────────────────────────────────

/** 目录下(递归)名为 name 的目录清单。 */
const dirsNamed = (dir, name) => {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const p = path.join(dir, ent.name);
    if (ent.name === name) out.push(p);
    else out.push(...dirsNamed(p, name));
  }
  return out;
};

function preflight() {
  // ① 节点包下零 node_modules
  const offenders = dirsNamed(MY_NODES, "node_modules");
  if (offenders.length > 0) {
    fail(`my_nodes/ 下出现 node_modules(会被整棵拷进引擎家):${offenders.map(rel).join(", ")}`);
  }
  if (path.basename(OUT) !== OUT_DIR_NAME || path.basename(OUT).toLowerCase() === "dist") {
    fail(`产物落点名不对:${OUT}`);
  }

  // ② 依赖装在源码包目录本处
  const pkg = readJson(path.join(PKG, "package.json"));
  const sections = ["dependencies", "devDependencies"];
  const missing = sections
    .flatMap((s) => Object.keys(pkg[s] ?? {}))
    .filter((name) => !existsSync(path.join(PKG, "node_modules", name, "package.json")));
  if (missing.length > 0) {
    fail(
      `依赖未装在源码包目录(缺:${missing.join(", ")});先在此目录执行 npm ci(依赖只装在源码包目录,不进节点包)`,
    );
  }

  // ③ 版本钉:remotion 系 == 仓库钉版;其余与仓库已安装版逐包相等
  const root = readJson(path.join(APPS, "package.json"));
  const expectedRemotion = root.dependencies?.remotion;
  if (!/^\d+\.\d+\.\d+$/.test(expectedRemotion ?? "")) fail(`仓库 remotion 钉版不是精确版本:${expectedRemotion}`);
  const rootInstalled = (name) => {
    const p = path.join(APPS, "node_modules", name, "package.json");
    if (!existsSync(p)) fail(`仓库未安装 ${name}:源码包依赖必须逐包取自仓库依赖树(两套依赖树不许漂)`);
    return readJson(p).version;
  };
  const drift = [];
  for (const section of sections) {
    for (const [name, spec] of Object.entries(pkg[section] ?? {})) {
      const installed = readJson(path.join(PKG, "node_modules", name, "package.json")).version;
      if (installed !== spec) drift.push(`${name} 已装 ${installed} ≠ 声明 ${spec}`);
      const want = name === "remotion" || name.startsWith("@remotion/") ? expectedRemotion : rootInstalled(name);
      if (spec !== want) drift.push(`${name} 声明 ${spec} ≠ 仓库 ${want}`);
    }
  }
  if (drift.length > 0) fail(`版本钉漂移:\n  ${drift.join("\n  ")}`);

  // ④ 锁文件与 package.json 同步(锁的根条目逐项等于 package.json)
  const lockPath = path.join(PKG, "package-lock.json");
  if (!existsSync(lockPath)) fail("缺 package-lock.json(先执行 npm install 生成并提交)");
  const rootEntry = readJson(lockPath).packages?.[""] ?? {};
  for (const section of sections) {
    const a = JSON.stringify(pkg[section] ?? {});
    const b = JSON.stringify(rootEntry[section] ?? {});
    if (a !== b) fail(`package-lock.json 与 package.json 不同步(${section});先执行 npm install`);
  }
  return pkg;
}

// ── 构建 ───────────────────────────────────────────────────────────────────

function run(label, entry, args) {
  log(`${label}: node ${path.relative(PKG, entry)} ${args.join(" ")}`);
  const result = spawnSync(process.execPath, [entry, ...args], { cwd: PKG, stdio: "inherit" });
  if (result.status !== 0) fail(`${label} 失败(exit=${result.status ?? result.signal})`);
}

function buildOnce() {
  run("typecheck", path.join(PKG, "node_modules", "typescript", "bin", "tsc"), ["--noEmit", "-p", "tsconfig.json"]);
  run("vite build", path.join(PKG, "node_modules", "vite", "bin", "vite.js"), ["build"]);
}

// ── 后置断言(对暂存产物) ────────────────────────────────────────────────────

/** 目录全量文件 → [[相对路径, 绝对路径]],按相对路径排序。 */
const listFiles = (dir) => {
  const out = [];
  const walk = (current, prefix) => {
    for (const ent of readdirSync(current, { withFileTypes: true })) {
      const p = path.join(current, ent.name);
      const r = `${prefix}${ent.name}`;
      if (ent.isDirectory()) walk(p, `${r}/`);
      else out.push([r, p]);
    }
  };
  walk(dir, "");
  return out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
};

function verifyStaging() {
  if (!existsSync(STAGING)) fail("暂存目录没建出来");
  const files = listFiles(STAGING);
  if (files.length === 0) fail("暂存产物为空");
  const names = files.map(([r]) => r);
  if (!names.includes("index.html")) fail("暂存产物缺 index.html");
  for (const r of names) {
    if (r === "index.html") continue;
    if (!r.startsWith("assets/") || !ASSET_NAME.test(r.slice("assets/".length))) {
      fail(`产物出现计划外文件:${r}(只许 index.html 与 assets/index-<hash>.mjs|css)`);
    }
  }
  if (names.filter((r) => r.endsWith(".mjs")).length !== 1 || names.filter((r) => r.endsWith(".css")).length !== 1) {
    fail("产物须恰有一个脚本件(.mjs)与一个样式件(.css)");
  }
  if (names.some((r) => r.endsWith(".js"))) {
    fail("产物出现 .js:ComfyUI 前端会把扩展目录下的 .js 当插件脚本自动 import,脚本件必须用 .mjs");
  }
  const html = readFileSync(path.join(STAGING, "index.html"), "utf8");
  if (!html.includes(FEATURE)) fail("index.html 缺特征串");
  if (/(?:src|href)="\/(?!\/)/.test(html)) fail("index.html 出现根绝对引用:子路径挂载必 404");
  if (!html.includes("window.remotion_staticBase")) fail("index.html 缺 staticBase 注入");
  const refs = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].map((m) => m[1]);
  const onDisk = names.filter((r) => r.startsWith("assets/"));
  const same = refs.length === onDisk.length && [...refs].sort().every((r, i) => r === onDisk[i]);
  if (!same) fail(`index.html 引用与 assets 实物不一致:引用=[${refs.join(", ")}] 实物=[${onDisk.join(", ")}]`);
  const originHit = files.filter(([, p]) => /shotcraft/i.test(readFileSync(p, "utf8"))).map(([r]) => r);
  if (originHit.length > 0) fail(`产物含来源字样(C16):${originHit.join(", ")}`);
  const legacyKey = files.filter(([, p]) => p.endsWith(".mjs") && readFileSync(p, "utf8").includes("shotcraft-workbench-project-v1"));
  if (legacyKey.length > 0) fail("产物残留上游工程存盘键");
}

const sha256 = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const hashTable = (files) => files.map(([r, p]) => [r, sha256(p), statSync(p).size]);

function printTable(title, table) {
  log(title);
  for (const [r, hash, size] of table) console.log(`  ${hash}  ${String(size).padStart(9)}  ${r}`);
}

// ── 模式 ───────────────────────────────────────────────────────────────────

preflight();

if (mode === "repro") {
  buildOnce();
  verifyStaging();
  const first = hashTable(listFiles(STAGING));
  buildOnce();
  verifyStaging();
  const second = hashTable(listFiles(STAGING));
  const same = JSON.stringify(first) === JSON.stringify(second);
  printTable("第一遍:", first);
  printTable("第二遍:", second);
  if (!same) fail("两遍构建产物不一致(构建不可重复)");
  log("GREEN 两遍构建逐文件 sha256 一致");
  process.exit(0);
}

buildOnce();
verifyStaging();
const fresh = listFiles(STAGING);

if (mode === "check") {
  if (!existsSync(path.join(OUT, "index.html"))) fail(`入库产物缺失:${rel(OUT)}(跑 npm run build)`);
  const committed = listFiles(OUT);
  const a = hashTable(fresh);
  const b = hashTable(committed);
  const same = JSON.stringify(a) === JSON.stringify(b);
  printTable("新鲜构建:", a);
  printTable("入库产物:", b);
  if (!same) fail("入库产物与新鲜构建不一致(产物落后于源码:跑 npm run build 后提交产物)");
  log("GREEN 入库产物 == 新鲜构建");
  process.exit(0);
}

// 发布:落点里只许 index.html 与 assets/;出现别的条目即中止,不碰。
if (existsSync(OUT)) {
  const unexpected = readdirSync(OUT).filter((name) => name !== "index.html" && name !== "assets");
  if (unexpected.length > 0) fail(`落点出现计划外条目,中止不碰:${unexpected.join(", ")}`);
  const stale = listFiles(OUT).filter(([r]) => !fresh.some(([n]) => n === r));
  for (const [r] of stale) {
    unlinkSync(path.join(OUT, r));
    log(`删除上一版已不再产出的件:${r}`);
  }
}
for (const [r, p] of fresh) {
  const target = path.join(OUT, r);
  mkdirSync(path.dirname(target), { recursive: true });
  copyFileSync(p, target);
}
const published = hashTable(listFiles(OUT));
if (JSON.stringify(published) !== JSON.stringify(hashTable(fresh))) fail("发布后复核不一致");
printTable(`GREEN 已发布 ${fresh.length} 件 → ${rel(OUT)}/`, published);
