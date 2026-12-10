// 分段线提示词扩写(1209;12-07-h3-gemma4-pe-graft 阶段七):整镜只扩写一次,按多镜头标记切开,拼回标签行。
//
// 为什么这样接(1209 真引擎四个实验,证据在 .tmp/pe-closeout-1209/engine/ 的 exp_fire.py、exp2_fire.py、exp3_fire.py、
// exp4_fire.py 与各单稿子):
//   · 分段提示词原样交给扩写器不行:它只认「一段连续镜头 + 三个字段」的出稿格式,标签行「段N:{秒}秒」全被
//     吃掉,两段并成一段(实验一);
//   · 逐段独立扩写,无台词段被写坏:App 的分段正文里,无台词段是整镜描述原样重复 +「No dialogue」,扩写器把
//     这对矛盾调和成「一直在出声、嘴一直动、没有词」;而且每段各付一次扩写的时间(实验二,两段 10 分钟);
//   · 整镜只扩写一次,让它在分段点按它自己约定里的多镜头写法打「[Shot N] At 00:xx.xxx」标记:时间线由它通盘
//     安排,整镜只付一次扩写的时间(实验三);但不在标记行里写明「同一个连续镜头、不切」,它会在分段点写成
//     「切镜头」——写明了才对(实验四)。本件按这个接法做。
//
// 怎么接:扩写开且走分段线时,先发一张「只扩写不出片」的图(发车模板扩写段里「说明 → 扩写」那条链,同一个加载器、
// 同一份说明模板、同一张首帧),拿到扩写稿后取其中的镜头描述、按标记切成各段正文,再重新组装出片图——标签行、
// 秒数、声景仍按 App 的分段计划拼(见 h3-shot-prompt.ts 的 withMultisegSegmentTexts)。
// 在役分段工作流(一镜到底-分段.json)不动。
// 扩写稿用不了(标记与分段计划对不上、台词被改动、混进标签行)→ 整镜退回原文出片并留痕;空稿不退回——发车链在拿到
// 稿子的那一步就停(1210,见 h3-prompt-extend-dispatch.ts)。
// 本件只做纯装配与纯文本处理;发图与编排见 h3-prompt-extend-dispatch.ts。
import apiTemplateJson from "./templates/h3-single-shot-template.api.json";

import { MULTISEG_CONTINUATION_PREFIX, type H3MultisegPromptResult } from "./h3-shot-prompt";
import { MULTISEG_RESOLUTION_TIERS } from "./h3-multiseg-video-workflow";
import type { ApiGraph } from "./h3-workflow-shared";

const SINGLE_SHOT_API = apiTemplateJson as Record<string, { class_type: string; inputs: Record<string, unknown> }>;

/** 只扩写图里读扩写稿的预览节点号(本图自有;回执 texts 里按这个号取稿)。 */
export const MULTISEG_DRAFT_NODE_ID = "6039";
/** 分段线的出片画幅(取组装器的档位表,不另写一份;扩写器的说明里要报画幅)。 */
const [MULTISEG_WIDTH, MULTISEG_HEIGHT] = MULTISEG_RESOLUTION_TIERS["960p"];
/** 官方多镜头标记:[Shot N] At 00:xx.xxx(扩写器说明模板里约定的后继镜头写法,N ≥ 2;第 1 段的 [Shot 1] 不带时间)。 */
const SHOT_MARKER = /\[Shot (\d+)\] At (\d{2}:\d{2}\.\d{3}),?/g;

/** 该段在整镜里的起点秒(前面各段秒文本之和)。 */
function segmentStartSeconds(plan: H3MultisegPromptResult, index: number): number {
  return plan.segments.slice(0, index).reduce((sum, segment) => sum + Number(segment.secondsText), 0);
}

/** 秒 → 扩写器约定的时间写法(00:10.125)。 */
export function formatMultisegMarkerTime(seconds: number): string {
  const whole = Math.floor(seconds);
  const millis = Math.round((seconds - whole) * 1000);
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

/** 第 2 段起标记行里的引语:写明是同一个连续镜头、不切。不写这句,扩写器会在分段点写成「the camera cuts to …」
 *  (1209 实验三);分段线是同一个连续镜头靠上下文帧接下去的,出片提示词里不该出现「切」。写成结尾的附注不行——
 *  扩写器会把对齐行换成首尾帧格式、把时间取错(实验三的另一个变体);写进标记行才管用(实验四)。 */
const MULTISEG_CONTINUATION_LEAD = "the same continuous shot goes on without any cut: ";

/** 交给扩写器的整镜 raw_prompt:各段正文原样(App 分段组装器给的),只是第 2 段起把开头的「[Shot 1] 」换成
 *  多镜头标记——时间 = 该段在整镜里的起点,后面接「同一个连续镜头、不切」的引语。 */
export function buildMultisegExpandRawPrompt(plan: H3MultisegPromptResult): string {
  return plan.segments.map((segment, index) => (index === 0
    ? segment.text
    : `[Shot ${segment.index}] At ${formatMultisegMarkerTime(segmentStartSeconds(plan, index))}, ${MULTISEG_CONTINUATION_LEAD}${segment.text.slice("[Shot 1] ".length)}`
  )).join("\n\n");
}

/** 只扩写不出片的图:发车模板扩写段里「原文 → 去空白 → 画幅/时长 → 说明 → 扩写」那条链原样取出来(节点与模板
 *  逐键相同,只改接线与四处入参:首帧名、整镜 raw_prompt、整镜总帧、画幅),扩写节点只看首帧,末尾挂一个预览节点读稿。
 *  图里没有存盘节点、没有回写节点。 */
export function buildMultisegExpandGraph(plan: H3MultisegPromptResult, imageName: string): ApiGraph {
  const chain = ["1", "21", "51", "6002", "6003", "6004", "6005", "6006", "6021", "6022"];
  const graph: ApiGraph = {};
  for (const id of chain) {
    const node = SINGLE_SHOT_API[id];
    if (!node) throw new Error(`h3-single-shot-template.api.json drift: 提示词扩写节点 ${id} 缺失`);
    graph[id] = { class_type: node.class_type, inputs: JSON.parse(JSON.stringify(node.inputs)) as Record<string, unknown> };
  }
  graph["1"]!.inputs.image = imageName;
  graph["21"]!.inputs.value = buildMultisegExpandRawPrompt(plan);
  // 节点 51 原是「秒」,这里填整镜总帧(帧数才是分段计划的真值;节点 6005 把它折成两位小数秒写进说明)
  graph["51"]!.inputs.value = plan.segments.reduce((sum, segment) => sum + segment.frames, 0);
  graph["6005"]!.inputs["values.a"] = ["51", 0];
  for (const id of ["6003", "6004"]) {
    graph[id]!.inputs["values.a"] = MULTISEG_WIDTH;
    graph[id]!.inputs["values.b"] = MULTISEG_HEIGHT;
  }
  // 说明直取首帧族模板(单图 I2AV),不经模板族选择;扩写节点只接首帧
  const extender = graph["6022"]!;
  extender.inputs.prompt = ["6006", 0];
  extender.inputs["images.image1"] = ["1", 0];
  delete extender.inputs["images.image2"];
  delete extender.inputs["images.image3"];
  graph[MULTISEG_DRAFT_NODE_ID] = { class_type: "PreviewAny", inputs: { source: ["6022", 0] } };
  return graph;
}

/** 扩写稿里 integrated_multimodal_description 的正文;没有这个字段 = 空串。 */
export function extractExpandedDescription(draft: string): string {
  const match = /integrated_multimodal_description:\s*([\s\S]*?)(?:\n\s*overall_soundscape:|\n\s*non_diegetic_music:|$)/.exec(draft);
  return match ? match[1]!.trim() : "";
}

/** 分段计划里各段的台词块(<d>…</d> 原样),拼回前逐字核对用。 */
function plannedDialogueBlocks(plan: H3MultisegPromptResult): string[] {
  return plan.segments.flatMap((segment) => segment.text.match(/<d>[^<]*<\/d>/g) ?? []);
}

/** 把整镜扩写稿切成各段正文(每段仍以「[Shot 1] 」起头,非首段带承接语)。对不上 = null,调用方按整镜退回原文:
 *  标记数与分段数不符、段序或时间与分段计划不符、某段切出来是空的、台词块不逐字、正文里混进了标签行。 */
export function splitMultisegExpandedDraft(draft: string, plan: H3MultisegPromptResult): string[] | null {
  const description = extractExpandedDescription(draft);
  // 标签行出现在正文里都不行:行首(允许空白)「段 + 数字」是插件切标签认的写法,时长怎么写都算(只写 5s、全角冒号、
  // 空格代替冒号、不带时长都切);插件那边的正则是 Python 的,「\d」连全角数字也认,这里用 \p{Nd} 对齐。
  // 句子中间的是「段N:xx秒」。拼回去的段正文里不能再有标签,否则插件会多切出一段
  if (!description.startsWith("[Shot 1]") || /^[ \t]*段\p{Nd}+/mu.test(description) || /段\d+:[0-9.]+秒/.test(description)) return null;
  const marks = [...description.matchAll(SHOT_MARKER)].map((match) => ({ index: Number(match[1]), time: match[2]!, at: match.index!, length: match[0].length }));
  if (marks.length !== plan.segments.length - 1) return null;
  const planned = plan.segments.slice(1).map((segment, i) => ({ index: segment.index, time: formatMultisegMarkerTime(segmentStartSeconds(plan, i + 1)) }));
  if (marks.some((mark, i) => mark.index !== planned[i]!.index || mark.time !== planned[i]!.time)) return null;
  const parts = [
    description.slice("[Shot 1]".length, marks[0]?.at ?? description.length),
    ...marks.map((mark, i) => description.slice(mark.at + mark.length, marks[i + 1]?.at ?? description.length)),
  ].map((part) => part.replace(/^[\s,]+/, "").trim());
  if (parts.some((part) => !part)) return null;
  if (plannedDialogueBlocks(plan).some((block) => !description.includes(block))) return null;
  return parts.map((part, i) => (i === 0 || part.startsWith(MULTISEG_CONTINUATION_PREFIX)
    ? `[Shot 1] ${part}`
    : `[Shot 1] ${MULTISEG_CONTINUATION_PREFIX},${part}`));
}

/** 整镜扩写稿 → 各段正文;用不了就整镜退回 App 原文的各段正文。fellBack = 退回了(调用方留痕)。 */
export function resolveMultisegSegmentTexts(draft: string, plan: H3MultisegPromptResult): { texts: string[]; fellBack: boolean } {
  const texts = splitMultisegExpandedDraft(draft, plan);
  return texts ? { texts, fellBack: false } : { texts: plan.segments.map((segment) => segment.text), fellBack: true };
}
