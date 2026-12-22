// @vitest-environment jsdom
/**
 * DigitalRainBackground:被页面壳完全盖住时不画(1223)。
 *
 * 首页与设置页稳定后整屏是不透明底板,数字雨在它后面一点都露不出来;切页签时页面从透明淡入的那一小会儿雨是露出来的。
 * jsdom 没有布局也没有 2d 上下文,所以页面壳的矩形、不透明度、背景色都在这里按事实摆好,帧回调与时间由测试驱动,
 * 核对「画不画」:每画一帧恰好调用一次整幅的 fillRect(拖尾覆盖)。帧循环每 50ms 复看一眼盖没盖住;
 * 这里每跑一帧前进 60ms,所以每一帧都会先复查、再决定画不画。
 */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DigitalRainBackground } from "./DigitalRainBackground";

const makeCtx = () => ({
  fillRect: vi.fn(),
  fillText: vi.fn(),
  clearRect: vi.fn(),
  setTransform: vi.fn(),
  fillStyle: "",
  font: "",
  textBaseline: "",
});
let ctx: ReturnType<typeof makeCtx>;
let frame: FrameRequestCallback | null = null;
let now = 0;

/** 跑一帧:执行上一次登记的帧回调(没登记就什么都不做),每帧前进 60ms(超过 33ms 的绘制间隔,也超过 50ms 的复查间隔) */
function tick() {
  now += 60;
  const callback = frame;
  frame = null;
  callback?.(now);
}

/** 已经画了的帧数 */
const drawnFrames = () => ctx.fillRect.mock.calls.length;

function fullViewportRect(top = 0) {
  const width = window.innerWidth;
  const height = window.innerHeight;
  return { left: 0, top, right: width, bottom: top + height, width, height, x: 0, y: top, toJSON: () => ({}) };
}

/**
 * 摆一个页面壳。rect 给它的矩形(默认铺满视口),background 给背景色(默认不透明),
 * wrapperOpacity 给它外层路由壳的不透明度(页面淡入时不到 1)。
 */
function mountShell(options: { className?: string; rect?: ReturnType<typeof fullViewportRect>; background?: string; wrapperOpacity?: string } = {}) {
  const wrapper = document.createElement("div");
  wrapper.className = "cinematic-route";
  if (options.wrapperOpacity !== undefined) wrapper.style.opacity = options.wrapperOpacity;
  const shell = document.createElement("div");
  shell.className = options.className ?? "dashboard-shell";
  shell.style.background = options.background ?? "rgb(11, 14, 19)";
  vi.spyOn(shell, "getBoundingClientRect").mockReturnValue(options.rect ?? fullViewportRect());
  wrapper.appendChild(shell);
  document.body.appendChild(wrapper);
  return { wrapper, shell };
}

const matchMediaDescriptor = Object.getOwnPropertyDescriptor(window, "matchMedia");

beforeEach(() => {
  now = 0;
  frame = null;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback: FrameRequestCallback) => {
    frame = callback;
    return 1;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {
    frame = null;
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockReturnValue({ matches: false }),
  });
  ctx = makeCtx();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  if (matchMediaDescriptor) Object.defineProperty(window, "matchMedia", matchMediaDescriptor);
  else Reflect.deleteProperty(window, "matchMedia");
  document.body.replaceChildren();
});

describe("DigitalRainBackground:被页面壳完全盖住时不画", () => {
  it("页面壳铺满视口且不透明 → 不画;撤掉页面壳 → 下一帧就恢复画", () => {
    render(<DigitalRainBackground />);
    tick();
    tick();
    expect(drawnFrames()).toBe(2);

    const { shell } = mountShell();
    tick();
    tick();
    expect(drawnFrames()).toBe(2);
    expect(frame).not.toBeNull(); // 不画的那几帧,循环照样在登记

    shell.remove();
    tick();
    expect(drawnFrames()).toBe(3);
  });

  it("页面正在淡入(路由壳不透明度不到 1)→ 照画;淡入一结束就停;再淡入又接着画", () => {
    render(<DigitalRainBackground />);
    const { wrapper } = mountShell({ className: "settings-workspace", wrapperOpacity: "0.3" });
    tick();
    tick();
    expect(drawnFrames()).toBe(2);

    wrapper.style.opacity = "1";
    tick();
    tick();
    expect(drawnFrames()).toBe(2);

    wrapper.style.opacity = "0";
    tick();
    expect(drawnFrames()).toBe(3);
  });

  it("页面壳没铺满视口、或背景不是不透明色 → 照画", () => {
    render(<DigitalRainBackground />);
    const partial = mountShell({ rect: fullViewportRect(48) });
    tick();
    expect(drawnFrames()).toBe(1);
    partial.wrapper.remove();

    const translucent = mountShell({ background: "rgba(11, 14, 19, 0.6)" });
    tick();
    expect(drawnFrames()).toBe(2);
    translucent.wrapper.remove();
  });

  it("页面壳与视口四边各差不到 1 像素(非整数缩放)也算盖住", () => {
    render(<DigitalRainBackground />);
    const width = window.innerWidth;
    const height = window.innerHeight;
    mountShell({
      rect: { left: 0.4, top: 0, right: width - 0.6, bottom: height, width: width - 1, height, x: 0.4, y: 0, toJSON: () => ({}) },
    });
    tick();
    expect(drawnFrames()).toBe(0);
  });

  it("减少动效:只画一张静态帧,挂载时就被页面壳盖住也照画;窗口变化后补画", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    });
    mountShell();
    render(<DigitalRainBackground />);
    expect(drawnFrames()).toBe(1);
    expect(frame).toBeNull(); // 静态模式没有帧循环
    act(() => {
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(200);
    });
    expect(drawnFrames()).toBe(2);
  });

  it("卸载后帧循环停、不留定时器", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { unmount } = render(<DigitalRainBackground />);
    expect(frame).not.toBeNull();
    // 先造一个在途的定时器(窗口变化的 200ms 去抖),卸载要把它清掉
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(frame).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    tick();
    expect(drawnFrames()).toBe(0);
  });
});
