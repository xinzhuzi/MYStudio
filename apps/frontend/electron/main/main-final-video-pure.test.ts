/**
 * 预看成片版本清单纯函数(1201 第三期 R8/T4;主会话 1202 当场裁定)。
 *
 * 跑法(cwd=apps/):npx vitest run --config frontend/config/vite.config.ts \
 *   electron/main/main-final-video-pure.test.ts
 *
 * 钉面(裁定口径逐条):
 *  - 三源:①agentWorkData.productionPlan「本地成片输出: <path>」登记行;
 *         ②<项目根>/exports/<章>/ 直接子成片文件;③remotion jobs/chapter/<章>/current.json
 *         单槽记录的 outputPath(相对 <项目根>/remotion)。
 *  - 并集按 realpath 去重;逐件 fail-closed(存在且 size>0 且可读,照 assertServableFile)。
 *  - 排序按文件 mtime(登记时间不可用);但 ③/① 登记的当前路径在盘则恒为「当前版」,
 *    即便另有 mtime 更新的件;③(单槽)比 ①(登记)更权威。「上一版」=并集里次新的另一件。
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  FINAL_VIDEO_EXTENSIONS,
  filterChapterExportVideoFiles,
  noFinalVideoMessage,
  parseProductionPlanFinalPaths,
  parseRemotionJobOutputPath,
  pickPlayableVersions,
  resolveFinalVideoVersions,
  resolveRemotionJobAbsolutePath,
  type FinalVideoCandidate,
} from "./main-final-video-pure";

const candidate = (path: string, overrides: Partial<FinalVideoCandidate> = {}): FinalVideoCandidate => ({
  path,
  source: "exports",
  registeredCurrent: false,
  registeredAt: 0,
  ...overrides,
});

describe("parseProductionPlanFinalPaths(源①:productionPlan 登记行)", () => {
  it("只取本章 productionPlan 条目里「本地成片输出: <path>」行,带回登记时间", () => {
    const rows = parseProductionPlanFinalPaths([
      { key: "productionPlan", episodeId: "chapter-001", updatedAt: 10, data: "本地成片输出: /p/exports/chapter-001/a.mp4" },
      { key: "productionPlan", episodeId: "chapter-001", updatedAt: 20, data: "规划正文\n本地成片输出: /p/exports/chapter-001/b.mp4\n收尾行" },
      { key: "productionPlan", episodeId: "chapter-002", updatedAt: 30, data: "本地成片输出: /p/exports/chapter-002/c.mp4" }, // 别章
      { key: "scriptDraft", episodeId: "chapter-001", updatedAt: 40, data: "本地成片输出: /p/x.mp4" },                    // 别键
      { key: "productionPlan", episodeId: "chapter-001", updatedAt: 50, data: "没有成片行的规划" },
    ], "chapter-001");
    expect(rows).toEqual([
      { path: "/p/exports/chapter-001/a.mp4", updatedAt: 10 },
      { path: "/p/exports/chapter-001/b.mp4", updatedAt: 20 },
    ]);
  });

  it("坏形状不炸:非数组/条目非对象/data 非串=空;空路径行跳过", () => {
    expect(parseProductionPlanFinalPaths(null, "chapter-001")).toEqual([]);
    expect(parseProductionPlanFinalPaths([null, 7, { key: "productionPlan", episodeId: "chapter-001", data: 9 }], "chapter-001")).toEqual([]);
    expect(parseProductionPlanFinalPaths([
      { key: "productionPlan", episodeId: "chapter-001", updatedAt: 1, data: "本地成片输出:    " },
    ], "chapter-001")).toEqual([]);
  });
});

describe("parseRemotionJobOutputPath(源③:章 job 单槽记录)", () => {
  it("取本章记录的相对 outputPath;异章/绝对路径/穿越/缺字段=不取", () => {
    expect(parseRemotionJobOutputPath({
      projectId: "p", target: { kind: "chapter", chapterId: "chapter-001" },
      status: "succeeded", outputPath: "outputs/chapters/chapter-001/current.mp4",
    }, "chapter-001")).toBe("outputs/chapters/chapter-001/current.mp4");
    expect(parseRemotionJobOutputPath({
      target: { chapterId: "chapter-002" }, outputPath: "outputs/chapters/chapter-002/current.mp4",
    }, "chapter-001")).toBeNull();
    expect(parseRemotionJobOutputPath({ target: { chapterId: "chapter-001" }, outputPath: "/abs/current.mp4" }, "chapter-001")).toBeNull();
    expect(parseRemotionJobOutputPath({ target: { chapterId: "chapter-001" }, outputPath: "../../etc/x.mp4" }, "chapter-001")).toBeNull();
    expect(parseRemotionJobOutputPath({ target: { chapterId: "chapter-001" } }, "chapter-001")).toBeNull();
    expect(parseRemotionJobOutputPath(null, "chapter-001")).toBeNull();
    expect(parseRemotionJobOutputPath("junk", "chapter-001")).toBeNull();
  });

  it("resolveRemotionJobAbsolutePath:落在 <项目根>/remotion/<outputPath>", () => {
    expect(resolveRemotionJobAbsolutePath("/data/_p/p1", "outputs/chapters/chapter-001/current.mp4"))
      .toBe("/data/_p/p1/remotion/outputs/chapters/chapter-001/current.mp4");
  });
});

describe("源②:exports/<章>/ 直接子成片文件", () => {
  it("只认直接子文件里的视频扩展名(子目录里的逐镜 p3 片不算章成片)", () => {
    expect(FINAL_VIDEO_EXTENSIONS).toContain(".mp4");
    expect(filterChapterExportVideoFiles([
      "道劫EP01-断剑为谁而鸣-4K.mp4", "v2.MOV", "clip.webm", "notes.txt", "poster.png",
    ])).toEqual(["道劫EP01-断剑为谁而鸣-4K.mp4", "v2.MOV", "clip.webm"]);
  });
});

describe("resolveFinalVideoVersions(三源并集→realpath 去重→fail-closed→排序)", () => {
  const files: Record<string, { mtimeMs: number; size: number; real?: string; readable?: boolean }> = {};
  beforeEach(() => { for (const key of Object.keys(files)) delete files[key]; });
  const stat = (p: string) => {
    const hit = files[p];
    if (!hit || hit.size <= 0) return null;
    return hit.readable === false ? null : { mtimeMs: hit.mtimeMs, size: hit.size };
  };
  const realpath = (p: string) => files[p]?.real ?? p;
  const run = (candidates: FinalVideoCandidate[]) =>
    resolveFinalVideoVersions({ candidates, stat, realpath });

  it("登记的当前路径在盘则恒为当前版——即便 exports 里另有 mtime 更新的件;上一版=次新的另一件", () => {
    files["/p/remotion/outputs/chapters/c1/current.mp4"] = { mtimeMs: 100, size: 10 };
    files["/p/exports/c1/newer.mp4"] = { mtimeMs: 999, size: 20 };
    const { versions } = run([
      candidate("/p/remotion/outputs/chapters/c1/current.mp4", { source: "remotionJob", registeredCurrent: true, registeredAt: Number.POSITIVE_INFINITY }),
      candidate("/p/exports/c1/newer.mp4"),
    ]);
    expect(versions.map((v) => [v.path, v.registeredCurrent])).toEqual([
      ["/p/remotion/outputs/chapters/c1/current.mp4", true],
      ["/p/exports/c1/newer.mp4", false],
    ]);
    expect(pickPlayableVersions(versions)).toHaveLength(2);
  });

  it("realpath 去重:同一文件被登记又在 exports 目录=一件,来源合并", () => {
    // 两条候选经 realpath 指向同一真身;fail-closed 核的是真身
    files["/real/a.mp4"] = { mtimeMs: 5, size: 10 };
    files["/p/exports/c1/a.mp4"] = { mtimeMs: 5, size: 10, real: "/real/a.mp4" };
    files["/p/link-to-a.mp4"] = { mtimeMs: 5, size: 10, real: "/real/a.mp4" };
    const { versions, skipped } = run([
      candidate("/p/link-to-a.mp4", { source: "productionPlan", registeredCurrent: true, registeredAt: 3 }),
      candidate("/p/exports/c1/a.mp4"),
    ]);
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ path: "/real/a.mp4", registeredCurrent: true });
    expect([...versions[0]!.sources].sort()).toEqual(["exports", "productionPlan"]);
    expect(skipped).toEqual([]);
  });

  it("fail-closed:不存在/空文件/不可读一律跳过并留痕(照 assertServableFile 口径)", () => {
    files["/p/exports/c1/empty.mp4"] = { mtimeMs: 9, size: 0 };
    files["/p/exports/c1/noaccess.mp4"] = { mtimeMs: 9, size: 10, readable: false };
    const { versions, skipped } = run([
      candidate("/p/exports/c1/gone.mp4", { source: "productionPlan", registeredCurrent: true, registeredAt: 1 }),
      candidate("/p/exports/c1/empty.mp4"),
      candidate("/p/exports/c1/noaccess.mp4"),
    ]);
    expect(versions).toEqual([]);
    expect(skipped.map((s) => s.path)).toEqual([
      "/p/exports/c1/gone.mp4", "/p/exports/c1/empty.mp4", "/p/exports/c1/noaccess.mp4",
    ]);
    expect(noFinalVideoMessage(skipped)).toContain("尚无可播放的成片");
    expect(noFinalVideoMessage(skipped)).toContain("3");
    expect(noFinalVideoMessage([])).not.toContain("另有");
  });

  it("无成片时指向更多中的生成视频草稿,缺件说明照旧保留", () => {
    expect(noFinalVideoMessage([])).toContain("更多 › 生成视频草稿");
    expect(noFinalVideoMessage([])).not.toContain("一键生成所有视频");
    const { skipped } = run([candidate("/p/exports/c1/missing.mp4")]);
    expect(noFinalVideoMessage(skipped)).toContain("更多 › 生成视频草稿");
    expect(noFinalVideoMessage(skipped)).toContain("另有 1 条");
  });

  it("登记的当前路径已不在盘=不冒充当前版:按 mtime 取最新为当前版", () => {
    files["/p/exports/c1/old.mp4"] = { mtimeMs: 10, size: 10 };
    files["/p/exports/c1/new.mp4"] = { mtimeMs: 50, size: 10 };
    const { versions } = run([
      candidate("/p/exports/c1/vanished.mp4", { source: "remotionJob", registeredCurrent: true, registeredAt: Number.POSITIVE_INFINITY }),
      candidate("/p/exports/c1/old.mp4"),
      candidate("/p/exports/c1/new.mp4"),
    ]);
    expect(versions.map((v) => v.path)).toEqual(["/p/exports/c1/new.mp4", "/p/exports/c1/old.mp4"]);
    expect(versions[0]!.registeredCurrent).toBe(false);
  });

  it("③(单槽)比 ①(登记)更权威;同为登记当前时按登记时间新者在前", () => {
    files["/p/job.mp4"] = { mtimeMs: 1, size: 10 };
    files["/p/reg-new.mp4"] = { mtimeMs: 2, size: 10 };
    files["/p/reg-old.mp4"] = { mtimeMs: 3, size: 10 };
    const { versions } = run([
      candidate("/p/reg-old.mp4", { source: "productionPlan", registeredCurrent: true, registeredAt: 100 }),
      candidate("/p/reg-new.mp4", { source: "productionPlan", registeredCurrent: true, registeredAt: 200 }),
      candidate("/p/job.mp4", { source: "remotionJob", registeredCurrent: true, registeredAt: Number.POSITIVE_INFINITY }),
    ]);
    expect(versions.map((v) => v.path)).toEqual(["/p/job.mp4", "/p/reg-new.mp4", "/p/reg-old.mp4"]);
  });

  it("无登记当前:纯 mtime 降序;同 mtime 按路径定序(结果确定)", () => {
    files["/p/b.mp4"] = { mtimeMs: 7, size: 10 };
    files["/p/a.mp4"] = { mtimeMs: 7, size: 10 };
    files["/p/c.mp4"] = { mtimeMs: 7, size: 10 };
    const { versions } = run([candidate("/p/b.mp4"), candidate("/p/c.mp4"), candidate("/p/a.mp4")]);
    expect(versions.map((v) => v.path)).toEqual(["/p/a.mp4", "/p/b.mp4", "/p/c.mp4"]);
  });

  it("pickPlayableVersions:最多两件(当前版+上一版);零件=空", () => {
    expect(pickPlayableVersions([])).toEqual([]);
    const three = [
      { path: "/p/1.mp4", mtimeMs: 3, size: 1, sources: ["exports" as const], registeredCurrent: true },
      { path: "/p/2.mp4", mtimeMs: 2, size: 1, sources: ["exports" as const], registeredCurrent: false },
      { path: "/p/3.mp4", mtimeMs: 1, size: 1, sources: ["exports" as const], registeredCurrent: false },
    ];
    expect(pickPlayableVersions(three).map((v) => v.path)).toEqual(["/p/1.mp4", "/p/2.mp4"]);
  });
});
