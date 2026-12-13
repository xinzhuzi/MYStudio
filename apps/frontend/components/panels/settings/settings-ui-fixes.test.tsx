// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Tabs } from "@/components/ui/tabs";
import type { ModelTestResult } from "@/lib/ai/model-test";
import { useAPIConfigStore, type IProvider } from "@/stores/ai/api-config-store";
import { useConfirmDialogStore } from "@/stores/app/confirm-dialog-store";
import { ApiSettingsContainer } from "./ApiSettingsContainer";
import { ImageHostSettingsTab } from "./ImageHostSettingsTab";
import { AddProviderDialog } from "./api/AddProviderDialog";
import { ApiKeyEditorDialog } from "./api/ApiKeyEditorDialog";
import { getBrandIcon } from "./api/brand-icons";
import { EditImageHostDialog } from "./image-host/EditImageHostDialog";
import { SettingsTabsBar } from "./SettingsTabsBar";
import { useRemoteEngineAdmin } from "./use-remote-engine-admin";
import { useVideoWorkflowPlugins } from "./useVideoWorkflowPlugins";

const remote = vi.hoisted(() => ({
  device: { url: "https://engine.example.test", label: "Render node", lastUsedAt: 1 },
  remove: vi.fn(),
  favorite: vi.fn(),
  set: vi.fn(),
  probe: vi.fn(),
}));

vi.mock("@/stores/ai/api-config-store", async (importOriginal) => {
  const { create } = await import("zustand");
  return {
    ...(await importOriginal<typeof import("@/stores/ai/api-config-store")>()),
    useAPIConfigStore: create(() => ({
      providers: [] as IProvider[],
      concurrency: 1,
      setConcurrency: vi.fn(),
      modelThinkingOverrides: {},
      setModelThinkingOverride: vi.fn(),
      getModelThinkingOverride: vi.fn(),
      updateProvider: vi.fn(),
    })),
  };
});

vi.mock("@/lib/ai/model-test", () => ({
  prepareModelTestRequest: () => ({ success: true, dryRun: false }),
}));

vi.mock("@/lib/diagnostics/logger", () => ({
  createOperationId: () => "fixture-operation",
  logEvent: vi.fn(),
}));

vi.mock("@/stores/settings/engine-presets-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/stores/settings/engine-presets-store")>()),
  useEnginePresetsStore: (selector: (state: unknown) => unknown) => selector({
    presets: [remote.device], remove: remote.remove, favorite: remote.favorite,
  }),
}));

vi.mock("@/lib/comfyui/comfy/comfy-sidecar-bridge", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/comfyui/comfy/comfy-sidecar-bridge")>()),
  getRemoteEngine: async () => ({ url: remote.device.url, effective: remote.device.url, source: "settings" }),
  setRemoteEngine: remote.set,
  probeEngineUrl: remote.probe,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("keeps all ten settings tabs in a horizontal scroll container", () => {
  render(<Tabs defaultValue="appearance"><SettingsTabsBar isImageHostConfigured={false} /></Tabs>);
  expect(screen.getAllByRole("tab")).toHaveLength(10);
  expect(screen.getByRole("tab", { name: "请作者喝杯咖啡" }).closest(".overflow-x-auto")).not.toBeNull();
});

it("reports the failing plugin even after an earlier plugin prepared successfully", async () => {
  const status = { schemaVersion: 1, checkedAt: 0, plugins: [] };
  const prepare = vi.fn()
    .mockResolvedValueOnce({ ...status, success: true })
    .mockResolvedValueOnce({ ...status, success: false, message: "Browser not available" });
  vi.stubGlobal("videoWorkflowPlugins", { status: vi.fn(async () => status), prepare });
  const { result } = renderHook(useVideoWorkflowPlugins);
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  await act(async () => {
    expect(await result.current.prepareCurrentWorkflow()).toMatchObject({
      success: false,
      message: expect.stringContaining("remotion"),
    });
  });
  expect(prepare).toHaveBeenCalledTimes(2);
});

it("keeps the original remote device when an edited address is invalid", async () => {
  const { result } = renderHook(useRemoteEngineAdmin);
  await waitFor(() => expect(result.current.activeRemoteUrl).toBe(remote.device.url));
  act(() => {
    result.current.setEditingDevice(remote.device);
    result.current.setEditDraft({ label: "Edited", url: "https:// " });
  });
  act(() => { result.current.submitEditDevice(); });
  expect(remote.remove).not.toHaveBeenCalled();
  expect(remote.favorite).not.toHaveBeenCalled();
  expect(remote.set).not.toHaveBeenCalled();
  expect(result.current.editingDevice).toEqual(remote.device);
});

it("reports the passed remote test address instead of the active device draft", async () => {
  const { result } = renderHook(useRemoteEngineAdmin);
  await waitFor(() => expect(result.current.activeRemoteUrl).toBe(remote.device.url));
  await act(async () => { await result.current.testRemoteConnection("invalid-device"); });
  expect(result.current.remoteTest).toMatchObject({
    status: "error",
    message: expect.stringContaining("invalid-device"),
  });
  expect(remote.probe).not.toHaveBeenCalled();
});

it("restores the saved image host when an edit is canceled and reopened", () => {
  const provider = { id: "host", platform: "scdn" as const, name: "Saved host", baseUrl: "https://host.example.test", uploadPath: "/upload", apiKey: "", enabled: true };
  const view = (open: boolean) => <EditImageHostDialog open={open} provider={provider} onOpenChange={vi.fn()} onSave={vi.fn()} />;
  const { rerender } = render(view(true));
  fireEvent.change(screen.getByPlaceholderText("图床名称"), { target: { value: "Unsaved" } });
  rerender(view(false));
  rerender(view(true));
  expect((screen.getByPlaceholderText("图床名称") as HTMLInputElement).value).toBe("Saved host");
});

it("does not delete a replaced or unmounted image host after confirming", async () => {
  const provider = { id: "host", platform: "scdn" as const, name: "Original host", baseUrl: "https://host.example.test", uploadPath: "/upload", apiKey: "", enabled: true };
  const onDelete = vi.fn();
  const renderTab = (host: typeof provider) => (
    <ImageHostSettingsTab providers={[host]} testingProviderId={null} onDelete={onDelete}
      onAdd={vi.fn()} onEdit={vi.fn()} onUpdate={vi.fn()} onTest={vi.fn()} />
  );
  const confirm = async () => {
    const dialog = useConfirmDialogStore.getState().current;
    expect(dialog).not.toBeNull();
    if (dialog) await act(async () => useConfirmDialogStore.getState().answer(dialog.id, true));
  };
  const { rerender, unmount } = render(renderTab(provider));
  fireEvent.click(screen.getByRole("button", { name: "删除" }));
  const replacement = { ...provider, name: "Changed host" };
  rerender(renderTab(replacement));
  await confirm();
  expect(onDelete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "删除" }));
  await confirm();
  expect(onDelete).toHaveBeenCalledExactlyOnceWith(provider.id);
  fireEvent.click(screen.getByRole("button", { name: "删除" }));
  unmount();
  await confirm();
  expect(onDelete).toHaveBeenCalledTimes(1);
});

function selectProviderPreset(name: string) {
  fireEvent.keyDown(screen.getAllByRole("combobox")[0], { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("option", { name }));
}

it("submits a user-entered model ahead of the provider presets", () => {
  const onSubmit = vi.fn();
  render(<AddProviderDialog open onOpenChange={vi.fn()} onSubmit={onSubmit} />);
  selectProviderPreset("OpenAI");
  fireEvent.change(screen.getByPlaceholderText("输入 API Key"), { target: { value: "fixture-key" } });
  fireEvent.change(screen.getByPlaceholderText("输入模型名称，如 gpt-4o"), { target: { value: " own-model " } });
  fireEvent.click(screen.getByRole("button", { name: "添加" }));
  expect(onSubmit.mock.calls[0]?.[0].model[0]).toBe("own-model");
});

it("replaces the previous draft when switching to presets without models", () => {
  render(<AddProviderDialog open onOpenChange={vi.fn()} onSubmit={vi.fn()} />);
  selectProviderPreset("OpenAI");
  selectProviderPreset("火山引擎");
  expect((screen.getByPlaceholderText("输入模型名称，如 gpt-4o") as HTMLInputElement).value).toBe("");
  selectProviderPreset("自定义");
  expect((screen.getByPlaceholderText("供应商名称") as HTMLInputElement).value).toBe("自定义");
  expect((screen.getByPlaceholderText("https://api.example.com/v1") as HTMLInputElement).value).toBe("");
});

it("allows deleting a blank key row without affecting existing keys", () => {
  render(<ApiKeyEditorDialog open onOpenChange={vi.fn()} apiKeys="fixture-key" onSave={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "添加" }));
  const blank = screen.getAllByPlaceholderText("输入 API Key").find((input) => (input as HTMLInputElement).value === "");
  const row = blank?.closest(".flex.items-center.gap-2");
  expect(row).not.toBeNull();
  const remove = row?.querySelector<HTMLButtonElement>('button[aria-label="删除 Key"]');
  expect(remove).toBeTruthy();
  fireEvent.click(remove!);
  expect(screen.getAllByPlaceholderText("输入 API Key")).toHaveLength(1);
});

it("holds a single API Key batch lock until all tests finish", async () => {
  let finishFirst!: (valid: boolean) => void;
  const onTestKey = vi.fn()
    .mockImplementationOnce(() => new Promise<boolean>((resolve) => { finishFirst = resolve; }))
    .mockResolvedValue(true);
  render(<ApiKeyEditorDialog open onOpenChange={vi.fn()} apiKeys="first,second" onSave={vi.fn()} onTestKey={onTestKey} />);
  const all = screen.getByRole<HTMLButtonElement>("button", { name: "测试全部" });
  fireEvent.click(all);
  fireEvent.click(all);
  expect(all.disabled).toBe(true);
  expect(onTestKey).toHaveBeenCalledTimes(1);
  await act(async () => { finishFirst(true); });
  expect(onTestKey.mock.calls).toEqual([["first"], ["second"]]);
  expect(all.disabled).toBe(false);
});

it("keeps model tests independent and drops results for changed connections", async () => {
  const first: IProvider = {
    id: "first", platform: "openai-compatible", name: "First fixture", baseUrl: "https://first.example.test",
    apiKey: "first-key", model: ["gpt-4o", "gpt-4o-mini"],
  };
  const second: IProvider = {
    ...first, id: "second", name: "Second fixture", baseUrl: "https://second.example.test", model: ["gpt-4o"],
  };
  useAPIConfigStore.setState({ providers: [first, second] });
  const pending = new Map<string, (result: ModelTestResult) => void>();
  const testModel = vi.fn(({ provider }: { provider: IProvider }) => new Promise<ModelTestResult>((resolve) => {
    pending.set(provider.id, resolve);
  }));
  vi.stubGlobal("electronAPI", { testModel });
  render(<ApiSettingsContainer />);

  fireEvent.click(screen.getAllByRole("button", { name: "测试" })[0]);
  expect(screen.getByRole("button", { name: "测试中" }).getAttribute("aria-busy")).toBe("true");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "测试" }).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: /^Second fixture/ }));
  expect(screen.queryByRole("button", { name: "测试中" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "测试" }));

  await act(async () => {
    useAPIConfigStore.setState({ providers: [{ ...first, apiKey: "changed-key" }, second] });
    pending.get("first")?.({ success: true, message: "Stale result", protocol: "openai-compatible" });
  });
  expect(screen.getByRole("button", { name: "测试中" }).getAttribute("aria-busy")).toBe("true");
  expect(useAPIConfigStore.getState().updateProvider).not.toHaveBeenCalled();
  await act(async () => { pending.get("second")?.({ success: true, message: "Second result" }); });
  expect(screen.getByText("Second result")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^First fixture/ }));
  expect(screen.queryByText("Stale result")).toBeNull();
  expect(screen.getAllByRole("button", { name: "测试" })).toHaveLength(2);
  expect(testModel).toHaveBeenCalledTimes(2);
});

it("isolates each copy of a gradient brand icon", () => {
  const ids = ["google", "minimax", "wenxin", "luma", "kling"];
  const { container } = render(<>{ids.map((id) => <div key={id}>{getBrandIcon(id)}{getBrandIcon(id)}</div>)}</>);
  const gradients = Array.from(container.querySelectorAll("defs > [id]"), (element) => element.id);
  expect(gradients).toHaveLength(18);
  expect(new Set(gradients).size).toBe(gradients.length);
});
