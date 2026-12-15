/**
 * 第四期 P3:后期制作工作台宿主件(素材喂入与章节工程双向翻译的宿主半边)。
 *
 * 两条桥动作(动作队列 → ComfyCanvasStudio 的 consumeComfyBridgeActions 分派 →
 * IPC comfy-workbench:bridge-action → 本件):
 *  - workbench-open(note=本次 openId):现算本章上下文(存盘工程或内存初始稿——初始稿**不落盘**,
 *    首次存盘才写成 revision 1,保「打开零写入」)→ 单开 MediaBridgeServer 会话
 *    (白名单=本章片段素材+章 manifest sharedAudioBindings;再次打开吊销上一会话)
 *    → 推 sidecar 暂存(POST /comfy/bridge/workbench/context,带 openId)→ 节点包
 *    loader GET /comfy/bridge/workbench 轮询取(只认本次 openId 的暂存)。
 *    **结果通道(1201 评审修订)**:loader 提交动作拿到的只是 sidecar 的入队回执
 *    {id,kind,duplicate},本件的 {ok,message} 只回到渲染层(toast);loader/页面要的
 *    结果一律走暂存——成功=上下文+openId;拒答/失败={…,openId,openFailed:{message}}
 *    (publishWorkbenchOpenFailed),loader 收到即把原因投给页面空态并停轮询。
 *    缺件口径二分:片段素材缺件=可读拒(整章不开);章共享音频缺件=逐条剔除+回执提示,不拒开。
 *  - workbench-save(note=saveId):GET /comfy/bridge/workbench/project?saveId=
 *    取暂存工程体(取件即摘除=重复 save 幂等空回执)→ 校验项目/章与动作一致 →
 *    回译(backwardProject,基线=打开时的上下文工程)→ 基线 revision 与存盘当前
 *    revision 不一致即拒(冲突,存盘当前值不动;纯判定在 main-workbench-chapter-pure)
 *    → 互斥锁追加修订(withFileStorageMutationLock,同 persistStudioEditingRevision
 *    纪律;写入口唯一=本件 persistWorkbenchEditingRevision,白名单测试钉)→
 *    广播 editingUpdated → 关闭 Studio 会话(旧页改完音频同惯例)。
 *
 * 工程体不经动作 note(2000 字上限会截断,F4)——页面 POST
 * /comfy/bridge/workbench/project(≤2 MiB,超限 413 绝不截断)落
 * <comfyui-home>/bridge-inbox/workbench/<saveId>.json,本件按 saveId 经 sidecar
 * 取件路由消费。节点包与 sidecar 零存盘写(AC-P3 ⑤)。
 */
import fs from "node:fs/promises";
import path from "node:path";
import { ipcMain } from "electron";
import { MediaBridgeServer } from "@rendering/plugins/remotion/media-bridge/media-bridge-server";
import { LOCAL_IMAGE_BASE_URL } from "@rendering/plugins/image_gen/image-gen-runtime-controller";
import { withFileStorageMutationLock } from "../ipc/files/file-storage-ipc";
import { assertInsideRoot, resolveDataFilePath, resolveProjectRootPath } from "../storage/storage-paths";
import { readStudioWorkflowStore } from "../storage/studio-workflow-store-io";
import { validateEditingProject } from "../../lib/studio/editing/validation";
import { buildChapterEditingProject } from "../../lib/studio/editing/chapter-editing-pipeline";
import { backwardProject } from "../../lib/studio/workbench-chapter/backward";
import { validateRemotionChapterManifestV2 } from "../../lib/studio/remotion/remotion-manifest-validation";
import { mapChapterAudioBindings } from "../../lib/studio/workbench-chapter/chapter-audio";
import type {
  ChapterAudioEntry,
  ChapterProject,
  WorkbenchChapterContext,
  WorkbenchMediaEntry,
  WorkbenchOpenStash,
} from "../../lib/studio/workbench-chapter/chapter-shapes";
import type { EditingProjectV1 } from "../../types/editing";
import {
  broadcastRemotionStudioEditingUpdated,
  type RemotionStudioEditingUpdateWindow,
} from "../ipc/studio/remotion-studio-ipc";
import { disposeHostedStudio } from "./main-hosted-studio";
import { getDataDir } from "./main-paths";
import {
  isRecord,
  readEditingProjectSnapshot,
  readRemotionCurrentShotSlots,
} from "./main-chapter-projection";
import {
  applyWorkbenchSaveProject,
  resolveWorkbenchSaveConflict,
} from "./main-workbench-chapter-pure";

// ── 运行时装配(main.ts 注入 sidecar 控制令牌来源) ─────────────────────────

let controlTokenSource: (() => string) | null = null;

export function bindWorkbenchChapterRuntime(deps: { getControlToken: () => string; media?: MediaBridgeServer }): void {
  controlTokenSource = deps.getControlToken;
  // P6 装机验收定谳(1201):媒体桥此前全仓无赋值点,open 分支恒「未装配」throw,
  // 工作台上下文暂存不发生(GET /comfy/bridge/workbench 404)→页面 15s 空态、导出断链。
  // 装配面与 main-hosted-studio.ts:49 同构:构造点在 main.ts,经 bind 传入。
  workbenchMedia = deps.media ?? workbenchMedia;
}

function requireControlToken(): string {
  if (!controlTokenSource) throw new Error("main-workbench-chapter 运行时未装配:bindWorkbenchChapterRuntime 未被调用");
  return controlTokenSource();
}

// ── 会话态(单工作台会话;再次 open 吊销上一会话) ────────────────────────────

let openContext: WorkbenchChapterContext | null = null;
let workbenchMedia: MediaBridgeServer | null = null;
let workbenchMediaSession: ReturnType<MediaBridgeServer["createSession"]> | null = null;

/** 测试注入面:清会话态(不触 Electron 句柄) */
export function resetWorkbenchChapterSessionForTests(): void {
  openContext = null;
  workbenchMedia = null;
  workbenchMediaSession = null;
}

export function getWorkbenchChapterContextForTests(): WorkbenchChapterContext | null {
  return openContext;
}

async function sidecarFetch(pathname: string, init: { method: string; body?: unknown }): Promise<{ status: number; json: Record<string, unknown> }> {
  const response = await fetch(`${LOCAL_IMAGE_BASE_URL}${pathname}`, {
    method: init.method,
    headers: {
      "Content-Type": "application/json",
      "X-Manying-Image-Token": requireControlToken(),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, json };
}

async function readEditingProjectsForEpisode(projectId: string, episodeId: string, dataRoot: string): Promise<EditingProjectV1[]> {
  try {
    const editingPath = resolveDataFilePath(dataRoot, `_p/${projectId}/editing`);
    const parsed = JSON.parse(await fs.readFile(editingPath, "utf8")) as unknown;
    const state = isRecord(parsed) && isRecord(parsed.state) ? parsed.state : parsed;
    if (!isRecord(state) || !isRecord(state.editingProjects)) return [];
    const projects: EditingProjectV1[] = [];
    for (const value of Object.values(state.editingProjects)) {
      const validated = validateEditingProject(value);
      if (validated.success && validated.value.projectId === projectId && validated.value.episodeId === episodeId) {
        projects.push(validated.value);
      }
    }
    return projects;
  } catch {
    return [];
  }
}

/** 现算本章上下文(存盘工程或内存初始稿;内存初始稿不落盘)。 */
export async function buildWorkbenchChapterContext(
  projectId: string,
  episodeId: string,
  options: { dataRoot?: string; now?: () => number } = {},
): Promise<WorkbenchChapterContext> {
  const dataRoot = options.dataRoot ?? getDataDir();
  const now = options.now ?? Date.now;
  const stored = await readEditingProjectSnapshot({ projectId, chapterId: episodeId });
  let chapterProject: EditingProjectV1;
  let baseRevision: number;
  if (stored) {
    chapterProject = stored;
    baseRevision = stored.revision;
  } else {
    const store = readStudioWorkflowStore(dataRoot, projectId, episodeId);
    const state = isRecord(store?.state) ? store!.state : {};
    const storyboards = Array.isArray(state.storyboards)
      ? (state.storyboards as Array<Record<string, unknown>>).filter(
          (item) => item.episodeId === episodeId) as never[]
      : [];
    if (storyboards.length === 0) {
      throw new Error("本章还没有分镜数据,工作台无从剪辑(先完成分镜生产)");
    }
    const shotSlots = await readRemotionCurrentShotSlots({ projectId, chapterId: episodeId });
    if (shotSlots.length === 0) {
      throw new Error("当前章节缺少已完成的 Remotion 分镜输出,请先完成分镜队列");
    }
    const existingProjects = await readEditingProjectsForEpisode(projectId, episodeId, dataRoot);
    const result = await buildChapterEditingProject({
      projectId,
      episodeId,
      projectName: `${episodeId} 自动剪辑`,
      storyboards,
      productionTracks: [],
      videoCandidates: [],
      remotionShotSlots: shotSlots,
      existingProjects,
      runId: `workbench-open-${now()}`,
      editingProjectId: `editing-${episodeId}-workbench`,
      now,
    });
    if (!result.success) {
      throw new Error(result.run.error || "本章自动剪辑初始稿构建失败");
    }
    chapterProject = result.result.project;
    baseRevision = 0;
  }
  return {
    originProjectId: projectId,
    originEpisodeId: episodeId,
    baseRevision,
    chapterProject: chapterProject as unknown as ChapterProject,
    chapterAudio: [],
    mediaUrls: [],
    updatedAt: now(),
  };
}

/** 素材白名单:本章片段素材(视觉槽位+配音)+ 章 manifest sharedAudioBindings。 */
export function buildWorkbenchMediaWhitelist(
  chapterProject: ChapterProject,
  chapterAudio: Array<Record<string, unknown>>,
): WorkbenchMediaEntry[] {
  const entries: WorkbenchMediaEntry[] = [];
  const seen = new Set<string>();
  for (const clip of chapterProject.clips) {
    const src = clip.source;
    if (!src.path || seen.has(src.path)) continue;
    const kind = src.kind === "audio" ? "audio" : "video";
    seen.add(src.path);
    entries.push({ path: src.path, url: "", kind, label: clip.name });
  }
  for (const binding of chapterAudio) {
    const src = String(binding.src ?? "");
    if (!src || seen.has(src)) continue;
    seen.add(src);
    entries.push({ path: src, url: "", kind: "audio", label: String(binding.label ?? src.split("/").pop() ?? src) });
  }
  return entries;
}

/**
 * 素材盘上存在性核对(U-P6-1(a),1201 第五轮定谳):存盘工程引用的素材可能已被清理
 * (chapter-001 的 19 条 slot 输出 11-28 清空),媒体桥登记首条即 statSync ENOENT——
 * 用户只见一串裸 IPC 错误、整章打不开。可读拒:附会话前逐条核,缺失项逐条列出
 * (镜头名+路径),不附会话、不暂存、不开层;与 P3「fail-closed 可读提示」同构。
 * 返回 null=全在;否则为可读清单(最多列 20 条,其余计总数)。
 */
async function assertWorkbenchMediaPresent(
  entries: WorkbenchMediaEntry[],
  stat: (path: string) => Promise<{ isFile(): boolean; size: number }> = (path) => fs.stat(path),
): Promise<string | null> {
  const missing: string[] = [];
  for (const entry of entries) {
    try {
      const st = await stat(entry.path);
      if (!st.isFile() || st.size <= 0) missing.push(`${entry.label}(${entry.kind};空或非文件)`);
    } catch {
      missing.push(`${entry.label}(${entry.kind};文件不存在)`);
    }
  }
  if (missing.length === 0) return null;
  const shown = missing.slice(0, 20).map((line) => `  · ${line}`).join("\n");
  const more = missing.length > 20 ? `\n  …另有 ${missing.length - 20} 条` : "";
  return `本章有 ${missing.length}/${entries.length} 条素材文件不存在或为空,工作台无法打开:\n${shown}${more}\n` +
    `素材路径:${entries[0]?.path.replace(/\/[^/]+\/[^/]+$/, "/…") ?? ""}\n` +
    `处置:在产品里重新出本章的分镜视频,或改用素材齐全的章节。`;
}

/** 打开 MediaBridgeServer 会话并为白名单登记 capability URL(路径→URL 回填)。 */
export async function attachWorkbenchMediaSession(
  context: WorkbenchChapterContext,
  options: { media?: MediaBridgeServer } = {},
): Promise<void> {
  // 再次打开=吊销上一会话(P3 无 workbench-close kind:惰性吊销;App 退出随
  // disposeHostedStudio 收口)
  if (workbenchMediaSession) {
    (options.media ?? workbenchMedia)?.revokeSession(workbenchMediaSession);
    workbenchMediaSession = null;
  }
  workbenchMedia = options.media ?? workbenchMedia;
  if (!workbenchMedia) throw new Error("main-workbench-chapter 媒体桥未装配");
  await workbenchMedia.listen();
  const session = workbenchMedia.createSession();
  const entries: WorkbenchMediaEntry[] = [];
  for (const entry of context.mediaUrls) {
    const assetId = `wb-${entries.length}-${Math.abs(hashString(entry.path)).toString(16)}`;
    session.register(assetId, entry.path);
    const capability = workbenchMedia.buildUrls(session, [assetId])[0];
    if (!capability) throw new Error(`工作台素材不可服务: ${entry.label}`);
    entries.push({ ...entry, url: capability.url });
  }
  workbenchMediaSession = session;
  context.mediaUrls = entries;
}

function hashString(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (Math.imul(31, hash) + value.charCodeAt(index)) | 0;
  }
  return hash;
}

/** 读章 manifest 原件(只读):路径同 RemotionChapterManifestService.manifestPath
 *  (<项目根>/remotion/chapters/<章>.json);缺文件=undefined,别的读错照抛(由调用方 fail-soft)。 */
async function readChapterManifestFile(projectId: string, episodeId: string, dataRoot?: string): Promise<unknown> {
  const projectRoot = resolveProjectRootPath(dataRoot ?? getDataDir(), projectId);
  const manifestPath = assertInsideRoot(
    projectRoot,
    path.resolve(projectRoot, "remotion", "chapters", `${episodeId}.json`),
    "工作台章 manifest",
  );
  try {
    return JSON.parse(await fs.readFile(manifestPath, "utf8")) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return undefined;
    throw error;
  }
}

/**
 * 缺口 A(1201):章共享音频(BGM/环境声)读入上下文。读法参照仓内既有 manifest 读取/校验链——
 * 路径同 RemotionChapterManifestService(导出前置清单④同一份文件),结构校验=
 * validateRemotionChapterManifestV2(同一校验器),映射=mapChapterAudioBindings
 * (字段期望=buildWorkbenchMediaWhitelist 的读口 src/label;相对路径经 realpath 级含根校验解析)。
 * fail-soft 两层(评审钉清):缺 manifest / JSON 坏 / 读错 / 项目章不符 / **manifest 任一 binding
 * 字段坏 → 结构校验整体不过 → 整批空**;逐条跳过只针对映射层的路径不安全与解析失败。
 * 不抛(共享音频只是展示与可选上轨);盘上缺件由 handleWorkbenchOpen 逐条降级,不让整章打不开。
 * 只读:不写盘、不建会话、不推暂存。此前 refreshWorkbenchChapterAudio 零调用、chapterAudio 恒 []。
 */
async function readWorkbenchChapterAudio(
  projectId: string,
  episodeId: string,
  options: { dataRoot?: string; readChapterManifest?: (projectId: string, chapterId: string) => Promise<unknown> } = {},
): Promise<ChapterAudioEntry[]> {
  try {
    const raw = options.readChapterManifest
      ? await options.readChapterManifest(projectId, episodeId)
      : await readChapterManifestFile(projectId, episodeId, options.dataRoot);
    if (!raw) return [];
    const validated = validateRemotionChapterManifestV2(raw);
    if (!validated.success) return [];
    // 项目/章不符的 manifest 当作不存在(不把别章的音频塞进本章)
    if (validated.value.projectId !== projectId || validated.value.chapterId !== episodeId) return [];
    const projectRoot = resolveProjectRootPath(options.dataRoot ?? getDataDir(), projectId);
    return mapChapterAudioBindings(validated.value.sharedAudioBindings, {
      resolveSource: (relativePath) =>
        assertInsideRoot(projectRoot, path.resolve(projectRoot, relativePath), "工作台章音频"),
    });
  } catch (error) {
    console.warn("[workbench] 章 manifest sharedAudioBindings 读入失败,按无章共享音频继续", error);
    return [];
  }
}

/**
 * 章共享音频缺件=逐条降级(不拒开):返回盘上不存在/为空的条目,调用方剔除并在回执里提示。
 * 口径二分(评审修订):片段素材缺件=可读拒(assertWorkbenchMediaPresent);章音频只是
 * 展示与可选上轨,不该让片段素材齐全的章打不开。
 */
async function pruneMissingChapterAudio(
  entries: Array<Record<string, unknown>>,
  stat: (path: string) => Promise<{ isFile(): boolean; size: number }> = (path) => fs.stat(path),
): Promise<Array<Record<string, unknown>>> {
  const dropped: Array<Record<string, unknown>> = [];
  for (const entry of entries) {
    try {
      const st = await stat(String(entry.src ?? ""));
      if (!st.isFile() || st.size <= 0) dropped.push(entry);
    } catch {
      dropped.push(entry);
    }
  }
  return dropped;
}

/** 一次打开的标识(loader 生成,经动作 note 往返;宿主写进暂存,loader 只认本次 openId 的暂存)。 */
const OPEN_ID_RE = /^[\w.-]{1,128}$/;
function normalizeOpenId(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  return OPEN_ID_RE.test(text) ? text : "";
}

/**
 * 把「打开失败」发布到上下文暂存端点(与成功上下文同一端点、同一 openId 对号):loader 轮询
 * 只认本次 openId 的暂存,收到 openFailed 即把原因投给页面空态并停轮询——此前宿主的拒答
 * {ok,message} 只回到渲染层 toast,loader/页面根本收不到清单。
 * 载荷须过 sidecar 形状校验(bridge_actions.stash_workbench_context:六个必需键+章工程项目/章
 * 一致),拒答时 chapterProject 用真实章工程(没有则用 {projectId,episodeId} 占位)、mediaUrls
 * 恒空(不附会话)。发布失败只记日志:宿主回执照常回渲染层,页面侧退回 15s 超时说明。
 */
async function publishWorkbenchOpenFailure(input: {
  openId: string;
  projectId: string;
  episodeId: string;
  message: string;
  chapterProject?: unknown;
}): Promise<void> {
  const body: WorkbenchOpenStash = {
    originProjectId: input.projectId,
    originEpisodeId: input.episodeId,
    baseRevision: 0,
    chapterProject: (input.chapterProject ?? { projectId: input.projectId, episodeId: input.episodeId }) as ChapterProject,
    mediaUrls: [],
    chapterAudio: [],
    updatedAt: Date.now(),
    ...(input.openId ? { openId: input.openId } : {}),
    openFailed: { message: input.message },
  };
  const reply = await sidecarFetch("/comfy/bridge/workbench/context", { method: "POST", body });
  if (reply.status !== 200) console.error("[workbench] 打开失败说明暂存失败", reply.status, reply.json);
}

/** 第四期 P4:导出状态推 P3 上下文端点(页面 GET /comfy/bridge/workbench 轮询)。 */
export async function pushWorkbenchExportStatus(status: {
  state: string;
  progress: number;
  message: string;
  finalPath?: string;
}): Promise<void> {
  await sidecarFetch("/comfy/bridge/workbench/export-status", { method: "POST", body: status });
}

export async function handleWorkbenchOpen(
  projectId: string,
  episodeId: string,
  options: {
    dataRoot?: string;
    media?: MediaBridgeServer;
    now?: () => number;
    /** 本次打开的标识(=动作 note;loader 只认本次 openId 的暂存) */
    openId?: string;
    /** 测试注入面:读章 manifest 原件(缺省=readChapterManifestFile) */
    readChapterManifest?: (projectId: string, chapterId: string) => Promise<unknown>;
  } = {},
): Promise<{ ok: boolean; message: string }> {
  const openId = normalizeOpenId(options.openId);
  const publish = (message: string, chapterProject?: unknown) =>
    publishWorkbenchOpenFailure({ openId, projectId, episodeId, message, chapterProject });
  let context: WorkbenchChapterContext;
  try {
    context = await buildWorkbenchChapterContext(projectId, episodeId, options);
  } catch (error) {
    // 宿主侧打开失败也要让页面知道原因(否则页面干等 15s 后报「宿主未消费」);上抛照旧给渲染层
    await publish(error instanceof Error ? error.message : String(error));
    throw error;
  }
  // 缺口 A(1201):章共享音频(BGM/环境声)接进上下文——必须在白名单之前填,音频才进白名单、
  // 随后同会话登记 capability URL(此前 refreshWorkbenchChapterAudio 零调用,chapterAudio 恒空)。
  context.chapterAudio = await readWorkbenchChapterAudio(projectId, episodeId, options);
  // 片段素材:缺件=可读拒(U-P6-1(a),1201 第五轮定谳:存盘工程引用的 slot 输出被清空时,
  // 媒体桥登记首条即 ENOENT——用户只见裸 IPC 串)。只核片段素材,不牵连章音频。
  const missingMedia = await assertWorkbenchMediaPresent(buildWorkbenchMediaWhitelist(context.chapterProject, []));
  if (missingMedia) {
    // 拒答清单先发布到暂存(loader 轮询取 → 页面空态多行可读、含处置建议),再回渲染层
    await publish(missingMedia, context.chapterProject);
    return { ok: false, message: missingMedia };
  }
  // 章共享音频:缺件=逐条剔除+回执提示,不拒开(口径见 pruneMissingChapterAudio)
  const droppedAudio = await pruneMissingChapterAudio(context.chapterAudio);
  if (droppedAudio.length > 0) context.chapterAudio = context.chapterAudio.filter((entry) => !droppedAudio.includes(entry));
  // P6 第四轮定谳(1201 §11):buildWorkbenchMediaWhitelist 此前全仓零调用,mediaUrls 恒 []——
  // 页面逐片段校验「素材不在本章白名单内」19 处全拒、恒空态。白名单须在附媒体会话前填入
  // (会话按白名单逐条登记 capability URL 并回填 context.mediaUrls)。
  context.mediaUrls = buildWorkbenchMediaWhitelist(context.chapterProject, context.chapterAudio);
  try {
    await attachWorkbenchMediaSession(context, options);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    await publish(`工作台媒体会话建立失败:${detail}`, context.chapterProject);
    throw error;
  }
  const reply = await sidecarFetch("/comfy/bridge/workbench/context", { method: "POST", body: { ...context, ...(openId ? { openId } : {}) } });
  if (reply.status !== 200) {
    throw new Error(`工作台上下文暂存失败(HTTP ${reply.status})`);
  }
  openContext = context;
  const skipped = droppedAudio.length > 0
    ? `;${droppedAudio.length} 条章共享音频文件缺失,已跳过:${droppedAudio.map((entry) => String(entry.label ?? "")).join("、")}`
    : "";
  return { ok: true, message: `工作台上下文已就绪(revision 基线 ${context.baseRevision})${skipped}` };
}

// ── workbench-save:取件 → 回译 → 冲突判定 → 互斥锁追加修订 ──────────────────

export interface WorkbenchSaveOutcome {
  ok: boolean;
  /** 存盘回执可读摘要(经页面 saved 消息展示;剔除计数在此告知) */
  message: string;
}

export async function handleWorkbenchSave(
  note: string,
  originProjectId: string,
  originEpisodeId: string,
  options: { dataRoot?: string; now?: () => number } = {},
): Promise<WorkbenchSaveOutcome> {
  const saveId = String(note || "").trim();
  if (!/^[0-9a-f]{32}$/.test(saveId)) throw new Error("工作台存盘动作缺有效 saveId");
  const reply = await sidecarFetch(`/comfy/bridge/workbench/project?saveId=${saveId}`, { method: "GET" });
  if (reply.status === 404) {
    // 幂等:同 saveId 重复提交,暂存件已消费 → 空回执,不落第二个修订版
    return { ok: true, message: "工作台存盘已应用(重复提交忽略)" };
  }
  if (reply.status !== 200) throw new Error(`工作台暂存工程体取件失败(HTTP ${reply.status})`);
  const payload = reply.json;
  const projectId = String(payload.projectId ?? "");
  const episodeId = String(payload.episodeId ?? "");
  if (projectId !== originProjectId || episodeId !== originEpisodeId) {
    throw new Error("工作台暂存工程体的项目/章与存盘动作不一致,拒绝保存");
  }
  const context = openContext;
  if (!context || context.originProjectId !== projectId || context.originEpisodeId !== episodeId) {
    throw new Error("工作台会话不在本章(先从后期制作节点重新打开工作台)");
  }
  const dataRoot = options.dataRoot ?? getDataDir();
  const now = options.now ?? Date.now;
  // 冲突判定:基线过期即拒,存盘当前值不动(机器例 AC-P3 ④ 前半)
  const stored = await readEditingProjectSnapshot({ projectId, chapterId: episodeId });
  const conflict = resolveWorkbenchSaveConflict(stored?.revision, context.baseRevision);
  if (conflict) throw new Error(conflict);
  // 回译(基线=打开时的上下文工程)
  const wbProject = payload.project;
  if (!wbProject || typeof wbProject !== "object") throw new Error("工作台暂存件缺工作台工程");
  const backward = backwardProject({
    base: context.chapterProject,
    wb: wbProject as never,
    mediaUrls: context.mediaUrls,
    now: now(),
  });
  if (!backward.success) throw new Error(backward.message);
  const project = {
    ...backward.project,
    // 与存盘当前值+1 对齐(冲突判定后 stored == 基线,两者相等)
    revision: (stored?.revision ?? 0) + 1,
  } as unknown as EditingProjectV1;
  const validated = validateEditingProject(project);
  if (!validated.success) {
    throw new Error(`工作台回译结果未通过校验: ${validated.issues[0]?.message ?? "未知"}`);
  }
  await persistWorkbenchEditingRevision(validated.value, { dataRoot });
  // 旧页同惯例:改完即关 Studio 会话(下次打开重建)
  await disposeHostedStudio().catch((error) => {
    console.error("[workbench] studio session close failed", error);
  });
  return { ok: true, message: `已保存 revision ${project.revision}(${backward.receipt.summary})` };
}

/** 动作分发(consumer → IPC → 本件) */
export async function handleWorkbenchBridgeAction(input: {
  kind: string;
  note: string;
  originProjectId: string;
  originEpisodeId: string;
}): Promise<WorkbenchSaveOutcome> {
  if (input.kind === "workbench-open") {
    // note=本次 openId(节点包 loader 生成,渲染层 item.note 原样透传);写进暂存供 loader 对号
    return handleWorkbenchOpen(input.originProjectId, input.originEpisodeId, { openId: input.note });
  }
  if (input.kind === "workbench-save") {
    return handleWorkbenchSave(input.note, input.originProjectId, input.originEpisodeId);
  }
  if (input.kind === "workbench-export") {
    // 动态 import 断环:main-workbench-export 反向依赖本件的 pushWorkbenchExportStatus
    const { handleWorkbenchExport } = await import("./main-workbench-export");
    return handleWorkbenchExport(input.originProjectId, input.originEpisodeId);
  }
  if (input.kind === "final-video-open") {
    // 1201 第三期 R8(主会话 1202 裁定):画布内预看成片——不另起 IPC 通道,挂在现有通道;
    // note=requestId(页面生成,暂存槽对号用)。宿主件 main-final-video(独立媒体桥会话)
    const { handleFinalVideoOpen } = await import("./main-final-video");
    return handleFinalVideoOpen(input.originProjectId, input.originEpisodeId, input.note);
  }
  if (input.kind === "final-video-prewarm") {
    // 1215 预看成片首开提速(桥 AC-3):宿主在画布装好后经同一通道发一次——把主进程那一下同步读
    // 存盘从「点击」挪到点击之前(main-final-video 预读并缓存);不开会话、不推暂存、零写入
    const { prewarmFinalVideo } = await import("./main-final-video");
    return prewarmFinalVideo(input.originProjectId, input.originEpisodeId);
  }
  throw new Error(`工作台桥动作未知: ${input.kind}`);
}

// ── 存盘唯一写入口(互斥锁段;白名单测试钉:AC-P3 ⑤) ─────────────────────────

let broadcastWindows: () => RemotionStudioEditingUpdateWindow[] = () => [];

/** main.ts 注入广播窗清单(BrowserWindow.getAllWindows() 适配到结构面) */
export function bindWorkbenchBroadcastWindows(getWindows: () => RemotionStudioEditingUpdateWindow[]): void {
  broadcastWindows = getWindows;
}

export async function persistWorkbenchEditingRevision(
  project: EditingProjectV1,
  options: { dataRoot?: string } = {},
): Promise<void> {
  const editingPath = resolveDataFilePath(options.dataRoot ?? getDataDir(), `_p/${project.projectId}/editing`);
  await withFileStorageMutationLock(editingPath, async () => {
    let raw: unknown = null;
    try {
      raw = JSON.parse(await fs.readFile(editingPath, "utf8")) as unknown;
    } catch {
      raw = null; // 首次存盘:文件尚不存在
    }
    const state = raw !== null && isRecord(raw) && isRecord(raw.state) ? { ...raw.state } : (raw !== null ? { ...raw } : {});
    const nextState = applyWorkbenchSaveProject(state, project, validateEditingProject);
    const nextRaw = raw !== null && isRecord(raw) && isRecord(raw.state)
      ? { ...raw, state: nextState }
      : { state: nextState };
    const temporaryPath = `${editingPath}.${process.pid}.tmp`;
    await fs.writeFile(temporaryPath, `${JSON.stringify(nextRaw, null, 2)}\n`, "utf8");
    await fs.rename(temporaryPath, editingPath);
    broadcastRemotionStudioEditingUpdated(broadcastWindows(), {
      projectId: project.projectId,
      chapterId: project.episodeId,
      revision: project.revision,
    }, (error) => {
      console.error("[workbench] editing revision notification failed", error);
    });
  });
}

// ── IPC(comfy-workbench:bridge-action;渲染层经 preload.comfyWorkbench) ─────

const WORKBENCH_BRIDGE_ACTION_CHANNEL = "comfy-workbench:bridge-action";

export function registerWorkbenchChapterIpcHandlers(): void {
  // 就地注册(单通道,体量小不另开 ipc 模块;static import electron——本件不进
  // 单测面,纯判定已外移 main-workbench-chapter-pure.ts)
  ipcMain.handle(WORKBENCH_BRIDGE_ACTION_CHANNEL, async (_event, payload: unknown) => {
    const validated = validateActionPayload(payload);
    return handleWorkbenchBridgeAction(validated);
  });
}

function validateActionPayload(payload: unknown): { kind: string; note: string; originProjectId: string; originEpisodeId: string } {
  if (!payload || typeof payload !== "object") throw new Error("工作台桥动作载荷必须是对象");
  const record = payload as Record<string, unknown>;
  const kind = String(record.kind ?? "");
  if (kind !== "workbench-open" && kind !== "workbench-save" && kind !== "workbench-export"
    && kind !== "final-video-open" && kind !== "final-video-prewarm") throw new Error(`工作台桥动作未知: ${kind}`); // final-video-open=第三期 R8 预看成片;final-video-prewarm=1215 预读
  const originProjectId = String(record.originProjectId ?? "");
  const originEpisodeId = String(record.originEpisodeId ?? "");
  if (!originProjectId.trim() || !originEpisodeId.trim()) throw new Error("工作台桥动作缺来源项目/章节");
  return { kind, note: String(record.note ?? ""), originProjectId, originEpisodeId };
}
