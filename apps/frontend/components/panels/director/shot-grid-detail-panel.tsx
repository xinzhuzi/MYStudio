import {
  Aperture,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  Loader2,
  MapPin,
  MessageSquare,
  RotateCw,
  User,
  Video,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Character } from "@/stores/library/character-library-store";
import type { Keyframe, ScriptScene, Shot } from "@/types/script";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";

interface ShotGridDetailPanelProps {
  shot: Shot;
  shotIndex: number;
  totalShots: number;
  scene: ScriptScene | null;
  characters: Character[];
  startKeyframe?: Keyframe;
  endKeyframe?: Keyframe;
  processingType: "start" | "end" | "video" | null;
  isAngleSwitching: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
  onVariationChange: (shotId: string, characterId: string, variationId: string) => void;
  onAngleSwitch: (type: "start" | "end") => void;
  onGenerateKeyframe: (shot: Shot, type: "start" | "end") => void;
  onGenerateVideo: (shot: Shot) => void;
}

export function ShotGridDetailPanel({
  shot,
  shotIndex,
  totalShots,
  scene,
  characters,
  startKeyframe,
  endKeyframe,
  processingType,
  isAngleSwitching,
  onPrevious,
  onNext,
  onClose,
  onVariationChange,
  onAngleSwitch,
  onGenerateKeyframe,
  onGenerateVideo,
}: ShotGridDetailPanelProps) {
  const startImageUrl = startKeyframe?.imageUrl || shot.imageUrl;
  const videoUrl = shot.videoUrl || shot.interval?.videoUrl;

  return (
    <div className="h-full min-h-0 min-w-0 w-[380px] max-w-full bg-card flex flex-col animate-in slide-in-from-right-5">
      <div className="h-14 px-4 border-b border-border flex items-center justify-between bg-card shrink-0">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 bg-primary/30 text-primary rounded flex items-center justify-center font-bold font-mono text-xs">
            {String(shotIndex + 1).padStart(2, "0")}
          </span>
          <div>
            <h3 className="text-foreground font-semibold text-sm">镜头详情</h3>
            <p className="text-[10px] text-muted-foreground">{shot.cameraMovement}</p>
          </div>
        </div>

        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            aria-label="上一个镜头"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={onPrevious}
            disabled={shotIndex === 0}
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <Button
            type="button"
            aria-label="下一个镜头"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={onNext}
            disabled={shotIndex === totalShots - 1}
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
          <Button
            type="button"
            aria-label="关闭镜头详情"
            variant="ghost"
            size="icon"
            className="h-7 w-7 hover:text-destructive"
            onClick={onClose}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1 p-4">
        <div className="space-y-5">
          {scene && (
            <div className="bg-card p-4 rounded-lg border border-border space-y-3">
              <div className="flex items-center gap-2 text-muted-foreground">
                <MapPin className="w-3.5 h-3.5" />
                <span className="text-xs font-medium uppercase tracking-wider">场景环境</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-foreground">{scene.location}</span>
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {scene.time}
                </span>
              </div>

              {scene.atmosphere && (
                <p className="text-xs text-muted-foreground">{scene.atmosphere}</p>
              )}

              {characters.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-border">
                  {characters.map((character) => (
                    <div
                      key={character.id}
                      className="flex items-center justify-between bg-muted/60 rounded p-2 border border-border"
                    >
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-muted overflow-hidden">
                          {character.thumbnailUrl ? (
                            <LocalImage src={character.thumbnailUrl} alt={`${character.name} 造型缩略图`} fallbackLabel="" className="w-full h-full object-cover" />
                          ) : (
                            <User className="w-full h-full p-1 text-muted-foreground" />
                          )}
                        </div>
                        <span className="text-xs text-foreground">{character.name}</span>
                      </div>

                      {character.variations && character.variations.length > 0 && (
                        <Select
                          value={shot.characterVariations?.[character.id] || "default"}
                          onValueChange={(value) =>
                            onVariationChange(shot.id, character.id, value)
                          }
                        >
                          <SelectTrigger aria-label={`${character.name}的造型`} className="h-6 w-24 text-[10px] bg-panel-elevated border-border/60">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="default">默认造型</SelectItem>
                            {character.variations.map((variation) => (
                              <SelectItem key={variation.id} value={variation.id}>
                                {variation.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Film className="w-3.5 h-3.5" />
              <span className="text-xs font-medium uppercase tracking-wider">叙事动作</span>
            </div>
            <div className="bg-card p-3 rounded-lg border border-border">
              <p className="text-sm text-foreground/85 leading-relaxed">{shot.actionSummary}</p>
            </div>
            {shot.dialogue && (
              <div className="bg-card p-3 rounded-lg border border-border flex gap-2">
                <MessageSquare className="w-3.5 h-3.5 text-muted-foreground mt-0.5 shrink-0" />
                <p className="text-sm text-primary/80 italic">"{shot.dialogue}"</p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Aperture className="w-3.5 h-3.5" />
              <span className="text-xs font-medium uppercase tracking-wider">视觉制作</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-medium text-muted-foreground">起始帧</span>
                  <div className="flex items-center gap-2">
                    {startImageUrl && (
                      <button
                        onClick={() => onAngleSwitch("start")}
                        disabled={isAngleSwitching}
                        className="text-[10px] text-warning hover:text-warning disabled:opacity-50 flex items-center gap-0.5 rounded-md"
                      >
                        <RotateCw className="w-3 h-3" />
                        视角
                      </button>
                    )}
                    <button
                      onClick={() => onGenerateKeyframe(shot, "start")}
                      disabled={processingType === "start"}
                      className="text-[10px] text-primary hover:text-foreground disabled:opacity-50 rounded-md"
                    >
                      {startImageUrl ? "重新生成" : "生成"}
                    </button>
                  </div>
                </div>
                <div className="aspect-video bg-muted/40 rounded-md border border-dashed border-border/70 overflow-hidden relative">
                  {startImageUrl ? (
                    <>
                      <LocalImage src={startImageUrl} alt="镜头首帧" className="w-full h-full object-cover" />
                      <ResolutionBadge src={startImageUrl} />
                    </>
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-2 h-2 rounded-full bg-muted/60" />
                    </div>
                  )}
                  {processingType === "start" && (
                    <div className="absolute inset-0 bg-panel-elevated/90 flex items-center justify-center">
                      <Loader2 className="w-5 h-5 text-primary animate-spin" />
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-medium text-muted-foreground">结束帧</span>
                  <div className="flex items-center gap-2">
                    {endKeyframe?.imageUrl && (
                      <button
                        onClick={() => onAngleSwitch("end")}
                        disabled={isAngleSwitching}
                        className="text-[10px] text-warning hover:text-warning disabled:opacity-50 flex items-center gap-0.5 rounded-md"
                      >
                        <RotateCw className="w-3 h-3" />
                        视角
                      </button>
                    )}
                    <button
                      onClick={() => onGenerateKeyframe(shot, "end")}
                      disabled={processingType === "end"}
                      className="text-[10px] text-primary hover:text-foreground disabled:opacity-50 rounded-md"
                    >
                      {endKeyframe?.imageUrl ? "重新生成" : "生成"}
                    </button>
                  </div>
                </div>
                <div className="aspect-video bg-muted/40 rounded-md border border-dashed border-border/70 overflow-hidden relative">
                  {endKeyframe?.imageUrl ? (
                    <>
                      <LocalImage src={endKeyframe.imageUrl} alt="镜头结束帧" className="w-full h-full object-cover" />
                      <ResolutionBadge src={endKeyframe.imageUrl} />
                    </>
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <span className="text-[9px] text-muted-foreground">可选</span>
                    </div>
                  )}
                  {processingType === "end" && (
                    <div className="absolute inset-0 bg-panel-elevated/90 flex items-center justify-center">
                      <Loader2 className="w-5 h-5 text-primary animate-spin" />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-card rounded-lg p-4 border border-border space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <Video className="w-3.5 h-3.5 text-primary" />
                视频生成
              </span>
              {videoUrl && <span className="text-[10px] text-success font-mono">● READY</span>}
            </div>

            {videoUrl ? (
              <video
                src={videoUrl}
                controls
                className="w-full aspect-video bg-panel-elevated/70 rounded-md border border-border/60"
              />
            ) : (
              <div className="w-full aspect-video bg-muted/40 rounded-md border border-dashed border-border/70 flex items-center justify-center">
                <span className="text-xs text-muted-foreground font-mono">预览区域</span>
              </div>
            )}

            <Button
              onClick={() => onGenerateVideo(shot)}
              disabled={!startImageUrl || processingType === "video"}
              className="w-full"
              variant={videoUrl ? "outline" : "default"}
            >
              {processingType === "video" ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  生成中...
                </>
              ) : (
                <>{videoUrl ? "重新生成视频" : "生成视频"}</>
              )}
            </Button>

            {!endKeyframe?.imageUrl && (
              <p className="text-[9px] text-muted-foreground text-center">
                * 未设置结束帧，将使用单图模式 (Image-to-Video)
              </p>
            )}
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}
