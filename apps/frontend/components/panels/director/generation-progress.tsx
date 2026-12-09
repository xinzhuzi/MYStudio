// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * Generation Progress Component
 * Shows overall generation progress and controls
 */

import { useDirectorStore, useIsGenerating, useOverallProgress, useActiveDirectorProject } from "@/stores/director/director-store";
import { Button } from "@/components/ui/button";
import { 
 
  StopCircle,
  CheckCircle2,
  AlertCircle,
  Clock,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useMemo, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { aiManager } from "@/lib/ai/ai-manager";
import type { EventHandlers } from "@/lib/ai/core";
import { useAPIConfigStore } from "@/stores/ai/api-config-store";
import { useProjectStore } from "@/stores/project/project-store";
import { toast } from "sonner";

export function GenerationProgress() {
  // Get current project data
  const projectData = useActiveDirectorProject();
  const screenplay = projectData?.screenplay || null;
  const screenplayStatus = projectData?.screenplayStatus || 'idle';
  const projectId = useProjectStore((state) => state.activeProjectId);
  
  const { 
    sceneProgress,
    config,
    cancelAll,
    onSceneProgressUpdate,
    onSceneImageCompleted,
    onSceneCompleted,
    onSceneFailed,
    onAllImagesCompleted,
    onAllCompleted,
    setScreenplayError,
  } = useDirectorStore();

  const isGenerating = useIsGenerating();
 
  useOverallProgress();

  // Get API keys from config store
  const apiKeys = useAPIConfigStore((state) => state.apiKeys);

  // Calculate overall progress
  const overallProgress = useMemo(() => {
    if (!screenplay?.scenes.length) return { completed: 0, failed: 0, total: 0, percent: 0 };
    
    const total = screenplay.scenes.length;
    let completed = 0;
    let failed = 0;
    let progressSum = 0;

    screenplay.scenes.forEach((scene) => {
      const progress = sceneProgress.get(scene.sceneId);
      if (progress) {
        if (progress.status === "completed") {
          completed++;
          progressSum += 100;
        } else if (progress.status === "failed") {
          failed++;
        } else {
          progressSum += progress.progress;
        }
      }
    });

    return {
      completed,
      failed,
      total,
      percent: Math.round(progressSum / total),
    };
  }, [screenplay, sceneProgress]);

  // Status counts for display
  const statusCounts = useMemo(() => {
    const counts = { pending: 0, generating: 0, completed: 0, failed: 0 };
    
    if (!screenplay?.scenes) return counts;

    screenplay.scenes.forEach((scene) => {
      const progress = sceneProgress.get(scene.sceneId);
      const status = progress?.status || "pending";
      counts[status]++;
    });

    return counts;
  }, [screenplay, sceneProgress]);

  const isImageMode = screenplayStatus === 'generating_images';
  const shouldGenerate = isImageMode || screenplayStatus === 'generating_videos';
  const runRef = useRef<AbortController | null>(null);
  const screenplayId = screenplay?.id;
  const ownsDirectorState = useCallback(() => {
    const state = useDirectorStore.getState();
    const current = projectId ? state.projects[projectId] : undefined;
    return shouldGenerate && state.activeProjectId === projectId
      && current?.screenplay?.id === screenplayId && current?.screenplayStatus === screenplayStatus;
  }, [projectId, screenplayId, screenplayStatus, shouldGenerate]);

  const abortOwnedRun = useCallback(() => {
    const run = runRef.current;
    runRef.current = null;
    run?.abort();
    return !!run;
  }, []);

  useLayoutEffect(() => {
    const dispose = () => {
      if (abortOwnedRun() && ownsDirectorState()) cancelAll();
    };
    const unsubscribe = useProjectStore.subscribe((state) => {
      if (state.activeProjectId !== projectId) dispose();
    });
    return () => {
      unsubscribe();
      dispose();
    };
  }, [abortOwnedRun, cancelAll, ownsDirectorState, projectId]);

  const handleStartGeneration = useCallback(async () => {
    if (!projectId || !screenplay || runRef.current || !ownsDirectorState()) return;
    const run = new AbortController();
    runRef.current = run;
    const isCurrent = () => runRef.current === run && !run.signal.aborted
      && useProjectStore.getState().activeProjectId === projectId && ownsDirectorState();
    const reportError = (message: string) => {
      if (!isCurrent()) return;
      abortOwnedRun();
      setScreenplayError(message);
      toast.error(`启动生成失败：${message}`);
    };

    try {
      const workerBridge = await aiManager.initWorker();
      if (!isCurrent()) return;

      const handlers: EventHandlers = {
        SCENE_PROGRESS: (event) => onSceneProgressUpdate(event.sceneId, event.progress),
        SCENE_FAILED: (event) => onSceneFailed(event.sceneId, event.error),
        WORKER_ERROR: (event) => reportError(event.message),
        ...(isImageMode ? {
          SCENE_IMAGE_COMPLETED: (event) => onSceneImageCompleted(event.sceneId, event.imageUrl),
          ALL_IMAGES_COMPLETED: (event) => {
            if (event.error) reportError(event.error);
            else onAllImagesCompleted();
          },
        } : {
          SCENE_COMPLETED: (event) => {
            if (event.mediaId) onSceneCompleted(event.sceneId, event.mediaId);
          },
          ALL_SCENES_COMPLETED: () => onAllCompleted(),
        }),
      };
      const options = { signal: run.signal, projectId, handlers, isCurrent };
      const execConfig = { ...config, apiKeys: { ...apiKeys }, imageOnly: isImageMode };
      if (isImageMode) {
        await workerBridge.executeScreenplayImages(screenplay, execConfig, options);
      } else {
        await workerBridge.executeScreenplayVideos(screenplay, execConfig, options);
      }
    } catch (error) {
      if (!isCurrent()) return;
      console.error('[GenerationProgress] Failed to start generation:', error);
      reportError(error instanceof Error ? error.message : String(error));
    }
  }, [abortOwnedRun, ownsDirectorState, screenplay, projectId, config, apiKeys, isImageMode, onSceneProgressUpdate, onSceneImageCompleted, onSceneCompleted, onSceneFailed, onAllImagesCompleted, onAllCompleted, setScreenplayError]);

  const handleCancelGeneration = useCallback(() => {
    if (useProjectStore.getState().activeProjectId !== projectId || !ownsDirectorState()) return;
    abortOwnedRun();
    cancelAll();
  }, [abortOwnedRun, cancelAll, ownsDirectorState, projectId]);

  // Auto-start generation when component mounts and all scenes are pending
  useEffect(() => {
    if (!screenplay) return;
    
    // Check if all scenes are still pending (haven't started yet)
    const allPending = screenplay.scenes.every((scene) => {
      const progress = sceneProgress.get(scene.sceneId);
      return !progress || progress.status === 'pending';
    });
    
    if (!allPending) return;
    let disposed = false;
    // Do not start a run during StrictMode's synchronous effect rehearsal.
    queueMicrotask(() => {
      if (!disposed) void handleStartGeneration();
    });
    return () => { disposed = true; };
  }, [screenplay, sceneProgress, handleStartGeneration]);

  if (!screenplay) return null;

 
  const isComplete = overallProgress.completed === overallProgress.total;

  return (
    <div className="border-t p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h3 className="font-medium text-sm">生成进度</h3>
        <span className="text-sm text-muted-foreground">
          {overallProgress.completed} / {overallProgress.total} 场景
        </span>
      </div>

      {/* Progress bar */}
      <div className="space-y-2">
        <div className="h-2 bg-muted rounded-full overflow-hidden">
          <div
            className={cn(
              "h-full transition-all duration-500 ease-out",
              isComplete ? "bg-success" : "bg-primary"
            )}
            style={{ width: `${overallProgress.percent}%` }}
          />
        </div>

        {/* Status breakdown */}
        <div className="flex items-center gap-4 text-xs">
          {statusCounts.completed > 0 && (
            <span className="flex items-center gap-1 text-success">
              <CheckCircle2 className="h-3 w-3" />
              {statusCounts.completed} 完成
            </span>
          )}
          {statusCounts.generating > 0 && (
            <span className="flex items-center gap-1 text-primary">
              <Loader2 className="h-3 w-3 animate-spin" />
              {statusCounts.generating} 生成中
            </span>
          )}
          {statusCounts.pending > 0 && (
            <span className="flex items-center gap-1 text-muted-foreground">
              <Clock className="h-3 w-3" />
              {statusCounts.pending} 等待
            </span>
          )}
          {statusCounts.failed > 0 && (
            <span className="flex items-center gap-1 text-destructive">
              <AlertCircle className="h-3 w-3" />
              {statusCounts.failed} 失败
            </span>
          )}
        </div>
      </div>

      {/* Estimated time */}
      {isGenerating && !isComplete && (
        <p className="text-xs text-muted-foreground text-center">
          预计剩余时间: {estimateRemainingTime(overallProgress.total - overallProgress.completed)}
        </p>
      )}

      {isGenerating && !isComplete && (
        <Button
          variant="destructive"
          onClick={handleCancelGeneration}
          className="w-full"
        >
          <StopCircle className="h-4 w-4 mr-2" />
          取消生成
        </Button>
      )}
    </div>
  );
}

// Estimate remaining time based on pending scenes
function estimateRemainingTime(pendingScenes: number): string {
  // Rough estimate: ~2 min per scene (image + video generation)
  const minutes = pendingScenes * 2;
  
  if (minutes < 1) return "不到 1 分钟";
  if (minutes < 60) return `约 ${minutes} 分钟`;
  
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `约 ${hours} 小时 ${remainingMinutes} 分钟`;
}
