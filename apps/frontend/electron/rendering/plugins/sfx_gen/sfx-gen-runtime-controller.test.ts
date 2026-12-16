import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createSfxGenRuntimeController } from "./sfx-gen-runtime-controller";

describe("sfx runtime model cache contract", () => {
  it("passes the dedicated SFX cache env to the worker", async () => {
    const storageBasePath = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-sfx-controller-"));
    const pythonExecutable = path.join(storageBasePath, "python", "bin", "python3");
    fs.mkdirSync(path.dirname(pythonExecutable), { recursive: true });
    fs.writeFileSync(pythonExecutable, "managed-python", "utf8");
    const modelCacheDir = path.join(storageBasePath, "model", "sfx");
    const execFileFn = vi.fn(async (_file: string, _args: string[], options: { env?: NodeJS.ProcessEnv }) => {
      expect(options.env?.MYSTUDIO_SFX_MODEL_DIR).toBe(modelCacheDir);
      expect(options.env?.MYSTUDIO_AUDIO_MODEL_DIR).toBeUndefined();
      return { stdout: JSON.stringify({ status: "blocked", code: "model-not-downloaded", message: "missing" }) };
    });
    const controller = createSfxGenRuntimeController({
      storageBasePath,
      backendRoot: "/fake/backend",
      modelCacheDir: () => modelCacheDir,
      execFileFn,
    });

    const result = await controller.generateSfx({ prompt: "whoosh", outputDir: path.join(storageBasePath, "exports") });

    expect(result).toMatchObject({ status: "blocked", code: "model-not-downloaded" });
    expect(execFileFn).toHaveBeenCalledTimes(1);
  });
});

// ── 1216 音乐/音效生成改走引擎:引擎有节点就投引擎,没有就回退本机进程 ──

const WAV = (() => {
  const dataSize = 6400;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "latin1");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "latin1");
  buf.write("fmt ", 12, "latin1");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(32000, 24);
  buf.writeUInt32LE(64000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "latin1");
  buf.writeUInt32LE(dataSize, 40);
  return buf;
})();

function engineStatus(overrides: Record<string, unknown> = {}) {
  return {
    available: true,
    engineUrl: "http://192.168.1.5:17000",
    remote: true,
    engineLabel: "192.168.1.5:17000",
    modelReady: true,
    modelDir: "E:/models/TTS/snapshots/main",
    device: "cuda",
    reason: "ready",
    message: "音乐/音效在引擎 192.168.1.5:17000 上生成",
    ...overrides,
  };
}

/** 假 sidecar:状态应答 + 固定的 job 应答;记录收到的执行图。 */
function fakeEngine(status: Record<string, unknown>, job: Record<string, unknown>) {
  const submitted: Array<Record<string, unknown>> = [];
  const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
    const { pathname } = new URL(url);
    if (pathname === "/comfy/audio-gen/status") return { ok: true, status: 200, json: async () => status } as unknown as Response;
    if (pathname === "/comfy/execute") {
      submitted.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return { ok: true, status: 200, json: async () => ({ jobId: "j1" }) } as unknown as Response;
    }
    if (pathname === "/comfy/jobs/j1") {
      const httpStatus = typeof job.httpStatus === "number" ? job.httpStatus : 200;
      return { ok: httpStatus < 400, status: httpStatus, json: async () => job } as unknown as Response;
    }
    return { ok: false, status: 404, json: async () => ({}) } as unknown as Response;
  });
  return { fetchFn, submitted, deps: { getControlToken: () => "t", ensureSidecar: async () => true, fetchFn: fetchFn as typeof fetch, sleep: async () => undefined, pollIntervalMs: 0 } };
}

function makeController(engine?: ReturnType<typeof fakeEngine>["deps"], inventoryFails = false, engineTargetTtlMs?: number) {
  const storageBasePath = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-sfx-engine-"));
  if (!inventoryFails) {
    const pythonExecutable = path.join(storageBasePath, "python", "bin", "python3");
    fs.mkdirSync(path.dirname(pythonExecutable), { recursive: true });
    fs.writeFileSync(pythonExecutable, "managed-python", "utf8");
  }
  const catalog = {
    models: [
      { modelName: "sfx-musicgen-small", label: "音效生成(MusicGen 引擎)", downloaded: false, sizeMb: null, repoId: "facebook/musicgen-small", enabled: true, engine: "transformers-musicgen" },
      { modelName: "audiogen-medium", label: "AudioGen Medium(候选)", downloaded: false, sizeMb: null, repoId: "facebook/audiogen-medium", enabled: false },
    ],
  };
  const execFileFn = vi.fn(async (_file: string, args: string[]) => {
    if (args.includes("sfx_gen.model_inventory")) {
      if (inventoryFails) throw new Error("spawn python ENOENT");
      return { stdout: JSON.stringify(catalog) };
    }
    return { stdout: JSON.stringify({ status: "blocked", code: "model-not-downloaded", message: "local missing" }) };
  });
  const spawnProcess = vi.fn(() => {
    throw new Error("engine mode must not spawn a downloader");
  });
  const controller = createSfxGenRuntimeController({
    storageBasePath,
    backendRoot: "/fake/backend",
    modelCacheDir: () => path.join(storageBasePath, "comfyui", "models", "sfx"),
    execFileFn,
    spawnProcess,
    ...(engine ? { engine, engineTargetTtlMs } : {}),
  });
  return { controller, execFileFn, spawnProcess, storageBasePath };
}

/** 问过几次就绪状态(保鲜期内不该多问)。 */
function statusProbes(engine: ReturnType<typeof fakeEngine>): number {
  return engine.fetchFn.mock.calls.filter((call) => String(call[0]).endsWith("/comfy/audio-gen/status")).length;
}

describe("sfx runtime on the ComfyUI engine", () => {
  it("generates on the engine and writes the returned wav into the exports dir", async () => {
    const engine = fakeEngine(engineStatus(), { status: "complete", result: { audios: [{ nodeId: "1", filename: "sfx_1.wav", subfolder: "my-audio", type: "output", b64: WAV.toString("base64") }] } });
    const { controller, execFileFn, storageBasePath } = makeController(engine.deps);
    const outputDir = path.join(storageBasePath, "exports");

    const result = await controller.generateSfx({ prompt: "whoosh", seed: 42, seconds: 2, outputDir });

    expect(result).toMatchObject({ status: "accepted", seed: 42, samplingRate: 32000, durationS: 0.1 });
    expect(path.basename(result.outputPath ?? "")).toMatch(/^sfx-\d+-42\.wav$/);
    expect(fs.readFileSync(result.outputPath as string).equals(WAV)).toBe(true);
    expect(fs.readdirSync(outputDir)).toHaveLength(1);
    // 只读了本机目录(标签/启用位),没有起本机生成进程
    expect(execFileFn.mock.calls.map((call) => call[1].join(" ")).filter((args) => args.includes("worker"))).toHaveLength(0);
    // 投给引擎的图:音效模式、钳制后的时长与种子、唯一的文件名主干
    const graph = engine.submitted[0].graph as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
    expect(graph["1"].class_type).toBe("MyMusicGen");
    expect(graph["1"].inputs).toMatchObject({ prompt: "whoosh", mode: "sfx", seconds: 2, seed: 42 });
    expect(String(graph["1"].inputs.filename_stem)).toMatch(/^sfx_\d+_42$/);
    expect(engine.submitted[0].timeoutS).toBe(300);
  });

  it("publishes the engine as the target and the engine's model state in the status", async () => {
    const engine = fakeEngine(engineStatus(), { status: "complete", result: { audios: [] } });
    const { controller } = makeController(engine.deps);
    const status = await controller.setup();
    expect(status.setupStage).toBe("ready");
    expect(status.setupMessage).toBe("音乐/音效在引擎 192.168.1.5:17000 上生成");
    expect(status.target).toBe("engine");
    expect(status.engine?.engineLabel).toBe("192.168.1.5:17000");
    expect(status.models[0]).toMatchObject({ modelName: "sfx-musicgen-small", downloaded: true, cacheDir: "E:/models/TTS/snapshots/main" });
    expect(status.models[1]).toMatchObject({ modelName: "audiogen-medium", enabled: false });
  });

  it("reports model-not-downloaded with the node's words when the engine lacks the model", async () => {
    const engine = fakeEngine(
      engineStatus({ modelReady: false, modelDir: null, reason: "model-missing", message: "引擎 192.168.1.5:17000 上没有音乐/音效模型(MusicGen)。" }),
      { status: "error", error: "ComfyUI 执行失败: [('execution_error', {'exception_message': 'MY-MUSICGEN-MODEL-MISSING: 这台引擎的…里没有完整的 MusicGen 模型。请到 设置 切换引擎地址', 'exception_type': 'RuntimeError'})]" },
    );
    const { controller, storageBasePath } = makeController(engine.deps);
    const outputDir = path.join(storageBasePath, "exports");

    const result = await controller.generateSfx({ prompt: "whoosh", outputDir });

    expect(result).toMatchObject({ status: "blocked", code: "model-not-downloaded" });
    expect(result.message).toBe("这台引擎的…里没有完整的 MusicGen 模型。请到 设置 切换引擎地址");
    expect(fs.existsSync(outputDir)).toBe(false);
    expect((await controller.status()).models[0].downloaded).toBe(false);
  });

  it.each([
    ["no node", engineStatus({ available: false, modelReady: false, modelDir: null, reason: "node-missing", message: "引擎还没有音乐/音效生成节点" })],
    ["engine unreachable", engineStatus({ available: false, modelReady: false, modelDir: null, engineUrl: "", engineLabel: "", remote: false, reason: "engine-unreachable", message: "ComfyUI 引擎不可达" })],
  ])("falls back to the local worker when the engine has %s", async (_label, status) => {
    const engine = fakeEngine(status, { status: "complete", result: { audios: [] } });
    const { controller, execFileFn } = makeController(engine.deps);

    const result = await controller.generateSfx({ prompt: "whoosh", outputDir: "/tmp/unused-exports" });

    expect(result).toMatchObject({ status: "blocked", code: "model-not-downloaded", message: "local missing" });
    expect(execFileFn.mock.calls.map((call) => call[1].join(" ")).some((args) => args.includes("sfx_gen.worker --generate"))).toBe(true);
    expect(engine.submitted).toHaveLength(0);
    expect((await controller.status()).target).toBe("local");
  });

  it("refuses to download in engine mode", async () => {
    const engine = fakeEngine(engineStatus(), { status: "complete", result: { audios: [] } });
    const { controller, spawnProcess } = makeController(engine.deps);
    await controller.scanModelInventory();

    const reply = await controller.downloadModel();

    expect(reply.accepted).toBe(false);
    expect(reply.message).toContain("本机不下载");
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it("refuses to download in engine mode even before any scan (probes first)", async () => {
    const engine = fakeEngine(engineStatus(), { status: "complete", result: { audios: [] } });
    const { controller, spawnProcess } = makeController(engine.deps);

    const reply = await controller.downloadModel();

    expect(reply.accepted).toBe(false);
    expect(spawnProcess).not.toHaveBeenCalled();
    expect((await controller.status()).target).toBe("engine");
  });

  it("re-probes after a transport failure so the next call follows the engine's real state", async () => {
    const status = engineStatus();
    const engine = fakeEngine(status, { httpStatus: 404, error: "任务不存在或已过期" });
    const { controller, storageBasePath, execFileFn } = makeController(engine.deps);

    const first = await controller.generateSfx({ prompt: "whoosh", outputDir: path.join(storageBasePath, "exports") });
    expect(first).toMatchObject({ status: "blocked", code: "job-lost" });

    // 引擎这期间掉了:重探之后状态如实变成回退本机,下一次生成走本机进程
    Object.assign(status, { available: false, modelReady: false, modelDir: null, reason: "engine-unreachable", message: "ComfyUI 引擎不可达" });
    await vi.waitFor(() => expect(controller.status().target).toBe("local"));
    const second = await controller.generateSfx({ prompt: "whoosh", outputDir: "/tmp/unused-exports" });
    expect(second).toMatchObject({ status: "blocked", message: "local missing" });
    expect(execFileFn.mock.calls.map((call) => call[1].join(" ")).some((args) => args.includes("sfx_gen.worker --generate"))).toBe(true);
  });

  it("keeps a usable catalog row when the local inventory cannot run (no shared python)", async () => {
    const engine = fakeEngine(engineStatus(), { status: "complete", result: { audios: [] } });
    const { controller } = makeController(engine.deps, true);

    const models = await controller.scanModelInventory();

    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({ modelName: "sfx-musicgen-small", downloaded: true, cacheDir: "E:/models/TTS/snapshots/main" });
  });

  it("follows an engine address switch without restarting the app (re-probes once the cached target is stale)", async () => {
    const status = engineStatus({ available: false, modelReady: false, modelDir: null, reason: "node-missing", message: "引擎还没有音乐/音效生成节点" });
    const engine = fakeEngine(status, { status: "complete", result: { audios: [{ b64: WAV.toString("base64") }] } });
    const { controller, storageBasePath } = makeController(engine.deps, false, 10);
    const outputDir = path.join(storageBasePath, "exports");

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      // 当前引擎没有节点:走本机进程
      expect(await controller.generateSfx({ prompt: "whoosh", outputDir })).toMatchObject({ status: "blocked", message: "local missing" });

      // 用户把引擎地址切到有节点的引擎;保鲜期内仍按上一次的结果走本机,不多问
      Object.assign(status, engineStatus());
      expect(await controller.generateSfx({ prompt: "whoosh", outputDir })).toMatchObject({ status: "blocked", message: "local missing" });
      expect(statusProbes(engine)).toBe(1);

      // 过了保鲜期:同一次会话里就跟到新引擎
      vi.setSystemTime(Date.now() + 11);
      expect((await controller.generateSfx({ prompt: "whoosh", outputDir })).status).toBe("accepted");
      expect(engine.submitted).toHaveLength(1);
      expect(statusProbes(engine)).toBe(2);
      expect((await controller.status()).engine?.engineLabel).toBe("192.168.1.5:17000");
    } finally {
      vi.useRealTimers();
    }
  });
});
