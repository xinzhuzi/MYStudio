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
import { mutateStudioWorkflowStore } from "../storage/studio-workflow-store-io";
import { isStudioWorkflowProjectProtected } from "../storage/studio-workflow-project-gate";
import { getStudioWorkflowMainSaveService } from "../storage/studio-workflow-main-save-registry";
import { pushWorkbenchExportStatus } from "./main-workbench-chapter";
import { getDataDir, projectLocationStore } from "./main-paths";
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
  void followChapterJob({ projectId, episodeId, jobId, dataRoot: options.dataRoot ?? getDataDir(), startedAt: now() })
    .catch((error: unknown) => {
      console.error("[workbench-export] job follower failed", error);
    });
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
        try {
          await registerFinalExport(input.projectId, input.episodeId, status.finalPath, input.dataRoot);
        } catch (error) {
          // 登记失败不能静默(也不能变成主进程未处理拒绝):留痕并把可读原因推给页面。
          console.error("[workbench-export] final export registration failed", error);
          const reason = error instanceof Error ? error.message : String(error);
          await pushWorkbenchExportStatus({
            state: "succeeded",
            progress: 1,
            message: `成片渲染完成，但成片登记失败: ${reason}`,
            finalPath: status.finalPath,
          }).catch((pushError: unknown) => {
            console.error("[workbench-export] failure status push failed", pushError);
          });
        }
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
    setTimeout(() => {
      void tick().catch((error: unknown) => {
        console.error("[workbench-export] poll tick failed", error);
      });
    }, EXPORT_POLL_INTERVAL_MS);
  };
  await tick();
}

/**
 * 成片登记信封变换:agentWorkData.productionPlan 追加「本地成片输出: <path>」行(幂等)。
 * 已登记返回 null(无需写盘)。
 */
export function appendFinalExportRegistration(
  envelope: { state: Record<string, unknown>; version: number } | null,
  episodeId: string,
  finalPath: string,
): string | null {
  const state = envelope?.state ?? {};
  const entries = Array.isArray(state.agentWorkData) ? state.agentWorkData : [];
  if (!shouldRegisterFinalExport(entries, episodeId, finalPath)) return null;
  const now = Date.now();
  const item = {
    id: `workbench-export-${now.toString(36)}`,
    key: "productionPlan",
    episodeId,
    data: buildFinalExportRegistrationData(finalPath),
    createdAt: now,
    updatedAt: now,
  };
  return JSON.stringify({ state: { ...state, agentWorkData: [...entries, item] }, version: envelope?.version ?? 0 });
}

/** 成片登记(幂等):agentWorkData.productionPlan 追加「本地成片输出: <path>」行。
 *  未受保护项目走同一项目 gate 内的完整读→同步改→分片写回,version 原样保留;
 *  已受保护项目(打开过工作台的常态)走主进程整库保存服务持锁发布,不绕保护闸。 */
export async function registerFinalExport(
  projectId: string,
  episodeId: string,
  finalPath: string,
  dataRoot?: string,
): Promise<void> {
  const saveService = isStudioWorkflowProjectProtected(projectId) ? getStudioWorkflowMainSaveService() : null;
  if (saveService) {
    const outcome = await saveService.mutateWholeStore(projectId, (value) => {
      const parsed: unknown = JSON.parse(value);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("成片登记失败: studio-workflow 信封格式异常");
      }
      const envelope = parsed as { state?: unknown; version?: unknown };
      const state = envelope.state && typeof envelope.state === "object" && !Array.isArray(envelope.state)
        ? envelope.state as Record<string, unknown>
        : {};
      const version = typeof envelope.version === "number" && Number.isSafeInteger(envelope.version) && envelope.version >= 0
        ? envelope.version
        : 0;
      return appendFinalExportRegistration({ state, version }, episodeId, finalPath);
    });
    if (outcome.status !== "unsupported") return;
    // 非分片库(老整库/空项目):主保存服务不接,落回下方整库写入;此时项目不会被 protect 闸拦。
  }
  const root = dataRoot ?? getDataDir();
  await mutateStudioWorkflowStore({ dataRoot: root, projectId, allLocations: () => projectLocationStore.all() }, (envelope) => {
    return appendFinalExportRegistration(envelope ? { state: envelope.state, version: envelope.version } : null, episodeId, finalPath);
  });
}
