// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 画布装好后给主进程发一次预读(1215 预看成片首开提速,桥 AC-3)。
 *
 * 点「预看成片」时主进程要同步读一遍整份工作流存盘(真机剖析:主线程忙约 320 毫秒),
 * 「点击→可播」因此压不住 800 毫秒线。这里在画布装好、再错开几秒之后发桥动作
 * final-video-prewarm(与 final-video-open 同一条通道 comfy-workbench:bridge-action),主进程
 * 把这次读提前做掉并缓存(main-final-video.prewarmFinalVideo);点击时存盘没动过(相关文件的
 * 编号、大小、修改时间逐个相同)就直接用。
 * 失败一律不吭声:预读只为提速,没预读成=点击时照旧同步读,不会更慢。
 */
import { useEffect, useSyncExternalStore } from "react";
import { tryResolveProductionEpisodeId } from "@/components/panels/studio/workflow-helpers";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useProjectStore } from "@/stores/project/project-store";

/** 画布装好后等多久再预读:进画布那一下主进程正忙(引擎、注入工作流),错开它 */
export const FINAL_VIDEO_PREWARM_DELAY_MS = 4000;

type WorkbenchBridgeAction = (payload: {
  kind: string;
  note: string;
  originProjectId: string;
  originEpisodeId: string;
}) => Promise<{ ok: boolean; message: string }>;

export const FINAL_VIDEO_PREWARM_KIND = "final-video-prewarm";

/**
 * 发一次预读:当前项目 + 画布当前章(章的取法与快照推送那一拍相同,解析不出按 "episode-1",
 * 即 final-video-open 会带的那个章)。没通道、没选项目=不发,回 false;发出去了回 true。
 */
export function sendFinalVideoPrewarm(): boolean {
  const bridgeAction = (window as unknown as { electronAPI?: { comfyWorkbench?: { bridgeAction?: WorkbenchBridgeAction } } })
    .electronAPI?.comfyWorkbench?.bridgeAction;
  const originProjectId = useProjectStore.getState().activeProjectId;
  if (!bridgeAction || !originProjectId) return false;
  const originEpisodeId = tryResolveProductionEpisodeId(useStudioStore.getState()) ?? "episode-1";
  void bridgeAction({ kind: FINAL_VIDEO_PREWARM_KIND, note: "", originProjectId, originEpisodeId }).catch(() => undefined);
  return true;
}

/** 画布装好(ready)后延迟发一次;没装好、本域不适用(disabled,如大模型模块的纯浏览画布)、没选项目=不发;
 *  卸载即取消。当前项目 / 当前章变了就重新计时——换章后隔几秒给新章预读一次(预读按章各记各的)。 */
export function useFinalVideoPrewarm(input: { ready: boolean; disabled?: boolean }): void {
  const { ready, disabled = false } = input;
  const projectId = useSyncExternalStore(useProjectStore.subscribe, () => useProjectStore.getState().activeProjectId ?? "");
  const chapterId = useSyncExternalStore(useStudioStore.subscribe, () => useStudioStore.getState().activeChapterId ?? "");
  useEffect(() => {
    if (!ready || disabled || !projectId) return;
    const timer = window.setTimeout(() => { sendFinalVideoPrewarm(); }, FINAL_VIDEO_PREWARM_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [ready, disabled, projectId, chapterId]);
}
