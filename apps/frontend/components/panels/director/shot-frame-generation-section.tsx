// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

import {
  Image as ImageIcon,
  Loader2,
  Play,
  RotateCw,
  Sparkles,
  Video,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";

type FrameGenerationTarget = "start" | "end" | "video";

interface ShotFrameGenerationSectionProps {
  startImageUrl?: string;
  endImageUrl?: string;
  hasVideo: boolean;
  previewMode: FrameGenerationTarget;
  processingType: FrameGenerationTarget | null;
  isAngleSwitching: boolean;
  onPreviewFrame: (type: FrameGenerationTarget) => void;
  onGenerateImage?: (type: "start" | "end") => void | Promise<void>;
  onGenerateVideo?: () => void | Promise<void>;
  onAngleSwitchClick: (type: "start" | "end") => void;
}

export function ShotFrameGenerationSection({
  startImageUrl,
  endImageUrl,
  hasVideo,
  previewMode,
  processingType,
  isAngleSwitching,
  onPreviewFrame,
  onGenerateImage,
  onGenerateVideo,
  onAngleSwitchClick,
}: ShotFrameGenerationSectionProps) {
  const hasStartImage = !!startImageUrl;
  const hasEndImage = !!endImageUrl;

  return (
    <>
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ImageIcon className="w-3 h-3" />
          <span>关键帧</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div
            className={cn(
              "rounded-lg border overflow-hidden transition-all",
              previewMode === "start" ? "border-primary" : "border-border"
            )}
          >
            <button
              type="button"
              aria-label="预览起始帧"
              aria-pressed={previewMode === "start"}
              onClick={() => onPreviewFrame("start")}
              className="aspect-video bg-muted relative block w-full cursor-pointer rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-inset"
            >
              {startImageUrl ? (
                <>
                  <LocalImage src={startImageUrl} alt="镜头首帧" className="w-full h-full object-cover" />
                  <ResolutionBadge src={startImageUrl} />
                </>
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  <ImageIcon className="w-4 h-4 text-muted-foreground/30" />
                </div>
              )}
              {processingType === "start" && (
                <div className="absolute inset-0 bg-background/85 flex items-center justify-center">
                  <Loader2 className="w-4 h-4 text-foreground animate-spin" />
                </div>
              )}
            </button>
            <div className="p-1.5 space-y-1">
              <div className="flex items-center justify-between">
                <button type="button" className="rounded-sm text-[10px]" aria-pressed={previewMode === "start"} onClick={() => onPreviewFrame("start")}>起始帧</button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-5 px-1.5 text-[10px]"
                  onClick={(event) => {
                    event.stopPropagation();
                    onGenerateImage?.("start");
                  }}
                  disabled={processingType === "start" || !onGenerateImage}
                >
                  <Sparkles className="w-2.5 h-2.5 mr-0.5" />
                  {hasStartImage ? "重新" : "生成"}
                </Button>
              </div>
              {hasStartImage && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-5 w-full text-[10px] text-primary"
                  onClick={(event) => {
                    event.stopPropagation();
                    onAngleSwitchClick("start");
                  }}
                  disabled={isAngleSwitching}
                >
                  <RotateCw className="w-2.5 h-2.5 mr-0.5" />
                  视角
                </Button>
              )}
            </div>
          </div>

          <div
            className={cn(
              "rounded-lg border overflow-hidden transition-all",
              previewMode === "end" ? "border-primary" : "border-border"
            )}
          >
            <button
              type="button"
              aria-label="预览结束帧"
              aria-pressed={previewMode === "end"}
              onClick={() => onPreviewFrame("end")}
              className="aspect-video bg-muted relative block w-full cursor-pointer rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-inset"
            >
              {endImageUrl ? (
                <>
                  <LocalImage src={endImageUrl} alt="镜头结束帧" className="w-full h-full object-cover" />
                  <ResolutionBadge src={endImageUrl} />
                </>
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-[9px] text-muted-foreground/50">可选</span>
                </div>
              )}
              {processingType === "end" && (
                <div className="absolute inset-0 bg-background/85 flex items-center justify-center">
                  <Loader2 className="w-4 h-4 text-foreground animate-spin" />
                </div>
              )}
            </button>
            <div className="p-1.5 space-y-1">
              <div className="flex items-center justify-between">
                <button type="button" className="rounded-sm text-[10px]" aria-pressed={previewMode === "end"} onClick={() => onPreviewFrame("end")}>结束帧</button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-5 px-1.5 text-[10px]"
                  onClick={(event) => {
                    event.stopPropagation();
                    onGenerateImage?.("end");
                  }}
                  disabled={processingType === "end" || !onGenerateImage}
                >
                  <Sparkles className="w-2.5 h-2.5 mr-0.5" />
                  {hasEndImage ? "重新" : "生成"}
                </Button>
              </div>
              {hasEndImage && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-5 w-full text-[10px] text-primary"
                  onClick={(event) => {
                    event.stopPropagation();
                    onAngleSwitchClick("end");
                  }}
                  disabled={isAngleSwitching}
                >
                  <RotateCw className="w-2.5 h-2.5 mr-0.5" />
                  视角
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Video className="w-3 h-3" />
          <span>视频</span>
        </div>

        <div
          className={cn(
            "rounded-lg border overflow-hidden",
            previewMode === "video" ? "border-primary" : "border-border"
          )}
        >
          <button
            type="button"
            aria-label="预览镜头视频"
            aria-pressed={previewMode === "video"}
            className="aspect-video bg-muted relative block w-full cursor-pointer rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-inset"
            onClick={() => onPreviewFrame("video")}
          >
            {hasVideo ? (
              <>
                {startImageUrl && <LocalImage src={startImageUrl} alt="镜头首帧" className="w-full h-full object-cover" />}
                <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                  <div className="w-8 h-8 rounded-full bg-background/85 backdrop-blur-xs border border-border/40 flex items-center justify-center">
                    <Play className="w-4 h-4 text-foreground ml-0.5" />
                  </div>
                </div>
                <div className="absolute bottom-1 right-1 px-1.5 py-0.5 bg-success text-primary-foreground font-mono text-[9px] font-medium rounded-md border border-success/30 backdrop-blur-xs">
                  已生成
                </div>
              </>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center">
                <Video className="w-6 h-6 text-muted-foreground/30" />
              </div>
            )}
            {processingType === "video" && (
              <div className="absolute inset-0 bg-background/85 flex items-center justify-center">
                <Loader2 className="w-5 h-5 text-foreground animate-spin" />
              </div>
            )}
          </button>

          <div className="p-2">
            <Button
              className="w-full h-7 text-xs"
              variant={hasVideo ? "outline" : "default"}
              onClick={onGenerateVideo}
              disabled={!hasStartImage || processingType === "video" || !onGenerateVideo}
            >
              {processingType === "video" ? (
                <>
                  <Loader2 className="w-3 h-3 mr-1.5 animate-spin" />
                  生成中...
                </>
              ) : (
                <>
                  <Video className="w-3 h-3 mr-1.5" />
                  {hasVideo ? "重新生成视频" : "生成视频"}
                </>
              )}
            </Button>
            {!hasStartImage && (
              <p className="text-[9px] text-muted-foreground text-center mt-1">
                请先生成起始帧
              </p>
            )}
            {hasStartImage && !hasEndImage && (
              <p className="text-[9px] text-muted-foreground text-center mt-1">
                将使用单图模式 (Image-to-Video)
              </p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
