// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evaluateNarrativeReadiness, narrativeDraftFingerprint, narrativeSourceFingerprint } from "@/lib/studio/daojie-narrative-fidelity";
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
type Claim = DaojieAuditFidelity["sourceDispositions"][number]["claims"][number];
const itemId = "source:1:0:15:omitted";
/** 第 0 行(5 字)的普通主张,画面承载在稿件第 1 行。 */
const preservedClaim: Claim = { sourceStart: 0, sourceEnd: 5, category: "fact", importance: "ordinary", disposition: "preserved", medium: "image", knowledgeAttributionChanged: false, outputQuoteIndexes: [1], reason: "画面保留问询" };
/** 第 1 行整段(15 字)的重要动机被整段遗漏,对应裁定项 source:1:0:15:omitted。 */
const importantClaim: Claim = { sourceStart: 0, sourceEnd: 15, category: "motivation", importance: "important", disposition: "omitted", medium: "none", knowledgeAttributionChanged: false, outputQuoteIndexes: [], reason: "稿中无十年逃亡及不交断剑的动机" };
const audit: DaojieAuditFidelity = {
  protocolVersion: "bidirectional-v1",
  sourceDispositions: [
    { sourceQuoteIndex: 0, claims: [preservedClaim] },
    { sourceQuoteIndex: 1, claims: [importantClaim] },
  ],
  decisionItems: [{ itemId, sourceQuoteIndex: 1, sourceStart: 0, sourceEnd: 15, disposition: "omitted" }],
  technicallyValid: true,
};
/** 两条裁定项的审核记录:把第 1 行拆成前半句(0–6)与后半句(6–15),都被整段遗漏。 */
const firstItemId = "source:1:0:6:omitted";
const secondItemId = "source:1:6:15:omitted";
const twoItemAudit: DaojieAuditFidelity = {
  ...audit,
  sourceDispositions: [
    { sourceQuoteIndex: 0, claims: [preservedClaim] },
    {
      sourceQuoteIndex: 1,
      claims: [
        { ...importantClaim, sourceStart: 0, sourceEnd: 6, reason: "前半句被整段遗漏" },
        { ...importantClaim, sourceStart: 6, sourceEnd: 15, reason: "后半句被整段遗漏" },
      ],
    },
  ],
  decisionItems: [
    { itemId: firstItemId, sourceQuoteIndex: 1, sourceStart: 0, sourceEnd: 6, disposition: "omitted" },
    { itemId: secondItemId, sourceQuoteIndex: 1, sourceStart: 6, sourceEnd: 15, disposition: "omitted" },
  ],
};
const entryOf = (id: string) => useStudioStore.getState().agentWorkData.find((item) => item.id === id);
const readinessOf = (id: string) => evaluateNarrativeReadiness(context, entryOf(id));
const decide = (id: string, gateFingerprint: string, item: string, decision: "accepted" | "rejected" = "accepted") =>
  useStudioStore.getState().decideNarrativeChange(id, gateFingerprint, item, decision);
const attach = (id: string, gateFingerprint: string, record: DaojieAuditFidelity) =>
  useStudioStore.getState().attachNarrativeAudit(id, gateFingerprint, record);
const saveDraft = (text = draftText) => useStudioStore.getState().saveAgentWorkData("scriptDraft", text, "ch1");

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
    const id = saveDraft();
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

  it("非目标保存不盖戳:别的题材、没有原文的章、别的条目类型,保存后连这个键都没有,仍是 legacy", () => {
    useStudioStore.getState().setWorkflowConfig({ directorManualId: "other_manual" });
    const otherManual = saveDraft();
    useStudioStore.getState().setWorkflowConfig({ directorManualId: "Daojie_xianxia" });
    const review = useStudioStore.getState().saveAgentWorkData("scriptDraftReview", "# 审核意见", "ch1");
    useStudioStore.setState({ novelChapters: [{ ...ch1, sourceText: undefined }] });
    const noSource = saveDraft();
    for (const id of [otherManual, review, noSource]) {
      expect(Object.hasOwn(entryOf(id) ?? {}, "narrativeFidelity")).toBe(false);
      expect(readinessOf(id).state).toBe("legacy");
    }
  });

  it("没带章 id 的保存不盖戳", () => {
    const id = useStudioStore.getState().saveAgentWorkData("scriptDraft", draftText);
    expect(Object.hasOwn(entryOf(id) ?? {}, "narrativeFidelity")).toBe(false);
  });

  it("导入的旧无元信息行仍是 legacy;别的条目保存(含严格目标的剧本稿)不会带动旧行被盖戳或改写", () => {
    const legacy: AgentWorkData = { id: "old-1", key: "scriptDraft", episodeId: "ch1", data: draftText, createdAt: 3, updatedAt: 3 };
    useStudioStore.setState({ agentWorkData: [legacy] });
    expect(readinessOf("old-1").state).toBe("legacy");
    useStudioStore.getState().saveAgentWorkData("scriptDraftReview", "# 意见", "ch1");
    saveDraft();
    expect(entryOf("old-1")).toBe(legacy);
  });

  it("没有保真元信息的旧行:裁定与附着都被拒绝,行本身不动", () => {
    const legacy: AgentWorkData = { id: "old-1", key: "scriptDraft", episodeId: "ch1", data: draftText, createdAt: 3, updatedAt: 3 };
    useStudioStore.setState({ agentWorkData: [legacy] });
    expect(decide("old-1", readinessOf("old-1").gateFingerprint, itemId)).toMatchObject({ ok: false });
    expect(attach("old-1", readinessOf("old-1").gateFingerprint, audit)).toMatchObject({ ok: false });
    expect(entryOf("old-1")).toBe(legacy);
  });

  it("稿件 id、时间与显式裁定经分片往返不丢", () => {
    const id = saveDraft();
    const stamped = entryOf(id);
    // 没审过的稿没有可裁的项
    expect(decide(id, readinessOf(id).gateFingerprint, itemId)).toMatchObject({ ok: false });
    expect(attach(id, readinessOf(id).gateFingerprint, audit)).toMatchObject({ ok: true });
    const pending = readinessOf(id);
    expect(pending.state).toBe("blocked");
    if (pending.state !== "blocked") throw new Error("附着审核后应判阻断");
    expect(pending.code).toBe("pending");
    expect(decide(id, pending.gateFingerprint, itemId)).toMatchObject({ ok: true });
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

  it("裁定要对着点击时的门指纹:裁完第一项后,拿裁之前的指纹再裁第二项必须被拒、不写", () => {
    const id = saveDraft();
    expect(attach(id, readinessOf(id).gateFingerprint, twoItemAudit)).toMatchObject({ ok: true });
    const before = readinessOf(id).gateFingerprint;
    expect(decide(id, before, firstItemId)).toMatchObject({ ok: true });
    const afterFirst = entryOf(id);
    expect(afterFirst?.narrativeFidelity).toMatchObject({ decisionRevision: 1, decisions: [{ itemId: firstItemId, decision: "accepted" }] });
    // 稿仍是待裁(第二项没裁),状态检查拦不住这一下,只有指纹守卫能拦
    expect(readinessOf(id)).toMatchObject({ state: "blocked", code: "pending" });
    expect(decide(id, before, secondItemId)).toMatchObject({ ok: false });
    expect(entryOf(id)).toBe(afterFirst);
  });

  const brokenAudits: [string, () => DaojieAuditFidelity][] = [
    ["含语义失真的主张", () => ({ ...audit, sourceDispositions: [{ sourceQuoteIndex: 0, claims: [preservedClaim] }, { sourceQuoteIndex: 1, claims: [{ ...importantClaim, disposition: "distorted", medium: "image", outputQuoteIndexes: [2] }] }], decisionItems: [] })],
    ["裁定项与去向表对不上", () => ({ ...audit, decisionItems: [] })],
    ["承载索引越出稿件", () => ({ ...audit, sourceDispositions: [{ sourceQuoteIndex: 0, claims: [{ ...preservedClaim, outputQuoteIndexes: [9] }] }, { sourceQuoteIndex: 1, claims: [importantClaim] }] })],
    ["协议版本不对", () => ({ ...audit, protocolVersion: "indexed-kind-table-v1" as never })],
  ];
  it.each(brokenAudits)("附着审核前先验记录:%s的记录不生效、不写", (_name, record) => {
    const id = saveDraft();
    const stamped = entryOf(id);
    expect(attach(id, readinessOf(id).gateFingerprint, record())).toMatchObject({ ok: false });
    expect(entryOf(id)).toBe(stamped);
    expect(readinessOf(id)).toMatchObject({ state: "blocked", code: "unreviewed" });
  });
  it("已经审过的稿不能再附着第二份审核记录", () => {
    const id = saveDraft();
    expect(attach(id, readinessOf(id).gateFingerprint, audit)).toMatchObject({ ok: true });
    const reviewed = entryOf(id);
    expect(attach(id, readinessOf(id).gateFingerprint, twoItemAudit)).toMatchObject({ ok: false });
    expect(entryOf(id)).toBe(reviewed);
  });

  it("同一项再次表态是替换旧裁定,不是并存两条;别的条目原样不动", () => {
    const otherId = useStudioStore.getState().saveAgentWorkData("scriptDraftReview", "# 意见", "ch1");
    const otherBefore = entryOf(otherId);
    const id = saveDraft();
    expect(attach(id, readinessOf(id).gateFingerprint, audit)).toMatchObject({ ok: true });
    expect(decide(id, readinessOf(id).gateFingerprint, itemId)).toMatchObject({ ok: true });
    expect(decide(id, readinessOf(id).gateFingerprint, itemId, "rejected")).toMatchObject({ ok: true });
    expect(entryOf(id)?.narrativeFidelity).toMatchObject({ decisionRevision: 2, decisions: [{ itemId, decision: "rejected" }] });
    expect(readinessOf(id)).toMatchObject({ state: "blocked", code: "rejected" });
    expect(entryOf(otherId)).toBe(otherBefore);
  });

  it("稿在点击之后变过(门指纹不符)、或裁定项不存在时,附着审核与裁定都不生效、不写", () => {
    const id = saveDraft();
    const stale = readinessOf(id).gateFingerprint;
    useStudioStore.setState({ novelChapters: [{ ...ch1, sourceText: `${sourceText}\n后来他又走了。` }] });
    expect(attach(id, stale, audit)).toMatchObject({ ok: false });
    expect(entryOf(id)?.narrativeFidelity).toMatchObject({ audit: null, decisions: [], decisionRevision: 0 });
    useStudioStore.setState({ novelChapters: [ch1] });
    expect(attach(id, readinessOf(id).gateFingerprint, audit)).toMatchObject({ ok: true });
    const fresh = readinessOf(id).gateFingerprint;
    expect(decide(id, fresh, "source:0:0:5:omitted")).toMatchObject({ ok: false });
    expect(entryOf(id)?.narrativeFidelity).toMatchObject({ decisions: [], decisionRevision: 0 });
  });

  it("没有活动项目时严格目标的稿照样盖戳(项目号留空),按缺上下文阻断,不漏成 legacy", () => {
    useProjectStore.setState({ activeProjectId: null });
    const id = saveDraft();
    const entry = entryOf(id);
    expect(entry?.narrativeFidelity).toMatchObject({ projectId: "", episodeId: "ch1", audit: null });
    expect(evaluateNarrativeReadiness({ ...context, projectId: "" }, entry)).toMatchObject({ state: "blocked", code: "context-missing" });
  });

  it("不是当前章的稿(切章装载期间旧章的稿还在内存里)或没有当前章:附着审核与裁定都拒绝、不写", () => {
    const id = saveDraft();
    const stamped = entryOf(id);
    const fingerprint = readinessOf(id).gateFingerprint;
    for (const activeChapterId of ["ch2", null]) {
      useStudioStore.setState({ activeChapterId });
      expect(attach(id, fingerprint, audit)).toMatchObject({ ok: false });
      expect(entryOf(id)).toBe(stamped);
    }
    useStudioStore.setState({ activeChapterId: "ch1" });
    expect(attach(id, fingerprint, audit)).toMatchObject({ ok: true });
    const reviewed = entryOf(id);
    useStudioStore.setState({ activeChapterId: "ch2" });
    expect(decide(id, fingerprint, itemId)).toMatchObject({ ok: false });
    expect(entryOf(id)).toBe(reviewed);
  });

  it("裁定值只能是接受或拒绝:别的值拒绝、不写", () => {
    const id = saveDraft();
    expect(attach(id, readinessOf(id).gateFingerprint, audit)).toMatchObject({ ok: true });
    const reviewed = entryOf(id);
    expect(decide(id, readinessOf(id).gateFingerprint, itemId, "approved" as never)).toMatchObject({ ok: false });
    expect(entryOf(id)).toBe(reviewed);
  });

  const changedSource = `${sourceText}\n风起了。`;
  const changedContext = { projectId: "proj-nf", episodeId: "ch1", sourceText: changedSource };
  /** 覆盖改后原文三行的审核记录:第三行「风起了。」为普通保留,画面承载在稿件第 2 行。 */
  const changedAudit: DaojieAuditFidelity = {
    ...audit,
    sourceDispositions: [
      ...audit.sourceDispositions,
      { sourceQuoteIndex: 2, claims: [{ sourceStart: 0, sourceEnd: 4, category: "scenery", importance: "ordinary", disposition: "preserved", medium: "image", knowledgeAttributionChanged: false, outputQuoteIndexes: [2], reason: "风起" }] },
    ],
  };

  it("原文改过(绑定过期)后,带着当前门指纹重审附着可恢复:重绑到当前上下文,旧裁定清空", () => {
    const id = saveDraft();
    expect(attach(id, readinessOf(id).gateFingerprint, audit)).toMatchObject({ ok: true });
    expect(decide(id, readinessOf(id).gateFingerprint, itemId)).toMatchObject({ ok: true });
    // 前提:就绪了,再改原文 → 绑定过期
    expect(evaluateNarrativeReadiness(context, entryOf(id)).state).toBe("ready");
    const updatedAt = entryOf(id)?.updatedAt;
    useStudioStore.setState({ novelChapters: [{ ...ch1, sourceText: changedSource }] });
    const stale = evaluateNarrativeReadiness(changedContext, entryOf(id));
    expect(stale).toMatchObject({ state: "blocked", code: "stale" });
    expect(attach(id, stale.gateFingerprint, changedAudit)).toMatchObject({ ok: true });
    const after = entryOf(id);
    expect(after?.updatedAt).toBe(updatedAt);
    expect(after?.narrativeFidelity).toMatchObject({
      projectId: "proj-nf", episodeId: "ch1",
      sourceFingerprint: narrativeSourceFingerprint("proj-nf", "ch1", changedSource),
      draftFingerprint: narrativeDraftFingerprint(draftText),
      decisions: [], decisionRevision: 0,
    });
    expect(evaluateNarrativeReadiness(changedContext, after)).toMatchObject({ state: "blocked", code: "pending" });
  });

  it("绑定过期后用点击前的旧门指纹附着照旧被拒,不写", () => {
    const id = saveDraft();
    expect(attach(id, readinessOf(id).gateFingerprint, audit)).toMatchObject({ ok: true });
    const before = evaluateNarrativeReadiness(context, entryOf(id)).gateFingerprint;
    useStudioStore.setState({ novelChapters: [{ ...ch1, sourceText: changedSource }] });
    const stamped = entryOf(id);
    expect(attach(id, before, changedAudit)).toMatchObject({ ok: false });
    expect(entryOf(id)).toBe(stamped);
  });

  it("项目变过(稿还绑着旧项目)时也可重审恢复:重绑到当前项目", () => {
    const id = saveDraft();
    useProjectStore.setState({ activeProjectId: "proj-other" });
    const stale = evaluateNarrativeReadiness({ projectId: "proj-other", episodeId: "ch1", sourceText }, entryOf(id));
    expect(stale).toMatchObject({ state: "blocked", code: "stale" });
    expect(attach(id, stale.gateFingerprint, audit)).toMatchObject({ ok: true });
    expect(entryOf(id)?.narrativeFidelity).toMatchObject({ projectId: "proj-other" });
  });

  it("附着审核后存的是解码出来的副本:调用方事后改手里那份,已存内容不变", () => {
    const id = saveDraft();
    const record: DaojieAuditFidelity = JSON.parse(JSON.stringify(audit));
    expect(attach(id, readinessOf(id).gateFingerprint, record)).toMatchObject({ ok: true });
    const stored = entryOf(id)?.narrativeFidelity?.audit;
    record.sourceDispositions[0].claims[0].reason = "事后改写";
    expect(stored).toEqual(audit);
    expect(stored).not.toBe(record);
  });
});
