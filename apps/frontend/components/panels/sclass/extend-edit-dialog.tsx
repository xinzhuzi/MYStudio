// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * ExtendEditDialog — 视频延长 / 视频编辑对话框
 *
 * 延长模式：选择方向 + 时长 + 补充描述 → 创建 extend 子组
 * 编辑模式：选择编辑类型 + 补充描述 → 创建 edit 子组
 */

import { useState, useRef } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Timer, Scissors, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  useSClassStore,
  type ShotGroup,
  type ExtendDirection,
  type EditType,
} from "@/stores/sclass/sclass-store";

// ==================== Types ====================

export type ExtendEditMode = "extend" | "edit";

export interface ExtendEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: ExtendEditMode;
  /** 来源组（已完成视频的组） */
  sourceGroup: ShotGroup | null;
  /** 确认后的回调：创建子组并生成 */
  onConfirm: (childGroup: ShotGroup) => Promise<boolean>;
  isGenerating?: boolean;
}

// ==================== Constants ====================

const EDIT_TYPE_OPTIONS: { value: EditType; label: string; desc: string }[] = [
  { value: "plot_change", label: "剧情颠覆", desc: "保留画面风格，改变故事走向" },
  { value: "character_swap", label: "角色替换", desc: "将视频中的角色替换为参考图中的角色" },
  { value: "attribute_modify", label: "属性修改", desc: "改变角色服饰、发色、环境光照等属性" },
  { value: "element_add", label: "元素添加", desc: "在现有画面上叠加新的视觉元素" },
];

// ==================== Component ====================

export function ExtendEditDialog(props: ExtendEditDialogProps) {
  if (!props.open) return null;
  return <ExtendEditForm key={`${props.mode}:${props.sourceGroup?.id ?? ""}`} {...props} />;
}

function ExtendEditForm({
  open,
  onOpenChange,
  mode,
  sourceGroup,
  onConfirm,
  isGenerating = false,
}: ExtendEditDialogProps) {
  // --- 延长参数 ---
  const [direction, setDirection] = useState<ExtendDirection>("backward");
  const [duration, setDuration] = useState(10);

  // --- 编辑参数 ---
  const [editType, setEditType] = useState<EditType>("plot_change");

  // --- 共用 ---
  const [description, setDescription] = useState("");

  const { addShotGroup, updateShotGroup } = useSClassStore();
  const [submitting, setSubmitting] = useState(false);
  const pending = useRef(false);
  const childIdRef = useRef<string | null>(null);
  const busy = isGenerating || submitting;

  const handleConfirm = async () => {
    if (!sourceGroup?.videoUrl || busy || pending.current) return;

    const childId = childIdRef.current ?? `${mode}_${Date.now()}_${sourceGroup.id.substring(0, 8)}`;
    const childGroup: ShotGroup = {
      id: childId,
      name: `${sourceGroup.name} - ${mode === "extend" ? "延长" : "编辑"}`,
      sceneIds: [...sourceGroup.sceneIds],
      sortIndex: sourceGroup.sortIndex + 0.5,
      totalDuration: (mode === "extend"
        ? Math.max(4, Math.min(15, duration))
        : (sourceGroup.totalDuration || 10)) as ShotGroup["totalDuration"],
      videoStatus: "idle",
      videoProgress: 0,
      videoUrl: null,
      videoMediaId: null,
      videoError: null,
      gridImageUrl: null,
      lastPrompt: null,
      mergedPrompt: description.trim() || sourceGroup.mergedPrompt || "",
      history: [],
      imageRefs: [],
      videoRefs: [],
      audioRefs: [],
      generationType: mode,
      extendDirection: mode === "extend" ? direction : undefined,
      editType: mode === "edit" ? editType : undefined,
      sourceGroupId: sourceGroup.id,
      sourceVideoUrl: sourceGroup.videoUrl || undefined,
    };

    pending.current = true;
    setSubmitting(true);
    try {
      if (childIdRef.current) updateShotGroup(childId, childGroup);
      else {
        addShotGroup(childGroup);
        childIdRef.current = childId;
      }
      if (await onConfirm(childGroup)) onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "视频处理失败");
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  };

  const isExtend = mode === "extend";
  const title = isExtend ? "视频延长" : "视频编辑";
  const Icon = isExtend ? Timer : Scissors;

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (!busy && !pending.current) onOpenChange(next);
    }}>
      <DialogContent
        className={cn("max-w-md max-h-[85vh] flex flex-col gap-0 p-0", busy && "[&>button:last-child]:hidden")}
        onEscapeKeyDown={(event) => { if (busy || pending.current) event.preventDefault(); }}
        onPointerDownOutside={(event) => { if (busy || pending.current) event.preventDefault(); }}
      >
        <DialogHeader className="shrink-0 border-b border-border/60 px-6 pt-5 pb-4 pr-12">
          <DialogTitle className="flex items-center gap-2">
            <Icon className={cn("h-4 w-4", isExtend ? "text-viz-status-c" : "text-warning")} />
            {title}
          </DialogTitle>
          <DialogDescription>
            {isExtend
              ? "基于已生成视频继续延长，支持向后或向前拓展"
              : "对已生成视频进行剧情编辑、角色替换等操作"
            }
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 overflow-y-auto scrollbar-thin space-y-4 px-6 py-4">
        {/* 来源视频预览 */}
        {sourceGroup?.videoUrl && (
          <div className="rounded-md overflow-hidden border">
            <video
              src={sourceGroup.videoUrl}
              className="w-full max-h-32 object-cover"
              preload="metadata"
              muted
            />
            <div className="px-2 py-1 bg-muted/30 text-xs text-muted-foreground">
              来源：{sourceGroup.name}
            </div>
          </div>
        )}

        <div className="space-y-4">
          {/* ========== 延长模式参数 ========== */}
          {isExtend && (
            <>
              {/* 延长方向 */}
              <div className="space-y-1.5">
                <Label className="text-xs">延长方向</Label>
                <Select value={direction} onValueChange={(v) => setDirection(v as ExtendDirection)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="backward">向后延长（默认）</SelectItem>
                    <SelectItem value="forward">向前延长（前置内容）</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* 延长时长 */}
              <div className="space-y-1.5">
                <div className="flex justify-between">
                  <Label className="text-xs">延长时长</Label>
                  <span className="text-xs text-muted-foreground">{duration}s</span>
                </div>
                <Slider
                  value={[duration]}
                  onValueChange={(v) => setDuration(v[0])}
                  min={4}
                  max={15}
                  step={1}
                />
                <div className="flex justify-between text-[10px] text-muted-foreground">
                  <span>4s</span>
                  <span>15s</span>
                </div>
              </div>
            </>
          )}

          {/* ========== 编辑模式参数 ========== */}
          {!isExtend && (
            <div className="space-y-1.5">
              <Label className="text-xs">编辑类型</Label>
              <Select value={editType} onValueChange={(v) => setEditType(v as EditType)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EDIT_TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      <div className="flex flex-col">
                        <span>{opt.label}</span>
                        <span className="text-[10px] text-muted-foreground">{opt.desc}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* ========== 补充描述 ========== */}
          <div className="space-y-1.5">
            <Label className="text-xs">
              补充描述
              <span className="text-muted-foreground ml-1">（可选）</span>
            </Label>
            <textarea
              className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-none"
              rows={3}
              placeholder={isExtend
                ? "描述延长部分的画面内容，如：镜头缓缓拉远，角色渐行渐远..."
                : "描述编辑目标，如：将白天场景改为夜晚，保持人物不变..."
              }
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        </div>
        <DialogFooter className="shrink-0 border-t border-border/60 bg-card/40 px-6 py-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            取消
          </Button>
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={busy || !sourceGroup?.videoUrl}
            onClick={handleConfirm}
          >
            {busy ? (
              <>
                <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                处理中
              </>
            ) : (
              <>
                <Icon className="h-3 w-3 mr-1" />
                确认{isExtend ? "延长" : "编辑"}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
