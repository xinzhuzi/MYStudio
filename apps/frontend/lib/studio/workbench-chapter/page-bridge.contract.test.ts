// @vitest-environment jsdom
/**
 * 工作台页面桥·「打开失败说明面」契约(1201 U-P6-1(a) 呈现层)。
 *
 * 被测件:apps/workbench-shotcraft/src/bridge.ts 的 attachPageBridge——页面 ↔ 宿主 loader
 * (workbench-loader.js)postMessage 协议的页面半边。宿主侧半边的行为例在节点包
 * backend/comfyui/my_nodes/web/workbench-loader.test.mjs J 段,两件互补、缺一不算过。
 *
 * 为什么住在这里:页面自己的行为契约(src/workbench.contract.test.tsx)要渲染 App,须用源码包
 * 自己的 React 实例;本件 P 段只钉桥的消息面——零 React,jsdom 下直接派发 message 事件即可。
 * workbench-chapter/ 是「工作台 ↔ 章节」协议纯函数的家(forward/backward/chapter-audio),
 * 页面、宿主、frontend 测试三方都直接引这里,桥的消息契约归同一处。
 *
 * 钉面:
 *  P1 宿主 open-failed:message 原文(多行)转给 onOpenFailed;不触发 onContext(无数据不开演示)
 *  P2 来源标记不对 / 非对象 / 缺 message:不认,不伪造说明
 *  P3 铁律三(不可译不静默丢):context 前向被拒 → 不抛、不半开,拒因经 onOpenFailed 透出
 *  P4 说明之后收到可译上下文:照常载入;detach 后不再受理
 *  P5 桥留「即时回绝」口 sendSaveDeclined(空态没有工程可存时用):回 saved ok:false + requestId + 原因
 *  R1(1201 评审修订)渲染级:真渲染 App,派发 open-failed → 空态 pre 逐字含换行与「处置:」、
 *     隐去「请从节点打开」句、零浏览器存储写、无编辑面(此前只有源码正则钉)
 *  R2(1202 第六轮 C)拒答态标题=中文可读标题(与宿主行文同语),不再是英文「No chapter loaded」
 *  R3(1202 第六轮 C)空态下宿主请求存盘(导出前置)→ 页面即时回绝,不发 save、不让宿主等满 15s;
 *     之后收到可译上下文再请求存盘则照常回 save
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachPageBridge, HOST_SOURCE, PAGE_SOURCE } from "../../../../workbench-shotcraft/src/bridge";
// 渲染 App 必须用页面源码包自带的 React/ReactDOM 实例(与仓库根 node_modules 的另一份不混用,
// 否则 Invalid hook call——见 src/workbench.contract.test.tsx 头注):按包内相对路径取。包内不带
// .d.ts(类型在 @types),这两行压 TS7016,类型取自 @types/react(-dom)。
// @ts-expect-error 页面源码包内的 React 实例(无相邻 .d.ts)
import * as PageReact from "../../../../workbench-shotcraft/node_modules/react/index.js";
// @ts-expect-error 页面源码包内的 ReactDOM 实例(无相邻 .d.ts)
import * as PageReactDOM from "../../../../workbench-shotcraft/node_modules/react-dom/client.js";
import { App } from "../../../../workbench-shotcraft/src/App";

const { act, createElement } = PageReact as unknown as typeof import("react");
const { createRoot } = PageReactDOM as unknown as typeof import("react-dom/client");

const REJECT_MESSAGE = [
  "本章有 2/2 条素材盘上不存在或为空,工作台无法打开:",
  "  · sb-chapter-001-001(video;盘上不存在)",
  "  · sb-chapter-001-002(video;盘上不存在)",
  "素材路径:/data/remotion/outputs/shots/…",
  "处置:在产品里重跑本章分镜渲染队列补齐 slot 输出,或改用素材齐全的章节。",
].join("\n");

const hostSays = (data: unknown) => window.dispatchEvent(new MessageEvent("message", { data }));

/** jsdom 里 window.parent === window,桥因此没有可发的父窗口;换成带 postMessage 桩的父窗口,用完还原。 */
const stubParentWindow = () => {
  const own = Object.getOwnPropertyDescriptor(window, "parent");
  const parent = { postMessage: vi.fn() };
  Object.defineProperty(window, "parent", { value: parent, configurable: true, writable: true });
  return {
    parent,
    restore: () => {
      if (own) Object.defineProperty(window, "parent", own);
      else delete (window as { parent?: unknown }).parent;
    },
  };
};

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

  it("P5 桥留即时回绝口 sendSaveDeclined:回 saved ok:false + requestId + 原因到父窗口(空态没有工程可存时不静默)", () => {
    const { parent, restore } = stubParentWindow();
    try {
      const bridge = attachPageBridge({
        onContext: vi.fn(),
        onSaved: vi.fn(),
        onSaveRequested: vi.fn(),
        onOpenFailed: vi.fn(),
      });
      bridge.sendSaveDeclined("exp-1", "本章工作台未载入工程,没有可导出的内容");
      expect(parent.postMessage).toHaveBeenCalledWith(
        { source: PAGE_SOURCE, type: "saved", requestId: "exp-1", ok: false, error: "本章工作台未载入工程,没有可导出的内容" },
        "*",
      );
      bridge.detach();
    } finally {
      restore();
    }
  });
});

describe("页面空态·渲染级(1201 评审修订:真渲染 App,补源码正则钉不到的 DOM 事实)", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const EMPTY_BODY = "Open this chapter's workbench from the Post-production node on the canvas.";

  it("R1 派发宿主 open-failed → 空态 pre 逐字含换行与「处置:」,隐去「请从节点打开」句,零浏览器存储写,无编辑面", async () => {
    localStorage.clear();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(App));
      });
      // 默认空态:标题 + 「请从节点打开」句
      const emptyBefore = container.querySelector(".empty-state");
      expect(emptyBefore?.textContent).toContain("No chapter loaded");
      expect(emptyBefore?.textContent).toContain(EMPTY_BODY);
      expect(container.querySelector("pre.empty-failure")).toBeNull();

      await act(async () => {
        hostSays({ source: HOST_SOURCE, type: "open-failed", message: REJECT_MESSAGE });
      });
      const pre = container.querySelector("pre.empty-failure");
      // 说明块进 DOM
      expect(pre).not.toBeNull();
      // 逐字:多行原文(含换行与「处置:」),按纯文本(无子元素)
      expect(pre?.textContent).toBe(REJECT_MESSAGE);
      expect(pre?.children.length).toBe(0);
      expect(pre?.textContent).toContain("\n  · sb-chapter-001-001(video;盘上不存在)");
      expect(pre?.textContent).toContain("处置:在产品里重跑本章分镜渲染队列补齐 slot 输出");
      const empty = container.querySelector(".empty-state");
      // 拒答态标题=中文可读标题(第六轮 C:此前仍是英文「No chapter loaded」,与中文清单混排)
      expect(empty?.querySelector(".empty-title")?.textContent).toBe("本章工作台未能打开");
      // 有说明时隐去「请从节点打开」句;铁律一提示仍在
      expect(empty?.textContent).not.toContain(EMPTY_BODY);
      expect(empty?.textContent).toContain("never saves chapter data to the browser");
      // 无数据不开演示:空态没有任何编辑面
      expect(container.querySelector(".topbar, .timeline, .inspector, .library")).toBeNull();
      // 铁律一:零浏览器存储写
      expect(setItem).not.toHaveBeenCalled();
      expect(localStorage.length).toBe(0);
    } finally {
      await act(async () => {
        root.unmount();
      });
      setItem.mockRestore();
      container.remove();
    }
  });

  it("R2 拒答态标题=中文可读标题(与宿主的中文清单同语),不再是英文「No chapter loaded」;默认空态与说明之后载入上下文时标题照旧走界面语言", async () => {
    localStorage.clear();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(App));
      });
      const title = () => container.querySelector(".empty-title")?.textContent;
      // 默认空态(没有打开失败说明):标题照旧(界面语言,默认英文)
      expect(title()).toBe("No chapter loaded");
      await act(async () => {
        hostSays({ source: HOST_SOURCE, type: "open-failed", message: REJECT_MESSAGE });
      });
      expect(title()).toBe("本章工作台未能打开");
      expect(container.querySelector(".empty-state")?.textContent).not.toContain("No chapter loaded");
      expect(setItem).not.toHaveBeenCalled();
      expect(localStorage.length).toBe(0);
    } finally {
      await act(async () => {
        root.unmount();
      });
      setItem.mockRestore();
      container.remove();
    }
  });

  it("R3 空态下宿主请求存盘(导出前置)→ 页面即时回绝 saved ok:false(带 requestId 与原因),不发 save;之后收到可译上下文再请求存盘则照常回 save;零浏览器存储写", async () => {
    localStorage.clear();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { parent, restore: restoreParent } = stubParentWindow();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const posted = (type: string) => parent.postMessage.mock.calls.map(([data]) => data as { type?: string }).filter((data) => data?.type === type);
    try {
      await act(async () => {
        root.render(createElement(App));
      });
      parent.postMessage.mockClear();
      await act(async () => {
        hostSays({ source: HOST_SOURCE, type: "save-requested", requestId: "exp-1", exportAfterSave: true });
      });
      // 即时回绝:消息当场发出(此前不回话,宿主要等满 15s 存盘窗口才报「未响应」)
      expect(posted("saved")).toEqual([
        { source: PAGE_SOURCE, type: "saved", requestId: "exp-1", ok: false, error: "本章工作台未载入工程,没有可导出的内容" },
      ]);
      expect(posted("save")).toEqual([]);
      // 空态没有可存的工程,不得半开
      expect(container.querySelector(".topbar, .timeline")).toBeNull();
      // 可译上下文到达后再请求存盘:照常回 SAVE(工程体),不再回绝
      await act(async () => {
        hostSays({ source: HOST_SOURCE, type: "context", context: contextWith({ kind: "text", text: "字幕", evidence: {} }) });
      });
      expect(container.querySelector(".topbar")).not.toBeNull();
      parent.postMessage.mockClear();
      await act(async () => {
        hostSays({ source: HOST_SOURCE, type: "save-requested", requestId: "exp-2" });
      });
      expect(posted("saved")).toEqual([]);
      expect(posted("save")).toHaveLength(1);
      const save = posted("save")[0] as { source?: string; type?: string; requestId?: string; project?: { tracks?: Array<{ clips?: unknown[] }> } };
      expect(save).toMatchObject({ source: PAGE_SOURCE, type: "save", requestId: "exp-2" });
      expect(save.project?.tracks?.reduce((count, track) => count + (track.clips?.length ?? 0), 0)).toBeGreaterThan(0);
      // 铁律一:零浏览器存储写(回绝与存盘都只经 postMessage)
      expect(setItem).not.toHaveBeenCalled();
      expect(localStorage.length).toBe(0);
    } finally {
      await act(async () => {
        root.unmount();
      });
      setItem.mockRestore();
      restoreParent();
      container.remove();
    }
  });
});
