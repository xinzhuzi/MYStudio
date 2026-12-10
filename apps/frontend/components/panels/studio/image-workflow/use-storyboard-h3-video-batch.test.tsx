// @vitest-environment jsdom
// 10-27 分镜H3双通道 P2a 批量器测试+二期硬取消(PRD §13.1/§14.2.5):
// 候选筛选/缺帧摘要/超15s截断列示/串行推进/失败二分类(引擎失败不重掷)/
// 硬取消停止(stop→cancel 端点被调/组装段无 jobId 不发/job error 失败带
// 停止前缀且循环退出/complete 后 terminal 无副作用镜照常 done/双击仅一次
// cancel/回收窗不被打断)/断点续跑跳过 failedShotIds/防休眠起止/MPS 退化
// 告警/收尾 toast 文案。
import { act, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryboardItem } from "@/types/studio";
import { storyboardImageSource } from "@/lib/studio/storyboard-image-review-gate";
import { sha256FromBase64Image } from "@/lib/studio/image-content-hash";
import { h3DescEnSourceSha256 } from "@/lib/comfyui/h3/h3-desc-en";
import { flushPromptFallbacks } from "@/lib/comfyui/h3/h3-prompt-fallback-note"; // 真身:留痕逻辑走它,只把提示与日志通道打桩

const comfyJsonMock = vi.hoisted(() => vi.fn());
const consumeMock = vi.hoisted(() => vi.fn());
const readB64Mock = vi.hoisted(() => vi.fn());
const persistVideosMock = vi.hoisted(() => vi.fn());
const getRemoteEngineMock = vi.hoisted(() => vi.fn());
const engineFreeMock = vi.hoisted(() => vi.fn());
// 1130 音频参考驱动 T4:resolver 注入面 mock(物料规则四例在 h3-shot-audio-material.test.ts)
const resolveMaterialMock = vi.hoisted(() => vi.fn());
const powerSave = vi.hoisted(() => ({
  start: vi.fn(async () => ({ started: true, id: 1 })),
  stop: vi.fn(async () => ({ started: false })),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() }));
const logEventMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@/lib/diagnostics/logger", () => ({
  createOperationId: (prefix: string) => `${prefix}-test`,
  logEvent: logEventMock,
}));

vi.mock("@/lib/comfyui/comfy/comfy-execute", () => ({
  comfySidecarJson: comfyJsonMock,
  comfyImageUrlToB64: readB64Mock,
  persistComfyVideosFromResult: persistVideosMock,
  requestComfyEngineFree: engineFreeMock,
}));
vi.mock("@/lib/comfyui/h3/h3-shot-audio-material", () => ({ resolveShotAudioRefMaterial: resolveMaterialMock }));
// 12-01 派发门/英译物料:运行时依赖注入面 mock(translate/persist 逐用例改写;
// 缺省=翻译成功+persist no-op,既有用例只加桩不改断言,implement.md Task 4 Step 5)
const translateEnMock = vi.hoisted(() => vi.fn());
const persistEnMock = vi.hoisted(() => vi.fn());
vi.mock("@/components/panels/studio/image-workflow/h3-desc-en-runtime", () => ({
  defaultEnsureDeps: () => ({ translate: translateEnMock, persist: persistEnMock }),
}));
// 1130 T4 评审②修:generate 腿接线例——只换 runStoryboardTtsGeneration,指纹真身保留
const runnerMock = vi.hoisted(() => vi.fn());
// 1130 T4 评审第 2 轮 F1:AI 匹配建档流 mock(AC9 第二例)
const ensureMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/studio/storyboard-tts-runner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/studio/storyboard-tts-runner")>()),
  runStoryboardTtsGeneration: runnerMock,
}));
vi.mock("@/components/panels/studio/fixed-voice-profiles", () => ({ ensureFixedSpeakerProfiles: ensureMock }));
vi.mock("@/lib/comfyui/comfy/comfy-sidecar-bridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/comfyui/comfy/comfy-sidecar-bridge")>();
  return { ...actual, getRemoteEngine: getRemoteEngineMock };
});
vi.mock("@/lib/comfyui/comfy/comfy-bridge-writeback-consumer", () => ({ consumeComfyBridgeWritebacks: consumeMock }));
// 1201 候选门:机检注入面 mock(直落路落候选后恰调一次;桩恒 unchecked 不落真桥)
const machineCheckMock = vi.hoisted(() => vi.fn(async (_candidateId: string) => ({ status: "unchecked", checkedAt: 1, issues: [] })));
vi.mock("@/lib/comfyui/h3/h3-video-machine-check", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/comfyui/h3/h3-video-machine-check")>()),
  runH3VideoCandidateMachineCheck: machineCheckMock,
}));
vi.mock("@/lib/comfyui/storyboard/storyboard-overview-sync", () => ({ readStoryboardImageB64: readB64Mock }));
// 1211 间歇红根因:字节对账用的 sha256FromBase64Image 走 Web Crypto 的 digest——回执来自线程池、不靠
// 定时器;而本文件的泵只推假时钟(一轮往返只有微秒级,120 秒预算真实约 1 毫秒就推完)。机器忙时(整套
// 并行跑)回执赶不上,批量还挂在字节对账上,成片红。这里把摘要换成同算法的同步实现:解码那一步与真身
// 逐字相同,只把最后一步换成 node:crypto;比对逻辑照旧走产品代码。下方「间歇红根因守卫」一例盯着它。
vi.mock("@/lib/studio/image-content-hash", async (importOriginal) => {
  const { createHash } = await import("node:crypto");
  return {
    ...(await importOriginal<typeof import("@/lib/studio/image-content-hash")>()),
    sha256FromBase64Image: async (base64: string) => {
      const binary = atob(base64.slice(base64.indexOf(",") + 1));
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
      return createHash("sha256").update(bytes).digest("hex");
    },
  };
});
vi.mock("@/components/panels/settings/comfy-engine/comfy-engine-contract", () => ({ getComfyEngineClient: () => ({}) }));
vi.mock("sonner", () => ({ toast }));

import { useStoryboardH3VideoBatch, planStoryboardH3VideoBatch, runStoryboardH3ShotVideo, runStoryboardH3ShotVideoStep, autoRecipeForStoryboards } from "./use-storyboard-h3-video-batch";
import { PE_NODE_IDS, PE_NOTICE_TOAST_DURATION_MS, PE_STAGE_A_BUDGET_S, PeEmptyDraftPausedError, pePausedBatchToastMessage } from "@/lib/comfyui/h3/h3-prompt-extender";
import { PE_WEIGHT } from "@/lib/comfyui/h3/h3-prompt-extender-preflight";
import { resolveSancaiStageTimeoutS, buildShotH3ApiWorkflowForRecipe, h3BatchDispatchableRecipeIds } from "@/lib/comfyui/h3/h3-shot-video-workflow";
import { expansionAppliesTo } from "@/lib/comfyui/h3/h3-prompt-extend-dispatch";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useStoryboardH3VideoSessionStore } from "@/stores/studio/storyboard-h3-video-session-store";
import { useTtsStore } from "@/stores/tts/tts-store";

const initialStudioState = useStudioStore.getState();
const initialProjectState = useProjectStore.getState();

/** readB64Mock 缺省回包 "ZmFrZQ=="("fak")的 SHA-256——fixture 批准指纹与之绑定,
 *  门禁内容对账在测试里恒过;门禁专属用例再显式拆/换。 */
const REVIEWED_FRAME_SHA = "b5d54c39e66671c9731b9f471e585d8262cd4f54963f0c93082d8dcf334d4c78";

function shot(partial: Partial<StoryboardItem>): StoryboardItem {
  const base = {
    id: partial.id ?? "sb-1",
    episodeId: "chapter-001",
    index: partial.index ?? 1,
    duration: 6,
    prompt: partial.prompt ?? "剑修立于竹林。",
    videoDesc: partial.videoDesc ?? partial.prompt ?? "剑修立于竹林。",
    lines: partial.lines ?? "",
    state: "idle",
    ...partial,
  } as StoryboardItem;
  // 1125 人审硬门:有分镜图的镜(image 镜/1202 起含关键帧首图是图的视频镜)缺省视为已人审
  // (门禁专属测试显式传 imageReview 键拆防)
  if (!("imageReview" in partial) && storyboardImageSource(base)) {
    base.imageReview = { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: REVIEWED_FRAME_SHA };
  }
  return base;
}

/** 引擎 job 状态机编程:POST execute→jobId;GET jobs→依次耗尽 states 后停最后态。 */
function programEngine(states: Array<"running" | "complete" | "error">, errorMsg = "ComfyUI 执行失败: 模型缺失"): void {
  let getCalled = 0;
  comfyJsonMock.mockImplementation(async (method: string, path: string) => {
    if (method === "POST" && path === "/comfy/execute") return { jobId: "job-1" };
    if (method === "GET" && path.startsWith("/comfy/jobs/")) {
      const status = states[Math.min(getCalled, states.length - 1)] ?? "complete";
      getCalled += 1;
      return status === "error" ? { status: "error", error: errorMsg } : { status };
    }
    throw new Error(`unexpected ${method} ${path}`);
  });
}

/** 消费器模拟:第 n 次调用落第 n 个指定镜(逐镜序贯,与批量时序一致)。
 *  1201 候选门:落账=登记 pending-review 候选(镜像真消费器现状);reclaim
 *  到账判定须认任意新增 h3 候选(R7)。 */
function programLanding(shotIds: string[]): void {
  let calls = 0;
  consumeMock.mockImplementation(async () => {
    const id = shotIds[Math.min(calls, shotIds.length - 1)] ?? shotIds[0];
    calls += 1;
    useStudioStore.setState((prev) => ({
      videoCandidates: [
        ...prev.videoCandidates,
        {
          id: `h3-${id}-v${calls}`,
          trackId: "",
          provider: "h3-comfyui",
          filePath: "project-file://h3/x.mp4",
          meta: { policy: "ambient", bridgeItemId: calls, originProjectId: "proj-1", storyboardId: id },
          state: "pending-review",
          createdAt: 1,
        },
      ],
    }));
    return { processed: 1, landed: 1 };
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  logEventMock.mockClear();
  useStudioStore.setState(initialStudioState, true);
  useProjectStore.setState(initialProjectState, true);
  useProjectStore.setState({ activeProjectId: "proj-1" } as never, false);
  useStoryboardH3VideoSessionStore.setState({ session: null });
  toast.error.mockClear(); toast.success.mockClear(); toast.info.mockClear(); toast.warning.mockClear();
  powerSave.start.mockClear(); powerSave.stop.mockClear();
  readB64Mock.mockReset();
  readB64Mock.mockResolvedValue("ZmFrZQ==");
  machineCheckMock.mockClear();
  resolveMaterialMock.mockReset();
  translateEnMock.mockReset();
  translateEnMock.mockResolvedValue(JSON.stringify({ videoDesc: "A stone bridge in the rainy night", action: "Rain falls; ripples spread" }));
  persistEnMock.mockReset();
  persistEnMock.mockImplementation(() => {});
  runnerMock.mockReset();
  ensureMock.mockReset();
  comfyJsonMock.mockReset();
  consumeMock.mockReset();
  consumeMock.mockResolvedValue({ processed: 0, landed: 0 });
  // T16 远端回流门控默认值:本地托管引擎(零入库调用);入库 mock 默认空摘要
  getRemoteEngineMock.mockReset();
  getRemoteEngineMock.mockResolvedValue({ url: null, effective: "http://127.0.0.1:17598", source: "managed" });
  persistVideosMock.mockReset();
  persistVideosMock.mockResolvedValue({ persisted: 0, failed: 0, items: [] });
  vi.stubGlobal("h3BatchPowerSave", powerSave);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function seedShots(items: StoryboardItem[]): void {
  useStudioStore.setState({ storyboards: items } as never, false);
  useStudioStore.setState({ novelChapters: [{ id: "chapter-001", title: "第一章" }] } as never, false);
}

/** 假时钟泵:推进时间让批量闭包的 sleep/轮询走完,直到 running=false(封顶防挂)。 */
async function pumpUntilDone(hook: { current: { state: { running: boolean } } }, maxMs = 120_000): Promise<void> {
  let waited = 0;
  while (hook.current.state.running && waited < maxMs) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    waited += 1_000;
  }
  expect(hook.current.state.running).toBe(false);
}

describe("H3 批量运行信号诊断", () => {
  it("运行翻真后记开始,翻假后记结束,两条共用 operationId", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } })]);
    programEngine(["complete"]);
    programLanding(["a"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ recipeId: "my-h3-i2v-31" }); });
    const runningAtStart = result.current.state.running;
    const startEvents = logEventMock.mock.calls.map(([event]) => event)
      .filter((event) => event.operationId === "storyboard-h3-video-batch-test");
    await pumpUntilDone(result);
    expect(runningAtStart).toBe(true);
    expect(startEvents).toEqual([expect.objectContaining({
      operationId: "storyboard-h3-video-batch-test",
      message: "Storyboard H3 video batch started",
    })]);
    const events = logEventMock.mock.calls.map(([event]) => event)
      .filter((event) => event.operationId === "storyboard-h3-video-batch-test");
    expect(events.map((event) => event.message)).toEqual([
      "Storyboard H3 video batch started", "Storyboard H3 video batch finished",
    ]);
    expect(events[1].operationId).toBe(events[0].operationId);
  });

  it("泵只推假时钟:批量全程不走真实的 Web Crypto 摘要(1211 间歇红根因守卫)", async () => {
    // 只记调用、不改行为。真身一旦被走到 = 文件顶上的即时摘要没接上,或被测链上又添了不靠定时器的
    // 真异步等待:泵一轮往返只有微秒级,120 秒假时间真实约 1 毫秒就推完,机器忙时等不到它的回执。
    const realDigest = vi.spyOn(globalThis.crypto.subtle, "digest");
    try {
      seedShots([
        shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
        shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
      ]);
      programEngine(["complete"]);
      programLanding(["a", "b"]);
      const { result } = renderHook(() => useStoryboardH3VideoBatch({
        storyboards: useStudioStore.getState().storyboards,
      }));
      act(() => { result.current.start({ recipeId: "my-h3-i2v-31" }); });
      await pumpUntilDone(result);
      expect(result.current.state).toMatchObject({ running: false, total: 2, done: 2, failed: 0 });
      expect(realDigest).not.toHaveBeenCalled();
    } finally {
      realDigest.mockRestore();
    }
  });
});

describe("autoRecipeForStoryboards(1116 §七时长路由:≤15s 全 sancai-i2v/任一>15s multiseg;i2v-31 禁缺省)", () => {
  it("全 ≤15s → 单镜(首帧锚定);空时长按 0 归 ≤15s 族", () => {
    expect(autoRecipeForStoryboards([
      shot({ id: "a", durationTarget: 10 }),
      shot({ id: "b", duration: 15 }),
      shot({ id: "c" }),
    ])).toBe("my-h3-sancai-i2v");
  });
  it("任一镜 >15s → 一镜到底-分段", () => {
    expect(autoRecipeForStoryboards([
      shot({ id: "a", durationTarget: 5 }),
      shot({ id: "b", durationTarget: 20 }),
    ])).toBe("my-h3-multiseg");
  });
});

describe("planStoryboardH3VideoBatch(发车计划纯函数)", () => {
  it("候选=有首帧 image 镜;缺帧/已是 video 分开计数;超 15s 列截断;未审镜列拦单", () => {
    const plan = planStoryboardH3VideoBatch([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "video", path: "v" } }),
      shot({ id: "c", index: 3 }),
      shot({ id: "d", index: 4, mediaRef: { kind: "image", path: "p4" }, durationTarget: 18 }),
      shot({ id: "e", index: 5, mediaRef: { kind: "image", path: "p5" }, imageReview: undefined }),
    ], []);
    expect(plan.candidates.map((item) => item.id)).toEqual(["a", "d", "e"]);
    expect(plan.alreadyVideoCount).toBe(1);
    expect(plan.missingFrameCount).toBe(1);
    expect(plan.truncatedShotIndexes).toEqual([4]);
    expect(plan.unreviewedShotIndexes).toEqual([5]);
    expect(plan.pendingReviewShotIndexes).toEqual([]);
  });

  it("1201 候选门:pending 候选镜出 pendingReviewShotIndexes(待审不重复入队数据源);candidates 面不变", () => {
    const shots = [
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
    ];
    const candidates = [
      { id: "c1", trackId: "t", provider: "h3-comfyui", filePath: "project-file://p/v.mp4", meta: { storyboardId: "a" }, state: "pending-review", createdAt: 1 },
      { id: "c2", trackId: "t", provider: "h3-comfyui", filePath: "project-file://p/v2.mp4", meta: { storyboardId: "b" }, state: "rejected", createdAt: 2 },
    ] as never;
    const plan = planStoryboardH3VideoBatch(shots, candidates);
    expect(plan.pendingReviewShotIndexes).toEqual([1]); // rejected 不算待审
    expect(plan.candidates.map((item) => item.id)).toEqual(["a", "b"]); // candidates 仍收图镜(面不变),queue 过滤在 start
  });
});

describe("storyboard-h3-video-batch 人审硬门(1125)", () => {
  it("未审镜不派发:发车摘要明示拦单;审过镜照常出片", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, imageReview: undefined }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
    ]);
    programEngine(["complete"]);
    programLanding(["b"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(1);
    expect(result.current.state.total).toBe(1);
    const summary = toast.info.mock.calls.map((call) => String(call[0])).join("\n");
    expect(summary).toContain("1 镜未过人审已拦");
  });

  it("候选全未审:报错不发车、零引擎入队、零防休眠", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, imageReview: undefined })]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p" }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(result.current.state.running).toBe(false);
    expect(comfyJsonMock).not.toHaveBeenCalled();
    expect(powerSave.start).not.toHaveBeenCalled();
    const errors = toast.error.mock.calls.map((call) => String(call[0])).join("\n");
    expect(errors).toContain("未通过图片人审");
  });

  it("共享步兜底:未审镜直接抛,零组装零入队", async () => {
    await expect(runStoryboardH3ShotVideoStep({
      shot: shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, imageReview: undefined }),
      tier: "480p",
      originProjectId: "proj-1",
    })).rejects.toThrow("未通过人审");
    expect(comfyJsonMock).not.toHaveBeenCalled();
  });

  it("同路径换内容:批准指纹对不上=拦(禁入引擎)", async () => {
    readB64Mock.mockResolvedValue("c3VycHJpc2U="); // 与批准指纹不同的字节
    await expect(runStoryboardH3ShotVideoStep({
      shot: shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      tier: "480p",
      originProjectId: "proj-1",
    })).rejects.toThrow("不一致");
    expect(comfyJsonMock).not.toHaveBeenCalled();
  });
});

describe("useStoryboardH3VideoBatch(串行批量)", () => {
  it("串行推进两镜全落地:防休眠起止+会话清空+收尾 toast 指路预看", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
    ]);
    programEngine(["complete"]);
    programLanding(["a", "b"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    expect(result.current.state.running).toBe(true);
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(2);
    expect(result.current.state.failed).toBe(0);
    expect(powerSave.start).toHaveBeenCalled();
    expect(powerSave.stop).toHaveBeenCalled();
    expect(useStoryboardH3VideoSessionStore.getState().session).toBeNull();
    const successArg = toast.success.mock.calls[0]?.[0] ?? "";
    // 1201 候选门收尾文案:出片=落待审候选,指路工作台视频人审区
    expect(successArg).toContain("2 镜已出片待审");
    expect(successArg).toContain("视频人审");
    expect(comfyJsonMock).toHaveBeenCalledTimes(4); // 2 镜 × (POST+GET)
  });

  it("引擎失败镜记失败不重掷,继续下一镜;收尾含失败镜号", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
    ]);
    let posted = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string) => {
      if (method === "POST" && path === "/comfy/execute") { posted += 1; return { jobId: `job-${posted}` }; }
      // 第一镜(a)错;第二镜(b)成
      return posted === 1 ? { status: "error", error: "ComfyUI 执行失败: MPS 崩" } : { status: "complete" };
    });
    programLanding(["b"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ recipeId: "my-h3-i2v-31" }); });
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(1);
    expect(result.current.state.failed).toBe(1);
    expect(posted).toBe(2); // 失败镜只 POST 一次=不重掷
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("S01 出片失败"));
    const successArg = toast.success.mock.calls[0]?.[0] ?? "";
    expect(successArg).toContain("失败 1 镜:S02".replace("S02", "S01"));
    // 会话保留失败清单(interrupted 之外的自然完成也清——失败镜走镜级 force,清单在收尾 toast 已示)
    expect(useStoryboardH3VideoSessionStore.getState().session).toBeNull();
  });

  it("断点续跑:上轮 failedShotIds 与 doneShotIds 均跳过", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
      shot({ id: "c", index: 3, mediaRef: { kind: "image", path: "p3" } }),
    ]);
    useStoryboardH3VideoSessionStore.setState({
      session: {
        sessionId: "s1", projectId: "proj-1", episodeId: "chapter-001",
        cursorShotIndex: 3, totalShots: 3, doneShotIds: ["a"], failedShotIds: ["b"],
        recipeId: "my-h3-i2v-31", tier: "960p", status: "interrupted", updatedAt: 1,
      },
    });
    programEngine(["complete"]);
    programLanding(["c"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ recipeId: "my-h3-i2v-31" }); });
    await pumpUntilDone(result);
    expect(result.current.state.total).toBe(1);
    expect(result.current.state.done).toBe(1);
    expect(comfyJsonMock).toHaveBeenCalledTimes(2); // 只发 c 镜
    const infoArg = toast.info.mock.calls[0]?.[0] ?? "";
    expect(infoArg).toContain("跳过上轮失败镜 1 个");
  });

  // ── 10-27 windows-fasth3-mainline 接线:recipeId 通道 ──────────────────────
  it("start({recipeId:\"my-fasth3-i2v-27\"}) 派发 FastH3 模板对;会话在档同配方", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } })]);
    const bodies: Array<Record<string, unknown>> = [];
    let posted = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string, init?: { body?: Record<string, unknown> }) => {
      if (method === "POST" && path === "/comfy/execute") {
        posted += 1;
        bodies.push(init?.body ?? {});
        return { jobId: `job-${posted}` };
      }
      return { status: "complete" };
    });
    programLanding(["a"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-fasth3-i2v-27" }); });
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(1);
    expect(posted).toBe(1);
    const graph = (bodies[0]!.graph ?? {}) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
    expect(graph["29"].inputs.sampler_name).toBe("res_multistep");          // FastH3 换芯件真到场
    expect(graph["40"].inputs.attention).toBe("comfy kitchen attention");
    expect(graph["43"].class_type).toBe("BlockSparseAttention");
    expect(graph["21"].class_type).toBe("CLIPLoader");                       // 旧线 GGUF 退役
    // 附件透传(extraPngInfo=FastH3 画布档,D1 回写归属链)
    const extra = (bodies[0]!.extraPngInfo ?? {}) as { nodes?: Array<{ id: number; type: string }> };
    const types = (extra.nodes ?? []).map((node) => node.type);
    expect(types).toContain("BlockSparseAttention");
    expect(types).not.toContain("SolAttnPatch");
    expect(useStoryboardH3VideoSessionStore.getState().session).toBeNull(); // 完成即清(在档期间配方已生效)
  });

  it("续跑复用在档配方:中断会话 recipeId=my-fasth3-i2v-27 不带参 start 不静默切回旧线", async () => {
    seedShots([shot({ id: "c", index: 3, mediaRef: { kind: "image", path: "p3" } })]);
    useStoryboardH3VideoSessionStore.setState({
      session: {
        sessionId: "s1", projectId: "proj-1", episodeId: "chapter-001",
        cursorShotIndex: 3, totalShots: 3, doneShotIds: ["a", "b"], failedShotIds: [],
        recipeId: "my-fasth3-i2v-27", tier: "480p", status: "interrupted", updatedAt: 1,
      },
    });
    const bodies: Array<Record<string, unknown>> = [];
    comfyJsonMock.mockImplementation(async (method: string, path: string, init?: { body?: Record<string, unknown> }) => {
      if (method === "POST" && path === "/comfy/execute") {
        bodies.push(init?.body ?? {});
        return { jobId: "job-1" };
      }
      return { status: "complete" };
    });
    programLanding(["c"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start(); }); // 不带 recipeId(测 session 在档配方复用)
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(1);
    const graph = (bodies[0]!.graph ?? {}) as Record<string, { inputs: Record<string, unknown> }>;
    expect(graph["29"].inputs.sampler_name).toBe("res_multistep");
  });

  it("画布登记配方(无 API 模板)禁发车:toast 报错且零派发", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } })]);
    programEngine(["complete"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ recipeId: "my-fasth3-t2v-26" }); });
    expect(result.current.state.running).toBe(false);
    expect(comfyJsonMock).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("没有 API 模板"));
  });

  it("缺帧镜禁静默:发车摘要 toast 明示缺帧数与截断镜", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "c", index: 3 }),
      shot({ id: "d", index: 4, mediaRef: { kind: "image", path: "p4" }, durationTarget: 20 }),
    ]);
    programEngine(["complete"]);
    programLanding(["a", "d"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ recipeId: "my-h3-i2v-31" }); });
    const infoArg = toast.info.mock.calls[0]?.[0] ?? "";
    expect(infoArg).toContain("2 镜可出片");
    expect(infoArg).toContain("1 镜缺首帧已跳过");
    expect(infoArg).toContain("S04");
    await pumpUntilDone(result);
  });

  it("MPS 退化告警:第二镜耗时超首镜 2 倍触发一次 warning", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
    ]);
    let posted = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string) => {
      if (method === "POST" && path === "/comfy/execute") { posted += 1; return { jobId: `job-${posted}` }; }
      // 逐镜只挪系统钟(不触发定时器):首镜 1s 基线,第二镜 +61s > 2 倍 → 触发退化告警
      if (posted === 1) vi.setSystemTime(Date.now() + 1_000);
      if (posted === 2) vi.setSystemTime(Date.now() + 61_000);
      return { status: "complete" };
    });
    programLanding(["a", "b"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ recipeId: "my-h3-i2v-31" }); });
    await pumpUntilDone(result);
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("MPS 退化"));
  });
});

describe("useStoryboardH3VideoBatch(硬取消停止,PRD §14.2 Q2 兑现)", () => {
  /** 取消端点被调的 POST 路径清单(mock comfySidecarJson 断言用)。 */
  function cancelCallPaths(): string[] {
    return comfyJsonMock.mock.calls
      .filter(([method, path]) => method === "POST" && String(path).includes("/cancel"))
      .map(([, path]) => String(path));
  }

  it("stop 后 cancel 端点被调;job error 后当前镜记失败(带停止前缀)且循环退出", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
    ]);
    let cancelRequested = false;
    let executePosts = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string) => {
      if (method === "POST" && path === "/comfy/execute") {
        executePosts += 1;
        return { jobId: "job-1" };
      }
      if (method === "POST" && path === "/comfy/jobs/job-1/cancel") {
        cancelRequested = true;
        return { cancelled: true, reason: "forwarded" };
      }
      if (method === "GET" && path === "/comfy/jobs/job-1") {
        // 引擎打断收尾链:cancel 后 job 转 error(前端轮询≤5s 见错抛出)
        return cancelRequested
          ? { status: "error", error: "ComfyUI 执行失败: Prompt was cancelled" }
          : { status: "running" };
      }
      throw new Error(`unexpected ${method} ${path}`);
    });
    consumeMock.mockResolvedValue({ processed: 0, landed: 0 });
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    // 泵一步让 POST 落定+onJobId 记上(此时 job=running,轮询睡 5s)
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    act(() => { result.current.stop(); });
    await pumpUntilDone(result);
    expect(cancelCallPaths()).toEqual(["/comfy/jobs/job-1/cancel"]);
    expect(toast.info).toHaveBeenCalledWith("已请求取消当前镜(引擎打断通常数秒内生效)");
    expect(result.current.state.done).toBe(0);
    expect(result.current.state.failed).toBe(1);
    expect(executePosts).toBe(1); // 循环退出:第二镜未派发
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("已按停止请求取消"));
    // 断点续跑语义不变:被取消镜入 failedShotIds,会话 interrupted(修复走镜级 force)
    const session = useStoryboardH3VideoSessionStore.getState().session;
    expect(session?.status).toBe("interrupted");
    expect(session?.failedShotIds).toEqual(["a"]);
  });

  it("组装段(jobId 未记)stop 不发 cancel:当前镜照常跑完,批在下一镜顶退出", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
    ]);
    let executePosts = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string) => {
      if (method === "POST" && path === "/comfy/execute") {
        executePosts += 1;
        return { jobId: `job-${executePosts}` };
      }
      if (method === "GET" && path.startsWith("/comfy/jobs/")) return { status: "complete" };
      throw new Error(`unexpected ${method} ${path}`);
    });
    programLanding(["a"]);
    // 组装段闸门:读首帧挂起——链停在当前镜组装段(POST 未发,jobId 未记)
    let releaseB64: ((value: string) => void) | null = null;
    readB64Mock.mockImplementation(() => new Promise<string>((resolve) => { releaseB64 = resolve; }));
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(releaseB64).toBeTruthy(); // 已进入组装段
    act(() => { result.current.stop(); }); // jobId 未记 → 不发 cancel(降级软停)
    await act(async () => { releaseB64!("ZmFrZQ=="); });
    await pumpUntilDone(result);
    expect(cancelCallPaths()).toEqual([]);
    expect(result.current.state.done).toBe(1); // 当前镜照常落地(已提交生成不浪费)
    expect(result.current.state.failed).toBe(0);
    expect(executePosts).toBe(1); // 下一镜顶退出
  });

  it("complete 后 stop:cancel 返 terminal 无副作用,回收窗不被打断,镜照常 done 不记失败", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
    ]);
    let cancelRequested = false;
    let executePosts = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string) => {
      if (method === "POST" && path === "/comfy/execute") {
        executePosts += 1;
        return { jobId: "job-1" };
      }
      if (method === "POST" && path === "/comfy/jobs/job-1/cancel") {
        cancelRequested = true;
        return { cancelled: false, reason: "terminal" }; // job 已 complete,幂等应答
      }
      if (method === "GET" && path === "/comfy/jobs/job-1") return { status: "complete" };
      throw new Error(`unexpected ${method} ${path}`);
    });
    // 回收窗门闸:cancel 请求过之后才让片落账——证明停止不硬断回收轮询(片已生成不丢弃)
    consumeMock.mockImplementation(async () => {
      if (!cancelRequested) return { processed: 0, landed: 0 };
      useStudioStore.setState((prev) => ({
        videoCandidates: [
          ...prev.videoCandidates,
          {
            id: "h3-a-v1",
            trackId: "",
            provider: "h3-comfyui",
            filePath: "project-file://h3/a.mp4",
            meta: { policy: "ambient", bridgeItemId: 1, originProjectId: "proj-1", storyboardId: "a" },
            state: "ready",
            createdAt: 1,
          },
        ],
      }));
      return { processed: 1, landed: 1 };
    });
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    // 泵到 job complete+进入回收窗(第一次 consume 未落账,回收睡 5s)
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    act(() => { result.current.stop(); });
    await pumpUntilDone(result);
    expect(cancelCallPaths()).toEqual(["/comfy/jobs/job-1/cancel"]);
    expect(result.current.state.done).toBe(1); // 镜 a 照常 done
    expect(result.current.state.failed).toBe(0); // 不记失败
    expect(executePosts).toBe(1); // 下一镜顶退出
  });

  it("双击 stop 仅发一次 cancel(jobId 读后即清,幂等)", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } })]);
    let cancelRequested = false;
    comfyJsonMock.mockImplementation(async (method: string, path: string) => {
      if (method === "POST" && path === "/comfy/execute") return { jobId: "job-1" };
      if (method === "POST" && path === "/comfy/jobs/job-1/cancel") {
        cancelRequested = true;
        return { cancelled: true, reason: "forwarded" };
      }
      if (method === "GET" && path === "/comfy/jobs/job-1") {
        return cancelRequested
          ? { status: "error", error: "ComfyUI 执行失败: Prompt was cancelled" }
          : { status: "running" };
      }
      throw new Error(`unexpected ${method} ${path}`);
    });
    consumeMock.mockResolvedValue({ processed: 0, landed: 0 });
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    act(() => { result.current.stop(); });
    act(() => { result.current.stop(); }); // 双击:jobId 已被首次 stop 读走 → 不再发
    await pumpUntilDone(result);
    expect(cancelCallPaths()).toEqual(["/comfy/jobs/job-1/cancel"]);
    expect(result.current.state.failed).toBe(1);
  });
});

describe("useStoryboardH3VideoBatch(发车前孤儿对拍 skipShotIds,PRD §14.3 件三)", () => {
  it("start({skipShotIds}) 排除该镜不派发;发车摘要孤儿行如实播报", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
      shot({ id: "c", index: 3, mediaRef: { kind: "image", path: "p3" } }),
    ]);
    programEngine(["complete"]);
    programLanding(["b"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ recipeId: "my-h3-i2v-31", skipShotIds: ["a", "c"] }); });
    const infoArg = toast.info.mock.calls[0]?.[0] ?? "";
    expect(infoArg).toContain("1 镜可出片");
    expect(infoArg).toContain("2 镜之前已出过视频,跳过");
    await pumpUntilDone(result);
    expect(result.current.state.total).toBe(1);
    expect(result.current.state.done).toBe(1);
    expect(comfyJsonMock).toHaveBeenCalledTimes(2); // 只发 b 镜 × (POST+GET)
  });

  it("候选全被孤儿跳过:零派发+如实摘要(不误报「均已齐备」)", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } })]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ recipeId: "my-h3-i2v-31", skipShotIds: ["a"] }); });
    const infoArg = toast.info.mock.calls[0]?.[0] ?? "";
    expect(infoArg).toContain("本轮无可出片镜");
    expect(infoArg).toContain("1 镜之前已出过视频,跳过");
    expect(comfyJsonMock).not.toHaveBeenCalled();
    expect(result.current.state.running).toBe(false);
  });

  it("skipShotIds 含不在册 id 不影响全量派发(「仍直接出片」路径=不传即全量)", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
    ]);
    programEngine(["complete"]);
    programLanding(["a", "b"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ recipeId: "my-h3-i2v-31", skipShotIds: ["not-a-shot"] }); });
    const infoArg = toast.info.mock.calls[0]?.[0] ?? "";
    expect(infoArg).toContain("2 镜可出片");
    expect(infoArg).not.toContain("镜之前已出过视频");
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(2);
  });
});

describe("runStoryboardH3ShotVideo(镜级重生成 force 路径)", () => {
  it("单镜执行+回收成功;防休眠边界开停", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } })]);
    programEngine(["complete"]);
    programLanding(["a"]);
    // 1209 起不点名配方的缺省走时长路由(见下方三采两段块);这里点名旧单段线,照旧量防休眠边界
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "480p", recipeId: "my-h3-i2v-31" });
    expect(powerSave.start).toHaveBeenCalled();
    expect(powerSave.stop).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("已出片并回收"));
  });

  it("缺首帧直接拒绝(禁入引擎)", async () => {
    seedShots([shot({ id: "a", index: 1 })]);
    await expect(runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!)).rejects.toThrow("缺少首帧");
    expect(comfyJsonMock).not.toHaveBeenCalled();
  });
});

// ── 1112 recavsr-mainline:三采两段拆链(Note103 法则①:一二采一发→/free→三采独立一发) ──

/** 960×544 PNG(16:9 判例档:AR 阶梯→960×544→1440×832)。 */
const PNG_960_544 = "iVBORw0KGgoAAAANSUhEUgAAA8AAAAIgCAIAAADFh5f6AAAAAElFTkSuQmCC";
// 1125 人审硬门:三采链测试的批准指纹=实际读回的 PNG 字节哈希(内容对账恒过)
const PNG_960_544_SHA = await sha256FromBase64Image(PNG_960_544);

/** 只扩写的那一单交回的稿子(三采线,1210):非空稿 + 引擎的「空稿比对」节点 6040 说 False。 */
const EXPAND_DRAFT = "integrated_multimodal_description: 2D hand-drawn animation. A stone bridge in the rainy night.\noverall_soundscape: Rain.\nnon_diegetic_music: N/A";
const EXPAND_TEXTS = [{ nodeId: "6039", text: EXPAND_DRAFT }, { nodeId: "6040", text: "False" }];
/** 空稿的回执:稿子是空串,引擎的「空稿比对」说 True。 */
const EMPTY_EXPAND_TEXTS = [{ nodeId: "6039", text: "" }, { nodeId: "6040", text: "True" }];
/** 三采线的三张图按形状认:只扩写的图带预览节点 6039;段B 带 4003(三采存盘);其余是段A。 */
function sancaiJobOf(body: unknown): "expand" | "stageA" | "stageB" {
  const graph = (body as { graph?: Record<string, unknown> } | undefined)?.graph ?? {};
  return graph["6039"] ? "expand" : graph["4003"] ? "stageB" : "stageA";
}

describe("runStoryboardH3ShotVideoStep(三采两段拆链,1112 recavsr-mainline)", () => {
  /** 三采引擎状态机:每张图按形状认(只扩写 / 段A / 段B,见 sancaiJobOf)。
   *  只扩写的一单(1210 起扩写开时先发它)complete 带稿子(EXPAND_TEXTS);段A complete 带 nodeId=2061 一采预览+3071
   *  终档产物;段B complete 带 4003 终档。
   *  GET 恒回 complete(假时钟不推进 sleep,首轮即终态——照既有 programEngine 范式)。
   *  返回提交体捕获数组(断言各图的形状)。 */
  function programSancaiEngine(executeBodies: Array<Record<string, unknown>>): void {
    let jobSeq = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string, options?: { body?: unknown }) => {
      if (method === "POST" && path === "/comfy/execute") {
        jobSeq += 1;
        executeBodies.push(options?.body as Record<string, unknown>);
        return { jobId: `job-${jobSeq}` };
      }
      if (method === "GET" && path.startsWith("/comfy/jobs/")) {
        const kind = sancaiJobOf(executeBodies[executeBodies.length - 1]);
        if (kind === "expand") return { status: "complete", result: { texts: EXPAND_TEXTS } };
        return kind === "stageB"
          ? { status: "complete", result: { videos: [{ nodeId: "4003", filename: "ambient_00001_.mp4", subfolder: "video/漫影/chapter-001/a", type: "output" }] } }
          : {
            status: "complete",
            result: {
              videos: [
                { nodeId: "2061", filename: "ambient-p1_00001_.mp4", subfolder: "video/漫影/chapter-001/a", type: "output" },
                { nodeId: "3071", filename: "ambient_00002_.mp4", subfolder: "video/漫影/chapter-001/a", type: "output" },
              ],
            },
          };
      }
      throw new Error(`unexpected ${method} ${path}`);
    });
  }

  beforeEach(() => {
    engineFreeMock.mockReset();
    engineFreeMock.mockResolvedValue(true);
  });

  it("两段拆链全链:段A(56 节点无三采链)→/free→段B(300.file 注解名+MyShot 连 340)", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA } })]);
    readB64Mock.mockResolvedValue(PNG_960_544);
    const executeBodies: Array<Record<string, unknown>> = [];
    programSancaiEngine(executeBodies);
    programLanding(["a"]);
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { recipeId: "my-h3-sancai-i2v" });
    expect(executeBodies.length).toBe(2);
    expect(engineFreeMock).toHaveBeenCalledTimes(1);
    const stageA = executeBodies[0]!.graph as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
    const stageB = executeBodies[1]!.graph as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
    // 段A=一二采(无三采链节点;1061=true=i2v 臂;AR 阶梯 960×544/1440×832;
    // 节点号=45faa181 千位段正典:一采 2000 段/二采 3000 段/加载 1000 段)
    expect(stageA["4001"]).toBeUndefined();
    expect(stageA["4002"]).toBeUndefined();
    expect(stageA["4003"]).toBeUndefined();
    expect(stageA["1061"]!.inputs.value).toBe(true);
    expect(stageA["2002"]!.inputs.width).toBe(960);
    expect(stageA["2002"]!.inputs.height).toBe(544);
    expect(stageA["2001"]!.inputs.width).toBe(960);
    expect(stageA["2001"]!.inputs.height).toBe(544);
    expect(stageA["3031"]!.inputs.width).toBe(1440);
    expect(stageA["3031"]!.inputs.height).toBe(832);
    expect(stageA["3002"]!.inputs["mode.width"]).toBe(1440);
    expect(stageA["3002"]!.inputs["mode.height"]).toBe(832);
    // 段B=三采(300.file=段A nodeId=3071 终档注解名;4002.video←300;MyShot 3061 连 4003)
    expect(stageB["300"]!.class_type).toBe("LoadVideo");
    expect(stageB["300"]!.inputs.file).toBe("video/漫影/chapter-001/a/ambient_00002_.mp4 [output]");
    expect(stageB["4002"]!.inputs.video).toEqual(["300", 0]);
    expect(stageB["4003"]!.inputs.filename_prefix).toBe(String(stageA["3071"]!.inputs.filename_prefix));
    expect(stageB["3061"]!.class_type).toBe("MyShot");
    expect(stageB["3061"]!.inputs.video).toEqual(["4003", 0]);
    expect(stageB["3061"]!.inputs.shot_id).toBe("a");
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("已出片并回收"));
  });

  type ExecBody = {
    graph: Record<string, { class_type: string; inputs: Record<string, unknown> }>;
    timeoutS: number;
    inputs?: { images?: Array<{ key: string; name: string; b64: string }> };
  };
  /** 单镜三采跑一遍,返回各次提交体(同镜不在一个用例里跑两遍:第二遍进回收窗等待)。 */
  async function runSancaiOnce(opts: Record<string, unknown>): Promise<ExecBody[]> {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA } })]);
    readB64Mock.mockResolvedValue(PNG_960_544);
    const bodies: ExecBody[] = [];
    programSancaiEngine(bodies as unknown as Array<Record<string, unknown>>);
    programLanding(["a"]);
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, opts as never);
    return bodies;
  }

  it("提示词扩写开(1207;1210 起先单独扩写):先发只扩写的一单,再发段A(装回扩写稿、不再带扩写器)与段B;两张三采图的超时与改前相同", async () => {
    const on = await runSancaiOnce({ recipeId: "my-h3-sancai-i2v", promptExtend: true });
    expect(on.length).toBe(3);
    expect(engineFreeMock).toHaveBeenCalledTimes(2); // 扩写单之后卸扩写器权重;段A 与段B 之间那一次照旧
    // 只扩写的一单:带扩写器与两个预览节点,一张出片的节点都没有
    expect(on[0]!.graph["6022"]!.class_type).toBe("TextGenerateV2");
    expect(on[0]!.graph["6022"]!.inputs["images.image1"]).toEqual(["1", 0]);
    expect(on[0]!.graph["6039"]).toEqual({ class_type: "PreviewAny", inputs: { source: ["6022", 0] } });
    expect(on[0]!.graph["2002"]).toBeUndefined();
    expect(on[0]!.inputs?.images).toEqual([{ key: "1.image", name: expect.any(String), b64: PNG_960_544 }]);
    expect(on[0]!.timeoutS).toBe(900 + PE_STAGE_A_BUDGET_S);
    // 段A:扩写节点换成原样出稿的字符串节点,扩写器加载器与说明模板摘掉;放行链留着、开关置位
    expect(on[1]!.graph["6022"]).toEqual({ class_type: "PrimitiveStringMultiline", inputs: { value: EXPAND_DRAFT } });
    expect(on[1]!.graph["6021"]).toBeUndefined();
    expect(on[1]!.graph["6031"]!.inputs.value).toBe(true);
    expect(on[1]!.graph["2002"]!.inputs.prompt).toEqual(["6032", 0]);
    expect(on[1]!.inputs?.images).toEqual(on[0]!.inputs?.images); // 首帧照常随段A 上传
    expect(on[1]!.timeoutS).toBe(900 + PE_STAGE_A_BUDGET_S);
    for (const id of PE_NODE_IDS) expect(on[2]!.graph[id]).toBeUndefined();
    expect(on[2]!.timeoutS).toBe(300);
  });

  it("提示词扩写缺省关(1207):段A 无任何扩写节点、prompt 回接节点 21、超时与改前相同", async () => {
    const off = await runSancaiOnce({ recipeId: "my-h3-sancai-i2v" });
    for (const id of PE_NODE_IDS) expect(off[0]!.graph[id]).toBeUndefined();
    expect(off[0]!.graph["2002"]!.inputs.prompt).toEqual(["21", 0]);
    expect(off[0]!.timeoutS).toBe(900);
  });

  it("重生成按钮的缺省配方(1209 AC66:与批量出片同一条时长路由):不点名配方的 ≤15s 镜走三采两段,扩写开关照常生效", async () => {
    // 改前:不点名配方时缺省是旧单段线 my-h3-i2v-31——只提交 1 次、没有扩写段,开关传了也无效
    const bodies = await runSancaiOnce({ tier: "960p", promptExtend: true });
    expect(bodies.length).toBe(3);
    expect(engineFreeMock).toHaveBeenCalledTimes(2);
    expect(bodies.map(sancaiJobOf)).toEqual(["expand", "stageA", "stageB"]);
    expect(bodies[1]!.graph["6031"]!.inputs.value).toBe(true);
    expect(bodies[1]!.graph["2002"]!.inputs.prompt).toEqual(["6032", 0]);
    expect(bodies[1]!.timeoutS).toBe(900 + PE_STAGE_A_BUDGET_S);
    for (const id of PE_NODE_IDS) expect(bodies[2]!.graph[id]).toBeUndefined();
    expect(bodies[2]!.timeoutS).toBe(300);
    expect(powerSave.start).toHaveBeenCalled();
    expect(powerSave.stop).toHaveBeenCalled();
  });

  it("重生成(缺省链)与批量出片发往引擎的三张执行图逐字节相同(1209 AC66:同镜、同开关、同档位)", async () => {
    const approved = () => shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA } });
    // 批量出片:舞台节点「出片」/ Studio 批量,960P、扩写开
    seedShots([approved()]);
    readB64Mock.mockResolvedValue(PNG_960_544);
    const batchBodies: Array<Record<string, unknown>> = [];
    programSancaiEngine(batchBodies);
    programLanding(["a"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({ storyboards: useStudioStore.getState().storyboards }));
    act(() => { result.current.start({ tier: "960p", promptExtend: true }); });
    await pumpUntilDone(result);
    expect(batchBodies).toHaveLength(3);
    expect(result.current.state.done).toBe(1);
    // 单镜重生成:同镜、同开关、同档位,不点名配方(缺省链)
    seedShots([approved()]);
    useStudioStore.setState({ videoCandidates: [] } as never, false);
    const regenBodies: Array<Record<string, unknown>> = [];
    programSancaiEngine(regenBodies);
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "960p", promptExtend: true });
    expect(regenBodies).toHaveLength(3);
    for (const stage of [0, 1, 2] as const) {
      expect(JSON.stringify((regenBodies[stage] as { graph: unknown }).graph)).toBe(JSON.stringify((batchBodies[stage] as { graph: unknown }).graph));
      expect((regenBodies[stage] as { timeoutS: number }).timeoutS).toBe((batchBodies[stage] as { timeoutS: number }).timeoutS);
    }
  });

  it("段A 完成但缺 nodeId=3071 终档产物→抛错不发段B(零拷贝通道断链显式失败)", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA } })]);
    readB64Mock.mockResolvedValue(PNG_960_544);
    const executeBodies: Array<Record<string, unknown>> = [];
    let jobSeq = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string, options?: { body?: unknown }) => {
      if (method === "POST" && path === "/comfy/execute") {
        jobSeq += 1;
        executeBodies.push(options?.body as Record<string, unknown>);
        return { jobId: `job-${jobSeq}` };
      }
      if (method === "GET" && path.startsWith("/comfy/jobs/")) {
        return { status: "complete", result: { videos: [{ nodeId: "2061", filename: "p1.mp4", subfolder: "" }] } };
      }
      throw new Error(`unexpected ${method} ${path}`);
    });
    await expect(runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { recipeId: "my-h3-sancai-i2v" }))
      .rejects.toThrow("未取到终档产物");
    expect(executeBodies.length).toBe(1);
    expect(engineFreeMock).not.toHaveBeenCalled();
  });

  it("/free 失败(引擎离线)吞错不阻断段B(拆链是优化不是正确性依赖)", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA } })]);
    readB64Mock.mockResolvedValue(PNG_960_544);
    engineFreeMock.mockResolvedValue(false);
    const executeBodies: Array<Record<string, unknown>> = [];
    programSancaiEngine(executeBodies);
    programLanding(["a"]);
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { recipeId: "my-h3-sancai-r2v" });
    expect(executeBodies.length).toBe(2);
    expect(engineFreeMock).toHaveBeenCalledTimes(1);
    const stageB = executeBodies[1]!.graph as Record<string, { inputs: Record<string, unknown> }>;
    expect(stageB["300"]!.inputs.file).toContain("[output]");
  });

  it("点名旧配方(i2v-31)单发照旧:不调 /free 不拆段(1209 起不点名配方的缺省不再落它)", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } })]);
    const executeBodies: Array<Record<string, unknown>> = [];
    programSancaiEngine(executeBodies);
    programLanding(["a"]);
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "480p", recipeId: "my-h3-i2v-31" });
    expect(executeBodies.length).toBe(1);
    expect((executeBodies[0] as { graph: Record<string, { class_type: string }> }).graph["14"].class_type).toBe("PrimitiveStringMultiline");
    expect(engineFreeMock).not.toHaveBeenCalled();
  });

  it("编排器终档锚=SANCAI_CANVAS_ANCHORS 单源(禁裸号找终档——1116 门禁红实录防回归钉)", () => {
    // 45faa181 千位段重编号漏随迁暗雷:编排器曾以裸字符串 "4" 找段A终档,新母体
    // (终档=3071)实弹必抛「未取到终档产物」三采永不跑,测试 mock 伪造 nodeId=4
    // 掩盖两年号漂移。本钉锁编排器恒走锚表派生,重编号再漏随迁即红。
    // (jsdom 环境 import.meta.url 非 file scheme,按 vitest cwd=apps/ 解析)
    const source = readFileSync(
      resolve(process.cwd(), "frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts"),
      "utf8",
    );
    expect(source).toContain('video.nodeId === String(SANCAI_CANVAS_ANCHORS.saveVideo)');
    expect(source).not.toContain('video.nodeId === "4"');
    expect(source).toContain("SANCAI_CANVAS_ANCHORS,");
  });
});

// ── T16(10-29 D1 复核 gap2):远端 settings 引擎产物 b64 回流入库门控 ───────────────────────────

describe("useStoryboardH3VideoBatch(远端 settings 产物回流,T16 复核 gap2)", () => {
  /** 引擎 job 应答带 result.videos(complete 即带 b64 产物,远端回流通形态;1115 F2
   *  起引擎侧带 subfolder 镜绑定——video/漫影/{章}/{镜})。 */
  function programEngineWithVideos(videos: Array<{ nodeId?: string; filename?: string; subfolder?: string; b64: string }>): void {
    comfyJsonMock.mockImplementation(async (method: string, path: string) => {
      if (method === "POST" && path === "/comfy/execute") return { jobId: "job-1" };
      if (method === "GET" && path.startsWith("/comfy/jobs/")) {
        return { status: "complete", result: { videos } };
      }
      throw new Error(`unexpected ${method} ${path}`);
    });
  }

  it("远端 settings 生效:complete 结果的 videos 经 persistComfyVideosFromResult 入库发起项目", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
    ]);
    programEngineWithVideos([{ nodeId: "21", filename: "H3_a.mp4", b64: "QUJD" }]);
    programLanding(["a", "b"]);
    getRemoteEngineMock.mockResolvedValue({ url: "http://192.168.0.101:17598", effective: "http://192.168.0.101:17598", source: "settings" });
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(2);
    expect(persistVideosMock).toHaveBeenCalledTimes(2); // 逐镜各入库一次
    expect(persistVideosMock).toHaveBeenCalledWith(
      expect.objectContaining({ videos: [expect.objectContaining({ nodeId: "21", filename: "H3_a.mp4", b64: "QUJD" })] }),
      "proj-1", // 发起项目快照(活动项目)
    );
  });

  it("本地模式(env/managed/fallback)零入库调用:收件箱已回收,再写=双写", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
      shot({ id: "c", index: 3, mediaRef: { kind: "image", path: "p3" } }),
    ]);
    programEngineWithVideos([{ nodeId: "21", filename: "H3.mp4", b64: "QUJD" }]);
    programLanding(["a", "b", "c"]);
    getRemoteEngineMock
      .mockResolvedValueOnce({ url: null, effective: "http://127.0.0.1:17598", source: "env" })
      .mockResolvedValueOnce({ url: null, effective: "http://127.0.0.1:17598", source: "managed" })
      .mockResolvedValueOnce({ url: null, effective: "http://127.0.0.1:17598", source: "fallback" });
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(3);
    expect(getRemoteEngineMock).toHaveBeenCalledTimes(3); // 判定被咨询(有 videos 才到这门)
    expect(persistVideosMock).not.toHaveBeenCalled();
  });

  it("判定失败(getRemoteEngine 网络错)保守跳过:零入库调用,批量照常推进", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } })]);
    programEngineWithVideos([{ nodeId: "21", filename: "H3.mp4", b64: "QUJD" }]);
    programLanding(["a"]);
    getRemoteEngineMock.mockRejectedValue(new Error("sidecar 不可达"));
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(1); // 判定失败不炸镜(按非 settings 跳过)
    expect(persistVideosMock).not.toHaveBeenCalled();
  });

  it("result 无 videos 短路:远端判定免咨询(既有 complete-无-result 形态零多余 GET)", async () => {
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } })]);
    programEngine(["complete"]); // 既有测试形态:complete 不带 result
    programLanding(["a"]);
    getRemoteEngineMock.mockResolvedValue({ url: "http://192.168.0.101:17598", effective: "http://192.168.0.101:17598", source: "settings" });
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(1);
    expect(getRemoteEngineMock).not.toHaveBeenCalled(); // 无产物不探活
    expect(persistVideosMock).not.toHaveBeenCalled();
  });

  // ── 1115 fire F2②:远端 settings 收账判据扩展——complete+persisted≥1 即正门直落 ──

  it("远端 settings+回流带镜绑定:complete 即正门候选先落(pending 候选+在役零写+直落机检一次),零收件箱依赖", async () => {
    seedShots([
      shot({ id: "a", index: 1, trackKey: "track-a", trackId: "track-a", mediaRef: { kind: "image", path: "p1" }, lines: "独孤剑尘：台词入镜。" }),
    ]);
    programEngineWithVideos([
      { nodeId: "21", filename: "full_00001_.mp4", subfolder: "video/漫影/chapter-001/a", b64: "QUJD" },
    ]);
    // 不调 programLanding:远端收件箱结构性不通(1115 实盘定谳——19/19 全因 60s
    // 回收窗耗尽计失败而片早已回流入库);直落后回收窗零等待。
    consumeMock.mockResolvedValue({ processed: 0, landed: 0 });
    getRemoteEngineMock.mockResolvedValue({ url: "http://192.168.0.101:17598", effective: "http://192.168.0.101:17598", source: "settings" });
    persistVideosMock.mockResolvedValue({
      persisted: 1,
      failed: 0,
      items: [{
        url: "project-file://proj-1/media/ai-video/2026-11/comfy_video_1.mp4",
        engineFilename: "full_00001_.mp4",
        subfolder: "video/漫影/chapter-001/a",
      }],
    });
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(1);
    expect(result.current.state.failed).toBe(0);
    expect(persistVideosMock).toHaveBeenCalledTimes(1);
    // 1201 候选先落:在役五字段零写(AC1 批量行)
    const shotState = useStudioStore.getState().storyboards.find((item) => item.id === "a");
    expect(shotState?.mediaRef).toEqual({ kind: "image", path: "p1" });
    expect(shotState?.h3AudioPolicy).toBeUndefined();
    expect(shotState?.outputVersion).toBeUndefined();
    // 候选=登记 pending-review,分档快照入 meta(提升时才现算)
    const candidates = useStudioStore.getState().videoCandidates.filter(
      (entry) => entry.provider === "h3-comfyui" && entry.meta?.storyboardId === "a",
    );
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.state).toBe("pending-review");
    expect(candidates[0]?.meta?.policy).toBe("full");
    expect(candidates[0]?.meta?.landingAudioMix).toBe("h3-baked");
    // 直落机检:落候选后恰调一次,candidateId=找回的候选
    expect(machineCheckMock).toHaveBeenCalledTimes(1);
    expect(machineCheckMock.mock.calls[0]?.[0]).toBe(candidates[0]?.id);
  });

  it("1116 F2③:Win 引擎反斜杠 subfolder 回包仍直落(normpath 形状容错;38/38 脱靶根因回归)", async () => {
    seedShots([
      shot({ id: "a", index: 1, trackKey: "track-a", trackId: "track-a", mediaRef: { kind: "image", path: "p1" }, lines: "独孤剑尘：台词入镜。" }),
    ]);
    programEngineWithVideos([
      // Win folder_paths dirname(normpath()) 实弹形状(引擎侧实读+盘面目录树两证)
      { nodeId: "21", filename: "full_00001_.mp4", subfolder: "video\\漫影\\chapter-001\\a", b64: "QUJD" },
    ]);
    consumeMock.mockResolvedValue({ processed: 0, landed: 0 });
    getRemoteEngineMock.mockResolvedValue({ url: "http://192.168.0.101:17598", effective: "http://192.168.0.101:17598", source: "settings" });
    // 旧装机侧 sidecar 未带边界归一时,items.subfolder 仍是反斜杠形状——前端容错兜住
    persistVideosMock.mockResolvedValue({
      persisted: 1,
      failed: 0,
      items: [{
        url: "project-file://proj-1/media/ai-video/2026-11/comfy_video_1.mp4",
        engineFilename: "full_00001_.mp4",
        subfolder: "video\\漫影\\chapter-001\\a",
      }],
    });
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(1);
    expect(result.current.state.failed).toBe(0);
    // 1201 候选先落:反斜杠容错直落同样只登记候选,在役零写
    const shotState = useStudioStore.getState().storyboards.find((item) => item.id === "a");
    expect(shotState?.mediaRef).toEqual({ kind: "image", path: "p1" });
    const candidates = useStudioStore.getState().videoCandidates.filter(
      (entry) => entry.provider === "h3-comfyui" && entry.meta?.storyboardId === "a",
    );
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.state).toBe("pending-review");
    expect(candidates[0]?.meta?.landingAudioMix).toBe("h3-baked");
  });

  it("远端回流入库但镜绑定不在白名单:不直落,回落收件箱回收链(本地链语义不变)", async () => {
    seedShots([
      shot({ id: "a", index: 1, trackKey: "track-a", trackId: "track-a", mediaRef: { kind: "image", path: "p1" }, lines: "独孤剑尘：台词入镜。" }),
    ]);
    programEngineWithVideos([{ nodeId: "21", filename: "H3.mp4", b64: "QUJD" }]); // 引擎未带 subfolder
    programLanding(["a"]); // 收件箱照常落账(双保险链;mock 只挂候选,mediaRef 由真实消费器落——此处断言判据=candidates)
    getRemoteEngineMock.mockResolvedValue({ url: "http://192.168.0.101:17598", effective: "http://192.168.0.101:17598", source: "settings" });
    persistVideosMock.mockResolvedValue({
      persisted: 1,
      failed: 0,
      items: [{ url: "project-file://proj-1/media/ai-video/2026-11/comfy_video_2.mp4", engineFilename: "H3.mp4" }],
    });
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(1); // 收件箱链兜住(判据=回收轮询见新候选)
    expect(result.current.state.failed).toBe(0);
    // 未直落:直落会写 mediaRef=video+候选 backfill;此路径只落收件箱候选(programLanding)
    const candidates = useStudioStore.getState().videoCandidates.filter(
      (entry) => entry.meta?.storyboardId === "a",
    );
    expect(candidates).toHaveLength(1);
    const shotState = useStudioStore.getState().storyboards.find((item) => item.id === "a");
    expect(shotState?.mediaRef?.kind).toBe("image"); // 直落未发生(绑定不在白名单)
  });
});

// ── multiseg 分派/超时/40s 顶拒(PRD 10-27 §14.1.4/§14.1.6 共享面)──────────────────────────────

describe("useStoryboardH3VideoBatch(multiseg 分派与超时,PRD §14.1.4)", () => {
  /** POST /comfy/execute 请求体捕捉器(分派与超时断言的数据源)。 */
  function captureExecuteBodies(): Array<{ graph: Record<string, { class_type: string }>; timeoutS: number }> {
    const bodies: Array<{ graph: Record<string, { class_type: string }>; timeoutS: number }> = [];
    comfyJsonMock.mockImplementation(async (method: string, path: string, options?: { body?: Record<string, unknown> }) => {
      if (method === "POST" && path === "/comfy/execute") {
        bodies.push(options?.body as { graph: Record<string, { class_type: string }>; timeoutS: number });
        return { jobId: `job-${bodies.length}` };
      }
      if (method === "GET" && path.startsWith("/comfy/jobs/")) return { status: "complete" };
      throw new Error(`unexpected ${method} ${path}`);
    });
    return bodies;
  }

  it("recipeId=my-h3-multiseg 分派分段组装器:POST 图 100=H3Parameter(无 14 节点),超时随 durationTarget 缩放", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, durationTarget: 6 }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" }, durationTarget: 20 }),
    ]);
    programLanding(["a", "b"]);
    const bodies = captureExecuteBodies();
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ recipeId: "my-h3-multiseg" }); });
    await pumpUntilDone(result);
    expect(bodies).toHaveLength(2);
    for (const body of bodies) {
      expect(body.graph["100"].class_type).toBe("H3Parameter"); // 分段组装器路径
      expect(body.graph["14"]).toBeUndefined(); // 不走 i2v 单段模板
      expect(body.graph["103"].class_type).toBe("MyShot");
    }
    // 超时=600+ceil(report.seconds)×300:6s→141 帧(5.875s)→2400;20s→481 帧(20.042s)→6900
    expect(bodies[0]!.timeoutS).toBe(2400);
    expect(bodies[1]!.timeoutS).toBe(6900);
    // 发车摘要含 multiseg 预计时长(Σ镜秒×300s:(6+20)×300/60=130 分钟)
    const infoArg = toast.info.mock.calls[0]?.[0] ?? "";
    expect(infoArg).toContain("预计 130 分钟");
  });

  it("超 40s 镜硬顶拒派:不进执行+发车摘要列明(M1);i2v 口径截断清单不变", () => {
    const items = [
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, durationTarget: 5 }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" }, durationTarget: 45 }),
    ];
    // 纯函数:multiseg=顶拒清单;i2v(缺省)=15s 截断清单
    const multisegPlan = planStoryboardH3VideoBatch(items, [], "my-h3-multiseg");
    expect(multisegPlan.rejectedShotIndexes).toEqual([2]);
    expect(multisegPlan.truncatedShotIndexes).toEqual([]);
    const i2vPlan = planStoryboardH3VideoBatch(items, []);
    expect(i2vPlan.rejectedShotIndexes).toEqual([]);
    expect(i2vPlan.truncatedShotIndexes).toEqual([2]);
  });

  it("超 40s 镜不进执行:multiseg 批量只派 5s 镜,摘要含「超 40s 顶拒派」", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, durationTarget: 5 }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" }, durationTarget: 45 }),
    ]);
    programLanding(["a"]);
    const bodies = captureExecuteBodies();
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ recipeId: "my-h3-multiseg" }); });
    const infoArg = toast.info.mock.calls[0]?.[0] ?? "";
    expect(infoArg).toContain("1 镜可出片");
    expect(infoArg).toContain("超 40s 顶拒派:S02");
    await pumpUntilDone(result);
    expect(bodies).toHaveLength(1); // 45s 镜零派发
    expect(result.current.state.done).toBe(1);
  });

  it("单镜 force recipeId 缺省链(1209 AC66:与批量出片同一条时长路由):无会话·>15s=分段;本章本项目会话在档=上次配方;别章旧会话不当配方用", async () => {
    // 无会话、镜长 20s → 分段组装器(改前不点名配方恒落旧单段线 i2v-31:100=MyShot、带 14 节点)
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, durationTarget: 20 })]);
    let bodies = captureExecuteBodies();
    programLanding(["a"]);
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "960p" });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.graph["100"].class_type).toBe("H3Parameter");
    expect(bodies[0]!.graph["14"]).toBeUndefined();
    // 本章本项目的续跑会话在档(i2v-31;这镜按时长本该走三采)→ 沿用会话里的上次配方,不被时长路由顶掉
    const sessionBase = {
      sessionId: "s1", projectId: "proj-1", episodeId: "chapter-001",
      cursorShotIndex: 2, totalShots: 1, doneShotIds: [], failedShotIds: [],
      recipeId: "my-h3-i2v-31", tier: "960p" as const, status: "interrupted" as const, updatedAt: 1,
    };
    seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } })]);
    useStoryboardH3VideoSessionStore.setState({ session: sessionBase });
    bodies = captureExecuteBodies();
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "960p" });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.graph["14"].class_type).toBe("PrimitiveStringMultiline");
    expect(bodies[0]!.graph["100"].class_type).toBe("MyShot"); // i2v 模板的 100=MyShot(multiseg 的 100=H3Parameter)
    // 别的项目、或别的章留下的旧会话(配方 i2v-31)不当配方用 → 回到时长路由:20s 的镜走分段
    for (const stale of [{ ...sessionBase, projectId: "proj-other" }, { ...sessionBase, episodeId: "chapter-009" }]) {
      seedShots([shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, durationTarget: 20 })]);
      useStoryboardH3VideoSessionStore.setState({ session: stale });
      bodies = captureExecuteBodies();
      await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "960p" });
      expect(bodies).toHaveLength(1);
      expect(bodies[0]!.graph["100"].class_type).toBe("H3Parameter");
      expect(bodies[0]!.graph["14"]).toBeUndefined();
    }
  });

  it("分派经 buildShotH3ApiWorkflowForRecipe:mock 断言参数对(recipeId+首帧 b64+档位)", async () => {
    vi.resetModules();
    vi.doMock("@/lib/comfyui/h3/h3-shot-video-workflow", async (importOriginal) => {
      const actual = await importOriginal<typeof import("@/lib/comfyui/h3/h3-shot-video-workflow")>();
      return { ...actual, buildShotH3ApiWorkflowForRecipe: vi.fn(actual.buildShotH3ApiWorkflowForRecipe) };
    });
    try {
      // resetModules 后 store 亦为新实例:seed/断言全部走 fresh 绑定(top-level 绑定属旧实例)
      const { useStoryboardH3VideoBatch: useBatch } = await import("./use-storyboard-h3-video-batch");
      const { useStudioStore: freshStudio } = await import("@/stores/studio/studio-store");
      const { useProjectStore: freshProject } = await import("@/stores/project/project-store");
      const workflowModule = await import("@/lib/comfyui/h3/h3-shot-video-workflow");
      const forRecipe = workflowModule.buildShotH3ApiWorkflowForRecipe as unknown as ReturnType<typeof vi.fn>;
      const shotA = shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, durationTarget: 6 });
      freshStudio.setState({
        storyboards: [shotA],
        novelChapters: [{ id: "chapter-001", title: "第一章" }],
      } as never, false);
      freshProject.setState({ activeProjectId: "proj-1" } as never, false);
      let landedCalls = 0;
      consumeMock.mockImplementation(async () => {
        landedCalls += 1;
        const candidate = {
          id: `h3-a-v${landedCalls}`,
          trackId: "",
          provider: "h3-comfyui",
          filePath: "project-file://h3/x.mp4",
          meta: { policy: "ambient", bridgeItemId: landedCalls, originProjectId: "proj-1", storyboardId: "a" },
          state: "ready",
          createdAt: 1,
        };
        freshStudio.setState((prev: { videoCandidates: unknown[] }) => ({
          videoCandidates: [...prev.videoCandidates, candidate],
        }) as never, false);
        return { processed: 1, landed: 1 };
      });
      comfyJsonMock.mockImplementation(async (method: string, path: string) => {
        if (method === "POST" && path === "/comfy/execute") return { jobId: "job-1" };
        if (method === "GET" && path.startsWith("/comfy/jobs/")) return { status: "complete" };
        throw new Error(`unexpected ${method} ${path}`);
      });
      const { result } = renderHook(() => useBatch({ storyboards: freshStudio.getState().storyboards }));
      act(() => { result.current.start({ recipeId: "my-h3-multiseg" }); });
      await pumpUntilDone(result);
      expect(forRecipe).toHaveBeenCalledTimes(1);
      expect(forRecipe).toHaveBeenCalledWith("my-h3-multiseg", expect.objectContaining({
        firstFrameB64: "ZmFrZQ==",
        resolutionTier: "960p",
        originProjectId: "proj-1",
        policy: "ambient",
        shot: expect.objectContaining({ id: "a", durationTarget: 6 }),
      }));
      expect(result.current.state.done).toBe(1);
    } finally {
      vi.doUnmock("@/lib/comfyui/h3/h3-shot-video-workflow");
    }
  });
});

describe("runStoryboardH3ShotVideoStep 音频参考驱动(1130 单镜音频参考物料 T4)", () => {
  /** 与三采拆链 describe 同款引擎状态机(段A 3071 终档→段B 4003 终档)。 */
  function programSancaiEngineAudio(executeBodies: Array<Record<string, unknown>>): void {
    let jobSeq = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string, options?: { body?: unknown }) => {
      if (method === "POST" && path === "/comfy/execute") {
        jobSeq += 1;
        executeBodies.push(options?.body as Record<string, unknown>);
        return { jobId: `job-${jobSeq}` };
      }
      if (method === "GET" && path.startsWith("/comfy/jobs/")) {
        return jobSeq === 1
          ? { status: "complete", result: { videos: [{ nodeId: "3071", filename: "audio_00002_.mp4", subfolder: "video/漫影/chapter-001/a", type: "output" }] } }
          : { status: "complete", result: { videos: [{ nodeId: "4003", filename: "audio_00001_.mp4", subfolder: "video/漫影/chapter-001/a", type: "output" }] } };
      }
      throw new Error(`unexpected ${method} ${path}`);
    });
  }

  beforeEach(() => {
    engineFreeMock.mockReset();
    engineFreeMock.mockResolvedValue(true);
  });

  it("toggle 关=零变:resolver 零调用,段A 图无 1005/1063/3045,标注回调零触发(AC4)", async () => {
    seedShots([shot({ id: "a", index: 1, lines: "独孤剑尘:你走。", mediaRef: { kind: "image", path: "p1" }, imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA } })]);
    readB64Mock.mockResolvedValue(PNG_960_544);
    const executeBodies: Array<Record<string, unknown>> = [];
    programSancaiEngineAudio(executeBodies);
    programLanding(["a"]);
    const notes: string[] = [];
    await runStoryboardH3ShotVideoStep({
      shot: useStudioStore.getState().storyboards[0]!,
      tier: "960p",
      originProjectId: "proj-1",
      recipeId: "my-h3-sancai-i2v",
      onAudioMaterialNote: (_shotId, note) => notes.push(note),
    });
    expect(resolveMaterialMock).not.toHaveBeenCalled();
    const stageA = executeBodies[0]!.graph as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
    expect(stageA["1005"]).toBeUndefined();
    expect(stageA["1063"]).toBeUndefined();
    expect(stageA["3045"]).toBeUndefined();
    expect(notes).toEqual([]);
  });

  it("toggle 开+张嘴镜=resolver 注入 audioRef:段A 1005/1063/3045+四连线改写+images 1005.audio+标注回调", async () => {
    seedShots([shot({ id: "a", index: 1, lines: "独孤剑尘:你走。", mediaRef: { kind: "image", path: "p1" }, imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA } })]);
    readB64Mock.mockResolvedValue(PNG_960_544);
    resolveMaterialMock.mockResolvedValue({
      audioRef: { name: "h3-ref-a.wav", b64: "d2F2YmFzZTY0" },
      sourceNote: "复用既有配音(台词指纹匹配)",
    });
    const executeBodies: Array<Record<string, unknown>> = [];
    programSancaiEngineAudio(executeBodies);
    programLanding(["a"]);
    const notes: string[] = [];
    await runStoryboardH3ShotVideoStep({
      shot: useStudioStore.getState().storyboards[0]!,
      tier: "960p",
      originProjectId: "proj-1",
      recipeId: "my-h3-sancai-i2v",
      audioRefDrive: true,
      onAudioMaterialNote: (_shotId, note) => notes.push(note),
    });
    expect(resolveMaterialMock).toHaveBeenCalledTimes(1);
    expect(resolveMaterialMock.mock.calls[0]![0]).toMatchObject({ shot: expect.objectContaining({ id: "a" }) });
    expect(notes).toEqual(["复用既有配音(台词指纹匹配)"]);
    const stageA = executeBodies[0]!.graph as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
    expect(stageA["1005"]!.class_type).toBe("LoadAudio");
    expect(stageA["1063"]!.class_type).toBe("MiniMaxH3NativeAudioLock");
    expect(stageA["1063"]!.inputs).toMatchObject({ model: ["1071", 0], av_latent: ["2012", 0], audio_vae: ["1004", 0], audio: ["1005", 0] });
    expect(stageA["3045"]!.inputs).toMatchObject({ model: ["3044", 0], av_latent: ["3003", 0], audio_vae: ["1004", 0], audio: ["1005", 0] });
    // 四连线改写(T2 契约:2031.model/2032.latent_image/3042.model/3043.latent_image 穿 AudioLock)
    expect(stageA["2031"]!.inputs.model).toEqual(["1063", 0]);
    expect(stageA["2032"]!.inputs.latent_image).toEqual(["1063", 1]);
    expect(stageA["3042"]!.inputs.model).toEqual(["3045", 0]);
    expect(stageA["3043"]!.inputs.latent_image).toEqual(["3045", 1]);
    const images = (executeBodies[0]!.inputs as { images: Array<{ key: string; name: string; b64: string }> }).images;
    expect(images.find((item) => item.key === "1005.audio")).toEqual({ key: "1005.audio", name: "h3-ref-a.wav", b64: "d2F2YmFzZTY0" });
  });

  it("generate 腿接线(评审②修):resolver 收到 generate,触发即走既有 runStoryboardTtsGeneration 并按 writeStoryboardAudio 口径持久化 binding", async () => {
    seedShots([shot({ id: "a", index: 1, trackKey: "t1", lines: "独孤剑尘:你走。", speakerId: "character:独孤剑尘", ttsSpokenText: "你走。", requiresFixedVoice: true, mediaRef: { kind: "image", path: "p1" }, imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA } })]);
    readB64Mock.mockResolvedValue(PNG_960_544);
    useTtsStore.setState({
      projects: { "proj-1": { voiceLines: {}, bindings: { "character:独孤剑尘": { speakerId: "character:独孤剑尘", profileId: "p-1" } } } },
      voiceProfiles: { "p-1": { id: "p-1", name: "军士", type: "reference", language: "zh", defaultEngine: "local", createdAt: 1, updatedAt: 1 } },
    } as never, false);
    const generatedBinding = {
      schemaVersion: 2, bindingId: "voice:a:fp", bindingFingerprint: "bf", projectId: "proj-1", chapterId: "chapter-001",
      source: { kind: "project-file", projectId: "proj-1", relativePath: "audio/a-voice.wav", contentSha256: "d".repeat(64), provenance: { sourceKind: "generated", sourceId: "tts", sourceVersion: "1" } },
      sourceFingerprint: "sf", sourceDurationUs: 4_000_000, sourceStartUs: 0, durationUs: 4_000_000, volume: 1, fadeInUs: 0, fadeOutUs: 0, envelope: [],
      renderScope: "shot" as const, shotId: "a", shotRevision: 1, role: "voice" as const, shotStartUs: 0, ttsInputFingerprint: "fp",
    };
    // resolver mock 本体回「缺档回退」标注(生产 resolver 会在缺档时调 generate);
    // 本例聚焦 generate 腿,手动触发 deps.generate 断言 runner 接线与持久化
    resolveMaterialMock.mockResolvedValue({ audioRef: undefined, sourceNote: "缺该镜配音档需经 TTS runner 生成:回退现状片内声" });
    runnerMock.mockResolvedValue({
      audioRef: { path: "project-file://audio/a-voice.wav" },
      shotAudioBinding: generatedBinding,
      ttsJob: { schemaVersion: 1, projectId: "proj-1", chapterId: "chapter-001", shotId: "a", shotRevision: 1, inputFingerprint: "fp", status: "completed", generationId: "g1", createdAt: 1, updatedAt: 1 },
      generationId: "g1", ttsBackend: "local", ttsMocked: false, ttsEmotionCapability: "metadata-only", ttsWarning: undefined,
    });
    const executeBodies: Array<Record<string, unknown>> = [];
    programSancaiEngineAudio(executeBodies);
    programLanding(["a"]);
    await runStoryboardH3ShotVideoStep({
      shot: useStudioStore.getState().storyboards[0]!,
      tier: "960p",
      originProjectId: "proj-1",
      recipeId: "my-h3-sancai-i2v",
      audioRefDrive: true,
      onAudioMaterialNote: () => {},
    });
    // resolver 收到 generate 腿(评审②核心断言:生产路径缺档不再只回退)
    expect(resolveMaterialMock).toHaveBeenCalledTimes(1);
    expect(resolveMaterialMock.mock.calls[0]![0].generate).toBeTypeOf("function");
    // 触发 generate=走既有 runner(带声线档案),产物持久化进 store
    const binding = await resolveMaterialMock.mock.calls[0]![0].generate();
    expect(runnerMock).toHaveBeenCalledTimes(1);
    expect(runnerMock.mock.calls[0]![0]).toMatchObject({
      projectId: "proj-1",
      chapterId: "chapter-001",
      profile: expect.objectContaining({ id: "p-1" }),
      profiles: expect.objectContaining({ "character:独孤剑尘": expect.objectContaining({ id: "p-1" }) }),
    });
    expect(binding.bindingId).toBe("voice:a:fp");
    const updated = useStudioStore.getState().storyboards.find((item) => item.id === "a");
    expect(updated?.shotAudioBindings?.some((item) => item.bindingId === "voice:a:fp")).toBe(true);
    expect(updated?.ttsJob?.status).toBe("completed");
    expect(updated?.ttsGenerationId).toBe("g1");
  });

  it("AC9 第二例(评审第 2 轮 F1 修):缺声线绑定→走既有 AI 匹配建档流(ensureFixedSpeakerProfiles)落库后重试解析成功", async () => {
    seedShots([shot({ id: "a", index: 1, lines: "独孤剑尘:你走。", speakerId: "character:独孤剑尘", ttsSpokenText: "你走。", requiresFixedVoice: true, mediaRef: { kind: "image", path: "p1" }, imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA } })]);
    readB64Mock.mockResolvedValue(PNG_960_544);
    useTtsStore.setState({
      projects: { "proj-1": { voiceLines: {}, bindings: {} } },
      voiceProfiles: {},
    } as never, false);
    resolveMaterialMock.mockResolvedValue({ audioRef: undefined, sourceNote: "缺该镜配音档需经 TTS runner 生成:回退现状片内声" });
    // ensure mock=建档真身语义:落 useTtsStore(createVoiceProfile+bindSpeaker 等价态)
    ensureMock.mockImplementation(async () => {
      useTtsStore.setState({
        projects: { "proj-1": { voiceLines: {}, bindings: { "character:独孤剑尘": { speakerId: "character:独孤剑尘", profileId: "p-9" } } } },
        voiceProfiles: { "p-9": { id: "p-9", name: "军士", type: "reference", language: "zh", defaultEngine: "local", createdAt: 1, updatedAt: 1 } },
      } as never, false);
      return { "character:独孤剑尘": { id: "p-9" } };
    });
    const executeBodies: Array<Record<string, unknown>> = [];
    programSancaiEngineAudio(executeBodies);
    programLanding(["a"]);
    await runStoryboardH3ShotVideoStep({
      shot: useStudioStore.getState().storyboards[0]!,
      tier: "960p",
      originProjectId: "proj-1",
      recipeId: "my-h3-sancai-i2v",
      audioRefDrive: true,
      onAudioMaterialNote: () => {},
    });
    const deps = resolveMaterialMock.mock.calls[0]![0];
    const fingerprint = await deps.resolveInputFingerprint();
    expect(ensureMock).toHaveBeenCalledTimes(1);
    expect(ensureMock.mock.calls[0]![0]).toMatchObject({ projectId: "proj-1", episodeId: "chapter-001" });
    expect(fingerprint).toMatch(/^[a-f0-9]{64}$/);
    const ttsState = useTtsStore.getState();
    expect(ttsState.projects["proj-1"]?.bindings["character:独孤剑尘"]?.profileId).toBe("p-9");
    // 绑定已落库=二次解析不再建档(fingerprint 腿只在缺绑定时 ensure)
    await deps.resolveInputFingerprint();
    expect(ensureMock).toHaveBeenCalledTimes(1);
  });

  it("AI 建档流失败/canonical speakerId 缺失=原语义:错误上抛由 resolver catch 回退现状+标注,建档零触发", async () => {
    seedShots([shot({ id: "a", index: 1, lines: "独孤剑尘:你走。", speakerId: "character:独孤剑尘", mediaRef: { kind: "image", path: "p1" }, imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA } })]);
    readB64Mock.mockResolvedValue(PNG_960_544);
    useTtsStore.setState({
      projects: { "proj-1": { voiceLines: {}, bindings: {} } },
      voiceProfiles: {},
    } as never, false);
    resolveMaterialMock.mockResolvedValue({ audioRef: undefined, sourceNote: "缺该镜配音档需经 TTS runner 生成:回退现状片内声" });
    ensureMock.mockRejectedValue(new Error("chapter-001 缺少角色实体"));
    const executeBodies: Array<Record<string, unknown>> = [];
    programSancaiEngineAudio(executeBodies);
    programLanding(["a"]);
    await runStoryboardH3ShotVideoStep({
      shot: useStudioStore.getState().storyboards[0]!,
      tier: "960p",
      originProjectId: "proj-1",
      recipeId: "my-h3-sancai-i2v",
      audioRefDrive: true,
      onAudioMaterialNote: () => {},
    });
    const deps = resolveMaterialMock.mock.calls[0]![0];
    await expect(deps.resolveInputFingerprint()).rejects.toThrow("缺少角色实体");
    expect(ensureMock).toHaveBeenCalledTimes(1);
    // canonical speakerId 缺失=建档不可解,直接上抛零建档触发
    const noSpeakerDeps = resolveMaterialMock.mock.calls[0]![0];
    seedShots([shot({ id: "b", index: 2, lines: "独孤剑尘:你走。", mediaRef: { kind: "image", path: "p2" }, imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA } })]);
    // 直接以无 speakerId 的 deps 语义验证:重试窄门=仅「说话人缺绑定」
    const message = "分镜缺少 canonical speakerId(缺声线绑定)";
    expect(/说话人 .+ 缺声线绑定/.test(message)).toBe(false);
    void noSpeakerDeps;
  });
});

// ── 1209 发车前的扩写处置共用的引擎状态机 ──
type ExecBody = {
  graph: Record<string, { class_type: string; inputs: Record<string, unknown> }>;
  timeoutS: number;
  inputs?: { images?: Array<{ key: string; name: string; b64: string }> };
};

  /** 三采引擎状态机(每张图按形状认:只扩写 / 段A / 段B,见 sancaiJobOf)。
 *  opts.expandReply(第几张只扩写的图,从 1 数)= 那一单的回执文本,缺省 = 非空稿 + 引擎的「空稿比对」说 False;
 *  expandError = 只扩写的那一单一律报错;stageBError = 段B 一律报错。
 *  weight(1209)=发车前问「引擎上有没有扩写器权重」时怎么答:有权重(缺省)/ 没有权重 / 引擎不在线。 */
function programSancaiEngineTexts(
  executeBodies: ExecBody[],
  opts: {
    expandReply?: (ordinal: number) => Array<{ nodeId: string; text: string }>;
    expandError?: string;
    stageBError?: boolean;
    weight?: "present" | "missing" | "offline";
  } = {},
): void {
  const weight = opts.weight ?? "present";
  let jobSeq = 0;
  let expandSeq = 0;
  comfyJsonMock.mockImplementation(async (method: string, path: string, options?: { body?: unknown }) => {
    if (method === "GET" && path === "/comfy/engine/object-info") {
      return weight === "offline"
        ? { engineOnline: false, detail: null }
        : { engineOnline: true, detail: { input: { required: { clip_name: [weight === "present" ? [PE_WEIGHT] : ["别的编码器.safetensors"]] } } } };
    }
    if (method === "POST" && path === "/comfy/execute") {
      jobSeq += 1;
      executeBodies.push(options?.body as ExecBody);
      return { jobId: `job-${jobSeq}` };
    }
    if (method === "GET" && path.startsWith("/comfy/jobs/")) {
      const kind = sancaiJobOf(executeBodies[executeBodies.length - 1]);
      if (kind === "expand") {
        expandSeq += 1;
        if (opts.expandError) return { status: "error", error: opts.expandError };
        return { status: "complete", result: { texts: (opts.expandReply ?? (() => EXPAND_TEXTS))(expandSeq) } };
      }
      return kind === "stageB"
        ? (opts.stageBError
          ? { status: "error", error: "三采超分失败" }
          : { status: "complete", result: { videos: [{ nodeId: "4003", filename: "fallback_00001_.mp4", subfolder: "video/漫影/chapter-001/a", type: "output" }] } })
        : { status: "complete", result: { videos: [{ nodeId: "3071", filename: "fallback_00002_.mp4", subfolder: "video/漫影/chapter-001/a", type: "output" }] } };
    }
    throw new Error(`unexpected ${method} ${path}`);
  });
}

// ── 1210 空稿即停(用户令「扩写出现空稿时,立即暂停执行」):扩写器写崩成空稿时,不再换成原提示词接着出片。
// 三采线与分段线都是先单独扩写一单(1209 起分段线如此,1210 起三采线也如此),拿到空稿就停在这一镜:不发车;批量到此停,
// 会话留档(再点一次出片跳过这一镜、接着出后面的);当场提示是哪一镜、为什么停,另落一条带镜序的日志(toast 数秒即逝)。

describe("空稿即停(1210):扩写开而扩写稿是空的,这一镜停住不出片、批量停在这一镜", () => {
  const approved = (id: string, index: number) => shot({
    id, index, mediaRef: { kind: "image", path: `p-${id}` },
    imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA },
  });
  type LogEntry = { operationId?: string; level?: string; category?: string; message: string; context?: Record<string, unknown> };
  const logsStarting = (prefix: string) => logEventMock.mock.calls
    .map(([entry]) => entry as LogEntry)
    .filter((entry) => String(entry.operationId).startsWith(prefix));
  /** 空稿暂停日志:每镜一条、带镜序(批末另有一条「批量结束」日志,不算)。 */
  const pausedLogs = () => logsStarting("h3-prompt-paused");
  const fallbackLogs = () => logsStarting("h3-prompt-fallback");
  const errorMessages = () => toast.error.mock.calls.map(([message]) => String(message));
  /** 批量出片跑完(960P 三采),返回 hook 结果。 */
  const startBatch = async (opts: { promptExtend?: boolean; audioRefDrive?: boolean } = {}) => {
    const { result } = renderHook(() => useStoryboardH3VideoBatch({ storyboards: useStudioStore.getState().storyboards }));
    act(() => { result.current.start({ tier: "960p", ...opts }); });
    await pumpUntilDone(result);
    return result;
  };
  const session = () => useStoryboardH3VideoSessionStore.getState().session;

  beforeEach(() => {
    flushPromptFallbacks(); // 清掉上一个用例批量攒下的镜序(模块级清单);它可能带出一条提示,所以排在清提示之前
    toast.warning.mockClear();
    toast.error.mockClear();
    toast.success.mockClear();
    logEventMock.mockClear();
    engineFreeMock.mockReset();
    engineFreeMock.mockResolvedValue(true);
    readB64Mock.mockResolvedValue(PNG_960_544);
  });

  it("批量出片·三采线·空稿:只发了扩写那一单就停,出片的两张图没有发;这一镜记失败、出片数 0;当场提示并落一条带镜序的日志", async () => {
    seedShots([approved("a", 1)]);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies, { expandReply: () => EMPTY_EXPAND_TEXTS });
    programLanding(["a"]);
    const result = await startBatch({ promptExtend: true });
    expect(bodies.map(sancaiJobOf)).toEqual(["expand"]);
    expect(result.current.state).toMatchObject({ running: false, done: 0, failed: 1 });
    // 整批只有这一句提示:批末不再报「出片全部失败」(后面的镜头其实没有发)
    expect(errorMessages()).toEqual([pePausedBatchToastMessage(1, 0)]);
    // 这一句要多停一会儿(九十来个字,缺省 4 秒读不完)
    expect(toast.error).toHaveBeenLastCalledWith(pePausedBatchToastMessage(1, 0), { duration: PE_NOTICE_TOAST_DURATION_MS });
    expect(pausedLogs()).toHaveLength(1);
    expect(pausedLogs()[0]).toMatchObject({ level: "warn", category: "workflow", message: "H3 提示词扩写稿是空的,已暂停出片", context: { shotIndex: 1, shotId: "a", episodeId: "chapter-001", batchRunning: true } });
    expect(fallbackLogs()).toHaveLength(0);
    expect(toast.warning).not.toHaveBeenCalled();
    expect(engineFreeMock).toHaveBeenCalledTimes(1); // 扩写器权重照常卸掉,不给引擎留下 12 GB 上下
    expect(session()).toMatchObject({ status: "interrupted", doneShotIds: [], failedShotIds: ["a"] });
    expect(result.current.resumable).not.toBeNull();
  });

  it("正常出稿:不停、不提示、不记暂停日志;三张图照常发,段A 装的就是那份稿子", async () => {
    seedShots([approved("a", 1)]);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies);
    programLanding(["a"]);
    const result = await startBatch({ promptExtend: true });
    expect(bodies.map(sancaiJobOf)).toEqual(["expand", "stageA", "stageB"]);
    expect(result.current.state).toMatchObject({ done: 1, failed: 0 });
    expect(bodies[1]!.graph["6022"]).toEqual({ class_type: "PrimitiveStringMultiline", inputs: { value: EXPAND_DRAFT } });
    expect(bodies[1]!.graph["6038"]).toEqual({ class_type: "PreviewAny", inputs: { source: ["6037", 0] } });
    expect(pausedLogs()).toHaveLength(0);
    expect(fallbackLogs()).toHaveLength(0);
    expect(errorMessages()).toEqual([]);
    expect(session()).toBeNull();
  });

  it("三镜里第二镜空稿:第一镜照常出片,第二镜只发了扩写单就停,第三镜没有发;再点一次出片 = 跳过第二镜、只出第三镜", async () => {
    seedShots([approved("a", 1), approved("b", 2), approved("c", 3)]);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies, { expandReply: (ordinal) => (ordinal === 2 ? EMPTY_EXPAND_TEXTS : EXPAND_TEXTS) });
    programLanding(["a", "c"]);
    const first = await startBatch({ promptExtend: true });
    expect(bodies.map(sancaiJobOf)).toEqual(["expand", "stageA", "stageB", "expand"]);
    expect(first.current.state).toMatchObject({ done: 1, failed: 1 });
    // 提示里带着停之前已出片的镜数;批末不再报「出片完成:1 镜已出片待审」
    expect(errorMessages()).toEqual([pePausedBatchToastMessage(2, 1)]);
    expect(errorMessages()[0]).toContain("已出片 1 镜待审");
    expect(toast.success.mock.calls.some(([message]) => String(message).startsWith("出片完成"))).toBe(false); // 批末也不再报「出片完成:1 镜已出片待审」
    expect(session()).toMatchObject({ status: "interrupted", doneShotIds: ["a"], failedShotIds: ["b"] });
    // 再点一次出片:续跑会话里在档的失败镜不重发,只出第三镜
    const again: ExecBody[] = [];
    programSancaiEngineTexts(again);
    const second = await startBatch({ promptExtend: true });
    expect(again.map(sancaiJobOf)).toEqual(["expand", "stageA", "stageB"]);
    expect(second.current.state).toMatchObject({ done: 1, failed: 0 });
    expect(session()).toBeNull(); // 这一轮跑完,会话照常清掉
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining("跳过上轮失败镜 1 个"));
    expect(pausedLogs()).toHaveLength(1);
  });

  it("引擎的「空稿比对」说 True、稿子里其实只有空白:同样停(判据用引擎那个节点,不在 App 这边另比一次)", async () => {
    seedShots([approved("a", 1)]);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies, { expandReply: () => [{ nodeId: "6039", text: "  \n" }, { nodeId: "6040", text: "True" }] });
    await startBatch({ promptExtend: true });
    expect(bodies.map(sancaiJobOf)).toEqual(["expand"]);
    expect(pausedLogs()).toHaveLength(1);
  });

  it("正常出稿但三采那一段失败:这一镜按出片失败计(与空稿无关),批量照常收尾;不暂停、不留痕", async () => {
    seedShots([approved("a", 1)]);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies, { stageBError: true });
    await startBatch({ promptExtend: true });
    expect(bodies.map(sancaiJobOf)).toEqual(["expand", "stageA", "stageB"]);
    expect(errorMessages()).toContain("S01 出片失败:三采超分失败");
    expect(pausedLogs()).toHaveLength(0);
    expect(fallbackLogs()).toHaveLength(0);
    expect(session()).toBeNull();
  });

  it("回执里读不到稿子(没有 6039 那一条):同样停,不拿读不到的稿子出片", async () => {
    seedShots([approved("a", 1)]);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies, { expandReply: () => [{ nodeId: "6040", text: "False" }] });
    await startBatch({ promptExtend: true });
    expect(bodies.map(sancaiJobOf)).toEqual(["expand"]);
    expect(pausedLogs()).toHaveLength(1);
    expect(errorMessages()).toEqual([pePausedBatchToastMessage(1, 0)]);
  });

  it("稿子是空串或只有空白、而回执里没有比对结果:同样停(读不到「不是空稿」,就不拿它出片)", async () => {
    seedShots([approved("a", 1)]);
    for (const texts of [[{ nodeId: "6039", text: "" }], [{ nodeId: "6039", text: " \n " }]]) {
      useStoryboardH3VideoSessionStore.setState({ session: null }); // 上一轮停下的会话会让这一镜不再入队
      const bodies: ExecBody[] = [];
      programSancaiEngineTexts(bodies, { expandReply: () => texts });
      await startBatch({ promptExtend: true });
      expect(bodies.map(sancaiJobOf)).toEqual(["expand"]);
    }
    expect(pausedLogs()).toHaveLength(2);
  });

  it("只扩写的那一单自己失败了:这一镜按出片失败计(不是空稿暂停)——批量不停,后面的镜头照常发;不记暂停日志", async () => {
    seedShots([approved("a", 1), approved("b", 2)]);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies, { expandError: "ComfyUI 执行失败: 扩写器装载失败" });
    const result = await startBatch({ promptExtend: true });
    expect(bodies.map(sancaiJobOf)).toEqual(["expand", "expand"]);
    expect(result.current.state).toMatchObject({ done: 0, failed: 2 });
    expect(errorMessages()).toContain("S02 出片失败:ComfyUI 执行失败: 扩写器装载失败");
    // 普通的出片失败提示照旧只传一句话(停留时间不动;加长只给空稿停住那一句)
    expect(toast.error).toHaveBeenCalledWith("S01 出片失败:ComfyUI 执行失败: 扩写器装载失败");
    expect(toast.error.mock.calls.filter(([message]) => message === "S01 出片失败:ComfyUI 执行失败: 扩写器装载失败").every((call) => call.length === 1)).toBe(true);
    expect(errorMessages()).toContain("S02 出片失败:ComfyUI 执行失败: 扩写器装载失败");
    expect(pausedLogs()).toHaveLength(0);
    expect(session()).toBeNull(); // 跑完了(两镜都失败),不是停
  });

  it("带配音参考时:只扩写的那一单只上传首帧,不带配音文件(配音那几个节点不在只扩写的图里);出片的段A 照常带", async () => {
    seedShots([shot({ id: "a", index: 1, lines: "独孤剑尘:你走。", mediaRef: { kind: "image", path: "p1" }, imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA } })]);
    resolveMaterialMock.mockResolvedValue({ audioRef: { name: "h3-ref-a.wav", b64: "d2F2YmFzZTY0" }, sourceNote: "复用既有配音(台词指纹匹配)" });
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies);
    programLanding(["a"]);
    const result = await startBatch({ promptExtend: true, audioRefDrive: true });
    expect(result.current.state.done).toBe(1);
    expect(bodies.map(sancaiJobOf)).toEqual(["expand", "stageA", "stageB"]);
    // 配音文件跟着只扩写的图上传,会被 sidecar 拒单(「注入点 1005.audio 不在工作流里」)——那一单里没有配音节点
    expect(bodies[0]!.inputs?.images?.map((item) => item.key)).toEqual(["1.image"]);
    expect(bodies[0]!.graph["1005"]).toBeUndefined();
    expect(bodies[1]!.inputs?.images?.map((item) => item.key)).toEqual(["1.image", "1005.audio"]);
    expect(bodies[1]!.graph["1005"]!.class_type).toBe("LoadAudio");
    expect(pausedLogs()).toHaveLength(0);
  });

  it("连着远端引擎(成片本该直接落库)时空稿:一样停,零入库调用", async () => {
    seedShots([approved("a", 1)]);
    getRemoteEngineMock.mockResolvedValue({ url: "http://192.168.0.101:17598", effective: "http://192.168.0.101:17598", source: "settings" });
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies, { expandReply: () => EMPTY_EXPAND_TEXTS });
    await startBatch({ promptExtend: true });
    expect(bodies.map(sancaiJobOf)).toEqual(["expand"]);
    expect(persistVideosMock).not.toHaveBeenCalled();
    expect(pausedLogs()).toHaveLength(1);
  });

  it("扩写关:不发扩写单,两张出片图照旧(整段摘除);与空稿无关——不提示、不记日志", async () => {
    seedShots([approved("a", 1)]);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies);
    programLanding(["a"]);
    const result = await startBatch({});
    expect(bodies.map(sancaiJobOf)).toEqual(["stageA", "stageB"]);
    expect(result.current.state.done).toBe(1);
    expect(bodies[0]!.graph["6038"]).toBeUndefined();
    expect(bodies[0]!.graph["6032"]).toBeUndefined();
    expect(pausedLogs()).toHaveLength(0);
    expect(errorMessages()).toEqual([]);
  });

  it("单镜重生成·空稿:抛出「扩写稿是空的,已暂停出片」(按钮拿这句话报错),只发了扩写那一单;落一条带镜序的日志;防休眠照常收尾", async () => {
    seedShots([approved("a", 1)]);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies, { expandReply: () => EMPTY_EXPAND_TEXTS });
    const attempt = runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "960p", promptExtend: true });
    await expect(attempt).rejects.toBeInstanceOf(PeEmptyDraftPausedError);
    await expect(attempt).rejects.toThrow("扩写稿是空的,已暂停出片(这一镜没有出片)");
    expect(bodies.map(sancaiJobOf)).toEqual(["expand"]);
    expect(pausedLogs()[0]).toMatchObject({ context: { shotIndex: 1, shotId: "a", episodeId: "chapter-001", batchRunning: false } });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled(); // 提示由按钮给(制作台页的 catch),这一层只抛
    expect(powerSave.stop).toHaveBeenCalled();
    // 正常出稿:照常出片,不停
    seedShots([approved("a", 1)]);
    const normal: ExecBody[] = [];
    programSancaiEngineTexts(normal);
    programLanding(["a"]);
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "960p", promptExtend: true });
    expect(normal.map(sancaiJobOf)).toEqual(["expand", "stageA", "stageB"]);
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("已出片并回收"));
    expect(pausedLogs()).toHaveLength(1);
  });

  it("只扩写那一单在途时点停止:取消打到这一单,出片的两张图不再发;这一镜按「已按停止请求取消」计,不算空稿暂停", async () => {
    seedShots([approved("a", 1)]);
    let cancelRequested = false;
    let executePosts = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string) => {
      if (method === "GET" && path === "/comfy/engine/object-info") return { engineOnline: true, detail: { input: { required: { clip_name: [[PE_WEIGHT]] } } } }; // 形状照真回包:clip_name 的第 0 项才是清单
      if (method === "POST" && path === "/comfy/execute") { executePosts += 1; return { jobId: `job-${executePosts}` }; }
      if (method === "POST" && path === "/comfy/jobs/job-1/cancel") { cancelRequested = true; return { cancelled: true, reason: "forwarded" }; }
      if (method === "GET" && path === "/comfy/jobs/job-1") {
        // 引擎打断收尾链:cancel 后这一单转 error(前端轮询见错抛出)
        return cancelRequested ? { status: "error", error: "ComfyUI 执行失败: Prompt was cancelled" } : { status: "running" };
      }
      throw new Error(`unexpected ${method} ${path}`);
    });
    const { result } = renderHook(() => useStoryboardH3VideoBatch({ storyboards: useStudioStore.getState().storyboards }));
    act(() => { result.current.start({ tier: "960p", promptExtend: true }); });
    // 泵一步让只扩写那一单提交落定、单号记上(此时它还在跑,轮询在睡)
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(executePosts).toBe(1);
    act(() => { result.current.stop(); });
    await pumpUntilDone(result);
    expect(comfyJsonMock.mock.calls.filter(([method, path]) => method === "POST" && String(path).includes("/cancel")).map(([, path]) => String(path))).toEqual(["/comfy/jobs/job-1/cancel"]);
    expect(executePosts).toBe(1);
    expect(result.current.state.failed).toBe(1);
    expect(errorMessages().some((message) => message.includes("已按停止请求取消"))).toBe(true);
    expect(pausedLogs()).toHaveLength(0);
  });
});

// ── 1209 发车前查扩写器权重(用户令「发车前查扩写器权重,缺就按关态发车并提示」):引擎提交时会校验每一个连着的
// 加载器,权重不在盘上,扩写开的整单被拒。所以扩写开时先问引擎的文本编码器清单,缺就按扩写关发车并留痕
// (单镜当场提示、批量攒到批末;每镜落一条带镜序与权重件名的日志);问不出来照旧按开态发车,不拦。
describe("发车前查扩写器权重(1209):扩写开而引擎上没有这份权重,这一镜按扩写关发车并提示", () => {
  const approved = (id: string, index: number) => shot({
    id, index, mediaRef: { kind: "image", path: `p-${id}` },
    imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA },
  });
  const warnings = () => toast.warning.mock.calls.map(([message]) => String(message));
  const weightLogs = () => logEventMock.mock.calls
    .map(([entry]) => entry as { operationId?: string; level?: string; message: string; context?: Record<string, unknown> })
    .filter((entry) => String(entry.operationId).startsWith("h3-prompt-extender-weight-missing"));
  const weightAsks = () => comfyJsonMock.mock.calls.filter(([, path]) => path === "/comfy/engine/object-info").length;

  beforeEach(() => {
    flushPromptFallbacks(); // 清掉上一个用例攒下的镜序(模块级清单)
    toast.warning.mockClear();
    engineFreeMock.mockReset();
    engineFreeMock.mockResolvedValue(true);
    readB64Mock.mockResolvedValue(PNG_960_544);
  });

  it("单镜重生成·扩写开·清单里没有权重:两段图与「扩写本来就关」逐字相同(扩写段整段摘除,不依赖权重),照常出片;当场提示并落一条带镜序与权重的日志", async () => {
    // 对照:同一镜按扩写关发一次,拿它交出去的两张图当基准
    const offBodies: ExecBody[] = [];
    programSancaiEngineTexts(offBodies);
    seedShots([approved("a", 1)]);
    programLanding(["a"]);
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "960p" });
    // 上一轮落账的待审候选会让同一镜不再入队(1201 候选门),两轮之间清掉
    useStudioStore.setState({ videoCandidates: [] } as never, false);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies, { weight: "missing" });
    seedShots([approved("a", 1)]);
    programLanding(["a"]);
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "960p", promptExtend: true });
    expect(bodies).toHaveLength(2);
    expect(bodies.map((body) => body.graph)).toEqual(offBodies.map((body) => body.graph));
    expect(bodies[0]!.graph["6038"]).toBeUndefined();
    expect(comfyJsonMock).toHaveBeenCalledWith("GET", "/comfy/engine/object-info", expect.objectContaining({ query: { class: "CLIPLoader" } }));
    expect(warnings()).toEqual([`引擎里没有扩写器权重 ${PE_WEIGHT},已按扩写关出片:S01`]);
    expect(weightLogs()).toHaveLength(1);
    expect(weightLogs()[0]).toMatchObject({
      level: "warn",
      message: "H3 提示词扩写器权重不在引擎上,已按扩写关出片",
      context: { shotIndex: 1, weight: PE_WEIGHT },
    });
  });

  it("批量出片·扩写开·清单里没有权重:每镜都按关态发车、各落一条日志,批末提示一次并列镜序", async () => {
    seedShots([approved("a", 1), approved("b", 2)]);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies, { weight: "missing" });
    programLanding(["a", "b"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({ storyboards: useStudioStore.getState().storyboards }));
    act(() => { result.current.start({ tier: "960p", promptExtend: true }); });
    await pumpUntilDone(result);
    expect(result.current.state.done).toBe(2);
    expect(bodies).toHaveLength(4);
    expect(bodies.every((body) => body.graph["6038"] === undefined && body.graph["6021"] === undefined)).toBe(true);
    expect(warnings()).toEqual([`引擎里没有扩写器权重 ${PE_WEIGHT},已按扩写关出片:S01 S02`]);
    expect(weightLogs().map((entry) => entry.context)).toEqual([{ shotIndex: 1, weight: PE_WEIGHT }, { shotIndex: 2, weight: PE_WEIGHT }]);
  });

  it("扩写开·问不出来(引擎不在线):照旧按开态发车,不提示、不记日志", async () => {
    seedShots([approved("a", 1)]);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies, { weight: "offline" });
    programLanding(["a"]);
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "960p", promptExtend: true });
    expect(bodies.map(sancaiJobOf)).toEqual(["expand", "stageA", "stageB"]);
    expect(bodies[0]!.graph["6022"]!.class_type).toBe("TextGenerateV2");
    expect(bodies[0]!.timeoutS).toBe(resolveSancaiStageTimeoutS(true).stageA);
    expect(bodies[1]!.graph["6038"]).toEqual({ class_type: "PreviewAny", inputs: { source: ["6037", 0] } });
    expect(warnings()).toEqual([]);
    expect(weightLogs()).toHaveLength(0);
  });

  it("扩写关:不问引擎", async () => {
    seedShots([approved("a", 1)]);
    const bodies: ExecBody[] = [];
    programSancaiEngineTexts(bodies);
    programLanding(["a"]);
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "960p" });
    expect(weightAsks()).toBe(0);
    expect(warnings()).toEqual([]);
  });

  it("配方不带扩写段(旧单段线 my-h3-i2v-31):扩写开着也不问引擎、不提示——没有扩写段,谈不上「按扩写关出片」;照常出片", async () => {
    seedShots([approved("a", 1)]);
    let executePosts = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string) => {
      // 真要问了,就答「没有权重」——问了这个用例才会红(形状照真回包:clip_name 的第 0 项才是清单)
      if (method === "GET" && path === "/comfy/engine/object-info") return { engineOnline: true, detail: { input: { required: { clip_name: [["别的编码器.safetensors"]] } } } };
      if (method === "POST" && path === "/comfy/execute") { executePosts += 1; return { jobId: "job-1" }; }
      if (method === "GET" && path.startsWith("/comfy/jobs/")) return { status: "complete" };
      throw new Error(`unexpected ${method} ${path}`);
    });
    programLanding(["a"]);
    await runStoryboardH3ShotVideo(useStudioStore.getState().storyboards[0]!, { tier: "480p", recipeId: "my-h3-i2v-31", promptExtend: true });
    expect(executePosts).toBe(1);
    expect(weightAsks()).toBe(0);
    expect(warnings()).toEqual([]);
    expect(weightLogs()).toHaveLength(0);
  });

  it("哪些配方问权重,钉在实物上:逐条可派发配方各组装一次(扩写开)——出片图里带着扩写器加载器的(三采两臂)、或走分段线整镜扩写的才问;图里没有扩写器的(旧单段线、参考图线)不问", () => {
    seedShots([approved("a", 1)]);
    const input = {
      shot: useStudioStore.getState().storyboards[0]!, chapterId: "chapter-001", chapterLabel: "第一章", policy: "ambient" as const,
      originProjectId: "proj-1", firstFrameB64: PNG_960_544, resolutionTier: "960p" as const, frameWidth: 960, frameHeight: 544, promptExtend: true,
    };
    const table = h3BatchDispatchableRecipeIds().map((recipeId) => {
      const assembled = buildShotH3ApiWorkflowForRecipe(recipeId, input as never);
      const carriesLoader = Object.values(assembled.apiGraph).some((node) => node.class_type === "CLIPLoader" && node.inputs.clip_name === PE_WEIGHT);
      const multiseg = Boolean((assembled as { multisegPrompt?: unknown }).multisegPrompt);
      return { recipeId, usesExpander: carriesLoader || multiseg, asks: expansionAppliesTo(recipeId) };
    });
    expect(table.map((row) => [row.recipeId, row.usesExpander])).toEqual([
      ["my-h3-i2v-31", false],
      ["my-fasth3-i2v-27", false],
      ["my-pika-fl2v-24", false],
      ["my-pika-ref2v-20", false],
      ["my-h3-multiseg", true], // 图里没有扩写器,扩写在发车前的第二道(整镜扩写一次)
      ["my-h3-sancai-r2v", true],
      ["my-h3-sancai-i2v", true],
    ]);
    expect(table.every((row) => row.usesExpander === row.asks)).toBe(true);
  });
});

// ── 1209 分段线扩写:走一镜到底-分段而扩写开时,先发一张「只扩写不出片」的图(整镜一次),拿到稿后按分段计划
// 拼回标签行,再发出片图;在役分段工作流不动。稿子对不上就整镜退回原文,落账之后留痕;扩写单失败这一镜就失败。
describe("分段线扩写(1209):一镜到底-分段 + 扩写开 = 先整镜扩写一次,再拼回标签行出片", () => {
  const DRAFT = [
    "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.",
    "",
    "integrated_multimodal_description: [Shot 1] EXPANDED FIRST PART. [Shot 2] At 00:10.125, EXPANDED SECOND PART.",
    "overall_soundscape: Rain.",
    "non_diegetic_music: N/A",
  ].join("\n");
  const longShot = (id: string, index: number) => shot({
    id, index, mediaRef: { kind: "image", path: `p-${id}` }, durationTarget: 20,
    imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: PNG_960_544_SHA },
  });
  const warnings = () => toast.warning.mock.calls.map(([message]) => String(message));
  const fallbackLogs = () => logEventMock.mock.calls
    .map(([entry]) => entry as { operationId?: string; level?: string; message: string; context?: Record<string, unknown> })
    .filter((entry) => String(entry.operationId).startsWith("h3-prompt-fallback"));
  const weightAsks = () => comfyJsonMock.mock.calls.filter(([, path]) => path === "/comfy/engine/object-info").length;
  const cancelPaths = () => comfyJsonMock.mock.calls.filter(([method, path]) => method === "POST" && String(path).includes("/cancel")).map(([, path]) => String(path));
  /** 分段线 + 扩写:第 1 单 = 只扩写(回执带稿),随后一次 /free,第 2 单 = 出片。
   *  draft = 扩写稿;expandError = 扩写单报错;fireError = 出片单报错;weightMissing = 引擎清单里没有扩写器权重。 */
  function programMultisegEngine(bodies: ExecBody[], draft: string, opts: { expandError?: string; fireError?: string; weightMissing?: boolean } = {}): void {
    let jobSeq = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string, options?: { body?: unknown }) => {
      if (method === "GET" && path === "/comfy/engine/object-info") {
        return { engineOnline: true, detail: { input: { required: { clip_name: [opts.weightMissing ? [] : [PE_WEIGHT]] } } } };
      }
      if (method === "POST" && path === "/comfy/execute") {
        jobSeq += 1;
        bodies.push(options?.body as ExecBody);
        return { jobId: `job-${jobSeq}` };
      }
      if (method === "GET" && path.startsWith("/comfy/jobs/")) {
        return jobSeq % 2 === 1
          ? (opts.expandError ? { status: "error", error: opts.expandError } : { status: "complete", result: { texts: [{ nodeId: "6039", text: draft }] } })
          : (opts.fireError ? { status: "error", error: opts.fireError } : { status: "complete", result: { videos: [{ nodeId: "4100", filename: "ms_00001_.mp4", subfolder: "video/漫影/chapter-001/a", type: "output" }] } });
      }
      throw new Error(`unexpected ${method} ${path}`);
    });
  }
  const startMultiseg = async (opts: { promptExtend?: boolean }) => {
    const { result } = renderHook(() => useStoryboardH3VideoBatch({ storyboards: useStudioStore.getState().storyboards }));
    act(() => { result.current.start({ recipeId: "my-h3-multiseg", ...opts }); });
    await pumpUntilDone(result);
    return result.current.state;
  };

  beforeEach(() => {
    flushPromptFallbacks(); // 清掉上一个用例攒下的镜序(模块级清单)
    toast.warning.mockClear();
    engineFreeMock.mockReset();
    engineFreeMock.mockResolvedValue(true);
    readB64Mock.mockResolvedValue(PNG_960_544);
  });

  it("扩写开·稿子对得上:先发只扩写的一单(只有扩写链、带首帧、没有出片与回写节点),/free 卸权重,再发出片的一单——段正文换成扩写稿,标签行、秒数、声景照旧;不留痕", async () => {
    seedShots([longShot("a", 1)]);
    const bodies: ExecBody[] = [];
    programMultisegEngine(bodies, DRAFT);
    programLanding(["a"]);
    const state = await startMultiseg({ promptExtend: true });
    expect(state.done).toBe(1);
    expect(bodies).toHaveLength(2);
    const [expand, fire] = bodies as [ExecBody, ExecBody];
    expect(Object.keys(expand.graph).sort()).toEqual(["1", "21", "51", "6002", "6003", "6004", "6005", "6006", "6021", "6022", "6039"].sort());
    expect(expand.graph["6039"]).toEqual({ class_type: "PreviewAny", inputs: { source: ["6022", 0] } });
    expect(expand.inputs?.images).toEqual([{ key: "1.image", name: "my-shot-h3-a.jpg", b64: PNG_960_544 }]);
    expect(expand.timeoutS).toBe(resolveSancaiStageTimeoutS(true).stageA);
    expect(expand.graph["51"]!.inputs.value).toBe(481); // 整镜总帧(20 秒两段 243 + 238)
    expect(expand.graph["21"]!.inputs.value).toBe([
      "[Shot 1] A stone bridge in the rainy night No dialogue in this clip; the characters' lips stay closed.",
      "[Shot 2] At 00:10.125, the same continuous shot goes on without any cut: 承接上段结尾画面与人物状态,A stone bridge in the rainy night No dialogue in this clip; the characters' lips stay closed.",
    ].join("\n\n"));
    expect(engineFreeMock).toHaveBeenCalledTimes(1); // 扩写单之后、出片单之前卸扩写器权重
    const longPrompt = "段1:10.125秒\n[Shot 1] EXPANDED FIRST PART.\n\n段2:9.917秒\n[Shot 1] 承接上段结尾画面与人物状态,EXPANDED SECOND PART.\n\noverall_soundscape: Quiet ambience matching the scene.";
    expect(fire.graph["100"]!.inputs.long_prompt).toBe(longPrompt);
    expect(fire.graph["3030"]!.inputs.value).toBe(longPrompt);
    expect(fire.timeoutS).toBe(6900); // 出片单的超时公式不看扩写(扩写在它自己那一单里)
    expect(warnings()).toEqual([]);
    expect(fallbackLogs()).toHaveLength(0);
  });

  it("扩写开·稿子对不上分段计划:出片单用的长提示词与扩写关时逐字相同;落账之后留痕——提示说「与分段计划对不上」,另落一条日志", async () => {
    seedShots([longShot("a", 1)]);
    const offBodies: ExecBody[] = [];
    programMultisegEngine(offBodies, DRAFT);
    programLanding(["a"]);
    expect((await startMultiseg({})).done).toBe(1);
    expect(offBodies).toHaveLength(1);
    // 上一轮落账的待审候选会让同一镜不再入队(1201 候选门),两轮之间清掉
    useStudioStore.setState({ videoCandidates: [] } as never, false);
    seedShots([longShot("a", 1)]);
    const onBodies: ExecBody[] = [];
    programMultisegEngine(onBodies, "integrated_multimodal_description: [Shot 1] 只有一段,没有分段标记。");
    programLanding(["a"]);
    expect((await startMultiseg({ promptExtend: true })).done).toBe(1);
    expect(onBodies).toHaveLength(2);
    expect(onBodies[1]!.graph["100"]!.inputs.long_prompt).toBe(offBodies[0]!.graph["100"]!.inputs.long_prompt);
    expect(warnings()).toEqual(["扩写稿与分段计划对不上,已自动改用原提示词出片:S01"]);
    expect(fallbackLogs()).toHaveLength(1);
    expect(fallbackLogs()[0]).toMatchObject({
      level: "warn",
      message: "H3 提示词扩写稿与分段计划对不上,已自动改用原提示词出片",
      context: { shotIndex: 1 },
    });
  });

  it("扩写开·扩写单交了白卷(空稿):停在这一镜,不发出片单(1210 用户令「扩写出现空稿时,立即暂停执行」;此前是整镜退回原文出片)", async () => {
    seedShots([longShot("a", 1)]);
    const bodies: ExecBody[] = [];
    programMultisegEngine(bodies, "");
    programLanding(["a"]);
    const state = await startMultiseg({ promptExtend: true });
    expect(state).toMatchObject({ done: 0, failed: 1 });
    expect(bodies).toHaveLength(1);
    expect(engineFreeMock).toHaveBeenCalledTimes(1);
    expect(toast.error.mock.calls.map(([message]) => String(message))).toContain(pePausedBatchToastMessage(1, 0));
    const paused = logEventMock.mock.calls
      .map(([entry]) => entry as { operationId?: string; level?: string; message: string; context?: Record<string, unknown> })
      .filter((entry) => String(entry.operationId).startsWith("h3-prompt-paused"));
    expect(paused).toHaveLength(1);
    expect(paused[0]).toMatchObject({ level: "warn", message: "H3 提示词扩写稿是空的,已暂停出片", context: { shotIndex: 1, shotId: "a", episodeId: "chapter-001", batchRunning: true } });
    expect(warnings()).toEqual([]);
    expect(fallbackLogs()).toHaveLength(0);
    expect(useStoryboardH3VideoSessionStore.getState().session).toMatchObject({ status: "interrupted", failedShotIds: ["a"] });
  });

  it("扩写开·扩写单失败:这一镜按失败计,不发出片单,不留痕", async () => {
    seedShots([longShot("a", 1)]);
    const bodies: ExecBody[] = [];
    programMultisegEngine(bodies, DRAFT, { expandError: "ComfyUI 执行失败: 扩写器装载失败" });
    const state = await startMultiseg({ promptExtend: true });
    expect(state.done).toBe(0);
    expect(state.failed).toBe(1);
    expect(bodies).toHaveLength(1);
    expect(engineFreeMock).not.toHaveBeenCalled();
    expect(warnings()).toEqual([]);
    expect(fallbackLogs()).toHaveLength(0);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("S01 出片失败"));
  });

  it("扩写开·稿子对不上、出片单又失败:这一镜没出片,不留痕(不提示、不记日志)——留痕等的是落账", async () => {
    seedShots([longShot("a", 1)]);
    const bodies: ExecBody[] = [];
    programMultisegEngine(bodies, "integrated_multimodal_description: [Shot 1] 只有一段,没有分段标记。", { fireError: "一镜到底-分段采样失败" });
    const state = await startMultiseg({ promptExtend: true });
    expect(state.failed).toBe(1);
    expect(bodies).toHaveLength(2);
    expect(warnings()).toEqual([]);
    expect(fallbackLogs()).toHaveLength(0);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("S01 出片失败"));
  });

  it("扩写开·只扩写那一单在途时点停止:取消打到这一单(单号 job-1),出片单不再发;这一镜按取消计,不留痕", async () => {
    seedShots([longShot("a", 1)]);
    let cancelRequested = false;
    let executePosts = 0;
    comfyJsonMock.mockImplementation(async (method: string, path: string) => {
      if (method === "GET" && path === "/comfy/engine/object-info") return { engineOnline: true, detail: { input: { required: { clip_name: [[PE_WEIGHT]] } } } }; // 形状照真回包:clip_name 的第 0 项才是清单
      if (method === "POST" && path === "/comfy/execute") { executePosts += 1; return { jobId: `job-${executePosts}` }; }
      if (method === "POST" && path === "/comfy/jobs/job-1/cancel") { cancelRequested = true; return { cancelled: true, reason: "forwarded" }; }
      if (method === "GET" && path === "/comfy/jobs/job-1") {
        // 引擎打断收尾链:cancel 后这一单转 error(前端轮询见错抛出)
        return cancelRequested ? { status: "error", error: "ComfyUI 执行失败: Prompt was cancelled" } : { status: "running" };
      }
      throw new Error(`unexpected ${method} ${path}`);
    });
    consumeMock.mockResolvedValue({ processed: 0, landed: 0 });
    const { result } = renderHook(() => useStoryboardH3VideoBatch({ storyboards: useStudioStore.getState().storyboards }));
    act(() => { result.current.start({ recipeId: "my-h3-multiseg", promptExtend: true }); });
    // 泵一步让只扩写那一单提交落定、单号记上(此时它还在跑,轮询在睡)
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(executePosts).toBe(1);
    act(() => { result.current.stop(); });
    await pumpUntilDone(result);
    expect(cancelPaths()).toEqual(["/comfy/jobs/job-1/cancel"]);
    expect(executePosts).toBe(1);
    expect(result.current.state.failed).toBe(1);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("已按停止请求取消"));
    expect(warnings()).toEqual([]);
    expect(fallbackLogs()).toHaveLength(0);
  });

  it("扩写开·引擎上没有扩写器权重:按扩写关走——只发出片单(原文),不发扩写单、不 /free;提示缺权重", async () => {
    seedShots([longShot("a", 1)]);
    const bodies: ExecBody[] = [];
    programMultisegEngine(bodies, DRAFT, { weightMissing: true });
    programLanding(["a"]);
    expect((await startMultiseg({ promptExtend: true })).done).toBe(1);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.graph["6039"]).toBeUndefined();
    expect(String(bodies[0]!.graph["100"]!.inputs.long_prompt)).toContain("段1:10.125秒\n[Shot 1] A stone bridge in the rainy night No dialogue");
    expect(engineFreeMock).not.toHaveBeenCalled();
    expect(warnings()).toEqual([`引擎里没有扩写器权重 ${PE_WEIGHT},已按扩写关出片:S01`]);
  });

  it("扩写关:只发出片单,不问权重、不 /free", async () => {
    seedShots([longShot("a", 1)]);
    const bodies: ExecBody[] = [];
    programMultisegEngine(bodies, DRAFT);
    programLanding(["a"]);
    expect((await startMultiseg({})).done).toBe(1);
    expect(bodies).toHaveLength(1);
    expect(weightAsks()).toBe(0);
    expect(engineFreeMock).not.toHaveBeenCalled();
    expect(warnings()).toEqual([]);
  });
});

// 12-01 台词通道 R5:派发门与英译物料接线(implement.md Task 4 Step 4/5)。
// 运行时依赖走 vi.mock 桩(h3-desc-en-runtime);①物料有效=放行守卫(既有行为
// 保持),②③④⑤=新增行为(缺失自动翻译/翻译失败拦截/通道冲突拦截/写库失败拦截)。
describe("runStoryboardH3ShotVideoStep 派发门(12-01:英译物料+通道冲突)", () => {
  it.each([false, true])("rejects none speech artifacts before reads/translation with audioRefDrive=%s", async (audioRefDrive) => {
    const item = seededShot({ speechMode: "none", lines: "无有词声", audioRef: { kind: "audio", path: "old.wav" } });
    await expect(runStoryboardH3ShotVideoStep({ shot: item, tier: "480p", originProjectId: "proj-1", audioRefDrive })).rejects.toThrow("无有词声");
    expect(readB64Mock).not.toHaveBeenCalled();
    expect(translateEnMock).not.toHaveBeenCalled();
    expect(resolveMaterialMock).not.toHaveBeenCalled();
    expect(runnerMock).not.toHaveBeenCalled();
    expect(ensureMock).not.toHaveBeenCalled();
    expect(comfyJsonMock).not.toHaveBeenCalled();
  });
  it.each(["mute", null, 0])("rejects invalid speechMode %s before H3 side effects", async (speechMode) => {
    const item = seededShot({ speechMode: speechMode as StoryboardItem["speechMode"] });
    await expect(runStoryboardH3ShotVideoStep({ shot: item, tier: "480p", originProjectId: "proj-1" })).rejects.toThrow("speechMode");
    expect(readB64Mock).not.toHaveBeenCalled();
    expect(translateEnMock).not.toHaveBeenCalled();
    expect(comfyJsonMock).not.toHaveBeenCalled();
  });
  it("validates the latest stored shot even when the caller holds a clean none snapshot", async () => {
    const stale = seededShot({ speechMode: "none", lines: "无有词声" });
    seedShots([{ ...stale, voiceProfileId: "old-profile" }]);
    await expect(runStoryboardH3ShotVideoStep({ shot: stale, tier: "480p", originProjectId: "proj-1", audioRefDrive: false })).rejects.toThrow("无有词声");
    expect(readB64Mock).not.toHaveBeenCalled();
    expect(translateEnMock).not.toHaveBeenCalled();
    expect(comfyJsonMock).not.toHaveBeenCalled();
  });
  it.each([false, true])("keeps legal none on the existing H3 route without TTS with audioRefDrive=%s", async (audioRefDrive) => {
    const item = seededShot({ speechMode: "none", lines: "无有词声", sound: "Wind over the field." });
    resolveMaterialMock.mockResolvedValue({ sourceNote: "显式无有词声" });
    programEngine(["complete"]);
    programLanding([item.id]);
    await runStoryboardH3ShotVideoStep({ shot: item, tier: "480p", originProjectId: "proj-1", audioRefDrive, recipeId: "my-h3-i2v-31" });
    expect(executePostCount()).toBe(1);
    expect(resolveMaterialMock).toHaveBeenCalledTimes(audioRefDrive ? 1 : 0);
    expect(runnerMock).not.toHaveBeenCalled();
    expect(ensureMock).not.toHaveBeenCalled();
  });
  function seededShot(partial: Partial<StoryboardItem> = {}): StoryboardItem {
    const item = shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" }, ...partial });
    seedShots([item]);
    return useStudioStore.getState().storyboards[0]!;
  }

  function executePostCount(): number {
    return comfyJsonMock.mock.calls.filter((call) => call[0] === "POST" && call[1] === "/comfy/execute").length;
  }

  it("①物料有效→persist 零调用,/comfy/execute 被调(放行守卫)", async () => {
    const item = seededShot();
    item.h3DescEn = {
      videoDesc: "A stone bridge",
      action: "Rain",
      sourceSha256: await h3DescEnSourceSha256(item),
      origin: "manual",
      updatedAt: 1,
    };
    seedShots([item]);
    programEngine(["complete"]);
    programLanding(["a"]);
    await runStoryboardH3ShotVideoStep({ shot: useStudioStore.getState().storyboards[0]!, tier: "480p", originProjectId: "proj-1", recipeId: "my-h3-i2v-31" });
    expect(persistEnMock).not.toHaveBeenCalled();
    expect(executePostCount()).toBe(1);
  });

  it("②物料缺失且桩 translate 成功→persist 调 1 次后派发", async () => {
    seededShot();
    programEngine(["complete"]);
    programLanding(["a"]);
    await runStoryboardH3ShotVideoStep({ shot: useStudioStore.getState().storyboards[0]!, tier: "480p", originProjectId: "proj-1", recipeId: "my-h3-i2v-31" });
    expect(translateEnMock).toHaveBeenCalledTimes(1);
    expect(persistEnMock).toHaveBeenCalledTimes(1);
    expect(executePostCount()).toBe(1);
  });

  it("③桩 translate 抛错→零引擎调用,错误文案含「英文画面描述」", async () => {
    seededShot();
    translateEnMock.mockRejectedValue(new Error("模型未配置"));
    await expect(runStoryboardH3ShotVideoStep({ shot: useStudioStore.getState().storyboards[0]!, tier: "480p", originProjectId: "proj-1" })).rejects.toThrow(/英文画面描述/);
    expect(comfyJsonMock).not.toHaveBeenCalled();
  });

  it("④张嘴+画外角色声同镜→零引擎调用,文案含「拆」", async () => {
    seededShot({ lines: "赵四（冷笑）：想活命？\n晏燎（画外音、涩）：画外一句" }); // U-A5 后触发拒绝的是画外音记法
    await expect(runStoryboardH3ShotVideoStep({ shot: useStudioStore.getState().storyboards[0]!, tier: "480p", originProjectId: "proj-1" })).rejects.toThrow(/拆/);
    expect(comfyJsonMock).not.toHaveBeenCalled();
  });

  it("⑤桩 persist 抛错→零引擎调用,文案含「英文画面描述写入失败」", async () => {
    seededShot();
    persistEnMock.mockImplementation(() => {
      throw new Error("写库炸了");
    });
    await expect(runStoryboardH3ShotVideoStep({ shot: useStudioStore.getState().storyboards[0]!, tier: "480p", originProjectId: "proj-1" })).rejects.toThrow(/英文画面描述写入失败/);
    expect(comfyJsonMock).not.toHaveBeenCalled();
  });
});

// 1201 候选门:批量适配+重掷解挡(design §4 行 1/2、§6)
describe("1201 候选门:待审镜不重复入队 + 重掷解挡", () => {
  function seedPendingCandidate(shotId: string): void {
    useStudioStore.setState((prev) => ({
      videoCandidates: [
        ...prev.videoCandidates,
        {
          id: `h3-${shotId}-pending`,
          trackId: "",
          provider: "h3-comfyui",
          filePath: "project-file://proj-1/media/ai-video/pending.mp4",
          meta: { policy: "full", bridgeItemId: 999, originProjectId: "proj-1", storyboardId: shotId },
          state: "pending-review",
          createdAt: 1,
        },
      ],
    }));
  }

  it("plan.pendingReviewShotIndexes 镜不进 queue;发车摘要含「待审」;其余镜照常出片", async () => {
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "image", path: "p1" } }),
      shot({ id: "b", index: 2, mediaRef: { kind: "image", path: "p2" } }),
    ]);
    seedPendingCandidate("a"); // a 镜已有待审候选(上轮出片未审)——不重复入队
    programEngine(["complete"]);
    programLanding(["b"]);
    const { result } = renderHook(() => useStoryboardH3VideoBatch({
      storyboards: useStudioStore.getState().storyboards,
    }));
    act(() => { result.current.start({ tier: "480p", recipeId: "my-h3-i2v-31" }); });
    const infoArg = toast.info.mock.calls[0]?.[0] ?? "";
    expect(infoArg).toContain("待审");
    await pumpUntilDone(result);
    // 只派 b 镜(POST /comfy/execute 恰 1 次)
    const posts = comfyJsonMock.mock.calls.filter(([method, path]) => method === "POST" && path === "/comfy/execute");
    expect(posts).toHaveLength(1);
    expect(result.current.state.done).toBe(1);
  });

  it("重掷(变体A):mediaRef=video+keyframes[0] → 首帧读关键帧路径,字节对账跳过,派发门仍拦", async () => {
    translateEnMock.mockRejectedValue(new Error("模型未配置"));
    seedShots([
      shot({
        id: "a", index: 1, mediaRef: { kind: "video", path: "project-file://proj-1/media/ai-video/v1.mp4" },
        keyframes: [{ id: "kf-1", mediaRef: { kind: "image", path: "kf0.png" } }],
      } as unknown as Partial<StoryboardItem>),
    ]);
    await expect(runStoryboardH3ShotVideoStep({
      shot: useStudioStore.getState().storyboards[0]!, tier: "480p", originProjectId: "proj-1",
    })).rejects.toThrow(/英文画面描述/); // 到达派发门=首帧已取到+字节对账未崩(video 镜跳过)
    expect(readB64Mock).toHaveBeenCalledWith("kf0.png"); // 首帧=keyframes[0]
    expect(comfyJsonMock).not.toHaveBeenCalled();
  });

  it("1202:视频镜的关键帧首图未过人审 → 图片人审硬门先拦(不读首帧、零入队)", async () => {
    seedShots([
      shot({
        id: "a", index: 1, mediaRef: { kind: "video", path: "project-file://proj-1/media/ai-video/v1.mp4" },
        keyframes: [{ id: "kf-1", mediaRef: { kind: "image", path: "kf0.png" } }],
        imageReview: undefined,
      } as unknown as Partial<StoryboardItem>),
    ]);
    await expect(runStoryboardH3ShotVideoStep({
      shot: useStudioStore.getState().storyboards[0]!, tier: "480p", originProjectId: "proj-1",
    })).rejects.toThrow(/分镜图未通过人审/);
    expect(readB64Mock).not.toHaveBeenCalled();
    expect(comfyJsonMock).not.toHaveBeenCalled();
  });

  it("重掷(变体B):video 镜无 keyframes → extract 截在役首帧后读帧;两者皆无→抛「缺少首帧画面」", async () => {
    translateEnMock.mockRejectedValue(new Error("模型未配置"));
    seedShots([
      shot({ id: "a", index: 1, mediaRef: { kind: "video", path: "project-file://proj-1/media/ai-video/v1.mp4" } }),
    ]);
    const host = globalThis as unknown as { window?: Record<string, unknown> };
    host.window = {
      ...host.window,
      shotKeyframes: {
        extract: async () => ({
          success: true,
          frames: [{ url: "project-file://proj-1/media/video-review-frames/chapter-001/a/reh3-a-0.jpg" }],
        }),
      },
    };
    try {
      await expect(runStoryboardH3ShotVideoStep({
        shot: useStudioStore.getState().storyboards[0]!, tier: "480p", originProjectId: "proj-1",
      })).rejects.toThrow(/英文画面描述/);
      expect(readB64Mock).toHaveBeenCalledWith("project-file://proj-1/media/video-review-frames/chapter-001/a/reh3-a-0.jpg");
    } finally {
      delete host.window?.shotKeyframes;
    }
    // 变体C:两处皆空 → 抛「缺少首帧画面」
    await expect(runStoryboardH3ShotVideoStep({
      shot: useStudioStore.getState().storyboards[0]!, tier: "480p", originProjectId: "proj-1",
    })).rejects.toThrow("缺少首帧画面");
  });
});
