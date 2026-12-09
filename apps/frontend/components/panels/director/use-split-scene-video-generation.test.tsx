// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiManager } from "@/lib/ai/ai-manager";
import { useDirectorStore, type SplitScene } from "@/stores/director/director-store";
import { useProjectStore } from "@/stores/project/project-store";

const toast = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() }));
const services = vi.hoisted(() => ({
  featureConfig: vi.fn(),
  featureNotConfiguredMessage: vi.fn(),
  video: vi.fn(),
  convertFrame: vi.fn(),
  saveVideo: vi.fn(),
  extractFrame: vi.fn(),
  persistFrame: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/ai/ai-manager", () => ({ aiManager: services }));
vi.mock("@/stores/director/director-store", async () => ({
  ...(await import("@/stores/director/director-presets")),
  useDirectorStore: (await import("zustand")).create(() => ({ activeProjectId: "a" })),
}));
vi.mock("@/stores/project/project-store", async () => ({
  useProjectStore: (await import("zustand")).create(() => ({ activeProjectId: "a" })),
}));
vi.mock("@/stores/ai/api-config-store", () => ({ useAPIConfigStore: { getState: vi.fn() } }));
vi.mock("@/lib/media/image-storage", () => ({ saveVideoToLocal: services.saveVideo }));
vi.mock("@/lib/ai/video-generator", () => ({
  extractLastFrameFromVideo: services.extractFrame,
  isContentModerationError: () => false,
}));
vi.mock("@/lib/utils/image-persist", () => ({ persistSceneImage: services.persistFrame }));
vi.mock("./storyboard-video-frame-transfer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./storyboard-video-frame-transfer")>()),
  convertStoryboardFrameToHttpUrl: services.convertFrame,
}));

import {
  useSplitSceneVideoGeneration,
  type UseSplitSceneVideoGenerationOptions,
} from "./use-split-scene-video-generation";

function createOptions(
  overrides: Partial<UseSplitSceneVideoGenerationOptions> = {},
): UseSplitSceneVideoGenerationOptions {
  return {
    scenes: [],
    storyboardConfig: { aspectRatio: "16:9", videoResolution: "480p" },
    projectData: null,
    currentStyleId: null,
    concurrency: 1,
    setIsGenerating: vi.fn(),
    setCurrentGeneratingId: vi.fn(),
    updateSplitSceneVideo: vi.fn(),
    updateSplitSceneEndFrame: vi.fn(),
    autoSaveVideoToLibrary: vi.fn(() => "media-1"),
    getCharacterReferenceImages: vi.fn(() => []),
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function readyScene(id: number): SplitScene {
  const scene: Partial<SplitScene> = {
    id,
    videoStatus: "idle",
    imageDataUrl: `https://images.example.test/${id}.png`,
    imageReview: { status: "approved", approvedAt: 0, reasons: [] },
  };
  return scene as SplitScene;
}

describe("useSplitSceneVideoGeneration", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useDirectorStore.setState({ activeProjectId: "a" });
    useProjectStore.setState({ activeProjectId: "a" });
    services.featureConfig.mockReturnValue({
      platform: "memefast", models: ["test"], baseUrl: "https://video.example.test",
      keyManager: { getCurrentKey: () => "test-key" },
    });
    services.convertFrame.mockImplementation(async (url: string) => url);
    services.saveVideo.mockImplementation(async (url: string) => url);
  });

  it("ignores a stop command that owns no running scene", () => {
    const options = createOptions({ scenes: [readyScene(4)] });
    const { result } = renderHook(() => useSplitSceneVideoGeneration(options));

    act(() => result.current.stopVideoGeneration(4));

    expect(options.updateSplitSceneVideo).not.toHaveBeenCalled();
    expect(options.setIsGenerating).not.toHaveBeenCalled();
  });

  it("stops only the selected scene and retains the lock until the rest of the batch finishes", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    services.video.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const options = createOptions({ scenes: [readyScene(0), readyScene(1)], concurrency: 2 });
    const { result } = renderHook(() => useSplitSceneVideoGeneration(options));
    const completion = result.current.generateVideos();
    await waitFor(() => expect(services.video).toHaveBeenCalledTimes(2));
    const [firstCall, secondCall] = services.video.mock.calls;

    act(() => result.current.stopVideoGeneration(0));
    expect(firstCall.at(-1)?.aborted).toBe(true);
    expect(secondCall.at(-1)?.aborted).toBe(false);
    expect(options.updateSplitSceneVideo).toHaveBeenLastCalledWith(0, expect.objectContaining({ videoStatus: "idle" }));
    expect(options.setIsGenerating).not.toHaveBeenCalledWith(false);

    await act(async () => {
      firstCall[5](99);
      first.resolve("late-first.mp4");
    });
    expect(options.autoSaveVideoToLibrary).not.toHaveBeenCalled();
    expect(options.updateSplitSceneVideo).not.toHaveBeenCalledWith(0, { videoProgress: 99 });
    expect(options.setIsGenerating).not.toHaveBeenCalledWith(false);

    await act(async () => {
      second.resolve("second.mp4");
      await completion;
    });
    expect(options.autoSaveVideoToLibrary).toHaveBeenCalledWith(1, "second.mp4", expect.any(String), 5);
    expect(options.setIsGenerating).toHaveBeenLastCalledWith(false);
  });

  it("cancels the captured project before rehydration and ignores writes from the old batch", async () => {
    const transfer = deferred<string>();
    services.convertFrame.mockReturnValueOnce(transfer.promise);
    const writes = vi.fn();
    const options = createOptions({
      scenes: [readyScene(0), readyScene(1)],
      updateSplitSceneVideo: (id, update) => writes(useDirectorStore.getState().activeProjectId, id, update),
    });
    const { result } = renderHook(() => useSplitSceneVideoGeneration(options));
    const completion = result.current.generateVideos();
    await waitFor(() => expect(services.convertFrame).toHaveBeenCalledTimes(1));

    act(() => {
      useProjectStore.setState({ activeProjectId: "b" });
      useDirectorStore.setState({ activeProjectId: "b" });
    });
    expect(writes).toHaveBeenLastCalledWith("a", 0, expect.objectContaining({ videoStatus: "idle" }));
    expect(options.setIsGenerating).toHaveBeenLastCalledWith(false);

    await act(async () => {
      transfer.resolve("https://images.example.test/late.png");
      await completion;
    });
    expect(services.video).not.toHaveBeenCalled();
    expect(services.convertFrame).toHaveBeenCalledTimes(1);
    expect(writes).not.toHaveBeenCalledWith("b", expect.anything(), expect.anything());
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("continues a batch without waiting for a stopped scene's uncancellable frame preparation", async () => {
    const first = deferred<string>();
    services.convertFrame.mockReturnValueOnce(first.promise);
    services.video.mockResolvedValue("second.mp4");
    const options = createOptions({ scenes: [readyScene(0), readyScene(1)] });
    const { result } = renderHook(() => useSplitSceneVideoGeneration(options));
    const completion = result.current.generateVideos();
    await waitFor(() => expect(services.convertFrame).toHaveBeenCalledTimes(1));

    act(() => result.current.stopVideoGeneration(0));
    await waitFor(() => expect(options.autoSaveVideoToLibrary).toHaveBeenCalledWith(1, "second.mp4", expect.any(String), 5));
    await completion;
    expect(options.setIsGenerating).toHaveBeenLastCalledWith(false);
    await act(async () => first.resolve("https://images.example.test/late.png"));
    expect(services.video).toHaveBeenCalledTimes(1);
  });

  it("keeps a replacement project's same-number job and lock when the old local save settles", async () => {
    const oldSave = deferred<string>();
    const newVideo = deferred<string>();
    services.video.mockResolvedValueOnce("old.mp4").mockReturnValueOnce(newVideo.promise);
    services.saveVideo.mockReturnValueOnce(oldSave.promise);
    const writes = vi.fn();
    const options = createOptions({
      scenes: [readyScene(0)],
      updateSplitSceneVideo: (id, update) => writes(useDirectorStore.getState().activeProjectId, id, update),
    });
    const { result } = renderHook(() => useSplitSceneVideoGeneration(options));
    const staleStop = result.current.stopVideoGeneration;
    const oldJob = result.current.generateSingleVideo(0);
    await waitFor(() => expect(services.saveVideo).toHaveBeenCalledTimes(1));

    act(() => {
      useProjectStore.setState({ activeProjectId: "b" });
      useDirectorStore.setState({ activeProjectId: "b" });
    });
    const newJob = result.current.generateSingleVideo(0);
    await waitFor(() => expect(services.video).toHaveBeenCalledTimes(2));
    act(() => staleStop(0));
    await act(async () => {
      oldSave.resolve("late-old.mp4");
      await oldJob;
    });
    expect(services.video.mock.calls[1].at(-1)?.aborted).toBe(false);
    expect(options.autoSaveVideoToLibrary).not.toHaveBeenCalled();
    expect(options.setIsGenerating).toHaveBeenLastCalledWith(true);

    await act(async () => {
      newVideo.resolve("new.mp4");
      await newJob;
    });
    expect(writes).toHaveBeenLastCalledWith("b", 0, expect.objectContaining({ videoStatus: "completed", videoUrl: "new.mp4" }));
  });

  it("does not persist a trailing frame that returns after switching projects", async () => {
    const extraction = deferred<string>();
    services.video.mockResolvedValue("selected.mp4");
    services.extractFrame.mockReturnValue(extraction.promise);
    const options = createOptions({ scenes: [{ ...readyScene(0), needsEndFrame: true }] });
    const { result } = renderHook(() => useSplitSceneVideoGeneration(options));
    await act(() => result.current.generateSingleVideo(0));
    expect(services.extractFrame).toHaveBeenCalledWith("selected.mp4", 0.1);

    await act(async () => {
      useProjectStore.setState({ activeProjectId: "b" });
      useDirectorStore.setState({ activeProjectId: "b" });
      extraction.resolve("late-tail");
    });
    expect(services.persistFrame).not.toHaveBeenCalled();
    expect(options.updateSplitSceneEndFrame).not.toHaveBeenCalled();
  });

  it("rejects an empty batch before configuring or changing generation state", async () => {
    const options = createOptions();
    const { result } = renderHook(() => useSplitSceneVideoGeneration(options));

    await act(async () => result.current.generateVideos());

    expect(toast.error).toHaveBeenCalledWith("没有可生成的分镜");
    expect(options.setIsGenerating).not.toHaveBeenCalled();
    expect(options.updateSplitSceneVideo).not.toHaveBeenCalled();
  });

  it("keeps a scene untouched when video generation is not configured", async () => {
    const featureConfig = vi.spyOn(aiManager, "featureConfig").mockReturnValue(null);
    const featureMessage = vi.spyOn(aiManager, "featureNotConfiguredMessage").mockReturnValue("视频生成未配置");
    const options = createOptions({ scenes: [{ id: 0 } as SplitScene] });
    const { result } = renderHook(() => useSplitSceneVideoGeneration(options));

    await act(async () => result.current.generateSingleVideo(0));

    expect(toast.error).toHaveBeenCalledWith("视频生成未配置");
    expect(options.setIsGenerating).not.toHaveBeenCalled();
    expect(options.updateSplitSceneVideo).not.toHaveBeenCalled();
    featureConfig.mockRestore();
    featureMessage.mockRestore();
  });
});
