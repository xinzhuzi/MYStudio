/**
 * 退出与关窗前的保存握手——主进程状态机,按窗口建。契约见
 * .trellis/tasks/12-31-studio-quit-save-handshake/design.md §3.1(流程)、§4(预算)、§6(记录)。
 *
 * 三条铁律(用例 M13–M16 钉着):
 *  1. `onClose()` 返回前不得续走;续走一律经宏任务(`setImmediate`)——在 `close` 处理器里同步调 `app.quit()`
 *     会被 Electron 吞掉(设计 §1.7 第 2 条)。
 *  2. 握手记录先同步落盘再续走:放行到进程结束只隔 1 毫秒,异步写来不及(设计 §1.7 第 1 条)。
 *  3. 状态机按窗口建,窗口 `closed` 即丢弃;「应用要退出」位在续走时消费、`closed` 与 abort 时清零。
 *
 * 纯逻辑、依赖全部注入(`pendingSaves` / `receiptsFor` / 渲染层动作 / 同步写 / 计时 / `defer`),便于单测;
 * 装配在 main-window.ts。等待全是异步计时器,主线程不阻塞。
 */
import type { DiagnosticsLogEntryInput } from "../../types/diagnostics";
import type {
  PendingStudioSave,
  QuitSaveAbortReason,
  QuitSaveChainOutcome,
  QuitSaveDrainReport,
  StudioHeldDirtyNotice,
} from "../../types/studio-quit-save-handshake";
import {
  QUIT_SAVE_FINAL_CAP_MS,
  QUIT_SAVE_POLL_MS,
  QUIT_SAVE_RELEASE_WATCHDOG_MS,
  QUIT_SAVE_RENDERER_READY_WAIT_MS,
  QUIT_SAVE_STALL_CAP_MS,
  QUIT_SAVE_STALL_MS,
  QUIT_SAVE_STALL_POLL_MS,
  resolveQuitSaveBudget,
} from "../../lib/storage/studio-save-settle-budget";

export type QuitSaveOutcome =
  | "idle" | "saved" | "failed" | "timeout" | "renderer-not-ready" | "renderer-gone" | "session-end";
/** 触发:`app-quit` 是菜单/Dock/系统注销(分不开,统一记它),`hold-q` 是按住 Q。 */
export type QuitSaveTrigger = "window-close" | "app-quit" | "hold-q";
export type QuitSaveContinuation = "app-quit" | "window-close" | "none";
export type QuitSaveRenderer = "replied" | "silent" | "not-ready" | "gone";
/** `held` 还没派发的暂存;`queued` / `applying` 主进程在途;`write` 旧路整库写到一半;`failed` 落定了但没发布。 */
export type QuitSaveStage = "held" | "queued" | "applying" | "write" | "failed";

export interface QuitSaveUnpersisted {
  projectId: string;
  readId: string;
  requestId: string | null;
  stage: QuitSaveStage;
  /** 信封的 UTF-16 码元数;主进程在途与旧路写不知道长度,记 0。 */
  chars: number;
  cause: string | null;
  reason: string | null;
}

/** 保存服务回执里握手用得到的字段(pending() / receiptsFor() 的形状)。 */
export interface QuitSaveReceipt {
  projectId: string;
  readId: string;
  requestId: string;
  status: string;
  cause?: string | null;
  reason?: string | null;
}

/** 「应用要退出」位:应用级,`before-quit` / 按住 Q 进一次就置真;续走时消费,`closed` 与 abort 时清零。 */
export interface QuitIntent {
  request(trigger: Exclude<QuitSaveTrigger, "window-close">): void;
  peek(): QuitSaveTrigger | null;
  consume(): QuitSaveTrigger | null;
  clear(): void;
}

export function createQuitIntent(): QuitIntent {
  let current: QuitSaveTrigger | null = null;
  return {
    // 先到者留名:按住 Q 先记下 hold-q,随后的 before-quit 不改写它(触发与续走可以不同,§6)。
    request(trigger) { if (current === null) current = trigger; },
    peek: () => current,
    consume() { const value = current; current = null; return value; },
    clear() { current = null; },
  };
}

export interface StudioHeldDirtyEntry { projectId: string; readId: string; chars: number }

/** 暂存登记册:渲染层单向通报「这个读窗口有暂存未派发」,主进程只记最后一条。按窗口建,`closed` 清空。 */
export interface StudioHeldDirtyRegistry {
  note(notice: StudioHeldDirtyNotice): void;
  snapshot(): StudioHeldDirtyEntry[];
  clear(): void;
  readonly size: number;
}

export function createStudioHeldDirtyRegistry(): StudioHeldDirtyRegistry {
  const entries = new Map<string, StudioHeldDirtyEntry>();
  return {
    note(notice) {
      const key = `${notice.projectId}\u0000${notice.readId}`;
      if (notice.phase === "held") entries.set(key, { projectId: notice.projectId, readId: notice.readId, chars: notice.chars ?? 0 });
      else entries.delete(key);
    },
    snapshot: () => [...entries.values()],
    clear: () => entries.clear(),
    get size() { return entries.size; },
  };
}

export interface QuitSaveHandshakeDeps {
  /** 主进程在途的笔(保存服务只读查询)。 */
  pendingSaves(): PendingStudioSave[];
  /** 按请求号读回执(macOS 关窗超时后的 Final 记录用)。不认识的请求号不列。 */
  receiptsFor(requestIds: readonly string[]): QuitSaveReceipt[];
  registry: StudioHeldDirtyRegistry;
  renderer: {
    /** 渲染层进程还在(webContents 没毁、没 gone)。 */
    alive(): boolean;
    sendStart(handshakeId: string, deadlineAt: number): void;
    sendDeadline(handshakeId: string, deadlineAt: number): void;
    sendAborted(handshakeId: string, reason: QuitSaveAbortReason): void;
  };
  /** 同步写(diag-log 的 writeSync)。 */
  writeRecord(entry: DiagnosticsLogEntryInput): void;
  quitIntent: QuitIntent;
  appQuit(): void;
  windowClose(): void;
  /** 退出清理在不在进行(main-window 包一层 stopLocalServices 记的在途位)。 */
  cleanupInProgress?(): boolean;
  platform: string;
  env?: Record<string, string | undefined>;
  now?: () => number;
  /** 宏任务延后;默认 setImmediate。 */
  defer?: (run: () => void) => void;
}

export interface QuitSaveHandshake {
  /** 挂在窗口 `close` 上。 */
  onClose(event: { preventDefault(): void }): void;
  /** 挂在窗口 `closed` 上:撤销全部计时、清登记册、清位;macOS 关窗超时后另起 Final 轮询。 */
  onClosed(): void;
  onRendererGone(): void;
  onReady(): void;
  /** 只认主文档导航(`isMainFrame && !isInPlace`);子框加载不清就绪位。 */
  onMainFrameNavigation(isInPlace: boolean): void;
  /** 渲染层的排空回报;号不对的、迟到的忽略。 */
  onReport(report: QuitSaveDrainReport): void;
  /** 渲染层的暂存通报(held 入登记册、cleared 出登记册)。 */
  noteHeldDirty(notice: StudioHeldDirtyNotice): void;
  /** Windows 注销/关机:同步记一笔,不等、不发 IPC、不调 quit。 */
  onSessionEnd(): void;
  /** 测试与装配看状态用。 */
  readonly state: "idle" | "waiting" | "released";
}

type Timer = ReturnType<typeof setTimeout>;

interface Round {
  id: string;
  t0: number;
  trigger: QuitSaveTrigger;
  p0: PendingStudioSave[];
  expectedSaves: number;
  budgetMs: number;
  capMs: number;
  deadlineAt: number;
  deadlineExtended: boolean;
  seenApplying: Set<string>;
  report: QuitSaveDrainReport | null;
  /** 渲染层在顺延前的截止就报了超时:它的快照已过期,不再并入超时记录。 */
  staleReport: boolean;
  pollTimer: Timer | null;
  deadlineTimer: Timer | null;
}

const TERMINAL_STATUSES = new Set(["published", "not-published", "conflict", "unknown"]);
const OUTCOME_LEVELS: Record<QuitSaveOutcome, "info" | "warn"> = {
  idle: "info", saved: "info", "renderer-not-ready": "info",
  failed: "warn", timeout: "warn", "renderer-gone": "warn", "session-end": "warn",
};

let handshakeSequence = 0;

function pendingEntry(save: PendingStudioSave): QuitSaveUnpersisted {
  return { projectId: save.projectId, readId: save.readId, requestId: save.requestId, stage: save.status, chars: 0, cause: null, reason: null };
}

function heldEntry(entry: StudioHeldDirtyEntry): QuitSaveUnpersisted {
  return { projectId: entry.projectId, readId: entry.readId, requestId: null, stage: "held", chars: entry.chars, cause: null, reason: null };
}

function failedChainEntry(chain: QuitSaveChainOutcome): QuitSaveUnpersisted {
  return { projectId: chain.projectId, readId: chain.readId, requestId: chain.inFlightRequestId, stage: "failed", chars: chain.heldChars,
    cause: chain.cause ?? null, reason: chain.reason ?? null };
}

function timeoutChainEntry(chain: QuitSaveChainOutcome, mainSaysApplying: boolean): QuitSaveUnpersisted {
  return { projectId: chain.projectId, readId: chain.readId, requestId: chain.inFlightRequestId,
    // 主进程说得清这一笔此刻是 queued 还是 applying;主进程没有这笔(还没到)就按 queued 记。
    stage: chain.inFlightRequestId === null ? "held" : mainSaysApplying ? "applying" : "queued", chars: chain.heldChars, cause: chain.cause ?? null, reason: chain.reason ?? null };
}

/**
 * 并集:按请求号(没请求号的暂存按读窗口)去重,先到者留。旧路写在途的占位条目(stage: write)没有请求号、
 * 也分不出是哪一笔,不去重——渲染层交了几个就记几条。
 */
function mergeUnpersisted(groups: readonly (readonly QuitSaveUnpersisted[])[]): QuitSaveUnpersisted[] {
  const seen = new Set<string>();
  const merged: QuitSaveUnpersisted[] = [];
  for (const group of groups) {
    for (const entry of group) {
      if (entry.stage === "write") { merged.push(entry); continue; }
      const key = entry.requestId === null ? `held:${entry.projectId}\u0000${entry.readId}` : `req:${entry.requestId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(entry);
    }
  }
  return merged;
}

/**
 * 建一个窗口的握手状态机。`createWindow()` 里建一个,`closed` 后丢弃。
 */
export function createQuitSaveHandshake(deps: QuitSaveHandshakeDeps): QuitSaveHandshake {
  const now = deps.now ?? (() => Date.now());
  const defer = deps.defer ?? ((run: () => void) => { setImmediate(run); });
  const platform = deps.platform === "win32" ? "win32" : "darwin";
  const budget = resolveQuitSaveBudget(platform, deps.env ?? process.env);

  let state: QuitSaveHandshake["state"] = "idle";
  let round: Round | null = null;
  let lastId: string | null = null;
  let lastOutcome: QuitSaveOutcome | null = null;
  let lastTrigger: QuitSaveTrigger | null = null;
  let lastUnpersisted: QuitSaveUnpersisted[] = [];
  let closed = false;
  let ready = false;
  let gone = false;
  // 看门狗 A:close 放行后窗口还在。看门狗 B:续走已调用却迟迟没有 close。
  let watchdogA: Timer | null = null;
  let watchdogB: Timer | null = null;
  let finalTimer: Timer | null = null;

  const rendererState = (): QuitSaveRenderer => (gone ? "gone" : ready ? (round?.report ? "replied" : "silent") : "not-ready");

  const clearRoundTimers = () => {
    if (round?.pollTimer) clearTimeout(round.pollTimer);
    if (round?.deadlineTimer) clearTimeout(round.deadlineTimer);
    if (round) { round.pollTimer = null; round.deadlineTimer = null; }
  };
  const clearWatchdogs = () => {
    if (watchdogA) clearTimeout(watchdogA);
    if (watchdogB) clearTimeout(watchdogB);
    watchdogA = null; watchdogB = null;
  };

  /** 一条握手一条记录(§6):全部同步写,写在续走之前。 */
  function writeHandshake(outcome: QuitSaveOutcome, waitedMs: number, continuation: QuitSaveContinuation, unpersisted: QuitSaveUnpersisted[], renderer: QuitSaveRenderer) {
    const current = round!;
    const report = current.report;
    deps.writeRecord({
      level: OUTCOME_LEVELS[outcome],
      category: "storage",
      operationId: "quitSaveHandshake",
      requestId: current.id,
      message: `退出前保存握手：${outcome}`,
      durationMs: waitedMs,
      context: {
        trigger: current.trigger,
        continuation,
        platform,
        outcome,
        budgetMs: current.budgetMs,
        expectedSaves: current.expectedSaves,
        deadlineExtended: current.deadlineExtended,
        renderer,
        rendererSnapshot: current.staleReport ? "stale" : report ? "present" : "unavailable",
        pendingAtStart: current.p0,
        chains: current.staleReport ? [] : report?.chains ?? [],
        writesInFlight: current.staleReport ? 0 : report?.writesInFlight ?? 0,
        frozenDropped: current.staleReport ? { count: 0, chars: 0 } : report?.frozenDropped ?? { count: 0, chars: 0 },
        unpersisted,
        persistenceFailures: report?.persistenceFailures ?? 0,
      },
    });
  }

  function finish(outcome: QuitSaveOutcome, renderer: QuitSaveRenderer, unpersisted: QuitSaveUnpersisted[]) {
    const current = round!;
    clearRoundTimers();
    const waitedMs = Math.max(0, now() - current.t0);
    lastId = current.id; lastOutcome = outcome; lastTrigger = current.trigger; lastUnpersisted = unpersisted;
    // 续走与触发可以不同(实测 R1:触发是红钮、等待中选了退出):按消费那一刻的位走。
    const quitting = deps.quitIntent.peek();
    const continuation: QuitSaveContinuation = quitting === null ? "window-close" : "app-quit";
    // 铁律 2:记录先落盘,再改状态、再续走。
    writeHandshake(outcome, waitedMs, continuation, unpersisted, renderer);
    state = "released";
    // 铁律 3:位在续走时消费(消费即清)。
    deps.quitIntent.consume();
    // 铁律 1:续走一律经宏任务;先看窗口还在不在。
    defer(() => {
      if (closed) return;
      try {
        if (continuation === "app-quit") deps.appQuit(); else deps.windowClose();
      } catch (error) {
        abort("continuation-threw", { error: error instanceof Error ? error.message : String(error) });
        return;
      }
      armWatchdogB();
    });
  }

  /** ④ 到截止:未落盘 = 主进程在途 ∪ 登记册 ∪ 渲染层的超时快照(有就并;顺延前报的旧快照不并)。 */
  function finishTimeout() {
    const current = round!;
    const report = current.report;
    const chains = report && !current.staleReport ? report.chains : [];
    const pending = deps.pendingSaves();
    const applying = new Set(pending.filter((save) => save.status === "applying").map((save) => save.requestId));
    finish("timeout", rendererState(), mergeUnpersisted([
      // 失败的链排在主进程在途之前:同一请求号,带 cause / reason 的那条更说明问题。
      chains.filter((chain) => chain.outcome === "failed").map(failedChainEntry),
      chains.filter((chain) => chain.outcome === "timeout").map((chain) => timeoutChainEntry(chain, applying.has(chain.inFlightRequestId ?? ""))),
      pending.map(pendingEntry),
      deps.registry.snapshot().map(heldEntry),
      // 旧路写到一半的 setItem:渲染层只交得出个数,分不出是哪一笔。
      Array.from({ length: report && !current.staleReport ? report.writesInFlight : 0 }, (): QuitSaveUnpersisted => ({ projectId: "", readId: "", requestId: null, stage: "write", chars: 0, cause: null, reason: null })),
    ]));
  }

  /** 放行条件逐条看;每次主进程在途变化、回报到达、渲染层状态变化时调。 */
  function checkRelease(pending: PendingStudioSave[]) {
    const current = round;
    if (state !== "waiting" || !current) return;
    const report = current.report;
    if (report) {
      // 渲染层按同一个截止时刻报了超时:就是到截止了,不再等主进程在途(④)。
      if (report.outcome === "timeout") {
        // 竞态:某笔在旧截止前一个轮询拍内进入 applying,主进程顺延了截止、渲染层的计时器却先到点——
        // 这份超时回报早于主进程的截止,不理,等到顺延后的截止(轮询每拍再看);它的快照已过期。
        if (now() < current.deadlineAt) { current.staleReport = true; return; }
        finishTimeout();
        return;
      }
      // ① 回报已到 且 主进程在途为空——回报到了、在途没清,不放行(M2b)。
      if (pending.length === 0) {
        const failed = report.chains.some((chain) => chain.outcome === "failed");
        const idle = report.outcome === "settled" && report.chains.length === 0 && current.p0.length === 0;
        finish(failed ? "failed" : idle ? "idle" : "saved", "replied",
          mergeUnpersisted([
            report.chains.filter((chain) => chain.outcome === "failed").map(failedChainEntry),
            report.chains.filter((chain) => chain.outcome === "timeout").map((chain) => timeoutChainEntry(chain, pending.some((save) => save.requestId === chain.inFlightRequestId && save.status === "applying"))),
          ]));
      }
      return;
    }
    // ② 渲染层已毁 且 主进程在途为空:登记册里的暂存随它一起没了。
    if (gone) {
      if (pending.length === 0) finish("renderer-gone", "gone", deps.registry.snapshot().map(heldEntry));
      return;
    }
    // ③ 渲染层未就绪、3 秒没回报、主进程无在途、登记册为空。
    if (!ready && now() - current.t0 >= QUIT_SAVE_RENDERER_READY_WAIT_MS && pending.length === 0 && deps.registry.size === 0) {
      finish("renderer-not-ready", "not-ready", []);
    }
  }

  /** 每 200 毫秒:读主进程在途,第一次见到某笔 applying 就顺延截止(封顶内);顺带再判一次放行。 */
  function poll() {
    const current = round;
    if (state !== "waiting" || !current) return;
    const pending = deps.pendingSaves();
    for (const save of pending) {
      if (save.status !== "applying" || current.seenApplying.has(save.requestId)) continue;
      current.seenApplying.add(save.requestId);
      const extended = Math.min(current.t0 + current.capMs, Math.max(current.deadlineAt, now() + budget.perSaveMs + budget.baseMs));
      if (extended <= current.deadlineAt) continue;
      current.deadlineAt = extended;
      current.deadlineExtended = true;
      if (current.deadlineTimer) clearTimeout(current.deadlineTimer);
      current.deadlineTimer = setTimeout(() => { current.deadlineTimer = null; if (state === "waiting") finishTimeout(); }, Math.max(0, extended - now()));
      if (!gone) deps.renderer.sendDeadline(current.id, extended);
    }
    checkRelease(pending);
    if (state === "waiting") current.pollTimer = setTimeout(poll, QUIT_SAVE_POLL_MS);
  }

  function begin() {
    const p0 = deps.pendingSaves();
    const current: Round = {
      id: `quit-save-${++handshakeSequence}`,
      t0: now(),
      trigger: deps.quitIntent.peek() ?? "window-close",
      p0,
      expectedSaves: Math.max(1, p0.length + deps.registry.size),
      budgetMs: 0, capMs: budget.capMs, deadlineAt: 0, deadlineExtended: false,
      seenApplying: new Set(p0.filter((save) => save.status === "applying").map((save) => save.requestId)),
      report: null, staleReport: false, pollTimer: null, deadlineTimer: null,
    };
    current.budgetMs = Math.min(budget.capMs, budget.baseMs + budget.perSaveMs * current.expectedSaves);
    current.deadlineAt = current.t0 + current.budgetMs;
    round = current;
    if (deps.renderer.alive() && !gone) deps.renderer.sendStart(current.id, current.deadlineAt);
    else gone = true;
    current.deadlineTimer = setTimeout(() => { current.deadlineTimer = null; if (state === "waiting") finishTimeout(); }, current.budgetMs);
    current.pollTimer = setTimeout(poll, QUIT_SAVE_POLL_MS);
    // 渲染层已毁且主进程无在途:同步就完成(M6/M14)——但续走仍经宏任务,不在 onClose 里。
    if (gone) checkRelease(p0);
  }

  function abort(reason: QuitSaveAbortReason, context: { cleanupInProgress?: boolean; error?: string } = {}) {
    if (state !== "released") return;
    clearWatchdogs();
    if (deps.renderer.alive()) deps.renderer.sendAborted(lastId ?? "", reason);
    // 清理确在进行、拖到上界才中止:不是握手的错,只记 warn;其余三种 error。
    const level = reason === "continuation-stalled" && context.cleanupInProgress === true ? "warn" : "error";
    deps.writeRecord({
      level, category: "storage", operationId: "quitSaveHandshakeAborted", requestId: lastId ?? undefined,
      message: `退出前保存握手放行后没走成：${reason}`,
      context: { reason, handshakeOutcome: lastOutcome, trigger: lastTrigger, cleanupInProgress: context.cleanupInProgress ?? false,
        ...(context.error === undefined ? {} : { error: context.error }) },
    });
    deps.quitIntent.clear();
    state = "idle";
    round = null;
  }

  /** 看门狗 A:close 真被放行那一刻起,5 秒后窗口还在就中止(关窗被 beforeunload 取消)。close 已到,B 的职责结束。 */
  function armWatchdogA() {
    if (state !== "released" || watchdogA) return;
    if (watchdogB) { clearTimeout(watchdogB); watchdogB = null; }
    watchdogA = setTimeout(() => { watchdogA = null; abort("window-survived"); }, QUIT_SAVE_RELEASE_WATCHDOG_MS);
  }

  /** 看门狗 B:续走已调用却迟迟没有 close——清理在进行就等(上界 60 秒),否则 5 秒。 */
  function armWatchdogB() {
    if (state !== "released" || watchdogA) return;
    const startedAt = now();
    const tick = () => {
      watchdogB = null;
      if (state !== "released" || watchdogA) return;
      const elapsed = now() - startedAt;
      if (deps.cleanupInProgress?.()) {
        if (elapsed >= QUIT_SAVE_STALL_CAP_MS) abort("continuation-stalled", { cleanupInProgress: true });
        else watchdogB = setTimeout(tick, QUIT_SAVE_STALL_POLL_MS);
        return;
      }
      if (elapsed >= QUIT_SAVE_STALL_MS) abort("continuation-stalled", { cleanupInProgress: false });
      else watchdogB = setTimeout(tick, Math.min(QUIT_SAVE_STALL_POLL_MS, Math.max(1, QUIT_SAVE_STALL_MS - elapsed)));
    };
    watchdogB = setTimeout(tick, QUIT_SAVE_STALL_POLL_MS);
  }

  /** macOS 关窗超时之后:应用还活着,窗口销毁后在途笔要到下一处属主核对才中止;轮询到终态(或 5 秒)写 Final。 */
  function startFinalPoll() {
    const id = lastId ?? "";
    const ids = lastUnpersisted.filter((entry) => entry.requestId !== null).map((entry) => entry.requestId as string);
    const startedAt = now();
    const tick = () => {
      finalTimer = null;
      const receipts = deps.receiptsFor(ids);
      const allTerminal = ids.length > 0 && receipts.length === ids.length && receipts.every((receipt) => TERMINAL_STATUSES.has(receipt.status));
      if (allTerminal || now() - startedAt >= QUIT_SAVE_FINAL_CAP_MS) {
        deps.writeRecord({
          level: "info", category: "storage", operationId: "quitSaveHandshakeFinal", requestId: id,
          message: "退出前保存握手：关窗后的最终回执",
          durationMs: Math.max(0, now() - startedAt),
          context: { trigger: "window-close", receipts, allTerminal },
        });
        return;
      }
      finalTimer = setTimeout(tick, QUIT_SAVE_POLL_MS);
    };
    tick();
  }

  return {
    get state() { return state; },

    onClose(event) {
      if (state === "released") { armWatchdogA(); return; }
      // idle:拦下、开等。waiting:等的时候又按了一次,忽略。
      event.preventDefault();
      if (state === "waiting") return;
      state = "waiting";
      begin();
    },

    onClosed() {
      closed = true;
      clearRoundTimers();
      clearWatchdogs();
      if (finalTimer) clearTimeout(finalTimer);
      finalTimer = null;
      deps.quitIntent.clear();
      deps.registry.clear();
      state = "idle";
      round = null;
      // 只在 macOS 关窗且上一条是 timeout 时出现(应用还活着,补读得到);退出路径上进程随即结束,补读不到。
      const finalWanted = platform === "darwin" && lastOutcome === "timeout" && lastTrigger === "window-close";
      lastOutcome = null; lastTrigger = null;
      if (finalWanted) startFinalPoll();
    },

    onRendererGone() {
      gone = true;
      ready = false;
      if (state === "waiting") checkRelease(deps.pendingSaves());
    },

    onReady() {
      ready = true;
      gone = false;
    },

    onMainFrameNavigation(isInPlace) {
      // 只认主文档导航(装配处已按 isMainFrame 过滤);同文档锚点跳转不清。
      if (!isInPlace) ready = false;
    },

    onReport(report) {
      if (state !== "waiting" || !round || report.handshakeId !== round.id) return;
      round.report = report;
      checkRelease(deps.pendingSaves());
    },

    noteHeldDirty(notice) {
      deps.registry.note(notice);
    },

    onSessionEnd() {
      // 先写再做别的,且什么都不调(§3.5):系统在处理函数返回后即结束进程。
      const pending = deps.pendingSaves().map(pendingEntry);
      const held = deps.registry.snapshot().map(heldEntry);
      deps.writeRecord({
        level: "warn", category: "storage", operationId: "quitSaveHandshake",
        message: "退出前保存握手：session-end(系统注销,不等不拦)",
        durationMs: 0,
        context: { trigger: "session-end", continuation: "none", platform, outcome: "session-end", budgetMs: 0, expectedSaves: 0, deadlineExtended: false,
          renderer: "gone", rendererSnapshot: "unavailable", pendingAtStart: pending.map((entry) => ({ projectId: entry.projectId, readId: entry.readId, requestId: entry.requestId, status: entry.stage })),
          chains: [], writesInFlight: 0, frozenDropped: { count: 0, chars: 0 }, unpersisted: mergeUnpersisted([pending, held]), persistenceFailures: 0 },
      });
    },
  };
}

/** 装配处要接的最小事件面(窗口 / webContents);这样这两个帮手不依赖 electron,可单测。 */
export interface QuitSaveEventTarget {
  on(event: string, listener: (...args: never[]) => void): unknown;
  off?(event: string, listener: (...args: never[]) => void): unknown;
}

/** `did-start-navigation` 的事件对象自带的参数(44.5.1 的 WebContentsDidStartNavigationEventParams);位置参数已标 @deprecated。 */
interface DidStartNavigationDetails {
  isMainFrame?: unknown;
  isSameDocument?: unknown;
}

/**
 * 装配用:webContents 的两处事件接到状态机上——`did-start-navigation` 只认主文档导航
 * (`isMainFrame && !isSameDocument`;`did-start-loading` 对任何子框加载都触发,不能用),`render-process-gone` 算 gone。
 * 读事件对象上的 `details.isMainFrame / isSameDocument`,不靠已标 @deprecated 的位置参数;位置参数只作兜底。
 * 返回解绑函数。
 */
export function bindQuitSaveRendererEvents(
  target: QuitSaveEventTarget,
  handshake: Pick<QuitSaveHandshake, "onMainFrameNavigation" | "onRendererGone">,
): () => void {
  const onNavigation = (details: DidStartNavigationDetails | undefined, _url: unknown, positionalInPlace?: boolean, positionalMainFrame?: boolean) => {
    const fromDetails = typeof details?.isMainFrame === "boolean";
    const isMainFrame = fromDetails ? details.isMainFrame : positionalMainFrame === true;
    const isSameDocument = fromDetails ? details!.isSameDocument === true : positionalInPlace === true;
    if (isMainFrame) handshake.onMainFrameNavigation(isSameDocument);
  };
  const onGone = () => handshake.onRendererGone();
  target.on("did-start-navigation", onNavigation as (...args: never[]) => void);
  target.on("render-process-gone", onGone);
  return () => {
    target.off?.("did-start-navigation", onNavigation as (...args: never[]) => void);
    target.off?.("render-process-gone", onGone);
  };
}

/**
 * 装配用:Windows 注销/关机。`query-session-end` 不拦(拦下等于取消用户的注销,而一笔 36–59 秒也赶不上系统给的窗口);
 * `session-end` 只同步记一笔——不等待、不发 IPC、不调 `app.quit()`(那里调了进程反而不会立即终止,设计 §1.6 第 3 条)。
 */
export function bindQuitSaveSessionEnd(target: QuitSaveEventTarget, handshake: Pick<QuitSaveHandshake, "onSessionEnd">): void {
  target.on("query-session-end", () => undefined);
  target.on("session-end", () => handshake.onSessionEnd());
}

/** 装配面:建窗那一刻存下的两个引用——窗口本身,与它的 webContents。 */
export type QuitSaveWindowLike = QuitSaveEventTarget;

/**
 * 把一个窗口接上它的握手状态机:close / closed / session-end 挂窗口,导航与崩溃挂 webContents。
 * **`closed` 处理器只许用建窗时存下的 `contents`,不碰 `window.*`**——`closed` 发出时窗口已销毁,
 * 评审实测读 `window.webContents` 抛 `TypeError: Object has been destroyed`,`onClosed()` 就永远跑不到:
 * 看门狗 A 不撤(关窗成功 5 秒后假告警)、Final 记录写不出、位与登记册不清、握手表项泄漏。
 * `onClosed` 在 `handshake.onClosed()` 之前调(装配处用它清握手表)。
 */
export function attachQuitSaveHandshake(
  window: QuitSaveWindowLike,
  contents: QuitSaveEventTarget,
  handshake: QuitSaveHandshake,
  onClosed: () => void = () => undefined,
): void {
  window.on("close", (event: { preventDefault(): void }) => handshake.onClose(event));
  window.on("closed", () => {
    onClosed();
    handshake.onClosed();
  });
  bindQuitSaveRendererEvents(contents, handshake);
  bindQuitSaveSessionEnd(window, handshake);
}
