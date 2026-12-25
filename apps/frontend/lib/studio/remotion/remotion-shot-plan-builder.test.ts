import { describe, expect, it, vi } from "vitest";
import type { StoryboardItem } from "@/types/studio";
import type { SubtitleAuthority } from "@/types/editing";
import type { CinematicStoryboardItem } from "../cinematic-preset";
import { buildRemotionShotPlans } from "./remotion-shot-plan-builder";
import { projectStoryboardShotCompositionProps } from "./shot-plan";
import { clipDurationInFrames } from "@/electron/rendering/plugins/remotion/composition/timing";
import { makeShotAudioBindingV2 } from "./remotion-workspace-test-fixtures";

const HASH_A = "a".repeat(64);

function storyboard(index: number, chapterId = "chapter-001"): StoryboardItem & { subtitleAuthority: SubtitleAuthority } {
  return {
    id: `shot-${index}`,
    episodeId: chapterId,
    index,
    trackKey: "track-1",
    trackId: "track-1",
    duration: 2,
    prompt: `画面 ${index}`,
    videoDesc: "静态镜头",
    assetIds: [],
    mediaRef: { kind: "image", path: `project-file://project-a/shots/${index}.png`, contentSha256: HASH_A },
    state: "ready",
    lines: "",
    subtitleAuthority: {
      mode: "clean-remotion",
      evidence: { mode: "clean-remotion", decision: "imported-manifest", sourceFingerprint: HASH_A, evidencePaths: ["test"] },
    } satisfies SubtitleAuthority,
  };
}

describe("buildRemotionShotPlans", () => {
  it("builds a no-speech shot without interpreting its marker as an owned subtitle cue", async () => {
    const item = storyboard(0);
    item.speechMode = "none";
    item.lines = "无有词声";
    item.duration = 4;
    const result = await buildRemotionShotPlans(buildInput([item]));
    expect(result).toMatchObject({ success: true, plans: [{ speechMode: "none", renderSettings: { subtitleMode: "none" }, shot: { durationUs: 4_000_000, audioBindings: [] } }] });
    expect(result.plans[0]?.shot.subtitleText).toBeUndefined();
  });
  it("includes explicit speech modes in the chapter source hash while leaving legacy mode absent", async () => {
    const hashes: string[] = [];
    for (const speechMode of [undefined, "spoken", "none"] as const) {
      const item = storyboard(0);
      if (speechMode !== undefined) item.speechMode = speechMode;
      const result = await buildRemotionShotPlans(buildInput([item]));
      expect(result.success).toBe(true);
      if (!result.success) return;
      if (speechMode === undefined) expect(result.plans[0]).not.toHaveProperty("speechMode");
      hashes.push(result.sourceSnapshotHash);
    }
    expect(new Set(hashes).size).toBe(3);
  });
  it.each(["invalid-mode", "none-words", "none-audio", "none-voice-binding", "none-duration"] as const)("rejects %s before recovering media fingerprints", async (conflict) => {
    const item = storyboard(0);
    item.speechMode = "none";
    item.lines = "无有词声";
    item.mediaRef = { kind: "video", path: "project-file://project-a/shots/0.mp4" };
    item.audioMix = "h3-baked";
    if (conflict === "invalid-mode") item.speechMode = "mute" as StoryboardItem["speechMode"];
    if (conflict === "none-words") item.lines = "旁白：风起。";
    if (conflict === "none-audio") item.audioRef = { kind: "audio", path: "old.wav" };
    if (conflict === "none-voice-binding") item.shotAudioBindings = [await makeShotAudioBindingV2({ shotId: item.id })];
    if (conflict === "none-duration") item.duration = -1;
    const readAsBase64 = vi.fn(async () => ({ success: false, error: "must not read" }));
    vi.stubGlobal("window", { projectFiles: { readAsBase64 } });
    try {
      await expect(buildRemotionShotPlans(buildInput([item]))).rejects.toThrow(conflict === "invalid-mode" ? "speechMode" : "无有词声");
      expect(readAsBase64).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("renderSettings 携带 subtitleFont/chapterGrade/subtitleSfxEnabled 通过 manifest 校验（08-20 白名单回归）", async () => {
    // 08-19 字体链注入 subtitleFont、导演定调/字幕音效注入新字段后，App 一键成片经
    // shotValidationManifest 校验曾被"字段不属于当前 schema"全镜阻断——CLI 用硬编码
    // 窄形状不触发，故潜伏到首次真机 App 跑才炸。此用例锁住白名单补齐。
    const result = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      renderSettings: {
        width: 1080,
        height: 1920,
        fps: 30,
        codec: "h264",
        subtitleMode: "burn-in",
        subtitleFont: "liu-jian-mao-cao",
        chapterGrade: { lutId: "cn-zhusha", blend: 0.5 },
        subtitleSfxEnabled: true,
        loudnessLufs: -14,
        truePeakDbtp: -1.5,
      },
      storyboards: [storyboard(1)],
      continuityPolicy: "skip",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.plans[0]?.renderSettings.chapterGrade).toEqual({ lutId: "cn-zhusha", blend: 0.5 });
      expect(result.plans[0]?.renderSettings.subtitleSfxEnabled).toBe(true);
    }
  });

  it("chapterGrade 闭集外 lutId 被 manifest 校验拒绝（fail-closed）", async () => {
    const result = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      renderSettings: {
        width: 1080,
        height: 1920,
        fps: 30,
        codec: "h264",
        subtitleMode: "burn-in",
        chapterGrade: { lutId: "not-in-set", blend: 0.5 },
        loudnessLufs: -14,
        truePeakDbtp: -1.5,
      },
      storyboards: [storyboard(1)],
      continuityPolicy: "skip",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues.some((issue) => issue.path.includes("renderSettings.chapterGrade"))).toBe(true);
    }
  });

  it("builds one parameterized plan per current-chapter storyboard", async () => {
    const result = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      renderSettings: {
        width: 1080,
        height: 1920,
        fps: 30,
        codec: "h264",
        subtitleMode: "burn-in",
        loudnessLufs: -14,
        truePeakDbtp: -1.5,
      },
      storyboards: [storyboard(1), storyboard(0)],
      continuityPolicy: "skip",
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.plans).toHaveLength(2);
    expect(result.plans.map((plan) => plan.shot.shotId)).toEqual(["shot-0", "shot-1"]);
    expect(result.plans.every((plan) => plan.target === "shot")).toBe(true);
    expect(result.plans[0]?.shot.visualSource.relativePath).toBe("shots/0.png");
  });

  it("preserves the storyboard cinematic contract in the compiled shot plan", async () => {
    const item = storyboard(0) as ReturnType<typeof storyboard> & CinematicStoryboardItem;
    item.cinematic = {
      preset: "cinematic-parallax-lr",
      parallaxStrength: 0.35,
      dofAperture: 2.8,
    };

    const result = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      renderSettings: {
        width: 1080,
        height: 1920,
        fps: 30,
        codec: "h264",
        subtitleMode: "burn-in",
        loudnessLufs: -14,
        truePeakDbtp: -1.5,
      },
      storyboards: [item],
      continuityPolicy: "skip",
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.plans[0]?.cinematic).toEqual(item.cinematic);
  });

  it("blocks missing fingerprint or cross-project media without fabricating a plan", async () => {
    const invalid = storyboard(0);
    invalid.mediaRef = { kind: "image", path: "project-file://project-b/shots/0.png", contentSha256: HASH_A };
    const result = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      renderSettings: {
        width: 1080,
        height: 1920,
        fps: 30,
        codec: "h264",
        subtitleMode: "burn-in",
        loudnessLufs: -14,
        truePeakDbtp: -1.5,
      },
      storyboards: [invalid],
      continuityPolicy: "skip",
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.issues.some((issue) => issue.code === "media.path")).toBe(true);
  });

  it("keeps independent valid shots when another shot is blocked", async () => {
    const invalid = storyboard(1);
    invalid.mediaRef = {
      kind: "image",
      path: "project-file://project-b/shots/1.png",
      contentSha256: HASH_A,
    };
    const result = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      renderSettings: {
        width: 1080,
        height: 1920,
        fps: 30,
        codec: "h264",
        subtitleMode: "burn-in",
        loudnessLufs: -14,
        truePeakDbtp: -1.5,
      },
      storyboards: [storyboard(0), invalid],
      continuityPolicy: "skip",
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.plans.map((plan) => plan.shot.shotId)).toEqual(["shot-0"]);
    expect(result.blockedShotIds).toEqual(["shot-1"]);
  });

  it("requires first-chapter human approval but does not require it for later chapters", async () => {
    const firstChapter = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      renderSettings: {
        width: 1080,
        height: 1920,
        fps: 30,
        codec: "h264",
        subtitleMode: "burn-in",
        loudnessLufs: -14,
        truePeakDbtp: -1.5,
      },
      storyboards: [storyboard(0)],
      requireHumanApproval: true,
      continuityPolicy: "skip",
    });
    expect(firstChapter.success).toBe(false);
    if (!firstChapter.success) expect(firstChapter.blockedShotIds).toEqual(["shot-0"]);

    const laterChapter = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-002",
      chapterRevision: 1,
      renderSettings: {
        width: 1080,
        height: 1920,
        fps: 30,
        codec: "h264",
        subtitleMode: "burn-in",
        loudnessLufs: -14,
        truePeakDbtp: -1.5,
      },
      storyboards: [storyboard(0, "chapter-002")],
      requireHumanApproval: false,
      continuityPolicy: "skip",
    });
    expect(laterChapter.success).toBe(true);
  });

  it("supports zero, one, and arbitrary many shots without a fixed count", async () => {
    const renderSettings = {
      width: 1080,
      height: 1920,
      fps: 30,
      codec: "h264" as const,
      subtitleMode: "burn-in" as const,
      loudnessLufs: -14,
      truePeakDbtp: -1.5,
    };
    const empty = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      renderSettings,
      storyboards: [],
      continuityPolicy: "skip",
    });
    expect(empty.success).toBe(false);
    if (!empty.success) expect(empty.plans).toHaveLength(0);

    const one = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      renderSettings,
      storyboards: [storyboard(0)],
      continuityPolicy: "skip",
    });
    expect(one.success).toBe(true);
    if (one.success) expect(one.plans).toHaveLength(1);

    const many = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      renderSettings,
      storyboards: [storyboard(0), storyboard(1), storyboard(2)],
      continuityPolicy: "skip",
    });
    expect(many.success).toBe(true);
    if (many.success) expect(many.plans).toHaveLength(3);
  });

  it("projects canonical voice timing and extends the shot by the voice tail", async () => {
    const item = storyboard(0);
    item.duration = 1;
    item.lines = "逐镜对白";
    const voice = await makeShotAudioBindingV2({
      shotId: item.id,
      durationUs: 1_500_000,
      sourceStartUs: 0,
      sourceDurationUs: 1_500_000,
      volume: 0.8,
      fadeInUs: 100_000,
      fadeOutUs: 200_000,
      envelope: [
        { timeUs: 0, gain: 0.5 },
        { timeUs: 1_500_000, gain: 1 },
      ],
    });
    item.shotAudioBindings = [voice];
    item.audioRef = {
      kind: "audio",
      path: `project-file://project-a/${voice.source.relativePath}`,
      contentSha256: voice.source.contentSha256,
    };
    item.ttsJob = {
      schemaVersion: 1,
      projectId: "project-a",
      chapterId: "chapter-001",
      shotId: item.id,
      shotRevision: 1,
      inputFingerprint: voice.ttsInputFingerprint!,
      status: "completed",
      attempt: 1,
      createdAt: 100,
      updatedAt: 200,
    };

    const result = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      renderSettings: {
        width: 1080,
        height: 1920,
        fps: 30,
        codec: "h264",
        subtitleMode: "burn-in",
        loudnessLufs: -14,
        truePeakDbtp: -1.5,
      },
      storyboards: [item],
      continuityPolicy: "skip",
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.plans[0]?.shot.durationUs).toBe(1_900_000);
    expect(result.plans[0]?.shot.audioBindings).toMatchObject([{
      role: "voice",
      volume: 0.8,
      fadeInUs: 100_000,
      fadeOutUs: 200_000,
      envelope: [
        { timeUs: 0, gain: 0.5 },
        { timeUs: 1_500_000, gain: 1 },
      ],
    }]);
  });

  it("F3(1115):h3-baked 镜豁免外挂 voice 编译门且不发射 shot-scoped voice binding(残量无视)", async () => {
    const item = storyboard(0);
    item.duration = 1;
    item.lines = "逐镜对白";
    item.mediaRef = { kind: "video", path: "project-file://project-a/shots/0.mp4", contentSha256: HASH_A };
    item.audioMix = "h3-baked";
    item.h3DurationUs = 5_000_000;
    const voice = await makeShotAudioBindingV2({
      shotId: item.id,
      durationUs: 1_500_000,
      sourceStartUs: 0,
      sourceDurationUs: 1_500_000,
      volume: 0.8,
    });
    item.shotAudioBindings = [voice];
    // 残量:audioRef 指旧素材、ttsJob 停在旧 revision——h3-baked 形态下编译门整体豁免
    item.audioRef = {
      kind: "audio",
      path: "project-file://project-a/legacy/voice.mp3",
      contentSha256: "f".repeat(64),
    };
    item.ttsJob = {
      schemaVersion: 1,
      projectId: "project-a",
      chapterId: "chapter-001",
      shotId: item.id,
      shotRevision: 99,
      inputFingerprint: "stale-fingerprint",
      status: "completed",
      attempt: 1,
      createdAt: 100,
      updatedAt: 200,
    };

    const result = await buildRemotionShotPlans({
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      renderSettings: {
        width: 1080,
        height: 1920,
        fps: 30,
        codec: "h264",
        subtitleMode: "burn-in",
        loudnessLufs: -14,
        truePeakDbtp: -1.5,
      },
      storyboards: [item],
      continuityPolicy: "skip",
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.plans).toHaveLength(1);
    expect(result.plans[0]?.visualKind).toBe("video");
    expect(result.plans[0]?.audioMix).toBe("h3-baked");
    // 发射面:voice binding 被滤掉(台词烧 H3 片内,Remotion 链不消费外挂 voice)
    expect(result.plans[0]?.shot.audioBindings.filter((binding) => binding.role === "voice")).toHaveLength(0);
  });

  it("recovers a blank mediaRef SHA-256 by hashing the actual project file", async () => {
    const payload = new Uint8Array([1, 2, 3, 4]);
    const digest = await crypto.subtle.digest("SHA-256", payload);
    const expected = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const item = storyboard(0);
    item.mediaRef = { kind: "image", path: "project-file://project-a/shots/0.png", contentSha256: "" };
    vi.stubGlobal("window", {
      projectFiles: {
        readAsBase64: async () => ({
          success: true,
          base64: `data:image/png;base64,${Buffer.from(payload).toString("base64")}`,
          mimeType: "image/png",
          size: payload.length,
        }),
      },
    });
    try {
      const result = await buildRemotionShotPlans({
        projectId: "project-a",
        chapterId: "chapter-001",
        chapterRevision: 1,
        renderSettings: {
          width: 1080,
          height: 1920,
          fps: 30,
          codec: "h264",
          subtitleMode: "burn-in",
          loudnessLufs: -14,
          truePeakDbtp: -1.5,
        },
        storyboards: [item],
        continuityPolicy: "skip",
      });
      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.plans[0]?.shot.visualSource.contentSha256).toBe(expected);
      expect(item.mediaRef.contentSha256).toBe("");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("1202:recovers a blank keyframe image SHA-256 too (video shots keep their storyboard image in keyframes[0])", async () => {
    const payload = new Uint8Array([1, 2, 3, 4]);
    const digest = await crypto.subtle.digest("SHA-256", payload);
    const expected = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const item = storyboard(0);
    item.mediaRef = { kind: "video", path: "project-file://project-a/shots/0.mp4", contentSha256: HASH_A };
    // 两帧(编译产物只在多帧时携带 shot.keyframes,便于断言补算后的值);两帧都缺哈希
    item.keyframes = [
      { frameId: "shot-0-kf-1", inUs: 0, mediaRef: { kind: "image", path: "project-file://project-a/shots/0.png", contentSha256: "" } },
      { frameId: "shot-0-kf-2", inUs: 500_000, mediaRef: { kind: "image", path: "project-file://project-a/shots/0-b.png", contentSha256: "" } },
    ] as unknown as NonNullable<StoryboardItem["keyframes"]>;
    const readUrls: string[] = [];
    vi.stubGlobal("window", {
      projectFiles: {
        readAsBase64: async (url: string) => {
          readUrls.push(url);
          return {
            success: true,
            base64: `data:image/png;base64,${Buffer.from(payload).toString("base64")}`,
            mimeType: "image/png",
            size: payload.length,
          };
        },
      },
    });
    try {
      const result = await buildRemotionShotPlans({
        projectId: "project-a",
        chapterId: "chapter-001",
        chapterRevision: 1,
        renderSettings: {
          width: 1080,
          height: 1920,
          fps: 30,
          codec: "h264",
          subtitleMode: "burn-in",
          loudnessLufs: -14,
          truePeakDbtp: -1.5,
        },
        storyboards: [item],
        continuityPolicy: "skip",
      });
      expect(result.success).toBe(true);
      if (!result.success) return;
      // 已有哈希的 mediaRef(视频)不读盘;只有两帧关键帧图读盘补算
      expect(readUrls).toHaveLength(2);
      expect(readUrls[0]).toContain("shots/0.png");
      expect(readUrls[1]).toContain("shots/0-b.png");
      expect(result.plans[0]?.shot.keyframes?.map((frame) => frame.source.contentSha256)).toEqual([expected, expected]);
      // 不改入参(原对象里仍是空串)
      expect(item.keyframes?.map((frame) => frame.mediaRef.contentSha256)).toEqual(["", ""]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("1202:still blocks keyframes[i].source when the keyframe file cannot be read", async () => {
    const item = storyboard(0);
    item.keyframes = [{
      frameId: "shot-0-kf-1",
      inUs: 0,
      mediaRef: { kind: "image", path: "project-file://project-a/shots/kf-missing.png", contentSha256: "" },
    }] as unknown as NonNullable<StoryboardItem["keyframes"]>;
    vi.stubGlobal("window", {
      projectFiles: { readAsBase64: async () => ({ success: false, error: "not found" }) },
    });
    try {
      const result = await buildRemotionShotPlans({
        projectId: "project-a",
        chapterId: "chapter-001",
        chapterRevision: 1,
        renderSettings: {
          width: 1080,
          height: 1920,
          fps: 30,
          codec: "h264",
          subtitleMode: "burn-in",
          loudnessLufs: -14,
          truePeakDbtp: -1.5,
        },
        storyboards: [item],
        continuityPolicy: "skip",
      });
      expect(result.success).toBe(false);
      if (result.success) return;
      expect(result.issues.some((issue) => issue.path.includes("keyframes[0].source") && issue.message.includes("SHA-256"))).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("still blocks media.fingerprint when the referenced file cannot be read", async () => {
    const item = storyboard(0);
    item.mediaRef = { kind: "image", path: "project-file://project-a/shots/0.png", contentSha256: "" };
    vi.stubGlobal("window", {
      projectFiles: { readAsBase64: async () => ({ success: false, error: "not found" }) },
    });
    try {
      const result = await buildRemotionShotPlans({
        projectId: "project-a",
        chapterId: "chapter-001",
        chapterRevision: 1,
        renderSettings: {
          width: 1080,
          height: 1920,
          fps: 30,
          codec: "h264",
          subtitleMode: "burn-in",
          loudnessLufs: -14,
          truePeakDbtp: -1.5,
        },
        storyboards: [item],
        continuityPolicy: "skip",
      });
      expect(result.success).toBe(false);
      if (result.success) return;
      expect(result.issues.some((issue) => issue.code === "media.fingerprint")).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

function buildInput(storyboards: StoryboardItem[]): Parameters<typeof buildRemotionShotPlans>[0] {
  return {
    projectId: "project-a", chapterId: "chapter-001", chapterRevision: 1,
    renderSettings: { width: 1080, height: 1920, fps: 30, codec: "h264", subtitleMode: "burn-in", loudnessLufs: -14, truePeakDbtp: -1.5 },
    storyboards, continuityPolicy: "skip",
  };
}

describe("storyboardEffectiveDurationUs(D-1 单源:决策/选择两侧同一条时长)", () => {
  // 动态 import 探测锁:新增导出前静态 import 会 TS2305 全文件带红,探测锁让
  // 失败落在「expected function, got undefined」正确原因上(与 D5 探测锁同款)。
  const load = async () =>
    (await import("./remotion-shot-plan-builder")).storyboardEffectiveDurationUs;

  it("导出存在(RED:现实现无此导出)", async () => {
    expect(await load()).toBeTypeOf("function");
  });

  it("requested 主导:durationTarget 优先于 duration;floor 1", async () => {
    const fn = await load();
    expect(fn({ duration: 2 })).toBe(2_000_000);
    expect(fn({ duration: 3, durationTarget: 2 })).toBe(2_000_000);
    expect(fn({ duration: 0 })).toBe(1);
  });

  it("audioEnd 兜底:非 voice binding 端点超画面→取端点,无 +400ms 尾", async () => {
    const fn = await load();
    const sfx = await makeShotAudioBindingV2({ role: "sfx", shotId: "shot-sfx-1", durationUs: 2_500_000 });
    expect(fn({ duration: 2, shotAudioBindings: [sfx] })).toBe(2_500_000);
  });

  it("voice 尾:voice 端点 +400ms;多 binding 取最大端点", async () => {
    const fn = await load();
    const voice = await makeShotAudioBindingV2({ role: "voice", shotId: "shot-voice-1", durationUs: 3_500_000 });
    expect(fn({ duration: 2, shotAudioBindings: [voice] })).toBe(3_900_000);
    const short = await makeShotAudioBindingV2({ role: "sfx", shotId: "shot-sfx-2", durationUs: 1_000_000 });
    expect(fn({ duration: 2, shotAudioBindings: [voice, short] })).toBe(3_900_000);
  });

  it("与成片镜长等价:duration 1s + voice 1.5s@0 → 1_900_000(voice-tail 锁同值,AC3)", async () => {
    const fn = await load();
    const voice = await makeShotAudioBindingV2({ role: "voice", shotId: "shot-tail-1", durationUs: 1_500_000 });
    expect(fn({ duration: 1, shotAudioBindings: [voice] })).toBe(1_900_000);
  });
});

describe("storyboardFilmDurationUs(1224:整章时长门按成片真实片长判)", () => {
  const load = async () =>
    (await import("./remotion-shot-plan-builder")).storyboardFilmDurationUs;
  const videoShot = (): StoryboardItem => {
    const item = storyboard(0);
    item.duration = 2;
    item.mediaRef = { kind: "video", path: "project-file://project-a/shots/0.mp4", contentSha256: HASH_A };
    item.h3DurationUs = 5_166_666;
    return item;
  };

  it("导出存在", async () => {
    expect(await load()).toBeTypeOf("function");
  });

  it("视频镜带有效片长按片长——片长短于计划秒数也按片长", async () => {
    const fn = await load();
    expect(fn(videoShot())).toBe(5_166_666);
    expect(fn({ ...videoShot(), h3DurationUs: 900_000 })).toBe(900_000);
  });

  it("片长缺失或非法时回落有效时长(含音频尾部)", async () => {
    const fn = await load();
    for (const bad of [undefined, 0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const item = videoShot();
      item.h3DurationUs = bad;
      expect(fn(item)).toBe(2_000_000);
    }
    const item = videoShot();
    item.h3DurationUs = 0;
    // 旁白 2.5 秒 + 0.4 秒尾 = 2.9 秒,压过计划 2 秒
    item.shotAudioBindings = [await makeShotAudioBindingV2({ role: "voice", shotId: "shot-film-voice", durationUs: 2_500_000 })];
    expect(fn(item)).toBe(2_900_000);
  });

  it("图片镜与无素材镜即使带着片长字段也按有效时长", async () => {
    const fn = await load();
    const image = videoShot();
    image.mediaRef = { kind: "image", path: "project-file://project-a/shots/0.png", contentSha256: HASH_A };
    expect(fn(image)).toBe(2_000_000);
    const bare = videoShot();
    bare.mediaRef = undefined;
    expect(fn(bare)).toBe(2_000_000);
  });

  // ── 1226:视频镜的外挂音频端点顶过片长——与排轨同取较长者(镜 4:配音 14.96 秒对片长 14.407 秒) ──
  it("外挂音频端点顶过片长时取端点", async () => {
    const fn = await load();
    const item = videoShot();
    item.h3DurationUs = 14_407_000;
    item.audioMix = "mixed";
    item.shotAudioBindings = [await makeShotAudioBindingV2({ role: "voice", shotId: "shot-film-overhang", durationUs: 14_960_000 })];
    expect(fn(item)).toBe(14_960_000);
  });

  it("端点按「起点+时长」算,不只看时长", async () => {
    const fn = await load();
    const item = videoShot();
    item.audioMix = "mixed";
    item.shotAudioBindings = [await makeShotAudioBindingV2({ role: "sfx", shotId: "shot-film-offset", shotStartUs: 10_000_000, durationUs: 5_000_000 })];
    expect(fn(item)).toBe(15_000_000);
  });

  it("回归锁:片长不短于外挂音频端点时仍按片长(不加 400ms 尾)", async () => {
    const fn = await load();
    const item = videoShot();
    item.audioMix = "mixed";
    item.shotAudioBindings = [await makeShotAudioBindingV2({ role: "voice", shotId: "shot-film-short", durationUs: 4_000_000 })];
    expect(fn(item)).toBe(5_166_666);
  });

  it("进入合成的 binding 与排轨同式:h3-baked 镜的外挂 voice 不计,显式无有词声镜的非 voice 音效计", async () => {
    const fn = await load();
    const baked = videoShot();
    baked.audioMix = "h3-baked";
    baked.shotAudioBindings = [await makeShotAudioBindingV2({ role: "voice", shotId: "shot-film-baked-voice", durationUs: 14_960_000 })];
    // 台词烧在片内:legacy(无 speechMode)与 spoken 两档外挂全滤,残留 voice 不计
    expect(fn(baked)).toBe(5_166_666);
    expect(fn({ ...baked, speechMode: "spoken" })).toBe(5_166_666);
    // 显式无有词声:非 voice 音效进合成,长过片长时取端点;残留 voice 照旧不计
    const silentBaked = { ...baked, speechMode: "none" as const };
    silentBaked.shotAudioBindings = [
      ...baked.shotAudioBindings!,
      await makeShotAudioBindingV2({ role: "sfx", shotId: "shot-film-baked-sfx", durationUs: 6_000_000 }),
    ];
    expect(fn(silentBaked)).toBe(6_000_000);
  });

  it("与成片排轨同源:建出的计划过投影,帧数=按本函数的时长折算的帧数", async () => {
    const fn = await load();
    const video = videoShot();
    // 5_010_000µs × 30 = 150.3 帧:向上取整 151、四舍五入 150——排轨若改成四舍五入,这条会红(5_166_666 那条分不出)
    const oddVideo = storyboard(1);
    oddVideo.mediaRef = { kind: "video", path: "project-file://project-a/shots/1.mp4", contentSha256: HASH_A };
    oddVideo.h3DurationUs = 5_010_000;
    const image = storyboard(2);
    image.duration = 3;
    // 1226 镜 4 真实数字:旁白 14.96 秒顶过片长 14.407 秒——两处同折 449 帧(14.96×30=448.8,向上取整与四舍五入同值)
    const overhang = storyboard(3);
    overhang.mediaRef = { kind: "video", path: "project-file://project-a/shots/3.mp4", contentSha256: HASH_A };
    overhang.audioMix = "mixed";
    overhang.h3DurationUs = 14_407_000;
    const overhangVoice = await makeShotAudioBindingV2({
      shotId: overhang.id,
      durationUs: 14_960_000,
      sourceStartUs: 0,
      sourceDurationUs: 14_960_000,
      fadeInUs: 0,
      fadeOutUs: 0,
      envelope: [{ timeUs: 0, gain: 1 }],
    });
    overhang.shotAudioBindings = [overhangVoice];
    overhang.audioRef = {
      kind: "audio",
      path: `project-file://project-a/${overhangVoice.source.relativePath}`,
      contentSha256: overhangVoice.source.contentSha256,
    };
    overhang.ttsJob = {
      schemaVersion: 1,
      projectId: "project-a",
      chapterId: "chapter-001",
      shotId: overhang.id,
      shotRevision: 1,
      inputFingerprint: overhangVoice.ttsInputFingerprint!,
      status: "completed",
      attempt: 1,
      createdAt: 100,
      updatedAt: 200,
    };
    // h3-baked + 显式无有词声:只有非 voice 音效进合成,音效 6 秒长过片长 5.166666 秒 → 两处同折 180 帧
    const silentBaked = storyboard(4);
    silentBaked.mediaRef = { kind: "video", path: "project-file://project-a/shots/4.mp4", contentSha256: HASH_A };
    silentBaked.speechMode = "none";
    silentBaked.lines = "无有词声";
    silentBaked.audioMix = "h3-baked";
    silentBaked.h3DurationUs = 5_166_666;
    silentBaked.shotAudioBindings = [await makeShotAudioBindingV2({
      role: "sfx",
      shotId: silentBaked.id,
      durationUs: 6_000_000,
      sourceStartUs: 0,
      sourceDurationUs: 6_000_000,
    })];
    const items = [video, oddVideo, image, overhang, silentBaked];
    const built = await buildRemotionShotPlans(buildInput(items));
    expect(built.success).toBe(true);
    if (!built.success) return;
    // 排轨只认 127.0.0.1 的能力地址(与 shot-plan.test 同款)
    const capabilityUrl = () => "http://127.0.0.1:43123/" + "a".repeat(64) + "/media";
    const expectByProjection = items.map((item) => {
      const durationUs = fn(item);
      return item.mediaRef?.kind === "video"
        ? Math.max(1, Math.ceil((durationUs / 1_000_000) * 30))
        : clipDurationInFrames(durationUs, 30);
    });
    const projected = items.map((_, index) => {
      const plan = built.plans[index];
      if (!plan) throw new Error("计划缺失");
      const props = projectStoryboardShotCompositionProps(plan, capabilityUrl);
      if (!props.success) throw new Error(props.issues.map((issue) => issue.message).join("；"));
      return props.value.durationInFrames;
    });
    // 视频镜 5_166_666µs → 155 帧、5_010_000µs → 151 帧(片长,向上取整),图片镜 3 秒 → 90 帧:排轨与本函数逐镜一致
    // 外挂音频顶过片长的两镜:片长 155 → 180、433 → 449,排轨与本函数同样一致
    expect(projected).toEqual([155, 151, 90, 449, 180]);
    expect(projected).toEqual(expectByProjection);
  });
});
