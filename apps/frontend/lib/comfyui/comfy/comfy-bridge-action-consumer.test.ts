// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { consumeComfyBridgeActions } from "./comfy-bridge-action-consumer";

type Action = { id: number; kind: string; originProjectId?: string; originEpisodeId?: string };
afterEach(() => { vi.restoreAllMocks(); window.localStorage.removeItem("mystudio-comfy-action-receipts-v1"); });
let sequence = 0;
function fixture(items: Action[]) {
  const state = { items: items.map((item) => ({ originEpisodeId: "chapter-a", ...item })), queueId: `test-queue-${++sequence}` };
  const client = {
    getBridgeActions: vi.fn(async (cursor: number) => ({ cursor, queueId: state.queueId, items: [...state.items] })),
    ackBridgeActions: vi.fn(async (_upTo: number, _queueId?: string, ids?: number[]): Promise<number | null> => {
      state.items = state.items.filter((item) => !ids?.includes(item.id));
      return ids?.length ?? 0;
    }),
  };
  const handler = vi.fn();
  const options = { client, projectId: "a", episodeId: "chapter-a", isActive: () => true, handlerFor: () => handler, onError: vi.fn() };
  return { state, client, handler, options };
}

describe("Comfy bridge action delivery", () => {
  it("retains foreign and unbound actions while exactly acknowledging active-project actions", async () => {
    const { options, client, handler, state } = fixture([
      { id: 1, kind: "generate-images", originProjectId: "b" },
      { id: 2, kind: "generate-images" },
      { id: 3, kind: "generate-images", originProjectId: "a" },
    ]);
    await consumeComfyBridgeActions(options);
    expect(handler).toHaveBeenCalledOnce();
    expect(client.ackBridgeActions).toHaveBeenCalledWith(3, state.queueId, [3]);
    expect(state.items.map((item) => item.id)).toEqual([1, 2]);
  });

  it("retries uncertain ack across a new caller without dispatching again", async () => {
    const { options, client, handler } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    client.ackBridgeActions.mockResolvedValueOnce(null);
    await consumeComfyBridgeActions(options);
    const replacementHandler = vi.fn();
    await consumeComfyBridgeActions({ ...options, handlerFor: () => replacementHandler });
    expect(handler).toHaveBeenCalledOnce();
    expect(replacementHandler).not.toHaveBeenCalled();
    expect(client.ackBridgeActions).toHaveBeenCalledTimes(2);
  });

  it("allows reused numeric IDs only after the queue epoch changes", async () => {
    const { options, client, handler, state } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    client.ackBridgeActions.mockResolvedValueOnce(null);
    await consumeComfyBridgeActions(options);
    state.queueId += "-restarted";
    await consumeComfyBridgeActions(options);
    expect(handler).toHaveBeenCalledTimes(2);
    expect(client.getBridgeActions.mock.calls).toEqual([[0], [0]]);
    expect(client.ackBridgeActions).toHaveBeenLastCalledWith(1, state.queueId, [1]);
  });

  it("does not dispatch or ack a legacy queue with no epoch", async () => {
    const { options, handler, client } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    client.getBridgeActions.mockResolvedValueOnce({ cursor: 0, queueId: "", items: [{ id: 1, kind: "generate-images", originProjectId: "a", originEpisodeId: "chapter-a" }] });
    await consumeComfyBridgeActions(options);
    expect(handler).not.toHaveBeenCalled();
    expect(client.ackBridgeActions).not.toHaveBeenCalled();
  });

  it("records invocation before a failing handler so its side effects cannot auto-repeat", async () => {
    const { options, handler, client } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    handler.mockRejectedValue(new Error("failed after dispatch"));
    client.ackBridgeActions.mockRejectedValueOnce(new Error("ack failed"));
    await consumeComfyBridgeActions(options);
    await consumeComfyBridgeActions(options);
    expect(handler).toHaveBeenCalledOnce();
    expect(options.onError).toHaveBeenCalledTimes(2);
  });

  it("does not run the next action after project lifetime ends while a handler is pending", async () => {
    const { options, handler, client } = fixture([
      { id: 1, kind: "generate-images", originProjectId: "a" },
      { id: 2, kind: "generate-videos", originProjectId: "a" },
    ]);
    let active = true;
    handler.mockImplementationOnce(async () => { active = false; });
    await consumeComfyBridgeActions({ ...options, isActive: () => active });
    expect(handler).toHaveBeenCalledOnce();
    expect(client.ackBridgeActions).toHaveBeenCalledWith(1, expect.any(String), [1]);
  });

  it.each(["null", "rejection"])("reports ack %s once without replay across different clients", async (failure) => {
    const { options, handler, client } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    if (failure === "null") client.ackBridgeActions.mockResolvedValue(null);
    else client.ackBridgeActions.mockRejectedValue(new Error("connection lost"));
    await consumeComfyBridgeActions(options);
    expect(options.onError).toHaveBeenCalledOnce();
    await consumeComfyBridgeActions({ ...options, client: { ...client } });
    expect(handler).toHaveBeenCalledOnce();
    expect(options.onError).toHaveBeenCalledOnce();
  });

  it("retains other chapters and legacy unbound chapters without blocking active chapter", async () => {
    const { options, handler, state } = fixture([
      { id: 1, kind: "generate-images", originProjectId: "a", originEpisodeId: "chapter-b" },
      { id: 2, kind: "generate-images", originProjectId: "a", originEpisodeId: undefined },
      { id: 3, kind: "generate-images", originProjectId: "a", originEpisodeId: "chapter-a" },
    ]);
    await consumeComfyBridgeActions(options);
    expect(handler).toHaveBeenCalledOnce();
    expect(state.items.map((item) => item.id)).toEqual([1, 2]);
  });

  it("survives renderer module reload after an uncertain ack", async () => {
    const { options, client, handler } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    client.ackBridgeActions.mockResolvedValueOnce(null);
    await consumeComfyBridgeActions(options);
    vi.resetModules();
    const reloaded = await import("./comfy-bridge-action-consumer");
    await reloaded.consumeComfyBridgeActions(options);
    expect(handler).toHaveBeenCalledOnce();
    expect(client.ackBridgeActions).toHaveBeenCalledTimes(2);
  });

  it.each([1, 2])("refuses dispatch and ack when durable receipt write %s fails", async (failingWrite) => {
    const { options, client, handler } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    // The test setup may supply a plain-object Storage implementation. Replace
    // the exact dependency instead of spying on a possibly unrelated prototype.
    const storage = window.localStorage;
    const setItem = vi.fn(storage.setItem.bind(storage));
    for (let call = 1; call < failingWrite; call++) setItem.mockImplementationOnce(storage.setItem.bind(storage));
    setItem.mockImplementationOnce(() => { throw new Error("QuotaExceededError"); });
    const descriptor = Object.getOwnPropertyDescriptor(window, "localStorage")!;
    Object.defineProperty(window, "localStorage", { configurable: true, value: {
      getItem: storage.getItem.bind(storage), setItem,
    } });
    try {
      await consumeComfyBridgeActions(options);
      expect(setItem).toHaveBeenCalledTimes(failingWrite);
      expect(handler).not.toHaveBeenCalled();
      expect(client.ackBridgeActions).not.toHaveBeenCalled();
      expect(options.onError).toHaveBeenCalledOnce();
    } finally {
      Object.defineProperty(window, "localStorage", descriptor);
    }
  });

  it.each(['{"queueId":"x","ids":["1"]}', '{"queueId":"x","ids":[0]}', "broken"])("fails closed for malformed durable receipt %s", async (raw) => {
    const { options, handler, client } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    window.localStorage.setItem("mystudio-comfy-action-receipts-v1", raw);
    await consumeComfyBridgeActions(options);
    expect(handler).not.toHaveBeenCalled();
    expect(client.ackBridgeActions).not.toHaveBeenCalled();
    expect(options.onError).toHaveBeenCalledOnce();
  });

  // ── 1207 R-F4:收据没变不写(收据保护不减;design §3.9) ────

  it("does not rewrite an unchanged durable receipt while idle", async () => {
    const { options } = fixture([]);
    // 先空跑一拍让收据落定,之后空闲窗内收据内容不再变化
    await consumeComfyBridgeActions(options);
    const storage = window.localStorage;
    const setItem = vi.fn<(key: string, value: string) => void>();
    const descriptor = Object.getOwnPropertyDescriptor(window, "localStorage")!;
    Object.defineProperty(window, "localStorage", { configurable: true, value: {
      getItem: storage.getItem.bind(storage), setItem,
    } });
    try {
      for (let tick = 0; tick < 119; tick++) await consumeComfyBridgeActions(options);
      expect(setItem).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, "localStorage", descriptor);
    }
  });

  it("rewrites the durable receipt once its content changes", async () => {
    const { options, state, handler } = fixture([]);
    await consumeComfyBridgeActions(options);
    state.items.push({ id: 1, kind: "generate-images", originProjectId: "a", originEpisodeId: "chapter-a" });
    const storage = window.localStorage;
    const setItem = vi.fn<(key: string, value: string) => void>();
    const descriptor = Object.getOwnPropertyDescriptor(window, "localStorage")!;
    Object.defineProperty(window, "localStorage", { configurable: true, value: {
      getItem: storage.getItem.bind(storage), setItem,
    } });
    try {
      await consumeComfyBridgeActions(options);
      expect(handler).toHaveBeenCalledOnce();
      // 派发前必写收据:末次写入的内容 = 落定后的收据多出这一个编号
      expect(setItem).toHaveBeenCalled();
      const [, raw] = setItem.mock.calls[setItem.mock.calls.length - 1];
      expect(JSON.parse(raw)).toEqual({ queueId: state.queueId, ids: [1] });
    } finally {
      Object.defineProperty(window, "localStorage", descriptor);
    }
  });

  // ── 1128 二期 R4-反馈:onResult 动作结果回传(design §9.2.4 第 2 条) ────

  it("emits onResult(item, true, \"\") after a dispatched handler succeeds", async () => {
    const { options } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    const onResult = vi.fn();
    await consumeComfyBridgeActions({ ...options, onResult });
    expect(onResult).toHaveBeenCalledOnce();
    expect(onResult).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, kind: "generate-images", originProjectId: "a", originEpisodeId: "chapter-a" }),
      true,
      "",
    );
  });

  it("emits onResult(item, false, message) when the dispatched handler throws", async () => {
    const { options, handler } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    handler.mockRejectedValue(new Error("failed after dispatch"));
    const onResult = vi.fn();
    await consumeComfyBridgeActions({ ...options, onResult });
    expect(onResult).toHaveBeenCalledOnce();
    expect(onResult).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, kind: "generate-images" }),
      false,
      "failed after dispatch",
    );
    // 既有失败通知路(onError toast)不因 onResult 在场而丢
    expect(options.onError).toHaveBeenCalledOnce();
  });

  it("does not emit onResult for deferred actions without a handler", async () => {
    const { options } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    const onResult = vi.fn();
    await consumeComfyBridgeActions({ ...options, handlerFor: () => undefined, onResult });
    expect(onResult).not.toHaveBeenCalled();
  });
});

// ── 1207 R-F2:处理函数抛错留诊断(comfyAction.failed;同 kind 同原因 60 秒一条;design §3.7)────

describe("comfyAction.failed 诊断留痕(1207 R-F2)", () => {
  afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog;
  });

  it("处理函数抛错留一条诊断:同 kind 同原因 60 秒内不重复;拨过 60 秒记第 2 条;换原因立即记第 3 条", async () => {
    vi.useFakeTimers();
    const write = vi.fn();
    (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog = { write };
    const { options, handler, state } = fixture([
      { id: 1, kind: "generate-images", originProjectId: "a" },
      { id: 2, kind: "generate-images", originProjectId: "a" },
    ]);
    handler.mockRejectedValue(new Error("保存被拒:目标目录只读"));
    const failed = () => write.mock.calls
      .map(([entry]) => entry as { level?: string; message?: string; context?: Record<string, unknown> })
      .filter((entry) => entry.message === "comfyAction.failed");
    await consumeComfyBridgeActions(options);
    // 两个动作、同一个错:只留 1 条,带动作种类与原因
    expect(failed()).toHaveLength(1);
    expect(failed()[0]).toMatchObject({
      level: "error",
      context: { itemId: 1, kind: "generate-images", originProjectId: "a", originEpisodeId: "chapter-a", message: "保存被拒:目标目录只读" },
    });
    // 时钟拨过 60 秒再抛同一个错:第 2 条
    vi.setSystemTime(Date.now() + 61_000);
    state.items.push({ id: 3, kind: "generate-images", originProjectId: "a", originEpisodeId: "chapter-a" });
    await consumeComfyBridgeActions(options);
    expect(failed()).toHaveLength(2);
    // 换一个原因:不等窗口,立即记第 3 条
    handler.mockRejectedValue(new Error("另一个原因"));
    state.items.push({ id: 4, kind: "generate-images", originProjectId: "a", originEpisodeId: "chapter-a" });
    await consumeComfyBridgeActions(options);
    expect(failed()).toHaveLength(3);
    expect(failed()[2]?.context).toMatchObject({ itemId: 4, message: "另一个原因" });
  });
});

// ── 1207 AC-2(design §3.2):派发前先消化回写——有动作要派发的拍,首个处理函数之前先把回写
// 收件箱消化一轮(钩=beforeDispatch);预看成片与工作台四类进免等名单(noFlushKinds),没列的 kind 一律等。
describe("派发前先消化回写(1207 AC-2)", () => {
  it("有动作要派发时先调钩、一拍只调一次、次序在处理函数之前", async () => {
    const { options, handler } = fixture([
      { id: 1, kind: "generate-images", originProjectId: "a" },
      { id: 2, kind: "generate-videos", originProjectId: "a" },
    ]);
    const calls: string[] = [];
    const beforeDispatch = vi.fn(async () => { calls.push("钩"); });
    let dispatched = 0;
    handler.mockImplementation(async () => { dispatched += 1; calls.push(`处理${dispatched}`); });
    await consumeComfyBridgeActions({ ...options, beforeDispatch });
    expect(calls).toEqual(["钩", "处理1", "处理2"]);
    expect(beforeDispatch).toHaveBeenCalledTimes(1);
  });

  it("钩抛错=本拍不派发不确认,下一拍重试", async () => {
    const { options, client, handler, state } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    const beforeDispatch = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error("回写收件箱读取失败"));
    await consumeComfyBridgeActions({ ...options, beforeDispatch });
    expect(handler).not.toHaveBeenCalled();
    expect(client.ackBridgeActions).not.toHaveBeenCalled();
    expect(options.onError).toHaveBeenCalledTimes(1);
    expect(options.onError).toHaveBeenCalledWith(expect.objectContaining({ message: "回写收件箱读取失败" }));
    expect(state.items.map((item) => item.id)).toEqual([1]); // 动作留在队列里
    await consumeComfyBridgeActions({ ...options, beforeDispatch });
    expect(handler).toHaveBeenCalledOnce();
    expect(client.ackBridgeActions).toHaveBeenCalledWith(1, state.queueId, [1]);
    expect(options.onError).toHaveBeenCalledTimes(1);
  });

  it("等钩期间失活=不派发", async () => {
    const { options, client, handler, state } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    let active = true;
    const beforeDispatch = vi.fn(async () => { active = false; });
    await consumeComfyBridgeActions({ ...options, isActive: () => active, beforeDispatch });
    expect(handler).not.toHaveBeenCalled();
    expect(client.ackBridgeActions).not.toHaveBeenCalled();
    expect(state.items.map((item) => item.id)).toEqual([1]); // 动作留在队列里,切回来补发
    expect(beforeDispatch).toHaveBeenCalledOnce();
  });

  it("免等的 kind 不等", async () => {
    const { options, handler } = fixture([
      { id: 1, kind: "final-video-open", originProjectId: "a" },
      { id: 2, kind: "generate-images", originProjectId: "a" },
    ]);
    const calls: string[] = [];
    const beforeDispatch = vi.fn(async () => { calls.push("钩"); });
    let dispatched = 0;
    handler.mockImplementation(async () => { dispatched += 1; calls.push(`处理${dispatched}`); });
    await consumeComfyBridgeActions({ ...options, beforeDispatch, noFlushKinds: new Set(["final-video-open"]) });
    // 处理函数先于钩被调(第一条免等);钩在第二条之前才调
    expect(calls).toEqual(["处理1", "钩", "处理2"]);
    expect(beforeDispatch).toHaveBeenCalledTimes(1);
  });

  // 没有可派发动作的拍不调钩:队列空着的拍(绝大多数)不多发一个请求。三例今天就是绿的——
  // 钉的是「每拍都调」不回退(突变:把钩挪到循环外即红)。
  it("没有可派发动作的拍不调钩:空队列", async () => {
    const { options } = fixture([]);
    const beforeDispatch = vi.fn();
    await consumeComfyBridgeActions({ ...options, beforeDispatch });
    expect(beforeDispatch).not.toHaveBeenCalled();
  });

  it("没有可派发动作的拍不调钩:全是已派发的", async () => {
    const { options, client, state, handler } = fixture([{ id: 1, kind: "generate-images", originProjectId: "a" }]);
    client.ackBridgeActions.mockResolvedValue(null); // 确认不送达:列表照旧回这条,收据留着
    await consumeComfyBridgeActions(options);
    expect(state.items).toHaveLength(1);
    const beforeDispatch = vi.fn();
    await consumeComfyBridgeActions({ ...options, beforeDispatch });
    expect(beforeDispatch).not.toHaveBeenCalled();
    expect(handler).toHaveBeenCalledOnce();
  });

  it("没有可派发动作的拍不调钩:都是别项目的", async () => {
    const { options, handler } = fixture([{ id: 1, kind: "generate-images", originProjectId: "b" }]);
    const beforeDispatch = vi.fn();
    await consumeComfyBridgeActions({ ...options, beforeDispatch });
    expect(beforeDispatch).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });
});
