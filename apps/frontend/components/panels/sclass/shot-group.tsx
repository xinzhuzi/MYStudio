// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * ShotGroupCard — S级分组容器组件
 *
 * 显示一组镜头的聚合信息：
 * - 组头：组名 + 镜头数 + 总时长预算条
 * - 组级操作：生成视频 / 展开折叠
 * - 展开后渲染内部的 SceneCard 列表
 * - 组级视频结果显示
 */

import React, { useState, useMemo, useCallback } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  ChevronDown,
  ChevronRight,
  Play,
  Loader2,
  Film,
  Clock,
  Layers,
  AlertCircle,
  CheckCircle2,
  Paperclip,
  Image as ImageIcon,
  Download,
  Copy,
  ZoomIn,
  Sparkles,
  Timer,
  Scissors,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { SplitScene } from "@/stores/director/director-store";
import type { Character } from "@/stores/library/character-library-store";
import type { Scene } from "@/stores/library/scene-store";
import type { ShotGroup } from "@/stores/sclass/sclass-store";
import { recalcGroupDuration } from "./auto-grouping";
import { GroupRefManager } from "./group-ref-manager";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";

// ==================== Types ====================

export interface ShotGroupCardProps {
  group: ShotGroup;
  /** 组内的 SplitScene 数据 */
  scenes: SplitScene[];
  /** 所有 SplitScene (用于时长计算) */
  allScenes: SplitScene[];
  /** 组索引 (0-based) */
  groupIndex: number;
  /** 是否正在全局生成中 */
  isGeneratingAny: boolean;
  /** 渲染单个镜头卡片的回调 */
  renderSceneCard: (scene: SplitScene) => React.ReactNode;
  /** 组级视频生成回调 */
  onGenerateGroupVideo?: (groupId: string) => void;
  /** 组级 AI 校准回调 */
  onCalibrateGroup?: (groupId: string) => void;
  /** 视频延长回调 */
  onExtendGroup?: (groupId: string) => void;
  /** 视频编辑回调 */
  onEditGroup?: (groupId: string) => void;
  /** 默认展开 */
  defaultExpanded?: boolean;
  /** 角色库数据（用于 @引用管理） */
  characters?: Character[];
  /** 场景库数据（用于 @引用管理） */
  sceneLibrary?: Scene[];
}

// ==================== Component ====================

export function ShotGroupCard({
  group,
  scenes,
  allScenes,
 
  isGeneratingAny,
  renderSceneCard,
  onGenerateGroupVideo,
  onCalibrateGroup,
  onExtendGroup,
  onEditGroup,
  defaultExpanded = false,
  characters = [],
  sceneLibrary = [],
}: ShotGroupCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [showRefManager, setShowRefManager] = useState(false);
  const [gridPreviewOpen, setGridPreviewOpen] = useState(false);

  /** 下载格子图 */
  const handleDownloadGrid = useCallback(() => {
    if (!group.gridImageUrl) return;
    const a = document.createElement('a');
    a.href = group.gridImageUrl;
    a.download = `${group.name}_grid.png`;
    a.click();
  }, [group.gridImageUrl, group.name]);

  /** 复制 prompt */
  const handleCopyPrompt = useCallback(() => {
    if (!group.lastPrompt) return;
    navigator.clipboard.writeText(group.lastPrompt).then(() => {
      toast.success('提示词已复制到剪贴板');
    }).catch(() => {
      toast.error('复制失败');
    });
  }, [group.lastPrompt]);

  // 重新计算实际时长
  const actualDuration = useMemo(
    () => recalcGroupDuration(group, allScenes),
    [group, allScenes],
  );

  const isOverBudget = actualDuration > 15;
  const budgetPercent = Math.min((actualDuration / 15) * 100, 100);
  const isGenerating = group.videoStatus === "generating";
  const isCompleted = group.videoStatus === "completed";
  const isFailed = group.videoStatus === "failed";
  const hasImages = scenes.some((s) => s.imageDataUrl || s.imageHttpUrl);
  const isCalibrating = group.calibrationStatus === 'calibrating';
  const isCalibrated = group.calibrationStatus === 'done';
  const isCalibrationFailed = group.calibrationStatus === 'failed';
  const isExtendChild = group.generationType === 'extend';
  const isEditChild = group.generationType === 'edit';
  const isChildGroup = isExtendChild || isEditChild;

  // 组内各镜头的时长段
  const durationSegments = useMemo(() => {
    return scenes.map((s, idx) => ({
      id: s.id,
      duration: s.duration > 0 ? s.duration : 5,
      label: `镜头${idx + 1}`,
    }));
  }, [scenes]);

  return (
    <div
      className={cn(
        "border rounded-lg overflow-hidden",
        isOverBudget && "border-destructive/50",
        isCompleted && "border-success/30",
        isFailed && "border-destructive/30",
        isExtendChild && "border-l-4 border-l-purple-500",
        isEditChild && "border-l-4 border-l-orange-500",
      )}
    >
      {/* ========== 组头 ========== */}
      <div className="flex flex-wrap items-center gap-2 bg-muted/30 px-3 py-2">
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={`${expanded ? "收起" : "展开"}镜头组 ${group.name}`}
          className="flex min-w-0 items-center gap-1.5 rounded-md text-left hover:bg-muted/50"
          onClick={() => setExpanded(!expanded)}
        >
        {/* 折叠图标 */}
        {expanded ? (
          <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
        ) : (
          <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
        )}

        {/* 组名 */}
          <Layers className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className="text-sm font-medium truncate">{group.name}</span>
          {isExtendChild && (
            <span className="text-[10px] px-1.5 py-0.5 bg-viz-status-c/10 text-viz-status-c rounded-full shrink-0">延长</span>
          )}
          {isEditChild && (
            <span className="text-[10px] px-1.5 py-0.5 bg-warning/10 text-warning rounded-full shrink-0">编辑</span>
          )}
        </button>

        {/* 镜头数 */}
        <span className="text-xs text-muted-foreground shrink-0">
          {group.sceneIds.length} 镜头
        </span>

        {/* 时长标签 */}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div
                className={cn(
                  "flex items-center gap-1 text-xs px-1.5 py-0.5 rounded shrink-0",
                  isOverBudget
                    ? "bg-destructive/10 text-destructive"
                    : "bg-muted text-muted-foreground",
                )}
              >
                <Clock className="h-3 w-3" />
                <span>
                  {actualDuration}s / 15s
                </span>
              </div>
            </TooltipTrigger>
            <TooltipContent>
              {isOverBudget ? (
                <p>总时长超出 15s 限制！请减少镜头或缩短单镜时长。</p>
              ) : (
                <p>
                  组内 {group.sceneIds.length} 个镜头，总时长 {actualDuration}
                  s
                </p>
              )}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>

        {/* 状态标记 */}
        {isCompleted && (
          <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />
        )}
        {isFailed && (
          <AlertCircle className="h-3.5 w-3.5 text-destructive shrink-0" />
        )}

        {/* @引用数量标记 */}
        {((group.videoRefs?.length || 0) + (group.audioRefs?.length || 0)) > 0 && (
          <div className="flex items-center gap-0.5 text-xs text-muted-foreground shrink-0">
            <Paperclip className="h-3 w-3" />
            <span>{(group.videoRefs?.length || 0) + (group.audioRefs?.length || 0)}</span>
          </div>
        )}

        {/* 右侧操作区 */}
        <div className="ml-auto flex max-w-full flex-wrap items-center gap-1.5">
          {/* @引用管理按钮 */}
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setShowRefManager(!showRefManager)}
          >
            <Paperclip className="h-3 w-3 mr-1" />
            @引用
          </Button>
          {/* AI 校准按钮 */}
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={isCalibrated ? "outline" : "ghost"}
                  size="sm"
                  className={cn(
                    "h-7 px-2 text-xs",
                    isCalibrated && "border-viz-status-c/50 text-viz-status-c",
                  )}
                  disabled={isCalibrating || isGenerating}
                  onClick={() => onCalibrateGroup?.(group.id)}
                >
                  {isCalibrating ? (
                    <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3 mr-1" />
                  )}
                  {isCalibrating ? '校准中' : isCalibrated ? '已校准' : 'AI校准'}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {isCalibrated
                  ? <p>已完成 AI 校准，点击重新校准</p>
                  : <p>AI 分析组内镜头，生成叙事弧线、过渡设计、优化 prompt</p>
                }
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
          {/* 生成按钮 */}
          <Button
            variant={isCompleted ? "outline" : "default"}
            size="sm"
            className="h-7 px-2.5 text-xs"
            disabled={isGeneratingAny || (!hasImages && !isChildGroup) || isOverBudget}
            onClick={() => onGenerateGroupVideo?.(group.id)}
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                生成中
              </>
            ) : isCompleted ? (
              <>
                <Film className="h-3 w-3 mr-1" />
                重新生成
              </>
            ) : (
              <>
                <Play className="h-3 w-3 mr-1" />
                生成视频
              </>
            )}
          </Button>
          {/* 延长/编辑按钮（仅已完成的普通组显示） */}
          {isCompleted && !isChildGroup && (
            <>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs border-viz-status-c/50 text-viz-status-c hover:bg-viz-status-c/10"
                      disabled={isGeneratingAny}
                      onClick={() => onExtendGroup?.(group.id)}
                    >
                      <Timer className="h-3 w-3 mr-1" />
                      延长
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>基于当前视频继续延长，可向后或向前拓展</TooltipContent>
                </Tooltip>
              </TooltipProvider>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs border-warning/50 text-warning hover:bg-warning/10"
                      disabled={isGeneratingAny}
                      onClick={() => onEditGroup?.(group.id)}
                    >
                      <Scissors className="h-3 w-3 mr-1" />
                      编辑
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>对当前视频进行剧情编辑、角色替换、属性修改等</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </>
          )}
        </div>
      </div>

      {/* ========== 时长预算条 ========== */}
      <div className="px-3 py-1 bg-muted/10">
        <div className="w-full h-2 bg-muted rounded-full overflow-hidden flex">
          {durationSegments.map((seg, idx) => {
            const segPercent = (seg.duration / 15) * 100;
            const colors = [
              "bg-primary",
              "bg-info",
              "bg-success",
              "bg-success",
              "bg-viz-status-c",
              "bg-viz-status-c",
            ];
            return (
              <TooltipProvider key={seg.id}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div
                      className={cn(
                        "h-full transition-all",
                        colors[idx % colors.length],
                        idx > 0 && "border-l border-background",
                      )}
                      style={{ width: `${segPercent}%` }}
                    />
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>
                      {seg.label}: {seg.duration}s
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            );
          })}
          {/* 剩余空间 */}
          {budgetPercent < 100 && (
            <div
              className="h-full bg-muted/50"
              style={{ width: `${100 - budgetPercent}%` }}
            />
          )}
        </div>
        <div className="flex justify-between mt-0.5">
          <span className="text-[10px] text-muted-foreground">
            {durationSegments.map((s) => `${s.duration}s`).join(" + ")} ={" "}
            {actualDuration}s
          </span>
          {isOverBudget && (
            <span className="text-[10px] text-destructive font-medium">
              超出 {actualDuration - 15}s
            </span>
          )}
        </div>
      </div>

      {/* ========== AI 校准结果预览 ========== */}
      {(isCalibrated || isCalibrationFailed) && (
        <div className="px-3 py-2 border-t bg-viz-status-c/5 space-y-1.5">
          {isCalibrated && group.narrativeArc && (
            <div className="flex items-start gap-1.5">
              <Sparkles className="h-3 w-3 text-viz-status-c mt-0.5 shrink-0" />
              <div>
                <span className="text-[10px] font-medium text-viz-status-c">叙事弧线</span>
                <p className="text-xs text-muted-foreground mt-0.5">{group.narrativeArc}</p>
              </div>
            </div>
          )}
          {isCalibrated && group.transitions && group.transitions.length > 0 && (
            <div className="flex items-start gap-1.5">
              <ChevronRight className="h-3 w-3 text-viz-status-c mt-0.5 shrink-0" />
              <div>
                <span className="text-[10px] font-medium text-viz-status-c">过渡设计</span>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {group.transitions.map((t, i) => `${i + 1}→${i + 2}: ${t}`).join('；')}
                </p>
              </div>
            </div>
          )}
          {isCalibrationFailed && group.calibrationError && (
            <div className="flex items-start gap-1.5">
              <AlertCircle className="h-3 w-3 text-destructive mt-0.5 shrink-0" />
              <span className="text-xs text-destructive">校准失败：{group.calibrationError}</span>
            </div>
          )}
        </div>
      )}

      {/* ========== 生成结果区（格子图 + Prompt + 视频） ========== */}
      {(group.gridImageUrl || group.lastPrompt || group.videoUrl) && (
        <div className="px-3 py-2 border-t bg-muted/5 space-y-2">
          {/* 格子图预览 + 下载 */}
          {group.gridImageUrl && (
            <div>
              <div className="flex items-center gap-2 mb-1">
                <ImageIcon className="h-3.5 w-3.5 text-primary" />
                <span className="text-xs text-primary">格子图</span>
                <div className="ml-auto flex items-center gap-1">
                  <Button type="button" aria-label="切换格子图预览大小" aria-expanded={gridPreviewOpen} variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => setGridPreviewOpen(!gridPreviewOpen)}>
                    <ZoomIn className="h-3 w-3" />
                  </Button>
                  <Button type="button" aria-label="下载格子图" variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={handleDownloadGrid}>
                    <Download className="h-3 w-3" />
                  </Button>
                </div>
              </div>
              {/* 缩略图（始终显示） */}
              <button
                type="button"
                aria-label="切换格子图大小"
                aria-expanded={gridPreviewOpen}
                className={cn("relative block rounded-md", gridPreviewOpen ? "w-full" : "w-32")}
                onClick={() => setGridPreviewOpen(!gridPreviewOpen)}
              >
                <LocalImage
                  src={group.gridImageUrl}
                  alt="格子图预览"
                  className={cn("w-full rounded-md", !gridPreviewOpen && "h-20 object-cover")}
                />
                <ResolutionBadge src={group.gridImageUrl} className="bottom-1 left-1 top-auto" />
              </button>
            </div>
          )}

          {/* Prompt 复制 */}
          {group.lastPrompt && (
            <div>
              <div className="flex items-center gap-2">
                <Copy className="h-3.5 w-3.5 text-warning" />
                <span className="text-xs text-warning">生成 Prompt</span>
                <Button variant="ghost" size="sm" className="h-6 px-2 ml-auto text-xs" onClick={handleCopyPrompt}>
                  <Copy className="h-3 w-3 mr-1" />
                  复制
                </Button>
              </div>
              <p className="text-xs text-muted-foreground mt-1 line-clamp-3 whitespace-pre-wrap break-all">
                {group.lastPrompt}
              </p>
            </div>
          )}

          {/* 视频预览 */}
          {group.videoUrl && (
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Film className="h-3.5 w-3.5 text-success" />
                <span className="text-xs text-success">视频已生成</span>
              </div>
              <video
                src={group.videoUrl}
                controls
                className="w-full max-h-48 rounded"
                preload="metadata"
              />
            </div>
          )}
        </div>
      )}

      {/* 错误信息 */}
      {isFailed && group.videoError && (
        <div className="px-3 py-1.5 border-t bg-destructive/5">
          <div className="flex items-start gap-1.5">
            <AlertCircle className="h-3 w-3 text-destructive mt-0.5 shrink-0" />
            <span className="text-xs text-destructive">{group.videoError}</span>
          </div>
        </div>
      )}

      {/* ========== @引用管理面板 ========== */}
      {showRefManager && (
        <GroupRefManager
          group={group}
          scenes={scenes}
          characters={characters}
          sceneLibrary={sceneLibrary}
          readOnly={isGenerating}
        />
      )}

      {/* ========== 展开的镜头卡片列表 ========== */}
      {expanded && (
        <div className="border-t">
          <div className="flex flex-col gap-2 p-2">
            {scenes.map((scene) => (
              <div key={scene.id}>{renderSceneCard(scene)}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
