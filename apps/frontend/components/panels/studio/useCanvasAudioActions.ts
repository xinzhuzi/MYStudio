// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 画布音频动作的 React 钩(第五期第二段 WP-3,1210):给 ComfyCanvasStudio 的 sidebarActions 产出
 * 九个回调与两个取数回调(「章节音频」面板 A01–A27、单镜详情音频区 B01–B07)。钩体(取件、
 * 校验、写前重读、调 chapter-audio-io)在 canvas-audio-hooks.ts;本件持状态与在途锁、接真引擎。
 *
 * 纪律(详设 §3.7):
 *  - 状态全住 ref:取数回调在 5 秒 tick 里同步现取,不走 React 渲染节拍。
 *  - 两把在途锁互斥:章音频写在途(导入 / 绑定候选 / 数值修改 / 五种生成)与分镜音效在途
 *    (从动作受理起算:判锁通过就占上,取件、重读、取范围、生成本身与链内的选框都在途内,到处理器收尾
 *    放标记止——比设计的「取到范围起」更宽,更宽是对的)。每个处理器的次序一律先判锁、后重读:
 *    被锁挡下的处理器不重读(重读会换掉 ref 里保存的 manifest 对象,模块的分镜音效守卫比的是
 *    对象同一性,换了对象=分镜音效的结果静默丢掉)。
 *  - audio.busy 是旧页 chapterAudioBusy 那个状态位(只管画布上的键灰不灰),互斥靠上面的判锁。
 *    「重试分镜」「取消分镜」照旧页置忙,但不进在途锁、不重读 manifest。
 *  - 生成的处理器「起了就走」:交给在途状态后立即返回,不等生成完;结局经 audio.error 回画布。
 *  - 写入全在 chapter-audio-io(本件只在按谱渲染 / 翻唱收尾处调它的导入绑定函数,同旧页)。
 *  - 只经桥动作消费映射触达(用户本人点击生效),无轮询 / 定时器 / 自动调用路径。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { toast } from "sonner";
import type { RemotionChapterManifestV2 } from "@/types/remotion-workspace";
import type { BridgeAudioPanelState, BridgeShotAudioFields } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import { comfySidecarRequest } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import { comfyImageUrlToB64, persistComfyAudio, persistComfyVideosFromResult, runComfyExecute } from "@/lib/comfyui/comfy/comfy-execute";
import { getComfyWorkflowLibraryTransport } from "@/lib/comfyui/comfy/comfy-workflow-library";
import { checkSfxModelReady, notifySfxModelMissing } from "@/lib/sfx/sfx-generation-precheck";
import { tryResolveProductionEpisodeId } from "@/lib/studio/workflow-helpers";
import {
  YUE2_BGM_API_WORKFLOW_ID,
  importChapterAudioFromPath,
  runChapterBgmGenerate,
  type ChapterAudioDeps,
  type ChapterAudioOrigin,
  type ChapterBgmGenerateDeps,
} from "@/lib/studio/workbench-chapter/chapter-audio-io";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { selectCurrentShotJobForStoryboard } from "./workbench-status";
import { YUE2_BGM_LYRICS_IRON, bgmBatchInitialState, generateBgmBatch, type BgmBatchState } from "./bgm-batch";
import { YUE2_ABC_API_WORKFLOW_ID, YUE2_BGM_RENDER_API_WORKFLOW_ID, bgmScoreInitialState, bgmScoreReducer, generateBgmScore, renderBgmByScore, type BgmScoreState } from "./bgm-score";
import { YUE2_COVER_API_WORKFLOW_ID, bgmCoverInitialState, bgmCoverReducer, generateBgmCover, toBgmCoverAssetOptions, type BgmCoverState } from "./bgm-cover";
import { useBgmOrigin } from "./use-bgm-origin";
import { useRemotionQueueScope } from "./useRemotionQueueScope";
import {
  buildChapterAudioPanelState,
  captureCanvasShotSfxScope,
  generateCanvasShotSfx,
  loadChapterManifest,
  runCanvasChapterAudioBindBatch,
  runCanvasChapterAudioImport,
  runCanvasChapterAudioUpdate,
  runCanvasShotQueueAction,
  runCanvasShotSfxImport,
  shotAudioFields,
  takeCanvasChapterAudioGenerate,
  takeCanvasShotSfxGenerate,
  NO_AUDIO_CONFIG,
  type CanvasAudioActionInput,
  type CanvasShotSfxGen,
  type ChapterAudioGenerateMode,
  type ChapterAudioGenerateStash,
} from "./canvas-audio-hooks";

/** 侧栏动作面(九个回调加两个取数回调;并进 index.tsx 的 sidebarActions)。 */
export interface CanvasAudioActions {
  onChapterAudioImport: (role: string) => Promise<void>;
  onChapterAudioGenerate: (saveId: string) => Promise<void>;
  onChapterAudioBindBatch: (seed: string) => Promise<void>;
  onChapterAudioUpdate: (note: string) => Promise<void>;
  onChapterAudioDiscardBatch: () => Promise<void>;
  onChapterAudioRefreshAssets: () => Promise<void>;
  onShotSfxImport: (shotId: string) => Promise<void>;
  onShotSfxGenerate: (saveId: string) => Promise<void>;
  onShotQueueAction: (shotId: string, action: "retry" | "cancel") => Promise<void>;
  getChapterAudioPanelState: () => BridgeAudioPanelState | null;
  getShotAudioFields: (shot: { id: string }) => BridgeShotAudioFields | null;
}

const CHAPTER_BUSY = "上一笔章音频操作还在写入，等它结束再试";
const SHOT_SFX_BUSY = "上一笔分镜音效还在处理，等它结束再试";
const STALE_SCOPE = "项目或章节已切换，本次音频操作已停止";
const GENERATE_LABEL: Record<ChapterAudioGenerateMode, string> = {
  single: "执行", score: "出谱", "render-by-score": "按谱渲染", batch: "抽卡", cover: "执行",
};

type Lock = { current: symbol | null };
/** 上锁:回本次的令牌(放锁与清锁都按令牌比对,旧范围的长任务收尾时不会放掉新范围刚上的锁)。 */
function acquire(lock: Lock): symbol {
  const token = Symbol("canvas-audio");
  lock.current = token;
  return token;
}
function release(lock: Lock, token: symbol): void {
  if (lock.current === token) lock.current = null;
}

async function fetchWorkflowText(workflowId: string): Promise<string> {
  const transport = getComfyWorkflowLibraryTransport();
  if (!transport) throw new Error("工作流库通道不可用(需在桌面应用内使用)");
  return transport.content(workflowId);
}

/** 分镜音效生成的引擎依赖(旧页 SfxGenerateDialog 同款:window.sfxGenRuntime + 模型预检;缺桥=不可用)。 */
function shotSfxGen(): CanvasShotSfxGen {
  return {
    checkReady: checkSfxModelReady,
    notifyMissing: notifySfxModelMissing,
    generate: (payload) => {
      const bridge = (window as { sfxGenRuntime?: { generate: (payload: { prompt: string; seed?: number; seconds?: number; outputDir: string }) => Promise<{ status: string; outputPath?: string; code?: string; message?: string }> } }).sfxGenRuntime;
      if (!bridge) return Promise.reject(new Error("本地音效生成仅在桌面应用中可用"));
      return bridge.generate(payload);
    },
  };
}

/** 生成期间回推面板现态的四条通道与两份现读(都写 ref;调用方已按 origin 守卫过)。 */
interface GenerateUi {
  onProgress: (message: string) => void;
  onBatch: (next: BgmBatchState) => void;
  onScore: (next: BgmScoreState) => void;
  onCover: (next: BgmCoverState) => void;
  score: () => BgmScoreState;
  cover: () => BgmCoverState;
}

/** 五种生成模式:编排器各自照旧页回调接真引擎(不改编排器);入参来自暂存件,差异只在收尾。 */
async function runChapterGenerateMode(
  input: CanvasAudioActionInput,
  stash: ChapterAudioGenerateStash,
  origin: ChapterAudioOrigin,
  ui: GenerateUi,
): Promise<void> {
  const { deps } = input;
  const style = stash.style.trim();
  const isCurrent = origin.isCurrent;
  const onProgress = (message: string) => { if (origin.isCurrent()) ui.onProgress(message); };
  switch (stash.mode) {
    case "single": {
      const gen: ChapterBgmGenerateDeps = {
        defaultLyrics: YUE2_BGM_LYRICS_IRON,
        fetchWorkflowText,
        execute: runComfyExecute,
        persistAudio: persistComfyAudio,
        persistVideos: persistComfyVideosFromResult,
        onProgress,
        onToast: (level, message) => {
          if (!origin.isCurrent()) return;
          if (level === "success") toast.success(message);
          else toast.warning(message);
        },
      };
      // 提示语按定值表用「背景音乐」,不写「BGM」(界面不说内部词;这几句是画布动作触发的)
      if (await runChapterBgmGenerate(deps, { style, lyrics: stash.lyrics }, gen, origin)) toast.success("本地背景音乐已生成并绑定到本章");
      return;
    }
    case "batch": {
      const finalState = await generateBgmBatch(
        { workflowId: YUE2_BGM_API_WORKFLOW_ID, style, lyrics: stash.lyrics, count: stash.count ?? 0 },
        {
          fetchWorkflowText,
          execute: runComfyExecute,
          persistAudio: (b64, filename) => persistComfyAudio(b64, filename, origin.projectId),
          isCurrent,
          onProgress: (progress) => { if (origin.isCurrent()) ui.onProgress(progress.message); },
          onStateChange: (next) => { if (origin.isCurrent()) ui.onBatch(next); },
        },
      );
      if (!origin.isCurrent()) return;
      if (finalState.phase === "selecting") toast.success(`批量抽卡完成:已产出 ${finalState.candidates.length} 首,点选一首「绑定为背景音乐」`);
      if (finalState.error) deps.setError(finalState.error);
      return;
    }
    case "score":
    case "render-by-score": {
      const rendering = stash.mode === "render-by-score";
      ui.onScore(bgmScoreReducer(ui.score(), { type: rendering ? "render-start" : "score-start" }));
      const scoreDeps = { fetchWorkflowText, execute: runComfyExecute, isCurrent, onProgress };
      try {
        if (!rendering) {
          const abcText = await generateBgmScore({ workflowId: YUE2_ABC_API_WORKFLOW_ID, style, lyrics: stash.lyrics }, scoreDeps);
          origin.assertCurrent();
          ui.onScore(bgmScoreReducer(ui.score(), { type: "score-done", abcText }));
          toast.success("乐谱已生成:可在下方编辑谱文本,再按谱渲染绑定");
          return;
        }
        const lyrics = stash.lyrics.trim() || YUE2_BGM_LYRICS_IRON;
        const audio = await renderBgmByScore(
          { workflowId: YUE2_BGM_RENDER_API_WORKFLOW_ID, style, lyrics, abc: (stash.abcText ?? "").trim() }, scoreDeps,
        );
        if (origin.isCurrent()) ui.onProgress("写入项目并绑定为背景音乐…");
        const saved = await persistComfyAudio(audio.b64, audio.filename ?? "bgm.flac", origin.projectId);
        origin.assertCurrent();
        if (!await importChapterAudioFromPath(deps, "bgm", saved.filePath, origin) || !origin.isCurrent()) return;
        ui.onScore(bgmScoreReducer(ui.score(), { type: "render-done" }));
        toast.success("按谱渲染完成,已绑定为背景音乐");
      } catch (error) {
        // 出谱 / 按谱渲染失败保谱文本(改完可重渲),同旧页
        if (origin.isCurrent()) ui.onScore(bgmScoreReducer(ui.score(), { type: "fail", error: error instanceof Error ? error.message : String(error) }));
        throw error;
      }
      return;
    }
    case "cover": {
      const cover = ui.cover();
      const asset = cover.assets.find((item) => item.id === stash.assetId);
      if (!asset) {
        deps.setError("参考曲不在项目音频资产清单里(清单已变?请点「刷新资产」后重选)");
        return;
      }
      const finalState = await generateBgmCover(
        { workflowId: YUE2_COVER_API_WORKFLOW_ID, style, lyrics: stash.lyrics, asset },
        {
          fetchWorkflowText,
          readAudioB64: comfyImageUrlToB64,
          execute: runComfyExecute,
          persistAudio: (b64, filename) => persistComfyAudio(b64, filename, origin.projectId),
          isCurrent,
          // 基线=清单加本次选中的参考曲(画布下拉的选择随暂存件带过来)
          initialState: { ...bgmCoverInitialState, assets: cover.assets, selectedAssetId: asset.id },
          onProgress,
          onStateChange: (next) => { if (origin.isCurrent()) ui.onCover(next); },
        },
      );
      if (!origin.isCurrent()) return;
      if (finalState.phase === "done" && finalState.result) {
        ui.onProgress("写入项目并绑定为背景音乐…");
        const bound = await importChapterAudioFromPath(deps, "bgm", finalState.result.filePath, origin);
        if (!origin.isCurrent()) return;
        if (bound) toast.success("翻唱已生成并绑定为背景音乐");
      }
      if (finalState.error) deps.setError(finalState.error);
      return;
    }
  }
}

/**
 * 挂法:useCanvasAudioActions({ projectId, chapterId })(章=当前生产章)。
 * 项目 / 章守卫复用 useBgmOrigin(与旧页逐字相同);任务态挂 useRemotionQueueScope(与旧页同款)。
 */
export function useCanvasAudioActions(options: { projectId?: string; chapterId: string }): CanvasAudioActions {
  const { projectId, chapterId } = options;
  const { capture: captureOrigin, begin, version: scopeVersion } = useBgmOrigin(projectId, chapterId);
  const queueScope = useRemotionQueueScope(projectId, chapterId);
  const queueScopeRef = useRef(queueScope);
  queueScopeRef.current = queueScope;

  const manifestRef = useRef<RemotionChapterManifestV2 | null>(null);
  const statusRef = useRef("未读取");
  const busyRef = useRef(false);
  const errorRef = useRef<string | null>(null);
  const generatingRef = useRef<{ mode: Exclude<ChapterAudioGenerateMode, "cover">; message: string } | null>(null);
  const batchRef = useRef<BgmBatchState>(bgmBatchInitialState);
  const scoreRef = useRef<BgmScoreState>(bgmScoreInitialState);
  const coverRef = useRef<BgmCoverState>(bgmCoverInitialState);
  /** 章音频写在途锁(导入 / 绑定候选 / 数值修改 / 五种生成共用一把)。 */
  const chapterWriteLock = useRef<symbol | null>(null);
  /** 分镜音效在途标记(动作受理起算:判锁通过、调 run 之前就占上,取件 / 重读 / 取范围 / 生成全在它后面;绑定链自己那把锁在模块里,两个都算在途)。 */
  const shotSfxPending = useRef<symbol | null>(null);
  /** 交给模块的分镜音效在途锁(同形持件,照旧页那个 ref)。 */
  const shotSfxLock = useRef<symbol | null>(null);
  const coverAssetsRequest = useRef(0);

  // 章音频 / 分镜音效写函数的依赖包:调用时现取(范围、桥、store 都在调用那一刻读,与旧页同义)。
  const audioDeps = useCallback((): ChapterAudioDeps => {
    // 只转交、不调用:两个窗口桥原样交给模块,写入全在模块里(同函数钉:本件不直接调桥)。
    const { remotionChapterManifest: bridge, remotionQueue } = window;
    return {
      origin: captureOrigin(),
      captureOrigin,
      getManifest: () => manifestRef.current,
      setManifest: (next) => { manifestRef.current = next; },
      setStatus: (message) => { statusRef.current = message; },
      setBusy: (busy) => { busyRef.current = busy; },
      setError: (message) => { errorRef.current = message; },
      closeSession: (id) => window.remotionStudio?.closeSession(id),
      bridge: bridge!,
      remotionQueue: remotionQueue!,
      getStudioState: () => useStudioStore.getState(),
      getActiveProjectId: () => useProjectStore.getState().activeProjectId,
      updateStoryboard: (shotId, patch) => useStudioStore.getState().updateStoryboard(shotId, patch),
      shotSfxLock,
    };
  }, [captureOrigin]);
  const buildInput = useCallback((deps: ChapterAudioDeps): CanvasAudioActionInput => ({
    projectId: projectId ?? "",
    episodeId: chapterId,
    request: comfySidecarRequest,
    deps,
    pickAudioFile: () => window.studioAssets?.selectAudioFile() ?? Promise.resolve(null),
  }), [projectId, chapterId]);

  // 换项目 / 章:清现态、清锁(照旧页换范围时清状态与 shotSfxLock;旧范围的长任务由 origin 守卫自行停写)
  useLayoutEffect(() => {
    manifestRef.current = null;
    statusRef.current = "未读取";
    busyRef.current = false;
    errorRef.current = null;
    generatingRef.current = null;
    batchRef.current = bgmBatchInitialState;
    scoreRef.current = bgmScoreInitialState;
    coverRef.current = bgmCoverInitialState;
    chapterWriteLock.current = null;
    shotSfxPending.current = null;
    shotSfxLock.current = null;
    coverAssetsRequest.current += 1;
  }, [scopeVersion]);
  // 挂钩时读一次、换项目 / 章重读
  useEffect(() => {
    void loadChapterManifest(buildInput(audioDeps()));
  }, [scopeVersion, audioDeps, buildInput]);

  const ui = useRef<GenerateUi | null>(null);
  if (!ui.current) {
    ui.current = {
      onProgress: (message) => { generatingRef.current = generatingRef.current ? { ...generatingRef.current, message } : null; },
      onBatch: (next) => { batchRef.current = next; },
      onScore: (next) => { scoreRef.current = next; },
      onCover: (next) => { coverRef.current = next; },
      score: () => scoreRef.current,
      cover: () => coverRef.current,
    };
  }

  const loadCoverAssets = useCallback(async (): Promise<void> => {
    const origin = captureOrigin();
    if (!origin.isCurrent()) return;
    const request = ++coverAssetsRequest.current;
    coverRef.current = bgmCoverReducer(bgmCoverInitialState, { type: "load-assets" });
    const lister = window.studioAssets?.list;
    if (!lister) {
      coverRef.current = bgmCoverReducer(coverRef.current, { type: "fail", error: "资产库通道不可用(需在桌面应用内使用)" });
      return;
    }
    try {
      const reply = await lister({ type: "audio", limit: 200 });
      if (!origin.isCurrent() || request !== coverAssetsRequest.current) return;
      coverRef.current = bgmCoverReducer(coverRef.current, { type: "assets-loaded", assets: toBgmCoverAssetOptions(reply.items ?? []) });
    } catch (error) {
      if (!origin.isCurrent() || request !== coverAssetsRequest.current) return;
      coverRef.current = bgmCoverReducer(coverRef.current, { type: "fail", error: error instanceof Error ? error.message : String(error) });
    }
  }, [captureOrigin]);

  return useMemo(() => {
    /** 判锁(两把互斥,两个方向都挡):回一句可读原因,没挡住回 null。只读、不上锁——上锁在各处理器里同步做。 */
    const blocked = (): string | null => (chapterWriteLock.current !== null ? CHAPTER_BUSY
      : (shotSfxPending.current !== null || shotSfxLock.current !== null ? SHOT_SFX_BUSY : null));
    /** 章音频写动作的公共外壳:判锁在前 → 上锁 → begin 的 origin → 跑 → 放锁。 */
    const chapterWrite = async (run: (input: CanvasAudioActionInput, deps: ChapterAudioDeps) => Promise<void>): Promise<void> => {
      const reason = blocked();
      if (reason) throw new Error(reason);
      const token = acquire(chapterWriteLock);
      try {
        const deps: ChapterAudioDeps = { ...audioDeps(), origin: begin() };
        if (!deps.origin.isCurrent()) throw new Error(STALE_SCOPE);
        await run(buildInput(deps), deps);
      } finally {
        release(chapterWriteLock, token);
      }
    };
    /** 分镜音效动作的公共外壳:判锁在前 → 占在途标记 → 跑;正常返回=长任务已起(标记留给任务收尾放),抛错=当场放。 */
    const shotSfx = async (run: (input: CanvasAudioActionInput, token: symbol) => Promise<void>): Promise<void> => {
      const reason = blocked();
      if (reason) throw new Error(reason);
      const token = acquire(shotSfxPending);
      try {
        const deps: ChapterAudioDeps = { ...audioDeps(), origin: begin() };
        if (!deps.origin.isCurrent()) throw new Error(STALE_SCOPE);
        await run(buildInput(deps), token);
      } catch (error) {
        release(shotSfxPending, token);
        throw error;
      }
    };
    const currentChapterId = () => tryResolveProductionEpisodeId(useStudioStore.getState()) ?? "episode-1";

    return {
      onChapterAudioImport: (role) => (role === "bgm" || role === "ambience"
        ? chapterWrite((input) => runCanvasChapterAudioImport(input, role))
        : Promise.reject(new Error("未知的音频类型，只有背景音乐和环境声两种"))),
      onChapterAudioBindBatch: (seed) => chapterWrite(async (input) => {
        await runCanvasChapterAudioBindBatch({ ...input, candidates: batchRef.current.candidates }, seed);
        // 绑定成功才清抽卡结果(失败保留列表供重选 / 重试),同旧页
        batchRef.current = bgmBatchInitialState;
      }),
      onChapterAudioUpdate: (note) => chapterWrite((input) => runCanvasChapterAudioUpdate(input, note)),
      onChapterAudioDiscardBatch: async () => {
        const reason = blocked();
        if (reason) throw new Error(reason);
        batchRef.current = bgmBatchInitialState;
      },
      onChapterAudioRefreshAssets: async () => {
        // 照旧页禁用条件(翻唱在途 / 置忙 / 生成中)拦在途那一拍:重列会清掉正在用的参考曲状态
        if (coverRef.current.phase === "generating" || busyRef.current || generatingRef.current !== null) {
          throw new Error("音频操作进行中,等它结束再刷新参考曲");
        }
        await loadCoverAssets();
      },
      onChapterAudioGenerate: async (saveId) => {
        const reason = blocked();
        if (reason) throw new Error(reason);
        const token = acquire(chapterWriteLock);
        const deps: ChapterAudioDeps = { ...audioDeps(), origin: begin() };
        const origin = deps.origin;
        let input: CanvasAudioActionInput;
        let stash: ChapterAudioGenerateStash;
        try {
          if (!projectId) throw new Error("缺少项目身份，无法生成背景音乐");
          if (!origin.isCurrent()) throw new Error(STALE_SCOPE);
          input = buildInput(deps);
          stash = await takeCanvasChapterAudioGenerate(input, saveId);
          await loadChapterManifest(input);
          if (!origin.isCurrent()) throw new Error(STALE_SCOPE);
          if (!manifestRef.current) throw new Error(errorRef.current ?? NO_AUDIO_CONFIG);
        } catch (error) {
          release(chapterWriteLock, token);
          throw error;
        }
        // 起了就走:整段生成期间置忙(旧页 chapterAudioBusy 的同义),不等生成完;翻唱在途不算 bgmGenerating
        // (旧页另一个状态位 coverGenerating,画布读 cover.phase)
        if (stash.mode !== "cover") generatingRef.current = { mode: stash.mode, message: `准备${GENERATE_LABEL[stash.mode]}…` };
        busyRef.current = true;
        const panel = ui.current as GenerateUi;
        void runChapterGenerateMode(input, stash, origin, panel)
          .catch((error: unknown) => {
            if (origin.isCurrent()) errorRef.current = error instanceof Error ? error.message : String(error);
          })
          .finally(() => {
            if (origin.isCurrent()) {
              generatingRef.current = null;
              busyRef.current = false;
            }
            release(chapterWriteLock, token);
          });
      },
      onShotSfxImport: (shotId) => shotSfx(async (input, token) => {
        try {
          await runCanvasShotSfxImport(input, shotId);
        } finally {
          release(shotSfxPending, token);
        }
      }),
      onShotSfxGenerate: (saveId) => shotSfx(async (input, token) => {
        const stash = await takeCanvasShotSfxGenerate(input, saveId);
        await loadChapterManifest(input);
        if (!manifestRef.current) throw new Error(errorRef.current ?? NO_AUDIO_CONFIG);
        // 取件之后、起生成之前取范围(只允许发起时的版本写回);取不到=不起生成,原因经回执回画布
        const scope = captureCanvasShotSfxScope(input, stash.shotId);
        busyRef.current = true;
        void generateCanvasShotSfx(input, stash, shotSfxGen(), scope).finally(() => {
          if (scope.scope.isCurrent()) busyRef.current = false;
          release(shotSfxPending, token);
        });
      }),
      onShotQueueAction: async (shotId, action) => {
        // 不进在途锁、不重读 manifest(挡它没有可护的东西);置忙由模块函数照旧页做
        const shot = useStudioStore.getState().storyboards.find((item) => item.id === shotId && item.episodeId === chapterId);
        if (!shot) throw new Error(`镜 ${shotId} 不在当前章分镜(章 / 分片换代?请重开工作流)`);
        const deps = audioDeps();
        if (!deps.remotionQueue) throw new Error("渲染队列通道不可用(需在桌面应用内使用)");
        await runCanvasShotQueueAction({
          ...buildInput(deps), storyboards: [shot], jobs: queueScopeRef.current.jobs, currentShotSlots: queueScopeRef.current.currentShotSlots,
        }, shotId, action);
      },
      getChapterAudioPanelState: () => buildChapterAudioPanelState({
        chapterId,
        currentChapterId: currentChapterId(),
        projectId: projectId || undefined,
        currentProjectId: useProjectStore.getState().activeProjectId,
        manifest: manifestRef.current,
        status: statusRef.current,
        error: errorRef.current,
        // 旧页 chapterAudioBusy 那个状态位:模块置忙、章音频写在途、分镜音效在途(含生成本身)时都为真
        busy: busyRef.current || chapterWriteLock.current !== null || shotSfxPending.current !== null,
        generating: generatingRef.current,
        batch: batchRef.current,
        score: scoreRef.current,
        cover: coverRef.current,
      }),
      getShotAudioFields: (shot) => {
        if (currentChapterId() !== chapterId || (projectId && useProjectStore.getState().activeProjectId !== projectId)) return null;
        const storyboard = useStudioStore.getState().storyboards.find((item) => item.id === shot.id);
        if (!storyboard) return null;
        const scope = queueScopeRef.current;
        return shotAudioFields(storyboard, selectCurrentShotJobForStoryboard(storyboard, scope.jobs, scope.currentShotSlots));
      },
    };
  }, [audioDeps, begin, buildInput, chapterId, loadCoverAssets, projectId]);
}
