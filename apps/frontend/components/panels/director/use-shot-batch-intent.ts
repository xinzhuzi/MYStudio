import { useLayoutEffect, useRef } from "react";
import { requestConfirm } from "@/stores/app/confirm-dialog-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useScriptStore } from "@/stores/script/script-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import type { Shot } from "@/types/script";

export function watchProductionApprovalScope(projectId: string) {
  const studio = useStudioStore.getState();
  const chapterId = studio.activeChapterId;
  const matchesChapter = (state: typeof studio) =>
    state.activeChapterId === chapterId && !state.chapterSwitchLoading;
  // Store subscriptions catch round trips that React may batch into one render.
  let stale = !matchesChapter(studio) || useProjectStore.getState().activeProjectId !== projectId;
  const stopProject = useProjectStore.subscribe((state, previous) => {
    if (state.activeProjectId !== projectId || previous.activeProjectId !== projectId) stale = true;
  });
  const stopChapter = useStudioStore.subscribe((state, previous) => {
    if (!matchesChapter(state) || !matchesChapter(previous)) stale = true;
  });
  return {
    isCurrent: () => !stale && useProjectStore.getState().activeProjectId === projectId
      && matchesChapter(useStudioStore.getState()),
    dispose: () => { stopProject(); stopChapter(); },
  };
}

export function useShotBatchIntent(projectId: string, shots: Shot[], source: unknown) {
  const running = useRef(false);
  const mounted = useRef(false);
  const sourceVersion = useRef<object | null>(null);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useLayoutEffect(() => {
    sourceVersion.current = {};
  }, [source]);

  return async (overwrite: boolean, run: () => Promise<void>) => {
    if (running.current || !mounted.current || !projectId) return;
    running.current = true;
    try {
      if (overwrite) {
        const scope = watchProductionApprovalScope(projectId);
        const version = sourceVersion.current;
        const matches = (state: ReturnType<typeof useScriptStore.getState>) =>
          state.activeProjectId === projectId && state.projects[projectId]?.shots === shots;
        let changed = !matches(useScriptStore.getState());
        const stopShots = useScriptStore.subscribe((state, previous) => {
          if (!matches(state) || !matches(previous)) changed = true;
        });
        try {
          if (changed || !scope.isCurrent()) return;
          const approved = await requestConfirm({
            title: `重新生成 ${shots.length} 个镜头的首帧`,
            description: "成功生成的新图片将替换这些镜头现有的首帧。",
            confirmText: "替换首帧",
            cancelText: "保留现有首帧",
            variant: "destructive",
          });
          if (!approved || changed || !matches(useScriptStore.getState())
            || !scope.isCurrent() || !mounted.current || version !== sourceVersion.current) return;
        } finally {
          scope.dispose();
          stopShots();
        }
      }
      await run();
    } finally {
      running.current = false;
    }
  };
}
