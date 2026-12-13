import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AddProviderDialog, EditProviderDialog } from "./api";
import { useStudioConfigStore } from "@/stores/app/studio-config-store";
import { useAppSettingsStore } from "@/stores/app/app-settings-store";
import { requestConfirm } from "@/stores/app/confirm-dialog-store";
import { useAPIConfigStore, type IProvider } from "@/stores/ai/api-config-store";
import { classifyModelByName, parseApiKeys } from "@/lib/ai/core";
import { resolveThinkingEnabled } from "@/lib/ai/thinking-mode";
import {
  prepareModelTestRequest,
  type ModelTestResult,
  type ModelTestType,
} from "@/lib/ai/model-test";
import { createOperationId, logEvent } from "@/lib/diagnostics/logger";
import { toast } from "sonner";
import { ApiSettingsTab } from "./ApiSettingsTab";
import {
  buildProviderAdapterTemplate,
  getProviderDisplayName,
  inferProviderAdapterModelType,
} from "./settings-model-utils";

function inferModelTestType(model: string): ModelTestType {
  if (inferProviderAdapterModelType(model) === "tts") return "tts";
  const capabilities = classifyModelByName(model);
  if (capabilities.includes("video_generation")) return "video";
  if (capabilities.includes("image_generation")) return "image";
  if (capabilities.includes("vision") && !capabilities.includes("text")) return "vision";
  return "text";
}

function getModelTestKey(providerId: string, model: string) {
  return `${providerId}:${model || "__empty__"}`;
}

interface ModelTestRow {
  provider: IProvider;
  model: string;
  message: string | null;
}

function getMatchingProvider(providers: IProvider[], provider: IProvider, model: string) {
  return providers.find((current) => current.id === provider.id
    && current.platform === provider.platform && current.baseUrl === provider.baseUrl
    && current.apiKey === provider.apiKey && current.apiProtocol === provider.apiProtocol
    && current.model.includes(model));
}

export function ApiSettingsContainer() {
  const {
    providers,
    addProvider,
    updateProvider,
    removeProvider,
    syncProviderModels,
    upsertProviderAdapterCode,
    getModelThinkingOverride,
  } = useAPIConfigStore();
  const imageGenerationSettings = useAppSettingsStore((state) => state.imageGenerationSettings);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<IProvider | null>(null);
  const testRows = useRef(new Map<string, ModelTestRow>());
  const pendingProviderDeletes = useRef(new Set<string>());
  const [modelTests, setModelTests] = useState<ReadonlyMap<string, ModelTestRow>>(() => new Map());
  const [syncingProvider, setSyncingProvider] = useState<string | null>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    const rows = testRows.current;
    const unsubscribe = useAPIConfigStore.subscribe((state, previous) => {
      if (state.providers === previous.providers) return;
      let changed = false;
      for (const [key, row] of rows) {
        if (getMatchingProvider(state.providers, row.provider, row.model)) continue;
        rows.delete(key);
        changed = true;
      }
      if (changed) setModelTests(new Map(rows));
    });
    return () => {
      mounted.current = false;
      unsubscribe();
      rows.clear();
    };
  }, []);

  const { testingModelKeys, modelTestMessages } = useMemo(() => {
    const testingModelKeys = new Set<string>();
    const modelTestMessages: Record<string, string> = {};
    for (const [key, row] of modelTests) {
      if (row.message === null) testingModelKeys.add(key);
      else modelTestMessages[key] = row.message;
    }
    return { testingModelKeys, modelTestMessages };
  }, [modelTests]);

  const visibleProviders = useMemo(
    () => providers.filter((provider) => (
      provider.platform !== "memefast" || parseApiKeys(provider.apiKey).length > 0
    )),
    [providers],
  );
  const existingPlatforms = useMemo(
    () => visibleProviders.map((provider) => provider.platform),
    [visibleProviders],
  );
  const configuredCount = visibleProviders.filter(
    (provider) => parseApiKeys(provider.apiKey).length > 0,
  ).length;

  const runProviderModelTest = async (
    provider: IProvider,
    model: string,
    automatic = false,
  ) => {
    const type = inferModelTestType(model);
    const testKey = getModelTestKey(provider.id, model);
    const rows = testRows.current;
    const providers = useAPIConfigStore.getState().providers;
    if (!mounted.current || !getMatchingProvider(providers, provider, model)) return;
    const pending = rows.get(testKey);
    if (pending?.message === null && getMatchingProvider([pending.provider], provider, model)) return;
    const request: ModelTestRow = { provider, model, message: null };
    const currentTestProvider = () => {
      if (mounted.current && rows.get(testKey) === request) {
        return getMatchingProvider(useAPIConfigStore.getState().providers, provider, model);
      }
    };
    const finish = (result: ModelTestResult, current: IProvider) => {
      rows.set(testKey, {
        provider: current,
        model,
        message: result.message || result.error || (result.success ? "测试通过" : "测试失败"),
      });
      setModelTests(new Map(rows));
      if (result.success) {
        toast.success(result.message || (automatic ? "模型自动测试通过" : "模型测试通过"));
        if (automatic && result.protocol === "openai-compatible") void syncModels(current, true);
      } else {
        toast.error(result.error || (automatic ? "模型自动测试失败" : "模型测试失败"));
      }
    };
    const operationId = createOperationId("model-test");
    const thinkingEnabled = resolveThinkingEnabled(model, getModelThinkingOverride(model));
    const imageTestSettings = {
      defaultAspectRatio: imageGenerationSettings.defaultAspectRatio,
      defaultResolution: imageGenerationSettings.defaultResolution,
    };
    const prepared = prepareModelTestRequest({
      provider,
      model,
      type,
      thinkingEnabled,
      imageGenerationSettings: imageTestSettings,
    });

    void logEvent({
      level: "info",
      category: "action",
      operationId,
      message: "API model test clicked",
      context: {
        providerId: provider.id,
        providerName: provider.name,
        platform: provider.platform,
        model,
        type,
      },
    });
    if (!prepared.success) {
      void logEvent({
        level: "warn",
        category: "action",
        operationId,
        message: "API model test preparation failed",
        context: {
          providerId: provider.id,
          providerName: provider.name,
          model,
          type,
          error: prepared.error,
        },
      });
      finish({ success: false, error: prepared.error }, provider);
      return;
    }

    if (!window.electronAPI?.testModel) {
      finish(prepared.dryRun
        ? { success: true, message: prepared.message }
        : { success: false, error: "模型测试接口仅在桌面应用中可用" }, provider);
      return;
    }

    rows.set(testKey, request);
    setModelTests(new Map(rows));
    try {
      const result = await window.electronAPI.testModel({
        operationId,
        provider: {
          id: provider.id,
          platform: provider.platform,
          name: provider.name,
          baseUrl: provider.baseUrl,
          apiKey: provider.apiKey,
          model: provider.model,
        },
        model,
        type,
        thinkingEnabled,
        imageGenerationSettings: imageTestSettings,
      });
      let current = currentTestProvider();
      if (!current) return;
      if (result.success && result.protocol && current.apiProtocol !== result.protocol) {
        current = { ...current, apiProtocol: result.protocol };
        updateProvider(current);
      }
      finish(result, current);
    } catch (error) {
      const current = currentTestProvider();
      if (!current) return;
      const message = error instanceof Error ? error.message : "连接测试失败，请检查网络";
      finish({ success: false, error: message }, current);
    } finally {
      if (rows.get(testKey) === request) {
        rows.delete(testKey);
        if (mounted.current) setModelTests(new Map(rows));
      }
    }
  };

  const syncModels = async (provider: IProvider, automatic = false) => {
    setSyncingProvider(provider.id);
    try {
      const result = await syncProviderModels(provider.id);
      if (result.success) {
        const removedNote = result.removed ? `，移除 ${result.removed} 个失效模型` : "";
        toast.success(`${automatic ? "已自动同步" : "已同步"} ${result.count} 个模型${removedNote}`);
      } else if (result.error) {
        toast.error(`模型同步失败: ${result.error}`);
      }
    } finally {
      setSyncingProvider(null);
    }
  };

  const discoverProviderModels = async (provider: IProvider, fallbackMessage: string) => {
    setSyncingProvider(provider.id);
    try {
      const result = await syncProviderModels(provider.id);
      if (result.success) {
        toast.success(`已自动同步 ${result.count} 个模型`);
      } else {
        toast.message(`${fallbackMessage}（自动同步失败：${result.error ?? "未知原因"}）`);
      }
    } finally {
      setSyncingProvider(null);
    }
  };

  const testSavedProvider = (provider: IProvider, emptyModelMessage: string) => {
    if (
      parseApiKeys(provider.apiKey).length === 0
      && provider.platform !== "manying-local-tts"
      && provider.platform !== "tts-compatible"
    ) return;

    const firstModel = provider.model[0];
    if (!firstModel) {
      void discoverProviderModels(provider, emptyModelMessage);
      return;
    }
    void runProviderModelTest(provider, firstModel, true);
  };

  const deleteProvider = async (provider: IProvider) => {
    const pending = pendingProviderDeletes.current;
    const matches = (entries: IProvider[]) => entries.find((entry) => entry.id === provider.id) === provider;
    if (!mounted.current || pending.has(provider.id) || !matches(useAPIConfigStore.getState().providers)) return;
    pending.add(provider.id);
    let stale = false;
    const unsubscribe = useAPIConfigStore.subscribe((state) => { stale ||= !matches(state.providers); });
    try {
      if (!(await requestConfirm({
        title: `删除供应商「${getProviderDisplayName(provider)}」`,
        description: "此供应商的配置将被删除，相关模型映射和 Agent 绑定也会清理。",
        confirmText: "删除供应商",
        variant: "destructive",
      })) || stale || !mounted.current || !matches(useAPIConfigStore.getState().providers)) return;
      removeProvider(provider.id);
      toast.success("已删除供应商");
    } finally {
      unsubscribe();
      pending.delete(provider.id);
    }
  };

  return (
    <>
      <ApiSettingsTab
        providers={visibleProviders}
        configuredCount={configuredCount}
        syncingProviderId={syncingProvider}
        testingModelKeys={testingModelKeys}
        modelTestMessages={modelTestMessages}
        onAdd={() => setAddDialogOpen(true)}
        onDelete={(provider) => { void deleteProvider(provider); }}
        onEdit={(provider) => {
          setEditingProvider(provider);
          setEditDialogOpen(true);
        }}
        onSync={(provider) => { void syncModels(provider); }}
        onTest={(provider, model) => { void runProviderModelTest(provider, model); }}
      />
      <AddProviderDialog
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        onSubmit={(providerData) => {
          const provider = addProvider(providerData);
          upsertProviderAdapterCode(provider.id, buildProviderAdapterTemplate(provider));
          testSavedProvider(provider, "供应商已添加，请填写模型后再测试连接");
        }}
        existingPlatforms={existingPlatforms}
      />
      <EditProviderDialog
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        provider={editingProvider}
        onSave={(provider) => {
          updateProvider(provider);
          testSavedProvider(provider, "供应商已保存，请填写模型后再测试连接");
        }}
      />
    </>
  );
}

export function ApiSettingsMigration() {
  const bindings = useStudioConfigStore((state) => state.bindings);
  const migrateStudioBindings = useAPIConfigStore((state) => state.migrateStudioBindings);

  useEffect(() => {
    if (bindings.length > 0) migrateStudioBindings(bindings);
  }, [bindings, migrateStudioBindings]);

  return null;
}
