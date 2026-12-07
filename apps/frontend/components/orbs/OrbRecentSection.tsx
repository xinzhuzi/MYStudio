"use client";

// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

// 「最近」分区(09-11 中转枢纽裁定):球记录模块跳转,最近到访一键回跳。
// 数据由 use-recent-tabs 供给(离栈者入列,持久化);当前模块不在列。

import {
  LayoutDashboard,
  NotebookTabs,
  Workflow as WorkflowIcon,
  FolderOpen,
  BookOpenText,
  Film,
  Boxes,
  Share2,
  Settings,
} from "lucide-react";
import { OrbSection, type OrbSectionProps } from "./OrbSection";
import { LocalModelsIcon } from "@/components/ui/local-models-icon";
import { tabs as TAB_LABELS } from "@/components/nav-config";
import { useMediaPanelStore, type Tab } from "@/stores/navigation/media-panel-store";

const ENTRY_ICONS: Partial<Record<Tab, typeof LayoutDashboard>> = {
  dashboard: LayoutDashboard,
  overview: NotebookTabs,
  studio: WorkflowIcon,
  assets: FolderOpen,
  freedom: LocalModelsIcon,
  skills: BookOpenText,
  export: Film,
  media: Boxes,
  "self-media": Share2,
  settings: Settings,
};

/** 「最近」分区:模块跳转记录(MRU)。空记录时整区不渲染。 */
export function OrbRecentSection({
  recent,
  open,
  onToggle,
}: Pick<OrbSectionProps, "open" | "onToggle"> & {
  recent: Tab[];
}) {
  const setActiveTab = useMediaPanelStore((state) => state.setActiveTab);
  const activeTab = useMediaPanelStore((state) => state.activeTab);
  const entries = recent.filter((tab) => tab !== activeTab);
  if (entries.length === 0) return null;
  return (
    <OrbSection section="recent" title="最近" open={open} onToggle={onToggle}>
      <div className="grid grid-cols-3 gap-1">
        {entries.map((tab) => {
          const Icon = ENTRY_ICONS[tab];
          return (
              <button
                key={tab}
                type="button"
                data-orb-recent={tab}
                className="group flex items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground motion-reduce:transition-none"
                onClick={() => setActiveTab(tab)}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-muted/40 text-foreground/70 transition-colors group-hover:bg-muted/70 group-hover:text-foreground motion-reduce:transition-none">
                  {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden /> : null}
                </span>
                <span className="truncate">{TAB_LABELS[tab]?.label ?? tab}</span>
              </button>
          );
        })}
      </div>
    </OrbSection>
  );
}
