// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImagePreviewModal, VideoPreviewModal } from "./media-preview-modal";
import { PreviewPanel } from "@/components/PreviewPanel";
import { usePreviewStore } from "@/stores/playback/preview-store";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

describe("media preview modals", () => {
  it("keeps the resolution badge in toolbar flow beside the zoom controls", async () => {
    const previousProbe = window.imageProbe;
    window.imageProbe = { size: vi.fn().mockResolvedValue({ width: 1920, height: 1080 }) };
    try {
      render(<ImagePreviewModal imageUrl="local-image://wp1-toolbar.png" isOpen onClose={vi.fn()} />);
      const badge = await screen.findByText("1920×1080");
      expect(badge.className).toContain("static");
      expect(badge.className).toContain("bg-transparent");
      expect(badge.className).not.toContain("absolute");
      fireEvent.click(screen.getByRole("button", { name: "放大" }));
      expect((screen.getByRole("button", { name: "缩小" }) as HTMLButtonElement).disabled).toBe(false);
    } finally {
      window.imageProbe = previousProbe;
    }
  });

  it("closes an open image preview with Escape and restores body scrolling", () => {
    const onClose = vi.fn();
    render(
      <ImagePreviewModal
        imageUrl="https://example.test/preview.png"
        isOpen
        onClose={onClose}
      />,
    );

    expect(screen.getByAltText("预览图片").getAttribute("src")).toBe(
      "https://example.test/preview.png",
    );
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();

    cleanup();
    expect(document.body.style.overflow).toBe("");
  });

  it("multi-image group: both prev/next navigation controls are present for page turning", () => {
    const onClose = vi.fn();
    render(
      <ImagePreviewModal
        imageUrl="https://example.test/1.png"
        imageUrls={["https://example.test/1.png", "https://example.test/2.png"]}
        initialIndex={1}
        isOpen
        onClose={onClose}
      />,
    );

    expect(screen.getByLabelText("上一张")).toBeTruthy();
    expect(screen.getByLabelText("下一张")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("上一张"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("replaces a broken slide with an error and keeps navigation available", () => {
    render(
      <ImagePreviewModal
        imageUrl="https://example.test/missing.png"
        imageUrls={["https://example.test/missing.png", "https://example.test/valid.png"]}
        isOpen
        onClose={vi.fn()}
      />,
    );
    fireEvent.error(screen.getByAltText("预览图片"));
    expect(screen.queryByAltText("预览图片")).toBeNull();
    expect(screen.getByText("图片加载失败")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "下一张" }));
    expect(screen.queryByText("图片加载失败")).toBeNull();
    expect(screen.getByAltText("预览图片").getAttribute("src")).toBe("https://example.test/valid.png");
  });

  it("受控翻页回路(09-03 根修):点下一张后索引回写,上一张按钮解除禁用", () => {
    render(
      <ImagePreviewModal
        imageUrl="https://example.test/1.png"
        imageUrls={["https://example.test/1.png", "https://example.test/2.png", "https://example.test/3.png"]}
        initialIndex={0}
        isOpen
        onClose={vi.fn()}
      />,
    );
    // 初始第一张:上一张禁用、下一张可用
    expect((screen.getByLabelText("上一张") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("下一张") as HTMLButtonElement).disabled).toBe(false);
    // 翻到中间张:上一张/下一张都必须可用(受控 index 缺回路时会全体禁用)
    fireEvent.click(screen.getByLabelText("下一张"));
    expect((screen.getByLabelText("上一张") as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByLabelText("下一张") as HTMLButtonElement).disabled).toBe(false);
  });

  it("Radix 模态锁穿透:从 Radix Dialog 内打开时容器显式恢复 pointer-events(09-03)", () => {
    // 复现 Radix modal 行为:body 被置 pointer-events:none(只恢复自身内容树),
    // Lightbox portal 在 body 下不在该树内——容器必须显式 auto,否则
    // 放大/缩小/关闭按钮可见但点不动(生成记录弹窗内看大图实锤)。
    document.body.style.pointerEvents = "none";
    try {
      render(
        <ImagePreviewModal
          imageUrl="https://example.test/preview.png"
          isOpen
          onClose={vi.fn()}
        />,
      );
      // 10-25 换件:YARL → 自研灯箱(data-image-preview-lightbox),同款守卫语义
      const lightboxContainer = document.querySelector("[data-image-preview-lightbox]") as HTMLElement | null;
      expect(lightboxContainer).toBeTruthy();
      expect(lightboxContainer!.style.pointerEvents).toBe("auto");
    } finally {
      document.body.style.pointerEvents = "";
    }
  });

  // 1121 X 失效终局根修:顶部窗口拖拽区(.project-chrome/.freedom-drag-strip,
  // -webkit-app-region:drag)不看 z-index,灯箱工具栏(top-3)恰压其上——真鼠标
  // 点击被 macOS 当窗口拖拽吃掉(仅 Electron 真手指可复现,CDP/裸 Chromium 免疫)。
  // 灯箱根必须显式 no-drag,否则工具栏四钮(像素角标/缩小/放大/关闭)在窗口顶带恒死。
  it("窗口拖拽区免疫:灯箱根显式 -webkit-app-region:no-drag(真鼠标 X 可点)", () => {
    render(
      <ImagePreviewModal
        imageUrl="https://example.test/preview.png"
        isOpen
        onClose={vi.fn()}
      />,
    );
    const lightboxContainer = document.querySelector("[data-image-preview-lightbox]") as HTMLElement | null;
    expect(lightboxContainer).toBeTruthy();
    // jsdom 的 CSSStyleDeclaration 类型缺 Electron 专有属性,断言走运行时取值
    const region = (lightboxContainer!.style as CSSStyleDeclaration & { WebkitAppRegion?: string }).WebkitAppRegion;
    expect(region).toBe("no-drag");
  });

  it("renders and closes the video preview through its close control", () => {
    const onClose = vi.fn();
    const { container } = render(
      <VideoPreviewModal
        videoUrl="https://example.test/preview.mp4"
        isOpen
        onClose={onClose}
      />,
    );

    expect(container.querySelector("video")?.getAttribute("src")).toBe(
      "https://example.test/preview.mp4",
    );
    fireEvent.click(container.querySelector("button")!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("不带截帧动作时不渲染操作条(既有消费方零变化)", () => {
    const { container } = render(
      <VideoPreviewModal videoUrl="https://example.test/preview.mp4" isOpen onClose={vi.fn()} />,
    );
    expect(container.querySelector("[data-video-keyframe-actions]")).toBeNull();
  });
});

describe("PreviewPanel playlist lifecycle", () => {
  afterEach(() => {
    usePreviewStore.setState(usePreviewStore.getInitialState());
    vi.restoreAllMocks();
  });

  it("reattaches ended after an image replaces the video node without changing playlist length", () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const items = [{ type: "video" as const, url: "https://example.test/one.mp4" }, { type: "video" as const, url: "https://example.test/two.mp4" }];
    usePreviewStore.getState().setPlaylist(items);
    const { container } = render(<PreviewPanel />);
    const firstVideo = container.querySelector("video")!;
    act(() => usePreviewStore.setState({ previewItem: { type: "image", url: "https://example.test/still.png" } }));
    const image = screen.getByAltText("Preview");
    const imageHost = image.parentElement;
    act(() => usePreviewStore.setState({ previewItem: items[0] }));
    const nextVideo = container.querySelector("video")!;
    expect(nextVideo).not.toBe(firstVideo);
    fireEvent.ended(nextVideo);
    expect(usePreviewStore.getState().previewItem).toBe(items[1]);
    expect(imageHost?.className).toContain("inline-block");
    expect(imageHost?.classList.contains("w-full")).toBe(false);
  });
});

describe("VideoPreviewModal 截帧动作(09-15 P1a)", () => {
  it("存为关键帧上报当前播放时刻;自动抽帧上报 3/5/9 档", () => {
    const onSaveCurrentFrame = vi.fn();
    const onAutoSample = vi.fn();
    const { container } = render(
      <VideoPreviewModal
        videoUrl="https://example.test/preview.mp4"
        isOpen
        onClose={vi.fn()}
        keyframeActions={{ onSaveCurrentFrame, onAutoSample }}
      />,
    );
    const video = container.querySelector("[data-video-preview-player]") as HTMLVideoElement;
    video.currentTime = 3.25;
    fireEvent.click(screen.getByText("存为关键帧"));
    expect(onSaveCurrentFrame).toHaveBeenCalledWith(3.25);

    fireEvent.click(screen.getByText("3 帧"));
    expect(onAutoSample).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByText("9 帧"));
    expect(onAutoSample).toHaveBeenCalledWith(9);
  });

  it("禁用原因→两动作禁用+tooltip;busy→禁用+抽帧中文案", () => {
    const { rerender } = render(
      <VideoPreviewModal
        videoUrl="https://example.test/preview.mp4"
        isOpen
        onClose={vi.fn()}
        keyframeActions={{
          onSaveCurrentFrame: vi.fn(),
          onAutoSample: vi.fn(),
          disabledReason: "当前视频不在项目内,无法抽帧",
        }}
      />,
    );
    const saveButton = screen.getByText("存为关键帧") as HTMLButtonElement;
    expect(saveButton.disabled).toBe(true);
    expect(saveButton.title).toContain("不在项目内");
    expect((screen.getByText("5 帧") as HTMLButtonElement).disabled).toBe(true);

    rerender(
      <VideoPreviewModal
        videoUrl="https://example.test/preview.mp4"
        isOpen
        onClose={vi.fn()}
        keyframeActions={{ onSaveCurrentFrame: vi.fn(), onAutoSample: vi.fn(), busy: true }}
      />,
    );
    const busyButton = screen.getByText("抽帧中…") as HTMLButtonElement;
    expect(busyButton.disabled).toBe(true);
    expect((screen.getByText("5 帧") as HTMLButtonElement).disabled).toBe(true);
  });
});
