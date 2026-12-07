import {
  createHumanContinuityAssetApproval,
  normalizeContinuityAssetVersion,
} from "@/lib/studio/visual-continuity";
import {
  continuityAssetVersionKey,
  invalidateStoryboardsForAssetVersionChanges,
} from "./studio-store-continuity-helpers";
import type { StudioWorkflowActions, StudioWorkflowState } from "./studio-store-types";

type ContinuityAssetState = Pick<StudioWorkflowState, "continuityAssetVersions" | "storyboards">;
type ContinuityAssetActions = Pick<
  StudioWorkflowActions,
  "replaceContinuityAssetVersions" | "reviewContinuityAssetVersionHuman"
>;

export function createContinuityAssetSliceActions(
  set: (update: (state: ContinuityAssetState) => Partial<ContinuityAssetState>) => void,
  get: () => ContinuityAssetState,
): ContinuityAssetActions {
  return {
    replaceContinuityAssetVersions: (items) => {
      const previous = get().continuityAssetVersions;
      const normalized = items.map(normalizeContinuityAssetVersion);
      const nextKeys = new Set(normalized.map(continuityAssetVersionKey));
      const nextByKey = new Map(normalized.map((item) => [continuityAssetVersionKey(item), item]));
      const changedKeys = new Set(
        previous
          .filter((item) => {
            const next = nextByKey.get(continuityAssetVersionKey(item));
            return !next || next.contentFingerprint !== item.contentFingerprint;
          })
          .map(continuityAssetVersionKey),
      );
      for (const item of previous) {
        if (!nextKeys.has(continuityAssetVersionKey(item))) changedKeys.add(continuityAssetVersionKey(item));
      }
      set((state) => ({
        continuityAssetVersions: normalized,
        storyboards: changedKeys.size > 0
          ? invalidateStoryboardsForAssetVersionChanges(state.storyboards, changedKeys)
          : state.storyboards,
      }));
    },

    reviewContinuityAssetVersionHuman: (assetId, versionId, reviewInput) => {
      const key = `${assetId}:${versionId}`;
      const current = get().continuityAssetVersions.find((item) => continuityAssetVersionKey(item) === key);
      if (!current) throw new Error(`连续性资产 ${assetId}/${versionId} 不存在`);
      if (reviewInput.status === "approved" && !current.reviewEvidenceVerifiedAt) {
        throw new Error(`连续性资产 ${assetId}/${versionId} 必须先通过本地缩略图文件与 SHA-256 安全校验`);
      }
      const reviewed = createHumanContinuityAssetApproval(current, reviewInput);
      set((state) => {
        const synchronizedStoryboards = state.storyboards.map((storyboard) => {
          const referencesVersion = storyboard.orderedReferenceManifest?.some((reference) => (
            `${reference.assetId}:${reference.versionId ?? ""}` === key
          ));
          return {
            ...storyboard,
            orderedReferenceManifest: storyboard.orderedReferenceManifest?.map((reference) => (
              `${reference.assetId}:${reference.versionId ?? ""}` === key
                ? {
                    ...reference,
                    contentFingerprint: reviewed.contentFingerprint,
                    approvalFingerprint: reviewed.approvalFingerprint,
                    approved: reviewed.approved,
                  }
                : reference
            )),
            visualReview: referencesVersion && storyboard.visualReview
              ? {
                ...storyboard.visualReview,
                status: "pending" as const,
                reasons: ["引用资产审批状态已变化，必须重新审核"],
              }
              : storyboard.visualReview,
          };
        });
        return {
          continuityAssetVersions: state.continuityAssetVersions.map((item) => (
            continuityAssetVersionKey(item) === key ? reviewed : item
          )),
          storyboards: reviewed.approval?.status === "rejected"
            ? invalidateStoryboardsForAssetVersionChanges(
                synchronizedStoryboards,
                new Set([key]),
                "引用的角色、场景或道具基准资产已被人工驳回",
                "引用资产已被人工驳回，必须更换资产、重新生成并审核",
              )
            : synchronizedStoryboards,
        };
      });
    },
  };
}
