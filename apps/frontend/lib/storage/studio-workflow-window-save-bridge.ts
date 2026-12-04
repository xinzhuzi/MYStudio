import type {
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

const chains = new WeakMap<StudioWorkflowWindowReadResponse, SaveChain>();
let requestSequence = 0;

function validateReceipt(value: unknown, request: StudioWorkflowWindowSaveQuery): StudioWorkflowWindowSaveResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid studio save receipt");
  const fields = Object.getOwnPropertyDescriptors(value);
  for (const key of ["projectId", "readId", "requestId", "status", "fingerprint", "reason", "durable"]) {
    if (!fields[key] || !("value" in fields[key])) throw new Error("Invalid studio save receipt fields");
  }
  const receipt = value as Record<string, unknown>;
  if (receipt.projectId !== request.projectId || receipt.readId !== request.readId || receipt.requestId !== request.requestId
    || receipt.durable !== false || typeof receipt.status !== "string" || !["queued", "applying", "published", "not-published", "conflict", "unknown"].includes(receipt.status)
    || !(receipt.fingerprint === null || typeof receipt.fingerprint === "string" && /^[a-f0-9]{64}$/.test(receipt.fingerprint))
    || !(receipt.reason === null || typeof receipt.reason === "string")
    || receipt.status === "published" && (receipt.fingerprint === null || receipt.reason !== null)) {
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
    if (receipt.status !== "published") throw new Error(`Studio window save ${receipt.status}: ${receipt.reason ?? "publication unconfirmed"}`);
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
