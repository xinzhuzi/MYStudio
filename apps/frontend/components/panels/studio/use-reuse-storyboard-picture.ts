// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 「沿用现有画面」(1224,任务 12-24-storyboard-reuse-picture-rebake)的接线:经 store
 * 唯一写入口重烘连续性指纹;拒绝原因(画面换过、出镜阵容变了等)原样进提示。
 * 面板自己接线,不走回调注入——按钮在哪渲染就在哪能用,不依赖宿主记得传。
 */
import { useCallback } from "react";
import { toast } from "sonner";
import { useStudioStore } from "@/stores/studio/studio-store";

export function useReuseStoryboardPicture(): (storyboardId: string) => void {
  const rebakeStoryboardContinuity = useStudioStore((state) => state.rebakeStoryboardContinuity);
  return useCallback((storyboardId: string) => {
    try {
      rebakeStoryboardContinuity(storyboardId);
      toast.success("已沿用现有画面，需重新人工批准");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "沿用现有画面失败");
    }
  }, [rebakeStoryboardContinuity]);
}
