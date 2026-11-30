/**
 * 工作台↔章节翻译器·前向(P3):EditingProjectV1 → 工作台工程(ProjectData)。
 *
 * 口径承接 C17 探针(c17-translate-probe.mjs,④ 验证过的那条)并按 F3 补全:
 *  - us↔帧按 renderSettings.fps 换算(wb clip 的 start/duration/inOffset);
 *  - 轨序换轴:章节轨序=自下而上,工作台 tracks[0]=最上层 → 前向反转(回译再反转);
 *  - 保留卡闭集三张:video-clip(storyboardVideo/videoCandidate)、audio-clip(audio)、
 *    inkpress-caption(text,携带 volume/muted 保留名——字幕镜构建器写死 volume=0/muted=true,
 *    文字卡不吃但回译要字段级还原);bgm/sfx 轨的 audio 源同走 audio-clip;
 *  - 素材地址:source.path 经宿主素材白名单映射为 capability URL;映射缺失=fail-closed
 *    (绝不把未登记路径静默丢给页面,P0 铁律三);
 *  - storyboardImage/asset 源与 image/overlay/effect 轨:并入版没有承载卡 → fail-closed
 *    (逐件点名,绝不静默丢弃后照开——静图产线章开工作台会得到可读报错而非半开);
 *  - 变换映射:transform.opacity/scaleX/x/y → wb opacity/scale/x/y;scaleY/rotation 不可
 *    表达也不必表达——回译从基线逐字还原(F3),工作台对它们的改动会被闭集 diff 拒掉。
 *
 * 本件零外部依赖:页面、宿主、测试三方直引。
 */
import type { ChapterProject, WorkbenchMediaEntry, WorkbenchProject } from "./chapter-shapes";
import { WB_TRACK_PREFIX, forwardClipOfBase } from "./forward-clip";

export { WB_TRACK_PREFIX };

/** 章节轨 kind → 工作台轨名(界面按 tx() 词典翻译;键即回译判别依据) */
export const TRACK_KIND_TO_WB: Record<string, string> = {
  video: "镜头",
  voice: "配音",
  text: "字幕",
  bgm: "音乐",
  sfx: "音效",
};

export type ForwardResult =
  | { success: true; project: WorkbenchProject }
  | { success: false; message: string };

export function forwardProject(
  chapter: ChapterProject,
  mediaUrls: readonly WorkbenchMediaEntry[],
): ForwardResult {
  const fps = chapter.renderSettings.fps;
  if (!(fps > 0)) return { success: false, message: `章节工程 fps 无效: ${fps}` };
  const urlByPath = new Map(mediaUrls.map((entry) => [entry.path, entry.url]));
  const failures: string[] = [];
  const clipById = new Map(chapter.clips.map((clip) => [clip.id, clip]));

  const tracks: WorkbenchProject["tracks"] = [];
  // 轨序换轴:章节自下而上 → 工作台 tracks[0]=最上层
  for (const track of [...chapter.tracks].reverse()) {
    const kindName = TRACK_KIND_TO_WB[track.kind];
    if (!kindName) {
      if (track.clipIds.length > 0) {
        failures.push(`轨道「${track.name}」(${track.kind})持有 ${track.clipIds.length} 个片段,工作台无此轨型,不可译`);
      }
      continue;
    }
    const clips: WorkbenchProject["tracks"][number]["clips"] = [];
    for (const clipId of track.clipIds) {
      const clip = clipById.get(clipId);
      if (!clip) {
        failures.push(`轨道「${track.name}」引用了不存在的片段: ${clipId}`);
        continue;
      }
      const forwarded = forwardClipOfBase(clip, fps, (path) => urlByPath.get(path));
      if (forwarded.success) clips.push(forwarded.clip);
      else failures.push(forwarded.message);
    }
    tracks.push({ id: `${WB_TRACK_PREFIX}${track.id}`, name: kindName, clips });
  }

  if (failures.length > 0) {
    return {
      success: false,
      message: `本章工程有 ${failures.length} 处工作台承载不了的内容,不可译(未做任何半开):\n${failures.join("\n")}`,
    };
  }
  return {
    success: true,
    project: {
      name: chapter.name,
      fps,
      width: chapter.renderSettings.width,
      height: chapter.renderSettings.height,
      background: "#0e0e10",
      tracks,
    },
  };
}
