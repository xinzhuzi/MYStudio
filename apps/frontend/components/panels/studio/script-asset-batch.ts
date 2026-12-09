/**
 * 「本章资产一键生成」编排(10-11 pipeline-human-node-automation 批2,G7/G15/G16):
 * 遍历本章提取批次全部行(角色/场景/道具)→ 逐行派发/复用批1 的 scriptAsset
 * 媒体任务(runScriptAssetMediaTask:生成→入库→断言哨兵);串行发车(与
 * batchGenerateAssets 的 API 池串行约定一致,防限流);
 * - 防重入:同章在途批并入(照 useNovelPipelineActions 事件分析批处理模式,
 *   进度常驻单 toast,不另起一批);
 * - 成本护栏(fail-closed 硬中止):发车前预估(张数×估价)+ 逐张开检,
 *   累计+本张>单章上限(默认 ¥10 可调)→ 该张不发(已完成不回滚);
 *   纯本地通道零计费恒放行;未估价云端通道按 ¥0 计并在报表标注(不编造单价);
 * - 跑完报表:成功/失败/跳过/拦截、渠道分布、耗时、成本(累计 vs 预估);
 * - 失败清单:报表行级落账,失败行可单独重试(重试仍过护栏;重走
 *   runScriptAssetMediaTask 产 retryOf 链台账——队列的 retryFailedMediaTasks
 *   只翻台账不执行,scriptAsset 的执行体在桥接层,故重试复用本模块)。
 * 进度与报表态存 zustand(非持久):切走再回来进度/失败清单不丢;
 * 任务真身落 MediaGenerationTask 台账(批1),断点续跑由队列承担。
 */
import { toast } from "sonner";
import { create } from "zustand";
import { getStudioAssetsBridge } from "@/lib/bridge/studio-assets";
import {
  SCRIPT_ASSET_IMAGE_FEATURES,
  channelEstimateLabel,
  costGuardAllowsDispatch,
  estimateImageChannel,
  formatCny,
  type ScriptAssetGenerationType,
} from "@/lib/studio/script-asset-cost";
import { useScriptAssetCostStore } from "@/stores/studio/script-asset-cost-store";
import { useCharacterLibraryStore } from "@/stores/library/character-library-store";
import { usePropsLibraryStore } from "@/stores/library/props-library-store";
import { useSceneStore } from "@/stores/library/scene-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import type { EntityExtractionResult } from "@/types/studio";
import { ensureLocalAssetForRow } from "./useScriptAssetGenerationActions";
import { runScriptAssetMediaTask, scriptAssetTargetKey } from "./script-asset-media-task";
import {
  getRowImage,
  toRuntimeAssetType,
  uniqueByName,
  type AssetRow,
} from "./script-asset-generation-model";
import type { StudioAssetSummary } from "@/types/studio-assets";

// ── 行收集:本章提取批次 → AssetRow(镜像 useScriptAssetGenerationData 口径,只取本章) ──

/** 本章提取批次(找不到返回 null,调用方自行给「无可生成行」口径)。 */
function findChapterBatch(chapterId: string): EntityExtractionResult | null {
  return (
    useStudioStore.getState().entityExtractions.find(
      (item) => item.episodeId === chapterId,
    ) ?? null
  );
}

/** 本章提取批次全部行(角色→场景→道具,批内按名去重;asset 由三库按名回填)。 */
export function buildChapterAssetRows(
  chapterId: string,
  projectId: string | null,
): AssetRow[] {
  const batch = findChapterBatch(chapterId);
  if (!batch) return [];
  return assetRowsFromBatch(batch, projectId);
}

/** 批次三类实体在资产库(assets.db)的匹配结果:名字 → summary。 */
export interface BatchDatabaseMatches {
  character: Map<string, StudioAssetSummary>;
  scene: Map<string, StudioAssetSummary>;
  prop: Map<string, StudioAssetSummary>;
}

/**
 * 资产库兜底预取(10-19 匹配大 bug 修):提取实体不只对本地轻量库匹配,再按类
 * 批量问一次 assets.db(batchMatch:精确名/别名/remark 唯一命中语义),结果由
 * assetRowsFromBatch 注入 row.assetLibrary——库里已有图的行在一键生成走
 * skipped-existing(getRowImage 回落读 assetLibrary),不再重复生成烧钱。
 * 桥不在/查询失败 = 三类空 Map(行为退化为现状,不炸生成链)。每类一次 IPC,
 * 与名字数无关;不写资产库(渲染提取视图不初始化资产库契约不变)。
 */
export async function fetchBatchDatabaseMatches(
  batch: EntityExtractionResult,
): Promise<BatchDatabaseMatches> {
  const empty = (): BatchDatabaseMatches => ({
    character: new Map(),
    scene: new Map(),
    prop: new Map(),
  });
  const batchMatch = getStudioAssetsBridge()?.batchMatch;
  if (!batchMatch) return empty();
  const collect = (names: string[]) => [...new Set(names)].filter((name) => name.trim());
  const queries: Array<{
    key: keyof BatchDatabaseMatches;
    type: AssetRow["type"];
    names: string[];
  }> = [
    { key: "character", type: "character", names: collect(batch.characters.map((item) => item.name)) },
    { key: "scene", type: "scene", names: collect(batch.scenes.map((item) => item.name)) },
    { key: "prop", type: "prop", names: collect(batch.props.map((item) => item.name)) },
  ];
  const result = empty();
  for (const query of queries) {
    if (!query.names.length) continue;
    try {
      const entries = await batchMatch({
        type: toRuntimeAssetType(query.type),
        names: query.names,
      });
      for (const entry of entries) {
        if (entry?.asset) result[query.key].set(entry.name, entry.asset);
      }
    } catch {
      // 单类查询失败只影响该类兜底(本地库匹配照常);如实继续,不阻断生成编排
    }
  }
  return result;
}

export function assetRowsFromBatch(
  batch: EntityExtractionResult,
  projectId: string | null,
  dbMatches?: BatchDatabaseMatches,
): AssetRow[] {
  const characters = useCharacterLibraryStore.getState().characters;
  const scenes = useSceneStore.getState().scenes;
  const props = usePropsLibraryStore.getState().items;
  const characterByName = uniqueByName(
    projectId ? characters.filter((item) => item.projectId === projectId) : characters,
  );
  const sceneByName = uniqueByName(
    projectId ? scenes.filter((item) => item.projectId === projectId) : scenes,
  );
  const propByName = uniqueByName(
    projectId ? props.filter((item) => item.projectId === projectId) : props,
  );
  const rows: AssetRow[] = [];
  const seen = new Set<string>();
  const push = (row: AssetRow) => {
    const key = `${row.type}:${row.name}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push(row);
  };
  for (const item of batch.characters) {
    push({
      type: "character",
      id: item.characterId,
      name: item.name,
      note: item.note,
      asset: characterByName.get(item.name),
      // 本地库 miss(或本地行无图)时挂资产库 summary:一键生成的已有图跳过
      // 判定走 getRowImage→assetLibrary 回落,库里有图即 skipped-existing
      assetLibrary: dbMatches?.character.get(item.name),
    });
  }
  for (const item of batch.scenes) {
    push({
      type: "scene",
      id: item.sceneId,
      name: item.name,
      note: item.note,
      asset: sceneByName.get(item.name),
      assetLibrary: dbMatches?.scene.get(item.name),
    });
  }
  for (const item of batch.props) {
    push({
      type: "prop",
      id: item.assetId,
      name: item.name,
      note: item.note,
      asset: propByName.get(item.name),
      assetLibrary: dbMatches?.prop.get(item.name),
    });
  }
  return rows;
}

// ── 批次态(zustand 非持久:本会话进度/最近报表;任务真身在 MediaGenerationTask) ──

export type ScriptAssetBatchRowStatus =
  | "success"
  | "failed"
  | "skipped-existing"
  | "skipped-reused"
  | "blocked";

export interface ScriptAssetBatchRowOutcome {
  targetId: string;
  name: string;
  type: ScriptAssetGenerationType;
  status: ScriptAssetBatchRowStatus;
  statusLabel: string;
  errorReason?: string;
  /** 发车归属渠道标签(渠道分布口径)。 */
  channelLabel?: string;
  /** 本张计划成本(元;本地/未估价=0)。 */
  costCny: number;
  /** 云端通道但估价表未配置单价(按 ¥0 计,报表警示)。 */
  unpriced: boolean;
  taskId?: string;
}

export interface ScriptAssetBatchReport {
  chapterId: string;
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  total: number;
  successCount: number;
  failedCount: number;
  skippedCount: number;
  blockedCount: number;
  rows: ScriptAssetBatchRowOutcome[];
  /** 发车前预估(待生成张 × 首绑估价,元)。 */
  estimatedCny: number;
  /** 实发车累计(计划口径,元)。 */
  spentCny: number;
  capCny: number;
  /** 未估价云端通道张数(按 ¥0 计)。 */
  unpricedCount: number;
  /** 渠道分布(发车归属,含并入在途)。 */
  channelCounts: Array<{ label: string; count: number }>;
}

export interface ScriptAssetBatchRunView {
  chapterId: string;
  status: "running" | "done";
  progress: { done: number; total: number; currentName: string };
  report?: ScriptAssetBatchReport;
}

interface ScriptAssetBatchState {
  runsByChapter: Partial<Record<ChapterAssetLedgerKey, ScriptAssetBatchRunView>>;
  startRun: (key: ChapterAssetLedgerKey, chapterId: string, total: number) => void;
  updateProgress: (key: ChapterAssetLedgerKey, done: number, total: number, currentName: string) => void;
  finishRun: (key: ChapterAssetLedgerKey, report: ScriptAssetBatchReport) => void;
  patchReportRow: (key: ChapterAssetLedgerKey, row: ScriptAssetBatchRowOutcome) => void;
  clearRun: (key: ChapterAssetLedgerKey) => void;
}

export type ChapterAssetLedgerKey = string & { readonly chapterAssetLedgerKey: unique symbol };

// Duplicating a project preserves chapter IDs; encode the pair without delimiter collisions.
export function chapterAssetLedgerKey(projectId: string | null, chapterId: string): ChapterAssetLedgerKey {
  return JSON.stringify([projectId, chapterId]) as ChapterAssetLedgerKey;
}

const useChapterAssetLedger = create<{ lent: ReadonlySet<ChapterAssetLedgerKey> }>(() => ({ lent: new Set() }));

export function useChapterAssetLedgerBusy(key: ChapterAssetLedgerKey): boolean {
  return useChapterAssetLedger((state) => state.lent.has(key));
}

export function isChapterAssetLedgerBusy(key: ChapterAssetLedgerKey): boolean {
  return useChapterAssetLedger.getState().lent.has(key);
}

export async function withChapterAssetLedger<T>(key: ChapterAssetLedgerKey, run: () => Promise<T>, whenBusy: T): Promise<T> {
  const { lent } = useChapterAssetLedger.getState();
  if (lent.has(key)) {
    toast.info("本章资产生成或重试进行中，已并入在途批次");
    return whenBusy;
  }
  useChapterAssetLedger.setState({ lent: new Set(lent).add(key) });
  try {
    return await run();
  } finally {
    useChapterAssetLedger.setState(({ lent: current }) => {
      const next = new Set(current);
      next.delete(key);
      return { lent: next };
    });
  }
}

async function getDerivedReportSpend(key: ChapterAssetLedgerKey): Promise<number> {
  // The derived runner already imports this module; read its report after initialization.
  const { useDerivedChainStore } = await import("./derived-asset-chain");
  return useDerivedChainStore.getState().runsByChapter[key]?.report?.spentCny ?? 0;
}

export const useScriptAssetBatchStore = create<ScriptAssetBatchState>()((set) => ({
  runsByChapter: {},
  startRun: (key, chapterId, total) =>
    set((state) => ({
      runsByChapter: {
        ...state.runsByChapter,
        [key]: { chapterId, status: "running", progress: { done: 0, total, currentName: "" } },
      },
    })),
  updateProgress: (key, done, total, currentName) =>
    set((state) => {
      const run = state.runsByChapter[key];
      if (!run || run.status !== "running") return state;
      return {
        runsByChapter: {
          ...state.runsByChapter,
          [key]: { ...run, progress: { done, total, currentName } },
        },
      };
    }),
  finishRun: (key, report) =>
    set((state) => ({
      runsByChapter: {
        ...state.runsByChapter,
        [key]: { chapterId: report.chapterId, status: "done", report, progress: { done: report.total, total: report.total, currentName: "" } },
      },
    })),
  patchReportRow: (key, row) =>
    set((state) => {
      const run = state.runsByChapter[key];
      if (!run?.report) return state;
      const rows = run.report.rows.map((item) => (item.targetId === row.targetId ? row : item));
      const report = recountReport({ ...run.report, rows, spentCny: run.report.spentCny + row.costCny });
      return {
        runsByChapter: {
          ...state.runsByChapter,
          [key]: { ...run, report },
        },
      };
    }),
  clearRun: (key) =>
    set((state) => {
      if (isChapterAssetLedgerBusy(key) || !(key in state.runsByChapter)) return state;
      const { [key]: _removed, ...rest } = state.runsByChapter;
      return { runsByChapter: rest };
    }),
}));

function recountReport(report: ScriptAssetBatchReport): ScriptAssetBatchReport {
  let successCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  let blockedCount = 0;
  let unpricedCount = 0;
  const channelCountMap = new Map<string, number>();
  for (const row of report.rows) {
    if (row.status === "success") successCount += 1;
    else if (row.status === "failed") failedCount += 1;
    else if (row.status === "blocked") blockedCount += 1;
    else skippedCount += 1;
    // Cost includes earlier attempts; these counts describe the latest row outcomes.
    if (row.status !== "skipped-existing" && row.status !== "blocked") {
      if (row.unpriced) unpricedCount += 1;
      if (row.channelLabel) {
        channelCountMap.set(row.channelLabel, (channelCountMap.get(row.channelLabel) ?? 0) + 1);
      }
    }
  }
  return {
    ...report,
    successCount,
    failedCount,
    skippedCount,
    blockedCount,
    unpricedCount,
    channelCounts: [...channelCountMap.entries()].map(([label, count]) => ({ label, count })),
  };
}

// ── 一键编排入口 ─────────────────────────────────────────────────────────

const ROW_STATUS_LABELS: Record<ScriptAssetBatchRowStatus, string> = {
  success: "成功",
  failed: "失败",
  "skipped-existing": "已有图跳过",
  "skipped-reused": "复用/并入在途",
  blocked: "护栏拦截",
};

export interface RunChapterScriptAssetsInput {
  chapterId: string;
  projectId: string | null;
  visualManualId: string | undefined;
}

/**
 * 一键生成本章提取批次全部资产行。返回跑完报表;防重入/前置不合规则返回 null
 * (原因走 toast,可见不静默)。
 */
export function runChapterScriptAssetGeneration(
  input: RunChapterScriptAssetsInput,
): Promise<ScriptAssetBatchReport | null> {
  const key = chapterAssetLedgerKey(input.projectId, input.chapterId);
  return withChapterAssetLedger(key, () => generateChapterScriptAssets(input, key), null);
}

async function generateChapterScriptAssets(input: RunChapterScriptAssetsInput, key: ChapterAssetLedgerKey): Promise<ScriptAssetBatchReport | null> {
  const { chapterId, projectId } = input;
  if (!input.visualManualId) {
    toast.error("请先在「风格与导演」中选择视觉手册");
    return null;
  }
  const bridge = getStudioAssetsBridge();
  if (!bridge?.getByName || !bridge.add) {
    toast.error("资产库接口仅在桌面应用中可用，无法一键生成");
    return null;
  }
  const batch = findChapterBatch(chapterId);
  if (!batch) {
    toast.info("本章提取批次没有可生成的资产行");
    return null;
  }
  // 资产库兜底(10-19 匹配大 bug 修):行匹配不只看本地轻量库,assets.db 命中的
  // 实体注入 assetLibrary——库里已有图的行走 skipped-existing,不再重复烧钱。
  const dbMatches = await fetchBatchDatabaseMatches(batch);
  const batchStore = useScriptAssetBatchStore.getState();
  const running = batchStore.runsByChapter[key];
  if (running?.status === "running") {
    toast.info(
      `本章一键生成进行中(${running.progress.done}/${running.progress.total}),已并入在途批次`,
    );
    return null;
  }
  const rows = assetRowsFromBatch(batch, projectId, dbMatches);
  if (!rows.length) {
    toast.info("本章提取批次没有可生成的资产行");
    return null;
  }

  // 行先落地本地资产(批1 契约:scriptAsset 任务要求 row.asset 在场)
  const prepared = rows.map((row) =>
    ensureLocalAssetForRow(row, { activeProjectId: projectId, productionEpisodeId: chapterId }),
  );
  const costState = useScriptAssetCostStore.getState();
  const capCny = costState.chapterCapCny;

  // 发车前预估:待生成张(已有图跳过)× 各功能首绑通道估价
  const plan = prepared.map((row) => ({
    row,
    hasImage: Boolean(getRowImage(row)),
    channel: estimateImageChannel(
      SCRIPT_ASSET_IMAGE_FEATURES[row.type],
      costState.prices,
    ),
  }));
  const pendingCount = plan.filter((item) => !item.hasImage).length;
  if (pendingCount === 0) {
    toast.info(`本章 ${prepared.length} 行资产均已有图，无需生成`);
    return null;
  }
  const estimatedCny = plan
    .filter((item) => !item.hasImage)
    .reduce((sum, item) => sum + (item.channel?.priceCny ?? 0), 0);

  const batchSpentBase = running?.report?.spentCny ?? 0;
  const spentBase = batchSpentBase + await getDerivedReportSpend(key);
  const total = prepared.length;
  const toastId = `script-asset-batch:${key}`;
  batchStore.startRun(key, chapterId, total);
  const startedAt = Date.now();
  toast.loading(
    `一键生成发车：${pendingCount}/${total} 张待生成，预估 ${formatCny(estimatedCny)}（上限 ${formatCny(capCny)}）`,
    { id: toastId },
  );

  const outcomes: ScriptAssetBatchRowOutcome[] = [];
  let done = 0;
  const channelCountMap = new Map<string, number>();
  let spentCny = 0;
  let unpricedCount = 0;
  let loopError: unknown = null;

  try {
    for (const item of plan) {
      const { row, hasImage, channel } = item;
      const targetId = scriptAssetTargetKey(row);
      const price = channel?.priceCny ?? 0;
      const unpriced = !channel || (!channel.priced && !channel.isLocal);
      const channelLabel = channel ? channelEstimateLabel(channel) : "未绑定通道";

      if (hasImage) {
        outcomes.push({
          targetId,
          name: row.name,
          type: row.type,
          status: "skipped-existing",
          statusLabel: ROW_STATUS_LABELS["skipped-existing"],
          costCny: 0,
          unpriced: false,
        });
        done += 1;
        useScriptAssetBatchStore.getState().updateProgress(key, done, total, "");
        continue;
      }

      // 成本护栏(fail-closed):累计+本张>上限→本张不发,已完成不回滚
      if (!costGuardAllowsDispatch(spentBase + spentCny, price, capCny)) {
        outcomes.push({
          targetId,
          name: row.name,
          type: row.type,
          status: "blocked",
          statusLabel: ROW_STATUS_LABELS.blocked,
          errorReason: `成本护栏：本章累计 ${formatCny(spentBase + spentCny)} ＋ 本张 ${formatCny(price)} 超单章上限 ${formatCny(capCny)}，未发车（可到 设置·云端AI·成本估价 调整上限后重试）`,
          costCny: 0,
          unpriced: false,
        });
        done += 1;
        useScriptAssetBatchStore.getState().updateProgress(key, done, total, "");
        continue;
      }

      useScriptAssetBatchStore.getState().updateProgress(key, done, total, row.name);
      toast.loading(`一键生成中（${done}/${total}）：${row.name}`, { id: toastId });
      // 发车即计成本(计划口径):失败张也可能已烧生成费,fail-closed 方向多计不少计
      spentCny += price;
      const result = await runScriptAssetMediaTask({
        row,
        visualManualId: input.visualManualId,
        projectId,
        chapterId,
      });
      if (unpriced) unpricedCount += 1;
      channelCountMap.set(channelLabel, (channelCountMap.get(channelLabel) ?? 0) + 1);

      if (result.status === "success") {
        outcomes.push({
          targetId,
          name: row.name,
          type: row.type,
          status: "success",
          statusLabel: ROW_STATUS_LABELS.success,
          channelLabel,
          costCny: price,
          unpriced,
          taskId: result.taskId,
        });
      } else if (result.status === "skipped") {
        outcomes.push({
          targetId,
          name: row.name,
          type: row.type,
          status: "skipped-reused",
          statusLabel: ROW_STATUS_LABELS["skipped-reused"],
          channelLabel,
          costCny: price,
          unpriced,
          taskId: result.taskId,
        });
      } else {
        outcomes.push({
          targetId,
          name: row.name,
          type: row.type,
          status: "failed",
          statusLabel: ROW_STATUS_LABELS.failed,
          errorReason: result.errorReason,
          channelLabel,
          costCny: price,
          unpriced,
          taskId: result.taskId,
        });
      }
      done += 1;
      useScriptAssetBatchStore.getState().updateProgress(key, done, total, "");
    }
  } catch (error) {
    // 编排循环内不应有未接异常(runScriptAssetMediaTask 自带失败收口);
    // 万一炸出(如本地资产落地抛错),批次必须收口成终态——否则在途标记
    // 毒死防重入,本章永远「进行中」。
    loopError = error;
  }

  const finishedAt = Date.now();
  const report = recountReport({
    chapterId,
    startedAt,
    finishedAt,
    durationMs: finishedAt - startedAt,
    total,
    successCount: 0,
    failedCount: 0,
    skippedCount: 0,
    blockedCount: 0,
    rows: outcomes,
    estimatedCny,
    spentCny: batchSpentBase + spentCny,
    capCny,
    unpricedCount,
    channelCounts: [...channelCountMap.entries()].map(([label, count]) => ({ label, count })),
  });
  useScriptAssetBatchStore.getState().finishRun(key, report);

  if (loopError) {
    toast.error(
      `本章一键生成中断：${loopError instanceof Error ? loopError.message : String(loopError)}（已完成 ${done}/${total} 行，失败清单见资产生成区）`,
      { id: toastId },
    );
    return report;
  }

  const summaryParts = [`成 ${report.successCount}`, `失 ${report.failedCount}`];
  if (report.skippedCount) summaryParts.push(`跳 ${report.skippedCount}`);
  if (report.blockedCount) summaryParts.push(`护栏拦截 ${report.blockedCount}`);
  const summary = `本章资产生成完成：${summaryParts.join(" · ")}`;
  const descriptionParts = [
    report.channelCounts.length
      ? `渠道：${report.channelCounts.map((c) => `${c.label}×${c.count}`).join(" · ")}`
      : null,
    `耗时 ${formatDurationMs(report.durationMs)}`,
    `成本 ${formatCny(report.spentCny)}／预估 ${formatCny(report.estimatedCny)}（上限 ${formatCny(capCny)}）`,
    report.unpricedCount
      ? `⚠ ${report.unpricedCount} 张走未估价云端通道（按 ¥0 计），请到 设置·云端AI·成本估价 补单价`
      : null,
    report.failedCount
      ? `失败：${report.rows.filter((r) => r.status === "failed").map((r) => r.name).join("、")}`
      : null,
  ].filter(Boolean);
  if (report.failedCount > 0) {
    toast.error(summary, { id: toastId, description: descriptionParts.join("\n") });
  } else {
    toast.success(summary, { id: toastId, description: descriptionParts.join("\n") });
  }
  return report;
}

// ── 失败行单独重试(失败清单 UI 用) ───────────────────────────────────────

export interface RetryScriptAssetRowInput {
  chapterId: string;
  projectId: string | null;
  visualManualId: string | undefined;
  type: ScriptAssetGenerationType;
  name: string;
}

/**
 * 失败/拦截行单独重试:重走 runScriptAssetMediaTask(产 retryOf 台账链),
 * 发车前仍过成本护栏(以报表累计口径);成功/失败回写报表行。
 */
export function retryScriptAssetBatchRow(input: RetryScriptAssetRowInput): Promise<void> {
  const key = chapterAssetLedgerKey(input.projectId, input.chapterId);
  return withChapterAssetLedger(key, () => retryBatchRow(input, key), undefined);
}

async function retryBatchRow(input: RetryScriptAssetRowInput, key: ChapterAssetLedgerKey): Promise<void> {
  const { chapterId, projectId } = input;
  const run = useScriptAssetBatchStore.getState().runsByChapter[key];
  const targetId = `${input.type}:${input.name}`;
  if (!run?.report?.rows.some((row) => row.targetId === targetId && (row.status === "failed" || row.status === "blocked"))) return;
  const toastId = `script-asset-retry:${key}:${targetId}`;
  if (!input.visualManualId) {
    toast.error("请先在「风格与导演」中选择视觉手册", { id: toastId });
    return;
  }
  const batch = findChapterBatch(chapterId);
  const rows = batch
    ? assetRowsFromBatch(batch, projectId, await fetchBatchDatabaseMatches(batch))
    : [];
  const matched = rows.find((row) => row.type === input.type && row.name === input.name);
  if (!matched) {
    toast.error(`本章提取批次找不到资产行：${targetId}`, { id: toastId });
    return;
  }
  const row = ensureLocalAssetForRow(matched, {
    activeProjectId: projectId,
    productionEpisodeId: chapterId,
  });

  const costState = useScriptAssetCostStore.getState();
  const channel = estimateImageChannel(
    SCRIPT_ASSET_IMAGE_FEATURES[row.type],
    costState.prices,
  );
  const price = channel?.priceCny ?? 0;
  const channelLabel = channel ? channelEstimateLabel(channel) : "未绑定通道";
  const spentBase = run.report.spentCny + await getDerivedReportSpend(key);
  if (!costGuardAllowsDispatch(spentBase, price, costState.chapterCapCny)) {
    toast.error(
      `成本护栏：重试「${input.name}」需 ${formatCny(price)}，本章已累计 ${formatCny(spentBase)}，超上限 ${formatCny(costState.chapterCapCny)}，未发车`,
      { id: toastId },
    );
    return;
  }

  toast.loading(`正在重试「${input.name}」...`, { id: toastId });
  const result = await runScriptAssetMediaTask({
    row,
    visualManualId: input.visualManualId,
    projectId,
    chapterId,
  });
  const unpriced = !channel || (!channel.priced && !channel.isLocal);
  const outcome: ScriptAssetBatchRowOutcome =
    result.status === "success"
      ? {
          targetId,
          name: row.name,
          type: row.type,
          status: "success",
          statusLabel: ROW_STATUS_LABELS.success,
          channelLabel,
          costCny: price,
          unpriced,
          taskId: result.taskId,
        }
      : result.status === "skipped"
        ? {
            targetId,
            name: row.name,
            type: row.type,
            status: "skipped-reused",
            statusLabel: ROW_STATUS_LABELS["skipped-reused"],
            channelLabel,
            costCny: price,
            unpriced,
            taskId: result.taskId,
          }
        : {
            targetId,
            name: row.name,
            type: row.type,
            status: "failed",
            statusLabel: ROW_STATUS_LABELS.failed,
            errorReason: result.errorReason,
            channelLabel,
            costCny: price,
            unpriced,
            taskId: result.taskId,
          };
  useScriptAssetBatchStore.getState().patchReportRow(key, outcome);
  if (result.status === "failed") {
    toast.error(`重试「${input.name}」失败：${result.errorReason ?? "未知错误"}`, { id: toastId });
  } else if (result.status === "skipped") {
    toast.info(`「${input.name}」已有在途/已成任务，已并入`, { id: toastId });
  } else {
    toast.success(`重试「${input.name}」成功`, { id: toastId });
  }
}

export function formatDurationMs(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}分${seconds.toString().padStart(2, "0")}秒` : `${seconds}秒`;
}
