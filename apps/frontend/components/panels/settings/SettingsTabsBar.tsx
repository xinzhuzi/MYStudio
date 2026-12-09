import {
  Cloud,
  Coffee,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Palette,
  Plug,
  Server,
  Terminal,
  Upload,
} from "lucide-react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";

export const SETTINGS_TABS = [
  { value: "appearance", label: "外观" },
  { value: "api", label: "云端AI" },
  { value: "plugins", label: "本地配置" },
  { value: "mcp", label: "远程配置" },
  { value: "imageSize", label: "图片规格" },
  { value: "advanced", label: "高级选项" },
  { value: "imagehost", label: "图床配置" },
  { value: "storage", label: "存储" },
  { value: "development", label: "开发" },
  { value: "support", label: "请作者喝杯咖啡" },
] as const;

export const DEFAULT_SETTINGS_TAB = "appearance";
export type SettingsTabId = typeof SETTINGS_TABS[number]["value"];

function renderSettingsTabIcon(value: SettingsTabId) {
  switch (value) {
    case "appearance":
      return <Palette className="h-4 w-4 mr-2" />;
    case "api":
      return <Cloud className="h-4 w-4 mr-2" />;
    case "imageSize":
      return <ImageIcon className="h-4 w-4 mr-2" />;
    case "plugins":
      return <Plug className="h-4 w-4 mr-2" />;
    case "mcp":
      return <Server className="h-4 w-4 mr-2" />;
    case "advanced":
      return <Layers className="h-4 w-4 mr-2" />;
    case "imagehost":
      return <Upload className="h-4 w-4 mr-2" />;
    case "storage":
      return <HardDrive className="h-4 w-4 mr-2" />;
    case "development":
      return <Terminal className="h-4 w-4 mr-2" />;
    case "support":
      return <Coffee className="h-4 w-4 mr-2" />;
  }
}

type SettingsTabsBarProps = {
  isImageHostConfigured: boolean;
};

export function SettingsTabsBar({ isImageHostConfigured }: SettingsTabsBarProps) {
  return (
    <div className="settings-tabs-bar relative min-w-0 shrink-0 overflow-x-auto no-scrollbar border-b border-border">
      <TabsList className="w-max bg-transparent px-6 py-1.5 gap-4">
        {SETTINGS_TABS.map((tab) => (
          <TabsTrigger
            key={tab.value}
            value={tab.value}
            onFocus={(event) => event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" })}
            className="shrink-0 scroll-mx-1 data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-4 h-12"
          >
            {renderSettingsTabIcon(tab.value)}
            {tab.label}
            {tab.value === "imagehost" && isImageHostConfigured && (
              <span className="ml-1 w-2 h-2 bg-success rounded-full" />
            )}
          </TabsTrigger>
        ))}
      </TabsList>
    </div>
  );
}
