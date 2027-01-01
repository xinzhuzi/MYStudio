/**
 * 退出与关窗前的保存握手——渲染层编排。契约见
 * .trellis/tasks/12-31-studio-quit-save-handshake/design.md §3.3(就绪/冻结/排空/回报/解冻)、§3.4(包装器)、§5(界面状态)。
 *
 * 由 studio-store.ts 引入,模块加载即生效、不依赖 React 挂载:
 *  1. 求值时先发一条单向 `ready`(早于 store 的第一次 setItem),再导出别的东西;
 *  2. 收到 start → 冻结保存桥 → 排空(每条活链等到静止,含链尾落定后才派发的暂存;并等适配器在途 setItem 归零)
 *     → 与主进程给的截止 race → 回报 settled;
 *  3. 收到 deadline → 更新截止,排空的 race 与界面上的「最多」跟着变;
 *  4. 收到 aborted(号要对上)→ 解冻并把当前状态补写一次;另有自保:回报发出后「兜底上界 + 余量」还没结果也解冻补写。
 */
import { logEvent } from "@/lib/diagnostics/logger";
import type { QuitSaveChainOutcome, QuitSaveDrainReport, QuitSaveHandshakeStart, StudioHeldDirtyNotice } from "@/types/studio-quit-save-handshake";
import { isQuitSaveHandshakeAborted, isQuitSaveHandshakeDeadline, isQuitSaveHandshakeStart } from "@/types/studio-quit-save-handshake";
import { QUIT_SAVE_SELF_RELEASE_GRACE_MS, QUIT_SAVE_STALL_CAP_MS } from "./studio-save-settle-budget";
import {
  drainStudioWorkflowWindowSaves,
  freezeStudioWorkflowWindowSaves,
  getFrozenStudioWorkflowSaveDrops,
  isStudioWorkflowWindowSaveFrozen,
  noteFrozenStudioWorkflowSaveDrop,
  resetFrozenStudioWorkflowSaveDrops,
  setStudioWorkflowHeldDirtyNotifier,
  snapshotStudioWorkflowWindowSaves,
  unfreezeStudioWorkflowWindowSaves,
} from "./studio-workflow-window-save-bridge";
import { getPersistenceFailures } from "./persistence-status";

export interface QuitSaveUiState {
  /** idle 没在握手;waiting 排空中;exiting 回报已发出、等窗口关闭。 */
  phase: "idle" | "waiting" | "exiting";
  handshakeId: string | null;
  startedAt: number;
  deadlineAt: number;
  /** 提示延迟过了才为真:这么快就结束的握手不闪卡片。 */
  visible: boolean;
}

export interface QuitSaveGuardOptions {
  /** 解冻后补写一次当前状态(与 store 的 requestResave 同一手法)。 */
  resave: () => void;
}

/** 包装器只认 setItem 这一面(createJSONStorage 回的 PersistStorage 与裸 StateStorage 都满足)。 */
interface GuardedStorage {
  setItem(name: string, value: unknown): unknown;
}

/** 冻结丢弃那一笔的长度:persist 交来的是状态对象,只在冻结丢弃时(握手期间每拍一次)编码一次量长度。 */
function frozenDropChars(value: unknown): number {
  if (typeof value === "string") return value.length;
  try { return JSON.stringify(value)?.length ?? 0; } catch { return 0; }
}

const IDLE: QuitSaveUiState = { phase: "idle", handshakeId: null, startedAt: 0, deadlineAt: 0, visible: false };
/** 桥内的排空不设截止(渲染层自己按主进程的截止 race):给一个远到不会被用上的数。 */
const NO_DEADLINE = () => Date.now() + 2_000_000_000;

const handshakeBridge = () => (typeof window === "undefined" ? undefined : window.quitSaveHandshake);

let ui: QuitSaveUiState = IDLE;
const uiListeners = new Set<() => void>();
let uiHintTimer: ReturnType<typeof setTimeout> | null = null;
let selfGuardTimer: ReturnType<typeof setTimeout> | null = null;
let current: { id: string; startedAt: number; deadlineAt: number; failedWrites: number } | null = null;
/** 适配器在途的 setItem(窗口路、旧路都算)。 */
let writesInFlight = 0;
let resaveHook: (() => void) | null = null;

function setUi(next: Partial<QuitSaveUiState>) {
  ui = { ...ui, ...next };
  for (const listener of uiListeners) listener();
}

function clearHintTimer() {
  if (uiHintTimer) clearTimeout(uiHintTimer);
  uiHintTimer = null;
}

function clearSelfGuard() {
  if (selfGuardTimer) clearTimeout(selfGuardTimer);
  selfGuardTimer = null;
}

export function subscribeQuitSaveUi(listener: () => void): () => void {
  uiListeners.add(listener);
  return () => { uiListeners.delete(listener); };
}

export function getQuitSaveUi(): QuitSaveUiState {
  return ui;
}

/** 测试用:看适配器在途计数。 */
export function quitSaveWritesInFlight(): number {
  return writesInFlight;
}

/** 测试用:界面订户数(卸载后不残留)。 */
export function quitSaveUiListenerCount(): number {
  return uiListeners.size;
}

function noteRelease(reason: string, operationId: string, level: "info" | "warn", handshakeId: string | null, extra: Record<string, unknown> = {}) {
  void logEvent({ level, category: "storage", operationId, requestId: handshakeId ?? undefined,
    message: `退出前保存握手：${reason}`, context: { reason, handshakeId, frozenDropped: getFrozenStudioWorkflowSaveDrops(), ...extra } });
}

/** 解冻、收卡片、撤计时,并把当前状态补写一次——冻掉的提交由此回到盘上。 */
function release(reason: string, operationId: string, level: "info" | "warn", extra: Record<string, unknown> = {}) {
  const handshakeId = current?.id ?? ui.handshakeId;
  clearHintTimer();
  clearSelfGuard();
  unfreezeStudioWorkflowWindowSaves();
  current = null;
  setUi({ ...IDLE });
  noteRelease(reason, operationId, level, handshakeId, extra);
  try { resaveHook?.(); } catch (error) {
    void logEvent({ level: "warn", category: "storage", operationId: "quitSaveHandshakeResaveFailed", requestId: handshakeId ?? undefined,
      message: "退出前保存握手：解冻后的补写抛错", error });
  }
}

function waitForWritesIdle(): Promise<void> {
  if (writesInFlight === 0) return Promise.resolve();
  return new Promise((resolve) => {
    const poll = () => { writesInFlight === 0 ? resolve() : setTimeout(poll, 20); };
    setTimeout(poll, 20);
  });
}

/** 与(可能被顺延的)截止 race:截止先到且没再顺延就回 done: false。 */
async function raceDeadline<T>(promise: Promise<T>, deadline: () => number): Promise<{ done: true; value: T } | { done: false }> {
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const remaining = Math.max(0, deadline() - Date.now());
    const timeout = new Promise<{ done: false }>((resolve) => { timer = setTimeout(() => resolve({ done: false }), remaining); });
    const result = await Promise.race([promise.then((value) => ({ done: true as const, value })), timeout]);
    clearTimeout(timer);
    if (result.done) return result;
    // 计时到点这一刻截止已被顺延:按新截止再等。
    if (Date.now() < deadline()) continue;
    return { done: false };
  }
}

async function runHandshake(start: QuitSaveHandshakeStart) {
  const bridge = handshakeBridge();
  const startedAt = Date.now();
  current = { id: start.handshakeId, startedAt, deadlineAt: start.deadlineAt, failedWrites: 0 };
  resetFrozenStudioWorkflowSaveDrops();
  freezeStudioWorkflowWindowSaves();
  setUi({ phase: "waiting", handshakeId: start.handshakeId, startedAt, deadlineAt: start.deadlineAt, visible: false });
  clearHintTimer();
  uiHintTimer = setTimeout(() => { uiHintTimer = null; if (ui.phase === "waiting") setUi({ visible: true }); }, start.hintAfterMs);

  const deadline = () => (current?.deadlineAt ?? start.deadlineAt);
  const drained = await raceDeadline(drainStudioWorkflowWindowSaves(NO_DEADLINE()), deadline);
  const writesSettled = drained.done ? await raceDeadline(waitForWritesIdle(), deadline) : { done: false as const };
  const chains: QuitSaveChainOutcome[] = drained.done && writesSettled.done ? drained.value.chains : snapshotStudioWorkflowWindowSaves();
  const outcome: QuitSaveDrainReport["outcome"] = drained.done && writesSettled.done && !chains.some((chain) => chain.outcome === "timeout") ? "settled" : "timeout";
  const report: QuitSaveDrainReport = {
    handshakeId: start.handshakeId,
    outcome,
    waitedMs: Math.max(0, Date.now() - startedAt),
    chains,
    writesInFlight,
    frozenDropped: { ...getFrozenStudioWorkflowSaveDrops() },
    failedWrites: current?.failedWrites ?? 0,
    persistenceFailures: getPersistenceFailures().length,
  };
  // 回报一经发出,卡片(若已显示)切到「正在退出…」;渲染层保持冻结,直到窗口关闭或 aborted。
  // 提示延迟内就结束的握手不显示卡片:可见位不动,提示计时也不再把它翻出来。
  const sent = bridge?.settled(report);
  if (current?.id === start.handshakeId) {
    clearHintTimer();
    setUi({ phase: "exiting" });
    armSelfGuard(start.handshakeId);
  }
  await sent?.catch(() => undefined);
}

function armSelfGuard(handshakeId: string) {
  clearSelfGuard();
  selfGuardTimer = setTimeout(() => {
    selfGuardTimer = null;
    if (!isStudioWorkflowWindowSaveFrozen() || current?.id !== handshakeId) return;
    // 渲染层还活着就说明窗口没关:主进程失灵时的最后一道。
    release("回报后窗口没关、也没收到中止,渲染层自行解冻并补写", "quitSaveHandshakeSelfRelease", "warn");
  }, QUIT_SAVE_STALL_CAP_MS + QUIT_SAVE_SELF_RELEASE_GRACE_MS);
}

function onStart(payload: unknown) {
  if (!isQuitSaveHandshakeStart(payload)) return;
  // 等的时候又来一次(主进程不会这样):按新的重来,旧的收尾。
  if (current) release("握手被新的一轮取代", "quitSaveHandshakeRestarted", "info");
  void runHandshake(payload).catch((error: unknown) => {
    void logEvent({ level: "warn", category: "storage", operationId: "quitSaveHandshakeDrainFailed", requestId: payload.handshakeId,
      message: "退出前保存握手：排空抛错,按超时回报", error });
    release("排空抛错,解冻补写", "quitSaveHandshakeSelfRelease", "warn");
  });
}

function onDeadline(payload: unknown) {
  if (!isQuitSaveHandshakeDeadline(payload) || !current || payload.handshakeId !== current.id) return;
  current.deadlineAt = payload.deadlineAt;
  setUi({ deadlineAt: payload.deadlineAt });
}

function onAborted(payload: unknown) {
  if (!isQuitSaveHandshakeAborted(payload) || !current || payload.handshakeId !== current.id) return;
  release(`主进程中止了放行(${payload.reason}),渲染层解冻并补写`, "quitSaveHandshakeAborted", "info", { abortReason: payload.reason });
}

// 暂存通报:桥置入/清空暂存槽时经 preload 单向发往主进程的登记册。没有桥就什么都不发。
setStudioWorkflowHeldDirtyNotifier((notice) => {
  // fileStorage 的全局声明在 electron.d.ts / indexed-db-storage.ts(都是登记了封顶的件),这里按结构取。
  const bridge = typeof window === "undefined" ? undefined : (window.fileStorage as { noteHeldDirty?: (notice: StudioHeldDirtyNotice) => void } | undefined);
  try { bridge?.noteHeldDirty?.(notice); } catch { /* 旁路记账 */ }
});

/**
 * 适配器在途计数 + 冻结位(不改适配器):setItem 进出各记一次(窗口路、旧路都算),冻结中直接返回、只计数。
 * zustand 的 persist 每次 setState 同步调 setItem,所以「计数 > 0」就是「内存里有、盘上没有或正在写」。
 */
export function withQuitSaveGuard<S extends GuardedStorage>(storage: S, options: QuitSaveGuardOptions): S {
  resaveHook = options.resave;
  const guarded = {
    ...storage,
    setItem(name: string, value: unknown): Promise<void> {
      if (isStudioWorkflowWindowSaveFrozen()) {
        noteFrozenStudioWorkflowSaveDrop(frozenDropChars(value));
        return Promise.resolve();
      }
      writesInFlight += 1;
      let result: unknown;
      try {
        result = storage.setItem(name, value);
      } catch (error) {
        writesInFlight -= 1;
        if (current) current.failedWrites += 1;
        // 适配器的 setItem 是 async、从不同步抛;包装器保持同一口径(内层同步抛也回拒绝的 promise)。
        return Promise.reject(error);
      }
      return Promise.resolve(result).then(() => undefined, (error: unknown) => {
        if (current) current.failedWrites += 1;
        throw error;
      }).finally(() => { writesInFlight -= 1; });
    },
  };
  return guarded as S;
}

// 就绪:模块求值时先发,早于 store 的第一次 setItem;没有桥(非 Electron)就什么都不发。
handshakeBridge()?.ready();
const unsubscribes = [
  handshakeBridge()?.onStart(onStart),
  handshakeBridge()?.onDeadline(onDeadline),
  handshakeBridge()?.onAborted(onAborted),
].filter((unsubscribe): unsubscribe is () => void => typeof unsubscribe === "function");

/** 测试与热更新用:卸订阅、解冻、复位。 */
export function disposeQuitSaveHandshakeForTests(): void {
  for (const unsubscribe of unsubscribes.splice(0)) unsubscribe();
  clearHintTimer();
  clearSelfGuard();
  unfreezeStudioWorkflowWindowSaves();
  current = null;
  ui = IDLE;
  writesInFlight = 0;
}
