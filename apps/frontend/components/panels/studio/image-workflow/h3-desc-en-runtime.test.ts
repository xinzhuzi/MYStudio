// 1201 台词通道任务:英译物料的生产依赖(h3-desc-en-runtime)用例。
// 该件此前无专属测试(三个消费测试件均整件 vi.mock 它)——sound 纳入英译时
// 生产 translate 漏传 sound 一事因此无门可抓(1201 实弹 a-s12 追加时主会话发现)。
// 本件只 mock aiManager.text,真调 defaultEnsureDeps().translate,钉住「进模型的中文段」。
import { beforeEach, describe, expect, it, vi } from "vitest";

const textMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/ai-manager", () => ({ aiManager: { text: textMock } }));
vi.mock("@/stores/studio/studio-store", () => ({
  useStudioStore: { getState: () => ({ updateStoryboard: vi.fn() }) },
}));

import { H3_DESC_EN_SYSTEM_PROMPT } from "@/lib/comfyui/h3/h3-desc-en";
import type { StoryboardItem } from "@/types/studio";
import { defaultEnsureDeps } from "./h3-desc-en-runtime";

function shot(overrides: Partial<StoryboardItem> = {}): StoryboardItem {
  return {
    id: "sb-1", episodeId: "chapter-001", index: 12, trackKey: "main", trackId: "track-1",
    duration: 11, state: "idle", prompt: "备用", videoDesc: "独孤缓步后行", assetIds: [],
    lines: "旁白：灵气自己朝他身上去了。",
    shotSemantics: { sceneViewpointId: "x", personFree: true, visibleCharacters: [], visibleProps: [], actionIn: "停驻凝望", actionOut: "回眸", shotSize: "中景", cameraMove: "跟拍" },
    ...overrides,
  } as StoryboardItem;
}

describe("defaultEnsureDeps().translate(1201:sound 纳入英译后,进模型的中文段须齐)", () => {
  beforeEach(() => textMock.mockReset());
  it("sound 非空:user 消息含画面描述、角色动作与音效原文三段", async () => {
    textMock.mockResolvedValueOnce({ success: true, text: '{"videoDesc":"A","action":"B","sound":"C"}' });
    const out = await defaultEnsureDeps().translate(shot({ sound: "音效：满屋嘈杂渐弱至无" }));
    expect(out).toContain('"sound":"C"');
    const call = textMock.mock.calls[textMock.mock.calls.length - 1][0] as { messages: Array<{ role: string; content: string }>; temperature: number };
    expect(call.messages[0]).toEqual({ role: "system", content: H3_DESC_EN_SYSTEM_PROMPT });
    const user = call.messages[1].content;
    expect(user).toContain("独孤缓步后行");
    expect(user).toContain("停驻凝望 回眸");
    expect(user).toContain("音效：满屋嘈杂渐弱至无");
    expect(call.temperature).toBe(0.2);
  });

  it("sound 为空:user 消息音效段写「(无)」,不发空串", async () => {
    textMock.mockResolvedValueOnce({ success: true, text: '{"videoDesc":"A","action":"B"}' });
    await defaultEnsureDeps().translate(shot());
    const user = (textMock.mock.calls[textMock.mock.calls.length - 1][0] as { messages: Array<{ content: string }> }).messages[1].content;
    expect(user).toMatch(/音效[:：]\(无\)/);
  });

  it("模型失败/空响应→抛「英文画面描述翻译失败:」(入口文案前缀由 ensureShotH3DescEn 兜底)", async () => {
    textMock.mockResolvedValueOnce({ success: false, error: "当前环境不支持模型调用" });
    await expect(defaultEnsureDeps().translate(shot())).rejects.toThrow(/^英文画面描述翻译失败:/);
    textMock.mockResolvedValueOnce({ success: true, text: "" });
    await expect(defaultEnsureDeps().translate(shot())).rejects.toThrow(/^英文画面描述翻译失败:/);
  });
});
