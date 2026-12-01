/**
 * 工作台宿主·open 流程行为例(1201 评审修订:契约例全是源码正则,接线与 fail-soft 胶水没有行为例)。
 *
 * 跑法(cwd=apps/):npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/workbench-chapter/
 *
 * 被测件:apps/frontend/electron/main/main-workbench-chapter.ts 的 handleWorkbenchOpen /
 * handleWorkbenchBridgeAction 真函数(只 mock electron 与重装配件;fs/path/校验器/映射器/纯判定全真)。
 * sidecar 用桩 fetch 记录「上下文暂存」载荷;媒体桥用假 media 记录会话登记。
 *
 * 钉面(与 workbench-loader.js 的轮询契约成对——loader 只认本次 openId 的暂存):
 *  O1 成功:片段素材+章共享音频都进白名单,url 全为会话 capability URL;暂存带 openId
 *  O2 拒答:片段素材缺件 → 回 {ok:false,清单},暂存={openId,openFailed,mediaUrls:[]},不建会话
 *  O3 策略(a):章音频缺件 → 逐条剔除+回执可读提示,不拒开
 *  O4 manifest 任一 binding 字段坏 → 结构校验整体不过 → 整批空(不是逐条跳过),仍可开
 *  O5 宿主侧其它打开失败(构建抛错/附会话抛错)→ 同样发布 openFailed 并上抛
 *  O6 动作 note 即 openId(handleWorkbenchBridgeAction 透传;取值面白名单)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeChapterAudioBindingV2, makeChapterManifestV2 } from "@/lib/studio/remotion/remotion-workspace-test-fixtures";
import { validateRemotionChapterManifestV2 } from "@/lib/studio/remotion/remotion-manifest-validation";

const h = vi.hoisted(() => ({
  dataRoot: "",
  stored: null as unknown,
  slots: [] as unknown[],
}));

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));
vi.mock("@rendering/plugins/image_gen/image-gen-runtime-controller", () => ({ LOCAL_IMAGE_BASE_URL: "http://127.0.0.1:17595" }));
vi.mock("../../../electron/ipc/files/file-storage-ipc", () => ({ withFileStorageMutationLock: (_p: string, fn: () => unknown) => fn() }));
vi.mock("../../../electron/ipc/studio/remotion-studio-ipc", () => ({ broadcastRemotionStudioEditingUpdated: vi.fn() }));
vi.mock("../../../electron/main/main-hosted-studio", () => ({ disposeHostedStudio: async () => undefined }));
vi.mock("../../../electron/main/main-paths", () => ({ getDataDir: () => h.dataRoot }));
vi.mock("../../../electron/main/main-chapter-projection", () => ({
  isRecord: (value: unknown) => typeof value === "object" && value !== null && !Array.isArray(value),
  readEditingProjectSnapshot: async () => h.stored,
  readRemotionCurrentShotSlots: async () => h.slots,
}));

import {
  handleWorkbenchBridgeAction,
  handleWorkbenchOpen,
  resetWorkbenchChapterSessionForTests,
  bindWorkbenchChapterRuntime,
} from "../../../electron/main/main-workbench-chapter";
import type { MediaBridgeServer } from "@rendering/plugins/remotion/media-bridge/media-bridge-server";

const PROJECT_ID = "project-a";
const CHAPTER_ID = "chapter-001";

/** 假媒体桥:记录会话登记;buildUrls 给 capability URL 形态的地址;可让 register 抛错 */
function fakeMedia(options: { registerThrows?: Error } = {}) {
  const registered: Array<{ assetId: string; path: string }> = [];
  const session = {
    register(assetId: string, absolutePath: string) {
      if (options.registerThrows) throw options.registerThrows;
      registered.push({ assetId, path: absolutePath });
    },
  };
  const media = {
    listen: vi.fn(async () => undefined),
    createSession: vi.fn(() => session),
    revokeSession: vi.fn(),
    buildUrls: vi.fn((_session: unknown, assetIds: string[]) => assetIds.map((assetId) => ({ assetId, url: `http://127.0.0.1:49152/cap/${assetId}` }))),
  };
  return { media: media as unknown as MediaBridgeServer, mediaMock: media, registered };
}

type ClipSpec = { id: string; name: string; path: string };

/** 存盘章节工程最小形状(open 流程只读 clips[].source.path/kind 与 clip.name) */
const storedProject = (clips: ClipSpec[]) => ({
  schemaVersion: 1,
  id: `editing-${CHAPTER_ID}-workbench`,
  projectId: PROJECT_ID,
  episodeId: CHAPTER_ID,
  name: `${CHAPTER_ID} 自动剪辑`,
  revision: 27,
  sourceSnapshotHash: "a".repeat(64),
  createdBy: "auto",
  manuallyEdited: false,
  stale: false,
  renderSettings: { fps: 30, width: 1920, height: 1080, codec: "h264", subtitleMode: "none", loudnessLufs: -16, truePeakDbtp: -1 },
  tracks: [],
  clips: clips.map((clip, index) => ({
    id: clip.id, trackId: "t-video", name: clip.name,
    source: { kind: "storyboardVideo", path: clip.path, evidence: {} },
    startUs: index * 1_000_000, durationUs: 1_000_000, trimStartUs: 0, speed: 1, volume: 1, muted: false,
  })),
  transitions: [], effects: [], proposals: [], createdAt: 1, updatedAt: 1,
});

const sha = (digit: number) => String(digit).repeat(64);

describe("工作台宿主·open 流程(1201 评审修订)", () => {
  let tmp: string;
  let stashPosts: Array<Record<string, unknown>>;
  let fetchMock: ReturnType<typeof vi.fn>;
  let clipFiles: ClipSpec[];
  let projectRoot: string;
  const audioRel = (digit: number) => `remotion/audio/${CHAPTER_ID}/shared/bgm/${sha(digit)}.wav`;

  /** 5 条 bgm 的合法章 manifest(仓内夹具造,结构校验过) */
  const fiveBindingManifest = async () => {
    const manifest = await makeChapterManifestV2();
    const bindings = [];
    for (let i = 1; i <= 5; i += 1) {
      bindings.push(await makeChapterAudioBindingV2({
        bindingId: `bgm-${CHAPTER_ID}-seg${i}`,
        sourceFingerprint: sha(i),
        chapterStartUs: (i - 1) * 45_000_000,
        durationUs: 45_000_000,
        sourceDurationUs: 50_000_000, // 绑定范围不得超出源时长(校验器钉)
      }));
    }
    return { ...manifest, projectId: PROJECT_ID, chapterId: CHAPTER_ID, sharedAudioBindings: bindings };
  };

  const writeAudio = (digits: number[]) => {
    for (const digit of digits) {
      const file = path.join(projectRoot, audioRel(digit));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, "RIFF");
    }
  };

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wb-open-flow-"));
    h.dataRoot = tmp;
    projectRoot = path.join(tmp, "_p", PROJECT_ID);
    const clipDir = path.join(tmp, "clips");
    fs.mkdirSync(clipDir, { recursive: true });
    clipFiles = [1, 2].map((i) => {
      const file = path.join(clipDir, `s0${i}.mp4`);
      fs.writeFileSync(file, "mp4");
      return { id: `c${i}`, name: `镜头 ${i}`, path: file };
    });
    h.stored = storedProject(clipFiles);
    h.slots = [];
    stashPosts = [];
    fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      if (init?.method === "POST" && String(url).endsWith("/comfy/bridge/workbench/context")) {
        stashPosts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return { status: 200, json: async () => ({ stashed: true }) };
      }
      throw new Error(`测试未预料的请求:${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    bindWorkbenchChapterRuntime({ getControlToken: () => "test-token" });
  });

  afterEach(() => {
    resetWorkbenchChapterSessionForTests();
    vi.unstubAllGlobals();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("O1 成功:片段 2 条+章音频 5 条都进白名单,url 全为会话 capability URL;暂存带 openId;会话登记 7 条", async () => {
    writeAudio([1, 2, 3, 4, 5]);
    const manifest = await fiveBindingManifest();
    // 夹具本身须是合法 manifest
    expect(validateRemotionChapterManifestV2(manifest).success).toBe(true);
    const { media, mediaMock, registered } = fakeMedia();
    const reply = await handleWorkbenchOpen(PROJECT_ID, CHAPTER_ID, { media, readChapterManifest: async () => manifest, openId: "open-42" });
    expect(reply).toEqual({ ok: true, message: "工作台上下文已就绪(revision 基线 27)" });
    expect(stashPosts).toHaveLength(1);
    const stash = stashPosts[0]!;
    expect(stash.openId).toBe("open-42");
    expect(stash.openFailed).toBeUndefined();
    const mediaUrls = stash.mediaUrls as Array<{ path: string; url: string; kind: string; label: string }>;
    expect(mediaUrls.filter((entry) => entry.kind === "video")).toHaveLength(2);
    const audio = mediaUrls.filter((entry) => entry.kind === "audio");
    expect(audio).toHaveLength(5);
    expect(audio.map((entry) => entry.label)).toEqual(["背景音乐 1", "背景音乐 2", "背景音乐 3", "背景音乐 4", "背景音乐 5"]);
    // 每条都是会话登记后回填的 capability URL
    for (const entry of mediaUrls) expect(entry.url).toMatch(/^http:\/\/127\.0\.0\.1:49152\/cap\/wb-\d+-[0-9a-f]+$/);
    expect(audio.every((entry) => entry.path.startsWith(projectRoot))).toBe(true);
    expect((stash.chapterAudio as unknown[]).length).toBe(5);
    expect(registered).toHaveLength(7);
    expect(mediaMock.createSession).toHaveBeenCalledTimes(1);
    // 请求本身:POST 上下文暂存端点,带令牌
    expect(String(fetchMock.mock.calls[0]![0])).toBe("http://127.0.0.1:17595/comfy/bridge/workbench/context");
  });

  it("O2 拒答:片段素材缺 1 件 → 回 {ok:false,逐条清单};暂存={openId,openFailed,mediaUrls:[]},不建会话", async () => {
    writeAudio([1, 2, 3, 4, 5]);
    fs.rmSync(clipFiles[1]!.path);
    const { media, mediaMock } = fakeMedia();
    const reply = await handleWorkbenchOpen(PROJECT_ID, CHAPTER_ID, { media, readChapterManifest: async () => fiveBindingManifest(), openId: "open-43" });
    expect(reply.ok).toBe(false);
    expect(reply.message).toMatch(/本章有 1\/2 条素材盘上不存在或为空,工作台无法打开/);
    expect(reply.message).toContain(`镜头 2(video;盘上不存在)`);
    expect(reply.message).toContain("处置:");
    expect(stashPosts).toHaveLength(1);
    const stash = stashPosts[0]!;
    expect(stash.openId).toBe("open-43");
    expect(stash.openFailed).toEqual({ message: reply.message });
    expect(stash.mediaUrls).toEqual([]);
    expect(stash.originProjectId).toBe(PROJECT_ID);
    expect(stash.originEpisodeId).toBe(CHAPTER_ID);
    expect(mediaMock.createSession).not.toHaveBeenCalled();
    expect(mediaMock.listen).not.toHaveBeenCalled();
  });

  it("O3 策略(a):章音频缺 1 件 → 该条剔除+回执可读提示,不拒开;片段素材与其余音频照常登记", async () => {
    writeAudio([1, 2, 4, 5]); // 缺第 3 条
    const { media, registered } = fakeMedia();
    const reply = await handleWorkbenchOpen(PROJECT_ID, CHAPTER_ID, { media, readChapterManifest: async () => fiveBindingManifest(), openId: "open-44" });
    expect(reply.ok).toBe(true);
    expect(reply.message).toBe("工作台上下文已就绪(revision 基线 27);1 条章共享音频盘上缺失,已跳过:背景音乐 3");
    const stash = stashPosts[0]!;
    expect(stash.openFailed).toBeUndefined();
    const audio = (stash.mediaUrls as Array<{ kind: string; label: string }>).filter((entry) => entry.kind === "audio");
    expect(audio.map((entry) => entry.label)).toEqual(["背景音乐 1", "背景音乐 2", "背景音乐 4", "背景音乐 5"]);
    expect(registered).toHaveLength(6);
    expect(registered.some((entry) => entry.path.endsWith(`${sha(3)}.wav`))).toBe(false);
  });

  it("O4 坏字段:manifest 任一 binding 字段坏 → 结构校验整体不过 → chapterAudio 整批空(不是逐条跳过),仍可开", async () => {
    writeAudio([1, 2, 3, 4, 5]);
    const manifest = await fiveBindingManifest();
    const corrupted = { ...manifest, sharedAudioBindings: manifest.sharedAudioBindings.map((binding, index) => (index === 2 ? { ...binding, volume: "loud" } : binding)) };
    expect(validateRemotionChapterManifestV2(corrupted).success).toBe(false);
    const { media, registered } = fakeMedia();
    const reply = await handleWorkbenchOpen(PROJECT_ID, CHAPTER_ID, { media, readChapterManifest: async () => corrupted, openId: "open-45" });
    expect(reply).toEqual({ ok: true, message: "工作台上下文已就绪(revision 基线 27)" });
    const stash = stashPosts[0]!;
    expect(stash.chapterAudio).toEqual([]);
    expect((stash.mediaUrls as Array<{ kind: string }>).filter((entry) => entry.kind === "audio")).toEqual([]);
    expect(registered).toHaveLength(2);
    // 缺 manifest / 读 manifest 抛错:同样空数组
    const none = fakeMedia();
    await handleWorkbenchOpen(PROJECT_ID, CHAPTER_ID, { media: none.media, readChapterManifest: async () => undefined, openId: "o" });
    await handleWorkbenchOpen(PROJECT_ID, CHAPTER_ID, { media: none.media, readChapterManifest: async () => { throw new Error("EACCES"); }, openId: "o" });
    expect(stashPosts.slice(1).map((stash) => stash.chapterAudio)).toEqual([[], []]);
  });

  it("O5 宿主侧其它打开失败:上下文构建抛错 / 附会话抛错 → 发布 {openId,openFailed} 后上抛(渲染层照旧 toast.error)", async () => {
    writeAudio([1]);
    const { media } = fakeMedia();
    h.stored = null; // 无存盘工程、无分镜 → buildWorkbenchChapterContext 抛错
    await expect(handleWorkbenchOpen(PROJECT_ID, CHAPTER_ID, { media, openId: "open-46" })).rejects.toThrow(/本章还没有分镜数据/);
    expect(stashPosts).toHaveLength(1);
    expect(stashPosts[0]!.openId).toBe("open-46");
    expect(stashPosts[0]!.openFailed).toEqual({ message: "本章还没有分镜数据,工作台无从剪辑(先完成分镜生产)" });
    // 附会话抛错(如登记时 ENOENT 竞态)
    h.stored = storedProject(clipFiles);
    const broken = fakeMedia({ registerThrows: Object.assign(new Error("ENOENT: no such file or directory, stat 'x.mp4'"), { code: "ENOENT" }) });
    await expect(handleWorkbenchOpen(PROJECT_ID, CHAPTER_ID, { media: broken.media, openId: "open-47" })).rejects.toThrow(/ENOENT/);
    expect(stashPosts[1]!.openId).toBe("open-47");
    expect(String((stashPosts[1]!.openFailed as { message: string }).message)).toMatch(/^工作台媒体会话建立失败:ENOENT/);
  });

  it("O6 动作 note 即 openId:handleWorkbenchBridgeAction 把 workbench-open 的 note 透传;取值面外的 note 当作无 openId", async () => {
    writeAudio([1]);
    const { media } = fakeMedia();
    bindWorkbenchChapterRuntime({ getControlToken: () => "test-token", media }); // 桥动作入口不传 media,用运行时装配的那份
    const reply = await handleWorkbenchBridgeAction({ kind: "workbench-open", note: "wb-open-abc123-7", originProjectId: PROJECT_ID, originEpisodeId: CHAPTER_ID });
    expect(reply.ok).toBe(true);
    expect(stashPosts[0]!.openId).toBe("wb-open-abc123-7");
    await handleWorkbenchOpen(PROJECT_ID, CHAPTER_ID, { media, openId: "bad id/with slash" });
    expect(stashPosts[1]!.openId).toBeUndefined();
    await handleWorkbenchOpen(PROJECT_ID, CHAPTER_ID, { media });
    expect(stashPosts[2]!.openId).toBeUndefined();
  });
});
