import { describe, expect, it } from "vitest";
import { makeCurrentSlot } from "@/lib/studio/remotion/remotion-workspace-test-fixtures";
import type { StoryboardItem } from "@/types/studio";
import { buildVideoWorkflowChapterRunRequest } from "./chapter-run-request";
import { sha256CanonicalJson, sha256Text } from "@/lib/studio/remotion/canonical-json";

function storyboard(overrides: Partial<StoryboardItem> = {}): StoryboardItem {
  return {
    id: "shot-001",
    episodeId: "chapter-001",
    index: 1,
    duration: 2,
    durationTarget: 2,
    state: "ready",
    stale: false,
    ttsSpokenText: "这是当前口播文本",
    audioRef: { kind: "audio", path: "project-file://project-a/tts/shot-001.wav", contentSha256: "a".repeat(64) },
    ...overrides,
  } as StoryboardItem;
}

describe("buildVideoWorkflowChapterRunRequest", () => {
  it("rejects an invalidated storyboard before creating a reviewable video-use revision", async () => {
    await expect(buildVideoWorkflowChapterRunRequest({
      projectId: "project-a",
      chapterId: "chapter-001",
      revision: 2,
      storyboards: [storyboard({ stale: true, staleReason: "上游素材已替换" })],
      remotionShotSlots: [makeCurrentSlot()],
    })).rejects.toThrow("分镜 shot-001 已过期：上游素材已替换");
  });

  it("builds a request only from a valid Remotion StoryboardShot", async () => {
    const request = await buildVideoWorkflowChapterRunRequest({
      projectId: "project-a",
      chapterId: "chapter-001",
      revision: 2,
      storyboards: [storyboard()],
      remotionShotSlots: [makeCurrentSlot()],
    });

    expect(request.shots).toEqual([expect.objectContaining({
      shotId: "shot-001",
      sourceSha256: "c".repeat(64),
      audioSha256: "a".repeat(64),
    })]);
    expect(request.storyboardSourcePolicy).toBe("current-ready");
  });

  it("allows an explicitly selected existing storyboard while preserving the audit policy", async () => {
    const request = await buildVideoWorkflowChapterRunRequest({
      projectId: "project-a",
      chapterId: "chapter-001",
      revision: 2,
      storyboardSourcePolicy: "reuse-existing",
      storyboards: [storyboard({ stale: true, staleReason: "付费重生成暂缓" })],
      remotionShotSlots: [makeCurrentSlot()],
    });

    expect(request.storyboardSourcePolicy).toBe("reuse-existing");
    expect(request.shots).toHaveLength(1);
  });

  it("builds none using only the current video identity and hashes a speech-free manifest", async () => {
    const request = await buildVideoWorkflowChapterRunRequest({
      projectId: "project-a", chapterId: "chapter-001", revision: 2,
      storyboards: [storyboard({ speechMode: "none", lines: "无有词声", ttsSpokenText: undefined, audioRef: undefined })],
      remotionShotSlots: [makeCurrentSlot()],
    });
    expect(request.shots).toEqual([{
      shotId: "shot-001", speechMode: "none", videoPath: expect.any(String), sourceSha256: "c".repeat(64), durationUs: 2_000_000,
    }]);
    expect(request.sourceSha256).toBe(await sha256CanonicalJson([{ shotId: "shot-001", sha256: "c".repeat(64), speechMode: "none" }]));
    const noSpeechHash = await sha256CanonicalJson([{ shotId: "shot-001", speechMode: "none" }]);
    expect(request.audioSha256).toBe(noSpeechHash);
    expect(request.textSha256).toBe(noSpeechHash);
  });

  it("retains exact legacy hashes and includes explicit spoken in all three fingerprints", async () => {
    const build = (speechMode?: "spoken") => buildVideoWorkflowChapterRunRequest({
      projectId: "project-a", chapterId: "chapter-001", revision: 2,
      storyboards: [storyboard(speechMode ? { speechMode } : {})], remotionShotSlots: [makeCurrentSlot()],
    });
    const legacy = await build();
    expect(legacy.sourceSha256).toBe(await sha256CanonicalJson([{ shotId: "shot-001", sha256: "c".repeat(64) }]));
    expect(legacy.audioSha256).toBe(await sha256CanonicalJson([{ shotId: "shot-001", sha256: "a".repeat(64) }]));
    expect(legacy.textSha256).toBe(await sha256CanonicalJson([{ shotId: "shot-001", sha256: await sha256Text("这是当前口播文本") }]));
    expect(Object.hasOwn(legacy.shots[0], "speechMode")).toBe(false);
    const explicit = await build("spoken");
    expect(explicit.shots[0].speechMode).toBe("spoken");
    for (const field of ["sourceSha256", "audioSha256", "textSha256"] as const) expect(explicit[field]).not.toBe(legacy[field]);
  });

  it.each([
    { speechMode: "none", lines: "旁白：冲突", audioRef: undefined, ttsSpokenText: undefined },
    { speechMode: "none", lines: "无有词声" },
    { speechMode: "invalid" },
  ])("rejects speech conflicts before looking for a render slot: %s", async (patch) => {
    await expect(buildVideoWorkflowChapterRunRequest({
      projectId: "project-a", chapterId: "chapter-001", revision: 2,
      storyboards: [storyboard(patch as Partial<StoryboardItem>)], remotionShotSlots: [],
    })).rejects.toThrow(/speechMode|无有词声/);
  });

  it("keeps current render lineage mandatory for a clean none shot", async () => {
    await expect(buildVideoWorkflowChapterRunRequest({
      projectId: "project-a", chapterId: "chapter-001", revision: 2,
      storyboards: [storyboard({ speechMode: "none", lines: "无有词声", ttsSpokenText: undefined, audioRef: undefined })],
      remotionShotSlots: [],
    })).rejects.toThrow("缺少当前 Remotion MP4");
  });
});
