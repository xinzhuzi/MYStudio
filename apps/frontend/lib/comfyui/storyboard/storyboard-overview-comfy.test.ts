// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

import { describe, expect, it } from "vitest";

import {
  shotPreview2Name,
  shotPreview2Source,
  shotPreviewName,
  shotPreviewSource,
  shotPreviewVersion,
} from "@/lib/comfyui/storyboard/storyboard-overview-comfy";
import type { StoryboardItem } from "@/types/studio";

function shot(id: string, index: number, episodeId = "chapter-001", overrides: Partial<StoryboardItem> = {}): StoryboardItem {
  return {
    id,
    episodeId,
    index,
    duration: 2,
    videoDesc: `第${index}镜`,
    ...overrides,
  } as StoryboardItem;
}

const FINAL = "project-file://p/workflow-images/chapter-001/S01-final.png";

describe("分镜缩略图命名契约(09-15 零实体存留件)", () => {
  it("主帧名按 shot id 净化;视频镜取 keyframes[0] 定稿图;无图镜=空串", () => {
    const withImage = shot("scene:S 01/02", 1, "chapter-001", { mediaRef: { kind: "image", path: "p.png" } as never });
    expect(shotPreviewName(withImage)).toBe("my-shot-scene_S_01_02.jpg");
    // 1201 修复:视频镜的最新分镜图只落 keyframes[0](I1 镜像规则),mediaRef 是视频——
    // 旧契约在此返回空串=视频镜主缩略从不上传,分镜面板一直渲染引擎 input 里的旧文件
    const videoShot = shot("a", 1, "e", {
      mediaRef: { kind: "video", path: "v.mp4" } as never,
      keyframes: [{ frameId: "a-kf-1", inUs: 0, mediaRef: { kind: "image", path: FINAL } }] as never,
    });
    expect(shotPreviewName(videoShot)).toBe("my-shot-a.jpg");
    expect(shotPreviewSource(videoShot)).toBe(FINAL);
    // 视频镜且没有任何分镜图(关键帧缺)=空串
    expect(shotPreviewName(shot("a", 1, "e", { mediaRef: { kind: "video", path: "v.mp4" } as never }))).toBe("");
    expect(shotPreviewSource(shot("a", 1, "e", { mediaRef: { kind: "video", path: "v.mp4" } as never }))).toBe("");
    expect(shotPreviewName(shot("a", 1))).toBe("");
  });

  it("图片镜主缩略源仍是 mediaRef(行为不变)", () => {
    const withImage = shot("a", 1, "e", { mediaRef: { kind: "image", path: "p.png" } as never });
    expect(shotPreviewSource(withImage)).toBe("p.png");
    expect(shotPreviewName(withImage)).toBe("my-shot-a.jpg");
  });

  it("双帧(09-14 用户裁定:每镜多张图都上屏):帧2 名 -k2.jpg;无帧2=空串", () => {
    const withImage = shot("scene:S 01/02", 1, "chapter-001", { mediaRef: { kind: "image", path: "p.png" } as never });
    expect(shotPreview2Name({ ...withImage, keyframes: [
      { mediaRef: withImage.mediaRef },
      { mediaRef: { kind: "image", path: "project-file://b.png" } },
    ] } as never)).toBe("my-shot-scene_S_01_02-k2.jpg");
    expect(shotPreview2Name(withImage as never)).toBe("");
    expect(shotPreview2Source({ ...withImage, keyframes: [
      { mediaRef: withImage.mediaRef },
      { mediaRef: { kind: "image", path: "project-file://b.png" } },
    ] } as never)).toBe("project-file://b.png");
  });
});

describe("主缩略图版本戳(1201:同路径换图也能刷新)", () => {
  const videoShot = (sha?: string): StoryboardItem => ({
    ...shot("a", 1, "e", {
      mediaRef: { kind: "video", path: "v.mp4" } as never,
      keyframes: [{ frameId: "a-kf-1", inUs: 0, mediaRef: { kind: "image", path: FINAL } }] as never,
    }),
    ...(sha ? { imageReview: { status: "approved", contentSha256: sha } } : {}),
  }) as unknown as StoryboardItem;

  it("无分镜图=空戳;同源同审定戳=同戳;审定内容戳变(同路径换图)=戳变", () => {
    expect(shotPreviewVersion(shot("a", 1))).toBe("");
    expect(shotPreviewVersion(videoShot("a".repeat(64)))).toMatch(/^[0-9a-f]{8}$/);
    expect(shotPreviewVersion(videoShot("a".repeat(64))))
      .toBe(shotPreviewVersion(videoShot("a".repeat(64))));
    expect(shotPreviewVersion(videoShot("a".repeat(64))))
      .not.toBe(shotPreviewVersion(videoShot("b".repeat(64))));
  });

  it("源路径变=戳变", () => {
    const other = shot("a", 1, "e", {
      mediaRef: { kind: "video", path: "v.mp4" } as never,
      keyframes: [{ frameId: "a-kf-1", inUs: 0, mediaRef: { kind: "image", path: `${FINAL}2` } }] as never,
    });
    expect(shotPreviewVersion(other)).not.toBe(shotPreviewVersion(videoShot()));
  });
});
