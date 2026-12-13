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
import { normalizeStoredJson } from "./pretty-json";
import { withFileStorageMutationLocks } from "./storage-mutation-locks";
import {
  admitStudioWorkflowReadProject,
  captureStudioWorkflowReadLayout,
  captureStudioWorkflowWindow,
  type StudioWorkflowWindowCapture,
} from "./studio-workflow-read-window";
import type { createStudioWorkflowProjectGate, StudioWorkflowSessionOwner } from "./studio-workflow-project-gate";

import { matchesStudioWorkflowSaveImage, prepareStudioWorkflowSaveBundle, publishStudioWorkflowSaveBundle, studioWorkflowSavePlan, type StudioWorkflowSavePlan, type StudioWorkflowSaveTransaction } from "./studio-workflow-save-journal";
import { sameStudioWorkflowSnapshotDigest } from "./studio-workflow-store-snapshot";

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
  const fields = ["protocol", "projectId", "sourceToken", "readId", "requestId", ...(save ? ["predecessorRequestId", "value", ...(record(value) && Object.hasOwn(value, "generation") ? ["generation"] : [])] : [])];
  if (!record(value) || Object.keys(value).length !== fields.length || Object.keys(value).some((key) => !fields.includes(key)) ||
      value.protocol !== 1 || !projectId(value.projectId) || !label(value.sourceToken) || !label(value.readId) || !label(value.requestId) ||
      (save && (!(value.predecessorRequestId === null || label(value.predecessorRequestId)) || typeof value.value !== "string")) ||
      (save && Object.hasOwn(value, "generation") && (!record(value.generation) || Object.keys(value.generation).length !== 2 ||
        !Object.hasOwn(value.generation, "protocol") || !Object.hasOwn(value.generation, "chapterId") ||
        value.generation.protocol !== 1 || !projectId(value.generation.chapterId)))) {
    throw new Error("Invalid studio-workflow window save request");
  }
}

function assertOwner(owner: StudioWorkflowSessionOwner): void {
  if (!owner || !owner.isCurrent()) throw new Error("Main-window owner changed");
}

function sameOwner(left: StudioWorkflowSessionOwner, right: StudioWorkflowSessionOwner): boolean {
  return left.sender === right.sender && left.frame === right.frame && left.url === right.url;
}

function imageKey(capture: Capture): string {
  return JSON.stringify([capture.project, capture.layout.signature, capture.response.fingerprint,
    capture.registeredIdentities, capture.canonicalFile]);
}

function sameImage(left: Capture, right: Capture): boolean {
  if (imageKey(left) !== imageKey(right) || !left.snapshot || !right.snapshot) return false;
  return left.snapshot.manifest.raw === right.snapshot.manifest.raw &&
    left.snapshot.shards.length === right.snapshot.shards.length &&
    left.snapshot.shards.every((file, index) => sameStudioWorkflowSnapshotDigest(file, right.snapshot!.shards[index]));
}

/**
 * 出回执那次采样与发布计划逐项比(1214 C):项目根与身份、布局签名、清单原文与清单的物理身份、每片的名、sha256、字节数、
 * 物理身份、正文文件的证据。采样器自己已经核过的不再重复:登记片不互为别名、登记次序就是清单次序、清单采样期间没被换过。
 * 计划里哪一项没有身份可比(发布正常返回之后不会这样),就不比,交回调用方照旧整读。
 */
function matchesPlan(plan: StudioWorkflowSavePlan, observed: Capture): boolean {
  const snapshot = observed.snapshot;
  if (!snapshot || observed.project.root !== plan.projectRoot || observed.project.identity !== plan.projectIdentity ||
      observed.layout.signature !== plan.layoutSignature || plan.manifest.identity === null) return false;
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

function planWindow(value: string, baseline: Capture) {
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
  if (submitted.version !== snapshot.version || submitted.state.activeChapterId !== active || active !== storedActive) {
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

/** Session-only SHARDED saves. No exported raw writer and no maintenance side effects. */
export function createStudioWorkflowMainSaveService(context: { gate: Gate; allLocations: () => Record<string, string> }) {
  const sources = new Map<string, Source>();
  const submissions = new Map<string, Submission>();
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
  const result = (submission: Submission, status: Receipt["status"], reason: string | null, fingerprint: string | null = null): Receipt => {
    const receipt: Receipt = { ...submission.receiptId, status, reason, fingerprint, durable: false };
    submission.receipt = Object.freeze(receipt);
    return receipt;
  };
  const capture = (source: Source) => captureStudioWorkflowWindow(source.request, context.allLocations);

  const apply = async (submission: Submission): Promise<Receipt> => {
    const source = submission.source;
    if (submission.predecessor) await submission.predecessor.done;
    const baseline = submission.predecessor?.image ?? source.baseline;
    if (source.closed || !baseline || (submission.predecessor && submission.predecessor.receipt.status !== "published")) {
      source.closed = true;
      submission.value = null;
      source.baseline = null;
      source.catalog = null;
      if (submission.predecessor) submission.predecessor.image = null;
      return result(submission, "conflict", "The captured predecessor did not publish; a fresh read is required");
    }
    try {
      assertOwner(source.owner);
      return await context.gate.withProject(source.request.projectId, async (project) => {
        assertOwner(source.owner);
        if (project.root !== baseline.project.root || project.identity !== baseline.project.identity || !sameImage(baseline, capture(source))) {
          source.closed = true;
          return result(submission, "conflict", "Captured workflow source changed; a fresh read is required");
        }
        if (submission.generation) {
          try { assertGenerationCatalogCurrent(source.catalog!); }
          catch (error) { source.closed = true; return result(submission, "conflict", String(error)); }
        }
        let expected: StudioWorkflowSaveTransaction | null = null;
        const classify = (error: unknown, published: boolean = false): Receipt => {
          try {
            const observed = capture(source);
            // 发布正常返回:出回执这次采样与发布计划逐项对上就是已发布,后镜像不再整读一遍(1214 C)。
            // 对不上,或者发布抛错走了失败路径:照旧整读(不走属性签名)。
            const plan = expected && published ? studioWorkflowSavePlan(expected) : null;
            if (expected && ((plan && matchesPlan(plan, observed)) || matchesStudioWorkflowSaveImage(expected, "after", true))) {
              submission.image = intern(observed);
              if (submission.generation) source.closed = true;
              return result(submission, "published", null, observed.response.fingerprint);
            }
            if (sameImage(baseline, observed)) {
              if (submission.generation) {
                try { assertGenerationCatalogCurrent(source.catalog!); }
                catch (catalogError) { source.closed = true; return result(submission, "conflict", String(catalogError)); }
              }
              return result(submission, "not-published", String(error));
            }
          } catch (comparisonError) {
            // A failed comparison cannot establish either registered image.
            error = new Error(`${String(error)}; post-image comparison: ${String(comparisonError)}`);
          }
          source.closed = true;
          context.gate.block(source.request.projectId, "Unknown workflow publication image");
          return result(submission, "unknown", String(error));
        };
        try {
          result(submission, "applying", null);
          const { plan, manifestRaw } = submission.generation
            ? planStudioWorkflowGeneration(submission.value!, baseline, submission.generation.chapterId, source.catalog!)
            : planWindow(submission.value!, baseline);
          const planned = new Map(plan.files.map((file) => [file.name, file.content]));
          if (submission.generation) assertGenerationShardBytes(baseline.snapshot!.shardDirectory, plan.files);
          expected = prepareStudioWorkflowSaveBundle(baseline, manifestRaw, planned, {
            ...submission.receiptId, digest: submission.digest,
          });
          const targets = [...plan.manifest.shards, "manifest.json"].map((name) => path.join(baseline.snapshot!.shardDirectory, name));
          if (submission.generation) {
            targets.push(...source.catalog!.files.map((file) => file.path),
              ...baseline.snapshot!.shards.map((file) => path.join(baseline.snapshot!.shardDirectory, file.name)));
            if (baseline.response.canonical) targets.push(path.join(baseline.project.root, baseline.response.canonical.relativePath));
          }
          return await withFileStorageMutationLocks(targets, () => {
            const assertAdmitted = () => {
              if (submission.generation) {
                assertGenerationCatalogCurrent(source.catalog!);
                assertGenerationShardBytes(baseline.snapshot!.shardDirectory, plan.files);
              }
              const current = context.gate.admit(source.request.projectId);
              if (current.root !== baseline.project.root || current.identity !== baseline.project.identity) {
                throw new Error("Workflow source changed before manifest publication");
              }
            };
            // Before anything is written the whole store is no longer sampled a second time (1214 D): the journal's own
            // before-image comparison judges it — the project root and identity, the layout signature, the manifest read
            // whole at the start and again at the end, every retained shard against the attribute signature recorded at
            // preflight (created shards and any case without a signature are read), the canonical chapter file, the
            // registration order and aliases. Everything else the sample judged is still judged here: owner, generation
            // catalog and shard bytes, admission, the registration of the project and the layout signature.
            const assertBefore = () => {
              assertAdmitted();
              if (!expected || !matchesStudioWorkflowSaveImage(expected, "before")) throw new Error("Workflow source changed before manifest publication");
            };
            // Just before the manifest flip the whole store is not sampled a second time either. The full before-image
            // comparison that follows at once, with nothing written in between, judges the same facts at that same moment.
            const assertBeforeFlip = () => {
              assertAdmitted();
              const project = admitStudioWorkflowReadProject(source.request.projectId, context.allLocations);
              if (project.root !== baseline.project.root || project.identity !== baseline.project.identity ||
                  captureStudioWorkflowReadLayout(project.root).signature !== baseline.layout.signature) {
                throw new Error("Workflow source changed before manifest publication");
              }
            };
            publishStudioWorkflowSaveBundle(expected!, assertBefore, () => assertOwner(source.owner), assertBeforeFlip);
            // Owner/navigation and terminal-log failures never roll back an
            // observed publication; pending records still fence future access.
            return classify(new Error("Expected post-image was not verified"), true);
          });
        } catch (error) {
          return classify(error);
        }
      }, () => assertOwner(source.owner));
    } catch (error) {
      source.closed = true;
      // A gate/owner rejection occurs before this service mutates the disk. It
      // cannot prove a complete original image, so it is a conflict, not a lie
      // that this request is definitely not published.
      return result(submission, "conflict", String(error));
    } finally {
      submission.value = null;
      source.baseline = null;
      source.catalog = null;
      if (submission.predecessor) submission.predecessor.image = null;
      if (submission.receipt.status !== "published") source.closed = true;
    }
  };

  return {
    async read(request: StudioWorkflowWindowReadRequest, owner: StudioWorkflowSessionOwner): Promise<StudioWorkflowWindowReadResponse> {
      assertOwner(owner);
      validateRead(request);
      const generation = request.generation ? Object.freeze({ protocol: request.generation.protocol }) : null;
      const fixed = Object.freeze({ projectId: request.projectId, readId: request.readId,
        ...(request.chapterId !== undefined ? { chapterId: request.chapterId } : {}) });
      // A pure read (it only registers the session protection a shards-bearing project always gets):
      // queued behind another access of a not-yet-created project, it must survive that project's
      // first write instead of failing admission.
      return context.gate.withProject(fixed.projectId, () => {
        assertOwner(owner);
        const sampled = intern(captureStudioWorkflowWindow(fixed, context.allLocations));
        assertOwner(owner);
        if (sampled.response.kind !== "project-shards") return sampled.response;
        const catalog = generation ? captureGenerationCatalog(sampled.project.root, fixed.projectId) : null;
        if (catalog && !sameImage(sampled, captureStudioWorkflowWindow(fixed, context.allLocations))) throw new Error("Workflow changed during generation catalog capture");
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
      const fixed = Object.freeze({ ...request, ...(request.generation ? { generation: Object.freeze({ ...request.generation }) } : {}) });
      const source = sourceFor(fixed, owner);
      const valueDigest = crypto.createHash("sha256").update(fixed.value).digest("hex");
      const digestParts: unknown[] = [fixed.protocol, fixed.projectId, fixed.sourceToken, fixed.readId, fixed.requestId, fixed.predecessorRequestId, valueDigest];
      if (fixed.generation) digestParts.push([fixed.generation.protocol, fixed.generation.chapterId]);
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
      const submission: Submission = { source, digest, generation: fixed.generation ?? null, predecessor, receiptId, value: fixed.value, image: null,
        receipt: Object.freeze({ ...receiptId, status: "queued", fingerprint: null, reason: null, durable: false }),
        done: Promise.resolve(null as unknown as Receipt) };
      submissions.set(fixed.requestId, submission);
      source.tail = fixed.requestId;
      source.pending += 1;
      submission.done = Promise.resolve().then(() => apply(submission)).finally(() => { source.pending -= 1; });
      return submission.done;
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
  };
}

export type StudioWorkflowMainSaveService = ReturnType<typeof createStudioWorkflowMainSaveService>;
