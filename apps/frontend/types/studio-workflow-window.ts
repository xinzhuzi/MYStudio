/** Complete main-process sampled read. A capability is session-only, never durable. */
export interface StudioWorkflowWindowReadRequest {
  projectId: string;
  readId: string;
  chapterId?: string;
  /** Capture main-private project entity authority for a fresh chapter generation. */
  generation?: { protocol: 1 };
}

export interface StudioWorkflowCanonicalRead {
  chapterId: string;
  relativePath: string;
  /** null means strictly proven absent; failures/malformed files must reject. */
  raw: string | null;
}

export interface StudioWorkflowWindowReadResponse {
  projectId: string;
  readId: string;
  kind: "project-shards" | "project-legacy" | "empty";
  value: string | null;
  activeChapterId: string | null;
  previousAgentWorkData: unknown[];
  canonical: StudioWorkflowCanonicalRead | null;
  /**
   * SHA-256 of the project, the kind, every registered file's name, byte length and sha256 (the manifest
   * included), and the canonical read. The window capture keeps no registered shard text in the heap.
   */
  fingerprint: string;
  /** Opaque main-owned source capability; only admitted SHARDED reads provide it. */
  sourceToken?: string;
}

export interface StudioWorkflowWindowSaveQuery {
  protocol: 1;
  projectId: string;
  sourceToken: string;
  readId: string;
  requestId: string;
}

export interface StudioWorkflowWindowSaveRequest extends StudioWorkflowWindowSaveQuery {
  predecessorRequestId: string | null;
  value: string;
  /** Fresh-source, complete explicit chapter replacement; no media approval implied. */
  generation?: { protocol: 1; chapterId: string };
  /** 显式把该章写成盘上活动章;只对为同一章读出的窗口放行;不与 generation 同用。 */
  activeTarget?: { chapterId: string };
}

/** Machine-readable reason a save did not publish; the renderer maps it to user text. */
export type StudioWorkflowSaveCause =
  | "predecessor-not-published"
  | "layout-migrated"
  | "source-changed"
  | "generation-changed"
  | "unknown-image"
  | "gate-rejected"
  | "session-changed"
  | "not-published";

export interface StudioWorkflowWindowSaveResult {
  projectId: string;
  readId: string;
  requestId: string;
  status: "queued" | "applying" | "published" | "not-published" | "conflict" | "unknown";
  /** Always null for published/queued/applying; non-null for every other status. */
  cause: StudioWorkflowSaveCause | null;
  /** Published: the image that landed. Non-published: the on-disk image proven at failure time, when the service could sample it. */
  fingerprint: string | null;
  reason: string | null;
  durable: false;
}
