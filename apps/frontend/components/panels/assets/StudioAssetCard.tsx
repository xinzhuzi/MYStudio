"use client";

import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import { LocalImage } from "@/components/ui/local-image";
import { getPrimaryAssetName } from "@/lib/studio/asset-names";
import type { StudioAssetSummary } from "@/types/studio-assets";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { Box, Film, Map, Music2, UserCircle } from "lucide-react";

const assetCardVisibilityStyle = {
  contentVisibility: "auto",
  containIntrinsicSize: "150px 180px",
} satisfies CSSProperties;

const TYPE_ICON = {
  role: UserCircle,
  scene: Map,
  tool: Box,
  clip: Film,
  audio: Music2,
} as const;

const AUDIO_WAVEFORM_BARS = [42, 72, 54, 86, 48, 64, 92, 58, 76, 44, 68, 52] as const;

function getDisplayName(asset: StudioAssetSummary) {
  return getPrimaryAssetName(asset.name || asset.sourcePath || asset.filePath, "未命名");
}

function getAudioLine(asset: StudioAssetSummary) {
  const text = asset.description?.trim() || getDisplayName(asset);
  return text.replace(/[_-]+/g, " ").trim();
}

function StudioAssetCardComponent({
  asset,
  onOpen,
  selected,
  selectMode,
  onToggleSelect,
}: {
  asset: StudioAssetSummary;
  onOpen?: (asset: StudioAssetSummary) => void;
  selected?: boolean;
  selectMode?: boolean;
  onToggleSelect?: (id: string) => void;
}) {
  const Icon = TYPE_ICON[asset.type];
  const displayName = getDisplayName(asset);
  const cardRef = useRef<HTMLButtonElement | null>(null);
  const [shouldLoad, setShouldLoad] = useState(!asset.thumbnailUrl);

  useEffect(() => {
    if (!asset.thumbnailUrl) { setShouldLoad(true); return; }
    setShouldLoad(false);
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === "undefined") { setShouldLoad(true); return; }
    const obs = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setShouldLoad(true); obs.disconnect(); } }, { rootMargin: "300px" });
    obs.observe(el);
    return () => obs.disconnect();
  }, [asset.thumbnailUrl]);

  return (
    <button
      type="button"
      ref={cardRef}
      className={`group flex h-full w-full flex-col overflow-hidden rounded-lg border bg-muted text-left transition-[border-color] hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected ? "border-primary ring-2 ring-primary/30" : "border-border"}`}
      style={assetCardVisibilityStyle}
      title={displayName}
      aria-label={displayName}
      aria-pressed={selectMode ? !!selected : undefined}
      onClick={() => selectMode ? onToggleSelect?.(asset.id) : onOpen?.(asset)}
    >
      <div className={`relative w-full flex-1 overflow-hidden ${asset.type === "audio" ? "min-h-[140px]" : "min-h-0"}`}>
      {/* 多选勾选框 */}
      {selectMode && (
        <div className={`absolute left-1.5 top-1.5 z-10 flex h-5 w-5 items-center justify-center rounded border ${selected ? "border-primary bg-primary text-primary-foreground" : "border-foreground/30 bg-background/60 backdrop-blur-xs"}`}>
          {selected && <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>}
        </div>
      )}

      {/* 资产类型标签 */}
      {!selectMode && (
        <span className="absolute left-1.5 top-1.5 z-10 flex items-center gap-1 rounded bg-background/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground backdrop-blur-xs border border-border/40 opacity-85 group-hover:opacity-100 transition-opacity">
          <Icon className="h-2.5 w-2.5 text-primary/80" />
          <span>{asset.type === "role" ? "角色" : asset.type === "scene" ? "场景" : asset.type === "tool" ? "道具" : asset.type === "clip" ? "镜头" : "音频素材"}</span>
        </span>
      )}

      {/* 提示词润色状态标签 */}
      {asset.promptState && asset.promptState !== "none" && (
        <span className={`absolute right-1.5 top-1.5 z-10 rounded px-1.5 py-0.5 text-[10px] font-medium ${
          asset.promptState === "polishing" ? "bg-primary text-primary-foreground"
          : asset.promptState === "ready" ? "bg-success/70 text-success-foreground"
          : asset.promptState === "failed" ? "bg-destructive text-destructive-foreground"
          : ""
        }`}>
          {asset.promptState === "polishing" && <>● 润色中</>}
          {asset.promptState === "ready" && "✓ 已就绪"}
          {asset.promptState === "failed" && "✗ 失败"}
        </span>
      )}

      {asset.type === "audio" ? (
        <div className="studio-asset-preview studio-asset-audio-preview flex flex-col justify-end gap-2 overflow-hidden">
          <div className="studio-audio-waveform" aria-hidden="true">
            {AUDIO_WAVEFORM_BARS.map((height, index) => (
              <span key={`${height}-${index}`} style={{ "--bar-height": `${height}%` } as CSSProperties} />
            ))}
          </div>
          <div className="truncate text-[11px] font-medium text-foreground/80">{getAudioLine(asset)}</div>
        </div>
      ) : asset.thumbnailUrl && shouldLoad ? (
        <>
          <LocalImage
            src={asset.thumbnailUrl}
            alt={displayName}
            className="absolute inset-0 h-full w-full object-cover"
            loading="lazy"
            decoding="async"
            draggable={false}
          />
          <ResolutionBadge src={asset.thumbnailUrl} className="bottom-1.5 left-1.5 top-auto" />
        </>
      ) : !asset.thumbnailUrl ? (
        <div className="flex h-full w-full items-center justify-center">
          <Icon className="h-10 w-10 text-muted-foreground/30" />
        </div>
      ) : null}
      </div>

      <div className="w-full shrink-0 border-t border-border/50 bg-card/85 px-2.5 py-2">
        <div className="truncate text-xs font-medium text-foreground group-hover:text-primary transition-colors">{displayName}</div>
      </div>
    </button>
  );
}

export const StudioAssetCard = memo(StudioAssetCardComponent);
