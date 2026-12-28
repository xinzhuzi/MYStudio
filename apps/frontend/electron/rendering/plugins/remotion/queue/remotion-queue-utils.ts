import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canTransitionRemotionStatus, transitionRemotionRenderJob } from "@/lib/studio/remotion/remotion-workspace-state";
import type { RemotionJobError, RemotionRenderJobTarget, RemotionRenderJobV1, RemotionStageStatus } from "@/types/remotion-workspace";
import { RemotionQueuePersistence, type RemotionQueueOptions } from "./remotion-queue-contract";

/**
 * Remotion 队列工具族——目标章判定/身份等价/ready/blocked 状态构造。file-size-reduction P3 拆出,体逐字保留。
 */
export function targetChapterId(target: RemotionRenderJobTarget): string {
  return target.chapterId;
}

export function sameJobIdentity(left: RemotionRenderJobV1, right: RemotionRenderJobV1): boolean {
  return left.projectId === right.projectId
    && JSON.stringify(left.target) === JSON.stringify(right.target)
    && left.inputHash === right.inputHash
    && left.bundleContentHash === right.bundleContentHash
    && left.renderSettingsHash === right.renderSettingsHash;
}

export function asReady(job: RemotionRenderJobV1): RemotionRenderJobV1 {
  if (job.status === "ready") return job;
  if (!canTransitionRemotionStatus(job.status, "ready")) throw new Error(`job ${job.jobId} 不允许恢复 ready`);
  return transitionOrThrow(job, { status: "ready", at: Date.now() });
}

export function asBlocked(job: RemotionRenderJobV1, at: number, error: RemotionJobError): RemotionRenderJobV1 {
  if (job.status === "blocked") return { ...job, error };
  return transitionOrThrow(job, { status: "blocked", at, error });
}

export function asStale(job: RemotionRenderJobV1, at: number, error: RemotionJobError): RemotionRenderJobV1 {
  if (job.status === "stale") return { ...job, error };
  return transitionOrThrow(job, { status: "stale", at, error });
}

/**
 * U-P6-2 α:succeeded 记录的产物是否已不在盘。仅当探针在场、记录带 outputPath 且探针
 * 明确返回 false 才算缺失;探针缺席/抛错/记录无 outputPath 一律按「仍在」处理
 * (保持 already-succeeded 原行为,绝不因探针故障误触重渲)。
 */
export function succeededOutputMissing(
  options: Pick<RemotionQueueOptions, "outputExists">,
  job: RemotionRenderJobV1,
): boolean {
  const probe = options.outputExists;
  const outputPath = job.outputPath;
  if (!probe || typeof outputPath !== "string" || !outputPath) return false;
  try {
    return probe(outputPath, job) === false;
  } catch (error) {
    console.error("[remotion-queue] outputExists 探针异常,按产物仍在处理:", job.jobId, error);
    return false;
  }
}

/**
 * succeeded 的唯一合法出路是 stale(状态机 succeeded→stale→ready/blocked):带上
 * output-missing 原因做中间态,后续 asReady/asBlocked 落到可重渲的状态。产物已确认
 * 不在盘,自中间态起就摘掉指向它的 outputPath/evidencePath——blocked 态不得挂着
 * 已知不存在的产物路径(消费方只读 job.outputPath 会被误导)。
 */
export function asOutputMissingStale(job: RemotionRenderJobV1, at: number): RemotionRenderJobV1 {
  const stale = asStale(job, at, {
    code: "output-missing",
    message: `已成功 job 的产物已不在盘: ${job.outputPath}`,
    stage: "S3",
  });
  return Object.fromEntries(
    Object.entries(stale).filter(([key]) => key !== "outputPath" && key !== "evidencePath"),
  ) as RemotionRenderJobV1;
}

export function transitionOrThrow(job: RemotionRenderJobV1, transition: {
  status: RemotionStageStatus;
  at: number;
  error?: RemotionJobError;
  outputPath?: string;
  evidencePath?: string;
}): RemotionRenderJobV1 {
  const result = transitionRemotionRenderJob(job, transition);
  if (!result.success) throw new Error(result.issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "));
  return result.value;
}

export function invalid(message: string): { accepted: false; reason: "invalid"; message: string } {
  return { accepted: false, reason: "invalid", message };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

export async function atomicWrite(filePath: string, content: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  // tmp 名含 pid+随机段：同进程并发原子写不得共用同名（rename 会互抢 ENOENT），
  // 跨进程残留 tmp 也互不干扰；孤儿 tmp 由下次成功写自然覆盖/无害残留。
  const temporaryPath = `${filePath}.${process.pid}-${crypto.randomUUID().slice(0, 8)}.tmp`;
  await fs.promises.writeFile(temporaryPath, content, "utf8");
  await fs.promises.rename(temporaryPath, filePath);
}

export interface RemotionQueuePersistenceRoots {
  /** queue-state.json 与 queue-events.jsonl 的共同目录。 */
  stateRoot: string;
  /** 兼容旧调用方;新实现必须与 stateRoot 相同。 */
  eventsRoot?: string;
}

function queueHistoryIdPath(root: string): string {
  return path.join(root, "queue-history-id.txt");
}

function createQueueHistoryId(): string {
  return crypto.randomUUID();
}

export function createRemotionQueueFilePersistence(roots: RemotionQueuePersistenceRoots): RemotionQueuePersistence {
  if (!path.isAbsolute(roots.stateRoot)) throw new Error("Remotion queue persistence stateRoot 必须是绝对路径");
  if (roots.eventsRoot !== undefined && roots.eventsRoot !== roots.stateRoot) {
    throw new Error("Remotion queue persistence stateRoot/eventsRoot 必须相同");
  }
  const root = roots.stateRoot;
  const eventsPath = path.join(root, "queue-events.jsonl");
  const snapshotPath = path.join(root, "queue-state.json");
  const historyIdPath = queueHistoryIdPath(root);
  let writeChain: Promise<unknown> = Promise.resolve();
  let historyId: string | undefined;
  function serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = writeChain.then(task, task);
    writeChain = run.then(() => undefined, () => undefined);
    return run;
  }
  async function ensureHistoryId(): Promise<string> {
    if (historyId) return historyId;
    const existing = (await readOptionalText(historyIdPath))?.trim();
    historyId = existing || createQueueHistoryId();
    if (!existing) await atomicWrite(historyIdPath, `${historyId}\n`);
    return historyId;
  }
  async function compactEvents(lastSeq: number): Promise<void> {
    const raw = await readOptionalText(eventsPath);
    if (raw === undefined) return;
    const tail = raw.split(/\r?\n/).filter(Boolean).filter((line) => {
      try {
        const value = JSON.parse(line) as { seq?: unknown };
        return typeof value.seq !== "number" || value.seq > lastSeq;
      } catch {
        return true;
      }
    });
    await atomicWrite(eventsPath, tail.length ? `${tail.join("\n")}\n` : "");
  }
  return {
    async load() {
      const snapshot = await readOptionalJson(snapshotPath);
      const rawEvents = await readOptionalText(eventsPath);
      const events = rawEvents
        ? rawEvents.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as unknown)
        : [];
      const snapshotHistoryId = isRecord(snapshot) && typeof snapshot.historyId === "string" ? snapshot.historyId : undefined;
      const eventHistoryIds = events
        .map((event) => isRecord(event) && typeof event.historyId === "string" ? event.historyId : undefined)
        .filter((value): value is string => Boolean(value));
      const knownHistoryId = snapshotHistoryId ?? eventHistoryIds[0];
      if (knownHistoryId && eventHistoryIds.some((value) => value !== knownHistoryId)) {
        throw new Error("Remotion queue 历史身份不一致");
      }
      if (knownHistoryId) historyId = knownHistoryId;
      return { snapshot, events };
    },
    async append(event) {
      await serialize(async () => {
        const currentHistoryId = await ensureHistoryId();
        const stamped = event.historyId ? event : { ...event, historyId: currentHistoryId };
        const previous = await readOptionalText(eventsPath) ?? "";
        await atomicWrite(eventsPath, `${previous}${JSON.stringify(stamped)}\n`);
      });
    },
    async writeSnapshot(snapshot) {
      await serialize(async () => {
        const currentHistoryId = await ensureHistoryId();
        const stamped = snapshot.historyId ? snapshot : { ...snapshot, historyId: currentHistoryId };
        await atomicWrite(snapshotPath, `${JSON.stringify(stamped, null, 2)}\n`);
        try {
          await compactEvents(stamped.lastSeq);
        } catch (error) {
          // Snapshot is the durable commit; retaining the full journal is safer than
          // turning a successful state commit into a data-loss path.
          console.error("[remotion-queue] 事件日志压缩失败,保留完整日志:", error);
          throw error;
        }
      });
    },
  };
}

/** 一次性迁移:旧布局事件日志与队列状态同目录;日志统一归位后搬到 logs/。
 * 目标已存在或来源不存在时 no-op;rename 跨卷(EXDEV)回退 copy(tmp+rename 原子
 * 落位,严防半截文件——load 逐行 JSON.parse 撞上即崩,08-20 事故同款死法)。
 * 同步实现:main.ts 在构造队列前调用,杜绝与懒加载 init() 的竞态。 */
export function migrateQueueEventsFileIfNeeded(sourcePath: string, targetPath: string): "moved" | "skipped" {
  if (sourcePath === targetPath || fs.existsSync(targetPath) || !fs.existsSync(sourcePath)) return "skipped";
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const content = fs.readFileSync(sourcePath, "utf8");
  const lines = content.split(/\r?\n/).filter(Boolean);
  for (const line of lines) {
    const parsed = JSON.parse(line) as { seq?: unknown };
    if (!Number.isSafeInteger(parsed.seq) || (parsed.seq as number) < 1) {
      throw new Error("Remotion queue legacy event log contains invalid sequence");
    }
  }
  const tempPath = `${targetPath}.${process.pid}.migrating`;
  fs.writeFileSync(tempPath, content, "utf8");
  fs.renameSync(tempPath, targetPath);
  // Retain the old source as a rollback copy; the new target is used by the app
  // after this point. Deleting the only legacy copy would make a failed migration
  // irreversible.
  return "moved";
}

export async function readOptionalText(filePath: string): Promise<string | undefined> {
  try {
    return await fs.promises.readFile(filePath, "utf8");
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") return undefined;
    throw error;
  }
}

export async function readOptionalJson(filePath: string): Promise<unknown | undefined> {
  const raw = await readOptionalText(filePath);
  return raw === undefined ? undefined : JSON.parse(raw) as unknown;
}

export function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

/**
 * 输出存在探针(装配用,U-P6-2 α)。产物根随 job 种类而异,与渲染器落盘同款:
 * - shot / 整章 current slot 相对 <项目根>/remotion(RemotionShotRenderer /
 *   RemotionChapterRenderer 的 workspaceRootForProject,publishCurrentSlot 拼绝对路径);
 * - 按场分段 chapter-scene 相对项目根(exports/<chapterId>/scenes/…,
 *   RemotionChapterRenderer.renderScene 用 projectRootForProject 拼绝对路径)。
 * 根按 job.projectId 解析,项目之间互不串判。
 */
export function createRemotionQueueOutputExistsProbe(
  projectRootForProject: (projectId: string) => string,
): (relativePath: string, job: RemotionRenderJobV1) => boolean {
  return (relativePath, job) => {
    const projectRoot = projectRootForProject(job.projectId);
    const root = job.target.kind === "chapter-scene" ? projectRoot : path.join(projectRoot, "remotion");
    return fs.existsSync(path.join(root, relativePath));
  };
}
