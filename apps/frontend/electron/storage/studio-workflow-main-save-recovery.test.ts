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
import { readStudioWorkflowWindow } from "./studio-workflow-read-window";

const publishHooks = vi.hoisted(() => ({ before: null as null | (() => void), after: null as null | (() => void) }));
const captureInject = vi.hoisted(() => ({ at: 0, count: 0, run: null as null | (() => void) }));

// Inject an in-process layout migration at the two publish boundaries (the real journal still runs).
vi.mock("./studio-workflow-save-journal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./studio-workflow-save-journal")>();
  return { ...actual,
    publishStudioWorkflowSaveBundleCooperative: async (...args: Parameters<typeof actual.publishStudioWorkflowSaveBundleCooperative>) => {
      publishHooks.before?.();
      await actual.publishStudioWorkflowSaveBundleCooperative(...args);
      publishHooks.after?.();
    } };
});
// Fail one cooperative capture after an injected migration, as a real mid-sample migration would.
vi.mock("./studio-workflow-read-window", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./studio-workflow-read-window")>();
  return { ...actual,
    captureStudioWorkflowWindowCooperative: async (...args: Parameters<typeof actual.captureStudioWorkflowWindowCooperative>) => {
      captureInject.count += 1;
      if (captureInject.count === captureInject.at) {
        captureInject.run?.();
        throw new Error("Read file changed during capture");
      }
      return actual.captureStudioWorkflowWindowCooperative(...args);
    } };
});

const fixtures = createStorageTestFixtures();

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); publishHooks.before = null; publishHooks.after = null;
  captureInject.at = 0; captureInject.count = 0; captureInject.run = null; });

function fixture(layout: "flat" | "store" = "store") {
  const pid = `project-${crypto.randomUUID()}`;
  const root = fs.realpathSync(fixtures.makeDir("workflow-main-save-recovery-"));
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
  const shardPrefix = layout === "store" ? "store/studio-workflow" : "studio-workflow";
  for (const file of plan.files) write(`${shardPrefix}/${file.name}`, file.content);
  const manifestPath = write(`${shardPrefix}/manifest.json`, JSON.stringify(plan.manifest));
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
  return { pid, root, write, plan, shardPrefix, manifestPath, allLocations, gate, service, owner, read, request, disk,
    invalidate: () => { current = false; }, relocate: (next: Record<string, string>) => { locations = next; } };
}

function migrateIntoStore(root: string): void {
  fs.mkdirSync(path.join(root, "store"));
  fs.renameSync(path.join(root, "studio-workflow"), path.join(root, "store", "studio-workflow"));
}

/** Generation reads require the store layout for their catalogs, so flip it back out for the drift fixture. */
function migrateOutOfStore(root: string): void {
  fs.renameSync(path.join(root, "store", "studio-workflow"), path.join(root, "studio-workflow"));
  fs.rmSync(path.join(root, "store"), { recursive: true });
}

function writeGenerationCatalogs(f: ReturnType<typeof fixture>): void {
  f.write("store/characters.json", JSON.stringify({ version: 0, state: { characters: [] } }));
  f.write("store/scenes.json", JSON.stringify({ version: 0, state: { scenes: [] } }));
  f.write("store/props.json", JSON.stringify({ version: 0, state: { items: [] } }));
}

describe("workflow save receipts carry a machine-readable cause", { timeout: 120_000 }, () => {
  it("labels a descendant whose captured predecessor did not publish", async () => {
    const f = fixture(); const a = await f.read();
    f.write("novel/chapters/chapter-002.md", "# changed\n\nexternal canonical\n");
    const first = f.service.save(f.request(a, "first"), f.owner);
    const second = f.service.save(f.request(a, "second", "first"), f.owner);
    const firstReceipt = await first;
    const secondReceipt = await second;
    expect(firstReceipt).toMatchObject({ status: "conflict", cause: "source-changed" });
    expect(secondReceipt).toMatchObject({ status: "conflict", cause: "predecessor-not-published" });
  });

  it("labels an unsupported operation as not-published while the disk is provably unchanged", async () => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, "unsupported");
    const value = JSON.parse(input.value);
    value.state.activeChapterId = "chapter-1";
    input.value = JSON.stringify(value);
    const write = vi.spyOn(fs, "writeFileSync");
    const receipt = await f.service.save(input, f.owner);
    expect(receipt).toMatchObject({ status: "not-published", cause: "not-published" });
    expect(write).not.toHaveBeenCalled();
  });

  it("carries the proven on-disk fingerprint on a not-published receipt", async () => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, "not-published-fingerprint");
    const value = JSON.parse(input.value);
    value.state.activeChapterId = "chapter-1";
    input.value = JSON.stringify(value);
    const receipt = await f.service.save(input, f.owner);
    expect(receipt).toMatchObject({ status: "not-published", cause: "not-published" });
    // 重试靠它判断「盘面自失败后有没有再动」:盘面没动,重读的指纹必须与它相等。
    expect(receipt.fingerprint).toBe(f.disk().fingerprint);
  });

  it("carries the sampled disk fingerprint on a layout-migrated conflict", async () => {
    const f = fixture("store"); const a = await f.read();
    migrateOutOfStore(f.root);
    const receipt = await f.service.save(f.request(a, "reverse-migration"), f.owner);
    expect(receipt).toMatchObject({ status: "conflict", cause: "layout-migrated" });
    expect(receipt.fingerprint).toBe(f.disk().fingerprint);
  });

  it("withholds the fingerprint on a source-changed receipt so a chained retry still confirms", async () => {
    const f = fixture(); const a = await f.read();
    f.write("novel/chapters/chapter-002.md", "# changed\n\nexternal canonical\n");
    const first = f.service.save(f.request(a, "external-rewrite"), f.owner);
    const second = f.service.save(f.request(a, "chained", "external-rewrite"), f.owner);
    const firstReceipt = await first; const secondReceipt = await second;
    expect(firstReceipt).toMatchObject({ status: "conflict", cause: "source-changed" });
    expect(firstReceipt.fingerprint).toBeNull();
    expect(secondReceipt).toMatchObject({ status: "conflict", cause: "predecessor-not-published" });
    // 盘面是别人的像:递出去的基线会让重试免确认覆盖外来内容,必须留空(走确认分支)。
    expect(secondReceipt.fingerprint).toBeNull();
  });

  it("hands a chained retry the predecessor's proven fingerprint when the disk stayed ours", async () => {
    const f = fixture(); const a = await f.read(); const input = f.request(a, "rejected");
    const value = JSON.parse(input.value);
    value.state.activeChapterId = "chapter-1";
    input.value = JSON.stringify(value);
    const first = f.service.save(input, f.owner);
    const second = f.service.save(f.request(a, "chained-after-rejected", "rejected"), f.owner);
    expect(await first).toMatchObject({ status: "not-published", cause: "not-published" });
    const secondReceipt = await second;
    expect(secondReceipt).toMatchObject({ status: "conflict", cause: "predecessor-not-published" });
    expect(secondReceipt.fingerprint).toBe(f.disk().fingerprint);
  });

  it("labels a main-window owner change as session-changed", async () => {
    const f = fixture(); const a = await f.read();
    const pending = f.service.save(f.request(a, "owner-lost"), f.owner);
    f.invalidate();
    expect(await pending).toMatchObject({ status: "conflict", cause: "session-changed" });
  });

  it("labels a blocked project gate as gate-rejected", async () => {
    const f = fixture(); const a = await f.read();
    f.gate.block(f.pid, "recovery fixture block");
    expect(await f.service.save(f.request(a, "blocked"), f.owner)).toMatchObject({ status: "conflict", cause: "gate-rejected" });
  });

  it("labels an external rewrite of the sampled source as source-changed without writing", async () => {
    const f = fixture(); const a = await f.read();
    f.write("novel/chapters/chapter-002.md", "# rewritten elsewhere\n\nnew canonical\n");
    const before = fs.readFileSync(path.join(f.root, "store/studio-workflow/manifest.json"), "utf8");
    const write = vi.spyOn(fs, "writeFileSync");
    const receipt = await f.service.save(f.request(a, "external"), f.owner);
    expect(receipt).toMatchObject({ status: "conflict", cause: "source-changed" });
    expect(write).not.toHaveBeenCalled();
    expect(fs.readFileSync(path.join(f.root, "store/studio-workflow/manifest.json"), "utf8")).toBe(before);
  });

  it("keeps published receipts cause-free", async () => {
    const f = fixture(); const a = await f.read();
    expect(await f.service.save(f.request(a, "published"), f.owner)).toMatchObject({ status: "published", cause: null });
  });

  it("labels a post-image that cannot be established as unknown-image", async () => {
    const f = fixture(); const a = await f.read(); const original = fs.renameSync;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      original(from, to);
      if (String(to) === f.manifestPath) {
        fs.writeFileSync(f.manifestPath, "broken uncertain image");
        throw new Error("unknown after rename");
      }
    });
    expect(await f.service.save(f.request(a, "uncertain"), f.owner)).toMatchObject({ status: "unknown", cause: "unknown-image" });
  });

  it("keeps the sampler's own error text when that sample fails", async () => {
    const f = fixture(); const a = await f.read();
    fs.rmSync(f.manifestPath);
    const receipt = await f.service.save(f.request(a, "capture-fails"), f.owner);
    expect(receipt).toMatchObject({ status: "conflict", cause: "source-changed" });
    expect(receipt.reason).toContain("capture failed");
    expect(receipt.reason).toContain("Orphan studio-workflow layout without manifest");
  });
});

describe("layout-only migration adoption (C)", { timeout: 120_000 }, () => {
  it("adopts a rename migration and publishes the same save on the new layout", async () => {
    const f = fixture("flat"); const a = await f.read();
    migrateIntoStore(f.root);
    const migratedManifest = path.join(f.root, "store", "studio-workflow", "manifest.json");
    const manifestBefore = fs.readFileSync(migratedManifest, "utf8");
    const receipt = await f.service.save(f.request(a, "after-migration"), f.owner);
    expect(receipt).toMatchObject({ status: "published", cause: null });
    // The save itself rewrote the new layout's manifest; the migration alone did not.
    expect(fs.readFileSync(migratedManifest, "utf8")).not.toBe(manifestBefore);
    expect(fs.existsSync(path.join(f.root, "store", "studio-workflow", "manifest.json"))).toBe(true);
    expect(fs.existsSync(path.join(f.root, "studio-workflow"))).toBe(false);
    expect(JSON.parse(f.disk().value!).state.storyboards[0].text).toBe("after-migration");
    // The same capability keeps saving; the chain adopts the new layout as its image.
    expect(await f.service.save(f.request(a, "second", "after-migration"), f.owner)).toMatchObject({ status: "published", cause: null });
  });

  it("refuses the same migration when one shard's content changed, with zero writes", async () => {
    const f = fixture("flat"); const a = await f.read();
    migrateIntoStore(f.root);
    const shard = f.plan.files[0]!;
    const target = path.join(f.root, "store", "studio-workflow", shard.name);
    const envelope = JSON.parse(shard.content);
    envelope.state.externalIntrusion = true;
    fs.writeFileSync(target, JSON.stringify(envelope));
    const write = vi.spyOn(fs, "writeFileSync");
    const receipt = await f.service.save(f.request(a, "content-drift"), f.owner);
    expect(receipt).toMatchObject({ status: "conflict", cause: "source-changed" });
    expect(write).not.toHaveBeenCalled();
  });

  it("refuses a copy-and-move migration because the shard identities changed", async () => {
    const f = fixture("flat"); const a = await f.read();
    fs.mkdirSync(path.join(f.root, "store"));
    fs.cpSync(path.join(f.root, "studio-workflow"), path.join(f.root, "store", "studio-workflow"), { recursive: true });
    fs.renameSync(path.join(f.root, "studio-workflow"), path.join(f.root, "studio-workflow-copied-away"));
    const write = vi.spyOn(fs, "writeFileSync");
    const receipt = await f.service.save(f.request(a, "copied"), f.owner);
    expect(receipt).toMatchObject({ status: "conflict", cause: "source-changed" });
    expect(write).not.toHaveBeenCalled();
  });

  it("refuses when the project root registration changed, without writing", async () => {
    const f = fixture("flat"); const a = await f.read();
    const other = fs.realpathSync(fixtures.makeDir("workflow-main-save-recovery-root-"));
    f.relocate({ [f.pid]: other });
    const write = vi.spyOn(fs, "writeFileSync");
    expect(await f.service.save(f.request(a, "root-changed"), f.owner)).toMatchObject({ status: "conflict", cause: "source-changed" });
    expect(write).not.toHaveBeenCalled();
  });

  it("reports a layout-only change to a generation save as layout-migrated without adopting", async () => {
    const f = fixture("store"); writeGenerationCatalogs(f);
    const a = await f.service.read({ projectId: f.pid, readId: "generation-read", generation: { protocol: 1 } }, f.owner);
    migrateOutOfStore(f.root);
    const write = vi.spyOn(fs, "writeFileSync");
    const receipt = await f.service.save({ protocol: 1, projectId: f.pid, readId: a.readId, sourceToken: a.sourceToken!,
      requestId: "generation-save", predecessorRequestId: null, generation: { protocol: 1, chapterId: "chapter-2" }, value: a.value! }, f.owner);
    expect(receipt).toMatchObject({ status: "conflict", cause: "layout-migrated" });
    expect(write).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(f.root, "store"))).toBe(false);
    expect(fs.existsSync(path.join(f.root, "studio-workflow", "manifest.json"))).toBe(true);
  });

  it("refuses to adopt a layout moved back out of store", async () => {
    const f = fixture("store"); const a = await f.read();
    migrateOutOfStore(f.root);
    const write = vi.spyOn(fs, "writeFileSync");
    const receipt = await f.service.save(f.request(a, "moved-out"), f.owner);
    expect(receipt).toMatchObject({ status: "conflict", cause: "layout-migrated" });
    expect(write).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(f.root, "studio-workflow", "manifest.json"))).toBe(true);
    expect(fs.existsSync(path.join(f.root, "store"))).toBe(false);
  });

  it("keeps a published receipt when the layout migrates right after publication", async () => {
    const f = fixture("flat"); const a = await f.read();
    publishHooks.after = () => migrateIntoStore(f.root);
    const receipt = await f.service.save(f.request(a, "post-publish-migration"), f.owner);
    publishHooks.after = null;
    expect(receipt).toMatchObject({ status: "published", cause: null });
    expect(JSON.parse(f.disk().value!).state.storyboards[0].text).toBe("post-publish-migration");
    // The project is not gated: a fresh read and the chained next save still work.
    expect(await f.read()).toBeTruthy();
    expect(await f.service.save(f.request(a, "next", "post-publish-migration"), f.owner)).toMatchObject({ status: "published", cause: null });
  });

  it("does not lock the project when the layout migrates before any write", async () => {
    const f = fixture("flat"); const a = await f.read();
    const manifestBefore = fs.readFileSync(f.manifestPath, "utf8");
    publishHooks.before = () => migrateIntoStore(f.root);
    const receipt = await f.service.save(f.request(a, "pre-write-migration"), f.owner);
    publishHooks.before = null;
    expect(receipt).toMatchObject({ status: "not-published", cause: "not-published" });
    expect(fs.readFileSync(path.join(f.root, "store", "studio-workflow", "manifest.json"), "utf8")).toBe(manifestBefore);
    expect(await f.read()).toBeTruthy();
  });

  it("reports a migration inside the initial sample as a layout move, not an external rewrite", async () => {
    const f = fixture("flat"); const a = await f.read();
    captureInject.at = 2; captureInject.run = () => migrateIntoStore(f.root);
    const receipt = await f.service.save(f.request(a, "sample-migration"), f.owner);
    captureInject.at = 0;
    expect(receipt).toMatchObject({ status: "conflict", cause: "layout-migrated" });
  });

  it("locks the project when the receipt sample cannot prove the post-image after a layout move", async () => {
    const f = fixture("flat"); const a = await f.read();
    captureInject.at = 3; captureInject.run = () => migrateIntoStore(f.root);
    const receipt = await f.service.save(f.request(a, "receipt-sample-migration"), f.owner);
    captureInject.at = 0;
    // A moved layout signature does not prove whether this save published or not: unknown image, locked.
    expect(receipt).toMatchObject({ status: "unknown", cause: "unknown-image" });
    await expect(f.read()).rejects.toThrow(/blocked/);
  });

  it("locks the project when the layout moved and the content matches neither image", async () => {
    const f = fixture("flat"); const a = await f.read();
    publishHooks.after = () => {
      migrateIntoStore(f.root);
      const shard = f.plan.files[0]!;
      const target = path.join(f.root, "store", "studio-workflow", shard.name);
      const envelope = JSON.parse(fs.readFileSync(target, "utf8"));
      envelope.state.externalIntrusion = true;
      fs.writeFileSync(target, JSON.stringify(envelope));
    };
    const receipt = await f.service.save(f.request(a, "content-and-layout"), f.owner);
    publishHooks.after = null;
    expect(receipt).toMatchObject({ status: "unknown", cause: "unknown-image" });
    await expect(f.read()).rejects.toThrow(/blocked/);
  });

  it("publishes a flat project's first save in place, without a save-time layout migration", async () => {
    const f = fixture("flat"); const a = await f.read();
    const receipt = await f.service.save(f.request(a, "first-flat-save"), f.owner);
    expect(receipt).toMatchObject({ status: "published", cause: null });
    // A save is not a layout-migration entry point: no store/ directory or marker is created by it.
    expect(fs.existsSync(path.join(f.root, "store"))).toBe(false);
    expect(fs.existsSync(path.join(f.root, "studio-workflow", "manifest.json"))).toBe(true);
    expect(JSON.parse(f.disk().value!).state.storyboards[0].text).toBe("first-flat-save");
  });

  it("refuses without touching either layout when a store copy appears before the save", async () => {
    const f = fixture("flat"); const a = await f.read();
    // Two layouts now coexist; a save must not "migrate" the live flat one away as a *.bak-layout-conflict.
    fs.mkdirSync(path.join(f.root, "store"));
    fs.cpSync(path.join(f.root, "studio-workflow"), path.join(f.root, "store", "studio-workflow"), { recursive: true });
    const write = vi.spyOn(fs, "writeFileSync");
    const receipt = await f.service.save(f.request(a, "coexisting-layouts"), f.owner);
    expect(receipt).toMatchObject({ status: "conflict", cause: "source-changed" });
    expect(write).not.toHaveBeenCalled();
    expect(fs.readdirSync(f.root).some((name) => name.includes(".bak-layout-conflict-"))).toBe(false);
    expect(fs.existsSync(path.join(f.root, "studio-workflow", "manifest.json"))).toBe(true);
    expect(fs.existsSync(path.join(f.root, "store", "studio-workflow", "manifest.json"))).toBe(true);
  });

  // 1215:外部进程在 commit-ready 之后把布局整体改名,恢复按「只有布局改名、内容逐片全同」放行。
  it("leaves the project recoverable when an external writer moves the layout after commit-ready", async () => {
    const f = fixture("flat"); const a = await f.read();
    let migrated = false; const rename = fs.renameSync.bind(fs);
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      rename(from, to);
      if (!migrated && String(to).endsWith(".studio-workflow-save-journal.json")) {
        const phase = JSON.parse(fs.readFileSync(String(to), "utf8")).phase;
        if (phase === "commit-ready") { migrated = true; migrateIntoStore(f.root); }
      }
    });
    const receipt = await f.service.save(f.request(a, "commit-ready-migration"), f.owner);
    expect(receipt.status).toBe("not-published");
    // commit-ready 之后、清单翻转之前搬的布局:搬走的是 before 像,恢复据此判 aborted。
    const recovered = await f.read();
    expect(recovered.value).toBeTruthy();
    expect(JSON.parse(recovered.value!).state.storyboards[0].text).toBe("current");
    const journal = JSON.parse(fs.readFileSync(path.join(f.root, ".studio-workflow-save-journal.json"), "utf8"));
    expect(journal.phase).toBe("aborted");
  });

  it("still refuses a moved layout when a shard's content changed and keeps the journal", async () => {
    const f = fixture("flat"); const a = await f.read();
    let migrated = false; const rename = fs.renameSync.bind(fs);
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      rename(from, to);
      if (!migrated && String(to).endsWith(".studio-workflow-save-journal.json")) {
        const phase = JSON.parse(fs.readFileSync(String(to), "utf8")).phase;
        if (phase === "commit-ready") { migrated = true; migrateIntoStore(f.root); }
      }
    });
    const receipt = await f.service.save(f.request(a, "commit-ready-migration-and-edit"), f.owner);
    expect(receipt.status).toBe("not-published");
    // 搬布局之后、恢复之前,同一片内容被外部改过:布局放行的前提(内容逐片全同)不成立。
    const target = path.join(f.root, "store", "studio-workflow", f.plan.files[0]!.name);
    const envelope = JSON.parse(fs.readFileSync(target, "utf8"));
    envelope.state.externalIntrusion = true;
    fs.writeFileSync(target, JSON.stringify(envelope));
    await expect(f.read()).rejects.toThrow(/matches neither complete image/);
    const journal = JSON.parse(fs.readFileSync(path.join(f.root, ".studio-workflow-save-journal.json"), "utf8"));
    expect(journal.phase).toBe("commit-ready");
    expect(fs.existsSync(path.join(f.root, "store", "studio-workflow", "manifest.json"))).toBe(true);
  });
});
