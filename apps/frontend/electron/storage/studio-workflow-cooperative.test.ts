// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  createStudioWorkflowCooperative,
  drainStudioWorkflowSteps,
  drainStudioWorkflowStepsCooperative,
} from "./studio-workflow-cooperative";

/** 每次让出前忙等 ms 毫秒：保证协作驱动真的跨过 20 毫秒，微任务对照也真的占满时间。 */
function* busySteps(count: number, ms: number): Generator<void, number, void> {
  for (let index = 0; index < count; index += 1) {
    const until = performance.now() + ms;
    while (performance.now() < until) { /* 同步占住主线程 */ }
    yield;
  }
  return count;
}

/** 只等微任务的对照驱动：证明微任务不让出，不能冒充宏任务让出。 */
async function drainWithMicrotasksOnly<T>(steps: Generator<void, T, void>): Promise<T> {
  let next = steps.next();
  while (!next.done) {
    await Promise.resolve();
    next = steps.next();
  }
  return next.value;
}

describe("studio-workflow cooperative yield", () => {
  it("lets a 20 ms interval fire while the cooperative driver yields between steps", async () => {
    const coop = createStudioWorkflowCooperative(0);
    let ticks = 0;
    const timer = setInterval(() => { ticks += 1; }, 20);
    const started = performance.now();
    const result = await drainStudioWorkflowStepsCooperative(busySteps(150, 1), coop);
    const elapsed = performance.now() - started;
    clearInterval(timer);
    expect(result).toBe(150);
    expect(elapsed).toBeGreaterThanOrEqual(100);
    expect(ticks).toBeGreaterThan(0);
  });

  it("does not count as a yield when the driver only awaits microtasks", async () => {
    let ticks = 0;
    const timer = setInterval(() => { ticks += 1; }, 20);
    const result = await drainWithMicrotasksOnly(busySteps(120, 1));
    clearInterval(timer);
    expect(result).toBe(120);
    expect(ticks).toBe(0);
  });

  it("runs the same step generator synchronously with no event-loop turn, result or error unchanged", () => {
    let ticks = 0;
    const timer = setInterval(() => { ticks += 1; }, 20);
    const result = drainStudioWorkflowSteps(busySteps(50, 1));
    clearInterval(timer);
    expect(result).toBe(50);
    expect(ticks).toBe(0);
    expect(() => drainStudioWorkflowSteps(function* (): Generator<void, never, void> {
      yield;
      throw new Error("boom");
    }())).toThrow(/boom/);
  });

  it("hands back a macrotask only when the slice budget is spent, and always on a boundary", async () => {
    const large = createStudioWorkflowCooperative(1_000);
    expect(large.slice()).toBeNull();
    const zero = createStudioWorkflowCooperative(0);
    const turn = zero.slice();
    expect(turn).toBeInstanceOf(Promise);
    await turn;
    const boundary = zero.boundary();
    expect(boundary).toBeInstanceOf(Promise);
    await boundary;
  });

  it("runs finally after a throw that follows a yielded step", async () => {
    let closed = false;
    function* steps(): Generator<void, never, void> {
      try { yield; throw new Error("boom"); } finally { closed = true; }
    }
    expect(() => drainStudioWorkflowSteps(steps())).toThrow(/boom/);
    expect(closed).toBe(true);
    closed = false;
    await expect(drainStudioWorkflowStepsCooperative(steps(), createStudioWorkflowCooperative(0))).rejects.toThrow(/boom/);
    expect(closed).toBe(true);
  });

  it("waits for a promise a step yields before the next step, slice budget unspent or not", async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    let after = false;
    function* steps(): Generator<void | Promise<void>, string, void> {
      yield pending;
      after = true;
      return "done";
    }
    let settled = false;
    const run = drainStudioWorkflowStepsCooperative(steps(), createStudioWorkflowCooperative(1_000))
      .then((value) => { settled = true; return value; });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(after).toBe(false);
    expect(settled).toBe(false);
    release();
    await expect(run).resolves.toBe("done");
    expect(after).toBe(true);
  });

  it("fails the run with the error of a yielded promise, and the generator's finally still runs", async () => {
    let closed = false;
    function* steps(): Generator<void | Promise<void>, never, void> {
      try { yield Promise.reject(new Error("guard failed")); } finally { closed = true; }
      throw new Error("unreachable");
    }
    await expect(drainStudioWorkflowStepsCooperative(steps(), createStudioWorkflowCooperative(1_000))).rejects.toThrow(/guard failed/);
    expect(closed).toBe(true);
  });

  it("refuses, in the synchronous driver, a step that yields a promise", () => {
    let after = false;
    function* steps(): Generator<void | Promise<void>, never, void> {
      yield Promise.resolve();
      after = true;
      throw new Error("unreachable");
    }
    expect(() => drainStudioWorkflowSteps(steps())).toThrow(/cannot wait for an asynchronous step/);
    expect(after).toBe(false);
  });

  it("runs the generator's finally when the synchronous driver refuses a yielded promise", () => {
    let closed = false;
    function* steps(): Generator<void | Promise<void>, never, void> {
      try { yield Promise.resolve(); } finally { closed = true; }
      throw new Error("unreachable");
    }
    expect(() => drainStudioWorkflowSteps(steps())).toThrow(/cannot wait for an asynchronous step/);
    expect(closed).toBe(true);
  });
});
