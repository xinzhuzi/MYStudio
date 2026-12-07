import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAssetDetailViewStore } from "@/stores/assets/asset-detail-view-store";
import {
  Boxes,
  Loader2,
  Mic2,
  RefreshCw,
  RotateCw,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { getStudioAssetsBridge } from "@/lib/bridge/studio-assets";
import { eventBus } from "@/lib/events/event-bus";
import { formatCny } from "@/lib/studio/script-asset-cost";
import { AssetGenerationRow } from "./ScriptAssetGenerationRow";
import { computeChapterScriptFingerprint } from "./chapter-pipeline-stale";
import { useStudioStore } from "@/stores/studio/studio-store";
import {
  ASSET_TYPES,
  assetLibraryRowKey,
  summarizeRows,
  toRuntimeAssetType,
  typeLabel,
  type AssetGenerationType,
} from "./script-asset-generation-model";
import {
  assetRowsFromBatch,
  formatDurationMs,
  chapterAssetLedgerKey,
  isChapterAssetLedgerBusy,
  retryScriptAssetBatchRow,
  runChapterScriptAssetGeneration,
  useChapterAssetLedgerBusy,
  useScriptAssetBatchStore,
  type ScriptAssetBatchRowOutcome,
} from "./script-asset-batch";
import {
  retryDerivedChainRow,
  retryFailedDerivedChainEntries,
  runDerivedAssetChain,
  useDerivedChainStore,
  type DerivedChainRowOutcome,
} from "./derived-asset-chain";
import { useScriptAssetGenerationActions } from "./useScriptAssetGenerationActions";
import { useScriptAssetGenerationData } from "./useScriptAssetGenerationData";
import { getRoleVoiceSpeakerIds, resolveRoleVoiceBinding } from "./script-asset-voice-binding";
import { useTtsStore } from "@/stores/tts/tts-store";
import type { StudioAssetSummary } from "@/types/studio-assets";

/**
 * 提取集过期行动提示(G34:提示后继续,不阻断):一键生成/失败行重试两处
 * handler 与 UI 测试断言共用同一常量——文案只在落地一处,防两处漂移后
 * 测试断言仍绿(假阳)。
 */
export const EXTRACTION_STALE_HINT =
  "剧本在提取后已更新：本次将按旧提取集生成，建议先在本页点「重新提取资产」";

const FULL_ASSET_RUN = Symbol();
type AssetRunTarget = string | null | typeof FULL_ASSET_RUN;
type AssetRun = { lane: "batch" | "derived"; target: AssetRunTarget };

export function ScriptAssetGenerationTab({
  title = "资产生成",
  description = "承接本阶段已提取的角色、场景、道具，推进提示词、图片资产、衍生资产和角色参考音频。",
  emptyExtractStageLabel = "剧本资产管理",
  productionEpisodeId,
  scriptPlanCount,
  hasSeriesBible,
}: {
  title?: string;
  description?: string;
  emptyExtractStageLabel?: string;
  productionEpisodeId: string;
  scriptPlanCount: number;
  hasSeriesBible: boolean;
}) {
  const [activeType, setActiveType] = useState<AssetGenerationType>("character");
  const [storedAssetOverrides, setStoredAssetOverrides] = useState<Record<string, StudioAssetSummary>>({});
  const [isRefreshingMatches, setIsRefreshingMatches] = useState(false);
  const matchRequest = useRef(0);
  const initialMatchDoneRef = useRef<string | null>(null);
  const retryScope = useRef<symbol | null>(null);
  const assetRuns = useRef(new Map<string, AssetRun>());
  const [pendingRuns, setPendingRuns] = useState<ReadonlyMap<string, AssetRun>>(() => new Map());
  const {
    activeProjectId,
    currentRows,
    entityExtractions,
    rows,
    stats,
    visualManualId,
  } = useScriptAssetGenerationData(activeType);
  useLayoutEffect(() => {
    retryScope.current = Symbol();
    initialMatchDoneRef.current = null;
    setStoredAssetOverrides({});
    setIsRefreshingMatches(false);
    return () => {
      matchRequest.current += 1;
      retryScope.current = null;
    };
  }, [activeProjectId, productionEpisodeId]);
  const currentRowsWithStoredAssets = useMemo(
    () =>
      currentRows.map((row) => {
        if (row.assetLibrary) return row;
        const assetLibrary = storedAssetOverrides[assetLibraryRowKey(row)];
        return assetLibrary
          ? { ...row, assetLibrary, assetLibraryId: assetLibrary.id }
          : row;
      }),
    [currentRows, storedAssetOverrides],
  );
  // 表头语音计数用合并后的行:资产库键绑定的配音经读取侧回退也要计入
  // (data hook 的 voiceStats 基于原始行,看不到 storedAssetOverrides 桥接)
  const activeTtsProjectId = useTtsStore((state) => state.activeProjectId);
  const ttsProjects = useTtsStore((state) => state.projects);
  const ttsVoiceProfiles = useTtsStore((state) => state.voiceProfiles);
  const mergedVoiceStats = useMemo(() => {
    const bindings = activeTtsProjectId
      ? (ttsProjects[activeTtsProjectId]?.bindings ?? {})
      : {};
    let assigned = 0;
    for (const row of rows.character) {
      const merged = currentRowsWithStoredAssets.find(
        (item) => item.type === "character" && item.id === row.id,
      );
      const target = merged ?? row;
      const resolution = resolveRoleVoiceBinding(
        getRoleVoiceSpeakerIds(target),
        bindings,
        ttsVoiceProfiles,
      );
      if (resolution.state === "assigned") assigned += 1;
    }
    return { assigned, total: rows.character.length };
  }, [activeTtsProjectId, currentRowsWithStoredAssets, rows.character, ttsProjects, ttsVoiceProfiles]);
  const displayCurrentStats = useMemo(
    () => summarizeRows(currentRowsWithStoredAssets),
    [currentRowsWithStoredAssets],
  );
  const displayStats = useMemo(
    () => ({
      ...stats,
      [activeType]: displayCurrentStats,
    }),
    [activeType, displayCurrentStats, stats],
  );

  const {
    isAutoAssigningAudio,
    notFoundAsset,
    setNotFoundAsset,
    handleAutoAssignAudio,
    handleOpenAsset,
    handleGenerateSingle,
    handleStoreInAssetLibrary,
    storingAssetKey,
  } = useScriptAssetGenerationActions({
    activeType,
    visualManualId,
    currentRows: currentRowsWithStoredAssets,
    activeProjectId,
    productionEpisodeId,
    onAssetStored: (row, asset) => {
      setStoredAssetOverrides((current) => ({
        ...current,
        [assetLibraryRowKey(row)]: asset,
      }));
    },
  });

  // ── 一键生成编排(批2):本章批次行 + 批次态订阅 + 失败行重试 ──────────────
  const chapterBatch = useMemo(
    () => entityExtractions.find((item) => item.episodeId === productionEpisodeId),
    [entityExtractions, productionEpisodeId],
  );
  // 提取集过期判定(1011 用户令补:剧本重写后旧提取集静默烧图):提取批次盖戳
  // vs 现势剧本指纹(scriptPlanSourceFingerprint 同公式零新造);存量无戳=不比对。
  // 三切片各取稳定数组引用(勿用对象选择器——每次渲染新对象会触发 zustand 重渲环);
  // 快照对象在 memo 体内构造——外置字面量每渲染新引用,既打挂本 memo 的变更检测
  // 又触发 exhaustive-deps 173 报错(1012 评审修)
  const agentWorkDataFp = useStudioStore((state) => state.agentWorkData);
  const novelChaptersFp = useStudioStore((state) => state.novelChapters);
  const scriptPlansFp = useStudioStore((state) => state.scriptPlans);
  // R1(照 ScriptTab 先例):切章装载中标志(store 瞬态位,只读订阅勿自造/持久化)——
  // 装载窗口内禁用 7 处隐式章身份动作(页级四钮+行级三类重试),防对尚未装载完成的
  // 工作区照旧章数据发动作;显式目标动作(提取卡/详情/放入库/未找到立即生成)不禁
  const chapterSwitchLoading = useStudioStore(
    (state) => state.chapterSwitchLoading,
  );
  const extractionStale = useMemo(() => {
    if (!chapterBatch?.scriptFingerprint) return false;
    return (
      computeChapterScriptFingerprint(productionEpisodeId, {
        agentWorkData: agentWorkDataFp,
        novelChapters: novelChaptersFp,
        scriptPlans: scriptPlansFp,
      }) !== chapterBatch.scriptFingerprint
    );
  }, [chapterBatch, productionEpisodeId, agentWorkDataFp, novelChaptersFp, scriptPlansFp]);

  const chapterRows = useMemo(
    () => (chapterBatch ? assetRowsFromBatch(chapterBatch, activeProjectId) : []),
    // rows 由 data hook 随三库/提取批次重算,借其变更触发本章行重算
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chapterBatch, activeProjectId, rows],
  );
  const ledgerKey = chapterAssetLedgerKey(activeProjectId, productionEpisodeId);
  const batchRun = useScriptAssetBatchStore((state) => state.runsByChapter[ledgerKey]);
  const clearBatchRun = useScriptAssetBatchStore((state) => state.clearRun);
  const batchRunning = batchRun?.status === "running";
  const pendingRun = pendingRuns.get(ledgerKey);
  const pendingBatch = pendingRun?.lane === "batch" ? pendingRun.target : undefined;
  const pendingDerived = pendingRun?.lane === "derived" ? pendingRun.target : undefined;
  const ledgerLent = useChapterAssetLedgerBusy(ledgerKey);
  const isLedgerBusy = () => assetRuns.current.has(ledgerKey) || isChapterAssetLedgerBusy(ledgerKey);

  const runAssetLane = async (lane: AssetRun["lane"], target: AssetRunTarget, run: () => Promise<unknown>) => {
    if (!retryScope.current || isLedgerBusy() || useStudioStore.getState().chapterSwitchLoading) return;
    const origin = retryScope.current;
    assetRuns.current.set(ledgerKey, { lane, target });
    setPendingRuns(new Map(assetRuns.current));
    try {
      await run();
    } catch (error) {
      if (retryScope.current === origin) {
        toast.error(error instanceof Error ? error.message : target === FULL_ASSET_RUN ? "资产生成失败" : "资产重试失败");
      }
    } finally {
      assetRuns.current.delete(ledgerKey);
      if (retryScope.current) setPendingRuns(new Map(assetRuns.current));
    }
  };

  const handleRunChapterAssets = () => runAssetLane("batch", FULL_ASSET_RUN, async () => {
    if (extractionStale) {
      toast.warning(EXTRACTION_STALE_HINT);
    }
    await runChapterScriptAssetGeneration({
      chapterId: productionEpisodeId,
      projectId: activeProjectId,
      visualManualId,
    });
  });

  const handleRetryBatchRow = (row: ScriptAssetBatchRowOutcome) => runAssetLane("batch", row.targetId, async () => {
    if (useScriptAssetBatchStore.getState().runsByChapter[ledgerKey]?.status === "running") {
      toast.info("本章一键生成进行中，等待批次结束后再重试单行");
      return;
    }
    // G34:失败行重试与一键生成同款过期守卫(提示后继续,不阻断)
    if (extractionStale) toast.warning(EXTRACTION_STALE_HINT);
    await retryScriptAssetBatchRow({
      chapterId: productionEpisodeId,
      projectId: activeProjectId,
      visualManualId,
      type: row.type,
      name: row.name,
    });
  });

  const actionableRows = useMemo(
    () =>
      (batchRun?.report?.rows ?? []).filter(
        (row) => row.status === "failed" || row.status === "blocked",
      ),
    [batchRun],
  );

  // ── 衍生链闭环(批3):「落地衍生资产」全链状态 + 例外清单 ──────────────────
  const derivedRun = useDerivedChainStore((state) => state.runsByChapter[ledgerKey]);
  const clearDerivedRun = useDerivedChainStore((state) => state.clearRun);
  const derivedRunning = derivedRun?.status === "running";
  const generationBusy = ledgerLent || Boolean(pendingRun) || batchRunning || derivedRunning;

  const handleRunDerivedChain = () => runAssetLane("derived", FULL_ASSET_RUN, async () => {
    await runDerivedAssetChain({
      chapterId: productionEpisodeId,
      projectId: activeProjectId,
      visualManualId,
    });
  });

  const isDerivedRunning = () => useDerivedChainStore.getState().runsByChapter[ledgerKey]?.status === "running";

  const handleRetryDerivedRow = (row: DerivedChainRowOutcome) => runAssetLane("derived", row.key, async () => {
    if (isDerivedRunning()) {
      toast.info("衍生链进行中，等待批次结束后再重试单条");
      return;
    }
    await retryDerivedChainRow({
      chapterId: productionEpisodeId,
      projectId: activeProjectId,
      visualManualId,
      parentName: row.parentName,
      state: row.state,
    });
  });

  const handleRetryDerivedAll = () => runAssetLane("derived", null, async () => {
    if (isDerivedRunning()) return;
    await retryFailedDerivedChainEntries({
      chapterId: productionEpisodeId,
      projectId: activeProjectId,
      visualManualId,
    });
  });

  const derivedExceptionRows = useMemo(
    () =>
      (derivedRun?.report?.rows ?? []).filter(
        (row) =>
          row.status === "failed" ||
          row.status === "parent-failed" ||
          row.status === "blocked" ||
          row.status === "unmatched",
      ),
    [derivedRun],
  );

  // 重新识别:对当前全部实体行重跑资产库匹配,覆盖/清理本地绑定(资产库手动改名/合并后无需重启)
  const handleRefreshAssetMatches = async (options?: { silent?: boolean }) => {
    const batchMatch = getStudioAssetsBridge()?.batchMatch;
    if (!batchMatch) {
      if (!options?.silent) toast.error("当前环境不支持资产库匹配");
      return;
    }
    const request = ++matchRequest.current;
    setIsRefreshingMatches(true);
    try {
      const nextOverrides: Record<string, StudioAssetSummary> = {};
      const summary: string[] = [];
      for (const type of ASSET_TYPES) {
        const typeRows = rows[type.key];
        if (!typeRows.length) continue;
        const results = await batchMatch({
          type: toRuntimeAssetType(type.key),
          names: typeRows.map((row) => row.name),
        });
        if (request !== matchRequest.current) return;
        let matched = 0;
        for (const result of results) {
          if (!result.asset) continue;
          matched += 1;
          nextOverrides[assetLibraryRowKey({ type: type.key, name: result.name })] = result.asset;
        }
        summary.push(`${type.label} ${matched}/${typeRows.length}`);
      }
      setStoredAssetOverrides(nextOverrides);
      if (!options?.silent) toast.success(`重新识别完成:${summary.join(" · ") || "无实体行"}`);
      // 用户显式重识别后广播:上方「资产提取」chip 颜色依赖资产中心缓存,
      // 据此同步重拉,让「重新识别」对整个剧本资产管理页生效(静默轮不动资产库,
      // 遵守「渲染提取视图不初始化独立资产库」契约)
      if (!options?.silent) eventBus.emit("asset:rematch");
    } catch (error) {
      if (request === matchRequest.current && !options?.silent) {
        toast.error(error instanceof Error ? error.message : "重新识别失败");
      }
    } finally {
      if (request === matchRequest.current) setIsRefreshingMatches(false);
    }
  };

  // 进入页面时静默重跑一次匹配:让「资产库已存在/放入资产库」状态跨页面切换保持正确,
  // 而不是只靠手动点「重新识别」(本地 overrides 不持久,切走再回来必须重算)。
  // 按章键控(10-19-asset-stage-chapter-select):门 key=productionEpisodeId(=资产页
  // 选择器选中章),当前项目和章节首次有行时静默 batchMatch 一次。静默轮只查库不动资产库,
  // 不违「渲染提取视图不初始化
  // 独立资产库」契约。
  const hasAnyRows = rows.character.length + rows.scene.length + rows.prop.length > 0;
  useEffect(() => {
    const matchScope = JSON.stringify([activeProjectId, productionEpisodeId]);
    if (initialMatchDoneRef.current === matchScope || !hasAnyRows) return;
    initialMatchDoneRef.current = matchScope;
    void handleRefreshAssetMatches({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProjectId, hasAnyRows, productionEpisodeId]);

  // 1120 详情独立页:本 Tab 行点击改跨 tab 下钻(详情页住资产 tab);「关闭详情时
  // 静默重跑匹配」由本 Tab 订阅 detail-view store 的 closedAt 承接——closedAt 变化
  // 且 origin=script-tab(关的是本 Tab 打开的详情)即 handleRefreshAssetMatches(
  // {silent:true}),行为等价旧 onOpenChange(false) 回调。本 Tab 卸载期间(用户在
  // 资产 tab)订阅随卸载断开,回切时上方「每章首次静默重跑」effect 兜底刷新。
  const refreshMatchesRef = useRef(handleRefreshAssetMatches);
  refreshMatchesRef.current = handleRefreshAssetMatches;
  useEffect(() => {
    const unsubscribe = useAssetDetailViewStore.subscribe((state, prev) => {
      if (
        state.closedAt !== prev.closedAt &&
        state.closedAt !== null &&
        state.origin === "script-tab"
      ) {
        void refreshMatchesRef.current({ silent: true });
      }
    });
    return unsubscribe;
  }, []);

  return (
    <div className="flex min-h-0 flex-col bg-background/90">
      <div className="border-b border-border/70 bg-panel/80 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">{title}</h3>
              <Badge variant={scriptPlanCount > 0 ? "secondary" : "outline"}>
                导演计划 {scriptPlanCount}
              </Badge>
              <Badge variant={hasSeriesBible ? "secondary" : "outline"}>
                {hasSeriesBible ? "剧集圣经已锁定" : "剧集圣经未锁定"}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {description}
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            {extractionStale ? (
              <Badge variant="outline" className="border-warning/40 bg-warning/10 text-warning">
                提取已过期·剧本已更新
              </Badge>
            ) : null}
            <Button
              size="sm"
              variant="paid"
              disabled={chapterRows.length === 0 || generationBusy || chapterSwitchLoading}
              onClick={() => void handleRunChapterAssets()}
            >
              {batchRunning || pendingBatch === FULL_ASSET_RUN ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Zap className="h-4 w-4" />
              )}
              {batchRunning
                ? `一键生成中 ${batchRun?.progress.done ?? 0}/${batchRun?.progress.total ?? 0}`
                : "本章资产一键生成"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={isRefreshingMatches || (rows.character.length + rows.scene.length + rows.prop.length) === 0 || chapterSwitchLoading}
              onClick={() => void handleRefreshAssetMatches()}
            >
              <RefreshCw className={isRefreshingMatches ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              重新识别
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={scriptPlanCount === 0 || generationBusy || chapterSwitchLoading}
              onClick={() => void handleRunDerivedChain()}
            >
              {derivedRunning || pendingDerived === FULL_ASSET_RUN ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Boxes className="h-4 w-4" />
              )}
              {derivedRunning
                ? `衍生链中 ${derivedRun?.progress.done ?? 0}/${derivedRun?.progress.total ?? 0}`
                : "落地衍生资产"}
            </Button>
          </div>
        </div>
      </div>

      {batchRun ? (
        <div className="border-b border-border/70 bg-panel/60 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {batchRunning ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  <span className="text-primary">
                    一键生成中 {batchRun.progress.done}/{batchRun.progress.total}
                    {batchRun.progress.currentName ? `：${batchRun.progress.currentName}` : ""}
                  </span>
                </>
              ) : batchRun.report ? (
                <>
                  <span className="font-medium text-foreground">
                    {`本章资产生成：成 ${batchRun.report.successCount} · 失 ${batchRun.report.failedCount}` +
                      (batchRun.report.skippedCount ? ` · 跳 ${batchRun.report.skippedCount}` : "") +
                      (batchRun.report.blockedCount ? ` · 护栏拦截 ${batchRun.report.blockedCount}` : "")}
                  </span>
                  {batchRun.report.channelCounts.length ? (
                    <Badge variant="outline">
                      {`渠道 ${batchRun.report.channelCounts.map((c) => `${c.label}×${c.count}`).join(" · ")}`}
                    </Badge>
                  ) : null}
                  <Badge variant="outline">{`耗时 ${formatDurationMs(batchRun.report.durationMs)}`}</Badge>
                  <Badge variant="outline">
                    {`成本 ${formatCny(batchRun.report.spentCny)}／预估 ${formatCny(batchRun.report.estimatedCny)}（上限 ${formatCny(batchRun.report.capCny)}）`}
                  </Badge>
                  {batchRun.report.unpricedCount ? (
                    <Badge variant="destructive">
                      {`${batchRun.report.unpricedCount} 张未估价云端通道（按 ¥0 计）`}
                    </Badge>
                  ) : null}
                </>
              ) : null}
            </div>
            {!batchRunning ? (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-6 w-6 text-muted-foreground"
                aria-label="关闭本章生成报表"
                disabled={generationBusy}
                onClick={() => { if (!isLedgerBusy()) clearBatchRun(ledgerKey); }}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            ) : null}
          </div>

          {!batchRunning && actionableRows.length ? (
            <div className="mt-2 space-y-1">
              {actionableRows.map((row) => (
                <div
                  key={row.targetId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-background/60 px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-medium text-foreground">{row.name}</span>
                    <span className="ml-2 text-muted-foreground">{row.statusLabel}</span>
                    {row.errorReason ? (
                      <span className="ml-2 text-destructive/90">{row.errorReason}</span>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={generationBusy || chapterSwitchLoading}
                    onClick={() => void handleRetryBatchRow(row)}
                  >
                    {pendingBatch === row.targetId ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCw className="h-3.5 w-3.5" />
                    )}
                    重试
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {derivedRun ? (
        <div className="border-b border-border/70 bg-panel/60 px-4 py-3" data-derived-chain-strip>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {derivedRunning ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  <span className="text-primary">
                    衍生链中 {derivedRun.progress.done}/{derivedRun.progress.total}
                    {derivedRun.progress.currentName ? `：${derivedRun.progress.currentName}` : ""}
                  </span>
                </>
              ) : derivedRun.report ? (
                <>
                  <span className="font-medium text-foreground">
                    {`衍生链：成 ${derivedRun.report.successCount} · 失 ${derivedRun.report.failedCount}` +
                      (derivedRun.report.skippedCount ? ` · 跳 ${derivedRun.report.skippedCount}` : "") +
                      (derivedRun.report.blockedCount ? ` · 护栏拦截 ${derivedRun.report.blockedCount}` : "") +
                      (derivedRun.report.unmatchedCount ? ` · 未匹配 ${derivedRun.report.unmatchedCount}` : "")}
                  </span>
                  <Badge variant="outline">{`落地 ${derivedRun.report.landedCount} 条 · 补父图 ${derivedRun.report.parentGeneratedCount} 张`}</Badge>
                  {derivedRun.report.alreadyCompleteCount ? (
                    <Badge variant="outline">{`已成跳过 ${derivedRun.report.alreadyCompleteCount}`}</Badge>
                  ) : null}
                  {derivedRun.report.channelCounts.length ? (
                    <Badge variant="outline">
                      {`渠道 ${derivedRun.report.channelCounts.map((c) => `${c.label}×${c.count}`).join(" · ")}`}
                    </Badge>
                  ) : null}
                  <Badge variant="outline">
                    {`本章累计 ${formatCny(derivedRun.report.spentCny)}（上限 ${formatCny(derivedRun.report.capCny)}）`}
                  </Badge>
                </>
              ) : null}
            </div>
            {!derivedRunning ? (
              <div className="flex items-center gap-1">
                {derivedExceptionRows.length ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={generationBusy || chapterSwitchLoading}
                    onClick={() => void handleRetryDerivedAll()}
                  >
                    {pendingDerived === null ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCw className="h-3.5 w-3.5" />
                    )}
                    统一重试({derivedExceptionRows.length})
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-6 w-6 text-muted-foreground"
                  aria-label="关闭衍生链报表"
                  disabled={generationBusy}
                  onClick={() => { if (!isLedgerBusy()) clearDerivedRun(ledgerKey); }}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : null}
          </div>

          {!derivedRunning && derivedExceptionRows.length ? (
            <div className="mt-2 space-y-1">
              {derivedExceptionRows.map((row) => (
                <div
                  key={row.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-background/60 px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-medium text-foreground">{`${row.parentName}·${row.state}`}</span>
                    <span className="ml-2 text-muted-foreground">{row.statusLabel}</span>
                    {row.errorReason ? (
                      <span className="ml-2 text-destructive/90">{row.errorReason}</span>
                    ) : null}
                  </div>
                  {row.status !== "unmatched" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={generationBusy || chapterSwitchLoading}
                      onClick={() => void handleRetryDerivedRow(row)}
                    >
                      {pendingDerived === row.key ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCw className="h-3.5 w-3.5" />
                      )}
                      重试
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-panel px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
        {ASSET_TYPES.map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveType(key)}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors ${
              activeType === key
                ? "bg-primary/15 font-medium text-primary"
                : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
            <span className="text-xs opacity-70">
              ({displayStats[key].ready}/{displayStats[key].total})
            </span>
          </button>
        ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {activeType === "character" && mergedVoiceStats.total > 0 ? (
          <span className="text-xs text-primary">
            参考音频 {mergedVoiceStats.assigned}/{mergedVoiceStats.total}
          </span>
        ) : null}
        {activeType === "character" ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isAutoAssigningAudio || mergedVoiceStats.total === 0 || chapterSwitchLoading}
            onClick={() => void handleAutoAssignAudio()}
          >
            {isAutoAssigningAudio ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Mic2 className="h-4 w-4" />
            )}
            自动分配音频
          </Button>
        ) : null}
        </div>
      </div>

      <div className="max-h-[560px] min-h-0 overflow-auto p-4">
        {currentRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            暂无{typeLabel(activeType)}资产，请先在「{emptyExtractStageLabel}」完成实体提取。
          </p>
        ) : (
          <div className="grid gap-2">
            {currentRowsWithStoredAssets.map((row) => (
              <AssetGenerationRow
                key={`${row.type}-${row.id}-${row.name}`}
                row={row}
                onOpenAsset={handleOpenAsset}
                onStoreAsset={handleStoreInAssetLibrary}
                isStoringAssetLibrary={storingAssetKey === assetLibraryRowKey(row)}
              />
            ))}
          </div>
        )}
      </div>

      {/* 1120 详情独立页:内嵌旧详情弹窗退役——行点击经
          detail-view store 跨 tab 下钻(openFromScriptTab),关闭详情的静默
          重跑匹配由本组件订阅 store closedAt 承接(见上方 effect) */}
      <AlertDialog
        open={Boolean(notFoundAsset)}
        onOpenChange={(open) => {
          if (!open) setNotFoundAsset(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>资产未找到</AlertDialogTitle>
            <AlertDialogDescription>
              「{notFoundAsset?.name}」在资产库中不存在。是否立即生成？
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "paid" })}
              onClick={handleGenerateSingle}
            >
              立即生成
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
