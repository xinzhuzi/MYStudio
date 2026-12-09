// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { mergeStudioWorkflowShards, planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import { buildChapterGenerationScriptPlan } from "../../lib/studio/chapter-generation-script-plan";
import { buildChapterGenerationStoryboards } from "../../lib/studio/chapter-generation-storyboards";
import { groupStoryboardsIntoTracks } from "../../lib/studio/production";
import type { ContinuityAssetVersion } from "../../types/studio";
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowReadResponse, StudioWorkflowWindowSaveRequest } from "../../types/studio-workflow-window";
import { withFileStorageMutationLock } from "./storage-mutation-locks";
import { createStudioWorkflowMainSaveService } from "./studio-workflow-main-save";
import { createStudioWorkflowProjectGate } from "./studio-workflow-project-gate";

type State = Record<string, unknown>;
type GenerationRead = StudioWorkflowWindowReadRequest & { generation: { protocol: 1 } };
type GenerationSave = StudioWorkflowWindowSaveRequest & { generation: { protocol: 1; chapterId: string } };
const chapterId = "boundary-chapter";
const sceneId = "boundary-scene";
const viewpointId = "boundary-viewpoint";
const fixtures = createStorageTestFixtures();

function formalGeneration() {
  const work = { id: "boundary-work-new", key: "scriptDraft" as const, episodeId: chapterId, sourceId: "boundary-source",
    revision: 2, data: "The empty courtyard falls silent.", createdAt: 300, updatedAt: 400 };
  const assets = [{ assetId: sceneId, name: "Synthetic courtyard", kind: "scene" as const }];
  const plan = buildChapterGenerationScriptPlan({ planId: "boundary-plan-new", episodeId: chapterId,
    sourceIdentity: { sourceId: work.sourceId, revision: work.revision }, screenplayText: work.data, scriptDraft: work,
    fields: { theme: "stillness", visualStyle: "ink", narrativeRhythm: "hold then cut",
      sceneIntents: [{ sceneId: "scene-occurrence", emotion: "quiet", shotIntent: "hold", spatial: "empty courtyard" }],
      soundDirection: "wind fades", transitions: "hard cut" },
    sceneBindings: [{ sourceSceneId: "scene-occurrence", assetId: sceneId, name: "Synthetic courtyard" }], assets,
    derivedAssets: { mode: "none", reason: "This synthetic fixture creates no derived assets." } });
  const [shot] = buildChapterGenerationStoryboards({ episodeId: chapterId,
    sourceIdentity: { sourceId: work.sourceId, revision: work.revision }, screenplayText: work.data, scriptDraft: work,
    expectedShotCount: 1, assets, characters: [],
    scenes: [{ index: 1, name: "Synthetic courtyard", durationSeconds: 4, assetId: sceneId, viewpointIds: [viewpointId] }],
    shots: [{ row: { index: 1, sceneIndex: 1, scene: "Synthetic courtyard", description: "Dust settles in the empty courtyard.",
      duration: 4, shotSize: "wide", cameraMove: "fixed", action: "Dust settles.", orientation: "toward the gate",
      spatialRelation: "empty foreground", emotion: "quiet", lines: "无有词声", speechMode: "none", sound: "wind fades",
      associateAssetsIds: [sceneId], associateAssetsNames: ["Synthetic courtyard"],
      sourceEvidence: { source: "synthetic", scene: { index: 1, name: "Synthetic courtyard" } },
      shotSemantics: { sceneViewpointId: viewpointId, personFree: true, visibleCharacters: [], visibleProps: [],
        actionIn: "dust rises", actionOut: "dust settles" } },
    assetBindings: [{ assetId: sceneId, name: "Synthetic courtyard", kind: "scene", slot: 1 }] }] });
  shot.id = "boundary-shot-new"; shot.trackId = "boundary-track-new"; shot.trackKey = "boundary-track-key";
  const [track] = groupStoryboardsIntoTracks([shot]);
  return { work, plan, shot, track };
}

function diskImage(root: string): Record<string, string> {
  const image: Record<string, string> = {};
  const visit = (directory: string) => {
    for (const name of fs.readdirSync(directory).sort()) {
      const file = path.join(directory, name), relative = path.relative(root, file), stat = fs.lstatSync(file);
      if (stat.isSymbolicLink()) image[relative] = `link:${fs.readlinkSync(file)}`;
      else if (stat.isDirectory()) { image[`${relative}/`] = "directory"; visit(file); }
      else image[relative] = fs.readFileSync(file).toString("base64");
    }
  };
  visit(root); return image;
}

function fixture(withContinuity = false, changeBefore: (state: State) => void = () => undefined) {
  const projectId = `boundary-${crypto.randomUUID()}`;
  const container = fs.realpathSync(fixtures.makeDir("workflow-generation-boundaries-"));
  const root = path.join(container, "project"), evidence = path.join(container, "evidence");
  fs.mkdirSync(root); fs.mkdirSync(evidence);
  const write = (relative: string, raw: string) => {
    const file = path.join(root, relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, raw); return file;
  };
  const fresh = formalGeneration();
  const continuity: ContinuityAssetVersion = { assetId: sceneId, versionId: "boundary-stable-version", assetKind: "scene",
    label: "Metadata only", referenceImagePaths: [], sceneViewpointId: viewpointId,
    missingFields: ["referenceImagePaths"], structurallyComplete: false,
    contentFingerprint: crypto.createHash("sha256").update("synthetic metadata only; no media evidence").digest("hex"),
    approved: false, source: "synthetic-metadata-only" };
  const continuityToken = JSON.stringify(continuity).replace('"Metadata only"', '"\\u004detadata only"').replaceAll(":", ": ");
  const oldWork = { ...fresh.work, id: "boundary-work-old", data: "Old screenplay.", createdAt: 100, updatedAt: 200 };
  const oldShot = { ...fresh.shot, id: "boundary-shot-old", trackId: "boundary-track-old",
    sourceScript: { entryId: oldWork.id, updatedAt: oldWork.updatedAt },
    mediaRef: { kind: "image", path: "project-file:old-image.png" } };
  const state: State = { materials: [], novelChapters: [{ id: chapterId, sourceId: "boundary-source", revision: 2,
    index: 1, title: "target", sourceText: "canonical boundary body", importedAt: 100 }], activeChapterId: chapterId,
    chapterSwitchLoading: false, sourceBible: "", agentWorkData: [oldWork], entityExtractions: [],
    scriptPlans: [{ ...fresh.plan, id: "boundary-plan-old", sourceScript: oldShot.sourceScript }], episodeOutlines: [],
    seriesBible: null, continuityAssetVersions: withContinuity ? [continuity] : [], workflowConfig: { stylePositioning: "ink" },
    storyboards: [oldShot], productionTracks: [{ ...fresh.track, id: "boundary-track-old", storyboardIds: [oldShot.id] }],
    videoCandidates: [], sceneSegments: [], imageWorkflows: [], agentRuns: [], mediaTasks: [], eventGraph: [], projectMemoryRecords: [] };
  changeBefore(state);
  const planned = planStudioWorkflowShards(JSON.stringify({ state, version: 10 }), { emitChapterIndex: true });
  for (const file of planned.files) {
    const compact = JSON.stringify(JSON.parse(file.content));
    write(`store/studio-workflow/${file.name}`, withContinuity && compact.includes(JSON.stringify(continuity))
      ? compact.replace(JSON.stringify(continuity), continuityToken) : file.content);
  }
  const manifestPath = write("store/studio-workflow/manifest.json", JSON.stringify(planned.manifest));
  const scene = { id: sceneId, projectId, name: "Synthetic courtyard", location: "empty courtyard", time: "day",
    atmosphere: "quiet", createdAt: 100, updatedAt: 200, viewpoints: [{ id: viewpointId, name: "Gate axis", nameEn: "gate axis",
      shotIds: [], keyProps: [], gridIndex: 0 }] };
  const unusedScene = { id: "boundary-unused-scene", projectId, name: "Unused room", location: "empty room", time: "day",
    atmosphere: "quiet", createdAt: 100, updatedAt: 200 };
  write("store/characters.json", JSON.stringify({ state: { characters: [], folders: [] }, version: 0 }));
  const scenesPath = write("store/scenes.json", JSON.stringify({ state: { scenes: [scene, unusedScene], folders: [] }, version: 0 }));
  write("store/props.json", JSON.stringify({ state: { items: [], folders: [] }, version: 0 }));
  write("novel/chapters/chapter-001.md", "# target\n\n> 源ID：boundary-source\n> 修订：2\n\ncanonical boundary body");
  write("unregistered.bin", "unregistered bytes remain");
  fs.writeFileSync(path.join(evidence, "fixture.json"), JSON.stringify({ root, projectId, withContinuity }, null, 2));
  const allLocations = () => ({ [projectId]: root });
  const service = createStudioWorkflowMainSaveService({ gate: createStudioWorkflowProjectGate(allLocations), allLocations });
  const owner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
  const read = () => {
    const input: GenerationRead = { projectId, readId: crypto.randomUUID(), generation: { protocol: 1 } };
    return service.read(input, owner);
  };
  const request = (response: StudioWorkflowWindowReadResponse): GenerationSave => {
    const envelope = JSON.parse(response.value!) as { state: State; version: number };
    for (const domain of ["entityExtractions", "episodeOutlines", "videoCandidates", "sceneSegments", "imageWorkflows",
      "agentRuns", "mediaTasks", "eventGraph", "projectMemoryRecords"]) envelope.state[domain] = [];
    envelope.state.agentWorkData = [fresh.work]; envelope.state.scriptPlans = [fresh.plan];
    envelope.state.storyboards = [fresh.shot]; envelope.state.productionTracks = [fresh.track];
    return { protocol: 1, projectId, readId: response.readId, sourceToken: response.sourceToken!, requestId: crypto.randomUUID(),
      predecessorRequestId: null, generation: { protocol: 1, chapterId }, value: JSON.stringify(envelope) };
  };
  const currentRaws = () => (JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { shards: string[] }).shards
    .map((name) => fs.readFileSync(path.join(root, "store/studio-workflow", name), "utf8"));
  const fullState = () => mergeStudioWorkflowShards(currentRaws()).state;
  return { root, evidence, projectId, fresh, scene, unusedScene, continuity, continuityToken, scenesPath, manifestPath, write,
    service, owner, read, request, currentRaws, fullState };
}

async function refused(f: ReturnType<typeof fixture>, input: GenerationSave, reason: string) {
  const before = diskImage(f.root);
  fs.writeFileSync(path.join(f.evidence, "before.json"), JSON.stringify(before, null, 2));
  const writes = vi.spyOn(fs, "writeFileSync"), mkdirs = vi.spyOn(fs, "mkdirSync"), renames = vi.spyOn(fs, "renameSync");
  let receipt: Awaited<ReturnType<typeof f.service.save>> | undefined, error: unknown;
  let mutations: { writes: number; mkdirs: number; renames: number };
  try {
    receipt = await f.service.save(input, f.owner);
  } catch (caught) { error = caught; }
  finally {
    mutations = { writes: writes.mock.calls.length, mkdirs: mkdirs.mock.calls.length, renames: renames.mock.calls.length };
    writes.mockRestore(); mkdirs.mockRestore(); renames.mockRestore();
  }
  const after = diskImage(f.root);
  fs.writeFileSync(path.join(f.evidence, "after.json"), JSON.stringify(after, null, 2));
  fs.writeFileSync(path.join(f.evidence, "result.json"), JSON.stringify({ receipt, error: String(error), mutations }, null, 2));
  expect(after).toEqual(before); expect(mutations).toEqual({ writes: 0, mkdirs: 0, renames: 0 });
  expect(error, "A dedicated generation save must reach semantic validation").toBeUndefined();
  expect(receipt?.status).toBe("not-published"); expect(receipt?.reason).toContain(reason);
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("main public generation supplemental boundaries", () => {
  it("constructs an independent full native fixture and typed metadata without media approval", async () => {
    const f = fixture(true);
    expect((await f.service.read({ projectId: f.projectId, readId: "ordinary-setup-check" }, f.owner)).kind).toBe("project-shards");
    expect(f.unusedScene).not.toHaveProperty("viewpoints");
    expect(f.fresh.plan.sceneIntents[0].sceneId).toBe(sceneId);
    expect(f.fresh.track.storyboardIds).toEqual([f.fresh.shot.id]);
    expect(f.fresh.shot.sourceScript).toEqual(f.fresh.plan.sourceScript);
    expect(f.fullState().continuityAssetVersions).toEqual([f.continuity]);
    expect(f.currentRaws().filter((raw) => raw.includes(f.continuityToken))).toHaveLength(1);
    expect(f.continuity.approved).toBe(false); expect(f.continuity).not.toHaveProperty("approval");
  });

  it("publishes a nonempty no-speech scene despite an unused owned scene lacking optional viewpoints", async () => {
    const f = fixture(); const input = f.request(await f.read());
    expect(f.unusedScene).not.toHaveProperty("viewpoints");
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    const shots = f.fullState().storyboards as Array<Record<string, unknown>>;
    expect(shots).toEqual([f.fresh.shot]);
    expect(shots[0]).toMatchObject({ speechMode: "none", assetBindings: [{ assetId: sceneId, kind: "scene", slot: 1 }],
      shotSemantics: { sceneViewpointId: viewpointId, personFree: true, visibleCharacters: [], visibleProps: [] } });
    for (const field of ["audioRef", "speaker", "speakerId", "ttsSpokenText", "voiceStyle", "requiresFixedVoice"]) {
      expect(shots[0][field]).toBeUndefined();
    }
  });

  it("retains nonempty continuity records and their raw token while new shots bind only the scene entity", async () => {
    const f = fixture(true); const before = diskImage(f.root); const input = f.request(await f.read());
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    expect(f.fullState().continuityAssetVersions).toEqual([f.continuity]);
    expect(f.currentRaws().filter((raw) => raw.includes(f.continuityToken))).toHaveLength(1);
    expect(f.fullState().storyboards).toEqual([f.fresh.shot]);
    expect(f.fresh.shot.assetBindings).toEqual([{ assetId: sceneId, name: "Synthetic courtyard", kind: "scene", slot: 1 }]);
    expect(f.fresh.shot.assetBindings!.some((binding) => binding.assetId === f.continuity.versionId)).toBe(false);
    for (const [relative, raw] of Object.entries(before)) {
      if (relative.startsWith("store/studio-workflow/") && !relative.endsWith("/") && !relative.endsWith("manifest.json")) {
        expect(fs.readFileSync(path.join(f.root, relative)).toString("base64")).toBe(raw);
      }
    }
  });

  it.each(["spatialLayout", "lightingDesign", "colorPalette", "approvalFingerprint"])("rejects an executable object hidden in continuity string leaf %s with zero publication", async (field) => {
    const f = fixture(true, (state) => {
      const versions = state.continuityAssetVersions as State[];
      versions[0] = { ...versions[0], [field]: { reviewTarget: { entryId: "boundary-work-old", updatedAt: 200 } } };
    });
    await refused(f, f.request(await f.read()), `$.continuityAssetVersions[0].${field}`);
  });

  it("preserves retired IDs as literal continuity string prose without treating them as edges", async () => {
    const prose = "Literal boundary-work-old boundary-shot-old boundary-track-old stays prose.";
    const f = fixture(true, (state) => {
      const versions = state.continuityAssetVersions as State[];
      versions[0] = { ...versions[0], spatialLayout: prose, lightingDesign: prose, colorPalette: prose, approvalFingerprint: prose };
    });
    const original = f.fullState().continuityAssetVersions;
    expect((await f.service.save(f.request(await f.read()), f.owner)).status).toBe("published");
    expect(f.fullState().continuityAssetVersions).toEqual(original);
  });

  it("rejects a same-name immutable shard with equal JSON but different bytes without overwriting it", async () => {
    const probe = fixture();
    const originalManifest = fs.readFileSync(probe.manifestPath, "utf8");
    const originalNames = (JSON.parse(originalManifest) as { shards: string[] }).shards;
    const originalRaws = probe.currentRaws();
    const probeInput = probe.request(await probe.read());
    expect((await probe.service.save(probeInput, probe.owner)).status).toBe("published");
    const publishedNames = (JSON.parse(fs.readFileSync(probe.manifestPath, "utf8")) as { shards: string[] }).shards;
    // Observe the name from the real public publisher; do not import the planner
    // or duplicate its hash/provenance naming implementation in this regression.
    const newName = publishedNames.find((name) => !originalNames.includes(name));
    expect(newName).toBeDefined();
    const plannedRaw = fs.readFileSync(path.join(probe.root, "store/studio-workflow", newName!), "utf8");
    const f = fixture();
    expect(fs.readFileSync(f.manifestPath, "utf8")).toBe(originalManifest);
    expect(f.currentRaws()).toEqual(originalRaws);
    const conflictingRaw = `${plannedRaw}\r\n`;
    expect(conflictingRaw).not.toBe(plannedRaw); expect(JSON.parse(conflictingRaw)).toEqual(JSON.parse(plannedRaw));
    const collisionPath = f.write(`store/studio-workflow/${newName!}`, conflictingRaw);
    const input = f.request(await f.read()); expect(input.value).toBe(probeInput.value);
    fs.writeFileSync(path.join(f.evidence, "collision.json"), JSON.stringify({ newName, plannedRaw, conflictingRaw }, null, 2));
    await refused(f, input, `${newName!}: immutable generation shard raw-byte collision`);
    expect(fs.readFileSync(collisionPath, "utf8")).toBe(conflictingRaw);
    expect(fs.readFileSync(f.manifestPath, "utf8")).toBe(originalManifest);
  });

  it("conflicts catalog drift after actually joining the held scenes file lock without publishing any product", async () => {
    const f = fixture(); const input = f.request(await f.read());
    const entered = deferred(), release = deferred(), queued = deferred();
    const held = withFileStorageMutationLock(f.scenesPath, async () => { entered.resolve(); await release.promise; });
    await entered.promise;
    // White-box observation of the shared lock's real queue insertion. All Map
    // writes pass through; no main implementation or save result is mocked.
    const originalSet = Map.prototype.set;
    const observation = vi.spyOn(Map.prototype, "set").mockImplementation(function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
      const result = originalSet.call(this, key, value);
      if (key === f.scenesPath) queued.resolve();
      return result;
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: ReturnType<typeof f.service.save> | undefined;
    try {
      pending = f.service.save(input, f.owner);
      await Promise.race([queued.promise, pending.then(() => { throw new Error("Save settled before joining the scenes file lock"); }),
        new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("No observed scenes lock queue insertion")), 10_000); })]);
      if (timer) clearTimeout(timer);
      const { protocol, projectId, sourceToken, readId, requestId } = input;
      expect((await f.service.query({ protocol, projectId, sourceToken, readId, requestId }, f.owner)).status).toBe("applying");
      observation.mockRestore();
      fs.appendFileSync(f.scenesPath, "\n");
      const before = diskImage(f.root);
      fs.writeFileSync(path.join(f.evidence, "late-lock-before.json"), JSON.stringify(before, null, 2));
      release.resolve(); await held;
      const receipt = await pending;
      const after = diskImage(f.root);
      fs.writeFileSync(path.join(f.evidence, "late-lock-after.json"), JSON.stringify(after, null, 2));
      fs.writeFileSync(path.join(f.evidence, "late-lock-result.json"), JSON.stringify(receipt, null, 2));
      expect(receipt.status).toBe("conflict"); expect(receipt.reason).toMatch(/catalog|source changed|fresh read/i);
      expect(after).toEqual(before);
    } finally {
      if (timer) clearTimeout(timer);
      observation.mockRestore(); release.resolve(); await held;
      if (pending) await pending.catch(() => undefined);
    }
  }, 20_000);
});
