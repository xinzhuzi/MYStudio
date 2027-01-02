import crypto from "node:crypto";
import { captureGenerationCatalog, assertGenerationCatalogCurrent, assertGenerationShardBytes, type GenerationCatalog } from "./studio-workflow-generation-catalog";
import { planStudioWorkflowGeneration } from "./studio-workflow-generation-plan";
import path from "node:path";
import {
  isSafeShardFileName,
  parseStudioWorkflowShardManifest,
  planStudioWorkflowShards,
} from "../../lib/storage/studio-workflow-shards";
import { retainStudioWorkflowWindowShardReferences } from "../../lib/storage/studio-workflow-window-plan";
import type {
  StudioWorkflowWindowReadRequest,
  StudioWorkflowWindowReadResponse,
  StudioWorkflowWindowSaveQuery,
  StudioWorkflowWindowSaveRequest,
  StudioWorkflowWindowSaveResult,
} from "../../types/studio-workflow-window";
import type { PendingStudioSave } from "../../types/studio-quit-save-handshake";
import { normalizeStoredJson } from "./pretty-json";
import { withFileStorageMutationLocks } from "./storage-mutation-locks";
import {
  admitStudioWorkflowReadProject,
  captureStudioWorkflowReadLayout,
  captureStudioWorkflowWindowCooperative,
  type StudioWorkflowWindowCapture,
} from "./studio-workflow-read-window";
import type { createStudioWorkflowProjectGate, StudioWorkflowSessionOwner } from "./studio-workflow-project-gate";
import { createStudioWorkflowCooperative, type StudioWorkflowCooperative, type StudioWorkflowStepTurn } from "./studio-workflow-cooperative";

import { matchesStudioWorkflowSaveImageCooperative, prepareStudioWorkflowSaveBundleCooperative, publishStudioWorkflowSaveBundleCooperative, studioWorkflowSavePlan, type StudioWorkflowSavePlan, type StudioWorkflowSaveTransaction } from "./studio-workflow-save-journal";
import { sameStudioWorkflowSnapshotDigest } from "./studio-workflow-store-snapshot";
import { createSupersededShardRecycleRunner, type SupersededShardRecycle, type SupersededShardRecycleInput } from "./studio-workflow-shard-recycle";

type Capture = StudioWorkflowWindowCapture;
type Gate = ReturnType<typeof createStudioWorkflowProjectGate>;
type Receipt = StudioWorkflowWindowSaveResult;

interface Source {
  readonly sourceToken: string;
  readonly request: Readonly<StudioWorkflowWindowReadRequest>;
  readonly owner: StudioWorkflowSessionOwner;
  baseline: Capture | null;
  catalog: GenerationCatalog | null;
  tail: string | null;
  pending: number;
  closed: boolean;
}

interface Submission {
  readonly source: Source;
  readonly digest: string;
  readonly generation: Readonly<{ protocol: 1; chapterId: string }> | null;
  readonly activeTarget: Readonly<{ chapterId: string }> | null;
  readonly predecessor: Submission | null;
  readonly receiptId: Readonly<Pick<Receipt, "projectId" | "readId" | "requestId">>;
  value: string | null;
  image: Capture | null;
  receipt: Readonly<Receipt>;
  done: Promise<Receipt>;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function label(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200 && !value.includes("\0");
}

function projectId(value: unknown): value is string {
  return label(value) && value !== "." && value !== ".." && !value.includes("/") && !value.includes("\\");
}

function validateRead(value: unknown): asserts value is StudioWorkflowWindowReadRequest {
  if (!record(value) || Object.keys(value).some((key) => !["projectId", "readId", "chapterId", "generation"].includes(key)) ||
      !Object.hasOwn(value, "projectId") || !Object.hasOwn(value, "readId") ||
      !projectId(value.projectId) || !label(value.readId) || (value.chapterId !== undefined && !projectId(value.chapterId)) ||
      (Object.hasOwn(value, "generation") && (!record(value.generation) || Object.keys(value.generation).length !== 1 || !Object.hasOwn(value.generation, "protocol") || value.generation.protocol !== 1))) {
    throw new Error("Invalid studio-workflow window read request");
  }
}

function validateQuery(value: unknown, save: boolean): asserts value is StudioWorkflowWindowSaveRequest {
  const fields = ["protocol", "projectId", "sourceToken", "readId", "requestId", ...(save ? ["predecessorRequestId", "value", ...(record(value) && Object.hasOwn(value, "generation") ? ["generation"] : []), ...(record(value) && Object.hasOwn(value, "activeTarget") ? ["activeTarget"] : [])] : [])];
  if (!record(value) || Object.keys(value).length !== fields.length || Object.keys(value).some((key) => !fields.includes(key)) ||
      value.protocol !== 1 || !projectId(value.projectId) || !label(value.sourceToken) || !label(value.readId) || !label(value.requestId) ||
      (save && (!(value.predecessorRequestId === null || label(value.predecessorRequestId)) || typeof value.value !== "string")) ||
      (save && Object.hasOwn(value, "generation") && (!record(value.generation) || Object.keys(value.generation).length !== 2 ||
        !Object.hasOwn(value.generation, "protocol") || !Object.hasOwn(value.generation, "chapterId") ||
        value.generation.protocol !== 1 || !projectId(value.generation.chapterId))) ||
      (save && Object.hasOwn(value, "activeTarget") && (Object.hasOwn(value, "generation") || !record(value.activeTarget) ||
        Object.keys(value.activeTarget).length !== 1 || !Object.hasOwn(value.activeTarget, "chapterId") || !projectId(value.activeTarget.chapterId)))) {
    throw new Error("Invalid studio-workflow window save request");
  }
}

/** Internal marker so the receipt can tell a lost window owner from a project gate rejection. */
class OwnerChangedError extends Error {}

function assertOwner(owner: StudioWorkflowSessionOwner): void {
  if (!owner || !owner.isCurrent()) throw new OwnerChangedError("Main-window owner changed");
}

function sameOwner(left: StudioWorkflowSessionOwner, right: StudioWorkflowSessionOwner): boolean {
  return left.sender === right.sender && left.frame === right.frame && left.url === right.url;
}

function imageKey(capture: Capture): string {
  return JSON.stringify([capture.project, capture.layout.signature, capture.response.fingerprint,
    capture.registeredIdentities, capture.canonicalFile]);
}

function contentKey(capture: Capture): string {
  return JSON.stringify([capture.project, capture.response.fingerprint, capture.registeredIdentities, capture.canonicalFile]);
}

function sameBytes(left: Capture, right: Capture): boolean {
  return Boolean(left.snapshot && right.snapshot) &&
    left.snapshot!.manifest.raw === right.snapshot!.manifest.raw &&
    left.snapshot!.shards.length === right.snapshot!.shards.length &&
    left.snapshot!.shards.every((file, index) => sameStudioWorkflowSnapshotDigest(file, right.snapshot!.shards[index]));
}

function sameImage(left: Capture, right: Capture): boolean {
  if (imageKey(left) !== imageKey(right)) return false;
  return sameBytes(left, right);
}

/** 当前盘面布局签名;探不出来回 null(调用方按"没证明布局动了"处理)。 */
function currentLayoutSignature(root: string): string | null {
  try { return captureStudioWorkflowReadLayout(root).signature; } catch { return null; }
}

/** 同一份内容(逐片字节与身份全同),布局签名不计。改名迁移后用它证明"盘面没变/已发布"。 */
function sameContentImage(left: Capture, right: Capture): boolean {
  return contentKey(left) === contentKey(right) && left.response.kind === right.response.kind && sameBytes(left, right);
}

/** 只有布局签名变了:内容逐片可证相同。分型用它(方向不限)。 */
function layoutOnlyChange(baseline: Capture, observed: Capture): boolean {
  return sameContentImage(baseline, observed) && observed.layout.signature !== baseline.layout.signature;
}

/** C 采纳判据(design §4.2):只采纳把保存落到 canonical `store/studio-workflow` 的布局变化;反向搬家不采纳。 */
function adoptableLayoutMigration(baseline: Capture, observed: Capture): boolean {
  if (!layoutOnlyChange(baseline, observed) || !baseline.snapshot || !observed.snapshot) return false;
  const root = baseline.project.root;
  return observed.snapshot.shardDirectory === path.join(root, "store", "studio-workflow");
}

/**
 * 出回执那次采样与发布计划逐项比(1214 C):项目根与身份、布局签名、清单原文与清单的物理身份、每片的名、sha256、字节数、
 * 物理身份、正文文件的证据。采样器自己已经核过的不再重复:登记片不互为别名、登记次序就是清单次序、清单采样期间没被换过。
 * 计划里哪一项没有身份可比(发布正常返回之后不会这样),就不比,交回调用方照旧整读。
 */
function matchesPlan(plan: StudioWorkflowSavePlan, observed: Capture, allowLayoutChange = false): boolean {
  const snapshot = observed.snapshot;
  if (!snapshot || observed.project.root !== plan.projectRoot || observed.project.identity !== plan.projectIdentity ||
      (!allowLayoutChange && observed.layout.signature !== plan.layoutSignature) || plan.manifest.identity === null) return false;
  if (snapshot.manifest.raw !== plan.manifest.raw || observed.registeredIdentities[0] !== plan.manifest.identity) return false;
  if (snapshot.shards.length !== plan.shards.length) return false;
  if (!plan.shards.every((shard, index) => shard.identity !== null && sameStudioWorkflowSnapshotDigest(snapshot.shards[index], shard) &&
      observed.registeredIdentities[index + 1] === shard.identity)) return false;
  if (!plan.canonical) return observed.response.canonical === null;
  if (observed.response.canonical?.relativePath !== plan.canonical.relativePath) return false;
  const file = observed.canonicalFile;
  const evidence = plan.canonical.evidence;
  return evidence ? file !== null && file.identity === evidence.identity && Buffer.byteLength(file.raw, "utf8") === evidence.byteLength &&
      crypto.createHash("sha256").update(file.raw, "utf8").digest("hex") === evidence.sha256
    : file === null;
}

function ownSet(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

function parseEnvelope(value: string): { state: Record<string, unknown>; version: number } {
  const parsed: unknown = JSON.parse(value);
  if (!record(parsed) || !record(parsed.state) || !Number.isSafeInteger(parsed.version) || (parsed.version as number) < 0) {
    throw new Error("Invalid submitted studio-workflow envelope");
  }
  return { state: parsed.state, version: parsed.version as number };
}

function planWindow(value: string, baseline: Capture, admission: { activate: string | null; window: string | null }) {
  const snapshot = baseline.snapshot;
  if (!snapshot || !baseline.response.value) throw new Error("Save requires a SHARDED source");
  const submitted = parseEnvelope(value);
  const sampled = parseEnvelope(baseline.response.value);
  // A partial window does not own sampled keys it omits. Define own data keys so
  // persisted names such as __proto__ never invoke an inherited setter.
  for (const [key, entry] of Object.entries(sampled.state)) {
    if (!Object.hasOwn(submitted.state, key)) ownSet(submitted.state, key, entry);
  }
  const manifest = parseStudioWorkflowShardManifest(snapshot.manifest.raw);
  if (!manifest) throw new Error("Invalid source manifest");
  // Old full-layout shards mix chapters; this window cannot safely migrate them.
  if (manifest.chapterIndex === undefined) throw new Error("Window save requires a chapter index; full-layout SHARDED saves are not admitted");
  const oldChapters = sampled.state.novelChapters;
  const active = baseline.response.activeChapterId;
  // A read override selects a window, not a persisted active-target change.
  // The sampled index already has the read path's chapter ordering.
  const storedActive = typeof manifest.activeChapterId === "string" && manifest.activeChapterId
    ? manifest.activeChapterId
    : (Array.isArray(oldChapters) && record(oldChapters[0]) ? oldChapters[0].id : undefined) ?? null;
  // 改盘上活动章只有一条显式入口:请求带凭证,且凭证章 = 这次读窗口指定的章 = 基线读到的活动章 = 提交的状态里的活动章。
  // 四者不全相等(含读窗口不是按章读的)时,带凭证的保存另报一句,不混进下面不带凭证的守卫。
  const admitted = admission.activate !== null && admission.window !== null && admission.activate === admission.window
    && admission.activate === active && submitted.state.activeChapterId === active;
  if (admission.activate !== null && !admitted) throw new Error("Window save active target does not match the read window");
  if (submitted.version !== snapshot.version || submitted.state.activeChapterId !== active || (!admitted && active !== storedActive)) {
    throw new Error("Window save cannot change source version or active target");
  }
  const chapters = submitted.state.novelChapters;
  if (!Array.isArray(oldChapters) || !Array.isArray(chapters) || chapters.length !== oldChapters.length ||
      chapters.some((chapter, index) => !record(chapter) || !record(oldChapters[index]) ||
        chapter.id !== oldChapters[index].id || chapter.index !== oldChapters[index].index ||
        (chapter.id !== active && typeof chapter.sourceText === "string"))) {
    throw new Error("Window save cannot change chapter identity or index");
  }
  const plan = planStudioWorkflowShards(JSON.stringify(submitted), { emitChapterIndex: true });
  retainStudioWorkflowWindowShardReferences(plan, manifest);
  const published: Record<string, unknown> = JSON.parse(snapshot.manifest.raw);
  for (const [key, entry] of Object.entries(plan.manifest)) ownSet(published, key, entry);
  const manifestRaw = normalizeStoredJson(JSON.stringify(published));
  const names = new Set<string>();
  for (const name of plan.manifest.shards) {
    const parts = name.split("/");
    if (!isSafeShardFileName(name) || !name.endsWith(".json") || name.toLowerCase() === "manifest.json" ||
        (parts.length !== 1 && !(parts.length === 3 && parts[0] === "chapters")) || names.has(name)) {
      throw new Error("Invalid planned or retained workflow shard path");
    }
    names.add(name);
  }
  return { plan, manifestRaw };
}

export interface StudioWorkflowMainSaveContext {
  readonly gate: Gate;
  readonly allLocations: () => Record<string, string>;
  readonly yieldSliceMs?: number;
  /**
   * 发布成功（回执 published）后，把上一代清单登记、这一代不再登记的旧代次分片挪进回收目录（只挪不删）。
   * 不传就不做；服务自己不扫目录、不删文件。
   */
  readonly recycleSupersededShards?: SupersededShardRecycle;
}

/**
 * Session-only SHARDED saves. No exported raw writer. The only maintenance side effect is the
 * opt-in superseded-shard recycling after a published receipt (moves to the recycle folder, never deletes).
 */
export function createStudioWorkflowMainSaveService(context: StudioWorkflowMainSaveContext) {
  const sources = new Map<string, Source>();
  const submissions = new Map<string, Submission>();
  // 发布成功后回收被替掉的旧代次分片（只挪不删）；不接回收器就不做。
  const recycler = context.recycleSupersededShards ? createSupersededShardRecycleRunner(context.recycleSupersededShards) : null;
  // Weak interning shares raw snapshots for equal concurrent read windows. The
  // bounded key cache does not itself retain their expensive raw strings.
  const images = new Map<string, WeakRef<Capture>>();
  const intern = (capture: Capture): Capture => {
    const key = crypto.createHash("sha256").update(imageKey(capture)).digest("hex");
    const existing = images.get(key)?.deref();
    if (existing) return Object.freeze({ ...capture, snapshot: existing.snapshot,
      registeredIdentities: existing.registeredIdentities, canonicalFile: existing.canonicalFile });
    images.set(key, new WeakRef(capture));
    while (images.size > 64) images.delete(images.keys().next().value!);
    return capture;
  };
  const sourceFor = (request: StudioWorkflowWindowSaveQuery, owner: StudioWorkflowSessionOwner): Source => {
    assertOwner(owner);
    // Retired capabilities cannot accept new IDs, but their immutable
    // submissions retain private receipt and same-request idempotence access.
    const source = sources.get(request.sourceToken) ?? submissions.get(request.requestId)?.source;
    if (!source || source.sourceToken !== request.sourceToken || !sameOwner(source.owner, owner) || !source.owner.isCurrent() ||
        source.request.projectId !== request.projectId || source.request.readId !== request.readId) {
      throw new Error("Invalid or expired studio-workflow source capability");
    }
    return source;
  };
  const result = (submission: Submission, status: Receipt["status"], reason: string | null, cause: Receipt["cause"], fingerprint: string | null = null): Receipt => {
    const receipt: Receipt = { ...submission.receiptId, status, cause, reason, fingerprint, durable: false };
    submission.receipt = Object.freeze(receipt);
    return receipt;
  };
  const capture = (source: Source, coop: StudioWorkflowCooperative) =>
    captureStudioWorkflowWindowCooperative(source.request, context.allLocations, coop);

  const apply = async (submission: Submission): Promise<Receipt> => {
    const source = submission.source;
    const coop = createStudioWorkflowCooperative(context.yieldSliceMs);
    if (submission.predecessor) await submission.predecessor.done;
    const candidate = submission.predecessor?.image ?? source.baseline;
    if (source.closed || !candidate || (submission.predecessor && submission.predecessor.receipt.status !== "published")) {
      source.closed = true;
      submission.value = null;
      source.baseline = null;
      source.catalog = null;
      if (submission.predecessor) submission.predecessor.image = null;
      // 前一笔失败时盘面停在哪一副像,前一笔的回执知道;带上它的指纹,重试才判得出「盘面自失败后有没有再动」。
      return result(submission, "conflict", "The captured predecessor did not publish; a fresh read is required", "predecessor-not-published",
        submission.predecessor?.receipt.fingerprint ?? null);
    }
    // 协作步骤会 await；这里落成非空常量，闭包里不再依赖收窄。
    const admittedBaseline: Capture = candidate;
    try {
      assertOwner(source.owner);
      return await context.gate.withProject(source.request.projectId, async () => {
        assertOwner(source.owner);
        await coop.boundary();
        // 项目根/身份、内容、注册次序都交给下面的采样与判据一起判,避免两处口径分叉。
        let drift: Receipt["cause"] = null;
        let driftReason = "Captured workflow source changed; a fresh read is required";
        // 采样成功时盘面指纹;失败回执带上它,渲染侧重试据此判断盘面自失败后有没有再动。
        let driftFingerprint: string | null = null;
        let currentImage: Capture = admittedBaseline;
        if (drift === null) {
          try {
            const observed = await capture(source, coop);
            driftFingerprint = observed.response.fingerprint;
            if (!sameImage(currentImage, observed)) {
              if (layoutOnlyChange(currentImage, observed)) {
                // 只采纳一次"平铺 → store/"改名迁移;生成保存是章级一次性凭证,不采纳;反向搬家也不采纳。
                if (submission.generation === null && adoptableLayoutMigration(currentImage, observed)) {
                  currentImage = observed;
                  source.baseline = observed;
                } else {
                  drift = "layout-migrated";
                }
              } else {
                drift = "source-changed";
              }
            }
          } catch (error) {
            // The sample itself failed: never guess a layout-only migration, but keep the
            // original error text for receipts and evidence. If the layout did move, say so
            // instead of blaming an external rewrite.
            const moved = currentLayoutSignature(currentImage.project.root);
            drift = moved !== null && moved !== currentImage.layout.signature ? "layout-migrated" : "source-changed";
            driftReason = `${driftReason}; capture failed: ${String(error)}`;
          }
        }
        await coop.boundary();
        if (drift !== null) {
          source.closed = true;
          // 指纹只在盘面仍是我们自己的像时交出(改名迁移:内容逐片同一);source-changed 的盘面是别人的,
          // 交出它会顺着链接力保存免确认覆盖外来内容——那一路恒要显式确认。
          return result(submission, "conflict", driftReason, drift, drift === "layout-migrated" ? driftFingerprint : null);
        }
        // 采纳改名迁移时上面会把基线换成 observed；后续协作步骤还要 await，落成非空常量再往下用。
        const image: Capture = currentImage;
        if (submission.generation) {
          try { assertGenerationCatalogCurrent(source.catalog!); }
          catch (error) { source.closed = true; return result(submission, "conflict", String(error), "generation-changed"); }
        }
        let expected: StudioWorkflowSaveTransaction | null = null;
        const classify = async (error: unknown, published: boolean = false): Promise<Receipt> => {
          try {
            const observed = await capture(source, coop);
            // 协作让出期间,进程内别的读者可能触发应用自己的布局迁移(ensureProjectStoreLayout 不拿项目锁)。
            // 只要内容与发布计划逐片同一、身份因改名未变,布局搬过也算已发布;盘面与基线同一内容则算未写成。
            const layoutMoved = observed.snapshot !== null && image.snapshot !== null &&
              observed.layout.signature !== image.layout.signature;
            // 发布正常返回:出回执这次采样与发布计划逐项对上就是已发布,后镜像不再整读一遍(1214 C)。
            // 对不上,或者发布抛错走了失败路径:照旧整读(不走属性签名)。
            // 发布正常返回、或确实检测到布局迁移时,才用发布计划直接证明后像;其余失败路径照旧整读。
            const plan = expected && (published || layoutMoved) ? studioWorkflowSavePlan(expected) : null;
            if (expected && ((plan && (matchesPlan(plan, observed) || layoutMoved && matchesPlan(plan, observed, true))) ||
                await matchesStudioWorkflowSaveImageCooperative(expected, "after", true, coop))) {
              submission.image = intern(observed);
              if (submission.generation) source.closed = true;
              return result(submission, "published", null, null, observed.response.fingerprint);
            }
            if (sameImage(image, observed) || layoutMoved && sameContentImage(image, observed)) {
              if (submission.generation) {
                try { assertGenerationCatalogCurrent(source.catalog!); }
                catch (catalogError) { source.closed = true; return result(submission, "conflict", String(catalogError), "generation-changed"); }
              }
              // 已证明盘面未写成:盘面此刻就是 observed,指纹随回执交出,重试据此免确认重存。
              return result(submission, "not-published", String(error), "not-published", observed.response.fingerprint);
            }
          } catch (comparisonError) {
            // A failed comparison cannot establish either registered image.
            error = new Error(`${String(error)}; post-image comparison: ${String(comparisonError)}`);
          }
          // 布局签名变了只证明目录被搬过,证明不了盘面是哪一副像(外部写入、部分发布都可能);
          // 无法证明已发布或未发布时仍按 unknown-image 锁项目(design §3 274–276、§4.2)。
          source.closed = true;
          context.gate.block(source.request.projectId, "Unknown workflow publication image");
          return result(submission, "unknown", String(error), "unknown-image");
        };
        // 上一代清单登记、这一笔不再登记的旧代次分片：发布成功后挪进回收目录（只挪不删），回执不变。
        let recycleNames: string[] = [];
        let recycleInput: Omit<SupersededShardRecycleInput, "names"> | null = null;
        try {
          result(submission, "applying", null, null);
          const { plan, manifestRaw } = submission.generation
            ? planStudioWorkflowGeneration(submission.value!, image, submission.generation.chapterId, source.catalog!)
            : planWindow(submission.value!, image, { activate: submission.activeTarget?.chapterId ?? null, window: source.request.chapterId ?? null });
          if (recycler) {
            recycleNames = recycler.names(source.request.projectId, image.snapshot!.shards.map((file) => file.name), plan.manifest.shards);
            recycleInput = { projectRoot: image.project.root, shardDirectory: image.snapshot!.shardDirectory };
          }
          const planned = new Map(plan.files.map((file) => [file.name, file.content]));
          if (submission.generation) assertGenerationShardBytes(image.snapshot!.shardDirectory, plan.files);
          expected = await prepareStudioWorkflowSaveBundleCooperative(image, manifestRaw, planned, {
            ...submission.receiptId, digest: submission.digest,
          }, coop);
          await coop.boundary();
          const targets = [...plan.manifest.shards, "manifest.json"].map((name) => path.join(image.snapshot!.shardDirectory, name));
          if (recycler) targets.push(...recycleNames.map((name) => path.join(image.snapshot!.shardDirectory, name)));
          if (submission.generation) {
            targets.push(...source.catalog!.files.map((file) => file.path),
              ...image.snapshot!.shards.map((file) => path.join(image.snapshot!.shardDirectory, file.name)));
            if (image.response.canonical) targets.push(path.join(image.project.root, image.response.canonical.relativePath));
          }
          return await withFileStorageMutationLocks(targets, async () => {
            // 收窄在异步闭包里会丢（1214）:把非空基线里要用的几项先取出来。
            const baselineRoot = image.project.root;
            const baselineIdentity = image.project.identity;
            const baselineLayout = image.layout.signature;
            const baselineShardDirectory = image.snapshot!.shardDirectory;
            const assertAdmitted = () => {
              if (submission.generation) {
                assertGenerationCatalogCurrent(source.catalog!);
                assertGenerationShardBytes(baselineShardDirectory, plan.files);
              }
              const current = context.gate.admit(source.request.projectId);
              if (current.root !== baselineRoot || current.identity !== baselineIdentity) {
                throw new Error("Workflow source changed before manifest publication");
              }
            };
            // Before anything is written the whole store is no longer sampled a second time (1214 D): the journal's own
            // before-image comparison judges it — the project root and identity, the layout signature, the manifest read
            // whole at the start and again at the end, every retained shard against the attribute signature recorded at
            // preflight (created shards and any case without a signature are read), the canonical chapter file, the
            // registration order and aliases. Everything else the sample judged is still judged here: owner, generation
            // catalog and shard bytes, admission, the registration of the project and the layout signature.
            // 比对走协作版本、回一个 Promise 交给发布去等（1220）：同一个比对体按预算让出。同步版把整段核对压成一个不让出的整块，
            // 1220 真实库量测：16536 片上这一段卡主进程 82 秒。
            const assertBefore = (): StudioWorkflowStepTurn => {
              assertAdmitted();
              if (!expected) throw new Error("Workflow source changed before manifest publication");
              return matchesStudioWorkflowSaveImageCooperative(expected, "before", false, coop).then((matched) => {
                if (!matched) throw new Error("Workflow source changed before manifest publication");
              });
            };
            // Just before the manifest flip the whole store is not sampled a second time either. The full before-image
            // comparison that follows at once, with nothing written in between, judges the same facts at that same moment.
            const assertBeforeFlip = () => {
              assertAdmitted();
              const project = admitStudioWorkflowReadProject(source.request.projectId, context.allLocations);
              if (project.root !== baselineRoot || project.identity !== baselineIdentity ||
                  captureStudioWorkflowReadLayout(project.root).signature !== baselineLayout) {
                throw new Error("Workflow source changed before manifest publication");
              }
            };
            await publishStudioWorkflowSaveBundleCooperative(expected!, assertBefore, () => assertOwner(source.owner), assertBeforeFlip, coop);
            // Owner/navigation and terminal-log failures never roll back an
            // observed publication; pending records still fence future access.
            const receipt = await classify(new Error("Expected post-image was not verified"), true);
            return recycler && recycleInput ? recycler.run(source.request.projectId, recycleInput, recycleNames, receipt) : receipt;
          });
        } catch (error) {
          const receipt = await classify(error);
          // 发布其实成了、只是后面的步骤抛了：回执照样是已发布，旧片照收。锁已随上一步放出，这里按旧片重新拿一次。
          const input = recycleInput;
          if (recycler && input && receipt.status === "published" && recycleNames.length > 0) {
            await withFileStorageMutationLocks(recycleNames.map((name) => path.join(input.shardDirectory, name)), async () => {
              recycler.run(source.request.projectId, input, recycleNames, receipt);
            });
          }
          return receipt;
        }
      }, () => assertOwner(source.owner));
    } catch (error) {
      source.closed = true;
      // A gate/owner rejection occurs before this service mutates the disk. It
      // cannot prove a complete original image, so it is a conflict, not a lie
      // that this request is definitely not published.
      return result(submission, "conflict", String(error), error instanceof OwnerChangedError ? "session-changed" : "gate-rejected");
    } finally {
      submission.value = null;
      source.baseline = null;
      source.catalog = null;
      if (submission.predecessor) submission.predecessor.image = null;
      if (submission.receipt.status !== "published") source.closed = true;
    }
  };

  /** 主进程自源整库变更的内部属主(不绑定窗口,恒为当前)。 */
  const MAIN_MUTATION_OWNER = Object.freeze({});
  const service = {
    async read(request: StudioWorkflowWindowReadRequest, owner: StudioWorkflowSessionOwner): Promise<StudioWorkflowWindowReadResponse> {
      assertOwner(owner);
      validateRead(request);
      const generation = request.generation ? Object.freeze({ protocol: request.generation.protocol }) : null;
      const fixed = Object.freeze({ projectId: request.projectId, readId: request.readId,
        ...(request.chapterId !== undefined ? { chapterId: request.chapterId } : {}) });
      // A pure read (it only registers the session protection a shards-bearing project always gets):
      // queued behind another access of a not-yet-created project, it must survive that project's
      // first write instead of failing admission.
      return context.gate.withProject(fixed.projectId, async () => {
        assertOwner(owner);
        const coop = createStudioWorkflowCooperative(context.yieldSliceMs);
        const sampled = intern(await captureStudioWorkflowWindowCooperative(fixed, context.allLocations, coop));
        assertOwner(owner);
        if (sampled.response.kind !== "project-shards") return sampled.response;
        const catalog = generation ? captureGenerationCatalog(sampled.project.root, fixed.projectId) : null;
        if (catalog && !sameImage(sampled, await captureStudioWorkflowWindowCooperative(fixed, context.allLocations, coop))) throw new Error("Workflow changed during generation catalog capture");
        context.gate.protect(fixed.projectId);
        // Retire idle capabilities rather than retaining unbounded project raw
        // snapshots. Pending submissions and their fixed predecessors survive.
        for (const [token, old] of sources) {
          if (sources.size < 64) break;
          if (old.pending === 0) { old.baseline = null; old.catalog = null; if (old.tail) { const tail = submissions.get(old.tail); if (tail) tail.image = null; } sources.delete(token); }
        }
        if (sources.size >= 64) throw new Error("Workflow source capability capacity exceeded");
        const sourceToken = crypto.randomBytes(32).toString("base64url");
        const fixedOwner = Object.freeze({ sender: owner.sender, frame: owner.frame, url: owner.url, isCurrent: owner.isCurrent });
        sources.set(sourceToken, { sourceToken, request: fixed, owner: fixedOwner, baseline: sampled, catalog, tail: null, pending: 0, closed: false });
        return Object.freeze({ ...sampled.response, sourceToken });
      }, () => assertOwner(owner), { readOnly: true });
    },
    save(request: StudioWorkflowWindowSaveRequest, owner: StudioWorkflowSessionOwner): Promise<Receipt> {
      // No await before acceptance: all caller data and direct-predecessor
      // identity are captured before another read or submission can interleave.
      assertOwner(owner);
      validateQuery(request, true);
      const fixed = Object.freeze({ ...request, ...(request.generation ? { generation: Object.freeze({ ...request.generation }) } : {}),
        ...(request.activeTarget ? { activeTarget: Object.freeze({ ...request.activeTarget }) } : {}) });
      const source = sourceFor(fixed, owner);
      const valueDigest = crypto.createHash("sha256").update(fixed.value).digest("hex");
      const digestParts: unknown[] = [fixed.protocol, fixed.projectId, fixed.sourceToken, fixed.readId, fixed.requestId, fixed.predecessorRequestId, valueDigest];
      if (fixed.generation) digestParts.push([fixed.generation.protocol, fixed.generation.chapterId]);
      if (fixed.activeTarget) digestParts.push(["activeTarget", fixed.activeTarget.chapterId]);
      const digest = crypto.createHash("sha256").update(JSON.stringify(digestParts)).digest("hex");
      const existing = submissions.get(fixed.requestId);
      if (existing) {
        if (existing.source !== source || existing.digest !== digest) throw new Error("Request ID cannot be rebound to changed content or source");
        return existing.done;
      }
      if (fixed.generation && (!source.catalog || source.tail !== null || fixed.predecessorRequestId !== null)) throw new Error("Generation requires a fresh dedicated read source");
      if (source.closed || fixed.predecessorRequestId !== source.tail) throw new Error("Invalid direct workflow request predecessor");
      const predecessor = source.tail === null ? null : submissions.get(source.tail) ?? null;
      if (source.tail !== null && !predecessor) throw new Error("Missing workflow request predecessor");
      const receiptId = Object.freeze({ projectId: fixed.projectId, readId: fixed.readId, requestId: fixed.requestId });
      const submission: Submission = { source, digest, generation: fixed.generation ?? null, activeTarget: fixed.activeTarget ?? null, predecessor, receiptId, value: fixed.value, image: null,
        receipt: Object.freeze({ ...receiptId, status: "queued", cause: null, fingerprint: null, reason: null, durable: false }),
        done: Promise.resolve(null as unknown as Receipt) };
      submissions.set(fixed.requestId, submission);
      source.tail = fixed.requestId;
      source.pending += 1;
      submission.done = Promise.resolve().then(() => apply(submission)).finally(() => { source.pending -= 1; });
      return submission.done;
    },
    /**
     * 退出前保存握手的只读查询:主进程里仍在途的一笔(或几笔)。以来源的在途计数为准——计数未清零的来源下、
     * 回执仍是 queued / applying 的请求。计数已减、回执却停在 queued / applying 的幻影(apply 在 try 之前抛错)
     * 不列,否则每次退出都白等满预算。不触盘、不改任何回执。
     */
    pending(): PendingStudioSave[] {
      const active: PendingStudioSave[] = [];
      for (const submission of submissions.values()) {
        const status = submission.receipt.status;
        if (submission.source.pending > 0 && (status === "queued" || status === "applying")) {
          active.push({ projectId: submission.receiptId.projectId, readId: submission.receiptId.readId, requestId: submission.receiptId.requestId, status });
        }
      }
      return active;
    },
    /**
     * 只给 macOS 关窗那条路收尾用(窗口销毁后在途笔要到下一处属主核对才中止,而应用还活着):
     * 按请求号回回执原文,不认识的请求号不列。同样不触盘、不改回执。
     */
    receiptsFor(requestIds: readonly string[]): Receipt[] {
      const found: Receipt[] = [];
      for (const requestId of requestIds) {
        const submission = submissions.get(requestId);
        if (submission) found.push(submission.receipt);
      }
      return found;
    },
    async query(request: StudioWorkflowWindowSaveQuery, owner: StudioWorkflowSessionOwner): Promise<Receipt> {
      assertOwner(owner);
      validateQuery(request, false);
      const source = sourceFor(request, owner);
      const submission = submissions.get(request.requestId);
      if (!submission || submission.source !== source) throw new Error("Unknown workflow save request");
      // Receipt lookup is main-private and disk-free, including when the gate is
      // quarantined. It grants no new source and never retries publication.
      return submission.receipt;
    },
    /**
     * 主进程自源的整库变更(受保护项目的成片登记等):与窗口保存同一条捕获→计划→日志→发布链路。
     * update 收到当前完整信封原文,返回新信封原文;返回 null 表示无需写盘(幂等)。
     * 期间盘面被别的会话改过(conflict)就重新捕获重试,有限次;仍失败抛错,不静默吞。
     * 盘面没有分片存储(老整库/空项目)时返回 status "unsupported",由调用方退回落盘路径;
     * 只在「不是分片库」一种情形返回它,其它失败一律抛错。
     */
    async mutateWholeStore(
      targetProjectId: string,
      update: (value: string) => string | null,
    ): Promise<{ status: "written" | "unchanged" | "unsupported" }> {
      if (!projectId(targetProjectId)) throw new Error("Invalid studio-workflow project id");
      const owner: StudioWorkflowSessionOwner = Object.freeze({
        sender: MAIN_MUTATION_OWNER,
        frame: MAIN_MUTATION_OWNER,
        url: "mystudio://main/whole-store-mutation",
        isCurrent: () => true,
      });
      let lastFailure = "unknown";
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const readId = `main-mutation-${crypto.randomUUID()}`;
        const response = await service.read({ projectId: targetProjectId, readId }, owner);
        if (response.kind !== "project-shards" || !response.sourceToken || response.value === null) {
          return { status: "unsupported" };
        }
        const next = update(response.value);
        if (next === null) return { status: "unchanged" };
        const receipt = await service.save({
          protocol: 1,
          projectId: targetProjectId,
          sourceToken: response.sourceToken,
          readId,
          requestId: `main-mutation-${crypto.randomUUID()}`,
          predecessorRequestId: null,
          value: next,
        }, owner);
        if (receipt.status === "published") return { status: "written" };
        lastFailure = `${receipt.status}${receipt.cause ? `/${receipt.cause}` : ""}: ${receipt.reason ?? "no reason"}`;
        // 阻断/属主变化/盘面不可判:重试无意义,直接报错。
        if (receipt.status === "unknown" || receipt.cause === "gate-rejected" || receipt.cause === "session-changed") break;
      }
      throw new Error(`Main whole-store mutation did not publish (${lastFailure})`);
    },
  };
  return service;
}

export type StudioWorkflowMainSaveService = ReturnType<typeof createStudioWorkflowMainSaveService>;
