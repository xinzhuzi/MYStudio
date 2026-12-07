// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
"use client";

/**
 * 人审面板内嵌「视频待审」区(1201 候选门,design §7.1):
 * - 列表=本章 provider==="h3-comfyui" && state==="pending-review" 且
 *   meta.storyboardId 命中本面板镜的候选,按镜 index 升序;每行=S 号+机检徽标
 *   (过=绿「机检过」/不过=红「机检未过 N 项」/未检=灰「未检」)+「审片」按钮
 *   (开 ShotCandidateReviewDialog);
 * - 已审历史(meta.humanReview.status==="approved")折叠列后,行尾「回退为在役」
 *   按钮(onRestoreVideo——不要求重新人审,守卫在 store action);
 * - 驳回行(state==="rejected")显示 meta.humanReview.reasons[0];
 * - 无待审时徽标「视频待审 0」不占版面。
 * 唯一人审写入口=props 注入的 store action(reviewStoryboardVideo/restoreStoryboardVideo);
 * 本组件零直写 store。onAutoMachineCheck 缺省=runH3VideoCandidateMachineCheck
 * (弹窗自愈补检;测试桩注入)。宿主无视频能力(VisualContinuityReviewPanel
 * 的 videoCandidates prop 缺省)由面板层不挂本区——测试桩零波及。
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { runH3VideoCandidateMachineCheck } from "@/lib/comfyui/h3/h3-video-machine-check";
import type { StoryboardItem, VideoCandidate } from "@/types/studio";
import { ShotCandidateReviewDialog } from "./shot-compare-dialogs";

export type VideoReviewActionInput = Parameters<NonNullable<
  VideoPendingReviewSectionProps["onReviewVideo"]
>>[1];

export interface VideoPendingReviewSectionProps {
  storyboards: StoryboardItem[];
  videoCandidates: VideoCandidate[];
  projectId?: string;
  onReviewVideo?: (storyboardId: string, input: {
    candidateId: string;
    status: "approved" | "rejected";
    checklist: { offscreenNoTalkingMouth: boolean; peopleCountCorrect: boolean; handsNormal: boolean; propsCountCorrect: boolean; noFakeText: boolean; dialogueAligned: boolean };
    reasons: string[];
    evidencePath?: string;
  }) => Promise<void>;
  onRestoreVideo?: (storyboardId: string, candidateId: string) => Promise<void>;
  /** 机检补跑注入面(缺省=真身;测试桩)。 */
  onAutoMachineCheck?: (candidateId: string) => Promise<unknown>;
}

function machineBadge(candidate: VideoCandidate): { label: string; className: string } {
  const machineCheck = candidate.meta?.machineCheck as
    | { status?: string; issues?: string[] }
    | undefined;
  if (machineCheck?.status === "passed") return { label: "机检过", className: "text-success" };
  if (machineCheck?.status === "failed") {
    return { label: `机检未过 ${(machineCheck.issues ?? []).length} 项`, className: "text-destructive" };
  }
  return { label: "未检", className: "text-muted-foreground" };
}

export function VideoPendingReviewSection({
  storyboards,
  videoCandidates,
  projectId,
  onReviewVideo,
  onRestoreVideo,
  onAutoMachineCheck,
}: VideoPendingReviewSectionProps) {
  const [openCandidateId, setOpenCandidateId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const restoring = useRef<{ id: string } | null>(null);
  const chapterId = storyboards[0]?.episodeId;
  useLayoutEffect(() => {
    setOpenCandidateId(null);
    setRestoringId(null);
    return () => { restoring.current = null; };
  }, [projectId, chapterId]);
  const autoMachineCheck = onAutoMachineCheck
    ?? ((candidateId: string) => runH3VideoCandidateMachineCheck(candidateId));

  const { storyboardById, pendingRows, reviewedRows, rejectedRows } = useMemo(() => {
    const storyboardById = new Map(storyboards.map((item) => [item.id, item]));
    const inChapter = videoCandidates.filter((candidate) =>
      candidate.provider === "h3-comfyui"
      && typeof candidate.meta?.storyboardId === "string"
      && storyboardById.has(candidate.meta.storyboardId as string));
    const sortByShot = (left: VideoCandidate, right: VideoCandidate) => {
      const leftShot = storyboardById.get(left.meta?.storyboardId as string);
      const rightShot = storyboardById.get(right.meta?.storyboardId as string);
      return (leftShot?.index ?? 0) - (rightShot?.index ?? 0);
    };
    return {
      storyboardById,
      pendingRows: inChapter.filter((candidate) => candidate.state === "pending-review").sort(sortByShot),
      reviewedRows: inChapter.filter((candidate) => candidate.state === "ready").sort(sortByShot),
      rejectedRows: inChapter.filter((candidate) => candidate.state === "rejected").sort(sortByShot),
    };
  }, [storyboards, videoCandidates]);

  const shotLabel = (candidate: VideoCandidate) => {
    const storyboardId = candidate.meta?.storyboardId;
    const shot = typeof storyboardId === "string" ? storyboardById.get(storyboardId) : undefined;
    return `S${String(shot?.index ?? 0).padStart(2, "0")}`;
  };

  const openCandidate = [...pendingRows, ...reviewedRows, ...rejectedRows]
    .find((candidate) => candidate.id === openCandidateId) ?? null;
  const openStoryboard = openCandidate
    ? storyboards.find((item) => item.id === openCandidate.meta?.storyboardId)
    : undefined;

  return (
    <section aria-label="视频待审" className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-sm font-medium">
        视频待审
        <span className="text-muted-foreground" data-testid="video-pending-count">{pendingRows.length}</span>
      </div>
      {pendingRows.map((candidate) => {
        const badge = machineBadge(candidate);
        return (
          <div key={candidate.id} className="flex items-center gap-2 text-xs" data-video-pending-row={candidate.id}>
            <span>{shotLabel(candidate)}</span>
            <span className={badge.className} data-machine-badge={candidate.id}>{badge.label}</span>
            <Button
              size="sm"
              variant="outline"
              data-testid={`video-open-review-${candidate.id}`}
              onClick={() => setOpenCandidateId(candidate.id)}
            >
              审片
            </Button>
          </div>
        );
      })}
      {rejectedRows.map((candidate) => {
        const humanReview = candidate.meta?.humanReview as { reasons?: string[] } | undefined;
        const reason = humanReview?.reasons?.[0];
        return (
          <div key={candidate.id} className="flex items-center gap-2 text-xs text-muted-foreground" data-video-rejected-row={candidate.id}>
            <span>{shotLabel(candidate)}</span>
            <span>已驳回</span>
            {reason ? <span>原因:{reason}</span> : null}
          </div>
        );
      })}
      {reviewedRows.length > 0 ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">已审历史({reviewedRows.length})</summary>
          {reviewedRows.map((candidate) => (
            <div key={candidate.id} className="flex items-center gap-2 py-0.5" data-video-reviewed-row={candidate.id}>
              <span>{shotLabel(candidate)}</span>
              <span>已审</span>
              {onRestoreVideo ? (
                <Button
                  size="sm"
                  variant="outline"
                  data-testid={`video-restore-${candidate.id}`}
                  disabled={restoringId !== null}
                  onClick={async () => {
                    if (restoring.current) return;
                    const request = { id: candidate.id };
                    restoring.current = request;
                    setRestoringId(request.id);
                    try {
                      await onRestoreVideo(candidate.meta?.storyboardId as string, candidate.id);
                    } catch (error) {
                      if (restoring.current === request) toast.error(error instanceof Error ? error.message : "回退视频失败");
                    } finally {
                      if (restoring.current === request) {
                        restoring.current = null;
                        setRestoringId(null);
                      }
                    }
                  }}
                >
                  回退为在役
                </Button>
              ) : null}
            </div>
          ))}
        </details>
      ) : null}
      {openCandidate && openStoryboard ? (
        <ShotCandidateReviewDialog
          projectId={projectId}
          storyboard={openStoryboard}
          candidate={openCandidate}
          open
          onClose={() => setOpenCandidateId(null)}
          onReviewVideo={onReviewVideo}
          onRestoreVideo={onRestoreVideo}
          onAutoMachineCheck={autoMachineCheck}
        />
      ) : null}
    </section>
  );
}
