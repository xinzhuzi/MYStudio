import { FolderOpen, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { getArtifactDeleteImpact } from "@/lib/artifacts/delete-impact";
import { cn } from "@/lib/utils";
import type { ArtifactRecord } from "@/types/artifacts";
import type { ArtifactFileTreeNode } from "./ArtifactTree";
import {
  BACKUP_BUCKET_ID, countFileTreeArtifacts, formatArtifactTooltip, formatBytes,
  inferChapterId, NONE_BUCKET_ID, STATE_LABELS,
} from "./artifact-center-utils";

type ArtifactCenterTableProps = {
  folders: ArtifactFileTreeNode[];
  artifacts: ArtifactRecord[];
  selectedIds: ReadonlySet<string>;
  selectedChapterId: string | null;
  deleteBusy: boolean;
  onDirectoryClick: (path: string) => void;
  onArtifactClick: (artifact: ArtifactRecord) => void;
  onSelect: (id: string, checked: boolean) => void;
  onDelete: (artifact: ArtifactRecord) => void;
};

export function ArtifactCenterTable({
  folders, artifacts, selectedIds, selectedChapterId, deleteBusy,
  onDirectoryClick, onArtifactClick, onSelect, onDelete,
}: ArtifactCenterTableProps) {
  return (
    <table className="w-full min-w-[620px] table-fixed text-sm">
      <colgroup>
        <col className="w-10" />
        <col />
        <col className="w-[110px]" />
        <col className="w-[100px]" />
        <col className="w-[100px]" />
        <col className="w-[180px]" />
      </colgroup>
      <tbody>
        {folders.map((folder) => (
          <tr key={`folder:${folder.path}`} className="cursor-pointer border-t transition-colors hover:bg-muted/50" onClick={() => onDirectoryClick(folder.path)}>
            <td className="p-2" />
            <td className="p-2 font-medium">
              <button type="button" className="flex max-w-full items-center gap-2 rounded-md text-left" title={folder.path}
                onClick={(event) => { event.stopPropagation(); onDirectoryClick(folder.path); }}>
                <FolderOpen className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate">{folder.name}</span>
              </button>
            </td>
            <td className="p-2 text-xs text-muted-foreground">文件夹</td>
            <td className="p-2 text-xs text-muted-foreground">可进入</td>
            <td className="p-2 font-mono text-xs">{formatBytes(folder.bytes)}</td>
            <td className="p-2 text-xs text-muted-foreground">{countFileTreeArtifacts(folder)} 项</td>
          </tr>
        ))}
        {artifacts.map((artifact) => {
          const impact = getArtifactDeleteImpact(artifact);
          const Icon = impact.icon;
          const selectable = selectedChapterId && (
            selectedChapterId === NONE_BUCKET_ID || selectedChapterId === BACKUP_BUCKET_ID || inferChapterId(artifact) === selectedChapterId
          );
          return (
            <tr key={artifact.id} title={formatArtifactTooltip(artifact)} onClick={() => onArtifactClick(artifact)}
              className={cn("cursor-pointer border-t transition-colors hover:bg-muted/50", selectedIds.has(artifact.id) && "bg-muted/50")}>
              <td className="p-2" onClick={(event) => event.stopPropagation()}>
                <Checkbox aria-label={`选择产物 ${artifact.name}`} checked={selectedIds.has(artifact.id)}
                  disabled={!selectable || deleteBusy} onCheckedChange={(checked) => onSelect(artifact.id, checked === true)} />
              </td>
              <td className="p-2 font-medium">
                <button type="button" className="block max-w-full truncate rounded-md text-left" title={artifact.name}
                  onClick={(event) => { event.stopPropagation(); onArtifactClick(artifact); }}>{artifact.name}</button>
              </td>
              <td className="p-2">
                <span className={cn("inline-flex items-center gap-1 text-xs", impact.className)} title={impact.hint}>
                  <Icon className="h-3.5 w-3.5" />{impact.label}
                </span>
              </td>
              <td className="p-2">
                <span className={cn("px-2 py-1 text-xs rounded capitalize",
                  artifact.state === "active" && "bg-success/20 text-success",
                  artifact.state === "blocked" && "bg-destructive/20 text-destructive",
                  artifact.state === "orphaned" && "bg-warning/20 text-warning")}>
                  {STATE_LABELS[artifact.state] || artifact.state}
                </span>
              </td>
              <td className="p-2 font-mono text-xs">{formatBytes(artifact.bytes)}</td>
              <td className="p-2 text-xs text-muted-foreground">
                <span className="flex items-center justify-between gap-2">
                  <span>{new Date(artifact.updatedAt).toLocaleString("zh-CN")}</span>
                  <Button type="button" variant="ghost" size="icon" disabled={deleteBusy}
                    className="h-6 w-6 text-muted-foreground hover:text-destructive"
                    aria-label={`删除产物 ${artifact.name}`} title="生成永久删除计划"
                    onClick={(event) => { event.stopPropagation(); onDelete(artifact); }}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
