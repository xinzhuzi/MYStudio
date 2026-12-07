// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QuadGridDialog } from "./QuadGridDialog";

afterEach(cleanup);

it("keeps the anchor frame when its image cannot load", () => {
  render(<QuadGridDialog open onOpenChange={vi.fn()} onGenerate={vi.fn()} previewUrl="missing.png" />);
  const anchor = screen.getByRole("img", { name: "锚点图" });
  const frame = anchor.parentElement;

  fireEvent.error(anchor);

  expect(screen.getByRole("img", { name: "锚点图：图片加载失败" }).parentElement).toBe(frame);
});

it("exposes the selected variation and generates with that choice", () => {
  const onGenerate = vi.fn();
  render(<QuadGridDialog open onOpenChange={vi.fn()} onGenerate={onGenerate} />);
  const angle = screen.getByRole("button", { name: /视角变体/, pressed: true });
  const composition = screen.getByRole("button", { name: /构图变体/, pressed: false });

  fireEvent.click(composition);
  expect(angle.getAttribute("aria-pressed")).toBe("false");
  expect(composition.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "生成四宫格" }));
  expect(onGenerate).toHaveBeenCalledWith("composition", false);
});
