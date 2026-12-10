// 三采线提示词扩写先行(1210;12-07-h3-gemma4-pe-graft 阶段十;用户令「扩写出现空稿时,立即暂停执行」)。
//
// 为什么拆:此前扩写节点就在出片的那一单(段A)里,扩写器写崩成空稿时,图里的「空稿回退」自己换成原提示词接着出片,
// 整单跑完(实测段A 1068 秒)App 才读得到信号。现在扩写开时先发一张「只扩写不出片」的图(与分段线同一个做法),
// 拿到稿子再决定出不出片:空稿就停,不空才把稿子装回段A 图出片。
//
// 怎么取:两张图都从组装好的段A 图里按连线原样取,不自造节点、不另抄一份模板——
//   · 只扩写的图 = 扩写节点与「空稿比对」节点 + 它们的全部上游(原文、说明模板、模板族与图数开关、首帧与参考图
//     加载、画幅与时长),末尾挂两个预览节点:一个读稿子,一个读「是不是空稿」;
//   · 装回稿子的出片图 = 段A 图里的扩写节点换成一个原样输出这段稿的字符串节点(下游连线一个不动),只为扩写服务、
//     如今没人引用的节点整段摘掉。「空稿比对 / 空稿回退 / 提示词选择」三个节点照旧留着:稿子不空,它们原样放行。
// 空稿的判据用引擎自己的比对节点(6036:扩写稿与空串比相等),App 这边不另写一份——出片图里放不放行看的就是它;
// 回执里读不到稿子也算空(这一道在发车链里判,见 h3-prompt-extend-dispatch.ts)。
// 本件只做纯装配;发图与编排见 h3-prompt-extend-dispatch.ts。
import { PE_NODE_IDS } from "./h3-prompt-extender";
import { getApiNode, type ApiGraph } from "./h3-workflow-shared";

/** 扩写节点(模板 6000 段;节点号见 h3-prompt-extender.ts 的 PE_NODE_IDS)。 */
const EXTENDER_NODE_ID = "6022";
/** 扩写器加载器:装回稿子后出片图不再需要扩写器。 */
const EXTENDER_LOADER_NODE_ID = "6021";
/** 「空稿比对」(StringCompare:扩写稿与空串比相等),真 = 空稿;出片图里「空稿回退」看的就是它。 */
const EMPTY_COMPARE_NODE_ID = "6036";

/** 只扩写的图里读稿子的预览节点号(本图自有;回执 texts 按号取)。 */
export const SANCAI_DRAFT_NODE_ID = "6039";
/** 只扩写的图里读「是不是空稿」的预览节点号(本图自有;文本 True = 空稿)。 */
export const SANCAI_EMPTY_NODE_ID = "6040";

function isLink(value: unknown): value is [string, number] {
  return Array.isArray(value) && value.length === 2 && typeof value[0] === "string";
}

/** roots 与它们按输入连线一路追到头的全部上游(含 roots 自己);连到图外的连线不计。 */
function upstreamOf(graph: ApiGraph, roots: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const visit = (id: string): void => {
    if (seen.has(id) || !graph[id]) return;
    seen.add(id);
    for (const value of Object.values(graph[id]!.inputs)) {
      if (isLink(value)) visit(value[0]);
    }
  };
  roots.forEach(visit);
  return seen;
}

/** 装回稿子后出片图仍要的扩写段节点:扩写节点本身(此时已是出稿的字符串节点)、「出不出扩写稿」的放行链
 *  (6031 开关 → 6032 提示词选择 → 6035 空稿回退 → 6036 空稿比对)与两个比对留痕(6037、6038)。
 *  扩写段的其余节点都是扩写器的输入侧,稿子到手后就没用了。 */
const KEEP_AFTER_INJECT: ReadonlySet<string> = new Set(["6022", "6031", "6032", "6035", "6036", "6037", "6038"]);

/** 只扩写不出片的图(见件头)。stageA = 组装好的段A 图,扩写开;原入参不改。 */
export function buildSancaiExpandGraph(stageA: ApiGraph): ApiGraph {
  getApiNode(stageA, EXTENDER_NODE_ID, "TextGenerateV2");
  getApiNode(stageA, EMPTY_COMPARE_NODE_ID, "StringCompare");
  const graph: ApiGraph = {};
  for (const id of upstreamOf(stageA, [EXTENDER_NODE_ID, EMPTY_COMPARE_NODE_ID])) {
    graph[id] = { class_type: stageA[id]!.class_type, inputs: JSON.parse(JSON.stringify(stageA[id]!.inputs)) as Record<string, unknown> };
  }
  for (const id of [SANCAI_DRAFT_NODE_ID, SANCAI_EMPTY_NODE_ID]) {
    if (id in stageA) throw new Error(`段A 图里已有节点 ${id},与只扩写图的预览节点号撞了`);
  }
  graph[SANCAI_DRAFT_NODE_ID] = { class_type: "PreviewAny", inputs: { source: [EXTENDER_NODE_ID, 0] } };
  graph[SANCAI_EMPTY_NODE_ID] = { class_type: "PreviewAny", inputs: { source: [EMPTY_COMPARE_NODE_ID, 0] } };
  return graph;
}

/** 把扩写稿装回段A 图(见件头)。空稿装不回去——发车链在拿到稿子的那一步就停了,走到这里说明调用方漏了那一道。 */
export function injectSancaiExpandedDraft(stageA: ApiGraph, draft: string): ApiGraph {
  if (!draft) throw new Error("提示词扩写:空稿装不回出片图");
  getApiNode(stageA, EXTENDER_NODE_ID, "TextGenerateV2");
  const graph: ApiGraph = JSON.parse(JSON.stringify(stageA));
  graph[EXTENDER_NODE_ID] = { class_type: "PrimitiveStringMultiline", inputs: { value: draft } };
  delete graph[EXTENDER_LOADER_NODE_ID];
  // 只为扩写服务、如今没人引用的节点逐轮摘掉(摘掉一个会放开它的上游,所以摘到不再有变化为止)。候选 = 扩写器的
  // 上游 + 扩写段里不留下的那些;首帧臂没有尾帧时图数开关那一支本来就不在扩写器的上游,但它同样是扩写器的输入侧。
  const expanderSide = new Set([...upstreamOf(stageA, [EXTENDER_NODE_ID]), ...PE_NODE_IDS.filter((id) => !KEEP_AFTER_INJECT.has(id))]);
  for (let removed = true; removed;) {
    removed = false;
    const referenced = new Set(
      Object.values(graph).flatMap((node) => Object.values(node.inputs).filter(isLink).map((link) => link[0])),
    );
    for (const id of expanderSide) {
      if (graph[id] && !referenced.has(id)) {
        delete graph[id];
        removed = true;
      }
    }
  }
  return graph;
}
