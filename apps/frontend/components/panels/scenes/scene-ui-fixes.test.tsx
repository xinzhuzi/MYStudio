// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Scene } from "@/stores/library/scene-store";
import { SceneCard } from "./scene-card";
import { SceneDetail } from "./scene-detail";

vi.mock("@/stores/library/scene-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/stores/library/scene-store")>()),
  useSceneStore: () => ({ updateScene: vi.fn(), deleteScene: vi.fn(), selectScene: vi.fn() }),
}));
vi.mock("@/components/ui/image-resolution-badge", () => ({
  ResolutionBadge: ({ className }: { className?: string }) => (
    <span className={className}>1920×1080</span>
  ),
}));

afterEach(cleanup);

const scene: Scene = {
  id: "scene-1",
  name: "山门",
  location: "青云山",
  time: "day",
  atmosphere: "peaceful",
  referenceImage: "https://example.test/scene.png",
  createdAt: 1,
  updatedAt: 1,
};

it("places the resolution badge away from the child toggle", () => {
  const onClick = vi.fn();
  const onToggleExpand = vi.fn();
  render(<SceneCard scene={scene} viewMode="grid" isSelected={false} depth={1} hasChildren
    childCount={2} onClick={onClick} onToggleExpand={onToggleExpand} />);
  const toggle = screen.getByRole("button", { name: "展开 2 个子场景" });
  expect(screen.getByText("1920×1080").classList.contains("bottom-1.5")).toBe(true);
  fireEvent.click(toggle);
  expect(onToggleExpand).toHaveBeenCalledOnce();
  expect(onClick).not.toHaveBeenCalled();
});

it("uses a theme-aware surface behind generation text", () => {
  render(<SceneCard scene={scene} viewMode="grid" isSelected={false} onClick={vi.fn()}
    generatingTask={{ status: "generating", progress: 42, message: "拆分中" }} />);
  expect(screen.getByText("拆分中").parentElement?.classList.contains("bg-panel-elevated/90")).toBe(true);
});

it.each(["grid", "list"] as const)("offers a focusable leaf preview independently of selection in %s view", (viewMode) => {
  const select = vi.fn();
  const preview = vi.fn();
  render(<SceneCard scene={scene} viewMode={viewMode} isSelected={false} onClick={select} onImagePreview={preview} />);

  const button = screen.getByRole<HTMLButtonElement>("button", { name: "预览场景大图" });
  expect(button.type).toBe("button");
  button.focus();
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  expect(preview).toHaveBeenCalledExactlyOnceWith(scene.referenceImage);
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "选择场景 山门" }));
  expect(select).toHaveBeenCalledOnce();
});

it("closes drafts and clears the pending tag when switching scenes", () => {
  const { container, rerender } = render(<SceneDetail scene={scene} />);
  fireEvent.click(screen.queryByRole("button", { name: "改名" }) ?? container.querySelector("button")!);
  fireEvent.change(screen.getByDisplayValue(scene.name), { target: { value: "未保存名称" } });
  fireEvent.change(screen.getByPlaceholderText("添加标签..."), { target: { value: "未添加标签" } });
  rerender(<SceneDetail scene={{ ...scene, id: "scene-2", name: "河岸" }} />);
  expect(screen.queryByDisplayValue("未保存名称")).toBeNull();
  expect((screen.getByPlaceholderText("添加标签...") as HTMLInputElement).value).toBe("");
  expect(screen.getByRole("heading", { name: "河岸" })).toBeTruthy();
});
