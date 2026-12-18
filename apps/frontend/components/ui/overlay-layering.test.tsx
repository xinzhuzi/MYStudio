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
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from "./context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "./dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

vi.mock("@/components/Layout", () => ({ Layout: () => <div /> }));
vi.mock("@/components/InteractionEffects", () => ({ InteractionEffects: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/UpdateDialog", () => ({ UpdateDialog: () => null }));
vi.mock("@/components/PersistenceFailureBanner", () => ({ PersistenceFailureBanner: () => null }));
vi.mock("@/components/ui/sonner", () => ({ Toaster: ({ theme }: { theme: string }) => <div data-testid="toast-host" data-theme={theme} /> }));
vi.mock("@/lib/storage/storage-migration", () => ({ migrateToProjectStorage: vi.fn(), recoverFromLegacy: vi.fn() }));
vi.mock("@/lib/studio/workflow-smoke-bridge", () => ({ installWorkflowSmokeBridge: vi.fn() }));
vi.mock("@/lib/diagnostics/logger", () => ({ startSpan: () => ({ end: vi.fn() }) }));
vi.mock("@/components/panels/settings/comfy-engine/comfy-engine-update-reminder", () => ({ remindComfyEngineUpdateOnce: vi.fn() }));

afterEach(cleanup);
const source = (name: string) => readFileSync(resolve("frontend/components/ui", `${name}.tsx`), "utf8");
const stylesheet = parse(readFileSync(resolve("frontend/index.css"), "utf8"));

describe("overlay tier contract", () => {
  it.each([
    ["dialog", 250], ["sheet", 250], ["drawer", 250],
    ["popover", 300], ["select", 300], ["dropdown-menu", 300],
    ["context-menu", 300], ["hover-card", 300], ["color-picker", 300], ["menubar", 300],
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

  it("returns focus to the dropdown trigger after Escape", async () => {
    render(<DropdownMenu>
      <DropdownMenuTrigger>Draft actions</DropdownMenuTrigger>
      <DropdownMenuContent><DropdownMenuItem>Rename</DropdownMenuItem></DropdownMenuContent>
    </DropdownMenu>);
    const trigger = screen.getByRole("button", { name: "Draft actions" });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const menu = await screen.findByRole("menu");
    fireEvent.keyDown(menu, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("portals the tooltip outside its clipped host", async () => {
    const { container } = render(<div style={{ overflow: "hidden" }}><TooltipProvider><Tooltip open>
      <TooltipTrigger>尺寸</TooltipTrigger><TooltipContent>原始尺寸</TooltipContent>
    </Tooltip></TooltipProvider></div>);
    const tooltip = await screen.findByRole("tooltip");
    expect(container.contains(tooltip)).toBe(false);
    expect(document.querySelector('[data-radix-popper-content-wrapper] [data-side]')?.className).toContain("z-[400]");
  });

  it("renders popovers with the opaque popover token", async () => {
    render(<Popover defaultOpen><PopoverTrigger>Open</PopoverTrigger><PopoverContent>Options</PopoverContent></Popover>);
    const content = await screen.findByRole("dialog");
    expect(content.classList.contains("bg-[hsl(var(--popover))]")).toBe(true);
    expect(content.classList.contains("bg-popover")).toBe(false);
  });

  it("enforces adaptive light/dark scrims, opaque popover surfaces, and concentric menu radii (WP2)", () => {
    for (const overlayName of ["dialog", "alert-dialog", "sheet", "drawer"] as const) {
      const text = source(overlayName);
      expect(text, `${overlayName} should not hardcode bg-black/80 or bg-black/90`).not.toMatch(/bg-black\/(?:80|90)\b/);
      expect(text, `${overlayName} should use backdrop-blur-[2px] scrim`).toContain("backdrop-blur-[2px]");
      expect(text, `${overlayName} should use opaque --popover surface`).toContain("bg-[hsl(var(--popover))]");
      expect(text, `${overlayName} should use text-popover-foreground`).toContain("text-popover-foreground");
    }

    for (const surfaceName of ["command", "tooltip", "menubar", "navigation-menu"] as const) {
      const text = source(surfaceName);
      expect(text, `${surfaceName} should use explicit --popover surface`).toContain("bg-[hsl(var(--popover))]");
      expect(text, `${surfaceName} should not use bare bg-popover`).not.toMatch(/\bbg-popover\b/);
    }

    for (const menuName of ["dropdown-menu", "context-menu", "select"] as const) {
      const text = source(menuName);
      expect(text, `${menuName} should use rounded-lg container`).toContain("rounded-lg");
      expect(text, `${menuName} should use concentric rounded-md item`).toContain("rounded-md");
    }
  });

  it.each([
    { name: "dropdown", Root: DropdownMenu, Trigger: DropdownMenuTrigger, Content: DropdownMenuContent,
      Item: DropdownMenuItem, Sub: DropdownMenuSub, SubTrigger: DropdownMenuSubTrigger, SubContent: DropdownMenuSubContent, Portal: DropdownMenuPortal },
    { name: "context menu", Root: ContextMenu, Trigger: ContextMenuTrigger, Content: ContextMenuContent,
      Item: ContextMenuItem, Sub: ContextMenuSub, SubTrigger: ContextMenuSubTrigger, SubContent: ContextMenuSubContent, Portal: ContextMenuPortal },
  ].flatMap((menu) => (["default", "destructive"] as const).map((variant) => ({ ...menu, variant }))))(
    "uses readable focus and a $variant submenu in the $name", async ({ name, Root, Trigger, Content, Item, Sub, SubTrigger, SubContent, Portal, variant }) => {
    function highlight(element: HTMLElement) {
      const declarations = new Map<string, string>();
      stylesheet.walkRules(/^\.radix-menu-highlight/, (rule) => {
        if (element.matches(rule.selector)) rule.walkDecls((decl) => { declarations.set(decl.prop, decl.value); });
      });
      return declarations;
    }

    render(<Root><Trigger>Menu trigger</Trigger><Content>
      <Item>Open project</Item>
      <Item disabled>Unavailable</Item>
      <Item variant="destructive">Delete project</Item>
      <Item className="text-destructive focus:text-destructive">Delete folder</Item>
      <Sub><SubTrigger variant={variant}>More options</SubTrigger><Portal><SubContent>
        <Item>Delete clip</Item>
      </SubContent></Portal></Sub>
    </Content></Root>);
    const trigger = screen.getByText("Menu trigger");
    if (name === "dropdown") fireEvent.keyDown(trigger, { key: "Enter" });
    else fireEvent.contextMenu(trigger);
    const menu = await screen.findByRole("menu");
    expect(menu.classList.contains("bg-[hsl(var(--popover))]")).toBe(true);
    const regular = screen.getByRole("menuitem", { name: "Open project" });
    const destructive = screen.getByRole("menuitem", { name: "Delete project" });
    const submenu = screen.getByRole("menuitem", { name: "More options" });
    fireEvent.keyDown(document.activeElement ?? menu, { key: "Home" });
    await waitFor(() => expect(document.activeElement).toBe(regular));
    expect(regular.hasAttribute("data-highlighted")).toBe(true);
    const regularStyle = highlight(regular);
    expect(regularStyle.get("background-color")).toBe("color-mix(in srgb, hsl(var(--primary)) 16%, hsl(var(--popover)))");
    expect(regularStyle.get("color")).toBe("hsl(var(--popover-foreground))");
    expect(regularStyle.get("opacity")).toBe("1");
    if (regularStyle.has("outline")) {
      expect(regularStyle.get("outline")).toBe("1.5px solid hsl(var(--ring))");
      expect(regularStyle.get("outline-offset")).toBe("-1.5px");
    }

    const focusVisibleRules: Array<{ selector: string; outline?: string; outlineOffset?: string }> = [];
    stylesheet.walkRules(/^\.radix-menu-highlight.*focus-visible/, (rule) => {
      const entry: { selector: string; outline?: string; outlineOffset?: string } = { selector: rule.selector };
      rule.walkDecls("outline", (decl) => { entry.outline = decl.value; });
      rule.walkDecls("outline-offset", (decl) => { entry.outlineOffset = decl.value; });
      focusVisibleRules.push(entry);
    });
    expect(focusVisibleRules.some((r) => !r.selector.includes("destructive") && r.outline === "1.5px solid hsl(var(--ring))" && r.outlineOffset === "-1.5px")).toBe(true);
    expect(focusVisibleRules.some((r) => r.selector.includes("destructive") && r.outline === "1.5px solid hsl(var(--destructive-foreground))" && r.outlineOffset === "-2px")).toBe(true);

    // Non-focus-visible hover/highlight rule must NOT set outline (only :focus-visible sets keyboard outline)
    let highlightRuleHasOutline = false;
    stylesheet.walkRules(/^\.radix-menu-highlight/, (rule) => {
      if (rule.selector.includes(":focus-visible")) return;
      rule.walkDecls("outline", () => { highlightRuleHasOutline = true; });
    });
    expect(highlightRuleHasOutline).toBe(false);

    fireEvent.keyDown(regular, { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement).toBe(destructive));
    const destructiveStyle = highlight(destructive);
    expect(destructiveStyle.get("background-color")).toBe("hsl(var(--destructive))");
    expect(destructiveStyle.get("color")).toBe("hsl(var(--destructive-foreground))");
    if (destructiveStyle.has("outline")) {
      expect(destructiveStyle.get("outline")).toBe("1.5px solid hsl(var(--destructive-foreground))");
      expect(destructiveStyle.get("outline-offset")).toBe("-2px");
    }
    expect(highlight(screen.getByRole("menuitem", { name: "Unavailable" })).size).toBe(0);

    fireEvent.keyDown(destructive, { key: "ArrowDown" });
    const legacyDelete = screen.getByRole("menuitem", { name: "Delete folder" });
    await waitFor(() => expect(document.activeElement).toBe(legacyDelete));
    const legacyDeleteStyle = highlight(legacyDelete);
    expect(legacyDeleteStyle.get("background-color")).toBe("hsl(var(--destructive))");
    expect(legacyDeleteStyle.get("color")).toBe("hsl(var(--destructive-foreground))");

    fireEvent.keyDown(legacyDelete, { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement).toBe(submenu));
    fireEvent.keyDown(submenu, { key: "ArrowRight" });
    const child = await screen.findByRole("menuitem", { name: "Delete clip" });
    await waitFor(() => expect(document.activeElement).toBe(child));
    expect(submenu.getAttribute("data-state")).toBe("open");
    expect(submenu.hasAttribute("data-highlighted")).toBe(false);
    const submenuStyle = highlight(submenu);
    const expectedSubmenuBg = variant === "destructive"
      ? "hsl(var(--destructive))"
      : "color-mix(in srgb, hsl(var(--primary)) 16%, hsl(var(--popover)))";
    const expectedSubmenuColor = variant === "destructive"
      ? "hsl(var(--destructive-foreground))"
      : "hsl(var(--popover-foreground))";
    expect(submenuStyle.get("background-color")).toBe(expectedSubmenuBg);
    expect(submenuStyle.get("color")).toBe(expectedSubmenuColor);
    expect(submenuStyle.has("outline")).toBe(false);
  });
});

describe("atmosphere theme contract", () => {
  it.each(["light", "dark"] as const)("scopes the film toggle to film effects in %s mode", (theme) => {
    useThemeStore.setState({ theme, enableCyberGrid: true, enableFilmVignette: true, enableScanlines: true });
    render(<App />);
    act(() => useThemeStore.setState({ enableFilmVignette: false }));
    const root = document.documentElement;
    expect(root.classList.contains("film-vignette-disabled")).toBe(true);
    expect(root.classList.contains("cyber-grid-disabled")).toBe(false);
    expect(root.classList.contains("scanlines-disabled")).toBe(false);

    const hidden = new Set<string>();
    stylesheet.walkRules(/^html\.film-vignette-disabled/, (rule) => {
      rule.walkDecls("display", (decl) => {
        if (decl.value !== "none" || !decl.important) return;
        for (const selector of rule.selectors) {
          const [rootSelector, effect] = selector.trim().split(/\s+/);
          if (root.matches(rootSelector)) hidden.add(effect);
        }
      });
    });
    expect(hidden).toEqual(new Set([
      ".studio-shell::after", ".dashboard-cinema-board::before", ".dashboard-cinema-board::after",
      ".dashboard-monitor-vignette", ...(theme === "dark" ? ["#root::before"] : []),
    ]));
    act(() => useThemeStore.setState({ enableFilmVignette: true }));
    expect(root.classList.contains("film-vignette-disabled")).toBe(false);
  });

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

  it("updates the toast theme from the same store as the app shell", () => {
    useThemeStore.setState({ theme: "dark" });
    render(<App />);
    expect(screen.getByTestId("toast-host").getAttribute("data-theme")).toBe("dark");
    act(() => useThemeStore.setState({ theme: "light" }));
    expect(screen.getByTestId("toast-host").getAttribute("data-theme")).toBe("light");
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
    const preview = document.implementation.createHTMLDocument();
    preview.documentElement.className = `light theme-preset-${preset}`;
    for (const surface of ["studio-shell", "studio-sidebar", "dashboard-hero", "dashboard-kicker", "dashboard-project-card"]) {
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
    // 顶栏融为一体(冻结裁定):.project-chrome 不在浮起面之列——浅色预设下恒透明,
    // 不得再被不透明渐变底盖出 y=40 接缝(WP3)。
    const chrome = preview.createElement("div");
    chrome.className = "project-chrome";
    preview.body.append(chrome);
    const chromeRules: string[] = [];
    stylesheet.walkRules((rule) => {
      if (rule.selector.includes(`theme-preset-${preset}`) && chrome.matches(rule.selector)) chromeRules.push(rule.toString());
    });
    expect(chromeRules.length, `${preset}: project-chrome`).toBeGreaterThan(0);
    for (const rule of chromeRules) {
      expect(rule).toContain("background: transparent");
      expect(rule).not.toContain("linear-gradient");
    }
    expect(stylesheet.toString()).toContain("@media (max-width: 1080px)");
    expect(stylesheet.toString()).toMatch(/:root:not\(\.dark\) \.dashboard-kicker\s*\{\s*color: hsl\(var\(--foreground\) \/ 0\.72\)/);
  });
});
