// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TtsRuntimeStatus } from "@/types/tts";
import { LocalTtsPanel } from "./LocalTtsPanel";

const running: TtsRuntimeStatus = {
  installed: true,
  running: true,
  port: 17593,
  baseUrl: "http://127.0.0.1:17593",
  pythonInstalled: true,
  dependenciesReady: true,
};
const stopped = { ...running, running: false };
const progressPath = "/models/progress-json/test-model";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, resolve };
}

function fakeRuntime({
  downloadActive = false,
  status = vi.fn<() => Promise<TtsRuntimeStatus>>().mockResolvedValue(running),
  progress = async (): Promise<unknown> => ({ status: "downloading" }),
}: {
  downloadActive?: boolean;
  status?: () => Promise<TtsRuntimeStatus>;
  progress?: () => Promise<unknown>;
} = {}) {
  const request = vi.fn(async ({ path }: { path: string }) => {
    switch (path) {
      case "/models/status": return { models: [] };
      case "/tasks/active": return { downloads: downloadActive ? [{ model_name: "test-model", status: "downloading" }] : [], generations: [] };
      case "/models/cache-dir": return { path: "/models", scan_paths: [] };
      case progressPath: return progress();
      default: throw new Error(`Unexpected TTS request: ${path}`);
    }
  });
  vi.stubGlobal("ttsRuntime", {
    status,
    request,
    scanModelInventory: async () => [],
    start: async () => ({ success: true }),
    stop: async () => ({ success: true }),
  });
  return request;
}

async function tick(ms: number) {
  await act(async () => vi.advanceTimersByTimeAsync(ms));
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("LocalTtsPanel with the TTS bridge", () => {
  it("stops progress requests if the panel unmounts before its first poll returns", async () => {
    const first = deferred<unknown>();
    const request = fakeRuntime({ downloadActive: true, progress: () => first.promise });
    const { unmount } = render(<LocalTtsPanel />);
    await tick(500);
    expect(request.mock.calls.filter(([input]) => input.path === progressPath)).toHaveLength(1);

    unmount();
    await act(async () => first.resolve({ model_name: "test-model", status: "downloading" }));
    await tick(1500);

    expect(request.mock.calls.filter(([input]) => input.path === progressPath)).toHaveLength(1);
  });

  it("does not restore a stale running state when a periodic refresh resolves after Stop", async () => {
    const oldPoll = deferred<TtsRuntimeStatus>();
    const status = vi.fn<() => Promise<TtsRuntimeStatus>>()
      .mockResolvedValueOnce(running)
      .mockReturnValueOnce(oldPoll.promise)
      .mockResolvedValue(stopped);
    fakeRuntime({ status });
    render(<LocalTtsPanel />);
    await tick(500);
    await tick(5000);

    fireEvent.click(screen.getByRole("button", { name: "停止 TTS 后端服务" }));
    await tick(0);
    // 独立态页头胶囊与卡片「状态」行同口径同文案(getByText 会命中两处),这里读卡片的「状态：」行
    const cardStatus = () => screen.getByText("状态：").nextElementSibling?.textContent;
    expect(cardStatus()).toBe("已安装，未运行");

    await act(async () => oldPoll.resolve(running));
    expect(cardStatus()).toBe("已安装，未运行");
    expect(screen.queryByRole("button", { name: "停止 TTS 后端服务" })).toBeNull();
  });

  it("polls periodically after a successful manual start", async () => {
    const status = vi.fn<() => Promise<TtsRuntimeStatus>>()
      .mockResolvedValueOnce(stopped)
      .mockResolvedValueOnce(running)
      .mockResolvedValue({ ...running, modelCacheDir: "/updated-by-poll" });
    fakeRuntime({ status });
    render(<LocalTtsPanel />);
    await tick(500);

    fireEvent.click(screen.getByRole("button", { name: "启动 TTS 后端服务" }));
    await tick(0);
    expect(screen.getByRole("button", { name: "停止 TTS 后端服务" })).toBeTruthy();
    await tick(5000);

    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "模型缓存安装路径" }).value).toBe("/updated-by-poll");
  });
});
