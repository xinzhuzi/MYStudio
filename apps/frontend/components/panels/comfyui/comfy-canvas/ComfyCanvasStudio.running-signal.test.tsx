// @vitest-environment jsdom
// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md for details.

// 1203 画布占位页「返回」钮(ComfyCanvasSwap)按 ComfyCanvasStudio 的 onCanvasRunningChange 信号判显隐。
// 本文件钉真身信号口径:首拍即回调、值变即回调、running=远端探活 / 本机 serviceRunning+端口——
// 信号被拆分或重构动到时这里变红,返回钮不会静默失效。桩件与 ComfyCanvasStudio.test.tsx 同款,
// 独立成件(那边在拆分,互不牵连)。

import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ComfyCanvasStudio } from "./ComfyCanvasStudio";
import { createMockComfyEngineClient } from "@/components/panels/settings/comfy-engine/mock-comfy-engine-client";
import { resetComfyEngineAutoStartStateForTests } from "@/components/panels/settings/comfy-engine/useComfyEngineSettings";
import type { ComfyEngineClient, ComfyEngineStatus } from "@/components/panels/settings/comfy-engine/comfy-engine-contract";
import type { ComfyRemoteEngineStatus } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import { resetRemoteEngineVersionForTests } from "@/lib/studio/engine-line/resolve-engine-base-url";

vi.setConfig({ testTimeout: 30000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast: toasts }));

// 远端引擎:默认=sidecar 未跑(抛错→本机回落);远端用例按需覆写。探活默认不可达。
const remoteEngineMock = vi.hoisted(() => vi.fn(async (): Promise<ComfyRemoteEngineStatus> => {
  throw new Error("本地生图服务未运行");
}));
const probeEngineUrlMock = vi.hoisted(() => vi.fn(async (url?: string) => ({ ok: false, url: url ?? "" })));
vi.mock("@/lib/comfyui/comfy/comfy-sidecar-bridge", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    createHttpComfyWorkflowLibraryTransport: () => ({ importFiles: vi.fn(), content: vi.fn() }),
    getRemoteEngine: remoteEngineMock,
    probeEngineUrl: probeEngineUrlMock,
  };
});

const storeState = vi.hoisted(() => ({
  storyboards: [] as unknown[],
  novelChapters: [] as unknown[],
  scriptPlans: [] as unknown[],
  entityExtractions: [] as unknown[],
  productionTracks: [] as unknown[],
  activeChapterId: undefined as string | undefined,
  agentWorkData: [] as unknown[],
}));
vi.mock("@/stores/studio/studio-store", () => ({
  useStudioStore: { getState: () => storeState, subscribe: () => () => {} },
}));
const projectState = vi.hoisted(() => ({ activeProjectId: "project-a" }));
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: { getState: () => projectState, subscribe: () => () => {} },
}));
vi.mock("@/stores/editing/editing-store", () => ({
  useEditingStore: {
    getState: () => ({ editingProjects: {}, currentEditingProjectIdByEpisode: {} }),
    persist: { rehydrate: vi.fn(async () => undefined) },
  },
}));

afterEach(() => {
  cleanup();
  resetComfyEngineAutoStartStateForTests();
  delete (window as { comfyEngine?: ComfyEngineClient }).comfyEngine;
  delete window.remotionQueue;
  vi.clearAllMocks();
  vi.restoreAllMocks();
  remoteEngineMock.mockImplementation(async () => {
    throw new Error("本地生图服务未运行");
  });
  probeEngineUrlMock.mockImplementation(async (url?: string) => ({ ok: false, url: url ?? "" }));
  resetRemoteEngineVersionForTests();
});

function stubClient(status: Partial<ComfyEngineStatus>): ComfyEngineClient {
  return createMockComfyEngineClient({ initialStatus: status });
}

/** 引擎状态由用例说了算的客户端:每次查询都按 patch 覆写(自动拉起改不了它)。 */
function statusClient(
  status: Partial<ComfyEngineStatus>,
  patch: () => Partial<ComfyEngineStatus>,
): { client: ComfyEngineClient; startEngine: ReturnType<typeof vi.fn> } {
  const base = stubClient(status);
  const startEngine = vi.fn(async () => base.startEngine());
  return {
    startEngine,
    client: {
      ...base,
      startEngine,
      getEngineStatus: async () => ({ ...(await base.getEngineStatus()), ...patch() }),
    },
  };
}

/** 截住画布 5 秒 tick,由用例手动打(引擎状态的翻转换一拍才可见)。 */
function captureCanvasPolls(): Array<() => void> {
  const polls: Array<() => void> = [];
  const setInterval = window.setInterval.bind(window);
  vi.spyOn(window, "setInterval").mockImplementation((handler, timeout, ...args) => {
    if (timeout === 5000 && typeof handler === "function") {
      polls.push(() => handler(...args));
      return 123456 as unknown as ReturnType<typeof window.setInterval>;
    }
    return setInterval(handler, timeout, ...args) as unknown as ReturnType<typeof window.setInterval>;
  });
  return polls;
}

async function firePolls(polls: Array<() => void>): Promise<void> {
  await act(async () => {
    polls.forEach((poll) => poll());
  });
}

describe("ComfyCanvasStudio 运行信号 onCanvasRunningChange(画布占位页返回钮的显隐依据)", () => {
  it("引擎没在跑:挂载首拍即回调 false(占位页据此出返回钮)", async () => {
    // 真身挂载时引擎状态还没取到,这一拍报的就是 false——返回钮那头靠防闪延时兜住
    const { client } = statusClient(
      { installed: true, state: "ready", serviceRunning: false, port: 17001 },
      () => ({ serviceRunning: false, port: null }),
    );
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = client;
    const onCanvasRunningChange = vi.fn();
    render(<ComfyCanvasStudio onCanvasRunningChange={onCanvasRunningChange} />);
    await waitFor(() => expect(onCanvasRunningChange).toHaveBeenCalledWith(false), { timeout: 10000 });
    expect(onCanvasRunningChange).not.toHaveBeenCalledWith(true); // 自动拉起改不了桩状态:不会改口
  });

  it("引擎在跑(本机 serviceRunning + 端口)→ true;停了 → 下一拍回 false", async () => {
    let alive = true;
    const { client, startEngine } = statusClient(
      { installed: true, state: "ready", serviceRunning: true, port: 17007 },
      () => ({ serviceRunning: alive, port: alive ? 17007 : null }),
    );
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = client;
    const polls = captureCanvasPolls();
    const onCanvasRunningChange = vi.fn();
    render(<ComfyCanvasStudio onCanvasRunningChange={onCanvasRunningChange} />);
    await waitFor(() => expect(onCanvasRunningChange).toHaveBeenCalledWith(true), { timeout: 10000 });
    expect(startEngine).not.toHaveBeenCalled();
    alive = false; // 引擎中途停
    await firePolls(polls);
    await waitFor(() => expect(onCanvasRunningChange).toHaveBeenLastCalledWith(false), { timeout: 10000 });
  });

  it("远端引擎生效但没就绪 → 稳态 false(本机引擎在跑也不算)", async () => {
    // 只钉稳态:远端配置是异步解析的,解析落地前本机引擎在跑会先报一拍 true(随后改口 false)。
    // 这一拍由返回钮的防闪延时兜住,这里不钉中间序列
    const REMOTE_URL = "http://192.0.2.10:17000"; // 文档保留地址段,只当远端引擎桩
    remoteEngineMock.mockResolvedValue({ url: REMOTE_URL, effective: REMOTE_URL, source: "settings" });
    probeEngineUrlMock.mockImplementation(async () => ({ ok: false, url: REMOTE_URL, comfyui_version: null }));
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    const onCanvasRunningChange = vi.fn();
    render(<ComfyCanvasStudio onCanvasRunningChange={onCanvasRunningChange} />);
    expect(await screen.findByText("远端引擎未就绪", undefined, { timeout: 10000 })).toBeTruthy();
    await act(async () => undefined);
    expect(onCanvasRunningChange).toHaveBeenLastCalledWith(false);
  });
});
