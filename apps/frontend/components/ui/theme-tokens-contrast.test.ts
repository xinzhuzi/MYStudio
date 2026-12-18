import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse, type Root } from "postcss";
import { describe, expect, it } from "vitest";
import { COLOR_PRESETS } from "@/stores/app/theme-store";

const cssPath = resolve("frontend/index.css");
const cssText = readFileSync(cssPath, "utf8");
const cssRoot: Root = parse(cssText);

interface HslTuple {
  h: number;
  s: number;
  l: number;
}

function parseHsl(value: string): HslTuple {
  const match = value
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%$/);
  if (!match) {
    throw new Error(`Invalid HSL token value: "${value}"`);
  }
  return {
    h: Number(match[1]),
    s: Number(match[2]),
    l: Number(match[3]),
  };
}

function hslToRgb({ h, s, l }: HslTuple): [number, number, number] {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
  const hPrime = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hPrime % 2) - 1));
  const m = lNorm - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hPrime < 1) {
    [r, g, b] = [c, x, 0];
  } else if (hPrime < 2) {
    [r, g, b] = [x, c, 0];
  } else if (hPrime < 3) {
    [r, g, b] = [0, c, x];
  } else if (hPrime < 4) {
    [r, g, b] = [0, x, c];
  } else if (hPrime < 5) {
    [r, g, b] = [x, 0, c];
  } else {
    [r, g, b] = [c, 0, x];
  }

  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

function hslToHex(value: string): string {
  const rgb = hslToRgb(parseHsl(value));
  return (
    "#" +
    rgb
      .map((channel) => channel.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function relativeLuminanceRgb([r, g, b]: [number, number, number]): number {
  const [rl, gl, bl] = [r, g, b].map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928
      ? srgb / 12.92
      : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
}

function contrastRatioRgb(a: [number, number, number], b: [number, number, number]): number {
  const l1 = relativeLuminanceRgb(a);
  const l2 = relativeLuminanceRgb(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function mixSrgb(
  a: [number, number, number],
  weightA: number,
  b: [number, number, number]
): [number, number, number] {
  const weightB = 1 - weightA;
  return [
    a[0] * weightA + b[0] * weightB,
    a[1] * weightA + b[1] * weightB,
    a[2] * weightA + b[2] * weightB,
  ];
}

function contrastRatio(a: string, b: string): number {
  return contrastRatioRgb(hslToRgb(parseHsl(a)), hslToRgb(parseHsl(b)));
}

/** WP2:从 .radix-menu-highlight 普通高亮规则读出 color-mix 的 primary 权重(配方改了测试跟着算)。 */
function readMenuHighlightPrimaryWeight(): number {
  let weight: number | null = null;
  cssRoot.walkRules(/^\.radix-menu-highlight/, (rule) => {
    if (weight !== null || rule.selector.includes("destructive") || rule.selector.includes(":focus-visible")) return;
    rule.walkDecls("background-color", (decl) => {
      const match = decl.value.match(
        /^color-mix\(in srgb, hsl\(var\(--primary\)\) (\d+(?:\.\d+)?)%, hsl\(var\(--popover\)\)\)$/,
      );
      if (match) weight = Number(match[1]) / 100;
    });
  });
  if (weight === null) {
    throw new Error(
      ".radix-menu-highlight 普通高亮必须写成 color-mix(in srgb, hsl(var(--primary)) N%, hsl(var(--popover)))",
    );
  }
  return weight;
}

const MENU_HIGHLIGHT_PRIMARY_WEIGHT = readMenuHighlightPrimaryWeight();

function collectCustomProperties(selectorMatcher: (selector: string) => boolean): Record<string, string> {
  const props: Record<string, string> = {};
  cssRoot.walkRules((rule) => {
    if (rule.parent?.type === "atrule" && rule.parent.name === "media") return;
    if (!rule.selectors.some((sel) => selectorMatcher(sel.trim()))) return;
    rule.walkDecls((decl) => {
      if (decl.prop.startsWith("--")) {
        props[decl.prop] = decl.value.trim();
      }
    });
  });
  return props;
}

function resolveThemeTokens(scenario: { mode: "light" | "dark"; presetId?: string }): Record<string, string> {
  const lightBase = collectCustomProperties((sel) => sel === ":root");
  if (scenario.mode === "light") {
    if (!scenario.presetId || scenario.presetId === "eyeCare") {
      return lightBase;
    }
    const presetOverrides = collectCustomProperties(
      (sel) => sel === `:root.theme-preset-${scenario.presetId}:not(.dark)`
    );
    return { ...lightBase, ...presetOverrides };
  }

  const darkBase = collectCustomProperties((sel) => sel === ":root.dark" || sel === ".dark");
  if (!scenario.presetId) {
    return { ...lightBase, ...darkBase };
  }
  const darkPresetOverrides = collectCustomProperties(
    (sel) =>
      sel === `:root.theme-preset-${scenario.presetId}.dark` ||
      sel === `.dark.theme-preset-${scenario.presetId}`
  );
  return { ...lightBase, ...darkBase, ...darkPresetOverrides };
}

function walkComponentTsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      walkComponentTsxFiles(full, out);
    } else if (entry.endsWith(".tsx") && !entry.endsWith(".test.tsx")) {
      out.push(full);
    }
  }
  return out;
}

const ALL_SCENARIOS: Array<{ label: string; mode: "light" | "dark"; presetId?: string }> = [
  ...COLOR_PRESETS.map((preset) => ({
    label: `${preset.mode}:${preset.id}`,
    mode: preset.mode,
    presetId: preset.id,
  })),
  { label: "dark:fallback", mode: "dark" },
];

describe("theme tokens & visual foundation contract (WP1)", () => {
  it.each(ALL_SCENARIOS)(
    "satisfies WCAG AA contrast (>= 4.5:1) across all semantic and functional pairs for $label",
    ({ mode, presetId }) => {
      const tokens = resolveThemeTokens({ mode, presetId });

      const pairs: Array<[string, string, string]> = [
        ["foreground / background", tokens["--foreground"], tokens["--background"]],
        ["foreground / card", tokens["--foreground"], tokens["--card"]],
        ["muted-foreground / background", tokens["--muted-foreground"], tokens["--background"]],
        ["muted-foreground / muted", tokens["--muted-foreground"], tokens["--muted"]],
        ["primary-foreground / primary", tokens["--primary-foreground"], tokens["--primary"]],
        ["primary / card", tokens["--primary"], tokens["--card"]],
        ["primary / popover", tokens["--primary"], tokens["--popover"]],
        ["accent-foreground / accent", tokens["--accent-foreground"], tokens["--accent"]],
      ];

      // Functional colors must pass AA against both their own foreground and worst-case theme surface
      const worstFunctionalSurface = mode === "light" ? tokens["--background"] : tokens["--popover"];
      for (const fnToken of ["success", "warning", "info", "destructive"] as const) {
        pairs.push(
          [`${fnToken} / worst-surface`, tokens[`--${fnToken}`], worstFunctionalSurface],
          [`${fnToken}-foreground / ${fnToken}`, tokens[`--${fnToken}-foreground`], tokens[`--${fnToken}`]]
        );
      }

      for (const [name, fg, bg] of pairs) {
        expect(fg, `${name} foreground token should exist`).toBeTruthy();
        expect(bg, `${name} background token should exist`).toBeTruthy();
        const ratio = contrastRatio(fg, bg);
        expect(ratio, `${name} contrast (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
      }

      // WP2: .radix-menu-highlight (color-mix primary N% on popover, N read from the CSS rule) vs
      // popover-foreground >= 8.0:1, and keyboard focus-visible outline (--ring on --popover)
      // >= 4.5:1 across all 14 themes.
      const mixedMenuBg = mixSrgb(
        hslToRgb(parseHsl(tokens["--primary"])),
        MENU_HIGHLIGHT_PRIMARY_WEIGHT,
        hslToRgb(parseHsl(tokens["--popover"]))
      );
      const popoverFg = hslToRgb(parseHsl(tokens["--popover-foreground"]));
      expect(
        contrastRatioRgb(popoverFg, mixedMenuBg),
        `menu highlight popover-foreground / color-mix(primary ${MENU_HIGHLIGHT_PRIMARY_WEIGHT * 100}%, popover)`
      ).toBeGreaterThanOrEqual(8.0);
      expect(
        contrastRatio(tokens["--ring"], tokens["--popover"]),
        `menu focus-visible ring / popover`
      ).toBeGreaterThanOrEqual(4.5);
    }
  );

  it.each(COLOR_PRESETS.filter((preset) => preset.mode === "light"))(
    "enforces strict floating-paper lightness ladder (bg < panel < card < panel-elevated < popover) for light preset $id",
    (preset) => {
      const tokens = resolveThemeTokens({ mode: "light", presetId: preset.id });
      const lBg = parseHsl(tokens["--background"]).l;
      const lPanel = parseHsl(tokens["--panel"]).l;
      const lCard = parseHsl(tokens["--card"]).l;
      const lElevated = parseHsl(tokens["--panel-elevated"]).l;
      const lPopover = parseHsl(tokens["--popover"]).l;

      expect(lBg, `${preset.id}: bg < panel`).toBeLessThan(lPanel);
      expect(lPanel, `${preset.id}: panel < card`).toBeLessThan(lCard);
      expect(lCard, `${preset.id}: card < panel-elevated`).toBeLessThan(lElevated);
      expect(lElevated, `${preset.id}: panel-elevated < popover`).toBeLessThan(lPopover);
    }
  );

  it.each(COLOR_PRESETS)(
    "keeps COLOR_PRESETS hex swatches synchronized with CSS HSL tokens for $id",
    (preset) => {
      const tokens = resolveThemeTokens({ mode: preset.mode, presetId: preset.id });

      expect(preset.surfaceColor.toUpperCase()).toBe(hslToHex(tokens["--background"]));
      expect(preset.cardColor.toUpperCase()).toBe(hslToHex(tokens["--card"]));
      expect(preset.color.toUpperCase()).toBe(hslToHex(tokens["--primary"]));
      expect(preset.accentColor.toUpperCase()).toBe(hslToHex(tokens["--accent"]));
    }
  );

  it("defines --seal in :root, .dark, and @theme while keeping --paid frozen", () => {
    const lightTokens = resolveThemeTokens({ mode: "light" });
    const darkTokens = resolveThemeTokens({ mode: "dark" });

    expect(lightTokens["--seal"]).toBe("4 66% 42%");
    expect(darkTokens["--seal"]).toBe("4 68% 54%");
    expect(lightTokens["--paid"]).toBe("32 90% 34%");
    expect(darkTokens["--paid"]).toBe("42 92% 60%");

    let hasThemeSeal = false;
    cssRoot.walkAtRules("theme", (atRule) => {
      atRule.walkDecls("--color-seal", (decl) => {
        if (decl.value.trim() === "hsl(var(--seal))") {
          hasThemeSeal = true;
        }
      });
    });
    expect(hasThemeSeal).toBe(true);
  });

  it("enforces decoupled dark materials, typography/motion discipline, and reduced-transparency fallback", () => {
    const forbiddenDarkSurface = /^\.dark\s+\.bg-(panel|panel-elevated|card|popover|secondary|muted)$/;
    let hasForbiddenDarkSurface = false;
    let hasDarkBorderOverride = false;
    let hasYarl = false;
    let hasGlobalTranslateZ = false;
    let hasGlobalActiveBrightness = false;
    let hasGlobalHeadingSerif = false;
    let hasRouteBlur = false;
    let hasReducedTransparency = false;

    cssRoot.walkRules((rule) => {
      for (const rawSel of rule.selectors) {
        const sel = rawSel.trim();
        if (forbiddenDarkSurface.test(sel)) {
          hasForbiddenDarkSurface = true;
        }
        if (sel.includes(".yarl__")) {
          hasYarl = true;
        }
        if (sel === ".dark") {
          rule.walkDecls("--color-border", (decl) => {
            if (decl.value.includes("hsla(0 0% 100% / 0.06)")) {
              hasDarkBorderOverride = true;
            }
          });
        }
        if (sel === "button:not(:disabled)") {
          rule.walkDecls("transform", (decl) => {
            if (decl.value.includes("translateZ(0)")) {
              hasGlobalTranslateZ = true;
            }
          });
        }
        if (sel === "button:not(:disabled):active") {
          rule.walkDecls("filter", (decl) => {
            if (decl.value.includes("brightness(1.08)")) {
              hasGlobalActiveBrightness = true;
            }
          });
        }
        if (/^h[1-6]$/.test(sel)) {
          rule.walkDecls("font-family", (decl) => {
            if (decl.value.includes("--font-serif")) {
              hasGlobalHeadingSerif = true;
            }
          });
        }
      }
    });

    cssRoot.walkAtRules("keyframes", (atRule) => {
      if (atRule.params.trim() === "studio-route-enter") {
        atRule.walkDecls("filter", (decl) => {
          if (decl.value.includes("blur(")) {
            hasRouteBlur = true;
          }
        });
      }
    });

    cssRoot.walkAtRules("media", (atRule) => {
      if (atRule.params.includes("prefers-reduced-transparency")) {
        hasReducedTransparency = true;
      }
    });

    expect(hasForbiddenDarkSurface).toBe(false);
    expect(hasDarkBorderOverride).toBe(false);
    expect(hasYarl).toBe(false);
    expect(hasGlobalTranslateZ).toBe(false);
    expect(hasGlobalActiveBrightness).toBe(false);
    expect(hasGlobalHeadingSerif).toBe(false);
    expect(hasRouteBlur).toBe(false);
    expect(hasReducedTransparency).toBe(true);
  });

  it("has zero undefined panel-accent class or double-colon focus-visible typos in non-test component TSX files", () => {
    const componentsDir = resolve("frontend/components");
    const files = walkComponentTsxFiles(componentsDir);
    expect(files.length).toBeGreaterThan(0);

    const undefinedPanelAccentToken = ["bg", "panel", "accent"].join("-");
    const typoFocusVisiblePrefix = ["focus-visible", ""].join("::");
    const panelAccentHits: string[] = [];
    const doubleColonHits: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      if (content.includes(undefinedPanelAccentToken)) {
        panelAccentHits.push(file);
      }
      if (content.includes(typoFocusVisiblePrefix)) {
        doubleColonHits.push(file);
      }
    }

    expect(panelAccentHits).toEqual([]);
    expect(doubleColonHits).toEqual([]);
  });
});
