// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * Quad Grid Result Dialog - 四宫格结果对话框
 * 展示2x2切图结果，支持选择/应用/复制到其他分镜/保存到素材库
 */

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Check,
  X,
  Copy,
  Download,
  Grid2X2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";
import { toPreviewSrc } from "@/lib/media/preview-src";

export interface QuadGridResult {
  originalImage: string;
  images: string[]; // 4张切图
  variationType: string;
  variationLabels: string[];
}

export interface QuadGridResultDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  result: QuadGridResult | null;
  frameType: "start" | "end";
  currentSceneId: number;
  availableScenes: { id: number; label: string }[];
  onApply: (imageIndex: number) => void;
  onCopyToScene: (imageIndex: number, targetSceneId: number, targetFrameType: "start" | "end") => void;
}

export function QuadGridResultDialog(props: QuadGridResultDialogProps) {
  return <QuadGridResultContent key={`${props.open}:${props.currentSceneId}:${props.frameType}`} {...props} />;
}

function QuadGridResultContent({
  open,
  onOpenChange,
  result,
  frameType,
  currentSceneId,
  availableScenes,
  onApply,
  onCopyToScene,
}: QuadGridResultDialogProps) {
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [copyTargetScene, setCopyTargetScene] = useState<string>("");
  const [copyTargetFrame, setCopyTargetFrame] = useState<"start" | "end">("start");

  if (!result) return null;

  const handleDownload = async (imageUrl: string, index: number) => {
    try {
      const response = await fetch(imageUrl);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `quad-grid-${result.variationType}-${index + 1}-${Date.now()}.png`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Download failed:", error);
    }
  };

  // 过滤掉当前分镜
  const otherScenes = availableScenes.filter((s) => s.id !== currentSceneId);
  const targetScene = otherScenes.find(scene => scene.id.toString() === copyTargetScene);
  const activeIndex = result.images[selectedIndex] ? selectedIndex : 0;
  const canApply = Boolean(result.images[activeIndex]);

  const handleCopyToScene = () => {
    if (targetScene && canApply) onCopyToScene(activeIndex, targetScene.id, copyTargetFrame);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] w-[min(680px,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-border/60 px-6 pb-4 pt-5 pr-12">
          <DialogTitle className="text-sm text-foreground flex items-center gap-2">
            <Grid2X2 className="h-4 w-4 text-info" />
            四宫格结果 - {frameType === "start" ? "首帧" : "尾帧"}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            点击选择图片，可应用到当前分镜或复制到其他分镜
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto scrollbar-thin px-6 py-4">
          {/* 原图 + 四宫格对比 */}
          <div className="flex flex-col gap-4 sm:flex-row">
            {/* 原图 */}
            <div className="w-full sm:w-1/4">
              <div className="text-[10px] text-muted-foreground mb-1">锚点原图</div>
              <div className="relative aspect-video overflow-hidden rounded-md border border-border">
                <LocalImage
                  src={result.originalImage}
                  alt="原图"
                  className="w-full h-full object-cover"
                />
                <ResolutionBadge src={toPreviewSrc(result.originalImage)} />
              </div>
            </div>

            {/* 四宫格结果 */}
            <div className="min-w-0 flex-1">
              <div className="text-[10px] text-muted-foreground mb-1">
                四宫格结果 ({result.variationType})
              </div>
              <div className="grid grid-cols-2 gap-2">
                {result.images.map((img, index) => (
                  <div
                    key={index}
                    className={cn(
                      "relative flex min-w-0 flex-col overflow-hidden rounded-md border-2 transition-colors",
                      activeIndex === index
                        ? "border-viz-selection ring-2 ring-viz-selection/30"
                        : "border-border hover:border-primary/40"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedIndex(index)}
                      aria-pressed={activeIndex === index}
                      aria-label={`选择 ${result.variationLabels[index] ?? index + 1}`}
                      className="relative block aspect-video w-full rounded-t-sm bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    >
                      <LocalImage
                        src={img}
                        alt={result.variationLabels[index] ?? `结果 ${index + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <ResolutionBadge src={toPreviewSrc(img)} className="right-1.5 left-auto top-1.5" />
                      {activeIndex === index && (
                        <span className="absolute left-1.5 top-1.5 rounded border border-primary/40 bg-primary px-1 py-0.5 text-[9px] font-medium text-primary-foreground">
                          已选中
                        </span>
                      )}
                    </button>
                    <div className="flex min-w-0 items-center gap-2 border-t border-border/50 bg-card/85 px-2 py-1">
                      <span className="min-w-0 flex-1 truncate font-mono text-[10px]" title={result.variationLabels[index]}>
                        {index + 1}. {result.variationLabels[index]}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDownload(img, index)}
                        className="shrink-0 rounded-md p-1 text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                        aria-label={`下载 ${result.variationLabels[index] ?? index + 1}`}
                        title="下载"
                      >
                        <Download className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 复制到其他分镜 */}
          {otherScenes.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded border border-border bg-muted/50 p-3">
              <span className="text-xs text-muted-foreground whitespace-nowrap">
                复制到:
              </span>
              <Select value={targetScene ? copyTargetScene : ""} onValueChange={setCopyTargetScene}>
                <SelectTrigger aria-label="目标分镜" className="h-7 w-[140px] max-w-full min-w-0 border-border bg-muted/60 text-xs">
                  <SelectValue placeholder="选择分镜" />
                </SelectTrigger>
                <SelectContent>
                  {otherScenes.map((scene) => (
                    <SelectItem key={scene.id} value={scene.id.toString()} className="text-xs">
                      {scene.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={copyTargetFrame} onValueChange={(v) => setCopyTargetFrame(v as "start" | "end")}>
                <SelectTrigger aria-label="目标帧" className="w-[80px] h-7 text-xs bg-muted/60 border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="start" className="text-xs">首帧</SelectItem>
                  <SelectItem value="end" className="text-xs">尾帧</SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleCopyToScene}
                disabled={!targetScene || !canApply}
                className="h-7 text-xs border-border"
              >
                <Copy className="h-3 w-3 mr-1" />
                复制
              </Button>
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 flex-row flex-wrap justify-end gap-2 space-x-0 border-t border-border/60 bg-card/40 px-6 py-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="h-8 text-xs border-border"
          >
            <X className="h-3 w-3 mr-1" />
            关闭
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => onApply(activeIndex)}
            disabled={!canApply}
            className="h-8 text-xs"
          >
            <Check className="h-3 w-3 mr-1" />
            应用到{frameType === "start" ? "首帧" : "尾帧"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
