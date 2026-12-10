// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { StoryboardItem } from "@/types/studio";
import type { RemotionChapterManifestV2 } from "@/types/remotion-workspace";
import {
  YUE2_BGM_API_WORKFLOW_ID,
  YUE2_BGM_STYLE_DEFAULT,
  bindChapterShotSfx,
  captureChapterShotSfxOrigin,
  importChapterAudioFromPath,
  runChapterBgmGenerate,
  runShotQueueAction,
  updateChapterSharedAudio,
  writeChapterSharedAudio,
  type ChapterAudioDeps,
  type ChapterAudioOrigin,
  type ChapterBgmGenerateDeps,
  type ShotSfxOrigin,
  type ShotSfxStudioState,
} from "./chapter-audio-io";

type ManifestBridge = NonNullable<Window["remotionChapterManifest"]>;
type WriteRequest = Parameters<ManifestBridge["write"]>[0];
type ImportRequest = Parameters<ManifestBridge["importAudio"]>[0];
type WriteReply = Awaited<ReturnType<ManifestBridge["write"]>>;
type ImportedAudio = Awaited<ReturnType<ManifestBridge["importAudio"]>>;
type QueueBridge = NonNullable<Window["remotionQueue"]>;
type ExecuteResult = Awaited<ReturnType<ChapterBgmGenerateDeps["execute"]>>;
type ExecuteCall = Parameters<ChapterBgmGenerateDeps["execute"]>;

/** 范围四项:isCurrent 恒真、assertCurrent 空操作(范围守卫的变体在例里换 isCurrent / getActiveProjectId)。 */
const scope: ChapterAudioOrigin = {
  projectId: "project-a",
  chapterId: "chapter-a",
  isCurrent: () => true,
  assertCurrent: () => {},
};

function mediaRef(projectId: string, relativePath: string) {
  return {
    kind: "project-file" as const,
    projectId,
    relativePath,
    contentSha256: "a".repeat(64),
    provenance: { sourceKind: "imported" as const, sourceId: "fixture-a", sourceVersion: "1" },
  };
}

/** 章 manifest 夹具:修订号 7、项目 project-a、章 chapter-a、共享绑定为空、shots 里一镜 shot-1(第 1 版)。 */
function manifest(): RemotionChapterManifestV2 {
  return {
    schemaVersion: 2,
    manifestFingerprint: "m".repeat(64),
    projectId: "project-a",
    chapterId: "chapter-a",
    revision: 7,
    sourceSnapshotHash: "s".repeat(64),
    requiredShotIds: ["shot-1"],
    sharedAudioBindings: [],
    shots: [{
      shotId: "shot-1",
      storyboardId: "shot-1",
      index: 1,
      revision: 1,
      sourceFingerprint: "a".repeat(64),
      durationUs: 1_000_000,
      visualSource: mediaRef("project-a", "remotion/chapter-a/shot-1.png"),
      audioBindings: [],
      motion: {},
      transform: {},
    }],
    renderSettings: {},
    createdAt: 1,
    updatedAt: 1,
  } as unknown as RemotionChapterManifestV2;
}

/** studio 切片夹具:模块体用到的两项,加 tryResolveProductionEpisodeId 认的章定位字段(当前章 = chapter-a)。 */
function studioState(shot: Partial<StoryboardItem> = {}): ShotSfxStudioState {
  return {
    storyboards: [{
      id: "shot-1",
      episodeId: "chapter-a",
      index: 1,
      outputVersion: 1,
      state: "ready",
      stale: false,
      ...shot,
    } as StoryboardItem],
    chapterSwitchLoading: false,
    agentWorkData: [],
    novelChapters: [],
    scriptPlans: [],
    activeChapterId: "chapter-a",
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

/** 全依赖注入替身;getManifest / getStudioState / getActiveProjectId 都是调用时现取。 */
function makeRig(options: { revision?: number; importedProjectId?: string } = {}) {
  let current: RemotionChapterManifestV2 | null = { ...manifest(), revision: options.revision ?? 7 };
  let studio = studioState();
  let activeProjectId = "project-a";
  const imported: ImportedAudio = {
    durationUs: 1_000_000,
    streams: ["audio"],
    sizeBytes: 3,
    source: mediaRef(options.importedProjectId ?? "project-a", "remotion/audio/chapter-a/shared/bgm/a.mp3"),
  };
  const write = vi.fn<(request: WriteRequest) => Promise<WriteReply>>(async () => (
    { status: "written", revision: 8, manifestFingerprint: "f".repeat(64) }
  ));
  const importAudio = vi.fn<(request: ImportRequest) => Promise<ImportedAudio>>(async () => imported);
  const retry = vi.fn(async (_jobId: string): Promise<{ accepted: boolean; jobId?: string; reason?: string; message?: string }> => (
    { accepted: true, jobId: "job-1" }
  ));
  const cancel = vi.fn(async (_jobId: string): Promise<{ success: boolean; jobId: string; canceled: boolean; error?: string }> => (
    { success: true, jobId: "job-1", canceled: true }
  ));
  const setManifest = vi.fn<(next: RemotionChapterManifestV2 | null) => void>((next) => { current = next; });
  const setStatus = vi.fn<(message: string) => void>();
  const setBusy = vi.fn<(busy: boolean) => void>();
  const setError = vi.fn<(message: string | null) => void>();
  const closeSession = vi.fn<(projectId: string) => Promise<unknown> | undefined>(async () => undefined);
  const updateStoryboard = vi.fn<(shotId: string, patch: Partial<StoryboardItem>) => void>();
  const deps: ChapterAudioDeps = {
    origin: scope,
    captureOrigin: vi.fn(() => scope),
    getManifest: vi.fn(() => current),
    setManifest,
    setStatus,
    setBusy,
    setError,
    closeSession,
    bridge: {
      read: vi.fn(),
      write,
      importAudio,
      writeGeneratedShotAudio: vi.fn(),
      probeAudio: vi.fn(),
    } as unknown as ManifestBridge,
    remotionQueue: {
      get: vi.fn(),
      enqueueShot: vi.fn(),
      retry,
      cancel,
      switchProject: vi.fn(),
      onJob: vi.fn(() => () => {}),
    } as unknown as QueueBridge,
    getStudioState: () => studio,
    getActiveProjectId: () => activeProjectId,
    updateStoryboard,
    shotSfxLock: { current: null },
  };
  return {
    deps, write, importAudio, retry, cancel, setManifest, setStatus, setBusy, setError, closeSession, updateStoryboard,
    manifestValue: () => current,
    setManifestValue: (next: RemotionChapterManifestV2 | null) => { current = next; },
    setStudio: (next: ShotSfxStudioState) => { studio = next; },
    setActiveProjectId: (next: string) => { activeProjectId = next; },
  };
}

const writeRequest = (rig: ReturnType<typeof makeRig>, index = 0): WriteRequest => rig.write.mock.calls[index][0];

describe("importChapterAudioFromPath(章级共享音频导入绑定)", () => {
  it("bgm:importAudio 入参 → 写 expectedRevision=7、修订号 8、恰一条 bgm 绑定(音量与对白闪避默认值)→ 关会话", async () => {
    const rig = makeRig();

    await expect(importChapterAudioFromPath(rig.deps, "bgm", "/abs/a.mp3")).resolves.toBe(true);

    expect(rig.importAudio).toHaveBeenCalledTimes(1);
    expect(rig.importAudio.mock.calls[0][0]).toEqual({
      projectId: "project-a", chapterId: "chapter-a", role: "bgm", sourcePath: "/abs/a.mp3",
    });
    expect(rig.write).toHaveBeenCalledTimes(1);
    const request = writeRequest(rig);
    expect(request.projectId).toBe("project-a");
    expect(request.chapterId).toBe("chapter-a");
    expect(request.expectedRevision).toBe(7);
    expect(request.manifest.revision).toBe(8);
    expect(request.manifest.sharedAudioBindings).toHaveLength(1);
    expect(request.manifest.sharedAudioBindings[0]).toMatchObject({
      role: "bgm",
      renderScope: "chapter",
      projectId: "project-a",
      chapterId: "chapter-a",
      volume: 0.25,
      ducking: { enabled: true, reductionDb: -12 },
    });
    expect(request.manifest.sharedAudioBindings[0].bindingFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(request.manifest.manifestFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(rig.closeSession).toHaveBeenCalledTimes(1);
    expect(rig.closeSession).toHaveBeenCalledWith("project-a");
    expect(rig.setManifest).toHaveBeenCalledTimes(1);
    expect(rig.setStatus).toHaveBeenLastCalledWith("已保存");
    expect(rig.setBusy.mock.calls.map(([busy]) => busy)[0]).toBe(true);
    expect(rig.setBusy.mock.calls.at(-1)?.[0]).toBe(false);
    expect(rig.setError).toHaveBeenLastCalledWith(null);
  });

  it("ambience:音量 0.2、对白闪避默认关", async () => {
    const rig = makeRig();

    await expect(importChapterAudioFromPath(rig.deps, "ambience", "/abs/a.mp3")).resolves.toBe(true);

    expect(rig.importAudio.mock.calls[0][0]).toMatchObject({ role: "ambience", sourcePath: "/abs/a.mp3" });
    const [binding] = writeRequest(rig).manifest.sharedAudioBindings;
    expect(binding).toMatchObject({ role: "ambience", volume: 0.2, ducking: { enabled: false } });
  });
});

describe("writeChapterSharedAudio(章级共享音频写口)", () => {
  it("getManifest() 回 null → 抛「当前章节缺少可写的 V2 manifest」,write 零调用", async () => {
    const rig = makeRig();
    rig.setManifestValue(null);

    await expect(writeChapterSharedAudio(rig.deps, updateBinding())).rejects.toThrow("当前章节缺少可写的 V2 manifest");
    expect(rig.write).not.toHaveBeenCalled();
  });

  it.each([
    ["项目", { projectId: "project-b" }],
    ["章", { chapterId: "chapter-b" }],
    ["来源项目", { source: mediaRef("project-b", "remotion/audio/b.wav") }],
  ] as const)("绑定的%s对不上 → 抛「章节音频配置身份不匹配」,write 零调用", async (_label, patch) => {
    const rig = makeRig();

    await expect(writeChapterSharedAudio(rig.deps, { ...updateBinding(), ...patch })).rejects.toThrow("章节音频配置身份不匹配");
    expect(rig.write).not.toHaveBeenCalled();
  });

  it("写时重取修订号:调用前 manifest 改成第 9 版 → expectedRevision 是 9", async () => {
    const rig = makeRig({ revision: 7 });
    rig.setManifestValue({ ...manifest(), revision: 9 });

    await writeChapterSharedAudio(rig.deps, updateBinding());

    expect(writeRequest(rig).expectedRevision).toBe(9);
    expect(writeRequest(rig).manifest.revision).toBe(10);
  });
});

describe("updateChapterSharedAudio(数值修改)", () => {
  it("合并补丁、重算绑定指纹 → 经同一个写口写入(expectedRevision 取现值)", async () => {
    const rig = makeRig();
    const current = { ...manifest(), sharedAudioBindings: [{ ...updateBinding(), volume: 0.25 }] } as RemotionChapterManifestV2;
    rig.setManifestValue(current);

    await updateChapterSharedAudio(rig.deps, current.sharedAudioBindings[0], { volume: 0.5 });

    expect(rig.write).toHaveBeenCalledTimes(1);
    const request = writeRequest(rig);
    expect(request.expectedRevision).toBe(7);
    expect(request.manifest.sharedAudioBindings).toHaveLength(1);
    expect(request.manifest.sharedAudioBindings[0].volume).toBe(0.5);
    expect(request.manifest.sharedAudioBindings[0].bindingFingerprint).not.toBe(updateBinding().bindingFingerprint);
    expect(request.manifest.sharedAudioBindings[0].bindingFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(rig.setError).toHaveBeenLastCalledWith(null);
  });

  it("写口抛错 → 不外抛,setError 收到那句", async () => {
    const rig = makeRig();
    rig.setManifestValue(null);

    await expect(updateChapterSharedAudio(rig.deps, updateBinding(), { volume: 0.5 })).resolves.toBeUndefined();

    expect(rig.write).not.toHaveBeenCalled();
    expect(rig.setError).toHaveBeenLastCalledWith("当前章节缺少可写的 V2 manifest");
  });
});

function updateBinding(): RemotionChapterManifestV2["sharedAudioBindings"][number] {
  return {
    schemaVersion: 2,
    bindingId: "bgm-1",
    bindingFingerprint: "f".repeat(64),
    projectId: "project-a",
    chapterId: "chapter-a",
    source: mediaRef("project-a", "remotion/audio/chapter-a/shared/bgm/bgm.wav"),
    sourceFingerprint: "a".repeat(64),
    sourceDurationUs: 5_000_000,
    sourceStartUs: 0,
    chapterStartUs: 0,
    durationUs: 5_000_000,
    volume: 0.25,
    fadeInUs: 120_000,
    fadeOutUs: 400_000,
    envelope: [{ timeUs: 0, gain: 1 }, { timeUs: 5_000_000, gain: 1 }],
    renderScope: "chapter",
    role: "bgm",
    ducking: { enabled: true, reductionDb: -12, attackUs: 120_000, releaseUs: 400_000 },
  };
}

describe("captureChapterShotSfxOrigin(取范围)", () => {
  it("范围在、镜在 manifest 与 store 里且版本一致 → 回发起时的 scope、manifest 对象、镜号与修订号", () => {
    const rig = makeRig();

    const origin = captureChapterShotSfxOrigin(rig.deps, "shot-1");

    expect(origin).toEqual({ scope, manifest: rig.manifestValue(), shotId: "shot-1", shotRevision: 1 });
    expect(origin?.manifest).toBe(rig.manifestValue());
    expect(rig.setError).not.toHaveBeenCalled();
  });

  it.each([
    ["镜不在 manifest 的 shots 里", (next: RemotionChapterManifestV2) => ({ ...next, shots: [] })],
    ["manifest 的项目对不上", (next: RemotionChapterManifestV2) => ({ ...next, projectId: "project-b" })],
    ["manifest 的章对不上", (next: RemotionChapterManifestV2) => ({ ...next, chapterId: "chapter-b" })],
  ] as const)("%s → 回 null,报「当前分镜缺少音频导入所需的 bridge、manifest 或身份」", (_label, change) => {
    const rig = makeRig();
    rig.setManifestValue(change(rig.manifestValue()!));

    expect(captureChapterShotSfxOrigin(rig.deps, "shot-1")).toBeNull();
    expect(rig.setError).toHaveBeenCalledTimes(1);
    expect(rig.setError).toHaveBeenCalledWith("当前分镜缺少音频导入所需的 bridge、manifest 或身份");
  });

  it("manifest 缺席 → 回 null,报同一句", () => {
    const rig = makeRig();
    rig.setManifestValue(null);

    expect(captureChapterShotSfxOrigin(rig.deps, "shot-1")).toBeNull();
    expect(rig.setError).toHaveBeenCalledWith("当前分镜缺少音频导入所需的 bridge、manifest 或身份");
  });

  it.each([
    ["镜不在 store 里", studioState({ id: "shot-other" })],
    ["镜在别的章", studioState({ episodeId: "chapter-b" })],
    ["镜版本与 manifest 修订号对不上", studioState({ outputVersion: 2 })],
  ] as const)("%s → 回 null,报「分镜版本已更新，请刷新清单后重试」", (_label, studio) => {
    const rig = makeRig();
    rig.setStudio(studio);

    expect(captureChapterShotSfxOrigin(rig.deps, "shot-1")).toBeNull();
    expect(rig.setError).toHaveBeenCalledTimes(1);
    expect(rig.setError).toHaveBeenCalledWith("分镜版本已更新，请刷新清单后重试");
  });

  it.each([
    ["项目切走", (rig: ReturnType<typeof makeRig>) => rig.setActiveProjectId("project-b")],
    ["正在切章", (rig: ReturnType<typeof makeRig>) => rig.setStudio({ ...studioState(), chapterSwitchLoading: true })],
    ["当前章定位到别章", (rig: ReturnType<typeof makeRig>) => rig.setStudio({ ...studioState(), activeChapterId: "chapter-b" })],
  ] as const)("范围已失效(%s)→ 回 null,不报错", (_label, invalidate) => {
    const rig = makeRig();
    invalidate(rig);

    expect(captureChapterShotSfxOrigin(rig.deps, "shot-1")).toBeNull();
    expect(rig.setError).not.toHaveBeenCalled();
  });
});

describe("bindChapterShotSfx(分镜音效绑定链)", () => {
  const captured = (rig: ReturnType<typeof makeRig>): ShotSfxOrigin => {
    const origin = captureChapterShotSfxOrigin(rig.deps, "shot-1");
    if (!origin) throw new Error("夹具里取不到范围");
    return origin;
  };
  const shotBindings = (request: WriteRequest) =>
    request.manifest.shots.find((shot) => shot.shotId === "shot-1")?.audioBindings ?? [];

  it("链内取路径 → importAudio 带镜号与 role:sfx → 写镜绑定 → 写时现取分镜后 updateStoryboard", async () => {
    const rig = makeRig();
    const origin = captured(rig);
    const resolvePath = vi.fn(async () => "/abs/s.wav");

    await expect(bindChapterShotSfx(rig.deps, origin, resolvePath)).resolves.toBeUndefined();

    expect(resolvePath).toHaveBeenCalledTimes(1);
    expect(rig.importAudio).toHaveBeenCalledTimes(1);
    expect(rig.importAudio.mock.calls[0][0]).toEqual({
      projectId: "project-a", chapterId: "chapter-a", shotId: "shot-1", role: "sfx", sourcePath: "/abs/s.wav",
    });
    expect(rig.write).toHaveBeenCalledTimes(1);
    const request = writeRequest(rig);
    expect(request.expectedRevision).toBe(7);
    expect(request.manifest.revision).toBe(8);
    expect(shotBindings(request).filter((item) => item.role === "sfx")).toHaveLength(1);
    expect(shotBindings(request)[0]).toMatchObject({ role: "sfx", renderScope: "shot", shotId: "shot-1", shotRevision: 1, volume: 1 });
    expect(rig.updateStoryboard).toHaveBeenCalledTimes(1);
    expect(rig.updateStoryboard.mock.calls[0][0]).toBe("shot-1");
    const patch = rig.updateStoryboard.mock.calls[0][1];
    expect((patch.shotAudioBindings ?? []).filter((item) => item.role === "sfx")).toHaveLength(1);
    expect(rig.closeSession).toHaveBeenCalledWith("project-a");
    expect(rig.setStatus).toHaveBeenLastCalledWith("已保存");
    expect(rig.deps.shotSfxLock.current).toBeNull();
    expect(rig.setBusy).toHaveBeenLastCalledWith(false);
  });

  it("resolvePath 回空串(取消选择)→ importAudio 零调用、锁放掉、置忙清除", async () => {
    const rig = makeRig();

    await bindChapterShotSfx(rig.deps, captured(rig), async () => "");

    expect(rig.importAudio).not.toHaveBeenCalled();
    expect(rig.write).not.toHaveBeenCalled();
    expect(rig.deps.shotSfxLock.current).toBeNull();
    expect(rig.setBusy).toHaveBeenLastCalledWith(false);
  });

  it("在途期间再调一次 → 第二次的 resolvePath 零调用(入口判锁)", async () => {
    const rig = makeRig();
    const gate = deferred<string>();
    const first = vi.fn(() => gate.promise);
    const second = vi.fn(async () => "/abs/b.wav");

    const running = bindChapterShotSfx(rig.deps, captured(rig), first);
    await bindChapterShotSfx(rig.deps, captured(rig), second);
    gate.resolve("/abs/s.wav");
    await running;

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    expect(rig.importAudio).toHaveBeenCalledTimes(1);
  });

  it("resolvePath 挂起期间镜版本变了 → importAudio、write、updateStoryboard 零调用", async () => {
    const rig = makeRig();
    const gate = deferred<string>();

    const running = bindChapterShotSfx(rig.deps, captured(rig), () => gate.promise);
    rig.setStudio(studioState({ outputVersion: 2 }));
    gate.resolve("/abs/s.wav");
    await running;

    expect(rig.importAudio).not.toHaveBeenCalled();
    expect(rig.write).not.toHaveBeenCalled();
    expect(rig.updateStoryboard).not.toHaveBeenCalled();
    expect(rig.deps.shotSfxLock.current).toBeNull();
  });

  it("导入结果的来源项目对不上 → setError 收到「导入音频不属于发起项目」、write 零调用、正常返回不抛", async () => {
    const rig = makeRig({ importedProjectId: "project-b" });

    await expect(bindChapterShotSfx(rig.deps, captured(rig), async () => "/abs/s.wav")).resolves.toBeUndefined();

    expect(rig.importAudio).toHaveBeenCalledTimes(1);
    expect(rig.setError).toHaveBeenCalledTimes(1);
    expect(rig.setError).toHaveBeenCalledWith("导入音频不属于发起项目");
    expect(rig.write).not.toHaveBeenCalled();
    expect(rig.deps.shotSfxLock.current).toBeNull();
  });

  it("范围失效之后出错 → setError 零调用(不在新范围里报旧操作的错)", async () => {
    const rig = makeRig();
    rig.write.mockImplementation(async () => {
      rig.setActiveProjectId("project-b");
      throw new Error("写失败");
    });

    await expect(bindChapterShotSfx(rig.deps, captured(rig), async () => "/abs/s.wav")).resolves.toBeUndefined();

    expect(rig.write).toHaveBeenCalledTimes(1);
    expect(rig.setError).not.toHaveBeenCalled();
    expect(rig.setManifest).not.toHaveBeenCalled();
    expect(rig.deps.shotSfxLock.current).toBeNull();
  });
});

describe("runShotQueueAction(重试 / 取消分镜)", () => {
  it("retry:remotionQueue.retry 恰一次带镜号;回执正常 → 清错误", async () => {
    const rig = makeRig();

    await expect(runShotQueueAction(rig.deps, "job-1", "retry")).resolves.toBeUndefined();

    expect(rig.retry).toHaveBeenCalledTimes(1);
    expect(rig.retry).toHaveBeenCalledWith("job-1");
    expect(rig.cancel).not.toHaveBeenCalled();
    expect(rig.setError).toHaveBeenLastCalledWith(null);
    expect(rig.setBusy.mock.calls.map(([busy]) => busy)).toEqual([true, false]);
  });

  it("retry 不被接受(回执带 message)→ setError 收到那句、正常返回不抛", async () => {
    const rig = makeRig();
    rig.retry.mockResolvedValueOnce({ accepted: false, reason: "queue-full", message: "队列已满,请稍后重试" });

    await expect(runShotQueueAction(rig.deps, "job-1", "retry")).resolves.toBeUndefined();

    expect(rig.retry).toHaveBeenCalledWith("job-1");
    expect(rig.setError).toHaveBeenLastCalledWith("队列已满,请稍后重试");
    expect(rig.setBusy).toHaveBeenLastCalledWith(false);
  });

  it("retry 不被接受(回执没带 message)→ 句是「无法重试：<reason>」", async () => {
    const rig = makeRig();
    rig.retry.mockResolvedValueOnce({ accepted: false, reason: "queue-full" });

    await expect(runShotQueueAction(rig.deps, "job-1", "retry")).resolves.toBeUndefined();

    expect(rig.setError).toHaveBeenLastCalledWith("无法重试：queue-full");
  });

  it("cancel 没成功 → setError 收到 result.error(缺省「取消未成功」)、正常返回不抛", async () => {
    const rig = makeRig();
    rig.cancel.mockResolvedValueOnce({ success: false, jobId: "job-1", canceled: false, error: "任务已在渲染" });

    await expect(runShotQueueAction(rig.deps, "job-1", "cancel")).resolves.toBeUndefined();

    expect(rig.cancel).toHaveBeenCalledTimes(1);
    expect(rig.cancel).toHaveBeenCalledWith("job-1");
    expect(rig.retry).not.toHaveBeenCalled();
    expect(rig.setError).toHaveBeenLastCalledWith("任务已在渲染");
  });

  it("cancel 没成功且没带 error → 句是「取消未成功」", async () => {
    const rig = makeRig();
    rig.cancel.mockResolvedValueOnce({ success: true, jobId: "job-1", canceled: false });

    await runShotQueueAction(rig.deps, "job-1", "cancel");

    expect(rig.setError).toHaveBeenLastCalledWith("取消未成功");
  });
});

function bridgeWorkflowText(graph: Record<string, unknown>): string {
  return JSON.stringify({ schemaVersion: 1, name: "test", graph });
}

function bgmWorkflowText(): string {
  return bridgeWorkflowText({
    "22": { class_type: "YuE2GenerateMusic", inputs: { style: "orig", lyrics: "orig", seed: 42 } },
    "23": { class_type: "YuE2GenerateABC", inputs: { style: "orig", lyrics: "orig", seed: 42 } },
  });
}

function makeGen(execute: ChapterBgmGenerateDeps["execute"], lyrics = "[intro]\n[verse]") {
  const persistAudio = vi.fn<ChapterBgmGenerateDeps["persistAudio"]>(async () => ({ filePath: "/project-a/song.flac" }));
  const gen: ChapterBgmGenerateDeps = {
    defaultLyrics: lyrics,
    fetchWorkflowText: vi.fn(async () => bgmWorkflowText()),
    execute,
    persistAudio,
    persistVideos: vi.fn(async () => ({ persisted: 0, failed: 0 })),
    onProgress: vi.fn<(message: string) => void>(),
    onToast: vi.fn<(level: "success" | "warning", message: string) => void>(),
  };
  return { gen, persistAudio, fetchWorkflowText: vi.mocked(gen.fetchWorkflowText), onProgress: vi.mocked(gen.onProgress), onToast: vi.mocked(gen.onToast), persistVideos: vi.mocked(gen.persistVideos) };
}

describe("runChapterBgmGenerate(本地生成 BGM 并绑定)", () => {
  it("有音频产物 → persistAudio 收到 (b64, 文件名, 项目) → 走章级绑定链 → 回 true", async () => {
    const rig = makeRig();
    const result: ExecuteResult = { audios: [{ b64: "AAAA", filename: "a.flac" }] };
    const execute = vi.fn<ChapterBgmGenerateDeps["execute"]>(async () => result);
    const { gen, persistAudio, fetchWorkflowText, persistVideos, onProgress } = makeGen(execute);

    await expect(runChapterBgmGenerate(rig.deps, { style: "guzheng", lyrics: "[intro]" }, gen)).resolves.toBe(true);

    expect(fetchWorkflowText).toHaveBeenCalledTimes(1);
    expect(fetchWorkflowText).toHaveBeenCalledWith(YUE2_BGM_API_WORKFLOW_ID);
    expect(fetchWorkflowText).toHaveBeenCalledWith("repo:3_声音/Yue2/yue2-bgm-纯音乐-lora版-api.json");
    expect(execute).toHaveBeenCalledTimes(1);
    const [payload, , options] = execute.mock.calls[0] as ExecuteCall;
    expect(payload.inputs.strings).toEqual({
      "22.style": "guzheng", "23.style": "guzheng", "22.lyrics": "[intro]", "23.lyrics": "[intro]",
    });
    expect(payload.timeoutS).toBe(1200);
    expect(options).toEqual({ pollTimeoutMs: 1_230_000 });
    expect(persistVideos).toHaveBeenCalledTimes(1);
    expect(persistVideos).toHaveBeenCalledWith(result, "project-a");
    expect(persistAudio).toHaveBeenCalledTimes(1);
    expect(persistAudio).toHaveBeenCalledWith("AAAA", "a.flac", "project-a");
    expect(rig.importAudio).toHaveBeenCalledTimes(1);
    expect(rig.importAudio.mock.calls[0][0]).toEqual({
      projectId: "project-a", chapterId: "chapter-a", role: "bgm", sourcePath: "/project-a/song.flac",
    });
    expect(rig.write).toHaveBeenCalledTimes(1);
    expect(writeRequest(rig).expectedRevision).toBe(7);
    expect(writeRequest(rig).manifest.revision).toBe(8);
    expect(writeRequest(rig).manifest.sharedAudioBindings[0].role).toBe("bgm");
    expect(onProgress).toHaveBeenLastCalledWith("写入项目并绑定本章 BGM…");
  });

  it("execute 没有音频产物 → 抛「工作流已完成但没有输出音频」,不落项目、不绑定", async () => {
    const rig = makeRig();
    const execute = vi.fn<ChapterBgmGenerateDeps["execute"]>(async () => ({ audios: [] }));
    const { gen, persistAudio } = makeGen(execute);

    await expect(runChapterBgmGenerate(rig.deps, { style: "guzheng", lyrics: "[intro]" }, gen))
      .rejects.toThrow("工作流已完成但没有输出音频");

    expect(persistAudio).not.toHaveBeenCalled();
    expect(rig.importAudio).not.toHaveBeenCalled();
    expect(rig.write).not.toHaveBeenCalled();
  });

  it("歌词给空白 → 两处歌词节点都拿到 gen.defaultLyrics", async () => {
    const rig = makeRig();
    const execute = vi.fn<ChapterBgmGenerateDeps["execute"]>(async () => ({ audios: [{ b64: "AAAA", filename: "a.flac" }] }));
    const { gen } = makeGen(execute, "[intro]\n[verse]");

    await runChapterBgmGenerate(rig.deps, { style: "guzheng", lyrics: "  " }, gen);

    const [payload] = execute.mock.calls[0] as ExecuteCall;
    expect(payload.inputs.strings["22.lyrics"]).toBe("[intro]\n[verse]");
    expect(payload.inputs.strings["23.lyrics"]).toBe("[intro]\n[verse]");
  });

  it("歌词给原串 → 两处歌词节点拿到的都是 trim 后的原串", async () => {
    const rig = makeRig();
    const execute = vi.fn<ChapterBgmGenerateDeps["execute"]>(async () => ({ audios: [{ b64: "AAAA", filename: "a.flac" }] }));
    const { gen } = makeGen(execute, "[intro]\n[verse]");

    await runChapterBgmGenerate(rig.deps, { style: "guzheng", lyrics: " [intro] " }, gen);

    const [payload] = execute.mock.calls[0] as ExecuteCall;
    expect(payload.inputs.strings["22.lyrics"]).toBe(" [intro] ".trim());
    expect(payload.inputs.strings["23.lyrics"]).toBe(" [intro] ".trim());
  });

  it("导出的风格默认值照旧页原文", () => {
    expect(YUE2_BGM_STYLE_DEFAULT).toBe(
      "guzheng and bamboo flute, serene traditional chinese instrumental, pentatonic, slow 65 bpm, cinematic ambience",
    );
  });
});

describe("同函数证明(源文本钉;AC-21.3 第二条)", () => {
  // 代码面(剥注释):计数只数真代码,注释里点到名字不算(写法照 ComfyCanvasStudio.test.tsx 人审钩那例)。
  const tabCode = readFileSync("frontend/components/panels/studio/WorkbenchTab.tsx", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("旧页不再自己调桥:五个写法各 0 处(写入全在 chapter-audio-io)", () => {
    for (const pattern of ["bridge.write(", "bridge.importAudio(", "window.remotionQueue", "queue.retry(", "queue.cancel("]) {
      expect(tabCode, pattern).not.toContain(pattern);
    }
  });

  it("旧页里对队列桥的任何成员调用 0 处", () => {
    expect(tabCode.match(/\bremotionQueue\s*\??\.\s*\w+\s*\(/g) ?? []).toHaveLength(0);
  });

  it("旧页里队列桥的名字只出现在转交处:解构 1 处 + 对象字面量的键与值 2 处,共 3 处", () => {
    expect(tabCode.match(/\bremotionQueue\b/g) ?? []).toHaveLength(3);
    expect(tabCode).toContain("const { remotionChapterManifest: bridge, remotionQueue } = window;");
    expect(tabCode).toContain("remotionQueue: remotionQueue!");
  });
});
