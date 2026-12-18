// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

// Extracted from ArtifactCenter.tsx (behavior-preserving refactor).
// Pure presentational component — no behavior change.

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FIXED_NAV_STAGES, STAGE_LABELS } from "@/lib/artifacts/stage-labels";
import type { ArtifactStage, ArtifactState } from "@/types/artifacts";

export interface FilterBarProps {
  stageFilter: ArtifactStage | 'all';
  stateFilter: ArtifactState | 'all';
  onStageFilterChange: (stage: ArtifactStage | 'all') => void;
  onStateFilterChange: (state: ArtifactState | 'all') => void;
  totalArtifacts: number;
}

export function FilterBar({
  stageFilter,
  stateFilter,
  onStageFilterChange,
  onStateFilterChange,
  totalArtifacts,
}: FilterBarProps) {
  return (
    <>
      <div className="text-xs text-muted-foreground whitespace-nowrap">
        共 {totalArtifacts} 个产物
      </div>

      {/* Stage filter */}
      <Select value={stageFilter} onValueChange={(value) => onStageFilterChange(value as ArtifactStage | 'all')}>
        <SelectTrigger aria-label="筛选产物阶段" className="min-w-[116px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">所有阶段</SelectItem>
          {FIXED_NAV_STAGES.map((stage) => (
            <SelectItem key={stage} value={stage}>{STAGE_LABELS[stage]}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* State filter */}
      <Select value={stateFilter} onValueChange={(value) => onStateFilterChange(value as ArtifactState | 'all')}>
        <SelectTrigger aria-label="筛选产物状态" className="min-w-[96px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">所有状态</SelectItem>
          <SelectItem value="active">活跃</SelectItem>
          <SelectItem value="archived">已归档</SelectItem>
          <SelectItem value="orphaned">孤儿</SelectItem>
          <SelectItem value="blocked">已阻塞</SelectItem>
        </SelectContent>
      </Select>
    </>
  );
}
