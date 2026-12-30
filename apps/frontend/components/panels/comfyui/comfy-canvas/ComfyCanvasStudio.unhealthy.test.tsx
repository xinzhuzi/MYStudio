// @vitest-environment jsdom

// 1227 Windows 显卡上下文坏死(任务 12-27-win-engine-dead-cuda-unadoptable)画布侧回归:
// 「在跑但不健康」读数下画布启动页说实话、给下一步,不再显示成「已就绪 [启动 ComfyUI]」;
// 挂载确保连续失败到封顶即停手(状态轮询照跑但不放行);画布卸载后一发都不再发。
// ComfyCanvasStudio.test.tsx 本轮带别的会话的在途改动,本任务的画布用例单独成件。

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ComfyCanvasStudio } from "./ComfyCanvasStudio";
import { createMockComfyEngineClient } from "@/components/panels/settings/comfy-engine/mock-comfy-engine-client";
import { resetComfyEngineAutoStartStateForTests } from "@/components/panels/settings/comfy-engine/useComfyEngineSettings";
import { ENSURE_MAX_CONSECUTIVE_FAILURES, type ComfyEngineClient, type ComfyEngineStatus } from "@/components/panels/settings/comfy-engine/comfy-engine-contract";
import type { ComfyRemoteEngineStatus } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import { resetRemoteEngineVersionForTests } from "@/lib/studio/engine-line/resolve-engine-base-url";
import { resetBridgeActionErrorReportForTests, resetBridgeActionResultRingForTests } from "./comfy-canvas-bridge-actions";

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast: toasts }));

// 远端引擎接管:sidecar 未跑 → 本机回落(与 jsdom 真实门禁等价),不出网
const remoteEngineMock = vi.hoisted(() => vi.fn(async (): Promise<ComfyRemoteEngineStatus> => {
  throw new Error("本地生图服务未运行");
}));
vi.mock("@/lib/comfyui/comfy/comfy-sidecar-bridge", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, getRemoteEngine: remoteEngineMock, probeEngineUrl: vi.fn(async () => ({ ok: false, url: "" })) };
});

const START_FAIL_MESSAGE = "端口 17000 的漫影 ComfyUI 实例未过收编门且无法停止(找不到或终止不了监听进程);请手动关闭该 ComfyUI 进程后重试,以免出现双引擎";
/** 不健康期间状态轮询的封顶间隔(与 useComfyEngineSettings 的 UNHEALTHY_POLL_MAX_INTERVAL_MS 同值)。 */
const UNHEALTHY_POLL_MAX = 60_000;

/** 完整的渲染层状态夹具:mock client 的全字段默认形状 + 不健康读数(队列空=「重启引擎」可点)。 */
async function unhealthyStatus(): Promise<ComfyEngineStatus> {
  return {
    ...(await createMockComfyEngineClient().getEngineStatus()),
    installed: true, state: "ready", version: "0.46.3", port: 17000,
    serviceRunning: false, unhealthyReason: "system_stats_http_error", queueState: "empty",
  };
}

function mountCanvas(overrides: Partial<ComfyEngineClient> = {}) {
  const base = createMockComfyEngineClient();
  const startEngine = vi.fn(async () => ({ accepted: false, message: START_FAIL_MESSAGE }));
  const restartEngine = vi.fn(async (): Promise<{ accepted: boolean; message?: string }> => ({ accepted: true }));
  const getEngineStatus = vi.fn(async () => unhealthyStatus());
  const client: ComfyEngineClient = { ...base, startEngine, restartEngine, getEngineStatus, ...overrides };
  (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = client;
  const view = render(<ComfyCanvasStudio />);
  return { ...view, startEngine, restartEngine, getEngineStatus };
}

/** 假定时器分小步推进(每步一个 act 作用域,让 React 在步间渲染;整段一个 act 会把
 *  期间的 setState 全压到作用域结束才渲染)。 */
const STEP_MS = 100;
async function advance(ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += STEP_MS) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(STEP_MS, ms - elapsed));
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  delete (window as { comfyEngine?: ComfyEngineClient }).comfyEngine;
  resetComfyEngineAutoStartStateForTests();
  resetBridgeActionResultRingForTests();
  resetBridgeActionErrorReportForTests();
  resetRemoteEngineVersionForTests();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("画布:引擎在跑但不健康(1227)", () => {
  it("启动页说实话并给「重启引擎」入口;不显示「ComfyUI 已就绪 [启动 ComfyUI]」,不出现内部报错原文", async () => {
    const { startEngine, restartEngine } = mountCanvas();
    await advance(200);

    expect(screen.getByText("ComfyUI 引擎在运行,但状态异常")).toBeTruthy();
    expect(screen.getByText(/状态接口报错/)).toBeTruthy();
    // 1230 评审建议 1:后端只给短码、不知成因,界面不把原因写死成「显卡上下文已坏」
    expect(screen.queryByText(/显卡上下文已坏/)).toBeNull();
    expect(screen.getByText(/需要重启引擎/)).toBeTruthy();
    // 1230 R4c:原先那句「下一步:重启引擎——先手动结束进程…」指路文案换成了动作
    const restart = screen.getByRole("button", { name: /重启引擎/ }) as HTMLButtonElement;
    expect(restart.disabled).toBe(false);
    expect(document.querySelector("[data-comfy-canvas-unhealthy-next-step]")).toBeNull();
    expect(document.querySelector("[data-comfy-canvas-restart-blocked]")).toBeNull();
    expect(restartEngine).not.toHaveBeenCalled(); // 入口在,但不自动点
    // 不是「没在跑」那套
    expect(screen.queryByText("ComfyUI 已就绪")).toBeNull();
    expect(screen.queryByRole("button", { name: "启动 ComfyUI" })).toBeNull();
    expect(document.querySelector("[data-comfy-canvas-start]")).toBeNull();
    expect(document.querySelector("[data-comfy-canvas-webview]")).toBeNull();
    // 后端报错原文不上界面(原因码只是短码,界面不显示它)
    expect(document.body.textContent ?? "").not.toContain("未过收编门");
    expect(document.body.textContent ?? "").not.toContain("system_stats_http_error");
    // 没封顶时不摆「已停止自动重试」
    expect(document.querySelector("[data-comfy-canvas-autostart-capped]")).toBeNull();
    expect(startEngine).toHaveBeenCalledTimes(1); // 自愈链照旧试一发(停旧再启动)
  });

  it("1230 R4:点「重启引擎」走后端重启 job;成功后引擎回到健康,画布自动进入", async () => {
    let healthy = false;
    const unhealthy = await unhealthyStatus();
    const getEngineStatus = vi.fn(async (): Promise<ComfyEngineStatus> => (healthy
      ? { ...unhealthy, serviceRunning: true, unhealthyReason: null, queueState: null }
      : unhealthy));
    const restartEngine = vi.fn(async (): Promise<{ accepted: boolean; message?: string }> => {
      healthy = true; // 重启 job 跑完
      return { accepted: true };
    });
    mountCanvas({ getEngineStatus, restartEngine });
    await advance(200);

    fireEvent.click(screen.getByRole("button", { name: /重启引擎/ }));
    expect(restartEngine).toHaveBeenCalledTimes(1);
    await advance(500);
    expect(toasts.success).toHaveBeenCalledWith("ComfyUI 引擎已重启");
    expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy();
    expect(screen.queryByText("ComfyUI 引擎在运行,但状态异常")).toBeNull();
  });

  it("1230 评审建议 4:重启在途、旧引擎已停 → 画布不闪回「已就绪 [启动]」,也不补发一次启动", async () => {
    const unhealthy = await unhealthyStatus();
    let phase: "unhealthy" | "stopped" | "healthy" = "unhealthy";
    const getEngineStatus = vi.fn(async (): Promise<ComfyEngineStatus> => {
      if (phase === "stopped") return { ...unhealthy, serviceRunning: false, unhealthyReason: null, queueState: null };
      if (phase === "healthy") return { ...unhealthy, serviceRunning: true, unhealthyReason: null, queueState: null };
      return unhealthy;
    });
    let finish!: () => void;
    const restartEngine = vi.fn(() => new Promise<{ accepted: boolean }>((resolve) => {
      finish = () => resolve({ accepted: true });
    }));
    const { startEngine } = mountCanvas({ getEngineStatus, restartEngine });
    await advance(200);
    const startsBefore = startEngine.mock.calls.length;

    fireEvent.click(screen.getByRole("button", { name: /重启引擎/ }));
    expect(restartEngine).toHaveBeenCalledTimes(1);
    phase = "stopped"; // 旧引擎已停、新引擎还没就绪
    await advance(UNHEALTHY_POLL_MAX + 10_000); // 跨过退避封顶(60 秒)内的一整拍状态轮询

    expect(screen.getByText("ComfyUI 引擎在运行,但状态异常")).toBeTruthy();
    expect(screen.queryByText("ComfyUI 已就绪")).toBeNull();
    expect(document.querySelector("[data-comfy-canvas-start]")).toBeNull();
    expect(startEngine.mock.calls.length).toBe(startsBefore);

    phase = "healthy";
    finish(); // 重启 job 跑完
    await advance(2_000);
    expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy();
    expect(screen.queryByText("ComfyUI 引擎在运行,但状态异常")).toBeNull();
  });

  it("1230 R4:重启被拒(后端大白话)→ 原话报出来,面板留在原地", async () => {
    const QUEUE_BUSY_MESSAGE = "引擎队列里还有任务在跑或排队,请先处理队列里的任务再重启";
    const restartEngine = vi.fn(async (): Promise<{ accepted: boolean; message?: string }> => ({
      accepted: false, message: QUEUE_BUSY_MESSAGE,
    }));
    mountCanvas({ restartEngine });
    await advance(200);

    fireEvent.click(screen.getByRole("button", { name: /重启引擎/ }));
    await advance(200);
    expect(restartEngine).toHaveBeenCalledTimes(1);
    expect(toasts.error).toHaveBeenCalledWith(QUEUE_BUSY_MESSAGE);
    expect(toasts.success).not.toHaveBeenCalled();
    expect(screen.getByText("ComfyUI 引擎在运行,但状态异常")).toBeTruthy();
    expect(document.querySelector("[data-comfy-canvas-webview]")).toBeNull();
  });

  it("1230 R4:队列不空 →「重启引擎」置灰并写明「先处理队列里的任务再重启」;点了不发请求", async () => {
    const unhealthy = await unhealthyStatus();
    const getEngineStatus = vi.fn(async (): Promise<ComfyEngineStatus> => ({ ...unhealthy, queueState: "busy" }));
    const { restartEngine } = mountCanvas({ getEngineStatus });
    await advance(200);

    const restart = screen.getByRole("button", { name: /重启引擎/ }) as HTMLButtonElement;
    expect(restart.disabled).toBe(true);
    expect(document.querySelector("[data-comfy-canvas-restart-blocked]")?.textContent)
      .toContain("先处理队列里的任务再重启");
    fireEvent.click(restart);
    expect(restartEngine).not.toHaveBeenCalled();
  });

  it("1230 R4:读不到队列(含老侧车不带该字段)→ 同样置灰并说明读不到(保守按不空)", async () => {
    for (const queueState of ["unknown", undefined] as const) {
      cleanup();
      const unhealthy = await unhealthyStatus();
      const getEngineStatus = vi.fn(async (): Promise<ComfyEngineStatus> => ({ ...unhealthy, queueState }));
      const { restartEngine } = mountCanvas({ getEngineStatus });
      await advance(200);

      const restart = screen.getByRole("button", { name: /重启引擎/ }) as HTMLButtonElement;
      expect(restart.disabled).toBe(true);
      expect(document.querySelector("[data-comfy-canvas-restart-blocked]")?.textContent)
        .toContain("暂时读不到引擎队列");
      fireEvent.click(restart);
      expect(restartEngine).not.toHaveBeenCalled();
    }
  });

  it("挂载确保连续失败:到封顶即停手并摆明原因;状态轮询照跑但不再放行", async () => {
    const { startEngine, getEngineStatus } = mountCanvas();
    await advance(10 * 60_000); // 10 分钟

    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);
    const statusCallsAtCap = getEngineStatus.mock.calls.length;
    expect(statusCallsAtCap).toBeGreaterThan(ENSURE_MAX_CONSECUTIVE_FAILURES); // 轮询在场
    await advance(5 * 60_000); // 再 5 分钟:启动零增长,轮询仍在跑
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);
    expect(getEngineStatus.mock.calls.length).toBeGreaterThan(statusCallsAtCap);

    const note = document.querySelector("[data-comfy-canvas-autostart-capped]");
    expect(note?.textContent ?? "").toContain(`已自动尝试启动 ${ENSURE_MAX_CONSECUTIVE_FAILURES} 次,均未成功,已停止自动重试`);
    expect(screen.getByText("ComfyUI 引擎在运行,但状态异常")).toBeTruthy();
    expect(toasts.error).not.toHaveBeenCalled(); // 静默链:停手也不弹窗
  });

  it("画布卸载后不再发:启动与状态探测都零增长", async () => {
    const { unmount, startEngine, getEngineStatus } = mountCanvas();
    await advance(2 * 60_000);
    const startsBefore = startEngine.mock.calls.length;
    const statusBefore = getEngineStatus.mock.calls.length;
    expect(startsBefore).toBeGreaterThanOrEqual(1);

    unmount();
    await advance(3 * 60_000);
    expect(startEngine.mock.calls.length).toBe(startsBefore);
    expect(getEngineStatus.mock.calls.length).toBe(statusBefore);
  });

  it("引擎被外部重启后探测读到健康:画布自动进 webview,不健康面板撤下", async () => {
    const base = createMockComfyEngineClient();
    const startEngine = vi.fn(async () => ({ accepted: false, message: START_FAIL_MESSAGE }));
    let healthy = false;
    const getEngineStatus = vi.fn(async (): Promise<ComfyEngineStatus> => (healthy
      ? { ...(await unhealthyStatus()), serviceRunning: true, unhealthyReason: null }
      : unhealthyStatus()));
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = { ...base, startEngine, getEngineStatus };
    render(<ComfyCanvasStudio />);
    // 不健康期间状态轮询已退避(10s/30s/70s/130s…),第三次尝试要等到 130 秒那一拍之后
    await advance(150_000);
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);

    healthy = true; // L3 规程手工重启引擎
    await advance(UNHEALTHY_POLL_MAX + 5_000);
    expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy();
    expect(screen.queryByText("ComfyUI 引擎在运行,但状态异常")).toBeNull();
  });
});
