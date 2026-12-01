// 12-01 台词通道任务 R4/R5(design「两个出视频入口」节):英译物料的生产依赖
// (defaultEnsureDeps)——translate=aiManager.text(应用内文本模型,universalAi
// 绑定,先例 fixed-voice-profiles.ts:110);persist=useStudioStore.updateStoryboard
// (h3DescEn 顶层字段,updateStoryboard 不剥、不进来源指纹)。放本件是为了让
// h3-desc-en.ts 保持纯依赖注入(不粘 store 与 aiManager),两出视频入口共用。
import { aiManager } from "@/lib/ai/ai-manager";
import {
  H3_DESC_EN_SYSTEM_PROMPT,
  h3DescEnSourceTexts,
  type EnsureShotH3DescEnDeps,
} from "@/lib/comfyui/h3/h3-desc-en";
import { useStudioStore } from "@/stores/studio/studio-store";

/** 生产依赖(两入口共用):translate 一次调用失败/空响应即抛(入口错误文案
 *  以「英文画面描述」开头,由 ensureShotH3DescEn 兜底包前缀);persist 落
 *  updateStoryboard,写库失败由 ensureShotH3DescEn 包「英文画面描述写入失败:」。 */
export function defaultEnsureDeps(): EnsureShotH3DescEnDeps {
  return {
    translate: async (shot) => {
      const source = h3DescEnSourceTexts(shot);
      const result = await aiManager.text({
        binding: { agent: "universalAi" },
        messages: [
          { role: "system", content: H3_DESC_EN_SYSTEM_PROMPT },
          // 1201 实弹 a-s12 追加:音效(sound)一并送译——仅旁白镜的音效中文会被模型当人声念出。
          { role: "user", content: `画面描述:${source.videoDesc}\n角色动作:${source.action || "(无)"}\n音效:${source.sound || "(无)"}` },
        ],
        temperature: 0.2,
      });
      if (!result.success || !result.text) {
        throw new Error(`英文画面描述翻译失败:${result.error || "空响应"}`);
      }
      return result.text;
    },
    persist: (shotId, value) => {
      useStudioStore.getState().updateStoryboard(shotId, { h3DescEn: value });
    },
  };
}
