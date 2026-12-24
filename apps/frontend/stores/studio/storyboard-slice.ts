/**
 * Storyboard slice — 从 studio-store.ts 拆出(Child 2 R3 Step 9)。
 *
 * 6 个 storyboard actions。依赖:rebuildTracks(production 域)、updateStoryboard
 * (本 slice)、startMediaTask/finishMediaTask(agent 域)、continuityAssetVersions(读)。
 * 全部通过注入的 get() 访问跨域,行为与原内联实现 1:1 一致。
 */
import type {
  StoryboardItem,
  StoryboardMediaRef,
  StoryboardKeyframe,
  HumanVisualReviewInput,
  StoryboardImageReview,
  ContinuityAssetVersion,
} from "@/types/studio";
import type { VideoCandidate } from "@/types/studio";
import type {
  VideoHumanChecklist,
  StoryboardVideoReview,
} from "@/types/studio-storyboard-types";
import type { VlmReviewArtifactV1 } from "@/types/contracts/vlm-review-workflow";
import { sha256FromBase64Image } from "@/lib/studio/image-content-hash";
import { storyboardImageSource } from "@/lib/studio/storyboard-image-review-gate";
import { reuseStoryboardPicture, stashSupersededContinuity } from "@/lib/studio/storyboard-continuity-rebake";
import { buildH3VideoPromotionUpdates } from "@/lib/comfyui/h3/h3-shot-landing";
import { videoChecklistRequiredKeys } from "@/lib/studio/storyboard-video-review-gate";
import { createStudioWorkflowId } from "./studio-store-runtime";
import {
  assertStoryboardSpeechWrite,
  markStale,
  mergeStoryboardReplacement,
  storyboardSourceFingerprint,
  storyboardTextLayerFingerprint,
} from "./studio-store-continuity-helpers";
import {
  STORYBOARD_TABLE_SAVE_STALE_REASON,
  pickStoryboardItemPatch,
  storyboardHasOutput,
  storyboardItemDiffKeys,
} from "@/lib/studio/storyboard-item-diff";
import {
  createHumanVisualReview,
  createVlmVisualReview,
  markContinuityDependentsStale,
  visualReviewInputFingerprint,
} from "@/lib/studio/visual-continuity";
import {
  normalizeStoryboardKeyframes,
  validateStoryboardKeyframes,
} from "@/lib/studio/keyframes";
import { normalizeH3DurationUs } from "@/lib/studio/h3-duration-us";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "./studio-store";

/** Storyboard slice 契约。 */
export interface StoryboardSlice {
  storyboards: StoryboardItem[];
  addStoryboard: (item?: Partial<StoryboardItem>) => string;
  replaceStoryboardsForEpisode: (episodeId: string, items: StoryboardItem[], options?: { baselineItems?: StoryboardItem[] }) => void;
  updateStoryboard: (id: string, updates: Partial<StoryboardItem>) => void;
  /**
   * 关键帧序列唯一写入口(design §1.2):校验 I2~I4 → 写 keyframes +
   * 首帧镜像 mediaRef(I1) → 指纹级联(改帧打回审核/标 stale)→ 媒体任务轨迹。
   * 其他任何地方禁止手拼 keyframes。
   */
  setStoryboardKeyframes: (
    id: string,
    frames: StoryboardKeyframe[],
    reason: "backfill" | "generate" | "upscale" | "plan" | "edit",
  ) => void;
  writeStoryboardAudio: (
    id: string,
    updates: Pick<
      StoryboardItem,
      | "audioRef"
      | "shotAudioBindings"
      | "ttsJob"
      | "ttsGenerationId"
      | "ttsBackend"
      | "ttsMocked"
      | "ttsEmotionCapability"
      | "ttsWarning"
    >,
  ) => void;
  reviewStoryboardHuman: (id: string, review: HumanVisualReviewInput) => void;
  /** 沿用现有画面(1224)唯一写入口:人确认画面仍适用后重烘连续性指纹、清过期、审核回待审。 */
  rebakeStoryboardContinuity: (id: string) => void;
  /**
   * 图片级人审唯一写入口(1125 硬门):批准/驳回当前分镜图。imageBase64=审核时
   * 实际看到的图片字节(调用点经 readStoryboardImageB64 读盘),action 内计算
   * SHA-256 落库作发车对账指纹。其余任何代码禁止直写 imageReview
   * (updateStoryboard 同 visualReview 一并剥离)。
   */
  reviewStoryboardImage: (
    id: string,
    input: {
      status: "approved" | "rejected";
      /** 具名角色各只出现一次(重复人物门);approved 时必须为 true。 */
      singleAppearancePassed: boolean;
      reasons: string[];
      imageBase64: string;
      evidencePath?: string;
    },
  ) => Promise<void>;
  /**
   * 视频级人审唯一写入口(1201 候选门,镜像 reviewStoryboardImage):通过=该
   * pending-review 候选提升为在役(写形状=buildH3VideoPromotionUpdates,与
   * 1201 前直落逐字段一致)+候选行标 ready+meta.humanReview 落档+在役侧
   * videoReview 记录(绑定登记内容哈希,提升前重核);驳回=候选标 rejected
   * +必填原因,在役零写。其余任何代码禁止直写 videoReview/候选 state
   * (updateStoryboard 一并剥离 videoReview)。
   */
  reviewStoryboardVideo: (
    id: string,
    input: {
      candidateId: string;
      status: "approved" | "rejected";
      checklist: VideoHumanChecklist;
      reasons: string[];
      evidencePath?: string;
    },
  ) => Promise<void>;
  /** 回退到上一已审版(转移表第 7 行):守卫=候选 humanReview approved+state
   *  ready+现测哈希相符;写回在役+以原 humanReview 重建 videoReview(不要求
   *  重新人审);不删新候选(版本史完整)。 */
  restoreStoryboardVideo: (id: string, candidateId: string) => Promise<void>;
  writeStoryboardVlmReview: (id: string, artifact: VlmReviewArtifactV1, evidencePath?: string) => void;
  bindStoryboardMedia: (
    id: string,
    mediaRef: StoryboardMediaRef,
    /** B1(09-29):video 落账的 ffprobe 实测时长(微秒);先 probe 后调,非法值经守卫拒收。 */
    h3DurationUs?: number,
  ) => void;
}

/** slice 能看到的 store 局部视图 + 跨域依赖。 */
interface StoryboardSliceStore {
  storyboards: StoryboardItem[];
  continuityAssetVersions: ContinuityAssetVersion[];
  /** 视频审 action 读写候选行(直写,不经 updateVideoCandidate——避开任务搅动) */
  videoCandidates: VideoCandidate[];
  updateStoryboard: (id: string, updates: Partial<StoryboardItem>) => void;
  rebuildTracks: () => void;
  startMediaTask: (input: {
    kind: string;
    targetId: string;
    episodeId?: string;
    provider?: string;
    inputFingerprint?: string;
  }) => string;
  finishMediaTask: (
    id: string,
    output?: { outputRef?: string; outputRefs?: string[] },
  ) => void;
}

type SetFn = (
  fn: (state: StoryboardSliceStore) => Partial<StoryboardSliceStore>,
) => void;
type GetFn = () => StoryboardSliceStore;

/** storyboard slice 的 action 实现。 */
export function createStoryboardSliceActions(set: SetFn, get: GetFn) {
  return {
    addStoryboard: (item: Partial<StoryboardItem> = {}): string => {
      assertStoryboardSpeechWrite(item);
      const id = item.id ?? createStudioWorkflowId("sb");
      const storyboard: StoryboardItem = {
        id,
        episodeId: item.episodeId ?? "episode-1",
        index: item.index ?? get().storyboards.length + 1,
        trackKey: item.trackKey ?? `track-${get().storyboards.length + 1}`,
        trackId: item.trackId ?? "",
        duration: item.duration ?? 5,
        prompt: item.prompt ?? "",
        videoDesc: item.videoDesc ?? "",
        assetIds: item.assetIds ?? [],
        mediaRef: item.mediaRef,
        imageWorkflowId: item.imageWorkflowId,
        imageWorkflowNodeId: item.imageWorkflowNodeId,
        shouldGenerateImage: item.shouldGenerateImage,
        sourceEvidence: item.sourceEvidence,
        orderedReferenceManifest: item.orderedReferenceManifest,
        shotSemantics: item.shotSemantics,
        continuityState: item.continuityState,
        visualReview: item.visualReview,
        audioRef: item.audioRef,
        state: item.state ?? "idle",
        reason: item.reason,
        stale: item.stale,
        staleReason: item.staleReason,
        staleSince: item.staleSince,
        sourceRunId: item.sourceRunId,
        sourceFingerprint: item.sourceFingerprint ?? storyboardSourceFingerprint(item),
        outputVersion: item.outputVersion,
        emotion: item.emotion,
        orientation: item.orientation,
        spatialRelation: item.spatialRelation,
        associateAssetsNames: item.associateAssetsNames,
        lines: item.lines,
        ...(item.speechMode !== undefined ? { speechMode: item.speechMode } : {}),
        ...(item.speechMode === "none" ? {
          durationTarget: item.durationTarget,
          shotAudioBindings: item.shotAudioBindings,
        } : {}),
        speakerId: item.speakerId,
        sound: item.sound,
      };
      set((state) => ({ storyboards: [...state.storyboards, storyboard] }));
      get().rebuildTracks();
      return id;
    },

    replaceStoryboardsForEpisode: (
      episodeId: string,
      items: StoryboardItem[],
      options: { baselineItems?: StoryboardItem[] } = {},
    ): void => {
      const baselineItems = options.baselineItems;
      if (baselineItems) {
        const alignedLength = Math.min(items.length, baselineItems.length);
        for (let position = 0; position < alignedLength; position += 1) {
          if (baselineItems[position]?.index !== items[position]?.index) {
            throw new Error("分镜表保存中止：基线镜与新镜未按序号对齐");
          }
        }
      }
      set((state) => ({
        storyboards: [
          ...state.storyboards.filter((item) => item.episodeId !== episodeId),
          ...items.map((item, position) => {
            const baseline = baselineItems && position < baselineItems.length
              ? baselineItems[position]
              : undefined;
            if (baseline) {
              const tablePrevious = state.storyboards.find(
                (current) => current.episodeId === episodeId && current.index === item.index,
              );
              if (tablePrevious) {
                // 分镜表增量保存(design §3.5 规定 1–4、§3.6):只落差异键,其余字段保持盘上现值。
                const diffKeys = storyboardItemDiffKeys(baseline, item);
                if (diffKeys.length === 0) return tablePrevious;            // 规定 1
                const next: StoryboardItem = {
                  ...tablePrevious,
                  ...pickStoryboardItemPatch(item, diffKeys),               // 规定 2
                };
                if (
                  storyboardTextLayerFingerprint(tablePrevious)
                  !== storyboardTextLayerFingerprint(next)
                ) {
                  // 1224:被清的那一份先留底(有产出的镜),供人点「沿用现有画面」时重烘指纹
                  next.supersededContinuity = stashSupersededContinuity(tablePrevious, next, STORYBOARD_TABLE_SAVE_STALE_REASON);
                  next.continuityState = undefined;                         // 规定 3
                  next.orderedReferenceManifest = undefined;
                }
                if (diffKeys.includes("associateAssetsNames")) {            // 规定 4
                  next.assetBindings = undefined;
                }
                const merged = mergeStoryboardReplacement(
                  tablePrevious,
                  next,
                  STORYBOARD_TABLE_SAVE_STALE_REASON,
                );
                if (!merged.stale && storyboardHasOutput(tablePrevious)) {  // 有产出的镜改任何一格都标
                  return {
                    ...markStale(merged, STORYBOARD_TABLE_SAVE_STALE_REASON),
                    visualReview: merged.visualReview
                      ? {
                          ...merged.visualReview,
                          status: "pending" as const,
                          reasons: ["分镜画面或连续性输入已变化，必须重新审核"],
                        }
                      : merged.visualReview,
                  };
                }
                return merged;
              }
              // 防御:调用方给了基线镜,就是认定这一行有盘上镜可打补丁。找不到时不许落到下面
              // 的整章重落(那会把这一行当新镜建出来),直接抛错——set 的更新函数抛错=零写。
              throw new Error("分镜表保存中止：基线镜在盘上没有对应的镜");
            }
            // ↓ 以下是从前那一段,逐字不变 ↓
            const previous =
              state.storyboards.find((current) => current.id === item.id) ??
              state.storyboards.find(
                (current) =>
                  current.episodeId === episodeId && current.index === item.index,
              );
            if (!previous) {
              assertStoryboardSpeechWrite(item);
              return {
                ...item,
                sourceFingerprint:
                  item.sourceFingerprint ?? storyboardSourceFingerprint(item),
              };
            }
            const next: StoryboardItem = { ...previous, ...item };
            // W1(1112 验尸 .trellis/tasks/11-12-storyboard-asset-refchain-repair):
            // toStoryboardItems 产出的文本层条目不含 continuityState/
            // orderedReferenceManifest 键——此前被 {...previous} 静默继承,旧
            // continuity 层随新文本原样带进 next,撕裂(旧锚定 vs 新文本)对
            // 指纹比对不可见。改为:文本层指纹真变了才失效两层(缺失=待生图
            // 回写 landStoryboardContinuity 重建);文本未变的重新保存零扰动
            // (continuity 原样保留,全指纹稳定,不误标脏)。
            if (
              storyboardTextLayerFingerprint(previous)
              !== storyboardTextLayerFingerprint(next)
            ) {
              next.continuityState = item.continuityState;
              next.orderedReferenceManifest = item.orderedReferenceManifest;
            }
            // 1120 复核②修:镜 id 确定性派生(sb-{episodeId}-{index}),重跑分镜表
            // 同 index 恒同 id——新表产物(toStoryboardItems)不含 assetBindings 键,
            // {...previous} 会把旧绑定整体继承到阵容已换的新镜(发车校验旧行仍
            // 可解析有图即放行=「绑定已核」假象)。阵容变了才失效(未变的重新
            // 保存零扰动,与 W1 同纪律);失效后读路按 associateAssetsNames 推导
            // 兼容(resolveStoryboardAssetBindings),重跑绑定重建契约。
            if (
              (previous.associateAssetsNames ?? []).join("\n")
              !== (item.associateAssetsNames ?? []).join("\n")
            ) {
              next.assetBindings = item.assetBindings;
            }
            return mergeStoryboardReplacement(
              previous,
              next,
              "storyboard source changed",
            );
          }),
        ],
      }));
      get().rebuildTracks();
    },

    updateStoryboard: (id: string, updates: Partial<StoryboardItem>): void => {
      const {
        visualReview: _ignoredVisualReview,
        imageReview: _ignoredImageReview,
        videoReview: _ignoredVideoReview,
        ...safeUpdates
      } = updates;
      if (Object.keys(safeUpdates).length === 0) return;
      const previous = get().storyboards.find((item) => item.id === id);
      const previousReviewFingerprint = previous
        ? visualReviewInputFingerprint(previous)
        : undefined;
      set((state) => ({
        storyboards: state.storyboards.map((item) =>
          item.id === id
            ? mergeStoryboardReplacement(
                item,
                { ...item, ...safeUpdates },
                "storyboard source changed",
              )
            : item,
        ),
      }));
      const current = get().storyboards.find((item) => item.id === id);
      if (
        previousReviewFingerprint &&
        current &&
        previousReviewFingerprint !== visualReviewInputFingerprint(current)
      ) {
        set((state) => ({
          storyboards: markContinuityDependentsStale(
            state.storyboards.map((item) =>
              item.id === id && item.visualReview
                ? {
                    ...item,
                    visualReview: {
                      ...item.visualReview,
                      status: "pending" as const,
                      reasons: ["分镜画面或连续性输入已变化，必须重新审核"],
                    },
                  }
                : item,
            ),
            id,
          ),
        }));
      }
      get().rebuildTracks();
    },

    writeStoryboardAudio: (
      id: string,
      updates: Partial<StoryboardItem>,
    ): void => {
      set((state) => ({
        storyboards: state.storyboards.map((item) => {
          if (item.id !== id) return item;
          const next = { ...item, ...updates };
          assertStoryboardSpeechWrite(next, item);
          return next;
        }),
      }));
      get().rebuildTracks();
    },

    reviewStoryboardHuman: (
      id: string,
      reviewInput: HumanVisualReviewInput,
    ): void => {
      const storyboard = get().storyboards.find((item) => item.id === id);
      if (!storyboard) throw new Error(`分镜 ${id} 不存在`);
      const visualReview = createHumanVisualReview(
        storyboard,
        reviewInput,
        get().continuityAssetVersions,
      );
      set((state) => ({
        storyboards: state.storyboards.map((item) =>
          item.id === id ? { ...item, visualReview } : item,
        ),
      }));
    },

    rebakeStoryboardContinuity: (id: string): void => {
      const storyboard = get().storyboards.find((item) => item.id === id);
      if (!storyboard) throw new Error(`分镜 ${id} 不存在`);
      const reused = reuseStoryboardPicture(storyboard); // 拒绝时抛错,set 不执行=零写
      set((state) => ({
        storyboards: state.storyboards.map((item) => (item.id === id ? reused : item)),
      }));
      get().rebuildTracks();
    },

    reviewStoryboardImage: async (
      id: string,
      input: {
        status: "approved" | "rejected";
        singleAppearancePassed: boolean;
        reasons: string[];
        imageBase64: string;
        evidencePath?: string;
      },
    ): Promise<void> => {
      const storyboard = get().storyboards.find((item) => item.id === id);
      if (!storyboard) throw new Error(`分镜 ${id} 不存在`);
      // 1202:人审对象=分镜图源(图片镜 mediaRef/视频镜 keyframes[0]),与人审门同一判据;
      // 此前只认 mediaRef 是图的镜,视频镜换了定稿图无处过审。
      if (!storyboardImageSource(storyboard)) {
        throw new Error(`分镜 ${id} 没有待人审的分镜图`);
      }
      const reasons = input.reasons.map((reason) => reason.trim()).filter(Boolean);
      if (input.status === "approved" && !input.singleAppearancePassed) {
        throw new Error(`分镜 ${id} 通过人审前必须确认「具名角色各只出现一次」`);
      }
      if (input.status === "rejected" && reasons.length === 0) {
        throw new Error(`分镜 ${id} 驳回时必须填写原因`);
      }
      let contentSha256: string;
      try {
        contentSha256 = await sha256FromBase64Image(input.imageBase64);
      } catch (error) {
        throw new Error(`分镜 ${id} 图片内容指纹计算失败:${(error as Error).message}`);
      }
      const imageReview: StoryboardImageReview = {
        status: input.status,
        reviewedAt: Date.now(),
        reasons,
        singleAppearancePassed: input.status === "approved" ? input.singleAppearancePassed : false,
        contentSha256,
        evidencePath: input.evidencePath?.trim() || undefined,
      };
      set((state) => ({
        storyboards: state.storyboards.map((item) =>
          item.id === id ? { ...item, imageReview } : item,
        ),
      }));
    },

    reviewStoryboardVideo: async (
      id: string,
      input: {
        candidateId: string;
        status: "approved" | "rejected";
        checklist: VideoHumanChecklist;
        reasons: string[];
        evidencePath?: string;
      },
    ): Promise<void> => {
      // ── 守卫 1:分镜/候选在册 + 候选归属本镜 + provider/filePath 在位 ──
      const storyboard = get().storyboards.find((item) => item.id === id);
      if (!storyboard) throw new Error(`分镜 ${id} 不存在`);
      const candidate = get().videoCandidates.find((item) => item.id === input.candidateId);
      if (!candidate) throw new Error(`候选 ${input.candidateId} 不存在`);
      if (candidate.provider !== "h3-comfyui" || candidate.meta?.storyboardId !== id) {
        throw new Error(`候选 ${input.candidateId} 不属于分镜 ${id}(或非 H3 候选)`);
      }
      const filePath = candidate.filePath;
      if (!filePath?.trim()) throw new Error(`候选 ${input.candidateId} 无文件引用,不可审`);
      const reasons = input.reasons.map((reason) => reason.trim()).filter(Boolean);
      // ── 守卫 2:只有 pending-review 可审(重复提升/已驳回再提=报错,幂等自护)──
      if (candidate.state !== "pending-review") {
        throw new Error(`候选 ${input.candidateId} 不是待审状态(当前 ${candidate.state}),不可重复审`);
      }
      // ── 守卫 3:approved=清单适用项全勾(画外镜判定单一判定源);rejected=原因必填 ──
      const required = input.status === "approved" ? videoChecklistRequiredKeys(storyboard.lines) : [];
      if (input.status === "approved") {
        const missing = required.filter((key) => input.checklist?.[key] !== true);
        if (missing.length > 0) {
          throw new Error(`分镜 ${id} 清单适用项未全勾(${missing.join("、")}),禁止通过`);
        }
      }
      if (input.status === "rejected" && reasons.length === 0) {
        throw new Error(`分镜 ${id} 驳回时必须填写原因`);
      }

      if (input.status === "rejected") {
        // 驳回:仅写候选行(state rejected + humanReview 落档),在役零写
        const reviewedAt = Date.now();
        set((state) => ({
          videoCandidates: state.videoCandidates.map((item) =>
            item.id === candidate.id
              ? {
                  ...item,
                  state: "rejected",
                  meta: {
                    ...item.meta,
                    humanReview: { status: "rejected", reviewedAt, reasons, checklist: input.checklist },
                  },
                }
              : item,
          ),
        }));
        return;
      }

      // ── 守卫 4:内容对账(AC2)——登记指纹在位=机检完成的前置;现测 sha256
      // 与登记不符=文件已被换,拒绝提升;桥不可用=fail-closed 拒绝。 ──
      const registeredSha = typeof candidate.meta?.contentSha256 === "string" ? candidate.meta.contentSha256 : undefined;
      if (!registeredSha) {
        throw new Error(`候选 ${input.candidateId} 机检未完成(无登记内容指纹),拒绝提升——请先完成机检`);
      }
      const probeMedia = typeof window !== "undefined" ? window.studioRenderer?.probeMedia : undefined;
      if (!probeMedia) {
        throw new Error("视频内容核验需要桌面应用的媒体探测桥(当前环境不可用),拒绝提升");
      }
      // Latch scope changes: IDs alone cannot detect leaving and returning or rehydrating the same project.
      let scopeChanged = false;
      const invalidateScope = () => { scopeChanged = true; };
      const unsubscribe = [
        useProjectStore.subscribe((state, previous) => {
          if (state.activeProjectId !== previous.activeProjectId) invalidateScope();
        }),
        useStudioStore.subscribe((state, previous) => {
          if (state.activeChapterId !== previous.activeChapterId) invalidateScope();
        }),
        useStudioStore.persist.onHydrate(invalidateScope),
        useStudioStore.persist.onFinishHydration(invalidateScope),
      ];
      let evidence: Awaited<ReturnType<typeof probeMedia>> | undefined;
      try {
        evidence = await probeMedia(filePath).catch(() => undefined);
      } finally {
        unsubscribe.forEach((stop) => stop());
      }
      if (!evidence) {
        throw new Error(`候选 ${input.candidateId} 文件探测失败(文件可能已缺失),拒绝提升`);
      }
      if (evidence.sha256 !== registeredSha) {
        throw new Error(`候选 ${input.candidateId} 文件内容与登记时不一致(文件已被换),拒绝提升`);
      }

      const latest = get();
      const promotionShot = latest.storyboards.find((item) => item.id === id);
      if (scopeChanged || !promotionShot || promotionShot.episodeId !== storyboard.episodeId) {
        throw new Error(`分镜 ${id} 审核期间项目或章节已变化，或分镜已移除，请重新审片`);
      }
      const currentCandidate = latest.videoCandidates.find((item) => item.id === candidate.id);
      // Track rebuilds can copy a row to mark it stale without changing the reviewed video.
      if (!currentCandidate || currentCandidate.state !== "pending-review"
        || currentCandidate.filePath !== filePath || currentCandidate.provider !== candidate.provider
        || currentCandidate.trackId !== candidate.trackId || currentCandidate.createdAt !== candidate.createdAt
        || currentCandidate.outputVersion !== candidate.outputVersion || currentCandidate.meta !== candidate.meta) {
        throw new Error(`候选 ${candidate.id} 审核期间候选已变化，请重新审片`);
      }
      const currentRequired = videoChecklistRequiredKeys(promotionShot.lines);
      if (currentRequired.length !== required.length || currentRequired.some((key) => !required.includes(key))) {
        throw new Error(`分镜 ${id} 审核清单已变化，请重新审片`);
      }

      // ── 写入(单 action 三步):候选行直写 → videoReview 直写 → 在役五字段经
      // buildH3VideoPromotionUpdates 走通用 merge(与 1201 前直落完全同轨)──
      // 清单适用项未变时,仍用最新 lines/audioMix 分档,不覆盖用户显式混音。
      const reviewedAt = Date.now();
      const humanReview = { status: "approved" as const, reviewedAt, reasons: [], checklist: input.checklist };
      set((state) => ({
        videoCandidates: state.videoCandidates.map((item) =>
          item.id === candidate.id
            ? { ...item, state: "ready", meta: { ...item.meta, humanReview } }
            : item,
        ),
      }));
      const videoReview: StoryboardVideoReview = {
        status: "approved",
        reviewedAt,
        contentSha256: evidence.sha256,
        candidateId: candidate.id,
        videoPath: filePath,
        checklist: input.checklist,
        evidencePath: input.evidencePath?.trim() || undefined,
      };
      set((state) => ({
        storyboards: state.storyboards.map((item) =>
          item.id === id ? { ...item, videoReview } : item,
        ),
      }));
      // 提升时长:候选登记时长(入口探测 µs,机检接口无 durationUs 字段;
      // 守卫归一如直落)。policy 取登记快照(meta.policy)。
      get().updateStoryboard(
        id,
        buildH3VideoPromotionUpdates(promotionShot, {
          url: filePath,
          policy: typeof candidate.meta?.policy === "string" ? candidate.meta.policy : "ambient",
          h3DurationUs: typeof candidate.meta?.landingDurationUs === "number" ? candidate.meta.landingDurationUs : undefined,
        }),
      );
    },

    restoreStoryboardVideo: async (id: string, candidateId: string): Promise<void> => {
      // 守卫:分镜/候选在册 + 归属 + humanReview approved + state ready + 哈希核
      const storyboard = get().storyboards.find((item) => item.id === id);
      if (!storyboard) throw new Error(`分镜 ${id} 不存在`);
      const candidate = get().videoCandidates.find((item) => item.id === candidateId);
      if (!candidate) throw new Error(`候选 ${candidateId} 不存在`);
      if (candidate.provider !== "h3-comfyui" || candidate.meta?.storyboardId !== id) {
        throw new Error(`候选 ${candidateId} 不属于分镜 ${id}(或非 H3 候选)`);
      }
      const filePath = candidate.filePath;
      if (!filePath?.trim()) throw new Error(`候选 ${candidateId} 无文件引用,不可回退`);
      const humanReview = candidate.meta?.humanReview as
        | { status?: string; reviewedAt?: number; reasons?: string[]; checklist?: VideoHumanChecklist }
        | undefined;
      if (humanReview?.status !== "approved" || candidate.state !== "ready") {
        throw new Error(`候选 ${candidateId} 不是已通过人审的历史版,不可回退`);
      }
      const registeredSha = typeof candidate.meta?.contentSha256 === "string" ? candidate.meta.contentSha256 : undefined;
      if (!registeredSha) {
        throw new Error(`候选 ${candidateId} 无登记内容指纹,拒绝回退`);
      }
      const probeMedia = typeof window !== "undefined" ? window.studioRenderer?.probeMedia : undefined;
      if (!probeMedia) {
        throw new Error("视频内容核验需要桌面应用的媒体探测桥(当前环境不可用),拒绝回退");
      }
      const evidence = await probeMedia(filePath).catch(() => undefined);
      if (!evidence) {
        throw new Error(`候选 ${candidateId} 文件探测失败(文件可能已缺失),拒绝回退`);
      }
      if (evidence.sha256 !== registeredSha) {
        throw new Error(`候选 ${candidateId} 文件内容与登记时不一致(文件已被换),拒绝回退`);
      }

      // 写:在役五字段 + 以原 humanReview 重建 videoReview(checklist 沿用,
      // 不要求重新人审);不删新候选(版本史完整)。分档基准=await 后最新镜
      // (同 reviewStoryboardVideo 的竞态口径;取不到沿用入口快照兜底)。
      const checklist = humanReview.checklist;
      if (!checklist) throw new Error(`候选 ${candidateId} 的人审记录缺清单,拒绝回退`);
      const promotionShot = get().storyboards.find((item) => item.id === id) ?? storyboard;
      const videoReview: StoryboardVideoReview = {
        status: "approved",
        reviewedAt: Date.now(),
        contentSha256: evidence.sha256,
        candidateId: candidate.id,
        videoPath: filePath,
        checklist,
      };
      set((state) => ({
        storyboards: state.storyboards.map((item) =>
          item.id === id ? { ...item, videoReview } : item,
        ),
      }));
      get().updateStoryboard(
        id,
        buildH3VideoPromotionUpdates(promotionShot, {
          url: filePath,
          policy: typeof candidate.meta?.policy === "string" ? candidate.meta.policy : "ambient",
          h3DurationUs: typeof candidate.meta?.landingDurationUs === "number" ? candidate.meta.landingDurationUs : undefined,
        }),
      );
    },

    writeStoryboardVlmReview: (id: string, artifact: VlmReviewArtifactV1, evidencePath?: string): void => {
      const storyboard = get().storyboards.find((item) => item.id === id);
      if (!storyboard) return;
      const visualReview = createVlmVisualReview(storyboard, artifact, evidencePath);
      if (!visualReview) return;
      set((state) => ({
        storyboards: state.storyboards.map((item) => item.id === id ? { ...item, visualReview } : item),
      }));
    },

    bindStoryboardMedia: (
      id: string,
      mediaRef: StoryboardMediaRef,
      h3DurationUs?: number,
    ): void => {
      // B1(09-29):video 落账带真实时长(正整数微秒守卫,非法拒收);换片
      // 时长未知则清空旧值——旧片实测时长不得冒充新片。image/audio 不触碰
      // 该字段(仅 video 镜有意义,types 口径)。
      get().updateStoryboard(id, {
        mediaRef,
        ...(mediaRef.kind === "video" ? { h3DurationUs: normalizeH3DurationUs(h3DurationUs) } : {}),
      });
      // I1 镜像维护:绑新图(超分换轨等)时同步首帧,防 mediaRef 与 keyframes[0] 分叉
      const current = get().storyboards.find((item) => item.id === id);
      if (mediaRef.kind === "image" && current?.keyframes?.length) {
        const patched = current.keyframes.map((frame, index) =>
          index === 0 ? { ...frame, mediaRef } : frame,
        );
        set((state) => ({
          storyboards: state.storyboards.map((item) =>
            item.id === id ? { ...item, keyframes: patched } : item,
          ),
        }));
      }
      const storyboard = get().storyboards.find((item) => item.id === id);
      const taskId = get().startMediaTask({
        kind: mediaRef.kind === "audio" ? "ttsAudio" : "storyboardImage",
        targetId: id,
        episodeId: storyboard?.episodeId,
        provider: mediaRef.kind,
        inputFingerprint: storyboard
          ? storyboardSourceFingerprint(storyboard)
          : undefined,
      });
      get().finishMediaTask(taskId, {
        outputRef: mediaRef.path,
        outputRefs: [
          mediaRef.path,
          mediaRef.imageWorkflowId,
          mediaRef.imageWorkflowNodeId,
        ].filter((ref): ref is string => Boolean(ref)),
      });
    },

    setStoryboardKeyframes: (
      id: string,
      frames: StoryboardKeyframe[],
      reason: "backfill" | "generate" | "upscale" | "plan" | "edit",
    ): void => {
      const current = get().storyboards.find((item) => item.id === id);
      if (!current) return;
      const normalized = normalizeStoryboardKeyframes(frames);
      const shotDurationUs =
        (current.durationTarget ?? current.duration ?? 0) * 1_000_000 || undefined; // 秒→µs
      const issues = validateStoryboardKeyframes(normalized, {
        shotDurationUs,
        // 建槽与增量生成允许空槽(帧逐个补齐是合法中间态);回接/超分/编辑必须全有图
        allowEmptySlots: reason === "plan" || reason === "generate",
      });
      if (issues.length) {
        throw new Error(`关键帧序列非法(${reason}):${issues.join(";")}`);
      }
      // I1 首帧镜像:mediaRef 与 keyframes[0] 同源双写(空槽规划不覆盖现有 mediaRef)。
      // H3 视频时代修正(09-14 深审):mediaRef=video 时是「当前视觉资产=成片」,
      // 关键帧操作不得把它打回首帧图(视频只存 videoCandidates,打回=镜状态倒退)
      const firstImage = normalized.find((frame) => frame.mediaRef?.path);
      const updates: Partial<StoryboardItem> = { keyframes: normalized };
      if (firstImage && reason !== "plan" && current.mediaRef?.kind !== "video") {
        updates.mediaRef = firstImage.mediaRef;
        // 媒体落地即 ready(与生图回写 buildStoryboardImageWorkflowPatch 同语义;
        // 回接首跑实证缺口:帧全图而 state=idle 把整镜挡在编译门外)
        updates.state = "ready";
      }
      get().updateStoryboard(id, updates);
      const storyboard = get().storyboards.find((item) => item.id === id);
      if (storyboard) {
        const taskId = get().startMediaTask({
          kind: "storyboardImage",
          targetId: id,
          episodeId: storyboard.episodeId,
          provider: "keyframes",
          inputFingerprint: storyboardSourceFingerprint(storyboard),
        });
        get().finishMediaTask(taskId, {
          outputRefs: storyboard.keyframes
            ?.map((frame) => frame.mediaRef?.path)
            .filter((path): path is string => Boolean(path)),
        });
      }
    },
  };
}
