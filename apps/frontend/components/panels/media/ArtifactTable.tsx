// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

import { useMemo, useState, useCallback, useEffect, useRef } from "react";
import {
 
  ChevronDown,
  ChevronUp,
  File,
 
  Image,
  Video,
  CheckCircle,
  AlertCircle,
  XCircle,
  Clock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { ArtifactRecord, ArtifactStage, ArtifactState } from "@/types/artifacts";
import { STAGE_LABELS } from "@/lib/artifacts/stage-labels";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/**
 * Artifact Table Component
 *
 * Dense sortable table for artifact inventory
 * Supports single/multi selection via checkbox or Shift-click range
 * Filters by stage and state
 *
 * Props are pure - no IPC calls inside component
 */

export interface ArtifactTableProps {
  /** List of artifacts to display */
  artifacts: ArtifactRecord[];

  /** Currently selected artifact IDs */
  selectedIds?: Set<string>;

  /** Callback when selection changes */
  onSelectionChange?: (selectedIds: Set<string>) => void;

  /** Callback when an artifact row is clicked */
  onArtifactClick?: (artifact: ArtifactRecord) => void;

  /** Current filter by stage */
  stageFilter?: ArtifactStage | 'all';

  /** Current filter by state */
  stateFilter?: ArtifactState | 'all';

  /** Optional callbacks for the toolbar filters. */
  onStageFilterChange?: (stage: ArtifactStage | 'all') => void;
  onStateFilterChange?: (state: ArtifactState | 'all') => void;

  /** Sort configuration */
  sortBy?: keyof ArtifactRecord;
  sortOrder?: 'asc' | 'desc';

  /** Optional callback for sort change */
  onSortChange?: (sortBy: keyof ArtifactRecord, sortOrder: 'asc' | 'desc') => void;

  /** Custom className for root element */
  className?: string;
}

const STATE_ICONS_AND_COLORS: Record<ArtifactState, { icon: React.ReactNode; color: string }> = {
  "active": { icon: <CheckCircle className="h-4 w-4" />, color: "text-success" },
  "archived": { icon: <Clock className="h-4 w-4" />, color: "text-muted-foreground" },
  "orphaned": { icon: <XCircle className="h-4 w-4" />, color: "text-warning" },
  "blocked": { icon: <AlertCircle className="h-4 w-4" />, color: "text-destructive" },
  "unknown": { icon: <AlertCircle className="h-4 w-4" />, color: "text-warning" },
};

function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null) return "-";
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getKindIcon(kind: string): React.ReactNode {
  if (kind.includes("video") || kind.includes("image")) {
    return <Image className="h-4 w-4" />;
  }
  if (kind.includes("audio") || kind.includes("voice") || kind.includes("tts")) {
    return <Video className="h-4 w-4" />;
  }
  return <File className="h-4 w-4" />;
}

function artifactSelectionScope(artifact: ArtifactRecord): string {
  return `${artifact.projectId}\u0000${artifact.chapterId ?? ""}`;
}

function sortableArtifactValue(artifact: ArtifactRecord, key: keyof ArtifactRecord): string | number {
  const value = artifact[key];
  if (typeof value === "number") return value;
  if (typeof value === "string") return value.toLowerCase();
  return value === undefined ? "" : JSON.stringify(value);
}

export function ArtifactTable({
  artifacts,
  selectedIds = new Set(),
  onSelectionChange,
  onArtifactClick,
  stageFilter = 'all',
  stateFilter = 'all',
  onStageFilterChange,
  onStateFilterChange,
  sortBy = 'name',
  sortOrder = 'asc',
  onSortChange,
  className,
}: ArtifactTableProps) {
  const [shiftKeyDown, setShiftKeyDown] = useState(false);

  // Filter artifacts
  const filteredArtifacts = useMemo(() => {
    return artifacts.filter(a => {
      if (stageFilter !== 'all' && a.stage !== stageFilter) return false;
      if (stateFilter !== 'all' && a.state !== stateFilter) return false;
      return true;
    });
  }, [artifacts, stageFilter, stateFilter]);

  // Sort artifacts
  const sortedArtifacts = useMemo(() => {
    const sorted = [...filteredArtifacts].sort((a, b) => {
      const valueA = sortableArtifactValue(a, sortBy);
      const valueB = sortableArtifactValue(b, sortBy);

      if (valueA < valueB) return sortOrder === 'asc' ? -1 : 1;
      if (valueA > valueB) return sortOrder === 'asc' ? 1 : -1;
      return 0;
    });

    return sorted;
  }, [filteredArtifacts, sortBy, sortOrder]);

  // Toggle selection with shift-click support
  const lastSelectedRef = useRef<string | null>(null);

  const selectedScope = useMemo(() => {
    const selectedArtifact = artifacts.find((item) => selectedIds.has(item.id));
    return selectedArtifact ? artifactSelectionScope(selectedArtifact) : null;
  }, [artifacts, selectedIds]);

  const visibleScopes = useMemo(
    () => new Set(sortedArtifacts.map(artifactSelectionScope)),
    [sortedArtifacts],
  );

  const selectableArtifacts = useMemo(
    () => selectedScope
      ? sortedArtifacts.filter((item) => artifactSelectionScope(item) === selectedScope)
      : visibleScopes.size === 1 ? sortedArtifacts : [],
    [selectedScope, sortedArtifacts, visibleScopes],
  );

  const handleSelect = useCallback((id: string) => {
    if (!onSelectionChange) return;

    const artifact = sortedArtifacts.find((item) => item.id === id);
    if (!artifact) return;
    if (!selectedIds.has(id) && selectedScope && artifactSelectionScope(artifact) !== selectedScope) return;

    const newSet = new Set(selectedIds);

    if (shiftKeyDown && lastSelectedRef.current) {
      // Range selection
      const allIds = sortedArtifacts.map(a => a.id);
      const startIndex = allIds.indexOf(lastSelectedRef.current);
      const endIndex = allIds.indexOf(id);
      const rangeScope = selectedScope ?? artifactSelectionScope(artifact);
      if (startIndex !== -1 && endIndex !== -1) {
        const [min, max] = [Math.min(startIndex, endIndex), Math.max(startIndex, endIndex)];
        for (let i = min; i <= max; i++) {
          const rangeArtifact = sortedArtifacts[i];
          if (artifactSelectionScope(rangeArtifact) === rangeScope) {
            newSet.add(allIds[i]);
          }
        }
      }
    } else {
      // Single toggle
      if (newSet.has(id)) {
        newSet.delete(id);
      } else {
        newSet.add(id);
      }
    }

    lastSelectedRef.current = id;
    onSelectionChange(newSet);
  }, [selectedIds, selectedScope, onSelectionChange, sortedArtifacts, shiftKeyDown]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    setShiftKeyDown(e.shiftKey);
  }, []);

  const handleKeyUp = useCallback((e: React.KeyboardEvent) => {
    setShiftKeyDown(!e.shiftKey);
  }, []);

  const handleSort = useCallback((column: keyof ArtifactRecord) => {
    if (!onSortChange) return;
    if (sortBy === column) {
      onSortChange(column, sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      onSortChange(column, 'asc');
    }
  }, [sortBy, sortOrder, onSortChange]);

  const SortButton = ({ column }: { column: keyof ArtifactRecord }) => {
    const isActive = sortBy === column;
    const Icon = sortOrder === 'asc' ? ChevronUp : ChevronDown;

    return (
      <button
        onClick={() => handleSort(column)}
        className="flex items-center gap-1 hover:text-primary rounded-md"
      >
        {column === "stage" ? "阶段" : column === "bytes" ? "大小" : "更新时间"}
        {isActive && <Icon className="h-3 w-3" />}
      </button>
    );
  };

  // Keyboard event handlers for shift key tracking
  useEffect(() => {
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Shift') setShiftKeyDown(true);
    };
    const handleKeyUp = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Shift') setShiftKeyDown(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  const totalSize = useMemo(() => {
    return sortedArtifacts.reduce((sum, a) => sum + (a.bytes || 0), 0);
  }, [sortedArtifacts]);

  return (
    <div
      className={cn("h-full flex flex-col", className)}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
    >
      {/* Summary bar */}
      <div className="flex items-center justify-between px-4 py-2 border-b bg-muted/30">
        <div className="text-sm text-muted-foreground">
          {sortedArtifacts.length} 个条目，{formatBytes(totalSize)}
        </div>

        {/* Stage filter dropdown */}
        <Select value={stageFilter} onValueChange={(value) => onStageFilterChange?.(value as ArtifactStage | 'all')}>
          <SelectTrigger aria-label="筛选产物阶段" size="sm" className="min-w-[110px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">所有阶段</SelectItem>
            {Object.entries(STAGE_LABELS).map(([stage, label]) => (
              <SelectItem key={stage} value={stage}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* State filter dropdown */}
        <Select value={stateFilter} onValueChange={(value) => onStateFilterChange?.(value as ArtifactState | 'all')}>
          <SelectTrigger aria-label="筛选产物状态" size="sm" className="ml-2 min-w-[96px]">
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
      </div>

      {/* Data table */}
      <div className="min-h-0 flex-1 overflow-auto">
        <Table>
          <colgroup><col className="w-10" /><col /><col className="w-[120px]" /><col className="w-[100px]" /><col className="w-[100px]" /><col className="w-[140px]" /></colgroup>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  aria-label="选择全部产物"
                  checked={selectableArtifacts.length > 0 && selectableArtifacts.every(a => selectedIds.has(a.id))}
                  disabled={selectableArtifacts.length === 0}
                  onCheckedChange={(checked) => {
                    if (onSelectionChange) {
                      const newSet = checked === true
                        ? new Set(selectableArtifacts.map(a => a.id))
                        : new Set<string>();
                      onSelectionChange(newSet);
                    }
                  }}
                  className="cursor-pointer"
                />
              </TableHead>
              <TableHead>名称 / 类型</TableHead>
              <TableHead className="w-[120px]"><SortButton column="stage" /></TableHead>
              <TableHead className="w-[100px]">状态</TableHead>
              <TableHead className="w-[100px]"><SortButton column="bytes" /></TableHead>
              <TableHead className="w-[100px]"><SortButton column="updatedAt" /></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedArtifacts.map((artifact) => (
              <TableRow
                key={artifact.id}
                className={cn(
                  "cursor-pointer",
                  selectedIds.has(artifact.id) && "bg-muted/50",
                  artifact.state === 'orphaned' && "text-warning",
                  artifact.state === 'blocked' && "text-destructive",
                )}
                onClick={() => onArtifactClick?.(artifact)}
              >
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Checkbox
                    aria-label={`选择产物 ${artifact.name}`}
                    checked={selectedIds.has(artifact.id)}
                    disabled={selectedScope !== null && artifactSelectionScope(artifact) !== selectedScope}
                    onCheckedChange={() => {
                      handleSelect(artifact.id);
                    }}
                    className="cursor-pointer"
                  />
                </TableCell>
                <TableCell className="font-medium">
                  <span className="block truncate" title={artifact.name}>{artifact.name}</span>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    {getKindIcon(artifact.kind)}
                    <span className="truncate text-xs" title={artifact.kind}>{artifact.kind}</span>
                  </span>
                </TableCell>
                <TableCell>
                  <span className="text-xs bg-muted px-2 py-1 rounded">
                    {STAGE_LABELS[artifact.stage]}
                  </span>
                </TableCell>
                <TableCell>
                  <div className={cn("flex items-center gap-1", STATE_ICONS_AND_COLORS[artifact.state].color)}>
                    {STATE_ICONS_AND_COLORS[artifact.state].icon}
                    <span className="text-xs capitalize">{artifact.state}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <span className="text-xs font-mono">{formatBytes(artifact.bytes)}</span>
                </TableCell>
                <TableCell>
                  <span className="text-xs text-muted-foreground">
                    {formatDate(artifact.updatedAt)}
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        {/* Empty state */}
        {sortedArtifacts.length === 0 && (
          <div className="h-full flex items-center justify-center text-muted-foreground">
            没有符合条件的 artifacts
          </div>
        )}
      </div>
    </div>
  );
}

export default ArtifactTable;
