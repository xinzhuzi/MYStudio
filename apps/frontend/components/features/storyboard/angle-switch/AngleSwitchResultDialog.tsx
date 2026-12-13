// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * Angle Switch Result Dialog
 * 视角切换结果预览对话框
 */

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Check, X, RotateCw, Download } from "lucide-react";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";
import { toPreviewSrc } from "@/lib/media/preview-src";

export interface AngleSwitchResult {
  originalImage: string;
  newImage: string;
  angleLabel: string;
}

export interface AngleSwitchHistoryItem {
  imageUrl: string;
  angleLabel: string;
  timestamp: number;
}

export interface AngleSwitchResultDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  result: AngleSwitchResult | null;
  history?: AngleSwitchHistoryItem[];
  selectedHistoryIndex?: number;
  onSelectHistory?: (index: number) => void;
  onApply: () => void;
  onRegenerate: () => void;
  onPreviewInCenter?: (imageUrl: string, label: string) => void;
}

export function AngleSwitchResultDialog({
  open,
  onOpenChange,
  result,
  history = [],
  selectedHistoryIndex = -1,
  onSelectHistory,
  onApply,
  onRegenerate,
  onPreviewInCenter: _onPreviewInCenter,
}: AngleSwitchResultDialogProps) {
  if (!result) return null;

  const currentImage = selectedHistoryIndex >= 0 && history[selectedHistoryIndex]
    ? history[selectedHistoryIndex].imageUrl
    : result.newImage;
  const currentLabel = selectedHistoryIndex >= 0 && history[selectedHistoryIndex]
    ? history[selectedHistoryIndex].angleLabel
    : result.angleLabel;

  const handleDownload = async (imageUrl: string, filename: string) => {
    try {
      const response = await fetch(imageUrl);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Download failed:", error);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] w-[min(896px,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-border/60 px-6 pb-4 pt-5 pr-12">
          <DialogTitle className="text-sm">视角切换 - 选择结果</DialogTitle>
          <DialogDescription className="sr-only">
            对比原图和生成结果，选择并应用新视角
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto scrollbar-thin px-6 py-4">
          {/* 当前对比 */}
          <div className="grid grid-cols-2 gap-3">
            {/* 原图 */}
            <div>
              <div className="text-xs text-muted-foreground mb-1">原图</div>
              <div className="relative aspect-video bg-muted rounded overflow-hidden border-2 border-border">
                <LocalImage
                  src={result.originalImage}
                  alt="原图"
                  className="w-full h-full object-cover"
                />
                <ResolutionBadge src={toPreviewSrc(result.originalImage)} />
              </div>
            </div>

            {/* 当前选中 */}
            <div>
              <div className="text-xs text-primary mb-1">当前选中</div>
              <div className="relative aspect-video bg-muted rounded overflow-hidden border-2 border-primary">
                <LocalImage
                  src={currentImage}
                  alt="当前选中"
                  className="w-full h-full object-cover"
                />
                <ResolutionBadge src={toPreviewSrc(currentImage)} />
              </div>
              <div className="text-xs text-center mt-1 text-muted-foreground">{currentLabel}</div>
            </div>
          </div>

          {/* 历史记录 */}
          {history.length > 0 && (
            <div>
              <div className="text-xs text-muted-foreground mb-2">历史记录 ({history.length}张)</div>
              <div className="flex gap-2 overflow-x-auto scrollbar-thin p-1">
                {history.map((item, index) => (
                  <button
                    type="button"
                    aria-label={item.angleLabel}
                    aria-pressed={selectedHistoryIndex === index}
                    key={item.timestamp}
                    onClick={() => onSelectHistory?.(index)}
                    className={`relative shrink-0 w-32 aspect-video rounded-md overflow-hidden border-2 transition-all ${
                      selectedHistoryIndex === index
                        ? "border-primary ring-2 ring-primary ring-offset-1"
                        : "border-border hover:border-primary/50"
                    }`}
                  >
                    <LocalImage
                      src={item.imageUrl}
                      alt={item.angleLabel}
                      className="w-full h-full object-cover"
                    />
                    <ResolutionBadge src={toPreviewSrc(item.imageUrl)} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 flex-row flex-wrap justify-end gap-2 space-x-0 border-t border-border/60 bg-card/40 px-6 py-4">
          <Button 
            type="button"
            variant="outline" 
            size="sm"
            onClick={() => handleDownload(currentImage, `angle-switch-${Date.now()}.png`)}
          >
            <Download className="h-4 w-4 mr-2" />
            下载
          </Button>
          <Button type="button" variant="paid" onClick={onRegenerate}>
            <RotateCw className="h-4 w-4 mr-2" />
            重新生成
          </Button>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            <X className="h-4 w-4 mr-2" />
            取消
          </Button>
          <Button type="button" variant="primary" onClick={onApply}>
            <Check className="h-4 w-4 mr-2" />
            应用
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
