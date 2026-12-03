import { describe, expect, it } from "vitest";
import { validateVideoUseChapterRun } from "./video-workflow";
import { validateVideoWorkflowChapterRunRequest } from "./video-workflow-ipc";

const hash = "a".repeat(64);
const video = { shotId: "shot-1", videoPath: "/tmp/shot.mp4", sourceSha256: hash, durationUs: 1_000_000 };
const spoken = { ...video, audioPath: "/tmp/shot.wav", ttsSpokenText: "你好", audioSha256: hash, textSha256: hash };
const none = { ...video, speechMode: "none" };

function request(shots: unknown[]) {
  return {
    schemaVersion: 1, projectId: "p", chapterId: "c", revision: 1, mode: "editable-edl",
    shots, sourceSha256: hash, audioSha256: hash, textSha256: hash,
    featureFlags: { alignment: true, edl: true, subtitles: true, grade: true, preview: true, selfEval: true },
  };
}

const boundaries = [
  { name: "IPC request", validate: (shots: unknown[]) => validateVideoWorkflowChapterRunRequest(request(shots)) },
  { name: "adapter run", validate: (shots: unknown[]) => validateVideoUseChapterRun({
    ...request(shots), stage: "preparing", timeUnit: "seconds", createdAt: 1, updatedAt: 1,
    runtime: { profileId: "video-use", pythonExecutable: "/python", ffmpegExecutable: "/ffmpeg", ffprobeExecutable: "/ffprobe", markerPath: "/marker", packageLockSha256: hash },
  }) },
];

describe.each(boundaries)("video-use speech: $name", ({ validate }) => {
  it("accepts none without fabricated audio or text and preserves ordered shots", () => {
    const shots = [none, { ...spoken, shotId: "shot-2" }, { ...none, shotId: "shot-3" }];
    const result = validate(shots);
    expect(result.success).toBe(true);
    if (result.success) expect(result.value.shots).toEqual(shots);
  });

  it.each([undefined, "spoken"])("retains spoken compatibility with mode %s", (speechMode) => {
    const shot = speechMode === undefined ? spoken : { ...spoken, speechMode };
    expect(validate([shot]).success).toBe(true);
    expect(validate([{ ...shot, durationUs: 1.5 }]).success).toBe(true);
  });

  for (const field of ["audioPath", "ttsSpokenText", "audioSha256", "textSha256"]) {
    it.each([undefined, null, "", "retained"])("rejects none with present " + field + "=%s", (value) => {
      const result = validate([{ ...none, [field]: value }]);
      expect(result.success).toBe(false);
      if (!result.success) expect(result.issues.some((issue) => issue.path === "$.shots[0]." + field)).toBe(true);
    });
  }

  it.each([null, "", "silent", false])("rejects unknown speechMode %s", (speechMode) => {
    expect(validate([{ ...spoken, speechMode }]).success).toBe(false);
  });

  it.each([0, -1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1])("rejects invalid none duration %s", (durationUs) => {
    expect(validate([{ ...none, durationUs }]).success).toBe(false);
  });

  it.each(["shotId", "videoPath", "sourceSha256"])("keeps the none video requirement %s", (field) => {
    expect(validate([{ ...none, [field]: "" }]).success).toBe(false);
  });

  it("rejects duplicate shot identity and incomplete spoken shots", () => {
    expect(validate([spoken, { ...spoken }]).success).toBe(false);
    expect(validate([{ shotId: "shot-1" }]).success).toBe(false);
    expect(validate([{ ...video, speechMode: "spoken" }]).success).toBe(false);
  });

  it("rejects empty slots in sparse shot arrays", () => {
    expect(validate(new Array(1)).success).toBe(false);
    const shots = [none];
    shots.length = 2;
    expect(validate(shots).success).toBe(false);
  });
});
