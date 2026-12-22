// @vitest-environment jsdom
/**
 * WP3 壳层与高频入口精修契约(12-18-ui-visual-polish / 12-18-ui-polish-wp3-shell-home-settings)。
 *
 * 覆盖 W3-AC1..AC4 的可自动化部分:
 *  - Dashboard 定案古风题跋(D-5,一字不改)+ 朱砂小印 + Ma Shan Zheng 离线子集 116/119;
 *  - index.css Dashboard 去噪(无永动/扫光/双份阴影)、CRT 扫描线仅暗色、<=560px 断点;
 *  - TabBar 单层 TooltipProvider 与统一激活态、ProjectHeader/SettingsPanel 的 Windows 顶栏避让;
 *  - SettingsTabsBar 左右渐隐、AppearanceSettingsTab 真实三色条、OverviewPanel 主 CTA 与阶段卡去噪。
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse, type Rule } from "postcss";
import type { Dispatch, SetStateAction } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Tabs } from "@/components/ui/tabs";
import { useMediaPanelStore } from "@/stores/navigation/media-panel-store";
import { COLOR_PRESETS, useThemeStore } from "@/stores/app/theme-store";
import { Dashboard, SELECT_HOLD_MS } from "./Dashboard";
import { TabBar } from "./TabBar";
import { mainNavItems, bottomNavItems } from "./nav-config";
import { SettingsTabsBar } from "./panels/settings/SettingsTabsBar";
import { AppearanceSettingsTab } from "./panels/settings/AppearanceSettingsTab";
import { StatusPill } from "./ui/status-pill";

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");

// Dashboard 只验证自身 JSX:四个拆分出去的 hook/弹窗模块打桩,门店给静态替身。
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: () => ({
    projects: [
      { id: "p-1", name: "道劫", createdAt: 1, updatedAt: 2 },
      { id: "p-2", name: "雾山", createdAt: 1, updatedAt: 1 },
    ],
    createProject: vi.fn(),
    deleteProject: vi.fn(),
    renameProject: vi.fn(),
    importProject: vi.fn(),
    setProjectLocation: vi.fn(),
    setActiveProject: vi.fn(),
  }),
}));

vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: () => ({
    projectLocationDefaults: { lastParentDir: "" },
    setProjectLocationDefaults: vi.fn(),
  }),
}));

vi.mock("@/stores/studio/studio-store", () => ({
  useStudioStore: { getState: () => ({ workflowConfig: {} }) },
}));

vi.mock("@/lib/studio/remotion/remotion-workspace-storage", () => ({
  DEFAULT_REMOTION_RENDER_SETTINGS: {},
  buildRemotionProductionProfile: vi.fn(() => ({})),
  ensureRemotionWorkspace: vi.fn(async () => ({ status: "ready" })),
}));

vi.mock("./dashboard-project-lifecycle", () => ({
  useDashboardProjectLifecycle: () => ({
    handleChooseParentDir: vi.fn(),
    handleCreateProject: vi.fn(),
    handleDuplicate: vi.fn(),
    handleImportProject: vi.fn(),
  }),
}));

vi.mock("./dashboard-move-actions", () => ({
  useDashboardMoveActions: () => ({
    handleMoveStart: vi.fn(),
    handleCancelMove: vi.fn(),
    highlightProjectCard: vi.fn(),
    openMoveDialog: vi.fn(),
    closeMoveDialog: vi.fn(),
  }),
}));

vi.mock("./dashboard-project-actions", () => ({
  // 「管理」钮的激活态取自 Dashboard 自己的 selectionMode,这里只把切换接回去。
  useDashboardProjectActions: (deps: { setSelectionMode: Dispatch<SetStateAction<boolean>> }) => ({
    handleOpenProject: vi.fn(),
    handleSelectAll: vi.fn(),
    handleBatchDelete: vi.fn(),
    handleRename: vi.fn(),
    openRenameDialog: vi.fn(),
    toggleSelectionMode: () => deps.setSelectionMode((value) => !value),
    toggleSelect: vi.fn(),
    startHoldSelect: vi.fn(),
    moveHoldSelect: vi.fn(),
    cancelHoldSelect: vi.fn(),
    assetDeleteConfirmItems: [],
    confirmAssetDeletion: vi.fn(),
    cancelAssetDeletion: vi.fn(),
  }),
}));

vi.mock("./dashboard-dialogs", () => ({
  DashboardDialogs: () => null,
}));

const css = read("../index.css");
const stylesheet = parse(css);
const dashboardSource = read("./Dashboard.tsx");

type Decls = Record<string, string>;

function rulesMatching(predicate: (rule: Rule) => boolean): Rule[] {
  const found: Rule[] = [];
  stylesheet.walkRules((rule) => {
    if (predicate(rule)) found.push(rule);
  });
  return found;
}

function decls(rule: Rule): Decls {
  const out: Decls = {};
  rule.walkDecls((decl) => {
    out[decl.prop] = decl.value;
  });
  return out;
}

/** 规则所在的最近 @media 条件;不在任何媒体查询内返回 null。 */
function mediaOf(rule: Rule): string | null {
  let node = rule.parent;
  while (node && node.type !== "root") {
    if (node.type === "atrule" && node.name === "media") return node.params;
    node = node.parent;
  }
  return null;
}

/** 简易特异性 [id, 类/属性/伪类, 元素/伪元素] 折成可比较分数。`:is()` 等函数内逐项累计
 *  (宽口径),只服务本文件里出现的选择器形态。 */
function specificityOf(selector: string): number {
  const withoutPseudoElements = selector.replace(/::[\w-]+/g, "");
  const ids = (withoutPseudoElements.match(/#[\w-]+/g) ?? []).length;
  const classes = (withoutPseudoElements.match(/\.[\w-]+|\[[^\]]*\]|:(?!where\b|not\b)[\w-]+/g) ?? []).length;
  const elements = (selector.match(/::[\w-]+/g) ?? []).length
    + (withoutPseudoElements.match(/(^|[\s>+~,])([a-zA-Z][\w-]*)/g) ?? []).length;
  return ids * 10000 + classes * 100 + elements;
}

/** 按「重要性 → 特异性 → 源序」在 index.css 里算出某元素(或其伪元素)某属性的层叠胜出值。
 *  只看规则文本会漏掉特异性压过(例:导光条被 `.studio-nav-button > span` 的 relative 压掉);
 *  媒体/容器查询一律视为生效(宽口径,宁多勿漏)。 */
function cascaded(element: Element, pseudo: "" | "::before" | "::after", property: string): string | undefined {
  const candidates: Array<{ value: string; rank: number }> = [];
  let order = 0;
  stylesheet.walkRules((rule) => {
    for (const selector of rule.selectors) {
      const [subject = "", pseudoElement = ""] = selector.split(/::/);
      if ((pseudoElement ? `::${pseudoElement}` : "") !== pseudo) continue;
      try {
        if (!element.matches(subject.trim())) continue;
      } catch {
        continue;
      }
      rule.walkDecls(property, (decl) => {
        order += 1;
        candidates.push({
          value: decl.value,
          rank: (decl.important ? 1 : 0) * 1e12 + specificityOf(selector) * 1e6 + order,
        });
      });
    }
  });
  return candidates.reduce<{ value: string; rank: number } | null>(
    (best, item) => (!best || item.rank >= best.rank ? item : best),
    null,
  )?.value;
}

function unicodeRangeCovers(range: string, codePoint: number): boolean {
  return range.split(",").some((part) => {
    const token = part.trim().replace(/^U\+/i, "");
    const [start, end = start] = token.split("-");
    return Number.parseInt(start, 16) <= codePoint && codePoint <= Number.parseInt(end, 16);
  });
}

function hexToRgb(hex: string): string {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16));
  return `rgb(${channels.join(", ")})`;
}

/** 状态点光圈(status-ping-stepped)的契约读数:主题变量里对 --animate-ping 的全部赋值、关键帧各停点、每个停点写了哪些属性。 */
function statusPingContract() {
  const override: string[] = [];
  stylesheet.walkAtRules("theme", (rule) => {
    rule.walkDecls("--animate-ping", (decl) => {
      override.push(decl.value);
    });
  });
  const stops: { at: number; scale: number; opacity: number }[] = [];
  const keysByStop: string[][] = [];
  stylesheet.walkAtRules("keyframes", (rule) => {
    if (rule.params !== "status-ping-stepped") return;
    rule.walkRules((frame) => {
      const values = decls(frame);
      keysByStop.push(Object.keys(values).sort());
      for (const at of frame.selector.split(",").map((text) => Number(text.trim().replace("%", "")))) {
        stops.push({ at, scale: Number(values.transform.match(/^scale\(([\d.]+)\)$/)?.[1]), opacity: Number(values.opacity) });
      }
    });
  });
  return { override, stops, keysByStop };
}

const originalPlatform = Object.getOwnPropertyDescriptor(navigator, "platform");

beforeEach(() => {
  useMediaPanelStore.setState({ activeTab: "dashboard", inProject: false });
});

afterEach(() => {
  cleanup();
  if (originalPlatform) Object.defineProperty(navigator, "platform", originalPlatform);
  else Reflect.deleteProperty(navigator, "platform");
});

describe("Dashboard 古风题跋(D-5 定案,一字不改)", () => {
  it("在标题分隔线与阶段条之间渲染两行引句 + 落款主句 + aria-hidden 朱砂小印「意」", () => {
    render(<Dashboard />);
    const poem = document.querySelector("blockquote.dashboard-poem");
    expect(poem).not.toBeNull();
    expect(within(poem as HTMLElement).getAllByText("一纸藏山海，寸心寄微茫。")).toHaveLength(1);
    expect(within(poem as HTMLElement).getAllByText("漫卷光影入长夜，")).toHaveLength(1);

    const [leadFirst, leadSecond, main] = Array.from((poem as HTMLElement).children);
    expect(leadFirst.className).toContain("dashboard-poem-lead");
    expect(leadSecond.className).toContain("dashboard-poem-lead");
    expect(main.className).toContain("dashboard-poem-main");

    const seal = within(main as HTMLElement).getByText("意");
    expect(seal.getAttribute("aria-hidden")).toBe("true");
    expect(seal.className).toContain("dashboard-poem-seal");
    expect(seal.className).toContain("text-seal");
    expect(seal.className).toContain("bg-seal/10");
    // 主句全文 = 定案落款 + 印章,没有多余字符
    expect((main as HTMLElement).textContent).toBe("直教天下尽知音。意");

    // 题跋位于标题分隔线之后、阶段步进条之前
    const copy = (poem as HTMLElement).parentElement as HTMLElement;
    const order = Array.from(copy.children);
    expect(order.findIndex((el) => el.classList.contains("dashboard-title-rule"))).toBeLessThan(
      order.indexOf(poem as HTMLElement),
    );
    expect(order.indexOf(poem as HTMLElement)).toBeLessThan(
      order.findIndex((el) => el.classList.contains("dashboard-stage-row")),
    );
  });

  it("离线声明 Ma Shan Zheng 子集 116(音)与 119(。),落款主句逐字都有毛笔字形", () => {
    const faces: Array<{ src: string; unicodeRange: string }> = [];
    stylesheet.walkAtRules("font-face", (rule) => {
      const family: string[] = [];
      const src: string[] = [];
      const unicodeRange: string[] = [];
      rule.walkDecls("font-family", (decl) => { family.push(decl.value); });
      rule.walkDecls("src", (decl) => { src.push(decl.value); });
      rule.walkDecls("unicode-range", (decl) => { unicodeRange.push(decl.value); });
      if (family.some((name) => name.includes("Ma Shan Zheng"))) {
        faces.push({ src: src.join(" "), unicodeRange: unicodeRange.join(" ") });
      }
    });
    const subset = (id: string) => {
      const face = faces.find((entry) => entry.src.includes(`ma-shan-zheng-${id}-400-normal.woff2`));
      expect(face, `subset ${id}`).not.toBeUndefined();
      return face!.unicodeRange;
    };
    expect(unicodeRangeCovers(subset("116"), 0x97f3)).toBe(true); // 音
    expect(unicodeRangeCovers(subset("119"), 0x3002)).toBe(true); // 。
    for (const char of "直教天下尽知音。") {
      expect(
        faces.some((face) => unicodeRangeCovers(face.unicodeRange, char.codePointAt(0)!)),
        `「${char}」须有 Ma Shan Zheng 字形`,
      ).toBe(true);
    }
  });

  it("主句纯色无渐变,入场为一次性交错落印并受 prefers-reduced-motion 保护", () => {
    const main = decls(rulesMatching((rule) => rule.selector === ".dashboard-poem-main")[0]);
    expect(main["font-family"]).toContain("Ma Shan Zheng");
    expect(main.color).toBe("hsl(var(--foreground))");
    expect(main["background-image"]).toBeUndefined();
    expect(main["background-clip"]).toBeUndefined();
    expect(main.animation).toMatch(/^dashboardRise 420ms .* 220ms both$/);

    const seal = decls(rulesMatching((rule) => rule.selector === ".dashboard-poem-seal")[0]);
    expect(seal.animation).toMatch(/^dashboardSealStamp 280ms .* 340ms both$/);
    const lead = decls(rulesMatching((rule) => rule.selector === ".dashboard-poem-lead")[0]);
    expect(lead.animation).toMatch(/^dashboardRise 360ms .* 140ms both$/);
    const title = decls(rulesMatching((rule) => rule.selector === ".dashboard-title")[0]);
    expect(title.animation).toMatch(/^dashboardRise 420ms .* 60ms both$/);
    const hero = decls(rulesMatching((rule) => rule.selector === ".dashboard-hero")[0]);
    expect(hero.animation).toMatch(/^dashboardHeroRise 320ms/);
    expect(hero["grid-template-columns"]).toBe("minmax(0, 1.18fr) minmax(0, 0.82fr)");

    const keyframes = new Map<string, Decls>();
    stylesheet.walkAtRules("keyframes", (rule) => {
      const frames: Decls = {};
      rule.walkDecls((decl) => {
        frames[`${(decl.parent as Rule).selector}${decl.prop}`] = decl.value;
      });
      keyframes.set(rule.params, frames);
    });
    expect(keyframes.get("dashboardRise")?.["fromtransform"]).toBe("translateY(6px)");
    expect(keyframes.get("dashboardSealStamp")?.["fromtransform"]).toBe("scale(0.92)");
    expect(keyframes.get("dashboardSealStamp")?.["totransform"]).toBe("scale(1)");
    expect(keyframes.get("dashboardHeroRise")?.["fromtransform"]).toBe("translateY(8px)");

    const reduced = rulesMatching((rule) => mediaOf(rule) === "(prefers-reduced-motion: reduce)");
    const guarded = reduced.filter((rule) => rule.selectors.includes(".dashboard-poem-main"));
    expect(guarded.length).toBeGreaterThan(0);
    const guard = decls(guarded[0]);
    expect(guard.animation).toBe("none");
    for (const selector of [".dashboard-poem-lead", ".dashboard-poem-seal", ".dashboard-title", ".dashboard-stage-row", ".dashboard-hero"]) {
      expect(guarded[0].selectors).toContain(selector);
    }
  });
});

describe("Dashboard 顶栏权重、阶段步进条与项目卡片去噪", () => {
  it("顶栏三钮统一默认 h-8,「新建项目」为 primary,图标不再手写右边距", () => {
    render(<Dashboard />);
    const topbar = document.querySelector(".dashboard-topbar") as HTMLElement;
    const manage = within(topbar).getByRole("button", { name: "管理" });
    const importButton = within(topbar).getByRole("button", { name: "导入项目" });
    const create = within(topbar).getByRole("button", { name: "新建项目" });

    for (const button of [manage, importButton, create]) {
      expect(button.className).toContain("h-8");
      expect(button.className).not.toContain("h-7");
      expect(button.querySelector("svg")?.getAttribute("class") ?? "").not.toMatch(/\bmr-\d/);
    }
    expect(create.className).toContain("bg-primary");
    expect(importButton.className).toContain("border");
    expect(manage.className).not.toContain("bg-secondary");

    // 管理模式:「管理」变「退出选择」并切到 secondary,仍保持 h-8
    fireEvent.click(manage);
    const exit = within(topbar).getByRole("button", { name: "退出选择" });
    expect(exit.className).toContain("bg-secondary");
    expect(exit.className).toContain("h-8");
  });

  it("Windows titleBarOverlay 右缘避让:非 Apple 平台 pr-[150px],Apple 平台 pr-8", () => {
    Object.defineProperty(navigator, "platform", { configurable: true, value: "Win32" });
    const view = render(<Dashboard />);
    expect(document.querySelector(".dashboard-topbar")?.className).toContain("pr-[150px]");

    Object.defineProperty(navigator, "platform", { configurable: true, value: "MacIntel" });
    view.unmount();
    render(<Dashboard />);
    expect(document.querySelector(".dashboard-topbar")?.className).toContain("pr-8");
  });

  it("阶段步进条是静态紧凑标签:5 枚标签由 aria-hidden 箭头衔接,图标统一主色,无 hover 上浮", () => {
    render(<Dashboard />);
    const row = document.querySelector(".dashboard-stage-row") as HTMLElement;
    const chips = Array.from(row.querySelectorAll(".dashboard-stage-chip"));
    expect(chips.map((chip) => chip.querySelector(".dashboard-stage-label")?.textContent)).toEqual([
      "小说", "剧本", "分镜", "素材", "剪辑",
    ]);
    const arrows = Array.from(row.querySelectorAll("svg.lucide-chevron-right"));
    expect(arrows).toHaveLength(4);
    for (const arrow of arrows) {
      expect(arrow.getAttribute("aria-hidden")).toBe("true");
      expect(arrow.getAttribute("class")).toContain("hidden");
      expect(arrow.getAttribute("class")).toContain("sm:inline-block");
    }
    for (const chip of chips) {
      expect(chip.className).toContain("bg-muted/45");
      expect(chip.className).toContain("border-border/50");
      expect(chip.querySelector("svg")?.getAttribute("class")).toContain("text-primary");
      // 纯标签,不是按钮
      expect(chip.tagName).toBe("SPAN");
      expect(chip.getAttribute("role")).toBeNull();
    }
    expect(rulesMatching((rule) => rule.selector === ".dashboard-stage-chip:hover")).toHaveLength(0);
    const chipRule = decls(rulesMatching((rule) => rule.selector === ".dashboard-stage-chip")[0]);
    expect(chipRule).not.toHaveProperty("transform");
    expect(chipRule).not.toHaveProperty("box-shadow");
    expect(chipRule).not.toHaveProperty("transition");
  });

  it("长按 2 秒选中与管理模式删除两条冻结裁定原样保留", () => {
    expect(SELECT_HOLD_MS).toBe(2_000);
    expect(dashboardSource).toContain("dashboard-hold-select-progress");
    expect(dashboardSource).toContain("SELECT_HOLD_CANCEL_DISTANCE_PX");
    const hold = decls(rulesMatching((rule) => rule.selector === ".dashboard-hold-select-progress")[0]);
    expect(hold.animation).toBe("dashboardHoldSelectFill 2s linear forwards");
    render(<Dashboard />);
    expect(within(document.querySelector(".dashboard-topbar") as HTMLElement).queryByRole("button", { name: /删除选中/ })).toBeNull();
  });

  it("项目卡片无 hover 大阴影、上浮与扫光,入场交错 35ms 封顶 210ms", () => {
    expect(dashboardSource).not.toContain("hover:shadow-[");
    for (const name of ["shimmerSweep", "titleGradient", "kickerBreath", "monitorFloat", "meterPulse", "laneRandom1", "laneRandom2", "laneRandom3"]) {
      expect(css, name).not.toContain(name);
    }
    const cardRules = rulesMatching((rule) => rule.selector.startsWith(".dashboard-project-card"));
    expect(cardRules.length).toBeGreaterThan(0);
    for (const rule of cardRules) {
      const card = decls(rule);
      // 无阴影、无上浮/合成层 transform、无扫光伪元素
      expect(card, rule.selector).not.toHaveProperty("box-shadow");
      expect(card, rule.selector).not.toHaveProperty("transform");
      expect(rule.selector).not.toContain("::before");
    }
    const base = rulesMatching((rule) => rule.selector === ".dashboard-project-card" && mediaOf(rule) === null).map(decls);
    expect(base[0].animation).toBe("cardSlideUp 240ms ease-out both");
    expect(base.some((entry) => entry.transition?.includes("160ms ease-out"))).toBe(true);
    const hover = decls(rulesMatching((rule) => rule.selector === ".dashboard-project-card:hover")[0]);
    expect(hover).not.toHaveProperty("transform");
    expect(hover["border-color"]).toBe("hsl(var(--primary) / 0.45)");
    const delays = rulesMatching((rule) => /^\.dashboard-project-card:nth-child\(\d+\)$/.test(rule.selector))
      .map((rule) => decls(rule)["animation-delay"]);
    expect(delays).toEqual(["0.035s", "0.07s", "0.105s", "0.14s", "0.175s", "0.21s"]);
    const slide = new Map<string, Decls>();
    stylesheet.walkAtRules("keyframes", (rule) => {
      if (rule.params !== "cardSlideUp") return;
      rule.walkDecls("transform", (decl) => {
        slide.set((decl.parent as Rule).selector, { transform: decl.value });
      });
    });
    expect(slide.get("from")?.transform).toBe("translateY(6px)");
  });
});

describe("index.css Dashboard 氛围:扫描线、装饰动画与窄屏断点", () => {
  it("CRT 扫描线浅色不显示,仅在暗色且未关氛围时以 0.22 显示", () => {
    const scanlines = rulesMatching((rule) => rule.selector.endsWith(".dashboard-monitor::before"));
    expect(scanlines.map((rule) => rule.selector)).toContain(".dashboard-monitor::before");
    expect(decls(scanlines.find((rule) => rule.selector === ".dashboard-monitor::before")!).display).toBe("none");
    const showing = scanlines.filter((rule) => decls(rule).display !== "none");
    expect(showing.map((rule) => rule.selector)).toEqual(["html.dark:not(.scanlines-disabled) .dashboard-monitor::before"]);
    expect(decls(showing[0]).opacity).toBe("0.22");

    // 氛围开关契约选区(overlay-layering 契约段)内不新增 scanlines 选择器
    const atmosphere = css.slice(css.indexOf("/* ===== Atmosphere Toggle Overrides"));
    expect(atmosphere).not.toContain("dashboard-monitor::before");

    // 暗角:浅色柔和 0.08,暗色保留 0.55
    const vignette = decls(rulesMatching((rule) => rule.selector === ".dashboard-monitor-vignette")[0]);
    expect(vignette.background).toContain("rgba(0, 0, 0, 0.08)");
    const darkVignette = decls(rulesMatching((rule) => rule.selector === ".dark .dashboard-monitor-vignette")[0]);
    expect(darkVignette.background).toContain("rgba(0, 0, 0, 0.55)");
  });

  it("制片画布装饰只留指示灯 3.2s 呼吸(按缓入缓出采样的 40 阶阶跃),且仅在未要求降动效时运行", () => {
    const ledAnimated = rulesMatching((rule) => rule.selector === ".dashboard-board-led" && Boolean(decls(rule).animation));
    expect(ledAnimated.map(mediaOf)).toEqual(["(prefers-reduced-motion: no-preference)"]);
    // 阶跃而不是逐帧缓动:动画值只在跳变时才出新帧,合成器不必跟着屏幕每一拍重合成整个画面
    expect(decls(ledAnimated[0]).animation).toBe("dashboardLedBreathe 3.2s steps(5, end) infinite alternate");
    // 9 个停点 = ease-in-out 在 8 等分时刻上的取值(透明度 0.45 + 0.55 × 进度),节奏与原来的连续缓动一致;每阶最多变 2.5% 透明度
    const stops: { at: number; opacity: number }[] = [];
    stylesheet.walkAtRules("keyframes", (rule) => {
      if (rule.params !== "dashboardLedBreathe") return;
      rule.walkRules((frame) => {
        // 每个停点只许写透明度:这里另写 animation-timing-function 会盖掉单段的阶跃
        expect(Object.keys(decls(frame))).toEqual(["opacity"]);
        stops.push({ at: Number(frame.selector.replace("%", "")), opacity: Number(decls(frame).opacity) });
      });
    });
    expect(stops.map((stop) => stop.at)).toEqual([0, 12.5, 25, 37.5, 50, 62.5, 75, 87.5, 100]);
    const easeInOut = (time: number) => {
      // cubic-bezier(0.42, 0, 0.58, 1):先由横坐标反解参数,再取纵坐标
      const x = (t: number) => 3 * 0.42 * (1 - t) ** 2 * t + 3 * 0.58 * (1 - t) * t * t + t ** 3;
      const y = (t: number) => 3 * (1 - t) * t * t + t ** 3;
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 40; i += 1) {
        const mid = (lo + hi) / 2;
        if (x(mid) < time) lo = mid;
        else hi = mid;
      }
      return y((lo + hi) / 2);
    };
    stops.forEach((stop, index) => {
      expect(stop.opacity).toBeCloseTo(0.45 + 0.55 * easeInOut(index / 8), 3);
      if (index > 0) expect((stop.opacity - stops[index - 1].opacity) / 5).toBeLessThanOrEqual(0.025);
    });
    for (const selector of [".dashboard-monitor-scene", ".dashboard-lane-bar", ".dashboard-board-meters span", ".dashboard-kicker-line"]) {
      const animated = rulesMatching((rule) => rule.selector.startsWith(selector))
        .filter((rule) => Boolean(decls(rule).animation));
      expect(animated, selector).toHaveLength(0);
    }
  });

  it("状态点扩散光圈(animate-ping)由主题变量改成阶跃:可见段里每秒 24 阶", () => {
    const { override, stops } = statusPingContract();
    expect(override).toEqual(["status-ping-stepped 1s steps(3, end) infinite"]);
    const [, name, durationSec, stepsPerSegment] = override[0].match(/^([\w-]+) ([\d.]+)s steps\((\d+), end\) infinite$/) ?? [];
    // 可见段 = 光圈淡到 0 之前的那些停点之间;每秒阶数按停点数与变量里的每段阶数现算,不写死
    const visibleEnd = stops.find((stop) => stop.opacity === 0)?.at ?? 0;
    const segments = stops.filter((stop) => stop.at < visibleEnd).length;
    expect(name).toBe("status-ping-stepped");
    expect((segments * Number(stepsPerSegment)) / ((Number(durationSec) * visibleEnd) / 100)).toBe(24);
  });

  it("光圈的 8 个停点照原缓出曲线取值(放大一倍、淡出到 0),每个停点只写变换与透明度", () => {
    const { override, stops, keysByStop } = statusPingContract();
    // 这里另写 animation-timing-function 会盖掉单段的阶跃
    for (const keys of keysByStop) expect(keys).toEqual(["opacity", "transform"]);
    expect(stops.map((stop) => stop.at)).toEqual([0, 12.5, 25, 37.5, 50, 62.5, 75, 100]);
    const easeOut = (time: number) => {
      // cubic-bezier(0, 0, 0.2, 1):先由横坐标反解参数,再取纵坐标
      const x = (t: number) => 3 * (1 - t) * t * t * 0.2 + t ** 3;
      const y = (t: number) => 3 * (1 - t) * t * t + t ** 3;
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 40; i += 1) {
        const mid = (lo + hi) / 2;
        if (x(mid) < time) lo = mid;
        else hi = mid;
      }
      return y((lo + hi) / 2);
    };
    // 可见段 6 等分,加上段尾:进度 p 落在放大 1 + p、透明度 1 − p 上(样式里取三位小数)
    stops.forEach((stop, index) => {
      const progress = easeOut(Math.min(index, 6) / 6);
      expect(stop.scale).toBeCloseTo(1 + progress, 2);
      expect(stop.opacity).toBeCloseTo(1 - progress, 2);
    });
    // 8 像素的点,每阶直径最多长 1.2 像素
    const stepsPerSegment = Number(override[0].match(/steps\((\d+), end\)/)?.[1]);
    for (let index = 1; index < stops.length; index += 1) {
      expect(8 * ((stops[index].scale - stops[index - 1].scale) / stepsPerSegment)).toBeLessThanOrEqual(1.2);
    }
  });

  it("外观页「当前生效皮肤」的光圈挂 motion-safe:animate-ping,没有另写连续动画", () => {
    render(<AppearanceSettingsTab />);
    // 类名是整串 motion-safe:animate-ping(带变体前缀),按整词匹配
    const halo = document.querySelector('.appearance-current-label [class~="motion-safe:animate-ping"]') as HTMLElement;
    expect(halo.className.split(/\s+/)).toEqual(["absolute", "inset-0", "rounded-full", "bg-success/40", "motion-safe:animate-ping"]);
    expect(halo.getAttribute("style")).toBeNull();
  });

  it("状态胶囊只有就绪态画光圈:挂 motion-safe:animate-ping,一半透明写在底色里(关键帧从透明度 1 起淡)", () => {
    const ready = render(<StatusPill state="ready" label="已就绪" />);
    const halo = screen.getByText("已就绪").querySelector('[class~="motion-safe:animate-ping"]') as HTMLElement;
    expect(halo.className.split(/\s+/)).toEqual(["absolute", "inline-flex", "h-full", "w-full", "rounded-full", "bg-success/50", "motion-safe:animate-ping"]);
    ready.unmount();
    for (const state of ["checking", "missing", "unknown"] as const) {
      const other = render(<StatusPill state={state} />);
      expect(other.container.querySelector('[class~="motion-safe:animate-ping"]'), state).toBeNull();
      other.unmount();
    }
  });

  it("<=1080px 折单栏,<=560px 标题不折孤字并隐藏装饰画布", () => {
    const heroAt1080 = decls(rulesMatching((rule) => rule.selector === ".dashboard-hero" && mediaOf(rule) === "(max-width: 1080px)")[0]);
    expect(heroAt1080["grid-template-columns"]).toBe("1fr");

    const narrow = rulesMatching((rule) => mediaOf(rule) === "(max-width: 560px)");
    const title = decls(narrow.find((rule) => rule.selector === ".dashboard-title")!);
    expect(title["font-size"]).toBe("clamp(36px, 11vw, 52px)");
    expect(title["white-space"]).toBe("nowrap");
    const board = decls(narrow.find((rule) => rule.selector === ".dashboard-cinema-board")!);
    expect(board.display).toBe("none");
    // 阶段标签在窄屏不再固定半宽;流程条的折行形态由下面的网格规则接管
    expect(narrow.some((rule) => rule.selector === ".dashboard-stage-chip")).toBe(false);
  });

  it("阶段流程条 561px 以上恒单行(栏宽 <=600 收起细节文字),<=560px 三列网格均衡折成 3+2", () => {
    // 双栏时左栏只有 512–593px,而五枚标签带箭头要 593px:题跋栏声明为容器查询容器
    const copy = decls(rulesMatching((rule) => rule.selector === ".dashboard-hero-copy")[0]);
    expect(copy["container-type"]).toBe("inline-size");

    // 栏宽不足时收起细节文字(故事核/场次…),单行所需宽度随之降到 426px
    const inContainer: Rule[] = [];
    stylesheet.walkAtRules("container", (atRule) => {
      if (atRule.params !== "(max-width: 600px)") return;
      atRule.walkRules((rule) => { inContainer.push(rule); });
    });
    expect(inContainer.map((rule) => rule.selector)).toEqual([".dashboard-stage-detail"]);
    expect(decls(inContainer[0]).display).toBe("none");

    // DOM 上:流程条是题跋栏的直接子元素,细节文字都在标签里,收起才落在容器之内
    render(<Dashboard />);
    const row = document.querySelector(".dashboard-stage-row") as HTMLElement;
    expect(row.parentElement?.classList.contains("dashboard-hero-copy")).toBe(true);
    expect(row.querySelectorAll(".dashboard-stage-chip > .dashboard-stage-detail")).toHaveLength(5);

    // <=560px:箭头隐藏后用三列网格,五枚标签 3+2,不出现独占一行的孤标签
    const narrowRow = decls(rulesMatching((rule) => rule.selector === ".dashboard-stage-row"
      && mediaOf(rule) === "(max-width: 560px)")[0]);
    expect(narrowRow.display).toBe("grid");
    expect(narrowRow["grid-template-columns"]).toBe("repeat(3, max-content)");
  });
});

describe("壳层:TabBar 单层 TooltipProvider、统一激活态与 Windows 避让", () => {
  it("TabBar 每个分支只包一层 delayDuration={300} 的 TooltipProvider", () => {
    const source = read("./TabBar.tsx");
    const [dashboardBranch, projectBranch] = source.split("// Project mode");
    expect(projectBranch).not.toBeUndefined();
    expect(dashboardBranch.match(/<TooltipProvider\b/g)).toHaveLength(1);
    expect(projectBranch.match(/<TooltipProvider\b/g)).toHaveLength(1);
    expect(source).toContain("<TooltipProvider delayDuration={300}>");
  });

  it("Dashboard 态「设置」激活时带导光条与 bg-primary/12", () => {
    useMediaPanelStore.setState({ activeTab: "settings", inProject: false });
    render(<TabBar sidebarCollapsed />);
    const settings = screen.getByRole("button", { name: "设置" });
    expect(settings.getAttribute("aria-current")).toBe("page");
    expect(settings.className).toContain("bg-primary/12");
    expect(settings.className).not.toContain("bg-primary/10");
    const guide = settings.querySelector(".cinematic-light-guide");
    expect(guide).not.toBeNull();
    expect(guide?.getAttribute("aria-hidden")).toBe("true");
    // 未激活的「项目」不带激活底与导光条
    const projects = screen.getByRole("button", { name: "项目" });
    expect(projects.className).not.toContain("bg-primary/");
    expect(projects.querySelector(".cinematic-light-guide")).toBeNull();
  });

  it("项目态每个导航项激活时都带导光条与 bg-primary/12", () => {
    useMediaPanelStore.setState({ inProject: true, activeTab: mainNavItems[0].id });
    const view = render(<TabBar sidebarCollapsed />);
    for (const item of [...mainNavItems, ...bottomNavItems]) {
      act(() => useMediaPanelStore.setState({ inProject: true, activeTab: item.id }));
      view.rerender(<TabBar sidebarCollapsed />);
      const active = screen.getByRole("button", { name: item.label });
      expect(active.getAttribute("aria-current"), item.id).toBe("page");
      expect(active.className, item.id).toContain("bg-primary/12");
      expect(active.querySelector(".cinematic-light-guide"), item.id).not.toBeNull();
    }
    const sources = Array.from(document.querySelectorAll(".cinematic-light-guide"));
    expect(sources.filter((node) => node.getAttribute("aria-hidden") === "true")).toHaveLength(sources.length);
  });

  it("导光条在层叠上胜出为 absolute 贴左缘(不撑高激活项),浅色无外发光,旧渐变条与辉光退役", () => {
    // 定位规则必须压过 `.studio-nav-button > span { position: relative }`(0,1,1):
    // 否则导光条退回行内块,变成图标上方的 3×20 小条并把激活项撑高 20px。
    const anchor = decls(rulesMatching((rule) => rule.selector === ".studio-nav-button > .cinematic-light-guide")[0]);
    expect(anchor).toMatchObject({ position: "absolute", left: "0", top: "50%" });

    const button = document.createElement("button");
    button.className = "studio-nav-button is-active";
    const guide = document.createElement("span");
    guide.className = "cinematic-light-guide";
    button.append(guide);
    expect(cascaded(guide, "", "position")).toBe("absolute");
    expect(cascaded(guide, "", "left")).toBe("0");
    expect(cascaded(guide, "", "top")).toBe("50%");

    // 肉眼可见的旧条与辉光来源一并退役:渐变伪元素条、激活底的 accent 外发光与内环
    expect(cascaded(button, "::before", "display")).toBe("none");
    expect(cascaded(button, "::after", "box-shadow")).toBe("none");

    const base = decls(rulesMatching((rule) => rule.selector === ".cinematic-light-guide")[0]);
    expect(base["box-shadow"]).toBeUndefined();
    expect(base["background-color"]).toBe("hsl(var(--primary))");
    const dark = rulesMatching((rule) => rule.selector === ".dark .cinematic-light-guide");
    expect(dark.map((rule) => decls(rule)["box-shadow"])).toEqual(["0 0 6px hsl(var(--primary) / 0.35)"]);
    // 旧的双层 10px 霓虹辉光已移除
    expect(css).not.toContain("0 0 10px hsl(var(--primary) / 0.75)");
  });

  it("ProjectHeader 与 SettingsPanel 顶栏都为 Windows 三钮留 pr-[150px]", () => {
    for (const file of ["./ProjectHeader.tsx", "./panels/SettingsPanel.tsx"]) {
      const source = read(file);
      expect(source, file).toContain("isAppleDevice()");
      expect(source, file).toContain("pr-[150px]");
      expect(source, file).toMatch(/isAppleDevice\(\) \? "pr-(?:4|8)" : "pr-\[150px\]"/);
    }
  });

  it("5 套浅色预设下 .project-chrome 恒透明(顶栏融为一体冻结裁定)", () => {
    for (const preset of ["warmPaper", "sageInk", "mist", "porcelain", "lavender"]) {
      const preview = document.implementation.createHTMLDocument();
      preview.documentElement.className = `light theme-preset-${preset}`;
      const chrome = preview.createElement("div");
      chrome.className = "project-chrome";
      preview.body.append(chrome);
      const matching = rulesMatching((rule) => rule.selector.includes(`theme-preset-${preset}`) && chrome.matches(rule.selector));
      expect(matching.length, preset).toBeGreaterThan(0);
      for (const rule of matching) {
        expect(decls(rule).background, `${preset}: ${rule.selector}`).toBe("transparent");
      }
    }
    const base = decls(rulesMatching((rule) => rule.selector === ".project-chrome")[0]);
    expect(base.background).toBe("transparent");
  });
});

describe("设置页:SettingsTabsBar 溢出渐隐与外观页真实色条", () => {
  it("横向标签栏有纯 CSS 左右渐隐遮罩,随滚动位置显隐", () => {
    render(
      <Tabs defaultValue="appearance">
        <SettingsTabsBar isImageHostConfigured={false} />
      </Tabs>,
    );
    const lastTab = screen.getByRole("tab", { name: "请作者喝杯咖啡" });
    const scroller = lastTab.closest(".overflow-x-auto") as HTMLElement;
    expect(scroller).not.toBeNull();
    expect(lastTab.closest(".settings-tabs-bar")).toBe(scroller);

    const left = document.querySelector(".settings-tabs-fade-left");
    const right = document.querySelector(".settings-tabs-fade-right");
    expect(left?.getAttribute("aria-hidden")).toBe("true");
    expect(right?.getAttribute("aria-hidden")).toBe("true");
    // 未溢出:两侧都不显示
    expect(left?.className).toContain("opacity-0");
    expect(right?.className).toContain("opacity-0");

    // 右缘被裁
    Object.defineProperty(scroller, "scrollWidth", { configurable: true, value: 1200 });
    Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 600 });
    fireEvent.scroll(scroller);
    expect(right?.className).toContain("opacity-100");
    expect(left?.className).toContain("opacity-0");

    // 滚到中段:两侧都显示
    Object.defineProperty(scroller, "scrollLeft", { configurable: true, value: 300 });
    fireEvent.scroll(scroller);
    expect(left?.className).toContain("opacity-100");
    expect(right?.className).toContain("opacity-100");

    // 滚到末端:只剩左侧
    Object.defineProperty(scroller, "scrollLeft", { configurable: true, value: 600 });
    fireEvent.scroll(scroller);
    expect(left?.className).toContain("opacity-100");
    expect(right?.className).toContain("opacity-0");

    // 遮罩是纯 CSS 类:不拦点击;渐隐从标签栏自己的面板色起头(1220 改:原先取页面底色,亮场下两端留明度差)
    const fadeCommon = decls(rulesMatching((rule) => rule.selectors.length === 2
      && rule.selectors.includes(".settings-tabs-fade-left")
      && rule.selectors.includes(".settings-tabs-fade-right"))[0]);
    expect(fadeCommon["pointer-events"]).toBe("none");
    const fadeLeft = decls(rulesMatching((rule) => rule.selector === ".settings-tabs-fade-left")[0]);
    const fadeRight = decls(rulesMatching((rule) => rule.selector === ".settings-tabs-fade-right")[0]);
    expect(fadeLeft.background).toBe("linear-gradient(to right, hsl(var(--panel) / 0.85), transparent)");
    expect(fadeRight.background).toBe("linear-gradient(to left, hsl(var(--panel) / 0.85), transparent)");
    expect(fadeLeft.left).toBe("0");
    expect(fadeRight.right).toBe("0");
    // 遮罩不盖住标签栏底部 1px 分隔线
    expect(fadeCommon.bottom).toBe("1px");
    expect(fadeCommon.width).toBe("2rem");
    // 键盘聚焦时标签距滚动容器两缘留 2rem(= 遮罩宽),焦点环不被渐隐抹掉一边
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab.className).toContain("scroll-mx-8");
      expect(tab.className).not.toMatch(/\bscroll-mx-1\b/);
    }
    // TSX 里不写 bg-gradient-to-*(与 design-lint R3 同一正则,避免新增 warn)
    expect(read("./panels/settings/SettingsTabsBar.tsx")).not.toMatch(/(?<![-\w])bg-(?:gradient|linear)-to-[a-z]{1,2}\b/);
  });

  it("外观页预设卡与当前生效卡渲染底色/卡片/主色三条真实色条", () => {
    render(<AppearanceSettingsTab />);
    for (const preset of COLOR_PRESETS) {
      const card = Array.from(document.querySelectorAll<HTMLElement>("button.appearance-preset-card"))
        .find((node) => node.textContent?.includes(preset.name));
      expect(card, preset.id).not.toBeUndefined();
      const swatch = (kind: string) => card!.querySelector<HTMLElement>(`[data-swatch="${kind}"]`);
      expect(swatch("surface")?.style.backgroundColor, `${preset.id} surface`).toBe(hexToRgb(preset.surfaceColor));
      expect(swatch("card")?.style.backgroundColor, `${preset.id} card`).toBe(hexToRgb(preset.cardColor));
      expect(swatch("primary")?.style.backgroundColor, `${preset.id} primary`).toBe(hexToRgb(preset.color));
    }
    // 当前生效卡同样展示三色条,取值跟随 theme store 的当前预设
    const activeId = useThemeStore.getState().colorPreset;
    const active = COLOR_PRESETS.find((preset) => preset.id === activeId)!;
    const current = document.querySelector(".appearance-current-card") as HTMLElement;
    expect(current.querySelector<HTMLElement>('[data-swatch="surface"]')?.style.backgroundColor).toBe(hexToRgb(active.surfaceColor));
    expect(current.querySelector<HTMLElement>('[data-swatch="card"]')?.style.backgroundColor).toBe(hexToRgb(active.cardColor));
    expect(current.querySelector<HTMLElement>('[data-swatch="primary"]')?.style.backgroundColor).toBe(hexToRgb(active.color));
  });

  it("外观页节标题对齐为 font-semibold tracking-tight", () => {
    render(<AppearanceSettingsTab />);
    for (const name of [/皮肤调色方案/, /皮肤视觉特效与网格氛围/]) {
      const heading = screen.getByRole("heading", { name });
      expect(heading.className).toContain("font-semibold");
      expect(heading.className).toContain("tracking-tight");
      expect(heading.className).not.toContain("font-bold");
    }
  });
});

describe("OverviewPanel 阶段卡去噪与主 CTA", () => {
  it("主 CTA 为 primary,阶段卡移除赛博装饰字、脉冲、发光底座与上浮胶囊", () => {
    const source = read("./panels/overview/index.tsx");
    expect(source).toMatch(/<Button\s+variant="primary"\s+onClick=\{props\.onPrimary\}/);
    expect(source).not.toContain("STAGE //");
    expect(source).not.toContain("animate-pulse");
    expect(source).not.toContain("cinematic-stage-capsule");
    expect(source).not.toContain("cinematic-lens-tile");
    expect(source).not.toContain("backdrop-blur-xl");
    expect(source).toContain("<IconTile");
    expect(source).toContain('size="sm"');
    expect(source).toContain("rounded-xl border border-border bg-card p-4 transition-colors duration-150 hover:border-primary/45");
    expect(source).toContain("font-mono tabular-nums text-[11px] text-muted-foreground/70");
    // 概览单栏元数据冻结裁定不动
    expect(source).toContain('className="space-y-4"');
    expect(rulesMatching((rule) => rule.selector.startsWith(".cinematic-stage-capsule"))).toHaveLength(0);
  });
});
