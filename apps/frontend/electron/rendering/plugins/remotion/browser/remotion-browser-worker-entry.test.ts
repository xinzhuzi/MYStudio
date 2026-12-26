import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const handleMock = vi.hoisted(() => vi.fn<(data: unknown, emit: (event: unknown) => void) => Promise<unknown>>());

vi.mock("../../../../runtime/uncaught-exception-guard", () => ({
  installUncaughtExceptionGuard: () => undefined,
}));

vi.mock("./remotion-browser-worker-dependencies", () => ({
  createRemotionBrowserWorkerDependencies: () => ({}),
}));

vi.mock("./remotion-browser-worker-service", () => ({
  createRemotionBrowserWorkerService: () => ({ handle: handleMock }),
}));

// 入口文件一加载就读 process.parentPort,而且一个进程只处理一个请求;
// 每条用例给它一个新的假父端口并重新加载入口。
class FakeParentPort extends EventEmitter {
  readonly posted: unknown[] = [];

  postMessage(message: unknown): void {
    this.posted.push(message);
  }
}

const statusCommand = {
  schemaVersion: 1,
  requestId: "browser-1",
  action: "status",
  remotionVersion: "4.0.550",
};

const readyEvent = {
  kind: "status",
  requestId: "browser-1",
  status: { state: "ready", remotionVersion: "4.0.550" },
};

async function loadWorker(): Promise<FakeParentPort> {
  const port = new FakeParentPort();
  Object.defineProperty(process, "parentPort", { value: port, configurable: true, writable: true });
  vi.resetModules();
  await import("./remotion-browser-worker");
  return port;
}

describe("remotion browser worker entry", () => {
  let exits: number[];

  beforeEach(() => {
    vi.useFakeTimers();
    exits = [];
    vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      exits.push(code ?? 0);
    }) as never);
    handleMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    delete (process as unknown as Record<string, unknown>).parentPort;
  });

  it("posts the terminal event and then stays alive, waiting for the supervisor to terminate it", async () => {
    const port = await loadWorker();
    handleMock.mockImplementation(async (_data, emit) => {
      emit(readyEvent);
      return readyEvent;
    });
    port.emit("message", { data: statusCommand });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(handleMock).toHaveBeenCalledTimes(1);
    expect(port.posted).toEqual([readyEvent]);
    expect(exits).toEqual([]);
  });

  it("exits by itself once nobody terminates it before the fallback delay", async () => {
    const port = await loadWorker();
    handleMock.mockImplementation(async (_data, emit) => {
      emit(readyEvent);
      return readyEvent;
    });
    port.emit("message", { data: statusCommand });
    await vi.advanceTimersByTimeAsync(4_999);
    expect(exits).toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    expect(exits).toEqual([0]);
  });

  it("posts the error and holds the same way when the service throws", async () => {
    const port = await loadWorker();
    handleMock.mockRejectedValue(new Error("boom"));
    port.emit("message", { data: statusCommand });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(port.posted).toEqual([{ kind: "error", requestId: "invalid-request", message: "boom" }]);
    expect(exits).toEqual([]);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(exits).toEqual([1]);
  });
});
