// 1210 带配音出片补静音——取配音那一步的接线例:参考短于片长=补完静音再交出去并
// 写一条应用日志;不短=原样、不写。指纹、读文件、日志是注入面(桩),补静音走真身。
import { beforeEach, describe, expect, it, vi } from "vitest";

const readB64Mock = vi.hoisted(() => vi.fn());
const logEventMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/diagnostics/logger", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/diagnostics/logger")>()),
  logEvent: logEventMock,
}));
vi.mock("@/lib/comfyui/comfy/comfy-execute", () => ({ comfyImageUrlToB64: readB64Mock }));
vi.mock("@/lib/studio/storyboard-tts-runner", () => ({
  createStoryboardTtsInputFingerprint: async () => "fp-current",
  runStoryboardTtsGeneration: vi.fn(),
}));

import { audioRefMinSeconds } from "@/lib/comfyui/h3/h3-audio-ref-pad-silence";
import { useTtsStore } from "@/stores/tts/tts-store";
import type { RemotionShotAudioBindingV2 } from "@/types/remotion-workspace";
import type { StoryboardItem } from "@/types/studio";
import { resolveShotAudioRefMaterialForStep } from "./storyboard-h3-shot-audio";

const PROJECT_ID = "proj-1";
const SPEAKER_ID = "character:sp-1";

function voiceWav(seconds: number): string {
  const data = Buffer.alloc(seconds * 24000 * 2, 7);
  const wav = Buffer.alloc(44 + data.length);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVE", 8);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24000, 24);
  wav.writeUInt32LE(48000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(data.length, 40);
  data.copy(wav, 44);
  return wav.toString("base64");
}

function voiceBinding(): RemotionShotAudioBindingV2 {
  return {
    schemaVersion: 2,
    bindingId: "voice:sb-1:fp",
    bindingFingerprint: "bf",
    projectId: PROJECT_ID,
    chapterId: "chapter-001",
    source: {
      kind: "project-file",
      projectId: PROJECT_ID,
      relativePath: "audio/s03-voice.wav",
      contentSha256: "a".repeat(64),
      provenance: { sourceKind: "generated", sourceId: "tts", sourceVersion: "1" },
    },
    sourceFingerprint: "sf",
    sourceDurationUs: 4_000_000,
    sourceStartUs: 0,
    durationUs: 4_000_000,
    volume: 1,
    fadeInUs: 0,
    fadeOutUs: 0,
    envelope: [],
    renderScope: "shot",
    shotId: "sb-1",
    shotRevision: 1,
    role: "voice",
    shotStartUs: 0,
    ttsInputFingerprint: "fp-current",
  };
}

function shot(duration: number): StoryboardItem {
  return {
    id: "sb-1",
    episodeId: "chapter-001",
    speakerId: SPEAKER_ID,
    lines: "独孤剑尘:你走。",
    duration,
    outputVersion: 1,
    shotAudioBindings: [voiceBinding()],
  } as unknown as StoryboardItem;
}

describe("resolveShotAudioRefMaterialForStep 的补静音接线", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useTtsStore.setState({
      projects: { [PROJECT_ID]: { voiceLines: {}, bindings: { [SPEAKER_ID]: { speakerId: SPEAKER_ID, profileId: "profile-1" } } } },
      voiceProfiles: {
        "profile-1": { id: "profile-1", name: "独孤剑尘", type: "preset", language: "zh", defaultEngine: "none" as never, createdAt: 1, updatedAt: 1 },
      },
    });
    readB64Mock.mockReset();
    logEventMock.mockReset();
  });

  it("配音 4 秒短于 12 秒的片=补静音到片长取整后加余量再交出去,并写一条应用日志", async () => {
    readB64Mock.mockResolvedValue(voiceWav(4));
    const result = await resolveShotAudioRefMaterialForStep({ shot: shot(12), projectId: PROJECT_ID });

    expect(result.sourceNote).toContain("复用既有配音");
    expect(result.audioRef?.name).toBe("h3-ref-sb-1.wav");
    const original = Buffer.from(voiceWav(4), "base64");
    const padded = Buffer.from(result.audioRef!.b64, "base64");
    expect(audioRefMinSeconds({ duration: 12 })).toBe(294 / 24 + 1);
    // 原有字节只改两处长度字段(RIFF 长度在 4、data 长度在 40)
    expect(padded.subarray(8, 40).equals(original.subarray(8, 40))).toBe(true);
    expect(padded.subarray(44, original.length).equals(original.subarray(44))).toBe(true);
    expect(padded.length - original.length).toBe((294 / 24 + 1 - 4) * 24000 * 2);
    expect(readB64Mock).toHaveBeenCalledTimes(1);
    expect(String(readB64Mock.mock.calls[0]![0])).toContain("audio/s03-voice.wav");
    expect(logEventMock).toHaveBeenCalledTimes(1);
    expect(logEventMock.mock.calls[0]![0]).toMatchObject({
      level: "info",
      context: { projectId: PROJECT_ID, shotId: "sb-1", sourceSeconds: 4, minSeconds: 294 / 24 + 1 },
    });
  });

  it("配音不短于片长=原样交出,零记录(长配音行为不变)", async () => {
    const longVoice = voiceWav(14);
    readB64Mock.mockResolvedValue(longVoice);
    const result = await resolveShotAudioRefMaterialForStep({ shot: shot(12), projectId: PROJECT_ID });

    expect(result.audioRef).toEqual({ name: "h3-ref-sb-1.wav", b64: longVoice });
    expect(logEventMock).not.toHaveBeenCalled();
  });

  it("配音文件头是坏的(补不了)=原样交出、不写日志,这一镜照常带配音参考", async () => {
    // 独立评审必改 1 的那一类:声道数写成 0。补静音那段不许因此抛异常把配音参考丢掉
    const broken = Buffer.from(voiceWav(4), "base64");
    broken.writeUInt16LE(0, 22);
    broken.writeUInt16LE(0, 32);
    const brokenVoice = broken.toString("base64");
    readB64Mock.mockResolvedValue(brokenVoice);
    const result = await resolveShotAudioRefMaterialForStep({ shot: shot(12), projectId: PROJECT_ID });

    expect(result.audioRef).toEqual({ name: "h3-ref-sb-1.wav", b64: brokenVoice });
    expect(result.sourceNote).toContain("复用既有配音");
    expect(logEventMock).not.toHaveBeenCalled();
  });
});
