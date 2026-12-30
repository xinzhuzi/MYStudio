// @vitest-environment jsdom
// ComfyUI 画布工作室 tab 测试(09-09 0b):三态渲染(未装/就绪未跑/运行中 webview)。

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import vm from "node:vm";
import { ComfyCanvasStudio, buildCanvasFitScript, buildOverviewOpenScript, openRemotionStudioIntoCanvas } from "./ComfyCanvasStudio";
import type { WebviewElement } from "./comfy-canvas-open-workflow";
import { resetBridgeActionErrorReportForTests, resetBridgeActionResultRingForTests, startSidebarActionPolling } from "./comfy-canvas-bridge-actions";
import { createMockComfyEngineClient } from "@/components/panels/settings/comfy-engine/mock-comfy-engine-client";
import { prewarmComfyEngine, resetComfyEngineAutoStartStateForTests, useComfyEngineSettings } from "@/components/panels/settings/comfy-engine/useComfyEngineSettings";
import type { ComfyEngineClient, ComfyEngineStatus } from "@/components/panels/settings/comfy-engine/comfy-engine-contract";
import {
  createHttpComfyEngineClient,
  setComfySidecarLivenessProbeForTests,
  type BridgeAudioPanelState,
  type ComfyRemoteEngineStatus,
  type StoryboardsPushWithLastActions,
} from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import {
  notifyRemoteEngineChanged,
  resetRemoteEngineVersionForTests,
} from "@/lib/studio/engine-line/resolve-engine-base-url";
import { H3_PROMPT_EXTEND_DEFAULT } from "@/lib/comfyui/h3/h3-prompt-extender";
import * as overviewSync from "@/lib/comfyui/storyboard/storyboard-overview-sync";
import * as readers from "./storyboard-reader";

// 全量 vitest 并行负载下,本文件「多段 waitFor/findBy 轮询串联」的用例可超 vitest 默认
// 5000ms 用例预算(vitest 4 resolve.testTimeout ??= 5e3;vi.setConfig 写入 worker state
// config,与 testRunner.config 同一对象,经 runner.config.testTimeout 运行时读取生效)
// ——本文件用例预算给到 30s,各轮询等待的显式超时见下方各调用点。
vi.setConfig({ testTimeout: 30000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast: toasts }));

// open-shot-video 全链(09-14 单镜视频):两个 IO 面在 jsdom 里不可达,桩化——
// 全尺寸关键帧读取(b64)与工作流库导入(importFiles)
vi.mock("@/lib/comfyui/storyboard/storyboard-overview-sync", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, readStoryboardImageB64: vi.fn(async () => "ZnJhbWU=") };
});
const importFilesMock = vi.hoisted(() => vi.fn(async (files: Array<{ name: string }>) =>
  files.map((file) => ({ name: file.name, status: "imported" }))));
// 09-14 通用化:主线/H3 打开走仓库模板只读拉取(content),不再写库
const templateContentMock = vi.hoisted(() => vi.fn(async (id: string) => {
  if (String(id).includes("分镜工作流")) {
    return JSON.stringify({ last_node_id: 7, last_link_id: 6, nodes: [
      { id: 1, type: "MyStage", pos: [0, 60], properties: { "Node name for S&R": "MyStage" }, widgets_values: ["script", "剧本", "", ""], inputs: [], outputs: [{ name: "flow", type: "MY_FLOW", links: [], slot_index: 0 }] },
      { id: 2, type: "MyStage", pos: [840, 60], properties: { "Node name for S&R": "MyStage" }, widgets_values: ["scriptPlan", "导演规划", "", ""], inputs: [], outputs: [{ name: "flow", type: "MY_FLOW", links: [], slot_index: 0 }] },
      { id: 3, type: "MyStage", pos: [1680, 60], properties: { "Node name for S&R": "MyStage" }, widgets_values: ["storyboardTable", "分镜表", "", ""], inputs: [], outputs: [{ name: "flow", type: "MY_FLOW", links: [], slot_index: 0 }] },
      { id: 4, type: "MyStage", pos: [2520, 60], properties: { "Node name for S&R": "MyStage" }, widgets_values: ["storyboard", "分镜面板", "", ""], inputs: [], outputs: [{ name: "flow", type: "MY_FLOW", links: [], slot_index: 0 }] },
      { id: 5, type: "MyStage", pos: [3360, 60], properties: { "Node name for S&R": "MyStage" }, widgets_values: ["remotionProduction", "单镜视频生产", "", ""], inputs: [], outputs: [{ name: "flow", type: "MY_FLOW", links: [], slot_index: 0 }] },
      { id: 6, type: "MyStage", pos: [4200, 60], properties: { "Node name for S&R": "MyStage" }, widgets_values: ["workbench", "后期制作", "", ""], inputs: [], outputs: [{ name: "flow", type: "MY_FLOW", links: [], slot_index: 0 }] },
      { id: 7, type: "MyStage", pos: [5040, 60], properties: { "Node name for S&R": "MyStage" }, widgets_values: ["assets", "衍生资产", "", ""], inputs: [], outputs: [{ name: "flow", type: "MY_FLOW", links: [], slot_index: 0 }] },
    ], links: [], groups: [], config: {}, extra: {}, version: 0.4 });
  }
  throw new Error("not found");
}));
// 远端引擎接管(1102 S2 测试面):getRemoteEngine/probeEngineUrl 可控桩——
// 默认=sidecar 未跑(抛错→本机回落,与 jsdom 真实门禁行为等价,既有用例零变化);
// 远端用例按需覆写。probeEngineUrl 默认不可达(false)。
const remoteEngineMock = vi.hoisted(() => vi.fn(async (): Promise<ComfyRemoteEngineStatus> => {
  throw new Error("本地生图服务未运行");
}));
const probeEngineUrlMock = vi.hoisted(() => vi.fn(async (url?: string) => ({ ok: false, url: url ?? "" })));
vi.mock("@/lib/comfyui/comfy/comfy-sidecar-bridge", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    createHttpComfyWorkflowLibraryTransport: () => ({ importFiles: importFilesMock, content: templateContentMock }),
    getRemoteEngine: remoteEngineMock,
    probeEngineUrl: probeEngineUrlMock,
  };
});

// studio-store mock:autoOpen 注入路径(10-15 P2 后有/零分镜均注入——零分镜=
// 空表引导载荷);其余用例 autoOpenOverview 未开,注入仍跳过
const storeState = vi.hoisted(() => ({
  storyboards: [] as unknown[],
  novelChapters: [] as unknown[],
  scriptPlans: [] as unknown[],
  entityExtractions: [] as unknown[],
  productionTracks: [] as unknown[],
  activeChapterId: undefined as string | undefined, // D6 后章身份真源
  // resolveProductionEpisodeId 读 agentWorkData(缺字段会抛错被 tick 吞掉)
  agentWorkData: [] as unknown[],
}));
const studioListeners = vi.hoisted(() => new Set<(state: typeof storeState) => void>());
vi.mock("@/stores/studio/studio-store", () => ({
  useStudioStore: { getState: () => storeState, subscribe: (listener: (state: typeof storeState) => void) => {
    studioListeners.add(listener); return () => studioListeners.delete(listener);
  } },
}));
const projectState = vi.hoisted(() => ({ activeProjectId: "project-a" }));
const projectListeners = vi.hoisted(() => new Set<(state: { activeProjectId: string }) => void>());
vi.mock("@/stores/project/project-store", () => ({ useProjectStore: {
  getState: () => projectState,
  subscribe: (listener: (state: { activeProjectId: string }) => void) => { projectListeners.add(listener); return () => projectListeners.delete(listener); },
} }));
// P5a:editing store 面(Studio 会话身份取 editing 存盘 revision)
const editingState = vi.hoisted(() => ({
  editingProjects: {} as Record<string, { projectId?: string; revision?: number }>,
  currentEditingProjectIdByEpisode: {} as Record<string, string>,
}));
const rehydrateMock = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/stores/editing/editing-store", () => ({
  useEditingStore: {
    getState: () => editingState,
    persist: { rehydrate: rehydrateMock },
  },
}));
// 1201 台词通道役(12-01-dialogue-audio-architecture Task 4):画布直开入口接了派发门
// (缺英译→自动翻译,D7=无模型拒派)。jsdom 无 textCompletion,不桩则单镜入口用例必被
// 门拦;桩=翻译恒成功(合法 JSON、无中文),与批量入口 use-storyboard-h3-video-batch.test 同款。
vi.mock("@/components/panels/studio/image-workflow/h3-desc-en-runtime", () => ({
  defaultEnsureDeps: () => ({
    translate: async () => JSON.stringify({ videoDesc: "Stone bridge on a rainy night.", action: "Rain falls; ripples spread." }),
    persist: () => {},
  }),
}));

afterEach(() => {
  cleanup();
  // 09-29 自动启动共享态(module 级)跨用例隔离:上个用例的冷却/单例残留
  // 会让下个用例的挂载确保空跑
  resetComfyEngineAutoStartStateForTests();
  // 1207 R-F3:动作结果环是模块级的(所有画布挂载共用),跨用例留着——复位,免得断言「环空」的既例吃到上一用例的回执
  resetBridgeActionResultRingForTests();
  // 1207 R-F2:出错提示限频的两个模块级量同理——不复位,上个用例弹过的句子会压住下个用例的提示
  resetBridgeActionErrorReportForTests();
  delete (window as { comfyEngine?: ComfyEngineClient }).comfyEngine;
  delete window.remotionQueue;
  vi.clearAllMocks();
  vi.restoreAllMocks();
  // 1102 S2:远端桩回默认(sidecar 未跑→本机回落;探活不可达)+通知面版本清零
  remoteEngineMock.mockImplementation(async () => {
    throw new Error("本地生图服务未运行");
  });
  probeEngineUrlMock.mockImplementation(async (url?: string) => ({ ok: false, url: url ?? "" }));
  resetRemoteEngineVersionForTests();
  storeState.storyboards = [];
  storeState.novelChapters = [];
  storeState.activeChapterId = undefined; // D6 后章身份真源=activeChapterId(夹具同步建模)
  storeState.scriptPlans = [];
  storeState.entityExtractions = [];
  storeState.productionTracks = [];
  storeState.activeChapterId = undefined;
  projectState.activeProjectId = "project-a";
  projectListeners.clear();
  studioListeners.clear();
});

function stubClient(status: Partial<ComfyEngineStatus>): ComfyEngineClient {
  const base = createMockComfyEngineClient({ initialStatus: status });
  return base;
}

/** 截住指定间隔(毫秒)的 window.setInterval:回调攒进返回数组由用例手动打,真定时器不排。
 *  缺省只截 5000(画布 5 秒 tick);1203 起动作消费是快轮询(1203 定 500ms,1214 预看成片首开提速收到 100ms),
 *  要手动打它的用例传 100——传旧值 500 截不到,真 100ms 定时器会漏进来。 */
function captureActionPolls(...intervals: number[]): Array<() => void> {
  const wanted = intervals.length > 0 ? intervals : [5000];
  const polls: Array<() => void> = [];
  const setInterval = window.setInterval.bind(window);
  vi.spyOn(window, "setInterval").mockImplementation((handler, timeout, ...args) => {
    if (wanted.includes(timeout as number) && typeof handler === "function") {
      polls.push(() => handler(...args));
      return 123456 as unknown as ReturnType<typeof window.setInterval>;
    }
    return setInterval(handler, timeout, ...args) as unknown as ReturnType<typeof window.setInterval>;
  });
  return polls;
}

// 1203 再开耗时:动作消费快轮询用例走假时钟(vi.useFakeTimers,不自动走时=推进多少毫秒由用例定)。
// 假钟下 waitFor 的计时器不会自己走,这类用例一律不用 waitFor:挂载与首轮消费是纯 promise 链,
// drain(每轮经真实宏任务让微任务排空)后即可断言。
async function advanceFakeTimers(ms: number): Promise<void> {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
async function drainFakeTimers(rounds = 4): Promise<void> {
  for (let round = 0; round < rounds; round += 1) await advanceFakeTimers(0);
}

// 1221/1222 加固:webview 一挂出来就带着最终地址出现在 DOM 里,但「src 变更 → 重新武装装载覆盖层」那个
// 效果是这次挂载提交之后的被动效应,要等后面的事件循环才跑;waitFor 把用例的继续执行排在 0ms 定时器里,
// 慢 runner 上两轮循环之间隔过 1ms 以上时定时器先到——用例先派发 did-stop-loading、先撤层,随后才跑的
// 被动效应把覆盖层重新武装,再等 10 秒也等不到撤层(1222 版本号提交的 main 质量门红过「评审必改 1」例;
// 本机把「定时器先于被动效应」的顺序钉死后同一处必红)。所以拿到 webview 先确认地址已是最终地址,再用
// 几轮 async act 把挂载的被动效应排空,然后才派发加载事件。
async function settleCanvasMount(wv: HTMLElement): Promise<void> {
  await waitFor(() => expect(wv.getAttribute("src")).toMatch(/^https?:\/\//), { timeout: 10000 });
  for (let round = 0; round < 3; round += 1) await act(async () => {});
}

describe("ComfyCanvasStudio(辅助面板第六 tab)", () => {
  it("pushes origin for explicit project binding even with no storyboards", async () => {
    const push = vi.fn(async () => true);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: false, port: 17001 }),
      pushBridgeStoryboards: push,
    };
    render(<ComfyCanvasStudio />);
    // 1202 第三期 T2 施工时对齐:组件自 7d21949f6(1128 R4 反馈体系)起恒传第 5 参
    // lastActions(动作结果环,空环=[])——本断言此前停在 4 参=既存红,随实现补齐
    await waitFor(() => expect(push).toHaveBeenCalledWith([], "episode-1", [], "project-a", []), { timeout: 10000 });
  });
  it("状态查询不到=「确认中」,绝不误报未安装/渲染安装按钮(09-10 实弹根修)", async () => {
    const client = stubClient({ installed: true, state: "ready", serviceRunning: false, port: 17001 });
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...client,
      getEngineStatus: vi.fn(async () => {
        throw new Error("本地生图服务未运行");
      }),
    };
    render(<ComfyCanvasStudio />);
    expect(await screen.findByText(/正在确认引擎状态/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "安装引擎" })).toBeNull();
    expect(screen.queryByText(/还没安装 ComfyUI 引擎/)).toBeNull();
  });

  it("引擎未安装:占位引导+手动安装按钮(绝不自动)", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({ installed: false, state: "not-installed" });
    render(<ComfyCanvasStudio />);
    const installButton = await screen.findByRole("button", { name: "安装引擎" }, { timeout: 10000 });
    expect(installButton).toBeTruthy();
  });

  it("双画布启动时共用 800ms 状态轮询,不被先挂的 5000ms 锁住,就绪后恢复慢拍", async () => {
    // 保鲜链另有 5 秒一次的引擎探测,不计入状态轮询。
    vi.spyOn(overviewSync, "syncStoryboardOverviewToLibrary").mockResolvedValue(false);
    vi.useFakeTimers();
    const intervals = vi.fn(window.setInterval);
    vi.stubGlobal("setInterval", intervals);
    let finish = () => {};
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    try {
      const base = stubClient({ installed: true, state: "ready", serviceRunning: false, port: 17123 });
      const getEngineStatus = vi.fn(base.getEngineStatus);
      const startEngine = vi.fn(async () => { await pending; return { accepted: true }; });
      const client = { ...base, getEngineStatus, startEngine };
      (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = client;
      const slow = renderHook(() => useComfyEngineSettings({ client, statusPollIntervalMs: 5000 }));
      await drainFakeTimers();
      remoteEngineMock.mockResolvedValue({ source: "managed", url: null, effective: "http://127.0.0.1:17123" });
      const warming = prewarmComfyEngine();
      await drainFakeTimers();
      expect(startEngine).toHaveBeenCalledTimes(1);
      const first = render(<ComfyCanvasStudio autoOpenOverview myScope="workflow" />);
      await drainFakeTimers();
      const second = render(<ComfyCanvasStudio myScope="workflow" />);
      await drainFakeTimers();
      expect(startEngine).toHaveBeenCalledTimes(1);
      getEngineStatus.mockClear();
      await advanceFakeTimers(799);
      expect(getEngineStatus).not.toHaveBeenCalled();
      await advanceFakeTimers(1);
      expect(getEngineStatus).toHaveBeenCalledTimes(3);
      expect(intervals.mock.calls.filter(([, ms]) => ms === 800)).toHaveLength(1);
      await base.startEngine(); // 状态先就绪,启动 job 的回执还在路上
      await advanceFakeTimers(800);
      expect(first.container.querySelector("webview")).toBeTruthy();
      expect(second.container.querySelector("webview")).toBeTruthy();
      getEngineStatus.mockClear();
      await advanceFakeTimers(4999);
      expect(getEngineStatus).not.toHaveBeenCalled();
      await advanceFakeTimers(1);
      expect(getEngineStatus).toHaveBeenCalledTimes(3);
      await act(async () => { finish(); await warming; });
      first.unmount();
      second.unmount();
      slow.unmount();
      getEngineStatus.mockClear();
      await advanceFakeTimers(5000);
      expect(getEngineStatus).not.toHaveBeenCalled();
    } finally {
      cleanup();
      finish();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("点击预热和挂载共用失败后的 30 秒冷却,不弹提示", async () => {
    vi.useFakeTimers();
    try {
      remoteEngineMock.mockResolvedValue({ source: "managed", url: null, effective: "http://127.0.0.1:17123" });
      const base = stubClient({ installed: true, state: "ready", serviceRunning: false, port: 17123 });
      const startEngine = vi.fn(async () => ({ accepted: false }));
      const client = { ...base, startEngine };
      (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = client;
      await Promise.all([prewarmComfyEngine(), prewarmComfyEngine()]);
      const settings = renderHook(() => useComfyEngineSettings({ client }));
      await advanceFakeTimers(29_999);
      await act(async () => { await settings.result.current.ensureServiceRunning(); });
      await prewarmComfyEngine();
      expect(startEngine).toHaveBeenCalledTimes(1);
      await advanceFakeTimers(1);
      await prewarmComfyEngine();
      expect(startEngine).toHaveBeenCalledTimes(2);
      expect(toasts.error).not.toHaveBeenCalled();
      expect(toasts.success).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("点击预热:地址未知、远端生效、未装或已在跑时不启动;缺端口仍不算在跑", async () => {
    const base = stubClient({ installed: true, state: "ready", serviceRunning: false, port: 17123 });
    const status = await base.getEngineStatus();
    const getEngineStatus = vi.fn(base.getEngineStatus);
    const startEngine = vi.fn(base.startEngine);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = { ...base, getEngineStatus, startEngine };
    await prewarmComfyEngine(); // 地址探测默认拒绝
    const remote = "http://192.0.2.10:17000";
    remoteEngineMock.mockResolvedValue({ source: "settings", url: remote, effective: remote });
    await prewarmComfyEngine();
    remoteEngineMock.mockResolvedValue({ source: "managed", url: null, effective: "http://127.0.0.1:17123" });
    getEngineStatus.mockResolvedValueOnce({ ...status, installed: false, state: "not-installed" });
    await prewarmComfyEngine();
    getEngineStatus.mockResolvedValueOnce({ ...status, serviceRunning: true });
    await prewarmComfyEngine();
    expect(startEngine).not.toHaveBeenCalled();
    getEngineStatus.mockResolvedValueOnce({ ...status, serviceRunning: true, port: null });
    await prewarmComfyEngine();
    expect(startEngine).toHaveBeenCalledTimes(1);
  });

  it("点击预热撞上侧车自愈,等待期间手停后绝不补发或因冷却到期重启", async () => {
    vi.useFakeTimers();
    try {
      remoteEngineMock.mockResolvedValue({ source: "managed", url: null, effective: "http://127.0.0.1:17123" });
      const base = stubClient({ installed: true, state: "ready", serviceRunning: false, port: 17123 });
      const startEngine = vi.fn(base.startEngine).mockRejectedValueOnce(new Error("本地生图服务未运行"));
      const client = { ...base, startEngine };
      (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = client;
      const settings = renderHook(() => useComfyEngineSettings({ client }));
      const warming = prewarmComfyEngine();
      await drainFakeTimers();
      expect(startEngine).toHaveBeenCalledTimes(1);
      await act(async () => { await settings.result.current.stopService(); });
      await advanceFakeTimers(35_000);
      await warming;
      await prewarmComfyEngine();
      expect(startEngine).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("远端配置晚于本机状态返回时,画布不能抢先启动本机", async () => {
    let resolveRemote = () => {};
    const pending = new Promise<void>((resolve) => { resolveRemote = resolve; });
    const remote = "http://192.0.2.10:17000";
    remoteEngineMock.mockImplementation(async () => {
      await pending;
      return { source: "settings", url: remote, effective: remote };
    });
    const base = stubClient({ installed: true, state: "ready", serviceRunning: false, port: 17123 });
    const startEngine = vi.fn(base.startEngine);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = { ...base, startEngine };
    render(<ComfyCanvasStudio />);
    await act(async () => undefined);
    await act(async () => { resolveRemote(); });
    expect(probeEngineUrlMock).toHaveBeenCalledWith(remote);
    expect(startEngine).not.toHaveBeenCalled();
  });

  it("引擎就绪未跑:进视图即静默自动启动(09-29 打开视图即确保就绪),零 toast 一发", async () => {
    const base = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: false,
      port: 17123,
    });
    const startEngine = vi.fn(async () => base.startEngine());
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = { ...base, startEngine };
    render(<ComfyCanvasStudio />);
    // 静默链:挂载探测到就绪未跑 → 自动 ensure → POST start 恰一发 → 状态翻
    // running → webview 就位(全程无成功 toast,不打断用户)
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    expect(startEngine).toHaveBeenCalledTimes(1);
    expect(toasts.success).not.toHaveBeenCalledWith("ComfyUI 引擎服务已启动");
  });

  it("引擎已在跑:进视图零 startEngine(幂等,已 running 秒回不重发)", async () => {
    const base = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    const startEngine = vi.fn(async () => base.startEngine());
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = { ...base, startEngine };
    render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    await act(async () => undefined);
    expect(startEngine).not.toHaveBeenCalled();
  });

  it("画布周期轮询(0930):引擎中途死→轮询翻假→静默 ensure 自动复活→webview 重连", async () => {
    const polls = captureActionPolls();
    const base = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    let alive = true;
    let starts = 0;
    const startEngine = vi.fn(async () => {
      starts += 1;
      alive = true; // 复活动作把引擎拉回
      return base.startEngine();
    });
    const client = {
      ...base,
      startEngine,
      getEngineStatus: async () => {
        const snapshot = await base.getEngineStatus();
        return {
          ...snapshot,
          serviceRunning: alive && snapshot.serviceRunning,
          port: alive && snapshot.serviceRunning ? snapshot.port : null,
        };
      },
    };
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = client;
    render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    // 引擎中途死(非用户停止:stopEngine 未被调,手动停止闩未落)
    alive = false;
    await act(async () => {
      polls.forEach((poll) => poll());
    });
    // 轮询翻假 → 挂载确保 effect 谓词重评 → 静默 ensure 复活(恰一发,零 toast)
    await waitFor(() => expect(starts).toBe(1), { timeout: 10000 });
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    expect(toasts.success).not.toHaveBeenCalledWith("ComfyUI 引擎服务已启动");
    // 后续拍不再重发(30s 失败/成功冷却 + running 谓词)
    await act(async () => {
      polls.forEach((poll) => poll());
    });
    await act(async () => {
      polls.forEach((poll) => poll());
    });
    expect(starts).toBe(1);
  });

  it("画布周期轮询(0930):设置页显式停止(共享 module 闩)后画布只观测不拉起", async () => {
    const polls = captureActionPolls();
    const base = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    const startEngine = vi.fn(async () => base.startEngine());
    const client = { ...base, startEngine };
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = client;
    render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    // 设置页实例(同渲染进程,hook module 态共享)执行用户显式停止 → 落闩
    const settings = renderHook(() => useComfyEngineSettings({ client }));
    await act(async () => {
      await settings.result.current.stopService();
    });
    // 画布轮询照刷(只观测):翻假落「已就绪」面板,手动启动按钮在场
    await act(async () => {
      polls.forEach((poll) => poll());
    });
    expect(await screen.findByText("ComfyUI 已就绪", undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByRole("button", { name: "启动 ComfyUI" })).toBeTruthy();
    // 多拍轮询穿过:绝不自动拉起(闩不过期,ensure 让路)
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        polls.forEach((poll) => poll());
      });
    }
    expect(startEngine).not.toHaveBeenCalled();
  });

  it("画布周期轮询(0930):手动启动成功解闩后,引擎再死→自动复活恢复", async () => {
    const polls = captureActionPolls();
    const base = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    let alive = true;
    let starts = 0;
    const startEngine = vi.fn(async () => {
      starts += 1;
      alive = true;
      return base.startEngine();
    });
    const client = {
      ...base,
      startEngine,
      getEngineStatus: async () => {
        const snapshot = await base.getEngineStatus();
        return {
          ...snapshot,
          serviceRunning: alive && snapshot.serviceRunning,
          port: alive && snapshot.serviceRunning ? snapshot.port : null,
        };
      },
    };
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = client;
    render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    // 用户显式停止 → 落闩 → 画布翻假只观测
    const settings = renderHook(() => useComfyEngineSettings({ client }));
    await act(async () => {
      await settings.result.current.stopService();
    });
    await act(async () => {
      polls.forEach((poll) => poll());
    });
    await waitFor(() => expect(screen.getByText("ComfyUI 已就绪")).toBeTruthy(), { timeout: 10000 });
    expect(starts).toBe(0);
    // 手动启动成功 → 解闩 + 引擎回跑 → 画布回 webview
    await act(async () => {
      await settings.result.current.startService();
    });
    await act(async () => {
      polls.forEach((poll) => poll());
    });
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    expect(starts).toBe(1); // 只有手动那一发
    // 引擎再次中途死:闩已解,自动 ensure 恢复
    alive = false;
    await act(async () => {
      polls.forEach((poll) => poll());
    });
    await waitFor(() => expect(starts).toBe(2), { timeout: 10000 });
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
  });

  it("画布卸载即清状态轮询定时器(0930:不留驻留)", async () => {
    const polls = captureActionPolls();
    const base = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    let statusCalls = 0;
    const client = {
      ...base,
      getEngineStatus: async () => {
        statusCalls += 1;
        return base.getEngineStatus();
      },
    };
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = client;
    const mounted = render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    mounted.unmount();
    const settled = statusCalls;
    // 驱动卸载前抓到的同一定时器回调:画布 tick 已注销 → 零新状态请求
    await act(async () => {
      polls.forEach((poll) => poll());
    });
    expect(statusCalls).toBe(settled);
  });

  it("myScope=模块分野标记进 webview URL(09-11:侧栏按模块分工)", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    const { rerender } = render(<ComfyCanvasStudio myScope="models" />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("src"))
      .toBe("http://127.0.0.1:17001/?myScope=models");
    // 09-22 端口无关 scope 通道:UA 尾缀随模块标记(URL 参数会被 SPA 改写
    // 丢弃、localStorage 按引擎端口 origin 隔离,端口漂移后两者皆失效)
    expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("useragent"))
      .toContain("myScope=models");
    // 换回工作流模块标记:src 与 UA 尾缀同步换值
    rerender(<ComfyCanvasStudio myScope="workflow" />);
    expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("src"))
      .toBe("http://127.0.0.1:17001/?myScope=workflow");
    expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("useragent"))
      .toContain("myScope=workflow");
  });

  it("1105 D3:webview 冷载全程有装载覆盖层,ComfyUI 根节点渲染确认后撤(不再白屏假死)", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    // 冷载窗口:覆盖层在场并带预期管理(20-30s 冷启告知)
    expect(document.querySelector("[data-comfy-canvas-loading]")).toBeTruthy();
    expect(screen.getByText(/正在加载 ComfyUI 界面/)).toBeTruthy();
    expect(screen.getByText(/20-30 秒/)).toBeTruthy();
    // did-stop-loading + 根节点探针回 true(#comfy-ui 已渲染)→ 覆盖层撤
    const wv = document.querySelector("[data-comfy-canvas-webview]") as HTMLElement & {
      executeJavaScript?: (code: string) => Promise<unknown>;
    };
    wv.executeJavaScript = vi.fn(async () => true);
    await settleCanvasMount(wv);
    act(() => {
      wv.dispatchEvent(new Event("did-stop-loading"));
    });
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-loading]")).toBeNull(),
      { timeout: 10000 },
    );
    // webview 本体不受覆盖层生命周期影响
    expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy();
  });

  it("1210 P5:加载遮罩只跟主文档的加载走——撤层后再派发 did-start-loading,主框架不在加载(工作台页是 webview 里的 iframe)不重新置遮罩;主框架在加载才置", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    const wv = document.querySelector("[data-comfy-canvas-webview]") as WebviewElement;
    wv.executeJavaScript = vi.fn(async () => true);
    await settleCanvasMount(wv);
    // 先撤层(同上一例:did-stop-loading + 根节点探针回 true)
    act(() => {
      wv.dispatchEvent(new Event("did-stop-loading"));
    });
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-loading]")).toBeNull(),
      { timeout: 10000 },
    );
    // ① 子帧加载:主框架不在加载 → 遮罩不出现(多等一拍宏任务再断言,免得空过)
    let mainFrameLoading = false;
    wv.isLoadingMainFrame = () => mainFrameLoading;
    await act(async () => {
      wv.dispatchEvent(new Event("did-start-loading"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.querySelector("[data-comfy-canvas-loading]")).toBeNull();
    // ② 主文档加载:主框架在加载 → 遮罩出现
    mainFrameLoading = true;
    await act(async () => {
      wv.dispatchEvent(new Event("did-start-loading"));
    });
    expect(document.querySelector("[data-comfy-canvas-loading]")).toBeTruthy();
  });

  it("1210 P5(评审必改 1):自动复活换 key 重挂后,新 webview 的首个 did-start-loading 到达时问主框架的同步方法会抛错(客体还没挂上)→ 按主文档在加载处理:遮罩照起、无未捕获错", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    render(<ComfyCanvasStudio />);
    const first = await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as WebviewElement | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 });
    first.executeJavaScript = vi.fn(async () => true);
    await settleCanvasMount(first);
    // 界面已就绪 → 撤层(同冷载例:did-stop-loading + 根节点探针回 true)
    act(() => {
      first.dispatchEvent(new Event("did-stop-loading"));
    });
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-loading]")).toBeNull(),
      { timeout: 10000 },
    );
    // guest 崩溃 → 换 key 重挂。src 没变,重新武装遮罩的那个 effect 不重跑——重载期遮罩只能靠
    // did-start-loading 回调置起(回调一抛,重载那几秒就没有遮罩)
    act(() => {
      first.dispatchEvent(new Event("crashed"));
    });
    const second = await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as WebviewElement | null;
      if (!el || el === first) throw new Error("webview 未换新");
      return el;
    }, { timeout: 10000 });
    expect(document.querySelector("[data-comfy-canvas-loading]")).toBeNull();
    // Electron:客体挂上之前(dom-ready 前)webview 的同步方法先走 getWebContentsId() 即抛
    const notAttached = "The WebView must be attached to the DOM and the dom-ready event emitted before this method can be called.";
    second.isLoadingMainFrame = () => { throw new Error(notAttached); };
    const windowErrors: string[] = [];
    const onWindowError = (event: ErrorEvent) => {
      windowErrors.push(event.error instanceof Error ? event.error.message : event.message);
    };
    window.addEventListener("error", onWindowError);
    try {
      act(() => {
        second.dispatchEvent(new Event("did-start-loading"));
      });
    } finally {
      window.removeEventListener("error", onWindowError);
    }
    expect(windowErrors).toEqual([]);
    expect(document.querySelector("[data-comfy-canvas-loading]")).toBeTruthy();
  });

  it.each(["reload", "replace", "unmount"] as const)(
    "stops probing the previous webview load on %s",
    async (reason) => {
      (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
        installed: true, state: "ready", serviceRunning: true, port: 17001,
      });
      const { unmount } = render(<ComfyCanvasStudio />);
      const webview = await waitFor(() => {
        const node = document.querySelector<WebviewElement>("[data-comfy-canvas-webview]");
        if (!node) throw new Error("Canvas webview has not mounted");
        return node;
      });
      // 主线 1210 P5:遮罩只跟主文档的加载走,这里把主框架标成「在加载」
      webview.isLoadingMainFrame = () => true;
      const probe = vi.fn(async (_script: string) => false);
      webview.executeJavaScript = probe;
      vi.useFakeTimers();
      try {
        await act(async () => fireEvent(webview, new Event("did-stop-loading")));
        expect(probe).toHaveBeenCalledTimes(1);
        if (reason === "reload") {
          fireEvent(webview, new Event("did-start-loading"));
          fireEvent(webview, new Event("did-start-loading"));
        } else if (reason === "replace") {
          fireEvent(webview, new Event("crashed"));
          expect(document.querySelector("[data-comfy-canvas-webview]")).not.toBe(webview);
        } else {
          unmount();
        }
        await advanceFakeTimers(1500);
        expect(probe).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("does not hide the new loading overlay when a previous document probe resolves", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true, state: "ready", serviceRunning: true, port: 17001,
    });
    render(<ComfyCanvasStudio />);
    const webview = await waitFor(() => {
      const node = document.querySelector<WebviewElement>("[data-comfy-canvas-webview]");
      if (!node) throw new Error("Canvas webview has not mounted");
      return node;
    });
    await settleCanvasMount(webview);
    // 主线 1210 P5:遮罩只跟主文档的加载走,这里把主框架标成「在加载」
    webview.isLoadingMainFrame = () => true;
    let resolvePrevious!: (ready: boolean) => void;
    webview.executeJavaScript = () => new Promise<boolean>((resolve) => { resolvePrevious = resolve; });
    fireEvent(webview, new Event("did-stop-loading"));
    fireEvent(webview, new Event("did-start-loading"));
    await act(async () => { resolvePrevious(true); });
    expect(document.querySelector("[data-comfy-canvas-loading]")).toBeTruthy();
    webview.executeJavaScript = async () => true;
    await act(async () => fireEvent(webview, new Event("did-stop-loading")));
    expect(document.querySelector("[data-comfy-canvas-loading]")).toBeNull();
  });

  it("keeps the current document probe when only a child frame starts loading", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true, state: "ready", serviceRunning: true, port: 17001,
    });
    render(<ComfyCanvasStudio />);
    const webview = await waitFor(() => {
      const node = document.querySelector<WebviewElement>("[data-comfy-canvas-webview]");
      if (!node) throw new Error("Canvas webview has not mounted");
      return node;
    });
    await settleCanvasMount(webview);
    let resolveCurrent!: (ready: boolean) => void;
    webview.executeJavaScript = () => new Promise<boolean>((resolve) => { resolveCurrent = resolve; });
    fireEvent(webview, new Event("did-stop-loading"));
    // 并入的工作台页是 webview 里的 iframe:它加载也发 did-start-loading,但主框架不在加载
    webview.isLoadingMainFrame = () => false;
    fireEvent(webview, new Event("did-start-loading"));
    await act(async () => { resolveCurrent(true); });
    expect(document.querySelector("[data-comfy-canvas-loading]")).toBeNull();
  });


  it("模块分离会话隔离(09-12):models 域 webview 独立 partition,workflow 域不设", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    const { rerender } = render(<ComfyCanvasStudio myScope="models" />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    const webview = document.querySelector("[data-comfy-canvas-webview]")!;
    // 独立持久会话:ComfyUI 的 localStorage(activePath+草稿)顶签恢复不再串工作流模块
    expect(webview.getAttribute("partition")).toBe("persist:my-comfy-models");
    rerender(<ComfyCanvasStudio myScope="workflow" />);
    expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("partition")).toBeNull();
  });

  it("无 scope(默认会话)不设 UA 尾缀(09-22:外部直访语义不变)", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("useragent")).toBeNull();
  });

  it("引擎运行中:webview 指向 127.0.0.1 引擎端口", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    const webview = document.querySelector("[data-comfy-canvas-webview]")!;
    expect(webview.getAttribute("src")).toBe("http://127.0.0.1:17001/");
    // 09-10 用户裁定(二轮):状态条连同按钮整块退役——live 区零按钮零文案,画布即全部
    const live = document.querySelector("[data-comfy-canvas-live]")!;
    expect(live.textContent).toBe("");
    expect(live.querySelector("button")).toBeNull();
    expect(document.querySelector("[data-comfy-canvas-overlay]")).toBeNull();
  });

  it("dom-ready 注入主题选中色(压过 xterm vendor 泄漏的默认黄;09-10 实弹)", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17003,
    });
    render(<ComfyCanvasStudio />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as
        (HTMLElement & { insertCSS?: (css: string) => Promise<string> }) | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    const injected: string[] = [];
    const scripts: string[] = [];
    webview.insertCSS = (css: string) => {
      injected.push(css);
      return Promise.resolve("id");
    };
    expect(injected).toHaveLength(0); // 无挂载即调(P1:Electron 同步 throw 白屏)
    webview.dispatchEvent(new Event("dom-ready"));
    expect(injected).toHaveLength(1); // 记录器视角:首笔来自事件
    webview.dispatchEvent(new Event("did-finish-load"));
    expect(injected).toHaveLength(2); // 双事件兜底各一发,同规则无害
    expect(injected[0]).toContain("::selection");
    expect(injected[0]).toContain("hsl(212 100% 48% / 0.28)");
    expect(injected[0]).toContain("color:inherit");
    expect(scripts).toHaveLength(0);
  });

  it("dom-ready 同步注入 Sign in 遮蔽脚本(云端收编;CSP 断网外的皮面收口)", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17004,
    });
    render(<ComfyCanvasStudio />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as
        (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    const scripts: string[] = [];
    webview.executeJavaScript = (code: string) => {
      scripts.push(code);
      return Promise.resolve(undefined);
    };
    webview.dispatchEvent(new Event("dom-ready"));
    // 注入顺序:登录遮蔽 → 画布满幅矫正(09-11) →(workflow 时)藏库入口 →(autoOpen 时)总览打开
    // 本用例默认 local 模块:只注 2 段
    expect(scripts).toHaveLength(2);
    const script = scripts[0];
    // 真源=my_login_cloak.js(二轮精确化:按钮整文案精确命中+卡片锚
    // 向上找;不扫容器/不碰 title/aria/弹窗——Comfy 设置页零接触)
    expect(script).toContain("myLoginCloak");
    expect(script).toContain('"登录 / 注册"');
    expect(script).toContain('"登录您的账户"');
    expect(script).toContain('button, a, [role="button"]');
    expect(script).toContain("MutationObserver");
    expect(script).toContain('display", "none", "important');
    expect(script).toContain("__mySignInCloak");
    expect(script).not.toContain("p, span, div"); // 宽扫描面=事故源,禁回归
    webview.dispatchEvent(new Event("did-finish-load"));
    expect(scripts).toHaveLength(4); // 双事件兜底同款节律(每发 2 脚本:遮蔽+满幅矫正)
  });

  it("制作动作通道:轮询到侧栏提交即分发宿主批量钩子并 ack(09-11 收口)", async () => {
    const calls: string[] = [];
    // 1203 快轮询复核:真 sidecar ack 即删项——夹具照此,ack 后列表回空。此前夹具恒回这 5 项,
    // 5 秒一拍时无碍;改快轮询(1203 定 500ms,1214 起 100ms)一拍后每拍都会再 ack:5 一次,把 calls 的精确断言冲掉。
    let queued = true;
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        queued
          ? { cursor: 0, queueId: "dispatch", items: [
              { id: 1, kind: "generate-images", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 2, kind: "generate-videos", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 3, kind: "generate-director-plan", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 4, kind: "generate-storyboard-table", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 5, kind: "rebuild-workbench-tracks", originProjectId: "project-a", originEpisodeId: "episode-1" },
            ] }
          : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async (upTo: number) => {
        calls.push(`ack:${upTo}`);
        queued = false;
        return 2;
      }),
    } as ComfyEngineClient;
    const onGenerateImages = vi.fn(() => calls.push("dispatch:generate-images"));
    const onGenerateVideos = vi.fn(() => calls.push("dispatch:generate-videos"));
    const onGenerateDirectorPlan = vi.fn(() => calls.push("dispatch:generate-director-plan"));
    const onGenerateStoryboardTable = vi.fn(() => calls.push("dispatch:generate-storyboard-table"));
    const onRebuildWorkbenchTracks = vi.fn(() => calls.push("dispatch:rebuild-workbench-tracks"));
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages, onGenerateVideos, onGenerateDirectorPlan, onGenerateStoryboardTable, onRebuildWorkbenchTracks }} />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as
        (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(calls).toEqual([
      "dispatch:generate-images",
      "dispatch:generate-videos",
      "dispatch:generate-director-plan",
      "dispatch:generate-storyboard-table",
      "dispatch:rebuild-workbench-tracks",
      "ack:5",
    ]), { timeout: 10000 });
    expect(onGenerateImages).toHaveBeenCalledTimes(1);
    expect(onGenerateVideos).toHaveBeenCalledTimes(1);
  });

  it("WP-5:生图动作经桥派发并透传补充要求,不弹指令提示", async () => {
    captureActionPolls(100, 5000);
    const note = "保持人物服饰与上一镜一致";
    const onGenerateImages = vi.fn();
    const onGenerateImagesForce = vi.fn();
    const ack = vi.fn(async () => 2);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0
          ? { cursor: 0, queueId: "wp5-no-command-toast", items: [
              { id: 1, kind: "generate-images", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 2, kind: "generate-images-force", note, originProjectId: "project-a", originEpisodeId: "episode-1" },
            ] }
          : { cursor, items: [] }),
      ackBridgeActions: ack,
    } as ComfyEngineClient;
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages, onGenerateImagesForce, onGenerateVideos: vi.fn() }} />);
    await waitFor(() => expect(ack).toHaveBeenCalledTimes(1), { timeout: 10000 });
    expect(onGenerateImages).toHaveBeenCalledExactlyOnceWith("");
    expect(onGenerateImagesForce).toHaveBeenCalledExactlyOnceWith(note);
    expect(toasts.info).not.toHaveBeenCalledWith(expect.stringContaining("指令"));
  });

  it("WP-5:撤指令提示不影响 workbench-open 被拒的错误提示", async () => {
    captureActionPolls(100, 5000);
    const note = "c".repeat(32);
    const bridgeAction = vi.fn(async () => ({ ok: false, message: "素材文件不存在,工作台无法打开" }));
    (window as unknown as { electronAPI?: unknown }).electronAPI = { comfyWorkbench: { bridgeAction } };
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0
          ? { cursor: 0, queueId: "wp5-open-error", items: [
              { id: 1, kind: "workbench-open", note, originProjectId: "project-a", originEpisodeId: "episode-1" },
            ] }
          : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async () => 1),
    } as ComfyEngineClient;
    try {
      render(<ComfyCanvasStudio />);
      await waitFor(() => expect(toasts.error).toHaveBeenCalledWith("工作台未能打开:原因见工作台内说明"), { timeout: 10000 });
      expect(bridgeAction).toHaveBeenCalledExactlyOnceWith({
        kind: "workbench-open", note, originProjectId: "project-a", originEpisodeId: "episode-1",
      });
    } finally {
      delete (window as { electronAPI?: unknown }).electronAPI;
    }
  });

  it.each(["null", "rejection"])("ack %s 重试不重复派发付费动作", async (failure) => {
    // 1203 快轮询复核:ack 重试由快轮询驱动——连它一并截住手动打(真定时器不排),
    // 否则真 100ms 一拍(1203 定 500ms,1214 起 100ms)会抢在「恰 1 次」断言窗口之外,慢机器上必串成 2 次。
    const polls = captureActionPolls(100, 5000);
    const action = { id: 11, kind: "generate-director-plan", originProjectId: "project-a", originEpisodeId: "episode-1" };
    const ack = vi.fn(async () => {
      if (failure === "rejection") throw new Error("connection lost");
      return null;
    });
    const generate = vi.fn();
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor) => ({ cursor, queueId: `retry-${failure}`, items: [action] })),
      ackBridgeActions: ack,
    };
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(), onGenerateDirectorPlan: generate }} />);
    await waitFor(() => expect(ack).toHaveBeenCalledTimes(1), { timeout: 10000 });
    await act(async () => { polls.forEach((poll) => poll()); });
    await waitFor(() => expect(ack).toHaveBeenCalledTimes(2), { timeout: 10000 });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("面板迁移动作(1120 分镜面板退役):force/H3 发车/章流水线等新 kind 分发宿主回调", async () => {
    const calls: string[] = [];
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0
          ? { cursor: 0, queueId: "panel-migration", items: [
              { id: 1, kind: "generate-images-force", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 2, kind: "h3-start", note: "480p", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 3, kind: "chapter-pipeline-start", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 4, kind: "generate-images-stop", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 5, kind: "h3-stop", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 6, kind: "auto-bind-assets", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 7, kind: "daoyan-import", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 8, kind: "open-final-video", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 9, kind: "h3-import-orphans", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 10, kind: "h3-archive-backfill", originProjectId: "project-a", originEpisodeId: "episode-1" },
            ] }
          : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async () => 10),
    } as ComfyEngineClient;
    const handlers = {
      onGenerateImagesForce: vi.fn(() => calls.push("generate-images-force")),
      onH3Start: vi.fn((tier: string) => calls.push(`h3-start:${tier}`)),
      onChapterPipelineStart: vi.fn(() => calls.push("chapter-pipeline-start")),
      onGenerateImagesStop: vi.fn(() => calls.push("generate-images-stop")),
      onH3Stop: vi.fn(() => calls.push("h3-stop")),
      onAutoBindAssets: vi.fn(() => calls.push("auto-bind-assets")),
      onDaoyanImport: vi.fn(() => calls.push("daoyan-import")),
      onOpenFinalVideo: vi.fn(() => calls.push("open-final-video")),
      onH3ImportOrphans: vi.fn(() => calls.push("h3-import-orphans")),
      onH3ArchiveBackfill: vi.fn(() => calls.push("h3-archive-backfill")),
    };
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(), ...handlers }} />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as
        (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(calls).toEqual([
      "generate-images-force",
      "h3-start:480p",
      "chapter-pipeline-start",
      "generate-images-stop",
      "h3-stop",
      "auto-bind-assets",
      "daoyan-import",
      "open-final-video",
      "h3-import-orphans",
      "h3-archive-backfill",
    ]), { timeout: 10000 });
    // h3 发车档位经 note 透传(载荷 noteKey → data-note → 桥 note)
    expect(handlers.onH3Start).toHaveBeenCalledWith("480p");
  });

  it("P4 导出:workbench-export 动作 → comfyWorkbench.bridgeAction(kind/note=saveId/origin 透传)", async () => {
    const bridgeAction = vi.fn(async () => ({ ok: true, message: "导出已入队: job-1" }));
    (window as unknown as { electronAPI?: unknown }).electronAPI = {
      comfyWorkbench: { bridgeAction },
    };
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0
          ? { cursor: 0, queueId: "export-kind", items: [
              { id: 21, kind: "workbench-export", note: "a".repeat(32), originProjectId: "project-a", originEpisodeId: "episode-1" },
            ] }
          : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async () => 2),
    } as ComfyEngineClient;
    try {
      render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn() }} />);
      const webview = (await waitFor(() => {
        const el = document.querySelector("[data-comfy-canvas-webview]") as
          (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
        if (!el) throw new Error("webview 未挂");
        return el;
      }, { timeout: 10000 }))!;
      webview.dispatchEvent(new Event("dom-ready"));
      await waitFor(() => expect(bridgeAction).toHaveBeenCalledTimes(1), { timeout: 10000 });
      expect(bridgeAction).toHaveBeenCalledWith({
        kind: "workbench-export",
        note: "a".repeat(32),
        originProjectId: "project-a",
        originEpisodeId: "episode-1",
      });
    } finally {
      delete (window as { electronAPI?: unknown }).electronAPI;
    }
  });

  it("第四期收尾(c):workbench-open 被拒的多行清单宿主 toast 不重复——只留一句指引(清单在工作台内)", async () => {
    // 1201 第六轮验收 §13.5 观察:打开被拒时工作台页面内已有整段可读清单,宿主 sonner toast 把同一份
    // 多行清单再念一遍。宿主只留与 loader 同句的一句指引;存盘/导出回执照旧整句透出。
    const rejectList = ["本章有 3/3 条素材盘上不存在,工作台无法打开:", "1. workflow-images/a.png", "2. workflow-images/b.png", "3. audio/c.mp3"].join("\n");
    const bridgeAction = vi.fn(async () => ({ ok: false, message: rejectList }));
    (window as unknown as { electronAPI?: unknown }).electronAPI = {
      comfyWorkbench: { bridgeAction },
    };
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0
          ? { cursor: 0, queueId: "open-reject", items: [
              { id: 22, kind: "workbench-open", note: "b".repeat(32), originProjectId: "project-a", originEpisodeId: "episode-1" },
            ] }
          : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async () => 1),
    } as ComfyEngineClient;
    try {
      render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn() }} />);
      const webview = (await waitFor(() => {
        const el = document.querySelector("[data-comfy-canvas-webview]") as
          (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
        if (!el) throw new Error("webview 未挂");
        return el;
      }, { timeout: 10000 }))!;
      webview.dispatchEvent(new Event("dom-ready"));
      await waitFor(() => expect(toasts.error).toHaveBeenCalledWith("工作台未能打开:原因见工作台内说明"), { timeout: 10000 });
      // 整段清单不再经宿主 toast 重复
      expect(toasts.info).not.toHaveBeenCalledWith(rejectList);
      expect(toasts.error).not.toHaveBeenCalledWith(rejectList);
    } finally {
      delete (window as { electronAPI?: unknown }).electronAPI;
    }
  });

  it("P5a 导出:openRemotionStudioIntoCanvas → ensureSession(章身份+editing revision)→ executeJavaScript 交 loader 跨源承载", async () => {
    // 直测宿主半边(桥接线由下方 U2 用例走全链钉死):身份取当前项目/章+editing 存盘
    // revision;会话地址经 webview.executeJavaScript 交给 loader 的 __myWorkbenchOpenStudioLayer
    storeState.activeChapterId = "chapter-001";
    editingState.editingProjects = { "ep-1": { projectId: "project-a", revision: 3 } };
    editingState.currentEditingProjectIdByEpisode = { "chapter-001": "ep-1" };
    const ensureSession = vi.fn(async () => ({
      status: "ready" as const,
      sessionId: "sess-1",
      url: "http://127.0.0.1:17007/static-mystudio-probe",
      projectId: "project-a",
      chapterId: "chapter-001",
      revision: 3,
    }));
    (window as unknown as { remotionStudio?: unknown }).remotionStudio = {
      ensureSession,
      onEditingUpdated: vi.fn(() => () => undefined),
    };
    try {
      const exec = vi.fn(async () => true);
      await openRemotionStudioIntoCanvas({ executeJavaScript: exec } as unknown as WebviewElement);
      expect(ensureSession).toHaveBeenCalledTimes(1);
      expect(ensureSession).toHaveBeenCalledWith({ projectId: "project-a", chapterId: "chapter-001", revision: 3 });
      expect(exec).toHaveBeenCalledTimes(1);
      const script = String((exec.mock.calls as unknown as string[][])[0]?.[0] ?? "");
      expect(script).toContain("__myWorkbenchOpenStudioLayer");
      expect(script).toContain("static-mystudio-probe");
      expect(toasts.success).toHaveBeenCalledWith("Remotion Studio 已在画布内打开");
    } finally {
      delete (window as unknown as { remotionStudio?: unknown }).remotionStudio;
      storeState.activeChapterId = undefined;
      editingState.editingProjects = {};
      editingState.currentEditingProjectIdByEpisode = {};
    }
  });

  it("P5a U2:装机版(ensureSession blocked)点击给与今天一致的明确提示,不静默半开", async () => {
    storeState.activeChapterId = "chapter-001";
    editingState.editingProjects = { "ep-1": { projectId: "project-a", revision: 2 } };
    editingState.currentEditingProjectIdByEpisode = { "chapter-001": "ep-1" };
    const ensureSession = vi.fn(async () => ({
      status: "blocked" as const,
      projectId: "project-a",
      chapterId: "chapter-001",
      revision: 2,
      message: "Remotion Studio 仅开发版可用（安装包不携带 Studio/bundler 运行时）；请使用预览播放器或渲染队列成片",
    }));
    (window as unknown as { remotionStudio?: unknown }).remotionStudio = {
      ensureSession,
      onEditingUpdated: vi.fn(() => () => undefined),
    };
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0
          ? { cursor: 0, queueId: "studio-blocked", items: [
              { id: 32, kind: "workbench-open-studio", originProjectId: "project-a", originEpisodeId: "chapter-001" },
            ] }
          : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async () => 2),
    } as ComfyEngineClient;
    try {
      render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn() }} />);
      const webview = (await waitFor(() => {
        const el = document.querySelector("[data-comfy-canvas-webview]") as HTMLElement | null;
        if (!el) throw new Error("webview 未挂");
        return el;
      }, { timeout: 10000 }))!;
      webview.dispatchEvent(new Event("dom-ready"));
      await waitFor(() => expect(ensureSession).toHaveBeenCalled(), { timeout: 10000 });
      await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(
        expect.stringContaining("仅开发版可用"),
      ), { timeout: 10000 });
    } finally {
      delete (window as unknown as { remotionStudio?: unknown }).remotionStudio;
      storeState.activeChapterId = undefined;
      editingState.editingProjects = {};
      editingState.currentEditingProjectIdByEpisode = {};
    }
  });

  it("旧载荷兜底(1121 bug2):enqueue-remotion-shots 归一分发 onGenerateVideos,不滞留队列", async () => {
    // 旧注入存量画布(kept-modified 短路不重注入)仍带老画布派发 kind——
    // 修复前 handlerFor 返回 undefined,消费器 reportDeferredOnce 报
    // 「当前画布视图不处理动作」且动作滞留队列
    const calls: string[] = [];
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0
          ? { cursor: 0, queueId: "legacy-enqueue", items: [
              { id: 1, kind: "enqueue-remotion-shots", originProjectId: "project-a", originEpisodeId: "episode-1" },
            ] }
          : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async () => 1),
    } as ComfyEngineClient;
    const onGenerateVideos = vi.fn(() => calls.push("generate-videos"));
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos }} />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as
        (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(calls).toEqual(["generate-videos"]), { timeout: 10000 });
    expect(onGenerateVideos).toHaveBeenCalledTimes(1);
    expect(toasts.error).not.toHaveBeenCalledWith(expect.stringContaining("不处理动作 enqueue-remotion-shots"));
  });

  it("StudioView 接线(1120 面板迁移):force 回调带 forceRegenerate:true,hook 原地零搬家", () => {
    // jsdom 环境 import.meta.url 为 http 协议,改走 cwd 相对路径(vitest 恒自 apps 跑)
    const source = readFileSync(
      resolve(process.cwd(), "frontend/components/panels/studio/index.tsx"),
      "utf8",
    );
    // force 语义=全量重出入口(1116 面板同款),hook 留 StudioView(桥唯一宿主落点)
    expect(source).toContain("onGenerateImagesForce: () => {");
    expect(source).toContain("storyboardBatch.start({ forceRegenerate: true })");
    expect(source).toContain("onH3Start: (tier: string) => {");
    expect(source).toContain("storyboardH3VideoBatch.start({ tier:");
    expect(source).toContain("onChapterPipelineStart: () => {");
    expect(source).toContain("chapterPipeline.start();");
    expect(source).toContain("onAutoBindAssets: () => {");
    expect(source).toContain("storyboardAssetBinding.start();");
    expect(source).toContain("onDaoyanImport: () => {");
    expect(source).toContain("daoyanImport.run();");
  });

  it("单镜动作面(1120):open-shot-image 等五 kind 分发宿主回调,note=shotId 编码透传", async () => {
    const calls: string[] = [];
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0
          ? { cursor: 0, queueId: "shot-actions", items: [
              { id: 1, kind: "open-shot-image", note: "sb-1", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 2, kind: "compare-frames", note: "sb-1", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 3, kind: "compare-video", note: "sb-1", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 4, kind: "keyframe-extract", note: "sb-1|uniform|3", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 5, kind: "set-audio-mix", note: "sb-1|mixed", originProjectId: "project-a", originEpisodeId: "episode-1" },
            ] }
          : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async () => 5),
    } as ComfyEngineClient;
    const onOpenShotImage = vi.fn((shotId: string) => calls.push(`open-shot-image:${shotId}`));
    const onCompareFrames = vi.fn((shotId: string) => calls.push(`compare-frames:${shotId}`));
    const onCompareVideo = vi.fn((shotId: string) => calls.push(`compare-video:${shotId}`));
    const onKeyframeExtract = vi.fn((note: string) => calls.push(`keyframe-extract:${note}`));
    const onSetAudioMix = vi.fn((note: string) => calls.push(`set-audio-mix:${note}`));
    render(<ComfyCanvasStudio sidebarActions={{
      onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(),
      onOpenShotImage, onCompareFrames, onCompareVideo, onKeyframeExtract, onSetAudioMix,
    }} />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as
        (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(calls).toEqual([
      "open-shot-image:sb-1",
      "compare-frames:sb-1",
      "compare-video:sb-1",
      "keyframe-extract:sb-1|uniform|3",
      "set-audio-mix:sb-1|mixed",
    ]), { timeout: 10000 });
    expect(onOpenShotImage).toHaveBeenCalledWith("sb-1");
  });

  it("单镜进图工作流 sourceStage 归一 storyboard(1120:原面板 storyboardPanel 退役)", () => {
    const source = readFileSync(
      resolve(process.cwd(), "frontend/components/panels/studio/index.tsx"),
      "utf8",
    );
    // sourceStage 归一 storyboard:回跳落分镜画布而非 manuals 回落(根修残留③)
    expect(source).toContain('sourceStage: "storyboard",');
    expect(source).toContain('sourceStageLabel: "分镜画布",');
    expect(source).not.toContain(['sourceStage', '"storyboardPanel"'].join(': '));
    // 版本对对话框挂点在 StudioView(面板退役后新宿主)
    expect(source).toContain("<ShotImageCompareDialog");
    expect(source).toContain("<ShotVideoCompareDialog");
  });

  it("无处理器的 models 画布保留制作动作", async () => {
    const list = vi.fn(async (cursor: number) => ({ cursor, queueId: "models", items: [{ id: 21, kind: "generate-images", originProjectId: "project-a", originEpisodeId: "episode-1" }] }));
    const ack = vi.fn(async () => 1);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = { ...stubClient({ installed: true, state: "ready" }), getBridgeActions: list, ackBridgeActions: ack };
    render(<ComfyCanvasStudio myScope="models" />);
    await waitFor(() => expect(list).toHaveBeenCalled(), { timeout: 10000 });
    await act(async () => undefined);
    expect(ack).not.toHaveBeenCalled();
    expect(toasts.info).not.toHaveBeenCalled();
  });

  it("缺少首项处理器时只执行并精确确认可处理的后项", async () => {
    const list = vi.fn(async (cursor: number) => ({ cursor, queueId: "unsupported", items: [
      { id: 31, kind: "generate-director-plan", originProjectId: "project-a", originEpisodeId: "episode-1" },
      { id: 32, kind: "generate-images", originProjectId: "project-a", originEpisodeId: "episode-1" },
    ] }));
    const ack = vi.fn(async () => 2);
    const generate = vi.fn();
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = { ...stubClient({ installed: true, state: "ready" }), getBridgeActions: list, ackBridgeActions: ack };
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: generate, onGenerateVideos: vi.fn() }} />);
    await waitFor(() => expect(list).toHaveBeenCalled(), { timeout: 10000 });
    await act(async () => undefined);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(ack).toHaveBeenCalledWith(32, "unsupported", [32]);
  });

  it("重叠挂载共用动作投递锁", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let items = [{ id: 41, kind: "generate-director-plan", originProjectId: "project-a", originEpisodeId: "episode-1" }];
    const list = vi.fn(async (cursor: number) => { const snapshot = [...items]; await gate; return { cursor, queueId: "overlap", items: snapshot }; });
    const ack = vi.fn(async () => { items = []; return 1; });
    const generate = vi.fn();
    const client = { ...stubClient({ installed: true, state: "ready" }), getBridgeActions: list, ackBridgeActions: ack };
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = client;
    const actions = { onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(), onGenerateDirectorPlan: generate };
    render(<><ComfyCanvasStudio sidebarActions={actions} /><ComfyCanvasStudio sidebarActions={actions} /></>);
    await waitFor(() => expect(list).toHaveBeenCalled(), { timeout: 10000 });
    await act(async () => { release(); });
    await waitFor(() => expect(ack).toHaveBeenCalled(), { timeout: 10000 });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  // 1207 R-F3(design §3.8):回执环是模块级的=所有画布挂载共用一份。此前环是每个挂载各一份的
  // useRef,谁派发回执只进谁的环——没派发的那个挂载 5 秒拍推空环,而桥服务对 lastActions 是
  // 整体替换,后一拍把前一拍的回执抹掉。派发不重复由上一例钉(处理函数恰 1 次),本例钉后半。
  it("R-F3:两个画布共用一份回执环——一条动作只派发一次,之后任一挂载的每次快照推送都带这条终态", async () => {
    const polls = captureActionPolls(100, 5000);
    let queued = true;
    const list = vi.fn(async (cursor: number) => (queued
      ? { cursor: 0, queueId: "shared-result-ring", items: [
          { id: 71, kind: "generate-images", originProjectId: "project-a", originEpisodeId: "episode-1" },
        ] }
      : { cursor, items: [] }));
    const ack = vi.fn(async () => { queued = false; return 1; });
    const push = vi.fn(async (..._args: unknown[]) => true);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: list,
      ackBridgeActions: ack,
      pushBridgeStoryboards: push as unknown as ComfyEngineClient["pushBridgeStoryboards"],
    } as ComfyEngineClient;
    const onGenerateImages = vi.fn();
    const actions = { onGenerateImages, onGenerateVideos: vi.fn() };
    render(<><ComfyCanvasStudio sidebarActions={actions} /><ComfyCanvasStudio sidebarActions={actions} /></>);
    await waitFor(() => expect(ack).toHaveBeenCalledTimes(1), { timeout: 10000 });
    // ack 排在 onResult 之后:从这一刻起落地的推送都是「回执已入环之后」的
    const pushesAtAck = push.mock.calls.length;
    // 打一拍,并让这一拍的 promise 链整个走完(真宏任务让行,微任务链在下一个宏任务前必排空)
    const fire = async (poll: () => void) => {
      await act(async () => { poll(); });
      await act(async () => { await new Promise<void>((resolve) => window.setTimeout(resolve, 0)); });
    };
    // captureActionPolls 的回调不分家:打完看谁被调——pushBridgeStoryboards 被调的是 5 秒拍,
    // getBridgeActions 被调的是 100 毫秒拍(快轮询),两者都不调的是引擎状态看门狗(与本题无关)。
    const fastTicks: Array<() => void> = [];
    const slowTicks: Array<() => void> = [];
    for (const poll of polls) {
      const pushesBefore = push.mock.calls.length;
      const listsBefore = list.mock.calls.length;
      await fire(poll);
      if (push.mock.calls.length > pushesBefore) slowTicks.push(poll);
      else if (list.mock.calls.length > listsBefore) fastTicks.push(poll);
    }
    expect(fastTicks).toHaveLength(2); // 两个挂载各一条快轮询
    expect(slowTicks).toHaveLength(2); // 两个挂载各一条 5 秒拍
    // 两个挂载的 100 毫秒拍各打过一拍:动作只派发一次、只确认一次
    expect(onGenerateImages).toHaveBeenCalledTimes(1);
    expect(ack).toHaveBeenCalledTimes(1);
    // 交替打两个挂载的 5 秒拍各三次
    const pushesBeforeRounds = push.mock.calls.length;
    for (let round = 0; round < 3; round += 1) {
      for (const slow of slowTicks) await fire(slow);
    }
    expect(push.mock.calls.length - pushesBeforeRounds).toBe(6);
    // 确认之后的所有推送:第 5 参(回执环)逐条都带这条终态
    const ringOf = (call: unknown[]) => call[4] as Array<{ kind: string; ok: boolean }>;
    const afterAck = push.mock.calls.slice(pushesAtAck);
    const bare = afterAck.filter((call) => !ringOf(call).some((item) => item.kind === "generate-images" && item.ok));
    expect(bare.map(ringOf)).toEqual([]); // 改前:没派发的那个挂载推的是空环
  });

  it("轮询在卸载后返回时不派发也不确认动作", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const list = vi.fn(async (cursor: number) => { await gate; return { cursor, queueId: "unmount", items: [{ id: 51, kind: "generate-images", originProjectId: "project-a", originEpisodeId: "episode-1" }] }; });
    const ack = vi.fn(async () => 1);
    const generate = vi.fn();
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = { ...stubClient({ installed: true, state: "ready" }), getBridgeActions: list, ackBridgeActions: ack };
    const mounted = render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: generate, onGenerateVideos: vi.fn() }} />);
    await waitFor(() => expect(list).toHaveBeenCalled(), { timeout: 10000 });
    mounted.unmount();
    await act(async () => { release(); });
    expect(generate).not.toHaveBeenCalled();
    expect(ack).not.toHaveBeenCalled();
  });

  it.each([false, true])("动作列表等待期间切项目后返回原项目=%s 不派发", async (returnToOriginal) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const list = vi.fn(async (cursor: number) => {
      await gate;
      return { cursor, queueId: `switch-${returnToOriginal}`, items: [{ id: 1, kind: "generate-images", originProjectId: "project-a", originEpisodeId: "episode-1" }] };
    });
    const ack = vi.fn(async () => 1);
    const generate = vi.fn();
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = { ...stubClient({ installed: true, state: "ready" }), getBridgeActions: list, ackBridgeActions: ack };
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: generate, onGenerateVideos: vi.fn() }} />);
    await waitFor(() => expect(list).toHaveBeenCalled(), { timeout: 10000 });
    projectState.activeProjectId = "project-b";
    projectListeners.forEach((listener) => listener(projectState));
    if (returnToOriginal) {
      projectState.activeProjectId = "project-a";
      projectListeners.forEach((listener) => listener(projectState));
    }
    await act(async () => { release(); });
    expect(generate).not.toHaveBeenCalled();
    expect(ack).not.toHaveBeenCalled();
  });

  it.each([false, true])("动作列表等待期间切章节后返回原章节=%s 不派发", async (returnToOriginal) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const list = vi.fn(async (cursor: number) => {
      await gate;
      return { cursor, queueId: `chapter-switch-${returnToOriginal}`, items: [{ id: 1, kind: "generate-images", originProjectId: "project-a", originEpisodeId: "episode-1" }] };
    });
    const ack = vi.fn(async () => 1);
    const generate = vi.fn();
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = { ...stubClient({ installed: true, state: "ready" }), getBridgeActions: list, ackBridgeActions: ack };
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: generate, onGenerateVideos: vi.fn() }} />);
    await waitFor(() => expect(list).toHaveBeenCalled(), { timeout: 10000 });
    storeState.novelChapters = [{ id: "chapter-b" }];
    storeState.activeChapterId = "chapter-b"; // D6 后章身份真源=activeChapterId(夹具同步建模)
    studioListeners.forEach((listener) => listener(storeState));
    if (returnToOriginal) {
      storeState.novelChapters = [];
      storeState.activeChapterId = undefined; // D6 后章身份真源=activeChapterId(夹具同步建模)
      studioListeners.forEach((listener) => listener(storeState));
    }
    await act(async () => { release(); });
    expect(generate).not.toHaveBeenCalled();
    expect(ack).not.toHaveBeenCalled();
  });

  // ── 1203 预看成片「再开耗时」:动作消费拆出 5 秒 tick,改快轮询(1203 定 500ms;1214 预看成片首开提速
  // 收到 100ms,间隔由下方 describe("startSidebarActionPolling") 末例钉住)──────────
  // 假时钟三例(辅助函数见文件头 advanceFakeTimers/drainFakeTimers);调度器本体直测见
  // 下方 describe("startSidebarActionPolling")。
  it("1203 再开耗时:动作消费不等 5 秒 tick——挂载首轮回空、次轮回动作,推进 1000ms 即派发", async () => {
    vi.useFakeTimers();
    try {
      let lists = 0;
      const list = vi.fn(async () => ({ cursor: 0, queueId: "fast-poll-dispatch", items: ++lists === 1 ? [] : [
        { id: 61, kind: "generate-images", originProjectId: "project-a", originEpisodeId: "episode-1" },
      ] }));
      const generate = vi.fn();
      (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
        ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
        getBridgeActions: list,
        ackBridgeActions: vi.fn(async () => 1),
      };
      render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: generate, onGenerateVideos: vi.fn() }} />);
      await drainFakeTimers();
      expect(list).toHaveBeenCalledTimes(1); // 挂载即首轮(回空);5 秒 tick 不再拉动作列表
      expect(generate).not.toHaveBeenCalled();
      await advanceFakeTimers(1000);
      expect(generate).toHaveBeenCalledTimes(1);
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("1203 再开耗时:handler 未结清=在途锁跳拍不叠加——推进 10s 只拉 1 次列表,结清后也不补跑跳过的拍", async () => {
    vi.useFakeTimers();
    try {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const list = vi.fn(async () => ({ cursor: 0, queueId: "fast-poll-inflight", items: [
        { id: 62, kind: "generate-images", originProjectId: "project-a", originEpisodeId: "episode-1" },
      ] }));
      const generate = vi.fn(() => gate);
      (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
        ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
        getBridgeActions: list,
        ackBridgeActions: vi.fn(async () => 1),
      };
      render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: generate, onGenerateVideos: vi.fn() }} />);
      await drainFakeTimers();
      expect(list).toHaveBeenCalledTimes(1);
      expect(generate).toHaveBeenCalledTimes(1);
      await advanceFakeTimers(10_000);
      expect(list).toHaveBeenCalledTimes(1);
      // 结清后(不推时间):有锁=只等下一到点;无锁=10s 里排进的 100 拍逐拍补拉列表
      await act(async () => { release(); });
      await drainFakeTimers();
      expect(list).toHaveBeenCalledTimes(1);
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("1203 再开耗时:卸载后快轮询停——不再拉列表、不派发", async () => {
    vi.useFakeTimers();
    try {
      let lists = 0;
      const list = vi.fn(async () => ({ cursor: 0, queueId: "fast-poll-unmount", items: ++lists === 1 ? [] : [
        { id: 63, kind: "generate-images", originProjectId: "project-a", originEpisodeId: "episode-1" },
      ] }));
      const generate = vi.fn();
      (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
        ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
        getBridgeActions: list,
        ackBridgeActions: vi.fn(async () => 1),
      };
      const mounted = render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: generate, onGenerateVideos: vi.fn() }} />);
      await drainFakeTimers();
      expect(list).toHaveBeenCalledTimes(1);
      mounted.unmount();
      await advanceFakeTimers(5000);
      expect(list).toHaveBeenCalledTimes(1);
      expect(generate).not.toHaveBeenCalled();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("补充要求透传(09-12 B1):动作带 note → 付费回调收到 userInstruction 语义参数", async () => {
    const calls: string[] = [];
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0
          ? { cursor: 0, queueId: "instructions", items: [
              { id: 1, kind: "generate-director-plan", note: "多加两个反派伏笔", originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 2, kind: "generate-storyboard-table", originProjectId: "project-a", originEpisodeId: "episode-1" },
            ] }
          : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async () => 2),
    } as ComfyEngineClient;
    const onGenerateDirectorPlan = vi.fn((note?: string) => calls.push(`plan:${note ?? ""}`));
    const onGenerateStoryboardTable = vi.fn((note?: string) => calls.push(`table:${note ?? ""}`));
    render(<ComfyCanvasStudio sidebarActions={{
      onGenerateImages: () => calls.push("images"),
      onGenerateVideos: () => calls.push("videos"),
      onGenerateDirectorPlan,
      onGenerateStoryboardTable,
    }} />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as
        (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(calls).toEqual([
      "plan:多加两个反派伏笔",
      "table:",
    ]), { timeout: 10000 });
  });

  it.each([false, true, "roundtrip", "chapter", "chapter-roundtrip"])("单镜视频入口:上传中切换=%s 时隔离原项目工作流", async (switchDuringUpload) => {
    storeState.storyboards = [
      {
        id: "sb-9", index: 1, episodeId: "chapter-001", videoDesc: "雨夜石桥",
        prompt: "备用", duration: 5, durationTarget: 5, lines: "", sound: "雨声",
        shotSemantics: { actionIn: "雨幕落下", actionOut: "水面涟漪" },
        mediaRef: { kind: "image", path: "project-file://frame.png" },
        // 1125 人审硬门:批准指纹=readStoryboardImageB64 桩回包 "ZnJhbWU="(frame)哈希
        imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: "9dff50df08c635815f4b19da10f756605a34a79a48d4ba48712782502975a70e" },
      },
    ] as unknown[];
    storeState.novelChapters = [{ id: "chapter-001", title: "第一章 雨夜" }];
    storeState.activeChapterId = "chapter-001"; // D6 后章身份真源=activeChapterId(夹具同步建模)
    const uploaded: string[] = [];
    // 门闩:挂载首轮 tick 的微任务链会先于 spy 挂载跑完打开脚本——把动作
    // 释放挪到 executeJavaScript spy 就位之后,消除竞态
    let releaseActions: (() => void) | undefined;
    const actionsGate = new Promise<void>((resolve) => { releaseActions = resolve; });
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17008 }),
      getBridgeActions: vi.fn(async (cursor: number) => {
        if (cursor !== 0) return { cursor, items: [] };
        await actionsGate;
        return { cursor: 1, queueId: `open-${switchDuringUpload}`, items: [{ id: 1, kind: "open-shot-video", note: "sb-9", originProjectId: "project-a", originEpisodeId: "chapter-001" }] };
      }),
      ackBridgeActions: vi.fn(async () => 1),
      uploadBridgeReference: vi.fn(async (name: string) => {
        uploaded.push(name);
        if (switchDuringUpload === "chapter" || switchDuringUpload === "chapter-roundtrip") {
          storeState.novelChapters = [{ id: "chapter-002" }];
          storeState.activeChapterId = "chapter-002"; // D6 后章身份真源=activeChapterId(夹具同步建模)
          studioListeners.forEach((listener) => listener(storeState));
          if (switchDuringUpload === "chapter-roundtrip") {
            storeState.novelChapters = [{ id: "chapter-001" }];
            storeState.activeChapterId = "chapter-001"; // D6 后章身份真源=activeChapterId(夹具同步建模)
            studioListeners.forEach((listener) => listener(storeState));
          }
        } else if (switchDuringUpload) {
          projectState.activeProjectId = "project-b";
          projectListeners.forEach((listener) => listener(projectState));
          if (switchDuringUpload === "roundtrip") {
            projectState.activeProjectId = "project-a";
            projectListeners.forEach((listener) => listener(projectState));
          }
        }
        return { accepted: true, name };
      }),
    } as ComfyEngineClient;
    render(<ComfyCanvasStudio />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as
        (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    const scripts: string[] = [];
    webview.executeJavaScript = (code: string) => {
      scripts.push(code);
      return Promise.resolve(undefined);
    };
    releaseActions?.();
    if (switchDuringUpload) {
      await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(expect.stringContaining("项目已切换")), { timeout: 10000 });
      expect(scripts.some((script) => script.includes("单镜视频"))).toBe(false);
      return;
    }
    const payload = await waitFor(() => {
      const hit = scripts.find((code) => code.includes("单镜视频"));
      if (!hit) throw new Error("单镜视频打开脚本未注入");
      return hit;
    }, { timeout: 10000 });
    // 全尺寸关键帧以专用名上传(禁用 768px 缩略图当 H3 首帧)
    expect(uploaded).toEqual(["my-shot-h3-sb-9.jpg"]);
    // 库写入位=视频域自研家应用写入位;打开脚本带锚卡与秒数节点载荷
    expect(importFilesMock).not.toHaveBeenCalled(); // 零文件形态:单镜视频不落库
    expect(payload).toContain("MY-单镜视频"); // 注入签名=组装器现装(临时签)
    expect(payload).toContain("MyShot"); // 组装器模板含 MyShot 锚点(首帧/回写)
    expect(payload).toContain("myOriginProjectId");
    expect(payload).toContain("project-a");
    await waitFor(() => expect(toasts.success).toHaveBeenCalled(), { timeout: 10000 });
  });

  it.each(["shot-b", "S01"])("单镜入口只在绑定章节解析目标 %s", async (target) => {
    const localShot = {
      id: "shot-a", index: 1, episodeId: "chapter-a", videoDesc: "雨夜石桥",
      duration: 5, mediaRef: { kind: "image", path: "project-file://frame.png" },
      // 1125 人审硬门:批准指纹=readStoryboardImageB64 桩回包 "ZnJhbWU="(frame)哈希
      imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: "9dff50df08c635815f4b19da10f756605a34a79a48d4ba48712782502975a70e" },
    };
    storeState.storyboards = [localShot, { ...localShot, id: "shot-b", episodeId: "chapter-b" }];
    storeState.novelChapters = [{ id: "chapter-a" }];
    storeState.activeChapterId = "chapter-a"; // D6 后章身份真源=activeChapterId(夹具同步建模)
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const upload = vi.fn(async (name: string) => ({ accepted: true, name }));
    const ack = vi.fn(async () => 1);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17008 }),
      getBridgeActions: async (cursor) => {
        await gate;
        return { cursor, queueId: `shot-scope-${target}`, items: [{ id: 1, kind: "open-shot-video", note: target, originProjectId: "project-a", originEpisodeId: "chapter-a" }] };
      },
      uploadBridgeReference: upload,
      ackBridgeActions: ack,
    };
    render(<ComfyCanvasStudio />);
    const webview = await waitFor(() => {
      const element = document.querySelector("[data-comfy-canvas-webview]");
      if (!element) throw new Error("webview 未挂");
      return element as HTMLElement & { executeJavaScript: (code: string) => Promise<void> };
    }, { timeout: 10000 });
    const execute = vi.fn(async (_code: string) => undefined);
    webview.executeJavaScript = execute;
    await act(async () => { release(); });
    await waitFor(() => expect(ack).toHaveBeenCalled(), { timeout: 10000 });
    if (target === "shot-b") {
      expect(upload).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();
      expect(toasts.error).toHaveBeenCalled();
    } else {
      expect(upload).toHaveBeenCalledWith("my-shot-h3-shot-a.jpg", "ZnJhbWU=");
      expect(execute).toHaveBeenCalledWith(expect.stringContaining("shot-a"));
    }
  });

  it.each(["project", "chapter"])("主线模板等待期间 %s 来回切换不注入旧工作流", async (scope) => {
    storeState.storyboards = [{ id: "sb-a", index: 1, episodeId: "chapter-a" }];
    storeState.novelChapters = [{ id: "chapter-a" }];
    storeState.activeChapterId = "chapter-a"; // D6 后章身份真源=activeChapterId(夹具同步建模)
    let release!: (template: string) => void;
    const gate = new Promise<string>((resolve) => { release = resolve; });
    templateContentMock.mockImplementationOnce(() => gate);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17006 });
    render(<ComfyCanvasStudio autoOpenOverview />);
    const webview = await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as HTMLElement & { executeJavaScript?: (code: string) => Promise<void> };
      if (!el) throw new Error("webview not mounted");
      return el;
    }, { timeout: 10000 });
    const scripts: string[] = [];
    webview.executeJavaScript = async (code) => { scripts.push(code); };
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(templateContentMock).toHaveBeenCalled(), { timeout: 10000 });
    if (scope === "project") {
      projectState.activeProjectId = "project-b";
      projectListeners.forEach((listener) => listener(projectState));
      projectState.activeProjectId = "project-a";
      projectListeners.forEach((listener) => listener(projectState));
    } else {
      storeState.novelChapters = [{ id: "chapter-b" }];
      storeState.activeChapterId = "chapter-b"; // D6 后章身份真源=activeChapterId(夹具同步建模)
      studioListeners.forEach((listener) => listener(storeState));
      storeState.novelChapters = [{ id: "chapter-a" }];
      storeState.activeChapterId = "chapter-a"; // D6 后章身份真源=activeChapterId(夹具同步建模)
      studioListeners.forEach((listener) => listener(storeState));
    }
    await act(async () => { release('{"nodes":[{"id":1,"type":"MyStage"}]}'); });
    expect(scripts.some((script) => script.includes("myOriginProjectId"))).toBe(false);
  });

  it.each(["project", "chapter"])("队列快照等待期间 %s 来回切换不推送旧侧栏快照", async (scope) => {
    storeState.novelChapters = [{ id: "chapter-a" }];
    storeState.activeChapterId = "chapter-a"; // D6 后章身份真源=activeChapterId(夹具同步建模)
    let release!: (value: { jobs: [] }) => void;
    const gate = new Promise<{ jobs: [] }>((resolve) => { release = resolve; });
    const get = vi.fn(() => gate);
    window.remotionQueue = { get } as unknown as NonNullable<typeof window.remotionQueue>;
    const push = vi.fn(async () => true);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = { ...stubClient({ installed: true, state: "ready" }), pushBridgeStoryboards: push };
    render(<ComfyCanvasStudio />);
    await waitFor(() => expect(get).toHaveBeenCalled(), { timeout: 10000 });
    if (scope === "project") {
      projectState.activeProjectId = "project-b";
      projectListeners.forEach((listener) => listener(projectState));
      projectState.activeProjectId = "project-a";
      projectListeners.forEach((listener) => listener(projectState));
    } else {
      storeState.novelChapters = [{ id: "chapter-b" }];
      storeState.activeChapterId = "chapter-b"; // D6 后章身份真源=activeChapterId(夹具同步建模)
      studioListeners.forEach((listener) => listener(storeState));
      storeState.novelChapters = [{ id: "chapter-a" }];
      storeState.activeChapterId = "chapter-a"; // D6 后章身份真源=activeChapterId(夹具同步建模)
      studioListeners.forEach((listener) => listener(storeState));
    }
    await act(async () => { release({ jobs: [] }); });
    expect(push).not.toHaveBeenCalled();
  });

  it("宿主两个画布挂载点都传递 liveSignals", () => {
    const source = readFileSync(resolve(process.cwd(), "frontend/components/panels/studio/index.tsx"), "utf8");
    expect(source.match(/liveSignals=\{liveSignals\}/g)?.length).toBe(2);
  });

  it.each([true, undefined])("autoOpen 注入实时信号,缺省不落键: %s", async (imageBatchRunning) => {
    storeState.novelChapters = [{ id: "c1" }];
    storeState.activeChapterId = "c1";
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true, state: "ready", serviceRunning: true, port: 17006,
    });
    render(<ComfyCanvasStudio autoOpenOverview liveSignals={
      imageBatchRunning === undefined ? undefined : { imageBatchRunning }
    } />);
    const webview = await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as WebviewElement | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 });
    const scripts: string[] = [];
    webview.executeJavaScript = async (code) => { scripts.push(code); };
    webview.dispatchEvent(new Event("dom-ready"));
    const payload = await waitFor(() => {
      if (scripts.length < 3) throw new Error("链工作流载荷未注入");
      return scripts[2];
    }, { timeout: 10000 });
    if (imageBatchRunning === undefined) expect(payload).not.toContain('"imageBatchRunning"');
    else expect(payload).toContain('"imageBatchRunning":true');
  });

  it("autoOpen+有分镜:注入分镜流程链工作流载荷(旧画布迁移 09-11)", async () => {
    storeState.storyboards = [
      { id: "sb-1", index: 1, episodeId: "chapter-001", videoDesc: "第1镜", mediaRef: { kind: "image", path: "/a.png" } },
    ] as unknown[];
    storeState.novelChapters = [{ id: "c1" }];
    storeState.activeChapterId = "c1"; // D6 后章身份真源=activeChapterId(夹具同步建模)
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17006,
    });
    render(<ComfyCanvasStudio autoOpenOverview />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as
        (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    const scripts: string[] = [];
    webview.executeJavaScript = (code: string) => {
      scripts.push(code);
      return Promise.resolve(undefined);
    };
    webview.dispatchEvent(new Event("dom-ready"));
    // local 默认模块 2 段 + 链工作流载荷 1 段;09-12 封面转换异步化后
    // 载荷注入落在微任务后——waitFor 等第 3 段到位再断内容
    const payload = await waitFor(() => {
      if (scripts.length < 3) throw new Error("链工作流载荷未注入");
      return scripts[2];
    }, { timeout: 10000 });
    // 载荷=链工作流:七环节 MyStage+MY_FLOW 连线+分镜网格+摘要
    expect(payload).toContain('"type":"MyStage"');
    expect(payload).toContain("MyStage"); // 09-14 通用化:模板=7 环节锚点,零 MyShot 实体
    expect(payload).toContain("分镜工作流.json"); // 画布签=通用主线名
    expect((payload.match(/MyStage/g) || []).length).toBeGreaterThanOrEqual(7);
    expect(payload).toContain("MY_FLOW");
    expect(payload).toContain("已导入 1 章原文");
    expect(payload).toContain("第1镜");
    // 09-12 stage-node-content-parity:富内容载荷随链工作流注入(自绘消费)
    expect(payload).toContain("myStage");
    expect(payload).toContain("剧本内容");
  });

  it("autoOpen+空章(零分镜):仍注入七环节链工作流,载荷空表引导文案(空章画布 P2)", async () => {
    // 空章镜像例(正例 :902 同款夹具、storyboards 清空):两道门刀(219 早退+
    // 355 storyboards>0 条件)摘除后,空章也应走完装载链——载荷全 ?? [] 防御、
    // buildStageSummaries 空表引导文案,P1 数据腿(3673cc08)已修,门齐开即闭环
    storeState.storyboards = [];
    storeState.novelChapters = [{ id: "c1" }];
    storeState.activeChapterId = "c1"; // D6 后章身份真源=activeChapterId(夹具同步建模)
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17006,
    });
    render(<ComfyCanvasStudio autoOpenOverview />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as
        (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    const scripts: string[] = [];
    webview.executeJavaScript = (code: string) => {
      scripts.push(code);
      return Promise.resolve(undefined);
    };
    webview.dispatchEvent(new Event("dom-ready"));
    // 与正例同构:local 默认模块 2 段 + 链工作流载荷 1 段
    const payload = await waitFor(() => {
      if (scripts.length < 3) throw new Error("链工作流载荷未注入");
      return scripts[2];
    }, { timeout: 10000 });
    // 空章仍产出完整七环节链骨架(模板 7 锚点,载荷降档不缺环节)
    expect(payload).toContain('"type":"MyStage"');
    expect((payload.match(/MyStage/g) || []).length).toBeGreaterThanOrEqual(7);
    expect(payload).toContain("分镜工作流.json");
    // 空表引导文案(buildStageSummaries 空态分支):分镜表/分镜面板待生成引导
    expect(payload).toContain("待生成分镜表");
    expect(payload).toContain("待生成分镜");
    // 章存在:剧本环节仍报已导入,不误报"还没有导入小说原文"
    expect(payload).toContain("已导入 1 章原文");
  });
});

describe("远端引擎接管(1102 S2:src 跟随/可达态/拉起抑制/零重启切换)", () => {
  const REMOTE_URL = "http://192.168.0.101:17000";

  function setRemoteConfigured() {
    remoteEngineMock.mockResolvedValue({ url: REMOTE_URL, effective: REMOTE_URL, source: "settings" });
  }

  function setRemoteProbeOk(ok: boolean) {
    probeEngineUrlMock.mockImplementation(async (url?: string) => ({
      ok,
      url: url ?? REMOTE_URL,
      comfyui_version: ok ? "v0.3.30" : null,
    }));
  }

  it("远端只给工作流画布登记：挂载后随快照更新，卸载后旧页面不再续期", async () => {
    setRemoteConfigured();
    setRemoteProbeOk(true);
    storeState.activeChapterId = "chapter-001";
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({ installed: true, state: "ready" });
    const polls = captureActionPolls();
    const renew = vi.fn(async () => {});
    const factory = vi.spyOn(readers, "makeStoryboardReader").mockReturnValue(renew);
    const { rerender, unmount } = render(<ComfyCanvasStudio myScope="models" />);
    await waitFor(() => expect(document.querySelector("webview")).toBeTruthy());
    expect(factory).not.toHaveBeenCalled();
    rerender(<ComfyCanvasStudio myScope="workflow" />);
    await waitFor(() => expect(factory).toHaveBeenCalledTimes(1));
    const [view, origin, scope] = factory.mock.calls[0];
    expect(origin).toBe(REMOTE_URL);
    expect(scope()).toEqual({ originProjectId: "project-a", currentEpisodeId: "chapter-001" });
    const webview = view as WebviewElement;
    webview.dispatchEvent(new Event("dom-ready"));
    expect(renew).toHaveBeenCalled();
    renew.mockClear();
    storeState.activeChapterId = "chapter-002";
    await act(async () => { for (const tick of polls) tick(); });
    expect(renew).toHaveBeenCalled();
    expect(scope()?.currentEpisodeId).toBe("chapter-002");
    unmount();
    renew.mockClear();
    webview.dispatchEvent(new Event("dom-ready"));
    expect(renew).not.toHaveBeenCalled();
    expect(scope()).toBeNull();
  });

  it("远端生效+探活 ok:webview src=远端 URL,本机引擎未跑不挡画布", async () => {
    setRemoteConfigured();
    setRemoteProbeOk(true);
    // 本机引擎=就绪未跑(旧口径会被「已就绪」面板挡住);远端生效时全让路
    const base = stubClient({ installed: true, state: "ready", serviceRunning: false, port: 17001 });
    const startEngine = vi.fn(async () => base.startEngine());
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = { ...base, startEngine };
    render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("src"))
      .toBe(`${REMOTE_URL}/`);
    // 可达态改探远端探活(不再依赖本机 serviceRunning)
    await waitFor(() => expect(probeEngineUrlMock).toHaveBeenCalled(), { timeout: 10000 });
    expect(probeEngineUrlMock).toHaveBeenCalledWith(REMOTE_URL);
    // Q2 拉起抑制:本机未跑也绝不自动 startEngine
    await act(async () => undefined);
    expect(startEngine).not.toHaveBeenCalled();
    expect(screen.queryByText("ComfyUI 已就绪")).toBeNull();
  });

  it("远端生效+myScope:src=远端 URL 带 scope 查询参数(UA 尾缀通道不依赖 origin)", async () => {
    setRemoteConfigured();
    setRemoteProbeOk(true);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: false,
      port: 17001,
    });
    render(<ComfyCanvasStudio myScope="models" />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    const webview = document.querySelector("[data-comfy-canvas-webview]")!;
    expect(webview.getAttribute("src")).toBe(`${REMOTE_URL}/?myScope=models`);
    expect(webview.getAttribute("useragent")).toContain("myScope=models");
  });

  it.each([false, "throw"])("远端不可达(probe=%s):显「远端引擎未就绪」指引,绝不静默回落本机", async (failure) => {
    setRemoteConfigured();
    if (failure === "throw") {
      probeEngineUrlMock.mockImplementation(async () => {
        throw new Error("探活代理不可达");
      });
    } else {
      setRemoteProbeOk(false);
    }
    // 本机引擎在跑(旧口径会渲染本机 webview)——远端生效时不得回落
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    render(<ComfyCanvasStudio />);
    expect(await screen.findByText("远端引擎未就绪", undefined, { timeout: 10000 })).toBeTruthy();
    // 指引含远端地址+测试连接入口(重新测试按钮)
    expect(screen.getByText(new RegExp(REMOTE_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))).toBeTruthy();
    expect(screen.getByRole("button", { name: "重新测试连接" })).toBeTruthy();
    // 稳态断言:无 webview、无本机 src
    await act(async () => undefined);
    expect(document.querySelector("[data-comfy-canvas-webview]")).toBeNull();
  });

  it("保存/清空引擎地址零重启切换(通知面):本机→远端→本机,src 即时跟随", async () => {
    // 起步:无远端配置(sidecar 未跑桩)+本机在跑 → 本机 src
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true,
      state: "ready",
      serviceRunning: true,
      port: 17001,
    });
    const { rerender } = render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("src"))
        .toBe("http://127.0.0.1:17001/"),
      { timeout: 10000 },
    );
    // 设置页保存远端地址 → 广播 → 同一挂载实例 src 切远端(不重进视图)
    setRemoteConfigured();
    setRemoteProbeOk(true);
    act(() => {
      notifyRemoteEngineChanged();
    });
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("src"))
        .toBe(`${REMOTE_URL}/`),
      { timeout: 10000 },
    );
    // 清空回本机 → 再广播 → src 切回本机
    remoteEngineMock.mockImplementation(async () => {
      throw new Error("本地生图服务未运行");
    });
    act(() => {
      notifyRemoteEngineChanged();
    });
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("src"))
        .toBe("http://127.0.0.1:17001/"),
      { timeout: 10000 },
    );
    // rerender 防未卸载告警(全程同一实例)
    rerender(<ComfyCanvasStudio />);
  });

  // ── 1102 复核修回归 ────────────────────────────────────────────────
  // 缺陷:三处本机态面板(installing/!status/not-installed·needs-setup)无
  // remoteActive 旁路——远端生效且探活 ok(src 就绪)时仍拦画布,从未装本机
  // 引擎的 Mac 打开只见「还没安装 ComfyUI 引擎」,破 PRD 验收线「本机不跑不
  // 影响」。既有远端用例本机态全桩 state:"ready",该路径此前零覆盖。
  it.each(["not-installed", "needs-setup"] as const)(
    "远端生效+探活 ok+本机未装(%s):webview 直渲远端,本机安装面板不再拦画布",
    async (state) => {
      setRemoteConfigured();
      setRemoteProbeOk(true);
      (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
        installed: false,
        state,
        serviceRunning: false,
        port: null,
      });
      render(<ComfyCanvasStudio />);
      await waitFor(
        () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
        { timeout: 10000 },
      );
      expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("src"))
        .toBe(`${REMOTE_URL}/`);
      // 本机态面板让路:无安装按钮、无未装文案
      expect(screen.queryByRole("button", { name: /^安装引擎$|^继续安装$/ })).toBeNull();
      expect(screen.queryByText(/还没安装 ComfyUI 引擎|引擎装了一半/)).toBeNull();
    },
  );

  it("远端生效+探活 ok+本机状态未知(getEngineStatus 抛错):webview 直渲远端,「确认中」面板不拦", async () => {
    setRemoteConfigured();
    setRemoteProbeOk(true);
    const client = stubClient({ installed: true, state: "ready", serviceRunning: false, port: 17001 });
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...client,
      getEngineStatus: vi.fn(async () => {
        throw new Error("本地生图服务未运行");
      }),
    };
    render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeTruthy(),
      { timeout: 10000 },
    );
    expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("src"))
      .toBe(`${REMOTE_URL}/`);
    expect(screen.queryByText(/正在确认引擎状态/)).toBeNull();
  });

  it("远端生效+探活 ok+本机安装 job 在途:webview 直渲远端,安装进度面板不拦", async () => {
    // 起步无远端+本机未装:安装按钮在位(本机路径回归锚点)
    const runningJob = {
      jobId: "job-1",
      kind: "install" as const,
      state: "running" as const,
      progress: 40,
      stage: "download" as const,
      message: "下载中",
      report: null,
    };
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: false, state: "not-installed", serviceRunning: false, port: null }),
      installEngine: vi.fn(async () => ({ jobId: "job-1" })),
      getJob: vi.fn(async () => runningJob),
    };
    const { rerender } = render(<ComfyCanvasStudio />);
    const installButton = await screen.findByRole("button", { name: "安装引擎" }, { timeout: 10000 });
    // 点安装→job 恒 running(装到一半用户去配了远端)→本机模式安装进度面板在位
    await act(async () => {
      fireEvent.click(installButton);
    });
    expect(await screen.findByText(/正在安装引擎/, undefined, { timeout: 10000 })).toBeTruthy();
    // 配远端+探活 ok+广播 → src 就绪即直渲远端,安装进度面板让路
    setRemoteConfigured();
    setRemoteProbeOk(true);
    act(() => {
      notifyRemoteEngineChanged();
    });
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("src"))
        .toBe(`${REMOTE_URL}/`),
      { timeout: 10000 },
    );
    expect(screen.queryByText(/正在安装引擎/)).toBeNull();
    rerender(<ComfyCanvasStudio />);
  });

  it("远端地址 A→B 直切(零重启):remoteReady 不沿用 A 的就绪结论,B 未经探活不得直载", async () => {
    const REMOTE_B = "http://192.168.0.102:17000";
    // 起步:远端 A 生效+探活 ok → webview=A
    setRemoteConfigured();
    setRemoteProbeOk(true);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: true, state: "ready", serviceRunning: false, port: 17001,
    });
    const { rerender } = render(<ComfyCanvasStudio />);
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("src"))
        .toBe(`${REMOTE_URL}/`),
      { timeout: 10000 },
    );
    // 直切 B 且探活不可达:旧代码 remoteReady 残留 true→B 未经探活被当就绪
    // 直载(破 R2「不可达显指引,不静默」);修后必须重探,失败=占位指引。
    remoteEngineMock.mockResolvedValue({ url: REMOTE_B, effective: REMOTE_B, source: "settings" });
    setRemoteProbeOk(false);
    probeEngineUrlMock.mockClear();
    act(() => {
      notifyRemoteEngineChanged();
    });
    expect(await screen.findByText("远端引擎未就绪", undefined, { timeout: 10000 })).toBeTruthy();
    // 指引指向 B(非 A 残留),且 B 已被真探活(非沿用结论)
    expect(screen.getByText(new RegExp(REMOTE_B.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))).toBeTruthy();
    await waitFor(() => expect(probeEngineUrlMock).toHaveBeenCalledWith(REMOTE_B), { timeout: 10000 });
    // 断言前的状态就位等待:探活桩被调后远端未就绪态经微任务落 setState 才摘 A 的 webview,
    // 负载下「探活已调≠已卸载」有竞态窗——轮询等卸载到位(不弱化终态断言,到点仍 null 才绿)
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")).toBeNull(),
      { timeout: 10000 },
    );
    // 重探闭环(走同一 engineBase 变更重置机制,B→A→B):不可达稳态下
    // remoteReady 本就 false,「重新测试」按钮不产生状态变化(即时重探靠
    // 10s 轮询,真等不划算)——经 A 往返确定性验证「B 只在探活 ok 后上画布」。
    setRemoteProbeOk(true);
    remoteEngineMock.mockResolvedValue({ url: REMOTE_URL, effective: REMOTE_URL, source: "settings" });
    act(() => {
      notifyRemoteEngineChanged();
    });
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("src"))
        .toBe(`${REMOTE_URL}/`),
      { timeout: 10000 },
    );
    remoteEngineMock.mockResolvedValue({ url: REMOTE_B, effective: REMOTE_B, source: "settings" });
    act(() => {
      notifyRemoteEngineChanged();
    });
    await waitFor(
      () => expect(document.querySelector("[data-comfy-canvas-webview]")!.getAttribute("src"))
        .toBe(`${REMOTE_B}/`),
      { timeout: 10000 },
    );
    rerender(<ComfyCanvasStudio />);
  });

  // ── 1102 S2 测锁定(前端收尾)───────────────────────────────────────
  // 锁死本组件 :691/:724 的 !remoteActive 旁路:远端生效(remoteActive=true)
  // 时即使本机 status.installed=false 也不渲染安装面板——本用例补探活不可达
  // 窗(src=null,无 webview、最易回归弹「安装引擎」的状态):该窗的诚实占位
  // =「远端引擎未就绪」指引,安装按钮/未装文案/安装进度文案一概缺席。既有
  // 复核修用例(:1141 探活 ok+未装 / :1185 探活 ok+安装 job 在途)只锁 src
  // 就绪分支,此处补不可达分支合围。
  it("S2 测锁定:远端生效+本机未装+探活不可达窗=远端未就绪占位,绝不渲染安装面板", async () => {
    setRemoteConfigured();
    setRemoteProbeOk(false);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({
      installed: false,
      state: "not-installed",
      serviceRunning: false,
      port: null,
    });
    render(<ComfyCanvasStudio />);
    expect(await screen.findByText("远端引擎未就绪", undefined, { timeout: 10000 })).toBeTruthy();
    // 安装面板两变体(按钮/进度)零渲染:remoteActive=true 一概旁路
    expect(screen.queryByRole("button", { name: /^安装引擎$|^继续安装$/ })).toBeNull();
    expect(screen.queryByText(/还没安装 ComfyUI 引擎|引擎装了一半/)).toBeNull();
    expect(screen.queryByText(/正在安装引擎/)).toBeNull();
    expect(document.querySelector("[data-comfy-canvas-install]")).toBeNull();
    // 不可达窗不落 webview(不静默直载未探活地址)
    expect(document.querySelector("[data-comfy-canvas-webview]")).toBeNull();
  });
});

describe("buildOverviewOpenScript(工作流阶段自动打开分镜总览 09-10;09-12 单实例协议通道)", () => {
  it("一次性守卫+轮询等 window.app+协议通道优先+带名兜底;分镜图嵌在载荷里", () => {
    const graph = { nodes: [{ id: 1, type: "MyShot" }], links: [] };
    const workflowId = "分镜/0_工作流主线/MY-分镜工作流.json";
    const script = buildOverviewOpenScript(graph, workflowId);

    // 一次性守卫:已开过不再覆盖用户手动切换的工作流
    expect(script).toContain("if (!window.__myOverviewAutoOpened) tryLoad(0)");
    // 轮询等待(新前端 GraphView 异步赋 window.app)+graph 初始化完成
    // (09-11 竞态根修:window.app 早于 graph 就绪,只查方法会在未初始化
    // graph 上 loadGraphData——上游打 "graph accessed before initialization"
    // 且加载半途断掉)
    expect(script).toContain("app.isGraphReady === true");
    expect(script).toContain('typeof app.loadGraphData === "function"');
    expect(script).toContain("setTimeout");
    // 09-12 单实例协议:扩展提供的全局助手优先(绑定库文件+复用既有签)
    // 09-14 manying→my:双锚(新 __myOpenWorkflow 优先,旧 __manyingOpenWorkflow 兜底)
    expect(script).toContain("window.__myOpenWorkflow || window.__manyingOpenWorkflow");
    // 1013 Draft.v2 幽灵根修:opener 返回值接管,kept-modified(Q1a 保用户修改
    // 短路)时转 __myStagePatch 属性级热补丁——不整图重载不碰用户布局
    expect(script).toContain("Promise.resolve(opener(payload)).then");
    expect(script).toContain('result.mode === "kept-modified"');
    expect(script).toContain("window.__myStagePatch(payload.graph)");
    // 助手缺席(旧引擎)先等几拍再带名直载兜底:name=库内相对全路径
    // (loadGraphData 第4参语义;裸文件名落 workflows 根层命中不了库条目)
    expect(script).toContain('app.loadGraphData(payload.graph, true, true, payload.name)');
    expect(script).toContain(JSON.stringify(workflowId));
    // 载荷以对象字面量内嵌,分镜节点在
    expect(script).toContain('"type":"MyShot"');
    // 守卫在实际载入时才置位(app 未出现时后续注入仍可重试)
    expect(script.indexOf("__myOverviewAutoOpened = true")).toBeGreaterThan(
      script.indexOf('typeof app.loadGraphData === "function"'),
    );
  });

  it("单镜回写可强制保留本次内存图,避免同名库条目覆盖 MyGenerated", () => {
    const script = buildOverviewOpenScript(
      { nodes: [{ id: 8, type: "MyGenerated" }] },
      "1_图片/QwenImage2.1/1_文生图/qi21-道劫-t2i.json",
      { force: true, preferIncomingGraph: true },
    );

    expect(script).toContain("if (true) {");
    expect(script).toContain("app.loadGraphData(payload.graph, true, true, payload.name);");
    expect(script.indexOf("if (true) {")).toBeLessThan(
      script.indexOf("const opener = window.__myOpenWorkflow || window.__manyingOpenWorkflow;"),
    );
  });
});

// ── 1203 预看成片「再开耗时」:动作消费快轮询本体(comfy-canvas-bridge-actions)──────────
// 上方组件级三例钉可观察面(1000ms 内派发/在途不叠加/卸载停);这里直测调度器:在途锁是否
// 真跳拍(不排 Promise)只有数 consume 的调用次数才看得出——消费器内部有串行链,没锁时
// getBridgeActions 次数也会被它压住。store 面沿用文件头同款桩(projectState/storeState)。
// 前两例的间隔入参只是取值(传多少走多少),钉的是锁与闩;画布实际传给调度器的间隔由末例钉(1214)。
describe("startSidebarActionPolling(1203 再开耗时:动作消费快轮询本体)", () => {
  it("挂载即首拍;每拍现读项目/章身份传入;清理函数调后不再调", async () => {
    vi.useFakeTimers();
    try {
      const consume = vi.fn(async (_projectId: string | null, _episodeId: string, _isActive: () => boolean) => undefined);
      const stop = startSidebarActionPolling(consume, 500);
      await drainFakeTimers();
      expect(consume).toHaveBeenCalledTimes(1);
      expect(consume).toHaveBeenLastCalledWith("project-a", "episode-1", expect.any(Function));
      // 身份每拍现读(不缓存首拍)
      projectState.activeProjectId = "project-b";
      storeState.novelChapters = [{ id: "chapter-002" }];
      storeState.activeChapterId = "chapter-002"; // D6 后章身份真源=activeChapterId(夹具同步建模)
      await advanceFakeTimers(500);
      expect(consume).toHaveBeenCalledTimes(2);
      expect(consume).toHaveBeenLastCalledWith("project-b", "chapter-002", expect.any(Function));
      stop();
      await advanceFakeTimers(5000);
      expect(consume).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("在途未结清=跳拍不排 Promise(推进 10s 只调 1 次);在途拍 isActive 现比 store、切走又切回=闩住;结清后下一到点才续跑", async () => {
    vi.useFakeTimers();
    try {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const consume = vi.fn((_projectId: string | null, _episodeId: string, _isActive: () => boolean) => gate);
      const stop = startSidebarActionPolling(consume, 500);
      await advanceFakeTimers(10_000);
      expect(consume).toHaveBeenCalledTimes(1);
      // 在途拍的 isActive:现比 store;切走再切回仍为 false(projectChanged 闩,照 5 秒 tick 动作腿)
      const isActive = consume.mock.calls[0][2];
      expect(isActive()).toBe(true);
      projectState.activeProjectId = "project-b";
      projectListeners.forEach((listener) => listener(projectState));
      expect(isActive()).toBe(false);
      projectState.activeProjectId = "project-a";
      projectListeners.forEach((listener) => listener(projectState));
      expect(isActive()).toBe(false);
      // 结清≠立刻补拍(锁内跳过的拍不排队);下一到点才续,且身份现读
      projectState.activeProjectId = "project-b";
      release();
      await drainFakeTimers();
      expect(consume).toHaveBeenCalledTimes(1);
      await advanceFakeTimers(500);
      expect(consume).toHaveBeenCalledTimes(2);
      expect(consume).toHaveBeenLastCalledWith("project-b", "episode-1", expect.any(Function));
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  // 1214 预看成片首开提速:画布传给调度器的间隔由 500 收到 100(入队到被宿主取走 0–500ms → 0–100ms)。
  // 调度器本体的间隔是入参(上两例传多少走多少),组件传多少只有挂载组件才钉得住——所以本例走组件。
  it("画布传给调度器的间隔=100ms(1214 预看成片首开提速):入队刚好错过一拍,99ms 不取、满 100ms 即取走并派发预看成片", async () => {
    vi.useFakeTimers();
    try {
      let lists = 0;
      const list = vi.fn(async () => ({ cursor: 0, queueId: "fast-poll-100ms", items: ++lists === 1 ? [] : [
        { id: 64, kind: "final-video-open", note: "req-100ms", originProjectId: "project-a", originEpisodeId: "episode-1" },
      ] }));
      const bridgeAction = vi.fn(async () => ({ ok: true, message: "" }));
      (window as unknown as { electronAPI?: unknown }).electronAPI = { comfyWorkbench: { bridgeAction } };
      (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
        ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
        getBridgeActions: list,
        ackBridgeActions: vi.fn(async () => 1),
      };
      render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn() }} />);
      await drainFakeTimers();
      expect(list).toHaveBeenCalledTimes(1); // 挂载即首轮(回空):动作在这一拍之后才入队=刚好错过一拍
      expect(bridgeAction).not.toHaveBeenCalled();
      await advanceFakeTimers(99);
      expect(list).toHaveBeenCalledTimes(1); // 下一拍还没到:不取
      await advanceFakeTimers(1);
      expect(list).toHaveBeenCalledTimes(2);
      expect(bridgeAction).toHaveBeenCalledOnce();
      expect(bridgeAction).toHaveBeenCalledWith({
        kind: "final-video-open", note: "req-100ms", originProjectId: "project-a", originEpisodeId: "episode-1",
      });
    } finally {
      cleanup();
      delete (window as unknown as { electronAPI?: unknown }).electronAPI;
      vi.useRealTimers();
    }
  });
});

describe("buildCanvasFitScript(画布满幅矫正 09-11:分镜工作流画布未占满全屏根修)", () => {
  it("一次性守卫+位图错配才动+照上游 resizeCanvas 语义(CSS×dpr→设位图→scale→draw)", () => {
    const script = buildCanvasFitScript();
    // 幂等键(双事件兜底重复注入无害)
    expect(script).toContain("if (window.__myCanvasFit) return");
    expect(script).toContain("window.__myCanvasFit = true");
    // 目标画布=ComfyUI 主画布
    expect(script).toContain('document.querySelector("#graph-canvas")');
    // 错配才动:位图宽高与 CSS×dpr 逐项比对
    expect(script).toContain("Math.max(window.devicePixelRatio || 1, 1)");
    expect(script).toContain("if (c.width === wantW && c.height === wantH) return");
    // 矫正后 ctx 缩放+主动重绘(上游 resizeCanvas 同款收尾)
    expect(script).toContain("ctx.scale(scale, scale)");
    expect(script).toContain("app.canvas.draw(true, true)");
    // 竞态窗口兜底:加载事件+周期巡检有界停
    expect(script).toContain('addEventListener("load", fit)');
    expect(script).toContain("setInterval");
    expect(script).toContain("clearInterval(iv)");
  });
});

describe("ComfyCanvasStudio 音频参考驱动开关(1130 T4 评审①修)", () => {
  /** 主画布 return 前 status 探测异步就位(与既有测试同款 waitFor 口径)。 */
  async function renderWithToggle(h3AudioRefDrive: boolean, onToggle?: (value: boolean) => void) {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 });
    const view = render(
      <ComfyCanvasStudio
        autoOpenOverview
        sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(), onH3AudioRefDriveToggle: onToggle }}
        h3AudioRefDrive={h3AudioRefDrive}
        liveSignals={{ audioRefDrive: h3AudioRefDrive }}
      />,
    );
    const webview = (await waitFor(() => {
      const el = view.container.querySelector("[data-comfy-canvas-webview]") as WebviewElement | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }))!;
    return { view, webview };
  }

  it("传了处理器也不再渲染画布外开关", async () => {
    const onToggle = vi.fn();
    const { view } = await renderWithToggle(false, onToggle);
    expect(view.container.querySelector("[data-comfy-canvas-audio-ref-drive]")).toBeNull();
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("宿主开关真值随载荷注入画布", async () => {
    storeState.novelChapters = [{ id: "c1" }];
    storeState.activeChapterId = "c1";
    const onToggle = vi.fn();
    const { webview } = await renderWithToggle(true, onToggle);
    const scripts: string[] = [];
    webview.executeJavaScript = async (code) => { scripts.push(code); };
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(scripts.some((code) => code.includes('"audioRefDrive":true'))).toBe(true));
    expect(onToggle).not.toHaveBeenCalled();
  });

  it.each(["1", "0", "", "2"])("桥开关严格识别附带参数 %j", async (note) => {
    const onToggle = vi.fn();
    const ack = vi.fn(async () => 1);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) => cursor === 0
        ? { cursor: 1, queueId: `audio-ref-drive-${note}`, items: [
          { id: 1, kind: "set-h3-audio-ref-drive", note, originProjectId: "project-a", originEpisodeId: "episode-1" },
        ] }
        : { cursor, items: [] }),
      ackBridgeActions: ack,
    } as ComfyEngineClient;
    const { container } = render(<ComfyCanvasStudio sidebarActions={{
      onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(), onH3AudioRefDriveToggle: onToggle,
    }} />);
    const webview = await waitFor(() => {
      const el = container.querySelector("[data-comfy-canvas-webview]") as WebviewElement | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    });
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(ack).toHaveBeenCalled());
    if (note === "1" || note === "0") {
      expect(onToggle).toHaveBeenCalledExactlyOnceWith(note === "1");
    } else {
      expect(onToggle).not.toHaveBeenCalled();
    }
    if (note === "") {
      expect(toasts.info).toHaveBeenCalledExactlyOnceWith("出视频时自动带配音:引擎重启后可用");
    } else {
      expect(toasts.info).not.toHaveBeenCalled();
    }
  });

  it("两个画布挂载点同传宿主开关值(评审第 2 轮 F2:imageWorkflow 页 B 画布不恒显关)", () => {
    // 源契约:studio/index.tsx 两处 ComfyCanvasSwap 挂载都必须携宿主态值——
    // A 画布勾选后切 B 画布,受控 checkbox 同步显真,不再误导「下轮不驱动」
    const source = readFileSync(resolve(process.cwd(), "frontend/components/panels/studio/index.tsx"), "utf8");
    expect(source.match(/<ComfyCanvasSwap/g)?.length).toBe(2);
    expect(source.match(/h3AudioRefDrive=\{h3AudioRefDrive\}/g)?.length).toBe(2);
  });

  it("宿主未传开关处理器=不渲染(大模型模块/旧宿主零扰动)", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 });
    const { container } = render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn() }} />);
    await waitFor(() => expect(container.querySelector("[data-comfy-canvas-webview]")).not.toBeNull());
    expect(container.querySelector("[data-comfy-canvas-audio-ref-drive]")).toBeNull();
  });
});

describe("ComfyCanvasStudio 提示词扩写开关(1207,与音频参考开关同款)", () => {
  it.each(["1", "0", "", "2"])("桥开关严格识别附带参数 %j", async (note) => {
    const onToggle = vi.fn();
    const ack = vi.fn(async () => 1);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) => cursor === 0
        ? { cursor: 1, queueId: `prompt-extend-${note}`, items: [
          { id: 1, kind: "set-h3-prompt-extend", note, originProjectId: "project-a", originEpisodeId: "episode-1" },
        ] }
        : { cursor, items: [] }),
      ackBridgeActions: ack,
    } as ComfyEngineClient;
    const { container } = render(<ComfyCanvasStudio sidebarActions={{
      onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(), onH3PromptExtendToggle: onToggle,
    }} />);
    const webview = await waitFor(() => {
      const el = container.querySelector("[data-comfy-canvas-webview]") as WebviewElement | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    });
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(ack).toHaveBeenCalled());
    if (note === "1" || note === "0") {
      expect(onToggle).toHaveBeenCalledExactlyOnceWith(note === "1");
    } else {
      expect(onToggle).not.toHaveBeenCalled();
    }
    if (note === "") {
      expect(toasts.info).toHaveBeenCalledExactlyOnceWith("出视频前扩写提示词:引擎重启后可用");
    } else {
      expect(toasts.info).not.toHaveBeenCalled();
    }
  });

  it("宿主未传处理器=该动作无处理器(旧宿主零扰动)", () => {
    // 源契约:处理器表里该 kind 只在宿主给了 onH3PromptExtendToggle 时才有(与音频参考开关同形)
    const source = readFileSync(resolve(process.cwd(), "frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx"), "utf8");
    expect(source.match(/"set-h3-prompt-extend": \[actions\?\.onH3PromptExtendToggle \?/g)?.length).toBe(1);
  });

  it("宿主开关真值随载荷注入画布(生产路径映射器带 promptExtend)", async () => {
    storeState.novelChapters = [{ id: "c1" }];
    storeState.activeChapterId = "c1";
    const onToggle = vi.fn();
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 });
    const view = render(
      <ComfyCanvasStudio
        autoOpenOverview
        sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(), onH3PromptExtendToggle: onToggle }}
        liveSignals={{ promptExtend: true }}
      />,
    );
    const webview = (await waitFor(() => {
      const el = view.container.querySelector("[data-comfy-canvas-webview]") as WebviewElement | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }))!;
    const scripts: string[] = [];
    webview.executeJavaScript = async (code) => { scripts.push(code); };
    webview.dispatchEvent(new Event("dom-ready"));
    // 载荷 JSON 里带 promptExtend:true,且动作清单里带该开关(toggle 指向同名信号)
    await waitFor(() => expect(scripts.some((code) => code.includes('"promptExtend":true')
      && code.includes('"kind":"set-h3-prompt-extend"'))).toBe(true));
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("宿主接线:StudioView 读宿主开关仓,处理器只改它,并随出片派发与载荷透传", () => {
    // 源契约(studio/index.tsx):处理器=setH3PromptExtend;开关值两处用到——liveSignals 与 start 入参
    const source = readFileSync(resolve(process.cwd(), "frontend/components/panels/studio/index.tsx"), "utf8");
    expect(source.match(/onH3PromptExtendToggle: \(value: boolean\) => \{[^}]*setH3PromptExtend\(value\);/g)?.length).toBe(1);
    expect(source.match(/\bpromptExtend: h3PromptExtend\b/g)?.length).toBe(2); // 载荷 + start 入参各一处
    expect(source.match(/const liveSignals = \{[^}]*\bpromptExtend: h3PromptExtend\b[^}]*\};/g)?.length).toBe(1); // 载荷
    // 1209 AC66:开关值挪进宿主开关仓(制作台的单镜重生成按钮读同一个值),不再是一份组件内状态;
    // 缺省开的初值由仓取共享常量(1209 用户令「默认打开扩写」;仓测试钉住)
    expect(source.match(/const h3PromptExtend = useStoryboardH3VideoHostStore\(\(store\) => store\.promptExtend\);/g)?.length).toBe(1);
    expect(source.match(/const setH3PromptExtend = useStoryboardH3VideoHostStore\(\(store\) => store\.setPromptExtend\);/g)?.length).toBe(1);
    expect(source).not.toMatch(/useState\(H3_PROMPT_EXTEND_DEFAULT\)/);
    expect(H3_PROMPT_EXTEND_DEFAULT).toBe(true);
  });
});

// ── 1201 第三期 T2(R6;C11/1126 令):画布内图片人审——宿主半边 ────────────────
// 人审只有用户本人点击生效:画布动作只是触发,写路径唯一可达于用户点击 handler
// (画布详情浮层 data-act="storyboard-review")→ 暂存 → postActionAwaitable → 本件
// handlerFor 的消费映射 → StudioView.onStoryboardReview(取件校验后调既有唯一写入口
// reviewStoryboardImage)。全链无第二调用方、无自动写面——调用方白名单钉在下方。
describe("第三期 T2 画布内图片人审(宿主半边)", () => {
  it("storyboard-review 动作 → 分发宿主 onStoryboardReview(note=saveId 透传);同 kind 连发逐次送达(豁免去重)", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0
          ? { cursor: 0, queueId: "stage-review", items: [
              { id: 1, kind: "storyboard-review", note: "a".repeat(32), originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 2, kind: "storyboard-review", note: "b".repeat(32), originProjectId: "project-a", originEpisodeId: "episode-1" },
            ] }
          : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async () => 2),
    } as ComfyEngineClient;
    const onStoryboardReview = vi.fn(async (_saveId: string) => undefined);
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(), onStoryboardReview }} />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as
        (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(onStoryboardReview).toHaveBeenCalledTimes(2), { timeout: 10000 });
    expect(onStoryboardReview).toHaveBeenNthCalledWith(1, "a".repeat(32));
    expect(onStoryboardReview).toHaveBeenNthCalledWith(2, "b".repeat(32));
  });

  it("F-2(1202 晚整改;D-7)回执环项带对号键 note=提交时的 note:动作结果随快照下发时逐条带 note(画布侧据此把回执对回自己那一次提交)", async () => {
    const polls = captureActionPolls();
    const push = vi.fn(async (..._args: unknown[]) => true);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0
          ? { cursor: 0, queueId: "stage-review-note", items: [
              { id: 1, kind: "storyboard-review", note: "a".repeat(32), originProjectId: "project-a", originEpisodeId: "episode-1" },
              { id: 2, kind: "storyboard-review", note: "b".repeat(32), originProjectId: "project-a", originEpisodeId: "episode-1" },
            ] }
          : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async () => 2),
      pushBridgeStoryboards: push as unknown as ComfyEngineClient["pushBridgeStoryboards"],
    } as ComfyEngineClient;
    render(<ComfyCanvasStudio sidebarActions={{
      onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(),
      onStoryboardReview: vi.fn(async (saveId: string) => {
        if (saveId === "b".repeat(32)) throw new Error("镜 sb-2 不在当前章分镜");
      }),
    }} />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as
        (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> }) | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(push).toHaveBeenCalledWith([], "episode-1", [], "project-a", []), { timeout: 10000 });
    // 动作已消费后手动打 5s 快照 tick(动作结果环随快照下发),直到环里有两条结果
    const ringOf = (call: unknown[]) => call[4] as Array<{ kind: string; ok: boolean; message: string; note?: string }>;
    await waitFor(async () => {
      await act(async () => { polls.forEach((poll) => poll()); });
      expect(push.mock.calls.some((call) => ringOf(call).length >= 2)).toBe(true);
    }, { timeout: 10000, interval: 300 });
    const ring = ringOf(push.mock.calls.filter((call) => ringOf(call).length >= 2).at(-1)!);
    expect(ring.filter((item) => item.kind === "storyboard-review").map((item) => [item.note, item.ok, item.message]))
      .toEqual([
        ["a".repeat(32), true, ""],
        ["b".repeat(32), false, "镜 sb-2 不在当前章分镜"],
      ]);
  });

  it("宿主未提供人审钩=动作滞留队列不派发(不吞不误执行);钩抛错=失败面可见不静默", async () => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) => ({ cursor, queueId: "stage-review-none", items: [
        { id: 7, kind: "storyboard-review", note: "c".repeat(32), originProjectId: "project-a", originEpisodeId: "episode-1" },
      ] })),
      ackBridgeActions: vi.fn(async () => 0),
    } as ComfyEngineClient;
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn() }} />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as HTMLElement | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(toasts.error).toHaveBeenCalled(), { timeout: 10000 });
    expect(String(toasts.error.mock.calls.at(-1)?.[0])).toContain("storyboard-review");

    toasts.error.mockClear();
    cleanup();
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) => ({ cursor, queueId: "stage-review-fail", items: [
        { id: 8, kind: "storyboard-review", note: "d".repeat(32), originProjectId: "project-a", originEpisodeId: "episode-1" },
      ] })),
      ackBridgeActions: vi.fn(async () => 1),
    } as ComfyEngineClient;
    render(<ComfyCanvasStudio sidebarActions={{
      onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(),
      onStoryboardReview: vi.fn(async () => { throw new Error("分镜 sb-1 没有可人审的分镜图"); }),
    }} />);
    const webview2 = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as HTMLElement | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    webview2.dispatchEvent(new Event("dom-ready"));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith("分镜 sb-1 没有可人审的分镜图"), { timeout: 10000 });
  });

  it("1207 R-F2:收据损坏持续 60 秒,提示不刷屏;键修好后下一拍照常派发", async () => {
    // 假时钟=限频看 Date.now()。captureActionPolls(100) 截住的快轮询拍不排进时钟,逐拍手动打、
    // 假钟每拍跟着走 100ms(600 拍=60 秒)。
    vi.useFakeTimers();
    try {
      const polls = captureActionPolls(100);
      window.localStorage.setItem("mystudio-comfy-action-receipts-v1", "broken");
      const onGenerateImages = vi.fn();
      (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
        ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
        getBridgeActions: vi.fn(async (cursor: number) => ({ cursor, queueId: "receipt-broken-rate-limit", items: [
          { id: 1, kind: "generate-images", originProjectId: "project-a", originEpisodeId: "episode-1" },
        ] })),
        ackBridgeActions: vi.fn(async () => 1),
      } as ComfyEngineClient;
      render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages, onGenerateVideos: vi.fn() }} />);
      await drainFakeTimers();
      for (let beat = 0; beat < 600; beat += 1) {
        polls.forEach((poll) => poll());
        await advanceFakeTimers(100);
      }
      const hits = toasts.error.mock.calls
        .filter((call) => String(call[0]).includes("制作动作收据无法安全保存"));
      expect(hits.length).toBeLessThanOrEqual(3);
      // 原因消失(键修好)→ 下一拍照常派发
      window.localStorage.removeItem("mystudio-comfy-action-receipts-v1");
      polls.forEach((poll) => poll());
      await drainFakeTimers();
      expect(onGenerateImages).toHaveBeenCalledOnce();
    } finally {
      window.localStorage.removeItem("mystudio-comfy-action-receipts-v1");
      vi.useRealTimers();
    }
  });

  it("仅本人点击·调用方白名单:reviewStoryboardImage 的引用面恒为既定清单(WorkbenchTab 旧 UI 调用点+画布人审钩+定义/类型/装配),无第三处写调用", () => {
    const frontendRoot = resolve(process.cwd(), "frontend");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
        const full = resolve(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.|\.spec\.|__tests__/.test(full)) files.push(full);
      }
    };
    walk(frontendRoot);
    const referencing = files
      .filter((file) => /\breviewStoryboardImage\b/.test(readFileSync(file, "utf8")))
      .map((file) => relative(frontendRoot, file).split(sep).join("/"))
      .sort();
    // 清单即白名单:1201 现数=WorkbenchTab 一处 UI 调用点(:82 选择器/:875 传给旧页
    // 人审面板);本阶段新增=components/panels/studio/index.tsx 的画布人审钩;其余为
    // 定义(storyboard-slice)/类型(studio-store-types)/装配(studio-store)/仅注释提及
    // (studio-storyboard-types)。多出任何一件=出现第三处写调用面,须停下重审
    expect(referencing).toEqual([
      "components/panels/studio/WorkbenchTab.tsx",
      "components/panels/studio/index.tsx",
      "stores/studio/storyboard-slice.ts",
      "stores/studio/studio-store-types.ts",
      "stores/studio/studio-store.ts",
      "types/studio-storyboard-types.ts",
    ]);
  });

  it("仅本人点击·宿主人审钩无轮询/定时/订阅触发路径:写入口只在 onStoryboardReview 钩体内调用一次,钩体零定时器", () => {
    const source = readFileSync(resolve(process.cwd(), "frontend/components/panels/studio/index.tsx"), "utf8");
    // 代码面(剥注释):计数只数真代码,说明文字里点到函数名不算
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).toContain('onStoryboardReview: async (saveId: string) => {');
    // 按花括号配对截出钩体
    const start = source.indexOf("onStoryboardReview: async (saveId: string) => {");
    const bodyOpen = source.indexOf("{", start);
    let depth = 0;
    let bodyEnd = -1;
    for (let i = bodyOpen; i < source.length; i += 1) {
      if (source[i] === "{") depth += 1;
      else if (source[i] === "}" && (depth -= 1) === 0) { bodyEnd = i + 1; break; }
    }
    expect(bodyEnd).toBeGreaterThan(bodyOpen);
    const body = source.slice(start, bodyEnd);
    expect(body).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|\.subscribe\(/);
    expect(body).not.toMatch(/useEffect/);
    // F-8(1202 晚整改;主会话代裁 D-9:只改指不变弱):钩体接的是抽出的函数 runCanvasStoryboardReview
    // (全文件只有钩体这一处触达);取件路由/异项目章拒/镜不在章拒/参数一致的行为例在
    // canvas-stage-hooks.test.ts,此处钉抽出件的源码形状
    expect(body.match(/runCanvasStoryboardReview\(/g)?.length).toBe(1);
    expect(code.match(/runCanvasStoryboardReview\(/g)?.length).toBe(1);
    expect(code).toMatch(/import \{[^}]*\brunCanvasStoryboardReview\b[^}]*\} from "\.\/canvas-stage-hooks";/);
    const hooks = readFileSync(resolve(process.cwd(), "frontend/components/panels/studio/canvas-stage-hooks.ts"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(hooks).toContain("export async function runCanvasStoryboardReview(");
    expect(hooks.match(/"\/comfy\/bridge\/stage\/review"/g)?.length).toBe(1); // 取件路由(文档路由被用;取件即吊销)
    expect(hooks).toMatch(/stash\.projectId !== projectId \|\| stash\.episodeId !== episodeId/); // 异项目 stash 被拒
    expect(hooks).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|\.subscribe\(|useEffect/); // 抽出件零定时器
    // 写入口在钩体内恰一次;全文件写调用也恰这一处(旧页人审面板走 WorkbenchTab 的 onReviewImage)
    expect(body.match(/reviewStoryboardImage\(/g)?.length).toBe(1);
    expect(code.match(/(?<!\.)reviewStoryboardImage\(/g)?.length).toBe(1);
    // 钩是 sidebarActions 对象的直接成员,该对象只传给两个画布挂载点(不进任何 effect);
    // 画布侧只经 handlerFor 消费映射触达(ComfyCanvasStudio)
    const actionsOpen = code.indexOf("const sidebarActions = {");
    expect(actionsOpen).toBeGreaterThan(-1);
    expect(code.indexOf("onStoryboardReview: async (saveId: string) => {")).toBeGreaterThan(actionsOpen);
    expect(code.match(/sidebarActions=\{sidebarActions\}/g)?.length).toBe(2);
    const canvas = readFileSync(resolve(process.cwd(), "frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx"), "utf8");
    expect(canvas).toContain('"storyboard-review": [actions?.onStoryboardReview]');
    // 映射件内只有这一处触达(消费映射本身;零自动调用)
    expect(canvas.match(/onStoryboardReview/g)?.length).toBe(2); // 类型声明 1 + 映射 1
  });
});

// ── 1201 第三期 T3(R7;U-P8①):画布内文档编辑保存——宿主半边 ─────────────────
// 画布编辑浮层「保存」→ 暂存 → postActionAwaitable("stage-doc-save", saveId) → 本件
// handlerFor 消费映射 → StudioView.onStageDocSave:取件、校验身份 → 既有三型保存管线
// saveWorkflowNodeDocument(与 App 编辑浮层同一函数;scriptPlan 结构审计不过即拦、分镜表
// 校验不过禁存)。零 App 之外的写入:桥暂存件是唯一中间面,宿主取件即吊销。
describe("第三期 T3 画布内文档编辑保存(宿主半边)", () => {
  // 代码面(剥注释):源码契约只数真代码
  const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const mountCanvas = async (
    sidebarActions: NonNullable<Parameters<typeof ComfyCanvasStudio>[0]>["sidebarActions"],
    items: unknown[],
  ) => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0 ? { cursor: 0, queueId: "stage-doc", items } : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async () => items.length),
    } as ComfyEngineClient;
    render(<ComfyCanvasStudio sidebarActions={sidebarActions} />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as HTMLElement | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    webview.dispatchEvent(new Event("dom-ready"));
  };

  it("stage-doc-save 动作 → 分发宿主 onStageDocSave(note=saveId 透传);同 kind 连发逐次送达(豁免去重)", async () => {
    const onStageDocSave = vi.fn(async (_saveId: string) => undefined);
    await mountCanvas(
      { onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(), onStageDocSave },
      [
        { id: 1, kind: "stage-doc-save", note: "e".repeat(32), originProjectId: "project-a", originEpisodeId: "episode-1" },
        { id: 2, kind: "stage-doc-save", note: "f".repeat(32), originProjectId: "project-a", originEpisodeId: "episode-1" },
      ],
    );
    await waitFor(() => expect(onStageDocSave).toHaveBeenCalledTimes(2), { timeout: 10000 });
    expect(onStageDocSave).toHaveBeenNthCalledWith(1, "e".repeat(32));
    expect(onStageDocSave).toHaveBeenNthCalledWith(2, "f".repeat(32));
  });

  it("宿主未提供保存钩=滞留可见不吞;钩抛错(审计/校验不过)=失败原因可见不静默", async () => {
    await mountCanvas({ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn() }, [
      { id: 9, kind: "stage-doc-save", note: "a".repeat(32), originProjectId: "project-a", originEpisodeId: "episode-1" },
    ]);
    await waitFor(() => expect(toasts.error).toHaveBeenCalled(), { timeout: 10000 });
    expect(String(toasts.error.mock.calls.at(-1)?.[0])).toContain("stage-doc-save");

    toasts.error.mockClear();
    cleanup();
    const auditMessage = "导演规划结构不合格：缺少固定二级标题";
    await mountCanvas({
      onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(),
      onStageDocSave: vi.fn(async () => { throw new Error(auditMessage); }),
    }, [
      { id: 10, kind: "stage-doc-save", note: "b".repeat(32), originProjectId: "project-a", originEpisodeId: "episode-1" },
    ]);
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(auditMessage), { timeout: 10000 });
  });

  it("源码契约(F-8 改指抽出模块,只改指不变弱): index.tsx 保存钩只接线到 runCanvasStageDocSave;取件路由/身份校验/既有保存管线在 canvas-stage-hooks 内恰一次且 source=canvas;两件零定时器;宿主侧全文分支与 NodeDocViewer 挂点保留(存量画布兜底)", () => {
    const source = readFileSync(resolve(process.cwd(), "frontend/components/panels/studio/index.tsx"), "utf8");
    const code = strip(source);
    const marker = "onStageDocSave: async (saveId: string) => {";
    expect(code).toContain(marker);
    const start = code.indexOf(marker);
    const bodyOpen = code.indexOf("{", start);
    let depth = 0;
    let bodyEnd = -1;
    for (let i = bodyOpen; i < code.length; i += 1) {
      if (code[i] === "{") depth += 1;
      else if (code[i] === "}" && (depth -= 1) === 0) { bodyEnd = i + 1; break; }
    }
    const body = code.slice(start, bodyEnd);
    // 薄断言:钩体接的是抽出的函数(全文件只有钩体这一处触达;import 自抽出模块)
    expect(body.match(/runCanvasStageDocSave\(/g)?.length).toBe(1);
    expect(code.match(/runCanvasStageDocSave\(/g)?.length).toBe(1);
    expect(code).toMatch(/import \{[^}]*\brunCanvasStageDocSave\b[^}]*\} from "\.\/canvas-stage-hooks";/);
    expect(body).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|\.subscribe\(|useEffect/);
    expect(body).not.toMatch(/saveAgentWorkData\(\s*"/);    // 钩内零直写:落库只经保存管线
    // 三条保证改指新模块(行为例=canvas-stage-hooks.test.ts:参数一致/异项目章拒;此处钉源码形状)
    const hooks = strip(readFileSync(resolve(process.cwd(), "frontend/components/panels/studio/canvas-stage-hooks.ts"), "utf8"));
    const fnMarker = "export async function runCanvasStageDocSave(";
    expect(hooks).toContain(fnMarker);
    const fnStart = hooks.indexOf(fnMarker);
    const fnOpen = hooks.indexOf("{", fnStart);
    let fnDepth = 0;
    let fnEnd = -1;
    for (let i = fnOpen; i < hooks.length; i += 1) {
      if (hooks[i] === "{") fnDepth += 1;
      else if (hooks[i] === "}" && (fnDepth -= 1) === 0) { fnEnd = i + 1; break; }
    }
    const fn = hooks.slice(fnStart, fnEnd);
    expect(fn).toContain("throw new Error"); // 确认截到的是函数体
    expect(fn).toContain("/comfy/bridge/stage/doc");     // 取件:sidecar 暂存(文档路由被用;取件即吊销)
    expect(fn).toMatch(/stash\.projectId !== projectId \|\| stash\.episodeId !== episodeId/); // 异项目 stash 被拒
    expect(fn).toMatch(/saveWorkflowNodeDocument\(/);     // 既有保存管线,不另写保存器
    expect(fn).toMatch(/source: "canvas"/);                // 画布来源(F-6 的画布 JSON 可读拒绝靠它)
    expect(fn).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|\.subscribe\(|useEffect/);
    expect(fn).not.toMatch(/saveAgentWorkData\(\s*"/);   // 抽出件零直写
    expect(hooks.match(/saveWorkflowNodeDocument\(/g)?.length).toBe(1); // 模块内恰一处管线调用
    // 宿主侧 script/scriptPlan「全文」分支保留(kept-modified 存量画布仍可能发 view-doc)
    expect(source).toContain("setDocNodeId(stageKey);");
    expect(source).toContain("<NodeDocViewer");
    const canvas = readFileSync(resolve(process.cwd(), "frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx"), "utf8");
    expect(canvas).toContain('"stage-doc-save": [actions?.onStageDocSave]');
  });

  it("保存管线单源:落库/审计/替换分镜只在 saveWorkflowNodeDocument 内(App 编辑浮层与画布钩共用,零第二保存器)", () => {
    const editor = strip(readFileSync(resolve(process.cwd(), "frontend/components/panels/studio/useWorkflowNodeEditor.ts"), "utf8"));
    const marker = "export async function saveWorkflowNodeDocument(";
    const start = editor.indexOf(marker);
    expect(start).toBeGreaterThan(-1);
    // 签名的参数表自带花括号(input: {…}):先跳过整个参数表与返回类型,再取函数体的开花括号
    const paramsOpen = editor.indexOf("(", start);
    const stack: string[] = [];
    let paramsEnd = -1;
    for (let i = paramsOpen; i < editor.length; i += 1) {
      const ch = editor[i];
      if (ch === "(" || ch === "{" || ch === "[") stack.push(ch);
      else if (ch === ")" || ch === "}" || ch === "]") {
        stack.pop();
        if (stack.length === 0) { paramsEnd = i; break; }
      }
    }
    expect(paramsEnd).toBeGreaterThan(paramsOpen);
    // 返回类型 Promise<{ message: string }> 也带花括号:体开花括号=签名结尾那个 "{"
    const signatureTail = "): Promise<{ message: string }> {";
    const tailAt = editor.indexOf(signatureTail, paramsEnd);
    expect(tailAt).toBe(paramsEnd); // 参数表收尾的 ")" 即签名结尾段的起点
    const bodyOpen = tailAt + signatureTail.length - 1;
    let depth = 0;
    let bodyEnd = -1;
    for (let i = bodyOpen; i < editor.length; i += 1) {
      if (editor[i] === "{") depth += 1;
      else if (editor[i] === "}" && (depth -= 1) === 0) { bodyEnd = i + 1; break; }
    }
    const body = editor.slice(start, bodyEnd);
    expect(body).toContain("throw new Error"); // 确认截到的是函数体(不是参数表)
    const outside = editor.slice(0, start) + editor.slice(bodyEnd);
    for (const call of ["saveAgentWorkData\\(", "auditDirectorPlanStructure\\(", "replaceStoryboardsForEpisode\\(", "saveScriptPlan\\(", "parseDirectorPlan\\("]) {
      const re = new RegExp(call, "g");
      expect(body.match(re)?.length ?? 0, call).toBeGreaterThan(0);
      expect(outside.match(re) ?? [], `${call} 不得出现在管线之外`).toEqual([]);
    }
  });
});

// ── 1201 第三期 R8(T4;主会话 1202 裁定):画布内预看成片——渲染层分发面 ──────────────
// 桥动作 final-video-open(note=requestId)经既有 comfy-workbench:bridge-action 通道进
// 主进程(不另起通道);版本清单由宿主推进暂存槽、画布浮层回显,宿主只在推暂存失败时 toast。
describe("第三期 R8 预看成片(渲染层分发)", () => {
  const mountWithActions = async (items: unknown[]) => {
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeActions: vi.fn(async (cursor: number) =>
        cursor === 0 ? { cursor: 0, queueId: "final-video", items } : { cursor, items: [] }),
      ackBridgeActions: vi.fn(async () => items.length),
    } as ComfyEngineClient;
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn() }} />);
    const webview = (await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as HTMLElement | null;
      if (!el) throw new Error("webview 未挂");
      return el;
    }, { timeout: 10000 }))!;
    webview.dispatchEvent(new Event("dom-ready"));
  };

  it("final-video-open 动作 → comfyWorkbench.bridgeAction(kind/note=requestId/origin 透传);回执空串不弹 toast", async () => {
    const bridgeAction = vi.fn(async () => ({ ok: true, message: "" }));
    (window as unknown as { electronAPI?: unknown }).electronAPI = { comfyWorkbench: { bridgeAction } };
    try {
      await mountWithActions([
        { id: 31, kind: "final-video-open", note: "req-1202-a", originProjectId: "project-a", originEpisodeId: "episode-1" },
      ]);
      await waitFor(() => expect(bridgeAction).toHaveBeenCalledTimes(1), { timeout: 10000 });
      expect(bridgeAction).toHaveBeenCalledWith({
        kind: "final-video-open", note: "req-1202-a", originProjectId: "project-a", originEpisodeId: "episode-1",
      });
      expect(toasts.info).not.toHaveBeenCalled();
    } finally {
      delete (window as { electronAPI?: unknown }).electronAPI;
    }
  });

  it("宿主回执带原因(推暂存失败)=toast 透出;IPC 抛错=可读失败不静默", async () => {
    const failing = vi.fn(async () => ({ ok: false, message: "成片清单读取失败:sidecar down" }));
    (window as unknown as { electronAPI?: unknown }).electronAPI = { comfyWorkbench: { bridgeAction: failing } };
    try {
      await mountWithActions([
        { id: 32, kind: "final-video-open", note: "req-1202-b", originProjectId: "project-a", originEpisodeId: "episode-1" },
      ]);
      await waitFor(() => expect(toasts.info).toHaveBeenCalledWith("成片清单读取失败:sidecar down"), { timeout: 10000 });
    } finally {
      delete (window as { electronAPI?: unknown }).electronAPI;
    }
  });

  it("无 comfyWorkbench 通道(旧宿主)=动作滞留可见(不吞不误执行)", async () => {
    await mountWithActions([
      { id: 33, kind: "final-video-open", note: "req-1202-c", originProjectId: "project-a", originEpisodeId: "episode-1" },
    ]);
    await waitFor(() => expect(toasts.error).toHaveBeenCalled(), { timeout: 10000 });
    expect(String(toasts.error.mock.calls.at(-1)?.[0])).toContain("final-video-open");
  });

  it("旧钩 onOpenFinalVideo 保留不删(零删除;待装机验收后清死钩)——映射仍在且不再被新画布路径触达", () => {
    const source = readFileSync(resolve(process.cwd(), "frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx"), "utf8");
    expect(source).toContain('"open-final-video": [actions?.onOpenFinalVideo]');
    expect(source).toContain('"final-video-open"');
  });

  // 1215 预看成片首开提速(桥 AC-3):画布界面装好、错开几秒后给主进程发一次预读。
  // 只把 setTimeout / clearTimeout 换成假时钟(4 秒延迟由用例推进),其余定时器照旧走真时间。
  const settleCanvasReady = async (element: unknown) => {
    const wv = element as HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> };
    wv.executeJavaScript = vi.fn(async () => true);
    await act(async () => { wv.dispatchEvent(new Event("did-stop-loading")); });
    await waitFor(() => expect(document.querySelector("[data-comfy-canvas-loading]")).toBeNull(), { timeout: 10000 });
  };

  it("画布界面装好 4 秒后发一次 final-video-prewarm(当前项目 + 当前章);装好之前不发", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const previousChapter = storeState.activeChapterId; // 本文件的 studio / project 仓是手写替身(项目固定 project-a)
    storeState.activeChapterId = "chapter-009";
    const bridgeAction = vi.fn(async (_payload: { kind: string; note: string; originProjectId: string; originEpisodeId: string }) => ({ ok: true, message: "" }));
    (window as unknown as { electronAPI?: unknown }).electronAPI = { comfyWorkbench: { bridgeAction } };
    try {
      await mountWithActions([]);
      const wv = document.querySelector("[data-comfy-canvas-webview]")!;
      await act(async () => { vi.advanceTimersByTime(30_000); });
      expect(bridgeAction).not.toHaveBeenCalled(); // 界面没装好(覆盖层还在)=不开始计时
      expect(document.querySelector("[data-comfy-canvas-loading]")).toBeTruthy();
      await settleCanvasReady(wv);
      // 装好那一刻起计时(4 秒的边界由钩自己的例子守;假时钟在这里跟着真实时间走,不再卡 3999)
      await act(async () => { vi.advanceTimersByTime(5_000); });
      await act(async () => { vi.advanceTimersByTime(60_000); });
      expect(bridgeAction.mock.calls).toEqual([[
        { kind: "final-video-prewarm", note: "", originProjectId: "project-a", originEpisodeId: "chapter-009" },
      ]]);
    } finally {
      vi.useRealTimers();
      delete (window as { electronAPI?: unknown }).electronAPI;
      storeState.activeChapterId = previousChapter;
    }
  });

  it("大模型模块的画布(纯浏览)装好以后也不发预读", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const bridgeAction = vi.fn(async (_payload: { kind: string; note: string; originProjectId: string; originEpisodeId: string }) => ({ ok: true, message: "" }));
    (window as unknown as { electronAPI?: unknown }).electronAPI = { comfyWorkbench: { bridgeAction } };
    try {
      (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 });
      render(<ComfyCanvasStudio myScope="models" />);
      const wv = (await waitFor(() => {
        const el = document.querySelector("[data-comfy-canvas-webview]") as HTMLElement | null;
        if (!el) throw new Error("webview 未挂");
        return el;
      }, { timeout: 10000 }))!;
      // 1221 加固:挂载后引擎地址解析会让 src 重建几次,每次重建 [src] 效应都把装载覆盖层重新
      // 武装;地址落定之前就派发「加载完成」,稍后的重建会把覆盖层盖回来(慢 runner 上如此)。
      // 先等地址落到 src 上、再把随之的重建在 act 里排空,然后才派发。
      await waitFor(() => { expect(wv.getAttribute("src")).toContain("127.0.0.1:17007"); }, { timeout: 10000 });
      await drainFakeTimers();
      await settleCanvasReady(wv);
      await act(async () => { vi.advanceTimersByTime(60_000); });
      expect(bridgeAction.mock.calls.filter(([payload]) => payload.kind === "final-video-prewarm")).toEqual([]);
    } finally {
      vi.useRealTimers();
      delete (window as { electronAPI?: unknown }).electronAPI;
    }
  });
});

// ── 1207 AC-2(design §3.2):派发前先消化回写——画布接线。有状态依赖的动作(generate-images 等读 store 分镜)
// 派发前先读一次回写收件箱(把刚出、还没落账的图先落账);预看成片 final-video-open 免等(不然会被一笔
// 回写落账卡住「点了就出」)。回写收件箱的读取是回空清单的计数桩,落盘不在例里。
describe("WP-8 派发前先消化回写(1207 AC-2):画布接线", () => {
  it("有状态依赖的动作派发前先读一次回写收件箱,预看成片不读", async () => {
    // 两个间隔都截住手动打:5 秒拍自己也读回写收件箱,真定时器漏进来会冲掉「派发之前读了没有」的次序断言
    const polls = captureActionPolls(100, 5000);
    const calls: string[] = [];
    // 编号递增(真 sidecar 的队列编号不复用):同一个编号复用会撞上消费器的派发收据,被当成已派发
    let queued: Array<{ id: number; kind: string }> = [];
    const getBridgeWritebacks = vi.fn(async (cursor: number) => { calls.push("writebacks"); return { cursor, items: [] }; });
    const list = vi.fn(async (cursor: number) => (queued.length > 0
      ? {
        cursor: 0,
        queueId: "wp8-flush-before-dispatch",
        items: queued.map((action) => ({
          ...action,
          note: action.kind === "final-video-open" ? "req-wp8" : undefined,
          originProjectId: "project-a", originEpisodeId: "episode-1",
        })),
      }
      : { cursor, items: [] }));
    const ack = vi.fn(async (upTo: number) => { queued = []; return upTo; });
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17007 }),
      getBridgeWritebacks,
      getBridgeActions: list,
      ackBridgeActions: ack,
    } as ComfyEngineClient;
    const onGenerateImages = vi.fn(() => calls.push("dispatch:generate-images"));
    const bridgeAction = vi.fn(async () => { calls.push("dispatch:final-video-open"); return { ok: true, message: "" }; });
    (window as unknown as { electronAPI?: unknown }).electronAPI = { comfyWorkbench: { bridgeAction } };
    try {
      render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages, onGenerateVideos: vi.fn() }} />);
      await waitFor(() => expect(list).toHaveBeenCalled(), { timeout: 10000 });
      // 打一拍,并让这一拍的 promise 链整个走完(真宏任务让行,微任务链在下一个宏任务前必排空)
      const fire = async (poll: () => void) => {
        await act(async () => { poll(); });
        await act(async () => { await new Promise<void>((resolve) => window.setTimeout(resolve, 0)); });
      };
      // 分家(同 R-F3 例):逐个打一拍,动作列表(getBridgeActions)被调的那条就是 100 毫秒拍(快轮询)。
      // 分家期间队列为空;5 秒拍打了会读一次回写收件箱,故分家后清记录再断言。
      let fastTick: (() => void) | undefined;
      for (const poll of polls) {
        const listsBefore = list.mock.calls.length;
        await fire(poll);
        if (list.mock.calls.length > listsBefore) fastTick = poll;
      }
      if (!fastTick) throw new Error("没截到动作消费的 100 毫秒拍");
      calls.length = 0;
      // ① 有状态依赖的动作:读回写收件箱在处理函数之前
      queued = [{ id: 1, kind: "generate-images" }];
      await fire(fastTick);
      expect(calls).toEqual(["writebacks", "dispatch:generate-images"]);
      // ② 预看成片(final-video-open)免等:处理之前没有读回写收件箱
      calls.length = 0;
      queued = [{ id: 2, kind: "final-video-open" }];
      await fire(fastTick);
      expect(calls).toEqual(["dispatch:final-video-open"]);
      expect(bridgeAction).toHaveBeenCalledOnce();
    } finally {
      delete (window as unknown as { electronAPI?: unknown }).electronAPI;
    }
  });
});

// 1210 第五期第二段 WP-3:画布「章节音频」面板与单镜详情音频区的宿主接线——处理器表加十行、
// 5 秒 tick 的快照推送多带 audio 块与分镜行三个字段。只加例;既有例一条不动。
describe("第五期第二段 WP-3 章节音频宿主接线", () => {
  const AUDIO_KINDS = [
    "chapter-audio-import", "chapter-audio-generate", "chapter-audio-bind-batch", "chapter-audio-update",
    "chapter-audio-discard-batch", "chapter-audio-refresh-assets",
    "shot-sfx-import", "shot-sfx-generate", "shot-queue-retry", "shot-queue-cancel",
  ];
  const audioState: BridgeAudioPanelState = {
    manifestReady: true, revision: 3, status: "已加载", error: null, busy: false,
    bindings: [], generating: null,
    batch: { phase: "idle", total: 0, done: 0, candidates: [] },
    score: { phase: "idle", abcText: null, error: null },
    cover: { phase: "idle", assets: [], selectedAssetId: null, error: null },
    defaults: { style: "calm guzheng", lyrics: "[intro]" },
  };

  it("⑬ 处理器表里十个音频种类字面量各恰一次(表里只加行)", () => {
    const source = readFileSync(resolve(process.cwd(), "frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx"), "utf8");
    const start = source.indexOf("const handlers: Record<string");
    expect(start).toBeGreaterThan(-1);
    const table = source.slice(start, source.indexOf("\n        };", start));
    for (const kind of AUDIO_KINDS) {
      expect(table.split(`"${kind}": [`).length - 1, kind).toBe(1);
    }
  });

  it("⑭ 挂了两个取数回调:一次 tick 后推送入参带 audio(等于取数回调的返回)与行内三字段", async () => {
    storeState.storyboards = [{ id: "sb-a", index: 1, episodeId: "chapter-a" }];
    const getChapterAudioPanelState = vi.fn(() => audioState);
    const getShotAudioFields = vi.fn(() => ({ voiceBound: true, sfxBound: false, queueAction: "retry" as const }));
    const push = vi.fn(async (..._args: unknown[]) => true);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready" }),
      pushBridgeStoryboards: push as unknown as ComfyEngineClient["pushBridgeStoryboards"],
    };
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn(), getChapterAudioPanelState, getShotAudioFields }} />);
    await waitFor(() => expect(push).toHaveBeenCalled(), { timeout: 10000 });
    const call = push.mock.calls.at(-1)!;
    expect(call[5]).toEqual(audioState);
    expect(call[0]).toEqual([expect.objectContaining({ id: "sb-a", voiceBound: true, sfxBound: false, queueAction: "retry" })]);
    expect(getShotAudioFields).toHaveBeenCalledWith(expect.objectContaining({ id: "sb-a" }));
  });

  it("⑮ 没挂这两个取数回调:推送不带 audio(第 6 参是 null 或缺席)、请求体里没有 audio 键、行内没有那三个键", async () => {
    storeState.storyboards = [{ id: "sb-a", index: 1, episodeId: "chapter-a" }];
    const push = vi.fn(async (..._args: unknown[]) => true);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready" }),
      pushBridgeStoryboards: push as unknown as ComfyEngineClient["pushBridgeStoryboards"],
    };
    render(<ComfyCanvasStudio sidebarActions={{ onGenerateImages: vi.fn(), onGenerateVideos: vi.fn() }} />);
    await waitFor(() => expect(push).toHaveBeenCalled(), { timeout: 10000 });
    const call = push.mock.calls.at(-1)!;
    expect(call[5] ?? null).toBeNull();
    const [row] = call[0] as Array<Record<string, unknown>>;
    expect(row).not.toHaveProperty("voiceBound");
    expect(row).not.toHaveProperty("sfxBound");
    expect(row).not.toHaveProperty("queueAction");
    // 请求体这一层:假 fetch 记下入参——第 6 参为 null 时不带 audio 键,带了真值才带
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return new Response(JSON.stringify({ updatedAt: 1 }), { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    setComfySidecarLivenessProbeForTests(async () => true);
    try {
      const client = createHttpComfyEngineClient() as unknown as StoryboardsPushWithLastActions;
      await client.pushBridgeStoryboards([{ id: "sb-a", label: "S01" }], "episode-1", [], "project-a", [], null);
      await client.pushBridgeStoryboards([{ id: "sb-a", label: "S01", voiceBound: true, queueAction: "retry" }], "episode-1", [], "project-a", [], audioState);
    } finally {
      setComfySidecarLivenessProbeForTests(null);
      vi.unstubAllGlobals();
    }
    expect(bodies[0]).not.toHaveProperty("audio");
    expect((bodies[0]!.shots as unknown[])[0]).not.toHaveProperty("voiceBound");
    expect(bodies[1]).toMatchObject({ audio: audioState, shots: [{ id: "sb-a", voiceBound: true, queueAction: "retry" }] });
  });
});

// 1214(1204 详设 X2):画布侧栏章节徽章显示章名——宿主 5 秒拍的快照推送多带当前章章名(可选第 7 参;取内存里的
// 章记录,不碰存盘读口;拿不到=不带,调用面与改前相同)。⑯⑰=宿主这一层;⑱⑲=贯通例(真宿主 tick → 真门面请求体
// → 真 sidecar(python 子进程)→ GET 快照 → 真侧栏徽章)。只加例;既有例一条不动。
describe("画布侧栏章节徽章显示章名(1214)宿主接线与贯通", () => {
  type PushArgs = Parameters<StoryboardsPushWithLastActions["pushBridgeStoryboards"]>;

  /** 挂载画布、等首拍、截住 5 秒拍的推送入参 */
  async function mountAndCapturePush() {
    const push = vi.fn(async (..._args: unknown[]) => true);
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = {
      ...stubClient({ installed: true, state: "ready" }),
      pushBridgeStoryboards: push as unknown as ComfyEngineClient["pushBridgeStoryboards"],
    };
    const view = render(<ComfyCanvasStudio />);
    await waitFor(() => expect(push).toHaveBeenCalled(), { timeout: 10000 });
    return { args: push.mock.calls.at(-1) as unknown as PushArgs, view };
  }

  /** 真门面:把推送入参变成真请求体(假 fetch 只负责截住;请求体这一层的做法同上面 ⑮) */
  async function requestBodyOf(args: PushArgs): Promise<Record<string, unknown>> {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return new Response(JSON.stringify({ updatedAt: 1 }), { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    setComfySidecarLivenessProbeForTests(async () => true);
    try {
      await (createHttpComfyEngineClient() as unknown as StoryboardsPushWithLastActions)
        .pushBridgeStoryboards(...args);
    } finally {
      setComfySidecarLivenessProbeForTests(null);
      vi.unstubAllGlobals();
    }
    return bodies[0]!;
  }

  /** 真 sidecar:推送体喂给 python 子进程里的 bridge_sidepanel.update(调用同 image_gen/server.py 的路由层),
   *  回 GET /comfy/bridge/storyboards 给的那份快照。 */
  function snapshotFromRealSidecar(pushBody: Record<string, unknown>): Record<string, unknown> {
    const script = [
      "import json, sys",
      "from comfyui import bridge_sidepanel",
      "body = json.load(sys.stdin)",
      "bridge_sidepanel.reset_for_tests()",
      "bridge_sidepanel.update(body.get('shots') or [], body)",
      "json.dump(bridge_sidepanel.snapshot(), sys.stdout, ensure_ascii=False)",
    ].join("\n");
    const run = spawnSync("python3", ["-B", "-c", script], {
      cwd: process.cwd(), encoding: "utf8", input: JSON.stringify(pushBody),
      env: { ...process.env, PYTHONPATH: "backend" },
    });
    if (run.error || run.status !== 0) throw new Error(`sidecar 子进程失败:${run.error?.message ?? run.stderr}`);
    return JSON.parse(run.stdout) as Record<string, unknown>;
  }

  /** 真侧栏:my_nodes/web/sidebar.js 的 renderShotsPane 吃一份快照 → 页签根元素
   *  (剥 ES 模块语法后 vm 直跑,theme 依赖全桩;装载法同 lib/comfyui/comfy/comfy-action-origin.test.ts) */
  function renderSidebarWith(snapshot: Record<string, unknown>): HTMLElement {
    const make = () => document.createElement("div");
    const context = vm.createContext({
      window: {}, document,
      app: { registerExtension: vi.fn() }, BRIDGE_URL: "http://bridge",
      THEME: { accent: "#6ea8fe", accentDim: "rgba(0,0,0,.2)", text2: "#9aa4b2", line: "#333a45", ok: "#4ade80", pending: "#fbbf24", idle: "#7d8ba1" },
      ICONS: new Proxy({}, { get: () => "M0 0" }),
      fetchShots: async () => snapshot, fetchJson: async () => snapshot, // 两回取数读同一端点
      snapshotOrigin: () => "", myScope: () => "studio", syncMySettingsFlags: () => {},
      sectionLabel: make, paneStatus: make, progressBar: make, collapseGroup: make,
      statusBadge: () => document.createElement("span"), icon: () => document.createElement("span"),
      actionButton: () => document.createElement("button"),
      bindSelectedProject: async () => ({ ok: true, message: "" }),
      applyShotToSelection: () => ({ ok: true, message: "" }),
    });
    const source = readFileSync(resolve(process.cwd(), "backend/comfyui/my_nodes/web/sidebar.js"), "utf8")
      .replace(/^import\s+[\s\S]*?from\s+"[^"]+";\s*$/gm, "")
      .replace(/export\s*\{[^}]+\};/g, "");
    vm.runInContext(`${source}\nglobalThis.renderPane = renderShotsPane;`, context);
    const pane = document.createElement("div");
    (context as unknown as { renderPane: (element: HTMLElement) => void }).renderPane(pane);
    return pane;
  }

  /** 章节徽章文字=页签首子(胶囊)的第二个子(圆点之后) */
  const badgeTextOf = (pane: HTMLElement) => pane.firstElementChild?.children[1]?.textContent;

  it("跨章总数超过桥上限时，保留当前章末尾的镜和没有章号的人审行", async () => {
    storeState.activeChapterId = "chapter-001";
    storeState.storyboards = [
      ...Array.from({ length: 500 }, (_, index) => ({ id: `other-${index}`, index, episodeId: "chapter-0010" })),
      { id: "legacy", index: 1, mediaRef: { kind: "image", path: "project-file://pending.png" } },
      { id: "current", index: 2, episodeId: "chapter-001" },
    ];
    const { args } = await mountAndCapturePush();
    const snapshot = snapshotFromRealSidecar(await requestBodyOf(args));
    expect(snapshot.shots).toEqual([
      expect.objectContaining({ id: "legacy", humanApproved: false }),
      expect.objectContaining({ id: "current", episodeId: "chapter-001" }),
    ]);
  });

  it("单章自身超过 500 镜不截断，不向人审传残缺清单", async () => {
    storeState.activeChapterId = "chapter-001";
    storeState.storyboards = Array.from({ length: 501 }, (_, index) => ({
      id: `current-${index}`, index, episodeId: "chapter-001",
    }));
    const { args } = await mountAndCapturePush();
    expect(args[0]).toHaveLength(501);
    const body = await requestBodyOf(args);
    expect(() => snapshotFromRealSidecar(body)).toThrow("shots 超过 500 条上限");
  });

  it("⑯ 一次 tick 后推送入参带章名:第 7 参=章记录的 title(去空白),第 2 参=代号;没挂音频取数回调时第 6 参是 null", async () => {
    storeState.storyboards = [{ id: "sb-a", index: 1, episodeId: "chapter-001" }];
    storeState.novelChapters = [{ id: "chapter-001", title: "  第一章 雨夜  " }, { id: "chapter-002", title: "第二章 追凶" }];
    storeState.activeChapterId = "chapter-001"; // D6 后章身份真源=activeChapterId(夹具同步建模)
    const { args } = await mountAndCapturePush();
    expect(args[1]).toBe("chapter-001");
    expect(args[0]).toEqual([expect.objectContaining({ id: "sb-a", episodeId: "chapter-001" })]);
    expect(args[6]).toBe("第一章 雨夜");
    expect(args[5] ?? null).toBeNull();
  });

  it("⑰ 章记录不在内存、或 title 是空白:推送不带第 7 参(调用面与改前相同,5 参)", async () => {
    storeState.activeChapterId = "chapter-001"; // D6 后章身份真源=activeChapterId(夹具同步建模)
    storeState.novelChapters = [];
    const absent = await mountAndCapturePush();
    expect(absent.args[1]).toBe("chapter-001");
    expect(absent.args.length).toBe(5);
    absent.view.unmount();
    storeState.novelChapters = [{ id: "chapter-001", title: "   " }];
    const blank = await mountAndCapturePush();
    expect(blank.args.length).toBe(5);
  });

  it("⑱ 贯通:真宿主 tick → 真门面请求体 → 真 sidecar → GET 快照 → 真侧栏徽章显示章名", async () => {
    storeState.storyboards = [{ id: "sb-a", index: 1, episodeId: "chapter-001" }];
    storeState.novelChapters = [{ id: "chapter-001", title: "  第一章 雨夜  " }];
    storeState.activeChapterId = "chapter-001"; // D6 后章身份真源=activeChapterId(夹具同步建模)
    const { args } = await mountAndCapturePush();
    const pushBody = await requestBodyOf(args);
    const snapshot = snapshotFromRealSidecar(pushBody);
    expect(snapshot.currentEpisodeTitle).toBe("第一章 雨夜"); // 请求体经 sidecar 清洗后仍在快照里
    const pane = renderSidebarWith(snapshot);
    await vi.waitFor(() => expect(badgeTextOf(pane)).toBe("第一章 雨夜"));
    expect(pane.firstElementChild?.getAttribute("title")).toBe("第一章 雨夜 · chapter-001");
  });

  it("⑲ 贯通·回落:章记录不在内存 → 请求体与快照一路不带章名 → 徽章照旧显示代号、不留空白", async () => {
    storeState.storyboards = [{ id: "sb-a", index: 1, episodeId: "chapter-001" }];
    storeState.novelChapters = [];
    storeState.activeChapterId = "chapter-001"; // D6 后章身份真源=activeChapterId(夹具同步建模)
    const { args } = await mountAndCapturePush();
    const pushBody = await requestBodyOf(args);
    expect(pushBody).not.toHaveProperty("currentEpisodeTitle");
    const snapshot = snapshotFromRealSidecar(pushBody);
    expect(snapshot).not.toHaveProperty("currentEpisodeTitle");
    const pane = renderSidebarWith(snapshot);
    await vi.waitFor(() => expect(badgeTextOf(pane)).toBe("chapter-001"));
  });
});

// 1217(1216 收尾档 §10 T3):单镜「进入图工作流」——宿主把镜号交下来,画布就绪即按绑定模板
// 打开本镜图片工作流,并在图上追加「漫影 成图回写」节点(预填本镜),不是只显示画布自恢复的分镜工作流。
describe("openShotImage(1217:进入图工作流)", () => {
  it("按图生图模板开画布,脚本里带成图回写节点与本镜号;开完回调宿主清目标", async () => {
    storeState.storyboards = [{
      id: "sb-a", index: 1, episodeId: "episode-1", prompt: "剑修立于竹林。",
      mediaRef: { kind: "image", path: "project-file://frame.jpg" },
    }];
    storeState.novelChapters = [];
    storeState.activeChapterId = undefined;
    templateContentMock.mockResolvedValueOnce(JSON.stringify({
      last_node_id: 2, last_link_id: 0,
      nodes: [{ id: 2, type: "SaveImage", pos: [0, 0], size: [320, 260], order: 0, widgets_values: ["out"] }],
      links: [], groups: [], config: {}, extra: {}, version: 0.4,
    }));
    (window as { comfyEngine?: ComfyEngineClient }).comfyEngine = stubClient({ installed: true, state: "ready", serviceRunning: true, port: 17006 });
    const opened = vi.fn();
    render(<ComfyCanvasStudio openShotImage="sb-a" onOpenShotImageOpened={opened} />);
    const webview = await waitFor(() => {
      const el = document.querySelector("[data-comfy-canvas-webview]") as HTMLElement & { executeJavaScript?: (code: string) => Promise<void> };
      if (!el) throw new Error("webview not mounted");
      return el;
    }, { timeout: 10000 });
    const scripts: string[] = [];
    webview.executeJavaScript = async (code) => { scripts.push(code); };
    webview.dispatchEvent(new Event("dom-ready"));
    await waitFor(
      () => expect(templateContentMock).toHaveBeenCalledWith("repo:1_图片/QwenImage2.1/2_图生图/qi21-道劫-i2i.json"),
      { timeout: 10000 },
    );
    await waitFor(
      () => expect(scripts.some((script) => script.includes("MyGenerated") && script.includes("sb-a"))).toBe(true),
      { timeout: 10000 },
    );
    await waitFor(() => expect(opened).toHaveBeenCalled(), { timeout: 10000 });
  });
});
