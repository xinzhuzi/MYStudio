import { describe, expect, it } from "vitest";
import { parseStoryboardTable, toStoryboardItems, type StoryboardTableRow } from "@/lib/studio/storyboard-table";
import { storyboardItemDiffKeys } from "@/lib/studio/storyboard-item-diff";
import type { StoryboardItem } from "@/types/studio";
import {
  planStoryboardTableTextSave,
  type StoryboardTableSavePlan,
  type StoryboardTableTextSaveInput,
} from "./storyboard-table-save-plan";

// 机器例夹具(implement.md WP-2「RED(计划纯函数)」):与 WP-1 的 T/storyboard-slice.table-save.test.ts
// 同一张表与同一个 ROW。三行的「画面描述」各不相同——P10 要删中间行、让原第 3 行顺延成新第 2 行,
// 三行同文时那一行与旧第 2 行零差异,回执就对不上。
const SCENE_HEADING = "## 场4：金水塾馆入馆";
const DESCRIPTIONS = ["空房", "灯下对坐", "码头石阶", "檐下避雨"] as const;
const ROW = (index: number): string =>
  `| ${index} | ${DESCRIPTIONS[index - 1]} | 金水塾馆 | [] | 10 | 中景 | 静止 | 静止 | — | — | 平静 | 无台词 | 无 | [] | {"sceneViewpointId":"room","personFree":true,"visibleCharacters":[],"visibleProps":[],"actionIn":"静止","actionOut":"静止"} |`;
const buildTable = (rows: readonly string[]): string => [SCENE_HEADING, ...rows].join("\n");
const tableText = buildTable([ROW(1), ROW(2), ROW(3)]);

// 列号从 1 起:1 序号、2 画面描述、3 场景、4 关联资产名称、5 时长、6 景别、7 运镜、
// 8 角色动作、9 朝向、10 空间关系、11 情绪、12 台词、13 音效、14 关联资产ID、15 出镜语义JSON
const editCell = (table: string, rowIndex: number, column: number, value: string): string =>
  table
    .split("\n")
    .map((line) => {
      if (!line.startsWith(`| ${rowIndex} |`)) return line;
      const fields = line.split("|");
      fields[column] = ` ${value} `;
      return fields.join("|");
    })
    .join("\n");

const rowsOf = (table: string): StoryboardTableRow[] => parseStoryboardTable(table, "ep-1").rows;
const derive = (rows: StoryboardTableRow[]): StoryboardItem[] =>
  toStoryboardItems(rows, "ep-1", [], { sourceId: "ep-1", revision: 1 }, { unknownSpeaker: "narrator" });

/** 盘上镜(无产出):行→镜产物。 */
const plain = (): StoryboardItem[] => derive(rowsOf(tableText));
/** 盘上镜(有产出):无产出镜之上加在役状态与视频产出。计划件只读「有没有产出」,不带人审记录、不重算指纹。 */
const produced = (): StoryboardItem[] =>
  plain().map(
    (item): StoryboardItem => ({
      ...item,
      state: "ready",
      mediaRef: { kind: "video", path: `project-file://v/${item.index}.mp4` },
    }),
  );

/** 对 planStoryboardTableTextSave 的薄封装:缺省=界面当前章 ep-1、旧表=夹具表、盘上镜=plain、新行=夹具表的行。 */
const plan = (overrides: Partial<StoryboardTableTextSaveInput> = {}): StoryboardTableSavePlan =>
  planStoryboardTableTextSave({
    episodeId: "ep-1",
    newRows: rowsOf(tableText),
    baselineText: tableText,
    episodeStoryboards: plain(),
    characters: [],
    identity: { sourceId: "ep-1", revision: 1 },
    activeChapterId: "ep-1",
    chapterLabel: (id) => id,
    ...overrides,
  });

/** 先断言三态之一,再把结果收窄到那一态。 */
const expectKind = <K extends StoryboardTableSavePlan["kind"]>(
  result: StoryboardTableSavePlan,
  kind: K,
): Extract<StoryboardTableSavePlan, { kind: K }> => {
  expect(result.kind).toBe(kind);
  if (result.kind !== kind) throw new Error(`保存计划应为 ${kind}`);
  return result as Extract<StoryboardTableSavePlan, { kind: K }>;
};

describe("planStoryboardTableTextSave(分镜表文本保存的三道护栏与增量计划;design §3.7–§3.9)", () => {
  it("P1 护栏 a:界面当前章非空且 ≠ 目标章 → 拒,原文一字不差", () => {
    const result = expectKind(plan({ activeChapterId: "ep-2" }), "rejected");
    expect(result.guard).toBe("chapter-mismatch");
    expect(result.reason).toBe(
      "分镜表未保存：你编辑的是「ep-1」的分镜表，而界面当前选的是「ep-2」。请先把界面切到「ep-1」，再重新打开编辑并保存。",
    );
  });

  it("P2 界面当前章为空白或未设 → 不触发护栏 a", () => {
    for (const activeChapterId of [null, "", "  "]) {
      // 断言带上一句上下文:三次取值各自红在哪一次,报错里分得清
      expect(plan({ activeChapterId }).kind, `界面当前章=${JSON.stringify(activeChapterId)}`).toBe("patch");
    }
  });

  it("P3 没有旧表:本章有带产出的镜 → 拒(护栏 b);都没有产出 → 整章重落", () => {
    const rejected = expectKind(plan({ baselineText: "", episodeStoryboards: produced() }), "rejected");
    expect(rejected.guard).toBe("no-baseline");
    expect(rejected.reason).toBe(
      "分镜表未保存：这一章没有可对照的旧分镜表，只能按新表整章重建；而本章的第 1、2、3 镜已经有图、视频或配音，重建会把它们盖回表里的旧值并标成过期。本次没有保存，修改仍在编辑框里。",
    );
    const replaced = expectKind(plan({ baselineText: "", episodeStoryboards: plain() }), "replace");
    expect(replaced.items).toHaveLength(3);
    expect(replaced.speakerFallbackCount).toBe(0);
  });

  it("P4 旧表读不出连续行 / 与盘上镜序号对不上 → 同护栏 b,原因从句各不同", () => {
    // 旧表只留序号 1、3 两行:读得出两行,但序号不连续
    const unreadable = expectKind(
      plan({ baselineText: buildTable([ROW(1), ROW(3)]), episodeStoryboards: produced() }),
      "rejected",
    );
    expect(unreadable.guard).toBe("no-baseline");
    expect(unreadable.reason).toBe(
      "分镜表未保存：这一章的旧分镜表读不出连续的分镜行，只能按新表整章重建；而本章的第 1、2、3 镜已经有图、视频或配音，重建会把它们盖回表里的旧值并标成过期。本次没有保存，修改仍在编辑框里。",
    );
    // 盘上镜只给前两镜:旧表 3 行对不上现有的 2 镜
    const misaligned = expectKind(plan({ episodeStoryboards: produced().slice(0, 2) }), "rejected");
    expect(misaligned.guard).toBe("no-baseline");
    expect(misaligned.reason).toBe(
      "分镜表未保存：旧分镜表（3 行）和这一章现有的分镜（2 镜）对不上，只能按新表整章重建；而本章的第 1、2 镜已经有图、视频或配音，重建会把它们盖回表里的旧值并标成过期。本次没有保存，修改仍在编辑框里。",
    );
  });

  it("P5 对齐 + 一字不改 → patch,零差异,回执零改动原文", () => {
    const result = expectKind(plan({ episodeStoryboards: produced() }), "patch");
    expect(result.message).toBe("分镜表已保存：内容与上一版相同，3 镜未改动");
    expect(result.baselineItems).toHaveLength(3);
    expect(result.items).toHaveLength(3);
  });

  it("P6 对齐 + 只改一格 → patch,差异只在那一行", () => {
    const result = expectKind(
      plan({ newRows: rowsOf(editCell(tableText, 2, 8, "起身相迎")), episodeStoryboards: produced() }),
      "patch",
    );
    expect(result.message).toBe("分镜表已保存：改了 1 镜（#2），其余 2 镜未动；#2 已有产出，已标过期待重审");
    expect(
      result.baselineItems.map((baseline, position) => storyboardItemDiffKeys(baseline, result.items[position])),
    ).toEqual([[], ["videoDesc"], []]);
  });

  it("P7 有产出的章删行 → 拒(护栏 c 删行)", () => {
    const result = expectKind(
      plan({ newRows: rowsOf(buildTable([ROW(1), ROW(2)])), episodeStoryboards: produced() }),
      "rejected",
    );
    expect(result.guard).toBe("structural-change");
    expect(result.reason).toBe(
      "分镜表未保存：这一章已经有图、视频或配音，不能删除分镜行（旧表 3 行，新表 2 行）。镜的编号按行号定，行一少，后面的镜就会和已有的图、视频、人审错位。本次没有保存，修改仍在编辑框里。",
    );
  });

  it("P8 有产出的章追加的同时改了前面的行 → 拒(护栏 c 追加)", () => {
    const fourRowsEdited = editCell(buildTable([ROW(1), ROW(2), ROW(3), ROW(4)]), 2, 8, "起身相迎");
    const result = expectKind(plan({ newRows: rowsOf(fourRowsEdited), episodeStoryboards: produced() }), "rejected");
    expect(result.guard).toBe("structural-change");
    expect(result.reason).toBe(
      "分镜表未保存：这一章已经有图、视频或配音，追加新行时不能同时改动前面的行（旧表 3 行，新表 4 行，前 3 行中有 1 行被改动）。请分两次保存：先保存对前面行的修改，再追加新行。本次没有保存，修改仍在编辑框里。",
    );
  });

  it("P9 有产出的章只在末尾追加 → patch", () => {
    const result = expectKind(
      plan({ newRows: rowsOf(buildTable([ROW(1), ROW(2), ROW(3), ROW(4)])), episodeStoryboards: produced() }),
      "patch",
    );
    expect(result.message).toBe("分镜表已保存：3 镜未动；新增 1 镜（#4）");
  });

  it("P10 无产出的章中间删行 → patch,按序号打补丁", () => {
    // 场头 + 第 1 行 + 「第 3 行把序号改成 2」的那一行:新第 2 行承载原第 3 行的内容(码头石阶)
    const removedMiddle = buildTable([ROW(1), ROW(3).replace("| 3 |", "| 2 |")]);
    const result = expectKind(plan({ newRows: rowsOf(removedMiddle) }), "patch");
    expect(result.baselineItems).toHaveLength(3);
    expect(result.items).toHaveLength(2);
    expect(result.message).toBe("分镜表已保存：改了 1 镜（#2），其余 1 镜未动；删除 1 镜（#3）");
  });

  it("P11 群演兜底只数被改的行", () => {
    // 第 3 行的台词格写成「张三：到了」:characters 为空,说话人解析不了 → 归旁白,兜底钩子被调
    const spoken = editCell(tableText, 3, 12, "张三：到了");
    const fallbackIds: string[] = [];
    toStoryboardItems(
      rowsOf(spoken),
      "ep-1",
      [],
      { sourceId: "ep-1", revision: 1 },
      { unknownSpeaker: "narrator", onSpeakerFallback: (id) => fallbackIds.push(id) },
    );
    expect(fallbackIds).toEqual(["sb-ep-1-003"]); // 前提:兜底只落在第 3 行

    // 基线与新表的第 3 行相同,只改第 2 行:未改的行没落到镜上,不该报
    const row2Only = expectKind(
      plan({ baselineText: spoken, newRows: rowsOf(editCell(spoken, 2, 8, "起身相迎")) }),
      "patch",
    );
    expect(row2Only.message).toBe("分镜表已保存：改了 1 镜（#2），其余 2 镜未动");

    // 再把第 3 行的画面描述也改掉:这一行被改了,它的兜底才进回执
    const row2AndRow3 = expectKind(
      plan({
        baselineText: spoken,
        newRows: rowsOf(editCell(editCell(spoken, 2, 8, "起身相迎"), 3, 2, "码头石阶上多了一盏灯")),
      }),
      "patch",
    );
    expect(row2AndRow3.message).toBe(
      "分镜表已保存：改了 2 镜（#2、#3），其余 1 镜未动，1 条群演台词归旁白",
    );
  });

  it("P12 本章之外的镜不参与判定", () => {
    const foreignShot: StoryboardItem = { ...produced()[0], id: "sb-ep-9-001", episodeId: "ep-9" };
    expectKind(plan({ baselineText: "", episodeStoryboards: [...plain(), foreignShot] }), "replace");
  });
});
