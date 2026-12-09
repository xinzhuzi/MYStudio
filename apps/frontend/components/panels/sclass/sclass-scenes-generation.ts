/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * S-Class 分镜生成动作钩子——单图/九宫格合并/尾帧三块生成工厂接线。
 * 08-31 file-size-reduction 专批拆出,处理器体逐字保留;
 * 闭包引用经 ctx 注入(目录=原 deps 数组+通读核验);any 为迁移期务实妥协。
 */
import { useMemo, useCallback, useLayoutEffect, useState } from "react";
import { toast } from "sonner";
import { aiManager } from "@/lib/ai/ai-manager";
import { waitForAbortableDelay } from "@/lib/storyboard/image-task-transport";
import { readImageAsBase64 } from '@/lib/media/image-storage';
import { persistSceneImage } from "@/lib/utils/image-persist";
import { normalizeStoryboardReferenceImages } from "@/components/features/storyboard/storyboard-reference-image-normalizer";
import { collectMergedFrameReferenceImages } from "@/components/features/storyboard/storyboard-merged-reference-utils";
import { runStoryboardMergedPages } from "@/components/features/storyboard/storyboard-merged-page-controller";
import { createStoryboardSingleImageGenerator } from "@/components/features/storyboard/storyboard-single-image-generation";
import { createSClassMergedPageGenerator } from "./sclass-merged-page-generation";
import { createSClassEndFrameGenerator } from "./sclass-end-frame-generation";
import type { DirectorStore, SplitScene } from "@/stores/director/director-store-types";
import {
  buildMergedFrameTasks,
  isStoryboardSceneCompleted,
  paginateMergedFrameTasks,
  type MergedFrameTask as GridTask,
} from "@/components/features/storyboard/storyboard-merged-grid-utils";

type FrameRole = "first" | "end";
type FrameRequest = {
  role: FrameRole;
  sceneId: number;
  controller: AbortController;
  started: boolean;
};
type FrameRequestOptions = {
  assertCurrent: () => void;
  guard: <Args extends unknown[], R>(write: (...args: Args) => R) => (...args: Args) => R;
  createAbortController: () => AbortController;
  setGenerating: (generating: boolean) => void;
};

export function useSClassScenesGeneration(ctx: {
  splitScenes: SplitScene[];
  storyboardConfig: any;
  storyboardImage: any;
  defaultAspectRatio: any;
  defaultResolution: any;
  currentStyleId: any;
  getStylePrompt: any;
  getStyleNegativePrompt: any;
  getCharacterReferenceImages: any;
  updateSplitSceneImage: DirectorStore["updateSplitSceneImage"];
  updateSplitSceneImageStatus: DirectorStore["updateSplitSceneImageStatus"];
  updateSplitSceneEndFrame: DirectorStore["updateSplitSceneEndFrame"];
  updateSplitSceneEndFrameStatus: DirectorStore["updateSplitSceneEndFrameStatus"];
  autoSaveImageToLibrary: (sceneId: number, localPath: string) => unknown;
  isFrameScopeCurrent: (projectId: string) => boolean;
  resetCancelledFrame: (projectId: string, role: FrameRole, sceneId: number) => void;
  setIsMergedRunning: any;
  startMergedGeneration: any;
  finishMergedGeneration: any;
  mergedAbortRef: any;
  getImageFolderId: any;
  mediaProjectId: string | undefined;
  addMediaFromUrl: any;
  setLastGridImage: any;
}) {
  const {
    splitScenes,
    storyboardConfig,
    storyboardImage,
    defaultAspectRatio,
    defaultResolution,
    currentStyleId,
    getStylePrompt,
    getStyleNegativePrompt,
    getCharacterReferenceImages,
    updateSplitSceneImage,
    updateSplitSceneImageStatus,
    updateSplitSceneEndFrame,
    updateSplitSceneEndFrameStatus,
    autoSaveImageToLibrary,
    isFrameScopeCurrent,
    resetCancelledFrame,
    setIsMergedRunning,
    startMergedGeneration,
    finishMergedGeneration,
    mergedAbortRef,
    getImageFolderId,
    mediaProjectId,
    addMediaFromUrl,
    setLastGridImage,
  } = ctx;

  const frameScope = useMemo(() => ({
    projectId: mediaProjectId,
    active: false,
    requests: new Map<string, FrameRequest>(),
  }), [mediaProjectId]);
  const [busyFrameScope, setBusyFrameScope] = useState<typeof frameScope | null>(null);

  useLayoutEffect(() => {
    frameScope.active = true;
    return () => {
      frameScope.active = false;
      for (const request of frameScope.requests.values()) {
        request.controller.abort();
        if (request.started && frameScope.projectId) {
          resetCancelledFrame(frameScope.projectId, request.role, request.sceneId);
        }
      }
      frameScope.requests.clear();
    };
  }, [frameScope, resetCancelledFrame]);

  const runFrameRequest = useCallback(async (
    role: FrameRole,
    sceneId: number,
    generate: (options: FrameRequestOptions) => Promise<void>,
  ) => {
    const { projectId, requests } = frameScope;
    const key = `${role}:${sceneId}`;
    if (!projectId || !frameScope.active || !isFrameScopeCurrent(projectId) || requests.has(key)) return;

    const controller = new AbortController();
    const request: FrameRequest = { role, sceneId, controller, started: false };
    requests.set(key, request);
    const ownsRequest = () => frameScope.active && requests.get(key) === request
      && !controller.signal.aborted && isFrameScopeCurrent(projectId);
    const assertCurrent = () => {
      if (!ownsRequest()) throw new DOMException("Aborted", "AbortError");
    };
    // Shared factories call these callbacks after awaits, including persistence.
    // Throwing also skips their subsequent library save and success notification.
    const guard: FrameRequestOptions["guard"] = (write) => (...args) => {
      assertCurrent();
      return write(...args);
    };

    try {
      await generate({
        assertCurrent,
        guard,
        createAbortController: () => controller,
        setGenerating: (generating) => {
          if (!generating) return;
          request.started = true;
          setBusyFrameScope(frameScope);
        },
      });
    } catch (error) {
      if (ownsRequest()) throw error;
    } finally {
      if (ownsRequest()) {
        requests.delete(key);
        if (!requests.size) setBusyFrameScope(null);
      }
    }
  }, [frameScope, isFrameScopeCurrent]);

  const stopFrameGeneration = useCallback((role: FrameRole, sceneId: number) => {
    const { projectId, requests } = frameScope;
    if (!projectId || !frameScope.active || !isFrameScopeCurrent(projectId)) return false;
    const key = `${role}:${sceneId}`;
    const request = requests.get(key);
    if (!request) return false;
    requests.delete(key);
    request.controller.abort();
    if (request.started) resetCancelledFrame(projectId, role, sceneId);
    if (!requests.size) setBusyFrameScope(null);
    return true;
  }, [frameScope, isFrameScopeCurrent, resetCancelledFrame]);

  // 单图传输由共享控制器负责，S-Class 只提供提示词和参考图适配器。
  const handleGenerateSingleImage = useCallback(
    (sceneId: number) => runFrameRequest("first", sceneId, ({ assertCurrent, guard, createAbortController, setGenerating }) => createStoryboardSingleImageGenerator({
      getScene: (sceneId) => splitScenes.find((scene) => scene.id === sceneId),
      aspectRatio: storyboardConfig.aspectRatio || defaultAspectRatio,
      resolution: storyboardConfig.resolution || defaultResolution,
      prepareRequest: async ({ scene, promptToUse }) => {
        const stylePrompt = getStylePrompt(currentStyleId);
        const prompt = stylePrompt ? `${promptToUse}. Style: ${stylePrompt}` : promptToUse;
        const referenceImages: string[] = [];
        if (scene.sceneReferenceImage) referenceImages.push(scene.sceneReferenceImage);
        if (scene.characterIds?.length) {
          referenceImages.push(...getCharacterReferenceImages(scene.characterIds, scene.characterVariationMap));
        } else if (storyboardConfig.characterReferenceImages?.length) {
          referenceImages.push(...storyboardConfig.characterReferenceImages);
        }
        if (storyboardImage) referenceImages.push(storyboardImage);
        const processedReferences = await normalizeStoryboardReferenceImages(referenceImages, {
          readLocalImage: readImageAsBase64,
          max: 14,
          onReadError: (url, error) => console.warn('[SplitScenes] Failed to read local image:', url, error),
        });
        assertCurrent();
        return { prompt, referenceImages: processedReferences };
      },
      updateStatus: guard(updateSplitSceneImageStatus),
      updateImage: guard(updateSplitSceneImage),
      autoSaveImage: guard(autoSaveImageToLibrary),
      createAbortController,
      setGenerating,
    })(sceneId)),
    [
      splitScenes,
      storyboardConfig,
      storyboardImage,
      defaultAspectRatio,
      defaultResolution,
      currentStyleId,
      getStylePrompt,
      updateSplitSceneImage,
      updateSplitSceneImageStatus,
      autoSaveImageToLibrary,
      getCharacterReferenceImages,
      runFrameRequest,
    ],
  );

  // Shared merged-grid prompt rules live in storyboard-merged-grid-utils.
 
  const handleMergedGenerate = useCallback(async (mode: 'first'|'last'|'both', strategy: 'cluster'|'minimal'|'none' = 'cluster', _exemplar: boolean = true) => {
    if (splitScenes.length === 0) {
      toast.error('没有可生成的分镜');
      return;
    }

    // 获取图像生成能力 - 使用服务映射配置
    const featureConfig = aiManager.featureConfig('character_generation');
    if (!featureConfig) {
      toast.error('请先在设置中配置图片生成服务映射');
      return;
    }
    
    const keyManager = featureConfig.keyManager;
    const apiKey = keyManager.getCurrentKey() || '';
    if (!apiKey) {
      toast.error('请先在设置中配置图片生成服务映射');
      return;
    }
    const model = featureConfig.models?.[0];
    if (!model) {
      toast.error('请先在设置中配置图片生成模型');
      return;
    }
    const imageBaseUrl = featureConfig.baseUrl?.replace(/\/+$/, '');
    if (!imageBaseUrl) {
      toast.error('请先在设置中配置图片生成服务映射');
      return;
    }
    

    setIsMergedRunning(true);
    const mergedSignal = startMergedGeneration();

    const aspect = storyboardConfig.aspectRatio || defaultAspectRatio;
    // 始终使用 getStylePrompt 获取完整风格提示词（保证有默认值，即使 styleTokens 为空）
    const fullStylePrompt = getStylePrompt(currentStyleId);
    const fullStyleNegative = getStyleNegativePrompt(currentStyleId);

    // === 统一任务列表方案：支持混合九宫格 ===
    const tasks = buildMergedFrameTasks(splitScenes, mode);

    // 检查是否有需要生成的
    if (tasks.length === 0) {
      toast.info('所有分镜已生成完成，无需重复生成');
      finishMergedGeneration(mergedSignal);
      setIsMergedRunning(false);
      return;
    }

    // 统计信息
    const firstCount = tasks.filter(t => t.type === 'first').length;
    const endCount = tasks.filter(t => t.type === 'end').length;
    const parts: string[] = [];
    if (firstCount > 0) parts.push(`${firstCount}个首帧`);
    if (endCount > 0) parts.push(`${endCount}个尾帧`);
    const completedCount = splitScenes.filter(isStoryboardSceneCompleted).length;
    const skipInfo = completedCount > 0 ? `（跳过${completedCount}个已完成视频）` : '';
    toast.info(`开始九宫格合并生成：${parts.join('、')}${skipInfo}`);

    const taskPages = paginateMergedFrameTasks(tasks);

    const generateGridAndSlice = createSClassMergedPageGenerator({
      aspect,
      fullStylePrompt,
      fullStyleNegative,
      model,
      apiKey,
      imageBaseUrl,
      resolution: storyboardConfig.resolution || defaultResolution,
      keyManager,
      signal: mergedSignal,
      updateFirstFrameStatus: updateSplitSceneImageStatus,
      updateEndFrameStatus: updateSplitSceneEndFrameStatus,
      folderId: getImageFolderId,
      projectId: mediaProjectId,
      persistImage: persistSceneImage,
      updateFirstFrame: updateSplitSceneImage,
      updateEndFrame: updateSplitSceneEndFrame,
      addMedia: addMediaFromUrl,
      setLastGridImage,
      readImage: readImageAsBase64,
    });

    // 辅助：重置一页中所有任务的状态为 failed
    const resetPageTasksToError = (pageTasks: GridTask[], errorMsg: string) => {
      for (const task of pageTasks) {
        if (task.type === 'end') {
          updateSplitSceneEndFrameStatus(task.scene.id, { endFrameStatus: 'failed', endFrameProgress: 0, endFrameError: errorMsg });
        } else {
          updateSplitSceneImageStatus(task.scene.id, { imageStatus: 'failed', imageProgress: 0, imageError: errorMsg });
        }
      }
    };

    await runStoryboardMergedPages({
      pages: taskPages,
      signal: mergedSignal,
      isAborted: () => mergedAbortRef.current,
      getTaskType: (task) => task.type,
      collectReferences: (pageTasks) => collectMergedFrameReferenceImages(pageTasks, {
        strategy,
        getCharacterReferenceImages,
      }),
      generatePage: generateGridAndSlice,
      resetPageTasksToError,
      waitForRetry: waitForAbortableDelay,
      finish: finishMergedGeneration,
      setRunning: setIsMergedRunning,
      notify: toast,
    });
// eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    splitScenes,
    storyboardConfig,
    defaultAspectRatio,
    defaultResolution,
    currentStyleId,
    mediaProjectId,
    getImageFolderId,
    persistSceneImage,
    addMediaFromUrl,
    getCharacterReferenceImages,
    readImageAsBase64,
    setLastGridImage,
    mergedAbortRef,
    setIsMergedRunning,
    updateSplitSceneImage,
    updateSplitSceneImageStatus,
    updateSplitSceneEndFrame,
    updateSplitSceneEndFrameStatus,
    startMergedGeneration,
    finishMergedGeneration,
    getStylePrompt,
    getStyleNegativePrompt,
  ]);

  // Generate end frame image for a single scene using image API
  const handleGenerateEndFrameImage = useCallback(
    (sceneId: number) => runFrameRequest("end", sceneId, ({ guard, createAbortController, setGenerating }) => createSClassEndFrameGenerator({
      getScene: (sceneId) => splitScenes.find((scene) => scene.id === sceneId),
      currentStyleId,
      aspectRatio: storyboardConfig.aspectRatio || defaultAspectRatio,
      resolution: storyboardConfig.resolution || defaultResolution,
      readImage: readImageAsBase64,
      getCharacterReferenceImages,
      updateStatus: guard(updateSplitSceneEndFrameStatus),
      updateEndFrame: guard(updateSplitSceneEndFrame),
      createAbortController,
      setGenerating,
      folderId: guard(getImageFolderId),
      projectId: mediaProjectId,
      addMedia: guard(addMediaFromUrl),
    })(sceneId)),
    [
      splitScenes,
      currentStyleId,
      storyboardConfig.aspectRatio,
      storyboardConfig.resolution,
      defaultAspectRatio,
      defaultResolution,
      getCharacterReferenceImages,
      updateSplitSceneEndFrameStatus,
      updateSplitSceneEndFrame,
      getImageFolderId,
      mediaProjectId,
      addMediaFromUrl,
      runFrameRequest,
    ],
  );

  return {
    handleGenerateSingleImage,
    handleMergedGenerate,
    handleGenerateEndFrameImage,
    stopFrameGeneration,
    isFrameGenerating: busyFrameScope === frameScope,
  };
}
