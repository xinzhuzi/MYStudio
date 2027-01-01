// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import { TabBar } from "./TabBar";
import { Dashboard } from "./Dashboard";
import { ProjectHeader } from "./ProjectHeader";
import { QuitHoldOverlay } from "./QuitHoldOverlay";
import { QuitSaveHandshakeOverlay } from "./QuitSaveHandshakeOverlay";
import { cn } from "@/lib/utils";
// Split-panel-only chrome — only rendered inside a project (never on the
// Dashboard first screen). Lazy-loaded so the entry stays small; RightPanel in
// particular pulls in director/context-panel code that has no place on boot.
const PreviewPanel = lazy(() =>
  import("./PreviewPanel").then((m) => ({ default: m.PreviewPanel })),
);
const RightPanel = lazy(() =>
  import("./RightPanel").then((m) => ({ default: m.RightPanel })),
);
const SimpleTimeline = lazy(() =>
  import("./SimpleTimeline").then((m) => ({ default: m.SimpleTimeline })),
);
import { useMediaPanelStore } from "@/stores/navigation/media-panel-store";
import { useWorkflowStageStore } from "@/stores/studio/workflow-stage-store";
import { resolveVisibleWorkflowStage } from "@/components/panels/studio/workflow-stage/workflow-tabs";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
// 终裁(09-10):全应用唯一悬浮球——所有视图(含沉浸态)唯一常驻导航枢纽;
// 09-14 用户裁定「全程可见」:Dashboard 首屏(未进项目)同挂——球的模块导航
// 在首屏=隐式回上次项目的该模块(activeProjectId 持久化兜底),主界面仍是
// 唯一的项目选择器,与球互补不替代。
const AppOrb = lazy(() =>
  import("@/components/orbs").then((m) => ({ default: m.AppOrb })),
);

// Panel imports — code-split so the first screen (Dashboard) doesn't pay for
// every panel. Each panel becomes its own chunk, loaded on first activation.
const ScriptView = lazy(() =>
  import("@/components/panels/script").then((m) => ({ default: m.ScriptView })),
);
const DirectorView = lazy(() =>
  import("@/components/panels/director").then((m) => ({ default: m.DirectorView })),
);
const SClassView = lazy(() =>
  import("@/components/panels/sclass").then((m) => ({ default: m.SClassView })),
);
const CharactersView = lazy(() =>
  import("@/components/panels/characters").then((m) => ({ default: m.CharactersView })),
);
const ScenesView = lazy(() =>
  import("@/components/panels/scenes").then((m) => ({ default: m.ScenesView })),
);
const ComfyWorkspace = lazy(() =>
  import("@/components/panels/comfyui").then((m) => ({ default: m.ComfyWorkspace })),
);
const MediaView = lazy(() =>
  import("@/components/panels/media").then((m) => ({ default: m.MediaView })),
);
const ArtifactCenter = lazy(() =>
  import("@/components/panels/media/ArtifactCenter").then((m) => ({ default: m.ArtifactCenter })),
);
const SettingsPanel = lazy(() =>
  import("@/components/panels/SettingsPanel").then((m) => ({ default: m.SettingsPanel })),
);
const ExportView = lazy(() =>
  import("@/components/panels/export").then((m) => ({ default: m.ExportView })),
);
const OverviewPanel = lazy(() =>
  import("@/components/panels/overview").then((m) => ({ default: m.OverviewPanel })),
);
const AssetsView = lazy(() =>
  import("@/components/panels/assets").then((m) => ({ default: m.AssetsView })),
);
const StudioView = lazy(() =>
  import("@/components/panels/studio").then((m) => ({ default: m.StudioView })),
);
const SkillsView = lazy(() =>
  import("@/components/panels/skills").then((m) => ({ default: m.SkillsView })),
);
const SelfMediaPanel = lazy(() =>
  import("@/components/panels/self-media").then((m) => ({ default: m.SelfMediaPanel })),
);

// Minimal fallback shown while a lazy panel chunk loads. Local (Electron
// file://) loads are near-instant, so this only flashes on first navigation.
function PanelFallback() {
  return (
    <div className="h-full w-full flex items-center justify-center text-muted-foreground/60 text-sm">
      <span className="animate-pulse">加载中…</span>
    </div>
  );
}

export function Layout() {
  const {
    activeTab,
    inProject,
    settingsTabRequest,
    clearSettingsTabRequest,
  } = useMediaPanelStore();
  // 工作流阶段真源(1214 起住按项目分键的小存储 workflow-stage,不再在大店铺里):
  // 画布阶段沉浸判定用(hooks 须在任何 early return 之前,值在沉浸分支处消费)
  const workflowStageRaw = useWorkflowStageStore(
    (state) => state.workflowStage,
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const previousInProjectRef = useRef(inProject);
  const toggleSidebar = () => setSidebarCollapsed((collapsed) => !collapsed);
  // 重型面板懒挂载：首次激活后保持挂载，用 hidden 切换
  const [mountedTabs, setMountedTabs] = useState<Set<string>>(new Set());

  useLayoutEffect(() => {
    if (activeTab === "assets" || activeTab === "skills") {
      setMountedTabs((prev) => {
        if (prev.has(activeTab)) return prev;
        const next = new Set(prev);
        next.add(activeTab);
        return next;
      });
    }
  }, [activeTab]);

  useLayoutEffect(() => {
    if (!previousInProjectRef.current && inProject) {
      setSidebarCollapsed(true);
    }
    previousInProjectRef.current = inProject;
  }, [inProject]);

  // Dashboard mode - show full-screen dashboard or settings
  if (!inProject) {
    return (
      <>
        <TabBar sidebarCollapsed={sidebarCollapsed} />
        <div className="studio-shell app-shell-atmosphere-surface h-full bg-background">
          <div className="studio-main h-full">
            <Suspense fallback={<PanelFallback />}>
              <div key={activeTab} className="cinematic-route h-full min-h-0">
                {activeTab === "settings" ? (
                  <SettingsPanel
                    sidebarCollapsed={sidebarCollapsed}
                    onToggleSidebar={toggleSidebar}
                    showHomeChrome
                    initialTab={settingsTabRequest ?? undefined}
                    onInitialTabConsumed={clearSettingsTabRequest}
                  />
                ) : (
                  <Dashboard
                    sidebarCollapsed={sidebarCollapsed}
                    onToggleSidebar={toggleSidebar}
                  />
                )}
              </div>
            </Suspense>
          </div>
        </div>
        {/* 09-14 全程可见裁定:首屏同挂球(与项目内三分支同款) */}
        <Suspense fallback={null}>
          <AppOrb />
        </Suspense>
        <QuitHoldOverlay />
        <QuitSaveHandshakeOverlay />
      </>
    );
  }

  // Full-screen views (no resizable panels)
  // 这些板块有自己的多栏布局，不需要全局的预览和属性面板
  const fullScreenTabs = ["export", "settings", "overview", "studio", "script", "characters", "scenes", "assets", "skills", "self-media", "media"];

  // 09-10 全屏 ComfyUI 合一(用户裁定):沉浸视图零应用 chrome——侧栏/面包屑
  // 都不渲染,悬浮球=唯一导航枢纽;顶部留 8px 透明拖拽条(.project-chrome 退役
  // 后窗口拖动区由它承接,细条不吞 ComfyUI 工具栏点击)。
  // 09-11 裁定延伸:工作流画布阶段(分镜制作/分镜画布)同享沉浸——阶段状态与
  // 切换入口已全部归悬浮球,画布之上不再压标题栏;切回内容阶段(小说/剧本等)
  // 自动恢复常规 chrome。
  const workflowStage = resolveVisibleWorkflowStage(workflowStageRaw);
  const studioCanvasStage =
    activeTab === "studio" &&
    (workflowStage === "storyboard" || workflowStage === "imageWorkflow");
  const immersive = activeTab === "freedom" || studioCanvasStage;
  const fullScreen = fullScreenTabs.includes(activeTab);

  // Only show timeline for director and media tabs
  const showTimeline = activeTab === "director" || activeTab === "sclass" || activeTab === "media";

  // Left panel content based on active tab
  const renderLeftPanel = () => {
    switch (activeTab) {
      case "script":
        return <ScriptView />;
      case "director":
        // 保持原有 AI 导演功能
        return <DirectorView />;
      case "sclass":
        return <SClassView />;
      case "characters":
        return <CharactersView />;
      case "scenes":
        return <ScenesView />;
      case "media":
        return <MediaView />;
      case "settings":
        return <SettingsPanel />;
      default:
        return <ScriptView />;
    }
  };

  // Right panel content based on active tab
  const renderRightPanel = () => {
    return <RightPanel />;
  };

  return (
    <>
    {immersive ? <div className="freedom-drag-strip" data-freedom-drag-strip aria-hidden /> : <TabBar sidebarCollapsed={sidebarCollapsed} />}
    {/* Keep heavy panels outside keyed routes and branch changes. */}
    <div className={cn("studio-shell app-shell-atmosphere-surface h-full flex flex-col bg-background", !immersive && (fullScreen ? "titlebar-lift-views" : "titlebar-lift-frames"))}>
        {!immersive && <ProjectHeader
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={toggleSidebar}
        />}

        <div className="studio-main flex-1 min-h-0 min-w-0 flex flex-col">
          {mountedTabs.has("assets") && <div className={activeTab === "assets" ? "cinematic-route flex-1 min-h-0" : "hidden"}>
            <Suspense fallback={<PanelFallback />}><AssetsView /></Suspense>
          </div>}
          {mountedTabs.has("skills") && <div className={activeTab === "skills" ? "cinematic-route flex-1 min-h-0" : "hidden"}>
            <Suspense fallback={<PanelFallback />}><SkillsView sidebarCollapsed={sidebarCollapsed} /></Suspense>
          </div>}
          {(immersive || fullScreen) && activeTab !== "assets" && activeTab !== "skills" && <Suspense fallback={<PanelFallback />}>
            <div key={activeTab} className="cinematic-route flex-1 min-h-0">
              {activeTab === "freedom" && <ComfyWorkspace />}
              {activeTab === "export" && <ExportView />}
              {activeTab === "settings" && <SettingsPanel sidebarCollapsed={sidebarCollapsed} onToggleSidebar={toggleSidebar} initialTab={settingsTabRequest ?? undefined} onInitialTabConsumed={clearSettingsTabRequest} />}
              {activeTab === "overview" && <OverviewPanel />}
              {activeTab === "studio" && <StudioView />}
              {activeTab === "script" && <ScriptView />}
              {activeTab === "characters" && <CharactersView />}
              {activeTab === "scenes" && <ScenesView />}
              {activeTab === "self-media" && <SelfMediaPanel />}
              {activeTab === "media" && <ArtifactCenter />}
            </div>
          </Suspense>}
          {!immersive && !fullScreen && <Suspense fallback={<PanelFallback />}>
          {/* Main content with resizable panels */}
          <ResizablePanelGroup direction="vertical" className="flex-1 min-h-0 min-w-0">
        {/* Main content row */}
        <ResizablePanel defaultSize={85} minSize={50} className="min-h-0 min-w-0">
          <ResizablePanelGroup direction="horizontal" className="min-h-0 min-w-0">
            {/* Left Panel: Content based on active tab */}
            <ResizablePanel defaultSize={26} minSize={18} maxSize={40} className="min-w-0">
              <div className="cinematic-route studio-panel-frame h-full min-w-0 overflow-hidden bg-panel border-r border-border">
                <Suspense fallback={<PanelFallback />}>{renderLeftPanel()}</Suspense>
              </div>
            </ResizablePanel>

            <ResizableHandle />

            {/* Center: Preview */}
            <ResizablePanel defaultSize={54} minSize={28} className="min-w-0">
              <div className="cinematic-route studio-preview-frame h-full min-w-0 overflow-hidden">
                <PreviewPanel />
              </div>
            </ResizablePanel>

            <ResizableHandle />

            {/* Right: Properties */}
            <ResizablePanel defaultSize={20} minSize={15} maxSize={32} className="min-w-0">
              <div className="cinematic-route studio-panel-frame h-full min-w-0 overflow-hidden border-l border-border">
                {renderRightPanel()}
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </ResizablePanel>

          {/* Bottom: Timeline - only for director and media tabs */}
          {showTimeline && (
            <>
              <ResizableHandle />
              <ResizablePanel defaultSize={15} minSize={10} maxSize={40}>
                <div className="studio-timeline-frame h-full">
                  <SimpleTimeline />
                </div>
              </ResizablePanel>
            </>
          )}
          </ResizablePanelGroup>
          </Suspense>}
        </div>
    </div>
    <Suspense fallback={null}>
      <AppOrb />
    </Suspense>
    <QuitHoldOverlay />
    <QuitSaveHandshakeOverlay />
    </>
  );
}
