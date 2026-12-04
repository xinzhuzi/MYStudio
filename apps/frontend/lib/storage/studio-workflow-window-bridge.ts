import type { StudioWorkflowWindowReadResponse } from "@/types/studio-workflow-window";
import { novelChapterMirrorRelativePath, parseNovelChapterMirror } from "@/lib/studio/novel";

const acceptedWindowReads = new WeakSet<object>();
let windowReadSequence = 0;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** IPC evidence must remain detached from bridge-owned objects and immutable. */
function cloneFrozenJson(value: unknown, ancestors = new Set<object>()): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (!value || typeof value !== "object" || ancestors.has(value)) throw new Error("Invalid studio window JSON evidence");
  const prototype: unknown = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) throw new Error("Invalid studio window evidence object");
  ancestors.add(value);
  try {
    const entries = Object.entries(Object.getOwnPropertyDescriptors(value));
    if (Array.isArray(value)) {
      if (Object.keys(value).length !== value.length) throw new Error("Invalid studio window evidence array");
      return Object.freeze(Array.from({ length: value.length }, (_, index) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !("value" in descriptor)) throw new Error("Invalid studio window evidence entry");
        return cloneFrozenJson(descriptor.value, ancestors);
      }));
    }
    return Object.freeze(Object.fromEntries(entries.map(([key, descriptor]) => {
      if (!("value" in descriptor)) throw new Error("Invalid studio window evidence property");
      return [key, cloneFrozenJson(descriptor.value, ancestors)];
    })));
  } finally {
    ancestors.delete(value);
  }
}

function validateWindowRead(value: unknown, projectId: string, readId: string, chapterId?: string): asserts value is StudioWorkflowWindowReadResponse {
  if (!isRecord(value) || value.projectId !== projectId || value.readId !== readId
    || !Array.isArray(value.previousAgentWorkData) || typeof value.fingerprint !== "string"
    || !/^[a-f0-9]{64}$/.test(value.fingerprint)
    || !(value.activeChapterId === null || typeof value.activeChapterId === "string" && value.activeChapterId.length > 0)) {
    throw new Error("Invalid studio main window response identity");
  }
  if (Object.hasOwn(value, "sourceToken") && (value.kind !== "project-shards" || typeof value.sourceToken !== "string"
    || value.sourceToken.length === 0 || value.sourceToken.length > 200 || value.sourceToken.includes("\0")
    || value.sourceToken.trim() !== value.sourceToken)) {
    throw new Error("Invalid studio main window source capability");
  }
  if (value.kind === "empty") {
    if (value.value !== null || value.activeChapterId !== null || value.canonical !== null || value.previousAgentWorkData.length !== 0) {
      throw new Error("Invalid studio empty window response");
    }
    return;
  }
  if ((value.kind !== "project-shards" && value.kind !== "project-legacy") || typeof value.value !== "string") {
    throw new Error("Invalid studio main window response kind/value");
  }
  const envelope: unknown = JSON.parse(value.value);
  if (!isRecord(envelope) || !isRecord(envelope.state) || !Number.isInteger(envelope.version)) throw new Error("Invalid studio main window envelope");
  const state = envelope.state;
  if (state.activeProjectId !== undefined && state.activeProjectId !== projectId) throw new Error("Invalid studio window payload project");
  if (state.activeChapterId !== value.activeChapterId) throw new Error("Invalid studio active window payload");
  if (chapterId !== undefined && value.activeChapterId !== chapterId) throw new Error("Unexpected studio chapter window");
  if (value.activeChapterId === null) {
    if (value.canonical !== null || value.previousAgentWorkData.length !== 0) throw new Error("Invalid studio absent chapter evidence");
    return;
  }
  const matches = Array.isArray(state.novelChapters)
    ? state.novelChapters.filter((entry) => isRecord(entry) && entry.id === value.activeChapterId) : [];
  const chapter: unknown = matches[0];
  if (matches.length !== 1 || !isRecord(chapter) || typeof chapter.index !== "number" || !Number.isInteger(chapter.index) || chapter.index < 1
    || !isRecord(value.canonical) || value.canonical.chapterId !== value.activeChapterId
    || value.canonical.relativePath !== novelChapterMirrorRelativePath(chapter.index)
    || !(value.canonical.raw === null || typeof value.canonical.raw === "string" && parseNovelChapterMirror(value.canonical.raw) !== null)) {
    throw new Error("Invalid studio canonical window evidence");
  }
}

/** Shape alone cannot mint a source: only packets admitted by the real bridge qualify. */
export function isAcceptedStudioWorkflowWindowRead(value: unknown): value is StudioWorkflowWindowReadResponse {
  return value !== null && typeof value === "object" && acceptedWindowReads.has(value);
}

/** Missing bridge preserves old installations; a present failed bridge must reject. */
export async function readStudioWorkflowWindowFromMain(projectId: string, chapterId?: string): Promise<StudioWorkflowWindowReadResponse | undefined> {
  const bridge = typeof window === "undefined" ? undefined : window.fileStorage;
  const read = bridge?.readStudioWorkflowWindow;
  if (read === undefined) return undefined;
  if (typeof read !== "function") throw new Error("Invalid studio main window bridge");
  const sequence = ++windowReadSequence;
  const readId = `studio-window-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}-${sequence}`;
  const request = Object.freeze({ projectId, readId, ...(chapterId === undefined ? {} : { chapterId }) });
  const response = cloneFrozenJson(await read.call(bridge, request));
  validateWindowRead(response, projectId, readId, chapterId);
  acceptedWindowReads.add(response);
  return response;
}
