// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * Export View - Timeline visualization and export
 * Based on CineGen-AI StageExport.tsx
 */

import { useState, useCallback } from "react";
import { useActiveScriptProject } from "@/stores/script/script-store";
import { useActiveDirectorProject } from "@/stores/director/director-store";
import { useProjectStore } from "@/stores/project/project-store";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Film,
  Download,
  Share2,
 
  Layers,
  Clock,
  CheckCircle,
  BarChart3,
  Loader2,
  FolderOpen,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  exportDirectorToFolder,
  exportDirectorFiles,
  getDirectorExportStats,
  exportProjectToFolder,
  exportProjectFiles,
  getExportStats,
  type ExportProgress,
} from "@/lib/script/export-service";
import { toast } from "sonner";

export function ExportView() {
  const { activeProject } = useProjectStore();
  const scriptProject = useActiveScriptProject();
  const directorProject = useActiveDirectorProject();

  // Export state
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);

// eslint-disable-next-line react-hooks/exhaustive-deps
  const shots = scriptProject?.shots || [];
// eslint-disable-next-line react-hooks/exhaustive-deps
  const splitScenes = directorProject?.splitScenes || [];
  const scriptData = scriptProject?.scriptData;
  const targetDuration = scriptProject?.targetDuration || "60s";
  const projectName = (scriptData?.title || activeProject?.name || '未命名项目').replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_');

  // === 进度计算：合并 Script shots 和 Director splitScenes 的状态 ===
  const hasSplitScenes = splitScenes.length > 0;

  // Director stats
  const directorStats = hasSplitScenes ? getDirectorExportStats(splitScenes) : null;
  const directorCompleted = directorStats?.videosReady || 0;
  const directorWithImage = directorStats?.imagesReady || 0;

  // Script stats
  const scriptStats = !hasSplitScenes && shots.length > 0 ? getExportStats(shots) : null;
  const scriptCompleted = scriptStats ? shots.filter((shot) =>
    (shot.imageStatus === "completed" && shot.imageUrl) ||
    (shot.videoStatus === "completed" && shot.videoUrl)
  ).length : 0;

  const totalItems = hasSplitScenes ? splitScenes.length : shots.length;
  const completedItems = hasSplitScenes ? directorCompleted : scriptCompleted;
  const imageReadyItems = hasSplitScenes ? directorWithImage : (scriptStats?.imagesReady || 0);
  const progress = totalItems > 0 ? Math.min(100, Math.floor((completedItems / totalItems) * 100)) : 0;

  // Can export: any assets available
  const canExport = hasSplitScenes
    ? (directorStats?.canExport || false)
    : (scriptStats?.canExport || false);

  // 估算时长
  const estimatedDuration = hasSplitScenes
    ? splitScenes.reduce((acc, s) => acc + (s.duration || 5), 0)
    : shots.reduce((acc, s) => acc + (s.duration || 3), 0);

  // === Export handlers ===
  const handleExportToFolder = useCallback(async () => {
    if (isExporting) return;
    setIsExporting(true);
    setExportProgress({ current: 0, total: 0, message: '准备导出...' });

    try {
      if (hasSplitScenes) {
        const success = await exportDirectorToFolder(
          {
            projectName,
            scenes: splitScenes,
            includeImages: true,
            includeVideos: true,
            includeEndFrames: true,
          },
          (p) => setExportProgress(p)
        );
        if (success) toast.success('导出完成！');
      } else if (scriptData) {
        const success = await exportProjectToFolder(
          {
            projectName,
            scriptData,
            shots,
            targetDuration,
            includeImages: true,
            includeVideos: true,
            format: 'folder',
          },
          (p) => setExportProgress(p)
        );
        if (success) toast.success('导出完成！');
      } else {
        toast.error('没有可导出的数据');
      }
    } catch (error) {
      toast.error(`导出失败: ${(error as Error).message}`);
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  }, [isExporting, hasSplitScenes, splitScenes, scriptData, shots, targetDuration, projectName]);

  const handleDownloadFiles = useCallback(async () => {
    if (isExporting) return;
    const hasDownloads = hasSplitScenes
      ? splitScenes.some((scene) => scene.imageDataUrl || scene.imageHttpUrl || scene.videoUrl || scene.endFrameImageUrl)
      : !!scriptData && shots.some((shot) => shot.imageUrl || shot.videoUrl);
    if (!hasDownloads) {
      toast.error("暂无可下载的成片或分镜文件");
      return;
    }
    setIsExporting(true);
    setExportProgress({ current: 0, total: 0, message: '准备下载...' });

    try {
      if (hasSplitScenes) {
        await exportDirectorFiles(
          {
            projectName,
            scenes: splitScenes,
            includeImages: true,
            includeVideos: true,
            includeEndFrames: true,
          },
          (p) => setExportProgress(p)
        );
      } else if (scriptData) {
        await exportProjectFiles(
          {
            projectName,
            scriptData,
            shots,
            targetDuration,
            includeImages: true,
            includeVideos: true,
            format: 'folder',
          },
          (p) => setExportProgress(p)
        );
      }
      toast.success('下载完成！');
    } catch (error) {
      toast.error(`下载失败: ${(error as Error).message}`);
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  }, [isExporting, hasSplitScenes, splitScenes, scriptData, shots, targetDuration, projectName]);

  return (
    <div className="studio-workspace studio-workspace-export flex flex-col h-full bg-background overflow-hidden">
      {/* Header */}
      <div className="h-16 border-b border-border/70 bg-card/70 backdrop-blur-md px-6 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-4">
          <h2 className="text-lg font-bold text-foreground flex items-center gap-3">
            <Film className="w-5 h-5 text-primary" />
            成片与导出
            <span className="text-xs text-muted-foreground font-mono font-normal uppercase tracking-wider bg-muted/60 border border-border/50 px-2 py-0.5 rounded">
              渲染与导出
            </span>
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-mono tracking-wider text-muted-foreground bg-muted/60 border border-border/70 px-2.5 py-1 rounded-full">
            <span className={cn(
              "h-2 w-2 rounded-full",
              progress === 100 ? "bg-success ring-2 ring-success/30" : "bg-primary animate-pulse",
            )} />
            状态: {progress === 100 ? "已完成" : "进行中"}
          </span>
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-8 md:p-12">
          <div className="max-w-6xl mx-auto space-y-8">
            {/* Main Status Panel */}
            <div className="bg-card border border-border rounded-xl p-8 relative overflow-hidden">
              {/* Background Decoration */}
              <div className="absolute top-0 right-0 p-48 bg-primary/5 blur-[120px] rounded-full pointer-events-none" />
              <div className="absolute bottom-0 left-0 p-32 bg-success/5 blur-[100px] rounded-full pointer-events-none" />

              <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-10 relative z-10 gap-6">
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <h3 className="text-2xl md:text-3xl font-bold text-foreground tracking-tight">
                      {scriptData?.title || activeProject?.name || "未命名项目"}
                    </h3>
                    <span className="px-2 py-0.5 bg-muted border border-border text-muted-foreground text-[10px] rounded uppercase font-mono tracking-wider">
                      主序列
                    </span>
                  </div>
                  <div className="flex items-center gap-6 mt-3">
                    <div className="flex flex-col">
                      <span className="text-[9px] text-muted-foreground uppercase tracking-widest font-bold mb-0.5">
                        {hasSplitScenes ? '分镜数' : '镜头数'}
                      </span>
                      <span className="text-sm font-mono text-foreground/80">{totalItems}</span>
                    </div>
                    <div className="w-px h-6 bg-border" />
                    <div className="flex flex-col">
                      <span className="text-[9px] text-muted-foreground uppercase tracking-widest font-bold mb-0.5">
                        预估时长
                      </span>
                      <span className="text-sm font-mono text-foreground/80">~{estimatedDuration}s</span>
                    </div>
                    <div className="w-px h-6 bg-border" />
                    <div className="flex flex-col">
                      <span className="text-[9px] text-muted-foreground uppercase tracking-widest font-bold mb-0.5">
                        目标时长
                      </span>
                      <span className="text-sm font-mono text-foreground/80">{targetDuration}</span>
                    </div>
                  </div>
                </div>

                <div className="text-right bg-muted/50 p-4 rounded-lg border border-border backdrop-blur-sm min-w-[160px]">
                  <div className="flex items-baseline justify-end gap-1 mb-1">
                    <span className="text-3xl font-mono font-bold text-primary">{progress}</span>
                    <span className="text-sm text-muted-foreground">%</span>
                  </div>
                  <div className="text-[10px] text-muted-foreground uppercase tracking-widest flex items-center justify-end gap-2">
                    {progress === 100 ? (
                      <CheckCircle className="w-3 h-3 text-success" />
                    ) : (
                      <BarChart3 className="w-3 h-3" />
                    )}
                    渲染状态
                  </div>
                </div>
              </div>

              {/* Timeline Visualizer Strip */}
              <div className="mb-10">
                <div className="flex justify-between text-[10px] text-muted-foreground font-mono uppercase tracking-widest mb-2 px-1">
                  <span>序列图{hasSplitScenes ? '（导演）' : ''}</span>
                  <span>TC 00:00:00:00</span>
                </div>
                <TooltipProvider>
                <div className="h-20 bg-muted/30 rounded-lg border border-border flex items-center px-2 gap-1 overflow-x-auto scrollbar-thin relative">
                  {totalItems === 0 ? (
                    <div className="w-full flex items-center justify-center text-muted-foreground/50 text-xs font-mono uppercase tracking-widest">
                      <Film className="w-4 h-4 mr-2" />
                      暂无可用镜头
                    </div>
                  ) : hasSplitScenes ? (
                    splitScenes.map((scene, idx) => {
                      const hasImage = scene.imageStatus === 'completed' && !!(scene.imageDataUrl || scene.imageHttpUrl);
                      const hasVideo = scene.videoStatus === 'completed' && !!scene.videoUrl;
                      return (
                        <Tooltip key={scene.id}>
                          <TooltipTrigger asChild>
                            <div
                              role="img"
                              tabIndex={0}
                              aria-label={`分镜 ${idx + 1}`}
                              className={cn(
                                "h-14 min-w-[4px] flex-1 rounded-[2px] border transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                                hasVideo
                                  ? "bg-success/50 border-success/30 hover:bg-success/60"
                                  : hasImage
                                  ? "bg-primary/50 border-primary/30 hover:bg-primary/60"
                                  : "bg-muted border-border hover:bg-muted/80"
                              )}
                            />
                          </TooltipTrigger>
                          <TooltipContent className="max-w-64 break-words text-xs">
                            分镜 {idx + 1}{hasVideo ? " · 视频就绪" : hasImage ? " · 图片就绪" : ""}
                            {(scene.actionSummary || scene.sceneName) && `：${scene.actionSummary || scene.sceneName}`}
                          </TooltipContent>
                        </Tooltip>
                      );
                    })
                  ) : (
                    shots.map((shot, idx) => {
                      const isDone = !!shot.imageUrl || !!shot.videoUrl;
                      return (
                        <Tooltip key={shot.id}>
                          <TooltipTrigger asChild>
                            <div
                              role="img"
                              tabIndex={0}
                              aria-label={`镜头 ${idx + 1}`}
                              className={cn(
                                "h-14 min-w-[4px] flex-1 rounded-[2px] border transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                                isDone ? "bg-primary/50 border-primary/30 hover:bg-primary/60" : "bg-muted border-border hover:bg-muted/80"
                              )}
                            />
                          </TooltipTrigger>
                          <TooltipContent className="max-w-64 break-words text-xs">
                            镜头 {idx + 1}{shot.actionSummary && `：${shot.actionSummary}`}
                          </TooltipContent>
                        </Tooltip>
                      );
                    })
                  )}
                </div>
                </TooltipProvider>
                {/* 图片/视频状态摘要 */}
                {hasSplitScenes && (
                  <div className="flex items-center gap-4 mt-2 text-[10px] text-muted-foreground">
                    <span>图片: {imageReadyItems}/{totalItems}</span>
                    <span>视频: {completedItems}/{totalItems}</span>
                  </div>
                )}
              </div>

              {/* Export Progress */}
              {exportProgress && (
                <div className="mb-6 space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{exportProgress.message}</span>
                    {exportProgress.total > 0 && (
                      <span>{exportProgress.current}/{exportProgress.total}</span>
                    )}
                  </div>
                  <Progress
                    value={exportProgress.total > 0 ? (exportProgress.current / exportProgress.total) * 100 : 0}
                    className="h-1.5"
                  />
                </div>
              )}

              {/* Action Buttons */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Button
                  disabled={!canExport || isExporting}
                  onClick={handleExportToFolder}
                  className={cn(
                    "h-12 font-bold text-xs uppercase tracking-widest transition-all",
                    canExport && !isExporting
                      ? "bg-primary text-primary-foreground hover:bg-primary/90"
                      : "bg-muted text-muted-foreground cursor-not-allowed"
                  )}
                >
                  {isExporting ? (
                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" />导出中...</>
                  ) : (
                    <><FolderOpen className="w-4 h-4 mr-2" />选择文件夹导出</>
                  )}
                </Button>

                <Button
                  variant="outline"
                  disabled={isExporting}
                  onClick={handleDownloadFiles}
                  className="h-12 font-bold text-xs uppercase tracking-widest"
                >
                  <Download className="w-4 h-4 mr-2" />
                  逐个下载素材
                </Button>
              </div>

              {/* Export stats hint */}
              {hasSplitScenes && directorStats && (
                <div className="mt-4 text-xs text-muted-foreground">
                  可导出: {directorStats.imagesReady} 张首帧 · {directorStats.videosReady} 个视频{directorStats.endFramesReady > 0 ? ` · ${directorStats.endFramesReady} 张尾帧` : ''}
                </div>
              )}
            </div>

            {/* Secondary Options */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <button
                type="button"
                disabled={isExporting}
                onClick={handleDownloadFiles}
                className="p-5 w-full text-left bg-card border border-border rounded-xl transition-colors group flex flex-col justify-between h-32 enabled:hover:border-primary/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                <Layers className="w-5 h-5 text-muted-foreground group-hover:text-primary mb-4 transition-colors" />
                <span>
                  <span className="block text-sm font-bold text-foreground mb-1">素材下载</span>
                  <span className="block text-[10px] text-muted-foreground">
                    下载所有已生成的图片和视频素材
                  </span>
                </span>
              </button>
              {[
                { icon: Share2, title: "分享项目", description: "生成只读链接，供客户预览审阅。" },
                { icon: Clock, title: "渲染日志", description: "查看生成历史和 Token 用量。" },
              ].map(({ icon: Icon, title, description }) => (
                <button key={title} type="button" disabled className="p-5 w-full text-left bg-muted/20 border border-border/50 rounded-xl flex flex-col justify-between h-32 opacity-60 cursor-not-allowed">
                  <Icon className="w-5 h-5 text-muted-foreground mb-4" />
                  <span>
                    <span className="flex flex-wrap items-center gap-2 text-sm font-bold text-foreground mb-1">
                      {title}
                      <Badge variant="secondary" className="text-[10px] font-normal">敬请期待</Badge>
                    </span>
                    <span className="block text-[10px] text-muted-foreground">{description}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}
