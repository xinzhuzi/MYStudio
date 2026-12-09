// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EventHandlers } from "@/lib/ai/core";
import { GenerationProgress } from "./generation-progress";

const mocks = vi.hoisted(() => ({
  cancel: vi.fn(),
  cancelAll: vi.fn(),
  setScreenplayError: vi.fn(),
  onAllImagesCompleted: vi.fn(),
  initWorker: vi.fn(),
  execute: vi.fn(),
  pending: false,
  callOrder: [] as string[],
}));

vi.mock("@/lib/ai/ai-manager", () => ({
  aiManager: {
    initWorker: mocks.initWorker,
  },
}));

vi.mock("@/stores/ai/api-config-store", () => ({
  useAPIConfigStore: (
    selector: (state: { apiKeys: Record<string, string> }) => unknown,
  ) => selector({ apiKeys: {} }),
}));

vi.mock("@/stores/project/project-store", async () => ({
  useProjectStore: (await import("zustand")).create(() => ({ activeProjectId: "a" })),
}));

vi.mock("@/stores/director/director-store", () => {
  const project = {
    screenplay: {
      id: "screenplay-1",
      title: "道劫",
      scenes: [{ sceneId: 1 }],
    },
    screenplayStatus: "generating_images",
  };
  const state = () => ({
    activeProjectId: "a",
    projects: { a: project },
    sceneProgress: new Map([
      [
        1,
        {
          sceneId: 1,
          status: mocks.pending ? "pending" : "generating",
          stage: "image",
          progress: 20,
        },
      ],
    ]),
    config: {},
    cancelAll: mocks.cancelAll,
    onSceneProgressUpdate: vi.fn(),
    onSceneImageCompleted: vi.fn(),
    onSceneCompleted: vi.fn(),
    onSceneFailed: vi.fn(),
    onAllImagesCompleted: mocks.onAllImagesCompleted,
    onAllCompleted: vi.fn(),
    setScreenplayError: mocks.setScreenplayError,
  });
  return {
    useActiveDirectorProject: () => project,
    useDirectorStore: Object.assign(state, { getState: state }),
    useIsGenerating: () => true,
    useOverallProgress: () => 20,
  };
});

describe("GenerationProgress", () => {
  beforeEach(() => {
    mocks.callOrder.length = 0;
    mocks.cancel.mockReset();
    mocks.cancelAll.mockReset();
    mocks.initWorker.mockReset();
    mocks.execute.mockReset();
    mocks.setScreenplayError.mockReset();
    mocks.onAllImagesCompleted.mockReset();
    mocks.pending = false;
    mocks.execute.mockImplementation((_screenplay, _config, options?: { signal: AbortSignal }) => {
      options?.signal.addEventListener("abort", () => mocks.callOrder.push("run.aborted"));
    });
    mocks.cancelAll.mockImplementation(() => {
      mocks.callOrder.push("store.cancelAll");
    });
    mocks.initWorker.mockResolvedValue({
      cancel: mocks.cancel, executeScreenplayImages: mocks.execute, on: vi.fn(), off: vi.fn(),
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("aborts the run owned by the panel before resetting local generation state", async () => {
    mocks.pending = true;
    render(<GenerationProgress />);
    await waitFor(() => expect(mocks.execute).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "取消生成" }));

    expect(mocks.cancel).not.toHaveBeenCalled();
    expect(mocks.callOrder).toEqual(["run.aborted", "store.cancelAll"]);
  });

  it("never initializes or globally cancels the bridge on an unowned cancellation", () => {
    render(<GenerationProgress />);
    fireEvent.click(screen.getByRole("button", { name: "取消生成" }));
    expect(mocks.callOrder).toEqual(["store.cancelAll"]);
    expect(mocks.initWorker).not.toHaveBeenCalled();
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it("does not start reference preparation when cancellation wins during initialization", async () => {
    mocks.pending = true;
    let finishInit!: () => void;
    mocks.initWorker.mockImplementation(() => new Promise((resolve) => {
      finishInit = () => resolve({ cancel: mocks.cancel, executeScreenplayImages: mocks.execute, on: vi.fn(), off: vi.fn() });
    }));
    render(<GenerationProgress />);
    await waitFor(() => expect(mocks.initWorker).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "取消生成" }));
    expect(mocks.cancelAll).toHaveBeenCalledTimes(1);
    await act(async () => finishInit());

    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it("reports a missing image API Key instead of entering image preview", async () => {
    mocks.pending = true;
    render(<GenerationProgress />);
    await waitFor(() => expect(mocks.execute).toHaveBeenCalledTimes(1));

    const { handlers } = mocks.execute.mock.calls[0][2] as { handlers: EventHandlers };
    const error = "未配置图片生成 API Key，请在服务映射中配置";
    act(() => handlers.ALL_IMAGES_COMPLETED?.({
      screenplayId: "screenplay-1", completedCount: 0, failedCount: 1, totalCount: 1, error,
    }));

    expect(mocks.setScreenplayError).toHaveBeenCalledWith(error);
    expect(mocks.onAllImagesCompleted).not.toHaveBeenCalled();
  });

  it("starts once without resetting the screenplay during StrictMode's rehearsal", async () => {
    mocks.pending = true;
    const { unmount } = render(<StrictMode><GenerationProgress /></StrictMode>);

    await waitFor(() => expect(mocks.execute).toHaveBeenCalledTimes(1));
    expect(mocks.initWorker).toHaveBeenCalledTimes(1);
    expect(mocks.cancelAll).not.toHaveBeenCalled();
    unmount();
    expect(mocks.callOrder).toEqual(["run.aborted", "store.cancelAll"]);
  });
});
