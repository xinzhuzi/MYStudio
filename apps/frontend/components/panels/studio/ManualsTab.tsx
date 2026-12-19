import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { StudioManualCatalog } from "@/lib/studio/manuals";
import type { StudioManualPreset, StudioWorkflowConfig } from "@/types/studio";
import { BookMarked, Check, Edit3, Palette } from "lucide-react";
import { cn } from "@/lib/utils";
import { ManualEditDialog } from "./ManualEditDialog";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";
import { clampEpisodeDurationMin } from "@/stores/studio/config-slice";

/** 显示层默认 3 分钟；非法/缺省值回落默认。 */
const displayEpisodeDurationMin = (v: number | undefined | null): number =>
  clampEpisodeDurationMin(v) ?? 3;

/** Radix SelectItem 禁 value="":「未选择」平台规格用哨兵项占位,对外仍回 undefined。 */
const UNSPECIFIED_SPEC_OPTION = "__unspecified__";

export function ManualsTab(props: {
  workflowConfig: StudioWorkflowConfig;
  setWorkflowConfig: (updates: Partial<StudioWorkflowConfig>) => void;
  manualCatalog: StudioManualCatalog;
}) {
  const visualManuals = props.manualCatalog.visual ?? [];
  const directorManuals = props.manualCatalog.director ?? [];
  const [editing, setEditing] = useState<{
    kind: "visual" | "director";
    manual: StudioManualPreset;
  } | null>(null);

  return (
    <div className="grid min-w-0 grid-cols-1 items-stretch gap-5 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
      {/* 左：项目配置（ToonFlow 风格）*/}
      <Card className="flex h-full min-h-0 flex-col rounded-lg">
        <CardHeader>
          <CardTitle className="text-sm">项目配置</CardTitle>
        </CardHeader>
        <CardContent className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="shrink-0 space-y-1">
            <Label className="text-xs text-muted-foreground">项目类型</Label>
            <Select
              value={props.workflowConfig.projectType ?? "novel"}
              onValueChange={(value) => props.setWorkflowConfig({ projectType: value })}
            >
              <SelectTrigger aria-label="项目类型" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="novel">基于小说原文</SelectItem>
                <SelectItem value="script">基于剧本</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="shrink-0 space-y-1">
            <Label className="text-xs text-muted-foreground">
              单集参考时长（分钟，上限 3）
            </Label>
            <Input
              type="number"
              min={1}
              max={3}
              value={displayEpisodeDurationMin(props.workflowConfig.episodeDurationMin)}
              onChange={(e) =>
                props.setWorkflowConfig({
                  episodeDurationMin: e.target.value
                    ? Math.min(3, Number(e.target.value))
                    : undefined,
                })
              }
              onBlur={(e) => {
                // 钳回原值时 React 不重写 DOM（3→3 视为无变化），失焦手动回填钳制值
                e.currentTarget.value = String(
                  displayEpisodeDurationMin(Number(e.currentTarget.value)),
                );
              }}
              className="h-8"
              placeholder="例如 3"
            />
          </div>
          <div className="shrink-0 space-y-1">
            <Label className="text-xs text-muted-foreground">集数</Label>
            <Input
              type="number"
              min={1}
              value={props.workflowConfig.episodeCount ?? ""}
              onChange={(e) =>
                props.setWorkflowConfig({
                  episodeCount: e.target.value
                    ? Number(e.target.value)
                    : undefined,
                })
              }
              className="h-8"
              placeholder="例如 12"
            />
          </div>
          <div className="shrink-0 space-y-1">
            <Label className="text-xs text-muted-foreground">小说类型</Label>
            <Input
              value={props.workflowConfig.novelGenre ?? ""}
              onChange={(e) =>
                props.setWorkflowConfig({
                  novelGenre: e.target.value || undefined,
                })
              }
              className="h-8"
              placeholder="例如 玄幻、科幻、言情"
            />
          </div>
          <div className="shrink-0 space-y-1">
            <Label className="text-xs text-muted-foreground">平台规格</Label>
            <Select
              value={props.workflowConfig.platformSpec || UNSPECIFIED_SPEC_OPTION}
              onValueChange={(value) =>
                props.setWorkflowConfig({
                  platformSpec: value === UNSPECIFIED_SPEC_OPTION ? undefined : value,
                })
              }
            >
              <SelectTrigger aria-label="平台规格" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNSPECIFIED_SPEC_OPTION}>未选择</SelectItem>
                <SelectItem value="16:9">16:9 横屏</SelectItem>
                <SelectItem value="9:16">9:16 竖屏</SelectItem>
                <SelectItem value="1:1">1:1 方形</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-1">
            <Label className="text-xs text-muted-foreground">小说简介</Label>
            <Textarea
              value={props.workflowConfig.novelSynopsis ?? ""}
              onChange={(e) =>
                props.setWorkflowConfig({
                  novelSynopsis: e.target.value || undefined,
                })
              }
              className="min-h-[120px] flex-1 resize-none overflow-y-auto text-sm"
              placeholder="请输入小说简介"
            />
          </div>
        </CardContent>
      </Card>

      {/* 右：视觉手册 + 导演手册 */}
      <div className="min-w-0 space-y-5">
        {/* 视觉手册网格 */}
        <section>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium">
            <Palette className="h-4 w-4" /> 视觉手册（画风）
            <span className="text-xs font-normal text-muted-foreground">
              {visualManuals.length} 个 · 点击选择
            </span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,150px),1fr))] gap-3">
            {visualManuals.map((manual) => {
              const active = manual.id === props.workflowConfig.visualManualId;
              return (
                <div key={manual.id}
                  className={cn(
                    "group relative min-w-0 rounded-lg border bg-card transition-colors",
                    active
                      ? "border-primary ring-2 ring-primary/30"
                      : "border-border hover:border-primary/40",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setEditing({ kind: "visual", manual })}
                    className="absolute right-1.5 top-1.5 z-10 rounded-md bg-panel-elevated/95 p-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:text-primary"
                    aria-label={`编辑视觉手册 ${manual.name}`}
                    title="编辑文档"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-pressed={active}
                    aria-label={manual.name}
                    className="block w-full min-w-0 cursor-pointer overflow-hidden rounded-lg text-left focus-visible:outline-2 focus-visible:outline-primary"
                    onClick={() => props.setWorkflowConfig({ visualManualId: active ? undefined : manual.id })}
                  >
                  <span className="relative block aspect-video overflow-hidden bg-muted">
                    {manual.images?.[0] ? (
                      <>
                        <LocalImage
                          src={manual.images[0]}
                          alt={manual.name}
                          className="h-full w-full object-cover"
                        />
                        <ResolutionBadge src={manual.images[0]} />
                      </>
                    ) : (
                      <span className="flex h-full items-center justify-center">
                        <Palette className="h-6 w-6 opacity-30" />
                      </span>
                    )}
                  </span>
                  <span className="flex min-w-0 items-center justify-between gap-1 px-2 py-1.5">
                    <span className="truncate text-xs font-medium">
                      {manual.name}
                    </span>
                    {active ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                    ) : null}
                  </span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* 导演手册网格 */}
        <section>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium">
            <BookMarked className="h-4 w-4" /> 导演手册
            <span className="text-xs font-normal text-muted-foreground">
              {directorManuals.length} 个 · 点击选择
            </span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,160px),1fr))] gap-3">
            {directorManuals.map((manual) => {
              const active =
                manual.id === props.workflowConfig.directorManualId;
              return (
                <div
                  key={manual.id}
                  className={cn(
                    "group relative min-w-0 rounded-lg border transition-colors",
                    active
                      ? "border-primary bg-primary/5 ring-2 ring-primary/30"
                      : "border-border hover:border-primary/40",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setEditing({ kind: "director", manual })}
                    className="absolute right-1.5 top-1.5 z-10 rounded-md bg-panel-elevated/95 p-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:text-primary"
                    aria-label={`编辑导演手册 ${manual.name}`}
                    title="编辑文档"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-pressed={active}
                    aria-label={manual.name}
                    className="block w-full min-w-0 cursor-pointer rounded-lg p-3 text-left focus-visible:outline-2 focus-visible:outline-primary"
                    onClick={() => props.setWorkflowConfig({ directorManualId: active ? undefined : manual.id })}
                  >
                  <span className="flex min-w-0 items-center justify-between gap-1 pr-5">
                    <span className="truncate text-sm font-medium">
                      {manual.name}
                    </span>
                    {active ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                    ) : null}
                  </span>
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    导演叙事手法技能包
                  </span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>
      <ManualEditDialog
        open={!!editing}
        kind={editing?.kind ?? "visual"}
        manual={editing?.manual ?? null}
        onOpenChange={(o) => {
          if (!o) setEditing((current) => current === editing ? null : current);
        }}
      />
    </div>
  );
}
