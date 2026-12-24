/**
 * 生成分镜表时的九宫格站位词表机检(任务 12-24-storyboard-position-vocabulary-report,只报不拦)。
 *
 * 成片编译的轴线机检(`visual-continuity.ts` 的 `storyboardAxisIssues`)只认 9 站位词表,站位不在
 * 词表里就标「待确认」;而手册与解析都只要求站位非空,于是词表要到图和视频做完、点制作时才查
 * (2026-12-23 第一章媒体试量:带角色的 10 镜站位全是描述句,被挡 6 项)。本件把核对前移到分镜表
 * 生成:新表解析后当场报出来。词表复用轴线机检那一份,不另抄。
 *
 * 边界:只报不拦——表照常保存;`parseStoryboardTable` / `toStoryboardItems` 与所有读路径零变化,
 * 存量表(含词表外站位)照常读、照常存;也不自动改站位(轴线机检的裁定是不自动改机位)。
 */
import { AXIS_POSITION_VOCABULARY } from "./visual-continuity";
import type { StoryboardTableRow } from "./storyboard-table";

export interface StoryboardPositionVocabularyIssue {
  /** 镜序号(分镜表「序号」列)。 */
  index: number;
  /** 出镜角色名(出镜语义 JSON 的 `visibleCharacters[].name`)。 */
  name: string;
  /** 模型写的原站位。 */
  position: string;
}

/** 完成提示里最多列几个镜号;再多只列前几个加「等」,全量在审核记录里(照同一条提示里群演台词的做法)。 */
const TOAST_SHOT_LIMIT = 3;

const NINE = [...AXIS_POSITION_VOCABULARY].join("/");

function shotNumbers(issues: readonly StoryboardPositionVocabularyIssue[]): number[] {
  return [...new Set(issues.map((issue) => issue.index))].sort((left, right) => left - right);
}

/** 新表里站位不在九宫格词表的出镜角色,按行序与角色序;空表、空镜(personFree)、无角色都返回空数组。 */
export function storyboardPositionVocabularyIssues(
  rows: readonly Pick<StoryboardTableRow, "index" | "shotSemantics">[],
): StoryboardPositionVocabularyIssue[] {
  const issues: StoryboardPositionVocabularyIssue[] = [];
  for (const row of rows) {
    if (row.shotSemantics?.personFree) continue;
    for (const character of row.shotSemantics?.visibleCharacters ?? []) {
      if (!AXIS_POSITION_VOCABULARY.has(character.position.trim())) {
        issues.push({ index: row.index, name: character.name, position: character.position });
      }
    }
  }
  return issues;
}

/** 完成提示的尾句;没有问题时是空串(调用方据此不改提示)。 */
export function storyboardPositionVocabularyToast(issues: readonly StoryboardPositionVocabularyIssue[]): string {
  if (issues.length === 0) return "";
  const shots = shotNumbers(issues);
  const labels = shots.slice(0, TOAST_SHOT_LIMIT).map((index) => `#${index}`).join("、");
  return `，${shots.length} 镜站位不在九宫格 9 个词里（${labels}${shots.length > TOAST_SHOT_LIMIT ? " 等" : ""}），成片前须在分镜表里改成词表内的站位`;
}

/** 落审核记录用的一节(二级标题);没有问题时是空串(调用方据此不落记录)。 */
export function storyboardPositionVocabularyReport(issues: readonly StoryboardPositionVocabularyIssue[]): string {
  if (issues.length === 0) return "";
  const shots = shotNumbers(issues);
  return [
    "## 九宫格站位提示（只报不拦）",
    "",
    `以下 ${shots.length} 镜的站位不在九宫格 9 个词里（${NINE}）。成片编译的轴线机检只认这 9 个词，词表外的站位会标成「待确认」挡住制作；出图出视频之前先在分镜表里改成词表内的站位：`,
    "",
    ...issues.map((issue) => `- 镜 ${issue.index} ${issue.name}「${issue.position}」`),
  ].join("\n");
}

/**
 * 把站位提示并进一份已有正文(审核报告、拒绝写回记录):插在第一个二级标题之前——这类正文的
 * 后段是整份被审产出,接到末尾等于压在最底。没有可插的位置就接在末尾;提示为空时原样返回。
 */
export function insertPositionVocabularyReport(text: string, positionReport: string): string {
  if (!positionReport) return text;
  const at = text.indexOf("\n\n## ");
  return at === -1
    ? `${text}\n\n${positionReport}`
    : `${text.slice(0, at)}\n\n${positionReport}${text.slice(at)}`;
}
