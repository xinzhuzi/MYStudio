// 扩写相关的留痕(1209)。两种情形,同一个批末 flush:
// ① 空稿回退:扩写器偶发写崩成空稿(引擎照报成功,不报错),三采工作流自动改用原提示词出片——段A 回执的
//   「扩写状态」(PreviewAny 6038)读到 True 即是。提示词只靠 toast 数秒即逝,长批量跑完人不在场就读不到,所以
//   提示之外每镜落一条带镜序的日志。调用时机=该镜落账之后(三采第二段或回收失败的镜不算「已改用原提示词出片」),
//   见 use-storyboard-h3-video-batch.ts 的 runStoryboardH3ShotVideoStep 末尾。
// ② 缺权重按关态出片:发车前查到引擎上没有扩写器权重,这一镜改按扩写关发车(见 h3-prompt-extender-preflight.ts)。
//   发生在发车之前,不用等落账。
// 单独成件:h3-prompt-extender.ts 只做装配。
import { createOperationId, logEvent } from "@/lib/diagnostics/logger";
import { toast } from "sonner";

import { peFallbackToastMessage, peWeightMissingToastMessage, type PeFallbackCause } from "./h3-prompt-extender";

/** 退回原因 → 日志一句话(提示文案另见 peFallbackToastMessage)。 */
const PE_FALLBACK_LOG: Record<PeFallbackCause, string> = {
  empty: "H3 提示词扩写稿为空,已自动改用原提示词出片",
  mismatch: "H3 提示词扩写稿与分段计划对不上,已自动改用原提示词出片",
};

/** 批量进行中攒下的回退镜(模块级):批量逐镜出片,批末 flushPromptFallbacks 按原因各提示一次(照音频物料标注的做法)。 */
const pendingFallbacks: Array<{ shotIndex: number; cause: PeFallbackCause }> = [];
/** 批量进行中攒下的「缺权重按关态出片」镜(模块级;同上,批末一次提示)。 */
const pendingWeightMissing: Array<{ shotIndex: number; weight: string }> = [];

/** 某一镜已落账、且用的是原提示词时调用:记一条日志;提示按入口分——批量进行中(batchRunning)只攒镜序、
 *  批末统一提示,单镜重生成当场提示。日志逐镜落:批量中途退出,已出片的镜也查得到。
 *  cause(1209):空稿(缺省,三采线段A 回执读到 6038 = True)/ 分段线的整镜扩写稿对不上分段计划。 */
export function notePromptFallback(shotIndex: number, batchRunning = false, cause: PeFallbackCause = "empty"): void {
  void logEvent({
    level: "warn",
    category: "workflow",
    operationId: createOperationId("h3-prompt-fallback"),
    message: PE_FALLBACK_LOG[cause],
    context: { shotIndex, ...(cause === "mismatch" ? { cause } : {}) },
  });
  if (batchRunning) pendingFallbacks.push({ shotIndex, cause });
  else toast.warning(peFallbackToastMessage([shotIndex], cause));
}

/** 发车前查到引擎上没有扩写器权重、这一镜已改按扩写关发车时调用:日志与提示的口径同上,日志另带权重件名。 */
export function notePeWeightMissing(shotIndex: number, batchRunning: boolean, weight: string): void {
  void logEvent({
    level: "warn",
    category: "workflow",
    operationId: createOperationId("h3-prompt-extender-weight-missing"),
    message: "H3 提示词扩写器权重不在引擎上,已按扩写关出片",
    context: { shotIndex, weight },
  });
  if (batchRunning) pendingWeightMissing.push({ shotIndex, weight });
  else toast.warning(peWeightMissingToastMessage([shotIndex], weight));
}

/** 批量收尾调用:攒下的留痕各提示一次(回退按原因各一次,缺权重一次;没有就不提示)。 */
export function flushPromptFallbacks(): void {
  const fallbacks = pendingFallbacks.splice(0);
  for (const cause of ["empty", "mismatch"] as const) {
    const shotIndexes = fallbacks.filter((item) => item.cause === cause).map((item) => item.shotIndex);
    if (shotIndexes.length > 0) toast.warning(peFallbackToastMessage(shotIndexes, cause));
  }
  if (pendingWeightMissing.length > 0) {
    const pending = pendingWeightMissing.splice(0);
    toast.warning(peWeightMissingToastMessage(pending.map((item) => item.shotIndex), pending[0]!.weight));
  }
}
