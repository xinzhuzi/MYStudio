// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StylePicker } from "./index";

afterEach(cleanup);

it("restores a focused style preview after the pointer leaves another option", () => {
  render(<StylePicker value="" onChange={vi.fn()} popover={false} />);

  const focused = screen.getByRole("button", { name: "3D玄幻" });
  const hovered = screen.getByRole("button", { name: "3D美式" });
  fireEvent.focus(focused);
  expect(screen.getByRole("img", { name: "3D玄幻" })).toBeTruthy();
  fireEvent.mouseEnter(hovered);
  expect(screen.getByRole("img", { name: "3D美式" })).toBeTruthy();
  fireEvent.mouseLeave(hovered);
  expect(screen.getByRole("img", { name: "3D玄幻" })).toBeTruthy();
});

it("shows a failed thumbnail without changing the style option's accessible name", () => {
  render(<StylePicker value="" onChange={vi.fn()} popover={false} />);

  const option = screen.getByRole("button", { name: "3D玄幻" });
  const thumbnail = within(option).getByAltText("");
  expect(thumbnail.getAttribute("src")).not.toMatch(/^file:/);
  fireEvent.error(thumbnail);
  expect(screen.getByRole("button", { name: "3D玄幻" })).toBe(option);
  expect(within(option).getByText("图片加载失败")).toBeTruthy();
});
