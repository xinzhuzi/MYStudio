import { aiManager } from "@/lib/ai/ai-manager";
import { getMediaType, getStylePrompt } from "@/lib/constants/visual-styles";
import { getCinematographyProfile } from "@/lib/constants/cinematography-profiles";
import { buildVideoPrompt } from "@/lib/generation/prompt-builder";
import { saveVideoToLocal } from "@/lib/media/image-storage";
import { persistSceneImage } from "@/lib/utils/image-persist";
import { convertToHttpUrl, extractLastFrameFromVideo, isContentModerationError } from "@/lib/ai/video-generator";
import { splitSceneImageReviewApproved } from "@/components/panels/director/split-scene-image-review";
import type { DirectorProjectData, DirectorStore, SplitScene } from "@/stores/director/director-store";
import { toast } from "sonner";

type VideoRequestKey = number | "batch";

export function createSClassVideoRequests(
  isProjectCurrent: () => boolean,
  resetCancelled: (sceneId: number) => void,
  setBusy: (busy: boolean) => void,
) {
  const requests = new Map<VideoRequestKey, AbortController>();
  let active = false;
  const canStart = (key: VideoRequestKey) => active && isProjectCurrent() && !requests.has(key);
  const finish = (key: VideoRequestKey, controller: AbortController) => {
    if (requests.get(key) !== controller) return;
    requests.delete(key);
    if (!requests.size) setBusy(false);
  };
  const cancel = (key: VideoRequestKey) => {
    const controller = requests.get(key);
    if (!controller || controller.signal.aborted) return false;
    controller.abort();
    if (typeof key === "number") resetCancelled(key);
    finish(key, controller);
    return true;
  };
  const cancelAll = () => {
    for (const key of requests.keys()) cancel(key);
  };

  return {
    activate: () => {
      active = true;
      return () => {
        active = false;
        cancelAll();
      };
    },
    canStart,
    cancelAll,
    cancelScene: (sceneId: number) => active && isProjectCurrent() && cancel(sceneId),
    begin: (key: VideoRequestKey) => {
      if (!canStart(key)) return;
      const controller = new AbortController();
      requests.set(key, controller);
      if (requests.size === 1) setBusy(true);
      const { signal } = controller;
      return {
        signal,
        isCurrent: () => active && !signal.aborted && requests.get(key) === controller && isProjectCurrent(),
        finish: () => finish(key, controller),
      };
    },
  };
}

export type SClassVideoRequests = ReturnType<typeof createSClassVideoRequests>;

type SClassSingleVideoGenerationOptions = {
  scenes: readonly SplitScene[];
  storyboardConfig: Pick<DirectorProjectData["storyboardConfig"], "aspectRatio" | "videoResolution">;
  projectData: Pick<DirectorProjectData, "cinematographyProfileId"> | null | undefined;
  currentStyleId: string;
  updateSplitSceneVideo: DirectorStore["updateSplitSceneVideo"];
  updateSplitSceneEndFrame: DirectorStore["updateSplitSceneEndFrame"];
  autoSaveVideoToLibrary: (sceneId: number, videoUrl: string, thumbnailUrl?: string, duration?: number) => string;
  getCharacterReferenceImages: (characterIds: string[], variationMap?: Record<string, string>) => string[];
  videoRequests: SClassVideoRequests;
};

export function createSClassSingleVideoGenerator(options: SClassSingleVideoGenerationOptions) {
  return async (sceneId: number) => {
    const scene = options.scenes.find((candidate) => candidate.id === sceneId);
    if (!scene || !options.videoRequests.canStart(sceneId)) return;

    // 1125 人审硬门:分镜图未过人审=不发车(云端 API 零花费)
    if (!splitSceneImageReviewApproved(scene)) {
      options.updateSplitSceneVideo(sceneId, {
        videoStatus: "failed",
        videoProgress: 0,
        videoError: "分镜图未通过人审——请先在卡片上通过图片人审",
      });
      toast.error(`分镜 ${sceneId + 1} 未通过图片人审,禁止出视频`);
      return;
    }

    const featureConfig = aiManager.featureConfig("video_generation");
    if (!featureConfig) {
      toast.error(aiManager.featureNotConfiguredMessage("video_generation"));
      return;
    }
    const platform = featureConfig.platform;
    const model = featureConfig.models?.[0];
    if (!model) {
      toast.error("请先在设置中配置视频生成模型");
      return;
    }
    const videoBaseUrl = featureConfig.baseUrl?.replace(/\/+$/, "");
    if (!videoBaseUrl) {
      toast.error("请先在设置中配置视频生成服务映射");
      return;
    }
    const keyManager = featureConfig.keyManager;
    const apiKey = keyManager.getCurrentKey() || "";
    if (!apiKey) {
      toast.error(`请先配置 ${platform} API Key`);
      return;
    }

    const request = options.videoRequests.begin(sceneId);
    if (!request) return;
    const { signal, isCurrent } = request;
    let acceptsProgress = true;

    try {
      options.updateSplitSceneVideo(sceneId, {
        videoStatus: "uploading",
        videoProgress: 0,
        videoError: null,
        videoUrl: null,
      });

      let firstFrameUrl = scene.imageDataUrl;
      const hasValidHttpUrl = Boolean(scene.imageHttpUrl?.startsWith("http"));
      if (firstFrameUrl && !firstFrameUrl.startsWith("http://") && !firstFrameUrl.startsWith("https://")) {
        if (hasValidHttpUrl && scene.imageSource === "ai-generated") {
          firstFrameUrl = scene.imageHttpUrl || "";
        }
      }
      if (!firstFrameUrl) {
        options.updateSplitSceneVideo(sceneId, { videoStatus: "idle", videoProgress: 0 });
        toast.error(`分镜 ${sceneId + 1} 没有首帧图片，请先生成图片`);
        return;
      }

      const lastFrameUrl = scene.needsEndFrame
        ? scene.endFrameHttpUrl || scene.endFrameImageUrl
        : null;
      const characterRefs = scene.characterIds?.length
        ? options.getCharacterReferenceImages(scene.characterIds, scene.characterVariationMap)
        : [];
      options.updateSplitSceneVideo(sceneId, { videoStatus: "generating", videoProgress: 20 });

      const cinematographyProfile = options.projectData?.cinematographyProfileId
        ? getCinematographyProfile(options.projectData.cinematographyProfileId)
        : undefined;
      const fullPrompt = buildVideoPrompt(scene, cinematographyProfile, {
        styleTokens: [getStylePrompt(options.currentStyleId)],
        aspectRatio: options.storyboardConfig.aspectRatio,
        mediaType: getMediaType(options.currentStyleId),
      });
      const videoDuration = Math.max(4, Math.min(12, scene.duration || 5));

      const normalizeUrl = (url: unknown): string => {
        if (Array.isArray(url)) return typeof url[0] === "string" ? url[0] : "";
        return typeof url === "string" ? url : "";
      };
      const imageWithRoles: Array<{ url: string; role: "first_frame" | "last_frame" }> = [];
      const firstFrameConverted = await convertToHttpUrl(normalizeUrl(firstFrameUrl));
      if (!isCurrent()) return;
      if (!firstFrameConverted) throw new Error("无法获取首帧图片的 HTTP URL，请重新生成图片");
      imageWithRoles.push({ url: firstFrameConverted, role: "first_frame" });
      if (lastFrameUrl) {
        const lastFrameConverted = await convertToHttpUrl(normalizeUrl(lastFrameUrl));
        if (!isCurrent()) return;
        if (lastFrameConverted) imageWithRoles.push({ url: lastFrameConverted, role: "last_frame" });
      }
      if (characterRefs.length > 0) {
      }

      const videoArgs = [
        apiKey,
        fullPrompt,
        videoDuration,
        options.storyboardConfig.aspectRatio,
        imageWithRoles,
        (progress: number) => {
          if (acceptsProgress && isCurrent()) options.updateSplitSceneVideo(sceneId, { videoProgress: progress });
        },
        keyManager,
        platform,
        options.storyboardConfig.videoResolution as "480p" | "720p" | "1080p" | undefined,
      ] satisfies Parameters<typeof aiManager.video>;
      const videoUrl = await aiManager.video(...videoArgs, undefined, undefined, undefined, undefined, signal);
      acceptsProgress = false;
      if (!isCurrent()) return;

      let finalVideoUrl = videoUrl;
      try {
        finalVideoUrl = await saveVideoToLocal(videoUrl, `scene_${sceneId + 1}_${Date.now()}.mp4`);
      } catch (error) {
        if (!isCurrent()) return;
        console.warn("[SClassScenes] Failed to save video locally, using URL:", error);
      }

      if (!isCurrent()) return;
      const mediaId = options.autoSaveVideoToLibrary(sceneId, finalVideoUrl, scene.imageDataUrl, videoDuration);
      options.updateSplitSceneVideo(sceneId, {
        videoStatus: "completed",
        videoProgress: 100,
        videoUrl: finalVideoUrl,
        videoMediaId: mediaId,
      });
      toast.success(`分镜 ${sceneId + 1} 视频生成完成，已保存到素材库`);

      const currentScene = options.scenes.find((candidate) => candidate.id === sceneId);
      if (currentScene?.needsEndFrame && !currentScene.endFrameImageUrl) {
        try {
          const lastFrameBase64 = await extractLastFrameFromVideo(finalVideoUrl, 0.1);
          if (lastFrameBase64 && isCurrent()) {
            const persisted = await persistSceneImage(lastFrameBase64, sceneId, "end");
            if (!isCurrent()) return;
            options.updateSplitSceneEndFrame(sceneId, persisted.localPath, "video-extracted", persisted.httpUrl || undefined);
          }
        } catch (error) {
          if (isCurrent()) console.warn("[SClassScenes] Error during frame extraction:", error);
        }
      }
    } catch (error) {
      const err = error as Error;
      if (!isCurrent()) return;
      if (err.name === "AbortError") {
        options.videoRequests.cancelScene(sceneId);
        return;
      }
      if (isContentModerationError(err)) {
        options.updateSplitSceneVideo(sceneId, {
          videoStatus: "failed",
          videoProgress: 0,
          videoError: `MODERATION_SKIPPED:${err.message}`,
        });
        toast.warning(`分镜 ${sceneId + 1} 因内容审核跳过`);
      } else {
        options.updateSplitSceneVideo(sceneId, {
          videoStatus: "failed",
          videoProgress: 0,
          videoError: err.message,
        });
        toast.error(`分镜 ${sceneId + 1} 生成失败: ${err.message}`);
      }
    } finally {
      request.finish();
    }
  };
}
