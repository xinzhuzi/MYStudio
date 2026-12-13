// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { AngleSwitchResultDialog } from "./AngleSwitchResultDialog";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("downloads the displayed history image instead of the latest generated image", async () => {
  const fetchImage = vi.fn().mockResolvedValue({ blob: async () => new Blob(["image"]) });
  vi.stubGlobal("fetch", fetchImage);
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:download");
    static revokeObjectURL = vi.fn();
  });
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

  const latest = "https://example.test/latest.png";
  const previous = "https://example.test/previous.png";
  function Example() {
    const [index, setIndex] = useState(-1);
    return <AngleSwitchResultDialog
      open
      onOpenChange={vi.fn()}
      result={{ originalImage: "https://example.test/original.png", newImage: latest, angleLabel: "最新视角" }}
      history={[{ imageUrl: previous, angleLabel: "历史视角", timestamp: 1 }]}
      selectedHistoryIndex={index}
      onSelectHistory={setIndex}
      onApply={vi.fn()}
      onRegenerate={vi.fn()}
    />;
  }

  render(<Example />);
  fireEvent.click(screen.getByRole("button", { name: "历史视角" }));
  expect(screen.getByRole("img", { name: "当前选中" }).getAttribute("src")).toBe(previous);
  fireEvent.click(screen.getByRole("button", { name: "下载" }));
  await waitFor(() => expect(download).toHaveBeenCalledOnce());
  expect(fetchImage).toHaveBeenCalledExactlyOnceWith(previous);
});

it("shows a failed history thumbnail but keeps its selection button available", () => {
  const onSelectHistory = vi.fn();
  render(<AngleSwitchResultDialog
    open
    onOpenChange={vi.fn()}
    result={{ originalImage: "original.png", newImage: "latest.png", angleLabel: "最新视角" }}
    history={[{ imageUrl: "missing.png", angleLabel: "历史视角", timestamp: 1 }]}
    onSelectHistory={onSelectHistory}
    onApply={vi.fn()}
    onRegenerate={vi.fn()}
  />);

  const option = screen.getByRole("button", { name: "历史视角" });
  fireEvent.error(screen.getByAltText("历史视角"));
  expect(option.contains(screen.getByText("图片加载失败"))).toBe(true);
  fireEvent.click(option);
  expect(onSelectHistory).toHaveBeenCalledWith(0);
});
