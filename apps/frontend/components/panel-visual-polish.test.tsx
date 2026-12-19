// @vitest-environment jsdom
/**
 * WP4 面板原语落地与原生表单退役契约(12-18-ui-visual-polish / 12-18-ui-polish-wp4-panels-visual-qa)。
 *
 * 覆盖 W4-AC1..AC3 的可自动化部分:
 *  - apps/frontend/components 非测试源码原生 <select 归零(WP2 收 25 处、WP4 收 30 处,豁免 0 处);
 *  - EditingProposalPanel / OrbShell 无 border-white/ 残留;悬浮球 hover 胶囊仍常驻 DOM、只靠 opacity 显隐
 *    (design-spec.md §11 冻结行为:收起从 DOM 移除、hover capsule 保留在 DOM);
 *  - ExportView / SkillsView / ArtifactCenter / StudioAssetLibrary / LocalTtsPanelPresentation 落地
 *    PanelHeader / IconTile / StatusPill,业务面板 PanelHeader 调用数 >= 4;
 *  - 体量预算:self-media/index.tsx <= 780L、WorkbenchTab.tsx <= 1370L(已豁免件禁净增)。
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

// 目录基准用 import.meta.url 现算:字面量 new URL(".", import.meta.url) 会被 Vite 当静态资源改写。
const COMPONENTS_ROOT = dirname(fileURLToPath(import.meta.url));

const read = (relative: string) => readFileSync(join(COMPONENTS_ROOT, relative), "utf8");
const lineCount = (source: string) => source.replace(/\n$/, "").split("\n").length;

function listSourceFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const absolute = join(directory, entry);
    if (statSync(absolute).isDirectory()) {
      if (["__tests__", "__fixtures__", "__mocks__"].includes(entry)) continue;
      files.push(...listSourceFiles(absolute));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry) || /\.(test|spec)\.(ts|tsx)$/.test(entry) || entry.endsWith(".d.ts")) continue;
    files.push(absolute);
  }
  return files;
}

describe("WP4 原生 select 退役(W4-AC1)", () => {
  it("apps/frontend/components 非测试源码里 <select 归零", () => {
    const offenders = listSourceFiles(COMPONENTS_ROOT)
      .filter((file) => /<select\b/.test(readFileSync(file, "utf8")))
      .map((file) => file.slice(COMPONENTS_ROOT.length));
    expect(offenders).toEqual([]);
  });
});

describe("WP4 浅色白边与悬浮球阴影(W4-AC3 / R4)", () => {
  it("EditingProposalPanel 与 OrbShell 无 border-white/ 残留", () => {
    for (const file of ["./panels/studio/EditingProposalPanel.tsx", "./orbs/OrbShell.tsx"]) {
      expect(read(file), file).not.toContain("border-white/");
    }
  });

  it("悬浮球展开面板与 hover 胶囊走不透底 popover 表面,胶囊仍常驻 DOM 只靠 opacity 显隐", () => {
    const source = read("./orbs/OrbShell.tsx");
    expect(source).toContain("bg-[hsl(var(--popover))]");
    expect(source).not.toContain("bg-popover/95");
    const capsuleStart = source.indexOf("data-orb-capsule");
    const capsuleEnd = source.indexOf("</span>", capsuleStart);
    const capsule = source.slice(capsuleStart, capsuleEnd);
    expect(capsule).toContain("opacity-0");
    expect(capsule).toContain("group-hover:opacity-100");
  });
});

describe("WP4 高频面板页头原语落地(W4-AC3 / R3)", () => {
  const PANELS = [
    "./panels/export/index.tsx",
    "./panels/skills/index.tsx",
    "./panels/media/ArtifactCenter.tsx",
    "./panels/assets/StudioAssetLibrary.tsx",
    "./panels/tts/LocalTtsPanelPresentation.tsx",
  ] as const;

  it("五个高频面板各自接入 PanelHeader / IconTile / StatusPill 至少一种", () => {
    for (const file of PANELS) {
      const source = read(file);
      const adopted = ["<PanelHeader", "<IconTile", "<StatusPill"].filter((tag) => source.includes(tag));
      expect(adopted.length, file).toBeGreaterThan(0);
    }
  });

  it("业务面板 PanelHeader 调用数 >= 4", () => {
    const count = listSourceFiles(join(COMPONENTS_ROOT, "panels"))
      .map((file) => readFileSync(file, "utf8").match(/<PanelHeader\b/g)?.length ?? 0)
      .reduce((total, current) => total + current, 0);
    expect(count).toBeGreaterThanOrEqual(4);
  });
});

describe("WP4 体量预算(W4-AC2)", () => {
  it("self-media/index.tsx 拆到 <= 780L,WorkbenchTab.tsx 不超过 1370L", () => {
    expect(lineCount(read("./panels/self-media/index.tsx"))).toBeLessThanOrEqual(780);
    expect(lineCount(read("./panels/studio/WorkbenchTab.tsx"))).toBeLessThanOrEqual(1370);
  });
});

describe("WP4 独立审查修正(静息态克制 / 表单间距)", () => {
  it("产物管理的项目数是中性计数:非加载态用 unknown,不套「就绪」的呼吸绿点", () => {
    const source = read("./panels/media/ArtifactCenter.tsx");
    expect(source).toContain('state={loading ? "checking" : "unknown"}');
    expect(source).not.toMatch(/state=\{loading \? "checking" : "ready"\}/);
  });

  it("声线库表单:Label 走 text-sm font-medium,Label→控件间距用 space-y-2 而非 mt-1", () => {
    const source = read("./panels/tts/VoiceProfileSection.tsx");
    expect(source.match(/<Label [^>]*className="text-sm font-medium"/g)?.length).toBe(8);
    expect(source).not.toMatch(/<Label [^>]*className="text-xs/);
    expect(source.match(/<div className="space-y-2( md:col-span-3)?"/g)?.length).toBe(8);
    expect(source).not.toMatch(/<(Input|Select|Textarea)[^>]*className="[^"]*\bmt-1\b/);
  });
});
