// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import { useEffect, useState } from "react";
import { InteractionEffects } from "@/components/InteractionEffects";
import { Layout } from "@/components/Layout";
import { Toaster } from "@/components/ui/sonner";
import { GlobalConfirmDialog } from "@/components/GlobalConfirmDialog";
import { UpdateDialog } from "@/components/UpdateDialog";
import { PersistenceFailureBanner } from "@/components/PersistenceFailureBanner";
import { COLOR_PRESETS, useThemeStore } from "@/stores/app/theme-store";
import { useAppSettingsStore } from "@/stores/app/app-settings-store";
import { startSpan } from "@/lib/diagnostics/logger";
import { migrateToProjectStorage, recoverFromLegacy } from "@/lib/storage/storage-migration";
import { installWorkflowSmokeBridge } from "@/lib/studio/workflow-smoke-bridge";
import { remindComfyEngineUpdateOnce } from "@/components/panels/settings/comfy-engine/comfy-engine-update-reminder";
import type { AvailableUpdateInfo } from "@/types/update";

let hasTriggeredStartupUpdateCheck = false;
let hasTriggeredComfyEngineUpdateReminder = false;

function App() {
  const {
    theme,
    colorPreset,
    enableCyberGrid,
    enableFilmVignette,
    enableScanlines,
  } = useThemeStore();
  const { updateSettings, setUpdateSettings } = useAppSettingsStore();
  const [startupMaintenanceDone, setStartupMaintenanceDone] = useState(false);
  const [startupUpdate, setStartupUpdate] = useState<AvailableUpdateInfo | null>(null);
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);

  useEffect(() => {
    if (window.mystudioSmoke?.enabled) installWorkflowSmokeBridge();
  }, []);

  // 首屏先渲染，存储迁移和数据恢复延后到后台执行。
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      (async () => {
        const maintenanceSpan = startSpan({ category: "runtime", level: "info", message: "[App] Startup maintenance started" });
        try {
          await useAppSettingsStore.persist.rehydrate();
          await migrateToProjectStorage();
          await recoverFromLegacy();
        } catch (err) {
          console.error('[App] Startup maintenance error:', err);
        } finally {
          await maintenanceSpan.end({ category: "runtime", level: "info", message: "[App] Startup maintenance finished" });
          if (!cancelled) {
            setStartupMaintenanceDone(true);
          }
        }
      })();
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  // 同步主题到 html 元素
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("light", "dark");
    COLOR_PRESETS.forEach((preset) => {
      root.classList.remove(`theme-preset-${preset.id}`);
    });
    root.classList.add(theme);
    root.classList.add(`theme-preset-${colorPreset}`);
    root.classList.toggle("cyber-grid-disabled", enableCyberGrid === false);
    root.classList.toggle("film-vignette-disabled", enableFilmVignette === false);
    root.classList.toggle("scanlines-disabled", enableScanlines === false);
  }, [theme, colorPreset, enableCyberGrid, enableFilmVignette, enableScanlines]);

  // 全局交互音效由 <InteractionEffects> 在 pointerdown 阶段统一播放。
  // 这里不再挂第二个 click 监听，否则同一次点击会响两层、听感变吵。
  // 取消/关闭语义、[data-no-sound] 和 [data-sound] 已迁移到
  // `lib/sound/interaction-sound.ts` 的意图解析里。

  useEffect(() => {
    if (
      !startupMaintenanceDone ||
      hasTriggeredStartupUpdateCheck ||
      !updateSettings.autoCheckEnabled ||
      !window.appUpdater
    ) {
      return;
    }

    hasTriggeredStartupUpdateCheck = true;
    let cancelled = false;

    (async () => {
      const result = await window.appUpdater?.checkForUpdates({ silent: true });
      if (
        cancelled ||
        !result ||
        !result.success ||
        !result.hasUpdate ||
        !result.update ||
        result.update.latestVersion === updateSettings.ignoredVersion
      ) {
        return;
      }

      setStartupUpdate(result.update);
      setUpdateDialogOpen(true);
    })().catch((error) => {
      console.warn("[App] Auto update check failed:", error);
    });

    return () => {
      cancelled = true;
    };
  }, [startupMaintenanceDone, updateSettings.autoCheckEnabled, updateSettings.ignoredVersion]);

  // ComfyUI 引擎启动更新提醒(09-08 集成,Q10 裁定):启动维护完成后静默查
  // 一次,有新版 toast+直达设置分区;失败静默、不轮询。延后数秒避开应用
  // 自身的更新弹窗,不打架。一次性 fire-and-forget,不随重挂载取消。
  useEffect(() => {
    if (!startupMaintenanceDone || hasTriggeredComfyEngineUpdateReminder) return;
    hasTriggeredComfyEngineUpdateReminder = true;
    window.setTimeout(() => {
      void remindComfyEngineUpdateOnce();
    }, 5000);
  }, [startupMaintenanceDone]);

  return (
    <InteractionEffects>
      <div className="h-screen w-full overflow-hidden">
        <Layout />
        <UpdateDialog
          open={updateDialogOpen}
          onOpenChange={setUpdateDialogOpen}
          updateInfo={startupUpdate}
          onIgnoreVersion={(version) => {
            setUpdateSettings({ ignoredVersion: version });
            setStartupUpdate(null);
          }}
        />
        <Toaster theme={theme} richColors position="top-center" />
        <GlobalConfirmDialog />
        <PersistenceFailureBanner />
      </div>
    </InteractionEffects>
  );
}

export default App;
