// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evaluateNarrativeReadiness } from "@/lib/studio/daojie-narrative-fidelity";
import type { DaojieAuditFidelity } from "@/lib/studio/daojie-generation-audit";
import { mergeStudioWorkflowShards, planStudioWorkflowShards } from "@/lib/storage/studio-workflow-shards";
import { useProjectStore } from "@/stores/project/project-store";
import type { AgentWorkData, NovelChapter } from "@/types/studio";
import { useStudioStore } from "./studio-store";

// 装载器 mock:本文件不测切章装载,其余导出保持真身(样板见 studio-store.test.ts 头部)。
// 保存与落库走真实 slice 与真实分片规划/合并,不整个替换成替身。
const loadStudioChapterWorkspaceMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/storage/project-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/project-storage")>();
  return { ...actual, loadStudioChapterWorkspace: loadStudioChapterWorkspaceMock };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

const sourceText = "玄清子问。\n他逃亡十年，只因不愿交出断剑。";
const draftText = "# 道劫 EP1：问铃\n玄清子问。\n断剑仍在背上。";
const ch1: NovelChapter = { id: "ch1", index: 1, title: "第1章 问铃", sourceText, importedAt: 1 };
const context = { projectId: "proj-nf", episodeId: "ch1", sourceText };
const itemId = "source:1:0:15:omitted";
/** 第 1 行整段的重要动机被整段遗漏,对应一条裁定项;第 0 行的普通主张画面承载在稿件第 1 行。 */
const audit: DaojieAuditFidelity = {
  protocolVersion: "bidirectional-v1",
  sourceDispositions: [
    { sourceQuoteIndex: 0, claims: [{ sourceStart: 0, sourceEnd: 5, category: "fact", importance: "ordinary", disposition: "preserved", medium: "image", knowledgeAttributionChanged: false, outputQuoteIndexes: [1], reason: "画面保留问询" }] },
    { sourceQuoteIndex: 1, claims: [{ sourceStart: 0, sourceEnd: 15, category: "motivation", importance: "important", disposition: "omitted", medium: "none", knowledgeAttributionChanged: false, outputQuoteIndexes: [], reason: "稿中无十年逃亡及不交断剑的动机" }] },
  ],
  decisionItems: [{ itemId, sourceQuoteIndex: 1, sourceStart: 0, sourceEnd: 15, disposition: "omitted" }],
  technicallyValid: true,
};
const entryOf = (id: string) => useStudioStore.getState().agentWorkData.find((item) => item.id === id);
const readinessOf = (id: string) => evaluateNarrativeReadiness(context, entryOf(id));

/** 分片写(plan)→分片读(merge),与窗口保存、章节工作区装载用的是同一对真身。 */
function shardRoundTrip(): AgentWorkData[] {
  const snapshot = JSON.parse(JSON.stringify(useStudioStore.getState())) as Record<string, unknown>;
  const plan = planStudioWorkflowShards(JSON.stringify({ state: snapshot, version: 11 }));
  return mergeStudioWorkflowShards(plan.files.map((file) => file.content)).state.agentWorkData as AgentWorkData[];
}

beforeEach(() => {
  window.localStorage.clear();
  useProjectStore.setState({ activeProjectId: "proj-nf" });
  useStudioStore.setState({ novelChapters: [ch1], activeChapterId: "ch1", agentWorkData: [] });
  useStudioStore.getState().setWorkflowConfig({ directorManualId: "Daojie_xianxia" });
});
afterEach(() => {
  useStudioStore.getState().resetStudioWorkflow();
});

describe("剧本稿保真元信息的存盘往返与裁定动作", () => {
  it("严格目标稿经 slice 保存而不带元信息时,条目带新契约元信息且未审核(阻断)", () => {
    const id = useStudioStore.getState().saveAgentWorkData("scriptDraft", draftText, "ch1");
    const entry = entryOf(id);
    expect(entry?.narrativeFidelity).toMatchObject({
      contractVersion: "narrative-fidelity-v1",
      projectId: "proj-nf",
      episodeId: "ch1",
      reviewTarget: { entryId: id, updatedAt: entry?.updatedAt },
      auditProtocol: "bidirectional-v1",
      audit: null,
      decisions: [],
      decisionRevision: 0,
    });
    const result = readinessOf(id);
    expect(result.state).toBe("blocked");
    if (result.state === "blocked") expect(result.code).toBe("unreviewed");
  });

  it("非目标保存不盖戳:别的题材、没有原文的章、别的条目类型,保存后仍是 legacy", () => {
    useStudioStore.getState().setWorkflowConfig({ directorManualId: "other_manual" });
    const otherManual = useStudioStore.getState().saveAgentWorkData("scriptDraft", draftText, "ch1");
    useStudioStore.getState().setWorkflowConfig({ directorManualId: "Daojie_xianxia" });
    const review = useStudioStore.getState().saveAgentWorkData("scriptDraftReview", "# 审核意见", "ch1");
    useStudioStore.setState({ novelChapters: [{ ...ch1, sourceText: undefined }] });
    const noSource = useStudioStore.getState().saveAgentWorkData("scriptDraft", draftText, "ch1");
    for (const id of [otherManual, review, noSource]) {
      expect(entryOf(id)?.narrativeFidelity).toBeUndefined();
      expect(readinessOf(id).state).toBe("legacy");
    }
  });

  it("导入的旧无元信息行仍是 legacy;别的条目保存不会带动旧行被盖戳或改写", () => {
    const legacy: AgentWorkData = { id: "old-1", key: "scriptDraft", episodeId: "ch1", data: draftText, createdAt: 3, updatedAt: 3 };
    useStudioStore.setState({ agentWorkData: [legacy] });
    expect(readinessOf("old-1").state).toBe("legacy");
    useStudioStore.getState().saveAgentWorkData("scriptDraftReview", "# 意见", "ch1");
    expect(entryOf("old-1")).toEqual(legacy);
  });

  it("稿件 id、时间与显式裁定经分片往返不丢", () => {
    expect(useStudioStore.getState().decideNarrativeChange).toBeTypeOf("function");
    const id = useStudioStore.getState().saveAgentWorkData("scriptDraft", draftText, "ch1");
    const stamped = entryOf(id);
    // 没审过的稿没有可裁的项
    expect(useStudioStore.getState().decideNarrativeChange(id, readinessOf(id).gateFingerprint, itemId, "accepted")).toMatchObject({ ok: false });
    expect(useStudioStore.getState().attachNarrativeAudit).toBeTypeOf("function");
    expect(useStudioStore.getState().attachNarrativeAudit(id, readinessOf(id).gateFingerprint, audit)).toMatchObject({ ok: true });
    const pending = readinessOf(id);
    expect(pending.state).toBe("blocked");
    if (pending.state !== "blocked") throw new Error("附着审核后应判阻断");
    expect(pending.code).toBe("pending");
    expect(useStudioStore.getState().decideNarrativeChange(id, pending.gateFingerprint, itemId, "accepted")).toMatchObject({ ok: true });
    const after = entryOf(id);
    expect(after).toMatchObject({
      id,
      createdAt: stamped?.createdAt,
      updatedAt: stamped?.updatedAt,
      narrativeFidelity: { decisionRevision: 1, decisions: [{ itemId, decision: "accepted" }] },
    });
    expect(readinessOf(id).state).toBe("ready");
    expect(shardRoundTrip().find((item) => item.id === id)).toEqual(after);
  });

  it("稿在点击之后变过(门指纹不符)、或裁定项不存在时,裁定与附着审核都不生效、不写", () => {
    expect(useStudioStore.getState().attachNarrativeAudit).toBeTypeOf("function");
    const id = useStudioStore.getState().saveAgentWorkData("scriptDraft", draftText, "ch1");
    const stale = readinessOf(id).gateFingerprint;
    useStudioStore.setState({ novelChapters: [{ ...ch1, sourceText: `${sourceText}\n后来他又走了。` }] });
    expect(useStudioStore.getState().attachNarrativeAudit(id, stale, audit)).toMatchObject({ ok: false });
    expect(entryOf(id)?.narrativeFidelity).toMatchObject({ audit: null, decisions: [], decisionRevision: 0 });
    useStudioStore.setState({ novelChapters: [ch1] });
    expect(useStudioStore.getState().attachNarrativeAudit(id, readinessOf(id).gateFingerprint, audit)).toMatchObject({ ok: true });
    const fresh = readinessOf(id).gateFingerprint;
    expect(useStudioStore.getState().decideNarrativeChange(id, fresh, "source:0:0:5:omitted", "accepted")).toMatchObject({ ok: false });
    expect(entryOf(id)?.narrativeFidelity).toMatchObject({ decisions: [], decisionRevision: 0 });
  });
});
