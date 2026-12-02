// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveWorkflowNodeDocument } from "./useWorkflowNodeEditor";
import {
  runCanvasStageDocSave,
  runCanvasStoryboardReview,
  type CanvasReviewWriteInput,
  type ReviewShot,
  type StageStashRequest,
} from "./canvas-stage-hooks";

// 三型保存管线桩:本件只验钩体怎么调它(入参一致/零触达),管线自身的行为例在
// useWorkflowNodeEditor.test.tsx(saveWorkflowNodeDocument 一组)
vi.mock("./useWorkflowNodeEditor", () => ({
  saveWorkflowNodeDocument: vi.fn(async () => ({ message: "剧本已保存" })),
}));
const savePipeline = vi.mocked(saveWorkflowNodeDocument);

/**
 * F-8(1202 晚整改):画布内图片人审宿主钩体的行为例——此前钩体只住在 index.tsx 的
 * sidebarActions 里,只有源码串契约、零行为例。依赖全注入(sidecar 请求/图源/读盘/写入口)。
 */

const IMAGE_SHOT: ReviewShot = { id: "sb-1", mediaRef: { kind: "image", path: "/p/sb-1.png" }, keyframes: [] } as ReviewShot;
const KEYFRAME_SHOT: ReviewShot = {
  id: "sb-2", mediaRef: { kind: "video", path: "/p/sb-2.mp4" },
  keyframes: [{ id: "kf-1", mediaRef: { kind: "image", path: "/p/sb-2-kf.png" } }] as never,
} as ReviewShot;

const SAVE_ID = "a".repeat(32);

function harness(stash: Record<string, unknown>, storyboards: ReviewShot[] = [IMAGE_SHOT, KEYFRAME_SHOT]) {
  const request = vi.fn(async <T,>(_method: string, _path: string, _options?: unknown) => stash as T) as unknown as StageStashRequest & ReturnType<typeof vi.fn>;
  const readImage = vi.fn(async (source: string) => `b64:${source}`);
  const write = vi.fn(async (_shotId: string, _input: CanvasReviewWriteInput) => undefined);
  const imageSource = (shot: ReviewShot) => {
    if (shot.mediaRef?.kind === "image" && shot.mediaRef.path) return shot.mediaRef.path;
    return shot.keyframes?.[0]?.mediaRef?.kind === "image" ? shot.keyframes[0]!.mediaRef.path : undefined;
  };
  const run = () => runCanvasStoryboardReview({
    saveId: SAVE_ID, request, projectId: "project-a", episodeId: "chapter-001",
    storyboards, imageSource, readImage, write,
  });
  return { run, request, readImage, write };
}

const approved = { projectId: "project-a", episodeId: "chapter-001", shotId: "sb-1", status: "approved", singleAppearancePassed: true, reasons: [] };

describe("F-8 runCanvasStoryboardReview(画布内图片人审宿主钩体,可注入)", () => {
  it("参数一致:取件=GET /comfy/bridge/stage/review?saveId;写入口恰一次,入参=(镜 id,暂存件三字段+存盘字节+证据路径)", async () => {
    const { run, request, readImage, write } = harness({ ...approved, status: "rejected", singleAppearancePassed: false, reasons: ["眼神不对", "手部畸形"] });
    await run();
    expect(request.mock.calls).toEqual([["GET", "/comfy/bridge/stage/review", { query: { saveId: SAVE_ID } }]]);
    expect(readImage.mock.calls).toEqual([["/p/sb-1.png"]]); // 读的是分镜图源(存盘字节),不是画布缩略图
    expect(write.mock.calls).toEqual([["sb-1", {
      status: "rejected", singleAppearancePassed: false, reasons: ["眼神不对", "手部畸形"],
      imageBase64: "b64:/p/sb-1.png", evidencePath: "/p/sb-1.png",
    }]]);
  });

  it("视频镜取关键帧首图为审核所见(与硬门同判据)", async () => {
    const { run, readImage, write } = harness({ ...approved, shotId: "sb-2" });
    await run();
    expect(readImage.mock.calls).toEqual([["/p/sb-2-kf.png"]]);
    expect(write.mock.calls[0]![0]).toBe("sb-2");
    expect(write.mock.calls[0]![1].evidencePath).toBe("/p/sb-2-kf.png");
  });

  it("异项目章拒:暂存件的项目或章节≠当前 → 可读拒绝,零读盘零写入", async () => {
    for (const bad of [{ projectId: "project-b" }, { episodeId: "chapter-002" }, { projectId: "project-b", episodeId: "chapter-002" }]) {
      const { run, readImage, write } = harness({ ...approved, ...bad });
      await expect(run(), JSON.stringify(bad)).rejects.toThrow(/人审暂存件的项目\/章节与当前不一致/);
      expect(readImage).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
    }
  });

  it("镜不在章拒:暂存件 shotId 不在当前章分镜 → 可读拒绝,零读盘零写入", async () => {
    const { run, readImage, write } = harness({ ...approved, shotId: "sb-gone" });
    await expect(run()).rejects.toThrow("镜 sb-gone 不在当前章分镜(章/分片换代?请重开工作流)");
    expect(readImage).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("形状不合格拒:status 非二值 / 勾选非布尔 / reasons 非字符串数组 → 可读拒绝,零读盘零写入", async () => {
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ status: "maybe" }, /人审暂存件 status 无效/],
      [{ status: undefined }, /人审暂存件 status 无效/],
      [{ singleAppearancePassed: "yes" }, /人审暂存件形状无效/],
      [{ reasons: "x" }, /人审暂存件形状无效/],
      [{ reasons: ["ok", 7] }, /人审暂存件形状无效/],
    ];
    for (const [bad, pattern] of cases) {
      const { run, readImage, write } = harness({ ...approved, ...bad });
      await expect(run(), JSON.stringify(bad)).rejects.toThrow(pattern);
      expect(readImage).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
    }
  });

  it("没有可人审的分镜图=拒绝(不拿空字节去过写入口)", async () => {
    const { run, write } = harness({ ...approved, shotId: "sb-3" }, [IMAGE_SHOT,
      { id: "sb-3", mediaRef: { kind: "video", path: "/p/sb-3.mp4" }, keyframes: [] } as ReviewShot]);
    await expect(run()).rejects.toThrow("镜 sb-3 没有可人审的分镜图");
    expect(write).not.toHaveBeenCalled();
  });

  it("读盘失败=原样上抛(不写入口);写入口抛错=原样上抛(失败面可见不静默)", async () => {
    const { run, readImage, write } = harness(approved);
    readImage.mockRejectedValueOnce(new Error("EACCES: 读图失败"));
    await expect(run()).rejects.toThrow("EACCES: 读图失败");
    expect(write).not.toHaveBeenCalled();
    write.mockRejectedValueOnce(new Error("分镜 sb-1 写入失败"));
    await expect(run()).rejects.toThrow("分镜 sb-1 写入失败");
  });
});

/**
 * F-8(1202 晚整改;主会话代裁 D-9):画布内文档编辑保存宿主钩体的行为例——此前钩体只住在
 * index.tsx 的 sidebarActions 里,只有源码串契约、零行为例。依赖全注入(sidecar 请求/落库依赖/
 * 章定位用的 store 快照);保存管线打桩,只验「怎么调它」。
 */
describe("F-8 runCanvasStageDocSave(画布内文档编辑保存宿主钩体,可注入)", () => {
  const SAVE_ID = "c".repeat(32);
  // productionEpisodeId=老默认 "episode-1" → 按 App 同口径从 store 定位(无草稿→当前章 activeChapterId)
  const store = { agentWorkData: [], activeChapterId: "chapter-001" } as never;
  const stashed = { projectId: "project-a", episodeId: "chapter-001", stageKey: "script", text: "新剧本\n" };

  function harness(stash: Record<string, unknown>, overrides: Record<string, unknown> = {}) {
    const request = vi.fn(async <T,>(_method: string, _path: string, _options?: unknown) => stash as T) as unknown as StageStashRequest & ReturnType<typeof vi.fn>;
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    const run = () => runCanvasStageDocSave({
      saveId: SAVE_ID, request, projectId: "project-a", productionEpisodeId: "episode-1",
      saveAgentWorkData: saveAgentWorkData as never, saveScriptPlan: saveScriptPlan as never, store, ...overrides,
    });
    return { run, request, saveAgentWorkData, saveScriptPlan };
  }

  beforeEach(() => {
    savePipeline.mockClear();
  });

  it("参数一致: 取件=GET /comfy/bridge/stage/doc?saveId;章按 App 同口径定位;保存管线恰一次,入参=(件三字段+当前项目章+落库依赖+source=canvas)", async () => {
    const { run, request, saveAgentWorkData, saveScriptPlan } = harness(stashed);
    await run();
    expect(request.mock.calls).toEqual([["GET", "/comfy/bridge/stage/doc", { query: { saveId: SAVE_ID } }]]);
    expect(savePipeline).toHaveBeenCalledTimes(1);
    expect(savePipeline).toHaveBeenCalledWith({
      kind: "script", text: "新剧本\n", episodeId: "chapter-001", projectId: "project-a",
      saveAgentWorkData, saveScriptPlan, source: "canvas", // source=canvas:F-6 的画布 JSON 可读拒绝靠它
    });
  });

  it("异项目章拒: 暂存件的项目或章节≠当前 → 可读拒绝,零落库;章定位不了(D6)=原样上抛,零落库", async () => {
    for (const bad of [{ projectId: "project-b" }, { episodeId: "chapter-002" }, { projectId: "project-b", episodeId: "chapter-002" }]) {
      const { run } = harness({ ...stashed, ...bad });
      await expect(run(), JSON.stringify(bad)).rejects.toThrow(/文档暂存件的项目\/章节与当前不一致/);
    }
    expect(savePipeline).not.toHaveBeenCalled();
    // 章定位不了(无草稿、无当前章)=D6 抛错现形,不猜章
    const { run: blind, request } = harness(stashed, { store: { agentWorkData: [] } as never });
    await expect(blind()).rejects.toThrow(/无法定位剧本章/);
    expect(request).toHaveBeenCalledTimes(1); // 取件已发生(取件即吊销),但零落库
    expect(savePipeline).not.toHaveBeenCalled();
  });

  it("件形状不合格拒: 非可写文档型 / text 非字符串 / 无项目 → 可读拒绝,零落库;管线抛错=原样上抛(拒绝原因可见不静默)", async () => {
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ stageKey: "assets" }, /stageKey 无效/],
      [{ stageKey: undefined }, /stageKey 无效/],
      [{ text: 7 }, /text 无效/],
      [{ text: undefined }, /text 无效/],
    ];
    for (const [bad, pattern] of cases) {
      const { run } = harness({ ...stashed, ...bad });
      await expect(run(), JSON.stringify(bad)).rejects.toThrow(pattern);
    }
    const { run: noProject } = harness(stashed, { projectId: "" });
    await expect(noProject()).rejects.toThrow(/请先选择项目/);
    expect(savePipeline).not.toHaveBeenCalled();
    savePipeline.mockRejectedValueOnce(new Error("导演规划结构不合格：缺少固定二级标题"));
    const { run } = harness(stashed);
    await expect(run()).rejects.toThrow("导演规划结构不合格：缺少固定二级标题");
  });
});
