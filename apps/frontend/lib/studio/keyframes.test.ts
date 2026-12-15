import { describe, expect, it } from "vitest";
import type { StoryboardKeyframe } from "@/types/studio";
import { withLegacyKeyframeFields } from "./keyframes";

const media = { kind: "image" as const, path: "project-file://old.png" };

// 1215 F3:老形态关键帧(只有 mediaRef,没有 frameId / inUs)补齐成规范形态;已规范的不动。
describe("withLegacyKeyframeFields(老形态关键帧补齐)", () => {
  it("只有 mediaRef 的那几帧补上 frameId 与 inUs,mediaRef 原样保留", () => {
    const legacy = [{ mediaRef: media }] as unknown as StoryboardKeyframe[];
    const fixed = withLegacyKeyframeFields("sb-1", legacy)!;
    expect(fixed).not.toBe(legacy);
    expect(fixed.map((frame) => [frame.frameId, frame.inUs, frame.mediaRef])).toEqual([
      ["sb-1-kf-1", 0, media],
    ]);
    // 入参不被改写
    expect(legacy[0]).not.toHaveProperty("frameId");
  });

  it("只补缺的字段:已有 frameId 的保留原值,缺 inUs 的后一帧按前一帧加 1 微秒", () => {
    const mixed = [
      { frameId: "keep-1", inUs: 0, mediaRef: media },
      { frameId: "keep-2", mediaRef: media },
      { mediaRef: media },
    ] as unknown as StoryboardKeyframe[];
    expect(withLegacyKeyframeFields("sb-1", mixed)!.map((frame) => [frame.frameId, frame.inUs])).toEqual([
      ["keep-1", 0],
      ["keep-2", 1],
      ["sb-1-kf-3", 2],
    ]);
  });

  it("已规范的、空的、缺省的都返回入参本身(不产生新对象)", () => {
    const canonical: StoryboardKeyframe[] = [
      { frameId: "sb-1-kf-1", inUs: 0, mediaRef: media },
      { frameId: "sb-1-kf-2", inUs: 2_000_000, mediaRef: media },
    ];
    expect(withLegacyKeyframeFields("sb-1", canonical)).toBe(canonical);
    expect(withLegacyKeyframeFields("sb-1", [])).toEqual([]);
    expect(withLegacyKeyframeFields("sb-1", undefined)).toBeUndefined();
  });
});
