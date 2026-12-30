// @vitest-environment jsdom

// 1227 Windows 显卡上下文坏死(任务 12-27-win-engine-dead-cuda-unadoptable)回归:
// 画布挂载确保的封顶(R2/AC3)与不健康期间的状态探测降频(R3)。
//
// 实录:引擎「在跑但不健康」时静默确保每次都倒在「停旧」上;30 秒冷却只冷却不封顶,
// 5 秒一发的状态轮询每 30 秒放行一次 → 08:17 起两小时多重发 146 次、离开画布也不停;
// 每次 /system_stats 探测都让引擎往日志追加一段堆栈(1.2–1.6 KB/秒)。
// 假定时器推进冷却窗与轮询拍,零真实等待。

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockComfyEngineClient } from "./mock-comfy-engine-client";
import {
  ENSURE_RETRY_COOLDOWN_MS,
  UNHEALTHY_POLL_MAX_INTERVAL_MS,
  resetComfyEngineAutoStartStateForTests,
  useComfyEngineSettings,
} from "./useComfyEngineSettings";
import { ENSURE_MAX_CONSECUTIVE_FAILURES, type ComfyEngineStatus } from "./comfy-engine-contract";

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast: toasts }));

const PORT = 17000;
const START_FAIL_MESSAGE = "端口 17000 的漫影 ComfyUI 实例未过收编门且无法停止(找不到或终止不了监听进程);请手动关闭该 ComfyUI 进程后重试,以免出现双引擎";

const UNHEALTHY_INITIAL = {
  installed: true, state: "ready" as const, version: "0.46.3", port: PORT,
  serviceRunning: false, unhealthyReason: "system_stats_http_error",
};
const HEALTHY_INITIAL = { ...UNHEALTHY_INITIAL, serviceRunning: true, unhealthyReason: null };

/** 完整的渲染层状态夹具(取 mock client 的默认全字段形状,再覆写)。 */
async function statusOf(overrides: Partial<ComfyEngineStatus>): Promise<ComfyEngineStatus> {
  return { ...(await createMockComfyEngineClient().getEngineStatus()), ...overrides };
}

/** 推进假定时器并让其间到期的回调与它们派生的 promise 结算完。分小步、每步一个 act
 *  作用域:整段塞进一个 act 会把期间的 setState 全压到作用域结束才渲染,轮询节拍
 *  (依赖渲染后重算的间隔)就永远不会变。 */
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
  resetComfyEngineAutoStartStateForTests();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function makeClient(overrides: Partial<Parameters<typeof createMockComfyEngineClient>[0]> = {}) {
  const base = createMockComfyEngineClient(overrides);
  const startEngine = vi.fn(async (): Promise<{ accepted: boolean; message: string }> => ({ accepted: false, message: START_FAIL_MESSAGE }));
  const getEngineStatus = vi.fn(async (): Promise<ComfyEngineStatus> => statusOf(UNHEALTHY_INITIAL));
  return { base, startEngine, getEngineStatus, client: { ...base, startEngine, getEngineStatus } };
}

describe("静默确保封顶(1227:挂载确保连续失败即停手)", () => {
  it("连续失败到封顶数即不再发;冷却过期、状态轮询、重挂载都不放行", async () => {
    const { client, startEngine, getEngineStatus } = makeClient();
    const { result, unmount } = renderHook(() =>
      useComfyEngineSettings({ client, pollIntervalMs: 5, statusPollIntervalMs: 5_000 }),
    );
    await advance(10); // 挂载探测就位
    expect(result.current.status?.unhealthyReason).toBe("system_stats_http_error");
    expect(result.current.autoEnsureFailures).toBe(0);

    // 每过一个冷却窗补一次 ensure(=画布挂载 effect 在状态轮询刷新后重评):逐次记失败
    for (let attempt = 1; attempt <= ENSURE_MAX_CONSECUTIVE_FAILURES; attempt += 1) {
      await act(async () => {
        await result.current.ensureServiceRunning();
      });
      expect(startEngine).toHaveBeenCalledTimes(attempt);
      expect(result.current.autoEnsureFailures).toBe(attempt);
      expect(result.current.isStartingService).toBe(false);
      // 冷却窗内重入:让路(既有闸不变)
      await act(async () => {
        await result.current.ensureServiceRunning();
      });
      expect(startEngine).toHaveBeenCalledTimes(attempt);
      await advance(ENSURE_RETRY_COOLDOWN_MS + 5_000);
    }
    expect(ENSURE_MAX_CONSECUTIVE_FAILURES).toBeLessThanOrEqual(3); // 小而合理的封顶
    expect(result.current.autoEnsureFailures).toBe(ENSURE_MAX_CONSECUTIVE_FAILURES);

    // 封顶后:推进 10 分钟(状态轮询照跑),每个冷却窗都再试一次 ensure——启动零增长
    const statusCallsAtCap = getEngineStatus.mock.calls.length;
    for (let window = 0; window < 20; window += 1) {
      await advance(30_000);
      await act(async () => {
        await result.current.ensureServiceRunning();
      });
    }
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);
    expect(getEngineStatus.mock.calls.length).toBeGreaterThan(statusCallsAtCap); // 轮询在场,只是不再放行
    expect(result.current.autoEnsureFailures).toBe(ENSURE_MAX_CONSECUTIVE_FAILURES);

    // 画布卸载重挂(切页签)= module 级计数不清:同样不放行
    unmount();
    const remounted = renderHook(() =>
      useComfyEngineSettings({ client, pollIntervalMs: 5, statusPollIntervalMs: 5_000 }),
    );
    await advance(10);
    expect(remounted.result.current.autoEnsureFailures).toBe(ENSURE_MAX_CONSECUTIVE_FAILURES);
    await act(async () => {
      await remounted.result.current.ensureServiceRunning();
    });
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);
  });

  it("跨实例合并计数:两个画布挂载各发各的 ensure,总发送数仍封顶", async () => {
    const { client, startEngine } = makeClient();
    const first = renderHook(() => useComfyEngineSettings({ client, pollIntervalMs: 5, statusPollIntervalMs: 5_000 }));
    const second = renderHook(() => useComfyEngineSettings({ client, pollIntervalMs: 5, statusPollIntervalMs: 5_000 }));
    await advance(10);
    for (let window = 0; window < 10; window += 1) {
      await act(async () => {
        await Promise.all([first.result.current.ensureServiceRunning(), second.result.current.ensureServiceRunning()]);
      });
      await advance(ENSURE_RETRY_COOLDOWN_MS + 5_000);
    }
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);
    expect(second.result.current.autoEnsureFailures).toBe(ENSURE_MAX_CONSECUTIVE_FAILURES); // 界面读数跨实例一致
  });

  it("静默链失败照旧零 toast(封顶是静默停手,不靠弹窗)", async () => {
    const { client } = makeClient();
    const { result } = renderHook(() => useComfyEngineSettings({ client, pollIntervalMs: 5 }));
    await advance(10);
    for (let window = 0; window < 10; window += 1) {
      await act(async () => {
        await result.current.ensureServiceRunning();
      });
      await advance(ENSURE_RETRY_COOLDOWN_MS + 5_000);
    }
    expect(result.current.autoEnsureFailures).toBe(ENSURE_MAX_CONSECUTIVE_FAILURES);
    expect(toasts.error).not.toHaveBeenCalled();
    expect(toasts.success).not.toHaveBeenCalled();
  });

  it("手动启动成功即解封(用户意图翻回「要跑」,与手动停止闩同路)", async () => {
    const { client, startEngine } = makeClient();
    const { result } = renderHook(() => useComfyEngineSettings({ client, pollIntervalMs: 5 }));
    await advance(10);
    for (let window = 0; window < 10; window += 1) {
      await act(async () => {
        await result.current.ensureServiceRunning();
      });
      await advance(ENSURE_RETRY_COOLDOWN_MS + 5_000);
    }
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);

    startEngine.mockResolvedValueOnce({ accepted: true, message: "" });
    await act(async () => {
      await result.current.startService();
    });
    expect(toasts.success).toHaveBeenCalledWith("ComfyUI 引擎服务已启动");
    expect(result.current.autoEnsureFailures).toBe(0);
    await advance(ENSURE_RETRY_COOLDOWN_MS + 5_000);
    await act(async () => {
      await result.current.ensureServiceRunning();
    });
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES + 2); // 解封后自动链恢复
  });

  it("状态探测看到引擎健康即解封(引擎被外部重启后,下次中途死自动拉起照常)", async () => {
    const { client, getEngineStatus } = makeClient();
    const { result } = renderHook(() => useComfyEngineSettings({ client, pollIntervalMs: 5, statusPollIntervalMs: 5_000 }));
    await advance(10);
    for (let window = 0; window < 10; window += 1) {
      await act(async () => {
        await result.current.ensureServiceRunning();
      });
      await advance(ENSURE_RETRY_COOLDOWN_MS + 5_000);
    }
    expect(result.current.autoEnsureFailures).toBe(ENSURE_MAX_CONSECUTIVE_FAILURES);

    getEngineStatus.mockResolvedValue(await statusOf(HEALTHY_INITIAL)); // 引擎被外部重启(L3 规程)→ 探测读到健康
    await advance(UNHEALTHY_POLL_MAX_INTERVAL_MS + 5_000);
    expect(result.current.status?.serviceRunning).toBe(true);
    expect(result.current.autoEnsureFailures).toBe(0);
  });

  it("画布卸载后不再发:在途启动结算后不补发状态探测,此后启动与探测都零增长", async () => {
    const base = createMockComfyEngineClient();
    let settleStart: (reply: { accepted: boolean; message: string }) => void = () => {};
    const startEngine = vi.fn(() => new Promise<{ accepted: boolean; message: string }>((resolve) => { settleStart = resolve; }));
    const getEngineStatus = vi.fn(async (): Promise<ComfyEngineStatus> => statusOf(UNHEALTHY_INITIAL));
    const client = { ...base, startEngine, getEngineStatus };
    const { result, unmount } = renderHook(() => useComfyEngineSettings({ client, pollIntervalMs: 5, statusPollIntervalMs: 5_000 }));
    await advance(10);
    const statusCallsBefore = getEngineStatus.mock.calls.length;

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.ensureServiceRunning(); // 启动在途(侧车正跑停旧)
    });
    expect(startEngine).toHaveBeenCalledTimes(1);
    expect(result.current.isStartingService).toBe(true);

    unmount(); // 用户离开画布阶段页
    await act(async () => {
      settleStart({ accepted: false, message: "" });
      await pending;
    });
    await advance(120_000);
    expect(startEngine).toHaveBeenCalledTimes(1);
    expect(getEngineStatus.mock.calls.length).toBe(statusCallsBefore); // 卸载后一发都没有
  });
});

describe("不健康期间的状态探测降频(1227 R3)", () => {
  it("引擎持续不健康:轮询间隔逐拍翻倍到封顶间隔;恢复健康即回正常间隔", async () => {
    const { client, getEngineStatus } = makeClient();
    const stamps: number[] = [];
    getEngineStatus.mockImplementation(async () => {
      stamps.push(Date.now());
      return statusOf(UNHEALTHY_INITIAL);
    });
    const { result } = renderHook(() => useComfyEngineSettings({ client, pollIntervalMs: 5, statusPollIntervalMs: 5_000 }));
    await advance(10);
    expect(stamps.length).toBe(1); // 挂载首探
    const firstUnhealthyAt = stamps[0]!;

    await advance(5 * 60_000); // 5 分钟不健康
    expect(result.current.status?.unhealthyReason).toBe("system_stats_http_error");
    const polled = stamps.slice(1).map((at) => at - firstUnhealthyAt);
    // 5 秒一发=60 拍;退避后:10s、20s、40s、之后每 60s 一拍 → 前 5 分钟 6 拍上下
    expect(polled.length).toBeLessThanOrEqual(8);
    expect(polled.length).toBeGreaterThanOrEqual(5);
    // 间隔只会在上一拍渲染之后才换(渲染延迟最多一个推进步),所以每个间隔允许 +1 秒松量
    const gaps = polled.map((at, index) => at - (index === 0 ? 0 : polled[index - 1]!));
    const near = (gap: number, expected: number) => {
      expect(gap).toBeGreaterThanOrEqual(expected);
      expect(gap).toBeLessThanOrEqual(expected + 1_000);
    };
    near(gaps[0]!, 10_000);
    near(gaps[1]!, 20_000);
    near(gaps[2]!, 40_000);
    for (const gap of gaps.slice(3)) near(gap, UNHEALTHY_POLL_MAX_INTERVAL_MS);
    for (let index = 1; index < gaps.length; index += 1) {
      expect(gaps[index]!).toBeGreaterThanOrEqual(gaps[index - 1]!); // 只退不进
    }

    getEngineStatus.mockImplementation(async () => {
      stamps.push(Date.now());
      return statusOf(HEALTHY_INITIAL); // 引擎重启好了
    });
    const healthyFrom = stamps.length;
    await advance(30_000);
    expect(result.current.status?.serviceRunning).toBe(true);
    const healthyGaps = stamps.slice(healthyFrom + 1).map((at, index) => at - stamps[healthyFrom + index]!);
    expect(healthyGaps.length).toBeGreaterThanOrEqual(3); // 30 秒里回到 5 秒一发
    for (const gap of healthyGaps) expect(gap).toBeLessThanOrEqual(5_000 + 1_000);
  });

  it("不传 statusPollIntervalMs(设置页):不健康读数也不起轮询(「严禁常驻轮询」纪律不变)", async () => {
    const { client, getEngineStatus } = makeClient();
    const { result } = renderHook(() => useComfyEngineSettings({ client, pollIntervalMs: 5 }));
    await advance(10);
    expect(result.current.status?.unhealthyReason).toBe("system_stats_http_error");
    const settled = getEngineStatus.mock.calls.length;
    await advance(120_000);
    expect(getEngineStatus.mock.calls.length).toBe(settled);
  });
});
