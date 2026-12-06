// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseStoryboardTable, toStoryboardItems, type StoryboardTableRow } from "@/lib/studio/storyboard-table";
import { STORYBOARD_TABLE_SAVE_STALE_REASON } from "@/lib/studio/storyboard-item-diff";
import { approvedVisualReview, visualReviewInputFingerprint } from "@/lib/studio/visual-continuity";
// F-6(1202 晚整改):读回校验基准 D-5=节点现载荷 docText(与本函数同源解析)== 已存文本
import { resolveWorkflowNodeDocumentText } from "@/lib/studio/workflow-node-document-text";
import type { AgentWorkData, StoryboardItem } from "@/types/studio";
import { useStudioStore } from "@/stores/studio/studio-store";
import { storyboardSourceFingerprint } from "@/stores/studio/studio-store-continuity-helpers";
import { runCanvasStageDocSave, type StageStashRequest } from "./canvas-stage-hooks";
import { saveWorkflowNodeDocument } from "./useWorkflowNodeEditor";

afterEach(() => {
  useStudioStore.getState().resetStudioWorkflow();
  vi.clearAllMocks();
});

// 机器例夹具(implement.md WP-2「RED(管线)」):盘上镜同 WP-1 的 T/storyboard-slice.table-save.test.ts
// (同一张表、同一个 ROW,三行各不相同),另有旧表条目与章条目。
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

/** 去掉四个产出字段(与「有产出」判定同一口径)。 */
const withoutOutput = (item: StoryboardItem): StoryboardItem => {
  const bare: StoryboardItem = { ...item };
  delete bare.mediaRef;
  delete bare.audioRef;
  delete bare.imageWorkflowId;
  delete bare.imageWorkflowNodeId;
  return bare;
};

/** 旧表条目(编辑浮层预填的取法=本章最新一条 storyboardTable,同一来源)。 */
const TABLE_WORK: AgentWorkData = {
  id: "work-1",
  key: "storyboardTable",
  episodeId: "ep-1",
  data: tableText,
  createdAt: 1,
  updatedAt: 1,
};
const CHAPTER = { id: "ep-1", index: 1, title: "第一章", importedAt: 1 };
const CHAPTER_2 = { id: "ep-2", index: 2, title: "第二章", importedAt: 1 };

/** 把盘上镜的深拷贝连同旧表条目、章条目放进真 store,返回放入的那些镜对象。 */
const seed = (items: StoryboardItem[] = produced()): StoryboardItem[] => {
  const storyboards = structuredClone(items);
  useStudioStore.setState({
    storyboards,
    agentWorkData: [TABLE_WORK],
    novelChapters: [CHAPTER],
    entityExtractions: [],
    activeChapterId: "ep-1",
  });
  return storyboards;
};

type SaveInput = Parameters<typeof saveWorkflowNodeDocument>[0];

/** 保存来源:node_editor=App 工作流节点「编辑」浮层(saveWorkflowNodeEdit 不传 source 时的缺省);canvas=画布内编辑浮层。 */
type SaveSource = NonNullable<SaveInput["source"]>;

/** E1 的调用形态(两个保存依赖与来源可注入;来源缺省画布)。 */
const saveTable = (
  text: string,
  saveAgentWorkData: SaveInput["saveAgentWorkData"] = vi.fn(),
  source: SaveSource = "canvas",
) =>
  saveWorkflowNodeDocument({
    kind: "storyboardTable",
    text,
    episodeId: "ep-1",
    projectId: "p",
    saveAgentWorkData,
    saveScriptPlan: vi.fn(),
    source,
  });

/**
 * 抓错助手:抓下错误、要求它是 Error、回它的 message,各例再 toBe 原文整句相等——
 * vitest 的 rejects.toThrow(字符串) 只判「包含」,判不出原文多字少字。
 */
const rejection = async (run: () => Promise<unknown>) => {
  const error = await run().then(() => undefined, (e: unknown) => e);
  expect(error).toBeInstanceOf(Error);
  return (error as Error).message;
};

const GUARD_A_APP_TEXT =
  "分镜表未保存：你编辑的是「第一章」的分镜表，而界面当前选的是「第二章」。请先把界面切到「第一章」，再重新打开编辑并保存。";

describe("saveWorkflowNodeDocument 分镜表文本分支(三道护栏与增量落镜;经真管线与真 store)", () => {
  it("E1 一字不改保存:镜逐字段不变(今天必红)", async () => {
    const seeded = seed();
    const result = await saveTable(tableText);
    expect(result.message).toBe("分镜表已保存：内容与上一版相同，3 镜未改动");
    const saved = useStudioStore.getState().storyboards;
    expect(saved[0]).toBe(seeded[0]);
    expect(saved[1]).toBe(seeded[1]);
    expect(saved[2]).toBe(seeded[2]);
  });

  it("E2 只改一格:只有这一镜变(今天必红)", async () => {
    const seeded = seed();
    const [first, second, third] = seeded;
    const result = await saveTable(editCell(tableText, 2, 8, "起身相迎"));
    const [savedFirst, savedSecond, savedThird] = useStudioStore.getState().storyboards;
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
    expect(result.message).toBe("分镜表已保存：改了 1 镜（#2），其余 2 镜未动；#2 已有产出，已标过期待重审");
  });

  it("E3 护栏 a(App 来源):拒绝、零写、留编辑器的那句原文", async () => {
    seed();
    // 章名取 novelChapters 的 title,所以原文里是章名而不是章 id
    useStudioStore.setState({ activeChapterId: "ep-2", novelChapters: [CHAPTER, CHAPTER_2] });
    const before = useStudioStore.getState().storyboards;
    const saveAgentWorkData = vi.fn();
    // App 编辑浮层的调用形态(source 缺省即 node_editor);画布来源见 E4
    const message = await rejection(() => saveTable(tableText, saveAgentWorkData, "node_editor"));
    expect(message).toBe(GUARD_A_APP_TEXT);
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(useStudioStore.getState().storyboards).toBe(before);
  });

  it("E4 护栏 a(画布来源):经真的 runCanvasStageDocSave 走同一管线", async () => {
    seed();
    useStudioStore.setState({ activeChapterId: "ep-2", novelChapters: [CHAPTER, CHAPTER_2] });
    const before = useStudioStore.getState().storyboards;
    const request = vi.fn(
      async <T,>(_method: string, _path: string, _options?: unknown) =>
        ({ projectId: "p", episodeId: "ep-1", stageKey: "storyboardTable", text: tableText }) as T,
    ) as unknown as StageStashRequest;
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    // productionEpisodeId 不是缺省章 episode-1,所以章定位原样回 ep-1
    const message = await rejection(() =>
      runCanvasStageDocSave({
        saveId: "s1",
        request,
        projectId: "p",
        productionEpisodeId: "ep-1",
        saveAgentWorkData: saveAgentWorkData as never,
        saveScriptPlan: saveScriptPlan as never,
      }),
    );
    expect(message).toBe(GUARD_A_APP_TEXT);
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(useStudioStore.getState().storyboards).toBe(before);
  });

  it("E5 护栏 c:有产出的章删行 → 拒绝、零写、原文", async () => {
    seed();
    const before = useStudioStore.getState().storyboards;
    const saveAgentWorkData = vi.fn();
    const message = await rejection(() => saveTable(buildTable([ROW(1), ROW(2)]), saveAgentWorkData));
    expect(message).toBe(
      "分镜表未保存：这一章已经有图、视频或配音，不能删除分镜行（旧表 3 行，新表 2 行）。镜的编号按行号定，行一少，后面的镜就会和已有的图、视频、人审错位。本次没有保存，修改仍在编辑框里。",
    );
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(useStudioStore.getState().storyboards).toBe(before);
  });

  it("E6 护栏 c:追加的同时改前面的行 → 拒绝、零写、原文", async () => {
    seed();
    const before = useStudioStore.getState().storyboards;
    const saveAgentWorkData = vi.fn();
    const fourRowsEdited = editCell(buildTable([ROW(1), ROW(2), ROW(3), ROW(4)]), 2, 8, "起身相迎");
    const message = await rejection(() => saveTable(fourRowsEdited, saveAgentWorkData));
    expect(message).toBe(
      "分镜表未保存：这一章已经有图、视频或配音，追加新行时不能同时改动前面的行（旧表 3 行，新表 4 行，前 3 行中有 1 行被改动）。请分两次保存：先保存对前面行的修改，再追加新行。本次没有保存，修改仍在编辑框里。",
    );
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(useStudioStore.getState().storyboards).toBe(before);
  });

  it("E7 护栏 b:没有旧表而本章有带产出的镜 → 拒绝、零写;没有旧表也没有产出 → 仍是今天的整章重落与今天的回执", async () => {
    const seeded = seed();
    useStudioStore.setState({ agentWorkData: [] }); // = 没有旧表
    const before = useStudioStore.getState().storyboards;
    const saveAgentWorkData = vi.fn();
    const message = await rejection(() => saveTable(tableText, saveAgentWorkData));
    expect(message).toBe(
      "分镜表未保存：这一章没有可对照的旧分镜表，只能按新表整章重建；而本章的第 1、2、3 镜已经有图、视频或配音，重建会把它们盖回表里的旧值并标成过期。本次没有保存，修改仍在编辑框里。",
    );
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(useStudioStore.getState().storyboards).toBe(before);

    // 后半:把三镜的产出字段去掉后再存——没有旧表也没有产出,照旧整章重建
    const bare = seeded.map(withoutOutput);
    useStudioStore.setState({ storyboards: bare });
    const rebuilt = await saveTable(tableText);
    expect(rebuilt.message).toBe("分镜表已保存：3 条分镜");
    const saved = useStudioStore.getState().storyboards;
    for (const shot of bare) {
      const rebuiltShot = saved.find((item) => item.id === shot.id);
      // 断言带镜 id:三镜各自红在哪一镜,报错里分得清
      expect(rebuiltShot, `重建后应有镜 ${shot.id}`).toBeDefined();
      expect(rebuiltShot, `重建后 ${shot.id} 应是新对象`).not.toBe(shot);
    }
  });

  it("E8 增量路径先落镜、后存文本", async () => {
    seed();
    const saveAgentWorkData = vi.fn(() => {
      expect(useStudioStore.getState().storyboards[1]?.videoDesc).toBe("起身相迎");
    });
    await saveTable(editCell(tableText, 2, 8, "起身相迎"), saveAgentWorkData as never);
    expect(saveAgentWorkData).toHaveBeenCalledTimes(1);
  });

  it("E9 画布来源的文本照旧原文落库,读回基准照旧成立", async () => {
    const seeded = seed();
    const text = `  ${tableText}\n`; // 前后各带空白:仍须逐字
    const result = await saveTable(text, useStudioStore.getState().saveAgentWorkData);
    // 节点现载荷 docText(画布 readBack 的取数口)=== 已存文本
    expect(resolveWorkflowNodeDocumentText(useStudioStore.getState(), "storyboardTable", "ep-1")).toBe(text);
    expect(result.message).toBe("分镜表已保存：内容与上一版相同，3 镜未改动");
    const saved = useStudioStore.getState().storyboards;
    expect(saved[0]).toBe(seeded[0]);
    expect(saved[1]).toBe(seeded[1]);
    expect(saved[2]).toBe(seeded[2]);
  });

  it("E10 护栏 a 先于护栏 b/整章重落:界面在第二章、目标章的镜不在内存、有旧表 → 仍被护栏 a 拒、零写", async () => {
    // 真实险情(design §3.7):界面在别章时,目标章的镜不在内存——studio-store.ts:406-434 的 mergeWindow
    // 只留目标章的镜。护栏 a 若排到护栏 b 之后,这里会走「旧表与内存里的镜对不上 → 内存里没有带产出的
    // 镜 → 整章重落」:文本落库,并按表建出一批无产出的新镜。E3/E4 把目标章的镜放在内存里,量不到这一条。
    const storyboards: StoryboardItem[] = [];
    useStudioStore.setState({
      storyboards,
      agentWorkData: [TABLE_WORK],
      novelChapters: [CHAPTER, CHAPTER_2],
      entityExtractions: [],
      activeChapterId: "ep-2",
    });
    const saveAgentWorkData = vi.fn();
    const message = await rejection(() => saveTable(tableText, saveAgentWorkData, "node_editor"));
    expect(message).toBe(GUARD_A_APP_TEXT);
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    const after = useStudioStore.getState().storyboards;
    expect(after).toHaveLength(0);
    expect(after).toBe(storyboards);
  });
});
