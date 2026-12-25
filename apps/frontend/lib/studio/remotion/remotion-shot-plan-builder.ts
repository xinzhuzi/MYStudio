import type {
  ContinuityAssetVersion,
  StoryboardItem,
  StoryboardMediaRef,
} from "@/types/studio";
import type {
  EditingRenderSettings,
  SubtitleAuthority,
} from "@/types/editing";
import type {
  ProjectMediaReference,
  RemotionShotDefinitionV2,
  RemotionShotHumanApprovalV1,
} from "@/types/remotion-workspace";
import { sha256CanonicalJson } from "./canonical-json";
import {
  audioBindingsEnteringComposition,
  compileRemotionShotPlan,
  storyboardUsesH3BakedAudio,
  type RemotionShotPlanV1,
  type ShotPlanIssue,
} from "./shot-plan";
import { resolveSubtitleAuthority } from "../video-workflow/subtitle-authority";
import { buildProjectFileUrl } from "@/lib/upscale/project-file-url";
import { computeProjectFileSha256, isValidSha256Hex } from "../image-content-hash";
import { assertStoryboardSpeech } from "../chapter-voiceover";

export interface BuildRemotionShotPlansInput {
  projectId: string;
  chapterId: string;
  chapterRevision: number;
  renderSettings: EditingRenderSettings;
  storyboards: StoryboardItem[];
  requireHumanApproval?: boolean;
  continuityPolicy?: "required" | "if-present" | "skip";
  assetVersions?: ContinuityAssetVersion[];
}

export type RemotionShotPlansResult =
  | { success: true; sourceSnapshotHash: string; plans: RemotionShotPlanV1[] }
  | {
      success: false;
      sourceSnapshotHash: string;
      plans: RemotionShotPlanV1[];
      blockedShotIds: string[];
      issues: ShotPlanIssue[];
    };

export async function buildRemotionShotPlans(
  input: BuildRemotionShotPlansInput,
): Promise<RemotionShotPlansResult> {
  const chapterStoryboards = input.storyboards
    .filter((storyboard) => storyboard.episodeId === input.chapterId)
    .slice()
    .sort((left, right) => left.index - right.index);
  for (const storyboard of chapterStoryboards) {
    assertStoryboardSpeech(storyboard.speechMode === "none" ? storyboard : { speechMode: storyboard.speechMode });
    if (storyboard.speechMode === "none") {
      const duration = storyboard.durationTarget ?? storyboard.duration;
      if (!Number.isFinite(duration) || duration <= 0) throw new Error("显式无有词声分镜必须有正有限时长");
    }
  }
  const storyboards = await recoverMissingMediaFingerprints(chapterStoryboards, input.projectId);
  const sourceSnapshotHash = await sha256CanonicalJson({
    schemaVersion: 1,
    projectId: input.projectId,
    chapterId: input.chapterId,
    shots: storyboards.map((storyboard) => ({
      id: storyboard.id,
      index: storyboard.index,
      revision: storyboard.outputVersion ?? 1,
      state: storyboard.state,
      stale: storyboard.stale ?? false,
      ...(storyboard.speechMode !== undefined ? { speechMode: storyboard.speechMode } : {}),
      ...(storyboard.mediaRef ? { media: storyboard.mediaRef } : {}),
      // C2:关键帧全量入章节内容哈希——换帧 2~4 必须产生新 revision
      ...(storyboard.keyframes?.length ? { keyframes: storyboard.keyframes } : {}),
      ...(storyboard.shotAudioBindings ? { shotAudioBindings: storyboard.shotAudioBindings } : {}),
      ...(storyboard.visualReview ? { visualReview: storyboard.visualReview } : {}),
      ...(storyboard.continuityState ? { continuity: storyboard.continuityState } : {}),
    })),
  });
  if (storyboards.length === 0) {
    return {
      success: false,
      sourceSnapshotHash,
      plans: [],
      blockedShotIds: [],
      issues: [{ code: "shot-plan.empty", path: "$.storyboards", message: "当前章节没有可编译的分镜" }],
    };
  }

  const plans: RemotionShotPlanV1[] = [];
  const issues: ShotPlanIssue[] = [];
  const subtitleAuthority = resolveSubtitleAuthority(storyboards.map((storyboard) => ({
    intervalId: storyboard.id,
    authority: (storyboard as StoryboardItem & { subtitleAuthority?: SubtitleAuthority }).subtitleAuthority,
    cues: storyboard.speechMode !== "none" && [storyboard.ttsSpokenText, storyboard.line, storyboard.lines].find((text) => Boolean(text?.trim()))
      ? [{ cueId: `${storyboard.id}:subtitle`, text: [storyboard.ttsSpokenText, storyboard.line, storyboard.lines].find((text) => Boolean(text?.trim()))!.trim(), startUs: 0, durationUs: 1 }]
      : [],
  })));
  if (subtitleAuthority.blocked) {
    for (const issue of subtitleAuthority.issues) {
      const match = /visualIntervals\[(\d+)\]/.exec(issue.path);
      const storyboard = match ? storyboards[Number(match[1])] : undefined;
      issues.push({ code: "shot-plan.subtitle-authority", path: storyboard ? `shots.${storyboard.id}.subtitleAuthority` : "$.subtitleAuthority", message: issue.message });
    }
  }
  for (const storyboard of storyboards) {
    const shot = buildShotDefinition(input.projectId, storyboard, issues, subtitleAuthority.intervals.find((interval) => interval.intervalId === storyboard.id)?.cues[0]?.owner);
    if (!shot) continue;
    const humanApproval = buildHumanApproval(
      input.projectId,
      input.chapterId,
      storyboard,
      shot,
    );
    const result = await compileRemotionShotPlan({
      projectId: input.projectId,
      chapterId: input.chapterId,
      chapterRevision: input.chapterRevision,
      sourceSnapshotHash,
      renderSettings: { ...input.renderSettings, subtitleMode: subtitleAuthority.subtitleMode },
      shot,
      storyboard,
      requireHumanApproval: input.requireHumanApproval,
      humanApproval,
      continuityPolicy: input.continuityPolicy,
      assetVersions: input.assetVersions,
    });
    if (!result.success) {
      issues.push(...result.issues.map((issue) => ({
        ...issue,
        path: `shots.${storyboard.id}.${issue.path}`,
      })));
      continue;
    }
    plans.push(result.value);
  }
  return issues.length > 0
    ? {
        success: false,
        sourceSnapshotHash,
        plans,
        blockedShotIds: blockedShotIdsFromIssues(issues, storyboards.map((storyboard) => storyboard.id)),
        issues,
      }
    : { success: true, sourceSnapshotHash, plans };
}

function blockedShotIdsFromIssues(issues: ShotPlanIssue[], shotIds: string[]): string[] {
  const knownShotIds = new Set(shotIds);
  const blocked = new Set<string>();
  for (const issue of issues) {
    const match = /^shots\.([^.]+)(?:\.|$)/.exec(issue.path);
    if (match?.[1] && knownShotIds.has(match[1])) blocked.add(match[1]);
  }
  return blocked.size > 0 ? shotIds.filter((shotId) => blocked.has(shotId)) : [...shotIds];
}

/**
 * 镜有效时长(微秒)单源(10-14 D-1 四审收尾):requested 镜长(durationTarget 优先,
 * 回退 duration,秒→微秒 Math.round)与音频兜底(全 binding 端点最大;voice 端点
 * 再 +400ms 尾)取最大,floor 1。决策层(buildShotDefinition 成片镜长)与选择层
 * (selectShotFxMotions 喂点,vsc 时长门输入)共用本函数,禁两处各写各的。
 * 单位全程微秒;@30fps 折算只发生在 vscRecipeTypicalDurationUs(vsc-recipes)单点。
 */
export function storyboardEffectiveDurationUs(
  storyboard: Pick<StoryboardItem, "durationTarget" | "duration" | "shotAudioBindings">,
): number {
  const requestedDurationUs = Math.round(
    (storyboard.durationTarget ?? storyboard.duration) * 1_000_000,
  );
  const audioBindings = storyboard.shotAudioBindings ?? [];
  const audioEndUs = audioBindings.reduce(
    (maximum, binding) => Math.max(maximum, binding.shotStartUs + binding.durationUs),
    0,
  );
  const voiceEndUs = audioBindings
    .filter((binding) => binding.role === "voice")
    .reduce(
      (maximum, binding) => Math.max(maximum, binding.shotStartUs + binding.durationUs),
      0,
    );
  return Math.max(
    1,
    requestedDurationUs,
    audioEndUs,
    voiceEndUs > 0 ? voiceEndUs + 400_000 : 0,
  );
}

/**
 * 镜成片时长(微秒):视频镜带有效 h3DurationUs 时=H3 实测片长与「进入合成的外挂音频端点」
 * 取最大——成片排轨(shot-plan.ts projectStoryboardShotCompositionProps)对视频镜的帧数
 * 由片长折算,不看分镜表秒数(用户 09-14 裁定「排轨按帧数真实时长」);外挂配音比片长长时
 * 排轨取两者较长者、台词不裁(1226),尾帧到音频端点即止、不加 400ms 尾,这里同式
 * (进入合成的 binding 两处共用 audioBindingsEnteringComposition)。其余镜同
 * storyboardEffectiveDurationUs。整章单集时长门(应用内 enqueueRemotionShots、
 * 命令行 assertCliDuration)按它求和,量到的才是成片真实长度——只按有效时长求和时,
 * 把分镜表秒数改小就能过门而成片不会变短(1224)。片长缺失或非法时回落有效时长,
 * 与排轨同一判据。
 */
export function storyboardFilmDurationUs(
  storyboard: Pick<StoryboardItem, "durationTarget" | "duration" | "shotAudioBindings" | "mediaRef" | "h3DurationUs" | "audioMix" | "speechMode">,
): number {
  const h3DurationUs = storyboard.h3DurationUs;
  if (storyboard.mediaRef?.kind === "video" && typeof h3DurationUs === "number" && Number.isInteger(h3DurationUs) && h3DurationUs > 0) {
    // storyboardUsesH3BakedAudio 只读 mediaRef.kind 与 audioMix(都在上面的 Pick 里);
    // 窄入参调用给不出完整 StoryboardItem,故断言。
    const audioEndUs = audioBindingsEnteringComposition({
      bakedAudio: storyboardUsesH3BakedAudio(storyboard as StoryboardItem),
      speechMode: storyboard.speechMode,
      audioBindings: storyboard.shotAudioBindings ?? [],
    }).reduce(
      (maximum, binding) => Math.max(maximum, binding.shotStartUs + binding.durationUs),
      0,
    );
    return Math.max(h3DurationUs, audioEndUs);
  }
  return storyboardEffectiveDurationUs(storyboard);
}

function buildShotDefinition(
  projectId: string,
  storyboard: StoryboardItem,
  issues: ShotPlanIssue[],
  // subtitleOwner 仅决定章级字幕权威(subtitleMode 派生),不再驱动镜级烧录
  // (见函数体内 1030 叠影修复注释);保留形参以免扩散调用面。
  subtitleOwner?: "remotion-text" | "hyperframes-overlay" | "source-media",
): RemotionShotDefinitionV2 | undefined {
  const visualSource = toProjectMediaReference(
    projectId,
    storyboard.mediaRef,
    storyboard.id,
    "storyboard",
    issues,
    "mediaRef",
  );
  if (!visualSource) return undefined;
  const audioBindings = structuredClone(storyboard.shotAudioBindings ?? []);   // 留原地:产物输出用,与判定无关
  // F3(1115 补完役):h3-baked 镜台词烧在 H3 片内音轨,Remotion 链不消费外挂
  // voice——发射期滤掉 shot-scoped voice binding(渲染端 :319 同形态全滤已有);
  // 残量非 voice binding 照旧原地保留,静图/tts-stack/mixed 发射零变。
  const emittedAudioBindings = storyboardUsesH3BakedAudio(storyboard)
    ? audioBindings.filter((binding) => binding.role !== "voice")
    : audioBindings;
  const durationUs = storyboardEffectiveDurationUs(storyboard);
  if (!Number.isSafeInteger(durationUs) || durationUs <= 0) {
    issues.push({ code: "shot-plan.duration", path: `shots.${storyboard.id}.duration`, message: "分镜时长必须是正数" });
    return undefined;
  }
  // 叠影修复(1030 终审 13 处):镜级字幕块不再烧入 shot MP4。
  // 契约(editing-audio-subtitles.md §Subtitle responsibility boundary):
  // clean-remotion=Remotion 章级合成拥有最终可见字幕层;shot MP4 是章合成的
  // 干净视觉源,再烧整镜块=「source 已含字幕+章层再渲 cue」的双层重复
  // (重复字幕防线要拦的形态)——gl:swap 转场窗内两镜烧录块共存、章层 cue 与
  // 烧录块同句双写,即终审 13 处叠影的根因。字幕唯一渲染层=章级 SubtitleTrack
  // (composition-shot.ts 已按镜视觉窗+swap 窗钳制 cue 窗)。
  void subtitleOwner;
  const approvedContinuityVersion = storyboard.continuityState?.styleContractVersion;
  // M2:关键帧展开(仅有图帧进入;空规划槽跳过)。帧引用校验失败=整镜 fail-closed。
  const keyframeRefs = (storyboard.keyframes ?? [])
    .filter((frame) => frame.mediaRef?.path)
    .map((frame, index) => ({
      frameId: frame.frameId,
      inUs: frame.inUs,
      source: toProjectMediaReference(
        projectId,
        frame.mediaRef,
        storyboard.id,
        "storyboard",
        issues,
        `keyframes[${index}].source`,
      ),
    }))
    .filter((entry): entry is { frameId: string; inUs: number; source: NonNullable<ReturnType<typeof toProjectMediaReference>> } => Boolean(entry.source));
  if (keyframeRefs.length > 1) {
    const first = keyframeRefs[0];
    if (first.inUs !== 0 || keyframeRefs.some((entry, index) => index > 0 && entry.inUs <= keyframeRefs[index - 1].inUs)) {
      issues.push({ code: "shot-plan.keyframes", path: `shots.${storyboard.id}.keyframes`, message: "关键帧 inUs 须首帧 0 且严格递增" });
      return undefined;
    }
    if (keyframeRefs[keyframeRefs.length - 1].inUs >= durationUs) {
      issues.push({ code: "shot-plan.keyframes", path: `shots.${storyboard.id}.keyframes`, message: "关键帧末帧 inUs 须小于镜时长" });
      return undefined;
    }
  }
  return {
    shotId: storyboard.id,
    storyboardId: storyboard.id,
    index: storyboard.index,
    revision: Math.max(1, storyboard.outputVersion ?? 1),
    sourceFingerprint: visualSource.contentSha256,
    durationUs,
    visualSource,
    ...(keyframeRefs.length > 1 ? { keyframes: keyframeRefs } : {}),
    audioBindings: emittedAudioBindings,
    motion: { kind: "static" },
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
    ...(approvedContinuityVersion ? { approvedContinuityVersion } : {}),
  };
}

/**
 * 单镜定义(同步、纯计算、不读盘):建清单与「把清单里落后的一镜对齐到分镜表当前版本」共用同一个函数
 * (1215 独立评审:对齐若只改修订号与时长,镜长缩短后会留下越界的关键帧——凡建清单会给的,对齐也只能
 * 从这里拿,禁两处各写各的)。建不出(时长非正、关键帧越界或乱序、图片引用无效)= shot 为 undefined,原因在 issues。
 */
export function buildRemotionShotDefinition(
  projectId: string,
  storyboard: StoryboardItem,
): { shot: RemotionShotDefinitionV2 | undefined; issues: ShotPlanIssue[] } {
  const issues: ShotPlanIssue[] = [];
  return { shot: buildShotDefinition(projectId, storyboard, issues), issues };
}

function toProjectMediaReference(
  projectId: string,
  media: StoryboardMediaRef | undefined,
  sourceId: string,
  sourceKind: ProjectMediaReference["provenance"]["sourceKind"],
  issues: ShotPlanIssue[],
  field: string,
): ProjectMediaReference | undefined {
  if (!media || !media.path.trim()) {
    issues.push({ code: "media.missing", path: `shots.${sourceId}.${field}`, message: `${field} 必须引用项目内媒体` });
    return undefined;
  }
  const contentSha256 = media.contentSha256 ?? "";
  if (!isValidSha256Hex(contentSha256)) {
    issues.push({ code: "media.fingerprint", path: `shots.${sourceId}.${field}.contentSha256`, message: `${field} 缺少有效 SHA-256 fingerprint` });
    return undefined;
  }
  const relativePath = parseProjectRelativePath(projectId, media.path);
  if (!relativePath) {
    issues.push({ code: "media.path", path: `shots.${sourceId}.${field}.path`, message: `${field} 必须是当前项目的 project-file 相对路径` });
    return undefined;
  }
  return {
    kind: "project-file",
    projectId,
    relativePath,
    contentSha256,
    provenance: {
      sourceKind,
      sourceId,
      sourceVersion: contentSha256,
    },
  };
}

function parseProjectRelativePath(projectId: string, value: string): string | undefined {
  if (value.startsWith("project-file://")) {
    const rest = value.slice("project-file://".length);
    const separator = rest.indexOf("/");
    if (separator <= 0) return undefined;
    const owner = decodePart(rest.slice(0, separator));
    if (owner !== projectId) return undefined;
    const relativePath = rest.slice(separator + 1).split("/").map(decodePart).join("/");
    return isSafeRelativePath(relativePath) ? relativePath : undefined;
  }
  return isSafeRelativePath(value) ? value : undefined;
}

export function buildHumanApproval(
  projectId: string,
  chapterId: string,
  storyboard: StoryboardItem,
  shot: RemotionShotDefinitionV2,
): RemotionShotHumanApprovalV1 | undefined {
  const review = storyboard.visualReview;
  if (review?.status !== "approved" || review.reviewer !== "human" || !review.evidencePaths[0]) return undefined;
  // C2 门禁收口:多帧镜的批准证据必须逐帧齐备且与当前帧序列精确一致,
  // 否则视为未批准(阻断编译)——防"批了首帧、换了后帧"沿用旧批准。
  const expectedFramePaths = (storyboard.keyframes ?? [])
    .map((frame) => frame.mediaRef?.path)
    .filter((path): path is string => Boolean(path));
  if (expectedFramePaths.length > 1) {
    const evidence = review.evidencePaths.map((path) => path.trim()).filter(Boolean);
    const mismatch =
      evidence.length !== expectedFramePaths.length
      || evidence.some((path, index) => path !== expectedFramePaths[index]);
    if (mismatch) return undefined;
  }
  return {
    schemaVersion: 1,
    projectId,
    chapterId,
    shotId: shot.shotId,
    shotRevision: shot.revision,
    inputFingerprint: review.inputFingerprint,
    reviewer: "human",
    approvedAt: review.reviewedAt ?? 0,
    evidencePath: review.evidencePaths[0],
    ...(expectedFramePaths.length > 1 ? { evidencePaths: expectedFramePaths } : {}),
  };
}

function decodePart(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

/**
 * 旁路写入（如超分替换分镜图）会把 mediaRef.contentSha256 留空。与 CLI
 * render-shot-slots 的 normalizeMediaRef 同语义：构建前按实际文件补算
 * 缺失的 SHA-256；文件读不到则保持原样，由 toProjectMediaReference
 * 报 media.fingerprint 兜底。
 *
 * 1202:关键帧图同样补算——镜出了视频后分镜图住在 keyframes[0]，应用要求每帧
 * 带哈希（validateShotAudio/`keyframes[i].source 缺少有效 SHA-256`），而离线
 * 落库的分镜行关键帧恒无哈希，此前只补 mediaRef，整章在应用内编译不过。
 * 只补图片类引用（关键帧里的视频引用不读盘哈希）。
 */
async function recoverMissingMediaFingerprints(
  storyboards: StoryboardItem[],
  projectId: string,
): Promise<StoryboardItem[]> {
  const bridge = typeof window === "undefined" ? undefined : window.projectFiles;
  if (!bridge?.readAsBase64) return storyboards;
  const recover = async <T extends { path: string; contentSha256?: string }>(ref: T): Promise<T> => {
    if (!ref.path.trim() || isValidSha256Hex(ref.contentSha256)) return ref;
    const relativePath = parseProjectRelativePath(projectId, ref.path);
    if (!relativePath) return ref;
    const contentSha256 = await computeProjectFileSha256(bridge, buildProjectFileUrl(projectId, relativePath));
    return contentSha256 ? { ...ref, contentSha256 } : ref;
  };
  return Promise.all(storyboards.map(async (storyboard) => {
    const media = storyboard.mediaRef;
    const mediaRef = media ? await recover(media) : media;
    let keyframes = storyboard.keyframes;
    if (keyframes?.length) {
      const frames = await Promise.all(keyframes.map(async (frame) => {
        const ref = frame.mediaRef?.kind === "image" ? await recover(frame.mediaRef) : frame.mediaRef;
        return ref === frame.mediaRef ? frame : { ...frame, mediaRef: ref };
      }));
      if (frames.some((frame, index) => frame !== keyframes?.[index])) keyframes = frames;
    }
    if (mediaRef === storyboard.mediaRef && keyframes === storyboard.keyframes) return storyboard;
    return { ...storyboard, mediaRef, keyframes };
  }));
}

function isSafeRelativePath(value: string): boolean {
  return value.length > 0
    && !value.startsWith("/")
    && !value.includes("\\")
    && !value.split("/").some((part) => part === "" || part === "." || part === "..");
}
