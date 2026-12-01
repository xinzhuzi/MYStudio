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
  getBridgeWritebacks(cursor: number): Promise<{ cursor: number; items: ComfyBridgeWritebackItem[] } | null>;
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

export function resetComfyBridgeCursorForTests(): void {
  pendingAck = [];
  warnedRetainedItems.clear();
  consuming = false;
}

export async function consumeComfyBridgeWritebacks(
  deps: Partial<ConsumeComfyBridgeWritebacksDeps> = {},
): Promise<{ processed: number; landed: number }> {
  if (consuming) return { processed: 0, landed: 0 };
  consuming = true;
  try {
    return await consumeComfyBridgeWritebacksOnce(deps);
  } finally {
    consuming = false;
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
  };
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
    // Retained foreign/legacy items may have lower IDs than this project's last
    // success. Re-read pending items, and acknowledge only completed exact IDs.
    const reply = await resolved.client.getBridgeWritebacks(0).catch(() => null);
    if (!reply || reply.items.length === 0) return { processed: 0, landed: 0 };
    let landed = 0;
    const completedIds: number[] = [];
    for (const item of reply.items) {
      try {
        assertProjectCurrent();
        const originProjectId = item.meta?.originProjectId;
        if (typeof originProjectId !== "string" || !originProjectId.trim() || originProjectId !== projectId) {
          if (!warnedRetainedItems.has(item.id)) {
            warnedRetainedItems.add(item.id);
            resolved.notify("error", typeof originProjectId !== "string" || !originProjectId.trim()
              ? "回写缺少来源项目,已保留且未自动导入"
              : "回写属于其他项目,已保留待原项目处理");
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
        resolved.notify("error", error instanceof Error ? error.message : String(error));
        break; // 落账失败即停:不 ack,下次轮询从该项重试(收件箱持久)
      }
    }
    if (completedIds.length > 0) {
      pendingAck = completedIds;
      await retryBridgeAck(resolved);
    }
    return { processed: reply.items.length, landed };
  } finally {
    unsubscribe();
  }
}
