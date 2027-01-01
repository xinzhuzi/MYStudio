/**
 * 退出与关窗前的保存握手:主进程 ↔ 渲染层的通道与载荷。契约见
 * .trellis/tasks/12-31-studio-quit-save-handshake/design.md §3、§6。
 * 通道里不传信封内容、不传能力凭证;只有号、读号、项目号与长度。
 */

export const QUIT_SAVE_HANDSHAKE_READY_IPC = "studio-workflow-quit-handshake-ready";
export const QUIT_SAVE_HANDSHAKE_START_IPC = "studio-workflow-quit-handshake-start";
export const QUIT_SAVE_HANDSHAKE_DEADLINE_IPC = "studio-workflow-quit-handshake-deadline";
export const QUIT_SAVE_HANDSHAKE_ABORTED_IPC = "studio-workflow-quit-handshake-aborted";
export const QUIT_SAVE_HANDSHAKE_SETTLED_IPC = "studio-workflow-quit-handshake-settled";
export const STUDIO_WORKFLOW_HELD_DIRTY_IPC = "studio-workflow-held-dirty";

/** 主 → 渲染层:冻结并排空,截止时刻是主进程定的 epoch 毫秒。 */
export interface QuitSaveHandshakeStart {
  handshakeId: string;
  deadlineAt: number;
  hintAfterMs: number;
}

/** 主 → 渲染层:截止顺延了(开等后才有请求进入发布)。 */
export interface QuitSaveHandshakeDeadline {
  handshakeId: string;
  deadlineAt: number;
}

export type QuitSaveAbortReason = "window-survived" | "continuation-stalled" | "continuation-threw";

/** 主 → 渲染层:放行后窗口没关成或续走停摆——解冻并补写一次。 */
export interface QuitSaveHandshakeAborted {
  handshakeId: string;
  reason: QuitSaveAbortReason;
}

export interface QuitSaveHandshakeSettledReply {
  accepted: boolean;
}

/**
 * 渲染层 → 主进程:某个读窗口有没有「暂存未派发」的值。渲染层驱动全部状态转换(置入、派发、并掉、
 * 被凭证取代、关链),主进程只记最后一条。`chars` 是信封的 UTF-16 码元数——不逐次编码成字节,
 * 多兆字节的信封每次暂存都编码一遍太贵。
 */
export interface StudioHeldDirtyNotice {
  phase: "held" | "cleared";
  projectId: string;
  readId: string;
  chars?: number;
}

export interface QuitSaveChainOutcome {
  projectId: string;
  readId: string;
  /** 超时时仍在途的请求号;链已静止为 null。 */
  inFlightRequestId: string | null;
  /** 超时时暂存槽里那一笔的长度;没有暂存为 0。 */
  heldChars: number;
  outcome: "settled" | "failed" | "timeout";
  /** 失败时的回执 status / cause / reason(桥看到的类型化失败)。 */
  status?: string;
  cause?: string | null;
  reason?: string | null;
}

/** 渲染层 → 主进程:排空的结局与快照。 */
export interface QuitSaveDrainReport {
  handshakeId: string;
  outcome: "settled" | "timeout";
  waitedMs: number;
  chains: QuitSaveChainOutcome[];
  /** 超时的时候适配器还没写完的 setItem 数(含旧路整库写)。 */
  writesInFlight: number;
  /** 冻结后丢弃的提交,统计到回报发出那一刻。 */
  frozenDropped: { count: number; chars: number };
  /** 排空期间被拒的 setItem 笔数(失败已由横幅承接)。 */
  failedWrites: number;
  /** 关窗时仍挂着的已知保存失败数。 */
  persistenceFailures: number;
}

/** 主进程在途的一笔(保存服务的只读查询)。 */
export interface PendingStudioSave {
  projectId: string;
  readId: string;
  requestId: string;
  status: "queued" | "applying";
}

/**
 * preload 暴露给渲染层的窄接口(`window.quitSaveHandshake`),与 `fileStorage.noteHeldDirty`。
 * 声明在这里而不是 types/electron.d.ts:那个文件在 file-size-gate 登记了 802 行封顶,再加行即 HARD;
 * 做法同 components/QuitHoldOverlay.tsx(桥接类型由消费方自己声明)。
 */
declare global {
  interface Window {
    quitSaveHandshake?: {
      ready: () => void;
      settled: (report: QuitSaveDrainReport) => Promise<QuitSaveHandshakeSettledReply>;
      onStart: (listener: (start: QuitSaveHandshakeStart) => void) => () => void;
      onDeadline: (listener: (deadline: QuitSaveHandshakeDeadline) => void) => () => void;
      onAborted: (listener: (aborted: QuitSaveHandshakeAborted) => void) => () => void;
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isLabel(value: unknown, max = 200): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && !value.includes("\0");
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** IPC 边界上的形状校验:信封与凭证绝不进通道,多出来的键一律拒。 */
export function isStudioHeldDirtyNotice(value: unknown): value is StudioHeldDirtyNotice {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  if (value.phase === "held") {
    return keys.length === 4 && isLabel(value.projectId) && isLabel(value.readId) && isCount(value.chars);
  }
  return value.phase === "cleared" && keys.length === 3 && isLabel(value.projectId) && isLabel(value.readId);
}

export function isQuitSaveDrainReport(value: unknown): value is QuitSaveDrainReport {
  if (!isRecord(value) || Object.keys(value).length !== 8) return false;
  if (!isLabel(value.handshakeId) || (value.outcome !== "settled" && value.outcome !== "timeout") || !isCount(value.waitedMs)) return false;
  if (!Array.isArray(value.chains) || !isCount(value.writesInFlight) || !isCount(value.failedWrites) || !isCount(value.persistenceFailures)) return false;
  if (!isRecord(value.frozenDropped) || Object.keys(value.frozenDropped).length !== 2 || !isCount(value.frozenDropped.count) || !isCount(value.frozenDropped.chars)) return false;
  return value.chains.every((chain) => {
    if (!isRecord(chain) || Object.keys(chain).length < 5 || Object.keys(chain).length > 8) return false;
    if (!isLabel(chain.projectId) || !isLabel(chain.readId) || !isCount(chain.heldChars)) return false;
    if (!["settled", "failed", "timeout"].includes(chain.outcome as string)) return false;
    if (chain.inFlightRequestId !== null && !isLabel(chain.inFlightRequestId)) return false;
    for (const key of ["status", "cause", "reason"]) {
      if (!(key in chain)) continue;
      if (chain[key] !== null && typeof chain[key] !== "string") return false;
    }
    return true;
  });
}

export function isQuitSaveHandshakeStart(value: unknown): value is QuitSaveHandshakeStart {
  return isRecord(value) && Object.keys(value).length === 3 && isLabel(value.handshakeId) &&
    isCount(value.deadlineAt) && isCount(value.hintAfterMs);
}

export function isQuitSaveHandshakeDeadline(value: unknown): value is QuitSaveHandshakeDeadline {
  return isRecord(value) && Object.keys(value).length === 2 && isLabel(value.handshakeId) && isCount(value.deadlineAt);
}

export function isQuitSaveHandshakeAborted(value: unknown): value is QuitSaveHandshakeAborted {
  return isRecord(value) && Object.keys(value).length === 2 && isLabel(value.handshakeId) &&
    (value.reason === "window-survived" || value.reason === "continuation-stalled" || value.reason === "continuation-threw");
}
