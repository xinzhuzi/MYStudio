import {
  evaluateNarrativeReadiness,
  type NarrativeReadiness,
} from "@/lib/studio/daojie-narrative-fidelity";
import { latestAgentWorkEntry } from "@/lib/studio/workflow-helpers";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { narrativeContextOf, readNarrativeSource } from "@/stores/studio/agent-work-slice";

/**
 * 下游正式动作共用的保真门(任务 10-27-daojie-narrative-fidelity,设计稿第 5 节)。
 *
 * 导演规划、分镜表与手工节点保存都是正式下游:发起前对「本章最新剧本稿」判一次,不就绪就阻断,
 * 不回落到更旧的稿或原文;发起之后每个异步边界各重判一次,与发起时那一份比,变了就不写回。
 * 判定规则只在 daojie-narrative-fidelity,这里只负责取数与比对。项目号取活动项目,与盖戳时同源;
 * 稿按 updatedAt 单源选择器取,与写回版本串、下游取用的剧本正文是同一口径。
 */
export function narrativeGate(episodeId: string): NarrativeReadiness {
  const store = useStudioStore.getState();
  return evaluateNarrativeReadiness(
    narrativeContextOf(
      readNarrativeSource(store, useProjectStore.getState().activeProjectId ?? ""),
      episodeId,
    ),
    latestAgentWorkEntry(store.agentWorkData, "scriptDraft", episodeId),
  );
}

/**
 * 异步漂移核对:在门已过之后创建,之后每个异步边界调一次,每次都现判。
 * 最新稿变成不就绪一律拦(历史稿发起的动作也拦);发起时是带元信息的稿,门指纹或当前章变了也拦。
 * 历史稿发起的动作不比指纹,保持原有行为。
 */
export function createNarrativeGateWatch(episodeId: string) {
  const start = narrativeGate(episodeId);
  const chapterAtStart = useStudioStore.getState().activeChapterId;
  return () => {
    const fresh = narrativeGate(episodeId);
    if (fresh.state === "blocked") {
      throw new Error(`剧本稿的保真状态已变化，本次产出未写回：${fresh.reason}`);
    }
    if (
      start.state !== "legacy" &&
      (fresh.gateFingerprint !== start.gateFingerprint ||
        useStudioStore.getState().activeChapterId !== chapterAtStart)
    ) {
      throw new Error("生成期间章节、原文或剧本稿已变化，本次产出未写回");
    }
  };
}
