// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { parse } from "postcss";
import { describe, expect, it } from "vitest";
import { COLOR_PRESETS, useThemeStore } from "./stores/app/theme-store";

const indexHtml = readFileSync(resolve("frontend/renderer/index.html"), "utf8");
const themeCss = readFileSync(resolve("frontend/index.css"), "utf8");

function declarations(css: string, selector: string, property: string) {
  const values: string[] = [];
  parse(css).walkRules((rule) => {
    if (rule.selectors.includes(selector)) {
      rule.walkDecls(property, (declaration) => { values.push(declaration.value); });
    }
  });
  return values;
}

describe("renderer startup shell", () => {
  it("provides a theme-specific startup surface before bundled CSS defines the tokens", () => {
    const shell = new DOMParser().parseFromString(indexHtml, "text/html");
    const startupCss = shell.querySelector("style")!.textContent!;
    for (const selector of [":root", ":root.dark"]) {
      expect(declarations(startupCss, selector, "--startup-background"))
        .toContain(declarations(themeCss, selector, "--background")[0]);
    }
    for (const selector of ["html", "body", "#root"]) {
      expect(declarations(startupCss, selector, "background-color"))
        .toContain("hsl(var(--background, var(--startup-background)))");
    }
    expect(shell.body.style.background).toBe("");
    expect(shell.getElementById("root")!.style.background).toBe("");
  });

  it.each([
    [JSON.stringify({ state: { theme: "light", colorPreset: "warmPaper" } }), "light", "warmPaper"],
    [null, "dark", "cinema"],
    ["{", "dark", "cinema"],
  ])("sets the stored or fallback theme before the renderer module executes", (raw, mode, preset) => {
    const shell = new DOMParser().parseFromString(indexHtml, "text/html");
    const bootstrap = shell.head.querySelector("script:not([src])")!;
    runInNewContext(bootstrap.textContent!, {
      document: shell,
      localStorage: { getItem: (key: string) => key === "mystudio-theme" ? raw : null },
    });
    expect(Array.from(shell.documentElement.classList)).toEqual([mode, `theme-preset-${preset}`]);
  });

  it.each([
    ...COLOR_PRESETS.map(({ mode, id }) => ({
      label: id, raw: JSON.stringify({ state: { theme: mode, colorPreset: id } }), mode, preset: id,
    })),
    { label: "cross-mode", raw: JSON.stringify({ state: { theme: "light", colorPreset: "ink" } }), mode: "light", preset: "eyeCare" },
    { label: "whitespace", raw: JSON.stringify({ state: { theme: "light", colorPreset: "warm Paper" } }), mode: "light", preset: "eyeCare" },
    { label: "unknown mode", raw: JSON.stringify({ state: { theme: "old", colorPreset: "ink" } }), mode: "dark", preset: "cinema" },
    { label: "unsupported version", raw: JSON.stringify({ version: 99, state: { theme: "light", colorPreset: "mist" } }), mode: "dark", preset: "cinema" },
    { label: "unknown preset", raw: JSON.stringify({ state: { theme: "dark", colorPreset: "old" } }), mode: "dark", preset: "cinema" },
    { label: "legacy key", raw: null, legacy: JSON.stringify({ state: { theme: "light", colorPreset: "mist" } }), mode: "light", preset: "mist" },
    { label: "broken JSON", raw: "{", mode: "dark", preset: "cinema" },
  ])("uses the same first-paint and hydrated theme for $label", async ({ raw, legacy, mode, preset }) => {
    const primaryKey = "mystudio-theme";
    const legacyKey = ["mo", "yin"].join("") + "-theme";
    useThemeStore.setState(useThemeStore.getInitialState(), true);
    localStorage.removeItem(primaryKey);
    localStorage.removeItem(legacyKey);
    if (raw !== null) localStorage.setItem(primaryKey, raw);
    if (legacy) localStorage.setItem(legacyKey, legacy);
    try {
      const shell = new DOMParser().parseFromString(indexHtml, "text/html");
      const bootstrap = shell.head.querySelector("script:not([src])")!;
      runInNewContext(bootstrap.textContent!, { document: shell, localStorage });
      await useThemeStore.persist.rehydrate();
      const { theme, colorPreset } = useThemeStore.getState();
      expect(Array.from(shell.documentElement.classList)).toEqual([mode, `theme-preset-${preset}`]);
      expect([theme, colorPreset]).toEqual([mode, preset]);
    } finally {
      useThemeStore.setState(useThemeStore.getInitialState(), true);
      localStorage.removeItem(primaryKey);
      localStorage.removeItem(legacyKey);
    }
  });
});
