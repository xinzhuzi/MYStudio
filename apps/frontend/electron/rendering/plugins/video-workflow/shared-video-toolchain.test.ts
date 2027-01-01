import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  describeVideoToolchainGap,
  findPathVideoToolchainCandidates,
  listsVideoToolchainCapability,
  probeSharedVideoToolchain,
  startSharedVideoToolchain,
} from "./shared-video-toolchain";

// 0101 Windows 选型:在回落到包内自带那套之前,先在 PATH 上找成对的 ffmpeg/ffprobe,探针验过才用。
// PATH 一律经 searchPath 传入(测试不改真 PATH);平台经 deps.platform 指定,与宿主无关。

const originalToolchainEnv = {
  ffmpeg: process.env.MYSTUDIO_FFMPEG_PATH,
  ffprobe: process.env.MYSTUDIO_FFPROBE_PATH,
};

beforeEach(() => {
  delete process.env.MYSTUDIO_FFMPEG_PATH;
  delete process.env.MYSTUDIO_FFPROBE_PATH;
});

afterEach(() => {
  if (originalToolchainEnv.ffmpeg === undefined) delete process.env.MYSTUDIO_FFMPEG_PATH;
  else process.env.MYSTUDIO_FFMPEG_PATH = originalToolchainEnv.ffmpeg;
  if (originalToolchainEnv.ffprobe === undefined) delete process.env.MYSTUDIO_FFPROBE_PATH;
  else process.env.MYSTUDIO_FFPROBE_PATH = originalToolchainEnv.ffprobe;
});

const bundled = {
  bundledFfmpeg: "C:\\app\\resources\\ffmpeg.exe",
  bundledFfprobe: "C:\\app\\resources\\ffprobe.exe",
};
const bundledPair = { ffmpegExecutable: bundled.bundledFfmpeg, ffprobeExecutable: bundled.bundledFfprobe };
const gyanBin = "E:\\IP\\tools\\ffmpeg\\bin";
const systemBin = "C:\\ffmpeg\\bin";
const searchPath = `C:\\Windows\\system32;${gyanBin};"C:\\Program Files\\OtherFFmpeg\\bin"`;
const gyanPair = { ffmpegExecutable: `${gyanBin}\\ffmpeg.exe`, ffprobeExecutable: `${gyanBin}\\ffprobe.exe` };
const existsOnGyanBin = (filePath: string) => filePath.startsWith(gyanBin);

// 两份清单样本逐字抄自本机 Homebrew ffmpeg-full 9.1 / 包内 Remotion n7.1 的输出。
const capableFilters = [
  " T. apad              A->A       Pad audio with silence.",
  " .. subtitles         V->V       Render text subtitles onto input video using the libass library.",
  " .. tpad              V->V       Temporarily pad video frames.",
].join("\n");
const capableEncoders = " V....D libx264              libx264 H.264 / AVC / MPEG-4 AVC / MPEG-4 part 10 (codec h264)";
type Build = "capable" | "trimmed";

/** 假 ffmpeg/ffprobe:齐全版四项都有;裁剪版(包内 n7.1)只有 apad。build 可按可执行文件路径给不同版本。 */
function fakeExecFile(build: Build | ((file: string) => Build) = "capable") {
  // 第三参(options)只给 mock.calls 读 timeout 用,应答不依赖它。
  return vi.fn(async (file: string, args: string[], _options: { timeout: number }) => {
    const kind = typeof build === "function" ? build(file) : build;
    return {
      stdout: args[0] === "--version"
        ? (file.endsWith("ffprobe.exe") ? "ffprobe version n7.1" : "ffmpeg version n7.1")
        : args.includes("-filters")
          ? (kind === "trimmed" ? " T.. apad              A->A       (null)\n" : capableFilters)
          : args.includes("-encoders")
            ? capableEncoders
            : "",
      stderr: "",
    };
  });
}

describe("listsVideoToolchainCapability", () => {
  it("matches an exact name after a 2–3 character filter flag column", () => {
    expect(listsVideoToolchainCapability(capableFilters, "filter", "subtitles")).toBe(true);
    expect(listsVideoToolchainCapability(" T.. tpad              V->V       x", "filter", "tpad")).toBe(true);
  });

  it("tolerates one flag column less or one more than today's builds", () => {
    expect(listsVideoToolchainCapability(" . tpad              V->V       x", "filter", "tpad")).toBe(true);
    expect(listsVideoToolchainCapability(" ..C. subtitles         V->V       x", "filter", "subtitles")).toBe(true);
    expect(listsVideoToolchainCapability(" V... libx264              H.264", "encoder", "libx264")).toBe(true);
  });

  it("does not mistake near-misses or legend text for the capability", () => {
    expect(listsVideoToolchainCapability(" .. xtpad             V->V       x", "filter", "tpad")).toBe(false);
    expect(listsVideoToolchainCapability(" .. adelay            A->A       Like tpad and apad.", "filter", "apad")).toBe(false);
    expect(listsVideoToolchainCapability("  T.. = Timeline support for tpad and apad", "filter", "tpad")).toBe(false);
    expect(listsVideoToolchainCapability(" V....D libx264rgb           libx264 H.264", "encoder", "libx264")).toBe(false);
    expect(listsVideoToolchainCapability(" V..... = Video", "encoder", "libx264")).toBe(false);
  });
});

describe("describeVideoToolchainGap", () => {
  it("stays silent when nothing from the toolchain is missing", () => {
    expect(describeVideoToolchainGap(["managed-python", "node-version"], "darwin")).toBe("");
    expect(describeVideoToolchainGap([], "win32")).toBe("");
  });

  it("names what is missing and which build to install on each platform", () => {
    const mac = describeVideoToolchainGap(["ffmpeg-filter-subtitles"], "darwin");
    expect(mac).toContain("subtitles 滤镜(烧字幕)");
    expect(mac).toContain("brew install ffmpeg-full");
    expect(describeVideoToolchainGap(["ffmpeg-encoder-libx264"], "win32")).toContain("gyan.dev");
    expect(describeVideoToolchainGap(["ffmpeg-encoder-libx264"], "linux")).toContain("libass 与 libx264");
  });

  it("names the PATH candidates rejected at startup on Windows instead of telling the user to install again", () => {
    const rejected = [{ ffmpegExecutable: "C:\\old\\ffmpeg.exe", missing: ["ffmpeg", "ffmpeg-filter-tpad"] }];
    expect(describeVideoToolchainGap(["ffmpeg-filter-tpad"], "win32", rejected)).toBe(
      "当前 FFmpeg 缺 tpad 滤镜;Windows 请把 gyan.dev 的 full 或 essentials 版的 bin 目录排到 PATH 最前面(启动时试过 PATH 上的 C:\\old\\ffmpeg.exe,缺 ffmpeg 本体(-version 跑不起来)、tpad 滤镜)",
    );
    // 非缺项不提被否候选;Mac 的提示里也不夹带。
    expect(describeVideoToolchainGap([], "win32", rejected)).toBe("");
    expect(describeVideoToolchainGap(["ffmpeg-filter-tpad"], "darwin", rejected)).not.toContain("C:\\old");
  });
});

describe("findPathVideoToolchainCandidates", () => {
  const first = (...args: Parameters<typeof findPathVideoToolchainCandidates>) => findPathVideoToolchainCandidates(...args)[0] ?? null;

  it("returns the first directory holding both executables, quoted entries included", () => {
    expect(first(searchPath, "win32", existsOnGyanBin)).toEqual(gyanPair);
    const other = "C:\\Program Files\\OtherFFmpeg\\bin";
    expect(first(searchPath, "win32", (filePath) => filePath.startsWith(other))).toEqual({
      ffmpegExecutable: `${other}\\ffmpeg.exe`,
      ffprobeExecutable: `${other}\\ffprobe.exe`,
    });
  });

  it("ignores unpaired executables and empty entries", () => {
    expect(first(`;${gyanBin};C:\\Windows\\system32`, "win32", (filePath) => filePath.endsWith("\\ffmpeg.exe"))).toBeNull();
    expect(first(searchPath, "win32", existsOnGyanBin)).toEqual(gyanPair);
  });

  it("lists PATH pairs in order and stops at the limit", () => {
    expect(findPathVideoToolchainCandidates(`C:\\Windows\\system32;${systemBin};${gyanBin};D:\\more\\bin`, "win32", () => true)).toEqual([
      { ffmpegExecutable: "C:\\Windows\\system32\\ffmpeg.exe", ffprobeExecutable: "C:\\Windows\\system32\\ffprobe.exe" },
      { ffmpegExecutable: `${systemBin}\\ffmpeg.exe`, ffprobeExecutable: `${systemBin}\\ffprobe.exe` },
    ]);
  });
});

describe("startSharedVideoToolchain", () => {
  it("moves on to the next PATH pair when the first one fails the probe, and names the rejected one in the log", async () => {
    // 系统级 PATH 排在用户级之前:系统里的旧 ffmpeg 盖住用户装的那套时,不能只试第一对就放弃。
    const execFile = fakeExecFile((file) => (file.startsWith(systemBin) ? "trimmed" : "capable"));
    const log = vi.fn();
    const started = startSharedVideoToolchain(
      { ...bundled, searchPath: `C:\\Windows\\system32;${systemBin};${gyanBin}`, fileExists: (filePath) => filePath.startsWith(systemBin) || existsOnGyanBin(filePath) },
      { platform: "win32", execFile, log },
    );
    await expect(started.verified).resolves.toEqual(gyanPair);
    expect(process.env.MYSTUDIO_FFMPEG_PATH).toBe(gyanPair.ffmpegExecutable);
    expect(log).toHaveBeenCalledWith(`[video-toolchain] PATH 上的 ${systemBin}\\ffmpeg.exe 未通过检查: ffmpeg-filter-tpad, ffmpeg-filter-subtitles`);
  });

  it("probes startup candidates with a bounded per-call timeout so a hanging ffmpeg cannot stall the window", async () => {
    const execFile = fakeExecFile();
    await startSharedVideoToolchain({ ...bundled, searchPath, fileExists: existsOnGyanBin }, { platform: "win32", execFile, log: vi.fn() }).verified;
    expect(execFile.mock.calls.map(([, , options]) => options.timeout)).toEqual([8_000, 8_000, 8_000, 8_000]);
  });

  it("clamps every later call to the remaining startup budget", async () => {
    // 两次调用各耗 7 秒后预算只剩 2 秒:第三次 2 秒,预算耗尽后保底 0.5 秒;两对候选也只试到预算用完。
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const execFile = vi.fn(async (_file: string, _args: string[], _options: { timeout: number }) => {
        vi.advanceTimersByTime(7_000);
        return { stdout: "ffmpeg version n7.1", stderr: "" };
      });
      await startSharedVideoToolchain(
        { ...bundled, searchPath: `${systemBin};${gyanBin}`, fileExists: () => true },
        { platform: "win32", execFile, log: vi.fn() },
      ).verified;
      expect(execFile.mock.calls.map(([, , options]) => options.timeout)).toEqual([8_000, 8_000, 2_000, 500]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("names the PATH candidates rejected at startup in the gap shown on the settings page", async () => {
    // 环境量只在启动期定一次:候选被否(含被杀毒扫描拖到超时)后本次会话一直用包内那套,设置页得说出试过谁、缺什么。
    const started = startSharedVideoToolchain({ ...bundled, searchPath, fileExists: existsOnGyanBin }, { platform: "win32", execFile: fakeExecFile("trimmed"), log: vi.fn() });
    await started.verified;
    const probe = await probeSharedVideoToolchain(bundledPair, fakeExecFile("trimmed"), "win32");
    expect(probe.missing).toEqual(["ffmpeg-filter-tpad", "ffmpeg-filter-subtitles"]);
    expect(probe.gap).toBe(
      `当前 FFmpeg 缺 tpad 滤镜、subtitles 滤镜(烧字幕);Windows 请把 gyan.dev 的 full 或 essentials 版的 bin 目录排到 PATH 最前面(启动时试过 PATH 上的 ${gyanPair.ffmpegExecutable},缺 tpad 滤镜、subtitles 滤镜(烧字幕))`,
    );
  });
  it("picks the first PATH pair on Windows once it passes the probe", async () => {
    const execFile = fakeExecFile();
    const started = startSharedVideoToolchain(
      { ...bundled, searchPath, fileExists: existsOnGyanBin },
      { platform: "win32", execFile },
    );
    // 同步选型先落包内那套(与旧行为一致),探针过了才换上 PATH 上的一对。
    expect(started.sync).toEqual(bundledPair);
    await expect(started.verified).resolves.toEqual(gyanPair);
    expect(process.env.MYSTUDIO_FFMPEG_PATH).toBe(gyanPair.ffmpegExecutable);
    expect(process.env.MYSTUDIO_FFPROBE_PATH).toBe(gyanPair.ffprobeExecutable);
    expect(execFile.mock.calls.map(([file, args]) => [file, ...args])).toEqual([
      [gyanPair.ffmpegExecutable, "-version"],
      [gyanPair.ffprobeExecutable, "-version"],
      [gyanPair.ffmpegExecutable, "-hide_banner", "-filters"],
      [gyanPair.ffmpegExecutable, "-hide_banner", "-encoders"],
    ]);
  });

  it("falls back to the bundled pair when PATH only has an unpaired ffmpeg", async () => {
    const execFile = fakeExecFile();
    const started = startSharedVideoToolchain(
      { ...bundled, searchPath, fileExists: (filePath) => filePath.endsWith("\\ffmpeg.exe") },
      { platform: "win32", execFile },
    );
    await expect(started.verified).resolves.toEqual(bundledPair);
    expect(process.env.MYSTUDIO_FFMPEG_PATH).toBe(bundled.bundledFfmpeg);
    expect(execFile).not.toHaveBeenCalled();
  });

  it("falls back to the bundled pair when the PATH pair fails the probe", async () => {
    const execFile = fakeExecFile("trimmed");
    const started = startSharedVideoToolchain(
      { ...bundled, searchPath, fileExists: existsOnGyanBin },
      { platform: "win32", execFile },
    );
    await expect(started.verified).resolves.toEqual(bundledPair);
    expect(process.env.MYSTUDIO_FFMPEG_PATH).toBe(bundled.bundledFfmpeg);
    expect(execFile).toHaveBeenCalled();
  });

  it("keeps an explicit operator pair on top and never scans PATH", async () => {
    const execFile = fakeExecFile();
    const started = startSharedVideoToolchain(
      { ...bundled, configuredFfmpeg: "D:\\ops\\ffmpeg.exe", searchPath, fileExists: existsOnGyanBin },
      { platform: "win32", execFile },
    );
    await expect(started.verified).resolves.toEqual({ ffmpegExecutable: "D:\\ops\\ffmpeg.exe", ffprobeExecutable: "" });
    expect(process.env.MYSTUDIO_FFMPEG_PATH).toBe("D:\\ops\\ffmpeg.exe");
    expect(process.env.MYSTUDIO_FFPROBE_PATH).toBe("");
    expect(execFile).not.toHaveBeenCalled();
  });

  it("keeps Homebrew first on macOS and does not scan PATH", async () => {
    const execFile = fakeExecFile();
    const started = startSharedVideoToolchain(
      {
        ...bundled,
        platform: "darwin",
        homebrewBinDir: "/opt/homebrew/bin",
        searchPath: "/opt/homebrew/bin:/usr/local/bin",
        fileExists: (filePath) => filePath.startsWith("/opt/homebrew/bin/"),
      },
      { platform: "darwin", execFile },
    );
    await expect(started.verified).resolves.toEqual({
      ffmpegExecutable: "/opt/homebrew/bin/ffmpeg",
      ffprobeExecutable: "/opt/homebrew/bin/ffprobe",
    });
    expect(execFile).not.toHaveBeenCalled();
  });
});
