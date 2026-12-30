// @vitest-environment jsdom

// 1230 R4(用户裁定,任务 12-27-win-engine-dead-cuda-unadoptable)hook 层增量:
// ①「重启引擎」入口(restartService):一键走后端重启 job(队列闸在后端),成功=回到健康并解掉
//   手停闩与失败封顶;失败=把后端的大白话原因报出来,不解封、不弹成功;撞 sidecar 死窗自愈补试;
//   多个挂载同时点合流成一次请求。
// ②「不健康→没在跑」即解封:用户照提示手动结束了卡死的引擎进程,下一次状态探测读到「没在跑」
//   就把静默确保的失败连击清零,自动确保可以再试(R3 的封顶只认「读到健康」一条解封路)。
// R1–R3 的用例在 useComfyEngineSettings.auto-ensure-cap.test.tsx;本件只放 R4 增量。
// 假定时器分小步推进(每步一个 act 作用域),零真实等待。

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
const QUEUE_BUSY_MESSAGE = "引擎队列里还有任务在跑或排队,请先处理队列里的任务再重启";

const UNHEALTHY = {
  installed: true, state: "ready" as const, version: "0.46.3", port: PORT,
  serviceRunning: false, unhealthyReason: "system_stats_http_error", queueState: "empty" as const,
};
const HEALTHY = { ...UNHEALTHY, serviceRunning: true, unhealthyReason: null, queueState: null };
const STOPPED = { ...UNHEALTHY, unhealthyReason: null, queueState: null };

type Ack = { accepted: boolean; message?: string };

/** 完整的渲染层状态夹具(取 mock client 的默认全字段形状,再覆写)。 */
async function statusOf(overrides: Partial<ComfyEngineStatus>): Promise<ComfyEngineStatus> {
  return { ...(await createMockComfyEngineClient().getEngineStatus()), ...overrides };
}

/** 推进假定时器并让其间到期的回调与它们派生的 promise 结算完(分小步、每步一个 act 作用域)。 */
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

function makeClient() {
  const base = createMockComfyEngineClient();
  const startEngine = vi.fn(async (): Promise<Ack> => ({ accepted: false, message: START_FAIL_MESSAGE }));
  const restartEngine = vi.fn(async (): Promise<Ack> => ({ accepted: true }));
  const getEngineStatus = vi.fn(async (): Promise<ComfyEngineStatus> => statusOf(UNHEALTHY));
  const client = { ...base, startEngine, restartEngine, getEngineStatus };
  return { base, client, startEngine, restartEngine, getEngineStatus };
}

/** 让静默确保连败到封顶(每个冷却窗发一次)。 */
async function capAutoEnsure(result: { current: ReturnType<typeof useComfyEngineSettings> }) {
  for (let window = 0; window < 10; window += 1) {
    await act(async () => {
      await result.current.ensureServiceRunning();
    });
    await advance(ENSURE_RETRY_COOLDOWN_MS + 5_000);
  }
  expect(result.current.autoEnsureFailures).toBe(ENSURE_MAX_CONSECUTIVE_FAILURES);
}

describe("重启引擎(1230 R4a)", () => {
  it("一键走后端重启 job:成功=回到健康、提示成功,并解掉手停闩与失败封顶", async () => {
    const { client, startEngine, restartEngine, getEngineStatus } = makeClient();
    const { result } = renderHook(() => useComfyEngineSettings({ client, pollIntervalMs: 5 }));
    await advance(10);
    await capAutoEnsure(result);
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);
    // 用户先前显式停过:手停闩在,自动确保一律让路
    await act(async () => {
      await result.current.stopService();
    });
    await act(async () => {
      await result.current.ensureServiceRunning();
    });
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);

    getEngineStatus.mockResolvedValue(await statusOf(HEALTHY)); // 重启 job 跑完,引擎回到健康
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.restartService();
    });
    expect(restartEngine).toHaveBeenCalledTimes(1);
    expect(result.current.isRestartingService).toBe(true);
    await act(async () => {
      await pending;
    });
    expect(result.current.isRestartingService).toBe(false);
    expect(toasts.success).toHaveBeenCalledWith("ComfyUI 引擎已重启");
    expect(result.current.status?.serviceRunning).toBe(true);
    expect(result.current.autoEnsureFailures).toBe(0);
    // 手停闩已解:冷却过后自动确保照常能发(用户意图=要跑)
    await advance(ENSURE_RETRY_COOLDOWN_MS + 5_000);
    await act(async () => {
      await result.current.ensureServiceRunning();
    });
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES + 1);
  });

  it("被拒(队列不空/强停闸不齐):把后端的大白话原因报出来,不解封、不弹成功", async () => {
    const { client, startEngine, restartEngine } = makeClient();
    restartEngine.mockResolvedValue({ accepted: false, message: QUEUE_BUSY_MESSAGE });
    const { result } = renderHook(() => useComfyEngineSettings({ client, pollIntervalMs: 5 }));
    await advance(10);
    await capAutoEnsure(result);

    await act(async () => {
      await result.current.restartService();
    });
    expect(toasts.error).toHaveBeenCalledWith(QUEUE_BUSY_MESSAGE);
    expect(toasts.success).not.toHaveBeenCalled();
    expect(result.current.isRestartingService).toBe(false);
    expect(result.current.autoEnsureFailures).toBe(ENSURE_MAX_CONSECUTIVE_FAILURES);
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);
  });

  it("请求本身抛错:原话报出(后端 EngineOpError 都是大白话),不留「重启中」", async () => {
    const { client, restartEngine } = makeClient();
    restartEngine.mockRejectedValue(new Error(START_FAIL_MESSAGE));
    const { result } = renderHook(() => useComfyEngineSettings({ client, pollIntervalMs: 5 }));
    await advance(10);

    await act(async () => {
      await result.current.restartService();
    });
    expect(toasts.error).toHaveBeenCalledWith(START_FAIL_MESSAGE);
    expect(result.current.isRestartingService).toBe(false);
  });

  it("撞上 sidecar 死窗:prepare 自愈后补试一次(与启动链同款)", async () => {
    const { client, restartEngine } = makeClient();
    restartEngine.mockRejectedValueOnce(new Error("本地生图服务未运行")).mockResolvedValueOnce({ accepted: true });
    const { result } = renderHook(() =>
      useComfyEngineSettings({ client, pollIntervalMs: 5, sidecarHealWaitMs: 1 }));
    await advance(10);

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.restartService();
    });
    await advance(50); // 过 sidecar 自愈等待(假定时器下的 setTimeout)
    await act(async () => {
      await pending;
    });
    expect(restartEngine).toHaveBeenCalledTimes(2);
    expect(toasts.success).toHaveBeenCalledWith("ComfyUI 引擎已重启");
  });

  it("在途合流:两个挂载同时点只发一次请求,两边都显示重启中", async () => {
    const { client } = makeClient();
    let settle: (reply: Ack) => void = () => {};
    const restartEngine = vi.fn(() => new Promise<Ack>((resolve) => { settle = resolve; }));
    const shared = { ...client, restartEngine };
    const first = renderHook(() => useComfyEngineSettings({ client: shared, pollIntervalMs: 5 }));
    const second = renderHook(() => useComfyEngineSettings({ client: shared, pollIntervalMs: 5 }));
    await advance(10);

    let one!: Promise<void>;
    let two!: Promise<void>;
    act(() => {
      one = first.result.current.restartService();
      two = second.result.current.restartService();
    });
    expect(restartEngine).toHaveBeenCalledTimes(1);
    expect(first.result.current.isRestartingService).toBe(true);
    expect(second.result.current.isRestartingService).toBe(true);
    await act(async () => {
      settle({ accepted: true });
      await Promise.all([one, two]);
    });
    expect(first.result.current.isRestartingService).toBe(false);
    expect(second.result.current.isRestartingService).toBe(false);
  });

  it("无桥(纯浏览器):点了只报「仅桌面可用」,不发请求", async () => {
    const { result } = renderHook(() => useComfyEngineSettings({ client: undefined, pollIntervalMs: 5 }));
    await act(async () => {
      await result.current.restartService();
    });
    expect(toasts.error).toHaveBeenCalledWith("ComfyUI 引擎配置仅在桌面应用中可用");
    expect(result.current.isRestartingService).toBe(false);
  });
});

describe("不健康→没在跑即解封(1230 R4d)", () => {
  it("用户照提示手动结束了卡死的引擎:状态探测读到「没在跑」就清失败计数,自动确保可以再试", async () => {
    const { client, startEngine, getEngineStatus } = makeClient();
    const { result } = renderHook(() =>
      useComfyEngineSettings({ client, pollIntervalMs: 5, statusPollIntervalMs: 5_000 }));
    await advance(10);
    await capAutoEnsure(result);
    expect(result.current.status?.unhealthyReason).toBe("system_stats_http_error");
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);

    getEngineStatus.mockResolvedValue(await statusOf(STOPPED)); // 进程被手动结束:不健康→没在跑
    await advance(UNHEALTHY_POLL_MAX_INTERVAL_MS + 5_000);
    expect(result.current.status?.unhealthyReason).toBeNull();
    expect(result.current.autoEnsureFailures).toBe(0);
    await act(async () => {
      await result.current.ensureServiceRunning();
    });
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES + 1); // 解封后自动链恢复
  });

  it("仍是「在跑但不健康」的读数不清计数(封顶照旧停手)", async () => {
    const { client, startEngine } = makeClient();
    const { result } = renderHook(() =>
      useComfyEngineSettings({ client, pollIntervalMs: 5, statusPollIntervalMs: 5_000 }));
    await advance(10);
    await capAutoEnsure(result);

    for (let window = 0; window < 5; window += 1) {
      await advance(30_000);
      await act(async () => {
        await result.current.ensureServiceRunning();
      });
    }
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);
    expect(result.current.autoEnsureFailures).toBe(ENSURE_MAX_CONSECUTIVE_FAILURES);
  });

  it("没见过不健康读数的连败不清(停手照旧,只认「读到健康」与手动启动两条解封路)", async () => {
    const { client, startEngine, getEngineStatus } = makeClient();
    getEngineStatus.mockResolvedValue(await statusOf(STOPPED)); // 从头到尾都是「没在跑」
    const { result } = renderHook(() =>
      useComfyEngineSettings({ client, pollIntervalMs: 5, statusPollIntervalMs: 5_000 }));
    await advance(10);
    await capAutoEnsure(result);

    await advance(60_000);
    expect(result.current.autoEnsureFailures).toBe(ENSURE_MAX_CONSECUTIVE_FAILURES);
    await act(async () => {
      await result.current.ensureServiceRunning();
    });
    expect(startEngine).toHaveBeenCalledTimes(ENSURE_MAX_CONSECUTIVE_FAILURES);
  });
});


describe("不健康期间轮询退避的底数(1230 评审建议 7)", () => {
  it("自动拉起在途(基础间隔 800 毫秒)时退避仍按 5 秒起算:9 秒内不追加探测", async () => {
    const { client, startEngine, getEngineStatus } = makeClient();
    let release!: (value: Ack) => void;
    startEngine.mockImplementation(() => new Promise<Ack>((resolve) => { release = resolve; }));
    const { result } = renderHook(() =>
      useComfyEngineSettings({
        client,
        pollIntervalMs: 5,
        statusPollIntervalMs: 5_000,
        startingStatusPollIntervalMs: 800,
      }));
    await advance(10);
    expect(result.current.status?.unhealthyReason).toBe("system_stats_http_error");
    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.ensureServiceRunning();
    });
    expect(result.current.isStartingService).toBe(true);
    const before = getEngineStatus.mock.calls.length;
    await advance(9_000);
    // 旧写法拿 800 毫秒当底数:1.6 秒、3.2 秒、6.4 秒各追加一发;底数取 5 秒后第一发在 10 秒
    expect(getEngineStatus.mock.calls.length - before).toBe(0);
    release({ accepted: false, message: START_FAIL_MESSAGE });
    await act(async () => {
      await pending;
    });
  });
});
