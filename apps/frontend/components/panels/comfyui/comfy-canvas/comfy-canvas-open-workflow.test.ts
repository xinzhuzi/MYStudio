// 12-01 台词通道 R5:画布直开入口的派发门用例(implement.md Task 4 Step 6;
// 该入口此前无测试件)。两例:①物料缺失且运行时桩抛错→toast 文案含「英文画面
// 描述」、关键帧上传零调用;②张嘴+画外角色声镜→文案含「拆」、上传零调用。
// 运行时依赖走 vi.mock 桩(h3-desc-en-runtime),与批量入口同一判据真源。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { sha256FromBase64Image } from "@/lib/studio/image-content-hash";
import type { StoryboardItem } from "@/types/studio";
import type { ComfyEngineClient } from "@/components/panels/settings/comfy-engine/comfy-engine-contract";
import type { WebviewElement } from "./comfy-canvas-open-workflow";

const translateEnMock = vi.hoisted(() => vi.fn());
const persistEnMock = vi.hoisted(() => vi.fn());
const readB64Mock = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() }));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/comfyui/storyboard/storyboard-overview-sync", () => ({
  readStoryboardImageB64: readB64Mock,
  ensureStageAssetCoversUploaded: vi.fn(),
}));
vi.mock("@/components/panels/studio/image-workflow/h3-desc-en-runtime", () => ({
  defaultEnsureDeps: () => ({ translate: translateEnMock, persist: persistEnMock }),
}));
// 工作流库内容替身(1231):「进入图工作流」打开路径按它回的模板串拼图;同件其余导出照旧
const libraryContentMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/comfyui/comfy/comfy-sidecar-bridge", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createHttpComfyWorkflowLibraryTransport: () => ({ content: libraryContentMock }),
}));

import {
  openShotImageWorkflowIntoCanvas,
  openShotVideoWorkflowIntoCanvas,
  SHOT_IMAGE_WORKFLOW_FALLBACK,
  shotImageWorkflowRepoId,
  withShotWritebackNode,
} from "./comfy-canvas-open-workflow";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useStoryboardH3VideoSessionStore } from "@/stores/studio/storyboard-h3-video-session-store";

const initialStudioState = useStudioStore.getState();
const initialProjectState = useProjectStore.getState();

function makeShot(partial: Partial<StoryboardItem>): StoryboardItem {
  return {
    id: "sb-1",
    episodeId: "episode-1",
    index: 1,
    trackKey: "main",
    trackId: "track-1",
    duration: 5,
    state: "idle",
    prompt: "剑修立于竹林。",
    videoDesc: "雨夜中的石桥，桥下河水泛起涟漪",
    assetIds: [],
    lines: "赵四（冷笑）：想活命？",
    mediaRef: { kind: "image", path: "project-file://frame.jpg" },
    imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: "" },
    ...partial,
  } as StoryboardItem;
}

async function approvedShot(partial: Partial<StoryboardItem> = {}): Promise<StoryboardItem> {
  // 内容对账指纹=实读字节的 SHA-256(读桩缺省回 "ZmFrZQ==",动态算哈希钉住)
  const contentSha256 = await sha256FromBase64Image("ZmFrZQ==");
  return makeShot({ imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256 }, ...partial });
}

function seedShot(item: StoryboardItem): void {
  useStudioStore.setState({ storyboards: [item], novelChapters: [{ id: "episode-1", title: "第一章" }] } as never, false);
}

function makeNode(): WebviewElement {
  return { executeJavaScript: vi.fn().mockResolvedValue(undefined) } as unknown as WebviewElement;
}

function makeClient(): { client: ComfyEngineClient; upload: ReturnType<typeof vi.fn> } {
  const upload = vi.fn().mockResolvedValue({ accepted: true });
  return { client: { uploadBridgeReference: upload } as unknown as ComfyEngineClient, upload };
}

beforeEach(() => {
  useStudioStore.setState(initialStudioState, true);
  useProjectStore.setState(initialProjectState, true);
  useProjectStore.setState({ activeProjectId: "proj-1" } as never, false);
  useStoryboardH3VideoSessionStore.setState({ session: null });
  toast.error.mockClear(); toast.success.mockClear(); toast.info.mockClear(); toast.warning.mockClear();
  readB64Mock.mockReset();
  readB64Mock.mockResolvedValue("ZmFrZQ==");
  translateEnMock.mockReset();
  translateEnMock.mockResolvedValue(JSON.stringify({ videoDesc: "A stone bridge in the rainy night", action: "Rain falls; ripples spread" }));
  persistEnMock.mockReset();
  persistEnMock.mockImplementation(() => {});
  libraryContentMock.mockReset();
});

describe("openShotVideoWorkflowIntoCanvas 派发门(12-01:英译物料+通道冲突)", () => {
  it("①物料缺失且运行时桩抛错→toast 文案含「英文画面描述」,关键帧上传零调用", async () => {
    seedShot(await approvedShot());
    translateEnMock.mockRejectedValue(new Error("模型未配置"));
    const { client, upload } = makeClient();
    await openShotVideoWorkflowIntoCanvas(makeNode(), client, "sb-1", () => true);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("英文画面描述"));
    expect(upload).not.toHaveBeenCalled();
  });

  it("②张嘴+画外角色声同镜→toast 文案含「拆」,关键帧上传零调用", async () => {
    seedShot(await approvedShot({ lines: "赵四（冷笑）：想活命？\n晏燎（画外音、涩）：画外一句" })); // U-A5 后触发拒绝的是画外音记法
    const { client, upload } = makeClient();
    await openShotVideoWorkflowIntoCanvas(makeNode(), client, "sb-1", () => true);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("拆"));
    expect(upload).not.toHaveBeenCalled();
  });
});

// 1209 用户令「默认打开扩写」:直开单镜画布(三采配方)不再缺省关。
function openedGraph<T = { nodes: Array<{ id: number; widgets_values?: unknown[] }> }>(node: WebviewElement): T {
  const script = vi.mocked(node.executeJavaScript!).mock.calls[0]![0] as string;
  const start = script.indexOf("graph: ") + "graph: ".length;
  const end = script.lastIndexOf(" };", script.indexOf("try {"));
  if (start < "graph: ".length || end < start) throw new Error("打开脚本里取不出 graph");
  return JSON.parse(script.slice(start, end)) as T;
}

describe("直开链扩写开关的缺省(1209:默认打开扩写)", () => {
  it("三采配方直开:不拨任何开关,扩写开关 6031 就是开的,扩写节点在,模式开关按首帧臂置位", async () => {
    seedShot(await approvedShot());
    useStoryboardH3VideoSessionStore.setState({ session: { recipeId: "my-h3-sancai-i2v" } } as never);
    const node = makeNode();
    await openShotVideoWorkflowIntoCanvas(node, makeClient().client, "sb-1", () => true);
    expect(toast.success).toHaveBeenCalledTimes(1);
    const byId = (id: number) => openedGraph(node).nodes.find((item) => item.id === id);
    expect(byId(6031)!.widgets_values![0]).toBe(true);   // 扩写开关
    expect(byId(6022)).toBeDefined();                      // 扩写节点
    expect(byId(6008)!.widgets_values![0]).toBe(false);   // 直开没有尾帧:只看主图
    expect(byId(1061)!.widgets_values![0]).toBe(true);    // 这张模板真=首帧臂
  });
});


// 1217(1216 收尾档 §10 T3):「进入图工作流」开的画布要带成图回写节点——模板按绑定取,节点预填本镜
describe("单镜图片工作流:模板选择与回写节点(1217)", () => {
  const template = {
    last_node_id: 7,
    last_link_id: 9,
    nodes: [
      { id: 3, type: "CLIPTextEncode", pos: [0, 0], size: [300, 100], order: 0, widgets_values: ["x"] },
      { id: 7, type: "SaveImage", pos: [400, 120], size: [320, 260], order: 3, widgets_values: ["out"] },
    ],
    links: [],
    groups: [],
    config: {},
    extra: {},
    version: 0.4,
  };

  it("有画面走图生图绑定、没绑定回落 qi21 道劫两件;绑定值原样保留 repo: 前缀", () => {
    expect(shotImageWorkflowRepoId(true, { i2iWorkflowId: "1_图片/x/i2i-custom.json", t2iWorkflowId: null }))
      .toBe("repo:1_图片/x/i2i-custom.json");
    expect(shotImageWorkflowRepoId(false, { i2iWorkflowId: "a", t2iWorkflowId: "   " }))
      .toBe("repo:1_图片/QwenImage2.1/1_文生图/qi21-道劫-t2i.json");
    expect(shotImageWorkflowRepoId(true, null))
      .toBe("repo:1_图片/QwenImage2.1/2_图生图/qi21-道劫-i2i.json");
    expect(shotImageWorkflowRepoId(true, { i2iWorkflowId: "repo:1_图片/x.json" }))
      .toBe("repo:1_图片/x.json");
  });

  it("追加一个成图回写节点:shot_target=本镜、meta=本项目,id/order/last_node_id 自增;模板原件不动", () => {
    const before = JSON.stringify(template);
    const { graph } = withShotWritebackNode(template, { shotId: "sb-1", projectId: "proj-1", prompt: "剑修立于竹林。" });
    expect(JSON.stringify(template)).toBe(before);
    const nodes = graph.nodes as Array<Record<string, unknown>>;
    expect(nodes).toHaveLength(3);
    const added = nodes[2]!;
    expect(added.type).toBe("MyGenerated");
    expect(added.id).toBe(8);
    expect(added.order).toBe(4);
    expect((added.widgets_values as unknown[])[0]).toBe("sb-1");
    expect((added.widgets_values as unknown[])[1]).toBe("剑修立于竹林。");
    expect(JSON.parse(String((added.widgets_values as unknown[])[2]))).toEqual({ originProjectId: "proj-1" });
    expect(added.pos).toEqual([400 + 320 + 80, 260]);
    expect(graph.last_node_id).toBe(8);
  });
});

// 1231:「漫影 成图回写」节点的 images 自动接到与 SaveImage 同一个出图口。
// 正典两件直接读库里的 JSON 当输入(路径取 SHOT_IMAGE_WORKFLOW_FALLBACK,不手抄节点号);
// 自定义模板三种情形用小夹具;打开路径的提示经 openShotImageWorkflowIntoCanvas 看 toast。
type WorkflowLink = [id: number, originId: number, originSlot: number, targetId: number, targetSlot: number, type: string];
type WorkflowNode = {
  id: number;
  type: string;
  inputs?: Array<{ name?: string; type?: string; link?: number | null }>;
  outputs?: Array<{ name?: string; type?: string; links?: Array<number | null> | null }>;
};
type WorkflowGraph = { nodes: WorkflowNode[]; links?: WorkflowLink[]; last_node_id?: number; last_link_id?: number };

describe("单镜图片工作流:回写节点自动接出图口(1231)", () => {
  const libraryRoot = fileURLToPath(new URL("../../../../../../apps/backend/comfyui/workflows/", import.meta.url));
  const canonical = (key: keyof typeof SHOT_IMAGE_WORKFLOW_FALLBACK) =>
    readFileSync(libraryRoot + SHOT_IMAGE_WORKFLOW_FALLBACK[key], "utf8");
  const build = (template: string) => {
    const result = withShotWritebackNode(template, { shotId: "sb-1", projectId: "proj-1", prompt: "剑修立于竹林。" });
    const graph = result.graph as WorkflowGraph;
    return { ...result, graph, writeback: graph.nodes.find((n) => n.type === "MyGenerated")! };
  };
  /** SaveImage 的 images 输入所连的源 [源节点, 源输出口];没有 SaveImage 或它没连线回 null。 */
  const saveImageSource = (graph: WorkflowGraph): [number, number] | null => {
    const save = graph.nodes.find((n) => n.type === "SaveImage");
    const link = save?.inputs?.find((slot) => slot.name === "images")?.link;
    const row = link == null ? undefined : graph.links?.find((item) => item[0] === link);
    return row ? [row[1], row[2]] : null;
  };
  /** 图自洽校验:连线两端都在册、源输出口 links 与目标输入 link 都指回它、输入/输出口引用的连线也在;返回违反条数。 */
  const brokenLinks = (graph: WorkflowGraph): number => {
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const links = graph.links ?? [];
    let broken = 0;
    const seen = new Set<number>();
    for (const [id, originId, originSlot, targetId, targetSlot] of links) {
      if (seen.has(id)) broken += 1;
      seen.add(id);
      if (!byId.get(originId)?.outputs?.[originSlot]?.links?.includes(id)) broken += 1;
      if (byId.get(targetId)?.inputs?.[targetSlot]?.link !== id) broken += 1;
    }
    for (const node of graph.nodes) {
      for (const [slot, input] of (node.inputs ?? []).entries()) {
        if (input.link != null && !links.some((row) => row[0] === input.link && row[3] === node.id && row[4] === slot)) broken += 1;
      }
      for (const [slot, output] of (node.outputs ?? []).entries()) {
        for (const id of output.links ?? []) {
          if (!links.some((row) => row[0] === id && row[1] === node.id && row[2] === slot)) broken += 1;
        }
      }
    }
    return broken;
  };
  /**
   * 自定义模板夹具:10 采样器 →(1 号口)20 解码 →(1 号口 IMAGE)30 存盘;成图的输出口故意不放 0 号
   * (正典两件都在 0 号,夹具补这一维);last_link_id 可拨成落后于图内最大号。
   */
  const wiredTemplate = (): WorkflowGraph => ({
    last_node_id: 50,
    last_link_id: 900,
    nodes: [
      { id: 10, type: "KSampler", outputs: [{ name: "LATENT", type: "LATENT", links: null }, { name: "samples", type: "LATENT", links: [7] }] },
      { id: 20, type: "VAEDecode", inputs: [{ name: "samples", type: "LATENT", link: 7 }], outputs: [{ name: "preview", type: "IMAGE", links: null }, { name: "IMAGE", type: "IMAGE", links: [8] }] },
      { id: 30, type: "SaveImage", inputs: [{ name: "images", type: "IMAGE", link: 8 }], outputs: [] },
      { id: 50, type: "Note", outputs: [] },
    ],
    links: [[7, 10, 1, 20, 0, "LATENT"], [8, 20, 1, 30, 0, "IMAGE"]],
  });
  const withSink = (base: WorkflowGraph, change: (sink: WorkflowNode) => WorkflowNode): WorkflowGraph => ({
    ...base,
    nodes: base.nodes.map((n) => (n.type === "SaveImage" ? change(n) : n)),
  });
  const writebackLink = (graph: WorkflowGraph) => graph.links?.find((row) => row[0] === graph.nodes.find((n) => n.type === "MyGenerated")!.inputs?.[0]?.link);

  it.each([
    ["文生图", "t2i"],
    ["图生图", "i2i"],
  ] as const)("%s正典模板:回写节点 images 连到 SaveImage 同一个出图口;links 多一条、last_link_id 加一;不添悬空连线", (_label, key) => {
    const before = JSON.parse(canonical(key)) as WorkflowGraph;
    const source = saveImageSource(before);
    expect(source).not.toBeNull();
    expect(brokenLinks(before)).toBe(0);
    const { graph, imagesLinked, writeback } = build(canonical(key));
    expect(imagesLinked).toBe(true);
    // 接的口=SaveImage 的 images 来源(节点与输出口序号都一致);图里另有十来路 IMAGE 出口,靠「第一个 IMAGE 出口」接不对
    const row = writebackLink(graph)!;
    expect([row[1], row[2]]).toEqual(source);
    expect([row[3], row[4], row[5]]).toEqual([writeback.id, 0, "IMAGE"]);
    expect(row[0]).toBe(before.last_link_id! + 1);
    expect(graph.links).toHaveLength(before.links!.length + 1);
    expect(graph.last_link_id).toBe(before.last_link_id! + 1);
    // 源输出口的 links 追加这条;原有连线一条不动
    const originBefore = before.nodes.find((n) => n.id === source![0])!.outputs![source![1]]!;
    const originAfter = graph.nodes.find((n) => n.id === source![0])!.outputs![source![1]]!;
    expect(originAfter.links).toEqual([...originBefore.links!, row[0]]);
    expect(graph.links!.slice(0, -1)).toEqual(before.links);
    expect(brokenLinks(graph)).toBe(0);
  });

  it("自定义模板有 SaveImage:同样接到它的 images 来源(含非 0 号输出口);新连线号取图内最大号+1(last_link_id 落后也不撞号)", () => {
    const { graph, imagesLinked, writeback } = build(JSON.stringify({ ...wiredTemplate(), last_link_id: 5 }));
    expect(imagesLinked).toBe(true);
    expect(writebackLink(graph)).toEqual([9, 20, 1, writeback.id, 0, "IMAGE"]);
    expect(graph.last_link_id).toBe(9);
    expect(graph.nodes.find((n) => n.id === 20)!.outputs![1]!.links).toEqual([8, 9]);
    expect(brokenLinks(graph)).toBe(0);
  });

  it("自定义模板只有 PreviewImage:接到 PreviewImage 的 images 来源", () => {
    const previewOnly = withSink(wiredTemplate(), (sink) => ({ ...sink, type: "PreviewImage" }));
    const { graph, imagesLinked, writeback } = build(JSON.stringify(previewOnly));
    expect(imagesLinked).toBe(true);
    expect(writebackLink(graph)).toEqual([901, 20, 1, writeback.id, 0, "IMAGE"]);
  });

  it("自定义模板接不上(没有存盘/预览节点、images 没连线、连线指向不在册的输出口):回写节点留空,图其余不动", () => {
    const base = wiredTemplate();
    const cases: Record<string, WorkflowGraph> = {
      "没有 SaveImage": { ...base, nodes: base.nodes.filter((n) => n.type !== "SaveImage"), links: [base.links![0]] },
      "images 没连线": withSink(base, (sink) => ({ ...sink, inputs: [{ name: "images", type: "IMAGE", link: null }] })),
      "连线不在册": withSink(base, (sink) => ({ ...sink, inputs: [{ name: "images", type: "IMAGE", link: 999 }] })),
    };
    for (const [label, template] of Object.entries(cases)) {
      const { graph, imagesLinked, writeback } = build(JSON.stringify(template));
      expect(imagesLinked, label).toBe(false);
      expect(writeback.inputs, label).toEqual([{ name: "images", type: "IMAGE", link: null }]);
      expect(graph.links, label).toEqual(template.links);
      expect(graph.last_link_id, label).toBe(template.last_link_id);
      expect(graph.nodes.filter((n) => n.type !== "MyGenerated"), label).toEqual(template.nodes);
    }
  });

  it("打开路径:接得上不出提示;接不上照常打开并提示「回写节点没接上出图，请手动连到出图节点」", async () => {
    seedShot(makeShot({ mediaRef: undefined }));
    const t2i = JSON.parse(canonical("t2i")) as WorkflowGraph;
    libraryContentMock.mockResolvedValueOnce(canonical("t2i"));
    const wiredNode = makeNode();
    await openShotImageWorkflowIntoCanvas(wiredNode, "sb-1", () => true);
    expect(wiredNode.executeJavaScript).toHaveBeenCalledTimes(1);
    expect(toast.warning).not.toHaveBeenCalled();
    const opened = openedGraph<WorkflowGraph>(wiredNode);
    expect(writebackLink(opened)).toEqual([t2i.last_link_id! + 1, ...saveImageSource(t2i)!, Math.max(...t2i.nodes.map((n) => n.id)) + 1, 0, "IMAGE"]);

    libraryContentMock.mockResolvedValueOnce(JSON.stringify({ ...wiredTemplate(), nodes: wiredTemplate().nodes.filter((n) => n.type !== "SaveImage") }));
    const bareNode = makeNode();
    await openShotImageWorkflowIntoCanvas(bareNode, "sb-1", () => true);
    expect(bareNode.executeJavaScript).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith("已打开文生图工作流 · sb-1");
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith("回写节点没接上出图，请手动连到出图节点");
    expect(openedGraph<WorkflowGraph>(bareNode).nodes.find((n) => n.type === "MyGenerated")!.inputs?.[0]?.link).toBeNull();
  });
});
