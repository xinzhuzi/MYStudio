// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * Shot Breakdown View
 * Based on CineGen-AI StageScript.tsx renderShotBreakdown
 * Features: sticky scene headers, left index bar
 */

import { useMemo } from "react";
import type { Shot, ScriptScene, ScriptData } from "@/types/script";
import { cn } from "@/lib/utils";
import { Camera, MapPin, Clock, MessageSquare, Film } from "lucide-react";

interface ShotBreakdownProps {
  shots: Shot[];
  scriptData: ScriptData | null;
  onShotClick?: (shot: Shot) => void;
  selectedShotId?: string;
}

interface ShotsByScene {
  scene: ScriptScene;
  shots: Shot[];
}

export function ShotBreakdown({
  shots,
  scriptData,
  onShotClick,
  selectedShotId,
}: ShotBreakdownProps) {
  // Group shots by scene
  const shotsByScene = useMemo<ShotsByScene[]>(() => {
    if (!scriptData?.scenes) return [];

    return scriptData.scenes
      .map((scene) => ({
        scene,
        shots: shots.filter((s) => String(s.sceneRefId) === String(scene.id)),
      }))
      .filter((group) => group.shots.length > 0);
  }, [shots, scriptData]);

  // Calculate total shots for index display
 
  let globalIndex = 0;

  if (shots.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <Film className="w-12 h-12 text-foreground mb-4" />
        <p className="text-sm text-muted-foreground">暂无分镜</p>
        <p className="text-xs text-muted-foreground mt-1">解析剧本后点击"生成分镜列表"</p>
      </div>
    );
  }

  return (
    <div className="relative h-full overflow-y-auto scrollbar-thin">
        {shotsByScene.map((group, groupIdx) => (
          <div key={group.scene.id} className="relative">
            {/* Sticky scene header */}
            <div className="sticky top-0 z-20 grid grid-cols-[2rem_minmax(0,1fr)] border-b border-border/80 bg-[hsl(var(--card))]">
              <span className="flex items-center justify-center border-r border-border bg-muted/75 text-[10px] font-mono text-muted-foreground">
                S{(scriptData?.scenes.indexOf(group.scene) ?? -1) + 1}
              </span>
              <div className="min-w-0 px-4 py-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono text-primary bg-primary/10 px-1.5 py-0.5 rounded">
                    场景 {groupIdx + 1}
                  </span>
                  <span className="text-sm font-medium text-foreground">
                    {group.scene.name || group.scene.location}
                  </span>
                </div>
                <span className="text-[10px] text-muted-foreground font-mono">
                  {group.shots.length} shots
                </span>
              </div>
              <div className="flex items-center gap-3 mt-1 text-[10px] text-muted-foreground">
                <span className="flex items-center gap-1">
                  <MapPin className="w-3 h-3" />
                  {group.scene.location}
                </span>
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {group.scene.time}
                </span>
                {group.scene.atmosphere && (
                  <span className="text-muted-foreground truncate max-w-[150px]">
                    {group.scene.atmosphere}
                  </span>
                )}
              </div>
              </div>
            </div>

            {/* Shots in this scene */}
            <div className="divide-y divide-border/50">
              {group.shots.map((shot) => {
                const index = ++globalIndex;
                const isSelected = selectedShotId === shot.id;
                return (
                  <div key={shot.id} className="grid grid-cols-[2rem_minmax(0,1fr)]">
                    <button type="button" onClick={() => onShotClick?.(shot)}
                      aria-label={`选择镜头 ${shot.index}`}
                      className={cn("rounded-none border-r border-border bg-muted/35 text-[10px] font-mono tabular-nums transition-colors",
                        isSelected ? "bg-primary/20 text-primary" : "text-muted-foreground hover:bg-muted/75 hover:text-foreground"
                      )}>
                      {String(index).padStart(2, "0")}
                    </button>
                    <ShotRow shot={shot} isSelected={isSelected} onClick={() => onShotClick?.(shot)} />
                  </div>
                );
              })}
            </div>
          </div>
        ))}
    </div>
  );
}

interface ShotRowProps {
  shot: Shot;
  isSelected: boolean;
  onClick: () => void;
}

function ShotRow({ shot, isSelected, onClick }: ShotRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "w-full text-left px-4 py-3 transition-colors rounded-lg",
        isSelected
          ? "bg-primary/10 border-l-2 border-primary/40"
          : "hover:bg-muted/35 border-l-2 border-transparent"
      )}
    >
      {/* Shot header */}
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-foreground">
            镜头 {shot.index}
          </span>
          {shot.shotSize && (
            <span className="text-[10px] font-mono text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded">
              {shot.shotSize}
            </span>
          )}
          {shot.cameraMovement && (
            <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
              <Camera className="w-3 h-3" />
              {shot.cameraMovement}
            </span>
          )}
        </div>

        {/* Status indicators */}
        <div className="flex items-center gap-1">
          {shot.imageUrl && (
            <span className="w-2 h-2 rounded-full bg-success" title="图片已生成" />
          )}
          {shot.videoUrl && (
            <span className="w-2 h-2 rounded-full bg-primary" title="视频已生成" />
          )}
        </div>
      </div>

      {/* Action summary */}
      <p className="text-sm text-muted-foreground line-clamp-2">{shot.actionSummary}</p>

      {/* Dialogue if present */}
      {shot.dialogue && (
        <div className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground bg-muted/35 px-2 py-1.5 rounded">
          <MessageSquare className="w-3 h-3 mt-0.5 shrink-0" />
          <span className="italic line-clamp-1">{shot.dialogue}</span>
        </div>
      )}

      {/* Character tags */}
      {shot.characterNames && shot.characterNames.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {shot.characterNames.map((name, i) => (
            <span
              key={i}
              className="text-[10px] text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded"
            >
              {name}
            </span>
          ))}
        </div>
      )}
    </button>
  );
}
