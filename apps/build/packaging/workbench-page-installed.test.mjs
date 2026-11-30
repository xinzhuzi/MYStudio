/**
 * 装机独立复核·工作台页面产物段(verify-installed.mjs 段①c;第四期 P1「特征串核对」)。
 *
 * 跑法①:node --test apps/build/packaging/workbench-page-installed.test.mjs
 * 跑法②(cwd=apps/):npx vitest run --config frontend/config/vite.config.ts \
 *   build/packaging/workbench-page-installed.test.mjs
 * (双 runner 适配同 backend/comfyui/my_nodes/web/workbench-build.test.mjs。)
 *
 * 钉面:
 *  A 常量:装机包内落点 = Contents/Resources/backend/comfyui/my_nodes/web/workbench
 *    (electron-builder.yml extraResources backend→backend);特征串与源件 apps/workbench-shotcraft/index.html 同一枚。
 *  B 仓库源件 vs 装机包随包种子:一致 → passed;缺产物 / 哈希不等 / 少件 / 多件 / 缺特征串 → failed 且红因可读。
 *  C verify-installed.mjs 把该段接进编排(report.workbenchPage,汇总口径含 workbenchPage),
 *    且被 import 时不跑 main(本件能 import 即证)。
 *
 * 夹具:临时目录里照装机包落点摆一份从仓库拷来的产物;用完即删,不碰 /Applications 与 release/。
 */

const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  WORKBENCH_PAGE_DIR_REL,
  WORKBENCH_PAGE_FEATURE,
  collectWorkbenchPageFiles,
  verifyWorkbenchPage,
} from "./verify-installed.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)); // apps/build/packaging
const APPS = path.resolve(HERE, "..", ".."); // packaging → build → apps
const REPO_PAGE_DIR = path.join(APPS, WORKBENCH_PAGE_DIR_REL);
const SOURCE_INDEX = path.join(APPS, "workbench-shotcraft", "index.html");

/** 造一个「装机包」:copy=true 时把仓库产物拷到装机落点。回调里改它来造各种红。
 *  临时目录从建出来起就在 try/finally 保护内(拷贝失败也不留夹具)。 */
const withFakeApp = async (copy, fn) => {
  const root = mkdtempSync(path.join(tmpdir(), "wb-installed-"));
  try {
    const app = path.join(root, "漫影工作室.app");
    const pageDir = path.join(app, "Contents", "Resources", WORKBENCH_PAGE_DIR_REL);
    if (copy) {
      mkdirSync(path.dirname(pageDir), { recursive: true });
      cpSync(REPO_PAGE_DIR, pageDir, { recursive: true });
    }
    await fn({ app, pageDir });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

// ── A 常量 ─────────────────────────────────────────────────────────────────

test("A1 落点常量:装机包 Contents/Resources/backend/comfyui/my_nodes/web/workbench", () => {
  assert.equal(WORKBENCH_PAGE_DIR_REL, "backend/comfyui/my_nodes/web/workbench");
  const files = collectWorkbenchPageFiles(REPO_PAGE_DIR);
  assert.ok(Array.isArray(files) && files.length >= 3, "仓库产物目录应含 index.html 与 assets/ 两件以上");
  assert.ok(files.some((f) => f.rel === "index.html"));
  assert.ok(files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256)), "逐件 sha256");
  assert.equal(collectWorkbenchPageFiles(path.join(REPO_PAGE_DIR, "..", "no-such-dir")), null);
});

test("A2 特征串:与源件 apps/workbench-shotcraft/index.html 同一枚,且入库产物入口页含它", () => {
  assert.equal(WORKBENCH_PAGE_FEATURE, '<meta name="manying-workbench" content="post-production" />');
  assert.ok(readFileSync(SOURCE_INDEX, "utf8").includes(WORKBENCH_PAGE_FEATURE), "源件缺特征串");
  assert.ok(readFileSync(path.join(REPO_PAGE_DIR, "index.html"), "utf8").includes(WORKBENCH_PAGE_FEATURE), "入库产物缺特征串");
});

// ── B 对账 ─────────────────────────────────────────────────────────────────

test("B1 仓库源件 == 装机包随包种子 → passed", async () => {
  await withFakeApp(true, ({ app }) => {
    const result = verifyWorkbenchPage({ repoRoot: APPS, installedApp: app });
    assert.equal(result.status, "passed");
    assert.deepEqual(result.problems, []);
    assert.deepEqual(result.installed, result.repo);
  });
});

test("B2 装机包缺产物(早于并入的包)→ failed,红因说明要重新打包", async () => {
  await withFakeApp(false, ({ app }) => {
    const result = verifyWorkbenchPage({ repoRoot: APPS, installedApp: app });
    assert.equal(result.status, "failed");
    assert.equal(result.installed, null);
    assert.ok(result.problems.some((p) => p.includes("装机包缺工作台页面产物") && p.includes("重新打包")), result.problems.join("\n"));
  });
});

test("B3 入口页被改 → 哈希不等 → failed", async () => {
  await withFakeApp(true, ({ app, pageDir }) => {
    writeFileSync(path.join(pageDir, "index.html"), readFileSync(path.join(pageDir, "index.html"), "utf8") + "<!-- tampered -->\n");
    const result = verifyWorkbenchPage({ repoRoot: APPS, installedApp: app });
    assert.equal(result.status, "failed");
    assert.ok(result.problems.includes("装机包哈希不等:index.html"), result.problems.join("\n"));
  });
});

test("B4 少件 / 多件 → failed,逐件点名", async () => {
  await withFakeApp(true, ({ app, pageDir }) => {
    const assets = collectWorkbenchPageFiles(pageDir).filter((f) => f.rel.startsWith("assets/")).map((f) => f.rel);
    assert.ok(assets.length >= 2);
    unlinkSync(path.join(pageDir, assets[0]));
    writeFileSync(path.join(pageDir, "assets", "stale.txt"), "stale");
    const result = verifyWorkbenchPage({ repoRoot: APPS, installedApp: app });
    assert.equal(result.status, "failed");
    assert.ok(result.problems.includes(`装机包少件:${assets[0]}`), result.problems.join("\n"));
    assert.ok(result.problems.includes("装机包多件:assets/stale.txt"), result.problems.join("\n"));
  });
});

test("B5 装机包入口页缺特征串 → failed", async () => {
  await withFakeApp(true, ({ app, pageDir }) => {
    writeFileSync(path.join(pageDir, "index.html"), "<!doctype html><title>x</title>");
    const result = verifyWorkbenchPage({ repoRoot: APPS, installedApp: app });
    assert.equal(result.status, "failed");
    assert.ok(result.problems.some((p) => p.includes("装机包工作台入口页缺特征串")), result.problems.join("\n"));
  });
});

// ── C 编排接线 ─────────────────────────────────────────────────────────────

test("C1 verify-installed.mjs:该段接进编排,汇总口径含 workbenchPage,直接执行才跑 main", () => {
  const source = readFileSync(path.join(HERE, "verify-installed.mjs"), "utf8");
  assert.ok(source.includes("const workbenchPage = verifyWorkbenchPage({ repoRoot: process.cwd(), installedApp: paths.installedApp });"));
  assert.ok(source.includes("report.workbenchPage = workbenchPage;"));
  assert.ok(source.includes("const workbenchGreen = workbenchPage.status === \"passed\";"));
  assert.ok(source.includes("equal && smokeGreen && manualsGreen && workbenchGreen"));
  assert.ok(source.includes("workbenchPage=${workbenchGreen ? \"EQUAL\" : \"MISMATCH\"}"));
  assert.ok(source.includes("if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {"));
  // 路径不手抄:编排段只经 WORKBENCH_PAGE_DIR_REL 取落点
  assert.ok(!source.includes('join(paths.installedApp, "Contents", "Resources", "backend"'));
});

test("C2 被 import 时不跑 main:导出齐、无进程退出", () => {
  assert.equal(typeof verifyWorkbenchPage, "function");
  assert.equal(typeof collectWorkbenchPageFiles, "function");
});
