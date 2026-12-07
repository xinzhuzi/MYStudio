// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "postcss";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { useThemeStore } from "@/stores/app/theme-store";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "./alert-dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./dropdown-menu";

vi.mock("@/components/Layout", () => ({ Layout: () => <div /> }));
vi.mock("@/components/InteractionEffects", () => ({ InteractionEffects: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/UpdateDialog", () => ({ UpdateDialog: () => null }));
vi.mock("@/components/PersistenceFailureBanner", () => ({ PersistenceFailureBanner: () => null }));
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));
vi.mock("@/lib/storage/storage-migration", () => ({ migrateToProjectStorage: vi.fn(), recoverFromLegacy: vi.fn() }));
vi.mock("@/lib/studio/workflow-smoke-bridge", () => ({ installWorkflowSmokeBridge: vi.fn() }));
vi.mock("@/lib/diagnostics/logger", () => ({ startSpan: () => ({ end: vi.fn() }) }));
vi.mock("@/components/panels/settings/comfy-engine/comfy-engine-update-reminder", () => ({ remindComfyEngineUpdateOnce: vi.fn() }));

afterEach(cleanup);
const source = (name: string) => readFileSync(resolve("frontend/components/ui", `${name}.tsx`), "utf8");

describe("overlay tier contract", () => {
  it.each(["dropdown-menu", "context-menu"])("%s uses an opaque surface and readable highlighted items", (name) => {
    const text = source(name);
    expect(text).not.toContain("focus:opacity-65");
    expect(text).toContain("bg-[hsl(var(--popover))]");
    expect(text).toContain("data-[highlighted]:bg-[hsl(var(--accent))]");
    expect(text).toContain("data-[highlighted]:text-accent-foreground");
    expect(text).toContain("data-[highlighted]:opacity-100");
  });

  it.each([
    ["dialog", 250], ["sheet", 250], ["drawer", 250],
    ["popover", 300], ["select", 300], ["dropdown-menu", 300],
    ["context-menu", 300], ["hover-card", 300], ["color-picker", 300],
    ["alert-dialog", 350], ["tooltip", 400],
  ])("%s uses tier %i without legacy layers", (name, tier) => {
    const text = source(String(name));
    expect(text).toContain(`z-[${tier}]`);
    expect(text).not.toMatch(/\bz-50\b|z-\[200\]/);
  });

  it("keeps a confirmation interactive above a dialog", async () => {
    render(<Dialog open><DialogContent><DialogTitle>项目</DialogTitle><DialogDescription>项目详情</DialogDescription>
      <AlertDialog defaultOpen><AlertDialogContent><AlertDialogTitle>移除片段</AlertDialogTitle>
        <AlertDialogDescription>移除当前片段。</AlertDialogDescription><AlertDialogCancel>保留片段</AlertDialogCancel>
      </AlertDialogContent></AlertDialog>
    </DialogContent></Dialog>);
    expect(screen.getByRole("alertdialog").className).toContain("z-[350]");
    fireEvent.click(screen.getByRole("button", { name: "保留片段" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.getByRole("dialog").className).toContain("z-[250]");
  });

  it("portals the tooltip outside its clipped host", async () => {
    const { container } = render(<div style={{ overflow: "hidden" }}><TooltipProvider><Tooltip open>
      <TooltipTrigger>尺寸</TooltipTrigger><TooltipContent>原始尺寸</TooltipContent>
    </Tooltip></TooltipProvider></div>);
    const tooltip = await screen.findByRole("tooltip");
    expect(container.contains(tooltip)).toBe(false);
    expect(document.querySelector('[data-radix-popper-content-wrapper] [data-side]')?.className).toContain("z-[400]");
  });

  it("renders keyboard focus with full opacity in a menu", async () => {
    render(<DropdownMenu open><DropdownMenuTrigger>菜单</DropdownMenuTrigger><DropdownMenuContent>
      <DropdownMenuItem>打开项目</DropdownMenuItem>
    </DropdownMenuContent></DropdownMenu>);
    const item = await screen.findByRole("menuitem");
    item.focus();
    expect(item.className).toContain("focus:opacity-100");
    expect(item.closest('[role="menu"]')?.className).toContain("z-[300]");
  });
});

describe("atmosphere theme contract", () => {
  it("updates all three root classes immediately and matches CSS selectors on the same html element", () => {
    useThemeStore.setState({ theme: "dark", enableCyberGrid: true, enableFilmVignette: true, enableScanlines: true });
    render(<App />);
    const css = readFileSync(resolve("frontend/index.css"), "utf8");
    act(() => useThemeStore.setState({ enableCyberGrid: false, enableFilmVignette: false, enableScanlines: false }));
    for (const name of ["cyber-grid", "film-vignette", "scanlines"]) {
      expect(document.documentElement.classList.contains(`${name}-disabled`)).toBe(true);
    }
    const selectors = css.slice(css.indexOf("/* ===== Atmosphere Toggle Overrides")).split("}").flatMap((rule) => rule.slice(0, rule.indexOf("{")).replace(/\/\*[\s\S]*?\*\//g, "").trim().split(","));
    for (const name of ["cyber-grid", "film-vignette", "scanlines"]) {
      const matching = selectors.filter((selector) => selector.includes(`html.${name}-disabled`));
      expect(matching.length).toBeGreaterThan(0);
      for (const selector of matching) {
        const rootSelector = selector.trim().split(" ")[0];
        expect(document.documentElement.matches(rootSelector)).toBe(true);
        expect(selector).not.toMatch(/disabled\s+(?:\.dark|:root)/);
      }
    }
    act(() => useThemeStore.setState({ theme: "light", enableCyberGrid: true, enableFilmVignette: true, enableScanlines: true }));
    for (const name of ["cyber-grid", "film-vignette", "scanlines"]) expect(document.documentElement.classList.contains(`${name}-disabled`)).toBe(false);
    expect(document.documentElement.classList.contains("light")).toBe(true);
  });

  it("restricts transparency to the atmosphere shell and exposes a scrollbar utility", () => {
    const css = readFileSync(resolve("frontend/index.css"), "utf8");
    expect(css).not.toMatch(/\.dark\s+\.bg-background\s*\{/);
    expect(css).toContain(".dark .app-shell-atmosphere-surface");
    expect(css).toMatch(/\.no-scrollbar\s*\{[^}]*scrollbar-width:\s*none;[^}]*-ms-overflow-style:\s*none;/);
    expect(css).toMatch(/\.no-scrollbar::-webkit-scrollbar\s*\{\s*display:\s*none;/);
    expect(readFileSync(resolve("frontend/renderer/index.html"), "utf8")).not.toContain("#17191c");
  });

  it.each(["warmPaper", "sageInk", "mist", "porcelain", "lavender"])("%s extends all light shell surfaces", (preset) => {
    const css = readFileSync(resolve("frontend/index.css"), "utf8");
    const stylesheet = parse(css);
    const preview = document.implementation.createHTMLDocument();
    preview.documentElement.className = `light theme-preset-${preset}`;
    for (const surface of ["studio-shell", "studio-sidebar", "project-chrome", "dashboard-hero", "dashboard-kicker", "dashboard-project-card"]) {
      const element = preview.createElement("div");
      element.className = surface;
      preview.body.append(element);
      const matching: string[] = [];
      stylesheet.walkRules((rule) => {
        if (rule.selector.includes(`theme-preset-${preset}`) && element.matches(rule.selector)) matching.push(rule.toString());
      });
      expect(matching.length, `${preset}: ${surface}`).toBeGreaterThan(0);
      expect(matching.join("\n")).toContain("var(--");
    }
    expect(css).toContain("@media (max-width: 1080px)");
    expect(css).toMatch(/:root:not\(\.dark\) \.dashboard-kicker\s*\{\s*color: hsl\(var\(--foreground\) \/ 0\.72\)/);
  });
});
