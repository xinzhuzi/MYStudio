// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { ShotProductionOverview } from "./ShotProductionOverview";
import { makeCurrentSlot } from "@/lib/studio/remotion/remotion-workspace-test-fixtures";
import type { StoryboardItem } from "@/types/studio";
import type { RemotionCurrentSlotV1 } from "@/types/remotion-workspace";
import { useStoryboardH3VideoHostStore } from "@/stores/studio/storyboard-h3-video-host-store";
import { PeEmptyDraftPausedError, PE_NOTICE_TOAST_DURATION_MS, pePausedSingleToastMessage } from "@/lib/comfyui/h3/h3-prompt-extender";

// 1209 AC66:单镜函数打桩(真身要引擎;这里只量按钮传了什么)。真模块照常加载,既有用例环境不变。
const runShotVideoMock = vi.hoisted(() => vi.fn());
vi.mock("./image-workflow/use-storyboard-h3-video-batch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./image-workflow/use-storyboard-h3-video-batch")>()),
  runStoryboardH3ShotVideo: runShotVideoMock,
}));

afterEach(cleanup);

function shot(partial: Partial<StoryboardItem>): StoryboardItem {
  return {
    id: partial.id ?? "shot-001",
    episodeId: "chapter-001",
    index: partial.index ?? 1,
    trackKey: "001-1",
    trackId: "",
    duration: 6,
    prompt: partial.prompt ?? "船桩压住前景。",
    videoDesc: partial.videoDesc,
    lines: partial.lines,
    shotAudioBindings: partial.shotAudioBindings,
    mediaRef: partial.mediaRef,
    ...partial,
  } as StoryboardItem;
}

function slotFor(shotId: string): RemotionCurrentSlotV1 {
  const base = makeCurrentSlot();
  const target = { kind: "shot" as const, chapterId: "chapter-001", shotId, shotRevision: 1 };
  return { ...base, target, job: { ...base.job, target } };
}

function voiceBinding(shotId: string) {
  return {
    schemaVersion: 2 as const,
    bindingId: `bind-${shotId}`,
    bindingFingerprint: "f".repeat(16),
    projectId: "project-a",
    chapterId: "chapter-001",
    source: {
      kind: "project-file" as const,
      projectId: "project-a",
      relativePath: "remotion/tts-ledger/voice.mp3",
      contentSha256: "a".repeat(64),
      provenance: { origin: "tts" } as never,
    },
    sourceFingerprint: "s".repeat(16),
    sourceDurationUs: 5_000_000,
    sourceStartUs: 0,
    durationUs: 4_800_000,
    volume: 0.9,
    fadeInUs: 0,
    fadeOutUs: 0,
    renderScope: "shot" as const,
    shotId,
    shotRevision: 1,
    role: "voice" as const,
    shotStartUs: 0,
  };
}

describe("ShotProductionOverview(单镜生产总览)", () => {
  it("renders counts, back button and selects the first shot by default", () => {
    const onBackToCanvas = vi.fn();
    render(
      <ShotProductionOverview
        projectId="project-a"
        storyboards={[
          shot({ id: "shot-002", index: 2 }),
          shot({ id: "shot-001", index: 1, shotAudioBindings: [voiceBinding("shot-001") as never] }),
        ]}
        jobs={[]}
        currentShotSlots={[slotFor("shot-001")]}
        onBackToCanvas={onBackToCanvas}
      />,
    );

    expect(screen.getByText("2 个分镜 · 1 个视频 · 0 个画面 · 1 个旁白配音")).toBeTruthy();
    expect(screen.getByRole("button", { name: /返回节点图/ })).toBeTruthy();
    // 默认选中 S01:视频已生成 + 旁白配音音频行;镜号横滑条默认收起,镜号按钮在头部
    expect(screen.getAllByText("S01").length).toBeGreaterThan(0);
    expect(screen.getByText("单镜视频已生成")).toBeTruthy();
    expect(document.querySelector("video")?.getAttribute("src")).toContain("project-file://");
    const videoFrame = document.querySelector("[data-shot-video]")?.parentElement;
    expect(videoFrame?.getAttribute("class")).toContain("h-64");
    expect(videoFrame?.getAttribute("class")).toContain("lg:h-[max(24rem,calc(100vh-22rem))]");
    // 声音三卡(配音/音效/BGM)默认收起:试听器不进 DOM;点「试听」才逐条可听
    expect(document.querySelector("audio")).toBeNull();
    expect(document.querySelector('[data-shot-sound-card="voice"]')!.textContent).toContain("1 条");
    expect(document.querySelector('[data-shot-sound-card="sfx"]')!.textContent).toContain("本镜无");
    expect(document.querySelector('[data-shot-sound-card="bgm"]')).toBeTruthy();
    const soundCards = Array.from(document.querySelectorAll("[data-shot-sound-card]"));
    expect(soundCards.map((card) => card.getAttribute("data-shot-sound-card"))).toEqual([
      "voice",
      "sfx",
      "bgm",
    ]);
    fireEvent.click(document.querySelector('[data-shot-audio-toggle="voice"]')!);
    expect(document.querySelector("audio")).toBeTruthy();
    expect(screen.getAllByText("旁白配音").length).toBeGreaterThan(1);
    // 键盘可达:试听按钮同为裸 button,必须自带焦点环
    expect(document.querySelector('[data-shot-audio-toggle="voice"]')!.getAttribute("class")).toContain("focus-visible:ring");
    expect(document.querySelector("[data-shot-chip-strip]")).toBeNull();
    const toggle = document.querySelector("[data-shot-strip-toggle]")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-controls")).toBe("shot-strip");
    expect(toggle.getAttribute("aria-label")).toContain("展开镜号横滑条");

    fireEvent.click(screen.getByRole("button", { name: /返回节点图/ }));
    expect(onBackToCanvas).toHaveBeenCalledOnce();
  });

  it("expands the horizontal shot strip from the shot-number toggle and collapses on pick", () => {
    render(
      <ShotProductionOverview
        projectId="project-a"
        storyboards={[shot({ id: "shot-001", index: 1 }), shot({ id: "shot-002", index: 2, videoDesc: "赵四俯身指向老苦力。" })]}
        jobs={[]}
        currentShotSlots={[]}
      />,
    );

    expect(document.querySelector("[data-shot-chip-strip]")).toBeNull();
    const toggle = document.querySelector("[data-shot-strip-toggle]")!;
    fireEvent.click(toggle);
    const strip = document.querySelector("[data-shot-chip-strip]")!;
    expect(strip.getAttribute("class")).toContain("overflow-x-auto");
    // 键盘可达:裸 chip 必须自带焦点环(仓内无全局 focus-visible 样式)
    expect(document.querySelector('[data-shot-chip="shot-001"]')!.getAttribute("class")).toContain("focus-visible:ring");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.getAttribute("aria-label")).toContain("收起镜号横滑条");
    expect(document.querySelector('[data-shot-chip="shot-001"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector('[data-shot-chip="shot-002"]')).toBeTruthy();

    // 点选其他镜:详情切换 + 横滑条收起
    fireEvent.click(document.querySelector('[data-shot-chip="shot-002"]')!);
    expect(screen.getByText("赵四俯身指向老苦力。")).toBeTruthy();
    expect(document.querySelector("[data-shot-chip-strip]")).toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    // 再次点击镜号按钮可重新展开,且新选中镜处于按下态
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector('[data-shot-chip="shot-002"]')!.getAttribute("aria-pressed")).toBe("true");

    // 点选当前镜同样收起横滑条
    fireEvent.click(document.querySelector('[data-shot-chip="shot-002"]')!);
    expect(document.querySelector("[data-shot-chip-strip]")).toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("collapses the audio panel again when switching to another shot", () => {
    render(
      <ShotProductionOverview
        projectId="project-a"
        storyboards={[
          shot({ id: "shot-001", index: 1, shotAudioBindings: [voiceBinding("shot-001") as never] }),
          shot({ id: "shot-002", index: 2, shotAudioBindings: [voiceBinding("shot-002") as never] }),
        ]}
        jobs={[]}
        currentShotSlots={[]}
      />,
    );

    fireEvent.click(document.querySelector('[data-shot-audio-toggle="voice"]')!);
    expect(document.querySelectorAll("audio").length).toBe(1);

    // 经横滑条切到 S02:试听卡自动收起,条数跟着新镜走
    fireEvent.click(document.querySelector("[data-shot-strip-toggle]")!);
    fireEvent.click(document.querySelector('[data-shot-chip="shot-002"]')!);
    expect(document.querySelector("audio")).toBeNull();
    expect(document.querySelector('[data-shot-sound-card="voice"]')!.textContent).toContain("1 条");
  });

  it("marks running and failed shots on the chip strip via job status", () => {
    const runningSlot = {
      ...slotFor("shot-001"),
      outputPath: undefined,
      job: { ...slotFor("shot-001").job, status: "running" as const, progress: 0.4 },
    };
    render(
      <ShotProductionOverview
        projectId="project-a"
        storyboards={[shot({ id: "shot-001", index: 1 })]}
        jobs={[runningSlot.job]}
        currentShotSlots={[]}
      />,
    );
    expect(screen.getAllByText(/渲染中 40%/).length).toBeGreaterThan(0);
    expect(document.querySelector('[data-shot-video-status="running"]')).toBeTruthy();
  });

  it("keeps failed jobs visible in the shot status", () => {
    const failedSlot = slotFor("shot-001");
    const failedJob = {
      ...failedSlot.job,
      status: "failed" as const,
      progress: 0,
    };
    render(
      <ShotProductionOverview
        projectId="project-a"
        storyboards={[shot({ id: "shot-001", index: 1 })]}
        jobs={[failedJob]}
        currentShotSlots={[]}
      />,
    );
    expect(screen.getByText("渲染失败")).toBeTruthy();
    expect(document.querySelector('[data-shot-video-status="failed"]')).toBeTruthy();
  });

  it("falls back to the latest succeeded job as a clearly-labeled stale video", () => {
    const base = makeCurrentSlot();
    const staleJob = { ...base.job, target: { ...base.job.target, shotRevision: 1 } };
    render(
      <ShotProductionOverview
        projectId="project-a"
        storyboards={[shot({ id: "shot-001", index: 1, outputVersion: 3 })]}
        jobs={[staleJob]}
        currentShotSlots={[]}
      />,
    );
    expect(screen.getByText(/旧版单镜视频\(第 1 版产物\)/)).toBeTruthy();
    expect(document.querySelector("video")?.getAttribute("src")).toContain("project-file://");
    expect(screen.getByText("1 个分镜 · 0 个视频 · 1 个旧版可看 · 0 个画面 · 0 个旁白配音")).toBeTruthy();
    expect(document.querySelector('[data-shot-video-status="stale"]')).toBeTruthy();
  });

  it("renders the empty state without chips", () => {
    render(<ShotProductionOverview projectId="project-a" storyboards={[]} jobs={[]} currentShotSlots={[]} />);
    expect(screen.getByText("尚无分镜,请先生成分镜表")).toBeTruthy();
    expect(document.querySelector("[data-shot-chip-strip]")).toBeNull();
    expect(document.querySelector("[data-shot-strip-toggle]")).toBeNull();
  });

  describe("重生成视频(H3)按钮(1209 AC66:带与批量出片同一个扩写开关)", () => {
    beforeEach(() => {
      runShotVideoMock.mockReset();
      runShotVideoMock.mockResolvedValue(undefined);
    });

    /** 一个有首帧的镜头,返回「重生成视频(H3)」按钮。 */
    function renderImageShot(): HTMLButtonElement {
      render(
        <ShotProductionOverview
          projectId="project-a"
          storyboards={[shot({ id: "shot-001", index: 1, mediaRef: { kind: "image", path: "p1" } })]}
          jobs={[]}
          currentShotSlots={[]}
        />,
      );
      return document.querySelector("[data-shot-h3-regen]") as HTMLButtonElement;
    }

    it("开关不动(缺省开):点击时把 promptExtend=true 传给单镜函数", () => {
      useStoryboardH3VideoHostStore.getState().setPromptExtend(true);
      const button = renderImageShot();
      fireEvent.click(button);
      expect(runShotVideoMock).toHaveBeenCalledTimes(1);
      expect(runShotVideoMock.mock.calls[0]?.[0]).toMatchObject({ id: "shot-001" });
      expect(runShotVideoMock.mock.calls[0]?.[1]).toEqual({ tier: "960p", promptExtend: true });
    });

    it("在画布「更多」菜单里拨关后:按钮读到同一个值(promptExtend=false)", () => {
      useStoryboardH3VideoHostStore.getState().setPromptExtend(false);
      const button = renderImageShot();
      fireEvent.click(button);
      expect(runShotVideoMock).toHaveBeenCalledTimes(1);
      expect(runShotVideoMock.mock.calls[0]?.[1]).toEqual({ tier: "960p", promptExtend: false });
    });

    it("扩写稿是空的(1210):按钮报「这一镜没有出片、怎么办」那句并多停一会儿;不说「H3 重生成失败」;报完按钮恢复可点", async () => {
      const errorSpy = vi.spyOn(toast, "error").mockReturnValue("" as never);
      try {
        runShotVideoMock.mockRejectedValue(new PeEmptyDraftPausedError());
        const button = renderImageShot();
        fireEvent.click(button);
        await waitFor(() => { expect(errorSpy).toHaveBeenCalledTimes(1); });
        expect(errorSpy).toHaveBeenCalledWith(pePausedSingleToastMessage(1), { duration: PE_NOTICE_TOAST_DURATION_MS });
        expect(String(errorSpy.mock.calls[0]?.[0])).not.toContain("重生成失败");
        await waitFor(() => { expect(button.disabled).toBe(false); });
      } finally {
        errorSpy.mockRestore();
      }
    });

    it("别的错误照旧:「S01 H3 重生成失败:原因」,只传一句话(停留时长不动)", async () => {
      const errorSpy = vi.spyOn(toast, "error").mockReturnValue("" as never);
      try {
        runShotVideoMock.mockRejectedValue(new Error("引擎拒绝工作流"));
        const button = renderImageShot();
        fireEvent.click(button);
        await waitFor(() => { expect(errorSpy).toHaveBeenCalledTimes(1); });
        expect(errorSpy).toHaveBeenCalledWith("S01 H3 重生成失败:引擎拒绝工作流");
      } finally {
        errorSpy.mockRestore();
      }
    });

    it("悬停说明写明扩写是开还是关、开关在哪;开时带「多等约三到五分钟」,关时不带", () => {
      useStoryboardH3VideoHostStore.getState().setPromptExtend(true);
      const onTitle = renderImageShot().title;
      expect(onTitle).toContain("出视频前扩写提示词:开");
      expect(onTitle).toContain("多等约三到五分钟");
      expect(onTitle).toContain("单镜视频生产");
      expect(onTitle).toContain("「更多」菜单");
      cleanup();
      useStoryboardH3VideoHostStore.getState().setPromptExtend(false);
      const offTitle = renderImageShot().title;
      expect(offTitle).toContain("出视频前扩写提示词:关");
      expect(offTitle).not.toContain("多等约三到五分钟");
      expect(offTitle).toContain("单镜视频生产");
      expect(offTitle).toContain("「更多」菜单");
    });

    it("视频镜(重掷)的悬停说明同样写明扩写开关的状态", () => {
      useStoryboardH3VideoHostStore.getState().setPromptExtend(true);
      render(
        <ShotProductionOverview
          projectId="project-a"
          storyboards={[shot({ id: "shot-001", index: 1, mediaRef: { kind: "video", path: "v1" } })]}
          jobs={[]}
          currentShotSlots={[]}
        />,
      );
      expect((document.querySelector("[data-shot-h3-regen]") as HTMLButtonElement).title).toContain("出视频前扩写提示词:开");
    });

    it("悬停说明里的用时是三采两段配方在真实镜头上量到的数,不再是旧单段线的「18-21 分钟」", () => {
      const title = renderImageShot().title;
      expect(title).toContain("扩写关约 7~11 分钟");
      expect(title).toContain("扩写开约 10~16 分钟");
      expect(title).not.toContain("18-21");
    });

    it("超过 15 秒的镜头:悬停说明写明按缺省走分段线、分段线也扩写(出片前整镜扩写一次),不报三采两段的用时", () => {
      useStoryboardH3VideoHostStore.getState().setPromptExtend(true);
      render(
        <ShotProductionOverview
          projectId="project-a"
          storyboards={[shot({ id: "shot-long", index: 2, mediaRef: { kind: "image", path: "p2" }, durationTarget: 20 })]}
          jobs={[]}
          currentShotSlots={[]}
        />,
      );
      const title = (document.querySelector("[data-shot-h3-regen]") as HTMLButtonElement).title;
      expect(title).toContain("超过 15 秒");
      expect(title).toContain("分段线");
      expect(title).toContain("出视频前扩写提示词:开(分段线出片前整镜扩写一次");
      expect(title).not.toContain("不扩写");
      expect(title).not.toContain("多等约三到五分钟"); // 那是三采两段的数
      expect(title).not.toContain("扩写关约 7~11 分钟");
    });

    it("超过 15 秒的镜头·扩写关:悬停说明写明按缺省走分段线、扩写关,不带整镜扩写的用时", () => {
      useStoryboardH3VideoHostStore.getState().setPromptExtend(false);
      render(
        <ShotProductionOverview
          projectId="project-a"
          storyboards={[shot({ id: "shot-long", index: 2, mediaRef: { kind: "image", path: "p2" }, durationTarget: 20 })]}
          jobs={[]}
          currentShotSlots={[]}
        />,
      );
      const title = (document.querySelector("[data-shot-h3-regen]") as HTMLButtonElement).title;
      expect(title).toContain("超过 15 秒");
      expect(title).toContain("出视频前扩写提示词:关");
      expect(title).not.toContain("整镜扩写");
    });
  });
});
