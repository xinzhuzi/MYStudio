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
 */
import fs from "node:fs";
import path from "node:path";
import type { MediaBridgeServer } from "@rendering/plugins/remotion/media-bridge/media-bridge-server";
import type { MediaBridgeSession } from "@rendering/plugins/remotion/media-bridge/media-bridge-session";
import { readStudioWorkflowStore } from "../storage/studio-workflow-store-io";
import { resolveProjectRootPath } from "../storage/storage-paths";
import { LAYOUT_MARKER_FILE, STORE_LAYOUT_DIR } from "../storage/project-store-layout";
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
  /** 测试注入面:源① productionPlan 条目读口(缺省=readStudioWorkflowStore 按章读) */
  readProductionPlanRows?: (projectId: string, episodeId: string, dataRoot: string) => unknown;
}

let runtime: FinalVideoRuntimeDeps | null = null;
let session: MediaBridgeSession | null = null;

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
    const candidates = collectFinalVideoCandidates(projectId, episodeId, deps.getDataDir(), deps.readProductionPlanRows);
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
        ? `;盘上另有上一版「${displayLabel(playable[1]!)}」可播,但未拿它冒充当前版` : "";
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
