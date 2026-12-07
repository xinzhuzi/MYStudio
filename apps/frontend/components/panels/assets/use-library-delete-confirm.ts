import { useLayoutEffect, useRef } from "react";
import { requestConfirm, type ConfirmRequestOptions } from "@/stores/app/confirm-dialog-store";
import { useMediaPanelStore } from "@/stores/navigation/media-panel-store";
import { useProjectStore } from "@/stores/project/project-store";

type Watch = (invalidate: () => void) => () => void;

export function watchLibraryDelete<State>(
  store: { subscribe: (listener: (state: State, previous: State) => void) => () => void },
  read: (state: State) => unknown,
): Watch {
  return (invalidate) => store.subscribe((state, previous) => {
    if (!Object.is(read(state), read(previous))) invalidate();
  });
}

const watchProject = watchLibraryDelete(useProjectStore, (state) => state.activeProjectId);
const watchTab = watchLibraryDelete(useMediaPanelStore, (state) => state.activeTab);
const watchEpisode = watchLibraryDelete(useMediaPanelStore, (state) => state.activeEpisodeScopeKey);
const watchEpisodeIndex = watchLibraryDelete(useMediaPanelStore, (state) => state.activeEpisodeIndex);
const watchProjectRoute = watchLibraryDelete(useMediaPanelStore, (state) => state.inProject);

export function useLibraryDeleteConfirm(...scope: unknown[]) {
  const latestScope = useRef(scope);
  const pending = useRef<{ stale: boolean } | null>(null);

  useLayoutEffect(() => {
    if (latestScope.current.some((value, index) => !Object.is(value, scope[index])) && pending.current) {
      pending.current.stale = true;
    }
    latestScope.current = scope;
  });
  useLayoutEffect(() => () => {
    if (pending.current) pending.current.stale = true;
  }, []);

  return async (
    options: ConfirmRequestOptions,
    perform: (isCurrent: () => boolean) => void | Promise<void>,
    ...watches: Watch[]
  ) => {
    if (pending.current) return;
    const intent = { stale: false };
    pending.current = intent;
    const invalidate = () => { intent.stale = true; };
    const isCurrent = () => !intent.stale;
    // Observe store transitions even if React batches an A -> B -> A into one render.
    const stop = [watchProject, watchTab, watchEpisode, watchEpisodeIndex, watchProjectRoute, ...watches]
      .map((watch) => watch(invalidate));
    try {
      if (await requestConfirm(options) && isCurrent()) await perform(isCurrent);
    } finally {
      stop.forEach((unsubscribe) => unsubscribe());
      pending.current = null;
    }
  };
}
