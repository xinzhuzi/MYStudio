// 发车前查扩写器权重(1209 用户令「发车前查扩写器权重,缺就按关态发车并提示」)。
// 引擎提交时会校验每一个连着的加载器:权重不在盘上,扩写开的整单被拒。所以扩写开时先问引擎有没有这份权重,
// 没有就按关态发车(App 关态整段摘除扩写段,不受缺权重影响)并提示。问不出来时(引擎不在线、清单读不到、
// 清单可能被截断)照旧按开态发车,不拦——宁可让引擎照常报错,也不凭一次读失败就把用户打开的扩写关掉。
//
// 怎么问:引擎自己的节点清单——/object_info/CLIPLoader 的 clip_name 选项就是引擎盘上真实的文本编码器列表。
// 经 sidecar 的 GET /comfy/engine/object-info?class=CLIPLoader 转发,与 /comfy/execute 用的是同一个引擎地址
// (本机,或设置里配的远端)。sidecar 对超过 500 项的选项清单做截断(缺省值不截),所以清单到了 500 项、
// 且权重不在里面时不下「缺」的结论。
import { comfySidecarJson } from "@/lib/comfyui/comfy/comfy-execute";
import apiTemplateJson from "./templates/h3-single-shot-template.api.json";

import { notePeWeightMissing } from "./h3-prompt-fallback-note";

/** 扩写器权重的件名:取自发车模板里加载器节点 6021 的 clip_name(模板是单一出处,不另写一份)。 */
export const PE_WEIGHT = String((apiTemplateJson as Record<string, { inputs?: { clip_name?: unknown } }>)["6021"]?.inputs?.clip_name ?? "");

/** sidecar 给选项清单设的截断上限(与后端 OBJECT_INFO_MAX_OPTIONS 同值;到了这个数的清单可能被截过)。 */
const OPTIONS_TRIM_LIMIT = 500;

export type PeWeightCheck =
  | { state: "present" | "missing"; weight: string }
  | { state: "unknown"; weight: string; reason: string };

/** 问引擎有没有扩写器权重。present / missing = 问到了;unknown = 没问出来,调用方按原样发车。 */
export async function checkPeWeightOnEngine(): Promise<PeWeightCheck> {
  if (!PE_WEIGHT) return { state: "unknown", weight: "", reason: "发车模板的节点 6021 没写 clip_name" };
  let reply: unknown;
  try {
    reply = await comfySidecarJson<unknown>("GET", "/comfy/engine/object-info", { query: { class: "CLIPLoader" }, timeoutMs: 10_000 });
  } catch (error) {
    return { state: "unknown", weight: PE_WEIGHT, reason: error instanceof Error ? error.message : String(error) };
  }
  const clips = clipNames(reply);
  if (!clips) return { state: "unknown", weight: PE_WEIGHT, reason: "引擎不在线,或没读到 CLIPLoader 的选项清单" };
  if (clips.includes(PE_WEIGHT)) return { state: "present", weight: PE_WEIGHT };
  if (clips.length >= OPTIONS_TRIM_LIMIT) return { state: "unknown", weight: PE_WEIGHT, reason: `选项清单到了截断上限(${clips.length} 项),权重可能被截掉` };
  return { state: "missing", weight: PE_WEIGHT };
}

function clipNames(reply: unknown): string[] | null {
  const detail = (reply as { detail?: { input?: { required?: { clip_name?: unknown } } } } | null)?.detail;
  const spec = detail?.input?.required?.clip_name;
  const options = Array.isArray(spec) ? spec[0] : null;
  return Array.isArray(options) && options.every((item) => typeof item === "string") ? options : null;
}

/** 发车前的这一道:扩写关(或不传)时原样返回、不问引擎;扩写开时问一次,权重缺就返回扩写关的副本(原入参不改)
 *  并提示——批量进行中攒到批末一次提示,单镜当场提示(照空稿回退留痕的做法,同一个 flush);问不出来或权重在时原样返回。
 *  expansionApplies = 这条配方带不带扩写段(三采两段与分段线带;旧单段线、参考图线没有扩写节点,扩写开关对它们本来
 *  就不起作用)——不带的配方不问、不提示:没有扩写段,谈不上「按扩写关出片」,提示反而误导。 */
export async function withPromptExtendPreflight<T extends { promptExtend?: boolean }>(
  input: T,
  shotIndex: number,
  batchRunning: boolean,
  expansionApplies = true,
): Promise<T> {
  if (input.promptExtend !== true || !expansionApplies) return input;
  const check = await checkPeWeightOnEngine();
  if (check.state !== "missing") return input;
  notePeWeightMissing(shotIndex, batchRunning, check.weight);
  return { ...input, promptExtend: false };
}
