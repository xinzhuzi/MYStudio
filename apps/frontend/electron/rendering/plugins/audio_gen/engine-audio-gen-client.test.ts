import { describe, expect, it, vi } from "vitest";
import {
  ENGINE_AUDIO_NODE_CLASS,
  MODEL_MISSING_MARKER,
  buildEngineAudioGraph,
  classifyEngineFailure,
  probeEngineAudioGen,
  readWavInfo,
  runEngineAudioGen,
  sha256Hex,
  unreachableEngineStatus,
  type EngineAudioGenDeps,
} from "./engine-audio-gen-client";

function wavBuffer(samplingRate = 32000, samples = 3200, channels = 1): Buffer {
  const dataSize = samples * channels * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "latin1");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "latin1");
  buf.write("fmt ", 12, "latin1");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(samplingRate, 24);
  buf.writeUInt32LE(samplingRate * channels * 2, 28);
  buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "latin1");
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

type Reply = { status?: number; body: unknown };

/** 假 sidecar:route 按请求给应答;返回数组=该路径逐次消耗的应答序列(最后一条粘住)。 */
function fakeFetch(route: (method: string, pathname: string, body: unknown) => Reply | Reply[]) {
  const calls: Array<{ method: string; pathname: string; body: unknown; headers: Record<string, string>; signal: AbortSignal | null | undefined }> = [];
  const queues = new Map<string, Reply[]>();
  const doFetch = vi.fn(async (url: string, init: RequestInit) => {
    const { pathname } = new URL(url);
    const method = init.method ?? "GET";
    const text = typeof init.body === "string" ? init.body : "";
    const body = text ? JSON.parse(text) : undefined;
    calls.push({ method, pathname, body, headers: init.headers as Record<string, string>, signal: init.signal });
    const reply = route(method, pathname, body);
    let next: Reply;
    if (Array.isArray(reply)) {
      const queue = queues.get(pathname) ?? [...reply];
      next = queue.length > 1 ? (queue.shift() as Reply) : queue[0];
      queues.set(pathname, queue);
    } else {
      next = reply;
    }
    return { ok: (next.status ?? 200) < 400, status: next.status ?? 200, json: async () => next.body } as unknown as Response;
  });
  return { doFetch, calls };
}

function deps(fetchFn: unknown, ensureSidecar = async () => true): EngineAudioGenDeps {
  return { getControlToken: () => "token-123", ensureSidecar, fetchFn: fetchFn as typeof fetch, sleep: async () => undefined, pollIntervalMs: 0 };
}

const READY_STATUS = {
  available: true,
  engineUrl: "http://192.168.1.5:17000",
  remote: true,
  engineLabel: "192.168.1.5:17000",
  modelReady: true,
  modelDir: "E:/models/TTS/snapshots/main",
  device: "cuda",
  reason: "ready",
  message: "音乐/音效在引擎 192.168.1.5:17000 上生成",
};

describe("engine audio graph and wav parsing", () => {
  it("builds a single output node whose inputs match the node's input surface", () => {
    const graph = buildEngineAudioGraph({ family: "sfx", prompt: "whoosh", seconds: 2, seed: 42, stem: "sfx_1_42" });
    expect(Object.keys(graph)).toEqual(["1"]);
    expect(graph["1"].class_type).toBe(ENGINE_AUDIO_NODE_CLASS);
    expect(graph["1"].inputs).toEqual({
      prompt: "whoosh",
      seconds: 2,
      mode: "sfx",
      seed: 42,
      filename_stem: "sfx_1_42",
      model_dir: "",
    });
    expect(buildEngineAudioGraph({ family: "music", prompt: "piano", seconds: 15, seed: 7, stem: "bgm_1" })["1"].inputs.mode).toBe("music");
  });

  it("reads sampling rate and duration from a 16-bit mono wav and rejects other files", () => {
    expect(readWavInfo(wavBuffer(32000, 3200))).toEqual({ samplingRate: 32000, durationS: 0.1 });
    expect(readWavInfo(wavBuffer(48000, 48000))).toEqual({ samplingRate: 48000, durationS: 1 });
    expect(readWavInfo(wavBuffer(32000, 3200, 2))).toBeNull();
    expect(readWavInfo(Buffer.from("not a wav at all, definitely longer than 44 bytes......"))).toBeNull();
    expect(readWavInfo(Buffer.alloc(10))).toBeNull();
  });

  it("hashes the returned bytes", () => {
    expect(sha256Hex(Buffer.from("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("engine failure classification", () => {
  it("maps the node's missing-model marker to the model-not-downloaded code", () => {
    const outcome = classifyEngineFailure(
      `ComfyUI 执行失败: [['execution_error', {'exception_message': '${MODEL_MISSING_MARKER}: 这台引擎的 models 目录里没有完整的 MusicGen 模型。请到 设置 切换引擎地址'}]]`,
    );
    expect(outcome.code).toBe("model-not-downloaded");
    expect(outcome.message.startsWith("这台引擎的 models 目录里没有完整的 MusicGen 模型")).toBe(true);
    expect(outcome.message.includes(MODEL_MISSING_MARKER)).toBe(false);
  });

  it("keeps unreachable, timeout and generic failures apart", () => {
    expect(classifyEngineFailure("ComfyUI 执行失败: ComfyUI 引擎不可达(http://x)——任务或仍在原引擎执行").code).toBe("engine-unreachable");
    expect(classifyEngineFailure("ComfyUI 执行超时(300 秒),请检查引擎队列后重试").code).toBe("engine-timeout");
    expect(classifyEngineFailure("ComfyUI 执行失败: CUDA out of memory").code).toBe("generation-failed");
    expect(classifyEngineFailure("ComfyUI 执行失败: CUDA out of memory").message).toBe("CUDA out of memory");
  });
});

describe("probeEngineAudioGen", () => {
  it("returns the sidecar's status when the engine is ready", async () => {
    const { doFetch, calls } = fakeFetch(() => ({ body: READY_STATUS }));
    const status = await probeEngineAudioGen(deps(doFetch));
    expect(status).toMatchObject({ available: true, modelReady: true, reason: "ready", engineLabel: "192.168.1.5:17000", remote: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].pathname).toBe("/comfy/audio-gen/status");
    expect(calls[0].headers["X-Manying-Image-Token"]).toBe("token-123");
    // 每个请求都带超时信号:本地服务连上却不应答时不会一直挂着
    expect(calls[0].signal).toBeInstanceOf(AbortSignal);
  });

  it("reports unreachable when the sidecar is not running", async () => {
    const { doFetch, calls } = fakeFetch(() => ({ body: READY_STATUS }));
    const status = await probeEngineAudioGen(deps(doFetch, async () => false));
    expect(status.reason).toBe("engine-unreachable");
    expect(status.available).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("treats non-200 replies and malformed replies as unreachable (fail closed)", async () => {
    const failing = fakeFetch(() => ({ status: 500, body: { error: "boom" } }));
    expect((await probeEngineAudioGen(deps(failing.doFetch))).reason).toBe("engine-unreachable");
    const malformed = fakeFetch(() => ({ body: { available: true } }));
    const status = await probeEngineAudioGen(deps(malformed.doFetch));
    expect(status).toEqual(unreachableEngineStatus("本地服务的引擎状态应答缺少 reason"));
    expect(status.available).toBe(false);
  });
});

describe("runEngineAudioGen", () => {
  const input = { family: "sfx" as const, prompt: "whoosh", seconds: 2, seed: 42, stem: "sfx_1_42", timeoutS: 300 };
  const wav = wavBuffer(32000, 64000);

  it("submits the graph, polls the job and returns the wav", async () => {
    const { doFetch, calls } = fakeFetch((method, pathname) => {
      if (method === "POST") return { body: { jobId: "abc123" } };
      return pathname === "/comfy/jobs/abc123"
        ? [{ body: { status: "running", progress: 40 } }, { body: { status: "complete", result: { audios: [{ b64: wav.toString("base64") }] } } }]
        : { status: 404, body: { error: "任务不存在" } };
    });
    const outcome = await runEngineAudioGen(deps(doFetch), input);
    expect(outcome).toEqual({ status: "accepted", wav, samplingRate: 32000, durationS: 2 });
    expect(calls[0]).toMatchObject({ method: "POST", pathname: "/comfy/execute" });
    expect(calls[0].body).toEqual({ graph: buildEngineAudioGraph(input), timeoutS: 300 });
    expect(calls.slice(1).map((call) => call.pathname)).toEqual(["/comfy/jobs/abc123", "/comfy/jobs/abc123"]);
  });

  it("maps a missing model on the engine to model-not-downloaded", async () => {
    const { doFetch } = fakeFetch((method) =>
      method === "POST"
        ? { body: { jobId: "abc123" } }
        : { body: { status: "error", error: `ComfyUI 执行失败: ${MODEL_MISSING_MARKER}: 这台引擎上没有模型'}]]` } });
    const outcome = await runEngineAudioGen(deps(doFetch), input);
    expect(outcome).toEqual({ status: "blocked", code: "model-not-downloaded", message: "这台引擎上没有模型" });
  });

  it("gives up with engine-timeout when the job never finishes", async () => {
    const { doFetch } = fakeFetch((_method, pathname) =>
      pathname === "/comfy/execute" ? { body: { jobId: "abc123" } } : { body: { status: "running", progress: 10 } });
    const outcome = await runEngineAudioGen({ ...deps(doFetch), sleep: async () => undefined }, { ...input, timeoutS: -60 });
    expect(outcome.status).toBe("blocked");
    expect(outcome).toMatchObject({ code: "engine-timeout" });
  });

  it("reports a lost job when the sidecar forgot it", async () => {
    const { doFetch } = fakeFetch((_method, pathname) =>
      pathname === "/comfy/execute" ? { body: { jobId: "abc123" } } : { status: 404, body: { error: "任务不存在或已过期" } });
    const outcome = await runEngineAudioGen(deps(doFetch), input);
    expect(outcome).toMatchObject({ status: "blocked", code: "job-lost" });
  });

  it("surfaces a rejected submission and a missing job id", async () => {
    const rejected = fakeFetch(() => ({ status: 400, body: { error: "工作流校验失败: 缺节点" } }));
    expect(await runEngineAudioGen(deps(rejected.doFetch), input)).toEqual({
      status: "blocked", code: "engine-unavailable", message: "工作流校验失败: 缺节点",
    });
    const noId = fakeFetch(() => ({ body: {} }));
    expect(await runEngineAudioGen(deps(noId.doFetch), input)).toMatchObject({ status: "blocked", code: "engine-unavailable" });
  });

  it("does not call the sidecar when it is not running", async () => {
    const { doFetch, calls } = fakeFetch(() => ({ body: {} }));
    const outcome = await runEngineAudioGen(deps(doFetch, async () => false), input);
    expect(outcome).toMatchObject({ status: "blocked", code: "sidecar-unavailable" });
    expect(calls).toHaveLength(0);
  });
});

describe("sidecar that hangs or fails to start", () => {
  const input = { family: "sfx" as const, prompt: "whoosh", seconds: 2, seed: 42, stem: "sfx_1_42", timeoutS: 300 };

  /** 连上却不应答的本地服务:只认请求的超时信号,到点才拒绝(与真 fetch 超时时的拒绝同形)。 */
  function hangingFetch(onHang: () => void = () => undefined) {
    return vi.fn((_url: string, init: RequestInit) => {
      const signal = init.signal as AbortSignal | undefined;
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener("abort", () => {
          onHang();
          reject(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }));
        });
      });
    });
  }

  it("gives up when the sidecar accepts the connection but never answers", async () => {
    const outcome = await runEngineAudioGen({ ...deps(hangingFetch()), requestTimeoutMs: 20 }, input);
    expect(outcome).toMatchObject({ status: "blocked", code: "sidecar-unavailable" });
    expect(outcome.status === "blocked" && outcome.message.includes("没有应答")).toBe(true);
  });

  it("stops polling at once when the sidecar stops answering mid-job", async () => {
    let polls = 0;
    const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body } as unknown as Response);
    const doFetch = vi.fn((url: string, init: RequestInit) => {
      if (new URL(url).pathname === "/comfy/execute") return json({ jobId: "abc123" });
      polls += 1;
      return polls === 1 ? json({ status: "running", progress: 10 }) : hangingFetch()(url, init);
    });

    const outcome = await runEngineAudioGen({ ...deps(doFetch), requestTimeoutMs: 20 }, input);

    expect(outcome).toMatchObject({ status: "blocked", code: "sidecar-unavailable" });
    expect(polls).toBe(2);
  });

  it("treats a sidecar that fails to start as unavailable instead of throwing", async () => {
    const { doFetch, calls } = fakeFetch(() => ({ body: READY_STATUS }));
    const crashing = async () => {
      throw new Error("prepareLifecycle rejected");
    };

    const status = await probeEngineAudioGen(deps(doFetch, crashing));
    expect(status).toMatchObject({ available: false, reason: "engine-unreachable" });
    expect(await runEngineAudioGen(deps(doFetch, crashing), input)).toMatchObject({ status: "blocked", code: "sidecar-unavailable" });
    expect(calls).toHaveLength(0);
  });
});
