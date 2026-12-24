// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

/**
 * bridge 回写消费器(09-09 comfyui-frontend-swap 阶段1 渲染层接线):
 * 轮询 sidecar 收件箱(引擎 manying_generated 落盘项)→ 复用既有链
 * (persistComfyImage=media/ai-image/+媒体库+ledger;分镜=updateStoryboard
 * +mediaTask 台账)→ ack 清理。落账口径与旧画布一致,零新语义。
 */

import { toast } from "sonner";

import type { ComfyBridgeWritebackItem } from "@/types/comfy-engine";
import { persistComfyImage } from "@/lib/comfyui/comfy/comfy-execute";
import { landH3ShotVideo, probeH3VideoDurationUs } from "@/lib/comfyui/h3/h3-shot-landing";
import { runH3VideoCandidateMachineCheck } from "@/lib/comfyui/h3/h3-video-machine-check";
import { getProjectFilesBridge } from "@/lib/bridge/project-files";
import { parseProjectFileUrl } from "@/lib/upscale/project-file-url";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { storyboardSourceFingerprint } from "@/stores/studio/studio-store-continuity-helpers";
import type { StoryboardItem } from "@/types/studio";

export interface ComfyBridgeWritebackConsumerClient {
  getBridgeWritebacks(cursor: number, projectId?: string | null): Promise<{ cursor: number; items: ComfyBridgeWritebackItem[] } | null>;
  ackBridgeWritebacks(upTo: number, ids?: number[]): Promise<number | null>;
}

export interface ConsumeComfyBridgeWritebacksDeps {
  client: ComfyBridgeWritebackConsumerClient;
  storyboards: () => StoryboardItem[];
  /** 分镜落账(默认实现=updateStoryboard+mediaTask 台账,镜像 image-workflow-slice)。 */
  applyToStoryboard: (storyboardId: string, url: string, item: ComfyBridgeWritebackItem) => void;
  applyVideoToStoryboard: (
    storyboardId: string,
    url: string,
    item: ComfyBridgeWritebackItem,
    policy: string,
    h3DurationUs?: number,
  ) => void;
  /** 主进程 ffprobe；桥不可用或探测失败时返回 null，保留 v1 降级。 */
  probeVideoDuration: (url: string) => Promise<number | null>;
  /** 1201 候选门:视频落账后的机检挂点(缺省=runH3VideoCandidateMachineCheck);
   *  测试桩注入。机检函数契约永不抛错,消费器侧仍防御性兜底。 */
  runMachineCheck?: (candidateId: string) => Promise<unknown>;
  projectId: () => string | null;
  writeProjectBinary: (projectId: string, relativePath: string, bytes: ArrayBuffer) => Promise<{
    success: boolean;
    url?: string;
    error?: string;
  }>;
  persist: (b64: string, title: string, options: {
    source: string;
    prompt: string;
    projectId: string;
    bridgeItemId: number;
    isProjectCurrent: () => boolean;
  }) => Promise<{ url: string | null }>;
  notify: (kind: "storyboard" | "media" | "memory" | "error", detail: string) => void;
  /** 退避计时用的时钟(缺省 Date.now);测试拨表用。 */
  now?: () => number;
}

/**
 * 回写目标解析:①精确 storyboard.id;②「S02」/「2」=index 全局唯一匹配
 * (跨章歧义=不解析,提示用 id)。镜号口径=显示用 S{index}。
 */
export function parseShotTarget(target: string | undefined, storyboards: StoryboardItem[]): string | null {
  const raw = (target ?? "").trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const byId = storyboards.find((item) => item.id.toLowerCase() === lower);
  if (byId) return byId.id;
  const match = /^(?:s\s*)?(\d{1,3})$/i.exec(raw);
  if (match) {
    const index = Number.parseInt(match[1], 10);
    const candidates = storyboards.filter((item) => item.index === index);
    if (candidates.length === 1) return candidates[0].id;
  }
  return null;
}

function defaultApplyToStoryboard(storyboardId: string, url: string, item: ComfyBridgeWritebackItem): void {
  const store = useStudioStore.getState();
  const storyboard = store.storyboards.find((entry) => entry.id === storyboardId);
  if (!storyboard) return;
  store.updateStoryboard(storyboardId, { mediaRef: { kind: "image", path: url } });
  const checkpointRef = `comfy-bridge:${item.id}`;
  const taskId = store.startMediaTask({
    kind: "storyboardImage",
    targetId: storyboardId,
    episodeId: storyboard.episodeId,
    provider: "image",
    checkpointRef,
    inputFingerprint: storyboard ? storyboardSourceFingerprint(storyboard) : undefined,
  });
  store.finishMediaTask(taskId, {
    outputRef: url,
    outputRefs: [url],
    checkpointRef,
  });
}

function defaultApplyVideoToStoryboard(
  storyboardId: string,
  url: string,
  item: ComfyBridgeWritebackItem,
  policy: string,
  h3DurationUs?: number,
): void {
  // 1115 fire F2③:落账真身抽至 h3-shot-landing(消费器/远端直落/存量配对挂载
  // 三处共用;本包装仅保持 deps 注入面签名不变,逐字段语义零改)。
  landH3ShotVideo({
    storyboardId,
    url,
    policy,
    h3DurationUs,
    bridgeItemId: item.id,
    originProjectId: item.meta?.originProjectId as string | undefined,
  });
}

function decodeBase64(value: string): ArrayBuffer {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

function safePathSegment(value: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) throw new Error("视频回写目标路径不合法");
  return value;
}

function videoPolicy(item: ComfyBridgeWritebackItem): string {
  if (item.kind && item.kind !== "video") throw new Error("视频回写类型不合法");
  const policy = item.meta?.policy;
  if (typeof policy !== "string" || !policy.trim()) return "ambient";
  if (!/^[A-Za-z0-9._-]+$/.test(policy)) throw new Error("视频回写策略名不合法");
  return policy;
}

function assertVideoSubfolder(item: ComfyBridgeWritebackItem, storyboard: StoryboardItem): void {
  const expected = `video/漫影/${storyboard.episodeId}/${storyboard.id}`;
  // 1116 F2③ 同源容错:Win 引擎 normpath 反斜杠回包(与批量器直落匹配同修;
  // execute.py 边界归一为正,此处双保险防旧引擎侧形状)。
  const actual = String(item.meta?.subfolder ?? "").replace(/\\/g, "/");
  if (actual !== expected) throw new Error("视频回写产物路径不在白名单");
}

let pendingAck: number[] = [];
const warnedRetainedItems = new Set<number>();
let consuming = false;
// 1207 AC-2(design §3.2):在途的那一轮(只给 waitForComfyBridgeWritebacksIdle 等它结束用)。
// 重叠守卫仍以 consuming 为准,语义不动。
let inFlight: Promise<unknown> | null = null;

// 1203 成片役后续(问题②次级修法):落账失败后的退避与提示去重。失败项不 ack、收件箱持久,
// 但画布每 5 秒一拍都会把收件箱全部载荷(实测单条 46MB)原样取回再试,并弹一条错误提示——
// 等于每拍一次整包下载加一条 toast,没有上限。这里 5 秒起翻倍、封顶 60 秒(名义值:下一拍才复查,
// 按 5 秒拍点实际间隔约 9/14/23/41/64 秒,仍封顶);退避按项目记
// (因切项目而失败的不退避,切回原项目下一拍即处理);同一条失败首次必提示,之后只在
// 失败内容变化或每第 5 次连续失败时再提示。
const RETRY_BACKOFF_BASE_MS = 5_000;
const RETRY_BACKOFF_MAX_MS = 60_000;
const RETRY_NOTIFY_EVERY = 5;
let retryBackoffMs = 0;
let retryNotBefore = 0;
let retryAttempts = 0;
let retryLastDetail = "";
let retryProjectId: string | null = null;

function resetRetryBackoff(): void {
  retryBackoffMs = 0;
  retryNotBefore = 0;
  retryAttempts = 0;
  retryLastDetail = "";
  retryProjectId = null;
}

export function resetComfyBridgeCursorForTests(): void {
  pendingAck = [];
  warnedRetainedItems.clear();
  consuming = false;
  inFlight = null;
  resetRetryBackoff();
}

/**
 * 等在途的那一轮回写消费结束(没有在途=立即返回)。不消费、不改收件箱。
 * 在途那一轮抛错:失败它自己通知过,这里吞掉、只等它结束(不卡死)。
 */
export async function waitForComfyBridgeWritebacksIdle(): Promise<void> {
  while (inFlight) {
    try {
      await inFlight;
    } catch {
      // 在途那一轮的失败它自己通知过;这里只等它结束
    }
  }
}

export async function consumeComfyBridgeWritebacks(
  deps: Partial<ConsumeComfyBridgeWritebacksDeps> = {},
): Promise<{ processed: number; landed: number }> {
  if (consuming) return { processed: 0, landed: 0 };
  consuming = true;
  const run = consumeComfyBridgeWritebacksOnce(deps);
  inFlight = run;
  try {
    return await run;
  } finally {
    consuming = false;
    // 只在同一轮才清:复位函数(或后来的某一轮)已经换掉它了,这一轮不许把别人的在途记录抹掉
    if (inFlight === run) inFlight = null;
  }
}

async function retryBridgeAck(resolved: ConsumeComfyBridgeWritebacksDeps): Promise<boolean> {
  if (pendingAck.length === 0) return true;
  try {
    const deleted = await resolved.client.ackBridgeWritebacks(Math.max(...pendingAck), [...pendingAck]);
    if (deleted === null) throw new Error("回写确认失败,下轮重试");
    pendingAck = []; // 0 also succeeds: the previous response may have been lost.
    return true;
  } catch (error) {
    resolved.notify("error", error instanceof Error ? error.message : String(error));
    return false;
  }
}

/**
 * 收件箱里的待取项,一页接一页(1225):sidecar 一页只回一截,回包说「后面还有」就照游标取下一页、取空为止。
 * tally.offered 记这一轮收件箱一共交来多少件(含保留不导入的、失败之后没处理的)。消费器中途 break 会关掉
 * 这个迭代器,后面的页不再取。
 */
async function* inboxItems(
  client: ComfyBridgeWritebackConsumerClient,
  projectId: string | null,
  first: { cursor: number; items: ComfyBridgeWritebackItem[]; more?: boolean },
  tally: { offered: number },
  isProjectCurrent: () => boolean,
): AsyncGenerator<ComfyBridgeWritebackItem> {
  let cursor = 0;
  let page = first;
  for (;;) {
    tally.offered += page.items.length;
    yield* page.items;
    // 回包没说「后面还有」、游标不动,或下一页取不到:到此为止。
    if (page.more !== true || page.cursor <= cursor) return;
    if (!isProjectCurrent()) return; // 活动项目切走了:旧项目的下一页不取
    cursor = page.cursor;
    const next = await client.getBridgeWritebacks(cursor, projectId).catch(() => null);
    if (!next || next.items.length === 0) return;
    page = next;
  }
}

async function consumeComfyBridgeWritebacksOnce(
  deps: Partial<ConsumeComfyBridgeWritebacksDeps>,
): Promise<{ processed: number; landed: number }> {
  const resolved: ConsumeComfyBridgeWritebacksDeps = {
    client: deps.client ?? { getBridgeWritebacks: async () => null, ackBridgeWritebacks: async () => 0 },
    storyboards: deps.storyboards ?? (() => useStudioStore.getState().storyboards),
    applyToStoryboard: deps.applyToStoryboard ?? defaultApplyToStoryboard,
    applyVideoToStoryboard: deps.applyVideoToStoryboard ?? defaultApplyVideoToStoryboard,
    probeVideoDuration: deps.probeVideoDuration ?? probeH3VideoDurationUs,
    runMachineCheck: deps.runMachineCheck ?? ((candidateId: string) => runH3VideoCandidateMachineCheck(candidateId)),
    projectId: deps.projectId ?? (() => useProjectStore.getState().activeProjectId),
    writeProjectBinary:
      deps.writeProjectBinary ??
      (async (projectId, relativePath, bytes) => {
        const bridge = getProjectFilesBridge();
        if (!bridge) return { success: false, error: "项目文件桥不可用" };
        return bridge.writeBinary({ projectId, relativePath, bytes });
      }),
    persist: deps.persist ?? ((b64, title, options) => persistComfyImage(b64, title, options)),
    notify:
      deps.notify ??
      ((kind, detail) => {
        if (kind === "storyboard") toast.success(`ComfyUI 画布出图已回写分镜(${detail})`);
        else if (kind === "media") toast.success("ComfyUI 画布出图已存入项目媒体(未指定回写分镜)");
        else if (kind === "memory") toast.warning("ComfyUI 画布出图仅内存预览(无活动项目,未能落盘)");
        else toast.error(`ComfyUI 画布回写消费失败:${detail}`);
      }),
    now: deps.now ?? (() => Date.now()),
  };
  const now = resolved.now ?? (() => Date.now());
  const projectId = resolved.projectId();
  let projectChanged = false;
  const unsubscribe = useProjectStore.subscribe((state, previous) => {
    if (!deps.projectId && state.activeProjectId !== previous.activeProjectId) projectChanged = true;
  });
  const isProjectCurrent = () => !projectChanged && resolved.projectId() === projectId;
  const assertProjectCurrent = () => {
    if (!isProjectCurrent()) throw new Error("活动项目已切换,回写保留待原项目重试");
  };
  try {
    if (!(await retryBridgeAck(resolved)) || !projectId || !isProjectCurrent()) {
      return { processed: 0, landed: 0 };
    }
    // 退避窗内不取件(已落账项的 ack 重试上面已经跑过);窗按项目记,别的项目不受牵连。
    if (retryProjectId === projectId && now() < retryNotBefore) {
      return { processed: 0, landed: 0 };
    }
    // Retained foreign/legacy items may have lower IDs than this project's last
    // success. Re-read pending items, and acknowledge only completed exact IDs.
    // 带上活动项目:不属于它的回写只回元数据(1225,积压的整箱载荷曾把渲染进程撑爆)。
    const first = await resolved.client.getBridgeWritebacks(0, projectId).catch(() => null);
    if (!first) return { processed: 0, landed: 0 };
    if (first.items.length === 0) {
      resetRetryBackoff();
      return { processed: 0, landed: 0 };
    }
    let landed = 0;
    const offered = { offered: 0 };
    let failed = false;
    // 这一轮头一回见到的「保留不导入」件,按原因计数,一轮各弹一条汇总(积压的上百件逐件弹会淹掉提示区)
    const retained = { noOrigin: 0, foreign: 0 };
    const completedIds: number[] = [];
    for await (const item of inboxItems(resolved.client, projectId, first, offered, isProjectCurrent)) {
      try {
        assertProjectCurrent();
        const originProjectId = item.meta?.originProjectId;
        if (typeof originProjectId !== "string" || !originProjectId.trim() || originProjectId !== projectId) {
          if (!warnedRetainedItems.has(item.id)) {
            warnedRetainedItems.add(item.id);
            if (typeof originProjectId !== "string" || !originProjectId.trim()) retained.noOrigin += 1;
            else retained.foreign += 1;
          }
          continue;
        }
        warnedRetainedItems.delete(item.id);
        const targetId = parseShotTarget(item.shotTarget, resolved.storyboards());
        const store = useStudioStore.getState();
        // 1201 候选门:alreadyApplied=「该 bridgeItemId 的候选存在即已应用,不看
        // state」——候选先落语义下二次消费不得重复落盘(state 可能还是
        // pending-review 等人审,幂等键与状态解耦)。
        const alreadyApplied = item.videoB64
          ? store.videoCandidates.some((entry) => entry.provider === "h3-comfyui"
            && entry.meta?.bridgeItemId === item.id
            && entry.meta.originProjectId === projectId && entry.meta.storyboardId === targetId
            && typeof entry.filePath === "string" && parseProjectFileUrl(entry.filePath)?.projectId === projectId)
          : Boolean(item.imageB64 && targetId && store.mediaTasks.some((task) => task.kind === "storyboardImage"
            && task.status === "success" && task.targetId === targetId && task.checkpointRef === `comfy-bridge:${item.id}`
            && typeof task.outputRef === "string" && parseProjectFileUrl(task.outputRef)?.projectId === projectId));
        if (alreadyApplied) {
          completedIds.push(item.id);
          continue;
        }
        if (item.videoB64) {
          const storyboardId = parseShotTarget(item.shotTarget, resolved.storyboards());
          if (!storyboardId) throw new Error(`找不到视频回写目标:${item.shotTarget ?? ""}`);
          const storyboard = resolved.storyboards().find((entry) => entry.id === storyboardId);
          if (!storyboard) throw new Error(`分镜不存在:${storyboardId}`);
          assertVideoSubfolder(item, storyboard);
          const policy = videoPolicy(item);
          const version = useStudioStore.getState().videoCandidates.filter(
            (candidate) => candidate.provider === "h3-comfyui" && candidate.trackId === storyboard.trackId,
          ).length + 1;
          const timestamp = item.ts ?? Date.now();
          const relativePath = [
            "remotion",
            "outputs",
            "shots",
            safePathSegment(storyboard.episodeId),
            safePathSegment(storyboard.id),
            "h3",
            `${policy}_v${version}_${timestamp}.mp4`,
          ].join("/");
          const written = await resolved.writeProjectBinary(projectId, relativePath, decodeBase64(item.videoB64));
          assertProjectCurrent();
          if (!written.success || !written.url || parseProjectFileUrl(written.url)?.projectId !== projectId) {
            throw new Error(written.error ?? "项目视频落盘失败");
          }
          const h3DurationUs = await resolved.probeVideoDuration(written.url).catch(() => null);
          assertProjectCurrent();
          if (!resolved.storyboards().some((entry) => entry.id === storyboardId && entry.episodeId === storyboard.episodeId)) {
            throw new Error(`分镜不存在或所属章节已变化:${storyboardId}`);
          }
          resolved.applyVideoToStoryboard(storyboardId, written.url, item, policy, h3DurationUs ?? undefined);
          // 1201 候选门:落账后按 meta.bridgeItemId 找回候选 id → 机检(design §4 行 4)
          const landedCandidate = useStudioStore.getState().videoCandidates.find((entry) =>
            entry.provider === "h3-comfyui"
            && entry.meta?.bridgeItemId === item.id
            && entry.meta.originProjectId === projectId
            && entry.meta.storyboardId === storyboardId
            && entry.filePath === written.url);
          if (landedCandidate) {
            try {
              await resolved.runMachineCheck?.(landedCandidate.id);
            } catch {
              // 机检函数契约永不抛错;此处防御性兜底,不阻断消费与 ack
            }
          }
          resolved.notify("storyboard", `${item.shotTarget ?? storyboardId} 单镜视频已回收入项目(${policy} 档)`);
          landed += 1;
        } else if (item.imageB64) {
          const storyboardId = parseShotTarget(item.shotTarget, resolved.storyboards());
          const episodeId = resolved.storyboards().find((entry) => entry.id === storyboardId)?.episodeId;
          if (item.shotTarget?.trim() && !storyboardId) {
            throw new Error(`找不到图片回写目标:${item.shotTarget}`);
          }
          const title = item.shotTarget ? `comfy-${item.shotTarget}` : "comfy-canvas";
          const persisted = await resolved.persist(item.imageB64, title, {
            source: "comfy-bridge",
            prompt: item.prompt ?? "",
            projectId,
            bridgeItemId: item.id,
            isProjectCurrent,
          });
          assertProjectCurrent();
          if (!persisted.url || parseProjectFileUrl(persisted.url)?.projectId !== projectId) {
            throw new Error("项目图片落盘失败,回写已保留待重试");
          }
          if (storyboardId) {
            if (!resolved.storyboards().some((entry) => entry.id === storyboardId && entry.episodeId === episodeId)) {
              throw new Error(`分镜不存在或所属章节已变化:${storyboardId}`);
            }
            resolved.applyToStoryboard(storyboardId, persisted.url, item);
            resolved.notify("storyboard", item.shotTarget ?? storyboardId);
            landed += 1;
          } else {
            resolved.notify("media", "");
          }
        } else {
          throw new Error("回写缺少图片或视频内容,保留待重试");
        }
        completedIds.push(item.id);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        if (isProjectCurrent()) {
          // 当前项目内的落账失败:进退避;提示按「首次必出,之后内容变化或每第 5 次连续失败再出」去重。
          // 计数按项目从零记:不继承别的项目留下的次数、文案与退避窗
          if (retryProjectId !== projectId) resetRetryBackoff();
          retryAttempts += 1;
          const shouldNotify =
            retryAttempts === 1 || detail !== retryLastDetail || retryAttempts % RETRY_NOTIFY_EVERY === 0;
          retryLastDetail = detail;
          if (shouldNotify) resolved.notify("error", detail);
          retryBackoffMs = Math.min(RETRY_BACKOFF_MAX_MS, retryBackoffMs ? retryBackoffMs * 2 : RETRY_BACKOFF_BASE_MS);
          retryNotBefore = now() + retryBackoffMs;
          retryProjectId = projectId;
        } else {
          // 因活动项目切走而失败:提示照旧、不退避(切回原项目下一拍即处理)
          resolved.notify("error", detail);
        }
        failed = true;
        break; // 落账失败即停:不 ack,下次轮询从该项重试(收件箱持久);后面的页也不再取
      }
    }
    if (retained.noOrigin > 0) resolved.notify("error", `${retained.noOrigin} 件回写缺少来源项目,已保留且未自动导入`);
    if (retained.foreign > 0) resolved.notify("error", `${retained.foreign} 件回写属于其他项目,已保留待原项目处理`);
    // 一轮无失败即清退避——但只清本项目记下的那份:别的项目的成功一轮说明不了本项目的失败项
    if (!failed && (retryProjectId === null || retryProjectId === projectId)) resetRetryBackoff();
    if (completedIds.length > 0) {
      pendingAck = completedIds;
      await retryBridgeAck(resolved);
    }
    return { processed: offered.offered, landed };
  } finally {
    unsubscribe();
  }
}
