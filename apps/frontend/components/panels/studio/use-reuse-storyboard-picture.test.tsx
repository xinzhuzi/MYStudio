// @vitest-environment jsdom
// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
// 1224 任务 storyboard-reuse-picture-rebake:「沿用现有画面」的接线(store 唯一写入口 + 提示)。
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useReuseStoryboardPicture } from "./use-reuse-storyboard-picture";
import { useStudioStore } from "@/stores/studio/studio-store";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const originalRebake = useStudioStore.getState().rebakeStoryboardContinuity;

afterEach(() => {
  vi.clearAllMocks();
  useStudioStore.setState({ rebakeStoryboardContinuity: originalRebake });
});

describe("useReuseStoryboardPicture(沿用现有画面的接线)", () => {
  it("点下去=调 store 唯一写入口并提示要重新人工批准", () => {
    const rebake = vi.fn();
    useStudioStore.setState({ rebakeStoryboardContinuity: rebake });
    const { result } = renderHook(() => useReuseStoryboardPicture());
    act(() => result.current("sb-chapter-001-002"));
    expect(rebake).toHaveBeenCalledTimes(1);
    expect(rebake).toHaveBeenCalledWith("sb-chapter-001-002");
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith("已沿用现有画面，需重新人工批准");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("store 拒绝时原因原样进错误提示,不向上抛", () => {
    const rebake = vi.fn(() => {
      throw new Error("分镜 sb-chapter-001-002 的出镜阵容变了（多了人、少了人或改成空镜），与现有画面不符，不能沿用");
    });
    useStudioStore.setState({ rebakeStoryboardContinuity: rebake });
    const { result } = renderHook(() => useReuseStoryboardPicture());
    expect(() => act(() => result.current("sb-chapter-001-002"))).not.toThrow();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith("分镜 sb-chapter-001-002 的出镜阵容变了（多了人、少了人或改成空镜），与现有画面不符，不能沿用");
    expect(toast.success).not.toHaveBeenCalled();
  });
});
