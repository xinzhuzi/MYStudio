// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

import { useMemo, useState, useCallback, useEffect, useRef } from "react";
import { ArrowUp, ChevronRight, FolderKanban, LucideImage as MediaLibrary, Package } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { PanelHeader } from "@/components/ui/panel-header";
import { StatusPill } from "@/components/ui/status-pill";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { cn } from "@/lib/utils";
import { useArtifactStore } from "@/stores/artifacts/artifact-store";
import {
  createArtifactDeletionPlan,
  executeArtifactDeletionPlan,
  updateArtifactMetadata,
} from "@/stores/artifacts/artifact-store";
import { useArtifactInventory } from "@/hooks/use-artifact-inventory";
import { useProjectStore } from "@/stores/project/project-store";
import { useMediaPanelStore } from "@/stores/navigation/media-panel-store";
import { toast } from "sonner";
import type { ArtifactRecord, ArtifactStage, ArtifactState, DeletionConfirmation } from "@/types/artifacts";
import { normalizeArtifactPhysicalPath } from "@/lib/artifacts/physical-path";
import { SHARED_BUCKET_PREFIX } from "@/lib/artifacts/project-layout";
import { logEvent } from "@/lib/diagnostics/logger";
import { ArtifactTree, type ArtifactChapterTreeNode, type ArtifactFileTreeNode, type ArtifactTreeProject } from "./ArtifactTree";
import { ArtifactTableSkeleton } from "./artifact-center-parts";
import { ArtifactCenterToolbar } from "./ArtifactCenterToolbar";
import { ArtifactCenterTable } from "./ArtifactCenterTable";
import { filterAndSortArtifacts, buildTreeProjects, buildChapterTreeNodes } from "./artifact-center-derivation";
import { ArtifactDetailPanel } from "./artifact-detail";
import { ArtifactDeleteDialog } from "./ArtifactDeleteDialog";
import { ChapterMigrationDialog } from "./ChapterMigrationDialog";
import { MediaView } from "./index";
import {
  findFileTreeNode, fileTreeContainsArtifact,
  parentDirectory, inferChapterId, chapterIdForDeletionPlan,
  BACKUP_BUCKET_ID, NONE_BUCKET_ID,
} from "./artifact-center-utils";

/**
 * Artifact Center Component - Main Entry Point
 *
 * Full artifact management UI with:
 * - Tab switching: Work Flow Products vs Media Library
 * - Left navigation tree + Center table + Right detail panel
 * - State subscription to artifact-store via Zustand context
 * - Mock data support for testing without IPC
 *
 * Props are pure functions - no direct IPC calls inside components
 */

export interface ArtifactCenterProps {
  /** Optional mock artifacts for testing */
  mockArtifacts?: ArtifactRecord[];

  /** Optional mock projects for tree navigation */
  mockProjects?: Array<{
    id: string;
    name: string;
    stages: Array<{
      id: string;
      label: string;
      count: number;
    }>;
    fileTree?: ArtifactFileTreeNode[];
  }>;

  /** Callback for artifact selection */
  onArtifactSelect?: (artifact: ArtifactRecord) => void;

  /** Callback when tab changes */
  onTabChange?: (tab: 'workflow' | 'media-library') => void;

  /** Custom className for root element */
  className?: string;
}

export function ArtifactCenter({
  mockArtifacts,
  mockProjects,
  onArtifactSelect,
  onTabChange,
  className,
}: ArtifactCenterProps) {
  // Local state for UI controls (independent of store for mocking)
  const [currentTab, setCurrentTab] = useState<'workflow' | 'media-library'>('workflow');
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  // File browsing is a project-wide view. Keep it separate from the chapter
  // filter so opening 项目 → 本地文件 cannot accidentally show only the
  // previously selected chapter's refs.
  const [fileNavigationActive, setFileNavigationActive] = useState(false);
  const [currentDirectoryPath, setCurrentDirectoryPath] = useState("");
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [detailArtifactId, setDetailArtifactId] = useState<string | null>(null);
  const [chapterMigrationOpen, setChapterMigrationOpen] = useState(false);

  // Stage and state filters
  const [stageFilter, setStageFilter] = useState<ArtifactStage | 'all'>('all');
  const [stateFilter, setStateFilter] = useState<ArtifactState | 'all'>('all');

  // Sort state
 
  const [sortBy] = useState<keyof ArtifactRecord>('updatedAt');
 
  const [sortOrder] = useState<'asc' | 'desc'>('desc');
  const [deletePlan, setDeletePlan] = useState<import("@/types/artifacts").DeletionPlan | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const deletePlanning = useRef(false);
  const activeProjectId = useProjectStore((state) => state.activeProjectId);
  const projectList = useProjectStore((state) => state.projects);
  const setActiveTab = useMediaPanelStore((state) => state.setActiveTab);
  const requestSettingsTab = useMediaPanelStore((state) => state.requestSettingsTab);
  const enterEpisode = useMediaPanelStore((state) => state.enterEpisode);
  // 清点刷新生命周期统一走 use-artifact-inventory(此处原有内联复本,与 hook 双份漂移:
  // 两处都缺 try/catch 与项目切换 currency 守卫,IPC 桥 reject 会把 loading 永卡)
  const { refreshInventory, loading } = useArtifactInventory(activeProjectId, mockArtifacts);

  // Use provided mock data or fall back to store.
  // 不经 getFilteredArtifacts():它返回新数组属不稳定 selector(zustand v5 会触发
  // getSnapshot 缓存告警/重渲染循环),改为订阅原始字段 + useMemo 复刻同一过滤。
  const storeArtifactsAll = useArtifactStore((state) => state.artifacts);
  const storeSelectedChapterId = useArtifactStore((state) => state.selectedChapterId);
  const storeArtifacts = useMemo(
    () =>
      storeSelectedChapterId
        ? storeArtifactsAll.filter((artifact) => artifact.chapterId === storeSelectedChapterId)
        : storeArtifactsAll,
    [storeArtifactsAll, storeSelectedChapterId],
  );
  const artifacts = mockArtifacts ?? storeArtifacts;

  // Filter and sort artifacts
  const filteredArtifacts = useMemo(() => filterAndSortArtifacts(artifacts, fileNavigationActive, selectedChapterId, stageFilter, stateFilter, sortBy, sortOrder), [artifacts, fileNavigationActive, selectedChapterId, stageFilter, stateFilter, sortBy, sortOrder]);

  // Build project metadata and the physical on-disk file tree. The tree is
  // derived from the current inventory refs, never from a stale cached list.
  const projects = useMemo<ArtifactTreeProject[]>(() => buildTreeProjects(artifacts, mockProjects, projectList, activeProjectId), [artifacts, mockProjects, projectList, activeProjectId]);

  // Distinct chapter list for the active project. Drives the left chapter
  // column. Each artifact is bucketed into one of three synthetic groups or a
  // real chapter:
  //   - "__backup__" (备份): artifacts whose only physical refs are backups
  //     (`.bak-*` / `.codex-*`). Historical archive copies — kept out of the
  //     chapter tree so stale ids like `episode-1` / `smoke-chapter-1` from
  //     old backups don't spawn phantom "第X章" categories.
  //   - "__none__" (杂项): no chapter inferred (special/unclassified files).
  //   - real chapter id: formatted via formatChapterLabel ("第 N 章").
  // Sort order: "杂项" first, then "备份", then real chapters ascending.
  const chapters = useMemo<ArtifactChapterTreeNode[]>(() => buildChapterTreeNodes(artifacts, activeProjectId), [artifacts, activeProjectId]);

  const treeProjects = useMemo<ArtifactTreeProject[]>(() => projects.map((project) => ({
    ...project,
    chapters: project.id === activeProjectId ? chapters : [],
  })), [projects, activeProjectId, chapters]);

  const activeProjectNode = projects.find((project) => project.id === activeProjectId) ?? null;

  const currentDirectoryNode = useMemo(
    () => findFileTreeNode(activeProjectNode?.fileTree ?? [], currentDirectoryPath),
    [activeProjectNode, currentDirectoryPath],
  );
  const directoryArtifactIds = useMemo(
    () => new Set(filteredArtifacts.map((artifact) => artifact.id)),
    [filteredArtifacts],
  );
  const visibleDirectoryFolders = useMemo(() => {
    const candidates = currentDirectoryNode?.children ?? (currentDirectoryPath ? [] : activeProjectNode?.fileTree ?? []);
    return candidates.filter((entry) => entry.type === "directory" && fileTreeContainsArtifact(entry, directoryArtifactIds));
  }, [activeProjectNode, currentDirectoryNode, currentDirectoryPath, directoryArtifactIds]);
  const visibleDirectoryArtifacts = useMemo(() => filteredArtifacts.filter((artifact) => {
    const paths = artifact.physicalRefs
      .map((ref) => normalizeArtifactPhysicalPath(ref.path, artifact.projectId))
      .filter((value): value is string => Boolean(value));
    if (paths.length === 0) return currentDirectoryPath === "";
    return paths.some((physicalPath) => parentDirectory(physicalPath) === currentDirectoryPath);
  }), [filteredArtifacts, currentDirectoryPath]);
  const directoryBreadcrumbs = useMemo(() => {
    if (!currentDirectoryPath) return [] as Array<{ label: string; path: string }>;
    const parts = currentDirectoryPath.split("/");
    return parts.map((part, index) => ({ label: part, path: parts.slice(0, index + 1).join("/") }));
  }, [currentDirectoryPath]);

  // Debug state exposure for devtools inspection
  useEffect(() => {
    if (typeof window !== 'undefined') {
// eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).debugArtifactCenter = {
        artifacts,
        filteredArtifacts,
        currentTab,
        stageFilter,
        stateFilter,
        selectedChapterId,
        currentDirectoryPath,
        projects,
      };
    }
  }, [artifacts, filteredArtifacts, currentTab, stageFilter, stateFilter, selectedChapterId, currentDirectoryPath, projects]);

  // Pure assignment (not toggle): a chapter must always stay selected, so
  // clicking the currently-selected chapter is a no-op rather than deselect.
  const handleChapterClick = useCallback((chapterId: string) => {
    setFileNavigationActive(false);
    setSelectedChapterId(chapterId);
    setStageFilter("all");
    setCurrentDirectoryPath("");
    setDetailArtifactId(null);
  }, []);

  const handleProjectClick = useCallback((projectId: string) => {
    if (projectId !== activeProjectId) return;
    setFileNavigationActive(false);
    setSelectedChapterId(null);
    setStageFilter("all");
    setCurrentDirectoryPath("");
    setDetailArtifactId(null);
  }, [activeProjectId]);

  const handleDirectoryClick = useCallback((directoryPath: string) => {
    setFileNavigationActive(true);
    setStageFilter("all");
    setCurrentDirectoryPath(directoryPath);
    setDetailArtifactId(null);
  }, []);

  const handleFileClick = useCallback((filePath: string) => {
    setFileNavigationActive(true);
    setStageFilter("all");
    setCurrentDirectoryPath(parentDirectory(filePath));
    const artifact = artifacts.find((item) => item.physicalRefs.some((ref) => normalizeArtifactPhysicalPath(ref.path, item.projectId) === filePath));
    if (artifact) setDetailArtifactId(artifact.id);
  }, [artifacts]);

  const handleStageClick = useCallback((stageId: ArtifactStage, chapterId: string) => {
    setFileNavigationActive(false);
    setSelectedChapterId(chapterId);
    setStageFilter(stageId);
    setCurrentDirectoryPath("");
    setDetailArtifactId(null);
  }, []);

  const handleExpandToggle = useCallback((nodeId: string) => {
    setExpandedNodes((current) => {
      const next = new Set(current);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }, []);

  // Clear multiselect whenever a navigation filter changes.
  useEffect(() => {
    setSelectedIds(new Set());
    setDetailArtifactId(null);
  }, [fileNavigationActive, selectedChapterId, activeProjectId, stageFilter, stateFilter, currentDirectoryPath]);

  // Reset all navigated filters when the active project changes — covers
  // store-driven switches (setActiveProject, project deletion fallback,
  // persisted-store rehydration). Without this, a stale selectedChapterId can
  // survive a project switch and drive the "删除当前章节" IPC against the wrong
  // project (cross-project risk).
  useEffect(() => {
    setSelectedChapterId(null);
    setFileNavigationActive(false);
    setStageFilter("all");
    setCurrentDirectoryPath("");
    setExpandedNodes(new Set());
    setDetailArtifactId(null);
  }, [activeProjectId]);

  // Make the active project's local file tree and chapter nodes visible on
  // first entry. Users can still collapse any branch explicitly.
  useEffect(() => {
    if (!activeProjectId) return;
    const activeTreeProject = treeProjects.find((project) => project.id === activeProjectId);
    if (!activeTreeProject) return;
    setExpandedNodes((current) => {
      const next = new Set(current);
      next.add(`project:${activeProjectId}`);
      if (activeTreeProject.fileTree.length > 0) next.add(`files:${activeProjectId}`);
      for (const chapter of activeTreeProject.chapters) next.add(`chapter:${activeProjectId}:${chapter.id}`);
      if (next.size === current.size) return current;
      return next;
    });
  }, [activeProjectId, treeProjects]);

  // Default-select the first chapter so a chapter is always active (PRD: a
  // chapter must always be selected — the user cannot return to "no chapter").
  // Runs after the project-switch reset effect above; when selectedChapterId
  // is null and chapters exist, it picks the first non-backup node (杂项 first,
  // else the first real chapter). Backup is a passive archive bucket and is
  // only selected if it is the sole node.
  useEffect(() => {
    if (!fileNavigationActive && selectedChapterId === null && chapters.length > 0) {
      const preferred = chapters.find((c) => c.id !== BACKUP_BUCKET_ID) ?? chapters[0];
      setSelectedChapterId(preferred.id);
    }
  }, [fileNavigationActive, selectedChapterId, chapters]);

  const handleArtifactClick = useCallback((artifact: ArtifactRecord) => {
    if (onArtifactSelect) {
      onArtifactSelect(artifact);
    }
    setDetailArtifactId(artifact.id);
  }, [onArtifactSelect]);

  const getDetailArtifact = useCallback(() => {
    return artifacts.find(a => a.id === detailArtifactId) || null;
  }, [artifacts, detailArtifactId]);

  const handleOpenFolder = useCallback((directoryPath: string) => {
    // Opening a physical folder intentionally switches to the project-wide
    // file view; the folder itself is the ownership boundary, not a chapter
    // filter. The detail panel remains available for the file row.
    setFileNavigationActive(true);
    setStageFilter("all");
    setCurrentDirectoryPath(directoryPath);
    setDetailArtifactId(null);
  }, []);

  const handleOpenWorkflow = useCallback((artifact: ArtifactRecord) => {
    const route = artifact.editRoute ?? "";
    const chapterIndex = artifact.chapterId?.match(/(?:chapter|episode)[-_](\d+)/i)?.[1];
    if (route.startsWith("/script") && chapterIndex && activeProjectId) {
      enterEpisode(Number.parseInt(chapterIndex, 10), activeProjectId);
      return;
    }
    if (route.startsWith("/script")) {
      setActiveTab("script");
    } else if (route.includes("/library/characters")) {
      setActiveTab("characters");
    } else if (route.includes("/library/scenes")) {
      setActiveTab("scenes");
    } else if (route.includes("/library/props")) {
      setActiveTab("assets");
    } else if (route.startsWith("/director") || route.includes("/storyboard") || route.includes("/track") || route.includes("/video")) {
      setActiveTab("director");
    } else if (route.startsWith("/tts")) {
      // TTS 管理已并入「设置 → 本地配置」(同一个 LocalTtsPanel)
      requestSettingsTab("plugins");
      setActiveTab("settings");
    } else if (route.startsWith("/export")) {
      setActiveTab("export");
    } else if (route.startsWith("/media")) {
      setActiveTab("media");
    } else {
      setActiveTab("studio");
    }
    setDetailArtifactId(null);
  }, [activeProjectId, enterEpisode, requestSettingsTab, setActiveTab]);

  const handleCloseDetail = useCallback(() => {
    setDetailArtifactId(null);
  }, []);

  const handleMetadataUpdate = useCallback(async (
    artifactId: string,
    updates: { name?: string; notes?: string }
  ) => {
    if (!activeProjectId) {
      toast.error("没有活动项目，元数据未保存");
      return;
    }
    const result = await updateArtifactMetadata({ projectId: activeProjectId, artifactId, updates });
    if (!result.success) {
      toast.error(`元数据保存失败：${result.error}`);
      return;
    }
    await refreshInventory();
    toast.success("产物元数据已保存");
  }, [activeProjectId, refreshInventory]);

  // Delete a single file's artifact through the reviewed deletion plan.
  const openFileDelete = useCallback(async (artifact: ArtifactRecord) => {
    if (deletePlanning.current || deleteOpen) return;
    if (!activeProjectId) {
      toast.error("无法删除：没有活动项目");
      return;
    }
    deletePlanning.current = true;
    setDeleteLoading(true);
    try {
      const result = await createArtifactDeletionPlan({
        projectId: activeProjectId,
        chapterId: "",
        scope: "artifacts",
        artifactIds: [artifact.id],
      });
      if (useProjectStore.getState().activeProjectId !== activeProjectId) return;
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setDeletePlan(result.data);
      setDeleteOpen(true);
    } catch (error) {
      if (useProjectStore.getState().activeProjectId !== activeProjectId) return;
      console.error("[artifact-delete] openFileDelete threw", error);
      toast.error(`删除操作失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      deletePlanning.current = false;
      setDeleteLoading(false);
    }
  }, [activeProjectId, deleteOpen]);

  const openChapterDelete = useCallback(async () => {
    if (deletePlanning.current || deleteOpen) return;
    if (!activeProjectId || !selectedChapterId) {
      toast.error("无法删除：没有活动项目或未选择章节");
      return;
    }
    deletePlanning.current = true;
    setDeleteLoading(true);
    try {
      const result = await createArtifactDeletionPlan({ projectId: activeProjectId, chapterId: selectedChapterId, scope: "chapter" });
      if (useProjectStore.getState().activeProjectId !== activeProjectId) return;
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setDeletePlan(result.data);
      setDeleteOpen(true);
    } catch (error) {
      if (useProjectStore.getState().activeProjectId !== activeProjectId) return;
      console.error("[artifact-delete] openChapterDelete threw", error);
      toast.error(`删除操作失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      deletePlanning.current = false;
      setDeleteLoading(false);
    }
  }, [activeProjectId, deleteOpen, selectedChapterId]);

  const openSelectedDelete = useCallback(async () => {
    if (deletePlanning.current || deleteOpen) return;
    deletePlanning.current = true;
    try {
      if (!activeProjectId || !selectedChapterId || selectedIds.size === 0) {
        const reason = !activeProjectId
          ? "没有活动项目"
          : !selectedChapterId
            ? "未选择章节"
            : "未选中任何产物";
        console.error("[artifact-delete] openSelectedDelete aborted: missing preconditions", {
          hasProjectId: Boolean(activeProjectId),
          selectedChapterId,
          selectedCount: selectedIds.size,
        });
        toast.error(`无法删除：${reason}`);
        return;
      }
      const selectedChapterIds = new Set(
        [...selectedIds]
          .map((id) => artifacts.find((artifact) => artifact.id === id))
          .map((artifact) => artifact ? inferChapterId(artifact) ?? NONE_BUCKET_ID : NONE_BUCKET_ID),
      );
      if (selectedChapterIds.size > 1) {
        console.error("[artifact-delete] openSelectedDelete aborted: cross-chapter selection", {
          selectedChapterIds: [...selectedChapterIds],
        });
        toast.error("批量删除必须限定在同一章节，请先取消跨章节选择");
        return;
      }
      const chapterIdForPlan = chapterIdForDeletionPlan(selectedChapterId);
      const artifactIds = Array.from(selectedIds);
      setDeleteLoading(true);
      const result = await createArtifactDeletionPlan({
        projectId: activeProjectId,
        chapterId: chapterIdForPlan,
        scope: "artifacts",
        artifactIds,
      });
      if (useProjectStore.getState().activeProjectId !== activeProjectId) return;
      if (!result.success) {
        console.error("[artifact-delete] createArtifactDeletionPlan failed", {
          projectId: activeProjectId,
          rawChapterId: selectedChapterId,
          chapterIdForPlan,
          scope: "artifacts",
          artifactIds,
          error: result.error,
        });
        toast.error(result.error);
        return;
      }
      void logEvent({
        category: "asset",
        level: "info",
        message: "[artifact-delete] deletion plan created, opening dialog",
        context: {
          projectId: activeProjectId,
          chapterIdForPlan,
          deleteItems: result.data.deleteItems.length,
          blockerItems: result.data.blockerItems.length,
        },
      });
      setDeletePlan(result.data);
      setDeleteOpen(true);
    } catch (error) {
      if (useProjectStore.getState().activeProjectId !== activeProjectId) return;
      console.error("[artifact-delete] openSelectedDelete threw", error);
      toast.error(`删除操作失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      deletePlanning.current = false;
      setDeleteLoading(false);
    }
  }, [activeProjectId, artifacts, deleteOpen, selectedChapterId, selectedIds]);

  const toggleArtifactSelection = useCallback((artifactId: string, checked: boolean) => {
    if (!selectedChapterId) return;
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) next.add(artifactId);
      else next.delete(artifactId);
      return next;
    });
  }, [selectedChapterId]);

  const executePlan = useCallback(async (confirmation: DeletionConfirmation) => {
    if (!deletePlan) throw new Error("删除服务不可用");
    if (deletePlan.projectId !== useProjectStore.getState().activeProjectId) {
      throw new Error("活动项目已切换，请关闭后重新选择要删除的产物");
    }
    const result = await executeArtifactDeletionPlan(deletePlan, confirmation);
    if (!result.success) throw new Error(result.error);
    await refreshInventory();
    setDeletePlan(null);
  }, [deletePlan, refreshInventory]);

  const handleTabChange = (tab: string) => {
    setCurrentTab(tab as 'workflow' | 'media-library');
    if (tab !== "workflow") setSelectedIds(new Set());
    onTabChange?.(tab as 'workflow' | 'media-library');
  };

  return (
    <div className={cn("h-full flex flex-col bg-background", className)}>
      {chapterMigrationOpen && (
        <ChapterMigrationDialog
          projectId={activeProjectId}
          onClose={() => setChapterMigrationOpen(false)}
          onFinished={() => void refreshInventory()}
        />
      )}

      {/* Header Tabs */}
      <Tabs value={currentTab} onValueChange={handleTabChange} className="flex-1 flex flex-col min-h-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-1.5">
          {/* 项目数是中性计数,不套「就绪」的呼吸绿点;加载中才用 checking 转圈 */}
          <PanelHeader
            icon={Package}
            title="产物管理"
            className="min-w-0 flex-1 items-center"
            badge={<StatusPill state={loading ? "checking" : "unknown"} label={`${treeProjects.length} 个项目`} />}
          />
          <TabsList>
            <TabsTrigger value="workflow" className="flex items-center gap-2">
              <FolderKanban className="h-4 w-4" />
              工作流产物
            </TabsTrigger>
            <TabsTrigger value="media-library" className="flex items-center gap-2">
              <MediaLibrary className="h-4 w-4" />
              媒体库
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="workflow" className="flex-1 m-0 overflow-hidden min-h-0">
          <div className="flex h-full min-h-0">
          <ResizablePanelGroup direction="horizontal" className="flex-1 min-w-0 h-full" autoSaveId="artifact-center-left">
            {/* Left Column - project/local-file/chapter/stage tree */}
            <ResizablePanel id="artifact-nav" defaultSize={22} minSize={18} maxSize={50} className="bg-panel">
              <aside className="h-full flex flex-col min-h-0">
                <div className="shrink-0 border-b px-3 h-[60px] flex items-center">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <FolderKanban className="h-4 w-4 text-primary" />
                    <span className="truncate" title={activeProjectNode?.name ?? "项目导航"}>
                      {activeProjectNode?.name ?? "项目导航"}
                    </span>
                  </div>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden">
                  <ArtifactTree
                    projects={treeProjects}
                    activeProjectId={activeProjectId}
                    selectedChapterId={selectedChapterId}
                    selectedStageId={stageFilter === "all" ? null : stageFilter}
                    selectedDirectoryPath={currentDirectoryPath}
                    fileNavigationActive={fileNavigationActive}
                    onChapterClick={handleChapterClick}
                    onProjectClick={handleProjectClick}
                    onStageClick={handleStageClick}
                    onDirectoryClick={handleDirectoryClick}
                    onFileClick={handleFileClick}
                    expandedNodes={expandedNodes}
                    onExpandToggle={handleExpandToggle}
                  />
                </div>
              </aside>
            </ResizablePanel>

            <ResizableHandle withHandle />

            {/* Center Table */}
            <ResizablePanel id="artifact-main" defaultSize={78} minSize={50} className="min-w-0">
              <main className="h-full flex flex-col min-w-0 min-h-0">
              <ArtifactCenterToolbar
                stageFilter={stageFilter}
                stateFilter={stateFilter}
                onStageFilterChange={setStageFilter}
                onStateFilterChange={setStateFilter}
                totalArtifacts={filteredArtifacts.length}
                loading={loading}
                deleteBusy={deleteLoading || deleteOpen}
                allSelected={visibleDirectoryArtifacts.length > 0 && visibleDirectoryArtifacts.every((artifact) => selectedIds.has(artifact.id))}
                selectionCount={selectedIds.size}
                canSelect={Boolean(selectedChapterId)}
                canMigrate={Boolean(activeProjectId)}
                canDeleteChapter={Boolean(!fileNavigationActive && selectedChapterId && selectedChapterId !== NONE_BUCKET_ID && selectedChapterId !== BACKUP_BUCKET_ID && !selectedChapterId.startsWith(SHARED_BUCKET_PREFIX))}
                onSelectAll={(checked) => {
                  for (const artifact of visibleDirectoryArtifacts) toggleArtifactSelection(artifact.id, checked);
                }}
                onMigrate={() => setChapterMigrationOpen(true)}
                onDeleteSelected={() => void openSelectedDelete()}
                onDeleteChapter={() => void openChapterDelete()}
              />
              <div className="flex-1 overflow-auto min-h-0" aria-busy={loading}>
                {loading ? (
                  <ArtifactTableSkeleton />
                ) : visibleDirectoryFolders.length === 0 && visibleDirectoryArtifacts.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-center text-sm leading-6 text-muted-foreground py-12">
                    当前目录没有符合条件的产物
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1 border-b bg-muted/20 px-3 py-1.5 text-xs leading-5 text-muted-foreground">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className={cn("h-auto px-1.5 py-0 text-xs text-muted-foreground hover:text-foreground", !currentDirectoryPath && "font-medium text-foreground")}
                        onClick={() => handleDirectoryClick("")}
                      >
                        {activeProjectNode?.name ?? "项目文件"}
                      </Button>
                      {directoryBreadcrumbs.map((crumb) => (
                        <span key={crumb.path} className="inline-flex items-center gap-1">
                          <ChevronRight className="h-3 w-3" />
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-auto px-1.5 py-0 text-xs text-muted-foreground hover:text-foreground"
                            onClick={() => handleDirectoryClick(crumb.path)}
                          >
                            {crumb.label}
                          </Button>
                        </span>
                      ))}
                      {currentDirectoryPath && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="ml-auto h-6 w-6"
                          aria-label="返回上级目录"
                          onClick={() => handleDirectoryClick(parentDirectory(currentDirectoryPath))}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                    <ArtifactCenterTable
                      folders={visibleDirectoryFolders}
                      artifacts={visibleDirectoryArtifacts}
                      selectedChapterId={selectedChapterId}
                      selectedIds={selectedIds}
                      deleteBusy={deleteLoading || deleteOpen}
                      onDirectoryClick={handleDirectoryClick}
                      onArtifactClick={handleArtifactClick}
                      onSelect={toggleArtifactSelection}
                      onDelete={(artifact) => void openFileDelete(artifact)}
                    />
                  </>
                )}
              </div>
            </main>
            </ResizablePanel>
          </ResizablePanelGroup>

            {/* Detail panel: ArtifactDetailPanel is a Radix Dialog (centered
                modal) rendered through a portal, so it does not reserve layout
                width. Keeping it outside the resizable panels avoids squeezing
                the artifact table when a row is selected. */}
            {getDetailArtifact() && (
              <ArtifactDetailPanel
                artifact={getDetailArtifact()}
                isOpen={!!getDetailArtifact()}
                onClose={handleCloseDetail}
                onMetadataUpdate={handleMetadataUpdate}
                onOpenFolder={handleOpenFolder}
                onOpenWorkflow={handleOpenWorkflow}
              />
            )}
          </div>
        </TabsContent>

        <TabsContent value="media-library" className="flex-1 min-h-0 m-0 overflow-hidden">
          <MediaView />
        </TabsContent>
      </Tabs>
      <ArtifactDeleteDialog isOpen={deleteOpen} plan={deletePlan} loading={deleteLoading} onClose={() => { setDeleteOpen(false); setDeletePlan(null); }} onExecute={executePlan} />
    </div>
  );
}


export default ArtifactCenter;
