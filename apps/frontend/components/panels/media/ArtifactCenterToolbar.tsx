import { FolderInput, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { ComponentProps } from "react";
import { FilterBar } from "./artifact-center-parts";

type ArtifactCenterToolbarProps = ComponentProps<typeof FilterBar> & {
  loading: boolean;
  deleteBusy: boolean;
  selectionCount: number;
  allSelected: boolean;
  canSelect: boolean;
  canDeleteChapter: boolean;
  canMigrate: boolean;
  onSelectAll: (selected: boolean) => void;
  onMigrate: () => void;
  onDeleteSelected: () => void;
  onDeleteChapter: () => void;
};

export function ArtifactCenterToolbar({
  loading, deleteBusy, selectionCount, allSelected, canSelect, canDeleteChapter,
  canMigrate, onSelectAll, onMigrate, onDeleteSelected, onDeleteChapter, ...filters
}: ArtifactCenterToolbarProps) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <FilterBar {...filters} />
        {loading && (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin text-primary" />
            扫描产物中…
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={!canMigrate || deleteBusy} onClick={onMigrate} title="把旧平铺分镜目录移入章节子目录,并更新全部引用">
          <FolderInput className="mr-1 h-4 w-4" />章节整理
        </Button>
        <Checkbox aria-label="选择全部产物" className="h-4 w-4 shrink-0" disabled={!canSelect || deleteBusy} checked={allSelected} onCheckedChange={(checked) => onSelectAll(checked === true)} />
        <Button type="button" variant="outline" size="sm" disabled={!canSelect || selectionCount === 0 || deleteBusy} onClick={onDeleteSelected}>
          <Trash2 className="mr-1 h-4 w-4" />删除选中 ({selectionCount})
        </Button>
        <Button type="button" variant="destructive" size="sm" disabled={!canDeleteChapter || deleteBusy} onClick={onDeleteChapter}>
          <Trash2 className="mr-1 h-4 w-4" />删除当前章节
        </Button>
      </div>
    </div>
  );
}
