import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const INDEX_SOURCE = readFileSync(
  resolve(process.cwd(), "frontend/components/panels/studio/index.tsx"),
  "utf8",
);

/**
 * 阶段内容包层·深色下保持透明(1211 用户实弹:「风格与导演」页明显有一层蒙版,颜色与背景色不一致)。
 *
 * 沿革:包层 06-29 起带 bg-background,深色下一直是透明的——靠 06-04 那条
 * `.dark .bg-background{background:transparent!important}`;12-07 界面优化(063c8e30e)
 * 把这条规则收窄到 `.app-shell-atmosphere-surface`,漏迁的包层在深色下变成一张不透明的
 * background 色 sheet,盖住工作区带纹理的底;包层只有视口那么高,页面一长往下滚还会露出一条下边缘。
 * 契约:包层带标记类(深色恢复透明;浅色不变)。源码串断言,studio-banner-mount.test.tsx 同款范式。
 */
describe("阶段内容包层·深色下让工作区氛围底透上来(1211)", () => {
  it("包层类名同时带 bg-background 与 app-shell-atmosphere-surface", () => {
    const wrapperClass = INDEX_SOURCE.match(/className=\{`([^`]*\bbg-background\b[^`]*)`\}/)?.[1];
    expect(wrapperClass).toBeDefined();
    expect(wrapperClass).toContain("flex h-full min-h-0 flex-col bg-background");
    expect(wrapperClass).toContain("app-shell-atmosphere-surface");
  });
});
