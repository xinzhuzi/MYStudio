import { afterEach, describe, expect, it, vi } from "vitest";
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowSaveQuery, StudioWorkflowWindowSaveRequest } from "@/types/studio-workflow-window";
import { readStudioWorkflowWindowFromMain } from "./studio-workflow-window-bridge";
import { submitStudioWorkflowWindowSave, StudioWorkflowWindowSaveFailure } from "./studio-workflow-window-save-bridge";

function receipt(request: StudioWorkflowWindowSaveQuery) {
  return { projectId: request.projectId, readId: request.readId, requestId: request.requestId,
    status: "published", cause: null, fingerprint: "a".repeat(64), reason: null, durable: false };
}

async function fixture() {
  const save = vi.fn(async (request: StudioWorkflowWindowSaveRequest): Promise<unknown> => receipt(request));
  const query = vi.fn(async (request: StudioWorkflowWindowSaveQuery): Promise<unknown> => receipt(request));
  const read = vi.fn(async (request: StudioWorkflowWindowReadRequest) => ({
    projectId: request.projectId, readId: request.readId, kind: "project-shards", activeChapterId: null,
    value: JSON.stringify({ state: { activeProjectId: request.projectId, activeChapterId: null }, version: 10 }),
    canonical: null, previousAgentWorkData: [], fingerprint: "b".repeat(64), sourceToken: "main-only-capability",
  }));
  const bridge = { readStudioWorkflowWindow: read, saveStudioWorkflowWindow: save, queryStudioWorkflowWindowSave: query };
  vi.stubGlobal("window", { fileStorage: bridge });
  const response = await readStudioWorkflowWindowFromMain("project-save");
  if (!response) throw new Error("Fixture read bridge is missing");
  return { response, save, query, read, bridge };
}

afterEach(() => vi.unstubAllGlobals());

describe("studio whole-window save bridge", () => {
  it("captures value, read, capability, request and exact predecessor synchronously", async () => {
    const f = await fixture();
    const pending: Array<{ request: StudioWorkflowWindowSaveRequest; resolve: (value: unknown) => void }> = [];
    f.save.mockImplementation((request) => new Promise((resolve) => { pending.push({ request, resolve }); }));
    const first = submitStudioWorkflowWindowSave(f.response, "first serialized payload");
    const second = submitStudioWorkflowWindowSave(f.response, "second serialized payload");
    expect(pending).toHaveLength(2);
    expect(pending[0]!.request).toMatchObject({ protocol: 1, value: "first serialized payload", predecessorRequestId: null,
      projectId: f.response.projectId, readId: f.response.readId, sourceToken: f.response.sourceToken });
    expect(pending[1]!.request).toMatchObject({ value: "second serialized payload", predecessorRequestId: pending[0]!.request.requestId });
    expect(pending[1]!.request.requestId).not.toBe(pending[0]!.request.requestId);
    expect(Object.isFrozen(pending[0]!.request)).toBe(true);
    let secondSettled = false;
    const observedSecond = second.then(() => { secondSettled = true; });
    pending[1]!.resolve(receipt(pending[1]!.request));
    await Promise.resolve();
    expect(secondSettled).toBe(false);
    pending[0]!.resolve(receipt(pending[0]!.request));
    await first;
    await observedSecond;
    const third = submitStudioWorkflowWindowSave(f.response, "third serialized payload");
    expect(pending[2]!.request.predecessorRequestId).toBe(pending[1]!.request.requestId);
    pending[2]!.resolve(receipt(pending[2]!.request));
    await third;
    expect(f.read).toHaveBeenCalledTimes(1);
    expect(f.query).not.toHaveBeenCalled();
  });

  it("captures bridge functions at submission and queries once after transport uncertainty without replay", async () => {
    const f = await fixture();
    f.save.mockRejectedValueOnce(new Error("transport lost after dispatch"));
    const saving = submitStudioWorkflowWindowSave(f.response, "fixed payload");
    const replacementQuery = vi.fn();
    Object.assign(f.bridge, { queryStudioWorkflowWindowSave: replacementQuery });
    await saving;
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.query).toHaveBeenCalledTimes(1);
    expect(replacementQuery).not.toHaveBeenCalled();
    const request = f.save.mock.calls[0]![0];
    expect(f.query.mock.calls[0]![0]).toEqual({ protocol: 1, projectId: request.projectId, readId: request.readId,
      sourceToken: request.sourceToken, requestId: request.requestId });
    expect(Object.isFrozen(f.query.mock.calls[0]![0])).toBe(true);
    expect(f.read).toHaveBeenCalledTimes(1);
  });

  it.each(["queued", "applying", "not-published", "conflict", "unknown"])("rejects %s and closes the source chain", async (status) => {
    const f = await fixture();
    f.save.mockImplementation(async (request) => ({ ...receipt(request), status, fingerprint: null, reason: "unconfirmed",
      cause: status === "queued" || status === "applying" ? null : "not-published" }));
    await expect(submitStudioWorkflowWindowSave(f.response, "one")).rejects.toThrow(status);
    expect(() => submitStudioWorkflowWindowSave(f.response, "two")).toThrow("closed");
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.query).not.toHaveBeenCalled();
    expect(f.read).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["project", { projectId: "another-project" }], ["read", { readId: "another-read" }],
    ["request", { requestId: "another-request" }], ["durability", { durable: true }],
    ["missing durability", { durable: undefined }], ["missing fingerprint", { fingerprint: null }],
    ["invalid fingerprint", { fingerprint: "not-sha256" }], ["published reason", { reason: "unexpected" }],
    ["invalid status", { status: "saved" }],
  ] as const)("rejects wrong %s receipt without query or reread", async (_name, patch) => {
    const f = await fixture();
    f.save.mockImplementation(async (request) => ({ ...receipt(request), ...patch }));
    await expect(submitStudioWorkflowWindowSave(f.response, "payload")).rejects.toThrow("receipt");
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.query).not.toHaveBeenCalled();
    expect(f.read).toHaveBeenCalledTimes(1);
  });

  it("rejects queued descendants after a malformed predecessor receipt", async () => {
    const f = await fixture();
    const pending: Array<{ request: StudioWorkflowWindowSaveRequest; resolve: (value: unknown) => void }> = [];
    f.save.mockImplementation((request) => new Promise((resolve) => { pending.push({ request, resolve }); }));
    const first = submitStudioWorkflowWindowSave(f.response, "one");
    const second = submitStudioWorkflowWindowSave(f.response, "two");
    const firstRejected = expect(first).rejects.toThrow("receipt");
    const secondRejected = expect(second).rejects.toThrow("receipt");
    pending[1]!.resolve(receipt(pending[1]!.request));
    pending[0]!.resolve({ ...receipt(pending[0]!.request), readId: "wrong" });
    await firstRejected;
    await secondRejected;
    expect(() => submitStudioWorkflowWindowSave(f.response, "three")).toThrow("closed");
  });

  it.each(["pending", "wrong", "rejected"])("keeps %s query outcome an observable failure", async (outcome) => {
    const f = await fixture();
    f.save.mockRejectedValueOnce(new Error("uncertain transport"));
    if (outcome === "rejected") f.query.mockRejectedValueOnce(new Error("query unavailable"));
    else f.query.mockImplementation(async (request) => outcome === "pending"
      ? { ...receipt(request), status: "applying", fingerprint: null }
      : { ...receipt(request), requestId: "other" });
    await expect(submitStudioWorkflowWindowSave(f.response, "payload")).rejects.toThrow();
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.query).toHaveBeenCalledTimes(1);
    expect(f.read).toHaveBeenCalledTimes(1);
  });

  it("fails closed when the capability exists but the whole-save bridge is missing", async () => {
    const f = await fixture();
    Object.assign(f.bridge, { saveStudioWorkflowWindow: undefined });
    expect(() => submitStudioWorkflowWindowSave(f.response, "payload")).toThrow("whole-save bridge");
    Object.assign(f.bridge, { saveStudioWorkflowWindow: f.save });
    expect(() => submitStudioWorkflowWindowSave(f.response, "later payload")).toThrow("closed");
    expect(f.save).not.toHaveBeenCalled();
    expect(f.query).not.toHaveBeenCalled();
  });

  it("does not accept a shape-only copy of the admitted source", async () => {
    const f = await fixture();
    expect(() => submitStudioWorkflowWindowSave({ ...f.response }, "payload")).toThrow("Unaccepted");
    expect(f.save).not.toHaveBeenCalled();
  });
});

describe("studio whole-window save receipt cause contract", () => {
  it.each([
    ["missing cause", (value: Record<string, unknown>) => { delete value.cause; }],
    ["unknown cause", (value: Record<string, unknown>) => { value.cause = "mystery-cause"; }],
    ["published with a cause", (value: Record<string, unknown>) => { value.cause = "not-published"; }],
    ["conflict with a null cause", (value: Record<string, unknown>) => {
      Object.assign(value, { status: "conflict", cause: null, fingerprint: null, reason: "unconfirmed" });
    }],
    ["not-published with a null cause", (value: Record<string, unknown>) => {
      Object.assign(value, { status: "not-published", cause: null, fingerprint: null, reason: "unconfirmed" });
    }],
  ])("rejects %s without querying or rereading", async (_name, patch) => {
    const f = await fixture();
    f.save.mockImplementation(async (request) => {
      const value: Record<string, unknown> = { ...receipt(request) };
      patch(value);
      return value;
    });
    await expect(submitStudioWorkflowWindowSave(f.response, "payload")).rejects.toThrow("receipt");
    expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.query).not.toHaveBeenCalled();
    expect(f.read).toHaveBeenCalledTimes(1);
  });

  it("throws a typed failure carrying the receipt's status, cause, reason and fingerprint", async () => {
    const f = await fixture();
    f.save.mockImplementation(async (request) => ({ ...receipt(request), status: "conflict", cause: "source-changed",
      fingerprint: null, reason: "external rewrite" }));
    const error: unknown = await submitStudioWorkflowWindowSave(f.response, "payload").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StudioWorkflowWindowSaveFailure);
    expect(error).toMatchObject({ status: "conflict", cause: "source-changed", reason: "external rewrite", fingerprint: null,
      message: "Studio window save conflict: external rewrite" });
  });
});
