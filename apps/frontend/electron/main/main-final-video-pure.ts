// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 预看成片·版本清单纯函数(1201 第三期 R8/T4;主会话 1202 当场裁定)。
 *
 * 裁定口径逐条落在这(件内零 I/O、零 Electron,可单测):
 *  - 版本清单三源并集,全程只读(不写 exports/、不写 job 记录、不写存盘):
 *      ① agentWorkData.productionPlan「本地成片输出: <path>」登记行
 *         (main-workbench-export.registerFinalExport 落;按路径去重追加)
 *      ② <项目根>/exports/<章>/ 直接子成片文件
 *         (子目录里的逐镜 p3 片不是章成片,不收)
 *      ③ remotion jobs/chapter/<章>/current.json 单槽记录的 outputPath
 *         (相对 <项目根>/remotion;单槽覆盖)
 *  - 并集按 realpath 去重;逐件 fail-closed(存在、是文件、size>0、可读——与
 *    media-bridge-session.assertServableFile 同口径),不过即跳过留痕。
 *  - 排序按文件 mtime(登记时间不可用:登记按路径去重、单槽覆盖,同路径重出时
 *    登记时间不变);但 ③/① 登记的当前路径在盘则恒为「当前版」,即便另有 mtime
 *    更新的件;③(单槽)比 ①(登记)更权威,同为登记当前按登记时间新者在前。
 *  - 「上一版」=并集里次新的另一件;没有=页面把切换钮置灰并给可读原因。
 */
import path from "node:path";
import { FINAL_EXPORT_LINE_PREFIX } from "./main-workbench-export-pure";

export type FinalVideoSource = "productionPlan" | "exports" | "remotionJob";

export interface FinalVideoCandidate {
  /** 绝对路径(未 realpath) */
  path: string;
  source: FinalVideoSource;
  /** ①③ 登记的「当前」路径(在盘则恒为当前版) */
  registeredCurrent: boolean;
  /** 登记时间戳(ms):③=Infinity(最权威);①=条目 updatedAt;非登记=0 */
  registeredAt: number;
}

export interface FinalVideoStat {
  mtimeMs: number;
  size: number;
}

export interface FinalVideoVersion {
  /** realpath 后的绝对路径 */
  path: string;
  mtimeMs: number;
  size: number;
  sources: FinalVideoSource[];
  registeredCurrent: boolean;
}

export interface FinalVideoSkipped {
  path: string;
  reason: "missing-or-empty" | "unreadable";
}

/** 源②:只认直接子文件里的视频扩展名 */
export const FINAL_VIDEO_EXTENSIONS: readonly string[] = [".mp4", ".mov", ".m4v", ".webm"];

/** 源②:目录项名单 → 直接子成片文件名(带路径分隔符的=子目录,不收) */
export function filterChapterExportVideoFiles(names: readonly string[]): string[] {
  return names.filter((name) => {
    if (!name || name.includes("/") || name.includes("\\")) return false;
    return FINAL_VIDEO_EXTENSIONS.includes(path.extname(name).toLowerCase());
  });
}

/** 源①:本章 productionPlan 条目里的成片登记行(条目 data 可为多行规划正文)。 */
export function parseProductionPlanFinalPaths(
  rows: unknown,
  episodeId: string,
): Array<{ path: string; updatedAt: number }> {
  if (!Array.isArray(rows) || !episodeId) return [];
  const out: Array<{ path: string; updatedAt: number }> = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (record.key !== "productionPlan" || record.episodeId !== episodeId) continue;
    if (typeof record.data !== "string") continue;
    const updatedAt = typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt)
      ? record.updatedAt : 0;
    for (const line of record.data.split("\n")) {
      if (!line.startsWith(FINAL_EXPORT_LINE_PREFIX)) continue;
      const finalPath = line.slice(FINAL_EXPORT_LINE_PREFIX.length).trim();
      if (finalPath) out.push({ path: finalPath, updatedAt });
    }
  }
  return out;
}

/** 源③:章 job 记录 → outputPath(相对 <项目根>/remotion 的安全相对路径)。
 *  异章/绝对路径/带 .. 与反斜杠/缺字段/坏 JSON 形状=不取(null)。 */
export function parseRemotionJobOutputPath(raw: unknown, episodeId: string): string | null {
  if (!raw || typeof raw !== "object" || !episodeId) return null;
  const record = raw as Record<string, unknown>;
  const target = record.target;
  if (!target || typeof target !== "object") return null;
  if ((target as Record<string, unknown>).chapterId !== episodeId) return null;
  const outputPath = record.outputPath;
  if (typeof outputPath !== "string" || !outputPath.trim()) return null;
  if (path.isAbsolute(outputPath) || outputPath.includes("\\") || outputPath.includes("\0")) return null;
  if (outputPath.split("/").some((segment) => segment === ".." || segment === "")) return null;
  return outputPath;
}

/** 源③:outputPath → <项目根>/remotion/<outputPath>(调用方先过 parseRemotionJobOutputPath)。 */
export function resolveRemotionJobAbsolutePath(projectRoot: string, outputPath: string): string {
  return path.join(projectRoot, "remotion", outputPath);
}

/**
 * 三源并集 → realpath 去重 → fail-closed → 排序。
 * @param stat    fail-closed 取数:不存在/非文件/size≤0/不可读 → null
 * @param realpath 去重键解析(调用方兜底:解析失败回原样)
 */
export function resolveFinalVideoVersions(input: {
  candidates: FinalVideoCandidate[];
  stat: (path: string) => FinalVideoStat | null;
  realpath: (path: string) => string;
}): { versions: FinalVideoVersion[]; skipped: FinalVideoSkipped[] } {
  // 按出现序聚组(去重后仍保留首见次序,便于确定性)
  const groups = new Map<string, {
    path: string;
    sources: Set<FinalVideoSource>;
    registeredCurrent: boolean;
    registeredAt: number;
  }>();
  for (const candidate of input.candidates) {
    if (!candidate?.path) continue;
    const real = input.realpath(candidate.path);
    const group = groups.get(real) ?? {
      path: real,
      sources: new Set<FinalVideoSource>(),
      registeredCurrent: false,
      registeredAt: 0,
    };
    group.sources.add(candidate.source);
    group.registeredCurrent = group.registeredCurrent || candidate.registeredCurrent === true;
    if (candidate.registeredCurrent === true) {
      group.registeredAt = Math.max(group.registeredAt, candidate.registeredAt);
    }
    groups.set(real, group);
  }
  // 排序用内部形态:多带一个 registeredAt(出口剥掉)
  type Ranked = FinalVideoVersion & { registeredAt: number };
  const versions: Ranked[] = [];
  const skipped: FinalVideoSkipped[] = [];
  for (const group of groups.values()) {
    const stat = input.stat(group.path);
    if (!stat) {
      skipped.push({ path: group.path, reason: "missing-or-empty" });
      continue;
    }
    versions.push({
      path: group.path,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      sources: [...group.sources],
      registeredCurrent: group.registeredCurrent,
      registeredAt: group.registeredAt,
    });
  }
  // 登记当前在前(③ Infinity 最先,再按登记时间新者在前);其余按 mtime 降序;同值按路径定序
  versions.sort((left, right) => {
    const rankOf = (version: Ranked) => (version.registeredCurrent ? 0 : 1);
    if (rankOf(left) !== rankOf(right)) return rankOf(left) - rankOf(right);
    if (right.registeredAt !== left.registeredAt) return right.registeredAt - left.registeredAt;
    if (right.mtimeMs !== left.mtimeMs) return right.mtimeMs - left.mtimeMs;
    return left.path < right.path ? -1 : left.path > right.path ? 1 : 0;
  });
  return {
    versions: versions.map((version): FinalVideoVersion => ({
      path: version.path,
      mtimeMs: version.mtimeMs,
      size: version.size,
      sources: version.sources,
      registeredCurrent: version.registeredCurrent,
    })),
    skipped,
  };
}

/** 当前版+上一版(最多两件);不改动入参次序。 */
export function pickPlayableVersions(versions: readonly FinalVideoVersion[]): FinalVideoVersion[] {
  return versions.slice(0, 2);
}

/** 读不到可播放成片的可读原因(宿主推进失败暂存,画布浮层回显;不静默)。 */
export function noFinalVideoMessage(skipped: readonly FinalVideoSkipped[]): string {
  const head = "本章尚无可播放的成片:请先在后期制作工作台「导出成片」;分镜视频还没出齐的,也可以在单镜视频生产节点点「更多 › 生成视频草稿」。";
  return skipped.length
    ? `${head}(另有 ${skipped.length} 条登记/记录指向的文件已不在盘、为空或不可读)`
    : head;
}
