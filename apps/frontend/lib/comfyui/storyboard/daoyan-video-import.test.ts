// @vitest-environment jsdom
// 导演台 p3 成片导入器测试(1115 实弹 FR,App 侧;1201 候选门改造):
// parse 容错落空表不抛错;匹配镜 fetch→writeBinary(exports/{章}/{镜}/daoyan-p3.mp4)
// →probeMedia→landVideo 候选先落(1201:登记 pending-review 候选+机检,在役
// mediaRef/outputVersion/h3DurationUs/state 逐字段零写=AC1;policy 恒 "full",
// bridgeItemId="daoyan:{镜id}");浮点时长整数化;probe 失败 crypto.subtle 兜底
// sha;幂等=候选 meta.storyboardId+filePath+contentSha256 三对拍(同片重导零
// 新增);同 path 不同 sha=重出→落新候选(旧候选保留,在役零写);unmatched 只
// 报告不落库(D-1);单镜失败不拦其余镜;base 解析失败抛可读错误;默认 deps
// 全链(stub fetch/projectFiles/studioRenderer+真 store 真身落候选)。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DAOYAN_P3_FILENAME,
  importDaoyanChapterVideos,
  parseDaoyanChapterVideosReply,
  type DaoyanVideoImportDeps,
  type DaoyanVideoLandInput,
} from "@/lib/comfyui/storyboard/daoyan-video-import";
import { buildProjectFileUrl } from "@/lib/upscale/project-file-url";
import { useStudioStore } from "@/stores/studio/studio-store";
import type { StoryboardItem, VideoCandidate } from "@/types/studio";

const PROBE_SHA = "probe-sha-0000000000000000000000000000000000000000000000000000000000aa";
const HELLO_SHA = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"; // sha256("hello")

function storyboard(id: string, episodeId = "chapter-001"): StoryboardItem {
  return {
    id,
    episodeId,
    index: 1,
    trackId: `track-${id}`,
    trackKey: `track-${id}`,
    duration: 4,
    prompt: "p",
    videoDesc: "d",
  } as unknown as StoryboardItem;
}

function entry(segId: string): { seg_id: string; filename: string; subfolder: string; url: string; size: number; mtime: number } {
  return {
    seg_id: segId,
    filename: `p3-recavsr-${segId}.mp4`,
    subfolder: `video/导演台/chapter-001/${segId}`,
    url: `/view?filename=p3-recavsr-${segId}.mp4&type=output&subfolder=video%2F%E5%AF%BC%E6%BC%94%E5%8F%B0%2Fchapter-001%2F${segId}`,
    size: 1024,
    mtime: 1_760_000_000_000,
  };
}

function p3Url(projectId: string, segId: string): string {
  return buildProjectFileUrl(projectId, `exports/chapter-001/${segId}/${DAOYAN_P3_FILENAME}`);
}

const initialStudioState = useStudioStore.getState();

/** 注入式 deps 包:默认全通(mock 可逐测覆写),并记录调用。
 *  landVideo 不在基础包里——要测真身(幂等对拍+候选先落)的用例不注入;
 *  要断参数/调用次数的用例经 overrides 注入记录桩。 */
function makeDeps(overrides: Partial<DaoyanVideoImportDeps> = {}) {
  const calls = {
    videoFetches: [] as Array<{ base: string; url: string }>,
    writeBinary: [] as Array<{ projectId: string; relativePath: string }>,
    landVideo: [] as DaoyanVideoLandInput[],
  };
  const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
  const deps: Partial<DaoyanVideoImportDeps> = {
    resolveBase: async () => "http://127.0.0.1:8188",
    fetchListReply: async () => ({ videos: [entry("sb-1"), entry("sb-2")], count: 2 }),
    fetchVideoBytes: async (base, video) => {
      calls.videoFetches.push({ base, url: video.url });
      return bytes;
    },
    writeBinary: async (projectId, relativePath) => {
      calls.writeBinary.push({ projectId, relativePath });
      return { success: true, url: buildProjectFileUrl(projectId, relativePath) };
    },
    probeMedia: async () => ({ sha256: PROBE_SHA, duration: 3.5 }),
    sha256Hex: async () => "fallback-sha",
    ...overrides,
  };
  return { deps, calls, bytes };
}

/** landVideo 记录桩(断参数/次数用;真身行为用例不注入它)。 */
function landVideoStub(landCalls: DaoyanVideoLandInput[]): NonNullable<DaoyanVideoImportDeps["landVideo"]> {
  return async (input) => {
    landCalls.push(input);
    return { status: "landed", candidateId: `cand-${landCalls.length}` };
  };
}

beforeEach(() => {
  useStudioStore.setState(initialStudioState, true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parseDaoyanChapterVideosReply(容错解析)", () => {
  it("畸形输入(非对象/videos 非数组/缺字段条目)容错落空表/剔除,不抛错", () => {
    expect(parseDaoyanChapterVideosReply(null)).toEqual([]);
    expect(parseDaoyanChapterVideosReply(42)).toEqual([]);
    expect(parseDaoyanChapterVideosReply("json")).toEqual([]);
    expect(parseDaoyanChapterVideosReply({})).toEqual([]);
    expect(parseDaoyanChapterVideosReply({ videos: "not-array" })).toEqual([]);
    expect(parseDaoyanChapterVideosReply({ videos: [{ nope: 1 }], error: "x" })).toEqual([]);
    // 缺 seg_id / 缺 url / 空串 → 条目剔除;唯一合法条目保留并归一
    expect(parseDaoyanChapterVideosReply({
      videos: [null, 7, { url: "/view?x=1" }, { seg_id: "sb-1" }, { seg_id: "", url: "/view" }, entry("sb-1")],
    })).toEqual([
      {
        segId: "sb-1",
        url: entry("sb-1").url,
        filename: entry("sb-1").filename,
        subfolder: entry("sb-1").subfolder,
        size: 1024,
        mtime: 1_760_000_000_000,
      },
    ]);
  });
});

describe("importDaoyanChapterVideos(导入链)", () => {
  it("匹配镜走 fetch→writeBinary(exports/{章}/{镜}/daoyan-p3.mp4)→probeMedia→landVideo 每镜恰一次(参数齐)", async () => {
    const landCalls: DaoyanVideoLandInput[] = [];
    const { deps, calls } = makeDeps({ landVideo: landVideoStub(landCalls) });
    const result = await importDaoyanChapterVideos({
      chapterId: "chapter-001",
      projectId: "proj-1",
      storyboards: [storyboard("sb-1"), storyboard("sb-2")],
      deps,
    });
    expect(result).toMatchObject({ updated: 2, unchanged: 0, skippedUnmatched: [], failed: [] });
    expect(calls.videoFetches).toEqual([
      { base: "http://127.0.0.1:8188", url: entry("sb-1").url },
      { base: "http://127.0.0.1:8188", url: entry("sb-2").url },
    ]);
    expect(calls.writeBinary).toEqual([
      { projectId: "proj-1", relativePath: `exports/chapter-001/sb-1/${DAOYAN_P3_FILENAME}` },
      { projectId: "proj-1", relativePath: `exports/chapter-001/sb-2/${DAOYAN_P3_FILENAME}` },
    ]);
    // 1201 候选门:落候选(在役零写在缺省 landVideo 真身内,用例见「默认 deps 全链」)
    expect(landCalls).toEqual([
      { storyboardId: "sb-1", url: p3Url("proj-1", "sb-1"), sha256: PROBE_SHA, durationUs: 3_500_000, projectId: "proj-1" },
      { storyboardId: "sb-2", url: p3Url("proj-1", "sb-2"), sha256: PROBE_SHA, durationUs: 3_500_000, projectId: "proj-1" },
    ]);
  });

  it("probe duration=4.916666(浮点)→durationUs=4916666(整数化,非 frames×41666.67 浮点)", async () => {
    const landCalls: DaoyanVideoLandInput[] = [];
    const { deps } = makeDeps({ probeMedia: async () => ({ sha256: PROBE_SHA, duration: 4.916666 }), landVideo: landVideoStub(landCalls) });
    await importDaoyanChapterVideos({
      chapterId: "chapter-001",
      projectId: "proj-1",
      storyboards: [storyboard("sb-1")],
      deps: { ...deps, fetchListReply: async () => ({ videos: [entry("sb-1")], count: 1 }) },
    });
    expect(landCalls[0]!.durationUs).toBe(4_916_666);
  });

  it("probe 失败→crypto.subtle.digest 兜底 sha 仍入参,durationUs=undefined", async () => {
    const bytes = new TextEncoder().encode("hello").buffer;
    const landCalls: DaoyanVideoLandInput[] = [];
    const result = await importDaoyanChapterVideos({
      chapterId: "chapter-001",
      projectId: "proj-1",
      storyboards: [storyboard("sb-1")],
      deps: {
        resolveBase: async () => "http://127.0.0.1:8188",
        fetchListReply: async () => ({ videos: [entry("sb-1")], count: 1 }),
        fetchVideoBytes: async () => bytes,
        probeMedia: async () => null,
        writeBinary: async () => ({ success: true }),
        landVideo: async (input) => {
          landCalls.push(input);
          return { status: "landed" };
        },
        // sha256Hex 不注入:走默认 crypto.subtle.digest(环境已探明可用)
      },
    });
    expect(result.updated).toBe(1);
    expect(landCalls[0]!.sha256).toBe(HELLO_SHA);
    expect(landCalls[0]!.durationUs).toBeUndefined();
    expect(landCalls[0]!.url).toBe(p3Url("proj-1", "sb-1"));
  });

  it("1201 幂等:同 storyboardId+filePath+contentSha256 候选已在→unchanged 零新增(缺省 landVideo)", async () => {
    useStudioStore.setState({ storyboards: [storyboard("sb-1")] as never });
    const existing: VideoCandidate = {
      id: "h3-sb-1-1",
      trackId: "track-sb-1",
      provider: "h3-comfyui",
      state: "pending-review",
      filePath: p3Url("proj-1", "sb-1"),
      meta: { storyboardId: "sb-1", policy: "full", contentSha256: PROBE_SHA },
      createdAt: 1,
    };
    useStudioStore.setState({ videoCandidates: [existing] as never });
    const { deps } = makeDeps({ fetchListReply: async () => ({ videos: [entry("sb-1")], count: 1 }) });
    const result = await importDaoyanChapterVideos({
      chapterId: "chapter-001",
      projectId: "proj-1",
      storyboards: useStudioStore.getState().storyboards,
      deps,
    });
    expect(result.updated).toBe(0);
    expect(result.unchanged).toBe(1);
    // 候选零新增(同片重导不重复登记)
    expect(useStudioStore.getState().videoCandidates).toHaveLength(1);
  });

  it("1201 p3 重出(同 path 不同 sha)→落新候选,旧候选保留,在役五字段逐字段零写(AC1)", async () => {
    const shot = {
      ...storyboard("sb-1"),
      outputVersion: 2,
      mediaRef: {
        kind: "video" as const,
        path: p3Url("proj-1", "sb-1"),
        contentSha256: "old-sha",
      },
      h3DurationUs: 1_000_000,
      h3AudioPolicy: "ambient" as const,
    };
    const oldCandidate: VideoCandidate = {
      id: "h3-sb-1-1",
      trackId: "track-sb-1",
      provider: "h3-comfyui",
      state: "rejected",
      filePath: p3Url("proj-1", "sb-1"),
      meta: { storyboardId: "sb-1", policy: "full", contentSha256: "old-sha" },
      createdAt: 1,
    };
    useStudioStore.setState({ storyboards: [shot as never], videoCandidates: [oldCandidate] as never });
    const before = useStudioStore.getState().storyboards[0]!;
    const { deps } = makeDeps({ fetchListReply: async () => ({ videos: [entry("sb-1")], count: 1 }) });
    const result = await importDaoyanChapterVideos({
      chapterId: "chapter-001",
      projectId: "proj-1",
      storyboards: useStudioStore.getState().storyboards,
      deps,
    });
    expect(result.updated).toBe(1);
    expect(result.unchanged).toBe(0);
    const after = useStudioStore.getState();
    // 旧候选保留(版本史完整)+新候选登记
    expect(after.videoCandidates).toHaveLength(2);
    const fresh = after.videoCandidates.find((item) => item.id === "h3-sb-1-2")!;
    expect(fresh.state).toBe("pending-review");
    expect(fresh.filePath).toBe(p3Url("proj-1", "sb-1"));
    expect(fresh.meta?.policy).toBe("full");
    expect(fresh.meta?.bridgeItemId).toBe("daoyan:sb-1");
    expect(fresh.meta?.storyboardId).toBe("sb-1");
    expect(fresh.meta?.originProjectId).toBe("proj-1");
    expect(fresh.meta?.landingDurationUs).toBe(3_500_000);
    // 在役五字段逐字段零写(AC1:导入器不再直写分镜)
    const afterShot = after.storyboards.find((item) => item.id === "sb-1")!;
    expect(afterShot.mediaRef).toEqual(before.mediaRef);
    expect(afterShot.outputVersion).toBe(2);
    expect(afterShot.h3DurationUs).toBe(1_000_000);
    expect(afterShot.h3AudioPolicy).toBe("ambient");
    expect(afterShot.audioMix).toBe(before.audioMix);
  });

  it("seg_id 无匹配分镜或 episodeId≠chapterId→入 skippedUnmatched、不落候选不写分镜", async () => {
    const otherChapter = storyboard("sb-9", "chapter-999");
    useStudioStore.setState({ storyboards: [storyboard("sb-1"), otherChapter] as never });
    const before = useStudioStore.getState().storyboards.slice();
    const landCalls: DaoyanVideoLandInput[] = [];
    const { deps, calls } = makeDeps({
      fetchListReply: async () => ({ videos: [entry("sb-gone"), entry("sb-9")], count: 2 }),
      landVideo: landVideoStub(landCalls),
    });
    const result = await importDaoyanChapterVideos({
      chapterId: "chapter-001",
      projectId: "proj-1",
      storyboards: useStudioStore.getState().storyboards,
      deps,
    });
    expect(result.updated).toBe(0);
    expect(result.skippedUnmatched).toEqual([
      { segId: "sb-gone", reason: "分镜不在册" },
      { segId: "sb-9", reason: "分镜属他章(chapter-999)" },
    ]);
    expect(calls.videoFetches).toHaveLength(0);
    expect(calls.writeBinary).toHaveLength(0);
    expect(landCalls).toHaveLength(0);
    // store 分镜清单原样(D-1:unmatched 零落库)
    expect(useStudioStore.getState().storyboards).toEqual(before);
    expect(useStudioStore.getState().videoCandidates).toHaveLength(0);
  });

  it("单镜 fetch 失败→failed[] 记行不抛错,其余镜继续落候选", async () => {
    const landCalls: DaoyanVideoLandInput[] = [];
    const { deps } = makeDeps({
      fetchVideoBytes: async (_base, video) => {
        if (video.segId === "sb-1") throw new Error("下载炸了");
        return new Uint8Array([9]).buffer;
      },
      landVideo: landVideoStub(landCalls),
    });
    const result = await importDaoyanChapterVideos({
      chapterId: "chapter-001",
      projectId: "proj-1",
      storyboards: [storyboard("sb-1"), storyboard("sb-2")],
      deps,
    });
    expect(result.updated).toBe(1);
    expect(result.failed).toEqual([{ segId: "sb-1", reason: "下载炸了" }]);
    expect(landCalls.map((row) => row.storyboardId)).toEqual(["sb-2"]);
  });

  it("引擎 base 解析失败→抛可读错误(入口 toast)", async () => {
    const { deps } = makeDeps({ resolveBase: async () => "" });
    await expect(importDaoyanChapterVideos({
      chapterId: "chapter-001",
      projectId: "proj-1",
      storyboards: [storyboard("sb-1")],
      deps,
    })).rejects.toThrow("引擎地址解析失败");
    const { deps: throwing } = makeDeps({
      resolveBase: async () => {
        throw new Error("引擎客户端不可用(仅桌面应用支持导入导演台视频)");
      },
    });
    await expect(importDaoyanChapterVideos({
      chapterId: "chapter-001",
      projectId: "proj-1",
      storyboards: [storyboard("sb-1")],
      deps: throwing,
    })).rejects.toThrow("引擎客户端不可用");
  });

  it("默认 deps 全链:fetch 清单/下载 URL 形状+projectFiles 桥+studioRenderer 探测+真 store 候选先落(在役零写+机检挂点)", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/my_daoyan/chapter_videos")) {
        return new Response(JSON.stringify({ videos: [entry("sb-1")], count: 1 }), { status: 200 });
      }
      return new Response(new Uint8Array([7, 7, 7]), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const writeBinary = vi.fn(async () => ({ success: true as const }));
    vi.stubGlobal("projectFiles", { writeBinary });
    vi.stubGlobal("studioRenderer", {
      probeMedia: async () => ({ path: "x", sizeBytes: 3, mtimeMs: 1, sha256: PROBE_SHA, duration: 4.916666, streams: [] }),
    });
    useStudioStore.setState({ storyboards: [storyboard("sb-1")] as never });

    const result = await importDaoyanChapterVideos({
      chapterId: "chapter-001",
      projectId: "proj-1",
      storyboards: useStudioStore.getState().storyboards,
      deps: { resolveBase: async () => "http://127.0.0.1:8188" },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]![0])).toBe("http://127.0.0.1:8188/my_daoyan/chapter_videos?chapter=chapter-001");
    expect(String(fetchMock.mock.calls[1]![0])).toBe(`http://127.0.0.1:8188${entry("sb-1").url}`);
    expect(writeBinary).toHaveBeenCalledWith({
      projectId: "proj-1",
      relativePath: "exports/chapter-001/sb-1/daoyan-p3.mp4",
      bytes: expect.any(ArrayBuffer),
    });
    expect(result).toMatchObject({ updated: 1, unchanged: 0, failed: [] });
    // 1201 候选门:真身落 pending-review 候选(缺省 landVideo)+机检挂点跑过
    const candidates = useStudioStore.getState().videoCandidates;
    expect(candidates).toHaveLength(1);
    const candidate = candidates[0]!;
    expect(candidate.state).toBe("pending-review");
    expect(candidate.provider).toBe("h3-comfyui");
    expect(candidate.filePath).toBe(p3Url("proj-1", "sb-1"));
    expect(candidate.meta?.policy).toBe("full");
    expect(candidate.meta?.bridgeItemId).toBe("daoyan:sb-1");
    expect(candidate.meta?.storyboardId).toBe("sb-1");
    expect(candidate.meta?.originProjectId).toBe("proj-1");
    expect(candidate.meta?.landingDurationUs).toBe(4_916_666);
    // 机检(probeMedia 桩在)登记指纹=登记文件 sha;probeVideo/extract 桥缺=未检
    expect(candidate.meta?.contentSha256).toBe(PROBE_SHA);
    expect((candidate.meta?.machineCheck as { status?: string } | undefined)?.status).toBe("unchecked");
    // AC1:分镜在役字段逐字段零写(导入不再直写 mediaRef/outputVersion/h3DurationUs/state/stale)
    const after = useStudioStore.getState().storyboards.find((item) => item.id === "sb-1")!;
    expect(after.mediaRef).toBeUndefined();
    expect(after.outputVersion).toBeUndefined();
    expect(after.h3DurationUs).toBeUndefined();
    expect(after.state).toBeUndefined();
    expect(after.stale).toBeUndefined();
  });
});
