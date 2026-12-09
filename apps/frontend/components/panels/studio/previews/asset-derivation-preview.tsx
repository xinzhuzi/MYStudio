import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AssetImageWorkflowContext } from "@/types/studio";
import type {
  ProductionFlowAssetCard,
  ProductionFlowNodeModel,
} from "../workflow-node-model";
import { AssetFlowCard, EmptyDerivedAssetCard } from "./asset-flow-card";
import { TextPreview } from "./text-preview";

export function AssetDerivationPreview({
  node,
  onOpenAssetImageWorkflow,
  sourceStage = "storyboard",
  sourceStageLabel = "分镜视频生成",
}: {
  node: ProductionFlowNodeModel;
  onOpenAssetImageWorkflow?: (context: AssetImageWorkflowContext) => void;
  sourceStage?: string;
  sourceStageLabel?: string;
}) {
  const groups = node.assetGroups ?? [];
  const [activeType, setActiveType] = useState<AssetDerivationFilter>("all");
  if (!groups.length) return <TextPreview node={node} />;
  const summary = node.assetSummary;
  const visibleGroups =
    activeType === "all"
      ? groups
      : groups.filter((group) => group.source.runtimeType === activeType);
  const filterCounts = countAssetGroupsByType(groups);
  const filters: Array<{ id: AssetDerivationFilter; label: string; count: number }> = [
    { id: "all", label: "全部", count: groups.length },
    { id: "role", label: "人物", count: filterCounts.role },
    { id: "scene", label: "场景", count: filterCounts.scene },
    { id: "tool", label: "道具", count: filterCounts.tool },
  ];
  return (
    <div className="@container nodrag nopan nowheel max-h-[560px] min-w-0 space-y-4 overflow-y-auto overscroll-contain pr-1 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-muted-foreground/25 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar]:w-1.5">
      {summary ? (
        <div className="asset-derive-summary grid grid-cols-4 gap-2 rounded-md border border-border bg-card p-2 text-card-foreground">
          <AssetSummaryCell label="导演预划" value={summary.planned} />
          <AssetSummaryCell label="已有衍生" value={summary.existing} />
          <AssetSummaryCell label="已完成图片" value={summary.completed} />
          <AssetSummaryCell
            label="缺父资产"
            value={summary.missingParent}
            warn={summary.missingParent > 0}
          />
        </div>
      ) : null}
      {summary?.planStale ? (
        <div
          className="asset-derive-plan-stale flex items-center gap-1.5 rounded-md border border-viz-glow/25 bg-viz-glow/5 px-2.5 py-1.5 text-[10px] text-warning/80"
          title="剧本改过了，这份清单是按旧剧本规划的，重跑导演规划可更新。"
        >
          <span className="font-semibold">预划已过期·建议重跑导演规划</span>
        </div>
      ) : null}
      <div className="asset-derive-type-switch grid grid-cols-4 gap-1 rounded-md border border-border bg-muted/20 p-1">
        {filters.map((filter) => {
          const selected = activeType === filter.id;
          return (
            <button
              key={filter.id}
              type="button"
              className={cn(
                "nodrag nopan nowheel h-8 rounded-lg px-2 text-[11px] font-medium transition-colors",
                selected
                  ? "bg-info/20 text-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
              onClick={(event) => {
                event.stopPropagation();
                setActiveType(filter.id);
              }}
            >
              {filter.label} {filter.count}
            </button>
          );
        })}
      </div>
      {visibleGroups.map((group) => (
        <div key={group.source.id} className="space-y-2">
          <div className="grid min-w-0 grid-cols-1 items-stretch gap-3 @min-[460px]:grid-cols-[minmax(0,188px)_34px_minmax(0,1fr)]">
            <AssetFlowCard card={group.source} sourceStage={sourceStage} sourceStageLabel={sourceStageLabel} />
            <div className="flex items-center justify-center text-muted-foreground">
              <ChevronRight className="h-6 w-6 rotate-90 @min-[460px]:rotate-0" />
            </div>
            {group.derived.length ? (
              <div className="grid min-w-0 grid-cols-1 gap-3 @min-[640px]:grid-cols-2">
                {/* 滚动容器已就位(max-h+overflow-y-auto),衍生卡全量展示不截断 */}
                {group.derived.map((item) => (
                  <AssetFlowCard
                    key={item.id}
                    card={item}
                    onOpenAssetImageWorkflow={onOpenAssetImageWorkflow}
                    sourceStage={sourceStage}
                    sourceStageLabel={sourceStageLabel}
                  />
                ))}
              </div>
            ) : (
              <EmptyDerivedAssetCard />
            )}
          </div>
          {group.unplanned?.length ? (
            <div
              className="asset-derive-unplanned flex flex-wrap items-center gap-1.5 rounded-md border border-viz-glow/25 bg-viz-glow/5 px-2.5 py-1.5 text-[10px] text-warning/80"
              title="分镜里实际用到了这些状态，但导演规划时没有预划它们。需要的话重跑一次导演规划。"
            >
              <span className="font-semibold">分镜用到·未预划</span>
              {group.unplanned.map((entry) => (
                <span
                  key={`${group.source.id}:${entry.state}`}
                  data-unplanned-state={entry.state}
                  className="rounded border border-viz-glow/30 px-1.5 py-0.5"
                >
                  {entry.state} · {entry.evidenceShotIds.length} 镜
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ))}
          </div>
  );
}

type AssetDerivationFilter = "all" | ProductionFlowAssetCard["runtimeType"];

function countAssetGroupsByType(groups: ProductionFlowNodeModel["assetGroups"]) {
  return (groups ?? []).reduce(
    (counts, group) => {
      counts[group.source.runtimeType] += 1;
      return counts;
    },
    { role: 0, scene: 0, tool: 0, clip: 0 },
  );
}

function AssetSummaryCell({
  label,
  value,
  warn,
}: {
  label: string;
  value: number;
  warn?: boolean;
}) {
  return (
    <div
      className={cn(
        "min-w-0 rounded border border-border bg-muted/30 px-2 py-1.5",
        warn && "border-viz-glow/35 bg-viz-glow/10",
      )}
    >
      <div className="truncate text-[9px] text-muted-foreground">{label}</div>
      <div
        className={cn(
          "mt-0.5 text-[13px] font-semibold text-foreground",
          warn && "text-warning/80",
        )}
      >
        {value}
      </div>
    </div>
  );
}
