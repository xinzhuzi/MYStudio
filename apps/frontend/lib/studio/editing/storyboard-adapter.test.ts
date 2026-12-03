import { describe, expect, it } from "vitest";
import type {
  ProductionTrack,
  ScriptPlan,
  StoryboardItem,
  VideoCandidate,
} from "@/types/studio";
import type { SubtitleAuthority } from "@/types/editing";
import { validateEditingProject } from "./validation";
import {
  buildStoryboardEditingProject,
  migrateLegacySimpleTimeline,
} from "./storyboard-adapter";
import {
  indexCandidateTrimStarts,
  indexSelectedCandidates,
  indexTracksByStoryboard,
} from "./storyboard-indexes";
import { makeCurrentSlot } from "@/lib/studio/remotion/remotion-workspace-test-fixtures";

describe("storyboard editing adapter", () => {
  it("keeps explicit no-speech duration and sound hints without voice or subtitle clips", () => {
    const shot = storyboard(1, { speechMode: "none", lines: "无有词声", ttsSpokenText: undefined, audioRef: undefined, sound: "田埂风声" });
    const result = buildStoryboardEditingProject(baseInput([shot]));
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.project.tracks.map((track) => track.kind)).toEqual(["video"]);
    expect(result.project.clips).toHaveLength(1);
    expect(result.project.clips[0].durationUs).toBe(4_000_000);
    expect(result.hints.storyboardSounds).toEqual([{ storyboardId: "sb-1", sound: "田埂风声" }]);
  });
  it.each(["h3-candidate", "other-candidate", "media-video", "remotion"] as const)("keeps existing video audio policy for none via %s", (sourceKind) => {
    const shot = storyboard(1, { speechMode: "none", lines: "无有词声", ttsSpokenText: undefined, audioRef: undefined });
    let result: ReturnType<typeof buildStoryboardEditingProject>;
    if (sourceKind === "remotion") {
      shot.id = "shot-001";
      shot.episodeId = "chapter-001";
      shot.outputVersion = 1;
      result = buildStoryboardEditingProject({ ...baseInput([shot]), projectId: "project-a", episodeId: "chapter-001", remotionShotSlots: [makeCurrentSlot()] });
    } else if (sourceKind === "media-video") {
      shot.mediaRef = { kind: "video", path: "/ambient.mp4" };
      result = buildStoryboardEditingProject(baseInput([shot]));
    } else {
      result = buildStoryboardEditingProject({ ...baseInput([shot]), productionTracks: [track([shot], "video-1")], videoCandidates: [{ ...candidate("video-1"), provider: sourceKind === "h3-candidate" ? "h3-comfyui" : "model-placeholder" }] });
    }
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.project.clips.find((clip) => clip.trackId === "editing-1-main-visual")).toMatchObject({ muted: sourceKind === "other-candidate", volume: sourceKind === "other-candidate" ? 0 : 1 });
    expect(result.project.clips.some((clip) => clip.source.kind === "audio" || clip.source.kind === "text")).toBe(false);
  });

  it.each([
    { audioRef: { kind: "audio", path: "/old.wav" } },
    { ttsSpokenText: "旧旁白" }, { voiceProfileId: "old-profile" },
  ] satisfies Partial<StoryboardItem>[])("rejects silent speech artifacts without hiding them in H3 mode: %j", (conflict) => {
    const shot = storyboard(1, { speechMode: "none", lines: "无有词声", ttsSpokenText: undefined, audioRef: undefined,
      mediaRef: { kind: "video", path: "/ambient.mp4" }, audioMix: "h3-baked", ...conflict });
    expect(() => buildStoryboardEditingProject(baseInput([shot]))).toThrow("无有词声");
  });

  it("rejects external voice-duration evidence for a no-speech shot instead of stretching its visual duration", () => {
    const shot = storyboard(1, { speechMode: "none", lines: "无有词声", ttsSpokenText: undefined, audioRef: undefined });
    expect(() => buildStoryboardEditingProject({ ...baseInput([shot]), voiceDurationsUs: { [shot.id]: 9_000_000 } })).toThrow("无有词声");
  });
  it("uses only current Remotion shot slots when the Remotion boundary is supplied", () => {
    const shot = storyboard(1, {
      id: "shot-001",
      episodeId: "chapter-001",
      mediaRef: { kind: "image", path: "/old-image.png" },
      audioRef: { kind: "audio", path: "/voice.wav" },
      outputVersion: 1,
    });
    const result = buildStoryboardEditingProject({
      ...baseInput([shot]),
      projectId: "project-a",
      episodeId: "chapter-001",
      remotionShotSlots: [makeCurrentSlot()],
      productionTracks: [track([shot])],
      videoCandidates: [candidate("candidate-1")],
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    const visual = result.project.clips.find((clip) => clip.trackId === "editing-1-main-visual");
    expect(visual?.source).toMatchObject({
      kind: "storyboardVideo",
      path: "outputs/shots/chapter-001/shot-001/current.mp4",
      evidence: {
        remotionJobId: "shot:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        remotionEvidenceSha256: "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      },
    });
    expect(visual?.source.kind).not.toBe("videoCandidate");
    expect(visual).toMatchObject({ muted: false, volume: 1 });
    expect(result.project.tracks.map((track) => track.kind)).toEqual(["video", "text"]);
    expect(result.project.clips.some((clip) => clip.source.kind === "audio")).toBe(false);
  });

  it("blocks a missing Remotion shot slot without falling back to candidates or source images", () => {
    const shot = storyboard(1, {
      id: "shot-001",
      episodeId: "chapter-001",
      audioRef: { kind: "audio", path: "/voice.wav" },
    });
    const result = buildStoryboardEditingProject({
      ...baseInput([shot]),
      projectId: "project-a",
      episodeId: "chapter-001",
      remotionShotSlots: [],
      productionTracks: [track([shot], "candidate-1")],
      videoCandidates: [candidate("candidate-1")],
    });

    expect(result).toEqual(expect.objectContaining({
      success: false,
      missingVisualStoryboardIds: ["shot-001"],
    }));
  });

  it("does not revive an invalidated storyboard through a matching Remotion current slot", () => {
    const shot = storyboard(1, {
      id: "shot-001",
      episodeId: "chapter-001",
      stale: true,
      staleReason: "上游分镜图已替换",
      mediaRef: { kind: "image", path: "/invalidated-image.png" },
      audioRef: { kind: "audio", path: "/voice.wav" },
      outputVersion: 1,
    });
    const result = buildStoryboardEditingProject({
      ...baseInput([shot]),
      projectId: "project-a",
      episodeId: "chapter-001",
      remotionShotSlots: [makeCurrentSlot()],
      productionTracks: [track([shot], "candidate-1")],
      videoCandidates: [candidate("candidate-1")],
    });

    expect(result).toEqual(expect.objectContaining({
      success: false,
      missingVisualStoryboardIds: ["shot-001"],
    }));
  });

  it("allows an explicit reuse-existing policy to project a ready stale storyboard", () => {
    const shot = storyboard(1, {
      id: "shot-001",
      episodeId: "chapter-001",
      stale: true,
      staleReason: "上游分镜图已替换",
      audioRef: { kind: "audio", path: "/voice.wav" },
      outputVersion: 1,
    });
    const result = buildStoryboardEditingProject({
      ...baseInput([shot]),
      projectId: "project-a",
      episodeId: "chapter-001",
      remotionShotSlots: [makeCurrentSlot()],
      allowStaleStoryboards: true,
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.project.clips[0]?.source).toMatchObject({
      kind: "storyboardVideo",
      path: "outputs/shots/chapter-001/shot-001/current.mp4",
    });
  });

  it("uses the selected ready candidate first and segments grouped tracks", () => {
    const storyboards = [
      storyboard(1, {
        mediaRef: { kind: "video", path: "/shot-1.mp4" },
      }),
      storyboard(2),
    ];
    const result = buildStoryboardEditingProject({
      ...baseInput(storyboards),
      productionTracks: [track(storyboards, "candidate-1")],
      videoCandidates: [candidate("candidate-1")],
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    const visualClips = result.project.clips.filter(
      (clip) => clip.trackId === "editing-1-main-visual",
    );
    expect(visualClips).toHaveLength(2);
    expect(visualClips.map((clip) => clip.source.kind)).toEqual([
      "videoCandidate",
      "videoCandidate",
    ]);
    expect(visualClips.map((clip) => clip.trimStartUs)).toEqual([
      0,
      4_000_000,
    ]);
    expect(visualClips.every((clip) => clip.muted && clip.volume === 0)).toBe(
      true,
    );

    const staleResult = buildStoryboardEditingProject({
      ...baseInput(storyboards),
      productionTracks: [track(storyboards, "candidate-1")],
      videoCandidates: [{ ...candidate("candidate-1"), stale: true }],
    });
    expect(staleResult.success).toBe(true);
    if (!staleResult.success) return;
    expect(
      staleResult.project.clips
        .filter((clip) => clip.trackId === "editing-1-main-visual")
        .map((clip) => clip.source.kind),
    ).toEqual(["storyboardVideo", "storyboardImage"]);
  });

  it("expands for long voice, preserves director timing and maps subtitle priority", () => {
    const storyboards = [
      storyboard(1, {
        ttsSpokenText: "首选口播",
        line: "备用台词",
        lines: "备用多行",
        audioRef: { kind: "audio", path: "/voice-1.wav" },
        sound: "approved-hit",
      }),
      storyboard(2, {
        ttsSpokenText: " ",
        line: "第二句",
        audioRef: { kind: "audio", path: "/voice-2.wav" },
      }),
      storyboard(3, {
        ttsSpokenText: undefined,
        line: undefined,
        lines: undefined,
        audioRef: undefined,
      }),
    ];
    const result = buildStoryboardEditingProject({
      ...baseInput(storyboards),
      voiceDurationsUs: {
        "sb-1": 5_000_000,
        "sb-2": 2_000_000,
      },
      directorPlan: directorPlan(),
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    const visualClips = result.project.clips.filter(
      (clip) => clip.trackId === "editing-1-main-visual",
    );
    expect(visualClips.map((clip) => clip.durationUs)).toEqual([
      5_200_000,
      4_000_000,
      4_000_000,
    ]);
    expect(visualClips.map((clip) => clip.startUs)).toEqual([
      0,
      5_200_000,
      9_200_000,
    ]);
    const subtitles = result.project.clips.filter(
      (clip) => clip.trackId === "editing-1-subtitles",
    );
    expect(subtitles.map((clip) => clip.source.text)).toEqual([
      "首选口播",
      "第二句",
    ]);
    expect(result.hints).toEqual({
      transitions: "硬切，场尾黑场",
      soundDirection: "雨声压低",
      storyboardSounds: [{ storyboardId: "sb-1", sound: "approved-hit" }],
    });
  });

  it("returns exact storyboard ids for missing media, voice and invalid duration", () => {
    const invalid = storyboard(1, {
      durationTarget: 0,
      duration: 0,
      mediaRef: undefined,
      ttsSpokenText: "必须配音",
      audioRef: undefined,
    });
    const invalidVoice = storyboard(2, {
      audioRef: { kind: "audio", path: "/voice-2.wav" },
    });
    const result = buildStoryboardEditingProject({
      ...baseInput([invalid, invalidVoice]),
      voiceDurationsUs: { "sb-2": Number.NaN },
    });

    expect(result).toEqual({
      success: false,
      missingVisualStoryboardIds: ["sb-1"],
      missingAudioStoryboardIds: ["sb-1"],
      invalidDurationStoryboardIds: ["sb-1"],
      invalidVoiceDurationStoryboardIds: ["sb-2"],
    });
    expect("project" in result).toBe(false);
  });

  it("rejects an empty episode and treats explicit no-dialogue markers as silent", () => {
    const empty = buildStoryboardEditingProject({
      ...baseInput([]),
      storyboards: [storyboard(1, { episodeId: "episode-2" })],
    });
    expect(empty).toMatchObject({ success: false, episodeMissing: true });

    const silent = storyboard(1, {
      ttsSpokenText: "无台词",
      line: undefined,
      lines: undefined,
      audioRef: undefined,
    });
    const silentResult = buildStoryboardEditingProject({
      ...baseInput([silent]),
      directorPlan: { ...directorPlan(), episodeId: "episode-2" },
    });
    expect(silentResult.success).toBe(true);
    if (!silentResult.success) return;
    expect(silentResult.project.tracks.map((track) => track.kind)).toEqual([
      "video",
    ]);
    expect(silentResult.hints.transitions).toBeUndefined();
  });

  it("creates a valid vertical EditingProject with source evidence", () => {
    const storyboards = [storyboard(1)];
    const result = buildStoryboardEditingProject({
      ...baseInput(storyboards),
      aspectRatio: undefined,
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.project.renderSettings).toMatchObject({
      width: 1920,
      height: 1080,
      fps: 30,
      loudnessLufs: -14,
      truePeakDbtp: -1.5,
    });
    expect(result.project.clips[0]?.source.evidence).toMatchObject({
      storyboardId: "sb-1",
      sourceRunId: "storyboard-run-1",
      sourceFingerprint: "storyboard-fingerprint-1",
      outputVersion: 2,
    });
    expect(validateEditingProject(result.project).success).toBe(true);
  });

  it("unmutes H3-line visual clips (videoCandidate h3-comfyui / mediaRef video) and keeps others muted (10-11 R3c)", () => {
    const mainVisual = (clips: Array<{ trackId: string }>) =>
      clips.filter((clip) => clip.trackId === "editing-1-main-visual");

    // ① videoCandidate + provider=h3-comfyui → 资产出声(ambient=音效床/full=语音+音效)
    const h3Shot = storyboard(1, {
      lines: "林昭：你来。",
      ttsSpokenText: "你来。",
      audioRef: undefined,
    });
    const h3Candidate: VideoCandidate = { ...candidate("candidate-h3"), provider: "h3-comfyui" };
    const h3Result = buildStoryboardEditingProject({
      ...baseInput([h3Shot]),
      productionTracks: [track([h3Shot], "candidate-h3")],
      videoCandidates: [h3Candidate],
    });
    expect(h3Result.success).toBe(true);
    if (h3Result.success) {
      expect(mainVisual(h3Result.project.clips)).toHaveLength(1);
      expect(mainVisual(h3Result.project.clips)[0]).toMatchObject({
        volume: 1,
        muted: false,
      });
    }

    // ② 纯对白镜(外挂旁白文本=空、无 audioRef)不进 missingAudioStoryboardIds
    expect(h3Result).not.toMatchObject({ missingAudioStoryboardIds: ["sb-1"] });

    // ③ 非 h3-comfyui provider 候选 → 旧行为静音(回归锁)
    const otherShot = storyboard(2);
    const otherResult = buildStoryboardEditingProject({
      ...baseInput([otherShot]),
      productionTracks: [track([otherShot], "candidate-other")],
      videoCandidates: [{ ...candidate("candidate-other"), provider: "model-placeholder" }],
    });
    expect(otherResult.success).toBe(true);
    if (otherResult.success) {
      expect(mainVisual(otherResult.project.clips)[0]).toMatchObject({
        volume: 0,
        muted: true,
      });
    }

    // ④ mediaRef video(无候选)→ 出声
    const mediaVideoShot = storyboard(3, { mediaRef: { kind: "video", path: "/shot-3.mp4" } });
    const mediaVideoResult = buildStoryboardEditingProject({
      ...baseInput([mediaVideoShot]),
    });
    expect(mediaVideoResult.success).toBe(true);
    if (mediaVideoResult.success) {
      expect(mainVisual(mediaVideoResult.project.clips)[0]).toMatchObject({
        volume: 1,
        muted: false,
      });
    }
  });

  // AC R3d 命名回归锁:混合行镜(H3-full)的字幕仍取全文 ttsSpokenText——
  // 派生不存储纪律下 ttsSpokenText 恒全文,若误接 externalNarratorSpokenText 派生值,
  // 此处字幕会缩成旁白行,测试红(既有间接锁只盖 ambient 单行场景,拦不住 full 混合行回归)。
  it("mixed-line shot subtitles stay full ttsSpokenText (10-11 R3d 回归锁)", () => {
    const mixedShot = storyboard(4, {
      lines: "林昭：你来。\n旁白：风起。",
      ttsSpokenText: "你来。旁白：风起。",
    });
    const result = buildStoryboardEditingProject({ ...baseInput([mixedShot]) });
    expect(result.success).toBe(true);
    if (result.success) {
      const subtitles = result.project.clips.filter((clip) => clip.trackId === "editing-1-subtitles");
      expect(subtitles).toHaveLength(1);
      expect(subtitles[0]).toMatchObject({
        source: { kind: "text", text: "你来。旁白：风起。" },
      });
    }
  });

  // 10-11 S16 双音边界(时序洞):纯对白镜历史跑过一键成片则旧全文 TTS
  // audioRef 挂在分镜上;H3 视频生成后重渲,TTS 被跳过(外挂文本空)但
  // voice clip 只看 audioRef 在场,旧全文音频照铺轨 → 角色台词双音
  // (H3 烧轨+旧外挂各一遍)。修法=建 clip 前加「外挂旁白文本非空」判据
  // (externalNarratorSpokenText,与 TTS 跳过判据同源)。
  it("drops the stale voice clip on an H3 baked pure-dialogue shot even when audioRef lingers (10-11 S16)", () => {
    const shot = storyboard(5, {
      mediaRef: { kind: "video", path: "/h3-baked.mp4" },
      lines: "林昭：你来。",
      ttsSpokenText: "你来。",
      audioRef: { kind: "audio", path: "/stale-full-tts.wav" },
    });
    const result = buildStoryboardEditingProject({ ...baseInput([shot]) });

    expect(result.success).toBe(true);
    if (!result.success) return;
    // H3 烧轨纯对白镜:外挂旁白文本=空 → editing-1-voice 轨零条
    expect(
      result.project.clips.filter((clip) => clip.trackId === "editing-1-voice"),
    ).toHaveLength(0);
    expect(result.project.clips.some((clip) => clip.source.kind === "audio")).toBe(false);
    expect(result.project.tracks.map((track) => track.kind)).toEqual(["video", "text"]);
  });

  it("keeps the voice clip for a static-image shot with audioRef present (10-11 S16 回归锁)", () => {
    const shot = storyboard(6, {
      mediaRef: { kind: "image", path: "/shot-6.png" },
      lines: "旁白：风起。",
      ttsSpokenText: "风起。",
      audioRef: { kind: "audio", path: "/voice-6.wav" },
    });
    const result = buildStoryboardEditingProject({ ...baseInput([shot]) });

    expect(result.success).toBe(true);
    if (!result.success) return;
    const voiceClips = result.project.clips.filter(
      (clip) => clip.trackId === "editing-1-voice",
    );
    expect(voiceClips).toHaveLength(1);
    expect(voiceClips[0]).toMatchObject({
      source: { kind: "audio", path: "/voice-6.wav" },
    });
  });

  it("keeps the voice clip for an H3 baked mixed shot (narrator text reruns TTS, 10-11 S16)", () => {
    const shot = storyboard(7, {
      mediaRef: { kind: "video", path: "/h3-mixed.mp4" },
      lines: "林昭：你来。\n旁白：风起。",
      ttsSpokenText: "你来。旁白：风起。",
      audioRef: { kind: "audio", path: "/voice-7.wav" },
    });
    const result = buildStoryboardEditingProject({ ...baseInput([shot]) });

    expect(result.success).toBe(true);
    if (!result.success) return;
    const voiceClips = result.project.clips.filter(
      (clip) => clip.trackId === "editing-1-voice",
    );
    expect(voiceClips).toHaveLength(1);
    expect(voiceClips[0]).toMatchObject({
      source: { kind: "audio", path: "/voice-7.wav" },
    });
  });

  // F1 回归锁(静图+角色行形态):TTS 拆行/跳过判据带媒体门——
  // hasH3BakedAudio=mediaRef video 才走 externalNarratorSpokenText 派生
  // (chapter-auto-video.ts:17-27 与 storyboard-tts-runner.ts:42-49 同门),
  // 静图产线镜外挂 TTS 是唯一音频来源、恒全文不跳过,audioRef 恒新鲜,
  // 纯对白形态也必须铺轨——voice clip 判据若缺媒体门会把派生空误当零外挂,
  // 静图纯对白镜哑片(洞实证于 10-11 S16 修复轮复盘)。
  it("keeps the voice clip for a static-image pure-dialogue shot with audioRef present (10-11 S16 F1 回归锁)", () => {
    const shot = storyboard(8, {
      mediaRef: { kind: "image", path: "/shot-8.png" },
      lines: "林昭：你来。",
      ttsSpokenText: "你来。",
      audioRef: { kind: "audio", path: "/voice-8.wav" },
    });
    const result = buildStoryboardEditingProject({ ...baseInput([shot]) });

    expect(result.success).toBe(true);
    if (!result.success) return;
    const voiceClips = result.project.clips.filter(
      (clip) => clip.trackId === "editing-1-voice",
    );
    expect(voiceClips).toHaveLength(1);
    expect(voiceClips[0]).toMatchObject({
      source: { kind: "audio", path: "/voice-8.wav" },
    });
  });
});

describe("legacy SimpleTimeline migration", () => {
  it("preserves seconds-based placement as a protected manual project", () => {
    const result = migrateLegacySimpleTimeline({
      projectId: "project-1",
      episodeId: "episode-1",
      editingProjectId: "legacy-editing-1",
      sourceSnapshotHash: "legacy-snapshot-1",
      createdAt: 10,
      clips: [
        {
          id: "legacy-2",
          mediaId: "media-2",
          name: "片段 2",
          url: "/legacy-2.mp4",
          duration: 3,
          startTime: 2,
        },
        {
          id: "legacy-1",
          mediaId: "media-1",
          name: "片段 1",
          url: "/legacy-1.mp4",
          duration: 2,
          startTime: 0,
        },
      ],
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.value).toMatchObject({
      createdBy: "manual",
      manuallyEdited: true,
      revision: 1,
    });
    expect(result.value.clips.map((clip) => [clip.startUs, clip.durationUs])).toEqual([
      [0, 2_000_000],
      [2_000_000, 3_000_000],
    ]);
    expect(validateEditingProject(result.value).success).toBe(true);
  });

  it("rejects an invalid legacy clip without returning a project", () => {
    const result = migrateLegacySimpleTimeline({
      projectId: "project-1",
      episodeId: "episode-1",
      editingProjectId: "legacy-editing-1",
      sourceSnapshotHash: "legacy-snapshot-1",
      createdAt: 10,
      clips: [
        {
          id: "legacy-1",
          mediaId: "media-1",
          name: "坏片段",
          url: "/legacy.mp4",
          duration: 0,
          startTime: Number.NaN,
        },
      ],
    });

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "editing.legacy.duration" }),
        expect.objectContaining({ code: "editing.legacy.start_time" }),
      ]),
    );
  });
});

describe("storyboard index helpers", () => {
  it("keeps the first track for duplicate storyboard membership", () => {
    const first = track([storyboard(1), storyboard(2)]);
    const second = { ...track([storyboard(1)]), id: "track-2" };

    const indexed = indexTracksByStoryboard([first, second]);

    expect(indexed.get("sb-1")).toBe(first);
    expect(indexed.get("sb-2")).toBe(first);
  });

  it("indexes only ready, fresh candidates with matching track and path", () => {
    const selectedTrack = track([storyboard(1)], "ready-candidate");
    const staleTrack = { ...track([storyboard(2)], "stale-candidate"), id: "track-2", stale: true };
    const candidates = [
      candidate("ready-candidate"),
      { ...candidate("stale-candidate"), trackId: staleTrack.id },
      { ...candidate("wrong-track"), trackId: "other-track" },
      { ...candidate("not-ready"), state: "failed" as const },
      { ...candidate("missing-path"), filePath: "" },
    ];

    const indexed = indexSelectedCandidates([selectedTrack, staleTrack], candidates);

    expect(indexed.get(selectedTrack.id)?.id).toBe("ready-candidate");
    expect(indexed.has(staleTrack.id)).toBe(false);
  });

  it("orders trim starts by storyboard index and treats missing duration as zero", () => {
    const items = [storyboard(2), storyboard(1), storyboard(3)];
    const idsBefore = ["sb-2", "sb-1", "missing", "sb-3"];
    const sourceTrack = { ...track(items), storyboardIds: idsBefore };
    const durations = new Map([
      ["sb-1", 1_000_000],
      ["sb-2", 2_000_000],
    ]);

    const indexed = indexCandidateTrimStarts([sourceTrack], items, durations);

    expect(indexed).toEqual(new Map([
      ["sb-1", 0],
      ["sb-2", 1_000_000],
      ["sb-3", 3_000_000],
    ]));
    expect(sourceTrack.storyboardIds).toEqual(idsBefore);
  });
});

function storyboard(
  index: number,
  updates: Partial<StoryboardItem> = {},
): StoryboardItem & { subtitleAuthority: SubtitleAuthority } {
  return {
    id: `sb-${index}`,
    episodeId: "episode-1",
    index,
    trackKey: "scene-1",
    trackId: "track-1",
    duration: 4,
    durationTarget: 4,
    prompt: `prompt-${index}`,
    videoDesc: `shot-${index}`,
    assetIds: [],
    mediaRef: { kind: "image", path: `/shot-${index}.png` },
    audioRef: { kind: "audio", path: `/voice-${index}.wav` },
    ttsSpokenText: `台词 ${index}`,
    state: "ready",
    sourceRunId: `storyboard-run-${index}`,
    sourceFingerprint: `storyboard-fingerprint-${index}`,
    outputVersion: 2,
    subtitleAuthority: {
      mode: "clean-remotion",
      evidence: { mode: "clean-remotion", decision: "imported-manifest", sourceFingerprint: "a".repeat(64), evidencePaths: ["test"] },
    } satisfies SubtitleAuthority,
    ...updates,
  };
}

function baseInput(storyboards: StoryboardItem[]) {
  return {
    projectId: "project-1",
    episodeId: "episode-1",
    editingProjectId: "editing-1",
    sourceSnapshotHash: "snapshot-1",
    sourceRunId: "auto-run-1",
    createdAt: 10,
    aspectRatio: "9:16",
    storyboards,
    productionTracks: [] as ProductionTrack[],
    videoCandidates: [] as VideoCandidate[],
  };
}

function track(
  storyboards: StoryboardItem[],
  selectedVideoId?: string,
): ProductionTrack {
  return {
    id: "track-1",
    episodeId: "episode-1",
    trackKey: "scene-1",
    storyboardIds: storyboards.map((item) => item.id),
    prompt: "track prompt",
    duration: 8,
    candidateVideoIds: selectedVideoId ? [selectedVideoId] : [],
    selectedVideoId,
    state: "ready",
    stale: false,
  };
}

function candidate(id: string): VideoCandidate {
  return {
    id,
    trackId: "track-1",
    provider: "model-placeholder",
    filePath: "/selected-candidate.mp4",
    state: "ready",
    stale: false,
    sourceRunId: "candidate-run-1",
    sourceFingerprint: "candidate-fingerprint-1",
    outputVersion: 3,
    createdAt: 1,
  };
}

function directorPlan(): ScriptPlan {
  return {
    id: "director-1",
    episodeId: "episode-1",
    theme: "test",
    visualStyle: "ink",
    narrativeRhythm: "steady",
    sceneIntents: [],
    soundDirection: "雨声压低",
    transitions: "硬切，场尾黑场",
    derivedAssetPlan: [],
  };
}
