// 发车前的扩写两道(1209)——批处理文件(runStoryboardH3ShotVideoStep)组装出片图之前调这一件。
//   第一道(用户令「发车前查扩写器权重,缺就按关态发车并提示」):扩写开时先问引擎有没有扩写器权重,缺就按
//     扩写关发车并留痕;问不出来时照旧按开态发车(见 h3-prompt-extender-preflight.ts)。
//   第二道(用户令「分段线也接扩写」):走分段线(一镜到底-分段)而扩写开时,先发一张「只扩写不出片」的图,
//     拿到整镜扩写稿后按分段计划拼回标签行,再组装出片图(见 h3-multiseg-prompt-extender.ts)。扩写单失败这一镜
//     就失败(与三采线扩写段失败同处置);扩写稿用不了则整镜退回原文出片,原因交调用方在落账之后留痕。
// 收在这里、不写进批处理文件:那个文件已到行数硬门,它只改调用处。
import { requestComfyEngineFree, type ComfyExecuteJobReply } from "@/lib/comfyui/comfy/comfy-execute";

import { H3_WORKFLOW_RECIPES } from "./h3-workflow-recipes";
import { buildMultisegExpandGraph, MULTISEG_DRAFT_NODE_ID, resolveMultisegSegmentTexts } from "./h3-multiseg-prompt-extender";
import { buildShotH3MultisegApiWorkflow, type ShotH3MultisegApiWorkflowResult } from "./h3-multiseg-video-workflow";
import type { PeFallbackCause } from "./h3-prompt-extender";
import { withPromptExtendPreflight } from "./h3-prompt-extender-preflight";
import { buildShotH3ApiWorkflowForRecipe, resolveSancaiStageTimeoutS, type ShotH3ApiWorkflowResult } from "./h3-shot-video-workflow";

/** 组装入参:照配方分派组装器的形参(发车链原样把组装入参传进来,不另写一份字段表)。 */
export type PromptExtendDispatchInput = Parameters<typeof buildShotH3ApiWorkflowForRecipe>[1];

/** 调用方给的两样:这一镜的镜序与「是否在批量里」(留痕按入口分);「发一张图给引擎、等到出结果」的真身
 *  (批处理文件的 executeShotWorkflow——提交后即登记 job 号,批量硬取消靠它追踪)。 */
export interface PromptExtendDispatchDeps {
  shotIndex: number;
  batchRunning: boolean;
  execute: (job: {
    apiGraph: Record<string, { class_type: string; inputs: Record<string, unknown> }>;
    images: Array<{ key: string; name: string; b64: string }>;
    timeoutS: number;
  }) => Promise<{ result: Pick<NonNullable<ComfyExecuteJobReply["result"]>, "texts"> }>;
}

/** 这条配方用不用得上扩写器:三采两段(出片图里带扩写器加载器)与分段线(整镜扩写在第二道)用得上;
 *  其余(旧单段线、参考图线)没有扩写节点,扩写开关对它们不起作用。 */
export function expansionAppliesTo(recipeId: string): boolean {
  const mode = H3_WORKFLOW_RECIPES.find((item) => item.id === recipeId)?.inputMode;
  return mode === "sancai-r2v" || mode === "sancai-i2v" || mode === "multiseg";
}

/** 组装这一镜的出片图(发车前的扩写两道做完之后的那个结果)。
 *  promptFellBack:这一镜最终用的是原提示词及其原因(null = 用的是扩写稿)——留痕由调用方在落账之后给(没出片的镜不算)。 */
export async function assembleShotH3ForDispatch(
  recipeId: string,
  input: PromptExtendDispatchInput,
  deps: PromptExtendDispatchDeps,
): Promise<{ assembled: ShotH3ApiWorkflowResult; promptFellBack: PeFallbackCause | null }> {
  // 第一道:权重预检(扩写关时不问;没有扩写段的配方也不问)
  const ready = await withPromptExtendPreflight(input, deps.shotIndex, deps.batchRunning, expansionAppliesTo(recipeId));
  let assembled: ShotH3ApiWorkflowResult = buildShotH3ApiWorkflowForRecipe(recipeId, ready);
  // 第二道只对分段线做:三采线的扩写段在它自己的段A 图里
  const plan = (assembled as Partial<ShotH3MultisegApiWorkflowResult>).multisegPrompt;
  if (ready.promptExtend !== true || !plan || !ready.firstFrameB64) return { assembled, promptFellBack: null };

  const imageName = String(assembled.apiGraph["9"]?.inputs.image ?? "");
  // 只扩写的这一单:超时预算与三采线扩写开的段A 相同(冷装权重 + 最长一单写崩的余量)
  const { result } = await deps.execute({
    apiGraph: buildMultisegExpandGraph(plan, imageName),
    images: [{ key: "1.image", name: imageName, b64: ready.firstFrameB64 }],
    timeoutS: resolveSancaiStageTimeoutS(true).stageA,
  });
  // 卸扩写器权重(12 GB 上下):出片图要装整镜 H3 全家桶(与三采两段之间的 /free 同理;发后即忘)
  await requestComfyEngineFree();
  const draft = result.texts?.find((item) => item.nodeId === MULTISEG_DRAFT_NODE_ID)?.text ?? "";
  const { texts, fellBack } = resolveMultisegSegmentTexts(draft, plan);
  // 走到这里配方已知是分段线:直接调分段组装器重新组装(换成扩写后的各段正文)
  assembled = buildShotH3MultisegApiWorkflow({ ...ready, segmentTexts: texts });
  return { assembled, promptFellBack: fellBack ? (draft.trim() ? "mismatch" : "empty") : null };
}
