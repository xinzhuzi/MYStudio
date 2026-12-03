// @vitest-environment jsdom
// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md for details.

import { act, cleanup, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { resolveCanvasExitStage, resetCanvasStageExitForTests, useCanvasStageExit } from "./useCanvasStageExit";
import { useWorkflowStageState } from "./useWorkflowStageState";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

// 手册已配置的 store 桩(与 useWorkflowStageState.test 同款);门禁分支用可变桩切换
let manualIds: { visualManualId?: string; directorManualId?: string } = {
  visualManualId: "m1",
  directorManualId: "d1",
};
vi.mock("@/stores/studio/studio-store", () => ({
  useStudioStore: {
    getState: () => ({
      workflowConfig: { ...manualIds, workflowStage: "storyboard" },
    }),
  },
}));
// 活动项目桩:返回去向按项目记,用例按需切项目
const projectState = vi.hoisted(() => ({ activeProjectId: "p1" as string | null }));
vi.mock("@/stores/project/project-store", () => {
  const useProjectStore = (selector: (state: typeof projectState) => unknown) => selector(projectState);
  return { useProjectStore: Object.assign(useProjectStore, { getState: () => projectState }) };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  resetCanvasStageExitForTests();
  manualIds = { visualManualId: "m1", directorManualId: "d1" };
  projectState.activeProjectId = "p1";
});

describe("resolveCanvasExitStage(画布占位页返回的去向)", () => {
  it("手册门禁没过 → 风格与导演(门禁唯一放行的阶段),不管上一个阶段是什么", () => {
    expect(resolveCanvasExitStage("assets", {})).toBe("manuals");
    expect(resolveCanvasExitStage("workbench", { visualManualId: "m1" })).toBe("manuals");
    expect(resolveCanvasExitStage("novel", { directorManualId: "d1" })).toBe("manuals");
  });

  it("门禁已过 → 上一个非画布阶段;记录是画布阶段或缺失时回落剧本资产管理", () => {
    expect(resolveCanvasExitStage("assets", { visualManualId: "m1", directorManualId: "d1" })).toBe("assets");
    expect(resolveCanvasExitStage("workbench", { visualManualId: "m1", directorManualId: "d1" })).toBe("workbench");
    expect(resolveCanvasExitStage("storyboard", { visualManualId: "m1", directorManualId: "d1" })).toBe("assets");
    expect(resolveCanvasExitStage("imageWorkflow", { visualManualId: "m1", directorManualId: "d1" })).toBe("assets");
  });
});

describe("useCanvasStageExit(离开画布的回调)", () => {
  function renderExit(initialStage: string, handleStageChange = vi.fn()) {
    return {
      handleStageChange,
      ...renderHook(
        (props: { activeStage: string }) => useCanvasStageExit(props.activeStage, handleStageChange),
        { initialProps: { activeStage: initialStage } },
      ),
    };
  }

  it("记住最近停留的非画布阶段;画布阶段之间切换不覆盖记录", () => {
    const { result, rerender, handleStageChange } = renderExit("assets");
    rerender({ activeStage: "storyboard" });
    rerender({ activeStage: "imageWorkflow" });
    act(() => result.current());
    expect(handleStageChange).toHaveBeenCalledWith("assets");
    rerender({ activeStage: "workbench" });
    rerender({ activeStage: "storyboard" });
    act(() => result.current());
    expect(handleStageChange).toHaveBeenLastCalledWith("workbench");
  });

  it("项目重开直达画布阶段(没有记录)→ 剧本资产管理", () => {
    const { result, handleStageChange } = renderExit("storyboard");
    act(() => result.current());
    expect(handleStageChange).toHaveBeenCalledWith("assets");
  });

  it("手册门禁没过时去风格与导演;门禁状态按点击当时的 store 现值判", () => {
    const { result, handleStageChange } = renderExit("script");
    manualIds = { visualManualId: undefined, directorManualId: undefined };
    act(() => result.current());
    expect(handleStageChange).toHaveBeenLastCalledWith("manuals");
    manualIds = { visualManualId: "m1", directorManualId: "d1" };
    act(() => result.current());
    expect(handleStageChange).toHaveBeenLastCalledWith("script");
  });

  it("回调身份稳定(阶段切换不换回调)", () => {
    const { result, rerender } = renderExit("novel");
    const first = result.current;
    rerender({ activeStage: "storyboard" });
    rerender({ activeStage: "assets" });
    expect(result.current).toBe(first);
  });

  it("进出画布阶段时 StudioView 整棵卸载重挂(Layout.tsx 换分支):重挂后返回仍回重挂前的非画布阶段", () => {
    // 记录放在组件实例里会跟着重建,恒为初值「剧本资产管理」——这是生产上的真实路径
    renderExit("novel").unmount();
    const remounted = renderExit("storyboard");
    act(() => remounted.result.current());
    expect(remounted.handleStageChange).toHaveBeenCalledWith("novel");
  });

  it("返回去向按项目记:A 停留过的阶段不带进 B,A 的记录也不因去了 B 而丢", () => {
    renderExit("novel").unmount();
    projectState.activeProjectId = "p2";
    const inB = renderExit("storyboard");
    act(() => inB.result.current());
    expect(inB.handleStageChange).toHaveBeenCalledWith("assets"); // B 没有记录 → 回落
    projectState.activeProjectId = "p1";
    const backInA = renderExit("storyboard");
    act(() => backInA.result.current());
    expect(backInA.handleStageChange).toHaveBeenCalledWith("novel");
  });

  it("手册没选时点返回:阶段落到风格与导演,不弹拒绝提示(接真 handleStageChange 的门禁)", () => {
    const setWorkflowConfig = vi.fn();
    const { result } = renderHook(() => {
      const state = useWorkflowStageState({
        activeProjectId: "p1",
        workflowStage: "storyboard",
        setWorkflowConfig,
      });
      return { stage: state.activeWorkflowTab, exit: useCanvasStageExit(state.activeWorkflowTab, state.handleStageChange), switchTo: state.handleStageChange };
    });
    manualIds = { visualManualId: undefined, directorManualId: undefined };
    act(() => result.current.exit());
    expect(result.current.stage).toBe("manuals");
    expect(setWorkflowConfig).toHaveBeenCalledWith({ workflowStage: "manuals" });
    expect(toast.error).not.toHaveBeenCalled();
    // 对照:同一门禁下直接切别的阶段,照旧被拒并提示(门禁本身没有被绕开)
    act(() => result.current.switchTo("assets"));
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(result.current.stage).toBe("manuals");
  });

  it("StudioView 的两个画布挂载点(分镜视频生成 / 图像节点图)都接上了返回回调(源码契约,只钉边界)", () => {
    // 少接一处=那一页的占位态又出不去。只钉「两处挂载各自带 onExitCanvas」与「去向来自
    // useCanvasStageExit」,不钉变量名与排版(换行、改名不该让契约变红)
    const source = readFileSync(
      resolve(process.cwd(), "frontend/components/panels/studio/index.tsx"),
      "utf8",
    );
    const mounts = source.match(/<ComfyCanvasSwap\b[\s\S]*?\/>/g) ?? [];
    expect(mounts).toHaveLength(2);
    for (const [index, mount] of mounts.entries()) {
      expect(mount, `第 ${index + 1} 处挂载`).toMatch(/\bonExitCanvas=\{/);
    }
    expect(source).toMatch(/useCanvasStageExit\(/);
  });
});
