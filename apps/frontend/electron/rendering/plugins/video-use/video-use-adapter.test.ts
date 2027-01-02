import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { buildVideoUseAlignmentArgs, buildVideoUseWorkerArgs, createVideoUseAdapter } from "./video-use-adapter";
import type { VideoUseChapterRunV1 } from "@rendering/contracts/video-workflow";
import type { VideoWorkflowRuntimePaths } from "@rendering/plugins/video-workflow/video-workflow-runtime";
import { probeVideoWorkflowAlignmentRuntime } from "@rendering/plugins/video-workflow/video-workflow-runtime";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";

// 12-17:夹具走独占私根、套件结束回收(此前每个用例在系统临时目录漏一个夹具)
const fixtures = createStorageTestFixtures();

describe("video-use adapter", () => {
  it("passes only explicit managed paths to the Python worker", () => {
    expect(buildVideoUseWorkerArgs({
      moduleName: "video_use.worker",
      inputPath: "/storage/project/chapter/r1/video-use-run.json",
      alignmentPath: "/storage/project/chapter/r1/alignment.json",
      outputPath: "/storage/project/chapter/r1/video-use-artifact.json",
      profilePath: "/storage/python/profiles/video-use/profile.json",
      ffmpegPath: "/usr/local/bin/ffmpeg",
      ffprobePath: "/usr/local/bin/ffprobe",
    })).toEqual([
      "-m", "video_use.worker", "--run", "--input", "/storage/project/chapter/r1/video-use-run.json",
      "--alignment", "/storage/project/chapter/r1/alignment.json",
      "--output", "/storage/project/chapter/r1/video-use-artifact.json", "--profile", "/storage/python/profiles/video-use/profile.json",
      "--ffmpeg", "/usr/local/bin/ffmpeg", "--ffprobe", "/usr/local/bin/ffprobe",
    ]);
  });

  it("keeps canonical alignment as a separate managed-Python stage", () => {
    expect(buildVideoUseAlignmentArgs({
      moduleName: "video_use.worker",
      inputPath: "/storage/project/chapter/r1/video-use-run.json",
      outputPath: "/storage/project/chapter/r1/alignment.json",
    })).toEqual([
      "-m", "video_use.worker", "--align", "--input", "/storage/project/chapter/r1/video-use-run.json",
      "--output", "/storage/project/chapter/r1/alignment.json",
    ]);
  });

  it("fails closed before spawning when managed runtime is not ready", async () => {
    const adapter = createVideoUseAdapter({
      storageBasePath: "/storage",
      backendRoot: "/repo/apps/backend",
      workspaceRootForProject: (projectId) => `/storage/projects/${projectId}/video-use`,
      probeRuntime: async (paths) => ({ state: "needs-runtime", paths, missing: ["managed-python"], versions: {}, message: "请先准备 Python" }),
      execFile: async () => { throw new Error("must not spawn"); },
    });
    const result = await adapter.probe();
    expect(result.state).toBe("blocked");
    expect(result.message).toContain("Python");
  });

  it("blocks a spoken chapter before any worker spawns when the alignment runtime has no mlx_audio, carrying the probe's reason", async () => {
    // 0102:发车前拦截接的是真探针(只桩子进程)——Windows 上 video-use 的对齐依赖不在,
    // 提示须如实;对齐 worker 与正式 worker 一步都不起。
    const root = fixtures.makeDir("mystudio-video-use-alignment-blocked-");
    const hash = "a".repeat(64);
    const execFile = vi.fn(async () => { throw new Error("must not spawn"); });
    const adapter = createVideoUseAdapter({
      storageBasePath: root,
      backendRoot: "/repo/apps/backend",
      workspaceRootForProject: (projectId) => path.join(root, "projects", projectId, "video-use"),
      probeRuntime: async (paths) => ({ state: "ready", paths, missing: [], versions: {} }),
      probeAlignmentRuntime: (paths) => probeVideoWorkflowAlignmentRuntime(paths, {
        fileExists: () => true,
        execFile: async (_file, args) => {
          if (args[0] === "--version") return { stdout: "Python 3.12.7", stderr: "" };
          throw Object.assign(new Error("Command failed"), { code: 3 });
        },
      }),
      execFile,
    });
    const result = await adapter.runChapter({
      schemaVersion: 1,
      projectId: "project-1",
      chapterId: "chapter-1",
      revision: 1,
      mode: "editable-edl",
      stage: "preparing",
      timeUnit: "seconds",
      shots: [{
        shotId: "shot-1",
        videoPath: "/media/shot.mp4",
        audioPath: "/media/shot.wav",
        ttsSpokenText: "测试",
        sourceSha256: hash,
        audioSha256: hash,
        textSha256: hash,
        durationUs: 1_000_000,
      }],
      sourceSha256: hash,
      audioSha256: hash,
      textSha256: hash,
      featureFlags: { alignment: true, edl: true, subtitles: true, grade: true, preview: true, selfEval: true },
      runtime: { profileId: "video-use", pythonExecutable: "/python", ffmpegExecutable: "/ffmpeg", ffprobeExecutable: "/ffprobe", packageLockSha256: hash, markerPath: "/profile.json" },
      createdAt: 1,
      updatedAt: 1,
    });
    expect(result).toMatchObject({
      state: "blocked",
      code: "alignment-runtime-not-ready",
      message: "原文强制对齐依赖 mlx-audio（只在 Apple 芯片的 Mac 上提供），这台机器上没有：整章 video-use（成片预览与字幕烧录）不能用，单镜视频草稿不受影响",
    });
    expect(execFile).not.toHaveBeenCalled();
  });

  it("surfaces a missing local Whisper model from the video-use probe", async () => {
    const adapter = createVideoUseAdapter({
      storageBasePath: "/storage",
      backendRoot: "/repo/apps/backend",
      workspaceRootForProject: (projectId) => `/storage/projects/${projectId}/video-use`,
      probeRuntime: async (paths) => ({ state: "ready", paths, missing: [], versions: { python: "Python 3.12.7" } }),
      execFile: async () => {
        throw Object.assign(new Error("alignment blocked"), {
          stdout: JSON.stringify({ status: "blocked", code: "alignment-model-missing", message: "大模型未准备" }),
        });
      },
    });

    await expect(adapter.probe()).resolves.toMatchObject({
      state: "blocked",
      code: "alignment-model-missing",
      message: "大模型未准备",
    });
  });

  it("passes alignment to the formal worker and preserves its blocked code", async () => {
    const root = fixtures.makeDir("mystudio-video-use-");
    const hash = "a".repeat(64);
    let call = 0;
    const environments: Array<NodeJS.ProcessEnv | undefined> = [];
    const adapter = createVideoUseAdapter({
      storageBasePath: root,
      backendRoot: "/repo/apps/backend",
      workspaceRootForProject: (projectId) => path.join(root, "projects", projectId, "video-use"),
      probeAlignmentRuntime: async (paths) => ({ state: "ready", paths, missing: [], versions: { python: "Python 3.12.7" } }),
      probeRuntime: async (paths) => ({ state: "ready", paths, missing: [], versions: { python: "Python 3.12.7", ffmpeg: "ffmpeg 7", ffprobe: "ffprobe 7" } }),
      execFile: async (_file, args, commandOptions) => {
        call += 1;
        environments.push(commandOptions.env);
        const outputPath = args[args.indexOf("--output") + 1];
        if (args.includes("--align")) {
          await fs.mkdir(path.dirname(outputPath), { recursive: true });
          await fs.writeFile(outputPath, JSON.stringify({ schemaVersion: 1, status: "ready", projectId: "project-1", chapterId: "chapter-1", revision: 1, shots: [] }), "utf8");
          return {};
        }
        const error = Object.assign(new Error("worker blocked"), {
          stdout: JSON.stringify({ code: "upstream-helper-failed", message: "helper failed" }),
        });
        throw error;
      },
    });
    const result = await adapter.runChapter({
      schemaVersion: 1,
      projectId: "project-1",
      chapterId: "chapter-1",
      revision: 1,
      mode: "editable-edl",
      stage: "preparing",
      timeUnit: "seconds",
      shots: [{
        shotId: "shot-1",
        videoPath: "/media/shot.mp4",
        audioPath: "/media/shot.wav",
        ttsSpokenText: "测试",
        sourceSha256: hash,
        audioSha256: hash,
        textSha256: hash,
        durationUs: 1_000_000,
      }],
      sourceSha256: hash,
      audioSha256: hash,
      textSha256: hash,
      featureFlags: { alignment: true, edl: true, subtitles: true, grade: true, preview: true, selfEval: true },
      runtime: { profileId: "video-use", pythonExecutable: "/python", ffmpegExecutable: "/ffmpeg", ffprobeExecutable: "/ffprobe", packageLockSha256: hash, markerPath: "/profile.json" },
      createdAt: 1,
      updatedAt: 1,
    });
    expect(result).toMatchObject({ state: "blocked", code: "upstream-helper-failed" });
    expect(call).toBe(2);
    expect(environments[0]?.MANYING_TTS_MODELS_DIR).toBe(path.join(root, "comfyui", "models", "TTS"));
    expect(environments[0]?.VOICEBOX_MODELS_DIR).toBe(path.join(root, "comfyui", "models", "TTS"));
  });

  it("carries the blocked artifact the worker wrote to disk when its process exits non-zero", async () => {
    // 真实链路:worker --run 把 blocked 结果落盘到 --output、stdout 为空,随后 exit 2。
    // 此前只读 error.stdout,取不到就只剩「worker-failed」,上游 helper 的末尾输出到不了界面。
    const root = fixtures.makeDir("mystudio-video-use-artifact-");
    const hash = "a".repeat(64);
    const helperMessage = "helper 执行失败: render.py (exit=1)\nsubprocess.CalledProcessError: Command '[…subtitles=…]' returned non-zero exit status 234.";
    const adapter = createVideoUseAdapter({
      storageBasePath: root,
      backendRoot: "/repo/apps/backend",
      workspaceRootForProject: (projectId) => path.join(root, "projects", projectId, "video-use"),
      probeAlignmentRuntime: async (paths) => ({ state: "ready", paths, missing: [], versions: { python: "Python 3.12.7" } }),
      probeRuntime: async (paths) => ({ state: "ready", paths, missing: [], versions: { python: "Python 3.12.7" } }),
      execFile: async (_file, args) => {
        const outputPath = args[args.indexOf("--output") + 1];
        if (args.includes("--align")) {
          await fs.mkdir(path.dirname(outputPath), { recursive: true });
          await fs.writeFile(outputPath, JSON.stringify({ schemaVersion: 1, status: "ready", projectId: "project-1", chapterId: "chapter-1", revision: 1, shots: [] }), "utf8");
          return {};
        }
        await fs.writeFile(outputPath, JSON.stringify({ schemaVersion: 1, status: "blocked", code: "upstream-helper-failed", message: helperMessage }), "utf8");
        throw Object.assign(new Error("Command failed: python -m video_use.worker --run"), { stdout: "", stderr: "" });
      },
    });
    const result = await adapter.runChapter({
      schemaVersion: 1,
      projectId: "project-1",
      chapterId: "chapter-1",
      revision: 1,
      mode: "editable-edl",
      stage: "preparing",
      timeUnit: "seconds",
      shots: [{
        shotId: "shot-1",
        videoPath: "/media/shot.mp4",
        audioPath: "/media/shot.wav",
        ttsSpokenText: "测试",
        sourceSha256: hash,
        audioSha256: hash,
        textSha256: hash,
        durationUs: 1_000_000,
      }],
      sourceSha256: hash,
      audioSha256: hash,
      textSha256: hash,
      featureFlags: { alignment: true, edl: true, subtitles: true, grade: true, preview: true, selfEval: true },
      runtime: { profileId: "video-use", pythonExecutable: "/python", ffmpegExecutable: "/ffmpeg", ffprobeExecutable: "/ffprobe", packageLockSha256: hash, markerPath: "/profile.json" },
      createdAt: 1,
      updatedAt: 1,
    });
    expect(result).toMatchObject({ state: "blocked", code: "upstream-helper-failed", message: helperMessage });
  });

  // 评审必改(0101):修订目录跨重试复用,上一轮的 blocked 件会留在同目录;本轮 worker 没来得及写件就死时,
  // 不得把旧件的原因当成本轮的诊断——改动前同场景返回 worker-failed + 进程报错原文,这才是真实原因。
  describe("stale artifacts from a previous run at the same revision", () => {
    const hash = "a".repeat(64);
    const revisionDir = (root: string) => path.join(root, "projects", "project-1", "video-use", "chapter-1", "r1");
    const staleHelper = JSON.stringify({
      schemaVersion: 1, status: "blocked", code: "upstream-helper-failed",
      message: "helper 执行失败: render.py (exit=1)\n…returned non-zero exit status 234.",
    });
    const stalePreflight = JSON.stringify({
      schemaVersion: 1, status: "blocked", code: "runtime-not-ready",
      message: "video-use 共享依赖未通过检查: ffmpeg-filter-subtitles；当前 FFmpeg 缺 subtitles 滤镜(烧字幕);Mac 请 brew install ffmpeg-full",
    });
    const ready = async (paths: VideoWorkflowRuntimePaths) => ({ state: "ready" as const, paths, missing: [], versions: { python: "Python 3.12.7" } });
    const run: VideoUseChapterRunV1 = {
      schemaVersion: 1, projectId: "project-1", chapterId: "chapter-1", revision: 1, mode: "editable-edl", stage: "preparing", timeUnit: "seconds",
      shots: [{ shotId: "s", videoPath: "/video.mp4", sourceSha256: hash, durationUs: 1_000_000, speechMode: "none" }],
      sourceSha256: hash, audioSha256: hash, textSha256: hash,
      featureFlags: { alignment: true, edl: true, subtitles: true, grade: true, preview: true, selfEval: true },
      runtime: { profileId: "video-use", pythonExecutable: "/python", ffmpegExecutable: "/ffmpeg", ffprobeExecutable: "/ffprobe", packageLockSha256: hash, markerPath: "/profile" },
      createdAt: 1, updatedAt: 1,
    };
    function adapterWith(
      root: string,
      execFile: (file: string, args: string[]) => Promise<{ stdout?: string; stderr?: string }>,
      modelCacheDir = "/models",
    ) {
      return createVideoUseAdapter({
        storageBasePath: root, backendRoot: "/repo/apps/backend",
        workspaceRootForProject: (projectId) => path.join(root, "projects", projectId, "video-use"),
        modelCacheDir,
        probeAlignmentRuntime: ready, probeRuntime: ready, execFile,
      });
    }
    const spokenRun: VideoUseChapterRunV1 = {
      ...run,
      shots: [{ shotId: "s", videoPath: "/video.mp4", audioPath: "/voice.wav", ttsSpokenText: "测试", sourceSha256: hash, audioSha256: hash, textSha256: hash, durationUs: 1_000_000 }],
    };
    const alignOk = async (outputPath: string): Promise<{ stdout?: string; stderr?: string }> => {
      await fs.writeFile(outputPath, JSON.stringify({ schemaVersion: 1, status: "ready", projectId: "project-1", chapterId: "chapter-1", revision: 1, shots: [] }), "utf8");
      return {};
    };
    const blockedMessage = (result: Awaited<ReturnType<ReturnType<typeof createVideoUseAdapter>["runChapter"]>>): string => {
      if (result.state !== "blocked" && result.state !== "error") throw new Error(`expected blocked, got ${result.state}`);
      return result.message;
    };
    const signalled = () => Object.assign(new Error("Command failed: python -m video_use.worker --run"), { killed: true, signal: "SIGTERM", stdout: "", stderr: "" });

    it("reports worker-failed, not the stale blocked artifact, when this run's worker is killed", async () => {
      const root = fixtures.makeDir("mystudio-video-use-stale-killed-");
      await fs.mkdir(revisionDir(root), { recursive: true });
      await fs.writeFile(path.join(revisionDir(root), "video-use-artifact.json"), staleHelper, "utf8");
      const result = await adapterWith(root, async (_file, args) => {
        const outputPath = args[args.indexOf("--output") + 1];
        if (args.includes("--align")) return alignOk(outputPath);
        throw signalled();
      }).runChapter(run);
      expect(result).toMatchObject({ state: "blocked", code: "worker-failed", message: "video-use worker 执行失败: Command failed: python -m video_use.worker --run" });
    });

    it("reports this run's process error, not the stale preflight reason, when the worker dies before writing", async () => {
      const root = fixtures.makeDir("mystudio-video-use-stale-crash-");
      await fs.mkdir(revisionDir(root), { recursive: true });
      await fs.writeFile(path.join(revisionDir(root), "video-use-artifact.json"), stalePreflight, "utf8");
      const result = await adapterWith(root, async (_file, args) => {
        const outputPath = args[args.indexOf("--output") + 1];
        if (args.includes("--align")) return alignOk(outputPath);
        throw Object.assign(new Error("Command failed: …\nImportError: libmlx.dylib cannot load"), { stdout: "", stderr: "" });
      }).runChapter(run);
      expect(result).toMatchObject({ state: "blocked", code: "worker-failed" });
      expect(blockedMessage(result)).toContain("libmlx");
      expect(blockedMessage(result)).not.toContain("缺 subtitles 滤镜");
    });

    it("matches the control case: the same kill without a stale artifact is worker-failed too", async () => {
      const root = fixtures.makeDir("mystudio-video-use-fresh-killed-");
      const result = await adapterWith(root, async (_file, args) => {
        const outputPath = args[args.indexOf("--output") + 1];
        if (args.includes("--align")) return alignOk(outputPath);
        throw signalled();
      }).runChapter(run);
      expect(result).toMatchObject({ state: "blocked", code: "worker-failed" });
    });

    it("removes the stale artifact before the worker starts, so only this run's file is ever read", async () => {
      const root = fixtures.makeDir("mystudio-video-use-stale-removed-");
      await fs.mkdir(revisionDir(root), { recursive: true });
      const artifactPath = path.join(revisionDir(root), "video-use-artifact.json");
      await fs.writeFile(artifactPath, staleHelper, "utf8");
      let presentAtSpawn = true;
      await adapterWith(root, async (_file, args) => {
        const outputPath = args[args.indexOf("--output") + 1];
        if (args.includes("--align")) return alignOk(outputPath);
        presentAtSpawn = await fs.stat(artifactPath).then(() => true, () => false);
        throw Object.assign(new Error("Command failed: python -m video_use.worker --run"), { stdout: "", stderr: "" });
      }).runChapter(run);
      expect(presentAtSpawn).toBe(false);
    });

    it("does not trust an artifact left by a worker that was killed", async () => {
      const root = fixtures.makeDir("mystudio-video-use-killed-after-write-");
      const result = await adapterWith(root, async (_file, args) => {
        const outputPath = args[args.indexOf("--output") + 1];
        if (args.includes("--align")) return alignOk(outputPath);
        await fs.writeFile(outputPath, staleHelper, "utf8");
        throw signalled();
      }).runChapter(run);
      expect(result).toMatchObject({ state: "blocked", code: "worker-failed" });
    });

    // 二轮必改(0101):worker 还没起时(mkdir/写入失败、模型缓存路径非法、清旧件失败)抛的异常也落进同一个 catch,
    // 此时陈旧件还在盘上——没起过 worker 就不读盘,报 worker-failed + 真实异常。
    it("reports worker-failed when the run dies before the worker is launched (relative model cache dir)", async () => {
      const root = fixtures.makeDir("mystudio-video-use-stale-prelaunch-");
      await fs.mkdir(revisionDir(root), { recursive: true });
      await fs.writeFile(path.join(revisionDir(root), "video-use-artifact.json"), stalePreflight, "utf8");
      let spawned = 0;
      const result = await adapterWith(root, async () => { spawned += 1; throw new Error("unreachable"); }, "relative/not-absolute").runChapter(spokenRun);
      expect(spawned).toBe(0);
      expect(result).toMatchObject({ state: "blocked", code: "worker-failed" });
      expect(blockedMessage(result)).toContain("绝对路径");
      expect(blockedMessage(result)).not.toContain("缺 subtitles 滤镜");
    });

    it("matches the control case: the relative model cache dir without a stale artifact is worker-failed too", async () => {
      const root = fixtures.makeDir("mystudio-video-use-fresh-prelaunch-");
      const result = await adapterWith(root, async () => { throw new Error("unreachable"); }, "relative/not-absolute").runChapter(spokenRun);
      expect(result).toMatchObject({ state: "blocked", code: "worker-failed" });
      expect(blockedMessage(result)).toContain("绝对路径");
    });

    it("reports the real error when the previous alignment file cannot be cleared before the worker starts", async () => {
      const root = fixtures.makeDir("mystudio-video-use-stale-align-dir-");
      await fs.mkdir(path.join(revisionDir(root), "alignment.json"), { recursive: true });
      await fs.writeFile(path.join(revisionDir(root), "video-use-artifact.json"), stalePreflight, "utf8");
      const result = await adapterWith(root, async () => { throw new Error("unreachable"); }).runChapter(run);
      expect(result).toMatchObject({ state: "blocked", code: "alignment-worker-failed" });
      expect(blockedMessage(result)).toContain("EISDIR");
      expect(blockedMessage(result)).not.toContain("缺 subtitles 滤镜");
    });

    it("does not read the stale artifact when clearing it fails: the worker was never launched", async () => {
      // 对齐写成后把修订目录设成只读,artifact 的 rmSync 抛 EACCES——workerLaunched 必须在 rmSync 成功之后才置位。
      const root = fixtures.makeDir("mystudio-video-use-stale-unremovable-");
      const directory = revisionDir(root);
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(path.join(directory, "video-use-artifact.json"), stalePreflight, "utf8");
      try {
        const result = await adapterWith(root, async (_file, args) => {
          await alignOk(args[args.indexOf("--output") + 1]);
          await fs.chmod(directory, 0o555);
          return {};
        }).runChapter(run);
        expect(result).toMatchObject({ state: "blocked", code: "worker-failed" });
        expect(blockedMessage(result)).toContain("EACCES");
        expect(blockedMessage(result)).not.toContain("缺 subtitles 滤镜");
      } finally {
        await fs.chmod(directory, 0o755);
      }
    });

    // alignment 段两道闸各自钉死:去掉任一道都要见红。
    const staleAlignment = JSON.stringify({ schemaVersion: 1, status: "blocked", code: "alignment-model-missing", message: "上一轮:Whisper 模型未准备" });

    it("alignment: a stale blocked file is not reported when this run's worker exits without writing", async () => {
      const root = fixtures.makeDir("mystudio-video-use-stale-align-");
      await fs.mkdir(revisionDir(root), { recursive: true });
      await fs.writeFile(path.join(revisionDir(root), "alignment.json"), staleAlignment, "utf8");
      const result = await adapterWith(root, async () => { throw new Error("Command failed: python -m video_use.worker --align"); }).runChapter(run);
      expect(result).toMatchObject({ state: "blocked", code: "alignment-worker-failed" });
      expect(blockedMessage(result)).not.toContain("Whisper 模型未准备");
    });

    it("alignment: a blocked file written by a worker that was then killed is not trusted", async () => {
      const root = fixtures.makeDir("mystudio-video-use-align-killed-");
      await fs.mkdir(revisionDir(root), { recursive: true });
      const result = await adapterWith(root, async (_file, args) => {
        await fs.writeFile(args[args.indexOf("--output") + 1], staleAlignment, "utf8");
        throw signalled();
      }).runChapter(run);
      expect(result).toMatchObject({ state: "blocked", code: "alignment-worker-failed" });
      expect(blockedMessage(result)).not.toContain("Whisper 模型未准备");
    });
  });

  it.each([true, false])("all-none skips speech runtime but retains Python alignment and media runtime ready=%s", async (runtimeReady) => {
    const root = fixtures.makeDir("mystudio-video-none-");
    const hash = "a".repeat(64);
    const run: VideoUseChapterRunV1 = {
      schemaVersion: 1, projectId: "p", chapterId: "c", revision: 1, mode: "editable-edl", stage: "preparing", timeUnit: "seconds",
      shots: [{ shotId: "s", videoPath: "/video.mp4", sourceSha256: hash, durationUs: 1_000_000, speechMode: "none" }],
      sourceSha256: hash, audioSha256: hash, textSha256: hash,
      featureFlags: { alignment: true, edl: true, subtitles: true, grade: true, preview: true, selfEval: true },
      runtime: { profileId: "video-use", pythonExecutable: "/python", ffmpegExecutable: "/ffmpeg", ffprobeExecutable: "/ffprobe", packageLockSha256: hash, markerPath: "/profile" },
      createdAt: 1, updatedAt: 1,
    };
    const modelCacheDir = vi.fn(() => { throw new Error("all-none must not resolve models"); });
    const probeAlignmentRuntime = vi.fn(async () => { throw new Error("all-none must not probe speech runtime"); });
    const calls: string[][] = [];
    const adapter = createVideoUseAdapter({
      storageBasePath: root, backendRoot: "/repo/apps/backend", modelCacheDir, probeAlignmentRuntime,
      workspaceRootForProject: () => path.join(root, "work"),
      probeRuntime: async (paths) => ({ state: runtimeReady ? "ready" : "needs-runtime", paths, missing: [], versions: {}, message: "media runtime required" }),
      execFile: async (_file, args, options) => {
        calls.push(args);
        expect(options.env?.MANYING_TTS_MODELS_DIR).toBeUndefined();
        expect(options.env?.VOICEBOX_MODELS_DIR).toBeUndefined();
        if (args.includes("--align")) {
          const out = args[args.indexOf("--output") + 1];
          await fs.writeFile(out, JSON.stringify({ schemaVersion: 1, status: "ready", projectId: "p", chapterId: "c", revision: 1,
            shots: [{ shotId: "s", speechMode: "none", durationS: 1, words: [], sentences: [] }] }));
          return {};
        }
        throw Object.assign(new Error("stop after real worker boundary"), { stdout: JSON.stringify({ code: "test-worker-boundary", message: "reached" }) });
      },
    });
    const result = await adapter.runChapter(run);
    expect(result).toMatchObject({ state: "blocked", code: runtimeReady ? "test-worker-boundary" : "runtime-not-ready" });
    expect(calls.map((args) => args.includes("--align") ? "align" : "run")).toEqual(runtimeReady ? ["align", "run"] : ["align"]);
    expect(modelCacheDir).not.toHaveBeenCalled();
    expect(probeAlignmentRuntime).not.toHaveBeenCalled();
  });
});
