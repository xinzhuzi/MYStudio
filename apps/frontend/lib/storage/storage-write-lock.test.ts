// @vitest-environment jsdom
/**
 * 项目级存储写锁测试(D41):获取/互斥/心跳/陈旧接管/竞速验主/释放/桥缺席放行。
 * 桥用内存 Map 模拟;时钟注入做确定性。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStorageWriteLock, type StorageLockBridge } from "./storage-write-lock";

function makeBridge() {
  const files = new Map<string, string>();
  const bridge: StorageLockBridge = {
    readText: async ({ relativePath: p }: { projectId: string; relativePath: string }) => {
      const text = files.get(p);
      return text === undefined ? { success: false, error: "not found" } : { success: true, text };
    },
    writeBinary: async ({ relativePath: p, bytes }: { projectId: string; relativePath: string; bytes: Uint8Array }) => {
      files.set(p, new TextDecoder().decode(bytes));
      return { success: true };
    },
    deleteFile: async ({ relativePath: p }: { projectId: string; relativePath: string }) => {
      files.delete(p);
      return { success: true };
    },
  };
  return { files, bridge };
}

function lockContent(files: Map<string, string>) {
  const raw = files.get("store/.storage-write-lock.json");
  return raw ? (JSON.parse(raw) as { id?: string; ts?: number }) : null;
}

let clock: number;
const now = () => clock;

beforeEach(() => {
  clock = 100_000;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("租约获取与互斥", () => {
  it("空锁位→获取成功并落锁文件(id+ts)", async () => {
    const { files, bridge } = makeBridge();
    const lock = createStorageWriteLock(() => bridge, { now });
    const v = await lock.ensure("proj-a");
    expect(v.ok).toBe(true);
    const c = lockContent(files);
    expect(c?.id).toBeTruthy();
    expect(typeof c?.ts).toBe("number");
    await lock.release("proj-a");
  });

  it("他人新鲜持锁→拒写并给出持锁者取证", async () => {
    const { files, bridge } = makeBridge();
    files.set("store/.storage-write-lock.json", JSON.stringify({ id: "other-instance", ts: now() - 1000 }));
    const lock = createStorageWriteLock(() => bridge, { now });
    const v = await lock.ensure("proj-a");
    expect(v.ok).toBe(false);
    expect(v.reason).toContain("other-in");
    // 锁未被覆盖(仍是他人)
    expect(lockContent(files)?.id).toBe("other-instance");
  });

  it("陈旧锁(>staleMs)→接管", async () => {
    const { files, bridge } = makeBridge();
    files.set("store/.storage-write-lock.json", JSON.stringify({ id: "dead-instance", ts: now() - 60_000 }));
    const lock = createStorageWriteLock(() => bridge, { now, staleMs: 15_000 });
    const v = await lock.ensure("proj-a");
    expect(v.ok).toBe(true);
    expect(lockContent(files)?.id).not.toBe("dead-instance");
    await lock.release("proj-a");
  });

  it("ts=0(已释放标记)→立即获取", async () => {
    const { files, bridge } = makeBridge();
    files.set("store/.storage-write-lock.json", JSON.stringify({ id: "gone", ts: 0 }));
    const lock = createStorageWriteLock(() => bridge, { now });
    expect((await lock.ensure("proj-a")).ok).toBe(true);
    await lock.release("proj-a");
  });
});

describe("心跳与竞速", () => {
  it("已持锁时 ensure 快路径通过;跨心跳窗补刷 ts", async () => {
    const { files, bridge } = makeBridge();
    const lock = createStorageWriteLock(() => bridge, { now, beatMs: 5000 });
    await lock.ensure("proj-a");
    const ts1 = lockContent(files)?.ts;
    clock += 1000;
    expect((await lock.ensure("proj-a")).ok).toBe(true);
    expect(lockContent(files)?.ts).toBe(ts1); // 窗内不刷
    clock += 6000;
    expect((await lock.ensure("proj-a")).ok).toBe(true);
    expect(lockContent(files)?.ts).toBeGreaterThan(ts1!); // 跨窗补刷
    await lock.release("proj-a");
  });

  it("锁写入失败(桥异常)→拒写不持有", async () => {
    const broken: StorageLockBridge = {
      readText: async () => null,
      writeBinary: async () => { throw new Error("disk full"); },
      deleteFile: async () => ({ success: true }),
    };
    const lock = createStorageWriteLock(() => broken, { now });
    const v = await lock.ensure("proj-a");
    expect(v.ok).toBe(false);
    expect(v.reason).toContain("写入失败");
  });
});

describe("释放与降级", () => {
  it("release 删除锁文件(善退即删)", async () => {
    const { files, bridge } = makeBridge();
    const lock = createStorageWriteLock(() => bridge, { now });
    await lock.ensure("proj-a");
    await lock.release("proj-a");
    expect(files.has("store/.storage-write-lock.json")).toBe(false);
  });

  it("桥缺席→fail-open(单测/无桥环境旧行为不变)", async () => {
    const lock = createStorageWriteLock(() => undefined, { now });
    const v = await lock.ensure("proj-a");
    expect(v.ok).toBe(true);
    expect(v.reason).toContain("no-bridge");
  });

  it("多项目分键:各持各锁互不误释放", async () => {
    const { files, bridge } = makeBridge();
    const lock = createStorageWriteLock(() => bridge, { now });
    await lock.ensure("proj-a");
    const idA = lockContent(files)?.id;
    await lock.release("proj-b"); // 未持有的项目释放=no-op
    expect(lockContent(files)?.id).toBe(idA); // proj-a 的锁还在
    await lock.release("proj-a");
  });
});

describe("心跳失败与丢锁判定(M1)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** 可关写的桥:writable=false 时写锁文件一律抛错(模拟桥或磁盘故障),读照常。 */
  function makeFlakyBridge() {
    const { files, bridge } = makeBridge();
    let writable = true;
    const flaky: StorageLockBridge = {
      readText: bridge.readText,
      writeBinary: async (payload: { projectId: string; relativePath: string; bytes: Uint8Array }) => {
        if (!writable) throw new Error("bridge down");
        return bridge.writeBinary(payload);
      },
      deleteFile: bridge.deleteFile,
    };
    return { files, bridge: flaky, setWritable: (value: boolean) => { writable = value; } };
  }

  /** 判定丢锁时留的痕(前缀 [storage-write-lock]);其余 console.warn 不算。 */
  function lossWarnings(warn: { mock: { calls: unknown[][] } }) {
    return warn.mock.calls.filter(([message]) => String(message).includes("[storage-write-lock]"));
  }

  it("心跳连续失败跨过陈旧阈值→判定丢锁并留痕一次;此后他人新鲜锁在位时拒写且不覆盖对方锁", async () => {
    vi.useFakeTimers();
    const { files, bridge, setWritable } = makeFlakyBridge();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const lock = createStorageWriteLock(() => bridge, { now, beatMs: 5000, staleMs: 15_000 });
    await lock.ensure("proj-a"); // t0:取锁成功
    setWritable(false);
    for (const step of [5_000, 5_000, 5_000]) {
      // t0+5、+10 失败但未到阈值,仍持锁;t0+15 失败且距最后一次成功刷新已达阈值
      clock += step;
      await vi.advanceTimersByTimeAsync(step);
    }
    // 锁文件停在 t0,此时已陈旧,被别的实例接管
    files.set("store/.storage-write-lock.json", JSON.stringify({ id: "other-instance", ts: now() }));

    const verdict = await lock.ensure("proj-a");

    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain("other-in");
    expect(lockContent(files)?.id).toBe("other-instance");
    expect(lossWarnings(warn)).toHaveLength(1);
  });

  it("补刷失败不更新「上次刷新时间」:下一个心跳窗仍会补刷", async () => {
    const { files, bridge, setWritable } = makeFlakyBridge();
    const lock = createStorageWriteLock(() => bridge, { now, beatMs: 5000, staleMs: 15_000 });
    await lock.ensure("proj-a"); // t0
    const ts0 = lockContent(files)?.ts;
    setWritable(false);
    clock += 6_000; // t0+6:超窗补刷失败;未到陈旧阈值,仍持锁
    expect((await lock.ensure("proj-a")).ok).toBe(true);
    expect(lockContent(files)?.ts).toBe(ts0);
    setWritable(true);
    clock += 1_000; // t0+7:距最后一次成功刷新已 7s,应再次补刷并成功
    expect((await lock.ensure("proj-a")).ok).toBe(true);
    expect(lockContent(files)?.ts).toBe(now());
    await lock.release("proj-a");
  });

  it("ensure 里跨过陈旧阈值且刷新仍失败→丢锁并改走取锁;桥仍坏则拒写,桥恢复后重新取锁", async () => {
    const { files, bridge, setWritable } = makeFlakyBridge();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const lock = createStorageWriteLock(() => bridge, { now, beatMs: 5000, staleMs: 15_000 });
    await lock.ensure("proj-a"); // t0
    const firstId = lockContent(files)?.id;
    setWritable(false);
    clock += 16_000; // 心跳没跑(定时器被节流),只在 ensure 里发现已超阈值

    const stale = await lock.ensure("proj-a");
    expect(stale.ok).toBe(false);
    expect(stale.reason).toContain("写入失败");
    expect(lossWarnings(warn)).toHaveLength(1);

    setWritable(true);
    clock += 1_000;
    expect((await lock.ensure("proj-a")).ok).toBe(true);
    expect(lockContent(files)?.id).not.toBe(firstId); // 重新取锁=新编号
    await lock.release("proj-a");
  });

  it("心跳迟到时发现锁已被他人接管→不覆盖对方锁文件,自停并留痕一次", async () => {
    vi.useFakeTimers();
    const { files, bridge } = makeBridge();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const lock = createStorageWriteLock(() => bridge, { now, beatMs: 5000, staleMs: 15_000 });
    await lock.ensure("proj-a"); // t0
    clock += 16_000; // 定时器被节流,心跳没跑;锁文件已陈旧
    const otherTs = now();
    files.set("store/.storage-write-lock.json", JSON.stringify({ id: "other-instance", ts: otherTs })); // 别的实例接管
    await vi.advanceTimersByTimeAsync(5_000); // 迟到的心跳醒来

    expect(lockContent(files)).toEqual({ id: "other-instance", ts: otherTs });
    expect(lossWarnings(warn)).toHaveLength(1);
  });

  it("锁被他人接管后 ensure 不再自认持锁:拒写且不覆盖对方锁文件", async () => {
    const { files, bridge } = makeBridge();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const lock = createStorageWriteLock(() => bridge, { now, beatMs: 5000, staleMs: 15_000 });
    await lock.ensure("proj-a"); // t0
    clock += 16_000;
    const otherTs = now();
    files.set("store/.storage-write-lock.json", JSON.stringify({ id: "other-instance", ts: otherTs }));

    const verdict = await lock.ensure("proj-a");

    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain("other-in");
    expect(lockContent(files)).toEqual({ id: "other-instance", ts: otherTs });
    expect(lossWarnings(warn)).toHaveLength(1);
  });

  it("守卫:心跳成功即续期、仍持锁,且不留痕", async () => {
    vi.useFakeTimers();
    const { files, bridge } = makeBridge();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const lock = createStorageWriteLock(() => bridge, { now, beatMs: 5000, staleMs: 15_000 });
    await lock.ensure("proj-a");
    const id = lockContent(files)?.id;
    const ts0 = lockContent(files)?.ts;
    clock += 5_000;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lockContent(files)).toEqual({ id, ts: now() });
    expect(lockContent(files)?.ts).toBeGreaterThan(ts0!);
    expect(lossWarnings(warn)).toHaveLength(0);
    expect((await lock.ensure("proj-a")).ok).toBe(true);
    await lock.release("proj-a");
  });

  it("守卫:心跳窗内的 ensure 走快路径,不读也不写锁文件", async () => {
    const { bridge } = makeBridge();
    const reads: string[] = [];
    const writes: string[] = [];
    const counting: StorageLockBridge = {
      readText: async (payload) => { reads.push(payload.relativePath); return bridge.readText(payload); },
      writeBinary: async (payload) => { writes.push(payload.relativePath); return bridge.writeBinary(payload); },
      deleteFile: bridge.deleteFile,
    };
    const lock = createStorageWriteLock(() => counting, { now, beatMs: 5000, staleMs: 15_000 });
    await lock.ensure("proj-a");
    reads.length = 0;
    writes.length = 0;
    clock += 1_000;
    expect((await lock.ensure("proj-a")).ok).toBe(true);
    expect({ reads: reads.length, writes: writes.length }).toEqual({ reads: 0, writes: 0 });
    await lock.release("proj-a");
  });

  it("守卫:刷新还在等读取时被释放→读取返回后不再写锁文件,也不留丢锁日志", async () => {
    vi.useFakeTimers();
    const { files, bridge } = makeBridge();
    let holdNextRead = false;
    let releaseRead!: () => void;
    let started!: () => void;
    const readingStarted = new Promise<void>((resolve) => { started = resolve; });
    const slow: StorageLockBridge = {
      readText: async (payload) => {
        if (holdNextRead) {
          started();
          await new Promise<void>((resolve) => { releaseRead = resolve; });
        }
        return bridge.readText(payload);
      },
      writeBinary: bridge.writeBinary,
      deleteFile: bridge.deleteFile,
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const lock = createStorageWriteLock(() => slow, { now, beatMs: 5000, staleMs: 15_000 });
    await lock.ensure("proj-a");
    holdNextRead = true;
    clock += 5_000;
    void vi.advanceTimersByTimeAsync(5_000); // 心跳触发,卡在读取上
    await readingStarted;

    await lock.release("proj-a"); // 释放:清定时器、移出持锁表、删锁文件
    releaseRead();
    await vi.advanceTimersByTimeAsync(0);

    expect(lockContent(files)).toBeNull();
    expect(lossWarnings(warn)).toHaveLength(0);
  });
});

/**
 * W1(退出前保存握手的前提,design.md §1.5、§1.7 第 3 条):Electron 没有 `will-prevent-unload` 监听时,
 * `beforeunload` 处理器返回非 `undefined` 会**静默取消关闭**——握手放行后窗口就留下了,渲染层一直冻着。
 * 这里钉住:处理器只尽力删锁文件,返回 `undefined`、不调 `preventDefault`、不写 `returnValue`。
 */
describe("beforeunload 不变量", () => {
  it("W1 the beforeunload handler returns undefined, never prevents the unload and never sets returnValue", async () => {
    const { files, bridge } = makeBridge();
    const handlers: Array<(event: unknown) => unknown> = [];
    const spy = vi.spyOn(window, "addEventListener").mockImplementation(((type: string, handler: (event: unknown) => unknown) => {
      if (type === "beforeunload") handlers.push(handler);
    }) as unknown as typeof window.addEventListener);
    const lock = createStorageWriteLock(() => bridge, { now });
    expect(await lock.ensure("proj-a")).toMatchObject({ ok: true });
    spy.mockRestore();
    expect(handlers).toHaveLength(1);
    expect(files.has("store/.storage-write-lock.json")).toBe(true);
    const event = { preventDefault: vi.fn(), returnValue: undefined as unknown };
    expect(handlers[0]!(event)).toBeUndefined();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(event.returnValue).toBeUndefined();
    // 仍尽力删了锁文件。
    expect(files.has("store/.storage-write-lock.json")).toBe(false);
    await lock.release("proj-a");
  });
});
