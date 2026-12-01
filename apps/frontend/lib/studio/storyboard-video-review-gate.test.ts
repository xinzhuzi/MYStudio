// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.

/** 视频人审门判据真源测试(1201 候选门,design §5 五条判据)。 */
import { describe, expect, it } from "vitest";
import type { StoryboardItem, StoryboardVideoReview } from "@/types/studio-storyboard-types";
import {
  assertStoryboardVideosHumanReviewed,
  storyboardVideoReviewIssues,
  videoChecklistRequiredKeys,
} from "./storyboard-video-review-gate";

const SHA_OK = "a".repeat(64);

function review(overrides: Partial<StoryboardVideoReview> = {}): StoryboardVideoReview {
  return {
    status: "approved",
    reviewedAt: 1700000000000,
    contentSha256: SHA_OK,
    candidateId: "h3-s1-1",
    videoPath: "project-file://p/media/h3/s1.mp4",
    checklist: {
      offscreenNoTalkingMouth: true,
      peopleCountCorrect: true,
      handsNormal: true,
      propsCountCorrect: true,
      noFakeText: true,
      dialogueAligned: true,
    },
    ...overrides,
  };
}

describe("storyboardVideoReviewIssues", () => {
  it("①非 video 镜/无 path → [](无在役不属本门;含仅有待审候选镜,AC8 不阻塞)", () => {
    expect(storyboardVideoReviewIssues({ id: "s1", index: 1, mediaRef: { kind: "image", path: "a.png" }, videoReview: undefined })).toEqual([]);
    expect(storyboardVideoReviewIssues({ id: "s1", index: 1, mediaRef: { kind: "video", path: "" }, videoReview: undefined })).toEqual([]);
    expect(storyboardVideoReviewIssues({ id: "s1", index: 1, mediaRef: undefined, videoReview: undefined })).toEqual([]);
  });

  it("②无 videoReview → [](存量已审,AC6)", () => {
    expect(
      storyboardVideoReviewIssues({ id: "s1", index: 1, mediaRef: { kind: "video", path: "project-file://p/media/h3/s1.mp4" }, videoReview: undefined }),
    ).toEqual([]);
  });

  it("③videoReview.videoPath 与 mediaRef.path 失配 → 拦且文案含「在役视频」与镜 S 号", () => {
    const issues = storyboardVideoReviewIssues({
      id: "s3",
      index: 3,
      mediaRef: { kind: "video", path: "project-file://p/media/h3/s3-v2.mp4" },
      videoReview: review({ videoPath: "project-file://p/media/h3/s3-v1.mp4" }),
    });
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0]).toContain("在役视频");
    expect(issues[0]).toContain("S03");
  });

  it("④contentSha256 非 64hex → 拦", () => {
    const issues = storyboardVideoReviewIssues({
      id: "s4",
      index: 4,
      mediaRef: { kind: "video", path: "project-file://p/media/h3/s4.mp4" },
      videoReview: review({ contentSha256: "not-a-hash" }),
    });
    expect(issues.length).toBeGreaterThan(0);
  });

  it("⑤全符 → []", () => {
    expect(
      storyboardVideoReviewIssues({
        id: "s5",
        index: 5,
        mediaRef: { kind: "video", path: "project-file://p/media/h3/s5.mp4" },
        videoReview: review({ videoPath: "project-file://p/media/h3/s5.mp4" }),
      }),
    ).toEqual([]);
  });
});

describe("assertStoryboardVideosHumanReviewed", () => {
  it("⑥抛错文案列全部未审镜 S 号与「人审」指路", () => {
    const storyboards: Array<Pick<StoryboardItem, "id" | "index" | "mediaRef" | "videoReview">> = [
      // 存量已审(无记录)——不拦
      { id: "s1", index: 1, mediaRef: { kind: "video", path: "project-file://p/media/h3/s1.mp4" }, videoReview: undefined },
      // 失配=未审
      {
        id: "s2",
        index: 2,
        mediaRef: { kind: "video", path: "project-file://p/media/h3/s2-v2.mp4" },
        videoReview: review({ videoPath: "project-file://p/media/h3/s2-v1.mp4" }),
      },
      // 图镜不拦
      { id: "s3", index: 3, mediaRef: { kind: "image", path: "a.png" }, videoReview: undefined },
      // 指纹非法=未审
      {
        id: "s4",
        index: 4,
        mediaRef: { kind: "video", path: "project-file://p/media/h3/s4.mp4" },
        videoReview: review({ contentSha256: "bad" }),
      },
    ];
    try {
      assertStoryboardVideosHumanReviewed(storyboards);
      expect.fail("assert should have thrown");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).toContain("S02");
      expect(message).toContain("S04");
      expect(message).not.toContain("S01");
      expect(message).not.toContain("S03");
      expect(message).toContain("人审");
    }
  });

  it("⑥b全过不抛", () => {
    expect(() =>
      assertStoryboardVideosHumanReviewed([
        { id: "s1", index: 1, mediaRef: { kind: "video", path: "project-file://p/media/h3/s1.mp4" }, videoReview: review({ videoPath: "project-file://p/media/h3/s1.mp4" }) },
        { id: "s2", index: 2, mediaRef: { kind: "image", path: "a.png" }, videoReview: undefined },
      ]),
    ).not.toThrow();
  });
});

describe("videoChecklistRequiredKeys", () => {
  it("⑦画外镜(on===0)六键全量含 offscreenNoTalkingMouth", () => {
    const keys = videoChecklistRequiredKeys("旁白:夜色深沉,城中灯火渐次熄灭。");
    expect(keys).toContain("offscreenNoTalkingMouth");
    expect(keys).toHaveLength(6);
  });

  it("⑦b张嘴镜(on>0)排除 offscreenNoTalkingMouth", () => {
    const keys = videoChecklistRequiredKeys("矿奴:我记下了。");
    expect(keys).not.toContain("offscreenNoTalkingMouth");
    expect(keys).toHaveLength(5);
    expect(keys).toContain("dialogueAligned");
  });
});
