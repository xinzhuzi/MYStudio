/**
 * 分镜表增量保存的差异键件(缺陷 12-03-storyboard-table-save-clobber,design §3.3–§3.5)。
 *
 * 保存管线先拿旧表与新表各算一遍镜(基线镜 / 新镜),再在这里按「键」比对:
 * 没差异的行镜一字不动,有差异的行只把差异键叠到盘上镜上。纯函数,只依赖类型
 * 与 stableRunFingerprint;落镜(store action 的增量分支)与保存计划件都读它。
 */
import type { StoryboardItem } from "@/types/studio";
import { stableRunFingerprint } from "./workflow-helpers";

/** 分镜表保存:有产出的镜被改后统一的过期原因(design §3.6;整章重落路径照旧传原串)。 */
export const STORYBOARD_TABLE_SAVE_STALE_REASON = "分镜表已修改，需重新生成并审核";

/**
 * 补丁恒不取的四个受保护键(design §3.5 规定 2):continuityState 与
 * orderedReferenceManifest 由规定 3 按文本层指纹决定是否清空,assetBindings 由
 * 规定 4 按阵容是否变化决定是否清空,supersededContinuity(沿用现有画面的底档,
 * 1224)只由规定 3 那一步留——都不许跟着差异键原样写回。
 */
const STORYBOARD_ITEM_PROTECTED_KEYS: ReadonlySet<string> = new Set([
  "continuityState",
  "orderedReferenceManifest",
  "assetBindings",
  "supersededContinuity",
]);

function ownValue(item: Partial<StoryboardItem>, key: string): unknown {
  return (item as Record<string, unknown>)[key];
}

/** 与 mergeStoryboardReplacement 的 hasOutput 同口径:四个产出字段任一为真。 */
export function storyboardHasOutput(
  item: Pick<StoryboardItem, "mediaRef" | "audioRef" | "imageWorkflowId" | "imageWorkflowNodeId">,
): boolean {
  return Boolean(item.mediaRef || item.audioRef || item.imageWorkflowId || item.imageWorkflowNodeId);
}

/**
 * 两镜的差异键:自有键的并集里,稳定序列化之后不相等的键,字母序。
 * 一边有一边没有也算差异(例:「场景」格清空后行→镜产物没有 sceneName 键)。
 */
export function storyboardItemDiffKeys(
  baseline: Partial<StoryboardItem>,
  next: Partial<StoryboardItem>,
): string[] {
  const keys = new Set([...Object.keys(baseline), ...Object.keys(next)]);
  return [...keys]
    .filter((key) => stableRunFingerprint(ownValue(baseline, key)) !== stableRunFingerprint(ownValue(next, key)))
    .sort();
}

/**
 * 只取点名的键。点名的键在镜上不存在时,补丁里这个键照样写上、值记 undefined——
 * 不写就清不掉盘上镜上的旧值(design §3.5 规定 2、§6 R1)。
 */
export function pickStoryboardItemPatch(
  item: Partial<StoryboardItem>,
  keys: readonly string[],
): Partial<StoryboardItem> {
  const patch: Record<string, unknown> = {};
  for (const key of keys) {
    if (STORYBOARD_ITEM_PROTECTED_KEYS.has(key)) continue;
    patch[key] = ownValue(item, key);
  }
  return patch as Partial<StoryboardItem>;
}
