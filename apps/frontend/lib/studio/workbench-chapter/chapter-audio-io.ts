/**
 * 章节音频与分镜音效的写函数(第五期第二段 WP-1,1210):从旧工作台页
 * components/panels/studio/WorkbenchTab.tsx 的组件闭包里逐字抽出——章级共享音频的写口 /
 * 导入绑定 / 数值修改,分镜音效的取范围与绑定链,本地生成 BGM,重试 / 取消分镜。旧页与画布
 * 音频入口的宿主钩各包一层薄壳,调的是这一份逻辑(AC-21.3「同一个保存函数」)。
 *
 * 纪律:
 *  - 零行为变化:函数体与旧页原段逐行相同,只把闭包变量换成 deps 字段、origin 换成参数
 *    (缺省 deps.origin);setter 的调用位置与次序不变。
 *  - 本件在 lib 层,只 import lib/ 与 types/。panels 层的东西(YUE2_BGM_LYRICS_IRON、
 *    runComfyExecute、persistComfyAudio、提示、取库通道)一律经 gen 注入,不 import
 *    (分层门:lib→components 是禁止边);studio store、项目 store 不进本件,经 deps 现取。
 *  - 桥可能缺席(非桌面环境、测试):deps.bridge / deps.remotionQueue 的类型按「在场」写,
 *    运行时缺席仍是 undefined,由逐字搬入的守卫接住(if (!bridge …) / if (!queue) return;)。
 */
import type { StoryboardItem } from "@/types/studio";
import type { RemotionChapterAudioBindingV2, RemotionChapterManifestV2 } from "@/types/remotion-workspace";
import {
  createRemotionAudioBindingFingerprint,
  createRemotionChapterManifestFingerprint,
} from "@/lib/studio/remotion/remotion-audio-fingerprint";
import { unwrapComfyApiGraph } from "@/lib/comfyui/comfy/comfy-workflow-import";
import type { runComfyExecute } from "@/lib/comfyui/comfy/comfy-execute";
import { tryResolveProductionEpisodeId } from "@/lib/studio/workflow-helpers";

/** 库内 YuE2 BGM API 工作流(repo 源只读 id;桥模板格式,画布侧栏不可见)。 */
export const YUE2_BGM_API_WORKFLOW_ID = "repo:3_声音/Yue2/yue2-bgm-纯音乐-lora版-api.json";
/** 09-20 实弹定稿的纯音乐构图默认值(风格与歌词五标签铁律,照库工作流原值)。 */
export const YUE2_BGM_STYLE_DEFAULT = "guzheng and bamboo flute, serene traditional chinese instrumental, pentatonic, slow 65 bpm, cinematic ambience";

/** 项目 / 章范围(与 useBgmOrigin 的 BgmOrigin 同形;按结构复用,不从组件目录 import)。 */
export interface ChapterAudioOrigin {
  readonly projectId: string;
  readonly chapterId: string;
  isCurrent: () => boolean;
  assertCurrent: () => void;
}

/**
 * 分镜音效两条写链用到的 studio 切片(结构类型,不从 store import):模块体读的 storyboards、
 * chapterSwitchLoading,加 tryResolveProductionEpisodeId 认的章定位字段。
 */
export type ShotSfxStudioState = Parameters<typeof tryResolveProductionEpisodeId>[0] & {
  storyboards: StoryboardItem[];
  chapterSwitchLoading?: boolean;
};

export type ShotSfxOrigin = {
  scope: ChapterAudioOrigin;
  manifest: RemotionChapterManifestV2;
  shotId: string;
  shotRevision: number;
};

/** 七个写函数的注入依赖(逐字段对到旧页的组件闭包;两个门面各自组装)。 */
export interface ChapterAudioDeps {
  /** origin 参数的缺省值、数值修改那条里用的范围(旧页:调用时 captureBgmOrigin())。 */
  origin: ChapterAudioOrigin;
  /** 取范围那一刻现取的范围(旧页 captureShotSfxOrigin 里的 captureBgmOrigin())。 */
  captureOrigin: () => ChapterAudioOrigin;
  /**
   * 写时重取的章 manifest(旧页:chapterManifestRef.current)。必须是函数、调用时现取——
   * 分钟级长任务结束时旧闭包携带的 revision 已过时;分镜音效的守卫比的是对象同一性,
   * 所以两个门面的 getManifest() 都回同一个 ref 的现值。
   */
  getManifest: () => RemotionChapterManifestV2 | null;
  setManifest: (next: RemotionChapterManifestV2 | null) => void;
  setStatus: (message: string) => void;
  setBusy: (busy: boolean) => void;
  setError: (message: string | null) => void;
  /** 旧页:window.remotionStudio?.closeSession(projectId)(Studio 桥缺席时回 undefined)。 */
  closeSession: (projectId: string) => Promise<unknown> | undefined;
  bridge: NonNullable<Window["remotionChapterManifest"]>;
  remotionQueue: NonNullable<Window["remotionQueue"]>;
  /** 分镜从 store 现取(旧页:useStudioStore.getState())。 */
  getStudioState: () => ShotSfxStudioState;
  /** 旧页:useProjectStore.getState().activeProjectId(没选项目时是 null)。 */
  getActiveProjectId: () => string | null | undefined;
  /** 旧页:useStudioStore.getState().updateStoryboard。 */
  updateStoryboard: (shotId: string, patch: Partial<StoryboardItem>) => void;
  /** 分镜音效在途锁(旧页那个 ref 本身;画布钩自己建一个同形的持件)。 */
  shotSfxLock: { current: symbol | null };
}

/** runChapterBgmGenerate 的注入依赖(写法照抽卡 / 出谱 / 翻唱编排器的依赖表)。 */
export interface ChapterBgmGenerateDeps {
  /** 纯音乐铁律歌词(panels 层的 YUE2_BGM_LYRICS_IRON,由门面注入;lib 层不 import 它)。 */
  defaultLyrics: string;
  /** 取库工作流原文;「工作流库通道不可用(需在桌面应用内使用)」那句随供给方走。 */
  fetchWorkflowText: (workflowId: string) => Promise<string>;
  execute: typeof runComfyExecute;
  persistAudio: (b64: string, filename: string, projectId: string) => Promise<{ filePath: string }>;
  persistVideos: (
    result: Awaited<ReturnType<typeof runComfyExecute>>,
    projectId: string,
  ) => Promise<{ persisted: number; failed: number }>;
  onProgress: (message: string) => void;
  onToast: (level: "success" | "warning", message: string) => void;
}

function isCurrentShotSfxScope(scope: ChapterAudioOrigin, deps: ChapterAudioDeps, studio = deps.getStudioState()) {
  return scope.isCurrent() && deps.getActiveProjectId() === scope.projectId
    && !studio.chapterSwitchLoading && (tryResolveProductionEpisodeId(studio) ?? "episode-1") === scope.chapterId;
}

export async function writeChapterSharedAudio(
  deps: ChapterAudioDeps,
  binding: RemotionChapterAudioBindingV2,
  origin: ChapterAudioOrigin = deps.origin,
): Promise<void> {
  origin.assertCurrent();
  const bridge = deps.bridge;
  // 写时取 ref 最新快照:长任务旧闭包不得用陈旧 revision 打乐观锁
  const current = deps.getManifest();
  if (!bridge || !origin.projectId || !current) throw new Error("当前章节缺少可写的 V2 manifest");
  if (current.projectId !== origin.projectId || current.chapterId !== origin.chapterId
    || binding.projectId !== origin.projectId || binding.chapterId !== origin.chapterId
    || binding.source.projectId !== origin.projectId) throw new Error("章节音频配置身份不匹配");
  deps.setBusy(true);
  try {
    const next: RemotionChapterManifestV2 = {
      ...current,
      revision: current.revision + 1,
      updatedAt: Date.now(),
      sharedAudioBindings: [
        ...current.sharedAudioBindings.filter((item) => item.role !== binding.role),
        binding,
      ],
      manifestFingerprint: "",
    };
    next.manifestFingerprint = await createRemotionChapterManifestFingerprint(next);
    origin.assertCurrent();
    await bridge.write({
      projectId: origin.projectId,
      chapterId: origin.chapterId,
      expectedRevision: current.revision,
      manifest: next,
    });
    origin.assertCurrent();
    deps.setManifest(next);
    deps.setStatus("已保存");
    await deps.closeSession(origin.projectId);
  } finally {
    if (origin.isCurrent()) deps.setBusy(false);
  }
}

export async function importChapterAudioFromPath(
  deps: ChapterAudioDeps,
  role: "bgm" | "ambience",
  sourcePath: string,
  origin: ChapterAudioOrigin = deps.origin,
): Promise<boolean> {
  if (!origin.isCurrent()) return false;
  const bridge = deps.bridge;
  if (!bridge || !origin.projectId || !deps.getManifest()) {
    deps.setError("音频导入 bridge 不可用");
    return false;
  }
  deps.setBusy(true);
  try {
    const current = deps.getManifest();
    // 与上一句守卫之间没有 await:这里的 !current 只为过类型检查(getManifest() 是函数调用,TS 不像对 ref 那样收窄)。
    if (!current || current.projectId !== origin.projectId || current.chapterId !== origin.chapterId) throw new Error("章节音频配置身份不匹配");
    const imported = await bridge.importAudio({ projectId: origin.projectId, chapterId: origin.chapterId, role, sourcePath });
    origin.assertCurrent();
    if (imported.source.projectId !== origin.projectId) throw new Error("导入音频不属于发起项目");
    const durationUs = imported.durationUs;
    const binding: RemotionChapterAudioBindingV2 = {
      schemaVersion: 2,
      bindingId: `${role}:${imported.source.contentSha256.slice(0, 16)}`,
      bindingFingerprint: "",
      projectId: origin.projectId,
      chapterId: origin.chapterId,
      source: imported.source,
      sourceFingerprint: imported.source.contentSha256,
      sourceDurationUs: durationUs,
      sourceStartUs: 0,
      chapterStartUs: 0,
      durationUs,
      volume: role === "bgm" ? 0.25 : 0.2,
      fadeInUs: 120_000,
      fadeOutUs: 400_000,
      envelope: [{ timeUs: 0, gain: 1 }, { timeUs: durationUs, gain: 1 }],
      renderScope: "chapter",
      role,
      ducking: {
        enabled: role === "bgm",
        reductionDb: -12,
        attackUs: 120_000,
        releaseUs: 400_000,
      },
    };
    binding.bindingFingerprint = await createRemotionAudioBindingFingerprint(binding);
    origin.assertCurrent();
    await writeChapterSharedAudio(deps, binding, origin);
    origin.assertCurrent();
    deps.setError(null);
    return true;
  } catch (error) {
    if (origin.isCurrent()) deps.setError(error instanceof Error ? error.message : String(error));
    return false;
  } finally {
    if (origin.isCurrent()) deps.setBusy(false);
  }
}

export async function updateChapterSharedAudio(
  deps: ChapterAudioDeps,
  binding: RemotionChapterAudioBindingV2,
  patch: Partial<RemotionChapterAudioBindingV2>,
): Promise<void> {
  const origin = deps.origin;
  try {
    const next = { ...binding, ...patch, bindingFingerprint: "" };
    next.bindingFingerprint = await createRemotionAudioBindingFingerprint(next);
    origin.assertCurrent();
    await writeChapterSharedAudio(deps, next, origin);
    origin.assertCurrent();
    deps.setError(null);
  } catch (error) {
    if (origin.isCurrent()) deps.setError(error instanceof Error ? error.message : String(error));
  }
}

export async function runShotQueueAction(
  deps: ChapterAudioDeps,
  jobId: string,
  action: "retry" | "cancel",
): Promise<void> {
  const queue = deps.remotionQueue;
  if (!queue) return;
  deps.setBusy(true);
  try {
    if (action === "retry") {
      const result = await queue.retry(jobId);
      if (!result.accepted) throw new Error('message' in result ? result.message : `无法重试：${result.reason}`);
    } else {
      const result = await queue.cancel(jobId);
      if (!result.success || !result.canceled) throw new Error(result.error ?? '取消未成功');
    }
    deps.setError(null);
  } catch (error) {
    deps.setError(error instanceof Error ? error.message : String(error));
  } finally {
    deps.setBusy(false);
  }
}

export function captureChapterShotSfxOrigin(deps: ChapterAudioDeps, shotId: string): ShotSfxOrigin | null {
  const scope = deps.captureOrigin();
  const studio = deps.getStudioState();
  if (!isCurrentShotSfxScope(scope, deps, studio)) return null;
  const manifest = deps.getManifest();
  const target = manifest?.shots.find((shot) => shot.shotId === shotId);
  if (!manifest || manifest.projectId !== scope.projectId || manifest.chapterId !== scope.chapterId || !target) {
    deps.setError("当前分镜缺少音频导入所需的 bridge、manifest 或身份");
    return null;
  }
  const shotRevision = Math.max(1, target.revision);
  if (!studio.storyboards.some((shot) =>
    shot.id === shotId && shot.episodeId === scope.chapterId && Math.max(1, shot.outputVersion ?? 1) === shotRevision,
  )) {
    deps.setError("分镜版本已更新，请刷新清单后重试");
    return null;
  }
  return { scope, manifest, shotId, shotRevision };
}

export async function bindChapterShotSfx(
  deps: ChapterAudioDeps,
  { scope, manifest: current, shotId, shotRevision }: ShotSfxOrigin,
  resolvePath: () => Promise<string | null>,
): Promise<void> {
  const { projectId, chapterId } = scope;
  const isCurrentScope = () => isCurrentShotSfxScope(scope, deps);
  const currentStoryboard = () => {
    const studio = deps.getStudioState();
    if (!isCurrentShotSfxScope(scope, deps, studio) || deps.getManifest() !== current) return undefined;
    return studio.storyboards.find((item) =>
      item.id === shotId && item.episodeId === chapterId && Math.max(1, item.outputVersion ?? 1) === shotRevision,
    );
  };
  if (deps.shotSfxLock.current || !currentStoryboard()) return;
  const bridge = deps.bridge;
  if (!bridge) {
    deps.setError("音频导入 bridge 不可用");
    return;
  }
  const lock = Symbol();
  deps.shotSfxLock.current = lock;
  deps.setBusy(true);
  let published = false;
  try {
    const sourcePath = await resolvePath();
    if (!sourcePath || !currentStoryboard()) return;
    const imported = await bridge.importAudio({ projectId, chapterId, shotId, role: "sfx", sourcePath });
    if (!currentStoryboard()) return;
    if (imported.source.projectId !== projectId) throw new Error("导入音频不属于发起项目");
    const binding = {
      schemaVersion: 2 as const,
      bindingId: `sfx:${shotId}:${imported.source.contentSha256.slice(0, 16)}`,
      bindingFingerprint: "",
      renderScope: "shot" as const,
      projectId,
      chapterId,
      shotId,
      shotRevision,
      role: "sfx" as const,
      source: imported.source,
      sourceFingerprint: imported.source.contentSha256,
      sourceDurationUs: imported.durationUs,
      sourceStartUs: 0,
      shotStartUs: 0,
      durationUs: imported.durationUs,
      volume: 1,
      fadeInUs: 0,
      fadeOutUs: 0,
      envelope: [{ timeUs: 0, gain: 1 }, { timeUs: imported.durationUs, gain: 1 }],
    };
    binding.bindingFingerprint = await createRemotionAudioBindingFingerprint(binding);
    if (!currentStoryboard()) return;
    const next: RemotionChapterManifestV2 = {
      ...current,
      revision: current.revision + 1,
      updatedAt: Date.now(),
      shots: current.shots.map((shot) => shot.shotId === shotId
        ? { ...shot, revision: shotRevision, audioBindings: [...shot.audioBindings.filter((item) => item.role !== "sfx"), binding] }
        : shot),
      manifestFingerprint: "",
    };
    next.manifestFingerprint = await createRemotionChapterManifestFingerprint(next);
    if (!currentStoryboard()) return;
    await bridge.write({ projectId, chapterId, expectedRevision: current.revision, manifest: next });
    const storyboard = currentStoryboard();
    if (!storyboard) return;
    deps.setManifest(next);
    deps.updateStoryboard(shotId, {
      shotAudioBindings: [...(storyboard.shotAudioBindings ?? []).filter((item) => item.role !== "sfx"), binding],
    });
    published = true;
    if (!isCurrentScope()) return;
    deps.setStatus("已保存");
    deps.setError(null);
    await deps.closeSession(projectId);
  } catch (error) {
    if (isCurrentScope() && (published || currentStoryboard())) {
      deps.setError(error instanceof Error ? error.message : String(error));
    }
  } finally {
    if (deps.shotSfxLock.current === lock) {
      deps.shotSfxLock.current = null;
      if (scope.isCurrent()) deps.setBusy(false);
    }
  }
}

export async function runChapterBgmGenerate(
  deps: ChapterAudioDeps,
  { style, lyrics: lyricsInput }: { style: string; lyrics: string },
  gen: ChapterBgmGenerateDeps,
  origin: ChapterAudioOrigin = deps.origin,
): Promise<boolean> {
  const workflowText = await gen.fetchWorkflowText(YUE2_BGM_API_WORKFLOW_ID);
  origin.assertCurrent();
  const parsed = unwrapComfyApiGraph(JSON.parse(workflowText));
  if (!parsed.ok) throw new Error(parsed.error);
  // UI 面 PrimitiveNode「一处改两节点同源」在 API 面的内联承接:两节点注入同值。
  const lyrics = lyricsInput.trim() || gen.defaultLyrics;
  const result = await gen.execute(
    {
      graph: parsed.graph,
      inputs: {
        strings: { "22.style": style, "23.style": style, "22.lyrics": lyrics, "23.lyrics": lyrics },
        images: [],
      },
      timeoutS: 1200,
    },
    (progress) => { if (origin.isCurrent()) gen.onProgress(progress.message); },
    { pollTimeoutMs: 1_230_000 },
  );
  // T7(10-29 D1):execute 结果的 videos 与 images/audios 同等待遇——循环入库
  // 项目 media/ai-video/+媒体库+ledger;persist 成功即从 result 剥离 b64 换
  // {url, persisted}(防 MB 级 b64 随结果对象常驻);入库失败仅 toast 不阻断
  // 音频主链(照 persistComfyImage「失败不阻断回显」惯例)。置于音频断言前:
  // 视频产物不因「工作流没输出音频」而丢入库窗口。
  const videosPersisted = await gen.persistVideos(result, origin.projectId);
  if (videosPersisted.persisted > 0 && origin.isCurrent()) {
    gen.onToast("success", `已存 ${videosPersisted.persisted} 段视频到项目媒体库`);
  }
  if (videosPersisted.failed > 0 && origin.isCurrent()) {
    gen.onToast("warning", `有 ${videosPersisted.failed} 段视频入库失败(产物仍在引擎输出目录,可重试)`);
  }
  const audio = result.audios?.[0];
  if (!audio) throw new Error("工作流已完成但没有输出音频(缺 SaveAudio 类输出节点?)");
  if (origin.isCurrent()) gen.onProgress("写入项目并绑定本章 BGM…");
  const saved = await gen.persistAudio(audio.b64, audio.filename ?? "bgm.flac", origin.projectId);
  origin.assertCurrent();
  const bound = await importChapterAudioFromPath(deps, "bgm", saved.filePath, origin);
  if (!bound || !origin.isCurrent()) return false;
  return true;
}
