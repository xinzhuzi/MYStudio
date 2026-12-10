// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { StoryboardItem } from "@/types/studio";
import type { RemotionCurrentSlotV1, RemotionRenderJobV1 } from "@/types/remotion-workspace";
import {
  countCurrentShotSlots,
  isCurrentChapterReady,
  resolveWorkbenchRemotionShotSlots,
  selectCurrentShotJobForStoryboard,
} from "./WorkbenchTab";

function storyboard(id: string, episodeId: string, outputVersion: number): StoryboardItem {
  return { id, episodeId, index: 1, outputVersion, state: "ready", stale: false } as StoryboardItem;
}

function job(
  shotId: string,
  chapterId: string,
  shotRevision: number,
  status: RemotionRenderJobV1["status"],
  createdAt: number,
): RemotionRenderJobV1 {
  return {
    schemaVersion: 1,
    jobId: `job-${chapterId}-${shotId}-${shotRevision}-${createdAt}`,
    projectId: "project-a",
    target: { kind: "shot", chapterId, shotId, shotRevision },
    inputHash: "a".repeat(64),
    bundleContentHash: "b".repeat(64),
    renderSettingsHash: "c".repeat(64),
    templateVersion: "1.0.0",
    remotionVersion: "4.0.534",
    status,
    attempt: 1,
    progress: status === "succeeded" ? 1 : 0,
    createdAt,
  };
}

function slot(value: RemotionRenderJobV1): RemotionCurrentSlotV1 {
  return {
    schemaVersion: 1,
    projectId: value.projectId,
    target: value.target,
    job: value,
    evidence: { width: 1920, height: 1080 } as RemotionCurrentSlotV1["evidence"],
    jobPath: "/tmp/job.json",
    evidencePath: "/tmp/evidence.json",
    outputPath: "/tmp/output.mp4",
    publishedAt: value.createdAt,
  };
}

describe("WorkbenchTab split boundaries", () => {
  it("keeps the native Studio host free of legacy track-card rendering", () => {
    const tabSource = readFileSync(
      "frontend/components/panels/studio/WorkbenchTab.tsx",
      "utf8",
    );
    // 1210 改指:章 manifest 写口已抽到 lib 层的 chapter-audio-io(旧页只留薄壳),指印函数的用点跟着走
    const ioSource = readFileSync(
      "frontend/lib/studio/workbench-chapter/chapter-audio-io.ts",
      "utf8",
    );
    expect(tabSource).not.toContain('from "./WorkbenchTrackCard"');
    expect(tabSource).not.toContain("<CardHeader");
    expect(tabSource).not.toContain("<CardContent");
    expect(tabSource).toContain("章节共享音频配置");
    expect(ioSource).toContain("createRemotionChapterManifestFingerprint(");
    expect(tabSource).toContain("selectAudioFile");
    expect(tabSource).toContain("对白 ducking");
    expect(tabSource).toContain("分镜音频操作");
    expect(tabSource).toContain("导入音效");
    expect(tabSource).toContain("重试分镜");
    expect(tabSource).toContain("取消分镜");
    expect(tabSource).toContain("useRemotionQueueScope");
    expect(tabSource).toContain("生成首镜横屏预览");
    expect(tabSource).toContain("当前槽位输出路径");
    expect(tabSource).toContain("在文件夹中显示");
    expect(tabSource).toContain("1920×1080");
    expect(tabSource).toContain("window.projectFiles?.getAbsolutePath");
    expect(tabSource).toContain("buildProjectFileUrl(projectId, `remotion/${relativeOutputPath}`)");
    expect(tabSource).toContain("requestVersion !== firstShotOutputRequestVersion.current");
    expect(tabSource).toContain("data-first-shot-preview-output");
    expect(tabSource).toContain("disabled={!firstShotAbsoluteOutputPath}");
    expect(tabSource).toContain('data-remotion-host-readiness="ready"');
    expect(tabSource).toContain("data-remotion-current-slot-count={String(currentChapterSlotCount)}");
    expect(tabSource).toContain("data-remotion-current-slot-ready={String(chapterReady)}");
  });

  it("keeps the YuE2 local BGM panel wired with data hooks and the long-task poll budget", () => {
    const tabSource = readFileSync(
      "frontend/components/panels/studio/WorkbenchTab.tsx",
      "utf8",
    );
    // 1210 改指:单发生成的 try 段已抽到 chapter-audio-io 的 runChapterBgmGenerate,长任务轮询上限跟着函数走
    const ioSource = readFileSync(
      "frontend/lib/studio/workbench-chapter/chapter-audio-io.ts",
      "utf8",
    );
    // BGM 面板探针钩子(测试/自动化面)
    for (const hook of [
      "data-bgm-local-generate",
      "data-bgm-generate-panel",
      "data-bgm-style-input",
      "data-bgm-lyrics-input",
      "data-bgm-generate-run",
      "data-bgm-generate-progress",
      // 批量抽卡(09-20):张数档位/串行进度/结果点选绑定
      "data-bgm-batch-count-select",
      "data-bgm-batch-run",
      "data-bgm-batch-progress",
      "data-bgm-batch-results",
      "data-bgm-batch-candidate",
      "data-bgm-batch-pick",
    ]) {
      expect(tabSource).toContain(hook);
    }
    // 音频长任务接线:轮询上限放宽 + 音频产物落盘绑定链
    expect(ioSource).toContain("pollTimeoutMs: 1_230_000");
    expect(tabSource).toContain("persistComfyAudio(");
    expect(ioSource).toContain("result.audios?.[0]");
    // 批量抽卡复用单发机制:同一编排器/绑定链/共用 busy(与单发互斥)
    expect(tabSource).toContain("generateBgmBatch(");
    expect(tabSource).toContain("execute: runComfyExecute");
    expect(tabSource).toContain("persistComfyAudio(b64, filename, origin.projectId)");
    expect(tabSource).toContain('bindSharedAudioFromPath("bgm", candidate.filePath, origin)');
    expect(tabSource).toMatch(/data-bgm-generate-run[^>]*disabled=\{bgmGenerating \|\| chapterAudioBusy\}/);
    expect(tabSource).toMatch(/data-bgm-batch-run[^>]*disabled=\{bgmGenerating \|\| chapterAudioBusy\}/);
  });

  it("guards chapter-manifest writes against the long-task stale-closure race (09-20)", () => {
    const tabSource = readFileSync(
      "frontend/components/panels/studio/WorkbenchTab.tsx",
      "utf8",
    );
    // 1210 改指:两个章音频写口已抽到 chapter-audio-io,「写时取最新快照」由模块经 deps.getManifest() 做,
    // 旧页把那个 ref 交给模块(getManifest 回它的现值)——两半都钉
    const ioSource = readFileSync(
      "frontend/lib/studio/workbench-chapter/chapter-audio-io.ts",
      "utf8",
    );
    // 根因修复:manifest 写一律取 ref 最新快照,旧闭包不得携带陈旧 revision 打乐观锁
    expect(tabSource).toContain("chapterManifestRef");
    expect(ioSource.split("const current = deps.getManifest();").length - 1).toBe(2);
    expect(tabSource).toContain("getManifest: () => chapterManifestRef.current");
    expect(tabSource).not.toContain("const current = chapterManifest;");
    expect(ioSource.split("|| !deps.getManifest())").length - 1).toBe(1);
    // 分钟级生成期间锁住同节点 manifest 写入口:busy 贯穿 generateLocalBgm 全程 + 绑定编辑器随 busy 禁用
    expect(tabSource).toContain("setChapterAudioBusy(true)");
    expect(tabSource).toContain("setChapterAudioBusy(false)");
    expect(tabSource).toContain("disabled={chapterAudioBusy}");
  });

  it("counts only exact-revision succeeded slots from the current chapter", () => {
    const current = storyboard("shot-current", "chapter-001", 2);
    const otherChapter = storyboard("shot-other", "chapter-002", 1);
    const staleSlot = slot(job(current.id, "chapter-001", 1, "succeeded", 1));
    const currentSlot = slot(job(current.id, "chapter-001", 2, "succeeded", 2));

    expect(countCurrentShotSlots("chapter-001", [current, otherChapter], [staleSlot])).toBe(0);
    expect(isCurrentChapterReady("chapter-001", [current, otherChapter], [staleSlot])).toBe(false);
    expect(countCurrentShotSlots("chapter-001", [current, otherChapter], [staleSlot, currentSlot])).toBe(1);
    expect(isCurrentChapterReady("chapter-001", [current, otherChapter], [staleSlot, currentSlot])).toBe(true);
  });

  it("does not treat an invalidated storyboard as ready when its old slot still exists", () => {
    const current = { ...storyboard("shot-current", "chapter-001", 1), stale: true, staleReason: "source changed" };
    const currentSlot = slot(job(current.id, "chapter-001", 1, "succeeded", 1));

    expect(countCurrentShotSlots("chapter-001", [current], [currentSlot])).toBe(0);
    expect(isCurrentChapterReady("chapter-001", [current], [currentSlot])).toBe(false);
  });

  it("uses the loaded chapter queue scope and fails closed on its empty result", () => {
    const first = slot(job("shot-001", "chapter-001", 1, "succeeded", 1));
    const second = slot(job("shot-002", "chapter-001", 1, "succeeded", 2));

    expect(resolveWorkbenchRemotionShotSlots(
      { loaded: false, currentShotSlots: [] },
      [first],
    )).toEqual([first]);
    expect(resolveWorkbenchRemotionShotSlots(
      { loaded: true, currentShotSlots: [first, second] },
      [first],
    )).toEqual([first, second]);
    expect(resolveWorkbenchRemotionShotSlots(
      { loaded: true, currentShotSlots: [] },
      [first],
    )).toEqual([]);
  });

  it("uses the exact current slot job before any matching historical job", () => {
    const current = storyboard("shot-current", "chapter-001", 2);
    const slotJob = job(current.id, "chapter-001", 2, "succeeded", 1);
    const newerHistorical = job(current.id, "chapter-001", 2, "running", 10);
    const wrongRevision = job(current.id, "chapter-001", 1, "failed", 20);

    expect(selectCurrentShotJobForStoryboard(current, [newerHistorical, wrongRevision], [slot(slotJob)]))
      .toBe(slotJob);
    expect(selectCurrentShotJobForStoryboard(current, [wrongRevision, newerHistorical], []))
      .toBe(newerHistorical);
  });
});
