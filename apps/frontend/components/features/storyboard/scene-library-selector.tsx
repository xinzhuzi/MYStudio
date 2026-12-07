// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * 场景库选择器组件 (Scene Library Selector)
 * 支持三层选择：父场景 → 视角变体 → 四视图子场景
 */

import { useState, useMemo } from "react";
import { cn } from "@/lib/utils";
import { Check, Layers, MapPin } from "lucide-react";
import { Label } from "@/components/ui/label";
import { useSceneStore } from "@/stores/library/scene-store";
import { useResolvedImageUrl } from "@/hooks/use-resolved-image-url";
import { useAppSettingsStore } from "@/stores/app/app-settings-store";
import { useProjectStore } from "@/stores/project/project-store";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";
import { toPreviewSrc } from "@/lib/media/preview-src";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface SceneLibrarySelectorProps {
  sceneId: number;
  selectedSceneLibraryId?: string;
  selectedViewpointId?: string;
  selectedSubViewId?: string;  // 四视图子场景 ID
  isEndFrame?: boolean;
  onChange: (
    sceneLibraryId: string | undefined, 
    viewpointId: string | undefined, 
    referenceImage: string | undefined, 
    subViewId?: string
  ) => void;
  disabled?: boolean;
}

/** 解析 local-image:// 缩略图 */
function ResolvedImg({
  src,
  alt,
  className,
  showResolutionBadge = false,
}: {
  src: string;
  alt: string;
  className?: string;
  showResolutionBadge?: boolean;
}) {
  const resolved = useResolvedImageUrl(src);
  const image = <LocalImage src={resolved || ''} alt={alt} aria-hidden={!showResolutionBadge} className={className} />;
  if (!showResolutionBadge) return image;
  return (
    <span className="relative block">
      {image}
      {resolved ? <ResolutionBadge src={toPreviewSrc(resolved)} /> : null}
    </span>
  );
}

export function SceneLibrarySelector({
  sceneId: _sceneId,
  selectedSceneLibraryId,
  selectedViewpointId,
  selectedSubViewId,
  isEndFrame = false,
  onChange,
  disabled,
}: SceneLibrarySelectorProps) {
  // sceneId is available for future use (e.g., logging, analytics)
  void _sceneId;
  const [isOpen, setIsOpen] = useState(false);
  const { scenes: libraryScenes } = useSceneStore();
  const { resourceSharing } = useAppSettingsStore();
  const { activeProjectId } = useProjectStore();
  
  const visibleScenes = useMemo(() => {
    if (resourceSharing.shareScenes) return libraryScenes;
    if (!activeProjectId) return [];
    return libraryScenes.filter((s) => s.projectId === activeProjectId);
  }, [libraryScenes, resourceSharing.shareScenes, activeProjectId]);
  
  // 获取所有父场景（非视角变体）
  const parentScenes = useMemo(() => 
    visibleScenes.filter(s => !s.isViewpointVariant && !s.parentSceneId),
    [visibleScenes]
  );
  
  // 根据选中的场景获取视角变体（第一层子场景）
  const viewpointScenes = useMemo(() => {
    if (!selectedSceneLibraryId) return [];
    return visibleScenes.filter(s => s.parentSceneId === selectedSceneLibraryId);
  }, [visibleScenes, selectedSceneLibraryId]);
  
  // 根据选中的视角获取四视图子场景（第二层子场景）
  const subViewScenes = useMemo(() => {
    if (!selectedViewpointId) return [];
    return visibleScenes.filter(s => s.parentSceneId === selectedViewpointId);
  }, [visibleScenes, selectedViewpointId]);
  
  // 获取当前选中的场景信息
  const selectedScene = useMemo(() => {
    if (!selectedSceneLibraryId) return null;
    return visibleScenes.find(s => s.id === selectedSceneLibraryId) || null;
  }, [visibleScenes, selectedSceneLibraryId]);
  
  const selectedViewpoint = useMemo(() => {
    if (!selectedViewpointId) return null;
    return visibleScenes.find(s => s.id === selectedViewpointId) || null;
  }, [visibleScenes, selectedViewpointId]);
  
  const selectedSubView = useMemo(() => {
    if (!selectedSubViewId) return null;
    return visibleScenes.find(s => s.id === selectedSubViewId) || null;
  }, [visibleScenes, selectedSubViewId]);
  
  // 选择场景
  const handleSelectScene = (sceneLibId: string) => {
    const scene = visibleScenes.find(s => s.id === sceneLibId);
    if (!scene) {
      onChange(undefined, undefined, undefined, undefined);
      return;
    }
    // 选中场景，清空视角和四视图
    const refImage = scene.referenceImage || scene.referenceImageBase64;
    onChange(sceneLibId, undefined, refImage, undefined);
  };
  
  // 选择视角
  const handleSelectViewpoint = (viewpointId: string) => {
    const viewpoint = visibleScenes.find(s => s.id === viewpointId);
    if (!viewpoint) {
      // 清空视角，使用父场景的参考图
      const parentRefImage = selectedScene?.referenceImage || selectedScene?.referenceImageBase64;
      onChange(selectedSceneLibraryId, undefined, parentRefImage, undefined);
      return;
    }
    const refImage = viewpoint.referenceImage || viewpoint.referenceImageBase64;
    onChange(selectedSceneLibraryId, viewpointId, refImage, undefined);
  };
  
  // 选择四视图子场景
  const handleSelectSubView = (subViewId: string) => {
    const subView = visibleScenes.find(s => s.id === subViewId);
    if (!subView) {
      // 清空四视图，使用视角的参考图
      const viewpointRefImage = selectedViewpoint?.referenceImage || selectedViewpoint?.referenceImageBase64;
      onChange(selectedSceneLibraryId, selectedViewpointId, viewpointRefImage, undefined);
      return;
    }
    const refImage = subView.referenceImage || subView.referenceImageBase64;
    onChange(selectedSceneLibraryId, selectedViewpointId, refImage, subViewId);
  };
  
  // 清空选择
  const handleClear = () => {
    onChange(undefined, undefined, undefined, undefined);
    setIsOpen(false);
  };
  
  // 显示文本
  const displayText = useMemo(() => {
    if (!selectedScene) return isEndFrame ? '尾帧场景' : '场景参考';
    if (selectedSubView) {
      return `${selectedScene.name}-${selectedViewpoint?.viewpointName || selectedViewpoint?.name}-${selectedSubView.viewpointName || selectedSubView.name}`;
    }
    if (selectedViewpoint) return `${selectedScene.name}-${selectedViewpoint.viewpointName || selectedViewpoint.name}`;
    return selectedScene.name;
  }, [selectedScene, selectedViewpoint, selectedSubView, isEndFrame]);
  
  // 是否有选中
  const hasSelection = !!selectedSceneLibraryId;
  
  // 预览参考图（提取到组件级别以便使用 hook）
  const previewRefImage = selectedSubView?.referenceImage || selectedSubView?.referenceImageBase64
    || selectedViewpoint?.referenceImage || selectedViewpoint?.referenceImageBase64
    || selectedScene?.referenceImage || selectedScene?.contactSheetImage || selectedScene?.referenceImageBase64
    || null;

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            "flex items-center gap-1 px-2 py-1 rounded-md border border-dashed text-xs transition-colors disabled:opacity-50",
            hasSelection 
              ? "border-primary/50 bg-primary/5 text-primary hover:bg-primary/10"
              : "border-muted-foreground/30 text-muted-foreground hover:border-primary/50 hover:text-foreground"
          )}
        >
          <Layers className="h-3 w-3" />
          <span className="max-w-[80px] truncate">{displayText}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="max-h-[min(80vh,var(--radix-popover-content-available-height))] w-[min(720px,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] overflow-y-auto scrollbar-thin p-3" align="start" collisionPadding={16}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">
            {isEndFrame ? '选择尾帧场景参考' : '选择场景参考'}
          </p>
          {hasSelection && (
            <button
              type="button"
              onClick={handleClear}
              className="text-xs px-2 py-1 rounded-md bg-muted text-muted-foreground hover:bg-muted/80"
            >
              清空选择
            </button>
          )}
        </div>
        
        {parentScenes.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">
            场景库为空，请先创建场景
          </p>
        ) : (
          <div className="flex min-w-0 flex-col gap-3 md:flex-row">
            {/* 左侧：场景/视角/四视图选择列 */}
            <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row">
              {/* 场景选择 - 第一列 */}
              <div className="min-w-0 flex-1">
                <Label className="text-xs text-muted-foreground mb-2 block">场景</Label>
                <div className="max-h-[300px] overflow-y-auto space-y-1 pr-1">
                  {parentScenes.map((s) => {
                    const isSelected = selectedSceneLibraryId === s.id;
                    const thumbnail = s.referenceImage || s.contactSheetImage || s.referenceImageBase64;
                    const hasViewpoints = libraryScenes.some(v => v.parentSceneId === s.id);
                    return (
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        key={s.id}
                        onClick={() => handleSelectScene(s.id)}
                        className={cn(
                          "w-full flex items-center gap-2 p-2 rounded-md text-left transition-colors",
                          isSelected ? "bg-primary/15 ring-1 ring-primary/50" : "hover:bg-muted"
                        )}
                      >
                      {thumbnail ? (
                          <ResolvedImg
                            src={thumbnail}
                            alt={s.name}
                            className="w-12 h-12 rounded object-contain bg-muted shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded bg-muted flex items-center justify-center shrink-0">
                            <Layers className="h-4 w-4" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <span className="text-xs truncate block">{s.name}</span>
                          {hasViewpoints && (
                            <span className="text-[10px] text-muted-foreground">有视角</span>
                          )}
                        </div>
                        {isSelected && <Check className="h-3 w-3 text-primary shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
              
              {/* 视角选择 - 第二列（如果有） */}
              {selectedSceneLibraryId && viewpointScenes.length > 0 && (
                <div className="min-w-0 flex-1 border-t border-border pt-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
                  <Label className="text-xs text-muted-foreground mb-2 block">视角</Label>
                  <div className="max-h-[300px] overflow-y-auto space-y-1 pr-1">
                    <button
                      type="button"
                      aria-pressed={!selectedViewpointId}
                      onClick={() => handleSelectViewpoint('')}
                      className={cn(
                        "w-full flex items-center gap-2 p-1.5 rounded-md text-left transition-colors",
                        !selectedViewpointId ? "bg-primary/15 ring-1 ring-primary/50" : "hover:bg-muted"
                      )}
                    >
                      <div className="w-8 h-8 rounded bg-muted flex items-center justify-center shrink-0">
                        <MapPin className="h-3 w-3" />
                      </div>
                      <span className="text-xs">不指定</span>
                      {!selectedViewpointId && <Check className="h-3 w-3 text-primary" />}
                    </button>
                    {viewpointScenes.map((v) => {
                      const isSelected = selectedViewpointId === v.id;
                      const thumbnail = v.referenceImage || v.referenceImageBase64;
                      const hasSubViews = libraryScenes.some(sub => sub.parentSceneId === v.id);
                      return (
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          key={v.id}
                          onClick={() => handleSelectViewpoint(v.id)}
                          className={cn(
                            "w-full flex items-center gap-2 p-1.5 rounded-md text-left transition-colors",
                            isSelected ? "bg-primary/15 ring-1 ring-primary/50" : "hover:bg-muted"
                          )}
                        >
                          {thumbnail ? (
                            <ResolvedImg src={thumbnail} alt={v.viewpointName || v.name} className="w-8 h-8 rounded object-cover shrink-0" />
                          ) : (
                            <div className="w-8 h-8 rounded bg-muted flex items-center justify-center shrink-0">
                              <MapPin className="h-3 w-3" />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <span className="text-xs truncate block">{v.viewpointName || v.name}</span>
                            {hasSubViews && (
                              <span className="text-[10px] text-muted-foreground">有四视图</span>
                            )}
                          </div>
                          {isSelected && <Check className="h-3 w-3 text-primary shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              
              {/* 四视图子场景选择 - 第三列（如果有） */}
              {selectedViewpointId && subViewScenes.length > 0 && (
                <div className="min-w-0 flex-1 border-t border-border pt-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
                  <Label className="text-xs text-muted-foreground mb-2 block">四视图</Label>
                  <div className="max-h-[300px] overflow-y-auto space-y-1 pr-1">
                    <button
                      type="button"
                      aria-pressed={!selectedSubViewId}
                      onClick={() => handleSelectSubView('')}
                      className={cn(
                        "w-full flex items-center gap-2 p-1.5 rounded-md text-left transition-colors",
                        !selectedSubViewId ? "bg-primary/15 ring-1 ring-primary/50" : "hover:bg-muted"
                      )}
                    >
                      <div className="w-8 h-8 rounded bg-muted flex items-center justify-center shrink-0">
                        <Layers className="h-3 w-3" />
                      </div>
                      <span className="text-xs">不指定</span>
                      {!selectedSubViewId && <Check className="h-3 w-3 text-primary" />}
                    </button>
                    {subViewScenes.map((sv) => {
                      const isSelected = selectedSubViewId === sv.id;
                      const thumbnail = sv.referenceImage || sv.referenceImageBase64;
                      return (
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          key={sv.id}
                          onClick={() => handleSelectSubView(sv.id)}
                          className={cn(
                            "w-full flex items-center gap-2 p-1.5 rounded-md text-left transition-colors",
                            isSelected ? "bg-primary/15 ring-1 ring-primary/50" : "hover:bg-muted"
                          )}
                        >
                          {thumbnail ? (
                            <ResolvedImg src={thumbnail} alt={sv.viewpointName || sv.name} className="w-8 h-8 rounded object-cover shrink-0" />
                          ) : (
                            <div className="w-8 h-8 rounded bg-muted flex items-center justify-center shrink-0">
                              <Layers className="h-3 w-3" />
                            </div>
                          )}
                          <span className="flex-1 text-xs truncate">{sv.viewpointName || sv.name}</span>
                          {isSelected && <Check className="h-3 w-3 text-primary" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            
            {/* 右侧：参考图预览 */}
            <div className="min-w-0 shrink-0 border-t border-border pt-2 md:w-[220px] md:border-l md:border-t-0 md:pl-3 md:pt-0">
              <Label className="text-xs text-muted-foreground mb-2 block">参考图预览</Label>
              {previewRefImage ? (
                <div className="w-full rounded-lg bg-muted flex items-center justify-center min-h-[120px] max-h-[240px] overflow-hidden">
                  <ResolvedImg
                    src={previewRefImage}
                    alt="参考图"
                    className="max-w-full max-h-[240px] rounded-lg object-contain"
                    showResolutionBadge
                  />
                </div>
              ) : (
                <div className="w-full aspect-video rounded-lg bg-muted flex items-center justify-center">
                  <span className="text-sm text-muted-foreground">请选择场景</span>
                </div>
              )}
              {/* 选中路径显示 */}
              {hasSelection && (
                <div className="mt-2 break-words text-xs text-muted-foreground">
                  <span className="text-foreground">{selectedScene?.name}</span>
                  {selectedViewpoint && (
                    <> › <span className="text-foreground">{selectedViewpoint.viewpointName || selectedViewpoint.name}</span></>
                  )}
                  {selectedSubView && (
                    <> › <span className="text-foreground">{selectedSubView.viewpointName || selectedSubView.name}</span></>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
