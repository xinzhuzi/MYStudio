// Local music generation runtime controller — MusicGen model management +
// CLI generation worker. Same explicit-download policy as depth/image-gen:
// models download ONLY from the settings panel; generation fails closed with
// "model-not-downloaded" otherwise. Generated WAVs feed the existing
// chapter shared-audio import flow (BGM track).
//
// 1216 音乐/音效生成改走引擎:注入 engine 依赖时,生成优先投给当前 ComfyUI 引擎
// (MyMusicGen 节点,模型在引擎所在机器),引擎没有该节点或不可达时回退下面的本机
// 进程路径——本机路径逐字未动。

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolveVideoWorkflowRuntimePaths } from "@rendering/plugins/video-workflow/video-workflow-runtime";
import {
  ENGINE_AUDIO_FALLBACK_MODEL,
  ENGINE_TRANSPORT_FAILURE_CODES,
  type EngineAudioGenDeps,
  type EngineAudioStatus,
  probeEngineAudioGen,
  runEngineAudioGen,
  sha256Hex,
} from "@rendering/plugins/audio_gen/engine-audio-gen-client";
import { captureSidecarOutput } from "@/electron/diagnostics/sidecar-log-capture";

const execFileAsync = promisify(execFile);

/** 引擎路径:排队+执行的总时限(秒),与本机路径的 10 分钟超时同量级 */
const ENGINE_MUSIC_TIMEOUT_S = 600;
/**
 * 引擎目标的保鲜期(毫秒)。过了就在下一次生成/下载前重探(只一次本地服务请求):用户在设置里
 * 切换引擎地址后,不用重启应用就跟到新引擎。不每次都探,是因为引擎不可达时 sidecar 要等满
 * 超时才回,回退本机的每次生成不该都先干等这一段。
 */
const ENGINE_TARGET_TTL_MS = 30_000;

export type AudioGenSetupStage = "idle" | "checking" | "ready" | "failed";
/** 生成在哪台引擎上跑:engine=当前 ComfyUI 引擎;local=本机进程(回退) */
export type AudioGenTarget = "engine" | "local";

export interface AudioGenModelRow {
  modelName: string;
  label: string;
  downloaded: boolean;
  sizeMb: number | null;
  repoId: string;
  /** 模型目录:本机路径(本机模式)或引擎那台机器上的路径(引擎模式) */
  cacheDir?: string | null;
}

export interface AudioGenRuntimeStatus {
  setupStage: AudioGenSetupStage;
  setupMessage: string | undefined;
  models: AudioGenModelRow[];
  downloadStatus: "idle" | "downloading" | "complete" | "error";
  downloadProgress: number;
  downloadError: string | undefined;
  /** 1216:还没探过引擎时为空 */
  target?: AudioGenTarget;
  /** 引擎模式的就绪状态(哪台引擎、模型是否就绪、原因);本机模式为空 */
  engine?: EngineAudioStatus;
}

interface ControllerDeps {
  storageBasePath: string | (() => string);
  backendRoot: string;
  modelCacheDir?: () => string;
  spawnProcess?: typeof spawn;
  execFileFn?: ExecFileLike;
  /** 1216:注入即启用引擎路径;不注入=原样走本机进程 */
  engine?: EngineAudioGenDeps;
  /** 引擎目标保鲜期(毫秒);缺省 30 秒。测试用。 */
  engineTargetTtlMs?: number;
}

type ExecFileLike = (
  file: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; timeout: number; maxBuffer: number },
) => Promise<{ stdout?: string; stderr?: string }>;

export interface AudioGenGenerateResult {
  status: "accepted" | "blocked";
  outputPath?: string;
  outputSha256?: string;
  durationS?: number;
  samplingRate?: number;
  code?: string;
  message?: string;
}

export function createAudioGenRuntimeController(deps: ControllerDeps) {
  const getPaths = () =>
    resolveVideoWorkflowRuntimePaths(
      typeof deps.storageBasePath === "function" ? deps.storageBasePath() : deps.storageBasePath,
    );
  const spawnProcess = deps.spawnProcess ?? spawn;
  const runFile = deps.execFileFn ?? execFileAsync;

  const state: AudioGenRuntimeStatus = {
    setupStage: "idle",
    setupMessage: undefined,
    models: [],
    downloadStatus: "idle",
    downloadProgress: 0,
    downloadError: undefined,
    target: undefined,
    engine: undefined,
  };
  /** 上一次问引擎的时间戳(毫秒);0=还没问过 */
  let engineProbedAt = 0;

  function buildEnv(): NodeJS.ProcessEnv {
    const modelCacheDir = deps.modelCacheDir?.();
    return {
      ...process.env,
      PYTHONPATH: deps.backendRoot,
      ...(modelCacheDir ? { MYSTUDIO_AUDIO_MODEL_DIR: modelCacheDir } : {}),
    };
  }

  function profileDir(): string {
    return path.join(getPaths().pythonRuntimeDir, "profiles", "audio-gen");
  }

  function progressFile(): string {
    return path.join(profileDir(), "download-progress.json");
  }

  async function scanLocalCatalog(): Promise<AudioGenModelRow[]> {
    try {
      const { stdout } = await runFile(
        getPaths().pythonExecutable,
        ["-m", "audio_gen.model_inventory"],
        { cwd: deps.backendRoot, env: buildEnv(), timeout: 30_000, maxBuffer: 8 * 1024 * 1024 },
      );
      const parsed = JSON.parse(stdout ?? "{}") as { models?: AudioGenModelRow[] };
      return Array.isArray(parsed.models) ? parsed.models : [];
    } catch {
      return [];
    }
  }

  /** 引擎模式下模型清单一律按引擎那台机器的状态说;本机目录里读到的下载状态不算数。 */
  function overlayEngineStatus(rows: AudioGenModelRow[], engineStatus: EngineAudioStatus): AudioGenModelRow[] {
    return rows.map((row) => ({ ...row, downloaded: engineStatus.modelReady, cacheDir: engineStatus.modelDir }));
  }

  /** 只问引擎、不起本机清点进程(生成前会反复调,要快);更新 state.engine 与 state.target。 */
  async function refreshEngineTarget(): Promise<EngineAudioStatus | null> {
    const engineDeps = deps.engine;
    if (!engineDeps) return null;
    const engineStatus = await probeEngineAudioGen(engineDeps);
    const leftEngineMode = state.target === "engine" && !engineStatus.available;
    state.engine = engineStatus;
    state.target = engineStatus.available ? "engine" : "local";
    engineProbedAt = Date.now();
    if (engineStatus.available) {
      // 引擎模式:清单按引擎状态说(本机清点还没跑过时用最小目录顶上)
      state.models = overlayEngineStatus(
        state.models.length > 0 ? state.models : [{ ...ENGINE_AUDIO_FALLBACK_MODEL.music, downloaded: false, sizeMb: null }],
        engineStatus,
      );
    } else if (leftEngineMode) {
      // 退出引擎模式(引擎掉了或被切走):清单改回按本机目录说
      state.models = await scanLocalCatalog();
    }
    return engineStatus;
  }

  /** 引擎目标过了保鲜期就重探;没注入引擎依赖时什么都不做。 */
  async function ensureFreshEngineTarget(): Promise<void> {
    if (!deps.engine) return;
    if (state.target !== undefined && Date.now() - engineProbedAt < (deps.engineTargetTtlMs ?? ENGINE_TARGET_TTL_MS)) return;
    await refreshEngineTarget();
  }

  async function scanModelInventory(): Promise<AudioGenModelRow[]> {
    const engineStatus = await refreshEngineTarget();
    const localRows = await scanLocalCatalog();
    if (engineStatus?.available) {
      // 引擎模式不需要本机 torch:本机目录读不到(没装共享 Python 等)时用最小目录顶上
      state.models = overlayEngineStatus(
        localRows.length > 0 ? localRows : [{ ...ENGINE_AUDIO_FALLBACK_MODEL.music, downloaded: false, sizeMb: null }],
        engineStatus,
      );
    } else {
      state.models = localRows;
    }
    return state.models;
  }

  function refreshDownloadState(): void {
    try {
      const raw = JSON.parse(fs.readFileSync(progressFile(), "utf8")) as Record<string, unknown>;
      const status = raw.status;
      if (status === "downloading" || status === "complete" || status === "error") {
        state.downloadStatus = status;
        state.downloadProgress = typeof raw.progress === "number" ? raw.progress : 0;
        state.downloadError = typeof raw.error === "string" ? raw.error : undefined;
      }
    } catch {
      // No progress file.
    }
  }

  async function setup(): Promise<AudioGenRuntimeStatus> {
    state.setupStage = "checking";
    state.setupMessage = "正在检查音乐生成运行时…";
    let catalogScanned = false;
    if (deps.engine) {
      // 先问引擎:当前引擎有音乐/音效节点就在它上面生成,本机不需要 torch 与模型
      await scanModelInventory();
      catalogScanned = true;
      if (state.target === "engine" && state.engine) {
        state.setupStage = "ready";
        state.setupMessage = state.engine.message;
        return status();
      }
    }
    const paths = getPaths();
    if (!fs.existsSync(paths.pythonExecutable)) {
      state.setupStage = "failed";
      state.setupMessage = "共享 Python 3.12 未安装，请先完成 Python 运行环境配置";
      return status();
    }
    try {
      await runFile(
        paths.pythonExecutable,
        ["-m", "audio_gen.worker", "--probe"],
        { cwd: deps.backendRoot, env: buildEnv(), timeout: 60_000, maxBuffer: 2 * 1024 * 1024 },
      );
    } catch {
      state.setupStage = "failed";
      state.setupMessage = "音频生成依赖未安装（需要 torch/transformers，随 Python 运行环境提供）";
      return status();
    }
    state.setupStage = "ready";
    state.setupMessage = "本地音乐生成运行时已就绪";
    if (!catalogScanned) await scanModelInventory();
    return status();
  }

  async function downloadModel(): Promise<{ accepted: boolean; message: string }> {
    const engineDeps = deps.engine;
    // 先按保鲜期问一遍引擎:免得引擎可用时仍把模型往本机下,也免得切过引擎地址后按旧状态行事
    if (engineDeps) await ensureFreshEngineTarget();
    if (state.target === "engine") {
      return {
        accepted: false,
        message: "音乐模型由引擎所在的那台机器提供,本机不下载。缺模型时请把引擎地址切到放了模型的那台引擎",
      };
    }
    if (state.downloadStatus === "downloading") {
      return { accepted: false, message: "模型正在下载中" };
    }
    const paths = getPaths();
    if (!fs.existsSync(paths.pythonExecutable)) {
      return { accepted: false, message: "共享 Python 3.12 未安装" };
    }
    fs.mkdirSync(profileDir(), { recursive: true });
    state.downloadStatus = "downloading";
    state.downloadProgress = 0;
    try {
      const downloader = spawnProcess(
        paths.pythonExecutable,
        [
          "-m", "audio_gen.download_model",
          "--model", "musicgen-small",
          "--progress", progressFile(),
        ],
        { cwd: deps.backendRoot, env: buildEnv(), stdio: ["ignore", "pipe", "pipe"] },
      );
      // 模型下载失败证据进 logs/sidecars/audio-gen-*
      captureSidecarOutput({
        module: "audio-gen",
        child: downloader,
        label: "python -m audio_gen.download_model --model musicgen-small",
      });
      downloader.on("exit", () => {
        refreshDownloadState();
        void scanModelInventory();
      });
      return { accepted: true, message: "MusicGen 模型下载已开始" };
    } catch (error) {
      state.downloadStatus = "error";
      state.downloadError = error instanceof Error ? error.message : String(error);
      return { accepted: false, message: "模型下载启动失败" };
    }
  }

  /** 引擎路径:投给当前引擎 → 取回 WAV 落导出目录;返回形状与本机路径一致。 */
  async function generateOnEngine(
    engineDeps: EngineAudioGenDeps,
    prompt: string,
    seconds: number,
    outputPath: string,
  ): Promise<AudioGenGenerateResult> {
    // 本机路径不设种子(每次随机);引擎节点按种子出声,这里每次给一个新的
    const outcome = await runEngineAudioGen(engineDeps, {
      family: "music",
      prompt,
      seconds,
      seed: Math.floor(Math.random() * 4294967295),
      stem: `bgm_${Date.now()}`,
      timeoutS: ENGINE_MUSIC_TIMEOUT_S,
    });
    if (outcome.status === "blocked") {
      // 通道性失败(引擎/本地服务没应答):立刻重探一次,让状态与下一次调用回到真实现状
      if (ENGINE_TRANSPORT_FAILURE_CODES.has(outcome.code)) void scanModelInventory();
      return { status: "blocked", code: outcome.code, message: outcome.message };
    }
    try {
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, outcome.wav);
    } catch (error) {
      return {
        status: "blocked",
        code: "write-failed",
        message: `音频写入导出目录失败: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    return {
      status: "accepted",
      outputPath,
      outputSha256: sha256Hex(outcome.wav),
      durationS: outcome.durationS,
      samplingRate: outcome.samplingRate,
    };
  }

  async function generateMusic(input: {
    prompt: string;
    seconds?: number;
    outputDir: string;
  }): Promise<AudioGenGenerateResult> {
    const seconds = Math.min(60, Math.max(5, input.seconds ?? 15));
    const safeName = `bgm-${Date.now()}.wav`;
    const outputPath = path.join(input.outputDir, safeName);
    const engineDeps = deps.engine;
    if (engineDeps) {
      // 每次生成前按保鲜期问一遍引擎(只一次本地服务请求):切换引擎地址后不用重启应用就跟到新引擎
      await ensureFreshEngineTarget();
      if (state.target === "engine") return generateOnEngine(engineDeps, input.prompt, seconds, outputPath);
    }
    const paths = getPaths();
    if (!fs.existsSync(paths.pythonExecutable)) {
      return { status: "blocked", code: "runtime-missing", message: "共享 Python 3.12 未安装" };
    }
    const artifactPath = path.join(input.outputDir, `${safeName}.json`);
    try {
      const { stdout } = await runFile(
        paths.pythonExecutable,
        [
          "-m", "audio_gen.worker", "--generate",
          "--prompt", input.prompt,
          "--seconds", String(Math.min(60, Math.max(5, input.seconds ?? 15))),
          "--output", outputPath,
          "--artifact", artifactPath,
        ],
        { cwd: deps.backendRoot, env: buildEnv(), timeout: 10 * 60_000, maxBuffer: 8 * 1024 * 1024 },
      );
      const parsed = JSON.parse(stdout || "{}") as Record<string, unknown>;
      if (parsed.status === "accepted") {
        return {
          status: "accepted",
          outputPath: typeof parsed.outputPath === "string" ? parsed.outputPath : outputPath,
          outputSha256: typeof parsed.outputSha256 === "string" ? parsed.outputSha256 : undefined,
          durationS: typeof parsed.durationS === "number" ? parsed.durationS : undefined,
          samplingRate: typeof parsed.samplingRate === "number" ? parsed.samplingRate : undefined,
        };
      }
      return {
        status: "blocked",
        code: typeof parsed.code === "string" ? parsed.code : "generation-failed",
        message: typeof parsed.message === "string" ? parsed.message : "BGM 生成失败",
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const modelMissing = message.includes("model-not-downloaded") || message.includes("未下载");
      return {
        status: "blocked",
        code: modelMissing ? "model-not-downloaded" : "generation-failed",
        message,
      };
    }
  }

  function status(): AudioGenRuntimeStatus {
    refreshDownloadState();
    return { ...state, models: [...state.models] };
  }

  return {
    status,
    setup,
    scanModelInventory,
    downloadModel,
    generateMusic,
  };
}

export type AudioGenRuntimeController = ReturnType<typeof createAudioGenRuntimeController>;
