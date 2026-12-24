import { describe, expect, it } from "vitest";
import { parseStoryboardTable, toStoryboardItems } from "@/lib/studio/storyboard-table";
import type { StoryboardItem } from "@/types/studio";
import { pickStoryboardItemPatch, storyboardHasOutput, storyboardItemDiffKeys } from "./storyboard-item-diff";

// WP-1 机器例夹具(implement.md「RED(增量落镜)」):四个测试件(本包两件、WP-2 两件)共用同一张表与同一个 ROW。
// 三行的「画面描述」各不相同——WP-2 的 P10 要删中间行、让原第 3 行顺延成新第 2 行,三行同文时回执对不上。
const DESCRIPTIONS = ["空房", "灯下对坐", "码头石阶", "檐下避雨"] as const;
const ROW = (index: number): string =>
  `| ${index} | ${DESCRIPTIONS[index - 1]} | 金水塾馆 | [] | 10 | 中景 | 静止 | 静止 | — | — | 平静 | 无台词 | 无 | [] | {"sceneViewpointId":"room","personFree":true,"visibleCharacters":[],"visibleProps":[],"actionIn":"静止","actionOut":"静止"} |`;

const asItem = (value: Record<string, unknown>): Partial<StoryboardItem> =>
  value as unknown as Partial<StoryboardItem>;

describe("storyboard-item-diff(分镜表保存的差异键、补丁取键、有产出判定)", () => {
  it("D1 差异键:标量、对象、数组按值深比较,键序无关", () => {
    expect(
      storyboardItemDiffKeys(
        asItem({ prompt: "甲", shotSemantics: { a: 1, b: [1, 2] } }),
        asItem({ shotSemantics: { b: [1, 2], a: 1 }, prompt: "甲" }),
      ),
    ).toEqual([]);
    expect(
      storyboardItemDiffKeys(
        asItem({ prompt: "甲", shotSemantics: { a: 1, b: [1, 2] } }),
        asItem({ prompt: "甲", shotSemantics: { a: 1, b: [1, 3] } }),
      ),
    ).toEqual(["shotSemantics"]);
  });

  it("D2 差异键:一边缺键算差异", () => {
    expect(storyboardItemDiffKeys(asItem({ sceneName: "甲" }), asItem({}))).toEqual(["sceneName"]);
  });

  it("D3 补丁取键:只取点名的键;四个受保护键恒不取;新镜上没有的键记 undefined", () => {
    const full = asItem({
      videoDesc: "甲",
      orientation: "正面",
      prompt: "乙",
      continuityState: { groupId: "g" },
      orderedReferenceManifest: [{ order: 1 }],
      assetBindings: [{ assetId: "a" }],
      supersededContinuity: { reason: "留底" },
    });
    expect(pickStoryboardItemPatch(full, ["videoDesc", "orientation"])).toEqual({
      videoDesc: "甲",
      orientation: "正面",
    });
    expect(
      pickStoryboardItemPatch(full, [
        "continuityState",
        "orderedReferenceManifest",
        "assetBindings",
        "supersededContinuity",
        "prompt",
      ]),
    ).toEqual({ prompt: "乙" });
    const patch = pickStoryboardItemPatch(asItem({ prompt: "乙" }), ["sceneName"]);
    expect(Object.hasOwn(patch, "sceneName")).toBe(true);
    expect(patch.sceneName).toBeUndefined();
    expect(patch).toEqual({ sceneName: undefined });
  });

  it("D4 有产出判定:四个字段任一为真", () => {
    expect(storyboardHasOutput({})).toBe(false);
    expect(storyboardHasOutput({ mediaRef: { kind: "video", path: "project-file://v/1.mp4" } })).toBe(true);
    expect(storyboardHasOutput({ audioRef: { kind: "audio", path: "project-file://a/1.wav" } })).toBe(true);
    expect(storyboardHasOutput({ imageWorkflowId: "wf-1" })).toBe(true);
    expect(storyboardHasOutput({ imageWorkflowNodeId: "node-1" })).toBe(true);
  });

  it("D5 契约钉:行→镜产物不含 continuityState、orderedReferenceManifest、assetBindings", () => {
    // 行样例=S/useWorkflowNodeEditor.test.tsx:411 那一行(15 列,序号 1)
    const tableText = ["## 场4：金水塾馆入馆", ROW(1)].join("\n");
    const parsed = parseStoryboardTable(tableText, "ep-1", { requireShotSemantics: true });
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(1);
    const [item] = toStoryboardItems(parsed.rows, "ep-1", [], { sourceId: "ep-1", revision: 1 }, { unknownSpeaker: "narrator" });
    expect(item).toBeDefined();
    for (const key of ["continuityState", "orderedReferenceManifest", "assetBindings"] as const) {
      expect(Object.hasOwn(item!, key)).toBe(false);
    }
  });
});
