// @vitest-environment jsdom
// 节点头区反馈行的终态回写(1206 R-A 付费动作防连点 design §3.1 第 4 条;行为本体是
// 1128 二期 R4-反馈 design §9.2.4 第 3 条):宿主回执 ok:false → 头区反馈行「失败:<消息>」
// + 一条画布提示。给既有行为补的行为例——钉住「宿主拦下付费动作时按失败结局回执」在
// 画布侧的落点(画布侧零改动:反馈行三态不动、不新增状态)。
// 装载写法照同目录 stage-node-menu.test.ts 的 loadStageNode(vm 剥 import 装真
// stage-node.js);轮询器的取快照函数与 2000 毫秒拍都换成假的,由本例手动触发那一拍。
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

type StageAction = { kind: string; label: string };
type Payload = { key: string; actions: StageAction[] };
type Surfaces = { resident: StageAction[]; more: StageAction[]; context: StageAction[] };
type PopoverItem = { action: StageAction; text: string; disabled: boolean; note: string; checked?: boolean };
const { popoverItemsOf, resolveStageSurfaces, runningSignalOf } = await import(resolve("backend/comfyui/my_nodes/web/stage-actions.mjs")) as {
  popoverItemsOf: (surfaces: Surfaces, kind: "more" | "tier") => PopoverItem[];
  resolveStageSurfaces: (payload: Partial<Payload> & { own?: StageAction[] }) => Surfaces;
  runningSignalOf: (payload: Payload) => boolean | undefined;
};
const { closeStagePopover, openStagePopover, syncStagePopover } = await import(resolve("backend/comfyui/my_nodes/web/stage-menu.js")) as {
  closeStagePopover: () => void;
  openStagePopover: (input: { anchor: HTMLElement; kind: "more" | "tier"; items: PopoverItem[]; onActivate: (button: HTMLButtonElement) => void }) => void;
  syncStagePopover: (node: unknown) => void;
};
type ActionNote = { state: string; kind: string; at: number; message?: string };
type StageNode = {
  properties: { myOriginProjectId: string; myOriginEpisodeId: string; myStage: Payload };
  size: number[];
  __myDomBody?: { el: HTMLElement; naturalH: number };
  __myActionNote?: ActionNote;
  onNodeCreated: () => void;
};

type HostWindow = {
  app: { canvas: { graph: { _nodes: unknown[] } } };
  /** applyLastActions 末尾派发回执事件的出口(浏览器里是真 EventTarget;这里只记调用) */
  dispatchEvent: Mock<(event: CustomEvent) => boolean>;
  /** 单镜详情层的在途查询口(stage-ui/detail.js 挂;例里直接设) */
  __myDetailPending?: () => boolean;
};

/** 等轮询那一拍的 Promise 链走完(取数 → 归因派发 → 收尾,共几拍微任务;空转几轮宏任务) */
async function settlePoll(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function loadStageNode(graphNodes: unknown[], snapshot: () => unknown) {
  const extensions: Array<{ setup: () => Promise<void>; beforeRegisterNodeDef: (type: unknown, data: unknown) => Promise<void> }> = [];
  // 轮询器那一拍的回调(setInterval 换成假的后由本例手动触发)
  const pollTicks: Array<() => void> = [];
  const myToast = vi.fn();
  const ui = { key: "test", render: () => "" };
  const hostWindow: HostWindow = {
    app: { canvas: { graph: { _nodes: graphNodes } } },
    dispatchEvent: vi.fn(() => true),
  };
  // 取数替身单独建:例要数它被调了几次
  const bridgeFetch = vi.fn(async () => ({ ok: true, json: async () => snapshot() }));
  const context = vm.createContext({
    window: hostWindow, document, Element,
    postAction: vi.fn(), openDetail: vi.fn(), myPrompt: vi.fn(async () => null as string | null), myToast,
    localStorage: { getItem: vi.fn(() => null), setItem: vi.fn() },
    onMarkdownReady: vi.fn(), renderMarkdown: (markdown: string) => markdown,
    openStagePopover, closeStagePopover, syncStagePopover,
    popoverItemsOf, resolveStageSurfaces, runningSignalOf,
    app: { registerExtension: (extension: typeof extensions[number]) => extensions.push(extension), canvas: { setDirty: vi.fn() } },
    THEME: {}, CINEMA_TOKENS: { status: {} }, SIZE: { hardMax: 760, defaultSize: 520 },
    esc: (value: unknown) => String(value ?? ""),
    requestAnimationFrame: vi.fn(() => 1), cancelAnimationFrame: vi.fn(),
    workbenchAvailability: () => ({ available: true }),
    scriptUI: ui, directorPlanUI: ui, assetsUI: ui, storyboardTableUI: ui,
    storyboardPanelUI: ui, shotProductionUI: ui, workbenchUI: ui,
    // 轮询器的取快照函数与定时器换成假的;桥地址常量随 import 一起被剥,一并给值
    BRIDGE_URL: "http://bridge.test",
    bridgeFetch,
    // applyLastActions 末尾派发回执事件用的构造器:vm 上下文里没有全局,显式给 jsdom 环境现成的那个
    CustomEvent,
    setInterval: (callback: () => void) => { pollTicks.push(callback); return 1; },
  });
  const source = readFileSync(resolve("backend/comfyui/my_nodes/web/stage-node.js"), "utf8")
    .replace(/^import .*;$/gm, "");
  vm.runInContext(source, context);
  const renderActionNote = (context.window as { __myActionNoteRender?: (node: unknown) => void }).__myActionNoteRender;
  if (typeof renderActionNote !== "function") throw new Error("__myActionNoteRender 未挂到 window");
  return { extensions, pollTicks, myToast, renderActionNote, window: hostWindow, bridgeFetch };
}

afterEach(() => { closeStagePopover(); document.body.replaceChildren(); document.head.replaceChildren(); });

describe("stage node action receipt", () => {
  it("shows the failed receipt as「失败:<消息>」in the head action note after the host reports ok:false", async () => {
    const submittedAt = Date.now() - 5000;
    const message = "上一笔付费生成还没跑完(道劫手册下含审核),这次点击没有执行;等它完成后再点";
    const snapshot = {
      lastActions: [{ kind: "generate-director-plan", originEpisodeId: "chapter-a", ok: false, message, at: Date.now() }],
    };
    const graphNodes: unknown[] = [];
    const loaded = loadStageNode(graphNodes, () => snapshot);
    await loaded.extensions[0]!.setup();
    class Node {
      properties = { myOriginProjectId: "project-a", myOriginEpisodeId: "chapter-a", myStage: { key: "scriptPlan", actions: [{ kind: "generate-director-plan", label: "生成导演规划" }] } };
      size = [520, 520];
      addDOMWidget(_name: string, _type: string, el: HTMLElement) { document.body.append(el); return {}; }
    }
    await loaded.extensions[0]!.beforeRegisterNodeDef(Node, { name: "MyStage" });
    const node = new Node() as unknown as StageNode;
    node.onNodeCreated();
    graphNodes.push(node);
    // 画布提交成功后节点带的反馈(bridge-action.js 的 setActionNote 经渲染钩写入头区)
    node.__myActionNote = { state: "submitted", kind: "generate-director-plan", at: submittedAt };
    loaded.renderActionNote(node);
    const row = node.__myDomBody!.el.querySelector<HTMLElement>(".ms-action-note")!;
    expect(row.dataset.state).toBe("submitted");
    expect(row.textContent).toMatch(/^已提交 \d{2}:\d{2}:\d{2}$/);

    // 轮询器那一拍:快照带一条失败回执
    expect(loaded.pollTicks).toHaveLength(1);
    loaded.pollTicks[0]!();
    await vi.waitFor(() => expect(row.textContent).toBe(`失败:${message}`));
    expect(row.dataset.state).toBe("failed");
    expect(node.__myActionNote).toMatchObject({ state: "failed", kind: "generate-director-plan", message });
    expect(loaded.myToast).toHaveBeenCalledWith(`制作动作执行失败:${message}`, { kind: "error" });
  });

  // 1210 P3(甲-6):单镜详情点了动作钮之后,回执要回到动作行状态字。两件前提打在这里:
  // ①轮询器守卫多看「详情层有在途动作」一项;②取到快照后把 lastActions 派发出事件。

  it("keeps the 2s poller fetching while the shot-detail layer reports a pending action, with no queue slots and no submitted note row on the page", async () => {
    // 空态章的形态:单镜视频生产节点无镜可列(页面上没有 queue 活位),图里也没有带在途反馈的节点
    const loaded = loadStageNode([], () => ({ lastActions: [] }));
    await loaded.extensions[0]!.setup();
    expect(loaded.pollTicks).toHaveLength(1);
    expect(document.querySelector('.my-stage-body [data-live="queue"]')).toBeNull();
    expect(document.querySelector('.ms-action-note[data-state="submitted"]')).toBeNull();
    // 详情层有在途且未超时的动作:守卫第三项放行 → 这一拍取数
    loaded.window.__myDetailPending = () => true;
    loaded.pollTicks[0]!();
    await vi.waitFor(() => expect(loaded.bridgeFetch).toHaveBeenCalledTimes(1));
    await settlePoll();
    // 可查询口回假(认领后/超时后):三项皆无 → 下一拍空转,不增
    loaded.window.__myDetailPending = () => false;
    loaded.pollTicks[0]!();
    await settlePoll();
    expect(loaded.bridgeFetch).toHaveBeenCalledTimes(1);
    // 对照:可查询口再回真,同一拍回调照取数(上一拍的「不增」是守卫放的结果,不是轮询器停了)
    loaded.window.__myDetailPending = () => true;
    loaded.pollTicks[0]!();
    await vi.waitFor(() => expect(loaded.bridgeFetch).toHaveBeenCalledTimes(2));
  });

  it("dispatches the fetched lastActions on window as「my:bridge-last-actions」after the poller gets a snapshot", async () => {
    const lastActions = [{
      kind: "open-shot-image", note: "shot-1", ok: false, message: "该镜没有可用的画面", at: Date.now(), originEpisodeId: "chapter-a",
    }];
    const loaded = loadStageNode([], () => ({ lastActions })); // 图里没有节点:头区归因循环空转,派发照发
    await loaded.extensions[0]!.setup();
    // 节点头区有一条在途反馈行=守卫的旧路放行(本例只钉派发,不借详情在途那一项)
    const noteRow = document.createElement("div");
    noteRow.className = "ms-action-note";
    noteRow.dataset.state = "submitted";
    document.body.append(noteRow);
    loaded.pollTicks[0]!();
    await vi.waitFor(() => expect(loaded.window.dispatchEvent).toHaveBeenCalledTimes(1));
    const event = loaded.window.dispatchEvent.mock.calls[0]![0];
    expect(event.type).toBe("my:bridge-last-actions");
    expect(event.detail).toEqual(lastActions);
  });
});
