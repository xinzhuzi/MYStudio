import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  evaluateNarrativeReadiness,
  type NarrativeChangeItem,
  type NarrativeReadiness,
} from "@/lib/studio/daojie-narrative-fidelity";
import { latestAgentWorkEntry } from "@/lib/studio/workflow-helpers";
import { useProjectStore } from "@/stores/project/project-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { narrativeContextOf, readNarrativeSource } from "@/stores/studio/agent-work-slice";

/**
 * 剧本稿保真裁定区(任务 10-27-daojie-narrative-fidelity L2,设计稿第 4、5 节)。挂在剧本「审核」页:
 * 本章最新剧本稿带了保真元信息时,列出每条重要删改,接受与拒绝各是一次显式点击,不做批量,不自动选中。
 * 状态与动作都从 store 现取,不经页面属性转;门指纹取点击那一刻界面上看到的这份,稿或原文在点击前变过,
 * 动作会拒绝,这里把理由显示出来。判定规则只在 daojie-narrative-fidelity,这里只展示。
 */
const DISPOSITION_LABEL: Record<NarrativeChangeItem["disposition"], string> = {
  omitted: "遗漏",
  deferred: "后置",
  "knowledge-attribution-changed": "知情归属变化",
};
const STATUS_LABEL: Record<NarrativeChangeItem["status"], string> = {
  pending: "待裁定",
  accepted: "已接受",
  rejected: "已拒绝",
};

export function NarrativeFidelityReview(props: { episodeId: string }) {
  const agentWorkData = useStudioStore((state) => state.agentWorkData);
  const novelChapters = useStudioStore((state) => state.novelChapters);
  const activeChapterId = useStudioStore((state) => state.activeChapterId);
  // 切章装载期间与同页的生成、审核、可编辑一样禁用:装载窗口里不产生裁定
  const chapterSwitchLoading = useStudioStore(
    (state) => state.chapterSwitchLoading,
  );
  const directorManualId = useStudioStore(
    (state) => state.workflowConfig.directorManualId,
  );
  const decideNarrativeChange = useStudioStore(
    (state) => state.decideNarrativeChange,
  );
  const activeProjectId = useProjectStore((state) => state.activeProjectId);
  // 拒绝理由按 (稿, 条目) 记账:点击与重渲之间 store 变了时,新门指纹与点击那一刻不同,
  // 但那次点击确实被拒,理由仍要看得见;裁成了(成功动作)或又点了一次,旧理由才消。
  const [refusal, setRefusal] = useState<{
    draftId: string;
    itemId: string;
    reason: string;
  } | null>(null);

  const draft = useMemo(
    () => latestAgentWorkEntry(agentWorkData, "scriptDraft", props.episodeId),
    [agentWorkData, props.episodeId],
  );
  const readiness = useMemo<NarrativeReadiness | null>(() => {
    if (!draft) return null;
    const source = readNarrativeSource(
      { workflowConfig: { directorManualId }, novelChapters, activeChapterId },
      activeProjectId ?? "",
    );
    return evaluateNarrativeReadiness(
      narrativeContextOf(source, props.episodeId),
      draft,
    );
  }, [draft, directorManualId, novelChapters, activeChapterId, activeProjectId, props.episodeId]);
  const draftId = draft?.id;
  // 没有稿,或是不带保真元信息的历史稿、非目标稿:没有可裁的东西,不占位;缺 id 的历史行动作找不到,同理。
  // 已就绪且一条重要删改都没有的稿也不占位:没有要裁的,也没有裁过的可看。
  if (
    !draft ||
    !draftId ||
    !readiness ||
    readiness.state === "legacy" ||
    (readiness.state === "ready" && readiness.items.length === 0)
  )
    return null;

  const decide = (
    item: NarrativeChangeItem,
    decision: "accepted" | "rejected",
  ) => {
    const outcome = decideNarrativeChange(
      draftId,
      readiness.gateFingerprint,
      item.itemId,
      decision,
    );
    setRefusal(
      outcome.ok
        ? null
        : { draftId, itemId: item.itemId, reason: outcome.reason },
    );
  };
  // 稿换了(条目不同)或那条裁定了,旧理由不再是这次的——只认这一刻还待裁的那条
  const refused =
    refusal !== null && refusal.draftId === draftId && readiness.items.some(
      (item) => item.itemId === refusal.itemId && item.status === "pending",
    )
      ? refusal.reason
      : null;

  return (
    <section
      data-testid="narrative-fidelity-review"
      aria-label="保真裁定"
      className="shrink-0 rounded-md border border-border/60 bg-muted/20 px-3 py-2 text-xs leading-5 text-muted-foreground"
    >
      <p className="select-none">
        {readiness.state === "ready" ? "保真就绪" : readiness.reason}
      </p>
      {readiness.items.length ? (
        <ul className="mt-1 space-y-1">
          {readiness.items.map((item) => (
            <li
              key={item.itemId}
              data-testid="narrative-fidelity-item"
              className="flex flex-wrap items-center gap-x-2"
            >
              <span className="text-foreground/85">
                {DISPOSITION_LABEL[item.disposition]}
              </span>
              <span>{`「${item.sourceExcerpt}」`}</span>
              <span>{item.reason}</span>
              <span>
                {item.outputExcerpts.length
                  ? `承载：${item.outputExcerpts.join(" / ")}`
                  : "无承载"}
              </span>
              <span>{STATUS_LABEL[item.status]}</span>
              <Button
                size="sm"
                variant="secondary"
                aria-label={`接受：${item.sourceExcerpt}`}
                disabled={chapterSwitchLoading}
                onClick={() => decide(item, "accepted")}
              >
                接受
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`拒绝：${item.sourceExcerpt}`}
                disabled={chapterSwitchLoading}
                onClick={() => decide(item, "rejected")}
              >
                拒绝
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {refused ? (
        <p role="alert" className="mt-1 text-destructive">
          {refused}
        </p>
      ) : null}
    </section>
  );
}
