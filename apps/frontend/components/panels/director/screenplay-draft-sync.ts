import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { normalizeHorizontalVerticalAspectRatio } from "@/lib/ai/image-size-presets";
import { VISUAL_STYLE_PRESETS, type VisualStyleId } from "@/lib/constants/visual-styles";
import type { AspectRatio, Resolution } from "@/lib/storyboard/grid-calculator";
import { useAppSettingsStore } from "@/stores/app/app-settings-store";
import { useDirectorStore, type DirectorProjectData } from "@/stores/director/director-store";
import { useProjectStore } from "@/stores/project/project-store";

export type ScreenplayStyleId = VisualStyleId | "random";

export function useScreenplayDraftScope(projectId: string | null, config?: DirectorProjectData["storyboardConfig"]) {
  const { defaultAspectRatio, defaultResolution } = useAppSettingsStore((state) => state.imageGenerationSettings);
  const [sceneCount, setSceneCount] = useState(config?.sceneCount || 4);
  const [styleId, setStyleId] = useState<ScreenplayStyleId>(() =>
    VISUAL_STYLE_PRESETS.some((style) => style.id === config?.visualStyleId)
      ? (config?.visualStyleId as ScreenplayStyleId)
      : "",
  );
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(() =>
    normalizeHorizontalVerticalAspectRatio(config?.aspectRatio ?? defaultAspectRatio),
  );
  const [resolution, setResolution] = useState<Resolution>(() =>
    (config?.resolution ?? defaultResolution) === "4K" ? "4K" : "2K",
  );
  const [images, setImages] = useState<File[]>([]);
  const mountedRef = useRef(false);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  function isCurrentProject() {
    return mountedRef.current
      && useProjectStore.getState().activeProjectId === projectId
      && useDirectorStore.getState().activeProjectId === projectId;
  }

  return {
    sceneCount, setSceneCount, styleId, setStyleId, aspectRatio, setAspectRatio,
    resolution, setResolution, images, setImages, isCurrentProject,
  };
}

export function useDebouncedScreenplayDraft({
  projectId, isHydrated, hasPendingData, prompt, selectedCharacterIds, savedDraft,
}: {
  projectId: string | null;
  isHydrated: boolean;
  hasPendingData: boolean;
  prompt: string;
  selectedCharacterIds: string[];
  savedDraft?: DirectorProjectData["screenplayDraft"];
}) {
  useEffect(() => {
    if (!projectId || !isHydrated || hasPendingData) return;
    const savedIds = savedDraft?.selectedCharacterIds || [];
    if (
      prompt === (savedDraft?.prompt || "")
      && selectedCharacterIds.length === savedIds.length
      && selectedCharacterIds.every((id, index) => id === savedIds[index])
    ) return;

    const timer = window.setTimeout(() => {
      const director = useDirectorStore.getState();
      if (useProjectStore.getState().activeProjectId !== projectId || director.activeProjectId !== projectId) return;
      director.setScreenplayDraft({ prompt, selectedCharacterIds });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [projectId, isHydrated, hasPendingData, prompt, selectedCharacterIds, savedDraft]);
}
