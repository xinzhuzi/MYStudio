// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

/**
 * 分镜流程链载荷与模板注入契约(09-11 旧画布迁移 → 09-14 零文件通用化 →
 * 09-15 零实体裁定):主线六环节(剧本→导演规划→分镜表→分镜面板→
 * 单镜视频生产→后期制作),衍生资产是剧本的分支(上游=剧本、无下游;
 * 1128 起),拓扑真源=模板连线(与 PRODUCTION_FLOW_EDGES 逐条一致),
 * 真源件=仓库通用模板 0_分镜/分镜工作流.json
 * (恒 7 环节锚点,repo: 只读)。本文件只产「环节摘要+富内容载荷+注入块」,
 * 画布侧打开时对模板克隆注入,引擎 userdata 恒零分镜文件——旧「整图构建器
 * 落库」形态(buildStoryboardPipelineWorkflow/总览图生成器)已随零实体裁定
 * 退役删除。环节语义真源=workflow-node-model 族(node-builders 的
 * label/status/metrics 降档映射,见任务 research)。
 */

import { shotPreviewName, shotPreviewVersion } from "./storyboard-overview-comfy";
import { parseStoryboardTable } from "@/lib/studio/storyboard-table";
import { storyboardImageHumanApproved } from "@/lib/studio/storyboard-image-review-gate";
// 1201 第三期 T3:三型「存盘原文」解析单源(载荷 docText;与 App 编辑器预填同一函数)
import { resolveDocumentEpisodeId, resolveWorkflowNodeDocumentText } from "@/lib/studio/workflow-node-document-text";
import { buildStudioFlowData, type StudioFlowData } from "@/lib/studio/studio-flow-data";
import type { StoryboardItem } from "@/types/studio";
import type { useStudioStore } from "@/stores/studio/studio-store";

/** 环节 key 与旧画布 ProductionFlowNodeId 一一对应(真源 schema) */
export type PipelineStageKey =
  | "script"
  | "scriptPlan"
  | "assets"
  | "storyboardTable"
  | "storyboard"
  | "remotionProduction"
  | "workbench";

export interface PipelineStageSummary {
  key: PipelineStageKey;
  title: string;
  summary: string;
  status: string;
}

/**
 * 环节节点富内容载荷 v2(09-12 stage-node-content-parity 用户终裁:内容一定
 * 要做好,像之前的 flow 画布一样——**全量内容**,非概览卡):正文完整换行展示
 * (仅 60 行画布物理上限+尾行指路)、分镜 tiles 带缩略图名、分镜表成表行、
 * 逐镜带视频/配音双状态、资产分组、轨道全列。写进 properties.myStage,
 * 引擎侧 manying.js 的 my.stage.render 自绘消费(照 MyShot 先例,
 * 不进 widgets_values=序列化契约稳定)。
 */
export interface StageLiveSignals {
  imageBatchRunning?: boolean;
  h3VideoBatchRunning?: boolean;
  audioRefDrive?: boolean;
  /** 1207 提示词扩写开关(单镜 H3 出片前先过 Gemma4 扩写器):宿主持有,缺省开(1209 用户令「默认打开扩写」) */
  promptExtend?: boolean;
}

export interface StageNodePayload extends StageLiveSignals {
  key: PipelineStageKey;
  title: string;
  description: string;
  status: "ready" | "pending" | "empty" | "warning";
  statusText: string;
  metrics: string[];
  previewTitle?: string;
  /** 正文行(生成器已按节点宽换行;≤60 行,超限尾行指路阶段面板) */
  previewLines?: string[];
  /** 1201 第三期 T3(U-P8 补充裁定:从载荷带原文,不照抄重排版):可写文档三型
   *  (script/scriptPlan/storyboardTable)的 App 存盘原文,逐字不重排;画布内编辑浮层
   *  的预填取它(previewLines 是归一化重排版,不能当原文)。两路构建器都必须带;恒为
   *  字符串(无原文=空串;老载荷缺此键=编辑器走原入口兜底)。 */
  docText?: string;
  /** 分镜 tiles(全量;preview=引擎 input 缩略图名 my-shot-*.jpg) */
  tiles?: {
    /** 分镜 id(磁贴行点击 data-shot-id 用,引擎 storyboard-panel 读
     * tile.id;两路构建器都必须带——1125 修复:生产映射丢此字段致行点击哑) */
    id?: string;
    index: number; title: string; preview?: string;
    /** 分镜图版本戳(1201:引擎 storyboard-panel 给 <img> 拼 &v= 破同名文件缓存) */
    previewVersion?: string;
    /** 1201 第三期 T2(U-P6①):图片人审硬门结论位——磁贴独立人审角标的数据源;与
     *  5s 快照 shots[].humanApproved 同源现算(storyboardImageHumanApproved)。两路
     *  构建器都必须带(F8:漏生产路径=主路径角标恒不亮) */
    humanApproved?: boolean;
    hasImage: boolean; hasVideo: boolean; lines?: string; state?: string;
  }[];
  /** 分镜表行(照老画布表格预览全字段;解析自 storyboardTable 正文) */
  tableRows?: {
    index: number; scene: string; title: string; duration: number; shotSize: string;
    cameraMove: string; action: string; lines: string; sound: string; assets: string;
  }[];
  /** 逐镜队列(全量;视频/配音双状态照老画布 remotionShots) */
  shots?: {
    index: number; label: string;
    /** 分镜 id(单镜 H3 直达钮 data-h3-shot 用,引擎 shot-production 读
     * shot.id;两路构建器都必须带——1121 修复:生产映射曾丢此字段致 H3 钮恒缺) */
    id?: string;
    videoReady: boolean; imageReady: boolean; ttsReady: boolean; sfxReady: boolean;
    revision: number;
    /** 队列实时态(渲染层注入;running 带 progress 0~1,failed/blocked/queued) */
    status?: string;
    progress?: number;
  }[];
  /** 资产分组(照老画布资产预览:角色/场景/道具名全列) */
  assetGroups?: { characters: string[]; scenes: string[]; props: string[] };
  tracks?: { name: string; state: string; count: number; duration: number; mediaCount: number; videoCount?: number }[];
  finalExport?: boolean;
  /** 环节动作(09-12 功能完备:老画布节点按钮回流;paid=付费云端金色;
   * noteKey=动作携带参数,引擎侧 data-note 过桥=宿主 note(如 h3-start 的 tier)) */
  actions?: {
    kind: string; label: string; paid?: boolean; disabled?: boolean; noteKey?: string;
    more?: boolean; stop?: boolean; replaces?: string; group?: string; toggle?: string; title?: string;
  }[];
  /** 参与技能名(老画布 skills 徽标,09-12 v4 全量补全;组件层映射器喂入) */
  skills?: string[];
  /** 技能详情(09-13 用户裁定:技能胶囊可点开详情;与 skills 下标对齐) */
  skillDetails?: { name: string; source?: string; summary?: string[] }[];
  /** 进度对(09-13 用户裁定:要做多少/已做多少;total 缺省=纯计数) */
  progress?: { label: string; done: number; total?: number }[];
  /** 资产卡(老画布 assetGroups 卡片平铺;cover=本地路径,保鲜链上传后换引擎 input 文件名) */
  assets?: { name: string; typeLabel: string; views: number; cover?: string; state?: string }[];
  /** 渲染器降级链标签(如 "remotion → ffmpeg")与硬件并发槽 */
  rendererLabel?: string;
  concurrency?: number;
  /** C23 平台开关(第四期 P2):并入版后期制作工作台在本机是否开放——按「已验平台 ×
   *  已验引擎态」给值(见 isWorkbenchVerifiedCell);false/缺席=节点显示「本机暂未开放」
   *  且「打开工作台」不可点。只落在 workbench 环节。 */
  workbenchAvailable?: boolean;
}


const STATUS_TEXT: Record<StageNodePayload["status"], string> = {
  ready: "已完成",
  pending: "进行中",
  empty: "未开始",
  warning: "有失败",
};

/** 全文→md 段落结构(09-13 用户裁定:正文展示完全,禁再截断):
 * 源行=独立段落(空行分隔),markdown-it 按节点宽自然回流——不再 50 字
 * 硬切(那会把一行拆成碎行、把不同行黏成墙),不再 60 行截断(滚动区
 * 就是为此而生)。输出仍是行数组契约,空串=段间空行。 */
function wrapFullText(text: string): string[] {
  const paragraphs = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const out: string[] = [];
  paragraphs.forEach((line, i) => {
    if (i > 0) out.push("");
    out.push(line);
  });
  return out.length > 0 ? out : ["暂无内容"];
}

// ── 1120 分镜面板退役迁引擎:三型节点批量动作族(载荷 actions 单源)──────
// 回落构建器(buildStageNodePayload)与组件层生产映射器(stage-payload-map
// 的 mapProductionFlowNodesToStagePayloads)共用同一族,禁两处漂移——
// 1121 修复:生产路径此前只透传老画布 node.actions,storyboard 模型
// actions=[] / workbench 模型无 actions / remotionProduction 模型动作是
// 老画布派发 kind enqueue-remotion-shots(桥 ALLOWED_KINDS 与宿主 handlers
// 均无消费方),六钮+H3 全家+重建轨道在生产路径全缺席=面板退役后断链。
/** 分镜面板型:批量生图全家(generate-images 保留首位;stop 常驻,宿主侧
 * 幂等——非运行态点击仅 toast);生成类 disabled 语义随分镜数。 */
export function storyboardPanelStageActions(shotsTotal: number): NonNullable<StageNodePayload["actions"]> {
  return [
    { kind: "generate-images", label: "一键生图", disabled: shotsTotal === 0 },
    { kind: "generate-images-force", label: "重出全部画面", paid: true, disabled: shotsTotal === 0, more: true },
    { kind: "generate-images-stop", label: "停止生图", stop: true, replaces: "generate-images" },
    { kind: "auto-bind-assets", label: "自动绑定素材", disabled: shotsTotal === 0, more: true },
    { kind: "chapter-pipeline-start", label: "章流水线", more: true },
    { kind: "daoyan-import", label: "导入导演台视频", more: true },
  ];
}

/** 单镜生产型:通道A generate-videos(章自动视频草稿)+通道B H3 出片全家
 * (双档直选防误触:档位标签自含时长说明,选档即确认;noteKey=tier 过桥)
 * +孤儿导入/存量回流(原面板孤儿双择拆为独立动作保语义)。 */
export function remotionProductionStageActions(
  shotsTotal: number,
  allVideos: boolean,
): NonNullable<StageNodePayload["actions"]> {
  return [
    {
      kind: "generate-videos",
      label: allVideos ? "分镜视频已完成" : "生成视频草稿",
      disabled: shotsTotal === 0 || allVideos,
      more: true,
      title: "走另一条路,完成后要确认",
    },
    { kind: "h3-start", label: "出片 · 草稿(480P)", noteKey: "480p", disabled: shotsTotal === 0, group: "出片" },
    { kind: "h3-start", label: "出片 · 正式(960P)", noteKey: "960p", disabled: shotsTotal === 0, group: "出片" },
    { kind: "h3-stop", label: "停止出片", stop: true, replaces: "h3-start" },
    { kind: "h3-import-orphans", label: "导入已出的 H3 视频", disabled: shotsTotal === 0, more: true, title: "扫盘找还没挂到分镜上的 H3 视频,挂为候选" },
    { kind: "h3-archive-backfill", label: "把媒体库里的 H3 视频挂回分镜", more: true },
    { kind: "open-final-video", label: "预看成片" },
    { kind: "set-h3-audio-ref-drive", label: "出视频时自动带配音", toggle: "audioRefDrive", more: true },
    { kind: "set-h3-prompt-extend", label: "出视频前扩写提示词", toggle: "promptExtend", more: true, title: "每镜提示词先交扩写器改写再出片:画面描述改成英文、台词原样保留(旁白行不进提示词,照旧走外部配音),每镜多等约三到五分钟;超过 15 秒的镜头走分段线,改成出片前整镜扩写一次,多等约三到八分钟" },
  ];
}

/** 工作台型:重建视频轨道(老画布 rebuild-workbench-tracks 同款回流)。 */
export function workbenchStageActions(): NonNullable<StageNodePayload["actions"]> {
  return [{ kind: "rebuild-workbench-tracks", label: "重建视频轨道(旧工作台)", more: true }];
}

// ── 第四期 P2:C23 平台开关(并入版后期制作工作台)─────────────────────────
/** 「已验平台 × 已验引擎态」的一格:platform 取运行平台名(darwin/win32/…),
 *  engine=本机托管引擎(local)或远端引擎接管(remote,见 resolveEngineBase)。 */
export interface WorkbenchPlatformCell {
  platform: string;
  engine: "local" | "remote";
}

/** 已验格登记表——装机默认只有验过的格为真。P6 真机验收之前为空:Mac·本机引擎
 *  (darwin:local)验过即登记;Windows(win32)与远端引擎态(*:remote)在 C23 清单验过
 *  之前恒不开放。P2–P4 自验阶段不靠本表:用节点侧显式调试开关(节点包
 *  web/workbench-loader.js 的 localStorage 键,缺省关)在本机放开,该开关不进装机默认值。 */
export const WORKBENCH_VERIFIED_CELLS: ReadonlySet<string> = new Set<string>();

function workbenchCellKey(cell: WorkbenchPlatformCell): string {
  const platform = String(cell.platform ?? "").trim().toLowerCase();
  const engine = cell.engine === "remote" ? "remote" : "local";
  return `${platform}:${engine}`;
}

/** 该格是否已验开放:只认登记表(缺省=上方常量);平台格缺席/平台名空=false */
export function isWorkbenchVerifiedCell(
  cell: WorkbenchPlatformCell | undefined,
  verified: ReadonlySet<string> = WORKBENCH_VERIFIED_CELLS,
): boolean {
  if (!cell || typeof cell.platform !== "string" || !cell.platform.trim()) return false;
  return verified.has(workbenchCellKey(cell));
}

/** 宿主载荷 workbenchAvailable 的取值:平台格缺席(调用方没传)=false */
export function resolveWorkbenchAvailability(cell: WorkbenchPlatformCell | undefined): boolean {
  return isWorkbenchVerifiedCell(cell);
}

/**
 * 组装七环节富内容载荷 v2(内容语义照 workflow-node-model-node-builders
 * 全量对齐,数据源=buildStudioFlowData+分镜表 lib 解析器)。
 */
export function buildStageNodePayload(input: {
  novelChapters: { id: string }[];
  scriptPlans: unknown[];
  entityExtractions: unknown[];
  storyboards: StoryboardItem[];
  flowData: StudioFlowData;
  /** 三型存盘原文(1201 第三期 T3;由 buildStageNodePayloadFromState 经解析单源算出传入) */
  docText?: { script?: string; scriptPlan?: string; storyboardTable?: string };
}, options?: { workbenchCell?: WorkbenchPlatformCell; liveSignals?: StageLiveSignals }): StageNodePayload[] {
  const shots = input.storyboards.slice().sort((a, b) => a.index - b.index);
  const images = shots.filter((item) => item.mediaRef?.kind === "image" && item.mediaRef.path).length;
  const videos = shots.filter((item) => item.mediaRef?.kind === "video" && item.mediaRef.path).length;
  const scriptChars = input.flowData.script.replace(/\s/g, "").length;
  const hasScript = input.novelChapters.length > 0 || scriptChars > 0;
  const planText = input.flowData.scriptPlan.trim();
  const tableText = input.flowData.storyboardTable.trim();
  const tableRows = tableText ? parseStoryboardTable(tableText, "preview").rows : [];
  const allImages = shots.length > 0 && images >= shots.length;
  const someImages = images > 0;
  const allVideos = shots.length > 0 && videos >= shots.length;
  const someVideos = videos > 0;
  const assetNames = (type: "character" | "scene" | "prop") =>
    input.flowData.assets.filter((asset) => asset.type === type).map((asset) => asset.name);

  const payload = (
    key: PipelineStageKey,
    title: string,
    description: string,
    status: StageNodePayload["status"],
    metrics: string[],
    extra: Partial<StageNodePayload> = {},
  ): StageNodePayload => ({
    key, title, description, status, statusText: STATUS_TEXT[status], metrics, ...extra,
  });

  return [
    payload("script", "剧本", "章节剧本与正文台词输入。", hasScript ? "ready" : "empty",
      scriptChars ? [`${scriptChars} 字`] : [],
      {
        previewTitle: "剧本内容",
        previewLines: wrapFullText(input.flowData.script || "暂无剧本内容"),
        docText: input.docText?.script ?? "",
      }),
    payload("scriptPlan", "导演规划", "场次、节奏、镜头策略和声音方向。", input.scriptPlans.length ? "ready" : "empty",
      input.scriptPlans.length ? [`${input.scriptPlans.length} 份规划`] : ["待运行导演规划"],
      {
        previewTitle: "导演规划",
        previewLines: wrapFullText(planText || "暂无导演规划"),
        docText: input.docText?.scriptPlan ?? "",
        actions: [{
          kind: "generate-director-plan",
          label: input.scriptPlans.length ? "重新生成导演规划" : "生成导演规划",
          paid: true,
          disabled: !hasScript,
        }],
      }),
    payload("assets", "衍生资产", "从剧本抽取角色、场景、道具,并作为分镜画面引用。",
      input.entityExtractions.length ? "ready" : "empty",
      [
        `角色 ${assetNames("character").length}`,
        `场景 ${assetNames("scene").length}`,
        `道具 ${assetNames("prop").length}`,
      ],
      {
        previewTitle: "剧本资产",
        assetGroups: { characters: assetNames("character"), scenes: assetNames("scene"), props: assetNames("prop") },
        actions: [{
          kind: "extract-assets",
          label: assetNames("character").length ? "重新抽取资产" : "抽取资产",
          disabled: !input.flowData.script,
        }],
      }),
    payload("storyboardTable", "分镜表", "按导演规划拆出镜头表。",
      shots.length || tableRows.length ? "ready" : "empty",
      tableRows.length ? [`${tableRows.length} 行分镜表`] : shots.length ? [`${shots.length} 个分镜`] : ["待生成分镜表"],
      {
        previewTitle: "分镜表",
        progress: [{ label: "分镜", done: tableRows.length }],
        tableRows: tableRows.length
          ? tableRows.map((row) => ({
              index: row.index,
              scene: row.scene || "—",
              title: row.description || `分镜 ${row.index}`,
              duration: row.duration,
              shotSize: row.shotSize || "",
              cameraMove: row.cameraMove || "",
              action: row.action || "",
              lines: row.lines || "",
              sound: row.sound || "",
              assets: row.associateAssetsNames.join("·"),
            }))
          : undefined,
        previewLines: tableRows.length ? undefined : wrapFullText(tableText || "暂无分镜表"),
        docText: input.docText?.storyboardTable ?? "",
        actions: [{
          kind: "generate-storyboard-table",
          label: tableRows.length ? "重新生成分镜表" : "生成分镜表",
          paid: true,
          disabled: !input.scriptPlans.length,
        }],
      }),
    payload("storyboard", "分镜面板", "分镜图、台词、配音与视频节点绑定。",
      allImages ? "ready" : someImages ? "pending" : "empty",
      shots.length ? [`${shots.length} 个分镜`, `${images} 个画面`, `${videos} 个视频`] : ["待生成分镜"],
      {
        previewTitle: "分镜概览",
        ...(typeof options?.liveSignals?.imageBatchRunning === "boolean"
          ? { imageBatchRunning: options.liveSignals.imageBatchRunning } : {}),
        progress: shots.length
          ? [
              { label: "已出图", done: images, total: shots.length },
              { label: "已出片", done: videos, total: shots.length },
            ]
          : undefined,
        // 1120 分镜面板退役迁引擎:面板批量动作全量收编为节点按钮(动作族
        // 单源=storyboardPanelStageActions,生产映射器共用同族)
        actions: storyboardPanelStageActions(shots.length),
        tiles: shots.map((item) => ({
          index: item.index,
          // 1125 修复:补 id(引擎 storyboard-panel 磁贴行点击读 tile.id,
          // 与生产映射器同补,两路构建器都必须带)
          id: item.id,
          // 09-14 用户裁定:磁贴只放标号——描述不铺字(悬停 tooltip 走 lines)
          title: `S${String(item.index).padStart(2, "0")}`,
          preview: shotPreviewName(item),
          // 1201:版本戳随载荷(与生产映射器同补,两路构建器同口径)
          ...(shotPreviewVersion(item) ? { previewVersion: shotPreviewVersion(item) } : {}),
          // 1201 第三期 T2:人审结论位(与生产映射器同补,两路构建器同口径)
          humanApproved: storyboardImageHumanApproved(item),
          hasImage: item.mediaRef?.kind === "image" && Boolean(item.mediaRef.path),
          hasVideo: item.mediaRef?.kind === "video" && Boolean(item.mediaRef.path),
          lines: item.lines || "",
        })),
      }),
    payload("remotionProduction", "单镜视频生产",
      "给本章每个分镜各出一条视频,带配音和音效。",
      allVideos ? "ready" : someVideos ? "pending" : "empty",
      shots.length
        ? [`${videos}/${shots.length} 个分镜视频`, `${shots.filter((item) => item.ttsJob?.status === "completed").length} 镜已配音`]
        : ["等待分镜面板提供分镜"],
      {
        previewTitle: "逐镜队列",
        ...(typeof options?.liveSignals?.h3VideoBatchRunning === "boolean"
          ? { h3VideoBatchRunning: options.liveSignals.h3VideoBatchRunning } : {}),
        ...(typeof options?.liveSignals?.audioRefDrive === "boolean"
          ? { audioRefDrive: options.liveSignals.audioRefDrive } : {}),
        ...(typeof options?.liveSignals?.promptExtend === "boolean"
          ? { promptExtend: options.liveSignals.promptExtend } : {}),
        progress: shots.length
          ? [
              { label: "视频", done: videos, total: shots.length },
              { label: "配音", done: shots.filter((item) => item.ttsJob?.status === "completed").length, total: shots.length },
            ]
          : undefined,
        // 通道A generate-videos(章自动视频草稿)保留;通道B H3 出片全家
        // (动作族单源=remotionProductionStageActions,生产映射器共用同族)
        actions: remotionProductionStageActions(shots.length, allVideos),
        shots: shots.map((item) => ({
          index: item.index,
          id: item.id,
          label: item.videoDesc || item.prompt || `分镜 ${item.index}`,
          videoReady: item.mediaRef?.kind === "video" && Boolean(item.mediaRef.path),
          imageReady: item.mediaRef?.kind === "image" && Boolean(item.mediaRef.path),
          ttsReady: item.ttsJob?.status === "completed",
          sfxReady: (item.shotAudioBindings ?? []).some((binding) => binding.role === "sfx"),
          revision: Math.max(1, item.outputVersion ?? 1),
        })),
      }),
    payload("workbench", "后期制作", "摆本章的镜头、配音、字幕和音乐,导出章节成片;也可改用 Remotion Studio。",
      input.flowData.workbench.finalExportPath || allVideos ? "ready" : someVideos || input.flowData.workbench.tracks.length ? "pending" : "empty",
      [
        `${videos}/${shots.length} 个分镜已就绪`,
        input.flowData.workbench.finalExportPath ? "已导出章节成片" : "章节成片还没出",
      ],
      {
        previewTitle: "后期制作",
        progress: input.flowData.workbench.tracks.length
          ? [{ label: "轨道完成", done: input.flowData.workbench.tracks.filter((track) => track.state === "ready").length, total: input.flowData.workbench.tracks.length }]
          : undefined,
        finalExport: Boolean(input.flowData.workbench.finalExportPath),
        actions: workbenchStageActions(),
        // C23 平台开关:调用方没传平台格=false(节点显示「本机暂未开放」)
        workbenchAvailable: resolveWorkbenchAvailability(options?.workbenchCell),
        tracks: input.flowData.workbench.tracks.map((track) => ({
          name: track.prompt || track.id,
          state: String(track.state),
          count: track.storyboardIds.length,
          duration: Math.round(track.duration || 0),
          mediaCount: track.medias.length,
        })),
      }),
  ];
}

type StudioSnapshot = ReturnType<typeof useStudioStore.getState>;

/** 从 store 快照一步组装七环节富载荷(autoOpen 注入与保鲜链上传共用入口)。 */
export function buildStageNodePayloadFromState(
  state: StudioSnapshot,
  options?: { liveSignals?: StageLiveSignals },
): StageNodePayload[] {
  // 防御缺省:测试 store mock/局部快照可能缺字段(09-12 实弹教训:缺字段在
  // 调用方 try/catch 里被静默吞→autoOpen 少注入;?? [] 让降级可见可控)
  // 1201 第三期 T3:三型存盘原文(解析单源;章定位不了=空串,不拿别章草稿冒充)
  const docEpisodeId = resolveDocumentEpisodeId(state);
  const inChapter = <T extends { episodeId?: string }>(item: T) => !docEpisodeId || item.episodeId === docEpisodeId;
  const flowData = buildStudioFlowData({
    agentWorkData: state.agentWorkData ?? [],
    entityExtractions: state.entityExtractions ?? [],
    scriptPlans: state.scriptPlans ?? [],
    storyboards: state.storyboards ?? [],
    productionTracks: state.productionTracks ?? [],
    videoCandidates: state.videoCandidates ?? [],
    // 1215(乙-1 F2):画布载荷里的正文预览与资产/制作轨同章限定,与下方 docText 同一章身份
    ...(docEpisodeId ? { episodeId: docEpisodeId } : {}),
  });
  return buildStageNodePayload({
    novelChapters: state.novelChapters,
    // 1215(乙-1 F2):「N 份规划 / 已提取 N 批」也按同一章算(此前把别章的也算进来)
    scriptPlans: (state.scriptPlans ?? []).filter(inChapter),
    entityExtractions: (state.entityExtractions ?? []).filter(inChapter),
    storyboards: state.storyboards,
    flowData,
    docText: {
      script: resolveWorkflowNodeDocumentText(state, "script", docEpisodeId),
      scriptPlan: resolveWorkflowNodeDocumentText(state, "scriptPlan", docEpisodeId),
      storyboardTable: resolveWorkflowNodeDocumentText(state, "storyboardTable", docEpisodeId),
    },
  }, options);
}

/** 主线顺序+分支位(照旧画布 mainline;assets 分支与导演规划同排) */
const MAINLINE: PipelineStageKey[] = [
  "script",
  "scriptPlan",
  "storyboardTable",
  "storyboard",
  "remotionProduction",
  "workbench",
];

/** 组装环节摘要(大白话;判定语义照 node-builders 的 status 降档) */
export function buildStageSummaries(input: {
  novelChapters: { id: string }[];
  scriptPlans: unknown[];
  entityExtractions: unknown[];
  storyboards: StoryboardItem[];
  productionTracks: unknown[];
}): PipelineStageSummary[] {
  const shots = input.storyboards;
  const images = shots.filter((item) => item.mediaRef?.kind === "image" && item.mediaRef.path).length;
  const videos = shots.filter((item) => item.mediaRef?.kind === "video" && item.mediaRef.path).length;
  const stage = (
    key: PipelineStageKey,
    title: string,
    summary: string,
    done: boolean,
    started: boolean,
  ): PipelineStageSummary => ({
    key,
    title,
    summary,
    status: done ? "已完成" : started ? "进行中" : "未开始",
  });
  return [
    stage("script", "剧本", input.novelChapters.length
      ? `已导入 ${input.novelChapters.length} 章原文`
      : "还没有导入小说原文", input.novelChapters.length > 0, false),
    stage("scriptPlan", "导演规划", input.scriptPlans.length
      ? `${input.scriptPlans.length} 份导演规划`
      : "待运行导演规划", input.scriptPlans.length > 0, false),
    stage("assets", "衍生资产", input.entityExtractions.length
      ? `已提取 ${input.entityExtractions.length} 批(角色/场景/道具)`
      : "待提取剧本资产", input.entityExtractions.length > 0, false),
    stage("storyboardTable", "分镜表", shots.length
      ? `${shots.length} 个分镜`
      : "待生成分镜表", shots.length > 0, false),
    stage("storyboard", "分镜面板", shots.length
      ? `${shots.length} 个分镜 · ${images} 张画面已生成`
      : "待生成分镜", shots.length > 0 && images >= shots.length, images > 0),
    stage("remotionProduction", "单镜视频生产", shots.length
      ? `${videos}/${shots.length} 个分镜已有视频`
      : "等待分镜面板提供分镜", videos >= shots.length && shots.length > 0, videos > 0),
    stage("workbench", "后期制作", input.productionTracks.length
      ? `${input.productionTracks.length} 条制作轨`
      : "等待单镜视频就绪", videos >= shots.length && shots.length > 0, videos > 0),
  ];
}

// ── 09-14 通用化:零文件形态的模板注入契约(引擎 userdata 恒零漫影)────────
// 通用模板真源=仓库 workflows/0_分镜/分镜工作流.json(repo: id 只读);
// 打开=克隆模板+按当前章数据注入环节节点(widgets+myStage 载荷),
// 镜内容全载荷渲染,不生成任何按镜实体节点/文件。
export const STAGE_TEMPLATE_REPO_ID = "repo:0_分镜/分镜工作流.json";

/** 画布主线签名(单实例协议锚;与库文件无关的临时签名) */
export const MAINLINE_TAB_NAME = "分镜工作流.json";

export interface StageInjection {
  id: number;
  title: string;
  widgets_values: unknown[];
  properties: Record<string, unknown>;
}

/** 按通用模板槽位契约(环节 id 与模板一致)产注入块 */
export function buildStageInjections(input: {
  summaries: Array<{ key: string; title: string; summary?: string; status?: string }>;
  payloads?: Array<{ key: string }>;
  originProjectId?: string;
  originEpisodeId?: string;
}): StageInjection[] {
  const nodeId = new Map<string, number>();
  MAINLINE.forEach((key, index) => nodeId.set(key, index + 1));
  nodeId.set("assets", MAINLINE.length + 1);
  const payloadByKey = new Map((input.payloads ?? []).map((entry) => [entry.key, entry]));
  return input.summaries.map((item) => {
    const payload = payloadByKey.get(item.key) as Record<string, unknown> | undefined;
    return {
      id: nodeId.get(item.key) ?? 0,
      title: item.title,
      widgets_values: [item.key, item.title, item.summary ?? "", item.status ?? ""],
      properties: {
        "Node name for S&R": "MyStage",
        ...(input.originProjectId ? { myOriginProjectId: input.originProjectId } : {}),
        ...(input.originEpisodeId ? { myOriginEpisodeId: input.originEpisodeId } : {}),
        ...(payload ? { myStage: {
          ...payload,
          ...(input.originProjectId ? { originProjectId: input.originProjectId } : {}),
          ...(input.originEpisodeId ? { originEpisodeId: input.originEpisodeId } : {}),
        } } : {}),
      },
    };
  });
}

/** 克隆通用模板并应用注入(模板本体永不被改;章数据只存在于注入副本) */
export function applyStageInjections(
  template: unknown,
  injections: StageInjection[],
): Record<string, unknown> {
  const graph = typeof template === "string" ? JSON.parse(template) : structuredClone(template);
  const byId = new Map(injections.map((entry) => [entry.id, entry]));
  for (const node of (graph as { nodes: Array<Record<string, unknown>> }).nodes ?? []) {
    const injection = byId.get(Number(node.id));
    if (!injection) continue;
    node.title = injection.title;
    node.widgets_values = injection.widgets_values;
    node.properties = { ...(node.properties as object), ...injection.properties };
    node.color = "#3f789e";
    node.bgcolor = "#20262f";
  }
  return graph as Record<string, unknown>;
}
