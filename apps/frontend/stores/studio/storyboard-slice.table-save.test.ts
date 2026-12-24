// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { parseStoryboardTable, toStoryboardItems, type StoryboardTableRow } from "@/lib/studio/storyboard-table";
import { approvedVisualReview, storyboardContinuityStateIssues, storyboardShotSemanticsFingerprint, visualContinuityFingerprint, visualReviewInputFingerprint } from "@/lib/studio/visual-continuity";
import { STORYBOARD_REUSE_PICTURE_REVIEW_REASON } from "@/lib/studio/storyboard-continuity-rebake";
import type { StoryboardItem } from "@/types/studio";
import { useStudioStore } from "./studio-store";
import { storyboardSourceFingerprint, storyboardSourceFingerprintDrifted } from "./studio-store-continuity-helpers";
import { STORYBOARD_TABLE_SAVE_STALE_REASON } from "@/lib/studio/storyboard-item-diff";

afterEach(() => {
  useStudioStore.getState().resetStudioWorkflow();
});

// WP-1 机器例夹具(implement.md「RED(增量落镜)」):四个测试件(WP-1 两件、WP-2 两件)共用
// 同一张表与同一个 ROW。三行的「画面描述」各不相同——WP-2 的 P10 要删中间行、让原第 3 行
// 顺延成新第 2 行,三行同文时那一行与旧第 2 行零差异,回执就对不上。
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

/** 盘上镜:行→镜产物 + 在役状态 + 视频产出 + 两级已通过的人审;存档指纹照自己重算。 */
const produced = (table: string = tableText): StoryboardItem[] =>
  derive(rowsOf(table)).map((item) => {
    const withMedia: StoryboardItem = {
      ...item,
      state: "ready",
      mediaRef: { kind: "video", path: `project-file://v/${item.index}.mp4` },
    };
    const withReviews: StoryboardItem = {
      ...withMedia,
      visualReview: approvedVisualReview({ inputFingerprint: visualReviewInputFingerprint(withMedia) }),
      imageReview: {
        status: "approved",
        reviewedAt: 1,
        reasons: [],
        singleAppearancePassed: true,
        contentSha256: "a".repeat(64),
      },
    };
    return { ...withReviews, sourceFingerprint: storyboardSourceFingerprint(withReviews) };
  });

/** 把一批盘上镜的深拷贝放进真 store,返回放入的那些对象。 */
const seed = (items: StoryboardItem[] = produced()): StoryboardItem[] => {
  const storyboards = structuredClone(items);
  useStudioStore.setState({ storyboards, activeChapterId: "ep-1" });
  return storyboards;
};

const currentStoryboards = () => useStudioStore.getState().storyboards;
const binding = { assetId: "char-yi", name: "乙", kind: "character" as const, slot: 1 };

describe("replaceStoryboardsForEpisode 增量落镜(分镜表保存;规定 1–4 + 补标)", () => {
  it("S1 表保存·一字不改:传基线镜时三镜逐字段不变,且仍是原对象", () => {
    const seeded = seed();
    useStudioStore
      .getState()
      .replaceStoryboardsForEpisode("ep-1", derive(rowsOf(tableText)), { baselineItems: derive(rowsOf(tableText)) });
    expect(currentStoryboards()).toHaveLength(3);
    expect(currentStoryboards()[0]).toBe(seeded[0]);
    expect(currentStoryboards()[1]).toBe(seeded[1]);
    expect(currentStoryboards()[2]).toBe(seeded[2]);
  });

  it("S2 表保存·只改一格:只有该镜变,其余镜仍是原对象", () => {
    const seeded = seed();
    const [first, second, third] = seeded;
    useStudioStore.getState().replaceStoryboardsForEpisode(
      "ep-1",
      derive(rowsOf(editCell(tableText, 2, 8, "起身相迎"))),
      { baselineItems: derive(rowsOf(tableText)) },
    );
    const [savedFirst, savedSecond, savedThird] = currentStoryboards();
    expect(savedFirst).toBe(first);
    expect(savedThird).toBe(third);
    expect(savedSecond).not.toBe(second);
    expect(savedSecond?.videoDesc).toBe("起身相迎");
    expect(savedSecond?.stale).toBe(true);
    expect(savedSecond?.staleReason).toBe(STORYBOARD_TABLE_SAVE_STALE_REASON);
    expect(savedSecond?.visualReview?.status).toBe("pending");
    expect(savedSecond?.imageReview?.status).toBe("approved");
    expect(savedSecond?.state).toBe("ready");
    expect(savedSecond?.mediaRef).toEqual(second?.mediaRef);
  });

  it("S3 规定 3:文本层变,continuityState 与 orderedReferenceManifest 清空", () => {
    const oneShotTable = buildTable([ROW(1)]);
    const [storedShot] = produced(oneShotTable).map((item) => {
      const layered: StoryboardItem = {
        ...item,
        continuityState: {
          groupId: "group-ep-1",
          sceneVersionId: "scene-room:v1",
          sceneViewpointId: "room",
          lighting: "清晨冷色漫射雾光",
          palette: "墨青、灰蓝",
          actionIn: "静止",
          actionOut: "静止",
          characters: [],
          inputFingerprint: "fp-continuity",
        },
        orderedReferenceManifest: [{ order: 1, assetId: "scene-room", assetName: "金水塾馆", assetKind: "scene" }],
      };
      return { ...layered, sourceFingerprint: storyboardSourceFingerprint(layered) };
    });
    const [seededShot] = seed([storedShot!]);
    expect(seededShot?.continuityState).toBeDefined();
    useStudioStore.getState().replaceStoryboardsForEpisode(
      "ep-1",
      derive(rowsOf(editCell(oneShotTable, 1, 2, "空房里多了一个人"))),
      { baselineItems: derive(rowsOf(oneShotTable)) },
    );
    const saved = currentStoryboards()[0];
    expect(saved?.continuityState).toBeUndefined();
    expect(saved?.orderedReferenceManifest).toBeUndefined();
    expect(saved?.prompt).toBe("空房里多了一个人");
  });

  it("S4 规定 4:阵容没动,盘上镜阵容与旧表不一致,assetBindings 保留", () => {
    const seeded = seed(produced().map((item, position) =>
      position === 1 ? { ...item, associateAssetsNames: ["乙"], assetBindings: [binding] } : item,
    ));
    const second = seeded[1];
    useStudioStore.getState().replaceStoryboardsForEpisode(
      "ep-1",
      derive(rowsOf(editCell(tableText, 2, 8, "起身相迎"))),
      { baselineItems: derive(rowsOf(tableText)) },
    );
    const savedSecond = currentStoryboards().find((item) => item.id === second?.id);
    expect(savedSecond?.assetBindings).toEqual(second?.assetBindings);
    // 阵容格没被改:盘上镜的阵容(与旧表不一致的现值)不被表里的 [] 盖回
    expect(savedSecond?.associateAssetsNames).toEqual(["乙"]);
  });

  it("S5 规定 4:阵容变了,assetBindings 清空", () => {
    seed(produced().map((item, position) => (position === 1 ? { ...item, assetBindings: [binding] } : item)));
    useStudioStore.getState().replaceStoryboardsForEpisode(
      "ep-1",
      derive(rowsOf(editCell(tableText, 2, 4, "[乙]"))),
      { baselineItems: derive(rowsOf(tableText)) },
    );
    expect(currentStoryboards()[1]?.assetBindings).toBeUndefined();
  });

  it("S6 有产出的镜改朝向:标过期、画面人审回待审;图片人审与 state 不动", () => {
    seed();
    useStudioStore.getState().replaceStoryboardsForEpisode(
      "ep-1",
      derive(rowsOf(editCell(tableText, 2, 9, "正面"))),
      { baselineItems: derive(rowsOf(tableText)) },
    );
    const savedSecond = currentStoryboards()[1];
    expect(savedSecond?.orientation).toBe("正面");
    expect(savedSecond?.stale).toBe(true);
    expect(savedSecond?.staleReason).toBe(STORYBOARD_TABLE_SAVE_STALE_REASON);
    expect(savedSecond?.visualReview?.status).toBe("pending");
    expect(savedSecond?.imageReview?.status).toBe("approved");
    expect(savedSecond?.state).toBe("ready");
  });

  it("S7 无产出的镜改一格:不标过期", () => {
    const seeded = seed(derive(rowsOf(tableText)));
    useStudioStore.getState().replaceStoryboardsForEpisode(
      "ep-1",
      derive(rowsOf(editCell(tableText, 2, 8, "起身相迎"))),
      { baselineItems: derive(rowsOf(tableText)) },
    );
    const [savedFirst, savedSecond, savedThird] = currentStoryboards();
    expect(savedSecond?.stale).not.toBe(true);
    expect(savedSecond?.videoDesc).toBe("起身相迎");
    expect(savedFirst).toBe(seeded[0]);
    expect(savedThird).toBe(seeded[2]);
  });

  it("S8 末尾追加一行:原镜不动,新镜按现行新镜分支建出", () => {
    const seeded = seed();
    const fourRowTable = buildTable([ROW(1), ROW(2), ROW(3), ROW(4)]);
    useStudioStore.getState().replaceStoryboardsForEpisode(
      "ep-1",
      derive(rowsOf(fourRowTable)),
      { baselineItems: derive(rowsOf(tableText)) },
    );
    const saved = currentStoryboards();
    expect(saved).toHaveLength(4);
    expect(saved[0]).toBe(seeded[0]);
    expect(saved[1]).toBe(seeded[1]);
    expect(saved[2]).toBe(seeded[2]);
    expect(saved[3]?.id).toBe("sb-ep-1-004");
    expect(saved[3]?.state).toBe("idle");
    expect(saved[3]?.mediaRef).toBeUndefined();
  });

  it("S9 基线镜与新镜序号错位:抛错且零写", () => {
    seed();
    const items = derive(rowsOf(tableText));
    const before = currentStoryboards();
    expect(() =>
      useStudioStore
        .getState()
        .replaceStoryboardsForEpisode("ep-1", [items[1]!, items[0]!, items[2]!], { baselineItems: items }),
    ).toThrow(/未按序号对齐/);
    expect(currentStoryboards()).toBe(before);
  });

  it("S10 不传基线=今天的路径(对照):表值盖回、整章标过期", () => {
    // 盘上镜带指纹内漂移(时长被后工序改成 99,与表里的 10 不同),整章重落才会标过期
    const drifted = produced().map((item) => {
      const driftedItem: StoryboardItem = { ...item, duration: 99, durationTarget: 99 };
      return { ...driftedItem, sourceFingerprint: storyboardSourceFingerprint(driftedItem) };
    });
    seed(drifted);
    useStudioStore.getState().replaceStoryboardsForEpisode("ep-1", derive(rowsOf(tableText)));
    const saved = currentStoryboards();
    expect(saved).toHaveLength(3);
    for (let position = 0; position < 3; position += 1) {
      expect(saved[position]).not.toBe(drifted[position]);
      expect(saved[position]?.duration).toBe(10);
      expect(saved[position]?.stale).toBe(true);
    }
  });

  it("S11 给了基线镜、盘上却没有同章同序号的镜:抛错且零写", () => {
    useStudioStore.setState({ activeChapterId: "ep-1" });
    expect(currentStoryboards()).toEqual([]);
    const before = currentStoryboards();
    expect(() =>
      useStudioStore
        .getState()
        .replaceStoryboardsForEpisode("ep-1", derive(rowsOf(tableText)), { baselineItems: derive(rowsOf(tableText)) }),
    ).toThrow(/没有对应的镜/);
    expect(currentStoryboards()).toBe(before);
  });

  it("S12 清空「场景」格:盘上镜上的旧值被清掉", () => {
    const seeded = seed();
    useStudioStore.getState().replaceStoryboardsForEpisode(
      "ep-1",
      derive(rowsOf(editCell(tableText, 2, 3, ""))),
      { baselineItems: derive(rowsOf(tableText)) },
    );
    const [savedFirst, savedSecond, savedThird] = currentStoryboards();
    expect(savedSecond?.sceneName).toBeUndefined();
    expect(savedSecond).not.toBe(seeded[1]);
    expect(savedFirst).toBe(seeded[0]);
    expect(savedThird).toBe(seeded[2]);
  });
});

// 1224「沿用现有画面」(任务 storyboard-reuse-picture-rebake):表保存清两层时留底,之后可由人点按钮沿用。
const SEMANTICS = (position: string): string =>
  JSON.stringify({
    sceneViewpointId: "room",
    personFree: false,
    visibleCharacters: [{ name: "乙", position, orientation: "正面", actionIn: "入画", actionOut: "出画" }],
    visibleProps: [],
    actionIn: "静止",
    actionOut: "静止",
  });

/** 盘上镜:出了图(图片镜,分镜图源=mediaRef),连续性三层齐全。 */
const layered = (table: string = tableText): StoryboardItem[] => {
  const semantics = JSON.parse(SEMANTICS("左上格")) as StoryboardItem["shotSemantics"];
  return produced(table).map((item) => {
    const staged: StoryboardItem = {
      ...item,
      mediaRef: { kind: "image", path: `project-file://img/${item.index}.png` },
      shotSemantics: semantics,
      continuityState: {
        groupId: "group-ep-1",
        sceneVersionId: "scene-room:v1",
        sceneViewpointId: "room",
        lighting: "清晨冷色漫射雾光",
        palette: "墨青、灰蓝",
        actionIn: "静止",
        actionOut: "静止",
        characters: [{ characterId: "char-yi", versionId: "char-yi:v1", position: "左上格", orientation: "正面", actionIn: "入画", actionOut: "出画" }],
        sourceSemanticsFingerprint: storyboardShotSemanticsFingerprint(semantics),
        inputFingerprint: "",
      },
      orderedReferenceManifest: [{ order: 1, assetId: "char-yi", assetName: "乙", assetKind: "character" }],
    };
    staged.continuityState!.inputFingerprint = visualContinuityFingerprint(staged);
    return { ...staged, sourceFingerprint: storyboardSourceFingerprint(staged) };
  });
};

const saveTable = (table: string, baseline: string = tableText): void => {
  useStudioStore.getState().replaceStoryboardsForEpisode("ep-1", derive(rowsOf(table)), { baselineItems: derive(rowsOf(baseline)) });
};

describe("分镜表保存后的「沿用现有画面」(1224;留底 + 重烘连续性指纹)", () => {
  it("R1 表保存清两层时,有产出的镜留底:被清的状态与清单、分镜图路径、产出代数、原因", () => {
    const [stored] = seed(layered()).slice(1, 2);
    saveTable(editCell(tableText, 2, 15, SEMANTICS("左后")));
    const saved = currentStoryboards()[1];
    expect(saved?.continuityState).toBeUndefined();
    expect(saved?.orderedReferenceManifest).toBeUndefined();
    expect(saved?.stale).toBe(true);
    expect(saved?.shotSemantics?.visibleCharacters[0]?.position).toBe("左后");
    expect(saved?.supersededContinuity).toMatchObject({
      continuityState: stored?.continuityState,
      orderedReferenceManifest: stored?.orderedReferenceManifest,
      roster: { visibleCharacterNames: ["乙"], personFree: false, sceneViewpointId: "room", visiblePropNames: [] },
      imagePath: "project-file://img/2.png",
      outputVersion: stored?.outputVersion,
      reason: STORYBOARD_TABLE_SAVE_STALE_REASON,
    });
  });

  it("R2 没产出的镜不留底", () => {
    const bare = derive(rowsOf(tableText));
    useStudioStore.setState({
      storyboards: bare.map((item, position) => (position === 0 ? { ...item, continuityState: layered()[0]!.continuityState } : item)),
      activeChapterId: "ep-1",
    });
    saveTable(editCell(tableText, 1, 2, "空房里多了一个人"));
    expect(currentStoryboards()[0]?.continuityState).toBeUndefined();
    expect(currentStoryboards()[0]?.supersededContinuity).toBeUndefined();
    expect(currentStoryboards()[0]?.stale).not.toBe(true);
  });

  it("R3 连改两次:保留最早那份留底", () => {
    seed(layered());
    const once = editCell(tableText, 2, 2, "灯下对坐,乙入画");
    saveTable(once);
    const firstStash = currentStoryboards()[1]?.supersededContinuity;
    saveTable(editCell(once, 2, 2, "灯下对坐,乙入画落座"), once);
    expect(currentStoryboards()[1]?.supersededContinuity).toBe(firstStash);
  });

  it("R4 沿用:清过期、两层按当前语义重建、来源指纹不漂移、审核回待审、图片人审不动", () => {
    const seeded = seed(layered());
    saveTable(editCell(tableText, 2, 15, SEMANTICS("左后")));
    const saved = currentStoryboards()[1]!;
    const imageReviewBefore = saved.imageReview;
    expect(storyboardContinuityStateIssues(saved)).toMatchObject([{ code: "continuity.missing" }]);
    useStudioStore.getState().rebakeStoryboardContinuity(saved.id);
    const reused = currentStoryboards()[1]!;
    expect(reused).not.toBe(saved);
    expect(reused.stale).toBe(false);
    expect(reused.staleReason).toBeUndefined();
    expect(reused.staleSince).toBeUndefined();
    expect(reused.supersededContinuity).toBeUndefined();
    expect(reused.continuityState?.characters[0]?.position).toBe("左后");
    expect(reused.continuityState?.groupId).toBe("group-ep-1");
    expect(reused.orderedReferenceManifest).toEqual(saved.supersededContinuity?.orderedReferenceManifest);
    expect(storyboardContinuityStateIssues(reused)).toEqual([]);
    expect(storyboardSourceFingerprintDrifted(reused)).toBe(false);
    expect(reused.visualReview).toMatchObject({ status: "pending", reasons: [STORYBOARD_REUSE_PICTURE_REVIEW_REASON] });
    expect(reused.imageReview).toBe(imageReviewBefore);
    expect(reused.mediaRef).toEqual(saved.mediaRef);
    expect(reused.outputVersion).toBe(saved.outputVersion);
    // 没动的镜仍是原对象
    expect(currentStoryboards()[0]).toBe(seeded[0]);
    expect(currentStoryboards()[2]).toBe(seeded[2]);
  });

  it("R5 沿用过的镜不能再用:抛「未过期」,镜逐字不变", () => {
    seed(layered());
    saveTable(editCell(tableText, 2, 15, SEMANTICS("左后")));
    const saved = currentStoryboards()[1]!;
    useStudioStore.getState().rebakeStoryboardContinuity(saved.id);
    const reused = currentStoryboards()[1]!;
    const snapshot = structuredClone(reused);
    expect(() => useStudioStore.getState().rebakeStoryboardContinuity(reused.id)).toThrow("未过期");
    expect(currentStoryboards()[1]).toBe(reused);
    expect(currentStoryboards()[1]).toEqual(snapshot);
  });

  it("R6 不是表保存标过期的镜(没有留底):抛「只能重新出图」,镜逐字不变", () => {
    const seeded = seed(produced().map((item, position) => (position === 1 ? { ...item, stale: true, staleReason: "引用的角色、场景或道具基准资产已变化" } : item)));
    const snapshot = structuredClone(seeded[1]);
    expect(() => useStudioStore.getState().rebakeStoryboardContinuity(seeded[1]!.id)).toThrow("只能重新出图");
    expect(currentStoryboards()[1]).toBe(seeded[1]);
    expect(currentStoryboards()[1]).toEqual(snapshot);
  });

  it("R7 表里多出一个出镜角色(画面里多不出这个人):抛「出镜阵容变了」,镜逐字不变", () => {
    seed(layered());
    const twoPeople = JSON.stringify({
      sceneViewpointId: "room",
      personFree: false,
      visibleCharacters: [
        { name: "乙", position: "左后", orientation: "正面", actionIn: "入画", actionOut: "出画" },
        { name: "丙", position: "右下", orientation: "正面", actionIn: "入画", actionOut: "出画" },
      ],
      visibleProps: [],
      actionIn: "静止",
      actionOut: "静止",
    });
    saveTable(editCell(tableText, 2, 15, twoPeople));
    const saved = currentStoryboards()[1]!;
    expect(saved.supersededContinuity).toBeDefined();
    const snapshot = structuredClone(saved);
    expect(() => useStudioStore.getState().rebakeStoryboardContinuity(saved.id)).toThrow("出镜阵容变了");
    expect(currentStoryboards()[1]).toBe(saved);
    expect(currentStoryboards()[1]).toEqual(snapshot);
  });

  it("R8 表保存后又经单镜编辑改了文字(updateStoryboard):留底还在,照样能沿用", () => {
    seed(layered());
    saveTable(editCell(tableText, 2, 15, SEMANTICS("左后")));
    useStudioStore.getState().updateStoryboard(currentStoryboards()[1]!.id, { prompt: "灯下对坐，乙持灯而立" });
    const edited = currentStoryboards()[1]!;
    expect(edited.stale).toBe(true);
    expect(edited.continuityState).toBeUndefined();
    expect(edited.supersededContinuity).toBeDefined();
    useStudioStore.getState().rebakeStoryboardContinuity(edited.id);
    const reused = currentStoryboards()[1]!;
    expect(reused.stale).toBe(false);
    expect(reused.continuityState?.characters[0]?.position).toBe("左后");
    expect(reused.prompt).toBe("灯下对坐，乙持灯而立");
    expect(storyboardContinuityStateIssues(reused)).toEqual([]);
  });
});
