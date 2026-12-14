import { performance } from "node:perf_hooks";

/**
 * 整库保存的协作让出（1214）。保存的每一段重活都是同步循环：采样、预检、落盘、翻清单前后的整像核对。
 * 这些循环本身不 await，所以保存期间主进程的事件循环一次也不让出（E 步试验台：20 毫秒定时器六轮 0 次）。
 *
 * 这里只提供一件东西：一个 50 毫秒预算的切点。重循环的每个条目边界调用 `slice()`，预算到了就交回一个
 * 宏任务 Promise，由驱动器 `await`；没到就返回 null，同步继续。段与段之间用 `boundary()` 无条件让一次。
 *
 * 必须是宏任务：`Promise.resolve()` / `queueMicrotask` 只清微任务，事件循环不会进入 timers/poll 阶段，
 * 20 毫秒定时器仍然轮不到。`setImmediate` 是 check 阶段的宏任务，转一圈会先跑 timers 阶段。
 * 不用 `setTimeout(0)`：它本身创建定时器并带最小延迟/嵌套钳制，会和「用定时器测定时器」的试验台互相干扰。
 *
 * 同步驱动器 `drainStudioWorkflowSteps` 从不 await：现有同步导出与测试看到的控制流、异常与调用次序不变。
 * 协作驱动器 `drainStudioWorkflowStepsCooperative` 只在两次 `next()` 之间 await，生成器体里没有 await。
 */
export const STUDIO_WORKFLOW_YIELD_SLICE_MS = 50;

export interface StudioWorkflowCooperative {
  /** 预算到了回一个宏任务 Promise；没到回 null。 */
  slice(): Promise<void> | null;
  /** 段界：无条件让一个宏任务，并把预算重新起算。 */
  boundary(): Promise<void>;
}

export function createStudioWorkflowCooperative(
  sliceMs: number = STUDIO_WORKFLOW_YIELD_SLICE_MS,
): StudioWorkflowCooperative {
  let mark = performance.now();
  const turn = (): Promise<void> => new Promise<void>((resolve) => { setImmediate(resolve); });
  return {
    slice() {
      if (performance.now() - mark < sliceMs) return null;
      mark = performance.now();
      return turn();
    },
    boundary() {
      mark = performance.now();
      return turn();
    },
  };
}

/** 同步驱动：把步骤生成器一次跑完，不 await。返回值与抛错与直接写循环相同。 */
export function drainStudioWorkflowSteps<T>(steps: Generator<void, T, void>): T {
  let next = steps.next();
  while (!next.done) next = steps.next();
  return next.value;
}

/** 协作驱动：每个条目边界按预算让出一个宏任务；生成器内的逻辑与同步驱动逐字相同。 */
export async function drainStudioWorkflowStepsCooperative<T>(
  steps: Generator<void, T, void>,
  coop: StudioWorkflowCooperative,
): Promise<T> {
  let next = steps.next();
  while (!next.done) {
    const turn = coop.slice();
    if (turn) await turn;
    next = steps.next();
  }
  return next.value;
}
