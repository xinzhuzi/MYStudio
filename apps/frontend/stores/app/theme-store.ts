// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type Theme = "light" | "dark";
export type ColorPresetId =
  | "eyeCare"
  | "warmPaper"
  | "sageInk"
  | "neutral"
  | "blueprint"
  | "mist"
  | "porcelain"
  | "lavender"
  | "cinema"
  | "graphite"
  | "midnight"
  | "ink"
  | "ember";

export interface ColorPreset {
  id: ColorPresetId;
  name: string;
  mode: Theme;
  description: string;
  surfaceColor: string;
  cardColor: string;
  color: string;
  accentColor: string;
  gradient: string;
  tags: string[];
}

export const COLOR_PRESETS: ColorPreset[] = [
  {
    id: "eyeCare",
    name: "豆绿制片纸",
    mode: "light",
    description: "低饱和豆绿纸面，适合长时间写作、审阅和素材整理。",
    surfaceColor: "#DBE7DA",
    cardColor: "#F2F6F1",
    color: "#25653C",
    accentColor: "#C9DED1",
    gradient: "linear-gradient(135deg, #F2F6F1 0%, #DBE7DA 52%, #25653C 100%)",
    tags: ["护眼柔光", "长文写作", "舒缓防疲劳"],
  },
  {
    id: "warmPaper",
    name: "暖纸剧本台",
    mode: "light",
    description: "柔和暖纸底，适合剧本、设定和长文本编辑。",
    surfaceColor: "#EDE9E3",
    cardColor: "#FAF8F6",
    color: "#80451E",
    accentColor: "#E2D8CA",
    gradient: "linear-gradient(135deg, #FAF8F6 0%, #EDE9E3 52%, #80451E 100%)",
    tags: ["复古纸质", "剧本梗概", "典雅文学"],
  },
  {
    id: "sageInk",
    name: "鼠尾草档案",
    mode: "light",
    description: "灰绿档案台，适合素材归档和长时间资料管理。",
    surfaceColor: "#E1E7E2",
    cardColor: "#F5F7F5",
    color: "#24603D",
    accentColor: "#C8DACC",
    gradient: "linear-gradient(135deg, #F5F7F5 0%, #E1E7E2 52%, #24603D 100%)",
    tags: ["鼠尾草绿", "素材归档", "沉静冷淡"],
  },
  {
    id: "neutral",
    name: "日间剪辑灰",
    mode: "light",
    description: "中性浅灰工作台，适合白天剪辑和资产管理。",
    surfaceColor: "#EAEBEE",
    cardColor: "#FBFBFB",
    color: "#155CAC",
    accentColor: "#D1DBE5",
    gradient: "linear-gradient(135deg, #FBFBFB 0%, #EAEBEE 52%, #155CAC 100%)",
    tags: ["工业中性", "日间剪辑", "高对比度"],
  },
  {
    id: "blueprint",
    name: "青蓝蓝图台",
    mode: "light",
    description: "青蓝冷调工作台，适合配置、流程和密集参数界面。",
    surfaceColor: "#E1E9EC",
    cardColor: "#F6F8F9",
    color: "#146985",
    accentColor: "#C8DDE4",
    gradient: "linear-gradient(135deg, #F6F8F9 0%, #E1E9EC 52%, #146985 100%)",
    tags: ["工程蓝图", "节点工作流", "清晰高亮"],
  },
  {
    id: "mist",
    name: "雾蓝参数台",
    mode: "light",
    description: "低饱和蓝灰，适合表格、工作流和参数配置。",
    surfaceColor: "#E2E6EB",
    cardColor: "#F6F7F9",
    color: "#2154AB",
    accentColor: "#CCD3E1",
    gradient: "linear-gradient(135deg, #F6F7F9 0%, #E2E6EB 52%, #2154AB 100%)",
    tags: ["冷调雾蓝", "密集表格", "参数调试"],
  },
  {
    id: "porcelain",
    name: "瓷灰展映台",
    mode: "light",
    description: "比纯白更柔和的瓷灰底，适合展示、概览和项目首页。",
    surfaceColor: "#EDEAE6",
    cardColor: "#FAF9F8",
    color: "#136C96",
    accentColor: "#D0DDE2",
    gradient: "linear-gradient(135deg, #FAF9F8 0%, #EDEAE6 52%, #136C96 100%)",
    tags: ["高雅瓷灰", "作品展映", "项目大堂"],
  },
  {
    id: "lavender",
    name: "雾紫资产台",
    mode: "light",
    description: "低饱和紫灰调，适合创意资产、角色和风格管理。",
    surfaceColor: "#E6E4EC",
    cardColor: "#F8F7FA",
    color: "#5B2FA7",
    accentColor: "#D6D0E2",
    gradient: "linear-gradient(135deg, #F8F7FA 0%, #E6E4EC 52%, #5B2FA7 100%)",
    tags: ["梦幻雾紫", "角色资产", "创意概念"],
  },
  {
    id: "cinema",
    name: "Cine Black",
    mode: "dark",
    description: "电影暗房黑，适合首页、预览画面、分镜和夜间制作。",
    surfaceColor: "#090B0E",
    cardColor: "#16191E",
    color: "#20A6E9",
    accentColor: "#F2AD36",
    gradient: "linear-gradient(135deg, #090B0E 0%, #16191E 52%, #20A6E9 100%)",
    tags: ["电影监看", "变形宽银幕", "黄金琥珀点缀"],
  },
  {
    id: "graphite",
    name: "Graphite Cut",
    mode: "dark",
    description: "石墨深灰剪辑台，适合时间线和多面板操作。",
    surfaceColor: "#121314",
    cardColor: "#202225",
    color: "#209FD9",
    accentColor: "#209FD9",
    gradient: "linear-gradient(135deg, #121314 0%, #202225 52%, #209FD9 100%)",
    tags: ["钛合金石墨", "多轨剪辑", "高精仪表"],
  },
  {
    id: "midnight",
    name: "Midnight Blue",
    mode: "dark",
    description: "午夜蓝黑低亮度，适合夜间创作和画面预览。",
    surfaceColor: "#0B0E13",
    cardColor: "#191D24",
    color: "#4193F1",
    accentColor: "#9673E8",
    gradient: "linear-gradient(135deg, #0B0E13 0%, #191D24 52%, #4193F1 100%)",
    tags: ["星空夜幕", "极微光环境", "霓虹紫韵"],
  },
  {
    id: "ink",
    name: "Ink Noir",
    mode: "dark",
    description: "黑客矩阵黑场，带有代码雨网格脉冲与极佳的防疲劳视感。",
    surfaceColor: "#0B0D0F",
    cardColor: "#181C1F",
    color: "#26BAA7",
    accentColor: "#26BAA7",
    gradient: "linear-gradient(135deg, #0B0D0F 0%, #181C1F 52%, #26BAA7 100%)",
    tags: ["黑客帝国", "矩阵网格", "荧光绿光脉冲"],
  },
  {
    id: "ember",
    name: "Ember Grade",
    mode: "dark",
    description: "暖琥珀火山暗场，适合概念、角色和热烈氛围资产。",
    surfaceColor: "#0F0C0A",
    cardColor: "#1F1A18",
    color: "#F17C22",
    accentColor: "#F6AE31",
    gradient: "linear-gradient(135deg, #0F0C0A 0%, #1F1A18 52%, #F17C22 100%)",
    tags: ["胶片火花", "熔岩暗场", "热烈氛围"],
  },
];

interface ThemeState {
  theme: Theme;
  colorPreset: ColorPresetId;
  enableCyberGrid: boolean;
  enableFilmVignette: boolean;
  enableScanlines: boolean;
  setTheme: (theme: Theme) => void;
  setColorPreset: (colorPreset: ColorPresetId) => void;
  toggleTheme: () => void;
  toggleCyberGrid: () => void;
  toggleFilmVignette: () => void;
  toggleScanlines: () => void;
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      theme: "dark",
      colorPreset: "cinema",
      enableCyberGrid: true,
      enableFilmVignette: true,
      enableScanlines: true,
      setTheme: (theme) => set({ theme }),
      setColorPreset: (colorPreset) => {
        const preset = COLOR_PRESETS.find((item) => item.id === colorPreset);
        set({ colorPreset, theme: preset?.mode ?? get().theme });
      },
      toggleTheme: () => {
        const nextTheme = get().theme === "dark" ? "light" : "dark";
        set({
          theme: nextTheme,
          colorPreset: nextTheme === "dark" ? "cinema" : "eyeCare",
        });
      },
      toggleCyberGrid: () => set((state) => ({ enableCyberGrid: !state.enableCyberGrid })),
      toggleFilmVignette: () => set((state) => ({ enableFilmVignette: !state.enableFilmVignette })),
      toggleScanlines: () => set((state) => ({ enableScanlines: !state.enableScanlines })),
    }),
    {
      name: "mystudio-theme",
      storage: createJSONStorage(() => {
        const storage = localStorage;
        const legacyKey = ["mo", "yin"].join("") + "-theme";
        return {
          getItem: (name) => storage.getItem(name) || storage.getItem(legacyKey),
          setItem: (name, value) => storage.setItem(name, value),
          removeItem: (name) => storage.removeItem(name),
        };
      }),
      merge: (persisted, current) => {
        const saved = persisted as Partial<ThemeState> | null | undefined;
        const theme = saved?.theme === "light" ? "light" : "dark";
        const preset = saved?.theme === theme
          ? COLOR_PRESETS.find((item) => item.id === saved.colorPreset && item.mode === theme)
          : undefined;
        return {
          ...current,
          theme,
          colorPreset: preset?.id ?? (theme === "light" ? "eyeCare" : "cinema"),
          enableCyberGrid: typeof saved?.enableCyberGrid === "boolean" ? saved.enableCyberGrid : current.enableCyberGrid,
          enableFilmVignette: typeof saved?.enableFilmVignette === "boolean" ? saved.enableFilmVignette : current.enableFilmVignette,
          enableScanlines: typeof saved?.enableScanlines === "boolean" ? saved.enableScanlines : current.enableScanlines,
        };
      },
    }
  )
);
