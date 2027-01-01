import { describe, expect, it, vi } from "vitest";
// 1116 P4 墙二根修钉:run 入口必须幂等 ensure TTS runtime(惰性启动缺口)
const startTtsRuntimeMock = vi.fn(() => Promise.resolve({ ok: true } as never));
vi.mock("@/lib/tts/client", () => ({ startTtsRuntime: () => startTtsRuntimeMock() }));
import {
  ChapterTtsCancellationController,
  prepareChapterMedia,
  runChapterAutoVideo,
  summarizeVideoUseBlockReason,
  type ChapterAutoVideoDependencies,
} from "./chapter-auto-video";
import type {
  ContinuityAssetVersion,
  StoryboardItem,
  StoryboardTtsJobV1,
} from "@/types/studio";
import type { RemotionShotAudioBindingV2 } from "@/types/remotion-workspace";
import type { VoiceProfile } from "@/types/tts";
import {
  approvedVisualReview,
  createHumanContinuityAssetApproval,
  normalizeContinuityAssetVersion,
  storyboardShotSemanticsFingerprint,
  visualContinuityFingerprint,
  visualReviewInputFingerprint,
} from "./visual-continuity";

function approvedSceneVersion(): ContinuityAssetVersion {
  return createHumanContinuityAssetApproval(normalizeContinuityAssetVersion({
    assetId: "scene:dock",
    versionId: "dock:main",
    assetKind: "scene",
    label: "码头正向主轴",
    referenceImagePaths: ["/dock.png"],
    reviewEvidencePaths: ["/reviews/dock_thumb.png"],
    reviewEvidenceSha256: ["a".repeat(64)],
    reviewEvidenceVerifiedAt: 1,
    sceneViewpointId: "dock:front",
    spatialLayout: "河岸、栈桥与仓棚位置固定",
    lightingDesign: "冷青晨雾",
    colorPalette: "墨青灰蓝",
    structurallyComplete: true,
    contentFingerprint: "",
    approved: false,
    source: "test-scene-bible",
  }), {
    status: "approved",
    evidencePaths: ["/reviews/dock_thumb.png"],
    reviewedAt: 10,
  });
}

/** 1125 人审硬门 fixture:合法 64hex 指纹(值本身不参与对账——prepare 门只查在位)。 */
const REVIEWED_FRAME_SHA = "e0ccabf029972221e9286d89c7defed59df3b3eeb84156e29d442e397df4596f";

function storyboard(index: number, overrides: Partial<StoryboardItem> = {}): StoryboardItem {
  const sceneVersion = approvedSceneVersion();
  const item: StoryboardItem = {
    id: `sb-${index}`,
    episodeId: "chapter-001",
    sourceId: "source-001",
    revision: 2,
    index,
    trackKey: "001", // Dynamic runtime key: {episodeNumber} (matches production.ts resolution)
    trackId: "track-1",
    duration: 4,
    prompt: `画面 ${index}`,
    videoDesc: `动作 ${index}`,
    assetIds: [],
    mediaRef: { kind: "image", path: `/frame-${index}.png` },
    audioRef: index === 1 ? { kind: "audio", path: "/audio-1.wav" } : undefined,
    state: "ready",
    speaker: index === 1 ? "旁白" : "独孤剑尘",
    speakerId: index === 1 ? "narrator" : "character:dugu",
    line: `台词 ${index}`,
    ttsSpokenText: `台词 ${index}`,
    durationTarget: 4,
    voiceStyle: "克制",
    requiresFixedVoice: true,
    shotSemantics: {
      sceneViewpointId: "dock:front",
      personFree: true,
      visibleCharacters: [],
      visibleProps: [],
      actionIn: index > 1 ? "承接前镜" : "建立场景",
      actionOut: "继续向右",
    },
    orderedReferenceManifest: [
      {
        order: 1,
        assetId: "scene:dock",
        versionId: "dock:main",
        imagePath: "/dock.png",
        assetKind: "scene",
        referenceRole: "scene-viewpoint",
        sceneViewpointId: "dock:front",
        contentFingerprint: sceneVersion.contentFingerprint,
        approvalFingerprint: sceneVersion.approvalFingerprint,
        approved: sceneVersion.approved,
      },
    ],
    continuityState: {
      groupId: "dock",
      previousStoryboardId: index > 1 ? `sb-${index - 1}` : undefined,
      sceneVersionId: "dock:main",
      sceneViewpointId: "dock:front",
      lighting: "冷青晨雾",
      palette: "墨青灰蓝",
      actionIn: index > 1 ? "承接前镜" : "建立场景",
      actionOut: "继续向右",
      characters: [],
      sourceSemanticsFingerprint: "",
      inputFingerprint: "",
    },
    ...overrides,
  };
  if (!overrides.continuityState) {
    item.continuityState!.sourceSemanticsFingerprint = storyboardShotSemanticsFingerprint(item.shotSemantics);
    item.continuityState!.inputFingerprint = visualContinuityFingerprint(item);
  }
  if (!Object.prototype.hasOwnProperty.call(overrides, "visualReview")) {
    item.visualReview = approvedVisualReview({
      reviewedAt: 1,
      evidencePaths: [`/frame-${index}.png`],
      sceneChecks: [{ sceneVersionId: "dock:main", passed: true }],
      propChecks: [],
      transitionChecks: index > 1 ? [{ previousStoryboardId: `sb-${index - 1}`, passed: true }] : [],
      textWatermarkCheck: { passed: true },
      inputFingerprint: visualReviewInputFingerprint(item),
    });
  }
  // 1125 人审硬门:与 visualReview 同规——overrides 未显式给 imageReview 键时
  // 缺省已批准(门禁专属用例再显式置 undefined/拆掉)。
  if (!Object.prototype.hasOwnProperty.call(overrides, "imageReview")) {
    item.imageReview = {
      status: "approved",
      reviewedAt: 1,
      reasons: [],
      singleAppearancePassed: true,
      contentSha256: REVIEWED_FRAME_SHA,
    };
  }
  return item;
}

const profiles = {
  narrator: {
    id: "profile-narrator",
    name: "旁白",
    type: "reference" as const,
    language: "zh",
    defaultEngine: "qwen" as const,
    referenceAudioPath: "/voice/narrator.wav",
    referenceText: "旁白参考",
    createdAt: 1,
    updatedAt: 1,
  },
  "character:dugu": {
    id: "profile-dugu",
    name: "独孤剑尘",
    type: "reference" as const,
    language: "zh",
    defaultEngine: "qwen" as const,
    referenceAudioPath: "/voice/dugu.wav",
    referenceText: "角色参考",
    createdAt: 1,
    updatedAt: 1,
  },
} satisfies Record<string, VoiceProfile>;

function generatedAudioResult(item: StoryboardItem) {
  const inputFingerprint = item.index.toString(16).padStart(64, "0");
  const contentSha256 = "c".repeat(64);
  const shotRevision = Math.max(1, item.outputVersion ?? 1);
  const ttsJob: StoryboardTtsJobV1 = {
    schemaVersion: 1,
    projectId: "project-1",
    chapterId: item.episodeId,
    shotId: item.id,
    shotRevision,
    inputFingerprint,
    status: "completed",
    attempt: 1,
    generationId: `generation-${item.id}`,
    createdAt: 1,
    updatedAt: 2,
  };
  const shotAudioBinding: RemotionShotAudioBindingV2 = {
    schemaVersion: 2,
    bindingId: `voice:${item.id}:${inputFingerprint}`,
    bindingFingerprint: item.index.toString(16).padStart(64, "a"),
    renderScope: "shot",
    projectId: "project-1",
    chapterId: item.episodeId,
    shotId: item.id,
    shotRevision,
    role: "voice",
    source: {
      kind: "project-file",
      projectId: "project-1",
      relativePath: `remotion/audio/${item.episodeId}/shots/${item.id}/voice/${contentSha256}.wav`,
      contentSha256,
      provenance: {
        sourceKind: "generated",
        sourceId: contentSha256,
        sourceVersion: `sha256:${contentSha256}`,
      },
    },
    sourceFingerprint: contentSha256,
    sourceDurationUs: 1_000_000,
    sourceStartUs: 0,
    shotStartUs: 0,
    durationUs: 1_000_000,
    volume: 1,
    fadeInUs: 0,
    fadeOutUs: 0,
    envelope: [{ timeUs: 0, gain: 1 }],
    ttsInputFingerprint: inputFingerprint,
  };
  return {
    audioRef: {
      kind: "audio" as const,
      path: `project-file://project-1/${shotAudioBinding.source.relativePath}`,
      contentSha256,
    },
    shotAudioBinding,
    ttsJob,
    generationId: ttsJob.generationId,
    ttsBackend: "qwen-mlx",
    ttsMocked: false as const,
  };
}

function createDependencies(options: { missingMedia?: boolean; storyboardCount?: number } = {}) {
  const calls: string[] = [];
  let storyboards = Array.from(
    { length: options.storyboardCount ?? 2 },
    (_, index) => storyboard(index + 1),
  );
  const dependencies: ChapterAutoVideoDependencies = {
    ensurePlanning: vi.fn(async () => {
      calls.push("planning");
    }),
    loadStoryboards: () => storyboards,
    loadContinuityAssetVersions: () => [approvedSceneVersion()],
    ensureFixedVoiceProfiles: vi.fn(async () => {
      calls.push("binding");
      return profiles;
    }),
    resolveMediaPath: vi.fn(async (path) => (
      options.missingMedia && path === "/frame-2.png" ? "" : path
    )),
    generateAudio: vi.fn(async (item) => {
      calls.push(`tts:${item.id}`);
      return generatedAudioResult(item);
    }),
    writeStoryboardAudio: (storyboardId, result) => {
      storyboards = storyboards.map((item) =>
        item.id === storyboardId
          ? {
            ...item,
            audioRef: result.audioRef,
            shotAudioBindings: [
              ...(item.shotAudioBindings?.filter((binding) => binding.role !== "voice") ?? []),
              result.shotAudioBinding,
            ],
            ttsJob: result.ttsJob,
          }
          : item,
      );
    },
    enqueueRemotionShots: vi.fn(async ({ projectId, chapterId, storyboards }) => {
      calls.push("remotion-queue");
      return {
        jobs: storyboards.map((item: (typeof storyboards)[number], index: number) => ({
          schemaVersion: 1 as const,
          projectId,
          target: {
            kind: "shot" as const,
            chapterId,
            shotId: item.id,
            shotRevision: 1,
          },
          inputHash: `${index}`.padStart(64, "a"),
          bundleContentHash: "b".repeat(64),
          renderSettingsHash: "c".repeat(64),
          jobId: `remotion-${item.id}`,
          templateVersion: "1.0.0",
          remotionVersion: "4.0.534",
          status: "queued" as const,
          attempt: 0,
          progress: 0,
          createdAt: 1,
        })),
        blockedShotIds: [],
      };
    }),
  };
  return { dependencies, calls };
}

describe("chapter auto video orchestration", () => {
  it.each(["image", "video"] as const)("rejects invalid %s speech mode before runtime or profile effects", async (kind) => {
    const { dependencies } = createDependencies();
    dependencies.loadStoryboards = () => [storyboard(1, { mediaRef: { kind, path: "/frame-1.png" }, speechMode: "mute" as StoryboardItem["speechMode"] })];
    dependencies.writeStoryboardAudio = vi.fn();
    startTtsRuntimeMock.mockClear();
    await expect(runChapterAutoVideo({ projectId: "project-1", episodeId: "chapter-001", dependencies })).rejects.toThrow("speechMode 无效");
    expect(startTtsRuntimeMock).not.toHaveBeenCalled();
    expect(dependencies.ensureFixedVoiceProfiles).not.toHaveBeenCalled();
    expect(dependencies.generateAudio).not.toHaveBeenCalled();
    expect(dependencies.writeStoryboardAudio).not.toHaveBeenCalled();
    expect(dependencies.enqueueRemotionShots).not.toHaveBeenCalled();
  });

  it.each([false, true])("keeps mixed-shot order and limits TTS to selected spoken shots; onlySilent=%s", async (onlySilent) => {
    const { dependencies } = createDependencies();
    const load = dependencies.loadStoryboards;
    dependencies.loadStoryboards = () => load().map((item) => item.index === 2 ? {
      ...item, speechMode: "none", lines: "无有词声", speaker: undefined, speakerId: undefined,
      line: undefined, ttsSpokenText: undefined, voiceStyle: undefined, requiresFixedVoice: undefined,
      audioRef: undefined,
    } : item);
    startTtsRuntimeMock.mockClear();
    const result = await runChapterAutoVideo({
      projectId: "project-1", episodeId: "chapter-001", dependencies,
      ...(onlySilent ? { onlyStoryboardIds: ["sb-2"] } : {}),
    });
    expect(result).toMatchObject({ storyboards: onlySilent ? 1 : 2, queueStatus: "queued" });
    expect(startTtsRuntimeMock).toHaveBeenCalledTimes(onlySilent ? 0 : 1);
    expect(dependencies.ensureFixedVoiceProfiles).toHaveBeenCalledTimes(onlySilent ? 0 : 1);
    expect(dependencies.generateAudio).toHaveBeenCalledTimes(onlySilent ? 0 : 1);
    if (!onlySilent) {
      expect(dependencies.ensureFixedVoiceProfiles).toHaveBeenCalledWith([expect.objectContaining({ id: "sb-1" })]);
    }
    expect(dependencies.enqueueRemotionShots).toHaveBeenCalledWith(expect.objectContaining({
      storyboards: onlySilent
        ? [expect.objectContaining({ id: "sb-2", durationTarget: 4 })]
        : [expect.objectContaining({ id: "sb-1", durationTarget: 4 }), expect.objectContaining({ id: "sb-2", durationTarget: 4 })],
    }));
  });
  it("queues all explicit no-speech shots in order without runtime, profiles or TTS", async () => {
    const { dependencies } = createDependencies();
    dependencies.loadStoryboards = () => [1, 2].map((index) => storyboard(index, {
      speechMode: "none", lines: "无有词声", speaker: undefined, speakerId: undefined,
      line: undefined, ttsSpokenText: undefined, voiceStyle: undefined,
      requiresFixedVoice: undefined, audioRef: undefined,
    }));
    dependencies.writeStoryboardAudio = vi.fn();
    dependencies.isTtsCanceled = () => true;
    startTtsRuntimeMock.mockClear();
    const result = await runChapterAutoVideo({ projectId: "project-1", episodeId: "chapter-001", dependencies });
    expect(result).toMatchObject({ storyboards: 2, queueStatus: "queued", blockedShotIds: [] });
    expect(startTtsRuntimeMock).not.toHaveBeenCalled();
    expect(dependencies.ensureFixedVoiceProfiles).not.toHaveBeenCalled();
    expect(dependencies.generateAudio).not.toHaveBeenCalled();
    expect(dependencies.writeStoryboardAudio).not.toHaveBeenCalled();
    expect(dependencies.enqueueRemotionShots).toHaveBeenCalledWith(expect.objectContaining({
      storyboards: [expect.objectContaining({ id: "sb-1", durationTarget: 4 }), expect.objectContaining({ id: "sb-2", durationTarget: 4 })],
    }));
  });

  it("ensures TTS runtime once at run entry (1116 P4 wall-2 root fix; lazy-start gap)", async () => {
    const { dependencies } = createDependencies();
    startTtsRuntimeMock.mockClear();
    await runChapterAutoVideo({ projectId: "project-1", episodeId: "chapter-001", dependencies });
    expect(startTtsRuntimeMock).toHaveBeenCalledTimes(1);
    // ensure 失败不拦主链(prepare 探测兜底报具体错)
    startTtsRuntimeMock.mockClear();
    startTtsRuntimeMock.mockRejectedValueOnce(new Error("spawn failed"));
    await runChapterAutoVideo({ projectId: "project-1", episodeId: "chapter-001", dependencies });
    expect(startTtsRuntimeMock).toHaveBeenCalledTimes(1);
  });

  it("prepares reusable storyboard media without rendering or merging", async () => {
    const { dependencies, calls } = createDependencies();
    const statuses: string[] = [];

    const result = await prepareChapterMedia({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies,
      onStatus: (status) => statuses.push(status.stage),
    });

    expect(result.storyboards.map((item) => item.id)).toEqual(["sb-1", "sb-2"]);
    expect(result.storyboards.every((item) => item.audioRef?.path)).toBe(true);
    expect(calls).toEqual(["planning", "binding", "tts:sb-1", "tts:sb-2"]);
    expect(statuses).toEqual([
      "planning",
      "voiceover",
      "binding",
      "tts",
      "media",
      "tts",
    ]);
  });

  it("blocks whole chapter when any storyboard image lacks human review (1125 hard gate)", async () => {
    const { dependencies } = createDependencies();
    dependencies.loadStoryboards = () => [storyboard(1), storyboard(2, { imageReview: undefined })];
    await expect(prepareChapterMedia({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies,
    })).rejects.toThrow(/1 镜分镜图未通过人审.*S02/s);
  });

  it("rejects storyboards with a stale source revision before TTS", async () => {
    const { dependencies } = createDependencies();
    await expect(prepareChapterMedia({
      projectId: "project-1",
      episodeId: "chapter-001",
      expectedIdentity: { sourceId: "source-001", revision: 3 },
      dependencies,
    })).rejects.toThrow("revision 与期望不一致: 2/3");
  });

  it("allows missing source identity when storyboards predate identity tracking", async () => {
 const { dependencies} = createDependencies();
    const originalLoad = dependencies.loadStoryboards;
    dependencies.loadStoryboards = () => originalLoad().map(({ sourceId: _sourceId, revision: _revision, ...item }) => item);
    const result = await runChapterAutoVideo({
      projectId: "project-1",
      episodeId: "chapter-001",
      expectedIdentity: { sourceId: "source-001", revision: 2 },
      dependencies,
      onStatus: () => {},
    });
    expect(result).toMatchObject({ storyboards: 2, queueStatus: "queued" });
  });

  it("runs planning, fixed voice, and every storyboard through the Remotion shot queue", async () => {
    const { dependencies, calls } = createDependencies();
    const statuses: string[] = [];
    const result = await runChapterAutoVideo({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies,
      onStatus: (status) => statuses.push(status.stage),
    });

    expect(result).toMatchObject({
      storyboards: 2,
      queueStatus: "queued",
      blockedShotIds: [],
    });
    expect(result.remotionJobs).toHaveLength(2);
    expect(calls).toEqual([
      "planning",
      "binding",
      "tts:sb-1",
      "tts:sb-2",
      "remotion-queue",
    ]);
    expect(statuses).toEqual([
      "planning",
      "voiceover",
      "binding",
      "tts",
      "media",
      "tts",
      "render",
      "queued",
    ]);
  });

  it("scopes a single-shot run to the requested storyboard and skips the chapter preview", async () => {
    const { dependencies, calls } = createDependencies({ storyboardCount: 3 });
    const statuses: string[] = [];
    dependencies.runVideoUseChapter = vi.fn(async () => {
      throw new Error("单镜运行不应触发 video-use 章节预览");
    });
    const enqueueArgs: Array<{ storyboards: StoryboardItem[]; allStoryboards?: StoryboardItem[] }> = [];
    const originalEnqueue = dependencies.enqueueRemotionShots;
    dependencies.enqueueRemotionShots = async (input) => {
      enqueueArgs.push({ storyboards: input.storyboards, allStoryboards: input.allStoryboards });
      return originalEnqueue(input);
    };

    const result = await runChapterAutoVideo({
      projectId: "project-1",
      episodeId: "chapter-001",
      onlyStoryboardIds: ["sb-2"],
      dependencies,
      onStatus: (status) => statuses.push(status.stage),
    });

    expect(calls).toEqual(["planning", "binding", "tts:sb-2", "remotion-queue"]);
    expect(enqueueArgs).toHaveLength(1);
    expect(enqueueArgs[0].storyboards.map((item) => item.id)).toEqual(["sb-2"]);
    expect(enqueueArgs[0].allStoryboards).toHaveLength(3);
    expect(result).toMatchObject({ storyboards: 1, queueStatus: "queued", blockedShotIds: [] });
    expect(result.remotionJobs).toHaveLength(1);
    expect(result.remotionJobs?.[0].jobId).toBe("remotion-sb-2");
    expect(dependencies.runVideoUseChapter).not.toHaveBeenCalled();
    expect(statuses[statuses.length - 1]).toBe("queued");
  });

  it("rejects single-shot requests that miss the chapter storyboard set", async () => {
    const { dependencies } = createDependencies();
    await expect(runChapterAutoVideo({
      projectId: "project-1",
      episodeId: "chapter-001",
      onlyStoryboardIds: ["sb-missing"],
      dependencies,
    })).rejects.toThrow("单镜生产未命中本章分镜:sb-missing");
  });

  it("waits for Remotion shots, runs video-use preview, and pauses for human review", async () => {
    const { dependencies, calls } = createDependencies();
    const statuses: string[] = [];
    const reviewRequired = vi.fn();
    dependencies.runVideoUseChapter = vi.fn(async ({ storyboards: queuedStoryboards, submission }) => {
      calls.push("video-use");
      expect(queuedStoryboards).toHaveLength(2);
      expect(submission.jobs).toHaveLength(2);
      return { state: "pending" as const, revision: 1, inputSha256: "d".repeat(64) };
    });
    dependencies.onVideoUseReviewRequired = reviewRequired;

    const result = await runChapterAutoVideo({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies,
      onStatus: (status) => statuses.push(status.stage),
    });

    expect(result).toMatchObject({
      storyboards: 2,
      queueStatus: "awaiting-review",
      videoUseState: "pending",
      videoUseRevision: 1,
    });
    expect(calls).toEqual([
      "planning",
      "binding",
      "tts:sb-1",
      "tts:sb-2",
      "remotion-queue",
      "video-use",
    ]);
    expect(reviewRequired).toHaveBeenCalledOnce();
    expect(statuses).toEqual([
      "planning",
      "voiceover",
      "binding",
      "tts",
      "media",
      "tts",
      "render",
      "probing",
      "awaiting-review",
    ]);
  });

  it("surfaces why the video-use preview was blocked instead of a bare pause", async () => {
    // 0101:发车前自检的缺项说明、或 worker 带回的 helper 末尾输出,要原样交给用户。
    const { dependencies } = createDependencies();
    const statuses: Array<{ stage: string; detail: string }> = [];
    const reason = "video-use 共享依赖未通过检查: ffmpeg-filter-subtitles；当前 FFmpeg 缺 subtitles 滤镜(烧字幕);Mac 请 brew install ffmpeg-full";
    dependencies.runVideoUseChapter = vi.fn(async () => ({ state: "blocked" as const, revision: 0, message: reason }));

    const result = await runChapterAutoVideo({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies,
      onStatus: (status) => statuses.push({ stage: status.stage, detail: status.detail }),
    });

    expect(result).toMatchObject({ queueStatus: "blocked", videoUseState: "blocked", videoUseMessage: reason });
    expect(statuses.at(-1)).toEqual({ stage: "blocked", detail: `video-use preview 被阻塞，整章暂停：${reason}` });
  });

  it("keeps the bare pause status when the blocked preview carries no reason", async () => {
    const { dependencies } = createDependencies();
    const statuses: Array<{ stage: string; detail: string }> = [];
    dependencies.runVideoUseChapter = vi.fn(async () => ({ state: "blocked" as const, revision: 0 }));

    const result = await runChapterAutoVideo({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies,
      onStatus: (status) => statuses.push({ stage: status.stage, detail: status.detail }),
    });

    expect(result).toMatchObject({ queueStatus: "blocked", videoUseState: "blocked" });
    expect(result.videoUseMessage).toBeUndefined();
    expect(statuses.at(-1)).toEqual({ stage: "blocked", detail: "video-use preview 被阻塞，整章暂停" });
  });

  it("stops before rendering when a storyboard image is missing", async () => {
 const { dependencies} = createDependencies({ missingMedia: true });
    const statuses: string[] = [];
    await expect(
      runChapterAutoVideo({
        projectId: "project-1",
        episodeId: "chapter-001",
        dependencies,
        onStatus: (status) => statuses.push(status.stage),
      }),
    ).rejects.toThrow("缺少可读分镜图");
    expect(statuses.at(-1)).toBe("failed");
  });

  it("blocks chapters with no dynamic storyboards before fixed voice binding", async () => {
    const run = createDependencies();
    const statuses: string[] = [];
    run.dependencies.loadStoryboards = () => [];

    await expect(
      runChapterAutoVideo({
        projectId: "project-1",
        episodeId: "chapter-001",
        dependencies: run.dependencies,
        onStatus: (status) => statuses.push(status.stage),
      }),
    ).rejects.toThrow("chapter-001 没有可用于成片的动态分镜");

    expect(run.dependencies.ensureFixedVoiceProfiles).not.toHaveBeenCalled();
    expect(run.dependencies.generateAudio).not.toHaveBeenCalled();
    expect(statuses.at(-1)).toBe("failed");
  });

  it("isolates TTS results without a real audio path and blocks the chapter", async () => {
    const run = createDependencies();
    run.dependencies.generateAudio = vi.fn(async (item) => ({
      ...generatedAudioResult(item),
      audioRef: { kind: "audio" as const, path: "" },
    }));
    run.dependencies.writeStoryboardAudio = vi.fn();

    const result = await prepareChapterMedia({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies: run.dependencies,
    });

    expect(result.blockedShotIds).toEqual(["sb-1", "sb-2"]);
    expect(result.ttsErrors["sb-1"]).toContain("未返回真实音频路径");
    expect(run.dependencies.writeStoryboardAudio).not.toHaveBeenCalled();
  });

  it("skips external TTS only for dialogue-only H3 shots; still-image shots keep full TTS (10-11 R3b/R4)", async () => {
    const run = createDependencies({ storyboardCount: 3 });
    const base = run.dependencies.loadStoryboards;
    // sb-2=纯对白 H3 镜(烧录音频在位,mediaRef video)→跳过外挂 TTS;
    // sb-3=纯对白静图镜(无 H3 音频,外挂 TTS=唯一音频来源)→不跳过(R4 回归锁)
    run.dependencies.loadStoryboards = () => base().map((item) => {
      if (item.id === "sb-2") {
        const h3Shot = {
          ...item,
          lines: "林昭：你来。",
          ttsSpokenText: "你来。",
          mediaRef: { kind: "video" as const, path: "/h3-sb-2.mp4" },
        };
        return {
          ...h3Shot,
          // 工厂默认 review 证据锚静图路径;换 H3 视频后按新画面重签审核
          visualReview: approvedVisualReview({
            reviewedAt: 1,
            evidencePaths: ["/h3-sb-2.mp4"],
            sceneChecks: [{ sceneVersionId: "dock:main", passed: true }],
            propChecks: [],
            transitionChecks: [{ previousStoryboardId: "sb-1", passed: true }],
            textWatermarkCheck: { passed: true },
            inputFingerprint: visualReviewInputFingerprint(h3Shot),
          }),
        };
      }
      if (item.id === "sb-3") {
        return { ...item, lines: "林昭：你来。", ttsSpokenText: "你来。" };
      }
      return item;
    });

    const result = await prepareChapterMedia({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies: run.dependencies,
    });

    // sb-1(旁白静图)+sb-3(纯对白静图)照常 TTS;仅 H3 镜 sb-2 跳过
    expect(run.dependencies.generateAudio).toHaveBeenCalledTimes(2);
    expect(run.dependencies.generateAudio).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: "sb-2" }),
      expect.anything(),
    );
    expect(run.dependencies.generateAudio).toHaveBeenCalledWith(
      expect.objectContaining({ id: "sb-3" }),
      expect.anything(),
      profiles,
    );
    expect(result.blockedShotIds).toEqual([]);
    expect(result.ttsErrors).toEqual({});
  });

  it("F3(1115):16 h3-baked+3 tts-stack 混合形态 prepare 零阻塞、blockedShotIds 空", async () => {
    const run = createDependencies({ storyboardCount: 19 });
    const base = run.dependencies.loadStoryboards;
    run.dependencies.loadStoryboards = () => base().map((item) => {
      const numericId = Number(item.id.replace("sb-", ""));
      if (numericId > 16) return item; // sb-17..19=静图 tts-stack(默认),外挂 TTS 照常
      const h3Shot = {
        ...item,
        // 纯对白 H3 镜形态(角色台词烧镜内,外挂旁白文本=空)——与「skips external
        // TTS only for dialogue-only H3 shots」用例同构
        lines: `独孤剑尘：台词 ${numericId}。`,
        ttsSpokenText: `台词 ${numericId}。`,
        mediaRef: { kind: "video" as const, path: `/h3-${item.id}.mp4` },
        audioMix: "h3-baked" as const,
      };
      return {
        ...h3Shot,
        // 工厂默认 review 证据锚静图路径;换 H3 视频后按新画面重签审核
        visualReview: approvedVisualReview({
          reviewedAt: 1,
          evidencePaths: [`/h3-${item.id}.mp4`],
          sceneChecks: [{ sceneVersionId: "dock:main", passed: true }],
          propChecks: [],
          transitionChecks: numericId > 1
            ? [{ previousStoryboardId: `sb-${numericId - 1}`, passed: true }]
            : [],
          textWatermarkCheck: { passed: true },
          inputFingerprint: visualReviewInputFingerprint(h3Shot),
        }),
      };
    });

    const result = await prepareChapterMedia({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies: run.dependencies,
    });

    expect(result.blockedShotIds).toEqual([]);
    expect(result.ttsErrors).toEqual({});
    expect(run.dependencies.generateAudio).toHaveBeenCalledTimes(3);
    for (const id of ["sb-17", "sb-18", "sb-19"]) {
      expect(run.dependencies.generateAudio).toHaveBeenCalledWith(
        expect.objectContaining({ id }),
        expect.anything(),
        profiles,
      );
    }
  });

  it("isolates generated audio that cannot be resolved after TTS writeback", async () => {
    const run = createDependencies();
    run.dependencies.resolveMediaPath = vi.fn(async (path) => (
      path.startsWith("project-file://") ? "" : path
    ));

    const result = await prepareChapterMedia({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies: run.dependencies,
    });

    expect(result.blockedShotIds).toEqual(["sb-1", "sb-2"]);
    expect(result.ttsErrors["sb-2"]).toContain("缺少可读真实音频");
    expect(run.dependencies.generateAudio).toHaveBeenCalledWith(
      expect.objectContaining({ id: "sb-2" }),
      profiles["character:dugu"],
      profiles,
    );
  });

  it("blocks the whole chapter after one TTS failure and never queues a partial shot set", async () => {
    const run = createDependencies();
    const baseGenerate = run.dependencies.generateAudio;
    run.dependencies.generateAudio = vi.fn(async (item, voiceProfile) => {
      if (item.id === "sb-1") throw new Error("provider terminal failure");
      return baseGenerate(item, voiceProfile);
    });

    const result = await runChapterAutoVideo({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies: run.dependencies,
    });

    expect(result.queueStatus).toBe("blocked");
    expect(result.blockedShotIds).toEqual(["sb-1"]);
    expect(result.remotionJobs).toEqual([]);
    expect(run.dependencies.enqueueRemotionShots).not.toHaveBeenCalled();
  });

  it("limits the per-shot worker pool to the configured concurrency", async () => {
    const run = createDependencies({ storyboardCount: 4 });
    const baseGenerate = run.dependencies.generateAudio;
    let active = 0;
    let maximumActive = 0;
    run.dependencies.ttsConcurrency = 2;
    run.dependencies.generateAudio = vi.fn(async (item, voiceProfile) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise<void>((resolve) => queueMicrotask(resolve));
      const result = await baseGenerate(item, voiceProfile);
      active -= 1;
      return result;
    });

    const result = await prepareChapterMedia({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies: run.dependencies,
    });

    expect(result.blockedShotIds).toEqual([]);
    expect(maximumActive).toBe(2);
    expect(run.dependencies.generateAudio).toHaveBeenCalledTimes(4);
  });

  it("cancels queued shots immediately without canceling later independent work", async () => {
    const run = createDependencies({ storyboardCount: 3 });
    const cancellation = new ChapterTtsCancellationController();
    cancellation.cancelShot("sb-2");
    run.dependencies.ttsConcurrency = 1;
    run.dependencies.isTtsCanceled = (storyboardId) => cancellation.isCanceled(storyboardId);

    const result = await prepareChapterMedia({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies: run.dependencies,
    });

    expect(result.blockedShotIds).toEqual(["sb-2"]);
    expect(run.dependencies.generateAudio).toHaveBeenCalledTimes(2);
    expect(run.dependencies.generateAudio).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: "sb-2" }),
      expect.anything(),
    );
  });

  it("discards a running shot result canceled before writeback", async () => {
    const run = createDependencies();
    const cancellation = new ChapterTtsCancellationController();
    const baseGenerate = run.dependencies.generateAudio;
    const baseWrite = run.dependencies.writeStoryboardAudio;
    run.dependencies.isTtsCanceled = (storyboardId) => cancellation.isCanceled(storyboardId);
    run.dependencies.generateAudio = vi.fn(async (item, voiceProfile) => {
      const result = await baseGenerate(item, voiceProfile);
      if (item.id === "sb-1") cancellation.cancelShot(item.id);
      return result;
    });
    run.dependencies.writeStoryboardAudio = vi.fn(baseWrite);

    const result = await prepareChapterMedia({
      projectId: "project-1",
      episodeId: "chapter-001",
      dependencies: run.dependencies,
    });

    expect(result.blockedShotIds).toEqual(["sb-1"]);
    expect(run.dependencies.writeStoryboardAudio).toHaveBeenCalledTimes(1);
    expect(run.dependencies.writeStoryboardAudio).toHaveBeenCalledWith(
      "sb-2",
      expect.objectContaining({ generationId: "generation-sb-2" }),
    );
  });

  it.each([
    {
      name: "non-positive duration target",
      buildStoryboards: () => [storyboard(1, { durationTarget: 0 })],
      message: "分镜 sb-1 durationTarget 必须大于 0",
    },
    {
      name: "missing fixed voice requirement",
      buildStoryboards: () => [{
        ...storyboard(1),
        requiresFixedVoice: false,
      } as unknown as StoryboardItem],
      message: "分镜 sb-1 requiresFixedVoice 必须为 true",
    },
  ] satisfies Array<{
    name: string;
    buildStoryboards: () => StoryboardItem[];
    message: string;
  }>)("blocks $name before voice binding and TTS", async ({ buildStoryboards, message }) => {
    const run = createDependencies();
    run.dependencies.loadStoryboards = buildStoryboards;

    await expect(
      runChapterAutoVideo({
        projectId: "project-1",
        episodeId: "chapter-001",
        dependencies: run.dependencies,
      }),
    ).rejects.toThrow(message);

    expect(run.dependencies.ensureFixedVoiceProfiles).not.toHaveBeenCalled();
    expect(run.dependencies.generateAudio).not.toHaveBeenCalled();
  });

  it("stops before rendering when visual continuity is pending, rejected, or stale", async () => {
    for (const invalid of [
      { visualReview: undefined },
      { visualReview: approvedVisualReview({ status: "rejected", reasons: ["独孤剑尘换脸"] }) },
      { stale: true, staleReason: "上一镜已变化" },
    ] satisfies Partial<StoryboardItem>[]) {
      const run = createDependencies();
      run.dependencies.loadStoryboards = () => [storyboard(1, invalid)];
      await expect(runChapterAutoVideo({
        projectId: "project-1",
        episodeId: "chapter-001",
        dependencies: run.dependencies,
      })).rejects.toThrow("视觉连续性未通过");
      expect(run.dependencies.ensureFixedVoiceProfiles).not.toHaveBeenCalled();
      expect(run.dependencies.generateAudio).not.toHaveBeenCalled();
    }
  });

  it("blocks incomplete voiceover and missing fixed profile before TTS", async () => {
    const incomplete = createDependencies();
    incomplete.dependencies.loadStoryboards = () => [
      storyboard(1, { ttsSpokenText: "" }),
    ];
    await expect(
      runChapterAutoVideo({
        projectId: "project-1",
        episodeId: "chapter-001",
        dependencies: incomplete.dependencies,
      }),
    ).rejects.toThrow("缺少 ttsSpokenText");
    expect(incomplete.dependencies.generateAudio).not.toHaveBeenCalled();

    const missingProfile = createDependencies();
    missingProfile.dependencies.ensureFixedVoiceProfiles = async () => ({
      narrator: profiles.narrator,
    });
    await expect(
      runChapterAutoVideo({
        projectId: "project-1",
        episodeId: "chapter-001",
        dependencies: missingProfile.dependencies,
      }),
    ).rejects.toThrow("character:dugu 缺少固定 voice profile");
    expect(missingProfile.dependencies.generateAudio).not.toHaveBeenCalled();
  });
});


describe("chapter ordered speech audit", () => {
  const characters = [{ characterId: "dugu", name: "独孤剑尘", aliases: [] }];
  it("preserves nineteen IDs while all utterance profiles reach synthesis", async () => {
    const run = createDependencies({ storyboardCount: 19 });
    const original = run.dependencies.loadStoryboards();
    original[0].lines = "旁白：风起。\n独孤剑尘：借灯。";
    original[0].ttsSpokenText = "风起。 借灯。";
    original[0].speechUtterances = [{ speaker: "旁白", speakerId: "narrator", text: "风起。" }, { speaker: "独孤剑尘", speakerId: "character:dugu", text: "借灯。" }];
    run.dependencies.loadVoiceoverCharacters = () => characters;
    const result = await prepareChapterMedia({ projectId: "project-1", episodeId: "chapter-001", dependencies: run.dependencies });
    expect(result.storyboards.map(s => s.id)).toEqual(original.map(s => s.id));
    expect(result.storyboards).toHaveLength(19);
    expect(run.dependencies.generateAudio).toHaveBeenCalledWith(expect.objectContaining({ id: "sb-1" }), profiles.narrator, profiles);
  });
  it.each(["legacy", "wrong-id", "lost-text"])("rejects %s before profile/service calls", async (failure) => {
    const run = createDependencies({ storyboardCount: 1 });
    const shot = run.dependencies.loadStoryboards()[0];
    shot.lines = "旁白：风起。\n独孤剑尘：借灯。";
    shot.ttsSpokenText = "风起。 借灯。";
    if (failure !== "legacy") shot.speechUtterances = [{ speaker: "旁白", speakerId: "narrator", text: "风起。" }, { speaker: "独孤剑尘", speakerId: failure === "wrong-id" ? "character:wrong" : "character:dugu", text: failure === "lost-text" ? "灯。" : "借灯。" }];
    run.dependencies.loadVoiceoverCharacters = () => characters;
    await expect(prepareChapterMedia({ projectId: "project-1", episodeId: "chapter-001", dependencies: run.dependencies })).rejects.toThrow();
    expect(run.dependencies.ensureFixedVoiceProfiles).not.toHaveBeenCalled();
    expect(run.dependencies.generateAudio).not.toHaveBeenCalled();
  });
});

describe("summarizeVideoUseBlockReason", () => {
  it("keeps a single-line reason intact", () => {
    const reason = "video-use 共享依赖未通过检查: ffmpeg-filter-subtitles；当前 FFmpeg 缺 subtitles 滤镜(烧字幕);Mac 请 brew install ffmpeg-full";
    expect(summarizeVideoUseBlockReason(reason)).toBe(reason);
  });

  it("keeps only the first and last line of a traceback so the toast stays readable", () => {
    const reason = [
      "helper 执行失败: render.py (exit=1)",
      "Traceback (most recent call last):",
      "  File \"…/render.py\", line 706, in build_final_composite",
      "subprocess.CalledProcessError: Command '[…ffmpeg…]' returned non-zero exit status 234.",
    ].join("\n");
    expect(summarizeVideoUseBlockReason(reason)).toBe(
      "helper 执行失败: render.py (exit=1) … subprocess.CalledProcessError: Command '[…ffmpeg…]' returned non-zero exit status 234.",
    );
  });

  it("keeps only the tail of an over-long last line", () => {
    const longLast = `subprocess.CalledProcessError: Command '${"x".repeat(400)}' returned non-zero exit status 234.`;
    const summary = summarizeVideoUseBlockReason(`helper 执行失败: render.py (exit=1)\n${longLast}`);
    expect(summary).toBe(`helper 执行失败: render.py (exit=1) … …${longLast.slice(-160)}`);
    expect(summary.endsWith("returned non-zero exit status 234.")).toBe(true);
  });

  it("cuts the tail on code-point boundaries so emoji survive", () => {
    const last = `${"🎬".repeat(170)} end`;
    const summary = summarizeVideoUseBlockReason(`helper 执行失败: render.py (exit=1)\n${last}`);
    expect(summary).toBe(`helper 执行失败: render.py (exit=1) … …${"🎬".repeat(156)} end`);
    expect(summary.includes("\ufffd")).toBe(false);
  });

  it("returns an empty string for a blank reason so the toast keeps no dangling colon", () => {
    expect(summarizeVideoUseBlockReason("   \n\t")).toBe("");
  });
});
