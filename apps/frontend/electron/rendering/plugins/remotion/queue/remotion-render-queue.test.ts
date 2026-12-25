// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { sha256CanonicalJson } from "@/lib/studio/remotion/canonical-json";
import { buildRemotionCurrentSlot } from "@/lib/studio/remotion/remotion-current-slot";
import { createRemotionRenderJobId } from "@/lib/studio/remotion/remotion-job-identity";
import {
  makeChapterManifestV2,
  makeShotAudioBindingV2,
} from "@/lib/studio/remotion/remotion-workspace-test-fixtures";
import type { RemotionShotPlanV1 } from "@/lib/studio/remotion/shot-plan";
import type { TimelineRenderPlan } from "@/types/editing";
import type { RemotionCurrentSlotV1, RemotionRenderJobV1 } from "@/types/remotion-workspace";
import {
  createRemotionQueueOutputExistsProbe,
  RemotionRenderQueue,
  type RemotionQueueChapterSceneInput,
  type RemotionQueueEventV1,
  type RemotionQueueExecutor,
  type RemotionQueueOptions,
  type RemotionQueuePersistence,
  type RemotionQueueShotInput,
  resolveHardwareQueueConcurrency,
} from "./remotion-render-queue";
import { createReadyShotJob } from "@/lib/studio/remotion/remotion-job-factory";

class MemoryPersistence implements RemotionQueuePersistence {
  snapshot: unknown;
  events: RemotionQueueEventV1[] = [];

  async load() { return { snapshot: this.snapshot, events: this.events }; }
  async append(event: RemotionQueueEventV1) { this.events.push(event); }
  async writeSnapshot(snapshot: unknown) { this.snapshot = snapshot; }
}

async function makePlan(chapterId = "chapter-001", shotIndex = 0, projectId = "project-a"): Promise<RemotionShotPlanV1> {
  const chapter = await makeChapterManifestV2();
  const shotId = `shot-${String(shotIndex + 1).padStart(3, "0")}`;
  const voice = await makeShotAudioBindingV2({ projectId, chapterId, shotId });
  const shot = {
    ...chapter.shots[0]!,
    shotId,
    index: shotIndex,
    visualSource: { ...chapter.shots[0]!.visualSource, projectId },
    audioBindings: [voice],
  };
  const hashInput = {
    schemaVersion: 1 as const,
    target: "shot" as const,
    projectId,
    chapterId,
    renderSettings: chapter.renderSettings,
    visualKind: "image" as const,
    shot,
  };
  return {
    schemaVersion: 1,
    target: "shot",
    projectId,
    chapterId,
    chapterRevision: chapter.revision,
    sourceSnapshotHash: chapter.sourceSnapshotHash,
    renderSettings: chapter.renderSettings,
    visualKind: "image",
    shot,
    inputHash: await sha256CanonicalJson(hashInput),
  };
}

async function makeInput(shotIndex = 0, projectId = "project-a"): Promise<RemotionQueueShotInput> {
  const plan = await makePlan("chapter-001", shotIndex, projectId);
  const job = await createReadyShotJob({
    plan,
    bundleContentHash: "d".repeat(64),
    templateVersion: "1.0.0",
    remotionVersion: "4.0.534",
    now: 100,
  });
  return { kind: "shot", job, plan };
}

async function withCinematicInput(
  plan: RemotionShotPlanV1,
  cinematic: NonNullable<RemotionShotPlanV1["cinematic"]>,
): Promise<RemotionShotPlanV1> {
  return {
    ...plan,
    cinematic,
    inputHash: await sha256CanonicalJson({
      schemaVersion: 1 as const,
      target: "shot" as const,
      projectId: plan.projectId,
      chapterId: plan.chapterId,
      renderSettings: plan.renderSettings,
      visualKind: plan.visualKind,
      shot: plan.shot,
      cinematic,
    }),
  };
}

function successSlot(job: RemotionRenderJobV1): RemotionCurrentSlotV1 {
  const succeeded: RemotionRenderJobV1 = {
    ...job,
    status: "succeeded",
    attempt: Math.max(1, job.attempt),
    progress: 1,
    startedAt: 110,
    completedAt: 120,
    outputPath: `outputs/shots/${job.target.kind === "shot" ? job.target.chapterId : "unknown"}/${job.target.kind === "shot" ? job.target.shotId : "unknown"}/current.mp4`,
    evidencePath: `evidence/shots/${job.target.kind === "shot" ? job.target.chapterId : "unknown"}/${job.target.kind === "shot" ? job.target.shotId : "unknown"}/current.json`,
  };
  return buildRemotionCurrentSlot(job.projectId, job.target, succeeded, {
    schemaVersion: 1,
    jobId: succeeded.jobId,
    projectId: succeeded.projectId,
    target: succeeded.target,
    inputHash: succeeded.inputHash,
    bundleContentHash: succeeded.bundleContentHash,
    renderSettingsHash: succeeded.renderSettingsHash,
    templateVersion: succeeded.templateVersion,
    remotionVersion: succeeded.remotionVersion,
    attempt: succeeded.attempt,
    compositionId: "StoryboardShot",
    renderer: { requested: "remotion", actual: "remotion" },
    outputPath: succeeded.outputPath!,
    sizeBytes: 100,
    mtimeMs: 120,
    sha256: "e".repeat(64),
    width: 1080,
    height: 1920,
    durationUs: 2_000_000,
    streams: [
      { kind: "video", codec: "h264", width: 1080, height: 1920 },
      { kind: "audio", codec: "aac", channels: 2, sampleRate: 48_000 },
    ],
    inputManifestPath: `chapters/${succeeded.target.kind === "shot" ? succeeded.target.chapterId : "unknown"}.json`,
    startedAt: 110,
    completedAt: 120,
  }, 120);
}

function successChapterSlot(job: RemotionRenderJobV1): RemotionCurrentSlotV1 {
  if (job.target.kind !== "chapter") throw new Error("chapter fixture target required");
  const succeeded: RemotionRenderJobV1 = {
    ...job,
    status: "succeeded",
    attempt: Math.max(1, job.attempt),
    progress: 1,
    startedAt: 110,
    completedAt: 120,
    outputPath: `outputs/chapters/${job.target.chapterId}/current.mp4`,
    evidencePath: `evidence/chapters/${job.target.chapterId}/current.json`,
  };
  return buildRemotionCurrentSlot(job.projectId, job.target, succeeded, {
    schemaVersion: 1,
    jobId: succeeded.jobId,
    projectId: succeeded.projectId,
    target: succeeded.target,
    inputHash: succeeded.inputHash,
    bundleContentHash: succeeded.bundleContentHash,
    renderSettingsHash: succeeded.renderSettingsHash,
    templateVersion: succeeded.templateVersion,
    remotionVersion: succeeded.remotionVersion,
    attempt: succeeded.attempt,
    compositionId: "ChapterVideo",
    renderer: { requested: "remotion", actual: "remotion" },
    outputPath: succeeded.outputPath!,
    sizeBytes: 100,
    mtimeMs: 120,
    sha256: "c".repeat(64),
    width: 1080,
    height: 1920,
    durationUs: 4_000_000,
    streams: [
      { kind: "video", codec: "h264", width: 1080, height: 1920 },
      { kind: "audio", codec: "aac", channels: 2, sampleRate: 48_000 },
    ],
    inputManifestPath: `chapters/${job.target.chapterId}.json`,
    renderPlanPath: `jobs/chapter/${job.target.chapterId}/current-render-plan.json`,
    snapshotPath: `jobs/chapter/${job.target.chapterId}/current-editing-project.json`,
    startedAt: 110,
    completedAt: 120,
  }, 120);
}

describe("RemotionRenderQueue", () => {
  it("resolveHardwareQueueConcurrency 按核数/内存约束取最小并夹取 1..4", () => {
    expect(resolveHardwareQueueConcurrency({ cores: 4, totalMemoryBytes: 8 * 1024 ** 3 })).toBe(1);
    expect(resolveHardwareQueueConcurrency({ cores: 14, totalMemoryBytes: 128 * 1024 ** 3 })).toBe(3);
    expect(resolveHardwareQueueConcurrency({ cores: 64, totalMemoryBytes: 512 * 1024 ** 3 })).toBe(4);
    expect(resolveHardwareQueueConcurrency({ cores: 2, totalMemoryBytes: 4 * 1024 ** 3 })).toBe(1);
  });

  it("并发 3 时同时渲染三个 shot 且全部成功落 slot", async () => {
    const persistence = new MemoryPersistence();
    const inputs = await Promise.all([makeInput(0), makeInput(1), makeInput(2)]);
    const running: string[] = [];
    let maxRunning = 0;
    const gate = { resolve: () => {} };
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      concurrency: 3,
      executor: {
        async render(plan) {
          running.push(plan.shot.shotId);
          maxRunning = Math.max(maxRunning, running.length);
          await new Promise((resolve) => setTimeout(resolve, 20));
          running.pop();
          const job = queue.getJobs({ projectId: plan.projectId, chapterId: plan.chapterId }).find((candidate) => candidate.target.kind === "shot" && candidate.target.shotId === plan.shot.shotId)!;
          return { success: true, slot: successSlot(job) };
        },
        cancel: (jobId) => ({ success: true, jobId, canceled: true }),
      },
    });
    expect(queue.getConcurrency()).toBe(3);
    gate.resolve();
    for (const input of inputs) await queue.enqueueShot(input);
    await queue.waitForIdle();
    expect(maxRunning).toBe(3);
    expect(queue.getJobs({ projectId: "project-a", chapterId: "chapter-001" }).every((job) => job.status === "succeeded")).toBe(true);
  });

  it("runs one shot at a time, persists transitions, and accepts a verified current slot", async () => {
    const persistence = new MemoryPersistence();
    const inputs = await Promise.all([makeInput(0), makeInput(1)]);
    const running: string[] = [];
    let maxRunning = 0;
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      now: () => 200,
      executor: {
        async render(plan) {
          running.push(plan.shot.shotId);
          maxRunning = Math.max(maxRunning, running.length);
          await new Promise((resolve) => setTimeout(resolve, 2));
          running.pop();
          const job = queue.getJobs({ projectId: plan.projectId, chapterId: plan.chapterId }).find((candidate) => candidate.target.kind === "shot" && candidate.target.shotId === plan.shot.shotId)!;
          return { success: true, slot: successSlot(job) };
        },
        cancel: (jobId) => ({ success: true, jobId, canceled: true }),
      },
    });
    await queue.enqueueShot(inputs[0]!);
    await queue.enqueueShot(inputs[1]!);
    await queue.waitForIdle();
    expect(maxRunning).toBe(1);
    expect(queue.getJobs({ projectId: "project-a", chapterId: "chapter-001" }).every((job) => job.status === "succeeded")).toBe(true);
    expect(persistence.events.length).toBeGreaterThanOrEqual(6);
    expect(persistence.snapshot).toBeDefined();
  });

  it("rejects duplicate active identity and resumes a failed job with a new attempt", async () => {
    const persistence = new MemoryPersistence();
    const input = await makeInput();
    let renderCount = 0;
    // 第一次渲染攥在手里不放:重复入队那一下要落在任务还在渲染中的时候(已失败的任务再入队 = 重试,见下一条用例)
    let failFirst = () => {};
    const firstHeld = new Promise<void>((resolve) => { failFirst = resolve; });
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      executor: {
        async render() {
          renderCount += 1;
          if (renderCount === 1) await firstHeld;
          return { success: false, jobId: input.job.jobId, canceled: false, error: "fixture failed" };
        },
        cancel: (jobId) => ({ success: true, jobId, canceled: true }),
      },
    });
    const first = await queue.enqueueShot(input);
    expect(first.accepted).toBe(true);
    const duplicate = await queue.enqueueShot(input);
    expect(duplicate).toMatchObject({ accepted: false, reason: "duplicate-active" });
    failFirst();
    await queue.waitForIdle();
    expect(queue.getJob(input.job.jobId)?.status).toBe("failed");
    const retry = await queue.retry(input.job.jobId);
    expect(retry).toMatchObject({ accepted: true });
    await queue.waitForIdle();
    expect(renderCount).toBe(2);
    expect(queue.getJob(input.job.jobId)?.attempt).toBe(2);
  });

  it("再要求出同一镜时,同身份的失败任务重新排队并以新一次尝试重渲(1226 自动重试)", async () => {
    const persistence = new MemoryPersistence();
    const input = await makeInput();
    let renderCount = 0;
    let unblock = () => {};
    const blocked = new Promise<void>((resolve) => { unblock = resolve; });
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      executor: {
        async render() {
          renderCount += 1;
          if (renderCount === 1) return { success: false, jobId: input.job.jobId, canceled: false, error: "fixture failed" };
          // 第二次渲染卡住不放,好让「重排期间再入队」那一下读到的确实是排队/渲染中
          await blocked;
          return { success: true, slot: successSlot(queue.getJob(input.job.jobId)!) };
        },
        cancel: (jobId) => ({ success: true, jobId, canceled: true }),
      },
    });
    expect((await queue.enqueueShot(input)).accepted).toBe(true);
    await queue.waitForIdle();
    expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "failed", attempt: 1 });

    const again = await queue.enqueueShot(input);
    expect(again).toMatchObject({ accepted: true, job: { status: "queued", attempt: 2 } });
    // 重排期间再入队不重复排
    expect(await queue.enqueueShot(input)).toMatchObject({ accepted: false, reason: "duplicate-active" });
    unblock();
    await queue.waitForIdle();
    expect(renderCount).toBe(2);
    expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
    // 渲成之后照旧去重
    expect(await queue.enqueueShot(input)).toMatchObject({ accepted: false, reason: "already-succeeded" });
  });

  it("被取消过的任务,再次要求出这一镜时同样重新排队", async () => {
    const persistence = new MemoryPersistence();
    const input = await makeInput();
    let renderCount = 0;
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      executor: {
        async render() {
          renderCount += 1;
          return renderCount === 1
            ? { success: false, jobId: input.job.jobId, canceled: true, error: "user canceled" }
            : { success: true, slot: successSlot(queue.getJob(input.job.jobId)!) };
        },
        cancel: (jobId) => ({ success: true, jobId, canceled: true }),
      },
    });
    expect((await queue.enqueueShot(input)).accepted).toBe(true);
    await queue.waitForIdle();
    expect(queue.getJob(input.job.jobId)?.status).toBe("canceled");

    expect(await queue.enqueueShot(input)).toMatchObject({ accepted: true, job: { status: "queued" } });
    await queue.waitForIdle();
    expect(renderCount).toBe(2);
    expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "succeeded" });
  });

  it("treats every persisted cinematic input change as a new shot identity and slot refresh", async () => {
    const base = await makeInput();
    const plans = await Promise.all([
      withCinematicInput(base.plan, { preset: "cinematic-dolly-in", parallaxStrength: 0.4, dofAperture: 0.2 }),
      withCinematicInput(base.plan, { preset: "cinematic-parallax-lr", parallaxStrength: 0.4, dofAperture: 0.2 }),
      withCinematicInput(base.plan, { preset: "cinematic-dolly-in", parallaxStrength: 0.6, dofAperture: 0.2 }),
      withCinematicInput(base.plan, { preset: "cinematic-dolly-in", parallaxStrength: 0.4, dofAperture: 0.6 }),
    ]);
    expect(new Set(plans.map((plan) => plan.inputHash))).toHaveLength(4);

    const jobs = await Promise.all(plans.map((plan) => createReadyShotJob({
      plan,
      bundleContentHash: "d".repeat(64),
      templateVersion: "1.0.0",
      remotionVersion: "4.0.534",
      now: 100,
    })));
    expect(new Set(jobs.map((job) => job.jobId))).toHaveLength(4);

    const persistence = new MemoryPersistence();
    const rendered: string[] = [];
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      executor: {
        async render(plan) {
          const job = queue.getJobs({ projectId: plan.projectId, chapterId: plan.chapterId })
            .find((candidate) => candidate.inputHash === plan.inputHash)!;
          rendered.push(job.jobId);
          return { success: true, slot: successSlot(job) };
        },
        cancel: (jobId) => ({ success: true, jobId, canceled: true }),
      },
    });

    for (let index = 0; index < plans.length; index += 1) {
      await expect(queue.enqueueShot({ kind: "shot", plan: plans[index]!, job: jobs[index]! }))
        .resolves.toMatchObject({ accepted: true, reused: false });
    }
    await queue.waitForIdle();

    expect(rendered).toHaveLength(4);
    expect(queue.getJobs({ projectId: base.plan.projectId, chapterId: base.plan.chapterId }))
      .toEqual(expect.arrayContaining(jobs.map((job) => expect.objectContaining({ jobId: job.jobId, status: "succeeded" }))));
  });

  it("keeps chapter blocked when one shot fails while independent shots finish", async () => {
    const persistence = new MemoryPersistence();
    const first = await makeInput(0);
    const second = await makeInput(1);
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      executor: {
        async render(plan) {
          if (plan.shot.shotId === first.plan.shot.shotId) return { success: false, jobId: first.job.jobId, canceled: false, error: "bad shot" };
          const job = queue.getJob(second.job.jobId)!;
          return { success: true, slot: successSlot(job) };
        },
        cancel: (jobId) => ({ success: true, jobId, canceled: true }),
      },
    });
    await queue.enqueueShot(first);
    await queue.enqueueShot(second);
    await queue.waitForIdle();
    const chapterIdentity = {
      projectId: first.plan.projectId,
      target: { kind: "chapter" as const, chapterId: first.plan.chapterId, editingProjectId: "editing-001", editingRevision: 1 },
      inputHash: "f".repeat(64),
      bundleContentHash: "d".repeat(64),
      renderSettingsHash: await sha256CanonicalJson(first.plan.renderSettings),
    };
    const chapter = {
      schemaVersion: 1 as const,
      jobId: await createRemotionRenderJobId(chapterIdentity),
      ...chapterIdentity,
      templateVersion: "1.0.0",
      remotionVersion: "4.0.534",
      status: "pending" as const,
      attempt: 0,
      progress: 0,
      createdAt: 100,
    };
    const result = await queue.enqueueChapter({ kind: "chapter", job: chapter, dependencyJobIds: [first.job.jobId, second.job.jobId] });
    expect(result).toMatchObject({ accepted: true, job: { status: "blocked" } });
    expect(queue.getJob(first.job.jobId)?.status).toBe("failed");
    expect(queue.getJob(second.job.jobId)?.status).toBe("succeeded");
  });

  it("executes ChapterVideo only after all shot dependencies succeed", async () => {
    const persistence = new MemoryPersistence();
    const first = await makeInput(0);
    const second = await makeInput(1);
    let chapterRenders = 0;
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      now: () => 200,
      executor: {
        async render(plan) {
          const input = plan.shot.shotId === first.plan.shot.shotId ? first : second;
          const job = queue.getJob(input.job.jobId)!;
          return { success: true, slot: successSlot(job) };
        },
        async renderChapter(input) {
          chapterRenders += 1;
          const job = queue.getJobs({ projectId: input.plan.projectId, chapterId: input.plan.episodeId })
            .find((candidate) => candidate.target.kind === "chapter");
          if (!job) throw new Error("chapter job fixture missing");
          return { success: true, slot: successChapterSlot(job) };
        },
        cancel: (jobId) => ({ success: true, jobId, canceled: true }),
      },
    });
    await queue.enqueueShot(first);
    await queue.enqueueShot(second);
    await queue.waitForIdle();
    const chapterIdentity = {
      projectId: first.plan.projectId,
      target: { kind: "chapter" as const, chapterId: first.plan.chapterId, editingProjectId: "editing-001", editingRevision: 1 },
      inputHash: "f".repeat(64),
      bundleContentHash: "d".repeat(64),
      renderSettingsHash: await sha256CanonicalJson(first.plan.renderSettings),
    };
    const chapter = {
      schemaVersion: 1 as const,
      jobId: await createRemotionRenderJobId(chapterIdentity),
      ...chapterIdentity,
      templateVersion: "1.0.0",
      remotionVersion: "4.0.534",
      status: "pending" as const,
      attempt: 0,
      progress: 0,
      createdAt: 100,
    };
    const shotSlots = [successSlot(queue.getJob(first.job.jobId)!), successSlot(queue.getJob(second.job.jobId)!)];
    const chapterPlan = { projectId: first.plan.projectId, episodeId: first.plan.chapterId } as TimelineRenderPlan;
    const result = await queue.enqueueChapter({
      kind: "chapter",
      job: chapter,
      dependencyJobIds: [first.job.jobId, second.job.jobId],
      plan: chapterPlan,
      currentShotSlots: shotSlots,
    });
    expect(result).toMatchObject({ accepted: true, job: { status: "ready" } });
    await queue.waitForIdle();
    expect(chapterRenders).toBe(1);
    expect(queue.getJob(chapter.jobId)?.status).toBe("succeeded");
  });

  it("executes chapter-scene segments after shots succeed, without chapter QC callback", async () => {
    const persistence = new MemoryPersistence();
    const first = await makeInput(0);
    const second = await makeInput(1);
    let sceneRenders = 0;
    let chapterQcCalls = 0;
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      now: () => 200,
      executor: {
        async render(plan) {
          const input = plan.shot.shotId === first.plan.shot.shotId ? first : second;
          const job = queue.getJob(input.job.jobId)!;
          return { success: true, slot: successSlot(job) };
        },
        async renderChapterScene(input) {
          sceneRenders += 1;
          expect(input.sceneSegment.frameRange[0]).toBeLessThanOrEqual(input.sceneSegment.frameRange[1]);
          const job = queue.getJobs({ projectId: input.plan.projectId, chapterId: input.plan.episodeId })
            .find((candidate) => candidate.target.kind === "chapter-scene");
          if (!job) throw new Error("chapter-scene job fixture missing");
          const succeeded: RemotionRenderJobV1 = {
            ...job,
            status: "succeeded",
            attempt: 1,
            progress: 1,
            startedAt: 210,
            completedAt: 220,
            outputPath: `exports/${input.plan.episodeId}/scenes/Sc01_test.mp4`,
            evidencePath: `exports/${input.plan.episodeId}/scenes/Sc01_test.mp4.evidence.json`,
          };
          return { success: true, job: succeeded, evidence: {} as never };
        },
        cancel: (jobId) => ({ success: true, jobId, canceled: true }),
      },
      onChapterJobSucceeded: () => { chapterQcCalls += 1; },
    });
    await queue.enqueueShot(first);
    await queue.enqueueShot(second);
    await queue.waitForIdle();
    const qcCallsAfterShots = chapterQcCalls;
    const sceneIdentity = {
      projectId: first.plan.projectId,
      target: { kind: "chapter-scene" as const, chapterId: first.plan.chapterId, editingProjectId: "editing-001", editingRevision: 1, sceneNo: 1 },
      inputHash: "e".repeat(64),
      bundleContentHash: "d".repeat(64),
      renderSettingsHash: await sha256CanonicalJson(first.plan.renderSettings),
    };
    const sceneJob: RemotionRenderJobV1 = {
      schemaVersion: 1,
      jobId: await createRemotionRenderJobId(sceneIdentity),
      ...sceneIdentity,
      templateVersion: "1.0.0",
      remotionVersion: "4.0.534",
      status: "pending",
      attempt: 0,
      progress: 0,
      createdAt: 100,
    };
    const shotSlots = [successSlot(queue.getJob(first.job.jobId)!), successSlot(queue.getJob(second.job.jobId)!)];
    const chapterPlan = { projectId: first.plan.projectId, episodeId: first.plan.chapterId } as TimelineRenderPlan;
    const result = await queue.enqueueChapterScene({
      kind: "chapter-scene",
      job: sceneJob,
      dependencyJobIds: [first.job.jobId, second.job.jobId],
      plan: chapterPlan,
      currentShotSlots: shotSlots,
      sceneSegment: {
        sceneNo: 1,
        sceneName: "河雾矿奴",
        storyboardIds: ["sb-1", "sb-2"],
        frameRange: [0, 120],
        outputRelativePath: `exports/${first.plan.chapterId}/scenes/Sc01_test.mp4`,
      },
    });
    expect(result).toMatchObject({ accepted: true, job: { status: "ready" } });
    await queue.waitForIdle();
    expect(sceneRenders).toBe(1);
    // scene job 不新增章级 QC 回调（该回调仍按既有口径对 shot/chapter 触发）
    expect(chapterQcCalls).toBe(qcCallsAfterShots);
    expect(queue.getJob(sceneJob.jobId)).toMatchObject({
      status: "succeeded",
      outputPath: `exports/${first.plan.chapterId}/scenes/Sc01_test.mp4`,
    });
    // 同 identity 重复入队 → already-succeeded（分段身份哈希去重）
    const duplicate = await queue.enqueueChapterScene({
      kind: "chapter-scene",
      job: sceneJob,
      dependencyJobIds: [first.job.jobId, second.job.jobId],
      plan: chapterPlan,
      currentShotSlots: shotSlots,
      sceneSegment: {
        sceneNo: 1,
        sceneName: "河雾矿奴",
        storyboardIds: ["sb-1", "sb-2"],
        frameRange: [0, 120],
        outputRelativePath: `exports/${first.plan.chapterId}/scenes/Sc01_test.mp4`,
      },
    });
    expect(duplicate).toMatchObject({ accepted: false, reason: "already-succeeded" });
  });

  it("restores persisted chapter-scene items and drains them after restart", async () => {
    const persistence = new MemoryPersistence();
    const first = await makeInput(0);
    const succeededShot = { ...first, job: { ...first.job, status: "succeeded" as const, attempt: 1, progress: 1, startedAt: 110, completedAt: 120, outputPath: "outputs/a.mp4", evidencePath: "evidence/a.json" } };
    const sceneIdentity = {
      projectId: first.plan.projectId,
      target: { kind: "chapter-scene" as const, chapterId: first.plan.chapterId, editingProjectId: "editing-001", editingRevision: 1, sceneNo: 2 },
      inputHash: "c".repeat(64),
      bundleContentHash: "d".repeat(64),
      renderSettingsHash: await sha256CanonicalJson(first.plan.renderSettings),
    };
    const sceneJob: RemotionRenderJobV1 = {
      schemaVersion: 1,
      jobId: await createRemotionRenderJobId(sceneIdentity),
      ...sceneIdentity,
      templateVersion: "1.0.0",
      remotionVersion: "4.0.534",
      status: "ready",
      attempt: 0,
      progress: 0,
      createdAt: 100,
    };
    persistence.snapshot = {
      schemaVersion: 1,
      lastSeq: 1,
      activeProjectId: first.plan.projectId,
      activeChapterId: first.plan.chapterId,
      jobs: [
        succeededShot,
        {
          kind: "chapter-scene",
          job: sceneJob,
          dependencyJobIds: [first.job.jobId],
          plan: { projectId: first.plan.projectId, episodeId: first.plan.chapterId } as TimelineRenderPlan,
          currentShotSlots: [successSlot(succeededShot.job)],
          sceneSegment: {
            sceneNo: 2,
            sceneName: "客栈",
            storyboardIds: ["sb-3"],
            frameRange: [10, 20],
            outputRelativePath: "exports/chapter-001/scenes/Sc02_test.mp4",
          },
        },
      ],
      updatedAt: 110,
    };
    let drained = 0;
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      executor: {
        render: async () => { throw new Error("shot must not re-render"); },
        async renderChapterScene(input) {
          drained += 1;
          const job = queue.getJob(sceneJob.jobId)!;
          return {
            success: true,
            job: { ...job, status: "succeeded", attempt: 1, progress: 1, startedAt: 210, completedAt: 220, outputPath: input.sceneSegment.outputRelativePath, evidencePath: `${input.sceneSegment.outputRelativePath}.evidence.json` },
            evidence: {} as never,
          };
        },
        cancel: (jobId) => ({ success: true, jobId, canceled: true }),
      },
    });
    await queue.init();
    await queue.waitForIdle();
    expect(drained).toBe(1);
    expect(queue.getJob(sceneJob.jobId)?.status).toBe("succeeded");
  });

  it("recovers running jobs as ready so restart can drain them", async () => {
    const persistence = new MemoryPersistence();
    const input = await makeInput();
    const running = { ...input, job: { ...input.job, status: "running" as const, attempt: 1, startedAt: 110 } };
    persistence.snapshot = { schemaVersion: 1, lastSeq: 1, activeProjectId: "project-a", activeChapterId: "chapter-001", jobs: [running], updatedAt: 110 };
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      executor: { render: async () => { throw new Error("must not auto-render recovery"); }, cancel: (jobId) => ({ success: true, jobId, canceled: true }) },
    });
    await queue.init();
    expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "ready" });
    expect(queue.requestProjectSwitch("project-b")).toMatchObject({ allowed: true });
    await queue.retry(input.job.jobId);
    expect(queue.requestProjectSwitch("project-b")).toMatchObject({ allowed: false, code: "queued-jobs" });
  });

  it("does not allow a second project to claim the active scheduler", async () => {
    const persistence = new MemoryPersistence();
    const input = await makeInput();
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      executor: { render: async () => ({ success: false, jobId: input.job.jobId, canceled: false, error: "stop" }), cancel: (jobId) => ({ success: true, jobId, canceled: true }) },
    });
    await queue.enqueueShot(input);
    const other = await makeInput(0, "project-b");
    const result = await queue.enqueueShot(other);
    expect(result).toMatchObject({ accepted: false, reason: "blocked" });
  });

  it("rejects chapter dependencies that are missing instead of treating them as failed shots", async () => {
    const persistence = new MemoryPersistence();
    const input = await makeInput();
    const queue: RemotionRenderQueue = new RemotionRenderQueue({
      persistence,
      executor: {
        render: async () => ({ success: false, jobId: input.job.jobId, canceled: false, error: "fixture stop" }),
        cancel: (jobId) => ({ success: true, jobId, canceled: true }),
      },
    });
    await queue.enqueueShot(input);
    await queue.waitForIdle();
    const chapterIdentity = {
      projectId: input.plan.projectId,
      target: { kind: "chapter" as const, chapterId: input.plan.chapterId, editingProjectId: "editing-001", editingRevision: 1 },
      inputHash: "f".repeat(64),
      bundleContentHash: "d".repeat(64),
      renderSettingsHash: await sha256CanonicalJson(input.plan.renderSettings),
    };
    const chapter: RemotionRenderJobV1 = {
      schemaVersion: 1,
      jobId: await createRemotionRenderJobId(chapterIdentity),
      ...chapterIdentity,
      templateVersion: "1.0.0",
      remotionVersion: "4.0.534",
      status: "pending",
      attempt: 0,
      progress: 0,
      createdAt: 100,
    };
    const result = await queue.enqueueChapter({
      kind: "chapter",
      job: chapter,
      dependencyJobIds: ["missing-shot-job"],
    });
    expect(result).toMatchObject({ accepted: false, reason: "invalid" });
    if (!result.accepted && result.reason === "invalid") expect(result.message).toContain("不存在");
  });

  // U-P6-2 α:记录说 succeeded 但产物已被清空(chapter-001 十九镜 11-28 实况)——队列幂等判定
  // 此前只看 status,同 jobId 已 succeeded 即 already-succeeded 不重渲。装配点注入 outputExists
  // 探针后:探针说产物不在 → 视同 stale 允许重渲;探针缺席 = 原行为(测试夹具/旧装配不破)。
  describe("succeeded 去重前核产物仍在盘(outputExists 探针)", () => {
    // 取 queue 用 getter:executor 在 `const queue = new RemotionRenderQueue({...})` 的参数位构造,
    // 急切传 queue 会撞 TDZ;只在 render 被调用时才解引用。
    function shotExecutor(getQueue: () => RemotionRenderQueue, first: RemotionQueueShotInput, second: RemotionQueueShotInput, renders: string[]): RemotionQueueExecutor {
      return {
        async render(plan) {
          renders.push(plan.shot.shotId);
          const input = plan.shot.shotId === first.plan.shot.shotId ? first : second;
          return { success: true, slot: successSlot(getQueue().getJob(input.job.jobId)!) };
        },
        cancel: (jobId) => ({ success: true, jobId, canceled: true }),
      };
    }

    async function chapterIdentityOf(first: RemotionQueueShotInput, kind: "chapter" | "chapter-scene") {
      return {
        projectId: first.plan.projectId,
        target: kind === "chapter"
          ? { kind: "chapter" as const, chapterId: first.plan.chapterId, editingProjectId: "editing-001", editingRevision: 1 }
          : { kind: "chapter-scene" as const, chapterId: first.plan.chapterId, editingProjectId: "editing-001", editingRevision: 1, sceneNo: 1 },
        inputHash: kind === "chapter" ? "f".repeat(64) : "e".repeat(64),
        bundleContentHash: "d".repeat(64),
        renderSettingsHash: await sha256CanonicalJson(first.plan.renderSettings),
      };
    }

    async function makeChapterFixture(outputExists: RemotionQueueOptions["outputExists"]) {
      const persistence = new MemoryPersistence();
      const first = await makeInput(0);
      const second = await makeInput(1);
      const shotRenders: string[] = [];
      const chapterRenders: Array<{ plan: TimelineRenderPlan; currentShotSlots: readonly RemotionCurrentSlotV1[] }> = [];
      const queue: RemotionRenderQueue = new RemotionRenderQueue({
        persistence,
        now: () => 200,
        ...(outputExists ? { outputExists } : {}),
        executor: {
          ...shotExecutor(() => queue, first, second, shotRenders),
          async renderChapter(input) {
            const job = queue.getJobs({ projectId: input.plan.projectId, chapterId: input.plan.episodeId })
              .find((candidate) => candidate.target.kind === "chapter");
            if (!job) throw new Error("chapter job fixture missing");
            chapterRenders.push({ plan: input.plan, currentShotSlots: input.currentShotSlots });
            return { success: true, slot: successChapterSlot(job) };
          },
        },
      });
      await queue.enqueueShot(first);
      await queue.enqueueShot(second);
      await queue.waitForIdle();
      const chapterIdentity = await chapterIdentityOf(first, "chapter");
      const chapter: RemotionRenderJobV1 = {
        schemaVersion: 1,
        jobId: await createRemotionRenderJobId(chapterIdentity),
        ...chapterIdentity,
        templateVersion: "1.0.0",
        remotionVersion: "4.0.534",
        status: "pending",
        attempt: 0,
        progress: 0,
        createdAt: 100,
      };
      const shotSlots = [successSlot(queue.getJob(first.job.jobId)!), successSlot(queue.getJob(second.job.jobId)!)];
      const chapterPlan = { projectId: first.plan.projectId, episodeId: first.plan.chapterId } as TimelineRenderPlan;
      const dependencyJobIds = [first.job.jobId, second.job.jobId];
      const enqueueChapter = (plan: TimelineRenderPlan = chapterPlan, currentShotSlots: RemotionCurrentSlotV1[] = shotSlots) =>
        queue.enqueueChapter({ kind: "chapter", job: chapter, dependencyJobIds, plan, currentShotSlots });
      // 契约里 plan/currentShotSlots 是可选字段(remotion-queue-contract.ts:45-46):不带它们入队的路径
      const enqueueChapterBare = () => queue.enqueueChapter({ kind: "chapter", job: chapter, dependencyJobIds });
      /** 最近一次落盘的章存量件(事件日志是队列的持久真源)。 */
      const lastStoredChapterItem = () => {
        const event = [...persistence.events].reverse().find((candidate) => candidate.item.job.jobId === chapter.jobId);
        if (!event || event.item.kind !== "chapter") throw new Error("chapter 存量件缺失");
        return event.item;
      };
      return { persistence, queue, first, second, chapter, chapterPlan, shotSlots, chapterRenders, shotRenders, enqueueChapter, enqueueChapterBare, lastStoredChapterItem };
    }

    it("恢复的 succeeded shot 记录 + 探针说产物不在 → 不再 already-succeeded,视同 stale 重渲", async () => {
      const persistence = new MemoryPersistence();
      const input = await makeInput();
      // 真机同款:记录(current.json)说 succeeded,产物 current.mp4 已被清空
      const succeeded = {
        ...input,
        job: {
          ...input.job,
          status: "succeeded" as const,
          attempt: 1,
          progress: 1,
          startedAt: 110,
          completedAt: 120,
          outputPath: "outputs/shots/chapter-001/shot-001/current.mp4",
          evidencePath: "evidence/shots/chapter-001/shot-001/current.json",
        },
      };
      persistence.snapshot = { schemaVersion: 1, lastSeq: 1, activeProjectId: "project-a", activeChapterId: "chapter-001", jobs: [succeeded], updatedAt: 120 };
      const probed: Array<{ relativePath: string | undefined; jobId: string | undefined; kind: string | undefined }> = [];
      const renders: string[] = [];
      const queue: RemotionRenderQueue = new RemotionRenderQueue({
        persistence,
        now: () => 200,
        outputExists: (relativePath, job) => {
          probed.push({ relativePath, jobId: job.jobId, kind: job.target.kind });
          return false;
        },
        executor: shotExecutor(() => queue, input, input, renders),
      });
      const result = await queue.enqueueShot(input);
      expect(result).toMatchObject({ accepted: true, reused: false, job: { jobId: input.job.jobId, status: "ready", attempt: 1 } });
      await queue.waitForIdle();
      expect(renders).toHaveLength(1);
      expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
      // 探针只拿 succeeded 记录的 outputPath 与该 job 本身(装配点按 job 种类/projectId 选根)
      expect(probed).toEqual([{ relativePath: "outputs/shots/chapter-001/shot-001/current.mp4", jobId: input.job.jobId, kind: "shot" }]);
    });

    it("探针在场、产物缺失时同镜再次入队仍只重渲一次(重渲期间 duplicate-active)", async () => {
      const persistence = new MemoryPersistence();
      const input = await makeInput();
      const renders: string[] = [];
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const queue: RemotionRenderQueue = new RemotionRenderQueue({
        persistence,
        now: () => 200,
        outputExists: () => false,
        executor: {
          async render(plan) {
            renders.push(plan.shot.shotId);
            if (renders.length === 2) await gate;
            return { success: true, slot: successSlot(queue.getJob(input.job.jobId)!) };
          },
          cancel: (jobId) => ({ success: true, jobId, canceled: true }),
        },
      });
      expect((await queue.enqueueShot(input)).accepted).toBe(true);
      await queue.waitForIdle();
      expect(await queue.enqueueShot(input)).toMatchObject({ accepted: true, reused: false });
      const rendering = queue.getJob(input.job.jobId)!.status;
      // 重渲已排起(ready/queued/running 任一)时再入队 → duplicate-active,不得再排一次
      expect(await queue.enqueueShot(input)).toMatchObject({ accepted: false, reason: "duplicate-active" });
      expect(["ready", "queued", "running"]).toContain(rendering);
      release();
      await queue.waitForIdle();
      expect(renders).toHaveLength(2);
      expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
    });

    it("探针缺席 → succeeded 去重行为不变(already-succeeded,零重渲)", async () => {
      const persistence = new MemoryPersistence();
      const input = await makeInput();
      const renders: string[] = [];
      const queue: RemotionRenderQueue = new RemotionRenderQueue({ persistence, executor: shotExecutor(() => queue, input, input, renders) });
      expect((await queue.enqueueShot(input)).accepted).toBe(true);
      await queue.waitForIdle();
      expect(await queue.enqueueShot(input)).toMatchObject({ accepted: false, reason: "already-succeeded", job: { status: "succeeded", attempt: 1 } });
      await queue.waitForIdle();
      expect(renders).toHaveLength(1);
      expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "succeeded", attempt: 1 });
    });

    it("探针在场且产物仍在 → 仍 already-succeeded(探针拿到记录里的 outputPath)", async () => {
      const persistence = new MemoryPersistence();
      const input = await makeInput();
      const renders: string[] = [];
      const probed: string[] = [];
      const queue: RemotionRenderQueue = new RemotionRenderQueue({
        persistence,
        outputExists: (relativePath) => { probed.push(relativePath); return true; },
        executor: shotExecutor(() => queue, input, input, renders),
      });
      expect((await queue.enqueueShot(input)).accepted).toBe(true);
      await queue.waitForIdle();
      const succeededOutput = queue.getJob(input.job.jobId)!.outputPath!;
      expect(await queue.enqueueShot(input)).toMatchObject({ accepted: false, reason: "already-succeeded", job: { status: "succeeded", attempt: 1 } });
      await queue.waitForIdle();
      expect(renders).toHaveLength(1);
      expect(probed).toEqual([succeededOutput]);
    });

    it("探针抛错 → 按产物仍在处理(仍 already-succeeded),不崩不误触重渲", async () => {
      const persistence = new MemoryPersistence();
      const input = await makeInput();
      const renders: string[] = [];
      const queue: RemotionRenderQueue = new RemotionRenderQueue({
        persistence,
        outputExists: () => { throw new Error("probe boom"); },
        executor: shotExecutor(() => queue, input, input, renders),
      });
      expect((await queue.enqueueShot(input)).accepted).toBe(true);
      await queue.waitForIdle();
      await expect(queue.enqueueShot(input)).resolves.toMatchObject({ accepted: false, reason: "already-succeeded" });
      await queue.waitForIdle();
      expect(renders).toHaveLength(1);
    });

    it("同 jobId 绑了不同 identity(即使探针说产物不在)→ 仍 invalid,不重渲", async () => {
      const persistence = new MemoryPersistence();
      const input = await makeInput();
      const renders: string[] = [];
      const queue: RemotionRenderQueue = new RemotionRenderQueue({
        persistence,
        outputExists: () => false,
        executor: shotExecutor(() => queue, input, input, renders),
      });
      expect((await queue.enqueueShot(input)).accepted).toBe(true);
      await queue.waitForIdle();
      const forged = { ...input, job: { ...input.job, inputHash: "a".repeat(64) } };
      await expect(queue.enqueueShot(forged)).resolves.toMatchObject({ accepted: false, reason: "invalid" });
      await queue.waitForIdle();
      expect(renders).toHaveLength(1);
      expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "succeeded", inputHash: input.job.inputHash });
    });

    it("succeeded chapter 产物缺失 + 依赖齐 → accepted,并用本次入队的 plan/slots 重渲", async () => {
      const fx = await makeChapterFixture(() => false);
      expect(await fx.enqueueChapter()).toMatchObject({ accepted: true, job: { status: "ready" } });
      await fx.queue.waitForIdle();
      expect(fx.chapterRenders).toHaveLength(1);
      expect(fx.queue.getJob(fx.chapter.jobId)).toMatchObject({ status: "succeeded", attempt: 1 });
      const freshPlan = { projectId: fx.first.plan.projectId, episodeId: fx.first.plan.chapterId } as TimelineRenderPlan;
      const freshSlots = fx.shotSlots.map((slot) => ({ ...slot }));
      expect(await fx.enqueueChapter(freshPlan, freshSlots)).toMatchObject({ accepted: true, reused: false, job: { jobId: fx.chapter.jobId, status: "ready", attempt: 1 } });
      await fx.queue.waitForIdle();
      expect(fx.chapterRenders).toHaveLength(2);
      expect(fx.chapterRenders[1]!.plan).toBe(freshPlan);
      expect(fx.chapterRenders[1]!.currentShotSlots).toBe(freshSlots);
      expect(fx.queue.getJob(fx.chapter.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
    });

    it("succeeded chapter 产物缺失 + 依赖 shot 未齐 → accepted 转 blocked,依赖齐后自动重渲", async () => {
      const fx = await makeChapterFixture(() => false);
      await fx.enqueueChapter();
      await fx.queue.waitForIdle();
      expect(fx.chapterRenders).toHaveLength(1);
      expect(await fx.queue.markStale(fx.first.job.jobId, "fixture 失效")).toBe(true);
      expect(await fx.enqueueChapter()).toMatchObject({
        accepted: true,
        reused: false,
        job: { jobId: fx.chapter.jobId, status: "blocked", error: { code: "chapter-dependency-failed" } },
      });
      await fx.queue.waitForIdle();
      expect(fx.chapterRenders).toHaveLength(1);
      expect(await fx.queue.retry(fx.first.job.jobId)).toMatchObject({ accepted: true });
      await fx.queue.waitForIdle();
      expect(fx.chapterRenders).toHaveLength(2);
      expect(fx.queue.getJob(fx.chapter.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
    });

    it("succeeded chapter 产物缺失 + 依赖未齐 + 不带 plan/slots 入队 → blocked 且存量 plan/slots 回填,依赖齐后自动渲成", async () => {
      const fx = await makeChapterFixture(() => false);
      await fx.enqueueChapter();
      await fx.queue.waitForIdle();
      expect(fx.chapterRenders).toHaveLength(1);
      expect(await fx.queue.markStale(fx.first.job.jobId, "fixture 失效")).toBe(true);
      const result = await fx.enqueueChapterBare();
      expect(result).toMatchObject({
        accepted: true,
        reused: false,
        job: { jobId: fx.chapter.jobId, status: "blocked", error: { code: "chapter-dependency-failed" } },
      });
      // 本次入参不带 plan/slots,不得把存量件里的渲染输入抹成 undefined(抹掉后该 jobId 之后永久渲不出)
      const stored = fx.lastStoredChapterItem();
      expect(stored.plan).toBe(fx.chapterPlan);
      expect(stored.currentShotSlots).toBe(fx.shotSlots);
      await fx.queue.waitForIdle();
      expect(fx.chapterRenders).toHaveLength(1);
      expect(await fx.queue.retry(fx.first.job.jobId)).toMatchObject({ accepted: true });
      await fx.queue.waitForIdle();
      expect(fx.chapterRenders).toHaveLength(2);
      expect(fx.chapterRenders[1]!.plan).toBe(fx.chapterPlan);
      expect(fx.queue.getJob(fx.chapter.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
    });

    it("章复活落 blocked 时不挂已知不存在的产物路径(outputPath/evidencePath 自中间态摘掉),渲成后由新产物重新绑定", async () => {
      const fx = await makeChapterFixture(() => false);
      await fx.enqueueChapter();
      await fx.queue.waitForIdle();
      const succeededOutputPath = fx.queue.getJob(fx.chapter.jobId)?.outputPath;
      expect(succeededOutputPath).toBeDefined();
      await fx.queue.markStale(fx.first.job.jobId, "fixture 失效");
      const result = await fx.enqueueChapterBare();
      if (!result.accepted) throw new Error("expected revived chapter to be accepted");
      expect(result.job).toMatchObject({ status: "blocked" });
      expect(result.job.outputPath).toBeUndefined();
      expect(result.job.evidencePath).toBeUndefined();
      expect(fx.queue.getJob(fx.chapter.jobId)?.outputPath).toBeUndefined();
      expect(fx.queue.getJob(fx.chapter.jobId)?.evidencePath).toBeUndefined();
      expect(fx.lastStoredChapterItem().job.outputPath).toBeUndefined();
      await fx.queue.retry(fx.first.job.jobId);
      await fx.queue.waitForIdle();
      expect(fx.chapterRenders).toHaveLength(2);
      expect(fx.queue.getJob(fx.chapter.jobId)).toMatchObject({ status: "succeeded", attempt: 2, outputPath: succeededOutputPath });
    });

    it("真探针闭环:记录 succeeded 而文件不在→复活→渲染落盘→再入队 already-succeeded→删文件→再复活→重启后仍去重", async () => {
      const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "queue-output-loop-"));
      try {
        const persistence = new MemoryPersistence();
        const input = await makeInput();
        const relativeOutput = "outputs/shots/chapter-001/shot-001/current.mp4";
        // 真机同款:记录(current.json)说 succeeded,产物已被清空
        persistence.snapshot = {
          schemaVersion: 1,
          lastSeq: 1,
          activeProjectId: "project-a",
          activeChapterId: "chapter-001",
          jobs: [{
            ...input,
            job: { ...input.job, status: "succeeded", attempt: 1, progress: 1, startedAt: 110, completedAt: 120, outputPath: relativeOutput, evidencePath: "evidence/shots/chapter-001/shot-001/current.json" },
          }],
          updatedAt: 120,
        };
        // 渲染器落盘同款根:<项目根>/remotion/<slot.outputPath>
        const outputAbsolute = path.join(dataRoot, "project-a", "remotion", relativeOutput);
        expect(fs.existsSync(outputAbsolute)).toBe(false);
        const outputExists = createRemotionQueueOutputExistsProbe((projectId) => path.join(dataRoot, projectId));
        let renderCount = 0;
        const queue: RemotionRenderQueue = new RemotionRenderQueue({
          persistence,
          now: () => 200,
          outputExists,
          executor: {
            async render() {
              renderCount += 1;
              const slot = successSlot(queue.getJob(input.job.jobId)!);
              expect(path.join(dataRoot, "project-a", "remotion", slot.outputPath)).toBe(outputAbsolute);
              fs.mkdirSync(path.dirname(outputAbsolute), { recursive: true });
              fs.writeFileSync(outputAbsolute, "mp4", "utf8");
              return { success: true, slot };
            },
            cancel: (jobId) => ({ success: true, jobId, canceled: true }),
          },
        });
        // ① 记录成功、文件不在 → 复活
        expect(await queue.enqueueShot(input)).toMatchObject({ accepted: true, reused: false, job: { status: "ready" } });
        await queue.waitForIdle();
        expect(renderCount).toBe(1);
        expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
        // ② 产物已落盘 → 回到幂等去重,不重渲
        expect(await queue.enqueueShot(input)).toMatchObject({ accepted: false, reason: "already-succeeded", job: { attempt: 2 } });
        expect(await queue.retry(input.job.jobId)).toMatchObject({ accepted: false, reason: "already-succeeded" });
        await queue.waitForIdle();
        expect(renderCount).toBe(1);
        // ③ 产物再次被清 → 再次复活(attempt 续增)
        fs.rmSync(outputAbsolute);
        expect(await queue.enqueueShot(input)).toMatchObject({ accepted: true, reused: false, job: { status: "ready" } });
        await queue.waitForIdle();
        expect(renderCount).toBe(2);
        expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "succeeded", attempt: 3 });
        // ④ 模拟重启:同持久化重建队列,产物在盘 → 仍 already-succeeded
        const restarted = new RemotionRenderQueue({
          persistence: {
            load: async () => ({ snapshot: persistence.snapshot, events: persistence.events }),
            append: (event) => persistence.append(event),
            writeSnapshot: (snapshot) => persistence.writeSnapshot(snapshot),
          },
          outputExists,
          executor: { render: async () => { throw new Error("产物在盘不得重渲"); }, cancel: (jobId) => ({ success: true, jobId, canceled: true }) },
        });
        await restarted.init();
        expect(restarted.getJob(input.job.jobId)).toMatchObject({ status: "succeeded", attempt: 3 });
        expect(await restarted.enqueueShot(input)).toMatchObject({ accepted: false, reason: "already-succeeded" });
      } finally {
        fs.rmSync(dataRoot, { recursive: true, force: true });
      }
    });

    // U-P6-2 α 收尾:三处 enqueue 已核「记录 succeeded 但产物不在→允许重渲」,但 retry() 对 succeeded
    // 仍直接回 already-succeeded、不过探针——用户显式重试一个产物已丢的 succeeded job 会被拒。
    // 改法:retry 在 already-succeeded 返回前走同一探针,缺产物则同 enqueue 的复活语义;探针缺席=原行为。
    describe("retry 接探针(显式重试「记录 succeeded 但产物已不在盘」的 job)", () => {
      const restoredSucceededShot = (input: RemotionQueueShotInput) => ({
        ...input,
        // 真机同款:记录(current.json)说 succeeded,产物 current.mp4 已被清空
        job: {
          ...input.job,
          status: "succeeded" as const,
          attempt: 1,
          progress: 1,
          startedAt: 110,
          completedAt: 120,
          outputPath: "outputs/shots/chapter-001/shot-001/current.mp4",
          evidencePath: "evidence/shots/chapter-001/shot-001/current.json",
        },
      });

      it("恢复的 succeeded shot 记录 + 探针说产物不在 → retry 不再 already-succeeded:复活重渲一次(attempt+1),探针拿到记录里的 outputPath", async () => {
        const persistence = new MemoryPersistence();
        const input = await makeInput();
        persistence.snapshot = { schemaVersion: 1, lastSeq: 1, activeProjectId: "project-a", activeChapterId: "chapter-001", jobs: [restoredSucceededShot(input)], updatedAt: 120 };
        const probed: Array<{ relativePath: string | undefined; jobId: string | undefined; kind: string | undefined }> = [];
        const renders: string[] = [];
        const queue: RemotionRenderQueue = new RemotionRenderQueue({
          persistence,
          now: () => 200,
          outputExists: (relativePath, job) => {
            probed.push({ relativePath, jobId: job.jobId, kind: job.target.kind });
            return false;
          },
          executor: shotExecutor(() => queue, input, input, renders),
        });
        const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
        try {
          const result = await queue.retry(input.job.jobId);
          // 与 enqueueShot 复活同形:ready、attempt 不变(起跑转 queued 时才 +1)、已丢的产物路径自中间态摘掉
          expect(result).toMatchObject({ accepted: true, reused: false, job: { jobId: input.job.jobId, status: "ready", attempt: 1 } });
          if (!result.accepted) throw new Error("expected revived shot to be accepted");
          expect(result.job.outputPath).toBeUndefined();
          expect(result.job.evidencePath).toBeUndefined();
          await queue.waitForIdle();
          expect(renders).toEqual([input.plan.shot.shotId]);
          expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
          expect(queue.getJob(input.job.jobId)?.outputPath).toBe("outputs/shots/chapter-001/shot-001/current.mp4");
          // 探针只拿 succeeded 记录的 outputPath 与该 job 本身(与 enqueueShot 复活同一探针口)
          expect(probed).toEqual([{ relativePath: "outputs/shots/chapter-001/shot-001/current.mp4", jobId: input.job.jobId, kind: "shot" }]);
          // 重渲原因留痕(与 enqueue 复活同一条日志)
          expect(warned.mock.calls.flat().join("\n")).toContain("succeeded job 产物已不在盘,视同 stale 重渲");
        } finally {
          warned.mockRestore();
        }
      });

      it("探针缺席 → retry 对 succeeded 仍 already-succeeded(原行为:零重渲)", async () => {
        const persistence = new MemoryPersistence();
        const input = await makeInput();
        const renders: string[] = [];
        const queue: RemotionRenderQueue = new RemotionRenderQueue({ persistence, executor: shotExecutor(() => queue, input, input, renders) });
        expect((await queue.enqueueShot(input)).accepted).toBe(true);
        await queue.waitForIdle();
        expect(await queue.retry(input.job.jobId)).toMatchObject({ accepted: false, reason: "already-succeeded", job: { status: "succeeded", attempt: 1 } });
        await queue.waitForIdle();
        expect(renders).toHaveLength(1);
      });

      it("探针在场但产物仍在 / 探针抛错 → retry 仍 already-succeeded(不误触重渲)", async () => {
        for (const outputExists of [() => true, () => { throw new Error("probe boom"); }] as Array<RemotionQueueOptions["outputExists"]>) {
          const persistence = new MemoryPersistence();
          const input = await makeInput();
          const renders: string[] = [];
          const queue: RemotionRenderQueue = new RemotionRenderQueue({ persistence, outputExists, executor: shotExecutor(() => queue, input, input, renders) });
          expect((await queue.enqueueShot(input)).accepted).toBe(true);
          await queue.waitForIdle();
          expect(await queue.retry(input.job.jobId)).toMatchObject({ accepted: false, reason: "already-succeeded", job: { status: "succeeded", attempt: 1 } });
          await queue.waitForIdle();
          expect(renders).toHaveLength(1);
        }
      });

      it("复活重渲期间再 retry → duplicate-active,只重渲一次", async () => {
        const persistence = new MemoryPersistence();
        const input = await makeInput();
        const renders: string[] = [];
        let release: () => void = () => {};
        const gate = new Promise<void>((resolve) => { release = resolve; });
        const queue: RemotionRenderQueue = new RemotionRenderQueue({
          persistence,
          now: () => 200,
          outputExists: () => false,
          executor: {
            async render(plan) {
              renders.push(plan.shot.shotId);
              if (renders.length === 2) await gate;
              return { success: true, slot: successSlot(queue.getJob(input.job.jobId)!) };
            },
            cancel: (jobId) => ({ success: true, jobId, canceled: true }),
          },
        });
        expect((await queue.enqueueShot(input)).accepted).toBe(true);
        await queue.waitForIdle();
        expect(await queue.retry(input.job.jobId)).toMatchObject({ accepted: true, reused: false });
        // 重渲已排起(ready/queued/running 任一)时再 retry → duplicate-active,不得再排一次
        expect(await queue.retry(input.job.jobId)).toMatchObject({ accepted: false, reason: "duplicate-active" });
        release();
        await queue.waitForIdle();
        expect(renders).toHaveLength(2);
        expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
      });

      it("succeeded chapter 产物缺失 + 依赖齐 → retry accepted,用存量 plan/slots 重渲(attempt+1)", async () => {
        const fx = await makeChapterFixture(() => false);
        await fx.enqueueChapter();
        await fx.queue.waitForIdle();
        expect(fx.queue.getJob(fx.chapter.jobId)).toMatchObject({ status: "succeeded", attempt: 1 });
        expect(await fx.queue.retry(fx.chapter.jobId)).toMatchObject({ accepted: true, reused: false, job: { jobId: fx.chapter.jobId, status: "ready", attempt: 1 } });
        await fx.queue.waitForIdle();
        expect(fx.chapterRenders).toHaveLength(2);
        // retry 只有 jobId 可用:渲染输入取存量件里的 plan/slots,不得抹空
        expect(fx.chapterRenders[1]!.plan).toBe(fx.chapterPlan);
        expect(fx.chapterRenders[1]!.currentShotSlots).toBe(fx.shotSlots);
        expect(fx.queue.getJob(fx.chapter.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
      });

      it("succeeded chapter 产物缺失 + 依赖 shot 已失效 → retry accepted 转 blocked(不挂已丢的产物路径),依赖重试成功后自动重渲", async () => {
        const fx = await makeChapterFixture(() => false);
        await fx.enqueueChapter();
        await fx.queue.waitForIdle();
        expect(await fx.queue.markStale(fx.first.job.jobId, "fixture 失效")).toBe(true);
        const result = await fx.queue.retry(fx.chapter.jobId);
        if (!result.accepted) throw new Error("expected revived chapter to be accepted");
        expect(result.job).toMatchObject({ jobId: fx.chapter.jobId, status: "blocked", error: { code: "chapter-dependency-failed" } });
        expect(result.job.outputPath).toBeUndefined();
        expect(result.job.evidencePath).toBeUndefined();
        expect(fx.lastStoredChapterItem().plan).toBe(fx.chapterPlan);
        expect(fx.lastStoredChapterItem().currentShotSlots).toBe(fx.shotSlots);
        await fx.queue.waitForIdle();
        expect(fx.chapterRenders).toHaveLength(1);
        expect(await fx.queue.retry(fx.first.job.jobId)).toMatchObject({ accepted: true });
        await fx.queue.waitForIdle();
        expect(fx.chapterRenders).toHaveLength(2);
        expect(fx.queue.getJob(fx.chapter.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
      });

      it("succeeded chapter 产物仍在(或探针缺席)→ retry 仍 already-succeeded", async () => {
        for (const outputExists of [() => true, undefined] as Array<RemotionQueueOptions["outputExists"]>) {
          const fx = await makeChapterFixture(outputExists);
          await fx.enqueueChapter();
          await fx.queue.waitForIdle();
          expect(await fx.queue.retry(fx.chapter.jobId)).toMatchObject({ accepted: false, reason: "already-succeeded", job: { jobId: fx.chapter.jobId, status: "succeeded", attempt: 1 } });
          await fx.queue.waitForIdle();
          expect(fx.chapterRenders).toHaveLength(1);
        }
      });

      it("succeeded chapter-scene 产物缺失 → retry accepted 重渲(attempt+1),存量 sceneSegment/plan/slots 原样再交渲染器", async () => {
        const persistence = new MemoryPersistence();
        const first = await makeInput(0);
        const second = await makeInput(1);
        let sceneRenders = 0;
        const seen: Array<{ plan: unknown; slots: unknown; segment: unknown }> = [];
        const queue: RemotionRenderQueue = new RemotionRenderQueue({
          persistence,
          now: () => 200,
          outputExists: () => false,
          executor: {
            ...shotExecutor(() => queue, first, second, []),
            async renderChapterScene(input) {
              sceneRenders += 1;
              seen.push({ plan: input.plan, slots: input.currentShotSlots, segment: input.sceneSegment });
              const job = queue.getJobs({ projectId: input.plan.projectId, chapterId: input.plan.episodeId })
                .find((candidate) => candidate.target.kind === "chapter-scene")!;
              return {
                success: true,
                job: { ...job, status: "succeeded", attempt: Math.max(1, job.attempt), progress: 1, startedAt: 210, completedAt: 220, outputPath: input.sceneSegment.outputRelativePath, evidencePath: `${input.sceneSegment.outputRelativePath}.evidence.json` },
                evidence: {} as never,
              };
            },
          },
        });
        await queue.enqueueShot(first);
        await queue.enqueueShot(second);
        await queue.waitForIdle();
        const sceneIdentity = await chapterIdentityOf(first, "chapter-scene");
        const sceneJob: RemotionRenderJobV1 = {
          schemaVersion: 1,
          jobId: await createRemotionRenderJobId(sceneIdentity),
          ...sceneIdentity,
          templateVersion: "1.0.0",
          remotionVersion: "4.0.534",
          status: "pending",
          attempt: 0,
          progress: 0,
          createdAt: 100,
        };
        const sceneInput: RemotionQueueChapterSceneInput = {
          kind: "chapter-scene",
          job: sceneJob,
          dependencyJobIds: [first.job.jobId, second.job.jobId],
          plan: { projectId: first.plan.projectId, episodeId: first.plan.chapterId } as TimelineRenderPlan,
          currentShotSlots: [successSlot(queue.getJob(first.job.jobId)!), successSlot(queue.getJob(second.job.jobId)!)],
          sceneSegment: { sceneNo: 1, sceneName: "河雾矿奴", storyboardIds: ["sb-1", "sb-2"], frameRange: [0, 120], outputRelativePath: `exports/${first.plan.chapterId}/scenes/Sc01_test.mp4` },
        };
        expect(await queue.enqueueChapterScene(sceneInput)).toMatchObject({ accepted: true, job: { status: "ready" } });
        await queue.waitForIdle();
        expect(sceneRenders).toBe(1);
        expect(await queue.retry(sceneJob.jobId)).toMatchObject({ accepted: true, reused: false, job: { jobId: sceneJob.jobId, status: "ready", attempt: 1 } });
        await queue.waitForIdle();
        expect(sceneRenders).toBe(2);
        expect(seen).toHaveLength(2);
        expect(seen[1]).toEqual(seen[0]);
        expect(seen[1]).toMatchObject({ segment: { sceneNo: 1, outputRelativePath: `exports/${first.plan.chapterId}/scenes/Sc01_test.mp4` } });
        expect(queue.getJob(sceneJob.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
      });

      it("真探针闭环(retry 口):记录 succeeded 而文件不在 → retry 复活重渲落盘 → 再 retry already-succeeded", async () => {
        const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "queue-retry-loop-"));
        try {
          const persistence = new MemoryPersistence();
          const input = await makeInput();
          const relativeOutput = "outputs/shots/chapter-001/shot-001/current.mp4";
          persistence.snapshot = { schemaVersion: 1, lastSeq: 1, activeProjectId: "project-a", activeChapterId: "chapter-001", jobs: [restoredSucceededShot(input)], updatedAt: 120 };
          const outputAbsolute = path.join(dataRoot, "project-a", "remotion", relativeOutput);
          expect(fs.existsSync(outputAbsolute)).toBe(false);
          let renderCount = 0;
          const queue: RemotionRenderQueue = new RemotionRenderQueue({
            persistence,
            now: () => 200,
            outputExists: createRemotionQueueOutputExistsProbe((projectId) => path.join(dataRoot, projectId)),
            executor: {
              async render() {
                renderCount += 1;
                const slot = successSlot(queue.getJob(input.job.jobId)!);
                fs.mkdirSync(path.dirname(outputAbsolute), { recursive: true });
                fs.writeFileSync(outputAbsolute, "mp4", "utf8");
                return { success: true, slot };
              },
              cancel: (jobId) => ({ success: true, jobId, canceled: true }),
            },
          });
          vi.spyOn(console, "warn").mockImplementation(() => {});
          // ① 记录成功、文件不在 → retry 复活
          expect(await queue.retry(input.job.jobId)).toMatchObject({ accepted: true, reused: false, job: { status: "ready" } });
          await queue.waitForIdle();
          expect(renderCount).toBe(1);
          expect(queue.getJob(input.job.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
          // ② 产物已落盘 → 回到幂等去重,retry 也不再重渲
          expect(await queue.retry(input.job.jobId)).toMatchObject({ accepted: false, reason: "already-succeeded", job: { attempt: 2 } });
          await queue.waitForIdle();
          expect(renderCount).toBe(1);
        } finally {
          vi.restoreAllMocks();
          fs.rmSync(dataRoot, { recursive: true, force: true });
        }
      });
    });

    it("succeeded chapter 产物仍在(或探针缺席)→ 仍 already-succeeded", async () => {
      for (const outputExists of [() => true, undefined] as Array<RemotionQueueOptions["outputExists"]>) {
        const fx = await makeChapterFixture(outputExists);
        await fx.enqueueChapter();
        await fx.queue.waitForIdle();
        expect(await fx.enqueueChapter()).toMatchObject({ accepted: false, reason: "already-succeeded", job: { jobId: fx.chapter.jobId, status: "succeeded", attempt: 1 } });
        await fx.queue.waitForIdle();
        expect(fx.chapterRenders).toHaveLength(1);
      }
    });

    it("succeeded chapter-scene 产物缺失 → accepted 重渲(attempt+1)", async () => {
      const persistence = new MemoryPersistence();
      const first = await makeInput(0);
      const second = await makeInput(1);
      let sceneRenders = 0;
      const probed: string[] = [];
      const queue: RemotionRenderQueue = new RemotionRenderQueue({
        persistence,
        now: () => 200,
        outputExists: (relativePath) => { probed.push(relativePath); return false; },
        executor: {
          ...shotExecutor(() => queue, first, second, []),
          async renderChapterScene(input) {
            sceneRenders += 1;
            const job = queue.getJobs({ projectId: input.plan.projectId, chapterId: input.plan.episodeId })
              .find((candidate) => candidate.target.kind === "chapter-scene")!;
            return {
              success: true,
              job: { ...job, status: "succeeded", attempt: Math.max(1, job.attempt), progress: 1, startedAt: 210, completedAt: 220, outputPath: input.sceneSegment.outputRelativePath, evidencePath: `${input.sceneSegment.outputRelativePath}.evidence.json` },
              evidence: {} as never,
            };
          },
        },
      });
      await queue.enqueueShot(first);
      await queue.enqueueShot(second);
      await queue.waitForIdle();
      const sceneIdentity = await chapterIdentityOf(first, "chapter-scene");
      const sceneJob: RemotionRenderJobV1 = {
        schemaVersion: 1,
        jobId: await createRemotionRenderJobId(sceneIdentity),
        ...sceneIdentity,
        templateVersion: "1.0.0",
        remotionVersion: "4.0.534",
        status: "pending",
        attempt: 0,
        progress: 0,
        createdAt: 100,
      };
      const sceneInput: RemotionQueueChapterSceneInput = {
        kind: "chapter-scene",
        job: sceneJob,
        dependencyJobIds: [first.job.jobId, second.job.jobId],
        plan: { projectId: first.plan.projectId, episodeId: first.plan.chapterId } as TimelineRenderPlan,
        currentShotSlots: [successSlot(queue.getJob(first.job.jobId)!), successSlot(queue.getJob(second.job.jobId)!)],
        sceneSegment: {
          sceneNo: 1,
          sceneName: "河雾矿奴",
          storyboardIds: ["sb-1", "sb-2"],
          frameRange: [0, 120],
          outputRelativePath: `exports/${first.plan.chapterId}/scenes/Sc01_test.mp4`,
        },
      };
      expect(await queue.enqueueChapterScene(sceneInput)).toMatchObject({ accepted: true, job: { status: "ready" } });
      await queue.waitForIdle();
      expect(sceneRenders).toBe(1);
      expect(await queue.enqueueChapterScene(sceneInput)).toMatchObject({ accepted: true, reused: false, job: { jobId: sceneJob.jobId, status: "ready", attempt: 1 } });
      await queue.waitForIdle();
      expect(sceneRenders).toBe(2);
      expect(queue.getJob(sceneJob.jobId)).toMatchObject({ status: "succeeded", attempt: 2 });
      expect(probed).toEqual([`exports/${first.plan.chapterId}/scenes/Sc01_test.mp4`]);
    });

    it("装配探针按 job 种类选根:shot/chapter 相对 <项目根>/remotion,chapter-scene 相对项目根", async () => {
      const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "queue-output-exists-"));
      try {
        const probe = createRemotionQueueOutputExistsProbe((projectId) => path.join(dataRoot, projectId));
        const shot = await makeInput();
        const shotJob: RemotionRenderJobV1 = { ...shot.job, status: "succeeded", outputPath: "outputs/shots/chapter-001/shot-001/current.mp4" };
        const chapterJob: RemotionRenderJobV1 = {
          ...shot.job,
          target: { kind: "chapter", chapterId: "chapter-001", editingProjectId: "editing-001", editingRevision: 1 },
          status: "succeeded",
          outputPath: "outputs/chapters/chapter-001/current.mp4",
        };
        const sceneJob: RemotionRenderJobV1 = {
          ...shot.job,
          target: { kind: "chapter-scene", chapterId: "chapter-001", editingProjectId: "editing-001", editingRevision: 1, sceneNo: 1 },
          status: "succeeded",
          outputPath: "exports/chapter-001/scenes/Sc01.mp4",
        };
        const touch = (relative: string) => {
          const absolute = path.join(dataRoot, relative);
          fs.mkdirSync(path.dirname(absolute), { recursive: true });
          fs.writeFileSync(absolute, "x", "utf8");
        };
        expect(probe(shotJob.outputPath!, shotJob)).toBe(false);
        touch("project-a/remotion/outputs/shots/chapter-001/shot-001/current.mp4");
        expect(probe(shotJob.outputPath!, shotJob)).toBe(true);
        // chapter-scene 产物只认项目根(渲染器落 projectRoot/exports/...),不在 remotion 子根下
        expect(probe(sceneJob.outputPath!, sceneJob)).toBe(false);
        touch("project-a/exports/chapter-001/scenes/Sc01.mp4");
        expect(probe(sceneJob.outputPath!, sceneJob)).toBe(true);
        expect(fs.existsSync(path.join(dataRoot, "project-a", "remotion", "exports/chapter-001/scenes/Sc01.mp4"))).toBe(false);
        // 整章产物同 shot 根(<项目根>/remotion)
        expect(probe(chapterJob.outputPath!, chapterJob)).toBe(false);
        touch("project-a/remotion/outputs/chapters/chapter-001/current.mp4");
        expect(probe(chapterJob.outputPath!, chapterJob)).toBe(true);
        // 项目隔离:别的项目根下同名产物不算在
        expect(probe(shotJob.outputPath!, { ...shotJob, projectId: "project-b" })).toBe(false);
      } finally {
        fs.rmSync(dataRoot, { recursive: true, force: true });
      }
    });
  });
});
