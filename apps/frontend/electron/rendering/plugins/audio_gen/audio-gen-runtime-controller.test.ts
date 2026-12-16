import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createAudioGenRuntimeController } from "./audio-gen-runtime-controller";

/** 48 kHz、0.2 秒的 16-bit 单声道 WAV(头与数据长度自洽)。 */
const WAV = (() => {
  const samples = 9600;
  const dataSize = samples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "latin1");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "latin1");
  buf.write("fmt ", 12, "latin1");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(48000, 24);
  buf.writeUInt32LE(96000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "latin1");
  buf.writeUInt32LE(dataSize, 40);
  return buf;
})();

const ENGINE_READY = {
  available: true,
  engineUrl: "http://127.0.0.1:17000",
  remote: false,
  engineLabel: "本机引擎",
  modelReady: true,
  modelDir: "/models/audio/snapshots/main",
  device: "cuda",
  reason: "ready",
  message: "音乐/音效在引擎 本机引擎 上生成",
};

function fakeEngine(status: Record<string, unknown>, job: Record<string, unknown>) {
  const submitted: Array<Record<string, unknown>> = [];
  const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
    const { pathname } = new URL(url);
    if (pathname === "/comfy/audio-gen/status") return { ok: true, status: 200, json: async () => status } as unknown as Response;
    if (pathname === "/comfy/execute") {
      submitted.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return { ok: true, status: 200, json: async () => ({ jobId: "j1" }) } as unknown as Response;
    }
    if (pathname === "/comfy/jobs/j1") return { ok: true, status: 200, json: async () => job } as unknown as Response;
    return { ok: false, status: 404, json: async () => ({}) } as unknown as Response;
  });
  return { submitted, fetchFn, deps: { getControlToken: () => "t", ensureSidecar: async () => true, fetchFn: fetchFn as typeof fetch, sleep: async () => undefined, pollIntervalMs: 0 } };
}

function makeController(engine?: ReturnType<typeof fakeEngine>["deps"], engineTargetTtlMs?: number) {
  const storageBasePath = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-music-engine-"));
  const pythonExecutable = path.join(storageBasePath, "python", "bin", "python3");
  fs.mkdirSync(path.dirname(pythonExecutable), { recursive: true });
  fs.writeFileSync(pythonExecutable, "managed-python", "utf8");
  const execFileFn = vi.fn(async (_file: string, args: string[]) => {
    if (args.includes("audio_gen.model_inventory")) {
      return { stdout: JSON.stringify({ models: [{ modelName: "musicgen-small", label: "MusicGen Small", downloaded: false, sizeMb: null, repoId: "facebook/musicgen-small" }] }) };
    }
    return { stdout: JSON.stringify({ status: "blocked", code: "model-not-downloaded", message: "local missing" }) };
  });
  const controller = createAudioGenRuntimeController({
    storageBasePath,
    backendRoot: "/fake/backend",
    modelCacheDir: () => path.join(storageBasePath, "comfyui", "models", "audio"),
    execFileFn,
    ...(engine ? { engine, engineTargetTtlMs } : {}),
  });
  return { controller, execFileFn, storageBasePath };
}

describe("music runtime on the ComfyUI engine (1216)", () => {
  it("generates in music mode with a clamped duration and a fresh seed", async () => {
    const engine = fakeEngine(ENGINE_READY, { status: "complete", result: { audios: [{ b64: WAV.toString("base64") }] } });
    const { controller, execFileFn, storageBasePath } = makeController(engine.deps);
    const outputDir = path.join(storageBasePath, "exports");

    const result = await controller.generateMusic({ prompt: "calm piano", seconds: 0.2, outputDir });

    expect(result).toMatchObject({ status: "accepted", samplingRate: 48000, durationS: 0.2 });
    expect(path.basename(result.outputPath ?? "")).toMatch(/^bgm-\d+\.wav$/);
    expect(fs.readFileSync(result.outputPath as string).equals(WAV)).toBe(true);
    expect(execFileFn.mock.calls.map((call) => call[1].join(" ")).some((args) => args.includes("audio_gen.worker --generate"))).toBe(false);
    const inputs = (engine.submitted[0].graph as Record<string, { inputs: Record<string, unknown> }>)["1"].inputs;
    expect(inputs).toMatchObject({ prompt: "calm piano", mode: "music", seconds: 5 });
    expect(typeof inputs.seed).toBe("number");
    expect(engine.submitted[0].timeoutS).toBe(600);
    expect((await controller.status()).target).toBe("engine");
  });

  it("refuses to download in engine mode", async () => {
    const engine = fakeEngine(ENGINE_READY, { status: "complete", result: { audios: [] } });
    const { controller } = makeController(engine.deps);
    await controller.scanModelInventory();

    const reply = await controller.downloadModel();

    expect(reply.accepted).toBe(false);
    expect(reply.message).toContain("本机不下载");
  });

  it("falls back to the local worker when the engine has no node", async () => {
    const engine = fakeEngine({ ...ENGINE_READY, available: false, modelReady: false, modelDir: null, reason: "node-missing", message: "引擎还没有节点" }, { status: "complete", result: { audios: [] } });
    const { controller, execFileFn, storageBasePath } = makeController(engine.deps);

    const result = await controller.generateMusic({ prompt: "calm piano", outputDir: path.join(storageBasePath, "exports") });

    expect(result).toMatchObject({ status: "blocked", code: "model-not-downloaded", message: "local missing" });
    expect(execFileFn.mock.calls.map((call) => call[1].join(" ")).some((args) => args.includes("audio_gen.worker --generate"))).toBe(true);
    expect(engine.submitted).toHaveLength(0);
  });

  it("follows an engine address switch without restarting the app (re-probes once the cached target is stale)", async () => {
    const status: Record<string, unknown> = { ...ENGINE_READY, available: false, modelReady: false, modelDir: null, reason: "node-missing", message: "引擎还没有节点" };
    const engine = fakeEngine(status, { status: "complete", result: { audios: [{ b64: WAV.toString("base64") }] } });
    const { controller, storageBasePath } = makeController(engine.deps, 10);
    const outputDir = path.join(storageBasePath, "exports");
    const probes = () => engine.fetchFn.mock.calls.filter((call) => String(call[0]).endsWith("/comfy/audio-gen/status")).length;

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      expect(await controller.generateMusic({ prompt: "calm piano", outputDir })).toMatchObject({ status: "blocked", message: "local missing" });

      // 保鲜期内仍按上一次的结果走本机,不多问
      Object.assign(status, ENGINE_READY);
      expect(await controller.generateMusic({ prompt: "calm piano", outputDir })).toMatchObject({ status: "blocked", message: "local missing" });
      expect(probes()).toBe(1);

      // 过了保鲜期:同一次会话里就跟到新引擎
      vi.setSystemTime(Date.now() + 11);
      expect((await controller.generateMusic({ prompt: "calm piano", outputDir })).status).toBe("accepted");
      expect(engine.submitted).toHaveLength(1);
      expect(probes()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
