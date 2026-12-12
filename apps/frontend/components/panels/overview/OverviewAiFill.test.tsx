// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DirectorPreferenceDialog } from "./DirectorPreferenceDialog";
import { OverviewAiFill } from "./OverviewAiFill";
import { EditableText } from "./OverviewFields";

const mocks = vi.hoisted(() => ({
  text: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("@/lib/ai/ai-manager", () => ({ aiManager: { text: mocks.text } }));
vi.mock("md-editor-rt", () => ({
  MdEditor: ({ modelValue }: { modelValue: string }) => <textarea readOnly value={modelValue} />,
}));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError, success: vi.fn(), info: vi.fn() } }));

const meta = { title: "测试项目", characters: [] };

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it("ignores a pending model reply after the active project changes", async () => {
  let resolve!: (reply: { success: boolean; text: string }) => void;
  mocks.text.mockReturnValue(new Promise((done) => { resolve = done; }));
  const props = { meta, buildContext: async () => "项目素材", onApply: vi.fn() };
  const { rerender } = render(<OverviewAiFill {...props} projectId="a" />);

  fireEvent.click(screen.getByRole("button", { name: "AI 填充" }));
  fireEvent.click(screen.getByRole("button", { name: "开始生成" }));
  await waitFor(() => expect(mocks.text).toHaveBeenCalledTimes(1));
  rerender(<OverviewAiFill {...props} projectId="b" />);

  await act(async () => {
    resolve({ success: true, text: JSON.stringify({ logline: "旧项目建议" }) });
  });
  expect(screen.queryByRole("dialog", { name: /确认后写入/ })).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "AI 填充" }).disabled).toBe(false);
  expect(props.onApply).not.toHaveBeenCalled();
});

it("hands off from the questions to a single preferences dialog", async () => {
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <OverviewAiFill
          projectId="a"
          meta={meta}
          onApply={vi.fn()}
          buildContext={async () => "项目素材"}
          onOpenPreference={() => setOpen(true)}
        />
        <DirectorPreferenceDialog open={open} onOpenChange={setOpen} />
      </>
    );
  }

  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "AI 填充" }));
  fireEvent.click(screen.getByRole("button", { name: "去设置" }));
  await screen.findByRole("dialog", { name: "导演偏好" });
  expect(screen.getAllByRole("dialog", { hidden: true })).toHaveLength(1);
});

it("keeps preferences safe after a read rejection and shows a retry", async () => {
  const getItem = vi.fn().mockRejectedValueOnce(new Error("read failed")).mockResolvedValue("已有偏好");
  const setItem = vi.fn();
  vi.stubGlobal("fileStorage", { getItem, setItem });
  render(<DirectorPreferenceDialog open onOpenChange={vi.fn()} />);

  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "保存" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
  expect(await screen.findByDisplayValue("已有偏好")).toBeTruthy();
  expect(setItem).not.toHaveBeenCalled();
});

it("keeps the editor open and releases the save lock when saving rejects", async () => {
  const onOpenChange = vi.fn();
  const setItem = vi.fn().mockRejectedValue(new Error("write failed"));
  vi.stubGlobal("fileStorage", { getItem: async () => "已有偏好", setItem });
  render(<DirectorPreferenceDialog open onOpenChange={onOpenChange} />);
  await screen.findByDisplayValue("已有偏好");

  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("导演偏好保存失败"));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "保存" }).disabled).toBe(false);
  expect(onOpenChange).not.toHaveBeenCalled();
});

it("exposes inline editing and its icon actions as named buttons", () => {
  render(<EditableText value="旧标题" placeholder="标题" onSave={vi.fn()} />);
  const edit = screen.getByRole("button", { name: "旧标题" });
  expect(edit.tabIndex).toBe(0);
  fireEvent.click(edit);
  expect(screen.getByRole("button", { name: "保存" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "取消" })).toBeTruthy();
});
