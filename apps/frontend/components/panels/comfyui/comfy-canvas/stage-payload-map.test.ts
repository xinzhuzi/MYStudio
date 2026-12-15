// 1121 修复钉(生产路径载荷):StudioView 两挂载点恒传 productionFlowNodes
// (index.tsx 两处 ComfyCanvasSwap),活路径永远走 mapProductionFlowNodes-
// ToStagePayloads——e74b78a5 迁移的分镜批量动作只写进回落构建器,生产载荷
// storyboard/actions=[](节点模型空)、workbench 无 actions、remotion=老画布
// 派发 kind enqueue-remotion-shots(桥 ALLOWED_KINDS 与宿主 handlers 均无
// 消费方),面板退役后六钮+H3 全家+重建轨道=功能断链;逐镜 shots 丢 id→
// 单镜 H3 直达钮(引擎 shot-production 读 shot.id)恒不渲染。
import { describe, expect, it } from "vitest";
import { shotPreviewName } from "@/lib/comfyui/storyboard/storyboard-overview-comfy";
import { mapProductionFlowNodesToStagePayloads } from "./stage-payload-map";
import type {
  ProductionFlowNodeModel,
  ProductionFlowRemotionShot,
  ProductionFlowStoryboardTile,
} from "../../studio/workflow-node-model-schema";

function node(id: string, extra: Partial<ProductionFlowNodeModel> = {}): ProductionFlowNodeModel {
  return {
    id: id as ProductionFlowNodeModel["id"],
    label: id,
    description: "",
    status: "empty",
    metrics: [],
    previewTitle: "",
    previewLines: [],
    targetStage: "storyboard",
    ...extra,
  };
}

function shot(partial: Partial<ProductionFlowRemotionShot> & { shotId: string; index: number }): ProductionFlowRemotionShot {
  return { title: "", status: "pending", progress: 0, ...partial };
}

/** 照生产节点模型实况(workflow-node-model-node-builders):storyboard
 * actions=[]、remotionProduction=enqueue-remotion-shots、workbench 无 actions。 */
const sevenNodes = (): ProductionFlowNodeModel[] => [
  node("script"),
  node("scriptPlan", {
    actions: [{ id: "generate-director-plan", label: "生成导演规划", targetStage: "storyboard", paid: true }],
  }),
  node("assets"),
  node("storyboardTable", {
    actions: [{ id: "generate-storyboard-table", label: "生成分镜表", targetStage: "storyboard", paid: true }],
  }),
  node("storyboard", {
    storyboardTiles: [{ id: "sb-1", index: 1, title: "S01", state: "ready" }],
    actions: [],
  }),
  node("remotionProduction", {
    remotionShots: [shot({ shotId: "sb-1", index: 1, title: "雨夜石桥" })],
    actions: [{ id: "enqueue-remotion-shots", label: "一键生成所有视频", targetStage: "workbench" }],
  }),
  node("workbench"),
];

describe("mapProductionFlowNodesToStagePayloads(1121 修复:生产路径动作族+逐镜 id)", () => {
  it("三型节点动作族与回落构建器同源:storyboard 六钮/H3 全家/重建轨道不再缺席", () => {
    const byKey = new Map(mapProductionFlowNodesToStagePayloads(sevenNodes()).map((p) => [p.key, p]));
    const storyboard = byKey.get("storyboard")!;
    expect(storyboard.actions!.map((a) => a.kind)).toEqual([
      "generate-images", "generate-images-force", "generate-images-stop",
      "auto-bind-assets", "chapter-pipeline-start", "daoyan-import",
    ]);
    expect(storyboard.actions!.find((a) => a.kind === "generate-images-force")!.paid).toBe(true);
    const remotion = byKey.get("remotionProduction")!;
    expect(remotion.actions!.map((a) => a.kind)).toEqual([
      "generate-videos", "h3-start", "h3-start", "h3-stop",
      "h3-import-orphans", "h3-archive-backfill", "open-final-video",
      "set-h3-audio-ref-drive", "set-h3-prompt-extend",
    ]);
    expect(remotion.actions!.filter((a) => a.kind === "h3-start").map((a) => a.noteKey))
      .toEqual(["480p", "960p"]);
    expect(remotion.actions!.at(-1)).toEqual({
      kind: "set-h3-prompt-extend", label: "出视频前扩写提示词", toggle: "promptExtend", more: true,
      title: expect.any(String),
    });
    expect(remotion.actions!.at(-2)).toEqual({
      kind: "set-h3-audio-ref-drive", label: "出视频时自动带配音", toggle: "audioRefDrive", more: true,
    });
    expect(byKey.get("workbench")!.actions!.map((a) => a.kind)).toEqual(["rebuild-workbench-tracks"]);
  });

  it("bug2:老画布派发 kind enqueue-remotion-shots 不透传,同义钮=桥 kind generate-videos", () => {
    const remotion = mapProductionFlowNodesToStagePayloads(sevenNodes())
      .find((p) => p.key === "remotionProduction")!;
    expect(remotion.actions!.some((a) => a.kind === "enqueue-remotion-shots")).toBe(false);
    expect(remotion.actions![0]).toMatchObject({ kind: "generate-videos", label: "生成视频草稿" });
  });

  it("运行信号只落相关节点,缺省不落键", () => {
    const signals = { imageBatchRunning: true, h3VideoBatchRunning: false, audioRefDrive: true, promptExtend: true };
    const payloads = mapProductionFlowNodesToStagePayloads(sevenNodes(), { liveSignals: signals });
    expect(payloads.find((p) => p.key === "storyboard")).toMatchObject({ imageBatchRunning: true });
    expect(payloads.find((p) => p.key === "remotionProduction")).toMatchObject({
      h3VideoBatchRunning: false, audioRefDrive: true, promptExtend: true,
    });
    for (const payload of mapProductionFlowNodesToStagePayloads(sevenNodes())) {
      for (const key of Object.keys(signals)) expect(key in payload).toBe(false);
    }
    for (const payload of payloads.filter((p) => !["storyboard", "remotionProduction"].includes(p.key))) {
      for (const key of Object.keys(signals)) expect(key in payload).toBe(false);
    }
  });

  it("bug4:逐镜载荷带 id(remotionShots[].shotId → shots[].id),单镜 H3 直达钮可达", () => {
    const remotion = mapProductionFlowNodesToStagePayloads(sevenNodes())
      .find((p) => p.key === "remotionProduction")!;
    expect(remotion.shots![0].id).toBe("sb-1");
  });

  it("bug5:分镜磁贴载荷带 id(storyboardTiles[].id → tiles[].id),磁贴行点击可达", () => {
    const storyboard = mapProductionFlowNodesToStagePayloads(sevenNodes())
      .find((p) => p.key === "storyboard")!;
    expect(storyboard.tiles![0].id).toBe("sb-1");
  });

  it("磁贴预览名与上传名同源(1125:my-shot-,不再有 manying-shot-);1201:有分镜图才有预览名+带版本戳", () => {
    const map = (tiles: ProductionFlowStoryboardTile[]) => mapProductionFlowNodesToStagePayloads([
      node("storyboard", { storyboardTiles: tiles }),
    ]).find((p) => p.key === "storyboard")!.tiles!;
    const final = "project-file://p/workflow-images/chapter-001/S01-final.png";
    // 视频镜:分镜图在 previewSource(=keyframes[0]),与上传侧同源;版本戳随载荷
    const [videoTile] = map([{
      id: "sb-1", index: 1, title: "S01", state: "ready",
      mediaPath: "project-file://v.mp4", previewSource: final, previewVersion: "1a2b3c4d",
    }]);
    expect(videoTile.preview).toBe("my-shot-sb-1.jpg");
    expect(videoTile.previewVersion).toBe("1a2b3c4d");
    expect(videoTile.preview).toBe(shotPreviewName({ id: "sb-1", mediaRef: { kind: "image", path: final } } as never));
    // 无任何分镜图的镜:不再引用预览文件名(旧缺陷:无条件写名→渲染引擎 input 里
    // 上一代图片镜留下的旧文件;上传侧对无图镜返回空名,两端口径不对称)
    const [bareTile] = map([{ id: "sb-2", index: 2, title: "S02", state: "ready" }]);
    expect(bareTile.preview).toBeUndefined();
    expect(bareTile.previewVersion).toBeUndefined();
  });

  it("动作禁用语义随数据:零分镜禁生成类/全就绪禁再生成,停止类常驻", () => {
    const empty = mapProductionFlowNodesToStagePayloads([
      node("storyboard", { storyboardTiles: [] }),
      node("remotionProduction", { remotionShots: [] }),
    ]);
    const storyboard = empty.find((p) => p.key === "storyboard")!.actions!;
    expect(storyboard.find((a) => a.kind === "generate-images")!.disabled).toBe(true);
    expect(storyboard.find((a) => a.kind === "generate-images-force")!.disabled).toBe(true);
    expect(storyboard.find((a) => a.kind === "generate-images-stop")!.disabled).toBeUndefined();
    const remotion = empty.find((p) => p.key === "remotionProduction")!.actions!;
    expect(remotion.filter((a) => a.kind === "h3-start").every((a) => a.disabled === true)).toBe(true);

    const done = mapProductionFlowNodesToStagePayloads([
      node("remotionProduction", {
        remotionShots: [
          shot({ shotId: "sb-1", index: 1, status: "succeeded", outputPath: "/out/1.mp4" }),
          shot({ shotId: "sb-2", index: 2, status: "succeeded", outputPath: "/out/2.mp4" }),
        ],
      }),
    ]).find((p) => p.key === "remotionProduction")!.actions!;
    expect(done[0]).toMatchObject({ kind: "generate-videos", label: "分镜视频已完成", disabled: true });
  });

  it("透传型不回归:scriptPlan/storyboardTable 照节点模型透传,assets=抽取首位+透传合并,script 无动作", () => {
    const byKey = new Map(mapProductionFlowNodesToStagePayloads([
      ...sevenNodes().slice(0, 4),
      node("assets", {
        assetGroups: [],
        actions: [{ id: "generate-director-plan", label: "外挂动作", targetStage: "storyboard" }],
      }),
    ]).map((p) => [p.key, p]));
    expect(byKey.get("scriptPlan")!.actions)
      .toEqual([{ kind: "generate-director-plan", label: "生成导演规划", paid: true }]);
    expect(byKey.get("storyboardTable")!.actions!.map((a) => a.kind)).toEqual(["generate-storyboard-table"]);
    expect(byKey.get("script")!.actions).toBeUndefined();
    const assets = byKey.get("assets")!.actions!;
    expect(assets.map((a) => a.kind)).toEqual(["extract-assets", "generate-director-plan"]);
    expect(assets[0].label).toBe("抽取资产"); // assetGroups 空=首抽文案
  });

  // 1126 节点状态文字:构建器警示态给具体口径(statusText),载荷映射须透传
  // 优先于默认表;节点不带 statusText 时回落 STATUS_TEXT(如 ready=「已完成」)。
  it("节点带 statusText 时优先于默认状态表,缺省回落 STATUS_TEXT", () => {
    const byKey = new Map(mapProductionFlowNodesToStagePayloads([
      node("assets", { status: "warning", statusText: "失败 2 项" }),
      node("script", { status: "ready" }),
    ]).map((p) => [p.key, p]));
    expect(byKey.get("assets")!.statusText).toBe("失败 2 项");
    expect(byKey.get("script")!.statusText).toBe("已完成");
  });
});

// 第四期 P2(1130)C23 平台开关:后期制作节点「打开工作台」按「已验平台 × 已验引擎态」
// 给值;调用方(ComfyCanvasStudio 等)本阶段未传平台格 → 载荷恒 false(节点显示
// 「本机暂未开放」且按钮不可点);P2–P4 自验靠节点侧显式调试开关。
describe("mapProductionFlowNodesToStagePayloads · C23 平台开关(workbenchAvailable)", () => {
  const workbenchPayload = (options?: Parameters<typeof mapProductionFlowNodesToStagePayloads>[1]) =>
    mapProductionFlowNodesToStagePayloads(sevenNodes(), options).find((p) => p.key === "workbench")!;

  it("载荷带 workbenchAvailable:调用方没给平台格=不可用;别的环节不带这个键", () => {
    const payloads = mapProductionFlowNodesToStagePayloads(sevenNodes());
    expect(payloads.find((p) => p.key === "workbench")!.workbenchAvailable).toBe(false);
    for (const payload of payloads.filter((p) => p.key !== "workbench")) {
      expect(payload.workbenchAvailable).toBeUndefined();
    }
  });

  it("给了平台格也只认已验格:Mac·本机引擎在 P6 验过并登记之前仍为 false;Windows、远端引擎态恒 false", () => {
    expect(workbenchPayload({ workbenchCell: { platform: "darwin", engine: "local" } }).workbenchAvailable).toBe(false);
    expect(workbenchPayload({ workbenchCell: { platform: "win32", engine: "local" } }).workbenchAvailable).toBe(false);
    expect(workbenchPayload({ workbenchCell: { platform: "darwin", engine: "remote" } }).workbenchAvailable).toBe(false);
  });

  it("C16:节点载荷标题随节点模型 label 透传(节点模型叫「后期制作」)", () => {
    expect(workbenchPayload().title).toBe("workbench"); // 夹具 label=id
    const relabeled = mapProductionFlowNodesToStagePayloads([
      node("workbench", { label: "后期制作" }),
    ]).find((p) => p.key === "workbench")!;
    expect(relabeled.title).toBe("后期制作");
  });
});

// ── 1201 第三期 T2(R6;U-P6① 磁贴态①):磁贴人审角标数据面 ──────────────────
// 磁贴独立人审角标吃 tiles[].humanApproved——与 5s 快照 shots[].humanApproved 同源
// 现算(storyboardImageHumanApproved:approved+单次出现确认+指纹齐全才为真)。
// F8:两路构建器都必须带——生产路径(本映射器)与回落构建器(buildStageNodePayloadFromState)
// 只透传一路=画布主路径磁贴角标恒不亮。
import { useStudioStore } from "@/stores/studio/studio-store";
import { buildStageNodePayloadFromState } from "@/lib/comfyui/storyboard/storyboard-pipeline-comfy";
import type { StoryboardItem } from "@/types/studio";
import { resolveWorkflowNodeDocumentText } from "@/lib/studio/workflow-node-document-text";

function reviewedShot(id: string, index: number, approved: boolean): StoryboardItem {
  return {
    id, index, episodeId: "chapter-001",
    mediaRef: { kind: "image", path: `project-file://p/workflow-images/${id}.png` },
    ...(approved ? {
      imageReview: {
        status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true,
        contentSha256: "a".repeat(64),
      },
    } : {}),
  } as unknown as StoryboardItem;
}

describe("mapProductionFlowNodesToStagePayloads · 磁贴 humanApproved(第三期 T2)", () => {
  const tilesOf = (options?: Parameters<typeof mapProductionFlowNodesToStagePayloads>[1]) =>
    mapProductionFlowNodesToStagePayloads([
      node("storyboard", {
        storyboardTiles: [
          { id: "sb-1", index: 1, title: "S01", state: "ready", mediaPath: "project-file://p/1.png",
            previewSource: "project-file://p/workflow-images/sb-1.png" },
          { id: "sb-2", index: 2, title: "S02", state: "ready", mediaPath: "project-file://p/2.png",
            previewSource: "project-file://p/workflow-images/sb-2.png" },
          { id: "sb-404", index: 3, title: "S03", state: "ready" },
        ],
      }),
    ], options).find((p) => p.key === "storyboard")!.tiles!;

  it("生产路径:tiles[].humanApproved 按镜 id 现算(已审=真/待审=假/查不到的镜=假),其余磁贴字段不回归", () => {
    const tiles = tilesOf({
      storyboards: [reviewedShot("sb-1", 1, true), reviewedShot("sb-2", 2, false)],
    });
    expect(tiles.map((tile) => [tile.id, tile.humanApproved])).toEqual([
      ["sb-1", true], ["sb-2", false], ["sb-404", false],
    ]);
    expect(tiles[0].preview).toBe("my-shot-sb-1.jpg");
    expect(tiles[2].preview).toBeUndefined();
  });

  it("生产路径缺省取 studio store 当前分镜(调用方不注入也带角标位)", () => {
    const previous = useStudioStore.getState().storyboards;
    useStudioStore.setState({ storyboards: [reviewedShot("sb-1", 1, true)] as never });
    try {
      expect(tilesOf().map((tile) => tile.humanApproved)).toEqual([true, false, false]);
    } finally {
      useStudioStore.setState({ storyboards: previous } as never);
    }
  });

  it("驳回/缺单次确认/缺指纹一律为假(门禁同判据,VLM/自动结论永不计批准)", () => {
    const rejected = reviewedShot("sb-1", 1, true);
    rejected.imageReview = { ...rejected.imageReview!, status: "rejected" };
    const noSingle = reviewedShot("sb-1", 1, true);
    noSingle.imageReview = { ...noSingle.imageReview!, singleAppearancePassed: false };
    const noSha = reviewedShot("sb-1", 1, true);
    noSha.imageReview = { ...noSha.imageReview!, contentSha256: "" };
    for (const shot of [rejected, noSingle, noSha]) {
      expect(tilesOf({ storyboards: [shot] })[0].humanApproved).toBe(false);
    }
  });

  it("回落构建器同源同值:buildStageNodePayloadFromState 的 tiles[].humanApproved 与生产路径一致(F8 两路都必须带)", () => {
    const storyboards = [reviewedShot("sb-1", 1, true), reviewedShot("sb-2", 2, false)];
    const fallback = buildStageNodePayloadFromState({
      storyboards, novelChapters: [], scriptPlans: [], entityExtractions: [],
    } as never).find((p) => p.key === "storyboard")!.tiles!;
    expect(fallback.map((tile) => [tile.id, tile.humanApproved])).toEqual([["sb-1", true], ["sb-2", false]]);
    // 生产夹具多一枚查不到的镜(sb-404=模型里有、分镜里没有),对拍只取两路共有的镜
    const production = tilesOf({ storyboards }).filter((tile) => tile.id !== "sb-404");
    expect(production.map((tile) => tile.humanApproved)).toEqual(fallback.map((tile) => tile.humanApproved));
  });
});

// ── 1201 第三期 T3(R7;U-P8 补充裁定:从载荷带原文,不照抄重排版)────────────────
// 画布内编辑浮层的预填取载荷 docText(App 存盘原文);载荷 previewLines 是归一化重排版,
// 不能当原文。F8 两路纪律:生产路径(本映射器)与回落构建器(buildStageNodePayloadFromState)
// 都必须带,且与 App 编辑器同一解析单源(resolveWorkflowNodeDocumentText)。
describe("mapProductionFlowNodesToStagePayloads · docText(第三期 T3:载荷带存盘原文)", () => {
  const RAW_SCRIPT = "# 第一场\n\n  缩进行  \n\n# 第二场\n";
  const RAW_PLAN = "<scriptPlan>\n## ① 主题立意与叙事核心\n原文规划\n</scriptPlan>";
  const RAW_TABLE = "## 场1:码头\n| 1 | 空房 | 码头 | [] | 10 | 中景 |\n";
  const snapshot = (overrides: Record<string, unknown> = {}) => ({
    agentWorkData: [
      { key: "scriptDraft", episodeId: "chapter-1", data: RAW_SCRIPT, updatedAt: 2 },
      { key: "directorPlan", episodeId: "chapter-1", data: RAW_PLAN, updatedAt: 2 },
      { key: "storyboardTable", episodeId: "chapter-1", data: RAW_TABLE, updatedAt: 2 },
    ],
    novelChapters: [], scriptPlans: [], entityExtractions: [], productionTracks: [],
    videoCandidates: [], storyboards: [], activeChapterId: "chapter-1",
    ...overrides,
  });
  const docNodes = (): ProductionFlowNodeModel[] => [
    node("script", { previewLines: ["# 第一场", "缩进行", "# 第二场"] }),
    node("scriptPlan", { previewLines: ["<scriptPlan>", "## ① 主题立意与叙事核心", "原文规划"] }),
    node("storyboardTable", { previewLines: ["## 场1:码头", "| 1 | … |"] }),
    node("assets"),
  ];
  const byKey = (payloads: { key: string; docText?: string; previewLines?: string[] }[]) =>
    new Map(payloads.map((p) => [p.key, p]));

  it("生产路径:三型载荷带 docText=存盘原文(逐字含空行/缩进,≠重排版的 previewLines);只读型不带", () => {
    const map = byKey(mapProductionFlowNodesToStagePayloads(docNodes(), { state: snapshot() as never, episodeId: "chapter-1" }));
    expect(map.get("script")!.docText).toBe(RAW_SCRIPT);
    expect(map.get("scriptPlan")!.docText).toBe(RAW_PLAN);
    expect(map.get("storyboardTable")!.docText).toBe(RAW_TABLE);
    // 重排版的 previewLines 照旧(节点正文仍照它渲染:wrapLines 段间补空行=在役语义),只是不当原文用
    expect(map.get("script")!.previewLines).toEqual(["# 第一场", "", "缩进行", "", "# 第二场"]);
    expect(map.get("script")!.docText).not.toBe(map.get("script")!.previewLines!.join("\n"));
    expect(map.get("assets")!.docText).toBeUndefined();
  });

  it("回落构建器:docText 与生产路径逐字同值(F8 两路纪律);与 App 编辑器同一解析单源", () => {
    const fallback = byKey(buildStageNodePayloadFromState(snapshot() as never));
    const production = byKey(mapProductionFlowNodesToStagePayloads(docNodes(), { state: snapshot() as never }));
    for (const key of ["script", "scriptPlan", "storyboardTable"]) {
      expect(fallback.get(key)!.docText).toBe(production.get(key)!.docText);
    }
    expect(fallback.get("script")!.docText).toBe(RAW_SCRIPT);
    // App 编辑器预填=同一函数:逐字相等
    expect(resolveWorkflowNodeDocumentText(snapshot() as never, "script", "chapter-1")).toBe(fallback.get("script")!.docText);
  });

  it("docText 恒为字符串:无原文=空串(编辑器据此区分「原文为空」与「老载荷未带」)", () => {
    const empty = snapshot({ agentWorkData: [] });
    const map = byKey(mapProductionFlowNodesToStagePayloads(docNodes(), { state: empty as never }));
    for (const key of ["script", "scriptPlan", "storyboardTable"]) expect(map.get(key)!.docText).toBe("");
    const fallback = byKey(buildStageNodePayloadFromState(empty as never));
    for (const key of ["script", "scriptPlan", "storyboardTable"]) expect(fallback.get(key)!.docText).toBe("");
  });

  it("章身份:无草稿无当前章=定位不了→docText 空串不抛;有草稿=按 D7 由最新草稿定章;显式章身份优先", () => {
    // 定位不了:既无草稿也无当前章——不猜章、不抛,三型原文皆空
    const lost = snapshot({ activeChapterId: undefined, agentWorkData: [] });
    const lostMap = byKey(mapProductionFlowNodesToStagePayloads(docNodes(), { state: lost as never }));
    for (const key of ["script", "scriptPlan", "storyboardTable"]) expect(lostMap.get(key)!.docText).toBe("");
    // D7:无当前章但有草稿→章身份取最新草稿的章(resolveProductionEpisodeId 单源),原文即该章
    const byDraft = snapshot({ activeChapterId: undefined, agentWorkData: [
      { key: "scriptDraft", episodeId: "chapter-9", data: "九章草稿", updatedAt: 1 },
    ] });
    expect(byKey(mapProductionFlowNodesToStagePayloads(docNodes(), { state: byDraft as never })).get("script")!.docText).toBe("九章草稿");
    // 显式章身份优先于缺省定位(缺省定位得 chapter-1,显式给 chapter-9 → 取九章原文)
    const explicit = byKey(mapProductionFlowNodesToStagePayloads(
      docNodes(), { state: byDraft as never, episodeId: "chapter-9" }));
    expect(explicit.get("script")!.docText).toBe("九章草稿");
  });

  it("T2 人审位不受 docText 选项影响(storyboards 注入语义不变)", () => {
    const approved = { id: "sb-1", index: 1, mediaRef: { kind: "image", path: "project-file://p/a.png" },
      imageReview: { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: "a".repeat(64) } } as never;
    const [tile] = mapProductionFlowNodesToStagePayloads(
      [node("storyboard", { storyboardTiles: [{ id: "sb-1", index: 1, title: "S01", state: "ready" }] })],
      { storyboards: [approved] },
    ).find((p) => p.key === "storyboard")!.tiles!;
    expect(tile.humanApproved).toBe(true);
  });
});

// ── 1214 节点状态口径统一:「有没有视频」只认在役媒体(章验收卡同判据 storyboardHasVideo)──
// 生产路径此前三处各说各的:进度「视频」行与逐镜 videoReady 读 Remotion 队列的成功+产物
// 路径(job 成功但 current slot 没对上=0/N、待出),磁贴 hasVideo 写死为否;分镜面板与章
// 验收卡读在役 mediaRef——同一张画布两种说法。三处改同判据,与回落构建器同值。
import { buildProductionFlowModel } from "../../studio/workflow-node-model";
import { makeCurrentSlot } from "@/lib/studio/remotion/remotion-workspace-test-fixtures";

describe("mapProductionFlowNodesToStagePayloads · 视频口径统一(1214:在役媒体)", () => {
  /** 在役镜头:video=true 落 video mediaRef,否则是图稿 */
  const servedShot = (n: number, video: boolean): StoryboardItem => ({
    id: `sb-${n}`, index: n, episodeId: "chapter-001", trackKey: `track-${n}`, trackId: `track-${n}`,
    assetIds: [],
    mediaRef: video
      ? { kind: "video", path: `project-file://p/videos-4k/s${n}.mp4` }
      : { kind: "image", path: `project-file://p/workflow-images/s${n}.png` },
  } as unknown as StoryboardItem);
  const mediaPathOf = (item: StoryboardItem) => item.mediaRef!.path;
  const videoRow = (payload: { progress?: Array<{ label: string }> }) =>
    payload.progress!.find((row) => row.label === "视频");

  it("镜子:19 镜在役视频齐全、队列 19 个 job 成功但槽位没对上 → 视频 19/19、逐镜不再待出、磁贴带视频", () => {
    const storyboards = Array.from({ length: 19 }, (_, i) => servedShot(i + 1, true));
    const payloads = mapProductionFlowNodesToStagePayloads([
      node("storyboard", {
        storyboardTiles: storyboards.map((item) => ({
          id: item.id, index: item.index, title: `S${item.index}`, state: "ready", mediaPath: mediaPathOf(item),
        })),
      }),
      // 照节点模型实况:队列 job 成功但 current slot 没对上 → 逐镜行 blocked、无产物路径
      node("remotionProduction", {
        remotionShots: storyboards.map((item) => shot({
          shotId: item.id, index: item.index, title: `第${item.index}镜`, status: "blocked", progress: 1,
          mediaPath: mediaPathOf(item),
        })),
      }),
    ], { storyboards });
    const remotion = payloads.find((p) => p.key === "remotionProduction")!;
    expect(videoRow(remotion)).toEqual({ label: "视频", done: 19, total: 19 });
    expect(remotion.shots!.map((item) => item.videoReady)).toEqual(storyboards.map(() => true));
    // 队列侧逐镜状态原样透传(本包不动它)
    expect(remotion.shots!.every((item) => item.status === "blocked")).toBe(true);
    expect(payloads.find((p) => p.key === "storyboard")!.tiles!.map((tile) => tile.hasVideo))
      .toEqual(storyboards.map(() => true));
    // 「生成视频草稿」的禁用实参不动:队列没算全就绪,按钮照旧可点
    expect(remotion.actions![0]).toMatchObject({ kind: "generate-videos", label: "生成视频草稿", disabled: false });
  });

  it("逐镜位只认在役视频:队列成功+有产物路径但分镜没落视频=待出;在役有视频、队列没 job=视频✓;查不到的镜=无视频", () => {
    const storyboards = [servedShot(1, true), servedShot(2, false), servedShot(3, false), servedShot(4, true)];
    const payloads = mapProductionFlowNodesToStagePayloads([
      node("storyboard", {
        storyboardTiles: [
          ...storyboards.map((item) => ({
            id: item.id, index: item.index, title: `S${item.index}`, state: "ready" as const, mediaPath: mediaPathOf(item),
          })),
          { id: "sb-404", index: 5, title: "S05", state: "ready" as const },
        ],
      }),
      node("remotionProduction", {
        remotionShots: [
          shot({ shotId: "sb-1", index: 1, status: "pending", progress: 0, mediaPath: mediaPathOf(storyboards[0]) }),
          shot({ shotId: "sb-2", index: 2, status: "succeeded", outputPath: "/out/2.mp4", mediaPath: mediaPathOf(storyboards[1]) }),
          shot({ shotId: "sb-3", index: 3, status: "pending", progress: 0, mediaPath: mediaPathOf(storyboards[2]) }),
          shot({ shotId: "sb-4", index: 4, status: "pending", progress: 0, mediaPath: mediaPathOf(storyboards[3]) }),
        ],
      }),
    ], { storyboards });
    const remotion = payloads.find((p) => p.key === "remotionProduction")!;
    expect(videoRow(remotion)).toEqual({ label: "视频", done: 2, total: 4 });
    expect(remotion.shots!.map((item) => item.videoReady)).toEqual([true, false, false, true]);
    expect(payloads.find((p) => p.key === "storyboard")!.tiles!.map((tile) => tile.hasVideo))
      .toEqual([true, false, false, true, false]);
  });

  it("成片登记行:载荷 finalExport 与节点成片芯片、状态同源(有登记=已导出;只有渲染证据=没出)", () => {
    const base = {
      episodeId: "chapter-001",
      entityExtractions: [], scriptPlans: [],
      storyboards: [servedShot(1, false)], productionTracks: [], videoCandidates: [],
    };
    const workbenchOf = (input: Parameters<typeof buildProductionFlowModel>[0]) =>
      mapProductionFlowNodesToStagePayloads(buildProductionFlowModel(input).nodes)
        .find((p) => p.key === "workbench")!;
    const registered = workbenchOf({
      ...base,
      agentWorkData: [{
        // 1215(乙-1 F2):成片登记行与本章同归属——真库里 productionPlan 条目都带 episodeId
        id: "work-export", key: "productionPlan", episodeId: "chapter-001",
        data: "本地成片输出: /tmp/1214-final.mp4", createdAt: 1, updatedAt: 1,
      }],
    });
    // 同一张卡:头部「已导出成片」(finalExport)与状态行、成片芯片是同一个说法
    expect(registered).toMatchObject({ finalExport: true, status: "ready", statusText: "已完成" });
    expect(registered.metrics).toContain("已导出章节成片");
    expect(registered.metrics).not.toContain("章节成片还没出");
    const renderOnly = workbenchOf({
      ...base,
      agentWorkData: [],
      rendererSummary: { requested: "remotion", actual: "remotion", outputPath: "/tmp/1214-render.mp4" },
    });
    expect(renderOnly).toMatchObject({ finalExport: false });
    expect(renderOnly.metrics).toContain("章节成片还没出");
    expect(renderOnly.metrics).not.toContain("已导出章节成片");
  });

  // 评审必改补的两格(载荷层=画布真渲染的那一份):状态行、进度「视频」行、逐镜位同向。
  // 此前两个节点只认 Remotion 队列:格一报「已完成 · 0/19」,格二报「未开始 · 10/19」。
  it("队列全成功但在役未齐 / 在役部分且队列空:载荷状态跟着在役实数走,不跟着队列报已完成或未开始", () => {
    const base = {
      episodeId: "chapter-001", agentWorkData: [], entityExtractions: [], scriptPlans: [],
      productionTracks: [], videoCandidates: [],
    };
    const acceptanceOf = (videoReady: number) => ({
      assets: { total: 0, success: 0, failed: 0 },
      derived: { total: 0, success: 0, failed: 0 },
      storyboard: { totalShots: 19, videoReady, ready: videoReady },
    });
    const payloadsOf = (input: Parameters<typeof buildProductionFlowModel>[0]) => new Map(
      mapProductionFlowNodesToStagePayloads(buildProductionFlowModel(input).nodes, { storyboards: input.storyboards })
        .map((p) => [p.key, p]),
    );

    // 格一:在役 0/19(全是图稿)、队列 19 个 job 成功且槽位对上
    const draftsOnly = Array.from({ length: 19 }, (_, i) => servedShot(i + 1, false));
    const slot = makeCurrentSlot();
    const jobs = draftsOnly.map((item, i) => ({
      ...slot.job,
      jobId: `shot:job-${i + 1}`,
      target: { kind: "shot" as const, chapterId: "chapter-001", shotId: item.id, shotRevision: 1 },
    }));
    const allDrafts = payloadsOf({
      ...base, storyboards: draftsOnly, acceptance: acceptanceOf(0),
      remotionQueueJobs: jobs,
      remotionCurrentShotSlots: jobs.map((job) => ({ ...slot, target: job.target, job })),
    });
    expect(allDrafts.get("storyboard")).toMatchObject({ status: "warning", statusText: "缺视频 19 镜" });
    expect(allDrafts.get("remotionProduction")).toMatchObject({
      status: "empty", statusText: "未开始", metrics: ["0/19 个分镜视频"],
    });
    expect(videoRow(allDrafts.get("remotionProduction")!)).toEqual({ label: "视频", done: 0, total: 19 });
    expect(allDrafts.get("remotionProduction")!.shots!.filter((item) => item.videoReady)).toHaveLength(0);
    expect(allDrafts.get("workbench")).toMatchObject({
      status: "empty", statusText: "未开始", metrics: ["0/19 个分镜已就绪", "章节成片还没出"], finalExport: false,
    });
    expect(allDrafts.get("workbench")!.previewLines).not.toContain("章节工作台 · 可进入");

    // 格二:在役 10/19、队列空
    const partial = Array.from({ length: 19 }, (_, i) => servedShot(i + 1, i < 10));
    const someServed = payloadsOf({ ...base, storyboards: partial, acceptance: acceptanceOf(10) });
    expect(someServed.get("storyboard")).toMatchObject({ status: "warning", statusText: "缺视频 9 镜" });
    expect(someServed.get("remotionProduction")).toMatchObject({
      status: "pending", statusText: "进行中", metrics: ["10/19 个分镜视频"],
    });
    expect(videoRow(someServed.get("remotionProduction")!)).toEqual({ label: "视频", done: 10, total: 19 });
    expect(someServed.get("remotionProduction")!.shots!.filter((item) => item.videoReady)).toHaveLength(10);
    expect(someServed.get("workbench")).toMatchObject({
      status: "pending", statusText: "进行中", metrics: ["10/19 个分镜已就绪", "章节成片还没出"], finalExport: false,
    });
  });
});
