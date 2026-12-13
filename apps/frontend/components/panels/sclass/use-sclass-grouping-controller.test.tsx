// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useDirectorStore, type SplitScene } from "@/stores/director/director-store";
import { useConfirmDialogStore } from "@/stores/app/confirm-dialog-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useSClassStore } from "@/stores/sclass/sclass-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { GlobalConfirmDialog } from "@/components/GlobalConfirmDialog";
import { fileStorage } from "@/lib/storage/indexed-db-storage";
import { useSClassGroupingController } from "./use-sclass-grouping-controller";
import { useSClassGeneration } from "./use-sclass-generation";
import { runBatchCalibration, runCalibration } from "./sclass-calibrator";
import { materializeSClassGenerationReferences } from "./sclass-generation-output";

const mocks = vi.hoisted(() => ({
  toastInfo: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  video: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    info: mocks.toastInfo,
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

vi.mock("./sclass-calibrator", () => ({
  runCalibration: vi.fn(),
  runBatchCalibration: vi.fn(),
}));
vi.mock("@/stores/studio/studio-store", async () => {
  const { create } = await import("zustand");
  return { useStudioStore: create(() => ({ activeChapterId: "chapter-a" })) };
});
vi.mock("@/stores/director/director-store", async () => {
  const { create } = await import("zustand");
  const useDirectorStore = create<{
    activeProjectId: string;
    projects: Record<string, { splitScenes: SplitScene[] }>;
  }>(() => ({ activeProjectId: "project-1", projects: {} }));
  return {
    useDirectorStore,
    useActiveDirectorProject: () => useDirectorStore((state) => state.projects["project-1"]),
  };
});
vi.mock("@/lib/ai/ai-manager", () => ({
  aiManager: {
    featureConfig: () => ({ keyManager: { getCurrentKey: () => "fixture", getTotalKeyCount: () => 1 } }),
    video: mocks.video,
  },
}));
vi.mock("./sclass-generation-output", async (original) => ({
  ...await original<typeof import("./sclass-generation-output")>(),
  materializeSClassGenerationReferences: vi.fn(),
}));

const scenes = [
  { id: 1, duration: 5, sceneName: "山门", characterIds: ["char-1"] },
  { id: 2, duration: 5, sceneName: "山门", characterIds: ["char-1"] },
] as SplitScene[];
const initialProjectState = useProjectStore.getState();
const materialized = { imageWithRoles: [], videoRefUrls: [], audioRefUrls: [] };

function renderController(
  initialScenes = scenes,
  generateGroupVideo = vi.fn().mockResolvedValue({ success: true }),
  setIsGenerating = vi.fn(),
) {
  return {
    ...renderHook(
      ({ splitScenes }) => useSClassGroupingController({
        splitScenes,
        allCharacters: [],
        sceneLibrary: [],
        generateGroupVideo,
        setIsGenerating,
      }),
      { initialProps: { splitScenes: initialScenes } },
    ),
    generateGroupVideo,
    setIsGenerating,
  };
}

describe("useSClassGroupingController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(materializeSClassGenerationReferences).mockResolvedValue(materialized);
    useProjectStore.setState({ activeProjectId: "project-1" });
    useSClassStore.getState().reset();
    useSClassStore.getState().setActiveProjectId("project-1");
    useDirectorStore.setState({
      projects: {
        "project-1": { splitScenes: scenes } as ReturnType<typeof useDirectorStore.getState>["projects"][string],
      },
    });
  });

  afterEach(() => {
    cleanup();
    useSClassStore.getState().reset();
    useProjectStore.setState(initialProjectState, true);
    useStudioStore.setState({ activeChapterId: "chapter-a" });
    useConfirmDialogStore.getState().cancelAll();
    vi.restoreAllMocks();
  });

  it("auto-groups once and appends only newly added scenes", async () => {
    const hook = renderController();

    await waitFor(() => expect(hook.result.current.shotGroups).toHaveLength(1));
    expect(hook.result.current.shotGroups[0].sceneIds).toEqual([1, 2]);
    expect(useSClassStore.getState().getProjectData("project-1").hasAutoGrouped).toBe(true);

    hook.rerender({
      splitScenes: [
        ...scenes,
        { ...scenes[0], id: 3, sceneName: "大殿", characterIds: [] },
      ],
    });

    await waitFor(() => expect(hook.result.current.shotGroups).toHaveLength(2));
    expect(hook.result.current.shotGroups.map((group) => group.sceneIds)).toEqual([[1, 2], [3]]);
  });

  it("delegates batch and per-group calibration with the resolved group scenes", async () => {
    vi.mocked(runBatchCalibration).mockResolvedValue({ success: 1, total: 1 });
    vi.mocked(runCalibration).mockResolvedValue(true);
    const hook = renderController();
    await waitFor(() => expect(hook.result.current.shotGroups).toHaveLength(1));
    const groupId = hook.result.current.shotGroups[0].id;

    await act(async () => {
      await hook.result.current.batchCalibrate();
      await hook.result.current.calibrateGroup(groupId);
    });

    expect(runBatchCalibration).toHaveBeenCalledWith(scenes, [], []);
    expect(runCalibration).toHaveBeenCalledWith(groupId, scenes, [], []);
    expect(mocks.toastSuccess).toHaveBeenCalledWith("批量校准完成：1/1 组成功");
    expect(mocks.toastSuccess).toHaveBeenCalledWith("AI 校准完成");
  });

  it("owns group generation and extend-edit dialog transitions", async () => {
    const hook = renderController();
    await waitFor(() => expect(hook.result.current.shotGroups).toHaveLength(1));
    const group = hook.result.current.shotGroups[0];

    await act(async () => {
      await hook.result.current.generateGroup(group.id);
    });

    expect(hook.setIsGenerating.mock.calls).toEqual([[true], [false]]);
    expect(hook.generateGroupVideo).toHaveBeenCalledWith(
      group,
      expect.objectContaining({ confirmBeforeGenerate: expect.any(Function) }),
    );

    act(() => hook.result.current.openExtendEdit(group.id, "edit"));
    expect(hook.result.current.extendEditOpen).toBe(true);
    expect(hook.result.current.extendEditMode).toBe("edit");
    expect(hook.result.current.extendEditSourceGroup).toEqual(group);
  });

  it.each(["cancel", "approve", "project round trip", "chapter round trip", "group replacement", "group selection round trip"] as const)(
    "%s only approves the current group intent",
    async (outcome) => {
      vi.spyOn(window, "confirm").mockReturnValue(false);
      const submit = vi.fn();
      const generate = vi.fn(async (_group, options) => {
        const approved = await options.confirmBeforeGenerate();
        if (approved) submit();
        return { success: approved };
      });
      const hook = renderController(scenes, generate);
      await waitFor(() => expect(hook.result.current.shotGroups).toHaveLength(1));
      const group = hook.result.current.shotGroups[0];
      let run!: Promise<void>;
      act(() => {
        run = hook.result.current.generateGroup(group.id);
        void hook.result.current.generateGroup(group.id);
      });
      const { current, queue, answer } = useConfirmDialogStore.getState();
      expect(current?.title).toContain(group.name);
      expect(queue).toHaveLength(0);
      expect(generate).toHaveBeenCalledTimes(1);
      expect(submit).not.toHaveBeenCalled();
      await act(async () => {
        if (outcome === "project round trip") {
          useProjectStore.setState({ activeProjectId: "project-2" });
          useProjectStore.setState({ activeProjectId: "project-1" });
        }
        if (outcome === "chapter round trip") {
          useStudioStore.setState({ activeChapterId: "chapter-b" });
          useStudioStore.setState({ activeChapterId: "chapter-a" });
        }
        if (outcome === "group replacement") {
          useSClassStore.getState().setShotGroups([{ ...group, name: "另一个组状态" }]);
          useSClassStore.getState().setShotGroups([group]);
        }
        if (outcome === "group selection round trip") {
          useSClassStore.getState().setSelectedGroupId("another-group");
          useSClassStore.getState().setSelectedGroupId(null);
        }
        answer(current!.id, outcome !== "cancel");
        await run;
      });
      expect(submit).toHaveBeenCalledTimes(outcome === "approve" ? 1 : 0);
    },
  );

  it("does not publish preparation or reset group state when the real generation gate declines", async () => {
    useDirectorStore.setState({
      projects: {
        "project-1": {
          splitScenes: scenes.map<SplitScene>((scene) => ({
            ...scene,
            imageDataUrl: "data:image/png;base64,fixture",
            imageReview: { status: "approved" as const, approvedAt: 0, reasons: [] },
          })).slice(0, 1),
        } as ReturnType<typeof useDirectorStore.getState>["projects"][string],
      },
    });
    const controller = renderController(scenes.slice(0, 1));
    await waitFor(() => expect(controller.result.current.shotGroups).toHaveLength(1));
    const hook = renderHook(useSClassGeneration);
    const before = useSClassStore.getState().projects["project-1"];
    const decline = vi.fn(async () => false);
    await act(async () => {
      await hook.result.current.generateGroupVideo(before.shotGroups[0], { confirmBeforeGenerate: decline });
    });
    expect(decline).toHaveBeenCalledOnce();
    expect(useSClassStore.getState().projects["project-1"]).toBe(before);
    expect(mocks.video).not.toHaveBeenCalled();
  });

  it("previews prepared inputs without a paid request or a group write", async () => {
    const gridUrl = "https://example.test/grid.png";
    const preview = { gridUrl, prompt: "镜头按顺序推进" };
    const generate = vi.fn(async (_group, options) => ({
      success: await options.confirmBeforeGenerate(preview),
    }));
    const controller = renderController(scenes, generate);
    render(<GlobalConfirmDialog />);
    await waitFor(() => expect(controller.result.current.shotGroups).toHaveLength(1));
    const before = useSClassStore.getState().projects["project-1"];
    let run!: Promise<void>;
    act(() => { run = controller.result.current.generateGroup(before.shotGroups[0].id); });
    expect(screen.getByRole("img", { name: "待生成视频的格子图" }).getAttribute("src")).toBe(gridUrl);
    expect(screen.getByRole("link", { name: "下载格子图" }).hasAttribute("download")).toBe(true);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "组视频提示词" }).value).toBe(preview.prompt);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "暂不生成" }));
      await run;
    });
    expect(useSClassStore.getState().projects["project-1"]).toBe(before);
    expect(mocks.video).not.toHaveBeenCalled();
  });

  it.each(["preparing refs", "after dispatch"] as const)(
    "keeps approval and results scoped to the original project when switching %s",
    async (when) => {
    const splitScenes: SplitScene[] = [{
      ...scenes[0],
      imageHttpUrl: "https://example.test/approved-frame.png",
      imageReview: { status: "approved", approvedAt: 0, reasons: [] },
    }];
    useDirectorStore.setState({
      projects: {
        "project-1": { splitScenes } as ReturnType<typeof useDirectorStore.getState>["projects"][string],
      },
    });
    const controller = renderController(splitScenes);
    await waitFor(() => expect(controller.result.current.shotGroups).toHaveLength(1));
    const group = controller.result.current.shotGroups[0];
    controller.unmount();
    const hook = renderHook(useSClassGeneration);
    const before = useSClassStore.getState().projects["project-1"];
    const writes = vi.spyOn(fileStorage, "setItem").mockResolvedValue(undefined);
    let release!: () => void;
    const videoUrl = "https://example.test/video.mp4";
    if (when === "preparing refs") {
      vi.mocked(materializeSClassGenerationReferences).mockReturnValueOnce(
        new Promise((resolve) => { release = () => resolve(materialized); }),
      );
      mocks.video.mockResolvedValue(videoUrl);
    } else {
      mocks.video.mockReturnValueOnce(new Promise((resolve) => { release = () => resolve(videoUrl); }));
    }
    let run!: ReturnType<typeof hook.result.current.generateGroupVideo>;
    act(() => {
      run = hook.result.current.generateGroupVideo(group, {
        confirmBeforeGenerate: async () => true,
        isApprovalCurrent: () => useSClassStore.getState().activeProjectId === "project-1",
      });
    });
    await waitFor(() => expect(when === "preparing refs" ? materializeSClassGenerationReferences : mocks.video).toHaveBeenCalledOnce());
    const otherGroup = { ...group };
    await act(async () => {
      useSClassStore.getState().setActiveProjectId("project-2");
      useSClassStore.getState().setShotGroups([otherGroup]);
      release();
      await run;
    });
    const projects = useSClassStore.getState().projects;
    expect(projects["project-2"].shotGroups[0]).toBe(otherGroup);
    if (when === "preparing refs") {
      expect(mocks.video).not.toHaveBeenCalled();
      expect(projects["project-1"]).toBe(before);
    } else {
      expect(projects["project-1"].shotGroups[0]).toMatchObject({ videoStatus: "completed", videoUrl });
      expect(projects["project-1"].shotGroups[0].history).toHaveLength(1);
      expect(writes.mock.calls.some(([key, raw]) => {
        if (key !== "_p/project-1/sclass") return false;
        const saved = JSON.parse(raw);
        return saved.state.projectData.shotGroups[0].videoUrl === videoUrl;
      })).toBe(true);
      expect(writes.mock.calls.some(([key, raw]) => key === "_p/project-2/sclass" && raw.includes(videoUrl))).toBe(false);
    }
  });
});
