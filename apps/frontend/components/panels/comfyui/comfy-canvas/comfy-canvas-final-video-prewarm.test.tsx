// @vitest-environment jsdom
// 1215 预看成片首开提速(桥 AC-3):画布装好后发一次预读的宿主半边——假时钟,依赖全替身。
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import {
  FINAL_VIDEO_PREWARM_DELAY_MS,
  FINAL_VIDEO_PREWARM_KIND,
  sendFinalVideoPrewarm,
  useFinalVideoPrewarm,
} from "./comfy-canvas-final-video-prewarm";

type ElectronAPI = { comfyWorkbench: { bridgeAction: (payload: Record<string, string>) => Promise<{ ok: boolean; message: string }> } };

function installBridgeAction(impl?: () => Promise<{ ok: boolean; message: string }>) {
  const bridgeAction = vi.fn(async (_payload: Record<string, string>) =>
    (impl ?? (async () => ({ ok: true, message: "" })))());
  (window as unknown as { electronAPI?: ElectronAPI }).electronAPI = { comfyWorkbench: { bridgeAction } };
  return bridgeAction;
}

const advance = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); };

beforeEach(() => {
  vi.useFakeTimers();
  useProjectStore.setState({ activeProjectId: "project-a" } as never);
  useStudioStore.setState({ activeChapterId: "chapter-007" } as never);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (window as { electronAPI?: unknown }).electronAPI;
  useProjectStore.setState({ activeProjectId: null } as never);
  useStudioStore.setState({ activeChapterId: undefined } as never);
});

describe("useFinalVideoPrewarm(画布装好后发一次预读)", () => {
  it("装好后等够 4 秒才发,恰一次:种类 final-video-prewarm、当前项目、画布当前章;note 空串", async () => {
    const bridgeAction = installBridgeAction();
    renderHook(() => useFinalVideoPrewarm({ ready: true }));
    await advance(FINAL_VIDEO_PREWARM_DELAY_MS - 1);
    expect(bridgeAction).not.toHaveBeenCalled();
    await advance(1);
    expect(bridgeAction.mock.calls).toEqual([[
      { kind: FINAL_VIDEO_PREWARM_KIND, note: "", originProjectId: "project-a", originEpisodeId: "chapter-007" },
    ]]);
    expect(FINAL_VIDEO_PREWARM_KIND).toBe("final-video-prewarm");
    await advance(60_000);
    expect(bridgeAction).toHaveBeenCalledTimes(1);
  });

  it("还没装好=不发;装好(ready 翻真)才开始计时", async () => {
    const bridgeAction = installBridgeAction();
    const { rerender } = renderHook(({ ready }: { ready: boolean }) => useFinalVideoPrewarm({ ready }), { initialProps: { ready: false } });
    await advance(60_000);
    expect(bridgeAction).not.toHaveBeenCalled();
    rerender({ ready: true });
    await advance(FINAL_VIDEO_PREWARM_DELAY_MS);
    expect(bridgeAction).toHaveBeenCalledTimes(1);
  });

  it("本域不适用(大模型模块的纯浏览画布)=不发;卸载即取消(没到点就卸载=零调用)", async () => {
    const bridgeAction = installBridgeAction();
    const { rerender, unmount } = renderHook(({ disabled }: { disabled: boolean }) => useFinalVideoPrewarm({ ready: true, disabled }), { initialProps: { disabled: true } });
    await advance(60_000);
    expect(bridgeAction).not.toHaveBeenCalled();
    rerender({ disabled: false });
    await advance(1_000);
    unmount();
    await advance(60_000);
    expect(bridgeAction).not.toHaveBeenCalled();
  });

  it("没有工作台通道(旧宿主)=静默不发;没选项目=不发;主进程回绝=静默(不冒未处理的拒绝)", async () => {
    expect(sendFinalVideoPrewarm()).toBe(false);
    const rejecting = installBridgeAction(async () => { throw new Error("运行时未装配"); });
    expect(sendFinalVideoPrewarm()).toBe(true);
    await act(async () => { await Promise.resolve(); });
    expect(rejecting).toHaveBeenCalledTimes(1);
    useProjectStore.setState({ activeProjectId: null } as never);
    expect(sendFinalVideoPrewarm()).toBe(false);
    expect(rejecting).toHaveBeenCalledTimes(1);
  });

  it("章解析不出(没有当前章)=按 episode-1 发,与 final-video-open 会带的章相同", async () => {
    useStudioStore.setState({ activeChapterId: undefined, agentWorkData: [] } as never);
    const bridgeAction = installBridgeAction();
    expect(sendFinalVideoPrewarm()).toBe(true);
    expect(bridgeAction.mock.calls[0]![0]).toMatchObject({ originEpisodeId: "episode-1", originProjectId: "project-a" });
  });

  it("换章后重新计时:4 秒后给新章再发一次(旧章那份定时器作废);没选项目=不发,选了才开始计时", async () => {
    const bridgeAction = installBridgeAction();
    useProjectStore.setState({ activeProjectId: null } as never);
    renderHook(() => useFinalVideoPrewarm({ ready: true }));
    await advance(60_000);
    expect(bridgeAction).not.toHaveBeenCalled();
    act(() => { useProjectStore.setState({ activeProjectId: "project-a" } as never); });
    await advance(FINAL_VIDEO_PREWARM_DELAY_MS);
    expect(bridgeAction.mock.calls.map(([payload]) => payload.originEpisodeId)).toEqual(["chapter-007"]);
    act(() => { useStudioStore.setState({ activeChapterId: "chapter-008" } as never); });
    await advance(1_000);
    act(() => { useStudioStore.setState({ activeChapterId: "chapter-009" } as never); }); // 1 秒内又换:从头计时
    await advance(FINAL_VIDEO_PREWARM_DELAY_MS - 1);
    expect(bridgeAction).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(bridgeAction.mock.calls.map(([payload]) => payload.originEpisodeId)).toEqual(["chapter-007", "chapter-009"]);
  });
});
