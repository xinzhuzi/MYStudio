import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const VIDEO_USE_SOURCE_COMMIT = "43cfc566833548093455c9d4a46bd69913b7e552" as const;
export const HYPERFRAMES_SOURCE_COMMIT = "3aa68869f7d4cec8b37cdfcb9cd539389b63abed" as const;
export const HYPERFRAMES_NPM_VERSION = "0.8.143" as const;
export const VIDEO_USE_PROFILE_ID = "video-use-managed-python-v1" as const;
export const HYPERFRAMES_PROFILE_ID = "hyperframes-electron-node-v1" as const;
export const VIDEO_SHOTCRAFT_SOURCE_COMMIT = "5ddbf521038b0a7accfb6dc1e0a9eb29c67277ab" as const;
export const VIDEO_SHOTCRAFT_SOURCE_URL = "https://github.com/Vincentwei1021/video-shotcraft" as const;
export const VIDEO_SHOTCRAFT_PROFILE_ID = "video-shotcraft-library-v1" as const;
/** 固定 commit 内容锚:下载后逐文件 SHA-256 比对,防传输损坏与上游漂移(升版随 commit 一起换)。 */
export const VIDEO_SHOTCRAFT_ANCHOR_SHA256 = {
  "SKILL.md": "12696ad78212f9036cbb76bd46be305094686db64d9cf72f69a6e650eba3ebbc",
  "gallery/api/library.json": "ee26285c40774272d7782f6d8ff28a8f7b559f13cdf6f5641eac1463417190e4",
} as const;

export interface VideoWorkflowRuntimePaths {
  storageBasePath: string;
  pythonRuntimeDir: string;
  pythonExecutable: string;
  videoUseProfileDir: string;
  videoUseUpstreamRoot: string;
  videoUseLockPath: string;
  videoUseMarkerPath: string;
  electronExecutable: string;
  hyperFramesProfileDir: string;
  hyperFramesMarkerPath: string;
  hyperFramesCliPath: string;
  hyperFramesBrowserPath: string;
  videoShotcraftProfileDir: string;
  videoShotcraftContentDir: string;
  videoShotcraftMarkerPath: string;
  ffmpegExecutable: string;
  ffprobeExecutable: string;
}

export interface VideoWorkflowRuntimeProbeResult {
  state: "ready" | "needs-runtime" | "update-available" | "blocked" | "error";
  paths: VideoWorkflowRuntimePaths;
  missing: string[];
  versions: { python?: string; node?: string; browser?: string; ffmpeg?: string; ffprobe?: string };
  message?: string;
}

export interface VideoWorkflowRuntimeProbeDeps {
  fileExists?: (filePath: string) => boolean;
  execFile?: (
    file: string,
    args: string[],
    options: { timeout: number; maxBuffer: number; cwd?: string; env?: NodeJS.ProcessEnv },
  ) => Promise<{ stdout?: string; stderr?: string }>;
}

export interface SharedVideoToolchainPair {
  ffmpegExecutable: string;
  ffprobeExecutable: string;
}

export interface SharedVideoToolchainSelectionOptions {
  configuredFfmpeg?: string;
  configuredFfprobe?: string;
  bundledFfmpeg: string;
  bundledFfprobe: string;
  platform?: NodeJS.Platform;
  fileExists?: (filePath: string) => boolean;
  homebrewBinDir?: string;
}

export interface VideoUseProfileMarkerV1 {
  schemaVersion: 1;
  profileId: typeof VIDEO_USE_PROFILE_ID;
  sourceCommit: typeof VIDEO_USE_SOURCE_COMMIT;
  pythonExecutable: string;
  upstreamRoot: string;
  lockPath: string;
  lockSha256: string;
  createdAt: number;
  verifiedAt: number;
}

export interface HyperFramesProfileMarkerV1 {
  schemaVersion: 1;
  profileId: typeof HYPERFRAMES_PROFILE_ID;
  sourceCommit: typeof HYPERFRAMES_SOURCE_COMMIT;
  npmVersion: typeof HYPERFRAMES_NPM_VERSION;
  electronExecutable: string;
  cliPath: string;
  createdAt: number;
  verifiedAt: number;
}

export interface VideoShotcraftProfileMarkerV1 {
  schemaVersion: 1;
  profileId: typeof VIDEO_SHOTCRAFT_PROFILE_ID;
  sourceCommit: typeof VIDEO_SHOTCRAFT_SOURCE_COMMIT;
  contentRoot: string;
  anchorSha256: Record<string, string>;
  createdAt: number;
  verifiedAt: number;
}

const HYPERFRAMES_OPTIONAL_DOCTOR_CHECKS = new Set([
  "whisper-cpp",
  "TTS (Kokoro)",
  "BGM (MusicGen)",
  "Docker",
  "Docker running",
  // 0.8.x doctor 新增的环境/硬件/可选集成检查(2026-10-10 实跑 0.8.143 取名):
  // 均非 overlay 渲染链路门禁,失败不挡 ready,但保持 fail-closed 于未知未来新名。
  "CPU",
  "Memory",
  "Disk",
  "Frames cache",
  "Archive extractor",
  "Settings lock",
  "Environment",
  "onnxruntime-node",
  "@google/genai",
]);
const HYPERFRAMES_REQUIRED_DOCTOR_CHECKS = new Set([
  "Version",
  "Node.js",
  "FFmpeg",
  "FFprobe",
  "Chrome",
]);

/**
 * HyperFrames' doctor reports optional authoring integrations (Scribe/TTS,
 * MusicGen and Docker) in the same `ok` aggregate as the HTML renderer. Those
 * integrations are outside MYStudio's overlay contract; only the renderer,
 * browser and shared toolchain checks are readiness gates.
 */
export function isHyperFramesDoctorReady(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const checks = (value as { checks?: unknown }).checks;
  if (!Array.isArray(checks)) return false;
  const normalized = checks.filter((check): check is { name: string; ok: boolean; detail?: string } => (
    !!check
    && typeof check === "object"
    && typeof (check as { name?: unknown }).name === "string"
    && typeof (check as { ok?: unknown }).ok === "boolean"
    && ((check as { detail?: unknown }).detail === undefined || typeof (check as { detail?: unknown }).detail === "string")
  ));
  if (normalized.length !== checks.length) return false;
  const isCheckReady = (check: { name: string; ok: boolean; detail?: string }) => (
    check.ok
    || (check.name === "Version" && typeof check.detail === "string" && check.detail.startsWith(HYPERFRAMES_NPM_VERSION))
  );
  if (![...HYPERFRAMES_REQUIRED_DOCTOR_CHECKS].every((name) => normalized.some((check) => check.name === name && isCheckReady(check)))) {
    return false;
  }
  return normalized.every((check) => isCheckReady(check) || HYPERFRAMES_OPTIONAL_DOCTOR_CHECKS.has(check.name));
}

function resolveSharedExecutable(...environmentKeys: string[]): string {
  for (const environmentKey of environmentKeys) {
    const configured = process.env[environmentKey]?.trim() ?? "";
    if (path.isAbsolute(configured)) return configured;
  }
  return "";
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

/**
 * Every video-workflow process receives the same absolute FFmpeg/ffprobe pair.
 * Remotion's macOS compositor binaries ship their dylibs beside the executable,
 * so child processes must inherit that directory through DYLD_LIBRARY_PATH.
 */
export function buildSharedToolchainEnv(
  paths: Pick<VideoWorkflowRuntimePaths, "ffmpegExecutable" | "ffprobeExecutable">,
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

async function probeSharedVideoToolchain(
  paths: VideoWorkflowRuntimePaths,
  run: NonNullable<VideoWorkflowRuntimeProbeDeps["execFile"]>,
): Promise<Pick<VideoWorkflowRuntimeProbeResult, "missing" | "versions">> {
  const missing: string[] = [];
  const versions: VideoWorkflowRuntimeProbeResult["versions"] = {};
  const pair: Array<["ffmpeg" | "ffprobe", string]> = [
    ["ffmpeg", paths.ffmpegExecutable],
    ["ffprobe", paths.ffprobeExecutable],
  ];
  for (const [key, executable] of pair) {
    if (!path.isAbsolute(executable)) {
      missing.push(`${key}-path`);
      continue;
    }
    try {
      const result = await run(executable, ["-version"], {
        timeout: 15_000,
        maxBuffer: 2 * 1024 * 1024,
        env: buildSharedToolchainEnv(paths),
      });
      versions[key] = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim().split("\n")[0];
    } catch {
      missing.push(key);
    }
  }
  if (!missing.includes("ffmpeg") && !missing.includes("ffmpeg-path")) {
    try {
      const result = await run(paths.ffmpegExecutable, ["-hide_banner", "-filters"], {
        timeout: 15_000,
        maxBuffer: 4 * 1024 * 1024,
        env: buildSharedToolchainEnv(paths),
      });
      const filters = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
      // 旗标列的位数按实测:Remotion 自带的 n7.1 是 3 个字符(如 T.. apad),Homebrew 的 9.0.2 是 2 个(如 T. apad)。
      for (const requiredFilter of ["tpad", "apad"]) {
        if (!new RegExp(`^\\s*[TSC.]{2,3}\\s+${requiredFilter}\\s`, "m").test(filters)) {
          missing.push(`ffmpeg-filter-${requiredFilter}`);
        }
      }
    } catch {
      missing.push("ffmpeg-filters");
    }
  }
  return { missing, versions };
}

export function resolveVideoWorkflowRuntimePaths(
  storageBasePath: string,
  platform: NodeJS.Platform = process.platform,
  electronExecutable: string = process.execPath,
): VideoWorkflowRuntimePaths {
  if (!path.isAbsolute(storageBasePath)) throw new Error(`storageBasePath 必须是绝对路径: ${storageBasePath}`);
  const pythonRuntimeDir = path.join(storageBasePath, "python");
  const pythonExecutable = platform === "win32"
    ? path.join(pythonRuntimeDir, "python.exe")
    : path.join(pythonRuntimeDir, "bin", "python3");
  const hyperFramesProfileDir = path.join(storageBasePath, "hyperframes-profile");
  const hyperFramesCliPath = path.join(hyperFramesProfileDir, "node_modules", "hyperframes", "bin", "hyperframes.mjs");
  const videoUseProfileDir = path.join(pythonRuntimeDir, "profiles", "video-use");
  const videoUseUpstreamRoot = path.join(videoUseProfileDir, "upstream");
  const videoShotcraftProfileDir = path.join(storageBasePath, "video-shotcraft-profile");
  return {
    storageBasePath,
    pythonRuntimeDir,
    pythonExecutable,
    videoUseProfileDir,
    videoUseUpstreamRoot,
    videoUseLockPath: path.join(videoUseProfileDir, "requirements-video-use.lock"),
    videoUseMarkerPath: path.join(videoUseProfileDir, "profile.json"),
    electronExecutable,
    hyperFramesProfileDir,
    hyperFramesMarkerPath: path.join(hyperFramesProfileDir, "profile.json"),
    hyperFramesCliPath,
    hyperFramesBrowserPath: resolveSharedExecutable("HYPERFRAMES_BROWSER_PATH", "PRODUCER_HEADLESS_SHELL_PATH"),
    videoShotcraftProfileDir,
    videoShotcraftContentDir: path.join(videoShotcraftProfileDir, "content"),
    videoShotcraftMarkerPath: path.join(videoShotcraftProfileDir, "profile.json"),
    ffmpegExecutable: resolveSharedExecutable("MYSTUDIO_FFMPEG_PATH"),
    ffprobeExecutable: resolveSharedExecutable("MYSTUDIO_FFPROBE_PATH"),
  };
}

export async function probeVideoWorkflowRuntime(
  paths: VideoWorkflowRuntimePaths,
  deps: VideoWorkflowRuntimeProbeDeps = {},
): Promise<VideoWorkflowRuntimeProbeResult> {
  const fileExists = deps.fileExists ?? fs.existsSync;
  const run = deps.execFile ?? ((file, args, options) => execFileAsync(file, args, options));
  const missing: string[] = [];
  if (!fileExists(paths.pythonExecutable)) missing.push("managed-python");
  if (!fileExists(paths.videoUseMarkerPath)) missing.push("video-use-profile");
  if (!fileExists(paths.electronExecutable)) missing.push("electron");
  if (!fileExists(paths.hyperFramesMarkerPath)) missing.push("hyperframes-profile");
  if (!fileExists(paths.hyperFramesCliPath)) missing.push("hyperframes-cli");
  const versions: VideoWorkflowRuntimeProbeResult["versions"] = {};
  const probes: Array<[keyof typeof versions, string, string[]]> = [
    ["python", paths.pythonExecutable, ["--version"]],
    ["node", paths.electronExecutable, ["--version"]],
  ];
  for (const [key, executable, args] of probes) {
    if (!path.isAbsolute(executable)) {
      missing.push(`${key}-path`);
      continue;
    }
    try {
      const result = await run(executable, args, {
        timeout: 15_000,
        maxBuffer: 2 * 1024 * 1024,
        env: { ...buildSharedToolchainEnv(paths), ELECTRON_RUN_AS_NODE: "1" },
      });
      versions[key] = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim().split("\n")[0];
    } catch {
      missing.push(key);
    }
  }
  const toolchain = await probeSharedVideoToolchain(paths, run);
  missing.push(...toolchain.missing);
  Object.assign(versions, toolchain.versions);
  if (missing.includes("managed-python") || missing.includes("electron")) {
    return { state: "needs-runtime", paths, missing, versions, message: "请先在视频工作流插件设置中准备共享运行时" };
  }
  if (missing.length > 0) {
    return { state: "blocked", paths, missing, versions, message: `共享依赖未通过检查: ${missing.join(", ")}` };
  }
  if (!/^Python\s+3\.12\./.test(versions.python ?? "")) {
    return { state: "blocked", paths, missing: ["python-version"], versions, message: "video-use 必须复用 managed Python 3.12" };
  }
  if (!/^v?(2[2-9]|[3-9]\d)\./.test(versions.node ?? "")) {
    return { state: "blocked", paths, missing: ["node-version"], versions, message: "HyperFrames 需要 Node >= 22（Electron 内置 Node）" };
  }
  return { state: "ready", paths, missing, versions };
}

export async function probeVideoWorkflowAlignmentRuntime(
  paths: VideoWorkflowRuntimePaths,
  deps: VideoWorkflowRuntimeProbeDeps = {},
): Promise<VideoWorkflowRuntimeProbeResult> {
  const fileExists = deps.fileExists ?? fs.existsSync;
  const run = deps.execFile ?? ((file, args, options) => execFileAsync(file, args, options));
  const missing: string[] = [];
  if (!fileExists(paths.pythonExecutable)) missing.push("managed-python");
  const versions: VideoWorkflowRuntimeProbeResult["versions"] = {};
  if (missing.length === 0) {
    try {
      const result = await run(paths.pythonExecutable, ["--version"], {
        timeout: 15_000,
        maxBuffer: 2 * 1024 * 1024,
        env: buildSharedToolchainEnv(paths),
      });
      versions.python = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim().split("\n")[0];
    } catch {
      missing.push("python");
    }
  }
  if (missing.includes("managed-python")) {
    return { state: "needs-runtime", paths, missing, versions, message: "请先在视频工作流插件设置中准备共享 Python 3.12" };
  }
  if (missing.length > 0) {
    return { state: "blocked", paths, missing, versions, message: `共享 Python 未通过检查: ${missing.join(", ")}` };
  }
  if (!/^Python\s+3\.12\./.test(versions.python ?? "")) {
    return { state: "blocked", paths, missing: ["python-version"], versions, message: "原文强制对齐必须复用 managed Python 3.12" };
  }
  return { state: "ready", paths, missing, versions };
}

/**
 * video-use runs before HyperFrames.  Its chapter worker must not be blocked
 * by the optional Node 22/HyperFrames profile that is only needed after the
 * user has reviewed the EDL and preview.
 */
export async function probeVideoUseRuntime(
  paths: VideoWorkflowRuntimePaths,
  deps: VideoWorkflowRuntimeProbeDeps = {},
): Promise<VideoWorkflowRuntimeProbeResult> {
  const alignment = await probeVideoWorkflowAlignmentRuntime(paths, deps);
  if (alignment.state !== "ready") return alignment;
  const fileExists = deps.fileExists ?? fs.existsSync;
  const run = deps.execFile ?? ((file, args, options) => execFileAsync(file, args, options));
  const missing: string[] = [];
  if (!fileExists(paths.videoUseMarkerPath)) missing.push("video-use-profile");
  const versions = { ...alignment.versions };
  const toolchain = await probeSharedVideoToolchain(paths, run);
  missing.push(...toolchain.missing);
  Object.assign(versions, toolchain.versions);
  if (missing.includes("video-use-profile")) {
    return { state: "needs-runtime", paths, missing, versions, message: "请先准备 video-use profile" };
  }
  const profile = readJsonFile(paths.videoUseMarkerPath);
  if (!profile
    || profile.schemaVersion !== 1
    || profile.profileId !== VIDEO_USE_PROFILE_ID
    || profile.pythonExecutable !== paths.pythonExecutable
    || profile.upstreamRoot !== paths.videoUseUpstreamRoot
    || profile.lockPath !== paths.videoUseLockPath
    || typeof profile.lockSha256 !== "string"
    || !/^[a-f0-9]{64}$/.test(profile.lockSha256)
    || !fileExists(paths.videoUseLockPath)) {
    return {
      state: "blocked",
      paths,
      missing: ["video-use-profile-invalid"],
      versions,
      message: "video-use profile marker、lock 或 managed Python 路径不一致",
    };
  }
  if (profile.sourceCommit !== VIDEO_USE_SOURCE_COMMIT) {
    return {
      state: "update-available",
      paths,
      missing: ["video-use-update-available"],
      versions,
      message: `video-use 可更新到应用锁定版本 ${VIDEO_USE_SOURCE_COMMIT}`,
    };
  }
  try {
    if (sha256File(paths.videoUseLockPath) !== profile.lockSha256) {
      return {
        state: "blocked",
        paths,
        missing: ["video-use-lock-drift"],
        versions,
        message: "video-use lock SHA-256 与 profile marker 不一致",
      };
    }
  } catch {
    return {
      state: "blocked",
      paths,
      missing: ["video-use-lock-missing"],
      versions,
      message: "video-use lock 文件无法读取",
    };
  }
  try {
    await run(paths.pythonExecutable, ["-c", "import librosa, matplotlib, PIL, numpy"], {
      timeout: 60_000,
      maxBuffer: 2 * 1024 * 1024,
      cwd: paths.videoUseProfileDir,
      env: buildSharedToolchainEnv(paths),
    });
  } catch (error) {
    return {
      state: "blocked",
      paths,
      missing: ["video-use-dependencies"],
      versions,
      message: `video-use managed Python 依赖未完整安装: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (missing.length > 0) {
    return { state: "blocked", paths, missing, versions, message: `video-use 共享依赖未通过检查: ${missing.join(", ")}` };
  }
  return { state: "ready", paths, missing, versions };
}

/** HyperFrames has its own Node 22 sidecar and does not require video-use. */
export async function probeHyperFramesRuntime(
  paths: VideoWorkflowRuntimePaths,
  deps: VideoWorkflowRuntimeProbeDeps = {},
  options: { browserPath?: string } = {},
): Promise<VideoWorkflowRuntimeProbeResult> {
  const fileExists = deps.fileExists ?? fs.existsSync;
  const run = deps.execFile ?? ((file, args, options) => execFileAsync(file, args, options));
  const missing: string[] = [];
  if (!fileExists(paths.electronExecutable)) missing.push("electron");
  if (!fileExists(paths.hyperFramesMarkerPath)) missing.push("hyperframes-profile");
  if (!fileExists(paths.hyperFramesCliPath)) missing.push("hyperframes-cli");
  const versions: VideoWorkflowRuntimeProbeResult["versions"] = {};
  for (const [key, executable, args] of [
    ["node", paths.electronExecutable, ["--version"]],
  ] as Array<[keyof VideoWorkflowRuntimeProbeResult["versions"], string, string[]]>) {
    if (!path.isAbsolute(executable)) {
      missing.push(`${key}-path`);
      continue;
    }
    try {
      const result = await run(executable, args, {
        timeout: 15_000,
        maxBuffer: 2 * 1024 * 1024,
        env: { ...buildSharedToolchainEnv(paths), ELECTRON_RUN_AS_NODE: "1" },
      });
      versions[key] = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim().split("\n")[0];
    } catch {
      missing.push(key);
    }
  }
  const toolchain = await probeSharedVideoToolchain(paths, run);
  missing.push(...toolchain.missing);
  Object.assign(versions, toolchain.versions);
  if (missing.includes("electron")) {
    return { state: "needs-runtime", paths, missing, versions, message: "请先准备 Electron 运行时" };
  }
  if (missing.length > 0) {
    return { state: "blocked", paths, missing, versions, message: `HyperFrames 共享依赖未通过检查: ${missing.join(", ")}` };
  }
  if (!/^v?(2[2-9]|[3-9]\d)\./.test(versions.node ?? "")) {
    return { state: "blocked", paths, missing: ["node-version"], versions, message: "HyperFrames 需要 Node >= 22（Electron 内置 Node）" };
  }
  const profile = readJsonFile(paths.hyperFramesMarkerPath);
  if (!profile
    || profile.schemaVersion !== 1
    || profile.profileId !== HYPERFRAMES_PROFILE_ID
    || profile.cliPath !== paths.hyperFramesCliPath) {
    return {
      state: "blocked",
      paths,
      missing: ["hyperframes-profile-invalid"],
      versions,
      message: "HyperFrames profile marker 与 Electron 运行时路径不一致",
    };
  }
  // electronExecutable 是环境相对值（dev 仓库与安装版路径不同），不是身份。
  // 仅它不一致时自愈迁移 marker（保留 createdAt），不阻断用户。
  if (profile.electronExecutable !== paths.electronExecutable) {
    try {
      writeProfileMarker(paths.hyperFramesMarkerPath, {
        schemaVersion: 1,
        profileId: HYPERFRAMES_PROFILE_ID,
        sourceCommit: profile.sourceCommit as HyperFramesProfileMarkerV1["sourceCommit"],
        npmVersion: profile.npmVersion as HyperFramesProfileMarkerV1["npmVersion"],
        electronExecutable: paths.electronExecutable,
        cliPath: paths.hyperFramesCliPath,
        createdAt: typeof profile.createdAt === "number" ? profile.createdAt : 0,
        verifiedAt: Date.now(),
      });
    } catch {
      return {
        state: "blocked",
        paths,
        missing: ["hyperframes-profile-invalid"],
        versions,
        message: "HyperFrames profile marker 迁移失败（Electron 路径变化）",
      };
    }
  }
  if (profile.sourceCommit !== HYPERFRAMES_SOURCE_COMMIT || profile.npmVersion !== HYPERFRAMES_NPM_VERSION) {
    return {
      state: "update-available",
      paths,
      missing: ["hyperframes-update-available"],
      versions,
      message: `HyperFrames 可更新到应用锁定版本 ${HYPERFRAMES_NPM_VERSION}`,
    };
  }
  const browserPath = options.browserPath?.trim() || paths.hyperFramesBrowserPath;
  if (!browserPath || !path.isAbsolute(browserPath)) {
    return {
      state: "needs-runtime",
      paths,
      missing: ["browser-path"],
      versions,
      message: "HyperFrames 未找到可复用的 Remotion Headless Shell；请先在设置页准备浏览器或配置 HYPERFRAMES_BROWSER_PATH",
    };
  }
  if (!fileExists(browserPath)) {
    return {
      state: "blocked",
      paths,
      missing: ["browser-path"],
      versions,
      message: `HyperFrames 浏览器路径不存在: ${browserPath}`,
    };
  }
  const cliCommand = paths.electronExecutable;
  const cliPrefix = [paths.hyperFramesCliPath];
  const sharedEnv = buildSharedToolchainEnv(paths, {
    ELECTRON_RUN_AS_NODE: "1",
    HYPERFRAMES_BROWSER_PATH: browserPath,
    PRODUCER_HEADLESS_SHELL_PATH: browserPath,
  });
  let doctorPayload: unknown;
  try {
    const result = await run(cliCommand, [...cliPrefix, "doctor", "--json"], {
      timeout: 60_000,
      maxBuffer: 8 * 1024 * 1024,
      cwd: paths.hyperFramesProfileDir,
      env: sharedEnv,
    });
    const output = `${result.stdout ?? ""}`.trim();
    const jsonStart = output.indexOf("{");
    doctorPayload = jsonStart >= 0 ? JSON.parse(output.slice(jsonStart)) : undefined;
  } catch (error) {
    return {
      state: "blocked",
      paths,
      missing: ["hyperframes-doctor"],
      versions,
      message: `HyperFrames doctor --json 失败: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (!isHyperFramesDoctorReady(doctorPayload)) {
    return {
      state: "blocked",
      paths,
      missing: ["hyperframes-doctor"],
      versions,
      message: "HyperFrames doctor --json 未通过 ok=true 门禁",
    };
  }
  try {
    const result = await run(cliCommand, [...cliPrefix, "browser", "path"], {
      timeout: 60_000,
      maxBuffer: 2 * 1024 * 1024,
      cwd: paths.hyperFramesProfileDir,
      env: sharedEnv,
    });
    const resolvedBrowserPath = `${result.stdout ?? ""}`.trim().split("\n").filter(Boolean).at(-1) ?? "";
    if (!path.isAbsolute(resolvedBrowserPath) || !fileExists(resolvedBrowserPath)) {
      return {
        state: "blocked",
        paths,
        missing: ["hyperframes-browser"],
        versions,
        message: "HyperFrames browser path 未返回可执行的绝对路径",
      };
    }
    versions.browser = resolvedBrowserPath;
  } catch (error) {
    return {
      state: "blocked",
      paths,
      missing: ["hyperframes-browser"],
      versions,
      message: `HyperFrames browser path 探针失败: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  return { state: "ready", paths, missing, versions };
}

export function buildVideoUseProfileMarker(
  paths: VideoWorkflowRuntimePaths,
  lockSha256: string,
  now = Date.now(),
): VideoUseProfileMarkerV1 {
  if (!/^[a-f0-9]{64}$/.test(lockSha256)) throw new Error("video-use lock SHA-256 无效");
  return {
    schemaVersion: 1,
    profileId: VIDEO_USE_PROFILE_ID,
    sourceCommit: VIDEO_USE_SOURCE_COMMIT,
    pythonExecutable: paths.pythonExecutable,
    upstreamRoot: paths.videoUseUpstreamRoot,
    lockPath: paths.videoUseLockPath,
    lockSha256,
    createdAt: now,
    verifiedAt: now,
  };
}

export function buildHyperFramesProfileMarker(
  paths: VideoWorkflowRuntimePaths,
  now = Date.now(),
): HyperFramesProfileMarkerV1 {
  return {
    schemaVersion: 1,
    profileId: HYPERFRAMES_PROFILE_ID,
    sourceCommit: HYPERFRAMES_SOURCE_COMMIT,
    npmVersion: HYPERFRAMES_NPM_VERSION,
    electronExecutable: paths.electronExecutable,
    cliPath: paths.hyperFramesCliPath,
    createdAt: now,
    verifiedAt: now,
  };
}

export function buildVideoShotcraftProfileMarker(
  paths: VideoWorkflowRuntimePaths,
  anchorSha256: Record<string, string>,
  now = Date.now(),
): VideoShotcraftProfileMarkerV1 {
  for (const hash of Object.values(anchorSha256)) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Video ShotCraft anchor SHA-256 无效");
  }
  return {
    schemaVersion: 1,
    profileId: VIDEO_SHOTCRAFT_PROFILE_ID,
    sourceCommit: VIDEO_SHOTCRAFT_SOURCE_COMMIT,
    contentRoot: paths.videoShotcraftContentDir,
    anchorSha256,
    createdAt: now,
    verifiedAt: now,
  };
}

export function sha256File(filePath: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

export interface VideoShotcraftLibraryProbeResult {
  state: "ready" | "needs-runtime" | "update-available" | "blocked";
  message?: string;
}

/** video-shotcraft 是纯内容库(镜头配方卡+Remotion 参考实现),不依赖共享工具链,只验 marker 与内容锚。 */
export function probeVideoShotcraftLibrary(
  paths: VideoWorkflowRuntimePaths,
  deps: { fileExists?: (filePath: string) => boolean; hashFile?: (filePath: string) => string } = {},
): VideoShotcraftLibraryProbeResult {
  const fileExists = deps.fileExists ?? fs.existsSync;
  const hashFile = deps.hashFile ?? sha256File;
  const contentRoot = paths.videoShotcraftContentDir;
  if (!fileExists(paths.videoShotcraftMarkerPath) || !fileExists(path.join(contentRoot, "SKILL.md"))) {
    return { state: "needs-runtime", message: "未检测到 Video ShotCraft 知识库内容，可点击「准备」下载" };
  }
  const profile = readJsonFile(paths.videoShotcraftMarkerPath);
  if (!profile
    || profile.schemaVersion !== 1
    || profile.profileId !== VIDEO_SHOTCRAFT_PROFILE_ID
    || typeof profile.sourceCommit !== "string"
    || profile.contentRoot !== contentRoot
    || typeof profile.anchorSha256 !== "object"
    || profile.anchorSha256 === null
    || Array.isArray(profile.anchorSha256)) {
    return { state: "blocked", message: "Video ShotCraft profile marker 与内容目录不一致，可执行「修复」重新下载" };
  }
  for (const [relativePath, expectedHash] of Object.entries(VIDEO_SHOTCRAFT_ANCHOR_SHA256)) {
    const anchorPath = path.join(contentRoot, relativePath);
    if (!fileExists(anchorPath) || hashFile(anchorPath) !== expectedHash) {
      return { state: "blocked", message: `Video ShotCraft 内容校验失败: ${relativePath}，可执行「修复」重新下载` };
    }
  }
  if (profile.sourceCommit !== VIDEO_SHOTCRAFT_SOURCE_COMMIT) {
    return { state: "update-available", message: `Video ShotCraft 可更新到应用锁定版本 ${VIDEO_SHOTCRAFT_SOURCE_COMMIT.slice(0, 7)}` };
  }
  return { state: "ready" };
}

function readJsonFile(filePath: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

export function writeProfileMarker(filePath: string, marker: VideoUseProfileMarkerV1 | HyperFramesProfileMarkerV1 | VideoShotcraftProfileMarkerV1): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(marker, null, 2)}\n`, "utf8");
  fs.renameSync(temporaryPath, filePath);
}
