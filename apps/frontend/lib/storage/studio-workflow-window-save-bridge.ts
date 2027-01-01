import type {
  StudioWorkflowSaveCause,
  StudioWorkflowWindowReadResponse,
  StudioWorkflowWindowSaveQuery,
  StudioWorkflowWindowSaveRequest,
  StudioWorkflowWindowSaveResult,
} from "@/types/studio-workflow-window";
import { isAcceptedStudioWorkflowWindowRead } from "./studio-workflow-window-bridge";
import { logEvent } from "@/lib/diagnostics/logger";
import { STUDIO_SAVE_SETTLE_CAP_MS } from "./studio-save-settle-budget";
import type { QuitSaveChainOutcome, StudioHeldDirtyNotice } from "@/types/studio-quit-save-handshake";

interface SaveChain {
  /** 这条链属于哪个读窗口;关链、排空回报、暂存通报都要报项目号与读号。 */
  readonly window: { readonly projectId: string; readonly readId: string };
  tailId: string | null;
  tail: Promise<void> | null;
  /** 最近一笔已落定(发布或失败)的请求号;等于 tailId 即链静止。 */
  settledId: string | null;
  closed: boolean;
  /** 关链时的错误对象(失败回执或传输错误);退出握手的回报用它报失败原因。 */
  closeError: unknown;
  /**
   * 存盘请求合并(1230):链上最后一个已派发请求的信封原文。派发时从那一笔自己的值置入,落定时从不改写;
   * 链静止时它就是最近一笔发布成功的值。新链为 null,不用读窗口的 response.value 初始化——那是主进程采样器
   * 拼的信封,而且切章后的首笔必须真发出去带凭证改盘上活动章。与它逐字节相同的提交不判摘要:只会漏合并,不会错合并。
   */
  tailValue: string | null;
  /**
   * 暂存槽:链尾在途期间收到的最新一笔非凭证提交,后者取代前者,被取代的调用方留在等待队列里随新值成败。
   * 链尾落定的同一个微任务链里清空(派发或并掉)。恒不带凭证:凭证在提交时捕获,派发时不重读登记。
   */
  held: HeldSubmit | null;
}

type SaveTransport = (request: StudioWorkflowWindowSaveRequest) => Promise<StudioWorkflowWindowSaveResult>;
type SaveQueryTransport = (request: StudioWorkflowWindowSaveQuery) => Promise<StudioWorkflowWindowSaveResult>;
/** 桥对象上保存要用的两面;暂存条目连同提交那一刻的桥函数一起捕获,派发时不现读。 */
type SaveBridgeHost = Pick<NonNullable<typeof window.fileStorage>, "saveStudioWorkflowWindow" | "queryStudioWorkflowWindowSave">;

interface Waiter { resolve: () => void; reject: (error: unknown) => void }

interface HeldSubmit {
  readonly value: string;
  readonly host: SaveBridgeHost;
  readonly save: SaveTransport;
  readonly query: SaveQueryTransport | undefined;
  readonly waiters: Waiter[];
}

/** 合并决定的种类;每次决定记一条诊断事件,装机后能分清「被桥合并掉的」与「被入口守卫丢弃的」。 */
type CoalesceKind = "piggyback" | "dedupe" | "held-join" | "held-replace" | "armed-replace";
const COALESCE_MESSAGES: Record<CoalesceKind, string> = {
  "piggyback": "工作流窗口保存：与链尾在途那一笔内容相同，随它落定",
  "dedupe": "工作流窗口保存：内容与最近一次发布相同，不再提交",
  "held-join": "工作流窗口保存：与暂存的那一笔内容相同，并入暂存",
  "held-replace": "工作流窗口保存：新提交取代了暂存的旧提交",
  "armed-replace": "工作流窗口保存：带活动章凭证的保存取代了暂存的旧提交",
};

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
 * 退出前保存握手(见 .trellis/tasks/12-31-studio-quit-save-handshake/design.md §3.3)加的记账。`chains` 是 WeakMap、
 * 列不出活链,所以另记一张:派发时加入,链静止或关链时移出——只记链对象,链上只有号与在途的信封引用,
 * 不额外持有读窗口。
 */
const liveChains = new Set<SaveChain>();
/** 关闭冻结位:退出握手期间置真,此后再交来的提交不入链(调用方立刻成功),只计数。 */
let frozen = false;
let frozenDropped = { count: 0, chars: 0 };
/** 暂存通报的接收方(渲染层握手模块装上,经 preload 单向发往主进程);没人接就什么都不发。 */
let heldDirtyNotifier: ((notice: StudioHeldDirtyNotice) => void) | null = null;

function noteHeld(chain: SaveChain, phase: StudioHeldDirtyNotice["phase"], chars?: number): void {
  if (!heldDirtyNotifier) return;
  try {
    heldDirtyNotifier(chars === undefined
      ? { phase, projectId: chain.window.projectId, readId: chain.window.readId }
      : { phase, projectId: chain.window.projectId, readId: chain.window.readId, chars });
  } catch {
    // 通报是旁路记账,丢了不影响保存链。
  }
}

function noteSettled(chain: SaveChain): void {
  if (chain.settledId === chain.tailId && chain.held === null) liveChains.delete(chain);
}

/** 每次合并决定记一条诊断事件:种类、随这一决定一并收尾的提交数、项目号与读号。不记信封内容,不记能力凭证。 */
function noteCoalesce(response: StudioWorkflowWindowReadResponse, kind: CoalesceKind, folded: number): void {
  void logEvent({
    level: "info",
    category: "storage",
    operationId: "windowSaveCoalesced",
    message: COALESCE_MESSAGES[kind],
    context: { kind, folded, projectId: response.projectId, readId: response.readId },
  });
}

function waiterPromise(waiters: Waiter[]): Promise<void> {
  return new Promise<void>((resolve, reject) => { waiters.push({ resolve, reject }); });
}

function resolveWaiters(waiters: Waiter[]): void {
  for (const waiter of waiters.splice(0)) waiter.resolve();
}

function rejectWaiters(waiters: Waiter[], error: unknown): void {
  for (const waiter of waiters.splice(0)) waiter.reject(error);
}

/**
 * 关链:之后同链提交同步抛;当场就用关链的这个错误对象拒绝暂存的全部等待方——「没有悬而未决的 promise」
 * 不依赖在途何时落定。
 */
function closeChain(chain: SaveChain, error: unknown): void {
  chain.closed = true;
  chain.closeError = error;
  chain.tailValue = null;
  const held = chain.held;
  chain.held = null;
  if (held) {
    noteHeld(chain, "cleared");
    rejectWaiters(held.waiters, error);
  }
  liveChains.delete(chain);
}

/**
 * 派发一笔(链静止时的首笔、带凭证的提交、暂存值)。请求号、冻结请求与前驱都在派发时才生成,前驱取当时的链尾;
 * 链上只记这一笔自己的值。`riders` 是搭这一笔成败的调用方(被它取代的暂存、或暂存条目自己的等待方)。
 */
function dispatch(
  chain: SaveChain,
  response: StudioWorkflowWindowReadResponse,
  sourceToken: string,
  capture: { host: SaveBridgeHost; save: SaveTransport; query: SaveQueryTransport | undefined },
  value: string,
  activate: string | undefined,
  riders: Waiter[],
): Promise<void> {
  const requestId = `studio-save-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}-${++requestSequence}`;
  const request: StudioWorkflowWindowSaveRequest = Object.freeze({
    protocol: 1, projectId: response.projectId, sourceToken,
    readId: response.readId, requestId, predecessorRequestId: chain.tailId, value,
    ...(activate === undefined ? {} : { activeTarget: Object.freeze({ chapterId: activate }) }),
  });
  const statusRequest: StudioWorkflowWindowSaveQuery = Object.freeze({
    protocol: 1, projectId: request.projectId, sourceToken: request.sourceToken, readId: request.readId, requestId,
  });
  const predecessor = chain.tail;
  chain.tailId = requestId;
  chain.tailValue = value;
  liveChains.add(chain);
  // Dispatch now: the main service captures/queues this immutable request itself.
  let transport: Promise<unknown>;
  try { transport = Promise.resolve(capture.save.call(capture.host, request)); }
  catch (error) { transport = Promise.reject(error); }
  const receive = async () => {
    let result: unknown;
    try { result = await transport; }
    catch (error) {
      if (!capture.query) throw error;
      // An uncertain transport is reconciled once; never replay the save.
      result = await capture.query.call(capture.host, statusRequest);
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
  const completion = receive().then(() => {
    // 链已关闭(另一笔提交缺整存桥时同步关的链):暂存的等待方当场已拒绝,这里不派发。
    if (!submittedChain.closed && submittedChain.tailId === requestId) {
      // 只有链尾落定才处理暂存:更早落定的那一笔后面还有在途,盘面终态不由它定。
      const held = submittedChain.held;
      if (held) {
        submittedChain.held = null;
        // 比的是刚落定这一笔自己的值(闭包捕获),不读链级字段:落定时改写链上的值会把「回到旧值」的提交判成已保存。
        if (held.value === value) {
          noteCoalesce(response, "dedupe", held.waiters.length);
          noteHeld(submittedChain, "cleared");
          resolveWaiters(held.waiters);
        } else {
          // 暂存槽清空后紧接着派发:先报 cleared(槽空了),这一笔成了主进程看得见的在途请求。
          noteHeld(submittedChain, "cleared");
          dispatch(submittedChain, response, request.sourceToken, { host: held.host, save: held.save, query: held.query }, held.value, undefined, held.waiters);
        }
      }
    }
    // 先把链的状态落定,再放行搭这一笔的调用方:他们一醒来就可能在同一个微任务里提交下一笔,
    // 那时链要么已静止、要么已换成新的在途——不会落进一个再没人来派发的暂存槽。
    submittedChain.settledId = requestId;
    noteSettled(submittedChain);
    resolveWaiters(riders);
  }, (error: unknown) => {
    // 失败:先关链(暂存的等待方当场拒绝),再放行搭这一笔的调用方——他们醒来时链已关闭,下一笔同步抛 closed。
    closeChain(submittedChain, error);
    submittedChain.settledId = requestId;
    noteSettled(submittedChain);
    rejectWaiters(riders, error);
    throw error;
  }).finally(() => { submittedChain.settledId = requestId; });
  submittedChain.tail = completion;
  // Keep the internal predecessor reference observed even when its caller drops it.
  void completion.catch(() => undefined);
  return completion;
}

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
  return settleChain(chain);
}

function settleChain(chain: SaveChain): string | null | Promise<string | null> {
  // 暂存槽非空也不算静止(暂存的派发发生在链尾落定的同一个微任务链里、早于 settledId 更新,这一项是显式防御)。
  if (chain.settledId === chain.tailId && chain.held === null) return chain.tailId;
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
 * 活链登记册的同步快照:每条活链此刻的在途请求号与暂存长度,结局一律 timeout——给握手的截止先到时用
 * (渲染层自己按主进程的截止 race,桥内的排空不设截止)。
 */
export function snapshotStudioWorkflowWindowSaves(): QuitSaveChainOutcome[] {
  return [...liveChains].map((chain) => chain.closed ? failedChain(chain) : timeoutChain(chain));
}

function failedChain(chain: SaveChain): QuitSaveChainOutcome {
  const error = chain.closeError;
  return { projectId: chain.window.projectId, readId: chain.window.readId, inFlightRequestId: null, heldChars: 0, outcome: "failed",
    ...(error instanceof StudioWorkflowWindowSaveFailure ? { status: error.status, cause: error.cause, reason: error.reason } : { reason: error instanceof Error ? error.message : String(error) }) };
}

function timeoutChain(chain: SaveChain): QuitSaveChainOutcome {
  return { projectId: chain.window.projectId, readId: chain.window.readId, inFlightRequestId: chain.tailId, heldChars: chain.held?.value.length ?? 0, outcome: "timeout" };
}

/**
 * 退出前保存握手的排空(设计 §3.3):对活链登记册里每条链等到静止(含「链尾落定后才派发的暂存」也落定),
 * 与截止时刻 race。已静止的链同步给出;截止先到的链报 timeout 并带当时的快照(在途请求号、暂存长度)。
 * 失败的链(已关链)报 failed,带关链错误的 status / cause / reason。排空不改任何判定、不抢发。
 */
export async function drainStudioWorkflowWindowSaves(deadlineAt: number): Promise<{ outcome: "settled" | "timeout"; chains: QuitSaveChainOutcome[] }> {
  const chains: QuitSaveChainOutcome[] = [];
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    for (const chain of [...liveChains]) {
      const settled = settleChain(chain);
      const tailId = settled instanceof Promise ? await Promise.race([settled, new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), Math.max(0, Math.min(deadlineAt - Date.now(), 2_147_000_000))); })]) : settled;
      clearTimeout(timer);
      if (tailId === undefined) {
        expired = true;
        chains.push(timeoutChain(chain));
        continue;
      }
      if (chain.closed) { chains.push(failedChain(chain)); continue; }
      chains.push({ projectId: chain.window.projectId, readId: chain.window.readId, inFlightRequestId: null, heldChars: 0, outcome: "settled" });
    }
  } finally {
    clearTimeout(timer);
  }
  return { outcome: expired ? "timeout" : "settled", chains };
}

/**
 * 关闭冻结(退出握手期间):此后交来的提交不入链、不写盘,调用方立刻成功,只进丢弃计数。解冻后照常。
 * 冻结只挡新提交,不动在途与暂存——排空要的就是它们落定。
 */
export function freezeStudioWorkflowWindowSaves(): void {
  frozen = true;
}

export function unfreezeStudioWorkflowWindowSaves(): void {
  frozen = false;
}

export function isStudioWorkflowWindowSaveFrozen(): boolean {
  return frozen;
}

/** 冻结期间被挡下的提交记一笔(包装器拦下的旧路写也记在这里)。`chars` 是信封的 UTF-16 码元数。 */
export function noteFrozenStudioWorkflowSaveDrop(chars: number): void {
  frozenDropped = { count: frozenDropped.count + 1, chars: frozenDropped.chars + chars };
}

/** 读丢弃计数(不清零;握手回报时取)。 */
export function getFrozenStudioWorkflowSaveDrops(): { count: number; chars: number } {
  return frozenDropped;
}

/** 测试与握手模块重置丢弃计数用;渲染层每次握手开始时调用。 */
export function resetFrozenStudioWorkflowSaveDrops(): void {
  frozenDropped = { count: 0, chars: 0 };
}

/** 装暂存通报的接收方;传 null 卸下。 */
export function setStudioWorkflowHeldDirtyNotifier(notifier: ((notice: StudioHeldDirtyNotice) => void) | null): void {
  heldDirtyNotifier = notifier;
}

/**
 * 切章等旧窗口保存链静止的上限 STUDIO_SAVE_SETTLE_CAP_MS(120 秒,常量在 studio-save-settle-budget.ts:退出握手
 * 的 macOS 封顶沿用它)——整次切章共用的总预算(一个截止时刻),不是每次等待各算一份。
 * 全量库上一笔保存要三十多秒,上限短了等于没等;等待期间界面锁在「章节装载中」且没有取消入口,
 * 所以这个数就是切章最长锁住界面的时间。预算用完就不等了,照原样读、装窗。
 */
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
  const budget = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), STUDIO_SAVE_SETTLE_CAP_MS); });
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

/**
 * 提交一笔窗口保存。请求与凭证在提交时同步捕获;是否当场发往主进程按下面的次序判定(次序是正确性要求)。
 * 存盘请求合并(1230):在途期间只留最新一笔,逐字节相同的提交不发出——积压止在源头,主进程存盘服务不动。
 */
export function submitStudioWorkflowWindowSave(response: StudioWorkflowWindowReadResponse, value: string): Promise<void> {
  if (!isAcceptedStudioWorkflowWindowRead(response) || response.kind !== "project-shards" || !response.sourceToken) {
    throw new Error("Unaccepted studio save source capability");
  }
  // 关闭冻结(退出握手期间):不入链、不写盘,调用方立刻成功,只计数。窗口没关成时握手模块会解冻并补写一次。
  if (frozen) {
    noteFrozenStudioWorkflowSaveDrop(value.length);
    return Promise.resolve();
  }
  let chain = chains.get(response);
  if (!chain) {
    chain = { window: { projectId: response.projectId, readId: response.readId }, tailId: null, tail: null, settledId: null, closed: false, closeError: null, tailValue: null, held: null };
    chains.set(response, chain);
  }
  if (chain.closed) throw new Error("Studio save source chain is closed; reload required");
  const activate = armedTargets.get(response);
  const bridge = typeof window === "undefined" ? undefined : window.fileStorage;
  if (!bridge || typeof bridge.saveStudioWorkflowWindow !== "function" || typeof value !== "string") {
    // 缺桥关链:当场用同一个错误拒绝暂存的等待方,不留悬而未决的 promise。
    const error = new Error("Missing studio whole-save bridge or serialized payload for source capability");
    closeChain(chain, error);
    throw error;
  }
  const save: SaveTransport = bridge.saveStudioWorkflowWindow;
  // 对账口只在它真是函数时才用(与合并前的口径相同);暂存派发用的是这里捕获到的,不现读桥。
  const query: SaveQueryTransport | undefined = typeof bridge.queryStudioWorkflowWindowSave === "function" ? bridge.queryStudioWorkflowWindowSave : undefined;
  const capture = { host: bridge, save, query };
  // 1. 带凭证:立即派发,并取代暂存。凭证提交是更晚的快照,不能让暂存值排在它之后发出(盘面会停在更早的那一份)。
  if (activate !== undefined) {
    const replaced = chain.held;
    chain.held = null;
    const riders: Waiter[] = [];
    if (replaced) {
      noteCoalesce(response, "armed-replace", replaced.waiters.length);
      noteHeld(chain, "cleared");
      riders.push(...replaced.waiters);
    }
    return dispatch(chain, response, response.sourceToken, capture, value, activate, riders);
  }
  // 2. 有暂存先比暂存,再比链尾在途。反过来会在「在途 X、暂存 H、再提交 X」时让 X 随在途、H 留在暂存,
  //    在途发布后 H 照发,盘面停在更早的 H。
  const held = chain.held;
  if (held) {
    if (held.value === value) {
      noteCoalesce(response, "held-join", 0);
      return waiterPromise(held.waiters);
    }
    noteCoalesce(response, "held-replace", held.waiters.length);
    const waiters = held.waiters;
    chain.held = { value, ...capture, waiters };
    noteHeld(chain, "held", value.length);
    return waiterPromise(waiters);
  }
  // 3. 链尾在途:只随链尾。多在途时更早的那一笔不决定盘面终态,与它相同不代表之后不会被盖掉。
  if (chain.settledId !== chain.tailId && chain.tail) {
    if (chain.tailValue === value) {
      noteCoalesce(response, "piggyback", 0);
      return chain.tail;
    }
    const waiters: Waiter[] = [];
    chain.held = { value, ...capture, waiters };
    noteHeld(chain, "held", value.length);
    return waiterPromise(waiters);
  }
  // 4. 链静止:与最近一笔发布成功的值相同就不发主进程。
  if (chain.tailValue === value) {
    noteCoalesce(response, "dedupe", 0);
    return Promise.resolve();
  }
  return dispatch(chain, response, response.sourceToken, capture, value, undefined, []);
}
