// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import type { StudioWorkflowWindowReadResponse, StudioWorkflowWindowSaveRequest } from "../../types/studio-workflow-window";
import { createStudioWorkflowMainSaveService } from "./studio-workflow-main-save";
import { createStudioWorkflowProjectGate, type StudioWorkflowSessionOwner } from "./studio-workflow-project-gate";
import { withFileStorageMutationLock } from "./storage-mutation-locks";

const fixtures = createStorageTestFixtures();

afterEach(() => { vi.restoreAllMocks(); });

function fixture() {
  const pid = `project-${crypto.randomUUID()}`;
  const root = fs.realpathSync(fixtures.makeDir("workflow-main-save-pending-"));
  const write = (name: string, value: string) => {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, value);
    return target;
  };
  const state = { activeChapterId: "chapter-2", sourceBible: "bible", unknownKey: { keep: true },
    novelChapters: [{ id: "chapter-1", index: 1, title: "one", sourceText: "first body" },
      { id: "chapter-2", index: 2, title: "two", sourceText: "second body" }],
    storyboards: [{ id: "s1", episodeId: "chapter-1", text: "archived" }, { id: "s2", episodeId: "chapter-2", text: "current" }],
    agentWorkData: [{ id: "w1", episodeId: "chapter-1", content: "previous agent" }],
    materials: [{ id: "global", text: "shared" }] };
  const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 10 }), { emitChapterIndex: true });
  for (const file of plan.files) write(`store/studio-workflow/${file.name}`, file.content);
  const manifestPath = write("store/studio-workflow/manifest.json", JSON.stringify(plan.manifest));
  const allLocations = vi.fn(() => ({ [pid]: root }));
  const gate = createStudioWorkflowProjectGate(allLocations);
  // `armed` 为真后,保存那一次读 `yieldSliceMs` 就抛——apply 在 try 之前就死(P4 用);读窗口不受影响。
  const armed = { value: false };
  const service = createStudioWorkflowMainSaveService({
    gate, allLocations,
    get yieldSliceMs() { if (armed.value) throw new Error("slice getter boom"); return 50; },
  });
  const owner: StudioWorkflowSessionOwner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
  const read = (readId = crypto.randomUUID()) => service.read({ projectId: pid, readId }, owner);
  const request = (response: StudioWorkflowWindowReadResponse, requestId: string, predecessorRequestId: string | null = null, text = requestId): StudioWorkflowWindowSaveRequest => {
    const value = JSON.parse(response.value!);
    value.state.storyboards = [{ id: "s2", episodeId: "chapter-2", text }];
    return { protocol: 1, projectId: pid, readId: response.readId, sourceToken: response.sourceToken!, requestId, predecessorRequestId, value: JSON.stringify(value) };
  };
  const query = (request: StudioWorkflowWindowSaveRequest) => {
    const { protocol, projectId, sourceToken, readId, requestId } = request;
    return { protocol, projectId, sourceToken, readId, requestId };
  };
  return { pid, root, manifestPath, allLocations, service, owner, read, request, query, arm: () => { armed.value = true; } };
}

async function holdLock(filePath: string) {
  let unlock!: () => void; let acquired!: () => void;
  const ready = new Promise<void>((resolve) => { acquired = resolve; });
  const held = withFileStorageMutationLock(filePath, async () => { acquired(); await new Promise<void>((resolve) => { unlock = resolve; }); });
  await ready;
  return { release: () => { unlock(); return held; } };
}

describe("main save service read-only queries for the quit handshake", { timeout: 120_000 }, () => {
  it("P1 pending() lists the queued/applying request while publication waits on the lock, and is empty once it settles", async () => {
    const f = fixture(); const a = await f.read();
    expect(f.service.pending()).toEqual([]);

    // 发布要拿 manifest.json 的变更锁;握着它,这笔就停在 queued / applying。
    const held = await holdLock(f.manifestPath);
    const pendingSave = f.service.save(f.request(a, "r1", null, "first"), f.owner);
    await vi.waitFor(() => expect(f.service.pending()).toHaveLength(1));
    const listed = f.service.pending();
    expect(listed).toEqual([{ projectId: f.pid, readId: a.readId, requestId: "r1", status: expect.stringMatching(/^(queued|applying)$/) }]);
    // 两笔同链:前一笔在途时后一笔也已受理。
    const second = f.service.save(f.request(a, "r2", "r1", "second"), f.owner);
    expect(f.service.pending().map((item) => item.requestId).sort()).toEqual(["r1", "r2"]);

    held.release();
    expect((await pendingSave).status).toBe("published");
    expect((await second).status).toBe("published");
    expect(f.service.pending()).toEqual([]);
  });

  it("P1b pending() reports applying while the publication lock is held after planning", async () => {
    const f = fixture(); const a = await f.read();
    const held = await holdLock(f.manifestPath);
    const pendingSave = f.service.save(f.request(a, "applying"), f.owner);
    await vi.waitFor(() => expect(f.service.pending()[0]?.status).toBe("applying"));
    expect(f.service.pending()).toEqual([{ projectId: f.pid, readId: a.readId, requestId: "applying", status: "applying" }]);
    held.release();
    expect((await pendingSave).status).toBe("published");
  });

  it("P2 pending() and receiptsFor() touch neither disk nor receipts nor the location registry", async () => {
    const f = fixture(); const a = await f.read();
    const input = f.request(a, "r1");
    const receipt = await f.service.save(input, f.owner);
    const spies = [
      vi.spyOn(fs, "readFileSync"), vi.spyOn(fs, "writeFileSync"), vi.spyOn(fs, "statSync"), vi.spyOn(fs, "renameSync"),
      vi.spyOn(fs.promises, "readFile"), vi.spyOn(fs.promises, "writeFile"), vi.spyOn(fs.promises, "stat"), vi.spyOn(fs.promises, "appendFile"),
    ];
    f.allLocations.mockClear();
    expect(f.service.pending()).toEqual([]);
    expect(f.service.receiptsFor(["r1"])[0]).toBe(receipt);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(f.allLocations).not.toHaveBeenCalled();
    expect(await f.service.query(f.query(input), f.owner)).toBe(receipt);
  });

  it("P3 receiptsFor() returns the receipt verbatim and skips unknown request ids", async () => {
    const f = fixture(); const a = await f.read();
    const published = await f.service.save(f.request(a, "ok"), f.owner);
    expect(f.service.receiptsFor(["ok", "missing"])).toEqual([published]);
    expect(f.service.receiptsFor(["missing"])).toEqual([]);
    expect(f.service.receiptsFor([])).toEqual([]);
    expect(f.service.receiptsFor(["ok"])[0]).toBe(published);
    expect(Object.isFrozen(f.service.receiptsFor(["ok"])[0])).toBe(true);
  });

  it("P4 a save whose apply throws before the try leaves no phantom: done rejects, receipt stays queued, pending() is empty", async () => {
    const f = fixture(); const a = await f.read();
    expect(f.service.pending()).toEqual([]);
    f.arm();
    const input = f.request(a, "boom");
    const done = f.service.save(input, f.owner);
    await expect(done).rejects.toThrow(/slice getter boom/);
    expect((await f.service.query(f.query(input), f.owner)).status).toBe("queued");
    expect(f.service.pending()).toEqual([]);
  });
});
