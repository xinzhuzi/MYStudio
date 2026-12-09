import { useCallback, useLayoutEffect, useRef } from "react";
import { toast } from "sonner";
import { aiManager } from "@/lib/ai/ai-manager";
import { extractLastFrameFromVideo, isContentModerationError } from "@/lib/ai/video-generator";
import { saveVideoToLocal } from "@/lib/media/image-storage";
import { getCinematographyProfile } from "@/lib/constants/cinematography-profiles";
import { getMediaType, getStylePrompt } from "@/lib/constants/visual-styles";
import { buildVideoPrompt } from "@/lib/generation/prompt-builder";
import { persistSceneImage } from "@/lib/utils/image-persist";
import { splitSceneImageReviewApproved } from "@/components/panels/director/split-scene-image-review";
import { useAPIConfigStore } from "@/stores/ai/api-config-store";
import { useDirectorStore, type DirectorProjectData, type DirectorStore, type SplitScene } from "@/stores/director/director-store";
import { useProjectStore } from "@/stores/project/project-store";
import {
  convertStoryboardFrameToHttpUrl,
 
  isHttpImageUrl,
  isLocalImageSource,
  normalizeStoryboardVideoFrameUrl,
  shouldRefreshImageViaCurrentHost,
} from "./storyboard-video-frame-transfer";

type StoryboardVideoConfig = Pick<
  DirectorProjectData["storyboardConfig"],
  "aspectRatio" | "videoResolution"
>;

type VideoGenerationResult = { ok: true } | { ok: false; error: string };
type VideoJob = { controller: AbortController; pending: boolean };
type VideoScope = { projectId: string; jobs: Map<number, VideoJob>; batch: boolean };

const cancelled: VideoGenerationResult = { ok: false, error: "用户已取消" };
const cancelledVideo = { videoStatus: "idle", videoProgress: 0, videoError: cancelled.error } as const;

export interface UseSplitSceneVideoGenerationOptions {
  scenes: readonly SplitScene[];
  storyboardConfig: StoryboardVideoConfig;
  projectData: Pick<DirectorProjectData, "cinematographyProfileId"> | null | undefined;
  currentStyleId: string | null;
  concurrency: number;
  setIsGenerating: (isGenerating: boolean) => void;
  setCurrentGeneratingId: (sceneId: number | null) => void;
  updateSplitSceneVideo: DirectorStore["updateSplitSceneVideo"];
  updateSplitSceneEndFrame: DirectorStore["updateSplitSceneEndFrame"];
  autoSaveVideoToLibrary: (sceneId: number, videoUrl: string, thumbnailUrl?: string, duration?: number) => string;
  getCharacterReferenceImages: (characterIds: string[], variationMap?: Record<string, string>) => string[];
}

export function useSplitSceneVideoGeneration({
  scenes,
  storyboardConfig,
  projectData,
  currentStyleId,
  concurrency,
  setIsGenerating,
  setCurrentGeneratingId,
  updateSplitSceneVideo,
  updateSplitSceneEndFrame,
  autoSaveVideoToLibrary,
  getCharacterReferenceImages,
}: UseSplitSceneVideoGenerationOptions) {
  const projectId = useDirectorStore((state) => state.activeProjectId);
  const routedProjectId = useProjectStore((state) => state.activeProjectId);
  const scopeRef = useRef<VideoScope | null>(null);

  const isScopeCurrent = useCallback((scope: VideoScope) =>
    scopeRef.current === scope
    && useDirectorStore.getState().activeProjectId === scope.projectId
    && useProjectStore.getState().activeProjectId === scope.projectId, []);

  const getScope = useCallback(() => {
    const scope = scopeRef.current;
    return scope && scope.projectId === projectId && isScopeCurrent(scope) ? scope : null;
  }, [projectId, isScopeCurrent]);

  const syncBusy = useCallback((scope: VideoScope) => {
    if (!isScopeCurrent(scope)) return;
    let runningId: number | null = null;
    for (const [sceneId, job] of scope.jobs) {
      if (job.pending) runningId = sceneId;
    }
    setIsGenerating(scope.batch || runningId !== null);
    setCurrentGeneratingId(runningId);
  }, [isScopeCurrent, setCurrentGeneratingId, setIsGenerating]);

  useLayoutEffect(() => {
    if (!projectId || routedProjectId !== projectId) return;
    const scope: VideoScope = { projectId, jobs: new Map(), batch: false };
    scopeRef.current = scope;
    const dispose = () => {
      if (scopeRef.current !== scope) return;
      scopeRef.current = null;
      let wasBusy = scope.batch;
      for (const [sceneId, job] of scope.jobs) {
        job.controller.abort();
        if (!job.pending) continue;
        wasBusy = true;
        if (useDirectorStore.getState().activeProjectId === projectId) {
          updateSplitSceneVideo(sceneId, cancelledVideo);
        }
      }
      scope.jobs.clear();
      if (wasBusy) {
        setIsGenerating(false);
        setCurrentGeneratingId(null);
      }
    };
    // The router switches before director rehydration; reset the old project while its actions still target it.
    const unsubscribe = useProjectStore.subscribe((state) => {
      if (state.activeProjectId !== projectId) dispose();
    });
    return () => {
      unsubscribe();
      dispose();
    };
  }, [projectId, routedProjectId, setCurrentGeneratingId, setIsGenerating, updateSplitSceneVideo]);

  const stopVideoGeneration = useCallback((sceneId: number) => {
    const scope = getScope();
    const job = scope?.jobs.get(sceneId);
    if (!scope || !job?.pending) return;
    scope.jobs.delete(sceneId);
    job.controller.abort();
    updateSplitSceneVideo(sceneId, cancelledVideo);
    syncBusy(scope);
    toast.info(`分镜 ${sceneId + 1} 视频生成已停止`);
  }, [getScope, syncBusy, updateSplitSceneVideo]);

  const generateSingleVideo = useCallback(async (
    scope: VideoScope,
    sceneId: number,
    videoController: AbortController,
  ): Promise<VideoGenerationResult> => {
    if (!isScopeCurrent(scope)) return cancelled;
    const previous = scope.jobs.get(sceneId);
    if (previous?.pending) return { ok: false, error: "分镜正在生成" };
    const scene = scenes.find((candidate) => candidate.id === sceneId);
    if (!scene) return { ok: false, error: "分镜已不存在" };

    const fail = (error: string): VideoGenerationResult => {
      toast.error(error);
      return { ok: false, error };
    };

    useAPIConfigStore.getState();
    if (process.env.NODE_ENV === "development") {
    }

    const featureConfig = aiManager.featureConfig("video_generation");
    if (process.env.NODE_ENV === "development") {
    }

    if (!featureConfig) {
      return fail(aiManager.featureNotConfiguredMessage("video_generation"));
    }

    const platform = featureConfig.platform;
    const model = featureConfig.models?.[0];
    if (!model) {
      return fail("请先在设置中配置视频生成模型");
    }
    const videoBaseUrl = featureConfig.baseUrl?.replace(/\/+$/, "");
    if (!videoBaseUrl) {
      return fail("请先在设置中配置视频生成服务映射");
    }

    if (process.env.NODE_ENV === "development") {
    }

    const keyManager = featureConfig.keyManager;
    const apiKey = keyManager.getCurrentKey() || "";
    if (!apiKey) {
      return fail(`请先配置 ${platform} API Key`);
    }

    if (process.env.NODE_ENV === "development") {
    }

    // 1125 人审硬门(全入口无豁免;配置门之后、任何状态写入之前):
    // 首帧图未过人审=不发车(云端 API 零花费)。
    if (!splitSceneImageReviewApproved(scene)) {
      updateSplitSceneVideo(sceneId, {
        videoStatus: "failed",
        videoProgress: 0,
        videoError: "分镜图未通过人审——请先在卡片上通过图片人审",
      });
      return fail(`分镜 ${sceneId + 1} 未通过图片人审,禁止出视频——请先点卡片上的「通过人审」`);
    }

    previous?.controller.abort();
    const job = { controller: videoController, pending: true };
    scope.jobs.set(sceneId, job);
    syncBusy(scope);
    const isCurrent = () => isScopeCurrent(scope) && scope.jobs.get(sceneId) === job && !videoController.signal.aborted;
    let extracting = false;

    try {
      updateSplitSceneVideo(sceneId, {
        videoStatus: "uploading",
        videoProgress: 0,
        videoError: null,
        videoUrl: null,
      });

      let firstFrameUrl = scene.imageDataUrl || (isHttpImageUrl(scene.imageHttpUrl) ? scene.imageHttpUrl : "");
      const hasValidHttpUrl = isHttpImageUrl(scene.imageHttpUrl);
      const shouldRefreshFirstFrame = shouldRefreshImageViaCurrentHost(scene.imageDataUrl);

      if (isLocalImageSource(scene.imageDataUrl)) {
        if (shouldRefreshFirstFrame) {
          if (hasValidHttpUrl) {
          } else {
          }
          firstFrameUrl = scene.imageDataUrl;
        } else if (hasValidHttpUrl && scene.imageSource === "ai-generated") {
          firstFrameUrl = scene.imageHttpUrl!;
        } else {
        }
      }

      if (!firstFrameUrl) {
        const error = `分镜 ${sceneId + 1} 没有首帧图片，请先生成图片`;
        updateSplitSceneVideo(sceneId, { videoStatus: "idle", videoProgress: 0, videoError: error });
        return fail(error);
      }

      let lastFrameUrl: string | null | undefined = null;
      if (scene.needsEndFrame && (scene.endFrameImageUrl || scene.endFrameHttpUrl)) {
        const shouldRefreshEndFrame = shouldRefreshImageViaCurrentHost(scene.endFrameImageUrl);
        if (shouldRefreshEndFrame && scene.endFrameImageUrl) {
          lastFrameUrl = scene.endFrameImageUrl;
        } else {
          lastFrameUrl = scene.endFrameImageUrl || scene.endFrameHttpUrl;
        }
      } else {
      }

      const characterRefs = scene.characterIds?.length
        ? getCharacterReferenceImages(scene.characterIds, scene.characterVariationMap)
        : [];

      updateSplitSceneVideo(sceneId, {
        videoStatus: "generating",
        videoProgress: 20,
      });

      const cinProfile = projectData?.cinematographyProfileId
        ? getCinematographyProfile(projectData.cinematographyProfileId)
        : undefined;
      const fullPrompt = buildVideoPrompt(scene, cinProfile, {
        styleTokens: [getStylePrompt(currentStyleId)],
        aspectRatio: storyboardConfig.aspectRatio,
        mediaType: getMediaType(currentStyleId),
      });
      const rawDuration = scene.duration || 5;
      const videoDuration = Math.max(4, Math.min(12, rawDuration));


      const imageWithRoles: Array<{ url: string; role: "first_frame" | "last_frame" }> = [];
      const normalizedFirstFrame = normalizeStoryboardVideoFrameUrl(firstFrameUrl);
      const firstFrameConverted = await convertStoryboardFrameToHttpUrl(normalizedFirstFrame, {
        localFallback: scene.imageDataUrl,
        frameLabel: "First frame",
        uploadName: `scene_${sceneId}_frame_${Date.now()}`,
      });
      if (!isCurrent()) return cancelled;
      if (!firstFrameConverted) {
        throw new Error("无法获取首帧图片的 HTTP URL，请重新生成图片");
      }
      imageWithRoles.push({ url: firstFrameConverted, role: "first_frame" });

      if (lastFrameUrl) {
        const lastFrameConverted = await convertStoryboardFrameToHttpUrl(lastFrameUrl, {
          localFallback: scene.endFrameImageUrl,
          frameLabel: "Last frame",
          uploadName: `scene_${sceneId}_frame_${Date.now()}`,
        });
        if (!isCurrent()) return cancelled;
        if (lastFrameConverted) {
          imageWithRoles.push({ url: lastFrameConverted, role: "last_frame" });
        }
      }

      if (characterRefs.length > 0) {
      }

      const videoUrl = await aiManager.video(
        apiKey,
        fullPrompt,
        videoDuration,
        storyboardConfig.aspectRatio,
        imageWithRoles,
        (progress) => {
          if (isCurrent() && job.pending) updateSplitSceneVideo(sceneId, { videoProgress: progress });
        },
        keyManager,
        platform,
        storyboardConfig.videoResolution as "480p" | "720p" | "1080p" | undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        videoController.signal,
      );
      if (!isCurrent()) return cancelled;

      let finalVideoUrl = videoUrl;
      try {
        const filename = `scene_${sceneId + 1}_${Date.now()}.mp4`;
        finalVideoUrl = await saveVideoToLocal(videoUrl, filename);
      } catch (error) {
        if (isCurrent()) console.warn("[SplitScenes] Failed to save video locally, using URL:", error);
      }
      if (!isCurrent()) return cancelled;

      const mediaId = autoSaveVideoToLibrary(sceneId, finalVideoUrl, scene.imageDataUrl, videoDuration);
      if (!isCurrent()) return cancelled;
      updateSplitSceneVideo(sceneId, {
        videoStatus: "completed",
        videoProgress: 100,
        videoUrl: finalVideoUrl,
        videoMediaId: mediaId,
      });
      if (!isCurrent()) return cancelled;
      toast.success(`分镜 ${sceneId + 1} 视频生成完成，已保存到素材库`);

      const currentScene = scenes.find((candidate) => candidate.id === sceneId);
      const shouldExtractEndFrame = currentScene?.needsEndFrame && !currentScene.endFrameImageUrl;
      if (shouldExtractEndFrame) {
        extracting = true;
        void (async () => {
          try {
            const lastFrameBase64 = await extractLastFrameFromVideo(finalVideoUrl, 0.1);
            if (!isCurrent()) return;
            if (!lastFrameBase64) {
              console.warn("[SplitScenes] Failed to extract last frame from video");
              return;
            }
            const persistResult = await persistSceneImage(lastFrameBase64, sceneId, "end");
            if (!isCurrent()) return;
            updateSplitSceneEndFrame(sceneId, persistResult.localPath, "video-extracted", persistResult.httpUrl || undefined);
          } catch (error) {
            if (isCurrent()) console.warn("[SplitScenes] Error during frame extraction:", error);
          } finally {
            if (scope.jobs.get(sceneId) === job) scope.jobs.delete(sceneId);
          }
        })();
      } else {
      }

      return { ok: true };
    } catch (error) {
      if (!isCurrent()) return cancelled;
      const err = error instanceof Error ? error : new Error(String(error));
      if (err.name === "AbortError" || err.message === "用户已取消") {
        updateSplitSceneVideo(sceneId, cancelledVideo);
        return cancelled;
      }

      console.error(`[SplitScenes] Scene ${sceneId} video generation failed:`, err);
      if (isContentModerationError(err)) {
        updateSplitSceneVideo(sceneId, {
          videoStatus: "failed",
          videoProgress: 0,
          videoError: `MODERATION_SKIPPED:${err.message}`,
        });
        toast.warning(`分镜 ${sceneId + 1} 因内容审核跳过`);
      } else {
        updateSplitSceneVideo(sceneId, {
          videoStatus: "failed",
          videoProgress: 0,
          videoError: err.message,
        });
        toast.error(`分镜 ${sceneId + 1} 生成失败: ${err.message}`);
      }
      return { ok: false, error: err.message };
    } finally {
      if (scope.jobs.get(sceneId) === job) {
        job.pending = false;
        if (!extracting) scope.jobs.delete(sceneId);
        syncBusy(scope);
      }
    }
  }, [
    autoSaveVideoToLibrary,
    currentStyleId,
    getCharacterReferenceImages,
    isScopeCurrent,
    projectData?.cinematographyProfileId,
    scenes,
    storyboardConfig.aspectRatio,
    storyboardConfig.videoResolution,
    syncBusy,
    updateSplitSceneEndFrame,
    updateSplitSceneVideo,
  ]);

  const runVideoJob = useCallback(async (scope: VideoScope, sceneId: number) => {
    const controller = new AbortController();
    let onAbort!: () => void;
    const stopped = new Promise<VideoGenerationResult>((resolve) => {
      onAbort = () => resolve(cancelled);
      controller.signal.addEventListener("abort", onAbort, { once: true });
    });
    // Frame conversion and local saves cannot take a signal, but do not hold the batch after stop.
    try {
      return await Promise.race([generateSingleVideo(scope, sceneId, controller), stopped]);
    } finally {
      controller.signal.removeEventListener("abort", onAbort);
    }
  }, [generateSingleVideo]);

  const generateVideos = useCallback(async () => {
    const scope = getScope();
    if (!scope || scope.batch || Array.from(scope.jobs.values()).some((job) => job.pending)) return;
    if (scenes.length === 0) {
      toast.error("没有可生成的分镜");
      return;
    }

    const featureConfig = aiManager.featureConfig("video_generation");
    if (!featureConfig) {
      toast.error(aiManager.featureNotConfiguredMessage("video_generation"));
      return;
    }

    const scenesWithoutPrompts = scenes.filter(
      (scene) => !(scene.videoPromptZh?.trim() || scene.videoPrompt?.trim()),
    );
    if (scenesWithoutPrompts.length > 0) {
      toast.warning(`还有 ${scenesWithoutPrompts.length} 个分镜没有提示词，将使用默认提示词`);
    }

    const candidates = scenes.filter(
      (scene) => scene.videoStatus === "idle" || scene.videoStatus === "failed",
    );
    if (candidates.length === 0) {
      toast.info("所有分镜已生成或正在生成中");
      return;
    }
    // 1125 人审硬门:未审场景拦在批量外(如实计数,禁假成功)
    const unreviewed = candidates.filter(
      (scene) => !splitSceneImageReviewApproved(scene),
    );
    const scenesToGenerate = candidates.filter(
      (scene) => splitSceneImageReviewApproved(scene),
    );
    if (unreviewed.length > 0) {
      toast.warning(`${unreviewed.length} 个分镜未通过图片人审已拦(卡片上通过后可出片)`);
    }
    if (scenesToGenerate.length === 0) {
      toast.error("所有候选分镜均未通过图片人审——请先逐张通过人审");
      return;
    }

    scope.batch = true;
    syncBusy(scope);
    toast.info(`开始串行生成 ${scenesToGenerate.length} 个视频...每次处理 ${concurrency} 个`);

    let successCount = 0;
    const totalCount = scenesToGenerate.length;
    try {
      for (let index = 0; index < scenesToGenerate.length && isScopeCurrent(scope); index += concurrency) {
        const batch = scenesToGenerate.slice(index, index + concurrency);
        await Promise.all(batch.map(async (scene) => {
          try {
            const result = await runVideoJob(scope, scene.id);
            if (result.ok) successCount += 1;
          } catch (error) {
            if (isScopeCurrent(scope)) console.error(`[SplitScenes] Batch: Scene ${scene.id} video generation failed:`, error);
          }
        }));
      }
    } finally {
      scope.batch = false;
      syncBusy(scope);
    }

    if (!isScopeCurrent(scope)) return;
    if (successCount === totalCount) {
      toast.success("所有视频生成完成！");
    } else if (successCount > 0) {
      toast.info(`${successCount}/${totalCount} 个视频生成完成，${totalCount - successCount} 个失败`);
    } else {
      toast.error(`没有视频生成完成，${totalCount} 个失败`);
    }
  }, [concurrency, getScope, isScopeCurrent, runVideoJob, scenes, syncBusy]);

  const handleGenerateSingleVideo = useCallback(async (sceneId: number) => {
    const scope = getScope();
    if (scope && !scope.batch) await runVideoJob(scope, sceneId);
  }, [getScope, runVideoJob]);

  return { stopVideoGeneration, generateSingleVideo: handleGenerateSingleVideo, generateVideos };
}
