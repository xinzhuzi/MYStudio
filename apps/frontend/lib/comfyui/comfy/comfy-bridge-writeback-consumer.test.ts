// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  consumeComfyBridgeWritebacks,
  parseShotTarget,
  resetComfyBridgeCursorForTests,
  waitForComfyBridgeWritebacksIdle,
  type ComfyBridgeWritebackConsumerClient,
  type ConsumeComfyBridgeWritebacksDeps,
} from "@/lib/comfyui/comfy/comfy-bridge-writeback-consumer";
import type { StoryboardItem } from "@/types/studio";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function storyboard(id: string, index: number, episodeId = "ep-1"): StoryboardItem {
  return {
    id,
    episodeId,
    index,
    duration: 2,
    videoDesc: "",
    trackKey: "track-1",
    trackId: "track-1",
    prompt: "test",
    // 其余字段消费器不读,测试桩省略由 as 收口
  } as StoryboardItem;
}

const STORYBOARDS = [storyboard("sb-a", 1), storyboard("sb-b", 2), storyboard("sb-c", 2, "ep-2")];

describe("parseShotTarget", () => {
  it("精确 id 命中(大小写不敏感)", () => {
    expect(parseShotTarget("SB-A", STORYBOARDS)).toBe("sb-a");
  });

  it("S{index} 在全局唯一时命中", () => {
    expect(parseShotTarget("S01", STORYBOARDS)).toBe("sb-a");
    expect(parseShotTarget("1", STORYBOARDS)).toBe("sb-a");
  });

  it("index 跨章歧义或未知目标=不解析", () => {
    expect(parseShotTarget("S02", STORYBOARDS)).toBeNull(); // ep-1/ep-2 各有 index 2
    expect(parseShotTarget("S99", STORYBOARDS)).toBeNull();
    expect(parseShotTarget("", STORYBOARDS)).toBeNull();
    expect(parseShotTarget(undefined, STORYBOARDS)).toBeNull();
  });
});

type InboxItem = { id: number; imageB64?: string; videoB64?: string; shotTarget?: string; meta?: Record<string, unknown>; ts?: number };

function makeClient(items: InboxItem[]) {
  const ownedItems = items.map((item) => ({ ...item, meta: { originProjectId: "project-1", ...item.meta } }));
  // cursor=最近一轮头一页的游标(每一轮都从头读);一轮里后面几页的游标与每次带的项目,记在 cursors/projects 里。
  const calls = {
    cursor: -1, cursors: [] as number[], projects: [] as Array<string | null | undefined>, acks: [] as number[], exactAcks: [] as number[][],
  };
  const acknowledged = new Set<number>();
  const client: ComfyBridgeWritebackConsumerClient = {
    async getBridgeWritebacks(cursor, projectId) {
      calls.cursors.push(cursor);
      calls.projects.push(projectId);
      if (cursor === 0) calls.cursor = 0;
      const visible = ownedItems.filter((item) => item.id > cursor && !acknowledged.has(item.id));
      return { cursor: items.length ? Math.max(...items.map((item) => item.id)) : cursor, items: visible };
    },
    async ackBridgeWritebacks(upTo, ids) {
      calls.acks.push(upTo);
      calls.exactAcks.push(ids ?? []);
      for (const id of ids ?? []) acknowledged.add(id);
      return upTo;
    },
  };
  return { client, calls };
}

/** 可拨的时钟:落账失败后的退避窗按它计(实现首个窗 5 秒,翻倍,封顶 60 秒)。 */
function makeClock(start = 1_000_000) {
  let now = start;
  return { now: () => now, advance: (ms: number) => { now += ms; } };
}

function makeDeps(overrides: Partial<ConsumeComfyBridgeWritebacksDeps> = {}): {
  deps: ConsumeComfyBridgeWritebacksDeps;
  applied: Array<{ storyboardId: string; url: string; itemId: number }>;
  appliedVideos: Array<{ storyboardId: string; url: string; itemId: number; policy: string }>;
  persisted: Array<{ b64: string; title: string; source: string; prompt: string }>;
  notified: Array<{ kind: string; detail: string }>;
} {
  const applied: Array<{ storyboardId: string; url: string; itemId: number }> = [];
  const appliedVideos: Array<{ storyboardId: string; url: string; itemId: number; policy: string; h3DurationUs?: number }> = [];
  const persisted: Array<{ b64: string; title: string; source: string; prompt: string }> = [];
  const notified: Array<{ kind: string; detail: string }> = [];
  const deps: ConsumeComfyBridgeWritebacksDeps = {
    client: { getBridgeWritebacks: async () => null, ackBridgeWritebacks: async () => 0 },
    storyboards: () => STORYBOARDS,
    applyToStoryboard: (storyboardId, url, item) => applied.push({ storyboardId, url, itemId: item.id }),
    applyVideoToStoryboard: (storyboardId, url, item, policy, h3DurationUs) => appliedVideos.push({ storyboardId, url, itemId: item.id, policy, h3DurationUs }),
    probeVideoDuration: async () => null,
    projectId: () => "project-1",
    writeProjectBinary: async () => ({ success: true, url: "project-file://project-1/remotion/video.mp4" }),
    persist: async (b64, title, options) => {
      persisted.push({ b64, title, ...options });
      return { url: `project-file://project-1/media/ai-image/x-${persisted.length}.png` };
    },
    notify: (kind, detail) => notified.push({ kind, detail }),
    ...overrides,
  };
  return { deps, applied, appliedVideos, persisted, notified };
}

beforeEach(() => {
  resetComfyBridgeCursorForTests();
  vi.clearAllMocks();
  useStudioStore.setState({ mediaTasks: [], videoCandidates: [] });
});

describe("consumeComfyBridgeWritebacks", () => {
  it("旧条目和其他项目不会阻塞当前项目,只精确确认已落账 ID", async () => {
    let active = "project-1";
    const { client, calls } = makeClient([
      { id: 1, imageB64: "aGk=", meta: { originProjectId: undefined } },
      { id: 2, imageB64: "aGk=", meta: { originProjectId: "project-2" } },
      { id: 3, imageB64: "aGk=", meta: { originProjectId: "project-1" } },
    ]);
    const persist = vi.fn(async () => ({ url: `project-file://${active}/media/image.png` }));
    const { deps, notified } = makeDeps({ client, projectId: () => active, persist });
    await consumeComfyBridgeWritebacks(deps);
    expect(persist).toHaveBeenCalledTimes(1);
    expect(calls.exactAcks).toEqual([[3]]);
    const errors = notified.filter((entry) => entry.kind === "error").length;
    await consumeComfyBridgeWritebacks(deps);
    expect(notified.filter((entry) => entry.kind === "error")).toHaveLength(errors);
    active = "project-2";
    await consumeComfyBridgeWritebacks(deps);
    expect(calls.cursor).toBe(0);
    expect(calls.exactAcks).toEqual([[3], [2]]);
    expect(persist).toHaveBeenCalledTimes(2);
    expect((await client.getBridgeWritebacks(0))?.items.map((item) => item.id)).toEqual([1]);
  });

  it("分镜目标:落盘→回写分镜→ack,台账口径=source comfy-bridge", async () => {
    const { client, calls } = makeClient([{ id: 1, imageB64: "aGk=", shotTarget: "S01" }]);
    const { deps, applied, persisted, notified } = makeDeps({ client });

    const result = await consumeComfyBridgeWritebacks(deps);

    expect(result).toEqual({ processed: 1, landed: 1 });
    expect(persisted[0]).toMatchObject({ b64: "aGk=", source: "comfy-bridge", prompt: "" });
    expect(applied[0]).toMatchObject({ storyboardId: "sb-a", itemId: 1 });
    expect(notified[0]?.kind).toBe("storyboard");
    expect(calls.acks).toEqual([1]);
  });

  it("无目标:只落项目媒体,不碰分镜", async () => {
    const { client } = makeClient([{ id: 2, imageB64: "aGk=" }]);
    const { deps, applied, notified } = makeDeps({ client });

    const result = await consumeComfyBridgeWritebacks(deps);

    expect(result.landed).toBe(0);
    expect(applied).toHaveLength(0);
    expect(notified[0]?.kind).toBe("media");
  });

  it("精确确认后从零拉取:同批二次消费不再处理", async () => {
    const { client, calls } = makeClient([{ id: 5, imageB64: "aGk=", shotTarget: "S01" }]);
    const { deps, applied } = makeDeps({ client });

    await consumeComfyBridgeWritebacks(deps);
    await consumeComfyBridgeWritebacks(deps);

    expect(applied).toHaveLength(1);
    expect(calls.cursor).toBe(0); // 保留较早的其他项目项仍可被后续项目消费。
  });

  it("落盘失败:报错即停,不 ack(下轮重试)", async () => {
    const { client, calls } = makeClient([
      { id: 3, imageB64: "aGk=" },
      { id: 4, imageB64: "aGk=" },
    ]);
    const { deps, notified } = makeDeps({
      client,
      persist: async () => {
        throw new Error("磁盘满");
      },
    });

    const result = await consumeComfyBridgeWritebacks(deps);

    expect(result.processed).toBe(2);
    expect(result.landed).toBe(0);
    expect(notified[0]).toMatchObject({ kind: "error", detail: "磁盘满" });
    expect(calls.acks).toHaveLength(0);
  });

  it("持久化返回空地址:保留当前项和后续项,下轮从原游标重试", async () => {
    const { client, calls } = makeClient([
      { id: 3, imageB64: "aGk=" },
      { id: 4, imageB64: "aGk=" },
    ]);
    const persist = vi.fn().mockResolvedValue({ url: null });
    const clock = makeClock();
    const { deps } = makeDeps({ client, persist, now: clock.now });

    await consumeComfyBridgeWritebacks(deps);
    expect(calls.acks).toEqual([]);
    expect(persist).toHaveBeenCalledTimes(1);
    // 1203 落账失败后退避:下一拍落在退避窗(首窗 5 秒)内不取件,拨过窗才从原游标重试
    clock.advance(5_000);
    persist.mockResolvedValue({ url: "project-file://project-1/media/ai-image/retry.png" });
    await consumeComfyBridgeWritebacks(deps);
    expect(calls.cursor).toBe(0);
    expect(calls.acks).toEqual([4]);
  });

  it("1203 落账失败后退避:退避窗内下一拍不取件,拨过窗才取;窗内已落账项的 ack 重试照跑", async () => {
    const { client, calls } = makeClient([
      { id: 1, imageB64: "aGk=" },
      { id: 2, imageB64: "aGk=" },
    ]);
    const clock = makeClock();
    const get = vi.spyOn(client, "getBridgeWritebacks");
    const confirm = client.ackBridgeWritebacks;
    // 第一轮:项 1 落账成功、项 2 落账失败(进退避);项 1 的 ack 第一次失败、第二次才成
    const ack = vi.fn<typeof client.ackBridgeWritebacks>()
      .mockResolvedValueOnce(null)
      .mockImplementation(confirm);
    client.ackBridgeWritebacks = ack;
    let persistCalls = 0;
    const { deps } = makeDeps({
      client,
      now: clock.now,
      persist: async () => {
        persistCalls += 1;
        if (persistCalls === 1) return { url: "project-file://project-1/media/ai-image/one.png" };
        throw new Error("磁盘满");
      },
    });
    await consumeComfyBridgeWritebacks(deps);
    expect(get).toHaveBeenCalledTimes(1);
    expect(ack).toHaveBeenCalledTimes(1);
    await consumeComfyBridgeWritebacks(deps); // 退避窗内:ack 重试跑(第 2 次,成),但不取件
    expect(ack).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledTimes(1);
    clock.advance(4_999);
    await consumeComfyBridgeWritebacks(deps); // 还差 1ms:仍不取
    expect(get).toHaveBeenCalledTimes(1);
    clock.advance(1);
    await consumeComfyBridgeWritebacks(deps); // 拨过首窗(5 秒):取
    expect(get).toHaveBeenCalledTimes(2);
    expect(calls.exactAcks).toEqual([[1]]); // 只确认过项 1;失败项 2 始终没被 ack
  });

  it("1203 退避序列 5/10/20/40/60/60 秒(封顶 60)", async () => {
    const { client } = makeClient([{ id: 3, imageB64: "aGk=" }]);
    const clock = makeClock();
    const get = vi.spyOn(client, "getBridgeWritebacks");
    const { deps } = makeDeps({ client, now: clock.now, persist: async () => { throw new Error("磁盘满"); } });
    await consumeComfyBridgeWritebacks(deps);
    expect(get).toHaveBeenCalledTimes(1);
    for (const [attempt, waitMs] of [5_000, 10_000, 20_000, 40_000, 60_000, 60_000].entries()) {
      clock.advance(waitMs - 1);
      await consumeComfyBridgeWritebacks(deps);
      expect(get, `第 ${attempt + 2} 次尝试:窗还差 1ms`).toHaveBeenCalledTimes(attempt + 1);
      clock.advance(1);
      await consumeComfyBridgeWritebacks(deps);
      expect(get, `第 ${attempt + 2} 次尝试:拨过 ${waitMs}ms 窗`).toHaveBeenCalledTimes(attempt + 2);
    }
  });

  it("1203 一轮成功后退避清零:下一拍立即照常取件", async () => {
    const { client } = makeClient([
      { id: 3, imageB64: "aGk=", shotTarget: "S01" },
      { id: 4, imageB64: "aGk=", shotTarget: "S01" },
    ]);
    const clock = makeClock();
    const get = vi.spyOn(client, "getBridgeWritebacks");
    let fail = true;
    const { deps } = makeDeps({
      client,
      now: clock.now,
      persist: async () => {
        if (fail) throw new Error("磁盘满");
        return { url: "project-file://project-1/media/ai-image/ok.png" };
      },
    });
    await consumeComfyBridgeWritebacks(deps);
    fail = false;
    clock.advance(5_000);
    expect(await consumeComfyBridgeWritebacks(deps)).toMatchObject({ landed: 2 });
    expect(get).toHaveBeenCalledTimes(2);
    await consumeComfyBridgeWritebacks(deps); // 成功过一轮:没有退避窗,立即取件
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("1203 因活动项目切走而失败:不进退避,切回原项目下一拍即处理", async () => {
    let active = "project-1";
    const { client, calls } = makeClient([{ id: 1, imageB64: "aGk=" }]);
    const clock = makeClock();
    const get = vi.spyOn(client, "getBridgeWritebacks");
    let switched = false;
    const persist = vi.fn(async () => {
      if (!switched) {
        switched = true;
        active = "project-2"; // 落盘期间项目被切走 → 落盘后对账失败
      }
      return { url: "project-file://project-1/media/ai-image/x.png" };
    });
    const { deps, notified } = makeDeps({ client, persist, now: clock.now, projectId: () => active });
    await consumeComfyBridgeWritebacks(deps);
    expect(notified.filter((entry) => entry.kind === "error")).toHaveLength(1);
    active = "project-1";
    await consumeComfyBridgeWritebacks(deps); // 没拨表:切回来就该立即处理
    expect(get).toHaveBeenCalledTimes(2);
    expect(persist).toHaveBeenCalledTimes(2);
    expect(calls.acks).toEqual([1]);
  });

  it("1203 退避按项目隔离:别的项目的轮询不受牵连", async () => {
    let active = "project-1";
    const { client, calls } = makeClient([
      { id: 1, imageB64: "aGk=", meta: { originProjectId: "project-1" } },
      { id: 2, imageB64: "aGk=", meta: { originProjectId: "project-2" } },
    ]);
    const clock = makeClock();
    const get = vi.spyOn(client, "getBridgeWritebacks");
    const { deps } = makeDeps({
      client,
      now: clock.now,
      projectId: () => active,
      persist: async (_b64, _title, options) => {
        if (options.projectId === "project-1") throw new Error("磁盘满");
        return { url: "project-file://project-2/media/ai-image/two.png" };
      },
    });
    await consumeComfyBridgeWritebacks(deps); // project-1 的项 1 失败 → 退避只记 project-1
    expect(get).toHaveBeenCalledTimes(1);
    active = "project-2";
    await consumeComfyBridgeWritebacks(deps); // project-2 的轮询照常取件并落账项 2
    expect(get).toHaveBeenCalledTimes(2);
    expect(calls.acks).toEqual([2]);
    active = "project-1";
    await consumeComfyBridgeWritebacks(deps); // 回到 project-1:仍在它自己的退避窗内
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("1203 退避计数不跨项目继承:A 连续失败到封顶后切到 B,B 首次失败必提示、首窗仍从 5 秒起", async () => {
    let active = "project-1";
    const { client } = makeClient([
      { id: 1, imageB64: "aGk=" },
      { id: 2, imageB64: "aGk=", meta: { originProjectId: "project-2" } },
    ]);
    const clock = makeClock();
    const get = vi.spyOn(client, "getBridgeWritebacks");
    const { deps, notified } = makeDeps({
      client,
      now: clock.now,
      projectId: () => active,
      persist: async () => { throw new Error("磁盘满"); }, // 两个项目同一条失败文案
    });
    for (const waitMs of [0, 5_000, 10_000, 20_000, 40_000]) {
      clock.advance(waitMs);
      await consumeComfyBridgeWritebacks(deps);
    }
    expect(get).toHaveBeenCalledTimes(5); // project-1 已连续失败 5 次,退避到封顶 60 秒
    active = "project-2";
    // 只数落账失败的提示:别的项目的项(project-1 的项 1)另有一条「保留待原项目」提示,不在此列
    const diskFull = () => notified.filter((entry) => entry.kind === "error" && entry.detail === "磁盘满");
    const diskFullBefore = diskFull().length;
    await consumeComfyBridgeWritebacks(deps); // project-2 首次失败
    expect(get).toHaveBeenCalledTimes(6);
    // 首次必提示:同文案也不能被 project-1 留下的去重状态吞掉
    expect(diskFull(), "project-2 首次失败的提示").toHaveLength(diskFullBefore + 1);
    clock.advance(4_999);
    await consumeComfyBridgeWritebacks(deps);
    expect(get, "project-2 的首窗是 5 秒,不继承 project-1 的 60 秒").toHaveBeenCalledTimes(6);
    clock.advance(1);
    await consumeComfyBridgeWritebacks(deps);
    expect(get).toHaveBeenCalledTimes(7);
  });

  it("1203 提示去重:同一条失败首次必提示,之后每第 5 次连续失败再提示;失败内容变了再提示", async () => {
    const { client } = makeClient([{ id: 3, imageB64: "aGk=" }]);
    const clock = makeClock();
    let message = "磁盘满";
    const { deps, notified } = makeDeps({
      client,
      now: clock.now,
      persist: async () => { throw new Error(message); },
    });
    const errors = () => notified.filter((entry) => entry.kind === "error");
    const waits = [5_000, 10_000, 20_000, 40_000, 60_000];
    await consumeComfyBridgeWritebacks(deps); // 第 1 次:提示
    expect(errors()).toHaveLength(1);
    for (let attempt = 2; attempt <= 10; attempt += 1) {
      clock.advance(waits[Math.min(attempt, 6) - 2]);
      await consumeComfyBridgeWritebacks(deps);
      // 累计提示数 = 第 1 次 + 第 5 次 + 第 10 次(每第 5 次连续失败再提示一次)
      expect(errors(), `第 ${attempt} 次失败后`).toHaveLength(1 + (attempt >= 5 ? 1 : 0) + (attempt >= 10 ? 1 : 0));
    }
    message = "权限不足";
    clock.advance(60_000);
    await consumeComfyBridgeWritebacks(deps); // 第 11 次:内容变了 → 提示
    expect(errors()).toHaveLength(4);
    expect(errors()[3]).toMatchObject({ detail: "权限不足" });
  });

  it("重叠消费只持久化和回写一次", async () => {
    const { client, calls } = makeClient([{ id: 1, imageB64: "aGk=", shotTarget: "S01" }]);
    const entered = deferred<void>();
    const saved = deferred<{ url: string }>();
    const persist = vi.fn(() => { entered.resolve(); return saved.promise; });
    const { deps, applied } = makeDeps({ client, persist });
    const first = consumeComfyBridgeWritebacks(deps);
    await entered.promise;
    const second = consumeComfyBridgeWritebacks(deps);
    saved.resolve({ url: "project-file://project-1/media/ai-image/one.png" });
    await Promise.all([first, second]);
    expect(persist).toHaveBeenCalledTimes(1);
    expect(applied).toHaveLength(1);
    expect(calls.acks).toEqual([1]);
  });

  it.each(["null", "reject"])("ack %s 失败:下一轮重试确认,不重复持久化", async (failure) => {
    const { client } = makeClient([{ id: 1, imageB64: "aGk=", shotTarget: "S01" }]);
    const confirm = client.ackBridgeWritebacks;
    const ack = vi.fn<typeof client.ackBridgeWritebacks>()
      .mockImplementationOnce(async (...args) => {
        await confirm(...args); // 服务端已删除,首次应答丢失。
        return failure === "null" ? Promise.resolve(null) : Promise.reject(new Error("offline"));
      })
      .mockResolvedValue(0); // 已删除但回包丢失时,重试 0 也是成功。
    client.ackBridgeWritebacks = ack;
    const { deps, persisted, applied } = makeDeps({ client });
    await consumeComfyBridgeWritebacks(deps);
    await consumeComfyBridgeWritebacks(deps);
    expect(ack.mock.calls).toEqual([[1, [1]], [1, [1]]]);
    expect(persisted).toHaveLength(1);
    expect(applied).toHaveLength(1);
  });

  it("ack 等待期间仍持有消费锁", async () => {
    const { client } = makeClient([{ id: 1, imageB64: "aGk=" }]);
    const entered = deferred<void>();
    const ack = deferred<number>();
    client.ackBridgeWritebacks = () => { entered.resolve(); return ack.promise; };
    const get = vi.spyOn(client, "getBridgeWritebacks");
    const { deps } = makeDeps({ client });
    let completed = false;
    const first = consumeComfyBridgeWritebacks(deps).then(() => { completed = true; });
    await entered.promise;
    const second = consumeComfyBridgeWritebacks(deps);
    const completedBeforeAck = completed;
    ack.resolve(1);
    await Promise.all([first, second]);
    expect(completedBeforeAck).toBe(false);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("精确 ack 请求失败时重试相同 ID,保留较早的其他项目项且不重复落账", async () => {
    const { client, calls } = makeClient([
      { id: 1, imageB64: "aGk=", meta: { originProjectId: "project-2" } },
      { id: 2, imageB64: "aGk=", shotTarget: "S01" },
    ]);
    const confirm = client.ackBridgeWritebacks;
    client.ackBridgeWritebacks = vi.fn()
      .mockResolvedValueOnce(null)
      .mockImplementation(confirm);
    const { deps, persisted, applied } = makeDeps({ client });
    await consumeComfyBridgeWritebacks(deps);
    await consumeComfyBridgeWritebacks(deps);
    expect(client.ackBridgeWritebacks).toHaveBeenNthCalledWith(1, 2, [2]);
    expect(client.ackBridgeWritebacks).toHaveBeenNthCalledWith(2, 2, [2]);
    expect(calls.exactAcks).toEqual([[2]]);
    expect(persisted).toHaveLength(1);
    expect(applied).toHaveLength(1);
    expect((await client.getBridgeWritebacks(0))?.items.map((item) => item.id)).toEqual([1]);
  });

  it("拉取期间切换项目:当前批绑定原项目,新项目轮询不可接收", async () => {
    let active = "project-1";
    const items = [{ id: 1, imageB64: "aGk=", shotTarget: "S01" }];
    const { client, calls } = makeClient(items);
    const get = client.getBridgeWritebacks;
    client.getBridgeWritebacks = async (cursor) => {
      const reply = await get(cursor);
      active = "project-2";
      return reply;
    };
    const { deps, persisted, applied } = makeDeps({ client, projectId: () => active });
    await consumeComfyBridgeWritebacks(deps);
    client.getBridgeWritebacks = get;
    await consumeComfyBridgeWritebacks(deps);
    expect(persisted).toHaveLength(0);
    expect(applied).toHaveLength(0);
    expect(calls.acks).toEqual([]);
    active = "project-1";
    await consumeComfyBridgeWritebacks(deps);
    expect(persisted).toHaveLength(1);
    expect(calls.acks).toEqual([1]);
  });

  it("图片写盘期间切换项目:不写新项目同 id 分镜且不 ack", async () => {
    let active = "project-1";
    const { client, calls } = makeClient([{ id: 1, imageB64: "aGk=", shotTarget: "S01" }]);
    const { deps, applied } = makeDeps({
      client,
      projectId: () => active,
      persist: async () => {
        active = "project-2";
        return { url: "project-file://project-1/media/ai-image/one.png" };
      },
    });
    await consumeComfyBridgeWritebacks(deps);
    expect(applied).toHaveLength(0);
    expect(calls.acks).toEqual([]);
  });

  it("拉取期间 A→B→A:旧世代不回写,下一轮原项目可重试", async () => {
    useProjectStore.setState({ activeProjectId: "project-1" });
    const { client, calls } = makeClient([{ id: 1, imageB64: "aGk=" }]);
    const get = client.getBridgeWritebacks;
    client.getBridgeWritebacks = async (cursor) => {
      const reply = await get(cursor);
      useProjectStore.setState({ activeProjectId: "project-2" });
      useProjectStore.setState({ activeProjectId: "project-1" });
      return reply;
    };
    const { deps, persisted } = makeDeps({ client, projectId: undefined });
    await consumeComfyBridgeWritebacks(deps);
    expect(persisted).toHaveLength(0);
    expect(calls.acks).toEqual([]);
    client.getBridgeWritebacks = get;
    await consumeComfyBridgeWritebacks(deps);
    expect(persisted).toHaveLength(1);
  });

  it.each(["write", "probe"])("视频 %s 等待期间切换项目:不回写新项目且不 ack", async (stage) => {
    let active = "project-1";
    const { client, calls } = makeClient([{
      id: 1, videoB64: "aGk=", shotTarget: "S01",
      meta: { subfolder: "video/漫影/ep-1/sb-a", policy: "ambient" },
    }]);
    const { deps, appliedVideos } = makeDeps({
      client,
      projectId: () => active,
      writeProjectBinary: async () => {
        if (stage === "write") active = "project-2";
        return { success: true, url: "project-file://project-1/remotion/video.mp4" };
      },
      probeVideoDuration: async () => {
        if (stage === "probe") active = "project-2";
        return 1_000_000;
      },
    });
    await consumeComfyBridgeWritebacks(deps);
    expect(appliedVideos).toHaveLength(0);
    expect(calls.acks).toEqual([]);
  });

  it.each(["old-project-shot", "S02"])("明确目标无法解析:不降级到当前项目媒体库 (%s)", async (shotTarget) => {
    const { client, calls } = makeClient([{ id: 1, imageB64: "aGk=", shotTarget }]);
    const { deps, persisted, applied } = makeDeps({ client });
    await consumeComfyBridgeWritebacks(deps);
    expect(persisted).toHaveLength(0);
    expect(applied).toHaveLength(0);
    expect(calls.acks).toEqual([]);
  });

  it.each(["data:image/png;base64,aGk=", "blob:preview", "project-file://project-2/media/image.png"])(
    "图片地址不是本项目持久文件:不回写不 ack (%s)", async (url) => {
      const { client, calls } = makeClient([{ id: 1, imageB64: "aGk=", shotTarget: "S01" }]);
      const { deps, applied } = makeDeps({ client, persist: async () => ({ url }) });
      await consumeComfyBridgeWritebacks(deps);
      expect(applied).toHaveLength(0);
      expect(calls.acks).toEqual([]);
    },
  );

  it("没有图片/视频载荷:保留收件项而不是静默确认", async () => {
    const { client, calls } = makeClient([{ id: 1 }]);
    const { deps } = makeDeps({ client });
    await consumeComfyBridgeWritebacks(deps);
    expect(calls.acks).toEqual([]);
  });

  it.each([undefined, "", " ", 17, "project-2"])(
    "首次消费缺少或不匹配来源项目:不持久化且不 ack (%s)", async (originProjectId) => {
      const { client, calls } = makeClient([{ id: 1, imageB64: "aGk=", meta: { originProjectId } }]);
      const { deps, persisted, notified } = makeDeps({ client });
      await consumeComfyBridgeWritebacks(deps);
      expect(persisted).toHaveLength(0);
      expect(calls.acks).toEqual([]);
      expect(notified[0]?.kind).toBe("error");
    },
  );

  it("renderer 重载后按持久来源拒绝其他项目,切回原项目再处理", async () => {
    let active = "project-2";
    const { client, calls } = makeClient([{ id: 1, imageB64: "aGk=" }]);
    const { deps, persisted } = makeDeps({ client, projectId: () => active });
    resetComfyBridgeCursorForTests();
    await consumeComfyBridgeWritebacks(deps);
    expect(persisted).toHaveLength(0);
    expect(calls.acks).toEqual([]);
    active = "project-1";
    await consumeComfyBridgeWritebacks(deps);
    expect(persisted).toHaveLength(1);
    expect(calls.acks).toEqual([1]);
  });

  it("部分成功后失败:只精确确认已成功项,失败项仍重试", async () => {
    const { client, calls } = makeClient([
      { id: 1, imageB64: "aGk=" },
      { id: 2, imageB64: "aGk=" },
      { id: 3, imageB64: "aGk=" },
    ]);
    const persist = vi.fn()
      .mockResolvedValueOnce({ url: "project-file://project-1/media/one.png" })
      .mockResolvedValueOnce({ url: null })
      .mockResolvedValue({ url: "project-file://project-1/media/retry.png" });
    const clock = makeClock();
    const { deps } = makeDeps({ client, persist, now: clock.now });
    await consumeComfyBridgeWritebacks(deps);
    expect(persist).toHaveBeenCalledTimes(2);
    expect(calls.acks).toEqual([1]);
    // 1203 落账失败后退避:拨过首窗(5 秒)失败项才重试
    clock.advance(5_000);
    await consumeComfyBridgeWritebacks(deps);
    expect(calls.cursor).toBe(0);
    expect(calls.acks).toEqual([1, 3]);
    expect(calls.exactAcks).toEqual([[1], [2, 3]]);
  });

  it("无活动项目时不消费收件箱", async () => {
    const { client, calls } = makeClient([{ id: 1, imageB64: "aGk=" }]);
    const { deps, persisted } = makeDeps({ client, projectId: () => null });
    expect(await consumeComfyBridgeWritebacks(deps)).toEqual({ processed: 0, landed: 0 });
    expect(persisted).toHaveLength(0);
    expect(calls.acks).toEqual([]);
    expect(calls.cursor).toBe(-1);
  });

  it("图片写盘后目标已移除:不回写也不 ack", async () => {
    let shots = STORYBOARDS;
    const { client, calls } = makeClient([{ id: 1, imageB64: "aGk=", shotTarget: "S01" }]);
    const { deps, applied } = makeDeps({
      client,
      storyboards: () => shots,
      persist: async () => {
        shots = [];
        return { url: "project-file://project-1/media/one.png" };
      },
    });
    await consumeComfyBridgeWritebacks(deps);
    expect(applied).toHaveLength(0);
    expect(calls.acks).toEqual([]);
  });

  it("图片写盘期间同 id 分镜换章:保留旧章输出且不覆盖新章", async () => {
    let shots = [storyboard("sb-a", 1, "ep-1")];
    const { client, calls } = makeClient([{ id: 1, imageB64: "aGk=", shotTarget: "sb-a" }]);
    const { deps, applied } = makeDeps({
      client,
      storyboards: () => shots,
      persist: async () => {
        shots = [storyboard("sb-a", 1, "ep-2")];
        return { url: "project-file://project-1/media/one.png" };
      },
    });
    await consumeComfyBridgeWritebacks(deps);
    expect(applied).toHaveLength(0);
    expect(calls.acks).toEqual([]);
    expect((await client.getBridgeWritebacks(0))?.items).toHaveLength(1);
  });

  it.each(["blob:preview", "project-file://project-2/media/video.mp4"])(
    "视频写桥返回非本项目持久地址:不回写不 ack (%s)", async (url) => {
      const { client, calls } = makeClient([{
        id: 1, videoB64: "aGk=", shotTarget: "S01", meta: { subfolder: "video/漫影/ep-1/sb-a" },
      }]);
      const { deps, appliedVideos } = makeDeps({ client, writeProjectBinary: async () => ({ success: true, url }) });
      await consumeComfyBridgeWritebacks(deps);
      expect(appliedVideos).toHaveLength(0);
      expect(calls.acks).toEqual([]);
    },
  );

  it("视频探测期间目标已移除:保留回写项", async () => {
    let shots = STORYBOARDS;
    const { client, calls } = makeClient([{
      id: 1, videoB64: "aGk=", shotTarget: "S01", meta: { subfolder: "video/漫影/ep-1/sb-a" },
    }]);
    const { deps, appliedVideos } = makeDeps({
      client,
      storyboards: () => shots,
      probeVideoDuration: async () => { shots = []; return null; },
    });
    await consumeComfyBridgeWritebacks(deps);
    expect(appliedVideos).toHaveLength(0);
    expect(calls.acks).toEqual([]);
  });

  it("图片已完成落账但 ack 失败:重载消费模块后只确认不重复写盘", async () => {
    const { client } = makeClient([{ id: 1, imageB64: "aGk=", shotTarget: "S01" }]);
    client.ackBridgeWritebacks = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(1);
    useStudioStore.setState({ storyboards: [...STORYBOARDS] });
    const { deps, persisted, notified } = makeDeps({ client, applyToStoryboard: undefined });
    await consumeComfyBridgeWritebacks(deps);
    expect(notified.filter((item) => item.kind === "error")).toEqual([{ kind: "error", detail: "回写确认失败,下轮重试" }]);
    expect(useStudioStore.getState().mediaTasks[0]).toMatchObject({ checkpointRef: "comfy-bridge:1", status: "success" });
    const originalStore = useStudioStore;
    vi.doMock("@/stores/studio/studio-store", () => ({ useStudioStore: originalStore }));
    vi.resetModules();
    try {
      const reloaded = await import("@/lib/comfyui/comfy/comfy-bridge-writeback-consumer");
      await reloaded.consumeComfyBridgeWritebacks(deps);
      expect(persisted).toHaveLength(1);
      expect(useStudioStore.getState().mediaTasks).toHaveLength(1);
      expect(client.ackBridgeWritebacks).toHaveBeenCalledTimes(2);
    } finally {
      vi.doUnmock("@/stores/studio/studio-store");
      vi.resetModules();
    }
  });

  it("视频完整落账后 ack 失败:重置全部消费状态仍不重复保存或加版本", async () => {
    const { client } = makeClient([{
      id: 1, videoB64: "aGk=", shotTarget: "S01", meta: { subfolder: "video/漫影/ep-1/sb-a" },
    }]);
    client.ackBridgeWritebacks = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(1);
    useStudioStore.setState({ storyboards: [...STORYBOARDS] });
    const writeProjectBinary = vi.fn(async () => ({ success: true, url: "project-file://project-1/remotion/video.mp4" }));
    const { deps } = makeDeps({ client, applyVideoToStoryboard: undefined, writeProjectBinary });
    await consumeComfyBridgeWritebacks(deps);
    resetComfyBridgeCursorForTests();
    await consumeComfyBridgeWritebacks(deps);
    expect(writeProjectBinary).toHaveBeenCalledTimes(1);
    expect(useStudioStore.getState().videoCandidates).toHaveLength(1);
    // 1201 候选先落:二次消费经 alreadyApplied(不看 state)幂等,在役版本零增
    expect(useStudioStore.getState().storyboards[0].outputVersion).toBeUndefined();
    expect(useStudioStore.getState().videoCandidates[0]?.state).toBe("pending-review");
  });

  it("未完成的图片媒体任务不充当落账回执", async () => {
    const { client } = makeClient([{ id: 1, imageB64: "aGk=", shotTarget: "S01" }]);
    useStudioStore.setState({ mediaTasks: [{
      id: "incomplete", kind: "storyboardImage", targetId: "sb-a", status: "running",
      checkpointRef: "comfy-bridge:1", outputRef: "project-file://project-1/media/one.png", createdAt: 1, updatedAt: 1,
    }] });
    const { deps, persisted, applied } = makeDeps({ client });
    await consumeComfyBridgeWritebacks(deps);
    expect(persisted).toHaveLength(1);
    expect(applied).toHaveLength(1);
  });

  it("视频:按章镜策略落项目并回写分镜,随后 ack", async () => {
    const { client, calls } = makeClient([{
      id: 6,
      videoB64: "aGk=",
      shotTarget: "S01",
      meta: { kind: "video", subfolder: "video/漫影/ep-1/sb-a", policy: "ambient" },
      ts: 123,
    }]);
    const written: Array<{ projectId: string; relativePath: string; bytes: ArrayBuffer }> = [];
    const { deps, appliedVideos, notified } = makeDeps({
      client,
      writeProjectBinary: async (projectId, relativePath, bytes) => {
        written.push({ projectId, relativePath, bytes });
        return { success: true, url: "project-file://project-1/remotion/outputs/shots/ep-1/sb-a/h3/ambient_v1_123.mp4" };
      },
    });

    const result = await consumeComfyBridgeWritebacks(deps);

    expect(result).toEqual({ processed: 1, landed: 1 });
    expect(written[0]).toMatchObject({
      projectId: "project-1",
      relativePath: "remotion/outputs/shots/ep-1/sb-a/h3/ambient_v1_123.mp4",
    });
    expect(new Uint8Array(written[0].bytes)).toEqual(new Uint8Array([104, 105]));
    expect(appliedVideos[0]).toMatchObject({ storyboardId: "sb-a", policy: "ambient", itemId: 6 });
    expect(notified[0]?.kind).toBe("storyboard");
    expect(calls.acks).toEqual([6]);
  });

  it("视频落盘成功后用主进程 probe 时长并写入分镜", async () => {
    const { client } = makeClient([{
      id: 61,
      videoB64: "aGk=",
      shotTarget: "S01",
      meta: { kind: "video", subfolder: "video/漫影/ep-1/sb-a", policy: "ambient" },
    }]);
    const { deps, appliedVideos } = makeDeps({
      client,
      probeVideoDuration: async (url) => {
        expect(url).toContain("project-file://project-1/");
        return 5_166_666;
      },
    });

    await consumeComfyBridgeWritebacks(deps);

    expect(appliedVideos[0]).toMatchObject({ h3DurationUs: 5_166_666 });
  });

  it("视频落盘失败:不回写分镜且不 ack", async () => {
    const { client, calls } = makeClient([{
      id: 7,
      videoB64: "aGk=",
      shotTarget: "S01",
      meta: { kind: "video", subfolder: "video/漫影/ep-1/sb-a", policy: "ambient" },
    }]);
    const { deps, appliedVideos, notified } = makeDeps({
      client,
      writeProjectBinary: async () => ({ success: false, error: "磁盘满" }),
    });

    const result = await consumeComfyBridgeWritebacks(deps);

    expect(result.landed).toBe(0);
    expect(appliedVideos).toHaveLength(0);
    expect(notified[0]).toMatchObject({ kind: "error", detail: "磁盘满" });
    expect(calls.acks).toHaveLength(0);
  });

  it.each(["video/漫影_S01", "video/ComfyUI/chapter-001/sb-a"]) (
    "视频旧前缀或用户目录:拒收且不落盘不 ack (%s)",
    async (subfolder) => {
      const { client, calls } = makeClient([
        { id: 8, videoB64: "aGk=", shotTarget: "S01", meta: { kind: "video", subfolder, policy: "ambient" } },
      ]);
      const written: string[] = [];
      const { deps, appliedVideos, notified } = makeDeps({
        client,
        writeProjectBinary: async (_projectId, relativePath) => {
          written.push(relativePath);
          return { success: true, url: "project-file://unexpected" };
        },
      });

      await consumeComfyBridgeWritebacks(deps);

      expect(written).toHaveLength(0);
      expect(appliedVideos).toHaveLength(0);
      expect(notified[0]).toMatchObject({ kind: "error", detail: "视频回写产物路径不在白名单" });
      expect(calls.acks).toHaveLength(0);
    },
  );

  it("1116 F2③:Win 引擎反斜杠 subfolder 白名单放行(normpath 形状容错,与批量器直落同修)", async () => {
    const { client, calls } = makeClient([{
      id: 9,
      videoB64: "aGk=",
      shotTarget: "S01",
      // Win folder_paths dirname(normpath()) 实弹形状(1116 引擎侧实读实证)
      meta: { kind: "video", subfolder: "video\\漫影\\ep-1\\sb-a", policy: "ambient" },
    }]);
    const written: string[] = [];
    const { deps, appliedVideos, notified } = makeDeps({
      client,
      writeProjectBinary: async (_projectId, relativePath) => {
        written.push(relativePath);
        return { success: true, url: "project-file://project-1/remotion/video.mp4" };
      },
      probeVideoDuration: async () => 1_000_000,
    });

    await consumeComfyBridgeWritebacks(deps);

    expect(written).toHaveLength(1);
    expect(appliedVideos).toHaveLength(1);
    expect(notified.filter((item) => item.kind === "error")).toHaveLength(0);
    expect(calls.acks).toHaveLength(1);
  });

  it("client 失联:静默零处理(轮询面)", async () => {
    const { deps } = makeDeps({
      client: {
        getBridgeWritebacks: async () => {
          throw new Error("sidecar 未起");
        },
        ackBridgeWritebacks: async () => 0,
      },
    });
    const result = await consumeComfyBridgeWritebacks(deps);
    expect(result).toEqual({ processed: 0, landed: 0 });
  });

  it("默认落账路径(真实 store):probe 合法 → pending 候选登记时长,在役零写(AC1 消费器行)", async () => {
    const { client } = makeClient([{
      id: 71,
      videoB64: "aGk=",
      shotTarget: "S01",
      meta: { kind: "video", subfolder: "video/漫影/ep-1/sb-a", policy: "ambient" },
    }]);
    useStudioStore.setState({ storyboards: [...STORYBOARDS] });
    const { deps } = makeDeps({
      client,
      applyVideoToStoryboard: undefined, // 走 defaultApplyVideoToStoryboard 真实落账
      writeProjectBinary: async () => ({ success: true, url: "project-file://project-1/remotion/outputs/shots/ep-1/sb-a/h3/ambient_v1_71.mp4" }),
      probeVideoDuration: async () => 5_166_666,
    });

    await consumeComfyBridgeWritebacks(deps);

    const state = useStudioStore.getState();
    const shot = state.storyboards.find((item) => item.id === "sb-a");
    expect(shot?.mediaRef).toBeUndefined(); // 在役不动(AC1)
    expect(shot?.outputVersion).toBeUndefined();
    const candidate = state.videoCandidates[0];
    expect(candidate).toMatchObject({
      provider: "h3-comfyui",
      filePath: "project-file://project-1/remotion/outputs/shots/ep-1/sb-a/h3/ambient_v1_71.mp4",
      state: "pending-review",
      meta: { policy: "ambient", bridgeItemId: 71, originProjectId: "project-1", storyboardId: "sb-a", landingDurationUs: 5_166_666 },
    });
  });

  it.each([
    ["full", "full"],
    ["ambient", "ambient"],
  ])("默认落账路径(真实 store):policy=%s → 候选 meta.policy=%s,在役 h3AudioPolicy 不写 (10-11 R3c 候选先落)", async (policy) => {
    const { client } = makeClient([{
      id: 81,
      videoB64: "aGk=",
      shotTarget: "S01",
      meta: { kind: "video", subfolder: "video/漫影/ep-1/sb-a", policy },
    }]);
    useStudioStore.setState({ storyboards: [...STORYBOARDS] });
    const { deps } = makeDeps({
      client,
      applyVideoToStoryboard: undefined, // 走 defaultApplyVideoToStoryboard 真实落账
      writeProjectBinary: async () => ({ success: true, url: `project-file://project-1/remotion/outputs/shots/ep-1/sb-a/h3/${policy}_v1_81.mp4` }),
      probeVideoDuration: async () => 5_166_666,
    });

    await consumeComfyBridgeWritebacks(deps);

    const state = useStudioStore.getState();
    const shot = state.storyboards.find((item) => item.id === "sb-a");
    expect(shot?.h3AudioPolicy).toBeUndefined(); // 在役不动
    const candidate = state.videoCandidates[0];
    expect(candidate?.meta?.policy).toBe(policy);
    expect(candidate?.meta?.landingAudioMix).toBe(policy === "full" ? "h3-baked" : undefined);
  });

  // 10-27 H3 双通道 Q6(1201 候选先落):分档快照入候选 meta.landingAudioMix;
  // 在役 audioMix 逐字段不动(提升时才按同判据现算,见 buildH3VideoPromotionUpdates)。
  it.each([
    ["full", undefined, "h3-baked"],
    ["full", "tts-stack", undefined],
    ["ambient", undefined, undefined],
  ] as const)("混音联动(Q6 候选先落):policy=%s + audioMix=%p → 候选快照 %p 且在役不动", async (policy, preset, expected) => {
    const storyboards = STORYBOARDS.map((item) => (
      item.id === "sb-a" ? { ...item, ...(preset !== undefined ? { audioMix: preset } : {}) } : item
    ));
    const { client } = makeClient([{
      id: 91,
      videoB64: "aGk=",
      shotTarget: "S01",
      meta: { kind: "video", subfolder: "video/漫影/ep-1/sb-a", policy },
    }]);
    useStudioStore.setState({ storyboards });
    const { deps } = makeDeps({
      client,
      applyVideoToStoryboard: undefined,
      writeProjectBinary: async () => ({ success: true, url: "project-file://project-1/remotion/outputs/shots/ep-1/sb-a/h3/q6_v1_91.mp4" }),
      probeVideoDuration: async () => 5_166_666,
    });

    await consumeComfyBridgeWritebacks(deps);

    const state = useStudioStore.getState();
    const shot = state.storyboards.find((item) => item.id === "sb-a");
    expect(shot?.audioMix).toBe(preset); // 在役不动
    expect(state.videoCandidates[0]?.meta?.landingAudioMix).toBe(expected);
  });

  it.each([0, -1, 5.5, Number.NaN])(
    "默认落账路径(真实 store):假 probe 非法值 %p → 登记原样入候选,在役旧时长不得冒充新片",
    async (probeResult) => {
      const { client } = makeClient([{
        id: 72,
        videoB64: "aGk=",
        shotTarget: "S01",
        meta: { kind: "video", subfolder: "video/漫影/ep-1/sb-a", policy: "ambient" },
      }]);
      useStudioStore.setState({
        storyboards: STORYBOARDS.map((item) =>
          item.id === "sb-a" ? { ...item, h3DurationUs: 4_000_000 } : item,
        ),
      });
      const { deps } = makeDeps({
        client,
        applyVideoToStoryboard: undefined,
        writeProjectBinary: async () => ({ success: true, url: "project-file://project-1/remotion/outputs/shots/ep-1/sb-a/h3/ambient_v1_72.mp4" }),
        probeVideoDuration: async () => probeResult,
      });

      await consumeComfyBridgeWritebacks(deps);

      const state = useStudioStore.getState();
      const shot = state.storyboards.find((item) => item.id === "sb-a");
      expect(shot?.mediaRef).toBeUndefined(); // 在役零写(旧 h3DurationUs 根本不动)
      expect(shot?.h3DurationUs).toBe(4_000_000);
      const candidate = state.videoCandidates[0];
      expect(candidate?.state).toBe("pending-review");
      expect(candidate?.meta?.landingDurationUs).toBe(probeResult); // 登记原样入档(提升时过守卫)
    },
  );

  it("机检挂点:消费视频后按 bridgeItemId 找回候选恰调一次 runMachineCheck", async () => {
    const { client } = makeClient([{
      id: 101,
      videoB64: "aGk=",
      shotTarget: "S01",
      meta: { kind: "video", subfolder: "video/漫影/ep-1/sb-a", policy: "ambient" },
    }]);
    useStudioStore.setState({ storyboards: [...STORYBOARDS] });
    const checked: string[] = [];
    const { deps } = makeDeps({
      client,
      applyVideoToStoryboard: undefined,
      writeProjectBinary: async () => ({ success: true, url: "project-file://project-1/remotion/outputs/shots/ep-1/sb-a/h3/ambient_v1_101.mp4" }),
      probeVideoDuration: async () => 5_166_666,
      runMachineCheck: async (candidateId) => {
        checked.push(candidateId);
      },
    });

    const result = await consumeComfyBridgeWritebacks(deps);

    expect(result).toEqual({ processed: 1, landed: 1 });
    expect(checked).toHaveLength(1);
    const candidate = useStudioStore.getState().videoCandidates.find((entry) => entry.meta?.bridgeItemId === 101);
    expect(checked[0]).toBe(candidate?.id);
  });

  it("机检桩抛错不阻断消费(processed/landed 计数不变,防御性兜底)", async () => {
    const { client, calls } = makeClient([{
      id: 102,
      videoB64: "aGk=",
      shotTarget: "S01",
      meta: { kind: "video", subfolder: "video/漫影/ep-1/sb-a", policy: "ambient" },
    }]);
    useStudioStore.setState({ storyboards: [...STORYBOARDS] });
    const { deps } = makeDeps({
      client,
      applyVideoToStoryboard: undefined,
      writeProjectBinary: async () => ({ success: true, url: "project-file://project-1/remotion/outputs/shots/ep-1/sb-a/h3/ambient_v1_102.mp4" }),
      probeVideoDuration: async () => 5_166_666,
      runMachineCheck: async () => {
        throw new Error("机检炸了");
      },
    });

    const result = await consumeComfyBridgeWritebacks(deps);

    expect(result).toEqual({ processed: 1, landed: 1 });
    expect(useStudioStore.getState().videoCandidates).toHaveLength(1);
    expect(calls.acks).toHaveLength(1);
  });
});

// ── 1207 AC-2(design §3.2):在途记录与等待函数——有状态依赖的动作派发前先消化回写,5 秒拍正消费
// 到一半时先等它落完(waitForComfyBridgeWritebacksIdle)。重叠守卫(consuming)一字不动,上面两个重叠例是闸。
describe("waitForComfyBridgeWritebacksIdle(1207 AC-2)", () => {
  /** 真宏任务让几个轮次:等待函数若「立即返回」,这几个轮次里必定已经返回。 */
  async function settle(rounds = 5) {
    for (let round = 0; round < rounds; round += 1) await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  it("在途消费没结束时等待函数不返回", async () => {
    const { client } = makeClient([{ id: 1, imageB64: "aGk=", shotTarget: "S01" }]);
    const entered = deferred<void>();
    const saved = deferred<{ url: string }>();
    const persist = vi.fn(() => { entered.resolve(); return saved.promise; });
    const { deps } = makeDeps({ client, persist });
    const consuming = consumeComfyBridgeWritebacks(deps);
    await entered.promise; // 在途:停在 persist 上
    let idleReturned = false;
    const idle = waitForComfyBridgeWritebacksIdle().then(() => { idleReturned = true; });
    await settle();
    expect(idleReturned).toBe(false); // 在途没结束:等待函数还没返回
    saved.resolve({ url: "project-file://project-1/media/ai-image/one.png" });
    await Promise.all([consuming, idle]);
    expect(idleReturned).toBe(true);
    // 在途结束之后再等:立即返回(没有在途)
    await waitForComfyBridgeWritebacksIdle();
  });

  it("复位函数清掉在途记录", async () => {
    const { client } = makeClient([{ id: 1, imageB64: "aGk=", shotTarget: "S01" }]);
    const entered = deferred<void>();
    const saved = deferred<{ url: string }>();
    const persist = vi.fn(() => { entered.resolve(); return saved.promise; });
    const { deps } = makeDeps({ client, persist });
    const consuming = consumeComfyBridgeWritebacks(deps);
    await entered.promise; // 在途未结束
    resetComfyBridgeCursorForTests();
    let idleReturned = false;
    void waitForComfyBridgeWritebacksIdle().then(() => { idleReturned = true; });
    await settle();
    expect(idleReturned).toBe(true);
    // 收尾:放开那一轮,别让在途漏到下一个用例
    saved.resolve({ url: "project-file://project-1/media/ai-image/one.png" });
    await consuming;
  });

  it("在途那一轮抛错:等待函数吞掉它、照样返回(不卡死)", async () => {
    const { client } = makeClient([{ id: 1, shotTarget: "S01" }]); // 缺图片与视频内容=落账失败
    const notify = vi.fn(() => { throw new Error("通知出口炸了"); }); // 失败提示自己抛错=整轮抛出
    const { deps } = makeDeps({ client, notify });
    const consuming = consumeComfyBridgeWritebacks(deps).catch((error: unknown) => error);
    let idleReturned = false;
    const idle = waitForComfyBridgeWritebacksIdle().then(() => { idleReturned = true; });
    const [failure] = await Promise.all([consuming, idle]);
    expect(String(failure)).toContain("通知出口炸了");
    expect(notify).toHaveBeenCalled();
    expect(idleReturned).toBe(true);
  });
});

// ── 1225:收件箱积压很长时 sidecar 一页只回一截(不属于本项目的只回元数据、整页按字节封顶),
// 消费器带上活动项目、照游标接着取。起因:Windows 装机版进阶段页时 1.68 GB 的整箱回写一口气回给渲染层,
// 渲染进程内存耗尽崩溃(存盘修复让项目读得通之后才露出来)。
describe("consumeComfyBridgeWritebacks 分页(1225)", () => {
  const shot = (id: number): InboxItem => ({ id, imageB64: "aGk=", shotTarget: "S01", meta: { originProjectId: "project-1" } });
  type Page = { cursor: number; items: InboxItem[]; more?: boolean };

  /** 按「请求游标」作答的收件箱桩:没登记的游标回空页;确认掉的不再回。
   *  请求超过 20 次桩就抛(消费器按「取不到」收尾):消费器真要原地打转,用例靠次数断言变红,而不是把进程转死。 */
  function pagedClient(pages: Record<number, Page>) {
    const acknowledged = new Set<number>();
    const calls = { cursors: [] as number[], projects: [] as Array<string | null | undefined>, exactAcks: [] as number[][] };
    const client: ComfyBridgeWritebackConsumerClient = {
      async getBridgeWritebacks(cursor, projectId) {
        calls.cursors.push(cursor);
        if (calls.cursors.length > 20) throw new Error("请求次数超过上限:原地打转");
        calls.projects.push(projectId);
        const page = pages[cursor];
        if (!page) return { cursor, items: [] };
        return { cursor: page.cursor, more: page.more, items: page.items.filter((item) => item.id > cursor && !acknowledged.has(item.id)) };
      },
      async ackBridgeWritebacks(_upTo, ids) {
        calls.exactAcks.push(ids ?? []);
        for (const id of ids ?? []) acknowledged.add(id);
        return ids?.length ?? 0;
      },
    };
    return { client, calls };
  }

  it("带上活动项目取回写;回包说「后面还有」就照游标接着取,一轮落完再精确确认", async () => {
    const { client, calls } = pagedClient({
      0: { cursor: 1, items: [shot(1)], more: true },
      1: { cursor: 3, items: [shot(2), shot(3)], more: true },
    });
    const { deps, applied } = makeDeps({ client });
    expect(await consumeComfyBridgeWritebacks(deps)).toEqual({ processed: 3, landed: 3 });
    expect(applied.map((entry) => entry.itemId)).toEqual([1, 2, 3]);
    expect(calls.cursors).toEqual([0, 1, 3]);
    expect(calls.projects).toEqual(["project-1", "project-1", "project-1"]);
    expect(calls.exactAcks).toEqual([[1, 2, 3]]);
  });

  it("回包没说「后面还有」:只取这一页,不为下一页多发一次请求", async () => {
    const { client, calls } = pagedClient({ 0: { cursor: 2, items: [shot(1), shot(2)] } });
    const { deps, applied } = makeDeps({ client });
    expect(await consumeComfyBridgeWritebacks(deps)).toEqual({ processed: 2, landed: 2 });
    expect(applied.map((entry) => entry.itemId)).toEqual([1, 2]);
    expect(calls.cursors).toEqual([0]);
  });

  it("后面的页取不到(sidecar 中途不应):已落账的照常确认,不抛", async () => {
    const acks: number[][] = [];
    const client: ComfyBridgeWritebackConsumerClient = {
      getBridgeWritebacks: async (cursor) => (cursor === 0 ? { cursor: 1, items: [shot(1)], more: true } : null),
      ackBridgeWritebacks: async (_upTo, ids) => { acks.push(ids ?? []); return ids?.length ?? 0; },
    };
    const { deps, applied } = makeDeps({ client });
    expect(await consumeComfyBridgeWritebacks(deps)).toEqual({ processed: 1, landed: 1 });
    expect(applied.map((entry) => entry.itemId)).toEqual([1]);
    expect(acks).toEqual([[1]]);
  });

  it("落账失败即停:同一页里失败之后的不处理,后面的页也不再取", async () => {
    const { client, calls } = pagedClient({
      0: { cursor: 2, items: [{ ...shot(1), shotTarget: "没有这个镜头" }, shot(2)], more: true },
      2: { cursor: 3, items: [shot(3)] },
    });
    const { deps, applied, notified } = makeDeps({ client });
    // processed=这一页交来的件数(失败之后没处理的那件也算在内),与分页之前同一个口径
    expect(await consumeComfyBridgeWritebacks(deps)).toEqual({ processed: 2, landed: 0 });
    expect(applied).toEqual([]);
    expect(calls.cursors).toEqual([0]);
    expect(calls.exactAcks).toEqual([]);
    expect(notified.filter((entry) => entry.kind === "error").map((entry) => entry.detail)).toEqual(["找不到图片回写目标:没有这个镜头"]);
  });

  it("说了「后面还有」但游标不动就不再取(不原地打转)", async () => {
    const { client, calls } = pagedClient({ 0: { cursor: 0, items: [shot(1)], more: true } });
    const { deps } = makeDeps({ client });
    expect(await consumeComfyBridgeWritebacks(deps)).toEqual({ processed: 1, landed: 1 });
    expect(calls.cursors).toEqual([0]);
  });

  it("下一页是空的(游标变了却没有东西):不再取,已落账的照常确认", async () => {
    const { client, calls } = pagedClient({
      0: { cursor: 1, items: [shot(1)], more: true },
      1: { cursor: 5, items: [], more: true },
    });
    const { deps } = makeDeps({ client });
    expect(await consumeComfyBridgeWritebacks(deps)).toEqual({ processed: 1, landed: 1 });
    expect(calls.cursors).toEqual([0, 1]);
    expect(calls.exactAcks).toEqual([[1]]);
  });

  it("取下一页之前活动项目切走了:旧项目的下一页不取,已落账的照常确认", async () => {
    const { client, calls } = pagedClient({
      0: { cursor: 1, items: [shot(1)], more: true },
      1: { cursor: 2, items: [shot(2)] },
    });
    let active = "project-1";
    const { deps, applied } = makeDeps({
      client,
      projectId: () => active,
      notify: (kind) => { if (kind === "storyboard") active = "project-2"; }, // 第一件落账完的那一刻项目切走
    });
    expect(await consumeComfyBridgeWritebacks(deps)).toEqual({ processed: 1, landed: 1 });
    expect(applied.map((entry) => entry.itemId)).toEqual([1]);
    expect(calls.cursors).toEqual([0]);
    expect(calls.exactAcks).toEqual([[1]]);
  });

  it("保留不导入的件:一轮按原因各弹一条带件数的汇总,同一件此后不再提示", async () => {
    const { client } = pagedClient({
      0: { cursor: 3, items: [
        { ...shot(1), meta: {} },
        { ...shot(2), meta: {} },
        { ...shot(3), meta: { originProjectId: "project-2" } },
      ] },
    });
    const { deps, notified } = makeDeps({ client });
    expect(await consumeComfyBridgeWritebacks(deps)).toEqual({ processed: 3, landed: 0 });
    const errors = () => notified.filter((entry) => entry.kind === "error").map((entry) => entry.detail);
    expect(errors()).toEqual(["2 件回写缺少来源项目,已保留且未自动导入", "1 件回写属于其他项目,已保留待原项目处理"]);
    await consumeComfyBridgeWritebacks(deps);
    expect(errors()).toHaveLength(2);
  });
});
