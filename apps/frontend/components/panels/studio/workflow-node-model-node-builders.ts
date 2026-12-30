import type { StoryboardItem } from "@/types/studio";
import { shotPreviewSource, shotPreviewVersion } from "@/lib/comfyui/storyboard/storyboard-overview-comfy";
import type {
  RemotionRenderJobV1,
  RemotionStageStatus,
} from "@/types/remotion-workspace";
import {
  type ProductionFlowBuildContext,
  type ProductionFlowNodeModel,
  type ProductionFlowRemotionShot,
  type ProductionFlowRemotionSummary,
  type ProductionFlowRendererSummary,
  type ProductionFlowStoryboardTile,
} from "./workflow-node-model-schema";
import {
  previewTextLines,
} from "./workflow-node-model-skills";
import type { ProductionFlowModelInput } from "./workflow-asset-types";
import { storyboardHasVideo } from "./storyboard-asset-binding";

export function buildScriptNode(ctx: ProductionFlowBuildContext): ProductionFlowNodeModel {
  return {
    id: "script",
    label: "剧本",
    description: "章节剧本与正文台词输入。",
    status: ctx.scriptDrafts.length > 0 ? "ready" : "empty",
    metrics: ctx.scriptDrafts.length ? [`${ctx.scriptChars} 字`] : [],
    previewTitle: "剧本内容",
    previewLines: previewTextLines(ctx.flowData.script, "暂无剧本内容", Number.POSITIVE_INFINITY),
    targetStage: "script",
  };
}

export function buildScriptPlanNode(ctx: ProductionFlowBuildContext): ProductionFlowNodeModel {
  return {
    id: "scriptPlan",
    label: "导演规划",
    description: "场次、节奏、镜头策略和声音方向。",
    status: ctx.input.scriptPlans.length > 0 ? "ready" : "empty",
    metrics: ctx.input.scriptPlans.length
      ? [`${ctx.input.scriptPlans.length} 份规划`]
      : ["待运行导演规划"],
    previewTitle: "导演规划",
    previewLines: previewTextLines(
      ctx.flowData.scriptPlan,
      "暂无导演规划",
      Number.POSITIVE_INFINITY,
    ),
    skill: ctx.directorPlanSkill,
    skills: ctx.directorPlanSkills,
    actions: [
      {
        id: "generate-director-plan",
        paid: true,
        label: ctx.input.scriptPlans.length > 0 ? "重新生成导演规划" : "生成导演规划",
        targetStage: "storyboard",
        disabled: ctx.scriptDrafts.length === 0,
        promptPlaceholder:
          "给导演规划补充要求，例如：节奏更压迫、保留所有对白、突出雨夜和断剑意象。",
      },
    ],
    targetStage: "storyboard",
  };
}

export function buildAssetsNode(ctx: ProductionFlowBuildContext): ProductionFlowNodeModel {
  const acceptance = ctx.acceptance;
  return {
    id: "assets",
    label: "衍生资产",
    description: "从剧本抽取角色、场景、道具，并作为分镜画面引用。",
    // 1126 节点验收化:资产/衍生任务有失败 → ready 转 warning(失败处理入口
    // 沿用节点自带 targetStage=assets 的「进入」,不另设按钮)
    status: ctx.assetCounts.total > 0
      ? acceptance && (acceptance.assets.failed > 0 || acceptance.derived.failed > 0)
        ? "warning"
        : "ready"
      : "empty",
    // 1126 节点状态文字:警示态给具体口径(失败项数=资产+衍生任务之和)。
    // 与 warning 同闸(资产清单非空,1126 独立复核):清单已空(节点 empty)
    // 时台账遗留失败不挂警示文字,避免「未开始+失败 N 项」自相矛盾;
    // 非警示态不设 statusText(回落默认「已完成」)。
    ...(ctx.assetCounts.total > 0
      && acceptance
      && acceptance.assets.failed + acceptance.derived.failed > 0
      ? { statusText: `失败 ${acceptance.assets.failed + acceptance.derived.failed} 项` }
      : {}),
    metrics: [
      ...ctx.assetMetrics,
      // 验收计数芯片(任务台账口径,与 orb 收据 chapterAcceptanceSummary 同文式)
      ...(acceptance
        ? [
            `资产 ${acceptance.assets.success}/${acceptance.assets.total}`,
            `衍生 ${acceptance.derived.success}/${acceptance.derived.total}`,
          ]
        : []),
    ],
    previewTitle: "剧本资产",
    previewLines: ctx.assetPreviewLines.length
      ? ctx.assetPreviewLines
      : ["暂无角色、场景、道具资产"],
    previewKind: "asset-derivation",
    assetGroups: ctx.assetDerivation.groups,
    assetSummary: ctx.assetDerivation.summary,
    targetStage: "assets",
  };
}

export function buildStoryboardTableNode(ctx: ProductionFlowBuildContext): ProductionFlowNodeModel {
  return {
    id: "storyboardTable",
    label: "分镜表",
    description: "按导演规划拆出镜头表。",
    status: ctx.storyboardTableCount > 0 ? "ready" : "empty",
    metrics: ctx.storyboardTableCount
      ? [`${ctx.storyboardTableCount} 份分镜表`]
      : ["待生成分镜表"],
    previewTitle: "分镜表",
    previewLines: previewTextLines(ctx.flowData.storyboardTable, "暂无分镜表", Number.POSITIVE_INFINITY),
    previewKind: "table",
    tableRows: ctx.storyboardTableRows,
    skills: ctx.storyboardTableSkills,
    actions: [
      {
        id: "generate-storyboard-table",
        paid: true,
        label: ctx.storyboardTableCount > 0 ? "重新生成分镜表" : "生成分镜表",
        targetStage: "storyboard",
        disabled: ctx.input.scriptPlans.length === 0,
        promptPlaceholder:
          "给分镜表补充要求，例如：每镜 8~15 秒、台词不丢、道具和角色资产必须进入镜头。",
      },
    ],
    targetStage: "storyboard",
  };
}

export function buildStoryboardPanelNode(ctx: ProductionFlowBuildContext): ProductionFlowNodeModel {
  const acceptance = ctx.acceptance;
  return {
    id: "storyboard",
    label: "分镜面板",
    description: "分镜图、台词、配音与视频节点绑定。",
    // 1126 节点验收化:有镜但视频未全就绪 → ready 转 warning(出视频动作
    // 沿用侧栏既有通道,节点不另设按钮;staleCount 不上节点,仍归逐镜徽章
    // 与任务中心「已过期 N 项」)
    status: ctx.chapterStoryboards.length > 0
      ? acceptance && acceptance.storyboard.videoReady < acceptance.storyboard.totalShots
        ? "warning"
        : "ready"
      : "empty",
    // 1126 节点状态文字:警示态给具体口径(缺视频镜数);非警示态不设
    // statusText(回落默认「已完成」)。staleCount 不上节点(归逐镜徽章与
    // 任务中心),也不进这行文字。
    ...(acceptance && acceptance.storyboard.videoReady < acceptance.storyboard.totalShots
      ? { statusText: `缺视频 ${acceptance.storyboard.totalShots - acceptance.storyboard.videoReady} 镜` }
      : {}),
    metrics: ctx.chapterStoryboards.length
      ? [
          `${ctx.chapterStoryboards.length} 个分镜`,
          ...(acceptance
            ? [
                `分镜视频 ${acceptance.storyboard.videoReady}/${acceptance.storyboard.totalShots}`,
                // 原「N 个画面」与验收卡「分镜画面 就绪/总数」同义,合并成一个芯片
                `分镜画面 ${acceptance.storyboard.ready}/${acceptance.storyboard.totalShots}`,
              ]
            : [`${ctx.visualStoryboardCount} 个画面`]),
        ]
      : ["待生成分镜"],
    previewTitle: "分镜面板",
    previewLines: ctx.storyboardPreview.length
      ? ctx.storyboardPreview
      : ["暂无分镜图、台词和音频绑定"],
    previewKind: "storyboard-grid",
    storyboardTiles: ctx.storyboardTiles,
    skills: ctx.storyboardSkills,
    actions: [],
    // 1120 面板退役:节点「进入」落分镜画布(原 storyboardPanel 页已摘;
    // NodeDocViewer onEnterStage 随此自然指画布)
    targetStage: "storyboard",
  };
}

/** 1214 节点状态口径统一:本章在役视频数与是否出齐——与章验收卡、分镜面板同判据
 *  (storyboardHasVideo 现算:video mediaRef 落账且 path 可定位),不看 Remotion 队列。 */
function inServiceVideos(ctx: ProductionFlowBuildContext): { videos: number; complete: boolean } {
  const videos = ctx.chapterStoryboards.filter(storyboardHasVideo).length;
  return { videos, complete: ctx.chapterStoryboards.length > 0 && videos >= ctx.chapterStoryboards.length };
}

export function buildRemotionProductionNode(ctx: ProductionFlowBuildContext): ProductionFlowNodeModel {
  const summary = ctx.remotionSummary;
  // 1214 节点状态口径统一:「几个分镜视频」与状态都只认在役媒体(与分镜面板、章验收卡
  // 同一个数);队列 job 成功但 current slot 没对上只算队列自己的事。在役出齐=已完成,
  // 不再叠报队列的阻塞/失败;在役未齐=照旧上报队列的阻塞与失败(警示文字+芯片)。队列
  // 安静时状态走在役式(照回落构建器 buildStageNodePayload:有=进行中、没有=未开始),
  // 不再跟着队列的 chapterReady 报已完成——队列出的全是草稿,在役可能一条都没落。
  // 渲染中/排队不是阻塞,照旧显示。
  const { videos, complete } = inServiceVideos(ctx);
  return {
    id: "remotionProduction",
    label: "单镜视频生产",
    description: "给本章每个分镜各出一条视频,带配音和音效。",
    status: !complete && (summary.failed || summary.blocked)
      ? "warning"
      : summary.running || summary.queued
        ? "pending"
        : complete
          ? "ready"
          : videos > 0
            ? "pending"
            : "empty",
    // 1128 状态文字说真话:警示态给具体口径(有失败=失败镜数;仅阻塞=阻塞镜数),
    // 不设则载荷映射回落默认「有失败」(同文件资产/分镜面板两处的范式)
    ...(!complete && summary.failed
      ? { statusText: `失败 ${summary.failed} 镜` }
      : !complete && summary.blocked ? { statusText: `阻塞 ${summary.blocked} 镜` } : {}),
    metrics: [
      `${videos}/${summary.total} 个分镜视频`,
      ...(summary.running ? [`渲染中 ${summary.running}`] : []),
      ...(complete ? [] : summary.failed ? [`失败 ${summary.failed}`] : []),
      ...(complete ? [] : summary.blocked ? [`阻塞 ${summary.blocked}`] : []),
      // 1230 用户裁定:在役出齐时状态行照旧「已完成」(1214 口径不回退),但重出草稿的
      // 失败要看得见——只加这一颗不抢状态行的芯片;失败任务处理掉(重试成功/清掉)随之消失
      ...(complete && summary.failed ? [`草稿渲染失败 ${summary.failed}`] : []),
    ],
    previewTitle: "逐镜 Remotion 队列",
    previewLines: ctx.remotionShots.length
      ? ctx.remotionShots.slice(0, 6).map((shot) => `${String(shot.index).padStart(2, "0")} · ${shot.status} · ${Math.round(shot.progress * 100)}% · ${shot.title}`)
      : ["等待分镜面板提供当前章节的分镜"],
    previewKind: "remotion-shots",
    remotionShots: ctx.remotionShots,
    remotionSummary: summary,
    remotionQueueConcurrency: ctx.remotionQueueConcurrency,
    actions: [
      {
        id: "enqueue-remotion-shots",
        label: summary.chapterReady
          ? "分镜视频已完成"
          : summary.running || summary.queued
            ? "Remotion 生产中"
            : "一键生成所有视频",
        targetStage: "workbench",
        disabled: ctx.chapterStoryboards.length === 0 || summary.chapterReady || Boolean(summary.running || summary.queued),
        showPromptInput: false,
      },
    ],
    targetStage: "workbench",
  };
}

export function buildWorkbenchNode(ctx: ProductionFlowBuildContext): ProductionFlowNodeModel {
  const summary = ctx.remotionSummary;
  // 1214 节点状态口径统一:分镜视频数与单镜视频生产同一个在役判据;成片只认工作台
  // 登记的成片路径(与回落构建器同式),原生 Remotion 的渲染证据不再单独作判据——
  // 此前芯片读渲染证据、载荷 finalExport 读登记行,同一张卡会同时出现
  // 「已导出成片」与「章节成片还没出」。
  const { videos, complete } = inServiceVideos(ctx);
  const finalExportPath = ctx.flowData.workbench.finalExportPath;
  return {
    id: "workbench",
    label: "后期制作",
    description: "摆本章的镜头、配音、字幕和音乐,导出章节成片;也可改用 Remotion Studio。",
    // 与回落构建器同式(buildStageNodePayload):成片登记行或在役出齐=已完成,在役有=
    // 进行中,否则未开始。不读 Remotion 队列——此前多留 chapterReady 与「有成功镜」两条
    // 队列来路,队列全成功而在役未齐时会报「已完成 · 0/19 个分镜已就绪」,与芯片打架。
    status: finalExportPath || complete
      ? "ready"
      : videos > 0
        ? "pending"
        : "empty",
    metrics: [
      `${videos}/${summary.total} 个分镜已就绪`,
      finalExportPath ? "已导出章节成片" : "章节成片还没出",
      ...(ctx.rendererSummary.actual === "ffmpeg"
        && (ctx.rendererSummary.lastRequested ?? ctx.rendererSummary.requested) === "remotion"
        ? ["渲染回退到 FFmpeg"] : []),
    ],
    previewTitle: "后期制作",
    previewLines: [
      `章节工作台 · ${complete || finalExportPath ? "可进入" : "等待全部分镜成功"}`,
      `${videos}/${summary.total} 个分镜视频已就绪`,
      ...(finalExportPath ? [`成片文件 · ${finalExportPath}`] : []),
    ],
    previewKind: "workbench-lanes",
    workbenchTracks: ctx.workbenchTracks,
    finalExportPath,
    rendererSummary: ctx.rendererSummary,
    remotionSummary: summary,
    targetStage: "workbench",
  };
}

export function buildStoryboardTiles(
  chapterStoryboards: StoryboardItem[],
  imageWorkflows: ProductionFlowModelInput["imageWorkflows"] = [],
): ProductionFlowStoryboardTile[] {
  const workflowIdByStoryboardId = new Map<string, string>();
  for (const graph of imageWorkflows) {
    if (graph.target.kind !== "storyboard" || !graph.target.id) continue;
    const previousId = workflowIdByStoryboardId.get(graph.target.id);
    if (!previousId) {
      workflowIdByStoryboardId.set(graph.target.id, graph.id);
      continue;
    }
    const previous = imageWorkflows.find((item) => item.id === previousId);
    if ((graph.updatedAt ?? 0) >= (previous?.updatedAt ?? 0)) {
      workflowIdByStoryboardId.set(graph.target.id, graph.id);
    }
  }
  return chapterStoryboards
    .slice()
    .sort((a, b) => a.index - b.index)
    .map<ProductionFlowStoryboardTile>((item) => ({
      id: item.id,
      index: item.index,
      mediaPath:
        item.mediaRef?.kind === "image" || item.mediaRef?.kind === "video"
          ? item.mediaRef.path
          : undefined,
      // 1201:分镜图源与版本戳随磁贴下发给载荷映射器(与缩略上传同源取图)
      previewSource: shotPreviewSource(item) || undefined,
      previewVersion: shotPreviewVersion(item) || undefined,
      title: item.videoDesc || item.prompt || `分镜 ${item.index}`,
      lines: item.lines,
      state: item.state,
      imageWorkflowId:
        item.imageWorkflowId
        ?? item.mediaRef?.imageWorkflowId
        ?? workflowIdByStoryboardId.get(item.id),
      imageWorkflowNodeId: item.imageWorkflowNodeId ?? item.mediaRef?.imageWorkflowNodeId,
      shouldGenerateImage: item.shouldGenerateImage,
      sourceFingerprint: item.sourceFingerprint,
    }));
}

export function buildRemotionShots(
  chapterStoryboards: StoryboardItem[],
  input: ProductionFlowModelInput & { rendererSummary?: ProductionFlowRendererSummary },
  remotionShotSlots: ProductionFlowModelInput["remotionCurrentShotSlots"],
): ProductionFlowRemotionShot[] {
  const remotionJobs = input.remotionQueueJobs ?? [];
  const shotJobs = new Map(
    remotionJobs
      .filter((job): job is RemotionRenderJobV1 & { target: { kind: "shot" } } => job.target.kind === "shot")
      .map((job) => [job.target.shotId, job]),
  );
  const currentSlotByShotId = new Map(
    (remotionShotSlots ?? []).map((slot) => [slot.target.kind === "shot" ? slot.target.shotId : "", slot] as const),
  );
  return chapterStoryboards
    .slice()
    .sort((a, b) => a.index - b.index)
    .map<ProductionFlowRemotionShot>((storyboard) => {
      const job = shotJobs.get(storyboard.id);
      const currentSlot = job && job.status === "succeeded"
        ? currentSlotByShotId.get(storyboard.id)
        : undefined;
      const currentSlotMatchesJob = Boolean(
        currentSlot
          && job
          && currentSlot.job.jobId === job.jobId
          && currentSlot.job.inputHash === job.inputHash
          && currentSlot.job.bundleContentHash === job.bundleContentHash
          && currentSlot.job.renderSettingsHash === job.renderSettingsHash,
      );
      const status: RemotionStageStatus = job?.status === "succeeded" && !currentSlotMatchesJob
        ? "blocked"
        : job?.status ?? "pending";
      const mediaPath = storyboard.mediaRef?.kind === "image" || storyboard.mediaRef?.kind === "video"
        ? storyboard.mediaRef.path
        : undefined;
      const bindings = storyboard.shotAudioBindings ?? [];
      const voice = bindings.find((binding) => binding.role === "voice");
      const sfx = bindings.find((binding) => binding.role === "sfx");
      const ttsStatus = storyboard.ttsJob?.status === "failed"
        ? "failed"
        : voice?.ttsInputFingerprint
          ? storyboard.ttsJob?.status === "completed" ? "ready" : "pending"
          : "missing";
      return {
        shotId: storyboard.id,
        index: storyboard.index,
        title: storyboard.videoDesc || storyboard.prompt || `分镜 ${storyboard.index}`,
        mediaPath,
        ...(job ? {
          jobId: job.jobId,
          status,
          progress: job.progress,
          outputPath: currentSlotMatchesJob ? currentSlot?.outputPath : undefined,
          evidencePath: currentSlotMatchesJob ? currentSlot?.evidencePath : undefined,
          error: job.error?.message ?? (status === "blocked" ? "队列 job 成功但 current slot 尚未验证" : undefined),
          revision: job.target.shotRevision,
        } : {
          status: "pending" as const,
          progress: 0,
          revision: Math.max(1, storyboard.outputVersion ?? 1),
        }),
        ttsStatus,
        sfxStatus: sfx ? "ready" : "missing",
        shotAudioBindingCount: bindings.length,
        ttsInputFingerprint: voice?.ttsInputFingerprint,
        bindingFingerprints: bindings.map((binding) => binding.bindingFingerprint),
        duplicateMixRisk: new Set(bindings.map((binding) => binding.sourceFingerprint)).size < bindings.length,
        chapterSharedAudioReferenced: (input.chapterSharedAudioRoles?.length ?? 0) > 0,
      };
    });
}

export function summarizeRemotionShots(
  shots: ProductionFlowRemotionShot[],
  loading = false,
  error?: string,
): ProductionFlowRemotionSummary {
  const counts = shots.reduce<Record<RemotionStageStatus, number>>((result, shot) => {
    result[shot.status] = (result[shot.status] ?? 0) + 1;
    return result;
  }, {
    pending: 0,
    blocked: 0,
    ready: 0,
    queued: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
    canceled: 0,
    stale: 0,
  });
  return {
    total: shots.length,
    succeeded: counts.succeeded,
    running: counts.running,
    queued: counts.queued,
    failed: counts.failed + counts.canceled,
    blocked: counts.blocked,
    stale: counts.stale,
    pending: counts.pending + counts.ready,
    chapterReady: shots.length > 0 && shots.every((shot) => shot.status === "succeeded" && Boolean(shot.outputPath && shot.evidencePath)),
    ...(loading ? { loading: true } : {}),
    ...(error ? { error } : {}),
  };
}

