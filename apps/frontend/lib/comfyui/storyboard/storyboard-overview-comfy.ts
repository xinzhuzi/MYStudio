// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

/**
 * 分镜缩略图命名契约(09-15 分镜域零实体裁定后的存留件):
 * 09-14 通用化(e2bbb78)退役了 MyShot 总览图生成器与逐镜/逐章工作流实体
 * ——分镜域零文件,环节载荷由画布侧对仓库通用模板(repo:0_分镜/)现注入。
 * 本文件只留引擎 input 缩略图命名契约:主帧/帧2 的文件名与上传源路径
 * (保鲜同步上传与 tiles 载荷共用,引擎镜节点按名渲染)。
 *
 * 1201 修复(分镜面板图片不是最新):主缩略图的「源」不再只认 mediaRef 是图——
 * 镜出了视频后 mediaRef 变成视频、最新定稿图只落 keyframes[0](I1 镜像规则),
 * 旧契约此时返回空名=视频镜主缩略从不上传,面板一直渲染引擎 input 里
 * 上一代图片镜留下的旧文件(首章 19 镜 S01–S11 停在 10-27)。
 */

import { effectiveKeyframes } from "@/lib/studio/keyframes";
import { shardContentStamp } from "@/lib/storage/studio-workflow-shards";
import type { StoryboardItem } from "@/types/studio";

export function shotPreviewNameForId(id: string): string {
  const safeId = id.replace(/[^A-Za-z0-9._-]+/g, "_");
  return `my-shot-${safeId}.jpg`;
}

/** 该镜主缩略图的源路径(上传源):图片镜=mediaRef;视频镜=关键帧首图(最新定稿图);
 *  两者都没有=空串(该镜尚无任何画面)。保鲜同步上传与磁贴载荷共用本函数取源。 */
export function shotPreviewSource(storyboard: StoryboardItem): string {
  if (storyboard.mediaRef?.kind === "image" && storyboard.mediaRef.path) return storyboard.mediaRef.path;
  const first = effectiveKeyframes(storyboard)[0];
  if (first?.mediaRef?.kind === "image" && first.mediaRef.path) return first.mediaRef.path;
  return "";
}

/** 该镜成图在引擎 input 目录的缩略图名(保鲜同步上传,扩展按名渲染;无图=空) */
export function shotPreviewName(storyboard: StoryboardItem): string {
  return shotPreviewSource(storyboard) ? shotPreviewNameForId(storyboard.id) : "";
}

/** 主缩略图内容版本戳(源路径+审定内容戳→8 位十六进制):同路径换图(重新过审
 *  =imageReview.contentSha256 变)戳也变。进保鲜指纹(触发重传)与磁贴载荷
 *  (引擎侧给 <img> 拼 &v=<戳>:缩略图是引擎 input 里的同名文件,不换 URL
 *  浏览器会继续拿缓存旧图);无图=空串。 */
export function shotPreviewVersion(storyboard: StoryboardItem): string {
  const source = shotPreviewSource(storyboard);
  if (!source) return "";
  return shardContentStamp(`${source}|${storyboard.imageReview?.contentSha256 ?? ""}`);
}

/** 第二关键帧缩略图名(09-14 用户裁定:每镜多张图都上屏——回接后每镜常 2 帧,
 * 引擎镜节点双图并排);帧2 缺图=空串(节点回落单图) */
export function shotPreview2Name(storyboard: StoryboardItem): string {
  const source2 = shotPreview2Source(storyboard);
  if (!source2) return "";
  return `${shotPreviewNameForId(storyboard.id).slice(0, -4)}-k2.jpg`;
}

/** 帧2 的原始媒体路径(上传源;无=空) */
export function shotPreview2Source(storyboard: StoryboardItem): string {
  const frames = effectiveKeyframes(storyboard).filter((frame) => frame.mediaRef?.path);
  return frames[1]?.mediaRef?.path ?? "";
}
