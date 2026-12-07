// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDirectorStore, type SplitScene } from "@/stores/director/director-store";
import { useAPIConfigStore } from "@/stores/ai/api-config-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useSClassStore } from "@/stores/sclass/sclass-store";
import { SClassScenes } from "./sclass-scenes";
import type { SClassEditingPanel } from "./sclass-editing-panel";
import type { SClassSceneCard } from "./sclass-scene-card";

const mocks = vi.hoisted(() => ({
  video: vi.fn(),
  saveVideo: vi.fn(),
  saveToLibrary: vi.fn(),
  generateGroups: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  readDirector: vi.fn<() => string | null>(),
  writeDirector: vi.fn<(value: string) => void>(),
}));

vi.mock("@/lib/storage/project-storage", () => ({
  createProjectScopedStorage: (name: string) => ({
    getItem: () => name === "director" ? mocks.readDirector() ?? null : null,
    setItem: (_key: string, value: string) => { if (name === "director") mocks.writeDirector(value); },
    removeItem: () => {},
  }),
}));
vi.mock("@/lib/ai/ai-manager", () => ({
  aiManager: {
    featureConfig: () => ({
      platform: "openai",
      models: ["test-video"],
      baseUrl: "https://example.test",
      keyManager: { getCurrentKey: () => "test-key" },
    }),
    video: mocks.video,
  },
}));
vi.mock("@/lib/ai/video-generator", () => ({
  convertToHttpUrl: async (url: string) => url,
  extractLastFrameFromVideo: vi.fn(),
  isContentModerationError: () => false,
}));
vi.mock("@/lib/media/image-storage", () => ({
  saveVideoToLocal: mocks.saveVideo,
  readImageAsBase64: vi.fn(),
}));
vi.mock("@/components/features/storyboard/use-storyboard-media-library", () => ({
  useStoryboardMediaLibrary: () => ({ saveVideo: mocks.saveToLibrary }),
}));
vi.mock("sonner", () => ({
  toast: { success: mocks.success, error: mocks.error, info: vi.fn(), warning: vi.fn() },
}));
vi.mock("./use-sclass-generation", () => ({
  useSClassGeneration: () => ({ generateAllGroups: mocks.generateGroups }),
}));
vi.mock("./sclass-editing-panel", () => ({
  SClassEditingPanel: (props: ComponentProps<typeof SClassEditingPanel>) => (
    <>
      <button type="button" disabled={props.isGenerating} onClick={props.onGenerateVideos}>Batch</button>
      <button type="button" onClick={props.onGenerateGroupVideos}>Group</button>
      {props.scenes.map(props.renderSceneCard)}
    </>
  ),
}));
vi.mock("./sclass-scene-card", () => ({
  SClassSceneCard: (props: ComponentProps<typeof SClassSceneCard>) => (
    <>
      <button type="button" disabled={props.isGeneratingAny} onClick={() => props.onGenerateVideo?.(props.scene.id)}>
        {`Generate ${props.scene.id}`}
      </button>
      {(props.scene.videoStatus === "generating" || props.scene.videoStatus === "uploading") && (
        <button type="button" onClick={() => props.onStopVideoGeneration?.(props.scene.id)}>
          {`Stop ${props.scene.id}`}
        </button>
      )}
    </>
  ),
}));

function scene(id: number): SplitScene {
  return {
    id,
    sceneName: `Shot ${id}`,
    sceneLocation: "",
    imageDataUrl: `https://example.test/frame-${id}.png`,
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
    videoPrompt: `Test prompt ${id}`,
    videoPromptZh: "",
    videoStatus: "idle",
    videoProgress: 0,
    videoError: null,
    videoUrl: null,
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
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function shot(projectId: "a" | "b", id = 1) {
  return useDirectorStore.getState().projects[projectId].splitScenes.find((item) => item.id === id);
}

function openProject(projectId: "a" | "b") {
  useProjectStore.setState({ activeProjectId: projectId });
  useDirectorStore.getState().setActiveProjectId(projectId);
}

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>("button", { name });
}

beforeEach(() => {
  vi.clearAllMocks();
  useProjectStore.setState({ activeProjectId: "a" });
  const base = useDirectorStore.getState().getProjectData("a");
  useDirectorStore.setState({
    activeProjectId: "a",
    projects: {
      a: { ...base, storyboardStatus: "editing", splitScenes: [scene(1), scene(2), scene(3)] },
      b: { ...base, storyboardStatus: "editing", splitScenes: [scene(1)] },
    },
  });
  useAPIConfigStore.setState({ concurrency: 2 });
  useSClassStore.getState().setActiveProjectId("a");
  mocks.saveVideo.mockImplementation(async (url: string) => url);
  mocks.saveToLibrary.mockReturnValue("fresh-media-id");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("resets only the originating shot across A to B to A and ignores the old request after restart", async () => {
  const old = deferred<string>();
  const fresh = deferred<string>();
  mocks.video.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  render(<SClassScenes />);
  fireEvent.click(button("Generate 1"));
  await waitFor(() => expect(mocks.video).toHaveBeenCalledTimes(1));
  const [oldArgs] = mocks.video.mock.calls;
  const oldSignal: AbortSignal = oldArgs.at(-1);
  expect(shot("a")?.videoStatus).toBe("generating");

  act(() => openProject("b"));
  expect(oldSignal.aborted).toBe(true);
  expect(shot("a")).toMatchObject({ videoStatus: "idle", videoProgress: 0, videoError: "用户已取消" });
  expect(shot("b")).toEqual(scene(1));
  expect(button("Batch").disabled).toBe(false);

  act(() => openProject("a"));
  fireEvent.click(button("Generate 1"));
  await waitFor(() => expect(mocks.video).toHaveBeenCalledTimes(2));
  await act(async () => {
    oldArgs[5](95);
    old.resolve("https://example.test/late.mp4");
  });
  expect(shot("a")).toMatchObject({ videoStatus: "generating", videoProgress: 20, videoUrl: null });
  expect(button("Batch").disabled).toBe(true);
  expect(mocks.saveVideo).not.toHaveBeenCalled();
  expect(mocks.saveToLibrary).not.toHaveBeenCalled();
  expect(mocks.success).not.toHaveBeenCalled();

  await act(async () => fresh.resolve("https://example.test/fresh.mp4"));
  expect(shot("a")).toMatchObject({ videoStatus: "completed", videoMediaId: "fresh-media-id" });
  expect(button("Batch").disabled).toBe(false);
});

it("stops one legacy batch shot without cancelling its peers or releasing group generation", async () => {
  const poll = deferred<Response>();
  const second = deferred<Response>();
  const third = deferred<Response>();
  const group = deferred<void>();
  const fetchVideo = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ taskId: "shot-1" }))
    .mockReturnValueOnce(second.promise)
    .mockReturnValueOnce(poll.promise)
    .mockReturnValueOnce(third.promise);
  vi.stubGlobal("fetch", fetchVideo);
  mocks.generateGroups.mockReturnValueOnce(group.promise);
  render(<SClassScenes />);
  fireEvent.click(button("Batch"));
  await waitFor(() => expect(fetchVideo).toHaveBeenCalledTimes(3));
  fireEvent.click(button("Group"));
  fireEvent.click(button("Stop 1"));
  expect(shot("a")).toMatchObject({ videoStatus: "idle", videoProgress: 0, videoError: "用户已取消" });
  const firstSignal = fetchVideo.mock.calls[0][1]?.signal;
  expect(firstSignal?.aborted).toBe(true);
  expect(fetchVideo.mock.calls[1][1]?.signal?.aborted).toBe(false);
  expect(fetchVideo.mock.calls[2][1]?.signal).toBe(firstSignal);
  expect(button("Batch").disabled).toBe(true);

  await act(async () => second.resolve(Response.json({ status: "completed", videoUrl: "https://example.test/second.mp4" })));
  await waitFor(() => expect(fetchVideo).toHaveBeenCalledTimes(4));
  await act(async () => poll.resolve(Response.json({ status: "completed", videoUrl: "https://example.test/late.mp4" })));
  expect(shot("a")).toMatchObject({ videoStatus: "idle", videoUrl: null });
  expect(shot("a", 2)?.videoUrl).toBe("https://example.test/second.mp4");
  expect(button("Batch").disabled).toBe(true);

  await act(async () => third.resolve(Response.json({ status: "completed", videoUrl: "https://example.test/third.mp4" })));
  expect(shot("a", 3)?.videoUrl).toBe("https://example.test/third.mp4");
  expect(mocks.success).not.toHaveBeenCalledWith("所有视频生成完成！");
  expect(mocks.error).not.toHaveBeenCalled();
  expect(button("Batch").disabled).toBe(true);
  await act(async () => group.resolve());
  expect(button("Batch").disabled).toBe(false);
});

it("invalidates the pending library commit even when project switches are batched into one render", async () => {
  const savedFile = deferred<string>();
  mocks.video.mockResolvedValueOnce("https://example.test/source.mp4");
  mocks.saveVideo.mockReturnValueOnce(savedFile.promise);
  render(<SClassScenes />);
  fireEvent.click(button("Generate 1"));
  await waitFor(() => expect(mocks.saveVideo).toHaveBeenCalledTimes(1));
  const signal: AbortSignal = mocks.video.mock.lastCall?.at(-1);

  act(() => {
    openProject("b");
    openProject("a");
  });
  expect(signal.aborted).toBe(true);
  expect(shot("a")).toMatchObject({ videoStatus: "idle", videoProgress: 0, videoUrl: null });
  expect(shot("b")).toEqual(scene(1));
  expect(button("Batch").disabled).toBe(false);

  await act(async () => savedFile.resolve("local-video://late.mp4"));
  expect(shot("a")).toMatchObject({ videoStatus: "idle", videoUrl: null });
  expect(mocks.saveToLibrary).not.toHaveBeenCalled();
  expect(mocks.success).not.toHaveBeenCalled();
});

it("drops queued legacy shots after switching projects", async () => {
  const first = deferred<Response>();
  const second = deferred<Response>();
  const fetchVideo = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  vi.stubGlobal("fetch", fetchVideo);
  render(<SClassScenes />);
  fireEvent.click(button("Batch"));
  await waitFor(() => expect(fetchVideo).toHaveBeenCalledTimes(2));

  act(() => openProject("b"));
  expect(fetchVideo.mock.calls.map(([, init]) => init?.signal?.aborted)).toEqual([true, true]);
  expect([shot("a")?.videoStatus, shot("a", 2)?.videoStatus, shot("a", 3)?.videoStatus]).toEqual([
    "idle", "idle", "idle",
  ]);
  expect(shot("b")).toEqual(scene(1));
  expect(button("Batch").disabled).toBe(false);
  await act(async () => {
    first.resolve(Response.json({ status: "completed", videoUrl: "https://example.test/late.mp4" }));
    second.resolve(Response.json({ taskId: "late" }));
  });
  expect(fetchVideo).toHaveBeenCalledTimes(2);
  expect(mocks.success).not.toHaveBeenCalled();
  expect(shot("b")).toEqual(scene(1));
});

it("persists the originating reset before the director store switches, so rehydration cannot restore a stuck shot", async () => {
  const old = deferred<string>();
  mocks.video.mockReturnValueOnce(old.promise);
  render(<SClassScenes />);
  fireEvent.click(button("Generate 1"));
  await waitFor(() => expect(mocks.video).toHaveBeenCalledTimes(1));
  const signal: AbortSignal = mocks.video.mock.lastCall?.at(-1);

  act(() => { void useProjectStore.setState({ activeProjectId: "b" }); });
  expect(useDirectorStore.getState().activeProjectId).toBe("a");
  expect(signal.aborted).toBe(true);
  const saved = mocks.writeDirector.mock.lastCall?.[0];
  expect(JSON.parse(saved ?? "null")).toMatchObject({
    state: { activeProjectId: "a", projectData: { splitScenes: [
      { videoStatus: "idle", videoProgress: 0, videoError: "用户已取消" },
      { videoStatus: "idle" },
      { videoStatus: "idle" },
    ] } },
  });

  act(() => openProject("b"));
  mocks.readDirector.mockReturnValueOnce(saved ?? null);
  await act(async () => {
    useProjectStore.setState({ activeProjectId: "a" });
    await useDirectorStore.persist.rehydrate();
    old.resolve("https://example.test/late.mp4");
  });
  expect(shot("a")).toMatchObject({ videoStatus: "idle", videoUrl: null });
  expect(shot("b")).toEqual(scene(1));
  expect(mocks.saveToLibrary).not.toHaveBeenCalled();
});
