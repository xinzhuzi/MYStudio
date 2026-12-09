// @vitest-environment jsdom
/** 重启引擎被队列拦住时:结果弹窗列出队列里的单 → 勾选 → 带 abandonPromptIds 重发(1209)。
 *  既有的设置页测试件(McpSettingsTab.test.tsx)当时被别的会话改着,这一块单独立一件。 */
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

const sidecar = vi.hoisted(() => vi.fn());
vi.mock("@/lib/comfyui/comfy/comfy-sidecar-bridge", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/comfyui/comfy/comfy-sidecar-bridge")>()),
  comfySidecarRequest: sidecar,
  getEngineSyncManifest: vi.fn(async () => ({ items: [] })),
  getEnginePluginHealth: vi.fn(async () => null),
  syncEngine: vi.fn(),
}));

import { EngineSyncSection } from "./McpEngineSyncSection";
import { useEngineSyncAdmin } from "./use-engine-sync-admin";

afterEach(() => {
  cleanup();
  sidecar.mockReset();
});

const BUSY = {
  ok: false,
  restarted: false,
  reason: "queue-busy",
  detail: "队列里有 3 个任务",
  output: "队列里有 3 个任务,未动引擎",
};
const JOBS = [
  {
    promptId: "pid-run",
    state: "running",
    number: 7,
    summary: "filename_prefix=video/漫影/ch001/s05/ambient · shot_id=s05",
  },
  { promptId: "pid-wait", state: "pending", number: 8, summary: "filename_prefix=探针" },
  { promptId: "", state: "pending", number: null, summary: "" },
];

type Call = { method: string; path: string; options?: unknown };

function hookProps() {
  return {
    sshConnected: true,
    torchRunningMirror: { current: false },
    torchBusyMirror: { current: false },
    syncRunningMirror: { current: false },
  };
}

/** 按「方法 路径」回的桩;没登记的调用一律抛。值是函数时就调它取回执(用来扣住回执或抛错)。 */
function stubRoutes(routes: Record<string, unknown>) {
  const calls: Call[] = [];
  sidecar.mockImplementation(async (method: string, path: string, options?: unknown) => {
    calls.push({ method, path, options });
    const key = `${method} ${path}`;
    if (!(key in routes)) throw new Error(`unexpected ${method} ${path}`);
    const hit = routes[key];
    return typeof hit === "function" ? hit() : hit;
  });
  return calls;
}

const postsTo = (calls: Call[], path: string) => calls.filter((c) => c.path === path);

describe("重启引擎被队列拦住:列单 → 勾选 → 带清单重发(1209)", () => {
  it("钩子:被拦后取一份队列清单;带勾选重发时请求体带 abandonPromptIds;不勾的请求与改前相同", async () => {
    const calls = stubRoutes({
      "POST /comfy/ssh/restart-engine": BUSY,
      "GET /comfy/ssh/engine-queue": { ok: true, reason: "ok", detail: "队列里有 3 个任务", jobs: JOBS },
    });
    const { result } = renderHook(() => useEngineSyncAdmin(hookProps()));
    await act(async () => {
      await result.current.restartEngine();
    });
    await waitFor(() => expect(result.current.engineQueue).toEqual(JOBS));
    // 取清单:GET、不带请求体、超时放宽(后端最坏要发两次 15 秒的探针)
    expect(postsTo(calls, "/comfy/ssh/engine-queue")[0]).toEqual({
      method: "GET",
      path: "/comfy/ssh/engine-queue",
      options: { timeoutMs: 45_000 },
    });
    expect(result.current.engineRestartOutcome?.message).toBe(
      "未重启——队列里有 3 个任务(等队列清空后再试)",
    );
    // 带勾选重发
    await act(async () => {
      await result.current.restartEngine(["pid-run", "pid-wait"]);
    });
    const posts = postsTo(calls, "/comfy/ssh/restart-engine");
    // 不勾直接重启:请求形状与改前相同(无请求体)
    expect(posts[0]).toEqual({
      method: "POST",
      path: "/comfy/ssh/restart-engine",
      options: { timeoutMs: 240_000 },
    });
    expect(posts[1]).toMatchObject({
      method: "POST",
      options: {
        body: { abandonPromptIds: ["pid-run", "pid-wait"] },
        timeoutMs: 240_000,
      },
    });
    // 带了清单还被拦:提示换成「都勾上才会重启」,不再挂「等队列清空」
    expect(result.current.engineRestartOutcome?.message).toBe(
      "未重启——队列里有 3 个任务(队列里所有的单都勾上才会重启)",
    );
    // 空白单号不进清单(认不出单号的那一行带上也会被后端拦下)
    await act(async () => {
      await result.current.restartEngine(["  ", "pid-run"]);
    });
    expect(calls.filter((c) => c.path === "/comfy/ssh/restart-engine")[2]).toMatchObject({
      options: { body: { abandonPromptIds: ["pid-run"] } },
    });
  });

  it("钩子:只在被队列拦住时取清单;重启成功、别的失败原因都不取", async () => {
    const calls = stubRoutes({
      "POST /comfy/ssh/restart-engine": { ok: true, restarted: true, reason: "ok", detail: "", output: "" },
    });
    const { result } = renderHook(() => useEngineSyncAdmin(hookProps()));
    await act(async () => {
      await result.current.restartEngine();
    });
    expect(result.current.engineRestartOutcome?.ok).toBe(true);
    expect(result.current.engineQueue).toBeNull();
    sidecar.mockImplementation(async (method: string, path: string, options?: unknown) => {
      calls.push({ method, path, options });
      if (method === "POST" && path === "/comfy/ssh/restart-engine") {
        return { ok: false, restarted: false, reason: "queue-unknown", detail: "", output: "核实不了" };
      }
      throw new Error(`unexpected ${method} ${path}`);
    });
    await act(async () => {
      await result.current.restartEngine();
    });
    expect(result.current.engineRestartOutcome?.reason).toBe("queue-unknown");
    expect(postsTo(calls, "/comfy/ssh/engine-queue")).toEqual([]);
  });

  it("钩子:改前就有的几句结果文案逐句不变(真重启、直接拉起、核实不了队列、别的失败原因,各自的兜底句也在)", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ ok: true, restarted: true, reason: "ok", detail: "", output: "" },
        "引擎已重启:先停旧进程再由 EngineDurable 拉起,/system_stats 已应答"],
      [{ ok: true, restarted: false, reason: "ok", detail: "", output: "" },
        "引擎已就绪:此前未在跑,EngineDurable 直接拉起"],
      [{ ok: false, restarted: false, reason: "queue-unknown", detail: "", output: "核实不了" },
        "未重启——核实不了"],
      [{ ok: false, restarted: false, reason: "queue-unknown", detail: "", output: "" },
        "未重启——未能核实远端队列为空"],
      [{ ok: false, restarted: false, reason: "not-ready", detail: "限时内没就绪", output: "" },
        "重启未完成(not-ready):限时内没就绪"],
      [{ ok: false, restarted: false, reason: "not-ready", detail: "", output: "" },
        "重启未完成(not-ready):引擎未在限时内就绪"],
      [{ ...BUSY, detail: "" }, "未重启——队列里有任务(等队列清空后再试)"],
    ];
    for (const [reply, message] of cases) {
      cleanup();
      stubRoutes({
        "POST /comfy/ssh/restart-engine": reply,
        "GET /comfy/ssh/engine-queue": { ok: false, reason: "engine-down", jobs: [] },
      });
      const { result } = renderHook(() => useEngineSyncAdmin(hookProps()));
      await act(async () => {
        await result.current.restartEngine();
      });
      expect(result.current.engineRestartOutcome).toEqual({
        ok: reply.ok,
        reason: reply.reason,
        message,
      });
    }
  });

  it("钩子:清单取不到(端点报错、ok 为假、jobs 不是数组)时留空,不抛、不列单", async () => {
    for (const reply of [
      () => Promise.reject(new Error("503")),
      { ok: false, reason: "engine-down", jobs: [] },
      { ok: true, jobs: "不是数组" },
    ]) {
      cleanup();
      stubRoutes({ "POST /comfy/ssh/restart-engine": BUSY, "GET /comfy/ssh/engine-queue": reply });
      const { result } = renderHook(() => useEngineSyncAdmin(hookProps()));
      await act(async () => {
        await result.current.restartEngine();
      });
      await act(async () => {
        await Promise.resolve(); // 取清单是发后不等的,让它的微任务跑完
      });
      expect(result.current.engineRestarting).toBe(false);
      expect(result.current.engineQueue).toBeNull();
    }
  });

  it("钩子:再次重启的那一刻把上一轮的结果与清单清掉——重启进行中不列单", async () => {
    let release: (value: unknown) => void = () => {};
    const calls = stubRoutes({
      "POST /comfy/ssh/restart-engine": BUSY,
      "GET /comfy/ssh/engine-queue": { ok: true, reason: "ok", jobs: JOBS },
    });
    const { result } = renderHook(() => useEngineSyncAdmin(hookProps()));
    await act(async () => {
      await result.current.restartEngine();
    });
    await waitFor(() => expect(result.current.engineQueue).toEqual(JOBS));
    expect(result.current.engineRestartOutcome?.reason).toBe("queue-busy");
    // 第二次重启的回执先扣着不放
    sidecar.mockImplementation(async (method: string, path: string, options?: unknown) => {
      calls.push({ method, path, options });
      return new Promise((resolve) => {
        release = resolve;
      });
    });
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.restartEngine(["pid-run"]);
    });
    expect(result.current.engineRestarting).toBe(true);
    expect(result.current.engineRestartOutcome).toBeNull();
    expect(result.current.engineQueue).toBeNull();
    await act(async () => {
      release({ ok: true, restarted: true, reason: "ok", detail: "", output: "" });
      await pending;
    });
    expect(result.current.engineRestarting).toBe(false);
    expect(result.current.engineRestartOutcome?.ok).toBe(true);
    expect(result.current.engineQueue).toBeNull();
  });

  function renderDialog(overrides: Record<string, unknown>) {
    const restartEngine = vi.fn();
    const syncAdmin = {
      enginePluginHealth: null,
      engineRestarting: false,
      engineRestartOutcome: {
        ok: false,
        reason: "queue-busy",
        message: "未重启——队列里有 3 个任务(等队列清空后再试)",
      },
      engineSyncChecked: {},
      engineSyncDialog: [
        {
          name: "ComfyUI",
          type: "engine",
          macHead: "aaaa",
          winHead: "bbbb",
          action: "pulled",
          verified: true,
          error: null,
          pipError: null,
        },
      ],
      engineSyncError: null,
      engineSyncProgress: {},
      engineSyncRows: [],
      engineSyncRunning: false,
      restartEngine,
      setEngineSyncDialog: vi.fn(),
      startEngineSync: vi.fn(),
      toggleEngineSyncItem: vi.fn(),
      engineQueue: JOBS,
      ...overrides,
    };
    // 只给这一段界面读得到的几项,其余留空(照本目录测试件的写法整体转一次类型)
    render(
      <EngineSyncSection
        {...({
          remoteAdmin: { remoteActive: true },
          sshAdmin: { sshStatus: { connected: true } },
          syncAdmin,
          torchAdmin: { torchInfo: null, torchRunning: false },
          collapsedSections: new Set(),
          toggleSectionCollapsed: () => {},
        } as unknown as ComponentProps<typeof EngineSyncSection>)}
      />,
    );
    return { restartEngine };
  }

  it("弹窗:逐行列出在跑/在排、单号与概要;认不出单号的行不可勾并注明带上也会拦;没勾时按钮灰着;勾了点按钮带清单重发", () => {
    const { restartEngine } = renderDialog({});
    const queue = screen.getByTestId("engine-sync-restart-queue");
    expect(queue.textContent).toContain(
      "队列里的任务(勾选表示同意放弃这一单;队列里所有的单都勾上才会重启,没勾的会继续拦住重启)",
    );
    const rows = Array.from(queue.querySelectorAll('[data-testid="engine-sync-restart-queue-row"]'));
    expect(rows.map((row) => row.getAttribute("data-state"))).toEqual(["running", "pending", "pending"]);
    expect(rows[0]!.textContent).toBe("在跑 · pid-run · filename_prefix=video/漫影/ch001/s05/ambient · shot_id=s05");
    expect(rows[1]!.textContent).toBe("在排 · pid-wait · filename_prefix=探针");
    expect(rows[2]!.textContent).toBe("在排 · 认不出单号(带上也会拦,重启不了)");
    // 单多时列表自己滚动,不把弹窗撑出窗口
    expect(queue.querySelector("ul")?.className).toContain("overflow-y-auto");
    expect(queue.querySelector("ul")?.className).toContain("max-h-56");
    // 勾选框是 Radix 的按钮形态(role=checkbox,勾没勾看 aria-checked),不是原生 input
    const boxes = Array.from(
      queue.querySelectorAll('[role="checkbox"][data-testid="engine-sync-restart-queue-job"]'),
    );
    expect(boxes.length).toBe(3);
    expect(boxes.map((box) => box.getAttribute("aria-label"))).toEqual([
      "放弃任务 pid-run",
      "放弃任务 pid-wait",
      "认不出单号的任务,不可放弃",
    ]);
    expect(boxes.every((box) => box.getAttribute("aria-checked") === "false")).toBe(true); // 默认都不勾
    expect(boxes[2]!.hasAttribute("disabled")).toBe(true);
    const abandon = screen.getByTestId("engine-sync-restart-abandon") as HTMLButtonElement;
    expect(abandon.textContent).toBe("放弃勾选的 0 个任务并重启");
    expect(abandon.disabled).toBe(true);
    fireEvent.click(boxes[0]!);
    fireEvent.click(boxes[1]!);
    fireEvent.click(boxes[2]!);
    expect(boxes[0]!.getAttribute("aria-checked")).toBe("true");
    expect(boxes[1]!.getAttribute("aria-checked")).toBe("true");
    expect(boxes[2]!.getAttribute("aria-checked")).toBe("false"); // 认不出单号:点了也勾不上
    expect(abandon.textContent).toBe("放弃勾选的 2 个任务并重启");
    expect(abandon.disabled).toBe(false);
    // 取消勾选:计数跟着减,发出去的清单里不再有它(放弃的只是此刻勾着的单)
    fireEvent.click(boxes[0]!);
    expect(boxes[0]!.getAttribute("aria-checked")).toBe("false");
    expect(abandon.textContent).toBe("放弃勾选的 1 个任务并重启");
    fireEvent.click(abandon);
    expect(restartEngine).toHaveBeenCalledTimes(1);
    expect(restartEngine).toHaveBeenCalledWith(["pid-wait"]);
    // 全部取消 → 按钮又灰
    fireEvent.click(boxes[1]!);
    expect(abandon.textContent).toBe("放弃勾选的 0 个任务并重启");
    expect(abandon.disabled).toBe(true);
  });

  it("弹窗:单号首尾带空白时按去掉空白的单号显示与发送;纯空白单号按认不出处理(与发请求时的过滤同口径)", () => {
    const { restartEngine } = renderDialog({
      engineQueue: [
        { promptId: "   ", state: "running", number: 1, summary: "a" },
        { promptId: " pid-x ", state: "pending", number: 2, summary: "b" },
      ],
    });
    const queue = screen.getByTestId("engine-sync-restart-queue");
    const rows = Array.from(queue.querySelectorAll('[data-testid="engine-sync-restart-queue-row"]'));
    expect(rows[0]!.textContent).toBe("在跑 · 认不出单号(带上也会拦,重启不了) · a");
    expect(rows[1]!.textContent).toBe("在排 · pid-x · b");
    const boxes = Array.from(
      queue.querySelectorAll('[role="checkbox"][data-testid="engine-sync-restart-queue-job"]'),
    );
    expect(boxes[0]!.hasAttribute("disabled")).toBe(true);
    expect(boxes[1]!.hasAttribute("disabled")).toBe(false);
    fireEvent.click(boxes[1]!);
    fireEvent.click(screen.getByTestId("engine-sync-restart-abandon"));
    expect(restartEngine).toHaveBeenCalledWith(["pid-x"]);
  });

  it("弹窗:清单按勾选的先后发出去;回执里缺单号的那一行按认不出处理,不抛", () => {
    const { restartEngine } = renderDialog({
      engineQueue: [
        { promptId: "pid-run", state: "running", number: 1, summary: "a" },
        { state: "pending", number: 2, summary: "b" },
        { promptId: "pid-wait", state: "pending", number: 3, summary: "c" },
      ],
    });
    const queue = screen.getByTestId("engine-sync-restart-queue");
    const rows = Array.from(queue.querySelectorAll('[data-testid="engine-sync-restart-queue-row"]'));
    expect(rows[1]!.textContent).toBe("在排 · 认不出单号(带上也会拦,重启不了) · b");
    const boxes = Array.from(queue.querySelectorAll<HTMLElement>('[role="checkbox"]'));
    fireEvent.click(boxes[2]!); // 先勾在排的那一单
    fireEvent.click(boxes[0]!); // 再勾在跑的那一单
    fireEvent.click(screen.getByTestId("engine-sync-restart-abandon"));
    expect(restartEngine).toHaveBeenCalledWith(["pid-wait", "pid-run"]);
  });

  it("弹窗:没被队列拦住、或清单还没取到时不列单", () => {
    const cases: Record<string, Record<string, unknown>> = {
      "清单没取到": { engineQueue: null },
      "队列为空": { engineQueue: [] },
      "重启成功(旧清单还留着)": {
        engineRestartOutcome: { ok: true, reason: "ok", message: "引擎已重启" },
      },
      "别的失败原因(旧清单还留着)": {
        engineRestartOutcome: { ok: false, reason: "queue-unknown", message: "未重启" },
      },
      "重启进行中(结果已清空,旧清单还留着)": { engineRestartOutcome: null },
    };
    for (const [label, overrides] of Object.entries(cases)) {
      cleanup();
      renderDialog(overrides);
      expect(
        document.querySelector('[data-testid="engine-sync-restart-queue"]'),
        label,
      ).toBeNull();
    }
  });
});
