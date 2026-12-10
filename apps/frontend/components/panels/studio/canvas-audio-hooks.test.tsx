// @vitest-environment jsdom
// 第五期第二段 WP-3(1210):画布音频动作宿主钩体的行为例——依赖全注入替身,不碰真盘、不起应用。
// AC-21.3 的行为例(⑦)要把旧页路径与画布钩路径各走一遍,所以本件挂载 <WorkbenchTab>,是 .tsx。
import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import { WorkbenchTab } from "./WorkbenchTab";
import { YUE2_BGM_LYRICS_IRON, bgmBatchInitialState } from "./bgm-batch";
import { bgmScoreInitialState } from "./bgm-score";
import { bgmCoverInitialState } from "./bgm-cover";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { mapChapterAudioBindings } from "@/lib/studio/workbench-chapter/chapter-audio";
import { YUE2_BGM_STYLE_DEFAULT, type ChapterAudioDeps, type ChapterAudioOrigin, type ShotSfxStudioState } from "@/lib/studio/workbench-chapter/chapter-audio-io";
import type { StoryboardItem } from "@/types/studio";
import type { RemotionChapterAudioBindingV2, RemotionChapterManifestV2 } from "@/types/remotion-workspace";
import {
  buildChapterAudioPanelState,
  parseChapterAudioUpdateNote,
  runCanvasChapterAudioBindBatch,
  runCanvasChapterAudioImport,
  runCanvasChapterAudioUpdate,
  runCanvasShotQueueAction,
  runCanvasShotSfxGenerate,
  runCanvasShotSfxImport,
  shotAudioFields,
  takeCanvasChapterAudioGenerate,
  takeCanvasShotSfxGenerate,
  type CanvasAudioActionInput,
  type CanvasShotSfxGen,
  type ChapterAudioGenerateStash,
  type ShotSfxGenerateStash,
} from "./canvas-audio-hooks";
import type { StageStashRequest } from "./canvas-stage-hooks";

type ManifestBridge = NonNullable<Window["remotionChapterManifest"]>;
type WriteRequest = Parameters<ManifestBridge["write"]>[0];
type ImportRequest = Parameters<ManifestBridge["importAudio"]>[0];
type ImportedAudio = Awaited<ReturnType<ManifestBridge["importAudio"]>>;

// 旧页挂载所需的子件桩(与 workbench-bgm-origin.test.tsx 同款);指纹与提示桩化=两次路径同一实现、可逐字段比。
const mocks = vi.hoisted(() => ({ fingerprint: vi.fn(), bindingFingerprint: vi.fn() }));
vi.mock("@/lib/studio/remotion/remotion-audio-fingerprint", () => ({
  createRemotionChapterManifestFingerprint: mocks.fingerprint,
  createRemotionAudioBindingFingerprint: mocks.bindingFingerprint,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/comfyui/comfy/comfy-execute", () => ({
  runComfyExecute: vi.fn(), persistComfyAudio: vi.fn(), comfyImageUrlToB64: vi.fn(), persistComfyVideosFromResult: vi.fn(),
}));
vi.mock("@/lib/comfyui/comfy/comfy-workflow-library", () => ({ getComfyWorkflowLibraryTransport: () => undefined }));
vi.mock("./useEditingWorkbenchActions", () => ({ useEditingWorkbenchActions: () => ({ hyperFramesState: "blocked" }) }));
vi.mock("./useSceneSegmentExport", () => ({ useSceneSegmentExport: () => ({ scenes: [], pendingJobStatuses: [] }) }));
vi.mock("./VisualContinuityReviewPanel", () => ({ VisualContinuityReviewPanel: () => null }));
vi.mock("./VideoWorkflowReviewPanel", () => ({ VideoWorkflowReviewPanel: () => null }));
vi.mock("./ShotProductionOverview", () => ({ ShotProductionOverview: () => null }));
vi.mock("./SfxGenerateDialog", () => ({ SfxGenerateDialog: () => null }));
vi.mock("./NativeRemotionStudioHost", () => ({ NativeRemotionStudioHost: () => null }));
vi.mock("abcjs", () => ({ renderAbc: vi.fn() }));

/** 范围四项:isCurrent 恒真、assertCurrent 空操作。 */
const scope: ChapterAudioOrigin = { projectId: "project-a", chapterId: "chapter-a", isCurrent: () => true, assertCurrent: () => {} };

function mediaRef(relativePath: string) {
  return { kind: "project-file" as const, projectId: "project-a", relativePath, contentSha256: "a".repeat(64) };
}

const SHOT = { id: "shot-1", episodeId: "chapter-a", index: 1, outputVersion: 1 } as unknown as StoryboardItem;

/** 章 manifest 夹具(同 WP-1):修订号 7、项目 project-a、章 chapter-a、shots 里一镜 shot-1(第 1 版)。 */
function manifest(sharedAudioBindings: RemotionChapterAudioBindingV2[] = []): RemotionChapterManifestV2 {
  return {
    schemaVersion: 2, manifestFingerprint: "m".repeat(64), projectId: "project-a", chapterId: "chapter-a", revision: 7,
    sourceSnapshotHash: "s".repeat(64), requiredShotIds: ["shot-1"], sharedAudioBindings,
    shots: [{
      shotId: "shot-1", storyboardId: "shot-1", index: 1, revision: 1, sourceFingerprint: "a".repeat(64), durationUs: 1_000_000,
      visualSource: mediaRef("remotion/chapter-a/shot-1.png"), audioBindings: [], motion: {}, transform: {},
    }],
    renderSettings: {}, createdAt: 1, updatedAt: 1,
  } as unknown as RemotionChapterManifestV2;
}

/** 一条完整的章级绑定(与 workflow-stage-actions.test.tsx 数值修改那例同形;source 是安全的相对路径)。 */
function bgmBinding(): RemotionChapterAudioBindingV2 {
  return {
    schemaVersion: 2, bindingId: "bgm:aaaaaaaaaaaaaaaa", bindingFingerprint: "b".repeat(64),
    projectId: "project-a", chapterId: "chapter-a",
    source: { kind: "project-file", projectId: "project-a", relativePath: "remotion/audio/chapter-a/shared/bgm/bgm.flac", contentSha256: "a".repeat(64) },
    sourceFingerprint: "a".repeat(64), sourceDurationUs: 5_000_000, sourceStartUs: 0, chapterStartUs: 0, durationUs: 5_000_000,
    volume: 0.25, fadeInUs: 120_000, fadeOutUs: 400_000,
    envelope: [{ timeUs: 0, gain: 1 }, { timeUs: 5_000_000, gain: 1 }],
    renderScope: "chapter", role: "bgm", ducking: { enabled: true, reductionDb: -12, attackUs: 120_000, releaseUs: 400_000 },
  } as RemotionChapterAudioBindingV2;
}

function studioState(shot: Partial<StoryboardItem> = {}): ShotSfxStudioState {
  return {
    storyboards: [{ id: "shot-1", episodeId: "chapter-a", index: 1, outputVersion: 1, state: "ready", stale: false, ...shot } as StoryboardItem],
    chapterSwitchLoading: false, agentWorkData: [], novelChapters: [], scriptPlans: [], activeChapterId: "chapter-a",
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

const importedAudio: ImportedAudio = {
  durationUs: 1_000_000, streams: ["audio"], sizeBytes: 3, source: mediaRef("remotion/audio/chapter-a/shared/bgm/a.mp3"),
} as unknown as ImportedAudio;

/** 全依赖注入替身:钩里原有一份 manifest(修订号由夹具定),`read` 回 readManifest(缺省=同一份)。 */
function makeRig(options: { manifest?: RemotionChapterManifestV2; readManifest?: RemotionChapterManifestV2; studio?: ShotSfxStudioState } = {}) {
  let current: RemotionChapterManifestV2 | null = options.manifest ?? manifest();
  let studio = options.studio ?? studioState();
  const read = vi.fn(async () => ({ status: "ready" as const, manifest: (options.readManifest ?? current)! }));
  const write = vi.fn(async (_request: WriteRequest) => ({ status: "written" as const, revision: 8, manifestFingerprint: "f".repeat(64) }));
  const importAudio = vi.fn(async (_request: ImportRequest) => importedAudio);
  const retry = vi.fn(async (_jobId: string) => ({ accepted: true, jobId: "job-1" }));
  const cancel = vi.fn(async (_jobId: string) => ({ success: true, jobId: "job-1", canceled: true }));
  const setManifest = vi.fn<(next: RemotionChapterManifestV2 | null) => void>((next) => { current = next; });
  const setStatus = vi.fn<(message: string) => void>();
  const setBusy = vi.fn<(busy: boolean) => void>();
  const setError = vi.fn<(message: string | null) => void>();
  const closeSession = vi.fn<(projectId: string) => Promise<unknown> | undefined>(async () => undefined);
  const updateStoryboard = vi.fn<(shotId: string, patch: Partial<StoryboardItem>) => void>();
  const deps: ChapterAudioDeps = {
    origin: scope, captureOrigin: () => scope, getManifest: () => current, setManifest, setStatus, setBusy, setError, closeSession,
    bridge: { read, write, importAudio } as unknown as ManifestBridge,
    remotionQueue: { retry, cancel } as unknown as ChapterAudioDeps["remotionQueue"],
    getStudioState: () => studio, getActiveProjectId: () => "project-a", updateStoryboard, shotSfxLock: { current: null },
  };
  const pickAudioFile = vi.fn<() => Promise<string | null>>(async () => "/abs/a.mp3");
  const request = vi.fn(async () => ({}) as unknown) as unknown as Mock<StageStashRequest> & StageStashRequest;
  const input = (): CanvasAudioActionInput => ({ projectId: "project-a", episodeId: "chapter-a", request, deps, pickAudioFile });
  return {
    input, request, read, write, importAudio, retry, cancel, setManifest, setStatus, setBusy, setError, closeSession, updateStoryboard,
    pickAudioFile, deps, shotSfxLock: deps.shotSfxLock,
    setStudio: (next: ShotSfxStudioState) => { studio = next; },
    writeRequest: (index = 0): WriteRequest => write.mock.calls[index]![0],
  };
}

const chapterStash = (patch: Partial<ChapterAudioGenerateStash> = {}): ChapterAudioGenerateStash => ({
  projectId: "project-a", episodeId: "chapter-a", mode: "single", style: "calm guzheng", lyrics: "", ...patch,
});
const shotStash = (patch: Partial<ShotSfxGenerateStash> = {}): ShotSfxGenerateStash => ({
  projectId: "project-a", episodeId: "chapter-a", shotId: "shot-1", prompt: "短促的呼啸声", seed: 42, seconds: 2, ...patch,
});
const sfxGen = () => ({
  checkReady: vi.fn<CanvasShotSfxGen["checkReady"]>(async () => "ready"),
  notifyMissing: vi.fn(),
  generate: vi.fn<CanvasShotSfxGen["generate"]>(async () => ({ status: "accepted", outputPath: "/abs/s.wav" })),
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.fingerprint.mockResolvedValue("f".repeat(64));
  mocks.bindingFingerprint.mockResolvedValue("b".repeat(64));
  useProjectStore.setState({ activeProjectId: "project-a" });
  useStudioStore.setState({ activeChapterId: "chapter-a", continuityAssetVersions: [], storyboards: [SHOT] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete window.remotionChapterManifest;
  delete window.remotionStudio;
  delete window.studioAssets;
});

describe("parseChapterAudioUpdateNote(数值修改的载荷换算;规则=详设 §3.5 载荷表)", () => {
  const binding = bgmBinding();
  const note = (patch: Record<string, unknown>) => JSON.stringify({ role: "bgm", patch });

  it("十一个键各来一次:秒/毫秒换微秒、两点包络、ducking 整对象合并,回可直接交给 updateChapterSharedAudio 的补丁", () => {
    expect(parseChapterAudioUpdateNote(note({ sourceStart: 1.5 }), binding)).toEqual({ sourceStartUs: 1_500_000 });
    expect(parseChapterAudioUpdateNote(note({ chapterStart: 2.25 }), binding)).toEqual({ chapterStartUs: 2_250_000 });
    expect(parseChapterAudioUpdateNote(note({ duration: 3 }), binding)).toEqual({ durationUs: 3_000_000 });
    expect(parseChapterAudioUpdateNote(note({ volume: 0.5 }), binding)).toEqual({ volume: 0.5 });
    expect(parseChapterAudioUpdateNote(note({ fadeIn: 0.2 }), binding)).toEqual({ fadeInUs: 200_000 });
    expect(parseChapterAudioUpdateNote(note({ fadeOut: 0.4 }), binding)).toEqual({ fadeOutUs: 400_000 });
    expect(parseChapterAudioUpdateNote(note({ envelopeGain: 0.8 }), binding)).toEqual({
      envelope: [{ timeUs: 0, gain: 0.8 }, { timeUs: binding.durationUs, gain: 0.8 }],
    });
    expect(parseChapterAudioUpdateNote(note({ "ducking.enabled": false }), binding)).toEqual({ ducking: { ...binding.ducking, enabled: false } });
    expect(parseChapterAudioUpdateNote(note({ "ducking.reductionDb": -18 }), binding)).toEqual({ ducking: { ...binding.ducking, reductionDb: -18 } });
    expect(parseChapterAudioUpdateNote(note({ "ducking.attackMs": 250 }), binding)).toEqual({ ducking: { ...binding.ducking, attackUs: 250_000 } });
    expect(parseChapterAudioUpdateNote(note({ "ducking.releaseMs": 600 }), binding)).toEqual({ ducking: { ...binding.ducking, releaseUs: 600_000 } });
  });

  // 内部说法(键名、角色值、载荷、manifest 之类)不许出现在给人看的句子里:这些句子经回执环回画布,
  // 宿主还会弹提示(comfy-bridge-action-consumer → reportBridgeActionError),用户在数值框里打错数就撞得上
  const INTERNAL_WORDS = /bgm|ambience|ducking|reduction|attack|release|sourceStart|chapterStart|duration|volume|fadeIn|fadeOut|envelopeGain|JSON|补丁|载荷|manifest/i;
  const messageOf = (run: () => unknown): string => {
    try {
      run();
    } catch (error) {
      return (error as Error).message;
    }
    throw new Error("应当抛错却没有");
  };
  const rejectedMessage = (pending: Promise<unknown>): Promise<string> => pending.then(() => "", (error: Error) => error.message);

  it.each([
    ["note 不是 JSON", "{not json", "没读懂这次要改的内容，请在数值框里重新填一次"],
    ["note 不是对象", "[1,2]", "没读懂这次要改的内容，请在数值框里重新填一次"],
    ["role 是 sfx", JSON.stringify({ role: "sfx", patch: { volume: 0.5 } }), "要修改的音频类型不对，只有背景音乐和环境声两种"],
    ["patch 不是对象", JSON.stringify({ role: "bgm" }), "没收到要改的数值，请在数值框里填好再试"],
    ["patch 为空", JSON.stringify({ role: "bgm", patch: {} }), "没收到要改的数值，请在数值框里填好再试"],
    ["patch 含表外键 bindingId", JSON.stringify({ role: "bgm", patch: { bindingId: "x" } }), "要改的这一项还改不了，请刷新画布页面后再试"],
    ["ducking.enabled 给了数字 1", JSON.stringify({ role: "bgm", patch: { "ducking.enabled": 1 } }), "对白闪避开关只能开或关"],
    ["ducking.reductionDb 给了 -61", JSON.stringify({ role: "bgm", patch: { "ducking.reductionDb": -61 } }), "压低量要在 -60 到 0 之间（收到 -61）"],
  ])("非法:%s → 抛一句大白话(不带内部词),替身零调用(形状在判锁与重读之前就拒)", async (_label, bad, message) => {
    const rig = makeRig({ manifest: manifest([bgmBinding()]) });
    expect(messageOf(() => parseChapterAudioUpdateNote(bad, bgmBinding()))).toBe(message);
    expect(message, "给人看的句子不带内部词").not.toMatch(INTERNAL_WORDS);
    expect(await rejectedMessage(runCanvasChapterAudioUpdate(rig.input(), bad))).toBe(message);
    for (const spy of [rig.request, rig.read, rig.importAudio, rig.write, rig.closeSession, rig.updateStoryboard]) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it("越界与类型不对的报错句用界面上的叫法(十一个键的标签):时长、音量、源起点、起压各一句", () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ duration: 0 }, "时长要大于 0（收到 0）"],
      [{ volume: -1 }, "音量不能小于 0（收到 -1）"],
      [{ sourceStart: "1.5" }, "源起点要填一个数字"],
      [{ "ducking.attackMs": -5 }, "起压不能小于 0（收到 -5）"],
    ];
    for (const [patch, message] of cases) {
      const actual = messageOf(() => parseChapterAudioUpdateNote(note(patch), binding));
      expect(actual).toBe(message);
      expect(actual).not.toMatch(INTERNAL_WORDS);
    }
  });

  it("本章没有该角色的绑定 → 抛可读错,句子里用界面上的叫法(宿主按 role 取最新绑定,不信画布发来的旧副本)", async () => {
    const rig = makeRig();
    const noBgm = messageOf(() => parseChapterAudioUpdateNote(JSON.stringify({ role: "bgm", patch: { volume: 0.5 } }), undefined));
    expect(noBgm).toBe("本章还没有背景音乐，先导入再改数值");
    expect(noBgm).not.toMatch(INTERNAL_WORDS);
    await expect(runCanvasChapterAudioUpdate(rig.input(), JSON.stringify({ role: "ambience", patch: { volume: 0.5 } })))
      .rejects.toThrow("本章还没有环境声，先导入再改数值");
    expect(rig.write).not.toHaveBeenCalled();
  });

  it("读不到章音频配置 → 抛一句大白话(不带内部词),不写入", async () => {
    const rig = makeRig();
    rig.read.mockResolvedValue({ status: "missing", projectId: "project-a", chapterId: "chapter-a" } as never);
    const rejected = await rejectedMessage(runCanvasChapterAudioUpdate(rig.input(), JSON.stringify({ role: "bgm", patch: { volume: 0.5 } })));
    expect(rejected).toBe("本章还没有音频配置，暂时不能写入或修改");
    expect(rejected).not.toMatch(INTERNAL_WORDS);
    expect(rig.write).not.toHaveBeenCalled();
  });
});

describe("runCanvasChapterAudioImport(画布「导入背景音乐 / 导入环境声」)", () => {
  it("写前重读:钩里原是第 5 版、read 回第 6 版 → write 的 expectedRevision 是 6;importAudio 与 write 入参形状同 WP-1", async () => {
    const rig = makeRig({ manifest: { ...manifest(), revision: 5 }, readManifest: { ...manifest(), revision: 6 } });

    await expect(runCanvasChapterAudioImport(rig.input(), "bgm")).resolves.toBeUndefined();

    expect(rig.read).toHaveBeenCalledTimes(1);
    expect(rig.pickAudioFile).toHaveBeenCalledTimes(1);
    expect(rig.importAudio.mock.calls).toEqual([[
      { projectId: "project-a", chapterId: "chapter-a", role: "bgm", sourcePath: "/abs/a.mp3" },
    ]]);
    expect(rig.write).toHaveBeenCalledTimes(1);
    const request = rig.writeRequest();
    expect(request.projectId).toBe("project-a");
    expect(request.chapterId).toBe("chapter-a");
    expect(request.expectedRevision).toBe(6);
    expect(request.manifest.revision).toBe(7);
    expect(request.manifest.sharedAudioBindings).toHaveLength(1);
    expect(request.manifest.sharedAudioBindings[0]).toMatchObject({ role: "bgm", volume: 0.25, ducking: { enabled: true, reductionDb: -12 } });
    expect(rig.closeSession).toHaveBeenCalledTimes(1);
  });

  it("选框替身回空串(取消选择)→ 替身零写入、不抛", async () => {
    const rig = makeRig();
    rig.pickAudioFile.mockResolvedValue("");
    await expect(runCanvasChapterAudioImport(rig.input(), "ambience")).resolves.toBeUndefined();
    expect(rig.importAudio).not.toHaveBeenCalled();
    expect(rig.write).not.toHaveBeenCalled();
    expect(rig.closeSession).not.toHaveBeenCalled();
  });

  it("写入口回绝 → 那句原样抛出(经回执环回画布),不报成功", async () => {
    const rig = makeRig();
    rig.importAudio.mockRejectedValue(new Error("导入失败:磁盘只读"));
    await expect(runCanvasChapterAudioImport(rig.input(), "bgm")).rejects.toThrow("导入失败:磁盘只读");
    expect(rig.setError).toHaveBeenLastCalledWith("导入失败:磁盘只读");
  });
});

describe("runCanvasChapterAudioBindBatch(候选「绑定为背景音乐」;画布只回传种子号)", () => {
  it("按种子号在宿主候选表里取路径 → importAudio 入参带那条路径;绑不成 → 抛那句", async () => {
    const rig = makeRig();
    const candidates = [{ seed: 43, filename: "b.flac", filePath: "/proj/media/audio/b.flac", url: null, durationSeconds: 12.5 }];
    await runCanvasChapterAudioBindBatch({ ...rig.input(), candidates }, "43");
    expect(rig.importAudio.mock.calls).toEqual([[
      { projectId: "project-a", chapterId: "chapter-a", role: "bgm", sourcePath: "/proj/media/audio/b.flac" },
    ]]);
    expect(rig.write).toHaveBeenCalledTimes(1);
    rig.importAudio.mockRejectedValueOnce(new Error("候选文件已不在项目内"));
    await expect(runCanvasChapterAudioBindBatch({ ...rig.input(), candidates }, "43")).rejects.toThrow("候选文件已不在项目内");
  });

  it("种子号不在候选表 → 抛可读错,选框与写入零调用(路径只在宿主内存)", async () => {
    const rig = makeRig();
    await expect(runCanvasChapterAudioBindBatch({ ...rig.input(), candidates: [] }, "43")).rejects.toThrow(/候选/);
    expect(rig.importAudio).not.toHaveBeenCalled();
    expect(rig.write).not.toHaveBeenCalled();
    expect(rig.pickAudioFile).not.toHaveBeenCalled();
  });
});

describe("runCanvasShotSfxImport(先取范围、选框在链内开;守卫与旧页回归例同款)", () => {
  it("选框回 /abs/s.wav → importAudio 带 shotId 与 role:sfx;write 之后 updateStoryboard 恰一次", async () => {
    const rig = makeRig();
    rig.pickAudioFile.mockResolvedValue("/abs/s.wav");
    await runCanvasShotSfxImport(rig.input(), "shot-1");
    expect(rig.importAudio.mock.calls).toEqual([[
      { projectId: "project-a", chapterId: "chapter-a", shotId: "shot-1", role: "sfx", sourcePath: "/abs/s.wav" },
    ]]);
    expect(rig.write).toHaveBeenCalledTimes(1);
    expect(rig.updateStoryboard).toHaveBeenCalledTimes(1);
    expect(rig.updateStoryboard.mock.calls[0]![0]).toBe("shot-1");
    expect(rig.shotSfxLock.current).toBeNull();
  });

  it("取不到范围(镜的 outputVersion 与 manifest 修订号对不上)→ 抛「分镜版本已更新，请刷新清单后重试」、选框替身零调用", async () => {
    const rig = makeRig({ studio: studioState({ outputVersion: 2 }) });
    await expect(runCanvasShotSfxImport(rig.input(), "shot-1")).rejects.toThrow("分镜版本已更新，请刷新清单后重试");
    expect(rig.pickAudioFile).not.toHaveBeenCalled();
    expect(rig.importAudio).not.toHaveBeenCalled();
    expect(rig.shotSfxLock.current).toBeNull();
  });

  it("选框返回前把替身 store 里镜的版本改了 → importAudio、write、updateStoryboard 零调用,锁放掉", async () => {
    const rig = makeRig();
    const picked = deferred<string>();
    rig.pickAudioFile.mockReturnValue(picked.promise);
    const pending = runCanvasShotSfxImport(rig.input(), "shot-1");
    await waitFor(() => expect(rig.pickAudioFile).toHaveBeenCalledTimes(1));
    expect(rig.shotSfxLock.current).not.toBeNull();
    rig.setStudio(studioState({ outputVersion: 2 }));
    await act(async () => { picked.resolve("/abs/s.wav"); });
    await pending;
    expect(rig.importAudio).not.toHaveBeenCalled();
    expect(rig.write).not.toHaveBeenCalled();
    expect(rig.updateStoryboard).not.toHaveBeenCalled();
    expect(rig.shotSfxLock.current).toBeNull();
  });

  it("在途期间(选框未返回)再调一次 → 选框替身仍只被调一次(入口判锁在前、第二笔不重读)", async () => {
    const rig = makeRig();
    const picked = deferred<string>();
    rig.pickAudioFile.mockReturnValue(picked.promise);
    const first = runCanvasShotSfxImport(rig.input(), "shot-1");
    await waitFor(() => expect(rig.pickAudioFile).toHaveBeenCalledTimes(1));
    const reads = rig.read.mock.calls.length;
    await expect(runCanvasShotSfxImport(rig.input(), "shot-1")).rejects.toThrow(/分镜音效/);
    expect(rig.pickAudioFile).toHaveBeenCalledTimes(1);
    expect(rig.read).toHaveBeenCalledTimes(reads);
    await act(async () => { picked.resolve(""); });
    await first;
    expect(rig.importAudio).not.toHaveBeenCalled();
    expect(rig.shotSfxLock.current).toBeNull();
  });

  it("选框回空串 → importAudio 零调用、锁放掉、不抛", async () => {
    const rig = makeRig();
    rig.pickAudioFile.mockResolvedValue("");
    await expect(runCanvasShotSfxImport(rig.input(), "shot-1")).resolves.toBeUndefined();
    expect(rig.importAudio).not.toHaveBeenCalled();
    expect(rig.shotSfxLock.current).toBeNull();
  });
});

describe("取件(取件即吊销;身份核不过即拒)", () => {
  const SAVE_ID = "a".repeat(32);

  it("章音频:路由是 GET /comfy/bridge/stage/chapter-audio 带 saveId;五种 mode 各一份合法件原样返回", async () => {
    const rig = makeRig();
    const legal = [
      chapterStash({ mode: "single", lyrics: "" }),
      chapterStash({ mode: "score" }),
      chapterStash({ mode: "render-by-score", abcText: "X:1\nK:C\nC" }),
      chapterStash({ mode: "batch", count: 8 }),
      chapterStash({ mode: "cover", assetId: "asset-1" }),
    ];
    for (const stash of legal) {
      rig.request.mockResolvedValueOnce(stash);
      await expect(takeCanvasChapterAudioGenerate(rig.input(), SAVE_ID)).resolves.toEqual(stash);
    }
    expect(rig.request.mock.calls.every((call) => call[0] === "GET" && call[1] === "/comfy/bridge/stage/chapter-audio")).toBe(true);
    expect(rig.request.mock.calls.map((call) => call[2])).toEqual(legal.map(() => ({ query: { saveId: SAVE_ID } })));
  });

  it("分镜音效:路由 /comfy/bridge/stage/shot-sfx;合法件原样返回;形状不对(种子非整数、秒数非正、提示词空白)即拒", async () => {
    const rig = makeRig();
    rig.request.mockResolvedValueOnce(shotStash());
    await expect(takeCanvasShotSfxGenerate(rig.input(), SAVE_ID)).resolves.toEqual(shotStash());
    expect(rig.request.mock.calls).toEqual([["GET", "/comfy/bridge/stage/shot-sfx", { query: { saveId: SAVE_ID } }]]);
    for (const bad of [shotStash({ seed: 1.5 }), shotStash({ seconds: 0 }), shotStash({ prompt: "  " }), shotStash({ shotId: "" })]) {
      rig.request.mockResolvedValueOnce(bad);
      await expect(takeCanvasShotSfxGenerate(rig.input(), SAVE_ID)).rejects.toThrow(/音效/);
    }
  });

  it("暂存件的项目/章与当前不一致 → 抛可读错(两个取件函数同法)", async () => {
    const rig = makeRig();
    rig.request.mockResolvedValueOnce(chapterStash({ projectId: "project-b" }));
    await expect(takeCanvasChapterAudioGenerate(rig.input(), SAVE_ID)).rejects.toThrow(/项目\/章节.*project-b\/chapter-a.*project-a\/chapter-a/);
    rig.request.mockResolvedValueOnce(shotStash({ episodeId: "chapter-b" }));
    await expect(takeCanvasShotSfxGenerate(rig.input(), SAVE_ID)).rejects.toThrow(/项目\/章节.*project-a\/chapter-b.*project-a\/chapter-a/);
  });

  it("章音频暂存件按 mode 定必填:缺 style、count 为 3、render-by-score 缺 abcText、cover 缺 assetId 各自拒", async () => {
    const rig = makeRig();
    for (const bad of [
      chapterStash({ style: "  " }), chapterStash({ mode: "batch", count: 3 }), chapterStash({ mode: "batch" }),
      chapterStash({ mode: "render-by-score" }), chapterStash({ mode: "cover" }), chapterStash({ mode: "bogus" as never }),
      { ...chapterStash(), lyrics: 7 },
    ]) {
      rig.request.mockResolvedValueOnce(bad);
      await expect(takeCanvasChapterAudioGenerate(rig.input(), SAVE_ID)).rejects.toThrow(/暂存件/);
    }
  });
});

describe("runCanvasShotSfxGenerate(生成音效:起生成之前取范围,生成完走同一条绑定链)", () => {
  it("取到范围 → checkReady → generate(秒数封顶 5、输出目录走应用导出)→ bindChapterShotSfx:importAudio 带 shotId、role:sfx", async () => {
    const rig = makeRig();
    const gen = sfxGen();
    rig.request.mockResolvedValueOnce(shotStash({ seconds: 30 }));
    const stash = await takeCanvasShotSfxGenerate(rig.input(), "b".repeat(32));
    await runCanvasShotSfxGenerate(rig.input(), stash, gen);
    expect(gen.checkReady).toHaveBeenCalledTimes(1);
    expect(gen.generate.mock.calls).toEqual([[{ prompt: "短促的呼啸声", seed: 42, seconds: 5, outputDir: "__APP_EXPORTS__" }]]);
    expect(rig.importAudio.mock.calls).toEqual([[
      { projectId: "project-a", chapterId: "chapter-a", shotId: "shot-1", role: "sfx", sourcePath: "/abs/s.wav" },
    ]]);
    expect(rig.write).toHaveBeenCalledTimes(1);
    expect(rig.updateStoryboard).toHaveBeenCalledTimes(1);
  });

  it("起生成前取不到范围(镜版本对不上)→ 不起生成,原因抛出去", async () => {
    const rig = makeRig({ studio: studioState({ outputVersion: 2 }) });
    const gen = sfxGen();
    await expect(runCanvasShotSfxGenerate(rig.input(), shotStash(), gen)).rejects.toThrow("分镜版本已更新，请刷新清单后重试");
    expect(gen.checkReady).not.toHaveBeenCalled();
    expect(gen.generate).not.toHaveBeenCalled();
  });

  it("生成期间镜版本变了 → 结果不写回(importAudio、write、updateStoryboard 零调用)", async () => {
    const rig = makeRig();
    const gen = sfxGen();
    const pending = deferred<{ status: string; outputPath: string }>();
    gen.generate.mockReturnValue(pending.promise);
    const running = runCanvasShotSfxGenerate(rig.input(), shotStash(), gen);
    await waitFor(() => expect(gen.generate).toHaveBeenCalledTimes(1));
    rig.setStudio(studioState({ outputVersion: 2 }));
    await act(async () => { pending.resolve({ status: "accepted", outputPath: "/abs/s.wav" }); });
    await running;
    expect(rig.importAudio).not.toHaveBeenCalled();
    expect(rig.write).not.toHaveBeenCalled();
    expect(rig.updateStoryboard).not.toHaveBeenCalled();
  });

  it("模型未下载 → 不自动下载、不起生成,提示去设置", async () => {
    const rig = makeRig();
    const gen = sfxGen();
    gen.checkReady.mockResolvedValue("missing");
    await runCanvasShotSfxGenerate(rig.input(), shotStash(), gen);
    expect(gen.notifyMissing).toHaveBeenCalledTimes(1);
    expect(gen.generate).not.toHaveBeenCalled();
    expect(rig.importAudio).not.toHaveBeenCalled();
  });
});

describe("runCanvasShotQueueAction(重试 / 取消分镜;判据同旧页)", () => {
  const job = (status: string) => ({
    jobId: "job-1", status, projectId: "project-a", createdAt: 100,
    target: { kind: "shot", chapterId: "chapter-a", shotId: "shot-1", shotRevision: 1 },
  });
  const queueInput = (rig: ReturnType<typeof makeRig>, status: string) => ({
    ...rig.input(), storyboards: [SHOT], jobs: [job(status)] as never[], currentShotSlots: [] as never[],
  });

  it("状态 failed → retry(job-1) 恰一次;状态 running → cancel(job-1) 恰一次;置忙先真后假", async () => {
    const rig = makeRig();
    await runCanvasShotQueueAction(queueInput(rig, "failed"), "shot-1", "retry");
    expect(rig.retry.mock.calls).toEqual([["job-1"]]);
    expect(rig.cancel).not.toHaveBeenCalled();
    expect(rig.setBusy.mock.calls.map(([busy]) => busy)[0]).toBe(true);
    expect(rig.setBusy.mock.calls.at(-1)?.[0]).toBe(false);
    rig.retry.mockClear();
    await runCanvasShotQueueAction(queueInput(rig, "running"), "shot-1", "cancel");
    expect(rig.cancel.mock.calls).toEqual([["job-1"]]);
    expect(rig.retry).not.toHaveBeenCalled();
  });

  it("当前任务态不在允许集合(成功态重试、失败态取消、没有任务)→ 不调 remotionQueue、回一句可读原因", async () => {
    const rig = makeRig();
    await expect(runCanvasShotQueueAction(queueInput(rig, "succeeded"), "shot-1", "retry")).rejects.toThrow(/重试/);
    await expect(runCanvasShotQueueAction(queueInput(rig, "failed"), "shot-1", "cancel")).rejects.toThrow(/取消/);
    await expect(runCanvasShotQueueAction({ ...rig.input(), storyboards: [SHOT], jobs: [], currentShotSlots: [] }, "shot-1", "retry")).rejects.toThrow(/重试/);
    expect(rig.retry).not.toHaveBeenCalled();
    expect(rig.cancel).not.toHaveBeenCalled();
    expect(rig.read).not.toHaveBeenCalled();
  });
});

describe("buildChapterAudioPanelState / shotAudioFields(下发给画布的现态;不含路径)", () => {
  const binding = bgmBinding();
  const base = {
    chapterId: "chapter-a", currentChapterId: "chapter-a", manifest: manifest([binding]), status: "已加载", error: null, busy: false,
    generating: null,
    batch: { ...bgmBatchInitialState, phase: "selecting" as const, total: 2, done: 2, candidates: [
      { seed: 42, filename: "a.flac", filePath: "/proj/media/audio/a.flac", url: null, durationSeconds: 12.5 },
    ] },
    score: { ...bgmScoreInitialState, phase: "editing" as const, abcText: "X:1\n" },
    cover: { ...bgmCoverInitialState, phase: "ready" as const, assets: [{ id: "asset-1", name: "ref.flac", url: "asset-file://audio/ref.flac", filename: "ref.flac" }], selectedAssetId: "asset-1" },
  };

  it("绑定卡的数值字段与 ducking 四项逐字段带出,bindings 里没有 source 键", () => {
    const state = buildChapterAudioPanelState({ ...base, manifest: { ...manifest([binding]), revision: 9 } });
    expect(state).toMatchObject({
      manifestReady: true, revision: 9, status: "已加载", error: null, busy: false, generating: null,
      bindings: [{
        role: "bgm", bindingId: binding.bindingId, sourceDurationUs: 5_000_000, sourceStartUs: 0, chapterStartUs: 0, durationUs: 5_000_000,
        volume: 0.25, fadeInUs: 120_000, fadeOutUs: 400_000, envelopeGain: 1,
        ducking: { enabled: true, reductionDb: -12, attackUs: 120_000, releaseUs: 400_000 },
      }],
      batch: { phase: "selecting", total: 2, done: 2 },
      score: { phase: "editing", abcText: "X:1\n", error: null },
      cover: { phase: "ready", selectedAssetId: "asset-1", error: null },
    });
    expect(state!.bindings[0]).not.toHaveProperty("source");
    expect(JSON.stringify(state)).not.toContain("/proj/media/audio");
  });

  it("候选只带 index/filename/durationSeconds/seed(不带路径);参考曲只带 id/name;defaults 两个串等于导出常量", () => {
    const state = buildChapterAudioPanelState(base)!;
    expect(state.batch.candidates).toEqual([{ index: 1, filename: "a.flac", durationSeconds: 12.5, seed: 42 }]);
    expect(state.cover.assets).toEqual([{ id: "asset-1", name: "ref.flac" }]);
    expect(state.defaults).toEqual({ style: YUE2_BGM_STYLE_DEFAULT, lyrics: YUE2_BGM_LYRICS_IRON });
    expect(JSON.stringify(state)).not.toContain("filePath");
    expect(JSON.stringify(state)).not.toContain("asset-file://");
  });

  it("章与钩的章不一致回 null;manifest 缺席=manifestReady:false、revision:null", () => {
    expect(buildChapterAudioPanelState({ ...base, currentChapterId: "chapter-b" })).toBeNull();
    expect(buildChapterAudioPanelState({ ...base, manifest: null })).toMatchObject({ manifestReady: false, revision: null, bindings: [] });
  });

  it("shotAudioFields:配音看 ttsInputFingerprint、音效看有没有 sfx 绑定;任务态按两个集合折成 retry / cancel,找不到任务不带键", () => {
    const bound = [
      { role: "voice", ttsInputFingerprint: "v".repeat(8) }, { role: "sfx" },
    ] as unknown as StoryboardItem["shotAudioBindings"];
    expect(shotAudioFields({ id: "shot-1", shotAudioBindings: bound } as unknown as StoryboardItem, { status: "failed" } as never))
      .toEqual({ voiceBound: true, sfxBound: true, queueAction: "retry" });
    expect(shotAudioFields(SHOT, { status: "running" } as never)).toEqual({ voiceBound: false, sfxBound: false, queueAction: "cancel" });
    expect(shotAudioFields(SHOT, { status: "succeeded" } as never)).toEqual({ voiceBound: false, sfxBound: false });
    expect(shotAudioFields(SHOT, undefined)).toEqual({ voiceBound: false, sfxBound: false });
  });
});

describe("AC-21.3 同一个保存函数(行为例:旧页路径对画布钩,替身收到的入参逐字段相等)", () => {
  let read: Mock<(...args: any[]) => any>;
  let importAudio: Mock<(...args: any[]) => any>;
  let write: Mock<(...args: any[]) => any>;
  let closeSession: Mock<(...args: any[]) => any>;
  let picker: Mock<() => Promise<string | null>>;
  /** 同一组 window.* 替身;钩的 deps 回同一组替身与同一份 manifest。 */
  function shared(base: RemotionChapterManifestV2) {
    read = vi.fn(async () => ({ status: "ready", manifest: base }));
    importAudio = vi.fn(async () => importedAudio);
    write = vi.fn(async () => ({ status: "written", revision: base.revision + 1 }));
    closeSession = vi.fn(async () => undefined);
    picker = vi.fn(async () => "/abs/a.mp3");
    window.remotionChapterManifest = { read, importAudio, write } as unknown as NonNullable<Window["remotionChapterManifest"]>;
    window.remotionStudio = { closeSession } as unknown as NonNullable<Window["remotionStudio"]>;
    window.studioAssets = { list: vi.fn(async () => ({ items: [] })) } as unknown as NonNullable<Window["studioAssets"]>;
    // 钩这一路用的桥=同一组替身(getManifest 回同一份 manifest;setter 照 rig 的)
    const rig = makeRig({ manifest: base });
    const deps: ChapterAudioDeps = {
      ...rig.deps, closeSession, bridge: { read, importAudio, write } as unknown as ManifestBridge,
    };
    return {
      input: (): CanvasAudioActionInput => ({ projectId: "project-a", episodeId: "chapter-a", request: rig.request, deps }),
    };
  }

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
  });

  it("导入 BGM:旧页点「导入BGM」与画布钩 runCanvasChapterAudioImport 各绑定一次,importAudio 与 write 入参 toEqual", async () => {
    const base = manifest();
    const rig = shared(base);
    const view = render(<WorkbenchTab projectId="project-a" episodeId="chapter-a" storyboards={[]} />);
    const button = await view.findByRole("button", { name: "导入BGM" });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    Object.assign(window.studioAssets!, { selectAudioFile: picker });
    fireEvent.click(button);
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    const [oldImport] = importAudio.mock.calls;
    const [oldWrite] = write.mock.calls;
    view.unmount();
    importAudio.mockClear();
    write.mockClear();

    await runCanvasChapterAudioImport({ ...rig.input(), pickAudioFile: picker }, "bgm");

    expect(importAudio.mock.calls).toEqual([oldImport]);
    expect(write.mock.calls).toEqual([oldWrite]);
    expect(write.mock.calls[0]![0]).toMatchObject({ expectedRevision: 7 });
    expect(write.mock.calls[0]![0].manifest.sharedAudioBindings).toHaveLength(1);
    expect(closeSession).toHaveBeenCalledTimes(2);
  });

  it("数值修改:旧页把「对白 ducking reduction(dB)」改成 -18 后失焦,对画布 runCanvasChapterAudioUpdate,write 入参 toEqual", async () => {
    const base = manifest([bgmBinding()]);
    const rig = shared(base);
    const view = render(<WorkbenchTab projectId="project-a" episodeId="chapter-a" storyboards={[]} />);
    const input = await view.findByRole("spinbutton", { name: "对白 ducking reduction(dB)" });
    fireEvent.change(input, { target: { value: "-18" } });
    fireEvent.blur(input);
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    const [oldWrite] = write.mock.calls;
    view.unmount();
    write.mockClear();

    await runCanvasChapterAudioUpdate(rig.input(), JSON.stringify({ role: "bgm", patch: { "ducking.reductionDb": -18 } }));

    expect(write.mock.calls).toEqual([oldWrite]);
    expect(write.mock.calls[0]![0].manifest.sharedAudioBindings[0].ducking.reductionDb).toBe(-18);
  });
});

describe("AC-21.4 同一份数据(经画布钩绑定后,工作台读口认得那条绑定)", () => {
  it("夹具有一条环境声绑定;画布钩导入背景音乐后,拿 write 收到的 sharedAudioBindings 跑 mapChapterAudioBindings → 条目 1 变 2,多的那条 role 是 bgm", async () => {
    const ambience = { ...bgmBinding(), bindingId: "ambience:aaaaaaaaaaaaaa", role: "ambience", renderScope: "chapter",
      source: { kind: "project-file", projectId: "project-a", relativePath: "remotion/audio/chapter-a/shared/ambience/rain.mp3", contentSha256: "c".repeat(64) } } as RemotionChapterAudioBindingV2;
    const before = mapChapterAudioBindings(manifest([ambience]).sharedAudioBindings, { resolveSource: (rel) => "/proj/" + rel });
    expect(before).toHaveLength(1);
    const rig = makeRig({ manifest: manifest([ambience]) });
    await runCanvasChapterAudioImport(rig.input(), "bgm");
    const written = rig.writeRequest().manifest.sharedAudioBindings;
    const after = mapChapterAudioBindings(written, { resolveSource: (rel) => "/proj/" + rel });
    expect(after).toHaveLength(2);
    expect(after.map((entry) => entry.role).sort()).toEqual(["ambience", "bgm"]);
  });
});

describe("同函数证明·画布半边(源文本钉;AC-21.3 第二条)", () => {
  const code = (file: string) => readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  it("画布钩体与 React 钩里五个写法各 0 处(写入全在 chapter-audio-io)", () => {
    for (const file of ["frontend/components/panels/studio/canvas-audio-hooks.ts", "frontend/components/panels/studio/useCanvasAudioActions.ts"]) {
      const source = code(file);
      for (const pattern of ["bridge.write(", "bridge.importAudio(", "window.remotionQueue", "queue.retry(", "queue.cancel("]) {
        expect(source, `${file} 不含 ${pattern}`).not.toContain(pattern);
      }
    }
  });
  it("画布钩体与 React 钩零定时器、不经手浏览器存储", () => {
    for (const file of ["frontend/components/panels/studio/canvas-audio-hooks.ts", "frontend/components/panels/studio/useCanvasAudioActions.ts"]) {
      const source = code(file);
      expect(source).not.toMatch(/setInterval\(|setTimeout\(/);
      expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB/);
    }
  });
});

describe("给人看的句子不说内部词(源文本钉;一个东西一个名字,界面不说内部词)", () => {
  const HOST_FILES = ["frontend/components/panels/studio/canvas-audio-hooks.ts", "frontend/components/panels/studio/useCanvasAudioActions.ts"];
  // 只看会变成提示 / 回执 / 进度字 / 状态字的那几处:抛错、setError、setStatus、toast、进度、值是一句话的常量——
  // 从那一处起、到语句结束(括号配平且以分号收尾)为止;注释、同一行前面的代码里的键名与角色值、取件路径表
  // (它们不给人看)不算。取件校验那几句沿既有画布钩的句式,这里只查内部词表。
  const MESSAGE_START = /new Error\(|\.setError\(|\.setStatus\(|toast\.(?:success|warning|error|info)\(|onProgress\(|Promise\.reject\(|^\s*(?:export )?const (?:(?:unreadable|allowed) = |[A-Z_]+ = ["`])/;
  const INTERNAL = /BGM|ducking|manifest|bridge|bgm|ambience|JSON|载荷|补丁|reduction/i;
  const LITERAL = /`[^`]*`|"[^"]*"/g;
  // 注释抹成等行数的空白(行号不挪,报出来能直接对上文件)
  const blank = (text: string) => text.replace(/[^\n]/g, " ");
  const code = (file: string) => readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/^\s*\/\/.*$/gm, blank);
  it("两件实现里的报错句、提示句、状态句、进度句与消息常量都不带内部词", () => {
    const offenders: string[] = [];
    for (const file of HOST_FILES) {
      let depth = 0;
      let open = false;
      code(file).split("\n").forEach((line, index) => {
        const cut = line.search(MESSAGE_START);
        if (cut >= 0) {
          depth = 0;
          open = true;
        }
        if (!open) return;
        const tail = cut >= 0 ? line.slice(cut) : line;
        for (const literal of tail.match(LITERAL) ?? []) {
          if (INTERNAL.test(literal)) offenders.push(`${file}:${index + 1} ${literal}`);
        }
        const bare = tail.replace(/`[^`]*`|"[^"]*"/g, "");
        depth += (bare.match(/\(/g) ?? []).length - (bare.match(/\)/g) ?? []).length;
        open = depth > 0 || !/;\s*$/.test(line);
      });
    }
    expect(offenders).toEqual([]);
  });
});
