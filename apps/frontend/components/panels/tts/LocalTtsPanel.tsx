"use client";

import { type ChangeEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { getStorageManagerBridge } from "@/lib/bridge/storage-manager";
import { getStudioAssetsBridge } from "@/lib/bridge/studio-assets";
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  TTS_MODEL_GROUPS,
  applyModelStatuses,
  groupTtsModelsByPurpose,
} from "@/lib/tts/model-catalog";
import {
  getAllPresetVoices,
  getDefaultModelSizeForEngine,
  resolvePresetVoiceSelection,
  supportsVoiceInstruction,
  validateVoiceProfileForGeneration,
} from "@/lib/tts/voice-profile-capabilities";
import {
  cancelModelDownload,
  deleteModel,
  downloadModel,
  getActiveTasks,
  getModelCacheDir,
  getModelStatus,
  getTtsRuntimeStatus,
  migrateTtsRuntimeStorage,
  scanTtsModelInventory,
  setTtsModelCacheDir,
  startTtsRuntime,
  stopTtsRuntime,
  subscribeModelProgress,
  unloadModel,
} from "@/lib/tts/client";
import type { TtsActiveTasksResponse, TtsEngine, TtsModelCacheInfo, TtsModelRow, TtsRuntimeStatus } from "@/types/tts";
import { useTtsStore } from "@/stores/tts/tts-store";
import { useAppSettingsStore } from "@/stores/app/app-settings-store";
import { requestConfirm, type ConfirmRequestOptions } from "@/stores/app/confirm-dialog-store";
import { VoiceProfileSection } from "./VoiceProfileSection";
import { LocalTtsRuntimeCard } from "./LocalTtsRuntimeCard";
import { applyLocalTtsRuntimeStatus } from "./local-tts-panel-lifecycle";
import {
  getLocalTtsModelState,
  type ModelProgressEvent,
} from "./local-tts-model-state";
import {
  ErrorBanner,
  LocalTtsModelDetailsDialog,
  LocalTtsPanelHeader,
  ModelRow,
  VoiceProfileSelect,
} from "./LocalTtsPanelPresentation";

const purposeGroups = groupTtsModelsByPurpose();

type LocalTtsPanelProps = {
  embedded?: boolean;
};
type RuntimeAction = "start" | "stop";
type ProgressSubscription = { close?: () => void };

export function LocalTtsPanel({ embedded = false }: LocalTtsPanelProps) {
  const [runtimeStatus, setRuntimeStatus] = useState<TtsRuntimeStatus | null>(null);
  const [modelCacheInfo, setModelCacheInfo] = useState<TtsModelCacheInfo | null>(null);
  const [rows, setRows] = useState<TtsModelRow[]>(() => applyModelStatuses([]));
  const [activeTasks, setActiveTasks] = useState<TtsActiveTasksResponse>({ downloads: [], generations: [] });
  const [progressByModel, setProgressByModel] = useState<Record<string, ModelProgressEvent>>({});
  const [selectedModel, setSelectedModel] = useState<TtsModelRow | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [busyModels, setBusyModels] = useState<ReadonlySet<string>>(() => new Set());
  const pendingModels = useRef(new Set<string>());
  const runtimeAction = useRef<RuntimeAction | null>(null);
  const refreshVersion = useRef(0);
  const setupPollRef = useRef<number | undefined>(undefined);
  const [applyingModelCacheDir, setApplyingModelCacheDir] = useState(false);
  const [migratingStorage, setMigratingStorage] = useState(false);
  const [draftModelCacheDir, setDraftModelCacheDir] = useState("");
  const [modelCacheDirty, setModelCacheDirty] = useState(false);
  const modelCacheDirtyRef = useRef(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [newProfileName, setNewProfileName] = useState("旁白声线");
  // 隐藏引擎方向：用户只看到"音色"或"克隆"两个来源；
  // preset 模式下引擎由音色 ID 自动 derive，clone 模式才需要用户显式选引擎
  const [newProfileMode, setNewProfileMode] = useState<"preset" | "clone">("preset");
  const [newProfileEngine, setNewProfileEngine] = useState<TtsEngine>("qwen");
  const [newProfileLanguage, setNewProfileLanguage] = useState("zh");
  const [newProfileModelSize, setNewProfileModelSize] = useState("0.6B");
  const [newProfileReferencePath, setNewProfileReferencePath] = useState("");
  const [newProfileReferenceText, setNewProfileReferenceText] = useState("");
  // 统一音色 ID，格式 `${engine}:${voiceId}`；空串 = 未选
  const [newProfileVoiceId, setNewProfileVoiceId] = useState<string>("");
  const [newProfileInstruct, setNewProfileInstruct] = useState("");
  const [uploadingReference, setUploadingReference] = useState(false);
  const referenceInputRef = useRef<HTMLInputElement>(null);
  const subscriptions = useRef(new Map<string, ProgressSubscription>());
  const mountedRef = useRef(true);
  const confirmationPending = useRef(false);
  const cacheChangePending = useRef(false);
  const runtimeRevision = useRef(0);
  const modelRevision = useRef(0);
  const runtimeScope = JSON.stringify([runtimeStatus?.running, runtimeStatus?.pid, runtimeStatus?.baseUrl, runtimeStatus?.setupStage,
    runtimeStatus?.modelCacheDir, runtimeStatus?.storageLayout, modelCacheInfo?.path, modelCacheInfo?.download_path,
    modelCacheInfo?.scan_paths]);
  const catalogSelection = rows.find((row) => row.modelName === selectedModel?.modelName);
  const modelScope = JSON.stringify(catalogSelection && [
    catalogSelection.modelName, catalogSelection.modelCacheDir, catalogSelection.modelRepoPath,
    catalogSelection.backendRepoId, catalogSelection.sizeMb,
    getLocalTtsModelState(catalogSelection, progressByModel[catalogSelection.modelName]),
  ]);
  useLayoutEffect(() => () => { runtimeRevision.current += 1; }, [runtimeScope]);
  useLayoutEffect(() => () => { modelRevision.current += 1; }, [modelScope]);
  const voiceProfilesById = useTtsStore((state) => state.voiceProfiles);
  const createVoiceProfile = useTtsStore((state) => state.createVoiceProfile);
  const voiceProfiles = useMemo(() => Object.values(voiceProfilesById), [voiceProfilesById]);

  const groupedRows = useMemo(() => {
    const byName = new Map(rows.map((row) => [row.modelName, row]));
    return TTS_MODEL_GROUPS.map((group) => ({
      ...group,
      models: group.models.map((model) => byName.get(model.modelName)).filter(Boolean) as TtsModelRow[],
    }));
  }, [rows]);

  // 统一音色库：所有引擎的预设音色合并展示
  const unifiedPresetVoices = useMemo(
    () => getAllPresetVoices(newProfileLanguage),
    [newProfileLanguage],
  );

  // preset 模式：引擎从音色 ID 派生
  const presetSelection = useMemo(
    () => (newProfileMode === "preset" ? resolvePresetVoiceSelection(newProfileVoiceId, newProfileLanguage) : null),
    [newProfileMode, newProfileVoiceId, newProfileLanguage],
  );
  const newProfileType: "reference" | "preset" = newProfileMode === "preset" ? "preset" : "reference";

  const handleEngineChange = (engine: TtsEngine) => {
    setNewProfileEngine(engine);
    setNewProfileModelSize(getDefaultModelSizeForEngine(engine) || "default");
    if (!supportsVoiceInstruction(engine)) {
      setNewProfileInstruct("");
    }
  };

  const handleLanguageChange = (language: string) => {
    setNewProfileLanguage(language);
    // 切语言时清空已选音色（语言不再匹配）
    setNewProfileVoiceId("");
  };

  const handleModeChange = (mode: "preset" | "clone") => {
    setNewProfileMode(mode);
    setNewProfileVoiceId("");
    setNewProfileReferencePath("");
    setNewProfileReferenceText("");
  };

  const clearProgressSubscriptions = useCallback(() => {
    const active = Array.from(subscriptions.current.values());
    subscriptions.current.clear();
    active.forEach(({ close }) => close?.());
  }, []);

  const attachProgress = useCallback(async (modelName: string) => {
    if (!mountedRef.current || subscriptions.current.has(modelName)) return;
    const subscription: ProgressSubscription = {};
    subscriptions.current.set(modelName, subscription);
    const isCurrent = () => subscriptions.current.get(modelName) === subscription;
    const detach = () => {
      if (!isCurrent()) return;
      subscriptions.current.delete(modelName);
      subscription.close?.();
    };
    try {
      const close = await subscribeModelProgress(
        modelName,
        (event) => {
          if (!isCurrent()) return;
          const next = event as ModelProgressEvent;
          setProgressByModel((prev) => ({ ...prev, [modelName]: next }));
          if (next.status === "error" && next.error) {
            setErrors((prev) => ({ ...prev, [modelName]: next.error || "下载失败" }));
          }
          if (next.status === "complete") {
            toast.success(`${modelName} 下载完成`);
          }
          if (next.status === "complete" || next.status === "error" || next.status === "idle") {
            detach();
          }
        },
        detach,
      );
      // The first poll may finish after teardown or emit a terminal event before returning the disposer.
      if (isCurrent()) subscription.close = close;
      else close();
    } catch (error) {
      if (!isCurrent()) return;
      detach();
      setErrors((prev) => ({ ...prev, [modelName]: error instanceof Error ? error.message : "订阅下载进度失败" }));
    }
  }, []);

  const refresh = useCallback(async (action: RuntimeAction | null = null) => {
    if (!mountedRef.current || runtimeAction.current !== action) return;
    const version = ++refreshVersion.current;
    const isCurrent = () => mountedRef.current && refreshVersion.current === version;
    setRefreshing(true);
    try {
      const status = await getTtsRuntimeStatus();
      if (!isCurrent()) return;
      setRuntimeStatus(status);
      if (!modelCacheDirtyRef.current) {
        setDraftModelCacheDir(status.modelCacheDir || "");
      }
      if (!status.running) {
        clearProgressSubscriptions();
        // Backend is stopped: use the offline model inventory (managed Python
        // scanner, no HTTP server, no network) so users still see which models
        // are already downloaded. Fail-closed to an empty catalog on errors.
        const [inventory] = await Promise.all([scanTtsModelInventory().catch(() => [])]);
        if (!isCurrent()) return;
        setModelCacheInfo(null);
        setRows(applyModelStatuses(inventory));
        setActiveTasks({ downloads: [], generations: [] });
        setErrors((prev) => {
          const next = { ...prev };
          delete next.runtime;
          return next;
        });
        return status;
      }
      const [modelStatus, tasks, cacheInfo] = await Promise.all([
        getModelStatus(),
        getActiveTasks(),
        getModelCacheDir(),
      ]);
      if (!isCurrent()) return;
      setModelCacheInfo(cacheInfo);
      setRows(applyModelStatuses(modelStatus.models));
      setActiveTasks(tasks);
      tasks.downloads.forEach((task) => {
        if (task.model_name) void attachProgress(task.model_name);
      });
      setErrors((prev) => {
        const next = { ...prev };
        delete next.runtime;
        return next;
      });
      return status;
    } catch (error) {
      if (!isCurrent()) return;
      setErrors((prev) => ({ ...prev, runtime: error instanceof Error ? error.message : "刷新本地 TTS 状态失败" }));
      return null;
    } finally {
      if (isCurrent()) setRefreshing(false);
    }
  }, [attachProgress, clearProgressSubscriptions]);

  useEffect(() => {
    mountedRef.current = true;
    let disposed = false;
    // 延迟检查，避免切换侧边栏时阻塞
    const delay = setTimeout(() => {
      if (disposed) return;
      void refresh();
    }, 500);
    return () => {
      disposed = true;
      mountedRef.current = false;
      refreshVersion.current += 1;
      clearTimeout(delay);
      window.clearInterval(setupPollRef.current);
      setupPollRef.current = undefined;
      clearProgressSubscriptions();
    };
  }, [clearProgressSubscriptions, refresh]);

  const runtimeRunning = runtimeStatus?.running === true;
  useEffect(() => {
    if (!runtimeRunning) return;
    let polling = false;
    const timer = window.setInterval(() => {
      if (polling || runtimeAction.current) return;
      polling = true;
      void refresh().finally(() => { polling = false; });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [refresh, runtimeRunning]);

  useEffect(() => () => {
    mountedRef.current = false;
  }, []);

  useEffect(() => {
    setSelectedModel((current) => {
      if (!current) return current;
      return rows.find((row) => row.modelName === current.modelName) ?? current;
    });
  }, [rows]);

  const handleStart = async () => {
    if (runtimeAction.current || confirmationPending.current) return;
    runtimeAction.current = "start";
    refreshVersion.current += 1;
    setRefreshing(false);
    setStarting(true);
    try {
      const setupPoll = window.setInterval(() => {
        void getTtsRuntimeStatus()
          .then((status) => {
            if (setupPollRef.current === setupPoll) applyLocalTtsRuntimeStatus(mountedRef.current, status, setRuntimeStatus);
          })
          .catch(() => {});
      }, 500);
      setupPollRef.current = setupPoll;
      const result = await startTtsRuntime();
      window.clearInterval(setupPollRef.current);
      setupPollRef.current = undefined;
      if (!mountedRef.current) return;
      if (result.success) {
        toast.success("本地 TTS 后端已启动");
      } else {
        toast.error(result.error || "本地 TTS 后端启动失败");
      }
      await refresh("start");
    } catch (error) {
      if (mountedRef.current) toast.error(error instanceof Error ? error.message : "启动失败");
    } finally {
      window.clearInterval(setupPollRef.current);
      setupPollRef.current = undefined;
      runtimeAction.current = null;
      if (mountedRef.current) setStarting(false);
    }
  };

  const handleManualRefresh = async () => {
    const status = await refresh();
    if (status === undefined || !mountedRef.current) return;
    if (!status) {
      toast.error("本地 TTS 状态刷新失败");
      return;
    }
    toast.success(`已刷新：${status.running ? (status.managed === false ? "运行中（残留进程）" : "运行中") : "未运行"}`);
  };

  const handleStop = async () => {
    if (runtimeAction.current || confirmationPending.current) return;
    runtimeAction.current = "stop";
    refreshVersion.current += 1;
    setRefreshing(false);
    setStopping(true);
    try {
      const result = await stopTtsRuntime();
      if (!result.success) throw new Error(result.error || "本地 TTS 后端停止失败");
      if (!mountedRef.current) return;
      toast.success("本地 TTS 后端已停止");
      await refresh("stop");
    } catch (error) {
      if (mountedRef.current) toast.error(error instanceof Error ? error.message : "本地 TTS 后端停止失败");
    } finally {
      runtimeAction.current = null;
      if (mountedRef.current) setStopping(false);
    }
  };

  const runConfirmedAction = async (options: ConfirmRequestOptions, run: () => Promise<void>, model = false) => {
    if (!mountedRef.current || confirmationPending.current || runtimeAction.current ||
        cacheChangePending.current || pendingModels.current.size > 0) return;
    confirmationPending.current = true;
    const runtime = runtimeRevision.current;
    const selection = modelRevision.current;
    const basePath = useAppSettingsStore.getState().storagePaths.basePath;
    let stale = false;
    const unsubscribe = useAppSettingsStore.subscribe((state) => { stale ||= state.storagePaths.basePath !== basePath; });
    try {
      if (!(await requestConfirm(options)) || stale || !mountedRef.current || runtimeRevision.current !== runtime ||
          (model && modelRevision.current !== selection)) return;
      await run();
    } finally {
      unsubscribe();
      confirmationPending.current = false;
    }
  };

  const handleMigrateStorage = () => {
    const layout = runtimeStatus?.storageLayout;
    if (layout?.migrationState !== "ready") return;
    return runConfirmedAction({
      title: `迁移旧版 TTS 数据到「${layout.rootDir}」`,
      description: "将停止本地 TTS，并移动旧目录及 Hugging Face 模型。校验发现内容不一致时会取消迁移。",
      confirmText: "迁移 TTS 数据",
    }, async () => {
      setMigratingStorage(true);
      try {
        const result = await migrateTtsRuntimeStorage();
        if (result.success) toast.success("TTS 文件夹已迁移");
        else toast.error(result.error || "TTS 文件夹迁移失败");
        await refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "TTS 文件夹迁移失败");
      } finally {
        if (mountedRef.current) setMigratingStorage(false);
      }
    });
  };

  const handleModelCacheInputChange = (value: string) => {
    setDraftModelCacheDir(value);
    setModelCacheDirty(true); modelCacheDirtyRef.current = true;
  };

  const handleApplyModelCacheDir = async (dirPath = draftModelCacheDir) => {
    if (confirmationPending.current || cacheChangePending.current) return;
    if (runtimeStatus?.running) {
      toast.error("请先停止本地 TTS，再切换模型缓存路径");
      return;
    }
    const nextDir = dirPath.trim();
    if (!nextDir) {
      toast.error("请输入模型缓存路径");
      return;
    }
    cacheChangePending.current = true;
    setApplyingModelCacheDir(true);
    try {
      const result = await setTtsModelCacheDir(nextDir);
      if (!result.success) {
        toast.error(result.error || "模型缓存路径切换失败");
        await refresh();
        return;
      }
      setModelCacheDirty(false); modelCacheDirtyRef.current = false;
      setDraftModelCacheDir(result.status?.modelCacheDir || nextDir);
      toast.success("模型缓存路径已切换");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "模型缓存路径切换失败");
    } finally {
      cacheChangePending.current = false;
      setApplyingModelCacheDir(false);
    }
  };

  const handleSelectModelCacheDir = async () => {
    const storageManager = getStorageManagerBridge();
    if (!storageManager?.selectDirectory) {
      toast.error("选择文件夹仅在桌面应用中可用");
      return;
    }
    const dir = await storageManager.selectDirectory();
    if (!dir) return;
    setDraftModelCacheDir(dir);
    setModelCacheDirty(true); modelCacheDirtyRef.current = true;
    await handleApplyModelCacheDir(dir);
  };

  const handleOpenModelCacheDir = async () => {
    const target = runtimeStatus?.modelCacheDir?.trim();
    if (!target || !window.electronAPI?.openPath) {
      toast.error("没有可打开的模型目录");
      return;
    }
    try {
      const result = await window.electronAPI.openPath(target);
      if (!result.success) toast.error(result.error || "打开模型目录失败");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "打开模型目录失败");
    }
  };

  const handleResetModelCacheDir = async () => {
    const defaultDir = runtimeStatus?.defaultModelCacheDir?.trim();
    if (!defaultDir) {
      toast.error("默认模型目录尚未读取");
      return;
    }
    setDraftModelCacheDir(defaultDir);
    setModelCacheDirty(true); modelCacheDirtyRef.current = true;
    await handleApplyModelCacheDir(defaultDir);
  };

  const runModelAction = async (row: TtsModelRow, operation: () => Promise<void>, errorLabel: string) => {
    if (pendingModels.current.has(row.modelName)) return;
    pendingModels.current.add(row.modelName);
    setBusyModels(new Set(pendingModels.current));
    try {
      await operation();
      if (mountedRef.current) await refresh();
    } catch (error) {
      if (mountedRef.current) {
        const message = error instanceof Error ? error.message : errorLabel;
        setErrors((prev) => ({ ...prev, [row.modelName]: message }));
        toast.error(message);
      }
    } finally {
      pendingModels.current.delete(row.modelName);
      if (mountedRef.current) setBusyModels(new Set(pendingModels.current));
    }
  };

  const handleDownload = (row: TtsModelRow) => !confirmationPending.current && runModelAction(row, async () => {
    await downloadModel(row.modelName);
    toast.info(`${row.displayName} 开始下载`);
    await attachProgress(row.modelName);
  }, "下载失败");

  const handleCancel = (row: TtsModelRow) => !confirmationPending.current && runModelAction(row, async () => {
    await cancelModelDownload(row.modelName);
    if (mountedRef.current) setProgressByModel((prev) => ({ ...prev, [row.modelName]: { model_name: row.modelName, current: 0, total: 0, progress: 0, status: "error", error: "已停止下载" } }));
  }, "停止下载失败");

  const handleDelete = (row: TtsModelRow) => {
    if (!catalogSelection || catalogSelection.modelName !== row.modelName) return;
    const state = getLocalTtsModelState(catalogSelection, progressByModel[row.modelName]);
    if (state !== "loaded" && state !== "downloaded") return;
    return runConfirmedAction({
      title: `删除模型缓存「${row.displayName}」`,
      description: "本机的模型缓存将被移除。再次使用该模型前需要重新下载。",
      confirmText: "删除模型缓存",
      variant: "destructive",
    }, () => runModelAction(row, async () => {
      await deleteModel(row.modelName);
      if (mountedRef.current) {
        toast.success("模型缓存已删除");
        setSelectedModel((current) => current?.modelName === row.modelName ? null : current);
      }
    }, "删除失败"), true);
  };

  const handleUnload = (row: TtsModelRow) => !confirmationPending.current && runModelAction(row, async () => {
    await unloadModel(row.modelName);
    if (mountedRef.current) toast.success("模型已从内存卸载");
  }, "卸载模型失败");

  const selectModel = (row: TtsModelRow | null) => {
    modelRevision.current += 1;
    setSelectedModel(row);
  };

  const handleCreateProfile = () => {
    if (!newProfileName.trim()) {
      toast.error("请输入声线名称");
      return;
    }
    // preset 模式：从统一音色 ID 派生 engine / voiceId
    // clone 模式：用户显式选的 engine
    let resolvedEngine: TtsEngine;
    let resolvedPresetVoiceId: string | undefined;
    let resolvedModelSize: string | undefined;
    if (newProfileMode === "preset") {
      if (!presetSelection) {
        toast.error("请先从音色库选择预设音色");
        return;
      }
      resolvedEngine = presetSelection.engine;
      resolvedPresetVoiceId = presetSelection.voiceId;
      resolvedModelSize = newProfileModelSize === "default" || !newProfileModelSize
        ? presetSelection.modelSize
        : newProfileModelSize;
    } else {
      resolvedEngine = newProfileEngine;
      resolvedModelSize = newProfileModelSize === "default" ? undefined : newProfileModelSize;
    }
    const candidate = {
      id: "new-profile",
      name: newProfileName.trim(),
      type: newProfileType,
      language: newProfileLanguage,
      defaultEngine: resolvedEngine,
      defaultModelSize: resolvedModelSize,
      referenceAudioPath: newProfileReferencePath.trim() || undefined,
      referenceText: newProfileReferenceText.trim() || undefined,
      presetVoiceId: resolvedPresetVoiceId,
      instruct: newProfileInstruct.trim() || undefined,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const validationError = validateVoiceProfileForGeneration(candidate);
    if (validationError) {
      toast.error(validationError);
      return;
    }
    createVoiceProfile({
      name: newProfileName.trim(),
      type: newProfileType,
      language: newProfileLanguage,
      defaultEngine: resolvedEngine,
      defaultModelSize: resolvedModelSize,
      referenceAudioPath: newProfileReferencePath.trim() || undefined,
      referenceText: newProfileReferenceText.trim() || undefined,
      presetVoiceId: resolvedPresetVoiceId,
      instruct: newProfileInstruct.trim() || undefined,
    });
    setNewProfileName("旁白声线");
    setNewProfileReferencePath("");
    setNewProfileReferenceText("");
    setNewProfileInstruct("");
    setNewProfileVoiceId("");
    toast.success(newProfileMode === "preset" ? "声线 profile 已创建（基于预设音色）" : "克隆声线已创建");
  };

  const handleReferenceAudioUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const studioAssets = getStudioAssetsBridge();
    if (!studioAssets?.saveMaterial) {
      toast.error("参考音频上传仅在桌面应用中可用");
      return;
    }

    setUploadingReference(true);
    try {
      const material = await studioAssets.saveMaterial({
        name: `voice-reference-${Date.now()}-${file.name}`,
        bytes: await file.arrayBuffer(),
      });
      if (!material.success || !material.filePath) {
        throw new Error(material.error || "保存参考音频失败");
      }
      setNewProfileReferencePath(material.filePath);
      toast.success("参考音频已导入");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "参考音频导入失败");
    } finally {
      setUploadingReference(false);
    }
  };

  const selectedProgress = selectedModel ? progressByModel[selectedModel.modelName] : undefined;
  const selectedState = selectedModel ? getLocalTtsModelState(selectedModel, selectedProgress) : "missing";

  const content = (
    <div className={embedded ? "w-full space-y-6 p-5 sm:p-8 xl:p-10" : "mx-auto max-w-6xl space-y-6 p-8"}>
        {/* 12-18 WP4:页头只在独立态渲染——全仓唯一挂载点是设置页 PluginSettingsTab 的
          <LocalTtsPanelLazy embedded />,那一行头自带 h4 标题 + 状态胶囊,嵌入态不再叠一层页头 */}
        {!embedded && (
          <LocalTtsPanelHeader status={runtimeStatus} statusError={Boolean(errors.runtime)} starting={starting} />
        )}
        <LocalTtsRuntimeCard
          runtimeStatus={runtimeStatus}
          modelCacheInfo={modelCacheInfo}
          draftModelCacheDir={draftModelCacheDir}
          starting={starting}
          stopping={stopping}
          statusError={Boolean(errors.runtime)}
          refreshing={refreshing}
          applyingModelCacheDir={applyingModelCacheDir}
          modelCacheDirty={modelCacheDirty}
          migratingStorage={migratingStorage}
          onModelCacheDirChange={handleModelCacheInputChange}
          onApplyModelCacheDir={() => void handleApplyModelCacheDir()}
          onSelectModelCacheDir={() => void handleSelectModelCacheDir()}
          onOpenModelCacheDir={() => void handleOpenModelCacheDir()}
          onResetModelCacheDir={() => void handleResetModelCacheDir()}
          onMigrateStorage={() => void handleMigrateStorage()}
          onManualRefresh={() => void handleManualRefresh()}
          onStart={() => void handleStart()}
          onStop={() => void handleStop()}
        />

        {activeTasks.downloads.length > 0 && (
          <div className="rounded-2xl border border-primary/20 bg-primary/5 backdrop-blur-lg p-4 text-sm text-primary">
            {activeTasks.downloads.length} 个模型正在下载，离开此页后后端任务仍会继续，可回到本页恢复进度。
          </div>
        )}

        <ErrorBanner errors={errors} onClear={() => setErrors({})} />

        {groupedRows.map((group) => (
          <Card variant="glass" key={group.id} className="overflow-hidden">
            <div className="border-b border-border px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-semibold text-foreground">{purposeGroups[group.id].title}</h4>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{purposeGroups[group.id].description}</p>
                </div>
                <span className="text-xs text-muted-foreground">{group.models.length} 个模型</span>
              </div>
            </div>
            <div className="overflow-x-auto scrollbar-thin">
            <div className="min-w-[880px]">
            <div className="grid grid-cols-[minmax(220px,1.4fr)_120px_160px_120px_180px] gap-3 border-b border-border/60 bg-muted/30 px-4 py-2 text-xs font-medium text-muted-foreground">
              <span>模型</span>
              <span>引擎</span>
              <span>语言</span>
              <span>大小</span>
              <span className="text-right">操作</span>
            </div>
            {group.models.map((row) => (
              <ModelRow
                key={row.modelName}
                row={row}
                progress={progressByModel[row.modelName]}
                canDownload={runtimeStatus?.running === true}
                busy={busyModels.has(row.modelName)}
                onOpen={selectModel}
                onDownload={handleDownload}
                onCancel={handleCancel}
              />
            ))}
            </div>
            </div>
          </Card>
        ))}

        <VoiceProfileSection
          profiles={voiceProfiles} name={newProfileName} language={newProfileLanguage} mode={newProfileMode}
          engine={newProfileEngine} modelSize={newProfileModelSize} voiceId={newProfileVoiceId}
          referencePath={newProfileReferencePath} referenceText={newProfileReferenceText} instruct={newProfileInstruct}
          uploading={uploadingReference} voices={unifiedPresetVoices} presetSelection={presetSelection}
          supportsInstruction={newProfileMode === "preset" ? presetSelection?.engine === "qwen_custom_voice" : supportsVoiceInstruction(newProfileEngine)}
          referenceInputRef={referenceInputRef} Select={VoiceProfileSelect} onName={setNewProfileName} onLanguage={handleLanguageChange}
          onMode={handleModeChange} onEngine={handleEngineChange} onModelSize={setNewProfileModelSize} onVoice={setNewProfileVoiceId}
          onReferencePath={setNewProfileReferencePath} onReferenceText={setNewProfileReferenceText} onInstruct={setNewProfileInstruct}
          onUpload={event => void handleReferenceAudioUpload(event)} onCreate={handleCreateProfile}
        />
    </div>
  );

  return (
    <>
      {embedded ? content : <ScrollArea className="h-full">{content}</ScrollArea>}
      <LocalTtsModelDetailsDialog
        selectedModel={selectedModel}
        selectedState={selectedState}
        selectedProgress={selectedProgress}
        runtimeRunning={runtimeStatus?.running === true}
        busy={selectedModel ? busyModels.has(selectedModel.modelName) : false}
        onOpenChange={(open) => { if (!open) selectModel(null); }}
        onCancel={(row) => void handleCancel(row)}
        onDownload={(row) => void handleDownload(row)}
        onUnload={(row) => void handleUnload(row)}
        onDelete={(row) => void handleDelete(row)}
      />
    </>
  );
}
