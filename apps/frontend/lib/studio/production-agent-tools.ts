import {
  auditDirectorPlanStructure,
  formatDirectorPlanAuditError,
  parseDirectorPlan,
  summarizeDirectorPlanAudit,
  type DirectorPlanAuditSummary,
} from "@/lib/studio/director-plan";
import type { AgentWorkKey, ScriptPlan, StudioSourceIdentity } from "@/types/studio";
import type { NarrativeReadiness } from "./daojie-narrative-fidelity";

export type ProductionAgentDeploymentKey =
  | "productionAgent:decisionAgent"
  | "productionAgent:supervisionAgent"
  | "productionAgent:deriveAssetsAgent"
  | "productionAgent:generateAssetsAgent"
  | "productionAgent:directorPlanAgent"
  | "productionAgent:storyboardGenAgent"
  | "productionAgent:storyboardPanelAgent"
  | "productionAgent:storyboardTableAgent";

export interface ProductionAgentDeploymentMapping {
  key: ProductionAgentDeploymentKey;
  status: "connected" | "unsupported";
  stage?: AgentWorkKey;
  callSite?: string;
  reason?: string;
}

export const PRODUCTION_AGENT_DEPLOYMENT_MAPPINGS: ProductionAgentDeploymentMapping[] = [
  {
    key: "productionAgent:decisionAgent",
    status: "unsupported",
    reason: "Targeted decision loop is planned under the typed tool registry; no direct production call site yet.",
  },
  {
    key: "productionAgent:supervisionAgent",
    status: "connected",
    stage: "supervisionReport",
    callSite: "production-agent-tools.reviewDirectorPlan",
  },
  {
    key: "productionAgent:deriveAssetsAgent",
    status: "unsupported",
    reason: "Derived asset execution remains a direct store/workflow action until media taskization.",
  },
  {
    key: "productionAgent:generateAssetsAgent",
    status: "unsupported",
    reason: "Asset image generation will be moved into the run kernel during media taskization.",
  },
  {
    key: "productionAgent:directorPlanAgent",
    status: "connected",
    stage: "directorPlan",
    callSite: "useProductionPlanningActions.handleDirectorPlan",
  },
  {
    key: "productionAgent:storyboardGenAgent",
    status: "unsupported",
    reason: "Storyboard image generation is still handled by image workflow actions.",
  },
  {
    key: "productionAgent:storyboardPanelAgent",
    status: "unsupported",
    reason: "Storyboard panel writes are currently derived from parsed storyboard table rows.",
  },
  {
    key: "productionAgent:storyboardTableAgent",
    status: "connected",
    stage: "storyboardTable",
    callSite: "useProductionPlanningActions.handleStoryboardTable",
  },
];

export interface DirectorPlanReviewResult {
  approved: boolean;
  audit: DirectorPlanAuditSummary;
  issues: string[];
  error?: string;
}

export interface DirectorPlanWriteResult {
  approved: boolean;
  workId?: string;
  plan?: ScriptPlan;
  warnings: string[];
  audit: DirectorPlanAuditSummary;
  issues: string[];
  error?: string;
}

export interface ProductionAgentToolRegistry {
  reviewDirectorPlan: (input: { text: string }) => DirectorPlanReviewResult;
  writeDirectorPlan: (input: {
    text: string;
    episodeId: string;
    identity?: StudioSourceIdentity;
      saveAgentWorkData: (key: AgentWorkKey, data: string, episodeId?: string, identity?: StudioSourceIdentity) => string;
    saveScriptPlan: (plan: ScriptPlan) => void;
  }) => DirectorPlanWriteResult;
}

/**
 * 工具写回要用的现势上下文,由调用方在创建注册表时注入(必填)。工具在写入那一刻自己现取,
 * 不信调用方手里带来的任何结论。
 */
export interface ProductionAgentToolContext {
  /** 本章最新剧本稿的保真判定(任务 10-27-daojie-narrative-fidelity L2,设计稿第 5 节)。 */
  narrativeGate: (episodeId: string) => NarrativeReadiness;
}

export function createProductionAgentToolRegistry(context: ProductionAgentToolContext): ProductionAgentToolRegistry {
  return {
    reviewDirectorPlan: ({ text }) => reviewDirectorPlan(text),
    writeDirectorPlan: ({ text, episodeId, identity, saveAgentWorkData, saveScriptPlan }) => {
      const review = reviewDirectorPlan(text);
      if (!review.approved) {
        return {
          approved: false,
          warnings: [],
          audit: review.audit,
          issues: review.issues,
          error: review.error,
        };
      }
      // 保真门:导演规划是正式下游,本章最新剧本稿带着保真元信息而没就绪就不写
      const narrative = context.narrativeGate(episodeId);
      if (narrative.state === "blocked") {
        return {
          approved: false,
          warnings: [],
          audit: review.audit,
          issues: [],
          error: narrative.reason,
        };
      }

      const { plan, warnings } = parseDirectorPlan(text, episodeId, identity);
      const workId = saveAgentWorkData("directorPlan", text, episodeId, identity);
      saveScriptPlan(plan);
      return {
        approved: true,
        workId,
        plan,
        warnings,
        audit: review.audit,
        issues: [],
      };
    },
  };
}

function reviewDirectorPlan(text: string): DirectorPlanReviewResult {
  const audit = auditDirectorPlanStructure(text);
  const summary = summarizeDirectorPlanAudit(audit);
  if (!audit.passed) {
    return {
      approved: false,
      audit: summary,
      issues: audit.issues,
      error: formatDirectorPlanAuditError(audit),
    };
  }
  return {
    approved: true,
    audit: summary,
    issues: [],
  };
}
