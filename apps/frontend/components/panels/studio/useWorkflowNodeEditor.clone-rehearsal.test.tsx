// @vitest-environment jsdom
/**
 * 克隆推演(缺陷 12-03-storyboard-table-save-clobber;implement.md WP-3、design §7「克隆推演」)。
 *
 * 在真实数据的克隆上,用修后的真管线(saveWorkflowNodeDocument)、真校验、真 store action
 * (useStudioStore 上的 saveAgentWorkData 与 replaceStoryboardsForEpisode)、真分片规划器
 * (planStudioWorkflowShards + retainStudioWorkflowWindowShardReferences)把五项必见结果
 * (C1–C6)逐项量出来。
 *
 * 只在同时给了 MYSTUDIO_CLONE_STORE(克隆里 studio-workflow 目录的绝对路径)与
 * MYSTUDIO_CLONE_CHAPTER(要量的章 id)时才跑;缺任一则整件跳过(未给克隆,跳过)。都给了才跑,
 * 且 beforeAll 先核两件事:该目录下有 manifest.json、有标记文件 .clone-rehearsal(拷贝步骤建的)。
 * 缺任一 → 抛错让整件红(设了环境变量却指错地方,不许静默跳过被读成通过)。
 *
 * 整件只读克隆(node:fs 只 readFileSync),不写克隆也不写真存盘:测试环境里 store 的持久化到不了
 * 任何文件——没有桌面桥、没有激活项目,setItem 在来源准入处就返回
 * (apps/frontend/lib/storage/storage-project-sharded.ts 的 setItem)。克隆是本件自己用 node:fs
 * 读进来的,不经存储适配器。
 *
 * 每例结束打印一行 CLONE_REHEARSAL {…}:只放计数、镜号、片名与布尔读数,不放条目原文。
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { useStudioStore } from "@/stores/studio/studio-store";
import {
  STORYBOARD_TABLE_SAVE_STALE_REASON,
  storyboardHasOutput,
} from "@/lib/studio/storyboard-item-diff";
import {
  mergeStudioWorkflowShards,
  parseStudioWorkflowShardManifest,
  planStudioWorkflowShards,
  type StudioWorkflowShardManifest,
} from "@/lib/storage/studio-workflow-shards";
import { retainStudioWorkflowWindowShardReferences } from "@/lib/storage/studio-workflow-window-plan";
import { latestAgentWork, stableRunFingerprint } from "@/lib/studio/workflow-helpers";
import type { AgentWorkData, EntityExtractionResult, NovelChapter, StoryboardItem } from "@/types/studio";
import { runCanvasStageDocSave, type StageStashRequest } from "./canvas-stage-hooks";
import { saveWorkflowNodeDocument } from "./useWorkflowNodeEditor";

const CLONE = process.env.MYSTUDIO_CLONE_STORE;
const CHAPTER = process.env.MYSTUDIO_CLONE_CHAPTER;
const hasClone = Boolean(CLONE && CHAPTER);
if (!hasClone) {
  console.log("CLONE_REHEARSAL 未给克隆,跳过(须同时给 MYSTUDIO_CLONE_STORE 与 MYSTUDIO_CLONE_CHAPTER)");
}
const describeClone = hasClone ? describe : describe.skip;

// ---- 表文本的行级改法(只动行文本;列号从 1 起,与 WP-2 的 E 件同一套)----
// 1 序号、2 画面描述、3 场景、4 关联资产名称、5 时长、6 景别、7 运镜、8 角色动作、9 朝向、
// 10 空间关系、11 情绪、12 台词、13 音效、14 关联资产ID、15 出镜语义JSON
const ROW_LINE = /^\|\s*(\d+)\s*\|/;
const isRowLine = (line: string): boolean => ROW_LINE.test(line.trim());
const rowNumber = (line: string): number => Number(ROW_LINE.exec(line.trim())?.[1] ?? Number.NaN);
const rowLinesOf = (text: string): string[] => text.split("\n").filter(isRowLine);
const withCell = (line: string, column: number, value: string): string => {
  const fields = line.split("|");
  fields[column] = ` ${value} `;
  return fields.join("|");
};
const withNumber = (line: string, number: number): string => withCell(line, 1, String(number));
const editCell = (text: string, rowIndex: number, column: number, value: string): string =>
  text
    .split("\n")
    .map((line) => (isRowLine(line) && rowNumber(line) === rowIndex ? withCell(line, column, value) : line))
    .join("\n");

// 「最后一行表行」用循环找:findLastIndex 不在本仓 tsconfig 的 lib 里。
const lastRowPosition = (lines: string[]): number => {
  let last = -1;
  lines.forEach((line, position) => {
    if (isRowLine(line)) last = position;
  });
  return last;
};

/** 删末行。 */
const removeLastRow = (text: string): string => {
  const lines = text.split("\n");
  lines.splice(lastRowPosition(lines), 1);
  return lines.join("\n");
};

/** 在第 after 行之后插一行:照抄第 after+1 行、只改画面描述;其后各行的序号顺延。 */
const insertRowAfter = (text: string, after: number, description: string): string => {
  const lines = text.split("\n");
  const afterPosition = lines.findIndex((line) => isRowLine(line) && rowNumber(line) === after);
  const source = lines.slice(afterPosition + 1).find(isRowLine);
  if (!source) throw new Error(`表里没有第 ${after + 1} 行可照抄`);
  return lines
    .flatMap((line) => {
      if (!isRowLine(line)) return [line];
      const number = rowNumber(line);
      if (number === after) return [line, withCell(withNumber(source, after + 1), 2, description)];
      if (number > after) return [withNumber(line, number + 1)];
      return [line];
    })
    .join("\n");
};

/**
 * 末尾追加一行:照抄第 copyFrom 行、只改序号。新行要插在最后一行表行之后(即 </storyboardTable> 之前),
 * 不是全文末尾——表包在 <storyboardTable> 标签里,标签外还有说明文字,追加到全文末尾解析不到。
 */
const appendRowCopy = (text: string, copyFrom: number, number: number): string => {
  const lines = text.split("\n");
  const source = lines.find((line) => isRowLine(line) && rowNumber(line) === copyFrom);
  if (!source) throw new Error(`表里没有第 ${copyFrom} 行可照抄`);
  lines.splice(lastRowPosition(lines) + 1, 0, withNumber(source, number));
  return lines.join("\n");
};

// ---- 克隆窗口态(beforeAll 里从克隆只读装进来的)----
let manifest: StudioWorkflowShardManifest;
/** 盘上窗口分片(非章 + 目标章)合出的 state;规划分片时当底。 */
let windowState: Record<string, unknown>;
let windowVersion: number;
let storedShots: StoryboardItem[];
let storedWork: AgentWorkData[];
let storedEntities: EntityExtractionResult[];
let chapter: NovelChapter;
/** 「界面当前章」的章条目:取清单 chapterIndex 里第一条 ≠ 目标章的。 */
let otherChapter: NovelChapter;
/** 旧表原文 = 本章最新一条 storyboardTable 条目(与编辑浮层预填、与管线取旧表同一取法)。 */
let tableText: string;
/** 旧表行数(= 盘上镜数,见 beforeAll 的核对)。 */
let rowCount: number;

const current = () => useStudioStore.getState().storyboards;
const byIndex = (index: number) => current().find((item) => item.index === index);

/**
 * 被换掉的镜号(保存后按序号找回来,已不是放入的那个对象)。身份、序列化、数组同一性的断言一律写成
 * 布尔式或镜号清单:真实数据的镜整条打出来就是条目原文,失败输出里只报镜号与布尔。
 */
const replacedIndices = (seeded: StoryboardItem[]): number[] =>
  seeded.filter((item) => byIndex(item.index) !== item).map((item) => item.index);
const sameSerialization = (before: string[], items: Array<StoryboardItem | undefined>): boolean =>
  before.length === items.length
  && items.every((item, position) => item !== undefined && stableRunFingerprint(item) === before[position]);

/** 把该章的镜(深拷贝)、agentWorkData、实体集、章条目连同界面当前章放进真 store,返回放入的镜对象。 */
const seed = (activeChapterId: string = CHAPTER ?? ""): StoryboardItem[] => {
  useStudioStore.setState({
    storyboards: structuredClone(storedShots),
    agentWorkData: structuredClone(storedWork),
    entityExtractions: structuredClone(storedEntities),
    novelChapters: [structuredClone(chapter), structuredClone(otherChapter)],
    activeChapterId,
  });
  return current();
};

/**
 * 该章 storyboards 域的片名:真分片规划器 + 窗口保留规则。窗口态以盘上窗口分片合出的 state 为底,
 * 镜、agentWorkData、章条目、界面当前章换成 store 现值。「暖基线」= 保存前按不变状态规划一次的片名
 * 集合——盘上第一章 storyboards-001 的文件名与内容不符是既有状态(design §2.8),拿暖基线当参照
 * 才量得出「这次保存改了哪几片」。
 */
const storyboardShardNames = (): string[] => {
  const state = useStudioStore.getState();
  const plan = planStudioWorkflowShards(
    JSON.stringify({
      state: {
        ...windowState,
        storyboards: state.storyboards,
        agentWorkData: state.agentWorkData,
        novelChapters: state.novelChapters,
        activeChapterId: state.activeChapterId,
      },
      version: windowVersion,
    }),
    { emitChapterIndex: true },
  );
  retainStudioWorkflowWindowShardReferences(plan, manifest);
  return plan.manifest.shards.filter((name) => name.startsWith(`chapters/${CHAPTER}/storyboards-`));
};

type SaveAgentWorkData = Parameters<typeof saveWorkflowNodeDocument>[0]["saveAgentWorkData"];

/** App 工作流节点「编辑」浮层的调用形态;保存依赖缺省用真 store 的 saveAgentWorkData。 */
const saveFromApp = (
  text: string,
  saveAgentWorkData: SaveAgentWorkData = useStudioStore.getState().saveAgentWorkData,
) =>
  saveWorkflowNodeDocument({
    kind: "storyboardTable",
    text,
    episodeId: CHAPTER ?? "",
    projectId: "clone-rehearsal",
    saveAgentWorkData,
    saveScriptPlan: vi.fn(),
    source: "node_editor",
  });

/**
 * 抓错助手:抓下错误、要求它是 Error、回它的 message,各例再 toBe 原文整句相等——
 * vitest 的 rejects.toThrow(字符串) 只判「包含」,判不出原文多字少字(与 WP-2 的 E 件同一个助手)。
 */
const rejection = async (run: () => Promise<unknown>) => {
  const error = await run().then(() => undefined, (e: unknown) => e);
  expect(error).toBeInstanceOf(Error);
  return (error as Error).message;
};

const log = (label: string, data: Record<string, unknown>) =>
  console.log(`CLONE_REHEARSAL ${label} ${JSON.stringify(data)}`);

const chapterFromIndex = (record: Record<string, unknown>): NovelChapter => ({
  ...(record as unknown as NovelChapter),
  id: String(record.id),
  index: Number(record.index),
  title: String(record.title ?? record.id),
  importedAt: Number(record.importedAt ?? 0),
});

afterEach(() => {
  useStudioStore.getState().resetStudioWorkflow();
  vi.clearAllMocks();
});

describeClone("克隆推演(真实数据克隆;只读克隆,不写克隆也不写真存盘)", () => {
  beforeAll(() => {
    if (!CLONE || !CHAPTER) throw new Error("未给克隆");
    // 核对一:克隆目录下有 manifest.json;核对二:有拷贝步骤建的标记文件。缺任一=指错了地方,整件红。
    if (!existsSync(path.join(CLONE, "manifest.json"))) {
      throw new Error(`克隆里没有 manifest.json:${CLONE}`);
    }
    if (!existsSync(path.join(CLONE, ".clone-rehearsal"))) {
      throw new Error(`克隆里没有 .clone-rehearsal 标记(不是按克隆步骤拷出来的目录,拒绝当克隆用):${CLONE}`);
    }
    const parsed = parseStudioWorkflowShardManifest(readFileSync(path.join(CLONE, "manifest.json"), "utf8"));
    if (!parsed) throw new Error("克隆里的 manifest.json 不是 studio-workflow 分片清单");
    manifest = parsed;

    // 窗口分片 = 清单里不以 chapters/ 开头的、或以 chapters/<目标章>/ 开头的;合出 state 与 version。
    const chapterPrefix = `chapters/${CHAPTER}/`;
    const windowShardNames = manifest.shards.filter((name) => !name.startsWith("chapters/") || name.startsWith(chapterPrefix));
    const window = mergeStudioWorkflowShards(windowShardNames.map((name) => readFileSync(path.join(CLONE, name), "utf8")));
    windowState = window.state;
    windowVersion = window.version;

    storedShots = structuredClone(
      (windowState.storyboards as StoryboardItem[] | undefined)?.filter((item) => item.episodeId === CHAPTER) ?? [],
    );
    storedWork = structuredClone((windowState.agentWorkData as AgentWorkData[] | undefined) ?? []);
    // 实体集按 episodeId 取,与管线取 characters 的查找同一口径。
    storedEntities = structuredClone(
      (windowState.entityExtractions as EntityExtractionResult[] | undefined)?.filter(
        (item) => item.episodeId === CHAPTER,
      ) ?? [],
    );
    const chapterRecord =
      (windowState.novelChapters as Array<Record<string, unknown>> | undefined)?.find((item) => item.id === CHAPTER)
      ?? manifest.chapterIndex?.find((item) => item.id === CHAPTER);
    const otherRecord = manifest.chapterIndex?.find((item) => item.id !== CHAPTER);
    if (!chapterRecord) throw new Error(`克隆里没有章 ${CHAPTER} 的章条目`);
    if (!otherRecord) throw new Error("克隆清单的 chapterIndex 里没有别的章,无法当「界面当前章」");
    chapter = chapterFromIndex(chapterRecord);
    otherChapter = chapterFromIndex(otherRecord);

    tableText = latestAgentWork(storedWork, "storyboardTable", CHAPTER, { allowUnscopedFallback: false });
    rowCount = rowLinesOf(tableText).length;
    // 数据状态前提(1206:第一章 19 行对 19 镜、镜全带产出、第 3 镜带产出):不成立时本件的期望要按新数据
    // 重写——先明着报出来,不让它伪装成「修法失效」。
    if (rowCount !== storedShots.length || !storedShots.every((item, position) => item.index === position + 1)) {
      throw new Error(`数据状态已变:旧表 ${rowCount} 行与盘上 ${storedShots.length} 镜对不上(镜序号须恰是 1..N)`);
    }
    if (!storedShots[2] || !storyboardHasOutput(storedShots[2])) {
      throw new Error("数据状态已变:第 3 镜没有产出,C2 / C5 的「已标过期待重审」期望要按新数据重写");
    }
    log("窗口", {
      chapter: CHAPTER,
      windowShards: windowShardNames.length,
      rows: rowCount,
      shotsWithOutput: storedShots.filter(storyboardHasOutput).length,
      agentWorkEntries: storedWork.length,
      characters: storedEntities.find((item) => item.episodeId === CHAPTER)?.characters.length ?? 0,
    });
  });

  it("C1 一字不改保存:全章镜逐字段不变、仍是原对象", async () => {
    const seeded = seed();
    const before = seeded.map(stableRunFingerprint);
    const warm = storyboardShardNames();
    const result = await saveFromApp(tableText);
    const after = current();
    const renamed = storyboardShardNames().filter((name) => !warm.includes(name));
    const replaced = replacedIndices(seeded);
    const sameFields = sameSerialization(before, after);
    log("C1", {
      shots: seeded.length,
      sameObjects: seeded.length - replaced.length,
      sameFields,
      warm: warm.length,
      renamed: renamed.length,
      messageMatches: result.message === `分镜表已保存：内容与上一版相同，${rowCount} 镜未改动`,
    });
    expect(result.message).toBe(`分镜表已保存：内容与上一版相同，${rowCount} 镜未改动`);
    expect(after.length, "镜数应不变").toBe(seeded.length);
    expect(replaced, "被换掉的镜应是零个(整章重落会把整章镜换成新对象)").toHaveLength(0);
    expect(sameFields, "保存前后逐镜稳定序列化应相等").toBe(true);
    expect(renamed, "暖基线下 storyboards 片名改动数应是 0").toHaveLength(0);
  });

  it("C2 只改一格(第 3 镜「角色动作」):只有这一镜变", async () => {
    const seeded = seed();
    const third = seeded.find((item) => item.index === 3);
    const others = seeded.filter((item) => item.index !== 3);
    const othersBefore = others.map(stableRunFingerprint);
    const warm = storyboardShardNames();
    const result = await saveFromApp(editCell(tableText, 3, 8, "甲快步上前按住桌角"));
    const saved = byIndex(3);
    const names = storyboardShardNames();
    const othersReplaced = replacedIndices(others);
    const othersSameFields = sameSerialization(othersBefore, others.map((item) => byIndex(item.index)));
    log("C2", {
      othersSame: others.length - othersReplaced.length,
      othersSameFields,
      warm: warm.length,
      now: names.length,
      renamed: names.filter((name) => !warm.includes(name)).length,
      messageMatches:
        result.message === `分镜表已保存：改了 1 镜（#3），其余 ${rowCount - 1} 镜未动；#3 已有产出，已标过期待重审`,
      thirdIsNewObject: saved !== third,
      videoDescIsNew: saved?.videoDesc === "甲快步上前按住桌角",
      stale: saved?.stale,
      review: saved?.visualReview?.status,
      imageReview: saved?.imageReview?.status,
      state: saved?.state,
      mediaRefSame: JSON.stringify(saved?.mediaRef) === JSON.stringify(third?.mediaRef),
    });
    expect(result.message).toBe(
      `分镜表已保存：改了 1 镜（#3），其余 ${rowCount - 1} 镜未动；#3 已有产出，已标过期待重审`,
    );
    expect(othersReplaced, "除第 3 镜外,其余镜应仍是放入的那些对象").toHaveLength(0);
    expect(othersSameFields, "其余镜保存前后应逐字段相等").toBe(true);
    expect(saved !== third, "第 3 镜应是改写后的新对象").toBe(true);
    expect(saved?.videoDesc).toBe("甲快步上前按住桌角");
    expect(saved?.stale).toBe(true);
    expect(saved?.visualReview?.status).toBe("pending");
    expect(saved?.imageReview?.status).toBe("approved");
    expect(saved?.state).toBe("ready");
    expect(JSON.stringify(saved?.mediaRef) === JSON.stringify(third?.mediaRef), "第 3 镜的 mediaRef 应与保存前相等").toBe(true);
  });

  it("C3 界面选的章 ≠ 编辑的章时拒绝保存并说明(App 来源与画布来源各一次)", async () => {
    seed(otherChapter.id);
    const before = current();
    const title = chapter.title.trim();
    const expected =
      `分镜表未保存：你编辑的是「${title}」的分镜表，而界面当前选的是「${otherChapter.title.trim()}」。`
      + `请先把界面切到「${title}」，再重新打开编辑并保存。`;
    const saveAgentWorkData = vi.fn();
    const appReason = await rejection(() => saveFromApp(tableText, saveAgentWorkData));
    // 画布来源经真的 runCanvasStageDocSave:取暂存件 → 核项目章 → 同一条保存管线。
    // productionEpisodeId 不是缺省章 episode-1,章定位原样回目标章。请求桩要写成泛型函数才过得了类型检查。
    const request = vi.fn(
      async <T,>(_method: string, _path: string, _options?: unknown) =>
        ({ projectId: "clone-rehearsal", episodeId: CHAPTER, stageKey: "storyboardTable", text: tableText }) as T,
    ) as unknown as StageStashRequest;
    const canvasReason = await rejection(() =>
      runCanvasStageDocSave({
        saveId: "clone-rehearsal",
        request,
        projectId: "clone-rehearsal",
        productionEpisodeId: CHAPTER ?? "",
        saveAgentWorkData: saveAgentWorkData as never,
        saveScriptPlan: vi.fn(),
      }),
    );
    log("C3", {
      activeChapter: otherChapter.id,
      reasonLength: expected.length,
      appMatches: appReason === expected,
      canvasMatches: canvasReason === expected,
      saveAgentWorkDataCalls: saveAgentWorkData.mock.calls.length,
      sameArray: current() === before,
    });
    expect(appReason).toBe(expected);
    expect(canvasReason).toBe(expected);
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(current() === before, "镜数组应与调用前是同一个(零写)").toBe(true);
  });

  it("C4 有产出的章增删行时拒绝保存并说明", async () => {
    seed();
    const before = current();
    const saveAgentWorkData = vi.fn();
    // 删末行(N → N−1 行)。
    const removedText = removeLastRow(tableText);
    // 在第 2 行后插一行:照抄第 3 行、只改画面描述,其后序号顺延(N → N+1 行)。
    const insertedText = insertRowAfter(tableText, 2, "码头石阶上多站了一个撑伞的人");
    const removedReason = await rejection(() => saveFromApp(removedText, saveAgentWorkData));
    const insertedReason = await rejection(() => saveFromApp(insertedText, saveAgentWorkData));
    // 插行后按序号对齐,新第 i 行(i ≥ 4)承载的是原第 i−1 行的内容——「前 N 行中被改动的行数」按行文本
    // 逐序号对出来(独立于被测的行→镜与差异计算)。
    const oldLines = rowLinesOf(tableText);
    const changedByInsert = oldLines.filter((line, position) => rowLinesOf(insertedText)[position] !== line).length;
    const removedExpected =
      `分镜表未保存：这一章已经有图、视频或配音，不能删除分镜行（旧表 ${rowCount} 行，新表 ${rowCount - 1} 行）。`
      + "镜的编号按行号定，行一少，后面的镜就会和已有的图、视频、人审错位。本次没有保存，修改仍在编辑框里。";
    const insertedExpected =
      `分镜表未保存：这一章已经有图、视频或配音，追加新行时不能同时改动前面的行`
      + `（旧表 ${rowCount} 行，新表 ${rowCount + 1} 行，前 ${rowCount} 行中有 ${changedByInsert} 行被改动）。`
      + "请分两次保存：先保存对前面行的修改，再追加新行。本次没有保存，修改仍在编辑框里。";
    log("C4", {
      removedRows: rowLinesOf(removedText).length,
      insertedRows: rowLinesOf(insertedText).length,
      changedByInsert,
      removedReasonLength: removedExpected.length,
      insertedReasonLength: insertedExpected.length,
      removedMatches: removedReason === removedExpected,
      insertedMatches: insertedReason === insertedExpected,
      saveAgentWorkDataCalls: saveAgentWorkData.mock.calls.length,
      sameArray: current() === before,
    });
    expect(removedReason).toBe(removedExpected);
    expect(insertedReason).toBe(insertedExpected);
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(current() === before, "镜数组应与调用前是同一个(零写)").toBe(true);
  });

  it("C5 有产出的镜改一格后标过期、人审回待审(朝向=指纹外的格,靠补标)", async () => {
    const seeded = seed();
    await saveFromApp(editCell(tableText, 3, 9, "背对"));
    const third = byIndex(3);
    log("C5", {
      index: 3,
      orientationChanged: third?.orientation === "背对",
      sameObject: third === seeded.find((item) => item.index === 3),
      stale: third?.stale,
      staleReasonIsTableSave: third?.staleReason === STORYBOARD_TABLE_SAVE_STALE_REASON,
      review: third?.visualReview?.status,
      state: third?.state,
    });
    expect(third?.orientation).toBe("背对");
    expect(third?.stale).toBe(true);
    expect(third?.staleReason).toBe(STORYBOARD_TABLE_SAVE_STALE_REASON);
    expect(third?.visualReview?.status).toBe("pending");
  });

  it("C6 只在末尾追加一行(护栏 c 的放行面)", async () => {
    const seeded = seed();
    // 追加的第 N+1 行照抄第 3 行、只改序号(第 3 行的说话人解析得到,不会多出群演兜底那一段)。
    const result = await saveFromApp(appendRowCopy(tableText, 3, rowCount + 1));
    const added = byIndex(rowCount + 1);
    const replaced = replacedIndices(seeded);
    log("C6", {
      shots: current().length,
      originalSame: seeded.length - replaced.length,
      newIndex: rowCount + 1,
      newState: added?.state,
      newIdIsDerived: added?.id === `sb-${CHAPTER}-${String(rowCount + 1).padStart(3, "0")}`,
      messageMatches: result.message === `分镜表已保存：${rowCount} 镜未动；新增 1 镜（#${rowCount + 1}）`,
    });
    expect(result.message).toBe(`分镜表已保存：${rowCount} 镜未动；新增 1 镜（#${rowCount + 1}）`);
    expect(current().length, "镜数应是原有镜数加一").toBe(seeded.length + 1);
    expect(replaced, "原有镜应仍是放入的那些对象(整章重落会把它们换成新对象)").toHaveLength(0);
    expect(added?.id).toBe(`sb-${CHAPTER}-${String(rowCount + 1).padStart(3, "0")}`);
    expect(added?.state).toBe("idle");
  });
});
