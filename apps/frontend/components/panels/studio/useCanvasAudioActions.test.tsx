// @vitest-environment jsdom
// 第五期第二段 WP-3(1210):画布音频动作 React 钩的例——在途锁、起了就走、项目章切换停写、写前重读、
// 分镜音效与章音频写在途互斥(施工案 RED ⑨⑩⑪⑫⑯⑰)。机器例只用夹具与替身,不碰真盘、不起应用。
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import { useCanvasAudioActions } from "./useCanvasAudioActions";
import { buildChapterAudioPanelState } from "./canvas-audio-hooks";
import { bgmBatchInitialState } from "./bgm-batch";
import { bgmScoreInitialState } from "./bgm-score";
import { bgmCoverInitialState } from "./bgm-cover";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import type { StoryboardItem } from "@/types/studio";
import type { RemotionChapterManifestV2, RemotionRenderJobV1 } from "@/types/remotion-workspace";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(), content: vi.fn(), persist: vi.fn(), persistVideos: vi.fn(), readAudio: vi.fn(), request: vi.fn(),
  sfxReady: vi.fn(), sfxMissing: vi.fn(), fingerprint: vi.fn(), bindingFingerprint: vi.fn(),
}));
vi.mock("@/lib/comfyui/comfy/comfy-execute", () => ({
  runComfyExecute: mocks.execute, persistComfyAudio: mocks.persist, comfyImageUrlToB64: mocks.readAudio,
  persistComfyVideosFromResult: mocks.persistVideos,
}));
vi.mock("@/lib/comfyui/comfy/comfy-workflow-library", () => ({
  getComfyWorkflowLibraryTransport: () => ({ content: mocks.content }),
}));
// 取件路由替身:comfySidecarRequest 换成可控桩,同件其余导出(含类型)照旧
vi.mock("@/lib/comfyui/comfy/comfy-sidecar-bridge", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()), comfySidecarRequest: mocks.request,
}));
vi.mock("@/lib/sfx/sfx-generation-precheck", () => ({ checkSfxModelReady: mocks.sfxReady, notifySfxModelMissing: mocks.sfxMissing }));
vi.mock("@/lib/studio/remotion/remotion-audio-fingerprint", () => ({
  createRemotionChapterManifestFingerprint: mocks.fingerprint,
  createRemotionAudioBindingFingerprint: mocks.bindingFingerprint,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const SHOT = { id: "shot-1", episodeId: "chapter-a", index: 1, outputVersion: 1, state: "ready", stale: false } as unknown as StoryboardItem;
const SAVE_ID = "a".repeat(32);
const workflow = JSON.stringify({ "22": { class_type: "YuE2GenerateMusic", inputs: { seed: 42 } } });
const audio = { audios: [{ b64: "QUJD", filename: "song.flac" }] };
const saved = { filePath: "/project-a/song.flac", url: "project-file://project-a/media/audio/song.flac" };
const importResult = {
  durationUs: 1_000_000,
  source: { kind: "project-file" as const, projectId: "project-a", relativePath: "remotion/audio/song.flac", contentSha256: "a".repeat(64) },
};
const chapterStash = { projectId: "project-a", episodeId: "chapter-a", mode: "single", style: "calm guzheng", lyrics: "" };
const shotStash = { projectId: "project-a", episodeId: "chapter-a", shotId: "shot-1", prompt: "短促的呼啸声", seed: 42, seconds: 2 };

function manifest(): RemotionChapterManifestV2 {
  return {
    projectId: "project-a", chapterId: "chapter-a", revision: 7, sharedAudioBindings: [],
    shots: [{ shotId: "shot-1", revision: 1, audioBindings: [] }],
  } as unknown as RemotionChapterManifestV2;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

let current: RemotionChapterManifestV2;
let read: Mock<(...args: any[]) => any>;
let importAudio: Mock<(...args: any[]) => any>;
let write: Mock<(...args: any[]) => any>;
let closeSession: Mock<(...args: any[]) => any>;
let picker: Mock<() => Promise<string | null>>;
let retry: Mock<(...args: any[]) => any>;
let cancel: Mock<(...args: any[]) => any>;
let queueGet: Mock<(...args: any[]) => any>;
let sfxGenerate: Mock<(...args: any[]) => any>;
let jobListener: ((notification: unknown) => void) | undefined;
let updateStoryboard: Mock<(shotId: string, patch: Partial<StoryboardItem>) => void>;
const originalUpdate = useStudioStore.getState().updateStoryboard;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.content.mockResolvedValue(workflow);
  mocks.execute.mockResolvedValue(audio);
  mocks.persist.mockResolvedValue(saved);
  mocks.persistVideos.mockResolvedValue({ persisted: 0, failed: 0 });
  mocks.readAudio.mockResolvedValue("QUJD");
  mocks.fingerprint.mockResolvedValue("f".repeat(64));
  mocks.bindingFingerprint.mockResolvedValue("b".repeat(64));
  mocks.sfxReady.mockResolvedValue("ready");
  mocks.request.mockImplementation(async (method: string, path: string) => {
    if (method === "GET" && path === "/comfy/bridge/stage/chapter-audio") return { ...chapterStash };
    if (method === "GET" && path === "/comfy/bridge/stage/shot-sfx") return { ...shotStash };
    throw new Error(`未预期的暂存请求 ${method} ${path}`);
  });
  updateStoryboard = vi.fn<typeof originalUpdate>();
  useProjectStore.setState({ activeProjectId: "project-a" });
  useStudioStore.setState({ activeChapterId: "chapter-a", continuityAssetVersions: [], storyboards: [SHOT], updateStoryboard });
  current = manifest();
  read = vi.fn(async () => ({ status: "ready", manifest: current }));
  importAudio = vi.fn(async () => importResult);
  write = vi.fn(async () => ({ status: "written", revision: 8 }));
  closeSession = vi.fn(async () => undefined);
  picker = vi.fn(async () => "/abs/a.mp3");
  retry = vi.fn(async () => ({ accepted: true, jobId: "job-1" }));
  cancel = vi.fn(async () => ({ success: true, jobId: "job-1", canceled: true }));
  queueGet = vi.fn(async () => ({ jobs: [], currentShotSlots: [] }));
  jobListener = undefined;
  sfxGenerate = vi.fn(async () => ({ status: "accepted", outputPath: "/abs/s.wav" }));
  window.remotionChapterManifest = { read, importAudio, write } as unknown as NonNullable<Window["remotionChapterManifest"]>;
  window.remotionStudio = { closeSession } as unknown as NonNullable<Window["remotionStudio"]>;
  window.studioAssets = { selectAudioFile: picker, list: vi.fn(async () => ({ items: [] })) } as unknown as NonNullable<Window["studioAssets"]>;
  window.remotionQueue = { get: queueGet, cancel, retry, onJob: (listener: (notification: unknown) => void) => { jobListener = listener; return () => undefined; } } as unknown as NonNullable<Window["remotionQueue"]>;
  (window as { sfxGenRuntime?: unknown }).sfxGenRuntime = { generate: sfxGenerate };
});
afterEach(() => {
  cleanup();
  useStudioStore.setState({ storyboards: [], updateStoryboard: originalUpdate });
  delete window.remotionChapterManifest;
  delete window.remotionStudio;
  delete window.studioAssets;
  delete window.remotionQueue;
  delete (window as { sfxGenRuntime?: unknown }).sfxGenRuntime;
});

/** 挂钩:挂钩时读一次 manifest,读到后面板现态 manifestReady。 */
async function mount() {
  const view = renderHook(() => useCanvasAudioActions({ projectId: "project-a", chapterId: "chapter-a" }));
  await waitFor(() => expect(view.result.current.getChapterAudioPanelState()).toMatchObject({ manifestReady: true, revision: 7 }));
  return view;
}
const updateNote = JSON.stringify({ role: "bgm", patch: { volume: 0.5 } });
const takeCalls = (path: string) => mocks.request.mock.calls.filter((call) => call[1] === path);

describe("useCanvasAudioActions(挂钩读一次、取数回调)", () => {
  it("挂钩时经 bridge.read 读一次;面板现态带 defaults、不带路径;参考曲清单只带 id/name", async () => {
    vi.mocked(window.studioAssets!.list).mockResolvedValue({ items: [{ id: "reference", name: "reference.flac", previewUrl: "asset-file://audio/reference.flac" }], total: 1 } as never);
    const view = await mount();
    expect(read).toHaveBeenCalledWith({ projectId: "project-a", chapterId: "chapter-a" });
    act(() => { view.result.current.onChapterAudioRefreshAssets(); });
    await waitFor(() => expect(view.result.current.getChapterAudioPanelState()?.cover).toMatchObject({
      phase: "ready", assets: [{ id: "reference", name: "reference.flac" }], selectedAssetId: null, error: null,
    }));
    expect(window.studioAssets!.list).toHaveBeenCalledWith({ type: "audio", limit: 200 });
    const state = view.result.current.getChapterAudioPanelState()!;
    expect(state.defaults?.style).toContain("guzheng");
    expect(state.defaults?.lyrics).toBe("[intro]\n[verse]\n[chorus]\n[bridge]\n[outro]");
    expect(JSON.stringify(state)).not.toContain("asset-file://");
  });

  it("给人看的拒绝句不带内部词:未知的音频类型、读不到章音频配置(评审返修)", async () => {
    const view = await mount();
    await expect(view.result.current.onChapterAudioImport("sfx")).rejects.toThrow("未知的音频类型，只有背景音乐和环境声两种");
    read.mockResolvedValue({ status: "missing", projectId: "project-a", chapterId: "chapter-a" });
    await expect(view.result.current.onChapterAudioImport("bgm")).rejects.toThrow("本章还没有音频配置，暂时不能写入或修改");
    expect(picker).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("宿主当前章≠钩的章:取数回调回 null、分镜行三字段回 null(画布读作未知态)", async () => {
    const view = await mount();
    expect(view.result.current.getShotAudioFields({ id: "shot-1" })).toEqual({ voiceBound: false, sfxBound: false });
    act(() => { useStudioStore.setState({ activeChapterId: "chapter-b" }); });
    expect(view.result.current.getChapterAudioPanelState()).toBeNull();
    expect(view.result.current.getShotAudioFields({ id: "shot-1" })).toBeNull();
    expect(view.result.current.getShotAudioFields({ id: "shot-missing" })).toBeNull();
  });

  it("分镜行三字段按队列当前任务态折算:failed → retry、running → cancel;任务没了就不带键", async () => {
    const job = (status: RemotionRenderJobV1["status"]) => ({
      jobId: "job-1", status, projectId: "project-a", createdAt: 100,
      target: { kind: "shot", chapterId: "chapter-a", shotId: "shot-1", shotRevision: 1 },
    }) as RemotionRenderJobV1;
    queueGet.mockResolvedValue({ jobs: [job("failed")], currentShotSlots: [] });
    const view = await mount();
    await waitFor(() => expect(view.result.current.getShotAudioFields({ id: "shot-1" })).toEqual({ voiceBound: false, sfxBound: false, queueAction: "retry" }));
    act(() => { useStudioStore.setState({ storyboards: [{ ...SHOT, shotAudioBindings: [{ role: "sfx" }] }] as unknown as StoryboardItem[] }); });
    queueGet.mockResolvedValue({ jobs: [job("running")], currentShotSlots: [] });
    act(() => { jobListener!({ projectId: "project-a", chapterId: "chapter-a" }); });
    await waitFor(() => expect(view.result.current.getShotAudioFields({ id: "shot-1" })).toEqual({ voiceBound: false, sfxBound: true, queueAction: "cancel" }));
    queueGet.mockResolvedValue({ jobs: [], currentShotSlots: [] });
    act(() => { jobListener!({ projectId: "project-a", chapterId: "chapter-a" }); });
    await waitFor(() => expect(view.result.current.getShotAudioFields({ id: "shot-1" })).toEqual({ voiceBound: false, sfxBound: true }));
  });

  it("记一次读数:8 候选加 6 KB 谱文本的面板现态序列化后的大小(上限 256 KiB)", async () => {
    await mount();
    // 读数在 canvas-audio-hooks 的纯函数上量(buildChapterAudioPanelState 折出的就是推送体里的 audio 块)
    const size = JSON.stringify(buildChapterAudioPanelState({
      chapterId: "chapter-a", currentChapterId: "chapter-a", manifest: current, status: "已加载", error: null, busy: false, generating: null,
      batch: { ...bgmBatchInitialState, phase: "selecting", total: 8, done: 8, candidates: Array.from({ length: 8 }, (_, index) => ({
        index: index + 1, filename: `candidate-${index}.flac`, filePath: `/proj/media/audio/candidate-${index}.flac`, url: null, durationSeconds: 123.4, seed: 42 + index,
      })) },
      score: { ...bgmScoreInitialState, phase: "editing", abcText: "X:1\nK:C\n" + "CDEF GABc\n".repeat(600) },
      cover: { ...bgmCoverInitialState, phase: "ready", assets: [{ id: "a", name: "a.flac", url: "asset-file://a.flac", filename: "a.flac" }] },
    })).length;
    process.stdout.write(`\n[wp3 推送体读数] audio 块序列化 ${size} 字符(8 候选 + ${"CDEF GABc\n".repeat(600).length} 字符谱文本)\n`);
    expect(size).toBeGreaterThan(6000);
    expect(size).toBeLessThan(256 * 1024);
  });
});

describe("起了就走(生成处理器不等生成完)", () => {
  it("⑨ 章音频生成:execute 替身不 resolve,回调返回的 Promise 照样 resolve,execute 恰一次;在途期间面板读得到 generating 与 busy", async () => {
    const view = await mount();
    mocks.execute.mockReturnValue(new Promise(() => undefined));
    let settled = false;
    const pending = view.result.current.onChapterAudioGenerate(SAVE_ID).then(() => { settled = true; });
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    await pending;
    expect(settled).toBe(true);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(view.result.current.getChapterAudioPanelState()).toMatchObject({ busy: true, generating: { mode: "single" } });
  });

  it("⑨ 分镜音效生成:generate 替身不 resolve,回调照样 resolve;生成完走绑定链(importAudio、write、updateStoryboard 各恰一次)", async () => {
    const view = await mount();
    const pending = deferred<{ status: string; outputPath?: string }>();
    sfxGenerate.mockReturnValue(pending.promise);
    await view.result.current.onShotSfxGenerate(SAVE_ID);
    expect(sfxGenerate).toHaveBeenCalledTimes(1);
    expect(view.result.current.getChapterAudioPanelState()).toMatchObject({ busy: true });
    await act(async () => { pending.resolve({ status: "accepted", outputPath: "/abs/s.wav" }); });
    await waitFor(() => expect(updateStoryboard).toHaveBeenCalledTimes(1));
    expect(importAudio.mock.calls).toEqual([[
      { projectId: "project-a", chapterId: "chapter-a", shotId: "shot-1", role: "sfx", sourcePath: "/abs/s.wav" },
    ]]);
    expect(write).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(view.result.current.getChapterAudioPanelState()?.busy).toBe(false));
  });

  it("⑩ 在途时再点导入、数值修改、生成:各回可读原因,选框替身零调用、取件不再取、execute 只被调过一次", async () => {
    const view = await mount();
    const { onChapterAudioGenerate, onChapterAudioImport, onChapterAudioUpdate } = view.result.current;
    mocks.execute.mockReturnValue(new Promise(() => undefined));
    await onChapterAudioGenerate(SAVE_ID);
    await expect(onChapterAudioImport("bgm")).rejects.toThrow(/上一笔|正在/);
    await expect(onChapterAudioUpdate(updateNote)).rejects.toThrow(/上一笔|正在/);
    await expect(onChapterAudioGenerate(SAVE_ID)).rejects.toThrow(/上一笔|正在/);
    expect(picker).not.toHaveBeenCalled();
    expect(takeCalls("/comfy/bridge/stage/chapter-audio")).toHaveLength(1);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });
});

describe("项目章切换停写、写前重读", () => {
  it("⑪ 生成期间项目切走,任务结束后 bridge.write 零调用(也不导入、不关会话)", async () => {
    const view = await mount();
    const execution = deferred<typeof audio>();
    mocks.execute.mockReturnValue(execution.promise);
    await view.result.current.onChapterAudioGenerate(SAVE_ID);
    await waitFor(() => expect(mocks.execute).toHaveBeenCalledTimes(1));
    act(() => { useProjectStore.setState({ activeProjectId: "project-b" }); });
    await act(async () => { execution.resolve(audio); });
    await waitFor(() => expect(mocks.persist).toHaveBeenCalledTimes(1));
    expect(importAudio).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(closeSession).not.toHaveBeenCalled();
    expect(view.result.current.getChapterAudioPanelState()).toBeNull();
  });

  it("⑫ 写前重读:挂载后别处把 manifest 改了(read 第二次回新修订号),画布钩的写用新修订号", async () => {
    const view = await mount();
    const readsAtMount = read.mock.calls.length; // 挂钩那一次(useBgmOrigin 挂载时版本号自增,同旧页会读两拍)
    current = { ...manifest(), revision: 9 };
    await view.result.current.onChapterAudioImport("bgm");
    expect(read).toHaveBeenCalledTimes(readsAtMount + 1);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]![0]).toMatchObject({ expectedRevision: 9 });
    expect(view.result.current.getChapterAudioPanelState()?.revision).toBe(10);
  });

  it("被锁挡下的处理器不重读:章音频写在途时点分镜音效动作,read 的次数不增", async () => {
    const view = await mount();
    const picked = deferred<string>();
    picker.mockReturnValue(picked.promise);
    const importing = view.result.current.onChapterAudioImport("bgm");
    await waitFor(() => expect(picker).toHaveBeenCalledTimes(1));
    const reads = read.mock.calls.length;
    await expect(view.result.current.onShotSfxImport("shot-1")).rejects.toThrow(/上一笔|正在/);
    await expect(view.result.current.onShotSfxGenerate(SAVE_ID)).rejects.toThrow(/上一笔|正在/);
    expect(read).toHaveBeenCalledTimes(reads);
    await act(async () => { picked.resolve(""); });
    await importing;
  });
});

describe("分镜音效在途与章音频写在途互斥(详设 §3.7 末条①②)", () => {
  it("⑯ 分镜音效生成在途时点章音频动作被挡下;生成完成后 importAudio 恰一次(就是分镜音效那一笔)", async () => {
    const view = await mount();
    const pending = deferred<{ status: string; outputPath?: string }>();
    sfxGenerate.mockReturnValue(pending.promise);
    await view.result.current.onShotSfxGenerate(SAVE_ID);
    await expect(view.result.current.onChapterAudioImport("bgm")).rejects.toThrow(/分镜音效/);
    expect(picker).not.toHaveBeenCalled();
    expect(importAudio).not.toHaveBeenCalled();
    await act(async () => { pending.resolve({ status: "accepted", outputPath: "/abs/s.wav" }); });
    await waitFor(() => expect(updateStoryboard).toHaveBeenCalledTimes(1));
    expect(importAudio).toHaveBeenCalledTimes(1);
    expect(importAudio.mock.calls[0]![0]).toMatchObject({ shotId: "shot-1", role: "sfx" });
    expect(write).toHaveBeenCalledTimes(1);
    expect(picker).not.toHaveBeenCalled();
  });

  it("⑰ 章音频写在途时点分镜音效动作被挡下:两笔都被挡、各回可读原因,选框仍只开一次,不取件、不生成", async () => {
    const view = await mount();
    const picked = deferred<string>();
    picker.mockReturnValue(picked.promise);
    const importing = view.result.current.onChapterAudioImport("bgm");
    await waitFor(() => expect(picker).toHaveBeenCalledTimes(1));
    await expect(view.result.current.onShotSfxImport("shot-1")).rejects.toThrow(/章音频/);
    await expect(view.result.current.onShotSfxGenerate(SAVE_ID)).rejects.toThrow(/章音频/);
    expect(picker).toHaveBeenCalledTimes(1);
    expect(takeCalls("/comfy/bridge/stage/shot-sfx")).toHaveLength(0);
    expect(sfxGenerate).not.toHaveBeenCalled();
    await act(async () => { picked.resolve(""); });
    await importing;
    // 放锁之后分镜音效动作放行
    picker.mockResolvedValue("/abs/s.wav");
    await view.result.current.onShotSfxImport("shot-1");
    expect(importAudio).toHaveBeenCalledTimes(1);
  });
});

describe("重试 / 取消分镜:照旧页置忙,但不进在途锁", () => {
  function queueJob(status: RemotionRenderJobV1["status"]) {
    const job = {
      jobId: "job-1", status, projectId: "project-a", createdAt: 100,
      target: { kind: "shot", chapterId: "chapter-a", shotId: "shot-1", shotRevision: 1 },
    } as RemotionRenderJobV1;
    queueGet.mockResolvedValue({ jobs: [job], currentShotSlots: [] });
    return job;
  }

  it("重试在途时 audio.busy 为真、章音频导入照常放行;队列动作自己不重读 manifest", async () => {
    queueJob("failed");
    const view = await mount();
    const retried = deferred<{ accepted: boolean; jobId: string }>();
    retry.mockReturnValue(retried.promise);
    const reads = read.mock.calls.length;
    const running = view.result.current.onShotQueueAction("shot-1", "retry");
    await waitFor(() => expect(retry).toHaveBeenCalledWith("job-1"));
    expect(view.result.current.getChapterAudioPanelState()?.busy).toBe(true);
    expect(read).toHaveBeenCalledTimes(reads);
    const importing = view.result.current.onChapterAudioImport("bgm");
    await waitFor(() => expect(picker).toHaveBeenCalledTimes(1));
    await act(async () => { retried.resolve({ accepted: true, jobId: "job-1" }); });
    await running;
    await importing;
    expect(importAudio).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("任务态不在允许集合 → 不调队列桥,回可读原因", async () => {
    queueJob("succeeded");
    const view = await mount();
    await expect(view.result.current.onShotQueueAction("shot-1", "retry")).rejects.toThrow(/重试/);
    expect(retry).not.toHaveBeenCalled();
  });
});
