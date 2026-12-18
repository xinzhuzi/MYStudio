// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import { mainNavItems, bottomNavItems } from "@/components/nav-config";
import { useMediaPanelStore } from "@/stores/navigation/media-panel-store";
import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { LayoutDashboard, Home, Settings, HelpCircle } from "lucide-react";

export const HELP_REPOSITORY_URL = "https://github.com/xinzhuzi/MYStudio";

interface TabBarProps {
  sidebarCollapsed: boolean;
}

/** 导航项激活态:统一 12% 主色底 + 左侧导光条(导光条由调用处按激活条件渲染)。 */
const NAV_ACTIVE_CLASS = "is-active text-primary bg-primary/12";
const NAV_IDLE_CLASS = "text-muted-foreground hover:text-foreground hover:bg-muted/50";

export function TabBar({ sidebarCollapsed }: TabBarProps) {
  const { activeTab, inProject, setActiveTab, setInProject } = useMediaPanelStore();

  const sidebarClassName = cn(
    "studio-sidebar flex flex-col bg-panel/90 backdrop-blur-xl border-r border-border/50",
    inProject ? "studio-sidebar-project" : "studio-sidebar-dashboard",
    "studio-sidebar-drawer w-14",
    !sidebarCollapsed && "studio-sidebar-open"
  );

  const sidebarSpacer = (
    <div style={{ paddingTop: '48px' }} />
  );

  // Dashboard mode
  if (!inProject) {
    return (
      // 整条侧栏共享一层 TooltipProvider:相邻悬浮即时切换,不再每项各包一层
      <TooltipProvider delayDuration={300}>
        <div className={sidebarClassName}>
          {sidebarSpacer}
          <nav className="flex-1 py-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => { setActiveTab("dashboard"); }}
                  aria-current={activeTab === "dashboard" ? "page" : undefined}
                  className={cn(
                    "studio-nav-button relative w-full flex flex-col items-center py-1.5 transition-colors rounded-md",
                    activeTab === "dashboard" ? NAV_ACTIVE_CLASS : NAV_IDLE_CLASS
                  )}
                >
                  {activeTab === "dashboard" && <span className="cinematic-light-guide" aria-hidden="true" />}
                  <LayoutDashboard className="h-5 w-5" />
                  <span className="text-[10px] leading-tight">项目</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">项目仪表盘</TooltipContent>
            </Tooltip>
          </nav>
          <div className="studio-sidebar-bottom mt-auto py-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <a
                  href={HELP_REPOSITORY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="studio-nav-button w-full flex flex-col items-center py-2 text-muted-foreground hover:text-foreground transition-colors"
                >
                  <HelpCircle className="h-4 w-4" />
                  <span className="text-[10px]">帮助</span>
                </a>
              </TooltipTrigger>
              <TooltipContent side="right">使用帮助</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => { setActiveTab("settings"); }}
                  aria-current={activeTab === "settings" ? "page" : undefined}
                  className={cn(
                    "studio-nav-button relative w-full flex flex-col items-center py-1.5 transition-colors rounded-md",
                    activeTab === "settings" ? NAV_ACTIVE_CLASS : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {activeTab === "settings" && <span className="cinematic-light-guide" aria-hidden="true" />}
                  <Settings className="h-4 w-4" />
                  <span className="text-[10px] leading-tight">设置</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">系统设置</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </TooltipProvider>
    );
  }

  // Project mode
  return (
    <TooltipProvider delayDuration={300}>
      <div className={sidebarClassName}>
        {sidebarSpacer}
        <nav className="flex-1 py-1">
          {/* Home — exit the current project and return to the Dashboard
              (project list). setInProject(false) also clears episode scope and
              forces activeTab back to "dashboard". Separated from the
              in-project panel buttons by a divider. */}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={() => setInProject(false)}
                className="studio-nav-button w-full flex flex-col items-center py-1.5 text-muted-foreground transition-colors hover:text-foreground hover:bg-muted/50 rounded-md"
              >
                <Home className="h-5 w-5" />
                <span className="text-[10px] leading-tight">主页</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">返回项目列表</TooltipContent>
          </Tooltip>
          <div className="mx-3 my-1 border-t border-border/40" role="separator" />
          {mainNavItems.map((item) => {
            const isActive = activeTab === item.id;
            const Icon = item.icon;

            return (
              <Tooltip key={item.id}>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => { setActiveTab(item.id); }}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "studio-nav-button relative w-full flex flex-col items-center py-1.5 transition-colors rounded-md",
                      isActive ? NAV_ACTIVE_CLASS : NAV_IDLE_CLASS
                    )}
                  >
                    {isActive && <span className="cinematic-light-guide" aria-hidden="true" />}
                    <Icon className="h-5 w-5" />
                    <span className="text-[10px] leading-tight">{item.label}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">{item.label}</TooltipContent>
              </Tooltip>
            );
          })}
        </nav>

        <div className="studio-sidebar-bottom mt-auto py-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <a
                href={HELP_REPOSITORY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="studio-nav-button w-full flex flex-col items-center py-1.5 text-muted-foreground hover:text-foreground transition-colors"
              >
                <HelpCircle className="h-4 w-4" />
                <span className="text-[10px] leading-tight">帮助</span>
              </a>
            </TooltipTrigger>
            <TooltipContent side="right">使用帮助</TooltipContent>
          </Tooltip>
          {bottomNavItems.map((item) => {
            const isActive = activeTab === item.id;
            const Icon = item.icon;

            return (
              <Tooltip key={item.id}>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => { setActiveTab(item.id); }}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "studio-nav-button relative w-full flex flex-col items-center py-1.5 transition-colors rounded-md",
                      isActive ? NAV_ACTIVE_CLASS : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {isActive && <span className="cinematic-light-guide" aria-hidden="true" />}
                    <Icon className="h-4 w-4" />
                    <span className="text-[10px] leading-tight">{item.label}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">{item.label}</TooltipContent>
              </Tooltip>
            );
          })}
        </div>
      </div>
    </TooltipProvider>
  );
}
