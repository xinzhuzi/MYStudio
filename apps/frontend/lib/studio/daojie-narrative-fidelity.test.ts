import { describe, expect, it, vi } from "vitest";
import { sha256HexSync } from "@/lib/comfyui/h3/h3-desc-en";
import { reviewDaojieGeneration, type DaojieAuditDecisionItem, type DaojieAuditFidelity } from "./daojie-generation-audit";
import {
  evaluateNarrativeReadiness,
  narrativeDraftFingerprint,
  narrativeSourceFingerprint,
  type NarrativeFidelityMetadata,
  type NarrativeReadiness,
  type NarrativeReadinessContext,
} from "./daojie-narrative-fidelity";
import { stableRunFingerprint } from "./workflow-helpers";

type Claim = DaojieAuditFidelity["sourceDispositions"][number]["claims"][number];
const sourceText = "玄清子问。\n他逃亡十年，只因不愿交出断剑。";
const draftText = "# 道劫 EP1：问铃\n玄清子问。\n断剑仍在背上。";
const context: NarrativeReadinessContext = { projectId: "proj-1", episodeId: "ch1", sourceText };
const checks = { facts: true, chronology: true, dialogue: true, stageBoundary: true, visibleCharacters: true };
const sourceFingerprint = sha256HexSync(stableRunFingerprint({ projectId: "proj-1", episodeId: "ch1", sourceText }));
const draftFingerprint = sha256HexSync(stableRunFingerprint(draftText));

/** 第 0 行(5 字)的普通主张,画面承载在稿件第 1 行。 */
const preserved = (overrides: Partial<Claim> = {}): Claim => ({ sourceStart: 0, sourceEnd: 5, category: "fact", importance: "ordinary", disposition: "preserved", medium: "image", knowledgeAttributionChanged: false, outputQuoteIndexes: [1], reason: "画面保留问询", ...overrides });
/** 第 1 行整段(15 字)的重要动机被整段遗漏,对应裁定项 source:1:0:15:omitted。 */
const omitted = (overrides: Partial<Claim> = {}): Claim => ({ sourceStart: 0, sourceEnd: 15, category: "motivation", importance: "important", disposition: "omitted", medium: "none", knowledgeAttributionChanged: false, outputQuoteIndexes: [], reason: "稿中无十年逃亡及不交断剑的动机", ...overrides });
const omittedItem: DaojieAuditDecisionItem = { itemId: "source:1:0:15:omitted", sourceQuoteIndex: 1, sourceStart: 0, sourceEnd: 15, disposition: "omitted" };
const attributionItem: DaojieAuditDecisionItem = { itemId: "source:1:0:15:knowledge-attribution-changed", sourceQuoteIndex: 1, sourceStart: 0, sourceEnd: 15, disposition: "knowledge-attribution-changed" };
const readyAudit = (rows: Record<number, Claim[]> = { 0: [preserved()], 1: [omitted()] }, decisionItems: DaojieAuditDecisionItem[] = [omittedItem]): DaojieAuditFidelity => ({ protocolVersion: "bidirectional-v1", sourceDispositions: Object.entries(rows).map(([index, claims]) => ({ sourceQuoteIndex: Number(index), claims })), decisionItems, technicallyValid: true });
const readyMetadata = (overrides: Partial<NarrativeFidelityMetadata> = {}): NarrativeFidelityMetadata => ({
  contractVersion: "narrative-fidelity-v1",
  projectId: "proj-1",
  episodeId: "ch1",
  sourceFingerprint,
  draftFingerprint,
  reviewTarget: { entryId: "work-1", updatedAt: 10 },
  auditProtocol: "bidirectional-v1",
  audit: readyAudit(),
  decisions: [{ itemId: omittedItem.itemId, decision: "accepted", decidedAt: 20 }],
  decisionRevision: 1,
  ...overrides,
});
const rowOf = (narrativeFidelity: unknown = readyMetadata(), overrides: Record<string, unknown> = {}) => ({ id: "work-1", key: "scriptDraft", episodeId: "ch1", sourceId: "ch1", revision: 1, data: draftText, createdAt: 10, updatedAt: 10, narrativeFidelity, ...overrides });

type Blocked = Extract<NarrativeReadiness, { state: "blocked" }>;
type Ready = Extract<NarrativeReadiness, { state: "ready" }>;
function judged(state: "blocked", draft: unknown, ctx?: NarrativeReadinessContext): Blocked;
function judged(state: "ready", draft: unknown, ctx?: NarrativeReadinessContext): Ready;
function judged(state: "blocked" | "ready", draft: unknown, ctx: NarrativeReadinessContext = context) {
  const result = evaluateNarrativeReadiness(ctx, draft);
  expect(result.state).toBe(state);
  if (result.state !== state) throw new Error(`判定不是 ${state}`);
  return result;
}

describe("道劫剧本稿保真就绪判定", () => {
  it("原文指纹=项目+章+原文的稳定序列化再取 SHA-256,稿件指纹=正文的稳定序列化再取 SHA-256:定长、不含正文", () => {
    expect(narrativeSourceFingerprint("proj-1", "ch1", sourceText)).toBe(sourceFingerprint);
    expect(narrativeDraftFingerprint(draftText)).toBe(draftFingerprint);
    expect(sourceFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(draftFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(narrativeSourceFingerprint("proj-2", "ch1", sourceText)).not.toBe(sourceFingerprint);
    expect(narrativeDraftFingerprint(`${draftText}。`)).not.toBe(draftFingerprint);
  });

  it("没有元信息的稿、非剧本稿条目与缺字段的旧行按 legacy,不拦", () => {
    const legacy = [
      undefined,
      null,
      "一段正文",
      { key: "scriptDraft", data: draftText, updatedAt: 3 },
      // 存盘里真有这种旧行:没有 id 与 createdAt,或 createdAt 存成了字符串
      { key: "scriptDraft", episodeId: "ch1", data: draftText, createdAt: "2026-10-30T10:29:30.000Z", updatedAt: 3 },
      { ...rowOf(), narrativeFidelity: undefined },
      { key: "scriptDraftReview", data: draftText, updatedAt: 3 },
    ];
    for (const draft of legacy) expect(evaluateNarrativeReadiness(context, draft).state).toBe("legacy");
    // 无原文的章:没有元信息的稿照旧 legacy
    expect(evaluateNarrativeReadiness({ projectId: "proj-1", episodeId: "ch1" }, legacy[3]).state).toBe("legacy");
    expect(evaluateNarrativeReadiness({ ...context, sourceText: " \n" }, legacy[3]).state).toBe("legacy");
  });

  it("逐项接受后 ready,带回门指纹、审核记录与已接受的裁定项", () => {
    const result = judged("ready", rowOf());
    expect(result.gateFingerprint).not.toBe("");
    expect(result.metadata).toEqual(readyMetadata());
    expect(result.items).toEqual([{
      itemId: omittedItem.itemId, sourceQuoteIndex: 1, sourceStart: 0, sourceEnd: 15, disposition: "omitted",
      sourceExcerpt: "他逃亡十年，只因不愿交出断剑。", outputExcerpts: [], reason: "稿中无十年逃亡及不交断剑的动机", status: "accepted",
    }]);
  });

  it("带元信息但未审核的稿判阻断,理由指向重审", () => {
    const result = judged("blocked", rowOf({ ...readyMetadata(), audit: null, decisions: [], decisionRevision: 0 }));
    expect(result).toMatchObject({ code: "unreviewed", items: [] });
    expect(result.reason).toContain("重审");
    // 阻断但元信息读得出来时,把解码后的元信息一并带回(裁定动作只信这份,不碰原始行)
    expect(result.metadata).toEqual({ ...readyMetadata(), audit: null, decisions: [], decisionRevision: 0 });
  });

  it("缺一条裁定判待裁,不因候选身份放行", () => {
    const result = judged("blocked", rowOf({ ...readyMetadata(), decisions: [], decisionRevision: 0 }));
    expect(result).toMatchObject({ code: "pending", items: [{ itemId: omittedItem.itemId, status: "pending" }] });
    expect(result.reason).toContain("待");
    expect(result.metadata).toEqual({ ...readyMetadata(), decisions: [], decisionRevision: 0 });
  });

  it("有一项被拒绝判阻断,不当作已修好", () => {
    const result = judged("blocked", rowOf({ ...readyMetadata(), decisions: [{ itemId: omittedItem.itemId, decision: "rejected", decidedAt: 20 }] }));
    expect(result).toMatchObject({ code: "rejected", items: [{ itemId: omittedItem.itemId, status: "rejected" }] });
    expect(result.reason).toContain("拒绝");
  });

  it("既遗漏又改了知情归属的重要主张,要两条裁定都接受才 ready", () => {
    const audit = readyAudit({ 0: [preserved()], 1: [omitted({ knowledgeAttributionChanged: true })] }, [omittedItem, attributionItem]);
    const first = { itemId: omittedItem.itemId, decision: "accepted" as const, decidedAt: 20 };
    expect(judged("blocked", rowOf({ ...readyMetadata(), audit, decisions: [first], decisionRevision: 1 })).code).toBe("pending");
    const second = { itemId: attributionItem.itemId, decision: "accepted" as const, decidedAt: 21 };
    const result = judged("ready", rowOf({ ...readyMetadata(), audit, decisions: [first, second], decisionRevision: 2 }));
    expect(result.items.map((item) => [item.disposition, item.status])).toEqual([["omitted", "accepted"], ["knowledge-attribution-changed", "accepted"]]);
  });

  it("重要主张都在稿里、没人改知情归属的干净稿:没有裁定项、不用裁定,直接 ready", () => {
    const audit = readyAudit({
      0: [preserved()],
      1: [omitted({ disposition: "compressed", medium: "dialogue", outputQuoteIndexes: [2], reason: "十年逃亡压成一句对白,因果与年限不变" })],
    }, []);
    const result = judged("ready", rowOf({ ...readyMetadata(), audit, decisions: [], decisionRevision: 0 }));
    expect(result.items).toEqual([]);
  });

  const corruptCases: [string, () => unknown][] = [
    ["元信息是 null", () => null],
    ["契约版本不对", () => ({ ...readyMetadata(), contractVersion: "narrative-fidelity-v0" })],
    ["多出字段", () => ({ ...readyMetadata(), approved: true })],
    ["审核协议不是双向协议", () => ({ ...readyMetadata(), auditProtocol: "indexed-kind-table-v1" })],
    ["审核记录的协议不对", () => ({ ...readyMetadata(), audit: { ...readyAudit(), protocolVersion: "indexed-kind-table-v1" } })],
    ["审核记录不是技术有效", () => ({ ...readyMetadata(), audit: { ...readyAudit(), technicallyValid: false } })],
    ["裁定值不在约定内", () => ({ ...readyMetadata(), decisions: [{ itemId: omittedItem.itemId, decision: "approved", decidedAt: 20 }] })],
    ["裁定修订号是负数", () => ({ ...readyMetadata(), decisionRevision: -1 })],
    ["未审核却带着裁定", () => ({ ...readyMetadata(), audit: null })],
    ["审核记录里的裁定项与去向表对不上", () => ({ ...readyMetadata(), audit: readyAudit(undefined, []) })],
    ["裁定指向不存在的裁定项", () => ({ ...readyMetadata(), decisions: [...readyMetadata().decisions, { itemId: "source:0:0:5:omitted", decision: "accepted", decidedAt: 21 }], decisionRevision: 2 })],
    ["同一裁定项有两条裁定", () => ({ ...readyMetadata(), decisions: [...readyMetadata().decisions, ...readyMetadata().decisions], decisionRevision: 2 })],
  ];
  it.each(corruptCases)("元信息损坏判阻断,不降为 legacy:%s", (_name, metadata) => {
    const result = judged("blocked", rowOf(metadata()));
    expect(result.code).toBe("corrupt");
    expect(result.reason).not.toBe("");
    // 读不出来的元信息不带回,调用方拿不到半解的裁定记录
    expect(result.metadata).toBeNull();
  });
  it("带元信息却不是剧本稿条目,或条目读不出正文,同样判损坏", () => {
    expect(judged("blocked", rowOf(readyMetadata(), { key: "scriptDraftReview" })).code).toBe("corrupt");
    expect(judged("blocked", rowOf(readyMetadata(), { data: 42 })).code).toBe("corrupt");
  });

  const staleCases: [string, NarrativeReadinessContext, string][] = [
    ["项目", { ...context, projectId: "proj-2" }, "切回"],
    ["章节", { ...context, episodeId: "ch2" }, "切回"],
    ["原文", { ...context, sourceText: `${sourceText}\n后来他又走了。` }, "重审"],
  ];
  it.each(staleCases)("%s变了,带元信息的稿仍阻断(过期),不回落 legacy,理由指向该做什么", (_name, changed, hint) => {
    const result = judged("blocked", rowOf(), changed);
    expect(result.code).toBe("stale");
    expect(result.reason).toContain(hint);
  });
  it("稿件内容或条目身份变了判过期并指向重审;原文不可用判缺上下文", () => {
    expect(judged("blocked", rowOf(readyMetadata(), { data: `${draftText}\n多出来的一行。` })).reason).toContain("重审");
    expect(judged("blocked", rowOf({ ...readyMetadata(), reviewTarget: { entryId: "work-other", updatedAt: 10 } })).code).toBe("stale");
    expect(judged("blocked", rowOf(), { projectId: "proj-1", episodeId: "ch1" }).code).toBe("context-missing");
    expect(judged("blocked", rowOf(), { ...context, sourceText: " \n" }).code).toBe("context-missing");
    // 没有活动项目时盖出的戳(项目号为空)同样按缺上下文阻断,不当 legacy
    expect(judged("blocked", rowOf({ ...readyMetadata(), projectId: "" }), { ...context, projectId: "" }).code).toBe("context-missing");
  });

  it("审核记录含语义失真的主张判阻断,不可由裁定放行", () => {
    const audit = readyAudit({ 0: [preserved()], 1: [omitted({ disposition: "distorted", medium: "image", outputQuoteIndexes: [2] })] }, []);
    expect(judged("blocked", rowOf({ ...readyMetadata(), audit, decisions: [], decisionRevision: 0 })).code).toBe("audit-invalid");
  });
  it("审核记录与当前原文或稿件定位对不上判阻断", () => {
    const broken = [
      readyAudit({ 0: [preserved()] }, []),                                                        // 少了第 1 行的去向记录
      readyAudit({ 0: [preserved()], 7: [omitted()] }, []),                                        // 指向不存在的原文行
      readyAudit({ 0: [preserved()], 1: [omitted({ sourceEnd: 40 })] }, []),                        // 主张范围越出该行原文
      readyAudit({ 0: [preserved({ outputQuoteIndexes: [9] })], 1: [omitted()] }, [omittedItem]),  // 承载索引越出稿件
    ];
    for (const audit of broken) expect(judged("blocked", rowOf({ ...readyMetadata(), audit })).code).toBe("audit-invalid");
  });
  it("读回时把审核当时的整套去向表规则再走一遍:同行范围重复、承载重复、无媒介却配承载、保留或压缩却没有承载,都判阻断", () => {
    // 这几条在审核时过不了(审核模块的同一套规则);盘上的记录读回时不因为它是自己写出去的就信
    const broken = [
      readyAudit({ 0: [preserved()], 1: [omitted(), omitted({ category: "fact", reason: "同一范围又列了一条" })] }, [omittedItem, omittedItem]), // 同一行里同一范围列了两条
      readyAudit({ 0: [preserved({ outputQuoteIndexes: [1, 1] })], 1: [omitted()] }, [omittedItem]),                                          // 承载索引重复
      readyAudit({ 0: [preserved()], 1: [omitted({ outputQuoteIndexes: [2] })] }, [omittedItem]),                                            // 没有媒介却配了承载
      readyAudit({ 0: [preserved({ outputQuoteIndexes: [] })], 1: [omitted()] }, [omittedItem]),                                             // 保留却没有承载
      readyAudit({ 0: [preserved({ medium: "none" })], 1: [omitted()] }, [omittedItem]),                                                      // 保留却没有媒介
    ];
    for (const audit of broken) expect(judged("blocked", rowOf({ ...readyMetadata(), audit })).code).toBe("audit-invalid");
  });

  it("项目、章、原文、稿件、审核、裁定任一变化,门指纹都不同;同一份输入指纹不变", () => {
    const base = evaluateNarrativeReadiness(context, rowOf()).gateFingerprint;
    const variants = [
      evaluateNarrativeReadiness({ ...context, projectId: "proj-2" }, rowOf()),
      evaluateNarrativeReadiness({ ...context, episodeId: "ch2" }, rowOf()),
      evaluateNarrativeReadiness({ ...context, sourceText: "别的原文。" }, rowOf()),
      evaluateNarrativeReadiness(context, rowOf(readyMetadata(), { id: "work-2" })),
      evaluateNarrativeReadiness(context, rowOf(readyMetadata(), { updatedAt: 11 })),
      evaluateNarrativeReadiness(context, rowOf(readyMetadata(), { data: `${draftText}\n多出来的一行。` })),
      evaluateNarrativeReadiness(context, rowOf({ ...readyMetadata(), audit: null })),
      evaluateNarrativeReadiness(context, rowOf({ ...readyMetadata(), decisions: [], decisionRevision: 0 })),
      evaluateNarrativeReadiness(context, rowOf({ ...readyMetadata(), decisionRevision: 2 })),
      evaluateNarrativeReadiness(context, rowOf({ ...readyMetadata(), audit: readyAudit({ 0: [preserved()], 1: [omitted({ reason: "换了一句说明" })] }) })),
    ].map((result) => result.gateFingerprint);
    expect(new Set([base, ...variants]).size).toBe(1 + variants.length);
    expect(evaluateNarrativeReadiness(context, rowOf()).gateFingerprint).toBe(base);
    expect(evaluateNarrativeReadiness(context, { ...rowOf(), narrativeFidelity: undefined }).gateFingerprint).not.toBe(base);
    // 没有元信息(legacy)与元信息是 null(损坏)是两种判定,指纹也要不同
    expect(evaluateNarrativeReadiness(context, { ...rowOf(), narrativeFidelity: null }).gateFingerprint).not.toBe(
      evaluateNarrativeReadiness(context, { ...rowOf(), narrativeFidelity: undefined }).gateFingerprint,
    );
  });

  it("裁定项与审核模块本地派生的逐条一致;审核产出的保真记录原样持久化后能解码", async () => {
    const outputText = "玄清子问。\n断剑仍在背上。";
    const entry = () => ({ outputQuoteIndex: 0, sourceQuoteIndex: 0 as number | null, sourceKind: "chapter" as const, supported: true, reason: "核对本章场景" });
    const dispositions = [
      { sourceQuoteIndex: 0, claims: [preserved()] },
      { sourceQuoteIndex: 1, claims: [
        omitted(),
        omitted({ sourceEnd: 6, disposition: "deferred", knowledgeAttributionChanged: true, reason: "逃亡年限被后置,且改成由旁人说出" }),
        preserved({ sourceStart: 2, sourceEnd: 7, category: "causality", importance: "important", knowledgeAttributionChanged: true, outputQuoteIndexes: [1], reason: "不交断剑的缘由改由对白说出" }),
        omitted({ sourceStart: 7, sourceEnd: 15, importance: "ordinary", reason: "交出断剑一节省略" }),
        preserved({ sourceStart: 0, sourceEnd: 4, category: "fact", importance: "important", disposition: "compressed", outputQuoteIndexes: [1], reason: "十年逃亡压成画面,年限不变" }),
        omitted({ sourceStart: 8, sourceEnd: 12, importance: "ordinary", knowledgeAttributionChanged: true, reason: "普通主张改了知情归属,不成裁定项" }),
      ] },
    ];
    const evidence = () => [entry()];
    const audit = { stage: "planning", passed: true, checks, protocolVersion: "bidirectional-v1", classifications: [{ outputQuoteIndex: 0, kind: "physical_fact" }], evidence: { facts: evidence(), chronology: evidence(), dialogue: evidence(), stageBoundary: evidence(), visibleCharacters: evidence() }, findings: [], sourceDispositions: dispositions };
    const complete = vi.fn().mockResolvedValue({ success: true, text: JSON.stringify(audit) });
    const reviewed = await reviewDaojieGeneration({ stage: "planning", sourceText, outputText, requiredProtocol: "bidirectional-v1" }, complete);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(reviewed).toMatchObject({ passed: false, candidate: true });
    if (!reviewed.fidelity) throw new Error("审核没有给出保真记录");
    const fidelity: DaojieAuditFidelity = reviewed.fidelity;
    expect(fidelity.decisionItems.map((item) => item.itemId)).toEqual([
      "source:1:0:15:omitted",
      "source:1:0:6:deferred",
      "source:1:0:6:knowledge-attribution-changed",
      "source:1:2:7:knowledge-attribution-changed",
    ]);
    // 类型层对照(编译期):审核产出的记录可原样交给解码器,解码结果仍是同一种记录
    const persisted: NonNullable<NarrativeFidelityMetadata["audit"]> = fidelity;
    const decisions = fidelity.decisionItems.map((item, index) => ({ itemId: item.itemId, decision: "accepted" as const, decidedAt: 20 + index }));
    const result = judged("ready", rowOf({
      ...readyMetadata(), draftFingerprint: sha256HexSync(stableRunFingerprint(outputText)), audit: persisted, decisions, decisionRevision: decisions.length,
    }, { data: outputText }));
    const restored: DaojieAuditFidelity | null = result.metadata.audit;
    expect(restored).toEqual(fidelity);
    expect(result.items.map((item) => item.itemId)).toEqual(fidelity.decisionItems.map((item) => item.itemId));
    expect(result.items.map((item) => item.sourceExcerpt)).toEqual(["他逃亡十年，只因不愿交出断剑。", "他逃亡十年，", "他逃亡十年，", "亡十年，只"]);
    expect(result.items.map((item) => item.outputExcerpts)).toEqual([[], [], [], ["断剑仍在背上。"]]);
  });
});
