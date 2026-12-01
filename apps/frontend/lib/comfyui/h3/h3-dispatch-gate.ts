// 12-01 台词通道任务 R5/R7/D4/D8:出视频派发门判据(入口级,图片人审门同范式:
// 判据真源一处、每个出视频入口必调、新入口不调=bug)。空数组=放行。
// 判据①(D8):张嘴+画外角色声同镜=拒绝——三档混音无法兼顾,库内 0 镜,
// 给出路(拆镜/改写为旁白),不造第四档;判据②(R5/D7):英译物料缺失或过期
// =拒绝,不静默回落中文(F-17 首章 42% 镜带乱序旁白,拦住优于出废片)。
import type { StoryboardItem } from "@/types/studio";
import { shotDialogueChannels } from "./h3-shot-prompt";
import { resolveShotH3DescEn } from "./h3-desc-en";

export type H3DispatchGateShot = Pick<
  StoryboardItem,
  "id" | "index" | "lines" | "videoDesc" | "prompt" | "shotSemantics" | "h3DescEn"
>;

/** 出视频派发门(纯函数,不抛错):两判据的 issue 文案清单,空数组=放行。
 *  错误文案逐字见 design「h3-dispatch-gate.ts」节;入口用法:issues 非空即
 *  以 issues[0] 拒派(批量=计失败进既有失败分类,画布直开=toast 后 return)。 */
export function storyboardH3DispatchIssues(shot: H3DispatchGateShot): string[] {
  const issues: string[] = [];
  const label = `S${String(shot.index).padStart(2, "0")}`;
  const channels = shotDialogueChannels(shot.lines);
  if (channels.on > 0 && channels.offscreen > 0) {
    issues.push(
      `镜头 ${label} 同时有张嘴台词和画外角色声(${channels.on + channels.offscreen} 行),成片混音无法兼顾——请把画外句拆到单独一镜,或改写为「旁白：」/ 内心独白记法「角色名（OS、情绪）：」后重试`,
    );
  }
  if (!resolveShotH3DescEn(shot)) {
    issues.push(
      `镜头 ${label} 缺英文画面描述(片内会把中文描述念成旁白)——自动翻译未成功,请确认已配置文本模型后重试,或在该镜的 JSON 里手填 h3DescEn`,
    );
  }
  return issues;
}
