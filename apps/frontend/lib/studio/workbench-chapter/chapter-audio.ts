/**
 * 工作台↔章节翻译器·章共享音频映射(缺口 A,1201):章 manifest 的 sharedAudioBindings
 * → 工作台上下文的 chapterAudio 条目。
 *
 * 为什么要映射:buildWorkbenchMediaWhitelist(宿主 main-workbench-chapter.ts)按
 * binding.src(素材绝对路径——进白名单后由媒体会话登记 capability URL)与 binding.label
 * (素材面板展示名)取值;manifest 的 raw binding 只有 source.relativePath,没有这两个字段,
 * 原样塞进去白名单一条也收不到(此前 refreshWorkbenchChapterAudio 零调用、chapterAudio 恒空,
 * chapter-001 manifest 的 5 条 BGM 从未进过工作台)。
 *
 * fail-soft:非数组/缺字段/路径不安全/宿主解析抛错 → 该条跳过,不抛、不整批作废
 * (缺 manifest 由调用方给 [])。零外部依赖;路径解析经注入(宿主用 node:path +
 * 含根校验),本件不碰文件系统。
 */
import type { ChapterAudioEntry } from "./chapter-shapes";

export type { ChapterAudioEntry };

/** 相对路径判据:与 validateRemotionChapterManifestV2 的 relativePath 同口径(项目内规范化相对路径) */
function isSafeRelativePath(value: string): boolean {
  return value.length > 0
    && !value.startsWith("/")
    && !value.includes("\\")
    && !value.includes("\0")
    && !/^[a-z][a-z0-9+.-]*:/i.test(value)
    && !/%(?:2e|2f|5c)/i.test(value)
    && value.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const finiteNumber = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

/** 章级共享音频角色的展示名前缀(未知角色照原样带出,不丢条目) */
const ROLE_LABEL: Record<string, string> = { bgm: "背景音乐", ambience: "环境声" };

export interface ChapterAudioResolveOptions {
  /** 项目内相对路径 → 素材绝对路径;返回空串或抛错=该条不可用(跳过) */
  resolveSource: (relativePath: string) => string;
}

/**
 * manifest.sharedAudioBindings(结构校验后的值,或任何 unknown)→ chapterAudio 条目,保持原顺序。
 * 条目的 src/label 是 buildWorkbenchMediaWhitelist 的读口;其余字段与原条目(binding)
 * 原样带出,供页面只读展示。同一文件绑多段时保留多条(白名单按路径去重是白名单的事)。
 */
export function mapChapterAudioBindings(
  bindings: unknown,
  options: ChapterAudioResolveOptions,
): ChapterAudioEntry[] {
  if (!Array.isArray(bindings)) return [];
  const entries: ChapterAudioEntry[] = [];
  const countByRole = new Map<string, number>();
  for (const item of bindings) {
    if (!isRecord(item)) continue;
    const source = item.source;
    const relativePath = isRecord(source) && typeof source.relativePath === "string" ? source.relativePath : "";
    if (!isSafeRelativePath(relativePath)) continue;
    let src = "";
    try {
      src = options.resolveSource(relativePath);
    } catch {
      src = ""; // 宿主含根校验逃逸等:该条跳过,不拖垮整批
    }
    if (typeof src !== "string" || !src) continue;
    const role = typeof item.role === "string" && item.role ? item.role : "audio";
    const index = (countByRole.get(role) ?? 0) + 1;
    countByRole.set(role, index);
    entries.push({
      src,
      label: `${ROLE_LABEL[role] ?? role} ${index}`,
      kind: "audio",
      role,
      bindingId: typeof item.bindingId === "string" ? item.bindingId : "",
      chapterStartUs: finiteNumber(item.chapterStartUs, 0),
      durationUs: finiteNumber(item.durationUs, 0),
      volume: finiteNumber(item.volume, 1),
      binding: item,
    });
  }
  return entries;
}
