// 空稿回退留痕(1209):扩写器偶发写崩成空稿(引擎照报成功,不报错),三采工作流自动改用原提示词出片——段A 回执的
// 「扩写状态」(PreviewAny 6038)读到 True 即是。提示词只靠 toast 数秒即逝,长批量跑完人不在场就读不到,所以
// 提示之外每镜落一条带镜序的日志。调用时机=该镜落账之后(三采第二段或回收失败的镜不算「已改用原提示词出片」),
// 见 use-storyboard-h3-video-batch.ts 的 runStoryboardH3ShotVideoStep 末尾。单独成件:h3-prompt-extender.ts 只做装配。
import { createOperationId, logEvent } from "@/lib/diagnostics/logger";
import { toast } from "sonner";

import { peFallbackToastMessage } from "./h3-prompt-extender";

/** 批量进行中攒下的空稿回退镜序(模块级):批量逐镜出片,批末 flushPromptFallbacks 一次提示(照音频物料标注的做法)。 */
const pendingShotIndexes: number[] = [];

/** 某一镜已落账、且用的是原提示词时调用:记一条日志;提示按入口分——批量进行中(batchRunning)只攒镜序、
 *  批末统一提示,单镜重生成当场提示。日志逐镜落:批量中途退出,已出片的镜也查得到。 */
export function notePromptFallback(shotIndex: number, batchRunning = false): void {
  void logEvent({
    level: "warn",
    category: "workflow",
    operationId: createOperationId("h3-prompt-fallback"),
    message: "H3 提示词扩写稿为空,已自动改用原提示词出片",
    context: { shotIndex },
  });
  if (batchRunning) pendingShotIndexes.push(shotIndex);
  else toast.warning(peFallbackToastMessage([shotIndex]));
}

/** 批量收尾调用:攒下的空稿回退镜序提示一次(没有就不提示)。 */
export function flushPromptFallbacks(): void {
  if (pendingShotIndexes.length === 0) return;
  toast.warning(peFallbackToastMessage(pendingShotIndexes.splice(0)));
}
