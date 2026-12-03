// 1130 单镜音频参考物料 T4(独立评审第 2 轮 F1 修,fix①接线):把章自动视频的
// AI 角色音色匹配建档流(原 useChapterAutoVideoActions.ts ensureFixedVoiceProfiles
// 闭包体逐字抽出的同一真源)落成可复用编排函数——分镜出视频音频参考驱动在缺声线
// 绑定时调它(经 planFixedRoleVoices:本地打分初选+AI 语义复核,同名角色跨 id 复用
// 既有档案,产物落 useTtsStore=createVoiceProfile/bindSpeaker)后重试声线解析,
// 与 design §物料自动配置管线第 2 段「缺绑定时既有 AI 角色音色匹配计划流自动建档/
// 绑定」对齐;章自动视频侧改为委托本函数,行为逐字不变(既有真身测试锁定)。
import {
  type FixedVoiceTarget,
  type RoleAudioAiMatchRequest,
  type RoleAudioAiMatchResult,
  type RoleImportance,
  assignAudioToRolesWithAi,
  buildRoleAudioAiMatchPrompt,
  buildRoleAudioCandidates,
  createNarratorVoiceTarget,
  parseRoleAudioAiMatchResult,
  planFixedRoleVoices,
} from "@/components/panels/assets/role-audio-auto-assign";
import { getStudioAssetsBridge } from "@/lib/bridge/studio-assets";
import { aiManager } from "@/lib/ai/ai-manager";
import { getTtsRuntimeBridge } from "@/lib/bridge/tts-runtime";
import { assertStoryboardSpeech } from "@/lib/studio/chapter-voiceover";
import { externalNarratorSpokenText } from "@/lib/comfyui/h3/h3-shot-prompt";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useTtsStore } from "@/stores/tts/tts-store";
import type { StoryboardItem } from "@/types/studio";
import type { StudioAssetSummary } from "@/types/studio-assets";
import type { TtsSpeakerId, VoiceProfile } from "@/types/tts";

/** 声线档案自动建档/绑定(章自动视频 ensureFixedVoiceProfiles 同源):
 *  逐章角色实体→speaker→FixedVoiceTarget→候选(素材+音频资产)→本地打分+AI 语义
 *  复核→缺绑定建档/同名复用重绑→落 useTtsStore→回解析后的 profiles。
 *  projectId=写回目标项目(assertProjectStillActive 由宿主注入语义:章自动视频=
 *  防项目切换;分镜出视频=no-op)。 */
export async function ensureFixedSpeakerProfiles(input: {
  projectId: string;
  episodeId: string;
  storyboards: StoryboardItem[];
  assertProjectStillActive: () => void;
}): Promise<Partial<Record<TtsSpeakerId, VoiceProfile>>> {
  const { projectId, episodeId, storyboards, assertProjectStillActive } = input;
  assertProjectStillActive();
  for (const storyboard of storyboards) {
    assertStoryboardSpeech(storyboard.speechMode === "none" ? storyboard : { speechMode: storyboard.speechMode });
  }
  const spokenStoryboards = storyboards.filter((storyboard) => storyboard.speechMode !== "none");
  if (storyboards.length > 0 && spokenStoryboards.length === 0) return {};
  const studioAssets = getStudioAssetsBridge();
  if (!studioAssets?.list) {
    throw new Error("素材读取接口仅在桌面应用中可用");
  }
  const ttsRuntime = getTtsRuntimeBridge();
  if (!ttsRuntime?.resolveReferenceAudioPath) {
    throw new Error("固定音色文件校验接口不可用");
  }
  const store = useStudioStore.getState();
  const batch = store.entityExtractions.find(
    (item) => item.episodeId === episodeId,
  );
  if (!batch) throw new Error(`${episodeId} 缺少角色实体`);
  const characterById = new Map(
    batch.characters.map((character) => [character.characterId, character]),
  );
  const speakerIds = [
    ...new Set(
      spokenStoryboards
        .flatMap((storyboard) => storyboard.mediaRef?.kind === "video" ? (externalNarratorSpokenText(storyboard.lines, storyboard.ttsSpokenText ?? "").trim() ? ["narrator" as const] : []) : storyboard.speechUtterances?.map(part => part.speakerId) ?? [storyboard.speakerId])
        .filter((speakerId): speakerId is TtsSpeakerId => Boolean(speakerId)),
    ),
  ];
  const targets: FixedVoiceTarget[] = speakerIds.map((speakerId) => {
    if (speakerId === "narrator") return createNarratorVoiceTarget();
    const characterId = speakerId.slice("character:".length);
    const character = characterById.get(characterId);
    if (!character) {
      throw new Error(`speaker ${speakerId} 缺少角色实体`);
    }
    const role: StudioAssetSummary = {
      id: characterId,
      source: "manying-local",
      type: "role",
      name: character.name,
      description: character.note || "",
      setting: character.note || "",
    };
    return { speakerId, role };
  });

  const audioAssets = await studioAssets.list({
    type: "audio",
    limit: 9999,
  });
  assertProjectStillActive();
  useTtsStore.getState().setActiveProjectId(projectId);
  const ttsState = useTtsStore.getState();
  // 配音分层（用户策略）：主角（实体 importance=protagonist）优先挑最佳
  // 片段；NPC 允许复用配角音色。未标记角色按 supporting。
  const importanceByRoleId: Record<string, RoleImportance> = {};
  for (const character of batch?.characters ?? []) {
    if (character.importance) importanceByRoleId[character.characterId] = character.importance;
  }
  const plan = await planFixedRoleVoices({
    targets,
    candidates: buildRoleAudioCandidates(
      store.materials,
      audioAssets.items ?? [],
    ),
    narratorVoiceFamily: useStudioStore.getState().workflowConfig.narratorVoiceFamily,
    importanceByRoleId,
    // AI 精选接线：本地打分初选 + AI 语义复核（失败回落初选，不阻塞）。
    assignUnbound: (unboundRoles, candidates, options) =>
      assignAudioToRolesWithAi(unboundRoles, candidates, {
        match: async (request: RoleAudioAiMatchRequest): Promise<RoleAudioAiMatchResult | null> => {
          try {
            const result = await aiManager.text({
              binding: { agent: "universalAi" },
              messages: [
                { role: "system", content: "你是配音导演，只输出严格 JSON。" },
                { role: "user", content: buildRoleAudioAiMatchPrompt(request) },
              ],
              temperature: 0.2,
            });
            if (!result.success || !result.text) return null;
            return parseRoleAudioAiMatchResult(result.text);
          } catch {
            return null;
          }
        },
        importanceByRoleId: options?.importanceByRoleId,
      }),
    bindings: ttsState.projects[projectId]?.bindings ?? {},
    voiceProfiles: ttsState.voiceProfiles,
    resolveReferenceAudioPath: (audioPath) =>
      ttsRuntime.resolveReferenceAudioPath(audioPath),
  });
  if (plan.errors.length > 0) {
    throw new Error(plan.errors.map((item) => item.message).join("；"));
  }
  assertProjectStillActive();
  for (const item of plan.created) {
    const profile = useTtsStore
      .getState()
      .createVoiceProfile(item.draft.profile);
    useTtsStore.getState().bindSpeaker({
      ...item.draft.binding,
      profileId: profile.id,
    });
  }
  // 同名角色跨 id 复用：直接绑定既有 profile（不重复建档），声音保持固定。
  for (const item of plan.rebound) {
    useTtsStore.getState().bindSpeaker(item.binding);
  }
  const resolvedState = useTtsStore.getState();
  const bindings = resolvedState.projects[projectId]?.bindings ?? {};
  const profiles: Partial<Record<TtsSpeakerId, VoiceProfile>> = {};
  for (const speakerId of speakerIds) {
    const binding = bindings[speakerId];
    const profile = binding
      ? resolvedState.voiceProfiles[binding.profileId]
      : undefined;
    if (!profile) throw new Error(`speaker ${speakerId} 缺少固定 profile`);
    profiles[speakerId] = profile;
  }
  return profiles;
}
