import type { StudioWorkflowWindowReadResponse } from "@/types/studio-workflow-window";
import { getActiveProjectId } from "./project-storage";
import { reportPersistenceFailure, getPersistenceFailures } from "./persistence-status";
import { StudioWorkflowWindowSaveFailure, armStudioWorkflowActiveTarget } from "./studio-workflow-window-save-bridge";
import { readStudioWorkflowWindowFromMain } from "./studio-workflow-window-bridge";
import { describeStudioWorkflowSaveFailure, STUDIO_WORKFLOW_SAVE_CONFIRM_MESSAGE } from "./studio-workflow-save-recovery";

/** 失败时用来判断"是不是同一个读来源"的最小视图,只比对象身份。 */
export interface WindowSaveOwnershipView {
  memory: object | null;
}

export interface WindowSaveRetryInput {
  /** setItem 里抛出来的原始错误(可能是回执失败,也可能是关链/传输错误)。 */
  error: unknown;
  /** 失败所属项目。 */
  pid: string;
  /** 失败登记的键(与保存分支共用同一个 key)。 */
  failureKey: string;
  /** 读响应里的指纹:只在回执没带失败时刻盘面指纹时兜底(读响应在成功发布后不会刷新,不能当"盘面现状")。 */
  fingerprint: string;
  /** 取当前读来源;返回 memory 用于确认项目没被切走或重新水合。 */
  ownership: () => WindowSaveOwnershipView | undefined;
  /** P3 接线:采纳新读响应为新来源。缺省=不提供重试。 */
  adopt?: (response: StudioWorkflowWindowReadResponse) => void;
  /** P3 接线:用当前内存态再走一次 persist。 */
  resave?: () => void;
  /** 当前内存里的活动章;与盘上登记的活动章不同时(切章后的首笔保存),重试按这一章重读窗口并带上它的凭证。 */
  activeChapterId?: () => string | null | undefined;
}

const DEFAULT_RETRY_WAIT_MS = 30_000;
const GENERIC_CLOSED_MESSAGE = '工作流窗口保存未确认，请重新装载后处理冲突。';
const SWITCHED_MESSAGE = '项目已切换或重新装载，这些编辑无法再保存。';
const CHAPTER_TARGET_MESSAGE = '当前章节与盘上记录的活动章不一致，这次保存无法通过重试写回；这些编辑尚未落盘，请切回盘上记录的章节或重新打开项目。';

/**
 * 工作流窗口保存失败后的恢复入口(P3)。一个适配器一个实例:同时只允许一个重试在飞,
 * 重存结束后由 settle() 把等待中的重试唤醒。
 */
export function createWindowSaveRetryRuntime(options: { retryWaitMs?: number } = {}) {
  let retrying = false;
  let waiters: Array<() => void> = [];

  const settle = (): void => {
    const current = waiters;
    waiters = [];
    for (const resolve of current) resolve();
  };

  const fail = (input: WindowSaveRetryInput): void => {
    const failure = input.error instanceof StudioWorkflowWindowSaveFailure ? input.error : null;
    const description = failure && failure.cause !== null ? describeStudioWorkflowSaveFailure(failure.cause) : null;
    const message = description?.message ?? GENERIC_CLOSED_MESSAGE;
    const retryable = description !== null && description.retry !== 'none'
      && typeof input.adopt === 'function' && typeof input.resave === 'function';
    // 失败时的内存来源与指纹:切走再切回会重新水合出新来源,那时这些编辑已经救不回。
    // 采纳成功后这两个基线随新来源更新,重试再交回时不会拿旧来源去比。
    // 指纹优先用回执里的「失败时刻盘面指纹」——读响应只在读那一刻拍过像,同一读来源成功保存过之后
    // 它的指纹就已落后于盘面,拿它比会把应用自己前几笔保存当成"盘上有别的改动"。
    let baselineMemory = input.ownership()?.memory ?? null;
    let baselineFingerprint = failure?.fingerprint ?? input.fingerprint;

    const switched = (): boolean => {
      const ownershipNow = input.ownership();
      return getActiveProjectId() !== input.pid || (baselineMemory !== null && ownershipNow?.memory !== baselineMemory);
    };

    const recover = (confirmed: boolean): Promise<void> => {
      const run = async (): Promise<void> => {
        if (retrying) return;
        retrying = true;
        try {
          if (switched()) {
            reportPersistenceFailure({ key: input.failureKey, operation: 'write', message: SWITCHED_MESSAGE });
            return;
          }
          let fresh = await readStudioWorkflowWindowFromMain(input.pid);
          if (!fresh || fresh.kind !== 'project-shards' || !fresh.sourceToken || !input.adopt || !input.resave) {
            // 没有可用的新窗口凭证（布局变了/桥缺席）：不退回通用写路径。
            reportPersistenceFailure({ key: input.failureKey, operation: 'write', message });
            return;
          }
          // 主进程 planWindow 只放行写盘上 manifest 记录的活动章。内存活动章是另一章(切章后的首笔保存
          // 还没发布)时,上面读回来的是盘上旧章的窗口,拿它重存必回 not-published。改按内存活动章重读窗口,
          // 并像切章装窗时那样给这个窗口登记下一笔保存的凭证(凭证章 = 读窗口章 = 基线活动章 = 提交状态的活动章),
          // 重存走与切章后首笔保存同一条准入。没有内存活动章、读不到、登记不上:不写。
          const memoryActive = input.activeChapterId ? input.activeChapterId() : undefined;
          if (memoryActive !== undefined && (fresh.activeChapterId ?? null) !== memoryActive) {
            const refused = (): void => {
              reportPersistenceFailure({ key: input.failureKey, operation: 'write', message: CHAPTER_TARGET_MESSAGE });
            };
            if (memoryActive === null) {
              refused();
              return;
            }
            let chapterWindow: StudioWorkflowWindowReadResponse | undefined;
            try {
              chapterWindow = await readStudioWorkflowWindowFromMain(input.pid, memoryActive);
            } catch {
              chapterWindow = undefined;
            }
            if (!chapterWindow || !armStudioWorkflowActiveTarget(chapterWindow, memoryActive)) {
              refused();
              return;
            }
            fresh = chapterWindow;
          }
          if (!confirmed && fresh.fingerprint !== baselineFingerprint) {
            // 失败后盘面又变了:不写,先让用户显式确认覆盖。文案换成"被别处改过",
            // 不能沿用原 cause(not-published 会说是"盘面未改动")与确认文案自相矛盾。
            reportPersistenceFailure({ key: input.failureKey, operation: 'write',
              message: describeStudioWorkflowSaveFailure('source-changed').message,
              confirmMessage: STUDIO_WORKFLOW_SAVE_CONFIRM_MESSAGE,
              confirmRetry: () => recover(true) });
            return;
          }
          // 读盘要 5–6 秒:回来后再核一次来源,期间切章/重新水合都不许用旧包覆盖新来源。
          if (switched()) {
            reportPersistenceFailure({ key: input.failureKey, operation: 'write', message: SWITCHED_MESSAGE });
            return;
          }
          input.adopt(fresh);
          // 采纳后来源与基线都换了:后续再点重试要用新来源/新指纹去比。
          baselineMemory = input.ownership()?.memory ?? baselineMemory;
          baselineFingerprint = fresh.fingerprint;
          // 等这一笔重存结束(成功由保存分支 clearPersistenceFailure,失败由 fail 重新登记)。
          // 若这次重存走不到窗口分支,超时也要把重试权交回,不能把 retrying 永久卡住。
          const settled = new Promise<boolean>((resolve) => {
            const timer = setTimeout(() => resolve(false), options.retryWaitMs ?? DEFAULT_RETRY_WAIT_MS);
            waiters.push(() => { clearTimeout(timer); resolve(true); });
          });
          input.resave();
          const acknowledged = await settled;
          if (!acknowledged) {
            reportPersistenceFailure({ key: input.failureKey, operation: 'write', message,
              ...(confirmed
                ? { confirmMessage: STUDIO_WORKFLOW_SAVE_CONFIRM_MESSAGE, confirmRetry: () => recover(true) }
                : { retry: () => recover(false) }) });
          }
        } catch (retryError) {
          // 内部英文错误不进横幅;原文留给日志。
          console.error('[StudioWorkflowShardedStorage] 工作流窗口重试失败:', retryError);
          reportPersistenceFailure({ key: input.failureKey, operation: 'write', message,
            ...(confirmed
              ? { confirmMessage: STUDIO_WORKFLOW_SAVE_CONFIRM_MESSAGE, confirmRetry: () => recover(true) }
              : { retry: () => recover(false) }) });
        } finally {
          retrying = false;
        }
      };
      return run();
    };

    if (retryable && description) {
      reportPersistenceFailure({ key: input.failureKey, operation: 'write', message,
        ...(description.retry === 'confirm'
          // confirm 类只给确认动作:通用 retry 契约的其它调用方不能绕过确认直接覆盖。
          ? { confirmMessage: STUDIO_WORKFLOW_SAVE_CONFIRM_MESSAGE, confirmRetry: () => recover(true) }
          : { retry: () => recover(false) }) });
    } else if (description !== null) {
      // 带 cause 但不可重试(fatal):必须覆盖旧的可重试登记——项目已被锁/窗口已换时
      // 继续显示「重试保存」和乐观文案是在骗人。
      reportPersistenceFailure({ key: input.failureKey, operation: 'write', message });
    } else {
      // 冲突后的后续 set 会因链已关抛无 cause 的普通错误:任何已登记的分型(可重试、
      // 待确认、fatal)都比这条通用文案具体,不要覆盖掉它。
      const existing = getPersistenceFailures().find(item => item.key === input.failureKey);
      if (!existing) reportPersistenceFailure({ key: input.failureKey, operation: 'write', message });
    }
  };

  return { fail, settle };
}
