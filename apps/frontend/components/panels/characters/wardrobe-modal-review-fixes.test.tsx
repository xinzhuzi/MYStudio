// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Character } from "@/stores/library/character-library-store";
import { WardrobeModal } from "./wardrobe-modal";

const generateVariationImage = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/wardrobe-image-generation", () => ({ generateVariationImage }));
vi.mock("@/lib/ai/ai-manager", () => ({
  aiManager: { featureConfig: () => ({}) },
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const character: Character = {
  id: "character",
  name: "云昭",
  description: "",
  visualTraits: "",
  thumbnailUrl: "https://example.test/base.png",
  views: [],
  variations: [{ id: "outfit", name: "长袍", visualPrompt: "robe" }],
  createdAt: 1,
  updatedAt: 1,
};

it("ignores the prior session's result while the same variation generates after reopening", async () => {
  const settle: ((url: string) => void)[] = [];
  generateVariationImage.mockImplementation(() => new Promise(resolve => { settle.push(resolve); }));
  const onOpenChange = vi.fn();
  const modal = (open: boolean) => <WardrobeModal open={open} character={character} onOpenChange={onOpenChange} />;
  const { rerender } = render(modal(true));
  fireEvent.click(screen.getByRole("button", { name: "生成图片" }));
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  rerender(modal(false));
  rerender(modal(true));

  const generate = screen.queryByRole("button", { name: "生成图片" });
  if (generate) fireEvent.click(generate);
  await act(async () => settle[0]("https://example.test/old.png"));
  expect(screen.getByRole("dialog", { name: "云昭 的衣橱" })).toBeTruthy();
  expect((screen.getByRole("button", { name: "生成中..." }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => settle[1]("https://example.test/new.png"));
  expect(screen.getByRole("img", { name: "云昭 - 长袍" }).getAttribute("src")).toContain("new.png");
});

it("hands focus to the full-screen preview, restores it on Escape, and clears preview on parent close", async () => {
  const withImage = {
    ...character,
    variations: [{ ...character.variations[0], referenceImage: "https://example.test/robe.png" }],
  };
  const onOpenChange = vi.fn();
  const modal = (open: boolean) => <WardrobeModal open={open} character={withImage} onOpenChange={onOpenChange} />;
  const { rerender } = render(modal(true));
  const zoom = () => screen.getByRole("button", { name: "查看长袍大图" });
  act(() => zoom().focus());
  fireEvent.click(zoom());
  const preview = screen.getByLabelText("图片全屏预览");
  expect(document.activeElement).toBe(preview);
  expect(screen.queryByRole("dialog", { name: "云昭 的衣橱" })).toBeNull();
  fireEvent.keyDown(preview, { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(zoom()));
  expect(onOpenChange).not.toHaveBeenCalled();

  fireEvent.click(zoom());
  fireEvent.click(screen.getByRole("button", { name: "关闭预览" }));
  await waitFor(() => expect(document.activeElement).toBe(zoom()));
  fireEvent.click(zoom());
  rerender(modal(false));
  expect(screen.queryByLabelText("图片全屏预览")).toBeNull();
  rerender(modal(true));
  expect(screen.queryByLabelText("图片全屏预览")).toBeNull();
  expect(zoom()).toBeTruthy();
});

it("restores thumbnail focus before offering a result that arrived while zoomed", async () => {
  let complete!: (url: string) => void;
  generateVariationImage.mockImplementation(() => new Promise<string>(resolve => { complete = resolve; }));
  const withImage = {
    ...character,
    variations: [{ ...character.variations[0], referenceImage: "https://example.test/robe.png" }],
  };
  render(<WardrobeModal open character={withImage} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "重新生成" }));
  fireEvent.click(screen.getByRole("button", { name: "查看长袍大图" }));
  await act(async () => complete("https://example.test/new.png"));

  fireEvent.keyDown(screen.getByLabelText("图片全屏预览"), { key: "Escape" });
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "查看长袍大图" }));
  });
  fireEvent.click(screen.getByRole("button", { name: "查看生成结果" }));
  expect(screen.getByRole("img", { name: "云昭 - 长袍" }).getAttribute("src")).toContain("new.png");
});
