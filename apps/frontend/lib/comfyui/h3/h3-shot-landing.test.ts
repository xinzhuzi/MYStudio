// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

// 1201 候选门:落账真身改「候选先落」——landH3ShotVideo 只登记 pending-review
// 候选(在役五字段逐字段不动,AC1);提升写形状抽成 buildH3VideoPromotionUpdates
// 纯函数(=1201 前直落在 updateStoryboard 里的五字段逐字同源);存量回流域幂等键
// 改按候选 filePath 对拍 + 机检 await。resolveLandingAudioMix 分档用例组原样保留。
import { beforeEach, describe, expect, it } from "vitest";

import {
  buildH3VideoPromotionUpdates,
  landFireArchiveH3Videos,
  landH3ShotVideo,
  pairFireArchiveH3Videos,
  probeH3VideoDurationUs,
  resolveLandingAudioMix,
  type FireArchiveMediaEntryInput,
} from "@/lib/comfyui/h3/h3-shot-landing";
import { useStudioStore } from "@/stores/studio/studio-store";
import { snapH3LengthFrames } from "@/lib/comfyui/h3/h3-shot-prompt";
import type { StoryboardItem } from "@/types/studio";

function shot(partial: Partial<StoryboardItem> & { id: string; index: number }): StoryboardItem {
  return {
    episodeId: "chapter-001",
    trackKey: `track-${partial.index}`,
    trackId: `track-${partial.index}`,
    duration: 6,
    prompt: "剑修立于竹林。",
    videoDesc: "剑修立于竹林。",
    lines: partial.lines ?? "独孤剑尘：台词。",
    state: "ready",
    ...partial,
  } as StoryboardItem;
}

const SHOTS = [
  shot({ id: "sb-1", index: 1, mediaRef: { kind: "image", path: "p1" } }),
  shot({ id: "sb-2", index: 2, mediaRef: { kind: "image", path: "p2" }, lines: "旁白行无冒号。" }),
  shot({ id: "sb-3", index: 3, mediaRef: { kind: "video", path: "old.mp4" } }),
];

beforeEach(() => {
  useStudioStore.setState({ storyboards: [...SHOTS], videoCandidates: [] } as never, false);
});

describe("landH3ShotVideo(落账正门:候选先落,在役零写,AC1)", () => {
  it("在役五字段逐字段不动+新增一条 pending-review 候选含 meta.landingDurationUs/landingAudioMix", () => {
    const before = useStudioStore.getState().storyboards.find((item) => item.id === "sb-1");
    const candidateId = landH3ShotVideo({
      storyboardId: "sb-1",
      url: "project-file://p1/media/ai-video/2026-11/a.mp4",
      policy: "full",
      h3DurationUs: 5_166_666,
      bridgeItemId: 91,
      originProjectId: "p1",
    });
    expect(candidateId).toBe("h3-sb-1-1");
    const after = useStudioStore.getState().storyboards.find((item) => item.id === "sb-1");
    // AC1:五字段改前改后逐字段同值
    expect(after?.mediaRef).toEqual(before?.mediaRef);
    expect(after?.outputVersion).toBe(before?.outputVersion);
    expect(after?.h3DurationUs).toBe(before?.h3DurationUs);
    expect(after?.h3AudioPolicy).toBe(before?.h3AudioPolicy);
    expect(after?.audioMix).toBe(before?.audioMix);
    const candidate = useStudioStore.getState().videoCandidates[0];
    expect(candidate).toMatchObject({
      id: "h3-sb-1-1",
      trackId: "track-1",
      provider: "h3-comfyui",
      filePath: "project-file://p1/media/ai-video/2026-11/a.mp4",
      state: "pending-review",
      meta: {
        policy: "full",
        bridgeItemId: 91,
        originProjectId: "p1",
        storyboardId: "sb-1",
        landingDurationUs: 5_166_666,
        landingAudioMix: "h3-baked", // full 且未显式设混音的登记快照(Q6 分档判据同源)
      },
    });
  });

  it("ambient 登记快照 undefined;用户已设混音快照 undefined(不覆写);候选 id 对存量重数防撞", () => {
    useStudioStore.setState({
      storyboards: [SHOTS[0]!, shot({ id: "sb-2", index: 2, audioMix: "tts-stack", lines: "旁白行无冒号。" }), SHOTS[2]!],
      videoCandidates: [{
        id: "h3-sb-2-1", trackId: "track-2", provider: "h3-comfyui",
        filePath: "project-file://p1/old.mp4", state: "ready",
        meta: { policy: "full", storyboardId: "sb-2" }, createdAt: 1,
      }],
    } as never, false);
    const before1 = useStudioStore.getState().storyboards.find((item) => item.id === "sb-1");
    const idAmbient = landH3ShotVideo({
      storyboardId: "sb-1", url: "project-file://p1/a2.mp4", policy: "ambient", bridgeItemId: "backfill:sb-1",
    });
    expect(idAmbient).toBe("h3-sb-1-1");
    const after1 = useStudioStore.getState().storyboards.find((item) => item.id === "sb-1");
    expect(after1?.audioMix).toBe(before1?.audioMix); // 在役不动(原期望 undefined)
    const candidate1 = useStudioStore.getState().videoCandidates.find((entry) => entry.id === "h3-sb-1-1");
    expect(candidate1?.state).toBe("pending-review");
    expect(candidate1?.meta?.landingAudioMix).toBeUndefined(); // ambient 纯张嘴镜=缺省语义
    const idSecond = landH3ShotVideo({
      storyboardId: "sb-2", url: "project-file://p1/a3.mp4", policy: "full", bridgeItemId: 92,
    });
    expect(idSecond).toBe("h3-sb-2-2"); // 存量 1 条 → 重数 2 防撞
    const after2 = useStudioStore.getState().storyboards.find((item) => item.id === "sb-2");
    expect(after2?.audioMix).toBe("tts-stack"); // 用户已设,在役不动
    const candidate2 = useStudioStore.getState().videoCandidates.find((entry) => entry.id === "h3-sb-2-2");
    expect(candidate2?.meta?.landingAudioMix).toBeUndefined(); // 已显式设混音→快照 undefined
    expect(candidate2?.state).toBe("pending-review");
  });

  it("分镜不在 store=返回 null 零写", () => {
    expect(landH3ShotVideo({ storyboardId: "sb-x", url: "u", policy: "full", bridgeItemId: 1 })).toBeNull();
    expect(useStudioStore.getState().videoCandidates).toHaveLength(0);
  });
});

describe("probeH3VideoDurationUs(主进程探测降级)", () => {
  it("桥不可用(jsdom 无 studioRenderer)→null 不抛错", async () => {
    await expect(probeH3VideoDurationUs("project-file://p1/a.mp4")).resolves.toBeNull();
  });
});

describe("buildH3VideoPromotionUpdates(提升写形状=1201 前直落五字段逐字同源)", () => {
  it("full+未设混音→h3-baked;五字段与改动前直落期望一致(原 :46-71)", () => {
    const updates = buildH3VideoPromotionUpdates(
      { outputVersion: undefined, audioMix: undefined, lines: "独孤剑尘：台词。" },
      { url: "project-file://p1/media/ai-video/2026-11/a.mp4", policy: "full", h3DurationUs: 5_166_666 },
    );
    expect(updates.mediaRef).toEqual({ kind: "video", path: "project-file://p1/media/ai-video/2026-11/a.mp4" });
    expect(updates.outputVersion).toBe(1);
    expect(updates.h3DurationUs).toBe(5_166_666);
    expect(updates.h3AudioPolicy).toBe("full");
    expect(updates.audioMix).toBe("h3-baked"); // Q6:full 且未显式设混音
  });

  it("ambient 旁白镜→mixed;outputVersion 在既有值上+1;非 full 窄化 ambient", () => {
    const updates = buildH3VideoPromotionUpdates(
      { outputVersion: 2, audioMix: undefined, lines: "旁白：雨声压低。" },
      { url: "project-file://p1/media/ai-video/2026-11/v2.mp4", policy: "ambient", h3DurationUs: 3_000_000 },
    );
    expect(updates.audioMix).toBe("mixed"); // 旁白镜 ambient→mixed(环境声垫底)
    expect(updates.outputVersion).toBe(3);
    expect(updates.h3AudioPolicy).toBe("ambient");
  });

  it("已设 tts-stack→不写 audioMix(不覆写,10-27 Q6 口径)", () => {
    const updates = buildH3VideoPromotionUpdates(
      { outputVersion: 1, audioMix: "tts-stack", lines: "独孤剑尘：台词。" },
      { url: "project-file://p1/tts.mp4", policy: "full", h3DurationUs: 1_000_000 },
    );
    expect(updates.audioMix).toBeUndefined();
    expect("audioMix" in updates).toBe(false);
  });

  it.each([0, -1, 5.5, Number.NaN, undefined])("假时长 %p → h3DurationUs 守卫拒为 undefined", (bad) => {
    const updates = buildH3VideoPromotionUpdates(
      { outputVersion: 0, audioMix: undefined, lines: "" },
      { url: "project-file://p1/a.mp4", policy: "ambient", h3DurationUs: bad },
    );
    expect(updates.h3DurationUs).toBeUndefined();
  });
});

describe("resolveLandingAudioMix(1201 落账按通道分档)", () => {
  it("只有张嘴行+full→h3-baked(既有口径不变)", () => {
    expect(resolveLandingAudioMix({ lines: "独孤剑尘：台词。", audioMix: undefined }, "full")).toBe("h3-baked");
  });

  it("只有旁白行+ambient→mixed(环境声垫底+声线轨)", () => {
    expect(resolveLandingAudioMix({ lines: "旁白：雨声压低。", audioMix: undefined }, "ambient")).toBe("mixed");
  });

  it("只有画外角色声行(OS)+ambient→mixed", () => {
    expect(resolveLandingAudioMix({ lines: "晏燎（OS、涩）：乙。", audioMix: undefined }, "ambient")).toBe("mixed");
  });

  it("张嘴+旁白同镜+full→mixed(混音视频音量 1.0 由 shot-plan dialogueBaked 保)", () => {
    expect(resolveLandingAudioMix({ lines: "赵四（冷笑）：丙。\n旁白：甲。", audioMix: undefined }, "full")).toBe("mixed");
  });

  it("无台词+ambient→undefined(缺省 tts-stack 语义不变)", () => {
    expect(resolveLandingAudioMix({ lines: "", audioMix: undefined }, "ambient")).toBeUndefined();
    expect(resolveLandingAudioMix({ lines: undefined, audioMix: undefined }, "ambient")).toBeUndefined();
  });

  it("已设 tts-stack→undefined(不覆写判据原样)", () => {
    expect(resolveLandingAudioMix({ lines: "独孤剑尘：台词。", audioMix: "tts-stack" }, "full")).toBeUndefined();
  });
});

// ── 1201 独立评审(dwfrun-7b5a060b)⑤:无台词镜不动(PRD R6/AC6、design 分档表第 4 行)──
// 占位行(无台词/无对白/—/-/无)与空正文「标签：」在提示词层归 narrator,修前按原始
// 行数计成「有旁白行」→无台词镜落 mixed(环境声垫底);修后只把「正文非空且非占位」的
// narrator/offscreen 行算作有台词,占位集=chapter-voiceover isEmptySpeechPlaceholder。
describe("resolveLandingAudioMix(1201 评审⑤:无台词镜不写 audioMix)", () => {
  const PLACEHOLDER_LINES = ["无台词", "无对白", "—", "-", "无", "赵四：", "旁白："];

  it.each(PLACEHOLDER_LINES)("占位行 %j+ambient→undefined(纯函数)", (lines) => {
    expect(resolveLandingAudioMix({ lines, audioMix: undefined }, "ambient")).toBeUndefined();
  });

  it.each(PLACEHOLDER_LINES)("占位行 %j 落账→在役 audioMix 原值不变(undefined),候选快照与提升写形状均不落分档", (lines) => {
    useStudioStore.setState({ storyboards: [shot({ id: "sb-1", index: 1, lines })], videoCandidates: [] } as never, false);
    const url = "project-file://p1/media/ai-video/2026-12/no-speech.mp4";
    const candidateId = landH3ShotVideo({ storyboardId: "sb-1", url, policy: "ambient", bridgeItemId: 501 });
    expect(candidateId).toBe("h3-sb-1-1");
    const after = useStudioStore.getState().storyboards.find((item) => item.id === "sb-1");
    expect(after?.audioMix).toBeUndefined(); // 落账后在役原值不变
    expect(useStudioStore.getState().videoCandidates[0]?.meta?.landingAudioMix).toBeUndefined(); // 登记快照
    const updates = buildH3VideoPromotionUpdates(after!, { url, policy: "ambient", h3DurationUs: 3_000_000 });
    expect(updates.audioMix).toBeUndefined(); // 提升写形状不落分档
    expect("audioMix" in updates).toBe(false);
  });

  it("张嘴+占位行+full→h3-baked(占位旁白行不算「有旁白行」,分档表第 1 行)", () => {
    expect(resolveLandingAudioMix({ lines: "赵四（冷笑）：丙。\n无台词", audioMix: undefined }, "full")).toBe("h3-baked");
  });

  it("真旁白/画外角色声正文不受影响(现状守卫):ambient 仍 mixed", () => {
    expect(resolveLandingAudioMix({ lines: "旁白（平叙沉郁）：乙。", audioMix: undefined }, "ambient")).toBe("mixed");
    expect(resolveLandingAudioMix({ lines: "V.S.（老婆子、念叨）：乙。", audioMix: undefined }, "ambient")).toBe("mixed");
    expect(resolveLandingAudioMix({ lines: "晏燎（OS、涩）：乙。", audioMix: undefined }, "ambient")).toBe("mixed");
  });
});

describe("pairFireArchiveH3Videos(存量回流域配对纯函数,F2⑥)", () => {
  const media = (name: string, seq: number): FireArchiveMediaEntryInput => ({
    name,
    url: `project-file://p1/media/ai-video/2026-11/comfy_video_${seq}.mp4`,
  });

  it("镜 index 升序 ↔ 媒体名尾时间戳升序 1:1;policy=名前缀且与 dialogueAudioPolicy 交叉核对", () => {
    // 乱序输入:配对按升序对齐(时序流里第 12/16/19 位是 ambient 片,与 1115 实盘同构)
    const isAmbientPosition = (position1: number) => position1 === 12 || position1 === 16 || position1 === 19;
    const shots = Array.from({ length: 19 }, (_, i) => {
      const index = 19 - i; // 逆序喂入:纯函数须按 index 排齐
      return shot({
        id: `sb-${index}`,
        index,
        lines: isAmbientPosition(index) ? "旁白,无冒号。" : "独孤剑尘：台词。",
      });
    });
    // 时间戳随产线时序递增(i 即入库序),前缀随之分流——逆序喂入由纯函数排齐
    const entries = Array.from({ length: 19 }, (_, i) => {
      const ts = 1_794_720_000 + i * 10_000;
      return media(`${isAmbientPosition(i + 1) ? "ambient" : "full"}_00001__mp4_${ts}`, i + 1);
    }).reverse();
    const pairing = pairFireArchiveH3Videos(shots, entries);
    expect(pairing.countMismatch).toBe(false);
    expect(pairing.mismatchCount).toBe(0);
    expect(pairing.pairs).toHaveLength(19);
    expect(pairing.pairs.map((pair) => pair.shotIndex)).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
    for (const pair of pairing.pairs) {
      const expectAmbient = pair.shotIndex === 12 || pair.shotIndex === 16 || pair.shotIndex === 19;
      expect(pair.policy).toBe(expectAmbient ? "ambient" : "full");
      expect(pair.policyMismatch).toBe(false);
    }
  });

  it("条数不等=证据链断,恒空对禁盲配(宁缺勿错)", () => {
    const pairing = pairFireArchiveH3Videos(SHOTS, [media("full_00001__mp4_1", 1)]);
    expect(pairing.countMismatch).toBe(true);
    expect(pairing.pairs).toEqual([]);
    expect(pairFireArchiveH3Videos([], []).pairs).toEqual([]);
  });

  it("名前缀与台词政策错位=policyMismatch 标记,不静默采用", () => {
    const pairing = pairFireArchiveH3Videos(
      [shot({ id: "sb-1", index: 1, lines: "独孤剑尘：台词。" })],
      [media("ambient_00001__mp4_1", 1)],
    );
    expect(pairing.pairs[0]?.policyMismatch).toBe(true);
    expect(pairing.mismatchCount).toBe(1);
    // 名前缀不可解析(非 full/ambient)同样标记,不猜
    const weird = pairFireArchiveH3Videos(
      [shot({ id: "sb-1", index: 1, lines: "独孤剑尘：台词。" })],
      [media("clip_00001__mp4_1", 1)],
    );
    expect(weird.pairs[0]?.policyMismatch).toBe(true);
  });
});

describe("landFireArchiveH3Videos(存量挂载执行器:候选先落+机检+幂等按候选对拍)", () => {
  /** 机检桩桥:全过(有音轨+SHA、帧数=镜时长 6s 的钳位期望、抽帧成功),probeMedia 记调用次数。 */
  function machineCheckStubs(calls: string[]) {
    return {
      probeMedia: async (url: string) => {
        calls.push(url);
        return { path: "/tmp/v.mp4", sha256: "a".repeat(64), duration: 6, streams: ["video", "audio"] };
      },
      probeVideo: async () => ({ success: true, durationS: 6, frameCount: snapH3LengthFrames(6) }),
      extract: async () => ({ success: true, frames: [{ url: "project-file://p1/media/video-review-frames/chapter-001/sb-1/f.jpg" }] }),
    };
  }

  it("首次跑=每镜一条 pending 候选+机检桩逐候选恰一次;二次跑=幂等 already-video 零新增", async () => {
    const pairing = pairFireArchiveH3Videos(
      [SHOTS[0]!, SHOTS[1]!, SHOTS[2]!],
      [
        { name: "full_00001__mp4_1", url: "project-file://p1/media/ai-video/2026-11/v1.mp4" },
        { name: "ambient_00001__mp4_2", url: "project-file://p1/media/ai-video/2026-11/v2.mp4" }, // sb-2=ambient 旁白镜 OK
        { name: "full_00001__mp4_3", url: "project-file://p1/media/ai-video/2026-11/v3.mp4" },
      ],
    );
    expect(pairing.countMismatch).toBe(false);
    const probe = async (url: string) => (url.endsWith("v1.mp4") ? 7_000_000 : null);
    const machineCalls: string[] = [];
    const first = await landFireArchiveH3Videos(pairing.pairs, {
      probeDurationUs: probe,
      machineCheckDeps: machineCheckStubs(machineCalls),
    });
    expect(first.landed).toBe(3); // 候选先落:三镜(含存量 video 镜 sb-3)各登记一条待审候选
    expect(first.report.every((entry) => entry.status === "landed")).toBe(true);
    // 在役五字段逐字段不动(sb-3 的旧在役 video 亦不被动)
    const state = useStudioStore.getState();
    expect(state.storyboards.find((item) => item.id === "sb-1")?.mediaRef).toEqual({ kind: "image", path: "p1" });
    expect(state.storyboards.find((item) => item.id === "sb-3")?.mediaRef).toEqual({ kind: "video", path: "old.mp4" });
    expect(state.storyboards.find((item) => item.id === "sb-1")?.h3DurationUs).toBeUndefined();
    // 每镜一条 pending 候选+机检落 meta(桩桥全过)
    expect(state.videoCandidates).toHaveLength(3);
    for (const candidate of state.videoCandidates) {
      expect(candidate.state).toBe("pending-review");
      expect(candidate.meta?.contentSha256).toBe("a".repeat(64));
      expect((candidate.meta?.machineCheck as { status?: string } | undefined)?.status).toBe("passed");
    }
    expect(first.report.map((entry) => entry.candidateId)).toEqual([
      "h3-sb-1-1",
      "h3-sb-2-1",
      "h3-sb-3-1",
    ]);
    expect(machineCalls).toHaveLength(3); // 机检桩逐候选恰一次
    const candidate1 = state.videoCandidates.find((entry) => entry.meta?.storyboardId === "sb-1");
    expect(candidate1?.meta).toMatchObject({ bridgeItemId: "backfill:sb-1", originProjectId: "p1", storyboardId: "sb-1" });

    // 二次跑:幂等键=同 storyboardId+同 filePath 候选已存在→already-video,零新增(旧 mediaRef 键已不存在)
    const baselineCandidates = useStudioStore.getState().videoCandidates.length;
    const second = await landFireArchiveH3Videos(pairing.pairs, {
      probeDurationUs: probe,
      machineCheckDeps: machineCheckStubs([]),
    });
    expect(second.landed).toBe(0);
    expect(second.report.every((entry) => entry.status === "already-video")).toBe(true);
    expect(useStudioStore.getState().videoCandidates).toHaveLength(baselineCandidates);
  });

  it("policyMismatch 对跳过挂载(宁缺勿错);镜不在册=missing", async () => {
    const mismatchPair = pairFireArchiveH3Videos(
      [shot({ id: "sb-1", index: 1, lines: "独孤剑尘：台词。" })],
      [{ name: "ambient_00001__mp4_1", url: "project-file://p1/media/ai-video/2026-11/v1.mp4" }],
    ).pairs[0]!;
    const report = await landFireArchiveH3Videos([mismatchPair, { ...mismatchPair, shotId: "sb-gone", shotIndex: 9 }]);
    expect(report.landed).toBe(0);
    expect(report.report.map(({ shotId, status }) => [shotId, status])).toEqual([
      ["sb-1", "policy-mismatch"],
      ["sb-gone", "missing"],
    ]);
    expect(useStudioStore.getState().videoCandidates).toHaveLength(0);
  });
});
