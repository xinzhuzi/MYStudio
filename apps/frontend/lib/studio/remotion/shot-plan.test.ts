import { describe, expect, it, vi } from "vitest";
import type { StoryboardItem } from "@/types/studio";
import {
  makeChapterManifestV2,
  makeShotAudioBindingV2,
  TEST_SHA_A,
  TEST_SHA_B,
  TEST_SHA_C,
} from "./remotion-workspace-test-fixtures";
import { createRemotionAudioBindingFingerprint } from "./remotion-audio-fingerprint";
import {
  compileRemotionShotPlan,
  H3_MIX_VOLUME,
  projectStoryboardShotCompositionProps,
  validateRemotionShotHumanApproval,
  validateRemotionShotPlan,
} from "./shot-plan";
import {
  storyboardShotSemanticsFingerprint,
  visualContinuityFingerprint,
} from "../visual-continuity";

const MEDIA_URL = "http://127.0.0.1:43123/" + "a".repeat(64) + "/media";
const DEPTH_URL = "http://127.0.0.1:43123/" + "b".repeat(64) + "/depth.png";

describe("Remotion shot plan compiler", () => {
  it("persists and validates an explicit no-speech image plan without voice or subtitles", async () => {
    const planInput = await silentInput();
    const result = await compileRemotionShotPlan(planInput);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.value).toMatchObject({ speechMode: "none", shot: { durationUs: 2_000_000, audioBindings: [] } });
    expect(await validateRemotionShotPlan(result.value)).toMatchObject({ success: true });
    const props = projectStoryboardShotCompositionProps(result.value, () => MEDIA_URL);
    expect(props).toMatchObject({ success: true, value: { durationInFrames: 60, audioClips: [], subtitles: [] } });
  });
  it.each(["lines", "audioRef", "voiceProfileId", "voiceBinding", "subtitleText"] as const)("rejects none + %s before the H3-baked exemption", async (field) => {
    const planInput = await silentInput();
    planInput.storyboard.mediaRef = { kind: "video", path: "videos/shot-001.mp4", contentSha256: TEST_SHA_A };
    planInput.storyboard.audioMix = "h3-baked";
    if (field === "lines") planInput.storyboard.lines = "旁白：风起。";
    if (field === "audioRef") planInput.storyboard.audioRef = (await input()).storyboard.audioRef;
    if (field === "voiceProfileId") planInput.storyboard.voiceProfileId = "old-profile";
    if (field === "voiceBinding") planInput.shot.audioBindings = (await input()).shot.audioBindings;
    if (field === "subtitleText") planInput.shot.subtitleText = "无有词声";
    const result = await compileRemotionShotPlan(planInput);
    expect(result).toMatchObject({ success: false, issues: expect.arrayContaining([expect.objectContaining({ code: "speech.invalid" })]) });
  });
  it.each(["mute", null, 0])("rejects invalid mode %s at compiler, persisted validator and capability projection", async (speechMode) => {
    const planInput = await input();
    const legacy = await compileRemotionShotPlan(planInput);
    expect(legacy.success).toBe(true);
    if (!legacy.success) return;
    planInput.storyboard.speechMode = speechMode as StoryboardItem["speechMode"];
    expect(await compileRemotionShotPlan(planInput)).toMatchObject({ success: false });
    const forged = { ...legacy.value, speechMode } as typeof legacy.value;
    expect(await validateRemotionShotPlan(forged)).toMatchObject({ success: false, issues: expect.arrayContaining([expect.objectContaining({ code: "speech.invalid" })]) });
    const resolve = vi.fn(() => MEDIA_URL);
    expect(projectStoryboardShotCompositionProps(forged, resolve)).toMatchObject({ success: false });
    expect(resolve).not.toHaveBeenCalled();
  });
  it.each(["voice", "subtitle"] as const)("rejects persisted none + %s before capability resolution", async (conflict) => {
    const result = await compileRemotionShotPlan(await silentInput());
    expect(result.success).toBe(true);
    if (!result.success) return;
    if (conflict === "voice") result.value.shot.audioBindings = (await input()).shot.audioBindings;
    else result.value.shot.subtitleText = "残留字幕";
    expect(await validateRemotionShotPlan(result.value)).toMatchObject({ success: false, issues: expect.arrayContaining([expect.objectContaining({ code: "speech.invalid" })]) });
    const resolve = vi.fn(() => MEDIA_URL);
    expect(projectStoryboardShotCompositionProps(result.value, resolve)).toMatchObject({ success: false });
    expect(resolve).not.toHaveBeenCalled();
  });
  it.each([
    ["h3-baked", false, 1], ["mixed", false, H3_MIX_VOLUME], ["tts-stack", true, 1],
  ] as const)("preserves no-speech SFX and existing video mix %s", async (audioMix, muted, volume) => {
    const planInput = await silentInput();
    planInput.storyboard.mediaRef = { kind: "video", path: "videos/shot-001.mp4", contentSha256: TEST_SHA_A };
    planInput.storyboard.audioMix = audioMix;
    planInput.storyboard.h3DurationUs = 5_166_666;
    planInput.shot.audioBindings = [await makeShotAudioBindingV2({ role: "sfx", shotId: planInput.shot.shotId, shotRevision: planInput.shot.revision })];
    const result = await compileRemotionShotPlan(planInput);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(await validateRemotionShotPlan(result.value)).toMatchObject({ success: true });
    const props = projectStoryboardShotCompositionProps(result.value, () => MEDIA_URL);
    expect(props).toMatchObject({ success: true, value: {
      durationInFrames: 155, visualClips: [{ muted, volume }],
      audioClips: [{ kind: "sfx" }], subtitles: [],
    } });
  });
  it("hashes legacy, spoken and none separately without emitting an undefined mode", async () => {
    const hashes: string[] = [];
    for (const speechMode of [undefined, "spoken", "none"] as const) {
      const planInput = await silentInput();
      planInput.storyboard.lines = "";
      if (speechMode === undefined) delete planInput.storyboard.speechMode;
      else planInput.storyboard.speechMode = speechMode;
      const result = await compileRemotionShotPlan(planInput);
      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(await validateRemotionShotPlan(result.value)).toMatchObject({ success: true });
      if (speechMode === undefined) expect(result.value).not.toHaveProperty("speechMode");
      hashes.push(result.value.inputHash);
    }
    expect(new Set(hashes).size).toBe(3);
  });
  it("compiles image and video shots without hard-coded shot counts", async () => {
    const image = await compileRemotionShotPlan(await input());
    expect(image.success).toBe(true);
    if (!image.success) return;
    expect(image.value.visualKind).toBe("image");

    const videoInput = await input();
    videoInput.storyboard.mediaRef = { kind: "video", path: "videos/shot-001.mp4", contentSha256: TEST_SHA_A };
    const video = await compileRemotionShotPlan(videoInput);
    expect(video.success).toBe(true);
    if (!video.success) return;
    expect(video.value.visualKind).toBe("video");
  });

  it.each([
    ["h3-baked", false, 1, 0],
    ["tts-stack", true, 1, 1],
    ["mixed", false, 0.35, 1],
  ] as const)("projects video audio mix %s without the keyframe timeline", async (audioMix, muted, volume, audioClipCount) => {
    const planInput = await input();
    planInput.storyboard.mediaRef = { kind: "video", path: "videos/shot-001.mp4", contentSha256: TEST_SHA_A };
    planInput.storyboard.audioMix = audioMix;
    planInput.storyboard.h3DurationUs = 5_166_666;
    planInput.shot.keyframes = [{
      frameId: "frame-001",
      inUs: 0,
      source: { ...planInput.shot.visualSource, relativePath: "images/keyframe-001.png" },
    }];

    const compiled = await compileRemotionShotPlan(planInput);
    expect(compiled.success).toBe(true);
    if (!compiled.success) return;
    const projected = projectStoryboardShotCompositionProps(compiled.value, () => MEDIA_URL);
    expect(projected.success).toBe(true);
    if (!projected.success) return;
    expect(projected.value.visualClips).toHaveLength(1);
    expect(projected.value.visualClips[0]).toMatchObject({
      src: MEDIA_URL,
      from: 0,
      durationInFrames: 155,
      muted,
      volume,
    });
    expect(projected.value.visualClips[0]?.panZoom).toBeUndefined();
    expect(projected.value.audioClips).toHaveLength(audioClipCount);
  });

  it("keeps persisted cinematic inputs and projects them only with a depth capability", async () => {
    const planInput = await input();
    (planInput.storyboard as StoryboardItem & { cinematic?: unknown }).cinematic = {
      preset: "cinematic-parallax-lr",
      parallaxStrength: 0.35,
      dofAperture: 2.8,
    };
    const compiled = await compileRemotionShotPlan(planInput);
    expect(compiled.success).toBe(true);
    if (!compiled.success) return;
    expect(compiled.value.cinematic).toEqual({
      preset: "cinematic-parallax-lr",
      parallaxStrength: 0.35,
      dofAperture: 2.8,
    });

    const projected = projectStoryboardShotCompositionProps(compiled.value, () => MEDIA_URL, DEPTH_URL);
    expect(projected.success).toBe(true);
    if (!projected.success) return;
    expect(projected.value.visualClips[0]?.cinematic).toMatchObject({
      preset: "cinematic-parallax-lr",
      depthMapSrc: DEPTH_URL,
      cameraDistance: 5,
      dofFocusDistance: 5,
      dofAperture: 2.8,
      parallaxStrength: 0.35,
      vignetteDarkness: 0.2,
    });
  });

  it("fails closed on malformed cinematic settings and depth capabilities", async () => {
    const malformed = await input();
    (malformed.storyboard as StoryboardItem & { cinematic?: unknown }).cinematic = {
      preset: "cinematic-unknown",
      parallaxStrength: 1.1,
      dofAperture: -1,
    };
    const compileResult = await compileRemotionShotPlan(malformed);
    expectIssue(compileResult, "$.storyboard.cinematic.preset");
    expectIssue(compileResult, "$.storyboard.cinematic.parallaxStrength");
    expectIssue(compileResult, "$.storyboard.cinematic.dofAperture");

    const valid = await input();
    (valid.storyboard as StoryboardItem & { cinematic?: unknown }).cinematic = {
      preset: "cinematic-dolly-in",
      parallaxStrength: 0.5,
      dofAperture: 1,
    };
    const compiled = await compileRemotionShotPlan(valid);
    expect(compiled.success).toBe(true);
    if (!compiled.success) return;
    const projected = projectStoryboardShotCompositionProps(compiled.value, () => MEDIA_URL, "file:///tmp/depth.png");
    expectIssue(projected, "$.shot.cinematic.depthMapSrc");
  });

  it("projects only shot-scoped audio into capability-only Composition props", async () => {
    const compiled = await compileRemotionShotPlan(await input());
    expect(compiled.success).toBe(true);
    if (!compiled.success) return;
    const projected = projectStoryboardShotCompositionProps(compiled.value, () => MEDIA_URL);
    expect(projected.success).toBe(true);
    if (!projected.success) return;
    expect(projected.value.target).toBe("shot");
    expect(projected.value.shotId).toBe(compiled.value.shot.shotId);
    expect(projected.value.visualClips[0]?.src).toBe(MEDIA_URL);
    expect(projected.value.audioClips).toHaveLength(1);
    expect(projected.value.audioClips[0]?.renderScope).toBe("shot");
    expect(projected.value.audioClips[0]?.src).toBe(MEDIA_URL);
    expect(projected.value.audioClips[0]).toMatchObject({
      kind: "voice",
      trimStartFrames: 3,
      durationInFrames: 45,
      volume: 1,
      fade: { fadeInFrames: 1, fadeOutFrames: 1 },
      envelope: [
        { frame: 0, gain: 1 },
        { frame: 45, gain: 0.9 },
      ],
    });
  });

  it.each(["bgm", "ambience"] as const)("rejects %s as shot-scoped audio", async (role) => {
    const planInput = await input();
    const shotAudio = planInput.shot.audioBindings[0]!;
    const invalid = shotAudio as unknown as { role: string; bindingFingerprint: string };
    invalid.role = role;
    invalid.bindingFingerprint = await createRemotionAudioBindingFingerprint(
      shotAudio as never,
    );
    expectIssue(await compileRemotionShotPlan(planInput), "$.shots[0].audioBindings[0].role");
  });

  it("rejects missing visual material, required dialogue audio, and invalid duration", async () => {
    const missingVisual = await input();
    missingVisual.storyboard.mediaRef = undefined;
    expectIssue(await compileRemotionShotPlan(missingVisual), "$.storyboard.mediaRef");

    const missingAudio = await input();
    missingAudio.storyboard.lines = "需要口播";
    missingAudio.shot.audioBindings = missingAudio.shot.audioBindings.filter(
      (binding) => binding.renderScope !== "shot" || binding.role !== "voice",
    );
    expectIssue(await compileRemotionShotPlan(missingAudio), "$.shot.audioBindings");

    const invalidDuration = await input();
    invalidDuration.shot.durationUs = 0;
    expectIssue(await compileRemotionShotPlan(invalidDuration), "$.shots[0].durationUs");
  });

  it("rejects stale continuity and cross-project media references", async () => {
    const stale = await input();
    stale.storyboard.stale = true;
    stale.storyboard.staleReason = "上游图像已替换";
    expectIssue(await compileRemotionShotPlan(stale), "$.storyboard.stale");

    const missingContinuity = await input();
    missingContinuity.storyboard.continuityState = undefined;
    expectIssue(await compileRemotionShotPlan(missingContinuity), "$.storyboard.continuityState");

    const staleContinuity = await input();
    staleContinuity.storyboard.prompt = "已变更的视觉输入";
    expectIssue(await compileRemotionShotPlan(staleContinuity), "$.storyboard.continuityState");

    const crossProject = await input();
    crossProject.shot.visualSource.projectId = "project-b";
    expectIssue(await compileRemotionShotPlan(crossProject), "$.shots[0].visualSource.projectId");
  });

  it("keeps the input hash stable for equivalent key order and unrelated chapter revisions", async () => {
    const first = await compileRemotionShotPlan(await input());
    const secondInput = await input();
    const transform = secondInput.shot.transform;
    secondInput.shot.transform = {
      opacity: transform.opacity,
      rotation: transform.rotation,
      scaleY: transform.scaleY,
      scaleX: transform.scaleX,
      y: transform.y,
      x: transform.x,
    };
    secondInput.chapterRevision += 1;
    secondInput.sourceSnapshotHash = TEST_SHA_C;
    const second = await compileRemotionShotPlan(secondInput);
    expect(first.success && second.success).toBe(true);
    if (!first.success || !second.success) return;
    expect(first.value.inputHash).toBe(second.value.inputHash);
  });

  it("changes the input hash for shot audio fields while ignoring chapter shared audio", async () => {
    const baselineInput = await input();
    const baseline = await compileRemotionShotPlan(baselineInput);
    expect(baseline.success).toBe(true);
    if (!baseline.success) return;

    const motionChanged = await input();
    motionChanged.shot.motion = { ...motionChanged.shot.motion, toScale: 1.12 };
    const motion = await compileRemotionShotPlan(motionChanged);
    expect(motion.success).toBe(true);
    if (!motion.success) return;
    expect(motion.value.inputHash).not.toBe(baseline.value.inputHash);

    const audioChanged = await input();
    audioChanged.shot.audioBindings[0]!.volume = 0.75;
    audioChanged.shot.audioBindings[0]!.bindingFingerprint = await createRemotionAudioBindingFingerprint(
      audioChanged.shot.audioBindings[0]!,
    );
    const audio = await compileRemotionShotPlan(audioChanged);
    expect(audio.success).toBe(true);
    if (!audio.success) return;
    expect(audio.value.inputHash).not.toBe(baseline.value.inputHash);

    const legacySharedInput = {
      ...await input(),
      sharedAudioTracks: [{ trackId: "legacy-chapter-bgm", role: "bgm" }],
    };
    const legacyShared = await compileRemotionShotPlan(legacySharedInput);
    expect(legacyShared.success).toBe(true);
    if (!legacyShared.success) return;
    expect(legacyShared.value.inputHash).toBe(baseline.value.inputHash);
  });

  it("rejects storyboard identity, state, and stale source fingerprints", async () => {
    const wrongIndex = await input();
    wrongIndex.storyboard.index = 1;
    expectIssue(await compileRemotionShotPlan(wrongIndex), "$.storyboard.index");

    const notReady = await input();
    notReady.storyboard.state = "rendering";
    expectIssue(await compileRemotionShotPlan(notReady), "$.storyboard.state");

    const missingFingerprint = await input();
    missingFingerprint.storyboard.mediaRef!.contentSha256 = undefined;
    expectIssue(await compileRemotionShotPlan(missingFingerprint), "$.storyboard.mediaRef.contentSha256");

    const staleFingerprint = await input();
    staleFingerprint.storyboard.mediaRef!.contentSha256 = TEST_SHA_B;
    expectIssue(await compileRemotionShotPlan(staleFingerprint), "$.storyboard.mediaRef.contentSha256");
  });

  it("requires current dialogue audio to match a shot-scoped voice binding", async () => {
    const validDialogue = await input();
    validDialogue.storyboard.lines = "需要口播";
    expect((await compileRemotionShotPlan(validDialogue)).success).toBe(true);

    const staleDialogue = await input();
    staleDialogue.storyboard.lines = "需要口播";
    staleDialogue.storyboard.audioRef = {
      kind: "audio",
      path: "audio/old-shot-001.wav",
      contentSha256: TEST_SHA_C,
    };
    expectIssue(await compileRemotionShotPlan(staleDialogue), "$.storyboard.audioRef.contentSha256");
  });

  it("F3(1115):h3-baked 纯对白 video 镜无 voice binding 可编译;残量 audioRef/ttsJob 无视", async () => {
    const h3 = await input();
    h3.storyboard.mediaRef = { kind: "video", path: "videos/shot-001.mp4", contentSha256: TEST_SHA_A };
    h3.storyboard.audioMix = "h3-baked";
    h3.storyboard.lines = "需要口播";
    h3.storyboard.shotAudioBindings = [];
    h3.shot.audioBindings = [];
    delete h3.storyboard.audioRef;
    delete h3.storyboard.ttsJob;
    const compiled = await compileRemotionShotPlan(h3);
    expect(compiled.success).toBe(true);
    if (!compiled.success) return;
    expect(compiled.value.visualKind).toBe("video");
    expect(compiled.value.audioMix).toBe("h3-baked");

    // 残量形态:旧 audioRef/旧 revision ttsJob/旧 voice binding 全留在原地,
    // h3-baked 豁免谓词无视(分镜真源硬边界:残量不由 store 写清除)
    const residual = await input();
    residual.storyboard.mediaRef = { kind: "video", path: "videos/shot-001.mp4", contentSha256: TEST_SHA_A };
    residual.storyboard.audioMix = "h3-baked";
    residual.storyboard.lines = "需要口播";
    residual.storyboard.audioRef = {
      kind: "audio",
      path: "audio/old-shot-001.wav",
      contentSha256: TEST_SHA_C,
    };
    residual.storyboard.ttsJob = { ...residual.storyboard.ttsJob!, shotRevision: 99 };
    expect((await compileRemotionShotPlan(residual)).success).toBe(true);
  });

  it("F3(1115):台词须有 voice 的门对 tts-stack/mixed/静图零变(豁免仅限 h3-baked)", async () => {
    for (const audioMix of ["tts-stack", "mixed"] as const) {
      const blocked = await input();
      blocked.storyboard.mediaRef = { kind: "video", path: "videos/shot-001.mp4", contentSha256: TEST_SHA_A };
      blocked.storyboard.audioMix = audioMix;
      blocked.storyboard.lines = "需要口播";
      blocked.storyboard.shotAudioBindings = [];
      blocked.shot.audioBindings = [];
      delete blocked.storyboard.audioRef;
      delete blocked.storyboard.ttsJob;
      expectIssue(await compileRemotionShotPlan(blocked), "$.shot.audioBindings");
    }
    const imageBlocked = await input();
    imageBlocked.storyboard.lines = "需要口播";
    imageBlocked.storyboard.shotAudioBindings = [];
    imageBlocked.shot.audioBindings = [];
    delete imageBlocked.storyboard.audioRef;
    delete imageBlocked.storyboard.ttsJob;
    expectIssue(await compileRemotionShotPlan(imageBlocked), "$.shot.audioBindings");
  });

  it("runtime-validates persisted plans and their canonical hash", async () => {
    const compiled = await compileRemotionShotPlan(await input());
    expect(compiled.success).toBe(true);
    if (!compiled.success) return;
    expect((await validateRemotionShotPlan(structuredClone(compiled.value))).success).toBe(true);

    const tampered = structuredClone(compiled.value);
    tampered.inputHash = TEST_SHA_C;
    expectIssue(await validateRemotionShotPlan(tampered), "$.inputHash");

    const wrongTarget = { ...structuredClone(compiled.value), target: "chapter" };
    expectIssue(await validateRemotionShotPlan(wrongTarget), "$.target");

    const legacyShared = { ...structuredClone(compiled.value), sharedAudioTracks: [] };
    expectIssue(await validateRemotionShotPlan(legacyShared), "$.sharedAudioTracks");

    const cinematicInput = await input();
    (cinematicInput.storyboard as StoryboardItem & { cinematic?: unknown }).cinematic = {
      preset: "cinematic-parallax-lr",
      parallaxStrength: 0.35,
      dofAperture: 2.8,
    };
    const cinematic = await compileRemotionShotPlan(cinematicInput);
    expect(cinematic.success).toBe(true);
    if (!cinematic.success) return;
    expect((await validateRemotionShotPlan(structuredClone(cinematic.value))).success).toBe(true);

    const tamperedCinematic = structuredClone(cinematic.value);
    tamperedCinematic.cinematic!.parallaxStrength = 0.8;
    expectIssue(await validateRemotionShotPlan(tamperedCinematic), "$.inputHash");
  });

  it("fails closed on malformed persisted shot audio structure", async () => {
    const malformed = {
      schemaVersion: 1,
      target: "shot",
      projectId: "project-a",
      chapterId: "chapter-001",
      chapterRevision: 1,
      sourceSnapshotHash: TEST_SHA_A,
      renderSettings: (await input()).renderSettings,
      visualKind: "image",
      shot: null,
      inputHash: TEST_SHA_A,
    };
    await expect(validateRemotionShotPlan(malformed)).resolves.toMatchObject({
      success: false,
    });

    const valid = await compileRemotionShotPlan(await input());
    expect(valid.success).toBe(true);
    if (!valid.success) return;
    const malformedAudio = {
      ...structuredClone(valid.value),
      shot: { ...structuredClone(valid.value.shot), audioBindings: "not-an-array" },
    };
    await expect(validateRemotionShotPlan(malformedAudio)).resolves.toMatchObject({
      success: false,
    });
  });

  it("reports the original binding index when shot audio capability resolution fails", async () => {
    const planInput = await input();
    const compiled = await compileRemotionShotPlan(planInput);
    expect(compiled.success).toBe(true);
    if (!compiled.success) return;
    const projected = projectStoryboardShotCompositionProps(compiled.value, (reference) => {
      if (reference.relativePath.includes("/audio/") || reference.relativePath.startsWith("remotion/audio/")) {
        throw new Error("audio capability unavailable");
      }
      return MEDIA_URL;
    });
    expectIssue(projected, "$.shot.audioBindings[0].source");
  });

  it("requires current-revision human approval when the first chapter policy is enabled", async () => {
    const result = await compileRemotionShotPlan({ ...await input(), requireHumanApproval: true });
    expectIssue(result, "$.storyboard.visualReview");
  });

  // ── 1201 R7:张嘴+旁白同镜(mixed 档+存盘政策 full)片内台词不被压低 ──
  describe("dialogueBaked(1201 混音计划)", () => {
    async function videoPlanInput(
      audioMix: "h3-baked" | "tts-stack" | "mixed",
      h3AudioPolicy?: "full" | "ambient",
    ) {
      const planInput = await input();
      planInput.storyboard.mediaRef = { kind: "video", path: "videos/shot-001.mp4", contentSha256: TEST_SHA_A };
      planInput.storyboard.audioMix = audioMix;
      planInput.storyboard.h3DurationUs = 5_166_666;
      if (h3AudioPolicy) planInput.storyboard.h3AudioPolicy = h3AudioPolicy;
      return planInput;
    }

    it("mixed+full→投影视频音量 1、muted:false、voice 音频夹在场", async () => {
      const compiled = await compileRemotionShotPlan(await videoPlanInput("mixed", "full"));
      expect(compiled.success).toBe(true);
      if (!compiled.success) return;
      const projected = projectStoryboardShotCompositionProps(compiled.value, () => MEDIA_URL);
      expect(projected.success).toBe(true);
      if (!projected.success) return;
      expect(projected.value.visualClips[0]).toMatchObject({ muted: false, volume: 1 });
      expect(projected.value.audioClips.some((clip) => clip.kind === "voice")).toBe(true);
    });

    it("mixed+ambient→音量 H3_MIX_VOLUME(现状不变)", async () => {
      const compiled = await compileRemotionShotPlan(await videoPlanInput("mixed", "ambient"));
      expect(compiled.success).toBe(true);
      if (!compiled.success) return;
      const projected = projectStoryboardShotCompositionProps(compiled.value, () => MEDIA_URL);
      expect(projected.success).toBe(true);
      if (!projected.success) return;
      expect(projected.value.visualClips[0]).toMatchObject({ muted: false, volume: H3_MIX_VOLUME });
    });

    it("compileRemotionShotPlan 仅在 video+full 写 dialogueBaked:true(否则不写键)", async () => {
      const videoFull = await compileRemotionShotPlan(await videoPlanInput("mixed", "full"));
      expect(videoFull.success && videoFull.value.dialogueBaked).toBe(true);
      const videoAmbient = await compileRemotionShotPlan(await videoPlanInput("mixed", "ambient"));
      expect(videoAmbient.success && "dialogueBaked" in videoAmbient.value).toBe(false);
      const imageFull = await input();
      imageFull.storyboard.h3AudioPolicy = "full"; // 静图:visualKind!=="video" 不写键
      const imageFullResult = await compileRemotionShotPlan(imageFull);
      expect(imageFullResult.success && "dialogueBaked" in imageFullResult.value).toBe(false);
      const videoNoPolicy = await compileRemotionShotPlan(await videoPlanInput("mixed"));
      expect(videoNoPolicy.success && "dialogueBaked" in videoNoPolicy.value).toBe(false);
    });

    it("校验接受 dialogueBaked 为布尔或 undefined,非布尔拒;true 计划哈希重算一致", async () => {
      const bakedPlan = await compileRemotionShotPlan(await videoPlanInput("mixed", "full"));
      expect(bakedPlan.success).toBe(true);
      if (!bakedPlan.success) return;
      expect((await validateRemotionShotPlan(structuredClone(bakedPlan.value))).success).toBe(true);

      const plainPlan = await compileRemotionShotPlan(await videoPlanInput("mixed", "ambient"));
      expect(plainPlan.success).toBe(true);
      if (!plainPlan.success) return;
      // false=布尔,合法;该形态哈希输入不含该键,与无键计划一致
      const falsePlan = { ...structuredClone(plainPlan.value), dialogueBaked: false };
      expect((await validateRemotionShotPlan(falsePlan)).success).toBe(true);
      // 非布尔=拒
      expectIssue(await validateRemotionShotPlan({ ...structuredClone(plainPlan.value), dialogueBaked: "yes" }), "$.dialogueBaked");
    });
  });

  // ── 1226:视频镜的外挂音频顶过片长——合成时长取两者较长者,台词一帧不裁 ──
  describe("视频镜外挂音频顶过片长(1226)", () => {
    /** 按 TTS 运行器 createStoryboardVoiceBinding 的形态造旁白:shotStartUs 0、durationUs=实测全长。 */
    async function overhangInput(options: { h3DurationUs?: number; voiceDurationUs?: number; shotDurationUs?: number }) {
      const planInput = await input();
      const voiceDurationUs = options.voiceDurationUs ?? 14_960_000;
      const voice = await makeShotAudioBindingV2({
        shotId: planInput.shot.shotId,
        shotRevision: planInput.shot.revision,
        durationUs: voiceDurationUs,
        sourceStartUs: 0,
        sourceDurationUs: voiceDurationUs,
        shotStartUs: 0,
        volume: 1,
        fadeInUs: 0,
        fadeOutUs: 0,
        envelope: [{ timeUs: 0, gain: 1 }],
      });
      planInput.storyboard.mediaRef = { kind: "video", path: "videos/shot-001.mp4", contentSha256: TEST_SHA_A };
      planInput.storyboard.audioMix = "mixed";
      if (options.h3DurationUs !== undefined) planInput.storyboard.h3DurationUs = options.h3DurationUs;
      planInput.storyboard.shotAudioBindings = [structuredClone(voice)];
      planInput.shot.audioBindings = [voice];
      // 建清单器给的镜长(旁白端点 + 400ms 尾):入队前的校验以它为上限,所以这类镜能入队
      planInput.shot.durationUs = options.shotDurationUs ?? voiceDurationUs + 400_000;
      return planInput;
    }

    it("旁白顶过片长(镜 4 真实数字):合成 449 帧,视觉片段铺满,旁白一帧不裁", async () => {
      const compiled = await compileRemotionShotPlan(await overhangInput({ h3DurationUs: 14_407_000, shotDurationUs: 15_360_000 }));
      expect(compiled.success).toBe(true);
      if (!compiled.success) return;
      expect(compiled.value.shot.durationUs).toBe(15_360_000);
      expect(await validateRemotionShotPlan(structuredClone(compiled.value))).toMatchObject({ success: true });
      const projected = projectStoryboardShotCompositionProps(compiled.value, () => MEDIA_URL);
      // 片长 14.407 秒 → 433 帧(向上取整);旁白 14.96 秒 → 449 帧(四舍五入):合成取较大者
      expect(projected).toMatchObject({ success: true, value: {
        durationInFrames: 449,
        visualClips: [{ kind: "video", from: 0, durationInFrames: 449, muted: false, volume: H3_MIX_VOLUME }],
        audioClips: [{ kind: "voice", from: 0, durationInFrames: 449 }],
        subtitles: [{ from: 0, durationInFrames: 449 }],
      } });
    });

    it("回归锁:旁白短于片长的视频镜仍按片长(镜 19:15.107 秒 → 454 帧)", async () => {
      const compiled = await compileRemotionShotPlan(await overhangInput({
        h3DurationUs: 15_107_000, voiceDurationUs: 13_152_000, shotDurationUs: 15_000_000,
      }));
      expect(compiled.success).toBe(true);
      if (!compiled.success) return;
      const projected = projectStoryboardShotCompositionProps(compiled.value, () => MEDIA_URL);
      expect(projected).toMatchObject({ success: true, value: {
        durationInFrames: 454,
        visualClips: [{ kind: "video", from: 0, durationInFrames: 454 }],
        audioClips: [{ kind: "voice", from: 0, durationInFrames: 395 }],
      } });
    });

    it("回归锁:同一组数字的图片镜与没有片长的视频镜都按镜长 461 帧", async () => {
      const noLength = await compileRemotionShotPlan(await overhangInput({ shotDurationUs: 15_360_000 }));
      expect(noLength.success).toBe(true);
      if (!noLength.success) return;
      expect(projectStoryboardShotCompositionProps(noLength.value, () => MEDIA_URL)).toMatchObject({ success: true, value: {
        durationInFrames: 461,
        visualClips: [{ kind: "video", from: 0, durationInFrames: 461, muted: false, volume: H3_MIX_VOLUME }],
        audioClips: [{ kind: "voice", from: 0, durationInFrames: 449 }],
      } });

      const imageInput = await overhangInput({ h3DurationUs: 14_407_000, shotDurationUs: 15_360_000 });
      imageInput.storyboard.mediaRef = { kind: "image", path: "images/shot-001.png", contentSha256: TEST_SHA_A };
      const image = await compileRemotionShotPlan(imageInput);
      expect(image.success).toBe(true);
      if (!image.success) return;
      expect(projectStoryboardShotCompositionProps(image.value, () => MEDIA_URL)).toMatchObject({ success: true, value: {
        durationInFrames: 461,
        visualClips: [{ kind: "image", from: 0, durationInFrames: 461, muted: true }],
        audioClips: [{ kind: "voice", from: 0, durationInFrames: 449 }],
      } });
    });

    it("兜底按「起点+时长」的结束帧算,不只看时长", async () => {
      const planInput = await input();
      planInput.storyboard.mediaRef = { kind: "video", path: "videos/shot-001.mp4", contentSha256: TEST_SHA_A };
      planInput.storyboard.audioMix = "mixed";
      planInput.storyboard.h3DurationUs = 14_407_000;
      delete planInput.storyboard.audioRef;
      delete planInput.storyboard.ttsJob;
      planInput.storyboard.shotAudioBindings = [await makeShotAudioBindingV2({
        role: "sfx",
        shotId: planInput.shot.shotId,
        shotRevision: planInput.shot.revision,
        shotStartUs: 13_000_000,
        durationUs: 2_000_000,
        sourceStartUs: 0,
        sourceDurationUs: 2_000_000,
      })];
      planInput.shot.audioBindings = structuredClone(planInput.storyboard.shotAudioBindings);
      planInput.shot.durationUs = 15_000_000;
      const compiled = await compileRemotionShotPlan(planInput);
      expect(compiled.success).toBe(true);
      if (!compiled.success) return;
      // 音效本身只有 2 秒(短于片长 433 帧),但 13 秒起响、15 秒才结束 → 450 帧
      expect(projectStoryboardShotCompositionProps(compiled.value, () => MEDIA_URL)).toMatchObject({ success: true, value: {
        durationInFrames: 450,
        audioClips: [{ kind: "sfx", from: 390, durationInFrames: 60 }],
      } });
    });

    it("h3-baked + 显式无有词声:进合成的音效长过片长时同样取较长者", async () => {
      const planInput = await silentInput();
      planInput.storyboard.mediaRef = { kind: "video", path: "videos/shot-001.mp4", contentSha256: TEST_SHA_A };
      planInput.storyboard.audioMix = "h3-baked";
      planInput.storyboard.h3DurationUs = 5_166_666;
      planInput.shot.audioBindings = [await makeShotAudioBindingV2({
        role: "sfx",
        shotId: planInput.shot.shotId,
        shotRevision: planInput.shot.revision,
        durationUs: 6_000_000,
        sourceStartUs: 0,
        sourceDurationUs: 6_000_000,
      })];
      planInput.shot.durationUs = 6_000_000;
      const compiled = await compileRemotionShotPlan(planInput);
      expect(compiled.success).toBe(true);
      if (!compiled.success) return;
      // 片长 5.166666 秒 → 155 帧;进合成的音效 6 秒 → 180 帧
      expect(projectStoryboardShotCompositionProps(compiled.value, () => MEDIA_URL)).toMatchObject({ success: true, value: {
        durationInFrames: 180,
        visualClips: [{ kind: "video", from: 0, durationInFrames: 180, muted: false, volume: 1 }],
        audioClips: [{ kind: "sfx", from: 0, durationInFrames: 180 }],
      } });
    });
  });

  it("binds the first-chapter approval receipt to project, chapter, shot and revision", () => {
    const expected = {
      projectId: "project-a",
      chapterId: "chapter-001",
      shotId: "shot-001",
      shotRevision: 2,
      inputFingerprint: "visual-input-v2",
    };
    const valid = validateRemotionShotHumanApproval({
      schemaVersion: 1,
      ...expected,
      reviewer: "human",
      approvedAt: 10,
      evidencePath: "images/shot-001.png",
    }, expected);
    expect(valid.success).toBe(true);

    const stale = validateRemotionShotHumanApproval({
      schemaVersion: 1,
      ...expected,
      shotRevision: 1,
      reviewer: "human",
      approvedAt: 10,
      evidencePath: "images/shot-001.png",
    }, expected);
    expectIssue(stale, "$.humanApproval.shotRevision");
  });
});

function expectIssue(result: { success: boolean; issues?: Array<{ path: string }> }, path: string): void {
  expect(result.success).toBe(false);
  expect(result.issues?.some((issue) => issue.path === path)).toBe(true);
}

async function input() {
  const chapter = await makeChapterManifestV2();
  const shot = structuredClone(chapter.shots[0]!);
  const voice = shot.audioBindings[0]!;
  const storyboard: StoryboardItem = {
    id: "storyboard-001",
    episodeId: "chapter-001",
    index: 0,
    trackKey: "main",
    trackId: "track-001",
    duration: 2,
    prompt: "夜色中的城门",
    videoDesc: "静态镜头",
    assetIds: [],
    mediaRef: { kind: "image", path: "images/shot-001.png", contentSha256: TEST_SHA_A },
    audioRef: {
      kind: "audio",
      path: `project-file://project-a/${voice.source.relativePath}`,
      contentSha256: voice.source.contentSha256,
    },
    shotAudioBindings: structuredClone(shot.audioBindings),
    ttsJob: {
      schemaVersion: 1,
      projectId: chapter.projectId,
      chapterId: chapter.chapterId,
      shotId: shot.shotId,
      shotRevision: shot.revision,
      inputFingerprint: voice.ttsInputFingerprint!,
      status: "completed",
      attempt: 1,
      generationId: "generation-shot-001",
      createdAt: 100,
      updatedAt: 200,
    },
    state: "ready",
  };
  storyboard.shotSemantics = {
    sceneViewpointId: "scene-view-001",
    personFree: true,
    visibleCharacters: [],
    visibleProps: [],
    actionIn: "城门静止",
    actionOut: "城门静止",
  };
  storyboard.continuityState = {
    groupId: "group-001",
    sceneVersionId: "scene-version-001",
    sceneViewpointId: "scene-view-001",
    lighting: "夜色",
    palette: "冷色",
    actionIn: "城门静止",
    actionOut: "城门静止",
    characters: [],
    sourceSemanticsFingerprint: storyboardShotSemanticsFingerprint(storyboard.shotSemantics),
    inputFingerprint: "",
  };
  storyboard.continuityState.inputFingerprint = visualContinuityFingerprint(storyboard);
  return {
    projectId: chapter.projectId,
    chapterId: chapter.chapterId,
    chapterRevision: chapter.revision,
    sourceSnapshotHash: chapter.sourceSnapshotHash,
    renderSettings: chapter.renderSettings,
    shot,
    storyboard,
  };
}

async function silentInput() {
  const result = await input();
  result.storyboard.speechMode = "none";
  result.storyboard.lines = "无有词声";
  delete result.storyboard.audioRef;
  delete result.storyboard.ttsJob;
  delete result.storyboard.shotAudioBindings;
  result.shot.audioBindings = [];
  delete result.shot.subtitleText;
  return result;
}
