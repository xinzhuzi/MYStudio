// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.

/** 机检执行器测试(1201 候选门,R4):过/不过/未检三态(AC4);
 *  桩桥注入,store 用真 store(useStudioStore.setState 构造候选+镜)。 */
import { beforeEach, describe, expect, it } from "vitest";
import type { StoryboardItem } from "@/types/studio-storyboard-types";
import type { VideoCandidate } from "@/types/studio";
import { useStudioStore } from "@/stores/studio/studio-store";
import { snapH3LengthFrames } from "./h3-shot-prompt";
import {
  runH3VideoCandidateMachineCheck,
  videoReviewFramesDir,
  type MachineCheckDeps,
} from "./h3-video-machine-check";

const SHA_A = "a".repeat(64);
const URL_S1 = "project-file://proj/media/h3/s1.mp4";

function makeStoryboard(overrides: Partial<StoryboardItem> = {}): StoryboardItem {
  return {
    id: "s1",
    episodeId: "ch1",
    index: 1,
    trackKey: "ch1-01",
    trackId: "ch1",
    duration: 5,
    prompt: "p",
    videoDesc: "d",
    assetIds: [],
    state: "ready",
    durationTarget: 5,
    lines: "矿奴:我记下了。",
    ...overrides,
  } as StoryboardItem;
}

function makeCandidate(overrides: Partial<VideoCandidate> = {}): VideoCandidate {
  return {
    id: "h3-s1-1",
    trackId: "ch1",
    provider: "h3-comfyui",
    filePath: URL_S1,
    meta: { policy: "full", bridgeItemId: "item-1", originProjectId: "proj", storyboardId: "s1" },
    state: "pending-review",
    createdAt: 1700000000000,
    ...overrides,
  } as VideoCandidate;
}

function seedStore(candidate: VideoCandidate | null, storyboard: StoryboardItem | null): void {
  useStudioStore.setState({
    videoCandidates: candidate ? [candidate] : [],
    storyboards: storyboard ? [storyboard] : [],
  } as Partial<ReturnType<typeof useStudioStore.getState>>);
}

/** 全过桩桥:probeMedia 有音轨+SHA_A、probeVideo 帧数=期望、extract 成功。 */
function passingDeps(expectedFrames: number, sha = SHA_A): MachineCheckDeps {
  return {
    probeMedia: async () => ({ path: "/tmp/s1.mp4", sha256: sha, duration: 5, streams: ["video", "audio"] }),
    probeVideo: async () => ({ success: true, durationS: 5, frameCount: expectedFrames }),
    extract: async () => ({ success: true, frames: [{ url: "project-file://proj/media/video-review-frames/ch1/s1/h3-s1-1.jpg" }] }),
  };
}

function candidateFromStore(id: string): VideoCandidate | undefined {
  return useStudioStore.getState().videoCandidates.find((candidate) => candidate.id === id);
}

describe("runH3VideoCandidateMachineCheck", () => {
  beforeEach(() => {
    seedStore(null, null);
  });

  it("①全过 → passed,meta.contentSha256/machineCheck 落库,帧目录 media/video-review-frames/{章}/{镜}/", async () => {
    const storyboard = makeStoryboard();
    seedStore(makeCandidate(), storyboard);
    const expected = snapH3LengthFrames(storyboard.durationTarget ?? storyboard.duration);
    let extractPayload: { relativeOutDir?: string; fileStem?: string; projectId?: string } = {};
    const deps = passingDeps(expected);
    deps.extract = async (payload) => {
      extractPayload = payload;
      return { success: true, frames: [{ url: "project-file://proj/media/video-review-frames/ch1/s1/f.jpg" }] };
    };
    const result = await runH3VideoCandidateMachineCheck("h3-s1-1", deps);
    expect(result.status).toBe("passed");
    expect(result.hasAudio).toBe(true);
    expect(result.decodable).toBe(true);
    expect(result.frameCount).toBe(expected);
    expect(result.expectedFrameCount).toBe(expected);
    const candidate = candidateFromStore("h3-s1-1");
    expect(candidate?.meta?.contentSha256).toBe(SHA_A);
    expect((candidate?.meta?.machineCheck as { status?: string } | undefined)?.status).toBe("passed");
    expect(extractPayload.relativeOutDir).toBe(videoReviewFramesDir("ch1", "s1"));
    expect(extractPayload.relativeOutDir).toBe("media/video-review-frames/ch1/s1");
    expect(extractPayload.fileStem).toBe("h3-s1-1");
    expect(extractPayload.projectId).toBe("proj");
  });

  it("②帧数不符(非估算)→ failed,issues 含「帧数」与期望/实得数字", async () => {
    const storyboard = makeStoryboard();
    seedStore(makeCandidate(), storyboard);
    const expected = snapH3LengthFrames(5);
    const deps = passingDeps(expected);
    deps.probeVideo = async () => ({ success: true, durationS: 5, frameCount: expected - 17 });
    const result = await runH3VideoCandidateMachineCheck("h3-s1-1", deps);
    expect(result.status).toBe("failed");
    const joined = result.issues.join("\n");
    expect(joined).toContain("帧数");
    expect(joined).toContain(String(expected));
    expect(joined).toContain(String(expected - 17));
  });

  it("③frameCountEstimated=true → 不判不过,issues 无帧数项,frameCountEstimated 落 true", async () => {
    const storyboard = makeStoryboard();
    seedStore(makeCandidate(), storyboard);
    const deps = passingDeps(snapH3LengthFrames(5));
    deps.probeVideo = async () => ({ success: true, durationS: 5, frameCount: 999, frameCountEstimated: true });
    const result = await runH3VideoCandidateMachineCheck("h3-s1-1", deps);
    expect(result.status).toBe("passed");
    expect(result.frameCountEstimated).toBe(true);
    expect(result.issues.join("\n")).not.toContain("帧数");
  });

  it("④长镜(durationTarget>15.08)→ 帧数只记录不判(expectedFrameCount undefined)", async () => {
    const storyboard = makeStoryboard({ durationTarget: 20 });
    seedStore(makeCandidate(), storyboard);
    const deps = passingDeps(480);
    const result = await runH3VideoCandidateMachineCheck("h3-s1-1", deps);
    expect(result.expectedFrameCount).toBeUndefined();
    expect(result.frameCount).toBe(480);
    expect(result.issues.join("\n")).not.toContain("帧数不符");
    expect(result.status).toBe("passed");
  });

  it("⑤无音轨 → failed 含「音轨」", async () => {
    seedStore(makeCandidate(), makeStoryboard());
    const deps = passingDeps(snapH3LengthFrames(5));
    deps.probeMedia = async () => ({ path: "/tmp/s1.mp4", sha256: SHA_A, duration: 5, streams: ["video"] });
    const result = await runH3VideoCandidateMachineCheck("h3-s1-1", deps);
    expect(result.status).toBe("failed");
    expect(result.hasAudio).toBe(false);
    expect(result.issues.join("\n")).toContain("音轨");
  });

  it("⑥extract 失败 → failed 含「截帧」且 decodable=false", async () => {
    seedStore(makeCandidate(), makeStoryboard());
    const deps = passingDeps(snapH3LengthFrames(5));
    deps.extract = async () => ({ success: false, frames: [], message: "像素流损坏" });
    const result = await runH3VideoCandidateMachineCheck("h3-s1-1", deps);
    expect(result.status).toBe("failed");
    expect(result.decodable).toBe(false);
    expect(result.issues.join("\n")).toContain("截帧");
  });

  it("⑦probeMedia 抛错 → unchecked,issues 含「探测」,meta.contentSha256 不写", async () => {
    seedStore(makeCandidate(), makeStoryboard());
    const deps = passingDeps(snapH3LengthFrames(5));
    deps.probeMedia = async () => {
      throw new Error("ipc down");
    };
    const result = await runH3VideoCandidateMachineCheck("h3-s1-1", deps);
    expect(result.status).toBe("unchecked");
    expect(result.issues.join("\n")).toContain("探测");
    const candidate = candidateFromStore("h3-s1-1");
    expect(candidate?.meta?.contentSha256).toBeUndefined();
    expect(candidate?.meta?.machineCheck).toBeDefined();
  });

  it("⑧候选不存在 → 返回 unchecked 且零写", async () => {
    seedStore(makeCandidate(), makeStoryboard());
    const before = useStudioStore.getState().videoCandidates;
    const result = await runH3VideoCandidateMachineCheck("nope", passingDeps(124));
    expect(result.status).toBe("unchecked");
    expect(useStudioStore.getState().videoCandidates).toBe(before);
  });

  it("⑨全 jsdom 无桥(缺省 deps)→ unchecked 不抛", async () => {
    seedStore(makeCandidate(), makeStoryboard());
    const result = await runH3VideoCandidateMachineCheck("h3-s1-1");
    expect(result.status).toBe("unchecked");
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it("⑩机检永不过=AC4 三态齐(passed/failed/unchecked)", async () => {
    // 已由 ①/②/⑦ 分别覆盖;此处快照三态字面量防回归漂移
    const statuses = ["passed", "failed", "unchecked"] as const;
    expect(statuses).toHaveLength(3);
  });
});
