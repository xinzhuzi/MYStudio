import type {
  StudioWorkflowSaveCause,
  StudioWorkflowWindowReadResponse,
  StudioWorkflowWindowSaveQuery,
  StudioWorkflowWindowSaveRequest,
  StudioWorkflowWindowSaveResult,
} from "@/types/studio-workflow-window";
import { isAcceptedStudioWorkflowWindowRead } from "./studio-workflow-window-bridge";

interface SaveChain {
  tailId: string | null;
  tail: Promise<void> | null;
  /** 最近一笔已落定(发布或失败)的请求号;等于 tailId 即链静止。 */
  settledId: string | null;
  closed: boolean;
}

type UnpublishedStatus = "queued" | "applying" | "not-published" | "conflict" | "unknown";

const SAVE_CAUSES: readonly StudioWorkflowSaveCause[] = [
  "predecessor-not-published", "layout-migrated", "source-changed", "generation-changed",
  "unknown-image", "gate-rejected", "session-changed", "not-published",
];

/** A non-published receipt keeps its machine-readable cause for the renderer's recovery text. */
export class StudioWorkflowWindowSaveFailure extends Error {
  readonly status: UnpublishedStatus;
  /** null only for queued/applying, which are not yet a terminal conflict. */
  readonly cause: StudioWorkflowSaveCause | null;
  readonly reason: string | null;
  readonly fingerprint: string | null;

  constructor(status: UnpublishedStatus, cause: StudioWorkflowSaveCause | null, reason: string | null, fingerprint: string | null) {
    super(`Studio window save ${status}: ${reason ?? "publication unconfirmed"}`);
    this.status = status;
    this.cause = cause;
    this.reason = reason;
    this.fingerprint = fingerprint;
  }
}

const chains = new WeakMap<StudioWorkflowWindowReadResponse, SaveChain>();
/** 已登记「下一笔保存带活动章凭证」的读窗口 → 凭证章。那笔保存发布后撤销。 */
const armedTargets = new WeakMap<StudioWorkflowWindowReadResponse, string>();
let requestSequence = 0;

/**
 * 给这个读窗口登记「下一笔保存把该章显式写成盘上活动章」(切章装窗时、以及切章后首笔保存失败的重试路径调用)。
 * 只认桥认领的、带凭证的 project-shards 读窗口,活动章必须是该章,保存链没关闭;登记不上返回 false,不抛错。
 */
export function armStudioWorkflowActiveTarget(response: StudioWorkflowWindowReadResponse, chapterId: string): boolean {
  if (!isAcceptedStudioWorkflowWindowRead(response) || response.kind !== "project-shards" || !response.sourceToken
      || response.activeChapterId !== chapterId || chains.get(response)?.closed) return false;
  armedTargets.set(response, chapterId);
  return true;
}

/**
 * 取这个读窗口保存链静止时的链尾请求号——已提交的保存全部落定(失败也算落定);没有保存链为 null。
 * 链已静止(含没有保存链)就同步给出,调用方不让出;还有在途的保存则给等静止的 promise。
 * 切章读新章窗口前后各取一次:两次相等,说明读期间这个窗口没有保存落盘,读到的就是当前盘面。
 */
export function settleStudioWorkflowWindowSave(response: StudioWorkflowWindowReadResponse): string | null | Promise<string | null> {
  const chain = chains.get(response);
  if (!chain) return null;
  if (chain.settledId === chain.tailId) return chain.tailId;
  return (async () => {
    for (;;) {
      const tail = chain.tail;
      if (!tail) return chain.tailId;
      await tail.catch(() => undefined);
      // 等的这段时间里链上又追加了保存:接着等新的链尾。
      if (chain.tail === tail) return chain.tailId;
    }
  })();
}

/**
 * 切章等旧窗口保存链静止的上限——整次切章共用的总预算(一个截止时刻),不是每次等待各算一份。
 * 全量库上一笔保存要三十多秒,上限短了等于没等;等待期间界面锁在「章节装载中」且没有取消入口,
 * 所以这个数就是切章最长锁住界面的时间。预算用完就不等了,照原样读、装窗。
 */
const CHAPTER_SWITCH_SAVE_SETTLE_TIMEOUT_MS = 120_000;
/** 读后复核链尾时最多再读的次数;到上限用最后一次读到的装窗(此时首笔仍可能被拒,即原行为)。 */
const CHAPTER_SWITCH_REREAD_LIMIT = 2;

/**
 * 取旧窗口保存链静止时的链尾请求号(见 readChapterWindowAfterSettledSaves):链已静止或没有读窗口就同步给出
 * (null = 没有保存链),不让出——切章的读照旧同步发起;还有在途的保存才等,和这次切章共用的预算 race,
 * 预算先用完(含已经用完)给 undefined。
 */
const settleWithinChapterSwitchLimit = (
  read: StudioWorkflowWindowReadResponse | null | undefined,
  budget: Promise<undefined>,
): string | null | Promise<string | null | undefined> => {
  if (!read) return null;
  const settled = settleStudioWorkflowWindowSave(read);
  if (!(settled instanceof Promise)) return settled;
  return Promise.race([settled, budget]);
};

/**
 * 切章读新章窗口(门店 switchChapter 用)。切章时旧窗口链上只要有保存在途,新章窗口的这次读就会排进旧链中间
 * (主进程的链式保存先等前驱落定、再申请项目闸,读却一到就申请):基线取在旧链中途,其后旧链一落盘,新窗口首笔
 * 带凭证保存就被判 source-changed、链关闭。所以读之前先等旧窗口(previousRead)的保存链落定;读完再取一次链尾,
 * 读期间旧窗口又有保存落盘(链尾变了)就重读,直到读到的就是当前盘面。
 * 等旧窗口到上限还没静止:照原样读,读完不再核链尾;重读到上限(最多再读 CHAPTER_SWITCH_REREAD_LIMIT 次):用最后一次读到的。
 * 上限是整次切章共用的一个截止时刻:读前等、读后复核等、重读都从同一个预算里扣,用完就不再等。
 * superseded() 为真(期间来了更新的切章、读来源已换)就让路,返回 null;否则返回 { loaded: 读到的 }(读到的为 null 也算读到)。
 */
export async function readChapterWindowAfterSettledSaves<T>(
  previousRead: StudioWorkflowWindowReadResponse | null | undefined,
  read: () => Promise<T>,
  superseded: () => boolean,
): Promise<{ loaded: T } | null> {
  // 整次切章只起这一个计时器:之后每段等待都拿它 race,所以几段等待加起来不超过这个总数。
  let timer: ReturnType<typeof setTimeout> | undefined;
  const budget = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), CHAPTER_SWITCH_SAVE_SETTLE_TIMEOUT_MS); });
  try {
    for (let rereads = 0; ; rereads += 1) {
      if (superseded()) return null;
      const before = settleWithinChapterSwitchLimit(previousRead, budget);
      const settledBefore = before instanceof Promise ? await before : before;
      if (superseded()) return null;
      const loaded = await read();
      if (superseded()) return null;
      // 读之前预算已用完,或重读次数到上限:读完不再核链尾,就按这次读到的装窗。
      if (settledBefore === undefined || rereads === CHAPTER_SWITCH_REREAD_LIMIT) return { loaded };
      const after = settleWithinChapterSwitchLimit(previousRead, budget);
      const settledAfter = after instanceof Promise ? await after : after;
      if (settledAfter === undefined || settledAfter === settledBefore) return { loaded };
    }
  } finally {
    clearTimeout(timer);
  }
}

function isSaveCause(value: unknown): value is StudioWorkflowSaveCause {
  return typeof value === "string" && (SAVE_CAUSES as readonly string[]).includes(value);
}

function validateReceipt(value: unknown, request: StudioWorkflowWindowSaveQuery): StudioWorkflowWindowSaveResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid studio save receipt");
  const fields = Object.getOwnPropertyDescriptors(value);
  for (const key of ["projectId", "readId", "requestId", "status", "cause", "fingerprint", "reason", "durable"]) {
    if (!fields[key] || !("value" in fields[key])) throw new Error("Invalid studio save receipt fields");
  }
  const receipt = value as Record<string, unknown>;
  const status = receipt.status;
  if (receipt.projectId !== request.projectId || receipt.readId !== request.readId || receipt.requestId !== request.requestId
    || receipt.durable !== false || typeof status !== "string" || !["queued", "applying", "published", "not-published", "conflict", "unknown"].includes(status)
    || !(receipt.fingerprint === null || typeof receipt.fingerprint === "string" && /^[a-f0-9]{64}$/.test(receipt.fingerprint))
    || !(receipt.reason === null || typeof receipt.reason === "string")
    || !(receipt.cause === null || isSaveCause(receipt.cause))
    || (status === "published" || status === "queued" || status === "applying" ? receipt.cause !== null : receipt.cause === null)
    || status === "published" && (receipt.fingerprint === null || receipt.reason !== null)) {
    throw new Error("Invalid studio save receipt identity/status");
  }
  return receipt as unknown as StudioWorkflowWindowSaveResult;
}

/** Capture the complete request and its direct predecessor before any await. */
export function submitStudioWorkflowWindowSave(response: StudioWorkflowWindowReadResponse, value: string): Promise<void> {
  if (!isAcceptedStudioWorkflowWindowRead(response) || response.kind !== "project-shards" || !response.sourceToken) {
    throw new Error("Unaccepted studio save source capability");
  }
  let chain = chains.get(response);
  if (!chain) {
    chain = { tailId: null, tail: null, settledId: null, closed: false };
    chains.set(response, chain);
  }
  if (chain.closed) throw new Error("Studio save source chain is closed; reload required");
  const activate = armedTargets.get(response);
  const bridge = typeof window === "undefined" ? undefined : window.fileStorage;
  const save = bridge?.saveStudioWorkflowWindow;
  const query = bridge?.queryStudioWorkflowWindowSave;
  if (typeof save !== "function" || typeof value !== "string") {
    chain.closed = true;
    throw new Error("Missing studio whole-save bridge or serialized payload for source capability");
  }
  const requestId = `studio-save-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}-${++requestSequence}`;
  const request: StudioWorkflowWindowSaveRequest = Object.freeze({
    protocol: 1, projectId: response.projectId, sourceToken: response.sourceToken,
    readId: response.readId, requestId, predecessorRequestId: chain.tailId, value,
    ...(activate === undefined ? {} : { activeTarget: Object.freeze({ chapterId: activate }) }),
  });
  const statusRequest: StudioWorkflowWindowSaveQuery = Object.freeze({
    protocol: 1, projectId: request.projectId, sourceToken: request.sourceToken, readId: request.readId, requestId,
  });
  const predecessor = chain.tail;
  chain.tailId = requestId;
  // Dispatch now: the main service captures/queues this immutable request itself.
  let transport: Promise<unknown>;
  try { transport = Promise.resolve(save.call(bridge, request)); }
  catch (error) { transport = Promise.reject(error); }
  const receive = async () => {
    let result: unknown;
    try { result = await transport; }
    catch (error) {
      if (typeof query !== "function") throw error;
      // An uncertain transport is reconciled once; never replay the save.
      result = await query.call(bridge, statusRequest);
    }
    const receipt = validateReceipt(result, statusRequest);
    if (receipt.status !== "published") {
      throw new StudioWorkflowWindowSaveFailure(receipt.status, receipt.cause, receipt.reason, receipt.fingerprint);
    }
    // 凭证只管这一笔:发布成功即撤销,之后的保存不再带。
    armedTargets.delete(response);
    if (predecessor) await predecessor;
  };
  const submittedChain = chain;
  const completion = receive().catch((error: unknown) => {
    submittedChain.closed = true;
    throw error;
  }).finally(() => { submittedChain.settledId = requestId; });
  chain.tail = completion;
  // Keep the internal predecessor reference observed even when its caller drops it.
  void completion.catch(() => undefined);
  return completion;
}
