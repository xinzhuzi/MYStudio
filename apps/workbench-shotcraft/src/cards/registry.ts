// 本件并入漫影工作室时已修改(来源、许可证与改动清单见包根 ATTRIBUTION-workbench.md)。
import type { CardDef } from "./types";
import { captionStripCard } from "./inkpress/caption-strip";
import { audioClipCard, videoClipCard } from "./media-cards";

/** 卡片注册表（同 id 先到先得）——**保留卡闭集**。
 *  并入版只承载章节工程翻译得出的三类片段：镜头 video-clip、配音/音乐 audio-clip、
 *  字幕 inkpress-caption。闭集由契约测试钉死（节点包 web/workbench-build.test.mjs A 段）：
 *  要增删卡，先改翻译器，再改这里与契约。 */
const ALL: CardDef[] = [
  captionStripCard,
  videoClipCard,
  audioClipCard,
];

const seen = new Set<string>();
export const CARD_LIST: CardDef[] = ALL.filter((c) => {
  if (seen.has(c.id)) return false;
  seen.add(c.id);
  return true;
});

/** 无原型对象:闭集外的名字(含 "constructor" / "toString" 这类继承属性)一律查不到卡 */
export const CARDS: Record<string, CardDef> = Object.assign(
  Object.create(null) as Record<string, CardDef>,
  Object.fromEntries(CARD_LIST.map((c) => [c.id, c])),
);
