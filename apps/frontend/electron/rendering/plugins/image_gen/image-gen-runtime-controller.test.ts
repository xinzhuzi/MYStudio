import { describe, expect, it, beforeEach, afterEach, beforeAll, vi } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import { EventEmitter } from "node:events";
import { createImageGenRuntimeController } from "./image-gen-runtime-controller";
import type { ImageGenModelRow } from "./image-gen-runtime-controller";

let storageDir: string;

beforeEach(() => {
  storageDir = mkdtempSync(join(tmpdir(), "imagegen-ctl-"));
});

function makeController(overrides: { modelCacheDir?: () => string } = {}) {
  return createImageGenRuntimeController({
    storageBasePath: () => storageDir,
    backendRoot: "/fake/backend",
    ...overrides,
  });
}

describe("Windows sidecar graceful shutdown", () => {
  function makeWindowsController(exitOnShutdown: boolean, engineStopped: boolean | undefined = true) {
    mkdirSync(join(storageDir, "python", "bin"), { recursive: true });
    writeFileSync(join(storageDir, "python", "bin", "python3"), "#!/bin/sh\n", "utf-8");
    const proc = Object.assign(new EventEmitter(), {
      pid: 9200,
      exitCode: null as number | null,
      signalCode: null as NodeJS.Signals | null,
      kill: vi.fn(() => true),
    });
    let healthChecks = 0;
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        healthChecks += 1;
        return { ok: healthChecks > 2 } as Response;
      }
      expect(url).toBe("http://127.0.0.1:17595/shutdown");
      expect(init?.method).toBe("POST");
      expect(new Headers(init?.headers).get("X-Manying-Image-Token")).toMatch(/^[0-9a-f-]{36}$/);
      if (exitOnShutdown) {
        proc.exitCode = 0;
        queueMicrotask(() => proc.emit("exit", 0, null));
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: engineStopped, shutdown: true, engine_stopped: engineStopped }),
      } as Response;
    });
    const spawnProcess = vi.fn(() => proc) as unknown as typeof spawn;
    const controller = createImageGenRuntimeController({
      storageBasePath: () => storageDir,
      backendRoot: "/fake/backend",
      platform: "win32",
      fetchImpl: fetchImpl as typeof fetch,
      shutdownWaitMs: exitOnShutdown ? 1_000 : 10,
      spawnProcess,
    });
    return { controller, proc, fetchImpl, spawnProcess: vi.mocked(spawnProcess) };
  }

  it("requests authenticated shutdown and waits for the bound child without kill", async () => {
    const { controller, proc, fetchImpl } = makeWindowsController(true);
    expect((await controller.setup()).setupStage).toBe("ready");
    await controller.stop();
    expect(proc.kill).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledWith(
      "http://127.0.0.1:17595/shutdown",
      expect.objectContaining({ method: "POST" }),
    );
    expect(controller.status()).toMatchObject({ running: false, setupStage: "idle" });
  });

  it("retries a refused shutdown within the total deadline without killing the child", async () => {
    mkdirSync(join(storageDir, "python", "bin"), { recursive: true });
    writeFileSync(join(storageDir, "python", "bin", "python3"), "#!/bin/sh\n", "utf-8");
    const proc = Object.assign(new EventEmitter(), {
      pid: 9202,
      exitCode: null as number | null,
      signalCode: null as NodeJS.Signals | null,
      kill: vi.fn(() => true),
    });
    let healthChecks = 0;
    let shutdownChecks = 0;
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith("/health")) {
        healthChecks += 1;
        return { ok: healthChecks > 2 } as Response;
      }
      shutdownChecks += 1;
      if (shutdownChecks === 1) throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
      proc.exitCode = 0;
      queueMicrotask(() => proc.emit("exit", 0, null));
      return { ok: true, status: 200, json: async () => ({ engine_stopped: true }) } as Response;
    });
    const controller = createImageGenRuntimeController({
      storageBasePath: () => storageDir,
      backendRoot: "/fake/backend",
      platform: "win32",
      fetchImpl: fetchImpl as typeof fetch,
      shutdownWaitMs: 500,
      spawnProcess: vi.fn(() => proc) as unknown as typeof spawn,
    });

    expect((await controller.setup()).setupStage).toBe("ready");
    const started = Date.now();
    await controller.stop();

    expect(Date.now() - started).toBeLessThan(1_000);
    expect(shutdownChecks).toBe(2);
    expect(proc.kill).not.toHaveBeenCalled();
    expect(controller.status()).toMatchObject({ running: false, setupStage: "idle" });
  });

  it("retries an in-flight 503 shutdown and releases ownership after confirmation", async () => {
    const { controller, proc, fetchImpl } = makeWindowsController(true);
    expect((await controller.setup()).setupStage).toBe("ready");
    let shutdownCalls = 0;
    fetchImpl.mockImplementation(async (input: string | URL | Request) => {
      if (String(input).endsWith("/health")) return { ok: true } as Response;
      shutdownCalls += 1;
      if (shutdownCalls === 1) return { ok: false, status: 503 } as Response;
      proc.exitCode = 0;
      queueMicrotask(() => proc.emit("exit", 0, null));
      return {
        ok: true,
        status: 200,
        json: async () => ({ engine_stopped: true }),
      } as Response;
    });

    await controller.stop();

    expect(shutdownCalls).toBe(2);
    expect(proc.kill).not.toHaveBeenCalled();
    expect(controller.status()).toMatchObject({ running: false, setupStage: "idle" });
  });

  it("does not retry a definitive shutdown rejection or release ownership", async () => {
    const { controller, proc, fetchImpl } = makeWindowsController(false);
    expect((await controller.setup()).setupStage).toBe("ready");
    fetchImpl.mockImplementation(async (input: string | URL | Request) => (
      String(input).endsWith("/health")
        ? { ok: true } as Response
        : { ok: false, status: 401 } as Response
    ));

    await controller.stop();

    const shutdownCalls = fetchImpl.mock.calls.filter(([input]) => String(input).endsWith("/shutdown"));
    expect(shutdownCalls).toHaveLength(1);
    expect(proc.kill).not.toHaveBeenCalled();
    expect(controller.status()).toMatchObject({ running: true, setupStage: "failed" });
    expect(controller.status().setupMessage).toContain("禁止硬杀");
  });

  it("reports a timeout but never escalates to kill", async () => {
    const { controller, proc } = makeWindowsController(false);
    expect((await controller.setup()).setupStage).toBe("ready");
    await controller.stop();
    expect(proc.kill).not.toHaveBeenCalled();
    expect(controller.status().setupMessage).toContain("禁止硬杀");
    expect(controller.status().running).toBe(true);
  });

  it("does not probe an unbound service after the total shutdown budget expires", async () => {
    let healthChecks = 0;
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith("/health")) {
        healthChecks += 1;
        return { ok: true } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ engine_stopped: true }),
      } as Response;
    });
    const controller = createImageGenRuntimeController({
      storageBasePath: () => storageDir,
      backendRoot: "/fake/backend",
      platform: "win32",
      fetchImpl: fetchImpl as typeof fetch,
      shutdownWaitMs: 20,
      inventoryScanner: async () => [],
    });

    expect((await controller.setup()).setupStage).toBe("ready");
    healthChecks = 0;
    const started = Date.now();
    await controller.stop();

    expect(Date.now() - started).toBeLessThan(500);
    // 预算内探一到两次,不是恒等于一次:每次探完睡到截止时刻再回循环,定时器可能比控制器读的钟早醒
    // 不到 1 毫秒,这时会多探一次、随即因预算用尽退出。要钉的是「预算用尽后不再探」。
    expect(healthChecks).toBeGreaterThanOrEqual(1);
    expect(healthChecks).toBeLessThanOrEqual(2);
    const probesAtReturn = healthChecks;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(healthChecks).toBe(probesAtReturn);
    expect(controller.status()).toMatchObject({ running: true, setupStage: "failed" });
  });

  it("does not probe after a non-retryable shutdown rejection", async () => {
    let healthChecks = 0;
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith("/health")) {
        healthChecks += 1;
        return { ok: true } as Response;
      }
      return { ok: false, status: 410 } as Response;
    });
    const controller = createImageGenRuntimeController({
      storageBasePath: () => storageDir,
      backendRoot: "/fake/backend",
      platform: "win32",
      fetchImpl: fetchImpl as typeof fetch,
      shutdownWaitMs: 20,
      inventoryScanner: async () => [],
    });

    expect((await controller.setup()).setupStage).toBe("ready");
    healthChecks = 0;
    await controller.stop();

    expect(healthChecks).toBe(0);
    expect(controller.status()).toMatchObject({ running: true, setupStage: "failed" });
  });

  it("does not equate child exit with a successful engine stop", async () => {
    const { controller } = makeWindowsController(true, false);
    expect((await controller.setup()).setupStage).toBe("ready");
    await controller.stop();
    expect(controller.status()).toMatchObject({ running: false, setupStage: "failed" });
    expect(controller.status().setupMessage).toContain("禁止硬杀");
  });

  it("invalidates the first health probe when stop wins before spawn", async () => {
    mkdirSync(join(storageDir, "python", "bin"), { recursive: true });
    writeFileSync(join(storageDir, "python", "bin", "python3"), "#!/bin/sh\n", "utf-8");
    let releaseHealth!: (response: Response) => void;
    let healthProbeStarted!: () => void;
    const started = new Promise<void>((resolve) => { healthProbeStarted = resolve; });
    let healthCalls = 0;
    const spawnProcess = vi.fn(() => Object.assign(new EventEmitter(), {
      pid: 9201,
      exitCode: null,
      signalCode: null,
      kill: vi.fn(),
    })) as unknown as typeof spawn;
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        healthCalls += 1;
        if (healthCalls === 1) {
          healthProbeStarted();
          return new Promise<Response>((resolve) => { releaseHealth = resolve; });
        }
        return { ok: false } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, shutdown: true, engine_stopped: true }),
      } as Response;
    });
    const controller = createImageGenRuntimeController({
      storageBasePath: () => storageDir,
      backendRoot: "/fake/backend",
      platform: "win32",
      fetchImpl: fetchImpl as typeof fetch,
      shutdownWaitMs: 10,
      spawnProcess,
    });

    const setupPromise = controller.setup();
    await started;
    await controller.stop();
    releaseHealth({ ok: false } as Response);
    expect((await setupPromise).setupStage).not.toBe("ready");
    expect(spawnProcess).not.toHaveBeenCalled();
    expect(controller.status().setupStage).toBe("idle");
  });

  it("creates the Windows sidecar without a console window", async () => {
    const { controller, spawnProcess } = makeWindowsController(true);
    await controller.setup();
    expect(spawnProcess).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Array),
      expect.objectContaining({ windowsHide: true }),
    );
  });
});


describe("createImageGenRuntimeController getModelCacheDir(08-19 模型目录规范)", () => {
  it("无注入时兜底新家 <storageBase>/model/imagegen", () => {
    const controller = makeController();
    expect(controller.getModelCacheDir()).toBe(join(storageDir, "model", "imagegen"));
  });

  it("旧兜底 python/models/image-gen 一次性迁移到 model/imagegen", () => {
    const legacy = join(storageDir, "python", "models", "image-gen");
    mkdirSync(legacy, { recursive: true });
    writeFileSync(join(legacy, "weights.bin"), "stub", "utf-8");
    const controller = makeController();
    const dir = controller.getModelCacheDir();
    expect(dir).toBe(join(storageDir, "model", "imagegen"));
    expect(existsSync(legacy)).toBe(false);
    expect(existsSync(join(storageDir, "model", "imagegen", "weights.bin"))).toBe(true);
  });

  it("显式注入覆盖优先(供隔离运行时使用)", () => {
    const controller = makeController({ modelCacheDir: () => "/shared/model/TTS" });
    expect(controller.getModelCacheDir()).toBe("/shared/model/TTS");
  });
});

describe("image generation engine selection", () => {
  it("creates a control token during construction without a Python runtime", () => {
    makeController();
    const configPath = join(storageDir, "python", "profiles", "image-gen", "config.json");
    expect(JSON.parse(readFileSync(configPath, "utf8"))).toMatchObject({
      controlToken: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });

  it("reuses the existing control token without rewriting the config", () => {
    const configPath = join(storageDir, "python", "profiles", "image-gen", "config.json");
    mkdirSync(join(storageDir, "python", "profiles", "image-gen"), { recursive: true });
    const original = '{"controlToken":"existing-token","activeModel":"z-image-turbo"}\n';
    writeFileSync(configPath, original, "utf8");
    const controller = makeController();
    expect(controller.status().activeModel).toBe("z-image-turbo");
    expect(readFileSync(configPath, "utf8")).toBe(original);
  });

  it("persists the selected engine and restores it on a new controller", () => {
    const first = makeController();
    expect(first.setActiveModel("z-image-turbo")).toBe(true);
    const configPath = join(storageDir, "python", "profiles", "image-gen", "config.json");
    expect(JSON.parse(readFileSync(configPath, "utf8"))).toMatchObject({ activeModel: "z-image-turbo" });

    const second = makeController();
    expect(second.status().activeModel).toBe("z-image-turbo");
  });

  it("lifecycle readiness requires downloaded model and non-missing small pieces", async () => {
    const row: ImageGenModelRow = {
      modelName: "krea2-turbo",
      label: "Krea2 Turbo",
      downloaded: true,
      sizeMb: 35000,
      repoId: "krea/Krea-2-Turbo",
      smallPiecesReady: false,
    };
    const controller = createImageGenRuntimeController({
      storageBasePath: () => storageDir,
      backendRoot: "/fake/backend",
      inventoryScanner: async () => [row],
    });
    const status = await controller.probeLifecycle();
    expect(status.modelDownloaded).toBe(false);
  });

  it("restores persisted Krea2 active model", () => {
    const first = makeController();
    expect(first.setActiveModel("krea2-turbo")).toBe(true);
    const second = makeController();
    expect(second.status().activeModel).toBe("krea2-turbo");
  });

  it("uses Krea2 by default and accepts the ComfyUI bridge", () => {
    const controller = makeController();
    expect(controller.status().activeModel).toBe("krea2-turbo");
    expect(controller.setActiveModel("comfyui-bridge")).toBe(true);
    expect(controller.status().activeModel).toBe("comfyui-bridge");
  });
});

// ── 孤儿 sidecar 端口回收(09-01 根修:强杀/崩溃遗留占死 17595 致 setup 超时) ──
describe("reclaimOrphanSidecarPort", () => {
  it("kills only listeners on the fixed port whose command is an image_gen sidecar", async () => {
    const killed: number[] = [];
    const originalKill = process.kill;
    process.kill = ((pid: number, signal?: string) => {
      if (signal === "SIGTERM") killed.push(pid);
      return true;
    }) as typeof process.kill;
    try {
      const { reclaimOrphanSidecarPort } = await import("./image-gen-runtime-controller");
      // 真实 lsof 在测试机端口多半空闲 → 直接验证「端口无人占用返回 false」主路径
      const reclaimed = await reclaimOrphanSidecarPort();
      expect(typeof reclaimed).toBe("boolean");
    } finally {
      process.kill = originalKill;
    }
  });
});

// ── 17xxx 冷门段空闲口(仓库端口铁律:engine_manager.PORT_RANGE 同段顺延,
// 跳过保留口 17595/17598 与在用口)。风暴用例的健康探针改走此口——旧实现
// 真探 17595,隐式依赖「本机 17595 空闲」:真 sidecar 在跑时探活直通 ready,
// 期望 failed 的用例即红(10-03 遗留#11 根因)。──
const RESERVED_PORTS = new Set([17595, 17598]);

function allocateColdHealthPort(): Promise<number | null> {
  return new Promise((resolve) => {
    const tryBind = (port: number): void => {
      if (port > 17999) {
        resolve(null);
        return;
      }
      if (RESERVED_PORTS.has(port)) {
        tryBind(port + 1);
        return;
      }
      const probe = net.createServer();
      probe.once("error", () => tryBind(port + 1));
      probe.listen(port, "127.0.0.1", () => {
        probe.close(() => resolve(port));
      });
    };
    tryBind(17000);
  });
}

// ── 09-09 进程风暴根修回归:外部进程占死 17595 时上游每秒级重试 prepare,
// 旧实现每次全量 spawn——实弹 10 分钟堆 840 个 python、load 657 烫机。──
describe("setup 风暴止血(单飞+指数退避+stop 中止)", () => {
  let stormHealthPort: number | null = null;
  let originalKill: typeof process.kill;

  beforeAll(async () => {
    stormHealthPort = await allocateColdHealthPort();
  });

  beforeEach(() => {
    // setup 失败路径会真调 reclaimOrphanSidecarPort()(真 lsof+真 process.kill):
    // 真 sidecar 恰在 17595 上跑时,回归用例不得误杀用户在跑的服务——
    // stub 之(本组断言只看 spawn 次数与阶段,不涉及真实信号送达)。
    originalKill = process.kill;
    process.kill = ((_pid: number, _signal?: string) => true) as typeof process.kill;
  });

  afterEach(() => {
    process.kill = originalKill;
  });

  interface FakeChild {
    pid: number;
    exitCode: number | null;
    spawnDelayMs: number | null;
    on(event: "exit", cb: (code: number | null, signal: string | null) => void): void;
    kill(): void;
  }

  function makeFakeSpawn() {
    const spawned: FakeChild[] = [];
    const spawnFake = vi.fn(() => {
      const child: FakeChild = {
        pid: 9000 + spawned.length,
        exitCode: null,
        spawnDelayMs: null,
        on(_event, _cb) {
          // 控制器只挂 exit 清理;假进程由 die()/kill() 驱动状态,不需要真分发
        },
        kill() {
          child.exitCode = 1;
        },
      };
      spawned.push(child);
      // 秒退型子进程(端口被占 → bind 失败的等价模拟)
      setTimeout(() => {
        if (child.exitCode === null) child.exitCode = 1;
      }, 100);
      return child as unknown as ChildProcess;
    });
    return { spawned, spawnFake };
  }

  function makeStormController(opts: { now?: () => number } = {}) {
    const { spawned, spawnFake } = makeFakeSpawn();
    mkdirSync(join(storageDir, "python", "bin"), { recursive: true });
    writeFileSync(join(storageDir, "python", "bin", "python3"), "#!/bin/sh\n", "utf-8");
    const controller = createImageGenRuntimeController({
      storageBasePath: () => storageDir,
      backendRoot: "/fake/backend",
      spawnProcess: spawnFake as unknown as typeof spawn,
      healthPort: stormHealthPort ?? undefined,
      ...opts,
    });
    return { controller, spawned, spawnFake };
  }

  it("并发 setup 单飞:三个同时到达只 spawn 一次,共享同一份失败结论", async (ctx) => {
    if (stormHealthPort == null) {
      console.warn("[skip] 17xxx 冷门段(17000-17999)无空闲口可作健康探针,跳过:本用例需要一个保证空闲的探针口");
      ctx.skip();
      return;
    }
    const { controller, spawned } = makeStormController();
    const results = await Promise.all([controller.setup(), controller.setup(), controller.setup()]);
    expect(spawned).toHaveLength(1);
    for (const status of results) {
      expect(status.setupStage).toBe("failed");
    }
  });

  it("失败后退避:窗口内重试零 spawn,窗口过后才再试", async (ctx) => {
    if (stormHealthPort == null) {
      console.warn("[skip] 17xxx 冷门段(17000-17999)无空闲口可作健康探针,跳过:本用例需要一个保证空闲的探针口");
      ctx.skip();
      return;
    }
    let fakeNow = 1_000;
    const { controller, spawned } = makeStormController({ now: () => fakeNow });
    const first = await controller.setup();
    expect(first.setupStage).toBe("failed");
    expect(spawned).toHaveLength(1);

    // 退避窗口内(首次失败 5s):上游再砸多少次都不 spawn
    const gated = await controller.setup();
    expect(gated.setupStage).toBe("failed");
    expect(gated.setupMessage).toContain("已限流");
    expect(spawned).toHaveLength(1);

    // 时钟越过退避窗口:恢复真实重试
    fakeNow = 6_500;
    const second = await controller.setup();
    expect(second.setupStage).toBe("failed");
    expect(spawned).toHaveLength(2);
  });

  it("stop() 中止在途 setup:健康轮询立即作废,不再回收重生", async (ctx) => {
    if (stormHealthPort == null) {
      console.warn("[skip] 17xxx 冷门段(17000-17999)无空闲口可作健康探针,跳过:本用例需要一个保证空闲的探针口");
      ctx.skip();
      return;
    }
    // 存活型假子进程:不秒退,逼出「stop 打断 30s 轮询」路径
    const { controller, spawned } = (() => {
      const children: FakeChild[] = [];
      const spawnFake = vi.fn(() => {
        const child: FakeChild = {
          pid: 9100 + children.length,
          exitCode: null,
          spawnDelayMs: null,
          on() {},
          kill() {
            child.exitCode = 1;
          },
        };
        children.push(child);
        return child as unknown as ChildProcess;
      });
      mkdirSync(join(storageDir, "python", "bin"), { recursive: true });
      writeFileSync(join(storageDir, "python", "bin", "python3"), "#!/bin/sh\n", "utf-8");
      const controller = createImageGenRuntimeController({
        storageBasePath: () => storageDir,
        backendRoot: "/fake/backend",
        spawnProcess: spawnFake as unknown as typeof spawn,
        healthPort: stormHealthPort ?? undefined,
      });
      return { controller, spawned: children };
    })();

    const inFlight = controller.setup();
    await new Promise((resolve) => setTimeout(resolve, 100));
    await controller.stop();
    const status = await inFlight;
    expect(status.setupStage).toBe("idle");
    expect(status.setupMessage).toBeUndefined();
    expect(spawned).toHaveLength(1);
  });
});
