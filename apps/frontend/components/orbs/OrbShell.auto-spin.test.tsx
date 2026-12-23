// @vitest-environment jsdom
// 悬浮球经纬球自旋(09-11 用户裁定:地球仪要自旋转)的实现方式与让路规则回归。
// 1222 起自旋交给合成器侧的 CSS 动画(index.css 的 .orb-globe-auto-spin,22.5s 一圈 = 16deg/s),
// 主线程不再逐帧写 transform——此前 useAnimationFrame 每帧改角度,高刷新率屏幕上应用空转时
// 渲染进程约 20%、GPU 进程约 45%。这里钉住三件事:
// ① 不再向动画帧循环登记常驻回调、按真实时间等一会儿里层的 transform 也不动;自旋层带那条 CSS 动画,
//    并且夹在透视容器与里层之间、三层都保住 preserve-3d(少了它 3D 就被压平);
// ② 让路规则不变:拖拽中停转,松手后的吸附飞行期间仍停,900ms 后续转;再次飞行要撤掉旧计时器重新数;
//    卸载时清掉没到点的计时器,卸载后迟到的收尾不再排新的;
// ③ 系统「减少动态效果」时不挂自旋。
// useDragControls 覆写为 stub(同 OrbShell.test.tsx);jsdom 没有真拖拽会话,球本体的
// onDragStart / onDragEnd 经透传的 motion.div 记下 props 后直接调。

import * as React from "react";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { OrbShell } from "./OrbShell";

type DragProps = { onDragStart: () => void; onDragEnd: () => void };

const { dragControlsStub, spin, frameCallbacks } = vi.hoisted(() => ({
  dragControlsStub: {
    start: vi.fn(),
    // DragGesture.mount 会订阅受控组件并保存退订函数(本 stub 无真会话,给空退订)
    subscribe: vi.fn(() => () => {}),
  },
  spin: { reducedMotion: false, dragProps: null as DragProps | null },
  frameCallbacks: [] as unknown[],
}));

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>();
  const RealDiv = actual.motion.div;
  const CapturingDiv = React.forwardRef<HTMLDivElement, Record<string, unknown>>(function CapturingDiv(props, ref) {
    if (typeof props.onDragStart === "function" && typeof props.onDragEnd === "function") {
      spin.dragProps = props as unknown as DragProps;
    }
    return React.createElement(RealDiv, { ...props, ref });
  });
  return {
    ...actual,
    useDragControls: () => dragControlsStub,
    useReducedMotion: () => spin.reducedMotion,
    useAnimationFrame: (callback: unknown) => {
      frameCallbacks.push(callback);
      return actual.useAnimationFrame(callback as never);
    },
    motion: new Proxy(actual.motion, {
      get(target, prop) {
        return prop === "div" ? CapturingDiv : Reflect.get(target, prop, target);
      },
    }) as typeof actual.motion,
  };
});

// OrbShell.tsx 的 AUTO_SPIN_PAUSE_MS(松手后停多久续转)
const AUTO_SPIN_PAUSE_MS = 900;

function renderShell() {
  return render(
    <OrbShell
      storageKey="test.orb-shell.auto-spin"
      dataOrb="test-orb"
      ariaLabel="测试球"
      capsuleText="测试胶囊"
      ballContent={null}
      panelContent={() => <div>自旋测试面板</div>}
    />,
  );
}

function getSpinLayer(): HTMLElement {
  const layer = document.querySelector<HTMLElement>("[data-orb-globe-spin]");
  if (!layer) throw new Error("没找到悬浮球自旋层([data-orb-globe-spin])");
  return layer;
}

beforeEach(() => {
  vi.useFakeTimers();
  frameCallbacks.length = 0;
  spin.reducedMotion = false;
  spin.dragProps = null;
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.useRealTimers();
});

describe("Orb globe auto-spin", () => {
  it("spins with a compositor-side CSS animation and registers no per-frame callback", async () => {
    // 整条用例用真实时间:帧循环在渲染时就会挂上当时的时钟,先在假时钟下渲染再切真实时间是抓不到它的
    vi.useRealTimers();
    renderShell();
    const layer = getSpinLayer();
    expect(layer.className).toContain("orb-globe-auto-spin");
    expect(layer.getAttribute("data-spin-paused")).toBeNull();
    expect(frameCallbacks).toHaveLength(0);

    // 结构(1222 独立评审必改项):自旋层必须夹在透视容器与里层之间,三层都保住 preserve-3d。
    // 少任何一层,经纬球的 3D 就被压成竖条,而只查类名与样式的断言照样绿。
    const perspective = layer.parentElement;
    expect(perspective?.className).toContain("[perspective:200px]");
    expect(perspective?.className).toContain("[transform-style:preserve-3d]");
    expect(perspective?.children).toHaveLength(1);
    for (const cls of ["absolute", "inset-0", "[transform-style:preserve-3d]"]) {
      expect(layer.className).toContain(cls);
    }
    const inner = layer.firstElementChild as HTMLElement | null;
    expect(layer.children).toHaveLength(1);
    expect(inner?.className).toContain("[transform-style:preserve-3d]");
    // 里层是经纬球本体:6 条经线 + 5 条纬线
    expect(inner?.children).toHaveLength(11);

    // 不逐帧写:按真实时间等 200 毫秒,里层的 transform 一动不动(原先每帧都会改写它)。
    // 必须用真实时间,而且要从渲染前就用:动画库的帧循环在导入时就抓住了真实的 requestAnimationFrame,
    // 假时钟驱动不了它——用假时钟推进再多时间这条断言也不会红(1222 评审第二轮指出)。
    const transformBefore = inner?.style.transform;
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); });
    expect(inner?.style.transform).toBe(transformBefore);

    // 周期 = 360° / 16deg/s = 22.5s(09-11 用户裁定的转速);无限。
    // 1223 起按阶跃转:一圈 270 阶(每秒 12 次;初版 540 阶,同夜按实测降到一半),角度只在跳变时变,合成器不必跟着屏幕每一拍重合成整个画面。
    // 目录基准用 import.meta.url 现算:字面量 new URL("…", import.meta.url) 会被 Vite 当静态资源改写。
    const css = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "..", "index.css"),
      "utf8",
    );
    expect(css).toMatch(/\.orb-globe-auto-spin\s*\{[^}]*animation:\s*orb-globe-auto-spin 22\.5s steps\(270\) infinite;/);
    expect(css).toMatch(/\.orb-globe-auto-spin\[data-spin-paused="true"\]\s*\{[^}]*animation-play-state:\s*paused;/);
    expect(css).toMatch(/@keyframes orb-globe-auto-spin\s*\{\s*from\s*\{[^}]*rotateY\(0deg\)[^}]*\}\s*to\s*\{[^}]*rotateY\(360deg\)[^}]*\}/);
  });

  it("pauses while dragging and resumes 900ms after the snap flight starts", () => {
    renderShell();
    const layer = getSpinLayer();
    if (!spin.dragProps) throw new Error("没记到球本体的拖拽事件");
    const { onDragStart, onDragEnd } = spin.dragProps;

    act(() => onDragStart());
    expect(layer.getAttribute("data-spin-paused")).toBe("true");
    // 拖着不放:过了 900ms 也不转
    act(() => vi.advanceTimersByTime(AUTO_SPIN_PAUSE_MS * 3));
    expect(layer.getAttribute("data-spin-paused")).toBe("true");

    act(() => onDragEnd());
    expect(layer.getAttribute("data-spin-paused")).toBe("true");
    act(() => vi.advanceTimersByTime(AUTO_SPIN_PAUSE_MS - 1));
    expect(layer.getAttribute("data-spin-paused")).toBe("true");
    // 吸附飞行还没停稳又按住:上一枚续转计时器到点时人还按着,不得续转
    act(() => onDragStart());
    act(() => vi.advanceTimersByTime(1));
    expect(layer.getAttribute("data-spin-paused")).toBe("true");
    act(() => onDragEnd());
    expect(layer.getAttribute("data-spin-paused")).toBe("true");
    act(() => vi.advanceTimersByTime(AUTO_SPIN_PAUSE_MS - 1));
    expect(layer.getAttribute("data-spin-paused")).toBe("true");
    act(() => vi.advanceTimersByTime(1));
    expect(layer.getAttribute("data-spin-paused")).toBeNull();

    // 重新计时:续转前又飞了一次(比如视口钳制),上一枚计时器要撤掉,从这一次重新数 900ms
    act(() => onDragEnd());
    act(() => vi.advanceTimersByTime(500));
    act(() => onDragEnd());
    act(() => vi.advanceTimersByTime(500));
    expect(layer.getAttribute("data-spin-paused")).toBe("true");
    act(() => vi.advanceTimersByTime(AUTO_SPIN_PAUSE_MS - 501));
    expect(layer.getAttribute("data-spin-paused")).toBe("true");
    act(() => vi.advanceTimersByTime(1));
    expect(layer.getAttribute("data-spin-paused")).toBeNull();
  });

  it("clears the pending resume timer on unmount", () => {
    const { unmount } = renderShell();
    if (!spin.dragProps) throw new Error("没记到球本体的拖拽事件");
    const setSpy = vi.spyOn(window, "setTimeout");
    act(() => spin.dragProps!.onDragEnd());
    const resumeCallIndex = setSpy.mock.calls.findIndex((call) => call[1] === AUTO_SPIN_PAUSE_MS);
    expect(resumeCallIndex).toBeGreaterThanOrEqual(0);
    const resumeTimerId = setSpy.mock.results[resumeCallIndex].value;
    setSpy.mockRestore();

    const clearSpy = vi.spyOn(window, "clearTimeout");
    unmount();
    expect(clearSpy).toHaveBeenCalledWith(resumeTimerId);
    clearSpy.mockRestore();

    // 卸载后才迟到的拖拽收尾(motion 的 onDragEnd 延后一帧):层已不在,不得再排续转计时器
    const lateSetSpy = vi.spyOn(window, "setTimeout");
    act(() => spin.dragProps!.onDragEnd());
    expect(lateSetSpy.mock.calls.some((call) => call[1] === AUTO_SPIN_PAUSE_MS)).toBe(false);
    lateSetSpy.mockRestore();
  });

  it("does not spin when the system asks for reduced motion", () => {
    spin.reducedMotion = true;
    renderShell();
    expect(getSpinLayer().className).not.toContain("orb-globe-auto-spin");
    expect(frameCallbacks).toHaveLength(0);
  });
});
