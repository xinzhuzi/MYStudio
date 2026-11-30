/**
 * 工作台导出·纯判定与登记决策(第四期 P4,零 Electron/零 fs 依赖——单测直跑)。
 *
 * 钉面(AC-P4 机器可测部分):
 *  - buildExportChecklist:U3 豁免后的前置清单(四项)装配——任一不满足 →
 *    ok=false 且逐项携带可读信息(页面给出完整清单,不静默失败);
 *  - shouldRegisterFinalExport:成片登记幂等决策——同一路径的 productionPlan
 *    「本地成片输出」条目不重复追加(AC14 登记可查、原有成片记录仍在);
 *  - nextExportStatus:队列 job → 导出状态 {state, progress, message, finalPath}
 *    的映射(进 P3 上下文端点供页面轮询;结果环 200 字上限带不了进度)。
 */

export interface ExportChecklistItem {
  /** 前置项名(页面逐项展示) */
  name: string;
  ok: boolean;
  message: string;
}

export interface ExportChecklist {
  ok: boolean;
  items: ExportChecklistItem[];
  /** 汇总行(拒绝时逐项可读清单已含失败项) */
  summary: string;
}

/** U3 豁免后的前置清单四项装配:逐项收编,全部通过才放行入队。 */
export function buildExportChecklist(
  items: ReadonlyArray<{ name: string; ok: boolean; message?: string }>,
): ExportChecklist {
  const resolved = items.map((item) => ({
    name: item.name,
    ok: item.ok,
    message: item.ok ? "通过" : item.message || "未满足",
  }));
  const failed = resolved.filter((item) => !item.ok);
  const summary = failed.length === 0
    ? "前置清单全部通过"
    : `前置清单 ${failed.length}/${resolved.length} 项未满足: ${failed.map((item) => `${item.name}(${item.message})`).join("; ")}`;
  return { ok: failed.length === 0, items: resolved, summary };
}

/** 队列 job 状态 → 导出状态(页面轮询契约 {state, progress, message, finalPath}) */
export interface WorkbenchExportStatusV1 {
  state: "precheck-failed" | "queued" | "running" | "succeeded" | "failed" | "rejected";
  progress: number;
  message: string;
  finalPath?: string;
}

/** 队列 job(结构性镜像 RemotionRenderJobV1 的消费面)→ 导出状态。 */
export function nextExportStatus(input: {
  job: { status: string; progress: number; outputPath?: string; error?: { message?: string } } | null;
  jobId: string;
  enqueuedMessage?: string;
}): WorkbenchExportStatusV1 {
  const job = input.job;
  if (!job) {
    return { state: "queued", progress: 0, message: input.enqueuedMessage ?? `已入持久队列: ${input.jobId}` };
  }
  if (job.status === "succeeded") {
    return {
      state: "succeeded",
      progress: 1,
      message: "成片渲染完成(已登记)",
      finalPath: job.outputPath,
    };
  }
  if (job.status === "failed") {
    return {
      state: "failed",
      progress: job.progress,
      message: `成片渲染失败: ${job.error?.message ?? "未知"}`,
    };
  }
  // queued/running 等在途状态
  return {
    state: job.status === "running" ? "running" : "queued",
    progress: job.progress,
    message: `持久队列 ${job.status}`,
  };
}

/** 导出状态是否已到终态(轮询停止条件) */
export function isTerminalExportStatus(status: WorkbenchExportStatusV1): boolean {
  return status.state === "succeeded" || status.state === "failed" || status.state === "rejected";
}

/** 成片登记条目(结构性镜像 agentWorkData 项的消费面) */
export interface AgentWorkEntryLike {
  key: string;
  episodeId?: string;
  data: string;
}

/** productionPlan 的「本地成片输出」行文案(studio-flow-data.ts:297 同款正则锚) */
export const FINAL_EXPORT_LINE_PREFIX = "本地成片输出: ";

/**
 * 成片登记幂等决策:同一 finalPath 的 productionPlan 条目不重复追加
 * (AC14:登记可查 + 原有成片记录仍在)。
 */
export function shouldRegisterFinalExport(
  entries: ReadonlyArray<AgentWorkEntryLike>,
  episodeId: string,
  finalPath: string,
): boolean {
  const needle = `${FINAL_EXPORT_LINE_PREFIX}${finalPath}`;
  return !entries.some((entry) =>
    entry.key === "productionPlan"
    && (entry.episodeId === undefined || entry.episodeId === episodeId)
    && entry.data.includes(needle));
}

/** 构造成片登记条目数据行(与既有 smoke/生产链同一文案锚) */
export function buildFinalExportRegistrationData(finalPath: string): string {
  return `${FINAL_EXPORT_LINE_PREFIX}${finalPath}`;
}
