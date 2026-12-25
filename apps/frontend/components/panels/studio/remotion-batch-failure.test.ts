// @vitest-environment jsdom
// 1226 分镜视频渲染失败提示(任务 render-failure-notice):批次观察者与归并文案的用例。
// 夹具按 2026-12-25 真项目第一章那一批写:19 镜,镜 4 是时长越界,其余 18 镜是渲染浏览器要更新。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { openSettingsSection } from "@/components/panels/settings/comfy-engine/comfy-engine-update-reminder";
import type { RemotionRenderJobV1, RemotionStageStatus } from "@/types/remotion-workspace";
import type { RemotionQueueNotification } from "@rendering/plugins/remotion/queue/remotion-queue-contract";
import type { DiagnosticsLogEntryInput } from "@/types/diagnostics";
import { createDiagnosticsLogService } from "@/electron/diagnostics/diagnostics-log";
import { sanitizeDiagnosticsData } from "@/lib/diagnostics/sanitize";
import {
  REMOTION_BATCH_FAILURE_TOAST_DURATION_MS,
  REMOTION_BATCH_WATCH_TIMEOUT_MS,
  buildRemotionBatchFailureNotice,
  collectRemotionBatchLabels,
  describeRemotionShotFailure,
  formatShotRanges,
  groupRemotionShotFailures,
  remotionFailureDestination,
  resetRemotionBatchWatchForTests,
  watchRemotionShotBatch,
} from "./remotion-batch-failure";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

vi.mock("@/components/panels/settings/comfy-engine/comfy-engine-update-reminder", () => ({
  openSettingsSection: vi.fn(),
}));

const PROJECT_ID = "project-1";
const CHAPTER_ID = "chapter-001";
const SHELL_UPDATE = "Remotion Headless Shell 未就绪: update-required";
const SHELL_MISSING = "Remotion Headless Shell 未就绪: not-installed";
const DURATION_OVERFLOW = "audioClips[0].durationInFrames: 片段结束帧超出 composition 时长";
const SHELL_UPDATE_TITLE = "Headless Shell 缓存与当前 Remotion 版本不匹配，需要手动更新";
const SHELL_MISSING_TITLE = "没有与当前 Remotion 版本匹配的 Headless Shell，需要先下载";
const OTHER_TITLE = "其它原因，报错原文见诊断日志";
const DIAGNOSTICS_GUIDE = "诊断日志在 设置 › 开发 里，点「打开文件夹」就能看到。";
const REENQUEUE_GUIDE = "已失败的分镜可以再点一次「生成视频草稿」，或在该镜的「单镜详情」点「重试分镜」";
const RETRY_GUIDE = "已失败的分镜要在各镜的「单镜详情」点「重试分镜」才会重新渲染";
const SETTINGS_GUIDE = `到 设置 › 本地配置 › 视频生产 里点「下载」后，${REENQUEUE_GUIDE}`;
const STALE_SETTINGS_GUIDE = `到 设置 › 本地配置 › 视频生产 里点「下载」后，${RETRY_GUIDE}`;

/** 真实任务号的形态:「shot:」+ 64 位十六进制(remotion-job-identity.ts);夹具按镜号凑一个确定的。 */
function shotJobId(shotNumber: number): string {
  return `shot:${shotNumber.toString(16).padStart(64, "0")}`;
}

function shotJob(shotNumber: number, status: RemotionStageStatus = "queued", message?: string): RemotionRenderJobV1 {
  return {
    schemaVersion: 1,
    jobId: shotJobId(shotNumber),
    projectId: PROJECT_ID,
    target: { kind: "shot", chapterId: CHAPTER_ID, shotId: `sb-${shotNumber}`, shotRevision: 1 },
    inputHash: "a".repeat(64),
    bundleContentHash: "b".repeat(64),
    renderSettingsHash: "c".repeat(64),
    templateVersion: "1.0.0",
    remotionVersion: "4.0.550",
    status,
    attempt: 0,
    progress: 0,
    createdAt: 1,
    ...(message ? { error: { code: "render-failed", message, stage: "S4" as const } } : {}),
  };
}

/** 12-25 那一批的终态读数:19 镜全失败,镜 4 是时长越界。 */
function incidentJobs(): RemotionRenderJobV1[] {
  return Array.from({ length: 19 }, (_, index) => {
    const shotNumber = index + 1;
    return shotJob(shotNumber, "failed", shotNumber === 4 ? DURATION_OVERFLOW : SHELL_UPDATE);
  });
}

const storyboards = Array.from({ length: 19 }, (_, index) => ({ id: `sb-${index + 1}`, index: index + 1 }));

async function flush(): Promise<void> {
  if (vi.isFakeTimers()) {
    await vi.advanceTimersByTimeAsync(0);
    return;
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/**
 * 假队列:get 在调用时采样任务(与主进程读取接口同序:先采样、读完磁盘才回包),回包可以扣住;
 * onJob 收住监听器;transition 先改读数再发通知(与主进程 commit→emit 同序)。
 */
function installQueue(initialJobs: RemotionRenderJobV1[]) {
  const jobs = initialJobs;
  const unsubscribes: Array<ReturnType<typeof vi.fn>> = [];
  let listener: ((notification: RemotionQueueNotification) => void) | undefined;
  let heldReplies: Array<() => void> | null = null;
  const get = vi.fn(() => {
    const snapshot = jobs.map((job) => ({ ...job, ...(job.error ? { error: { ...job.error } } : {}) }));
    const reply = { projectId: PROJECT_ID, chapterId: CHAPTER_ID, jobs: snapshot, currentShotSlots: [] };
    if (heldReplies === null) return Promise.resolve(reply);
    return new Promise<typeof reply>((resolve) => { heldReplies?.push(() => resolve(reply)); });
  });
  const onJob = vi.fn((next: (notification: RemotionQueueNotification) => void) => {
    listener = next;
    const unsubscribe = vi.fn();
    unsubscribes.push(unsubscribe);
    return unsubscribe;
  });
  window.remotionQueue = { get, onJob } as unknown as NonNullable<Window["remotionQueue"]>;
  return {
    jobs,
    get,
    onJob,
    unsubscribes,
    /** 扣住下一次 get 的回包(采样照做),返回放行函数。 */
    holdNextGet() {
      const gate: Array<() => void> = [];
      heldReplies = gate;
      return () => {
        heldReplies = null;
        for (const release of gate) release();
      };
    },
    async transition(jobId: string, status: RemotionStageStatus, message?: string) {
      const job = jobs.find((item) => item.jobId === jobId);
      if (job) {
        job.status = status;
        if (message) job.error = { code: "render-failed", message, stage: "S4" };
      }
      listener?.({ type: "job", projectId: PROJECT_ID, chapterId: CHAPTER_ID, jobId, status });
      await flush();
    },
  };
}

function watch(jobs: RemotionRenderJobV1[]) {
  watchRemotionShotBatch({ projectId: PROJECT_ID, chapterId: CHAPTER_ID, jobs, storyboards });
}

function errorToasts() {
  return vi.mocked(toast.error).mock.calls as Array<[string, Record<string, unknown>?]>;
}

/** 一条提示里所有给人看的字。 */
function shownText([title, options]: [string, Record<string, unknown>?]): string {
  return [title, String(options?.description ?? ""), String((options?.action as { label?: string } | undefined)?.label ?? "")].join("\n");
}

/** 诊断日志用例的临时目录,收尾清掉(同 electron/diagnostics/diagnostics-log.test.ts 的做法)。 */
const tempRoots: string[] = [];

beforeEach(() => {
  resetRemotionBatchWatchForTests();
  vi.mocked(toast.error).mockReset();
  vi.mocked(openSettingsSection).mockReset();
});

afterEach(() => {
  resetRemotionBatchWatchForTests();
  delete (window as { remotionQueue?: unknown }).remotionQueue;
  delete (window as { diagnosticsLog?: unknown }).diagnosticsLog;
  for (const root of tempRoots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  vi.useRealTimers();
});

describe("报错 → 人话原因与去处", () => {
  it("渲染浏览器要更新:设置页同一口径的人话,去处是设置的视频生产分区", () => {
    expect(describeRemotionShotFailure(SHELL_UPDATE)).toEqual({ kind: "headless-shell-update", title: SHELL_UPDATE_TITLE });
    expect(remotionFailureDestination("headless-shell-update")).toEqual({ label: "去更新", sectionId: "video" });
  });

  it("渲染浏览器没下载:说先下载,去处同一个分区", () => {
    expect(describeRemotionShotFailure(SHELL_MISSING)).toEqual({ kind: "headless-shell-download", title: SHELL_MISSING_TITLE });
    expect(remotionFailureDestination("headless-shell-download")).toEqual({ label: "去下载", sectionId: "video" });
  });

  it("其余原因不猜:只指向诊断日志(装机版打不开开发者工具,那才是找得到报错的地方),不给去处", () => {
    for (const message of [DURATION_OVERFLOW, undefined, "", "   ", "Remotion Headless Shell 未就绪: 某个新状态"]) {
      expect(describeRemotionShotFailure(message), String(message)).toEqual({ kind: "other", title: OTHER_TITLE });
    }
    expect(remotionFailureDestination("other")).toBeUndefined();
    expect(OTHER_TITLE).not.toContain("控制台");
  });
});

describe("镜号区间", () => {
  const shot = (shotNumber: number) => ({ shotNumber });
  const unknown = (shotId: string) => ({ shotId });

  it("连续镜号折叠成区间,断开处分段", () => {
    expect(formatShotRanges([1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map(shot)))
      .toBe("S01–S03、S05–S19");
  });

  it("单个镜号不成区间,相邻两镜成区间,不相连的各写各的", () => {
    expect(formatShotRanges([shot(4)])).toBe("S04");
    expect(formatShotRanges([shot(4), shot(5)])).toBe("S04–S05");
    expect(formatShotRanges([shot(3), shot(10)])).toBe("S03、S10");
    expect(formatShotRanges([])).toBe("");
  });

  it("查不到镜号的任务退到分镜 id,排在镜号后面", () => {
    expect(formatShotRanges([shot(2), unknown("sb-x"), unknown("sb-a")])).toBe("S02、sb-a、sb-x");
  });
});

describe("按原因归并失败任务", () => {
  it("12-25 那一批:按人话原因并成两组,组内镜号升序", () => {
    const jobs = incidentJobs();
    const groups = groupRemotionShotFailures(jobs, collectRemotionBatchLabels(jobs, storyboards));
    expect(groups.map((group) => group.title)).toEqual([SHELL_UPDATE_TITLE, OTHER_TITLE]);
    expect(groups[0]?.shots.map((shot) => ("shotNumber" in shot ? shot.shotNumber : shot.shotId)))
      .toEqual([1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(groups[1]?.shots.map((shot) => ("shotNumber" in shot ? shot.shotNumber : shot.shotId))).toEqual([4]);
  });

  it("只收终态失败的任务:排队、渲染中、成功不算,用户取消的也不算", () => {
    const jobs = [
      shotJob(1, "failed", DURATION_OVERFLOW),
      shotJob(2, "blocked", "等待依赖"),
      shotJob(3, "stale", "输入、模板或渲染设置已变化"),
      shotJob(4, "queued"),
      shotJob(5, "running"),
      shotJob(6, "succeeded"),
      shotJob(7, "canceled", "用户取消了 Remotion job"),
    ];
    const groups = groupRemotionShotFailures(jobs, collectRemotionBatchLabels(jobs, storyboards));
    expect(groups).toHaveLength(1);
    expect(formatShotRanges(groups[0]!.shots)).toBe("S01–S03");
  });

  it("没记下原因的任务归到「其它原因」", () => {
    const jobs = [shotJob(4, "failed"), shotJob(5, "failed", "")];
    const groups = groupRemotionShotFailures(jobs, collectRemotionBatchLabels(jobs, storyboards));
    expect(groups.map((group) => group.title)).toEqual([OTHER_TITLE]);
    expect(formatShotRanges(groups[0]!.shots)).toBe("S04–S05");
  });

  it("原始报错不同、人话原因相同的并成一组,原始报错都留着", () => {
    const other = "ffmpeg 退出码 1";
    const jobs = [shotJob(1, "failed", DURATION_OVERFLOW), shotJob(2, "failed", other)];
    const groups = groupRemotionShotFailures(jobs, collectRemotionBatchLabels(jobs, storyboards));
    expect(groups).toHaveLength(1);
    expect(groups[0]?.messages).toEqual([DURATION_OVERFLOW, other]);
  });

  it("分镜表里查不到的任务,镜号退到分镜 id;非单镜任务不进批次", () => {
    const chapterJob = {
      ...shotJob(9),
      jobId: "job-chapter",
      target: { kind: "chapter" as const, chapterId: CHAPTER_ID, editingProjectId: "editing-1", editingRevision: 1 },
    };
    const labels = collectRemotionBatchLabels([shotJob(7), chapterJob], []);
    expect([...labels]).toEqual([[shotJobId(7), { shotId: "sb-7" }]]);
    expect(collectRemotionBatchLabels([shotJob(1)], [{ id: "sb-1", index: 1 }]).get(shotJobId(1))).toEqual({ shotNumber: 1 });
  });
});

/** 不该上屏的内部词:队列状态码、合成字段路径、任务号(夹具任务号是真实形态:shot: + 64 位十六进制)。 */
const INTERNAL_WORDS = /update-required|not-installed|audioClips|composition|render-failed|shot:[0-9a-f]{64}|jobId/i;

describe("提示文案(给人看的话)", () => {
  it("12-25 那一批:标题报镜数,原因各带镜数与镜号区间,指路先去设置再重试", () => {
    const jobs = incidentJobs();
    const groups = groupRemotionShotFailures(jobs, collectRemotionBatchLabels(jobs, storyboards));
    const notice = buildRemotionBatchFailureNotice({ groups, labels: groups.flatMap((group) => group.shots), stale: false });
    expect(notice).toEqual({
      title: "分镜视频渲染失败：19 镜",
      description: `原因：${SHELL_UPDATE_TITLE}（18 镜：S01–S03、S05–S19）；${OTHER_TITLE}（1 镜：S04）。${DIAGNOSTICS_GUIDE}${SETTINGS_GUIDE}`,
      action: { label: "去更新", sectionId: "video" },
    });
    expect(notice.description).not.toMatch(INTERNAL_WORDS);
  });

  it("只有一组原因:标题直接带镜号区间,描述只放原因", () => {
    const jobs = incidentJobs().filter((job) => job.target.kind === "shot" && job.target.shotId !== "sb-4");
    const groups = groupRemotionShotFailures(jobs, collectRemotionBatchLabels(jobs, storyboards));
    const notice = buildRemotionBatchFailureNotice({ groups, labels: groups.flatMap((group) => group.shots), stale: false });
    expect(notice.title).toBe("分镜视频渲染失败：S01–S03、S05–S19");
    expect(notice.description).toBe(`${SHELL_UPDATE_TITLE}。${SETTINGS_GUIDE}`);
    expect(notice.action).toEqual({ label: "去更新", sectionId: "video" });
  });

  it("全是登记之前就已失败的旧任务:说没有重新渲染,原因用「最近一次」的说法", () => {
    const jobs = incidentJobs();
    const groups = groupRemotionShotFailures(jobs, collectRemotionBatchLabels(jobs, storyboards));
    const notice = buildRemotionBatchFailureNotice({ groups, labels: groups.flatMap((group) => group.shots), stale: true });
    expect(notice.title).toBe("分镜视频没有重新渲染，仍是失败状态：19 镜");
    expect(notice.description).toBe(`最近一次失败的原因：${SHELL_UPDATE_TITLE}（18 镜：S01–S03、S05–S19）；${OTHER_TITLE}（1 镜：S04）。${DIAGNOSTICS_GUIDE}${STALE_SETTINGS_GUIDE}`);
    const single = groupRemotionShotFailures(jobs.filter((job) => job.target.kind === "shot" && job.target.shotId === "sb-4"), collectRemotionBatchLabels(jobs, storyboards));
    const singleNotice = buildRemotionBatchFailureNotice({ groups: single, labels: single.flatMap((group) => group.shots), stale: true });
    expect(singleNotice.title).toBe("分镜视频没有重新渲染，仍是失败状态：S04");
    expect(singleNotice.description).toBe(`最近一次失败的原因：${OTHER_TITLE}。${DIAGNOSTICS_GUIDE}${RETRY_GUIDE}`);
  });

  it("原因没有可去的去处时不给按钮,只留重试指路", () => {
    const jobs = [shotJob(4, "failed", DURATION_OVERFLOW)];
    const groups = groupRemotionShotFailures(jobs, collectRemotionBatchLabels(jobs, storyboards));
    const notice = buildRemotionBatchFailureNotice({ groups, labels: groups.flatMap((group) => group.shots), stale: false });
    expect(notice.title).toBe("分镜视频渲染失败：S04");
    expect(notice.description).toBe(`${OTHER_TITLE}。${DIAGNOSTICS_GUIDE}${REENQUEUE_GUIDE}`);
    expect(notice.action).toBeUndefined();
    expect(notice.description).not.toMatch(INTERNAL_WORDS);
  });

  it("没读到原因:只报哪几镜,不带原因、不带按钮", () => {
    const notice = buildRemotionBatchFailureNotice({ groups: [], labels: [{ shotNumber: 1 }, { shotNumber: 3 }, { shotNumber: 4 }], stale: false });
    expect(notice.title).toBe("分镜视频渲染失败：S01、S03–S04");
    expect(notice.description).toBe(`没能读到失败原因。${REENQUEUE_GUIDE}`);
    expect(notice.action).toBeUndefined();
  });
});

describe("批次观察者", () => {
  it("本批全部到终态才结算,只弹一次,弹完退订", async () => {
    const queue = installQueue([shotJob(1), shotJob(2)]);
    watch(queue.jobs);
    await flush();

    await queue.transition(shotJobId(1), "running");
    await queue.transition(shotJobId(1), "failed", SHELL_UPDATE);
    await queue.transition(shotJobId(2), "running");
    expect(errorToasts()).toHaveLength(0);

    await queue.transition(shotJobId(2), "succeeded");
    expect(errorToasts()).toHaveLength(1);
    const [[title, options]] = errorToasts();
    expect(title).toBe("分镜视频渲染失败：S01");
    expect(options).toMatchObject({
      description: `${SHELL_UPDATE_TITLE}。${SETTINGS_GUIDE}`,
      duration: REMOTION_BATCH_FAILURE_TOAST_DURATION_MS,
    });
    expect(queue.onJob).toHaveBeenCalledOnce();
    expect(queue.unsubscribes[0]).toHaveBeenCalledOnce();
    // 结算之后队列再有变化也不再弹
    await queue.transition(shotJobId(2), "failed", DURATION_OVERFLOW);
    expect(errorToasts()).toHaveLength(1);
  });

  it("要人来处理的提示停 20 秒(照 h3-prompt-extender 的口径)", () => {
    expect(REMOTION_BATCH_FAILURE_TOAST_DURATION_MS).toBe(20_000);
  });

  it("按钮直达设置的视频生产分区", async () => {
    const queue = installQueue(incidentJobs());
    watch(queue.jobs);
    await flush();
    const [, options] = errorToasts()[0]!;
    expect(options?.action).toMatchObject({ label: "去更新" });
    (options?.action as { onClick: () => void }).onClick();
    expect(openSettingsSection).toHaveBeenCalledOnce();
    expect(openSettingsSection).toHaveBeenCalledWith("video");
  });

  it("入队期间就已失败的任务:靠订阅后补读那一次抓到,不用等通知", async () => {
    // 登记住的是入队那一刻的读数(新任务都是待调度);入队循环还没走完,镜 1 已经失败、镜 2 已经成功
    const queue = installQueue([shotJob(1, "failed", SHELL_UPDATE), shotJob(2, "succeeded")]);
    watch([shotJob(1), shotJob(2)]);
    await flush();
    expect(queue.get).toHaveBeenCalledOnce();
    expect(errorToasts()).toHaveLength(1);
    const [[title, options]] = errorToasts();
    expect(title).toBe("分镜视频渲染失败：S01");
    expect(options).toMatchObject({ description: `${SHELL_UPDATE_TITLE}。${SETTINGS_GUIDE}` });
    expect(queue.unsubscribes[0]).toHaveBeenCalledOnce();
  });

  // 主进程的读取接口先采样任务、等磁盘读完才回包(remotion-queue-ipc.ts 的 get:采样后 await
  // getCurrentShotSlots),期间队列可以提交并发出通知——渲染进程先收到通知,后收到的回包是旧快照。
  it("通知先到、补读回包是旧快照:回包不把已知终态改回去,末镜失败后当场结算", async () => {
    const queue = installQueue([shotJob(1), shotJob(2)]);
    const release = queue.holdNextGet();
    watch(queue.jobs);
    await flush();

    await queue.transition(shotJobId(1), "failed", SHELL_UPDATE);
    release(); // 旧快照回包:镜 1 还在排队
    await flush();
    expect(errorToasts()).toHaveLength(0);
    expect(queue.unsubscribes[0]).not.toHaveBeenCalled();

    await queue.transition(shotJobId(2), "failed", SHELL_UPDATE);
    expect(errorToasts()).toHaveLength(1);
    expect(errorToasts()[0]![0]).toBe("分镜视频渲染失败：S01–S02");
    expect(queue.unsubscribes[0]).toHaveBeenCalledOnce();
  });

  it("重新排队的通知先到、补读回包是旧的失败快照:不拿旧快照当场结算,等这一镜的后续通知", async () => {
    const queue = installQueue([shotJob(1, "failed", SHELL_UPDATE), shotJob(2, "succeeded")]);
    const release = queue.holdNextGet();
    watch(queue.jobs);
    await flush();

    await queue.transition(shotJobId(1), "queued"); // 用户重试:通知先到
    release(); // 旧快照回包:镜 1 仍是失败
    await flush();
    expect(errorToasts()).toHaveLength(0);
    expect(queue.unsubscribes[0]).not.toHaveBeenCalled();

    await queue.transition(shotJobId(1), "failed", DURATION_OVERFLOW);
    expect(errorToasts()).toHaveLength(1);
    expect(errorToasts()[0]![0]).toBe("分镜视频渲染失败：S01");
  });

  it("补读期间收到过通知:结算以新取的读数为准,旧快照里还在排队的失败镜照报", async () => {
    const queue = installQueue([shotJob(1), shotJob(2, "succeeded")]);
    const release = queue.holdNextGet();
    watch(queue.jobs);
    await flush();

    await queue.transition(shotJobId(1), "failed", SHELL_UPDATE);
    release();
    await flush();
    expect(queue.get).toHaveBeenCalledTimes(2);
    expect(errorToasts()).toHaveLength(1);
    const [[title, options]] = errorToasts();
    expect(title).toBe("分镜视频渲染失败：S01");
    expect(options).toMatchObject({ description: `${SHELL_UPDATE_TITLE}。${SETTINGS_GUIDE}` });
  });

  it("全部成功不弹;全部被取消也不弹", async () => {
    const succeeded = installQueue([shotJob(1, "succeeded"), shotJob(2, "succeeded")]);
    watch(succeeded.jobs);
    await flush();
    expect(errorToasts()).toHaveLength(0);
    expect(succeeded.unsubscribes[0]).toHaveBeenCalledOnce();

    resetRemotionBatchWatchForTests();
    const canceled = installQueue([shotJob(1), shotJob(2)]);
    watch(canceled.jobs);
    await flush();
    await canceled.transition(shotJobId(1), "canceled", "用户取消了 Remotion job");
    await canceled.transition(shotJobId(2), "canceled", "用户取消了 Remotion job");
    expect(errorToasts()).toHaveLength(0);
    expect(canceled.unsubscribes[0]).toHaveBeenCalledOnce();
  });

  it("有失败也有取消:只报失败的", async () => {
    const queue = installQueue([shotJob(1, "failed", DURATION_OVERFLOW), shotJob(2, "canceled", "用户取消了 Remotion job")]);
    watch([shotJob(1), shotJob(2)]);
    await flush();
    expect(errorToasts()).toHaveLength(1);
    expect(errorToasts()[0]![0]).toBe("分镜视频渲染失败：S01");
    expect(queue.unsubscribes[0]).toHaveBeenCalledOnce();
  });

  it("到点只结算已失败的并退订", async () => {
    vi.useFakeTimers();
    const queue = installQueue([shotJob(1), shotJob(2)]);
    watch(queue.jobs);
    await flush();
    await queue.transition(shotJobId(1), "failed", SHELL_UPDATE);
    expect(errorToasts()).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(REMOTION_BATCH_WATCH_TIMEOUT_MS);
    expect(errorToasts()).toHaveLength(1);
    const [[title, options]] = errorToasts();
    expect(title).toBe("分镜视频渲染失败：S01");
    expect(options).toMatchObject({ description: `${SHELL_UPDATE_TITLE}。${SETTINGS_GUIDE}` });
    expect(queue.unsubscribes[0]).toHaveBeenCalledOnce();
  });

  it("到点时一镜都没失败:不弹,只退订", async () => {
    vi.useFakeTimers();
    const queue = installQueue([shotJob(1, "running"), shotJob(2)]);
    watch(queue.jobs);
    await flush();
    await vi.advanceTimersByTimeAsync(REMOTION_BATCH_WATCH_TIMEOUT_MS);
    expect(errorToasts()).toHaveLength(0);
    expect(queue.unsubscribes[0]).toHaveBeenCalledOnce();
    expect(REMOTION_BATCH_WATCH_TIMEOUT_MS).toBe(60 * 60 * 1000);
  });

  it("读不到原因时用已知失败的镜号弹一条不带原因的提示", async () => {
    const queue = installQueue([shotJob(1), shotJob(2)]);
    queue.get.mockRejectedValue(new Error("Remotion queue scope 响应无效"));
    watch(queue.jobs);
    await flush();
    await queue.transition(shotJobId(1), "failed", SHELL_UPDATE);
    await queue.transition(shotJobId(2), "succeeded");
    expect(errorToasts()).toHaveLength(1);
    const [[title, options]] = errorToasts();
    expect(title).toBe("分镜视频渲染失败：S01");
    expect(options).toMatchObject({ description: `没能读到失败原因。${REENQUEUE_GUIDE}` });
    expect(options?.action).toBeUndefined();
  });

  it("读不到原因、到点也没有已知失败:不弹", async () => {
    vi.useFakeTimers();
    const queue = installQueue([shotJob(1, "running"), shotJob(2)]);
    queue.get.mockRejectedValue(new Error("Remotion queue scope 响应无效"));
    watch(queue.jobs);
    await flush();
    await vi.advanceTimersByTimeAsync(REMOTION_BATCH_WATCH_TIMEOUT_MS);
    expect(errorToasts()).toHaveLength(0);
    expect(queue.unsubscribes[0]).toHaveBeenCalledOnce();
  });

  it("新一批登记即替换上一批:旧批退订,旧批任务的通知不再起作用", async () => {
    const queue = installQueue([shotJob(1), shotJob(2)]);
    watch([shotJob(1)]);
    await flush();
    watch([shotJob(2)]);
    await flush();
    expect(queue.unsubscribes[0]).toHaveBeenCalledOnce();
    expect(queue.unsubscribes[1]).not.toHaveBeenCalled();

    await queue.transition(shotJobId(1), "failed", SHELL_UPDATE);
    expect(errorToasts()).toHaveLength(0);
    await queue.transition(shotJobId(2), "failed", SHELL_UPDATE);
    expect(errorToasts()).toHaveLength(1);
    expect(errorToasts()[0]![0]).toBe("分镜视频渲染失败：S02");
  });

  it("一个任务都没入队:不登记,也不顶掉上一批", async () => {
    const queue = installQueue([shotJob(1)]);
    watch(queue.jobs);
    await flush();
    watch([]);
    expect(queue.onJob).toHaveBeenCalledOnce();
    await queue.transition(shotJobId(1), "failed", SHELL_UPDATE);
    expect(errorToasts()).toHaveLength(1);
    expect(errorToasts()[0]![0]).toBe("分镜视频渲染失败：S01");
  });

  it("桥缺席(没有订阅或读取接口)静默不观察", async () => {
    expect(() => watch([])).not.toThrow();

    const get = vi.fn();
    window.remotionQueue = { get } as unknown as NonNullable<Window["remotionQueue"]>;
    watch([shotJob(1)]);
    expect(get).not.toHaveBeenCalled();

    const onJob = vi.fn(() => vi.fn());
    window.remotionQueue = { onJob } as unknown as NonNullable<Window["remotionQueue"]>;
    watch([shotJob(1)]);
    expect(onJob).not.toHaveBeenCalled();
    expect(errorToasts()).toHaveLength(0);
  });

  it("不是本批、不是本章的通知不起作用", async () => {
    const queue = installQueue([shotJob(1)]);
    watch(queue.jobs);
    await flush();
    await queue.transition(shotJobId(99), "failed", SHELL_UPDATE);
    expect(errorToasts()).toHaveLength(0);
    await queue.transition(shotJobId(1), "failed", SHELL_UPDATE);
    expect(errorToasts()).toHaveLength(1);
  });

  it("全是登记之前就已失败的旧任务:标题说没有重新渲染,原因用「最近一次」的说法", async () => {
    // 入队处原样退回失败任务的情形:登记时读数已是失败,之后也没被重新排队
    // (1226 起队列会把同身份的失败任务重新排队,再点「生成视频草稿」已不走这条路;原样退回的只剩没被重排的那类)
    const queue = installQueue(incidentJobs());
    watch(queue.jobs);
    await flush();
    expect(errorToasts()).toHaveLength(1);
    const [[title, options]] = errorToasts();
    expect(title).toBe("分镜视频没有重新渲染，仍是失败状态：19 镜");
    expect(options?.description).toBe(`最近一次失败的原因：${SHELL_UPDATE_TITLE}（18 镜：S01–S03、S05–S19）；${OTHER_TITLE}（1 镜：S04）。${DIAGNOSTICS_GUIDE}${STALE_SETTINGS_GUIDE}`);
  });

  it("旧失败任务之外还有本轮新任务失败:不全是旧任务,按本轮的说法", async () => {
    const queue = installQueue([shotJob(1, "failed", SHELL_UPDATE), shotJob(2)]);
    watch(queue.jobs);
    await flush();
    expect(errorToasts()).toHaveLength(0);
    await queue.transition(shotJobId(2), "failed", SHELL_UPDATE);
    const [[title, options]] = errorToasts();
    expect(title).toBe("分镜视频渲染失败：S01–S02");
    expect(options?.description).not.toContain("最近一次");
  });

  it("原始报错经诊断日志桥完整落盘:过主进程真实的脱敏与写盘,不被压成 120 字预览", async () => {
    // 渲染侧 logEvent → preload diagnosticsLog.write → 主进程 service.write(diagnostics-ipc.ts)。这里把桥接到
    // 真实的诊断日志服务上(临时目录),再读回落盘条目。不走控制台:主进程转写控制台消息时键名是 message,
    // 过脱敏会被压成前 120 字的预览(sanitize.ts 的 PROMPT_KEY_PATTERN),放在句末的原始报错正好被截掉。
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-remotion-batch-"));
    tempRoots.push(rootDir);
    const service = createDiagnosticsLogService({ rootDir });
    const write = vi.fn((entry: DiagnosticsLogEntryInput) => service.write(entry));
    window.diagnosticsLog = { write } as unknown as NonNullable<Window["diagnosticsLog"]>;

    // 镜 4 换成一条超过 120 字的报错(合成):放错键(被当成提示词压缩)就只剩前 120 字的预览
    const LONG_RAW = [
      DURATION_OVERFLOW,
      "渲染进程退出前的输出:Error: audio clip 0 (voice) ends at frame 150 but the composition only has 120 frames.",
      "at calculateTimeline (remotion/dist/calculate-timeline.js:88:19)",
    ].join(" ");
    expect(LONG_RAW.length).toBeGreaterThan(120);
    const queue = installQueue(incidentJobs());
    const overflow = queue.jobs.find((job) => job.target.kind === "shot" && job.target.shotId === "sb-4");
    if (overflow?.error) overflow.error.message = LONG_RAW;
    watch(queue.jobs);
    await flush();
    expect(errorToasts()).toHaveLength(1);
    expect(shownText(errorToasts()[0]!)).not.toMatch(INTERNAL_WORDS);
    expect(shownText(errorToasts()[0]!)).not.toContain("控制台");

    // 两组原因各记一条,读回来整句都在(长报错也是整句,不是预览)
    expect(write).toHaveBeenCalledTimes(2);
    // 写盘是异步的(先清旧文件、再定路径、才追加),渲染侧调用不等它:这里等两笔都落完再读回来。
    // 不等就读,读到的是还没写完的目录——慢机器上会红(CI 的质量门 1226 红过一次:写入调用发生了两次,读回 0 条)。
    await Promise.all(write.mock.results.map((result) => result.value));
    const { entries } = await service.query({ categories: ["workflow"], minLevel: "error" });
    expect(entries).toHaveLength(2);
    const persisted = entries.map((entry) => JSON.stringify(entry));
    expect(persisted.filter((line) => line.includes(SHELL_UPDATE))).toHaveLength(1);
    expect(persisted.filter((line) => line.includes(LONG_RAW))).toHaveLength(1);
    expect(persisted.some((line) => line.includes("promptPreview") || line.includes("truncated"))).toBe(false);
    expect(persisted.some((line) => line.includes("S04"))).toBe(true);
    expect(persisted.some((line) => line.includes("S01–S03、S05–S19"))).toBe(true);
    // 落盘前过的就是主进程那份脱敏:对这些条目原样放行
    for (const [entry] of write.mock.calls) {
      expect(sanitizeDiagnosticsData(entry.context)).toEqual(entry.context);
    }
  });
});
