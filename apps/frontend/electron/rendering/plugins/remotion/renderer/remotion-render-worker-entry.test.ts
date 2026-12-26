import { EventEmitter } from "node:events";
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const renderMock = vi.hoisted(() => vi.fn<(input: unknown) => Promise<unknown>>());

vi.mock("../../../../runtime/uncaught-exception-guard", () => ({
  installUncaughtExceptionGuard: () => undefined,
}));

vi.mock("./remotion-render-worker", () => ({
  RemotionRenderWorker: class {
    render = renderMock;
    cancel(): void {}
  },
}));

// 入口文件一加载就读 process.parentPort;这里给它一个假的父端口,把真入口逻辑跑起来。
class FakeParentPort extends EventEmitter {
  readonly posted: unknown[] = [];

  postMessage(message: unknown): void {
    this.posted.push(message);
  }
}

const shotInput = {
  target: "shot",
  jobId: "job-1",
  shotPlan: {},
  compositionProps: {},
  compositionId: "StoryboardShot",
  bundlePath: "/tmp/bundle",
  outputPath: "/tmp/output.mp4",
  browserExecutable: "/tmp/headless-shell",
  remotionVersion: "4.0.550",
};

const successResult = { success: true, jobId: "job-1", outputPath: "/tmp/output.mp4", composition: {} };

describe("remotion render worker entry", () => {
  let port: FakeParentPort;
  let exits: number[];
  let previousExitCode: NodeJS.Process["exitCode"];

  beforeAll(async () => {
    port = new FakeParentPort();
    Object.defineProperty(process, "parentPort", { value: port, configurable: true, writable: true });
    await import("./remotion-render-worker-entry");
  });

  afterAll(() => {
    delete (process as unknown as Record<string, unknown>).parentPort;
  });

  beforeEach(() => {
    vi.useFakeTimers();
    // 入口对不合法的命令会置 process.exitCode;记下原值,免得留给同进程里后面的测试文件
    previousExitCode = process.exitCode;
    exits = [];
    vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      exits.push(code ?? 0);
    }) as never);
    port.posted.length = 0;
    renderMock.mockReset();
  });

  afterEach(() => {
    process.exitCode = previousExitCode;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const sendRender = (): void => {
    port.emit("message", { data: { schemaVersion: 1, requestId: "req-1", action: "render", input: shotInput } });
  };

  it("posts the result and then stays alive, waiting for the supervisor to terminate it", async () => {
    renderMock.mockResolvedValue(successResult);
    sendRender();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(port.posted).toEqual([{ kind: "result", requestId: "req-1", result: successResult }]);
    expect(exits).toEqual([]);
  });

  it("posts the error and then stays alive the same way", async () => {
    renderMock.mockRejectedValue(new Error("render blew up"));
    sendRender();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(port.posted).toEqual([{ kind: "error", requestId: "req-1", message: "render blew up" }]);
    expect(exits).toEqual([]);
  });

  it("answers an invalid command with an error event and keeps waiting for the next command", async () => {
    port.emit("message", { data: { schemaVersion: 1, requestId: "req-bad", action: "render", input: {} } });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(port.posted).toHaveLength(1);
    expect(port.posted[0]).toMatchObject({ kind: "error", requestId: "req-bad" });
    expect((port.posted[0] as { message: string }).message).toContain("input.bundlePath");
    expect(renderMock).not.toHaveBeenCalled();
    expect(exits).toEqual([]);

    renderMock.mockResolvedValue(successResult);
    sendRender();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(port.posted[1]).toMatchObject({ kind: "result", requestId: "req-1" });
    expect(exits).toEqual([]);
  });

  it("exits by itself once nobody terminates it before the fallback delay", async () => {
    renderMock.mockResolvedValue(successResult);
    sendRender();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(exits).toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    expect(exits).toEqual([0]);
  });
});
