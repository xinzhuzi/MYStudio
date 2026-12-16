// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SfxGenRuntimeStatus } from "@/types/sfx-gen";

const toastError = vi.hoisted(() => vi.fn());

vi.mock("sonner", () => ({
  toast: { error: toastError, success: vi.fn(), info: vi.fn() },
}));

const runtimeState = vi.hoisted(() => ({
  current: {} as {
    hasRuntime: boolean;
    status: SfxGenRuntimeStatus | null;
    isSettingUp: boolean;
    isGenerating: boolean;
    setupRuntime: () => Promise<void>;
    startDownload: () => Promise<void>;
    bridge?: { generate: (payload: { prompt: string; seed: number; seconds: number; outputDir: string }) => Promise<unknown> };
  },
}));

vi.mock("./useSfxGenRuntimeSettings", () => ({
  useSfxGenRuntimeSettings: () => runtimeState.current,
}));

import { SfxGenSettingsSection } from "./SfxGenSettingsSection";

const ENGINE_READY = {
  available: true,
  engineUrl: "http://192.168.1.5:17000",
  remote: true,
  engineLabel: "192.168.1.5:17000",
  modelReady: true,
  modelDir: "E:/models/TTS/snapshots/main",
  device: "cuda",
  reason: "ready",
  message: "音乐/音效在引擎 192.168.1.5:17000 上生成",
} as const;

function statusWith(overrides: Partial<SfxGenRuntimeStatus>): SfxGenRuntimeStatus {
  return {
    setupStage: "ready",
    setupMessage: undefined,
    models: [{ modelName: "sfx-musicgen-small", label: "音效生成(MusicGen 引擎)", downloaded: false, sizeMb: null, repoId: "facebook/musicgen-small", enabled: true }],
    downloadStatus: "idle",
    downloadProgress: 0,
    downloadError: undefined,
    modelCacheDir: "/Users/me/data/comfyui/models/sfx",
    ...overrides,
  };
}

function install(status: SfxGenRuntimeStatus) {
  runtimeState.current = {
    hasRuntime: true,
    status,
    isSettingUp: false,
    isGenerating: false,
    setupRuntime: vi.fn(async () => undefined),
    startDownload: vi.fn(async () => undefined),
  };
}

describe("SfxGenSettingsSection (1216 音乐/音效生成改走引擎)", () => {
  beforeEach(() => {
    runtimeState.current = {} as typeof runtimeState.current;
    toastError.mockClear();
  });

  afterEach(() => cleanup());

  it("engine mode with the model ready: no download entry, says which engine generates", () => {
    install(statusWith({
      setupMessage: ENGINE_READY.message,
      target: "engine",
      engine: { ...ENGINE_READY },
      models: [{ modelName: "sfx-musicgen-small", label: "音效生成(MusicGen 引擎)", downloaded: true, sizeMb: null, repoId: "facebook/musicgen-small", enabled: true, cacheDir: "E:/models/TTS/snapshots/main" }],
    }));

    render(<SfxGenSettingsSection />);

    expect(screen.getByText("音乐/音效在引擎 192.168.1.5:17000 上生成")).toBeTruthy();
    expect(screen.getByText(/模型已就绪\(引擎 192\.168\.1\.5:17000 所在机器\)/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /下载模型|重新下载/ })).toBeNull();
    expect(screen.queryByText("打开")).toBeNull();
    expect(screen.queryByText("模型缓存目录")).toBeNull();
    expect(screen.getByRole("button", { name: /生成音效/ })).toBeTruthy();
  });

  it("engine mode with the model missing: explains where the model is and keeps the test entry", () => {
    const missing = "引擎 192.168.1.5:17000 上没有音乐/音效模型(MusicGen)。请到 设置 → 本地配置 切换引擎地址";
    install(statusWith({
      target: "engine",
      engine: { ...ENGINE_READY, modelReady: false, modelDir: null, reason: "model-missing", message: missing },
    }));

    render(<SfxGenSettingsSection />);

    expect(screen.getByText(/引擎 192\.168\.1\.5:17000 上缺模型/)).toBeTruthy();
    // 缺模型的原话只在「运行时」那一行说一次(不重复)
    expect(screen.getAllByText(missing)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /下载模型|重新下载/ })).toBeNull();
    expect(screen.getByRole("button", { name: /生成音效/ })).toBeTruthy();
  });

  it("engine mode before any runtime check: the hint carries the missing-model message", () => {
    const missing = "引擎 192.168.1.5:17000 上没有音乐/音效模型(MusicGen)。请到 设置 → 本地配置 切换引擎地址";
    install(statusWith({
      setupStage: "idle",
      target: "engine",
      engine: { ...ENGINE_READY, modelReady: false, modelDir: null, reason: "model-missing", message: missing },
    }));

    render(<SfxGenSettingsSection />);

    expect(screen.getByTestId("sfx-engine-hint").textContent).toContain(missing);
  });

  it("local fallback keeps the download entry and the cache dir row", () => {
    install(statusWith({ setupMessage: "本地音效生成运行时已就绪", target: "local" }));

    render(<SfxGenSettingsSection />);

    expect(screen.getByText("运行时就绪")).toBeTruthy();
    expect(screen.getByRole("button", { name: /下载模型/ })).toBeTruthy();
    expect(screen.getByText("模型缓存目录")).toBeTruthy();
    expect(screen.queryByTestId("sfx-engine-hint")).toBeNull();
  });

  it("shows the node's plain-language message when generation reports a missing model on the engine", async () => {
    const nodeMessage = "这台引擎的 models 目录里没有完整的 MusicGen 模型。请到 设置 → 本地配置 切换引擎地址";
    install(statusWith({
      setupMessage: ENGINE_READY.message,
      target: "engine",
      engine: { ...ENGINE_READY },
      models: [{ modelName: "sfx-musicgen-small", label: "音效生成(MusicGen 引擎)", downloaded: true, sizeMb: null, repoId: "facebook/musicgen-small", enabled: true }],
    }));
    runtimeState.current.bridge = {
      generate: vi.fn(async () => ({ status: "blocked", code: "model-not-downloaded", message: nodeMessage })),
    };

    render(<SfxGenSettingsSection />);
    fireEvent.click(screen.getByRole("button", { name: /生成音效/ }));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith(nodeMessage));
  });
});
