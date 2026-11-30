/**
 * 第四期 P4:后期制作工作台导出(通道 b,默认)宿主件。
 *
 * 「导出成片」链路:页面存盘管线(P3 SAVE)→ workbench-export 动作(note=saveId)
 * → ComfyCanvasStudio.handlerFor → IPC comfy-workbench:bridge-action → 本件
 * runWorkbenchExport:
 *  1. 前置清单(U3 裁定豁免 video-use/HyperFrames gate,以此替代;任一不满足
 *     逐项可读拒,绝不静默失败):
 *       ① 本章工程已存盘且可编译、全镜 current slot 成功且身份一致
 *          (loadChapterStudioProjection 复用校验段;**不建 Studio、不写投影文件**);
 *       ② Remotion Headless Shell 就绪(probeStatus);
 *       ③ Remotion bundle manifest 在(contentHash/templateVersion);
 *       ④ 章 RemotionChapterManifestV2 在。
 *  2. 全绿 → runChapterVideoEnqueueChain(skipVideoUseGate=true) 入持久队列
 *     (渲染、证据、质检走同一条持久队列,不动;native-bridge 已抽出链函数)。
 *  3. 导出状态 {state, progress, message, finalPath} 经
 *     pushWorkbenchExportStatus(main-workbench-chapter 的 sidecar 面)进 P3 上下文
 *     端点,页面 GET /comfy/bridge/workbench 轮询(结果环 message 200 字上限
 *     带不了进度);入队后宿主有界轮询(2s×750=1500s,对齐产线桥墙)跟随队列。
 *  4. 成片登记(AC14「登记可查」):job succeeded → finalPath 写进
 *     studio-workflow store 的 agentWorkData(productionPlan「本地成片输出: <path>」
 *     行,幂等不重复追加;studio-flow-data.ts:293-299 从同一存盘读回)。
 */
import {
  loadChapterStudioProjection,
  readEditingProjectSnapshot,
} from "./main-chapter-projection";
import {
  getRemotionChapterJob,
  runChapterVideoEnqueueChain,
} from "./main-native-bridge";
import {
  buildExportChecklist,
  buildFinalExportRegistrationData,
  isTerminalExportStatus,
  nextExportStatus,
  shouldRegisterFinalExport,
  type WorkbenchExportStatusV1,
} from "./main-workbench-export-pure";
import { readStudioWorkflowStore, writeStudioWorkflowStore } from "../storage/studio-workflow-store-io";
import { pushWorkbenchExportStatus } from "./main-workbench-chapter";
import { getDataDir } from "./main-paths";
import type { EditingProjectV1 } from "../../types/editing";

/** 产线桥墙(有界轮询上限;workflow 桥同款口径) */
const EXPORT_POLL_TIMEOUT_MS = 1500_000;
const EXPORT_POLL_INTERVAL_MS = 2_000;

async function requireStoredProject(projectId: string, chapterId: string): Promise<EditingProjectV1> {
  const stored = await readEditingProjectSnapshot({ projectId, chapterId });
  if (!stored) {
    throw new Error("前置清单① 本章工程未存盘(先在工作台保存一次再导出)");
  }
  return stored;
}

export interface WorkbenchExportOutcome {
  ok: boolean;
  message: string;
}

export async function handleWorkbenchExport(
  projectId: string,
  episodeId: string,
  options: { dataRoot?: string; now?: () => number } = {},
): Promise<WorkbenchExportOutcome> {
  const now = options.now ?? Date.now;
  const items: Array<{ name: string; ok: boolean; message?: string }> = [];
  let projection: Awaited<ReturnType<typeof loadChapterStudioProjection>> | null = null;
  // 前置清单①:本章工程已存盘且可编译、全镜 current slot 成功且身份一致
  try {
    const stored = await requireStoredProject(projectId, episodeId);
    items.push({ name: "① 本章工程已存盘", ok: true });
    projection = await loadChapterStudioProjection({ projectId, chapterId: episodeId, revision: stored.revision });
    items.push({ name: "①b 工程可编译且全镜 current slot 成功且身份一致", ok: true });
  } catch (error) {
    items.push({
      name: "① 本章工程已存盘且可编译、全镜 current slot 身份一致",
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    });
  }
  // 前置清单②③④:Headless Shell / bundle manifest / 章 manifest(经入队链逐项探)
  // ——链函数自带 ②③④ 检查与可读拒绝;这里先跑链上的纯探针部分,失败即构成清单项。
  // (链函数在全绿后重复读 manifest/run job,均为幂等只读。)
  let chain: Awaited<ReturnType<typeof runChapterVideoEnqueueChain>> | null = null;
  if (projection) {
    chain = await runChapterVideoEnqueueChain({
      context: {
        projectId,
        chapterId: episodeId,
        revision: projection.input.editingRevision,
        plan: projection.plan,
        currentShotSlots: projection.currentShotSlots,
      },
      skipVideoUseGate: true, // U3 裁定:工作台导出豁免 video-use/HyperFrames gate
    });
    if (!chain.accepted) {
      items.push({ name: "②③④ 渲染运行时前置(Headless Shell/bundle manifest/章 manifest)", ok: false, message: chain.message });
    } else {
      items.push({ name: "②③④ 渲染运行时前置(Headless Shell/bundle manifest/章 manifest)", ok: true });
    }
  }
  const checklist = buildExportChecklist(items);
  if (!checklist.ok || !chain || !chain.accepted) {
    await pushWorkbenchExportStatus({
      state: "precheck-failed",
      progress: 0,
      message: checklist.summary,
    });
    return { ok: false, message: checklist.summary };
  }
  const jobId = (chain.job as { jobId?: string }).jobId ?? "";
  await pushWorkbenchExportStatus({
    state: "queued",
    progress: 0,
    message: `已入持久队列: ${jobId}`,
  });
  // 有界轮询:跟随持久队列 job(进度/终态/成片登记),状态推上下文端点
  void followChapterJob({ projectId, episodeId, jobId, dataRoot: options.dataRoot ?? getDataDir(), startedAt: now() });
  return { ok: true, message: `导出已入队: ${jobId}` };
}

/** 有界轮询持久队列 job:状态推 sidecar;终态做成片登记(幂等)。 */
async function followChapterJob(input: {
  projectId: string;
  episodeId: string;
  jobId: string;
  dataRoot: string;
  startedAt: number;
}): Promise<void> {
  let previous: WorkbenchExportStatusV1 | null = null;
  const tick = async (): Promise<void> => {
    const job = getRemotionChapterJob(input.jobId) ?? null;
    const status = nextExportStatus({ job, jobId: input.jobId, enqueuedMessage: "已入持久队列" });
    const changed = !previous
      || previous.state !== status.state
      || previous.progress !== status.progress
      || previous.finalPath !== status.finalPath;
    if (changed) {
      await pushWorkbenchExportStatus(status).catch((error: unknown) => {
        console.error("[workbench-export] status push failed", error);
      });
      previous = status;
    }
    if (isTerminalExportStatus(status)) {
      if (status.state === "succeeded" && status.finalPath) {
        await registerFinalExport(input.projectId, input.episodeId, status.finalPath, input.dataRoot);
      }
      return;
    }
    if (Date.now() - input.startedAt > EXPORT_POLL_TIMEOUT_MS) {
      await pushWorkbenchExportStatus({
        state: status.state,
        progress: status.progress,
        message: `导出轮询超出有界窗口(${EXPORT_POLL_TIMEOUT_MS / 1000}s),队列仍在跑;可从持久队列查询`,
        finalPath: status.finalPath,
      }).catch(() => undefined);
      return;
    }
    setTimeout(() => { void tick(); }, EXPORT_POLL_INTERVAL_MS);
  };
  await tick();
}

/** 成片登记(幂等):agentWorkData.productionPlan 追加「本地成片输出: <path>」行。
 *  写入走 studio-workflow 分片感知写回(CLI 同款:全项目读→改→信封原样写,
 *  version 原样保留;信封 {state,version},与 writeStudioWorkflowStore 校验一致)。 */
export async function registerFinalExport(
  projectId: string,
  episodeId: string,
  finalPath: string,
  dataRoot?: string,
): Promise<void> {
  const root = dataRoot ?? getDataDir();
  const envelope = readStudioWorkflowStore(root, projectId);
  const state = envelope?.state ?? {};
  const entries = Array.isArray(state.agentWorkData) ? state.agentWorkData : [];
  if (!shouldRegisterFinalExport(entries, episodeId, finalPath)) return;
  const item = {
    id: `workbench-export-${Date.now().toString(36)}`,
    key: "productionPlan",
    episodeId,
    data: buildFinalExportRegistrationData(finalPath),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  const nextState = { ...state, agentWorkData: [...entries, item] };
  writeStudioWorkflowStore(root, projectId, JSON.stringify({ state: nextState, version: envelope?.version ?? 0 }));
}
