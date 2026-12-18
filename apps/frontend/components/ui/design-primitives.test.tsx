// @vitest-environment jsdom
// design 原语测试(apple-hig-design-overhaul child2):StatusPill/IconTile/PanelHeader
// 与 Card glass / Alert warning 变体(design-spec.md 的代码级锚点)。
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { Music2, TriangleAlert } from "lucide-react";
import { StatusPill } from "./status-pill";
import { IconTile } from "./icon-tile";
import { PanelHeader } from "./panel-header";
import { Card } from "./card";
import { Alert } from "./alert";
import { Button, buttonVariants } from "./button";
import { DialogHeader } from "./dialog";
import { Input } from "./input";
import { Textarea } from "./textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";
import { Toaster } from "./sonner";
import type { ComponentProps } from "react";
import type { Toaster as Sonner } from "sonner";

vi.mock("sonner", () => ({ Toaster: (props: ComponentProps<typeof Sonner>) => <div data-testid="toast-host" data-theme={props.theme} style={props.toastOptions?.style} className={props.toastOptions?.classNames?.toast} /> }));

afterEach(cleanup);

describe("theme-aware feedback and inputs", () => {
  it("passes the selected theme to Sonner and keeps toast controls outside drag regions", () => {
    const { rerender } = render(<Toaster theme="dark" />);
    const host = screen.getByTestId("toast-host");
    expect(host.getAttribute("data-theme")).toBe("dark");
    rerender(<Toaster theme="light" />);
    expect(host.getAttribute("data-theme")).toBe("light");
    expect((host.style as CSSStyleDeclaration & { WebkitAppRegion: string }).WebkitAppRegion).toBe("no-drag");
    expect(host.className).toContain("bg-[hsl(var(--popover))]");
  });

  it("uses neutral input surfaces and preserves focus when revealing a password", () => {
    const toggle = vi.fn();
    const { container } = render(<><Input type="password" defaultValue="secret" onShowPasswordChange={toggle} /><Textarea /></>);
    const input = container.querySelector("input")!;
    for (const control of [input, container.querySelector("textarea")!]) {
      expect(control.className).toContain("bg-background/85");
      expect(control.className).not.toContain("bg-accent/50");
    }
    input.focus();
    const button = screen.getByRole("button", { name: "Show password" });
    expect(fireEvent.mouseDown(button)).toBe(false);
    fireEvent.click(button);
    expect(document.activeElement).toBe(input);
    expect(toggle).toHaveBeenCalledWith(true);
  });
  it("aligns default h-8 height ladder, size variants, and single-layer focus rings across Button, Input, Textarea, and SelectTrigger", () => {
    const { container } = render(
      <>
        <Button>默认按钮</Button>
        <Button size="sm">紧凑按钮</Button>
        <Button size="lg">大按钮</Button>
        <Button size="icon" aria-label="图标">x</Button>
        <Button size="icon-sm" aria-label="小图标">x</Button>
        <Input aria-label="默认输入" />
        <Input aria-label="紧凑输入" inputSize="sm" />
        <Input aria-label="大输入" inputSize="lg" />
        <Textarea aria-label="多行输入" />
        <Select defaultValue="a">
          <SelectTrigger aria-label="默认下拉"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="a">选项A</SelectItem></SelectContent>
        </Select>
        <Select defaultValue="a">
          <SelectTrigger aria-label="紧凑下拉" size="sm"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="a">选项A</SelectItem></SelectContent>
        </Select>
        <Select defaultValue="a">
          <SelectTrigger aria-label="大下拉" size="lg"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="a">选项A</SelectItem></SelectContent>
        </Select>
      </>,
    );

    const defaultBtn = screen.getByRole("button", { name: "默认按钮" });
    const smBtn = screen.getByRole("button", { name: "紧凑按钮" });
    const lgBtn = screen.getByRole("button", { name: "大按钮" });
    const iconBtn = screen.getByRole("button", { name: "图标" });
    const iconSmBtn = screen.getByRole("button", { name: "小图标" });
    expect(defaultBtn.className).toContain("h-8");
    expect(defaultBtn.className).toContain("rounded-lg");
    expect(defaultBtn.className).toContain("focus-visible:outline-hidden");
    expect(defaultBtn.className).toContain("focus-visible:ring-ring/50");
    expect(defaultBtn.className).toContain("focus-visible:ring-offset-0");
    expect(smBtn.className).toContain("h-7");
    expect(smBtn.className).toContain("rounded-md");
    expect(lgBtn.className).toContain("h-10");
    expect(lgBtn.className).toContain("rounded-xl");
    expect(iconBtn.className).toContain("h-8");
    expect(iconBtn.className).toContain("w-8");
    expect(iconSmBtn.className).toContain("h-7");
    expect(iconSmBtn.className).toContain("w-7");

    const defaultInput = screen.getByLabelText("默认输入");
    const smInput = screen.getByLabelText("紧凑输入");
    const lgInput = screen.getByLabelText("大输入");
    expect(defaultInput.className).toContain("h-8");
    expect(defaultInput.className).toContain("rounded-lg");
    expect(defaultInput.className).toContain("focus-visible:outline-hidden");
    expect(defaultInput.className).toContain("focus-visible:border-primary/60");
    expect(smInput.className).toContain("h-7");
    expect(smInput.className).toContain("rounded-md");
    expect(lgInput.className).toContain("h-10");
    expect(lgInput.className).toContain("rounded-xl");

    const textarea = screen.getByLabelText("多行输入");
    expect(textarea.className).toContain("rounded-lg");
    expect(textarea.className).toContain("focus-visible:outline-hidden");
    expect(textarea.className).toContain("focus-visible:border-primary/60");

    const defaultSelect = container.querySelector('[aria-label="默认下拉"]')!;
    const smSelect = container.querySelector('[aria-label="紧凑下拉"]')!;
    const lgSelect = container.querySelector('[aria-label="大下拉"]')!;
    expect(defaultSelect.className).toContain("h-8");
    expect(defaultSelect.className).toContain("rounded-lg");
    expect(defaultSelect.className).toContain("focus-visible:outline-hidden");
    expect(defaultSelect.className).toContain("focus-visible:ring-2");
    expect(defaultSelect.className).toContain("focus-visible:ring-ring/50");
    expect(smSelect.className).toContain("h-7");
    expect(smSelect.className).toContain("rounded-md");
    expect(lgSelect.className).toContain("h-10");
    expect(lgSelect.className).toContain("rounded-xl");
  });
});

describe("Button paid 变体(付费云端生成 CTA,design-spec §4 裁定 2026-08-25)", () => {
  it("paid=专属金 token 淡描边(跨主题恒定),且非实心", () => {
    const { container } = render(<Button variant="paid">生成</Button>);
    const btn = container.querySelector("button");
    expect(btn?.className).toContain("border-paid/30");
    expect(btn?.className).toContain("bg-paid/10");
    expect(btn?.className).toContain("text-paid/80");
    expect(btn?.className).toContain("hover:bg-paid/18");
    expect(btn?.className).not.toContain("bg-paid ");
    expect(btn?.className).not.toContain("bg-primary");
  });

  it("buttonVariants 暴露 paid 供 AlertDialogAction 等非 Button 载体复用", () => {
    expect(buttonVariants({ variant: "paid" })).toContain("border-paid/30");
  });
});

describe("DialogHeader 关闭钮避让(anti-slop #5:标题不得压在右上角 × 上)", () => {
  function walkComponentTsx(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walkComponentTsx(full, out);
      else if (entry.endsWith(".tsx") && !entry.endsWith(".test.tsx")) out.push(full);
    }
    return out;
  }

  it("DialogHeader 默认串带 pr-12,让出 DialogContent 右上角 h-7 w-7 的关闭钮", () => {
    const { container } = render(<DialogHeader><span>标题</span></DialogHeader>);
    expect(container.firstElementChild?.className).toContain("pr-12");
  });

  it("调用点自带 p-/px-/pr- 简写时必须在串尾补 pr-12(后写的简写会吃掉默认 pr-12)", () => {
    // tailwind-merge:同一串里后写的 p-* / px-* / pr-* 会覆盖先写的 pr-12;py/pl/pt/pb 与带变体前缀的不冲突
    const offenders: string[] = [];
    for (const file of walkComponentTsx(resolve("frontend/components"))) {
      const content = readFileSync(file, "utf8");
      for (const tag of content.matchAll(/<DialogHeader\b([\s\S]*?)>/g)) {
        const className = /className="([^"]*)"/.exec(tag[1])?.[1];
        if (!className) continue;
        const shorthands = [...className.matchAll(/(?<![\w-:])(?:p|px|pr)-(?:\[[^\]]+\]|[\d.]+)/g)];
        if (shorthands.length === 0) continue;
        const lastShorthandAt = shorthands[shorthands.length - 1].index ?? -1;
        if (className.lastIndexOf("pr-12") < lastShorthandAt) {
          offenders.push(`${file.slice(file.indexOf("frontend/"))} → "${className}"`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("StatusPill(状态胶囊四态)", () => {
  it("ready:success 着色+呼吸点+默认文案", () => {
    const { container } = render(<StatusPill state="ready" />);
    const pill = container.querySelector("span");
    expect(pill?.className).toContain("border-success/25");
    expect(pill?.innerHTML).toContain("motion-safe:animate-ping");
    expect(pill?.textContent).toContain("就绪");
  });

  it("missing:destructive 着色;checking:spinner+弱化;unknown:纯弱化", () => {
    const { container: c1 } = render(<StatusPill state="missing" />);
    expect(c1.querySelector("span")?.className).toContain("border-destructive/65");
    const { container: c2 } = render(<StatusPill state="checking" />);
    expect(c2.querySelector("svg")).toBeTruthy();
    const { container: c3 } = render(<StatusPill state="unknown" />);
    expect(c3.querySelector("span")?.className).toContain("text-muted-foreground");
  });

  it("label 覆盖默认文案(母版迁移场景)", () => {
    render(<StatusPill state="ready" label="引擎就绪" />);
    expect(screen.getByText("引擎就绪")).toBeTruthy();
  });
});

describe("IconTile(着色图标瓦)", () => {
  it("md=页头瓦尺寸,primary 着色,图标可访问性隐藏", () => {
    const { container } = render(<IconTile icon={Music2} />);
    const tile = container.querySelector("div");
    expect(tile?.className).toContain("h-11");
    expect(tile?.className).toContain("bg-primary/10");
    expect(tile?.querySelector("svg[aria-hidden]")).toBeTruthy();
  });

  it("sm+warning=警示圆徽尺寸与着色", () => {
    const { container } = render(<IconTile icon={TriangleAlert} size="sm" tone="warning" />);
    const tile = container.querySelector("div");
    expect(tile?.className).toContain("h-9");
    expect(tile?.className).toContain("bg-warning/10");
  });
});

describe("PanelHeader(面板页头)", () => {
  it("overline+大标题+徽位结构", () => {
    render(
      <PanelHeader
        icon={Music2}
        overline="MiniMax-Music3 · bf16 本地引擎"
        title="为《道劫》生成音乐"
        badge={<StatusPill state="ready" label="引擎就绪" />}
      />,
    );
    expect(screen.getByText("MiniMax-Music3 · bf16 本地引擎")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "为《道劫》生成音乐" })).toBeTruthy();
    expect(screen.getByText("引擎就绪")).toBeTruthy();
  });
});

describe("Card glass 变体(增量,默认行为不变)", () => {
  it("默认 solid:不出现玻璃类", () => {
    const { container } = render(<Card>内容</Card>);
    expect(container.querySelector("div")?.className).not.toContain("tts-glass-card");
  });

  it("glass:玻璃材质类齐备", () => {
    const { container } = render(<Card variant="glass">内容</Card>);
    const cls = container.querySelector("div")?.className ?? "";
    expect(cls).toContain("tts-glass-card");
    expect(cls).toContain("bg-card/50");
    expect(cls).toContain("backdrop-blur-xl");
  });
});

describe("Alert warning 变体", () => {
  it("warning 材质类齐备", () => {
    const { container } = render(<Alert variant="warning">引擎未就绪</Alert>);
    const cls = container.querySelector("div")?.className ?? "";
    expect(cls).toContain("border-warning/25");
    expect(cls).toContain("bg-warning/[0.06]");
    expect(cls).toContain("backdrop-blur-xl");
  });
});
