import * as roleAudio from "@/components/panels/assets/role-audio-auto-assign";
// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runChapterAutoVideo } from "@/lib/studio/chapter-auto-video";
import { runStoryboardTtsGeneration } from "@/lib/studio/storyboard-tts-runner";
import { makeCurrentSlot } from "@/lib/studio/remotion/remotion-workspace-test-fixtures";
import { createRemotionRenderJobId } from "@/lib/studio/remotion/remotion-job-identity";
import { serializeStoryboardTable } from "@/lib/studio/storyboard-table";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import type { StoryboardItem } from "@/types/studio";
import type { RemotionShotAudioBindingV2 } from "@/types/remotion-workspace";
import type { VoiceProfile } from "@/types/tts";
import { selectShotFxMotions } from "@/lib/studio/remotion/shot-fx-ai";
import { useChapterAutoVideoActions } from "./useChapterAutoVideoActions";
import { narrativeDraftFingerprint, narrativeSourceFingerprint, type NarrativeFidelityMetadata } from "@/lib/studio/daojie-narrative-fidelity";
import type { AgentWorkData } from "@/types/studio";
import { buildRemotionShotPlans } from "@/lib/studio/remotion/remotion-shot-plan-builder";
import { createReadyShotJob } from "@/lib/studio/remotion/remotion-job-factory";
import type { RemotionShotPlanV1 } from "@/lib/studio/remotion/shot-plan";
import type { RemotionRenderJobV1 } from "@/types/remotion-workspace";
import type { DiagnosticsLogEntryInput } from "@/types/diagnostics";
import { sanitizeDiagnosticsData } from "@/lib/diagnostics/sanitize";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

vi.mock("@/lib/studio/editing/source-snapshot", () => ({
  buildEditingSourceSnapshotHash: vi.fn(async () => "b".repeat(64)),
}));

vi.mock("@/lib/studio/chapter-auto-video", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/studio/chapter-auto-video")
  >("@/lib/studio/chapter-auto-video");
  return { ...actual, runChapterAutoVideo: vi.fn() };
});

// D-1 喂点行为锁:部分 mock 保真其余导出(importOriginal),只替 selectShotFxMotions
// 以捕获喂点入参——断言的是喂给时长门的值,非选择器行为本身。
vi.mock("@/lib/studio/remotion/shot-fx-ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/studio/remotion/shot-fx-ai")>()),
  selectShotFxMotions: vi.fn(),
}));

vi.mock("@/lib/studio/storyboard-tts-runner", () => ({
  runStoryboardTtsGeneration: vi.fn(),
}));

// 1226 分镜视频渲染失败提示(任务 render-failure-notice):批次观察者只替登记入口
// (断言「入队走到末尾即登记」),其余导出保真。
const batchMocks = vi.hoisted(() => ({ watchRemotionShotBatch: vi.fn() }));

vi.mock("./remotion-batch-failure", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./remotion-batch-failure")>()),
  watchRemotionShotBatch: batchMocks.watchRemotionShotBatch,
}));

// 走到入队循环要过的两道纯函数:保真其余导出,只替这两个,免得在测试里真算计划与任务号。
vi.mock("@/lib/studio/remotion/remotion-shot-plan-builder", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/studio/remotion/remotion-shot-plan-builder")>()),
  buildRemotionShotPlans: vi.fn(),
}));

vi.mock("@/lib/studio/remotion/remotion-job-factory", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/studio/remotion/remotion-job-factory")>()),
  createReadyShotJob: vi.fn(),
}));

const initialProjectState = useProjectStore.getState();
const initialStudioState = useStudioStore.getState();

beforeEach(() => {
  let sequence = 0;
  const subtle = globalThis.crypto?.subtle;
  vi.stubGlobal("crypto", {
    subtle,
    randomUUID: vi.fn(() => `test-uuid-${++sequence}`),
  });
  useProjectStore.setState({
    projects: [projectSummary()],
    activeProjectId: "project-1",
    activeProject: projectSummary(),
  });
  useStudioStore.setState({
    ...initialStudioState,
    scriptPlans: [scriptPlan()],
    seriesBible: {
      id: "bible-1",
      projectId: "project-1",
      characterLocks: [],
      sceneLocks: [],
      visualManualId: "visual-1",
      directorManualId: "director-1",
      aspectRatio: "9:16",
      stylePositioning: "水墨动画",
    },
    storyboards: [],
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  delete (window as { studioRenderer?: unknown }).studioRenderer;
  delete (window as { studioAssets?: unknown }).studioAssets;
  delete (window as { ttsRuntime?: unknown }).ttsRuntime;
  // 1226:入队要走的三座桥(运行时、章节清单、队列)各用例自装,收尾清掉,免得留给后面的用例
  delete (window as { remotionRuntime?: unknown }).remotionRuntime;
  delete (window as { remotionChapterManifest?: unknown }).remotionChapterManifest;
  delete (window as { diagnosticsLog?: unknown }).diagnosticsLog;
  delete (window as { remotionQueue?: unknown }).remotionQueue;
  delete (window as typeof window & { electronAPI?: unknown }).electronAPI;
  useProjectStore.setState(initialProjectState, true);
  useStudioStore.setState(initialStudioState, true);
});

describe("useChapterAutoVideoActions", () => {
  it("does not start auto-video without an active project", async () => {
    const autoVideo = vi.mocked(runChapterAutoVideo);
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: undefined,
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });

    expect(autoVideo).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("未选择项目，无法自动成片");
    expect(result.current.chapterAutoVideoStatus).toEqual({
      stage: "idle",
      detail: "尚未运行第一章自动成片",
    });
  });

  it("threads a single-shot scope into the chapter auto-video runner", async () => {
    const autoVideo = vi.mocked(runChapterAutoVideo);
    autoVideo.mockResolvedValueOnce({
      storyboards: 1,
      remotionJobs: [],
      blockedShotIds: [],
      queueStatus: "queued",
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo({ onlyStoryboardIds: ["sb-2"] });
    });

    expect(autoVideo).toHaveBeenCalledOnce();
    expect(autoVideo).toHaveBeenCalledWith(expect.objectContaining({
      projectId: "project-1",
      episodeId: "chapter-001",
      onlyStoryboardIds: ["sb-2"],
    }));
    expect(toast.success).toHaveBeenCalledWith("已提交 0 个单镜 Remotion 任务，队列渲染中");
  });

  it("tells the user why the video-use preview was blocked instead of a bare pause", async () => {
    // 0101:发车前自检缺项(或 worker 带回的 helper 末尾输出)要进提示,不再只剩「被阻塞」。
    const autoVideo = vi.mocked(runChapterAutoVideo);
    const reason = "video-use 共享依赖未通过检查: ffmpeg-filter-subtitles；当前 FFmpeg 缺 subtitles 滤镜(烧字幕);Mac 请 brew install ffmpeg-full";
    autoVideo.mockResolvedValueOnce({ storyboards: 1, queueStatus: "blocked", videoUseState: "blocked", videoUseMessage: reason });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });

    expect(toast.error).toHaveBeenCalledWith(`video-use preview 被阻塞，已暂停正式章节合成：${reason}`);
  });

  it("trims a multi-line video-use block reason to its first and last line in the toast", async () => {
    // 评审建议项(0101):整段 traceback 进 toast 没法读;全文仍在 result.videoUseMessage 与状态 detail 里。
    const autoVideo = vi.mocked(runChapterAutoVideo);
    const traceback = [
      "helper 执行失败: render.py (exit=1)",
      "Traceback (most recent call last):",
      "  File \"…/render.py\", line 706, in build_final_composite",
      "subprocess.CalledProcessError: Command '[…ffmpeg…]' returned non-zero exit status 234.",
    ].join("\n");
    autoVideo.mockResolvedValueOnce({ storyboards: 1, queueStatus: "blocked", videoUseState: "blocked", videoUseMessage: traceback });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });

    expect(toast.error).toHaveBeenCalledWith(
      "video-use preview 被阻塞，已暂停正式章节合成：helper 执行失败: render.py (exit=1) … subprocess.CalledProcessError: Command '[…ffmpeg…]' returned non-zero exit status 234.",
    );
  });

  it("keeps the bare pause toast when the blocked reason is blank", async () => {
    const autoVideo = vi.mocked(runChapterAutoVideo);
    autoVideo.mockResolvedValueOnce({ storyboards: 1, queueStatus: "blocked", videoUseState: "blocked", videoUseMessage: "   " });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });

    expect(toast.error).toHaveBeenCalledWith("video-use preview 被阻塞，已暂停正式章节合成");
  });

  it("keeps the runner failed status and surfaces the thrown error", async () => {
    const autoVideo = vi.mocked(runChapterAutoVideo);
    autoVideo.mockImplementationOnce(async ({ onStatus }) => {
      onStatus?.({
        stage: "failed",
        detail: "第一章自动成片失败",
        error: "render boom",
      });
      throw new Error("render boom");
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });

    expect(autoVideo).toHaveBeenCalledOnce();
    expect(toast.error).toHaveBeenCalledWith("render boom");
    expect(result.current.chapterAutoVideoStatus).toMatchObject({
      stage: "failed",
      detail: "第一章自动成片失败",
      error: "render boom",
    });
  });

  it("hands the video-use review transition to the runner and preserves awaiting-review", async () => {
    const autoVideo = vi.mocked(runChapterAutoVideo);
    const onVideoUseReviewRequired = vi.fn();
    autoVideo.mockImplementationOnce(async ({ dependencies, onStatus }) => {
      expect(dependencies.onVideoUseReviewRequired).toBe(onVideoUseReviewRequired);
      dependencies.onVideoUseReviewRequired?.();
      onStatus?.({
        stage: "awaiting-review",
        detail: "video-use preview 已生成，等待用户确认",
      });
      return {
        storyboards: 1,
        queueStatus: "awaiting-review",
        videoUseState: "pending",
        videoUseRevision: 1,
      };
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
        onVideoUseReviewRequired,
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });

    expect(onVideoUseReviewRequired).toHaveBeenCalledOnce();
    expect(result.current.chapterAutoVideoStatus).toMatchObject({
      stage: "awaiting-review",
      detail: "video-use preview 已生成，等待用户确认",
    });
  });

  it("builds video-use preview input only from the current Remotion slot", async () => {
    const storyboard = {
      id: "sb-preview-001",
      episodeId: "chapter-001",
      index: 1,
      duration: 2,
      durationTarget: 2,
      outputVersion: 1,
      state: "ready",
      stale: false,
      ttsSpokenText: "雨落。",
      audioRef: {
        kind: "audio" as const,
        path: "project-file://project-1/remotion/audio/chapter-001/sb-preview-001.wav",
        contentSha256: "c".repeat(64),
      },
    } as StoryboardItem;
    const initialSlot = makeCurrentSlot();
    const target = {
      kind: "shot" as const,
      chapterId: "chapter-001",
      shotId: storyboard.id,
      shotRevision: 1,
    };
    const job = {
      ...initialSlot.job,
      projectId: "project-1",
      target,
      outputPath: `outputs/shots/chapter-001/${storyboard.id}/current.mp4`,
      evidencePath: `evidence/shots/chapter-001/${storyboard.id}/current.json`,
    };
    job.jobId = await createRemotionRenderJobId(job);
    const evidence = {
      ...initialSlot.evidence,
      projectId: "project-1",
      target,
      jobId: job.jobId,
      inputHash: job.inputHash,
      outputPath: job.outputPath,
    };
    const slot = {
      ...initialSlot,
      projectId: "project-1",
      target,
      jobPath: `jobs/shot/chapter-001/${storyboard.id}/current.json`,
      evidencePath: job.evidencePath,
      outputPath: job.outputPath,
      job,
      evidence,
    };
    const queueGet = vi.fn(async () => ({
      projectId: "project-1",
      chapterId: "chapter-001",
      jobs: [slot.job],
      currentShotSlots: [slot],
    }));
    const runChapter = vi.fn(async (request: { revision: number }) => ({
      schemaVersion: 1 as const,
      success: true,
      projectId: "project-1",
      chapterId: "chapter-001",
      revision: request.revision,
      state: "pending" as const,
      artifact: { evidence: { inputSha256: "d".repeat(64) } },
    }));
    window.remotionQueue = {
      get: queueGet,
    } as unknown as NonNullable<Window["remotionQueue"]>;
    window.videoWorkflowPlugins = {
      readChapter: vi.fn(async () => ({
        schemaVersion: 1 as const,
        projectId: "project-1",
        chapterId: "chapter-001",
        videoUseState: "idle",
        hyperFramesState: "idle",
      })),
      runChapter,
    } as unknown as NonNullable<Window["videoWorkflowPlugins"]>;
    const autoVideo = vi.mocked(runChapterAutoVideo);
    autoVideo.mockImplementationOnce(async ({ dependencies, onStatus }) => {
      const preview = await dependencies.runVideoUseChapter?.({
        projectId: "project-1",
        chapterId: "chapter-001",
        storyboards: [storyboard],
        submission: { jobs: [slot.job], blockedShotIds: [] },
      });
      onStatus?.({ stage: "awaiting-review", detail: "video-use preview 已生成" });
      expect(preview).toMatchObject({ state: "pending", revision: 1 });
      return { storyboards: 1, queueStatus: "awaiting-review", videoUseState: "pending", videoUseRevision: 1 };
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });

    expect(queueGet).toHaveBeenCalledOnce();
    expect(runChapter).toHaveBeenCalledWith(expect.objectContaining({
      projectId: "project-1",
      chapterId: "chapter-001",
      revision: 1,
      mode: "editable-edl",
      shots: [expect.objectContaining({ shotId: storyboard.id })],
    }));
  });

  it("keeps the fixed-voice validation error when the TTS bridge is unavailable", async () => {
    (window as { studioAssets?: { list: ReturnType<typeof vi.fn> } }).studioAssets = {
      list: vi.fn(),
    };
    const autoVideo = vi.mocked(runChapterAutoVideo);
    autoVideo.mockImplementationOnce(async ({ dependencies }) => {
      await dependencies.ensureFixedVoiceProfiles(
        useStudioStore.getState().storyboards,
      );
      throw new Error("测试未收到固定音色 bridge 错误");
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });

    expect(toast.error).toHaveBeenCalledWith("固定音色文件校验接口不可用");
  });

  it("reuses canonical storyboards instead of parsing the synchronized source record as JSON", async () => {
    const canonicalStoryboard = {
      id: "sb-chapter-001-001",
      episodeId: "chapter-001",
      index: 1,
      trackKey: "001", // Dynamic runtime key: {episodeNumber} (matches production.ts resolution)
      trackId: "",
      duration: 2,
      prompt: "雨夜码头",
      videoDesc: "镜头推进",
      assetIds: [],
      state: "ready",
    } as StoryboardItem;
    useStudioStore.setState({
      storyboards: [canonicalStoryboard],
      agentWorkData: [{
        id: "work-1",
        key: "storyboardTable",
        episodeId: "chapter-001",
        data: "[{\"id\":\"sb-chapter-001-001\"}]",
        createdAt: 1,
        updatedAt: 1,
      }],
    });
    const autoVideo = vi.mocked(runChapterAutoVideo);
    autoVideo.mockImplementationOnce(async ({ dependencies }) => {
      await dependencies.ensurePlanning();
      return { storyboards: 1 };
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });

    expect(autoVideo).toHaveBeenCalledOnce();
    expect(toast.error).not.toHaveBeenCalledWith(
      expect.stringContaining("动态导演分镜表不可用"),
    );
  });

  it("threads ordered fixed profiles and keeps one final voice binding with SFX", async () => {
    const item = {
      id: "sb-chapter-001-001",
      episodeId: "chapter-001",
      index: 1,
      trackKey: "001", // Dynamic runtime key: {episodeNumber} (matches production.ts resolution)
      trackId: "track-1",
      duration: 2,
      prompt: "雨夜码头",
      videoDesc: "镜头推进",
      assetIds: [],
      state: "ready",
      outputVersion: 3,
      speaker: "旁白",
      speakerId: "narrator",
      line: "雨落。\n借灯。",
      lines: "旁白：雨落。\n独孤剑尘：借灯。",
      ttsSpokenText: "雨落。 借灯。",
      speechUtterances: [{ speaker: "旁白", speakerId: "narrator", text: "雨落。" }, { speaker: "独孤剑尘", speakerId: "character:dugu", text: "借灯。" }],
      durationTarget: 2,
      emotion: "克制",
      voiceStyle: "克制",
      requiresFixedVoice: true,
      shotAudioBindings: [makeShotAudioBinding("sfx")],
    } satisfies StoryboardItem;
    useStudioStore.setState({ storyboards: [item] });
    const queuedJob = {
      schemaVersion: 1 as const,
      projectId: "project-1",
      chapterId: "chapter-001",
      shotId: item.id,
      shotRevision: 3,
      inputFingerprint: "f".repeat(64),
      status: "queued" as const,
      attempt: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const completedJob = {
      ...queuedJob,
      status: "completed" as const,
      attempt: 1,
      generationId: "generation-1",
      updatedAt: 2,
    };
    const voiceBinding = makeShotAudioBinding("voice");
    const audioRef = {
      kind: "audio" as const,
      path: `project-file://project-1/${voiceBinding.source.relativePath}`,
      contentSha256: voiceBinding.sourceFingerprint,
    };
    vi.mocked(runStoryboardTtsGeneration).mockImplementationOnce(async (input) => {
      await input.onJob?.(queuedJob);
      return {
        audioRef,
        shotAudioBinding: voiceBinding,
        ttsJob: completedJob,
        generationId: "generation-1",
        ttsBackend: "qwen-mlx",
        ttsMocked: false,
        ttsEmotionCapability: "applied" as const,
      };
    });
    vi.mocked(runChapterAutoVideo).mockImplementationOnce(async (input) => {
      expect(input.projectId).toBe("project-1");
      expect(input.dependencies.ttsConcurrency).toBe(1); // 10-11 D7:生成类串行铁律辖 TTS
      const generated = await input.dependencies.generateAudio(
        item,
        { id: "profile-1" } as VoiceProfile,
        { narrator: { id: "profile-1" } as VoiceProfile, "character:dugu": { id: "profile-dugu" } as VoiceProfile },
      );
      input.dependencies.writeStoryboardAudio(item.id, generated);
      return { storyboards: 1, queueStatus: "queued", blockedShotIds: [] };
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });

    expect(runStoryboardTtsGeneration).toHaveBeenCalledWith(expect.objectContaining({
      projectId: "project-1",
      chapterId: "chapter-001",
      storyboard: item,
      profiles: expect.objectContaining({ "character:dugu": expect.objectContaining({ id: "profile-dugu" }) }),
      utteranceProfiles: [expect.objectContaining({ id: "profile-1" }), expect.objectContaining({ id: "profile-dugu" })],
    }));
    const written = useStudioStore.getState().storyboards[0];
    expect(written.ttsJob).toEqual(completedJob);
    expect(written.audioRef).toEqual(audioRef);
    expect(written.shotAudioBindings?.map((binding) => binding.role)).toEqual(["sfx", "voice"]);
    expect(written.ttsGenerationId).toBe("generation-1");
    expect(written.emotion).toBe("克制");
    expect(written.voiceStyle).toBe("克制");
    expect(written.outputVersion).toBe(3);
  });

  it("does not consume another chapter's storyboard source record", async () => {
    const otherChapterStoryboard = {
      id: "sb-chapter-002-001",
      episodeId: "chapter-002",
      index: 1,
      trackKey: "002", // Dynamic runtime key: {episodeNumber} (matches production.ts resolution)
      trackId: "",
      duration: 2,
      prompt: "另一章的雨夜码头",
      videoDesc: "镜头向前推进",
      assetIds: [],
      state: "ready",
      shotSemantics: {
        sceneViewpointId: "chapter-002-dock",
        personFree: true,
        visibleCharacters: [],
        visibleProps: [],
        actionIn: "雨落",
        actionOut: "雨声延续",
      },
    } as StoryboardItem;
    useStudioStore.setState({
      storyboards: [],
      agentWorkData: [{
        id: "work-chapter-002",
        key: "storyboardTable",
        episodeId: "chapter-002",
        data: serializeStoryboardTable([otherChapterStoryboard]),
        createdAt: 1,
        updatedAt: 1,
      }],
    });
    const handleProductionNodeAction = vi.fn(async () => undefined);
    vi.mocked(runChapterAutoVideo).mockImplementationOnce(async ({ dependencies }) => {
      await dependencies.ensurePlanning();
      return { storyboards: 1 };
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction,
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });

    expect(handleProductionNodeAction).toHaveBeenCalledWith({
      id: "generate-storyboard-table",
      targetStage: "storyboard",
    });
    expect(useStudioStore.getState().storyboards).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith(
      "动态导演分镜表生成失败，自动成片已停止",
    );
  });

  it("does not start a second run while the current run is non-terminal", async () => {
    const autoVideo = vi.mocked(runChapterAutoVideo);
    let resolveRun: () => void = () => undefined;
    const runGate = new Promise<void>((resolve) => {
      resolveRun = resolve;
    });
    autoVideo.mockImplementationOnce(async ({ onStatus }) => {
      onStatus?.({
        stage: "planning",
        detail: "准备导演分镜和角色语音",
      });
      await runGate;
      onStatus?.({
        stage: "completed",
        detail: "第一章自动成片完成",
        finalPath: "/tmp/chapter-001-final.mp4",
      });
      return {
        storyboards: 2,
      };
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    let firstRun: Promise<void> | undefined;
    await act(async () => {
      firstRun = result.current.handleRunChapterAutoVideo();
      await Promise.resolve();
    });
    expect(result.current.chapterAutoVideoRunning).toBe(true);

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });
    expect(autoVideo).toHaveBeenCalledOnce();

    resolveRun();
    await act(async () => {
      await firstRun;
    });
    expect(result.current.chapterAutoVideoStatus).toMatchObject({
      stage: "completed",
      finalPath: "/tmp/chapter-001-final.mp4",
    });
  });

  it("opens the final video only when a completed path is available", async () => {
    const openPath = vi.fn(async () => ({
      success: false,
      error: "open failed",
    }));
    (window as unknown as { electronAPI?: { openPath: typeof openPath } }).electronAPI = {
      openPath,
    };
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleOpenFinalVideo();
    });
    expect(openPath).not.toHaveBeenCalled();

    const autoVideo = vi.mocked(runChapterAutoVideo);
    autoVideo.mockImplementationOnce(async ({ onStatus }) => {
      onStatus?.({
        stage: "completed",
        detail: "第一章自动成片完成",
        finalPath: "/tmp/chapter-001-final.mp4",
      });
      return {
        storyboards: 2,
      };
    });

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });
    await act(async () => {
      await result.current.handleOpenFinalVideo();
    });

    expect(openPath).toHaveBeenCalledWith("/tmp/chapter-001-final.mp4");
    expect(toast.error).toHaveBeenCalledWith("open failed");
  });

  it.each([
    { label: "192s table expands to 209.162708s", voiceUs: 26_762_708, director: "Daojie_xianxia", source: "第一章原文", partial: false, verdict: "warned", reading: "209.2秒" },
    { label: "exactly 195s including voice tail", voiceUs: 12_600_000, director: "Daojie_xianxia", source: "第一章原文", partial: false, verdict: "passed", reading: "" },
    { label: "one microsecond over 195s", voiceUs: 12_600_001, director: "Daojie_xianxia", source: "第一章原文", partial: false, verdict: "warned", reading: "195.1秒" },
    { label: "nonfinite effective duration", voiceUs: Infinity, director: "Daojie_xianxia", source: "第一章原文", partial: false, verdict: "blocked", reading: "" },
    { label: "NaN effective duration", voiceUs: NaN, director: "Daojie_xianxia", source: "第一章原文", partial: false, verdict: "blocked", reading: "" },
    { label: "generic workflow", voiceUs: 26_762_708, director: "director-1", source: "第一章原文", partial: false, verdict: "passed", reading: "" },
    { label: "blank source", voiceUs: 26_762_708, director: "Daojie_xianxia", source: " ", partial: false, verdict: "passed", reading: "" },
    { label: "single shot repair", voiceUs: 26_762_708, director: "Daojie_xianxia", source: "第一章原文", partial: true, verdict: "passed", reading: "" },
  ])("checks effective chapter duration before enqueue: $label", async ({ voiceUs, director, source, partial, verdict, reading }) => {
    const storyboards = Array.from({ length: 19 }, (_, index) => ({
      id: `sb-chapter-001-${index + 1}`,
      episodeId: "chapter-001",
      index: index + 1,
      trackKey: "001",
      trackId: "",
      duration: index === 18 ? 12 : 10,
      durationTarget: index === 18 ? 12 : 10,
      prompt: "雨夜码头",
      videoDesc: "镜头推进",
      assetIds: [],
      state: "ready" as const,
      ...(index === 0 ? { shotAudioBindings: [{ ...makeShotAudioBinding("voice"), durationUs: voiceUs }] } : {}),
    }));
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: director },
      novelChapters: [{ id: "chapter-001", index: 1, title: "第一章", sourceText: source, importedAt: 1 }],
    });
    vi.mocked(selectShotFxMotions).mockResolvedValue({
      motions: {}, addons: {}, grades: {}, atmospheres: {}, transitions: {}, sfxCategories: {}, registries: {}, source: "empty",
    });
    let enqueueError: unknown;
    vi.mocked(runChapterAutoVideo).mockImplementationOnce(async ({ dependencies }) => {
      await dependencies.enqueueRemotionShots({
        projectId: "project-1",
        chapterId: "chapter-001",
        storyboards: partial ? [storyboards[0]] : storyboards,
        allStoryboards: storyboards,
      }).catch((error: unknown) => { enqueueError = error; });
      return { storyboards: storyboards.length };
    });
    const { result } = renderHook(() => useChapterAutoVideoActions({
      activeProjectId: "project-1", productionEpisodeId: "chapter-001", handleProductionNodeAction: vi.fn(),
    }));
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await act(async () => { await result.current.handleRunChapterAutoVideo(); });
      if (verdict === "blocked") {
        // 读数无效照旧拦
        expect(enqueueError).toBeInstanceOf(Error);
        expect((enqueueError as Error).message).toContain("成片时长读数无效");
        expect(selectShotFxMotions).not.toHaveBeenCalled();
      } else {
        expect(selectShotFxMotions).toHaveBeenCalledOnce();
        // Missing runtime is intentional: passing the duration gate must reach it.
        expect((enqueueError as Error).message).toContain("runtime");
      }
      if (verdict === "warned") {
        // 超过最佳时长是弱限制(1225 用户裁定):照常往下走,只留一条提醒;读数向上取到 0.1 秒(超 1 微秒显示 195.1)
        expect(toast.warning).toHaveBeenCalledOnce();
        expect(vi.mocked(toast.warning).mock.calls[0]?.[0]).toContain(`成片时长${reading}，超过最佳时长 195 秒`);
        expect(consoleWarn).toHaveBeenCalledOnce();
        expect(String(consoleWarn.mock.calls[0]?.[0])).toContain("最佳时长");
      } else {
        expect(toast.warning).not.toHaveBeenCalled();
        expect(consoleWarn).not.toHaveBeenCalled();
      }
    } finally {
      consoleWarn.mockRestore();
    }
  });

  it.each([
    { label: "real video lengths push the film over 195 while the planned sum fits", videoCount: 3, videoPlanned: 1, h3Us: 12_000_000, othersPlanned: 10, verdict: "warned" },
    { label: "real video lengths pull the film back under 195 while the planned sum exceeds", videoCount: 1, videoPlanned: 10.5, h3Us: 2_000_000, othersPlanned: 10.5, verdict: "passed" },
  ])("checks film duration with real video lengths before enqueue: $label", async ({ videoCount, videoPlanned, h3Us, othersPlanned, verdict }) => {
    const storyboards = Array.from({ length: 19 }, (_, index) => ({
      id: `sb-chapter-001-${index + 1}`,
      episodeId: "chapter-001",
      index: index + 1,
      trackKey: "001",
      trackId: "",
      duration: index < videoCount ? videoPlanned : othersPlanned,
      durationTarget: index < videoCount ? videoPlanned : othersPlanned,
      prompt: "雨夜码头",
      videoDesc: "镜头推进",
      assetIds: [],
      state: "ready" as const,
      ...(index < videoCount
        ? { mediaRef: { kind: "video" as const, path: `project-file://project-1/videos/${index + 1}.mp4`, contentSha256: "a".repeat(64) }, h3DurationUs: h3Us }
        : {}),
    }));
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: "Daojie_xianxia" },
      novelChapters: [{ id: "chapter-001", index: 1, title: "第一章", sourceText: "第一章原文", importedAt: 1 }],
    });
    vi.mocked(selectShotFxMotions).mockResolvedValue({
      motions: {}, addons: {}, grades: {}, atmospheres: {}, transitions: {}, sfxCategories: {}, registries: {}, source: "empty",
    });
    let enqueueError: unknown;
    vi.mocked(runChapterAutoVideo).mockImplementationOnce(async ({ dependencies }) => {
      await dependencies.enqueueRemotionShots({
        projectId: "project-1",
        chapterId: "chapter-001",
        storyboards,
        allStoryboards: storyboards,
      }).catch((error: unknown) => { enqueueError = error; });
      return { storyboards: storyboards.length };
    });
    const { result } = renderHook(() => useChapterAutoVideoActions({
      activeProjectId: "project-1", productionEpisodeId: "chapter-001", handleProductionNodeAction: vi.fn(),
    }));
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await act(async () => { await result.current.handleRunChapterAutoVideo(); });
      // 两条都过时长门、走到后面的运行时检查;超过最佳时长只提醒,在最佳时长内不提醒(1225)
      expect(selectShotFxMotions).toHaveBeenCalledOnce();
      expect((enqueueError as Error).message).toContain("runtime");
      if (verdict === "warned") {
        // 计划秒数合计 163 秒本在 195 内;三条视频镜真实片长各 12 秒 → 成片 196 秒
        expect(toast.warning).toHaveBeenCalledOnce();
        expect(vi.mocked(toast.warning).mock.calls[0]?.[0]).toContain("成片时长196.0秒，超过最佳时长 195 秒");
        expect(consoleWarn).toHaveBeenCalledOnce();
      } else {
        // 计划秒数合计 199.5 秒本在 195 外;首镜真实片长 2 秒 → 成片 191 秒
        expect(toast.warning).not.toHaveBeenCalled();
        expect(consoleWarn).not.toHaveBeenCalled();
      }
    } finally {
      consoleWarn.mockRestore();
    }
  });

  it.each([
    { label: "a shot duration is NaN", shots: 19, reading: "NaN秒" },
    { label: "the chapter has no shots", shots: 0, reading: "0秒" },
  ])("reports an invalid film-duration reading without the shorten advice when $label (1224)", async ({ shots, reading }) => {
    // 读数无效不是「太长」:提示不能劝人「删减分镜」
    const storyboards = Array.from({ length: shots }, (_, index) => ({
      id: `sb-chapter-001-${index + 1}`,
      episodeId: "chapter-001",
      index: index + 1,
      trackKey: "001",
      trackId: "",
      duration: index === 4 ? Number.NaN : 10,
      durationTarget: index === 4 ? Number.NaN : 10,
      prompt: "雨夜码头",
      videoDesc: "镜头推进",
      assetIds: [],
      state: "ready" as const,
    }));
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: "Daojie_xianxia" },
      novelChapters: [{ id: "chapter-001", index: 1, title: "第一章", sourceText: "第一章原文", importedAt: 1 }],
    });
    let enqueueError: unknown;
    vi.mocked(runChapterAutoVideo).mockImplementationOnce(async ({ dependencies }) => {
      await dependencies.enqueueRemotionShots({
        projectId: "project-1",
        chapterId: "chapter-001",
        storyboards,
        allStoryboards: storyboards,
      }).catch((error: unknown) => { enqueueError = error; });
      return { storyboards: storyboards.length };
    });
    const { result } = renderHook(() => useChapterAutoVideoActions({
      activeProjectId: "project-1", productionEpisodeId: "chapter-001", handleProductionNodeAction: vi.fn(),
    }));
    await act(async () => { await result.current.handleRunChapterAutoVideo(); });
    expect(enqueueError).toBeInstanceOf(Error);
    expect((enqueueError as Error).message).toContain(`成片时长读数无效（${reading}）`);
    expect((enqueueError as Error).message).not.toContain("删减分镜");
    expect(selectShotFxMotions).not.toHaveBeenCalled();
    // 读数无效不是「太长」:不弹超时长的提醒
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("feeds selectShotFxMotions the decision-side effective duration (D-1 单源)", async () => {
    const item = {
      id: "sb-chapter-001-001",
      episodeId: "chapter-001",
      index: 1,
      trackKey: "001",
      trackId: "",
      duration: 2,
      prompt: "雨夜码头",
      videoDesc: "镜头推进",
      assetIds: [],
      state: "ready",
      durationTarget: 2,
      shotAudioBindings: [{ ...makeShotAudioBinding("voice"), durationUs: 3_500_000 }],
    } as StoryboardItem;
    vi.mocked(selectShotFxMotions).mockResolvedValue({
      motions: {},
      addons: {},
      grades: {},
      atmospheres: {},
      transitions: {},
      sfxCategories: {},
      registries: {},
      source: "empty",
    });
    vi.mocked(runChapterAutoVideo).mockImplementationOnce(async ({ dependencies }) => {
      // 镜头表现选择在入队链最前,后续 runtime/queue bridge 缺失的报错与本锁无关
      await dependencies
        .enqueueRemotionShots({ projectId: "project-1", chapterId: "chapter-001", storyboards: [item] })
        .catch(() => undefined);
      return { storyboards: 1 };
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({
        activeProjectId: "project-1",
        productionEpisodeId: "chapter-001",
        handleProductionNodeAction: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleRunChapterAutoVideo();
    });

    expect(selectShotFxMotions).toHaveBeenCalledOnce();
    const shotsArg = vi.mocked(selectShotFxMotions).mock.calls[0][0];
    // voice 3.5s 超画面 2s → 决策侧成片镜长=3.5s+400ms 尾=3.9s;喂裸 requested=2s 即缺口本体
    expect(shotsArg.find((s) => s.shotId === item.id)?.durationUs).toBe(3_900_000);
  });
});

// ── 1226 分镜视频渲染失败提示(任务 render-failure-notice):入队走到末尾即登记批次 ──────────
// 现有用例都在运行时检查(:359-360)就抛错,「入队之后」原是盲区;这里补齐三座桥走到循环末尾。
describe("分镜视频渲染失败的批次登记(1226)", () => {
  const boards = [
    { id: "sb-chapter-001-001", episodeId: "chapter-001", index: 1, trackKey: "001", trackId: "", duration: 2, durationTarget: 2, prompt: "雨夜码头", videoDesc: "镜头推进", assetIds: [], state: "ready" as const },
    { id: "sb-chapter-001-002", episodeId: "chapter-001", index: 2, trackKey: "001", trackId: "", duration: 2, durationTarget: 2, prompt: "雨夜码头", videoDesc: "镜头推进", assetIds: [], state: "ready" as const },
  ] as StoryboardItem[];
  const input = { projectId: "project-1", chapterId: "chapter-001", storyboards: boards };
  const planOf = (shotId: string) =>
    ({ projectId: "project-1", chapterId: "chapter-001", chapterRevision: 1, shot: { shotId, revision: 1 } }) as unknown as RemotionShotPlanV1;
  /** 真实任务号的形态:「shot:」+ 64 位十六进制(remotion-job-identity.ts 的 createRemotionRenderJobId);夹具按分镜 id 凑一个确定的。 */
  const shotJobIdOf = (shotId: string) => {
    const seed = [...shotId].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0, 7);
    return `shot:${seed.toString(16).padStart(8, "0").repeat(8)}`;
  };
  const jobOf = (shotId: string): RemotionRenderJobV1 => ({
    schemaVersion: 1,
    jobId: shotJobIdOf(shotId),
    projectId: "project-1",
    target: { kind: "shot", chapterId: "chapter-001", shotId, shotRevision: 1 },
    inputHash: "a".repeat(64),
    bundleContentHash: "b".repeat(64),
    renderSettingsHash: "c".repeat(64),
    templateVersion: "1.0.0",
    remotionVersion: "4.0.550",
    status: "ready",
    attempt: 0,
    progress: 0,
    createdAt: 1,
  });
  const jobsOf = () => boards.map((board) => jobOf(board.id));
  const plans = () => ({ success: true as const, sourceSnapshotHash: "d".repeat(64), plans: boards.map((board) => planOf(board.id)) });
  const accept = async ({ job }: { job: RemotionRenderJobV1 }) => ({ accepted: true as const, job, reused: false as const });

  function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => { resolve = done; });
    return { promise, resolve };
  }

  function installBridges(enqueueShot: (request: { job: RemotionRenderJobV1 }) => Promise<unknown>) {
    window.remotionRuntime = {
      workspaceRuntime: vi.fn(async () => ({ templateVersion: "1.0.0", remotionVersion: "4.0.550", bundleContentHash: "b".repeat(64) })),
    } as unknown as NonNullable<Window["remotionRuntime"]>;
    window.remotionChapterManifest = {
      read: vi.fn(async () => ({ status: "missing" as const, projectId: "project-1", chapterId: "chapter-001" })),
      write: vi.fn(async () => ({ success: true as const })),
    } as unknown as NonNullable<Window["remotionChapterManifest"]>;
    window.remotionQueue = { enqueueShot } as unknown as NonNullable<Window["remotionQueue"]>;
  }

  function prepareQueueSide() {
    vi.mocked(selectShotFxMotions).mockResolvedValue({
      motions: {}, addons: {}, grades: {}, atmospheres: {}, transitions: {}, sfxCategories: {}, registries: {}, source: "empty",
    });
    vi.mocked(createReadyShotJob).mockImplementation(async ({ plan }) => jobOf(plan.shot.shotId));
  }

  type Submission = { jobs: RemotionRenderJobV1[]; blockedShotIds: string[] };

  async function runEnqueue(body: (enqueue: (value: typeof input) => Promise<Submission>) => Promise<void>) {
    prepareQueueSide();
    const { result } = renderHook(() => useChapterAutoVideoActions({
      activeProjectId: "project-1", productionEpisodeId: "chapter-001", handleProductionNodeAction: vi.fn(),
    }));
    vi.mocked(runChapterAutoVideo).mockImplementationOnce(async ({ dependencies }) => {
      await body((value) => dependencies.enqueueRemotionShots(value));
      return { storyboards: boards.length };
    });
    await act(async () => { await result.current.handleRunChapterAutoVideo(); });
  }

  it("入队走到末尾就登记本批(两镜都入队),返回值不变", async () => {
    const enqueueShot = vi.fn(accept);
    installBridges(enqueueShot);
    vi.mocked(buildRemotionShotPlans).mockResolvedValue(plans());
    let submission: Submission | undefined;
    await runEnqueue(async (enqueue) => { submission = await enqueue(input); });

    // 钩子的 catch 会把钩体内抛出的错吞成一条 toast:这里不该有
    expect(toast.error).not.toHaveBeenCalled();
    expect(submission).toEqual({ jobs: jobsOf(), blockedShotIds: [] });
    expect(enqueueShot).toHaveBeenCalledTimes(2);
    expect(batchMocks.watchRemotionShotBatch).toHaveBeenCalledTimes(1);
    expect(batchMocks.watchRemotionShotBatch).toHaveBeenCalledWith({ ...input, jobs: jobsOf() });
  });

  it("循环里被新一轮中止:已入队的任务照常登记后才返回", async () => {
    const firstEnqueueStarted = deferred();
    const firstEnqueueGate = deferred();
    const secondAtPlans = deferred();
    const secondPlansGate = deferred();
    let enqueueCalls = 0;
    const enqueueShot = vi.fn(async (request: { job: RemotionRenderJobV1 }) => {
      enqueueCalls += 1;
      if (enqueueCalls === 1) {
        // 第一轮的第一镜:回执先扣住,让第二轮趁机起跑
        firstEnqueueStarted.resolve();
        await firstEnqueueGate.promise;
      }
      return accept(request);
    });
    installBridges(enqueueShot);
    let planCalls = 0;
    vi.mocked(buildRemotionShotPlans).mockImplementation(async () => {
      planCalls += 1;
      if (planCalls === 2) {
        // 第二轮:此刻已中止第一轮(manifestWriteAbortRef.abort),停在出计划之前
        secondAtPlans.resolve();
        await secondPlansGate.promise;
      }
      return plans();
    });
    const submissions: Submission[] = [];
    const keep = (value: Submission) => { submissions.push(value); return value; };
    // 钩子的 catch 会把钩体内抛出的错吞成一条 toast,断言放在钩体外做;钩体里只记读数
    const afterFirst: unknown[] = [];

    await runEnqueue(async (enqueue) => {
      const first = enqueue(input).then(keep);
      await firstEnqueueStarted.promise;
      const second = enqueue(input).then(keep);
      await secondAtPlans.promise;
      firstEnqueueGate.resolve();
      await first;
      afterFirst.push(
        batchMocks.watchRemotionShotBatch.mock.calls.length,
        batchMocks.watchRemotionShotBatch.mock.calls.at(-1)?.[0],
      );
      secondPlansGate.resolve();
      await second;
    });

    expect(toast.error).not.toHaveBeenCalled();
    // 第一轮带着已入队的那一镜返回:登记的正是这一镜
    expect(afterFirst).toEqual([1, expect.objectContaining({ jobs: [jobOf(boards[0]!.id)] })]);
    expect(batchMocks.watchRemotionShotBatch).toHaveBeenCalledTimes(2);
    expect(batchMocks.watchRemotionShotBatch).toHaveBeenLastCalledWith(expect.objectContaining({ jobs: jobsOf() }));
    expect(submissions).toEqual([
      { jobs: [jobOf(boards[0]!.id)], blockedShotIds: [] },
      { jobs: jobsOf(), blockedShotIds: [] },
    ]);
  });

  it("写清单前被中止、一个任务都没入队:不登记,也不顶掉新一轮的批次", async () => {
    const enqueueShot = vi.fn(accept);
    installBridges(enqueueShot);
    const firstAtPlans = deferred();
    const firstPlansGate = deferred();
    let planCalls = 0;
    vi.mocked(buildRemotionShotPlans).mockImplementation(async () => {
      planCalls += 1;
      if (planCalls === 1) {
        // 第一轮停在出计划上,还没走到入队循环
        firstAtPlans.resolve();
        await firstPlansGate.promise;
      }
      return plans();
    });
    const submissions: Submission[] = [];
    const keep = (value: Submission) => { submissions.push(value); return value; };
    const afterSecond: unknown[] = [];

    await runEnqueue(async (enqueue) => {
      const first = enqueue(input).then(keep);
      await firstAtPlans.promise;
      await enqueue(input).then(keep);
      afterSecond.push(
        batchMocks.watchRemotionShotBatch.mock.calls.length,
        batchMocks.watchRemotionShotBatch.mock.calls.at(-1)?.[0],
      );
      firstPlansGate.resolve();
      await first;
    });

    expect(toast.error).not.toHaveBeenCalled();
    expect(afterSecond).toEqual([1, expect.objectContaining({ jobs: jobsOf() })]);
    // 第一轮返回时一个任务都没入队:不多登记一次(登记空批次会顶掉刚登记的那一批)
    expect(batchMocks.watchRemotionShotBatch).toHaveBeenCalledTimes(1);
    expect(batchMocks.watchRemotionShotBatch).toHaveBeenLastCalledWith(expect.objectContaining({ jobs: jobsOf() }));
    expect(submissions).toEqual([
      { jobs: jobsOf(), blockedShotIds: [] },
      { jobs: [], blockedShotIds: [] },
    ]);
  });

  it("被队列拒掉的镜不进批次", async () => {
    const enqueueShot = vi.fn(async (request: { job: RemotionRenderJobV1 }) => request.job.jobId === jobOf(boards[1]!.id).jobId
      ? { accepted: false as const, reason: "blocked" as const, message: "镜 2 缺素材" }
      : accept(request));
    installBridges(enqueueShot);
    vi.mocked(buildRemotionShotPlans).mockResolvedValue(plans());
    let submission: Submission | undefined;
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await runEnqueue(async (enqueue) => { submission = await enqueue(input); });
    } finally {
      consoleError.mockRestore();
    }

    expect(toast.error).not.toHaveBeenCalled();
    expect(submission).toEqual({ jobs: [jobOf(boards[0]!.id)], blockedShotIds: [boards[1]!.id] });
    expect(batchMocks.watchRemotionShotBatch).toHaveBeenCalledTimes(1);
    expect(batchMocks.watchRemotionShotBatch).toHaveBeenLastCalledWith(expect.objectContaining({ jobs: [jobOf(boards[0]!.id)] }));
  });

  it.each([
    { label: "渲染浏览器要更新", status: "failed" as const, message: "Remotion Headless Shell 未就绪: update-required", reason: "Headless Shell 缓存与当前 Remotion 版本不匹配，需要手动更新", longRaw: false },
    { label: "用户取消的分镜", status: "canceled" as const, message: "用户取消了 Remotion job", reason: "分镜已取消", longRaw: false },
    // 认不出来的原因不说「详见控制台」:装机版的开发者工具入口是关的,指向诊断日志。报错写成超过 120 字的
    // 合成长句:放错键(被当成提示词压缩)就只剩前 120 字的预览,下面的断言才拦得住
    {
      label: "认不出来的原因", status: "failed" as const, reason: "其它原因，报错原文见诊断日志", longRaw: true,
      message: "audioClips[0].durationInFrames: 片段结束帧超出 composition 时长。渲染进程退出前的输出:Error: audio clip 0 (voice) ends at frame 150 but the composition only has 120 frames. at calculateTimeline (remotion/dist/calculate-timeline.js:88:19)",
    },
  ])("整章路径首个失败的首报说人话($label):不带任务号、不带内部状态词", async ({ status, message: raw, reason, longRaw }) => {
    const storyboard = boards[0]!;
    const failedJob: RemotionRenderJobV1 = {
      ...jobOf(storyboard.id),
      status,
      error: { code: status === "canceled" ? "user-canceled" : "render-failed", message: raw, stage: "S4" },
    };
    // 夹具任务号必须是真实形态,下面「不带任务号」的断言才不是空话
    expect(failedJob.jobId).toMatch(/^shot:[0-9a-f]{64}$/);
    const queueGet = vi.fn(async () => ({ projectId: "project-1", chapterId: "chapter-001", jobs: [failedJob], currentShotSlots: [] }));
    window.remotionQueue = { get: queueGet } as unknown as NonNullable<Window["remotionQueue"]>;
    const write = vi.fn(async (_entry: DiagnosticsLogEntryInput) => undefined as never);
    window.diagnosticsLog = { write } as unknown as NonNullable<Window["diagnosticsLog"]>;
    const { result } = renderHook(() => useChapterAutoVideoActions({
      activeProjectId: "project-1", productionEpisodeId: "chapter-001", handleProductionNodeAction: vi.fn(),
    }));
    vi.mocked(runChapterAutoVideo).mockImplementationOnce(async ({ dependencies }) => {
      await dependencies.runVideoUseChapter?.({ ...input, storyboards: [storyboard], submission: { jobs: [failedJob], blockedShotIds: [] } });
      throw new Error("测试里不该走到这里:等槽位应当先抛");
    });
    await act(async () => { await result.current.handleRunChapterAutoVideo(); });

    expect(queueGet).toHaveBeenCalledOnce();
    const message = String(vi.mocked(toast.error).mock.calls.at(-1)?.[0]);
    expect(message).toContain(reason);
    expect(message).not.toContain(failedJob.jobId);
    expect(message).not.toMatch(/shot:[0-9a-f]{64}/);
    expect(message).not.toMatch(/update-required|render-failed|user-canceled|\bfailed\b|\bcanceled\b|audioClips|composition/);
    expect(message).not.toContain("控制台");
    // 原始报错经诊断日志桥整句写出去,落在不会被压成 120 字预览的字段里(过主进程真实的脱敏原样放行)
    expect(write).toHaveBeenCalledOnce();
    const entry = write.mock.calls[0]![0];
    const persisted = JSON.stringify({ message: entry.message, context: sanitizeDiagnosticsData(entry.context) });
    expect(persisted).toContain(raw);
    if (longRaw) {
      expect(raw.length).toBeGreaterThan(120);
      expect(persisted).not.toContain("promptPreview");
    }
  });
});

function makeShotAudioBinding(role: "voice" | "sfx"): RemotionShotAudioBindingV2 {
  const contentSha256 = role === "voice" ? "a".repeat(64) : "b".repeat(64);
  return {
    schemaVersion: 2,
    bindingId: `${role}:sb-chapter-001-001`,
    bindingFingerprint: role === "voice" ? "c".repeat(64) : "d".repeat(64),
    renderScope: "shot",
    projectId: "project-1",
    chapterId: "chapter-001",
    shotId: "sb-chapter-001-001",
    shotRevision: 3,
    role,
    source: {
      kind: "project-file",
      projectId: "project-1",
      relativePath: `remotion/audio/chapter-001/shots/sb-chapter-001-001/${role}/${contentSha256}.wav`,
      contentSha256,
      provenance: {
        sourceKind: role === "voice" ? "generated" : "imported",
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
    ...(role === "voice" ? { ttsInputFingerprint: "f".repeat(64) } : {}),
  };
}

function projectSummary() {
  return { id: "project-1", name: "道劫", createdAt: 1, updatedAt: 1 };
}

function scriptPlan() {
  return {
    id: "plan-1",
    episodeId: "chapter-001",
    theme: "劫起微尘",
    visualStyle: "水墨",
    narrativeRhythm: "紧凑",
    sceneIntents: [],
    soundDirection: "雨声",
    transitions: "cut",
    derivedAssetPlan: [],
  };
}


it("selects fixed voices for every ordered identity, including a later character", async () => {
  const character = { characterId: "dugu", name: "独孤剑尘", aliases: [] };
  useStudioStore.setState({ entityExtractions: [{ id: "batch-1", episodeId: "chapter-001", characters: [character], scenes: [], props: [] }] });
  Object.assign(window, { studioAssets: { list: vi.fn(async () => ({ items: [] })) }, ttsRuntime: { resolveReferenceAudioPath: vi.fn(async (p: string) => p) } });
  const plan = vi.spyOn(roleAudio, "planFixedRoleVoices").mockRejectedValueOnce(new Error("stop-after-targets"));
  vi.mocked(runChapterAutoVideo).mockImplementationOnce(async ({ dependencies }) => {
    expect(dependencies.loadVoiceoverCharacters?.()).toEqual([character]);
    await dependencies.ensureFixedVoiceProfiles([{ id: "s1", speakerId: "narrator", speechUtterances: [
      { speaker: "旁白", speakerId: "narrator", text: "风起。" }, { speaker: "独孤剑尘", speakerId: "character:dugu", text: "借灯。" },
    ] } as StoryboardItem]);
    throw new Error("unreachable");
  });
  const { result } = renderHook(() => useChapterAutoVideoActions({ activeProjectId: "project-1", productionEpisodeId: "chapter-001", handleProductionNodeAction: vi.fn() }));
  await act(async () => { await result.current.handleRunChapterAutoVideo(); });
  expect(plan).toHaveBeenCalledWith(expect.objectContaining({ targets: [expect.objectContaining({ speakerId: "narrator" }), expect.objectContaining({ speakerId: "character:dugu" })] }));
  plan.mockRestore();
});

describe("自动成片的保真门(任务 10-27 L2 评审必改 1)", () => {
  const SOURCE = "码头雨落。";
  const board = serializeStoryboardTable([{
    id: "sb-chapter-001-001",
    episodeId: "chapter-001",
    index: 1,
    trackKey: "001",
    trackId: "",
    duration: 12,
    prompt: "码头雨落",
    videoDesc: "镜头推进",
    assetIds: [],
    state: "ready",
    shotSemantics: { sceneViewpointId: "dock", personFree: true, visibleCharacters: [], visibleProps: [], actionIn: "雨落", actionOut: "雨落" },
  } as StoryboardItem]);
  const table = { id: "work-table", key: "storyboardTable" as const, episodeId: "chapter-001", data: board, createdAt: 1, updatedAt: 1 };
  const stamped = (pending: boolean, id = "work-fid", updatedAt = 1): AgentWorkData => {
    const projectId = useProjectStore.getState().activeProjectId ?? "";
    const audit: NonNullable<NarrativeFidelityMetadata["audit"]> = {
      protocolVersion: "bidirectional-v1", technicallyValid: true,
      sourceDispositions: [{ sourceQuoteIndex: 0, claims: [{ sourceStart: 0, sourceEnd: SOURCE.length, category: "fact",
        importance: pending ? "important" : "ordinary", disposition: pending ? "omitted" : "preserved",
        medium: pending ? "none" : "image", knowledgeAttributionChanged: false,
        outputQuoteIndexes: pending ? [] : [0], reason: pending ? "码头雨落被略去" : "保留" }] }],
      decisionItems: pending ? [{ itemId: `source:0:0:${SOURCE.length}:omitted`, sourceQuoteIndex: 0, sourceStart: 0, sourceEnd: SOURCE.length, disposition: "omitted" }] : [],
    };
    return {
      id, key: "scriptDraft", episodeId: "chapter-001", data: SOURCE, createdAt: 1, updatedAt,
      narrativeFidelity: {
        contractVersion: "narrative-fidelity-v1", projectId, episodeId: "chapter-001",
        sourceFingerprint: narrativeSourceFingerprint(projectId, "chapter-001", SOURCE),
        draftFingerprint: narrativeDraftFingerprint(SOURCE),
        reviewTarget: { entryId: id, updatedAt }, auditProtocol: "bidirectional-v1",
        audit, decisions: [], decisionRevision: 0,
      },
    };
  };

  it("最新稿是候审时:ensurePlanning 复用旧 storyboardTable 的写回被挡、零替换、错误可读", async () => {
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: "Daojie_xianxia" },
      novelChapters: [{ id: "chapter-001", index: 1, title: "第一章", sourceText: SOURCE, importedAt: 1 }],
      agentWorkData: [stamped(true), { id: "work-old-table", key: "storyboardTable", episodeId: "chapter-001", data: board, createdAt: 1, updatedAt: 1 }],
      storyboards: [],
    });
    const autoVideo = vi.mocked(runChapterAutoVideo);
    autoVideo.mockImplementationOnce(async ({ dependencies }) => {
      await dependencies.ensurePlanning();
      return { storyboards: 0 };
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({ activeProjectId: "project-1", productionEpisodeId: "chapter-001", handleProductionNodeAction: vi.fn() }),
    );
    await act(async () => { await result.current.handleRunChapterAutoVideo(); });
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("待裁定"));
    expect(useStudioStore.getState().storyboards).toEqual([]);
  });

  it("最新稿已就绪时照旧复用旧 storyboardTable 写回", async () => {
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: "Daojie_xianxia" },
      novelChapters: [{ id: "chapter-001", index: 1, title: "第一章", sourceText: SOURCE, importedAt: 1 }],
      agentWorkData: [stamped(false), { id: "work-old-table", key: "storyboardTable", episodeId: "chapter-001", data: board, createdAt: 1, updatedAt: 1 }],
      storyboards: [],
    });
    const autoVideo = vi.mocked(runChapterAutoVideo);
    autoVideo.mockImplementationOnce(async ({ dependencies }) => {
      await dependencies.ensurePlanning();
      return { storyboards: useStudioStore.getState().storyboards.length };
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({ activeProjectId: "project-1", productionEpisodeId: "chapter-001", handleProductionNodeAction: vi.fn() }),
    );
    await act(async () => { await result.current.handleRunChapterAutoVideo(); });
    expect(useStudioStore.getState().storyboards.length).toBe(1);
  });

  // 下面两条走的是「库里还没有分镜表 → 现生成一张」那条路:生成是异步边界,写回前要再判一次门
  const ensurePlanningThen = async (duringGeneration: () => void) => {
    const autoVideo = vi.mocked(runChapterAutoVideo);
    autoVideo.mockImplementationOnce(async ({ dependencies }) => {
      await dependencies.ensurePlanning();
      return { storyboards: useStudioStore.getState().storyboards.length };
    });
    // 替身补上分镜表,同时按用例的意思动一动库里的稿
    const handleProductionNodeAction = vi.fn(async () => {
      useStudioStore.setState({ agentWorkData: [...useStudioStore.getState().agentWorkData, table] });
      duringGeneration();
    });
    const { result } = renderHook(() =>
      useChapterAutoVideoActions({ activeProjectId: "project-1", productionEpisodeId: "chapter-001", handleProductionNodeAction }),
    );
    await act(async () => { await result.current.handleRunChapterAutoVideo(); });
    expect(handleProductionNodeAction).toHaveBeenCalledWith({ id: "generate-storyboard-table", targetStage: "storyboard" });
  };

  it("生成分镜表期间库里多出一条更新的就绪稿:发起时那条的门指纹已变,分镜不写回", async () => {
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: "Daojie_xianxia" },
      novelChapters: [{ id: "chapter-001", index: 1, title: "第一章", sourceText: SOURCE, importedAt: 1 }],
      agentWorkData: [stamped(false)],
      storyboards: [],
    });
    await ensurePlanningThen(() => {
      useStudioStore.setState({ agentWorkData: [...useStudioStore.getState().agentWorkData, stamped(false, "work-fid-2", 2)] });
    });
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("已变化，本次分镜未写回"));
    expect(useStudioStore.getState().storyboards).toEqual([]);
  });

  it("生成分镜表期间最新稿换成了候审稿:写回前再判,挡下、零替换、错误可读", async () => {
    useStudioStore.setState({
      workflowConfig: { ...initialStudioState.workflowConfig, directorManualId: "Daojie_xianxia" },
      novelChapters: [{ id: "chapter-001", index: 1, title: "第一章", sourceText: SOURCE, importedAt: 1 }],
      agentWorkData: [stamped(false)],
      storyboards: [],
    });
    await ensurePlanningThen(() => {
      useStudioStore.setState({ agentWorkData: [...useStudioStore.getState().agentWorkData, stamped(true, "work-fid-2", 2)] });
    });
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("待裁定"));
    expect(useStudioStore.getState().storyboards).toEqual([]);
  });
});
