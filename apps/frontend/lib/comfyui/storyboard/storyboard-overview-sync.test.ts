// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

import { beforeEach, describe, expect, it, vi } from "vitest";

const storeState = vi.hoisted(() => ({
  storyboards: [] as unknown[],
  // 09-11 链工作流保鲜:指纹与环节摘要消费的环节计数(mock 照真 store 形状)
  novelChapters: [] as unknown[],
  scriptPlans: [] as unknown[],
  entityExtractions: [] as unknown[],
  productionTracks: [] as unknown[],
}));

vi.mock("@/stores/studio/studio-store", () => ({
  useStudioStore: { getState: () => storeState },
}));

// jsdom 不解码图片,真缩略管线会挂起——mock 成透传 data URL
vi.mock("@/lib/ai/image-transfer", () => ({
  prepareReferenceImageForTransfer: async (source: string) =>
    source.startsWith("data:") ? source : `data:image/jpeg;base64,${source}`,
}));

import {
  ensureStageAssetCoversUploaded,
  invalidateOverviewSyncForEngineStart,
  resetOverviewSyncForTests,
  syncStoryboardOverviewToLibrary,
} from "@/lib/comfyui/storyboard/storyboard-overview-sync";
import type { StageNodePayload } from "@/lib/comfyui/storyboard/storyboard-pipeline-comfy";
import type { StoryboardItem } from "@/types/studio";

function shot(id: string, index: number, mediaRef?: { kind: string; path: string }): StoryboardItem {
  return { id, episodeId: "chapter-001", index, duration: 2, videoDesc: `第${index}镜`, mediaRef } as unknown as StoryboardItem;
}

function makeDeps() {
  const imported: Array<{ name: string; mode: unknown }> = [];
  const uploads: Array<{ name: string; b64: string }> = [];
  const deps = {
    readImageB64: async (url: string) => (url ? "cmF3" : null),
    uploadPreview: async (name: string, b64: string) => {
      uploads.push({ name, b64 });
      return true;
    },
  };
  const transport = {
    importFiles: async (files: Array<{ name: string; content: string }>, mode: unknown) => {
      imported.push(...files.map((file) => ({ name: file.name, mode })));
      // status 用 as const 对齐联合类型(renamed 变体才要 renamedTo)
      return files.map((file) => ({ name: file.name, status: "imported" as const, id: `id-${file.name}` }));
    },
  };
  return { deps, transport, imported, uploads };
}

describe("syncStoryboardOverviewToLibrary(09-10 批9:图片带)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetOverviewSyncForTests();
    storeState.storyboards = [];
  });

  it("带图镜先传缩略(my-shot-*.jpg);零文件形态不导入(09-14 通用化);无图镜零上传", async () => {
    storeState.storyboards = [
      shot("S01-01", 1, { kind: "image", path: "project-file://a.png" }),
      shot("S01-02", 2),
    ];
    const { deps, imported, uploads } = makeDeps();

    await expect(syncStoryboardOverviewToLibrary(deps)).resolves.toBe(true);

    expect(uploads).toEqual([{ name: "my-shot-S01-01.jpg", b64: "cmF3" }]);
    expect(imported).toHaveLength(0); // 零文件形态
    // 双帧(09-14):帧2 存在时加传 my-shot-<id>-k2.jpg
    storeState.storyboards = [
      {
        ...shot("S01-01", 1, { kind: "image", path: "project-file://a.png" }),
        keyframes: [
          { mediaRef: { kind: "image", path: "project-file://a.png" } },
          { mediaRef: { kind: "image", path: "project-file://b.png" } },
        ],
      } as unknown as StoryboardItem,
    ];
    resetOverviewSyncForTests();
    const dualDeps = makeDeps();
    await expect(syncStoryboardOverviewToLibrary(dualDeps.deps)).resolves.toBe(true);
    expect(dualDeps.uploads.map((u) => u.name)).toEqual([
      "my-shot-S01-01.jpg",
      "my-shot-S01-01-k2.jpg",
    ]);
    // 09-11 旧画布迁移:保鲜产物=分镜流程链工作流,落位 0_工作流主线
    expect(imported).toHaveLength(0); // 09-14 通用化:主线零落盘,画布侧模板注入
  });

  it("1201 修复:视频镜(keyframes[0] 存定稿图)上传主缩略,源=关键帧首图;关键帧/审定戳变化触发重传", async () => {
    const videoShot = (path: string, sha?: string) => ({
      ...shot("S01-01", 1, { kind: "video", path: "project-file://v.mp4" }),
      keyframes: [{ frameId: "k1", inUs: 0, mediaRef: { kind: "image", path } }],
      ...(sha ? { imageReview: { status: "approved", contentSha256: sha } } : {}),
    } as unknown as StoryboardItem);
    const read: string[] = [];
    const { uploads } = makeDeps();
    const deps = {
      readImageB64: async (url: string) => { read.push(url); return "cmF3"; },
      uploadPreview: async (name: string, b64: string) => { uploads.push({ name, b64 }); return true; },
    };
    storeState.storyboards = [videoShot("project-file://final-a.png")];
    await syncStoryboardOverviewToLibrary(deps);
    // 旧缺陷:主缩略只在 mediaRef.kind==="image" 时上传,视频镜零上传→分镜面板渲染旧文件
    expect(read).toEqual(["project-file://final-a.png"]);
    expect(uploads.map((u) => u.name)).toEqual(["my-shot-S01-01.jpg"]);

    // 关键帧首图换成新定稿(路径变)→ 重传
    storeState.storyboards = [videoShot("project-file://final-b.png")];
    await syncStoryboardOverviewToLibrary(deps);
    expect(read).toEqual(["project-file://final-a.png", "project-file://final-b.png"]);

    // 同路径但审定内容戳变(局部修件后重新过审)→ 重传
    storeState.storyboards = [videoShot("project-file://final-b.png", "a".repeat(64))];
    await syncStoryboardOverviewToLibrary(deps);
    expect(read).toHaveLength(3);

    // 内容没变 → 指纹守卫照旧:零动作
    await syncStoryboardOverviewToLibrary(deps);
    expect(read).toHaveLength(3);
  });

  it("读图失败不阻断导入(该镜退化为文字卡);指纹守卫=同指纹第二次零动作", async () => {
    storeState.storyboards = [shot("S01-01", 1, { kind: "image", path: "project-file://a.png" })];
    const first = makeDeps();
    first.deps.readImageB64 = async () => null; // 读图失败
    await expect(syncStoryboardOverviewToLibrary(first.deps)).resolves.toBe(true);
    expect(first.uploads).toHaveLength(0);
    expect(first.imported).toHaveLength(0); // 零文件形态

    const second = makeDeps();
    await expect(syncStoryboardOverviewToLibrary(second.deps)).resolves.toBe(true);
    expect(second.imported).toHaveLength(0); // 指纹未变,不再导入
  });

  it("空分镜表=零缩略仍交付载荷回 true(10-14 livefire17 P1:空章语义,宿主重注入门放行)", async () => {
    const buildPayloads = vi.fn(() => [] as StageNodePayload[]);
    const { deps, uploads } = makeDeps();
    await expect(syncStoryboardOverviewToLibrary({ ...deps, buildPayloads })).resolves.toBe(true);
    expect(buildPayloads).toHaveBeenCalledTimes(1); // 载荷交付(buildStageNodePayloadFromState 全 ?? [] 防御,status=empty)
    expect(uploads).toHaveLength(0); // 零缩略:uploadShotPreviews([]) 零循环
  });

  it("09-12 真跑根修:冷引擎期上传失败不钉死——就绪失效指纹后整轮重传", async () => {
    storeState.storyboards = [shot("S01-01", 1, { kind: "image", path: "project-file://a.png" })];
    storeState.entityExtractions = [] as unknown[];
    // 第一轮=引擎冷(上传全败),库导入成功→指纹仍缓存(旧缺陷:从此跳过)
    const cold = makeDeps();
    cold.deps.uploadPreview = async () => false;
    await expect(syncStoryboardOverviewToLibrary(cold.deps)).resolves.toBe(true);
    expect(cold.imported).toHaveLength(0); // 零文件形态

    // 同指纹第二次:零动作(指纹守卫仍成立)
    const skipped = makeDeps();
    skipped.deps.uploadPreview = async () => false;
    await syncStoryboardOverviewToLibrary(skipped.deps);
    expect(skipped.imported).toHaveLength(0);

    // 引擎就绪瞬失效→下一轮整轮重传成功
    invalidateOverviewSyncForEngineStart();
    const warm = makeDeps();
    await expect(syncStoryboardOverviewToLibrary(warm.deps)).resolves.toBe(true);
    expect(warm.uploads).toEqual([{ name: "my-shot-S01-01.jpg", b64: "cmF3" }]);
    expect(warm.imported).toHaveLength(0); // 零文件形态
  });
});

describe("ensureStageAssetCoversUploaded(09-12 v4:autoOpen/保鲜共享封面转换)", () => {
  beforeEach(() => {
    resetOverviewSyncForTests();
  });

  function assetPayload(cover?: string): StageNodePayload[] {
    return [{ key: "assets", assets: [{ name: "独孤剑尘", cover }] } as unknown as StageNodePayload];
  }

  it("app-scheme cover 上传为 my-asset-<URL戳>.jpg 并改写;URL 定名多章节不串图", async () => {
    const { deps, uploads } = makeDeps();
    const payloads = assetPayload("asset-file://role/dugu.png?thumb=1");
    await ensureStageAssetCoversUploaded(payloads, deps);
    expect(uploads).toHaveLength(1);
    expect(uploads[0].name).toMatch(/^my-asset-[0-9a-f]{8}\.jpg$/);
    expect(uploads[0].name).not.toBe("my-asset-1.jpg"); // 位置序号=多章覆盖串图,禁回归
    expect(payloads[0].assets?.[0].cover).toBe(uploads[0].name);

    // 同 cover 第二次(另一章/重开):会话缓存命中,零重传且直接改写
    const again = makeDeps();
    const second = assetPayload("asset-file://role/dugu.png?thumb=1");
    await ensureStageAssetCoversUploaded(second, again.deps);
    expect(again.uploads).toHaveLength(0);
    expect(second[0].assets?.[0].cover).toBe(uploads[0].name);
  });

  it("已是引擎文件名/无 cover/上传失败:保留原值不阻断(字牌降级契约)", async () => {
    const { deps, uploads } = makeDeps();
    const named = assetPayload("my-asset-0123abcd.jpg");
    await ensureStageAssetCoversUploaded(named, deps);
    expect(named[0].assets?.[0].cover).toBe("my-asset-0123abcd.jpg");

    const none = assetPayload(undefined);
    await ensureStageAssetCoversUploaded(none, deps);
    expect(none[0].assets?.[0].cover).toBeUndefined();

    const failing = makeDeps();
    failing.deps.uploadPreview = async () => false;
    const doomed = assetPayload("project-file://x/exports/y.jpg");
    await ensureStageAssetCoversUploaded(doomed, failing.deps);
    expect(doomed[0].assets?.[0].cover).toBe("project-file://x/exports/y.jpg");
    expect(uploads).toHaveLength(0);
  });
});
