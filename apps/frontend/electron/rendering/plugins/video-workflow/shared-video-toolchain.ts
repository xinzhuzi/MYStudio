import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface SharedVideoToolchainPair {
  ffmpegExecutable: string;
  ffprobeExecutable: string;
}

/** 一对 ffmpeg/ffprobe 的绝对路径(VideoWorkflowRuntimePaths 的子集,结构兼容)。 */
export type SharedVideoToolchainPaths = SharedVideoToolchainPair;

/** 探针调用可执行文件的方式(与 VideoWorkflowRuntimeProbeDeps.execFile 同一契约)。 */
export type SharedVideoToolchainExecFile = (
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number; cwd?: string; env?: NodeJS.ProcessEnv },
) => Promise<{ stdout?: string; stderr?: string }>;

export interface SharedVideoToolchainSelectionOptions {
  configuredFfmpeg?: string;
  configuredFfprobe?: string;
  bundledFfmpeg: string;
  bundledFfprobe: string;
  platform?: NodeJS.Platform;
  fileExists?: (filePath: string) => boolean;
  homebrewBinDir?: string;
}

/**
 * 整章成片缺一不可:派生输入靠 tpad/apad,最终合成烧字幕靠 subtitles 滤镜(libass)与 libx264 编码器。
 * 包内 Remotion 自带的裁剪版 n7.1 只有 apad;Homebrew 默认的 ffmpeg 也不带 libass。
 */
export const REQUIRED_VIDEO_TOOLCHAIN_FILTERS: readonly string[] = ["tpad", "apad", "subtitles"];
export const REQUIRED_VIDEO_TOOLCHAIN_ENCODERS: readonly string[] = ["libx264"];

/**
 * 在 `-filters` / `-encoders` 清单里按名字找一行。旗标列按实测:滤镜 2–3 个字符
 * (Remotion 自带 n7.1 是 3 个如 `T.. apad`,Homebrew 9.1 是 2 个如 `.. subtitles`),
 * 编码器 6 个(如 `V....D libx264`);上下各留一列余量,ffmpeg 将来增删旗标列也不会把
 * 能力齐全的构建误判成缺项。名字两侧必须是空白,xtpad / libx264rgb 不算命中。
 */
export function listsVideoToolchainCapability(listing: string, kind: "filter" | "encoder", name: string): boolean {
  const flagColumn = kind === "filter" ? "[TSC.]{1,4}" : "[A-Z.]{3,8}";
  return new RegExp(`^\\s*${flagColumn}\\s+${name}\\s`, "m").test(listing);
}

const VIDEO_TOOLCHAIN_GAP_LABELS: Record<string, string> = {
  ffmpeg: "ffmpeg 本体(-version 跑不起来)",
  ffprobe: "ffprobe 本体(-version 跑不起来)",
  "ffmpeg-path": "ffmpeg 路径",
  "ffprobe-path": "ffprobe 路径",
  "ffmpeg-filters": "滤镜清单(-filters 跑不起来)",
  "ffmpeg-encoders": "编码器清单(-encoders 跑不起来)",
  "ffmpeg-filter-tpad": "tpad 滤镜",
  "ffmpeg-filter-apad": "apad 滤镜",
  "ffmpeg-filter-subtitles": "subtitles 滤镜(烧字幕)",
  "ffmpeg-encoder-libx264": "libx264 编码器(最终合成)",
};

/**
 * 工具链缺项的人话与该装哪一套,一句话;缺项里没有工具链项时返回空串。
 * rejectedPathToolchains 是启动期被否的 PATH 候选(Windows 专用):点名它们,用户才知道不是「没装」而是「装的那套没过检」。
 */
export function describeVideoToolchainGap(
  missing: readonly string[],
  platform: NodeJS.Platform,
  rejectedPathToolchains: readonly { ffmpegExecutable: string; missing: readonly string[] }[] = [],
): string {
  const label = (item: string) => VIDEO_TOOLCHAIN_GAP_LABELS[item] ?? item;
  const gaps = missing.filter((item) => VIDEO_TOOLCHAIN_GAP_LABELS[item]);
  if (gaps.length === 0) return "";
  const install = platform === "darwin"
    ? "Mac 请 brew install ffmpeg-full 并把默认链接切过去(brew unlink ffmpeg && brew link --force ffmpeg-full)"
    : platform === "win32" && rejectedPathToolchains.length > 0
      ? `Windows 请把 gyan.dev 的 full 或 essentials 版的 bin 目录排到 PATH 最前面(启动时试过 PATH 上的 ${rejectedPathToolchains.map((pair) => `${pair.ffmpegExecutable},缺 ${pair.missing.map(label).join("、")}`).join(";")})`
      : platform === "win32"
        ? "Windows 请安装 gyan.dev 的 full 或 essentials 版,并把它的 bin 目录加进 PATH"
        : "请安装带 libass 与 libx264 的 FFmpeg";
  return `当前 FFmpeg 缺 ${gaps.map(label).join("、")};${install}`;
}

/**
 * Resolve one process-wide FFmpeg/ffprobe pair without downloading tools.
 * A partial explicit override is preserved so the runtime probe can surface it
 * as blocked instead of silently selecting a different installation.
 */
export function selectSharedVideoToolchain(
  options: SharedVideoToolchainSelectionOptions,
): SharedVideoToolchainPair {
  const configuredFfmpeg = options.configuredFfmpeg?.trim() ?? "";
  const configuredFfprobe = options.configuredFfprobe?.trim() ?? "";
  if (configuredFfmpeg || configuredFfprobe) {
    return {
      ffmpegExecutable: configuredFfmpeg,
      ffprobeExecutable: configuredFfprobe,
    };
  }
  const fileExists = options.fileExists ?? fs.existsSync;
  if ((options.platform ?? process.platform) === "darwin") {
    const homebrewBinDir = options.homebrewBinDir ?? "/opt/homebrew/bin";
    const homebrewPair = {
      ffmpegExecutable: path.join(homebrewBinDir, "ffmpeg"),
      ffprobeExecutable: path.join(homebrewBinDir, "ffprobe"),
    };
    if (fileExists(homebrewPair.ffmpegExecutable) && fileExists(homebrewPair.ffprobeExecutable)) {
      return homebrewPair;
    }
  }
  return {
    ffmpegExecutable: options.bundledFfmpeg,
    ffprobeExecutable: options.bundledFfprobe,
  };
}

// 商店应用的「执行别名」是 0 字节占位件:existsSync 为真,跑它只会弹出商店。
function isNonEmptyFile(filePath: string): boolean {
  try {
    const stats = fs.statSync(filePath);
    return stats.isFile() && stats.size > 0;
  } catch {
    return false;
  }
}

/**
 * PATH 上依次成对的 ffmpeg(.exe)/ffprobe(.exe),同目录为一对,最多 limit 对。
 * 系统级 PATH 排在用户级之前:系统里的旧 ffmpeg 会盖住用户正确装的那套,所以不能只看第一对。
 */
export function findPathVideoToolchainCandidates(
  searchPath: string,
  platform: NodeJS.Platform = process.platform,
  fileExists: (filePath: string) => boolean = isNonEmptyFile,
  limit = 2,
): SharedVideoToolchainPair[] {
  const win32 = platform === "win32";
  const pathApi = win32 ? path.win32 : path.posix;
  const suffix = win32 ? ".exe" : "";
  const candidates: SharedVideoToolchainPair[] = [];
  for (const rawEntry of searchPath.split(win32 ? ";" : ":")) {
    if (candidates.length >= limit) break;
    const directory = rawEntry.trim().replace(/^"(.*)"$/, "$1");
    if (!directory) continue;
    const pair = {
      ffmpegExecutable: pathApi.join(directory, `ffmpeg${suffix}`),
      ffprobeExecutable: pathApi.join(directory, `ffprobe${suffix}`),
    };
    if (fileExists(pair.ffmpegExecutable) && fileExists(pair.ffprobeExecutable)) candidates.push(pair);
  }
  return candidates;
}

export interface SharedVideoToolchainStartupOptions extends SharedVideoToolchainSelectionOptions {
  /** PATH 的来源;只有 Windows 档会读,测试里传入而不改真 PATH。 */
  searchPath: string;
}

/** ffmpeg 清单探针的两张表:旗标、清单种类、必需项、跑不起来时记的缺项码。 */
const VIDEO_TOOLCHAIN_LISTINGS = [
  ["-filters", "filter", REQUIRED_VIDEO_TOOLCHAIN_FILTERS, "ffmpeg-filters"],
  ["-encoders", "encoder", REQUIRED_VIDEO_TOOLCHAIN_ENCODERS, "ffmpeg-encoders"],
] as const;

/**
 * 启动期探针挂在 whenReady 关键路径上:单次 8 秒(首次运行被杀毒扫描的大体积 ffmpeg.exe 要几秒),
 * 整轮预算 16 秒,每次调用按剩余预算夹超时——PATH 上有挂死的 ffmpeg.exe 也不会让窗口迟迟不出。
 */
const STARTUP_TOOLCHAIN_PROBE_CALL_TIMEOUT_MS = 8_000;
const STARTUP_TOOLCHAIN_PROBE_BUDGET_MS = 16_000;

/** 启动期被否的 PATH 候选(进程级事实):设置页探针报缺项时一并点名,免得用户照提示装了还被挡。 */
let rejectedPathToolchains: Array<{ ffmpegExecutable: string; missing: string[] }> = [];

/**
 * 启动期接线。同步选型当场写进 process.env(环境量 → Mac Homebrew → 包内自带,与旧行为一致);
 * 返回的 verified 在 whenReady 里 await 一次:Windows 上环境量没显式给时,依次试 PATH 上成对的
 * ffmpeg/ffprobe(最多两对),探针验过才换上,否则维持同步选型。其它平台 verified 原样落定,永不出错。
 */
export function startSharedVideoToolchain(
  options: SharedVideoToolchainStartupOptions,
  deps: { execFile?: SharedVideoToolchainExecFile; platform?: NodeJS.Platform; log?: (message: string) => void } = {},
): { sync: SharedVideoToolchainPair; verified: Promise<SharedVideoToolchainPair> } {
  const platform = deps.platform ?? options.platform ?? process.platform;
  const log = deps.log ?? ((message: string) => console.warn(message));
  const apply = (pair: SharedVideoToolchainPair): SharedVideoToolchainPair => {
    process.env.MYSTUDIO_FFMPEG_PATH = pair.ffmpegExecutable;
    process.env.MYSTUDIO_FFPROBE_PATH = pair.ffprobeExecutable;
    return pair;
  };
  const sync = apply(selectSharedVideoToolchain(options));
  const run = deps.execFile ?? ((file, args, execOptions) => execFileAsync(file, args, execOptions));
  const verified = (async () => {
    rejectedPathToolchains = [];
    if (platform !== "win32" || options.configuredFfmpeg?.trim() || options.configuredFfprobe?.trim()) return sync;
    const deadline = Date.now() + STARTUP_TOOLCHAIN_PROBE_BUDGET_MS;
    for (const candidate of findPathVideoToolchainCandidates(options.searchPath, platform, options.fileExists)) {
      if (Date.now() >= deadline) break;
      const runWithinBudget: typeof run = (file, args, execOptions) => run(file, args, {
        ...execOptions,
        timeout: Math.max(500, Math.min(execOptions.timeout, deadline - Date.now())),
      });
      const probed = await probeSharedVideoToolchain(candidate, runWithinBudget, platform, STARTUP_TOOLCHAIN_PROBE_CALL_TIMEOUT_MS);
      if (probed.missing.length === 0) return apply(candidate);
      // 被否的 ffmpeg 点名:系统级 PATH 里的旧 ffmpeg 会排在用户装的那套前面,排查时要知道测过谁。
      rejectedPathToolchains.push({ ffmpegExecutable: candidate.ffmpegExecutable, missing: probed.missing });
      log(`[video-toolchain] PATH 上的 ${candidate.ffmpegExecutable} 未通过检查: ${probed.missing.join(", ")}`);
    }
    return sync;
  })().catch(() => sync);
  return { sync, verified };
}

/**
 * Every video-workflow process receives the same absolute FFmpeg/ffprobe pair.
 * Remotion's macOS compositor binaries ship their dylibs beside the executable,
 * so child processes must inherit that directory through DYLD_LIBRARY_PATH.
 */
export function buildSharedToolchainEnv(
  paths: SharedVideoToolchainPaths,
  extra: Partial<NodeJS.ProcessEnv> = {},
): NodeJS.ProcessEnv {
  const toolDirectories = [paths.ffmpegExecutable, paths.ffprobeExecutable]
    .filter((value) => path.isAbsolute(value))
    .map((value) => path.dirname(value));
  const requestedPath = extra.PATH ?? "";
  const inheritedPath = process.env.PATH ?? "";
  const requestedDylibPath = extra.DYLD_LIBRARY_PATH ?? "";
  const inheritedDylibPath = process.env.DYLD_LIBRARY_PATH ?? "";
  return {
    ...process.env,
    ...extra,
    MYSTUDIO_FFMPEG_PATH: paths.ffmpegExecutable,
    MYSTUDIO_FFPROBE_PATH: paths.ffprobeExecutable,
    PATH: [...toolDirectories, requestedPath, inheritedPath].filter(Boolean).join(path.delimiter),
    ...(process.platform === "darwin"
      ? { DYLD_LIBRARY_PATH: [...toolDirectories, requestedDylibPath, inheritedDylibPath].filter(Boolean).join(path.delimiter) }
      : {}),
  } as NodeJS.ProcessEnv;
}

export async function probeSharedVideoToolchain(
  paths: SharedVideoToolchainPaths,
  run: SharedVideoToolchainExecFile,
  platform: NodeJS.Platform = process.platform,
  timeoutMs = 15_000,
): Promise<{ missing: string[]; versions: { ffmpeg?: string; ffprobe?: string }; gap: string }> {
  const missing: string[] = [];
  const versions: { ffmpeg?: string; ffprobe?: string } = {};
  // 路径按所属平台判:Windows 选型在测试里跑在 Mac 宿主上,盘符路径对 posix.isAbsolute 不是绝对路径。
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  const pair: Array<["ffmpeg" | "ffprobe", string]> = [
    ["ffmpeg", paths.ffmpegExecutable],
    ["ffprobe", paths.ffprobeExecutable],
  ];
  for (const [key, executable] of pair) {
    if (!pathApi.isAbsolute(executable)) {
      missing.push(`${key}-path`);
      continue;
    }
    try {
      const result = await run(executable, ["-version"], {
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        env: buildSharedToolchainEnv(paths),
      });
      versions[key] = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim().split("\n")[0];
    } catch {
      missing.push(key);
    }
  }
  if (!missing.includes("ffmpeg") && !missing.includes("ffmpeg-path")) {
    for (const [flag, kind, required, failureCode] of VIDEO_TOOLCHAIN_LISTINGS) {
      try {
        const result = await run(paths.ffmpegExecutable, ["-hide_banner", flag], {
          timeout: timeoutMs,
          maxBuffer: 4 * 1024 * 1024,
          env: buildSharedToolchainEnv(paths),
        });
        const listing = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
        for (const name of required) {
          if (!listsVideoToolchainCapability(listing, kind, name)) missing.push(`ffmpeg-${kind}-${name}`);
        }
      } catch {
        missing.push(failureCode);
      }
    }
  }
  return { missing, versions, gap: describeVideoToolchainGap(missing, platform, rejectedPathToolchains) };
}
