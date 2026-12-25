// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import type { StudioWorkflowWindowReadResponse, StudioWorkflowWindowSaveRequest } from "../../types/studio-workflow-window";
import { createStudioWorkflowMainSaveService } from "./studio-workflow-main-save";
import { STUDIO_WORKFLOW_REFERENCE_VOLUME } from "./studio-workflow-path-probe";
import { createStudioWorkflowProjectGate, type StudioWorkflowSessionOwner } from "./studio-workflow-project-gate";
import { readStudioWorkflowWindow } from "./studio-workflow-read-window";
import { withFileStorageMutationLock } from "./storage-mutation-locks";

const fixtures = createStorageTestFixtures();

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

function fixture() {
  const pid = `project-${crypto.randomUUID()}`;
  const root = fs.realpathSync(fixtures.makeDir("workflow-main-save-"));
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
  const manifestPath = write("store/studio-workflow/manifest.json", JSON.stringify({ ...plan.manifest, unknownManifest: { keep: "raw own field" } }));
  let locations: Record<string, string> = { [pid]: root };
  const allLocations = vi.fn(() => locations);
  const gate = createStudioWorkflowProjectGate(allLocations);
  const service = createStudioWorkflowMainSaveService({ gate, allLocations });
  let current = true;
  const owner: StudioWorkflowSessionOwner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => current };
  const read = (readId = crypto.randomUUID()) => service.read({ projectId: pid, readId }, owner);
  const request = (response: StudioWorkflowWindowReadResponse, requestId: string, predecessorRequestId: string | null = null, text = requestId): StudioWorkflowWindowSaveRequest => {
    const value = JSON.parse(response.value!);
    value.state.storyboards = [{ id: "s2", episodeId: "chapter-2", text }];
    return { protocol: 1, projectId: pid, readId: response.readId, sourceToken: response.sourceToken!, requestId, predecessorRequestId, value: JSON.stringify(value) };
  };
  const disk = () => readStudioWorkflowWindow({ projectId: pid, readId: "verify" }, allLocations);
  return { pid, root, write, state, plan, manifestPath, allLocations, gate, service, owner, read, request, disk,
    invalidate: () => { current = false; }, relocate: (value: Record<string, string>) => { locations = value; } };
}

function query(request: StudioWorkflowWindowSaveRequest) {
  const { protocol, projectId, sourceToken, readId, requestId } = request;
  return { protocol, projectId, sourceToken, readId, requestId };
}

describe("whole main SHARDED window publication", { timeout: 120_000 }, () => {
  it("mints random capabilities, preserves retained and unknown data, then returns a verified session receipt", async () => {
    const f = fixture(); const a = await f.read(); const b = await f.read();
    expect(a.sourceToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.sourceToken).not.toBe(a.fingerprint); expect(a.sourceToken).not.toBe(b.sourceToken);
    expect(f.gate.isProtected(f.pid)).toBe(true);
    const input = f.request(a, "r1");
    const body = JSON.parse(input.value); delete body.state.unknownKey; delete body.state.sourceBible; input.value = JSON.stringify(body);
    const oldNames = [...f.plan.manifest.shards];
    const receipt = await f.service.save(input, f.owner);
    expect(receipt).toMatchObject({ status: "published", durable: false, reason: null, requestId: "r1" });
    expect(receipt.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(await f.service.query(query(input), f.owner)).toEqual(receipt);
    const disk = f.disk(); const value = JSON.parse(disk.value!);
    expect(value.state.storyboards).toEqual([{ id: "s2", episodeId: "chapter-2", text: "r1" }]);
    expect(value.state.unknownKey).toEqual({ keep: true }); expect(value.state.sourceBible).toBe("bible");
    expect(disk.previousAgentWorkData).toEqual(f.state.agentWorkData);
    expect(JSON.parse(fs.readFileSync(f.manifestPath, "utf8")).unknownManifest).toEqual({ keep: "raw own field" });
    expect(receipt.fingerprint).toBe(disk.fingerprint);
    const expectedPlan = planStudioWorkflowShards(JSON.stringify({ state: { ...body.state, unknownKey: { keep: true }, sourceBible: "bible" }, version: body.version }), { emitChapterIndex: true });
    for (const file of expectedPlan.files.filter((file) => file.name.startsWith("chapters/chapter-2/storyboards-"))) {
      expect(fs.readFileSync(path.join(f.root, "store/studio-workflow", file.name), "utf8")).toBe(file.content);
    }
    for (const name of oldNames) expect(fs.existsSync(path.join(f.root, "store/studio-workflow", name))).toBe(true);
    expect(fs.existsSync(path.join(f.root, "README.md"))).toBe(false);
  });

  it("rejects stale G0 after another source publishes G1 with zero new writes", async () => {
    const f = fixture(); const a = await f.read(); const b = await f.read();
    expect((await f.service.save(f.request(b, "b"), f.owner)).status).toBe("published");
    const manifest = fs.readFileSync(f.manifestPath, "utf8");
    const writes = vi.spyOn(fs, "writeFileSync");
    const receipt = await f.service.save(f.request(a, "a"), f.owner);
    expect(receipt.status).toBe("conflict"); expect(writes).not.toHaveBeenCalled();
    expect(fs.readFileSync(f.manifestPath, "utf8")).toBe(manifest);
  });

  it("captures direct predecessors and values before awaiting, even across a newer read", async () => {
    const f = fixture(); const a = await f.read(); const first = f.request(a, "first"); const second = f.request(a, "second", "first");
    const p1 = f.service.save(first, f.owner); const p2 = f.service.save(second, f.owner);
    second.value = "broken after submission"; second.predecessorRequestId = null;
    await f.read(crypto.randomUUID());
    expect((await p1).status).toBe("published"); expect((await p2).status).toBe("published");
    expect(JSON.parse(f.disk().value!).state.storyboards[0].text).toBe("second");
  });

  it("makes identical requests idempotent and rejects forks, skips and changed IDs synchronously", async () => {
    const f = fixture(); const a = await f.read(); const first = f.request(a, "first");
    const p = f.service.save(first, f.owner); expect(f.service.save({ ...first }, f.owner)).toBe(p);
    const { value, ...rest } = first; expect(f.service.save({ value, ...rest }, f.owner)).toBe(p);
    expect(() => f.service.save(f.request(a, "fork"), f.owner)).toThrow(/predecessor/);
    expect(() => f.service.save({ ...first, value: first.value + " " }, f.owner)).toThrow(/rebound/);
    expect(() => f.service.save(f.request(a, "skip", "other"), f.owner)).toThrow(/predecessor/);
    await p;
  });

  it("does not let a failed predecessor acquire a fresh baseline for a descendant", async () => {
    const f = fixture(); const a = await f.read(); f.write("novel/chapters/chapter-002.md", "# changed\n\nnew canonical\n");
    const first = f.request(a, "first"); const second = f.request(a, "second", "first");
    const p = f.service.save(first, f.owner); const q = f.service.save(second, f.owner);
    expect((await p).status).toBe("conflict"); expect((await q).status).toBe("conflict");
    expect(() => f.service.save(f.request(a, "third", "second"), f.owner)).toThrow(/predecessor/);
  });

  it.each(["active", "index", "version", "nonactive-body"])("refuses unsupported %s operations without publishing", async (mode) => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, "bad"); const value = JSON.parse(input.value);
    if (mode === "active") value.state.activeChapterId = "chapter-1";
    if (mode === "index") value.state.novelChapters[1].index = 3;
    if (mode === "version") value.version = 11;
    if (mode === "nonactive-body") value.state.novelChapters[0].sourceText = "unowned stale other body";
    input.value = JSON.stringify(value); const old = fs.readFileSync(f.manifestPath, "utf8"); const write = vi.spyOn(fs, "writeFileSync");
    expect((await f.service.save(input, f.owner)).status).toBe("not-published");
    expect(write).not.toHaveBeenCalled(); expect(fs.readFileSync(f.manifestPath, "utf8")).toBe(old);
  });

  it("retains empty chapter domains rather than treating them as retirement", async () => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, "empty"); const value = JSON.parse(input.value);
    value.state.storyboards = []; input.value = JSON.stringify(value);
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    expect(JSON.parse(f.disk().value!).state.storyboards).toEqual([f.state.storyboards[1]]);
  });

  it("keeps old full-layout SHARDED reads available but refuses window publication without changing registered bytes", async () => {
    const f = fixture();
    const fullName = "full-aaaaaaaa.json";
    f.write(`store/studio-workflow/${fullName}`, JSON.stringify({ state: f.state, version: 10 }));
    const manifest = Object.fromEntries(Object.entries(f.plan.manifest).filter(([key]) => key !== "chapterIndex"));
    fs.writeFileSync(f.manifestPath, JSON.stringify({ ...manifest, shards: [fullName] }));
    const before = [fs.readFileSync(f.manifestPath), fs.readFileSync(path.join(f.root, "store/studio-workflow", fullName))];
    const tree = fs.readdirSync(f.root, { recursive: true }).sort();
    const response = await f.read();
    expect(response.kind).toBe("project-shards");
    expect(response.sourceToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(response.previousAgentWorkData).toEqual(f.state.agentWorkData);
    const write = vi.spyOn(fs, "writeFileSync");
    const mkdir = vi.spyOn(fs, "mkdirSync");
    const rename = vi.spyOn(fs, "renameSync");
    const receipt = await f.service.save({ ...f.request(response, "old-full-layout"), value: response.value! }, f.owner);
    expect(receipt.status).toBe("not-published");
    expect(receipt.reason).toMatch(/chapter index/);
    expect(write).not.toHaveBeenCalled(); expect(mkdir).not.toHaveBeenCalled(); expect(rename).not.toHaveBeenCalled();
    expect(fs.readFileSync(f.manifestPath)).toEqual(before[0]);
    expect(fs.readFileSync(path.join(f.root, "store/studio-workflow", fullName))).toEqual(before[1]);
    expect(fs.readdirSync(f.root, { recursive: true }).sort()).toEqual(tree);
    expect(f.disk().previousAgentWorkData).toEqual(f.state.agentWorkData);
  });

  it("refuses an override window save that would change the persisted active chapter", async () => {
    const f = fixture();
    const names = ["manifest.json", ...f.plan.manifest.shards];
    const original = names.map((name) => fs.readFileSync(path.join(f.root, "store/studio-workflow", name)));
    const tree = fs.readdirSync(f.root, { recursive: true }).sort();
    const writes = vi.spyOn(fs, "writeFileSync");
    const mkdirs = vi.spyOn(fs, "mkdirSync");
    const renames = vi.spyOn(fs, "renameSync");
    const response = await f.service.read({ projectId: f.pid, readId: "override-other", chapterId: "chapter-1" }, f.owner);
    expect(response.activeChapterId).toBe("chapter-1");
    expect(response.sourceToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const value = JSON.parse(response.value!);
    expect(value.state.storyboards).toEqual([f.state.storyboards[0]]);
    value.state.storyboards[0].text = "override edit";
    const input = { ...f.request(response, "override-save"), value: JSON.stringify(value) };
    const receipt = await f.service.save(input, f.owner);
    expect(receipt.status).toBe("not-published");
    expect(writes).not.toHaveBeenCalled(); expect(mkdirs).not.toHaveBeenCalled(); expect(renames).not.toHaveBeenCalled();
    expect(fs.readdirSync(f.root, { recursive: true }).sort()).toEqual(tree);
    names.forEach((name, index) => expect(fs.readFileSync(path.join(f.root, "store/studio-workflow", name))).toEqual(original[index]));
    expect(f.disk().activeChapterId).toBe("chapter-2");
  });

  it("allows chained saves from an explicit window for the persisted active chapter", async () => {
    const f = fixture();
    const response = await f.service.read({ projectId: f.pid, readId: "override-current", chapterId: "chapter-2" }, f.owner);
    const first = f.service.save(f.request(response, "explicit-first"), f.owner);
    const second = f.service.save(f.request(response, "explicit-second", "explicit-first"), f.owner);
    expect((await first).status).toBe("published"); expect((await second).status).toBe("published");
    expect(f.disk().activeChapterId).toBe("chapter-2");
    expect(JSON.parse(f.disk().value!).state.storyboards[0].text).toBe("explicit-second");
  });

  it.each([
    ["missing", undefined], ["missing", "chapter-1"],
    ["null", undefined], ["null", "chapter-1"],
  ] as const)("preserves %s manifest active fallback for requested chapter %s", async (mode, chapterId) => {
    const f = fixture();
    const manifest = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(f.manifestPath, "utf8")))
      .filter(([key]) => key !== "activeChapterId"));
    fs.writeFileSync(f.manifestPath, JSON.stringify(mode === "null" ? { ...manifest, activeChapterId: null } : manifest));
    const response = await f.service.read({ projectId: f.pid, readId: "fallback", chapterId }, f.owner);
    expect(response.activeChapterId).toBe("chapter-1");
    const input = { ...f.request(response, "fallback-save"), value: response.value! };
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    expect(f.disk().activeChapterId).toBe("chapter-1");
  });

  it.each(["missing", "null"])("refuses an override away from the %s manifest active fallback", async (mode) => {
    const f = fixture();
    const manifest = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(f.manifestPath, "utf8")))
      .filter(([key]) => key !== "activeChapterId"));
    fs.writeFileSync(f.manifestPath, JSON.stringify(mode === "null" ? { ...manifest, activeChapterId: null } : manifest));
    const response = await f.service.read({ projectId: f.pid, readId: "fallback-other", chapterId: "chapter-2" }, f.owner);
    const original = fs.readFileSync(f.manifestPath);
    const writes = vi.spyOn(fs, "writeFileSync");
    expect((await f.service.save(f.request(response, "fallback-other-save"), f.owner)).status).toBe("not-published");
    expect(writes).not.toHaveBeenCalled(); expect(fs.readFileSync(f.manifestPath)).toEqual(original);
  });

  /** 带活动章凭证的保存请求。 */
  function armed(request: StudioWorkflowWindowSaveRequest, chapterId: string): StudioWorkflowWindowSaveRequest {
    return { ...request, activeTarget: { chapterId } };
  }
  /** chapter-1 覆盖读窗口的一笔保存:只改本章那条分镜的 text,其余照读到的窗口原样提交。 */
  function overrideSave(f: ReturnType<typeof fixture>, response: StudioWorkflowWindowReadResponse, requestId: string, text: string,
    predecessorRequestId: string | null = null): StudioWorkflowWindowSaveRequest {
    const value = JSON.parse(response.value!);
    value.state.storyboards[0].text = text;
    return { protocol: 1, projectId: f.pid, readId: response.readId, sourceToken: response.sourceToken!, requestId, predecessorRequestId, value: JSON.stringify(value) };
  }
  /** 清单与全部登记片的原始字节、整棵目录树;返回的函数断言两者都没变(零写入)。 */
  function storeImage(f: ReturnType<typeof fixture>) {
    const dir = path.join(f.root, "store/studio-workflow");
    const names = ["manifest.json", ...f.plan.manifest.shards];
    const original = names.map((name) => fs.readFileSync(path.join(dir, name)));
    const tree = fs.readdirSync(f.root, { recursive: true }).sort();
    return () => {
      expect(fs.readdirSync(f.root, { recursive: true }).sort()).toEqual(tree);
      names.forEach((name, index) => expect(fs.readFileSync(path.join(dir, name))).toEqual(original[index]));
    };
  }
  /** 盯住三处落盘入口;返回的函数断言它们一次都没被调用。 */
  function watchWrites() {
    const writes = vi.spyOn(fs, "writeFileSync"); const mkdirs = vi.spyOn(fs, "mkdirSync"); const renames = vi.spyOn(fs, "renameSync");
    return () => { expect(writes).not.toHaveBeenCalled(); expect(mkdirs).not.toHaveBeenCalled(); expect(renames).not.toHaveBeenCalled(); };
  }
  const manifestActiveChapter = (f: ReturnType<typeof fixture>) => JSON.parse(fs.readFileSync(f.manifestPath, "utf8")).activeChapterId;

  it("publishes an override window save whose activeTarget credential names the window's own chapter", async () => {
    const f = fixture();
    const response = await f.service.read({ projectId: f.pid, readId: "override-admitted", chapterId: "chapter-1" }, f.owner);
    expect(response.activeChapterId).toBe("chapter-1");
    const input = armed(overrideSave(f, response, "admitted-save", "admitted edit"), "chapter-1");
    const receipt = await f.service.save(input, f.owner);
    expect(receipt).toMatchObject({ status: "published", cause: null, reason: null });
    // 盘上活动章跟着凭证走:不带章的读窗口(按清单活动章读)与 manifest.json 里都是 chapter-1。
    expect(f.disk().activeChapterId).toBe("chapter-1");
    expect(manifestActiveChapter(f)).toBe("chapter-1");
    expect(JSON.parse(f.disk().value!).state.storyboards).toEqual([{ id: "s1", episodeId: "chapter-1", text: "admitted edit" }]);
    // 让位的是活动章登记,不是原活动章的数据:chapter-2 的分片仍登记在清单里。
    const manifest = JSON.parse(fs.readFileSync(f.manifestPath, "utf8")) as { shards: string[] };
    expect(manifest.shards).toEqual(expect.arrayContaining(f.plan.manifest.shards.filter((name) => name.startsWith("chapters/chapter-2/"))));
  });

  it("publishes the next credential-less save chained on the admitted one from the same override window", async () => {
    const f = fixture();
    const response = await f.service.read({ projectId: f.pid, readId: "override-then-plain", chapterId: "chapter-1" }, f.owner);
    const first = f.service.save(armed(overrideSave(f, response, "admitted-first", "admitted edit"), "chapter-1"), f.owner);
    const second = f.service.save(overrideSave(f, response, "plain-second", "plain edit", "admitted-first"), f.owner);
    expect((await first).status).toBe("published"); expect((await second).status).toBe("published");
    expect(f.disk().activeChapterId).toBe("chapter-1");
    expect(manifestActiveChapter(f)).toBe("chapter-1");
    expect(JSON.parse(f.disk().value!).state.storyboards).toEqual([{ id: "s1", episodeId: "chapter-1", text: "plain edit" }]);
  });

  it("refuses a credential naming a chapter other than the override window's, without writing", async () => {
    const f = fixture();
    const unchanged = storeImage(f); const noWrites = watchWrites();
    const response = await f.service.read({ projectId: f.pid, readId: "override-wrong-target", chapterId: "chapter-1" }, f.owner);
    const receipt = await f.service.save(armed(overrideSave(f, response, "wrong-target", "wrong target edit"), "chapter-2"), f.owner);
    expect(receipt.status).toBe("not-published");
    // 拒在凭证这一关(回执原因带这句话),不是碰巧撞上原来的活动章守卫。
    expect(receipt.reason).toMatch(/Window save active target does not match the read window/);
    noWrites(); unchanged();
    expect(f.disk().activeChapterId).toBe("chapter-2");
  });

  it("refuses a matching credential when the submitted state moves the active chapter elsewhere, without writing", async () => {
    const f = fixture();
    const unchanged = storeImage(f); const noWrites = watchWrites();
    const response = await f.service.read({ projectId: f.pid, readId: "override-moved-active", chapterId: "chapter-1" }, f.owner);
    const input = armed(overrideSave(f, response, "moved-active", "moved active edit"), "chapter-1");
    const value = JSON.parse(input.value); value.state.activeChapterId = "chapter-2"; input.value = JSON.stringify(value);
    expect((await f.service.save(input, f.owner)).status).toBe("not-published");
    noWrites(); unchanged();
    expect(f.disk().activeChapterId).toBe("chapter-2");
  });

  it("refuses a credential on a window that was not read for a chapter, without writing", async () => {
    const f = fixture();
    const unchanged = storeImage(f); const noWrites = watchWrites();
    const a = await f.read();
    expect(a.activeChapterId).toBe("chapter-2");
    // 凭证与读到的活动章、提交的活动章、清单登记章全都对得上,只差「读窗口不是按章读的」。
    const receipt = await f.service.save(armed(f.request(a, "unwindowed-target"), "chapter-2"), f.owner);
    expect(receipt.status).toBe("not-published");
    expect(receipt.reason).toMatch(/Window save active target does not match the read window/);
    noWrites(); unchanged();
    expect(f.disk().activeChapterId).toBe("chapter-2");
  });

  it("rejects generation combined with activeTarget as an invalid save request", async () => {
    const f = fixture(); const a = await f.read();
    const input = armed({ ...f.request(a, "generation-with-target"), generation: { protocol: 1, chapterId: "chapter-2" } }, "chapter-2");
    expect(() => f.service.save(input, f.owner)).toThrow("Invalid studio-workflow window save request");
  });

  it.each([
    ["an empty object", {}],
    ["an extra key", { chapterId: "chapter-2", extra: true }],
    ["an empty chapterId", { chapterId: "" }],
    ["a path-like chapterId", { chapterId: "chapter/2" }],
  ] as const)("rejects an activeTarget shaped as %s as an invalid save request", async (_name, activeTarget) => {
    const f = fixture(); const a = await f.read();
    const input = { ...f.request(a, "malformed-target"), activeTarget } as StudioWorkflowWindowSaveRequest;
    expect(() => f.service.save(input, f.owner)).toThrow("Invalid studio-workflow window save request");
  });

  it("counts activeTarget in the request digest: the same request ID cannot be re-submitted with a credential", async () => {
    const f = fixture(); const a = await f.read(); const first = f.request(a, "rebound-target");
    const pending = f.service.save(first, f.owner);
    // 原样重交仍是同一笔;换了凭证就算换了内容。
    expect(f.service.save({ ...first }, f.owner)).toBe(pending);
    expect(() => f.service.save(armed(first, "chapter-2"), f.owner)).toThrow(/rebound/);
    await pending;
  });

  it("requires the original registered inode identities even with identical bytes", async () => {
    const f = fixture(); const a = await f.read(); const original = fs.readFileSync(f.manifestPath);
    const replacement = f.write("replacement-manifest.json", original.toString()); fs.renameSync(replacement, f.manifestPath);
    const write = vi.spyOn(fs, "writeFileSync");
    expect((await f.service.save(f.request(a, "identity"), f.owner)).status).toBe("conflict"); expect(write).not.toHaveBeenCalled();
  });

  it("requires registered root identity and refuses owner changes before registry access", async () => {
    const f = fixture(); const a = await f.read(); const other = fs.realpathSync(fixtures.makeDir("workflow-other-"));
    f.relocate({ [f.pid]: other });
    expect((await f.service.save(f.request(a, "moved"), f.owner)).status).toBe("conflict");
    f.invalidate(); f.allLocations.mockClear();
    await expect(f.read()).rejects.toThrow(/owner/); expect(f.allLocations).not.toHaveBeenCalled();
    expect(() => f.service.save(f.request(a, "old-owner", "moved"), f.owner)).toThrow(/owner/);
  });

  it("recognizes manifest publication despite a thrown transport-like post-rename error", async () => {
    const f = fixture(); const a = await f.read(); const original = fs.renameSync;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => { original(from, to); if (String(to) === f.manifestPath) throw new Error("after rename"); });
    expect((await f.service.save(f.request(a, "after-rename"), f.owner)).status).toBe("published");
    expect(JSON.parse(f.disk().value!).state.storyboards[0].text).toBe("after-rename");
  });

  it("quarantines same-byte manifest replacements instead of rebinding the expected inode", async () => {
    const f = fixture(); const a = await f.read(); const original = fs.renameSync;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      original(from, to);
      if (String(to) === f.manifestPath) {
        const replacement = f.write("unexpected-manifest-identity.json", fs.readFileSync(f.manifestPath, "utf8"));
        original(replacement, f.manifestPath);
      }
    });
    const input = f.request(a, "same-bytes-other-inode"); const receipt = await f.service.save(input, f.owner);
    expect(receipt.status).toBe("unknown"); expect(await f.service.query(query(input), f.owner)).toEqual(receipt);
    await expect(f.read()).rejects.toThrow(/blocked/);
  });

  it("classifies intact original images as not-published and allows read-only receipt recovery", async () => {
    const f = fixture(); const a = await f.read(); const before = fs.readFileSync(f.manifestPath, "utf8");
    vi.spyOn(fs, "renameSync").mockImplementation(() => { throw new Error("manifest unavailable"); });
    const input = f.request(a, "rename-fails"); const receipt = await f.service.save(input, f.owner);
    expect(receipt.status).toBe("not-published"); expect(receipt.durable).toBe(false);
    expect(fs.readFileSync(f.manifestPath, "utf8")).toBe(before); expect(await f.service.query(query(input), f.owner)).toEqual(receipt);
  });

  it("quarantines an unknown post-image, exposes its receipt, and never rolls back", async () => {
    const f = fixture(); const a = await f.read(); const original = fs.renameSync; const write = fs.writeFileSync;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => { original(from, to); if (String(to) === f.manifestPath) { write(f.manifestPath, "broken uncertain image"); throw new Error("unknown after rename"); } });
    const input = f.request(a, "uncertain"); const receipt = await f.service.save(input, f.owner);
    expect(receipt.status).toBe("unknown"); expect(fs.readFileSync(f.manifestPath, "utf8")).toBe("broken uncertain image");
    expect(await f.service.query(query(input), f.owner)).toEqual(receipt);
    await expect(f.read()).rejects.toThrow();
  });

  it("keeps a published receipt after owner navigation and never rolls publication back", async () => {
    const f = fixture(); const a = await f.read(); const original = fs.renameSync;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => { original(from, to); if (String(to) === f.manifestPath) f.invalidate(); });
    expect((await f.service.save(f.request(a, "navigate"), f.owner)).status).toBe("published");
    expect(JSON.parse(f.disk().value!).state.storyboards[0].text).toBe("navigate");
  });

  it("exposes queued status while the shared deletion sentinel is held", async () => {
    const f = fixture(); const a = await f.read(); let unlock!: () => void; let acquired!: () => void;
    const ready = new Promise<void>((resolve) => { acquired = resolve; });
    const held = withFileStorageMutationLock(path.join(f.root, ".artifact-delete-project.lock"), async () => { acquired(); await new Promise<void>((resolve) => { unlock = resolve; }); });
    await ready; const input = f.request(a, "waiting"); const pending = f.service.save(input, f.owner);
    expect((await f.service.query(query(input), f.owner)).status).toBe("queued");
    unlock(); await held; expect((await pending).status).toBe("published");
  });

  it("rejects queued stale owners before touching registry or disk", async () => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, "stale-owner");
    const pending = f.service.save(input, f.owner); f.invalidate(); f.allLocations.mockClear();
    expect((await pending).status).toBe("conflict"); expect(f.allLocations).not.toHaveBeenCalled();
  });

  it("checks the owner before the lock-internal registration read", async () => {
    const f = fixture(); const a = await f.read(); let unlock!: () => void; let acquired!: () => void;
    const ready = new Promise<void>((resolve) => { acquired = resolve; });
    const held = withFileStorageMutationLock(path.join(f.root, ".artifact-delete-project.lock"), async () => { acquired(); await new Promise<void>((resolve) => { unlock = resolve; }); });
    await ready;
    const pending = f.service.save(f.request(a, "waiting-owner"), f.owner);
    // Let service enter the held gate, then count only the locked continuation.
    await Promise.resolve(); await Promise.resolve(); f.invalidate(); f.allLocations.mockClear();
    unlock(); await held; expect((await pending).status).toBe("conflict"); expect(f.allLocations).not.toHaveBeenCalled();
  });

  it("preflights late immutable collisions before writing any planned file", async () => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, "collision");
    const target = planStudioWorkflowShards(input.value, { emitChapterIndex: true }).files.find((file) => file.name.startsWith("chapters/chapter-2/storyboards-"))!;
    const original = "{\"state\":{\"storyboards\":[{\"id\":\"other\"}]},\"version\":10}";
    const targetPath = f.write(`store/studio-workflow/${target.name}`, original);
    const writes = vi.spyOn(fs, "writeFileSync");
    expect((await f.service.save(input, f.owner)).status).toBe("not-published");
    expect(writes).not.toHaveBeenCalled(); expect(fs.readFileSync(targetPath, "utf8")).toBe(original);
  });

  it("reuses equal existing names with exact original bytes and identity", async () => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, "equal");
    const target = planStudioWorkflowShards(input.value, { emitChapterIndex: true }).files.find((file) => file.name.startsWith("chapters/chapter-2/storyboards-"))!;
    const original = JSON.stringify(JSON.parse(target.content), null, 4) + "\n";
    const targetPath = f.write(`store/studio-workflow/${target.name}`, original); const inode = fs.statSync(targetPath).ino;
    const writes = vi.spyOn(fs, "writeFileSync");
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    expect(writes.mock.calls.some(([file]) => String(file) === targetPath)).toBe(false);
    expect(fs.readFileSync(targetPath, "utf8")).toBe(original); expect(fs.statSync(targetPath).ino).toBe(inode);
  });

  it("bounds idle expensive source retention while preserving immutable receipts", async () => {
    const f = fixture(); const old = await f.read(); const accepted = f.request(old, "retired-receipt");
    const pending = f.service.save(accepted, f.owner); const receipt = await pending;
    expect(receipt.status).toBe("published");
    for (let index = 0; index < 64; index += 1) await f.read(crypto.randomUUID());
    f.allLocations.mockClear();
    const reads = vi.spyOn(fs, "readFileSync"); const writes = vi.spyOn(fs, "writeFileSync");
    expect(await f.service.query(query(accepted), f.owner)).toEqual(receipt);
    expect(f.service.save({ ...accepted }, f.owner)).toBe(pending);
    expect(() => f.service.save({ ...accepted, value: accepted.value + " " }, f.owner)).toThrow(/rebound/);
    await expect(f.service.query({ ...query(accepted), sourceToken: "wrong-capability" }, f.owner)).rejects.toThrow(/capability/);
    await expect(f.service.query({ ...query(accepted), readId: "wrong-read" }, f.owner)).rejects.toThrow(/capability/);
    await expect(f.service.query({ ...query(accepted), projectId: "wrong-project" }, f.owner)).rejects.toThrow(/capability/);
    await expect(f.service.query(query(accepted), { ...f.owner, sender: {} })).rejects.toThrow(/capability/);
    await expect(f.service.query(query(accepted), { ...f.owner, isCurrent: () => false })).rejects.toThrow(/owner/);
    expect(() => f.service.save(f.request(old, "expired"), f.owner)).toThrow(/expired/);
    expect(f.allLocations).not.toHaveBeenCalled(); expect(reads).not.toHaveBeenCalled(); expect(writes).not.toHaveBeenCalled();
  });

  /** 透传 spy,按路径数打开次数。 */
  function watchOpens(...targets: string[]) {
    const opened = new Map<string, number>(targets.map((target) => [target, 0]));
    const openSync = fs.openSync;
    vi.spyOn(fs, "openSync").mockImplementation(((...args: Parameters<typeof fs.openSync>) => {
      const target = String(args[0]);
      if (opened.has(target)) opened.set(target, opened.get(target)! + 1);
      return openSync(...args);
    }) as unknown as typeof fs.openSync);
    return (target: string) => opened.get(target)!;
  }
  // Pass-through count of opens by path, for the manifest and for a shard this save neither rewrites nor plans.
  function retainedShardPath(f: ReturnType<typeof fixture>, input: StudioWorkflowWindowSaveRequest) {
    const planned = new Set(planStudioWorkflowShards(input.value, { emitChapterIndex: true }).files.map((file) => file.name));
    const retained = f.plan.manifest.shards.find((name) => name.startsWith("chapters/chapter-1/") && !planned.has(name))!;
    return path.join(f.root, "store/studio-workflow", retained);
  }
  function countOpens(f: ReturnType<typeof fixture>, input: StudioWorkflowWindowSaveRequest) {
    const manifestPath = path.join(f.root, "store/studio-workflow/manifest.json");
    const shardPath = retainedShardPath(f, input);
    const opens = watchOpens(manifestPath, shardPath);
    return { manifest: () => opens(manifestPath), shard: () => opens(shardPath) };
  }
  /** 让文件系统报实测类型码(26)或不认识的类型码(24):信不信属性签名只看这个,与跑测试的机器无关(1214 D)。
   *  实测与否看「与参照卷同一个类型」(1220):参照卷照旧报 26,报 24 的才是没实测过的文件系统。
   *  真 Windows 上 NTFS 按文件号认、不看类型码(1226):报 24 时把那一支也关掉,否则在 Windows 上它照样算实测。 */
  function filesystemType(type: number) {
    vi.stubEnv("MYSTUDIO_WORKFLOW_NTFS_SLOW_PATH", type === 26 ? "" : "1");
    vi.spyOn(fs, "statfsSync").mockImplementation(((target: fs.PathLike) => ({
      type: String(target) === STUDIO_WORKFLOW_REFERENCE_VOLUME ? 26 : type,
    })) as unknown as typeof fs.statfsSync);
  }
  /** 原地改一片的内容(同一个 inode、同一个长度、仍是合法 JSON),再把修改时刻拨回原值;变更时刻拨不回去。 */
  function rewriteInPlace(target: string) {
    const before = fs.statSync(target);
    const raw = fs.readFileSync(target, "utf8");
    const literal = /"([^"\\\n]{8,})"/.exec(raw)!;
    const changed = literal[1].endsWith("a") ? "b" : "a";
    const descriptor = fs.openSync(target, "r+");
    try { fs.writeSync(descriptor, `"${literal[1].slice(0, -1)}${changed}"`, literal.index, "utf8"); } finally { fs.closeSync(descriptor); }
    // 时刻按「秒(小数)」传:Node 传 Date 只回到毫秒,传小数才回到纳秒(1214 实测),否则修改时刻对不上、前提不成立。
    fs.utimesSync(target, before.atimeMs / 1000, before.mtimeMs / 1000);
    const after = fs.statSync(target);
    expect([after.ino, after.size, after.mtimeMs]).toEqual([before.ino, before.size, before.mtimeMs]);
    expect(after.ctimeMs).not.toBe(before.ctimeMs);
  }

  it("off the measured filesystem, one published save opens the manifest 13 times: three per sample (entry and receipt), once at preflight, twice before the flip and twice after it", async () => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, "sample-count");
    // 未实测的文件系统上不信属性签名(1214 D):沿用片每次核对都整读。实测的文件系统上见下面「D」那一组。
    filesystemType(24);
    const opens = countOpens(f, input);
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    // The store is sampled twice (at entry and for the receipt); a sample reads the manifest three times (first read,
    // reread and closing read): 6. Before anything is written the journal's own before-image comparison judges the
    // store instead of a third sample (1214 D): it reads the manifest twice. After that the journal reads it five
    // times (preflight 1, before the flip 2, after the flip 2): the receipt no longer rereads the after image when
    // the receipt-time sample matches the publication plan (1214 C).
    expect(opens.manifest()).toBe(13);
  });

  it("off the measured filesystem opens a retained registered shard 10 times in one published save, none of them a repeat at one instant", async () => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, "shard-read-count");
    filesystemType(24);
    const opens = countOpens(f, input);
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    // Two whole-store samples (at entry and for the receipt) read every shard twice each (to sample, and the reread
    // that bounds the sample): 4. The journal's preflight reads it once, its before-image comparison before anything
    // is written reads it once (1214 D: no third sample here), the write loop reads it once and opens it once more to
    // fsync, and the before-image and after-image comparisons around the flip read it once each: 6. The receipt no
    // longer rereads the after image when the receipt-time sample matches the publication plan (1214 C).
    expect(opens.shard()).toBe(10);
  });

  /** 提交日志改名之后做一次 action:后像已经落盘并核过,出回执那次采样还没开始。 */
  function afterCommittedJournal(f: ReturnType<typeof fixture>, action: () => void) {
    afterJournal(f, "committed", action);
  }
  /**
   * 日志改成 phase 那一次改名之后做一次 action。committed:后像已经落盘并核过,出回执那次采样还没开始;
   * prepared:写包之前那次核对已过,落盘循环还没开始(1214 D 的例用)。
   */
  function afterJournal(f: ReturnType<typeof fixture>, phase: "prepared" | "committed", action: () => void) {
    const journal = path.join(f.root, ".studio-workflow-save-journal.json");
    const original = fs.renameSync;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      const reached = String(to) === journal && JSON.parse(fs.readFileSync(from, "utf8")).phase === phase;
      original(from, to);
      if (reached) action();
    });
  }

  it("off the measured filesystem, when publication throws after the manifest flip, still rereads the after image for the receipt: 11 shard opens, 15 manifest opens", async () => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, "committed-journal-error");
    filesystemType(24);
    const opens = countOpens(f, input);
    afterCommittedJournal(f, () => { throw new Error("committed journal transport error"); });
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    // 抛错走的是失败路径:出回执那次采样之后照旧把后镜像整读一遍(不走签名)——片 10 + 1,清单 13 + 2。
    expect(opens.shard()).toBe(11);
    expect(opens.manifest()).toBe(15);
  });

  it.each(["content", "identity", "manifest"])("does not publish when the published %s is not what the receipt-time sample finds, the committed journal being already in place", async (kind) => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, `after-commit-${kind}`);
    const target = retainedShardPath(f, input);
    afterCommittedJournal(f, () => {
      // 同长改内容(仍是合法 JSON、信封不变):sha256 变,长度与身份不变。或换一份同字节的别的 inode。
      // 或清单原地追加一个换行:登记片一片没变,变的只有清单原文。
      if (kind === "content") {
        const raw = fs.readFileSync(target, "utf8");
        const literal = /"([^"\\\n]{8,})"/.exec(raw)!;
        const changed = literal[1].endsWith("a") ? "b" : "a";
        fs.writeFileSync(target, raw.slice(0, literal.index) + `"${literal[1].slice(0, -1)}${changed}"` + raw.slice(literal.index + literal[0].length));
      } else if (kind === "identity") {
        const replacement = f.write("replacement-registered-shard.json", fs.readFileSync(target, "utf8"));
        fs.renameSync(replacement, target);
      } else {
        fs.appendFileSync(f.manifestPath, "\n");
      }
    });
    const receipt = await f.service.save(input, f.owner);
    expect(receipt.status).toBe("unknown");
    expect(await f.service.query(query(input), f.owner)).toEqual(receipt);
    await expect(f.read()).rejects.toThrow();
  });

  it("resolves a retained registered shard's own path five times in one published save when its directory is quiet and on the measured filesystem (42 before)", async () => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, "path-resolution-count");
    // 目录安静满 5 秒(墙钟拨快一小时)、参照卷与目录同报实测类型码 26:每一段里这个目录头一探全探,之后只快探。
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);
    vi.spyOn(fs, "statfsSync").mockImplementation((() => ({ type: 26 })) as unknown as typeof fs.statfsSync);
    const retained = retainedShardPath(f, input);
    const realpathSync: (target: fs.PathLike) => string = fs.realpathSync;
    const resolved: string[] = [];
    vi.spyOn(fs, "realpathSync").mockImplementation(((...args: Parameters<typeof fs.realpathSync>) => {
      if (String(args[0]) === retained) resolved.push(String(args[0]));
      return realpathSync(args[0]);
    }) as unknown as typeof fs.realpathSync);
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    // 这一片是它所在目录按清单次序的头一片(本例 chapter-1 没有要写的片),所以每一段都由它那一次把整条路径解析一遍:
    // 两次整库采样各一次(采样器读这个目录的头一片之前;采样器与身份登记共用一段:进项目门、出回执),
    // 保存日志三段各一次(预检、写包之前那次前镜像核对、发布)。1214 D 起写包之前不再整库采样,那一次核对是保存日志自己的一段,
    // 段数不变,所以读数仍是 5。改之前(D 之前)实测 42 次:保存日志每探一次解析一次,采样器每读两次,身份登记每片每遍一次。
    expect(resolved).toHaveLength(5);
  });

  it.each(["shard", "manifest"])("refuses, without writing, a save whose read sampled the store just before a registered %s changed", async (kind) => {
    // 读窗口不再整库重采(1214 C):采样之后、返回之前登记片或清单变了,读窗口照采样时的样子交回;拦它在保存入口。
    const f = fixture();
    f.write("novel/chapters/chapter-002.md", "# two\n\nsecond body");
    const target = kind === "manifest" ? f.manifestPath
      : path.join(f.root, "store/studio-workflow", f.plan.manifest.shards.find((name) => name.startsWith("chapters/chapter-1/"))!);
    const read = fs.readFileSync;
    let changed = false;
    vi.spyOn(fs, "readFileSync").mockImplementation((...args: Parameters<typeof fs.readFileSync>) => {
      const result = read(...args);
      // 正文镜像读完之后动手(这时采样与身份登记都已做完);原地追加,清单还是同一个 inode。
      if (!changed && typeof args[0] === "number" && String(result).startsWith("# two")) { changed = true; fs.appendFileSync(target, "\n"); }
      return result;
    });
    const a = await f.read();
    expect(changed).toBe(true);
    const write = vi.spyOn(fs, "writeFileSync");
    expect((await f.service.save(f.request(a, `drifted-${kind}`), f.owner)).status).toBe("conflict");
    expect(write).not.toHaveBeenCalled();
  });

  describe("D 沿用片只比属性签名(实测的文件系统上)", () => {
    it("opens a retained registered shard 4 times in one published save: the entry sample, the preflight, the fsync and the receipt sample", async () => {
      const f = fixture(); const a = await f.read(); const input = f.request(a, "attribute-signature-count");
      filesystemType(26);
      const opens = countOpens(f, input);
      expect((await f.service.save(input, f.owner)).status).toBe("published");
      // 两次采样各首读一遍(进项目门、出回执),复核读只 lstat 比签名。保存日志:预检整读一遍并记下这一刻的签名;写包之前那次核对、
      // 落盘循环里的重读核对、翻清单前后的两次核对都比签名,不读;fsync 那一次打开照旧。
      expect(opens.shard()).toBe(4);
    });

    it("opens the manifest 13 times in one published save: three per sample, once at preflight, twice before the flip and twice after it", async () => {
      const f = fixture(); const a = await f.read(); const input = f.request(a, "manifest-count-measured");
      filesystemType(26);
      const opens = countOpens(f, input);
      expect((await f.service.save(input, f.owner)).status).toBe("published");
      // 清单任何一步都不走签名(清单会被原地改写,拦它的只有原文):进项目门、出回执两次采样各 3 遍;预检 1 遍;写包之前那次核对
      // 是保存日志自己的前镜像核对,首尾各读一遍;翻清单前 2 遍、翻清单后 2 遍。
      expect(opens.manifest()).toBe(13);
    });

    it("reads a shard this save creates whole at every check: 4 opens (create, its own verification, the after-image check, the receipt sample)", async () => {
      const f = fixture(); const a = await f.read(); const input = f.request(a, "created-shard-count");
      filesystemType(26);
      const registered = new Set(f.plan.manifest.shards);
      const created = planStudioWorkflowShards(input.value, { emitChapterIndex: true }).files.map((file) => file.name).find((name) => !registered.has(name))!;
      const createdPath = path.join(f.root, "store/studio-workflow", created);
      const opens = watchOpens(createdPath);
      expect((await f.service.save(input, f.owner)).status).toBe("published");
      // 新写的片预检时不在盘上,旁表里没有它:写循环里新建、读回核对各一次,翻清单后的后镜像核对整读一次,出回执那次采样首读一次。
      expect(opens(createdPath)).toBe(4);
    });

    it("with MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD=1 reads every shard whole again on the measured filesystem: 10 shard opens, 13 manifest opens", async () => {
      vi.stubEnv("MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD", "1");
      const f = fixture(); const a = await f.read(); const input = f.request(a, "read-every-shard");
      filesystemType(26);
      const opens = countOpens(f, input);
      expect((await f.service.save(input, f.owner)).status).toBe("published");
      // 退路:采样器的复核读、保存日志的四处核对都回到整读,与未实测的文件系统上一个读数;清单照旧 13。
      expect(opens.shard()).toBe(10);
      expect(opens.manifest()).toBe(13);
    });

    it("when publication throws after the manifest flip, still rereads the after image whole for the receipt: 5 shard opens, 15 manifest opens", async () => {
      const f = fixture(); const a = await f.read(); const input = f.request(a, "committed-journal-error-measured");
      filesystemType(26);
      const opens = countOpens(f, input);
      afterCommittedJournal(f, () => { throw new Error("committed journal transport error"); });
      expect((await f.service.save(input, f.owner)).status).toBe("published");
      // 抛错走的是失败路径:出回执那次采样之后照旧把后镜像整读一遍,不走签名——片 4 + 1,清单 13 + 2。
      expect(opens.shard()).toBe(5);
      expect(opens.manifest()).toBe(15);
    });

    it("still refuses, without publishing, a retained shard rewritten in place with its modification time restored after preflight", async () => {
      const f = fixture(); const a = await f.read(); const input = f.request(a, "forged-mtime");
      filesystemType(26);
      const target = retainedShardPath(f, input);
      // 写包之前那次核对已过,落盘循环还没开始:同一个 inode、同一个长度、修改时刻拨回原值,只有变更时刻动了。
      afterJournal(f, "prepared", () => rewriteInPlace(target));
      expect((await f.service.save(input, f.owner)).status).toBe("unknown");
      expect(JSON.parse(fs.readFileSync(f.manifestPath, "utf8")).shards).toEqual(f.plan.manifest.shards);
    });

    it("still refuses, without publishing, a manifest rewritten in place after preflight", async () => {
      const f = fixture(); const a = await f.read(); const input = f.request(a, "manifest-in-place");
      filesystemType(26);
      // 清单原地追加一个换行(同一个 inode):长度变了,身份没变。夹具的清单本来没有结尾换行。
      const original = fs.readFileSync(f.manifestPath, "utf8");
      afterJournal(f, "prepared", () => fs.appendFileSync(f.manifestPath, "\n"));
      expect((await f.service.save(input, f.owner)).status).toBe("unknown");
      expect(fs.readFileSync(f.manifestPath, "utf8")).toBe(`${original}\n`);
    });
  });
});
