// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExportView } from "./index";

const mocks = vi.hoisted(() => ({
  shots: [] as Array<Record<string, unknown>>,
  error: vi.fn(),
  success: vi.fn(),
}));

vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: () => ({ activeProject: { name: "测试项目" } }),
}));
vi.mock("@/stores/script/script-store", () => ({
  useActiveScriptProject: () => ({ shots: mocks.shots }),
}));
vi.mock("@/stores/director/director-store", () => ({
  useActiveDirectorProject: () => null,
}));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: mocks.success } }));

afterEach(() => {
  cleanup();
  mocks.shots = [];
  vi.clearAllMocks();
});

describe("ExportView", () => {
  it("counts a shot with both media types only once", () => {
    mocks.shots = [{
      id: "one", imageStatus: "completed", imageUrl: "image.png",
      videoStatus: "completed", videoUrl: "video.mp4", actionSummary: "推镜",
    }];
    render(<ExportView />);

    expect(screen.getByText("100")).toBeTruthy();
    expect(screen.getByText(/状态: 已完成/)).toBeTruthy();
  });

  it("does not count a shot with both media types as another unfinished shot", () => {
    mocks.shots = [
      { id: "one", imageStatus: "completed", imageUrl: "image.png", videoStatus: "completed", videoUrl: "video.mp4" },
      { id: "two", imageStatus: "idle", videoStatus: "idle" },
    ];
    render(<ExportView />);

    expect(screen.getByText("50")).toBeTruthy();
    expect(screen.getByText(/状态: 进行中/)).toBeTruthy();
  });

  it("opens the shot tooltip outside the scrolling track when focused", async () => {
    mocks.shots = [{ id: "one", actionSummary: "推镜" }];
    const { container } = render(<ExportView />);
    const shot = screen.getByRole("img", { name: /镜头 1/ });
    fireEvent.focus(shot);

    const tooltip = await screen.findByRole("tooltip");
    expect(within(tooltip).getByText(/推镜/)).toBeTruthy();
    expect(container.contains(tooltip)).toBe(false);
  });

  it("reports an empty download without reporting success", () => {
    render(<ExportView />);

    fireEvent.click(screen.getByRole("button", { name: /素材下载/ }));
    expect(mocks.error).toHaveBeenCalledWith("暂无可下载的成片或分镜文件");
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it("labels both unavailable actions and leaves them outside keyboard navigation", () => {
    render(<ExportView />);

    for (const name of [/分享项目/, /渲染日志/]) {
      const button = screen.getByRole<HTMLButtonElement>("button", { name });
      expect(button.disabled).toBe(true);
      expect(within(button).getByText("敬请期待")).toBeTruthy();
      expect(button.className).not.toContain("cursor-pointer");
    }
  });
});
