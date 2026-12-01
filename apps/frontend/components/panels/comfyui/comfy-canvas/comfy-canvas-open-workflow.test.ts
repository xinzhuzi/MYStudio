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

import { openShotVideoWorkflowIntoCanvas } from "./comfy-canvas-open-workflow";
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
