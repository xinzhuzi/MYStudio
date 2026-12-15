import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import {
  createStudioWorkflowShardedStorage,
  createStudioWorkflowWindowReadSource,
  loadStudioChapterWorkspace,
} from "@/lib/storage/project-storage";
import {
  buildAttributionContextFromState,
  chapterKeyOfDomainItem,
} from "@/lib/storage/studio-workflow-shards";
import type { StudioWorkflowReadSource } from "@/lib/storage/storage-project-sharded";
import { toast } from "sonner";
import { logEvent } from "@/lib/diagnostics/logger";
import { mergeNovelChapterWithMirror, parseNovelChapterMirror, type NovelChapterMirror } from "@/lib/studio/novel";
import { useProjectStore } from "@/stores/project/project-store";
import { createMaterialSliceActions } from "./material-slice";
import { createRunTaskSliceActions } from "./run-task-slice";
import { createImageWorkflowSliceActions } from "./image-workflow-slice";
import { createConfigSliceActions, clampEpisodeDurationMin } from "./config-slice";
import {
  inheritWorkflowStage,
  readStoredWorkflowStage,
  restoreWorkflowStage,
  workflowStageWriteCount,
} from "./workflow-stage-store";
import { createNovelSliceActions } from "./novel-slice";
import { createMemorySliceActions } from "./memory-slice";
import { createEntitySliceActions } from "./entity-slice";
import { createProductionSliceActions } from "./production-slice";
import { createSceneSegmentSliceActions } from "./scene-segment-slice";
import { createAgentWorkSliceActions } from "./agent-work-slice";
// 08-27 二期 R2:锚写入的父媒体路径改走共享候选解析(纯函数,零运行时依赖,
// 与面板 buildWorkbenchAssetMediaMap 同一取图事实源)
import { createStoryboardSliceActions } from "./storyboard-slice";
import { createContinuityAssetSliceActions } from "./continuity-asset-slice";
import {
  filterPersistedImageWorkflows,
  migrateStudioWorkflowState,
  reapInterruptedTaskLedgers,
  STUDIO_RENDERER_BOOT_TIME,
  STUDIO_WORKFLOW_PERSIST_VERSION,
  STUDIO_WORKFLOW_STORAGE_KEY,
} from "./studio-store-persistence";
import {
  loadNovelChapterMirrorForActiveProject,
  removeNovelChapterMirrorsForActiveProject,
  syncNovelChapterMirrorsForActiveProject,
  syncSourceBibleMirrorForActiveProject,
} from "./studio-store-runtime";
import { healStaleFingerprintDrift } from "./studio-store-continuity-helpers";
import type {
  AgentWorkData,
  EntityExtractionResult,
  EpisodeOutline,
  ImageWorkflowGraph,
  MediaGenerationTask,
  NovelChapter,
  ProductionTrack,
  ScriptPlan,
  StoryboardItem,
  VideoCandidate,
  SceneSegmentRecord,
} from "@/types/studio";
import type { StudioWorkflowActions, StudioWorkflowState, StudioWorkflowStore } from "./studio-store-types";

export type { StudioWorkflowState } from "./studio-store-types";
const initialState: StudioWorkflowState = {
  materials: [],
  novelChapters: [],
  activeChapterId: null,
  chapterSwitchLoading: false,
  sourceBible: "",
  agentWorkData: [],
  entityExtractions: [],
  scriptPlans: [],
  seriesBible: null,
  episodeOutlines: [],
  storyboards: [],
  continuityAssetVersions: [],
  productionTracks: [],
  videoCandidates: [],
  sceneSegments: [],
  imageWorkflows: [],
  agentRuns: [],
  mediaTasks: [],
  eventGraph: [],
  projectMemoryRecords: [],
  workflowConfig: {
    autoAnalyzeEventsOnImport: false,
    episodeDurationMin: 3,
  },
};

// 跨项目必须创建完整新默认域；JSON 数据默认值不含 action/运行时对象。
const freshStudioState = (): StudioWorkflowState => JSON.parse(JSON.stringify(initialState)) as StudioWorkflowState;
let studioOriginalActions: StudioWorkflowActions;
let studioReadSource: StudioWorkflowReadSource | null = null;
let studioMemorySource: StudioWorkflowReadSource | null = null;
const studioCanonicalConsumedSources = new WeakSet<StudioWorkflowReadSource>();
let studioHydrationAttempt = 0;
let studioMergedHydrationAttempt = 0;
let studioMergeAdmission: { attempt: number; source: StudioWorkflowReadSource } | null = null;
// E(1214):阶段位置住小存储 workflow-stage。水合读盘时一并读出来,按水合尝试号记在这里,merge 准入的那条路上放回内存
let studioStoredWorkflowStage: { attempt: number; stage: string | null } | null = null;

const currentStudioSource = (): StudioWorkflowReadSource | null => {
  const source = studioMemorySource;
  return source && source === studioReadSource
    && (source.kind === 'project-shards' || source.kind === 'project-legacy' || source.kind === 'empty')
    && source.projectId === useProjectStore.getState().activeProjectId
    ? source : null;
};
const isCurrentStudioSource = (source: StudioWorkflowReadSource): boolean => currentStudioSource() === source;

// 09-06 切章竞态守卫:快切两章时,先发的慢装载后到会把新章工作区整组回写成旧章
let studioChapterSwitchSeq = 0;

// T2(11-04) 水合竞态补存布防:zustand 5 的水合 merge 与 onRehydrateStorage 纠正写
// 都发生在 hasHydrated 置位前,分片存储的水合守卫必拒这些保存;置位后 zustand 不会
// 自动补存——窗口期存活于合并态的编辑要等下一次 setState 才落盘,之前退出即丢。
// 守卫拒写时(onHydrationSaveDropped)布防一次性 onFinishHydration,置位后用全量态
// setState 触发包装 set 的 setItem 把合并态补写落盘。同来源债务防重复;触发前先复位,
// 补存时 hasHydrated 已 true 守卫放行,至多一次回弹,不成环。
let studioHydrationResaveDebt: StudioWorkflowReadSource | null = null;
let studioHydrationResaveUnsubscribe: (() => void) | undefined;
const cancelPostHydrationResave = () => {
  studioHydrationResaveDebt = null;
  studioHydrationResaveUnsubscribe?.();
  studioHydrationResaveUnsubscribe = undefined;
};
/** 保存被丢弃只欠同项目、同读代的合并态；旧 A 债务不得借 B 水合兑现。 */
export const armPostHydrationResave = (source = studioReadSource ?? undefined): void => {
  const read = studioReadSource;
  if (!source?.projectId || !read || source.projectId !== read.projectId
    || source.generation !== read.generation || source.projectId !== useProjectStore.getState().activeProjectId
    || read.kind === 'root-legacy' || read.kind === 'damaged-preview' || read.kind === 'no-project') return;
  if (studioHydrationResaveDebt?.projectId === source.projectId
    && studioHydrationResaveDebt.generation === source.generation) return;
  cancelPostHydrationResave();
  studioHydrationResaveDebt = source;
  const fire = () => {
    const debt = studioHydrationResaveDebt;
    cancelPostHydrationResave();
    const current = currentStudioSource();
    if (!debt || !current || current.projectId !== debt.projectId || current.generation !== debt.generation) return;
    useStudioStore.setState(useStudioStore.getState());
  };
  if (useStudioStore.persist.hasHydrated()) {
    fire();
    return;
  }
  studioHydrationResaveUnsubscribe = useStudioStore.persist.onFinishHydration(fire);
};

export const useStudioStore = create<StudioWorkflowStore>()(
  persist<StudioWorkflowStore, [], [], unknown>(
    (set, get) => {
      const materialSlice = createMaterialSliceActions(set as never, get as never);
      const configSlice = createConfigSliceActions(set as never);
      const novelMirrors = {
        syncNovelChapterMirrors,
        removeNovelChapterMirrors,
        syncSourceBibleMirror: syncSourceBibleMirrorForActiveProject,
      };
      const loadChapterMirror = async (chapter: NovelChapter) => {
        // 1127 正文真源读回注入:读整份正文文件(novel/chapters/<章>.md,唯一真源)并解析,
        // 供 slice 按 design §1.1 与内存条目合并。注意:studio-workflow 章分片是工作区数据
        // (内容可被导演流程覆写为剧本稿),不是小说正文——正文真源恒为正文文件。
        // pid 缺失/读失败=fail-open 返回 null(loadNovelChapterMirror 内处理)。
        return loadNovelChapterMirrorForActiveProject(chapter);
      };
      // 弱身份只表示正文延续，不保留正文；瘦身与同正文轻索引元数据更新可继承。
      const chapterMirrorTokens = new WeakMap<NovelChapter, object>();
      // 每次调用独立捕获来源；同步订阅者可在任意 set 后切项目或开启新读代。
      const createSourceGuardedNovelSlice = (source: StudioWorkflowReadSource) => {
        const guardedSet: Parameters<typeof createNovelSliceActions>[0] = (update) => {
          if (!isCurrentStudioSource(source)) return;
          set((state) => {
            const patch = typeof update === "function" ? update(state) : update;
            // 必须在同步订阅通知前登记，内层重入不能被外层返回后的登记反盖。
            for (const chapter of patch.novelChapters ?? []) {
              if (chapterMirrorTokens.has(chapter)) continue;
              const previous = state.novelChapters.find((item) => item.id === chapter.id && item.index === chapter.index);
              // 仅函数更新可延续已有轻索引正文；重新导入的完整对象始终是新正文身份。
              const continuesSlimBody = typeof update === "function" && previous
                && typeof previous.sourceText !== "string" && typeof chapter.sourceText !== "string"
                && (chapter.sourceId ?? chapter.id) === (previous.sourceId ?? previous.id)
                && (chapter.revision ?? 1) === (previous.revision ?? 1)
                && chapter.title === previous.title && chapter.volume === previous.volume;
              const token = continuesSlimBody ? chapterMirrorTokens.get(previous) : undefined;
              chapterMirrorTokens.set(chapter, token ?? {});
            }
            return patch;
          });
        };
        const guardedGet: Parameters<typeof createNovelSliceActions>[1] = () => ({
          ...get(),
          // windowHook 经 get() 取得全 store action，不能绕过本次调用的来源守卫。
          slimNonActiveChapters: () => {
            if (!isCurrentStudioSource(source)) return false;
            return get().slimNonActiveChapters();
          },
        });
        const guardedMirrors: Parameters<typeof createNovelSliceActions>[2] = {
          syncNovelChapterMirrors: (chapters) => {
            for (const chapter of chapters) {
              if (!isCurrentStudioSource(source)) return;
              const current = get().novelChapters.find((item) => item.index === chapter.index && item.id === chapter.id);
              const token = chapterMirrorTokens.get(chapter);
              if (!current || !token || chapterMirrorTokens.get(current) !== token) continue;
              // 每次 sink 都可能同步重入；不能先过滤整批再交给内部循环。
              // 正文沿已证明的身份保留，事件/来源等元数据必须取当前轻索引（含显式清空）。
              const mirrorChapter = typeof current.sourceText === "string"
                ? current : { ...current, sourceText: chapter.sourceText };
              novelMirrors.syncNovelChapterMirrors([mirrorChapter]);
            }
          },
          removeNovelChapterMirrors: (chapters) => {
            for (const chapter of chapters) {
              if (!isCurrentStudioSource(source)) return;
              // 镜像文件按 index 命名；不同 id 恢复同一物理路径也不得删除。
              if (get().novelChapters.some((item) => item.index === chapter.index)) continue;
              novelMirrors.removeNovelChapterMirrors([chapter]);
            }
          },
          syncSourceBibleMirror: (text) => {
            if (isCurrentStudioSource(source) && get().sourceBible === text) novelMirrors.syncSourceBibleMirror(text);
          },
        };
        return createNovelSliceActions(guardedSet, guardedGet, guardedMirrors, loadChapterMirror);
      };
      const memorySlice = createMemorySliceActions(set as never, get as never);
      const entitySlice = createEntitySliceActions(set as never);
      const productionSlice = createProductionSliceActions(set, get);
      const sceneSegmentSlice = createSceneSegmentSliceActions(set as never);
      const agentWorkSlice = createAgentWorkSliceActions(set as never, get as never);
      const storyboardSlice = createStoryboardSliceActions(set as never, get as never);
      const continuityAssetSlice = createContinuityAssetSliceActions(set, get);
      const runTaskSlice = createRunTaskSliceActions(set as never, get as never);
      const imageWorkflowSlice = createImageWorkflowSliceActions(set as never, get as never);
      const store: StudioWorkflowStore = {
      ...freshStudioState(),
      addMaterial: materialSlice.addMaterial,
      deleteMaterial: materialSlice.deleteMaterial,
      bindMaterialToStoryboard: materialSlice.bindMaterialToStoryboard,
      importNovelText: (sourceText) => {
        const source = currentStudioSource();
        if (!source) return;
        createSourceGuardedNovelSlice(source).importNovelText(sourceText);
      },

      // ── 窗口化 v1（08-18-store-chapter-windowing）──
      // 非激活章瘦身为轻索引项（正文保留在章分片/镜像，切章时装载）
      slimNonActiveChapters: () => {
        const { novelChapters, activeChapterId } = get();
        if (!activeChapterId) return false;
        const hasFull = novelChapters.some((chapter) => (
          typeof chapter.sourceText === "string" && chapter.id !== activeChapterId
        ));
        if (!hasFull) return false;
        set({
          novelChapters: novelChapters.map((chapter) => {
            if (chapter.id === activeChapterId || typeof chapter.sourceText !== "string") return chapter;
            const { sourceText: _dropped, ...rest } = chapter;
            const slim = rest as NovelChapter;
            const token = chapterMirrorTokens.get(chapter);
            if (token) chapterMirrorTokens.set(slim, token);
            return slim;
          }),
        });
        return true;
      },

      // 切章：装载目标章工作区（该章分片+shared 桶），保留无章归属条目，前章数据已被各次 set() 落盘
      switchChapter: async (chapterId) => {
        let source = currentStudioSource();
        if (!source) return;
        const pid = source.projectId;
        const current = get();
        if (!current.novelChapters.some((chapter) => chapter.id === chapterId)) return;
        if (current.activeChapterId === chapterId) return;
        const switchSeq = ++studioChapterSwitchSeq;
        // R1（A批）：装载中标志——ScriptTab 据此禁用生成/审核/可编辑并显示装载中；
        // 竞速下只有最新一次装载负责清位（finally 内 seq 校验），先发过期装载不清
        set({ chapterSwitchLoading: true });
        try {
        let loaded: Awaited<ReturnType<typeof loadStudioChapterWorkspace>> = null;
        if (pid) {
          try {
            loaded = await loadStudioChapterWorkspace(pid, chapterId);
          } catch (error) {
            // R2（A批）：装载失败 fail-closed——不回退无正文索引条目（瘦身条目无
            // sourceText 会被判「原创」照常组装），也不翻转激活章（保持在原章）；
            // toast 明示错误。过期装载（期间又有切章）静默，由最新一次装载负责提示。
            console.warn("[StudioStore] 章节工作区装载失败，保持在原章:", error);
            if (switchSeq === studioChapterSwitchSeq && isCurrentStudioSource(source)) {
              toast.error(
                `章节工作区装载失败，已停留在原章：${error instanceof Error ? error.message : String(error)}`,
              );
            }
            return;
          }
        }
        if (switchSeq !== studioChapterSwitchSeq || !isCurrentStudioSource(source)) return;
        // G1 前章并入(design §1.3):agentWorkData 按章归属,切到第 N 章会把第 N-1 章
        // scriptDraft 逐出内存(F4),「上一集剧本」原料断链;用同一装载器二次装载目标章的
        // 前一章,仅并入其 agentWorkData(其余域不取,内存增量=前章工作区一小块);
        // 失败/无分片静默跳过(该节实发链本有非空守卫,缺失=不注入)。前章条目下次切章按
        // episodeId 归属照常逐出;保存按条目 episodeId 归前章分片,无错写风险(F9)。
        let previousLoaded: Awaited<ReturnType<typeof loadStudioChapterWorkspace>> = null;
        // A sampled packet already carries the real predecessor; legacy alone rereads.
        if (pid && !loaded?.windowRead) {
          const targetIndex = current.novelChapters.findIndex((chapter) => chapter.id === chapterId);
          const previousChapter = targetIndex > 0 ? current.novelChapters[targetIndex - 1] : undefined;
          if (previousChapter) {
            try {
              previousLoaded = await loadStudioChapterWorkspace(pid, previousChapter.id);
            } catch {
              // 前章装载失败静默跳过:缺失=不注入上一集剧本节(design §1.3)
            }
          }
        }
        if (switchSeq !== studioChapterSwitchSeq || !isCurrentStudioSource(source)) return;
        // 1127 正文真源对齐（design §1.1）：两次装载之后、第一次 switchSeq 校验之前读
        // 正文文件。多出的这一次 await 在快照 latest 与 seq 校验之前，原有竞态守卫不受
        // 影响（镜像读取期间发起的更新切章会让本次装载在校验处过期早退）。文件读不到
        // =null（fail-open，只按装载到的分片走）。
        let switchMirror: NovelChapterMirror | null = null;
        const switchTarget = current.novelChapters.find((chapter) => chapter.id === chapterId);
        if (loaded?.windowRead) {
          const raw = loaded.windowRead.canonical?.raw;
          switchMirror = typeof raw === "string" ? parseNovelChapterMirror(raw) : null;
        } else if (pid && switchTarget) {
          switchMirror = await loadNovelChapterMirrorForActiveProject(switchTarget);
        }
        // await 期间又有切章发起:本次装载已过期,不得回写(目标章+前章装载段+镜像读取段均受此守卫)
        if (switchSeq !== studioChapterSwitchSeq || !isCurrentStudioSource(source)) return;
        // R3（A批）：快照后移——state 快照（:285 的 current）早于两次 await，装载完成后
        // 若仍按过期快照整体覆盖，装载期写入（在途流式落库/用户编辑旧章字段/对目标章的
        // 中途保存）会被回滚。装载完成（且仍是最新一次切章）后取最新 state 按字段合并：
        // 共享条目与章列表按最新读，装载期写入不丢。
        const latest = get();
        const latestAttributionContext = buildAttributionContextFromState(
          latest as unknown as Record<string, unknown>,
        );
        const previousAgentWorkData = loaded?.windowRead
          ? loaded.windowRead.previousAgentWorkData : previousLoaded?.domains.agentWorkData;
        const activeChapter = (loaded?.novelChapter as NovelChapter | undefined)
          ?? latest.novelChapters.find((chapter) => chapter.id === chapterId);
        if (!activeChapter) return;
        // 1127 file-wins 对齐：装载条目与正文文件合并——轻索引条目（无正文）正文/元数据
        // 全取文件；条目已有正文且库内修订号严格大于文件修订号（两边都有）=「App 刚保存、
        // 文件写回未落盘」保留库内；其余以文件为准。事件字段只补库内空缺。合并后再走
        // D1 预警（文件救回正文即不误报）与下方原有 set()。
        const { chapter: alignedChapter, changed: switchAlignedChanged, changedFields: switchAlignedFields } = switchMirror
          ? mergeNovelChapterWithMirror(activeChapter, switchMirror, "file-wins")
          : { chapter: activeChapter, changed: false, changedFields: [] as string[] };
        if (switchAlignedChanged) {
          // R5/AC7（design §1.1 入口 2）：切章对齐与启动对齐同规——合并真取到文件内容
          // 即记 chapterTextReconciled（category:storage / level:warn，上下文含 chapterId
          // 与 changedFields）；「库内修订号更新保留库内」时 merge 无变化，不记日志。
          void logEvent({
            level: "warn",
            category: "storage",
            operationId: "chapterTextReconciled",
            message: "切章对齐：目标章正文与正文文件不一致，已按正文文件回填",
            context: { chapterId, changedFields: switchAlignedFields },
          });
        }
        // D1（livefire18 腿3①）：装载成功但文丢预警——R2 fail-closed 只盖「装载抛错」，
        // 这里盖「装载成功但正文空」：激活章定谳后 sourceText 空/blank，而装载前
        // 内存同章仍有非 blank 正文 → G1 类静默丢文（章会被误判「原创」照常组装）。
        // 盘上侧（diskSourceText）为防御性冗余而非独立触发侧（livefire18 深度
        // review 定谳）：activeChapter 优先取盘上章条目，盘上非 blank 即无丢文、
        // 预警首句已假 ⇒ 盘上侧恒只在「无 pid/盘上缺条目」时为空串，判定侧实际
        // 恒为内存同章；保留取值仅为与内存侧对称的纵深防御。仅落诊断 warn 不改
        // 装载语义；logEvent 全 try/catch 永不炸产线。两侧取值均按「trim 非空才
        // 有效」——空白串不得短路掉另一侧（负例专测：studio-store.test.ts
        // 「D1 负例:空白串不算正文」）。
        const diskChapter = loaded?.novelChapter as NovelChapter | undefined;
        const diskSourceText = typeof diskChapter?.sourceText === "string" && diskChapter.sourceText.trim()
          ? diskChapter.sourceText
          : "";
        const memorySourceText = latest.novelChapters.find((chapter) => chapter.id === chapterId)?.sourceText;
        const sourceTextBeforeSwitch =
          diskSourceText
          || (typeof memorySourceText === "string" && memorySourceText.trim() ? memorySourceText : "");
        if (!alignedChapter.sourceText?.trim() && sourceTextBeforeSwitch) {
          void logEvent({
            level: "warn",
            category: "storage",
            operationId: "chapterSwitch.sourceTextLost",
            message: "章节工作区装载成功但正文缺失（装载前同章仍有正文）",
            context: { chapterId, projectId: pid },
          });
        }
        const mergeWindow = (key: keyof StudioWorkflowState, loadedItems: unknown) => {
          const latestItems = latest[key] as unknown[];
          const chapterKeyOf = (item: unknown) =>
            chapterKeyOfDomainItem(key, item, latestAttributionContext);
          if (!Array.isArray(loadedItems)) {
            return latestItems.filter((item) => chapterKeyOf(item) === null);
          }
          // P3（10-15 livefire18）读侧去重：loadedIds 提前构建，shared 分支并入同一
          // 去重——id 已在盘上装载集的 shared（unattributed）条目以盘上为准，内存副本
          // 不再双份，掐断切章泵源（活体：videoCandidates 7id×128 / imageWorkflows
          // 14id×128，每次切章该 id ×2 忠实落盘循环放大）。loaded 数组内部的存量重复
          // 由写侧压实（planStudioWorkflowShards 按 id 压实）借每-50-保存全量自愈清淤。
          const itemIdOf = (item: unknown) => (item as { id?: unknown })?.id ?? null;
          const loadedIds = new Set(
            loadedItems.map((item) => itemIdOf(item)),
          );
          const shared = latestItems.filter((item) => {
            if (chapterKeyOf(item) !== null) return false;
            const itemId = itemIdOf(item);
            return itemId === null || !loadedIds.has(itemId);
          });
          // 装载期对目标章的新写入（分片读像里没有的条目）一并保留，按 id 去重防双份
          const midLoadTargetWrites = latestItems.filter((item) => {
            const itemId = itemIdOf(item);
            if (itemId !== null && loadedIds.has(itemId)) return false;
            return chapterKeyOf(item) === chapterId;
          });
          return [...shared, ...loadedItems, ...midLoadTargetWrites];
        };
        const windowPatch = {
          activeChapterId: chapterId,
          novelChapters: latest.novelChapters.map((chapter) => (
            chapter.id === chapterId
              ? alignedChapter
              : { ...chapter, sourceText: undefined }
          )),
          storyboards: mergeWindow("storyboards", loaded?.domains.storyboards) as StoryboardItem[],
          scriptPlans: mergeWindow("scriptPlans", loaded?.domains.scriptPlans) as ScriptPlan[],
          episodeOutlines: mergeWindow("episodeOutlines", loaded?.domains.episodeOutlines) as EpisodeOutline[],
          mediaTasks: mergeWindow("mediaTasks", loaded?.domains.mediaTasks) as MediaGenerationTask[],
          productionTracks: mergeWindow("productionTracks", loaded?.domains.productionTracks) as ProductionTrack[],
          videoCandidates: mergeWindow("videoCandidates", loaded?.domains.videoCandidates) as VideoCandidate[],
          sceneSegments: mergeWindow("sceneSegments", loaded?.domains.sceneSegments) as SceneSegmentRecord[],
          // 10-14 livefire17 D4:实体提取集随窗——章归属域(studio-workflow-shards.ts
          // :97-100 chapterId??episodeId 直接归属)唯一漏网,合并集补齐后与分片规则一一对应
          entityExtractions: mergeWindow("entityExtractions", loaded?.domains.entityExtractions) as EntityExtractionResult[],
          agentWorkData: [
            ...mergeWindow("agentWorkData", loaded?.domains.agentWorkData),
            ...(Array.isArray(previousAgentWorkData) ? previousAgentWorkData : []),
          ] as AgentWorkData[],
          imageWorkflows: mergeWindow("imageWorkflows", loaded?.domains.imageWorkflows) as ImageWorkflowGraph[],
        };
        if (switchSeq !== studioChapterSwitchSeq || !isCurrentStudioSource(source)) return;
        if (loaded?.windowRead) {
          // Construct before minting: native replacement commits this reference
          // before notifying subscribers, so a thrown/reentrant subscriber must
          // not relabel the installed window. Persistence sees the same new source.
          const nextWindow: StudioWorkflowStore = { ...get(), ...windowPatch };
          source = createStudioWorkflowWindowReadSource(loaded.windowRead);
          cancelPostHydrationResave();
          studioReadSource = source;
          studioMemorySource = source;
          set(nextWindow, true);
        } else {
          set(windowPatch);
        }
        if (isCurrentStudioSource(source)) get().rebuildTracks();
        } finally {
          // R1：装载结束（完成/失败/过期早退）清装载中标志——竞速下仅最新一次装载清位；来源被同项目别处换掉（如保存重试采纳新读来源）时本次装载作废，位照样得清，否则视图停在「装载中」。
          if (switchSeq === studioChapterSwitchSeq) {
            if (!isCurrentStudioSource(source) && source.projectId === useProjectStore.getState().activeProjectId) toast.info('项目已重新装载，刚才那次章节切换已取消，请重新选择章节。');
            set({ chapterSwitchLoading: false });
          }
        }
      },
      // 1127 启动对齐(design §1.1):激活章与正文文件做一次 file-wins 对齐。有变化 set()
      // 回填并写诊断日志 chapterTextReconciled——随后的一次保存会把激活章的库内分片重写成
      // 与文件一致。无变化/文件缺失/无激活章均不动(fail-open),返回 null。
      reconcileActiveChapterText: async () => {
        const source = currentStudioSource();
        if (!source) return null;
        const { novelChapters, activeChapterId } = get();
        if (!activeChapterId) return null;
        const chapter = novelChapters.find((item) => item.id === activeChapterId);
        if (!chapter) return null;
        const mirror = await loadNovelChapterMirrorForActiveProject(chapter);
        if (!mirror || !isCurrentStudioSource(source) || get().activeChapterId !== activeChapterId) return null;
        const latestChapter = get().novelChapters.find((item) => item.id === activeChapterId);
        if (!latestChapter) return null;
        const { chapter: merged, changed, changedFields } = mergeNovelChapterWithMirror(
          latestChapter,
          mirror,
          "file-wins",
        );
        if (!changed) return null;
        set((state) => ({
          novelChapters: state.novelChapters.map((item) => (
            item.id === activeChapterId ? merged : item
          )),
        }));
        void logEvent({
          level: "warn",
          category: "storage",
          operationId: "chapterTextReconciled",
          message: "启动对齐：激活章正文与正文文件不一致，已按正文文件回填",
          context: { chapterId: activeChapterId, changedFields },
        });
        return merged;
      },
      appendNovelText: (sourceText, sourceName) => {
        const source = currentStudioSource();
        if (!source) return;
        createSourceGuardedNovelSlice(source).appendNovelText(sourceText, sourceName);
      },
      replaceNovelText: (sourceText, sourceName) => {
        const source = currentStudioSource();
        if (!source) return;
        createSourceGuardedNovelSlice(source).replaceNovelText(sourceText, sourceName);
      },
      updateNovelChapter: (id, updates) => {
        const source = currentStudioSource();
        if (!source) return;
        createSourceGuardedNovelSlice(source).updateNovelChapter(id, updates);
      },
      ensureNovelChapterBody: async (chapterId) => {
        const source = currentStudioSource();
        if (!source) return null;
        // slice 在 loader await 后才 set，甚至 null 分支还会返回旧 existing。
        // 每次调用单独绑定 set，外层 await 后再核一次，覆盖这些微任务边界。
        const guardedSet: Parameters<typeof createNovelSliceActions>[0] = (update) => {
          if (isCurrentStudioSource(source)) {
            (set as unknown as Parameters<typeof createNovelSliceActions>[0])(update);
          }
        };
        const guardedSlice = createNovelSliceActions(guardedSet, get as never, novelMirrors, loadChapterMirror);
        const chapter = await guardedSlice.ensureNovelChapterBody(chapterId);
        return isCurrentStudioSource(source) ? chapter : null;
      },
      saveSourceBible: (text) => {
        const source = currentStudioSource();
        if (!source) return;
        createSourceGuardedNovelSlice(source).saveSourceBible(text);
      },
      setWorkflowConfig: configSlice.setWorkflowConfig,

      startAgentRun: runTaskSlice.startAgentRun,
      finishAgentRun: runTaskSlice.finishAgentRun,
      failAgentRun: runTaskSlice.failAgentRun,
      cancelAgentRun: runTaskSlice.cancelAgentRun,
      retryAgentRun: runTaskSlice.retryAgentRun,
      startMediaTask: runTaskSlice.startMediaTask,
      finishMediaTask: runTaskSlice.finishMediaTask,
      failMediaTask: runTaskSlice.failMediaTask,
      cancelMediaTask: runTaskSlice.cancelMediaTask,
      retryMediaTask: runTaskSlice.retryMediaTask,
      retryFailedMediaTasks: runTaskSlice.retryFailedMediaTasks,

      rebuildProjectMemoryFromChapters: memorySlice.rebuildProjectMemoryFromChapters,
      retrieveProjectMemory: memorySlice.retrieveProjectMemory,
      purgeProjectMemory: memorySlice.purgeProjectMemory,

      saveAgentWorkData: agentWorkSlice.saveAgentWorkData,

      saveEntityExtraction: entitySlice.saveEntityExtraction,
      saveScriptPlan: entitySlice.saveScriptPlan,
      saveSeriesBible: entitySlice.saveSeriesBible,
      saveEpisodeOutline: entitySlice.saveEpisodeOutline,

      addStoryboard: storyboardSlice.addStoryboard,

      replaceContinuityAssetVersions: continuityAssetSlice.replaceContinuityAssetVersions,
      reviewContinuityAssetVersionHuman: continuityAssetSlice.reviewContinuityAssetVersionHuman,

      replaceStoryboardsForEpisode: storyboardSlice.replaceStoryboardsForEpisode,
      updateStoryboard: storyboardSlice.updateStoryboard,
      writeStoryboardAudio: storyboardSlice.writeStoryboardAudio,
      reviewStoryboardHuman: storyboardSlice.reviewStoryboardHuman,
      reviewStoryboardImage: storyboardSlice.reviewStoryboardImage,
      reviewStoryboardVideo: storyboardSlice.reviewStoryboardVideo,
      restoreStoryboardVideo: storyboardSlice.restoreStoryboardVideo,
      writeStoryboardVlmReview: storyboardSlice.writeStoryboardVlmReview,
      bindStoryboardMedia: storyboardSlice.bindStoryboardMedia,
      setStoryboardKeyframes: storyboardSlice.setStoryboardKeyframes,

      createImageWorkflow: imageWorkflowSlice.createImageWorkflow,
      upsertImageWorkflow: imageWorkflowSlice.upsertImageWorkflow,
      updateImageWorkflow: imageWorkflowSlice.updateImageWorkflow,
      deleteImageWorkflow: imageWorkflowSlice.deleteImageWorkflow,
      applyImageWorkflowResultToStoryboard: imageWorkflowSlice.applyImageWorkflowResultToStoryboard,
      applyImageWorkflowResultToAsset: imageWorkflowSlice.applyImageWorkflowResultToAsset,

      createStoryboardsFromChapters: productionSlice.createStoryboardsFromChapters,
      rebuildTracks: productionSlice.rebuildTracks,
      updateTrack: productionSlice.updateTrack,
      addVideoCandidate: productionSlice.addVideoCandidate,
      updateVideoCandidate: productionSlice.updateVideoCandidate,
      selectVideoCandidate: productionSlice.selectVideoCandidate,
      deleteVideoCandidate: productionSlice.deleteVideoCandidate,
      recordVideoCandidateMachineCheck: productionSlice.recordVideoCandidateMachineCheck,
      registerSceneSegment: sceneSegmentSlice.registerSceneSegment,
      removeSceneSegment: sceneSegmentSlice.removeSceneSegment,

      resetStudioWorkflow: () => set(freshStudioState()),
      };
      studioOriginalActions = Object.fromEntries(
        Object.entries(store).filter(([, value]) => typeof value === "function"),
      ) as StudioWorkflowActions;
      return store;
    },
    {
      name: STUDIO_WORKFLOW_STORAGE_KEY,
      // 保存以 createJSONStorage 提交的序列化快照为准，避免排队期间混入后续 live 状态。
      // isHydrated 延迟求值，避免 project-storage 反向 import 成环。
      storage: (() => {
        const storage = createJSONStorage<unknown>(() => createStudioWorkflowShardedStorage(STUDIO_WORKFLOW_STORAGE_KEY, {
        // T4 水合竞态守卫：启动/切项目 rehydrate 窗口内的保存是盲写（空态+误建
        // free 图会清空 manifest 章索引），storage 层 fail-closed 拒写
        isHydrated: (): boolean => useStudioStore.persist.hasHydrated(),
        // T2(11-04)：守卫拒写时布防水合后补存（见 armPostHydrationResave 注释）
        onHydrationSaveDropped: armPostHydrationResave,
        getReadOwnership: () => ({ memory: studioMemorySource, read: studioReadSource }),
        // P3 一键重试:重读得到的新凭证铸成新来源,读与内存两侧必须同一对象;不动内存状态。
        adoptRecoveredWindowRead: (response) => {
          if (response.projectId !== useProjectStore.getState().activeProjectId) return;
          const source = createStudioWorkflowWindowReadSource(response);
          cancelPostHydrationResave();
          studioReadSource = studioMemorySource = source;
        },
        requestResave: () => { useStudioStore.setState(useStudioStore.getState()); },
        getActiveChapterId: (): string | null | undefined => useStudioStore.getState().activeChapterId,
        onReadSource: (source) => {
          if (studioReadSource && source.generation < studioReadSource.generation) return;
          if (studioReadSource?.generation !== source.generation) cancelPostHydrationResave();
          studioReadSource = source;
          if (source.kind === 'pending') {
            // 新读代使旧切章失效；即使本轮读失败，也不能留下永久装载中。
            // 初次自动水合发生于 store 导出前，清瞬态位延后一微任务。
            queueMicrotask(() => {
              if (studioReadSource === source && source.projectId === useProjectStore.getState().activeProjectId
                && useStudioStore.getState().chapterSwitchLoading) {
                useStudioStore.setState({ chapterSwitchLoading: false });
              }
            });
          }
        },
        }));
        if (!storage) return storage;
        return {
          ...storage,
          getItem: async (name: string) => {
            const attempt = studioHydrationAttempt;
            const result = storage.getItem(name);
            const started = studioReadSource;
            // E(1214):小存储的读与大店铺的读同一拍发起。记下发起时的阶段写入次数——读回来以后又写过阶段
            // (读盘期间点了一下),读到的就是旧值,不记这份读数,内存里留着读盘期间写进去的那个
            const stageWrites = workflowStageWriteCount();
            const storedStage = readStoredWorkflowStage();
            const envelope = await result;
            const completed = studioReadSource;
            if (attempt === studioHydrationAttempt && started && completed
              && started.generation === completed.generation && completed.kind !== 'pending') {
              studioMergeAdmission = { attempt, source: completed };
            }
            const stage = await storedStage;
            if (attempt === studioHydrationAttempt && workflowStageWriteCount() === stageWrites) {
              studioStoredWorkflowStage = { attempt, stage };
            }
            return envelope;
          },
        };
      })(),
      version: STUDIO_WORKFLOW_PERSIST_VERSION,
      // R1（A批）：chapterSwitchLoading 是瞬态位，不落盘——若持久化，「杀进程于切章中」
      // 会在下次启动水合出 true，生成/审核/可编辑被恒禁用且无恢复入口
      partialize: (state) => {
        const { chapterSwitchLoading: _transientLoading, ...rest } = state;
        // E(1214):阶段位置住小存储 workflow-stage,大店铺的存盘快照不带它(水合之后内存里本就没有,这里兜底)
        if (!("workflowStage" in rest.workflowConfig)) return rest as StudioWorkflowStore;
        const { workflowStage: _workflowStage, ...workflowConfig } = rest.workflowConfig;
        return { ...rest, workflowConfig } as StudioWorkflowStore;
      },
      migrate: (persistedState) => migrateStudioWorkflowState(persistedState),
      merge: (persistedState, currentState) => {
        const admission = studioMergeAdmission;
        studioMergeAdmission = null;
        const source = studioReadSource;
        if (!admission || admission.attempt !== studioHydrationAttempt || admission.source !== source) return currentState;
        // latest read 之外还核 router：切到 C 但尚未发起 C 水合时，B 不得回写。
        if (!source || source.kind === 'pending'
          || source.projectId !== useProjectStore.getState().activeProjectId) return currentState;
        const unassigned = source.kind === 'root-legacy' || source.kind === 'no-project';
        const sameProject = !unassigned && studioMemorySource?.projectId === source.projectId
          && studioMemorySource.kind !== 'root-legacy' && studioMemorySource.kind !== 'no-project';
        const base = sameProject ? currentState : { ...freshStudioState(), ...studioOriginalActions };
        const persisted = !unassigned && persistedState && typeof persistedState === "object"
          ? persistedState as Partial<StudioWorkflowState>
          : {};
        // 存量钳制：单集参考时长上限 3 分钟，老版本写过的超限值（如 8）水合即归一
        const persistedConfig = persisted.workflowConfig;
        // E(1214):阶段位置改住小存储。大店铺存盘里的旧值只在这一步用一次(小存储没有值时继承),不再进内存
        const persistedConfigRest: NonNullable<typeof persistedConfig> = { ...persistedConfig };
        const legacyStage = typeof persistedConfigRest.workflowStage === "string" ? persistedConfigRest.workflowStage : null;
        delete persistedConfigRest.workflowStage;
        // 水合收割(1016 控制球僵尸徽章修复):上一会话退出时卡在
        // queued/running 的台账没有在途 runner 会再落终态,水合即改判
        // failed(应用重启，任务中断),否则徽章计数永久挂死
        const reapedLedgers = reapInterruptedTaskLedgers({
          agentRuns: persisted.agentRuns,
          mediaTasks: persisted.mediaTasks,
          bootTime: STUDIO_RENDERER_BOOT_TIME,
        });
        if (reapedLedgers.reapedCount > 0) {
          console.warn(
            `[studio-workflow] 水合收割 ${reapedLedgers.reapedCount} 条上一会话中断的任务(queued/running → failed)`,
          );
        }
        const merged = {
          ...base,
          ...persisted,
          ...(reapedLedgers.agentRuns !== undefined
            ? { agentRuns: reapedLedgers.agentRuns }
            : {}),
          ...(reapedLedgers.mediaTasks !== undefined
            ? { mediaTasks: reapedLedgers.mediaTasks }
            : {}),
          // W1(1112 验尸 .trellis/tasks/11-12-storyboard-asset-refchain-repair):
          // 水合自愈——分片里的 sourceFingerprint 是上次 merge 存档的快照串,
          // 离线 CLI 直写分片(update-storyboards-voice / 手术脚本)改指纹内字段
          // 却不重算指纹也不置 stale,快照永久滞旧。存档指纹≠现算指纹且已有产出
          // ⇒ 水合即标脏,裸写遗留的「脏而未标」不再穿过应用侧比对。
          ...(Array.isArray(persisted.storyboards)
            ? { storyboards: healStaleFingerprintDrift(persisted.storyboards) }
            : {}),
          ...(persistedConfig
            ? {
                workflowConfig: {
                  ...persistedConfigRest,
                  ...("episodeDurationMin" in persistedConfig
                    ? { episodeDurationMin: clampEpisodeDurationMin(persistedConfig.episodeDurationMin) }
                    : {}),
                },
              }
            : {}),
          imageWorkflows: filterPersistedImageWorkflows(persisted.imageWorkflows),
          chapterSwitchLoading: false,
          ...studioOriginalActions,
        };
        const canonical = source.windowRead?.canonical;
        if (canonical && canonical.chapterId === merged.activeChapterId) {
          const activeChapter = merged.novelChapters.find((chapter) => chapter.id === canonical.chapterId);
          if (activeChapter) {
            const mirror = canonical.raw === null ? null : parseNovelChapterMirror(canonical.raw);
            if (mirror) {
              const aligned = mergeNovelChapterWithMirror(activeChapter, mirror, "file-wins");
              if (aligned.changed) {
                merged.novelChapters = merged.novelChapters.map((chapter) => (
                  chapter.id === canonical.chapterId ? aligned.chapter : chapter
                ));
                void logEvent({
                  level: "warn", category: "storage", operationId: "chapterTextReconciled",
                  message: "启动对齐：激活章正文与正文文件不一致，已按正文文件回填",
                  context: { chapterId: canonical.chapterId, changedFields: aligned.changedFields },
                });
              }
            }
            studioCanonicalConsumedSources.add(source);
          }
        }
        // E(1214):阶段位置放回内存,与该项目的数据同一拍落地。小存储的读数与这次水合对得上才用;
        // 小存储没有值而大店铺存盘里有旧值,继承旧值并写进小存储一次。没有项目号的来源阶段回默认。
        const storedStage = studioStoredWorkflowStage;
        studioStoredWorkflowStage = null;
        if (unassigned) {
          restoreWorkflowStage(undefined, undefined);
        } else if (storedStage && storedStage.attempt === admission.attempt) {
          const stageProjectId = source.projectId ?? undefined;
          restoreWorkflowStage(stageProjectId, storedStage.stage ?? legacyStage ?? undefined);
          if (storedStage.stage === null && legacyStage !== null && stageProjectId) {
            inheritWorkflowStage(stageProjectId, legacyStage);
          }
        }
        // 构造失败时 Zustand 尚未替换内存，来源也必须保留在上一已合并项目。
        studioMemorySource = source;
        studioMergedHydrationAttempt = admission.attempt;
        return merged;
      },
      // 窗口化 v1：legacy 全量水合后锚定激活章并瘦身（下次保存即写 manifest 轻索引）
      onRehydrateStorage: () => {
        const attempt = ++studioHydrationAttempt;
        studioMergeAdmission = null;
        return (state) => {
        const source = currentStudioSource();
        if (!state || studioMergedHydrationAttempt !== attempt || !source) return;
        if (!state.activeChapterId) {
          const chapters = state.novelChapters ?? [];
          const firstFull = chapters.find((chapter) => typeof chapter.sourceText === "string");
          if (!firstFull) return;
          useStudioStore.setState({ activeChapterId: firstFull.id });
          if (!isCurrentStudioSource(source)) return;
          useStudioStore.getState().slimNonActiveChapters();
        }
        // 1127 启动对齐（design §1.1 入口 1）：回调末尾一律对激活章做一次正文文件
        // 对齐——常态水合（activeChapterId 随 partialize 持久化）与 legacy 锚定两路
        // 都覆盖（R5/AC7）；无激活章时 action 自身安全早退，零副作用。
        if (isCurrentStudioSource(source) && !studioCanonicalConsumedSources.has(source)) {
          void useStudioStore.getState().reconcileActiveChapterText();
        }
        };
      },
    },
  ),
);

/**
 * B(1215):fatal 保存失败时给用户一条真出路——把当前内存态落成救援文件(JSON)。
 * 信封与 persist 完全同源:partialize 与 version 都从 persist 选项取,输出
 * `{"state": partialize(get()),"version": …}`——与每次自动存盘写出的字符串同构,
 * 去掉的字段(chapterSwitchLoading、workflowConfig.workflowStage)随 partialize 走,
 * 这里不另列一份清单,也不写任何存盘/分片。
 */
export const serializeStudioRescueSnapshot = (): string => {
  const options = useStudioStore.persist.getOptions();
  const state = (options.partialize ?? ((value: StudioWorkflowStore) => value))({ ...useStudioStore.getState() });
  return JSON.stringify({ state, version: options.version ?? STUDIO_WORKFLOW_PERSIST_VERSION });
};

function syncNovelChapterMirrors(chapters: NovelChapter[]) {
  syncNovelChapterMirrorsForActiveProject(chapters);
}

function removeNovelChapterMirrors(chapters: NovelChapter[]) {
  removeNovelChapterMirrorsForActiveProject(chapters);
}
