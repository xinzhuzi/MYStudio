/**
 * Agent-work slice — 从 studio-store.ts 拆出(Child 2 R3 Step 8)。
 *
 * saveAgentWorkData:追加 agentWorkData,并在 productionPlan 含本地成片输出时
 * 联动创建 finalExport media task。跨域部分通过注入的 startMediaTask/finishMediaTask。
 *
 * 剧本稿保真(任务 10-27-daojie-narrative-fidelity L2):严格道劫目标的新剧本稿保存时由本 slice
 * 盖上新契约元信息(未审核态),不让它靠省略元信息混成历史稿;逐项裁定与附着审核是两个显式动作,
 * 都对着点击时捕获的门指纹做,稿或原文变过就拒绝。判定规则全在 daojie-narrative-fidelity,这里不复制。
 */
import { isDaojieAdaptation, type DaojieAuditFidelity } from "@/lib/studio/daojie-generation-audit";
import {
  evaluateNarrativeReadiness,
  narrativeDraftFingerprint,
  narrativeSourceFingerprint,
  type NarrativeFidelityMetadata,
  type NarrativeReadiness,
  type NarrativeReadinessContext,
} from "@/lib/studio/daojie-narrative-fidelity";
import type { AgentWorkData, AgentWorkKey, NovelChapter, StudioSourceIdentity } from "@/types/studio";
import { createStudioWorkflowId } from "./studio-store-runtime";

/** 盖戳与核对要用的当前上下文,由 studio-store 注入;本模块不读全局 store。 */
export interface AgentWorkNarrativeSource {
  projectId: string;
  directorManualId?: string;
  /** 当前章。内存里还留着前一章并入的条目,它们随下一次切章被逐出:裁定与附着审核只对当前章的稿做。 */
  activeChapterId?: string | null;
  /** 章原文;没装载正文的轻索引章返回 undefined。 */
  chapterSource: (episodeId: string) => string | undefined;
}

/** 读上下文要看到的那几项 store 字段。 */
export interface AgentWorkNarrativeStore {
  workflowConfig: { directorManualId?: string };
  novelChapters: Pick<NovelChapter, "id" | "sourceText">[];
  activeChapterId?: string | null;
}

/** 从 store 现取上下文;项目号由调用方从项目库取。界面取门指纹与 slice 核对都走这里。 */
export function readNarrativeSource(store: AgentWorkNarrativeStore, projectId: string): AgentWorkNarrativeSource {
  return {
    projectId,
    directorManualId: store.workflowConfig.directorManualId,
    activeChapterId: store.activeChapterId,
    chapterSource: (episodeId) => store.novelChapters.find((chapter) => chapter.id === episodeId)?.sourceText,
  };
}

/** 判定上下文只有这一处构造:界面算点击时的门指纹与 slice 核对都经它,两边才对得上同一个指纹。 */
export function narrativeContextOf(source: AgentWorkNarrativeSource, episodeId: string): NarrativeReadinessContext {
  return { projectId: source.projectId, episodeId, sourceText: source.chapterSource(episodeId) };
}

export type NarrativeChangeDecision = "accepted" | "rejected";
export type NarrativeActionOutcome = { ok: true; gateFingerprint: string } | { ok: false; reason: string };

/** Agent-work slice 契约。 */
export interface AgentWorkSlice {
  agentWorkData: AgentWorkData[];
  saveAgentWorkData: (
    key: AgentWorkKey,
    data: string,
    episodeId?: string,
    identity?: StudioSourceIdentity,
  ) => string;
  /** 用户逐项裁定重要删改。只由界面点击调用;AI 补全与文本审核路径不得调用。 */
  decideNarrativeChange: (
    entryId: string,
    expectedGateFingerprint: string,
    itemId: string,
    decision: NarrativeChangeDecision,
  ) => NarrativeActionOutcome;
  /** 给尚未审核的稿附着一次保真审核记录。稿必须是点击时那一条(门指纹相符)。 */
  attachNarrativeAudit: (
    entryId: string,
    expectedGateFingerprint: string,
    audit: DaojieAuditFidelity,
  ) => NarrativeActionOutcome;
}

/** slice 能看到的 store 局部视图 + 跨域依赖。 */
interface AgentWorkSliceStore {
  agentWorkData: AgentWorkData[];
  startMediaTask: (input: {
    kind: string;
    targetId: string;
    episodeId?: string;
    provider?: string;
    inputFingerprint?: string;
  }) => string;
  finishMediaTask: (
    id: string,
    output?: { outputRef?: string },
  ) => void;
}

type SetFn = (
  fn: (state: AgentWorkSliceStore) => Partial<AgentWorkSliceStore>,
) => void;
type GetFn = () => AgentWorkSliceStore;

/** agent-work slice 的 action 实现。第三个参数是注入的上下文读取器,每次盖戳与核对都现取。 */
export function createAgentWorkSliceActions(
  set: SetFn,
  get: GetFn,
  narrative: () => AgentWorkNarrativeSource,
) {
  /**
   * 只有严格道劫目标的新剧本稿(选中的是道劫手册、这一章有原文)才盖戳;其余保存不带元信息。
   * 没有活动项目时照样盖戳(项目号留空):这样的稿随后按缺上下文阻断,不会靠省略元信息混成历史稿。
   */
  const stampNarrativeFidelity = (
    key: AgentWorkKey,
    episodeId: string | undefined,
    id: string,
    data: string,
    now: number,
  ): NarrativeFidelityMetadata | undefined => {
    if (key !== "scriptDraft" || !episodeId) return undefined;
    const source = narrative();
    const sourceText = source.chapterSource(episodeId);
    if (!sourceText?.trim() || !isDaojieAdaptation(source.directorManualId, sourceText)) return undefined;
    return {
      contractVersion: "narrative-fidelity-v1",
      projectId: source.projectId,
      episodeId,
      sourceFingerprint: narrativeSourceFingerprint(source.projectId, episodeId, sourceText),
      draftFingerprint: narrativeDraftFingerprint(data),
      reviewTarget: { entryId: id, updatedAt: now },
      auditProtocol: "bidirectional-v1",
      audit: null,
      decisions: [],
      decisionRevision: 0,
    };
  };

  /** 现取上下文判定那条稿;门指纹与点击时捕获的不符就拒绝,不复用旧判定。 */
  const judge = (entryId: string, expectedGateFingerprint: string):
    | { refused: true; reason: string }
    | {
      refused: false;
      entry: AgentWorkData;
      context: NarrativeReadinessContext;
      readiness: Exclude<NarrativeReadiness, { state: "legacy" }>;
      metadata: NarrativeFidelityMetadata;
    } => {
    const entry = get().agentWorkData.find((item) => item.id === entryId);
    if (!entry?.episodeId) return { refused: true, reason: "找不到这条剧本稿,或它不属于任何一章" };
    const source = narrative();
    if (source.activeChapterId !== entry.episodeId) {
      return { refused: true, reason: "这条稿不是当前章的稿:请切到它所在的章再裁定" };
    }
    const context = narrativeContextOf(source, entry.episodeId);
    const readiness = evaluateNarrativeReadiness(context, entry);
    if (readiness.state === "legacy" || !readiness.metadata) {
      return { refused: true, reason: readiness.state === "blocked" ? readiness.reason : "这条稿没有保真元信息,不需要裁定" };
    }
    if (readiness.gateFingerprint !== expectedGateFingerprint) {
      return { refused: true, reason: "这条稿的保真状态已经变了(原文、稿件或裁定更新过),请刷新后再操作" };
    }
    return { refused: false, entry, context, readiness, metadata: readiness.metadata };
  };

  /** 按 id 原位换成新对象:条目在 store 里是不可变更新的,不碰别的条目。 */
  const replaceEntry = (updated: AgentWorkData) => {
    set((state) => ({ agentWorkData: state.agentWorkData.map((item) => (item.id === updated.id ? updated : item)) }));
  };

  return {
    saveAgentWorkData: (
      key: AgentWorkKey,
      data: string,
      episodeId?: string,
      identity?: StudioSourceIdentity,
    ): string => {
      const now = Date.now();
      const id = createStudioWorkflowId("work");
      const narrativeFidelity = stampNarrativeFidelity(key, episodeId, id, data, now);
      const item: AgentWorkData = {
        id,
        key,
        episodeId,
        data,
        sourceId: identity?.sourceId,
        revision: identity?.revision,
        // G3(裁定⑤):审核条目随 identity 附着被审剧本条目指纹(id+updatedAt),
        // isReviewFresh 版本比对的真源;生成/手工条目不带该字段,零影响
        reviewTarget: identity?.reviewTarget,
        ...(narrativeFidelity ? { narrativeFidelity } : {}),
        createdAt: now,
        updatedAt: now,
      };
      set((state) => ({ agentWorkData: [...state.agentWorkData, item] }));
      if (key === "productionPlan" && /本地成片输出[:：]\s*\S+/.test(data)) {
        const taskId = get().startMediaTask({
          kind: "finalExport",
          targetId: episodeId ?? id,
          episodeId,
          provider: "ffmpeg-local",
          inputFingerprint: data,
        });
        get().finishMediaTask(taskId, { outputRef: id });
      }
      return id;
    },

    decideNarrativeChange: (
      entryId: string,
      expectedGateFingerprint: string,
      itemId: string,
      decision: NarrativeChangeDecision,
    ): NarrativeActionOutcome => {
      // 值在运行时再验一次:这个参数可能来自界面以外的调用方,类型挡不住。
      if (decision !== "accepted" && decision !== "rejected") return { ok: false, reason: "裁定只能是接受或拒绝" };
      const found = judge(entryId, expectedGateFingerprint);
      if (found.refused) return { ok: false, reason: found.reason };
      const { entry, context, readiness, metadata } = found;
      // 待裁、已拒绝、已就绪三种状态可以表态(就绪态再表态=撤销旧裁定);其余阻断态先解决它自己的问题。
      if (readiness.state === "blocked" && readiness.code !== "pending" && readiness.code !== "rejected") {
        return { ok: false, reason: readiness.reason };
      }
      if (!readiness.items.some((item) => item.itemId === itemId)) {
        return { ok: false, reason: "这条稿里没有这一项裁定" };
      }
      const next: NarrativeFidelityMetadata = {
        ...metadata,
        decisions: [
          ...metadata.decisions.filter((item) => item.itemId !== itemId),
          { itemId, decision, decidedAt: Date.now() },
        ],
        decisionRevision: metadata.decisionRevision + 1,
      };
      // 只动元信息,不动正文与 updatedAt:裁一次不该让这条稿变成「最新稿」,也不该让绑定过期。
      const updated: AgentWorkData = { ...entry, narrativeFidelity: next };
      replaceEntry(updated);
      return { ok: true, gateFingerprint: evaluateNarrativeReadiness(context, updated).gateFingerprint };
    },

    attachNarrativeAudit: (
      entryId: string,
      expectedGateFingerprint: string,
      audit: DaojieAuditFidelity,
    ): NarrativeActionOutcome => {
      const found = judge(entryId, expectedGateFingerprint);
      if (found.refused) return { ok: false, reason: found.reason };
      const { entry, context, readiness, metadata } = found;
      // 未审过的稿直接附着;绑定过期(stale——项目、章、原文或稿件内容变过)的稿可以带着当前门指纹重审恢复:
      // 按当前上下文重新绑定,审核与旧裁定都作废,免得评估器的「请重审」成为走不通的死路。
      const rebind = readiness.state === "blocked" && readiness.code === "stale";
      if (readiness.state !== "blocked" || (readiness.code !== "unreviewed" && !rebind)) {
        return { ok: false, reason: readiness.state === "blocked" ? readiness.reason : "这条稿已经审过了" };
      }
      const rebound = rebind
        ? {
          ...metadata,
          projectId: context.projectId,
          episodeId: context.episodeId,
          sourceFingerprint: narrativeSourceFingerprint(context.projectId, context.episodeId, context.sourceText ?? ""),
          draftFingerprint: narrativeDraftFingerprint(entry.data),
          reviewTarget: { entryId: entry.id ?? metadata.reviewTarget.entryId, updatedAt: entry.updatedAt },
        }
        : metadata;
      const candidate: AgentWorkData = { ...entry, narrativeFidelity: { ...rebound, audit, decisions: [], decisionRevision: 0 } };
      // 附着后的稿交给同一评估器过一遍:审核记录读不出、失真,或与当前原文和稿件对不上,就不写。
      const attached = evaluateNarrativeReadiness(context, candidate);
      if (attached.state === "legacy" || !attached.metadata || (attached.state === "blocked" && (attached.code === "corrupt" || attached.code === "audit-invalid"))) {
        return { ok: false, reason: attached.state === "blocked" ? attached.reason : "审核记录无效" };
      }
      // 存解码器给出的那一份,不与调用方手里的对象共用引用:调用方事后改它,影响不到已存内容。
      replaceEntry({ ...entry, narrativeFidelity: attached.metadata });
      return { ok: true, gateFingerprint: attached.gateFingerprint };
    },
  };
}
