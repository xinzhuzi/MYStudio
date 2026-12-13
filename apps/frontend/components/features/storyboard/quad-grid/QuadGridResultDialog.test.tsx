// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QuadGridResultDialog, type QuadGridResultDialogProps } from "./QuadGridResultDialog";

vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: React.PropsWithChildren<{
    value: string;
    onValueChange: (value: string) => void;
  }>) => (
    <select value={value} onChange={(event) => onValueChange(event.target.value)}>
      <option value="">请选择</option>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: React.PropsWithChildren) => children,
  SelectItem: ({ value, children }: React.PropsWithChildren<{ value: string }>) =>
    <option value={value}>{children}</option>,
}));

afterEach(cleanup);

function makeProps(): QuadGridResultDialogProps {
  return {
    open: true,
    onOpenChange: vi.fn(),
    result: {
      originalImage: "/anchor.png",
      images: ["/one.png", "/two.png"],
      variationType: "测试",
      variationLabels: ["第一张", "第二张"],
    },
    frameType: "start",
    currentSceneId: 1,
    availableScenes: [{ id: 1, label: "镜头一" }, { id: 2, label: "镜头二" }],
    onApply: vi.fn(),
    onCopyToScene: vi.fn(),
  };
}

it("resets selection on reopen and cannot copy to the newly active shot", () => {
  const props = makeProps();
  const { rerender } = render(<QuadGridResultDialog {...props} />);
  const selectOtherShot = () => fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "2" } });

  fireEvent.click(screen.getByRole("img", { name: "第二张" }));
  selectOtherShot();
  rerender(<QuadGridResultDialog {...props} open={false} />);
  rerender(<QuadGridResultDialog {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "应用到首帧" }));
  expect(props.onApply).toHaveBeenLastCalledWith(0);
  expect((screen.getByRole("button", { name: "复制" }) as HTMLButtonElement).disabled).toBe(true);
  selectOtherShot();
  fireEvent.click(screen.getByRole("button", { name: "复制" }));
  expect(props.onCopyToScene).toHaveBeenCalledWith(0, 2, "start");

  rerender(<QuadGridResultDialog {...props} currentSceneId={2} />);
  expect(screen.queryByRole("option", { name: "镜头二" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "复制" }));
  expect(props.onCopyToScene).toHaveBeenCalledTimes(1);
});

it("keeps the anchor badge local and download buttons separate from selection", () => {
  render(<QuadGridResultDialog {...makeProps()} />);
  expect(screen.getByRole("img", { name: "原图" }).parentElement?.classList.contains("relative")).toBe(true);
  expect(screen.getByRole("dialog").querySelector("button button")).toBeNull();
  expect(screen.getAllByRole("button", { name: /下载/ })).toHaveLength(2);
  expect(screen.getByRole("button", { name: "应用到首帧" }).classList.contains("text-foreground")).toBe(false);
});

it("keeps a failed result in its selection tile and preserves the applied index", () => {
  const props = makeProps();
  render(<QuadGridResultDialog {...props} />);
  const option = screen.getByRole("button", { name: "选择 第二张" });
  fireEvent.error(screen.getByAltText("第二张"));

  expect(option.contains(screen.getByText("图片加载失败"))).toBe(true);
  fireEvent.click(option);
  fireEvent.click(screen.getByRole("button", { name: "应用到首帧" }));
  expect(props.onApply).toHaveBeenCalledWith(1);
});
