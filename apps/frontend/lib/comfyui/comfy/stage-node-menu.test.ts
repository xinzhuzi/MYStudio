// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";

type MenuOption = { content: string; disabled?: boolean; callback: () => unknown };
type StageAction = { kind: string; label: string; noteKey?: string; paid?: boolean; more?: boolean; stop?: boolean; replaces?: string; group?: string; toggle?: string };
type Payload = { key: string; actions: StageAction[]; imageBatchRunning?: boolean; h3VideoBatchRunning?: boolean; audioRefDrive?: boolean };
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
type StageNode = {
  properties: { myOriginProjectId: string; myOriginEpisodeId: string; myStage: Payload };
  flags?: { collapsed?: boolean };
  size: number[];
  __myDomBody?: { el: HTMLElement; naturalH: number };
  onNodeCreated: () => void;
  getExtraMenuOptions: (canvas: null, options: MenuOption[]) => void;
};
const imageActions: StageAction[] = [
  { kind: "generate-images", label: "一键生图" },
  { kind: "generate-images-force", label: "重出全部画面", paid: true, more: true },
  { kind: "generate-images-stop", label: "停止生图", stop: true, replaces: "generate-images" },
  { kind: "auto-bind-assets", label: "自动绑定素材", more: true },
  { kind: "chapter-pipeline-start", label: "章流水线", more: true },
  { kind: "daoyan-import", label: "导入导演台视频", more: true },
];
const videoActions: StageAction[] = [
  { kind: "generate-videos", label: "生成视频草稿", more: true },
  { kind: "h3-start", label: "出片 · 草稿(480P)", noteKey: "480p", group: "出片" },
  { kind: "h3-start", label: "出片 · 正式(960P)", noteKey: "960p", group: "出片" },
  { kind: "h3-stop", label: "停止出片", stop: true, replaces: "h3-start" },
  { kind: "h3-import-orphans", label: "导入已出的 H3 视频", more: true },
  { kind: "h3-archive-backfill", label: "把媒体库里的 H3 视频挂回分镜", more: true },
  { kind: "open-final-video", label: "预看成片" },
];

function loadStageNode(hintNodes: unknown[] = []) {
  const extensions: Array<{ setup: () => Promise<void>; beforeRegisterNodeDef: (type: unknown, data: unknown) => Promise<void> }> = [];
  const postAction = vi.fn();
  const openDetail = vi.fn();
  const myPrompt = vi.fn(async () => null as string | null);
  const openStagePopover = vi.fn();
  const closeStagePopover = vi.fn();
  const syncStagePopover = vi.fn();
  const ui = { key: "test", render: () => "" };
  const context = vm.createContext({
    window: { app: { canvas: { graph: { _nodes: hintNodes } } } }, document, Element, postAction, openDetail, myPrompt,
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
  });
  const source = readFileSync(resolve("backend/comfyui/my_nodes/web/stage-node.js"), "utf8")
    .replace(/^import .*;$/gm, "");
  vm.runInContext(`${source}\nglobalThis.stageTest = { stageHTML, wireActions, renderDomBody };`, context);
  const stageTest = context.stageTest as {
    stageHTML: (payload: Payload) => string;
    wireActions: (node: StageNode, el: HTMLElement) => void;
    renderDomBody: (node: StageNode) => void;
  };
  async function createNode(payload: Payload) {
    class Node {
      properties = { myOriginProjectId: "project-a", myOriginEpisodeId: "chapter-a", myStage: payload };
      size = [520, 520];
      addDOMWidget(_name: string, _type: string, el: HTMLElement) { document.body.append(el); return {}; }
    }
    await extensions[0]!.beforeRegisterNodeDef(Node, { name: "MyStage" });
    const node = new Node() as unknown as StageNode;
    node.onNodeCreated();
    return node;
  }
  return { extensions, postAction, openDetail, myPrompt, openStagePopover, closeStagePopover, syncStagePopover, stageTest, createNode };
}

afterEach(() => { closeStagePopover(); document.body.replaceChildren(); document.head.replaceChildren(); });

describe("stage node menus", () => {
  it("opens canvas hints only from the question button, including after note configuration", async () => {
    class Note {
      id = 9999;
      type = "MarkdownNote";
      widgets_values = ["速查说明"];
      onConfigure() {}
    }
    const originalConfigure = vi.spyOn(Note.prototype, "onConfigure");
    const note = new Note();
    const loaded = loadStageNode([note]);
    await loaded.extensions[0]!.setup();
    expect(document.querySelector("#my-canvas-hints")).toBeNull();
    const fab = document.querySelector<HTMLButtonElement>("#my-canvas-hints-fab")!;
    expect(fab).not.toBeNull();
    expect(fab.textContent).toBe("?");
    await loaded.extensions[0]!.beforeRegisterNodeDef(Note, { name: "MarkdownNote" });
    note.onConfigure();
    expect(originalConfigure).toHaveBeenCalledOnce();
    expect(document.querySelector("#my-canvas-hints")).toBeNull();
    fab.click();
    expect(document.querySelector("#my-canvas-hints")?.textContent).toContain("速查说明");
    const close = document.querySelector<HTMLButtonElement>("#my-canvas-hints .ms-hints-x")!;
    expect(close.title).toBe("关闭(? 钮可唤回)");
    close.click();
    note.onConfigure();
    expect(document.querySelector("#my-canvas-hints")).toBeNull();
    fab.click();
    expect(document.querySelector("#my-canvas-hints")).not.toBeNull();
  });

  // 1210 P2(甲-2):「?」钮挪到右下、卡在钮上方展开(右上被页签条与「任务队列」浮板压住)。
  // jsdom 不排版,读的是注入样式表 #my-stage-dom-styles 的文本(首个环节节点挂载时注入)。
  it("places the question button at the bottom right and unfolds the hints card above it", async () => {
    const loaded = loadStageNode();
    await loaded.extensions[0]!.setup();
    await loaded.createNode({ key: "storyboard", actions: imageActions });
    const sheet = document.querySelector<HTMLStyleElement>("#my-stage-dom-styles")!.textContent!;
    const fabRule = sheet.match(/#my-canvas-hints-fab\{[^}]*\}/)![0];
    const cardRule = sheet.match(/#my-canvas-hints\{[^}]*\}/)![0];
    expect(fabRule).toContain("bottom:110px");
    expect(fabRule).not.toContain("top:");
    expect(cardRule).toContain("bottom:150px");
    expect(cardRule).not.toContain("top:");
  });

  it.each([true, false])("shows the host audio reference state %s and posts its opposite from more", async (audioRefDrive) => {
    const loaded = loadStageNode();
    loaded.openStagePopover.mockImplementation(openStagePopover);
    const action = { kind: "set-h3-audio-ref-drive", label: "出视频时自动带配音", toggle: "audioRefDrive", more: true };
    const node = await loaded.createNode({
      key: "remotionProduction", actions: [...videoActions, action], audioRefDrive,
    });
    node.__myDomBody!.el.querySelector<HTMLButtonElement>("[data-more]")!.click();
    const button = document.querySelector<HTMLButtonElement>('.ms-popover [data-kind="set-h3-audio-ref-drive"]')!;
    expect(button).not.toBeNull();
    expect(button.parentElement!.lastElementChild).toBe(button);
    expect(button.textContent).toBe(audioRefDrive ? `${action.label} ✓` : action.label);
    expect(button.getAttribute("role")).toBe("menuitemcheckbox");
    expect(button.getAttribute("aria-checked")).toBe(String(audioRefDrive));
    button.click();
    expect(loaded.postAction).toHaveBeenCalledExactlyOnceWith(
      action.kind, audioRefDrive ? "0" : "1", button, "project-a", "chapter-a",
    );
    expect(node.properties.myStage.audioRefDrive).toBe(audioRefDrive);
    expect(document.querySelector(".ms-popover")).toBeNull();
  });

  it("retains context actions when addDOMWidget fails", async () => {
    const loaded = loadStageNode();
    class Node {
      properties = {
        myOriginProjectId: "project-a", myOriginEpisodeId: "chapter-a",
        myStage: { key: "storyboard", actions: [
          { kind: "generate-images", label: "一键生图" },
          { kind: "generate-images-stop", label: "停止生图" },
        ] },
      };
      addDOMWidget() { throw new Error("DOM widget unavailable"); }
    }
    await loaded.extensions[0]!.beforeRegisterNodeDef(Node, { name: "MyStage" });
    const node = new Node() as Node & {
      onNodeCreated: () => void;
      __myDomBody?: unknown;
      getExtraMenuOptions: (canvas: null, options: MenuOption[]) => void;
    };
    node.onNodeCreated();
    expect(node.__myDomBody).toBeUndefined();
    const options: MenuOption[] = [];
    node.getExtraMenuOptions(null, options);
    expect(options.map(({ content }) => content)).toEqual([
      "漫影 · 详情", "漫影 · 一键生图", "漫影 · 停止生图",
    ]);
  });

  it.each([false, true, undefined])("renders storyboard resident row and context for running=%s", async (running) => {
    const loaded = loadStageNode();
    const node = await loaded.createNode({ key: "storyboard", actions: imageActions, imageBatchRunning: running });
    const row = node.__myDomBody!.el.querySelector(".ms-actions")!;
    expect(Array.from(row.querySelectorAll<HTMLElement>("[data-kind]"), (button) => button.dataset.kind))
      .toEqual(["view-doc", running ? "generate-images-stop" : "generate-images"]);
    expect(row.querySelectorAll("[data-more]")).toHaveLength(1);
    expect(row.lastElementChild?.getAttribute("data-more")).toBe("1");
    const options: MenuOption[] = [];
    node.getExtraMenuOptions(null, options);
    expect(options.map(({ content }) => content)).toEqual([
      "漫影 · 详情", ...imageActions.filter((action) => running !== false || !action.stop).map((action) => `漫影 · ${action.label}`),
    ]);
  });

  it.each([false, true, undefined])("renders video resident row and context for running=%s", async (running) => {
    const loaded = loadStageNode();
    const node = await loaded.createNode({ key: "remotionProduction", actions: videoActions, h3VideoBatchRunning: running });
    const row = node.__myDomBody!.el.querySelector(".ms-actions")!;
    expect(Array.from(row.querySelectorAll<HTMLElement>("[data-kind]"), (button) => button.dataset.kind))
      .toEqual(running ? ["view-doc", "h3-stop", "open-final-video"] : ["view-doc", "open-final-video"]);
    expect(row.querySelectorAll("[data-tier-group]")).toHaveLength(running ? 0 : 1);
    expect(row.querySelectorAll("[data-more]")).toHaveLength(1);
    expect(row.lastElementChild?.getAttribute("data-more")).toBe("1");
    const options: MenuOption[] = [];
    node.getExtraMenuOptions(null, options);
    expect(options.map(({ content }) => content)).toEqual([
      "漫影 · 详情", ...videoActions.filter((action) => running !== false || !action.stop).map((action) => `漫影 · ${action.label}`),
    ]);
  });

  it("routes both popover kinds through the same activation function", async () => {
    const loaded = loadStageNode();
    const payload = { key: "remotionProduction", actions: videoActions, h3VideoBatchRunning: false };
    const node = await loaded.createNode(payload);
    const el = node.__myDomBody!.el;
    const surfaces = resolveStageSurfaces({ ...payload, own: [{ kind: "view-doc", label: "详情", noteKey: payload.key }] });
    el.querySelector<HTMLButtonElement>("[data-tier-group]")!.click();
    expect(loaded.openStagePopover).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: "tier", items: popoverItemsOf(surfaces, "tier"),
    }));
    const tierCall = loaded.openStagePopover.mock.calls.at(-1)![0] as { onActivate: (button: HTMLButtonElement) => void };
    const button = document.createElement("button");
    button.className = "ms-btn";
    button.dataset.kind = "h3-start";
    button.dataset.note = "960p";
    button.dataset.label = "出片 · 正式(960P)";
    tierCall.onActivate(button);
    expect(loaded.postAction).toHaveBeenCalledWith("h3-start", "960p", button, "project-a", "chapter-a");
    expect(loaded.postAction.mock.calls[0]).toHaveLength(5);
    expect((button as HTMLButtonElement & { __myOriginNode?: StageNode }).__myOriginNode).toBe(node);
    el.querySelector<HTMLButtonElement>("[data-more]")!.click();
    expect(loaded.openStagePopover).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: "more", items: popoverItemsOf(surfaces, "more"),
    }));
  });

  it("uses the composer for a visible context paid action and does not dispatch", async () => {
    const loaded = loadStageNode();
    const node = await loaded.createNode({ key: "storyboard", actions: imageActions });
    vi.spyOn(node.__myDomBody!.el, "getBoundingClientRect").mockReturnValue({ width: 400, height: 300 } as DOMRect);
    const options: MenuOption[] = [];
    node.getExtraMenuOptions(null, options);
    await options.find((option) => option.content === "漫影 · 重出全部画面")!.callback();
    expect(node.__myDomBody!.el.querySelector(".ms-composer")).not.toBeNull();
    expect(loaded.postAction).not.toHaveBeenCalled();
    expect(loaded.myPrompt).not.toHaveBeenCalled();
  });

  it.each(["missing", "collapsed", "zero", "detached"])("prompts a context paid action for an invisible panel: %s", async (mode) => {
    const loaded = loadStageNode();
    const node = await loaded.createNode({ key: "storyboard", actions: imageActions });
    const el = node.__myDomBody!.el;
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue({ width: mode === "zero" ? 0 : 400, height: 300 } as DOMRect);
    if (mode === "missing") node.__myDomBody = undefined;
    if (mode === "collapsed") node.flags = { collapsed: true };
    if (mode === "detached") el.remove();
    const options: MenuOption[] = [];
    node.getExtraMenuOptions(null, options);
    const paid = options.find((option) => option.content === "漫影 · 重出全部画面")!;
    await paid.callback();
    expect(loaded.myPrompt).toHaveBeenCalledTimes(1);
    expect(loaded.myPrompt).toHaveBeenCalledWith({
      title: "「重出全部画面」补充要求(可空)", message: "确认后执行，取消则不提交。", defaultValue: "",
    });
    expect(loaded.postAction).not.toHaveBeenCalled();
    expect(el.querySelector(".ms-composer")).toBeNull();
    loaded.myPrompt.mockResolvedValueOnce("补充要求");
    await paid.callback();
    expect(loaded.postAction).toHaveBeenCalledWith("generate-images-force", "补充要求", null, "project-a", "chapter-a", node);
  });

  it("keeps paid popover actions behind the composer and local detail actions local", async () => {
    const loaded = loadStageNode();
    const node = await loaded.createNode({ key: "storyboard", actions: imageActions });
    const el = node.__myDomBody!.el;
    el.querySelector<HTMLButtonElement>("[data-more]")!.click();
    const call = loaded.openStagePopover.mock.calls.at(-1)![0] as { onActivate: (button: HTMLButtonElement) => void };
    const button = document.createElement("button");
    button.className = "ms-btn ms-btn--paid";
    button.dataset.kind = "generate-images-force";
    button.dataset.label = "重出全部画面";
    call.onActivate(button);
    expect(el.querySelector(".ms-composer")).not.toBeNull();
    expect(loaded.postAction).not.toHaveBeenCalled();
    el.querySelector<HTMLButtonElement>(".ms-btn--cancel")!.click();
    el.querySelector<HTMLButtonElement>('[data-kind="view-doc"]')!.click();
    expect(loaded.openDetail).toHaveBeenCalledWith(expect.objectContaining({ kind: "storyboard" }));
    expect(loaded.postAction).not.toHaveBeenCalled();
  });

  it("synchronizes an open popover after a node rerender", async () => {
    const loaded = loadStageNode();
    const node = await loaded.createNode({ key: "storyboard", actions: imageActions });
    loaded.syncStagePopover.mockClear();
    loaded.stageTest.renderDomBody(node);
    expect(loaded.syncStagePopover).toHaveBeenCalledWith(node);
  });

  it("closes an open popover when a node rerender loses its payload", async () => {
    const loaded = loadStageNode();
    loaded.openStagePopover.mockImplementation(openStagePopover);
    loaded.syncStagePopover.mockImplementation(syncStagePopover);
    const node = await loaded.createNode({ key: "storyboard", actions: imageActions });
    const anchor = node.__myDomBody!.el.querySelector<HTMLButtonElement>("[data-more]")!;
    anchor.click();
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(1);

    Reflect.deleteProperty(node.properties, "myStage");
    loaded.stageTest.renderDomBody(node);

    expect(anchor.isConnected).toBe(false);
    expect(node.__myDomBody!.el.childElementCount).toBe(0);
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(0);
    expect(loaded.postAction).not.toHaveBeenCalled();
  });
});

describe("body-mounted stage popovers", () => {
  function fixture() {
    const panel = document.createElement("div");
    panel.className = "my-stage-body";
    panel.innerHTML = '<button class="ms-btn ms-more" data-more="1">更多</button>';
    document.body.append(panel);
    const anchor = panel.querySelector<HTMLButtonElement>("button")!;
    const node = { __myDomBody: { el: panel } };
    Object.assign(anchor, { __myOriginNode: node });
    const items = popoverItemsOf(resolveStageSurfaces({ actions: imageActions }), "more");
    const activate = vi.fn();
    const getItems = vi.fn(() => items);
    Object.assign(panel, { __myStageMenu: { node, getItems, activate } });
    const open = () => openStagePopover({ anchor, kind: "more", items, onActivate: activate });
    anchor.addEventListener("click", open);
    return { panel, anchor, node, items, activate, getItems, open };
  }

  it("mounts exactly one body menu with action labels, notes, and paid styling", () => {
    const { open, items } = fixture();
    open();
    expect(document.body.querySelectorAll(":scope > .ms-popover")).toHaveLength(1);
    const menu = document.querySelector(".ms-popover")!;
    expect(menu.getAttribute("role")).toBe("menu");
    expect(menu.getAttribute("data-my-ui")).toBe("1");
    expect(Array.from(menu.querySelectorAll<HTMLButtonElement>("button"), (button) => button.textContent)).toEqual(items.map((item) => item.text));
    expect(menu.querySelector('[data-kind="generate-images-force"]')?.classList.contains("ms-btn--paid")).toBe(true);
  });

  it("toggles off when the same anchor is opened twice", () => {
    const { open } = fixture();
    open();
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(1);
    open();
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(0);
  });

  it("stays closed after the real pointerdown then click sequence on the anchor", () => {
    const { anchor } = fixture();
    anchor.click();
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(1);
    anchor.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(1);
    anchor.click();
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(0);
  });

  it("closes on Escape and returns focus to the anchor", () => {
    const { anchor, open } = fixture();
    open();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(0);
    expect(document.activeElement).toBe(anchor);
    expect(anchor.getAttribute("aria-expanded")).toBe("false");
  });

  it("ignores pointerdown inside the menu and anchor but closes outside", () => {
    const { open, anchor } = fixture();
    open();
    document.querySelector(".ms-popover button")!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(1);
    anchor.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(1);
    document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(0);
  });

  it("replaces the previous menu when opening another anchor", () => {
    const first = fixture();
    const second = fixture();
    first.open();
    second.open();
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(1);
    expect(first.anchor.getAttribute("aria-expanded")).toBe("false");
    expect(second.anchor.getAttribute("aria-expanded")).toBe("true");
  });

  it.each(["resize", "wheel"])("closes on %s", (type) => {
    fixture().open();
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(1);
    window.dispatchEvent(new Event(type));
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(0);
  });

  it("rebuilds items around the replacement anchor after a node rerender", () => {
    const { open, panel, node, getItems, activate } = fixture();
    open();
    panel.innerHTML = '<button class="ms-btn ms-more" data-more="1">更多</button>';
    const replacement = panel.querySelector("button")!;
    const updated = popoverItemsOf(resolveStageSurfaces({ actions: [{ kind: "updated", label: "更新项", noteKey: "note", more: true }] }), "more");
    getItems.mockReturnValue(updated);
    syncStagePopover(node);
    expect(getItems).toHaveBeenCalledWith("more", replacement);
    const item = document.querySelector<HTMLButtonElement>(".ms-popover button")!;
    expect(item.textContent).toBe("更新项");
    expect(item.dataset.note).toBe("note");
    item.click();
    expect(activate).toHaveBeenCalledWith(item);
    expect((item as HTMLButtonElement & { __myOriginNode: unknown }).__myOriginNode).toBe(node);
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(0);
  });

  it("closes when its anchor disappears and ignores another node's sync", () => {
    const { open, panel, node } = fixture();
    open();
    syncStagePopover({ __myDomBody: { el: document.createElement("div") } });
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(1);
    panel.replaceChildren();
    syncStagePopover(node);
    expect(document.querySelectorAll(".ms-popover")).toHaveLength(0);
  });
});
