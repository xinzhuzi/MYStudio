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
import { afterEach, describe, expect, it, vi } from "vitest";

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

function loadStageNode(graphNodes: unknown[], snapshot: () => unknown) {
  const extensions: Array<{ setup: () => Promise<void>; beforeRegisterNodeDef: (type: unknown, data: unknown) => Promise<void> }> = [];
  // 轮询器那一拍的回调(setInterval 换成假的后由本例手动触发)
  const pollTicks: Array<() => void> = [];
  const myToast = vi.fn();
  const ui = { key: "test", render: () => "" };
  const context = vm.createContext({
    window: { app: { canvas: { graph: { _nodes: graphNodes } } } }, document, Element,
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
    bridgeFetch: vi.fn(async () => ({ ok: true, json: async () => snapshot() })),
    setInterval: (callback: () => void) => { pollTicks.push(callback); return 1; },
  });
  const source = readFileSync(resolve("backend/comfyui/my_nodes/web/stage-node.js"), "utf8")
    .replace(/^import .*;$/gm, "");
  vm.runInContext(source, context);
  const renderActionNote = (context.window as { __myActionNoteRender?: (node: unknown) => void }).__myActionNoteRender;
  if (typeof renderActionNote !== "function") throw new Error("__myActionNoteRender 未挂到 window");
  return { extensions, pollTicks, myToast, renderActionNote };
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
});
