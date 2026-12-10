// 扩写相关的留痕(1209;1210 改口径)。同一个批末 flush:
// ① 退回原提示词出片:分段线的整镜扩写稿切不出与分段计划对应的各段时,整镜退回原文出片。提示只靠 toast 数秒即逝,
//   长批量跑完人不在场就读不到,所以提示之外每镜落一条带镜序的日志。调用时机=该镜落账之后(三采第二段或
//   回收失败的镜不算「已改用原提示词出片」),见 use-storyboard-h3-video-batch.ts 的 runStoryboardH3ShotVideoStep 末尾。
//   空稿原先也走这条(三采工作流自己换成原提示词接着出片);1210 用户令「扩写出现空稿时,立即暂停执行」之后,
//   空稿在发车前就停了,改走下面的 pauseForEmptyDraft。
// ② 缺权重按关态出片:发车前查到引擎上没有扩写器权重,这一镜改按扩写关发车(见 h3-prompt-extender-preflight.ts)。
//   发生在发车之前,不用等落账。
// 单独成件:h3-prompt-extender.ts 只做装配。
import { createOperationId, logEvent } from "@/lib/diagnostics/logger";
import { toast } from "sonner";

import { PeEmptyDraftPausedError, PE_NOTICE_TOAST_DURATION_MS, peFallbackToastMessage, peWeightMissingToastMessage } from "./h3-prompt-extender";

/** 批量进行中攒下的「退回原文出片」的镜序(模块级):批量逐镜出片,批末 flushPromptFallbacks 提示一次(照音频物料标注的做法)。 */
const pendingFallbacks: number[] = [];
/** 批量进行中攒下的「缺权重按关态出片」镜(模块级;同上,批末一次提示)。 */
const pendingWeightMissing: Array<{ shotIndex: number; weight: string }> = [];

/** 某一镜已落账、且用的是原提示词时调用(分段线的整镜扩写稿对不上分段计划;1210 起唯一的原因):记一条日志;
 *  提示按入口分——批量进行中(batchRunning)只攒镜序、批末统一提示,单镜重生成当场提示。
 *  日志逐镜落:批量中途退出,已出片的镜也查得到。 */
export function notePromptFallback(shotIndex: number, batchRunning = false): void {
  void logEvent({
    level: "warn",
    category: "workflow",
    operationId: createOperationId("h3-prompt-fallback"),
    message: "H3 提示词扩写稿与分段计划对不上,已自动改用原提示词出片",
    context: { shotIndex },
  });
  if (batchRunning) pendingFallbacks.push(shotIndex);
  else toast.warning(peFallbackToastMessage([shotIndex]), { duration: PE_NOTICE_TOAST_DURATION_MS });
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
  else toast.warning(peWeightMissingToastMessage([shotIndex], weight), { duration: PE_NOTICE_TOAST_DURATION_MS });
}

/** 停住时写日志要认的镜:镜序、镜号、章号。 */
export interface PausedShotKey {
  index: number;
  id: string;
  episodeId: string;
}

/** 发车链拿到空稿、这一镜停住时用(1210 用户令「扩写出现空稿时,立即暂停执行」):落一条日志(带镜序、镜号与章号——
 *  跨章的批量事后要查得出是哪一镜),返回要抛的错——调用方 `throw pauseForEmptyDraft(这一镜, 是否在批量中)`。
 *  提示不在这里给:批量当场停、单镜重生成由按钮报错,两处的话不一样,由发车链的调用方给。 */
export function pauseForEmptyDraft(shot: PausedShotKey, batchRunning: boolean): PeEmptyDraftPausedError {
  void logEvent({
    level: "warn",
    category: "workflow",
    operationId: createOperationId("h3-prompt-paused"),
    message: "H3 提示词扩写稿是空的,已暂停出片",
    context: { shotIndex: shot.index, shotId: shot.id, episodeId: shot.episodeId, batchRunning },
  });
  return new PeEmptyDraftPausedError();
}

/** 批量收尾调用:攒下的留痕各提示一次(退回原文一次,缺权重一次;没有就不提示)。 */
export function flushPromptFallbacks(): void {
  const shotIndexes = pendingFallbacks.splice(0);
  if (shotIndexes.length > 0) toast.warning(peFallbackToastMessage(shotIndexes), { duration: PE_NOTICE_TOAST_DURATION_MS });
  if (pendingWeightMissing.length > 0) {
    const pending = pendingWeightMissing.splice(0);
    toast.warning(peWeightMissingToastMessage(pending.map((item) => item.shotIndex), pending[0]!.weight), { duration: PE_NOTICE_TOAST_DURATION_MS });
  }
}
