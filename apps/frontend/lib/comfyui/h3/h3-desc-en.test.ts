// 12-01 台词通道任务 R4:英译物料纯函数用例(implement.md Task 3 Step 2/4)。
// 覆盖:resolveShotH3DescEn 三态(命中/过期/缺)、parseH3DescEnOutput 合规门、
// ensureShotH3DescEn 三例(有效零翻译/缺失翻译落字段/翻译抛错零 persist)、
// 源文本回退(videoDesc 空→prompt;action 空→actionIn+actionOut)、
// AC4 指纹不变证明、sync SHA-256 与 canonical-json sha256Text 跨验。
import { describe, expect, it, vi } from "vitest";

import { sha256Text } from "@/lib/studio/remotion/canonical-json";
import { storyboardSourceFingerprint } from "@/stores/studio/studio-store-continuity-helpers";
import type { StoryboardItem } from "@/types/studio";
import type { StoryboardH3DescEn } from "@/types/studio-storyboard-types";
import {
  H3_DESC_EN_SYSTEM_PROMPT,
  ensureShotH3DescEn,
  h3DescEnSourceSha256,
  h3DescEnHashInput,
  h3DescEnSourceTexts,
  sha256HexSync,
  hasCjk,
  parseH3DescEnOutput,
  resolveShotH3DescEn,
} from "./h3-desc-en";

function makeShot(overrides: Partial<StoryboardItem> = {}): StoryboardItem {
  return {
    id: "sb-1",
    episodeId: "chapter-001",
    index: 1,
    trackKey: "main",
    trackId: "track-1",
    duration: 5,
    state: "idle",
    prompt: "备用画面描述",
    videoDesc: "雨夜中的石桥，桥下河水泛起涟漪",
    assetIds: [],
    lines: "赵四（冷笑）：想活命？",
    shotSemantics: {
      sceneViewpointId: "bridge",
      personFree: true,
      visibleCharacters: [],
      visibleProps: [],
      actionIn: "雨幕落下",
      actionOut: "水面泛起涟漪",
    },
    ...overrides,
  } as StoryboardItem;
}

async function materialFor(shot: StoryboardItem, overrides: Partial<StoryboardH3DescEn> = {}): Promise<StoryboardH3DescEn> {
  return {
    videoDesc: "A stone bridge in the rainy night",
    action: "Rain falls; ripples spread on the river",
    sourceSha256: await h3DescEnSourceSha256(shot),
    origin: "auto",
    updatedAt: 1,
    ...overrides,
  };
}

describe("resolveShotH3DescEn", () => {
  it("哈希匹配返回物料;中文改一字判过期;h3DescEn 缺返回 undefined", async () => {
    const shot = makeShot();
    const material = await materialFor(shot);
    expect(resolveShotH3DescEn({ ...shot, h3DescEn: material })).toBe(material);
    expect(
      resolveShotH3DescEn({ ...shot, videoDesc: "雨夜中的石桥，桥下河水泛起波纹", h3DescEn: material }),
    ).toBeUndefined();
    expect(resolveShotH3DescEn(shot)).toBeUndefined();
  });

  it("动作文本改动同样判过期(来源哈希绑定描述+动作两段)", async () => {
    const shot = makeShot();
    const material = await materialFor(shot);
    const moved = makeShot({
      shotSemantics: { ...shot.shotSemantics!, actionIn: "雨幕落下", actionOut: "水面归于平静" },
    });
    expect(resolveShotH3DescEn({ ...moved, h3DescEn: material })).toBeUndefined();
  });
});

describe("parseH3DescEnOutput", () => {
  it("合法 JSON 通过;action 为空串允许", () => {
    expect(parseH3DescEnOutput('{"videoDesc":"A bridge","action":"Rain"}')).toEqual({
      videoDesc: "A bridge",
      action: "Rain",
      sound: "",
    });
    expect(parseH3DescEnOutput('{"videoDesc":"A bridge","action":""}')).toEqual({
      videoDesc: "A bridge",
      action: "",
      sound: "",
    });
  });

  it("非 JSON/videoDesc 空/含中文/缺键 → 抛错且文案含「英文画面描述翻译产出不合规」", () => {
    expect(() => parseH3DescEnOutput("not json at all")).toThrow(/英文画面描述翻译产出不合规/);
    expect(() => parseH3DescEnOutput('{"videoDesc":"","action":"Rain"}')).toThrow(/英文画面描述翻译产出不合规/);
    expect(() => parseH3DescEnOutput('{"videoDesc":"雨夜石桥","action":"Rain"}')).toThrow(/英文画面描述翻译产出不合规/);
    expect(() => parseH3DescEnOutput('{"videoDesc":"A bridge","action":"带中文的动作"}')).toThrow(/英文画面描述翻译产出不合规/);
    expect(() => parseH3DescEnOutput('{"videoDesc":"A bridge"}')).toThrow(/英文画面描述翻译产出不合规/);
  });
});

describe("ensureShotH3DescEn", () => {
  it("物料有效→不调 translate/persist,原样返回", async () => {
    const shot = makeShot();
    const material = await materialFor(shot);
    const translate = vi.fn();
    const persist = vi.fn();
    const kept = await ensureShotH3DescEn({ ...shot, h3DescEn: material }, { translate, persist });
    expect(translate).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenCalled();
    expect(kept).toBe(kept);
    expect(kept.h3DescEn).toBe(material);
  });

  it("物料缺失→translate/persist 各调 1 次,返回带 h3DescEn 且 origin:auto", async () => {
    const shot = makeShot();
    const translate = vi.fn().mockResolvedValue('{"videoDesc":"A stone bridge in the rain","action":"Ripples spread"}');
    const persist = vi.fn();
    const ensured = await ensureShotH3DescEn(shot, { translate, persist, now: () => 42 });
    expect(translate).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledTimes(1);
    expect(ensured.h3DescEn).toMatchObject({
      videoDesc: "A stone bridge in the rain",
      action: "Ripples spread",
      origin: "auto",
      updatedAt: 42,
    });
    expect(ensured.h3DescEn?.sourceSha256).toBe(await h3DescEnSourceSha256(shot));
    // 落完即可解析(哈希对得上),且 persist 收到同一份物料
    expect(resolveShotH3DescEn(ensured)).toBe(ensured.h3DescEn);
    expect(persist).toHaveBeenCalledWith(shot.id, ensured.h3DescEn);
  });

  it("物料过期(中文已改)→视为缺失:重译 1 次、persist 1 次(AC5 过期重译例)", async () => {
    const shot = makeShot();
    const stale = await materialFor(shot);
    const moved = { ...makeShot({ videoDesc: "雨夜中的石桥，桥下河水泛起波纹" }), h3DescEn: stale } as StoryboardItem;
    const translate = vi.fn().mockResolvedValue('{"videoDesc":"A stone bridge, revised","action":"Rain"}');
    const persist = vi.fn();
    const ensured = await ensureShotH3DescEn(moved, { translate, persist, now: () => 7 });
    expect(translate).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledTimes(1);
    expect(ensured.h3DescEn?.videoDesc).toBe("A stone bridge, revised");
    expect(ensured.h3DescEn?.sourceSha256).toBe(await h3DescEnSourceSha256(moved));
    expect(resolveShotH3DescEn(ensured)).toBe(ensured.h3DescEn);
  });

  it("translate 抛错→向上抛(文案以「英文画面描述」开头)且 persist 零调用", async () => {
    const shot = makeShot();
    const translate = vi.fn().mockRejectedValue(new Error("模型未配置"));
    const persist = vi.fn();
    await expect(ensureShotH3DescEn(shot, { translate, persist })).rejects.toThrow(/^英文画面描述/);
    expect(persist).not.toHaveBeenCalled();
  });

  it("翻译产出不合规→抛「英文画面描述翻译产出不合规」且 persist 零调用", async () => {
    const shot = makeShot();
    const translate = vi.fn().mockResolvedValue('{"videoDesc":"雨夜石桥","action":"Rain"}');
    const persist = vi.fn();
    await expect(ensureShotH3DescEn(shot, { translate, persist })).rejects.toThrow(/英文画面描述翻译产出不合规/);
    expect(persist).not.toHaveBeenCalled();
  });

  it("persist 抛错→抛「英文画面描述写入失败:」且不返回物料", async () => {
    const shot = makeShot();
    const translate = vi.fn().mockResolvedValue('{"videoDesc":"A stone bridge","action":"Ripples"}');
    const persist = vi.fn(() => {
      throw new Error("写库炸了");
    });
    await expect(ensureShotH3DescEn(shot, { translate, persist })).rejects.toThrow(/^英文画面描述写入失败:/);
  });
});

describe("h3DescEnSourceTexts", () => {
  it("videoDesc 为空回退 prompt;action 缺省时拼 actionIn+actionOut;两者皆空=空串", () => {
    expect(h3DescEnSourceTexts(makeShot())).toEqual({
      videoDesc: "雨夜中的石桥，桥下河水泛起涟漪",
      action: "雨幕落下 水面泛起涟漪",
      sound: "",
    });
    expect(h3DescEnSourceTexts(makeShot({ videoDesc: "" })).videoDesc).toBe("备用画面描述");
    const withAction = makeShot({
      // action 非类型字段(组装器经 ShotSemanticsForH3 超集消费,同款收窄)
      shotSemantics: { ...makeShot().shotSemantics!, action: "已有动作句", actionIn: "", actionOut: "" } as StoryboardItem["shotSemantics"],
    });
    expect(h3DescEnSourceTexts(withAction).action).toBe("已有动作句");
    const noAction = makeShot({
      shotSemantics: { ...makeShot().shotSemantics!, action: undefined, actionIn: "", actionOut: "" } as StoryboardItem["shotSemantics"],
    });
    expect(h3DescEnSourceTexts(noAction).action).toBe("");
  });
});

describe("hasCjk", () => {
  it("中文与全角标点为真,纯英文为假", () => {
    expect(hasCjk("雨夜")).toBe(true);
    expect(hasCjk("rain，night")).toBe(true);
    expect(hasCjk("rain, night")).toBe(false);
    expect(hasCjk("")).toBe(false);
  });
});

describe("H3_DESC_EN_SYSTEM_PROMPT", () => {
  // 1201 用户裁定 U-A6(「音效按适合中国人的方式做」=译文不得让模型往画面里添物件):
  // 实弹 a-s12 v2 实证音效译文提到「a burning wick」→模型在前景画出冒火苗的灯盏。
  it("音效段写法约束在场:只写声音本身,不写发声物件(1201 U-A6)", () => {
    expect(H3_DESC_EN_SYSTEM_PROMPT).toContain("音效");
    expect(H3_DESC_EN_SYSTEM_PROMPT).toMatch(/只描述声音本身/);
    expect(H3_DESC_EN_SYSTEM_PROMPT).toMatch(/不写出?发生声音的物件|音效译文不得引入新的可见物件/);
  });

  it("翻译提示词在场(只输出 JSON 契约)", () => {
    expect(H3_DESC_EN_SYSTEM_PROMPT).toContain("只输出 JSON");
    expect(H3_DESC_EN_SYSTEM_PROMPT).toContain("videoDesc");
  });
});

describe("来源哈希跨验(AC4 侧证)", () => {
  it("h3DescEnSourceSha256 与 canonical-json sha256Text 对同一源逐字相等(SHA-256 算法一致性)", async () => {
    const shot = makeShot();
    const source = h3DescEnHashInput(shot);
    expect(await h3DescEnSourceSha256(shot)).toBe(await sha256Text(JSON.stringify(source)));
  });
});

describe("AC4 指纹不变", () => {
  it("写入 h3DescEn 前后 storyboardSourceFingerprint 逐字相同", () => {
    const shot = makeShot();
    const before = storyboardSourceFingerprint(shot);
    const material: StoryboardH3DescEn = {
      videoDesc: "A stone bridge",
      action: "Rain",
      sourceSha256: "ab".repeat(32),
      origin: "auto",
      updatedAt: 1,
    };
    const after = storyboardSourceFingerprint({ ...shot, h3DescEn: material });
    expect(after).toBe(before);
  });
});

// 1201 实弹追加(AC10 a-s12 实证):仅旁白镜的 sound 字段中文被模型当人声念出
// (转写=「音效:满屋嘈杂渐弱至无…」的 whisper 同音版)——PRD 范围外条款「若念出再扩」
// 触发:sound 纳入英译物料。守两条:①sound 源为空=不进哈希(旧两项物料不判过期);
// ②sound 非空=进哈希(旧物料判过期→下次派发重译一次)。
describe("sound 纳入英译(1201 实弹追加)", () => {
  it("h3DescEnSourceTexts: sound 非空→第三键在位;sound 空→第三键空串", () => {
    const withSound = makeShot({ sound: "音效：满屋嘈杂渐弱至无" } as Partial<StoryboardItem>);
    const noSound = makeShot();
    expect(h3DescEnSourceTexts(withSound).sound).toBe("音效：满屋嘈杂渐弱至无");
    expect(h3DescEnSourceTexts(noSound).sound).toBe("");
  });

  it("sound 空:旧两项物料(哈希不含 sound)仍有效,不判过期", () => {
    const shot = makeShot();
    const twoFieldHash = sha256HexSync(JSON.stringify({ videoDesc: h3DescEnSourceTexts(shot).videoDesc, action: h3DescEnSourceTexts(shot).action }));
    const legacy: StoryboardH3DescEn = { videoDesc: "EN desc", action: "EN act", sound: "", sourceSha256: twoFieldHash, origin: "auto", updatedAt: 1 };
    expect(resolveShotH3DescEn({ ...shot, h3DescEn: legacy })).toBe(legacy);
  });

  it("sound 非空:旧两项物料判过期(哈希不含 sound);新三项物料有效", () => {
    const shot = makeShot({ sound: "音效：雨声" } as Partial<StoryboardItem>);
    const texts = h3DescEnSourceTexts(shot);
    const twoFieldHash = sha256HexSync(JSON.stringify({ videoDesc: texts.videoDesc, action: texts.action }));
    const legacy: StoryboardH3DescEn = { videoDesc: "EN desc", action: "EN act", sound: "", sourceSha256: twoFieldHash, origin: "auto", updatedAt: 1 };
    expect(resolveShotH3DescEn({ ...shot, h3DescEn: legacy })).toBeUndefined();
    const fresh: StoryboardH3DescEn = { videoDesc: "EN desc", action: "EN act", sound: "SFX: rain", sourceSha256: sha256HexSync(JSON.stringify({ videoDesc: texts.videoDesc, action: texts.action, sound: texts.sound })), origin: "auto", updatedAt: 2 };
    // 注:三项物料的有效性由 resolveShotH3DescEn 用 hashInputTexts 判定——sound 非空才进哈希。
    expect(resolveShotH3DescEn({ ...shot, h3DescEn: fresh })).toBe(fresh);
  });

  it("parseH3DescEnOutput: 带 sound 通过;sound 缺键按空串兼容旧产出;sound 含中文→抛不合规", () => {
    expect(parseH3DescEnOutput('{"videoDesc":"A","action":"B","sound":"C"}').sound).toBe("C");
    expect(parseH3DescEnOutput('{"videoDesc":"A","action":"B"}').sound).toBe("");
    expect(() => parseH3DescEnOutput('{"videoDesc":"A","action":"B","sound":"雨声"}')).toThrow("英文画面描述翻译产出不合规");
  });

  it("ensureShotH3DescEn:sound 非空的镜缺失物料→translate 1 次并落 sound", async () => {
    const shot = makeShot({ sound: "音效：雨声" } as Partial<StoryboardItem>);
    const translate = vi.fn(async () => '{"videoDesc":"Night bridge.","action":"Rain falls.","sound":"SFX: rain."}');
    const persist = vi.fn();
    const out = await ensureShotH3DescEn(shot, { translate, persist, now: () => 7 });
    expect(translate).toHaveBeenCalledTimes(1);
    expect(out.h3DescEn?.sound).toBe("SFX: rain.");
    expect(persist).toHaveBeenCalledWith(shot.id, expect.objectContaining({ sound: "SFX: rain.", origin: "auto", updatedAt: 7 }));
  });
});
