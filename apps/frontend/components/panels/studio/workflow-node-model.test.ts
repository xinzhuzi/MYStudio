import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  PRODUCTION_FLOW_EDGES,
  PRODUCTION_FLOW_NODE_IDS,
  buildAssetLibraryMatchNamesForProductionFlow,
  buildAssetLibraryMediaMapForProductionFlow,
  buildProductionFlowModel,
} from "./workflow-node-model";
import { buildWorkbenchAssetMediaMap } from "./WorkbenchTab";
import type { StudioManualCatalog } from "@/lib/studio/manuals";
import type { StoryboardItem } from "@/types/studio";
import { makeCurrentSlot } from "@/lib/studio/remotion/remotion-workspace-test-fixtures";

const manualCatalog: StudioManualCatalog = {
  visual: [
    {
      id: "visual-rain-ink",
      kind: "visual",
      name: "雨夜水墨风格",
      modules: {
        director_planning_style: "视觉风格导演规划规则：雨夜、断剑、冷光、压迫纵深。",
        director_storyboard: "视觉风格分镜提示词规则：水墨人物、动作、构图。",
        director_storyboard_table_style: "视觉风格分镜表规则：水墨镜头节奏和转场。",
        art_storyboard_video: "视觉风格视频提示词规则：首帧和动态描述。",
      },
      images: [],
      builtin: true,
      source: "bundled",
      completenessScore: 1,
      moduleCount: 1,
      imageCount: 0,
    },
  ],
  director: [
    {
      id: "director-xianxia",
      kind: "director",
      name: "仙侠悬疑叙事",
      modules: {
        director_planning_narrative: "题材导演规划规则：保留台词、按场次拆分、强化悬疑节奏。",
        director_storyboard_table_narrative: "题材分镜表规则：道劫叙事、角色和道具必须入镜。",
      },
      images: [],
      builtin: true,
      source: "bundled",
      completenessScore: 1,
      moduleCount: 1,
      imageCount: 0,
    },
  ],
};

describe("production workflow node model", () => {
  it("projects storyboard image workflow graph targets onto tiles", () => {
    const storyboards = [{
      id: "sb-035",
      episodeId: "chapter-001",
      index: 35,
      trackKey: "track-1",
      trackId: "track-1",
      duration: 2,
      prompt: "第三十五镜",
      videoDesc: "第三十五镜",
      assetIds: [],
      state: "ready",
    }] satisfies StoryboardItem[];
    const model = buildProductionFlowModel({
      episodeId: "chapter-001",
      agentWorkData: [],
      entityExtractions: [],
      scriptPlans: [],
      storyboards,
      imageWorkflows: [{
        id: "storyboard-flow-chapter-001-035",
        name: "第三十五镜",
        target: { kind: "storyboard", id: "sb-035" },
        nodes: [],
        edges: [],
        createdAt: 1,
        updatedAt: 2,
      }],
      productionTracks: [],
      videoCandidates: [],
    });
    expect(model.nodes.find((node) => node.id === "storyboard")?.storyboardTiles).toEqual([
      expect.objectContaining({ id: "sb-035", imageWorkflowId: "storyboard-flow-chapter-001-035" }),
    ]);
  });

  it("1201:视频镜磁贴带分镜图源与版本戳(previewSource=keyframes[0],与缩略上传同源)", () => {
    const final = "project-file://p/workflow-images/chapter-001/S11-final.png";
    const storyboards = [{
      id: "sb-011",
      episodeId: "chapter-001",
      index: 11,
      trackKey: "track-1",
      trackId: "track-1",
      duration: 9,
      prompt: "第十一镜",
      videoDesc: "第十一镜",
      assetIds: [],
      state: "ready",
      mediaRef: { kind: "video", path: "project-file://p/videos-4k/s11.mp4" },
      keyframes: [{ frameId: "sb-011-kf-1", inUs: 0, mediaRef: { kind: "image", path: final } }],
      imageReview: { status: "approved", contentSha256: "a".repeat(64) },
    }] as unknown as StoryboardItem[];
    const model = buildProductionFlowModel({
      episodeId: "chapter-001",
      agentWorkData: [],
      entityExtractions: [],
      scriptPlans: [],
      storyboards,
      imageWorkflows: [],
      productionTracks: [],
      videoCandidates: [],
    });
    const tile = model.nodes.find((node) => node.id === "storyboard")?.storyboardTiles?.[0];
    expect(tile).toMatchObject({
      id: "sb-011",
      mediaPath: "project-file://p/videos-4k/s11.mp4",
      previewSource: final,
    });
    expect(tile?.previewVersion).toMatch(/^[0-9a-f]{8}$/);
  });

  it("keeps the Remotion production scope chapter-local and requires a matching current slot", () => {
    const slot = makeCurrentSlot();
    const storyboards = [
      {
        id: "shot-001",
        episodeId: "chapter-001",
        index: 1,
        trackKey: "track-1",
        trackId: "track-1",
        duration: 2,
        prompt: "第一镜",
        videoDesc: "第一镜",
        assetIds: [],
        state: "ready",
      },
      {
        id: "shot-002",
        episodeId: "chapter-002",
        index: 1,
        trackKey: "track-2",
        trackId: "track-2",
        duration: 2,
        prompt: "另一章",
        videoDesc: "另一章",
        assetIds: [],
        state: "ready",
      },
    ] satisfies StoryboardItem[];
    const model = buildProductionFlowModel({
      episodeId: "chapter-001",
      agentWorkData: [],
      entityExtractions: [],
      scriptPlans: [],
      storyboards,
      productionTracks: [],
      videoCandidates: [],
      remotionQueueJobs: [slot.job],
      remotionCurrentShotSlots: [slot],
    });
    const production = model.nodes.find((node) => node.id === "remotionProduction");
    expect(production?.remotionSummary).toMatchObject({ total: 1, succeeded: 1, chapterReady: true });
    expect(production?.remotionShots?.map((shot) => shot.shotId)).toEqual(["shot-001"]);
    expect(model.remotionShotSlots).toHaveLength(1);

    const withoutSlot = buildProductionFlowModel({
      episodeId: "chapter-001",
      agentWorkData: [],
      entityExtractions: [],
      scriptPlans: [],
      storyboards: [storyboards[0]],
      productionTracks: [],
      videoCandidates: [],
      remotionQueueJobs: [slot.job],
      remotionCurrentShotSlots: [],
    });
    expect(withoutSlot.nodes.find((node) => node.id === "remotionProduction")?.remotionSummary).toMatchObject({
      total: 1,
      succeeded: 0,
      blocked: 1,
      chapterReady: false,
    });
    const blockedProduction = withoutSlot.nodes.find((node) => node.id === "remotionProduction");
    // 1128 状态文字说真话:只有阻塞、没有失败时不得显示「有失败」
    expect(blockedProduction?.status).toBe("warning");
    expect(blockedProduction?.statusText).toBe("阻塞 1 镜");
  });

  // 1214 节点状态口径统一:「视频出了没有」只认在役媒体(章验收卡同判据 storyboardHasVideo
  // 现算);成片只认工作台登记的成片路径。镜子里的情形:19 镜在役视频齐全、Remotion 队列
  // 19 个 job 成功但 current slot 一个没对上——逐镜行照旧记 blocked,单镜视频生产与
  // 后期制作此前只读这份队列,跟着报「阻塞 19 镜」「0/19」,与分镜面板「已完成 · 分镜视频
  // 19/19」同屏打架。
  /** 一章 count 镜:前 withVideo 镜带在役视频(mediaRef=video);Remotion 队列每镜一个
   *  成功 job(夹具 job 换 id 与镜)。不传 current slot=逐镜行全记 blocked。 */
  function queueChapter(count: number, withVideo: number) {
    const slot = makeCurrentSlot();
    const storyboards = Array.from({ length: count }, (_, i) => ({
      id: `shot-${String(i + 1).padStart(3, "0")}`,
      episodeId: "chapter-001",
      index: i + 1,
      trackKey: `track-${i + 1}`,
      trackId: `track-${i + 1}`,
      duration: 5,
      prompt: `第${i + 1}镜`,
      videoDesc: `第${i + 1}镜`,
      assetIds: [],
      state: "ready" as const,
      ...(i < withVideo
        ? { mediaRef: { kind: "video" as const, path: `project-file://p/videos-4k/s${i + 1}.mp4` } }
        : {}),
    })) satisfies StoryboardItem[];
    const remotionQueueJobs = storyboards.map((item, i) => ({
      ...slot.job,
      jobId: `shot:job-${i + 1}`,
      target: { kind: "shot" as const, chapterId: "chapter-001", shotId: item.id, shotRevision: 1 },
    }));
    return { storyboards, remotionQueueJobs };
  }

  it("1214:在役视频出齐时,单镜视频生产与后期制作跟分镜面板同数同态,不再叠报 Remotion 队列的阻塞与 0/N", () => {
    const { storyboards, remotionQueueJobs } = queueChapter(19, 19);
    const model = buildProductionFlowModel({
      episodeId: "chapter-001",
      agentWorkData: [],
      entityExtractions: [],
      scriptPlans: [],
      storyboards,
      productionTracks: [],
      videoCandidates: [],
      remotionQueueJobs,
      remotionCurrentShotSlots: [],
      acceptance: {
        assets: { total: 0, success: 0, failed: 0 },
        derived: { total: 0, success: 0, failed: 0 },
        storyboard: { totalShots: 19, videoReady: 19, ready: 19 },
      },
    });
    const production = model.nodes.find((node) => node.id === "remotionProduction");
    const workbench = model.nodes.find((node) => node.id === "workbench");
    const panel = model.nodes.find((node) => node.id === "storyboard");
    // 前提:队列侧 19 镜全是 blocked(本包不动 buildRemotionShots/summarizeRemotionShots)
    expect(production?.remotionSummary).toMatchObject({
      total: 19, succeeded: 0, blocked: 19, chapterReady: false,
    });
    // 参照:分镜面板读在役媒体=已完成 · 19/19
    expect(panel?.status).toBe("ready");
    expect(panel?.metrics).toContain("分镜视频 19/19");
    // 单镜视频生产:与面板同数同态,不再出现阻塞/失败
    expect(production?.status).toBe("ready");
    expect(production?.statusText).toBeUndefined();
    expect(production?.metrics).toEqual(["19/19 个分镜视频"]);
    // 后期制作:同一个数;没有成片登记行=成片芯片照旧说没出
    expect(workbench?.status).toBe("ready");
    expect(workbench?.metrics).toEqual(["19/19 个分镜已就绪", "章节成片还没出"]);
  });

  it("1214 反例:在役未齐时照旧上报队列的阻塞,视频数按在役实数(2 镜只 1 镜在役)", () => {
    const { storyboards, remotionQueueJobs } = queueChapter(2, 1);
    const model = buildProductionFlowModel({
      episodeId: "chapter-001",
      agentWorkData: [],
      entityExtractions: [],
      scriptPlans: [],
      storyboards,
      productionTracks: [],
      videoCandidates: [],
      remotionQueueJobs,
      remotionCurrentShotSlots: [],
    });
    const production = model.nodes.find((node) => node.id === "remotionProduction");
    const workbench = model.nodes.find((node) => node.id === "workbench");
    expect(production?.remotionSummary).toMatchObject({ total: 2, succeeded: 0, blocked: 2 });
    // 队列的阻塞照旧上报(警示文字+芯片),但「几个分镜视频」是与面板同一个在役实数
    expect(production?.status).toBe("warning");
    expect(production?.statusText).toBe("阻塞 2 镜");
    expect(production?.metrics).toEqual(["1/2 个分镜视频", "阻塞 2"]);
    // 后期制作不看队列:在役有 1 镜=进行中,与芯片 1/2 同一个说法(此前读队列「没有
    // 成功镜」报未开始,同卡打架);没出齐就不说工作台可进入
    expect(workbench?.status).toBe("pending");
    expect(workbench?.metrics).toEqual(["1/2 个分镜已就绪", "章节成片还没出"]);
    expect(workbench?.previewLines).toContain("章节工作台 · 等待全部分镜成功");
  });

  // 评审必改补的两格(此前两个测试件都没有):队列全成功但在役未齐、在役部分且队列空。
  // 状态此前只认 Remotion 队列,同一张卡的芯片已改认在役——这两格里卡内自相矛盾,
  // 并与分镜面板唱反调(「已完成 · 0/19」对「缺视频 19 镜」;「未开始 · 10/19」对「缺视频 9 镜」)。
  /** 队列全成功且槽位对上:每个 job 配一个与之相符的 current slot(逐镜行记 succeeded) */
  function matchedSlots(jobs: ReturnType<typeof queueChapter>["remotionQueueJobs"]) {
    const base = makeCurrentSlot();
    return jobs.map((job) => ({ ...base, target: job.target, job }));
  }

  it("1214:队列全成功但在役未齐时,两个节点不得报已完成(与分镜面板同向、同卡不打架)", () => {
    const { storyboards, remotionQueueJobs } = queueChapter(19, 0);
    const model = buildProductionFlowModel({
      episodeId: "chapter-001",
      agentWorkData: [],
      entityExtractions: [],
      scriptPlans: [],
      storyboards,
      productionTracks: [],
      videoCandidates: [],
      remotionQueueJobs,
      remotionCurrentShotSlots: matchedSlots(remotionQueueJobs),
      acceptance: {
        assets: { total: 0, success: 0, failed: 0 },
        derived: { total: 0, success: 0, failed: 0 },
        storyboard: { totalShots: 19, videoReady: 0, ready: 0 },
      },
    });
    const production = model.nodes.find((node) => node.id === "remotionProduction");
    const workbench = model.nodes.find((node) => node.id === "workbench");
    const panel = model.nodes.find((node) => node.id === "storyboard");
    // 前提:队列侧 19 镜全成功(chapterReady),但在役一条视频都没落
    expect(production?.remotionSummary).toMatchObject({ total: 19, succeeded: 19, blocked: 0, chapterReady: true });
    // 参照:分镜面板读在役媒体=缺视频 19 镜
    expect(panel?.status).toBe("warning");
    expect(panel?.statusText).toBe("缺视频 19 镜");
    expect(panel?.metrics).toContain("分镜视频 0/19");
    // 单镜视频生产:在役一条都没有=未开始,芯片同一个数;不得跟着队列报已完成
    expect(production?.status).toBe("empty");
    expect(production?.statusText).toBeUndefined();
    expect(production?.metrics).toEqual(["0/19 个分镜视频"]);
    // 后期制作:同向(没就绪),不说工作台可进入
    expect(workbench?.status).toBe("empty");
    expect(workbench?.metrics).toEqual(["0/19 个分镜已就绪", "章节成片还没出"]);
    expect(workbench?.previewLines).toContain("章节工作台 · 等待全部分镜成功");
  });

  it("1214:在役部分且队列空时,两个节点按在役实数说话(有=进行中),不得报未开始或已完成", () => {
    const { storyboards } = queueChapter(19, 10);
    const model = buildProductionFlowModel({
      episodeId: "chapter-001",
      agentWorkData: [],
      entityExtractions: [],
      scriptPlans: [],
      storyboards,
      productionTracks: [],
      videoCandidates: [],
      acceptance: {
        assets: { total: 0, success: 0, failed: 0 },
        derived: { total: 0, success: 0, failed: 0 },
        storyboard: { totalShots: 19, videoReady: 10, ready: 10 },
      },
    });
    const production = model.nodes.find((node) => node.id === "remotionProduction");
    const workbench = model.nodes.find((node) => node.id === "workbench");
    const panel = model.nodes.find((node) => node.id === "storyboard");
    // 前提:队列空,在役 10/19
    expect(production?.remotionSummary).toMatchObject({ total: 19, succeeded: 0, blocked: 0, chapterReady: false });
    // 参照:分镜面板读在役媒体=缺视频 9 镜
    expect(panel?.status).toBe("warning");
    expect(panel?.statusText).toBe("缺视频 9 镜");
    expect(panel?.metrics).toContain("分镜视频 10/19");
    // 单镜视频生产:在役有=进行中,芯片同一个数;不得因为队列空报未开始
    expect(production?.status).toBe("pending");
    expect(production?.statusText).toBeUndefined();
    expect(production?.metrics).toEqual(["10/19 个分镜视频"]);
    // 后期制作:同向(在役有=进行中),没出齐不说工作台可进入
    expect(workbench?.status).toBe("pending");
    expect(workbench?.metrics).toEqual(["10/19 个分镜已就绪", "章节成片还没出"]);
    expect(workbench?.previewLines).toContain("章节工作台 · 等待全部分镜成功");
  });

  // 1230 用户裁定(真机取证 12-26-canvas-header-stale-named-active/research/evidence-20261230
  // AC1/AC5):在役视频已出齐、重出草稿时某镜渲染失败,头区此前从头到尾不报。1214 口径
  // 「出齐=已完成,不叠报队列失败」不回退(状态行不动),另加一颗不抢状态行的芯片
  // 「草稿渲染失败 N」;失败任务处理掉(重试成功/清掉)随之消失。
  /** 把若干镜的队列 job 改成渲染失败(重出草稿时失败的情形) */
  function failJobs(
    remotionQueueJobs: ReturnType<typeof queueChapter>["remotionQueueJobs"],
    failedShotIds: string[],
  ) {
    return remotionQueueJobs.map((job) => failedShotIds.includes(job.target.shotId)
      ? {
          ...job,
          jobId: `${job.jobId}:failed`,
          status: "failed" as const,
          error: { code: "visual_source_sha256_mismatch", message: "画面源文件已变化", stage: "S4" as const },
        }
      : job);
  }
  function buildQueuedChapter(
    storyboards: ReturnType<typeof queueChapter>["storyboards"],
    remotionQueueJobs: ReturnType<typeof queueChapter>["remotionQueueJobs"],
    remotionCurrentShotSlots: Parameters<typeof buildProductionFlowModel>[0]["remotionCurrentShotSlots"] = [],
  ) {
    return buildProductionFlowModel({
      episodeId: "chapter-001",
      agentWorkData: [],
      entityExtractions: [],
      scriptPlans: [],
      storyboards,
      productionTracks: [],
      videoCandidates: [],
      remotionQueueJobs,
      remotionCurrentShotSlots,
    }).nodes.find((node) => node.id === "remotionProduction");
  }

  it("1230:在役未齐且有失败时照旧走 1214 口径(警示文字+失败/阻塞芯片),不出现草稿失败芯片", () => {
    const { storyboards, remotionQueueJobs } = queueChapter(3, 2);
    const production = buildQueuedChapter(storyboards, failJobs(remotionQueueJobs, ["shot-003"]));
    // 前提:在役 2/3 未齐;队列 1 镜失败、2 镜阻塞
    expect(production?.remotionSummary).toMatchObject({ total: 3, failed: 1, blocked: 2 });
    expect(production?.status).toBe("warning");
    expect(production?.statusText).toBe("失败 1 镜");
    expect(production?.metrics).toEqual(["2/3 个分镜视频", "失败 1", "阻塞 2"]);
  });

  it("1230:在役出齐且队列没有失败时,没有草稿失败芯片(重出草稿进行中也不例外)", () => {
    const { storyboards, remotionQueueJobs } = queueChapter(19, 19);
    // 队列:1 镜渲染中,18 镜成功但没对上槽位(阻塞不是失败)
    const jobs = remotionQueueJobs.map((job, i) => i === 18
      ? { ...job, status: "running" as const, progress: 0.4 }
      : job);
    const production = buildQueuedChapter(storyboards, jobs);
    expect(production?.remotionSummary).toMatchObject({ total: 19, running: 1, failed: 0, blocked: 18 });
    expect(production?.status).toBe("pending");
    expect(production?.statusText).toBeUndefined();
    expect(production?.metrics).toEqual(["19/19 个分镜视频", "渲染中 1"]);
  });

  it("1230:在役出齐但重出草稿有失败时,保留「已完成」并加一颗草稿失败芯片(状态行不动)", () => {
    const { storyboards, remotionQueueJobs } = queueChapter(19, 19);
    const production = buildQueuedChapter(storyboards, failJobs(remotionQueueJobs, ["shot-002"]));
    // 前提:在役 19/19 出齐;队列 1 镜失败、18 镜阻塞(取证里失败的是 S02)
    expect(production?.remotionSummary).toMatchObject({ total: 19, failed: 1, blocked: 18 });
    // 1214 口径不回退:状态仍是已完成,状态行不挂警示文字
    expect(production?.status).toBe("ready");
    expect(production?.statusText).toBeUndefined();
    // 新芯片只报失败镜数;旧「失败 N」「阻塞 N」在出齐时照旧不出现
    expect(production?.metrics).toEqual(["19/19 个分镜视频", "草稿渲染失败 1"]);
  });

  it("1230:重试成功后草稿失败芯片消失", () => {
    const { storyboards, remotionQueueJobs } = queueChapter(19, 19);
    const failedJobs = failJobs(remotionQueueJobs, ["shot-002"]);
    // 起点:出齐 + 1 镜失败 → 有芯片
    expect(buildQueuedChapter(storyboards, failedJobs)?.metrics).toEqual(["19/19 个分镜视频", "草稿渲染失败 1"]);
    // 同镜的新 job 排在失败 job 之后、成功且落了相符的 current slot → 失败镜数归零
    const retry = { ...remotionQueueJobs[1], jobId: "shot:job-2:retry", attempt: 2 };
    const retried = buildQueuedChapter(
      storyboards,
      [...failedJobs, retry],
      [{ ...makeCurrentSlot(), target: retry.target, job: retry }],
    );
    expect(retried?.remotionSummary).toMatchObject({ succeeded: 1, blocked: 18, failed: 0 });
    expect(retried?.metrics).toEqual(["19/19 个分镜视频"]);
  });

  it("1230:清掉队列里的失败任务后草稿失败芯片消失", () => {
    const { storyboards, remotionQueueJobs } = queueChapter(19, 19);
    const failedJobs = failJobs(remotionQueueJobs, ["shot-002"]);
    // 起点:出齐 + 1 镜失败 → 有芯片
    expect(buildQueuedChapter(storyboards, failedJobs)?.metrics).toEqual(["19/19 个分镜视频", "草稿渲染失败 1"]);
    const cleared = buildQueuedChapter(storyboards, failedJobs.filter((job) => job.target.shotId !== "shot-002"));
    expect(cleared?.remotionSummary).toMatchObject({ failed: 0 });
    expect(cleared?.metrics).toEqual(["19/19 个分镜视频"]);
  });

  it("1214:有成片登记行时后期制作的成片芯片与状态一致;渲染证据不再单独冒充成片", () => {
    const base = {
      episodeId: "chapter-001",
      entityExtractions: [],
      scriptPlans: [],
      // 一镜图稿(无在役视频)、队列空:节点就绪与否只可能来自成片登记行
      storyboards: queueChapter(1, 0).storyboards,
      productionTracks: [],
      videoCandidates: [],
    };
    const registered = buildProductionFlowModel({
      ...base,
      agentWorkData: [{
        // 1215(乙-1 F2):成片登记行与本章同归属——真库里 productionPlan 条目都带 episodeId
        id: "work-export",
        key: "productionPlan",
        episodeId: "chapter-001",
        data: "本地成片输出: /tmp/1214-final.mp4",
        createdAt: 1,
        updatedAt: 1,
      }],
    });
    const registeredWorkbench = registered.nodes.find((node) => node.id === "workbench");
    expect(registeredWorkbench?.finalExportPath).toBe("/tmp/1214-final.mp4");
    expect(registeredWorkbench?.metrics).toEqual(["0/1 个分镜已就绪", "已导出章节成片"]);
    expect(registeredWorkbench?.status).toBe("ready");

    // 反向:只有原生 Remotion 的渲染证据、没有登记行 → 不说已导出(与载荷 finalExport 同向)
    const renderOnly = buildProductionFlowModel({
      ...base,
      agentWorkData: [],
      rendererSummary: { requested: "remotion", actual: "remotion", outputPath: "/tmp/1214-render.mp4" },
    });
    const renderOnlyWorkbench = renderOnly.nodes.find((node) => node.id === "workbench");
    expect(renderOnlyWorkbench?.rendererSummary?.outputPath).toBe("/tmp/1214-render.mp4");
    expect(renderOnlyWorkbench?.finalExportPath).toBeUndefined();
    expect(renderOnlyWorkbench?.metrics).toEqual(["0/1 个分镜已就绪", "章节成片还没出"]);
    expect(renderOnlyWorkbench?.status).toBe("empty");
  });

  it("projects requested renderer and current render evidence into the workbench node", () => {
    const withoutEvidence = buildProductionFlowModel({
      agentWorkData: [],
      entityExtractions: [],
      scriptPlans: [],
      storyboards: [],
      productionTracks: [],
      videoCandidates: [],
      rendererSummary: { requested: "remotion" },
    });
    const emptyWorkbench = withoutEvidence.nodes.find((node) => node.id === "workbench");
    expect(emptyWorkbench?.rendererSummary).toEqual({ requested: "remotion" });
    expect(emptyWorkbench?.metrics).toEqual(["0/0 个分镜已就绪", "章节成片还没出"]);
    expect(emptyWorkbench?.metrics).not.toContain("原生 Remotion Studio");

    const withFallback = buildProductionFlowModel({
      agentWorkData: [],
      entityExtractions: [],
      scriptPlans: [],
      storyboards: [],
      productionTracks: [],
      videoCandidates: [],
      rendererSummary: {
        requested: "remotion",
        actual: "ffmpeg",
        fallbackEffectIds: ["glitch", "grain"],
        lastJobId: "job-1",
        outputPath: "/tmp/final.mp4",
      },
    });
    const fallbackWorkbench = withFallback.nodes.find((node) => node.id === "workbench");
    expect(fallbackWorkbench?.rendererSummary).toEqual({ requested: "remotion" });
    expect(fallbackWorkbench?.metrics).not.toContain("渲染回退到 FFmpeg");
    expect(fallbackWorkbench?.metrics).toContain("章节成片还没出");
    expect(fallbackWorkbench?.previewLines).not.toContain(
      "成片文件 · /tmp/final.mp4",
    );
  });

  it("defines the Toonflow production nodes and fixed edges", () => {
    expect(PRODUCTION_FLOW_NODE_IDS).toEqual([
      "script",
      "scriptPlan",
      "assets",
      "storyboardTable",
      "storyboard",
      "remotionProduction",
      "workbench",
    ]);

    expect(PRODUCTION_FLOW_EDGES).toEqual([
      ["script", "scriptPlan"],
      ["script", "assets"],
      ["scriptPlan", "storyboardTable"],
      ["storyboardTable", "storyboard"],
      ["storyboard", "remotionProduction"],
      ["remotionProduction", "workbench"],
    ]);
  });

  it("maps MYStudio production data to node status, metrics, and stage targets", () => {
    const model = buildProductionFlowModel({
      agentWorkData: [
        {
          id: "work-script",
          key: "scriptDraft",
          data: "SMOKE_SCRIPT_LINE\n第一章剧本正文".repeat(12),
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "work-table",
          key: "storyboardTable",
          data: "SMOKE_SHOT_TABLE_ROW\n镜头 2",
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "work-export",
          key: "productionPlan",
          data: "本地成片输出: /tmp/SMOKE_FINAL_EXPORT.mp4",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            { characterId: "char-1", name: "Smoke角色", aliases: [] },
          ],
          scenes: [{ sceneId: "scene-1", name: "Smoke场景" }],
          props: [{ assetId: "prop-1", name: "Smoke道具" }],
        },
      ],
      scriptPlans: [
        {
          id: "plan-1",
          episodeId: "chapter-001",
          theme: "断剑夜访道口镇",
          visualStyle: "雨夜古镇",
          narrativeRhythm: "压迫推进",
          sceneIntents: [],
          soundDirection: "低沉悬疑",
          transitions: "雨声转场",
          derivedAssetPlan: [
            {
              parentAssetId: "char-1",
              state: "雨夜破衣",
              reason: "第一场受伤状态",
            },
            {
              parentAssetId: "scene-1",
              state: "雪夜视角",
              reason: "第二场转入雪夜远景",
            },
            {
              parentAssetId: "missing-parent",
              state: "缺父资产状态",
              reason: "应标记缺父资产",
            },
          ],
        },
      ],
      storyboards: [
        {
          id: "shot-1",
          episodeId: "chapter-001",
          index: 1,
          trackKey: "track-1",
          trackId: "track-1",
          duration: 5,
          prompt: "SMOKE_STORYBOARD_PROMPT",
          videoDesc: "镜头推进",
          assetIds: ["asset-1"],
          state: "ready",
          mediaRef: { kind: "image", path: "/tmp/shot.png" },
        },
      ],
      productionTracks: [
        {
          id: "track-1",
          episodeId: "chapter-001",
          trackKey: "track-1",
          storyboardIds: ["shot-1"],
          prompt: "track",
          duration: 5,
          candidateVideoIds: ["candidate-1"],
          selectedVideoId: "candidate-1",
          state: "ready",
        },
      ],
      videoCandidates: [
        {
          id: "candidate-1",
          trackId: "track-1",
          provider: "ffmpeg-local",
          filePath: "/tmp/final.mp4",
          state: "ready",
          createdAt: 1,
        },
      ],
      workflowConfig: {
        visualManualId: "visual-rain-ink",
        directorManualId: "director-xianxia",
      },
      manualCatalog,
      assetMediaById: {
        "char-1": {
          id: "char-1",
          name: "Smoke角色",
          path: "/tmp/char.png",
        },
        "var-1": {
          id: "var-1",
          name: "雨夜破衣",
          path: "/tmp/char-rain.png",
        },
      },
    });

    expect(model.nodes.map((node) => node.id)).toEqual(PRODUCTION_FLOW_NODE_IDS);
    expect(model.edges).toEqual(PRODUCTION_FLOW_EDGES);
    expect(model.nodes.map((node) => node.targetStage)).toEqual([
      "script",
      "storyboard",
      "assets",
      "storyboard",
      // 1120 面板退役:storyboard 节点「进入」归一落分镜画布
      "storyboard",
      "workbench",
      "workbench",
    ]);
    expect(model.nodes
      .filter((node) => node.id !== "remotionProduction" && node.id !== "workbench")
      .every((node) => node.status === "ready"))
      .toBe(true);
    expect(model.nodes.find((node) => node.id === "remotionProduction")?.status).toBe("empty");
    // 1214:本例 agentWorkData 带成片登记行(本地成片输出:…SMOKE_FINAL_EXPORT.mp4)→
    // 后期制作为已完成;此前读渲染证据,登记了成片也算未开始
    expect(model.nodes.find((node) => node.id === "workbench")?.status).toBe("ready");
    expect(model.nodes.map((node) => node.id)).toContain("assets");
    expect(model.nodes.find((node) => node.id === "assets")?.label).toBe(
      "衍生资产",
    );
    expect(model.nodes.find((node) => node.id === "assets")?.metrics).toEqual([
      "3 个资产",
      "1 角色",
      "1 场景",
      "1 道具",
      "衍生图 1/2 已完成",
      "缺父资产 1",
    ]);
    expect(
      model.nodes.find((node) => node.id === "assets")?.previewLines.join("\n"),
    ).toContain("角色 · Smoke角色");
    const assetNode = model.nodes.find((node) => node.id === "assets");
    expect(assetNode?.previewKind).toBe("asset-derivation");
    expect(assetNode?.actions).toBeUndefined();
    expect(assetNode?.assetGroups?.[0]?.source.mediaPath).toBe("/tmp/char.png");
    expect(assetNode?.assetGroups?.[0]?.derived[0]).toMatchObject({
      name: "雨夜破衣",
      mediaPath: "/tmp/char-rain.png",
      reason: "第一场受伤状态",
      isDerived: true,
      parentAssetId: "char-1",
      runtimeType: "role",
      generationState: "已完成",
    });
    expect(assetNode?.assetGroups?.[1]?.derived[0]).toMatchObject({
      name: "雪夜视角",
      parentAssetId: "scene-1",
      runtimeType: "scene",
      generationState: "未生成",
    });
    expect(assetNode?.assetSummary).toMatchObject({
      planned: 3,
      existing: 1,
      linked: 2,
      completed: 1,
      missingParent: 1,
    });
    expect(
      model.nodes
        .find((node) => node.id === "storyboard")
        ?.metrics.join("\n"),
    ).not.toContain("资产");
    expect(model.nodes.find((node) => node.id === "remotionProduction")?.metrics).toContain("0/1 个分镜视频");
    expect(model.nodes.find((node) => node.id === "remotionProduction")?.metrics).not.toContain("Remotion renderer");
    // 1214:成片芯片读登记行(本例带成片登记行),条数不变;此前与载荷 finalExport 打架
    expect(model.nodes.find((node) => node.id === "workbench")?.metrics).toEqual(["0/1 个分镜已就绪", "已导出章节成片"]);
    expect(model.nodes.find((node) => node.id === "workbench")?.metrics).not.toContain("原生 Remotion Studio");
    expect(model.nodes.find((node) => node.id === "script")?.metrics).toEqual([
      expect.stringMatching(/^\d+ 字$/),
    ]);
    expect(
      model.nodes.find((node) => node.id === "script")?.metrics.join("\n"),
    ).not.toContain("份剧本");
    expect(
      model.nodes.find((node) => node.id === "script")?.previewLines.join("\n"),
    ).toContain("SMOKE_SCRIPT_LINE");
    expect(
      model.nodes
        .find((node) => node.id === "scriptPlan")
        ?.previewLines.join("\n"),
    ).toContain("### ① 主题立意\n断剑夜访道口镇");
    expect(
      model.nodes
        .find((node) => node.id === "scriptPlan")
        ?.previewLines.join("\n"),
    ).toContain("雨夜破衣");
    expect(model.nodes.find((node) => node.id === "scriptPlan")?.actions).toEqual([
      expect.objectContaining({
        id: "generate-director-plan",
        label: "重新生成导演规划",
        disabled: false,
      }),
    ]);
    expect(model.nodes.find((node) => node.id === "scriptPlan")?.skill).toMatchObject({
      id: "production_execution_director_plan",
      source: "toonflow-runtime",
    });
    expect(model.nodes.find((node) => node.id === "scriptPlan")?.skills).toEqual([
      expect.objectContaining({
        id: "production_execution_director_plan",
        role: "base",
      }),
      expect.objectContaining({
        id: "visual-rain-ink/director_planning_style",
        role: "visual-style",
      }),
      expect.objectContaining({
        id: "visual-rain-ink/director_storyboard",
        role: "visual-storyboard",
      }),
      expect.objectContaining({
        id: "visual-rain-ink/director_storyboard_table_style",
        role: "visual-storyboard-table",
      }),
      expect.objectContaining({
        id: "director-xianxia/director_planning_narrative",
        role: "director-narrative",
      }),
      expect.objectContaining({
        id: "director-xianxia/director_storyboard_table_narrative",
        role: "director-storyboard-table",
      }),
    ]);
    expect(
      model.nodes
        .find((node) => node.id === "scriptPlan")
        ?.skills?.map((skill) => skill.summaryLines.join("\n"))
        .join("\n"),
    ).toContain("视觉风格导演规划规则");
    expect(
      model.nodes
        .find((node) => node.id === "scriptPlan")
        ?.skills?.map((skill) => skill.summaryLines.join("\n"))
        .join("\n"),
    ).toContain("题材导演规划规则");
    expect(
      model.nodes
        .find((node) => node.id === "storyboardTable")
        ?.skills?.map((skill) => skill.id),
    ).toEqual(
      expect.arrayContaining([
        "production_execution_storyboard_table",
        "visual-rain-ink/director_storyboard_table_style",
        "director-xianxia/director_storyboard_table_narrative",
        "toonflow-production/storyboard_table_techniques",
      ]),
    );
    expect(
      model.nodes
        .find((node) => node.id === "storyboard")
        ?.skills?.map((skill) => skill.id),
    ).toEqual(
      expect.arrayContaining([
        "production_execution_storyboard_panel",
        "production_execution_storyboard_gen",
        "visual-rain-ink/director_storyboard",
        "visual-rain-ink/art_storyboard_video",
        "toonflow-production/storyboard_prompt_techniques",
      ]),
    );
    expect(
      model.nodes
        .find((node) => node.id === "storyboardTable")
        ?.previewLines.join("\n"),
    ).toContain("SMOKE_SHOT_TABLE_ROW");
    expect(
      model.nodes.find((node) => node.id === "storyboardTable")?.actions,
    ).toEqual([
      expect.objectContaining({
        id: "generate-storyboard-table",
        label: "重新生成分镜表",
        disabled: false,
      }),
    ]);
    expect(
      model.nodes
        .find((node) => node.id === "storyboard")
        ?.previewLines.join("\n"),
    ).toContain("镜头推进");
    expect(model.nodes.find((node) => node.id === "storyboard")?.actions).toEqual([]);
    expect(model.nodes.find((node) => node.id === "remotionProduction")?.actions).toEqual([
      expect.objectContaining({
        id: "enqueue-remotion-shots",
        label: "一键生成所有视频",
        targetStage: "workbench",
        disabled: false,
      }),
    ]);
    expect(
      model.nodes.find((node) => node.id === "storyboard")?.actions?.map((action) => action.id),
    ).not.toContain("generate-storyboard-images");
    expect(model.nodes.find((node) => node.id === "workbench")?.previewLines).toContain("0/1 个分镜视频已就绪");
    expect(model.nodes.find((node) => node.id === "workbench")?.previewLines).not.toContain(
      "Studio Timeline / Preview / Inspector / Render",
    );
    const workbench = model.nodes.find((node) => node.id === "workbench") as
      | (NonNullable<(typeof model.nodes)[number]> & {
          workbenchTracks?: Array<{
            id: string;
            duration: number;
            storyboardCount: number;
            mediaCount: number;
            videoCount: number;
            selectedVideoPath?: string;
          }>;
          finalExportPath?: string;
        })
      | undefined;
    expect(workbench?.previewKind).toBe("workbench-lanes");
    expect(workbench?.workbenchTracks?.[0]).toMatchObject({
      id: "track-1",
      duration: 5,
      storyboardCount: 1,
      mediaCount: 1,
      videoCount: 1,
      selectedVideoPath: "/tmp/final.mp4",
    });
    expect(workbench?.finalExportPath).toContain("SMOKE_FINAL_EXPORT.mp4");
  });

  // 1126 节点验收化:章验收卡计数经 input.acceptance 上节点——
  // 资产/衍生任务失败 → 衍生资产节点 ready 转 warning(失败入口沿用节点
  // 自带 targetStage=assets 的「进入」);分镜视频未全就绪 → 分镜面板节点
  // warning;分镜画面芯片与原「N 个画面」合并,不堆同义芯片。
  it("maps chapter acceptance counts onto node metrics and warning status", () => {
    const baseInput = {
      agentWorkData: [],
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            { characterId: "char-1", name: "Smoke角色", aliases: [] },
          ],
          scenes: [],
          props: [],
        },
      ],
      scriptPlans: [],
      storyboards: [
        {
          id: "shot-1",
          episodeId: "chapter-001",
          index: 1,
          trackKey: "track-1",
          trackId: "track-1",
          duration: 5,
          prompt: "SMOKE_SHOT_1",
          videoDesc: "镜头一",
          assetIds: [],
          state: "ready" as const,
          mediaRef: { kind: "video" as const, path: "/tmp/shot-1.mp4" },
        },
        {
          id: "shot-2",
          episodeId: "chapter-001",
          index: 2,
          trackKey: "track-2",
          trackId: "track-2",
          duration: 5,
          prompt: "SMOKE_SHOT_2",
          videoDesc: "镜头二",
          assetIds: [],
          state: "ready" as const,
          mediaRef: { kind: "image" as const, path: "/tmp/shot-2.png" },
        },
      ],
      productionTracks: [],
      videoCandidates: [],
    };

    const failing = buildProductionFlowModel({
      ...baseInput,
      acceptance: {
        assets: { total: 2, success: 1, failed: 1 },
        derived: { total: 3, success: 2, failed: 1 },
        storyboard: { totalShots: 2, videoReady: 1, ready: 2 },
      },
    });
    const assetsNode = failing.nodes.find((node) => node.id === "assets");
    expect(assetsNode?.status).toBe("warning");
    expect(assetsNode?.metrics).toContain("资产 1/2");
    expect(assetsNode?.metrics).toContain("衍生 2/3");
    const storyboardNode = failing.nodes.find((node) => node.id === "storyboard");
    expect(storyboardNode?.status).toBe("warning");
    // 1126 节点状态文字:警示态给具体口径(失败项=资产+衍生之和;缺视频镜数)
    expect(assetsNode?.statusText).toBe("失败 2 项");
    expect(storyboardNode?.statusText).toBe("缺视频 1 镜");
    // 「N 个画面」已被「分镜画面 就绪/总数」合并替代,不并列出现
    expect(storyboardNode?.metrics).toEqual([
      "2 个分镜",
      "分镜视频 1/2",
      "分镜画面 2/2",
    ]);
    // 失败处理不新增按钮:assets 节点动作面保持为空,「进入」落 targetStage
    expect(assetsNode?.actions).toBeUndefined();
    expect(assetsNode?.targetStage).toBe("assets");

    const green = buildProductionFlowModel({
      ...baseInput,
      acceptance: {
        assets: { total: 2, success: 2, failed: 0 },
        derived: { total: 3, success: 3, failed: 0 },
        storyboard: { totalShots: 2, videoReady: 2, ready: 2 },
      },
    });
    expect(green.nodes.find((node) => node.id === "assets")?.status).toBe("ready");
    expect(green.nodes.find((node) => node.id === "storyboard")?.status).toBe("ready");
    // 1126 节点状态文字:非警示态不设 statusText,载荷映射回落默认「已完成」
    expect(green.nodes.find((node) => node.id === "assets")?.statusText).toBeUndefined();
    expect(green.nodes.find((node) => node.id === "storyboard")?.statusText).toBeUndefined();

    // 1126 独立复核:资产清单已空(assetCounts.total=0)→ 节点 empty,台账
    // 遗留失败不挂警示文字(不出现「未开始+失败 N 项」自相矛盾组合)
    const emptied = buildProductionFlowModel({
      ...baseInput,
      entityExtractions: [],
      acceptance: {
        assets: { total: 0, success: 0, failed: 0 },
        derived: { total: 3, success: 1, failed: 2 },
        storyboard: { totalShots: 2, videoReady: 2, ready: 2 },
      },
    });
    const emptiedAssets = emptied.nodes.find((node) => node.id === "assets");
    expect(emptiedAssets?.status).toBe("empty");
    expect(emptiedAssets?.statusText).toBeUndefined();
  });

  it("does not mark the workbench ready before final export exists", () => {
    const model = buildProductionFlowModel({
      agentWorkData: [],
      entityExtractions: [],
      scriptPlans: [],
      storyboards: [],
      productionTracks: [
        {
          id: "track-1",
          episodeId: "chapter-001",
          trackKey: "track-1",
          storyboardIds: [],
          prompt: "track",
          duration: 5,
          candidateVideoIds: ["candidate-1"],
          selectedVideoId: "candidate-1",
          state: "ready",
        },
      ],
      videoCandidates: [
        {
          id: "candidate-1",
          trackId: "track-1",
          provider: "ffmpeg-local",
          filePath: "/tmp/track.mp4",
          state: "ready",
          createdAt: 1,
        },
      ],
    });

    const workbench = model.nodes.find((node) => node.id === "workbench");
    expect(workbench?.status).toBe("empty");
    expect(workbench?.metrics).toContain("章节成片还没出");
    expect(workbench?.metrics).not.toContain("等待 ChapterVideo");
  });

  it("exposes node-local generate actions and AI prompt inputs for incomplete workflow nodes", () => {
    const model = buildProductionFlowModel({
      agentWorkData: [
        {
          id: "work-script",
          key: "scriptDraft",
          data: "第一章剧本正文",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      entityExtractions: [],
      scriptPlans: [
        {
          id: "plan-1",
          episodeId: "chapter-001",
          theme: "断剑夜访道口镇",
          visualStyle: "雨夜古镇",
          narrativeRhythm: "压迫推进",
          sceneIntents: [],
          soundDirection: "低沉悬疑",
          transitions: "雨声转场",
          derivedAssetPlan: [],
        },
      ],
      storyboards: [],
      productionTracks: [],
      videoCandidates: [],
    });

    expect(model.nodes).toHaveLength(7);
    expect(model.nodes.find((node) => node.id === "scriptPlan")?.actions).toEqual([
      expect.objectContaining({
        id: "generate-director-plan",
        label: "重新生成导演规划",
        disabled: false,
        promptPlaceholder: expect.stringContaining("给导演规划补充要求"),
      }),
    ]);
    expect(model.nodes.find((node) => node.id === "storyboardTable")?.actions).toEqual([
      expect.objectContaining({
        id: "generate-storyboard-table",
        label: "生成分镜表",
        disabled: false,
        promptPlaceholder: expect.stringContaining("给分镜表补充要求"),
      }),
    ]);
    expect(model.nodes.find((node) => node.id === "storyboard")?.actions).toEqual([]);
    expect(model.nodes.find((node) => node.id === "remotionProduction")?.actions).toEqual([
      expect.objectContaining({
        id: "enqueue-remotion-shots",
        label: "一键生成所有视频",
        targetStage: "workbench",
        disabled: true,
      }),
    ]);
    expect(
      model.nodes.find((node) => node.id === "storyboard")?.actions?.map((action) => action.id),
    ).not.toContain("generate-storyboard-images");
    expect(model.nodes.find((node) => node.id === "assets")?.actions).toBeUndefined();
  });

  it("does not truncate Toonflow-length storyboard table rows or storyboard tiles", () => {
    const storyboardTable = [
      "<storyboardTable>",
      "| 序号 | 画面描述 | 场景 | 关联资产名称 | 时长 | 景别 | 运镜 | 角色动作 | 朝向 | 空间关系 | 情绪 | 台词 | 音效 | 关联资产ID |",
      "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
      ...Array.from({ length: 43 }, (_, index) => {
        const shot = index + 1;
        return `| ${shot} | 第${shot}镜画面 | 道口镇 | [独孤剑尘, 道口镇] | 4 | 中景 | 缓推 | 第${shot}镜动作 | 面朝右 | 独孤在前 | 压迫 | 旁白：第${shot}镜 | 风声 | [char-dugu, scene-town] |`;
      }),
      "</storyboardTable>",
    ].join("\n");
    const storyboards = Array.from({ length: 43 }, (_, index) => {
      const shot = index + 1;
      return {
        id: `sb-chapter-001-${String(shot).padStart(3, "0")}`,
        episodeId: "chapter-001",
        index: shot,
        trackKey: `shot-${String(shot).padStart(3, "0")}`,
        trackId: "track-1",
        duration: 4,
        prompt: `第${shot}镜提示词`,
        videoDesc: `第${shot}镜画面`,
        assetIds: ["char-dugu", "scene-town"],
        mediaRef: {
          kind: "image",
          path: `project-file://daojie/storyboards/shot-${String(shot).padStart(3, "0")}.png`,
          imageWorkflowId: `storyboard-flow-chapter-001-${String(shot).padStart(3, "0")}`,
        },
        imageWorkflowId: `storyboard-flow-chapter-001-${String(shot).padStart(3, "0")}`,
        shouldGenerateImage: true,
        state: "ready",
        lines: `旁白：第${shot}镜`,
      } satisfies StoryboardItem;
    });

    const model = buildProductionFlowModel({
      agentWorkData: [
        {
          id: "work-table",
          key: "storyboardTable",
          data: storyboardTable,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      entityExtractions: [],
      scriptPlans: [],
      storyboards,
      productionTracks: [],
      videoCandidates: [],
    });

    const tableNode = model.nodes.find((node) => node.id === "storyboardTable");
    const storyboardNode = model.nodes.find((node) => node.id === "storyboard");
    expect(tableNode?.tableRows).toHaveLength(43);
    expect(tableNode?.tableRows?.[42]).toMatchObject({
      index: 43,
      description: "第43镜画面",
      scene: "道口镇",
      associateAssetsIds: ["char-dugu", "scene-town"],
    });
    expect(storyboardNode?.storyboardTiles).toHaveLength(43);
    expect(storyboardNode?.storyboardTiles?.[42]).toMatchObject({
      id: "sb-chapter-001-043",
      index: 43,
      imageWorkflowId: "storyboard-flow-chapter-001-043",
      shouldGenerateImage: true,
    });
  });

  it("keeps Toonflow-style existing derivative links from the asset library", () => {
    const assetMediaById = buildWorkbenchAssetMediaMap(
      [
        {
          id: "char-1",
          name: "独孤剑尘",
          description: "白衣剑修",
          visualTraits: "white robe swordsman",
          views: [],
          variations: [
            {
              id: "var-1",
              name: "落魄江湖客",
              visualPrompt: "damaged robe",
              referenceImage: "project-file://daojie/assets/char-1-var-1.png",
              imageWorkflowId: "asset-flow-char-1-var-1",
            },
          ],
          thumbnailUrl: "project-file://daojie/assets/char-1.png",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      [
        {
          id: "scene-1",
          name: "道口镇",
          location: "山道小镇",
          time: "夜",
          atmosphere: "冷雨",
          referenceImage: "project-file://daojie/assets/scene-1.png",
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "scene-1-night",
          name: "道口镇夜雨视角",
          location: "山道小镇",
          time: "夜",
          atmosphere: "雨雾",
          parentSceneId: "scene-1",
          viewpointName: "夜雨视角",
          referenceImage: "project-file://daojie/assets/scene-1-night.png",
          imageWorkflowId: "asset-flow-scene-1-night",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      [
        {
          id: "prop-1",
          name: "断剑",
          description: "旧剑",
          imageUrl: "project-file://daojie/assets/prop-1.png",
          folderId: null,
          createdAt: 1,
        },
        {
          id: "prop-1-broken",
          name: "断剑·裂纹版",
          description: "裂纹更明显",
          imageUrl: "project-file://daojie/assets/prop-1-broken.png",
          parentId: "prop-1",
          category: "裂纹版",
          imageWorkflowId: "asset-flow-prop-1-broken",
          folderId: null,
          createdAt: 1,
        },
      ],
    );
    const model = buildProductionFlowModel({
      agentWorkData: [],
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            { characterId: "char-1", name: "独孤剑尘", aliases: [] },
          ],
          scenes: [{ sceneId: "scene-1", name: "道口镇" }],
          props: [{ assetId: "prop-1", name: "断剑" }],
        },
      ],
      scriptPlans: [],
      storyboards: [],
      productionTracks: [],
      videoCandidates: [],
      assetMediaById,
    });

    const assetNode = model.nodes.find((node) => node.id === "assets");
    const groups = assetNode?.assetGroups ?? [];
    expect(groups.find((group) => group.source.id === "char-1")?.source.mediaPath).toBe(
      "project-file://daojie/assets/char-1.png",
    );
    expect(groups.find((group) => group.source.id === "char-1")?.derived[0]).toMatchObject({
      id: "var-1",
      name: "落魄江湖客",
      parentAssetId: "char-1",
      mediaPath: "project-file://daojie/assets/char-1-var-1.png",
      generationState: "已完成",
      imageWorkflowId: "asset-flow-char-1-var-1",
    });
    expect(groups.find((group) => group.source.id === "scene-1")?.derived[0]).toMatchObject({
      id: "scene-1-night",
      name: "夜雨视角",
      parentAssetId: "scene-1",
      mediaPath: "project-file://daojie/assets/scene-1-night.png",
      imageWorkflowId: "asset-flow-scene-1-night",
    });
    expect(groups.find((group) => group.source.id === "prop-1")?.derived[0]).toMatchObject({
      id: "prop-1-broken",
      name: "裂纹版",
      parentAssetId: "prop-1",
      mediaPath: "project-file://daojie/assets/prop-1-broken.png",
      imageWorkflowId: "asset-flow-prop-1-broken",
    });
    expect(assetNode?.assetSummary).toMatchObject({
      planned: 0,
      existing: 3,
      linked: 3,
      completed: 3,
      missingParent: 0,
    });
  });

  it("keeps scene and prop asset groups visible when the first twelve assets are characters", () => {
    const model = buildProductionFlowModel({
      agentWorkData: [],
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: Array.from({ length: 12 }, (_, index) => ({
            characterId: `char-${index + 1}`,
            name: `角色${index + 1}`,
            aliases: [],
          })),
          scenes: [{ sceneId: "scene-1", name: "悦来客栈" }],
          props: [{ assetId: "prop-1", name: "归元断剑" }],
        },
      ],
      scriptPlans: [],
      storyboards: [],
      productionTracks: [],
      videoCandidates: [],
    });

    const groups = model.nodes.find((node) => node.id === "assets")?.assetGroups ?? [];
    expect(groups).toHaveLength(14);
    expect(groups.find((group) => group.source.id === "scene-1")?.source.runtimeType).toBe("scene");
    expect(groups.find((group) => group.source.id === "prop-1")?.source.runtimeType).toBe("tool");
  });

  it("syncs script asset management library matches into the derived asset node", () => {
    const entityExtractions = [
      {
        id: "extract-1",
        episodeId: "chapter-001",
        characters: [
          { characterId: "char-1", name: "独孤剑尘", aliases: [] },
        ],
        scenes: [{ sceneId: "scene-1", name: "矿场" }],
        props: [{ assetId: "prop-1", name: "断剑" }],
      },
    ];
    const scriptPlans = [
      {
        id: "plan-1",
        episodeId: "chapter-001",
        theme: "",
        visualStyle: "",
        narrativeRhythm: "",
        sceneIntents: [],
        soundDirection: "",
        transitions: "",
        derivedAssetPlan: [
          {
            parentAssetId: "char-1",
            state: "雨夜破衣",
            reason: "剧本资产管理中已有衍生图",
          },
          {
            parentAssetId: "scene-1",
            state: "低机位推进",
            reason: "剧本资产管理中已有场景衍生图",
          },
          {
            parentAssetId: "prop-1",
            state: "断剑破损版",
            reason: "剧本资产管理中已有道具衍生图",
          },
        ],
      },
    ];
    const assetMediaById = buildAssetLibraryMediaMapForProductionFlow({
      entityExtractions,
      scriptPlans,
      matchesByType: {
        role: {
          "独孤剑尘": {
            id: "asset-role-1",
            source: "manying-local",
            type: "role",
            name: "独孤剑尘",
            thumbnailUrl: "project-file://daojie/assets/dugu.png",
            prompt: "白衣剑修基础形象",
          },
          "雨夜破衣": {
            id: "asset-role-1-rain",
            source: "manying-local",
            type: "role",
            name: "雨夜破衣",
            previewUrl: "project-file://daojie/assets/dugu-rain.png",
            prompt: "雨夜破衣状态",
            imageWorkflowId: "asset-flow-dugu-rain",
          },
        },
        scene: {
          "矿场": {
            id: "asset-scene-1",
            source: "manying-local",
            type: "scene",
            name: "矿场",
            thumbnailUrl: "project-file://daojie/assets/mine.png",
          },
          "低机位推进": {
            id: "asset-scene-1-low",
            source: "manying-local",
            type: "scene",
            name: "低机位推进",
            previewUrl: "project-file://daojie/assets/mine-low.png",
            imageWorkflowId: "asset-flow-mine-low",
          },
        },
        tool: {
          "断剑": {
            id: "asset-prop-1",
            source: "manying-local",
            type: "tool",
            name: "断剑",
            thumbnailUrl: "project-file://daojie/assets/sword.png",
          },
          "断剑破损版": {
            id: "asset-prop-1-broken",
            source: "manying-local",
            type: "tool",
            name: "断剑破损版",
            previewUrl: "project-file://daojie/assets/sword-broken.png",
            imageWorkflowId: "asset-flow-sword-broken",
          },
        },
      },
    });

    const model = buildProductionFlowModel({
      agentWorkData: [],
      entityExtractions,
      scriptPlans,
      storyboards: [],
      productionTracks: [],
      videoCandidates: [],
      assetMediaById,
    });

    const assetNode = model.nodes.find((node) => node.id === "assets");
    const sourceGroup = assetNode?.assetGroups?.find(
      (group) => group.source.id === "char-1",
    );
    expect(sourceGroup?.source.mediaPath).toBe(
      "project-file://daojie/assets/dugu.png",
    );
    expect(sourceGroup?.source.prompt).toBe("白衣剑修基础形象");
    expect(sourceGroup?.derived[0]).toMatchObject({
      name: "雨夜破衣",
      mediaPath: "project-file://daojie/assets/dugu-rain.png",
      prompt: "雨夜破衣状态",
      parentAssetId: "char-1",
      generationState: "已完成",
      imageWorkflowId: "asset-flow-dugu-rain",
      imageWorkflowTarget: {
        kind: "asset",
        assetType: "character",
        parentId: "char-1",
        id: "asset-role-1-rain",
      },
    });
    expect(assetNode?.assetGroups?.find((group) => group.source.id === "scene-1")?.derived[0]).toMatchObject({
      name: "低机位推进",
      mediaPath: "project-file://daojie/assets/mine-low.png",
      imageWorkflowId: "asset-flow-mine-low",
      imageWorkflowTarget: {
        kind: "asset",
        assetType: "scene",
        parentId: "scene-1",
        id: "asset-scene-1-low",
      },
    });
    expect(assetNode?.assetGroups?.find((group) => group.source.id === "prop-1")?.derived[0]).toMatchObject({
      name: "断剑破损版",
      mediaPath: "project-file://daojie/assets/sword-broken.png",
      imageWorkflowId: "asset-flow-sword-broken",
      imageWorkflowTarget: {
        kind: "asset",
        assetType: "prop",
        parentId: "prop-1",
        id: "asset-prop-1-broken",
      },
    });
    expect(assetNode?.assetSummary).toMatchObject({
      planned: 3,
      existing: 3,
      linked: 3,
      completed: 3,
      missingParent: 0,
    });
  });

  it("adds an image workflow target for direct derived media without one", () => {
    const entityExtractions = [
      {
        id: "extract-1",
        episodeId: "chapter-001",
        characters: [
          { characterId: "char-1", name: "独孤剑尘", aliases: [] },
        ],
        scenes: [],
        props: [],
      },
    ];

    const model = buildProductionFlowModel({
      agentWorkData: [],
      entityExtractions,
      scriptPlans: [],
      storyboards: [],
      productionTracks: [],
      videoCandidates: [],
      assetMediaById: {
        "char-1": {
          id: "char-1",
          name: "独孤剑尘",
          path: "project-file://daojie/assets/dugu.png",
        },
        "char-1-grey": {
          id: "char-1-grey",
          name: "灰衫入镇态",
          path: "project-file://daojie/assets/dugu-grey.png",
          parentAssetId: "char-1",
          state: "灰衫入镇态",
          imageWorkflowId: "asset-flow-char-1-grey",
        },
      },
    });

    const assetNode = model.nodes.find((node) => node.id === "assets");
    const derived = assetNode?.assetGroups?.find((group) => group.source.id === "char-1")?.derived[0];
    expect(derived).toMatchObject({
      id: "char-1-grey",
      imageWorkflowId: "asset-flow-char-1-grey",
      sourceImagePath: "project-file://daojie/assets/dugu.png",
      imageWorkflowTarget: {
        kind: "asset",
        assetType: "character",
        parentId: "char-1",
        id: "char-1-grey",
      },
    });
  });

  it("links Toonflow numeric assetsId derivatives back to MYStudio parent assets", () => {
    const entityExtractions = [
      {
        id: "extract-1",
        episodeId: "chapter-001",
        characters: [],
        scenes: [{ sceneId: "scene-1", name: "道口镇街口" }],
        props: [],
      },
    ];
    const scriptPlans = [
      {
        id: "plan-1",
        episodeId: "chapter-001",
        theme: "",
        visualStyle: "",
        narrativeRhythm: "",
        sceneIntents: [],
        soundDirection: "",
        transitions: "",
        derivedAssetPlan: [
          {
            parentAssetId: "2521",
            toonflowAssetsId: 2521,
            state: "晨雾版",
            reason: "Toonflow 衍生资产已有父资产数字 ID",
          },
        ],
      },
    ];

    const model = buildProductionFlowModel({
      agentWorkData: [],
      entityExtractions,
      scriptPlans,
      storyboards: [],
      productionTracks: [],
      videoCandidates: [],
      assetMediaById: {
        "toonflow-db:2521": {
          id: "toonflow-db:2521",
          name: "道口镇街口",
          path: "toonflow-asset://oss/1/assets/scene/base.png",
          toonflowAssetId: 2521,
        },
        "toonflow-db:3230": {
          id: "toonflow-db:3230",
          name: "晨雾版",
          path: "toonflow-asset://oss/1/assets/scene/fog.png",
          state: "晨雾版",
          reason: "已有 Toonflow 子资产",
          parentAssetId: "toonflow-db:2521",
          toonflowAssetId: 3230,
          toonflowParentAssetId: 2521,
          imageWorkflowId: "1",
        },
      },
    });

    const assetNode = model.nodes.find((node) => node.id === "assets");
    const group = assetNode?.assetGroups?.find((item) => item.source.id === "scene-1");
    expect(group?.source.mediaPath).toBe("toonflow-asset://oss/1/assets/scene/base.png");
    expect(group?.derived[0]).toMatchObject({
      id: "scene-1:晨雾版",
      name: "晨雾版",
      parentAssetId: "scene-1",
      mediaPath: "toonflow-asset://oss/1/assets/scene/fog.png",
      imageWorkflowId: "1",
      sourceImagePath: "toonflow-asset://oss/1/assets/scene/base.png",
    });
    expect(assetNode?.assetSummary).toMatchObject({
      planned: 1,
      existing: 1,
      linked: 1,
      completed: 1,
      missingParent: 0,
    });
  });

  it("includes Toonflow numeric derived states in asset library match names", () => {
    const entityExtractions = [
      {
        id: "extract-1",
        episodeId: "chapter-001",
        characters: [],
        scenes: [{ sceneId: "scene-1", name: "道口镇街口" }],
        props: [],
      },
    ];
    const scriptPlans = [
      {
        id: "plan-1",
        episodeId: "chapter-001",
        theme: "",
        visualStyle: "",
        narrativeRhythm: "",
        sceneIntents: [],
        soundDirection: "",
        transitions: "",
        derivedAssetPlan: [
          {
            parentAssetId: "2521",
            toonflowAssetsId: 2521,
            state: "晨雾版",
            reason: "Toonflow 衍生资产已有父资产数字 ID",
          },
        ],
      },
    ];

    const matchNames = buildAssetLibraryMatchNamesForProductionFlow({
      entityExtractions,
      scriptPlans,
    });

    expect(matchNames.scene).toContain("道口镇街口");
    expect(matchNames.scene).toContain("晨雾版");
  });

  it("cross-checks the chapter plan against storyboard usage (R2 未使用 / 分镜用到·未预划)", () => {
    const model = buildProductionFlowModel({
      episodeId: "chapter-001",
      agentWorkData: [],
      entityExtractions: [
        {
          id: "extract-1",
          episodeId: "chapter-001",
          characters: [
            { characterId: "char-1", name: "独孤剑尘", aliases: [] },
          ],
          scenes: [{ sceneId: "scene-1", name: "义庄" }],
          props: [{ assetId: "prop-1", name: "断剑" }],
        },
      ],
      scriptPlans: [
        {
          id: "plan-1",
          episodeId: "chapter-001",
          theme: "",
          visualStyle: "",
          narrativeRhythm: "",
          sceneIntents: [],
          soundDirection: "",
          transitions: "",
          derivedAssetPlan: [
            { parentAssetId: "prop-1", state: "裂纹版", reason: "战斗损坏" },
            { parentAssetId: "prop-1", state: "开封版", reason: "后续开锋" },
            { parentAssetId: "char-1", state: "雨夜破衣", reason: "受伤状态" },
          ],
        },
      ],
      storyboards: [
        {
          id: "shot-1",
          episodeId: "chapter-001",
          index: 1,
          trackKey: "track-1",
          trackId: "track-1",
          duration: 4,
          prompt: "义庄夜雨",
          videoDesc: "义庄夜雨",
          assetIds: ["scene-1-rain"],
          state: "ready",
          shotSemantics: {
            sceneViewpointId: "dock",
            personFree: false,
            visibleCharacters: [],
            visibleProps: [
              { name: "断剑", position: "前景", state: "裂纹版" },
              { name: "断剑", position: "前景", state: "染血版" },
            ],
            actionIn: "",
            actionOut: "",
          },
        } satisfies StoryboardItem,
      ],
      productionTracks: [],
      videoCandidates: [],
      assetMediaById: {
        "scene-1-rain": {
          id: "scene-1-rain",
          name: "夜雨视角",
          path: "/tmp/scene-rain.png",
          parentAssetId: "scene-1",
          state: "夜雨视角",
        },
      },
    });

    const assetNode = model.nodes.find((node) => node.id === "assets");
    const propGroup = assetNode?.assetGroups?.find((group) => group.source.id === "prop-1");
    // 裂纹版:已预划 + 分镜引用 → 不标;开封版:预划零引用(道具证据通道存在)→ 未使用
    expect(propGroup?.derived.find((card) => card.name === "裂纹版")?.unused).toBeUndefined();
    expect(propGroup?.derived.find((card) => card.name === "开封版")?.unused).toBe(true);
    // 染血版:分镜用到·未预划且无变体记录 → 组行聚合提示
    expect(propGroup?.unplanned).toEqual([
      { state: "染血版", evidenceShotIds: ["shot-1"] },
    ]);
    // 场景变体(夜雨视角)被分镜引用、未预划,但项目内已有该变体记录
    // → 属于「清单与库的偏差」,不混入 unplanned(design 裁定不误报)
    const sceneGroup = assetNode?.assetGroups?.find((group) => group.source.id === "scene-1");
    expect(sceneGroup?.unplanned).toBeUndefined();
    expect(sceneGroup?.derived[0]).toMatchObject({ name: "夜雨视角" });
    // 角色:本章分镜无连续性数据(证据通道缺失)→ 不误报未使用
    const charGroup = assetNode?.assetGroups?.find((group) => group.source.id === "char-1");
    expect(charGroup?.derived.find((card) => card.name === "雨夜破衣")?.unused).toBeUndefined();
    expect(assetNode?.assetSummary).toMatchObject({
      planned: 3,
      unused: 1,
      unplanned: 1,
    });
    expect(assetNode?.metrics.join("\n")).toContain("未使用 1");
  });

  // 1128:分镜通用模板的节点 id ↔ 环节 key(storyboard-pipeline-comfy.ts buildStageInjections
  // 同款:主线六环节按 MAINLINE 顺序 1–6,assets 恒为 7)
  const STORYBOARD_TEMPLATE_STAGE_NODE_ID: Record<string, number> = {
    script: 1, scriptPlan: 2, storyboardTable: 3, storyboard: 4, remotionProduction: 5, workbench: 6, assets: 7,
  };

  it("分镜通用模板连线与老画布边表逐条一致(衍生资产是剧本的分支)", () => {
    const templatePath = path.resolve(process.cwd(), "backend/comfyui/workflows/0_分镜/分镜工作流.json");
    const template = JSON.parse(readFileSync(templatePath, "utf8")) as {
      links: Array<[number, number, number, number, number, string]>;
    };
    const fromTemplate = template.links
      .filter((link) => link[5] === "MY_FLOW")
      .map((link) => `${link[1]}>${link[3]}`)
      .sort();
    const fromEdges = PRODUCTION_FLOW_EDGES
      .map(([from, to]) => `${STORYBOARD_TEMPLATE_STAGE_NODE_ID[from]}>${STORYBOARD_TEMPLATE_STAGE_NODE_ID[to]}`)
      .sort();
    expect(fromTemplate).toEqual(fromEdges);
  });
});

