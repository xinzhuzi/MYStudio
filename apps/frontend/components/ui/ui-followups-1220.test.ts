// 12-20-ui-polish-followups(界面精修归档后的遗留小修)的样式契约:四处改动里三处是纯 CSS,
// 没有可渲染的组件行为可断言,这里直接对 index.css 的规则与挂载点立约,免得日后被顺手改回去。
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "postcss";
import { describe, expect, it } from "vitest";
import { ORB_SIZE, clampOrbPosition } from "@/components/orbs/use-orb-position";

const stylesheet = parse(readFileSync(resolve("frontend/index.css"), "utf8"));
const source = (relative: string) => readFileSync(resolve("frontend", relative), "utf8");

/** 取选择器逐字相同的规则里声明的属性(同一选择器出现多次时后者覆盖前者)。 */
function declarationsOf(selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  stylesheet.walkRules((rule) => {
    for (const item of rule.selectors) {
      if (item.replace(/\s+/g, " ") !== selector) continue;
      rule.walkDecls((decl) => {
        found[decl.prop] = `${decl.value}${decl.important ? " !important" : ""}`;
      });
    }
  });
  return found;
}

describe("悬浮球安全区(R2):滚动内容末尾留出球的高度", () => {
  it("占位高度等于悬浮球默认停靠位的球顶离视口底的距离加 8px 间隙", () => {
    // 默认停靠位(右下)从位置模块现算:球顶离视口底 = 视口高 - 球的 y;默认边距改了这里跟着红
    const height = 900;
    const orb = clampOrbPosition(null, 1440, height, "bottom-right");
    const orbTopFromBottom = height - orb.y;
    expect(orbTopFromBottom).toBeGreaterThan(ORB_SIZE);
    const after = declarationsOf(".orb-safe-bottom::after");
    expect(after.content).toBe('""');
    expect(after.display).toBe("block");
    expect(after.height).toBe(`${orbTopFromBottom + 8}px`);
  });

  it("挂在自媒体发布页的滚动内容与技能页 Markdown 预览上", () => {
    const selfMedia = source("components/panels/self-media/index.tsx");
    expect(selfMedia).toMatch(/<main className="mx-auto w-full max-w-7xl p-5 md:p-8 orb-safe-bottom">/);
    const skills = source("components/panels/skills/index.tsx");
    expect(skills).toMatch(/<article className="max-w-none space-y-3 p-5 orb-safe-bottom text-sm leading-7 text-foreground">/);
  });
});

describe("设置页签条两端渐隐(R4):起点色用页签条自己的面板色", () => {
  it("左右两侧的渐隐都从面板色起,不再用页面底色", () => {
    const left = declarationsOf(".settings-tabs-fade-left");
    const right = declarationsOf(".settings-tabs-fade-right");
    expect(left.background).toBe("linear-gradient(to right, hsl(var(--panel) / 0.85), transparent)");
    expect(right.background).toBe("linear-gradient(to left, hsl(var(--panel) / 0.85), transparent)");
    expect(`${left.background} ${right.background}`).not.toContain("--background");
  });
});

describe("浅色模式下主页「制片画布」装饰卡的内层可见度(R3)", () => {
  it("胶片孔与虚线改用前景色调,暗场规则不被覆盖", () => {
    const lightBefore = declarationsOf(":root:not(.dark) .dashboard-cinema-board::before");
    expect(lightBefore["background-image"]).toContain("hsl(var(--foreground)");
    expect(lightBefore["border-bottom-color"]).toBe("hsl(var(--foreground) / 0.2)");
    expect(declarationsOf(":root:not(.dark) .dashboard-cinema-board::after")["border-top-color"]).toBe("hsl(var(--foreground) / 0.2)");
    // 暗场规则原样保留:白色系定值还在,且没有落到 :root:not(.dark) 之外的新变化
    expect(declarationsOf(".dashboard-cinema-board::before")["background-image"]).toContain("hsl(var(--background)) 38%");
  });

  it("三格描边与底色、第三格的图标与描边都改用浅色下看得见的色", () => {
    const scene = declarationsOf(":root:not(.dark) .dashboard-monitor-scene");
    expect(scene["border-color"]).toBe("hsl(var(--foreground) / 0.14)");
    expect(scene.background).toBe("hsl(var(--foreground) / 0.03)");
    const warm = declarationsOf(":root:not(.dark) .dashboard-monitor-scene.is-warm");
    expect(warm.color).toBe("hsl(var(--primary))");
    expect(warm["border-color"]).toBe("hsl(var(--primary) / 0.55)");
    expect(warm.background).toBe("hsl(var(--accent) / 0.45)");
  });
});
