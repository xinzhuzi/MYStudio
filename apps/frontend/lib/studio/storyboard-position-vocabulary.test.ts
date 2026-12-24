import { describe, expect, it } from "vitest";
import {
  insertPositionVocabularyReport,
  storyboardPositionVocabularyIssues,
  storyboardPositionVocabularyReport,
  storyboardPositionVocabularyToast,
} from "./storyboard-position-vocabulary";
import type { StoryboardTableRow } from "./storyboard-table";

type Row = Pick<StoryboardTableRow, "index" | "shotSemantics">;

const character = (name: string, position: string) => ({ name, position, orientation: "正面", actionIn: "入画", actionOut: "出画" });
const row = (index: number, visibleCharacters: ReturnType<typeof character>[], personFree = visibleCharacters.length === 0): Row => ({
  index,
  shotSemantics: { sceneViewpointId: "dock", personFree, visibleCharacters, visibleProps: [], actionIn: "雨落", actionOut: "雨落" },
});

const NINE = ["左前", "中前", "右前", "左中", "中中", "右中", "左后", "中后", "右后"];

describe("storyboardPositionVocabularyIssues（生成分镜表时的九宫格站位词表机检）", () => {
  it("逐条列出词表外的站位：镜序号、角色名、原站位，按行序与角色序", () => {
    const issues = storyboardPositionVocabularyIssues([
      row(1, [character("甲", "左上格"), character("乙", "右前")]),
      row(2, [character("甲", "前景右格，全身")]),
    ]);
    expect(issues).toEqual([
      { index: 1, name: "甲", position: "左上格" },
      { index: 2, name: "甲", position: "前景右格，全身" },
    ]);
  });

  it("九宫格 9 个词全部合规，前后空白不算违规", () => {
    expect(storyboardPositionVocabularyIssues([row(1, NINE.map((position, order) => character(`角色${order}`, ` ${position} `)))]))
      .toEqual([]);
  });

  it("空表、无角色、空镜（personFree）、缺出镜语义的行都不报", () => {
    expect(storyboardPositionVocabularyIssues([])).toEqual([]);
    expect(storyboardPositionVocabularyIssues([row(1, [])])).toEqual([]);
    expect(storyboardPositionVocabularyIssues([row(1, [], true)])).toEqual([]);
    // 显式空镜即便带了角色也不报(生产里解析器保证空镜无角色;这里钉住短路本身,评审 1224 建议)
    expect(storyboardPositionVocabularyIssues([row(1, [character("甲", "左上格")], true)])).toEqual([]);
    expect(storyboardPositionVocabularyIssues([{ index: 1 }])).toEqual([]);
  });
});

describe("站位词表提示的三段文案", () => {
  it("没有问题时三段都是空串或原样(调用方据此不落记录、不改提示)", () => {
    expect(storyboardPositionVocabularyToast([])).toBe("");
    expect(storyboardPositionVocabularyReport([])).toBe("");
    const report = "# 道劫storyboard写回审核\n\n结果：通过\n\n## 审核原始响应\n{}\n\n## 被审产出\n表";
    expect(insertPositionVocabularyReport(report, "")).toBe(report);
  });

  it("完成提示:报镜数与镜号,并指向分镜表", () => {
    const issues = storyboardPositionVocabularyIssues([
      row(1, [character("甲", "左上格")]),
      row(2, [character("甲", "左上格"), character("乙", "右上角落")]),
    ]);
    const text = storyboardPositionVocabularyToast(issues);
    expect(text).toContain("2 镜站位不在九宫格");
    expect(text).toContain("#1、#2");
    expect(text).toContain("分镜表");
    expect(text).not.toContain("左上格");
  });

  it("完成提示:镜数多时只列前三个镜号加「等」(第一章旧表实测 17 镜,全列会把提示撑爆)", () => {
    const issues = storyboardPositionVocabularyIssues([1, 2, 3, 4, 5, 6].map((index) => row(index, [character("甲", "左上格")])));
    const text = storyboardPositionVocabularyToast(issues);
    expect(text).toContain("6 镜站位不在九宫格");
    expect(text).toContain("（#1、#2、#3 等）");
    expect(text).not.toContain("#4");
  });

  it("审核记录:逐条带镜号、角色名与原站位,并列出 9 个词", () => {
    const issues = storyboardPositionVocabularyIssues([
      row(2, [character("赵四", "左上格")]),
      row(3, [character("赵四", "前景右格，全身")]),
    ]);
    const text = storyboardPositionVocabularyReport(issues);
    expect(text).toContain("九宫格站位");
    expect(text).toContain(NINE.join("/"));
    expect(text).toContain("镜 2 赵四「左上格」");
    expect(text).toContain("镜 3 赵四「前景右格，全身」");
    expect(text).toContain("成片");
  });

  it("并进已有正文:插在第一个二级标题之前,不被整份被审产出压到最底;没有小标题就接在末尾", () => {
    const note = storyboardPositionVocabularyReport(storyboardPositionVocabularyIssues([row(1, [character("甲", "左上格")])]));
    const review = "# 道劫storyboard写回审核\n\n结果：通过\n\n## 审核原始响应\n{}\n\n## 被审产出\n| 1 | 表 |";
    const merged = insertPositionVocabularyReport(review, note);
    expect(merged.indexOf("九宫格站位提示")).toBeGreaterThan(merged.indexOf("结果：通过"));
    expect(merged.indexOf("九宫格站位提示")).toBeLessThan(merged.indexOf("## 审核原始响应"));
    expect(merged.startsWith(review.slice(0, review.indexOf("## 审核原始响应")))).toBe(true);
    expect(merged.endsWith("| 1 | 表 |")).toBe(true);
    expect(insertPositionVocabularyReport("# 拒绝写回\n原因", note)).toBe(`# 拒绝写回\n原因\n\n${note}`);
  });
});
