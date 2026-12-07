import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { requestConfirm } from "@/stores/app/confirm-dialog-store";
import type { Character } from "@/stores/library/character-library-store";
import { useDirectorStore, type SplitScene } from "@/stores/director/director-store";
import type { Scene } from "@/stores/library/scene-store";
import { useSClassStore, useShotGroups, type ShotGroup } from "@/stores/sclass/sclass-store";
import { autoGroupScenes, generateGroupName } from "./auto-grouping";
import type { ExtendEditMode } from "./extend-edit-dialog";
import { runBatchCalibration, runCalibration } from "./sclass-calibrator";
import { SClassGroupConfirmPreview, type SClassGroupConfirmInputs } from "./sclass-group-confirm-preview";
import { watchProductionApprovalScope } from "../director/use-shot-batch-intent";

type GenerateGroupVideo = (
  group: ShotGroup,
  options?: {
    confirmBeforeGenerate?: (inputs?: SClassGroupConfirmInputs) => Promise<boolean>;
    isApprovalCurrent?: () => boolean;
    isRequestScopeCurrent?: () => boolean;
  },
) => Promise<{ success: boolean; error?: string | null }>;

interface UseSClassGroupingControllerOptions {
  splitScenes: SplitScene[];
  allCharacters: Character[];
  sceneLibrary: Scene[];
  generateGroupVideo: GenerateGroupVideo;
  setIsGenerating: (value: boolean) => void;
}

export function useSClassGroupingController({
  splitScenes,
  allCharacters,
  sceneLibrary,
  generateGroupVideo,
  setIsGenerating,
}: UseSClassGroupingControllerOptions) {
  const generationMode = useSClassStore((state) => state.generationMode);
  const setGenerationMode = useSClassStore((state) => state.setGenerationMode);
  const setShotGroups = useSClassStore((state) => state.setShotGroups);
  const setHasAutoGrouped = useSClassStore((state) => state.setHasAutoGrouped);
  const hasAutoGrouped = useSClassStore((state) => {
    if (!state.activeProjectId) return false;
    return state.projects[state.activeProjectId]?.hasAutoGrouped || false;
  });
  const shotGroups = useShotGroups();
  const [extendEditOpen, setExtendEditOpen] = useState(false);
  const [extendEditMode, setExtendEditMode] = useState<ExtendEditMode>("extend");
  const [extendEditSourceGroup, setExtendEditSourceGroup] = useState<ShotGroup | null>(null);
  const pendingGroup = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const sceneMap = useMemo(
    () => new Map(splitScenes.map((scene) => [scene.id, scene])),
    [splitScenes],
  );

  useEffect(() => {
    if (splitScenes.length === 0) return;

    if (!hasAutoGrouped) {
      const groups = autoGroupScenes(splitScenes);
      const named = groups.map((group, index) => ({
        ...group,
        name: generateGroupName(group, splitScenes, index),
      }));
      setShotGroups(named);
      setHasAutoGrouped(true);
      return;
    }

    const assignedIds = new Set(shotGroups.flatMap((group) => group.sceneIds));
    const unassigned = splitScenes.filter((scene) => !assignedIds.has(scene.id));
    if (unassigned.length === 0) return;

    const existingCount = shotGroups.length;
    const namedNew = autoGroupScenes(unassigned).map((group, index) => ({
      ...group,
      name: generateGroupName(group, unassigned, existingCount + index),
    }));
    setShotGroups([...shotGroups, ...namedNew]);
  }, [hasAutoGrouped, setHasAutoGrouped, setShotGroups, shotGroups, splitScenes]);

  const getGroupScenes = useCallback((groupId: string) => {
    const group = shotGroups.find((item) => item.id === groupId);
    if (!group) return [];
    return group.sceneIds
      .map((id) => sceneMap.get(id))
      .filter((scene): scene is SplitScene => Boolean(scene));
  }, [sceneMap, shotGroups]);

  const batchCalibrate = useCallback(async () => {
    toast.info("开始批量 AI 校准...");
    const { success, total } = await runBatchCalibration(splitScenes, allCharacters, sceneLibrary);
    if (total === 0) toast.info("没有需要校准的组");
    else toast.success(`批量校准完成：${success}/${total} 组成功`);
  }, [allCharacters, sceneLibrary, splitScenes]);

  const regroup = useCallback(() => {
    const groups = autoGroupScenes(splitScenes);
    const named = groups.map((group, index) => ({
      ...group,
      name: generateGroupName(group, splitScenes, index),
    }));
    setShotGroups(named);
    toast.success(`已重新分组：${named.length} 组`);
  }, [setShotGroups, splitScenes]);

  const calibrateGroup = useCallback(async (groupId: string) => {
    const ok = await runCalibration(groupId, getGroupScenes(groupId), allCharacters, sceneLibrary);
    if (ok) toast.success("AI 校准完成");
    else toast.error("AI 校准失败");
  }, [allCharacters, getGroupScenes, sceneLibrary]);

  const generateGroup = useCallback(async (groupId: string) => {
    if (!mounted.current || pendingGroup.current) return;
    const group = shotGroups.find((item) => item.id === groupId);
    if (!group) {
      toast.error("未找到镜头组");
      return;
    }
    const { activeProjectId: projectId, selectedGroupId, generationMode: mode } = useSClassStore.getState();
    if (!projectId || group.videoStatus === "generating") return;

    const matchesGroup = (state: ReturnType<typeof useSClassStore.getState>) =>
      state.activeProjectId === projectId
      && state.selectedGroupId === selectedGroupId && state.generationMode === mode
      && state.projects[projectId]?.shotGroups.find((item) => item.id === groupId) === group;
    const matchesScenes = (state: ReturnType<typeof useDirectorStore.getState>) =>
      state.activeProjectId === projectId && state.projects[projectId]?.splitScenes === splitScenes;
    const scope = watchProductionApprovalScope(projectId);
    let stale = !matchesGroup(useSClassStore.getState());
    const stopGroup = useSClassStore.subscribe((state, previous) => {
      if (!matchesGroup(state) || !matchesGroup(previous)) stale = true;
    });
    const stopScenes = useDirectorStore.subscribe((state, previous) => {
      if (!matchesScenes(state) || !matchesScenes(previous)) stale = true;
    });
    const isRequestScopeCurrent = () => mounted.current && scope.isCurrent();
    const isCurrent = () => !stale && isRequestScopeCurrent()
      && matchesGroup(useSClassStore.getState()) && matchesScenes(useDirectorStore.getState());
    let asked = false;
    pendingGroup.current = true;
    setIsGenerating(true);
    try {
      if (!isCurrent()) return;
      const result = await generateGroupVideo(group, {
        isApprovalCurrent: isCurrent,
        isRequestScopeCurrent,
        confirmBeforeGenerate: async (inputs) => {
          if (asked || !isCurrent()) return false;
          asked = true;
          const approved = await requestConfirm({
            title: `为「${group.name}」生成视频`,
            description: "格子图和提示词已准备好。生成将调用视频 API，可能消耗额度并替换当前组的视频。",
            details: inputs ? createElement(SClassGroupConfirmPreview, inputs) : undefined,
            confirmText: "生成组视频",
            cancelText: "暂不生成",
          });
          return approved && isCurrent();
        },
      });
      if (!result.success && result.error && isRequestScopeCurrent()) toast.error(result.error);
    } catch (error) {
      if (isRequestScopeCurrent()) toast.error(error instanceof Error ? error.message : "分组视频生成失败");
    } finally {
      scope.dispose();
      stopGroup();
      stopScenes();
      pendingGroup.current = false;
      if (mounted.current) setIsGenerating(false);
    }
  }, [generateGroupVideo, setIsGenerating, shotGroups, splitScenes]);

  const openExtendEdit = useCallback((groupId: string, mode: ExtendEditMode) => {
    const group = shotGroups.find((item) => item.id === groupId);
    if (!group) return;
    setExtendEditMode(mode);
    setExtendEditSourceGroup(group);
    setExtendEditOpen(true);
  }, [shotGroups]);

  const confirmExtendEdit = useCallback(async (childGroup: ShotGroup) => {
    setIsGenerating(true);
    try {
      const result = await generateGroupVideo(childGroup);
      if (!result.success && result.error) toast.error(result.error);
      return result.success;
    } finally {
      setIsGenerating(false);
    }
  }, [generateGroupVideo, setIsGenerating]);

  return {
    generationMode,
    setGenerationMode,
    shotGroups,
    sceneMap,
    isBatchCalibrationDisabled: shotGroups.length === 0
      || shotGroups.some((group) => group.calibrationStatus === "calibrating"),
    batchCalibrate,
    regroup,
    calibrateGroup,
    generateGroup,
    openExtendEdit,
    extendEditOpen,
    setExtendEditOpen,
    extendEditMode,
    extendEditSourceGroup,
    confirmExtendEdit,
  };
}
