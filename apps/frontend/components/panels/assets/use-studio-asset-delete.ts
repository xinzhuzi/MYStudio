import { toast } from "sonner";
import { getStudioAssetsBridge } from "@/lib/bridge/studio-assets";
import { eventBus } from "@/lib/event-bus";
import { useAssetDetailViewStore } from "@/stores/assets/asset-detail-view-store";
import { usePropsLibraryStore } from "@/stores/library/props-library-store";
import type { StudioAssetSummary } from "@/types/studio-assets";
import { getAssetOperationError } from "./studio-asset-detail-utils";
import { useLibraryDeleteConfirm, watchLibraryDelete } from "./use-library-delete-confirm";

const watchDetailTarget = watchLibraryDelete(useAssetDetailViewStore, (state) => state.target);

export function useStudioAssetDelete(asset: StudioAssetSummary | null, onBack: () => void) {
  const confirmDelete = useLibraryDeleteConfirm(asset);

  return async () => {
    if (!asset) return;
    const propId = asset.id.startsWith("manying-prop:") ? asset.id.slice("manying-prop:".length) : null;
    const readProp = (state: ReturnType<typeof usePropsLibraryStore.getState>) =>
      state.items.find((item) => item.id === propId);
    const prop = propId ? readProp(usePropsLibraryStore.getState()) : undefined;
    let removingProp = false;
    await confirmDelete({
      title: `删除素材「${asset.name}」`,
      description: "此素材将从资产库移除，操作不可撤销。",
      confirmText: "删除素材",
      cancelText: "保留素材",
      variant: "destructive",
    }, async (isCurrent) => {
      let success = false;
      try {
        if (propId) {
          if (!prop || readProp(usePropsLibraryStore.getState()) !== prop) return;
          removingProp = true;
          usePropsLibraryStore.getState().deleteProp(propId);
          success = true;
        } else {
          const bridge = getStudioAssetsBridge();
          if (!bridge?.delete) {
            toast.error("当前环境不支持删除");
            return;
          }
          success = await bridge.delete(asset.id);
        }
      } catch (error: unknown) {
        if (isCurrent()) toast.error(getAssetOperationError(error, "删除失败"));
        return;
      }
      if (success) {
        eventBus.emit("asset:deleted", { id: asset.id, type: asset.type });
        if (!isCurrent()) return;
        toast.success("已删除");
        onBack();
      } else if (isCurrent()) {
        toast.error("删除失败");
      }
    }, watchDetailTarget, ...(propId
      ? [watchLibraryDelete(usePropsLibraryStore, (state) => removingProp ? prop : readProp(state))]
      : []));
  };
}
