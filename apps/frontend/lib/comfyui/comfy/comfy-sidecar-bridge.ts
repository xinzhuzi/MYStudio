// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

// ComfyUI 生态迁移(09-08)集成适配器:渲染层直连本地生图 sidecar 的
// /comfy/* 路由(流 A 后端),把 B 流 ComfyEngineClient 与 D 流
// ComfyWorkflowLibraryTransport 的契约形状翻译过去——零 preload 改动,
// fetch 全部走 127.0.0.1:17595 + 装机随机令牌(0924 起,取用见
// local-image-token;照 run-uncloth.ts 直连先例)。
//
// 纯映射函数(mapEngineStatus/mapJob 等)全部导出,适配器测试直接覆盖
// 字段对照;HTTP 行为(错误大白话/两步删除/keep-both 重试)用 fetch mock 测。

import type {
  ComfyCatalogEntry,
  ComfyDoctorReport,
  ComfyEngineAckReply,
  ComfyEngineClient,
  ComfyEngineJob,
  ComfyEngineJobKind,
  ComfyEngineJobReport,
  ComfyEngineJobStage,
  ComfyEngineLifecycleState,
  ComfyEnginePathsStatus,
  ComfyEngineStartJobReply,
  ComfyEngineStatus,
  ComfyEngineUpdateCheckReply,
  ComfyPathsUpdate,
  ComfyPathsValidation,
  ComfyPluginInfo,
  ComfyPluginState,
  ComfyPluginUsageReply,
  ComfySnapshotEntry,
  ComfyBridgeWritebacksReply,
  ComfyBridgeActionsReply,
  ComfyMySyncReply,
} from "@/types/comfy-engine";
import {
  getLocalImageToken,
  invalidateLocalImageToken,
} from "@/lib/ai/local-image-token";
import type {
  ComfyWorkflowDeleteScan,
  ComfyWorkflowImportConflictMode,
  ComfyWorkflowImportFile,
  ComfyWorkflowImportFileResult,
  ComfyWorkflowLibraryFolder,
  ComfyWorkflowLibraryTransport,
  ComfyWorkflowLibraryTree,
} from "@/lib/comfyui/comfy/comfy-workflow-library";

const COMFY_SIDECAR_BASE_URL = "http://127.0.0.1:17595";
const DEFAULT_TIMEOUT_MS = 15_000;
/** 引擎冷启动 job(torch 加载最长 2 分钟,HEALTH_TIMEOUT_S=120)的轮询上限。 */
const START_JOB_TIMEOUT_MS = 150_000;
const START_JOB_POLL_INTERVAL_MS = 1_000;
/** 重启 job 的轮询上限(1230 评审建议 3):重启在冷启动的健康等待之前,还要走停旧与两段退出宽限
 *  (30 秒以上),沿用启动的预算会在慢机器上先报超时、后端随后其实成功。 */
const RESTART_JOB_TIMEOUT_MS = START_JOB_TIMEOUT_MS + 60_000;
/** keep-both 冲突改名的重试轮数上限(名 2、名 3 …,超过视为异常)。 */
const IMPORT_RENAME_MAX_ROUNDS = 20;
/** 空文件夹占位文件(sidecar 工作流库无文件夹概念,用 .keep.json 标记目录)。 */
const FOLDER_MARKER_FILENAME = ".keep.json";

// ---------------------------------------------------------------------------
// 环境判定与共享 fetch helper
// ---------------------------------------------------------------------------

/**
 * Electron 渲染层判定:preload 桥之外的自包含判法(既有代码用 window.imageStorage
 * 等桥存在性,这里取 navigator.userAgent,避免耦合特定桥)。jsdom/网页模式为
 * false——契约入口据此保持 undefined,测试继续走注入 mock。
 */
export function isElectronRenderer(): boolean {
  return (
    typeof navigator !== "undefined" && navigator.userAgent.includes("Electron")
  );
}

interface ComfySidecarRequestOptions {
  body?: unknown;
  query?: Record<string, string>;
  timeoutMs?: number;
}

/**
 * sidecar 探活门禁(09-08 打包 smoke 修复):挂载期/启动提醒的 comfy 探测若在
 * sidecar 未运行时盲发 fetch,Chromium 会在渲染层记 network 级错误日志(ERR_
 * CONNECTION_REFUSED),装机 smoke 判红——既有设置行探测全走 preload 桥(IPC)
 * 从不产生此问题,comfy 直连 HTTP 是异类。故先经 window.imageGenRuntime
 * (IPC,主进程视角)确认 sidecar 在跑才发真请求;没跑直接抛大白话指引,
 * 零网络尝试。TTL 缓存避免每次调用都打 IPC。
 */
type ComfySidecarLivenessProbe = () => Promise<boolean>;
let livenessProbeOverride: ComfySidecarLivenessProbe | null = null;
let livenessCache: { at: number; up: boolean } | null = null;
const LIVENESS_TTL_MS = 3_000;

/**
 * sidecar 未在驾的统一指路文案(10-29 T9/G8):本文件探活门禁抛出的错误与
 * 设置页(McpSettingsTab)保存失败 catch 展示的指引同源共用这一常量——
 * 单一真源,两处永不漂移。按钮名与本地配置页真实按钮(PluginSettingsTab
 * 「按优先级准备基础运行时」)逐字对齐(10-29 问题#4:旧文案「准备运行时」
 * 无此按钮,用户照指引找不到入口)。
 */
export const SIDECAR_DOWN_GUIDANCE =
  "本地生图服务未运行:请在 设置→本地配置 点击『按优先级准备基础运行时』";

/**
 * sidecar 未在驾类错误判定(探活 false 抛 SIDECAR_DOWN_GUIDANCE / 探活过但
 * 连接失败两族):消费方(设置页保存 catch)据此换算成同源指路文案。
 */
export function isSidecarDownError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message === SIDECAR_DOWN_GUIDANCE ||
      error.message.startsWith("无法连接本地生图服务"))
  );
}

/** 测试注入位(jsdom 无 imageGenRuntime 桥,单测直控门禁语义)。 */
export function setComfySidecarLivenessProbeForTests(
  probe: ComfySidecarLivenessProbe | null,
): void {
  livenessProbeOverride = probe;
  livenessCache = null;
}

async function sidecarLikelyUp(): Promise<boolean> {
  if (livenessProbeOverride) {
    try {
      return await livenessProbeOverride();
    } catch {
      return false;
    }
  }
  if (livenessCache && Date.now() - livenessCache.at < LIVENESS_TTL_MS)
    return livenessCache.up;
  let up = false;
  try {
    const bridge = (
      window as {
        imageGenRuntime?: { status?: () => Promise<{ running?: boolean }> };
      }
    ).imageGenRuntime;
    if (bridge?.status) up = Boolean((await bridge.status())?.running);
  } catch {
    up = false;
  }
  livenessCache = { at: Date.now(), up };
  return up;
}

/** sidecar 统一 JSON 请求:探活门禁 + Bearer 令牌 + 超时 + 错误翻译成大白话。 */
/** sidecar HTTP 非 2xx 的类型化错误(带状态码)。
 *
 * 1104 终态兜底:404=job 已随 sidecar 换代蒸发(job 注册表是进程内存态,
 * App/生图服务重启即清)——确定性终态,消费方(引擎设置轮询等)应立即收摊
 * 并给重试指引,不当网络抖动重试。 */
export class ComfySidecarHttpError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ComfySidecarHttpError";
    this.status = status;
  }
}

export async function comfySidecarRequest<T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  options: ComfySidecarRequestOptions = {},
): Promise<T> {
  if (!(await sidecarLikelyUp())) {
    // sidecar 未运行:不发 fetch(避免渲染层网络错误日志),直接大白话指路。
    throw new Error(SIDECAR_DOWN_GUIDANCE);
  }
  const url = new URL(`${COMFY_SIDECAR_BASE_URL}${path}`);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    url.searchParams.set(key, value);
  }
  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method,
      headers: {
        ...(options.body !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
        Authorization: `Bearer ${await getLocalImageToken()}`,
      },
      ...(options.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch (error) {
    if (
      error instanceof DOMException &&
      (error.name === "TimeoutError" || error.name === "AbortError")
    ) {
      throw new Error("本地生图服务响应超时,请稍后重试");
    }
    throw new Error(
      "无法连接本地生图服务,请先在 设置→本地配置 完成「准备运行时」后重试",
    );
  }
  // 1103 403 自愈:令牌陈旧(装机循环/sidecar 换代)→失效重取,重试一次;仍 403 才报错
  if (response.status === 403) {
    invalidateLocalImageToken();
    const retryToken = await getLocalImageToken();
    if (retryToken) {
      try {
        response = await fetch(url.toString(), {
          method,
          headers: {
            ...(options.body !== undefined
              ? { "Content-Type": "application/json" }
              : {}),
            Authorization: `Bearer ${retryToken}`,
          },
          ...(options.body !== undefined
            ? { body: JSON.stringify(options.body) }
            : {}),
          signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
        });
      } catch {
        /* 重试网络失败走下面的统一错误口径 */
      }
    }
  }
  const json = (await response.json().catch(() => null)) as
    (T & { error?: { message?: string } }) | null;
  if (!response.ok) {
    throw new ComfySidecarHttpError(
      json?.error?.message || `请求失败(HTTP ${response.status})`,
      response.status,
    );
  }
  if (!json) {
    throw new Error("本地生图服务应答格式异常");
  }
  return json;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// sidecar 原始形状(A 流:engine_manager.jobs / status / plugin_manager)
// ---------------------------------------------------------------------------

export interface SidecarJobReply {
  id?: string;
  kind?: string;
  status?: string; // running | complete | error
  progress?: number;
  step?: string;
  message?: string | null;
  error?: string | null;
  result?: Record<string, unknown> | null;
  tail?: string[];
}

interface SidecarEngineStatusReply {
  installed?: boolean;
  version?: string | null;
  latest?: string | null;
  state?: string; // not_installed | installing | updating | resetting | running | stopped | unhealthy(1227)
  torch?: string | null; // 引擎 venv 的 PyTorch 版本(装时入账)
  launchArgs?: string | null; // 09-10 Desktop 化:命令行整串(后端旧 dict 已读侧迁移)
  envVars?: Record<string, string> | null;
  portConflictPolicy?: "auto-shift" | "fail" | null;
  allowLanListen?: boolean | null; // 1029 二次收口:--listen 0.0.0.0 显式授权开关(老侧车无此键)
  running?: boolean;
  port?: number | null;
  modelsDir?: string | null;
  defaultModelsDir?: string | null;
  pluginCount?: number;
  updateAvailable?: boolean;
  aheadBy?: number | null;
  lastCheckAt?: number | null;
  nodeCount?: number | null;
  needsSetup?: boolean;
  message?: string | null;
  unhealthyReason?: string | null; // 1227:仅 state=unhealthy 时非空(稳定短码)
  queueState?: string | null; // 1230 R4:仅 state=unhealthy 时为 empty|busy|unknown(引擎 /queue 读数)
  installDir?: string | null;
}

interface SidecarPluginRow {
  id?: string;
  name?: string | null;
  desc?: string | null;
  license?: string | null;
  state?: string;
  version?: string | null;
  /** 台账 pip 依赖名或 requirements 实单(09-10 富化:后端两种形态都给) */
  deps?: Record<string, string> | string[];
  nodeCount?: number | null;
  dirExists?: boolean;
  /** 09-10 富化:作者=本地 git;GitHub 星标(后台缓存补,拉不到 null 前端整行不显示);
      downloads 已退役(09-10 晚裁定),留可选键兼容旧 sidecar 回包;
      latestVersion=GitHub 最新 tag/短 sha,state 可 updatable(版本落后) */
  author?: string | null;
  stars?: number | null;
  downloads?: number | null;
  latestVersion?: string | null;
  repo?: string | null;
  /** 台账安装来源(pip=venv 直装运行时组件,前端据此给 ComfyUI-Manager 更新钮;
      09-19 根修:此前漏传,生产环境 pip 行的更新钮永远不出现,只有 mock 里有) */
  source?: ComfyPluginInfo["source"];
  /** 目录里没有 .git(10-19 M4:后端盘探产出;前端置灰更新钮,旧 sidecar 不传=不置灰) */
  gitless?: boolean | null;
}

interface SidecarCatalogReply {
  curated?: Array<Record<string, unknown>>;
  registry?: Array<Record<string, unknown>>;
}

interface SidecarDoctorReply {
  missing?: Array<{ plugin?: string; message?: string }>;
  drifted?: Array<{
    plugin?: string;
    package?: string;
    recorded?: string;
    actual?: string;
    message?: string;
  }>;
  orphan?: Array<{ plugin?: string; message?: string }>;
}

// ---------------------------------------------------------------------------
// 纯映射:引擎状态(A status → B ComfyEngineStatus)
// ---------------------------------------------------------------------------

/**
 * 状态机映射:A 的后端生命周期(not_installed/installing/updating/resetting/
 * running/stopped/unhealthy)→ B 的渲染层生命周期。B 的「更新中」由 activeJob 胶囊表达,
 * lifecycle 只区分装没装;needsSetup(源码目录残留=装了一半)仅在未安装时有意义。
 * 1227:unhealthy(在跑但不健康)同归 ready——装是装好的;它与「没在跑」的区别走
 * unhealthyReason(非空=不健康),serviceRunning 两者都是 false。
 */
export function mapEngineStatus(
  raw: SidecarEngineStatusReply,
): ComfyEngineStatus {
  const installed = raw.installed === true;
  let state: ComfyEngineLifecycleState;
  switch (raw.state) {
    case "installing":
      state = "installing";
      break;
    case "not_installed":
      state = raw.needsSetup === true ? "needs-setup" : "not-installed";
      break;
    case "updating":
    case "resetting":
    case "running":
    case "stopped":
    case "unhealthy":
      state = "ready";
      break;
    default:
      state = "error";
  }
  return {
    installed,
    version: raw.version ?? null,
    latest: raw.latest ?? null,
    state,
    port: raw.port ?? null,
    modelsDir: raw.modelsDir ?? null,
    defaultModelsDir: raw.defaultModelsDir ?? null,
    serviceRunning: raw.running === true,
    pluginCount: typeof raw.pluginCount === "number" ? raw.pluginCount : 0,
    updateAvailable: raw.updateAvailable === true,
    aheadBy: typeof raw.aheadBy === "number" ? raw.aheadBy : null,
    lastCheckAt: typeof raw.lastCheckAt === "number" ? raw.lastCheckAt : null,
    message: raw.message ?? null,
    installDir: raw.installDir ?? null,
    torch: raw.torch ?? null,
    launchArgs: typeof raw.launchArgs === "string" ? raw.launchArgs : null,
    envVars:
      raw.envVars &&
      typeof raw.envVars === "object" &&
      !Array.isArray(raw.envVars)
        ? (Object.fromEntries(
            Object.entries(raw.envVars as Record<string, unknown>).map(
              ([key, value]) => [key, String(value)],
            ),
          ) as Record<string, string>)
        : null,
    portConflictPolicy:
      raw.portConflictPolicy === "fail"
        ? "fail"
        : raw.portConflictPolicy === "auto-shift"
          ? "auto-shift"
          : null,
    allowLanListen: raw.allowLanListen === true,
    // 1227:只认后端的 unhealthy 态;缺原因码给兜底短码(仍标出不健康,不回落成「没在跑」)
    unhealthyReason: raw.state === "unhealthy" ? raw.unhealthyReason || "unknown" : null,
    // 1230 R4:队列读数同样只认 unhealthy 态;认不出的值/缺键=空(界面按「读不到」处理,保守)
    queueState:
      raw.state === "unhealthy"
        ? ((["empty", "busy", "unknown"] as const).find((value) => value === raw.queueState) ?? null)
        : null,
  };
}

// ---------------------------------------------------------------------------
// 纯映射:任务(A jobs → B ComfyEngineJob)
// ---------------------------------------------------------------------------

/** A 的 job kind → B 的任务枚举(engine-start 由 startEngine 内部轮询,不外露)。 */
const JOB_KIND_MAP: Record<string, ComfyEngineJobKind> = {
  "engine-install": "install",
  "engine-update": "update",
  "engine-reset": "reset",
  "plugin-install": "plugin-install",
  "plugin-update": "plugin-update",
  "plugin-uninstall": "plugin-remove",
  // B 契约没有 start 任务枚举;此映射仅为兜底(公共 getJob 不会收到 start job)。
  "engine-start": "install",
};

/** A 的 step → B 的阶段枚举(对不上的一律 null,B 容忍 null)。 */
const JOB_STAGE_MAP: Record<string, ComfyEngineJobStage> = {
  "git-clone": "download",
  venv: "dependencies",
  "pip-torch": "dependencies",
  "pip-requirements": "dependencies",
  "pip-core": "dependencies",
  "pip-plugins": "dependencies",
  pip: "dependencies",
  requirements: "dependencies",
  layout: "finalize",
  snapshot: "snapshot",
  fetch: "pull",
  checkout: "pull",
  pull: "pull",
  restart: "restart",
  verify: "verify",
  acquire: "clone",
  clone: "clone",
  recheck: "recheck",
  "wipe-venv": "clean",
  clean: "clean",
  rebuild: "rebuild",
};

function mapJobReport(job: SidecarJobReply): ComfyEngineJobReport | null {
  const result = job.result;
  if (!result || typeof result !== "object") return null;
  if (job.kind === "engine-update") {
    const nodeCountAfter = toNumber(result.nodeCount) ?? 0;
    const nodeDelta = toNumber(result.nodeDelta) ?? 0;
    const issues = Array.isArray(result.pluginIssues)
      ? result.pluginIssues
          .map((item) => String((item as { plugin?: unknown })?.plugin ?? ""))
          .filter(Boolean)
      : [];
    const pluginTotal = toNumber(result.pluginCount) ?? issues.length;
    return {
      kind: "update",
      previousVersion: String(result.oldVersion ?? ""),
      newVersion: String(result.newVersion ?? ""),
      nodeCountBefore: Math.max(0, nodeCountAfter - nodeDelta),
      nodeCountAfter,
      incompatiblePlugins: issues,
      compatiblePlugins: Math.max(0, pluginTotal - issues.length),
    };
  }
  if (job.kind === "plugin-install") {
    return {
      kind: "plugin-install",
      pluginId: String(result.plugin ?? ""),
      addedNodeCount: toNumber(result.addedNodes) ?? 0,
    };
  }
  return { kind: "generic", message: String(result.message ?? "操作完成") };
}

export function mapJob(raw: SidecarJobReply): ComfyEngineJob {
  const failed = raw.status === "error";
  return {
    jobId: String(raw.id ?? ""),
    kind: JOB_KIND_MAP[raw.kind ?? ""] ?? "install",
    state:
      raw.status === "complete" ? "succeeded" : failed ? "failed" : "running",
    progress: typeof raw.progress === "number" ? raw.progress : null,
    stage: JOB_STAGE_MAP[raw.step ?? ""] ?? null,
    message: failed
      ? (raw.error ?? raw.message ?? null)
      : (raw.message ?? null),
    report: raw.status === "complete" ? mapJobReport(raw) : null,
  };
}

function toNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

// ---------------------------------------------------------------------------
// 纯映射:插件/目录/体检(plugin_manager 返回形状 → B 契约)
// ---------------------------------------------------------------------------

export function mapPluginRow(raw: SidecarPluginRow): ComfyPluginInfo {
  // deps 两种形态:台账 pip 依赖(对象,取键)或 requirements 实单(数组)
  const deps = Array.isArray(raw.deps)
    ? [...raw.deps]
    : raw.deps && typeof raw.deps === "object"
      ? Object.keys(raw.deps)
      : [];
  const state: ComfyPluginState =
    raw.dirExists === false
      ? "install-failed"
      : raw.state === "updatable"
        ? "updatable"
        : "installed";
  return {
    id: String(raw.id ?? ""),
    name: raw.name || String(raw.id ?? ""),
    description: raw.desc ?? "",
    license: raw.license || "未标明",
    state,
    version: raw.version ?? null,
    latestVersion: raw.latestVersion ?? null,
    deps: deps.sort(),
    author: raw.author ?? null,
    downloads: raw.downloads ?? null,
    stars: raw.stars ?? null,
    category: null,
    nodeCount: raw.nodeCount ?? null,
    source: raw.source,
    repo: raw.repo ?? null,
    gitless: raw.gitless ?? null,
  };
}

function mapCatalogEntry(
  raw: Record<string, unknown>,
  source: "curated" | "registry",
): ComfyCatalogEntry {
  const installed = raw.installed === true;
  return {
    id: String(raw.id ?? ""),
    name: String(raw.name ?? raw.id ?? ""),
    description: String(raw.desc ?? raw.desc_zh ?? ""),
    license:
      (raw.verified_license as string | undefined) ||
      (raw.license as string | null) ||
      "未标明",
    author: (raw.author as string | null) ?? null,
    downloads: (raw.downloads as number | null) ?? null,
    category: (raw.category as string | null) ?? null,
    installedState: installed ? "installed" : null,
    ref: String(raw.id ?? ""),
    source,
    repo: (raw.repo as string | null) ?? null,
  };
}

export function mapCatalogReply(raw: SidecarCatalogReply): ComfyCatalogEntry[] {
  // 09-09 初始加载落地:同一包在策展与 Registry 都会出现(如 rgthree),
  // 按目录条目 id 去重,策展优先(license 已人工核验,信息更可信)。
  const seen = new Set<string>();
  const entries: ComfyCatalogEntry[] = [];
  for (const entry of [
    ...(raw.curated ?? []).map((item) => mapCatalogEntry(item, "curated")),
    ...(raw.registry ?? []).map((item) => mapCatalogEntry(item, "registry")),
  ]) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    entries.push(entry);
  }
  return entries;
}

export function mapDoctorReport(raw: SidecarDoctorReply): ComfyDoctorReport {
  return {
    missing: (raw.missing ?? []).map(
      (item) => `${item.plugin ?? "未知插件"}:${item.message ?? "缺失"}`,
    ),
    drifted: (raw.drifted ?? []).map(
      (item) =>
        `${item.plugin ?? "?"} 的 ${item.package ?? "?"} 账本 ${item.recorded ?? "?"} → 实际 ${item.actual ?? "?"}`,
    ),
    orphan: (raw.orphan ?? []).map(
      (item) => `${item.plugin ?? "未知目录"}:${item.message ?? "孤儿目录"}`,
    ),
  };
}

// ---------------------------------------------------------------------------
// 引擎 client(HTTP 实现,逐方法对接 A 路由)
// ---------------------------------------------------------------------------

/** 等待 sidecar job 到终态(start/uninstall 这类 ack 语义的方法用)。 */
export async function pollJobUntilTerminal(
  jobId: string,
  timeoutMs: number,
  intervalMs: number,
  onUpdate?: (job: SidecarJobReply) => void,
  maxConsecutiveErrors = 1,
  mode?: "local" | "remote",
): Promise<SidecarJobReply> {
  const deadline = Date.now() + timeoutMs;
  let consecutiveErrors = 0;
  for (;;) {
    try {
      const job = await comfySidecarRequest<SidecarJobReply>(
        "GET",
        `/comfy/jobs/${encodeURIComponent(jobId)}${mode ? `?mode=${mode}` : ""}`,
        { timeoutMs: 10_000 },
      );
      consecutiveErrors = 0;
      onUpdate?.(job);
      if (job.status !== "running") return job;
    } catch (error) {
      consecutiveErrors += 1;
      if (consecutiveErrors >= maxConsecutiveErrors) throw error;
    }
    if (Date.now() >= deadline) {
      throw new Error("等待任务完成超时,请稍后到 设置→本地配置 查看状态");
    }
    await sleep(intervalMs);
  }
}

/** job 终态 → ack 语义(成功 accepted / 失败带大白话)。 */
function settleAckJob(
  job: SidecarJobReply,
  fallbackMessage: string,
): ComfyEngineAckReply {
  if (job.status === "complete") return { accepted: true };
  return {
    accepted: false,
    message: job.error ?? job.message ?? fallbackMessage,
  };
}

/** 1128 二期 R4-反馈(design §9.2.4):动作结果环条目——宿主随 storyboards
 *  推送附带「最近动作结果」,画布 2s 轮询同端点读取归因到发起节点。 */
export type BridgeLastAction = {
  kind: string;
  ok: boolean;
  message: string;
  at: number;
  /** 对号键=回执所归那次提交的 note(F-2,1202 晚整改;D-7):宿主环项原样透传动作 note,经动作结果环
   *  回显画布,画布侧据此把回执对回自己那一次提交。note 按动作分:
   *  付费动作 generate-director-plan / generate-storyboard-table / generate-images-force=补充要求(可空);
   *  open-shot-video=镜号;view-doc / edit-doc=环节键;h3-start=档位(480p / 960p);
   *  set-h3-audio-ref-drive / set-h3-prompt-extend=1 / 0 / 空;单镜动作面(1120 引擎单镜详情):open-shot-image /
   *  generate-shot-image=镜号,keyframe-extract=镜号|single|<秒> 或 镜号|uniform|<帧数>,
   *  set-audio-mix=镜号|取值;storyboard-review / stage-doc-save / workbench-save /
   *  workbench-export=暂存编号;workbench-open=开层编号;final-video-open=请求编号;
   *  generate-images / generate-images-stop / h3-stop / extract-assets 等不带 note。
   *  拒绝原因走 message 不走 note;没带 note 的动作回执不带 note。 */
  note?: string;
  originProjectId?: string;
  originEpisodeId?: string;
};

/** 1210 第五期第二段(WP-3):单镜详情音频区的三个可选行内字段(宿主 getShotAudioFields 现算;缺键=画布读作未知态)。 */
export type BridgeShotAudioFields = { voiceBound?: boolean; sfxBound?: boolean; queueAction?: "retry" | "cancel" };

/** 1210 第五期第二段(WP-3):「章节音频」面板现态块——宿主 5 秒 tick 随快照推送下发(字段照任务
 *  design §3.6 第 4 步;全部有界、不带任何路径:bindings 没有 source、候选没有 filePath、参考曲没有读址)。
 *  三个 phase 的取值照三个编排器的状态类型(panels/studio 的 bgm-batch / bgm-score / bgm-cover;
 *  lib 层不 import 它们,按字面量写)。 */
export type BridgeAudioPanelState = {
  manifestReady: boolean;
  revision: number | null;
  status: string;
  error: string | null;
  busy: boolean;
  bindings: Array<{
    role: string; bindingId: string; sourceDurationUs: number; sourceStartUs: number; chapterStartUs: number;
    durationUs: number; volume: number; fadeInUs: number; fadeOutUs: number; envelopeGain: number;
    ducking: { enabled: boolean; reductionDb: number; attackUs: number; releaseUs: number };
  }>;
  generating: { mode: "single" | "score" | "render-by-score" | "batch"; message: string } | null;
  batch: {
    phase: "idle" | "generating" | "selecting" | "error";
    total: number;
    done: number;
    candidates: Array<{ index: number; filename: string; durationSeconds: number | null; seed: number }>;
  };
  score: { phase: "idle" | "scoring" | "editing" | "rendering" | "error"; abcText: string | null; error: string | null };
  cover: {
    phase: "idle" | "loading-assets" | "ready" | "generating" | "done" | "error";
    assets: Array<{ id: string; name: string }>;
    selectedAssetId: string | null;
    error: string | null;
  };
  defaults: { style: string; lyrics: string };
};

/** pushBridgeStoryboards 的 lastActions 扩参调用面。共享接口件
 *  ComfyEngineClient(types/comfy-engine.ts)的 pushBridgeStoryboards 仍是 4 参,第 5 个
 *  lastActions 靠本别名补(别名今天仍有用)——类型面经本门面放宽(structural:可选尾参
 *  不破坏原 4 参签名),消费方以 as 转入,零改共享件。 */
export type StoryboardsPushWithLastActions = {
  pushBridgeStoryboards(
    shots: Array<{ id: string; label: string; episodeId?: string; videoReady?: boolean; imageReady?: boolean; humanApproved?: boolean } & BridgeShotAudioFields>,
    currentEpisodeId?: string,
    queue?: Array<{ index: number; status: string; progress: number }>,
    originProjectId?: string,
    lastActions?: BridgeLastAction[],
    /** 1210 第五期第二段(WP-3):「章节音频」面板现态块;实现只在真值时才往请求体带键(同 lastActions 的写法)。 */
    audio?: BridgeAudioPanelState | null,
    /** 1214(1204 详设 X2):当前章章名(画布侧栏章节徽章显示章名);实现只在非空时才往请求体带键,空=不带(侧栏回落代号)。 */
    currentEpisodeTitle?: string,
  ): Promise<boolean>;
};

export function createHttpComfyEngineClient(): ComfyEngineClient {
  return {
    async getEngineStatus() {
      return mapEngineStatus(
        await comfySidecarRequest<SidecarEngineStatusReply>(
          "GET",
          "/comfy/engine/status",
        ),
      );
    },
    async installEngine(): Promise<ComfyEngineStartJobReply> {
      return comfySidecarRequest<ComfyEngineStartJobReply>(
        "POST",
        "/comfy/engine/install",
      );
    },
    async startEngine(): Promise<ComfyEngineAckReply> {
      const { jobId } = await comfySidecarRequest<ComfyEngineStartJobReply>(
        "POST",
        "/comfy/engine/start",
      );
      try {
        // 冷启动走 job(health 轮询最长 2 分钟):ack 语义等待终态,期间 UI 保持启动中。
        const job = await pollJobUntilTerminal(
          jobId,
          START_JOB_TIMEOUT_MS,
          START_JOB_POLL_INTERVAL_MS,
        );
        return settleAckJob(job, "服务启动失败");
      } catch (error) {
        return {
          accepted: false,
          message: error instanceof Error ? error.message : "服务启动失败",
        };
      }
    },
    async restartEngine(): Promise<ComfyEngineAckReply> {
      // 1230 R4:与 startEngine 同款——后端 job(停旧+启动,冷启动含 torch 加载),轮询到终态
      const { jobId } = await comfySidecarRequest<ComfyEngineStartJobReply>(
        "POST",
        "/comfy/engine/restart",
      );
      try {
        const job = await pollJobUntilTerminal(
          jobId,
          RESTART_JOB_TIMEOUT_MS,
          START_JOB_POLL_INTERVAL_MS,
        );
        return settleAckJob(job, "引擎重启失败,请查看日志后重试");
      } catch (error) {
        return {
          accepted: false,
          message: error instanceof Error ? error.message : "引擎重启失败,请查看日志后重试",
        };
      }
    },
    async stopEngine(): Promise<ComfyEngineAckReply> {
      // 1217:停止可能先认领一台没被接管的自家引擎(端口探活 + 进程枚举 + 身份复核 +
      // 发信等退出),最坏半分钟量级;超时太短会让界面误报「服务停止失败」而引擎其实
      // 已被停掉。给足 45 秒。
      const raw = await comfySidecarRequest<{
        running?: boolean;
        stopped?: boolean;
      }>("POST", "/comfy/engine/stop", { timeoutMs: 45_000 });
      if (raw.running) {
        return {
          accepted: false,
          message: "停止指令已下发,但引擎进程仍在运行(可能被外部接管)",
        };
      }
      return { accepted: true };
    },
    async checkUpdate(): Promise<ComfyEngineUpdateCheckReply> {
      const raw = await comfySidecarRequest<{
        current?: string | null;
        latest?: string | null;
        updateAvailable?: boolean;
        checkedAt?: number;
        error?: string | null;
      }>("POST", "/comfy/engine/update-check", { timeoutMs: 30_000 });
      if (raw.error) throw new Error(raw.error);
      return {
        current: raw.current ?? null,
        latest: raw.latest ?? null,
        updateAvailable: raw.updateAvailable === true,
        checkedAt: raw.checkedAt ?? Date.now(),
      };
    },
    async updateEngine(): Promise<ComfyEngineStartJobReply> {
      return comfySidecarRequest<ComfyEngineStartJobReply>(
        "POST",
        "/comfy/engine/update",
      );
    },
    async rollbackUpdate(snapshotId?: string): Promise<ComfyEngineAckReply> {
      try {
        const raw = await comfySidecarRequest<{ rolledBackTo?: string }>(
          "POST",
          "/comfy/engine/rollback",
          {
            ...(snapshotId ? { body: { snapshotId } } : {}),
          },
        );
        return {
          accepted: true,
          message: raw.rolledBackTo
            ? `已回滚到快照 ${raw.rolledBackTo}`
            : "已回滚",
        };
      } catch (error) {
        return {
          accepted: false,
          message: error instanceof Error ? error.message : "回滚失败",
        };
      }
    },
    async resetEngine(): Promise<ComfyEngineStartJobReply> {
      return comfySidecarRequest<ComfyEngineStartJobReply>(
        "POST",
        "/comfy/engine/reset",
      );
    },
    async getJob(jobId: string): Promise<ComfyEngineJob> {
      return mapJob(
        await comfySidecarRequest<SidecarJobReply>(
          "GET",
          `/comfy/jobs/${encodeURIComponent(jobId)}`,
        ),
      );
    },
    async setModelsDir(path: string): Promise<ComfyEngineAckReply> {
      // 失败(非法路径/引擎未装)由 sidecar 抛 EngineOpError → 这里转异常给 hook toast。
      await comfySidecarRequest("POST", "/comfy/engine/config", {
        body: { modelsDir: path },
      });
      return { accepted: true };
    },
    async getPaths(): Promise<ComfyEnginePathsStatus> {
      return comfySidecarRequest<ComfyEnginePathsStatus>("GET", "/comfy/paths");
    },
    async validatePaths(
      update: ComfyPathsUpdate,
    ): Promise<ComfyPathsValidation> {
      const raw = await comfySidecarRequest<Record<string, unknown>>(
        "POST",
        "/comfy/paths/validate",
        { body: update },
      );
      return {
        ok: raw.ok === true,
        errors: (raw.errors ?? {}) as ComfyPathsValidation["errors"],
        warnings: (raw.warnings ?? {}) as ComfyPathsValidation["warnings"],
      };
    },
    async setPaths(update: ComfyPathsUpdate): Promise<ComfyEnginePathsStatus> {
      // 已安装时 sidecar 抛「请走迁移」,由组件捕获并转确认弹窗
      return comfySidecarRequest<ComfyEnginePathsStatus>(
        "POST",
        "/comfy/paths/set",
        { body: update },
      );
    },
    async migratePaths(
      update: ComfyPathsUpdate & { startAfter?: boolean },
    ): Promise<ComfyEngineStartJobReply> {
      const raw = await comfySidecarRequest<{ jobId?: string }>(
        "POST",
        "/comfy/paths/migrate",
        { body: update },
      );
      return { jobId: String(raw.jobId ?? "") };
    },
    async setIODirs(update: {
      inputDir?: string;
      outputDir?: string;
    }): Promise<ComfyEnginePathsStatus> {
      // 引擎运行中 sidecar 抛「请先停止引擎」,由组件按钮禁用+错误捕获兜底
      return comfySidecarRequest<ComfyEnginePathsStatus>(
        "POST",
        "/comfy/paths/io",
        { body: update },
      );
    },
    async cleanOrphans(): Promise<{ removed: string[]; message?: string }> {
      const raw = await comfySidecarRequest<{
        removed?: string[];
        message?: string;
      }>("POST", "/comfy/plugins/clean-orphans");
      return {
        removed: Array.isArray(raw.removed) ? raw.removed : [],
        message: raw.message,
      };
    },

    async listSnapshots(): Promise<ComfySnapshotEntry[]> {
      const raw = await comfySidecarRequest<unknown[]>(
        "GET",
        "/comfy/engine/snapshots",
      );
      return (Array.isArray(raw) ? raw : []).map((item) => {
        const row = (item ?? {}) as Record<string, unknown>;
        return {
          id: String(row.id ?? ""),
          createdAt: Number(row.createdAt ?? 0),
          reason: String(row.reason ?? ""),
          version: row.version == null ? null : String(row.version),
          full: row.full === true,
        };
      });
    },

    async listModels(): Promise<{
      modelsDir: string;
      groups: Array<{
        category: string;
        files: Array<{ name: string; sizeBytes: number }>;
      }>;
      totalBytes: number;
    } | null> {
      try {
        return await comfySidecarRequest("GET", "/comfy/engine/models");
      } catch {
        return null; // 侧车缺席/失败不阻塞模型页(空态占位)
      }
    },

    async setLaunchConfig(config: {
      argsString?: string;
      envVars?: Record<string, string>;
      portConflictPolicy?: "auto-shift" | "fail";
      allowLanListen?: boolean;
    }): Promise<ComfyEngineAckReply> {
      // 引擎运行中此保存会触发同步重启(stop 15s+健康等待 120s),超时须盖过重启窗口(深审 W1)
      return comfySidecarRequest<ComfyEngineAckReply>(
        "POST",
        "/comfy/engine/config",
        {
          body: config,
          timeoutMs: 180_000,
        },
      );
    },
    async getBridgeWritebacks(
      cursor: number,
      projectId?: string | null,
    ): Promise<ComfyBridgeWritebacksReply | null> {
      try {
        return await comfySidecarRequest<ComfyBridgeWritebacksReply>(
          "GET",
          "/comfy/bridge/writebacks",
          {
            query: {
              cursor: String(cursor),
              include_image: "1",
              // 1225:不属于本项目的回写只取元数据——渲染层只会保留不导入,整箱载荷一并取回会把渲染进程撑爆
              ...(projectId ? { project: projectId } : {}),
            },
          },
        );
      } catch {
        return null; // 轮询面:失败静默(sidecar 未起=无回写,不算错误)
      }
    },
    async ackBridgeWritebacks(
      upTo: number,
      ids?: number[],
    ): Promise<number | null> {
      if (
        !Array.isArray(ids) ||
        ids.some((id) => !Number.isSafeInteger(id) || id <= 0 || id > upTo)
      )
        return null;
      try {
        const raw = await comfySidecarRequest<{
          deleted?: number;
          ackMode?: string;
        }>("POST", "/comfy/bridge/writebacks/ack", {
          // Never send upTo: an old sidecar would interpret it cumulatively.
          body: { ids },
        });
        return raw.ackMode === "exact" &&
          typeof raw.deleted === "number" &&
          Number.isSafeInteger(raw.deleted) &&
          raw.deleted >= 0
          ? raw.deleted
          : null;
      } catch {
        return null; // ack 失败不致命:下次轮询重消费(落账幂等由 checkpointRef 保证)
      }
    },
    async pushBridgeStoryboards(
      shots: Array<{
        id: string;
        label: string;
        episodeId?: string;
        videoReady?: boolean;
        imageReady?: boolean;
        humanApproved?: boolean;
      } & BridgeShotAudioFields>,
      currentEpisodeId?: string,
      queue?: Array<{ index: number; status: string; progress: number }>,
      originProjectId?: string,
      lastActions?: BridgeLastAction[],
      audio?: BridgeAudioPanelState | null,
      currentEpisodeTitle?: string,
    ): Promise<boolean> {
      try {
        await comfySidecarRequest<{ updatedAt?: number }>(
          "POST",
          "/comfy/bridge/storyboards",
          {
            body: {
              shots,
              ...(currentEpisodeId ? { currentEpisodeId } : {}),
              ...(currentEpisodeTitle ? { currentEpisodeTitle } : {}),
              ...(queue && queue.length > 0 ? { queue } : {}),
              ...(originProjectId ? { originProjectId } : {}),
              ...(lastActions && lastActions.length > 0 ? { lastActions } : {}),
              ...(audio ? { audio } : {}),
            },
          },
        );
        return true;
      } catch {
        return false; // 推送面:失败静默(下一 tick 重推)
      }
    },
    async getBridgeActions(
      cursor: number,
    ): Promise<ComfyBridgeActionsReply | null> {
      try {
        return await comfySidecarRequest<ComfyBridgeActionsReply>(
          "GET",
          `/comfy/bridge/actions?cursor=${cursor}`,
        );
      } catch {
        return null; // 通道缺席(旧 sidecar)=静默,动作按钮不可用
      }
    },
    async ackBridgeActions(
      upTo: number,
      queueId?: string,
      ids?: number[],
    ): Promise<number | null> {
      if (
        !queueId ||
        !Array.isArray(ids) ||
        ids.some((id) => !Number.isSafeInteger(id) || id <= 0 || id > upTo)
      )
        return null;
      try {
        const raw = await comfySidecarRequest<{
          deleted?: number;
          ackMode?: string;
        }>("POST", "/comfy/bridge/actions/ack", {
          body: { queueId, ids },
        });
        return raw.ackMode === "exact" &&
          typeof raw.deleted === "number" &&
          Number.isSafeInteger(raw.deleted) &&
          raw.deleted >= 0
          ? raw.deleted
          : null;
      } catch {
        return null;
      }
    },
    async uploadBridgeReference(
      name: string,
      imageB64: string,
    ): Promise<{ accepted: boolean; name?: string } | null> {
      try {
        const raw = await comfySidecarRequest<{
          accepted?: boolean;
          name?: string;
        }>("POST", "/comfy/bridge/reference", {
          body: { name, imageB64 },
          timeoutMs: 60_000,
        });
        return { accepted: raw.accepted === true, name: raw.name };
      } catch {
        return null;
      }
    },
    async syncMyNodes(): Promise<ComfyMySyncReply | null> {
      try {
        return await comfySidecarRequest<ComfyMySyncReply>(
          "POST",
          "/comfy/my/sync",
        );
      } catch (error) {
        return {
          copied: 0,
          restartRequired: false,
          ...(error instanceof Error ? {} : {}),
        };
      }
    },

    async listPlugins(): Promise<ComfyPluginInfo[]> {
      const raw = await comfySidecarRequest<{ plugins?: SidecarPluginRow[] }>(
        "GET",
        "/comfy/plugins",
      );
      return (raw.plugins ?? []).map(mapPluginRow);
    },
    async searchCatalog(query: string): Promise<ComfyCatalogEntry[]> {
      const raw = await comfySidecarRequest<SidecarCatalogReply>(
        "GET",
        "/comfy/catalog/search",
        {
          query: { q: query },
        },
      );
      return mapCatalogReply(raw);
    },
    async installPlugin(source, ref): Promise<ComfyEngineStartJobReply> {
      return comfySidecarRequest<ComfyEngineStartJobReply>(
        "POST",
        "/comfy/plugins/install",
        {
          body: { source, ref },
        },
      );
    },
    async updatePlugin(id: string): Promise<ComfyEngineStartJobReply> {
      return comfySidecarRequest<ComfyEngineStartJobReply>(
        "POST",
        `/comfy/plugins/${encodeURIComponent(id)}/update`,
      );
    },
    async uninstallPlugin(id: string): Promise<ComfyEngineAckReply> {
      // 引用扫描(getPluginUsage)已由 UI 前置完成,这里带 confirm 直接执行;
      // 卸载是 job(删目录+依赖计数+重启验证),轮询到终态再回 ack。
      try {
        const { jobId } = await comfySidecarRequest<ComfyEngineStartJobReply>(
          "DELETE",
          `/comfy/plugins/${encodeURIComponent(id)}`,
          { query: { confirm: "true" } },
        );
        const job = await pollJobUntilTerminal(
          jobId,
          START_JOB_TIMEOUT_MS,
          START_JOB_POLL_INTERVAL_MS,
        );
        return settleAckJob(job, "插件卸载失败");
      } catch (error) {
        return {
          accepted: false,
          message: error instanceof Error ? error.message : "插件卸载失败",
        };
      }
    },
    async getPluginUsage(id: string): Promise<ComfyPluginUsageReply> {
      const raw = await comfySidecarRequest<{
        referencedBy?: Array<{ workflow?: string; usedTypes?: string[] }>;
      }>("GET", `/comfy/plugins/${encodeURIComponent(id)}/references`);
      return {
        workflows: (raw.referencedBy ?? []).map((item) => ({
          id: String(item.workflow ?? ""),
          name: workflowDisplayName(String(item.workflow ?? "")),
        })),
      };
    },
    async doctor(): Promise<ComfyDoctorReport> {
      return mapDoctorReport(
        await comfySidecarRequest<SidecarDoctorReply>(
          "GET",
          "/comfy/plugins/doctor",
        ),
      );
    },
  };
}

// ---------------------------------------------------------------------------
// 工作流库 transport(HTTP 实现,对接 A 的 /comfy/workflows*)
// ---------------------------------------------------------------------------

interface SidecarWorkflowEntry {
  id?: string;
  name?: string;
  nodeCount?: number;
  missingNodes?: string[] | null;
  missingPlugins?: string[] | null;
  invalidJson?: boolean;
  sizeBytes?: number;
}

function workflowDisplayName(id: string): string {
  const last = id.split("/").pop() ?? id;
  return last.replace(/\.json$/i, "");
}

function parentDirOf(id: string): string | null {
  const index = id.lastIndexOf("/");
  return index > 0 ? id.slice(0, index) : null;
}

function isFolderMarker(id: string): boolean {
  return (
    id === FOLDER_MARKER_FILENAME || id.endsWith(`/${FOLDER_MARKER_FILENAME}`)
  );
}

/** A 的扁平路径列表 → D 的树(文件夹从路径段推导;.keep.json 占位只留文件夹)。 */
export function mapWorkflowTree(
  entries: SidecarWorkflowEntry[],
): ComfyWorkflowLibraryTree {
  const folders = new Map<string, ComfyWorkflowLibraryFolder>();
  const ensureFolder = (dirPath: string) => {
    const segments = dirPath.split("/");
    for (let depth = 1; depth <= segments.length; depth += 1) {
      const id = segments.slice(0, depth).join("/");
      if (!folders.has(id)) {
        folders.set(id, {
          id,
          name: segments[depth - 1] ?? id,
          parentId: depth > 1 ? segments.slice(0, depth - 1).join("/") : null,
        });
      }
    }
  };
  const workflows: ComfyWorkflowLibraryTree["workflows"] = [];
  for (const entry of entries) {
    const id = String(entry.id ?? "");
    if (!id) continue;
    const folderId = parentDirOf(id);
    if (folderId) ensureFolder(folderId);
    if (isFolderMarker(id)) continue; // 文件夹占位:只为让空目录在树里可见
    workflows.push({
      id,
      name: entry.name || workflowDisplayName(id),
      folderId,
      nodeCount: entry.nodeCount ?? 0,
      // 引擎未跑时 A 给 null(未知),不误报缺失 → 空数组。
      missingClassTypes: entry.missingNodes ?? [],
      updatedAt: 0,
    });
  }
  return { folders: [...folders.values()], workflows };
}

async function fetchRawWorkflowEntries(): Promise<SidecarWorkflowEntry[]> {
  const raw = await comfySidecarRequest<{ workflows?: SidecarWorkflowEntry[] }>(
    "GET",
    "/comfy/workflows",
  );
  return raw.workflows ?? [];
}

function validateFolderName(name: string): void {
  const trimmed = name.trim();
  if (
    !trimmed ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..")
  ) {
    throw new Error("文件夹名不能为空,也不能包含路径分隔符");
  }
}

/** 把 D 的导入三模式翻译到 A 的 {files, overwrite}:skip=false / overwrite=true /
 * keep-both=先 false,冲突者改名「名 2」重试(与 mock 语义一致)。 */
async function importWithMode(
  files: ComfyWorkflowImportFile[],
  mode: ComfyWorkflowImportConflictMode,
): Promise<ComfyWorkflowImportFileResult[]> {
  // 逐文件预检 JSON(A 的导入对坏 JSON 整批拒绝;坏文件单独标失败,好文件照走)。
  const sentToOriginal = new Map<string, string>();
  const pending: Array<{
    original: string;
    sentName: string;
    content: string;
    renamedTo?: string;
  }> = [];
  const results: ComfyWorkflowImportFileResult[] = [];
  for (const file of files) {
    try {
      JSON.parse(file.content);
    } catch {
      results.push({
        name: file.name,
        status: "failed",
        error: "文件不是有效 JSON",
      });
      continue;
    }
    const sentName = /\.json$/i.test(file.name)
      ? file.name
      : `${file.name}.json`;
    sentToOriginal.set(sentName, file.name);
    pending.push({ original: file.name, sentName, content: file.content });
  }

  const overwrite = mode === "overwrite";
  /** keep-both 的逐文件改名计数(每个冲突文件独立地从「名 2」试起)。 */
  const retryCounters = new Map<string, number>();
  // A 端单请求只处理前 50 个文件(超出静默截断):分批发送——09-10 实弹
  // 78 流迁移只入库 50、余 27 被误标失败,即此坑
  const IMPORT_BATCH_MAX = 50;
  while (pending.length > 0) {
    const batch = pending.splice(0, IMPORT_BATCH_MAX);
    const reply = await comfySidecarRequest<{
      imported?: string[];
      skipped?: string[];
    }>("POST", "/comfy/workflows/import", {
      body: {
        files: batch.map((item) => ({
          name: item.sentName,
          content: item.content,
        })),
        overwrite,
      },
    });
    const importedSet = new Set(reply.imported ?? []);
    const skippedSet = new Set(reply.skipped ?? []);
    const next: typeof pending = [];
    for (const item of batch) {
      if (importedSet.has(item.sentName)) {
        const name = sentToOriginal.get(item.sentName) ?? item.original;
        if (item.renamedTo) {
          results.push({
            name,
            status: "renamed",
            id: item.sentName,
            renamedTo: item.renamedTo,
          });
        } else {
          results.push({ name, status: "imported", id: item.sentName });
        }
        continue;
      }
      const retryCount = (retryCounters.get(item.original) ?? 0) + 1;
      if (
        mode === "keep-both" &&
        skippedSet.has(item.sentName) &&
        retryCount <= IMPORT_RENAME_MAX_ROUNDS
      ) {
        // keep-both:同名冲突 → 该文件独立改「名 2」「名 3」…重试。
        retryCounters.set(item.original, retryCount);
        const base = item.sentName.replace(/\.json$/i, "");
        const renamed = `${base} ${retryCount + 1}.json`;
        sentToOriginal.set(renamed, item.original);
        next.push({
          original: item.original,
          sentName: renamed,
          content: item.content,
          renamedTo: renamed.replace(/\.json$/i, ""),
        });
        continue;
      }
      if (skippedSet.has(item.sentName)) {
        results.push({
          name: item.original,
          status: "skipped",
          reason: "conflict",
        });
        continue;
      }
      // 既没 imported 也没 skipped:应答异常,按失败兜底。
      results.push({
        name: item.original,
        status: "failed",
        error: "导入应答异常",
      });
    }
    pending.unshift(...next); // keep-both 改名重试回队首
  }
  return results;
}

export function createHttpComfyWorkflowLibraryTransport(): ComfyWorkflowLibraryTransport {
  return {
    async list(): Promise<ComfyWorkflowLibraryTree> {
      return mapWorkflowTree(await fetchRawWorkflowEntries());
    },
    async content(id: string): Promise<string> {
      const raw = await comfySidecarRequest<{ content?: string }>(
        "GET",
        `/comfy/workflows/${encodeURIComponent(id)}/content`,
      );
      return raw.content ?? "";
    },
    importFiles: (files, mode) => importWithMode(files, mode),
    async renameWorkflow(id, name) {
      try {
        await comfySidecarRequest(
          "POST",
          `/comfy/workflows/${encodeURIComponent(id)}/rename`,
          {
            body: { name },
          },
        );
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : "重命名失败",
        };
      }
    },
    async moveWorkflow(id, folderId) {
      try {
        await comfySidecarRequest(
          "POST",
          `/comfy/workflows/${encodeURIComponent(id)}/move`,
          {
            body: { to: folderId ?? "" },
          },
        );
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : "移动失败",
        };
      }
    },
    /** 删除第一步:引用扫描(A 的 delete 不带 confirm 即只扫描,含备份前的插件引用清单)。 */
    async scanDeleteReferences(id): Promise<ComfyWorkflowDeleteScan> {
      const raw = await comfySidecarRequest<{
        pluginsUsed?: string[];
        nodeTypes?: string[];
      }>("POST", `/comfy/workflows/${encodeURIComponent(id)}/delete`, {
        body: {},
      });
      return {
        references: (raw.pluginsUsed ?? []).map((plugin) => ({
          kind: "plugin",
          name: plugin,
        })),
      };
    },
    /** 删除第二步:二次确认后执行(sidecar 做快照备份)。 */
    async deleteWorkflow(id) {
      try {
        const raw = await comfySidecarRequest<{ deleted?: boolean }>(
          "POST",
          `/comfy/workflows/${encodeURIComponent(id)}/delete`,
          { body: { confirm: true } },
        );
        if (raw.deleted !== true) return { ok: false, error: "删除未执行" };
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : "删除失败",
        };
      }
    },
    /** 空文件夹持久化:A 的库没有文件夹实体,导入 .keep.json 占位让目录可见。 */
    async createFolder(name, parentId): Promise<ComfyWorkflowLibraryFolder> {
      validateFolderName(name);
      const trimmed = name.trim();
      const dir = parentId ? `${parentId}/${trimmed}` : trimmed;
      await comfySidecarRequest("POST", "/comfy/workflows/import", {
        body: {
          files: [{ name: `${dir}/${FOLDER_MARKER_FILENAME}`, content: "{}" }],
          overwrite: true,
        },
      });
      return { id: dir, name: trimmed, parentId };
    },
    async renameFolder(id, name) {
      validateFolderName(name);
      const trimmed = name.trim();
      const entries = await fetchRawWorkflowEntries();
      const prefix = `${id}/`;
      for (const entry of entries) {
        const entryId = String(entry.id ?? "");
        if (!entryId.startsWith(prefix)) continue;
        const rest = entryId.slice(prefix.length);
        const newDir = rest.includes("/")
          ? `${trimmed}/${rest.slice(0, rest.lastIndexOf("/"))}`
          : trimmed;
        try {
          await comfySidecarRequest(
            "POST",
            `/comfy/workflows/${encodeURIComponent(entryId)}/move`,
            {
              body: { to: newDir },
            },
          );
        } catch (error) {
          return {
            ok: false,
            error: error instanceof Error ? error.message : "文件夹重命名失败",
          };
        }
      }
      return { ok: true };
    },
    async deleteFolder(id) {
      const entries = await fetchRawWorkflowEntries();
      const prefix = `${id}/`;
      for (const entry of entries) {
        const entryId = String(entry.id ?? "");
        if (!entryId.startsWith(prefix)) continue;
        try {
          await comfySidecarRequest(
            "POST",
            `/comfy/workflows/${encodeURIComponent(entryId)}/delete`,
            {
              body: { confirm: true },
            },
          );
        } catch (error) {
          return {
            ok: false,
            error: error instanceof Error ? error.message : "文件夹删除失败",
          };
        }
      }
      return { ok: true };
    },
    /** object_info 摘要(引擎未跑时 sidecar 给 null → 空数组,与 mock 行为一致)。 */
    async listAvailableClassTypes(): Promise<string[]> {
      const raw = await comfySidecarRequest<{ classTypes?: string[] | null }>(
        "GET",
        "/comfy/engine/object-info",
      );
      return raw.classTypes ?? [];
    },
  };
}

// ── 远程引擎地址(10-29 D1 终裁:设置页配 URL,任务发远端 MYStudio 的 ComfyUI+产物回流)──
// 设置位真源=App 家 comfyui/remote-engine.json(全局机器级);sidecar 端点
// GET/POST /comfy/engine/remote(见 backend engine_manager.set_remote_engine)。

export interface ComfyRemoteEngineStatus {
  /** 设置页配置值;null=未配置(本机发现)。 */
  url: string | null;
  /** 当前生效 base(设置>env>manifest 端口>17598)。 */
  effective: string;
  source: "settings" | "env" | "managed" | "fallback";
}

export async function getRemoteEngine(): Promise<ComfyRemoteEngineStatus> {
  return comfySidecarRequest<ComfyRemoteEngineStatus>(
    "GET",
    "/comfy/engine/remote",
  );
}

let remoteEngineWrites = 0;
let remoteEngineWriteVersion = 0;

export function getRemoteEngineWriteState(): { version: number; pending: boolean } {
  return { version: remoteEngineWriteVersion, pending: remoteEngineWrites > 0 };
}

export async function setRemoteEngine(
  url: string,
): Promise<{ url: string | null; cleared: boolean }> {
  remoteEngineWrites += 1;
  remoteEngineWriteVersion += 1;
  try {
    return await comfySidecarRequest<{ url: string | null; cleared: boolean }>(
      "POST",
      "/comfy/engine/remote",
      { body: { url } },
    );
  } finally {
    remoteEngineWrites -= 1;
    remoteEngineWriteVersion += 1;
  }
}

// GET /comfy/engine/probe?url=…(11-02「测试连接」):引擎探活走 sidecar 服务端代理——
// 渲染层 CSP connect-src 不放行 http+局域网 IP,直连 fetch 恒被拦(T17 成功分支
// 因此从未真正可达);url 缺省=当前生效引擎。
export interface ComfyEngineProbe {
  /** true=引擎应答 system_stats。 */
  ok: boolean;
  /** 实际探测的 base。 */
  url: string;
  comfyui_version?: string | null;
  device?: string | null;
  error?: string;
}

export async function probeEngineUrl(url?: string): Promise<ComfyEngineProbe> {
  const suffix = url ? `?url=${encodeURIComponent(url)}` : "";
  return comfySidecarRequest<ComfyEngineProbe>(
    "GET",
    `/comfy/engine/probe${suffix}`,
  );
}

// ── SSH 远端连接(11-03-sidecar-ssh-module R4/R5):四请求全走本地 sidecar
// (127.0.0.1:17595 同源无 CSP 面,照 remote-engine 范式);sidecar 端点见
// backend remote_ssh 三件 + server.py /comfy/ssh/* 四路由。形状逐键对齐后端
// `SSHService.status()/test_connection()` 与 `config.save_config()` 实装。 ──

/**
 * GET /comfy/ssh/status 回执(=backend remote_ssh/service.py status())。
 * available=false 即 needs-runtime 态(paramiko 惰性导入失败,C3):
 * UI 据此提示去 Python 运行环境页配置,不阻塞 sidecar。
 */
export interface ComfySshStatus {
  /** paramiko 已装;false=依赖未装(needs-runtime,C3 fail-open)。 */
  available: boolean;
  /** host 非空=已配置(ssh-remote.json 在位)。 */
  configured: boolean;
  connected: boolean;
  host: string;
  user: string;
  /** SSHServer banner(连接后才有)。 */
  serverVersion: string | null;
  lastError: string | null;
  tunnelEnabled: boolean;
  tunnelActive: boolean;
  tunnelLocalPort: number | null;
  /** epoch 秒(time.time();null=从未刷新)。 */
  tokenRefreshedAt: number | null;
}

/** POST /comfy/ssh/config 保存体(R1 config.py 五字段;tokenConfigPaths 后端自管不入 UI)。 */
export interface ComfySshConfigInput {
  host: string;
  port: number;
  user: string;
  keyPath: string;
  tunnelEnabled: boolean;
  /** SSH 密码(可选;空=走密钥认证)。status 回执永不回显此字段(安全)。 */
  password?: string;
}

/** 保存回执 = save_config 返回的完整落盘配置(草稿回显真源,host 空时后端已预填)。 */
export interface ComfySshConfigReply extends ComfySshConfigInput {
  tunnelLocalPort: number;
  tokenConfigPaths: string[];
}

/** POST /comfy/ssh/test 令牌读取分项(peek_remote_token:len 掩码,内容永不回显)。 */
export interface ComfySshTokenPeek {
  ok: boolean;
  length: number | null;
  source: string | null;
}

/**
 * POST /comfy/ssh/test 回执四件(R4):登录用户(user)/ 服务器版本(banner)/
 * 令牌读取结果(token,len 掩码)/ 隧道探活(tunnel)。失败态带 reason:
 * needs-runtime | not-configured | disconnected + message。
 */
export interface ComfySshTestReply {
  ok: boolean;
  reason?: "needs-runtime" | "not-configured" | "disconnected" | string;
  message?: string;
  host?: string;
  user?: string;
  serverVersion?: string | null;
  token?: ComfySshTokenPeek | null;
  tunnel?: { active: boolean; localPort: number | null } | null;
}

/** POST /comfy/ssh/token-refresh 回执(R2 `refresh_remote_token()`;失败无附加详情,ok 即全部)。 */
export interface ComfySshTokenRefreshReply {
  ok: boolean;
  tokenRefreshedAt: number | null;
}

export type ComfyRemoteEngineQueueJob = {
  promptId?: unknown;
  state?: unknown;
  number?: unknown;
  summary?: unknown;
};

export type ComfyRemoteEngineQueueReply = {
  ok?: boolean;
  reason?: string;
  detail?: string;
  error?: string;
  jobs?: ComfyRemoteEngineQueueJob[];
};

export async function getComfyRemoteEngineQueue(): Promise<ComfyRemoteEngineQueueReply> {
  return comfySidecarRequest<ComfyRemoteEngineQueueReply>("GET", "/comfy/bridge/engine-queue");
}

export async function abandonComfyRemoteEngineQueue(promptIds: string[]): Promise<ComfyRemoteEngineQueueReply> {
  return comfySidecarRequest<ComfyRemoteEngineQueueReply>("DELETE", "/comfy/bridge/engine-queue", {
    body: { promptIds: [...promptIds] },
  });
}

export async function getComfySshStatus(): Promise<ComfySshStatus> {
  return comfySidecarRequest<ComfySshStatus>("GET", "/comfy/ssh/status");
}

export async function setComfySshConfig(
  config: ComfySshConfigInput,
): Promise<ComfySshConfigReply> {
  return comfySidecarRequest<ComfySshConfigReply>("POST", "/comfy/ssh/config", {
    body: config,
  });
}

export async function testComfySshConnection(): Promise<ComfySshTestReply> {
  return comfySidecarRequest<ComfySshTestReply>("POST", "/comfy/ssh/test");
}

export interface SshPluginSyncReply {
  comfyuiSynced: boolean;
  installed: string[];
  updated: string[];
  pipInstalled: string[];
  engineRestarted: boolean;
  errors: string[];
  notes: string[];
}

/**
 * @deprecated 1104 引擎同步中心(R4):UI 入口已撤,换 getEngineSyncManifest +
 * syncEngine;后端 /comfy/ssh/sync-plugins 端点保留兼容,此函数仅遗存。
 */
export async function syncSshPlugins(): Promise<SshPluginSyncReply> {
  return comfySidecarRequest<SshPluginSyncReply>(
    "POST",
    "/comfy/ssh/sync-plugins",
    { timeoutMs: 330_000 },
  );
}

// ── 引擎同步中心(11-04 engine-sync R2/R3):单真源清单 + 逐项同步 + 重启 ──
// GET /comfy/ssh/engine-sync-manifest(读 engine-sync.json+扫 Mac custom_nodes
// +SSH 读 Win custom_nodes);POST /comfy/ssh/sync-engine(并集 Q1+强制对齐
// Q6);POST /comfy/ssh/restart-engine(结果弹窗[重启引擎],schtasks EngineDurable)。

/** 清单条目四态(R2):both=两侧都有 / mac-only=Mac 侧有(本机仓或清单声明——手动
 * 条目双侧均无也归此态,可见可勾选,同步按 URL clone)且 Win 缺(需 clone) /
 * win-only=Win 独有(跳过) / skip=my-nodes(Q2)。 */
export type EngineSyncItemStatus = "both" | "mac-only" | "win-only" | "skip";

export interface EngineSyncManifestItem {
  /** 包名(目录名);"ComfyUI"=引擎本体条目(恒首行)。 */
  name: string;
  /** origin url(单真源 engine-sync.json;win-only 遗存件为空串)。 */
  url: string;
  /** Mac 侧 HEAD(null=Mac 本机无此包);UI 显前 8 字。 */
  macHead: string | null;
  /** Win 侧 HEAD(null=Win 缺);UI 显前 8 字。 */
  winHead: string | null;
  /** Win 侧版本(1122 用户令:面板要展示版本)——git describe 最近 tag 剥前导
   *  v(引擎 0.45.2);无 tag 插件回退短 sha(HEAD 前 7 位);null=Win 缺/不可读。 */
  winVersion: string | null;
  status: EngineSyncItemStatus;
}

export interface EngineSyncManifest {
  items: EngineSyncManifestItem[];
}

/** 同步回执条目动作:1104 用户裁定「Windows 从 GitHub 拉最新,不 SSH 推 Mac
 *  HEAD」——pulled=Win 已有件 git pull --ff-only 拉最新 / cloned=Win 缺件新装 /
 *  skipped=跳过(win-only 保留/my-nodes)/ failed=失败。 */
export type EngineSyncAction = "pulled" | "cloned" | "skipped" | "failed";

export interface EngineSyncResultItem {
  name: string;
  type: "engine" | "plugin";
  macHead: string | null;
  winHead: string | null;
  /** 同步后 Win 侧版本(拉最新后落点;failed/timeout 恒 null)。 */
  winVersion?: string | null;
  action: EngineSyncAction;
  /** true=验证过(Windows 侧目录在+HEAD 可读;1104 裁定不比 Mac HEAD)。 */
  verified: boolean;
  error: string | null;
  /** pip install 失败(⚠️ 不阻断,C8);null=无依赖失败。 */
  pipError?: string | null;
}

export interface EngineSyncResult {
  items: EngineSyncResultItem[];
}

export async function getEngineSyncManifest(): Promise<EngineSyncManifest> {
  // 清单要逐件 SSH 读 Win HEAD(数十件),给足超时
  return comfySidecarRequest<EngineSyncManifest>(
    "GET",
    "/comfy/ssh/engine-sync-manifest",
    { timeoutMs: 120_000 },
  );
}

/** 1107 自愈可见化:Win 引擎插件加载健康图(引擎日志挂件+挂因 / deps-install 欠账)。 */
export interface EnginePluginHealth {
  plugins: Record<string, { loaded: boolean; cause: string }>;
  loadedCount: number;
  failedCount: number;
  depsFailures: Record<string, string[]>;
  probedAt: string;
  error?: string;
}

export async function getEnginePluginHealth(): Promise<EnginePluginHealth> {
  // SSH 读引擎日志尾段+deps-install 尾段,给足超时
  return comfySidecarRequest<EnginePluginHealth>(
    "GET",
    "/comfy/ssh/engine-plugin-health",
    { timeoutMs: 90_000 },
  );
}

/** 整体超时 30min(Q3;1104 修正 10→30min,41 件全量 clone 需要时间):前端
 *  逐件单发时持全局预算——每件 POST 带剩余秒数(timeoutS),预算耗尽后不再
 *  发新件,30min 上限跨批次生效。 */
export const ENGINE_SYNC_OVERALL_TIMEOUT_MS = 30 * 60 * 1000;

export async function syncEngine(
  items: string[],
  timeoutS?: number,
): Promise<EngineSyncResult> {
  // 后端整体 30min 超时;timeoutS=本件剩余预算(整体上限跨批次的关键),
  // HTTP 超时=预算+30s 余量(缺省 30min+30s)
  return comfySidecarRequest<EngineSyncResult>(
    "POST",
    "/comfy/ssh/sync-engine",
    {
      body: timeoutS !== undefined ? { items, timeoutS } : { items },
      timeoutMs: timeoutS !== undefined ? timeoutS * 1000 + 30_000 : 1_830_000,
    },
  );
}

/** 重启 Windows 引擎。后端先停后起并轮询就绪(最长 120s),队列非空时拒绝;超时须盖住冷启动。 */
export type RemoteEngineRestartReply = {
  ok: boolean;
  restarted?: boolean;
  reason?: string;
  detail?: string;
  output?: string;
};

export async function restartRemoteEngine(): Promise<RemoteEngineRestartReply> {
  return comfySidecarRequest<RemoteEngineRestartReply>("POST", "/comfy/ssh/restart-engine", { timeoutMs: 240_000 });
}

export type RemoteMystudioActionReply = {
  ok: boolean;
  alreadyRunning?: boolean;
  appRunning?: boolean;
  engineReady?: boolean;
  engineRestarted?: boolean;
  appWasRunning?: boolean;
  engineWasRunning?: boolean;
  output?: string;
};

export async function launchRemoteMystudio(): Promise<RemoteMystudioActionReply> {
  return comfySidecarRequest("POST", "/comfy/ssh/launch-mystudio", { timeoutMs: 90_000 });
}

export async function shutdownRemoteMystudio(): Promise<RemoteMystudioActionReply> {
  return comfySidecarRequest("POST", "/comfy/ssh/shutdown-mystudio", { timeoutMs: 130_000 });
}

export type TorchUpgradeChannel = "cu128" | "cu130" | "cu132";
export type TorchUpgradeMode = "local" | "remote";

export interface EngineTorchInfo {
  current: {
    torch: string | null;
    torchvision: string | null;
    torchaudio?: string | null;
    cuda: string | null;
    updatedAt: string | null;
    via: string | null;
    source?: "system_stats" | "venv-probe" | "ledger";
  } | null;
  errors?: string[];
  busy: boolean;
  live: boolean;
  hostMatched: boolean;
  jobId: string | null;
  allowedTargets: string[];
  pinnedTarget: string;
  /** torch 版本 → 配套 torchvision/torchaudio 版本映射(1107:点前渲染三件套「当前→目标」对照) */
  tvMap?: Record<string, string>;
  taMap?: Record<string, string>;
  mode: "local" | "remote";
}

export async function getEngineTorchInfo(
  mode: TorchUpgradeMode,
): Promise<EngineTorchInfo> {
  return comfySidecarRequest<EngineTorchInfo>(
    "GET",
    `/comfy/ssh/torch-info?mode=${mode}`,
    { timeoutMs: 30_000 },
  );
}

export async function startEngineTorchUpgrade(
  target: string,
  channel: TorchUpgradeChannel,
  mode: TorchUpgradeMode,
): Promise<{ jobId: string }> {
  return comfySidecarRequest<{ jobId: string }>(
    "POST",
    "/comfy/ssh/upgrade-torch",
    {
      body: { target, channel, mode },
    },
  );
}

export async function refreshComfySshToken(): Promise<ComfySshTokenRefreshReply> {
  return comfySidecarRequest<ComfySshTokenRefreshReply>(
    "POST",
    "/comfy/ssh/token-refresh",
  );
}
