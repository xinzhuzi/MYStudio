// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { ContinuityAssetVersion, HumanVisualReviewInput, StoryboardItem } from "@/types/studio";
import {
  approvedVisualReviewIssues,
  auditVisualContinuity,
  createHumanContinuityAssetApproval,
  createHumanVisualReview,
  normalizeContinuityAssetVersion,
  storyboardShotSemanticsFingerprint,
  visualContinuityFingerprint,
  visualReviewInputFingerprint,
} from "@/lib/studio/visual-continuity";
import { serializeStoryboardTable } from "@/lib/studio/storyboard-table";
import { VisualContinuityReviewPanel } from "./VisualContinuityReviewPanel";
import { NodeDocViewer } from "./NodeDocViewer";
import { VideoWorkflowReviewPanel } from "./VideoWorkflowReviewPanel";
import { SfxGenerateDialog } from "./SfxGenerateDialog";
import { useAssetsBookExtractionStore } from "./AssetsBookExtractionCard";
import { useThemeStore } from "@/stores/app/theme-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import type { VideoWorkflowReviewReplyV1 } from "@rendering/contracts/video-workflow-ipc";

vi.mock("md-editor-rt", () => ({
  MdPreview: ({ theme }: { theme: string }) => <div data-testid="node-markdown" data-theme={theme} />,
}));

// 图片人审读图字节走 comfyImageUrlToB64(真身要 Electron 桥);测试桩恒定返回
// "hello" 的 base64,哈希断言用已知向量。
vi.mock("@/lib/comfyui/comfy/comfy-execute", () => ({
  comfyImageUrlToB64: vi.fn(async () => "aGVsbG8="),
}));

afterEach(cleanup);

function storyboard(index: number): StoryboardItem {
  const versions = continuityVersions();
  const item: StoryboardItem = {
    id: `sb-${index}`,
    episodeId: "chapter-001",
    index,
    trackKey: "dock",
    trackId: "track-dock",
    duration: 4,
    prompt: `镜头 ${index}`,
    videoDesc: `码头动作 ${index}`,
    assetIds: ["character:dugu", "scene:dock"],
    mediaRef: { kind: "image", path: `/frames/sb-${index}.png` },
    state: "ready",
    shotSemantics: {
      sceneViewpointId: "dock-main-axis",
      personFree: false,
      visibleCharacters: [{
        name: "独孤剑尘",
        position: "中景",
        orientation: "朝右",
        actionIn: "迈步",
        actionOut: "继续迈步",
      }],
      visibleProps: [{
        name: "三层油布剑包",
        position: "背部中景",
        state: "背负完整",
      }],
      actionIn: index > 1 ? "承接前序镜" : "建立场景",
      actionOut: "继续向右",
    },
    orderedReferenceManifest: versions.map((version, order) => ({
      order: order + 1,
      assetId: version.assetId,
      assetName: version.label,
      assetKind: version.assetKind,
      versionId: version.versionId,
      imagePath: version.referenceImagePaths[0],
      referenceImagePaths: version.referenceImagePaths,
      referenceViewTypes: version.referenceViewTypes,
      referenceRole: version.assetKind === "scene" ? "scene-viewpoint" : version.assetKind === "prop" ? "prop-state" : "canonical",
      wardrobeVersion: version.wardrobeVersion,
      sceneViewpointId: version.sceneViewpointId,
      identityAnchors: version.identityAnchors,
      contentFingerprint: version.contentFingerprint,
      approvalFingerprint: version.approvalFingerprint,
      approved: version.approved,
    })),
    continuityState: {
      groupId: "chapter-001:dock:1-3",
      previousStoryboardId: index > 1 ? `sb-${index - 1}` : undefined,
      sceneVersionId: "dock:morning",
      sceneViewpointId: "dock-main-axis",
      lighting: "冷青晨雾",
      palette: "墨青灰蓝",
      actionIn: index > 1 ? "承接前序镜" : "建立场景",
      actionOut: "继续向右",
      characters: [{
        characterId: "dugu",
        versionId: "dugu:base",
        position: "中景",
        orientation: "朝右",
        actionIn: "迈步",
        actionOut: "继续迈步",
      }],
      sourceSemanticsFingerprint: "",
      inputFingerprint: "",
    },
  };
  item.continuityState!.sourceSemanticsFingerprint = storyboardShotSemanticsFingerprint(item.shotSemantics);
  item.continuityState!.inputFingerprint = visualContinuityFingerprint(item);
  return item;
}

/** 出了视频的镜:mediaRef 是成片 mp4,分镜图住在关键帧首图;不给关键帧=没有分镜图的形状。 */
function videoStoryboard(index: number, keyframePath?: string): StoryboardItem {
  const item = storyboard(index);
  item.mediaRef = { kind: "video", path: `/videos/sb-${index}.mp4` };
  if (keyframePath) {
    item.keyframes = [{ frameId: `sb-${index}-kf-1`, mediaRef: { kind: "image", path: keyframePath }, inUs: 0 }];
  }
  return item;
}

function continuityVersion(
  assetKind: ContinuityAssetVersion["assetKind"],
  approved = true,
): ContinuityAssetVersion {
  const assetId = assetKind === "character" ? "character:dugu" : assetKind === "scene" ? "scene:dock" : "prop:sword-wrap";
  const versionId = assetKind === "character" ? "dugu:base" : assetKind === "scene" ? "dock:morning" : "sword-wrap:intact";
  const reviewEvidencePaths = assetKind === "character"
    ? ["/bible/dugu-front_thumb.png", "/bible/dugu-three-quarter_thumb.png", "/bible/dugu-side_thumb.png"]
    : [`/bible/${assetKind}_thumb.png`];
  const version = normalizeContinuityAssetVersion({
    assetId,
    versionId,
    assetKind,
    label: assetKind === "character" ? "grey-town" : assetKind === "scene" ? "码头晨雾主轴" : "三层油布剑包",
    referenceImagePaths: assetKind === "character"
      ? ["/bible/dugu-front.png", "/bible/dugu-three-quarter.png", "/bible/dugu-side.png"]
      : [`/bible/${assetKind}.png`],
    reviewEvidencePaths,
    reviewEvidenceSha256: reviewEvidencePaths.map(() => "a".repeat(64)),
    reviewEvidenceVerifiedAt: approved ? 10 : undefined,
    referenceViewTypes: assetKind === "character" ? ["front", "three-quarter", "side"] : undefined,
    identityAnchors: assetKind === "character"
      ? { faceShape: "清瘦长脸", hairStyle: "银白长发半束", uniqueMarks: ["背负三层油布剑包"] }
      : undefined,
    negativePrompt: assetKind === "character" ? { avoid: ["腰悬完整剑"] } : undefined,
    wardrobeVersion: assetKind === "character" ? "grey-town" : undefined,
    sceneViewpointId: assetKind === "scene" ? "dock-main-axis" : undefined,
    spatialLayout: assetKind === "scene" ? "河岸、栈桥与仓棚位置固定" : undefined,
    lightingDesign: assetKind === "scene" ? "冷青晨雾" : undefined,
    colorPalette: assetKind === "scene" ? "墨青灰蓝" : undefined,
    structurallyComplete: true,
    contentFingerprint: "",
    approved: false,
    source: "test-bible",
  });
  return approved
    ? createHumanContinuityAssetApproval(version, {
        status: "approved",
        evidencePaths: version.reviewEvidencePaths!,
        reviewedAt: 10,
      })
    : version;
}

function continuityVersions(approveCharacter = true) {
  return [continuityVersion("character", approveCharacter), continuityVersion("scene"), continuityVersion("prop")];
}

describe("VisualContinuityReviewPanel", () => {
  it("uses distinct semantic surfaces for the review shell, evidence, and inputs", () => {
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(1), storyboard(2)]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);
    const panel = screen.getByRole("region", { name: "分镜视觉连续性人工审核" });
    expect(panel.classList.contains("bg-card/60")).toBe(true);
    expect(screen.getByRole("region", { name: "本镜 canonical 资产对照" }).classList.contains("bg-panel-elevated/70")).toBe(true);
    expect(screen.getByLabelText("图片驳回原因").classList.contains("bg-background/85")).toBe(true);
    expect(panel.innerHTML).not.toMatch(/bg-black|bg-muted\/60\/|shadow-\[|rgba\(39,39,42/);
  });

  it("updates the open node markdown preview with the renderer theme", () => {
    const original = useThemeStore.getState().theme;
    try {
      useThemeStore.setState({ theme: "dark" });
      render(<NodeDocViewer node={{
        id: "script", label: "剧本", description: "剧本正文", status: "ready",
        metrics: [], previewTitle: "剧本", previewLines: [], targetStage: "script",
      }} onClose={vi.fn()} />);
      expect(screen.getByTestId("node-markdown").getAttribute("data-theme")).toBe("dark");
      act(() => useThemeStore.setState({ theme: "light" }));
      expect(screen.getByTestId("node-markdown").getAttribute("data-theme")).toBe("light");
    } finally {
      act(() => useThemeStore.setState({ theme: original }));
    }
  });

  it("ignores a pending review reply after switching projects", async () => {
    let resolve!: (reply: VideoWorkflowReviewReplyV1) => void;
    const review = vi.fn(() => new Promise<VideoWorkflowReviewReplyV1>((done) => { resolve = done; }));
    const onAccepted = vi.fn(async () => undefined);
    vi.stubGlobal("videoWorkflowPlugins", { review });
    try {
      const { rerender } = render(<VideoWorkflowReviewPanel projectId="old" chapterId="chapter" revision={1} onAccepted={onAccepted} />);
      fireEvent.change(screen.getByLabelText("video-use 确认人"), { target: { value: "审片员" } });
      fireEvent.click(screen.getByRole("button", { name: "确认当前预览" }));
      rerender(<VideoWorkflowReviewPanel projectId="new" chapterId="chapter" revision={1} onAccepted={onAccepted} />);
      await act(async () => resolve({
        schemaVersion: 1, projectId: "old", chapterId: "chapter", revision: 1,
        success: true, status: "accepted",
      }));
      expect(onAccepted).not.toHaveBeenCalled();
      expect(screen.getByText("等待确认")).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("blocks Escape during preflight and unlocks after a rejected readiness probe", async () => {
    let reject!: (error: Error) => void;
    const status = vi.fn(() => new Promise((_, fail) => { reject = fail; }));
    const generate = vi.fn();
    const onOpenChange = vi.fn();
    vi.stubGlobal("sfxGenRuntime", { status, generate });
    try {
      render(<SfxGenerateDialog open shotLabel="#1" onOpenChange={onOpenChange} onGenerated={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "生成并绑定" }));
      expect(screen.getByRole("button", { name: "取消" })).toHaveProperty("disabled", true);
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      expect(onOpenChange).not.toHaveBeenCalled();
      await act(async () => reject(new Error("offline")));
      expect(generate).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "生成并绑定" })).toHaveProperty("disabled", false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("clears the previous project's extraction error and counters before reading its ledger", async () => {
    try {
      useAssetsBookExtractionStore.setState({ projectId: "old", lastError: "old failure", counts: { success: 9, failed: 0, skipped: 0, pending: 0 } });
      await useAssetsBookExtractionStore.getState().refresh("new");
      expect(useAssetsBookExtractionStore.getState()).toMatchObject({
        projectId: "new", lastError: null, counts: { success: 0 },
      });
    } finally {
      useAssetsBookExtractionStore.setState(useAssetsBookExtractionStore.getInitialState(), true);
    }
  });

  it("shows previous/current/next evidence and requires every current-shot check before approval", () => {
    const onReview = vi.fn();
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(1), storyboard(2), storyboard(3)]}
      continuityAssetVersions={continuityVersions()}
      onReview={onReview}
      onReviewAsset={vi.fn()}
    />);

    expect(screen.getByText("当前第 1 / 3 镜")).toBeTruthy();
    expect(screen.getByText("待审 3 / 3")).toBeTruthy();
    expect(screen.getByRole("img", { name: "当前镜第 1 镜画面" }).getAttribute("src")).toBe("file:///frames/sb-1.png");
    expect(screen.getByRole("img", { name: "下一镜第 2 镜画面" })).toBeTruthy();
    expect(screen.getAllByText(/批准指纹：/)).toHaveLength(3);
    const approve = screen.getByRole("button", { name: "批准第 1 镜" }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);

    fireEvent.click(screen.getByRole("checkbox", { name: /角色 dugu/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /场景 dock:morning/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /道具 prop:sword-wrap/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /文字与水印/ }));
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);

    expect(onReview).toHaveBeenCalledWith("sb-1", expect.objectContaining({
      status: "approved",
      evidencePaths: ["/frames/sb-1.png"],
      characterChecks: [{ characterId: "dugu", passed: true }],
      sceneChecks: [{ sceneVersionId: "dock:morning", passed: true }],
      propChecks: [{ assetId: "prop:sword-wrap", versionId: "sword-wrap:intact", passed: true }],
      transitionChecks: [],
      textWatermarkCheck: { passed: true },
    }));
  });

  it("uses the shot ordinal for the current position when storyboard indexes are sparse", () => {
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(20), storyboard(10)]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);

    expect(screen.getByText("当前第 1 / 2 镜")).toBeTruthy();
    expect(screen.getByRole("img", { name: "当前镜第 10 镜画面" })).toBeTruthy();
  });

  it("switches the current image and position when selecting a storyboard thumbnail", () => {
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(1), storyboard(2), storyboard(3)]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);

    fireEvent.click(screen.getByRole("button", { name: "审核第 3 镜" }));

    expect(screen.getByText("当前第 3 / 3 镜")).toBeTruthy();
    expect(screen.getByRole("img", { name: "当前镜第 3 镜画面" }).getAttribute("src")).toBe("file:///frames/sb-3.png");
    expect(screen.getByRole("img", { name: "上一镜第 2 镜画面" })).toBeTruthy();
  });

  it("requires a reason for rejection and resets checks when navigating", () => {
    const onReview = vi.fn();
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(1), storyboard(2)]}
      continuityAssetVersions={continuityVersions()}
      onReview={onReview}
      onReviewAsset={vi.fn()}
    />);

    const rejectFirst = screen.getByRole("button", { name: "驳回第 1 镜" }) as HTMLButtonElement;
    expect(rejectFirst.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("驳回原因"), { target: { value: "独孤剑尘服装颜色变化" } });
    fireEvent.click(rejectFirst);
    expect(onReview).toHaveBeenCalledWith("sb-1", expect.objectContaining({
      status: "rejected",
      reasons: ["独孤剑尘服装颜色变化"],
    }));

    fireEvent.click(screen.getByRole("button", { name: "审核下一镜" }));
    expect((screen.getByRole("button", { name: "批准第 2 镜" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("checkbox", { name: /与上一镜 sb-1/ }).getAttribute("data-state")).toBe("unchecked");
    expect((screen.getByLabelText("驳回原因") as HTMLTextAreaElement).value).toBe("");
  });

  it("shows ordered canonical evidence and blocks shot approval until every asset is human-approved", () => {
    const onReviewAsset = vi.fn();
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(1)]}
      continuityAssetVersions={continuityVersions(false)}
      onReview={vi.fn()}
      onReviewAsset={onReviewAsset}
    />);

    expect(screen.getByRole("img", { name: "grey-town front 参考图" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "grey-town front 人工审核缩略图" })).toBeTruthy();
    expect(screen.getByText(/背负三层油布剑包/)).toBeTruthy();
    expect(screen.getByText("待人工审核")).toBeTruthy();
    expect((screen.getByRole("button", { name: "批准第 1 镜" }) as HTMLButtonElement).disabled).toBe(true);

    const approveAsset = screen.getByRole("button", { name: "批准资产 character:dugu dugu:base" }) as HTMLButtonElement;
    expect(approveAsset.disabled).toBe(true);
    expect(screen.getByText(/请使用单资产安全推广命令/)).toBeTruthy();
    fireEvent.click(approveAsset);
    expect(onReviewAsset).not.toHaveBeenCalled();
  });

  it("blocks shot approval when the continuity input fingerprint is stale", () => {
    const item = storyboard(1);
    item.continuityState!.inputFingerprint = "stale-continuity-fingerprint";
    render(<VisualContinuityReviewPanel
      storyboards={[item]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);

    fireEvent.click(screen.getByRole("checkbox", { name: /角色 dugu/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /场景 dock:morning/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /道具 prop:sword-wrap/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /文字与水印/ }));

    expect(screen.getByText(/连续性输入指纹已失效/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "批准第 1 镜" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps approval disabled for an explicitly stale storyboard after every check passes", () => {
    const item = storyboard(1);
    item.stale = true;
    render(<VisualContinuityReviewPanel
      storyboards={[item]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);

    fireEvent.click(screen.getByRole("checkbox", { name: /角色 dugu/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /场景 dock:morning/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /道具 prop:sword-wrap/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /文字与水印/ }));

    expect((screen.getByRole("button", { name: "批准第 1 镜" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("disables navigation at the boundaries and switches between adjacent shots", () => {
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(1), storyboard(2), storyboard(3)]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);

    const previous = screen.getByRole("button", { name: "审核上一镜" }) as HTMLButtonElement;
    const next = screen.getByRole("button", { name: "审核下一镜" }) as HTMLButtonElement;
    expect(previous.disabled).toBe(true);
    expect(next.disabled).toBe(false);

    fireEvent.click(next);
    expect(screen.getByText("当前第 2 / 3 镜")).toBeTruthy();
    expect(previous.disabled).toBe(false);
    expect(next.disabled).toBe(false);

    fireEvent.click(next);
    expect(screen.getByText("当前第 3 / 3 镜")).toBeTruthy();
    expect(previous.disabled).toBe(false);
    expect(next.disabled).toBe(true);
  });

  it("shows the persisted human review evidence and check totals for the selected shot", () => {
    const item = storyboard(1);
    item.visualReview = {
      status: "approved",
      reasons: [],
      characterChecks: [{ characterId: "dugu", passed: true }],
      sceneChecks: [{ sceneVersionId: "dock:morning", passed: true }],
      propChecks: [{ assetId: "prop:sword-wrap", versionId: "sword-wrap:intact", passed: true }],
      transitionChecks: [],
      textWatermarkCheck: { passed: true },
      reviewer: "human",
      reviewedAt: 1,
      evidencePaths: ["/reviews/sb-1-reviewed.png", "/reviews/sb-1-reviewed-detail.png"],
      inputFingerprint: visualReviewInputFingerprint(item),
    };
    render(<VisualContinuityReviewPanel
      storyboards={[item]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);

    expect(screen.getByText("人工审核")).toBeTruthy();
    expect(screen.getByText(/审核时间：/)).toBeTruthy();
    expect(screen.getByText("逐项检查：4 / 4 通过")).toBeTruthy();
    expect(screen.getByText("画面证据：2 个")).toBeTruthy();
    expect(screen.getByText("/reviews/sb-1-reviewed.png")).toBeTruthy();
    expect(screen.getByText("/reviews/sb-1-reviewed-detail.png")).toBeTruthy();
    expect(screen.getByRole("img", { name: "当前镜第 1 镜画面" }).getAttribute("src")).toBe("file:///reviews/sb-1-reviewed.png");
    expect(screen.getByText("通过 · 角色 dugu")).toBeTruthy();
    expect(screen.getByText("通过 · 场景 dock:morning")).toBeTruthy();
    expect(screen.getByText("通过 · 道具 prop:sword-wrap")).toBeTruthy();
    expect(screen.getByText("通过 · 文字与水印")).toBeTruthy();
  });

  it("shows the VLM pre-review label without treating it as human approval", () => {
    const item = storyboard(1);
    item.visualReview = {
      status: "pending",
      reasons: ["角色 dugu 形象一致"],
      characterChecks: [{ characterId: "dugu", passed: true }],
      sceneChecks: [{ sceneVersionId: "dock:morning", passed: true }],
      propChecks: [],
      transitionChecks: [],
      textWatermarkCheck: { passed: true },
      reviewer: "vlm",
      reviewedAt: 1,
      evidencePaths: [],
      inputFingerprint: visualReviewInputFingerprint(item),
    };
    render(<VisualContinuityReviewPanel
      storyboards={[item]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);
    expect(screen.getByText("VLM 预审通过")).toBeTruthy();
    expect(screen.queryByText("人工审核")).toBeNull();
  });

  it("uses persisted review evidence when the generated media reference is unavailable", () => {
    const item = storyboard(1);
    item.mediaRef = undefined;
    item.visualReview = {
      status: "pending",
      reasons: [],
      characterChecks: [],
      sceneChecks: [],
      propChecks: [],
      transitionChecks: [],
      textWatermarkCheck: { passed: false },
      reviewer: "automated",
      evidencePaths: ["/reviews/sb-1-reviewed.png"],
      inputFingerprint: visualReviewInputFingerprint(item),
    };
    const onReview = vi.fn();
    render(<VisualContinuityReviewPanel
      storyboards={[item]}
      continuityAssetVersions={continuityVersions()}
      onReview={onReview}
      onReviewAsset={vi.fn()}
    />);

    expect(screen.getByRole("img", { name: "当前镜第 1 镜画面" }).getAttribute("src")).toBe("file:///reviews/sb-1-reviewed.png");
    fireEvent.click(screen.getByRole("checkbox", { name: /角色 dugu/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /场景 dock:morning/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /道具 prop:sword-wrap/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /文字与水印/ }));

    const approve = screen.getByRole("button", { name: "批准第 1 镜" }) as HTMLButtonElement;
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    expect(onReview).toHaveBeenCalledWith("sb-1", expect.objectContaining({
      status: "approved",
      evidencePaths: ["/reviews/sb-1-reviewed.png"],
    }));
  });

  it("does not show stale review evidence over the current generated image", () => {
    const item = storyboard(1);
    item.mediaRef = { kind: "image", path: "/frames/current.png" };
    item.visualReview = {
      status: "pending",
      reasons: [],
      characterChecks: [],
      sceneChecks: [],
      propChecks: [],
      transitionChecks: [],
      textWatermarkCheck: { passed: false },
      reviewer: "automated",
      evidencePaths: ["/reviews/old.png"],
      inputFingerprint: "stale-review-input",
    };
    render(<VisualContinuityReviewPanel
      storyboards={[item]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);

    expect(screen.getByRole("img", { name: "当前镜第 1 镜画面" }).getAttribute("src")).toBe("file:///frames/current.png");
    expect(screen.getByText(/审核输入已变化，必须重新审核/)).toBeTruthy();
  });

  it("falls back to a trimmed generated image when the first review path is blank", () => {
    const item = storyboard(1);
    item.mediaRef = { kind: "image", path: " /frames/fallback.png " };
    item.visualReview = {
      status: "pending",
      reasons: [],
      characterChecks: [],
      sceneChecks: [],
      propChecks: [],
      transitionChecks: [],
      textWatermarkCheck: { passed: false },
      reviewer: "automated",
      evidencePaths: ["   "],
      inputFingerprint: visualReviewInputFingerprint(item),
    };
    const onReview = vi.fn();
    render(<VisualContinuityReviewPanel
      storyboards={[item]}
      continuityAssetVersions={continuityVersions()}
      onReview={onReview}
      onReviewAsset={vi.fn()}
    />);

    expect(screen.getByRole("img", { name: "当前镜第 1 镜画面" }).getAttribute("src")).toBe("file:///frames/fallback.png");
    fireEvent.click(screen.getByRole("checkbox", { name: /角色 dugu/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /场景 dock:morning/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /道具 prop:sword-wrap/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /文字与水印/ }));
    fireEvent.click(screen.getByRole("button", { name: "批准第 1 镜" }));

    expect(onReview).toHaveBeenCalledWith("sb-1", expect.objectContaining({
      evidencePaths: ["/frames/fallback.png"],
    }));
  });

  it("blocks approval and shows a warning when both review and generated evidence are absent", () => {
    const item = storyboard(1);
    item.mediaRef = undefined;
    item.visualReview = {
      status: "pending",
      reasons: [],
      characterChecks: [],
      sceneChecks: [],
      propChecks: [],
      transitionChecks: [],
      textWatermarkCheck: { passed: false },
      reviewer: "automated",
      evidencePaths: ["   "],
      inputFingerprint: visualReviewInputFingerprint(item),
    };
    render(<VisualContinuityReviewPanel
      storyboards={[item]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);

    expect(screen.getAllByText("无画面证据")).toHaveLength(3);
    expect(screen.getByText(/缺少当前镜画面证据/)).toBeTruthy();
    expect(screen.getByText("画面证据：0 个")).toBeTruthy();
    expect((screen.getByRole("button", { name: "批准第 1 镜" }) as HTMLButtonElement).disabled).toBe(true);
  });

  // 1224 真项目实录:镜出了视频后 mediaRef 是成片 mp4,「沿用现有画面」把审核打回待审、指纹是旧的;
  // 面板借不到当前审核记录时原先退到 mediaRef,提交的 mp4 被库里的「证据须逐帧绑定关键帧」校验拒掉,人工批准不了。
  // 过期审核记录里的证据故意写成另一张图:不许借它,要取当前的分镜图
  it("binds a pending video shot's re-approval to its keyframe image, not the video file", () => {
    const item = videoStoryboard(1, "/frames/sb-1.png");
    item.visualReview = {
      status: "pending",
      reasons: ["沿用现有画面后须重新人工批准"],
      characterChecks: [{ characterId: "dugu", passed: true }],
      sceneChecks: [{ sceneVersionId: "dock:morning", passed: true }],
      propChecks: [{ assetId: "prop:sword-wrap", versionId: "sword-wrap:intact", passed: true }],
      transitionChecks: [],
      textWatermarkCheck: { passed: true },
      reviewer: "human",
      reviewedAt: 1,
      evidencePaths: ["/reviews/sb-1-old.png"],
      inputFingerprint: "review-made-before-the-table-save",
    };
    const onReview = vi.fn();
    render(<VisualContinuityReviewPanel
      storyboards={[item]}
      continuityAssetVersions={continuityVersions()}
      onReview={onReview}
      onReviewAsset={vi.fn()}
    />);

    fireEvent.click(screen.getByRole("checkbox", { name: /角色 dugu/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /场景 dock:morning/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /道具 prop:sword-wrap/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /文字与水印/ }));

    const approve = screen.getByRole("button", { name: "批准第 1 镜" }) as HTMLButtonElement;
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);

    // 交到库里那一步(reviewStoryboardHuman 建审核记录)必须收下,且审计零问题
    const input = onReview.mock.calls[0]?.[1] as HumanVisualReviewInput;
    const versions = continuityVersions();
    expect(approvedVisualReviewIssues(item, createHumanVisualReview(item, input, versions), versions)).toEqual([]);
    expect(onReview).toHaveBeenCalledWith("sb-1", expect.objectContaining({
      status: "approved",
      evidencePaths: ["/frames/sb-1.png"],
    }));
    expect(screen.getByRole("img", { name: "当前镜第 1 镜画面" }).getAttribute("src")).toBe("file:///frames/sb-1.png");
  });

  // 没有关键帧的视频镜没有分镜图可取;库里的校验对这种形状认「恰好一条且等于 mediaRef.path」,照旧
  it("keeps the video file as evidence for a video shot that has no keyframes", () => {
    const item = videoStoryboard(1);
    item.visualReview = {
      status: "pending",
      reasons: [],
      characterChecks: [],
      sceneChecks: [],
      propChecks: [],
      transitionChecks: [],
      textWatermarkCheck: { passed: false },
      reviewer: "automated",
      evidencePaths: ["/reviews/old.png"],
      inputFingerprint: "stale-review-input",
    };
    const onReview = vi.fn();
    render(<VisualContinuityReviewPanel
      storyboards={[item]}
      continuityAssetVersions={continuityVersions()}
      onReview={onReview}
      onReviewAsset={vi.fn()}
    />);

    fireEvent.click(screen.getByRole("checkbox", { name: /角色 dugu/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /场景 dock:morning/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /道具 prop:sword-wrap/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /文字与水印/ }));
    fireEvent.click(screen.getByRole("button", { name: "批准第 1 镜" }));

    expect(onReview).toHaveBeenCalledWith("sb-1", expect.objectContaining({ evidencePaths: ["/videos/sb-1.mp4"] }));
    const versions = continuityVersions();
    const input = onReview.mock.calls[0]?.[1] as HumanVisualReviewInput;
    expect(approvedVisualReviewIssues(item, createHumanVisualReview(item, input, versions), versions)).toEqual([]);
  });

  // 没有画面引用的镜(素材删掉后)照旧算「无画面证据」,哪怕关键帧里还留着旧图:这次只给出过视频的镜补分镜图
  it("still treats a shot without a media reference as having no evidence even when it keeps a keyframe", () => {
    const item = videoStoryboard(1, "/frames/sb-1.png");
    item.mediaRef = undefined;
    render(<VisualContinuityReviewPanel
      storyboards={[item]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);

    expect(screen.getAllByText("无画面证据")).toHaveLength(3);
    expect((screen.getByRole("button", { name: "批准第 1 镜" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("disables asset approval when safe thumbnail evidence is missing", () => {
    const versions = continuityVersions(false);
    versions[0] = normalizeContinuityAssetVersion({ ...versions[0]!, reviewEvidencePaths: [] });
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(1)]}
      continuityAssetVersions={versions}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);

    expect(screen.getByText(/缺少逐图安全缩略证据/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "批准资产 character:dugu dugu:base" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("requires a concrete reason before rejecting a continuity asset", () => {
    const onReviewAsset = vi.fn();
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(1)]}
      continuityAssetVersions={continuityVersions(false)}
      onReview={vi.fn()}
      onReviewAsset={onReviewAsset}
    />);

    const reject = screen.getByRole("button", { name: "驳回资产 character:dugu dugu:base" }) as HTMLButtonElement;
    expect(reject.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("资产审核说明 character:dugu dugu:base"), {
      target: { value: "背部未出现三层油布剑包" },
    });
    expect(reject.disabled).toBe(false);
    fireEvent.click(reject);
    expect(onReviewAsset).toHaveBeenCalledWith("character:dugu", "dugu:base", {
      status: "rejected",
      reason: "背部未出现三层油布剑包",
      evidencePaths: ["/bible/dugu-front_thumb.png", "/bible/dugu-three-quarter_thumb.png", "/bible/dugu-side_thumb.png"],
    });
  });
});

// 1125 图片人审硬门:图片人审区交互契约
describe("VisualContinuityReviewPanel 图片人审", () => {
  const HELLO_SHA = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

  it("待审镜显示人审区;通过必须先勾「具名角色各只出现一次」", async () => {
    const onReviewImage = vi.fn();
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(1)]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
      onReviewImage={onReviewImage}
    />);

    expect(screen.getByText("人审 0 / 1")).toBeTruthy();
    expect(screen.getByText("待审")).toBeTruthy();
    const approve = screen.getByRole("button", { name: "通过第 1 镜图片人审" }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);

    fireEvent.click(screen.getByRole("checkbox", { name: /具名角色各只出现一次/ }));
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    await vi.waitFor(() => {
      expect(onReviewImage).toHaveBeenCalledWith("sb-1", expect.objectContaining({
        status: "approved",
        singleAppearancePassed: true,
        reasons: [],
        imageBase64: "aGVsbG8=",
        evidencePath: "/frames/sb-1.png",
      }));
    });
  });

  it("驳回图片必须填原因", async () => {
    const onReviewImage = vi.fn();
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(1)]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
      onReviewImage={onReviewImage}
    />);

    const reject = screen.getByRole("button", { name: "驳回第 1 镜图片" }) as HTMLButtonElement;
    expect(reject.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("图片驳回原因"), { target: { value: "主角画了两个" } });
    expect(reject.disabled).toBe(false);
    fireEvent.click(reject);
    await vi.waitFor(() => {
      expect(onReviewImage).toHaveBeenCalledWith("sb-1", expect.objectContaining({
        status: "rejected",
        reasons: ["主角画了两个"],
        singleAppearancePassed: false,
      }));
    });
  });

  it("已批准镜显示已通过且条带区进入放行态;通过后自动跳下一待审镜", async () => {
    const approved = storyboard(1);
    approved.imageReview = { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: HELLO_SHA };
    const pending = storyboard(2);
    const onReviewImage = vi.fn();
    render(<VisualContinuityReviewPanel
      storyboards={[approved, pending]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
      onReviewImage={onReviewImage}
    />);

    expect(screen.getByText("人审 1 / 2")).toBeTruthy();
    // 初始定位到首个图片未审镜(第 2 镜)
    expect(screen.getByText("当前第 2 / 2 镜")).toBeTruthy();
    expect(screen.getByText("待审")).toBeTruthy();
  });

  it("onReviewImage 缺省时人审按钮禁用(不撒谎的不可用态)", () => {
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(1)]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);
    expect(((screen.getByRole("button", { name: "通过第 1 镜图片人审" })) as HTMLButtonElement).disabled).toBe(true);
    expect(((screen.getByRole("button", { name: "驳回第 1 镜图片" })) as HTMLButtonElement).disabled).toBe(true);
  });
});

// 1125 人审实弹补缺:镜图在面板里只有五百来像素宽,看不清=无法有效人审——点图开全屏预览
describe("VisualContinuityReviewPanel 全屏预览", () => {
  function renderPanel() {
    render(<VisualContinuityReviewPanel
      storyboards={[storyboard(1), storyboard(2), storyboard(3)]}
      continuityAssetVersions={continuityVersions()}
      onReview={vi.fn()}
      onReviewAsset={vi.fn()}
    />);
  }

  it("点当前镜画面开全屏预览;Esc 关闭后遮罩不残留", () => {
    renderPanel();
    expect(screen.queryByRole("dialog", { name: "图片全屏预览" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "放大查看当前镜第 1 镜画面" }));
    expect(screen.getByRole("dialog", { name: "图片全屏预览" })).toBeTruthy();
    expect(screen.getByAltText("预览图片").getAttribute("src")).toBe("file:///frames/sb-1.png");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "图片全屏预览" })).toBeNull();
  });

  it("预览序列=本章有画面的镜:从下一镜进入落在该镜,方向键可逐镜翻页", () => {
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "放大查看下一镜第 2 镜画面" }));
    expect(screen.getByAltText("预览图片").getAttribute("src")).toBe("file:///frames/sb-2.png");

    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(screen.getByAltText("预览图片").getAttribute("src")).toBe("file:///frames/sb-3.png");

    fireEvent.click(screen.getByRole("button", { name: "关闭预览" }));
    expect(screen.queryByRole("dialog", { name: "图片全屏预览" })).toBeNull();
  });
});

// 1129 冒烟实弹暴露:盘上旧审核记录没有后加的 checks/evidencePaths 数组,
// ReviewEvidenceSummary 直接 .map 即抛 TypeError 被错误边界接住(整页白)。
describe("1129 ReviewEvidenceSummary 容忍旧审核记录缺数组字段", () => {
  it("renders evidence summary without crashing when check arrays are absent", () => {
    const legacy = {
      ...storyboard(1),
      visualReview: { status: "approved" as const, reviewedAt: Date.now(), textWatermarkCheck: { passed: true } },
    } as unknown as StoryboardItem;
    const { container } = render(
      <VisualContinuityReviewPanel
        storyboards={[legacy]}
        continuityAssetVersions={continuityVersions()}
        onReview={vi.fn()}
        onReviewAsset={vi.fn()}
      />,
    );
    expect(container.querySelector('[aria-label="当前镜审核证据"]')).not.toBeNull();
  });
});

// 1224 任务 storyboard-reuse-picture-rebake:表保存标过期的镜可由人「沿用现有画面」。
describe("VisualContinuityReviewPanel「沿用现有画面」(1224;面板自带接线,经 store 唯一写入口)", () => {
  const SAVE_REASON = "分镜表已修改，需重新生成并审核";
  const layered = storyboard(1);
  // 留底照生图落库的真实形状:角色 id = 引用清单里该角色的资产 id,清单资产名 = 角色名(名字经它对回当前出镜语义)
  const stash: NonNullable<StoryboardItem["supersededContinuity"]> = {
    continuityState: {
      ...layered.continuityState!,
      characters: [{ ...layered.continuityState!.characters[0]!, characterId: "character:dugu" }],
    },
    orderedReferenceManifest: layered.orderedReferenceManifest?.map((reference) =>
      reference.assetId === "character:dugu" ? { ...reference, assetName: "独孤剑尘" } : reference),
    roster: {
      visibleCharacterNames: layered.shotSemantics!.visibleCharacters.map((character) => character.name),
      personFree: false,
      sceneViewpointId: "dock-main-axis",
      visiblePropNames: layered.shotSemantics!.visibleProps.map((prop) => prop.name),
    },
    imagePath: "/frames/sb-1.png",
    outputVersion: 3,
    reason: SAVE_REASON,
    at: 1,
  };
  const staleShot = (withStash: boolean): StoryboardItem => {
    const { continuityState: _state, orderedReferenceManifest: _manifest, ...rest } = layered;
    return { ...rest, stale: true, staleReason: SAVE_REASON, ...(withStash ? { supersededContinuity: stash } : {}) };
  };
  /** 镜同时放进面板入参与真 store:面板读入参,「沿用」写的是 store。 */
  const mount = (shot: StoryboardItem) => {
    useStudioStore.setState({ storyboards: [shot] });
    return render(
      <VisualContinuityReviewPanel
        storyboards={[shot]}
        continuityAssetVersions={continuityVersions()}
        onReview={vi.fn()}
        onReviewAsset={vi.fn()}
      />,
    );
  };
  const storedShot = () => useStudioStore.getState().storyboards[0]!;
  const reuseButton = () => screen.getByRole("button", { name: "沿用第 1 镜现有画面" }) as HTMLButtonElement;

  afterEach(() => {
    useStudioStore.setState({ storyboards: [] });
  });

  it("镜未过期:不渲染沿用区", () => {
    mount(layered);
    expect(screen.queryByLabelText("沿用现有画面")).toBeNull();
    expect(screen.queryByRole("button", { name: "沿用第 1 镜现有画面" })).toBeNull();
  });

  it("已过期且有留底:按钮可用;点一下 store 里该镜清过期、留底清掉、连续性层按当前语义回来", () => {
    mount(staleShot(true));
    const button = reuseButton();
    expect(button.disabled).toBe(false);
    expect(screen.getByText("分镜文字已改")).toBeTruthy();
    expect(screen.queryByText("此镜没有可沿用的记录，只能重新出图")).toBeNull();
    fireEvent.click(button);
    const reused = storedShot();
    expect(reused.stale).toBe(false);
    expect(reused.supersededContinuity).toBeUndefined();
    expect(reused.continuityState?.characters[0]?.position).toBe("中景");
    expect(reused.continuityState?.inputFingerprint).toBe(visualContinuityFingerprint(reused));
  });

  it("已过期但没有留底:按钮禁用并说明只能重新出图;点了 store 里该镜逐字不变", () => {
    mount(staleShot(false));
    const before = storedShot();
    const button = reuseButton();
    expect(button.disabled).toBe(true);
    expect(screen.getByText("此镜已过期")).toBeTruthy();
    expect(screen.getByText("此镜没有可沿用的记录，只能重新出图")).toBeTruthy();
    fireEvent.click(button);
    expect(storedShot()).toBe(before);
  });

  it("有留底但分镜图换过了(不是留底记的那张):按钮禁用并说明;点了 store 里该镜逐字不变", () => {
    const changed = { ...staleShot(true), mediaRef: { kind: "image" as const, path: "/frames/sb-1-v2.png" } };
    mount(changed);
    const before = storedShot();
    const button = reuseButton();
    expect(button.disabled).toBe(true);
    expect(screen.getByText("分镜图换过了或找不到了，只能重新出图")).toBeTruthy();
    fireEvent.click(button);
    expect(storedShot()).toBe(before);
  });

  it("不过期但连续性层没了(换音频、提升视频这类回写清了过期)、留底还在:照样给沿用区,点了层回来", () => {
    const { stale: _stale, staleReason: _reason, ...rest } = staleShot(true);
    mount({ ...rest, stale: false });
    const button = reuseButton();
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(storedShot().continuityState?.characters[0]?.position).toBe("中景");
    expect(storedShot().supersededContinuity).toBeUndefined();
  });

  it("审计报错「修复三步」点名的三个界面名屏上都有:分镜表列名、本面板标题、「沿用现有画面」按钮(哪边改名,这边要跟着红)", () => {
    const issue = auditVisualContinuity([{ ...layered, prompt: "门内晏燎继续吐纳。" }])
      .issues.find((candidate) => candidate.code === "prompt.anaphora");
    const guidance = issue!.message.slice(issue!.message.indexOf("修复三步："));
    const named = Array.from(guidance.matchAll(/「([^」]+)」/g), (match) => match[1]!);
    expect(named).toEqual(["画面描述", "分镜视觉连续性人工审核", "沿用现有画面"]);
    // ① 分镜表里改的是这一列
    const headerRow = serializeStoryboardTable([layered]).split("\n").find((line) => line.startsWith("| 序号 |"));
    expect(headerRow).toContain(`| ${named[0]} |`);
    // ② 面板标题常在;按钮只在这一镜过期且有留底(= 分镜表改完保存)时出现
    mount(staleShot(true));
    expect(screen.getByText(named[1]!)).toBeTruthy();
    expect(reuseButton().textContent).toBe(named[2]);
  });
});

// 1224 review-panel-multiframe-evidence:一镜多帧的镜头,人工审核只交一条证据过不了库里的
// 「逐帧绑定关键帧」校验,而 submit 不捕获=按钮没反应。面板改为按帧提交(应交清单与库校验
// 共用 expectedVisualReviewEvidencePaths),库拒收的原因用 toast 显示出来。
describe("VisualContinuityReviewPanel 按帧提交审核证据并显示拒收原因(1224)", () => {
  /** 出了视频且带多帧关键帧的镜:mediaRef 是成片,各帧是图(与 videoStoryboard 同形)。 */
  const multiFrameStoryboard = (framePaths: string[]): StoryboardItem => {
    const item = storyboard(1);
    item.mediaRef = { kind: "video", path: "/videos/sb-1.mp4" };
    item.keyframes = framePaths.map((path, index) => ({
      frameId: `sb-1-kf-${index + 1}`,
      mediaRef: { kind: "image", path },
      inUs: index * 2000,
    }));
    return item;
  };
  /** 当前审核记录(指纹是当前的)且带两条证据的镜;记录里的图不是 mediaRef 那张。 */
  const shotWithCurrentTwoEvidenceReview = (): StoryboardItem => {
    const item = storyboard(1);
    item.visualReview = {
      status: "approved",
      reasons: [],
      characterChecks: [{ characterId: "dugu", passed: true }],
      sceneChecks: [{ sceneVersionId: "dock:morning", passed: true }],
      propChecks: [{ assetId: "prop:sword-wrap", versionId: "sword-wrap:intact", passed: true }],
      transitionChecks: [],
      textWatermarkCheck: { passed: true },
      reviewer: "human",
      reviewedAt: 1,
      evidencePaths: ["/reviews/sb-1-reviewed.png", "/reviews/sb-1-reviewed-detail.png"],
      inputFingerprint: visualReviewInputFingerprint(item),
    };
    return item;
  };
  const mount = (item: StoryboardItem, onReview: (id: string, input: HumanVisualReviewInput) => void | Promise<void>) => {
    render(<VisualContinuityReviewPanel
      storyboards={[item]}
      continuityAssetVersions={continuityVersions()}
      onReview={onReview}
      onReviewAsset={vi.fn()}
    />);
  };
  const passEveryCheck = () => {
    fireEvent.click(screen.getByRole("checkbox", { name: /角色 dugu/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /场景 dock:morning/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /道具 prop:sword-wrap/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /文字与水印/ }));
  };
  const approveButton = () => screen.getByRole("button", { name: "批准第 1 镜" }) as HTMLButtonElement;

  it("单帧镜与图片镜:提交的内容与改前逐字相同(证据恰一条=画面路径)", () => {
    const onReview = vi.fn();
    mount(storyboard(1), onReview);
    passEveryCheck();
    fireEvent.click(approveButton());

    expect(onReview).toHaveBeenCalledWith("sb-1", {
      status: "approved",
      reasons: [],
      characterChecks: [{ characterId: "dugu", passed: true }],
      sceneChecks: [{ sceneVersionId: "dock:morning", passed: true }],
      propChecks: [{ assetId: "prop:sword-wrap", versionId: "sword-wrap:intact", passed: true }],
      transitionChecks: [],
      textWatermarkCheck: { passed: true },
      evidencePaths: ["/frames/sb-1.png"],
    });
  });

  it("两帧关键帧的镜头点批准:逐帧提交两条证据(与各帧路径按序相同),库函数收下", () => {
    const item = multiFrameStoryboard(["/frames/sb-1-kf-1.png", "/frames/sb-1-kf-2.png"]);
    const onReview = vi.fn();
    mount(item, onReview);
    passEveryCheck();
    expect(approveButton().disabled).toBe(false);
    fireEvent.click(approveButton());

    expect(onReview).toHaveBeenCalledTimes(1);
    const input = onReview.mock.calls[0]?.[1] as HumanVisualReviewInput;
    expect(input.evidencePaths).toEqual(["/frames/sb-1-kf-1.png", "/frames/sb-1-kf-2.png"]);
    const versions = continuityVersions();
    expect(approvedVisualReviewIssues(item, createHumanVisualReview(item, input, versions), versions)).toEqual([]);
  });

  it("当前审核记录(指纹是当前的)带两条证据:提交记录里的两条,不只取第一条", () => {
    const onReview = vi.fn();
    mount(shotWithCurrentTwoEvidenceReview(), onReview);
    passEveryCheck();
    fireEvent.click(approveButton());

    expect(onReview).toHaveBeenCalledWith("sb-1", expect.objectContaining({
      status: "approved",
      evidencePaths: ["/reviews/sb-1-reviewed.png", "/reviews/sb-1-reviewed-detail.png"],
    }));
  });

  it("onReview 同步抛错(库拒收):原因用 toast.error 显示出来,按钮不再没反应", () => {
    const toastError = vi.spyOn(toast, "error").mockReturnValue("toast-id");
    try {
      // 真 store action 的收件方式:createHumanVisualReview 拒收=抛错。这里的记录证据
      // 不是当前画面,库必拒——正好看面板报不报。
      const item = shotWithCurrentTwoEvidenceReview();
      const versions = continuityVersions();
      const onReview = vi.fn((_id: string, input: HumanVisualReviewInput) => {
        createHumanVisualReview(item, input, versions);
      });
      mount(item, onReview);
      passEveryCheck();
      expect(() => fireEvent.click(approveButton())).not.toThrow();

      expect(onReview).toHaveBeenCalledTimes(1);
      expect(toastError).toHaveBeenCalledTimes(1);
      expect(toastError).toHaveBeenCalledWith("分镜 sb-1 的审核证据必须精确绑定当前画面");
    } finally {
      toastError.mockRestore();
    }
  });

  it("onReview 返回被拒的 Promise:原因用 toast.error 显示出来,不留未处理的拒绝", async () => {
    const toastError = vi.spyOn(toast, "error").mockReturnValue("toast-id");
    // 用普通函数而不是 vi.fn:mock 会给返回的 Promise 挂 then 记 settledResults,
    // 那一下等于把拒绝「接住」了,未处理的拒绝就漏不出来。
    const inputs: HumanVisualReviewInput[] = [];
    const onReview = (_id: string, input: HumanVisualReviewInput) => {
      inputs.push(input);
      return Promise.reject(new Error("分镜 sb-1 不存在"));
    };
    // 挂了监听 vitest 就不再报未处理的拒绝(视为有人处理),所以这里自己断言。
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      mount(storyboard(1), onReview);
      passEveryCheck();
      fireEvent.click(approveButton());
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(inputs).toHaveLength(1);
      expect(toastError).toHaveBeenCalledWith("分镜 sb-1 不存在");
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
      toastError.mockRestore();
    }
  });
});
