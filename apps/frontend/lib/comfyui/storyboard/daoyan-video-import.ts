// 导演台 p3 成片导入器(1115 实弹 FR,App 侧;1201 候选门改造):
// 引擎 GET /my_daoyan/chapter_videos?chapter={章} 拉本章 p3 清单(后端纯函数
// list_chapter_videos,seg 目录取 mtime 最新一枚)→按 id+episodeId 对拍在册
// 分镜(h3-orphan-importer 同口径)→逐镜 fetch /view 落项目 exports/{章}/{镜}/
// daoyan-p3.mp4 → probeMedia 一发取 sha256+duration(失败退 crypto.subtle.digest)
// →**候选先落**(1201 候选门,R1/U-B1 无豁免):landVideo 缺省=landH3ShotVideo
// 真身登记 state:"pending-review" 候选(在役 mediaRef/outputVersion/h3DurationUs
// 零写)+机检;人审通过(reviewStoryboardVideo)才提升在役。p3 是整章成片、
// 音频已全部烧入,语义最接近 H3 "full"(台词烧镜内)→policy 恒 "full";provider
// 沿用 "h3-comfyui"(审片区/批量 plan/reclaim 过滤面全按它判定,新 provider 会
// 造出审不到的死端候选)。幂等(1201 改):已存在 meta.storyboardId+filePath+
// contentSha256 三对拍的候选→unchanged(同片重导零新增);同 path 不同 sha=
// p3 重出→落新候选(旧候选保留,版本史完整)。
//
// D-1 硬门:unmatched(镜不在册/镜属他章)只进报告不落库——章自动视频编译
// continuityPolicy="required"(useChapterAutoVideoActions.ts enqueueRemotionShots),
// store 默认新增分镜无 continuityState,自动 addStoryboard 会毒化整章编译。
// 全部副作用经 deps 注入,可无头测(样板=comfy-bridge-writeback-consumer)。

import { getComfyEngineClient } from "../comfy/comfy-engine-client";
import { getProjectFilesBridge } from "@/lib/bridge/project-files";
import { resolveEngineBaseUrl } from "@/lib/studio/engine-line/resolve-engine-base-url";
import { normalizeH3DurationUs } from "@/lib/studio/h3-duration-us";
import { buildProjectFileUrl } from "@/lib/upscale/project-file-url";
import { useStudioStore } from "@/stores/studio/studio-store";
import { landH3ShotVideo } from "@/lib/comfyui/h3/h3-shot-landing";
import { runH3VideoCandidateMachineCheck } from "@/lib/comfyui/h3/h3-video-machine-check";
import type { StoryboardItem } from "@/types/studio";

/** 清单 HTTP 超时(毫秒):小 JSON,照分镜批量队列通道量级放宽一档。 */
const LIST_HTTP_TIMEOUT_MS = 10_000;
/** 单镜视频下载超时(毫秒):p3 成片为整章最重载荷,给足 120s。 */
const VIDEO_HTTP_TIMEOUT_MS = 120_000;

/** 落盘文件名(项目内 exports/{章}/{镜}/ 下恒定名:重导覆盖,sha 对拍幂等)。 */
export const DAOYAN_P3_FILENAME = "daoyan-p3.mp4";

/** 清单条目(引擎应答归一;seg_id/url 必填,其余信息字段缺省容忍)。 */
export interface DaoyanChapterVideoEntry {
  /** 引擎侧 seg 目录名=分镜 id(导演台导入分镜表时逐镜同源)。 */
  segId: string;
  /** 引擎 /view 相对地址(形如 /view?filename=…&type=output&subfolder=…)。 */
  url: string;
  filename?: string;
  subfolder?: string;
  size?: number;
  mtime?: number;
}

/**
 * 引擎 GET /my_daoyan/chapter_videos 原始应答 → 清单(纯函数,容错:任何畸形
 * 输入都落空清单不抛错——纪律同 parseStoryboardBatchEngineQueueReply)。
 */
export function parseDaoyanChapterVideosReply(raw: unknown): DaoyanChapterVideoEntry[] {
  if (!raw || typeof raw !== "object") return [];
  const videos = (raw as { videos?: unknown }).videos;
  if (!Array.isArray(videos)) return [];
  const entries: DaoyanChapterVideoEntry[] = [];
  for (const item of videos) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as {
      seg_id?: unknown;
      url?: unknown;
      filename?: unknown;
      subfolder?: unknown;
      size?: unknown;
      mtime?: unknown;
    };
    if (typeof candidate.seg_id !== "string" || !candidate.seg_id.trim()) continue;
    if (typeof candidate.url !== "string" || !candidate.url.trim()) continue;
    entries.push({
      segId: candidate.seg_id,
      url: candidate.url,
      ...(typeof candidate.filename === "string" ? { filename: candidate.filename } : {}),
      ...(typeof candidate.subfolder === "string" ? { subfolder: candidate.subfolder } : {}),
      ...(typeof candidate.size === "number" && Number.isFinite(candidate.size) ? { size: candidate.size } : {}),
      ...(typeof candidate.mtime === "number" && Number.isFinite(candidate.mtime) ? { mtime: candidate.mtime } : {}),
    });
  }
  return entries;
}

/** 导入结果:updated=登记待审候选镜数(1201 候选门,在役零写);unchanged=同片幂等跳过(零新增)。 */
export interface DaoyanChapterVideoImportResult {
  updated: number;
  unchanged: number;
  /** D-1:对不上在册分镜的引擎片(seg 无此镜/镜属他章),只报告不落库。 */
  skippedUnmatched: Array<{ segId: string; reason: string }>;
  /** 单镜下载/落盘/探测失败行(其余镜继续)。 */
  failed: Array<{ segId: string; reason: string }>;
}

/** 落候选入参(landVideo 注入面;url/时长/sha 由导入主循环探明)。 */
export interface DaoyanVideoLandInput {
  storyboardId: string;
  /** 已落盘的项目内 project-file:// 地址(候选 filePath)。 */
  url: string;
  /** 幂等对拍指纹(probeMedia 兜底 crypto.subtle);undefined=无法对拍,恒落新候选。 */
  sha256: string | undefined;
  /** 实测微秒时长(正整数化);undefined=登记空,提升时清旧值(共享守卫)。 */
  durationUs: number | undefined;
  projectId: string;
}

/** 落候选结果:landed=登记新候选(candidateId 在);unchanged=同片幂等跳过或镜已不在册(零写)。 */
export interface DaoyanVideoLandOutcome {
  status: "landed" | "unchanged";
  candidateId?: string;
}

/** 全部副作用通道(生产默认实现;测试逐项注入)。 */
export interface DaoyanVideoImportDeps {
  /** 生效引擎 base(远端 settings url 优先,否则本机 127.0.0.1:port);解析失败抛可读错误。 */
  resolveBase: () => Promise<string>;
  /** 拉清单(默认引擎 HTTP;返回原始 JSON)。 */
  fetchListReply: (base: string, chapterId: string) => Promise<unknown>;
  /** 拉单镜视频字节(默认 `${base}${url}` arrayBuffer,120s 超时)。 */
  fetchVideoBytes: (base: string, video: DaoyanChapterVideoEntry) => Promise<ArrayBuffer>;
  /** 落项目文件(默认 projectFiles.writeBinary)。 */
  writeBinary: (
    projectId: string,
    relativePath: string,
    bytes: ArrayBuffer,
  ) => Promise<{ success: boolean; url?: string; error?: string }>;
  /** 主进程 ffprobe 一发取 sha256+duration;桥不可用/探测失败返回 null(走 sha 兜底)。 */
  probeMedia: (url: string) => Promise<{ sha256: string; duration: number } | null>;
  /** probe 失败时的 sha 兜底(默认 crypto.subtle.digest,先例 remotion-shot-plan-builder);失败返回 undefined。 */
  sha256Hex: (bytes: ArrayBuffer) => Promise<string | undefined>;
  /** 候选先落(1201 候选门;默认=landH3ShotVideo 真身 policy="full"+机检+幂等对拍)。 */
  landVideo: (input: DaoyanVideoLandInput) => Promise<DaoyanVideoLandOutcome>;
}

async function defaultResolveBase(): Promise<string> {
  const client = getComfyEngineClient();
  if (!client) throw new Error("引擎客户端不可用(仅桌面应用支持导入导演台视频)");
  const status = await client.getEngineStatus();
  const port = typeof status.port === "number" && Number.isFinite(status.port) && status.port > 0 ? status.port : null;
  const base = await resolveEngineBaseUrl(port);
  if (!base) throw new Error("引擎地址解析失败(本机引擎未运行且未配置远端引擎)");
  return base;
}

const defaultDeps: DaoyanVideoImportDeps = {
  resolveBase: defaultResolveBase,
  fetchListReply: async (base, chapterId) => {
    const response = await fetch(
      `${base}/my_daoyan/chapter_videos?chapter=${encodeURIComponent(chapterId)}`,
      { signal: AbortSignal.timeout(LIST_HTTP_TIMEOUT_MS) },
    );
    if (!response.ok) throw new Error(`导演台视频清单拉取失败(HTTP ${response.status})`);
    return response.json().catch(() => null);
  },
  fetchVideoBytes: async (base, video) => {
    const response = await fetch(`${base}${video.url}`, { signal: AbortSignal.timeout(VIDEO_HTTP_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`导演台视频下载失败(HTTP ${response.status})`);
    return response.arrayBuffer();
  },
  writeBinary: async (projectId, relativePath, bytes) => {
    const bridge = getProjectFilesBridge();
    if (!bridge) return { success: false, error: "项目文件桥不可用(仅桌面应用支持导入)" };
    return bridge.writeBinary({ projectId, relativePath, bytes });
  },
  probeMedia: async (url) => {
    const probe = typeof window !== "undefined" ? window.studioRenderer?.probeMedia : undefined;
    if (!probe) return null;
    try {
      const evidence = await probe(url);
      return { sha256: evidence.sha256, duration: evidence.duration };
    } catch {
      return null;
    }
  },
  sha256Hex: async (bytes) => {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return undefined;
    try {
      const digest = await subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    } catch {
      return undefined;
    }
  },
  /** 候选先落缺省实现:幂等=已存在 meta.storyboardId+filePath+contentSha256
   *  三对拍的候选→unchanged;否则 landH3ShotVideo 真身登记 pending-review
   *  候选(在役五字段零写,AC1)+机检(永不抛错)。p3=整章成片,音频已全部
   *  烧入→policy 恒 "full"(提升时 h3AudioPolicy=full、audioMix 按 full 口径
   *  分档);provider 沿用 "h3-comfyui"(审片区过滤面,新 provider=死端候选)。 */
  landVideo: async (input) => {
    const state = useStudioStore.getState();
    const existing = state.videoCandidates.find((candidate) =>
      candidate.provider === "h3-comfyui"
      && candidate.meta?.storyboardId === input.storyboardId
      && candidate.filePath === input.url
      && typeof candidate.meta?.contentSha256 === "string"
      && candidate.meta.contentSha256 === input.sha256);
    if (existing) return { status: "unchanged" };
    const candidateId = landH3ShotVideo({
      storyboardId: input.storyboardId,
      url: input.url,
      policy: "full",
      h3DurationUs: input.durationUs,
      bridgeItemId: `daoyan:${input.storyboardId}`,
      originProjectId: input.projectId,
    });
    if (!candidateId) return { status: "unchanged" }; // 镜已不在 store(竞态删除)=零写
    await runH3VideoCandidateMachineCheck(candidateId);
    return { status: "landed", candidateId };
  },
};

/** 落盘相对路径段守卫(章/镜 id 进路径前过白名单,防注入段)。 */
function isSafePathSegment(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);
}

/**
 * 导入导演台本章 p3 成片:清单→对拍→逐镜下载落项目→候选先落(1201 候选门,
 * 在役零写;人审通过才提升)。
 * 只更新在册分镜的候选(D-1:unmatched 不 addStoryboard 只报告);单镜失败不拦
 * 其余镜;同 storyboardId+path+sha 的候选已在→unchanged 零新增;sha 变=重出→
 * 落新候选(旧候选保留)。引擎 base 解析失败/清单拉取失败抛可读错误(入口 toast)。
 */
export async function importDaoyanChapterVideos(input: {
  chapterId: string;
  projectId: string;
  storyboards: StoryboardItem[];
  deps?: Partial<DaoyanVideoImportDeps>;
}): Promise<DaoyanChapterVideoImportResult> {
  const deps: DaoyanVideoImportDeps = { ...defaultDeps, ...input.deps };
  const base = await deps.resolveBase();
  if (!base) throw new Error("引擎地址解析失败,无法拉取导演台视频清单");
  const videos = parseDaoyanChapterVideosReply(await deps.fetchListReply(base, input.chapterId));

  const result: DaoyanChapterVideoImportResult = { updated: 0, unchanged: 0, skippedUnmatched: [], failed: [] };
  for (const video of videos) {
    const storyboard = input.storyboards.find((item) => item.id === video.segId);
    if (!storyboard) {
      result.skippedUnmatched.push({ segId: video.segId, reason: "分镜不在册" });
      continue;
    }
    if (storyboard.episodeId !== input.chapterId) {
      result.skippedUnmatched.push({ segId: video.segId, reason: `分镜属他章(${storyboard.episodeId})` });
      continue;
    }
    try {
      if (!isSafePathSegment(input.chapterId) || !isSafePathSegment(storyboard.id)) {
        throw new Error("章/镜 id 不合法,拒绝落盘路径");
      }
      const bytes = await deps.fetchVideoBytes(base, video);
      const relativePath = `exports/${input.chapterId}/${storyboard.id}/${DAOYAN_P3_FILENAME}`;
      const written = await deps.writeBinary(input.projectId, relativePath, bytes);
      if (!written.success) throw new Error(written.error ?? "项目内落盘失败");
      const path = buildProjectFileUrl(input.projectId, relativePath);
      const probe = await deps.probeMedia(path);
      const sha = probe?.sha256 ?? (await deps.sha256Hex(bytes));
      // B1 同款守卫:仅正整数微秒放行;probe 失败无时长=undefined(登记空,
      // 提升时清旧值——旧片实测时长不得冒充新片,口径同 comfy-bridge-writeback-consumer)
      const durationUs = normalizeH3DurationUs(
        probe && Number.isFinite(probe.duration) && probe.duration > 0
          ? Math.round(probe.duration * 1_000_000)
          : undefined,
      );
      // 1201 候选门:候选先落(幂等对拍在 landVideo 缺省实现内;在役零写)
      const outcome = await deps.landVideo({
        storyboardId: storyboard.id,
        url: path,
        sha256: sha,
        durationUs,
        projectId: input.projectId,
      });
      if (outcome.status === "unchanged") {
        result.unchanged += 1;
        continue;
      }
      result.updated += 1;
    } catch (error) {
      result.failed.push({ segId: video.segId, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;
}
