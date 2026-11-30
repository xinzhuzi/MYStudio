/**
 * 工作台↔章节翻译器·测试样本(P3)。AC-P3 第 1 条要求样本两份:
 *  - 2026-07 契约回归样本(现盘真样=App 数据 media/studio-render/timeline-jobs/…/editing-project.json,
 *    3 轨 129 clip、videoCandidate/audio/text 三源、零转场——**不把用户创作内容拷进仓**,
 *    本样本按同一契约形状合成,键集已对真样逐一核对:clip 键恰为
 *    {id,trackId,name,source,startUs,durationUs,trimStartUs,speed,volume,muted},
 *    videoCandidate 的 evidence 键恰为 {storyboardId,trackId,candidateId});
 *  - 现行契约样本(storyboardVideo 带完整 Remotion evidence+至少一条 transition,另有
 *    transform/fade/envelope/subtitle/effects/proposals,口径对 storyboard-adapter.ts 与
 *    editing-project-projection.ts 的现行写法)。
 * 两份都是确定性纯函数(固定时间戳),测试快照稳定。零外部依赖。
 */
import type { ChapterProject } from "./chapter-shapes";

interface SampleOptions {
  id: string;
  now: number;
}

const RENDER_SETTINGS = {
  width: 1920,
  height: 1080,
  fps: 30,
  codec: "h264" as const,
  subtitleMode: "burn-in" as const,
  loudnessLufs: -14,
  truePeakDbtp: -1,
};

/** 2026-07 契约(videoCandidate 三源三轨;键集对真样核对,含 volume/muted 的按 kind 写死口径) */
export function buildLegacy2026ChapterSample(options: SampleOptions): ChapterProject {
  const clip = (
    id: string,
    trackId: string,
    kind: "videoCandidate" | "audio" | "text",
    payload: { path?: string; text?: string; startUs: number; durationUs: number; volume: number; muted: boolean; name: string },
  ) => ({
    id,
    trackId,
    name: payload.name,
    source: {
      kind,
      ...(kind === "text" ? { text: payload.text } : { path: payload.path }),
      evidence: kind === "videoCandidate"
        ? { storyboardId: `sb-${id}`, trackId: `track-${id}`, candidateId: `cand-${id}` }
        : kind === "audio"
          ? { storyboardId: `sb-${id}` }
          : { storyboardId: `sb-${id}` },
    },
    startUs: payload.startUs,
    durationUs: payload.durationUs,
    trimStartUs: 0,
    speed: 1,
    volume: payload.volume,
    muted: payload.muted,
  });
  const visual = ["01", "02", "03", "04"].map((n, index) =>
    clip(`clip-${n}`, "track-video", "videoCandidate", {
      path: `/assets/chapter-001/shot-${n}.mp4`,
      startUs: index * 4_000_000,
      durationUs: 4_000_000,
      volume: 0,
      muted: true,
      name: `镜头 ${n}`,
    }));
  const voice = ["01", "02", "03", "04"].map((n, index) =>
    clip(`voice-${n}`, "track-voice", "audio", {
      path: `/assets/chapter-001/voice-${n}.wav`,
      startUs: index * 4_000_000,
      durationUs: 3_800_000,
      volume: 1,
      muted: false,
      name: `配音 ${n}`,
    }));
  const text = ["01", "02", "03", "04"].map((n, index) =>
    clip(`sub-${n}`, "track-text", "text", {
      text: `第 ${n} 镜解说字幕`,
      startUs: index * 4_000_000,
      durationUs: 3_600_000,
      volume: 0,
      muted: true,
      name: `字幕 ${n}`,
    }));
  return {
    schemaVersion: 1,
    id: options.id,
    projectId: "proj-legacy",
    episodeId: "chapter-001",
    name: "道劫 · chapter-001 自动剪辑",
    revision: 1,
    sourceSnapshotHash: "legacy-sample-hash-2026-07",
    createdBy: "auto",
    manuallyEdited: false,
    stale: false,
    renderSettings: { ...RENDER_SETTINGS },
    tracks: [
      { id: "track-video", kind: "video", name: "主画面", order: 0, clipIds: visual.map((c) => c.id), muted: false, locked: false },
      { id: "track-voice", kind: "voice", name: "逐镜口播", order: 1, clipIds: voice.map((c) => c.id), muted: false, locked: false },
      { id: "track-text", kind: "text", name: "字幕", order: 2, clipIds: text.map((c) => c.id), muted: false, locked: false },
    ],
    clips: [...visual, ...voice, ...text],
    transitions: [],
    effects: [],
    proposals: [],
    createdAt: options.now,
    updatedAt: options.now,
  };
}

/** 现行契约(storyboardVideo 带完整 Remotion evidence+transition+effect+proposal+富字段) */
export function buildCurrentContractSample(options: SampleOptions): ChapterProject {
  const remotionEvidence = (shot: string) => ({
    storyboardId: `sb-chapter-002-${shot}`,
    sourceRunId: "run-1130-current",
    sourceFingerprint: `fingerprint-${shot}`,
    outputVersion: 3,
    mediaId: `media-${shot}`,
    remotionJobId: `job-${shot}`,
    remotionEvidenceSha256: `evidence-${shot}`,
    remotionInputHash: `input-${shot}`,
    remotionBundleContentHash: "bundle-hash-1130",
  });
  const visual = ["01", "02", "03", "04"].map((n, index) => ({
    id: `cur-clip-${n}`,
    trackId: "cur-track-video",
    name: `镜头 ${n}`,
    source: { kind: "storyboardVideo" as const, path: `/renders/chapter-002/shot-${n}.mp4`, evidence: remotionEvidence(n) },
    startUs: index * 3_000_000,
    durationUs: 3_000_000,
    trimStartUs: index === 2 ? 500_000 : 0,
    speed: 1,
    volume: index === 0 ? 1 : 0,
    muted: index !== 0,
    ...(index === 1 ? {
      transform: { x: 12, y: -8, scaleX: 1.05, scaleY: 1.05, rotation: 0, opacity: 0.96 },
      fadeInUs: 120_000,
      fadeOutUs: 80_000,
    } : {}),
    ...(index === 3 ? { stale: true, staleReason: "分镜改稿后未重渲" } : {}),
  }));
  const voice = ["01", "02", "03", "04"].map((n, index) => ({
    id: `cur-voice-${n}`,
    trackId: "cur-track-voice",
    name: `配音 ${n}`,
    source: { kind: "audio" as const, path: `/audio/chapter-002/voice-${n}.wav`, evidence: { storyboardId: `sb-chapter-002-${n}` } },
    startUs: index * 3_000_000,
    durationUs: 2_800_000,
    trimStartUs: 0,
    speed: 1,
    volume: 1,
    muted: false,
    ...(index === 1 ? {
      envelope: [
        { timeUs: 0, gain: 0.4 },
        { timeUs: 1_400_000, gain: 1 },
      ],
    } : {}),
  }));
  const text = ["01", "02", "03", "04"].map((n, index) => ({
    id: `cur-sub-${n}`,
    trackId: "cur-track-text",
    name: `字幕 ${n}`,
    source: {
      kind: "text" as const,
      text: `现行契约字幕 ${n}`,
      evidence: {
        storyboardId: `sb-chapter-002-${n}`,
        cueId: `cue-${n}`,
        sourceFingerprint: "subtitle-fp-1130",
        subtitleAuthority: {
          mode: "clean-remotion",
          evidence: { mode: "clean-remotion", decision: "imported-manifest", reviewer: "automated", reviewedAt: options.now },
        },
      },
    },
    startUs: index * 3_000_000,
    durationUs: 2_600_000,
    trimStartUs: 0,
    speed: 1,
    volume: 0,
    muted: true,
    subtitle: { sourceFormat: "generated" as const },
  }));
  return {
    schemaVersion: 1,
    id: options.id,
    projectId: "proj-current",
    episodeId: "chapter-002",
    name: "道劫 · chapter-002 现行契约工程",
    revision: 7,
    sourceSnapshotHash: "current-sample-hash-1130",
    sourceRunId: "run-1130-current",
    createdBy: "auto",
    manuallyEdited: false,
    stale: false,
    renderSettings: {
      ...RENDER_SETTINGS,
      subtitleFont: "ma-shan-zheng",
      chapterGrade: { lutId: "cn-yuebai", blend: 0.35 },
      atmosphereMode: "off",
      subtitleSfxEnabled: false,
      beatSnapEnabled: false,
      audioDucking: { reductionDb: -9, attackUs: 300_000, releaseUs: 600_000 },
    },
    tracks: [
      { id: "cur-track-video", kind: "video", name: "主画面", order: 0, clipIds: visual.map((c) => c.id), muted: false, locked: false },
      { id: "cur-track-voice", kind: "voice", name: "逐镜口播", order: 1, clipIds: voice.map((c) => c.id), muted: false, locked: false },
      { id: "cur-track-text", kind: "text", name: "字幕", order: 2, clipIds: text.map((c) => c.id), muted: false, locked: true },
    ],
    clips: [...visual, ...voice, ...text],
    transitions: [
      { id: "cur-transition-1", fromClipId: "cur-clip-01", toClipId: "cur-clip-02", effectId: "fade", params: {}, durationUs: 200_000 },
      { id: "cur-transition-2", fromClipId: "cur-clip-03", toClipId: "cur-clip-04", effectId: "crossfade", params: {}, durationUs: 300_000 },
    ],
    effects: [
      { id: "cur-effect-1", effectId: "panZoom", targetClipId: "cur-clip-03", startUs: 6_000_000, durationUs: 3_000_000, params: {}, enabled: true },
    ],
    proposals: [
      {
        id: "cur-proposal-1",
        effectId: "panZoom",
        targetClipId: "cur-clip-04",
        startUs: 9_000_000,
        durationUs: 3_000_000,
        params: {},
        reason: "AI 建议交叉溶解",
        confidence: 0.82,
        sourceEvidence: { storyboardId: "sb-chapter-002-04" },
        status: "pending",
      },
    ],
    createdAt: options.now,
    updatedAt: options.now,
  };
}
