// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const boundary = vi.hoisted(() => ({ locations: {} as Record<string, string> }));
vi.mock("./main-paths", () => ({
  getDataDir: () => { throw new Error("explicit fixture dataRoot required"); },
  projectLocationStore: { all: () => boundary.locations },
}));
vi.mock("./main-chapter-projection", () => ({ loadChapterStudioProjection: vi.fn(), readEditingProjectSnapshot: vi.fn() }));
vi.mock("./main-native-bridge", () => ({ getRemotionChapterJob: vi.fn(), runChapterVideoEnqueueChain: vi.fn() }));
vi.mock("./main-workbench-chapter", () => ({ pushWorkbenchExportStatus: vi.fn() }));
import { registerFinalExport } from "./main-workbench-export";
import { setStudioWorkflowMainSaveService } from "../storage/studio-workflow-main-save-registry";
import { createStudioWorkflowMainSaveService } from "../storage/studio-workflow-main-save";
import { createStudioWorkflowProjectGate, type StudioWorkflowSessionOwner } from "../storage/studio-workflow-project-gate";
import { readStudioWorkflowWindow } from "../storage/studio-workflow-read-window";
import { planStudioWorkflowShards, mergeStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";

const protectionKey = Symbol.for("mystudio.studio-workflow-protected-projects");
const resolverKey = Symbol.for("mystudio.project-location-resolver");
const globals = globalThis as typeof globalThis & { [key: symbol]: unknown };
let savedResolver: unknown;
let savedProtections: Map<string, unknown>;

beforeEach(() => {
  savedResolver = globals[resolverKey];
  savedProtections = new Map(globals[protectionKey] as Map<string, unknown>);
});

afterEach(() => {
  vi.restoreAllMocks();
  setStudioWorkflowMainSaveService(null);
  boundary.locations = {};
  globals[resolverKey] = savedResolver;
  const protections = globals[protectionKey] as Map<string, unknown>;
  protections.clear();
  for (const [key, value] of savedProtections) protections.set(key, value);
});

let serial = 0;
function fixture() {
  const dataRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "export-protected-")));
  const id = `export-protected-${++serial}`;
  const root = path.join(dataRoot, "_p", id);
  const state = {
    activeChapterId: "chapter-2",
    sourceBible: "bible",
    unknownKey: { keep: true },
    novelChapters: [
      { id: "chapter-1", index: 1, title: "one", sourceText: "first body" },
      { id: "chapter-2", index: 2, title: "two", sourceText: "second body" },
    ],
    storyboards: [
      { id: "s1", episodeId: "chapter-1", text: "archived" },
      { id: "s2", episodeId: "chapter-2", text: "current" },
    ],
    agentWorkData: [{ id: "w1", episodeId: "chapter-1", content: "previous agent" }],
    materials: [{ id: "global", text: "shared" }],
  };
  const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 10 }), { emitChapterIndex: true });
  const dir = path.join(root, "store", "studio-workflow");
  for (const file of plan.files) {
    const target = path.join(dir, file.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  }
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(plan.manifest));
  boundary.locations = { [id]: root };
  const allLocations = () => boundary.locations;
  const gate = createStudioWorkflowProjectGate(allLocations);
  const service = createStudioWorkflowMainSaveService({ gate, allLocations });
  const owner: StudioWorkflowSessionOwner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
  const disk = () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")) as { shards: string[]; version: number };
    const merged = mergeStudioWorkflowShards(manifest.shards.map((name) => fs.readFileSync(path.join(dir, name), "utf8")));
    return { state: merged.state as Record<string, unknown>, version: manifest.version, manifest };
  };
  const windowRead = () => {
    const response = readStudioWorkflowWindow({ projectId: id, readId: "verify" }, allLocations);
    return { state: JSON.parse(response.value!).state as Record<string, unknown>, version: JSON.parse(response.value!).version as number };
  };
  return { id, dataRoot, root, state, plan, allLocations, gate, service, owner, disk, windowRead };
}

describe("registerFinalExport on a protected project", { timeout: 30_000 }, () => {
  it("publishes through the main whole-save service and preserves the envelope", async () => {
    const f = fixture();
    await f.service.read({ projectId: f.id, readId: "protect" }, f.owner);
    expect(f.gate.isProtected(f.id)).toBe(true);
    setStudioWorkflowMainSaveService(f.service);

    await registerFinalExport(f.id, "chapter-2", "/fixture/final.mp4", f.dataRoot);

    const actual = f.disk();
    expect(actual.version).toBe(10);
    expect(actual.state.activeChapterId).toBe("chapter-2");
    expect(actual.state.sourceBible).toBe("bible");
    expect(actual.state.unknownKey).toEqual({ keep: true });
    expect(actual.state.storyboards).toEqual(expect.arrayContaining(f.state.storyboards));
    expect(actual.state.storyboards).toHaveLength(f.state.storyboards.length);
    expect(actual.state.materials).toEqual(f.state.materials);
    expect(actual.state.agentWorkData).toContainEqual(expect.objectContaining({ id: "w1", episodeId: "chapter-1", content: "previous agent" }));
    expect(actual.state.agentWorkData).toContainEqual(expect.objectContaining({
      key: "productionPlan",
      episodeId: "chapter-2",
      data: "本地成片输出: /fixture/final.mp4",
    }));
    expect(actual.state.agentWorkData).toHaveLength(f.state.agentWorkData.length + 1);
    // 非激活章分片原样保留在盘上(窗口读只合并激活章,整库合并不丢章)。
    expect(f.windowRead().state.agentWorkData).toContainEqual(expect.objectContaining({
      data: "本地成片输出: /fixture/final.mp4",
    }));
  });

  it("repeating the same export is a physical no-op with no duplicate entry", async () => {
    const f = fixture();
    await f.service.read({ projectId: f.id, readId: "protect" }, f.owner);
    setStudioWorkflowMainSaveService(f.service);
    await registerFinalExport(f.id, "chapter-2", "/fixture/final.mp4", f.dataRoot);

    const writes = vi.spyOn(fs, "writeFileSync");
    const renames = vi.spyOn(fs, "renameSync");
    await registerFinalExport(f.id, "chapter-2", "/fixture/final.mp4", f.dataRoot);
    expect(writes).not.toHaveBeenCalled();
    expect(renames).not.toHaveBeenCalled();
    const entries = f.disk().state.agentWorkData as Array<{ data?: string }>;
    expect(entries.filter((entry) => entry.data === "本地成片输出: /fixture/final.mp4")).toHaveLength(1);
  });

  it("keeps refusing a protected project when no main save service is wired", async () => {
    const f = fixture();
    await f.service.read({ projectId: f.id, readId: "protect" }, f.owner);
    const reads = vi.spyOn(fs, "readFileSync");
    const writes = vi.spyOn(fs, "writeFileSync");
    await expect(registerFinalExport(f.id, "chapter-2", "/fixture/no-service.mp4", f.dataRoot)).rejects.toThrow(/protected|whole-save/i);
    expect(reads).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
  });
});
