// @vitest-environment jsdom

// Radix Slider（RenderingSettingsTab 章节色调强度）在 jsdom 需要 ResizeObserver（仓库惯例：各测试文件自行 stub）
(globalThis as any).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// 0102 行胶囊与卡同源:这里用真的 RenderingSettingsTab + 真的 useVideoWorkflowPlugins(只桩 IPC 桥),
// 验「点卡内『刷新状态』行胶囊跟着变」与「video-use 被挡时行胶囊『已阻塞』、卡内写明原因」。
// PluginSettingsTab.test.tsx 把 RenderingSettingsTab 与 hook 都桩掉了,验不了这两条,故另立一件。

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VideoWorkflowPluginId, VideoWorkflowPluginStatusV1 } from "@rendering/contracts/video-workflow";
import { PluginSettingsTab } from "./PluginSettingsTab";

vi.mock("./usePythonRuntimeSettings", () => ({
  usePythonRuntimeSettings: () => ({
    hasRuntime: true,
    setupRuntime: vi.fn(async () => undefined),
    isSetupActive: false,
    installedItems: [{ label: "Python 运行环境", detail: "/python/bin/python3", status: "installed" as const }],
  }),
}));
vi.mock("@/lib/tts/client", () => ({
  getTtsRuntimeStatus: () => Promise.resolve({ running: true, setupStage: "ready" as const }),
  startTtsRuntime: vi.fn(async () => ({ success: true })),
}));
vi.mock("./useImageGenRuntimeSettings", () => ({
  useImageGenRuntimeSettings: () => ({
    hasRuntime: true,
    hasLifecycleBridge: true,
    lifecycleStatus: { state: "ready" as const },
    status: null,
    isSettingUp: false,
    isProbing: false,
    probeRuntime: vi.fn(async () => undefined),
  }),
}));
vi.mock("./useSfxGenRuntimeSettings", () => ({
  useSfxGenRuntimeSettings: () => ({
    hasRuntime: true,
    status: { setupStage: "ready" as const },
    isSettingUp: false,
  }),
}));
vi.mock("./PythonSettingsTab", () => ({
  PythonSettingsTab: () => <div data-testid="python-section" />,
}));
vi.mock("./comfy-engine/useComfyEngineSettings", () => ({
  useComfyEngineSettings: () => ({
    hasBridge: true,
    status: {
      installed: true,
      version: "0.34.0",
      latest: null,
      state: "ready" as const,
      port: 17599,
      modelsDir: "/tmp/comfyui/models",
      defaultModelsDir: "/tmp/comfyui/models",
      serviceRunning: true,
      pluginCount: 0,
      updateAvailable: false,
      message: null,
      installDir: "/tmp/comfyui",
    },
    activeJob: null,
    models: null,
    plugins: [],
    loadModels: vi.fn(async () => undefined),
    refreshStatus: vi.fn(async () => undefined),
  }),
}));
vi.mock("./comfy-engine/ComfyEngineSettingsSection", () => ({
  ComfyEngineSettingsSection: () => <div data-testid="comfy-engine-section" />,
}));
vi.mock("./SfxGenSettingsSection", () => ({
  SfxGenSettingsSection: () => <div data-testid="sfx-gen-section" />,
}));
vi.mock("@/components/panels/tts/LocalTtsPanel", () => ({
  LocalTtsPanel: () => <div data-testid="tts-section" />,
}));

const checkedAt = 1_700_000_000_000;
const BLOCKED_REASON = "原文强制对齐依赖 mlx-audio（只在 Apple 芯片的 Mac 上提供），这台机器上没有：整章 video-use（成片预览与字幕烧录）不能用，单镜视频草稿不受影响";

function pluginStatus(
  pluginId: VideoWorkflowPluginId,
  runtimeState: VideoWorkflowPluginStatusV1["runtimeState"],
  message?: string,
): VideoWorkflowPluginStatusV1 {
  return {
    schemaVersion: 1,
    pluginId,
    displayName: pluginId,
    sourceUrl: `https://example.test/${pluginId}`,
    sourceCommit: "test",
    license: "MIT",
    appVersion: "test",
    pluginVersion: "test",
    runtimeState,
    dependencies: {},
    checkedAt,
    ...(message ? { message } : {}),
  };
}

function statusReply(videoUse: VideoWorkflowPluginStatusV1): { schemaVersion: 1; checkedAt: number; plugins: VideoWorkflowPluginStatusV1[] } {
  return {
    schemaVersion: 1,
    checkedAt,
    plugins: [
      pluginStatus("remotion", "ready"),
      videoUse,
      pluginStatus("hyperframes", "ready"),
      pluginStatus("video-shotcraft", "ready"),
      pluginStatus("seedance-prompt", "deferred"),
    ],
  };
}

/** 视频行的行胶囊:按行标题定位(其余行也亮「已就绪」,不能全文找)。 */
function videoRowPill() {
  const pill = screen.getByRole("button", { name: /^视频工作流插件/ }).querySelector("[data-capability-pill]");
  return { kind: pill?.getAttribute("data-capability-pill"), label: pill?.textContent };
}

/** video-use 卡标题行(卡名 + 卡内状态字)。 */
function videoUseCardHeader() {
  return screen.getByRole("heading", { name: "video-use" }).closest("button")?.textContent ?? "";
}

beforeEach(() => {
  // 两层都种「显式全开」:视频行与卡内模块默认全折叠,折叠时卡内容不在 DOM。
  window.localStorage.setItem("mystudio.settings.plugins.collapsedSections", "[]");
  window.localStorage.setItem("mystudio.settings.rendering.collapsedModules", "[]");
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "videoWorkflowPlugins");
  Reflect.deleteProperty(window, "remotionRuntime");
  window.localStorage.removeItem("mystudio.settings.plugins.collapsedSections");
  window.localStorage.removeItem("mystudio.settings.rendering.collapsedModules");
});

describe("PluginSettingsTab 视频行胶囊与卡同源(0102)", () => {
  it("点卡内「刷新状态」把 video-use 刷成已阻塞后,行胶囊跟着变,且只有一份插件状态", async () => {
    let reply = statusReply(pluginStatus("video-use", "ready", "video-use worker 已准备"));
    const status = vi.fn(async () => reply);
    Object.defineProperty(window, "videoWorkflowPlugins", {
      configurable: true,
      value: { status, prepare: vi.fn(), update: vi.fn(), repair: vi.fn(), rollback: vi.fn() },
    });

    render(<PluginSettingsTab />);
    // 挂载:三插件就绪 → 行胶囊「已就绪」;行与卡共用一份,IPC 只打一次。
    await waitFor(() => expect(videoRowPill()).toEqual({ kind: "ready", label: "已就绪" }));
    expect(videoUseCardHeader()).toContain("已就绪");
    expect(status).toHaveBeenCalledTimes(1);

    // 主进程那边 video-use 被挡了(Windows 上缺 mlx-audio);用户点卡内「刷新状态」。
    reply = statusReply(pluginStatus("video-use", "blocked", BLOCKED_REASON));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /刷新状态/ }));
    });
    await waitFor(() => expect(status).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(videoUseCardHeader()).toContain("已阻塞"));
    // 行胶囊与卡同源:不重进设置页也跟着变,卡内写明原因。
    expect(videoRowPill()).toEqual({ kind: "blocked", label: "已阻塞" });
    expect(screen.getByText(BLOCKED_REASON)).toBeTruthy();
  });

  it("挂载即被挡(Windows 装机版):行胶囊「已阻塞」,video-use 卡写明原因", async () => {
    Object.defineProperty(window, "videoWorkflowPlugins", {
      configurable: true,
      value: {
        status: vi.fn(async () => statusReply(pluginStatus("video-use", "blocked", BLOCKED_REASON))),
        prepare: vi.fn(),
        update: vi.fn(),
        repair: vi.fn(),
        rollback: vi.fn(),
      },
    });
    render(<PluginSettingsTab />);
    await waitFor(() => expect(videoUseCardHeader()).toContain("已阻塞"));
    expect(videoRowPill()).toEqual({ kind: "blocked", label: "已阻塞" });
    expect(screen.getByText(BLOCKED_REASON)).toBeTruthy();
  });
});
