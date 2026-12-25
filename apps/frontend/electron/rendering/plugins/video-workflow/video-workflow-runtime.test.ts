import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildSharedToolchainEnv,
  buildHyperFramesProfileMarker,
  buildVideoUseProfileMarker,
  probeHyperFramesRuntime,
  probeVideoUseRuntime,
  probeVideoWorkflowAlignmentRuntime,
  probeVideoWorkflowRuntime,
  resolveVideoWorkflowRuntimePaths,
  selectSharedVideoToolchain,
  isHyperFramesDoctorReady,
} from "./video-workflow-runtime";

const hash = "a".repeat(64);

const originalToolchainEnv = {
  ffmpeg: process.env.MYSTUDIO_FFMPEG_PATH,
  ffprobe: process.env.MYSTUDIO_FFPROBE_PATH,
  browser: process.env.HYPERFRAMES_BROWSER_PATH,
};

beforeEach(() => {
  process.env.MYSTUDIO_FFMPEG_PATH = "/shared/ffmpeg";
  process.env.MYSTUDIO_FFPROBE_PATH = "/shared/ffprobe";
  process.env.HYPERFRAMES_BROWSER_PATH = "/shared/chrome-headless-shell";
});

afterEach(() => {
  if (originalToolchainEnv.ffmpeg === undefined) delete process.env.MYSTUDIO_FFMPEG_PATH;
  else process.env.MYSTUDIO_FFMPEG_PATH = originalToolchainEnv.ffmpeg;
  if (originalToolchainEnv.ffprobe === undefined) delete process.env.MYSTUDIO_FFPROBE_PATH;
  else process.env.MYSTUDIO_FFPROBE_PATH = originalToolchainEnv.ffprobe;
  if (originalToolchainEnv.browser === undefined) delete process.env.HYPERFRAMES_BROWSER_PATH;
  else process.env.HYPERFRAMES_BROWSER_PATH = originalToolchainEnv.browser;
});

describe("video workflow runtime", () => {
  it("reuses storage python and keeps independent profile markers", () => {
    const paths = resolveVideoWorkflowRuntimePaths("/tmp/mystudio-storage", "darwin", "/electron/bin/electron");
    expect(paths.pythonExecutable).toBe("/tmp/mystudio-storage/python/bin/python3");
    expect(paths.videoUseProfileDir).toBe("/tmp/mystudio-storage/python/profiles/video-use");
    expect(paths.videoUseUpstreamRoot).toBe("/tmp/mystudio-storage/python/profiles/video-use/upstream");
    expect(paths.videoUseLockPath).toContain("requirements-video-use.lock");
    expect(paths.electronExecutable).toBe("/electron/bin/electron");
    expect(paths.hyperFramesProfileDir).toBe("/tmp/mystudio-storage/hyperframes-profile");
    expect(paths.hyperFramesCliPath).toBe("/tmp/mystudio-storage/hyperframes-profile/node_modules/hyperframes/bin/hyperframes.mjs");
    expect(buildVideoUseProfileMarker(paths, hash).profileId).toBe("video-use-managed-python-v1");
    expect(buildHyperFramesProfileMarker(paths).npmVersion).toBe("0.8.143");
  });

  it("passes the bundled macOS FFmpeg dylib directory to child processes", () => {
    const paths = resolveVideoWorkflowRuntimePaths("/tmp/mystudio-storage", "darwin");
    const env = buildSharedToolchainEnv({
      ffmpegExecutable: "/opt/mystudio/compositor/ffmpeg",
      ffprobeExecutable: "/opt/mystudio/compositor/ffprobe",
    }, { PATH: "/custom/bin" });
    expect(env.MYSTUDIO_FFMPEG_PATH).toBe("/opt/mystudio/compositor/ffmpeg");
    expect(env.MYSTUDIO_FFPROBE_PATH).toBe("/opt/mystudio/compositor/ffprobe");
    if (process.platform === "darwin") expect(env.DYLD_LIBRARY_PATH).toContain("/opt/mystudio/compositor");
    expect(env.PATH).toContain("/custom/bin");
    expect(paths.ffmpegExecutable).toBe("/shared/ffmpeg");
  });

  it("selects one existing shared pair without replacing a partial explicit override", () => {
    expect(selectSharedVideoToolchain({
      configuredFfmpeg: "/custom/ffmpeg",
      configuredFfprobe: "",
      bundledFfmpeg: "/bundle/ffmpeg",
      bundledFfprobe: "/bundle/ffprobe",
      platform: "darwin",
      fileExists: () => true,
    })).toEqual({ ffmpegExecutable: "/custom/ffmpeg", ffprobeExecutable: "" });
    expect(selectSharedVideoToolchain({
      bundledFfmpeg: "/bundle/ffmpeg",
      bundledFfprobe: "/bundle/ffprobe",
      platform: "darwin",
      fileExists: (filePath) => filePath.startsWith("/opt/homebrew/bin/"),
    })).toEqual({
      ffmpegExecutable: "/opt/homebrew/bin/ffmpeg",
      ffprobeExecutable: "/opt/homebrew/bin/ffprobe",
    });
  });

  it("reports missing shared runtimes without downloading or creating a venv", async () => {
    const paths = resolveVideoWorkflowRuntimePaths("/tmp/mystudio-storage", "darwin");
    const result = await probeVideoWorkflowRuntime(paths, {
      fileExists: () => false,
      execFile: async () => ({ stdout: "", stderr: "" }),
    });
    expect(result.state).toBe("needs-runtime");
    expect(result.missing).toContain("managed-python");
    expect(result.missing).toContain("electron");
  });

  it("allows alignment to reuse managed Python before video-use and Node profiles exist", async () => {
    const paths = resolveVideoWorkflowRuntimePaths("/tmp/mystudio-storage", "darwin");
    const result = await probeVideoWorkflowAlignmentRuntime(paths, {
      fileExists: (filePath) => filePath === paths.pythonExecutable,
      execFile: async () => ({ stdout: "Python 3.12.7", stderr: "" }),
    });
    expect(result.state).toBe("ready");
    expect(result.missing).toEqual([]);
    expect(result.versions.python).toBe("Python 3.12.7");
  });

  it("allows video-use to run before Node 22/HyperFrames is prepared", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-video-use-runtime-"));
    try {
      const paths = resolveVideoWorkflowRuntimePaths(root, "darwin");
      fs.mkdirSync(path.dirname(paths.videoUseLockPath), { recursive: true });
      fs.writeFileSync(paths.videoUseLockPath, "lock\n", "utf8");
      fs.writeFileSync(paths.videoUseMarkerPath, JSON.stringify(buildVideoUseProfileMarker(
        paths,
        crypto.createHash("sha256").update("lock\n").digest("hex"),
      )), "utf8");
      const result = await probeVideoUseRuntime(paths, {
        fileExists: (filePath) => filePath === paths.pythonExecutable
          || filePath === paths.videoUseMarkerPath
          || filePath === paths.videoUseLockPath,
        execFile: async (_file, args) => ({
          stdout: args[0] === "--version"
            ? "Python 3.12.7"
            : args.includes("-filters")
              ? " T.. apad A->A Pad audio\n ... tpad V->V Pad video"
              : "ffmpeg version 7.1.1",
          stderr: "",
        }),
      });
      expect(result.state).toBe("ready");
      expect(result.missing).toEqual([]);
      expect(result.missing).not.toContain("electron");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("reports a pinned video-use revision change as update-available", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-video-use-runtime-"));
    try {
      const paths = resolveVideoWorkflowRuntimePaths(root, "darwin");
      fs.mkdirSync(path.dirname(paths.videoUseLockPath), { recursive: true });
      fs.writeFileSync(paths.videoUseLockPath, "lock\n", "utf8");
      fs.writeFileSync(paths.videoUseMarkerPath, JSON.stringify({
        ...buildVideoUseProfileMarker(paths, crypto.createHash("sha256").update("lock\n").digest("hex")),
        sourceCommit: "previous-video-use-commit",
      }), "utf8");
      const result = await probeVideoUseRuntime(paths, {
        fileExists: (filePath) => filePath === paths.pythonExecutable
          || filePath === paths.videoUseMarkerPath
          || filePath === paths.videoUseLockPath,
        execFile: async (_file, args) => ({
          stdout: args[0] === "--version"
            ? "Python 3.12.7"
            : args.includes("-filters")
              ? " T.. apad A->A Pad audio\n ... tpad V->V Pad video"
              : "ffmpeg version 7.1.1",
          stderr: "",
        }),
      });
      expect(result.state).toBe("update-available");
      expect(result.missing).toEqual(["video-use-update-available"]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("blocks video-use when the shared FFmpeg pair lacks required padding filters", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-video-use-runtime-"));
    try {
      const paths = resolveVideoWorkflowRuntimePaths(root, "darwin");
      fs.mkdirSync(path.dirname(paths.videoUseLockPath), { recursive: true });
      fs.writeFileSync(paths.videoUseLockPath, "lock\n", "utf8");
      fs.writeFileSync(paths.videoUseMarkerPath, JSON.stringify(buildVideoUseProfileMarker(
        paths,
        crypto.createHash("sha256").update("lock\n").digest("hex"),
      )), "utf8");
      const result = await probeVideoUseRuntime(paths, {
        fileExists: (filePath) => filePath === paths.pythonExecutable
          || filePath === paths.videoUseMarkerPath
          || filePath === paths.videoUseLockPath,
        execFile: async (_file, args) => ({
          stdout: args[0] === "--version"
            ? "Python 3.12.7"
            : args.includes("-filters")
              ? " T.. apad A->A Pad audio"
              : "ffmpeg version 7.1.1",
          stderr: "",
        }),
      });
      expect(result.state).toBe("blocked");
      expect(result.missing).toContain("ffmpeg-filter-tpad");
      expect(result.message).toContain("ffmpeg-filter-tpad");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 下面两份样本逐字抄自本机两份真实二进制的 `-hide_banner -filters` 输出:
  // Homebrew 的 9.0.2 旗标列是 2 个字符,Remotion 自带的 n7.1 裁剪版是 3 个字符。
  // Homebrew 那份在 apad 与 tpad 两行之间还有其它数据行,这里只留这两行。
  const homebrewFfmpeg9Legend = [
    "Filters:",
    "  T.. = Timeline support",
    "  .S. = Slice threading",
    "  A = Audio input/output",
    "  V = Video input/output",
    "  N = Dynamic number and/or type of input/output",
    "  | = Source or sink filter",
    "  ------",
  ];
  const homebrewFfmpeg9Filters = [
    ...homebrewFfmpeg9Legend,
    " T. apad              A->A       Pad audio with silence.",
    " .. tpad              V->V       Temporarily pad video frames.",
  ].join("\n") + "\n";
  const bundledRemotion71Legend = [
    "Filters:",
    "  T.. = Timeline support",
    "  .S. = Slice threading",
    "  ..C = Command support",
    "  A = Audio input/output",
    "  V = Video input/output",
    "  N = Dynamic number and/or type of input/output",
    "  | = Source or sink filter",
  ];
  // 自带裁剪版只有 apad 这一行,没有 tpad 行。
  const bundledRemotion71Filters = [
    ...bundledRemotion71Legend,
    " T.. apad              A->A       (null)",
  ].join("\n") + "\n";

  // 只替换 -filters 的输出,其余依赖一律按已就绪给。
  async function probeVideoUseWithFilters(
    filtersStdout: string,
    ffmpegVersion = "ffmpeg version 9.0.2 Copyright (c) 2000-2026 the FFmpeg developers",
  ) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-video-use-filters-"));
    try {
      const paths = resolveVideoWorkflowRuntimePaths(root, "darwin");
      fs.mkdirSync(path.dirname(paths.videoUseLockPath), { recursive: true });
      fs.writeFileSync(paths.videoUseLockPath, "lock\n", "utf8");
      fs.writeFileSync(paths.videoUseMarkerPath, JSON.stringify(buildVideoUseProfileMarker(
        paths,
        crypto.createHash("sha256").update("lock\n").digest("hex"),
      )), "utf8");
      return await probeVideoUseRuntime(paths, {
        fileExists: (filePath) => filePath === paths.pythonExecutable
          || filePath === paths.videoUseMarkerPath
          || filePath === paths.videoUseLockPath,
        execFile: async (file, args) => ({
          stdout: args[0] === "--version"
            ? (file === paths.pythonExecutable ? "Python 3.12.7" : ffmpegVersion)
            : args.includes("-filters")
              ? filtersStdout
              : "",
          stderr: "",
        }),
      });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }

  it("accepts the two-character flag column printed by Homebrew FFmpeg 9.0.2", async () => {
    const result = await probeVideoUseWithFilters(homebrewFfmpeg9Filters);
    expect(result.state).toBe("ready");
    expect(result.missing).toEqual([]);
  });

  it("still reports only the genuinely missing tpad on the bundled Remotion FFmpeg n7.1", async () => {
    const result = await probeVideoUseWithFilters(
      bundledRemotion71Filters,
      "ffmpeg version n7.1 Copyright (c) 2000-2024 the FFmpeg developers",
    );
    expect(result.state).toBe("blocked");
    expect(result.missing).toEqual(["ffmpeg-filter-tpad"]);
  });

  it("accepts the two-character flag column with CRLF line endings", async () => {
    const result = await probeVideoUseWithFilters(homebrewFfmpeg9Filters.replace(/\n/g, "\r\n"));
    expect(result.state).toBe("ready");
    expect(result.missing).toEqual([]);
  });

  // 量词放宽到 2–3 个字符后,能挡住误匹配的只剩行首与名字两侧的空白。
  // 2 字符行按 Homebrew 9.0.2 的列宽写(pad 那行是真实输出第 325 行),3 字符行同列宽换旗标列。
  const notPaddingFilterLines: Array<[string, string[]]> = [
    ["xtpad under two-character flags", [" .. xtpad             V->V       x"]],
    ["tpadx under two-character flags", [" .. tpadx             V->V       x"]],
    ["apadsrc under two-character flags", [" .. apadsrc           A->A       x"]],
    ["pad under two-character flags", [" .. pad               V->V       Pad the input video."]],
    ["xapad under two-character flags", [" .. xapad             A->A       x"]],
    ["a description mentioning both names under two-character flags", [" .. adelay            A->A       Like tpad and apad."]],
    ["xtpad under three-character flags", [" ... xtpad             V->V       x"]],
    ["tpadx under three-character flags", [" ... tpadx             V->V       x"]],
    ["apadsrc under three-character flags", [" T.. apadsrc           A->A       x"]],
    ["pad under three-character flags", [" ... pad               V->V       Pad the input video."]],
    ["xapad under three-character flags", [" T.. xapad             A->A       x"]],
    ["a description mentioning both names under three-character flags", [" ... adelay            A->A       Like tpad and apad."]],
    ["legend text mentioning both names", ["  T.. = Timeline support for tpad and apad"]],
    ["legend text mentioning apad", ["  ..C = Command support for apad"]],
    ["the legend alone of Homebrew 9.0.2", homebrewFfmpeg9Legend],
    ["the legend alone of the bundled n7.1", bundledRemotion71Legend],
  ];
  it.each(notPaddingFilterLines)("does not count %s as a required padding filter", async (_label, lines) => {
    const result = await probeVideoUseWithFilters(`${lines.join("\n")}\n`);
    expect(result.missing).toEqual(["ffmpeg-filter-tpad", "ffmpeg-filter-apad"]);
  });

  it("allows HyperFrames to probe independently from managed Python", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-hyperframes-runtime-"));
    try {
      const paths = resolveVideoWorkflowRuntimePaths(root, "darwin", "/electron/bin/electron");
      fs.mkdirSync(path.dirname(paths.hyperFramesMarkerPath), { recursive: true });
      fs.writeFileSync(paths.hyperFramesMarkerPath, JSON.stringify(buildHyperFramesProfileMarker(paths)), "utf8");
      const result = await probeHyperFramesRuntime(paths, {
        fileExists: (filePath) => filePath === paths.electronExecutable
          || filePath === paths.hyperFramesMarkerPath
          || filePath === paths.hyperFramesCliPath
          || filePath === paths.hyperFramesBrowserPath
          || filePath === paths.ffmpegExecutable
          || filePath === paths.ffprobeExecutable,
        execFile: async (_file, args) => {
          if (args[0] === "--version") return { stdout: "v24.17.0", stderr: "" };
          if (args.includes("-filters")) return { stdout: " T.. apad A->A Pad audio\n ... tpad V->V Pad video", stderr: "" };
          if (args.includes("doctor") && args.includes("--json")) return { stdout: JSON.stringify({
            ok: true,
            checks: [
              { name: "Version", ok: true },
              { name: "Node.js", ok: true },
              { name: "FFmpeg", ok: true },
              { name: "FFprobe", ok: true },
              { name: "Chrome", ok: true },
            ],
          }), stderr: "" };
          if (args.includes("browser") && args.includes("path")) return { stdout: `${paths.hyperFramesBrowserPath}\n`, stderr: "" };
          return { stdout: "ffmpeg version 7.1.1", stderr: "" };
        },
      });
      expect(result.state).toBe("ready");
      expect(result.missing).toEqual([]);
      expect(result.versions.browser).toBe(paths.hyperFramesBrowserPath);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("self-heals a marker whose only drift is the electron executable path", async () => {
    // electronExecutable 是环境相对值（dev 仓库 vs 安装版），仅它漂移时
    // 自愈迁移 marker 而不是阻断用户（08-18 五缺口修复）。
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-hyperframes-heal-"));
    try {
      const paths = resolveVideoWorkflowRuntimePaths(root, "darwin", "/Applications/漫影工作室.app/Contents/MacOS/漫影工作室");
      const stale = {
        ...buildHyperFramesProfileMarker({ ...paths, electronExecutable: "/old/dev/repo/electron" }),
        electronExecutable: "/old/dev/repo/electron",
      };
      fs.mkdirSync(path.dirname(paths.hyperFramesMarkerPath), { recursive: true });
      fs.writeFileSync(paths.hyperFramesMarkerPath, JSON.stringify(stale), "utf8");
      const result = await probeHyperFramesRuntime(paths, {
        fileExists: (filePath) => filePath === paths.electronExecutable
          || filePath === paths.hyperFramesMarkerPath
          || filePath === paths.hyperFramesCliPath
          || filePath === paths.hyperFramesBrowserPath
          || filePath === paths.ffmpegExecutable
          || filePath === paths.ffprobeExecutable,
        execFile: async (_file, args) => {
          if (args[0] === "--version") return { stdout: "v24.17.0", stderr: "" };
          if (args.includes("-filters")) return { stdout: " T.. apad apad A->A Pad audio\n ... tpad V->V Pad video", stderr: "" };
          if (args.includes("doctor") && args.includes("--json")) return { stdout: JSON.stringify({
            ok: true,
            checks: [
              { name: "Version", ok: true },
              { name: "Node.js", ok: true },
              { name: "FFmpeg", ok: true },
              { name: "FFprobe", ok: true },
              { name: "Chrome", ok: true },
            ],
          }), stderr: "" };
          if (args.includes("browser") && args.includes("path")) return { stdout: `${paths.hyperFramesBrowserPath}\n`, stderr: "" };
          return { stdout: "ffmpeg version 7.1.1", stderr: "" };
        },
      });
      expect(result.state).toBe("ready");
      const healed = JSON.parse(fs.readFileSync(paths.hyperFramesMarkerPath, "utf8")) as { electronExecutable: string; createdAt: number };
      expect(healed.electronExecutable).toBe(paths.electronExecutable);
      expect(healed.createdAt).toBe(stale.createdAt);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("reports a pinned HyperFrames package change as update-available", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-hyperframes-runtime-"));
    try {
      const paths = resolveVideoWorkflowRuntimePaths(root, "darwin");
      fs.mkdirSync(path.dirname(paths.hyperFramesMarkerPath), { recursive: true });
      fs.writeFileSync(paths.hyperFramesMarkerPath, JSON.stringify({
        ...buildHyperFramesProfileMarker(paths),
        sourceCommit: "previous-hyperframes-commit",
        npmVersion: "0.7.100",
      }), "utf8");
      const result = await probeHyperFramesRuntime(paths, {
        fileExists: (filePath) => filePath === paths.electronExecutable
          || filePath === paths.hyperFramesMarkerPath
          || filePath === paths.hyperFramesCliPath
          || filePath === paths.ffmpegExecutable
          || filePath === paths.ffprobeExecutable,
        execFile: async (_file, args) => ({
        stdout: args[0] === "--version"
          ? "v24.17.0"
          : args.includes("-filters")
            ? " T.. apad A->A Pad audio\n ... tpad V->V Pad video"
            : "ffmpeg version 7.1.1",
        stderr: "",
      }),
    });
    expect(result.state).toBe("update-available");
      expect(result.missing).toEqual(["hyperframes-update-available"]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails closed on doctor ok=false without attempting browser path or ensure", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-hyperframes-runtime-"));
    const paths = resolveVideoWorkflowRuntimePaths(root, "darwin", "/electron/bin/electron");
    fs.mkdirSync(path.dirname(paths.hyperFramesMarkerPath), { recursive: true });
    fs.writeFileSync(paths.hyperFramesMarkerPath, JSON.stringify(buildHyperFramesProfileMarker(paths)), "utf8");
    const calls: string[][] = [];
    const result = await probeHyperFramesRuntime(paths, {
      fileExists: (filePath) => filePath === paths.electronExecutable
          || filePath === paths.hyperFramesMarkerPath
          || filePath === paths.hyperFramesCliPath
          || filePath === paths.hyperFramesBrowserPath
          || filePath === paths.ffmpegExecutable
          || filePath === paths.ffprobeExecutable,
      execFile: async (_file, args) => {
        calls.push(args);
        if (args[0] === "--version") return { stdout: "v24.17.0", stderr: "" };
        if (args.includes("-filters")) return { stdout: " T.. apad A->A Pad audio\n ... tpad V->V Pad video", stderr: "" };
        return { stdout: JSON.stringify({ ok: false, checks: [{ name: "Chrome", ok: false }] }), stderr: "" };
      },
    });
    expect(result.state).toBe("blocked");
    expect(result.missing).toContain("hyperframes-doctor");
    expect(calls.some((args) => args.includes("browser") && args.includes("path"))).toBe(false);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("accepts HyperFrames doctor failures that are optional authoring integrations", () => {
    expect(isHyperFramesDoctorReady({
      ok: false,
      checks: [
        { name: "Version", ok: true },
        { name: "Node.js", ok: true },
        { name: "FFmpeg", ok: true },
        { name: "FFprobe", ok: true },
        { name: "Chrome", ok: true },
        { name: "whisper-cpp", ok: false },
        { name: "TTS (Kokoro)", ok: false },
      ],
    })).toBe(true);
    expect(isHyperFramesDoctorReady({
      ok: false,
      checks: [
        { name: "Version", ok: true },
        { name: "Node.js", ok: true },
        { name: "FFmpeg", ok: false },
        { name: "FFprobe", ok: true },
        { name: "Chrome", ok: true },
      ],
    })).toBe(false);
  });

  it("requires an absolute browser path and never invokes browser ensure implicitly", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-hyperframes-runtime-"));
    const paths = resolveVideoWorkflowRuntimePaths(root, "darwin", "/electron/bin/electron");
    fs.mkdirSync(path.dirname(paths.hyperFramesMarkerPath), { recursive: true });
    fs.writeFileSync(paths.hyperFramesMarkerPath, JSON.stringify(buildHyperFramesProfileMarker(paths)), "utf8");
    const result = await probeHyperFramesRuntime({ ...paths, hyperFramesBrowserPath: "" }, {
      fileExists: (filePath) => filePath === paths.electronExecutable
          || filePath === paths.hyperFramesMarkerPath
          || filePath === paths.hyperFramesCliPath
          || filePath === paths.ffmpegExecutable
          || filePath === paths.ffprobeExecutable,
      execFile: async (_file, args) => ({
        stdout: args[0] === "--version"
          ? "v24.17.0"
          : args.includes("-filters")
            ? " T.. apad A->A Pad audio\n ... tpad V->V Pad video"
            : "",
        stderr: "",
      }),
    });
    expect(result.state).toBe("needs-runtime");
    expect(result.missing).toEqual(["browser-path"]);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("does not leave a partial marker when writing a valid marker", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-video-runtime-"));
    const paths = resolveVideoWorkflowRuntimePaths(root, "darwin");
    const marker = buildHyperFramesProfileMarker(paths, 1);
    fs.mkdirSync(path.dirname(paths.hyperFramesMarkerPath), { recursive: true });
    fs.writeFileSync(paths.hyperFramesMarkerPath, JSON.stringify(marker), "utf8");
    expect(JSON.parse(fs.readFileSync(paths.hyperFramesMarkerPath, "utf8"))).toMatchObject({ profileId: "hyperframes-electron-node-v1" });
  });
});
