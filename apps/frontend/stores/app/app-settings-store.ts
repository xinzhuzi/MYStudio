// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { fileStorage } from "@/lib/storage/indexed-db-storage";
import type { ImageUpscaleMode } from "@/lib/ai/local-image-upscale";
import {
  DEFAULT_COMPATIBILITY_RETRY_ASPECT_RATIO,
  DEFAULT_COMPATIBILITY_RETRY_RESOLUTION,
  DEFAULT_IMAGE_ASPECT_RATIO,
  DEFAULT_IMAGE_RESOLUTION,
  type ImageAspectRatio,
  type ImageResolution,
} from "@/lib/ai/image-size-presets";
import {
  isTimelineRendererId,
  type TimelineRendererId,
} from "@rendering/contracts/timeline-renderer";

export interface ResourceSharingSettings {
  shareCharacters: boolean;
  shareScenes: boolean;
  shareMedia: boolean;
}

export interface StoragePathSettings {
  basePath: string;
}

export interface CacheSettings {
  autoCleanEnabled: boolean;
  autoCleanDays: number;
}
export interface UpdateSettings {
  autoCheckEnabled: boolean;
  ignoredVersion: string;
}
export interface DevelopmentSettings {
  showDevToolsControls: boolean;
}
export interface ImageGenerationSettings {
  defaultAspectRatio: ImageAspectRatio;
  defaultResolution: ImageResolution;
  /**
   * 默认生图模型(09-12 生图路由设置,用户裁定 Q1a):空串=跟随渠道链(现状,
   * 链首本地 Krea2);填模型 id(本地 krea2-turbo/flux2-klein-9b/z-image-turbo/
   * qwen-image-edit-2511 或云端 gpt-image 系等)=工作流未显式指定模型时按此
   * 路由(大模型只走本地 sidecar,云端模型走归属渠道)。请求层兜底
   * (image-workflow/request.ts),存量空 model 工作流自动跟随(Q2a)。
   */
  defaultImageModel: string;
  /** 生图落库前自动轻度去噪(噪点治理 08-29);缺省关,保线稿双边滤波。 */
  autoDenoiseEnabled: boolean;
  /** 本地生图专业流(LoRA)开关:开→本地 provider 请求带 use_lora(Krea2 挂 NSFW LoRA/桥走 NSFW 专业流)。缺省关——深审 A/B 实证对非该类画面有模糊/偏色副作用(D5 裁定)。 */
  localImageLoraEnabled: boolean;
  // 1016 型选择(本地生图):道劫十型名;空串=不指定(产线默认)——云端零影响
  localImageBaseType: string;
  localImageUpscaleMode?: ImageUpscaleMode;
  compatibilityRetryEnabled: boolean;
  compatibilityRetryAspectRatio: ImageAspectRatio;
  compatibilityRetryResolution: ImageResolution;
}
export interface RenderingSettings {
  renderer: TimelineRendererId;
}
export interface ProjectLocationDefaults {
  /** 上次新建项目使用的父目录;目录选择器默认打开位置。 */
  lastParentDir: string;
}
export interface NotificationSettings {
  /** 出片完成系统通知提示音(11-06 render-notify);缺省关=后台通知静音。 */
  renderCompleteSound: boolean;
}

interface AppSettingsState {
  resourceSharing: ResourceSharingSettings;
  storagePaths: StoragePathSettings;
  cacheSettings: CacheSettings;
  updateSettings: UpdateSettings;
  developmentSettings: DevelopmentSettings;
  imageGenerationSettings: ImageGenerationSettings;
  renderingSettings: RenderingSettings;
  projectLocationDefaults: ProjectLocationDefaults;
  notifications: NotificationSettings;
}

interface AppSettingsActions {
  setResourceSharing: (settings: Partial<ResourceSharingSettings>) => void;
  setStoragePaths: (paths: Partial<StoragePathSettings>) => void;
  setCacheSettings: (settings: Partial<CacheSettings>) => void;
  setUpdateSettings: (settings: Partial<UpdateSettings>) => void;
  setDevelopmentSettings: (settings: Partial<DevelopmentSettings>) => void;
  setImageGenerationSettings: (settings: Partial<ImageGenerationSettings>) => void;
  setRenderingSettings: (settings: Partial<RenderingSettings>) => void;
  setProjectLocationDefaults: (defaults: Partial<ProjectLocationDefaults>) => void;
  setNotifications: (settings: Partial<NotificationSettings>) => void;
}

const defaultState: AppSettingsState = {
  resourceSharing: {
    shareCharacters: true,
    shareScenes: true,
    shareMedia: true,
  },
  storagePaths: {
    basePath: "",
  },
  cacheSettings: {
    autoCleanEnabled: false,
    autoCleanDays: 30,
  },
  updateSettings: {
    autoCheckEnabled: true,
    ignoredVersion: "",
  },
  developmentSettings: {
    showDevToolsControls: false,
  },
  imageGenerationSettings: {
    defaultImageModel: "",
    autoDenoiseEnabled: false,
    localImageLoraEnabled: false,
    localImageBaseType: "",
    localImageUpscaleMode: "自动",
    defaultAspectRatio: DEFAULT_IMAGE_ASPECT_RATIO,
    defaultResolution: DEFAULT_IMAGE_RESOLUTION,
    compatibilityRetryEnabled: true,
    compatibilityRetryAspectRatio: DEFAULT_COMPATIBILITY_RETRY_ASPECT_RATIO,
    compatibilityRetryResolution: DEFAULT_COMPATIBILITY_RETRY_RESOLUTION,
  },
  renderingSettings: {
    renderer: "remotion",
  },
  projectLocationDefaults: {
    lastParentDir: "",
  },
  notifications: {
    renderCompleteSound: false,
  },
};

export const useAppSettingsStore = create<AppSettingsState & AppSettingsActions>()(
  persist(
    (set) => ({
      ...defaultState,
      setResourceSharing: (settings) =>
        set((state) => ({
          resourceSharing: { ...state.resourceSharing, ...settings },
        })),
      setStoragePaths: (paths) =>
        set((state) => ({
          storagePaths: { ...state.storagePaths, ...paths },
        })),
      setCacheSettings: (settings) =>
        set((state) => ({
          cacheSettings: { ...state.cacheSettings, ...settings },
        })),
      setUpdateSettings: (settings) =>
        set((state) => ({
          updateSettings: { ...state.updateSettings, ...settings },
        })),
      setDevelopmentSettings: (settings) =>
        set((state) => ({
          developmentSettings: {
            ...defaultState.developmentSettings,
            ...state.developmentSettings,
            ...settings,
          },
        })),
      setImageGenerationSettings: (settings) =>
        set((state) => ({
          imageGenerationSettings: {
            ...defaultState.imageGenerationSettings,
            ...state.imageGenerationSettings,
            ...settings,
          },
        })),
      setRenderingSettings: (settings) =>
        set((state) => ({
          renderingSettings: {
            ...defaultState.renderingSettings,
            ...state.renderingSettings,
            ...settings,
          },
        })),
      setProjectLocationDefaults: (defaults) =>
        set((state) => ({
          projectLocationDefaults: {
            ...state.projectLocationDefaults,
            ...defaults,
          },
        })),
      setNotifications: (settings) =>
        set((state) => ({
          notifications: { ...state.notifications, ...settings },
        })),
    }),
    {
      name: "mystudio-app-settings",
      storage: createJSONStorage(() => fileStorage),
      merge: mergeAppSettingsState,
    }
  )
);

export function mergeAppSettingsState(
  persisted: unknown,
  current: AppSettingsState & AppSettingsActions,
): AppSettingsState & AppSettingsActions {
  const persistedState = persisted && typeof persisted === "object"
    ? persisted as Partial<AppSettingsState>
    : {};
  const persistedRenderer = persistedState.renderingSettings?.renderer;
  // FFmpeg was the pre-Remotion default. Migrate persisted legacy settings to
  // the single normal production renderer instead of silently reopening the old chain.
  const normalizedRenderer = persistedRenderer === "ffmpeg" ? "remotion" : persistedRenderer;
  const persistedLastParentDir = persistedState.projectLocationDefaults?.lastParentDir;
  const persistedImageGen = persistedState.imageGenerationSettings;
  return {
    ...current,
    ...persistedState,
    // 浅合会把旧装机缺失的新字段洗成 undefined——defaultImageModel 逐字段
    // 回填(09-12 生图路由设置):非字符串(含缺省)回落现装默认(空=跟随渠道链)
    imageGenerationSettings: {
      ...current.imageGenerationSettings,
      ...persistedImageGen,
      defaultImageModel: typeof persistedImageGen?.defaultImageModel === "string"
        ? persistedImageGen.defaultImageModel
        : current.imageGenerationSettings.defaultImageModel,
    },
    renderingSettings: {
      renderer: isTimelineRendererId(normalizedRenderer)
        ? normalizedRenderer
        : current.renderingSettings.renderer,
    },
    projectLocationDefaults: {
      lastParentDir: typeof persistedLastParentDir === "string"
        ? persistedLastParentDir
        : current.projectLocationDefaults.lastParentDir,
    },
    // 旧装机缺失的新字段洗回默认(同上浅合防线):声音开关非布尔=回落默认关。
    notifications: {
      renderCompleteSound:
        typeof persistedState.notifications?.renderCompleteSound === "boolean"
          ? persistedState.notifications.renderCompleteSound
          : current.notifications.renderCompleteSound,
    },
  };
}
