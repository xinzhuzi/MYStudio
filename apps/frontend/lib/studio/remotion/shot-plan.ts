import type {
  EditingRenderSettings,
} from "@/types/editing";
import type {
  ProjectMediaReference,
  RemotionChapterManifestV2,
  RemotionShotHumanApprovalV1,
  RemotionShotDefinitionV2,
} from "@/types/remotion-workspace";
import type {
  ContinuityAssetVersion,
  StoryboardItem,
} from "@/types/studio";
import type {
  CompositionAudioClipProps,
  CompositionPanZoom,
  CompositionTransform,
  CompositionTransitionProps,
  CinematicCameraPreset,
  CinematicConfig,
  StoryboardShotCompositionProps,
} from "@/electron/rendering/plugins/remotion/composition/composition-props";
import { buildProjectFileUrl } from "@/lib/upscale/project-file-url";
import {
  validateStoryboardShotCompositionProps,
} from "@/electron/rendering/plugins/remotion/composition/composition-props-validation";
import {
  clipDurationInFrames,
  usToFrames,
} from "@/electron/rendering/plugins/remotion/composition/timing";
import { sha256CanonicalJson } from "./canonical-json";
import { validateRemotionAudioBindingFingerprint } from "./remotion-audio-fingerprint";
import { validateRemotionChapterManifestV2 } from "./remotion-manifest-validation";
import {
  approvedVisualReviewIssues,
  storyboardContinuityStateIssues,
  visualReviewInputFingerprint,
} from "../visual-continuity";
import { CINEMATIC_CAMERA_PRESETS } from "../cinematic-preset";

export { CINEMATIC_CAMERA_PRESETS } from "../cinematic-preset";

/**
 * Renderer-neutral, persisted S3 input. It contains project-relative media
 * references only; capability URLs are created by the preview/render session.
 */
export interface RemotionShotPlanV1 {
  schemaVersion: 1;
  target: "shot";
  projectId: string;
  chapterId: string;
  chapterRevision: number;
  sourceSnapshotHash: string;
  renderSettings: EditingRenderSettings;
  visualKind: "image" | "video";
  /** 仅 video 镜有意义；缺省为 tts-stack。 */
  audioMix?: "h3-baked" | "tts-stack" | "mixed";
  /** 1201 R7：mixed 档且存盘 h3AudioPolicy=full（片内烧了张嘴台词）时为 true——
   *  混音投影据它保视频全音量 1.0（片内台词不被压到 H3_MIX_VOLUME）。 */
  dialogueBaked?: boolean;
  /** H3 ffprobe 实测时长，单位微秒。 */
  h3DurationUs?: number;
  shot: RemotionShotDefinitionV2;
  /** Persisted cinematic inputs; depthMapSrc is a render-session capability only. */
  cinematic?: RemotionShotCinematicV1;
  inputHash: string;
}

export interface RemotionShotCinematicV1 {
  preset: CinematicCameraPreset;
  parallaxStrength: number;
  dofAperture: number;
}

export interface CompileRemotionShotPlanInput {
  projectId: string;
  chapterId: string;
  chapterRevision: number;
  sourceSnapshotHash: string;
  renderSettings: EditingRenderSettings;
  shot: RemotionShotDefinitionV2;
  storyboard: StoryboardItem;
  /** The first project chapter uses this gate; later chapters can use AI gates. */
  requireHumanApproval?: boolean;
  /** Persisted first-chapter receipt bound to the current shot revision. */
  humanApproval?: RemotionShotHumanApprovalV1;
  continuityPolicy?: "required" | "if-present" | "skip";
  assetVersions?: ContinuityAssetVersion[];
}

export type ShotPlanIssue = {
  code: string;
  path: string;
  message: string;
};

export type ShotPlanResult<T> =
  | { success: true; value: T }
  | { success: false; issues: ShotPlanIssue[] };

export type ShotCapabilityResolver = (reference: ProjectMediaReference) => string;

/** mixed 档 H3 环境声电平，0.35 起步待实测调。 */
export const H3_MIX_VOLUME = 0.35;

export interface RemotionShotHumanApprovalExpectation {
  projectId: string;
  chapterId: string;
  shotId: string;
  shotRevision: number;
  inputFingerprint: string;
}

/** Validate the persisted approval receipt at the shot-plan boundary. */
export function validateRemotionShotHumanApproval(
  value: unknown,
  expected: RemotionShotHumanApprovalExpectation,
): ShotPlanResult<RemotionShotHumanApprovalV1> {
  const issues: ShotPlanIssue[] = [];
  if (!isRecord(value)) {
    return {
      success: false,
      issues: [{ code: "review.human_required", path: "$.humanApproval", message: "缺少首章人工批准 receipt" }],
    };
  }
  if (value.schemaVersion !== 1) issue(issues, "$.humanApproval.schemaVersion", "人工批准 receipt schemaVersion 必须为 1", "review.invalid");
  if (value.projectId !== expected.projectId) issue(issues, "$.humanApproval.projectId", "人工批准 receipt projectId 不匹配", "review.scope");
  if (value.chapterId !== expected.chapterId) issue(issues, "$.humanApproval.chapterId", "人工批准 receipt chapterId 不匹配", "review.scope");
  if (value.shotId !== expected.shotId) issue(issues, "$.humanApproval.shotId", "人工批准 receipt shotId 不匹配", "review.scope");
  if (value.shotRevision !== expected.shotRevision) issue(issues, "$.humanApproval.shotRevision", "人工批准 receipt shotRevision 不匹配", "review.scope");
  if (value.inputFingerprint !== expected.inputFingerprint) issue(issues, "$.humanApproval.inputFingerprint", "人工批准 receipt inputFingerprint 已过期", "review.stale");
  if (value.reviewer !== "human") issue(issues, "$.humanApproval.reviewer", "人工批准 receipt 必须来自 human", "review.human_required");
  if (typeof value.inputFingerprint !== "string" || !value.inputFingerprint.trim()) issue(issues, "$.humanApproval.inputFingerprint", "人工批准 receipt inputFingerprint 不能为空", "review.invalid");
  if (!isPositiveInteger(value.approvedAt)) issue(issues, "$.humanApproval.approvedAt", "人工批准 receipt approvedAt 必须为正整数", "review.invalid");
  if (typeof value.evidencePath !== "string" || !value.evidencePath.trim()) issue(issues, "$.humanApproval.evidencePath", "人工批准 receipt 必须绑定 evidencePath", "review.invalid");
  return issues.length > 0
    ? { success: false, issues }
    : { success: true, value: value as unknown as RemotionShotHumanApprovalV1 };
}

/** Compile one approved storyboard into a stable, renderer-neutral shot plan. */
export async function compileRemotionShotPlan(
  input: CompileRemotionShotPlanInput,
): Promise<ShotPlanResult<RemotionShotPlanV1>> {
  const issues: ShotPlanIssue[] = [];
  if (!isId(input.projectId)) issue(issues, "$.projectId", "项目 ID 无效");
  if (!isId(input.chapterId)) issue(issues, "$.chapterId", "章节 ID 无效");
  if (!isPositiveInteger(input.chapterRevision)) {
    issue(issues, "$.chapterRevision", "章节 revision 必须为正整数");
  }
  if (!isSha256(input.sourceSnapshotHash)) {
    issue(issues, "$.sourceSnapshotHash", "sourceSnapshotHash 必须是 SHA-256");
  }
  if (input.storyboard.episodeId !== input.chapterId) {
    issue(issues, "$.storyboard.episodeId", "分镜必须属于当前章节");
  }
  if (input.storyboard.id !== input.shot.storyboardId) {
    issue(issues, "$.shot.storyboardId", "shot 与 StoryboardItem 身份不一致");
  }
  if (input.storyboard.index !== input.shot.index) {
    issue(issues, "$.storyboard.index", "shot 与 StoryboardItem 顺序不一致");
  }
  if (input.storyboard.state !== "ready") {
    issue(issues, "$.storyboard.state", "分镜必须处于 ready 状态才能编译 Remotion shot plan");
  }

  const mediaRef = input.storyboard.mediaRef;
  const visualKind = mediaRef?.kind;
  if (visualKind !== "image" && visualKind !== "video") {
    issue(issues, "$.storyboard.mediaRef", "分镜必须有 image 或 video 视觉素材");
  } else if (!mediaRef || !mediaRef.path.trim()) {
    issue(issues, "$.storyboard.mediaRef.path", "视觉素材路径不能为空");
  }
  const cinematic = readCinematicConfig(
    (input.storyboard as StoryboardItem & { cinematic?: unknown }).cinematic,
    "$.storyboard.cinematic",
    issues,
  );
  if (cinematic && visualKind === "video") {
    issue(issues, "$.storyboard.cinematic", "cinematic 深度渲染仅支持 image 视觉素材", "cinematic.visual_kind");
  }
  if (input.storyboard.stale) {
    issue(issues, "$.storyboard.stale", input.storyboard.staleReason || "分镜连续性已过期");
  }
  if (!storyboardUsesH3BakedAudio(input.storyboard)
    && requiresDialogueAudio(input.storyboard) && !input.shot.audioBindings.some(
      (binding) => binding.renderScope === "shot" && binding.role === "voice",
    )) {
    issue(issues, "$.shot.audioBindings", "当前分镜包含台词，但没有 shot-scoped voice 音频");
  }
  const continuityPolicy = input.continuityPolicy ?? "required";
  if (continuityPolicy === "required" && !input.storyboard.continuityState) {
    issue(issues, "$.storyboard.continuityState", "缺少当前连续性状态");
  }
  if (continuityPolicy !== "skip" && input.storyboard.continuityState) {
    for (const continuityIssue of storyboardContinuityStateIssues(input.storyboard)) {
      issue(issues, "$.storyboard.continuityState", continuityIssue.message, continuityIssue.code);
    }
  }

  const review = input.storyboard.visualReview;
  if (review?.status === "rejected") {
    issue(issues, "$.storyboard.visualReview", review.reasons.join("；") || "视觉审核未通过", "review.rejected");
  }
  if (input.requireHumanApproval) {
    if (review?.status !== "approved" || review.reviewer !== "human") {
      issue(issues, "$.storyboard.visualReview", "首章进入 Remotion 队列前必须完成当前 revision 的人工批准", "review.human_required");
    } else {
      for (const reviewIssue of approvedVisualReviewIssues(input.storyboard, review, input.assetVersions ?? [])) {
        issue(issues, "$.storyboard.visualReview", reviewIssue.message, reviewIssue.code);
      }
    }
    const approval = validateRemotionShotHumanApproval(input.humanApproval, {
      projectId: input.projectId,
      chapterId: input.chapterId,
      shotId: input.shot.shotId,
      shotRevision: input.shot.revision,
      inputFingerprint: visualReviewInputFingerprint(input.storyboard),
    });
    if (!approval.success) {
      for (const approvalIssue of approval.issues) {
        issue(issues, approvalIssue.path, approvalIssue.message, approvalIssue.code);
      }
    }
  }

  const chapterValidation = validateRemotionChapterManifestV2(
    shotValidationManifest(input),
  );
  if (!chapterValidation.success) {
    for (const validationIssue of chapterValidation.issues) {
      issue(issues, validationIssue.path, validationIssue.message, validationIssue.code);
    }
  }
  for (let index = 0; index < input.shot.audioBindings.length; index += 1) {
    const fingerprint = await validateRemotionAudioBindingFingerprint(
      input.shot.audioBindings[index],
      `$.shot.audioBindings[${index}]`,
    );
    if (!fingerprint.success) {
      for (const fingerprintIssue of fingerprint.issues) {
        issue(issues, fingerprintIssue.path, fingerprintIssue.message, fingerprintIssue.code);
      }
    }
  }
  if (input.shot.visualSource.contentSha256 !== input.shot.sourceFingerprint) {
    issue(issues, "$.shot.sourceFingerprint", "visualSource contentSha256 必须与 shot sourceFingerprint 一致");
  }
  if (
    input.storyboard.mediaRef?.contentSha256
    && input.storyboard.mediaRef.contentSha256 !== input.shot.visualSource.contentSha256
  ) {
    issue(issues, "$.storyboard.mediaRef.contentSha256", "分镜素材 fingerprint 与 shot visualSource 不一致");
  }
  if (!input.storyboard.mediaRef?.contentSha256) {
    issue(issues, "$.storyboard.mediaRef.contentSha256", "当前分镜素材缺少内容 fingerprint");
  }
  // F3(1115):h3-baked 形态台词烧 H3 片内,外挂 voice 链(audioRef 镜像/ttsJob 指纹)
  // 整体豁免——残量字段无视,静图/tts-stack/mixed 语义零变。
  if (!storyboardUsesH3BakedAudio(input.storyboard)) {
    validateStoryboardAudioReference(input.storyboard, input.shot, input.projectId, issues);
    validateStoryboardTtsBinding(input.storyboard, input.shot, input.projectId, input.chapterId, issues);
  }
  if (issues.length > 0 || visualKind === undefined || visualKind === "audio") {
    return { success: false, issues };
  }
  const storyboardH3DurationUs = input.storyboard.h3DurationUs;
  const h3DurationUs = visualKind === "video"
    && typeof storyboardH3DurationUs === "number"
    && Number.isInteger(storyboardH3DurationUs)
    && storyboardH3DurationUs > 0
    ? storyboardH3DurationUs
    : undefined;
  const audioMix = visualKind === "video" ? input.storyboard.audioMix ?? "tts-stack" : undefined;
  // 1201 R7：张嘴+旁白同镜——mixed 档且存盘政策 full（片内烧了张嘴台词）时进计划，
  // 混音投影保视频全音量；仅 video+full 写键，其余形态不写（存量计划哈希零扰动）。
  const dialogueBaked = visualKind === "video" && input.storyboard.h3AudioPolicy === "full";

  const planWithoutHash = {
    schemaVersion: 1 as const,
    target: "shot" as const,
    projectId: input.projectId,
    chapterId: input.chapterId,
    chapterRevision: input.chapterRevision,
    sourceSnapshotHash: input.sourceSnapshotHash,
    renderSettings: input.renderSettings,
    visualKind,
    ...(audioMix ? { audioMix } : {}),
    ...(dialogueBaked ? { dialogueBaked: true as const } : {}),
    ...(h3DurationUs !== undefined ? { h3DurationUs } : {}),
    shot: input.shot,
    ...(cinematic ? { cinematic } : {}),
  };
  const hashInput = {
    schemaVersion: 1 as const,
    target: "shot" as const,
    projectId: input.projectId,
    chapterId: input.chapterId,
    renderSettings: input.renderSettings,
    visualKind,
    ...(audioMix ? { audioMix } : {}),
    ...(dialogueBaked ? { dialogueBaked: true as const } : {}),
    ...(h3DurationUs !== undefined ? { h3DurationUs } : {}),
    shot: input.shot,
    ...(cinematic ? { cinematic } : {}),
  };
  return {
    success: true,
    value: {
      ...planWithoutHash,
      inputHash: await sha256CanonicalJson(hashInput),
    },
  };
}

/** Project a validated shot plan into capability-only Remotion props. */
export function projectStoryboardShotCompositionProps(
  plan: RemotionShotPlanV1,
  resolveCapabilityUrl: ShotCapabilityResolver,
  depthMapSrc?: string,
): ShotPlanResult<StoryboardShotCompositionProps> {
  const issues: ShotPlanIssue[] = [];
  const fps = plan.renderSettings.fps;
  const durationInFrames = plan.visualKind === "video" && plan.h3DurationUs !== undefined
    ? Math.max(1, Math.ceil((plan.h3DurationUs / 1_000_000) * fps))
    : clipDurationInFrames(plan.shot.durationUs, fps);
  const audioMix = plan.visualKind === "video" ? plan.audioMix ?? "tts-stack" : "tts-stack";
  const visualUrl = resolveUrl(plan.shot.visualSource, resolveCapabilityUrl, "$.shot.visualSource", issues);
  const cinematic = plan.cinematic && depthMapSrc
    ? buildCinematicCompositionConfig(plan.cinematic, depthMapSrc, issues)
    : undefined;
  const audioClips: Array<CompositionAudioClipProps & { renderScope: "shot" }> = plan.shot.audioBindings
    .filter(() => !(plan.visualKind === "video" && audioMix === "h3-baked"))
    .map((binding, index) => ({
      clipId: binding.bindingId,
      kind: binding.role,
      src: resolveUrl(binding.source, resolveCapabilityUrl, `$.shot.audioBindings[${index}].source`, issues),
      from: usToFrames(binding.shotStartUs, fps),
      durationInFrames: clipDurationInFrames(binding.durationUs, fps),
      volume: binding.volume,
      renderScope: "shot" as const,
      trimStartFrames: usToFrames(binding.sourceStartUs, fps),
      fade: {
        fadeInFrames: usToFrames(binding.fadeInUs, fps),
        fadeOutFrames: usToFrames(binding.fadeOutUs, fps),
      },
      envelope: binding.envelope.map((point) => ({
        frame: usToFrames(point.timeUs, fps),
        gain: point.gain,
      })),
    }));
  let keyframeTransitions: CompositionTransitionProps[] = [];
  const props: StoryboardShotCompositionProps = {
    target: "shot",
    projectId: plan.projectId,
    chapterId: plan.chapterId,
    shotId: plan.shot.shotId,
    shotRevision: plan.shot.revision,
    width: plan.renderSettings.width,
    height: plan.renderSettings.height,
    fps,
    durationInFrames,
    visualClips: plan.visualKind !== "video" && plan.shot.keyframes?.length
      ? (() => {
          const timeline = projectKeyframeTimeline(
            fps,
            durationInFrames,
            plan.shot.keyframes!.map((frame, index) => ({
              ...frame,
              src: resolveUrl(frame.source, resolveCapabilityUrl, `$.shot.keyframes[${index}].source`, issues),
            })),
            issues,
          );
          keyframeTransitions = timeline.transitions;
          return timeline.clips.map((clip) => ({
            ...clip,
            kind: plan.visualKind,
            transform: plan.shot.transform as CompositionTransform,
            panZoom: motionToPanZoom(plan.shot.motion),
            ...(cinematic && clip.clipId === plan.shot.keyframes?.[0]?.frameId ? { cinematic } : {}),
            muted: true,
          }));
        })()
      : [{
          clipId: plan.shot.shotId,
          kind: plan.visualKind,
          src: visualUrl,
          from: 0,
          durationInFrames,
          transform: plan.shot.transform as CompositionTransform,
          ...(plan.visualKind === "image" ? { panZoom: motionToPanZoom(plan.shot.motion) } : {}),
          ...(cinematic ? { cinematic } : {}),
          ...(plan.visualKind === "video"
            ? {
                muted: audioMix === "tts-stack",
                // 1201 R7：mixed 档里 dialogueBaked（片内烧了张嘴台词）保全音量，
                // 其余 mixed 维持环境声电平；h3-baked/tts-stack 规则不变。
                volume: audioMix === "mixed" ? (plan.dialogueBaked ? 1 : H3_MIX_VOLUME) : 1,
              }
            : { muted: true }),
        }],
    transitions: keyframeTransitions,
    audioClips,
    subtitles: plan.shot.subtitleText?.trim()
      ? [{ cueId: `${plan.shot.shotId}:subtitle`, text: plan.shot.subtitleText.trim(), from: 0, durationInFrames }]
      : [],
  };
  const validation = validateStoryboardShotCompositionProps(props);
  if (!validation.success) {
    for (const validationIssue of validation.issues) issue(issues, validationIssue.path, validationIssue.message, "composition.invalid");
  }
  return issues.length > 0
    ? { success: false, issues }
    : { success: true, value: props };
}

/** Validate a persisted plan and recompute its canonical hash before use. */
export async function validateRemotionShotPlan(
  value: unknown,
): Promise<ShotPlanResult<RemotionShotPlanV1>> {
  const issues: ShotPlanIssue[] = [];
  if (!isRecord(value)) return { success: false, issues: [{ code: "shot-plan.invalid", path: "$", message: "shot plan 必须是对象" }] };
  if (value.schemaVersion !== 1) issue(issues, "$.schemaVersion", "shot plan schemaVersion 必须为 1");
  if (value.target !== "shot") issue(issues, "$.target", "shot plan target 必须为 shot");
  if (!isId(value.projectId)) issue(issues, "$.projectId", "项目 ID 无效");
  if (!isId(value.chapterId)) issue(issues, "$.chapterId", "章节 ID 无效");
  if (!isPositiveInteger(value.chapterRevision)) issue(issues, "$.chapterRevision", "章节 revision 必须为正整数");
  if (!isSha256(value.sourceSnapshotHash)) issue(issues, "$.sourceSnapshotHash", "sourceSnapshotHash 必须是 SHA-256");
  if (value.visualKind !== "image" && value.visualKind !== "video") issue(issues, "$.visualKind", "visualKind 无效");
  if (value.audioMix !== undefined && value.audioMix !== "h3-baked" && value.audioMix !== "tts-stack" && value.audioMix !== "mixed") {
    issue(issues, "$.audioMix", "audioMix 无效");
  }
  if (value.dialogueBaked !== undefined && typeof value.dialogueBaked !== "boolean") {
    issue(issues, "$.dialogueBaked", "dialogueBaked 必须是布尔或缺失");
  }
  if (value.h3DurationUs !== undefined && (typeof value.h3DurationUs !== "number" || !Number.isInteger(value.h3DurationUs) || value.h3DurationUs <= 0)) {
    issue(issues, "$.h3DurationUs", "h3DurationUs 必须是正整数微秒数");
  }
  if (Object.prototype.hasOwnProperty.call(value, "sharedAudioTracks")) {
    issue(issues, "$.sharedAudioTracks", "StoryboardShot plan 禁止携带 chapter shared audio");
  }
  if (!isSha256(value.inputHash)) issue(issues, "$.inputHash", "inputHash 必须是 SHA-256");
  const cinematic = readCinematicConfig(value.cinematic, "$.cinematic", issues);
  if (cinematic && value.visualKind === "video") {
    issue(issues, "$.cinematic", "cinematic 深度渲染仅支持 image 视觉素材", "cinematic.visual_kind");
  }
  if (issues.length > 0) return { success: false, issues };
  if (!isRecord(value.shot)) {
    issue(issues, "$.shot", "shot plan 必须包含结构化 shot 对象");
    return { success: false, issues };
  }
  const plan = value as unknown as RemotionShotPlanV1;
  const chapterValidation = validateRemotionChapterManifestV2({
    schemaVersion: 2,
    manifestFingerprint: "0".repeat(64),
    projectId: plan.projectId,
    chapterId: plan.chapterId,
    revision: plan.chapterRevision,
    sourceSnapshotHash: plan.sourceSnapshotHash,
    requiredShotIds: [plan.shot.shotId],
    sharedAudioBindings: [],
    shots: [plan.shot],
    renderSettings: plan.renderSettings,
    createdAt: 1,
    updatedAt: 1,
  });
  if (!chapterValidation.success) {
    for (const validationIssue of chapterValidation.issues) issue(issues, validationIssue.path, validationIssue.message, validationIssue.code);
    return { success: false, issues };
  }
  for (let index = 0; index < plan.shot.audioBindings.length; index += 1) {
    const fingerprint = await validateRemotionAudioBindingFingerprint(
      plan.shot.audioBindings[index],
      `$.shot.audioBindings[${index}]`,
    );
    if (!fingerprint.success) {
      for (const fingerprintIssue of fingerprint.issues) {
        issue(issues, fingerprintIssue.path, fingerprintIssue.message, fingerprintIssue.code);
      }
    }
  }
  const expectedHash = await sha256CanonicalJson({
    schemaVersion: 1 as const,
    target: "shot" as const,
    projectId: plan.projectId,
    chapterId: plan.chapterId,
    renderSettings: plan.renderSettings,
    visualKind: plan.visualKind,
    ...(plan.audioMix ? { audioMix: plan.audioMix } : {}),
    ...(plan.dialogueBaked ? { dialogueBaked: plan.dialogueBaked } : {}),
    ...(plan.h3DurationUs !== undefined ? { h3DurationUs: plan.h3DurationUs } : {}),
    shot: plan.shot,
    ...(plan.cinematic ? { cinematic: plan.cinematic } : {}),
  });
  if (expectedHash !== plan.inputHash) {
    issue(issues, "$.inputHash", "inputHash 与当前 shot plan 内容不一致");
  }
  return issues.length > 0 ? { success: false, issues } : { success: true, value: plan };
}

/** M2:关键帧序列 → 镜内逐帧 clip + 帧间水墨叠化。
 * 布局契约(composition-props-validation 转场时序规则):入帧 clip 提前
 * overlap 帧进场,出口 clip 跑到入帧完整边界——即 dur_k = boundary_{k+1} − entry_k,
 * 恰好满足 to.from == from.from + from.duration − overlap。 */
function projectKeyframeTimeline(
  fps: number,
  durationInFrames: number,
  frames: Array<{ frameId: string; inUs: number; src?: string }>,
  issues: ShotPlanIssue[],
): {
  clips: Array<{ clipId: string; src: string; from: number; durationInFrames: number }>;
  transitions: CompositionTransitionProps[];
} {
  const resolved = frames.map((frame, index) => ({
    frameId: frame.frameId,
    boundary: index === 0 ? 0 : usToFrames(frame.inUs, fps),
    src: frame.src,
  }));
  resolved.forEach((frame, index) => {
    if (!frame.src) {
      issue(issues, `$.shot.keyframes[${index}].source`, "关键帧媒体 URL 解析失败", "media.resolve");
    }
  });
  const usable = resolved.filter((frame) => frame.src);
  if (usable.length < 1) return { clips: [], transitions: [] };
  // 帧间重叠窗:水墨叠化 600ms,钳制 ≤ 原始间隔一半
  const overlapFor = (index: number) => {
    const gap = usable[index].boundary - usable[index - 1].boundary;
    return Math.max(1, Math.min(usToFrames(600_000, fps), Math.floor(gap / 2)));
  };
  const entries = usable.map((frame, index) =>
    index === 0 ? 0 : Math.max(1, frame.boundary - overlapFor(index)),
  );
  const clips = usable.map((frame, index) => ({
    clipId: frame.frameId,
    src: frame.src as string,
    from: entries[index],
    durationInFrames: Math.max(
      1,
      (index + 1 < usable.length ? usable[index + 1].boundary : durationInFrames) - entries[index],
    ),
  }));
  const transitions: CompositionTransitionProps[] = [];
  for (let index = 1; index < usable.length; index += 1) {
    transitions.push({
      fromClipId: usable[index - 1].frameId,
      toClipId: usable[index].frameId,
      effectId: "ink-bleed",
      overlapFrames: usable[index].boundary - entries[index],
    });
  }
  return { clips, transitions };
}

function resolveUrl(
  reference: ProjectMediaReference,
  resolver: ShotCapabilityResolver,
  path: string,
  issues: ShotPlanIssue[],
): string {
  try {
    const url = resolver(reference);
    if (typeof url !== "string" || url.trim().length === 0) throw new Error("resolver 返回空 URL");
    return url;
  } catch (error) {
    issue(issues, path, error instanceof Error ? error.message : String(error), "media.resolve");
    return "http://127.0.0.1:1/" + "0".repeat(64) + "/invalid";
  }
}

function motionToPanZoom(motion: RemotionShotDefinitionV2["motion"]): CompositionPanZoom | undefined {
  if (motion.kind !== "pan-zoom") return undefined;
  return {
    fromScale: motion.fromScale ?? 1,
    toScale: motion.toScale ?? motion.fromScale ?? 1.06,
    originX: motion.originX ?? 0.5,
    originY: motion.originY ?? 0.5,
  };
}

function issue(issues: ShotPlanIssue[], path: string, message: string, code = "shot-plan.invalid"): void {
  issues.push({ code, path, message });
}

function readCinematicConfig(
  value: unknown,
  path: string,
  issues: ShotPlanIssue[],
): RemotionShotCinematicV1 | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    issue(issues, path, "cinematic 必须是对象", "cinematic.invalid");
    return undefined;
  }
  const preset = value.preset;
  const parallaxStrength = value.parallaxStrength;
  const dofAperture = value.dofAperture;
  let valid = true;
  if (!isCinematicCameraPreset(preset)) {
    issue(issues, `${path}.preset`, "cinematic preset 不在支持清单内", "cinematic.preset");
    valid = false;
  }
  if (!isFiniteNumber(parallaxStrength) || parallaxStrength < 0 || parallaxStrength > 1) {
    issue(issues, `${path}.parallaxStrength`, "cinematic.parallaxStrength 必须是 0 到 1 之间的有限数字", "cinematic.parallax_strength");
    valid = false;
  }
  if (!isFiniteNumber(dofAperture) || dofAperture < 0) {
    issue(issues, `${path}.dofAperture`, "cinematic.dofAperture 必须是非负有限数字", "cinematic.dof_aperture");
    valid = false;
  }
  if (!valid) return undefined;
  return {
    preset: preset as CinematicCameraPreset,
    parallaxStrength: parallaxStrength as number,
    dofAperture: dofAperture as number,
  };
}

function buildCinematicCompositionConfig(
  cinematic: RemotionShotCinematicV1,
  depthMapSrc: string,
  issues: ShotPlanIssue[],
): CinematicConfig {
  if (!isCapabilityUrl(depthMapSrc)) {
    issue(issues, "$.shot.cinematic.depthMapSrc", "cinematic 深度图必须是 127.0.0.1 的 HTTP capability URL", "cinematic.depth_map");
  }
  const cameraDistance = 5;
  return {
    preset: cinematic.preset,
    depthMapSrc,
    cameraDistance,
    cameraHeight: 0,
    dofFocusDistance: cameraDistance,
    dofAperture: cinematic.dofAperture,
    motionBlurSamples: 0,
    parallaxStrength: cinematic.parallaxStrength,
    bloomIntensity: 0,
    vignetteDarkness: 0.2,
    chromaticAberration: 0,
  };
}

function isCinematicCameraPreset(value: unknown): value is CinematicCameraPreset {
  return typeof value === "string"
    && (CINEMATIC_CAMERA_PRESETS as readonly string[]).includes(value);
}

function isCapabilityUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.trim().length === 0) return false;
  try {
    const url = new URL(value);
    const parts = url.pathname.split("/").filter(Boolean);
    return url.protocol === "http:"
      && url.hostname === "127.0.0.1"
      && Boolean(url.port)
      && !url.username
      && !url.password
      && parts.length === 2
      && /^[a-f0-9]{64}$/.test(parts[0] ?? "")
      && Boolean(parts[1])
      && !url.search
      && !url.hash;
  } catch {
    return false;
  }
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value !== "." && value !== ".." && !/[\\/\0]/.test(value);
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function requiresDialogueAudio(storyboard: StoryboardItem): boolean {
  return [storyboard.ttsSpokenText, storyboard.line, storyboard.lines]
    .some((value) => {
      const text = value?.trim();
      return Boolean(text && !/^(无|无台词|无对白)$/i.test(text));
    });
}

/**
 * F3(1115 补完役):H3 烧录形态——video 镜且 audioMix===「h3-baked」(缺省 tts-stack)。
 * 该形态台词烧在引擎 H3 片内音轨(章合成直通,composition-chapter-video muted:false),
 * Remotion 链不消费外挂 shot-scoped voice:编译三门(台词须有 voice / audioRef 镜像
 * 校验 / ttsJob 指纹校验)与 builder 发射共用本谓词豁免,防口径漂移。残量
 * audioRef/ttsJob/voice binding 由本谓词无视——不由 store 写清除(分镜真源硬边界:
 * 仅 S08/S11 两行合规化获准,余存量一字不动)。
 */
export function storyboardUsesH3BakedAudio(storyboard: StoryboardItem): boolean {
  return storyboard.mediaRef?.kind === "video" && (storyboard.audioMix ?? "tts-stack") === "h3-baked";
}

function shotValidationManifest(
  input: Pick<
    CompileRemotionShotPlanInput,
    "projectId" | "chapterId" | "chapterRevision" | "sourceSnapshotHash" | "renderSettings" | "shot"
  >,
): RemotionChapterManifestV2 {
  return {
    schemaVersion: 2,
    manifestFingerprint: "0".repeat(64),
    projectId: input.projectId,
    chapterId: input.chapterId,
    revision: input.chapterRevision,
    sourceSnapshotHash: input.sourceSnapshotHash,
    requiredShotIds: [input.shot.shotId],
    sharedAudioBindings: [],
    shots: [input.shot],
    renderSettings: input.renderSettings,
    createdAt: 1,
    updatedAt: 1,
  };
}

function validateStoryboardAudioReference(
  storyboard: StoryboardItem,
  shot: RemotionShotDefinitionV2,
  projectId: string,
  issues: ShotPlanIssue[],
): void {
  const audioRef = storyboard.audioRef;
  const voices = shot.audioBindings.filter((binding) => binding.role === "voice");
  if (!audioRef) {
    if (voices.length > 0) {
      issue(issues, "$.storyboard.audioRef", "canonical voice binding 必须有一致的 audioRef 兼容镜像");
    }
    return;
  }
  if (audioRef.kind !== "audio" || !audioRef.path.trim()) {
    issue(issues, "$.storyboard.audioRef", "audioRef 必须是非空音频引用");
    return;
  }
  if (!audioRef.contentSha256) {
    issue(issues, "$.storyboard.audioRef.contentSha256", "当前口播素材缺少内容 fingerprint");
    return;
  }
  const voice = voices[0];
  if (!voice || voice.source.contentSha256 !== audioRef.contentSha256) {
    issue(issues, "$.storyboard.audioRef.contentSha256", "当前口播素材 fingerprint 与 shot voice binding 不一致");
    return;
  }
  const expectedPath = buildProjectFileUrl(projectId, voice.source.relativePath);
  if (audioRef.path !== expectedPath) {
    issue(issues, "$.storyboard.audioRef.path", "audioRef 必须精确镜像 canonical voice binding source");
  }
}

function validateStoryboardTtsBinding(
  storyboard: StoryboardItem,
  shot: RemotionShotDefinitionV2,
  projectId: string,
  chapterId: string,
  issues: ShotPlanIssue[],
): void {
  const voices = shot.audioBindings.filter((binding) => binding.role === "voice");
  if (voices.length > 1) {
    issue(issues, "$.shot.audioBindings", "每个 StoryboardShot 最多只能有一个 canonical voice binding");
    return;
  }
  const voice = voices[0];
  if (!voice) return;
  const job = storyboard.ttsJob;
  if (!job || job.status !== "completed"
    || job.projectId !== projectId
    || job.chapterId !== chapterId
    || job.shotId !== shot.shotId
    || job.shotRevision !== shot.revision
    || job.inputFingerprint !== voice.ttsInputFingerprint) {
    issue(
      issues,
      "$.storyboard.ttsJob",
      "completed TTS job 必须与当前 project/chapter/shot revision 和 voice fingerprint 一致",
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
