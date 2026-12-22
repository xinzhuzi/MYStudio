import { sha256HexSync } from "@/lib/comfyui/h3/h3-desc-en";
import { stableRunFingerprint } from "./workflow-helpers";
import { z } from "zod";

/**
 * 道劫剧本稿的保真就绪判定(任务 10-27-daojie-narrative-fidelity L2,设计稿第 4、5 节)。
 *
 * 一条剧本稿条目只有三种判定:legacy(没有新契约元信息的历史稿或非目标稿,不拦)、ready(原文、
 * 稿件与审核身份都对得上,且每条本地派生的重要删改都有明确的接受裁定)、blocked(其余一律阻断
 * 并给出可行动的理由)。元信息一律当 unknown 交给严格解码器,不拿 TypeScript 类型当盘上数据的
 * 校验。落盘的两个指纹是稳定序列化之后的 SHA-256(定长、不含正文);门指纹是序列化身份比对,
 * 带着整份元信息,不写日志。
 */

/** 判定所需的项目、章与原文,由调用方从当前状态现取;本模块不读全局 store。 */
export interface NarrativeReadinessContext {
  projectId: string;
  episodeId: string;
  /** 当前章原文;拿不到时留空,带元信息的稿按「缺上下文」阻断。 */
  sourceText?: string;
}

/** 阻断原因的机器可读代码;给人看的说明在 reason。 */
export type NarrativeBlockCode =
  | "corrupt"
  | "context-missing"
  | "stale"
  | "unreviewed"
  | "audit-invalid"
  | "pending"
  | "rejected";

/** 一条需要用户明确表态的重要删改,字段够界面直接展示。 */
export interface NarrativeChangeItem {
  itemId: string;
  sourceQuoteIndex: number;
  sourceStart: number;
  sourceEnd: number;
  disposition: "omitted" | "deferred" | "knowledge-attribution-changed";
  /** 原文摘录,按当前原文切出。 */
  sourceExcerpt: string;
  /** 承载该主张的稿件行;没有承载时是空数组。 */
  outputExcerpts: string[];
  reason: string;
  status: "pending" | "accepted" | "rejected";
}

export type NarrativeReadiness =
  | { state: "legacy"; gateFingerprint: string }
  | { state: "ready"; gateFingerprint: string; metadata: NarrativeFidelityMetadata; items: NarrativeChangeItem[] }
  | {
    state: "blocked";
    gateFingerprint: string;
    code: NarrativeBlockCode;
    reason: string;
    items: NarrativeChangeItem[];
    /** 读得出来且自洽的元信息原样带回;损坏(读不出,或自相矛盾)时为 null。后续动作只信这份解码结果,不碰原始行。 */
    metadata: NarrativeFidelityMetadata | null;
  };

const quoteIndexSchema = z.number().int().nonnegative();
// 去向表与 daojie-generation-audit.ts 逐字段同形。两处是否仍然一致由本模块测试里的契约用例守着:
// 审核模块产出的保真记录必须能原样交给这里解码,解码结果还得是同一种记录。
const dispositionClaimSchema = z.object({
  sourceStart: quoteIndexSchema,
  sourceEnd: quoteIndexSchema,
  category: z.enum(["motivation", "causality", "cost", "setting", "fact", "scenery", "repetition"]),
  importance: z.enum(["important", "ordinary"]),
  disposition: z.enum(["preserved", "compressed", "omitted", "deferred", "distorted"]),
  medium: z.enum(["image", "vs", "os", "dialogue", "mixed", "none"]),
  knowledgeAttributionChanged: z.boolean(),
  outputQuoteIndexes: z.array(quoteIndexSchema),
  reason: z.string().refine((value) => Boolean(value.trim())),
}).strict();
const persistedAuditSchema = z.object({
  protocolVersion: z.literal("bidirectional-v1"),
  sourceDispositions: z.array(z.object({
    sourceQuoteIndex: quoteIndexSchema,
    claims: z.array(dispositionClaimSchema).min(1),
  }).strict()).min(1),
  decisionItems: z.array(z.object({
    itemId: z.string().min(1),
    sourceQuoteIndex: quoteIndexSchema,
    sourceStart: quoteIndexSchema,
    sourceEnd: quoteIndexSchema,
    disposition: z.enum(["omitted", "deferred", "knowledge-attribution-changed"]),
  }).strict()),
  technicallyValid: z.literal(true),
}).strict();
type PersistedAudit = z.infer<typeof persistedAuditSchema>;
type DispositionClaim = PersistedAudit["sourceDispositions"][number]["claims"][number];

export const narrativeFidelityMetadataSchema = z.object({
  contractVersion: z.literal("narrative-fidelity-v1"),
  // 项目号允许为空(没有活动项目时也照样盖戳):这样的稿随后按「缺上下文」阻断,不会漏成 legacy。
  projectId: z.string(),
  episodeId: z.string().min(1),
  sourceFingerprint: z.string().min(1),
  draftFingerprint: z.string().min(1),
  reviewTarget: z.object({ entryId: z.string().min(1), updatedAt: z.number() }).strict(),
  auditProtocol: z.literal("bidirectional-v1"),
  /** null 表示还没有审核:新生成或手工编辑的稿刚保存时就是这个状态。 */
  audit: persistedAuditSchema.nullable(),
  decisions: z.array(z.object({
    itemId: z.string().min(1),
    decision: z.enum(["accepted", "rejected"]),
    decidedAt: z.number().nonnegative(),
  }).strict()),
  decisionRevision: z.number().int().nonnegative(),
}).strict();
export type NarrativeFidelityMetadata = z.infer<typeof narrativeFidelityMetadataSchema>;
type Decision = NarrativeFidelityMetadata["decisions"][number];

// 条目外壳放宽:历史行缺 id、createdAt 存成字符串都是存盘里真有的样子,字段也比这里列的多。
const draftRowSchema = z.looseObject({
  id: z.string().optional(),
  key: z.string().optional(),
  data: z.string(),
  updatedAt: z.number(),
});

/**
 * 原文指纹:项目 + 章 + 逐字原文的稳定序列化,再取 SHA-256。盖戳与核对共用,两边才算得出同一个值。
 * 取哈希是为了落盘定长:直接存序列化结果等于每条稿把章原文再存一份。
 */
export function narrativeSourceFingerprint(projectId: string, episodeId: string, sourceText: string): string {
  return sha256HexSync(stableRunFingerprint({ projectId, episodeId, sourceText }));
}

/** 稿件指纹:只看剧本稿正文,稳定序列化后取 SHA-256。 */
export function narrativeDraftFingerprint(draftText: string): string {
  return sha256HexSync(stableRunFingerprint(draftText));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 与审核模块的引文目录同一口径:按行切开、去首尾空白、丢空行、从 0 编号。 */
function quoteCatalogue(text: string): string[] {
  return text.split(/\r?\n/).map((part) => part.trim()).filter(Boolean);
}

/**
 * 门指纹:把「当前是哪个项目、哪一章、哪份原文」与「这条稿是谁、正文是什么、带着什么元信息」
 * 一起稳定序列化。任何一样变了指纹就变,调用方在异步边界前后比对它来判断有没有漂移。
 */
function gateFingerprintOf(context: NarrativeReadinessContext, row: Record<string, unknown> | undefined): string {
  const sourceText = context.sourceText?.trim() ? context.sourceText : null;
  const draftText = typeof row?.data === "string" ? row.data : null;
  return stableRunFingerprint({
    contractVersion: "narrative-fidelity-v1",
    projectId: context.projectId,
    episodeId: context.episodeId,
    sourceFingerprint: sourceText === null ? null : narrativeSourceFingerprint(context.projectId, context.episodeId, sourceText),
    draftId: typeof row?.id === "string" ? row.id : null,
    draftUpdatedAt: typeof row?.updatedAt === "number" ? row.updatedAt : null,
    draftFingerprint: draftText === null ? null : narrativeDraftFingerprint(draftText),
    // 没有元信息(legacy)与元信息是 null(损坏)是两种判定,指纹里要分得开。
    narrativeFidelity: row?.narrativeFidelity === undefined ? "none" : row.narrativeFidelity,
  });
}

interface DerivedItem {
  itemId: string;
  sourceQuoteIndex: number;
  sourceStart: number;
  sourceEnd: number;
  disposition: "omitted" | "deferred" | "knowledge-attribution-changed";
  claim: DispositionClaim;
}

/**
 * 本地派生裁定项,规则与审核模块落裁定项时相同:重要主张遗漏或后置各成一项,改了知情归属再加
 * 一项;编号由原文索引、范围与去向拼成,不取模型给的编号。
 */
function deriveItems(audit: PersistedAudit): DerivedItem[] {
  return audit.sourceDispositions.flatMap((row) => row.claims.flatMap((claim): DerivedItem[] => {
    if (claim.importance !== "important") return [];
    const dispositions: DerivedItem["disposition"][] = [
      ...(claim.disposition === "omitted" || claim.disposition === "deferred" ? [claim.disposition] : []),
      ...(claim.knowledgeAttributionChanged ? ["knowledge-attribution-changed" as const] : []),
    ];
    const position = { sourceQuoteIndex: row.sourceQuoteIndex, sourceStart: claim.sourceStart, sourceEnd: claim.sourceEnd };
    return dispositions.map((disposition) => ({
      ...position,
      disposition,
      itemId: `source:${row.sourceQuoteIndex}:${claim.sourceStart}:${claim.sourceEnd}:${disposition}`,
      claim,
    }));
  }));
}

/**
 * 读回时的完整性核对:去向表要覆盖当前原文的每一行,主张范围与承载索引都要落在当前原文与稿件
 * 之内。审核当时的全套校验在审核模块;这里只查后面切摘录要用到的定位。
 */
function dispositionsLocatable(audit: PersistedAudit, source: string[], output: string[]): boolean {
  const indexes = audit.sourceDispositions.map((row) => row.sourceQuoteIndex);
  if (indexes.length !== source.length || new Set(indexes).size !== source.length) return false;
  return audit.sourceDispositions.every((row) => {
    const quote = source[row.sourceQuoteIndex];
    if (quote === undefined) return false;
    return row.claims.every((claim) => claim.sourceStart < claim.sourceEnd && claim.sourceEnd <= quote.length
      && Boolean(quote.slice(claim.sourceStart, claim.sourceEnd).trim())
      && claim.outputQuoteIndexes.every((index) => output[index] !== undefined));
  });
}

function sameSet(left: string[], right: string[]): boolean {
  const a = [...left].sort();
  const b = [...right].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function viewItems(items: DerivedItem[], decisions: Decision[], sourceText: string, draftText: string): NarrativeChangeItem[] {
  const source = quoteCatalogue(sourceText);
  const output = quoteCatalogue(draftText);
  const statusOf = new Map(decisions.map((decision) => [decision.itemId, decision.decision]));
  return items.map(({ claim, ...item }) => ({
    ...item,
    sourceExcerpt: source[item.sourceQuoteIndex]?.slice(item.sourceStart, item.sourceEnd) ?? "",
    outputExcerpts: claim.outputQuoteIndexes.map((index) => output[index] ?? ""),
    reason: claim.reason,
    status: statusOf.get(item.itemId) ?? "pending",
  }));
}

/**
 * 判定一条剧本稿条目能不能进正式下游。纯函数:同一份上下文与同一条稿,结果与门指纹都不变。
 * 没有元信息的稿一律 legacy;带了元信息的稿无论当前选的是什么题材,对不上就阻断,不回落 legacy。
 */
export function evaluateNarrativeReadiness(context: NarrativeReadinessContext, draft: unknown): NarrativeReadiness {
  const row = isRecord(draft) ? draft : undefined;
  const raw = row?.narrativeFidelity;
  const gateFingerprint = gateFingerprintOf(context, row);
  if (raw === undefined) return { state: "legacy", gateFingerprint };
  const block = (
    code: NarrativeBlockCode,
    reason: string,
    items: NarrativeChangeItem[] = [],
    decoded: NarrativeFidelityMetadata | null = null,
  ): NarrativeReadiness => ({ state: "blocked", gateFingerprint, code, reason, items, metadata: code === "corrupt" ? null : decoded });

  const parsed = narrativeFidelityMetadataSchema.safeParse(raw);
  const entry = draftRowSchema.safeParse(draft);
  if (!parsed.success || !entry.success || (entry.data.key !== undefined && entry.data.key !== "scriptDraft")) {
    return block("corrupt", "剧本稿的保真元信息损坏，无法判定是否就绪：请重新生成或重审这条稿");
  }
  const bound = parsed.data;
  const sourceText = context.sourceText?.trim() ? context.sourceText : undefined;
  if (!context.projectId || !context.episodeId || !sourceText) {
    return block("context-missing", "缺少项目、章节或原文，无法核对剧本稿的保真状态：请先选回对应的章节与原文", [], bound);
  }
  const { data } = entry;
  // 只比条目身份与正文指纹,不比 reviewTarget.updatedAt:裁定与附着审核都不动稿件的更新时间,
  // 比了的话每裁一次稿就过期一次。
  if (bound.projectId !== context.projectId || bound.episodeId !== context.episodeId) {
    return block("stale", "当前的项目或章节不是这条稿绑定的那一章：请切回原章再继续", [], bound);
  }
  if (bound.sourceFingerprint !== narrativeSourceFingerprint(context.projectId, context.episodeId, sourceText)
    || bound.reviewTarget.entryId !== data.id
    || bound.draftFingerprint !== narrativeDraftFingerprint(data.data)) {
    return block("stale", "这条稿的原文或稿件内容变过，保真绑定已过期：请重审后再继续", [], bound);
  }
  if (bound.audit === null) {
    return bound.decisions.length > 0 || bound.decisionRevision > 0
      ? block("corrupt", "剧本稿的保真元信息损坏：没有审核过的稿不该带着裁定，请重审", [], bound)
      : block("unreviewed", "剧本稿还没有经过保真审核：请先重审", [], bound);
  }
  if (bound.audit.sourceDispositions.some((row) => row.claims.some((claim) => claim.disposition === "distorted"))) {
    return block("audit-invalid", "审核记录里有语义失真的主张，不能靠裁定放行：请修稿后重审", [], bound);
  }
  if (!dispositionsLocatable(bound.audit, quoteCatalogue(sourceText), quoteCatalogue(data.data))) {
    return block("audit-invalid", "审核记录与当前的原文或稿件定位对不上：请重审", [], bound);
  }
  const items = deriveItems(bound.audit);
  const itemIds = items.map((item) => item.itemId);
  const decisionIds = bound.decisions.map((decision) => decision.itemId);
  if (!sameSet(bound.audit.decisionItems.map((item) => item.itemId), itemIds)
    || new Set(decisionIds).size !== decisionIds.length
    || decisionIds.some((itemId) => !itemIds.includes(itemId))) {
    return block("corrupt", "剧本稿的保真元信息损坏：审核记录、裁定项与裁定对不上，请重审", [], bound);
  }

  const views = viewItems(items, bound.decisions, sourceText, data.data);
  const count = (status: NarrativeChangeItem["status"]) => views.filter((item) => item.status === status).length;
  const rejected = count("rejected");
  if (rejected > 0) return block("rejected", `有 ${rejected} 项重要删改已被拒绝：请修稿后重审`, views, bound);
  const pending = count("pending");
  if (pending > 0) return block("pending", `有 ${pending} 项重要删改待裁定：请逐项接受或拒绝`, views, bound);
  return { state: "ready", gateFingerprint, metadata: bound, items: views };
}
