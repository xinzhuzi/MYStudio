// @vitest-environment jsdom
// Layout 首屏挂球回归锁(09-14「全程可见」裁定):未进项目的 Dashboard 分支
// 与项目内三分支同挂 AppOrb——球由此覆盖全应用所有视图。Dashboard/TabBar 打桩
// (本测试只锁分支结构与球的挂载,不锁业务面板),AppOrb 走真实组件(端到端)。

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Layout } from "./Layout";
import { useMediaPanelStore } from "@/stores/navigation/media-panel-store";
import { useWorkflowStageStore } from "@/stores/studio/workflow-stage-store";
import { getProjectWorkspaceLabel } from "./ProjectHeader";

const { skillsProps } = vi.hoisted(() => ({ skillsProps: vi.fn() }));

vi.mock("./TabBar", () => ({
  TabBar: () => <div data-testid="tab-bar-stub" />,
}));
vi.mock("./Dashboard", () => ({
  Dashboard: () => <div data-testid="dashboard-stub" />,
}));
vi.mock("@/components/panels/studio", () => ({ StudioView: () => <div>工作流面板</div> }));
vi.mock("@/components/panels/assets", () => ({ AssetsView: () => <input aria-label="资产筛选" /> }));
vi.mock("@/components/panels/skills", () => ({ SkillsView: (props: Record<string, unknown>) => { skillsProps(props); return <input aria-label="技能草稿" />; } }));
vi.mock("@/components/panels/overview", () => ({ OverviewPanel: () => <div>项目概览</div> }));
vi.mock("@/components/panels/comfyui", () => ({ ComfyWorkspace: () => <div>大模型画布</div> }));
vi.mock("@/components/panels/director", () => ({ DirectorView: () => <div>导演面板</div> }));
vi.mock("./PreviewPanel", () => ({ PreviewPanel: () => <div>预览面板</div> }));
vi.mock("./RightPanel", () => ({ RightPanel: () => <div>属性面板</div> }));
vi.mock("./SimpleTimeline", () => ({ SimpleTimeline: () => <div>时间线面板</div> }));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  useWorkflowStageStore.setState({ activeProjectId: undefined, workflowStage: undefined });
  useMediaPanelStore.setState({
    activeTab: "dashboard",
    inProject: false,
    navigationBackStack: [],
    navigationForwardStack: [],
  });
});

describe("Layout panel lifetime", () => {
  it("preserves assets and skills instances across regular and immersive tabs", async () => {
    useMediaPanelStore.setState({ activeTab: "assets", inProject: true });
    render(<Layout />);
    const assets = await screen.findByRole("textbox", { name: "资产筛选" });
    fireEvent.change(assets, { target: { value: "未提交筛选" } });
    act(() => useMediaPanelStore.setState({ activeTab: "skills" }));
    const skills = await screen.findByRole("textbox", { name: "技能草稿" });
    fireEvent.change(skills, { target: { value: "未提交技能" } });
    expect(skillsProps.mock.lastCall?.[0].onToggleSidebar).toBeUndefined();
    act(() => useMediaPanelStore.setState({ activeTab: "overview" }));
    await screen.findByText("项目概览");
    act(() => useMediaPanelStore.setState({ activeTab: "freedom" }));
    await screen.findByText("大模型画布");
    act(() => useMediaPanelStore.setState({ activeTab: "director" }));
    await screen.findByText("导演面板");
    expect(screen.getByText("预览面板").closest(".studio-preview-frame")).toBeTruthy();
    expect(screen.getByText("时间线面板").closest(".studio-timeline-frame")).toBeTruthy();
    act(() => useMediaPanelStore.setState({ activeTab: "assets" }));
    expect(await screen.findByRole("textbox", { name: "资产筛选" })).toBe(assets);
    expect((assets as HTMLInputElement).value).toBe("未提交筛选");
    act(() => useMediaPanelStore.setState({ activeTab: "skills" }));
    expect(await screen.findByRole("textbox", { name: "技能草稿" })).toBe(skills);
    expect((skills as HTMLInputElement).value).toBe("未提交技能");
  });

  it("names the self media workspace", () => {
    expect(getProjectWorkspaceLabel("self-media", "script")).toBe("当前工作区：自媒体");
  });

  it("工作流画布阶段的沉浸判定读小店铺里的阶段(1214 起阶段位置不在大店铺里)", () => {
    // 画布阶段(storyboard / imageWorkflow):零应用 chrome,顶栏换成拖拽条
    useWorkflowStageStore.setState({ workflowStage: "storyboard" });
    useMediaPanelStore.setState({ activeTab: "studio", inProject: true });
    const first = render(<Layout />);
    expect(document.querySelector("[data-freedom-drag-strip]")).not.toBeNull();
    expect(screen.queryByTestId("tab-bar-stub")).toBeNull();
    first.unmount();
    // 内容阶段:常规 chrome 回来
    useWorkflowStageStore.setState({ workflowStage: "novel" });
    render(<Layout />);
    expect(document.querySelector("[data-freedom-drag-strip]")).toBeNull();
    expect(screen.getByTestId("tab-bar-stub")).not.toBeNull();
  });
});

describe("Layout 首屏挂球(09-14 全程可见)", () => {
  it("未进项目的 Dashboard 分支同挂悬浮球", async () => {
    useMediaPanelStore.setState({ activeTab: "dashboard", inProject: false });
    render(<Layout />);

    // 分支正确性:Dashboard 本体在场(而非项目内分支)
    expect(screen.getByTestId("dashboard-stub")).not.toBeNull();
    // 球在场(lazy 挂载,异步等真身;data 钩子与 aria 面孔来自 AppOrb)
    // 1014 门禁关账:eda5fde1(10-11 comfyui融合)把 chapter-pipeline /
    // chapter-pipeline-stale 拽进 orbs 懒加载模块图,VT(vite-node)下 chunk
    // 装载耗时破 findByRole 默认 1s 窗(bisect 665 commits 首坏=eda5fde1;
    // 探针实测 import 落定 ~2.8s、本用例球 ~1.1s 挂上,timeout 8s 即绿)——
    // 只放宽等待窗,断言零改。
    const orb = await screen.findByRole(
      "button",
      { name: /导航：/ },
      { timeout: 8000 },
    );
    expect(orb.getAttribute("data-workflow-orb")).not.toBeNull();
  });
});
