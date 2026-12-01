// @vitest-environment jsdom
/**
 * 工作台页面桥·「打开失败说明面」契约(1201 U-P6-1(a) 呈现层)。
 *
 * 被测件:apps/workbench-shotcraft/src/bridge.ts 的 attachPageBridge——页面 ↔ 宿主 loader
 * (workbench-loader.js)postMessage 协议的页面半边。宿主侧半边的行为例在节点包
 * backend/comfyui/my_nodes/web/workbench-loader.test.mjs J 段,两件互补、缺一不算过。
 *
 * 为什么住在这里:页面自己的行为契约(src/workbench.contract.test.tsx)要渲染 App,须用源码包
 * 自己的 React 实例;本件只钉桥的消息面——零 React,jsdom 下直接派发 message 事件即可。
 * workbench-chapter/ 是「工作台 ↔ 章节」协议纯函数的家(forward/backward/chapter-audio),
 * 页面、宿主、frontend 测试三方都直接引这里,桥的消息契约归同一处。
 *
 * 钉面:
 *  P1 宿主 open-failed:message 原文(多行)转给 onOpenFailed;不触发 onContext(无数据不开演示)
 *  P2 来源标记不对 / 非对象 / 缺 message:不认,不伪造说明
 *  P3 铁律三(不可译不静默丢):context 前向被拒 → 不抛、不半开,拒因经 onOpenFailed 透出
 *  P4 说明之后收到可译上下文:照常载入;detach 后不再受理
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachPageBridge, HOST_SOURCE, PAGE_SOURCE } from "../../../../workbench-shotcraft/src/bridge";

const REJECT_MESSAGE = [
  "本章有 2/2 条素材盘上不存在或为空,工作台无法打开:",
  "  · sb-chapter-001-001(video;盘上不存在)",
  "  · sb-chapter-001-002(video;盘上不存在)",
  "素材路径:/data/remotion/outputs/shots/…",
  "处置:在产品里重跑本章分镜渲染队列补齐 slot 输出,或改用素材齐全的章节。",
].join("\n");

const hostSays = (data: unknown) => window.dispatchEvent(new MessageEvent("message", { data }));

/** 最小章节上下文:一条片段;kind 决定可译与否(白名单空 → 带素材路径的片段不可译) */
const contextWith = (source: Record<string, unknown>) => ({
  originProjectId: "proj-01",
  originEpisodeId: "chapter-001",
  baseRevision: 3,
  chapterProject: {
    schemaVersion: 1,
    renderSettings: { fps: 30, width: 1920, height: 1080 },
    tracks: [{ id: "t1", kind: "video", name: "主画面", order: 0, clipIds: ["c1"], muted: false, locked: false }],
    clips: [{
      id: "c1", trackId: "t1", name: "镜头 1", source,
      startUs: 0, durationUs: 1_000_000, trimStartUs: 0, speed: 1, volume: 1, muted: false,
    }],
  },
  chapterAudio: [],
  mediaUrls: [],
  updatedAt: 1,
});

describe("页面桥·打开失败说明面(1201 U-P6-1(a) 呈现层)", () => {
  let detach: (() => void) | null = null;
  afterEach(() => {
    detach?.();
    detach = null;
  });

  /** 挂桥;另听 window 的 error 事件——jsdom 把监听器里抛出的异常报成 window error 事件而不冒泡到
   *  dispatchEvent,所以「不抛」要靠这个探针钉(dispatchEvent 外包 not.toThrow 在 jsdom 下是空过)。 */
  const mount = () => {
    const handlers = {
      onContext: vi.fn<(context: unknown) => void>(),
      onSaved: vi.fn<(reply: unknown) => void>(),
      onSaveRequested: vi.fn<(requestId: string) => void>(),
      onOpenFailed: vi.fn<(failure: { message: string }) => void>(),
    };
    const uncaught = vi.fn<(event: ErrorEvent) => void>();
    window.addEventListener("error", uncaught);
    const bridge = attachPageBridge(handlers);
    detach = () => {
      bridge.detach();
      window.removeEventListener("error", uncaught);
    };
    return { handlers, uncaught };
  };

  it("P1 宿主 open-failed:message 原文(多行)转给 onOpenFailed;不触发 onContext", () => {
    const { handlers } = mount();
    hostSays({ source: HOST_SOURCE, type: "open-failed", message: REJECT_MESSAGE });
    expect(handlers.onOpenFailed).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenFailed).toHaveBeenCalledWith({ message: REJECT_MESSAGE });
    expect(handlers.onContext).not.toHaveBeenCalled();
    expect(handlers.onSaved).not.toHaveBeenCalled();
  });

  it("P2 来源标记不对 / 页面自己的标记 / 非对象 / 缺 message:不认,不伪造说明", () => {
    const { handlers } = mount();
    hostSays({ source: "other", type: "open-failed", message: "伪造" });
    hostSays({ source: PAGE_SOURCE, type: "open-failed", message: "伪造" });
    hostSays({ type: "open-failed", message: "伪造" });
    hostSays("open-failed");
    hostSays(null);
    hostSays([HOST_SOURCE, "open-failed"]);
    hostSays({ source: HOST_SOURCE, type: "open-failed" });
    hostSays({ source: HOST_SOURCE, type: "open-failed", message: 42 });
    hostSays({ source: HOST_SOURCE, type: "open-failed", message: "   " });
    expect(handlers.onOpenFailed).not.toHaveBeenCalled();
    expect(handlers.onContext).not.toHaveBeenCalled();
  });

  it("P3 铁律三·不可译不静默丢:context 前向被拒 → 不抛、不半开,拒因经 onOpenFailed 逐字透出", () => {
    const { handlers, uncaught } = mount();
    const missing = "/data/remotion/outputs/shots/chapter-001/sb-chapter-001-001/current.mp4";
    expect(() => hostSays({
      source: HOST_SOURCE,
      type: "context",
      context: contextWith({ kind: "storyboardVideo", path: missing, evidence: {} }),
    })).not.toThrow();
    // 监听器里不得抛(第四轮 §9.4 实读形态:未捕获异常 + 页面恒空态)
    expect(uncaught.mock.calls.length).toBe(0);
    // 不可译的工程绝不半开
    expect(handlers.onContext).not.toHaveBeenCalled();
    expect(handlers.onOpenFailed).toHaveBeenCalledTimes(1);
    const failure = handlers.onOpenFailed.mock.calls[0]?.[0] as { message: string };
    expect(failure.message).toMatch(/不可译/);
    expect(failure.message).toContain(missing);
  });

  it("P4 说明之后收到可译上下文:照常载入(说明可被后续上下文覆盖);detach 后不再受理", () => {
    const { handlers, uncaught } = mount();
    hostSays({ source: HOST_SOURCE, type: "open-failed", message: REJECT_MESSAGE });
    expect(handlers.onOpenFailed).toHaveBeenCalledTimes(1);
    hostSays({
      source: HOST_SOURCE,
      type: "context",
      context: contextWith({ kind: "text", text: "字幕", evidence: {} }),
    });
    expect(uncaught).not.toHaveBeenCalled();
    expect(handlers.onContext).toHaveBeenCalledTimes(1);
    expect(handlers.onContext.mock.calls[0]?.[0]).toMatchObject({
      originProjectId: "proj-01",
      originEpisodeId: "chapter-001",
      baseRevision: 3,
      project: { fps: 30, width: 1920, height: 1080 },
    });
    expect(handlers.onOpenFailed).toHaveBeenCalledTimes(1);
    detach?.();
    detach = null;
    hostSays({ source: HOST_SOURCE, type: "open-failed", message: "迟到的说明" });
    expect(handlers.onOpenFailed).toHaveBeenCalledTimes(1);
  });
});
