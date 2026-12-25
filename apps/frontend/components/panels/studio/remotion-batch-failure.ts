/**
 * 分镜视频渲染失败的提示(1226,任务 render-failure-notice)。
 *
 * 队列把失败原因和镜号都记全了(job.error 的 code/message、target.shotId,queue.get 原样返回),但界面上
 * 没有一处把它们当「这批任务失败了」呈现给用户。本件只动宿主渲染进程:入队处登记本批,订阅
 * window.remotionQueue.onJob,本批全部到终态后按原因归并,弹一条 toast。
 *
 * 指路只认真走得通的路:已失败的分镜,再点一次「生成视频草稿」队列就会把它重新排队(1226 起,
 * remotion-render-queue.ts 的 enqueueShot 对同身份的失败/取消任务按重试处理);只想重渲某一镜,
 * 用该镜的「重试分镜」(画布单镜详情与后期制作工作台里都有这枚键)。
 *
 * 原始报错不上提示,经诊断日志桥写盘(渲染侧现成的 logEvent → preload 的 diagnosticsLog.write → 主进程
 * 落盘),用户在 设置 › 开发 › 诊断日志 里找得到。不走 console.error:主进程转写控制台消息时把文本放在
 * message 键下,过脱敏会被当成提示词压成前 120 字的预览(sanitize.ts 的 PROMPT_KEY_PATTERN),放在句末的
 * 原始报错正好被截掉。报错因此放在 rawErrors 键下,整句进得了日志。装机版的开发者工具入口是关的
 * (app-shell-ipc.ts),所以提示里不说「详见控制台」。
 *
 * 本件住在 components/panels/studio 而不是 lib:按钮直达设置要用 openSettingsSection(架构层门禁
 * lib→components)。整章路径的首报(chapter-auto-video-utils)引本件的人话原因,两处同一个说法。
 */
import { toast } from "sonner";
import { openSettingsSection } from "@/components/panels/settings/comfy-engine/comfy-engine-update-reminder";
import { logEvent } from "@/lib/diagnostics/logger";
import type { RemotionRenderJobV1, RemotionStageStatus } from "@/types/remotion-workspace";

/** 这条提示要人来处理,多留一会儿(应用缺省 4 秒;口径同 h3-prompt-extender 的 20 秒)。 */
export const REMOTION_BATCH_FAILURE_TOAST_DURATION_MS = 20_000;

/**
 * 批次观察的兜底时长:从登记起算,到点只结算已失败的并退订。自设常量,不复用等槽位用的
 * REMOTION_SHOT_WAIT_TIMEOUT_MS——那是「等多久算超时」,这里是「提示最多等多久」,两件事。
 */
export const REMOTION_BATCH_WATCH_TIMEOUT_MS = 60 * 60 * 1000;

/** 这一批真的渲过、失败了:两个入口都走得通。 */
const REENQUEUE_GUIDE = "已失败的分镜可以再点一次「生成视频草稿」，或在该镜的「单镜详情」点「重试分镜」";
/** 这一批没有被重新渲染(入队时原样退回的失败任务):再点「生成视频草稿」也不会重渲,只有「重试分镜」走得通。 */
const RETRY_GUIDE = "已失败的分镜要在各镜的「单镜详情」点「重试分镜」才会重新渲染";
const SETTINGS_GUIDE_PREFIX = "到 设置 › 本地配置 › 视频生产 里点「下载」后，";
/** 认不出来的原因指向诊断日志时,写明怎么打开(设置 › 开发 的诊断日志卡片有「打开文件夹」)。 */
const DIAGNOSTICS_GUIDE = "诊断日志在 设置 › 开发 里，点「打开文件夹」就能看到。";

/** 队列任务的终态:到了就不再变,除非用户重试。 */
const TERMINAL_STATUSES: ReadonlySet<RemotionStageStatus> = new Set<RemotionStageStatus>([
  "succeeded", "failed", "canceled", "stale", "blocked",
]);
/** 终态里算失败的,与 waitForCurrentChapterShotSlots 同口径;canceled 是用户自己取消的,不算失败。 */
const FAILURE_STATUSES: ReadonlySet<RemotionStageStatus> = new Set<RemotionStageStatus>(["failed", "stale", "blocked"]);

/** 一镜的标识:分镜表里的镜号;查不到镜号时退到分镜 id。 */
export type RemotionShotLabel = { shotNumber: number } | { shotId: string };

/** 失败原因的种类:只分得出查实去过处的两种,其余归「其它」。 */
export type RemotionShotFailureKind = "headless-shell-update" | "headless-shell-download" | "other";

/** 渲染器报「Headless Shell 未就绪」时的前缀(remotion-render-utility 的 startRender)。 */
const HEADLESS_SHELL_NOT_READY = "Remotion Headless Shell 未就绪";

/** 认不出来的原因:不猜,只把人指向找得到原始报错的地方(诊断日志在 设置 › 开发 里,整句报错在那儿)。 */
const OTHER_REASON_TITLE = "其它原因，报错原文见诊断日志";

/**
 * 分镜视频没渲染成功时,把队列记下的报错换成给人看的原因。
 * 只认得出来一种:渲染要用的浏览器(Headless Shell)没跟上当前 Remotion 版本——应用更新后缓存里
 * 还是旧版(update-required),或者还没下载(not-installed);说法与设置页同一口径
 * (useRemotionRuntimeSettings 的验证结果)。其余原因不猜:界面上只指向诊断日志,原始报错经诊断日志桥落盘。
 */
export function describeRemotionShotFailure(message: string | undefined): { kind: RemotionShotFailureKind; title: string } {
  const text = message?.trim() ?? "";
  if (!text.includes(HEADLESS_SHELL_NOT_READY)) return { kind: "other", title: OTHER_REASON_TITLE };
  if (text.includes("update-required")) {
    return { kind: "headless-shell-update", title: "Headless Shell 缓存与当前 Remotion 版本不匹配，需要手动更新" };
  }
  if (text.includes("not-installed")) {
    return { kind: "headless-shell-download", title: "没有与当前 Remotion 版本匹配的 Headless Shell，需要先下载" };
  }
  return { kind: "other", title: OTHER_REASON_TITLE };
}

export interface RemotionShotFailureGroup {
  /** 人话原因(给人看的那一句),也是归并键。 */
  title: string;
  kind: RemotionShotFailureKind;
  /** 本组出现过的原始报错(去重)。只进诊断日志,不上提示。 */
  messages: string[];
  /** 镜号升序。 */
  shots: RemotionShotLabel[];
}

export interface RemotionBatchFailureNotice {
  title: string;
  description: string;
  /** 只有查实去处的原因才带(设置的视频生产分区)。 */
  action?: { label: string; sectionId: string };
}

type RemotionQueueBridge = NonNullable<Window["remotionQueue"]>;
type RemotionQueueScope = Awaited<ReturnType<RemotionQueueBridge["get"]>>;
type FailureJob = Pick<RemotionRenderJobV1, "jobId" | "status" | "error">;

function shotCode(shotNumber: number): string {
  return `S${String(shotNumber).padStart(2, "0")}`;
}

function compareLabels(left: RemotionShotLabel, right: RemotionShotLabel): number {
  if ("shotNumber" in left && "shotNumber" in right) return left.shotNumber - right.shotNumber;
  if ("shotNumber" in left) return -1;
  if ("shotNumber" in right) return 1;
  return left.shotId < right.shotId ? -1 : left.shotId > right.shotId ? 1 : 0;
}

function sameShot(left: RemotionShotLabel, right: RemotionShotLabel): boolean {
  return "shotNumber" in left && "shotNumber" in right
    ? left.shotNumber === right.shotNumber
    : "shotId" in left && "shotId" in right && left.shotId === right.shotId;
}

/** 本批任务 → 镜号:按任务的 target.shotId 到分镜表里查镜号;查不到退到分镜 id;非单镜任务不进批次。 */
export function collectRemotionBatchLabels(
  jobs: ReadonlyArray<Pick<RemotionRenderJobV1, "jobId" | "target">>,
  storyboards: ReadonlyArray<{ id: string; index: number }>,
): Map<string, RemotionShotLabel> {
  const indexByShotId = new Map(storyboards.map((storyboard) => [storyboard.id, storyboard.index]));
  const labels = new Map<string, RemotionShotLabel>();
  for (const job of jobs) {
    if (job.target.kind !== "shot") continue;
    const index = indexByShotId.get(job.target.shotId);
    labels.set(job.jobId, index !== undefined && Number.isSafeInteger(index) && index > 0
      ? { shotNumber: index }
      : { shotId: job.target.shotId });
  }
  return labels;
}

/** 镜号折叠成区间:S01–S03、S05–S19;查不到镜号的退到分镜 id,排在镜号后面。 */
export function formatShotRanges(labels: ReadonlyArray<RemotionShotLabel>): string {
  const numbers = [...new Set(labels.flatMap((label) => ("shotNumber" in label ? [label.shotNumber] : [])))]
    .sort((left, right) => left - right);
  const parts: string[] = [];
  let runStart = 0;
  for (let index = 0; index < numbers.length; index += 1) {
    if (numbers[index + 1] === numbers[index] + 1) continue;
    parts.push(runStart === index ? shotCode(numbers[index]) : `${shotCode(numbers[runStart])}–${shotCode(numbers[index])}`);
    runStart = index + 1;
  }
  const unknownIds = [...new Set(labels.flatMap((label) => ("shotId" in label ? [label.shotId] : [])))].sort();
  return [...parts, ...unknownIds].join("、");
}

const NO_SHOT: RemotionShotLabel = { shotId: "" };

/**
 * 按原因归并失败任务。12-25 那批 19 条的 code 全是 render-failed,区分原因只能靠 message;界面上
 * 给人看的是人话原因,所以归并键取人话原因——原始报错不同、说的是同一件事的并成一组,原始报错都留着。
 */
export function groupRemotionShotFailures(
  jobs: ReadonlyArray<FailureJob>,
  labelByJobId: ReadonlyMap<string, RemotionShotLabel>,
): RemotionShotFailureGroup[] {
  const groups = new Map<string, RemotionShotFailureGroup>();
  for (const job of jobs) {
    const label = labelByJobId.get(job.jobId);
    if (!label || !FAILURE_STATUSES.has(job.status)) continue;
    const described = describeRemotionShotFailure(job.error?.message);
    const group: RemotionShotFailureGroup = groups.get(described.title)
      ?? { title: described.title, kind: described.kind, messages: [], shots: [] };
    const message = job.error?.message?.trim();
    if (message && !group.messages.includes(message)) group.messages.push(message);
    if (!group.shots.some((shot) => sameShot(shot, label))) group.shots.push(label);
    groups.set(described.title, group);
  }
  const result = [...groups.values()];
  for (const group of result) group.shots.sort(compareLabels);
  return result.sort((left, right) => compareLabels(left.shots[0] ?? NO_SHOT, right.shots[0] ?? NO_SHOT));
}

/** 原因到去处:只有渲染浏览器那一种查实了去处(设置 › 本地配置 › 视频生产里的 Headless Shell 区);其余不给按钮。 */
export function remotionFailureDestination(kind: RemotionShotFailureKind): { label: string; sectionId: string } | undefined {
  switch (kind) {
    case "headless-shell-update":
      return { label: "去更新", sectionId: "video" };
    case "headless-shell-download":
      return { label: "去下载", sectionId: "video" };
    default:
      return undefined;
  }
}

/**
 * 一条提示:标题报哪几镜(只有一组原因时直接带镜号区间,否则报镜数),描述放原因与指路。
 * stale = 失败的任务全是登记之前就已失败、且这批没有被重新排队的旧任务(入队时原样退回的那些;
 * 1226 起队列会把同身份的失败任务重新排队,原样退回的只剩已过期/受阻那一类):那批其实没有重新渲染,
 * 原因也可能已经过期,所以标题说「没有重新渲染」,原因用「最近一次」的说法;指路不提再点入口
 * (对这类任务再点也不会重渲),仍只说「重试分镜」——受阻态在界面上出的其实是「取消分镜」,
 * 但现实中同身份的过期/受阻单镜任务没有产生路径,不为它另写一句。
 */
export function buildRemotionBatchFailureNotice(input: {
  groups: ReadonlyArray<RemotionShotFailureGroup>;
  labels: ReadonlyArray<RemotionShotLabel>;
  stale: boolean;
}): RemotionBatchFailureNotice {
  const shots = [...input.labels].sort(compareLabels);
  const headline = input.groups.length <= 1 ? formatShotRanges(shots) : `${shots.length} 镜`;
  const title = input.stale ? `分镜视频没有重新渲染，仍是失败状态：${headline}` : `分镜视频渲染失败：${headline}`;
  const destination = input.groups.map((group) => remotionFailureDestination(group.kind)).find(Boolean);
  const retryGuide = input.stale ? RETRY_GUIDE : REENQUEUE_GUIDE;
  const guide = destination ? `${SETTINGS_GUIDE_PREFIX}${retryGuide}` : retryGuide;
  const lead = input.stale ? "最近一次失败的原因：" : "";
  let reasons: string;
  if (input.groups.length === 0) {
    reasons = "没能读到失败原因。";
  } else if (input.groups.length === 1) {
    reasons = `${lead}${input.groups[0].title}。`;
  } else {
    const listed = input.groups.map((group) => `${group.title}（${group.shots.length} 镜：${formatShotRanges(group.shots)}）`);
    reasons = `${input.stale ? lead : "原因："}${listed.join("；")}。`;
  }
  // 有认不出来的原因时才说怎么打开诊断日志,免得让人白找一趟
  const diagnosticsGuide = input.groups.some((group) => group.kind === "other") ? DIAGNOSTICS_GUIDE : "";
  return { title, description: `${reasons}${diagnosticsGuide}${guide}`, ...(destination ? { action: destination } : {}) };
}

interface BatchWatch {
  queue: RemotionQueueBridge;
  projectId: string;
  chapterId: string;
  labelByJobId: Map<string, RemotionShotLabel>;
  statusByJobId: Map<string, RemotionStageStatus>;
  /** 观察期间收到过通知的任务。通知是权威:补读的回包可能比通知旧,不拿它覆盖这些任务。 */
  notified: Set<string>;
  /** 观察期间被重新排队的任务(通知里的状态是非终态):它们是真渲过的,不算「沿用上次的失败记录」。 */
  revived: Set<string>;
  /** 登记那一刻读数已是失败的任务(上一轮留下的);本批失败的若全是这些,就是「没有重新渲染」。 */
  failedAtRegistration: Set<string>;
  settled: boolean;
  unsubscribe?: () => void;
  timeout?: ReturnType<typeof setTimeout>;
}

let current: BatchWatch | undefined;

function detach(batch: BatchWatch): void {
  batch.unsubscribe?.();
  batch.unsubscribe = undefined;
  if (batch.timeout) clearTimeout(batch.timeout);
  batch.timeout = undefined;
}

function release(batch: BatchWatch): void {
  if (current !== batch) return;
  batch.settled = true;
  detach(batch);
  current = undefined;
}

/**
 * 登记一批刚入队的分镜任务,本批全部到终态后结算:有失败就弹一条提示。
 * 新一批登记即替换上一批;一个任务都没入队时不登记、也不顶掉上一批;桥缺席(没有订阅或读取接口)静默不观察。
 */
export function watchRemotionShotBatch(input: {
  projectId: string;
  chapterId: string;
  jobs: ReadonlyArray<Pick<RemotionRenderJobV1, "jobId" | "target" | "status">>;
  storyboards: ReadonlyArray<{ id: string; index: number }>;
}): void {
  const labelByJobId = collectRemotionBatchLabels(input.jobs, input.storyboards);
  if (labelByJobId.size === 0) return;
  if (current) release(current);
  const queue = typeof window !== "undefined" ? window.remotionQueue : undefined;
  if (!queue?.get || !queue.onJob) return;
  const batch: BatchWatch = {
    queue,
    projectId: input.projectId,
    chapterId: input.chapterId,
    labelByJobId,
    statusByJobId: new Map(),
    notified: new Set<string>(),
    revived: new Set<string>(),
    failedAtRegistration: new Set(input.jobs.filter((job) => FAILURE_STATUSES.has(job.status)).map((job) => job.jobId)),
    settled: false,
  };
  current = batch;
  batch.unsubscribe = queue.onJob((notification) => {
    if (current !== batch || batch.settled) return;
    if (notification.projectId !== batch.projectId || notification.chapterId !== batch.chapterId) return;
    if (!batch.labelByJobId.has(notification.jobId)) return;
    batch.notified.add(notification.jobId);
    if (!TERMINAL_STATUSES.has(notification.status)) batch.revived.add(notification.jobId);
    batch.statusByJobId.set(notification.jobId, notification.status);
    void settleIfAllTerminal(batch);
  });
  batch.timeout = setTimeout(() => void settle(batch), REMOTION_BATCH_WATCH_TIMEOUT_MS);
  // 订阅后立刻补读一次:入队循环还没走完时可能就已有任务到了终态,那些变化没有通知可收
  void catchUp(batch);
}

async function catchUp(batch: BatchWatch): Promise<void> {
  let scope: RemotionQueueScope;
  try {
    scope = await batch.queue.get({ projectId: batch.projectId, chapterId: batch.chapterId });
  } catch {
    return; // 这一次读不到就靠通知接着看
  }
  if (current !== batch || batch.settled) return;
  // 回包是主进程处理请求时采样的,回包前还要等磁盘读才发出(remotion-queue-ipc.ts 的 get),期间队列
  // 可以提交并发出通知——所以回包可能比已收到的通知旧。通知是权威:收到过通知的任务不被回包覆盖,
  // 否则刚失败的那镜会被写回「渲染中」,它之后不再有通知,本批就永远凑不齐全部终态。
  for (const job of scope.jobs) {
    if (batch.labelByJobId.has(job.jobId) && !batch.notified.has(job.jobId)) batch.statusByJobId.set(job.jobId, job.status);
  }
  // 收到过通知时这份读数可能已经旧了:结算要的原因与状态得重新取,不拿它报
  await settleIfAllTerminal(batch, batch.notified.size === 0 ? scope : undefined);
}

function allTerminal(batch: BatchWatch): boolean {
  for (const jobId of batch.labelByJobId.keys()) {
    const status = batch.statusByJobId.get(jobId);
    if (!status || !TERMINAL_STATUSES.has(status)) return false;
  }
  return true;
}

async function settleIfAllTerminal(batch: BatchWatch, scope?: RemotionQueueScope): Promise<void> {
  if (current !== batch || batch.settled || !allTerminal(batch)) return;
  await settle(batch, scope);
}

/** 结算只做一次,以当时的读数为准。兜底到点时只有已失败的算数,还在排的、还在渲的不等了。 */
async function settle(batch: BatchWatch, scope?: RemotionQueueScope): Promise<void> {
  if (current !== batch || batch.settled) return;
  release(batch);
  if (!scope) {
    try {
      scope = await batch.queue.get({ projectId: batch.projectId, chapterId: batch.chapterId });
    } catch {
      scope = undefined; // 读不到原因:用通知里已知的失败镜号弹一条不带原因的提示
    }
  }
  const failed: Array<{ jobId: string; label: RemotionShotLabel; job?: FailureJob }> = [];
  if (scope) {
    for (const job of scope.jobs) {
      const label = batch.labelByJobId.get(job.jobId);
      if (label && FAILURE_STATUSES.has(job.status)) failed.push({ jobId: job.jobId, label, job });
    }
  } else {
    for (const [jobId, label] of batch.labelByJobId) {
      const status = batch.statusByJobId.get(jobId);
      if (status && FAILURE_STATUSES.has(status)) failed.push({ jobId, label });
    }
  }
  if (failed.length === 0) return;

  const groups = groupRemotionShotFailures(
    failed.flatMap((entry) => (entry.job ? [entry.job] : [])),
    batch.labelByJobId,
  );
  const labels = failed.map((entry) => entry.label);
  // 「全是登记之前就已失败的旧任务」:登记时读数已是失败,且观察期间没有被重新排过队
  const stale = failed.every((entry) => batch.failedAtRegistration.has(entry.jobId) && !batch.revived.has(entry.jobId));
  // 原始报错经诊断日志桥写盘(不走 console.error,缘由见件头):每组原因一条,报错放在 rawErrors 键下、整句不截。
  // 这里记的是给人排查用的,任务号之类的内部词不上屏、只进日志。
  const summary = stale ? "分镜视频没有重新渲染，仍是失败状态" : "分镜视频渲染失败";
  const base = { projectId: batch.projectId, chapterId: batch.chapterId, stale, failedShots: formatShotRanges(labels) };
  if (groups.length === 0) {
    void logEvent({
      level: "error",
      category: "workflow",
      message: `remotionShotBatch.failed ${summary}`,
      context: { ...base, rawErrors: ["没能读到失败原因"] },
    });
  }
  for (const group of groups) {
    void logEvent({
      level: "error",
      category: "workflow",
      message: `remotionShotBatch.failed ${summary}`,
      context: {
        ...base,
        reason: group.title,
        kind: group.kind,
        shots: formatShotRanges(group.shots),
        rawErrors: group.messages.length > 0 ? group.messages : ["没有记下原因"],
      },
    });
  }
  const notice = buildRemotionBatchFailureNotice({ groups, labels, stale });
  const action = notice.action;
  toast.error(notice.title, {
    description: notice.description,
    duration: REMOTION_BATCH_FAILURE_TOAST_DURATION_MS,
    ...(action ? { action: { label: action.label, onClick: () => openSettingsSection(action.sectionId) } } : {}),
  });
}

/** 测试复位:退订当前批次、清掉兜底计时。 */
export function resetRemotionBatchWatchForTests(): void {
  if (current) release(current);
}
