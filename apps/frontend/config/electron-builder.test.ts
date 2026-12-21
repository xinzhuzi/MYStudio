import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("electron-builder TTS packaging", () => {
  it("packages the fixed Remotion bundle and unpacks the arm64 compositor", () => {
    const source = readFileSync(new URL("./electron-builder.yml", import.meta.url), "utf8");

    expect(source).toContain("from: .cache/remotion-bundle");
    expect(source).toContain("to: remotion-bundle");
    expect(source.match(/^\u0020{2}- from: \.cache\/remotion-bundle$/gm)).toHaveLength(1);
    const remotionBundleStart = source.indexOf("  - from: .cache/remotion-bundle");
    const backendResourceStart = source.indexOf("  - from: backend");
    const remotionBundleResource = source.slice(remotionBundleStart, backendResourceStart);
    expect(remotionBundleResource).toContain('"**/*"');
    expect(remotionBundleResource).not.toContain('"!**/*.map"');
    expect(source).toContain('"node_modules/@remotion/compositor-darwin-arm64/**"');
    expect(source).toContain('"out/main/remotion-browser-worker.cjs"');
    expect(source).toContain('"out/main/remotion-render-worker.cjs"');
    expect(source).toContain('"out/main/hyperframes-worker.cjs"');
    expect(source).toContain('"out/main/chunks/**"');
    expect(source).not.toContain("Headless Shell");
  });

  it("bundles sqlite3 CLI for the Windows asset library", () => {
    const source = readFileSync(new URL("./electron-builder.yml", import.meta.url), "utf8");
    // Windows 无系统 sqlite3 CLI,资产库必须使用打包的 Resources/sqlite3/sqlite3.exe;
    // 二进制由 build/packaging/fetch-sqlite3.mjs 在打包前提供。
    expect(source).toContain("from: frontend/assets/sqlite3");
    expect(source).toContain("to: sqlite3");
    const resourceStart = source.indexOf("  - from: frontend/assets/sqlite3");
    expect(resourceStart).toBeGreaterThan(-1);
    const resourceBlock = source.slice(resourceStart, source.indexOf("\nasar:", resourceStart));
    expect(resourceBlock).toContain('"**/*"');
    // 只排除说明文档,二进制(s3 兼容的 exe)必须随包分发。
    expect(resourceBlock).toContain('"!**/*.md"');
  });

  it("keeps backend source in extraResources without bundling Python runtime", () => {
    const source = readFileSync(new URL("./electron-builder.yml", import.meta.url), "utf8");

    expect(source).toContain("from: backend");
    expect(source).toContain('to: backend');
    expect(source).toContain('"**/*"');
    expect(source).toContain('"!python/**"');
    expect(source).toContain('"!venv/**"');
    expect(source).toContain('"!**/__pycache__/**"');
  });

  it("keeps local run artifacts out of the backend resource", () => {
    const source = readFileSync(new URL("./electron-builder.yml", import.meta.url), "utf8");
    // 1222:从共用工作树出的包实测多带 70 件、约 65MiB——backend 下被 git 忽略的本机运行产物
    // (ruff 缓存、各处 logs/、.zcode 工作流草稿、comfyui/runs 下的战役产物)被原样打进了 Resources/backend。
    // 只切 backend 这一块断言,免得别的资源块的排除行让断言假绿。
    const backendStart = source.indexOf("  - from: backend");
    expect(backendStart).toBeGreaterThan(-1);
    const backendBlock = source.slice(backendStart, source.indexOf("\n  - from: ", backendStart + 1));
    expect(backendBlock).toContain('to: backend');
    for (const exclusion of ['"!**/.ruff_cache/**"', '"!**/.zcode/**"', '"!**/logs/**"', '"!**/runs/**"']) {
      expect(backendBlock).toContain(exclusion);
    }
  });

  it("keeps studio manual seeds free of desktop junk and transient files", () => {
    const source = readFileSync(new URL("./electron-builder.yml", import.meta.url), "utf8");
    const studioManualsStart = source.indexOf("  - from: frontend/assets/studio-manuals");
    const asarStart = source.indexOf("\nasar:");
    const studioManualsResource = source.slice(studioManualsStart, asarStart);

    expect(studioManualsResource).toContain('"!**/.DS_Store"');
    expect(studioManualsResource).toContain('"!**/__MACOSX/**"');
    expect(studioManualsResource).toContain('"!**/.cache/**"');
    expect(studioManualsResource).toContain('"!**/*.tmp"');
    expect(studioManualsResource).toContain('"!**/*.bak"');
    expect(studioManualsResource).toContain('"!**/*.map"');
    expect(studioManualsResource).toContain('"!**/*.tsbuildinfo"');
  });

  it("ships the Daojie ink manual and keeps only Daojie story skills out of the app", () => {
    const source = readFileSync(new URL("./electron-builder.yml", import.meta.url), "utf8");
    const studioManualsStart = source.indexOf("  - from: frontend/assets/studio-manuals");
    // 只切 studio-manuals 自己的块(到下一个 resource 块为止)——07-07 起
    // story 排除行被误贴进 minimap filter,宽切片让断言假绿了 7 周。
    const nextResourceStart = source.indexOf("  - from:", studioManualsStart + 1);
    const studioManualsResource = source.slice(studioManualsStart, nextResourceStart);

    // 09-22 用户翻案 08-15「道劫=个人资产不入包」:art 侧 daojie_ink_guofeng
    // 全量手册并入安装包(方案C 只保留这一个道劫美术风格)——排除行必须全文件不存在。
    expect(source).not.toContain('"!art_skills/daojie_ink_guofeng/**"');
    expect(studioManualsResource).toContain('"!story_skills/Daojie_xianxia/**"');
    // 道劫排除不得再出现在任何其它资源块的 filter 里(防误贴复发)。
    const outsideSlice = source.slice(0, studioManualsStart) + source.slice(nextResourceStart);
    expect(outsideSlice).not.toContain('"!story_skills/Daojie_xianxia/**"');
    expect(outsideSlice).not.toContain('"!art_skills/daojie_ink_guofeng/**"');
  });
});
