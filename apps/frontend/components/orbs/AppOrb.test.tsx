// @vitest-environment jsdom
// AppOrb(09-11 终局:球=全局模块 components/orbs,阶段仅工作流)测试:
// ①交互回归(经 AppOrb DOM 走 OrbShell 真实路径);
// ②分域矩阵:工作流=进度环+待推进+切换阶段(默认开);其他=Compass 中性面+无阶段内容;
// ③上下文默认展开与「导航」高亮;④阶段就地切换与手册门禁。

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AppOrb } from "./AppOrb";
import { snapToNearestEdge } from "./use-orb-position";
import { useMediaPanelStore } from "@/stores/navigation/media-panel-store";
import { useFreedomStore } from "@/stores/comfyui/freedom-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useWorkflowStageStore } from "@/stores/studio/workflow-stage-store";
import { toast } from "sonner";
import * as sidecar from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import { createMockComfyEngineClient } from "../panels/settings/comfy-engine/mock-comfy-engine-client";
import { resetComfyEngineAutoStartStateForTests } from "../panels/settings/comfy-engine/useComfyEngineSettings";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), info: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  delete (window as { remotionQueue?: unknown }).remotionQueue;
  useMediaPanelStore.setState({ activeTab: "studio" });
  useFreedomStore.getState().setActiveStudio("comfy");
  // 1214 E:阶段位置住按项目分键的小存储,不再在大店铺的 workflowConfig 里
  useWorkflowStageStore.setState({ workflowStage: "manuals" });
  useStudioStore.setState({
    mediaTasks: [],
    agentRuns: [],
    workflowConfig: {
      ...useStudioStore.getState().workflowConfig,
      visualManualId: undefined,
      directorManualId: undefined,
    },
  });
});

function seedOrbMediaTask(status = "running") {
  return {
    id: "task-orb-test",
    kind: "storyboardImage",
    status,
    targetId: "target-orb-test",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function getOrb() {
  return screen.getByRole("button", { name: /工作流进度|导航：/ });
}

function openPanel() {
  const orb = getOrb();
  fireEvent.pointerDown(orb, { clientX: 20, clientY: 20 });
  fireEvent.pointerUp(orb, { clientX: 21, clientY: 20 });
}

describe("AppOrb(交互回归,接棒原工作流球)", () => {
  it("球本体 data 钩子+active-stage(工作流视图)", () => {
    useMediaPanelStore.setState({ activeTab: "studio" });
    render(<AppOrb />);
    const orb = getOrb();
    expect(orb.getAttribute("data-workflow-orb")).not.toBeNull();
    expect(orb.getAttribute("data-workflow-active-stage")).toBe("manuals");
  });

  it("进度弧仅工作流渲染(09-11:阶段只工作流有)", () => {
    useMediaPanelStore.setState({ activeTab: "studio" });
    const { container } = render(<AppOrb />);
    expect(container.querySelectorAll("[data-orb-segment]").length).toBeGreaterThan(0);
    useMediaPanelStore.setState({ activeTab: "assets" });
    const { container: c2 } = render(<AppOrb />);
    expect(c2.querySelectorAll("[data-orb-segment]").length).toBe(0);
  });

  it("W1 回归:球内拖拽释放(pointerup+click 双到)不开面板", () => {
    render(<AppOrb />);
    const orb = getOrb();
    fireEvent.pointerDown(orb, { clientX: 20, clientY: 20 });
    fireEvent.pointerUp(orb, { clientX: 60, clientY: 70 });
    fireEvent.click(orb, { clientX: 60, clientY: 70 });
    expect(screen.queryByText(/待推进：/)).toBeNull();
  });

  it("W2 回归:面板开着时点球=收起(toggle)", async () => {
    render(<AppOrb />);
    const orb = getOrb();
    openPanel();
    expect(await screen.findByText(/待推进：/)).toBeTruthy();
    fireEvent.pointerDown(orb, { clientX: 25, clientY: 20 });
    fireEvent.pointerUp(orb, { clientX: 26, clientY: 20 });
    await waitFor(() => expect(screen.queryByText(/待推进：/)).toBeNull());
  });

  it("胶囊分域:工作流=阶段摘要;其他=当前模块名(09-11)", () => {
    useMediaPanelStore.setState({ activeTab: "studio" });
    const { container } = render(<AppOrb />);
    expect(
      container.querySelector("[data-orb-capsule]")?.textContent,
    ).toContain("/");
    useMediaPanelStore.setState({ activeTab: "assets" });
    const { container: c2 } = render(<AppOrb />);
    expect(c2.querySelector("[data-orb-capsule]")?.textContent).toContain("资产");
  });

  it("胶囊随球位左右翻:默认锚右下 → 胶囊挂左", () => {
    const { container } = render(<AppOrb />);
    expect(
      container.querySelector("[data-orb-capsule]")?.classList.contains("right-full"),
    ).toBe(true);
  });

  it("层序契约:球 z-40", () => {
    render(<AppOrb />);
    expect(getOrb().style.zIndex).toBe("40");
  });

  it("pointercancel 后标志位复位,下一次合成 click 不被误吞", async () => {
    render(<AppOrb />);
    const orb = getOrb();
    fireEvent.pointerDown(orb, { clientX: 20, clientY: 20 });
    fireEvent.pointerCancel(orb);
    fireEvent.click(orb);
    expect(await screen.findByText(/待推进：/)).toBeTruthy();
  });

  it("合成 click(无 pointer 事件)可开面板——smoke 脚本路径", async () => {
    render(<AppOrb />);
    fireEvent.click(getOrb());
    expect(await screen.findByText(/待推进：/)).toBeTruthy();
  });

  it("真实点击兜底:pointerup 被 drag 会话吞掉时,带坐标的 click 仍开面板", async () => {
    render(<AppOrb />);
    const orb = getOrb();
    fireEvent.pointerDown(orb, { clientX: 20, clientY: 20 });
    fireEvent.click(orb, { clientX: 22, clientY: 21 });
    expect(await screen.findByText(/待推进：/)).toBeTruthy();
  });

  it("拖拽后落在球内的 click(位移超阈值)不开面板", () => {
    render(<AppOrb />);
    const orb = getOrb();
    fireEvent.pointerDown(orb, { clientX: 20, clientY: 20 });
    fireEvent.click(orb, { clientX: 60, clientY: 70 });
    expect(screen.queryByText(/待推进：/)).toBeNull();
  });

  it("键盘 Enter 可开合面板", async () => {
    render(<AppOrb />);
    const orb = getOrb();
    fireEvent.keyDown(orb, { key: "Enter" });
    expect(await screen.findByText(/待推进：/)).toBeTruthy();
    fireEvent.keyDown(orb, { key: "Enter" });
    await waitFor(() =>
      expect(screen.queryByText(/待推进：/)).toBeNull(),
    );
  });

  it("挂载后延迟自愈过渡期视口(943→900 零 resize)", async () => {
    const realH = window.innerHeight;
    Object.defineProperty(window, "innerHeight", { value: 943, configurable: true });
    try {
      render(<AppOrb />);
      Object.defineProperty(window, "innerHeight", { value: 900, configurable: true });
      await waitFor(
        () => {
          const stored = JSON.parse(
            window.localStorage.getItem("mystudio.workflow-orb.position") ?? "null",
          );
          expect(stored?.y).toBeLessThanOrEqual(900 - 48 - 6);
        },
        { timeout: 3000 },
      );
    } finally {
      Object.defineProperty(window, "innerHeight", { value: realH, configurable: true });
    }
  });
});

describe("AppOrb(进画布预热·1214:切到画布阶段前先发起引擎检查)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetComfyEngineAutoStartStateForTests();
  });

  // 手册门禁按 withManuals 给;引擎用桩,记下查状态、拉起与切阶段各自的调用
  function stubEngine(withManuals: boolean) {
    useMediaPanelStore.setState({ activeTab: "studio" });
    useWorkflowStageStore.setState({ workflowStage: "manuals" });
    useStudioStore.setState({
      workflowConfig: {
        ...useStudioStore.getState().workflowConfig,
        visualManualId: withManuals ? "visual-1" : undefined,
        directorManualId: withManuals ? "director-1" : undefined,
      },
    });
    const base = createMockComfyEngineClient({
      initialStatus: { installed: true, state: "ready", port: 17123, serviceRunning: false },
    });
    const getEngineStatus = vi.fn(base.getEngineStatus);
    const startEngine = vi.fn(base.startEngine);
    vi.stubGlobal("comfyEngine", { ...base, getEngineStatus, startEngine });
    const remote = vi.spyOn(sidecar, "getRemoteEngine").mockResolvedValue({
      source: "managed", url: null, effective: "http://127.0.0.1:17123",
    });
    const setWorkflowConfig = vi.spyOn(useStudioStore.getState(), "setWorkflowConfig");
    return { getEngineStatus, startEngine, remote, setWorkflowConfig };
  }

  function clickStage(id: string) {
    const item = document.querySelector(`[data-orb-stage-item="${id}"]`) as HTMLElement | null;
    expect(item).toBeTruthy();
    fireEvent.click(item!);
  }

  it("切到分镜画布:引擎检查发生在切阶段之前,随后拉起一次", async () => {
    const { getEngineStatus, startEngine, remote, setWorkflowConfig } = stubEngine(true);
    render(<AppOrb />);
    openPanel();
    await waitFor(() => {
      expect(document.querySelector('[data-orb-stage-item="storyboard"]')).toBeTruthy();
    });
    clickStage("storyboard");
    expect(useWorkflowStageStore.getState().workflowStage).toBe("storyboard");
    expect(remote).toHaveBeenCalled();
    expect(getEngineStatus).toHaveBeenCalledBefore(setWorkflowConfig);
    await waitFor(() => expect(startEngine).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("手册门禁没过:拦下,不发起引擎检查", async () => {
    const { getEngineStatus, startEngine } = stubEngine(false);
    render(<AppOrb />);
    openPanel();
    await waitFor(() => {
      expect(document.querySelector('[data-orb-stage-item="storyboard"]')).toBeTruthy();
    });
    clickStage("storyboard");
    expect(toast.error).toHaveBeenCalled();
    expect(useWorkflowStageStore.getState().workflowStage).toBe("manuals");
    expect(getEngineStatus).not.toHaveBeenCalled();
    expect(startEngine).not.toHaveBeenCalled();
  });

  it("切到非画布阶段:照常切换,不发起引擎检查", async () => {
    const { getEngineStatus, startEngine } = stubEngine(true);
    render(<AppOrb />);
    openPanel();
    await waitFor(() => {
      expect(document.querySelector('[data-orb-stage-item="script"]')).toBeTruthy();
    });
    clickStage("script");
    expect(useWorkflowStageStore.getState().workflowStage).toBe("script");
    expect(getEngineStatus).not.toHaveBeenCalled();
    expect(startEngine).not.toHaveBeenCalled();
  });
});

describe("AppOrb(分域矩阵·09-11:阶段仅工作流)", () => {
  it("工作流:待推进恒显+切换阶段默认展开+导航收起;阶段就地切换", async () => {
    useMediaPanelStore.setState({ activeTab: "studio" });
    // 从别的阶段点回「手册」,才算验到就地切换(阶段位置在小店铺里)
    useWorkflowStageStore.setState({ workflowStage: "novel" });
    render(<AppOrb />);
    openPanel();
    expect(await screen.findByText(/待推进：/)).toBeTruthy();
    expect(screen.getByRole("group", { name: "切换阶段" })).toBeTruthy();
    expect(
      document.querySelectorAll("[data-orb-stage-item]").length,
    ).toBeGreaterThan(0);
    const activeStageOnOrb = () =>
      document.querySelector("[data-workflow-active-stage]")?.getAttribute("data-workflow-active-stage");
    expect(
      screen.getByRole("button", { name: /^导航$/ }).getAttribute("aria-expanded"),
    ).toBe("false");
    // 球面上显示的当前阶段读的也是小店铺
    expect(activeStageOnOrb()).toBe("novel");
    const item = document.querySelector('[data-orb-stage-item="manuals"]') as HTMLElement;
    fireEvent.click(item);
    expect(useWorkflowStageStore.getState().workflowStage).toBe("manuals");
    expect(useStudioStore.getState().workflowConfig).not.toHaveProperty("workflowStage");
    expect(activeStageOnOrb()).toBe("manuals");
    expect(useMediaPanelStore.getState().activeTab).toBe("studio");
  });

  it("手册门禁照旧:未选手册点后续阶段被阻(toast)", async () => {
    const { toast } = await import("sonner");
    useMediaPanelStore.setState({ activeTab: "studio" });
    render(<AppOrb />);
    openPanel();
    const item = await waitFor(() => {
      const el = document.querySelector('[data-orb-stage-item="script"]') as HTMLElement | null;
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.click(item);
    expect(toast.error).toHaveBeenCalled();
  });

  it("沉浸(大模型):「大模型」区默认展开(画布/配音室),阶段区在场但收起", async () => {
    useMediaPanelStore.setState({ activeTab: "freedom" });
    const { container } = render(<AppOrb />);
    openPanel();
    expect(await screen.findByRole("group", { name: "大模型" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /配音室/ })).toBeTruthy();
    // 模块隔离(09-11 裁定):工作流阶段区不出现在大模型视图
    expect(screen.queryByRole("button", { name: /^切换阶段$/ })).toBeNull();
    expect(screen.queryByText(/待推进：/)).toBeNull();
    expect(container.querySelectorAll("[data-orb-segment]").length).toBe(0);
    expect(container.querySelector("[data-orb-capsule]")?.textContent).toContain("大模型");
    expect(
      screen.getByRole("button", { name: /^导航$/ }).getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("其他视图(资产):「导航」默认展开+当前模块高亮;阶段/大模型区在场但收起", async () => {
    useMediaPanelStore.setState({ activeTab: "assets" });
    const { container } = render(<AppOrb />);
    openPanel();
    expect(await screen.findByRole("group", { name: "导航" })).toBeTruthy();
    expect(
      document.querySelectorAll("[data-orb-nav-view]").length,
    ).toBe(10);
    expect(
      document
        .querySelector('[data-orb-nav-view="assets"]')
        ?.classList.contains("bg-accent/60"),
    ).toBe(true);
    // 模块隔离(09-11):其他模块的状态区不在此视图出现
    expect(screen.queryByRole("button", { name: /^切换阶段$/ })).toBeNull();
    expect(
      document.querySelector('[data-orb-section="local-models"]'),
    ).toBeNull();
    expect(screen.queryByText(/待推进：/)).toBeNull();
    expect(container.querySelectorAll("[data-orb-segment]").length).toBe(0);
  });

  it("中转记录:「最近」记录跳转,一键回跳(studio→overview 后面板见工作流)", async () => {
    useMediaPanelStore.setState({ activeTab: "studio" });
    render(<AppOrb />);
    // 挂载后切走 → 离栈的 studio 入列
    useMediaPanelStore.setState({ activeTab: "overview" });
    // 等视图切换(含收面板效应)落定再开面板,规避机器速度竞态
    await waitFor(() =>
      expect(
        document.querySelector("[data-orb-capsule]")?.textContent,
      ).toContain("概览"),
    );
    openPanel();
    const recentHeader = await screen.findByRole("button", { name: /^最近$/ });
    fireEvent.click(recentHeader);
    const chip = await waitFor(() => {
      const el = document.querySelector('[data-orb-recent="studio"]') as HTMLElement | null;
      expect(el).toBeTruthy();
      return el!;
    });
    expect(chip.textContent).toContain("工作流");
    fireEvent.click(chip);
    expect(useMediaPanelStore.getState().activeTab).toBe("studio");
  });

  it("「最近」加载过滤:localStorage 未知 tab 键不入列(退役模块/脏数据兜底)", async () => {
    window.localStorage.setItem(
      "mystudio.orb.recent-tabs",
      JSON.stringify(["settings", "music", "bogus-tab", "assets"]),
    );
    useMediaPanelStore.setState({ activeTab: "studio" });
    render(<AppOrb />);
    openPanel();
    const recentHeader = await screen.findByRole("button", { name: /^最近$/ });
    fireEvent.click(recentHeader);
    await waitFor(() => {
      expect(document.querySelector('[data-orb-recent="settings"]')).toBeTruthy();
    });
    expect(document.querySelector('[data-orb-recent="music"]')).toBeNull();
    expect(document.querySelector('[data-orb-recent="bogus-tab"]')).toBeNull();
    expect(document.querySelector('[data-orb-recent="assets"]')).toBeTruthy();
  });

  it("视图切换即收面板(09-11:面板不跨视图滞留;smoke 胶囊锚依赖)", async () => {
    useMediaPanelStore.setState({ activeTab: "studio" });
    render(<AppOrb />);
    openPanel();
    expect(await screen.findByText(/待推进：/)).toBeTruthy();
    useMediaPanelStore.setState({ activeTab: "assets" });
    await waitFor(() =>
      expect(screen.queryByText(/待推进：/)).toBeNull(),
    );
  });

  it("「导航」10 视口含大模型,可跳转落 media-panel", async () => {
    useMediaPanelStore.setState({ activeTab: "assets" });
    render(<AppOrb />);
    openPanel();
    await screen.findByRole("group", { name: "导航" });
    expect(
      document.querySelector('[data-orb-nav-view="freedom"]')?.textContent,
    ).toContain("大模型");
    fireEvent.click(screen.getByRole("button", { name: /^概览$/ }));
    expect(useMediaPanelStore.getState().activeTab).toBe("overview");
  });

  it("「导航」不含分镜面板入口(08-23 唯一入口裁定)", async () => {
    useMediaPanelStore.setState({ activeTab: "assets" });
    render(<AppOrb />);
    openPanel();
    await screen.findByRole("group", { name: "导航" });
    const gotoText = Array.from(document.querySelectorAll("[data-orb-nav-view]"))
      .map((node) => node.textContent ?? "")
      .join(" ");
    expect(gotoText).not.toContain("分镜面板");
  });

  it("任务徽章(09-12 R1):有活跃任务时球面计数全域在场;无任务时零痕迹", async () => {
    useMediaPanelStore.setState({ activeTab: "assets" });
    const { container } = render(<AppOrb />);
    expect(container.querySelector("[data-orb-task-badge]")).toBeNull();
    act(() => {
      useStudioStore.setState({ mediaTasks: [seedOrbMediaTask()] } as never);
    });
    expect(container.querySelector("[data-orb-task-badge]")?.textContent).toBe("1");
    // 终态迁移→徽章闪动 key 重放(bumpTick),活跃清零→徽章消失
    act(() => {
      useStudioStore.setState({
        mediaTasks: [seedOrbMediaTask("success")],
      } as never);
    });
    expect(container.querySelector("[data-orb-task-badge]")).toBeNull();
    // recent 在面板分区内(开面板+展开才进 DOM)
    openPanel();
    fireEvent.click(await screen.findByRole("button", { name: /^任务$/ }));
    expect(document.querySelector("[data-orb-task-recent]")).toBeTruthy();
    expect(document.querySelector("[data-orb-task-recent]")?.textContent).toContain(
      "分镜图生成",
    );
  });

  it("任务分区(09-12 R2/R6):活跃条目可展开,点击跳转落工作流并收面板", async () => {
    useMediaPanelStore.setState({ activeTab: "assets" });
    useStudioStore.setState({ mediaTasks: [seedOrbMediaTask()] } as never);
    render(<AppOrb />);
    openPanel();
    fireEvent.click(await screen.findByRole("button", { name: /^任务$/ }));
    const jump = await waitFor(() => {
      const el = document.querySelector(
        '[data-orb-task-jump="media:task-orb-test"]',
      ) as HTMLElement | null;
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.click(jump);
    expect(useMediaPanelStore.getState().activeTab).toBe("studio");
  });

  it("任务分区空态不进 DOM(条件渲染契约;R1 零回归面)", async () => {
    useMediaPanelStore.setState({ activeTab: "assets" });
    render(<AppOrb />);
    openPanel();
    await screen.findByRole("group", { name: "导航" });
    expect(screen.queryByRole("button", { name: /^任务$/ })).toBeNull();
  });

  it("右键菜单(09-12 R1):壳两项+业务「打开设置」,点设置落设置视图", async () => {
    useMediaPanelStore.setState({ activeTab: "assets" });
    render(<AppOrb />);
    fireEvent.contextMenu(getOrb());
    await screen.findByRole("menu");
    expect(screen.getByRole("menuitem", { name: "回到默认位置" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "隐藏悬浮球" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "打开设置" }));
    expect(useMediaPanelStore.getState().activeTab).toBe("settings");
  });

  it("右键指针链不开面板(R3):button 2 的 down/up 不得开面板", () => {
    useMediaPanelStore.setState({ activeTab: "studio" });
    render(<AppOrb />);
    const orb = getOrb();
    fireEvent.pointerDown(orb, { button: 2, clientX: 20, clientY: 20 });
    fireEvent.pointerUp(orb, { button: 2, clientX: 20, clientY: 20 });
    fireEvent.contextMenu(orb);
    expect(screen.queryByText(/待推进：/)).toBeNull();
  });

  it("隐藏+唤回(09-12 R2/R4):右键隐藏→离场+持久化+toast 报键位;Ctrl+Shift+B 唤回", async () => {
    useMediaPanelStore.setState({ activeTab: "assets" });
    const { container } = render(<AppOrb />);
    fireEvent.contextMenu(getOrb());
    fireEvent.click(await screen.findByRole("menuitem", { name: "隐藏悬浮球" }));
    await waitFor(() =>
      expect(container.querySelector("[data-workflow-orb]")).toBeNull(),
    );
    expect(window.localStorage.getItem("mystudio.orb.hidden")).toBe("1");
    expect(vi.mocked(toast.info)).toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "b",
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
        }),
      );
    });
    expect(container.querySelector("[data-workflow-orb]")).toBeTruthy();
    expect(window.localStorage.getItem("mystudio.orb.hidden")).toBeNull();
  });

  it("重启保持隐藏(R4):预种 hidden=1 时不渲染球", () => {
    window.localStorage.setItem("mystudio.orb.hidden", "1");
    const { container } = render(<AppOrb />);
    expect(container.querySelector("[data-workflow-orb]")).toBeNull();
  });
});

describe("snapToNearestEdge", () => {
  const VW = 1440, VH = 900;
  it("贴左:靠近左缘吸附 x=6 且 y 保留(界内)", () => {
    const r = snapToNearestEdge(30, 400, VW, VH);
    expect(r.x).toBe(6);
    expect(r.y).toBe(400);
  });
  it("贴右:靠近右缘吸附 x=vw-48-6", () => {
    const r = snapToNearestEdge(1380, 400, VW, VH);
    expect(r.x).toBe(VW - 48 - 6);
  });
  it("贴底:靠近底缘吸附 y=vh-48-6", () => {
    const r = snapToNearestEdge(700, 860, VW, VH);
    expect(r.y).toBe(VH - 48 - 6);
  });
});
