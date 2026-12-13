// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * 素材库选择器组件 (Media Library Selector)
 * 从素材库中选择图片应用到分镜首帧/尾帧
 */

import { useState, useMemo } from "react";
import { cn } from "@/lib/utils";
import { Check, ImageIcon, FolderOpen } from "lucide-react";
import { useMediaStore } from "@/stores/media/media-store";
import { useAppSettingsStore } from "@/stores/app/app-settings-store";
import { useProjectStore } from "@/stores/project/project-store";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";
import { toPreviewSrc } from "@/lib/media/preview-src";

interface MediaLibrarySelectorProps {
  sceneId: number;
  isEndFrame?: boolean;
  onSelect: (imageUrl: string) => void;
  disabled?: boolean;
}

export function MediaLibrarySelector({
  sceneId: _sceneId,
  isEndFrame = false,
  onSelect,
  disabled,
}: MediaLibrarySelectorProps) {
  void _sceneId; // Available for future use
  const [isOpen, setIsOpen] = useState(false);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  
  const { mediaFiles, folders } = useMediaStore();
  const { resourceSharing } = useAppSettingsStore();
  const { activeProjectId } = useProjectStore();
  
  const visibleFolders = useMemo(() => {
    if (resourceSharing.shareMedia) return folders;
    if (!activeProjectId) return [];
    return folders.filter((f) => f.projectId === activeProjectId);
  }, [folders, resourceSharing.shareMedia, activeProjectId]);
  
  const visibleMedia = useMemo(() => {
    if (resourceSharing.shareMedia) return mediaFiles;
    if (!activeProjectId) return [];
    return mediaFiles.filter((m) => m.projectId === activeProjectId);
  }, [mediaFiles, resourceSharing.shareMedia, activeProjectId]);
  
  // 只获取图片类型的媒体文件（非临时）
  const imageFiles = useMemo(() => 
    visibleMedia.filter(f => f.type === 'image' && !f.ephemeral),
    [visibleMedia]
  );
  
  // 根据选中的文件夹筛选图片
  const filteredImages = useMemo(() => {
    if (selectedFolderId === null) {
      return imageFiles; // 显示所有
    }
    return imageFiles.filter(f => f.folderId === selectedFolderId);
  }, [imageFiles, selectedFolderId]);
  
  // 处理选择图片
  const handleSelectImage = (imageUrl: string) => {
    onSelect(imageUrl);
    setIsOpen(false);
  };
  
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            "flex items-center gap-1 px-2 py-1 rounded-md border border-dashed text-xs transition-colors disabled:opacity-50",
            "border-viz-status-c/30 text-viz-status-c hover:border-viz-status-c/50 hover:text-viz-status-c/80 hover:bg-viz-status-c/5"
          )}
        >
          <ImageIcon className="h-3 w-3" />
          <span className="max-w-[80px] truncate">
            {isEndFrame ? '从素材库' : '从素材库'}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(480px,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] p-3" align="start" collisionPadding={16}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-1">
          <p className="text-sm font-medium">
            选择图片应用到{isEndFrame ? '尾帧' : '首帧'}
          </p>
          <span className="text-xs text-muted-foreground">
            共 {filteredImages.length} 张图片
          </span>
        </div>
        
        {imageFiles.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">
            素材库中没有图片，请先添加图片或生成四宫格
          </p>
        ) : (
          <div className="space-y-3">
            {/* 文件夹筛选 */}
            {visibleFolders.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  aria-pressed={selectedFolderId === null}
                  onClick={() => setSelectedFolderId(null)}
                  className={cn(
                    "px-2 py-1 rounded-md text-xs transition-colors",
                    selectedFolderId === null
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted hover:bg-muted/80 text-muted-foreground"
                  )}
                >
                  全部
                </button>
                {visibleFolders.map((folder) => (
                  <button
                    type="button"
                    aria-pressed={selectedFolderId === folder.id}
                    key={folder.id}
                    onClick={() => setSelectedFolderId(folder.id)}
                    className={cn(
                      "px-2 py-1 rounded-md text-xs transition-colors flex items-center gap-1",
                      selectedFolderId === folder.id
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted hover:bg-muted/80 text-muted-foreground"
                    )}
                  >
                    <FolderOpen className="h-3 w-3" />
                    {folder.name}
                  </button>
                ))}
              </div>
            )}
            
            {/* 图片网格 */}
            <div className="max-h-[300px] overflow-y-auto">
              {filteredImages.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  该文件夹中没有图片
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 min-[465px]:grid-cols-4">
                  {filteredImages.map((img) => {
                    const imageUrl = img.url || img.thumbnailUrl || '';
                    if (!imageUrl) return null;
                    
                    return (
                      <button
                        type="button"
                        aria-label={img.name}
                        key={img.id}
                        onClick={() => handleSelectImage(imageUrl)}
                        className="group flex min-w-0 flex-col overflow-hidden rounded-md border-2 border-transparent text-left transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <div className="relative aspect-video w-full overflow-hidden">
                          <LocalImage
                            src={imageUrl}
                            alt={img.name}
                            className="w-full h-full object-cover"
                          />
                          <ResolutionBadge src={toPreviewSrc(imageUrl)} className={img.source === 'ai-image' ? "right-1 left-auto top-1" : undefined} />
                        {/* 悬停遮罩 */}
                        <div className="absolute inset-0 flex items-center justify-center bg-panel-elevated/90 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                          <Check className="h-6 w-6 text-foreground" />
                        </div>
                        {/* AI 标记 */}
                        {img.source === 'ai-image' && (
                          <span className="absolute top-1 left-1 text-[8px] bg-primary text-primary-foreground font-medium px-1 rounded-md border border-primary/30 backdrop-blur-xs">
                            AI
                          </span>
                        )}
                        </div>
                        <span className="block w-full truncate border-t border-border/50 bg-card/85 px-1.5 py-1 text-[10px] text-foreground" title={img.name}>
                          {img.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
