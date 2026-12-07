// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * Quad Grid Dialog - 四宫格生成对话框
 * 基于锚点图生成2x2一致性变体
 */

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Grid2X2, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";
import { toPreviewSrc } from "@/lib/media/preview-src";

export type QuadVariationType = "angle" | "composition" | "moment";

export interface QuadGridDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onGenerate: (variationType: QuadVariationType, useCharacterRef: boolean) => void | Promise<void>;
  frameType?: "start" | "end";
  previewUrl?: string;
  isGenerating?: boolean;
}

const VARIATION_OPTIONS: {
  type: QuadVariationType;
  label: string;
  description: string;
  variations: string[];
}[] = [
  {
    type: "angle",
    label: "视角变体",
    description: "同一场景的4个不同视角",
    variations: ["正面偏左", "正面偏右", "侧面特写", "全景俯瞰"],
  },
  {
    type: "composition",
    label: "构图变体",
    description: "同一场景的4种不同构图",
    variations: ["全身远景", "半身中景", "面部特写", "环境交代"],
  },
  {
    type: "moment",
    label: "时刻变体",
    description: "动作的4个时间节点",
    variations: ["动作起始", "动作过程", "动作高潮", "动作结束"],
  },
];

export function QuadGridDialog({
  open,
  onOpenChange,
  onGenerate,
  frameType = "start",
  previewUrl,
  isGenerating = false,
}: QuadGridDialogProps) {
  const [selectedType, setSelectedType] = useState<QuadVariationType>("angle");
  const [useCharacterRef, setUseCharacterRef] = useState(false);

  const selectedOption = VARIATION_OPTIONS.find((o) => o.type === selectedType);

  const handleGenerate = () => {
    onGenerate(selectedType, useCharacterRef);
  };

  // 生成期间禁止关闭对话框
  const handleOpenChange = (newOpen: boolean) => {
    if (isGenerating && !newOpen) return; // 生成中不允许关闭
    onOpenChange(newOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent 
        className="max-w-md p-4 bg-muted/60 border-border"
        onEscapeKeyDown={(e) => isGenerating && e.preventDefault()}
        onPointerDownOutside={(e) => isGenerating && e.preventDefault()}
      >
        <DialogHeader className="pb-2">
          <DialogTitle className="text-sm text-foreground flex items-center gap-2">
            <Grid2X2 className="h-4 w-4 text-info" />
            四宫格生成 - {frameType === "start" ? "首帧" : "尾帧"}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            基于当前图片生成4张一致性变体，继承人物/场景/光色
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* 预览图 */}
          {previewUrl && (
            <div className="flex justify-center">
              <div className="relative w-40 aspect-video rounded overflow-hidden border border-border">
                <LocalImage
                  src={previewUrl}
                  alt="锚点图"
                  className="w-full h-full object-cover"
                />
                <ResolutionBadge src={toPreviewSrc(previewUrl)} />
                <span className="absolute bottom-1 left-1 text-[10px] bg-viz-selection text-primary-foreground font-medium px-1.5 py-0.5 rounded-md border border-viz-selection/40 backdrop-blur-xs">
                  锚点图
                </span>
              </div>
            </div>
          )}

          {/* 变体类型选择 */}
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">选择变体类型</Label>
            <div className="grid grid-cols-3 gap-2">
              {VARIATION_OPTIONS.map((option) => (
                <button
                  type="button"
                  key={option.type}
                  aria-pressed={selectedType === option.type}
                  onClick={() => setSelectedType(option.type)}
                  disabled={isGenerating}
                  className={cn(
                    "p-2 rounded-md border text-left transition-all",
                    selectedType === option.type
                      ? "border-viz-selection bg-viz-selection/10"
                      : "border-border hover:border-border bg-muted/30"
                  )}
                >
                  <div className="text-xs font-medium text-foreground">
                    {option.label}
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">
                    {option.description}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* 预览4格内容 */}
          {selectedOption && (
            <div className="p-3 rounded bg-muted/50 border border-border">
              <div className="text-[10px] text-muted-foreground mb-2">
                将生成 2×2 四宫格：
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {selectedOption.variations.map((v, i) => (
                  <div
                    key={i}
                    className="text-[10px] text-foreground bg-muted/50 px-2 py-1 rounded"
                  >
                    {i + 1}. {v}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 选项 */}
          <div className="flex items-center space-x-2 px-1">
            <Checkbox 
              id="use-char-ref" 
              checked={useCharacterRef}
              onCheckedChange={(checked) => setUseCharacterRef(checked === true)}
              className="border-border data-[state=checked]:bg-viz-selection data-[state=checked]:border-viz-selection"
            />
            <Label 
              htmlFor="use-char-ref" 
              className="text-xs text-muted-foreground font-normal cursor-pointer select-none leading-none"
            >
              参考角色库形象（若画面人物混乱请关闭此项）
            </Label>
          </div>

          {/* 按钮 */}
          <div className="flex gap-2 pt-2">
            {isGenerating ? (
              <div className="flex-1 flex items-center justify-center gap-2 h-8 bg-viz-selection/20 rounded border border-viz-selection/50">
                <Loader2 className="h-4 w-4 text-info animate-spin" />
                <span className="text-sm text-info">正在生成四宫格，请稍候...</span>
              </div>
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenChange(false)}
                  className="flex-1 h-8 text-xs bg-transparent border-border hover:bg-muted/60 text-foreground"
                >
                  取消
                </Button>
                <Button
                  size="sm"
                  variant="paid"
                  onClick={handleGenerate}
                  className="flex-1 h-8 text-xs"
                >
                  <Sparkles className="h-3 w-3 mr-1" />
                  生成四宫格
                </Button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
