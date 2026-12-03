import { describe, expect, it } from "vitest";
import {
  assertChapterVoiceoverPlan,
  assertStoryboardSpeech,
  auditChapterVoiceoverPlan,
  buildStoryboardVoiceoverItem,
  classifyDialogueChannel,
  isEmptySpeechPlaceholder,
  isInnerMonologueLabel,
  isNarratorVoicedLabel,
  resolveCanonicalSpeakerId,
  splitStoryboardSpeechLine,
  type StoryboardVoiceoverItem,
  type StoryboardSpeechPlanItem,
} from "./chapter-voiceover";

const CHARACTERS = [
  { characterId: "char-dugu", name: "独孤剑尘", aliases: ["剑尘"] },
  { characterId: "char-keeper", name: "掌柜", aliases: ["老掌柜"] },
];

describe("显式无有词声分镜", () => {
  it("保留镜源身份和视觉时长，不为静镜补旁白或说话人", () => {
    const input = {
      chapterId: "chapter-837", sourceId: "chapter-837", revision: 1,
      storyboardId: "sb-chapter-837-001", index: 1,
      description: "风掠过田埂。", lines: "无有词声", duration: 12,
      characters: [], speechMode: "none" as const,
    };
    const item = buildStoryboardVoiceoverItem(input);
    expect(item).toEqual({
      chapterId: "chapter-837", sourceId: "chapter-837", revision: 1,
      storyboardId: "sb-chapter-837-001", index: 1,
      lines: "无有词声", durationTarget: 12, speechMode: "none",
    });
    expect(auditChapterVoiceoverPlan([item], 1, input)).toEqual({
      passed: true, errors: [], speakerIds: [],
    });
  });

  it.each(["旁白：风起。", "风起。"])("none与词句%s矛盾时拒绝建造", (lines) => {
    const input = { storyboardId: "silent", index: 1, description: "风起。", lines, duration: 4, characters: [], speechMode: "none" as const };
    expect(() => buildStoryboardVoiceoverItem(input)).toThrow("无有词声");
  });

  it.each([0, -1, NaN, Infinity])("none不为无效时长%s估算旁白时长", (duration) => {
    const input = { storyboardId: "silent", index: 1, description: "风起。", duration, characters: [], speechMode: "none" as const };
    expect(() => buildStoryboardVoiceoverItem(input)).toThrow("duration");
  });

  it.each([
    { lines: "旁白：风起。" }, { speaker: "旁白" }, { speakerId: "narrator" as const },
    { line: "风起。" }, { ttsSpokenText: "风起。" }, { voiceStyle: "沉稳" },
    { requiresFixedVoice: true as const },
    { speechUtterances: [{ speaker: "旁白", speakerId: "narrator" as const, text: "风起。" }] },
    { audioRef: { path: "old.wav" } }, { shotAudioBindings: [{ role: "voice" }] },
    { ttsJob: { state: "completed" } }, { ttsGenerationId: "old-generation" },
    { ttsBackend: "old-backend" }, { ttsMocked: false }, { voiceProfileId: "old-profile" },
    { voiceReferenceAudioPath: "old-ref.wav" }, { voiceMatch: "fixed" as const },
  ])("none拒绝矛盾语音数据%j", (conflict) => {
    const input = { speechMode: "none" as const, ...conflict };
    expect(() => assertStoryboardSpeech(input)).toThrow("无有词声");
  });

  it("none可保留音效/环境/音乐，不把无有词声等同整轨静音", () => {
    const input = { speechMode: "none" as const, lines: "无有词声", speechUtterances: [], shotAudioBindings: [{ role: "sfx" }, { role: "ambience" }, { role: "bgm" }] };
    expect(() => assertStoryboardSpeech(input)).not.toThrow();
  });

  it("审计不能用none标签掩盖外部伪造的旁白", () => {
    const item = { storyboardId: "silent", index: 1, speechMode: "none", durationTarget: 4, ttsSpokenText: "风起。" } as unknown as StoryboardSpeechPlanItem;
    expect(auditChapterVoiceoverPlan([item], 1).passed).toBe(false);
  });

  it("未知持久化模式拒绝，而非按旧数据回落", () => {
    const input = { speechMode: "mute" } as unknown as Parameters<typeof assertStoryboardSpeech>[0];
    expect(() => assertStoryboardSpeech(input)).toThrow("speechMode");
  });

  it.each(["mute", null, 0])("审计无utterances的旧计划也拒绝非法模式%j", (speechMode) => {
    const item = buildStoryboardVoiceoverItem({ storyboardId: "legacy", index: 1, description: "风起。", duration: 4, characters: [] });
    const invalid = { ...item, speechUtterances: undefined, speechMode } as unknown as StoryboardSpeechPlanItem;
    expect(auditChapterVoiceoverPlan([invalid], 1)).toMatchObject({ passed: false, errors: ["分镜 legacy speechMode 无效"] });
  });
});

describe("两层共用的台词切分(12-01-dialogue-audio-architecture R1)", () => {
  it("带标签行:标签=首个冒号前整串,正文=冒号后", () => {
    expect(splitStoryboardSpeechLine("旁白：雨声压低")).toEqual({ label: "旁白", text: "雨声压低" });
  });
  it("括注内含句读与逗号:标签=冒号前整串(库内首章 S01 形态)", () => {
    expect(splitStoryboardSpeechLine("赵四（凶横；音量不高却笃定，字字砸实）：想活命？")).toEqual({
      label: "赵四（凶横；音量不高却笃定，字字砸实）",
      text: "想活命？",
    });
  });
  it("括注外含逗号=无标签(整行)", () => {
    expect(splitStoryboardSpeechLine("风停了，他想：走吧")).toEqual({ text: "风停了，他想：走吧" });
  });
  it("65 字标签超上限=无标签(整行)", () => {
    const line = `${"甲".repeat(65)}：词`;
    expect(splitStoryboardSpeechLine(line)).toEqual({ text: line });
  });
  it("无冒号整行=无标签", () => {
    expect(splitStoryboardSpeechLine("风停了")).toEqual({ text: "风停了" });
  });
});

describe("台词通道判定(12-01 R1:off=画外·旁白·内心独白,无人张嘴)", () => {
  it.each([
    "旁白",
    "旁白（平缓、贴画面）",
    "V.S.（老婆子、念叨）",
    "晏燎（OS、涩）",
    "巫千面（震撼、转OS）",
    "OS（晏燎，空洞）",
    "灰役（画外、失真）",
    "解说",
  ])("off 类记法 %s", (label) => {
    expect(classifyDialogueChannel(label)).toBe("off");
  });
  it.each(["赵四（冷笑）", "郁澄心", "BOSS（怒）"])("on 类记法 %s(拉丁词 BOSS 不误伤)", (label) => {
    expect(classifyDialogueChannel(label)).toBe("on");
  });
});

describe("占位/空台词谓词(12-01 评审⑤:两层共用的单一真源)", () => {
  it("占位集成员(含首尾空白)为 true;正常台词正文为 false", () => {
    for (const token of ["", "—", "-", "无", "无台词", "无对白", " 无台词 "]) {
      expect(isEmptySpeechPlaceholder(token)).toBe(true);
    }
    for (const text of ["雨声压低", "无对白的竹林里传来风声", "赵四", "旁白", "— 雨声压低"]) {
      expect(isEmptySpeechPlaceholder(text)).toBe(false);
    }
  });
});

describe("统一切分后的存量落库形态回归(Task 1 Step 5a)", () => {
  it("旁白（情绪） 行+narrator 落库形态不抛错(库内 1,410 镜形态)", () => {
    expect(() =>
      assertStoryboardSpeech({
        lines: "旁白（平缓、贴画面）：能住。鲁械不看她——坐。",
        speaker: "旁白（平缓、贴画面）",
        speakerId: "narrator",
        speechSpeakerFallback: "narrator",
        ttsSpokenText: "能住。鲁械不看她——坐。",
        speechUtterances: [
          { speaker: "旁白（平缓、贴画面）", speakerId: "narrator", text: "能住。鲁械不看她——坐。" },
        ],
      }, CHARACTERS),
    ).not.toThrow();
  });
  it("晏燎（OS、涩） 行+character 落库形态不抛错(存量 speakerId=角色本人,U-A5 存量兼容)", () => {
    expect(() =>
      assertStoryboardSpeech({
        lines: "晏燎（OS、涩）：剩下的全是债。",
        speaker: "晏燎（OS、涩）",
        speakerId: "character:char-yan",
        ttsSpokenText: "剩下的全是债。",
        speechUtterances: [
          { speaker: "晏燎（OS、涩）", speakerId: "character:char-yan", text: "剩下的全是债。" },
        ],
      }, [{ characterId: "char-yan", name: "晏燎", aliases: [] }]),
    ).not.toThrow();
  });
});

describe("chapter voiceover speaker identity", () => {
  it("resolves narrator labels, exact names, declared aliases, and canonical ids", () => {
    expect(resolveCanonicalSpeakerId("VO", CHARACTERS)).toBe("narrator");
    expect(resolveCanonicalSpeakerId("独孤剑尘", CHARACTERS)).toBe(
      "character:char-dugu",
    );
    expect(resolveCanonicalSpeakerId("老掌柜", CHARACTERS)).toBe(
      "character:char-keeper",
    );
    expect(resolveCanonicalSpeakerId("character:char-dugu", CHARACTERS)).toBe(
      "character:char-dugu",
    );
  });

  it("blocks unknown and conflicting aliases without fuzzy guessing", () => {
    expect(() =>
      buildStoryboardVoiceoverItem({
        storyboardId: "sb-unknown",
        index: 1,
        description: "赵四站在门外。",
        lines: "赵四：开门。",
        duration: 3,
        characters: CHARACTERS,
      }),
    ).toThrow("分镜 sb-unknown speaker 解析失败: speaker 无法解析到角色资产: 赵四");

    expect(() =>
      buildStoryboardVoiceoverItem({
        storyboardId: "sb-conflict",
        index: 2,
        description: "两名守卫同时回头。",
        lines: "守卫：停下。",
        duration: 3,
        characters: [
          { characterId: "guard-a", name: "甲", aliases: ["守卫"] },
          { characterId: "guard-b", name: "乙", aliases: ["守卫"] },
        ],
      }),
    ).toThrow(
      "分镜 sb-conflict speaker 解析失败: speaker 对应多个角色资产: 守卫 -> guard-a, guard-b",
    );
  });

  // 1201 U-A5 翻转(用户裁定「内心独白配音用旁白嗓子」):OS 记法=narrator;V.S./画外音后缀仍归角色本人。
  it("resolves off-screen notation suffixes: OS→narrator(内心独白,U-A5); V.S. / 画外音→the underlying character", () => {
    expect(resolveCanonicalSpeakerId("独孤剑尘OS", CHARACTERS)).toBe("narrator");
    expect(resolveCanonicalSpeakerId("独孤剑尘V.S.", CHARACTERS)).toBe("character:char-dugu");
    expect(resolveCanonicalSpeakerId("剑尘（OS）", CHARACTERS)).toBe("narrator");
    expect(resolveCanonicalSpeakerId("独孤剑尘（画外音）", CHARACTERS)).toBe("character:char-dugu");
  });

  it("falls back unregistered walk-on speakers to narrator only when opted in", () => {
    const input = {
      storyboardId: "sb-walkon",
      index: 6,
      description: "断臂散修攥紧药草。",
      lines: "断臂散修：这草是我拿命换的！",
      duration: 3,
      characters: CHARACTERS,
    } as const;

    expect(() => buildStoryboardVoiceoverItem({ ...input })).toThrow(
      "分镜 sb-walkon speaker 解析失败: speaker 无法解析到角色资产: 断臂散修",
    );

    const item = buildStoryboardVoiceoverItem({ ...input, unknownSpeaker: "narrator" });
    expect(item.speakerId).toBe("narrator");
    expect(item.speaker).toBe("断臂散修");
    expect(item.line).toBe("这草是我拿命换的！");
  });

  it("still throws on conflicting aliases even with narrator fallback enabled", () => {
    expect(() =>
      buildStoryboardVoiceoverItem({
        storyboardId: "sb-conflict-fallback",
        index: 2,
        description: "两名守卫同时回头。",
        lines: "守卫：停下。",
        duration: 3,
        characters: [
          { characterId: "guard-a", name: "甲", aliases: ["守卫"] },
          { characterId: "guard-b", name: "乙", aliases: ["守卫"] },
        ],
        unknownSpeaker: "narrator",
      }),
    ).toThrow("speaker 对应多个角色资产: 守卫 -> guard-a, guard-b");
  });
});

describe("chapter voiceover item contract", () => {
  it("turns an empty-dialogue shot into grounded narration", () => {
    const item = buildStoryboardVoiceoverItem({
      storyboardId: "sb-narration",
      index: 1,
      description: "雨水顺着客栈檐角砸落，独孤剑尘压住怀中断剑。",
      lines: "无台词",
      duration: 4,
      emotion: "压抑",
      characters: CHARACTERS,
    });

    expect(item).toMatchObject({
      storyboardId: "sb-narration",
      speaker: "旁白",
      speakerId: "narrator",
      requiresFixedVoice: true,
    });
    expect(item.line).toContain("雨水顺着客栈檐角砸落");
    expect(item.ttsSpokenText).toBe(item.line);
    expect(item.durationTarget).toBeGreaterThan(0);
    expect(item.voiceStyle).toContain("电影级中文旁白");
  });

  it("keeps spoken copy separate and removes visual-only stage directions", () => {
    const item = buildStoryboardVoiceoverItem({
      storyboardId: "sb-dialogue",
      index: 2,
      description: "掌柜收住算盘。",
      lines: "掌柜：[动作：压低声音]客官，外头雨大。",
      duration: 4,
      emotion: "谨慎",
      characters: CHARACTERS,
    });

    expect(item.speakerId).toBe("character:char-keeper");
    expect(item.line).toBe("[动作：压低声音]客官，外头雨大。");
    expect(item.ttsSpokenText).toBe("客官，外头雨大。");
    expect(item.durationTarget).toBe(4);
    expect(item.voiceStyle).toContain("中文角色对白");
  });

  it("audits source count and every required field", () => {
    const items = [
      buildStoryboardVoiceoverItem({
        chapterId: "chapter-001",
        sourceId: "source-001",
        revision: 2,
        storyboardId: "sb-1",
        index: 1,
        description: "掌柜收住算盘。",
        lines: "掌柜：客官，外头雨大。",
        duration: 4,
        characters: CHARACTERS,
      }),
      buildStoryboardVoiceoverItem({
        chapterId: "chapter-001",
        sourceId: "source-001",
        revision: 2,
        storyboardId: "sb-2",
        index: 2,
        description: "独孤剑尘侧身避雨。",
        lines: "剑尘：借一盏灯。",
        duration: 4,
        characters: CHARACTERS,
      }),
    ];

    expect(assertChapterVoiceoverPlan(items, 2, {
      chapterId: "chapter-001",
      sourceId: "source-001",
      revision: 2,
    })).toMatchObject({
      passed: true,
      speakerIds: ["character:char-dugu", "character:char-keeper"],
    });
    expect(auditChapterVoiceoverPlan(items, 1)).toMatchObject({
      passed: false,
      errors: ["口播数量与源分镜不一致: 2/1"],
    });
    expect(auditChapterVoiceoverPlan(items, 2, { revision: 3 }).errors[0]).toContain("revision 与期望不一致");

    const invalid = {
      ...items[0],
      ttsSpokenText: "",
      durationTarget: 0,
      requiresFixedVoice: false,
    } as unknown as StoryboardVoiceoverItem;
    expect(auditChapterVoiceoverPlan([invalid], 1)).toMatchObject({
      passed: false,
      errors: [
        "分镜 sb-1 缺少 ttsSpokenText",
        "分镜 sb-1 durationTarget 必须大于 0",
        "分镜 sb-1 requiresFixedVoice 必须为 true",
      ],
    });
  });
});

describe("ordered shot speech", () => {
  it.each(["", "—", "-", "无", "无台词", "无对白"])("restores labelled placeholder %s as grounded narration", (token) => {
    const item = buildStoryboardVoiceoverItem({ storyboardId: "blank", index: 1, description: "雨落码头。", duration: 3,
      lines: `旁白：${token}`, characters: CHARACTERS });
    expect(item.ttsSpokenText).toBe("雨落码头。");
    expect(item.speechUtterances).toEqual([{ speaker: "旁白", speakerId: "narrator", text: "雨落码头。" }]);
    expect(auditChapterVoiceoverPlan([item], 1).passed).toBe(true);
  });

  it.each(["", "—", "-", "无", "无台词", "无对白"])("rejects mixed placeholder %s", (token) => {
    expect(() => buildStoryboardVoiceoverItem({ storyboardId: "blank-mixed", index: 1, description: "雨落码头。", duration: 3,
      lines: `旁白：${token}\n独孤剑尘：借灯。`, characters: CHARACTERS })).toThrow("混合声音包含空白或占位台词");
  });

  it("retains ordered identities and continuation without speaking labels", () => {
    const item = buildStoryboardVoiceoverItem({ storyboardId: "mixed", index: 3, description: "风起", duration: 12,
      lines: "旁白：风起。\n雨未停。\n独孤剑尘：借一盏灯，答案是：等。", characters: CHARACTERS });
    expect(item.speechUtterances).toEqual([
      { speaker: "旁白", speakerId: "narrator", text: "风起。 雨未停。" },
      { speaker: "独孤剑尘", speakerId: "character:char-dugu", text: "借一盏灯，答案是：等。" },
    ]);
    expect(item.ttsSpokenText).toBe("风起。 雨未停。 借一盏灯，答案是：等。");
    expect(auditChapterVoiceoverPlan([item], 1).speakerIds).toEqual(["character:char-dugu", "narrator"]);
    expect(auditChapterVoiceoverPlan([{ ...item, speakerId: "character:char-keeper" }], 1).passed).toBe(false);
  });
});

// 1201 19:1x 用户裁定 U-A5:「内心独白配音用旁白嗓子」。口径:OS 记法=内心独白→旁白声线;
// 「画外音/画外」记法=画外人声(另一个角色在画外说话,如 S18 隔壁太一宗弟子)→仍归角色本人。
// 存量 speakerId 不迁移(下次重建口播自然切换)。
describe("内心独白归旁白声线(1201 U-A5)", () => {
  it("isInnerMonologueLabel:OS 记法为真;画外音/画外/张嘴标签为假", () => {
    expect(isInnerMonologueLabel("晏燎（OS、涩）")).toBe(true);
    expect(isInnerMonologueLabel("独孤剑尘OS")).toBe(true);
    expect(isInnerMonologueLabel("OS（晏燎，空洞）")).toBe(true);
    expect(isInnerMonologueLabel("巫千面（震撼、转OS）")).toBe(true);
    expect(isInnerMonologueLabel("独孤剑尘（画外音、轻狂）")).toBe(false);
    expect(isInnerMonologueLabel("灰役（画外、失真）")).toBe(false);
    expect(isInnerMonologueLabel("赵四（冷笑）")).toBe(false);
    expect(isInnerMonologueLabel("BOSS（怒）")).toBe(false);
  });

  it("isNarratorVoicedLabel:OS 记法归旁白声线;画外音记法仍为画外角色声", () => {
    expect(isNarratorVoicedLabel("晏燎（OS、涩）")).toBe(true);
    expect(isNarratorVoicedLabel("独孤剑尘（画外音、轻狂）")).toBe(false);
    expect(isNarratorVoicedLabel("旁白（平叙沉郁）")).toBe(true);
  });

  it("resolveCanonicalSpeakerId:OS 记法→narrator;画外音后缀→角色本人(不变)", () => {
    expect(resolveCanonicalSpeakerId("晏燎（OS、涩）", CHARACTERS)).toBe("narrator");
    expect(resolveCanonicalSpeakerId("独孤剑尘OS", CHARACTERS)).toBe("narrator");
    expect(resolveCanonicalSpeakerId("剑尘（OS）", CHARACTERS)).toBe("narrator");
    expect(resolveCanonicalSpeakerId("独孤剑尘（画外音）", CHARACTERS)).toBe("character:char-dugu");
  });
});
