// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as sidecar from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import { createMockComfyEngineClient } from "../../settings/comfy-engine/mock-comfy-engine-client";
import { resetComfyEngineAutoStartStateForTests } from "../../settings/comfy-engine/useComfyEngineSettings";
import { StudioView } from "../../studio";

const stage = vi.hoisted(() => ({
  tab: "workbench",
  config: { visualManualId: "visual", directorManualId: "director" },
  change: vi.fn(),
  openImage: vi.fn(),
}));
vi.mock("../../studio/useStudioViewModel", () => ({
  useStudioViewModel: () => ({
    activeWorkflowTab: stage.tab, workflowConfig: stage.config, chapterStoryboards: [],
    productionFlowNodes: [{ id: "scriptPlan", targetStage: "storyboard" }],
    handleStageChange: stage.change, openAssetImageWorkflow: stage.openImage,
  }),
}));
vi.mock("@/stores/studio/studio-store", () => ({
  useStudioStore: Object.assign(() => undefined, { getState: () => ({ workflowConfig: stage.config }) }),
}));
vi.mock("../../studio/workflow-stage/useCanvasStageExit", () => ({ useCanvasStageExit: () => vi.fn() }));
vi.mock("../../studio/useChapterPipelineOrchestrator", () => ({ useChapterPipelineOrchestrator: () => ({}) }));
vi.mock("../../studio/useCanvasAudioActions", () => ({ useCanvasAudioActions: () => ({}) }));
vi.mock("../../studio/use-storyboard-asset-binding", () => ({ useStoryboardAssetBinding: () => ({}) }));
vi.mock("../../studio/image-workflow/use-storyboard-batch-generation", () => ({
  useStoryboardBatchGeneration: () => ({ state: { running: false } }),
}));
vi.mock("../../studio/image-workflow/use-storyboard-h3-video-batch", () => ({
  useStoryboardH3VideoBatch: () => ({ state: { running: false } }),
}));
vi.mock("../../studio/ManualsTab", () => ({ ManualsTab: () => null }));
vi.mock("../../studio/NovelTab", () => ({ NovelTab: () => null }));
vi.mock("../../studio/ScriptTab", () => ({ ScriptTab: () => null }));
vi.mock("../../studio/WorkbenchTab", () => ({
  WorkbenchTab: ({ onBackToCanvas }: { onBackToCanvas: () => void }) =>
    <button onClick={onBackToCanvas}>返回画布</button>,
}));
vi.mock("../../studio/ScriptAssetManagementTab", () => ({
  ScriptAssetManagementTab: ({ onOpenAssetImageWorkflow }: { onOpenAssetImageWorkflow: (input: object) => void }) =>
    <button onClick={() => onOpenAssetImageWorkflow({})}>图像节点图</button>,
}));
vi.mock("./ComfyCanvasSwap", () => ({
  ComfyCanvasSwap: ({ sidebarActions }: { sidebarActions: { onViewNodeDoc: (id: string) => void } }) =>
    <button onClick={() => sidebarActions.onViewNodeDoc("scriptPlan")}>打开节点文档</button>,
}));
vi.mock("../../studio/NodeDocViewer", () => ({
  NodeDocViewer: ({ onEnterStage }: { onEnterStage: (id: string) => void }) =>
    <button onClick={() => onEnterStage("scriptPlan")}>进入阶段</button>,
}));

afterEach(() => {
  cleanup();
  stage.config.directorManualId = "director";
  resetComfyEngineAutoStartStateForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("工作室画布直达", () => {
  it("手册门禁未放行时不预热,切换仍交原回调处理", () => {
    stage.tab = "workbench";
    stage.config.directorManualId = "";
    const getEngineStatus = vi.fn();
    vi.stubGlobal("comfyEngine", { getEngineStatus });
    const remote = vi.spyOn(sidecar, "getRemoteEngine").mockRejectedValue(new Error("unavailable"));
    render(<StudioView />);
    fireEvent.click(screen.getByText("返回画布"));
    expect(stage.change).toHaveBeenCalledWith("storyboard");
    expect(getEngineStatus).not.toHaveBeenCalled();
    expect(remote).not.toHaveBeenCalled();
  });

  it.each(["进入阶段", "返回画布", "图像节点图"])("%s:点击后才预热,先检查再切阶段", async (entry) => {
    stage.tab = entry === "图像节点图" ? "assets" : entry === "进入阶段" ? "storyboard" : "workbench";
    const base = createMockComfyEngineClient({ initialStatus: { installed: true, state: "ready", port: 17123 } });
    const getEngineStatus = vi.fn(base.getEngineStatus);
    const startEngine = vi.fn(base.startEngine);
    vi.stubGlobal("comfyEngine", { ...base, getEngineStatus, startEngine });
    vi.spyOn(sidecar, "getRemoteEngine").mockResolvedValue({
      source: "managed", url: null, effective: "http://127.0.0.1:17123",
    });
    render(<StudioView />);
    if (entry === "进入阶段") fireEvent.click(screen.getByText("打开节点文档"));
    expect(getEngineStatus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(entry));
    expect(getEngineStatus).toHaveBeenCalledBefore(entry === "图像节点图" ? stage.openImage : stage.change);
    await waitFor(() => expect(startEngine).toHaveBeenCalledTimes(1));
  });
});
