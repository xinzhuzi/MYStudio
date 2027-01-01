import { assertStoryboardSpeech, type VoiceoverCharacterIdentity } from "./chapter-voiceover";
import { startTtsRuntime } from "@/lib/tts/client";
import type {
  ContinuityAssetVersion,
  StoryboardItem,
  StoryboardTtsJobV1,
} from "@/types/studio";
import type { TtsEmotionCapability, TtsSpeakerId, VoiceProfile } from "@/types/tts";
import type {
  RemotionRenderJobV1,
  RemotionShotAudioBindingV2,
} from "@/types/remotion-workspace";
import { assertVisualContinuityApproved } from "./visual-continuity";
import { assertStoryboardImagesHumanReviewed } from "./storyboard-image-review-gate";
import { assertStoryboardVideosHumanReviewed } from "./storyboard-video-review-gate";
import { externalNarratorSpokenText } from "@/lib/comfyui/h3/h3-shot-prompt";

/** 10-11 音频分工判据:H3 烧录音频在位(mediaRef video=H3 回写直落片,
 * 与 storyboard-adapter selectVisualSource 的 mediaRef-video 分支同源)。
 * 拆行/跳过语义只对 H3 镜合法——静图产线镜的外挂 TTS 是唯一音频来源。 */
function hasH3BakedAudio(storyboard: StoryboardItem): boolean {
  return storyboard.mediaRef?.kind === "video";
}

/** 10-11 R3b(派生不存储):本镜外挂合成文本。H3 镜=旁白行派生(角色台词
 * 烧在镜内);静图产线镜=全文照旧(R4 静图产线全链现状不动)。 */
function externalNarratorText(storyboard: StoryboardItem): string {
  const fullSpokenText = storyboard.ttsSpokenText ?? "";
  if (!hasH3BakedAudio(storyboard)) return fullSpokenText.trim();
  return externalNarratorSpokenText(storyboard.lines, fullSpokenText).trim();
}

export type ChapterAutoVideoStage =
  | "idle"
  | "planning"
  | "voiceover"
  | "binding"
  | "tts"
  | "media"
  | "render"
  | "editing"
  | "rendering"
  | "probing"
  | "queued"
  | "awaiting-review"
  | "blocked"
  | "completed"
  | "failed";

export interface ChapterAutoVideoStatus {
  stage: ChapterAutoVideoStage;
  detail: string;
  finalPath?: string;
  error?: string;
}

export interface ChapterAutoVideoDependencies {
  ensurePlanning: () => Promise<void>;
  loadStoryboards: () => StoryboardItem[];
  loadVoiceoverCharacters?: () => VoiceoverCharacterIdentity[];
  loadContinuityAssetVersions: () => ContinuityAssetVersion[];
  ensureFixedVoiceProfiles: (
    storyboards: StoryboardItem[],
  ) => Promise<Partial<Record<TtsSpeakerId, VoiceProfile>>>;
  resolveMediaPath: (mediaPath: string) => Promise<string | null>;
  generateAudio: (
    storyboard: StoryboardItem,
    profile: VoiceProfile,
    profiles?: Partial<Record<TtsSpeakerId, VoiceProfile>>,
  ) => Promise<{
    audioRef: StoryboardItem["audioRef"];
    shotAudioBinding: RemotionShotAudioBindingV2;
    ttsJob: StoryboardTtsJobV1;
    generationId?: string;
    ttsBackend?: string;
    ttsMocked?: false;
    ttsEmotionCapability?: TtsEmotionCapability;
    ttsWarning?: string;
  }>;
  writeStoryboardAudio: (
    storyboardId: string,
    result: Awaited<ReturnType<ChapterAutoVideoDependencies["generateAudio"]>>,
  ) => void;
  ttsConcurrency?: number;
  isTtsCanceled?: (storyboardId: string) => boolean;
  enqueueRemotionShots: (input: {
    projectId: string;
    chapterId: string;
    storyboards: StoryboardItem[];
    allStoryboards?: StoryboardItem[];
  }) => Promise<RemotionShotQueueSubmission>;
  runVideoUseChapter?: (
    input: RunVideoUseChapterInput,
  ) => Promise<VideoUseChapterPreviewResult>;
  onVideoUseReviewRequired?: () => void;
}

export interface RemotionShotQueueSubmission {
  jobs: RemotionRenderJobV1[];
  blockedShotIds: string[];
  chapterJobId?: string;
}

export interface VideoUseChapterPreviewResult {
  state: "pending" | "ready" | "blocked";
  revision: number;
  inputSha256?: string;
  /** 被阻塞时的原因(发车前自检缺什么、或 worker/helper 的末尾输出),原样带给用户。 */
  message?: string;
}

export interface RunVideoUseChapterInput {
  projectId: string;
  chapterId: string;
  storyboards: StoryboardItem[];
  submission: RemotionShotQueueSubmission;
}

export interface ChapterAutoVideoResult {
  storyboards: number;
  remotionJobs?: RemotionRenderJobV1[];
  blockedShotIds?: string[];
  queueStatus?: "queued" | "awaiting-review" | "blocked";
  chapterJobId?: string;
  videoUseState?: VideoUseChapterPreviewResult["state"];
  videoUseRevision?: number;
  videoUseMessage?: string;
}

/** toast 里用的阻塞原因:单行原样;多行(常是 traceback)只留首行与末行,末行只取尾 160 个码点(不切开 emoji)。 */
export function summarizeVideoUseBlockReason(message: string): string {
  const lines = message.split("\n").map((line) => line.trim()).filter(Boolean);
  const first = lines[0] ?? "";
  const last = lines.at(-1);
  if (lines.length < 2 || last === undefined) return first;
  const codePoints = Array.from(last);
  return `${first} … ${codePoints.length > 160 ? `…${codePoints.slice(-160).join("")}` : last}`;
}

function emit(
  onStatus: ((status: ChapterAutoVideoStatus) => void) | undefined,
  status: ChapterAutoVideoStatus,
) {
  onStatus?.(status);
}

function auditVoiceoverStoryboards(
  storyboards: StoryboardItem[],
  episodeId: string,
  expectedIdentity?: { sourceId: string; revision: number },
  characters?: VoiceoverCharacterIdentity[],
): TtsSpeakerId[] {
  const episodeStoryboards = storyboards
    .filter((item) => item.episodeId === episodeId)
    .sort((left, right) => left.index - right.index);
  if (episodeStoryboards.length === 0) {
    throw new Error(`${episodeId} 没有可用于成片的动态分镜`);
  }
  const speakerIds = new Set<TtsSpeakerId>();
  for (const storyboard of episodeStoryboards) {
    assertStoryboardSpeech({ speechMode: storyboard.speechMode });
    if (expectedIdentity && storyboard.sourceId !== undefined && storyboard.sourceId !== expectedIdentity.sourceId) {
      throw new Error(`分镜 ${storyboard.id} sourceId 与期望不一致: ${storyboard.sourceId}/${expectedIdentity.sourceId}`);
    }
    if (expectedIdentity && storyboard.revision !== undefined && storyboard.revision !== expectedIdentity.revision) {
      throw new Error(`分镜 ${storyboard.id} revision 与期望不一致: ${storyboard.revision}/${expectedIdentity.revision}`);
    }
    if (storyboard.speechMode === "none") {
      assertStoryboardSpeech(storyboard, characters);
      if (!Number.isFinite(storyboard.durationTarget) || !(Number(storyboard.durationTarget) > 0)) {
        throw new Error(`分镜 ${storyboard.id} durationTarget 必须为有限正数`);
      }
      continue;
    }
    for (const field of [
      "speaker",
      "speakerId",
      "line",
      "ttsSpokenText",
      "voiceStyle",
    ] as const) {
      if (!String(storyboard[field] ?? "").trim()) {
        throw new Error(`分镜 ${storyboard.id} 缺少 ${field}`);
      }
    }
    if (!(Number(storyboard.durationTarget) > 0)) {
      throw new Error(`分镜 ${storyboard.id} durationTarget 必须大于 0`);
    }
    if (storyboard.requiresFixedVoice !== true) {
      throw new Error(`分镜 ${storyboard.id} requiresFixedVoice 必须为 true`);
    }
    if (!hasH3BakedAudio(storyboard)) {
      assertStoryboardSpeech(storyboard, characters);
      for (const part of storyboard.speechUtterances ?? []) speakerIds.add(part.speakerId);
    }
    if (!hasH3BakedAudio(storyboard) || externalNarratorText(storyboard)) speakerIds.add(hasH3BakedAudio(storyboard) ? "narrator" : storyboard.speakerId!);
  }
  return [...speakerIds].sort();
}

export interface PreparedChapterMedia {
  storyboards: StoryboardItem[];
  /** 章节全量分镜(未收窄);供 manifest 完整性判定区分单镜/整章运行 */
  allStoryboards: StoryboardItem[];
  blockedShotIds: string[];
  ttsErrors: Record<string, string>;
}

export async function prepareChapterMedia({
  projectId,
  episodeId,
  expectedIdentity,
  onlyStoryboardIds,
  dependencies,
  onStatus,
  ensureTtsRuntime = false,
}: {
  projectId: string;
  episodeId: string;
  expectedIdentity?: { sourceId: string; revision: number };
  /** 单镜生产:口播审计/连续性/TTS/入队只碰这些镜,其余镜的缺字段不阻断本镜 */
  onlyStoryboardIds?: string[];
  dependencies: ChapterAutoVideoDependencies;
  onStatus?: (status: ChapterAutoVideoStatus) => void;
  /** run入口在选镜及声音审计之后惰性启动；独立prepare调用保持原行为。 */
  ensureTtsRuntime?: boolean;
}): Promise<PreparedChapterMedia> {
  emit(onStatus, { stage: "planning", detail: "复用或生成导演计划与动态分镜" });
  await dependencies.ensurePlanning();

  emit(onStatus, { stage: "voiceover", detail: "校验逐镜口播与 canonical speaker" });
  let storyboards = dependencies.loadStoryboards()
    .filter((item) => item.episodeId === episodeId)
    .sort((left, right) => left.index - right.index);
  const allStoryboards = storyboards;
  if (onlyStoryboardIds?.length) {
    const wanted = new Set(onlyStoryboardIds);
    const selected = storyboards.filter((item) => wanted.has(item.id));
    const missing = onlyStoryboardIds.filter((id) => !selected.some((item) => item.id === id));
    if (missing.length > 0) {
      throw new Error(`单镜生产未命中本章分镜:${missing.join("、")}`);
    }
    storyboards = selected;
  }
  const speakerIds = auditVoiceoverStoryboards(storyboards, episodeId, expectedIdentity, dependencies.loadVoiceoverCharacters?.());
  // 1125 人审硬门(全章节):整章每张分镜图先过图片级人审(重复人物门+内容
  // 指纹在位);未审镜列号抛错,先于人审勾不进 TTS/队列。
  assertStoryboardImagesHumanReviewed(allStoryboards);
  // 1201 视频人审门(全章节):在役视频未过人审(记录失配/缺指纹)即拦,
  // 列全部未审镜 S 号——与图片门同聚合口径;存量无记录=已审(U-B3)不拦。
  assertStoryboardVideosHumanReviewed(allStoryboards);
  // 连续性按整章链校验(子集会切断「上一镜」关系);单镜收窄的只是 TTS/入队范围
  assertVisualContinuityApproved(
    allStoryboards,
    dependencies.loadContinuityAssetVersions(),
  );

  const spokenStoryboards = storyboards.filter((storyboard) => storyboard.speechMode !== "none");
  if (ensureTtsRuntime && spokenStoryboards.length > 0) {
    try { await startTtsRuntime(); } catch (error) {
      console.warn("[chapter-auto-video] TTS runtime ensure 失败,交由 prepare 探测报错:", error);
    }
  }
  emit(onStatus, { stage: "binding", detail: "复用固定音色并只补缺失 binding" });
  const profiles = spokenStoryboards.length > 0
    ? await dependencies.ensureFixedVoiceProfiles(spokenStoryboards)
    : undefined;
  for (const speakerId of speakerIds) {
    if (!profiles?.[speakerId]) {
      throw new Error(`speaker ${speakerId} 缺少固定 voice profile`);
    }
  }

  emit(onStatus, { stage: "tts", detail: "生成或复用逐镜真实 TTS" });
  const concurrency = validateTtsConcurrency(dependencies.ttsConcurrency ?? 2);
  const ttsErrors: Record<string, string> = {};
  await runBoundedShotTasks(storyboards, concurrency, async (storyboard) => {
    if (storyboard.speechMode === "none") return;
    if (dependencies.isTtsCanceled?.(storyboard.id)) {
      ttsErrors[storyboard.id] = "逐镜 TTS 已取消";
      return;
    }
    // 10-11 R3b:纯对白 H3 镜(烧录音频在位+外挂旁白文本=空)跳过 TTS——
    // 角色台词烧在 H3 镜内,runner 空文本抛错永不触达;静图产线镜不跳过
    // (外挂 TTS 是其唯一音频来源,R4 回归锁)。
    if (hasH3BakedAudio(storyboard) && !externalNarratorText(storyboard)) return;
    try {
      if (!profiles) throw new Error(`分镜 ${storyboard.id} 缺少固定 voice profiles`);
      const profile = profiles[hasH3BakedAudio(storyboard) ? "narrator" : storyboard.speakerId!];
      if (!profile) throw new Error(`分镜 ${storyboard.id} 缺少固定 voice profile`);
      const generated = await dependencies.generateAudio(storyboard, profile, profiles);
      if (!generated.audioRef?.path) {
        throw new Error(`分镜 ${storyboard.id} TTS 未返回真实音频路径`);
      }
      if (dependencies.isTtsCanceled?.(storyboard.id)) {
        ttsErrors[storyboard.id] = "逐镜 TTS 已取消";
        return;
      }
      dependencies.writeStoryboardAudio(storyboard.id, generated);
    } catch (error) {
      ttsErrors[storyboard.id] = error instanceof Error ? error.message : String(error);
      // 一键成片阻塞的可观测性：逐镜 TTS 失败原因此前只进内存映射，UI 仅显示镜号
      // 列表——出问题时无从定位（实测 CDP/诊断均无痕）。打点到 console.error。
      console.error("[chapter-auto-video] 逐镜 TTS 失败", storyboard.id, ttsErrors[storyboard.id]);
    }
  });

  storyboards = dependencies
    .loadStoryboards()
    .filter((item) => item.episodeId === episodeId)
    .sort((left, right) => left.index - right.index);
  // 回写校验/媒体校验/阻塞判定也只看本镜:其余镜缺 TTS 不阻断单镜生产
  if (onlyStoryboardIds?.length) {
    const wanted = new Set(onlyStoryboardIds);
    storyboards = storyboards.filter((item) => wanted.has(item.id));
  }
  for (const storyboard of storyboards) {
    if (storyboard.speechMode === "none") {
      assertStoryboardSpeech(storyboard);
      continue;
    }
    if (ttsErrors[storyboard.id]) continue;
    // 10-11 R3b:跳过外挂 TTS 的纯对白 H3 镜同样跳过回写校验——它们按设计
    // 没有 canonical voice binding,不得因此进 blocked 计数;静图产线镜
    // 照旧全量校验(有 binding 才是完整链)。
    if (hasH3BakedAudio(storyboard) && !externalNarratorText(storyboard)) continue;
    const bindingError = await validateCanonicalVoiceWriteback(
      projectId,
      episodeId,
      storyboard,
      dependencies.resolveMediaPath,
    );
    if (bindingError) {
      ttsErrors[storyboard.id] = bindingError;
      console.error("[chapter-auto-video] 回写校验失败", storyboard.id, bindingError);
    }
  }

  emit(onStatus, { stage: "media", detail: "校验全部分镜画面媒体" });
  for (const storyboard of storyboards) {
    if (
      !storyboard.mediaRef?.path
      || !(await dependencies.resolveMediaPath(storyboard.mediaRef.path))
    ) {
      throw new Error(`分镜 ${storyboard.id} 缺少可读分镜图，已停止成片`);
    }
    // C2 门禁收口:多帧镜逐帧校验可读(空规划槽不在此拦截,由渲染层按帧消费时把关)
    for (const frame of storyboard.keyframes ?? []) {
      const framePath = frame.mediaRef?.path;
      if (framePath && !(await dependencies.resolveMediaPath(framePath))) {
        throw new Error(`分镜 ${storyboard.id} 关键帧 ${frame.frameId} 缺少可读画面，已停止成片`);
      }
    }
  }

  const blockedShotIds = storyboards
    .filter((storyboard) => Boolean(ttsErrors[storyboard.id]))
    .map((storyboard) => storyboard.id);
  if (blockedShotIds.length > 0) {
    console.error("[chapter-auto-video] prepare 完成但存在阻塞镜", JSON.stringify(
      Object.fromEntries(blockedShotIds.map((id) => [id, ttsErrors[id]])),
    ));
  } else {
    console.error("[chapter-auto-video] prepare 完成, 零阻塞, ttsErrors =", JSON.stringify(ttsErrors));
  }
  emit(onStatus, {
    stage: "tts",
    detail: blockedShotIds.length > 0
      ? `逐镜 TTS 完成，${blockedShotIds.length} 镜失败或取消；其他分镜继续`
      : `逐镜 TTS 完成，并发上限 ${concurrency}`,
  });
  return { storyboards, allStoryboards, blockedShotIds, ttsErrors };
}

export async function runChapterAutoVideo({
  projectId,
  episodeId,
  expectedIdentity,
  onlyStoryboardIds,
  dependencies,
  onStatus,
}: {
  projectId?: string;
  episodeId: string;
  expectedIdentity?: { sourceId: string; revision: number };
  /** 单镜生产:收窄到指定分镜;跳过 video-use 章节预览与等待 */
  onlyStoryboardIds?: string[];
  dependencies: ChapterAutoVideoDependencies;
  onStatus?: (status: ChapterAutoVideoStatus) => void;
}): Promise<ChapterAutoVideoResult> {
  try {
    console.error("[chapter-auto-video] runChapterAutoVideo 进入, projectId =", projectId);
    if (!projectId) throw new Error("Remotion 自动成片缺少 projectId");
    // 1116惰性启动保留；由prepare选镜、校验后只为有词目标ensure一次。
    const prepared = await prepareChapterMedia({
      projectId,
      episodeId,
      expectedIdentity,
      onlyStoryboardIds,
      dependencies,
      onStatus,
      ensureTtsRuntime: true,
    });

    const singleShotRun = Boolean(onlyStoryboardIds?.length);
    const { storyboards, allStoryboards } = prepared;
    if (prepared.blockedShotIds.length > 0) {
      const detail = `Remotion 分镜存在阻塞：${prepared.blockedShotIds.join("、")}；${singleShotRun ? "单镜" : "整章"}停止入队`;
      emit(onStatus, { stage: "blocked", detail });
      return {
        storyboards: storyboards.length,
        remotionJobs: [],
        blockedShotIds: prepared.blockedShotIds,
        queueStatus: "blocked",
      };
    }
    const renderableStoryboards = storyboards;
    emit(onStatus, {
      stage: "render",
      detail: `提交 ${renderableStoryboards.length} 个 Remotion 分镜任务`,
    });
    const submission = renderableStoryboards.length > 0
      ? await dependencies.enqueueRemotionShots({
        projectId,
        chapterId: episodeId,
        storyboards: renderableStoryboards,
        allStoryboards,
      })
      : { jobs: [], blockedShotIds: [] };
    const blockedShotIds = [...new Set(submission.blockedShotIds)];
    if (blockedShotIds.length === 0 && !singleShotRun && dependencies.runVideoUseChapter) {
      emit(onStatus, {
        stage: "probing",
        detail: "等待全部 Remotion StoryboardShot MP4 完成后运行 video-use preview",
      });
      const preview = await dependencies.runVideoUseChapter({
        projectId,
        chapterId: episodeId,
        storyboards,
        submission,
      });
      if (preview.state === "blocked") {
        emit(onStatus, {
          stage: "blocked",
          detail: preview.message ? `video-use preview 被阻塞，整章暂停：${preview.message}` : "video-use preview 被阻塞，整章暂停",
        });
        return {
          storyboards: storyboards.length,
          remotionJobs: submission.jobs,
          blockedShotIds: [],
          chapterJobId: submission.chapterJobId,
          queueStatus: "blocked",
          videoUseState: preview.state,
          videoUseRevision: preview.revision,
          ...(preview.message ? { videoUseMessage: preview.message } : {}),
        };
      }
      dependencies.onVideoUseReviewRequired?.();
      emit(onStatus, {
        stage: "awaiting-review",
        detail: `video-use preview 已生成 revision ${preview.revision}，等待用户确认后继续正式合成`,
      });
      return {
        storyboards: storyboards.length,
        remotionJobs: submission.jobs,
        blockedShotIds: [],
        chapterJobId: submission.chapterJobId,
        queueStatus: "awaiting-review",
        videoUseState: "pending",
        videoUseRevision: preview.revision,
      };
    }
    const queueStatus = blockedShotIds.length > 0 ? "blocked" : "queued";
    emit(onStatus, {
      stage: queueStatus,
      detail: queueStatus === "blocked"
        ? `Remotion 分镜存在阻塞：${blockedShotIds.join("、")}`
        : singleShotRun
          ? `已提交 ${submission.jobs.length} 个单镜 Remotion 任务，队列渲染中`
          : `已提交 ${submission.jobs.length} 个 Remotion 分镜任务，等待章节合成`,
    });
    return {
      storyboards: storyboards.length,
      remotionJobs: submission.jobs,
      blockedShotIds,
      chapterJobId: submission.chapterJobId,
      queueStatus,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    emit(onStatus, { stage: "failed", detail: "第一章自动成片失败", error: message });
    throw error;
  }
}

export class ChapterTtsCancellationController {
  private readonly canceledShotIds = new Set<string>();
  private canceledAll = false;

  cancelShot(storyboardId: string): void {
    this.canceledShotIds.add(storyboardId);
  }

  cancelAll(): void {
    this.canceledAll = true;
  }

  isCanceled(storyboardId: string): boolean {
    return this.canceledAll || this.canceledShotIds.has(storyboardId);
  }
}

function validateTtsConcurrency(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 4) {
    throw new Error("TTS 并发必须是 1–4 的整数");
  }
  return value;
}

async function runBoundedShotTasks<T>(
  items: readonly T[],
  concurrency: number,
  operation: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await operation(items[index]);
    }
  });
  await Promise.all(workers);
}

async function validateCanonicalVoiceWriteback(
  projectId: string,
  chapterId: string,
  storyboard: StoryboardItem,
  resolveMediaPath: (mediaPath: string) => Promise<string | null>,
): Promise<string | undefined> {
  const shotRevision = Math.max(1, storyboard.outputVersion ?? 1);
  const voiceBindings = storyboard.shotAudioBindings?.filter((binding) => binding.role === "voice") ?? [];
  if (voiceBindings.length !== 1) return `分镜 ${storyboard.id} 必须有且仅有一个 canonical voice binding`;
  const binding = voiceBindings[0];
  if (binding.projectId !== projectId || binding.chapterId !== chapterId
    || binding.shotId !== storyboard.id || binding.shotRevision !== shotRevision) {
    return `分镜 ${storyboard.id} voice binding 身份或 revision 不匹配`;
  }
  if (!storyboard.ttsJob || storyboard.ttsJob.status !== "completed"
    || storyboard.ttsJob.inputFingerprint !== binding.ttsInputFingerprint
    || storyboard.ttsJob.shotRevision !== shotRevision) {
    return `分镜 ${storyboard.id} TTS job 与 voice binding fingerprint/revision 不匹配`;
  }
  const audioRef = storyboard.audioRef;
  if (!audioRef?.path || audioRef.contentSha256 !== binding.sourceFingerprint) {
    return `分镜 ${storyboard.id} audioRef 与 canonical voice binding 不一致`;
  }
  if (!(await resolveMediaPath(audioRef.path))) return `分镜 ${storyboard.id} 缺少可读真实音频`;
  return undefined;
}
