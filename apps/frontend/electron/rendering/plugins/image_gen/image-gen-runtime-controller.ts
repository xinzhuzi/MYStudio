// Local image generation runtime controller — mirrors the TTS server-sidecar
// lifecycle (spawn → /health poll → stop) combined with the depth model
// management pattern (offline inventory scan + explicit user-triggered
// downloads that never happen implicitly at inference time).
//
// The generation itself does NOT go through this controller: the renderer's
// existing image-generation pipeline calls the sidecar's OpenAI-compatible
// endpoint directly through the registered `manying-local-image` provider.

import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolveVideoWorkflowRuntimePaths } from "@rendering/plugins/video-workflow/video-workflow-runtime";
import { captureSidecarOutput } from "@/electron/diagnostics/sidecar-log-capture";
import type {
  ImageGenModelId,
  ImageGenRuntimeStatusV1,
} from "@rendering/contracts/image-gen-workflow";

const execFileAsync = promisify(execFile);
// 强杀/崩溃退出的上一会话会遗留孤儿 sidecar 占死 17595：健康不通又挡绑定，
// 新会话 setup 必然「健康检查超时」。只回收命令行含 image_gen.main 的监听者。
// 09-01 实弹:SIGSTOP 冻结孤儿经 CONT+TERM 仍可能占住端口(打包 smoke 隔离实例
// 遗留的系统 python 僵尸实锤),TERM 后必须复验;未放行升级 SIGKILL;返回值=端口确认空闲。
async function listImageGenPortHolders(): Promise<string[]> {
  let stdout = "";
  try {
    // 5s 超时:风暴级负载下 lsof 可能极慢,不设限会无限堆积 execFile(09-09)
    ({ stdout } = await execFileAsync("lsof", ["-ti", `:${LOCAL_IMAGE_PORT}`, "-sTCP:LISTEN"], { timeout: 5_000 }));
  } catch {
    return []; // lsof 退出码 1 = 端口无人占用
  }
  const pids: string[] = [];
  for (const pid of stdout.trim().split(/\s+/).filter(Boolean)) {
    try {
      const { stdout: cmd } = await execFileAsync("ps", ["-p", pid, "-o", "command="], { timeout: 5_000 });
      if (cmd.includes("image_gen.main")) pids.push(pid);
    } catch {
      // lsof 与 ps 之间进程自行退出——无需处理
    }
  }
  return pids;
}

export async function reclaimOrphanSidecarPort(): Promise<boolean> {
  if (process.platform === "win32") return false;
  const orphans = await listImageGenPortHolders();
  if (orphans.length === 0) return false;
  for (const pid of orphans) {
    // SIGSTOP 冻结的孤儿收不到 SIGTERM——先 CONT 唤醒再 TERM
    try { process.kill(Number(pid), "SIGCONT"); } catch { /* 已退出 */ }
    try { process.kill(Number(pid), "SIGTERM"); } catch { /* 已退出 */ }
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
  let stubborn = await listImageGenPortHolders();
  if (stubborn.length > 0) {
    for (const pid of stubborn) {
      try { process.kill(Number(pid), "SIGKILL"); } catch { /* 已退出 */ }
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
    stubborn = await listImageGenPortHolders();
  }
  return stubborn.length === 0;
}



export const LOCAL_IMAGE_BASE_URL = "http://127.0.0.1:17595" as const;
export const LOCAL_IMAGE_PORT = 17595 as const;

export type ImageGenSetupStage =
  | "idle"
  | "checking"
  | "starting-server"
  | "ready"
  | "failed";

export interface ImageGenModelRow {
  modelName: string;
  label: string;
  downloaded: boolean;
  sizeMb: number | null;
  repoId: string;
  /** 指向版专用:大件在而小件缺时 UI 显示「补齐小件」(null=非指向版) */
  pointed?: boolean | null;
  bigFilesSource?: "comfyui" | "app-cache" | "comfyui-service" | null;
  comfyuiVersion?: string | null;
  /** 10-29 T15/G3:system_stats devices[0].name 透传的 GPU 名(与 types/image-gen.ts 同字段) */
  gpuName?: string | null;
  smallPiecesReady?: boolean | null;
  pointedFiles?: string[] | null;
}

export interface ImageGenRuntimeStatus {
  running: boolean;
  setupStage: ImageGenSetupStage;
  setupMessage: string | undefined;
  models: ImageGenModelRow[];
  /** Active model name used for generation (the one bound in the provider). */
  activeModel: string;
  downloadStatus: Record<string, "idle" | "downloading" | "complete" | "error">;
  downloadProgress: Record<string, number>;
  downloadError: Record<string, string | undefined>;
}

interface ControllerDeps {
  storageBasePath: string | (() => string);
  backendRoot: string;
  modelCacheDir?: () => string;
  spawnProcess?: typeof spawn;
  now?: () => number;
  platform?: NodeJS.Platform;
  fetchImpl?: typeof fetch;
  shutdownWaitMs?: number;
  inventoryScanner?: () => Promise<ImageGenModelRow[]>;
  /** 测试专用:健康探针口位(生产恒缺省=sidecar 固定口 17595)。风暴回归用例
      注入 17xxx 冷门段空闲口,消除对「本机 17595 空闲」的隐式依赖(真 sidecar
      在跑时探活直通 ready,期望 failed 的用例即红)。 */
  healthPort?: number;
}

export function createImageGenRuntimeController(deps: ControllerDeps) {
  const getPaths = () =>
    resolveVideoWorkflowRuntimePaths(
      typeof deps.storageBasePath === "function" ? deps.storageBasePath() : deps.storageBasePath,
    );
  const spawnProcess = deps.spawnProcess ?? spawn;
  const now = deps.now ?? Date.now;
  const platform = deps.platform ?? process.platform;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const shutdownWaitMs = deps.shutdownWaitMs ?? 45_000;

  let child: ChildProcess | null = null;
  let stopInFlight: Promise<void> | null = null;
  // 09-09 进程风暴根修:外部进程占死 17595 时,上游(批量生成/画布执行)每秒级
  // 重试 prepare 而主进程无任何节流——每次全量 spawn(python 解释器+模型
  // inventory 各一遍),实弹 10 分钟堆出 840 个 python、系统 load 657 烫机。
  // 三层止血:setup 单飞 / 失败指数退避 / stop 连复用中的外部服务一并回收。
  let setupInFlight: Promise<ImageGenRuntimeStatus> | null = null;
  let inventoryInFlight: Promise<ImageGenModelRow[]> | null = null;
  let consecutiveSetupFailures = 0;
  let nextSetupAllowedAt = 0;
  // stop() 递增使在途 setup 的健康轮询/回收后重生立即作废(防停用后被复活)
  let setupEpoch = 0;

  function registerSetupFailure(): void {
    consecutiveSetupFailures += 1;
    const backoffMs = Math.min(5_000 * 2 ** (consecutiveSetupFailures - 1), 30_000);
    nextSetupAllowedAt = now() + backoffMs;
  }

  const configPath = () => path.join(getPaths().pythonRuntimeDir, "profiles", "image-gen", "config.json");

  function readProfileConfig(): { activeModel?: unknown; controlToken?: unknown } {
    try {
      return JSON.parse(fs.readFileSync(configPath(), "utf8")) as { activeModel?: unknown; controlToken?: unknown };
    } catch {
      // Missing or malformed config falls back to defaults below.
      return {};
    }
  }

  function readActiveModel(): ImageGenModelId {
    const raw = readProfileConfig();
    if (
      raw.activeModel === "qwen-image-edit-2511" ||
      raw.activeModel === "z-image-turbo" ||
      raw.activeModel === "flux2-klein-9b" ||
      raw.activeModel === "krea2-turbo" ||
      raw.activeModel === "comfyui-bridge"
    ) {
      return raw.activeModel;
    }
    return "krea2-turbo";
  }

  function persistProfileConfig(config: { activeModel?: unknown; controlToken?: unknown }): void {
    const target = configPath();
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const temp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(config, null, 2)}\n`, "utf8");
    fs.renameSync(temp, target);
  }

  function persistActiveModel(modelName: ImageGenModelId): void {
    // 读改写整存:config.json 同时持有 controlToken(见 getControlToken),
    // 整文件覆写会把装机令牌抹掉,sidecar 下次 spawn 拿到新令牌=旧会话全拒。
    persistProfileConfig({ ...readProfileConfig(), activeModel: modelName });
  }

  // 0924 令牌随机化(照 tts-runtime getControlToken 先例):装机首用生成 UUID,
  // 持久化在本 config.json;sidecar spawn env 注入(MANYING_LOCAL_IMAGE_TOKEN),
  // sidecar 缺令牌 fail-closed 全拒——公开仓库不再携带任何可用令牌字面量。
  function getControlToken(): string {
    const config = readProfileConfig();
    if (typeof config.controlToken === "string" && config.controlToken) {
      return config.controlToken;
    }
    const controlToken = crypto.randomUUID();
    persistProfileConfig({ ...config, controlToken });
    return controlToken;
  }

  getControlToken();
  const state: ImageGenRuntimeStatus = {
    running: false,
    setupStage: "idle",
    setupMessage: undefined,
    models: [],
    activeModel: readActiveModel(),
    downloadStatus: {},
    downloadProgress: {},
    downloadError: {},
  };

  function buildEnv(): NodeJS.ProcessEnv {
    const modelCacheDir = getModelCacheDir();
    // ComfyUI 桥地址发现已下沉到 sidecar(comfyui_bridge.bridge_url:自管实例
    // manifest 端口 → 17598 回落);此处不再注入 17598 默认值,否则 env 覆写
    // 恒生效、自管实例端口永远轮不到。显式 env 覆写仍经下方 process.env 透传。
    return {
      ...process.env,
      PYTHONPATH: deps.backendRoot,
      MYSTUDIO_IMAGE_MODEL_DIR: modelCacheDir,
      // 装机随机令牌(0924):sidecar 唯一鉴权源,引擎 bridge 回写链同 env 续传
      MANYING_LOCAL_IMAGE_TOKEN: getControlToken(),
    };
  }

  async function fetchHealth(timeoutMs = 2000): Promise<boolean> {
    if (timeoutMs <= 0) return false;
    // healthPort 仅测试注入(见 ControllerDeps 注释);生产路径恒走 17595 固定口
    const healthPort = deps.healthPort ?? LOCAL_IMAGE_PORT;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`http://127.0.0.1:${healthPort}/health`, { signal: controller.signal });
      return response.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async function scanModelInventory(): Promise<ImageGenModelRow[]> {
    // 单飞:探测/prepare 并发到达时只跑一份 inventory(每次都是真 python 进程)
    if (inventoryInFlight) return inventoryInFlight;
    const scan = (async (): Promise<ImageGenModelRow[]> => {
      if (deps.inventoryScanner) {
        state.models = await deps.inventoryScanner();
        return state.models;
      }
      try {
        const { stdout } = await execFileAsync(
          getPaths().pythonExecutable,
          ["-m", "image_gen.model_inventory"],
          { cwd: deps.backendRoot, env: buildEnv(), timeout: 30_000, maxBuffer: 8 * 1024 * 1024 },
        );
        const parsed = JSON.parse(stdout) as { models?: ImageGenModelRow[] };
        state.models = Array.isArray(parsed.models) ? parsed.models : [];
        return state.models;
      } catch {
        state.models = [];
        return state.models;
      }
    })();
    inventoryInFlight = scan.finally(() => {
      inventoryInFlight = null;
    });
    return inventoryInFlight;
  }

  function readDownloadProgressFile(): Record<string, { status: string; progress: number; error?: string }> {
    const file = path.join(getPaths().pythonRuntimeDir, "profiles", "image-gen", "download-progress.json");
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
      const modelName = typeof raw.modelName === "string" ? raw.modelName : "";
      const status = raw.status;
      if (modelName && (status === "downloading" || status === "complete" || status === "error")) {
        return {
          [modelName]: {
            status,
            progress: typeof raw.progress === "number" ? raw.progress : 0,
            error: typeof raw.error === "string" ? raw.error : undefined,
          },
        };
      }
    } catch {
      // No progress file.
    }
    return {};
  }

  function refreshDownloadState(): void {
    const progress = readDownloadProgressFile();
    for (const [modelName, entry] of Object.entries(progress)) {
      if (entry.status === "downloading" || entry.status === "complete" || entry.status === "error") {
        state.downloadStatus[modelName] = entry.status;
        state.downloadProgress[modelName] = entry.progress;
        state.downloadError[modelName] = entry.error;
      }
    }
  }

  function findFreePort(): Promise<number> {
    return new Promise((resolve, reject) => {
      const server = net.createServer();
      server.unref();
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        const port = typeof address === "object" && address ? address.port : LOCAL_IMAGE_PORT;
        server.close(() => resolve(port));
      });
    });
  }

  function trackSidecarChild(proc: ChildProcess, label: string): void {
    child = proc;
    captureSidecarOutput({ module: "image-gen", child: proc, label });
    proc.on("exit", () => {
      if (child !== proc) return;
      child = null;
      state.running = false;
    });
  }

  async function startServer(epoch: number): Promise<boolean> {
    if (epoch !== setupEpoch) return false;
    if (await fetchHealth()) {
      if (epoch !== setupEpoch) return false;
      state.running = true;
      return true;
    }
    if (epoch !== setupEpoch) return false;
    const paths = getPaths();
    if (!fs.existsSync(paths.pythonExecutable)) {
      state.setupMessage = "共享 Python 3.12 未安装，请先完成 Python 运行环境配置";
      return false;
    }
    const portProbe = await findFreePort().catch(() => null);
    if (epoch !== setupEpoch) return false;
    void portProbe;
    const spawnOptions: SpawnOptions = {
      cwd: deps.backendRoot,
      env: buildEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      ...(platform === "win32" ? { windowsHide: true } : {}),
    };
    let spawned: ChildProcess;
    try {
      spawned = spawnProcess(
        paths.pythonExecutable,
        ["-m", "image_gen.main", "--host", "127.0.0.1", "--port", String(LOCAL_IMAGE_PORT)],
        spawnOptions,
      );
      trackSidecarChild(spawned, `python -m image_gen.main --port ${LOCAL_IMAGE_PORT}`);
    } catch (error) {
      state.setupMessage = `本地图片服务启动失败: ${error instanceof Error ? error.message : String(error)}`;
      return false;
    }
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      if (epoch !== setupEpoch) return false;
      const healthy = await fetchHealth();
      if (epoch !== setupEpoch) return false;
      if (healthy) {
        state.running = true;
        return true;
      }
      if (spawned.exitCode !== null || spawned.signalCode !== null) break;
    }
    // 超时的最常见根因=孤儿 sidecar 占死端口：回收后整体重试一次
    if (epoch !== setupEpoch) return false;
    if (platform !== "win32" && await reclaimOrphanSidecarPort()) {
      if (epoch !== setupEpoch) return false;
      try {
        const retry = spawnProcess(
          paths.pythonExecutable,
          ["-m", "image_gen.main", "--host", "127.0.0.1", "--port", String(LOCAL_IMAGE_PORT)],
          spawnOptions,
        );
        trackSidecarChild(retry, `python -m image_gen.main --port ${LOCAL_IMAGE_PORT} (reclaimed)`);
        let retryDiedEarly = false;
        for (let attempt = 0; attempt < 60; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          if (epoch !== setupEpoch) return false;
          const healthy = await fetchHealth();
          if (epoch !== setupEpoch) return false;
          if (healthy) {
            state.running = true;
            return true;
          }
          if (retry.exitCode !== null || retry.signalCode !== null) {
            retryDiedEarly = true;
            break;
          }
        }
        if (retryDiedEarly) {
          state.setupMessage = `本地图片服务端口被顽固占用(回收后仍无法绑定 ${LOCAL_IMAGE_PORT})`;
          return false;
        }
      } catch (error) {
        state.setupMessage = `本地图片服务启动失败: ${error instanceof Error ? error.message : String(error)}`;
        return false;
      }
    }
    if (epoch !== setupEpoch) return false;
    state.setupMessage = "本地图片服务健康检查超时";
    return false;
  }

  async function setup(): Promise<ImageGenRuntimeStatus> {
    if (setupInFlight) return setupInFlight;
    if (stopInFlight) return status();
    const atGate = now();
    if (atGate < nextSetupAllowedAt) {
      state.setupStage = "failed";
      const waitSeconds = Math.max(1, Math.ceil((nextSetupAllowedAt - atGate) / 1000));
      state.setupMessage = `本地图片服务启动失败,${waitSeconds} 秒后自动重试(连续失败 ${consecutiveSetupFailures} 次,已限流)`;
      return status();
    }
    const epoch = setupEpoch;
    const pending = (async (): Promise<ImageGenRuntimeStatus> => {
      state.setupStage = "checking";
      state.setupMessage = "正在检查本地图片生成服务…";
      const healthy = await fetchHealth();
      if (epoch !== setupEpoch) return status();
      if (healthy) {
        state.setupStage = "ready";
        state.setupMessage = "本地图片服务已就绪";
        state.running = true;
        consecutiveSetupFailures = 0;
        nextSetupAllowedAt = 0;
        await scanModelInventory();
        return status();
      }
      if (epoch !== setupEpoch) return status();
      state.setupStage = "starting-server";
      state.setupMessage = "正在启动本地图片生成服务…";
      const started = await startServer(epoch);
      if (epoch !== setupEpoch) return status();
      if (!started) {
        state.setupStage = "failed";
        registerSetupFailure();
        return status();
      }
      state.setupStage = "ready";
      state.setupMessage = "本地图片服务已就绪";
      consecutiveSetupFailures = 0;
      nextSetupAllowedAt = 0;
      await scanModelInventory();
      return status();
    })();
    setupInFlight = pending;
    const releaseSetup = () => {
      if (setupInFlight === pending) setupInFlight = null;
    };
    pending.then(releaseSetup, releaseSetup);
    return pending;
  }

  function waitForChildExit(target: ChildProcess, timeoutMs: number): Promise<boolean> {
    if (target.exitCode !== null || target.signalCode !== null) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (exited: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        target.off("exit", onExit);
        resolve(exited);
      };
      const onExit = () => finish(true);
      const timer = setTimeout(() => finish(false), Math.max(0, timeoutMs));
      target.once("exit", onExit);
    });
  }

  async function waitForServiceExit(deadline: number): Promise<boolean> {
    while (true) {
      const remaining = deadline - now();
      if (remaining <= 0) return false;
      if (!(await fetchHealth(remaining))) return true;
      const afterProbe = deadline - now();
      if (afterProbe <= 0) return false;
      await new Promise((resolve) => setTimeout(resolve, Math.min(100, afterProbe)));
    }
  }

  function stop(): Promise<void> {
    if (stopInFlight) return stopInFlight;
    setupEpoch += 1;
    const target = child;
    const deadline = now() + shutdownWaitMs;
    const operation = (async (): Promise<void> => {
      if (platform === "win32") {
        let engineStopped = false;
        let stopError: string | undefined;
        while (now() < deadline) {
          const remaining = Math.max(1, deadline - now());
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), remaining);
          try {
            const response = await fetchImpl(`${LOCAL_IMAGE_BASE_URL}/shutdown`, {
              method: "POST",
              headers: { "X-Manying-Image-Token": getControlToken() },
              signal: controller.signal,
            });
            if (response.status === 503) {
              // 503 = sidecar 仍在等待引擎退出,不是终态;在同一总预算内重试。
              stopError = "HTTP 503";
            } else if (!response.ok) {
              stopError = `HTTP ${response.status}`;
              break;
            } else {
              const payload = await response.json() as { engine_stopped?: unknown };
              if (payload.engine_stopped !== true) {
                stopError = "sidecar 未确认引擎已停止";
                break;
              }
              engineStopped = true;
              break;
            }
          } catch (error) {
            stopError = error instanceof Error ? error.message : String(error);
          } finally {
            clearTimeout(timer);
          }
          const retryDelay = Math.min(100, Math.max(0, deadline - now()));
          if (retryDelay > 0) {
            await new Promise((resolve) => setTimeout(resolve, retryDelay));
          }
        }
        const remaining = Math.max(0, deadline - now());
        const exited = engineStopped
          ? target
            ? await waitForChildExit(target, remaining)
            : await waitForServiceExit(deadline)
          : target
            ? target.exitCode !== null || target.signalCode !== null
            : false;
        if (engineStopped && exited) {
          if (child === target) child = null;
          state.running = false;
          state.setupStage = "idle";
          state.setupMessage = undefined;
        } else {
          state.running = !exited;
          state.setupStage = "failed";
          state.setupMessage = stopError
            ? `本地图片服务优雅退出失败: ${stopError}; 未释放引擎所有权,禁止硬杀`
            : `本地图片服务未在 ${shutdownWaitMs}ms 内完成退出,已保留进程与引擎锁,禁止硬杀`;
        }
        return;
      }
      if (target) target.kill();
      if (child === target) child = null;
      state.running = false;
      state.setupStage = "idle";
      state.setupMessage = undefined;
      await reclaimOrphanSidecarPort();
    })();
    stopInFlight = operation.finally(() => {
      stopInFlight = null;
    });
    return stopInFlight;
  }

  async function downloadModel(modelName: string): Promise<{ accepted: boolean; message: string }> {
    if (state.downloadStatus[modelName] === "downloading") {
      return { accepted: false, message: "该模型正在下载中" };
    }
    const paths = getPaths();
    if (!fs.existsSync(paths.pythonExecutable)) {
      return { accepted: false, message: "共享 Python 3.12 未安装" };
    }
    const profileDir = path.join(paths.pythonRuntimeDir, "profiles", "image-gen");
    fs.mkdirSync(profileDir, { recursive: true });
    state.downloadStatus[modelName] = "downloading";
    state.downloadProgress[modelName] = 0;
    try {
      const downloader = spawnProcess(
        paths.pythonExecutable,
        [
          "-m", "image_gen.download_model",
          "--model", modelName,
          "--progress", path.join(profileDir, "download-progress.json"),
        ],
        { cwd: deps.backendRoot, env: buildEnv(), stdio: ["ignore", "ignore", "ignore"] },
      );
      downloader.on("exit", () => {
        refreshDownloadState();
        void scanModelInventory();
      });
      return { accepted: true, message: "模型下载已开始" };
    } catch (error) {
      state.downloadStatus[modelName] = "error";
      state.downloadError[modelName] = error instanceof Error ? error.message : String(error);
      return { accepted: false, message: "模型下载启动失败" };
    }
  }

  function setActiveModel(modelName: string): boolean {
    const known: readonly ImageGenModelId[] = ["flux2-klein-9b", "krea2-turbo", "qwen-image-edit-2511", "z-image-turbo", "comfyui-bridge"];
    if (!known.includes(modelName as ImageGenModelId)) return false;
    state.activeModel = modelName as ImageGenModelId;
    persistActiveModel(state.activeModel as ImageGenModelId);
    return true;
  }

  // 08-19 模型目录规范:兜底新家 <storageBase>/model/imagegen;旧兜底 <storageBase>/python/models/image-gen
  // (生产路径 main.ts 注入 TTS 共享缓存,此处兜底仅在无注入时生效);旧兜底在场且新家
  // 不存在时一次性整目录迁移(同卷 rename;失败回退旧目录)。
  function getModelCacheDir(): string {
    const configured = deps.modelCacheDir?.();
    if (configured && path.isAbsolute(configured)) return configured;
    const paths = getPaths();
    const home = path.join(paths.storageBasePath, "model", "imagegen");
    const legacy = path.join(paths.pythonRuntimeDir, "models", "image-gen");
    try {
      if (fs.existsSync(legacy) && !fs.existsSync(home)) {
        try {
          fs.mkdirSync(path.dirname(home), { recursive: true });
          fs.renameSync(legacy, home);
        } catch {
          // 迁移失败(权限/跨卷):回退旧目录,不阻断功能
        }
      }
    } catch {
      // 探测失败:按新家走
    }
    return fs.existsSync(legacy) && !fs.existsSync(home) ? legacy : home;
  }

  function activeModelDownloaded(): boolean {
    return state.models.some(
      (model) =>
        model.modelName === state.activeModel &&
        model.downloaded === true &&
        model.smallPiecesReady !== false,
    );
  }

  function lifecycleStatus(): ImageGenRuntimeStatusV1 {
    const pythonAvailable = fs.existsSync(getPaths().pythonExecutable);
    // 08-31 修复:当前模型大件已删(用户换引擎)时自动回退到第一个就绪
    // 引擎——Krea2 就绪但 activeModel 还指着已删的 FLUX.2,总览永远
    // 橙胶囊「需准备」(用户实弹反馈)
    if (!activeModelDownloaded()) {
      const fallback = state.models.find(
        (m) => m.downloaded === true && m.smallPiecesReady !== false,
      );
      if (fallback && fallback.modelName !== state.activeModel) {
        state.activeModel = fallback.modelName as ImageGenModelId;
        process.emitWarning(
          `[image-gen] active model not downloaded, auto-fallback to ${fallback.modelName}`,
          { code: "IMAGE_GEN_ACTIVE_MODEL_FALLBACK" },
        );
      }
    }
    const modelDownloaded = activeModelDownloaded();
    // 就绪口径对齐视觉审核(VLM)区块:Python+模型大件在=ready,与本地服务
    // 是否正在运行无关(服务由「准备运行时」/生图流程按需拉起)。旧口径把
    // 服务未跑算 needs-runtime,导致模型明明就绪设置页却显示「需准备」。
    const stateValue: ImageGenRuntimeStatusV1["state"] = !pythonAvailable
      ? "blocked"
      : !modelDownloaded
        ? "needs-runtime"
        : "ready";
    return {
      schemaVersion: 1,
      state: stateValue,
      activeModel: state.activeModel as ImageGenModelId,
      modelCacheDir: getModelCacheDir(),
      modelDownloaded,
      pythonAvailable,
      ...(state.setupMessage ? { message: state.setupMessage } : {}),
    };
  }

  async function probeLifecycle(): Promise<ImageGenRuntimeStatusV1> {
    await scanModelInventory();
    return lifecycleStatus();
  }

  async function prepareLifecycle(): Promise<ImageGenRuntimeStatusV1> {
    await setup();
    // 失败退避期不再每次 prepare 都拉真 python 扫 inventory(风暴第二来源:
    // 1Hz prepare × 30s inventory = 数百并发生图进程);仅在服务就绪或首扫时刷新
    if (state.setupStage === "ready" || state.models.length === 0) {
      await scanModelInventory();
    }
    return lifecycleStatus();
  }

  async function rollbackLifecycle(): Promise<ImageGenRuntimeStatusV1> {
    await stop();
    return lifecycleStatus();
  }

  function status(): ImageGenRuntimeStatus {
    refreshDownloadState();
    return { ...state, downloadStatus: { ...state.downloadStatus }, downloadProgress: { ...state.downloadProgress }, downloadError: { ...state.downloadError } };
  }

  return {
    status,
    setup,
    stop,
    scanModelInventory,
    downloadModel,
    setActiveModel,
    getModelCacheDir,
    getControlToken,
    probeLifecycle,
    prepareLifecycle,
    rollbackLifecycle,
    get baseUrl() {
      return LOCAL_IMAGE_BASE_URL;
    },
    get lastUpdatedAt() {
      return now();
    },
  };
}

export type ImageGenRuntimeController = ReturnType<typeof createImageGenRuntimeController>;
