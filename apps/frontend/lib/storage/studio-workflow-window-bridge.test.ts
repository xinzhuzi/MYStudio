import { afterEach, describe, expect, it, vi } from "vitest";
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowReadResponse } from "@/types/studio-workflow-window";
import { isAcceptedStudioWorkflowWindowRead, readStudioWorkflowWindowFromMain } from "./studio-workflow-window-bridge";

function packet(request: StudioWorkflowWindowReadRequest): StudioWorkflowWindowReadResponse {
  return {
    projectId: request.projectId,
    readId: request.readId,
    kind: "project-shards",
    value: JSON.stringify({ state: {
      activeProjectId: request.projectId,
      activeChapterId: "chapter-837",
      novelChapters: [{ id: "chapter-837", index: 837, sourceText: "sampled source" }],
    }, version: 10 }),
    activeChapterId: "chapter-837",
    previousAgentWorkData: [{ episodeId: "chapter-836", data: "previous draft", nested: { revision: 1 } }],
    canonical: { chapterId: "chapter-837", relativePath: "novel/chapters/chapter-837.md", raw: "# canonical\n\ncanonical source" },
    fingerprint: "b".repeat(64),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("studio main window bridge admission", () => {
  it("preserves an optional main source capability on the accepted frozen packet", async () => {
    vi.stubGlobal("window", { fileStorage: { readStudioWorkflowWindow: async (request: StudioWorkflowWindowReadRequest) => ({
      ...packet(request), sourceToken: "opaque-main-handle",
    }) } });
    const response = await readStudioWorkflowWindowFromMain("p1");
    expect(response?.sourceToken).toBe("opaque-main-handle");
    expect(isAcceptedStudioWorkflowWindowRead(response)).toBe(true);
    expect(Object.isFrozen(response)).toBe(true);
  });

  it.each([null, undefined, 12, "", " ", " padded", "bad\0handle", "x".repeat(201)])("rejects a malformed present source capability %s", async (sourceToken) => {
    vi.stubGlobal("window", { fileStorage: { readStudioWorkflowWindow: async (request: StudioWorkflowWindowReadRequest) => ({
      ...packet(request), sourceToken,
    }) } });
    await expect(readStudioWorkflowWindowFromMain("p1")).rejects.toThrow();
  });

  it("rejects a source capability on a legacy response", async () => {
    vi.stubGlobal("window", { fileStorage: { readStudioWorkflowWindow: async (request: StudioWorkflowWindowReadRequest) => ({
      ...packet(request), kind: "project-legacy", sourceToken: "opaque-main-handle",
    }) } });
    await expect(readStudioWorkflowWindowFromMain("p1")).rejects.toThrow("capability");
  });

  it("returns undefined only when the optional bridge is absent", async () => {
    vi.stubGlobal("window", {});
    await expect(readStudioWorkflowWindowFromMain("p1")).resolves.toBeUndefined();
    vi.stubGlobal("window", { fileStorage: { readStudioWorkflowWindow: null } });
    await expect(readStudioWorkflowWindowFromMain("p1")).rejects.toThrow("bridge");
  });

  it("detaches, recursively freezes, and privately admits evidence", async () => {
    let original: StudioWorkflowWindowReadResponse | undefined;
    vi.stubGlobal("window", { fileStorage: { readStudioWorkflowWindow: async (request: StudioWorkflowWindowReadRequest) => {
      original = packet(request);
      return original;
    } } });

    const response = await readStudioWorkflowWindowFromMain("p1", "chapter-837");

    expect(response).toEqual(original);
    expect(response).not.toBe(original);
    expect(isAcceptedStudioWorkflowWindowRead(response)).toBe(true);
    expect(isAcceptedStudioWorkflowWindowRead(original)).toBe(false);
    expect(isAcceptedStudioWorkflowWindowRead({ ...response })).toBe(false);
    expect(Object.isFrozen(response)).toBe(true);
    expect(Object.isFrozen(response?.canonical)).toBe(true);
    expect(Object.isFrozen(response?.previousAgentWorkData)).toBe(true);
    expect(Object.isFrozen((response?.previousAgentWorkData[0] as { nested: object }).nested)).toBe(true);
    original!.canonical!.raw = "# changed";
    expect(response?.canonical?.raw).toBe("# canonical\n\ncanonical source");
  });

  it("assigns distinct request IDs synchronously and admits reversed completions independently", async () => {
    const pending: Array<{ request: StudioWorkflowWindowReadRequest; resolve: (value: StudioWorkflowWindowReadResponse) => void }> = [];
    vi.stubGlobal("window", { fileStorage: { readStudioWorkflowWindow: (request: StudioWorkflowWindowReadRequest) => new Promise<StudioWorkflowWindowReadResponse>((resolve) => {
      pending.push({ request, resolve });
    }) } });
    const first = readStudioWorkflowWindowFromMain("p1", "chapter-837");
    const second = readStudioWorkflowWindowFromMain("p1", "chapter-837");
    expect(pending).toHaveLength(2);
    expect(pending[0]!.request.readId).not.toBe(pending[1]!.request.readId);
    expect(Object.isFrozen(pending[0]!.request)).toBe(true);
    pending[1]!.resolve(packet(pending[1]!.request));
    expect(isAcceptedStudioWorkflowWindowRead(await second)).toBe(true);
    pending[0]!.resolve(packet(pending[0]!.request));
    expect(isAcceptedStudioWorkflowWindowRead(await first)).toBe(true);
  });

  it.each([
    ["project identity", (value: StudioWorkflowWindowReadResponse) => { value.projectId = "other"; }],
    ["read identity", (value: StudioWorkflowWindowReadResponse) => { value.readId = "other-read"; }],
    ["fingerprint", (value: StudioWorkflowWindowReadResponse) => { value.fingerprint = "not-a-sha"; }],
    ["kind", (value: StudioWorkflowWindowReadResponse) => { Object.assign(value, { kind: "damaged-preview" }); }],
    ["envelope", (value: StudioWorkflowWindowReadResponse) => { value.value = "{"; }],
    ["payload project", (value: StudioWorkflowWindowReadResponse) => { value.value = value.value!.replace('"p1"', '"p2"'); }],
    ["target window", (value: StudioWorkflowWindowReadResponse) => { value.activeChapterId = "chapter-836"; }],
    ["canonical identity", (value: StudioWorkflowWindowReadResponse) => { value.canonical!.chapterId = "chapter-836"; }],
    ["canonical path", (value: StudioWorkflowWindowReadResponse) => { value.canonical!.relativePath = "../elsewhere.md"; }],
    ["canonical raw", (value: StudioWorkflowWindowReadResponse) => { value.canonical!.raw = "malformed markdown"; }],
    ["unknown non-JSON evidence", (value: StudioWorkflowWindowReadResponse) => { value.previousAgentWorkData.push(new Date()); }],
    ["empty value", (value: StudioWorkflowWindowReadResponse) => { value.kind = "empty"; }],
  ] as const)("rejects an invalid %s instead of minting evidence", async (_name, mutate) => {
    let original: StudioWorkflowWindowReadResponse | undefined;
    vi.stubGlobal("window", { fileStorage: { readStudioWorkflowWindow: async (request: StudioWorkflowWindowReadRequest) => {
      original = packet(request);
      mutate(original);
      return original;
    } } });
    await expect(readStudioWorkflowWindowFromMain("p1", "chapter-837")).rejects.toThrow();
    expect(isAcceptedStudioWorkflowWindowRead(original)).toBe(false);
  });

  it("keeps rejection from a present bridge distinct from absence", async () => {
    vi.stubGlobal("window", { fileStorage: { readStudioWorkflowWindow: async () => { throw new Error("sample damaged"); } } });
    await expect(readStudioWorkflowWindowFromMain("p1")).rejects.toThrow("sample damaged");
  });

  it("admits a proven empty initial sample with no canonical or predecessor", async () => {
    vi.stubGlobal("window", { fileStorage: { readStudioWorkflowWindow: async (request: StudioWorkflowWindowReadRequest) => ({
      projectId: request.projectId, readId: request.readId, kind: "empty", value: null,
      activeChapterId: null, previousAgentWorkData: [], canonical: null, fingerprint: "c".repeat(64),
    }) } });
    const response = await readStudioWorkflowWindowFromMain("p1");
    expect(response?.kind).toBe("empty");
    expect(isAcceptedStudioWorkflowWindowRead(response)).toBe(true);
  });
});
