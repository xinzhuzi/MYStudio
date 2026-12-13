import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useAppSettingsStore } from "@/stores/app/app-settings-store";
import { requestConfirm } from "@/stores/app/confirm-dialog-store";
import type { DiagnosticsLogInfo } from "@/types/diagnostics";
import { getDiagnosticsBridge } from "@/lib/bridge/diagnostics";

export function useDevelopmentSettings() {
  const settings = useAppSettingsStore((state) => state.developmentSettings);
  const setSettings = useAppSettingsStore((state) => state.setDevelopmentSettings);
  const [isOpeningDevTools, setIsOpeningDevTools] = useState(false);
  const [diagnosticsInfo, setDiagnosticsInfo] = useState<DiagnosticsLogInfo | null>(null);
  const [isDiagnosticsLoading, setIsDiagnosticsLoading] = useState(false);
  const [isExportingDiagnostics, setIsExportingDiagnostics] = useState(false);
  const [isClearingDiagnostics, setIsClearingDiagnostics] = useState(false);
  const hasDevTools = typeof window !== "undefined" && !!window.electronAPI?.openDevTools;
  const diagnosticsBridge = getDiagnosticsBridge();
  const hasDiagnostics = Boolean(diagnosticsBridge);
  const diagnosticsDirectory = diagnosticsInfo?.directory;
  const diagnosticsRevision = useRef(0);
  const clearPending = useRef(false);
  useLayoutEffect(() => () => { diagnosticsRevision.current += 1; }, [diagnosticsBridge, diagnosticsDirectory]);

  const refreshDiagnostics = useCallback(async () => {
    const diagnostics = getDiagnosticsBridge();
    if (!diagnostics) return;
    setIsDiagnosticsLoading(true);
    try {
      setDiagnosticsInfo(await diagnostics.getInfo());
    } catch (error) {
      console.error("[DevelopmentSettings] Failed to load diagnostics info:", error);
    } finally {
      setIsDiagnosticsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (hasDiagnostics) void refreshDiagnostics();
  }, [hasDiagnostics, refreshDiagnostics]);

  const openDevTools = useCallback(async () => {
    if (!window.electronAPI?.openDevTools) {
      toast.error("请在桌面应用中使用此功能");
      return;
    }
    setIsOpeningDevTools(true);
    try {
      const result = await window.electronAPI.openDevTools();
      result.success ? toast.success("控制台已打开") : toast.error(result.error || "打开控制台失败");
    } catch (error) {
      console.error("[DevelopmentSettings] Failed to open DevTools:", error);
      toast.error("打开控制台失败");
    } finally {
      setIsOpeningDevTools(false);
    }
  }, []);

  const openDiagnosticsFolder = useCallback(async () => {
    const diagnostics = getDiagnosticsBridge();
    if (!diagnostics) {
      toast.error("请在桌面应用中使用此功能");
      return;
    }
    const result = await diagnostics.openFolder();
    result.success ? toast.success("日志文件夹已打开") : toast.error(result.error || "打开日志文件夹失败");
  }, []);

  const exportDiagnostics = useCallback(async () => {
    const diagnostics = getDiagnosticsBridge();
    if (!diagnostics) {
      toast.error("请在桌面应用中使用此功能");
      return;
    }
    setIsExportingDiagnostics(true);
    try {
      const result = await diagnostics.exportBundle();
      if (result.success) {
        toast.success("诊断包已导出");
        await refreshDiagnostics();
      } else {
        toast.error(result.error || "导出诊断包失败");
      }
    } finally {
      setIsExportingDiagnostics(false);
    }
  }, [refreshDiagnostics]);

  const clearDiagnostics = useCallback(async () => {
    if (clearPending.current) return;
    const diagnostics = getDiagnosticsBridge();
    if (!diagnostics) {
      toast.error("请在桌面应用中使用此功能");
      return;
    }
    clearPending.current = true;
    const revision = diagnosticsRevision.current;
    const isCurrent = () => diagnosticsRevision.current === revision && getDiagnosticsBridge() === diagnostics;
    try {
      if (!(await requestConfirm({
        title: "清理本机诊断日志",
        description: "已保存的日志将被删除，不能再导出这些诊断记录。项目资产和配置不受影响。",
        confirmText: "清理日志",
        variant: "destructive",
      })) || !isCurrent()) return;
      setIsClearingDiagnostics(true);
      try {
        const result = await diagnostics.clear();
        if (!isCurrent()) return;
        if (result.success) {
          toast.success(`已清理 ${result.removedFiles} 个日志文件`);
          await refreshDiagnostics();
        } else {
          toast.error(result.error || "清理诊断日志失败");
        }
      } finally {
        setIsClearingDiagnostics(false);
      }
    } finally {
      clearPending.current = false;
    }
  }, [refreshDiagnostics]);

  return {
    settings,
    setSettings,
    hasDevTools,
    isOpeningDevTools,
    openDevTools,
    hasDiagnostics,
    diagnosticsInfo,
    isDiagnosticsLoading,
    isExportingDiagnostics,
    isClearingDiagnostics,
    refreshDiagnostics,
    openDiagnosticsFolder,
    exportDiagnostics,
    clearDiagnostics,
  };
}
