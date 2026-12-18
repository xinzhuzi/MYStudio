"use client";

import React, { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { readImageAsBase64 } from "@/lib/media/image-storage";
import { type SplitScene } from "@/stores/director/director-store";
import {
  Download,
  Grid2X2,
  Loader2,
  RotateCw,
  Sparkles,
  Square,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { usePreviewStore } from "@/stores/playback/preview-store";
import { useResolvedImageUrl } from "@/hooks/use-resolved-image-url";
import { CharacterSelector } from "./character-selector";
import { MediaLibrarySelector } from "./media-library-selector";
import { SceneLibrarySelector } from "./scene-library-selector";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";
import { toPreviewSrc } from "@/lib/media/preview-src";

export interface StoryboardSceneFrameSectionProps {
  scene: SplitScene;
  onUpdateNeedsEndFrame: (id: number, needsEndFrame: boolean) => void;
  onUpdateEndFrame: (id: number, imageUrl: string | null) => void;
  onUpdateCharacters: (id: number, characterIds: string[]) => void;
  onUpdateCharacterVariationMap?: (id: number, map: Record<string, string>) => void;
  onUpdateSceneReference?: (
    id: number,
    sceneLibraryId?: string,
    viewpointId?: string,
    referenceImage?: string,
    subViewId?: string,
  ) => void;
  onUpdateEndFrameSceneReference?: (
    id: number,
    sceneLibraryId?: string,
    viewpointId?: string,
    referenceImage?: string,
    subViewId?: string,
  ) => void;
  onGenerateEndFrame?: (sceneId: number) => void;
  onRemoveImage?: (sceneId: number) => void;
  onUploadImage?: (sceneId: number, imageDataUrl: string) => void;
  onAngleSwitch?: (sceneId: number, type: "start" | "end") => void;
  onQuadGrid?: (sceneId: number, type: "start" | "end") => void;
  onStopImageGeneration?: (sceneId: number) => void;
  onStopEndFrameGeneration?: (sceneId: number) => void;
  /** 1125 人审硬门:首帧图片人审唯一入口(批准后才能出视频;图片一变自动回待审)。 */
  onReviewImage?: (sceneId: number, review: { status: "approved" | "rejected"; reasons: string[] }) => void;
  isAngleSwitching?: boolean;
  isQuadGridGenerating?: boolean;
  isGeneratingAny?: boolean;
}

type FrameKind = "start" | "end";

interface FrameActionButtonsProps {
  kind: FrameKind;
  sceneId: number;
  onAngleSwitch?: (sceneId: number, type: FrameKind) => void;
  onQuadGrid?: (sceneId: number, type: FrameKind) => void;
  onDownload: () => void;
  onRemove: () => void;
  isAngleSwitching?: boolean;
  isQuadGridGenerating?: boolean;
}

function FrameActionButtons({
  kind,
  sceneId,
  onAngleSwitch,
  onQuadGrid,
  onDownload,
  onRemove,
  isAngleSwitching,
  isQuadGridGenerating,
}: FrameActionButtonsProps) {
  const label = kind === "start" ? "首帧" : "尾帧";
  return (
    <div
      className="absolute top-1 right-1 z-10 flex gap-1 opacity-0 group-hover/image:opacity-100 group-focus-within/image:opacity-100 transition-opacity"
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          onAngleSwitch?.(sceneId, kind);
        }}
        disabled={isAngleSwitching}
        className="p-0.5 rounded-md bg-background/80 hover:bg-background text-foreground border border-border/40 backdrop-blur-xs hover:border-warning/50 hover:text-warning disabled:opacity-50 transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70"
        title="切换视角"
        aria-label={`切换${label}视角`}
      >
        <RotateCw className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          onQuadGrid?.(sceneId, kind);
        }}
        disabled={isQuadGridGenerating}
        className="p-0.5 rounded-md bg-foreground/20 text-foreground hover:bg-primary/60 disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70"
        title="四宫格生成"
        aria-label={`${label}四宫格生成`}
      >
        <Grid2X2 className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          onDownload();
        }}
        className="p-0.5 rounded-md bg-foreground/20 text-foreground hover:bg-primary/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70"
        title={`下载${label}`}
        aria-label={`下载${label}`}
      >
        <Download className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          onRemove();
        }}
        className="p-0.5 rounded-md bg-background/80 hover:bg-background text-foreground border border-border/40 backdrop-blur-xs hover:border-destructive/50 hover:text-destructive transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70"
        title={`删除${label}`}
        aria-label={`删除${label}`}
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

function StopGenerationButton({
  sceneId,
  onStop,
  className = "mt-1",
}: {
  sceneId: number;
  onStop?: (sceneId: number) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label="停止生成"
      onClick={(event) => {
        event.stopPropagation();
        onStop?.(sceneId);
      }}
      className={`${className} px-2 py-0.5 rounded-md bg-destructive/80 hover:bg-destructive text-destructive-foreground text-[9px] flex items-center gap-0.5 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70`}
      title="停止生成"
    >
      <Square className="h-2.5 w-2.5" />停止
    </button>
  );
}

export function StoryboardSceneFrameSection({
  scene,
  onUpdateNeedsEndFrame,
  onUpdateEndFrame,
  onUpdateCharacters,
  onUpdateCharacterVariationMap,
  onUpdateSceneReference,
  onUpdateEndFrameSceneReference,
  onGenerateEndFrame,
  onRemoveImage,
  onUploadImage,
  onAngleSwitch,
  onQuadGrid,
  onStopImageGeneration,
  onStopEndFrameGeneration,
  onReviewImage,
  isAngleSwitching,
  isQuadGridGenerating,
  isGeneratingAny,
}: StoryboardSceneFrameSectionProps) {
  const [selectedFrameTarget, setSelectedFrameTarget] = useState<FrameKind>("start");
  const endFrameInputRef = useRef<HTMLInputElement>(null);
  const firstFrameInputRef = useRef<HTMLInputElement>(null);
  const { setPreviewItem } = usePreviewStore();
  const effectiveImageUrl = scene.imageDataUrl || scene.imageHttpUrl || "";
  const effectiveEndFrameUrl = scene.endFrameImageUrl || scene.endFrameHttpUrl || "";
  const resolvedImageUrl = useResolvedImageUrl(effectiveImageUrl);
  const resolvedEndFrameUrl = useResolvedImageUrl(effectiveEndFrameUrl);
  const hasImage = Boolean(effectiveImageUrl);
  const hasEndFrame = Boolean(effectiveEndFrameUrl);
  const isImageGenerating = scene.imageStatus === "generating" || scene.imageStatus === "uploading";

  const readUploadedImage = (
    event: React.ChangeEvent<HTMLInputElement>,
    onLoad: (dataUrl: string) => void,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (loadEvent) => {
      const dataUrl = loadEvent.target?.result;
      if (typeof dataUrl === "string") onLoad(dataUrl);
    };
    reader.readAsDataURL(file);
    event.target.value = "";
  };

  const handleFirstFrameUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    readUploadedImage(event, (dataUrl) => {
      onUploadImage?.(scene.id, dataUrl);
      toast.success(`分镜 ${scene.id + 1} 首帧已上传`);
    });
  };

  const handleEndFrameUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    readUploadedImage(event, (dataUrl) => {
      onUpdateEndFrame(scene.id, dataUrl);
      if (!scene.needsEndFrame) onUpdateNeedsEndFrame(scene.id, true);
      toast.success(`分镜 ${scene.id + 1} 尾帧已上传`);
    });
  };

  const handleDownloadImage = async (imageUrl: string, filename: string) => {
    try {
      const source = imageUrl.startsWith("local-image://")
        ? await readImageAsBase64(imageUrl)
        : imageUrl;
      if (!source) throw new Error("无法读取本地图片");
      const response = await fetch(source);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(`${filename} 下载完成`);
    } catch (error) {
      console.error("Download failed:", error);
      toast.error("下载失败");
    }
  };

  const renderFrame = (kind: FrameKind) => {
    const isStart = kind === "start";
    const url = isStart ? resolvedImageUrl : resolvedEndFrameUrl;
    const hasFrame = isStart ? hasImage : hasEndFrame;
    const isSelected = selectedFrameTarget === kind;
    const isGeneratingEnd = scene.endFrameStatus === "generating";
    const imageClass = isStart
      ? isSelected
        ? "border-primary border-solid"
        : "border-dashed border-muted-foreground/20 hover:border-primary/50"
      : isSelected
        ? "border-warning/40 border-solid"
        : scene.needsEndFrame
          ? "border-dashed border-warning/30 hover:border-warning/50"
          : "border-dashed border-primary/30 hover:border-primary/50";
    return (
      <div className="flex-1">
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelectedFrameTarget(kind)}
              className={cn(
                "text-[10px] px-1.5 py-0.5 rounded-md transition-colors",
                isSelected
                  ? isStart
                    ? "bg-primary/20 text-primary font-medium"
                    : "bg-warning/20 text-warning font-medium"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {isStart ? "首帧" : "尾帧"}
            </button>
            {!isStart && (
              <button
                type="button"
                aria-pressed={!!scene.needsEndFrame}
                onClick={() => onUpdateNeedsEndFrame(scene.id, !scene.needsEndFrame)}
                disabled={isGeneratingAny}
                className={cn(
                  "text-[9px] px-1 py-0.5 rounded-md transition-colors",
                  scene.needsEndFrame
                    ? "bg-warning/20 text-warning hover:bg-warning/30"
                    : "bg-muted text-muted-foreground/60 hover:bg-muted/80",
                )}
              >
                {scene.needsEndFrame ? "需要" : "可选"}
              </button>
            )}
          </div>
          <div className="flex items-center gap-1">
            {hasFrame && isStart && (
              scene.imageReview?.status === "approved" ? (
                <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-success/20 text-success">人审通过</span>
              ) : scene.imageReview?.status === "rejected" ? (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onReviewImage?.(scene.id, { status: "approved", reasons: [] });
                  }}
                  className="text-[9px] px-1.5 py-0.5 rounded-md bg-destructive/20 text-destructive hover:bg-destructive/30"
                >
                  已驳回·重审
                </button>
              ) : (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onReviewImage?.(scene.id, { status: "approved", reasons: [] });
                  }}
                  className="text-[9px] px-1.5 py-0.5 rounded-md bg-success/20 text-success hover:bg-success/30"
                >
                  通过人审
                </button>
              )
            )}
            {hasFrame && (
              <>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onAngleSwitch?.(scene.id, kind);
                  }}
                  disabled={isAngleSwitching}
                  className="text-[9px] px-1.5 py-0.5 rounded-md bg-warning/20 text-warning hover:bg-warning/30 disabled:opacity-50 flex items-center gap-0.5"
                >
                  <RotateCw className="h-2.5 w-2.5" />视角
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onQuadGrid?.(scene.id, kind);
                  }}
                  disabled={isQuadGridGenerating}
                  className="text-[9px] px-1.5 py-0.5 rounded-md bg-primary/15 text-primary hover:bg-primary/25 disabled:opacity-50 flex items-center gap-0.5"
                >
                  <Grid2X2 className="h-2.5 w-2.5" />四宫格
                </button>
              </>
            )}
            {!isStart && !hasFrame && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onGenerateEndFrame?.(scene.id);
                }}
                disabled={isGeneratingAny || isGeneratingEnd}
                className={cn(
                  "text-[9px] px-1.5 py-0.5 rounded-md disabled:opacity-50",
                  scene.needsEndFrame
                    ? "bg-warning/20 text-warning hover:bg-warning/30"
                    : "bg-primary/20 text-primary hover:bg-primary/30",
                )}
              >
                {isGeneratingEnd ? (
                  <span className="flex items-center gap-0.5">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />{scene.endFrameProgress}%
                  </span>
                ) : (
                  <span className="flex items-center gap-0.5"><Sparkles className="h-2.5 w-2.5" />AI生成</span>
                )}
              </button>
            )}
          </div>
        </div>
        <div
          className={cn(
            "aspect-video bg-muted rounded-lg cursor-pointer relative group/image overflow-hidden border-2 transition-colors",
            imageClass,
          )}
        >
          {/* 键盘可达的主操作层:铺满画格,图片/占位内容让点击穿透到它 */}
          <button
            type="button"
            aria-label={
              hasFrame
                ? `预览分镜 ${scene.id + 1} ${isStart ? "首帧" : "尾帧"}`
                : `上传分镜 ${scene.id + 1} ${isStart ? "首帧" : "尾帧"}`
            }
            className="absolute inset-0 z-0 rounded-lg focus-visible:z-[1] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-inset"
            onClick={() => {
              setSelectedFrameTarget(kind);
              if (hasFrame && url) {
                setPreviewItem({ type: "image", url, name: `分镜 ${scene.id + 1} ${isStart ? "首帧" : "尾帧"}` });
              } else {
                (isStart ? firstFrameInputRef : endFrameInputRef).current?.click();
              }
            }}
          />
          {hasFrame ? (
            <>
              <LocalImage
                src={url || ""}
                alt={`分镜 ${scene.id + 1} ${isStart ? "首帧" : "尾帧"}`}
                className="pointer-events-none relative w-full h-full object-cover"
              />
              <ResolutionBadge src={url ? toPreviewSrc(url) : undefined} />
              <FrameActionButtons
                kind={kind}
                sceneId={scene.id}
                onAngleSwitch={onAngleSwitch}
                onQuadGrid={onQuadGrid}
                onDownload={() => void handleDownloadImage(url || "", `分镜${scene.id + 1}_${isStart ? "首帧" : "尾帧"}.png`)}
                onRemove={() => {
                  if (isStart) {
                    onRemoveImage?.(scene.id);
                    toast.success(`分镜 ${scene.id + 1} 首帧已移除`);
                  } else {
                    onUpdateEndFrame(scene.id, null);
                    toast.success(`分镜 ${scene.id + 1} 尾帧已移除`);
                  }
                }}
                isAngleSwitching={isAngleSwitching}
                isQuadGridGenerating={isQuadGridGenerating}
              />
              {((isStart && scene.imageSource === "ai-generated") || (!isStart && scene.endFrameSource === "ai-generated")) && (
                <span className={cn("pointer-events-none absolute bottom-0.5 left-0.5 text-[8px] font-medium px-1 rounded border backdrop-blur-xs", isStart ? "bg-primary text-primary-foreground border-primary/30" : "bg-warning text-warning-foreground border-warning/30")}>AI</span>
              )}
            </>
          ) : isGeneratingEnd && !isStart ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-warning/10">
              <Loader2 className="h-4 w-4 text-warning animate-spin" />
              <span className="text-[10px] text-warning">生成中 {scene.endFrameProgress}%</span>
              <StopGenerationButton sceneId={scene.id} onStop={onStopEndFrameGeneration} className="mt-0.5" />
            </div>
          ) : !isStart && scene.needsEndFrame ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-warning/5"><span className="text-warning text-lg">◉</span><span className="text-[10px] text-warning/70">需要尾帧</span></div>
          ) : (
            <div className={cn("w-full h-full flex flex-col items-center justify-center gap-1", isStart ? "" : "bg-primary/5")}>
              <Upload className={cn("h-4 w-4", isStart ? "text-muted-foreground/50" : "text-primary/60")} />
              <span className={cn("text-[10px]", isStart ? "text-muted-foreground/50" : "text-primary/60")}>{isStart ? "上传" : "上传/生成"}</span>
            </div>
          )}
          {isStart && isImageGenerating && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-panel-elevated/90 text-foreground backdrop-blur-sm">
              <Loader2 className="h-4 w-4 text-foreground animate-spin" />
              <span className="text-[10px] text-foreground">生成中 {scene.imageProgress}%</span>
              <StopGenerationButton sceneId={scene.id} onStop={onStopImageGeneration} />
            </div>
          )}
        </div>
        <input
          ref={isStart ? firstFrameInputRef : endFrameInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={isStart ? handleFirstFrameUpload : handleEndFrameUpload}
        />
      </div>
    );
  };

  return (
    <div className="p-2 space-y-2">
      <div className="flex gap-2">
        {renderFrame("start")}
        {renderFrame("end")}
        <div className="flex flex-col gap-1 justify-end">
          <CharacterSelector
            selectedIds={scene.characterIds || []}
            onChange={(ids) => onUpdateCharacters(scene.id, ids)}
            characterVariationMap={scene.characterVariationMap}
            onChangeVariation={(charId, variationId) => {
              const current = { ...(scene.characterVariationMap || {}) };
              if (variationId) current[charId] = variationId;
              else delete current[charId];
              onUpdateCharacterVariationMap?.(scene.id, current);
            }}
            disabled={isGeneratingAny}
          />
          {onUpdateSceneReference && (
            <SceneLibrarySelector
              sceneId={scene.id}
              selectedSceneLibraryId={scene.sceneLibraryId}
              selectedViewpointId={scene.viewpointId}
              selectedSubViewId={scene.subViewId}
              isEndFrame={false}
              onChange={(sceneLibraryId, viewpointId, referenceImage, subViewId) => onUpdateSceneReference(scene.id, sceneLibraryId, viewpointId, referenceImage, subViewId)}
              disabled={isGeneratingAny}
            />
          )}
          {selectedFrameTarget === "end" && onUpdateEndFrameSceneReference && (
            <SceneLibrarySelector
              sceneId={scene.id}
              selectedSceneLibraryId={scene.endFrameSceneLibraryId}
              selectedViewpointId={scene.endFrameViewpointId}
              selectedSubViewId={scene.endFrameSubViewId}
              isEndFrame={true}
              onChange={(sceneLibraryId, viewpointId, referenceImage, subViewId) => onUpdateEndFrameSceneReference(scene.id, sceneLibraryId, viewpointId, referenceImage, subViewId)}
              disabled={isGeneratingAny}
            />
          )}
          {onUploadImage && (
            <MediaLibrarySelector
              sceneId={scene.id}
              isEndFrame={selectedFrameTarget === "end"}
              onSelect={(imageUrl) => selectedFrameTarget === "start" ? onUploadImage(scene.id, imageUrl) : onUpdateEndFrame(scene.id, imageUrl)}
              disabled={isGeneratingAny}
            />
          )}
        </div>
      </div>
    </div>
  );
}
