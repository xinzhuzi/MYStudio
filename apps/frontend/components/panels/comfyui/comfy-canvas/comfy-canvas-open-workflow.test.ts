// 12-01 台词通道 R5:画布直开入口的派发门用例(implement.md Task 4 Step 6;
// 该入口此前无测试件)。两例:①物料缺失且运行时桩抛错→toast 文案含「英文画面
// 描述」、关键帧上传零调用;②张嘴+画外角色声镜→文案含「拆」、上传零调用。
// 运行时依赖走 vi.mock 桩(h3-desc-en-runtime),与批量入口同一判据真源。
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

import { openShotVideoWorkflowIntoCanvas, shotImageWorkflowRepoId, withShotWritebackNode } from "./comfy-canvas-open-workflow";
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
function openedGraph(node: WebviewElement): { nodes: Array<{ id: number; widgets_values?: unknown[] }> } {
  const script = vi.mocked(node.executeJavaScript!).mock.calls[0]![0] as string;
  const start = script.indexOf("graph: ") + "graph: ".length;
  const end = script.lastIndexOf(" };", script.indexOf("try {"));
  if (start < "graph: ".length || end < start) throw new Error("打开脚本里取不出 graph");
  return JSON.parse(script.slice(start, end)) as { nodes: Array<{ id: number; widgets_values?: unknown[] }> };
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
    const graph = withShotWritebackNode(template, { shotId: "sb-1", projectId: "proj-1", prompt: "剑修立于竹林。" });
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
