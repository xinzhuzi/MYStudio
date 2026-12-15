// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 预看成片宿主件(1201 第三期 R8/T4;主会话 1202 当场裁定;归档 prd R8/design §8.6)。
 *
 * 链路:画布节点「打开预看成片」(stage-node 本地动作)→ stage-ui/final-video.js 发桥动作
 * final-video-open(note=requestId)→ ComfyCanvasStudio.handlerFor → IPC
 * comfy-workbench:bridge-action(main-workbench-chapter 按 kind 分发到本件)→ 本件:
 *   1. 三源并集只读解析版本清单(main-final-video-pure;不写 exports/、不写 job 记录、
 *      不写存盘)→ 当前版+上一版;
 *   2. 开独立媒体桥会话:第二个 MediaBridgeServer 实例(main.ts 构造,经 bind 注入——
 *      不开在 workbenchChapterMedia 上,免被 attachWorkbenchMediaSession「再开即吊销」
 *      连坐;本件不造模块级单例);白名单只登记解析出的 1–2 件成片,绝不登记目录;
 *   3. 能力 URL(Range 206,画布 webview 跨源 <video> 可拖进度条)连同显示名/mtime/size
 *      推进 sidecar 内存独立槽(POST /comfy/bridge/final-video),页面按身份+requestId
 *      取件后在统一壳内原生 video 播放。
 * 每次打开先吊销上一个 final-video 会话(同时只有一个活的);App 退出随 dispose 收口。
 * 读不到成片/任何失败=推失败暂存 {failed:{message}}(照第四期 openFailed 先例),画布
 * 浮层即时报可读失败,不静默、不让页面白等到超时。
 *
 * 本件零 Electron import(装配面在 main.ts),fetch/存盘读口可注入——编排面可单测
 * (main-final-video.test.ts 用真 MediaBridgeServer 端到端跑)。
 *
 * 预读(1215 预看成片首开提速,桥 AC-3):点「预看成片」时主进程同步读一遍整份工作流存盘
 * (真机剖析:主线程忙约 320 毫秒),「点击→可播」因此压不住 800 毫秒线。存盘读取层带全量
 * 校验,不在本件改;这里把这次读挪到点击之前——进画布后宿主发 final-video-prewarm 预读一遍
 * (prewarmFinalVideo),结果连同「按章读会碰到的文件」各自的编号、大小、修改时间与状态变更时间留在内存;点击时只
 * 重取这些文件的同一组读数(顺带核一眼还读不读得了),逐字相同=存盘没动过,直接用预读结果。
 */
import fs from "node:fs";
import path from "node:path";
import type { MediaBridgeServer } from "@rendering/plugins/remotion/media-bridge/media-bridge-server";
import type { MediaBridgeSession } from "@rendering/plugins/remotion/media-bridge/media-bridge-session";
import { parseStudioWorkflowShardManifest, STUDIO_WORKFLOW_SHARD_DIR } from "../../lib/storage/studio-workflow-shards";
import {
  admitStudioWorkflowRawReadProject,
  resolveStudioWorkflowProjectPath,
  type StudioWorkflowAdmittedProject,
} from "../storage/studio-workflow-project-gate";
import { probeStudioWorkflowReadPath } from "../storage/studio-workflow-read-window";
import { assertStudioWorkflowJournalSettled } from "../storage/studio-workflow-save-journal";
import { readStudioWorkflowStore } from "../storage/studio-workflow-store-io";
import { resolveProjectRootPath } from "../storage/storage-paths";
import { LAYOUT_MARKER_FILE, STORE_LAYOUT_DIR, storeLayoutBase } from "../storage/project-store-layout";
import {
  filterChapterExportVideoFiles,
  noFinalVideoMessage,
  parseProductionPlanFinalPaths,
  parseRemotionJobOutputPath,
  pickPlayableVersions,
  resolveFinalVideoVersions,
  resolveRemotionJobAbsolutePath,
  type FinalVideoCandidate,
  type FinalVideoVersion,
} from "./main-final-video-pure";

export interface FinalVideoStashVersion {
  /** 媒体桥能力 URL(http://127.0.0.1:<port>/<token>/<assetId>;不带本地路径) */
  url: string;
  /** 显示名(文件名;remotion 单槽件附「当前槽」说明) */
  label: string;
  /** 文件 mtime(整数毫秒;sidecar 校验器要求非负整数——宿主侧 statServable 取整,不许放松校验) */
  mtime: number;
  /** 文件字节数 */
  size: number;
  /** 当前版(恰一个 true) */
  current: boolean;
}

export type FinalVideoStashPayload =
  | { projectId: string; episodeId: string; requestId: string; versions: FinalVideoStashVersion[] }
  | { projectId: string; episodeId: string; requestId: string; failed: { message: string } };

export interface FinalVideoRuntimeDeps {
  /** 第二个 MediaBridgeServer 实例(main.ts 构造;独立于工作台会话) */
  media: MediaBridgeServer;
  /** sidecar 控制令牌(推暂存槽用) */
  getControlToken: () => string;
  /** sidecar 基址(LOCAL_IMAGE_BASE_URL) */
  baseUrl: string;
  /** App 数据根目录(存盘/项目根定位) */
  getDataDir: () => string;
  /** 测试注入面:推暂存用的 fetch(缺省=全局 fetch) */
  fetch?: typeof fetch;
  /** 测试注入面:源① productionPlan 条目读口(缺省=readStudioWorkflowStore 按章读;预读与点击走同一个) */
  readProductionPlanRows?: (projectId: string, episodeId: string, dataRoot: string) => unknown;
}

let runtime: FinalVideoRuntimeDeps | null = null;
let session: MediaBridgeSession | null = null;
let planCache: ProductionPlanCache | null = null;

/** 章 id 直接进路径段:只放行安全字符(不带分隔符/..),防目录穿越 */
const EPISODE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/** main.ts 装配入口(与 bindWorkbenchChapterRuntime 同构:实例在 main.ts 构造,经 bind 传入) */
export function bindFinalVideoRuntime(deps: FinalVideoRuntimeDeps): void {
  runtime = deps;
}

/** 测试注入面:清运行时与会话态(不触任何句柄) */
export function resetFinalVideoRuntimeForTests(): void {
  runtime = null;
  session = null;
  planCache = null;
}

function requireRuntime(): FinalVideoRuntimeDeps {
  if (!runtime) throw new Error("main-final-video 运行时未装配:bindFinalVideoRuntime 未被调用");
  return runtime;
}

function assertEpisodeId(episodeId: string): void {
  if (!EPISODE_ID_PATTERN.test(String(episodeId ?? ""))) {
    throw new Error(`章 id 非法(预看成片按章定位目录):${String(episodeId)}`);
  }
}

/** 源①缺省读口(只读纪律,1202 自检抓出:readStudioWorkflowStore 走到旧单文件分支时会经
 *  resolveDataFilePath → ensureProjectStoreLayout 触发**布局迁移**(改名+落标记)——真实项目
 *  早已迁移不触发,但「全程只读」须无条件成立):布局标记在场=布局已迁移,共享读口内
 *  的 ensure 只剩 existsSync,照用(零写);标记缺席=只读旧单文件,绝不经会触发迁移的读口。
 *  读不到/坏形状=空(fail-soft,不挡其余两源)。 */
function defaultReadProductionPlanRows(projectId: string, episodeId: string, dataRoot: string): unknown {
  const projectRoot = resolveProjectRootPath(dataRoot, projectId);
  const agentWorkDataOf = (state: unknown): unknown =>
    (state && typeof state === "object" && Array.isArray((state as Record<string, unknown>).agentWorkData))
      ? (state as Record<string, unknown>).agentWorkData : [];
  try {
    if (fs.existsSync(path.join(projectRoot, STORE_LAYOUT_DIR, LAYOUT_MARKER_FILE))) {
      const envelope = readStudioWorkflowStore(dataRoot, projectId, episodeId);
      return agentWorkDataOf(envelope?.state);
    }
    const legacy = path.join(projectRoot, "studio-workflow-store");
    if (!fs.existsSync(legacy)) return [];
    const parsed = JSON.parse(fs.readFileSync(legacy, "utf8")) as { state?: unknown } | null;
    return agentWorkDataOf(parsed?.state);
  } catch {
    return [];
  }
}

// ── 预读(1215 预看成片首开提速) ─────────────────────────────────────────

/** 过了读口那三道门之后的身份:项目根怎么解析的、是不是受保护会话。两者有变,同一个键的预读结果就不能再用 */
interface ProductionPlanReadGate {
  admitted: StudioWorkflowAdmittedProject | null;
  /** 普通解析出的项目根(defaultReadProductionPlanRows 看布局标记用的就是它) */
  resolvedRoot: string;
}

/** 预读要盯的一组文件 */
interface WatchedProductionPlanFiles {
  files: string[];
  /** 清单文件在「读它的内容之前」那一刻的指纹(旧单文件布局没有清单=null) */
  manifestStamp: string | null;
  manifestPath: string | null;
  /** 列文件时读到的清单原文:读口跑完后再读一遍比对,名单出自这一份 */
  manifestRaw: string | null;
  /** 布局标记在「判它在不在」之前那一刻的指纹:判完旧布局、取整份指纹之前标记才出现,读口走的就是分片那条分支 */
  markerStamp: string | null;
}

interface ProductionPlanCache {
  key: string;
  /** 按章读会碰到的文件(预读那一刻定的绝对路径) */
  files: string[];
  /** 上面这些文件(与它们所在的目录)预读那一刻各自的编号、大小、修改时间与状态变更时间 */
  stamp: string;
  rows: unknown;
  /** 预读完成的时刻 */
  at: number;
}

/** 预读结果最长可用多久(进画布到点「预看成片」通常只有几秒到几分钟;留上限是第二道保险) */
const PRODUCTION_PLAN_CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * 与共享读口开头同序的三道门(studio-workflow-store-io 的 readStudioWorkflowStore):存盘准入、
 * 未结的保存日志、在场的删除日志——过不了就抛。非受保护会话下读口不看删除日志,这里同样不看。
 * 预读列文件之前先过一遍:清单也是存盘的一部分,不抢在读口前头读它(1215 独立评审 B4);
 * 点击命中预读结果之前再过一遍:项目被封锁、日志出现之后读口会拒,预读结果也就不能用(B1 / B4)。
 */
function admitProductionPlanRead(dataRoot: string, projectId: string): ProductionPlanReadGate {
  const admitted = admitStudioWorkflowRawReadProject(projectId);
  const resolvedRoot = resolveProjectRootPath(dataRoot, projectId);
  assertStudioWorkflowJournalSettled(admitted ? admitted.root : resolvedRoot, projectId);
  if (admitted && probeStudioWorkflowReadPath(path.join(admitted.root, ".artifact-delete-journal.json")) !== null) {
    throw new Error("Artifact deletion journal blocks protected raw read");
  }
  return { admitted, resolvedRoot };
}

function productionPlanCacheKey(projectId: string, episodeId: string, dataRoot: string, gate: ProductionPlanReadGate): string {
  return `${dataRoot}\u0000${projectId}\u0000${episodeId}\u0000${gate.resolvedRoot}\u0000${gate.admitted?.identity ?? ""}`;
}

/**
 * 按章读会碰到的文件,三个分支与 defaultReadProductionPlanRows 同口径:布局标记缺席=项目根下的
 * 旧单文件;标记在场=存盘清单 + 清单里登记的项目级分片与本章分片(范围那一句与
 * studio-workflow-store-io 的 shardsInChapterScope 相同)。路径解析用的就是读口自己那几个函数;
 * 日志文件的位置也照读口:受保护会话在准入出的根下,否则在普通解析出的根下。
 * 另盯两样读口的结果会跟着变的东西:布局标记(决定走哪个分支)、保存日志(未结会让读抛错)。
 * 清单读不到/解析不了=null(不预读,点击时照旧同步读,由读口自己报)。
 * 注意日常保存不一定重写清单文件(真存盘清单的修改时间比分镜文件早),所以分片文件必须逐个盯;
 * 这些文件所在的目录也盯(目录里增删过条目,目录自己的修改时间就变:文件被挪走又挪回来、清单登记过
 * 别的分片又撤回,靠它发现——1215 独立评审第 2 轮)。
 */
function listProductionPlanReadFiles(episodeId: string, gate: ProductionPlanReadGate): WatchedProductionPlanFiles | null {
  try {
    const { admitted, resolvedRoot: projectRoot } = gate;
    const marker = path.join(projectRoot, STORE_LAYOUT_DIR, LAYOUT_MARKER_FILE);
    const guards = [marker, path.join(admitted ? admitted.root : projectRoot, ".studio-workflow-save-journal.json")];
    if (admitted) guards.push(path.join(admitted.root, ".artifact-delete-journal.json"));
    // 先记标记此刻的指纹再判断它在不在:标记的状态从列文件到取整份指纹必须没变,读口看到的分支才与名单是同一个
    const markerStamp = stampFiles([marker]);
    if (!fs.existsSync(marker)) {
      return { files: withDirectories([...guards, path.join(projectRoot, "studio-workflow-store")]), manifestStamp: null, manifestPath: null, manifestRaw: null, markerStamp };
    }
    const shardDir = admitted
      ? resolveStudioWorkflowProjectPath(admitted, "studio-workflow")
      : path.join(storeLayoutBase(projectRoot), STUDIO_WORKFLOW_SHARD_DIR);
    const manifestPath = path.join(shardDir, "manifest.json");
    // 先记清单此刻的指纹再读它的内容:分片名单出自这份内容,之后取整份指纹时清单必须还是这一份
    const manifestStamp = stampFiles([manifestPath]);
    const manifestRaw = fs.readFileSync(manifestPath, "utf8");
    const manifest = parseStudioWorkflowShardManifest(manifestRaw);
    if (!manifest || manifestStamp === null) return null;
    const files = [...guards, manifestPath, ...manifest.shards
      .filter((name) => !name.startsWith("chapters/") || name.split("/")[1] === episodeId)
      .map((name) => path.join(shardDir, name))];
    return { files: withDirectories(files), manifestStamp, manifestPath, manifestRaw, markerStamp };
  } catch {
    return null;
  }
}

/** 这些文件加上它们各自所在的目录(去重,目录排在后) */
function withDirectories(files: readonly string[]): string[] {
  return [...files, ...new Set(files.map((file) => path.dirname(file)))];
}

/** 这些文件此刻的编号、大小、修改时间与状态变更时间(文件被整体替换=编号变;原地改过内容又把修改时间
 *  调回去=状态变更时间变,它调不回去)。顺带核一眼还读不读得了(与 statServable 同一判法)。
 *  文件不在=记一笔「不在」;别的原因取不到(路径上有一级不是目录、权限被收走)=null */
function stampFiles(files: readonly string[]): string | null {
  let stamp = "";
  for (const file of files) {
    try {
      const stat = fs.statSync(file);
      fs.accessSync(file, fs.constants.R_OK);
      stamp += `${file}\u0000${stat.ino}\0${stat.size}\0${stat.mtimeMs}\0${stat.ctimeMs}\u0001`;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) return null;
      stamp += `${file}\u0000-\u0001`;
    }
  }
  return stamp;
}

/** 读一遍并试着缓存。不缓存的情形:门没过或列不出文件;读的前后两次指纹不一样(读的中途有人写盘);
 *  列文件的中途清单或布局标记被换过(名单可能已经不是现在这份的);读口跑完清单已不是列文件时读到的
 *  那一份;读口回的不是非空数组(读失败时缺省读口回空数组,那不是「没有登记行」的证据)。
 *  这一次读不出可缓存的结果,同一条(同项目同章)的旧结果一并作废:留着它,点击时文件没动过就会拿旧读数
 *  (1215 独立评审第 2 轮:预读过一次之后文件读不了了、再预读回空,点击仍取头一回的读数)。 */
function readProductionPlanRowsAndCache(projectId: string, episodeId: string, dataRoot: string, deps: FinalVideoRuntimeDeps): unknown {
  let gate: ProductionPlanReadGate | null = null;
  let watched: WatchedProductionPlanFiles | null = null;
  try {
    gate = admitProductionPlanRead(dataRoot, projectId);
    watched = listProductionPlanReadFiles(episodeId, gate);
  } catch {
    watched = null;
  }
  const key = gate ? productionPlanCacheKey(projectId, episodeId, dataRoot, gate) : null;
  const before = watched ? stampFiles(watched.files) : null;
  // 布局标记、清单在「记指纹 → 读内容 → 取整份指纹」之间被换过,列出的名单就可能不是现在这份的:不缓存
  const listedCleanly = watched !== null && before !== null
    && watched.markerStamp !== null && before.includes(watched.markerStamp)
    && (watched.manifestStamp === null || before.includes(watched.manifestStamp));
  const rows = (deps.readProductionPlanRows ?? defaultReadProductionPlanRows)(projectId, episodeId, dataRoot);
  const after = watched ? stampFiles(watched.files) : null;
  const cacheable = key !== null && watched !== null && listedCleanly
    && (watched.manifestPath === null || readManifestRaw(watched.manifestPath) === watched.manifestRaw)
    && before !== null && before === after && Array.isArray(rows) && rows.length > 0;
  if (planCache && key !== null && planCache.key === key && !cacheable) planCache = null;
  if (cacheable && key !== null && watched !== null && before !== null) {
    planCache = { key, files: watched.files, stamp: before, rows, at: Date.now() };
  }
  return rows;
}

function readManifestRaw(manifestPath: string): string | null {
  try {
    return fs.readFileSync(manifestPath, "utf8");
  } catch {
    return null;
  }
}

/** 命中的条件:重新过门且身份不变、文件逐个没动过。任何一步抛错都按没命中处理(交给读口自己报)。 */
function productionPlanCacheHit(projectId: string, episodeId: string, dataRoot: string, cache: ProductionPlanCache): boolean {
  try {
    if (cache.key !== productionPlanCacheKey(projectId, episodeId, dataRoot, admitProductionPlanRead(dataRoot, projectId))) return false;
    const stamp = stampFiles(cache.files);
    return stamp !== null && stamp === cache.stamp;
  } catch {
    return false;
  }
}

/** 点击时的读口:预读过、没过期、命中=用预读结果;其余=交给原读口(注入面或缺省读口)。 */
function readProductionPlanRowsCached(projectId: string, episodeId: string, dataRoot: string): unknown {
  const deps = requireRuntime();
  const cache = planCache;
  if (cache && Date.now() - cache.at <= PRODUCTION_PLAN_CACHE_TTL_MS
    && productionPlanCacheHit(projectId, episodeId, dataRoot, cache)) {
    return cache.rows;
  }
  return (deps.readProductionPlanRows ?? defaultReadProductionPlanRows)(projectId, episodeId, dataRoot);
}

/**
 * 桥动作 final-video-prewarm 的宿主半边(宿主在画布装好后发一次):按与点击时同一个读口把本章
 * 成片登记行预读一遍并缓存,把主进程那一下同步读从点击挪到进画布之后。读不到、清单坏了都不抛
 * ——预读只为提速,失败即等于没预读(点击时照旧同步读)。
 */
export function prewarmFinalVideo(projectId: string, episodeId: string): { ok: boolean; message: string } {
  const deps = requireRuntime();
  if (!String(projectId ?? "").trim()) throw new Error("预看成片预读缺来源项目/章节");
  assertEpisodeId(episodeId);
  readProductionPlanRowsAndCache(projectId, episodeId, deps.getDataDir(), deps);
  return { ok: true, message: "" };
}

function readJsonFile(filePath: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  } catch {
    return null; // 记录缺席/坏 JSON=该源无货(只读,不报错不修)
  }
}

/** 三源并集的原始候选(只读):①登记行 ②exports/<章>/ 直接子成片 ③remotion 章 job 单槽记录 */
export function collectFinalVideoCandidates(
  projectId: string,
  episodeId: string,
  dataRoot: string,
  readProductionPlanRows: (projectId: string, episodeId: string, dataRoot: string) => unknown = defaultReadProductionPlanRows,
): FinalVideoCandidate[] {
  const candidates: FinalVideoCandidate[] = [];
  for (const row of parseProductionPlanFinalPaths(readProductionPlanRows(projectId, episodeId, dataRoot), episodeId)) {
    candidates.push({
      path: row.path, source: "productionPlan", registeredCurrent: true, registeredAt: row.updatedAt,
    });
  }
  const projectRoot = resolveProjectRootPath(dataRoot, projectId);
  const exportDir = path.join(projectRoot, "exports", episodeId);
  let names: string[] = [];
  try {
    names = fs.readdirSync(exportDir);
  } catch {
    names = []; // 目录缺席=该源无货
  }
  for (const name of filterChapterExportVideoFiles(names)) {
    candidates.push({
      path: path.join(exportDir, name), source: "exports", registeredCurrent: false, registeredAt: 0,
    });
  }
  const jobPath = path.join(projectRoot, "remotion", "jobs", "chapter", episodeId, "current.json");
  const outputPath = parseRemotionJobOutputPath(readJsonFile(jobPath), episodeId);
  if (outputPath) {
    candidates.push({
      path: resolveRemotionJobAbsolutePath(projectRoot, outputPath),
      source: "remotionJob",
      registeredCurrent: true,
      registeredAt: Number.POSITIVE_INFINITY,
    });
  }
  return candidates;
}

/** fail-closed 取数(与 media-bridge-session.assertServableFile 同口径):不是文件/空/不可读→null。
 *  mtime 取整为整数毫秒(F-1,1202 晚整改):fs 的 mtimeMs 带亚毫秒小数(1202 真机实文件
 *  1796175889398.1418),原样 JSON 发出=浮点,sidecar 成片清单校验器要求非负整数毫秒 →
 *  POST /comfy/bridge/final-video 400、画布内预看成片打不开(AC-R8-1…5 未过的根因)。
 *  在入口处取整:版本清单模型与发出的载荷同源同为整数(排序同毫秒件按路径定序,结果仍确定)。 */
function statServable(absolutePath: string): { mtimeMs: number; size: number } | null {
  try {
    const stat = fs.statSync(absolutePath);
    if (!stat.isFile() || stat.size <= 0) return null;
    fs.accessSync(absolutePath, fs.constants.R_OK);
    return { mtimeMs: Math.round(stat.mtimeMs), size: stat.size };
  } catch {
    return null;
  }
}

/** 去重键:解析成功=真身路径;失败回 resolve 后的原样(不因解析失败丢件) */
function realpathOrSelf(absolutePath: string): string {
  try {
    return fs.realpathSync.native(absolutePath);
  } catch {
    return path.resolve(absolutePath);
  }
}

function hashString(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (Math.imul(31, hash) + value.charCodeAt(index)) | 0;
  }
  return hash;
}

function displayLabel(version: FinalVideoVersion): string {
  const base = path.basename(version.path);
  return version.sources.includes("remotionJob") ? `${base}(remotion 当前槽)` : base;
}

async function pushFinalVideoStash(deps: FinalVideoRuntimeDeps, payload: FinalVideoStashPayload): Promise<void> {
  const doFetch = deps.fetch ?? fetch;
  const response = await doFetch(`${deps.baseUrl.replace(/\/$/, "")}/comfy/bridge/final-video`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Manying-Image-Token": deps.getControlToken(),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`成片清单暂存推送失败(HTTP ${response.status})`);
}

/** 吊销当前 final-video 会话(末会话吊销即关服,不留活端口) */
async function revokeFinalVideoSession(deps: FinalVideoRuntimeDeps): Promise<void> {
  if (!session) return;
  const previous = session;
  session = null;
  await deps.media.revokeSession(previous);
}

/**
 * 桥动作 final-video-open(note=requestId)的宿主半边。
 * 返回 {ok,message}:message 给宿主 toast 面——成功/读不到成片都回空串(结果与可读
 * 原因已在暂存槽里由画布浮层回显,宿主不重复弹);推暂存本身失败才回原因。
 */
export async function handleFinalVideoOpen(
  projectId: string,
  episodeId: string,
  requestId: string,
): Promise<{ ok: boolean; message: string }> {
  const deps = requireRuntime();
  if (!String(projectId ?? "").trim() || !String(requestId ?? "").trim()) {
    throw new Error("预看成片桥动作缺来源项目/requestId");
  }
  assertEpisodeId(episodeId);
  const identity = { projectId, episodeId, requestId };
  try {
    const candidates = collectFinalVideoCandidates(projectId, episodeId, deps.getDataDir(), readProductionPlanRowsCached);
    const { versions, skipped } = resolveFinalVideoVersions({
      candidates,
      stat: statServable,
      realpath: realpathOrSelf,
    });
    const playable = pickPlayableVersions(versions);
    if (!playable.length) {
      await revokeFinalVideoSession(deps);
      await pushFinalVideoStash(deps, { ...identity, failed: { message: noFinalVideoMessage(skipped) } });
      return { ok: false, message: "" };
    }
    // 每次打开先吊销上一个会话(同时只有一个活的);独立实例,与工作台会话互不相干
    await revokeFinalVideoSession(deps);
    await deps.media.listen();
    const next = deps.media.createSession();
    // 白名单只登记解析出的这一两件成片(逐件 fail-closed:登记失败=跳过该件,留痕原因)
    const stashVersions: FinalVideoStashVersion[] = [];
    /** playable 下标 → 登记失败原因(F-5:当前版登记失败须如实报,不许拿上一版冒充) */
    const registrationFailures = new Map<number, string>();
    for (const [index, version] of playable.entries()) {
      const assetId = `fv-${index}-${Math.abs(hashString(version.path)).toString(16)}`;
      try {
        next.register(assetId, version.path);
      } catch (error) {
        registrationFailures.set(index, error instanceof Error ? error.message : String(error));
        continue;
      }
      const capability = deps.media.buildUrls(next, [assetId])[0];
      if (!capability?.url) {
        registrationFailures.set(index, "媒体桥未给出能力 URL");
        continue;
      }
      // 「当前版」只认清单首件(登记的当前路径/最新件):不按「登记成功的第一件」事后指认
      stashVersions.push({
        url: capability.url,
        label: displayLabel(version),
        mtime: version.mtimeMs,
        size: version.size,
        current: index === 0,
      });
    }
    // F-5(1202 晚整改):当前版登记失败(含能力 URL 缺失)=如实失败暂存。载荷须恰有一个
    // current=true——此前把登记成功的首件(其实是上一版)事后标成 current=上一版冒充当前版。
    const currentFailure = registrationFailures.get(0);
    if (currentFailure !== undefined) {
      await deps.media.revokeSession(next);
      const currentLabel = displayLabel(playable[0]!);
      const previousNote = playable.length > 1 && !registrationFailures.has(1)
        ? `;另有上一版「${displayLabel(playable[1]!)}」可播,但未拿它冒充当前版` : "";
      await pushFinalVideoStash(deps, {
        ...identity,
        failed: { message: `当前版成片「${currentLabel}」无法登记到媒体桥:${currentFailure}${previousNote}。请确认该文件完好(存在、非空、可读)后重试` },
      });
      return { ok: false, message: "" };
    }
    session = next;
    await pushFinalVideoStash(deps, { ...identity, versions: stashVersions });
    return { ok: true, message: "" };
  } catch (error) {
    // 任何失败都不让页面白等:吊销刚开的会话 + 推失败暂存(推不出去也如实回报)
    await revokeFinalVideoSession(deps).catch(() => undefined);
    const reason = error instanceof Error ? error.message : String(error);
    await pushFinalVideoStash(deps, { ...identity, failed: { message: `成片清单读取失败:${reason}` } })
      .catch(() => undefined);
    return { ok: false, message: `成片清单读取失败:${reason}` };
  }
}

/** App 退出收口:吊销会话并关服(不留活端口) */
export async function disposeFinalVideo(): Promise<void> {
  const previous = session;
  session = null;
  if (runtime && previous) {
    try {
      await runtime.media.revokeSession(previous);
    } catch {
      // 收口失败不挡退出
    }
    try {
      await runtime.media.close();
    } catch {
      // 收口失败不挡退出
    }
  }
}
