// B(1215):fatal 保存失败时的救援文件序列化。2026-12-15 文件尺寸拆分:从 studio-store.ts 外提,
// 行为与导出不变(studio-store.ts 不再导出它,消费方直接引本模块)。
import { useStudioStore } from "./studio-store";
import { STUDIO_WORKFLOW_PERSIST_VERSION } from "./studio-store-persistence";
import type { StudioWorkflowStore } from "./studio-store-types";

/**
 * 把当前内存态落成救援文件(JSON)。信封与 persist 完全同源:partialize 与 version 都从
 * persist 选项取,输出 `{"state": partialize(get()),"version": …}`——与每次自动存盘写出的
 * 字符串同构;去掉的字段(chapterSwitchLoading、workflowConfig.workflowStage)随 partialize
 * 走,这里不另列一份清单,也不写任何存盘/分片。
 */
export const serializeStudioRescueSnapshot = (): string => {
  const options = useStudioStore.persist.getOptions();
  const state = (options.partialize ?? ((value: StudioWorkflowStore) => value))({ ...useStudioStore.getState() });
  return JSON.stringify({ state, version: options.version ?? STUDIO_WORKFLOW_PERSIST_VERSION });
};
