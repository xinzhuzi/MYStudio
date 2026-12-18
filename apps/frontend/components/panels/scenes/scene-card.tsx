import type { ComponentPropsWithRef } from "react";
import {
  ATMOSPHERE_PRESETS,
  TIME_PRESETS,
  type Scene,
} from "@/stores/library/scene-store";
import { cn } from "@/lib/utils";
import { useResolvedImageUrl } from "@/hooks/use-resolved-image-url";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  Loader2,
  MapPin,
  Sun,
  Wind,
} from "lucide-react";

export type SceneCardViewMode = "grid" | "list";

export function SceneCard({
  scene,
  isSelected,
  viewMode,
  onClick,
  depth = 0,
  childCount = 0,
  isExpanded = false,
  hasChildren = false,
  onToggleExpand,
  onImagePreview,
  generatingTask,
  className,
  style,
  ...triggerProps
}: {
  scene: Scene;
  isSelected: boolean;
  viewMode: SceneCardViewMode;
  onClick: () => void;
  depth?: number;         // 嵌套层级
  childCount?: number;    // 子场景数量
  isExpanded?: boolean;   // 是否展开
  hasChildren?: boolean;  // 是否有子场景
  onToggleExpand?: () => void;
  onImagePreview?: (url: string) => void;
  generatingTask?: { status: string; progress: number; message?: string };
} & Omit<ComponentPropsWithRef<"div">, "onClick" | "children">) {
  const timeLabel = TIME_PRESETS.find(t => t.id === scene.time)?.label || scene.time;
  const atmosphereLabel = ATMOSPHERE_PRESETS.find(a => a.id === scene.atmosphere)?.label || scene.atmosphere;
 
  // Use referenceImage first, fall back to contactSheetImage for parent scenes
  const displayImage = scene.referenceImage || scene.contactSheetImage || undefined;
  const resolvedImage = useResolvedImageUrl(displayImage);
  const expandOnDoubleClick = () => {
    if (hasChildren) onToggleExpand?.();
  };
  
  // 根据层级计算缩进
  const indentStyle = { marginLeft: `${depth * 20}px` };

  if (viewMode === "grid") {
    return (
      <div
        {...triggerProps}
        style={style}
        className={cn(
          "relative flex min-w-0 flex-col overflow-hidden rounded-lg border cursor-pointer transition-all bg-card/60 focus-within:ring-2 focus-within:ring-ring",
          "hover:border-primary/40 hover:bg-muted/30",
          isSelected ? "border-primary ring-1 ring-primary/40 bg-primary/5" : "border-border/60",
          depth > 0 && "border-dashed border-muted-foreground/40",
          className,
        )}
      >
        <div
          className={cn(
            "aspect-video bg-muted flex items-center justify-center overflow-hidden relative",
            hasChildren ? "cursor-pointer" : "cursor-zoom-in",
          )}
        >
          {displayImage ? (
            <>
              <LocalImage
                src={resolvedImage || ''} 
                alt={scene.name}
                className="w-full h-full object-contain"
              />
              <ResolutionBadge
                src={resolvedImage || ''}
                className={hasChildren && depth > 0
                  ? "bottom-1.5 left-1.5 top-auto"
                  : depth > 0 ? "right-1.5 left-auto top-1.5" : "left-1.5 top-1.5"}
              />
            </>
          ) : (
            <MapPin className="h-8 w-8 text-muted-foreground" />
          )}
          <button
            type="button"
            className={cn(
              "absolute inset-0 z-10 rounded-t-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
              hasChildren || !resolvedImage ? "cursor-pointer" : "cursor-zoom-in",
            )}
            aria-label={`选择场景缩略图 ${scene.name}`}
            aria-pressed={isSelected}
            title={hasChildren ? (isExpanded ? "双击收起子场景" : "双击展开子场景") : "双击查看大图"}
            onClick={onClick}
            onDoubleClick={() => {
              if (hasChildren) expandOnDoubleClick();
              else if (resolvedImage) onImagePreview?.(resolvedImage);
            }}
          />
          {/* 联合图生成中遮罩 */}
          {generatingTask && generatingTask.status !== 'done' && (
            <div className="pointer-events-none absolute inset-0 bg-panel-elevated/90 text-foreground backdrop-blur-sm flex flex-col items-center justify-center gap-1 z-10">
              {generatingTask.status === 'error' ? (
                <span className="text-destructive text-[10px]">❌ 失败</span>
              ) : (
                <>
                  <Loader2 className="h-6 w-6 text-foreground animate-spin" />
                  <span className="text-foreground text-[10px]">{generatingTask.message || '生成中...'}</span>
                  <div className="w-3/4 h-1 bg-foreground/20 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-all duration-300"
                      style={{ width: `${generatingTask.progress}%` }}
                    />
                  </div>
                </>
              )}
            </div>
          )}
          {/* 子场景标识 */}
          {depth > 0 && (
            <div className="absolute top-1.5 left-1.5 max-w-[55%] truncate bg-primary text-primary-foreground text-[8px] px-1 py-0.5 rounded font-mono font-medium">
              {scene.viewpointName || '视角'}
            </div>
          )}
          {/* 显示子场景数量 + 展开/收起指示 */}
          {hasChildren && (
            <button
              type="button"
              className={cn(
                "absolute z-20 top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-primary text-primary-foreground text-[9px] flex items-center gap-0.5 cursor-pointer font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70"
              )}
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? "收起" : "展开"} ${childCount} 个子场景`}
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand?.();
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              title={isExpanded ? "收起子场景" : "展开子场景"}
            >
              {isExpanded ? (
                <ChevronDown className="h-2.5 w-2.5" />
              ) : (
                <ChevronRight className="h-2.5 w-2.5" />
              )}
              {childCount} 个
            </button>
          )}
          {/* 保留双击快捷操作，独立按钮也可用键盘预览。 */}
          {resolvedImage && onImagePreview && (
            <button
              type="button"
              className="absolute z-20 bottom-1.5 right-1.5 bg-panel-elevated/90 hover:bg-panel-elevated text-foreground border border-border/40 rounded-md p-1 cursor-pointer transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70"
              aria-label={hasChildren ? "预览父场景大图" : "预览场景大图"}
              title="预览大图"
              onClick={(e) => {
                e.stopPropagation();
                onImagePreview(resolvedImage);
              }}
              onDoubleClick={(event) => event.stopPropagation()}
            >
              <Eye className="h-3 w-3" />
            </button>
          )}
        </div>
        <button
          type="button"
          aria-label={`选择场景 ${scene.name}`}
          aria-pressed={isSelected}
          className="relative min-w-0 shrink-0 cursor-pointer rounded-b-lg border-t border-border/50 px-2.5 py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          onClick={onClick}
          onDoubleClick={expandOnDoubleClick}
        >
          <span className="block text-sm font-medium truncate">
            {depth > 0 ? `└ ${scene.viewpointName || scene.name}` : scene.name}
          </span>
          <span className="flex flex-wrap items-center gap-1 mt-1">
            {depth === 0 ? (
              <>
                <span className="text-[10px] bg-muted px-1 py-0.5 rounded flex items-center gap-0.5">
                  <Sun className="h-2.5 w-2.5" />
                  {timeLabel}
                </span>
                <span className="text-[10px] bg-muted px-1 py-0.5 rounded flex items-center gap-0.5">
                  <Wind className="h-2.5 w-2.5" />
                  {atmosphereLabel}
                </span>
              </>
            ) : (
              <span className="text-[10px] bg-primary/15 text-primary px-1 py-0.5 rounded">
                {scene.viewpointName || '视角'}
              </span>
            )}
          </span>
        </button>
      </div>
    );
  }

  // List view
  return (
    <div
      {...triggerProps}
      style={{ ...style, ...indentStyle }}
      className={cn(
        "relative rounded-md border cursor-pointer transition-all p-2 flex items-center gap-2 focus-within:ring-2 focus-within:ring-ring",
        "hover:border-foreground/30",
        isSelected && "border-primary ring-1 ring-primary",
        depth > 0 && "border-dashed border-muted-foreground/50",
        className,
      )}
    >
      <button
        type="button"
        aria-label={`选择场景 ${scene.name}`}
        aria-pressed={isSelected}
        className="absolute inset-0 z-10 cursor-pointer rounded-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        onClick={onClick}
        onDoubleClick={expandOnDoubleClick}
      />
      {/* 展开/收起指示器 */}
      {hasChildren ? (
        <button
          type="button"
          className="relative z-20 shrink-0 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          aria-label={`${isExpanded ? "收起" : "展开"} ${childCount} 个子场景`}
          aria-expanded={isExpanded}
          onClick={(event) => {
            event.stopPropagation();
            onToggleExpand?.();
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <ChevronRight className={cn("size-4 transition-transform", isExpanded && "rotate-90")} />
        </button>
      ) : (
        <div className="w-4" /> // 占位
      )}
      
      <div className="w-16 h-10 rounded bg-muted flex items-center justify-center overflow-hidden flex-shrink-0 relative">
        {displayImage ? (
          <LocalImage
            src={resolvedImage || ''} 
            alt={scene.name}
            className="w-full h-full object-cover"
          />
        ) : (
          <MapPin className="h-4 w-4 text-muted-foreground" />
        )}
        {/* 列表视图生成中遮罩 */}
        {generatingTask && generatingTask.status !== 'done' && generatingTask.status !== 'error' && (
          <div className="absolute inset-0 bg-panel-elevated/90 text-foreground backdrop-blur-sm flex items-center justify-center">
            <Loader2 className="h-4 w-4 text-foreground animate-spin" />
          </div>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">
          {depth > 0 ? `└ ${scene.viewpointName || scene.name}` : scene.name}
        </p>
        {generatingTask && generatingTask.status !== 'done' ? (
          <p className="text-xs text-warning truncate flex items-center gap-1">
            <Loader2 className="h-3 w-3 animate-spin" />
            {generatingTask.message || '生成中...'}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground truncate">
            {depth > 0 ? `🎯 ${scene.viewpointName || '视角'}` : `📍 ${scene.location}`}
          </p>
        )}
      </div>
      <div className="flex items-center gap-1 text-[10px] flex-shrink-0">
        {depth === 0 ? (
          <>
            <span className="bg-muted px-1 py-0.5 rounded">{timeLabel}</span>
            {hasChildren && (
              <span className="bg-success/15 text-success px-1 py-0.5 rounded">{childCount} 个</span>
            )}
          </>
        ) : (
          <span className="bg-primary/15 text-primary px-1 py-0.5 rounded">视角</span>
        )}
        {resolvedImage && onImagePreview && (
          <button
            type="button"
            aria-label={hasChildren ? "预览父场景大图" : "预览场景大图"}
            title="预览大图"
            className="relative z-20 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            onClick={(event) => {
              event.stopPropagation();
              onImagePreview(resolvedImage);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <Eye className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}

