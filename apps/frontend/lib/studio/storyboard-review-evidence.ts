/**
 * 分镜视觉连续性人工审核面板取「证据路径」的小函数(任务 12-24-review-panel-
 * multiframe-evidence):面板件已到尺寸门封顶线,按帧提交的新逻辑放这里,原先
 * 面板内的两个取路径函数原样挪入。纯函数,不碰 store。
 *
 * 提交用 storyboardReviewEvidencePaths(一镜多帧逐帧交齐);展示用
 * firstStoryboardEvidencePath(只取首条,画面/预览/缺证提示的行为不变)。
 */
import type { StoryboardItem } from "@/types/studio";
import { storyboardImageSource } from "./storyboard-image-review-gate";
import { expectedVisualReviewEvidencePaths, visualReviewInputFingerprint } from "./visual-continuity";

export function hasCurrentVisualReview(storyboard: StoryboardItem) {
  const review = storyboard.visualReview;
  return Boolean(review && review.inputFingerprint === visualReviewInputFingerprint(storyboard));
}

/** 展示用单路径:当前审核记录的首条 → 分镜图源 → mediaRef.path,取到第一条非空的。 */
export function firstStoryboardEvidencePath(storyboard?: StoryboardItem) {
  const review = storyboard?.visualReview;
  const reviewPath = storyboard && review && hasCurrentVisualReview(storyboard)
    ? review.evidencePaths[0]?.trim()
    : undefined;
  return reviewPath || (storyboard?.mediaRef && storyboardImageSource(storyboard)) || storyboard?.mediaRef?.path?.trim();
}

/** 面板提交用的证据路径:当前审核记录(指纹是当前的)里的全部证据路径优先;借不到
 *  就交该镜应交的清单(与库校验同一个函数)。去掉首尾空白,交出去的和库里记账的一个口径。 */
export function storyboardReviewEvidencePaths(storyboard: StoryboardItem): string[] {
  const review = storyboard.visualReview;
  const recorded = review && hasCurrentVisualReview(storyboard)
    ? review.evidencePaths.map((path) => path.trim()).filter(Boolean)
    : [];
  return recorded.length > 0
    ? recorded
    : expectedVisualReviewEvidencePaths(storyboard).map((path) => path.trim()).filter(Boolean);
}
