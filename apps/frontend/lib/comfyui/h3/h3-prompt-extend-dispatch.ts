// 发车前的扩写三道(1209;1210 改口径)——批处理文件(runStoryboardH3ShotVideoStep)组装出片图之前调这一件。
//   第一道(用户令「发车前查扩写器权重,缺就按关态发车并提示」):扩写开时先问引擎有没有扩写器权重,缺就按
//     扩写关发车并留痕;问不出来时照旧按开态发车(见 h3-prompt-extender-preflight.ts)。
//   第二道(1210 用户令「扩写出现空稿时,立即暂停执行」):三采线扩写开时,先发一张「只扩写不出片」的图,拿到稿子再
//     决定出不出片——空稿就停在这一镜、不发车;不空才把稿子装回段A 图(见 h3-sancai-prompt-extender.ts)。
//     此前扩写就在段A 图里,空稿时图自己换成原提示词接着出片,整单跑完 App 才读得到信号。
//   第三道(用户令「分段线也接扩写」):走分段线(一镜到底-分段)而扩写开时,先发一张「只扩写不出片」的图,拿到整镜
//     扩写稿后按分段计划拼回标签行,再组装出片图(见 h3-multiseg-prompt-extender.ts)。扩写单失败这一镜就失败;
//     空稿同样停在这一镜;稿子与分段计划对不上则整镜退回原文出片,原因交调用方在落账之后留痕。
// 收在这里、不写进批处理文件:那个文件已到行数硬门,它只改调用处。
import { requestComfyEngineFree, type ComfyExecuteJobReply } from "@/lib/comfyui/comfy/comfy-execute";

import { H3_WORKFLOW_RECIPES } from "./h3-workflow-recipes";
import { buildMultisegExpandGraph, MULTISEG_DRAFT_NODE_ID, resolveMultisegSegmentTexts } from "./h3-multiseg-prompt-extender";
import { buildShotH3MultisegApiWorkflow, type ShotH3MultisegApiWorkflowResult } from "./h3-multiseg-video-workflow";
import { buildSancaiExpandGraph, injectSancaiExpandedDraft, SANCAI_DRAFT_NODE_ID, SANCAI_EMPTY_NODE_ID } from "./h3-sancai-prompt-extender";
import { withPromptExtendPreflight } from "./h3-prompt-extender-preflight";
import { pauseForEmptyDraft, type PausedShotKey } from "./h3-prompt-fallback-note";
import {
  buildShotH3ApiWorkflowForRecipe,
  resolveSancaiStageTimeoutS,
  type ShotH3ApiWorkflowResult,
  type ShotH3SancaiApiWorkflowResult,
} from "./h3-shot-video-workflow";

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

/** 这条配方用不用得上扩写器:三采两段(组装出的出片图里带扩写器加载器,发车前拆出去单独跑)与分段线(整镜扩写在
 *  第三道)用得上;其余(旧单段线、参考图线)没有扩写节点,扩写开关对它们不起作用。 */
export function expansionAppliesTo(recipeId: string): boolean {
  const mode = H3_WORKFLOW_RECIPES.find((item) => item.id === recipeId)?.inputMode;
  return mode === "sancai-r2v" || mode === "sancai-i2v" || mode === "multiseg";
}

/** 三采线(扩写开):先发一张只扩写不出的图,卸掉扩写器权重,读稿。空稿就停(抛错,不发车);不空把稿装回段A 图。 */
async function expandSancaiDraftFirst(
  sancai: ShotH3SancaiApiWorkflowResult,
  shotKey: PausedShotKey,
  deps: PromptExtendDispatchDeps,
): Promise<ShotH3SancaiApiWorkflowResult> {
  const expandGraph = buildSancaiExpandGraph(sancai.apiGraph);
  // 只扩写的这一单只带得到稿子那几个加载节点要的图:配音参考(1005.audio)不在只扩写的图里,不能跟着上传
  // (sidecar 对不在图里的注入点直接拒单)。超时预算与此前「扩写开的段A」相同(冷装权重 + 最长一单写崩的余量)
  const { result } = await deps.execute({
    apiGraph: expandGraph,
    images: sancai.images.filter((image) => image.key.split(".")[0]! in expandGraph),
    timeoutS: resolveSancaiStageTimeoutS(true).stageA,
  });
  // 卸扩写器权重(12 GB 上下):出片图要装整镜 H3 全家桶(与三采两段之间的 /free 同理;发后即忘)
  await requestComfyEngineFree();
  const read = (nodeId: string) => result.texts?.find((item) => item.nodeId === nodeId)?.text;
  const draft = read(SANCAI_DRAFT_NODE_ID);
  // 空稿的判据 = 回执里读不到稿子或稿子只有空白,或引擎自己的「空稿比对」节点说 True(判空看的是引擎那个节点;
  // 读不到稿、或它说是空的,就不能拿去出片)
  if (!draft?.trim() || read(SANCAI_EMPTY_NODE_ID)?.trim() === "True") throw pauseForEmptyDraft(shotKey, deps.batchRunning);
  return { ...sancai, apiGraph: injectSancaiExpandedDraft(sancai.apiGraph, draft) };
}

/** 组装这一镜的出片图(发车前的扩写三道做完之后的那个结果)。
 *  promptFellBack:这一镜最终用的是原提示词(true;分段线的扩写稿与分段计划对不上)——留痕由调用方在落账之后给
 *  (没出片的镜不算)。空稿不在这里面:拿到空稿的那一步就抛 PeEmptyDraftPausedError,这一镜不发车。 */
export async function assembleShotH3ForDispatch(
  recipeId: string,
  input: PromptExtendDispatchInput,
  deps: PromptExtendDispatchDeps,
): Promise<{ assembled: ShotH3ApiWorkflowResult; promptFellBack: boolean }> {
  // 第一道:权重预检(扩写关时不问;没有扩写段的配方也不问)
  const ready = await withPromptExtendPreflight(input, deps.shotIndex, deps.batchRunning, expansionAppliesTo(recipeId));
  let assembled: ShotH3ApiWorkflowResult = buildShotH3ApiWorkflowForRecipe(recipeId, ready);
  if (ready.promptExtend !== true) return { assembled, promptFellBack: false };
  // 停住时写日志要认镜:镜序、镜号、章号(章号 = 发车链给的 chapterId)
  const shotKey: PausedShotKey = { index: deps.shotIndex, id: input.shot.id, episodeId: input.chapterId };
  // 第二道只对三采线做:扩写先单独跑一单,空稿就停;不空才把稿子装回段A 图
  const sancai = (assembled as Partial<ShotH3SancaiApiWorkflowResult>).stageBGraph
    ? (assembled as ShotH3SancaiApiWorkflowResult)
    : null;
  if (sancai) return { assembled: await expandSancaiDraftFirst(sancai, shotKey, deps), promptFellBack: false };
  // 第三道只对分段线做:整镜只扩写一次,拿到稿后按分段计划拼回标签行
  const plan = (assembled as Partial<ShotH3MultisegApiWorkflowResult>).multisegPrompt;
  if (!plan || !ready.firstFrameB64) return { assembled, promptFellBack: false };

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
  if (!draft.trim()) throw pauseForEmptyDraft(shotKey, deps.batchRunning); // 空稿即停(1210):不再退回原文出片
  // 走到这里配方已知是分段线:直接调分段组装器重新组装(换成扩写后的各段正文)
  const { texts, fellBack } = resolveMultisegSegmentTexts(draft, plan);
  assembled = buildShotH3MultisegApiWorkflow({ ...ready, segmentTexts: texts });
  return { assembled, promptFellBack: fellBack };
}
