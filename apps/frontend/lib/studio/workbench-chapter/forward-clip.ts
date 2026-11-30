/**
 * 工作台↔章节翻译器·单片段前向(P3):基线片段 → 工作台片段。
 * forward.ts(整工程)与 backward.ts(闭集 diff 用)共用同一份片段映射,
 * 保证「回译比对用的前向」与「打开用的前向」永不漂移。零外部依赖。
 */
import type { ChapterClip } from "./chapter-shapes";
import type { WorkbenchClip } from "./chapter-shapes";

export const WB_CLIP_PREFIX = "wbc_";
export const WB_TRACK_PREFIX = "wbt_";

export type ForwardClipResult =
  | { success: true; clip: WorkbenchClip }
  | { success: false; message: string };

/**
 * 基线片段 → 工作台片段。resolveMedia 把章节素材绝对路径解析为白名单 capability
 * URL;返回 undefined = 未登记(由调用方决定整程失败还是逐条拒绝)。
 * 详见 forward.ts 头注(轨序换轴/保留名/闭集口径)。
 */
export function forwardClipOfBase(
  clip: ChapterClip,
  fps: number,
  resolveMedia: (path: string) => string | undefined,
): ForwardClipResult {
  const usToFrame = (us: number) => Math.round((us * fps) / 1e6);
  const base = {
    id: `${WB_CLIP_PREFIX}${clip.id}`,
    start: usToFrame(clip.startUs),
    duration: Math.max(1, usToFrame(clip.durationUs)),
    inOffset: usToFrame(clip.trimStartUs),
    speed: clip.speed,
    opacity: clip.transform?.opacity ?? 1,
    scale: clip.transform?.scaleX ?? 1,
    x: clip.transform?.x ?? 0,
    y: clip.transform?.y ?? 0,
    label: clip.name,
  };
  if (clip.source.kind === "storyboardVideo" || clip.source.kind === "videoCandidate") {
    const file = resolveMedia(clip.source.path ?? "");
    if (file === undefined) {
      return { success: false, message: `片段「${clip.name}」(${clip.id})的素材不在本章白名单内: ${clip.source.path || "(空路径)"}` };
    }
    return {
      success: true,
      clip: { ...base, cardId: "video-clip", props: { file, muted: clip.muted, volume: clip.volume, fit: "cover" } },
    };
  }
  if (clip.source.kind === "audio") {
    const file = resolveMedia(clip.source.path ?? "");
    if (file === undefined) {
      return { success: false, message: `片段「${clip.name}」(${clip.id})的素材不在本章白名单内: ${clip.source.path || "(空路径)"}` };
    }
    // 音频卡没有静音控件:muted 不进工作台,回译从基线逐字还原
    return { success: true, clip: { ...base, cardId: "audio-clip", props: { file, volume: clip.volume } } };
  }
  if (clip.source.kind === "text") {
    // 字幕镜构建器按 kind 写死 volume=0/muted=true;携带保留名使回译字段级无损
    return {
      success: true,
      clip: { ...base, cardId: "inkpress-caption", props: { text: clip.source.text ?? "", volume: clip.volume, muted: clip.muted } },
    };
  }
  return { success: false, message: `片段「${clip.name}」(${clip.id})的来源类型 ${clip.source.kind} 不在工作台保留卡闭集内,不可译` };
}
