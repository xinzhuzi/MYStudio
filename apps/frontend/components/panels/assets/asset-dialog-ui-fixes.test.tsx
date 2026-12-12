// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { StudioVisualManualDetail } from "@/types/studio-visual-manual";
import { CustomStylesGrid } from "./CustomStylesGrid";
import { VisualManualEditorDialog } from "./VisualManualEditorDialog";
import { StudioAssetSourcePromptDialog } from "./studio-asset-source-prompt-dialog";

const bridge = vi.hoisted(() => ({ list: vi.fn(), read: vi.fn(), write: vi.fn() }));
vi.mock("@/lib/bridge/studio-visual-manuals", () => ({
  getStudioVisualManualsBridge: () => bridge,
}));
vi.mock("@/stores/library/custom-style-store", () => ({
  useCustomStyleStore: () => ({ styles: [], editingStyleId: null }),
}));

afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  bridge.list.mockResolvedValue([]);
});

const manual: StudioVisualManualDetail = {
  id: "visual-style",
  stylePath: "visual-style",
  name: "测试风格",
  category: "other",
  storagePath: "/fixtures/visual-style",
  sourceExists: true,
  isCustomized: true,
  moduleCount: 1,
  imageCount: 1,
  images: [{
    url: "https://example.test/portrait.png",
    name: "参考.png",
    relativePath: "portrait.png",
    filePath: "/fixtures/portrait.png",
  }],
  modules: [{ label: "README", value: "README", relativePath: "README.md", content: "Example" }],
};

it("keeps the image preview inside the editor dialog and restores focus on click", () => {
  const onOpenChange = vi.fn();
  render(<VisualManualEditorDialog open manual={manual} onOpenChange={onOpenChange} onSaved={vi.fn()} />);
  const trigger = screen.getByRole("button", { name: "预览 参考.png" });
  fireEvent.click(trigger);
  const dismiss = screen.getByLabelText("关闭图片预览");
  expect(screen.getByRole("dialog").contains(dismiss)).toBe(true);
  expect(document.activeElement).toBe(dismiss);
  fireEvent.click(dismiss);
  expect(screen.queryByLabelText("关闭图片预览")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(onOpenChange).not.toHaveBeenCalled();
});

it("closes the preview before closing the style editor on Escape", () => {
  const onOpenChange = vi.fn();
  render(<VisualManualEditorDialog open manual={manual} onOpenChange={onOpenChange} onSaved={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "预览 参考.png" }));
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByLabelText("关闭图片预览")).toBeNull();
  expect(onOpenChange).not.toHaveBeenCalled();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("ignores a stale save after closing, switching styles and reopening the original style", async () => {
  let finish!: (result: { success: true; manual: StudioVisualManualDetail }) => void;
  bridge.write.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const onSaved = vi.fn();
  const onOpenChange = vi.fn();
  const second = { ...manual, name: "另一风格", stylePath: "second-style" };
  const editor = (open: boolean, detail: StudioVisualManualDetail) => (
    <VisualManualEditorDialog open={open} manual={detail} onOpenChange={onOpenChange} onSaved={onSaved} />
  );
  const { rerender } = render(editor(true, manual));
  fireEvent.change(screen.getByLabelText("风格名称"), { target: { value: "旧保存" } });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  rerender(editor(false, manual));
  rerender(editor(true, second));
  rerender(editor(true, manual));
  fireEvent.change(screen.getByLabelText("风格名称"), { target: { value: "新草稿" } });
  await act(async () => finish({ success: true, manual: { ...manual, name: "旧保存" } }));

  expect(onSaved).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue("新草稿")).toBeTruthy();
  expect((screen.getByRole("button", { name: "保存" }) as HTMLButtonElement).disabled).toBe(false);
});

it("tracks the complete style name until a user edits the directory manually", async () => {
  render(<CustomStylesGrid />);
  await waitFor(() => expect(screen.getByText("还没有自定义风格")).toBeTruthy());
  fireEvent.click(screen.getAllByRole("button", { name: "新建风格" })[0]);
  const name = screen.getByLabelText("风格名称");
  const path = screen.getByLabelText("目录名") as HTMLInputElement;
  fireEvent.change(name, { target: { value: "I" } });
  fireEvent.change(name, { target: { value: "Ink wash" } });
  expect(path.value).toBe("ink_wash");
  fireEvent.change(path, { target: { value: "my_ink" } });
  fireEvent.change(name, { target: { value: "Ink wash paper" } });
  expect(path.value).toBe("my_ink");
});

it("keeps the create form open when a previously requested style finishes loading", async () => {
  let finish!: (result: { success: true; manual: StudioVisualManualDetail }) => void;
  const custom = { ...manual, sourceExists: false };
  bridge.list.mockResolvedValue([custom]);
  bridge.read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<CustomStylesGrid />);
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  fireEvent.click(await screen.findByText(manual.name));
  expect(bridge.read).toHaveBeenCalledWith(manual.stylePath);
  fireEvent.click(screen.getByRole("button", { name: "新建风格" }));
  fireEvent.change(screen.getByLabelText("风格名称"), { target: { value: "新风格草稿" } });
  await act(async () => finish({ success: true, manual: custom }));

  expect(screen.getAllByRole("dialog", { hidden: true })).toHaveLength(1);
  expect(screen.getByRole("dialog", { name: "新增风格" })).toBeTruthy();
  expect((screen.getByLabelText("风格名称") as HTMLInputElement).value).toBe("新风格草稿");
});

it("resets the source prompt selection when opened for another image kind", () => {
  const onOpenChange = vi.fn();
  const { rerender } = render(<StudioAssetSourcePromptDialog open initialKind="人脸基准" onOpenChange={onOpenChange} />);
  expect(screen.getByRole("combobox").textContent).toContain("人脸基准");
  rerender(<StudioAssetSourcePromptDialog open={false} initialKind="人脸基准" onOpenChange={onOpenChange} />);
  rerender(<StudioAssetSourcePromptDialog open initialKind="人物海报" onOpenChange={onOpenChange} />);
  expect(screen.getByRole("combobox").textContent).toContain("人物海报");
});
