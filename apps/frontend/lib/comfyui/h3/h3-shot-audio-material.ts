// 1130 单镜音频参考物料 resolver(T4 物料自动配置管线第 4 段,任务档 design.md
// §物料自动配置管线):纯函数+依赖注入(指纹解析/文件读取/缺档生成全注入,零
// store/bridge 直依赖)。规则:张嘴镜(dialogueAudioPolicy=full)→复用该镜
// shotAudioBindings 里 role="voice" 且 ttsInputFingerprint=当前台词指纹(与
// storyboard-tts-runner createStoryboardTtsInputFingerprint 同源)的最新 binding
// →读其 source 文件 b64 组 audioRef{name,b64};缺档→注入的 generate 依赖生成
// (缺省无生成依赖=回退现状+标注);画外镜→undefined+标注(旁白走既有 mixed 档
// 路由,不进引擎 AudioLock——prd R4/AC3)。任何失败路径都带 sourceNote 标注
// 回调上抛(禁静默吞,design 失败语义)。
import { dialogueAudioPolicy } from "./h3-shot-prompt";
import type { ProjectMediaReference, RemotionShotAudioBindingV2 } from "@/types/remotion-workspace";
import { assertStoryboardSpeech, type StoryboardSpeechValidationInput } from "@/lib/studio/chapter-voiceover";

/** 音频物料解析结果:audioRef 有值=喂组装器 ShotH3SancaiApiWorkflowInput.audioRef
 *  (段A/二采 AudioLock 注入,T2 injectSancaiAudioRef);undefined=回退现状片内声。 */
export interface ShotAudioRefMaterial {
  audioRef?: { name: string; b64: string };
  /** 物料来源标注(批量报告列):复用/新生成/画外镜回退/缺档回退/解析失败回退 */
  sourceNote: string;
}

export interface ResolveShotAudioRefMaterialInput {
  shot: {
    id: string;
    outputVersion?: number;
    shotAudioBindings?: RemotionShotAudioBindingV2[];
  } & StoryboardSpeechValidationInput;
  /** 当前台词指纹(注入;hook 侧走既有 createStoryboardTtsInputFingerprint 管线) */
  resolveInputFingerprint: () => Promise<string>;
  /** 读 binding source 文件 b64(注入;hook 侧 buildProjectFileUrl+comfyImageUrlToB64) */
  readSourceB64: (source: ProjectMediaReference) => Promise<string>;
  /** 缺档/指纹过期生成(注入;既有 TTS runner 依赖。缺省=无生成能力,缺档回退+标注) */
  generate?: () => Promise<RemotionShotAudioBindingV2>;
}

/** 上传文件名(ASCII 净化:引擎 /upload/image 按文件名落 input 目录,配音产物
 *  可能为中文名如「台词.wav」,非 ASCII 名直进引擎属 T1/T5 实弹未定项——统一
 *  按 shotId 转写,规避该未定面;评审③修:复用/新生成两路同款)。 */
export function audioRefFileName(shotId: string): string {
  const ascii = shotId.replace(/[^a-zA-Z0-9_-]/g, "-");
  return `h3-ref-${ascii || "shot"}.wav`;
}

/** 复用判定 shotRevision 口径=runner 同源(Math.max(1, outputVersion ?? 1),
 *  storyboard-tts-runner.ts:237/:503)——revision 漂移的旧 binding 不复用。 */
function voiceBindingsForRevision(
  shot: ResolveShotAudioRefMaterialInput["shot"],
): RemotionShotAudioBindingV2[] {
  const shotRevision = Math.max(1, shot.outputVersion ?? 1);
  return (shot.shotAudioBindings ?? []).filter(
    (binding) => binding.role === "voice" && binding.shotRevision === shotRevision,
  );
}

export async function resolveShotAudioRefMaterial(
  input: ResolveShotAudioRefMaterialInput,
): Promise<ShotAudioRefMaterial> {
  const { shot } = input;
  assertStoryboardSpeech(shot.speechMode === "none" ? shot : { speechMode: shot.speechMode });
  if (shot.speechMode === "none") return { sourceNote: "显式无有词声：保留场景声音，不使用配音参考" };
  // 画外镜:旁白不进引擎 AudioLock(AC3 实证 AudioLock 会驱口型),走既有 mixed 档
  if (dialogueAudioPolicy(shot.lines) !== "full") {
    return {
      sourceNote: `画外镜回退现状片内声(旁白走既有 mixed 档路由,不进引擎 AudioLock)`,
    };
  }
  const voiceBindings = voiceBindingsForRevision(shot);
  try {
    const fingerprint = await input.resolveInputFingerprint();
    const matched = voiceBindings.filter((binding) => binding.ttsInputFingerprint === fingerprint);
    if (matched.length > 0) {
      // 最新=数组序最后一条(runner 顺序追加)
      const binding = matched[matched.length - 1]!;
      const b64 = await input.readSourceB64(binding.source);
      return {
        audioRef: { name: audioRefFileName(binding.shotId), b64 },
        sourceNote: "复用既有配音(台词指纹匹配)",
      };
    }
    // 指纹不匹配=台词已变需重合成;零 binding=缺档。两者都走注入的生成依赖。
    if (input.generate) {
      const binding = await input.generate();
      const b64 = await input.readSourceB64(binding.source);
      return {
        audioRef: { name: audioRefFileName(binding.shotId), b64 },
        sourceNote: voiceBindings.length > 0
          ? "新生成配音(台词指纹不匹配,按当前台词重合成)"
          : "新生成配音(缺配音档,走 TTS runner 生成)",
      };
    }
    return {
      sourceNote: voiceBindings.length > 0
        ? "台词已变(配音指纹不匹配)需重合成:回退现状片内声(本轮缺生成依赖)"
        : "缺该镜配音档需经 TTS runner 生成:回退现状片内声(本轮缺生成依赖)",
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { sourceNote: `音频物料解析失败回退现状片内声:${reason}` };
  }
}
