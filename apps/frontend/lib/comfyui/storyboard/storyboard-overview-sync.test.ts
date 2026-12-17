// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { notifyRemoteEngineChanged } from "@/lib/studio/engine-line/resolve-engine-base-url";

const engine = vi.hoisted(() => ({
  remote: vi.fn(async () => ({ source: "env", url: null, effective: "http://127.0.0.1:19999" })),
  probe: vi.fn(async (_url: string) => ({ ok: false })),
  status: vi.fn(async () => ({ serviceRunning: true, port: 17000 })),
  upload: vi.fn(async () => ({ accepted: true })),
  write: { version: 0, pending: false },
}));
vi.mock("@/lib/comfyui/comfy/comfy-sidecar-bridge", async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  getRemoteEngine: engine.remote,
  getRemoteEngineWriteState: () => ({ ...engine.write }),
  probeEngineUrl: engine.probe,
}));
vi.mock("@/lib/comfyui/comfy/comfy-engine-client", () => ({
  getComfyEngineClient: () => ({ getEngineStatus: engine.status, uploadBridgeReference: engine.upload }),
}));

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

  it("同一时刻只跑一轮上传，引擎重启前的轮次不能写回指纹", async () => {
    storeState.storyboards = [shot("S01-01", 1, { kind: "image", path: "project-file://a.png" })];
    const { deps, uploads } = makeDeps();
    let uploadStarted!: () => void;
    let releaseUpload!: () => void;
    const started = new Promise<void>((resolve) => { uploadStarted = resolve; });
    const uploadGate = new Promise<void>((resolve) => { releaseUpload = resolve; });
    const first = syncStoryboardOverviewToLibrary({
      ...deps,
      uploadPreview: async (name, b64) => {
        uploadStarted();
        await uploadGate;
        return deps.uploadPreview(name, b64);
      },
    });
    await started;
    const overlapping = syncStoryboardOverviewToLibrary(deps);
    notifyRemoteEngineChanged();
    releaseUpload();
    await expect(overlapping).resolves.toBe(false);
    await expect(first).resolves.toBe(false);
    expect(uploads).toHaveLength(1);
    await expect(syncStoryboardOverviewToLibrary(deps)).resolves.toBe(true);
    expect(uploads).toHaveLength(2);
  });

  it("配置写入开始即作废旧轮，写入完成后才允许新轮上传", async () => {
    storeState.storyboards = [shot("S01-01", 1, { kind: "image", path: "project-file://a.png" })];
    let finishRead!: (value: string) => void;
    const read = new Promise<string>((resolve) => { finishRead = resolve; });
    const uploadPreview = vi.fn(async () => true);
    const oldRound = syncStoryboardOverviewToLibrary({ readImageB64: () => read, uploadPreview });
    engine.write.pending = true;
    engine.write.version += 1;
    try {
      finishRead("cmF3");
      await expect(oldRound).resolves.toBe(false);
      await expect(syncStoryboardOverviewToLibrary({ uploadPreview })).resolves.toBe(false);
      expect(uploadPreview).not.toHaveBeenCalled();
    } finally {
      engine.write.pending = false;
      engine.write.version += 1;
    }
    await expect(syncStoryboardOverviewToLibrary({ readImageB64: async () => "cmF3", uploadPreview })).resolves.toBe(true);
    expect(uploadPreview).toHaveBeenCalledOnce();
  });

  it("环境变量远端不可达时，即使本机健康也不读图或上传", async () => {
    storeState.storyboards = [shot("S01-01", 1, { kind: "image", path: "project-file://a.png" })];
    const readImageB64 = vi.fn(async () => "cmF3");
    await expect(syncStoryboardOverviewToLibrary({ readImageB64 })).resolves.toBe(false);
    expect(engine.probe).toHaveBeenCalledWith("http://127.0.0.1:19999");
    expect(engine.status).not.toHaveBeenCalled();
    expect(readImageB64).not.toHaveBeenCalled();
    expect(engine.upload).not.toHaveBeenCalled();
    engine.probe.mockResolvedValueOnce({ ok: true });
    await expect(syncStoryboardOverviewToLibrary({ readImageB64 })).resolves.toBe(true);
    expect(engine.upload).toHaveBeenCalledOnce();
  });

  it("引擎未就绪时不读图也不发上传，就绪后提交同一批", async () => {
    storeState.storyboards = [shot("S01-01", 1, { kind: "image", path: "project-file://a.png" })];
    const readImageB64 = vi.fn(async () => "cmF3");
    const uploadPreview = vi.fn(async () => true);
    const isEngineReady = vi.fn(async () => false);
    const deps = { isEngineReady, readImageB64, uploadPreview };
    for (let tick = 0; tick < 3; tick++) {
      await expect(syncStoryboardOverviewToLibrary(deps)).resolves.toBe(false);
    }
    expect(readImageB64).not.toHaveBeenCalled();
    expect(uploadPreview).not.toHaveBeenCalled();
    isEngineReady.mockResolvedValue(true);
    invalidateOverviewSyncForEngineStart();
    await expect(syncStoryboardOverviewToLibrary(deps)).resolves.toBe(true);
    expect(uploadPreview).toHaveBeenCalledOnce();
  });

  it("首个上传失败就暂停整批，退避窗口过后再试同一份内容", async () => {
    storeState.storyboards = [
      shot("S01-01", 1, { kind: "image", path: "project-file://a.png" }),
      shot("S01-02", 2, { kind: "image", path: "project-file://b.png" }),
    ];
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
    const readImageB64 = vi.fn(async () => "cmF3");
    const uploadPreview = vi.fn(async () => true).mockResolvedValueOnce(false);
    const deps = { readImageB64, uploadPreview };
    try {
      await expect(syncStoryboardOverviewToLibrary(deps)).resolves.toBe(false);
      expect(readImageB64).toHaveBeenCalledOnce();
      expect(uploadPreview).toHaveBeenCalledOnce();
      clock.mockReturnValue(5_999);
      await expect(syncStoryboardOverviewToLibrary(deps)).resolves.toBe(false);
      expect(uploadPreview).toHaveBeenCalledOnce();
      clock.mockReturnValue(6_000);
      await expect(syncStoryboardOverviewToLibrary(deps)).resolves.toBe(true);
      expect(uploadPreview).toHaveBeenCalledTimes(3);
    } finally {
      clock.mockRestore();
    }
  });

  it("引擎就绪转换立即解除上一次失败的退避", async () => {
    storeState.storyboards = [shot("S01-01", 1, { kind: "image", path: "project-file://a.png" })];
    storeState.entityExtractions = [] as unknown[];
    // 上传失败不能把本轮标成已同步。
    const cold = makeDeps();
    cold.deps.uploadPreview = async () => false;
    await expect(syncStoryboardOverviewToLibrary(cold.deps)).resolves.toBe(false);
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

  it("自动打开画布的旧封面晚返回，不缓存给切换后的引擎", async () => {
    const cover = "asset-file://role/dugu.png?thumb=1";
    let markStarted!: () => void;
    let finish!: (accepted: boolean) => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const reply = new Promise<boolean>((resolve) => { finish = resolve; });
    const oldPayload = assetPayload(cover);
    const { deps, uploads } = makeDeps();
    const oldRound = ensureStageAssetCoversUploaded(oldPayload, {
      ...deps,
      uploadPreview: () => { markStarted(); return reply; },
    });
    await started;
    notifyRemoteEngineChanged();
    finish(true);
    await oldRound;
    expect(oldPayload[0].assets?.[0].cover).toBe(cover);

    const newPayload = assetPayload(cover);
    await ensureStageAssetCoversUploaded(newPayload, deps);
    expect(uploads).toHaveLength(1);
    expect(newPayload[0].assets?.[0].cover).toBe(uploads[0].name);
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

// 1217(1216 收尾档 §10 T2 定因):切回已传过的章不再逐镜重读+重编码+重传——此前首章 19 镜
// 4K 图要三十多秒,章戳在上传完成前不翻(切回 34.7–42.5 秒;正向前切是空章才 4.3 秒)。
describe("镜缩略上传缓存(1217:切章回家不重传)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetOverviewSyncForTests();
    storeState.storyboards = [];
    storeState.novelChapters = [{ id: "chapter-001" }];
  });

  it("同章回来:指纹变但同镜同版本 → 零读盘零重传;换图重传;引擎换代清缓存再传", async () => {
    const imgShot = (path: string) => shot("S01-01", 1, { kind: "image", path });
    storeState.storyboards = [imgShot("project-file://a.png")];
    const read: string[] = [];
    const uploads: Array<{ name: string; b64: string }> = [];
    const deps = {
      readImageB64: async (url: string) => { read.push(url); return "cmF3"; },
      uploadPreview: async (name: string, b64: string) => { uploads.push({ name, b64 }); return true; },
    };
    await expect(syncStoryboardOverviewToLibrary(deps)).resolves.toBe(true);
    expect(read).toEqual(["project-file://a.png"]);
    expect(uploads).toHaveLength(1);

    // 切章回家:章计数进指纹(长度变=指纹变,同步真跑),但同一镜同一版本 → 缓存命中
    storeState.novelChapters = [{ id: "chapter-002" }, { id: "chapter-003" }];
    await expect(syncStoryboardOverviewToLibrary(deps)).resolves.toBe(true);
    expect(read).toHaveLength(1);
    expect(uploads).toHaveLength(1);

    // 换图:源路径变 → 版本戳变 → 重读重传
    storeState.storyboards = [imgShot("project-file://b.png")];
    await expect(syncStoryboardOverviewToLibrary(deps)).resolves.toBe(true);
    expect(read).toEqual(["project-file://a.png", "project-file://b.png"]);
    expect(uploads).toHaveLength(2);

    // 引擎换代(重启):缓存作废,同名同版本也要重传(新引擎 input 里没有)
    invalidateOverviewSyncForEngineStart();
    await expect(syncStoryboardOverviewToLibrary(deps)).resolves.toBe(true);
    expect(read).toHaveLength(3);
    expect(uploads).toHaveLength(3);
  });
});
