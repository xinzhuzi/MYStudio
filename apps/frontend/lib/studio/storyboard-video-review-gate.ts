// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.

/**
 * 分镜视频人审硬门(1201 候选门):在役视频必须有人审记录且与在役文件对得上,
 * 章成片/章验收才放行;无记录=存量已审(U-B3/AC6,零迁移);无在役视频不属本门
 * (仅有待审候选的镜不阻塞,AC8)。机检(帧数/音轨/可解码)不含台词(R9),
 * 不在本门判据内。
 *
 * 本库是章成片(chapter-auto-video)与章验收(chapter-pipeline)共用的单一判据
 * 真源;库保持纯函数(结构判定),不做在役视频字节重算(视频百 MB 级,已知边界
 * design §8;同路径覆写由「提升前哈希重核」链路把守)。唯一写入口=
 * store action reviewStoryboardVideo/restoreStoryboardVideo。
 *
 * 判据顺序(design §5):
 *   1. mediaRef.kind !== "video" || !path → [](无在役,含「仅有待审候选」镜)
 *   2. videoReview 缺 → [](存量视为已审,R6/AC6)
 *   3. videoReview.videoPath !== mediaRef.path → 拦(在役文件与记录不符=在役被换=未审;
 *      对 bindStoryboardMedia 等旁路写手与漏调入口的兜底检测面)
 *   4. !isValidSha256Hex(contentSha256) → 拦(记录缺指纹,须重新人审)
 *   5. 放行
 */
import type { StoryboardItem, VideoHumanChecklist } from "@/types/studio-storyboard-types";
import { isValidSha256Hex } from "./image-content-hash";
import { shotDialogueChannels } from "@/lib/comfyui/h3/h3-shot-prompt";

/** 门禁结构判定(同步):非空 issues=拦。无在役视频镜不属本门(返回空)。 */
export function storyboardVideoReviewIssues(
  storyboard: Pick<StoryboardItem, "id" | "index" | "mediaRef" | "videoReview">,
): string[] {
  const media = storyboard.mediaRef;
  // 1. 无在役视频:不属本门(含「仅有待审候选无在役」的镜——AC8 不阻塞)
  if (media?.kind !== "video" || !media.path?.trim()) return [];
  // 2. 无记录=存量已审(U-B3/AC6,零迁移)
  const review = storyboard.videoReview;
  if (!review) return [];
  const shotLabel = `S${String(storyboard.index).padStart(2, "0")}`;
  // 3. 在役文件与记录不符=在役被换=未审
  if (review.videoPath !== media.path) {
    return [
      `镜头 ${shotLabel}(${storyboard.id}) 的在役视频与人审记录不符(在役文件已被换)——在役视频未通过人审,须重新审片`,
    ];
  }
  // 4. 记录缺指纹:须重新人审
  if (!isValidSha256Hex(review.contentSha256)) {
    return [`镜头 ${shotLabel}(${storyboard.id}) 的在役视频人审记录缺少内容指纹——在役视频未通过人审,须重新审片`];
  }
  // 5. 放行
  return [];
}

/** 章级断言(Remotion prepareChapterMedia 用):任一在役视频未过人审即抛,
 *  报错列出全部未审镜的 S 编号;全章节无豁免。 */
export function assertStoryboardVideosHumanReviewed(
  storyboards: Pick<StoryboardItem, "id" | "index" | "mediaRef" | "videoReview">[],
): void {
  const blocked = storyboards
    .filter((storyboard) => storyboardVideoReviewIssues(storyboard).length > 0)
    .map((storyboard) => `S${String(storyboard.index).padStart(2, "0")}(${storyboard.id})`);
  if (blocked.length > 0) {
    throw new Error(
      `本章有 ${blocked.length} 镜在役视频未通过人审,禁止出片(全章节硬门):${blocked.join("、")}` +
        "——请在工作台「视频人审」区逐镜审片通过后再出片",
    );
  }
}

/** 人审清单适用项:画外镜(shotDialogueChannels(lines).on===0,张嘴行计数
 *  单一判定源同 A)返回六键全量;张嘴镜排除「画外镜无人张嘴」(本项不适用)。 */
export function videoChecklistRequiredKeys(lines?: string): Array<keyof VideoHumanChecklist> {
  const allKeys: Array<keyof VideoHumanChecklist> = [
    "offscreenNoTalkingMouth",
    "peopleCountCorrect",
    "handsNormal",
    "propsCountCorrect",
    "noFakeText",
    "dialogueAligned",
  ];
  if (shotDialogueChannels(lines).on === 0) return allKeys;
  return allKeys.filter((key) => key !== "offscreenNoTalkingMouth");
}
