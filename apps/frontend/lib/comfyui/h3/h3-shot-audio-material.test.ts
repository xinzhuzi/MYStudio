// 1130 单镜音频参考物料 resolver 测试(T4 物料自动配置管线第 4 段):四例——
// 复用/指纹不匹配重合成判定/缺绑定回退+标注/画外镜 undefined。
import { describe, expect, it, vi } from "vitest";

import {
  audioRefFileName,
  resolveShotAudioRefMaterial,
} from "./h3-shot-audio-material";
import type { RemotionShotAudioBindingV2 } from "@/types/remotion-workspace";

function voiceBinding(partial: Partial<RemotionShotAudioBindingV2>): RemotionShotAudioBindingV2 {
  return {
    schemaVersion: 2,
    bindingId: "voice:sb-1:fp",
    bindingFingerprint: "bf",
    projectId: "proj-1",
    chapterId: "chapter-001",
    source: {
      kind: "project-file",
      projectId: "proj-1",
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
    ...partial,
  };
}

describe("resolveShotAudioRefMaterial(物料自动配置管线第 4 段)", () => {
  it("explicit none resolves without fingerprint, profile generation or source reads", async () => {
    const resolveInputFingerprint = vi.fn();
    const readSourceB64 = vi.fn();
    const generate = vi.fn();
    const shot = { id: "silent-1", speechMode: "none" as const, lines: "无有词声" };
    expect(await resolveShotAudioRefMaterial({ shot, resolveInputFingerprint, readSourceB64, generate })).toMatchObject({ sourceNote: expect.stringContaining("无有词声") });
    expect(resolveInputFingerprint).not.toHaveBeenCalled();
    expect(readSourceB64).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });
  it.each([
    { speechMode: "none", lines: "甲：走。" },
    { speechMode: "none", lines: "", audioRef: { kind: "audio", path: "old.wav" } },
    { speechMode: "none", shotAudioBindings: [voiceBinding({})] },
    { speechMode: "none", ttsJob: {} },
    { speechMode: "mute" }, { speechMode: null },
  ])("rejects contradictory or invalid explicit speech before fallback: %j", async (fields) => {
    const resolveInputFingerprint = vi.fn();
    const readSourceB64 = vi.fn();
    const generate = vi.fn();
    const shot = { id: "silent-1", ...fields } as unknown as Parameters<typeof resolveShotAudioRefMaterial>[0]["shot"];
    await expect(resolveShotAudioRefMaterial({ shot, resolveInputFingerprint, readSourceB64, generate })).rejects.toThrow(/无有词声|speechMode/);
    expect(resolveInputFingerprint).not.toHaveBeenCalled();
    expect(readSourceB64).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });
  it("张嘴镜+指纹匹配=复用既有 binding wav 组 audioRef(最新一条)", async () => {
    const readSourceB64 = vi.fn().mockResolvedValue("d2F2LWJhc2U2NA==");
    const resolveInputFingerprint = vi.fn().mockResolvedValue("fp-current");
    const shot = {
      id: "sb-1",
      lines: "独孤剑尘:你走。",
      outputVersion: 1,
      shotAudioBindings: [
        voiceBinding({ bindingId: "voice:sb-1:old", ttsInputFingerprint: "fp-old", source: { kind: "project-file", projectId: "proj-1", relativePath: "audio/old.wav", contentSha256: "b".repeat(64), provenance: { sourceKind: "generated", sourceId: "tts", sourceVersion: "1" } } }),
        voiceBinding({ bindingId: "voice:sb-1:current" }),
      ],
    };
    const result = await resolveShotAudioRefMaterial({ shot, resolveInputFingerprint, readSourceB64 });
    expect(result.audioRef).toEqual({ name: "h3-ref-sb-1.wav", b64: "d2F2LWJhc2U2NA==" });
    expect(result.sourceNote).toContain("复用既有配音");
    expect(resolveInputFingerprint).toHaveBeenCalledTimes(1);
    expect(readSourceB64).toHaveBeenCalledTimes(1);
    // 最新=数组序最后一条:读的是指纹匹配 binding 的 source
    expect(readSourceB64.mock.calls[0]![0].relativePath).toBe("audio/s03-voice.wav");
  });

  it("台词指纹不匹配=判定重合成,走注入生成依赖取新 binding(缺生成依赖则回退+标注)", async () => {
    const readSourceB64 = vi.fn().mockResolvedValue("bmV3LXdhdi1iNjQ=");
    const resolveInputFingerprint = vi.fn().mockResolvedValue("fp-new");
    const generate = vi.fn().mockResolvedValue(voiceBinding({
      bindingId: "voice:sb-1:new",
      source: { kind: "project-file", projectId: "proj-1", relativePath: "audio/s03-new.wav", contentSha256: "c".repeat(64), provenance: { sourceKind: "generated", sourceId: "tts", sourceVersion: "2" } },
    }));
    const shot = {
      id: "sb-1",
      lines: "独孤剑尘:留下。",
      shotAudioBindings: [voiceBinding({ ttsInputFingerprint: "fp-old" })],
    };
    const withGenerate = await resolveShotAudioRefMaterial({ shot, resolveInputFingerprint, readSourceB64, generate });
    expect(withGenerate.audioRef).toEqual({ name: "h3-ref-sb-1.wav", b64: "bmV3LXdhdi1iNjQ=" });
    expect(withGenerate.sourceNote).toContain("重合成");
    expect(generate).toHaveBeenCalledTimes(1);
    // 缺生成依赖(本轮回退授权项):undefined+标注,禁静默吞
    const withoutGenerate = await resolveShotAudioRefMaterial({ shot, resolveInputFingerprint, readSourceB64 });
    expect(withoutGenerate.audioRef).toBeUndefined();
    expect(withoutGenerate.sourceNote).toContain("指纹不匹配");
    expect(withoutGenerate.sourceNote).toContain("回退现状");
    expect(readSourceB64).toHaveBeenCalledTimes(1);
  });

  it("缺配音绑定=回退现状+标注(指纹解析失败同路:标注带原因,禁静默吞)", async () => {
    const resolveInputFingerprint = vi.fn().mockResolvedValue("fp-x");
    const readSourceB64 = vi.fn();
    const shot = { id: "sb-1", lines: "独孤剑尘:走。", shotAudioBindings: [] };
    const missing = await resolveShotAudioRefMaterial({ shot, resolveInputFingerprint, readSourceB64 });
    expect(missing.audioRef).toBeUndefined();
    expect(missing.sourceNote).toContain("缺该镜配音档");
    expect(missing.sourceNote).toContain("回退现状");
    // 声线缺档(指纹解析抛错)=同回退+标注(design 失败语义)
    const noVoice = await resolveShotAudioRefMaterial({
      shot,
      resolveInputFingerprint: vi.fn().mockRejectedValue(new Error("说话人 sp-1 缺声线绑定")),
      readSourceB64,
    });
    expect(noVoice.audioRef).toBeUndefined();
    expect(noVoice.sourceNote).toContain("回退现状片内声");
    expect(noVoice.sourceNote).toContain("缺声线绑定");
    expect(readSourceB64).not.toHaveBeenCalled();
  });

  it("画外镜=undefined+标注,指纹/读档依赖零调用(旁白走 mixed 档不进引擎)", async () => {
    const resolveInputFingerprint = vi.fn();
    const readSourceB64 = vi.fn();
    const result = await resolveShotAudioRefMaterial({
      shot: { id: "sb-2", lines: "画外音:山谷寂静。", shotAudioBindings: [voiceBinding({ ttsInputFingerprint: "fp-current" })] },
      resolveInputFingerprint,
      readSourceB64,
    });
    expect(result.audioRef).toBeUndefined();
    expect(result.sourceNote).toContain("画外镜");
    expect(result.sourceNote).toContain("mixed 档");
    expect(resolveInputFingerprint).not.toHaveBeenCalled();
    expect(readSourceB64).not.toHaveBeenCalled();
  });

  // 1201 AC11 在途任务路由回归:OS 记法(库内 7,478 镜形态)经通道判定收窄后
  // 不再算张嘴镜——AudioLock 不喂、声线仍归选声层(角色本人),政策=画外回退。
  it("OS 记法镜(晏燎（OS、涩）)→画外镜回退:audioRef undefined+标注,依赖零调用", async () => {
    const resolveInputFingerprint = vi.fn();
    const readSourceB64 = vi.fn();
    const result = await resolveShotAudioRefMaterial({
      shot: { id: "sb-os", lines: "晏燎（OS、涩）：乙。", shotAudioBindings: [voiceBinding({ ttsInputFingerprint: "fp-current" })] },
      resolveInputFingerprint,
      readSourceB64,
    });
    expect(result.audioRef).toBeUndefined();
    expect(result.sourceNote).toContain("画外镜回退");
    expect(resolveInputFingerprint).not.toHaveBeenCalled();
    expect(readSourceB64).not.toHaveBeenCalled();
  });

  it("audioRefFileName=ASCII 净化(引擎 upload 按文件名落 input 目录)", () => {
    expect(audioRefFileName("sb-3")).toBe("h3-ref-sb-3.wav");
    expect(audioRefFileName("镜#03")).toBe("h3-ref---03.wav");
    expect(audioRefFileName("")).toBe("h3-ref-shot.wav");
  });
});
