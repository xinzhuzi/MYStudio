// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { SplitScene } from "@/stores/director/director-store";
import type { ShotGroup } from "@/stores/sclass/sclass-store";
import { usePreviewStore } from "@/stores/playback/preview-store";
import { SClassSceneCard } from "./sclass-scene-card";
import { ExtendEditDialog } from "./extend-edit-dialog";
import { useSClassScenesGeneration } from "./sclass-scenes-generation";
import { createSClassSingleVideoGenerator, createSClassVideoRequests } from "./sclass-single-video-generation";

afterEach(cleanup);

const videoMocks = vi.hoisted(() => ({
  video: vi.fn(),
  saveVideoToLocal: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  info: vi.fn(),
  imageGrid: vi.fn<(request: { signal?: AbortSignal }) => Promise<{ imageUrl: string }>>(),
  persistImage: vi.fn(),
}));

vi.mock("@/lib/ai/ai-manager", () => ({
  aiManager: {
    featureConfig: () => ({
      platform: "openai",
      models: ["example-video"],
      baseUrl: "https://example.test",
      keyManager: { getCurrentKey: () => "test-key" },
    }),
    video: videoMocks.video,
    imageGrid: videoMocks.imageGrid,
  },
}));
vi.mock("@/lib/ai/video-generator", () => ({
  convertToHttpUrl: async (url: string) => url,
  extractLastFrameFromVideo: vi.fn(),
  isContentModerationError: vi.fn(() => false),
}));
vi.mock("@/lib/generation/prompt-builder", () => ({ buildVideoPrompt: () => "video prompt" }));
vi.mock("@/lib/media/image-storage", () => ({
  readImageAsBase64: vi.fn(),
  saveVideoToLocal: videoMocks.saveVideoToLocal,
}));
vi.mock("@/lib/utils/image-persist", () => ({ persistSceneImage: videoMocks.persistImage }));
vi.mock("sonner", () => ({
  toast: { error: videoMocks.error, success: videoMocks.success, info: videoMocks.info },
}));

vi.mock("@/stores/sclass/sclass-store", () => ({
  useSClassStore: () => ({ addShotGroup: vi.fn(), updateShotGroup: vi.fn() }),
}));

const sourceGroup = {
  id: "source",
  name: "来源",
  sceneIds: [1],
  sortIndex: 0,
  videoUrl: "https://example.test/source.mp4",
} as ShotGroup;

it("keeps the dialog open on pending and failed submissions, then closes after success", async () => {
  let finish!: (ok: boolean) => void;
  const submit = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; }));
  const onOpenChange = vi.fn();
  render(
    <ExtendEditDialog open mode="extend" sourceGroup={sourceGroup} onConfirm={submit} onOpenChange={onOpenChange} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "确认延长" }));
  expect(onOpenChange).not.toHaveBeenCalled();
  expect((screen.getByRole("button", { name: "取消" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(onOpenChange).not.toHaveBeenCalled();
  await act(async () => finish(false));
  expect(onOpenChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认延长" }));
  await act(async () => finish(true));
  expect(submit.mock.calls).toHaveLength(2);
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

function setupSingleVideo(imageDataUrl: string) {
  const scene: SplitScene = {
    id: 0,
    sceneName: "测试分镜",
    sceneLocation: "",
    imageDataUrl,
    imageHttpUrl: null,
    width: 0,
    height: 0,
    imagePrompt: "",
    imagePromptZh: "",
    imageStatus: "idle",
    imageProgress: 0,
    imageError: null,
    imageReview: { status: "approved", approvedAt: 1, reasons: [] },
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
    duration: 5,
    characterIds: [],
    emotionTags: [],
    dialogue: "",
    actionSummary: "",
    cameraMovement: "",
    soundEffectText: "",
    shotSize: null,
    ambientSound: "",
    soundEffects: [],
    row: 0,
    col: 0,
    sourceRect: { x: 0, y: 0, width: 0, height: 0 },
  };
  const setVideoBusy = vi.fn();
  const videoRequests = createSClassVideoRequests(() => true, vi.fn(), setVideoBusy);
  videoRequests.activate();
  const updateSplitSceneVideo = vi.fn();
  const autoSaveVideoToLibrary = vi.fn();
  const generate = createSClassSingleVideoGenerator({
    scenes: [scene],
    storyboardConfig: { aspectRatio: "16:9", videoResolution: "480p" },
    projectData: null,
    currentStyleId: "ink",
    updateSplitSceneVideo,
    updateSplitSceneEndFrame: vi.fn(),
    autoSaveVideoToLibrary,
    getCharacterReferenceImages: () => [],
    videoRequests,
  });
  return { scene, generate, videoRequests, setVideoBusy, updateSplitSceneVideo, autoSaveVideoToLibrary };
}

it("offers a native, focusable Sclass video preview without changing the media URL", () => {
  const { scene } = setupSingleVideo("");
  const videoUrl = "https://example.test/scene.mp4";
  const noop = vi.fn();
  try {
    render(<SClassSceneCard
      scene={{ ...scene, videoStatus: "completed", videoUrl }}
      onUpdateImagePrompt={noop} onUpdateVideoPrompt={noop} onUpdateEndFramePrompt={noop}
      onUpdateNeedsEndFrame={noop} onUpdateEndFrame={noop} onUpdateCharacters={noop}
      onUpdateEmotions={noop} onUpdateShotSize={noop} onUpdateDuration={noop}
      onUpdateAmbientSound={noop} onUpdateSoundEffects={noop} onDelete={noop}
    />);
    const preview = screen.getByRole("button", { name: "预览分镜 1 视频" });
    expect(preview.tagName).toBe("BUTTON");
    preview.focus();
    expect(document.activeElement).toBe(preview);
    fireEvent.click(preview);
    expect(usePreviewStore.getState().previewItem).toMatchObject({ type: "video", url: videoUrl });
  } finally {
    usePreviewStore.setState(usePreviewStore.getInitialState(), true);
  }
});

it("unlocks a reviewed scene without a first frame", async () => {
  const { generate, setVideoBusy, updateSplitSceneVideo } = setupSingleVideo("");
  await generate(0);
  expect(updateSplitSceneVideo).toHaveBeenLastCalledWith(0, { videoStatus: "idle", videoProgress: 0 });
  expect(videoMocks.error).toHaveBeenCalledWith(expect.stringContaining("没有首帧"));
  expect(setVideoBusy).toHaveBeenLastCalledWith(false);
});

it("passes the per-shot abort signal to the provider and discards a late result", async () => {
  let complete!: (url: string) => void;
  let providerStarted!: () => void;
  const started = new Promise<void>((resolve) => { providerStarted = resolve; });
  videoMocks.video.mockImplementationOnce(() => {
    providerStarted();
    return new Promise<string>((resolve) => { complete = resolve; });
  });
  const { generate, videoRequests, setVideoBusy, updateSplitSceneVideo, autoSaveVideoToLibrary } =
    setupSingleVideo("https://example.test/first-frame.png");
  const generating = generate(0);
  await started;
  const signal: AbortSignal = videoMocks.video.mock.lastCall?.at(-1);
  expect(signal).toBeInstanceOf(AbortSignal);
  expect(videoRequests.cancelScene(0)).toBe(true);
  complete("https://example.test/late-video.mp4");
  await generating;
  expect(signal.aborted).toBe(true);
  expect(videoMocks.saveVideoToLocal).not.toHaveBeenCalled();
  expect(autoSaveVideoToLibrary).not.toHaveBeenCalled();
  expect(updateSplitSceneVideo).not.toHaveBeenCalledWith(0, expect.objectContaining({ videoStatus: "completed" }));
  expect(videoMocks.success).not.toHaveBeenCalled();
  expect(setVideoBusy).toHaveBeenLastCalledWith(false);
});

function setupFrameGeneration() {
  videoMocks.imageGrid.mockReset();
  videoMocks.success.mockClear();
  videoMocks.persistImage.mockImplementation(async (url: string) => ({
    localPath: `local-image://${new URL(url).pathname.slice(1)}`,
    httpUrl: url,
  }));
  const scenes = [6, 9].map((id) => ({
    id,
    imagePrompt: `First frame ${id}`,
    endFramePrompt: `End frame ${id}`,
    width: 1920,
    height: 1080,
  }) as SplitScene);
  const effects = {
    updateSplitSceneImage: vi.fn(),
    updateSplitSceneImageStatus: vi.fn(),
    updateSplitSceneEndFrame: vi.fn(),
    updateSplitSceneEndFrameStatus: vi.fn(),
    autoSaveImageToLibrary: vi.fn(),
    addMediaFromUrl: vi.fn(),
    resetCancelledFrame: vi.fn(),
  };
  const ctx: Parameters<typeof useSClassScenesGeneration>[0] = {
    ...effects,
    splitScenes: scenes,
    storyboardConfig: { aspectRatio: "16:9", resolution: "2K" },
    storyboardImage: null,
    defaultAspectRatio: "16:9",
    defaultResolution: "2K",
    currentStyleId: "",
    getStylePrompt: () => "",
    getStyleNegativePrompt: () => "",
    getCharacterReferenceImages: () => [],
    setIsMergedRunning: vi.fn(),
    startMergedGeneration: vi.fn(),
    finishMergedGeneration: vi.fn(),
    mergedAbortRef: { current: false },
    getImageFolderId: () => "frame-folder",
    mediaProjectId: "project-a",
    setLastGridImage: vi.fn(),
    isFrameScopeCurrent: () => true,
  };
  const hook = renderHook((mediaProjectId: string) => useSClassScenesGeneration({
    ...ctx,
    mediaProjectId,
  }), { initialProps: "project-a" });
  return { ...hook, ...effects };
}

function deferFrameResponse() {
  let resolve!: (response: { imageUrl: string }) => void;
  const response = new Promise<{ imageUrl: string }>((done) => { resolve = done; });
  videoMocks.imageGrid.mockImplementationOnce(() => response);
  return (name: string) => resolve({ imageUrl: `https://example.test/${name}.png` });
}

it("stops only the requested frame and discards its late result without unlocking a restart", async () => {
  const frames = setupFrameGeneration();
  const finishOldFirst = deferFrameResponse();
  const finishEnd = deferFrameResponse();
  const finishOtherShot = deferFrameResponse();
  const finishNewFirst = deferFrameResponse();
  const runs: Promise<void>[] = [];
  act(() => { runs.push(frames.result.current.handleGenerateSingleImage(6)); });
  await waitFor(() => expect(videoMocks.imageGrid).toHaveBeenCalledTimes(1));
  const first = videoMocks.imageGrid.mock.calls[0][0].signal;
  expect(first).toBeInstanceOf(AbortSignal);
  act(() => {
    runs.push(frames.result.current.handleGenerateSingleImage(6));
    runs.push(frames.result.current.handleGenerateEndFrameImage(6));
    runs.push(frames.result.current.handleGenerateSingleImage(9));
  });
  await waitFor(() => expect(videoMocks.imageGrid).toHaveBeenCalledTimes(3));
  const end = videoMocks.imageGrid.mock.calls[1][0].signal;
  const otherShot = videoMocks.imageGrid.mock.calls[2][0].signal;
  const controls = frames.result.current;
  act(() => {
    expect(controls.stopFrameGeneration("first", 6)).toBe(true);
    expect(controls.stopFrameGeneration("first", 6)).toBe(false);
    runs.push(frames.result.current.handleGenerateSingleImage(6));
  });
  await waitFor(() => expect(videoMocks.imageGrid).toHaveBeenCalledTimes(4));
  const restarted = videoMocks.imageGrid.mock.calls[3][0].signal;
  expect(first?.aborted).toBe(true);
  expect(end?.aborted).toBe(false);
  expect(otherShot?.aborted).toBe(false);
  expect(restarted?.aborted).toBe(false);
  expect(frames.resetCancelledFrame).toHaveBeenCalledWith("project-a", "first", 6);

  await act(async () => {
    finishOldFirst("late-first");
    await runs[0];
  });
  expect(frames.updateSplitSceneImage).not.toHaveBeenCalled();
  expect(frames.autoSaveImageToLibrary).not.toHaveBeenCalled();
  expect(videoMocks.success).not.toHaveBeenCalled();
  expect(frames.result.current.isFrameGenerating).toBe(true);

  act(() => { expect(controls.stopFrameGeneration("end", 6)).toBe(true); });
  expect(end?.aborted).toBe(true);
  expect(restarted?.aborted).toBe(false);
  await act(async () => {
    finishEnd("late-end");
    finishOtherShot("other-shot");
    finishNewFirst("new-first");
    await Promise.all(runs);
  });
  expect(frames.updateSplitSceneEndFrame).not.toHaveBeenCalled();
  expect(frames.addMediaFromUrl).not.toHaveBeenCalled();
  expect(frames.updateSplitSceneImage.mock.calls.map((args) => args.slice(0, 2))).toEqual([
    [9, "local-image://other-shot.png"], [6, "local-image://new-first.png"],
  ]);
  expect(frames.result.current.isFrameGenerating).toBe(false);
});

it("aborts frame requests on project change and unmount without committing late responses", async () => {
  const frames = setupFrameGeneration();
  const finishFirst = deferFrameResponse();
  const finishEnd = deferFrameResponse();
  let firstRun!: Promise<void>;
  let endRun!: Promise<void>;
  act(() => { firstRun = frames.result.current.handleGenerateSingleImage(6); });
  await waitFor(() => expect(videoMocks.imageGrid).toHaveBeenCalledTimes(1));
  const first = videoMocks.imageGrid.mock.calls[0][0].signal;
  frames.rerender("project-b");
  expect(first?.aborted).toBe(true);
  expect(frames.result.current.isFrameGenerating).toBe(false);
  act(() => { endRun = frames.result.current.handleGenerateEndFrameImage(6); });
  await waitFor(() => expect(videoMocks.imageGrid).toHaveBeenCalledTimes(2));
  const end = videoMocks.imageGrid.mock.calls[1][0].signal;
  frames.unmount();
  expect(end?.aborted).toBe(true);
  expect(frames.resetCancelledFrame.mock.calls).toEqual([
    ["project-a", "first", 6], ["project-b", "end", 6],
  ]);
  await act(async () => {
    finishFirst("old-project");
    finishEnd("unmounted");
    await Promise.all([firstRun, endRun]);
  });
  expect(frames.updateSplitSceneImage).not.toHaveBeenCalled();
  expect(frames.updateSplitSceneEndFrame).not.toHaveBeenCalled();
  expect(frames.autoSaveImageToLibrary).not.toHaveBeenCalled();
  expect(frames.addMediaFromUrl).not.toHaveBeenCalled();
  expect(videoMocks.success).not.toHaveBeenCalled();
});
