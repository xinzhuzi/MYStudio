// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SplitScene } from "@/stores/director/director-store";
import type { Shot } from "@/types/script";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useConfirmDialogStore } from "@/stores/app/confirm-dialog-store";
import { AmbientSoundInput } from "./ambient-sound-input";
import { GenerationProgress } from "./generation-progress";
import { ScreenplayInput } from "./screenplay-input";
import { ShotGridView } from "./shot-grid-view";
import { ShotListPanel } from "./shot-list-panel";
import { useSplitSceneVideoGeneration } from "./use-split-scene-video-generation";

const mocks = vi.hoisted(() => ({
  video: vi.fn(),
  initWorker: vi.fn(),
  cancelAll: vi.fn(),
  setScreenplayDraft: vi.fn(),
  setScreenplayError: vi.fn(),
  updateShot: vi.fn(),
  shots: [{
    id: "shot-1", index: 0, sceneRefId: "scene-1", actionSummary: "首帧",
    characterIds: [], characterVariations: {}, imageStatus: "idle", imageProgress: 0,
    videoStatus: "idle", videoProgress: 0,
  }] as Shot[],
  activeProjectId: "a",
  projectListeners: new Set<(state: { activeProjectId: string }, previous: { activeProjectId: string }) => void>(),
  projects: {
    a: {
      storyboardConfig: { sceneCount: 2, aspectRatio: "16:9", resolution: "2K", visualStyleId: "3d_xuanhuan" },
      screenplayDraft: { prompt: "项目 A", selectedCharacterIds: [] },
      screenplay: { id: "a-screenplay", scenes: [{ sceneId: 1 }] },
      screenplayStatus: "generating_images",
    },
    b: {
      storyboardConfig: { sceneCount: 3, aspectRatio: "9:16", resolution: "4K", visualStyleId: "2d_animation" },
      screenplayDraft: { prompt: "项目 B", selectedCharacterIds: [] },
    },
  },
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/lib/ai/ai-manager", () => ({
  aiManager: {
    featureConfig: () => ({
      platform: "memefast",
      models: ["test-model"],
      baseUrl: "https://video.example.test",
      keyManager: { getCurrentKey: () => "test-key" },
    }),
    video: mocks.video,
    initWorker: mocks.initWorker,
  },
}));
vi.mock("@/stores/ai/api-config-store", () => ({
  useAPIConfigStore: Object.assign(
    () => ({ isFeatureConfigured: () => true, apiKeys: {} }),
    { getState: () => ({ isImageHostConfigured: () => false }) },
  ),
}));
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: Object.assign(
    (select?: (state: { activeProjectId: string }) => unknown) => {
      const state = { activeProjectId: mocks.activeProjectId };
      return select ? select(state) : state;
    },
    {
      getState: () => ({ activeProjectId: mocks.activeProjectId }),
      subscribe: (listener: (state: { activeProjectId: string }, previous: { activeProjectId: string }) => void) => {
        mocks.projectListeners.add(listener);
        return () => mocks.projectListeners.delete(listener);
      },
    },
  ),
}));
vi.mock("@/stores/director/director-store", () => {
  const state = () => ({
    projects: mocks.projects,
    activeProjectId: mocks.activeProjectId,
    sceneProgress: new Map(),
    cancelAll: mocks.cancelAll,
    setScreenplayDraft: mocks.setScreenplayDraft,
    setScreenplayError: mocks.setScreenplayError,
  });
  return {
    useDirectorStore: Object.assign(
      (select?: (value: ReturnType<typeof state>) => unknown) => select ? select(state()) : state(),
      { getState: state },
    ),
    useActiveDirectorProject: () => state().projects[mocks.activeProjectId as "a" | "b"],
    useIsGenerating: () => true,
    useOverallProgress: () => 0,
  };
});
vi.mock("@/stores/app/app-settings-store", () => {
  const state = {
    resourceSharing: { shareCharacters: false },
    imageGenerationSettings: { defaultAspectRatio: "16:9", defaultResolution: "2K" },
  };
  return { useAppSettingsStore: (select?: (value: typeof state) => unknown) => select ? select(state) : state };
});
vi.mock("@/stores/library/character-library-store", () => ({
  useCharacterLibraryStore: () => ({ characters: [] }),
}));
vi.mock("@/stores/navigation/media-panel-store", () => ({
  useMediaPanelStore: () => ({ pendingDirectorData: null }),
}));
vi.mock("@/stores/script/script-store", () => ({
  useScriptStore: Object.assign(
    () => ({ updateShot: mocks.updateShot }),
    { getState: () => ({ activeProjectId: mocks.activeProjectId, projects: { a: { shots: mocks.shots } } }), subscribe: () => () => undefined },
  ),
  useActiveScriptProject: () => ({ shots: mocks.shots }),
}));
vi.mock("@/stores/studio/studio-store", async () => {
  const { create } = await import("zustand");
  return { useStudioStore: create(() => ({ activeChapterId: "chapter-a" })) };
});
vi.mock("@/stores/director/director-shot-store", () => ({
  useDirectorShotStore: () => ({ selectedShotId: null }),
}));
vi.mock("@/components/features/storyboard/angle-switch", () => ({
  AngleSwitchDialog: () => null,
  AngleSwitchResultDialog: () => null,
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  mocks.activeProjectId = "a";
  useStudioStore.setState({ activeChapterId: "chapter-a" });
  useConfirmDialogStore.getState().cancelAll();
});

function renderVideoGeneration() {
  const scene: SplitScene = {
    id: 0,
    sceneName: "",
    sceneLocation: "",
    imageDataUrl: "",
    imageHttpUrl: null,
    width: 0,
    height: 0,
    imagePrompt: "",
    imagePromptZh: "",
    imageStatus: "idle",
    imageProgress: 0,
    imageError: null,
    imageReview: { status: "approved", approvedAt: 0, reasons: [] },
    needsEndFrame: false,
    endFrameImageUrl: null,
    endFrameHttpUrl: null,
    endFrameSource: null,
    endFramePrompt: "",
    endFramePromptZh: "",
    endFrameStatus: "idle",
    endFrameProgress: 0,
    endFrameError: null,
    videoPrompt: "",
    videoPromptZh: "",
    videoStatus: "idle",
    videoProgress: 0,
    videoUrl: null,
    videoError: null,
    videoMediaId: null,
    characterIds: [],
    emotionTags: [],
    dialogue: "",
    actionSummary: "",
    cameraMovement: "",
    soundEffectText: "",
    shotSize: null,
    duration: 5,
    ambientSound: "",
    soundEffects: [],
    row: 0,
    col: 0,
    sourceRect: { x: 0, y: 0, width: 0, height: 0 },
  };
  const updateSplitSceneVideo = vi.fn();
  const hook = renderHook(() => useSplitSceneVideoGeneration({
    scenes: [scene],
    storyboardConfig: { aspectRatio: "16:9", videoResolution: "480p" },
    projectData: null,
    currentStyleId: null,
    concurrency: 1,
    setIsGenerating: vi.fn(),
    setCurrentGeneratingId: vi.fn(),
    updateSplitSceneVideo,
    updateSplitSceneEndFrame: vi.fn(),
    autoSaveVideoToLibrary: vi.fn(),
    getCharacterReferenceImages: vi.fn(() => []),
  }));
  return { ...hook, updateSplitSceneVideo };
}

describe("director video feedback", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns a reviewed scene with no usable first frame to idle", async () => {
    const { result, updateSplitSceneVideo } = renderVideoGeneration();
    await act(() => result.current.generateSingleVideo(0));
    expect(updateSplitSceneVideo).toHaveBeenLastCalledWith(0, expect.objectContaining({
      videoStatus: "idle",
    }));
    expect(mocks.video).not.toHaveBeenCalled();
  });

  it("reports a wholly failed batch without a completion toast", async () => {
    const { result } = renderVideoGeneration();
    await act(async () => result.current.generateVideos());
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(mocks.toast.error).toHaveBeenCalledWith(expect.stringContaining("1 个失败"));
  });
});

it("does not save a cancelled ambient sound edit when the pointer moves focus", () => {
  const onChange = vi.fn();
  render(<AmbientSoundInput value="原环境声" onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "原环境声" }));
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: "未保存" } });
  const cancel = screen.getByRole("button", { name: "取消编辑" });
  if (fireEvent.mouseDown(cancel)) cancel.focus();
  fireEvent.click(cancel);
  expect(onChange).not.toHaveBeenCalled();
});

it("submits the new project's settings and does not persist the old debounced draft", async () => {
  vi.useFakeTimers();
  mocks.setScreenplayDraft.mockClear();
  const generate = vi.fn();
  const { rerender } = render(<ScreenplayInput onGenerateStoryboard={generate} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "项目 A 未保存变更" } });
  mocks.activeProjectId = "b";
  rerender(<ScreenplayInput onGenerateStoryboard={generate} />);
  await act(async () => vi.advanceTimersByTimeAsync(300));
  expect(mocks.setScreenplayDraft).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "生成故事板" }));
  expect(generate).toHaveBeenCalledWith(expect.objectContaining({
    storyPrompt: "项目 B",
    sceneCount: 3,
    aspectRatio: "9:16",
    resolution: "4K",
    visualStyleId: "2d_animation",
  }));
});

it("publishes a failed generation state when worker startup rejects", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mocks.initWorker.mockRejectedValueOnce(new Error("worker unavailable"));
  render(<GenerationProgress />);
  await waitFor(() => expect(mocks.setScreenplayError).toHaveBeenCalledWith("worker unavailable"));
  expect(mocks.toast.error).toHaveBeenCalledWith(expect.stringContaining("worker unavailable"));
});

it("retires the panel's work without touching global handlers when it leaves", async () => {
  const worker = { on: vi.fn(), off: vi.fn(), cancel: vi.fn(), executeScreenplayImages: vi.fn() };
  mocks.initWorker.mockResolvedValueOnce(worker);
  const { unmount } = render(<GenerationProgress />);
  await waitFor(() => expect(worker.executeScreenplayImages).toHaveBeenCalled());
  const options = worker.executeScreenplayImages.mock.calls[0][2];
  expect(options.signal.aborted).toBe(false);
  unmount();
  expect(options.signal.aborted).toBe(true);
  expect(options.isCurrent()).toBe(false);
  expect(worker.on).not.toHaveBeenCalled();
  expect(worker.off).not.toHaveBeenCalled();
  expect(worker.cancel).not.toHaveBeenCalled();
});

it.each([
  { label: "ShotListPanel", Panel: ShotListPanel, buttonName: "批量生成" },
  { label: "ShotGridView", Panel: ShotGridView, buttonName: "批量生成首帧" },
])("$label reports an empty first-frame response as a failure", async ({ Panel, buttonName }) => {
  mocks.toast.success.mockClear();
  mocks.toast.error.mockClear();
  mocks.updateShot.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  render(<Panel onGenerateImage={async () => ""} />);
  fireEvent.click(screen.getByRole("button", { name: buttonName }));
  await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(expect.stringContaining("失败 1")));
  expect(mocks.updateShot).not.toHaveBeenCalled();
  expect(mocks.toast.success).not.toHaveBeenCalled();
});

describe.each([
  { Panel: ShotListPanel, buttonName: "重新生成" },
  { Panel: ShotGridView, buttonName: "重新生成首帧" },
])("$buttonName confirmation", ({ Panel, buttonName }) => {
  let originalShot: Shot;
  beforeEach(() => {
    originalShot = mocks.shots[0];
    mocks.shots[0] = { ...originalShot, imageUrl: "media://old" };
    mocks.updateShot.mockClear();
    vi.spyOn(window, "confirm").mockReturnValue(false);
  });
  afterEach(() => { mocks.shots[0] = originalShot; });

  it.each(["cancel", "approve", "project round trip", "chapter round trip"] as const)(
    "%s only writes for a current, approved batch",
    async (outcome) => {
      const generate = vi.fn(async () => "media://new");
      render(<Panel onGenerateImage={generate} />);
      const button = screen.getByRole("button", { name: buttonName });
      fireEvent.click(button);
      fireEvent.click(button);
      const { current, queue, answer } = useConfirmDialogStore.getState();
      expect(current?.title).toContain("首帧");
      expect(queue).toHaveLength(0);
      expect(generate).not.toHaveBeenCalled();
      await act(async () => {
        if (outcome === "project round trip") {
          for (const id of ["b", "a"]) {
            const previous = { activeProjectId: mocks.activeProjectId };
            mocks.activeProjectId = id;
            mocks.projectListeners.forEach((listener) => listener({ activeProjectId: id }, previous));
          }
        }
        if (outcome === "chapter round trip") {
          useStudioStore.setState({ activeChapterId: "chapter-b" });
          useStudioStore.setState({ activeChapterId: "chapter-a" });
        }
        answer(current!.id, outcome !== "cancel");
      });
      expect(generate).toHaveBeenCalledTimes(outcome === "approve" ? 1 : 0);
      expect(mocks.updateShot).toHaveBeenCalledTimes(outcome === "approve" ? 1 : 0);
    },
  );
});
