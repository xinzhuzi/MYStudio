import { ensureFixedSpeakerProfiles } from "@/components/panels/studio/fixed-voice-profiles";
import { getTtsRuntimeBridge } from "@/lib/bridge/tts-runtime";
import { comfyImageUrlToB64 } from "@/lib/comfyui/comfy/comfy-execute";
import { audioRefMinSeconds, padWavSilenceToSeconds } from "@/lib/comfyui/h3/h3-audio-ref-pad-silence";
import { resolveShotAudioRefMaterial } from "@/lib/comfyui/h3/h3-shot-audio-material";
import { logEvent } from "@/lib/diagnostics/logger";
import { createStoryboardTtsInputFingerprint, runStoryboardTtsGeneration } from "@/lib/studio/storyboard-tts-runner";
import { buildProjectFileUrl } from "@/lib/upscale/project-file-url";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useTtsStore } from "@/stores/tts/tts-store";
import type { StoryboardItem } from "@/types/studio";
import type { VoiceProfile, TtsSpeakerId } from "@/types/tts";

/** 声线档案解析(物料自动配置管线§第 2 段既有机制,零新机制):speakerId→
 *  useTtsStore 逐 project binding(speakerId→profileId)→voiceProfiles(同名角色
 *  跨 id 复用既有档案,声线恒定);utterance 镜(非 video mediaRef)逐说话人解析。
 *  缺绑定/缺档案=抛错(resolver 捕获后回退现状+标注,禁静默吞)。 */
function resolveShotVoiceProfiles(input: {
  shot: StoryboardItem;
  projectId: string;
}): { profile: VoiceProfile; profilesBySpeaker: Partial<Record<TtsSpeakerId, VoiceProfile>>; utteranceProfiles?: VoiceProfile[] } {
  const speakerId = input.shot.speakerId?.trim();
  if (!speakerId) throw new Error("分镜缺少 canonical speakerId(缺声线绑定)");
  const ttsStore = useTtsStore.getState();
  const resolveProfile = (id: string): VoiceProfile => {
    const binding = ttsStore.projects[input.projectId]?.bindings[id];
    const profile = binding ? ttsStore.voiceProfiles[binding.profileId] : undefined;
    if (!profile) throw new Error(`说话人 ${id} 缺声线绑定(缺 voice profile)`);
    return profile;
  };
  const profile = resolveProfile(speakerId);
  const utterances = input.shot.mediaRef?.kind !== "video" ? (input.shot.speechUtterances ?? []) : [];
  if (utterances.length === 0) {
    return { profile, profilesBySpeaker: { [speakerId]: profile }, utteranceProfiles: undefined };
  }
  const utteranceProfiles: VoiceProfile[] = [];
  const profilesBySpeaker: Partial<Record<TtsSpeakerId, VoiceProfile>> = { [speakerId]: profile };
  for (const part of utterances) {
    if (profilesBySpeaker[part.speakerId]) continue;
    const utteranceProfile = resolveProfile(part.speakerId);
    profilesBySpeaker[part.speakerId] = utteranceProfile;
    utteranceProfiles.push(utteranceProfile);
  }
  return { profile, profilesBySpeaker, utteranceProfiles };
}

/** 参考音色档案参考音频 SHA(桌面桥校验,runner defaultDependencies 同款;
 *  缺桥=抛错标注,不静默回退无 sha 指纹——防假匹配真档案产物)。 */
async function hashProfileReferenceAudioSha(profile: VoiceProfile): Promise<string | undefined> {
  if (!profile.referenceAudioPath) return undefined;
  const runtime = getTtsRuntimeBridge();
  const resolved = await runtime?.resolveReferenceAudioPath?.(profile.referenceAudioPath);
  if (!resolved) throw new Error(`参考音色文件不可读:${profile.referenceAudioPath}`);
  const evidence = await window.studioRenderer?.probeMedia?.(resolved);
  if (!evidence || !/^[a-f0-9]{64}$/.test(evidence.sha256)) {
    throw new Error(`参考音频 SHA 校验不可用或无效(档案 ${profile.id},仅桌面应用可用)`);
  }
  return evidence.sha256;
}

/** 声线档案→当前台词指纹(指纹=createStoryboardTtsInputFingerprint 同源
 *  runner:154;utterance 镜按 runner runOrderedSpeech 口径传 profiles+逐
 *  utterance 参考音频 SHA)。 */
async function resolveShotTtsInputFingerprint(input: {
  shot: StoryboardItem;
  projectId: string;
}): Promise<string> {
  const { profile, profilesBySpeaker, utteranceProfiles } = resolveShotVoiceProfiles(input);
  if (!utteranceProfiles || utteranceProfiles.length === 0) {
    return createStoryboardTtsInputFingerprint({
      projectId: input.projectId,
      chapterId: input.shot.episodeId,
      storyboard: input.shot,
      profile,
      referenceAudioSha256: await hashProfileReferenceAudioSha(profile),
    });
  }
  const utterances = input.shot.speechUtterances ?? [];
  const shaByProfileId = new Map<string, string | undefined>();
  for (const utteranceProfile of utteranceProfiles) {
    if (!shaByProfileId.has(utteranceProfile.id)) {
      shaByProfileId.set(utteranceProfile.id, await hashProfileReferenceAudioSha(utteranceProfile));
    }
  }
  const utteranceReferenceSha256s = await Promise.all(
    utterances.map((part) => Promise.resolve(shaByProfileId.get(profilesBySpeaker[part.speakerId]!.id))),
  );
  return createStoryboardTtsInputFingerprint({
    projectId: input.projectId,
    chapterId: input.shot.episodeId,
    storyboard: input.shot,
    profile,
    profiles: profilesBySpeaker,
    utteranceProfiles,
    utteranceReferenceSha256s,
  });
}

/** 音频参考驱动物料解析(管线§第 4 段派发处接线;评审②修:generate 腿接线):
 *  toggle 开→resolver 复用既有配音;缺档/台词指纹不匹配→经既有 runStoryboardTtsGeneration
 *  生成(canonical speakerId/口播文本/固定音色三要求由 runner 自校验,缺任一=抛错
 *  走 resolver catch 回退现状+标注);产物照 useChapterAutoVideoActions
 *  writeStoryboardAudio 口径持久化(保留非 voice binding+落 voice binding+ttsJob,
 *  后续轮指纹随台词改动自然复用/重合成)。 */
export async function resolveShotAudioRefMaterialForStep(input: {
  shot: StoryboardItem;
  projectId: string;
}): Promise<{ audioRef?: { name: string; b64: string }; sourceNote: string }> {
  return resolveShotAudioRefMaterial({
    shot: input.shot,
    resolveInputFingerprint: async () => {
      try {
        return await resolveShotTtsInputFingerprint({ shot: input.shot, projectId: input.projectId });
      } catch (error) {
        // AC9 第二例(独立评审第 2 轮 F1 修):缺声线绑定→走既有 AI 角色音色匹配
        // 建档流(章自动视频 ensureFixedVoiceProfiles 同一真源,落 useTtsStore)
        // 后重试解析;仅对「说话人缺绑定」重试(canonical speakerId 缺失/桌面桥
        // 缺失建不了档,重试无意义=原错误上抛→resolver catch 回退现状+标注)
        const message = error instanceof Error ? error.message : String(error);
        if (!/说话人 .+ 缺声线绑定/.test(message)) throw error;
        await ensureFixedSpeakerProfiles({
          projectId: input.projectId,
          episodeId: input.shot.episodeId,
          storyboards: [input.shot],
          assertProjectStillActive: () => {},
        });
        return resolveShotTtsInputFingerprint({ shot: input.shot, projectId: input.projectId });
      }
    },
    // 1210 配音短于片长=末尾补数字静音(引擎 AudioLock 对补零的潜变量解出嗡嗡声,见
    // h3-audio-ref-pad-silence.ts 文件头);不短或补不了=b64 原样
    readSourceB64: async (source) => {
      const b64 = await comfyImageUrlToB64(buildProjectFileUrl(source.projectId, source.relativePath));
      const minSeconds = audioRefMinSeconds(input.shot);
      const padded = padWavSilenceToSeconds(b64, minSeconds);
      if (padded.sourceSeconds !== undefined) {
        void logEvent({
          level: "info", category: "ai",
          message: "Storyboard H3 audio reference padded with silence",
          context: {
            projectId: input.projectId, shotId: input.shot.id,
            sourceSeconds: padded.sourceSeconds, minSeconds,
          },
        });
      }
      return padded.b64;
    },
    generate: async () => {
      const { profile, profilesBySpeaker, utteranceProfiles } = resolveShotVoiceProfiles({
        shot: input.shot,
        projectId: input.projectId,
      });
      const result = await runStoryboardTtsGeneration({
        projectId: input.projectId,
        chapterId: input.shot.episodeId,
        storyboard: input.shot,
        profile,
        profiles: profilesBySpeaker,
        utteranceProfiles,
        onJob: (ttsJob) => {
          useStudioStore.getState().updateStoryboard(input.shot.id, { ttsJob });
        },
      });
      const latest = useStudioStore.getState().storyboards.find((item) => item.id === input.shot.id) ?? input.shot;
      const retained = (latest.shotAudioBindings ?? []).filter((binding) => binding.role !== "voice");
      useStudioStore.getState().writeStoryboardAudio(input.shot.id, {
        audioRef: result.audioRef,
        shotAudioBindings: [...retained, result.shotAudioBinding],
        ttsJob: result.ttsJob,
        ttsGenerationId: result.generationId,
        ttsBackend: result.ttsBackend,
        ttsMocked: result.ttsMocked,
        ttsEmotionCapability: result.ttsEmotionCapability,
        ttsWarning: result.ttsWarning,
      });
      return result.shotAudioBinding;
    },
  });
}
