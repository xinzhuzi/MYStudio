// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * StyleCard - 风格卡片组件
 * 默认风格和自定义风格共用
 */

import { memo, useEffect, useRef, useState, type ComponentPropsWithRef, type CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { LocalImage } from "@/components/ui/local-image";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import type { StyleCategory } from "@/lib/constants/visual-styles";

// 风格分类色块（与 StylePicker 一致）
const CATEGORY_COLORS: Record<string, string> = {
  '3d': 'bg-primary/20 text-primary',
  '2d': 'bg-success/20 text-success',
  'real': 'bg-warning/20 text-warning',
  'stop_motion': 'bg-viz-status-c/20 text-viz-status-c',
};

const CATEGORY_LABELS: Record<string, string> = {
  '3d': '3D',
  '2d': '2D',
  'real': '真人',
  'stop_motion': '定格',
};

interface StyleCardProps extends Omit<ComponentPropsWithRef<"button">, "name" | "onClick" | "onDoubleClick"> {
  name: string;
  description?: string;
  category?: StyleCategory;     // 内置风格分类（用于色块显示）
  thumbnailSrc?: string;
  referenceImages?: string[];   // 自定义风格参考图
  isCustom?: boolean;
  isSelected?: boolean;
  onClick?: () => void;
  onDoubleClick?: () => void;
}

const styleCardVisibilityStyle = {
  contentVisibility: "auto",
  containIntrinsicSize: "260px 220px",
} satisfies CSSProperties;

function StyleCardComponent({
  name,
  description,
  category,
  thumbnailSrc,
  referenceImages,
  isCustom = false,
  isSelected = false,
  onClick,
  onDoubleClick,
  className,
  ...triggerProps
}: StyleCardProps) {
  // 自定义风格用第一张参考图
  const customImage = isCustom ? referenceImages?.[0] : undefined;
  const displayImage = customImage || thumbnailSrc;
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [shouldLoadImage, setShouldLoadImage] = useState(!displayImage);

  useEffect(() => {
    if (!displayImage) {
      setShouldLoadImage(true);
      return;
    }
    if (shouldLoadImage) return;
    const element = cardRef.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setShouldLoadImage(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setShouldLoadImage(true);
        observer.disconnect();
      },
      { rootMargin: "320px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [displayImage, shouldLoadImage]);

  return (
    <button
      {...triggerProps}
      type="button"
      className={cn(
        "group relative flex w-full min-w-0 flex-col overflow-hidden rounded-lg border bg-card text-left transition-[border-color] hover:border-primary/30 focus-visible:outline-2 focus-visible:outline-ring",
        isSelected
          ? "border-primary ring-1 ring-primary/30"
          : "border-border hover:border-primary/50",
        className,
      )}
      style={styleCardVisibilityStyle}
      onClick={(event) => {
        if (event.detail === 0 && !onClick) onDoubleClick?.();
        else onClick?.();
      }}
      onDoubleClick={onDoubleClick}
      aria-label={name}
    >
      {/* 缩略图区域 */}
      <div ref={cardRef} className="relative aspect-[4/3] w-full overflow-hidden bg-muted">
        {displayImage && shouldLoadImage ? (
          <>
            <LocalImage
              src={displayImage}
              alt={name}
              className="w-full h-full object-cover"
              loading="lazy"
              decoding="async"
              draggable={false}
            />
            <ResolutionBadge src={displayImage} />
          </>
        ) : displayImage ? (
          <div className="h-full w-full bg-muted/70" />
        ) : category ? (
          /* 内置风格：色块占位 + 分类标签 */
          <div className={cn(
            "w-full h-full flex flex-col items-center justify-center",
            CATEGORY_COLORS[category] || 'bg-muted/30'
          )}>
            <div className="text-lg font-bold">{CATEGORY_LABELS[category] || category}</div>
          </div>
        ) : (
          <div className="w-full h-full flex items-center justify-center text-muted-foreground text-xs">
            无参考图
          </div>
        )}
        {/* 自定义标记 */}
        {isCustom && (
          <div className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded text-[10px] bg-primary/80 text-primary-foreground">
            自定义
          </div>
        )}
      </div>

      {/* 信息区域 */}
      <div className="w-full space-y-0.5 p-2">
        <div className="text-sm font-medium truncate">{name}</div>
        {description && (
          <div className="text-xs text-muted-foreground line-clamp-2">
            {description}
          </div>
        )}
      </div>
    </button>
  );
}

export const StyleCard = memo(StyleCardComponent);
