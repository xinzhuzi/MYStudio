import type { CharacterIdentityAnchors, CharacterNegativePrompt } from "./script";
import { ImageWorkflowAssetTargetType } from "./studio-production-types";
import type { NarrativeFidelityMetadata } from "@/lib/studio/daojie-narrative-fidelity";


export type CharacterReferenceViewType = "front" | "side" | "back" | "three-quarter";

/** Stable source identity shared by chapter-derived workflow artifacts. */
export interface StudioSourceIdentity {
  sourceId?: string;
  revision?: number;
  /**
   * G3(裁定⑤ 10-14):审核条目对被审剧本条目的版本指纹——审核发起时点捕获最新 scriptDraft
   * 条目的 id+updatedAt,经 runScriptStage 落库时附着在审核条目上;isReviewFresh 以此做版本
   * 比对(无指纹回落 createdAt 时间比较)。只增可选字段,零存储桶新增,保存签名不动。
   */
  reviewTarget?: StudioReviewTarget;
}

/** G3(裁定⑤):被审条目版本指纹(条目 id + 落库时 updatedAt),与 D2/D5 sourceScript 标识同形态。 */
export interface StudioReviewTarget {
  entryId: string;
  updatedAt: number;
}

// 1011 终清:B+ 收口前的旧段键(storySkeleton/adaptationStrategy 及其 Review)已从联合
// 移除;存量数据由持久层迁移(STUDIO_WORKFLOW_PERSIST_VERSION v11)滤除,不再有读取方。
export type AgentWorkKey =
  | "eventAnalysis"
  | "scriptDraft"
  | "productionPlan"
  | "directorPlan"
  | "deriveAssets"
  | "generateAssets"
  | "storyboardTable"
  | "storyboardPanel"
  | "storyboardImage"
  | "supervisionReport"
  | "scriptDraftReview"
  | "entityExtraction"
  | "episodeOutline"
  | "voiceAssign";

export interface NovelEventAnalysis extends StudioSourceIdentity {
  chapterLabel: string;
  characters: string[];
  coreEvent: string;
  mainlineRelation: string;
  informationDensity: string;
  estimatedDurationSec: number;
  emotionTags: string[];
  rawLine: string;
}

export interface NovelChapter {
  id: string;
  sourceId?: string;
  revision?: number;
  index: number;
  volume?: string;
  title: string;
  /** 章节正文。窗口化后非激活章为轻索引项（无 sourceText，切换章节时装载） */
  sourceText?: string;
  eventSummary?: string;
  eventState?: string;
  eventTaskState?: "idle" | "running" | "success" | "failed";
  eventAnalysis?: NovelEventAnalysis;
  eventRawOutput?: string;
  eventErrorReason?: string;
  /** 事件分析提取的人物名未在原著圣经人物表登记的确定性校验警告（不阻断 success）。 */
  eventNameWarnings?: string[];
  sourceName?: string;
  importedAt: number;
  updatedAt?: number;
}

export interface ProjectEventGraphRecord extends StudioSourceIdentity {
  id: string;
  projectId: string;
  episodeId: string;
  chapterIndex: number;
  chapterTitle: string;
  entities: string[];
  coreEvent: string;
  mainlineRelation: string;
  informationDensity: string;
  estimatedDurationSec: number;
  emotionTags: string[];
  timelineOrder: number;
  retrievalText: string;
  source: "novelEventAnalysis";
  createdAt: number;
  updatedAt: number;
}

export interface ProjectMemoryRecord {
  id: string;
  projectId: string;
  episodeId?: string;
  kind: "event" | "run" | "summary";
  title: string;
  content: string;
  entities: string[];
  timelineOrder?: number;
  sourceRef?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectMemoryQuery {
  projectId: string;
  episodeId?: string;
  chapterIndex?: number;
  entities?: string[];
  purpose?: "script" | "production" | string;
  includePriorEpisodes?: boolean;
  limit?: number;
}

export interface ProjectMemoryContext {
  records: ProjectMemoryRecord[];
  markdown: string;
}

export interface AgentWorkData extends StudioSourceIdentity {
  id: string;
  key: AgentWorkKey;
  episodeId?: string;
  data: string;
  createdAt: number;
  updatedAt: number;
  /**
   * 剧本稿保真元信息(任务 10-27-daojie-narrative-fidelity L2):严格道劫目标的新剧本稿由 agent-work
   * slice 在保存时盖上,记着它绑定的项目、章、原文与稿件,以及审核记录和逐项裁定。没有这个字段的
   * 历史稿与非目标稿按 legacy 处理,不补盖、不追溯封锁;结构以 daojie-narrative-fidelity 的解码器为准。
   */
  narrativeFidelity?: NarrativeFidelityMetadata;
}

export type StoryboardState = "idle" | "queued" | "rendering" | "ready" | "failed";
export type StudioRunStatus = "queued" | "running" | "success" | "failed" | "canceled" | "stale";

export interface StudioStaleEvidence {
  stale?: boolean;
  staleReason?: string;
  staleSince?: number;
  sourceRunId?: string;
  sourceFingerprint?: string;
  outputVersion?: number;
}

export interface StoryboardMediaRef {
  kind: "image" | "video" | "audio";
  path: string;
  contentSha256?: string;
  imageWorkflowId?: string;
  imageWorkflowNodeId?: string;
}

/**
 * 分镜关键帧：长镜(8~15s)一镜 2~4 帧中的一帧。
 * 不变式(校验收敛于 lib/studio/keyframes.ts 与 setStoryboardKeyframes):
 * I1 keyframes[0].mediaRef ≡ StoryboardItem.mediaRef(首帧镜像,双写同源);
 * I2 帧数 1..4,inUs 严格递增且首帧为 0;
 * I3 frameId 镜内唯一(约定 `${storyboardId}-kf-${n}`);
 * I4 帧媒体 path 走受管虚拟协议(禁 data:/blob:/绝对路径)。
 */
export interface StoryboardKeyframe {
  frameId: string;
  mediaRef: StoryboardMediaRef;
  /** 帧入点,相对本镜起点(微秒 µs,与 durationUs 同单位)。首帧恒 0;帧间严格递增;末帧须小于镜时长 */
  inUs: number;
  /** 来源:旧镜回接(携旧镜号,可沿旧审结论)/新生成;缺省视为生成 */
  origin?: { kind: "legacy-shot"; legacyIndex: number } | { kind: "generated" };
  /** 帧时刻描述(帧规划器规则生成,如"开场站位:…"/"收尾态:…");供生图提示词组装帧差异段 */
  momentDescription?: string;
}

export interface StoryboardSourceEvidence {
  source: string;
  /** Explicit production scene heading, distinct from a location asset or source paragraph. */
  scene?: { index: number; name: string };
  sourceProjectId?: string | number;
  sourceEpisodeId?: string | number;
  sourceStoryboardId?: string | number;
  sourcePath?: string;
  sourceTable?: string;
  promptHash?: string;
  note?: string;
}

export interface StoryboardOrderedReference {
  order: number;
  assetId: string;
  assetName?: string;
  assetKind?: ImageWorkflowAssetTargetType | "character" | "scene" | "prop";
  imageId?: string | number;
  imagePath?: string;
  referenceImagePaths?: string[];
  referenceImageSha256?: string[];
  referenceViewTypes?: CharacterReferenceViewType[];
  source?: string;
  missing?: boolean;
  versionId?: string;
  referenceRole?: "canonical" | "scene-viewpoint" | "secondary-scene" | "prop-state" | "previous-approved-frame" | "style-reference";
  identityAnchors?: CharacterIdentityAnchors;
  negativePrompt?: CharacterNegativePrompt;
  wardrobeVersion?: string;
  sceneViewpointId?: string;
  contentFingerprint?: string;
  approvalFingerprint?: string;
  approved?: boolean;
}

export interface ContinuityAssetApproval {
  status: "pending" | "approved" | "rejected";
  reviewer: "human" | "automated" | "vlm";
  reviewedAt?: number;
  reason?: string;
  evidencePaths: string[];
  contentFingerprint: string;
}

export type HumanContinuityAssetApprovalInput = Omit<
  ContinuityAssetApproval,
  "reviewer" | "contentFingerprint"
> & { reviewedAt?: number };

export interface ContinuityAssetVersion {
  assetId: string;
  versionId: string;
  assetKind: "character" | "scene" | "prop";
  label: string;
  referenceImagePaths: string[];
  referenceImageSha256?: string[];
  reviewEvidencePaths?: string[];
  reviewEvidenceSha256?: string[];
  reviewEvidenceVerifiedAt?: number;
  referenceViewTypes?: CharacterReferenceViewType[];
  identityAnchors?: CharacterIdentityAnchors;
  negativePrompt?: CharacterNegativePrompt;
  wardrobeVersion?: string;
  sceneViewpointId?: string;
  spatialLayout?: string;
  lightingDesign?: string;
  colorPalette?: string;
  validFromStoryboardIndex?: number;
  validToStoryboardIndex?: number;
  missingFields?: string[];
  structurallyComplete: boolean;
  contentFingerprint: string;
  approval?: ContinuityAssetApproval;
  approvalFingerprint?: string;
  approved: boolean;
  source: string;
}



export type { HumanVisualReviewInput, ShotContinuityCharacterState, ShotContinuityState, ShotFrameReferencePresence, StoryboardAssetBinding, StoryboardImageReview, StoryboardItem, StoryboardShotSemantics, StoryboardTtsJobStatus, StoryboardTtsJobV1, StoryboardVisibleCharacterSemantic, StoryboardVisiblePropSemantic, StudioMaterial, VisualReviewResult } from "./studio-storyboard-types";
export type { AgentSkillPreset, AssetImageWorkflowContext, DerivedAsset, EntityExtractionResult, EpisodeMergePlan, EpisodeOutline, ImageWorkflowAssetTargetType, ImageWorkflowDerivationSource, ImageWorkflowEdge, ImageWorkflowGeneratedNode, ImageWorkflowGenerationStatus, ImageWorkflowGroupNode, ImageWorkflowGraph, ImageWorkflowNode, ImageWorkflowNodePosition, ImageWorkflowNodeType, ImageWorkflowNsfwNode, ImageWorkflowOpenContext, ImageWorkflowPromptNode, ImageWorkflowReferenceNode, ImageWorkflowStickyNode, ImageWorkflowTarget, ImageWorkflowUnclothNode, ImageWorkflowTargetKind, ImageWorkflowViewport, ImageWorkflowComfyNodeStatus, ImageWorkflowComfyPortSnapshot, ImageWorkflowComfyWidgetSnapshot, ImageWorkflowComfyWorkflowNode, ImageWorkflowComfyWorkflowPortSnapshot, ImageWorkflowComfyWorkflowWidgetSnapshot, ImageWorkflowComfyGenericNode, ImageWorkflowRerouteNode, MediaGenerationTask, MediaGenerationTaskKind, MediaGenerationTaskStatus, ModelBinding, ModelCapabilities, ModelDefinition, ModelType, ProductionTrack, SceneSegmentRecord, ScriptPlan, SeriesBible, SkillContextPackage, StorySkeleton, StudioAgentRun, StudioManualKind, StudioManualPreset, StudioWorkflowConfig, TrackRenderInput, TrackRenderPlan, VendorConfig, VideoCandidate, VideoProvider } from "./studio-production-types";
