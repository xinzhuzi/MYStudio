// @vitest-environment jsdom
// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md for details.

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 桩画布的运行态:null=尚未得知(不回调);true/false=挂载与变化时照真身上抛
// (ComfyCanvasStudio.tsx:497-499:running 每次变化都回调,挂载首拍也回调)
const studioState = vi.hoisted(() => ({ running: null as boolean | null }));

vi.mock("./ComfyCanvasStudio", () => ({
  ComfyCanvasStudio: vi.fn(({ onCanvasRunningChange }: { onCanvasRunningChange?: (running: boolean) => void }) => {
    const running = studioState.running;
    useEffect(() => {
      if (running !== null) onCanvasRunningChange?.(running);
    }, [onCanvasRunningChange, running]);
    return <div data-comfy-studio-mock />;
  }),
}));

import { CANVAS_EXIT_SHOW_DELAY_MS, ComfyCanvasSwap } from "./ComfyCanvasSwap";
import { ComfyCanvasStudio } from "./ComfyCanvasStudio";

beforeEach(() => {
  vi.useFakeTimers(); // 返回钮的防闪延时走假钟
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  studioState.running = null;
});

const exitButton = () => document.querySelector<HTMLButtonElement>("[data-comfy-canvas-exit]");
/** 拨过防闪延时,让「未运行持续够了」那一拍落到界面上 */
const passShowDelay = () => {
  act(() => {
    vi.advanceTimersByTime(CANVAS_EXIT_SHOW_DELAY_MS);
  });
};

describe("ComfyCanvasSwap(换代终态,批6)", () => {
  it("槽位=ComfyUI 画布;旧画布不再挂载;画布即全部", () => {
    render(<ComfyCanvasSwap />);
    expect(document.querySelector("[data-comfy-studio-mock]")).toBeTruthy();
    // 09-11 沉浸延伸裁定:状态与切换入口归悬浮球,头部标题条(含返回)整块退役
    expect(document.querySelector("[data-comfy-swap-back]")).toBeNull();
    expect(document.body.textContent || "").not.toContain("ComfyUI");
    // 09-10 用户裁定(三轮):存量迁移按钮与退役说明文案全撤
    expect(document.querySelector("[data-legacy-canvas]")).toBeNull();
  });

  it("autoOpenOverview 透传给画布工作室(分镜总览自动打开)", () => {
    render(<ComfyCanvasSwap autoOpenOverview />);
    // React 19(1003 B3):显式传的 undefined prop 不再被 JSX 剥离(stageFlowNodes:undefined
    // 入参),函数组件第二参 context 恒 undefined(legacy context 已废),断言随之改形
    expect(ComfyCanvasStudio).toHaveBeenCalledWith(
      expect.objectContaining({ autoOpenOverview: true }),
      undefined,
    );
  });

  it("onCanvasRunningChange 透传(1125 章验收横幅联动:引擎不可达时宿主隐横幅)", () => {
    const onCanvasRunningChange = vi.fn();
    render(<ComfyCanvasSwap onCanvasRunningChange={onCanvasRunningChange} />);
    expect(ComfyCanvasStudio).toHaveBeenCalledWith(
      expect.objectContaining({ onCanvasRunningChange }),
      undefined,
    );
  });
});

describe("ComfyCanvasSwap 返回钮(1203 成片役后续·问题③:画布未运行的占位页要能出去)", () => {
  it("画布未运行 + 传了回调 → 未运行持续满防闪延时后返回钮在;点击调回调", () => {
    studioState.running = false;
    const onExitCanvas = vi.fn();
    render(<ComfyCanvasSwap onExitCanvas={onExitCanvas} />);
    expect(exitButton()).toBeNull(); // 刚挂载:还没出钮
    act(() => {
      vi.advanceTimersByTime(CANVAS_EXIT_SHOW_DELAY_MS - 1);
    });
    expect(exitButton()).toBeNull(); // 差 1ms 还不出
    passShowDelay();
    const exit = exitButton();
    expect(exit).toBeTruthy();
    expect(exit?.textContent).toContain("返回");
    expect(exit?.getAttribute("aria-label")).toBe("返回上一阶段");
    fireEvent.click(exit!);
    expect(onExitCanvas).toHaveBeenCalledTimes(1);
  });

  it("画布运行中 → 返回钮不在(画布即全部)", () => {
    studioState.running = true;
    render(<ComfyCanvasSwap onExitCanvas={vi.fn()} />);
    passShowDelay();
    expect(exitButton()).toBeNull();
  });

  it("挂载首拍报「未运行」(引擎状态还没取到),随即改口运行中 → 返回钮不闪现", () => {
    // 真身挂载时 status 还是 null,首拍信号就是 false;引擎其实在跑时下一拍才改口 true。
    // 不防闪的话钮会先出现再消失(第二轮评审实测),这个窗口里点一下还会误跳阶段
    studioState.running = false;
    const view = render(<ComfyCanvasSwap onExitCanvas={vi.fn()} />);
    act(() => {
      vi.advanceTimersByTime(CANVAS_EXIT_SHOW_DELAY_MS - 100);
    });
    expect(exitButton(), "改口前的窗口里不得出钮").toBeNull();
    studioState.running = true;
    view.rerender(<ComfyCanvasSwap onExitCanvas={vi.fn()} />);
    passShowDelay();
    expect(exitButton()).toBeNull();
  });

  it("运行态尚未得知(首拍回调前)→ 不渲染返回钮", () => {
    studioState.running = null;
    render(<ComfyCanvasSwap onExitCanvas={vi.fn()} />);
    passShowDelay();
    expect(exitButton()).toBeNull();
  });

  it("不传回调 → 不渲染返回钮(大模型模块零变化),哪怕画布未运行", () => {
    studioState.running = false;
    render(<ComfyCanvasSwap />);
    passShowDelay();
    expect(exitButton()).toBeNull();
  });

  it("引擎起停:未运行→运行→停,返回钮 现身→即刻消失→停稳后再现身", () => {
    const onExitCanvas = vi.fn();
    studioState.running = false;
    const view = render(<ComfyCanvasSwap onExitCanvas={onExitCanvas} />);
    passShowDelay();
    expect(exitButton()).toBeTruthy();
    studioState.running = true;
    view.rerender(<ComfyCanvasSwap onExitCanvas={onExitCanvas} />);
    expect(exitButton()).toBeNull(); // 引擎起来:不等延时,立刻收
    studioState.running = false;
    view.rerender(<ComfyCanvasSwap onExitCanvas={onExitCanvas} />);
    expect(exitButton()).toBeNull(); // 引擎停:先防闪
    passShowDelay();
    expect(exitButton()).toBeTruthy();
  });

  it("宿主的 onCanvasRunningChange 照常被转调(内部合并不吞宿主回调)", () => {
    studioState.running = false;
    const onCanvasRunningChange = vi.fn();
    render(<ComfyCanvasSwap onExitCanvas={vi.fn()} onCanvasRunningChange={onCanvasRunningChange} />);
    expect(onCanvasRunningChange).toHaveBeenCalledWith(false);
  });
});
