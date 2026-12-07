// @vitest-environment jsdom
// 视频待审区+审片弹窗测试(1201 候选门,design §7;AC3/AC12 的测试面)。
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoryboardItem, VideoCandidate } from "@/types/studio";
import { ShotCandidateReviewDialog } from "./shot-compare-dialogs";
import { VideoPendingReviewSection } from "./video-pending-review-section";

afterEach(cleanup);

const CANDIDATE_URL = "project-file://p1/media/ai-video/cand.mp4";
const CURRENT_URL = "project-file://p1/media/ai-video/current.mp4";

function shot(partial: Partial<StoryboardItem> = {}): StoryboardItem {
  return {
    id: "sb-1",
    episodeId: "chapter-001",
    index: 1,
    trackKey: "track-1",
    trackId: "track-1",
    duration: 5,
    prompt: "p",
    videoDesc: "d",
    lines: "旁白：夜色深沉。",
    assetIds: [],
    state: "ready",
    ...partial,
  } as StoryboardItem;
}

function candidate(partial: Partial<VideoCandidate> = {}): VideoCandidate {
  return {
    id: "h3-sb-1-1",
    trackId: "track-1",
    provider: "h3-comfyui",
    filePath: CANDIDATE_URL,
    meta: {
      policy: "ambient",
      bridgeItemId: 1,
      originProjectId: "p1",
      storyboardId: "sb-1",
      machineCheck: {
        status: "passed", checkedAt: 1, issues: [],
        frameCount: 124, expectedFrameCount: 124, hasAudio: true, decodable: true,
      },
    },
    state: "pending-review",
    createdAt: 1,
    ...partial,
  } as VideoCandidate;
}

const FULL_CHECKLIST = {
  offscreenNoTalkingMouth: true,
  peopleCountCorrect: true,
  handsNormal: true,
  propsCountCorrect: true,
  noFakeText: true,
  dialogueAligned: true,
};

describe("ShotCandidateReviewDialog(审片弹窗)", () => {
  it("①在役在 → ABVideoCompare 渲染(labelA=当前版(已审)/labelB=待审候选)", () => {
    const storyboard = shot({ mediaRef: { kind: "video", path: CURRENT_URL } });
    render(
      <ShotCandidateReviewDialog
        projectId="p1"
        storyboard={storyboard}
        candidate={candidate()}
        open
        onClose={() => {}}
      />,
    );
    expect(screen.getAllByText("当前版(已审)").length).toBeGreaterThan(0);
    expect(screen.getAllByText("待审候选").length).toBeGreaterThan(0);
  });

  it("②在役不在(首支出片)→ 单源 video,无对比 label", () => {
    const storyboard = shot({ mediaRef: undefined });
    const { container } = render(
      <ShotCandidateReviewDialog
        projectId="p1"
        storyboard={storyboard}
        candidate={candidate()}
        open
        onClose={() => {}}
      />,
    );
    expect(container.querySelector("video")).toBeTruthy();
    expect(screen.queryByText("当前版(已审)")).toBeNull();
  });

  it("③机检行渲染 status/帧数/音轨/可解码;「机检不含台词」恒显(AC12)", () => {
    const storyboard = shot({ mediaRef: undefined });
    const { container } = render(
      <ShotCandidateReviewDialog
        projectId="p1"
        storyboard={storyboard}
        candidate={candidate()}
        open
        onClose={() => {}}
      />,
    );
    const row = container.querySelector("[data-machine-check]");
    expect(row).toBeTruthy();
    expect(row?.getAttribute("data-machine-check-status")).toBe("passed");
    expect(row?.getAttribute("data-machine-check-frames")).toContain("124");
    expect(row?.getAttribute("data-machine-check-audio")).toBe("true");
    expect(row?.getAttribute("data-machine-check-decodable")).toBe("true");
    expect(screen.getByText(/机检不含台词/)).toBeTruthy();
  });

  it("④清单:画外镜六项含画外项;张嘴镜五项;全勾前通过按钮 disabled", () => {
    const offscreen = shot({ lines: "旁白：夜色深沉。", mediaRef: undefined }); // on=0 画外
    const talking = shot({ lines: "独孤剑尘：我记下了。", mediaRef: undefined }); // on>0 张嘴
    const { unmount } = render(
      <ShotCandidateReviewDialog
        projectId="p1"
        storyboard={offscreen}
        candidate={candidate()}
        open
        onClose={() => {}}
      />,
    );
    expect(screen.getByText(/画外镜无人张嘴/)).toBeTruthy();
    const approve = screen.getByTestId("shot-candidate-approve") as HTMLButtonElement;
    expect(approve.disabled).toBe(true); // 全勾前 disabled
    for (const label of ["画外镜无人张嘴", "人数正确", "手部正常", "道具数量正确", "无假字", "台词对位"]) {
      fireEvent.click(screen.getByLabelText(label));
    }
    expect((screen.getByTestId("shot-candidate-approve") as HTMLButtonElement).disabled).toBe(false);
    unmount();

    render(
      <ShotCandidateReviewDialog
        projectId="p1"
        storyboard={talking}
        candidate={candidate()}
        open
        onClose={() => {}}
      />,
    );
    expect(screen.queryByText(/画外镜无人张嘴/)).toBeNull(); // 张嘴镜不显示画外项
    expect(screen.getByText(/人数正确/)).toBeTruthy();
  });

  it("⑤驳回原因空 → disabled;非空 → onReviewVideo 收到 rejected+原因", async () => {
    const storyboard = shot({ mediaRef: undefined });
    const onReviewVideo = vi.fn(async () => {});
    render(
      <ShotCandidateReviewDialog
        projectId="p1"
        storyboard={storyboard}
        candidate={candidate()}
        open
        onClose={() => {}}
        onReviewVideo={onReviewVideo}
      />,
    );
    const reject = screen.getByTestId("shot-candidate-reject") as HTMLButtonElement;
    expect(reject.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("驳回原因"), { target: { value: "构图漂移:主体已不成近景" } });
    expect((screen.getByTestId("shot-candidate-reject") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("shot-candidate-reject"));
    await waitFor(() => {
      expect(onReviewVideo).toHaveBeenCalledWith("sb-1", expect.objectContaining({
        candidateId: "h3-sb-1-1",
        status: "rejected",
        reasons: ["构图漂移:主体已不成近景"],
      }));
    });
  });

  it("⑥未检候选挂载时自动补跑机检(桩)", () => {
    const storyboard = shot({ mediaRef: undefined });
    const noCheck = candidate({ meta: { policy: "ambient", storyboardId: "sb-1" } });
    const onAutoMachineCheck = vi.fn(async () => {});
    render(
      <ShotCandidateReviewDialog
        projectId="p1"
        storyboard={storyboard}
        candidate={noCheck}
        open
        onClose={() => {}}
        onAutoMachineCheck={onAutoMachineCheck}
      />,
    );
    expect(onAutoMachineCheck).toHaveBeenCalledWith("h3-sb-1-1");
  });
});

describe("VideoPendingReviewSection(视频待审区)", () => {
  it("keeps an in-flight review locked after switching chapters and reopening the same version", async () => {
    let finishReview!: () => void;
    const pending = new Promise<void>((resolve) => { finishReview = resolve; });
    const onReviewVideo = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(undefined);
    const project = {
      projectId: "p1",
      videoCandidates: [candidate()],
      onReviewVideo,
    };
    const storyboards = [shot()];
    const otherChapter = [shot({ id: "sb-2", episodeId: "chapter-002" })];
    const view = render(<VideoPendingReviewSection {...project} storyboards={storyboards} />);
    const openReview = () => fireEvent.click(screen.getByTestId("video-open-review-h3-sb-1-1"));
    const changeReason = (value: string) =>
      fireEvent.change(screen.getByLabelText("驳回原因"), { target: { value } });

    openReview();
    for (const checkbox of screen.getAllByRole("checkbox")) fireEvent.click(checkbox);
    fireEvent.click(screen.getByTestId("shot-candidate-approve"));
    view.rerender(<VideoPendingReviewSection {...project} storyboards={otherChapter} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(<VideoPendingReviewSection {...project} storyboards={storyboards} />);
    openReview();
    expect(screen.getAllByRole<HTMLInputElement>("checkbox").every((input) => !input.checked)).toBe(true);
    changeReason("新会话草稿");
    const reject = screen.getByTestId<HTMLButtonElement>("shot-candidate-reject");
    const lockedOnReopen = reject.disabled;
    fireEvent.click(reject);

    await act(async () => { finishReview(); });
    expect(onReviewVideo).toHaveBeenCalledExactlyOnceWith("sb-1", expect.objectContaining({
      candidateId: "h3-sb-1-1",
      status: "approved",
    }));
    expect(lockedOnReopen).toBe(true);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByLabelText("驳回原因")).toHaveProperty("value", "新会话草稿");
    expect(reject.disabled).toBe(false);
    await act(async () => { fireEvent.click(reject); });
    expect(onReviewVideo).toHaveBeenLastCalledWith("sb-1", expect.objectContaining({
      candidateId: "h3-sb-1-1",
      status: "rejected",
      reasons: ["新会话草稿"],
    }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("已审和驳回记录显示各自的镜号，并保留回退操作和驳回原因", async () => {
    const storyboards = [shot(), shot({ id: "sb-7", index: 7 })];
    const approved = candidate({
      id: "h3-sb-1-0",
      state: "ready",
      meta: {
        policy: "ambient", storyboardId: "sb-1",
        humanReview: { status: "approved", reviewedAt: 1, reasons: [], checklist: FULL_CHECKLIST },
      },
    });
    const rejected = candidate({
      id: "h3-sb-1-2",
      state: "rejected",
      meta: {
        policy: "ambient", storyboardId: "sb-7",
        humanReview: { status: "rejected", reviewedAt: 2, reasons: ["构图漂移"], checklist: FULL_CHECKLIST },
      },
    });
    const onRestoreVideo = vi.fn(async () => {});
    render(
      <VideoPendingReviewSection
        storyboards={storyboards}
        videoCandidates={[approved, rejected]}
        projectId="p1"
        onRestoreVideo={onRestoreVideo}
      />,
    );
    fireEvent.click(screen.getByTestId("video-restore-h3-sb-1-0"));
    await waitFor(() => {
      expect(onRestoreVideo).toHaveBeenCalledWith("sb-1", "h3-sb-1-0");
    });
    expect(within(screen.getByText("已审").parentElement!).getByText("S01")).toBeTruthy();
    const rejectedRow = within(screen.getByText("已驳回").parentElement!);
    expect(rejectedRow.getByText("S07")).toBeTruthy();
    expect(rejectedRow.getByText(/构图漂移/)).toBeTruthy();
    // 无 pending 候选时徽标=0
    expect(screen.getByTestId("video-pending-count")).toHaveProperty("textContent", "0");
  });

  it("⑦bpending 候选列行(机检徽标)+审片按钮开弹窗", async () => {
    const storyboards = [shot()];
    render(
      <VideoPendingReviewSection
        storyboards={storyboards}
        videoCandidates={[candidate()]}
        projectId="p1"
        onReviewVideo={vi.fn(async () => {})}
      />,
    );
    expect(screen.getByTestId("video-pending-count")).toHaveProperty("textContent", "1");
    expect(screen.getByText(/机检过/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("video-open-review-h3-sb-1-1"));
    await waitFor(() => {
      expect(screen.getByTestId("shot-candidate-approve")).toBeTruthy();
    });
  });

  it("⑦c空数组 → 渲染「视频待审 0」占位(面板层缺省 props 才整区不渲染)", () => {
    render(<VideoPendingReviewSection storyboards={[shot()]} videoCandidates={[]} />);
    expect(screen.getByTestId("video-pending-count")).toHaveProperty("textContent", "0");
  });
});
