import type { RemotionShotDefinitionV2 } from "@/types/remotion-workspace";
import type { StoryboardItem } from "@/types/studio";
import { buildProjectFileUrl } from "@/lib/upscale/project-file-url";
import { assertStoryboardSpeech } from "../chapter-voiceover";

export type ShotPlanIssue = {
  code: string;
  path: string;
  message: string;
};

export function issue(issues: ShotPlanIssue[], path: string, message: string, code = "shot-plan.invalid"): void {
  issues.push({ code, path, message });
}

export function requiresDialogueAudio(storyboard: StoryboardItem): boolean {
  if (storyboard.speechMode === "none") return false;
  return [storyboard.ttsSpokenText, storyboard.line, storyboard.lines]
    .some((value) => {
      const text = value?.trim();
      return Boolean(text && !/^(无|无台词|无对白)$/i.test(text));
    });
}

export function validateShotSpeech(
  speechMode: StoryboardItem["speechMode"],
  shot: RemotionShotDefinitionV2,
  issues: ShotPlanIssue[],
): void {
  try {
    assertStoryboardSpeech({ speechMode });
    if (speechMode === "none") {
      assertStoryboardSpeech({ speechMode, shotAudioBindings: shot.audioBindings });
      if (shot.subtitleText?.trim()) throw new Error("显式无有词声分镜与字幕矛盾");
    }
  } catch (error) {
    issue(issues, "$.speechMode", error instanceof Error ? error.message : "声音合同无效", "speech.invalid");
  }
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

export function validateStoryboardAudioReference(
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

export function validateStoryboardTtsBinding(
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
