/**
 * 分镜表文本保存的保存计划(缺陷 12-03-storyboard-table-save-clobber,design §3.7–§3.10)。
 *
 * 保存管线(组件层 saveWorkflowNodeDocument 的 storyboardTable 文本分支)在严格校验之后、
 * 任何写入之前调本件:取旧表、算基线镜与新镜、判对齐、过三道护栏、拼回执。纯函数——入参
 * 全是普通数据(行、旧表原文、本章在内存的镜、characters、章身份、界面当前章、取章名的
 * 函数),不碰 store;回三态:rejected(抛错用,零写)/ replace(整章重落,今天的做法)/
 * patch(增量落镜,只落用户改的格)。
 */
import type { StoryboardItem, StudioSourceIdentity } from "@/types/studio";
import type { VoiceoverCharacterIdentity } from "@/lib/studio/chapter-voiceover";
import { storyboardHasOutput, storyboardItemDiffKeys } from "./storyboard-item-diff";
import { parseStoryboardTable, toStoryboardItems, type StoryboardTableRow } from "./storyboard-table";

/** 保存计划的三态。 */
export type StoryboardTableSavePlan =
  | { kind: "rejected"; guard: "chapter-mismatch" | "no-baseline" | "structural-change"; reason: string }
  | { kind: "replace"; items: StoryboardItem[]; speakerFallbackCount: number }
  | { kind: "patch"; items: StoryboardItem[]; baselineItems: StoryboardItem[]; message: string };

/** 保存计划的入参:全部是调用方给的普通数据(本件不读 store)。 */
export interface StoryboardTableTextSaveInput {
  episodeId: string;
  newRows: StoryboardTableRow[];
  baselineText: string;
  episodeStoryboards: readonly StoryboardItem[];
  characters: VoiceoverCharacterIdentity[];
  identity: StudioSourceIdentity;
  activeChapterId?: string | null;
  chapterLabel: (episodeId: string) => string;
}

/** 「#3、#7」:序号升序,以「、」相连。 */
function shotLabels(indices: readonly number[]): string {
  return indices.map((index) => `#${index}`).join("、");
}

/** 闭区间 [from, to] 的整数(to < from = 空)。 */
function indexRange(from: number, to: number): number[] {
  const indices: number[] = [];
  for (let index = from; index <= to; index += 1) indices.push(index);
  return indices;
}

/**
 * 旧表 → 基线镜。零行、序号不连续或行→镜抛错都算读不出,回空数组(= 没有旧表)。
 * 不记群演兜底:基线只用来比对差异,未改的行没落到镜上,不该进回执。
 */
function deriveBaselineItems(
  rows: StoryboardTableRow[],
  input: StoryboardTableTextSaveInput,
): StoryboardItem[] {
  if (rows.length < 1 || rows.some((row, position) => row.index !== position + 1)) return [];
  try {
    return toStoryboardItems(rows, input.episodeId, input.characters, input.identity, {
      unknownSpeaker: "narrator",
    });
  } catch {
    return [];
  }
}

/**
 * 分镜表文本保存的三道护栏与增量计划。判定次序不许换(design §3.7、§3.9):
 *   1 护栏 a   界面选的章 ≠ 编辑的章 → 拒
 *   2 新镜     新表各行过一遍行→镜
 *   3 旧表     旧表原文宽松解析出行 → 基线镜(与新镜同一个行→镜、同一组 characters、同一份章身份)
 *   4 对齐     本章在内存的镜按序号须恰是 1..N
 *   5 护栏 b   3/4 任一步没过:本章有带产出的镜 → 拒;都没有产出 → 整章重落
 *   6 差异     被改的序号 = 基线镜与新镜差异键非空的序号
 *   7 护栏 c   有产出的章删行、或追加的同时改了前面的行 → 拒
 *   8 增量     其余 → patch(只落差异键),回执带账
 */
export function planStoryboardTableTextSave(input: StoryboardTableTextSaveInput): StoryboardTableSavePlan {
  const { episodeId, identity } = input;
  const label = input.chapterLabel;

  // 1. 护栏 a:界面当前章非空白且 ≠ 保存目标章。空白或未设 = 不触发。
  const active = (input.activeChapterId ?? "").trim();
  if (active && active !== episodeId) {
    return {
      kind: "rejected",
      guard: "chapter-mismatch",
      reason: `分镜表未保存：你编辑的是「${label(episodeId)}」的分镜表，而界面当前选的是「${label(active)}」。`
        + `请先把界面切到「${label(episodeId)}」，再重新打开编辑并保存。`,
    };
  }

  // 2. 新镜;群演兜底按镜 id 记下(回执只数被改的行)。
  const speakerFallbackIds: string[] = [];
  const nextItems = toStoryboardItems(input.newRows, episodeId, input.characters, identity, {
    unknownSpeaker: "narrator",
    onSpeakerFallback: (storyboardId) => {
      speakerFallbackIds.push(storyboardId);
    },
  });
  const newCount = nextItems.length;

  // 3. 旧表 → 基线镜(宽松解析:不要求出镜语义合格)。读不出 = 没有旧表。
  const baselineSource = input.baselineText.trim();
  const baselineRows = baselineSource ? parseStoryboardTable(baselineSource, episodeId).rows : [];
  const baselineItems = deriveBaselineItems(baselineRows, input);

  // 4. 对齐:本章在内存的镜(别章的不算)按序号升序,须恰是 1..N。
  const stored = input.episodeStoryboards
    .filter((item) => item.episodeId === episodeId)
    .slice()
    .sort((left, right) => left.index - right.index);
  let unalignedCause: string | undefined;
  if (!baselineSource) unalignedCause = "这一章没有可对照的旧分镜表";
  else if (baselineItems.length === 0) unalignedCause = "这一章的旧分镜表读不出连续的分镜行";
  else if (
    stored.length !== baselineItems.length
    || !stored.every((item, position) => item.index === position + 1)
  ) {
    unalignedCause = `旧分镜表（${baselineItems.length} 行）和这一章现有的分镜（${stored.length} 镜）对不上`;
  }

  // 5. 没有可对照的旧表:本章有带产出的镜 → 拒(护栏 b);都没有产出 → 整章重落(今天的做法)。
  if (unalignedCause) {
    const outputIndices = stored.filter(storyboardHasOutput).map((item) => item.index);
    if (outputIndices.length > 0) {
      return {
        kind: "rejected",
        guard: "no-baseline",
        reason: `分镜表未保存：${unalignedCause}，只能按新表整章重建；而本章的第 ${outputIndices.join("、")} 镜已经有图、视频或配音，`
          + "重建会把它们盖回表里的旧值并标成过期。本次没有保存，修改仍在编辑框里。",
      };
    }
    return { kind: "replace", items: nextItems, speakerFallbackCount: speakerFallbackIds.length };
  }

  // 6. 对齐成立:按序号比基线镜与新镜。
  const oldCount = baselineItems.length;
  const alignedCount = Math.min(oldCount, newCount);
  const changed: number[] = [];
  for (let position = 0; position < alignedCount; position += 1) {
    if (storyboardItemDiffKeys(baselineItems[position], nextItems[position]).length > 0) {
      changed.push(position + 1);
    }
  }
  const appended = Math.max(0, newCount - oldCount);
  const removed = Math.max(0, oldCount - newCount);
  const hasOutputChapter = stored.some(storyboardHasOutput);

  // 7. 护栏 c:有产出的章里增删行会错位镜号与已有产出、人审记录的对应。
  if (hasOutputChapter && removed > 0) {
    return {
      kind: "rejected",
      guard: "structural-change",
      reason: `分镜表未保存：这一章已经有图、视频或配音，不能删除分镜行（旧表 ${oldCount} 行，新表 ${newCount} 行）。`
        + "镜的编号按行号定，行一少，后面的镜就会和已有的图、视频、人审错位。本次没有保存，修改仍在编辑框里。",
    };
  }
  if (hasOutputChapter && appended > 0 && changed.length > 0) {
    return {
      kind: "rejected",
      guard: "structural-change",
      reason: `分镜表未保存：这一章已经有图、视频或配音，追加新行时不能同时改动前面的行`
        + `（旧表 ${oldCount} 行，新表 ${newCount} 行，前 ${oldCount} 行中有 ${changed.length} 行被改动）。`
        + "请分两次保存：先保存对前面行的修改，再追加新行。本次没有保存，修改仍在编辑框里。",
    };
  }

  // 8. 增量落镜;回执(design §3.9):零改动原文,或「改了 …」/「N 镜未动」起头,
  //    依次接新增、删除、已标过期、群演兜底四段,没有的那段不出现。
  const kept = alignedCount - changed.length;
  const staleMarked = stored
    .filter((item) => changed.includes(item.index) && storyboardHasOutput(item))
    .map((item) => item.index);
  const speakerFallbackCount = changed.filter((index) => {
    const nextShot = nextItems.find((item) => item.index === index);
    return nextShot ? speakerFallbackIds.includes(nextShot.id) : false;
  }).length;
  let message: string;
  if (changed.length === 0 && appended === 0 && removed === 0) {
    message = `分镜表已保存：内容与上一版相同，${oldCount} 镜未改动`;
  } else {
    message = changed.length > 0
      ? `分镜表已保存：改了 ${changed.length} 镜（${shotLabels(changed)}），其余 ${kept} 镜未动`
      : `分镜表已保存：${kept} 镜未动`;
    if (appended > 0) message += `；新增 ${appended} 镜（${shotLabels(indexRange(oldCount + 1, newCount))}）`;
    if (removed > 0) message += `；删除 ${removed} 镜（${shotLabels(indexRange(newCount + 1, oldCount))}）`;
    if (staleMarked.length > 0) message += `；${shotLabels(staleMarked)} 已有产出，已标过期待重审`;
    if (speakerFallbackCount > 0) message += `，${speakerFallbackCount} 条群演台词归旁白`;
  }
  return { kind: "patch", items: nextItems, baselineItems, message };
}
