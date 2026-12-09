import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

function loadExtension() {
  const extensions: Array<{ setup?: () => void; beforeRegisterNodeDef?: (type: unknown, data: unknown) => void }> = [];
  const node = { comfyClass: "MyGenerated", widgets: [{ name: "shot_target", value: "" }, { name: "meta", value: '{"seed":3}' }] };
  const queue = vi.fn(async (...args: unknown[]) => { void args; return { prompt_id: "queued" }; });
  const app = { canvas: { selected_node: node }, graph: { change: vi.fn() }, registerExtension: (extension: typeof extensions[number]) => extensions.push(extension) };
  const api = { queuePrompt: queue };
  const fetchMock = vi.fn(async (...args: unknown[]) => { void args; return { ok: true, json: async () => ({ originProjectId: "project-a", updatedAt: Date.now(), staleAfterMs: 900000 }) }; });
  const confirm = vi.fn(() => true);
  // 1105 起 theme.js 的取数口换成 bridge-action 的 bridgeFetch(令牌自愈)。装配剥离
  // import 行后该名悬空,须按原名注入桩并转手 fetchMock,否则 fetchShots 抛 ReferenceError
  // 被节点回调的 try/catch 吞掉,只剩 alert。
  const bridgeFetch = async (input: unknown, init?: unknown) => fetchMock(input, init);
  // 1125 人审硬门:装配剥 import 行后 human-review-gate.js 两名悬空,按原名注入
  // 桩(默认不拉快照/放行)——本文件只测回写绑定语义,门禁行为归
  // backend my_nodes/tests/test_human_review_gate_queue.py。
  const hasVideoOutputInScope = vi.fn(() => false);
  const assertHumanReviewForQueue = vi.fn();
  // F-9(1202 晚整改;测试侧,非产品 bug):1128 二期 R4 起 theme.js 的确认/提示改经
  // ui-feedback.js 的 myConfirm/myToast(theme.js:91 import)。装配剥离 import 行后两名悬空:
  // 绑定钮回调的 try 里 myConfirm 先抛 ReferenceError → catch 里 myToast 又抛 → 用例红
  // (2/11,ReferenceError: myToast is not defined)。这里把**真** ui-feedback.js 装进同一上下文
  // (零手写行为桩;无官方服务时真回落=window.confirm(message||title) / 自绘提示条),再把
  // myToast 包一层只记录、照转真实现的观测套(catch 路径的失败提示可断言)。
  const context = vm.createContext({
    app, api, window: { confirm, alert: vi.fn() }, fetch: fetchMock, Date, URLSearchParams, bridgeFetch,
    hasVideoOutputInScope, assertHumanReviewForQueue,
  });
  const feedbackSource = readFileSync(resolve("backend/comfyui/my_nodes/web/ui-feedback.js"), "utf8")
    .replace(/\bexport (?=(?:const|let|async|function)\b)/g, "");
  // 装进块级严格作用域再只挂两名到全局:ui-feedback 顶层有个 `const api = …`(反馈 API 表),
  // 不包块会盖住本上下文的 ComfyUI `api`(theme.js:173 的 api.queuePrompt 就读空)
  vm.runInContext(`"use strict"; {\n${feedbackSource}\nglobalThis.myConfirm = myConfirm; globalThis.myToast = myToast;\n}`, context);
  const toasts: Array<{ message: string; kind: string }> = [];
  vm.runInContext(`globalThis.__toastCalls = [];
    const __realMyToast = globalThis.myToast;
    globalThis.myToast = (message, options) => {
      globalThis.__toastCalls.push({ message: String(message), kind: String((options && options.kind) || "info") });
      return __realMyToast(message, options);
    };`, context);
  const source = readFileSync(resolve("backend/comfyui/my_nodes/web/theme.js"), "utf8")
    .replace(/^import .*;$/gm, "")
    .replace(/export\s*\{[^}]+\};/g, "")
    .replace(/\bexport (?=(?:const|let|async|function)\b)/g, "");
  vm.runInContext(`${source}\nglobalThis.originTools = { applyShotToSelection };`, context);
  for (const extension of extensions) extension.setup?.();
  return { api, queue, node, extensions, fetchMock, confirm,
    toasts: (context as unknown as { __toastCalls: typeof toasts }).__toastCalls,
    tools: context.originTools as { applyShotToSelection: (id: string, label: string, project: string) => { ok: boolean } } };
}

describe("Comfy writeback explicit project origin", () => {
  it("binds selected shot with its origin while preserving metadata", () => {
    const { tools, node } = loadExtension();
    expect(tools.applyShotToSelection("shot-a", "S01", "project-a").ok).toBe(true);
    expect(JSON.parse(node.widgets[1].value)).toMatchObject({ seed: 3, originProjectId: "project-a" });
  });

  it("rejects unbound serialized image before submitting any prompt", async () => {
    const { api, queue } = loadExtension();
    await expect(api.queuePrompt(0, { output: { 1: { class_type: "MyGenerated", inputs: { meta: "", shot_target: "" } } }, workflow: { nodes: [] } })).rejects.toThrow(/绑定/);
    expect(queue).not.toHaveBeenCalled();
  });

  it("preserves a queued image origin without querying current host state", async () => {
    const { api, queue, fetchMock } = loadExtension();
    const data = { output: { 1: { class_type: "ManyingGenerated", inputs: { meta: '{"originProjectId":"project-a"}' } } }, workflow: { nodes: [] } };
    await api.queuePrompt(0, data);
    expect(queue).toHaveBeenCalledWith(0, data);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["", "   ", 17, null])("rejects invalid origin %j without submission", async (originProjectId) => {
    const { api, queue } = loadExtension();
    await expect(api.queuePrompt(0, { output: { 1: { class_type: "MyGenerated", inputs: { meta: JSON.stringify({ originProjectId }) } } } })).rejects.toThrow(/绑定/);
    expect(queue).not.toHaveBeenCalled();
  });

  it("does not block unrelated partial execution because of an idle unbound output", async () => {
    const { api, queue } = loadExtension();
    const data = { output: { 1: { class_type: "MyGenerated", inputs: { meta: "" } }, 2: { class_type: "PreviewImage", inputs: {} } } };
    await api.queuePrompt(0, data, { partialExecutionTargets: ["2"] });
    expect(queue).toHaveBeenCalledOnce();
  });

  it("requires the video anchor's own project instead of another node's origin", async () => {
    const { api, queue } = loadExtension();
    const data = { output: { 100: { class_type: "MyShot", inputs: { video: ["4", 0] } } }, workflow: { nodes: [{ id: 99, properties: { myOriginProjectId: "project-a" } }, { id: 100 }] } };
    await expect(api.queuePrompt(0, data)).rejects.toThrow(/绑定/);
    expect(queue).not.toHaveBeenCalled();
    data.workflow.nodes[1] = { id: 100, properties: { myOriginProjectId: "project-a" } };
    await api.queuePrompt(0, data);
    expect(queue).toHaveBeenCalledOnce();
  });

  it("lets a standalone empty-target node explicitly bind the displayed project", async () => {
    const { extensions, confirm, toasts } = loadExtension();
    const widgets: Array<{ name: string; value: string; callback?: () => Promise<void>; options?: unknown }> = [{ name: "meta", value: '{"seed":4}' }, { name: "shot_target", value: "" }];
    class Node {
      widgets = widgets;
      addWidget(_kind: string, name: string, _value: unknown, callback: () => Promise<void>, options: unknown) { const widget = { name, value: "", callback, options }; this.widgets.push(widget); return widget; }
    }
    for (const extension of extensions) extension.beforeRegisterNodeDef?.(Node, { name: "MyGenerated" });
    const node = new Node() as Node & { onNodeCreated: () => void };
    node.onNodeCreated();
    const button = widgets.find((widget) => widget.callback);
    expect(button).toBeDefined();
    await button?.callback?.();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("project-a"));
    expect(JSON.parse(widgets[0].value)).toMatchObject({ seed: 4, originProjectId: "project-a" });
    expect(button?.name).toContain("project-a");
    expect(button?.options).toMatchObject({ serialize: false });
    expect(toasts).toEqual([]); // 成功路零失败提示(F-9:确认走真 myConfirm 的 window.confirm 回落)
  });

  it("rejects a stale binding snapshot and preserves existing node metadata", async () => {
    const { extensions, node, fetchMock, confirm, toasts } = loadExtension();
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ originProjectId: "old-project", updatedAt: Date.now() - 901000, staleAfterMs: 900000 }) });
    let bind: (() => Promise<void>) | undefined;
    class Node {
      widgets = node.widgets;
      addWidget(_kind: string, _name: string, _value: unknown, callback: () => Promise<void>) { bind = callback; return { name: "绑定当前项目" }; }
    }
    for (const extension of extensions) extension.beforeRegisterNodeDef?.(Node, { name: "MyGenerated" });
    (new Node() as Node & { onNodeCreated: () => void }).onNodeCreated();
    await bind?.();
    expect(node.widgets[1].value).toBe('{"seed":3}');
    // 快照过期=不弹确认、绑定不改,且失败须现形(经真 myToast 报可读原因),不是无声吞掉
    expect(confirm).not.toHaveBeenCalled();
    expect(toasts).toEqual([{ message: "项目快照已过期,请点右上角刷新后再点分镜", kind: "error" }]);
  });

  it("accepts a binding snapshot that is 20 seconds old once the window follows the bridge value", async () => {
    const { extensions, node, fetchMock, confirm, toasts } = loadExtension();
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ originProjectId: "fresh-project", updatedAt: Date.now() - 20000, staleAfterMs: 900000 }) });
    let bind: (() => Promise<void>) | undefined;
    class Node {
      widgets = node.widgets;
      addWidget(_kind: string, _name: string, _value: unknown, callback: () => Promise<void>) { bind = callback; return { name: "绑定当前项目" }; }
    }
    for (const extension of extensions) extension.beforeRegisterNodeDef?.(Node, { name: "MyGenerated" });
    (new Node() as Node & { onNodeCreated: () => void }).onNodeCreated();
    await bind?.();
    // 快照 20 秒前=仍新鲜(过期窗=桥下发的 staleAfterMs,不再硬截成 15 秒):弹确认、绑定落新项目、零失败提示
    expect(confirm).toHaveBeenCalled();
    expect(JSON.parse(node.widgets[1].value)).toMatchObject({ seed: 3, originProjectId: "fresh-project" });
    expect(toasts).toEqual([]);
  });
});
