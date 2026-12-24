// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";
/**
 * 分镜视觉连续性人工审核面板的「已提交审核证据」小节(1224 从
 * VisualContinuityReviewPanel.tsx 原样挪出:面板件已到尺寸门封顶线,给
 * 「沿用现有画面」腾位置;代码逐字不变)。
 */
import { Badge } from "@/components/ui/badge";
import type { StoryboardItem } from "@/types/studio";

export function ReviewEvidenceSummary({
  review,
}: {
  review?: StoryboardItem["visualReview"];
}) {
  if (!review) {
    return (
      <section aria-label="当前镜审核证据" className="rounded-lg border border-border/50 bg-panel-elevated/70 px-2.5 py-2 text-[10px] text-muted-foreground">
        当前镜尚未提交审核记录。
      </section>
    );
  }
  // 1129:盘上旧审核记录没有后加的 checks/evidencePaths 数组——逐数组缺省,不再整页白
  const checks: Array<{ label: string; passed: boolean }> = [
    ...(review.characterChecks ?? []).map((check) => ({ label: `角色 ${check.characterId}`, ...check })),
    ...(review.sceneChecks ?? []).map((check) => ({ label: `场景 ${check.sceneVersionId}`, ...check })),
    ...(review.propChecks ?? []).map((check) => ({ label: `道具 ${check.assetId}`, ...check })),
    ...(review.transitionChecks ?? []).map((check) => ({ label: `转场 ${check.previousStoryboardId ?? "上一镜"}`, ...check })),
    { label: "文字与水印", ...review.textWatermarkCheck },
  ];
  const evidencePaths = (review.evidencePaths ?? []).map((path) => path.trim()).filter(Boolean);
  const passedChecks = checks.filter((check) => check.passed).length;
  const reviewedAt = review.reviewedAt && Number.isFinite(review.reviewedAt)
    ? new Date(review.reviewedAt).toLocaleString("zh-CN")
    : "未记录";
  return (
    <section aria-label="当前镜审核证据" className="rounded-lg border border-border/50 bg-panel-elevated/70 px-2.5 py-2 text-[10px] text-muted-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-foreground/80">已提交审核证据</span>
        <Badge variant="outline" className={review.reviewer === "human"
          ? "border-success/50 bg-success/40 text-success/80"
          : "border-border bg-muted/60 text-muted-foreground"}>
          {review.reviewer === "human"
            ? "人工审核"
            : review.reviewer === "vlm"
              ? review.status === "rejected" ? "VLM 预审不通过" : "VLM 预审通过"
              : "自动记录"}
        </Badge>
      </div>
      <div className="mt-1 grid gap-1 sm:grid-cols-2">
        <span>状态：{review.status}</span>
        <span>审核时间：{reviewedAt}</span>
        <span>逐项检查：{passedChecks} / {checks.length} 通过</span>
        <span>画面证据：{evidencePaths.length} 个</span>
      </div>
      {evidencePaths.length ? (
        <ul className="mt-1 space-y-0.5" aria-label="当前镜画面证据路径">
          {evidencePaths.map((path) => (
            <li key={path} className="truncate font-mono text-[9px] text-muted-foreground" title={path}>{path}</li>
          ))}
        </ul>
      ) : null}
      <ul className="mt-1 space-y-0.5" aria-label="当前镜逐项审核检查">
        {checks.map((check) => (
          <li key={check.label} className={check.passed ? "text-success" : "text-destructive"}>
            {check.passed ? "通过" : "未通过"} · {check.label}
          </li>
        ))}
      </ul>
    </section>
  );
}
