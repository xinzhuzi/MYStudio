// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWorkflowStageState } from "./useWorkflowStageState";
import { useWorkflowStageStore } from "@/stores/studio/workflow-stage-store";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const setWorkflowConfig = vi.fn();
// 手册已配置的 store 桩(阶段切换放行);拒绝分支用可变桩切换
let manualIds: { visualManualId?: string; directorManualId?: string } = {
  visualManualId: "m1",
  directorManualId: "d1",
};
vi.mock("@/stores/studio/studio-store", () => ({
  useStudioStore: {
    getState: () => ({
      workflowConfig: { ...manualIds },
    }),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  manualIds = { visualManualId: "m1", directorManualId: "d1" };
});

function renderState(workflowStage = "novel") {
  return renderHook(
    (props: { workflowStage: string }) =>
      useWorkflowStageState({
        activeProjectId: "p1",
        workflowStage: props.workflowStage,
        setWorkflowConfig,
      }),
    { initialProps: { workflowStage } },
  );
}

describe("useWorkflowStageState 阶段切换(门闸已退役 09-03:画布性能优化后图片即时加载)", () => {
  it("still switches stages via the callback (rejected switches stay put)", () => {
    const { result } = renderState();
    act(() => {
      result.current.handleStageChange("storyboard");
    });
    expect(setWorkflowConfig).toHaveBeenCalledWith({ workflowStage: "storyboard" });
    expect(result.current.activeWorkflowTab).toBe("storyboard");
    manualIds = { visualManualId: undefined, directorManualId: undefined };
    act(() => {
      result.current.handleStageChange("workbench");
    });
    expect(result.current.activeWorkflowTab).toBe("storyboard");
  });

  it("切项目那一下,阶段从小店铺里取(1214 起阶段位置不在大店铺里)", () => {
    useWorkflowStageStore.setState({ activeProjectId: "p2", workflowStage: "assets" });
    const { result, rerender } = renderHook(
      (props: { activeProjectId: string }) =>
        useWorkflowStageState({
          activeProjectId: props.activeProjectId,
          workflowStage: "manuals",
          setWorkflowConfig,
        }),
      { initialProps: { activeProjectId: "p1" } },
    );
    expect(result.current.activeWorkflowTab).toBe("manuals");
    rerender({ activeProjectId: "p2" });
    expect(result.current.activeWorkflowTab).toBe("assets");
  });
});
