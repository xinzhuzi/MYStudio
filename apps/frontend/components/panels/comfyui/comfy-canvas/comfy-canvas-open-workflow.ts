// 把工作流打开到 ComfyUI 画布里(分镜流程链、单镜视频两条路),含拼装脚本与网页视图元素类型。2026-11-24 超线文件拆分:从 ComfyCanvasStudio.tsx 拆出;原文件仍是入口,导出名不变。
"use client";

import { toast } from "sonner";
import type { ComfyEngineClient } from "@/components/panels/settings/comfy-engine/comfy-engine-contract";
import { tryResolveProductionEpisodeId } from "@/components/panels/studio/workflow-helpers";
import { parseShotTarget } from "@/lib/comfyui/comfy/comfy-bridge-writeback-consumer";
import { createHttpComfyWorkflowLibraryTransport } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import { buildShotH3ThreeStageWorkflow, buildShotH3Workflow } from "@/lib/comfyui/h3/h3-shot-video-workflow";
import { H3_PROMPT_EXTEND_DEFAULT } from "@/lib/comfyui/h3/h3-prompt-extender";
import { useStoryboardH3VideoSessionStore } from "@/stores/studio/storyboard-h3-video-session-store";
import { dialogueAudioPolicy } from "@/lib/comfyui/h3/h3-shot-prompt";
import { ensureShotH3DescEn } from "@/lib/comfyui/h3/h3-desc-en";
import { storyboardH3DispatchIssues } from "@/lib/comfyui/h3/h3-dispatch-gate";
import { defaultEnsureDeps } from "@/components/panels/studio/image-workflow/h3-desc-en-runtime";
import { ensureStageAssetCoversUploaded, readStoryboardImageB64 } from "@/lib/comfyui/storyboard/storyboard-overview-sync";
import {
  applyStageInjections,
  buildStageInjections,
  buildStageNodePayloadFromState,
  buildStageSummaries,
  MAINLINE_TAB_NAME,
  STAGE_TEMPLATE_REPO_ID,
  type StageLiveSignals,
} from "@/lib/comfyui/storyboard/storyboard-pipeline-comfy";
import { mapProductionFlowNodesToStagePayloads } from "./stage-payload-map";
import type { ProductionFlowNodeModel } from "../../studio/workflow-node-model-schema";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useWorkflowBindingsStore } from "@/stores/settings/workflow-bindings-store";
import { storyboardImageReviewIssues, verifyStoryboardImageBytes } from "@/lib/studio/storyboard-image-review-gate";

/**
 * 工作流阶段自动打开分镜总览(09-10 用户裁定:进入工作流阶段,ComfyUI 展示
 * 本章分镜内容;1_图片/2_视频/3_声音 域树归大模型模块浏览)。
 * 轮询等 window.app(新前端 GraphView 异步赋值),每次页面加载只开一次
 * (守卫变量),app 永不出现则静默放弃(画布回退默认视图)。
 * 就绪谓词含 isGraphReady:window.app 早于 graph 初始化出现,只查方法存在
 * 会在未初始化 graph 上调 loadGraphData——上游 ComfyApp 因此打
 * "graph accessed before initialization" 且加载流程半途断掉
 * (09-11 实弹:画布右侧露黑带的竞态入口之一)。
 */
export function buildOverviewOpenScript(
  graph: Record<string, unknown>,
  workflowId: string,
  options: { force?: boolean; preferIncomingGraph?: boolean } = {},
): string {
  const literal = JSON.stringify(graph);
  const idLiteral = JSON.stringify(workflowId);
  const guard = options.force ? "false" : "window.__myOverviewAutoOpened";
  const preferIncomingGraph = options.preferIncomingGraph === true;
  return `(function () {
  function tryLoad(attempt) {
    var app = window.app;
    if (app && app.isGraphReady === true && typeof app.loadGraphData === "function") {
      window.__myOverviewAutoOpened = true;
      // 09-12 单实例协议:优先走侧栏扩展提供的 __myOpenWorkflow(绑定库
      // 文件+复用既有签,永不重复/永不 Unsaved);扩展缺席(旧引擎)先等几拍,
      // 仍无则带名直载兜底(name=库内相对全路径,loadGraphData 第4参语义,
      // 裸文件名会落到 workflows 根层命中不了库条目)。
      var payload = { name: ${idLiteral}, graph: ${literal} };
      try {
        // 单镜图片工作流的 graph 含本镜「漫影 成图回写」节点。
        // 同名库条目可能仍是未带该节点的旧模板，必须保留本次内存图。
        if (${preferIncomingGraph ? "true" : "false"}) {
          app.loadGraphData(payload.graph, true, true, payload.name);
          return;
        }
        // 双锚:新 __myOpenWorkflow 优先;旧 __manyingOpenWorkflow 过渡期兜底
        // (装机新 asar × 引擎家尚未重同步旧 JS 的窗口)。
        const opener = window.__myOpenWorkflow || window.__manyingOpenWorkflow;
        if (typeof opener === "function") {
          // 1013 Draft.v2 幽灵根修:Q1a 刷新策略在主线签已开+未保存修改(画布
          // 自动保存的陈旧态)时 kept-modified 短路不重载——用户画布修改保住了,
          // 但宿主数据演进也被同一守卫挡死(剧本落库后节点预览永停开屏快照)。
          // 短路时转引擎侧属性级热补丁 __myStagePatch:按 stage key 原位 patch
          // +重渲染,不整图重载不碰用户布局;旧引擎无该助手=维持原行为。
          Promise.resolve(opener(payload)).then(function (result) {
            if (result && result.mode === "kept-modified"
              && typeof window.__myStagePatch === "function") {
              try { window.__myStagePatch(payload.graph); } catch (e2) { /* 补丁失败=维持陈旧,不炸 */ }
            }
          }).catch(function () { /* opener 异常=维持原行为 */ });
          return;
        }
        if (attempt < 20) { setTimeout(function () { tryLoad(attempt + 1); }, 300); return; }
        app.loadGraphData(payload.graph, true, true, payload.name);
      } catch (e) {
        try { app.loadGraphData(payload.graph, true, true, payload.name); } catch (e2) { /* 留默认视图 */ }
      }
      return;
    }
    if (attempt < 50) setTimeout(function () { tryLoad(attempt + 1); }, 300);
  }
  if (!${guard}) tryLoad(0);
})();`;
}

/**
 * ComfyUI 定制铁律(09-11 用户裁定×2):原生零干预——除登录屏蔽外,不改动
 * /隐藏任何 ComfyUI 原生 UI 与逻辑,其他插件模块一概不碰;漫影的定制只影响
 * 漫影自己的东西(my_nodes 自研节点/漫影侧栏/工作流库数据)。一切以
 * 外挂形式承载(宿主 webview 注入/custom_nodes/工作流库数据),永不改
 * ComfyUI 本体源码。(曾被误做的「工作流模块隐藏工作流库 dock 项」已整体撤除。)
 */

/** Electron webview 的宿主注入面(React 类型表不覆盖 webview tag 专有 API)。 */
export type WebviewElement = HTMLElement & {
  insertCSS?: (css: string) => Promise<string>;
  executeJavaScript?: (code: string) => Promise<unknown>;
  /** Electron webview 的方法,类型表不覆盖:主框架(主文档)是否在加载——子帧(iframe)加载时为假。
   *  客体挂上之前(dom-ready 前)调用会同步抛错,调用处要自己兜。 */
  isLoadingMainFrame?: () => boolean;
  __selectionHooked?: boolean;
  /** autoOpen 在途锁:封面转换是 async,dom-ready/did-finish-load 双事件
   * 防并发重复组装注入(完成后复开无害,页内单实例协议自会聚焦既有)。 */
  __autoOpenInFlight?: boolean;
  /** 1217「进入图工作流」在途锁(同款双事件去重)。 */
  __shotImageOpenInFlight?: boolean;
};

/** autoOpen 载荷组装+注入(09-12 v4 真跑根修:封面先经 ensureStageAsset-
 * CoversUploaded 上传改写为引擎 input 文件名再进画布——此前直带 app-scheme
 * cover,画布 /view 必 404,资产卡恒字牌)。async 独立函数:读值全走
 * getState/ref,无闭包陈旧;dom-ready 监听同步侧 void 调用。 */
export async function openStageWorkflowIntoCanvas(
  node: WebviewElement,
  stageFlowNodesRef: { current: ProductionFlowNodeModel[] | undefined; liveSignals?: StageLiveSignals },
  force = false,
): Promise<void> {
  const originProjectId = useProjectStore.getState().activeProjectId;
  if (!originProjectId) return;
  const state = useStudioStore.getState();
  // 10-15 P2 空章开门:零分镜不再整链早退——载荷 buildStageNodePayloadFromState
  // 全 ?? [] 防御、buildStageSummaries 空表引导文案,空章注入七环节骨架引导;
  // 与 P1 保鲜链空章放行(storyboard-overview-sync 10-14)同口径,门齐开即闭环
  const originEpisodeId = tryResolveProductionEpisodeId(state) ?? "episode-1"; // D6:画布注入面用安全变体,不可定位走哨兵(下方 scopeChanged 守卫兜底)
  // v4 内容全量:优先老画布节点模型映射(技能/资产卡/队列进度/渲染器链);
  // 无模型(测试/异常)回落 store 快照构建
  const flowNodes = stageFlowNodesRef.current;
  const payloads = flowNodes && flowNodes.length > 0
    ? mapProductionFlowNodesToStagePayloads(flowNodes, { liveSignals: stageFlowNodesRef.liveSignals })
    : buildStageNodePayloadFromState(state, { liveSignals: stageFlowNodesRef.liveSignals });
  let scopeChanged = false;
  const unsubscribeProject = useProjectStore.subscribe((next) => {
    if (next.activeProjectId !== originProjectId) scopeChanged = true;
  });
  const unsubscribeStudio = useStudioStore.subscribe((next) => {
    if ((tryResolveProductionEpisodeId(next) ?? "episode-1") !== originEpisodeId) scopeChanged = true;
  });
  try {
    await ensureStageAssetCoversUploaded(payloads);
    if (scopeChanged || !node.isConnected) return;
    // The template stays read-only; the captured chapter exists only in this clone.
    const injections = buildStageInjections({ summaries: buildStageSummaries(state), payloads, originProjectId, originEpisodeId });
    const template = await createHttpComfyWorkflowLibraryTransport()
      .content(STAGE_TEMPLATE_REPO_ID)
      .catch(() => null);
    if (template === null || scopeChanged || !node.isConnected
      || useProjectStore.getState().activeProjectId !== originProjectId
      || (tryResolveProductionEpisodeId(useStudioStore.getState()) ?? "episode-1") !== originEpisodeId) return;
    const graph = applyStageInjections(template, injections);
    await node.executeJavaScript?.(
      buildOverviewOpenScript(graph, MAINLINE_TAB_NAME, force ? { force: true } : undefined),
    )?.catch(() => undefined);
  } finally {
    unsubscribeProject();
    unsubscribeStudio();
  }
}

export async function openShotVideoWorkflowIntoCanvas(
  node: WebviewElement,
  client: ComfyEngineClient,
  note: string | undefined,
  isActive: () => boolean,
): Promise<void> {
  const originProjectId = useProjectStore.getState().activeProjectId;
  if (!originProjectId) throw new Error("请先打开回写目标项目");
  const state = useStudioStore.getState();
  const originEpisodeId = tryResolveProductionEpisodeId(state) ?? "episode-1"; // D6:画布注入面用安全变体,不可定位走哨兵(下方 scopeChanged 守卫兜底)
  const chapterShots = state.storyboards.filter((item) => item.episodeId === originEpisodeId);
  const storyboardId = parseShotTarget(note, chapterShots);
  const shot = storyboardId ? chapterShots.find((item) => item.id === storyboardId) : undefined;
  if (!shot) {
    toast.error("找不到这面镜头");
    return;
  }
  if (shot.mediaRef?.kind !== "image" || !shot.mediaRef.path) {
    toast.error("该镜还没有关键帧");
    return;
  }
  // 1125 人审硬门:未过图片人审的单镜不开工作流(上传/开图前拦);批准后
  // 内容哈希对账防同路径换图。
  const reviewIssue = storyboardImageReviewIssues(shot)[0];
  if (reviewIssue) {
    toast.error(reviewIssue);
    return;
  }
  const chapter = state.novelChapters.find((item) => item.id === shot.episodeId);
  const chapterLabel = chapter?.title || shot.episodeId;
  const safeId = shot.id.replace(/[^A-Za-z0-9._-]+/g, "_");
  const imageName = `my-shot-h3-${safeId}.jpg`;
  const imageB64 = await readStoryboardImageB64(shot.mediaRef.path);
  if (!isActive()) throw new Error("项目已切换或画布已关闭，请重新打开单镜工作流");
  // 1125 内容对账:实读字节与批准指纹对账,不符不开工作流(不上传)
  const contentIssue = (await verifyStoryboardImageBytes(shot, imageB64))[0];
  if (contentIssue) {
    toast.error(contentIssue);
    return;
  }
  // 12-01 派发门(R5,implement.md Task 4 Step 6):与批量入口同一判据真源——
  // 缺英译先自动翻译一次落字段(翻译失败=toast 后 return),再过「张嘴+画外
  // 角色声同镜」与「英译物料缺失/过期」两判据;任一不过=不上传、不开图。
  let withEn = shot;
  try {
    withEn = await ensureShotH3DescEn(shot, defaultEnsureDeps());
  } catch (error) {
    toast.error(error instanceof Error ? error.message : String(error));
    return;
  }
  const dispatchIssues = storyboardH3DispatchIssues(withEn);
  if (dispatchIssues.length > 0) {
    toast.error(dispatchIssues[0]!);
    return;
  }
  const uploaded = await client.uploadBridgeReference(imageName, imageB64);
  if (!uploaded?.accepted) throw new Error("关键帧上传失败");
  if (!isActive() || useProjectStore.getState().activeProjectId !== originProjectId) throw new Error("项目已切换，请从当前项目重新打开单镜工作流");
  // 10-11 音频分工 R3a:逐镜音频政策派生(有角色行→full 台词烧镜内+口型,
  // 否则 ambient 音效床),替旧硬编码 "ambient";voiceMood 音色锚直通
  // storyboard.emotion(D1)。
  // 1112 recavsr-mainline 模板换血登记:会话在档配方为三采族时,画布直开吃新母体
  // (h3-single-shot-template.json=repo 主线件原样拷贝语义;1204 改名自 h3-three-stage-template);缺省/其它配方=旧模板
  // 零变。会话 store 是批量/单镜共用的配方记忆(续跑同轨),画布直开跟读。
  // 扩写开关缺省开(1209 用户令「默认打开扩写」,与批量出片同一个常量);要在画布里关就拨节点 6031。
  const sessionRecipeId = useStoryboardH3VideoSessionStore.getState().session?.recipeId;
  const isSancaiRecipe = sessionRecipeId === "my-h3-sancai-r2v" || sessionRecipeId === "my-h3-sancai-i2v";
  const workflow = isSancaiRecipe
    ? buildShotH3ThreeStageWorkflow({ shot: withEn, chapterId: shot.episodeId, chapterLabel, policy: dialogueAudioPolicy(withEn.lines), voiceMood: shot.emotion, imageName, originProjectId, r2v: sessionRecipeId !== "my-h3-sancai-i2v", promptExtend: H3_PROMPT_EXTEND_DEFAULT })
    : buildShotH3Workflow({ shot: withEn, chapterId: shot.episodeId, chapterLabel, policy: dialogueAudioPolicy(withEn.lines), voiceMood: shot.emotion, imageName, originProjectId });
  // 09-14 通用化(零文件):单镜视频=组装器现装直开,不再写 分镜/3_单镜视频
  await node.executeJavaScript?.(buildOverviewOpenScript(workflow.ui, `${workflow.name}.json`, { force: true }));
  toast.success(`已打开 ${String(workflow.name.match(/S\d+$/)?.[0] || `S${String(shot.index).padStart(2, "0")}`)} 单镜视频工作流`);
}

/**
 * 1217(1216 收尾档 §10 T3):单镜「进入图工作流」的宿主半边。
 * 批6(c79cdc56f)把 React Flow 图片画布换壳成 ComfyUI 后,`assetImageWorkflowContext`
 * 只设不读——该入口切到画布阶段,画布却只显示自恢复的「分镜工作流」,没有回写节点,
 * 甲-5 后半在指定入口上到不了。现在:按项目工作流绑定(设置→图片工作流)取图生图/文生图
 * 模板,未绑定回落道劫正典 qi21 两件(1117 裁定);模板原样打开,再追加一个「漫影 成图回写」
 * 节点并预填本镜(shot_target)与项目(meta.originProjectId),images 自动接到成图落点的输出口
 * (1231),经单实例打开协议进画布。
 * 模板文件只读:节点是拼在内存图上的,不写库。
 */
export const SHOT_IMAGE_WORKFLOW_FALLBACK = {
  i2i: "1_图片/QwenImage2.1/2_图生图/qi21-道劫-i2i.json",
  t2i: "1_图片/QwenImage2.1/1_文生图/qi21-道劫-t2i.json",
} as const;

/** 取本镜图片工作流的库内路径(带 repo: 前缀);绑定值为空/非串时回落正典两件。 */
export function shotImageWorkflowRepoId(
  hasImage: boolean,
  bindings?: { i2iWorkflowId?: string | null; t2iWorkflowId?: string | null } | null,
): string {
  const bound = hasImage ? bindings?.i2iWorkflowId : bindings?.t2iWorkflowId;
  const path = typeof bound === "string" && bound.trim()
    ? bound.trim()
    : SHOT_IMAGE_WORKFLOW_FALLBACK[hasImage ? "i2i" : "t2i"];
  return path.startsWith("repo:") ? path : `repo:${path}`;
}

/** ComfyUI 工作流 JSON 的一条连线:[编号, 源节点, 源输出口, 目标节点, 目标输入口, 类型]。 */
type WorkflowLink = [number, number, number, number, number, string];

/**
 * 模板里成图落点(SaveImage,其次 PreviewImage)的 images 输入所连的源——与存盘的成图同一个
 * 输出口,图生图模板多路出图时接的口因此恒与 SaveImage 一致(1231)。落点不在册、它的 images
 * 没连线、或那条连线指向的输出口不在册,回 null(回写节点留空,由调用方提示)。
 */
function findSavedImageSource(
  nodes: Array<Record<string, unknown>>,
  links: WorkflowLink[],
): { nodeId: number; slot: number; output: Record<string, unknown> } | null {
  const outputOf = (nodeId: number, slot: number): Record<string, unknown> | undefined => {
    const outputs = nodes.find((n) => Number(n?.id) === nodeId)?.outputs;
    return Array.isArray(outputs) ? (outputs as Array<Record<string, unknown>>)[slot] : undefined;
  };
  for (const sinkType of ["SaveImage", "PreviewImage"]) {
    for (const sink of nodes.filter((n) => n?.type === sinkType)) {
      const inputs = Array.isArray(sink.inputs) ? sink.inputs as Array<Record<string, unknown>> : [];
      const linkId = inputs.find((slot) => slot?.name === "images")?.link;
      if (linkId == null) continue;
      const row = links.find((link) => Number(link?.[0]) === Number(linkId));
      const output = row ? outputOf(Number(row[1]), Number(row[2])) : undefined;
      if (!row || !output) continue;
      return { nodeId: Number(row[1]), slot: Number(row[2]), output };
    }
  }
  return null;
}

/**
 * 在图片工作流图上追加「漫影 成图回写」节点(shot_target=本镜、meta=本项目的 originProjectId),
 * 并把它的 images 输入接到成图落点(SaveImage/PreviewImage)的同一个输出口(1231)。
 * 纯函数:深拷贝模板,原件不动;新节点 id/order/last_node_id 自增,放在模板最右侧节点右侧。
 * widgets_values 顺序=INPUT_TYPES 的挂件序(shot_target / prompt / meta;images 是连线输入)。
 * imagesLinked=false 表示模板里找不到可用的出图口:回写节点照常追加但 images 留空,调用方负责提示。
 */
export function withShotWritebackNode(
  template: string | Record<string, unknown>,
  input: { shotId: string; projectId: string; prompt?: string },
): { graph: Record<string, unknown>; imagesLinked: boolean } {
  // 库内容给出的是 JSON 串(transport.content 回 string);对象形态供直调与单测
  const parsed = typeof template === "string" ? JSON.parse(template) as Record<string, unknown> : template;
  const graph = structuredClone(parsed) as Record<string, unknown> & {
    nodes?: Array<Record<string, unknown>>;
    last_node_id?: number;
    last_link_id?: number;
  };
  const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  const numericIds = nodes.map((n) => Number(n?.id)).filter((n) => Number.isFinite(n));
  const maxId = numericIds.length > 0 ? Math.max(...numericIds) : 0;
  const maxX = nodes.reduce((m, n) => {
    const pos = Array.isArray(n?.pos) ? Number((n.pos as unknown[])[0]) : 0;
    const size = Array.isArray(n?.size) ? Number((n.size as unknown[])[0]) : 0;
    return Math.max(m, (Number.isFinite(pos) ? pos : 0) + (Number.isFinite(size) ? size : 0));
  }, 0);
  const lastOrder = nodes.reduce((m, n) => Math.max(m, Number(n?.order) || 0), 0);
  const imagesInput: { name: string; type: string; link: number | null } = { name: "images", type: "IMAGE", link: null };
  nodes.push({
    id: maxId + 1,
    type: "MyGenerated",
    pos: [maxX + 80, 260],
    size: [400, 200],
    flags: {},
    order: lastOrder + 1,
    mode: 0,
    inputs: [imagesInput],
    outputs: [],
    properties: { "Node name for S&R": "MyGenerated" },
    widgets_values: [input.shotId, input.prompt ?? "", JSON.stringify({ originProjectId: input.projectId })],
  });
  graph.nodes = nodes;
  graph.last_node_id = Math.max(Number(graph.last_node_id) || 0, maxId + 1);
  if (!Number.isFinite(Number(graph.last_link_id))) graph.last_link_id = 0;
  const links = Array.isArray(graph.links) ? graph.links as WorkflowLink[] : [];
  const source = findSavedImageSource(nodes, links);
  let imagesLinked = false;
  if (source) {
    // 连线号取图内最大号+1:模板的 last_link_id 落后于实况(或缺失)时不与既有连线撞号
    const linkId = Math.max(Number(graph.last_link_id) || 0, ...links.map((link) => Number(link?.[0]) || 0)) + 1;
    links.push([linkId, source.nodeId, source.slot, maxId + 1, 0, "IMAGE"]);
    graph.links = links;
    graph.last_link_id = linkId;
    source.output.links = [...(Array.isArray(source.output.links) ? source.output.links as number[] : []), linkId];
    imagesInput.link = linkId;
    imagesLinked = true;
  }
  return { graph, imagesLinked };
}

/** 打开本镜图片工作流(「进入图工作流」):按绑定/正典取模板 + 追加回写节点 → 单实例打开。 */
export async function openShotImageWorkflowIntoCanvas(
  node: WebviewElement,
  note: string | undefined,
  isActive: () => boolean,
): Promise<void> {
  const projectId = useProjectStore.getState().activeProjectId;
  if (!projectId) throw new Error("请先打开回写目标项目");
  const state = useStudioStore.getState();
  const episodeId = tryResolveProductionEpisodeId(state) ?? "episode-1"; // D6:画布注入面用安全变体
  const chapterShots = state.storyboards.filter((item) => item.episodeId === episodeId);
  const shotId = parseShotTarget(note, chapterShots);
  const shot = shotId ? chapterShots.find((item) => item.id === shotId) : undefined;
  if (!shot) {
    toast.error("找不到这面镜头");
    return;
  }
  const hasImage = shot.mediaRef?.kind === "image" && Boolean(shot.mediaRef.path);
  const repoId = shotImageWorkflowRepoId(hasImage, useWorkflowBindingsStore.getState());
  const template = await createHttpComfyWorkflowLibraryTransport().content(repoId).catch(() => null);
  if (template === null) {
    toast.error(`打不开图片工作流:${repoId.replace(/^repo:/, "")}`);
    return;
  }
  if (!isActive() || useProjectStore.getState().activeProjectId !== projectId) {
    throw new Error("项目已切换,请从当前项目重新打开单镜工作流");
  }
  const { graph, imagesLinked } = withShotWritebackNode(template, {
    shotId: shot.id,
    projectId,
    prompt: shot.prompt ?? "",
  });
  await node.executeJavaScript?.(buildOverviewOpenScript(graph, repoId.replace(/^repo:/, ""), {
    force: true,
    preferIncomingGraph: true,
  }));
  toast.success(`已打开${hasImage ? "图生图" : "文生图"}工作流 · ${shot.id}`);
  // 模板里没有可用的出图口(自定义模板没有存盘/预览节点,或其 images 没连线):照常打开,提示手接,不静默留空
  if (!imagesLinked) toast.warning("回写节点没接上出图，请手动连到出图节点");
}
