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
  h3DescEnSourceTexts,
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
    });
    expect(parseH3DescEnOutput('{"videoDesc":"A bridge","action":""}')).toEqual({
      videoDesc: "A bridge",
      action: "",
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
  it("翻译提示词在场(只输出 JSON 契约)", () => {
    expect(H3_DESC_EN_SYSTEM_PROMPT).toContain("只输出 JSON");
    expect(H3_DESC_EN_SYSTEM_PROMPT).toContain("videoDesc");
  });
});

describe("来源哈希跨验(AC4 侧证)", () => {
  it("h3DescEnSourceSha256 与 canonical-json sha256Text 对同一源逐字相等(SHA-256 算法一致性)", async () => {
    const shot = makeShot();
    const source = h3DescEnSourceTexts(shot);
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
