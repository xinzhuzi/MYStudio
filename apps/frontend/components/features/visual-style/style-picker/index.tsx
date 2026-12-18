// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * StylePicker - 统一的视觉风格选择器
 * 
 * 功能：
 * - 左侧：分类小图列表，可滚动
 * - 右侧：悬停/选中时显示大图预览 + 描述
 * - 支持下拉弹出模式和内嵌模式
 */

import React, { useState, useMemo } from "react";
import { cn } from "@/lib/utils";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Check, X } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  STYLE_CATEGORIES,
 
  getStyleById,
  type StylePreset,
  type VisualStyleId,
} from "@/lib/constants/visual-styles";
import { getStyleThumbnailSource } from "@/lib/constants/visual-style-thumbnails";
import { useCustomStyleStore } from "@/stores/library/custom-style-store";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";
import { toPreviewSrc } from "@/lib/media/preview-src";

// 风格分类对应的背景色（图片已移除，使用色块占位）
const CATEGORY_COLORS: Record<string, string> = {
  '3d': 'bg-primary/20 text-primary',
  '2d': 'bg-success/20 text-success',
  'real': 'bg-warning/20 text-warning',
  'stop_motion': 'bg-viz-status-c/20 text-viz-status-c',
};

function getBundledThumbnailSrc(style: StylePreset) {
  const src = getStyleThumbnailSource(style);
  // Other Vite roots can emit root-relative assets outside the renderer's /assets/ prefix.
  return src.startsWith("/") && !src.startsWith("/assets/") ? new URL(src, document.baseURI).href : src;
}

interface StylePickerProps {
  /** 当前选中的风格 ID */
  value: string;
  /** 选择变化回调 */
  onChange: (styleId: VisualStyleId) => void;
  /** 是否使用下拉弹出模式（默认 true） */
  popover?: boolean;
  /** 自定义触发器（仅 popover 模式） */
  trigger?: React.ReactNode;
  /** 自定义类名 */
  className?: string;
  /** 禁用状态 */
  disabled?: boolean;
  /** 未选择时的占位文字 */
  placeholder?: string;
}

/**
 * 风格选择器组件
 */
export function StylePicker({
  value,
  onChange,
  popover = true,
  trigger,
  className,
  disabled = false,
  placeholder = "选择风格",
}: StylePickerProps) {
  const [hoveredStyle, setHoveredStyle] = useState<StylePreset | null>(null);
  const [focusedStyle, setFocusedStyle] = useState<StylePreset | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  // 用户自定义风格（用户数据，存储在 localStorage）
  const customStyles = useCustomStyleStore((s) => s.styles);
  const customAsPresets: StylePreset[] = useMemo(() =>
    customStyles.map((s) => ({
      id: s.id,
      name: s.name,
      category: '2d' as const,
      mediaType: 'animation' as const,
      prompt: s.prompt || '',
      negativePrompt: s.negativePrompt || '',
      description: s.description || '',
      thumbnail: s.referenceImages[0] || '',
    })),
    [customStyles]
  );

  // 获取当前选中的风格（内置 + 自定义）
  const selectedStyle = useMemo(() => getStyleById(value), [value]);

  const previewStyle = hoveredStyle || focusedStyle || selectedStyle || null;
  const previewThumbnail = previewStyle?.id.startsWith('custom_style_')
    ? previewStyle.thumbnail
    : previewStyle
      ? getBundledThumbnailSrc(previewStyle)
      : "";

  // 处理选择
  const handleSelect = (style: StylePreset) => {
    onChange(style.id as VisualStyleId);
    if (popover) {
      setIsOpen(false);
    }
  };

  const handleClear = () => {
    onChange("");
    if (popover) {
      setIsOpen(false);
    }
  };

  // 内容面板
  const pickerContent = (
    <div className={cn("flex w-full min-w-0", popover ? "h-[min(400px,var(--radix-popover-content-available-height))]" : "h-full", className)}>
      {/* 左侧：风格列表 */}
      <ScrollArea className="min-w-0 w-[46%] max-w-[240px] shrink-0 border-r border-border [&>[data-radix-scroll-area-viewport]>div]:block!">
        <div className="p-2">
          <button
            type="button"
            aria-pressed={!value}
            className={cn(
              "mb-3 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-accent",
              !value && "bg-accent",
            )}
            onClick={handleClear}
            onMouseEnter={() => setHoveredStyle(null)}
            onFocus={() => setHoveredStyle(null)}
          >
            <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded bg-muted text-muted-foreground">
              <X className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1 truncate text-left">未选择</span>
            {!value ? <Check className="h-4 w-4 flex-shrink-0 text-primary" /> : null}
          </button>

          {STYLE_CATEGORIES.map((category) => (
            <div key={category.id} className="mb-4">
              {/* 分类标题 */}
              <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground border-b border-border/50 mb-2">
                {category.name}
              </div>
              {/* 风格列表 */}
              <div className="space-y-1">
                {category.styles.map((style) => (
                  <StyleItem
                    key={style.id}
                    style={style}
                    isSelected={value === style.id}
                    onSelect={() => handleSelect(style)}
                    onHover={() => setHoveredStyle(style)}
                    onLeave={() => setHoveredStyle(null)}
                    onFocusStyle={setFocusedStyle}
                  />
                ))}
              </div>
            </div>
          ))}

          {/* 用户自定义风格（用户个人资产） */}
          {customAsPresets.length > 0 && (
            <div className="mb-4">
              <div className="px-2 py-1.5 text-xs font-medium text-primary border-b border-primary/30 mb-2">
                我的风格
              </div>
              <div className="space-y-1">
                {customAsPresets.map((style) => (
                  <StyleItem
                    key={style.id}
                    style={style}
                    isSelected={value === style.id}
                    isCustom
                    onSelect={() => handleSelect(style)}
                    onHover={() => setHoveredStyle(style)}
                    onLeave={() => setHoveredStyle(null)}
                    onFocusStyle={setFocusedStyle}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </ScrollArea>

      {/* 右侧：预览信息 */}
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto scrollbar-thin p-2 sm:p-4">
        {/* 预览图 + 风格名称 */}
        <div className="relative mb-3 min-h-32 flex-1 overflow-hidden rounded-lg bg-muted">
          {!previewStyle ? (
            <div className="flex h-full w-full flex-col items-center justify-center text-muted-foreground">
              <X className="mb-2 h-8 w-8" />
              <div className="text-sm font-medium">未选择视觉风格</div>
            </div>
          ) : previewThumbnail ? (
            <>
              <LocalImage
                src={previewThumbnail}
                alt={previewStyle.name}
                className="w-full h-full object-cover"
                draggable={false}
              />
              <ResolutionBadge src={toPreviewSrc(previewThumbnail)} />
            </>
          ) : (
            <div className={cn(
              "w-full h-full flex flex-col items-center justify-center",
              CATEGORY_COLORS[previewStyle.category] || 'bg-muted/30'
            )}>
              <div className="mb-2 max-w-full break-words px-2 text-center text-sm font-semibold">{previewStyle.name}</div>
              <div className="text-xs opacity-70">{previewStyle.category.toUpperCase()} · {previewStyle.mediaType}</div>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 bg-background/85 backdrop-blur-xs p-3 text-foreground border-t border-border/30">
            <div className="truncate text-sm font-medium">{previewStyle?.name ?? "未选择"}</div>
            <div className="text-[11px] opacity-80">
              {previewStyle ? `${previewStyle.category.toUpperCase()} · ${previewStyle.mediaType}` : "不自动套用风格提示词"}
            </div>
          </div>
        </div>
        {/* 风格信息 */}
        <div className="text-center">
          <div className="font-medium text-sm mb-1">{previewStyle?.name ?? "未选择"}</div>
          <div className="text-xs text-muted-foreground line-clamp-2">
            {previewStyle?.description ?? "新项目不会自动套用任何视觉风格。"}
          </div>
        </div>
      </div>
    </div>
  );

  // 下拉模式
  if (popover) {
    return (
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger asChild disabled={disabled}>
          {trigger || (
            <button
              type="button"
              className={cn(
                "flex items-center gap-2 px-3 py-2 rounded-md border border-input bg-background",
                "hover:bg-accent hover:text-accent-foreground",
                "focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
                "disabled:opacity-50 disabled:cursor-not-allowed",
                "min-w-0 w-full justify-between truncate text-sm"
              )}
              disabled={disabled}
            >
              <div className="flex min-w-0 items-center gap-2">
                {selectedStyle && (
                  <span className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded bg-muted text-[10px] font-bold">
                    {selectedStyle.id.startsWith('custom_style_') && !selectedStyle.thumbnail ? (
                      "★"
                    ) : (
                      <LocalImage
                        src={selectedStyle.id.startsWith('custom_style_') ? selectedStyle.thumbnail : getBundledThumbnailSrc(selectedStyle)}
                        alt=""
                        aria-hidden="true"
                        className="w-full h-full object-cover"
                        draggable={false}
                      />
                    )}
                  </span>
                )}
                <span className={cn("min-w-0 truncate", !selectedStyle && "text-muted-foreground")}>
                  {selectedStyle?.name || placeholder}
                </span>
              </div>
              <svg
                className="size-4 shrink-0 opacity-50"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          )}
        </PopoverTrigger>
        <PopoverContent
          className="w-[min(520px,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] min-w-0 p-0"
          align="start"
          collisionPadding={16}
          sideOffset={4}
        >
          {pickerContent}
        </PopoverContent>
      </Popover>
    );
  }

  // 内嵌模式
  return pickerContent;
}

/**
 * 单个风格项
 */
interface StyleItemProps {
  style: StylePreset;
  isSelected: boolean;
  isCustom?: boolean;
  onSelect: () => void;
  onHover: () => void;
  onLeave: () => void;
  onFocusStyle: (style: StylePreset | null) => void;
}

function StyleItem({ style, isSelected, isCustom, onSelect, onHover, onLeave, onFocusStyle }: StyleItemProps) {
  const thumbnailSource = isCustom ? style.thumbnail : getBundledThumbnailSrc(style);

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      className={cn(
        "w-full flex items-center gap-2 px-2 py-1.5 rounded-md transition-colors",
        "hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        isSelected && "bg-accent"
      )}
      onClick={onSelect}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      onFocus={() => {
        onLeave();
        onFocusStyle(style);
      }}
      onBlur={() => onFocusStyle(null)}
    >
      {/* 缩略图 */}
      <span className={cn(
        "w-10 h-10 rounded overflow-hidden flex items-center justify-center text-[10px] font-bold flex-shrink-0",
        !thumbnailSource && (isCustom ? 'bg-primary/20 text-primary' : CATEGORY_COLORS[style.category] || 'bg-muted')
      )}>
        {thumbnailSource ? (
          <LocalImage
            src={thumbnailSource}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-cover"
            draggable={false}
          />
        ) : (
          isCustom ? '★' : style.category === '3d' ? '3D' : style.category === '2d' ? '2D' : style.category === 'real' ? '真' : '定'
        )}
      </span>
      {/* 名称 */}
      <span className="min-w-0 flex-1 truncate text-left text-sm">{style.name}</span>
      {/* 选中标记 */}
      {isSelected && (
        <Check className="w-4 h-4 text-primary flex-shrink-0" />
      )}
    </button>
  );
}

export default StylePicker;
