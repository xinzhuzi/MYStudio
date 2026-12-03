// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md for details.

import { useCallback, useEffect } from "react";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";

/** 画布阶段页(分镜视频生成 / 图像节点图):沉浸布局,侧栏不在场。 */
const CANVAS_WORKFLOW_STAGES = new Set(["storyboard", "imageWorkflow"]);
/** 没有历史记录(如项目重开直达画布阶段)时的去向:流程上紧挨画布之前的「剧本资产管理」。 */
const DEFAULT_EXIT_STAGE = "assets";

/**
 * 各项目最近停留的非画布阶段。记在模块级而不是组件实例里:进出画布阶段时 Layout.tsx 换分支,
 * StudioView 整棵子树卸载重挂,实例内的 ref 会跟着重建(恒为初值,返回永远只回「剧本资产管理」)。
 * 按项目记:从首页换项目再进画布,不带着别的项目的停留记录。窗口生命周期内有效,重开应用即清。
 */
const lastNonCanvasStageByProject = new Map<string, string>();

export function resetCanvasStageExitForTests(): void {
  lastNonCanvasStageByProject.clear();
}

/**
 * 画布占位页「返回」的去向(1203 成片役后续·问题③)。
 * 手册门禁没过 →「风格与导演」:handleStageChange 的门禁只放行这一个阶段,直接给它就不会
 * 撞上「请先选择视觉风格与导演手册」的拒绝提示——没选手册的项目也出得去。
 * 门禁已过 → 上一个非画布阶段(记录缺失或是画布阶段时回落「剧本资产管理」)。
 */
export function resolveCanvasExitStage(
  previousStage: string,
  workflowConfig: { visualManualId?: string; directorManualId?: string },
): string {
  if (!workflowConfig.visualManualId || !workflowConfig.directorManualId) return "manuals";
  return CANVAS_WORKFLOW_STAGES.has(previousStage) ? DEFAULT_EXIT_STAGE : previousStage;
}

/** 记住最近停留的非画布阶段,给出稳定的「离开画布」回调(去向判据见 resolveCanvasExitStage)。 */
export function useCanvasStageExit(
  activeStage: string,
  handleStageChange: (stage: string) => void,
): () => void {
  const activeProjectId = useProjectStore((state) => state.activeProjectId);
  useEffect(() => {
    if (!CANVAS_WORKFLOW_STAGES.has(activeStage)) {
      lastNonCanvasStageByProject.set(activeProjectId ?? "", activeStage);
    }
  }, [activeProjectId, activeStage]);
  return useCallback(() => {
    // 项目与手册状态都按点击当时的 store 现值取:回调身份不随它们变化
    handleStageChange(
      resolveCanvasExitStage(
        lastNonCanvasStageByProject.get(useProjectStore.getState().activeProjectId ?? "") ??
          DEFAULT_EXIT_STAGE,
        useStudioStore.getState().workflowConfig,
      ),
    );
  }, [handleStageChange]);
}
