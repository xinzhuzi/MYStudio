// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * GroupRefManager — S级组级 @引用管理器
 *
 * 功能：
 * - 自动收集：角色参考图、场景参考图、首帧图片 → 只读展示
 * - 手动上传：视频引用（运镜/动作复刻）、音频引用（节奏/BGM）
 * - 配额条：≤9 图片 + ≤3 视频 + ≤3 音频，总 ≤12
 * - 删除已上传的视频/音频引用
 *
 * Seedance 2.0 限制:
 * - images: ≤9, videos: ≤3 (≤15s each), audios: ≤3 (MP3, ≤15s), total: ≤12
 */

import React, { useCallback, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  ImageIcon,
  Film,
  Music,
  X,
  AlertCircle,
  User,
  MapPin,
  Clapperboard,
  Plus,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { toast } from "sonner";
import type { SplitScene } from "@/stores/director/director-store";
import type { Character } from "@/stores/library/character-library-store";
import type { Scene } from "@/stores/library/scene-store";
import type { ShotGroup, AssetRef } from "@/stores/sclass/sclass-store";
import { useSClassStore } from "@/stores/sclass/sclass-store";
import {
  collectCharacterRefs,
  collectSceneRefs,
  collectFirstFrameRefs,
  SEEDANCE_LIMITS,
} from "./sclass-prompt-builder";
import { useResolvedImageUrl } from "@/hooks/use-resolved-image-url";
import { LocalImage } from "@/components/ui/local-image";

// ==================== Props ====================

export interface GroupRefManagerProps {
  group: ShotGroup;
  scenes: SplitScene[];
  characters: Character[];
  sceneLibrary: Scene[];
  /** 是否只读 */
  readOnly?: boolean;
}

// ==================== Sub-components ====================

/** 缩略图：支持 base64/http/local-image:// */
function RefThumbnail({
  src,
  alt,
  type,
}: {
  src: string;
  alt: string;
  type: "image" | "video" | "audio";
}) {
  const resolved = useResolvedImageUrl(src);

  if (type === "audio") {
    return (
      <div className="w-10 h-10 rounded bg-success/10 flex items-center justify-center">
        <Music className="h-4 w-4 text-success" />
      </div>
    );
  }

  if (type === "video") {
    return (
      <div className="w-10 h-10 rounded bg-viz-status-c/10 flex items-center justify-center">
        <Film className="h-4 w-4 text-viz-status-c" />
      </div>
    );
  }

  return resolved ? (
    <LocalImage
      src={resolved}
      alt={alt}
      fallbackLabel=""
      className="w-10 h-10 rounded object-cover border"
    />
  ) : (
    <div className="w-10 h-10 rounded bg-muted flex items-center justify-center">
      <ImageIcon className="h-4 w-4 text-muted-foreground" />
    </div>
  );
}

/** 配额进度条 */
function QuotaBar({
 
  icon,
  current,
  max,
  color,
}: {
  label: string;
  icon: React.ReactNode;
  current: number;
  max: number;
  color: string;
}) {
  const over = current > max;
  const pct = Math.min((current / max) * 100, 100);
  return (
    <div className="flex items-center gap-1.5 text-xs">
      {icon}
      <span className={cn(over && "text-destructive font-medium")}>
        {current}/{max}
      </span>
      <div className="w-16 h-1.5 bg-muted rounded-full overflow-hidden">
        <div
          className={cn("h-full rounded-full transition-all", over ? "bg-destructive" : color)}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

// ==================== Main Component ====================

export function GroupRefManager({
  group,
  scenes,
  characters,
  sceneLibrary,
  readOnly = false,
}: GroupRefManagerProps) {
  const { addAssetRef, removeAssetRef } = useSClassStore();
  const videoInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState<"video" | "audio" | null>(null);

  // ========== 自动收集的图片引用 ==========
  const autoImages = useMemo(() => {
    const allCharIds = Array.from(
      new Set(scenes.flatMap((s) => s.characterIds || []))
    );
    const charRefs = collectCharacterRefs(allCharIds, characters);
    const sceneRefs = collectSceneRefs(scenes, sceneLibrary);
    const frameRefs = collectFirstFrameRefs(scenes);

    return {
      charRefs,
      sceneRefs,
      frameRefs,
      total: charRefs.length + sceneRefs.length + frameRefs.length,
      truncated: charRefs.length + sceneRefs.length + frameRefs.length > SEEDANCE_LIMITS.maxImages,
    };
  }, [scenes, characters, sceneLibrary]);

  const imageCount = Math.min(autoImages.total, SEEDANCE_LIMITS.maxImages);
  const videoRefs = group.videoRefs || [];
  const audioRefs = group.audioRefs || [];
  const totalFiles = imageCount + videoRefs.length + audioRefs.length;

  // ========== 文件上传处理 ==========
  const handleFileUpload = useCallback(
    async (files: FileList | null, type: "video" | "audio") => {
      if (readOnly || !files?.length) return;
      const projectId = useSClassStore.getState().activeProjectId;
      if (!projectId) return;

      const limits = type === "video"
        ? { max: SEEDANCE_LIMITS.maxVideos, label: "视频" }
        : { max: SEEDANCE_LIMITS.maxAudios, label: "音频" };

      for (let i = 0; i < files.length; i++) {
        const file = files[i];

        // 文件类型检查
        if (!file.type.startsWith(`${type}/`)) {
          toast.error(`不支持的文件类型: ${file.name}`);
          continue;
        }

        // 读取为 data URL
        // 检查时长（视频/音频都需 ≤15s）
        let dataUrl: string;
        let duration: number;
        try {
          dataUrl = await readFileAsDataUrl(file);
          duration = await getMediaDuration(dataUrl, type);
        } catch {
          toast.error(`无法读取${limits.label}：${file.name}`);
          continue;
        }
        if (duration > SEEDANCE_LIMITS.maxDuration) {
          toast.error(`${file.name} 时长 ${Math.round(duration)}s 超出 ${SEEDANCE_LIMITS.maxDuration}s 限制`);
          continue;
        }

        const state = useSClassStore.getState();
        if (state.activeProjectId !== projectId) return;
        const liveGroup = state.projects[projectId]?.shotGroups.find((item) => item.id === group.id);
        if (!liveGroup) return;
        const videos = liveGroup.videoRefs ?? [];
        const audios = liveGroup.audioRefs ?? [];
        const refs = type === "video" ? videos : audios;
        if (refs.length >= limits.max) {
          toast.error(`${limits.label}引用已达上限 ${limits.max} 个`);
          break;
        }
        if (imageCount + videos.length + audios.length >= SEEDANCE_LIMITS.maxTotalFiles) {
          toast.error(`总文件数已达上限 ${SEEDANCE_LIMITS.maxTotalFiles}`);
          break;
        }
        const prefix = `@${limits.label}`;
        const maxIndex = refs.reduce((max, ref) => {
          const suffix = ref.tag.startsWith(prefix) ? ref.tag.slice(prefix.length) : "";
          const index = Number(suffix);
          return Number.isSafeInteger(index) && index > max ? index : max;
        }, 0);
        const asset: AssetRef = {
          id: `${type}_upload_${crypto.randomUUID()}`,
          type,
          tag: `${prefix}${maxIndex + 1}`,
          localUrl: dataUrl,
          httpUrl: null,
          fileName: file.name,
          fileSize: file.size,
          duration: Math.round(duration * 10) / 10,
          purpose: type === "video" ? 'camera_replicate' : 'bgm',
        };

        addAssetRef(group.id, asset);
        toast.success(`已添加 ${type === "video" ? "视频" : "音频"}引用: ${file.name}`);
      }
    },
    [group.id, imageCount, readOnly, addAssetRef]
  );

  // 删除引用
  const handleRemoveRef = useCallback(
    (assetId: string, fileName: string) => {
      removeAssetRef(group.id, assetId);
      toast.info(`已移除: ${fileName}`);
    },
    [group.id, removeAssetRef]
  );

  // 拖放处理
  const handleDrop = useCallback(
    (e: React.DragEvent, type: "video" | "audio") => {
      e.preventDefault();
      setIsDragOver(null);
      handleFileUpload(e.dataTransfer.files, type);
    },
    [handleFileUpload]
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent, type: "video" | "audio") => {
      e.preventDefault();
      setIsDragOver(type);
    },
    []
  );

  return (
    <div className="px-3 py-2 border-t bg-muted/5 space-y-2">
      {/* ========== 配额总览 ========== */}
      <div className="flex items-center gap-4 flex-wrap">
        <span className="text-xs font-medium text-muted-foreground">@引用素材</span>
        <QuotaBar
          label="图片"
          icon={<ImageIcon className="h-3 w-3 text-primary" />}
          current={imageCount}
          max={SEEDANCE_LIMITS.maxImages}
          color="bg-primary"
        />
        <QuotaBar
          label="视频"
          icon={<Film className="h-3 w-3 text-viz-status-c" />}
          current={videoRefs.length}
          max={SEEDANCE_LIMITS.maxVideos}
          color="bg-viz-status-c"
        />
        <QuotaBar
          label="音频"
          icon={<Music className="h-3 w-3 text-success" />}
          current={audioRefs.length}
          max={SEEDANCE_LIMITS.maxAudios}
          color="bg-success"
        />
        <div className={cn(
          "text-xs px-1.5 py-0.5 rounded",
          totalFiles > SEEDANCE_LIMITS.maxTotalFiles
            ? "bg-destructive/10 text-destructive font-medium"
            : "bg-muted text-muted-foreground"
        )}>
          总 {totalFiles}/{SEEDANCE_LIMITS.maxTotalFiles}
        </div>
      </div>

      {/* ========== 自动收集的图片引用（折叠展示） ========== */}
      <AutoImageSection
        charRefs={autoImages.charRefs}
        sceneRefs={autoImages.sceneRefs}
        frameRefs={autoImages.frameRefs}
        truncated={autoImages.truncated}
      />

      {/* ========== 视频引用上传区 ========== */}
      <div className="space-y-1">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Film className="h-3 w-3 text-viz-status-c" />
          <span>视频引用 — 运镜/动作复刻</span>
        </div>

        {/* 已上传的视频 */}
        {videoRefs.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {videoRefs.map((ref) => (
              <RefChip
                key={ref.id}
                ref_={ref}
                onRemove={readOnly ? undefined : () => handleRemoveRef(ref.id, ref.fileName)}
              />
            ))}
          </div>
        )}

        {/* 上传区 */}
        {!readOnly && videoRefs.length < SEEDANCE_LIMITS.maxVideos && (
          <UploadZone
            type="video"
            isDragOver={isDragOver === "video"}
            onDrop={(e) => handleDrop(e, "video")}
            onDragOver={(e) => handleDragOver(e, "video")}
            onDragLeave={() => setIsDragOver(null)}
            onClick={() => videoInputRef.current?.click()}
          />
        )}
        <input
          ref={videoInputRef}
          type="file"
          accept="video/mp4,video/webm,video/quicktime"
          multiple
          className="hidden"
          onChange={(e) => {
            handleFileUpload(e.target.files, "video");
            e.target.value = "";
          }}
        />
      </div>

      {/* ========== 音频引用上传区 ========== */}
      <div className="space-y-1">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Music className="h-3 w-3 text-success" />
          <span>音频引用 — 节奏/BGM</span>
        </div>

        {/* 已上传的音频 */}
        {audioRefs.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {audioRefs.map((ref) => (
              <RefChip
                key={ref.id}
                ref_={ref}
                onRemove={readOnly ? undefined : () => handleRemoveRef(ref.id, ref.fileName)}
              />
            ))}
          </div>
        )}

        {/* 上传区 */}
        {!readOnly && audioRefs.length < SEEDANCE_LIMITS.maxAudios && (
          <UploadZone
            type="audio"
            isDragOver={isDragOver === "audio"}
            onDrop={(e) => handleDrop(e, "audio")}
            onDragOver={(e) => handleDragOver(e, "audio")}
            onDragLeave={() => setIsDragOver(null)}
            onClick={() => audioInputRef.current?.click()}
          />
        )}
        <input
          ref={audioInputRef}
          type="file"
          accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg"
          multiple
          className="hidden"
          onChange={(e) => {
            handleFileUpload(e.target.files, "audio");
            e.target.value = "";
          }}
        />
      </div>

      {/* ========== 超限警告 ========== */}
      {totalFiles > SEEDANCE_LIMITS.maxTotalFiles && (
        <div className="flex items-start gap-1.5 text-xs text-destructive bg-destructive/5 rounded p-1.5">
          <AlertCircle className="h-3 w-3 mt-0.5 shrink-0" />
          <span>总文件数 {totalFiles} 超出 Seedance 2.0 限制 ({SEEDANCE_LIMITS.maxTotalFiles})，请移除部分引用</span>
        </div>
      )}
    </div>
  );
}

// ==================== Auto-collected Images Section ====================

function AutoImageSection({
  charRefs,
  sceneRefs,
  frameRefs,
  truncated,
}: {
  charRefs: AssetRef[];
  sceneRefs: AssetRef[];
  frameRefs: AssetRef[];
  truncated: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const totalCount = charRefs.length + sceneRefs.length + frameRefs.length;

  if (totalCount === 0) {
    return (
      <div className="text-xs text-muted-foreground/60 py-1">
        暂无自动收集的图片引用（请先生成首帧图片、关联角色或场景）
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        aria-expanded={expanded}
        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors rounded-md"
        onClick={() => setExpanded(!expanded)}
      >
        <ImageIcon className="h-3 w-3 text-primary" />
        <span>
          自动收集 {totalCount} 张图片
          {truncated && <span className="text-warning ml-1">(超出限制已截断至 {SEEDANCE_LIMITS.maxImages})</span>}
        </span>
        <span className="text-[10px]">{expanded ? "▼" : "▶"}</span>
      </button>

      {expanded && (
        <div className="space-y-1.5 pl-1">
          {/* 首帧图 */}
          {frameRefs.length > 0 && (
            <RefGroup
              label="首帧"
              icon={<Clapperboard className="h-3 w-3 text-primary" />}
              refs={frameRefs}
            />
          )}
          {/* 角色图 */}
          {charRefs.length > 0 && (
            <RefGroup
              label="角色"
              icon={<User className="h-3 w-3 text-warning" />}
              refs={charRefs}
            />
          )}
          {/* 场景图 */}
          {sceneRefs.length > 0 && (
            <RefGroup
              label="场景"
              icon={<MapPin className="h-3 w-3 text-success" />}
              refs={sceneRefs}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** 引用分组展示 */
function RefGroup({
  label,
  icon,
  refs,
}: {
  label: string;
  icon: React.ReactNode;
  refs: AssetRef[];
}) {
  return (
    <div className="flex items-center gap-1.5">
      {icon}
      <span className="text-[10px] text-muted-foreground w-8">{label}</span>
      <div className="flex gap-1 overflow-x-auto">
        {refs.map((ref) => (
          <TooltipProvider key={ref.id}>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="shrink-0">
                  <RefThumbnail src={ref.localUrl} alt={ref.fileName} type="image" />
                </div>
              </TooltipTrigger>
              <TooltipContent>
                <p className="text-xs">{ref.fileName}</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        ))}
      </div>
    </div>
  );
}

// ==================== Upload Zone ====================

function UploadZone({
  type,
  isDragOver,
  onDrop,
  onDragOver,
  onDragLeave,
  onClick,
}: {
  type: "video" | "audio";
  isDragOver: boolean;
  onDrop: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  onClick: () => void;
}) {
  const isVideo = type === "video";
  return (
    <button
      type="button"
      className={cn(
        "flex items-center gap-2 rounded-md border border-dashed px-2 py-1.5 transition-colors",
        isDragOver
          ? isVideo
            ? "border-viz-status-c/40 bg-viz-status-c/10"
            : "border-success/40 bg-success/10"
          : "border-muted-foreground/20 hover:border-muted-foreground/40 hover:bg-muted/30"
      )}
      onDrop={onDrop}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onClick={onClick}
    >
      <Plus className={cn("h-3 w-3", isVideo ? "text-viz-status-c" : "text-success")} />
      <span className="text-xs text-muted-foreground">
        {isVideo
          ? "拖放或点击上传视频 (MP4/WebM, ≤15s)"
          : "拖放或点击上传音频 (MP3/WAV, ≤15s)"}
      </span>
    </button>
  );
}

// ==================== RefChip ====================

/** 已上传的引用标签 */
function RefChip({
  ref_,
  onRemove,
}: {
  ref_: AssetRef;
  onRemove?: () => void;
}) {
  const isVideo = ref_.type === "video";
  return (
    <div
      className={cn(
        "flex items-center gap-1 px-1.5 py-0.5 rounded text-xs border",
        isVideo
          ? "bg-viz-status-c/5 border-viz-status-c/20 text-viz-status-c"
          : "bg-success/5 border-success/20 text-success"
      )}
    >
      {isVideo ? <Film className="h-3 w-3" /> : <Music className="h-3 w-3" />}
      <span className="max-w-[120px] truncate">{ref_.fileName}</span>
      {ref_.duration != null && (
        <span className="text-[10px] text-muted-foreground">{ref_.duration}s</span>
      )}
      {onRemove && (
        <button
          type="button"
          aria-label={`移除引用：${ref_.fileName}`}
          className="ml-0.5 hover:text-destructive transition-colors rounded-md"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

// ==================== Helpers ====================

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function getMediaDuration(dataUrl: string, type: "video" | "audio"): Promise<number> {
  return new Promise((resolve) => {
    if (type === "video") {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => {
        resolve(video.duration || 0);
        URL.revokeObjectURL(video.src);
      };
      video.onerror = () => resolve(0);
      video.src = dataUrl;
    } else {
      const audio = document.createElement("audio");
      audio.preload = "metadata";
      audio.onloadedmetadata = () => {
        resolve(audio.duration || 0);
        URL.revokeObjectURL(audio.src);
      };
      audio.onerror = () => resolve(0);
      audio.src = dataUrl;
    }
  });
}
