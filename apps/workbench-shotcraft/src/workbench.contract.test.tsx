// @vitest-environment jsdom
/**
 * 后期制作工作台(并入版)·行为契约——P0 三条铁律在 P1 的可执行面。
 *
 * 跑法(cwd=apps/):
 *   npx vitest run --config frontend/config/vite.config.ts workbench-shotcraft/src/workbench.contract.test.tsx
 * (VT 全量默认 glob 亦收入本件。)静态面——保留卡闭集、剔除项零残留、入库产物、my_nodes 零
 * node_modules、版本钉——在节点包侧 backend/comfyui/my_nodes/web/workbench-build.test.mjs,两件互补。
 *
 * 钉面:
 *  A 保留卡闭集(运行期):注册表恰三张;原型继承名(toString / constructor)查不到卡
 *  D 铁律二:初始态没有工程;没有本章上下文时一切编辑都是空操作;App 渲染空态与说明;
 *    拒答态呈现(渲染级):宿主 open-failed 的多行原因进空态 DOM、标题为中文可读标题、
 *    空态下宿主请求存盘即时回绝不静默(1202 第六轮 C)
 *  E 铁律三(P1 部分):闭集外的卡建不出 clip;载入件含闭集外片段则整件拒收、状态不变
 *  C 铁律一(运行期):空态挂载/卸载零浏览器存储写;载入工程并编辑后,浏览器存储里只有 UI 偏好键、
 *    没有任何章节数据
 *  G 编辑核照常:移动 / 改属性 / 分割 / 复制 / 删除 / 跨轨 / 撤销(P3 的编辑用例建在这上面)
 *
 * 本件只经源码包自己的依赖取 React(不引仓库的 @testing-library):源码包 node_modules 与仓库
 * node_modules 是两份 React 实例,混用即 Invalid hook call。Remotion Player 用桩替换——
 * 真播放器要 WebGL 与媒体解码,jsdom 下无从起;被钉的是工作台自己的状态与存储面。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { CARD_LIST, CARDS } from "./cards/registry";
import { assertLoadable, useStore } from "./store";
import type { ClipData, ProjectData } from "./types";

vi.mock("@remotion/player", async () => {
  const React = await import("react");
  return {
    Player: (props: Record<string, unknown>) =>
      React.createElement("div", { "data-testid": "player-stub", "data-duration": props.durationInFrames }),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const UI_PREF_KEYS = [
  "manying.workbench.locale",
  "manying.workbench.panel.insp-w",
  "manying.workbench.panel.lib-w",
  "manying.workbench.panel.tl-h",
];

const clip = (
  id: string,
  cardId: string,
  start: number,
  duration: number,
  props: Record<string, unknown> = {},
  label?: string,
): ClipData => ({ id, cardId, start, duration, inOffset: 0, speed: 1, opacity: 1, scale: 1, x: 0, y: 0, props, label });

/** 一章两轨的样例工程(素材路径只是字符串:播放器是桩,不会去取)。 */
const sample = (): ProjectData => ({
  name: "chapter-001",
  fps: 30,
  width: 1920,
  height: 1080,
  tracks: [
    { id: "t-voice", name: "配音", clips: [clip("v1", "audio-clip", 0, 90, { file: "voice/01.wav", volume: 1 }, "配音 1")] },
    {
      id: "t-shot",
      name: "镜头",
      clips: [clip("s1", "video-clip", 0, 90, { file: "shots/01.mp4" }, "镜头 1"), clip("s2", "video-clip", 90, 60, { file: "shots/02.mp4" }, "镜头 2")],
    },
  ],
});

const clipCount = (p: ProjectData | null) => p?.tracks.reduce((n, t) => n + t.clips.length, 0) ?? 0;const findClipById = (p: ProjectData | null, id: string): ClipData | undefined => {
  for (const t of p?.tracks ?? []) for (const c of t.clips) if (c.id === id) return c;
  return undefined;
};

const resetStore = () =>
  useStore.setState({ project: null, selectedClipId: null, playhead: 0, playing: false, pxPerFrame: 2, past: [], future: [] });

let setItem: ReturnType<typeof vi.spyOn>;
let container: HTMLDivElement;
let root: Root | null = null;

const mount = async () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App />);
  });
};
const unmount = async () => {
  await act(async () => {
    root?.unmount();
  });
  root = null;
  container.remove();
};

/** 模块装进来那一刻的原始初始态:在任何 resetStore 之前取,免得「初始态」断言被测试自己的布置架空。 */
const initialState = useStore.getState();

beforeEach(() => {
  localStorage.clear();
  resetStore();
  setItem = vi.spyOn(Storage.prototype, "setItem");
});

afterEach(async () => {
  if (root) await unmount();
  setItem.mockRestore();
});

// ── A 保留卡闭集(运行期) ─────────────────────────────────────────────────

test("A 保留卡闭集(运行期):注册表恰为字幕卡与两张媒体卡;原型继承名查不到卡", () => {
  expect(CARD_LIST.map((c) => c.id).sort()).toEqual(["audio-clip", "inkpress-caption", "video-clip"]);
  expect(Object.getPrototypeOf(CARDS)).toBeNull();
  expect(CARDS.toString).toBeUndefined();
  expect(CARDS.constructor).toBeUndefined();
});

// ── D 铁律二:无数据不开演示 ───────────────────────────────────────────────

test("D1 铁律二:初始态没有工程,撤销栈为空(不回落任何示例工程)", () => {
  expect(initialState.project).toBeNull();
  expect(initialState.past).toEqual([]);
  expect(initialState.future).toEqual([]);
  expect(initialState.selectedClipId).toBeNull();
});

test("D2 铁律二:没有本章上下文时一切编辑都是空操作", () => {
  const s = useStore.getState();
  s.commit();
  s.addTrack();
  s.removeTrack("t-shot");
  s.toggleTrackHidden("t-shot");
  s.moveTrack("t-shot", 0);
  s.addClip("video-clip", "t-shot", 0, { props: { file: "x.mp4" } });
  s.updateClip("s1", { start: 5 });
  s.updateClipProps("v1", { volume: 0.5 });
  s.removeClip("s1");
  s.splitClip("s1", 10);
  s.duplicateClip("s1");
  s.moveClipToTrack("s1", "t-voice");
  s.undo();
  s.redo();
  const after = useStore.getState();
  expect(after.project).toBeNull();
  expect(after.past).toEqual([]);
  expect(after.future).toEqual([]);
  expect(after.selectedClipId).toBeNull();
});

test("D3 铁律二:App 没有本章上下文时渲染空态与说明,不出现任何编辑面", async () => {
  await mount();
  expect(container.querySelector(".empty-state")?.textContent).toContain("No chapter loaded");
  expect(container.querySelector(".empty-state")?.textContent).toContain("Post-production node");
  expect(container.querySelector(".topbar")).toBeNull();
  expect(container.querySelector(".timeline")).toBeNull();
  expect(container.querySelector(".inspector")).toBeNull();
  expect(container.querySelector("input, select, textarea, button")).toBeNull();
  await unmount();
});

// ── D 铁律二·拒答态呈现(渲染级;1201 晚记的缺口:此前只有源码正则钉) ──────

const HOST_SOURCE = "manying-workbench-host";
const PAGE_SOURCE = "manying-workbench-page";
const hostSays = async (data: unknown) => {
  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", { data }));
  });
};

test("D4 铁律二·拒答态呈现:派发宿主 open-failed → 多行原因原文进空态 DOM(纯文本 pre)、标题换成中文可读标题、无编辑面、零浏览器存储写", async () => {
  const message = [
    "本章有 2/2 条素材盘上不存在或为空,工作台无法打开:",
    "  · sb-chapter-001-001(video;盘上不存在)",
    "  · sb-chapter-001-002(video;盘上不存在)",
    "处置:在产品里重跑本章分镜渲染队列补齐 slot 输出,或改用素材齐全的章节。",
  ].join("\n");
  await mount();
  expect(container.querySelector(".empty-title")?.textContent).toBe("No chapter loaded");
  await hostSays({ source: HOST_SOURCE, type: "open-failed", message });
  // 多行原因原文进 DOM:逐字、保留换行、纯文本(无子元素,React 转义)
  const pre = container.querySelector("pre.empty-failure");
  expect(pre?.textContent).toBe(message);
  expect(pre?.children.length).toBe(0);
  expect(pre?.textContent?.split("\n")).toHaveLength(4);
  // 标题:拒答态用中文可读标题(与宿主的中文原因同语),不再是「No chapter loaded」
  const title = container.querySelector(".empty-title");
  expect(title?.textContent).toBe("本章工作台未能打开");
  expect(container.querySelector(".empty-state")?.textContent).not.toContain("No chapter loaded");
  // 无数据不开演示:拒因不是工程,空态没有任何编辑面
  expect(useStore.getState().project).toBeNull();
  expect(container.querySelector(".topbar, .timeline, .inspector, .library")).toBeNull();
  expect(container.querySelector("input, select, textarea, button, video, audio")).toBeNull();
  // 铁律一:拒因只存组件态
  expect(setItem).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
});

test("D5 铁律二·空态下宿主请求存盘(导出前置)→ 页面即时回绝 saved ok:false,不发 save;零浏览器存储写", async () => {
  // jsdom 里 window.parent === window,桥没有可发的父窗口:换成带 postMessage 桩的父窗口
  const ownParent = Object.getOwnPropertyDescriptor(window, "parent");
  const parent = { postMessage: vi.fn() };
  Object.defineProperty(window, "parent", { value: parent, configurable: true, writable: true });
  try {
    await mount();
    parent.postMessage.mockClear();
    await hostSays({ source: HOST_SOURCE, type: "save-requested", requestId: "exp-1", exportAfterSave: true });
    // 此前页面不回话:宿主等满存盘窗口(15s)才报「未响应导出存盘请求」
    expect(parent.postMessage).toHaveBeenCalledTimes(1);
    expect(parent.postMessage).toHaveBeenCalledWith(
      { source: PAGE_SOURCE, type: "saved", requestId: "exp-1", ok: false, error: "本章工作台未载入工程,没有可导出的内容" },
      "*",
    );
    expect(useStore.getState().project).toBeNull();
    expect(container.querySelector(".topbar, .timeline")).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  } finally {
    if (ownParent) Object.defineProperty(window, "parent", ownParent);
    else delete (window as { parent?: unknown }).parent;
  }
});

// ── E 铁律三(P1 部分):闭集外的卡进不了工程 ───────────────────────────────

test("E1 铁律三:闭集外的卡建不出 clip(含原型继承名),闭集内的照常", () => {
  useStore.getState().setProject(sample());
  const s = useStore.getState();
  const before = clipCount(s.project);
  s.addClip("text-basic", "t-shot", 0);
  s.addClip("image-clip", "t-shot", 0);
  s.addClip("toString", "t-shot", 0);
  s.addClip("constructor", "t-shot", 0);
  s.addClip("", "t-shot", 0);
  expect(clipCount(useStore.getState().project)).toBe(before);
  s.addClip("inkpress-caption", "t-shot", 300, { props: { text: "字幕" }, label: "字幕 1" });
  const added = useStore.getState().project?.tracks.find((t) => t.id === "t-shot")?.clips.at(-1);
  expect(added?.cardId).toBe("inkpress-caption");
  expect(added?.start).toBe(300);
  expect(useStore.getState().selectedClipId).toBe(added?.id);
});

test("E2 铁律三:载入件含闭集外片段则整件拒收,既有工程与撤销栈不变", () => {
  const first = sample();
  useStore.getState().setProject(first);
  const pastDepth = useStore.getState().past.length;
  const bad = sample();
  bad.tracks[1].clips[0].cardId = "inkpress-title-card";
  expect(() => useStore.getState().setProject(bad)).toThrow(/inkpress-title-card/);
  expect(useStore.getState().project).toBe(first);
  expect(useStore.getState().past.length).toBe(pastDepth);
  for (const garbage of [null, {}, { tracks: "x" }, { ...sample(), tracks: [{ id: "t", clips: [{}] }] }]) {
    expect(() => assertLoadable(garbage as ProjectData)).toThrow();
  }
  expect(useStore.getState().project).toBe(first);
});

test("E3 铁律三:被拒收的件原样留在拒收前——没有静默丢掉闭集外片段后半开", () => {
  const bad = sample();
  bad.tracks.push({ id: "t-x", name: "其它", clips: [clip("x1", "text-basic", 0, 30)] });
  expect(() => useStore.getState().setProject(bad)).toThrow();
  expect(useStore.getState().project).toBeNull();
});

// ── G 编辑核照常 ──────────────────────────────────────────────────────────

test("G1 编辑核:移动 / 改属性 / 分割 / 复制 / 删除 / 跨轨 / 撤销", () => {
  useStore.getState().setProject(sample());
  const s = useStore.getState();

  s.commit();
  s.updateClip("s1", { start: 10 });
  expect(findClipById(useStore.getState().project, "s1")?.start).toBe(10);

  s.commit();
  s.updateClipProps("v1", { volume: 0.5 });
  expect(findClipById(useStore.getState().project, "v1")?.props).toEqual({ file: "voice/01.wav", volume: 0.5 });

  s.splitClip("s2", 120);
  const right = useStore.getState().project?.tracks.find((t) => t.id === "t-shot")?.clips.find((c) => c.start === 120);
  expect(right).toMatchObject({ cardId: "video-clip", duration: 30, props: { file: "shots/02.mp4" } });
  expect(findClipById(useStore.getState().project, "s2")?.duration).toBe(30);

  s.duplicateClip("v1");
  const copy = useStore.getState().project?.tracks.find((t) => t.id === "t-voice")?.clips.find((c) => c.start === 90);
  expect(copy).toMatchObject({ cardId: "audio-clip", duration: 90, label: "配音 1" });

  s.removeClip("s2");
  expect(findClipById(useStore.getState().project, "s2")).toBeUndefined();
  useStore.getState().undo();
  expect(findClipById(useStore.getState().project, "s2")).toBeDefined();

  const shotCount = () => useStore.getState().project?.tracks.find((t) => t.id === "t-shot")?.clips.length;
  const voiceCount = () => useStore.getState().project?.tracks.find((t) => t.id === "t-voice")?.clips.length;
  const [shotsBefore, voiceBefore] = [shotCount(), voiceCount()];
  useStore.getState().moveClipToTrack("s1", "t-voice");
  expect(shotCount()).toBe(shotsBefore! - 1);
  expect(voiceCount()).toBe(voiceBefore! + 1);
});

// ── C 铁律一(运行期):章节数据零浏览器持久化 ─────────────────────────────

test("C1 铁律一:空态挂载与卸载,浏览器存储零写入", async () => {
  await mount();
  await unmount();
  expect(setItem).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
});

test("C2 铁律一:载入工程后挂载、编辑、卸载,浏览器存储里没有任何章节数据", async () => {
  useStore.getState().setProject(sample());
  await mount();
  // 挂载本身不写(面板尺寸只在用户拖分隔条时写)
  expect(setItem).not.toHaveBeenCalled();
  expect(container.querySelector(".topbar")).not.toBeNull();

  // 键盘编辑:选中镜头 1 后 Delete;→ 键移动播放头;⌘Z 撤销
  const key = async (init: KeyboardEventInit) => {
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
    });
  };
  await act(async () => {
    useStore.getState().select("s1");
  });
  await key({ key: "Delete" });
  expect(findClipById(useStore.getState().project, "s1")).toBeUndefined();
  await key({ key: "ArrowRight" });
  expect(useStore.getState().playhead).toBe(1);
  await key({ key: "z", metaKey: true });
  expect(findClipById(useStore.getState().project, "s1")).toBeDefined();
  expect(setItem).not.toHaveBeenCalled();

  // 用户拖分隔条:只写面板尺寸这一个偏好键
  const splitter = container.querySelector<HTMLDivElement>(".splitter.v");
  expect(splitter).not.toBeNull();
  await act(async () => {
    splitter?.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientX: 100, clientY: 100, bubbles: true }));
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 130, clientY: 100 }));
    window.dispatchEvent(new PointerEvent("pointerup", { clientX: 130, clientY: 100 }));
  });
  await unmount();

  const written = setItem.mock.calls.map(([k]) => String(k));
  expect(written).toEqual(["manying.workbench.panel.lib-w"]);
  for (const k of written) expect(UI_PREF_KEYS).toContain(k);
  expect(localStorage.length).toBe(1);
  expect(localStorage.getItem("manying.workbench.panel.lib-w")).toBe("254");
  for (const [k, v] of Object.entries({ ...localStorage })) {
    expect(String(v)).not.toMatch(/tracks|clips|"cardId"|voice\/01\.wav/);
    void k;
  }
});

test("C3 铁律一:界面语言切换只写语言键", async () => {
  useStore.getState().setProject(sample()); // 语言下拉在顶栏;空态没有顶栏
  await mount();
  const select = container.querySelector<HTMLSelectElement>("select.btn");
  expect(select).not.toBeNull();
  await act(async () => {
    if (select) select.value = "zh";
    select?.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(localStorage.getItem("manying.workbench.locale")).toBe("zh");
  expect(document.title).toBe("后期制作工作台");
  expect(setItem.mock.calls.map(([k]) => String(k))).toEqual(["manying.workbench.locale"]);
  await unmount();
});
