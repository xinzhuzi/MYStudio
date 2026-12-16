// 音乐/音效在 ComfyUI 引擎上生成(1216 音乐/音效生成改走引擎):音乐与音效两族共用。
//
// 为什么:应用原来在本机起 Python 进程跑 MusicGen,模型必须落在本机。改成引擎节点后,
// 经 sidecar 的通用执行口 POST /comfy/execute 提交一张单节点图(MyMusicGen),轮询
// job,把 WAV 取回来落应用导出目录——Mac 上不需要任何模型。引擎地址由 sidecar 按
// 它的既有口径解析(设置页引擎地址最高),所以「状态里说的引擎」与「投单的引擎」同一台。
//
// 就绪状态走 GET /comfy/audio-gen/status(四态:就绪/模型缺/引擎没有节点/引擎不可达);
// 「引擎没有节点」或「引擎不可达」时调用方回退本机进程,这里不替调用方做这个决定。

import crypto from "node:crypto";
import { LOCAL_IMAGE_BASE_URL } from "@rendering/plugins/image_gen/image-gen-runtime-controller";

export type EngineAudioFamily = "music" | "sfx";

export type EngineAudioReason =
  | "ready"
  | "model-missing"
  | "node-missing"
  | "engine-unreachable"
  | "node-status-unavailable";

/** 与后端 comfyui/audio_gen_status.py 的应答同形;字段缺失一律按不可用算(fail-closed)。 */
export interface EngineAudioStatus {
  available: boolean;
  engineUrl: string;
  remote: boolean;
  engineLabel: string;
  modelReady: boolean;
  modelDir: string | null;
  device: string | null;
  reason: EngineAudioReason;
  message: string;
  detail?: string;
}

export interface EngineAudioGenDeps {
  /** sidecar 控制令牌(imageGenRuntimeController.getControlToken)。 */
  getControlToken: () => string;
  /** 确认 sidecar 在跑(imageGenRuntimeController.prepareLifecycle 之后是否就绪)。 */
  ensureSidecar: () => Promise<boolean>;
  /** 测试/实弹用:sidecar 根地址;缺省=装机固定口 127.0.0.1:17595。 */
  sidecarBaseUrl?: string;
  fetchFn?: typeof fetch;
  pollIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** 单个本地服务请求的上限(毫秒);缺省 REQUEST_TIMEOUT_MS。 */
  requestTimeoutMs?: number;
}

export interface EngineAudioGenerateInput {
  family: EngineAudioFamily;
  prompt: string;
  seconds: number;
  seed: number;
  /** 输出文件名主干(引擎输出目录 my-audio/ 下);每次请求唯一,免得引擎按输入未变复用缓存。 */
  stem: string;
  /** 排队+执行的总时限(秒),与 sidecar 执行口同一口径。 */
  timeoutS: number;
}

export type EngineAudioGenerateOutcome =
  | { status: "accepted"; wav: Buffer; samplingRate: number; durationS: number }
  | { status: "blocked"; code: string; message: string };

export const ENGINE_AUDIO_NODE_CLASS = "MyMusicGen";
/** 节点报「模型缺失」时放在错误串开头的固定标记(与 my_music_gen.py 同文)。 */
export const MODEL_MISSING_MARKER = "MY-MUSICGEN-MODEL-MISSING";
/** 通道性失败的 code:引擎或本地服务没应答。调用方据此立刻重探一次,让状态回到真实现状。 */
export const ENGINE_TRANSPORT_FAILURE_CODES: ReadonlySet<string> = new Set([
  "engine-unreachable",
  "engine-unavailable",
  "sidecar-unavailable",
  "job-lost",
]);

const ENGINE_REASONS: readonly EngineAudioReason[] = [
  "ready", "model-missing", "node-missing", "engine-unreachable", "node-status-unavailable",
];

/** 本机模型清点读不到目录时(引擎模式下不需要本机 torch),用这份最小目录顶上。 */
export const ENGINE_AUDIO_FALLBACK_MODEL: Record<EngineAudioFamily, { modelName: string; label: string; repoId: string }> = {
  music: { modelName: "musicgen-small", label: "MusicGen Small", repoId: "facebook/musicgen-small" },
  sfx: { modelName: "sfx-musicgen-small", label: "音效生成(MusicGen 引擎)", repoId: "facebook/musicgen-small" },
};

export function unreachableEngineStatus(message: string): EngineAudioStatus {
  return {
    available: false,
    engineUrl: "",
    remote: false,
    engineLabel: "",
    modelReady: false,
    modelDir: null,
    device: null,
    reason: "engine-unreachable",
    message,
  };
}

/** 纯函数:提交给 /comfy/execute 的图——单个终输出节点,输入与节点 INPUT_TYPES 对齐。 */
export function buildEngineAudioGraph(input: {
  family: EngineAudioFamily;
  prompt: string;
  seconds: number;
  seed: number;
  stem: string;
}): Record<string, { class_type: string; inputs: Record<string, unknown> }> {
  return {
    "1": {
      class_type: ENGINE_AUDIO_NODE_CLASS,
      inputs: {
        prompt: input.prompt,
        seconds: input.seconds,
        mode: input.family,
        seed: input.seed,
        filename_stem: input.stem,
        model_dir: "",
      },
    },
  };
}

/** 纯函数:16-bit PCM WAV 头里读采样率与时长;不是 WAV 返回 null。 */
export function readWavInfo(wav: Buffer): { samplingRate: number; durationS: number } | null {
  if (wav.length < 44 || wav.toString("latin1", 0, 4) !== "RIFF" || wav.toString("latin1", 8, 12) !== "WAVE") return null;
  if (wav.toString("latin1", 12, 16) !== "fmt ") return null;
  const channels = wav.readUInt16LE(22);
  const samplingRate = wav.readUInt32LE(24);
  const byteRate = wav.readUInt32LE(28);
  const dataOffset = wav.readUInt32LE(16) + 20;
  if (dataOffset + 8 > wav.length || wav.toString("latin1", dataOffset, dataOffset + 4) !== "data") return null;
  const dataSize = wav.readUInt32LE(dataOffset + 4);
  if (samplingRate <= 0 || byteRate <= 0 || channels !== 1) return null;
  return { samplingRate, durationS: Math.round((dataSize / byteRate) * 1000) / 1000 };
}

export function sha256Hex(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/** 纯函数:执行口的错误串 → (code, 给人看的话)。 */
export function classifyEngineFailure(rawMessage: string): { code: string; message: string } {
  const text = rawMessage.replace(/^ComfyUI 执行失败:\s*/, "");
  if (text.includes(MODEL_MISSING_MARKER)) {
    // 节点的原话夹在引擎回的错误结构里(Python repr 或 JSON):标记后面到下一个引号之间是它
    const rest = text.slice(text.indexOf(MODEL_MISSING_MARKER) + MODEL_MISSING_MARKER.length);
    const endQuote = rest.search(/['"]/);
    const message = (endQuote === -1 ? rest : rest.slice(0, endQuote)).replace(/^[:：\s]+/, "").trim();
    return { code: "model-not-downloaded", message };
  }
  if (text.includes("不可达")) return { code: "engine-unreachable", message: text };
  if (text.includes("超时")) return { code: "engine-timeout", message: text };
  return { code: "generation-failed", message: text };
}

function authHeaders(token: string): Record<string, string> {
  return { "Content-Type": "application/json", "X-Manying-Image-Token": token };
}

function errorText(json: unknown, fallback: string): string {
  const candidate = (json as { error?: unknown } | null | undefined)?.error;
  return typeof candidate === "string" && candidate.trim() ? candidate : fallback;
}

/**
 * 单个本地服务请求的上限。轮询时限只在两次请求之间查,不设这个的话本地服务连上却不应答时
 * 生成会一直挂着(界面一直「生成中」)。取值要盖住 sidecar 问引擎的等待——就绪状态那一条,
 * 引擎不应答时 sidecar 最多先等 10 秒再回。
 */
export const REQUEST_TIMEOUT_MS = 30_000;

interface JsonReply {
  ok: boolean;
  status: number;
  json: unknown;
  /** 请求等到上限还没应答(本地服务挂住),与「连不上」区分开。 */
  timedOut: boolean;
}

function requestInit(deps: EngineAudioGenDeps, init: RequestInit): RequestInit {
  return { ...init, signal: AbortSignal.timeout(deps.requestTimeoutMs ?? REQUEST_TIMEOUT_MS) };
}

function failedReply(error: unknown): JsonReply {
  const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
  return {
    ok: false,
    status: 0,
    json: { error: error instanceof Error ? error.message : String(error) },
    timedOut,
  };
}

/** 拉起/确认本地服务;它自己抛错也按「不可用」算(这里的约定是永不抛)。 */
async function sidecarReady(deps: EngineAudioGenDeps): Promise<boolean> {
  try {
    return (await deps.ensureSidecar()) === true;
  } catch {
    return false;
  }
}

async function getJson(deps: EngineAudioGenDeps, pathname: string): Promise<JsonReply> {
  const doFetch = deps.fetchFn ?? fetch;
  const root = (deps.sidecarBaseUrl ?? LOCAL_IMAGE_BASE_URL).replace(/\/+$/, "");
  try {
    const response = await doFetch(`${root}${pathname}`, requestInit(deps, {
      method: "GET",
      headers: authHeaders(deps.getControlToken()),
    }));
    const json: unknown = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, json, timedOut: false };
  } catch (error) {
    return failedReply(error);
  }
}

async function postJson(deps: EngineAudioGenDeps, pathname: string, body: unknown): Promise<JsonReply> {
  const doFetch = deps.fetchFn ?? fetch;
  const root = (deps.sidecarBaseUrl ?? LOCAL_IMAGE_BASE_URL).replace(/\/+$/, "");
  try {
    const response = await doFetch(`${root}${pathname}`, requestInit(deps, {
      method: "POST",
      headers: authHeaders(deps.getControlToken()),
      body: JSON.stringify(body),
    }));
    const json: unknown = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, json, timedOut: false };
  } catch (error) {
    return failedReply(error);
  }
}

function normalizeStatus(json: unknown): EngineAudioStatus {
  const raw = json as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object") return unreachableEngineStatus("本地服务的引擎状态应答读不懂");
  const reason = ENGINE_REASONS.includes(raw.reason as EngineAudioReason) ? (raw.reason as EngineAudioReason) : null;
  if (reason === null) return unreachableEngineStatus("本地服务的引擎状态应答缺少 reason");
  const str = (value: unknown): string => (typeof value === "string" ? value : "");
  return {
    available: raw.available === true,
    engineUrl: str(raw.engineUrl),
    remote: raw.remote === true,
    engineLabel: str(raw.engineLabel),
    modelReady: raw.modelReady === true,
    modelDir: typeof raw.modelDir === "string" ? raw.modelDir : null,
    device: typeof raw.device === "string" ? raw.device : null,
    reason,
    message: str(raw.message),
  };
}

/** 问 sidecar:当前引擎能不能跑音乐/音效、模型在不在。永不抛。 */
export async function probeEngineAudioGen(deps: EngineAudioGenDeps): Promise<EngineAudioStatus> {
  if (!(await sidecarReady(deps))) return unreachableEngineStatus("本地服务未启动(127.0.0.1:17595)");
  const reply = await getJson(deps, "/comfy/audio-gen/status");
  if (!reply.ok) return unreachableEngineStatus(`本地服务应答异常(${reply.status}):${errorText(reply.json, "")}`.trim());
  return normalizeStatus(reply.json);
}

/** 在当前引擎上生成一段音频,取回 WAV 字节。 */
export async function runEngineAudioGen(deps: EngineAudioGenDeps, input: EngineAudioGenerateInput): Promise<EngineAudioGenerateOutcome> {
  if (!(await sidecarReady(deps))) {
    return { status: "blocked", code: "sidecar-unavailable", message: "本地服务未启动,无法把生成任务投给引擎" };
  }
  const submitted = await postJson(deps, "/comfy/execute", { graph: buildEngineAudioGraph(input), timeoutS: input.timeoutS });
  if (!submitted.ok) {
    if (submitted.timedOut) {
      // 当前是本机引擎且刚好被拉起时,本地服务可能先去起引擎、超过上限之后才把任务入队——不能断言「没投出去」
      return {
        status: "blocked",
        code: "sidecar-unavailable",
        message: "本地服务长时间没有应答,请稍后重试;若当前是本机引擎且刚被拉起,这次的任务可能稍后才执行",
      };
    }
    return { status: "blocked", code: "engine-unavailable", message: errorText(submitted.json, `执行口应答异常(${submitted.status})`) };
  }
  const jobId = (submitted.json as { jobId?: unknown } | null)?.jobId;
  if (typeof jobId !== "string" || !jobId) {
    return { status: "blocked", code: "engine-unavailable", message: "执行口没有返回任务编号" };
  }

  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const pollIntervalMs = deps.pollIntervalMs ?? 1000;
  const deadline = Date.now() + (input.timeoutS + 60) * 1000;
  let transportFailures = 0;
  for (;;) {
    const polled = await getJson(deps, `/comfy/jobs/${encodeURIComponent(jobId)}`);
    if (!polled.ok) {
      if (polled.status === 404) {
        return { status: "blocked", code: "job-lost", message: "生成任务不在了(本地服务可能重启过),请重试" };
      }
      // 等到上限还没应答=本地服务挂住了,不必再凑满五次
      if (polled.timedOut) {
        return { status: "blocked", code: "sidecar-unavailable", message: "本地服务长时间没有应答,生成结果取不回来,请重试" };
      }
      transportFailures += 1;
      if (transportFailures >= 5) {
        return { status: "blocked", code: "sidecar-unavailable", message: errorText(polled.json, "本地服务没有应答") };
      }
    } else {
      transportFailures = 0;
      const job = polled.json as { status?: unknown; error?: unknown; result?: { audios?: Array<{ b64?: unknown }> } | null } | null;
      const jobStatus = job?.status;
      if (jobStatus === "error") {
        return { status: "blocked", ...classifyEngineFailure(typeof job?.error === "string" ? job.error : "引擎执行失败") };
      }
      if (jobStatus === "complete") {
        const b64 = job?.result?.audios?.[0]?.b64;
        if (typeof b64 !== "string" || !b64) {
          return { status: "blocked", code: "generation-failed", message: "引擎跑完了,但没有取到音频文件" };
        }
        const wav = Buffer.from(b64, "base64");
        const info = readWavInfo(wav);
        if (!info) return { status: "blocked", code: "generation-failed", message: "取回的音频不是有效的 WAV 文件" };
        return { status: "accepted", wav, samplingRate: info.samplingRate, durationS: info.durationS };
      }
    }
    if (Date.now() > deadline) {
      return {
        status: "blocked",
        code: "engine-timeout",
        message: `引擎排队或执行超过 ${input.timeoutS} 秒(引擎队列忙时任务会排队)。请稍后重试`,
      };
    }
    await sleep(pollIntervalMs);
  }
}
