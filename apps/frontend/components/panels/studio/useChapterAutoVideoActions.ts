import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { ChapterAutoVideoStatus, ChapterTtsCancellationController, runChapterAutoVideo, summarizeVideoUseBlockReason } from "@/lib/studio/chapter-auto-video";
import { isDaojieAdaptation } from "@/lib/studio/daojie-generation-audit";
import { DAOJIE_STRICT_DURATION_SECONDS } from "@/lib/studio/daojie-duration-policy";
import { buildVideoWorkflowChapterRunRequest } from "@/lib/studio/video-workflow/chapter-run-request";
import { buildRemotionShotPlans, storyboardEffectiveDurationUs, storyboardFilmDurationUs } from "@/lib/studio/remotion/remotion-shot-plan-builder";
import { DEFAULT_REMOTION_RENDER_SETTINGS } from "@/lib/studio/remotion/remotion-workspace-storage";
import { DEFAULT_SUBTITLE_FONT_ID } from "@/lib/studio/remotion/subtitle-fonts";
import { createReadyShotJob } from "@/lib/studio/remotion/remotion-job-factory";
import { runStoryboardTtsGeneration } from "@/lib/studio/storyboard-tts-runner";
import { parseStoryboardTable, toStoryboardItems } from "@/lib/studio/storyboard-table";
import { useProjectStore } from "@/stores/project/project-store";
import { useEditingStore } from "@/stores/editing/editing-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import type { RemotionRenderJobV1 } from "@/types/remotion-workspace";
import { buildRoleAudioCandidates } from "@/components/panels/assets/role-audio-auto-assign";
import { latestAgentWork } from "./workflow-helpers";
import { selectShotFxMotions } from "@/lib/studio/remotion/shot-fx-ai";
import { buildShotColorMoodLine } from "@/lib/studio/storyboard-frame-prompt";
import { getExtendedStoryboardFactionData } from "@/lib/studio/visual-manual-style-tokens";
import { filterNarratorVoiceFamily, resolveNarratorShotProfile } from "@/lib/tts/narrator-voice";
import type { RoleAudioCandidate } from "@/lib/tts/narrator-voice";
import { getStudioAssetsBridge } from "@/lib/bridge/studio-assets";
import { getTtsRuntimeBridge } from "@/lib/bridge/tts-runtime";
import { chapterManifestContentHash, createChapterManifestForPlans, sameShotSet, waitForCurrentChapterShotSlots } from "./chapter-auto-video-utils";
import { ensureFixedSpeakerProfiles } from "./fixed-voice-profiles";
import { narrativeGate } from "./downstream-narrative-gate";
import { watchRemotionShotBatch } from "./remotion-batch-failure";

const INITIAL_STATUS: ChapterAutoVideoStatus = {
  stage: "idle",
  detail: "尚未运行第一章自动成片",
};

export function useChapterAutoVideoActions({
  activeProjectId,
  productionEpisodeId,
  handleProductionNodeAction,
  onVideoUseReviewRequired,
}: {
  activeProjectId?: string;
  productionEpisodeId: string;
  handleProductionNodeAction: (action: {
    id: string;
    targetStage: string;
    userInstruction?: string;
  }) => void | Promise<void>;
  onVideoUseReviewRequired?: () => void;
}) {
  const [status, setStatus] = useState<ChapterAutoVideoStatus>(INITIAL_STATUS);
  const ttsCancellationRef = useRef<ChapterTtsCancellationController | null>(null);
  const manifestWriteAbortRef = useRef<AbortController | null>(null);
  const running = !["idle", "completed", "failed", "blocked"].includes(status.stage);

  const assertProjectStillActive = useCallback(() => {
    const currentProjectId = useProjectStore.getState().activeProjectId;
    if (!activeProjectId || currentProjectId !== activeProjectId) {
      throw new Error("自动成片期间项目已切换，已停止写回");
    }
  }, [activeProjectId]);

  const handleRunChapterAutoVideo = useCallback(async (options?: { onlyStoryboardIds?: string[] }) => {
    if (running) return;
    if (!activeProjectId) {
      toast.error("未选择项目，无法自动成片");
      return;
    }
    const episodeId = productionEpisodeId;
    const chapterIdentity = useStudioStore.getState().novelChapters.find(
      (chapter) => chapter.id === episodeId,
    );
    const expectedIdentity = {
      sourceId: chapterIdentity?.sourceId ?? episodeId,
      revision: chapterIdentity?.revision ?? 1,
    };
    const ttsCancellation = new ChapterTtsCancellationController();
    ttsCancellationRef.current = ttsCancellation;

    // 旁白按情境换音色家族片段（家族可经 workflowConfig.narratorVoiceFamily 配置，
    // 默认木成；换家族后下次成片自动重绑）。家族列表每次成片运行惰性加载一次。
    let narratorVoiceFamilyCache: RoleAudioCandidate[] | null = null;
    const narratorVoiceFamilyName = useStudioStore.getState().workflowConfig.narratorVoiceFamily;
    const loadNarratorVoiceFamily = async (): Promise<RoleAudioCandidate[]> => {
      if (narratorVoiceFamilyCache) return narratorVoiceFamilyCache;
      const assetsBridge = getStudioAssetsBridge();
      const audioAssets = assetsBridge?.list
        ? await assetsBridge.list({ type: "audio", limit: 9999 })
        : { items: [] as unknown[] };
      narratorVoiceFamilyCache = filterNarratorVoiceFamily(
        buildRoleAudioCandidates(
          useStudioStore.getState().materials,
          audioAssets.items as Parameters<typeof buildRoleAudioCandidates>[1],
        ),
        narratorVoiceFamilyName,
      );
      return narratorVoiceFamilyCache;
    };

    try {
      const result = await runChapterAutoVideo({
        projectId: activeProjectId,
        episodeId,
        expectedIdentity,
        onlyStoryboardIds: options?.onlyStoryboardIds,
        onStatus: setStatus,
        dependencies: {
          ensurePlanning: async () => {
            assertProjectStillActive();
            let store = useStudioStore.getState();
            if (!store.scriptPlans.some((plan) => plan.episodeId === episodeId)) {
              await handleProductionNodeAction({
                id: "generate-director-plan",
                targetStage: "storyboard",
              });
              assertProjectStillActive();
              store = useStudioStore.getState();
              if (!store.scriptPlans.some((plan) => plan.episodeId === episodeId)) {
                throw new Error("导演计划生成失败，自动成片已停止");
              }
            }

            const canonicalStoryboards = store.storyboards.filter(
              (item) => item.episodeId === episodeId,
            );
            if (canonicalStoryboards.length > 0) {
              // JSON 编辑器和 Markdown 节点都已通过同一 store 合同写入
              // canonical records；优先使用它们，避免把同步后的 Markdown
              // 之外的 JSON/运行时字段再次当成分镜表解析。
              return;
            }
            // 保真门(任务 10-27 L2,评审必改 1):这条旁路会拿旧 storyboardTable 重新派生分镜并替换,
            // 是正式下游边界。最新稿带保真元信息而没就绪就不放行,不静默回落到旧文本。
            const narrative = narrativeGate(episodeId);
            if (narrative.state === "blocked") {
              throw new Error(`自动成片未开始：${narrative.reason}`);
            }
            let storyboardTable = latestAgentWork(
              store.agentWorkData,
              "storyboardTable",
              episodeId,
              { allowUnscopedFallback: false },
            );
            if (!storyboardTable) {
              await handleProductionNodeAction({
                id: "generate-storyboard-table",
                targetStage: "storyboard",
              });
              assertProjectStillActive();
              store = useStudioStore.getState();
              storyboardTable = latestAgentWork(
                store.agentWorkData,
                "storyboardTable",
                episodeId,
                { allowUnscopedFallback: false },
              );
            }
            if (!storyboardTable) {
              throw new Error("动态导演分镜表生成失败，自动成片已停止");
            }
            const parsed = parseStoryboardTable(storyboardTable, episodeId, {
              requireShotSemantics: true,
            });
            if (parsed.errors.length > 0 || parsed.rows.length === 0) {
              throw new Error(
                `动态导演分镜表不可用: ${parsed.errors.join("；") || "没有分镜"}`,
              );
            }
            const characters = store.entityExtractions.find(
              (batch) => batch.episodeId === episodeId,
            )?.characters ?? [];
            const storyboards = toStoryboardItems(
              parsed.rows,
              episodeId,
              characters,
              {
                sourceId: store.novelChapters.find((chapter) => chapter.id === episodeId)?.sourceId ?? episodeId,
                revision: store.novelChapters.find((chapter) => chapter.id === episodeId)?.revision ?? 1,
              },
              { unknownSpeaker: "narrator" },
            );
            // 生成刚跑过模型(可能很久),落之前再判一次:发起时最新稿没就绪就不该写,就绪稿变了也不该写
            const afterNarrative = narrativeGate(episodeId);
            if (afterNarrative.state === "blocked") {
              throw new Error(`自动成片未开始：${afterNarrative.reason}`);
            }
            if (narrative.state === "ready" && afterNarrative.gateFingerprint !== narrative.gateFingerprint) {
              throw new Error("自动成片期间章节、原文或剧本稿已变化，本次分镜未写回");
            }
            useStudioStore
              .getState()
              .replaceStoryboardsForEpisode(episodeId, storyboards);
          },
          loadStoryboards: () => useStudioStore.getState().storyboards,
          loadVoiceoverCharacters: () => useStudioStore.getState().entityExtractions.find(batch => batch.episodeId === episodeId)?.characters ?? [],
          loadContinuityAssetVersions: () => useStudioStore.getState().continuityAssetVersions,
          ensureFixedVoiceProfiles: async (storyboards) =>
            // 1130 T4 评审第 2 轮 F1 修:AI 角色音色匹配建档流抽至 fixed-voice-profiles
            // 单一真源(分镜出视频缺声线绑定同源复用);此处委托,行为逐字不变。
            ensureFixedSpeakerProfiles({
              projectId: activeProjectId ?? "",
              episodeId,
              storyboards,
              assertProjectStillActive,
            }),
          resolveMediaPath: async (mediaPath) => {
            assertProjectStillActive();
            if (mediaPath.startsWith("project-file://")) {
              return window.projectFiles?.getAbsolutePath(mediaPath) ?? null;
            }
            return getTtsRuntimeBridge()?.resolveReferenceAudioPath(mediaPath) ?? null;
          },
          ttsConcurrency: 1, // 10-11 D7:生成类串行铁律辖 TTS(批B 落地)
          isTtsCanceled: (storyboardId) => ttsCancellation.isCanceled(storyboardId),
          generateAudio: async (storyboard, profile, profiles) => {
            let shotProfile = profile;
            if (storyboard.speakerId === "narrator" || storyboard.mediaRef?.kind === "video") {
              const family = await loadNarratorVoiceFamily();
              shotProfile = resolveNarratorShotProfile(profile, {
                emotion: storyboard.emotion,
                text: [
                  storyboard.prompt,
                  storyboard.lines,
                  storyboard.line,
                  storyboard.ttsSpokenText,
                ].filter(Boolean).join("\n"),
              }, family);
            }
            return runStoryboardTtsGeneration({
              projectId: activeProjectId,
              chapterId: episodeId,
              storyboard,
              profile: shotProfile,
              profiles,
              utteranceProfiles: storyboard.mediaRef?.kind !== "video" && storyboard.speechUtterances ? await Promise.all(storyboard.speechUtterances.map(async (part) => {
                const fixed = profiles?.[part.speakerId] ?? (part.speakerId === storyboard.speakerId ? profile : undefined);
                if (!fixed) throw new Error(`speaker ${part.speakerId} 缺少固定 voice profile`);
                return part.speakerId === "narrator"
                  ? resolveNarratorShotProfile(fixed, { emotion: storyboard.emotion, text: part.text }, await loadNarratorVoiceFamily())
                  : fixed;
              })) : undefined,
              isCanceled: () => ttsCancellation.isCanceled(storyboard.id),
              onJob: (ttsJob) => {
                assertProjectStillActive();
                useStudioStore.getState().updateStoryboard(storyboard.id, { ttsJob });
              },
            });
          },
          writeStoryboardAudio: (storyboardId, result) => {
            assertProjectStillActive();
            const current = useStudioStore
              .getState()
              .storyboards.find((storyboard) => storyboard.id === storyboardId);
            const retainedBindings = current?.shotAudioBindings?.filter(
              (binding) => binding.role !== "voice",
            ) ?? [];
            useStudioStore.getState().writeStoryboardAudio(storyboardId, {
              audioRef: result.audioRef,
              shotAudioBindings: [...retainedBindings, result.shotAudioBinding],
              ttsJob: result.ttsJob,
              ttsGenerationId: result.generationId,
              ttsBackend: result.ttsBackend,
              ttsMocked: result.ttsMocked,
              ttsEmotionCapability: result.ttsEmotionCapability,
              ttsWarning: result.ttsWarning,
            });
          },
          enqueueRemotionShots: async ({ projectId, chapterId, storyboards, allStoryboards }) => {
            const completeShotSet = !allStoryboards || sameShotSet(storyboards, allStoryboards);
            const chapterStore = useStudioStore.getState();
            const sourceText = chapterStore.novelChapters.find((chapter) => chapter.id === chapterId)?.sourceText;
            if (completeShotSet && isDaojieAdaptation(chapterStore.workflowConfig.directorManualId, sourceText)) {
              // 按成片时长判(1224):视频镜按 H3 真实片长计,外挂音频端点更长时取端点(1226,与排轨同源),改分镜表秒数不会让成片变短
              const durationUs = storyboards
                .filter((storyboard) => storyboard.episodeId === chapterId)
                .reduce((total, storyboard) => total + storyboardFilmDurationUs(storyboard), 0);
              if (!Number.isSafeInteger(durationUs) || durationUs <= 0) {
                // 读数无效不是「太长」:不给「删减分镜」这类劝人往短改的建议
                throw new Error(`道劫整章成片时长读数无效（${durationUs / 1_000_000}秒），须为有效正数；请检查本章分镜表各镜时长与声音后重试`);
              }
              if (durationUs > DAOJIE_STRICT_DURATION_SECONDS * 1_000_000) {
                // 单集时长是弱限制(1225 用户裁定:195 秒=最佳时长):超过只提醒,照常制作
                // 超帽读数向上取到 0.1 秒:超出不足 0.05 秒时不会显示成「195.0 秒,超过 195 秒」
                const seconds = (Math.ceil(durationUs / 100_000) / 10).toFixed(1);
                toast.warning(`道劫整章成片时长${seconds}秒，超过最佳时长 ${DAOJIE_STRICT_DURATION_SECONDS} 秒（视频镜按真实片长计）；单集时长是弱限制，照常制作`);
                console.warn(`[one-click] 道劫整章成片时长${seconds}秒超过最佳时长${DAOJIE_STRICT_DURATION_SECONDS}秒,弱限制不拦`);
              }
            }
            // AI 2D 镜头语言（正式路线）：逐镜设计镜头表现（运镜+特效插件组合）并写入
            // 分镜记录 shotFx。写入是装饰层（不进 sourceFingerprint、不触发审批门）；
            // App 章节渲染与 CLI 全管线共享 store 单源。AI 不可用时回落关键词启发式，
            // 绝不阻塞渲染入队。
            try {
              const selection = await selectShotFxMotions(
                storyboards.map((storyboard) => ({
                  shotId: storyboard.id,
                  description: String(storyboard.videoDesc ?? storyboard.prompt ?? ""),
                  dialogue: String(storyboard.ttsSpokenText ?? ""),
                  // 分镜域运镜词(10-10 批C camera-move-bridge):shotSemantics.cameraMove
                  // (分镜表「运镜」列并入)→确定性映射为 motion 初始建议,AI 可覆盖;
                  // 旧协议无语义 JSON/未定运镜时缺省,零影响。
                  cameraMove: storyboard.shotSemantics?.cameraMove || undefined,
                  // 1011 双产线把关:H3 视频 mediaRef 自带运镜,只许静止/环境微动,
                  // 禁叠 2D 推拉摇移(选择器确定性守卫兜底);未定形态缺省=全池
                  visualForm: storyboard.mediaRef?.kind === "video"
                    ? "video"
                    : storyboard.mediaRef?.kind === "image" ? "image" : undefined,
                  // 镜头时长(10-14 vsc 时长门→10-14 D-1 单源化):storyboardEffectiveDurationUs
                  // 与决策层(remotion-shot-plan-builder 成片镜长)同函数同值——voice 超画面时
                  // 选择侧同样看到含旁白尾的有效时长,消除保守误拒。
                  durationUs: storyboardEffectiveDurationUs(storyboard),
                  // 逐镜配色锚(08-28 两套色彩系统衔接):阵营色方向供 LUT 选卡同向,
                  // 数据未预热/旧镜无语义时为空串→省略,prompt 零变化。
                  colorMood: buildShotColorMoodLine(
                    {
                      assetNames: storyboard.associateAssetsNames,
                      visibleCharacterNames: storyboard.shotSemantics?.visibleCharacters?.map(
                        (character) => character.name,
                      ),
                    },
                    getExtendedStoryboardFactionData(),
                  ) || undefined,
                })),
              );
              if (selection.source !== "empty") {
                for (const [shotId, motion] of Object.entries(selection.motions)) {
                  const addons = selection.addons[shotId];
                  const grade = selection.grades[shotId];
                  const atmosphere = selection.atmospheres[shotId];
                  const transitionOut = selection.transitions[shotId];
                  const sfx = selection.sfxCategories[shotId];
                  const registryOverlay = selection.registries[shotId];
                  useStudioStore.getState().updateStoryboard(shotId, {
                    shotFx: {
                      motion,
                      ...(addons ? { addons } : {}),
                      ...(grade ? { grade } : {}),
                      ...(atmosphere?.length ? { atmosphere } : {}),
                      ...(transitionOut ? { transitionOut } : {}),
                      ...(sfx ? { sfx } : {}),
                      ...(registryOverlay ? { registryOverlay } : {}),
                      source: selection.source,
                    },
                  });
                }
                if (selection.source === "heuristic") {
                  console.warn("[shot-fx] AI 2D 镜头表现不可用，已用关键词启发式兜底");
                }
              }
            } catch (error) {
              console.warn("[shot-fx] 2D 镜头表现选择失败（渲染将用规则运镜）:", error);
            }
            // Abort previous in-progress manifest write to prevent race conditions
            manifestWriteAbortRef.current?.abort();
            const abortController = new AbortController();
            manifestWriteAbortRef.current = abortController;

            const runtime = await window.remotionRuntime?.workspaceRuntime?.();
            const queue = window.remotionQueue;
            if (!runtime || !queue?.enqueueShot) {
              throw new Error("Remotion workspace runtime 或持久队列接口不可用");
            }
            const manifestBridge = window.remotionChapterManifest;
            if (!manifestBridge?.read || !manifestBridge.write) {
              throw new Error("Remotion chapter manifest bridge 不可用，已阻止章节队列提交");
            }
            const manifestReply = await manifestBridge.read({ projectId, chapterId });
            const currentManifest = manifestReply.status === "ready"
              ? manifestReply.manifest
              : undefined;
            const manifestRevision = Math.max(1, currentManifest?.revision ?? 1);
            const studio = useStudioStore.getState();
            const firstChapter = studio.novelChapters
              .slice()
              .sort((left, right) => left.index - right.index)[0]?.id;
            // 字幕字体/章节色调/字幕音效跟全局设置走（兄弟=subtitleFont 惯例）；
            // 分镜计划与章节 manifest 共用同一份 renderSettings，保证逐镜与
            // 成片烧录字体一致、章节定调与音效开关同源。
            const renderSettings = {
              ...DEFAULT_REMOTION_RENDER_SETTINGS,
              subtitleFont: studio.workflowConfig.subtitleFont ?? DEFAULT_SUBTITLE_FONT_ID,
              ...(studio.workflowConfig.chapterGrade ? { chapterGrade: studio.workflowConfig.chapterGrade } : {}),
              ...(studio.workflowConfig.atmosphereMode ? { atmosphereMode: studio.workflowConfig.atmosphereMode } : {}),
              ...(studio.workflowConfig.subtitleSfxEnabled !== undefined
                ? { subtitleSfxEnabled: studio.workflowConfig.subtitleSfxEnabled }
                : {}),
            };
            let plans = await buildRemotionShotPlans({
              projectId,
              chapterId,
              chapterRevision: manifestRevision,
              renderSettings,
              storyboards,
              requireHumanApproval: !firstChapter || firstChapter === chapterId,
              continuityPolicy: "required",
              assetVersions: studio.continuityAssetVersions,
            });
            if (!plans.success) {
              console.error("[one-click] buildRemotionShotPlans 失败, issues =", JSON.stringify(plans.issues?.slice(0, 8)));
            }
            if (plans.success && completeShotSet) {
              let manifest = await createChapterManifestForPlans({
                projectId,
                chapterId,
                revision: currentManifest?.revision ?? 1,
                sourceSnapshotHash: plans.sourceSnapshotHash,
                renderSettings,
                plans: plans.plans,
                existing: currentManifest,
              });
              const unchanged = currentManifest
                ? await chapterManifestContentHash(currentManifest) === await chapterManifestContentHash(manifest)
                : false;
              if (!unchanged) {
                const nextRevision = currentManifest ? currentManifest.revision + 1 : 1;
                if (plans.success && plans.plans.some((plan) => plan.chapterRevision !== nextRevision)) {
                  plans = {
                    ...plans,
                    plans: plans.plans.map((plan) => ({ ...plan, chapterRevision: nextRevision })),
                  };
                }
                manifest = await createChapterManifestForPlans({
                  projectId,
                  chapterId,
                  revision: nextRevision,
                  sourceSnapshotHash: plans.sourceSnapshotHash,
                  renderSettings,
                  plans: plans.plans,
                  existing: currentManifest,
                });

                // Check for abort before writing
                if (abortController.signal.aborted) {
                  return { jobs: [], blockedShotIds: [] };
                }

                await manifestBridge.write({
                  projectId,
                  chapterId,
                  expectedRevision: currentManifest?.revision ?? 0,
                  manifest,
                });
              }
            }
            const jobs: RemotionRenderJobV1[] = [];
            const blockedShotIds = plans.success ? [] : [...plans.blockedShotIds];
            for (const plan of plans.plans) {
              const job = await createReadyShotJob({
                plan,
                bundleContentHash: runtime.bundleContentHash,
                templateVersion: runtime.templateVersion,
                remotionVersion: runtime.remotionVersion,
              });

              // Check for abort before enqueueing shots
              if (abortController.signal.aborted) {
                // 1226:有任务入队的返回路径都登记本批,渲染失败时才有可读的提示(返回值不变)
                if (jobs.length > 0) watchRemotionShotBatch({ projectId, chapterId, jobs, storyboards });
                return { jobs, blockedShotIds };
              }

              const result = await queue.enqueueShot({ job, plan });
              if (result.accepted || result.reason === "already-succeeded" || result.reason === "duplicate-active") {
                jobs.push(result.job);
              } else {
                console.error("[one-click] enqueueShot 拒绝:", plan.shot.shotId, result.reason, result.reason === "invalid" || result.reason === "blocked" ? result.message : "");
                blockedShotIds.push(plan.shot.shotId);
              }
            }
            if (jobs.length > 0) watchRemotionShotBatch({ projectId, chapterId, jobs, storyboards });
            return { jobs, blockedShotIds };
          },
          runVideoUseChapter: async (input) => {
            assertProjectStillActive();
            const bridge = typeof window !== "undefined" ? window.videoWorkflowPlugins : undefined;
            if (!bridge?.runChapter || !bridge.readChapter) {
              throw new Error("当前环境未接入 video-use 章节 bridge");
            }
            const currentShotSlots = await waitForCurrentChapterShotSlots({
              projectId: input.projectId,
              chapterId: input.chapterId,
              storyboards: input.storyboards,
              submission: input.submission,
              assertProjectStillActive,
            });
            const chapterState = await bridge.readChapter({
              schemaVersion: 1,
              projectId: input.projectId,
              chapterId: input.chapterId,
            });
            const currentEditingProject = useEditingStore
              .getState()
              .getCurrentEditingProject(input.chapterId);
            const revision = Math.max(
              (currentEditingProject?.revision ?? 0) + 1,
              (chapterState.revision ?? 0) + 1,
            );
            const scriptPlanTransitions = useStudioStore
              .getState()
              .scriptPlans.find((plan) => plan.episodeId === input.chapterId)?.transitions;
            const request = await buildVideoWorkflowChapterRunRequest({
              projectId: input.projectId,
              chapterId: input.chapterId,
              revision,
              mode: "editable-edl",
              storyboards: input.storyboards,
              remotionShotSlots: currentShotSlots,
              ...(scriptPlanTransitions ? { scriptPlanTransitions } : {}),
            });
            const reply = await bridge.runChapter(request);
            if (!reply.success || !reply.artifact || reply.state === "blocked") {
              return {
                state: "blocked" as const,
                revision: reply.revision,
                inputSha256: reply.artifact?.evidence.inputSha256,
                // 0101:被阻塞的原因(自检缺什么 / helper 末尾输出)要带到提示里,不再只剩一句「被阻塞」。
                ...(reply.message ? { message: reply.message } : {}),
              };
            }
            return {
              state: reply.state === "ready" ? "ready" as const : "pending" as const,
              revision: reply.revision,
              inputSha256: reply.artifact.evidence.inputSha256,
            };
          },
          onVideoUseReviewRequired,
        },
      });
      if (result.queueStatus === "blocked") {
        console.error("[one-click] 队列阻塞详情", JSON.stringify(result).slice(0, 800));
        // 多行原因(常是 traceback)在 toast 里只留首行与末行,全文仍在 result.videoUseMessage 与状态 detail 里;压完为空就不带冒号。
        const reason = result.videoUseMessage ? summarizeVideoUseBlockReason(result.videoUseMessage) : "";
        toast.error(result.videoUseState === "blocked"
          ? `video-use preview 被阻塞，已暂停正式章节合成${reason ? `：${reason}` : ""}`
          : `Remotion 分镜队列已阻塞：${result.blockedShotIds?.join("、") || "请检查分镜物料"}`);
      } else if (result.queueStatus === "awaiting-review") {
        toast.success(`video-use 预览已生成 revision ${result.videoUseRevision ?? "-"}，请在视频工作台确认`);
      } else if (options?.onlyStoryboardIds?.length) {
        toast.success(`已提交 ${result.remotionJobs?.length ?? 0} 个单镜 Remotion 任务，队列渲染中`);
      } else {
        toast.success(`已提交 ${result.remotionJobs?.length ?? 0} 个 Remotion 分镜任务，等待章节合成`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "第一章自动成片失败");
    } finally {
      if (ttsCancellationRef.current === ttsCancellation) {
        ttsCancellationRef.current = null;
      }
    }
  }, [
    activeProjectId,
    assertProjectStillActive,
    handleProductionNodeAction,
    onVideoUseReviewRequired,
    productionEpisodeId,
    running,
  ]);

  const handleOpenFinalVideo = useCallback(async () => {
    if (!status.finalPath) return;
    const result = await window.electronAPI?.openPath(status.finalPath);
    if (result && !result.success) {
      toast.error(result.error || "无法打开最终视频");
    }
  }, [status.finalPath]);

  const handleCancelChapterTts = useCallback(() => {
    ttsCancellationRef.current?.cancelAll();
  }, []);

  const handleCancelShotTts = useCallback((storyboardId: string) => {
    ttsCancellationRef.current?.cancelShot(storyboardId);
  }, []);

  return {
    chapterAutoVideoStatus: status,
    chapterAutoVideoRunning: running,
    handleRunChapterAutoVideo,
    handleCancelChapterTts,
    handleCancelShotTts,
    handleOpenFinalVideo,
  };
}



export { REMOTION_SHOT_POLL_INTERVAL_MS, REMOTION_SHOT_WAIT_TIMEOUT_MS, chapterManifestContentHash, createChapterManifestForPlans, sameShotSet, waitForCurrentChapterShotSlots } from "./chapter-auto-video-utils";
