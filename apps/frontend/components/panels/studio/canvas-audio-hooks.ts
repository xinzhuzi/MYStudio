// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 画布音频动作的宿主钩体(第五期第二段 WP-3,1210):「章节音频」面板与单镜详情音频区经桥发来的
 * 音频动作,在这里取件、校验身份、写前重读章 manifest,再调
 * @/lib/studio/workbench-chapter/chapter-audio-io 的写函数——与旧工作台页是同一个保存函数
 * (AC-21.3)。纯函数、全依赖可注入(写法照 canvas-stage-hooks.ts);在途锁与生成态由
 * useCanvasAudioActions 持有,React 钩只做接线。
 *
 * 纪律:
 *  - 画布只发意图(角色、镜号、暂存件号、候选种子号、数值):文件路径、文件选择框、生成字节
 *    都在宿主;下发给画布的现态(buildChapterAudioPanelState / shotAudioFields)不带任何路径。
 *  - 写前重读:每个写动作之前经 bridge.read 重读一次 manifest 并存进 deps.setManifest(画布侧没有
 *    ref 保鲜链,重读保证写口拿到盘上最新修订号)。被在途锁挡下的处理器不走这里——由钩判锁在前。
 *  - 写入全在 chapter-audio-io:本件不出现 bridge.write( / bridge.importAudio( / 队列桥成员调用。
 *  - 校验不过即抛可读 Error(经动作结果环原样回显画布,不静默);抛错时零写入。
 */
import type { StoryboardItem } from "@/types/studio";
import type {
  RemotionChapterAudioBindingV2,
  RemotionChapterManifestV2,
  RemotionCurrentSlotV1,
  RemotionRenderJobV1,
} from "@/types/remotion-workspace";
import type { BridgeAudioPanelState, BridgeShotAudioFields } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import { SFX_MAX_DURATION_S } from "@/types/sfx-gen";
import { buildRemotionShotDefinition } from "@/lib/studio/remotion/remotion-shot-plan-builder";
import {
  YUE2_BGM_STYLE_DEFAULT,
  bindChapterShotSfx,
  captureChapterShotSfxOrigin,
  importChapterAudioFromPath,
  runShotQueueAction,
  updateChapterSharedAudio,
  type ChapterAudioDeps,
  type ShotSfxOrigin,
} from "@/lib/studio/workbench-chapter/chapter-audio-io";
import { selectCurrentShotJobForStoryboard } from "./workbench-status";
import { YUE2_BGM_LYRICS_IRON, type BgmBatchCandidate, type BgmBatchState } from "./bgm-batch";
import type { BgmScoreState } from "./bgm-score";
import type { BgmCoverState } from "./bgm-cover";
import type { StageStashRequest } from "./canvas-stage-hooks";

/** 所有音频动作的公共入参(pickAudioFile 缺省=window.studioAssets?.selectAudioFile;测试给替身)。 */
export interface CanvasAudioActionInput {
  projectId: string;
  episodeId: string;
  /** sidecar 暂存请求面(comfySidecarRequest;取件即吊销)。 */
  request: StageStashRequest;
  deps: ChapterAudioDeps;
  pickAudioFile?: () => Promise<string | null>;
}

export type ChapterAudioGenerateMode = "single" | "score" | "render-by-score" | "batch" | "cover";

/** 章音频生成暂存件(POST /comfy/bridge/stage/chapter-audio 存的;按 mode 定必填)。 */
export interface ChapterAudioGenerateStash {
  projectId: string;
  episodeId: string;
  mode: ChapterAudioGenerateMode;
  style: string;
  lyrics: string;
  count?: number;
  abcText?: string;
  assetId?: string;
}

/** 分镜音效生成暂存件(POST /comfy/bridge/stage/shot-sfx 存的)。 */
export interface ShotSfxGenerateStash {
  projectId: string;
  episodeId: string;
  shotId: string;
  prompt: string;
  seed: number;
  seconds: number;
}

/** 分镜音效生成的引擎依赖(window.sfxGenRuntime 与模型预检;不进 ChapterAudioDeps,由钩注入)。 */
export interface CanvasShotSfxGen {
  checkReady: () => Promise<"ready" | "missing" | "unknown">;
  notifyMissing: () => void;
  generate: (payload: { prompt: string; seed?: number; seconds?: number; outputDir: string }) => Promise<{
    status: string;
    outputPath?: string;
    code?: string;
    message?: string;
  }>;
}

/** 取数回调 getChapterAudioPanelState / getShotAudioFields 回给画布的类型(定义在 lib 门面)。 */
export type { BridgeAudioPanelState, BridgeShotAudioFields };

const STALE_SCOPE = "项目或章节已切换，本次音频操作已停止";
/** 两种生成方式共用:引擎模式下模型在引擎那台机器上,本机模式才谈得上下载。 */
const SFX_MODEL_MISSING = "音效模型未就绪，请到 设置 → 本地配置 → 音效生成 查看模型状态";
/** 章音频配置没读到时给人看的那句(界面不说内部词:不带 manifest 之类的说法;钩里同一句也从这里取)。 */
export const NO_AUDIO_CONFIG = "本章还没有音频配置，暂时不能写入或修改";
/** 文件选择框拿不到时给人看的那句(非桌面环境才有;旧页这里写的是「bridge 不可用」,带内部词,画布路上不照抄)。 */
const NO_PICKER = "当前环境不能选择音频文件，请在桌面应用里导入";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 错误探针:chapter-audio-io 的函数不抛、只调 deps.setError。包一层把最后那句记下来,
 * 处理器据此把原因抛回画布(模块调的是包过的这一份,真 setter 照常被调)。
 */
function probeErrors(deps: ChapterAudioDeps) {
  const probe = { last: null as string | null };
  const wrapped: ChapterAudioDeps = {
    ...deps,
    setError: (message: string | null) => { probe.last = message; deps.setError(message); },
  };
  return { deps: wrapped, last: () => probe.last };
}

function requireManifest(deps: ChapterAudioDeps, last: () => string | null): void {
  if (!deps.getManifest()) throw new Error(last() ?? NO_AUDIO_CONFIG);
}

/**
 * 写前重读(读口与身份核对照旧页 refreshChapterManifest):bridge.read → 核项目/章 → 存进
 * deps.setManifest。回 true=读到可写 manifest;桥缺席 / 读失败都回 false 并把状态与原因交给 deps。
 */
export async function loadChapterManifest(input: CanvasAudioActionInput): Promise<boolean> {
  const { deps, projectId, episodeId } = input;
  const origin = deps.captureOrigin();
  const bridge = deps.bridge;
  if (!bridge || !projectId) {
    deps.setManifest(null);
    deps.setStatus("音频通道不可用(需在桌面应用内使用)");
    return false;
  }
  try {
    const reply = await bridge.read({ projectId, chapterId: episodeId });
    if (!origin.isCurrent()) return false;
    if (reply.status === "ready") {
      if (reply.manifest.projectId !== projectId || reply.manifest.chapterId !== episodeId) throw new Error("章节音频配置身份不匹配");
      deps.setManifest(reply.manifest);
      deps.setStatus("已加载");
    } else {
      deps.setManifest(null);
      deps.setStatus("未配置");
    }
    deps.setError(null);
    return reply.status === "ready";
  } catch (error) {
    if (!origin.isCurrent()) return false;
    deps.setStatus("读取失败");
    deps.setError(error instanceof Error ? error.message : String(error));
    return false;
  }
}

// ── 章音频:导入 / 绑定候选 / 数值修改 ────────────────────────────────

/** 章音频导入(次序照旧页 importSharedAudio):begin 的 origin → 重读 → 选框 → 选中路径作入参走同一条绑定链。 */
export async function runCanvasChapterAudioImport(input: CanvasAudioActionInput, role: "bgm" | "ambience"): Promise<void> {
  const { deps, last } = probeErrors(input.deps);
  const origin = deps.origin;
  const pick = input.pickAudioFile ?? window.studioAssets?.selectAudioFile?.bind(window.studioAssets);
  if (!pick) {
    deps.setError(NO_PICKER);
    throw new Error(NO_PICKER);
  }
  if (!origin.isCurrent()) throw new Error(STALE_SCOPE);
  await loadChapterManifest({ ...input, deps });
  requireManifest(deps, last);
  const sourcePath = await pick();
  if (!sourcePath || !origin.isCurrent()) return;
  if (!await importChapterAudioFromPath(deps, role, sourcePath, origin)) throw new Error(last() ?? "音频导入未完成");
}

/** 候选「绑定为背景音乐」:画布只回传种子号,路径由宿主在自己的候选表里取。 */
export async function runCanvasChapterAudioBindBatch(
  input: CanvasAudioActionInput & { candidates: readonly BgmBatchCandidate[] },
  seed: string,
): Promise<void> {
  const { deps, last } = probeErrors(input.deps);
  const origin = deps.origin;
  if (!origin.isCurrent()) throw new Error(STALE_SCOPE);
  const candidate = input.candidates.find((item) => String(item.seed) === seed.trim());
  if (!candidate) throw new Error(`抽卡候选（种子 ${seed}）已不在清单里，请重新抽卡后点选`);
  await loadChapterManifest({ ...input, deps });
  requireManifest(deps, last);
  if (!await importChapterAudioFromPath(deps, "bgm", candidate.filePath, origin)) throw new Error(last() ?? "音频导入未完成");
}

type UpdateFieldType = "seconds" | "number" | "boolean" | "db" | "millis";
/** 数值修改的十一个键(闭集;换算规则=详设 §3.5 载荷表)。 */
const UPDATE_FIELDS: Record<string, { to: UpdateFieldType; min?: number; max?: number; exclusiveMin?: boolean }> = {
  sourceStart: { to: "seconds", min: 0 },
  chapterStart: { to: "seconds", min: 0 },
  duration: { to: "seconds", exclusiveMin: true },
  volume: { to: "number", min: 0 },
  fadeIn: { to: "seconds", min: 0 },
  fadeOut: { to: "seconds", min: 0 },
  envelopeGain: { to: "number", min: 0 },
  "ducking.enabled": { to: "boolean" },
  "ducking.reductionDb": { to: "db", min: -60, max: 0 },
  "ducking.attackMs": { to: "millis", min: 0 },
  "ducking.releaseMs": { to: "millis", min: 0 },
};

/** 上面十一个键在界面上叫什么。报错句只说这个——键名是内部说法,不给人看(界面不说内部词)。 */
const UPDATE_LABELS: Record<string, string> = {
  sourceStart: "源起点", chapterStart: "章节起点", duration: "时长", volume: "音量",
  fadeIn: "淡入", fadeOut: "淡出", envelopeGain: "包络增益", "ducking.enabled": "对白闪避开关",
  "ducking.reductionDb": "压低量", "ducking.attackMs": "起压", "ducking.releaseMs": "释放",
};
/** 两个角色在界面上叫什么(同上,bgm / ambience 不进报错句)。 */
const ROLE_LABELS: Record<"bgm" | "ambience", string> = { bgm: "背景音乐", ambience: "环境声" };

/**
 * 解析并校验数值修改的 note(fail-closed:解析不了、角色不是二值之一、没带要改的数、表外项、类型不对、越界都抛)。
 * 抛的都是给人看的句子(经回执环回画布,宿主还会弹提示):用户在数值框里打错数就撞得上,所以说界面上的叫法。
 */
function parseUpdateNote(note: string): { role: "bgm" | "ambience"; patch: Record<string, unknown> } {
  const unreadable = "没读懂这次要改的内容，请在数值框里重新填一次";
  let parsed: unknown;
  try {
    parsed = JSON.parse(note);
  } catch {
    throw new Error(unreadable);
  }
  if (!isRecord(parsed)) throw new Error(unreadable);
  if (parsed.role !== "bgm" && parsed.role !== "ambience") {
    throw new Error("要修改的音频类型不对，只有背景音乐和环境声两种");
  }
  const patch = parsed.patch;
  if (!isRecord(patch) || Object.keys(patch).length === 0) throw new Error("没收到要改的数值，请在数值框里填好再试");
  for (const key of Object.keys(patch)) {
    const field = Object.prototype.hasOwnProperty.call(UPDATE_FIELDS, key) ? UPDATE_FIELDS[key] : undefined;
    if (!field) throw new Error("要改的这一项还改不了，请刷新画布页面后再试");
    const label = UPDATE_LABELS[key];
    const value = patch[key];
    if (field.to === "boolean") {
      if (typeof value !== "boolean") throw new Error(`${label}只能开或关`);
      continue;
    }
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label}要填一个数字`);
    const below = field.exclusiveMin ? value <= 0 : field.min !== undefined && value < field.min;
    if (below || (field.max !== undefined && value > field.max)) {
      const allowed = field.exclusiveMin ? "要大于 0"
        : field.max !== undefined ? `要在 ${field.min} 到 ${field.max} 之间` : `不能小于 ${field.min}`;
      throw new Error(`${label}${allowed}（收到 ${value}）`);
    }
  }
  return { role: parsed.role, patch };
}

const missingBindingMessage = (role: "bgm" | "ambience"): string => `本章还没有${ROLE_LABELS[role]}，先导入再改数值`;

function buildUpdatePatch(
  role: "bgm" | "ambience",
  patch: Record<string, unknown>,
  binding: RemotionChapterAudioBindingV2 | undefined,
): Partial<RemotionChapterAudioBindingV2> {
  if (!binding) throw new Error(missingBindingMessage(role));
  const next: Partial<RemotionChapterAudioBindingV2> = {};
  const ducking = { ...binding.ducking };
  for (const [key, raw] of Object.entries(patch)) {
    const value = raw as number;
    switch (key) {
      case "sourceStart": next.sourceStartUs = Math.round(value * 1_000_000); break;
      case "chapterStart": next.chapterStartUs = Math.round(value * 1_000_000); break;
      case "duration": next.durationUs = Math.round(value * 1_000_000); break;
      case "volume": next.volume = value; break;
      case "fadeIn": next.fadeInUs = Math.round(value * 1_000_000); break;
      case "fadeOut": next.fadeOutUs = Math.round(value * 1_000_000); break;
      case "envelopeGain": next.envelope = [{ timeUs: 0, gain: value }, { timeUs: binding.durationUs, gain: value }]; break;
      case "ducking.enabled": ducking.enabled = raw as boolean; next.ducking = ducking; break;
      case "ducking.reductionDb": ducking.reductionDb = value; next.ducking = ducking; break;
      case "ducking.attackMs": ducking.attackUs = Math.round(value * 1000); next.ducking = ducking; break;
      case "ducking.releaseMs": ducking.releaseUs = Math.round(value * 1000); next.ducking = ducking; break;
      default: break;
    }
  }
  return next;
}

/**
 * 数值修改(纯函数):解析、校验、秒 / 毫秒换微秒、两点包络、ducking 整对象合并,回可直接交给
 * updateChapterSharedAudio 的补丁。binding=宿主按 role 从最新 manifest 里取到的那条(不信画布发来的旧副本)。
 */
export function parseChapterAudioUpdateNote(
  note: string,
  binding: RemotionChapterAudioBindingV2 | undefined,
): Partial<RemotionChapterAudioBindingV2> {
  const { role, patch } = parseUpdateNote(note);
  return buildUpdatePatch(role, patch, binding);
}

/** 数值修改:形状不对在判锁与重读之前就拒(零调用);过了再重读、按 role 取最新绑定、经同一个写口落盘。 */
export async function runCanvasChapterAudioUpdate(input: CanvasAudioActionInput, note: string): Promise<void> {
  const { role, patch } = parseUpdateNote(note);
  const { deps, last } = probeErrors(input.deps);
  if (!deps.origin.isCurrent()) throw new Error(STALE_SCOPE);
  await loadChapterManifest({ ...input, deps });
  requireManifest(deps, last);
  const binding = deps.getManifest()?.sharedAudioBindings.find((item) => item.role === role);
  if (!binding) throw new Error(missingBindingMessage(role));
  await updateChapterSharedAudio(deps, binding, buildUpdatePatch(role, patch, binding));
  if (last()) throw new Error(last()!);
}

// ── 分镜音效:导入 / 生成 ─────────────────────────────────────────────

/** 分镜音效这条链用的范围:比共用模块的多带一份依赖视图(见 withAlignedShotManifest)。 */
export type CanvasShotSfxScope = ShotSfxOrigin & { deps: ChapterAudioDeps };

/** 清单落后、而这一镜按分镜表当前的状态建不出清单(时长非正 / 关键帧越界或乱序 / 图片引用无效):
 *  对齐不做,原因照建清单的口径报(不回落到「请刷新清单」——刷新也建不出这一镜)。 */
const SHOT_NOT_BUILDABLE = "这一镜当前的状态建不了清单（时长、关键帧或图片引用有问题），先修好这一镜再导入音效";

/**
 * 清单里这一镜落后于分镜表时,给分镜音效这条链单开一份「对齐到分镜表当前版本」的依赖视图(1215,AC-22.2)。
 * 成因:清单的镜修订号是建清单那一刻抄的分镜表 outputVersion,清单只在整章出片 / 首镜预览时重建;
 * 分镜重出后到下一次重建之间,共用守卫对每镜都拒(「分镜版本已更新,请刷新清单后重试」),而画布没有
 * 「刷新清单」这个入口。分镜表才是镜版本的权威:旧修订号的绑定按仓内既有口径不再适用(配音算不算
 * 有效=绑定修订号是否等于分镜表当前版本,见 chapter-auto-video.ts 出片前的那道核验),留着它写盘也会被
 * 清单校验拒。
 * 对齐 = 这一镜整条取建清单现在会给的那一份(buildRemotionShotDefinition,与整章出片同一个函数):修订号、
 * 镜时长、关键帧、图片引用全出自它。1215 独立评审第 2 轮:第一版只改修订号与时长,镜缩短后会留下越界的
 * 关键帧(建清单都拒的镜,对齐出来的那份也不能存在);建不出清单的镜=对齐不做,直接报。
 * 对齐后的清单**只活在视图里**:各音频动作共用的那份不动——否则用户取消导入后,下一笔别的写动作撞上
 * 重读失败,会把这份没写过盘的对齐结果当底稿写下去(1215 独立评审 A3)。真正落盘仍走 bindChapterShotSfx
 * 同一条写口,写成了模块经视图的 setManifest 把写下去的那份放回共用处。
 * 视图锚在它出发时的那份共用清单上:别的流程把共用清单换掉(或清空),视图即作废——绑定链里「清单还是
 * 取范围时那一份」的核验比的是对象同一性,视图若只认自己那份,这道核验就被屏蔽(1215 独立评审第 2 轮:
 * 选框开着的时候清单换了新版,还会拿旧的那份去写)。
 * 分镜表里没有这一镜=原样返回(守卫照原句拒);版本相等=原样返回。
 *
 * 1215 下午起旧工作台页的「导入音效 / 生成音效」也走这同一个函数:两处入口过的是同一道守卫,清单落后时旧页同样被拒。
 */
export function withAlignedShotManifest(deps: ChapterAudioDeps, shotId: string): ChapterAudioDeps {
  const base = deps.getManifest();
  const target = base?.shots.find((shot) => shot.shotId === shotId);
  if (!base || !target) return deps;
  const storyboardShot = deps.getStudioState().storyboards.find((shot) => shot.id === shotId && shot.episodeId === base.chapterId);
  if (!storyboardShot) return deps;
  const version = Math.max(1, storyboardShot.outputVersion ?? 1);
  if (Math.max(1, target.revision) === version) return deps;
  const built = buildRemotionShotDefinition(base.projectId, storyboardShot);
  if (!built.shot) throw new Error(SHOT_NOT_BUILDABLE);
  // 只留当前修订号的绑定:旧修订号的留着过不了清单校验(「音频 binding 必须绑定当前 shot revision」)
  const aligned = { ...built.shot, audioBindings: built.shot.audioBindings.filter((binding) => binding.shotRevision === version) };
  let anchor: RemotionChapterManifestV2 | null = base;
  let view: RemotionChapterManifestV2 | null = { ...base, shots: base.shots.map((shot) => shot.shotId === shotId ? aligned : shot) };
  return {
    ...deps,
    getManifest: () => (deps.getManifest() === anchor ? view : null),
    setManifest: (next) => { anchor = next; view = next; deps.setManifest(next); },
  };
}

/** 起生成 / 开选框之前取范围:取不到就把模块刚报的那句原样抛出去(没收到句=「分镜音效未执行」)。 */
export function captureCanvasShotSfxScope(input: CanvasAudioActionInput, shotId: string): CanvasShotSfxScope {
  const { deps, last } = probeErrors(input.deps);
  const view = withAlignedShotManifest(deps, shotId);
  const scope = captureChapterShotSfxOrigin(view, shotId);
  if (!scope) throw new Error(last() ?? "分镜音效未执行");
  return { ...scope, deps: view };
}

/**
 * 分镜音效导入(次序照旧页 importShotSfx):入口判锁 → 写前重读 → 取范围 → 选框在绑定链内开
 * (上了锁、置了忙之后才调选框)。守卫(项目来回切换、镜版本变了、取消后放锁)都在模块的绑定链里。
 */
export async function runCanvasShotSfxImport(input: CanvasAudioActionInput, shotId: string): Promise<void> {
  const { deps, last } = probeErrors(input.deps);
  if (deps.shotSfxLock.current) throw new Error("上一笔分镜音效还在处理，等它结束再试");
  const pick = input.pickAudioFile ?? window.studioAssets?.selectAudioFile?.bind(window.studioAssets);
  if (!pick) {
    deps.setError(NO_PICKER);
    throw new Error(NO_PICKER);
  }
  await loadChapterManifest({ ...input, deps });
  requireManifest(deps, last);
  const view = withAlignedShotManifest(deps, shotId);
  const scope = captureChapterShotSfxOrigin(view, shotId);
  if (!scope) throw new Error(last() ?? "分镜音效未执行");
  await bindChapterShotSfx(view, scope, pick);
  if (last()) throw new Error(last()!);
}

/** 生成音效的执行段(范围已取到):探模型 → 生成 → 走同一条分镜音效绑定链。结局经 deps.setError 回画布的 audio.error。 */
export async function generateCanvasShotSfx(
  stash: ShotSfxGenerateStash,
  sfxGen: CanvasShotSfxGen,
  scope: CanvasShotSfxScope,
): Promise<void> {
  const { deps } = scope; // 取范围那一刻的依赖视图(清单可能对齐过);绑定链靠对象同一性认它
  try {
    const readiness = await sfxGen.checkReady();
    if (readiness === "missing") {
      deps.setError(SFX_MODEL_MISSING);
      sfxGen.notifyMissing();
      return;
    }
    if (readiness === "unknown") {
      deps.setError("本地音效生成仅在桌面应用中可用");
      return;
    }
    const result = await sfxGen.generate({
      prompt: stash.prompt.trim(),
      seed: stash.seed,
      seconds: Math.min(SFX_MAX_DURATION_S, stash.seconds),
      outputDir: "__APP_EXPORTS__",
    });
    if (result.status === "accepted" && result.outputPath) {
      await bindChapterShotSfx(deps, scope, async () => result.outputPath as string);
    } else if (result.code === "model-not-downloaded") {
      deps.setError(SFX_MODEL_MISSING);
      sfxGen.notifyMissing();
    } else {
      deps.setError(result.message || "音效生成失败");
    }
  } catch (error) {
    if (scope.scope.isCurrent()) deps.setError(error instanceof Error ? error.message : "音效生成失败");
  }
}

/** 生成音效整段(取范围 → 生成 → 绑定):起生成前取不到范围=不起生成、原因抛出去。 */
export async function runCanvasShotSfxGenerate(
  input: CanvasAudioActionInput,
  stash: ShotSfxGenerateStash,
  sfxGen: CanvasShotSfxGen,
): Promise<void> {
  const scope = captureCanvasShotSfxScope(input, stash.shotId);
  await generateCanvasShotSfx(stash, sfxGen, scope);
}

// ── 重试 / 取消分镜(管的是渲染队列,不是音频;照旧页放进音频区)────────

export interface CanvasShotQueueInput extends CanvasAudioActionInput {
  /** 当前章分镜(镜对象按 shotId 在这里找)。 */
  storyboards: readonly StoryboardItem[];
  jobs: RemotionRenderJobV1[];
  currentShotSlots: RemotionCurrentSlotV1[];
}

const QUEUE_RETRY_STATUSES: ReadonlySet<string> = new Set(["failed", "canceled", "stale"]);
const QUEUE_CANCEL_STATUSES: ReadonlySet<string> = new Set(["blocked", "ready", "queued", "running"]);

/** 重试 / 取消分镜:按旧页同一判据找当前任务(selectCurrentShotJobForStoryboard)再看状态集合;不重读 manifest、不进在途锁。 */
export async function runCanvasShotQueueAction(
  input: CanvasShotQueueInput,
  shotId: string,
  action: "retry" | "cancel",
): Promise<void> {
  const { deps, last } = probeErrors(input.deps);
  const shot = input.storyboards.find((item) => item.id === shotId && item.episodeId === input.episodeId);
  if (!shot) throw new Error(`镜 ${shotId} 不在当前章分镜（章 / 分片换代？请重开工作流）`);
  const job = selectCurrentShotJobForStoryboard(shot, input.jobs, input.currentShotSlots);
  const allowed = action === "retry" ? QUEUE_RETRY_STATUSES : QUEUE_CANCEL_STATUSES;
  if (!job || !allowed.has(job.status)) {
    throw new Error(action === "retry"
      ? "当前任务状态不能重试（只有失败、已取消、已过期的分镜才能重试）"
      : "当前任务状态不能取消（只有阻塞、就绪、排队中、渲染中的分镜才能取消）");
  }
  await runShotQueueAction(deps, job.jobId, action);
  if (last()) throw new Error(last()!);
}

// ── 取件(取件即吊销;身份核不过即拒;写法照 canvas-stage-hooks)──────────

const STASH_PATHS = {
  chapterAudio: "/comfy/bridge/stage/chapter-audio",
  shotSfx: "/comfy/bridge/stage/shot-sfx",
} as const;

async function takeStash(input: CanvasAudioActionInput, path: string, saveId: string, label: string): Promise<Record<string, unknown>> {
  const stash = await input.request<Record<string, unknown>>("GET", path, { query: { saveId } });
  if (!isRecord(stash)) throw new Error(`${label}暂存件形状无效`);
  // 消费腿已按 origin 拦过异项目 / 异章动作;此处再核暂存件身份===当前项目章(防件与动作错位)
  if (stash.projectId !== input.projectId || stash.episodeId !== input.episodeId) {
    throw new Error(`${label}暂存件的项目/章节与当前不一致（件：${String(stash.projectId)}/${String(stash.episodeId)}；`
      + `当前：${input.projectId}/${input.episodeId}），已拒绝`);
  }
  return stash;
}

function requireText(stash: Record<string, unknown>, key: string, label: string): string {
  const value = stash[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label}暂存件缺有效 ${key}`);
  return value;
}

const CHAPTER_AUDIO_MODES: readonly ChapterAudioGenerateMode[] = ["single", "score", "render-by-score", "batch", "cover"];
const CHAPTER_AUDIO_BATCH_COUNTS: ReadonlySet<number> = new Set([2, 4, 8]);

/** 取章音频生成暂存件并校验(五模式各自的必填项;暂存段已校验过一遍,这里再核一次=fail-closed)。 */
export async function takeCanvasChapterAudioGenerate(input: CanvasAudioActionInput, saveId: string): Promise<ChapterAudioGenerateStash> {
  const stash = await takeStash(input, STASH_PATHS.chapterAudio, saveId, "章节音频生成");
  const mode = stash.mode as ChapterAudioGenerateMode;
  if (!CHAPTER_AUDIO_MODES.includes(mode)) throw new Error("章节音频生成暂存件 mode 无效");
  requireText(stash, "style", "章节音频生成");
  if (typeof stash.lyrics !== "string") throw new Error("章节音频生成暂存件 lyrics 须为字符串");
  if (mode === "batch" && (typeof stash.count !== "number" || !CHAPTER_AUDIO_BATCH_COUNTS.has(stash.count))) {
    throw new Error("章节音频生成暂存件 count 须为 2 / 4 / 8");
  }
  if (mode === "render-by-score") requireText(stash, "abcText", "章节音频生成");
  if (mode === "cover") requireText(stash, "assetId", "章节音频生成");
  return stash as unknown as ChapterAudioGenerateStash;
}

/** 取分镜音效生成暂存件并校验(提示词非空、种子整数、秒数正的有限数)。 */
export async function takeCanvasShotSfxGenerate(input: CanvasAudioActionInput, saveId: string): Promise<ShotSfxGenerateStash> {
  const stash = await takeStash(input, STASH_PATHS.shotSfx, saveId, "音效生成");
  requireText(stash, "shotId", "音效生成");
  requireText(stash, "prompt", "音效生成");
  if (typeof stash.seed !== "number" || !Number.isInteger(stash.seed)) throw new Error("音效生成暂存件 seed 须为整数");
  if (typeof stash.seconds !== "number" || !Number.isFinite(stash.seconds) || stash.seconds <= 0) {
    throw new Error("音效生成暂存件 seconds 须为正数");
  }
  return stash as unknown as ShotSfxGenerateStash;
}

// ── 下发给画布的现态(全部有界、不含路径)────────────────────────────────

/** buildChapterAudioPanelState 的来源:钩 ref 里的现态(同步可读,不走 React 渲染节拍)。 */
export interface CanvasAudioPanelStateSource {
  /** 钩自己的章(动作与读口用的那个)。 */
  chapterId: string;
  /** 宿主当前生产章(store 现取)。 */
  currentChapterId: string;
  /** 项目身份两项(可选):给了就一并核——宿主当前项目≠钩的项目同样回 null。 */
  projectId?: string;
  currentProjectId?: string | null;
  manifest: RemotionChapterManifestV2 | null;
  status: string;
  error: string | null;
  busy: boolean;
  /** 旧页 bgmGenerating 的同义(单发 / 出谱 / 按谱渲染 / 抽卡四种在途);翻唱在途只体现在 cover.phase。 */
  generating: { mode: Exclude<ChapterAudioGenerateMode, "cover">; message: string } | null;
  batch: BgmBatchState;
  score: BgmScoreState;
  cover: BgmCoverState;
}

/** 把钩的现态折成快照里的 audio 块:绑定卡的数值字段与 ducking 四项逐字段带出,不带 source;候选不带 filePath;参考曲不带读址。 */
export function buildChapterAudioPanelState(state: CanvasAudioPanelStateSource): BridgeAudioPanelState | null {
  // 宿主当前章≠钩的章:回 null(画布看顶层 currentEpisodeId 判章,读作未知态)
  if (state.currentChapterId !== state.chapterId) return null;
  if (state.projectId && state.currentProjectId !== state.projectId) return null;
  return {
    manifestReady: state.manifest !== null,
    revision: state.manifest?.revision ?? null,
    status: state.status,
    error: state.error,
    busy: state.busy,
    bindings: (state.manifest?.sharedAudioBindings ?? []).map((binding) => ({
      role: binding.role,
      bindingId: binding.bindingId,
      sourceDurationUs: binding.sourceDurationUs,
      sourceStartUs: binding.sourceStartUs,
      chapterStartUs: binding.chapterStartUs,
      durationUs: binding.durationUs,
      volume: binding.volume,
      fadeInUs: binding.fadeInUs,
      fadeOutUs: binding.fadeOutUs,
      envelopeGain: binding.envelope[0]?.gain ?? 1,
      ducking: {
        enabled: binding.ducking.enabled,
        reductionDb: binding.ducking.reductionDb,
        attackUs: binding.ducking.attackUs,
        releaseUs: binding.ducking.releaseUs,
      },
    })),
    generating: state.generating,
    batch: {
      phase: state.batch.phase,
      total: state.batch.total,
      done: state.batch.done,
      candidates: state.batch.candidates.map((candidate, index) => ({
        index: index + 1,
        filename: candidate.filename,
        durationSeconds: candidate.durationSeconds,
        seed: candidate.seed,
      })),
    },
    score: { phase: state.score.phase, abcText: state.score.abcText, error: state.score.error },
    cover: {
      phase: state.cover.phase,
      assets: state.cover.assets.map((asset) => ({ id: asset.id, name: asset.name })),
      selectedAssetId: state.cover.selectedAssetId,
      error: state.cover.error,
    },
    // 面板预填用的风格默认值与歌词铁律(两个门面同一个来路;sidecar 按「字符串截 256」清洗,两串都在线内)
    defaults: { style: YUE2_BGM_STYLE_DEFAULT, lyrics: YUE2_BGM_LYRICS_IRON },
  };
}

/** 折成分镜行的三个字段:前两个照旧页判据(配音看 ttsInputFingerprint、音效看有没有 sfx 绑定),第三个按当前任务态。 */
export function shotAudioFields(storyboard: Pick<StoryboardItem, "shotAudioBindings">, job: RemotionRenderJobV1 | undefined): BridgeShotAudioFields {
  const bindings = storyboard.shotAudioBindings ?? [];
  return {
    voiceBound: Boolean(bindings.find((binding) => binding.role === "voice")?.ttsInputFingerprint),
    sfxBound: bindings.some((binding) => binding.role === "sfx"),
    ...(!job ? {} : QUEUE_RETRY_STATUSES.has(job.status) ? { queueAction: "retry" as const }
      : QUEUE_CANCEL_STATUSES.has(job.status) ? { queueAction: "cancel" as const } : {}),
  };
}
