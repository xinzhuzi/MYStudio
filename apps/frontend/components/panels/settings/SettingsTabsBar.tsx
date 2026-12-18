import { useEffect, useRef, useState } from "react";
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
import { cn } from "@/lib/utils";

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

/** 溢出判定容差:亚像素舍入下末端不留 1-2px 假滚动条。 */
const SCROLL_EDGE_EPSILON_PX = 2;

export function SettingsTabsBar({ isImageHostConfigured }: SettingsTabsBarProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  // 左右渐隐提示由真实滚动位置驱动:scroll 事件 + ResizeObserver(容器或标签列表
  // 尺寸变化)双触发;无 ResizeObserver 的环境(旧内核/测试垫片缺位)容错不报错。
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const sync = () => {
      setCanScrollLeft(scroller.scrollLeft > SCROLL_EDGE_EPSILON_PX);
      setCanScrollRight(
        scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - SCROLL_EDGE_EPSILON_PX,
      );
    };
    sync();
    scroller.addEventListener("scroll", sync, { passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    observer?.observe(scroller);
    if (scroller.firstElementChild) observer?.observe(scroller.firstElementChild);
    return () => {
      scroller.removeEventListener("scroll", sync);
      observer?.disconnect();
    };
  }, []);

  return (
    <div className="relative min-w-0 shrink-0">
      <div ref={scrollRef} className="settings-tabs-bar overflow-x-auto no-scrollbar">
        <TabsList className="w-max bg-transparent px-6 py-1.5 gap-4">
          {SETTINGS_TABS.map((tab) => (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              onFocus={(event) => event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" })}
              className="shrink-0 scroll-mx-8 data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-4 h-12"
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
      {/* 纯 CSS 渐隐遮罩(类定义在 index.css,避免 TSX 写 bg-gradient-to-* 触发 design-lint R3) */}
      <span
        aria-hidden="true"
        className={cn("settings-tabs-fade-left", canScrollLeft ? "opacity-100" : "opacity-0")}
      />
      <span
        aria-hidden="true"
        className={cn("settings-tabs-fade-right", canScrollRight ? "opacity-100" : "opacity-0")}
      />
    </div>
  );
}
