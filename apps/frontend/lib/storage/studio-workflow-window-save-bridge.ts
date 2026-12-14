import type {
  StudioWorkflowSaveCause,
  StudioWorkflowWindowReadResponse,
  StudioWorkflowWindowSaveQuery,
  StudioWorkflowWindowSaveRequest,
  StudioWorkflowWindowSaveResult,
} from "@/types/studio-workflow-window";
import { isAcceptedStudioWorkflowWindowRead } from "./studio-workflow-window-bridge";

interface SaveChain {
  tailId: string | null;
  tail: Promise<void> | null;
  closed: boolean;
}

type UnpublishedStatus = "queued" | "applying" | "not-published" | "conflict" | "unknown";

const SAVE_CAUSES: readonly StudioWorkflowSaveCause[] = [
  "predecessor-not-published", "layout-migrated", "source-changed", "generation-changed",
  "unknown-image", "gate-rejected", "session-changed", "not-published",
];

/** A non-published receipt keeps its machine-readable cause for the renderer's recovery text. */
export class StudioWorkflowWindowSaveFailure extends Error {
  readonly status: UnpublishedStatus;
  /** null only for queued/applying, which are not yet a terminal conflict. */
  readonly cause: StudioWorkflowSaveCause | null;
  readonly reason: string | null;
  readonly fingerprint: string | null;

  constructor(status: UnpublishedStatus, cause: StudioWorkflowSaveCause | null, reason: string | null, fingerprint: string | null) {
    super(`Studio window save ${status}: ${reason ?? "publication unconfirmed"}`);
    this.status = status;
    this.cause = cause;
    this.reason = reason;
    this.fingerprint = fingerprint;
  }
}

const chains = new WeakMap<StudioWorkflowWindowReadResponse, SaveChain>();
let requestSequence = 0;

function isSaveCause(value: unknown): value is StudioWorkflowSaveCause {
  return typeof value === "string" && (SAVE_CAUSES as readonly string[]).includes(value);
}

function validateReceipt(value: unknown, request: StudioWorkflowWindowSaveQuery): StudioWorkflowWindowSaveResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid studio save receipt");
  const fields = Object.getOwnPropertyDescriptors(value);
  for (const key of ["projectId", "readId", "requestId", "status", "cause", "fingerprint", "reason", "durable"]) {
    if (!fields[key] || !("value" in fields[key])) throw new Error("Invalid studio save receipt fields");
  }
  const receipt = value as Record<string, unknown>;
  const status = receipt.status;
  if (receipt.projectId !== request.projectId || receipt.readId !== request.readId || receipt.requestId !== request.requestId
    || receipt.durable !== false || typeof status !== "string" || !["queued", "applying", "published", "not-published", "conflict", "unknown"].includes(status)
    || !(receipt.fingerprint === null || typeof receipt.fingerprint === "string" && /^[a-f0-9]{64}$/.test(receipt.fingerprint))
    || !(receipt.reason === null || typeof receipt.reason === "string")
    || !(receipt.cause === null || isSaveCause(receipt.cause))
    || (status === "published" || status === "queued" || status === "applying" ? receipt.cause !== null : receipt.cause === null)
    || status === "published" && (receipt.fingerprint === null || receipt.reason !== null)) {
    throw new Error("Invalid studio save receipt identity/status");
  }
  return receipt as unknown as StudioWorkflowWindowSaveResult;
}

/** Capture the complete request and its direct predecessor before any await. */
export function submitStudioWorkflowWindowSave(response: StudioWorkflowWindowReadResponse, value: string): Promise<void> {
  if (!isAcceptedStudioWorkflowWindowRead(response) || response.kind !== "project-shards" || !response.sourceToken) {
    throw new Error("Unaccepted studio save source capability");
  }
  let chain = chains.get(response);
  if (!chain) {
    chain = { tailId: null, tail: null, closed: false };
    chains.set(response, chain);
  }
  if (chain.closed) throw new Error("Studio save source chain is closed; reload required");
  const bridge = typeof window === "undefined" ? undefined : window.fileStorage;
  const save = bridge?.saveStudioWorkflowWindow;
  const query = bridge?.queryStudioWorkflowWindowSave;
  if (typeof save !== "function" || typeof value !== "string") {
    chain.closed = true;
    throw new Error("Missing studio whole-save bridge or serialized payload for source capability");
  }
  const requestId = `studio-save-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}-${++requestSequence}`;
  const request: StudioWorkflowWindowSaveRequest = Object.freeze({
    protocol: 1, projectId: response.projectId, sourceToken: response.sourceToken,
    readId: response.readId, requestId, predecessorRequestId: chain.tailId, value,
  });
  const statusRequest: StudioWorkflowWindowSaveQuery = Object.freeze({
    protocol: 1, projectId: request.projectId, sourceToken: request.sourceToken, readId: request.readId, requestId,
  });
  const predecessor = chain.tail;
  chain.tailId = requestId;
  // Dispatch now: the main service captures/queues this immutable request itself.
  let transport: Promise<unknown>;
  try { transport = Promise.resolve(save.call(bridge, request)); }
  catch (error) { transport = Promise.reject(error); }
  const receive = async () => {
    let result: unknown;
    try { result = await transport; }
    catch (error) {
      if (typeof query !== "function") throw error;
      // An uncertain transport is reconciled once; never replay the save.
      result = await query.call(bridge, statusRequest);
    }
    const receipt = validateReceipt(result, statusRequest);
    if (receipt.status !== "published") {
      throw new StudioWorkflowWindowSaveFailure(receipt.status, receipt.cause, receipt.reason, receipt.fingerprint);
    }
    if (predecessor) await predecessor;
  };
  const submittedChain = chain;
  const completion = receive().catch((error: unknown) => {
    submittedChain.closed = true;
    throw error;
  });
  chain.tail = completion;
  // Keep the internal predecessor reference observed even when its caller drops it.
  void completion.catch(() => undefined);
  return completion;
}
