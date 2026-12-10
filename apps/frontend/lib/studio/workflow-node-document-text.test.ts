// 1201 第三期 T3(R7;U-P8 补充裁定:从载荷带原文,不照抄重排版)
// 可写文档三型的「存盘原文」解析单源:App 编辑浮层预填(useWorkflowNodeEditor.
// buildWorkflowNodeDraft)与画布载荷 docText(两路载荷构建器)都从这里取——同一函数
// 才能保证「画布编辑预填 === App 编辑器预填 === 存盘原文」。
// 载荷 previewLines 是归一化重排版(逐行 trim、空行坍缩),不能当原文用。
import { describe, expect, it } from "vitest";
import { formatScriptPlanContext } from "./workflow-helpers";
import {
  WORKFLOW_NODE_DOCUMENT_KINDS,
  isWorkflowNodeDocumentKind,
  resolveDocumentEpisodeId,
  resolveWorkflowNodeDocumentText,
} from "./workflow-node-document-text";

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    agentWorkData: [],
    novelChapters: [],
    scriptPlans: [],
    activeChapterId: "chapter-1",
    ...overrides,
  };
}

const RAW_SCRIPT = "# 第一场\n\n  独孤剑尘(低声):\n  你来了。\n\n# 第二场\n";

describe("resolveWorkflowNodeDocumentText(第三期 T3:存盘原文解析单源)", () => {
  it("kind 集合=编辑器状态机可写集合三型;其它型不是文档", () => {
    expect([...WORKFLOW_NODE_DOCUMENT_KINDS]).toEqual(["script", "scriptPlan", "storyboardTable"]);
    expect(isWorkflowNodeDocumentKind("scriptPlan")).toBe(true);
    expect(isWorkflowNodeDocumentKind("storyboard")).toBe(false);
    expect(isWorkflowNodeDocumentKind("assets")).toBe(false);
    expect(isWorkflowNodeDocumentKind(undefined)).toBe(false);
  });

  it("script:本章最新 scriptDraft 草稿(按 updatedAt),逐字保真含空行/缩进;本章无草稿=本章源文", () => {
    const store = snapshot({
      agentWorkData: [
        { key: "scriptDraft", episodeId: "chapter-1", data: "旧稿", updatedAt: 1 },
        { key: "scriptDraft", episodeId: "chapter-1", data: RAW_SCRIPT, updatedAt: 2 },
        { key: "scriptDraft", episodeId: "chapter-2", data: "别章草稿", updatedAt: 9 },
      ],
    });
    expect(resolveWorkflowNodeDocumentText(store as never, "script", "chapter-1")).toBe(RAW_SCRIPT);
    // 无草稿:回落本章小说源文(resolveScriptTextForEpisode 同口径)
    const noDraft = snapshot({ novelChapters: [{ id: "chapter-1", sourceText: "章源文" }] });
    expect(resolveWorkflowNodeDocumentText(noDraft as never, "script", "chapter-1")).toBe("章源文");
    expect(resolveWorkflowNodeDocumentText(snapshot() as never, "script", "chapter-1")).toBe("");
    // 1211 第五期 P6 独立评审必改 1:本章没有草稿、窗口里有前一章的草稿(切章时窗口会并入前一章的
    // 工作数据)→ 不拿前一章的草稿预填。章定位改成界面当前章优先之后新章开工是常态,拿错章草稿
    // 预填、再点保存,就把前一章的正文写进本章。本章有源文=源文,没有=空串。
    const freshChapter = snapshot({
      activeChapterId: "chapter-2",
      agentWorkData: [{ key: "scriptDraft", episodeId: "chapter-1", data: "前一章草稿", updatedAt: 9 }],
      novelChapters: [{ id: "chapter-2", sourceText: "本章源文" }],
    });
    expect(resolveWorkflowNodeDocumentText(freshChapter as never, "script", "chapter-2")).toBe("本章源文");
    expect(resolveWorkflowNodeDocumentText({ ...freshChapter, novelChapters: [] } as never, "script", "chapter-2")).toBe("");
  });

  it("scriptPlan:本章 directorPlan 草稿;无草稿=格式化本章 ScriptPlan(与 App 编辑器同函数)", () => {
    const plan = "## ① 主题立意与叙事核心\n原文规划\n";
    const store = snapshot({ agentWorkData: [{ key: "directorPlan", episodeId: "chapter-1", data: plan, updatedAt: 5 }] });
    expect(resolveWorkflowNodeDocumentText(store as never, "scriptPlan", "chapter-1")).toBe(plan);
    const scripted = {
      episodeId: "chapter-1", id: "plan-1", theme: "主题甲", visualStyle: "风格乙",
      sceneIntents: [], derivedAssetPlan: [],
    };
    const fromPlan = snapshot({ scriptPlans: [scripted] });
    expect(resolveWorkflowNodeDocumentText(fromPlan as never, "scriptPlan", "chapter-1"))
      .toBe(formatScriptPlanContext(scripted as never));
    expect(resolveWorkflowNodeDocumentText(fromPlan as never, "scriptPlan", "chapter-1"))
      .toContain("①主题立意：主题甲");
    expect(resolveWorkflowNodeDocumentText(snapshot() as never, "scriptPlan", "chapter-1")).toBe("");
    // 1211 P6 独立评审必改 1(同上):本章没有规划草稿、窗口里有前一章的 → 空串,不跨章回落
    const freshPlan = snapshot({ agentWorkData: [{ key: "directorPlan", episodeId: "chapter-1", data: "前一章规划", updatedAt: 9 }] });
    expect(resolveWorkflowNodeDocumentText(freshPlan as never, "scriptPlan", "chapter-2")).toBe("");
  });

  it("storyboardTable:本章 storyboardTable 草稿,不跨章回落;他章草稿=空串", () => {
    const table = "## 场1:码头\n| 1 | 空房 | 码头 | [] | 10 | 中景 |\n";
    const store = snapshot({ agentWorkData: [{ key: "storyboardTable", episodeId: "chapter-1", data: table, updatedAt: 1 }] });
    expect(resolveWorkflowNodeDocumentText(store as never, "storyboardTable", "chapter-1")).toBe(table);
    const otherChapter = snapshot({ agentWorkData: [{ key: "storyboardTable", episodeId: "chapter-2", data: "别章表", updatedAt: 1 }] });
    expect(resolveWorkflowNodeDocumentText(otherChapter as never, "storyboardTable", "chapter-1")).toBe("");
  });

  it("非可写型=空串;章定位失败不抛(resolveDocumentEpisodeId 回空串→原文亦空)", () => {
    expect(resolveWorkflowNodeDocumentText(snapshot() as never, "assets", "chapter-1")).toBe("");
    expect(resolveWorkflowNodeDocumentText(snapshot() as never, "storyboard", "chapter-1")).toBe("");
    const lost = snapshot({ activeChapterId: undefined });
    expect(resolveDocumentEpisodeId(lost as never)).toBe("");
    // 章都定不了就不猜章:空章身份下不拿别章草稿冒充原文
    expect(resolveWorkflowNodeDocumentText(
      snapshot({ agentWorkData: [{ key: "scriptDraft", episodeId: "chapter-9", data: "别章", updatedAt: 1 }], activeChapterId: undefined }) as never,
      "script", "")).toBe("");
  });

  it("resolveDocumentEpisodeId:显式章身份优先;缺省按 resolveProductionEpisodeId(当前章真源)", () => {
    expect(resolveDocumentEpisodeId(snapshot() as never, "chapter-7")).toBe("chapter-7");
    expect(resolveDocumentEpisodeId(snapshot() as never)).toBe("chapter-1");
  });
});
