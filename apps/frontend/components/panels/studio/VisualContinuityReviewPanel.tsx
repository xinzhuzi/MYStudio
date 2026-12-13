import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Eye, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { comfyImageUrlToB64 } from "@/lib/comfyui/comfy/comfy-execute";
import { storyboardImageReviewIssues, storyboardImageSource } from "@/lib/studio/storyboard-image-review-gate";
import {
  continuityAssetSafeReviewEvidencePaths,
  isContinuityAssetVersionApproved,
  normalizeOrderedReferences,
  storyboardContinuityStateIssues,
  storyboardPrimarySceneIssues,
  storyboardReferenceApprovalIssues,
  visualReviewInputFingerprint,
} from "@/lib/studio/visual-continuity";
import { cn } from "@/lib/utils";
import type {
  ContinuityAssetVersion,
  HumanContinuityAssetApprovalInput,
  HumanVisualReviewInput,
  StoryboardItem,
  StoryboardOrderedReference,
  VideoCandidate,
} from "@/types/studio";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";
import { ImagePreviewModal } from "@/components/ui/media-preview-modal";
import { VideoPendingReviewSection } from "./video-pending-review-section";
import { toPreviewSrc } from "@/lib/media/preview-src";

type VisualContinuityReviewPanelProps = {
  storyboards: StoryboardItem[];
  continuityAssetVersions: ContinuityAssetVersion[];
  onReview: (storyboardId: string, review: HumanVisualReviewInput) => void;
  onReviewAsset: (
    assetId: string,
    versionId: string,
    review: HumanContinuityAssetApprovalInput,
  ) => void;
  /** 图片级人审(1125 硬门)唯一入口:panel 读当前图字节后回调 store action。
   *  缺省=图片人审按钮禁用(测试桩可不接)。 */
  onReviewImage?: (storyboardId: string, input: {
    status: "approved" | "rejected";
    singleAppearancePassed: boolean;
    reasons: string[];
    imageBase64: string;
    evidencePath?: string;
  }) => Promise<void>;
  /** 1201 候选门「视频待审」区四件套:缺省(不传 videoCandidates)=区不渲染
   *  (测试桩零波及);接到 store 的 videoCandidates + 两个审 action + projectId。 */
  videoCandidates?: VideoCandidate[];
  onReviewVideo?: (storyboardId: string, input: {
    candidateId: string;
    status: "approved" | "rejected";
    checklist: { offscreenNoTalkingMouth: boolean; peopleCountCorrect: boolean; handsNormal: boolean; propsCountCorrect: boolean; noFakeText: boolean; dialogueAligned: boolean };
    reasons: string[];
    evidencePath?: string;
  }) => Promise<void>;
  onRestoreVideo?: (storyboardId: string, candidateId: string) => Promise<void>;
  projectId?: string;
};

function hasCurrentVisualReview(storyboard: StoryboardItem) {
  const review = storyboard.visualReview;
  return Boolean(review && review.inputFingerprint === visualReviewInputFingerprint(storyboard));
}

function firstStoryboardEvidencePath(storyboard?: StoryboardItem) {
  const review = storyboard?.visualReview;
  const reviewPath = storyboard && review && hasCurrentVisualReview(storyboard)
    ? review.evidencePaths[0]?.trim()
    : undefined;
  return reviewPath || storyboard?.mediaRef?.path?.trim();
}

export function VisualContinuityReviewPanel({
  storyboards,
  continuityAssetVersions,
  onReview,
  onReviewAsset,
  onReviewImage,
  videoCandidates,
  onReviewVideo,
  onRestoreVideo,
  projectId,
}: VisualContinuityReviewPanelProps) {
  const ordered = useMemo(
    () => [...storyboards].sort((left, right) => left.index - right.index),
    [storyboards],
  );
  const [selectedId, setSelectedId] = useState<string>();
  const selectedPosition = Math.max(0, ordered.findIndex((item) => item.id === selectedId));
  const selected = ordered[selectedPosition];
  const previous = selectedPosition > 0 ? ordered[selectedPosition - 1] : undefined;
  const next = selectedPosition < ordered.length - 1 ? ordered[selectedPosition + 1] : undefined;
  const [checkedCharacters, setCheckedCharacters] = useState<string[]>([]);
  const [checkedProps, setCheckedProps] = useState<string[]>([]);
  const [scenePassed, setScenePassed] = useState(false);
  const [transitionPassed, setTransitionPassed] = useState(false);
  const [textWatermarkPassed, setTextWatermarkPassed] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");
  const [imageSingleAppearance, setImageSingleAppearance] = useState(false);
  const [imageRejectionReason, setImageRejectionReason] = useState("");
  const [imageReviewBusy, setImageReviewBusy] = useState(false);
  /** 全屏预览打开时所选镜在面板序列里的位置;null=关闭(关闭必须回 null,否则遮罩残留堵住全部点击)。 */
  const [previewShotPosition, setPreviewShotPosition] = useState<number | null>(null);

  useEffect(() => {
    if (!ordered.length) {
      setSelectedId(undefined);
      return;
    }
    if (!selectedId || !ordered.some((item) => item.id === selectedId)) {
      setSelectedId(
        ordered.find((item) => storyboardImageReviewIssues(item).length > 0)?.id
          ?? ordered.find((item) => item.visualReview?.status !== "approved")?.id
          ?? ordered[0]!.id,
      );
    }
  }, [ordered, selectedId]);

  useEffect(() => {
    setCheckedCharacters([]);
    setCheckedProps([]);
    setScenePassed(false);
    setTransitionPassed(false);
    setTextWatermarkPassed(false);
    setRejectionReason("");
    setImageSingleAppearance(false);
    setImageRejectionReason("");
  }, [selected?.id]);

  if (!selected) return null;

  const characterIds = [...new Set(selected.continuityState?.characters.map((item) => item.characterId) ?? [])];
  const propReferences = selected.orderedReferenceManifest?.filter(
    (reference) => reference.referenceRole === "prop-state",
  ) ?? [];
  const assetApprovalIssues = storyboardReferenceApprovalIssues(selected, continuityAssetVersions);
  const continuityStateIssues = storyboardContinuityStateIssues(selected);
  const primarySceneIssues = storyboardPrimarySceneIssues(selected);
  const requiresTransition = Boolean(selected.continuityState?.previousStoryboardId);
  const currentEvidencePath = firstStoryboardEvidencePath(selected);
  const currentEvidencePaths = currentEvidencePath ? [currentEvidencePath] : [];
  const hasCurrentImage = currentEvidencePaths.length > 0;
  // 1125 人审实弹补缺:镜图在面板里只有五百来像素宽(原图 3829×2154),看不清
  // 手/包裹/重复人物——点图开全屏预览,复用 ImagePreviewModal(滚轮缩放/拖拽/
  // 方向键逐镜翻页)。预览序列=本章有画面的镜,按面板顺序。
  const previewEntries = ordered
    .map((item, position) => ({ position, path: firstStoryboardEvidencePath(item) }))
    .filter((entry): entry is { position: number; path: string } => Boolean(entry.path));
  const previewIndex = previewShotPosition === null
    ? null
    : previewEntries.findIndex((entry) => entry.position === previewShotPosition);
  const canApprove = hasCurrentImage
    && !selected.stale
    && Boolean(selected.continuityState)
    && Boolean(selected.continuityState?.sceneVersionId)
    && scenePassed
    && (!requiresTransition || transitionPassed)
    && characterIds.every((id) => checkedCharacters.includes(id))
    && propReferences.every((reference) => checkedProps.includes(`${reference.assetId}:${reference.versionId ?? ""}`))
    && textWatermarkPassed
    && continuityStateIssues.length === 0
    && assetApprovalIssues.length === 0
    && primarySceneIssues.length === 0;
  const statusCounts = ordered.reduce(
    (counts, item) => {
      counts[item.visualReview?.status ?? "pending"] += 1;
      return counts;
    },
    { pending: 0, approved: 0, rejected: 0 },
  );
  const totalShots = ordered.length;
  // 1125 图片人审硬门:出视频判据=storyboardImageReviewIssues 为空;徽标计数
  // 只含有分镜图的镜(1202:含视频镜——分镜图=关键帧首图;无图镜不属本门,另一头被「无首帧」拦)。
  const imageShots = ordered.filter((item) => storyboardImageSource(item));
  const imageApprovedCount = imageShots.filter((item) => storyboardImageReviewIssues(item).length === 0).length;
  const selectedImageIssues = storyboardImageReviewIssues(selected);
  const selectedImagePath = storyboardImageSource(selected);

  const submitImageReview = async (status: "approved" | "rejected") => {
    if (!onReviewImage || !selectedImagePath || imageReviewBusy) return;
    setImageReviewBusy(true);
    try {
      const imageBase64 = await comfyImageUrlToB64(selectedImagePath);
      await onReviewImage(selected.id, {
        status,
        singleAppearancePassed: imageSingleAppearance,
        reasons: status === "rejected" ? [imageRejectionReason] : [],
        imageBase64,
        evidencePath: selectedImagePath,
      });
      if (status === "approved") {
        const nextPending = ordered.find((item) =>
          item.id !== selected.id && storyboardImageReviewIssues(item).length > 0);
        if (nextPending) setSelectedId(nextPending.id);
      }
    } catch (error) {
      toast.error((error as Error).message || "图片人审提交失败");
    } finally {
      setImageReviewBusy(false);
    }
  };

  const submit = (status: "approved" | "rejected") => {
    onReview(selected.id, {
      status,
      reasons: status === "rejected" ? [rejectionReason] : [],
      characterChecks: characterIds.map((characterId) => ({
        characterId,
        passed: checkedCharacters.includes(characterId),
      })),
      sceneChecks: selected.continuityState?.sceneVersionId
        ? [{ sceneVersionId: selected.continuityState.sceneVersionId, passed: scenePassed }]
        : [],
      propChecks: propReferences.map((reference) => ({
        assetId: reference.assetId,
        versionId: reference.versionId,
        passed: checkedProps.includes(`${reference.assetId}:${reference.versionId ?? ""}`),
      })),
      transitionChecks: requiresTransition
        ? [{ previousStoryboardId: selected.continuityState?.previousStoryboardId, passed: transitionPassed }]
        : [],
      textWatermarkCheck: { passed: textWatermarkPassed },
      evidencePaths: currentEvidencePaths,
    });
  };

  return (
    <section
      aria-label="分镜视觉连续性人工审核"
      className="tts-glass-card overflow-hidden rounded-2xl border border-border bg-card/60 text-foreground backdrop-blur-xl"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 bg-primary/[0.04] px-4 py-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold tracking-wide">
            <Eye className="h-4 w-4 text-warning" />
            分镜视觉连续性人工审核
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">逐镜核对身份、场景和动作承接；未人工批准的镜头不能进入最终成片。</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5 text-[11px]" aria-label="视觉审核统计">
          <Badge variant="outline" className="border-primary/40 bg-primary/10 text-primary/80">当前第 {selectedPosition + 1} / {totalShots} 镜</Badge>
          <Badge
            variant="outline"
            className={imageApprovedCount === imageShots.length && imageShots.length > 0
              ? "border-success/40 bg-success/10 text-success/80"
              : "border-warning/40 bg-warning/10 text-warning/80"}
            aria-label="图片人审统计"
          >
            人审 {imageApprovedCount} / {imageShots.length}
          </Badge>
          <Badge variant="outline" className="border-warning/40 bg-warning/10 text-warning/80">待审 {statusCounts.pending} / {totalShots}</Badge>
          <Badge variant="outline" className="border-success/40 bg-success/10 text-success/80">通过 {statusCounts.approved} / {totalShots}</Badge>
          <Badge variant="outline" className="border-destructive/40 bg-destructive/10 text-destructive/80">驳回 {statusCounts.rejected} / {totalShots}</Badge>
        </div>
      </header>

      <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-border/50 bg-panel-elevated/70 p-2" aria-label="选择待审核分镜">
        {ordered.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-label={`审核第 ${item.index} 镜`}
            aria-pressed={item.id === selected.id}
            onClick={() => setSelectedId(item.id)}
            className={cn(
              "h-8 min-w-10 rounded-lg border px-2 text-[11px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-warning/40",
              item.id === selected.id
                ? "border-warning bg-warning text-warning-foreground"
                : storyboardImageReviewIssues(item).length === 0 && storyboardImageSource(item)
                  ? "border-success/70 bg-success/40 text-success/80"
                  : item.imageReview?.status === "rejected"
                    ? "border-destructive/70 bg-destructive/40 text-destructive/80"
                    : "border-warning/40 bg-warning/10 text-warning/80 hover:border-border",
            )}
          >
            {String(item.index).padStart(2, "0")}
          </button>
        ))}
      </div>

      <div className="grid gap-3 p-3 xl:grid-cols-[minmax(0,1fr)_310px]">
        <div className="min-w-0 space-y-3 rounded-xl border border-border/80 bg-card p-3">
          <div className="grid gap-2 md:grid-cols-3">
            <FrameEvidence label="上一镜" storyboard={previous} muted onOpen={previous ? () => setPreviewShotPosition(selectedPosition - 1) : undefined} />
            <FrameEvidence label="当前镜" storyboard={selected} current onOpen={() => setPreviewShotPosition(selectedPosition)} />
            <FrameEvidence label="下一镜" storyboard={next} muted onOpen={next ? () => setPreviewShotPosition(selectedPosition + 1) : undefined} />
          </div>
          <CanonicalAssetEvidence
            references={normalizeOrderedReferences(selected.orderedReferenceManifest)}
            versions={continuityAssetVersions}
            onReviewAsset={onReviewAsset}
          />
          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!previous}
              onClick={() => previous && setSelectedId(previous.id)}
              aria-label="审核上一镜"
            >
              <ChevronLeft className="h-4 w-4" />上一镜
            </Button>
            <div className="min-w-0 text-center">
              <div className="truncate text-xs font-medium">第 {selected.index} 镜 · {selected.continuityState?.groupId ?? "未分组"}</div>
              <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{selected.videoDesc || selected.prompt}</div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!next}
              onClick={() => next && setSelectedId(next.id)}
              aria-label="审核下一镜"
            >
              下一镜<ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="min-w-0 space-y-3 rounded-xl border border-border/80 bg-card p-3">
          {videoCandidates ? (
            <VideoPendingReviewSection
              storyboards={ordered}
              videoCandidates={videoCandidates}
              projectId={projectId}
              onReviewVideo={onReviewVideo}
              onRestoreVideo={onRestoreVideo}
            />
          ) : null}
          <section aria-label="图片人审" className={cn(
            "rounded-md border px-2.5 py-2",
            selectedImageIssues.length
              ? "border-warning/40 bg-warning/20"
              : "border-success/40 bg-success/20",
          )}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground/80">
                {selectedImageIssues.length ? <AlertTriangle className="h-3.5 w-3.5 text-warning" /> : <CheckCircle2 className="h-3.5 w-3.5 text-success" />}
                图片人审(未通过不能出视频)
              </div>
              <Badge
                variant="outline"
                className={selectedImageIssues.length
                  ? "border-warning/50 bg-warning/30 text-warning/80"
                  : "border-success/50 bg-success/40 text-success/80"}
              >
                {selected.imageReview?.status === "approved" ? "已通过" : selected.imageReview?.status === "rejected" ? "已驳回" : "待审"}
              </Badge>
            </div>
            {selected.imageReview?.status === "rejected" && selected.imageReview.reasons[0] ? (
              <div className="mt-1 text-[10px] text-destructive/90">驳回原因:{selected.imageReview.reasons[0]}</div>
            ) : null}
            {selectedImageIssues.length ? (
              <div className="mt-1 text-[10px] leading-4 text-warning/90">{selectedImageIssues[0]}</div>
            ) : null}
            <div className="mt-2 space-y-2">
              <ReviewCheck
                label="具名角色各只出现一次(重复人物门)"
                checked={imageSingleAppearance}
                onCheckedChange={setImageSingleAppearance}
              />
              <div>
                <label htmlFor={`image-review-reason-${selected.id}`} className="text-[11px] font-medium text-foreground/80">图片驳回原因</label>
                <Textarea
                  id={`image-review-reason-${selected.id}`}
                  value={imageRejectionReason}
                  onChange={(event) => setImageRejectionReason(event.target.value)}
                  placeholder="例如:主角画了两个 / 服装与设定不符"
                  className="mt-1 min-h-14 border-input/90 bg-background/85 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={!onReviewImage || imageReviewBusy || !imageRejectionReason.trim() || !selectedImagePath}
                  onClick={() => void submitImageReview("rejected")}
                  aria-label={`驳回第 ${selected.index} 镜图片`}
                >
                  <XCircle className="h-4 w-4" />驳回图片
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!onReviewImage || imageReviewBusy || !imageSingleAppearance || !selectedImagePath}
                  onClick={() => void submitImageReview("approved")}
                  aria-label={`通过第 ${selected.index} 镜图片人审`}
                  className="bg-success text-success-foreground hover:brightness-110"
                >
                  <CheckCircle2 className="h-4 w-4" />通过人审
                </Button>
              </div>
            </div>
          </section>
          <ReviewWarnings
            storyboard={selected}
            contractReasons={[
              ...continuityStateIssues,
              ...assetApprovalIssues,
              ...primarySceneIssues,
            ].map((issue) => issue.message)}
          />
          <ReviewEvidenceSummary review={selected.visualReview} />
          <div className="space-y-2" aria-label="视觉检查项">
            {characterIds.map((characterId) => (
              <ReviewCheck
                key={characterId}
                label={`角色 ${characterId} 的脸、服装和体型一致`}
                checked={checkedCharacters.includes(characterId)}
                onCheckedChange={(checked) => setCheckedCharacters((current) => checked
                  ? [...new Set([...current, characterId])]
                  : current.filter((id) => id !== characterId))}
              />
            ))}
            {propReferences.map((reference) => (
              <ReviewCheck
                key={`${reference.assetId}:${reference.versionId ?? ""}`}
                label={`道具 ${reference.assetId} 的状态和摆放一致`}
                checked={checkedProps.includes(`${reference.assetId}:${reference.versionId ?? ""}`)}
                onCheckedChange={(checked) => setCheckedProps((current) => checked
                  ? [...new Set([...current, `${reference.assetId}:${reference.versionId ?? ""}`])]
                  : current.filter((id) => id !== `${reference.assetId}:${reference.versionId ?? ""}`))}
              />
            ))}
            <ReviewCheck
              label={`场景 ${selected.continuityState?.sceneVersionId ?? "未设置"} 的布局、光线和色调一致`}
              checked={scenePassed}
              onCheckedChange={setScenePassed}
            />
            {requiresTransition ? (
              <ReviewCheck
                label={`与上一镜 ${selected.continuityState?.previousStoryboardId} 的方向和动作连续`}
                checked={transitionPassed}
                onCheckedChange={setTransitionPassed}
              />
            ) : null}
            <ReviewCheck
              label="文字与水印检查通过"
              checked={textWatermarkPassed}
              onCheckedChange={setTextWatermarkPassed}
            />
          </div>
          <div>
            <label htmlFor={`visual-review-reason-${selected.id}`} className="text-[11px] font-medium text-foreground/80">驳回原因</label>
            <Textarea
              id={`visual-review-reason-${selected.id}`}
              value={rejectionReason}
              onChange={(event) => setRejectionReason(event.target.value)}
              placeholder="指出具体换脸、服装、体型、空间或动作问题"
              className="mt-1 min-h-20 border-input/90 bg-background/85 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="destructive"
              disabled={!rejectionReason.trim()}
              onClick={() => submit("rejected")}
              aria-label={`驳回第 ${selected.index} 镜`}
            >
              <XCircle className="h-4 w-4" />驳回
            </Button>
            <Button
              type="button"
              disabled={!canApprove}
              onClick={() => submit("approved")}
              aria-label={`批准第 ${selected.index} 镜`}
              className="bg-success text-success-foreground hover:brightness-110"
            >
              <CheckCircle2 className="h-4 w-4" />人工批准
            </Button>
          </div>
        </div>
      </div>
      {previewIndex !== null && previewIndex >= 0 && previewEntries[previewIndex] ? (
        <ImagePreviewModal
          imageUrl={toPreviewSrc(previewEntries[previewIndex].path)}
          imageUrls={previewEntries.map((entry) => toPreviewSrc(entry.path))}
          initialIndex={previewIndex}
          isOpen
          onClose={() => setPreviewShotPosition(null)}
        />
      ) : null}
    </section>
  );
}

function CanonicalAssetEvidence({
  references,
  versions,
  onReviewAsset,
}: {
  references: StoryboardOrderedReference[];
  versions: ContinuityAssetVersion[];
  onReviewAsset: VisualContinuityReviewPanelProps["onReviewAsset"];
}) {
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({});
  const versionsByKey = new Map(
    versions.map((version) => [`${version.assetId}:${version.versionId}`, version]),
  );
  return (
    <section aria-label="本镜 canonical 资产对照" className="rounded-lg border border-border/50 bg-panel-elevated/70 p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-[11px] font-semibold text-foreground/80">有序 canonical / 场景 / 道具对照</div>
        <div className="text-[10px] text-muted-foreground">按 provider 引用顺序展示</div>
      </div>
      <div className="space-y-2">
        {references.map((reference) => {
          const version = versionsByKey.get(`${reference.assetId}:${reference.versionId ?? ""}`);
          const approved = Boolean(version && isContinuityAssetVersionApproved(version));
          const rejected = version?.approval?.status === "rejected";
          const safeReviewEvidencePaths = version ? continuityAssetSafeReviewEvidencePaths(version) : [];
          const hasCompleteReviewEvidence = Boolean(
            version && safeReviewEvidencePaths.length === version.referenceImagePaths.length,
          );
          const hasVerifiedReviewEvidence = Boolean(version?.reviewEvidenceVerifiedAt);
          const versionKey = version ? `${version.assetId}:${version.versionId}` : "";
          const reviewReason = versionKey ? reviewReasons[versionKey] ?? "" : "";
          const paths = version?.referenceImagePaths ?? reference.referenceImagePaths ?? [reference.imagePath ?? ""];
          const viewTypes = version?.referenceViewTypes ?? reference.referenceViewTypes ?? [];
          const anchors = version?.identityAnchors ?? reference.identityAnchors;
          const anchorText = [
            anchors?.faceShape,
            anchors?.hairStyle,
            ...(anchors?.uniqueMarks ?? []),
          ].filter(Boolean).join("；");
          const sceneText = version?.assetKind === "scene"
            ? [version.spatialLayout, version.lightingDesign, version.colorPalette].filter(Boolean).join("；")
            : "";
          return (
            <article key={`${reference.order}:${reference.assetId}:${reference.versionId ?? ""}`} className="rounded-md border border-border/50 bg-muted/35 p-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="font-medium text-foreground/80">
                  @{reference.order} · {reference.assetName || reference.assetId} · {reference.versionId || "未设置版本"}
                </div>
                <Badge
                  variant="outline"
                  className={approved
                    ? "border-success/50 bg-success/50 text-success/80"
                    : rejected
                      ? "border-destructive/50 bg-destructive/50 text-destructive/80"
                      : "border-warning/50 bg-warning/50 text-warning/80"}
                >
                  {approved ? "已人工批准" : rejected ? "已人工驳回" : "待人工审核"}
                </Badge>
              </div>
              <div className="mt-1 text-[10px] text-muted-foreground">
                {reference.referenceRole ?? "未设置角色"}
                {version?.wardrobeVersion ? ` · 服装 ${version.wardrobeVersion}` : ""}
                {version?.sceneViewpointId ? ` · 视角 ${version.sceneViewpointId}` : ""}
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <AssetImageStrip
                  label="参考原图"
                  paths={paths.filter(Boolean)}
                  altPrefix={version?.label ?? reference.assetName ?? reference.assetId}
                  viewTypes={viewTypes}
                  altLabel="参考图"
                  fallback="无参考原图"
                />
                <AssetImageStrip
                  label="人工审核缩略图"
                  paths={safeReviewEvidencePaths.length ? safeReviewEvidencePaths : paths.filter(Boolean)}
                  altPrefix={version?.label ?? reference.assetName ?? reference.assetId}
                  viewTypes={viewTypes}
                  altLabel="人工审核缩略图"
                  fallback="暂无安全审核缩略图"
                />
              </div>
              {anchorText ? <div className="mt-2 text-[10px] leading-4 text-muted-foreground">文字锚点：{anchorText}</div> : null}
              {sceneText ? <div className="mt-2 text-[10px] leading-4 text-muted-foreground">场景锚点：{sceneText}</div> : null}
              {version?.contentFingerprint ? (
                <div className="mt-1 break-all text-[9px] leading-4 text-muted-foreground">
                  内容指纹：{version.contentFingerprint.slice(0, 48)}{version.contentFingerprint.length > 48 ? "…" : ""}
                </div>
              ) : null}
              {version?.approvalFingerprint ? (
                <div className="mt-1 break-all text-[9px] leading-4 text-muted-foreground">
                  批准指纹：{version.approvalFingerprint.slice(0, 48)}{version.approvalFingerprint.length > 48 ? "…" : ""}
                </div>
              ) : null}
              {version?.approval?.reason ? (
                <div className="mt-1 text-[10px] leading-4 text-muted-foreground">上次审核说明：{version.approval.reason}</div>
              ) : null}
              {version && !hasCompleteReviewEvidence ? (
                <div className="mt-1 text-[10px] leading-4 text-warning">
                  缺少逐图安全缩略证据；请先生成严格小于 1MB 的 *_thumb.png。
                </div>
              ) : null}
              {version && hasCompleteReviewEvidence && !hasVerifiedReviewEvidence ? (
                <div className="mt-1 text-[10px] leading-4 text-warning">
                  缩略图尚未完成本地文件、尺寸、字节数与 SHA-256 安全校验；请使用单资产安全推广命令。
                </div>
              ) : null}
              {!approved && version ? (
                <div className="mt-2 space-y-2">
                  <Textarea
                    value={reviewReason}
                    onChange={(event) => setReviewReasons((current) => ({
                      ...current,
                      [versionKey]: event.target.value,
                    }))}
                    aria-label={`资产审核说明 ${version.assetId} ${version.versionId}`}
                    placeholder="批准可填写核对说明；驳回必须说明具体问题"
                    className="min-h-16 border-input/90 bg-background/85 text-[10px]"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      className="h-7 text-[11px]"
                      disabled={!reviewReason.trim()}
                      aria-label={`驳回资产 ${version.assetId} ${version.versionId}`}
                      onClick={() => onReviewAsset(version.assetId, version.versionId, {
                        status: "rejected",
                        reason: reviewReason.trim(),
                        evidencePaths: safeReviewEvidencePaths,
                      })}
                    >
                      驳回资产
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      disabled={!version.structurallyComplete || !hasCompleteReviewEvidence || !hasVerifiedReviewEvidence}
                      aria-label={`批准资产 ${version.assetId} ${version.versionId}`}
                      onClick={() => onReviewAsset(version.assetId, version.versionId, {
                        status: "approved",
                        ...(reviewReason.trim() ? { reason: reviewReason.trim() } : {}),
                        evidencePaths: safeReviewEvidencePaths,
                      })}
                    >
                      人工批准该资产
                    </Button>
                  </div>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function AssetImageStrip({
  label,
  paths,
  altPrefix,
  viewTypes,
  altLabel,
  fallback,
}: {
  label: string;
  paths: string[];
  altPrefix: string;
  viewTypes: string[];
  altLabel: string;
  fallback: string;
}) {
  return (
    <div aria-label={label} className="rounded-lg border border-border/50 bg-panel-elevated/70 p-1.5">
      <div className="mb-1 text-[10px] font-medium text-muted-foreground">{label}</div>
      {paths.length ? (
        <div className="grid grid-cols-2 gap-1.5">
          {paths.map((path, index) => (
            <figure key={`${path}:${index}`} className="relative overflow-hidden rounded-md border border-border/50 bg-muted/35">
              <LocalImage src={path}
                alt={`${altPrefix} ${viewTypes[index] ?? `图${index + 1}`} ${altLabel}`}
                className="aspect-video h-full w-full object-contain"
              />
              <ResolutionBadge src={toPreviewSrc(path)} />
            </figure>
          ))}
        </div>
      ) : (
        <div className="flex min-h-12 items-center justify-center text-[10px] text-muted-foreground">{fallback}</div>
      )}
    </div>
  );
}

function FrameEvidence({
  label,
  storyboard,
  current = false,
  muted = false,
  onOpen,
}: {
  label: string;
  storyboard?: StoryboardItem;
  current?: boolean;
  muted?: boolean;
  /** 点图开全屏预览(1125 人审实弹补缺);缺省=纯展示。 */
  onOpen?: () => void;
}) {
  const evidencePath = firstStoryboardEvidencePath(storyboard);
  const image = evidencePath ? (
    <LocalImage
      src={evidencePath}
      alt={`${label}第 ${storyboard?.index ?? "—"} 镜画面`}
      className="h-full w-full object-contain"
    />
  ) : null;
  return (
    <figure className={cn(
      "overflow-hidden rounded-lg border bg-panel-elevated/70",
      current ? "border-warning/80 ring-1 ring-warning/25" : "border-border",
      muted && "opacity-75",
    )}>
      <figcaption className="flex items-center justify-between border-b border-border px-2.5 py-1.5 text-[11px] text-muted-foreground">
        <span>{label}</span><span>{storyboard ? `#${storyboard.index}` : "—"}</span>
      </figcaption>
      <div className="relative aspect-video bg-muted/35">
        {evidencePath ? (
          onOpen ? (
            <button
              type="button"
              onClick={onOpen}
              aria-label={`放大查看${label}第 ${storyboard?.index ?? "—"} 镜画面`}
              className="block h-full w-full cursor-zoom-in rounded-md outline-none focus-visible:ring-2 focus-visible:ring-warning/50 focus-visible:ring-inset"
            >
              {image}
            </button>
          ) : image
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">无画面证据</div>
        )}
        {evidencePath ? <ResolutionBadge src={toPreviewSrc(evidencePath)} /> : null}
      </div>
    </figure>
  );
}

function ReviewCheck({
  label,
  checked,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border/50 bg-muted/35 px-2.5 py-2 text-[11px] leading-4 text-foreground/80">
      <Checkbox
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        aria-label={label}
        className="mt-0.5"
      />
      <span>{label}</span>
    </label>
  );
}

function ReviewEvidenceSummary({
  review,
}: {
  review?: StoryboardItem["visualReview"];
}) {
  if (!review) {
    return (
      <section aria-label="当前镜审核证据" className="rounded-lg border border-border/50 bg-panel-elevated/70 px-2.5 py-2 text-[10px] text-muted-foreground">
        当前镜尚未提交审核记录。
      </section>
    );
  }
  // 1129:盘上旧审核记录没有后加的 checks/evidencePaths 数组——逐数组缺省,不再整页白
  const checks: Array<{ label: string; passed: boolean }> = [
    ...(review.characterChecks ?? []).map((check) => ({ label: `角色 ${check.characterId}`, ...check })),
    ...(review.sceneChecks ?? []).map((check) => ({ label: `场景 ${check.sceneVersionId}`, ...check })),
    ...(review.propChecks ?? []).map((check) => ({ label: `道具 ${check.assetId}`, ...check })),
    ...(review.transitionChecks ?? []).map((check) => ({ label: `转场 ${check.previousStoryboardId ?? "上一镜"}`, ...check })),
    { label: "文字与水印", ...review.textWatermarkCheck },
  ];
  const evidencePaths = (review.evidencePaths ?? []).map((path) => path.trim()).filter(Boolean);
  const passedChecks = checks.filter((check) => check.passed).length;
  const reviewedAt = review.reviewedAt && Number.isFinite(review.reviewedAt)
    ? new Date(review.reviewedAt).toLocaleString("zh-CN")
    : "未记录";
  return (
    <section aria-label="当前镜审核证据" className="rounded-lg border border-border/50 bg-panel-elevated/70 px-2.5 py-2 text-[10px] text-muted-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-foreground/80">已提交审核证据</span>
        <Badge variant="outline" className={review.reviewer === "human"
          ? "border-success/50 bg-success/40 text-success/80"
          : "border-border bg-muted/60 text-muted-foreground"}>
          {review.reviewer === "human"
            ? "人工审核"
            : review.reviewer === "vlm"
              ? review.status === "rejected" ? "VLM 预审不通过" : "VLM 预审通过"
              : "自动记录"}
        </Badge>
      </div>
      <div className="mt-1 grid gap-1 sm:grid-cols-2">
        <span>状态：{review.status}</span>
        <span>审核时间：{reviewedAt}</span>
        <span>逐项检查：{passedChecks} / {checks.length} 通过</span>
        <span>画面证据：{evidencePaths.length} 个</span>
      </div>
      {evidencePaths.length ? (
        <ul className="mt-1 space-y-0.5" aria-label="当前镜画面证据路径">
          {evidencePaths.map((path) => (
            <li key={path} className="truncate font-mono text-[9px] text-muted-foreground" title={path}>{path}</li>
          ))}
        </ul>
      ) : null}
      <ul className="mt-1 space-y-0.5" aria-label="当前镜逐项审核检查">
        {checks.map((check) => (
          <li key={check.label} className={check.passed ? "text-success" : "text-destructive"}>
            {check.passed ? "通过" : "未通过"} · {check.label}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReviewWarnings({
  storyboard,
  contractReasons,
}: {
  storyboard: StoryboardItem;
  contractReasons: string[];
}) {
  const reasons = [
    ...(storyboard.visualReview?.reasons ?? []),
    ...(storyboard.stale ? [storyboard.staleReason || "镜头已过期，必须重新生成"] : []),
    ...(storyboard.visualReview && !hasCurrentVisualReview(storyboard)
      ? ["审核输入已变化，必须重新审核"]
      : []),
    ...(!firstStoryboardEvidencePath(storyboard)
      ? ["缺少当前镜画面证据"]
      : []),
    ...(!storyboard.continuityState ? ["缺少连续镜头状态"] : []),
    ...contractReasons,
  ];
  return (
    <div className={cn(
      "rounded-md border px-2.5 py-2 text-[11px]",
      reasons.length ? "border-warning/40 bg-warning/30 text-warning/80" : "border-border/50 bg-muted/35 text-muted-foreground",
    )}>
      <div className="flex items-center gap-1.5 font-medium">
        {reasons.length ? <AlertTriangle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5 text-success" />}
        {storyboard.visualReview?.status === "approved" ? "已有人工作出批准记录" : "当前审核状态"}
      </div>
      <div className="mt-1">{reasons.join("；") || "无已记录问题；仍需逐项人工勾选确认。"}</div>
    </div>
  );
}
