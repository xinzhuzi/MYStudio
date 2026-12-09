// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addReferenceImageNode,
  addGeneratedImageNode,
  createImageWorkflowGraph,
  setGeneratedImageResult,
} from "@/lib/studio/image-workflow";
import { useProjectStore } from "@/stores/project/project-store";
import {
  mergeStudioWorkflowShards,
  planStudioWorkflowShards,
} from "@/lib/storage/studio-workflow-shards";
import { useCharacterLibraryStore } from "@/stores/library/character-library-store";
import { usePropsLibraryStore } from "@/stores/library/props-library-store";
import { useSceneStore } from "@/stores/library/scene-store";
import type { AgentWorkData, ContinuityAssetVersion, EntityExtractionResult, NovelChapter, StoryboardItem } from "@/types/studio";
import { useStudioStore } from "./studio-store";
import { fileStorage } from "@/lib/storage/indexed-db-storage";
import { STUDIO_WORKFLOW_PERSIST_VERSION, STUDIO_WORKFLOW_STORAGE_KEY } from "./studio-store-persistence";
import { storyboardSourceFingerprint } from "./studio-store-continuity-helpers";
import {
  approvedVisualReview,
  storyboardShotSemanticsFingerprint,
  visualContinuityFingerprint,
  visualReviewInputFingerprint,
} from "@/lib/studio/visual-continuity";

// G1(批1步骤1 RED,10-13-audit4-gen-chain):switchChapter 章工作区装载接线——
// 装载器 mock 按 (pid,id) 返回夹具;模块其余导出(分片持久化/共享域判定)保持真身,
// 既有用例的持久化与 mergeWindow 路径零变化
const loadStudioChapterWorkspaceMock = vi.hoisted(() => vi.fn());
const studioStorageAdapter = vi.hoisted(() => ({ current: undefined as import("zustand/middleware").StateStorage | undefined }));

vi.mock("@/lib/storage/project-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/project-storage")>();
  return {
    ...actual,
    createStudioWorkflowShardedStorage: (...args: Parameters<typeof actual.createStudioWorkflowShardedStorage>) => {
      const storage = actual.createStudioWorkflowShardedStorage(...args);
      studioStorageAdapter.current = storage;
      return storage;
    },
    loadStudioChapterWorkspace: loadStudioChapterWorkspaceMock,
  };
});

// A批(10-14-audit4-residuals)R2:装载失败 toast 断言用——sonner 全 mock,免 jsdom 渲染依赖
const toastErrorMock = vi.hoisted(() => vi.fn());

vi.mock("sonner", () => ({
  toast: { error: toastErrorMock, success: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

// Keep Zustand's production JSON storage and its real sharded read provenance.
// Only the browser disk is synthetic; no test supplies an ownership token.
const productionStorage = useStudioStore.persist.getOptions().storage;
if (!productionStorage) throw new Error("Production Studio JSON storage missing");
const pendingStudioSaves: Promise<unknown>[] = [];
const trackedProductionStorage = {
  ...productionStorage,
  setItem: (name: string, value: Parameters<typeof productionStorage.setItem>[1]) => {
    const pending = Promise.resolve(productionStorage.setItem(name, value));
    pendingStudioSaves.push(pending);
    void pending.catch(() => undefined);
    return pending;
  },
};

async function settleStudioSaves() {
  while (pendingStudioSaves.length > 0) {
    const results = await Promise.allSettled(pendingStudioSaves.splice(0));
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
    }
  }
}

async function prepareStudioProjectFixture(
  pid: string,
  state?: Record<string, unknown>,
  version = STUDIO_WORKFLOW_PERSIST_VERSION,
  format: "legacy" | "shards" = "legacy",
) {
  await settleStudioSaves();
  window.localStorage.clear();
  useProjectStore.setState({ activeProjectId: pid });
  useStudioStore.persist.setOptions({ storage: trackedProductionStorage });
  if (!state) return;
  const envelope = JSON.stringify({ state, version });
  if (format === "legacy") {
    window.localStorage.setItem(`_p/${pid}/${STUDIO_WORKFLOW_STORAGE_KEY}`, envelope);
    return;
  }
  const plan = planStudioWorkflowShards(envelope);
  for (const file of plan.files) {
    window.localStorage.setItem(`_p/${pid}/studio-workflow/${file.name.slice(0, -5)}`, file.content);
  }
  window.localStorage.setItem(`_p/${pid}/studio-workflow/manifest`, JSON.stringify(plan.manifest));
}

async function hydrateEmptyStudioProject(pid: string) {
  await prepareStudioProjectFixture(pid);
  await useStudioStore.persist.rehydrate();
  expect(useStudioStore.persist.hasHydrated()).toBe(true);
}

beforeEach(() => {
  useStudioStore.persist.setOptions({ storage: trackedProductionStorage });
});

afterEach(async () => {
  useStudioStore.getState().resetStudioWorkflow();
  useCharacterLibraryStore.getState().reset();
  useSceneStore.getState().reset();
  usePropsLibraryStore.setState({
    items: [],
    folders: [],
    selectedFolderId: "all",
  });
  await settleStudioSaves();
});

describe("studio workflow store", () => {
  it("skips novel file mirrors when the Electron window bridge is unavailable", () => {
    vi.stubGlobal("window", undefined);

    try {
      expect(() => useStudioStore.getState().replaceNovelText("第1章 雨夜入镇\n独孤剑尘入镇。"))
        .not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("normalizes legacy chapter identity and advances revision only for source changes", () => {
    const legacyChapter: NovelChapter = {
      id: "chapter-001",
      index: 1,
      title: "第1章 雨夜",
      sourceText: "王离进城。",
      importedAt: 1710000000000,
    };
    useStudioStore.setState({ novelChapters: [legacyChapter] });

    const update = useStudioStore.getState().updateNovelChapter;
    update("chapter-001", {
      sourceId: "caller-controlled-id",
      revision: 99,
      eventTaskState: "success",
    });
    expect(useStudioStore.getState().novelChapters[0]).toMatchObject({
      sourceId: "chapter-001",
      revision: 1,
      eventTaskState: "success",
    });

    update("chapter-001", {
      title: "第1章 雨夜",
      volume: undefined,
      sourceText: "王离进城。",
      eventState: "状态已更新",
      sourceId: "caller-controlled-id",
      revision: 99,
    });
    expect(useStudioStore.getState().novelChapters[0]?.revision).toBe(1);

    update("chapter-001", { title: "第1章 新标题", sourceId: "caller-controlled-id", revision: 99 });
    expect(useStudioStore.getState().novelChapters[0]).toMatchObject({
      title: "第1章 新标题",
      sourceId: "chapter-001",
      revision: 2,
    });

    update("chapter-001", { volume: "第二卷", sourceId: "caller-controlled-id", revision: 99 });
    update("chapter-001", { sourceText: "王离进入新卷。", sourceId: "caller-controlled-id", revision: 99 });
    expect(useStudioStore.getState().novelChapters[0]?.revision).toBe(4);

    update("chapter-001", {
      eventAnalysis: {
        chapterLabel: "第1章 新标题",
        characters: ["王离"],
        coreEvent: "王离进入新卷",
        mainlineRelation: "强（线索推进）",
        informationDensity: "中",
        estimatedDurationSec: 40,
        emotionTags: ["转折"],
        rawLine: "",
      },
      eventTaskState: "success",
      eventSummary: "王离进入新卷",
      sourceId: "caller-controlled-id",
      revision: 99,
    });
    expect(useStudioStore.getState().novelChapters[0]).toMatchObject({
      sourceId: "chapter-001",
      revision: 4,
      eventTaskState: "success",
    });
  });

  it("rehydrates the full persisted state while preserving action identity", async () => {
    const originalOptions = useStudioStore.persist.getOptions();
    const actions = {
      addMaterial: useStudioStore.getState().addMaterial,
      setWorkflowConfig: useStudioStore.getState().setWorkflowConfig,
      resetStudioWorkflow: useStudioStore.getState().resetStudioWorkflow,
    };
    const persistedState = {
      materials: [{ id: "material-restored", name: "原始素材", localPath: "/素材/原始.txt", size: 12, importedAt: 1 }],
      novelChapters: [{ id: "chapter-restored", title: "恢复章节", content: "正文" }],
      sourceBible: "# 原著圣经\n## 一句话主线\n恢复主线",
      agentWorkData: [{ key: "directorPlan", data: "恢复工作" }],
      entityExtractions: [{ id: "entity-restored", chapterId: "chapter-001", entities: [] }],
      scriptPlans: [{ id: "plan-restored", title: "恢复计划", scenes: [] }],
      seriesBible: { title: "恢复设定" },
      episodeOutlines: [{ id: "outline-restored", episodeId: "chapter-001", title: "恢复大纲" }],
      storyboards: [{ id: "storyboard-restored", episodeId: "chapter-001", index: 1 }],
      continuityAssetVersions: [{ assetId: "asset-restored", versionId: "asset-restored:v1", assetKind: "character", label: "恢复资产", referenceImagePaths: [] }],
      productionTracks: [{ id: "track-restored", episodeId: "chapter-001", storyboardIds: [], candidateVideoIds: [] }],
      videoCandidates: [{ id: "video-restored", trackId: "track-restored", provider: "ffmpeg-local", state: "ready" }],
      // 带指纹=当前代分镜流,水合保留(无指纹旧流会被 dropLegacyStoryboardWorkflows 清掉)
      imageWorkflows: [{ id: "workflow-restored", name: "恢复工作流", nodes: [], edges: [], target: { kind: "storyboard", id: "storyboard-restored" }, targetSourceFingerprint: "fp-restored", createdAt: 1, updatedAt: 1 }],
      agentRuns: [{ id: "run-restored", key: "directorPlan", phase: "scriptPlan", status: "success", inputSummary: "恢复" }],
      mediaTasks: [{ id: "task-restored", kind: "storyboardImage", targetId: "storyboard-restored", status: "success" }],
      eventGraph: [{ id: "event-restored", projectId: "project-a", episodeId: "chapter-001", eventType: "test" }],
      projectMemoryRecords: [{ id: "memory-restored", projectId: "project-a", episodeId: "chapter-001", content: "恢复记忆" }],
      workflowConfig: { autoAnalyzeEventsOnImport: true, episodeDurationMin: 7 },
    };

    const originalPid = useProjectStore.getState().activeProjectId;
    await prepareStudioProjectFixture("proj-legacy-hydration", persistedState, 9);

    try {
      await expect(useStudioStore.persist.rehydrate()).resolves.toBeUndefined();
      const state = useStudioStore.getState();
      expect(state.materials).toEqual(persistedState.materials);
      expect(state.novelChapters).toEqual(persistedState.novelChapters);
      expect(state.sourceBible).toEqual(persistedState.sourceBible);
      expect(state.agentWorkData).toEqual(persistedState.agentWorkData);
      expect(state.entityExtractions).toEqual(persistedState.entityExtractions);
      expect(state.scriptPlans).toEqual(persistedState.scriptPlans);
      expect(state.seriesBible).toEqual(persistedState.seriesBible);
      expect(state.episodeOutlines).toEqual(persistedState.episodeOutlines);
      expect(state.storyboards).toEqual(persistedState.storyboards);
      expect(state.continuityAssetVersions).toHaveLength(1);
      expect(state.productionTracks).toEqual(persistedState.productionTracks);
      expect(state.videoCandidates).toEqual(persistedState.videoCandidates);
      expect(state.imageWorkflows).toEqual(persistedState.imageWorkflows);
      expect(state.agentRuns).toEqual(persistedState.agentRuns);
      expect(state.mediaTasks).toEqual(persistedState.mediaTasks);
      expect(state.eventGraph).toEqual(persistedState.eventGraph);
      expect(state.projectMemoryRecords).toEqual(persistedState.projectMemoryRecords);
      // episodeDurationMin 水合钳制:存量 7 超上限 3,merge 期归一为 3
      expect(state.workflowConfig).toEqual({ autoAnalyzeEventsOnImport: true, episodeDurationMin: 3 });
      expect(state.addMaterial).toBe(actions.addMaterial);
      expect(state.setWorkflowConfig).toBe(actions.setWorkflowConfig);
      expect(state.resetStudioWorkflow).toBe(actions.resetStudioWorkflow);
    } finally {
      useStudioStore.persist.setOptions(originalOptions);
      useStudioStore.getState().resetStudioWorkflow();
      await settleStudioSaves();
      useProjectStore.setState({ activeProjectId: originalPid });
    }
  });

  it("水合收割上一会话中断的任务台账(1016 控制球僵尸徽章修复):上一会话 running/queued → failed,本会话在途保留", async () => {
    const originalOptions = useStudioStore.persist.getOptions();
    const persistedState = {
      agentRuns: [
        { id: "run-zombie", key: "directorPlan", phase: "plan", status: "running", inputSummary: "directorPlan:chapter-001:4600", startedAt: 1 },
        { id: "run-live", key: "scriptDraft", phase: "draft", status: "running", inputSummary: "本会话在途", startedAt: Date.now() },
      ],
      mediaTasks: [
        { id: "task-zombie", kind: "storyboardImage", targetId: "t", status: "queued", createdAt: 1, updatedAt: 1 },
      ],
    };
    const originalPid = useProjectStore.getState().activeProjectId;
    await prepareStudioProjectFixture("proj-legacy-hydration", persistedState, 9);

    try {
      await expect(useStudioStore.persist.rehydrate()).resolves.toBeUndefined();
      const state = useStudioStore.getState();
      const zombie = state.agentRuns.find((run) => run.id === "run-zombie");
      expect(zombie?.status).toBe("failed");
      expect(zombie?.errorReason).toBe("应用重启，任务中断");
      expect(typeof zombie?.finishedAt).toBe("number");
      expect(state.agentRuns.find((run) => run.id === "run-live")?.status).toBe("running");
      expect(state.mediaTasks.find((task) => task.id === "task-zombie")?.status).toBe("failed");
    } finally {
      useStudioStore.persist.setOptions(originalOptions);
      useStudioStore.getState().resetStudioWorkflow();
      await settleStudioSaves();
      useProjectStore.setState({ activeProjectId: originalPid });
    }
  });

  it("rejects transient image media during legacy and same-version hydration", async () => {
    const originalOptions = useStudioStore.persist.getOptions();
    const originalPid = useProjectStore.getState().activeProjectId;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const validGraph = {
      id: "workflow-valid",
      name: "可恢复工作流",
      target: { kind: "free" },
      // 非空(零节点空流按 08-30 旧数据清理裁定会被清掉,此处验证瞬态媒体拒绝语义)
      nodes: [{ id: "gen-ok", type: "generated", resultUrl: "project-file://dao/ok.png" }],
      edges: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const legacyReferenceGraph = {
      id: "workflow-data-url",
      name: "历史参考图",
      target: { kind: "free" },
      nodes: [{ id: "ref-1", type: "reference", imageUrl: "data:image/png;base64,AAAA" }],
      edges: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const currentGeneratedGraph = {
      id: "workflow-blob-url",
      name: "当前生成图",
      target: { kind: "free" },
      nodes: [{ id: "gen-1", type: "generated", resultUrl: "blob:https://app.invalid/result" }],
      edges: [],
      createdAt: 1,
      updatedAt: 1,
    };

    try {
      for (const version of [9, STUDIO_WORKFLOW_PERSIST_VERSION]) {
        useStudioStore.getState().resetStudioWorkflow();
        await prepareStudioProjectFixture("proj-media-hydration", {
          imageWorkflows: [legacyReferenceGraph, currentGeneratedGraph, validGraph],
        }, version, "shards");

        await expect(useStudioStore.persist.rehydrate()).resolves.toBeUndefined();
        expect(useStudioStore.getState().imageWorkflows.map((graph) => graph.id)).toEqual(["workflow-valid"]);
      }
      expect(warn).toHaveBeenCalledTimes(4);
      expect(warn.mock.calls.flat().join(" ")).not.toContain("base64");
    } finally {
      warn.mockRestore();
      useStudioStore.persist.setOptions(originalOptions);
      useStudioStore.getState().resetStudioWorkflow();
      await settleStudioSaves();
      useProjectStore.setState({ activeProjectId: originalPid });
    }
  });

  it("derives asset approval from a dedicated human review and does not trust an approved boolean", () => {
    const versions: ContinuityAssetVersion[] = [{
      assetId: "char-dugu",
      versionId: "char-dugu:grey-town:v1",
      assetKind: "character" as const,
      label: "灰衫入镇态",
      referenceImagePaths: ["/dugu/front.png", "/dugu/three-quarter.png", "/dugu/full-body.png"],
      reviewEvidencePaths: ["/reviews/dugu-front_thumb.png", "/reviews/dugu-three-quarter_thumb.png", "/reviews/dugu-full-body_thumb.png"],
      reviewEvidenceSha256: Array.from({ length: 3 }, () => "a".repeat(64)),
      referenceViewTypes: ["front", "three-quarter", "side"],
      identityAnchors: { faceShape: "清瘦长脸", uniqueMarks: ["银白长发"], hairStyle: "半束高髻" },
      negativePrompt: { avoid: ["黑发", "腰悬完整剑"] },
      wardrobeVersion: "grey-town",
      structurallyComplete: true,
      contentFingerprint: "forged-content-fingerprint",
      approved: true,
      source: "project-character-bible",
    }];

    useStudioStore.getState().replaceContinuityAssetVersions(versions);
    versions[0]!.referenceImagePaths.push("/dugu/late-mutation.png");

    expect(useStudioStore.getState().continuityAssetVersions[0]).toMatchObject({
      structurallyComplete: true,
      approved: false,
      referenceImagePaths: ["/dugu/front.png", "/dugu/three-quarter.png", "/dugu/full-body.png"],
    });
    expect(useStudioStore.getState().continuityAssetVersions[0]?.contentFingerprint).not.toBe("forged-content-fingerprint");

    expect(() => useStudioStore.getState().reviewContinuityAssetVersionHuman(
      "char-dugu",
      "char-dugu:grey-town:v1",
      { status: "approved", evidencePaths: ["/reviews/dugu-front_thumb.png", "/reviews/dugu-three-quarter_thumb.png", "/reviews/dugu-full-body_thumb.png"], reviewedAt: 10 },
    )).toThrow("必须先通过本地缩略图文件与 SHA-256 安全校验");
    useStudioStore.getState().replaceContinuityAssetVersions([{
      ...useStudioStore.getState().continuityAssetVersions[0]!,
      reviewEvidenceVerifiedAt: 1,
    }]);

    useStudioStore.getState().reviewContinuityAssetVersionHuman(
      "char-dugu",
      "char-dugu:grey-town:v1",
      { status: "approved", evidencePaths: ["/reviews/dugu-front_thumb.png", "/reviews/dugu-three-quarter_thumb.png", "/reviews/dugu-full-body_thumb.png"], reviewedAt: 10 },
    );
    expect(useStudioStore.getState().continuityAssetVersions[0]).toMatchObject({
      approved: true,
      approval: { reviewer: "human", status: "approved", reviewedAt: 10 },
    });
  });

  it("invalidates asset approval and propagates storyboard stale state after canonical content changes", () => {
    useStudioStore.getState().replaceContinuityAssetVersions([{
      assetId: "scene:dock",
      versionId: "dock:morning",
      assetKind: "scene",
      label: "码头晨雾主轴",
      referenceImagePaths: ["/dock.png"],
      reviewEvidencePaths: ["/reviews/dock_thumb.png"],
      reviewEvidenceSha256: ["a".repeat(64)],
      reviewEvidenceVerifiedAt: 1,
      sceneViewpointId: "dock:front",
      spatialLayout: "河岸、栈桥与仓棚位置固定",
      lightingDesign: "冷青晨雾",
      colorPalette: "墨青灰蓝",
      structurallyComplete: true,
      contentFingerprint: "",
      approved: false,
      source: "project-scene-bible",
    }]);
    useStudioStore.getState().reviewContinuityAssetVersionHuman(
      "scene:dock",
      "dock:morning",
      { status: "approved", evidencePaths: ["/reviews/dock_thumb.png"], reviewedAt: 10 },
    );
    const approved = useStudioStore.getState().continuityAssetVersions[0]!;
    for (const index of [1, 2]) {
      useStudioStore.getState().addStoryboard({
        id: `asset-stale-${index}`,
        episodeId: "chapter-001",
        index,
        trackKey: "dock",
        orderedReferenceManifest: [{
          order: 1,
          assetId: approved.assetId,
          assetKind: "scene",
          versionId: approved.versionId,
          imagePath: approved.referenceImagePaths[0],
          referenceRole: "scene-viewpoint",
          sceneViewpointId: approved.sceneViewpointId,
          contentFingerprint: approved.contentFingerprint,
          approvalFingerprint: approved.approvalFingerprint,
          approved: true,
        }],
        continuityState: {
          groupId: "dock",
          previousStoryboardId: index > 1 ? `asset-stale-${index - 1}` : undefined,
          sceneVersionId: approved.versionId,
          sceneViewpointId: approved.sceneViewpointId!,
          lighting: "冷青晨雾",
          palette: "墨青灰蓝",
          actionIn: "承接",
          actionOut: "继续",
          characters: [],
          inputFingerprint: "",
        },
      });
    }

    useStudioStore.getState().replaceContinuityAssetVersions([{
      ...approved,
      spatialLayout: "修改后的河岸、栈桥与仓棚布局",
    }]);

    expect(useStudioStore.getState().continuityAssetVersions[0]?.approved).toBe(false);
    expect(useStudioStore.getState().storyboards).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "asset-stale-1", stale: true, visualReview: undefined }),
      expect.objectContaining({ id: "asset-stale-2", stale: true }),
    ]));
  });

  it("persists continuity contracts and marks downstream shots stale after an upstream change", () => {
    const store = useStudioStore.getState();
    for (const index of [1, 2, 3]) {
      const storyboard: StoryboardItem = {
        id: `continuity-${index}`,
        episodeId: "chapter-001",
        index,
        trackKey: "dock",
        trackId: "",
        duration: 4,
        prompt: `码头镜头 ${index}`,
        videoDesc: `码头镜头 ${index}`,
        assetIds: ["scene:dock"],
        state: "ready",
        shotSemantics: {
          sceneViewpointId: "dock:front",
          personFree: true,
          visibleCharacters: [],
          visibleProps: [],
          actionIn: index > 1 ? "承接前镜" : "建立场景",
          actionOut: "向右",
        },
        orderedReferenceManifest: [{
          order: 1,
          assetId: "scene:dock",
          versionId: "dock:morning",
          imagePath: "/dock.png",
          referenceRole: "scene-viewpoint" as const,
          approved: true,
        }],
        continuityState: {
          groupId: "dock",
          previousStoryboardId: index > 1 ? `continuity-${index - 1}` : undefined,
          sceneVersionId: "dock:morning",
          sceneViewpointId: "dock:front",
          lighting: "冷青晨雾",
          palette: "墨青灰蓝",
          actionIn: index > 1 ? "承接前镜" : "建立场景",
          actionOut: "向右",
          characters: [],
          sourceSemanticsFingerprint: "",
          inputFingerprint: "",
        },
      };
      storyboard.continuityState!.sourceSemanticsFingerprint = storyboardShotSemanticsFingerprint(storyboard.shotSemantics);
      storyboard.continuityState!.inputFingerprint = visualContinuityFingerprint(storyboard);
      storyboard.visualReview = approvedVisualReview({
        reviewedAt: 1,
        evidencePaths: [`/reviews/continuity-${index}.png`],
        sceneChecks: [{ sceneVersionId: "dock:morning", passed: true }],
        transitionChecks: index > 1 ? [{ previousStoryboardId: `continuity-${index - 1}`, passed: true }] : [],
        inputFingerprint: visualReviewInputFingerprint(storyboard),
      });
      store.addStoryboard(storyboard);
    }

    useStudioStore.getState().updateStoryboard("continuity-1", { prompt: "码头镜头一已调整" });
    const storyboards = useStudioStore.getState().storyboards;
    expect(storyboards[0]?.continuityState?.sceneVersionId).toBe("dock:morning");
    expect(storyboards[1]).toMatchObject({ stale: true, visualReview: { status: "pending" } });
    expect(storyboards[2]?.stale).toBe(true);
  });

  it("requires the dedicated human review action and invalidates approval after output changes", () => {
    useStudioStore.getState().replaceContinuityAssetVersions([{
      assetId: "scene:dock",
      versionId: "dock:morning",
      assetKind: "scene",
      label: "码头晨雾主轴",
      referenceImagePaths: ["/dock.png"],
      reviewEvidencePaths: ["/reviews/dock_thumb.png"],
      reviewEvidenceSha256: ["a".repeat(64)],
      reviewEvidenceVerifiedAt: 1,
      sceneViewpointId: "dock:front",
      spatialLayout: "河岸、栈桥与仓棚位置固定",
      lightingDesign: "冷青晨雾",
      colorPalette: "墨青灰蓝",
      structurallyComplete: true,
      contentFingerprint: "",
      approved: false,
      source: "project-scene-bible",
    }]);
    useStudioStore.getState().reviewContinuityAssetVersionHuman(
      "scene:dock",
      "dock:morning",
      { status: "approved", evidencePaths: ["/reviews/dock_thumb.png"], reviewedAt: 5 },
    );
    const sceneVersion = useStudioStore.getState().continuityAssetVersions[0]!;
    const id = useStudioStore.getState().addStoryboard({
      id: "review-1",
      episodeId: "chapter-001",
      index: 1,
      prompt: "审核镜头",
      mediaRef: { kind: "image", path: "/frames/review-1.png" },
      shotSemantics: {
        sceneViewpointId: "dock:front",
        personFree: true,
        visibleCharacters: [],
        visibleProps: [],
        actionIn: "建立场景",
        actionOut: "向右",
      },
      orderedReferenceManifest: [{
        order: 1,
        assetId: "scene:dock",
        versionId: "dock:morning",
        imagePath: "/dock.png",
        assetKind: "scene",
        referenceRole: "scene-viewpoint",
        sceneViewpointId: "dock:front",
        contentFingerprint: sceneVersion.contentFingerprint,
        approvalFingerprint: sceneVersion.approvalFingerprint,
        approved: sceneVersion.approved,
      }],
      continuityState: {
        groupId: "dock",
        sceneVersionId: "dock:morning",
        sceneViewpointId: "dock:front",
        lighting: "冷青晨雾",
        palette: "墨青灰蓝",
        actionIn: "建立场景",
        actionOut: "向右",
        characters: [],
        sourceSemanticsFingerprint: "",
        inputFingerprint: "",
      },
    });
    const initial = useStudioStore.getState().storyboards.find((item) => item.id === id)!;
    expect(initial.shotSemantics).toMatchObject({ personFree: true, visibleCharacters: [] });
    const sourceSemanticsFingerprint = storyboardShotSemanticsFingerprint(initial.shotSemantics);
    const continuityState = {
      ...initial.continuityState!,
      sourceSemanticsFingerprint,
    };
    const inputFingerprint = visualContinuityFingerprint({
      ...initial,
      continuityState,
    });
    useStudioStore.setState((state) => ({
      storyboards: state.storyboards.map((item) => item.id === id ? {
        ...item,
        continuityState: {
          ...continuityState,
          inputFingerprint,
        },
      } : item),
    }));
    const reviewable = useStudioStore.getState().storyboards.find((item) => item.id === id)!;
    useStudioStore.getState().updateStoryboard(id, {
      visualReview: approvedVisualReview({
        evidencePaths: ["/reviews/fake.png"],
        sceneChecks: [{ sceneVersionId: "dock:morning", passed: true }],
        inputFingerprint: visualReviewInputFingerprint(reviewable),
      }),
    });
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)?.visualReview).toBeUndefined();

    useStudioStore.getState().updateStoryboard(id, { mediaRef: undefined });
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)?.mediaRef).toBeUndefined();
    useStudioStore.getState().reviewStoryboardHuman(id, {
      status: "approved",
      reasons: [],
      characterChecks: [],
      sceneChecks: [{ sceneVersionId: "dock:morning", passed: true }],
      propChecks: [],
      transitionChecks: [],
      textWatermarkCheck: { passed: true },
      evidencePaths: ["/reviews/review-1.png"],
      reviewedAt: 10,
    });
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)?.visualReview).toMatchObject({
      status: "approved",
      reviewer: "human",
      reviewedAt: 10,
      evidencePaths: ["/reviews/review-1.png"],
    });

    useStudioStore.getState().reviewContinuityAssetVersionHuman("scene:dock", "dock:morning", {
      status: "rejected",
      reason: "场景布局与当前 Bible 不一致",
      evidencePaths: [],
      reviewedAt: 11,
    });
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)).toMatchObject({
      stale: true,
      visualReview: { status: "pending" },
      orderedReferenceManifest: [expect.objectContaining({ approved: false })],
    });

    useStudioStore.getState().bindStoryboardMedia(id, { kind: "image", path: "/frames/review-1-v2.png" });
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)?.visualReview).toMatchObject({
      status: "pending",
    });
  });
  it("persists agent run lifecycle evidence and creates retry runs", () => {
    const store = useStudioStore.getState();

    const runId = store.startAgentRun({
      key: "directorPlan",
      phase: "scriptPlan",
      inputSummary: "director plan input",
      inputFingerprint: "fingerprint-1",
      checkpointRef: "op-1",
    });
    store.failAgentRun(runId, "model timeout", "checkpoint-1");
    const retryId = store.retryAgentRun(runId);
    expect(retryId).toBeTruthy();
    store.finishAgentRun(retryId!, {
      outputRef: "work-director",
      outputRefs: ["work-director", "plan-1"],
      checkpointRef: "checkpoint-2",
    });

    const runs = useStudioStore.getState().agentRuns;
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({
      id: runId,
      key: "directorPlan",
      status: "failed",
      errorReason: "model timeout",
      checkpointRef: "checkpoint-1",
    });
    expect(runs[1]).toMatchObject({
      id: retryId,
      retryOf: runId,
      retryCount: 1,
      status: "success",
      outputRef: "work-director",
      outputRefs: ["work-director", "plan-1"],
    });
  });

  it("rebuilds scoped project memory from chapter events and purges it by project", async () => {
    const originalPid = useProjectStore.getState().activeProjectId;
    try {
      await hydrateEmptyStudioProject("project-a");
      const store = useStudioStore.getState();
      store.replaceNovelText("第1章 雨夜入镇\n独孤剑尘救下晏燎。\n\n第2章 塾馆燃气\n晏燎掌心发热。");
      store.updateNovelChapter("chapter-001", {
        eventAnalysis: {
          chapterLabel: "第1章 雨夜入镇",
          characters: ["独孤剑尘", "晏燎"],
          coreEvent: "独孤剑尘入镇并救下晏燎",
          mainlineRelation: "强（传承启动）",
          informationDensity: "高",
          estimatedDurationSec: 50,
          emotionTags: ["冲突", "悬疑"],
          rawLine: "",
        },
      });
      store.updateNovelChapter("chapter-002", {
        eventAnalysis: {
          chapterLabel: "第2章 塾馆燃气",
          characters: ["晏燎"],
          coreEvent: "晏燎掌心发热并牵出残卷线索",
          mainlineRelation: "强（线索推进）",
          informationDensity: "高",
          estimatedDurationSec: 45,
          emotionTags: ["转折"],
          rawLine: "",
        },
      });

      useStudioStore.getState().rebuildProjectMemoryFromChapters("project-a");
      const context = useStudioStore.getState().retrieveProjectMemory({
        projectId: "project-a",
        episodeId: "chapter-002",
        chapterIndex: 2,
        entities: ["独孤剑尘"],
        purpose: "production",
      });

      expect(context.records.map((record) => record.episodeId)).toEqual(["chapter-002", "chapter-001"]);
      expect(context.markdown).toContain("项目记忆（制作阶段范围检索）");

      useStudioStore.getState().purgeProjectMemory("project-a");
      expect(useStudioStore.getState().eventGraph).toHaveLength(0);
      expect(useStudioStore.getState().projectMemoryRecords).toHaveLength(0);
    } finally {
      try {
        useStudioStore.getState().resetStudioWorkflow();
        await settleStudioSaves();
      } finally {
        useProjectStore.setState({ activeProjectId: originalPid });
      }
    }
  });

  it("keeps chapter ids when creating storyboards from imported chapters", async () => {
    const originalPid = useProjectStore.getState().activeProjectId;
    try {
      await hydrateEmptyStudioProject("project-a");
      const store = useStudioStore.getState();

      store.replaceNovelText("第1章 断剑夜访\n独孤剑尘入镇。\n\n第2章 塾馆燃气\n晏燎掌心发热。");

      // 窗口化 v1：导入锚定首章为激活章，非激活章瘦身为轻索引（无正文）
      const windowed = useStudioStore.getState();
      expect(windowed.activeChapterId).toBe("chapter-001");
      expect(windowed.novelChapters[1]).not.toHaveProperty("sourceText");

      useStudioStore.getState().createStoryboardsFromChapters();
      let state = useStudioStore.getState();
      expect(state.storyboards.map((item) => item.episodeId)).toEqual(["chapter-001"]);
      expect(state.productionTracks.map((item) => item.episodeId)).toEqual(["chapter-001"]);

      // 切章后（单测走索引回退）为另一章生成
      useStudioStore.setState({ activeChapterId: "chapter-002" });
      useStudioStore.getState().createStoryboardsFromChapters();
      state = useStudioStore.getState();
      expect(state.storyboards.map((item) => item.episodeId)).toEqual(["chapter-002"]);
    } finally {
      try {
        useStudioStore.getState().resetStudioWorkflow();
        await settleStudioSaves();
      } finally {
        useProjectStore.setState({ activeProjectId: originalPid });
      }
    }
  });

  it("persists image workflows and applies generated node output to storyboard media", () => {
    const store = useStudioStore.getState();
    const storyboardId = store.addStoryboard({ id: "shot-1", prompt: "雨夜街巷" });
    let graph = createImageWorkflowGraph({
      id: "flow-1",
      name: "shot image flow",
      target: { kind: "storyboard", id: storyboardId },
      createdAt: 3000,
    });
    graph = addGeneratedImageNode(graph, {
      id: "gen-1",
      prompt: "雨夜街巷，水墨风",
      position: { x: 120, y: 80 },
      createdAt: 3001,
    });
    graph = setGeneratedImageResult(graph, "gen-1", {
      imageUrl: "project-file://daojie/workflow-images/flow-1/shot-1.png",
      mediaId: "media-1",
      generatedAt: 3002,
    });

    useStudioStore.getState().upsertImageWorkflow(graph);
    useStudioStore.getState().applyImageWorkflowResultToStoryboard(storyboardId, "flow-1", "gen-1");

    const state = useStudioStore.getState();
    expect(state.imageWorkflows).toHaveLength(1);
    expect(state.storyboards.find((item) => item.id === storyboardId)).toMatchObject({
      mediaRef: {
        kind: "image",
        path: "project-file://daojie/workflow-images/flow-1/shot-1.png",
        imageWorkflowId: "flow-1",
        imageWorkflowNodeId: "gen-1",
      },
      imageWorkflowId: "flow-1",
      imageWorkflowNodeId: "gen-1",
      state: "ready",
    });
    expect(state.mediaTasks).toEqual([
      expect.objectContaining({
        kind: "storyboardImage",
        status: "success",
        targetId: storyboardId,
        outputRef: "project-file://daojie/workflow-images/flow-1/shot-1.png",
        checkpointRef: "flow-1:gen-1",
      }),
    ]);
  });

  it("rejects an embedded image payload before mutating imageWorkflows", () => {
    let graph = createImageWorkflowGraph({
      id: "flow-embedded",
      name: "embedded",
      target: { kind: "free" },
      createdAt: 3000,
    });
    graph = addReferenceImageNode(graph, {
      id: "ref-data",
      title: "oversized reference",
      imageUrl: "data:image/png;base64,QUJD",
      position: { x: 0, y: 0 },
      createdAt: 3001,
    });

    expect(() => useStudioStore.getState().upsertImageWorkflow(graph))
      .toThrow("imageWorkflows[flow-embedded].nodes[ref-data].imageUrl 禁止持久化 data: URL");
    expect(useStudioStore.getState().imageWorkflows).toEqual([]);
  });

  it("rejects an embedded image payload from a partial workflow update", () => {
    const graph = createImageWorkflowGraph({
      id: "flow-update-embedded",
      name: "update embedded",
      target: { kind: "free" },
      createdAt: 3100,
    });
    useStudioStore.getState().upsertImageWorkflow(graph);

    const unsafeGraph = addReferenceImageNode(graph, {
      id: "ref-blob",
      title: "transient reference",
      imageUrl: "blob:https://example.test/transient",
      position: { x: 0, y: 0 },
      createdAt: 3101,
    });

    expect(() => useStudioStore.getState().updateImageWorkflow(graph.id, {
      nodes: unsafeGraph.nodes,
    })).toThrow(
      "imageWorkflows[flow-update-embedded].nodes[ref-blob].imageUrl 禁止持久化 blob: URL",
    );
    expect(useStudioStore.getState().imageWorkflows[0]?.nodes).toEqual([]);
  });

  it("records audio, video candidate, retry, and final export media task evidence", () => {
    const store = useStudioStore.getState();
    const storyboardId = store.addStoryboard({
      id: "shot-audio",
      episodeId: "chapter-001",
      prompt: "雨夜街巷",
      mediaRef: { kind: "image", path: "project-file://dao/shot.png" },
    });

    store.bindStoryboardMedia(storyboardId, {
      kind: "audio",
      path: "project-file://dao/audio/shot.wav",
    });
    store.rebuildTracks();
    const trackId = useStudioStore.getState().productionTracks[0]!.id;
    const failedVideoId = store.addVideoCandidate({
      id: "video-failed",
      trackId,
      provider: "ffmpeg-local",
      state: "failed",
      errorReason: "ffmpeg crashed",
    });
    const retryIds = store.retryFailedMediaTasks("ffmpegTrack");
    const videoId = store.addVideoCandidate({
      id: "video-ready",
      trackId,
      provider: "ffmpeg-local",
      state: "rendering",
    });
    store.updateVideoCandidate(videoId, {
      state: "ready",
      filePath: "project-file://dao/video/track.mp4",
    });
    store.saveAgentWorkData(
      "productionPlan",
      "本地成片输出: project-file://dao/exports/final.mp4",
      "chapter-001",
    );

    const tasks = useStudioStore.getState().mediaTasks;
    expect(tasks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "ttsAudio",
          status: "success",
          targetId: storyboardId,
          outputRef: "project-file://dao/audio/shot.wav",
        }),
        expect.objectContaining({
          kind: "ffmpegTrack",
          status: "failed",
          targetId: failedVideoId,
          errorReason: "ffmpeg crashed",
        }),
        expect.objectContaining({
          kind: "ffmpegTrack",
          status: "success",
          targetId: videoId,
          outputRef: "project-file://dao/video/track.mp4",
        }),
        expect.objectContaining({
          kind: "finalExport",
          status: "success",
          targetId: "chapter-001",
        }),
      ]),
    );
    expect(retryIds).toHaveLength(1);
    expect(tasks.find((task) => task.id === retryIds[0])).toMatchObject({
      kind: "ffmpegTrack",
      status: "running",
      retryOf: expect.any(String),
      retryCount: 1,
    });
  });

  it("applies generated image workflow output to a character derived asset", () => {
    const characterId = useCharacterLibraryStore.getState().addCharacter({
      name: "晏燎",
      description: "少年修士",
      visualTraits: "ink wash xianxia teen",
      views: [],
      variations: [
        {
          id: "var-battle",
          name: "战损",
          visualPrompt: "破衣血痕",
        },
      ],
    });
    let graph = createImageWorkflowGraph({
      id: "asset-flow-character",
      name: "角色衍生图",
      target: {
        kind: "asset",
        assetType: "character",
        parentId: characterId,
        id: "var-battle",
      },
      createdAt: 4000,
    });
    graph = addGeneratedImageNode(graph, {
      id: "gen-character",
      prompt: "战损状态",
      position: { x: 620, y: 120 },
      createdAt: 4001,
    });
    graph = setGeneratedImageResult(graph, "gen-character", {
      imageUrl: "project-file://daojie/workflow-images/asset-flow-character/var-battle.png",
      generatedAt: 4002,
    });

    useStudioStore.getState().upsertImageWorkflow(graph);
    useStudioStore.getState().applyImageWorkflowResultToAsset(graph.target, graph.id, "gen-character");

    expect(useCharacterLibraryStore.getState().getVariationById(characterId, "var-battle")).toMatchObject({
      referenceImage: "project-file://daojie/workflow-images/asset-flow-character/var-battle.png",
      imageWorkflowId: "asset-flow-character",
      imageWorkflowNodeId: "gen-character",
      generatedAt: 4002,
    });
  });

  it("applies generated image workflow output to scene and prop derived assets", () => {
    const sceneId = useSceneStore.getState().addScene({
      name: "义庄夜景",
      location: "义庄",
      time: "夜",
      atmosphere: "阴冷",
      visualPrompt: "义庄夜景",
    });
    const prop = usePropsLibraryStore.getState().addProp({
      name: "裂纹木牌",
      description: "道具衍生",
      imageUrl: "",
      folderId: null,
      isDerivative: true,
      parentId: "prop-parent",
    });
    let sceneGraph = createImageWorkflowGraph({
      id: "asset-flow-scene",
      name: "场景衍生图",
      target: {
        kind: "asset",
        assetType: "scene",
        id: sceneId,
      },
      createdAt: 5000,
    });
    sceneGraph = addGeneratedImageNode(sceneGraph, {
      id: "gen-scene",
      prompt: "义庄夜景",
      position: { x: 620, y: 120 },
      createdAt: 5001,
    });
    sceneGraph = setGeneratedImageResult(sceneGraph, "gen-scene", {
      imageUrl: "project-file://daojie/workflow-images/asset-flow-scene/night.png",
      generatedAt: 5002,
    });
    let propGraph = createImageWorkflowGraph({
      id: "asset-flow-prop",
      name: "道具衍生图",
      target: {
        kind: "asset",
        assetType: "prop",
        parentId: "prop-parent",
        id: prop.id,
      },
      createdAt: 6000,
    });
    propGraph = addGeneratedImageNode(propGraph, {
      id: "gen-prop",
      prompt: "裂纹木牌",
      position: { x: 620, y: 120 },
      createdAt: 6001,
    });
    propGraph = setGeneratedImageResult(propGraph, "gen-prop", {
      imageUrl: "project-file://daojie/workflow-images/asset-flow-prop/prop.png",
      generatedAt: 6002,
    });

    useStudioStore.getState().upsertImageWorkflow(sceneGraph);
    useStudioStore.getState().upsertImageWorkflow(propGraph);
    useStudioStore.getState().applyImageWorkflowResultToAsset(sceneGraph.target, sceneGraph.id, "gen-scene");
    useStudioStore.getState().applyImageWorkflowResultToAsset(propGraph.target, propGraph.id, "gen-prop");

    expect(useSceneStore.getState().getSceneById(sceneId)).toMatchObject({
      referenceImage: "project-file://daojie/workflow-images/asset-flow-scene/night.png",
      imageWorkflowId: "asset-flow-scene",
      imageWorkflowNodeId: "gen-scene",
    });
    expect(usePropsLibraryStore.getState().getPropById(prop.id)).toMatchObject({
      imageUrl: "project-file://daojie/workflow-images/asset-flow-prop/prop.png",
      imageWorkflowId: "asset-flow-prop",
      imageWorkflowNodeId: "gen-prop",
    });
  });

  it("writes R1 parent anchors for derived asset images and never anchors parent assets", () => {
    const characterId = useCharacterLibraryStore.getState().addCharacter({
      name: "晏燎",
      description: "少年修士",
      visualTraits: "ink wash xianxia teen",
      thumbnailUrl: "project-file://daojie/assets/parent-char.png",
      views: [],
      variations: [
        { id: "var-anchor", name: "战损", visualPrompt: "破衣血痕" },
      ],
    });
    useStudioStore.setState({
      continuityAssetVersions: [{
        assetId: characterId,
        versionId: `${characterId}:v1`,
        assetKind: "character" as const,
        label: "基础形象",
        referenceImagePaths: [],
        structurallyComplete: true,
        contentFingerprint: "char-approved-fp",
        approved: true,
        approval: { status: "approved", reviewer: "human", reviewedAt: 10, evidencePaths: [], contentFingerprint: "approval-fp" },
        source: "test",
      }],
    });
    const parentSceneId = useSceneStore.getState().addScene({
      name: "义庄",
      location: "义庄",
      time: "夜",
      atmosphere: "阴冷",
      referenceImage: "project-file://daojie/assets/parent-scene.png",
    });
    const variantSceneId = useSceneStore.getState().addScene({
      name: "义庄夜雨",
      location: "义庄",
      time: "夜",
      atmosphere: "雨",
      parentSceneId,
      viewpointName: "夜雨视角",
    });
    const parentProp = usePropsLibraryStore.getState().addProp({
      name: "木牌",
      description: "父道具",
      imageUrl: "project-file://daojie/assets/parent-prop.png",
      folderId: null,
    });
    const derivedProp = usePropsLibraryStore.getState().addProp({
      name: "裂纹木牌",
      description: "衍生道具",
      imageUrl: "",
      folderId: null,
      isDerivative: true,
      parentId: parentProp.id,
    });

    const graphs = [
      { graph: createImageWorkflowGraph({
        id: "asset-flow-character-anchor",
        name: "角色衍生图",
        target: { kind: "asset", assetType: "character", parentId: characterId, id: "var-anchor" },
        createdAt: 7000,
      }), nodeId: "gen-character-anchor" },
      { graph: createImageWorkflowGraph({
        id: "asset-flow-scene-anchor",
        name: "场景衍生图",
        target: { kind: "asset", assetType: "scene", id: variantSceneId },
        createdAt: 7100,
      }), nodeId: "gen-scene-anchor" },
      { graph: createImageWorkflowGraph({
        id: "asset-flow-prop-anchor",
        name: "道具衍生图",
        target: { kind: "asset", assetType: "prop", parentId: parentProp.id, id: derivedProp.id },
        createdAt: 7200,
      }), nodeId: "gen-prop-anchor" },
      // 父场景自身落图(无 parentSceneId):不应写锚
      { graph: createImageWorkflowGraph({
        id: "asset-flow-scene-parent",
        name: "父场景图",
        target: { kind: "asset", assetType: "scene", id: parentSceneId },
        createdAt: 7300,
      }), nodeId: "gen-scene-parent" },
    ].map(({ graph, nodeId }) => {
      let mutated = addGeneratedImageNode(graph, {
        id: nodeId,
        prompt: "anchor test",
        position: { x: 620, y: 120 },
        createdAt: graph.createdAt + 1,
      });
      mutated = setGeneratedImageResult(mutated, nodeId, {
        imageUrl: `project-file://daojie/workflow-images/${nodeId}/out.png`,
        generatedAt: graph.createdAt + 2,
      });
      useStudioStore.getState().upsertImageWorkflow(mutated);
      useStudioStore
        .getState()
        .applyImageWorkflowResultToAsset(mutated.target, mutated.id, nodeId);
      return mutated;
    });
    expect(graphs).toHaveLength(4);

    // 角色衍生:锚=父当前缩略图路径 + 最新批准连续性指纹
    expect(useCharacterLibraryStore.getState().getVariationById(characterId, "var-anchor")).toMatchObject({
      parentAnchor: {
        parentMediaPath: "project-file://daojie/assets/parent-char.png",
        parentContinuityFingerprint: "char-approved-fp",
      },
    });
    // 场景衍生:记录带 parentSceneId 才是衍生,锚=父场景当前参考图
    expect(useSceneStore.getState().getSceneById(variantSceneId)).toMatchObject({
      parentAnchor: { parentMediaPath: "project-file://daojie/assets/parent-scene.png" },
    });
    // 道具衍生:记录带 parentId 才是衍生,锚=父道具当前图
    expect(usePropsLibraryStore.getState().getPropById(derivedProp.id)).toMatchObject({
      parentAnchor: { parentMediaPath: "project-file://daojie/assets/parent-prop.png" },
    });
    // 父资产自身落图不写锚
    expect(useSceneStore.getState().getSceneById(parentSceneId)?.parentAnchor).toBeUndefined();
  });

  it("never persists data: URLs into parent anchors(08-27 路径裁定:只有项目相对地址可落锚)", () => {
    const parentSceneId = useSceneStore.getState().addScene({
      name: "荒祠",
      location: "荒祠",
      time: "夜",
      atmosphere: "残破",
      // 父场景只有 base64 底图,无任何项目相对文件图
      referenceImageBase64: "data:image/png;base64,XXXX",
    });
    const variantSceneId = useSceneStore.getState().addScene({
      name: "荒祠月洞视角",
      location: "荒祠",
      time: "夜",
      atmosphere: "残破",
      parentSceneId,
      viewpointName: "月洞视角",
    });
    useStudioStore.setState({
      continuityAssetVersions: [{
        assetId: parentSceneId,
        versionId: `${parentSceneId}:v1`,
        assetKind: "scene" as const,
        label: "主视图",
        // 版本无参考图:唯一可锚的是指纹,父媒体路径必须缺席(data: 不落锚)
        referenceImagePaths: [],
        structurallyComplete: true,
        contentFingerprint: "scene-b64-only-fp",
        approved: true,
        approval: { status: "approved", reviewer: "human", reviewedAt: 10, evidencePaths: [], contentFingerprint: "approval-fp" },
        source: "test",
      }],
    });
    let graph = createImageWorkflowGraph({
      id: "asset-flow-scene-b64-parent",
      name: "场景衍生图",
      target: { kind: "asset", assetType: "scene", id: variantSceneId },
    });
    graph = addGeneratedImageNode(graph, {
      id: "gen-scene-b64",
      prompt: "月洞视角",
      position: { x: 620, y: 120 },
      createdAt: graph.createdAt + 1,
    });
    graph = setGeneratedImageResult(graph, "gen-scene-b64", {
      imageUrl: "project-file://daojie/workflow-images/scene-b64-out.png",
      generatedAt: graph.createdAt + 2,
    });
    useStudioStore.getState().upsertImageWorkflow(graph);
    useStudioStore.getState().applyImageWorkflowResultToAsset(graph.target, graph.id, "gen-scene-b64");

    const variant = useSceneStore.getState().scenes.find((item) => item.id === variantSceneId);
    expect(variant?.parentAnchor).toBeDefined();
    expect(variant?.parentAnchor?.parentMediaPath).toBeUndefined();
    expect(variant?.parentAnchor?.parentContinuityFingerprint).toBe("scene-b64-only-fp");
  });

  it("writes parent anchors from the continuity-first candidate when an approved version has images (二期 R2)", () => {
    const characterId = useCharacterLibraryStore.getState().addCharacter({
      name: "晏燎",
      description: "少年修士",
      visualTraits: "ink wash xianxia teen",
      thumbnailUrl: "project-file://daojie/assets/legacy-thumb.png",
      views: [],
      variations: [
        { id: "var-continuity-anchor", name: "战损", visualPrompt: "破衣血痕" },
      ],
    });
    useStudioStore.setState({
      continuityAssetVersions: [{
        assetId: characterId,
        versionId: `${characterId}:v2`,
        assetKind: "character" as const,
        label: "基础形象",
        // 连续性最新批准版本带参考图:锚的父媒体路径取它的首图(候选首位)
        referenceImagePaths: ["project-file://daojie/continuity/front.png"],
        structurallyComplete: true,
        contentFingerprint: "char-continuity-fp",
        approved: true,
        approval: { status: "approved", reviewer: "human", reviewedAt: 20, evidencePaths: [], contentFingerprint: "approval-fp" },
        source: "test",
      }],
    });

    let graph = createImageWorkflowGraph({
      id: "asset-flow-character-continuity-anchor",
      name: "角色衍生图",
      target: { kind: "asset", assetType: "character", parentId: characterId, id: "var-continuity-anchor" },
      createdAt: 7400,
    });
    graph = setGeneratedImageResult(
      addGeneratedImageNode(graph, {
        id: "gen-character-continuity",
        prompt: "continuity anchor test",
        position: { x: 620, y: 120 },
        createdAt: graph.createdAt + 1,
      }),
      "gen-character-continuity",
      {
        imageUrl: "project-file://daojie/workflow-images/continuity/out.png",
        generatedAt: graph.createdAt + 2,
      },
    );
    useStudioStore.getState().upsertImageWorkflow(graph);
    useStudioStore
      .getState()
      .applyImageWorkflowResultToAsset(graph.target, graph.id, "gen-character-continuity");

    expect(
      useCharacterLibraryStore.getState().getVariationById(characterId, "var-continuity-anchor"),
    ).toMatchObject({
      parentAnchor: {
        parentMediaPath: "project-file://daojie/continuity/front.png",
        parentContinuityFingerprint: "char-continuity-fp",
      },
    });
  });

  it("replaces stale storyboard rows for the same episode without losing existing media", () => {
    const store = useStudioStore.getState();

    store.addStoryboard({
      id: "sb-ep1-1",
      episodeId: "ep1",
      index: 1,
      trackKey: "old-1",
      prompt: "旧分镜一",
      mediaRef: { kind: "image", path: "project-file://frames/old-1.png" },
      audioRef: { kind: "audio", path: "project-file://audio/old-1.wav" },
      state: "ready",
    });
    store.addStoryboard({
      id: "sb-ep1-2",
      episodeId: "ep1",
      index: 2,
      trackKey: "old-2",
      prompt: "旧分镜二",
    });
    store.addStoryboard({
      id: "sb-ep2-1",
      episodeId: "ep2",
      index: 1,
      trackKey: "other-episode",
      prompt: "其他集分镜",
    });

    useStudioStore.getState().replaceStoryboardsForEpisode("ep1", [
      {
        id: "sb-ep1-1",
        episodeId: "ep1",
        index: 1,
        trackKey: "segment-001",
        trackId: "",
        duration: 8,
        prompt: "当前片段一",
        videoDesc: "当前片段一的画面",
        assetIds: ["role-1"],
        state: "idle",
      },
    ]);

    const state = useStudioStore.getState();
    expect(state.storyboards.map((item) => item.id)).toEqual([
      "sb-ep2-1",
      "sb-ep1-1",
    ]);
    expect(state.storyboards.find((item) => item.id === "sb-ep1-2")).toBeUndefined();
    expect(state.storyboards.find((item) => item.id === "sb-ep1-1")).toMatchObject({
      prompt: "当前片段一",
      trackKey: "segment-001",
      mediaRef: { kind: "image", path: "project-file://frames/old-1.png" },
      audioRef: { kind: "audio", path: "project-file://audio/old-1.wav" },
      stale: true,
      staleReason: "storyboard source changed",
    });
    expect(
      state.productionTracks.flatMap((track) => track.storyboardIds),
    ).not.toContain("sb-ep1-2");
  });

  // 1120 复核②:镜 id 确定性派生(sb-{episodeId}-{index})——分镜表重建造旧
  // assetBindings 继承到阵容已换的新镜(新表产物不含该键),发车校验旧行仍
  // 可解析有图即放行=「绑定已核」假象;与发现①叠加=有画面镜死路。
  it("分镜表重建阵容已换:旧 assetBindings 不被继承;阵容未变重存零扰动", () => {
    useStudioStore.getState().addStoryboard({
      id: "sb-ep1-1",
      episodeId: "ep1",
      index: 1,
      trackKey: "old-1",
      prompt: "旧分镜一",
      mediaRef: { kind: "image", path: "project-file://frames/old-1.png" },
      associateAssetsNames: ["断臂散修"],
      state: "ready",
    } as never);
    // addStoryboard 字段白名单不含 assetBindings(1120 件一写点=bindShotWithMatch
    // /updateStoryboard),绑定契约经 updateStoryboard 落档
    useStudioStore.getState().updateStoryboard("sb-ep1-1", {
      assetBindings: [{ assetId: "char-1", name: "断臂散修", kind: "character", slot: 1 }],
    });
    // 重生成条目:同 id 同 index、阵容换人(新表产物不含 assetBindings 键)
    useStudioStore.getState().replaceStoryboardsForEpisode("ep1", [
      {
        id: "sb-ep1-1",
        episodeId: "ep1",
        index: 1,
        trackKey: "segment-001",
        trackId: "",
        duration: 8,
        prompt: "当前片段一",
        videoDesc: "当前片段一的画面",
        assetIds: ["role-2"],
        associateAssetsNames: ["监工赵四"],
        state: "idle",
      } as never,
    ]);
    expect(useStudioStore.getState().storyboards[0]?.assetBindings).toBeUndefined();

    // 对照:阵容未变的重新保存(文本重写)零扰动——绑定契约原样保留
    useStudioStore.getState().updateStoryboard("sb-ep1-1", {
      associateAssetsNames: ["监工赵四"],
      assetBindings: [{ assetId: "char-foreman", name: "监工赵四", kind: "character", slot: 1 }],
    });
    useStudioStore.getState().replaceStoryboardsForEpisode("ep1", [
      {
        id: "sb-ep1-1",
        episodeId: "ep1",
        index: 1,
        trackKey: "segment-001",
        trackId: "",
        duration: 8,
        prompt: "再次重存的同阵容条目",
        videoDesc: "当前片段一的画面",
        assetIds: ["role-2"],
        associateAssetsNames: ["监工赵四"],
        state: "idle",
      } as never,
    ]);
    expect(useStudioStore.getState().storyboards[0]?.assetBindings).toEqual([
      { assetId: "char-foreman", name: "监工赵四", kind: "character", slot: 1 },
    ]);
  });

  // W1(1112 验尸 .trellis/tasks/11-12-storyboard-asset-refchain-repair):文本层
  // 重生成(toStoryboardItems 产出不含 continuityState/orderedReferenceManifest
  // 键)不得静默继承旧 continuity 层——继承=撕裂(旧锚定 vs 新文本)对指纹比对
  // 不可见。桩抄 store 分片真源结构(snap-20261111 storyboards-002:sb-chapter-001-009)。
  it("文本层重生成失效 continuity/manifest 继承并置脏;文本未变重存零扰动", async () => {
    vi.spyOn(Date, "now").mockReturnValue(3311);
    const continuityState = {
      groupId: "group-chapter-001",
      sceneVersionId: "scene_1780296482373_avuxou2:dock-main-axis:v1",
      sceneViewpointId: "dock-main-axis",
      palette: "墨青、灰蓝、湿石赭褐与克制旧木色",
      lighting: "清晨冷色漫射雾光",
      actionIn: "独孤剑尘立于门外低声应对",
      actionOut: "接笔进屋",
      characters: [],
      inputFingerprint: "fp-continuity",
    } as NonNullable<StoryboardItem["continuityState"]>;
    const orderedReferenceManifest = [{
      order: 1,
      assetId: "scene_1780296482373_avuxou2",
      assetName: "金水河码头",
      assetKind: "scene",
      imagePath: "project-file://49dce4c1/continuity-bibles/chapter-001/reference-1.png",
      versionId: "scene_1780296482373_avuxou2:dock-main-axis:v1",
      referenceRole: "scene-viewpoint",
    }] as NonNullable<StoryboardItem["orderedReferenceManifest"]>;
    useStudioStore.getState().addStoryboard({
      id: "sb-chapter-001-009",
      episodeId: "chapter-001",
      index: 9,
      trackKey: "001-9",
      duration: 4,
      prompt: "夜。金水塾馆三间青瓦房围一方小院。",
      videoDesc: "管事踱步扫视来客、发问、塞白土笔指屋。",
      assetIds: ["独孤剑尘", "管事"],
      lines: "管事：识字么？认得几个，行。",
      continuityState,
      orderedReferenceManifest,
      mediaRef: { kind: "image", path: "project-file://49dce4c1/workflow-images/chapter-001/storyboard-1027/sb-chapter-001-009.png" },
      state: "ready",
      outputVersion: 6,
    });

    // 文本层重生成条目:prompt 重写,不含 continuityState/orderedReferenceManifest 键。
    useStudioStore.getState().replaceStoryboardsForEpisode("chapter-001", [{
      id: "sb-chapter-001-009",
      episodeId: "chapter-001",
      index: 9,
      trackKey: "001-9",
      trackId: "",
      duration: 4,
      prompt: "重生成:清晨雾光下的金水河码头远景。",
      videoDesc: "管事踱步扫视来客、发问、塞白土笔指屋。",
      assetIds: ["独孤剑尘", "管事"],
      lines: "管事：识字么？认得几个，行。",
      state: "idle",
    }]);

    const regenerated = useStudioStore.getState().storyboards.find((item) => item.id === "sb-chapter-001-009");
    expect(regenerated).toMatchObject({
      prompt: "重生成:清晨雾光下的金水河码头远景。",
      stale: true,
      staleReason: "storyboard source changed",
      staleSince: 3311,
      // 旧 continuity 层失效(等生图回写 landStoryboardContinuity 重建),不再随新文本假新鲜。
      continuityState: undefined,
      orderedReferenceManifest: undefined,
      // 产出保留:批量重跑按 mediaRef 幂等,不丢既有图。
      mediaRef: { kind: "image", path: "project-file://49dce4c1/workflow-images/chapter-001/storyboard-1027/sb-chapter-001-009.png" },
      outputVersion: 6,
    });
    expect(regenerated?.sourceFingerprint).toBe(storyboardSourceFingerprint(regenerated!));

    // 文本未变的重新保存(独立镜,已落 continuity+产出+指纹一致):continuity
    // 原样保留,不置脏(零扰动)。
    useStudioStore.getState().addStoryboard({
      id: "sb-chapter-001-010",
      episodeId: "chapter-001",
      index: 10,
      trackKey: "001-10",
      duration: 4,
      prompt: "稳定镜头:金水河码头缆绳特写。",
      videoDesc: "缆绳绷紧,水珠滴落。",
      assetIds: ["独孤剑尘"],
      lines: "管事：船到了。",
      continuityState,
      orderedReferenceManifest,
      mediaRef: { kind: "image", path: "project-file://49dce4c1/workflow-images/sb-chapter-001-010.png" },
      state: "ready",
      outputVersion: 3,
    });

    useStudioStore.getState().replaceStoryboardsForEpisode("chapter-001", [{
      id: "sb-chapter-001-010",
      episodeId: "chapter-001",
      index: 10,
      trackKey: "001-10",
      trackId: "",
      duration: 4,
      prompt: "稳定镜头:金水河码头缆绳特写。",
      videoDesc: "缆绳绷紧,水珠滴落。",
      assetIds: ["独孤剑尘"],
      lines: "管事：船到了。",
      state: "idle",
    }]);

    const resaved = useStudioStore.getState().storyboards.find((item) => item.id === "sb-chapter-001-010");
    expect(resaved?.stale).not.toBe(true);
    expect(resaved).toMatchObject({
      continuityState,
      orderedReferenceManifest,
      outputVersion: 3,
    });
    // 自清理:本用例的写操作在未水合窗口触发守卫拒写→布防了水合后补写
    // (armPostHydrationResave 模块级 armed/订阅),不复位会污染后续水合补存
    // 用例的 setItem 计数——显式走一次 rehydrate 把遗留补写消费掉。
    await useStudioStore.persist.rehydrate();
  });

  it("resets an approved visual review when episode replacement writes fresh visual output", () => {
    const reviewed: StoryboardItem = {
      id: "sb-reviewed",
      episodeId: "ep-reviewed",
      index: 1,
      trackKey: "reviewed",
      trackId: "track-reviewed",
      duration: 4,
      prompt: "同一分镜",
      videoDesc: "同一分镜画面",
      assetIds: [],
      state: "ready",
      mediaRef: { kind: "image", path: "project-file://frames/review-v1.png" },
      imageWorkflowId: "flow-v1",
      imageWorkflowNodeId: "gen-v1",
      outputVersion: 3,
    };
    reviewed.visualReview = approvedVisualReview({
      reviewedAt: 10,
      evidencePaths: [reviewed.mediaRef!.path],
      inputFingerprint: visualReviewInputFingerprint(reviewed),
    });
    useStudioStore.getState().addStoryboard(reviewed);

    useStudioStore.getState().replaceStoryboardsForEpisode("ep-reviewed", [{
      ...reviewed,
      mediaRef: { kind: "image", path: "project-file://frames/review-v2.png" },
      imageWorkflowId: "flow-v2",
      imageWorkflowNodeId: "gen-v2",
    }]);

    expect(useStudioStore.getState().storyboards[0]).toMatchObject({
      stale: false,
      outputVersion: 4,
      visualReview: {
        status: "pending",
        reasons: ["分镜画面或连续性输入已变化，必须重新审核"],
      },
    });
  });

  it("keeps visual review unchanged for audio-only or identical episode replacement", () => {
    const reviewed: StoryboardItem = {
      id: "sb-audio-only",
      episodeId: "ep-audio-only",
      index: 1,
      trackKey: "audio-only",
      trackId: "track-audio-only",
      duration: 4,
      prompt: "同一分镜",
      videoDesc: "同一分镜画面",
      assetIds: [],
      state: "ready",
      mediaRef: { kind: "image", path: "project-file://frames/review.png" },
      audioRef: { kind: "audio", path: "project-file://audio/v1.wav" },
      outputVersion: 2,
    };
    reviewed.visualReview = approvedVisualReview({
      reviewedAt: 10,
      evidencePaths: [reviewed.mediaRef!.path],
      inputFingerprint: visualReviewInputFingerprint(reviewed),
    });
    useStudioStore.getState().addStoryboard(reviewed);

    useStudioStore.getState().replaceStoryboardsForEpisode("ep-audio-only", [{
      ...reviewed,
      audioRef: { kind: "audio", path: "project-file://audio/v2.wav" },
    }]);

    expect(useStudioStore.getState().storyboards[0]).toMatchObject({
      stale: false,
      outputVersion: 3,
      visualReview: { status: "approved" },
    });
  });

  it("retains review metadata when a storyboard replacement changes ids but keeps the episode index", () => {
    const reviewed: StoryboardItem = {
      id: "sb-reviewed-old-id",
      episodeId: "ep-id-drift",
      index: 1,
      trackKey: "dock-1",
      trackId: "track-dock",
      duration: 4,
      prompt: "旧画面",
      videoDesc: "旧画面",
      assetIds: [],
      state: "ready",
      mediaRef: { kind: "image", path: "project-file://frames/review.png" },
      outputVersion: 2,
    };
    reviewed.visualReview = approvedVisualReview({
      reviewedAt: 10,
      evidencePaths: [reviewed.mediaRef!.path],
      inputFingerprint: visualReviewInputFingerprint(reviewed),
    });
    useStudioStore.getState().addStoryboard(reviewed);

    useStudioStore.getState().replaceStoryboardsForEpisode("ep-id-drift", [{
      id: "sb-reviewed-new-id",
      episodeId: "ep-id-drift",
      index: 1,
      trackKey: "dock-1",
      trackId: "track-dock",
      duration: 4,
      prompt: "新画面",
      videoDesc: "新画面",
      assetIds: [],
      state: "ready",
    }]);

    expect(useStudioStore.getState().storyboards[0]).toMatchObject({
      id: "sb-reviewed-new-id",
      stale: true,
      visualReview: {
        status: "pending",
        reasons: ["分镜画面或连续性输入已变化，必须重新审核"],
      },
    });
  });

  it("marks tracks and video candidates stale when storyboard source changes", () => {
    const store = useStudioStore.getState();
    const storyboardId = store.addStoryboard({
      id: "shot-stale",
      episodeId: "ep1",
      trackKey: "track-a",
      prompt: "旧分镜",
      videoDesc: "旧画面",
      mediaRef: { kind: "image", path: "project-file://frames/old.png" },
      state: "ready",
    });
    const trackId = useStudioStore.getState().productionTracks[0]!.id;
    const candidateId = store.addVideoCandidate({
      id: "candidate-stale",
      trackId,
      provider: "ffmpeg-local",
      filePath: "project-file://video/old.mp4",
      state: "ready",
    });
    store.selectVideoCandidate(trackId, candidateId);

    useStudioStore.getState().updateStoryboard(storyboardId, {
      prompt: "新分镜",
      videoDesc: "新画面",
    });

    const state = useStudioStore.getState();
    expect(state.storyboards[0]).toMatchObject({
      stale: true,
      staleReason: "storyboard source changed",
    });
    expect(state.productionTracks[0]).toMatchObject({
      stale: true,
      staleReason: "storyboard source changed",
    });
    expect(state.videoCandidates[0]).toMatchObject({
      stale: true,
      staleReason: "track source changed",
    });
  });
});

describe("scene segment registration (Remotion chapter-scene)", () => {
  const baseRecord = {
    id: "scene-segment-1",
    chapterId: "chapter-001",
    sceneNo: 1,
    sceneName: "河雾矿奴",
    storyboardIds: ["sb-1", "sb-2"],
    frameRange: [0, 120] as [number, number],
    outputRelativePath: "exports/chapter-001/scenes/Sc01_test.mp4",
    outputAbsolutePath: "/workspace/exports/chapter-001/scenes/Sc01_test.mp4",
    jobId: "chapter-scene:aaaa",
    inputHash: "a".repeat(64),
    createdAt: 100,
  };

  it("registers scene segments and dedupes by jobId", () => {
    useStudioStore.getState().registerSceneSegment(baseRecord);
    useStudioStore.getState().registerSceneSegment({ ...baseRecord, sceneName: "更新名" });
    const state = useStudioStore.getState();
    expect(state.sceneSegments).toHaveLength(1);
    expect(state.sceneSegments[0]).toMatchObject({ sceneName: "更新名", sceneNo: 1 });
  });

  it("replaces same chapter+scene records when render identity changes", () => {
    useStudioStore.getState().registerSceneSegment(baseRecord);
    useStudioStore.getState().registerSceneSegment({
      ...baseRecord,
      id: "scene-segment-2",
      jobId: "chapter-scene:bbbb",
      inputHash: "b".repeat(64),
      createdAt: 200,
    });
    const state = useStudioStore.getState();
    expect(state.sceneSegments).toHaveLength(1);
    expect(state.sceneSegments[0]).toMatchObject({ inputHash: "b".repeat(64) });
  });

  it("removes scene segments by id", () => {
    useStudioStore.getState().registerSceneSegment(baseRecord);
    useStudioStore.getState().removeSceneSegment(baseRecord.id);
    expect(useStudioStore.getState().sceneSegments).toHaveLength(0);
  });
});

// G1(批1步骤1 RED,10-13-audit4-gen-chain):switchChapter 章工作区装载——
// T2 装载还原(主体) / T3 前章并入(design §1.3,RED 核心:上一集剧本原料保活) /
// T4 切章竞速(switchSeq 守卫,含前章装载段同守卫)
describe("switchChapter 章工作区装载(G1)", () => {
  const pid = "proj-g1";
  const ch1Full: NovelChapter = { id: "ch1", index: 1, title: "第1章 雨夜", sourceText: "前集正文", importedAt: 1 };
  const ch2Full: NovelChapter = { id: "ch2", index: 2, title: "第2章 塾馆", sourceText: "本章正文", importedAt: 2 };
  // 轻索引项(窗口化后非激活章形态:无 sourceText,切章时装载)
  const ch2Light: NovelChapter = { id: "ch2", index: 2, title: "第2章 塾馆", importedAt: 2 };
  const ch3Light: NovelChapter = { id: "ch3", index: 3, title: "第3章 荒祠", importedAt: 3 };
  const ch1Draft: AgentWorkData = {
    id: "w-ch1-draft",
    key: "scriptDraft",
    episodeId: "ch1",
    data: "# 第1章剧本",
    createdAt: 1,
    updatedAt: 1,
  };
  const ch2Draft: AgentWorkData = {
    id: "w-ch2-draft",
    key: "scriptDraft",
    episodeId: "ch2",
    data: "# 第2章剧本",
    createdAt: 2,
    updatedAt: 2,
  };
  // T5(10-14 livefire17 D4):实体提取集随窗——章归属域唯一漏网(合并集九域缺它,
  // studio-workflow-shards.ts:97-100 分片写侧已切章)。episodeId 空串=不过
  // SAFE_CHAPTER_KEY_RE=无章归属共享条目,切章保留。
  const ch1Ext: EntityExtractionResult = { id: "ext-ch1", episodeId: "ch1", characters: [], scenes: [], props: [] };
  const ch2Ext: EntityExtractionResult = { id: "ext-ch2", episodeId: "ch2", characters: [], scenes: [], props: [] };
  const sharedExt: EntityExtractionResult = { id: "ext-shared", episodeId: "", characters: [], scenes: [], props: [] };
  const chapterWorkspaces: Record<string, { novelChapter: unknown; domains: Record<string, unknown[]> }> = {
    [`${pid}/ch1`]: { novelChapter: ch1Full, domains: { agentWorkData: [ch1Draft], entityExtractions: [ch1Ext] } },
    [`${pid}/ch2`]: { novelChapter: ch2Full, domains: { agentWorkData: [ch2Draft], entityExtractions: [ch2Ext] } },
  };
  let originalPid: string | null = null;

  beforeEach(async () => {
    originalPid = useProjectStore.getState().activeProjectId;
    await hydrateEmptyStudioProject(pid);
    // 章锚 pid 固定,装载器按 (pid,id) 取夹具;无夹具的章(如 ch3)返回 null=回退索引条目(F6 语义)
    useProjectStore.setState({ activeProjectId: pid });
    loadStudioChapterWorkspaceMock.mockImplementation((p: string, chapterId: string) =>
      Promise.resolve(chapterWorkspaces[`${p}/${chapterId}`] ?? null),
    );
  });

  afterEach(() => {
    loadStudioChapterWorkspaceMock.mockReset();
    useProjectStore.setState({ activeProjectId: originalPid });
  });

  function presetTwoChapterWindow() {
    // 现实装载前态:ch1 为激活章(内存含其 scriptDraft),ch2 为轻索引
    useStudioStore.setState({
      novelChapters: [ch1Full, ch2Light],
      activeChapterId: "ch1",
      agentWorkData: [ch1Draft],
      entityExtractions: [ch1Ext, sharedExt],
    });
  }

  it("T2 装载还原:switchChapter(ch2) 后目标章 sourceText/agentWorkData 入窗,前章瘦身", async () => {
    presetTwoChapterWindow();

    await useStudioStore.getState().switchChapter("ch2");

    expect(loadStudioChapterWorkspaceMock).toHaveBeenCalledWith(pid, "ch2");
    const state = useStudioStore.getState();
    expect(state.activeChapterId).toBe("ch2");
    expect(state.novelChapters.find((chapter) => chapter.id === "ch2")?.sourceText).toBe("本章正文");
    expect(state.novelChapters.find((chapter) => chapter.id === "ch1")?.sourceText).toBeUndefined();
    expect(state.agentWorkData.some((item) => item.id === "w-ch2-draft")).toBe(true);
  });

  it("T3 前章并入:切到 ch2 后 agentWorkData 仍含 ch1 的 scriptDraft(上一集剧本原料)", async () => {
    presetTwoChapterWindow();

    await useStudioStore.getState().switchChapter("ch2");

    const state = useStudioStore.getState();
    expect(
      state.agentWorkData.some((item) => item.episodeId === "ch1" && item.key === "scriptDraft"),
    ).toBe(true);
  });

  it("T5 实体提取集随窗:切章后并入本章 entityExtractions,前章条目逐出,共享条目保留(10-14 livefire17 D4)", async () => {
    presetTwoChapterWindow();

    await useStudioStore.getState().switchChapter("ch2");

    const state = useStudioStore.getState();
    expect(state.entityExtractions.some((item) => item.id === "ext-ch2")).toBe(true);
    expect(state.entityExtractions.some((item) => item.id === "ext-ch1")).toBe(false);
    expect(state.entityExtractions.some((item) => item.id === "ext-shared")).toBe(true);
  });

  it("T4 竞速守卫:装载 await 期间二次切章,先发装载不回写(switchSeq)", async () => {
    // 先发装载(ch2)悬停在 await;竞速者(ch3,null 装载)先完成翻转。
    // defer 只挂首次 ch2 装载:竞速者的前章并入段(G1 §1.3,ch3 的前一章=ch2)也会调
    // 装载器,不能同样悬死
    let deferCh2Load = true;
    let releaseFirstLoad!: (value: { novelChapter: unknown; domains: Record<string, unknown[]> } | null) => void;
    loadStudioChapterWorkspaceMock.mockImplementation((p: string, chapterId: string) => {
      if (chapterId === "ch2" && deferCh2Load) {
        deferCh2Load = false;
        return new Promise((resolve) => {
          releaseFirstLoad = resolve;
        });
      }
      return Promise.resolve(chapterWorkspaces[`${p}/${chapterId}`] ?? null);
    });
    useStudioStore.setState({
      novelChapters: [ch1Full, ch2Light, ch3Light],
      activeChapterId: "ch1",
      agentWorkData: [ch1Draft],
    });

    const firstSwitch = useStudioStore.getState().switchChapter("ch2");
    await useStudioStore.getState().switchChapter("ch3");
    expect(useStudioStore.getState().activeChapterId).toBe("ch3");

    releaseFirstLoad(chapterWorkspaces[`${pid}/ch2`]!);
    await firstSwitch;

    const state = useStudioStore.getState();
    expect(state.activeChapterId).toBe("ch3");
    expect(state.novelChapters.find((chapter) => chapter.id === "ch2")?.sourceText).toBeUndefined();
  });

  // D1(10-15 livefire18 腿3①):装载成功但文丢预警——R2 fail-closed 只盖「装载抛错」,
  // 不盖「装载成功但正文空」(盘上分片丢文/瘦身形态):切章后激活章 sourceText 空,
  // 而装载前内存同章仍有正文 → G1 类静默丢文,ScriptTab 会把章误判「原创」照常组装。
  // 预警走 diagnosticsLog(warn),logEvent 全 try/catch 永不炸产线。
  it("D1 装载成功但文丢:盘上章正文空而内存同章非空 → chapterSwitch.sourceTextLost(warn)", async () => {
    const ch2WithText: NovelChapter = { id: "ch2", index: 2, title: "第2章 塾馆", sourceText: "内存正文", importedAt: 2 };
    const ch2OnDiskLost: NovelChapter = { id: "ch2", index: 2, title: "第2章 塾馆", sourceText: "   ", importedAt: 2 };
    const writes: Array<Record<string, unknown>> = [];
    const write = vi.fn(async (entry: Record<string, unknown>) => { writes.push(entry); });
    (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog = { write };
    loadStudioChapterWorkspaceMock.mockImplementation((_p: string, chapterId: string) =>
      chapterId === "ch2"
        ? Promise.resolve({ novelChapter: ch2OnDiskLost, domains: {} })
        : Promise.resolve(null),
    );
    useStudioStore.setState({
      novelChapters: [ch1Full, ch2WithText, ch3Light],
      activeChapterId: "ch1",
    });
    try {
      await useStudioStore.getState().switchChapter("ch2");

      expect(useStudioStore.getState().activeChapterId).toBe("ch2");
      expect(writes).toHaveLength(1);
      expect(writes[0]!.level).toBe("warn");
      expect(writes[0]!.operationId).toBe("chapterSwitch.sourceTextLost");
      expect((writes[0]!.context as Record<string, unknown>).chapterId).toBe("ch2");
    } finally {
      delete (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog;
    }
  });

  it("D1 对照:正文合法为空(内存与盘上都空)不预警——新建空章不误报", async () => {
    const ch2Blank: NovelChapter = { id: "ch2", index: 2, title: "第2章 空章", importedAt: 2 };
    const write = vi.fn(async () => undefined);
    (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog = { write };
    loadStudioChapterWorkspaceMock.mockImplementation((_p: string, chapterId: string) =>
      chapterId === "ch2"
        ? Promise.resolve({ novelChapter: ch2Blank, domains: {} })
        : Promise.resolve(null),
    );
    useStudioStore.setState({
      novelChapters: [ch1Full, ch2Blank, ch3Light],
      activeChapterId: "ch1",
    });
    try {
      await useStudioStore.getState().switchChapter("ch2");

      expect(useStudioStore.getState().activeChapterId).toBe("ch2");
      expect(write).not.toHaveBeenCalled();
    } finally {
      delete (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog;
    }
  });

  it("D1 负例:空白串不算正文(内存与盘上均 blank 串)不预警——trim 守卫钉死", async () => {
    // livefire18 深度 review 遗留②:上方对照例只盖 sourceText undefined,不盖
    // blank 串——若任一侧取值守卫被简化成 || "",空白串会被当正文顶替判定→
    // 假预警。本负例钉死:两侧空白串均不得短路/顶替另一侧,双侧 blank=合法空章。
    const ch2MemoryBlank: NovelChapter = { id: "ch2", index: 2, title: "第2章 空章", sourceText: "   ", importedAt: 2 };
    const ch2DiskBlank: NovelChapter = { id: "ch2", index: 2, title: "第2章 空章", sourceText: " \n\t ", importedAt: 2 };
    const write = vi.fn(async () => undefined);
    (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog = { write };
    loadStudioChapterWorkspaceMock.mockImplementation((_p: string, chapterId: string) =>
      chapterId === "ch2"
        ? Promise.resolve({ novelChapter: ch2DiskBlank, domains: {} })
        : Promise.resolve(null),
    );
    useStudioStore.setState({
      novelChapters: [ch1Full, ch2MemoryBlank, ch3Light],
      activeChapterId: "ch1",
    });
    try {
      await useStudioStore.getState().switchChapter("ch2");

      expect(useStudioStore.getState().activeChapterId).toBe("ch2");
      expect(write).not.toHaveBeenCalled();
    } finally {
      delete (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog;
    }
  });
});

// ── A批(10-14-audit4-residuals)R2/R3 ──────────────────────────────────────
// R2:装载失败不得静默回退无正文索引条目(会被误判「原创」照常组装)——fail-closed:
// toast 明示+保持在原章。
// R3:switchChapter 的 state 快照早于两次 await,装载完成后整体覆盖会把装载期写入
// (旧章字段更新/目标章中途保存)回滚——改为装载完成后基于最新 state 按字段合并。
describe("switchChapter 装载失败与装载期写入(A批 R2/R3)", () => {
  const pid = "proj-r23";
  const ch1Full: NovelChapter = { id: "ch1", index: 1, title: "第1章 雨夜", sourceText: "前集正文", importedAt: 1 };
  const ch2Light: NovelChapter = { id: "ch2", index: 2, title: "第2章 塾馆", importedAt: 2 };
  const ch2Full: NovelChapter = { id: "ch2", index: 2, title: "第2章 塾馆", sourceText: "本章正文", importedAt: 2 };
  const ch2Draft: AgentWorkData = {
    id: "w-ch2-draft",
    key: "scriptDraft",
    episodeId: "ch2",
    data: "# 第2章剧本",
    createdAt: 2,
    updatedAt: 2,
  };
  const chapterWorkspaces: Record<string, { novelChapter: unknown; domains: Record<string, unknown[]> }> = {
    [`${pid}/ch2`]: { novelChapter: ch2Full, domains: { agentWorkData: [ch2Draft] } },
  };
  let originalPid: string | null = null;

  beforeEach(async () => {
    originalPid = useProjectStore.getState().activeProjectId;
    await hydrateEmptyStudioProject(pid);
    loadStudioChapterWorkspaceMock.mockImplementation((p: string, chapterId: string) =>
      Promise.resolve(chapterWorkspaces[`${p}/${chapterId}`] ?? null),
    );
    toastErrorMock.mockClear();
  });

  afterEach(() => {
    loadStudioChapterWorkspaceMock.mockReset();
    useProjectStore.setState({ activeProjectId: originalPid });
  });

  function presetWindow() {
    // 现实装载前态:ch1 为激活章,ch2 为轻索引项(无正文)
    useStudioStore.setState({
      novelChapters: [ch1Full, ch2Light],
      activeChapterId: "ch1",
      agentWorkData: [],
    });
  }

  it("R2 装载失败:toast 明示+保持在原章,不把无正文索引条目扶正成激活章", async () => {
    presetWindow();
    loadStudioChapterWorkspaceMock.mockImplementation(() =>
      Promise.reject(new Error("分片库 I/O 失败")),
    );

    await useStudioStore.getState().switchChapter("ch2");

    // 失败必 toast(明示错误,不静默 warn 后照常)
    expect(toastErrorMock).toHaveBeenCalledWith(
      expect.stringContaining("章节工作区装载失败"),
    );
    // fail-closed:保持在原章(不得翻转激活章)
    expect(useStudioStore.getState().activeChapterId).toBe("ch1");
    // 不回退:ch2 仍是无正文轻索引条目,未被我扶正为激活工作区
    expect(
      useStudioStore.getState().novelChapters.find((chapter) => chapter.id === "ch2")?.sourceText,
    ).toBeUndefined();
  });

  it("R3 装载期写入章列表:旧章字段更新不被过期快照回滚", async () => {
    presetWindow();
    // defer 只挂首次(目标章)装载:前章并入段(G1 §1.3)也调装载器,不能同样悬死(T4 同款)
    let deferNextLoad = true;
    let releaseLoad!: (value: { novelChapter: unknown; domains: Record<string, unknown[]> } | null) => void;
    loadStudioChapterWorkspaceMock.mockImplementation((p: string, chapterId: string) => {
      if (deferNextLoad) {
        deferNextLoad = false;
        return new Promise((resolve) => {
          releaseLoad = resolve;
        });
      }
      return Promise.resolve(chapterWorkspaces[`${p}/${chapterId}`] ?? null);
    });

    const switching = useStudioStore.getState().switchChapter("ch2");
    // 装载悬停期写入:改旧章章名(novelChapters 域,非 sourceText)
    useStudioStore.getState().updateNovelChapter("ch1", { title: "第1章 雨夜·改" });
    releaseLoad(chapterWorkspaces[`${pid}/ch2`]!);
    await switching;

    const state = useStudioStore.getState();
    // 切章本身照常完成
    expect(state.activeChapterId).toBe("ch2");
    expect(state.novelChapters.find((chapter) => chapter.id === "ch2")?.sourceText).toBe("本章正文");
    // 装载期写入不丢:过期快照会把章名回滚成「第1章 雨夜」(RED 本体)
    expect(state.novelChapters.find((chapter) => chapter.id === "ch1")?.title).toBe("第1章 雨夜·改");
  });

  it("R3 装载期写入目标章域:中途保存的 agentWorkData 条目不丢", async () => {
    presetWindow();
    // defer 只挂首次(目标章)装载:前章并入段也调装载器,不能同样悬死(T4 同款)
    let deferNextLoad = true;
    let releaseLoad!: (value: { novelChapter: unknown; domains: Record<string, unknown[]> } | null) => void;
    loadStudioChapterWorkspaceMock.mockImplementation((p: string, chapterId: string) => {
      if (deferNextLoad) {
        deferNextLoad = false;
        return new Promise((resolve) => {
          releaseLoad = resolve;
        });
      }
      return Promise.resolve(chapterWorkspaces[`${p}/${chapterId}`] ?? null);
    });

    const switching = useStudioStore.getState().switchChapter("ch2");
    // 装载悬停期写入:对目标章 ch2 保存一条 scriptDraft(分片读像里没有的新条目)
    const midLoadId = useStudioStore
      .getState()
      .saveAgentWorkData("scriptDraft", "# ch2 中途稿", "ch2");
    releaseLoad(chapterWorkspaces[`${pid}/ch2`]!);
    await switching;

    const state = useStudioStore.getState();
    expect(state.activeChapterId).toBe("ch2");
    // 装载期写入不丢:整体覆盖(过期快照+分片读像)会把中途保存的条目挤掉(RED 本体)
    expect(state.agentWorkData.some((item) => item.id === midLoadId)).toBe(true);
    // 分片装载的既有条目照常入窗
    expect(state.agentWorkData.some((item) => item.id === "w-ch2-draft")).toBe(true);
  });

  // R5 往返保留测试(保绿锁,拷问⑧:行为 G3 8d280bdc 已落=缺覆盖非缺行为,直绿+突变验证):
  // 审核发起→slice 落库(reviewTarget 附着)→分片写→分片读,reviewTarget 必逐字保留——
  // isReviewFresh 版本比对真源若在往返中丢失,审核时效判定静默回落时间比较(F3 类漂移)。
  // 分片写/读用 setItem(:275 plan)与 loadStudioChapterWorkspace(:344 merge)同一对真身。
  it("R5 往返锁:reviewTarget 经 slice 落库→分片写(plan)→分片读(merge)保留", () => {
    useStudioStore.setState({
      novelChapters: [ch1Full],
      activeChapterId: "ch1",
      agentWorkData: [],
    });

    // ① 被审剧本条目先落库(真实 slice,createdAt/updatedAt 由 slice 盖章)
    const draftId = useStudioStore.getState().saveAgentWorkData("scriptDraft", "# 当前剧本", "ch1");
    const draftEntry = useStudioStore
      .getState()
      .agentWorkData.find((item) => item.id === draftId);
    expect(draftEntry).toBeTruthy();

    // ② 人工改审保存:reviewTarget 附着被审剧本条目指纹(ScriptTab R5 修复腿同形态)
    const reviewId = useStudioStore.getState().saveAgentWorkData(
      "scriptDraftReview",
      "# 人工改审意见",
      "ch1",
      {
        sourceId: "ch1",
        revision: 1,
        reviewTarget: { entryId: draftId, updatedAt: draftEntry!.updatedAt },
      },
    );

    // ③ 分片往返:zustand persist 信封(state+version,partialize 后形态)→ plan(写)→ merge(读)
    const snapshot = JSON.parse(JSON.stringify(useStudioStore.getState())) as Record<string, unknown>;
    const persistedJson = JSON.stringify({ state: snapshot, version: 11 });
    const plan = planStudioWorkflowShards(persistedJson);
    const merged = mergeStudioWorkflowShards(plan.files.map((file) => file.content));
    const roundTripped = (merged.state.agentWorkData as AgentWorkData[]).find(
      (item) => item.id === reviewId,
    );

    expect(roundTripped).toBeTruthy();
    expect(roundTripped?.reviewTarget).toEqual({ entryId: draftId, updatedAt: draftEntry!.updatedAt });
  });
});

// ── P3(10-15 livefire18)读侧去重(B 止泵源)─────────────────────────────────
// 机制:unattributed 条目(episodeId 空/悬空→chapterKeyOf=null)落根层 shared 桶,
// mergeWindow shared 分支保留内存侧副本且不做 id 去重 → 每次切章该 id ×2,保存忠实
// 落盘循环放大(活体:videoCandidates 7id×128/imageWorkflows 14id×128)。修法:shared
// 分支并入既有 loadedIds 去重——id 已在盘上装载集者以盘上为准,内存副本不再双份。
describe("switchChapter 重复行压实(P3 读侧去重)", () => {
  const pid = "proj-p3";
  const ch1: NovelChapter = { id: "c1", index: 1, title: "第一章", sourceText: "一", importedAt: 1 };
  const ch2: NovelChapter = { id: "c2", index: 2, title: "第二章", sourceText: "二", importedAt: 2 };
  const sharedRow: EntityExtractionResult = { id: "ext-shared", episodeId: "", characters: [], scenes: [], props: [] };
  const ch2Row: EntityExtractionResult = { id: "ext-c2", episodeId: "c2", characters: [], scenes: [], props: [] };
  const ch1Row: EntityExtractionResult = { id: "ext-c1", episodeId: "c1", characters: [], scenes: [], props: [] };

  beforeEach(async () => {
    await hydrateEmptyStudioProject(pid);
    loadStudioChapterWorkspaceMock.mockImplementation((_p: string, chapterId: string) =>
      Promise.resolve(
        chapterId === "c1"
          ? { novelChapter: ch1, domains: { entityExtractions: [ch1Row, sharedRow] } }
          : chapterId === "c2"
            ? { novelChapter: ch2, domains: { entityExtractions: [ch2Row, sharedRow] } }
            : null,
      ),
    );
  });

  afterEach(() => {
    loadStudioChapterWorkspaceMock.mockReset();
    useProjectStore.setState({ activeProjectId: null });
  });

  it("切章后 shared 条目恰一行(盘上为准,不与内存副本双份)", async () => {
    useStudioStore.setState({
      novelChapters: [ch1, ch2],
      activeChapterId: "c1",
      entityExtractions: [ch1Row, sharedRow],
    });

    await useStudioStore.getState().switchChapter("c2");

    const sharedRows = useStudioStore.getState().entityExtractions.filter((item) => item.id === "ext-shared");
    expect(sharedRows).toHaveLength(1);
  });

  it("连续两次切章 unattributed 行数不增(泵源掐断)", async () => {
    useStudioStore.setState({
      novelChapters: [ch1, ch2],
      activeChapterId: "c1",
      entityExtractions: [ch1Row, sharedRow],
    });

    await useStudioStore.getState().switchChapter("c2");
    const afterFirst = useStudioStore.getState().entityExtractions.filter((item) => item.episodeId === "").length;
    await useStudioStore.getState().switchChapter("c1");
    const afterSecond = useStudioStore.getState().entityExtractions.filter((item) => item.episodeId === "").length;

    expect(afterFirst).toBe(1);
    expect(afterSecond).toBe(1);
  });

  it("水合窗口期被拒的保存在水合完成后自动补写一次(1104 T2 补存链 store 级)", async () => {
    // 真 I/O 挂门保留真实 read 来源；同一生产适配器的两次拒写通知布防，
    // JSON storage 仍记录纠正写+合并态补写两次提交（只有后者真正发布）。
    const originalOptions = useStudioStore.persist.getOptions();
    const persistedState = {
      novelChapters: [{ id: "ch-hyd", index: 1, title: "水合章", sourceText: "正文" }],
      storyboards: [],
      mediaTasks: [],
    };
    const version = useStudioStore.persist.getOptions().version as number;
    await prepareStudioProjectFixture(pid, persistedState, version);
    const adapter = studioStorageAdapter.current;
    if (!adapter) throw new Error("Production Studio adapter missing");
    let releaseRead!: () => void;
    const readGate = new Promise<void>((resolve) => { releaseRead = resolve; });
    let entered = false;
    const readItem = fileStorage.getItem;
    const getItem = vi.spyOn(fileStorage, "getItem").mockImplementation(async (name) => {
      if (name === `_p/${pid}/studio-workflow/manifest` && !entered) {
        entered = true;
        await readGate;
      }
      return readItem(name);
    });
    const setItem = vi.fn((name: string, value: Parameters<typeof trackedProductionStorage.setItem>[1]) => (
      trackedProductionStorage.setItem(name, value)
    ));
    const onFinishHydration = vi.spyOn(useStudioStore.persist, "onFinishHydration");
    let rehydrating: Promise<void> | undefined;
    try {
      useStudioStore.persist.setOptions({ storage: { ...trackedProductionStorage, setItem } });
      rehydrating = Promise.resolve(useStudioStore.persist.rehydrate());
      await vi.waitFor(() => expect(entered).toBe(true));
      expect(useStudioStore.persist.hasHydrated()).toBe(false);

      // 真实守卫拒写两次并通知；不自行制造 token，也不直接调用布防函数。
      const staleEnvelope = JSON.stringify({ state: useStudioStore.getState(), version });
      await adapter.setItem(STUDIO_WORKFLOW_STORAGE_KEY, staleEnvelope);
      await adapter.setItem(STUDIO_WORKFLOW_STORAGE_KEY, staleEnvelope);
      expect(onFinishHydration).toHaveBeenCalledTimes(1); // 两次通知只注册一个补存监听
      expect(setItem).not.toHaveBeenCalled(); // 窗口内不补写

      releaseRead();
      await rehydrating;
      await settleStudioSaves();
      expect(useStudioStore.persist.hasHydrated()).toBe(true);

      // ①锚定激活章的纠正提交被真守卫拒写；②置位后的合并态补写发布。
      // 两次通知去重由「恰 2 非 3」证明（重复补写会多出一次 JSON 提交）。
      expect(setItem).toHaveBeenCalledTimes(2);
      const [savedName, savedEnvelope] = setItem.mock.calls[
        setItem.mock.calls.length - 1
      ] as unknown as [
        string,
        { state: { novelChapters?: Array<{ id: string }>; activeChapterId?: string }; version: number },
      ];
      expect(savedEnvelope.version).toBe(version);
      expect(savedEnvelope.state.novelChapters?.some((c) => c.id === "ch-hyd")).toBe(true);
      expect(savedEnvelope.state.activeChapterId).toBe("ch-hyd"); // 合并态含纠正写
      expect(typeof savedName).toBe("string");
      const manifest = JSON.parse(window.localStorage.getItem(`_p/${pid}/studio-workflow/manifest`) ?? "null");
      expect(manifest).toMatchObject({ version, activeChapterId: "ch-hyd" });
      expect(manifest.chapterIndex.some((chapter: { id: string }) => chapter.id === "ch-hyd")).toBe(true);
    } finally {
      try {
        releaseRead();
        await rehydrating;
        await settleStudioSaves();
      } finally {
        getItem.mockRestore();
        onFinishHydration.mockRestore();
        useStudioStore.persist.setOptions({ storage: originalOptions.storage });
        await useStudioStore.persist.rehydrate();
      }
    }
  });
});

// ── 1127 正文真源读回(Task 5 Step 3/5/7)────────────────────────────────────
// ensureNovelChapterBody 改完整合并(design §1.1「读回」):正文文件(novel/chapters/<章>.md)
// 是唯一真源;轻条目 file-wins 全取文件、有正文只补事件、文件缺失 fail-open。
// 读桥经 window.projectFiles(readText) 真身接线,activeProjectId 由 useProjectStore 提供。
describe("ensureNovelChapterBody 正文真源读回(1127 Task 5)", () => {
  const pid = "proj-ensure";
  const chapter2Light: NovelChapter = {
    id: "chapter-002",
    index: 2,
    title: "第2章 旧标题",
    revision: 1,
    importedAt: 2,
  };
  const mirrorMarkdown = [
    "# 第2章：暮色灵猫结替身",
    "",
    "> 卷：第一卷",
    "> 源ID：chapter-002",
    "> 修订：2",
    "> 来源：2_暮色灵猫结替身.md",
    "",
    "文件正文。",
    "",
    "## 事件分析",
    "",
    "摘要：灵猫替身被识破。",
    "状态：",
    "涉及角色：王离",
  ].join("\n");
  let originalPid: string | null = null;

  beforeEach(async () => {
    originalPid = useProjectStore.getState().activeProjectId;
    await hydrateEmptyStudioProject(pid);
  });

  afterEach(() => {
    delete (window as unknown as { projectFiles?: unknown }).projectFiles;
    useProjectStore.setState({ activeProjectId: originalPid });
  });

  function stubMirror(readText: ReturnType<typeof vi.fn>) {
    (window as unknown as { projectFiles?: unknown }).projectFiles = { readText };
  }

  it("轻条目+文件:正文/修订号/标题/事件全取文件并已回填 state", async () => {
    const readText = vi.fn().mockResolvedValue({ success: true, text: mirrorMarkdown });
    stubMirror(readText);
    useStudioStore.setState({ novelChapters: [chapter2Light], activeChapterId: "chapter-002" });

    const ensured = await useStudioStore.getState().ensureNovelChapterBody("chapter-002");

    expect(ensured).toMatchObject({
      id: "chapter-002",
      title: "第2章：暮色灵猫结替身",
      volume: "第一卷",
      revision: 2,
      sourceName: "2_暮色灵猫结替身.md",
      sourceText: "文件正文。",
      eventSummary: "灵猫替身被识破。",
      eventState: "涉及角色：王离",
    });
    expect(useStudioStore.getState().novelChapters[0]).toMatchObject({
      sourceText: "文件正文。",
      revision: 2,
      eventSummary: "灵猫替身被识破。",
    });
    expect(readText).toHaveBeenCalledWith({
      projectId: pid,
      relativePath: "novel/chapters/chapter-002.md",
      raw: true,
    });
  });

  it("有正文有事件:不调用读桥,返回同一对象(快路径零读盘)", async () => {
    const full: NovelChapter = {
      id: "chapter-002",
      index: 2,
      title: "第2章",
      revision: 5,
      sourceText: "内存正文。",
      eventSummary: "已有摘要。",
      importedAt: 2,
    };
    const readText = vi.fn();
    stubMirror(readText);
    useStudioStore.setState({ novelChapters: [full], activeChapterId: "chapter-002" });

    const ensured = await useStudioStore.getState().ensureNovelChapterBody("chapter-002");

    expect(ensured).toBe(full);
    // 读桥可能被持久化层(清单读)共用,这里只断言「正文文件读回」路径未被触达
    expect(readText).not.toHaveBeenCalledWith(
      expect.objectContaining({ relativePath: "novel/chapters/chapter-002.md" }),
    );
  });

  it("有正文无事件+文件有事件:只补事件,正文/修订号保留库内(fill-missing-events)", async () => {
    const withBody: NovelChapter = {
      id: "chapter-002",
      index: 2,
      title: "第2章",
      revision: 3,
      sourceText: "库内正文。",
      importedAt: 2,
    };
    stubMirror(vi.fn().mockResolvedValue({ success: true, text: mirrorMarkdown }));
    useStudioStore.setState({ novelChapters: [withBody], activeChapterId: "chapter-002" });

    const ensured = await useStudioStore.getState().ensureNovelChapterBody("chapter-002");

    expect(ensured).toMatchObject({
      sourceText: "库内正文。",
      revision: 3,
      eventSummary: "灵猫替身被识破。",
      eventState: "涉及角色：王离",
    });
  });

  it("文件缺失+无正文:返回 null 且 state 不变", async () => {
    stubMirror(vi.fn().mockResolvedValue({ success: false }));
    useStudioStore.setState({ novelChapters: [chapter2Light], activeChapterId: "chapter-002" });
    const before = useStudioStore.getState().novelChapters[0];

    const ensured = await useStudioStore.getState().ensureNovelChapterBody("chapter-002");

    expect(ensured).toBeNull();
    expect(useStudioStore.getState().novelChapters[0]).toBe(before);
  });

  it("文件缺失+有正文:返回原条目", async () => {
    const withBody: NovelChapter = {
      id: "chapter-002",
      index: 2,
      title: "第2章",
      revision: 3,
      sourceText: "库内正文。",
      importedAt: 2,
    };
    stubMirror(vi.fn().mockResolvedValue(null));
    useStudioStore.setState({ novelChapters: [withBody], activeChapterId: "chapter-002" });

    const ensured = await useStudioStore.getState().ensureNovelChapterBody("chapter-002");

    expect(ensured).toBe(withBody);
  });
});

// 1127 启动对齐(Task 5 Step 5):reconcileActiveChapterText 对激活章做一次 file-wins 对齐;
// 有变化 set() 回填 + 诊断日志 chapterTextReconciled;已一致/文件缺失不动。
describe("reconcileActiveChapterText 启动对齐(1127 Task 5)", () => {
  const pid = "proj-reconcile";
  const mirrorMarkdown = [
    "# 第2章：暮色灵猫结替身",
    "",
    "> 卷：第一卷",
    "> 源ID：chapter-002",
    "> 修订：2",
    "> 来源：2_暮色灵猫结替身.md",
    "",
    "文件正文。",
    "",
    "## 事件分析",
    "",
    "摘要：灵猫替身被识破。",
    "状态：",
    "涉及角色：王离",
  ].join("\n");
  let originalPid: string | null = null;

  beforeEach(async () => {
    originalPid = useProjectStore.getState().activeProjectId;
    await hydrateEmptyStudioProject(pid);
  });

  afterEach(() => {
    delete (window as unknown as { projectFiles?: unknown }).projectFiles;
    delete (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog;
    useProjectStore.setState({ activeProjectId: originalPid });
  });

  function stubBridge(readText: ReturnType<typeof vi.fn>) {
    (window as unknown as { projectFiles?: unknown }).projectFiles = { readText };
  }

  it("激活章库旧(修订号 1)+文件修订号 2:state 正文变为文件正文,日志 chapterTextReconciled", async () => {
    const stale: NovelChapter = {
      id: "chapter-002",
      index: 2,
      title: "第2章 旧标题",
      revision: 1,
      sourceText: "库内旧正文。",
      importedAt: 2,
    };
    stubBridge(vi.fn().mockResolvedValue({ success: true, text: mirrorMarkdown }));
    const writes: Array<Record<string, unknown>> = [];
    const write = vi.fn(async (entry: Record<string, unknown>) => { writes.push(entry); });
    (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog = { write };
    useStudioStore.setState({ novelChapters: [stale], activeChapterId: "chapter-002" });

    const reconciled = await useStudioStore.getState().reconcileActiveChapterText();

    expect(reconciled).toMatchObject({
      id: "chapter-002",
      sourceText: "文件正文。",
      revision: 2,
      title: "第2章：暮色灵猫结替身",
    });
    expect(useStudioStore.getState().novelChapters[0]).toMatchObject({
      sourceText: "文件正文。",
      revision: 2,
    });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      level: "warn",
      category: "storage",
      operationId: "chapterTextReconciled",
    });
    expect((writes[0]!.context as Record<string, unknown>).chapterId).toBe("chapter-002");
    expect((writes[0]!.context as Record<string, unknown>).changedFields).toContain("sourceText");
  });

  it("已一致:订阅者未被触发(无变化不 set)", async () => {
    const aligned: NovelChapter = {
      id: "chapter-002",
      index: 2,
      title: "第2章：暮色灵猫结替身",
      volume: "第一卷",
      sourceId: "chapter-002",
      revision: 2,
      sourceName: "2_暮色灵猫结替身.md",
      sourceText: "文件正文。",
      eventSummary: "灵猫替身被识破。",
      eventState: "涉及角色：王离",
      importedAt: 2,
    };
    stubBridge(vi.fn().mockResolvedValue({ success: true, text: mirrorMarkdown }));
    useStudioStore.setState({ novelChapters: [aligned], activeChapterId: "chapter-002" });
    const listener = vi.fn();
    const unsubscribe = useStudioStore.subscribe(listener);

    try {
      await useStudioStore.getState().reconcileActiveChapterText();
      expect(listener).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  it("文件缺失:state 不变", async () => {
    const light: NovelChapter = { id: "chapter-002", index: 2, title: "第2章 旧标题", revision: 1, importedAt: 2 };
    stubBridge(vi.fn().mockResolvedValue({ success: false }));
    useStudioStore.setState({ novelChapters: [light], activeChapterId: "chapter-002" });
    const before = useStudioStore.getState().novelChapters[0];

    const reconciled = await useStudioStore.getState().reconcileActiveChapterText();

    expect(reconciled).toBeNull();
    expect(useStudioStore.getState().novelChapters[0]).toBe(before);
  });
});

// 1127 切章对齐(Task 5 Step 7):装载完成后对目标章做一次 file-wins 合并(design §1.1)。
// mock 手法沿用上方 G1 切章用例:装载器按 (pid,章id) 取夹具,正文文件经 window.projectFiles。
describe("switchChapter 正文文件对齐(1127 Task 5)", () => {
  const pid = "proj-align";
  const ch1Full: NovelChapter = { id: "ch1", index: 1, title: "第1章 雨夜", sourceText: "前章正文", importedAt: 1 };
  const ch2Light: NovelChapter = { id: "ch2", index: 2, title: "第2章 塾馆", importedAt: 2 };
  const mirrorMarkdown = [
    "# 第2章：暮色灵猫结替身",
    "",
    "> 卷：第一卷",
    "> 源ID：ch2",
    "> 修订：2",
    "> 来源：2_暮色灵猫结替身.md",
    "",
    "文件新正文。",
  ].join("\n");
  let originalPid: string | null = null;

  beforeEach(async () => {
    originalPid = useProjectStore.getState().activeProjectId;
    await hydrateEmptyStudioProject(pid);
    (window as unknown as { projectFiles?: unknown }).projectFiles = {
      readText: vi.fn().mockResolvedValue({ success: true, text: mirrorMarkdown }),
    };
  });

  afterEach(() => {
    loadStudioChapterWorkspaceMock.mockReset();
    delete (window as unknown as { projectFiles?: unknown }).projectFiles;
    useProjectStore.setState({ activeProjectId: originalPid });
  });

  it("装载条目库旧(修订号 1)、文件修订号 2:切章后该章正文=文件正文", async () => {
    const staleDisk: NovelChapter = {
      id: "ch2", index: 2, title: "第2章 塾馆", revision: 1, sourceText: "库内旧正文。", importedAt: 2,
    };
    loadStudioChapterWorkspaceMock.mockImplementation((_p: string, chapterId: string) =>
      chapterId === "ch2" ? Promise.resolve({ novelChapter: staleDisk, domains: {} }) : Promise.resolve(null));
    useStudioStore.setState({ novelChapters: [ch1Full, ch2Light], activeChapterId: "ch1" });

    await useStudioStore.getState().switchChapter("ch2");

    expect(useStudioStore.getState().activeChapterId).toBe("ch2");
    expect(useStudioStore.getState().novelChapters.find((chapter) => chapter.id === "ch2")).toMatchObject({
      sourceText: "文件新正文。",
      revision: 2,
    });
  });

  it("切章对齐取到文件正文时记 chapterTextReconciled 诊断日志(AC7/R5:切章与启动同规)", async () => {
    const staleDisk: NovelChapter = {
      id: "ch2", index: 2, title: "第2章 塾馆", revision: 1, sourceText: "库内旧正文。", importedAt: 2,
    };
    loadStudioChapterWorkspaceMock.mockImplementation((_p: string, chapterId: string) =>
      chapterId === "ch2" ? Promise.resolve({ novelChapter: staleDisk, domains: {} }) : Promise.resolve(null));
    const writes: Array<Record<string, unknown>> = [];
    (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog = {
      write: vi.fn(async (entry: Record<string, unknown>) => { writes.push(entry); }),
    };
    useStudioStore.setState({ novelChapters: [ch1Full, ch2Light], activeChapterId: "ch1" });

    await useStudioStore.getState().switchChapter("ch2");

    expect(useStudioStore.getState().novelChapters.find((chapter) => chapter.id === "ch2")).toMatchObject({
      sourceText: "文件新正文。",
      revision: 2,
    });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      level: "warn",
      category: "storage",
      operationId: "chapterTextReconciled",
    });
    expect((writes[0]!.context as Record<string, unknown>).chapterId).toBe("ch2");
    expect((writes[0]!.context as Record<string, unknown>).changedFields).toContain("sourceText");
    delete (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog;
  });

  it("切章保留库内(修订号更新)时不记 chapterTextReconciled(无变化不告警)", async () => {
    const newerDisk: NovelChapter = {
      id: "ch2", index: 2, title: "第2章 塾馆", revision: 3, sourceText: "库内新正文。", importedAt: 2,
    };
    loadStudioChapterWorkspaceMock.mockImplementation((_p: string, chapterId: string) =>
      chapterId === "ch2" ? Promise.resolve({ novelChapter: newerDisk, domains: {} }) : Promise.resolve(null));
    const writes: Array<Record<string, unknown>> = [];
    (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog = {
      write: vi.fn(async (entry: Record<string, unknown>) => { writes.push(entry); }),
    };
    useStudioStore.setState({ novelChapters: [ch1Full, ch2Light], activeChapterId: "ch1" });

    await useStudioStore.getState().switchChapter("ch2");

    expect(useStudioStore.getState().novelChapters.find((chapter) => chapter.id === "ch2")).toMatchObject({
      sourceText: "库内新正文。",
      revision: 3,
    });
    expect(writes.filter((entry) => entry.operationId === "chapterTextReconciled")).toHaveLength(0);
    delete (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog;
  });

  it("装载条目修订号 3、文件修订号 2:保留装载到的正文(App 刚保存、文件写回未落盘)", async () => {
    const newerDisk: NovelChapter = {
      id: "ch2", index: 2, title: "第2章 塾馆", revision: 3, sourceText: "库内新正文。", importedAt: 2,
    };
    loadStudioChapterWorkspaceMock.mockImplementation((_p: string, chapterId: string) =>
      chapterId === "ch2" ? Promise.resolve({ novelChapter: newerDisk, domains: {} }) : Promise.resolve(null));
    useStudioStore.setState({ novelChapters: [ch1Full, ch2Light], activeChapterId: "ch1" });

    await useStudioStore.getState().switchChapter("ch2");

    expect(useStudioStore.getState().novelChapters.find((chapter) => chapter.id === "ch2")).toMatchObject({
      sourceText: "库内新正文。",
      revision: 3,
    });
  });
});

// 1127 启动对齐·常态水合路径(复核 medium 修复):partialize 只剔 chapterSwitchLoading,
// activeChapterId 恒持久化——App 正常重启水合后 onRehydrateStorage 回调不得因
// activeChapterId 在场而早退,须在回调末尾对激活章做正文文件对齐并记
// chapterTextReconciled(design §1.1 入口 1;R5/AC7)。经真实持久化(localStorage)
// + persist.rehydrate() 走启动路径。
describe("switchChapter 启动对齐·常态水合(1127 复核修复)", () => {
  const pid = "proj-rehydrate";
  const mirrorMarkdown = [
    "# 第2章：暮色灵猫结替身",
    "",
    "> 卷：第一卷",
    "> 源ID：ch2",
    "> 修订：2",
    "> 来源：2_暮色灵猫结替身.md",
    "",
    "文件新正文。",
  ].join("\n");
  let originalPid: string | null = null;

  beforeEach(async () => {
    originalPid = useProjectStore.getState().activeProjectId;
    await hydrateEmptyStudioProject(pid);
    window.localStorage.clear();
  });

  afterEach(() => {
    delete (window as unknown as { projectFiles?: unknown }).projectFiles;
    delete (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog;
    window.localStorage.clear();
    useProjectStore.setState({ activeProjectId: originalPid });
  });

  it("常态水合(activeChapterId 随盘存在):rehydrate 即对激活章做正文文件对齐并记 chapterTextReconciled", async () => {
    const staleDisk: NovelChapter = {
      id: "ch2", index: 2, title: "第2章 塾馆", revision: 1, sourceText: "库内旧正文。", importedAt: 2,
    };
    // 先不装文件桥,让 persist 真实落盘(manifest+分片进 localStorage);
    // 装载器 mock(G1 describe 同款)按 (pid,章id) 返回空域,避免旁路装载
    loadStudioChapterWorkspaceMock.mockImplementation(() => Promise.resolve(null));
    useStudioStore.setState({ novelChapters: [staleDisk], activeChapterId: "ch2" });
    await vi.waitFor(
      () => {
        const keys: string[] = [];
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const key = window.localStorage.key(i);
          if (key) keys.push(key);
        }
        expect(keys.some((key) => key === `_p/${pid}/studio-workflow/manifest`)).toBe(true);
      },
      { timeout: 5_000 },
    );
    // 再装文件桥(readText=镜像正文 rev2)与日志捕获——模拟重启后「正文文件比盘存新」
    (window as unknown as { projectFiles?: unknown }).projectFiles = {
      readText: vi.fn().mockResolvedValue({ success: true, text: mirrorMarkdown }),
    };
    const writes: Array<Record<string, unknown>> = [];
    (window as unknown as { diagnosticsLog?: unknown }).diagnosticsLog = {
      write: vi.fn(async (entry: Record<string, unknown>) => { writes.push(entry); }),
    };

    // 模拟重启:重新水合(persisted 态含 activeChapterId;修复前回调在此早退)
    await useStudioStore.persist.rehydrate();
    // 对齐在回调里 fire-and-forget,轮询等它完成
    await vi.waitFor(
      () => {
        expect(useStudioStore.getState().novelChapters.find((chapter) => chapter.id === "ch2"))
          .toMatchObject({ sourceText: "文件新正文。", revision: 2 });
      },
      { timeout: 5_000 },
    );
    expect(writes.some((entry) => entry.operationId === "chapterTextReconciled")).toBe(true);
    const logged = writes.find((entry) => entry.operationId === "chapterTextReconciled") as Record<string, unknown>;
    expect((logged.context as Record<string, unknown>).chapterId).toBe("ch2");
    expect((logged.context as Record<string, unknown>).changedFields).toContain("sourceText");
  }, 20_000);
});

// 1125 人审硬门:imageReview 唯一写入口 + 直写剥离
describe("reviewStoryboardImage(图片级人审硬门)", () => {
  function addImageShot(): string {
    return useStudioStore.getState().addStoryboard({
      id: "img-review-1",
      episodeId: "chapter-001",
      index: 1,
      prompt: "待审镜头",
      mediaRef: { kind: "image", path: "project-file://p1/frames/img-review-1.png" },
    });
  }

  it("1202:视频镜按关键帧首图过审(此前报「没有待人审的分镜图」);无分镜图的视频镜仍拒", async () => {
    // 关键帧唯一写入口=setStoryboardKeyframes(addStoryboard 不收 keyframes);之后 mediaRef 换成在役视频(=出片后的形态)
    const withFrame = useStudioStore.getState().addStoryboard({
      id: "vid-review-1",
      episodeId: "chapter-001",
      index: 2,
      prompt: "已出视频的镜头",
    });
    useStudioStore.getState().setStoryboardKeyframes(withFrame, [
      { frameId: "vid-review-1-kf-1", inUs: 0, mediaRef: { kind: "image", path: "project-file://p1/frames/vid-review-1.png" } },
    ], "plan");
    useStudioStore.getState().updateStoryboard(withFrame, { mediaRef: { kind: "video", path: "project-file://p1/videos/vid-review-1.mp4" } });
    expect(useStudioStore.getState().storyboards.find((item) => item.id === withFrame)?.mediaRef?.kind).toBe("video");
    expect(useStudioStore.getState().storyboards.find((item) => item.id === withFrame)?.keyframes?.[0]?.mediaRef?.kind).toBe("image");
    await useStudioStore.getState().reviewStoryboardImage(withFrame, {
      status: "approved",
      singleAppearancePassed: true,
      reasons: [],
      imageBase64: "aGVsbG8=",
      evidencePath: "project-file://p1/frames/vid-review-1.png",
    });
    expect(useStudioStore.getState().storyboards.find((item) => item.id === withFrame)?.imageReview)
      .toMatchObject({ status: "approved", evidencePath: "project-file://p1/frames/vid-review-1.png" });
    const bare = useStudioStore.getState().addStoryboard({
      id: "vid-review-2",
      episodeId: "chapter-001",
      index: 3,
      prompt: "没有分镜图的视频镜头",
      mediaRef: { kind: "video", path: "project-file://p1/videos/vid-review-2.mp4" },
    });
    await expect(useStudioStore.getState().reviewStoryboardImage(bare, {
      status: "approved",
      singleAppearancePassed: true,
      reasons: [],
      imageBase64: "aGVsbG8=",
    })).rejects.toThrow("没有待人审的分镜图");
  });

  it("批准落库:哈希绑定审核字节,勾选必填", async () => {
    const id = addImageShot();
    const base64 = "aGVsbG8=";
    await useStudioStore.getState().reviewStoryboardImage(id, {
      status: "approved",
      singleAppearancePassed: true,
      reasons: [],
      imageBase64: base64,
      evidencePath: "project-file://p1/frames/img-review-1.png",
    });
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)?.imageReview)
      .toMatchObject({
        status: "approved",
        singleAppearancePassed: true,
        contentSha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
        evidencePath: "project-file://p1/frames/img-review-1.png",
      });
  });

  it("未勾「具名角色各只出现一次」禁止批准", async () => {
    const id = addImageShot();
    await expect(useStudioStore.getState().reviewStoryboardImage(id, {
      status: "approved",
      singleAppearancePassed: false,
      reasons: [],
      imageBase64: "aGVsbG8=",
    })).rejects.toThrow("具名角色各只出现一次");
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)?.imageReview).toBeUndefined();
  });

  it("驳回必填原因", async () => {
    const id = addImageShot();
    await expect(useStudioStore.getState().reviewStoryboardImage(id, {
      status: "rejected",
      singleAppearancePassed: false,
      reasons: ["   "],
      imageBase64: "aGVsbG8=",
    })).rejects.toThrow("驳回时必须填写原因");
    await useStudioStore.getState().reviewStoryboardImage(id, {
      status: "rejected",
      singleAppearancePassed: false,
      reasons: ["主角画了两个"],
      imageBase64: "aGVsbG8=",
    });
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)?.imageReview)
      .toMatchObject({ status: "rejected", reasons: ["主角画了两个"] });
  });

  it("updateStoryboard 直写 imageReview 被剥离(唯一写入口纪律)", () => {
    const id = addImageShot();
    useStudioStore.getState().updateStoryboard(id, {
      imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: "b".repeat(64) },
    });
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)?.imageReview).toBeUndefined();
  });

  it("重生成换图后旧批准作废回待审(mergeStoryboardReplacement 失效链)", async () => {
    const id = addImageShot();
    await useStudioStore.getState().reviewStoryboardImage(id, {
      status: "approved",
      singleAppearancePassed: true,
      reasons: [],
      imageBase64: "aGVsbG8=",
    });
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)?.imageReview?.status).toBe("approved");
    useStudioStore.getState().updateStoryboard(id, {
      mediaRef: { kind: "image", path: "project-file://p1/frames/img-review-1-v2.png" },
    });
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)?.imageReview).toBeUndefined();
  });
});

// 1201 候选门:videoReview 唯一写入口 + 直写剥离 + 候选提升/驳回/回退
describe("reviewStoryboardVideo(视频级人审唯一写入口,1201 候选门)", () => {
  const SHA_A = "a".repeat(64);
  const SHA_B = "b".repeat(64);
  const FILE_URL = "project-file://p1/media/ai-video/2026-12/v1.mp4";
  const FULL_CHECKLIST = {
    offscreenNoTalkingMouth: true,
    peopleCountCorrect: true,
    handsNormal: true,
    propsCountCorrect: true,
    noFakeText: true,
    dialogueAligned: true,
  };

  function addVideoShot(): string {
    return useStudioStore.getState().addStoryboard({
      id: "video-review-1",
      episodeId: "chapter-001",
      index: 1,
      prompt: "待审镜头",
      lines: "独孤剑尘：台词。",
      duration: 5,
    });
  }

  function addPendingCandidate(storyboardId: string, sha: string | undefined): string {
    const storyboard = useStudioStore.getState().storyboards.find((item) => item.id === storyboardId);
    const candidateId = "h3-video-review-1-1";
    useStudioStore.setState((state) => ({
      videoCandidates: [
        ...state.videoCandidates,
        {
          id: candidateId,
          trackId: storyboard?.trackId ?? "chapter-001",
          provider: "h3-comfyui",
          filePath: FILE_URL,
          meta: {
            policy: "full",
            bridgeItemId: "ui",
            originProjectId: "p1",
            storyboardId,
            landingDurationUs: 5_166_666,
            ...(sha ? { contentSha256: sha } : {}),
            machineCheck: { status: "passed", checkedAt: 1, issues: [] },
          },
          state: "pending-review",
          createdAt: 1,
        },
      ],
    }));
    return candidateId;
  }

  type ProbeMediaFixture = Pick<
    Awaited<ReturnType<NonNullable<Window["studioRenderer"]>["probeMedia"]>>,
    "path" | "sha256" | "duration" | "streams"
  >;
  const mediaBridgeHost = globalThis as unknown as {
    window: { studioRenderer?: { probeMedia: () => Promise<ProbeMediaFixture> } };
  };

  function stubProbeMedia(sha256: string): void {
    mediaBridgeHost.window = { ...mediaBridgeHost.window, studioRenderer: { probeMedia: async () => ({ path: "/tmp/v.mp4", sha256, duration: 5.166666, streams: ["video", "audio"] }) } };
  }

  function startPendingApproval(id: string, candidateId: string, checklist = FULL_CHECKLIST) {
    let resume!: () => void;
    const pending = new Promise<ProbeMediaFixture>((resolve) => {
      resume = () => resolve({ path: "/tmp/v.mp4", sha256: SHA_A, duration: 5.166666, streams: ["video", "audio"] });
    });
    const probeMedia = vi.fn(() => pending);
    mediaBridgeHost.window.studioRenderer = { probeMedia };
    const approval = useStudioStore.getState().reviewStoryboardVideo(id, {
      candidateId, status: "approved", checklist, reasons: [],
    });
    expect(probeMedia).toHaveBeenCalledWith(FILE_URL);
    return { approval, resume };
  }

  async function expectStaleApproval({ approval, resume }: ReturnType<typeof startPendingApproval>, message: string) {
    const { storyboards, videoCandidates } = useStudioStore.getState();
    resume();
    await expect(approval).rejects.toThrow(message);
    expect(useStudioStore.getState().storyboards).toBe(storyboards);
    expect(useStudioStore.getState().videoCandidates).toBe(videoCandidates);
  }

  afterEach(() => {
    delete mediaBridgeHost.window?.studioRenderer;
  });

  it("rejects an approval from project A after project B loads the same shot and candidate IDs", async () => {
    await hydrateEmptyStudioProject("p1");
    const id = addVideoShot();
    const candidateId = addPendingCandidate(id, SHA_A);
    const { storyboards, videoCandidates } = useStudioStore.getState();
    const pending = startPendingApproval(id, candidateId);
    await prepareStudioProjectFixture("p2", { storyboards, videoCandidates }, STUDIO_WORKFLOW_PERSIST_VERSION, "shards");
    await useStudioStore.persist.rehydrate();
    expect(useStudioStore.getState().storyboards[0]?.id).toBe(id);
    expect(useStudioStore.getState().videoCandidates[0]?.id).toBe(candidateId);
    await expectStaleApproval(pending, "项目或章节已变化");
  });

  it.each(["project return", "chapter return", "same-project hydration"] as const)(
    "rejects a stale approval after %s even when the target rows are unchanged",
    async (transition) => {
      await hydrateEmptyStudioProject("p1");
      const id = addVideoShot();
      const candidateId = addPendingCandidate(id, SHA_A);
      const { storyboards, videoCandidates, activeChapterId } = useStudioStore.getState();
      const pending = startPendingApproval(id, candidateId);
      if (transition === "project return") {
        useProjectStore.setState({ activeProjectId: "p2" });
        useProjectStore.setState({ activeProjectId: "p1" });
      } else if (transition === "chapter return") {
        useStudioStore.setState({ activeChapterId: "chapter-002" });
        useStudioStore.setState({ activeChapterId });
      } else {
        await prepareStudioProjectFixture("p1");
        await useStudioStore.persist.rehydrate();
      }
      expect(useStudioStore.getState().storyboards[0]).toBe(storyboards[0]);
      expect(useStudioStore.getState().videoCandidates[0]).toBe(videoCandidates[0]);
      await expectStaleApproval(pending, "项目或章节已变化");
    },
  );

  it("preserves a same-project rejection when an older approval probe completes", async () => {
    const id = addVideoShot();
    const candidateId = addPendingCandidate(id, SHA_A);
    const pending = startPendingApproval(id, candidateId);
    await useStudioStore.getState().reviewStoryboardVideo(id, {
      candidateId, status: "rejected", checklist: FULL_CHECKLIST, reasons: ["构图漂移"],
    });
    expect(useStudioStore.getState().videoCandidates[0]).toMatchObject({
      id: candidateId,
      state: "rejected",
      meta: { humanReview: { status: "rejected", reasons: ["构图漂移"] } },
    });
    await expectStaleApproval(pending, "候选已变化");
  });

  it.each(["delete", "replace file", "replace registered fingerprint"] as const)(
    "rejects a probed approval when the pending candidate changes: %s",
    async (change) => {
      const id = addVideoShot();
      const candidateId = addPendingCandidate(id, SHA_A);
      const pending = startPendingApproval(id, candidateId);
      const store = useStudioStore.getState();
      if (change === "delete") store.deleteVideoCandidate(candidateId);
      else if (change === "replace file") store.updateVideoCandidate(candidateId, { filePath: "/tmp/replacement.mp4" });
      else store.recordVideoCandidateMachineCheck(candidateId, {
        contentSha256: SHA_B,
        machineCheck: { status: "passed", checkedAt: 2, issues: [] },
      });
      await expectStaleApproval(pending, "候选已变化");
    },
  );

  it("rejects approval when the loaded shot disappears during the probe", async () => {
    const id = addVideoShot();
    const candidateId = addPendingCandidate(id, SHA_A);
    const pending = startPendingApproval(id, candidateId);
    useStudioStore.getState().replaceStoryboardsForEpisode("chapter-001", []);
    await expectStaleApproval(pending, "项目或章节已变化");
  });

  it.each([false, true])(
    "rejects an on-screen to offscreen change during the probe (offscreen item checked: %s)",
    async (offscreenNoTalkingMouth) => {
      const id = addVideoShot();
      const candidateId = addPendingCandidate(id, SHA_A);
      const pending = startPendingApproval(id, candidateId, { ...FULL_CHECKLIST, offscreenNoTalkingMouth });
      useStudioStore.getState().updateStoryboard(id, { lines: "旁白：雨声压低。" });
      await expectStaleApproval(pending, "审核清单已变化");
    },
  );

  it.each([[undefined, "mixed"], ["tts-stack", "tts-stack"]] as const)(
    "promotes using current audio settings (%s → %s) when checklist applicability is unchanged",
    async (audioMix, expected) => {
      const id = addVideoShot();
      const candidateId = addPendingCandidate(id, SHA_A);
      const store = useStudioStore.getState();
      store.updateTrack(store.productionTracks[0]!.id, { candidateVideoIds: [candidateId] });
      const { approval, resume } = startPendingApproval(id, candidateId);
      store.updateStoryboard(id, { lines: "独孤剑尘：台词。\n旁白：雨声压低。", audioMix });
      expect(useStudioStore.getState().videoCandidates[0]?.stale).toBe(true);
      resume();
      await approval;
      expect(useStudioStore.getState().storyboards[0]).toMatchObject({
        audioMix: expected,
        mediaRef: { kind: "video", path: FILE_URL },
        videoReview: { candidateId, contentSha256: SHA_A },
      });
      expect(useStudioStore.getState().videoCandidates[0]?.state).toBe("ready");
    },
  );

  it("①updateStoryboard 直写 videoReview 被剥离(唯一写入口纪律)", () => {
    const id = addVideoShot();
    useStudioStore.getState().updateStoryboard(id, {
      videoReview: {
        status: "approved", reviewedAt: 1, contentSha256: SHA_A, candidateId: "c1",
        videoPath: FILE_URL, checklist: FULL_CHECKLIST,
      },
    } as never);
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)?.videoReview).toBeUndefined();
  });

  it("②守卫:候选非 pending-review→抛;清单适用项未全勾→抛;rejected 原因空→抛", async () => {
    const id = addVideoShot();
    const candidateId = addPendingCandidate(id, SHA_A);
    useStudioStore.setState((state) => ({
      videoCandidates: state.videoCandidates.map((c) => (c.id === candidateId ? { ...c, state: "ready" } : c)),
    }));
    stubProbeMedia(SHA_A);
    await expect(useStudioStore.getState().reviewStoryboardVideo(id, {
      candidateId, status: "approved", checklist: FULL_CHECKLIST, reasons: [],
    })).rejects.toThrow();
    // 恢复 pending,清单缺勾
    useStudioStore.setState((state) => ({
      videoCandidates: state.videoCandidates.map((c) => (c.id === candidateId ? { ...c, state: "pending-review" } : c)),
    }));
    await expect(useStudioStore.getState().reviewStoryboardVideo(id, {
      candidateId, status: "approved", checklist: { ...FULL_CHECKLIST, handsNormal: false }, reasons: [],
    })).rejects.toThrow();
    await expect(useStudioStore.getState().reviewStoryboardVideo(id, {
      candidateId, status: "rejected", checklist: FULL_CHECKLIST, reasons: ["  "],
    })).rejects.toThrow();
  });

  it("③审通过:候选 state=ready+meta.humanReview;在役五字段=改动前直落期望;videoReview 落档(AC2)", async () => {
    const id = addVideoShot();
    const candidateId = addPendingCandidate(id, SHA_A);
    stubProbeMedia(SHA_A);
    await useStudioStore.getState().reviewStoryboardVideo(id, {
      candidateId, status: "approved", checklist: FULL_CHECKLIST, reasons: [],
    });
    const state = useStudioStore.getState();
    const shot1 = state.storyboards.find((item) => item.id === id);
    const candidate = state.videoCandidates.find((item) => item.id === candidateId);
    expect(candidate?.state).toBe("ready");
    expect(candidate?.meta?.humanReview).toMatchObject({ status: "approved" });
    // 与 Task 4 Step 2 ⑤ 同一组数字(1201 前直落期望)
    expect(shot1?.mediaRef).toEqual({ kind: "video", path: FILE_URL });
    expect(shot1?.outputVersion).toBe(1);
    expect(shot1?.h3DurationUs).toBe(5_166_666);
    expect(shot1?.h3AudioPolicy).toBe("full");
    expect(shot1?.audioMix).toBe("h3-baked");
    expect(shot1?.videoReview).toMatchObject({
      status: "approved",
      contentSha256: SHA_A,
      candidateId,
      videoPath: FILE_URL,
    });
    expect(shot1?.videoReview?.checklist).toEqual(FULL_CHECKLIST);
  });

  it("④哈希不符(桩返回另一 sha)→ 抛「文件已被换」且在役零写", async () => {
    const id = addVideoShot();
    const candidateId = addPendingCandidate(id, SHA_A);
    stubProbeMedia(SHA_B);
    await expect(useStudioStore.getState().reviewStoryboardVideo(id, {
      candidateId, status: "approved", checklist: FULL_CHECKLIST, reasons: [],
    })).rejects.toThrow("文件已被换");
    const shot1 = useStudioStore.getState().storyboards.find((item) => item.id === id);
    expect(shot1?.mediaRef).toBeUndefined();
    expect(shot1?.videoReview).toBeUndefined();
    expect(useStudioStore.getState().videoCandidates.find((c) => c.id === candidateId)?.state).toBe("pending-review");
  });

  it("⑤meta 无登记指纹 → 抛「机检未完成」且在役零写", async () => {
    const id = addVideoShot();
    const candidateId = addPendingCandidate(id, undefined);
    stubProbeMedia(SHA_A);
    await expect(useStudioStore.getState().reviewStoryboardVideo(id, {
      candidateId, status: "approved", checklist: FULL_CHECKLIST, reasons: [],
    })).rejects.toThrow("机检未完成");
    const shot1 = useStudioStore.getState().storyboards.find((item) => item.id === id);
    expect(shot1?.mediaRef).toBeUndefined();
    expect(shot1?.videoReview).toBeUndefined();
  });

  it("⑥驳回:候选 state=rejected+meta.humanReview.reasons[0] 在,在役逐字段不动", async () => {
    const id = addVideoShot();
    const candidateId = addPendingCandidate(id, SHA_A);
    stubProbeMedia(SHA_A);
    await useStudioStore.getState().reviewStoryboardVideo(id, {
      candidateId, status: "rejected", checklist: FULL_CHECKLIST, reasons: ["构图漂移:主体已不成近景"],
    });
    const state = useStudioStore.getState();
    const shot1 = state.storyboards.find((item) => item.id === id);
    const candidate = state.videoCandidates.find((item) => item.id === candidateId);
    expect(candidate?.state).toBe("rejected");
    expect((candidate?.meta?.humanReview as { reasons?: string[] } | undefined)?.reasons?.[0]).toBe("构图漂移:主体已不成近景");
    expect(shot1?.mediaRef).toBeUndefined();
    expect(shot1?.outputVersion).toBeUndefined();
    expect(shot1?.videoReview).toBeUndefined();
  });

  it("⑦restore:approved+哈希相符→在役写回+videoReview 重建(不要求新清单);哈希不符→抛", async () => {
    const id = addVideoShot();
    const candidateId = addPendingCandidate(id, SHA_A);
    // 构造「曾通过提升、后被替换」的历史候选:state=ready+humanReview approved
    useStudioStore.setState((state) => ({
      videoCandidates: state.videoCandidates.map((c) =>
        c.id === candidateId
          ? { ...c, state: "ready", meta: { ...c.meta, humanReview: { status: "approved", reviewedAt: 1, reasons: [], checklist: FULL_CHECKLIST } } }
          : c,
      ),
    }));
    stubProbeMedia(SHA_A);
    await useStudioStore.getState().restoreStoryboardVideo(id, candidateId);
    const shot1 = useStudioStore.getState().storyboards.find((item) => item.id === id);
    expect(shot1?.mediaRef).toEqual({ kind: "video", path: FILE_URL });
    expect(shot1?.h3AudioPolicy).toBe("full");
    expect(shot1?.videoReview).toMatchObject({ status: "approved", candidateId, contentSha256: SHA_A, videoPath: FILE_URL });
    expect(shot1?.videoReview?.checklist).toEqual(FULL_CHECKLIST); // 沿用原清单,不要求重新人审

    // 哈希不符→抛且在役不动
    useStudioStore.setState((state) => ({
      storyboards: state.storyboards.map((item) => (item.id === id ? { ...item, mediaRef: undefined, outputVersion: undefined, h3DurationUs: undefined, h3AudioPolicy: undefined, audioMix: undefined, videoReview: undefined } : item)),
    }));
    stubProbeMedia(SHA_B);
    await expect(useStudioStore.getState().restoreStoryboardVideo(id, candidateId)).rejects.toThrow("文件已被换");
    expect(useStudioStore.getState().storyboards.find((item) => item.id === id)?.mediaRef).toBeUndefined();
  });
});
