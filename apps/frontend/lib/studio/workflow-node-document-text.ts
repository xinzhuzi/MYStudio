// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 可写文档三型的「存盘原文」解析单源(1201 第三期 T3;R7)。
 *
 * 为什么需要它:画布内编辑浮层的预填必须取 App 存盘原文,不能照抄节点载荷的
 * previewLines——那是归一化重排版(逐行 trim、空行坍缩、段间补空行),拿它预填再
 * 保存会把排版变异写回存盘(U-P8 补充裁定:从载荷带原文,不照抄重排版)。而原文
 * 的取法原先只住在 useWorkflowNodeEditor.buildWorkflowNodeDraft(组件层 hook 内),
 * 载荷构建器(lib 层与组件层两路)够不着——抽到 lib 层此件,三处共用一个函数,
 * 才有「画布编辑预填 === App 编辑器预填 === 存盘原文」。
 *
 * 口径逐字照 buildWorkflowNodeDraft 的三型分支(1211 P6 起三型都不跨章回落):
 *   script         = 本章最新 scriptDraft 草稿;无草稿=本章小说源文
 *   scriptPlan     = 本章 directorPlan 草稿;无草稿=格式化的本章 ScriptPlan
 *   storyboardTable= 本章 storyboardTable 草稿(不跨章回落)
 * 纯函数;store 只要 agentWorkData/novelChapters/scriptPlans 三个字段。
 */
import { formatScriptPlanContext, latestAgentWork, resolveProductionEpisodeId, resolveScriptTextForEpisode } from "./workflow-helpers";
import type { useStudioStore } from "@/stores/studio/studio-store";

/** 可写文档三型(=stage-node DOC_EDITOR_KEYS 编辑器状态机可写集合;顺序即环节序) */
export const WORKFLOW_NODE_DOCUMENT_KINDS = ["script", "scriptPlan", "storyboardTable"] as const;
export type WorkflowNodeDocumentKind = (typeof WORKFLOW_NODE_DOCUMENT_KINDS)[number];

export function isWorkflowNodeDocumentKind(value: unknown): value is WorkflowNodeDocumentKind {
  return (WORKFLOW_NODE_DOCUMENT_KINDS as readonly unknown[]).includes(value);
}

type DocumentStoreSnapshot = Pick<
  ReturnType<typeof useStudioStore.getState>,
  "agentWorkData" | "novelChapters" | "scriptPlans"
> & { activeChapterId?: string | null };

/**
 * 文档所属章身份:显式给章=照用;缺省按 resolveProductionEpisodeId(当前章真源)定位。
 * 定位失败(无草稿无当前章)不抛、回空串——调用方据此不拿别章草稿冒充原文。
 */
export function resolveDocumentEpisodeId(store: { activeChapterId?: string | null }, episodeId?: string): string {
  if (episodeId) return episodeId;
  try {
    return resolveProductionEpisodeId(store as Parameters<typeof resolveProductionEpisodeId>[0]);
  } catch {
    return "";
  }
}

/**
 * 某型文档的 App 存盘原文(逐字,不 trim 不重排);非可写型/章身份为空=空串。
 * @param kind   环节 key(script|scriptPlan|storyboardTable)
 * @param episodeId 章身份(空串=不解析,防拿别章草稿冒充)
 */
export function resolveWorkflowNodeDocumentText(
  store: DocumentStoreSnapshot,
  kind: string,
  episodeId: string,
): string {
  if (!episodeId || !isWorkflowNodeDocumentKind(kind)) return "";
  // 1211 第五期 P6(独立评审必改 1):三型都不许跨章回落。章定位改成界面当前章优先之后,
  // 新章开工是常态——本章没有草稿而窗口里有前一章的(切章时并入),不关回落就会拿前一章的
  // 草稿预填,再点保存把它写进本章。
  if (kind === "script") {
    return latestAgentWork(store.agentWorkData, "scriptDraft", episodeId, { allowUnscopedFallback: false })
      || resolveScriptTextForEpisode(store as Parameters<typeof resolveScriptTextForEpisode>[0], episodeId);
  }
  if (kind === "scriptPlan") {
    const raw = latestAgentWork(store.agentWorkData, "directorPlan", episodeId, { allowUnscopedFallback: false });
    if (raw) return raw;
    const plan = store.scriptPlans.find((item) => item.episodeId === episodeId);
    return plan ? formatScriptPlanContext(plan) : "";
  }
  return latestAgentWork(store.agentWorkData, "storyboardTable", episodeId, { allowUnscopedFallback: false });
}
