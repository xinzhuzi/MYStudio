// @vitest-environment jsdom
// 12-18 WP4:WorkbenchTab 的两个 video-use 下拉从原生 select 换成 ui/Select(Radix),装机冒烟
// 「确认后应用」的页面驱动同步改写(video-workflow-smoke.mjs buildApplyAcceptedExpression)。
// 本件在 jsdom 里用真 Radix、按真页面的调度(不包 act)跑生成出来的整段表达式:
// 证明新驱动选得中、且三处失败都抛错终止。未覆盖的只剩真机差异(焦点 / 布局),留打包期装机冒烟验证。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import React from "react";
import { buildApplyAcceptedExpression } from "./video-workflow-smoke.mjs";
import { WorkbenchSelectField } from "../../frontend/components/panels/studio/workbench-select-field";

// 该模块在 import 期用字面量 new URL(..., import.meta.url) 读模板文件,经 Vite 转换后在 jsdom
// 环境必然报「The URL must be of scheme file」;与页面驱动无关,这里只挡住它的加载。
vi.mock("../shared/studio-workflow-store.mjs", () => ({
  resolveStoreBase: vi.fn(),
  copyStudioWorkflowStoreDir: vi.fn(),
  readStudioWorkflowStore: vi.fn(),
}));

const MODE_OPTIONS = [
  { value: "editable-edl", label: "editable-edl（默认）" },
  { value: "flat-shot-mp4", label: "flat-shot-mp4（高级）" },
];
const POLICY_OPTIONS = [
  { value: "current-ready", label: "仅使用当前未过期分镜（默认）" },
  { value: "reuse-existing", label: "复用已有分镜（跳过付费重生成，仍需确认）" },
];

/** 复刻装机冒烟到下拉为止的页面链路;下拉本身用真 WorkbenchSelectField(Radix)。 */
function WorkbenchFixture({ variant }) {
  const [mode, setMode] = React.useState("editable-edl");
  const [policy, setPolicy] = React.useState("current-ready");
  return React.createElement(
    React.Fragment,
    null,
    React.createElement("div", { className: "dashboard-project-card" }, "隔离项目 smoke"),
    React.createElement("button", { type: "button" }, "MY 工作流"),
    React.createElement("div", { "data-workflow-orb": true }),
    React.createElement("div", { "data-orb-stage-item": true }, "视频工作台"),
    React.createElement(
      "section",
      {
        "data-video-use-preview": true,
        "data-video-use-status": "idle",
        "data-video-use-mode": mode,
        "data-video-use-storyboard-source-policy": policy,
      },
      React.createElement(WorkbenchSelectField, {
        ariaLabel: "交接模式",
        value: mode,
        onValueChange: setMode,
        options: MODE_OPTIONS,
        dataAttributes: { "data-video-use-mode-select": true },
      }),
      variant !== "no-trigger"
        ? React.createElement(WorkbenchSelectField, {
            ariaLabel: "分镜来源",
            value: policy,
            onValueChange: variant === "not-effective" ? () => undefined : setPolicy,
            options: variant === "no-option" ? POLICY_OPTIONS.slice(0, 1) : POLICY_OPTIONS,
            dataAttributes: { "data-video-use-storyboard-source-policy-select": true },
          })
        : null,
    ),
  );
}

/**
 * 在页面作用域里执行生成出的整段表达式,返回「成功值 / 拒绝原因」。
 * vitest 的 jsdom 环境把全局 window 与 document.defaultView 都改指 globalThis 本身(真页面里
 * window 即全局),而 MouseEvent 的 view 成员必须是真 Window;这里从 Document 原型的取值器取出
 * 被 vitest 盖掉的 jsdom 真 window,以形参注入,表达式内 window 的取值与真页面一致。
 * 不包 act:act 会改变 React 副作用的落盘时机,和真页面不一致。
 */
async function runExpression() {
  const expression = buildApplyAcceptedExpression({
    projectId: "project-a",
    projectName: "隔离项目",
    chapterId: "chapter-001",
    revision: 2,
    reviewer: "smoke",
    timeoutMs: 400,
    mode: "flat-shot-mp4",
    storyboardSourcePolicy: "reuse-existing",
  });
  const pageWindow = Object.getOwnPropertyDescriptor(Document.prototype, "defaultView").get.call(document);
  const run = new Function("window", `return ${expression};`);
  globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    const value = await run(pageWindow);
    return { resolved: value };
  } catch (error) {
    return { rejected: error instanceof Error ? error.message : String(error) };
  }
}

describe("12-18 WP4 video-workflow-smoke:ui/Select(Radix) 页面驱动", () => {
  beforeEach(() => {
    // Chromium 原生、jsdom 29 缺:展开后的焦点管理要调 scrollIntoView
    Element.prototype.scrollIntoView ??= () => undefined;
  });
  afterEach(cleanup);

  it("按探针锚展开、按契约值选中并读到生效值,之后才继续往后走", async () => {
    const view = render(React.createElement(WorkbenchFixture, { variant: "ok" }));
    const outcome = await runExpression();
    // 两个下拉通过后,原流程会等「待确认 video-use preview」——夹具停在 idle,故在此超时
    expect(outcome.rejected).toContain("等待超时: 待确认 video-use preview");
    expect(view.container.querySelector("[data-video-use-mode-select]").textContent).toContain("flat-shot-mp4（高级）");
    expect(view.container.querySelector("[data-video-use-storyboard-source-policy-select]").textContent).toContain("复用已有分镜");
  });

  it("找不到触发器即抛错终止", async () => {
    render(React.createElement(WorkbenchFixture, { variant: "no-trigger" }));
    const outcome = await runExpression();
    expect(outcome.rejected).toContain("等待超时: 找不到选择触发器: 分镜来源策略选择 ([data-video-use-storyboard-source-policy-select])");
    expect(outcome.rejected).not.toContain("待确认 video-use preview");
  });

  it("找不到选项即抛错终止", async () => {
    render(React.createElement(WorkbenchFixture, { variant: "no-option" }));
    const outcome = await runExpression();
    expect(outcome.rejected).toContain("等待超时: 找不到选项: 分镜来源策略选择 期望值 reuse-existing");
    expect(outcome.rejected).not.toContain("待确认 video-use preview");
  });

  it("点击后值未生效即抛错终止", async () => {
    render(React.createElement(WorkbenchFixture, { variant: "not-effective" }));
    const outcome = await runExpression();
    expect(outcome.rejected).toContain("等待超时: 点击后值未生效: 分镜来源策略选择 期望 reuse-existing, 实际 current-ready");
    expect(outcome.rejected).not.toContain("待确认 video-use preview");
  });
});
