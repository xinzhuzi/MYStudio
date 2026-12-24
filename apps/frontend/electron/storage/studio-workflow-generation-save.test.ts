// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { buildChapterGenerationScriptPlan } from "../../lib/studio/chapter-generation-script-plan";
import { buildChapterGenerationStoryboards } from "../../lib/studio/chapter-generation-storyboards";
import { groupStoryboardsIntoTracks } from "../../lib/studio/production";
import { mergeStudioWorkflowShards, planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowReadResponse, StudioWorkflowWindowSaveRequest } from "../../types/studio-workflow-window";
import { createStudioWorkflowMainSaveService, type StudioWorkflowMainSaveContext } from "./studio-workflow-main-save";
import { createStudioWorkflowProjectGate } from "./studio-workflow-project-gate";
import { recycleSupersededStudioWorkflowShards } from "./studio-workflow-shard-recycle";

type State = Record<string, unknown>;
type GenerationRequest = StudioWorkflowWindowSaveRequest & { generation: { protocol: 1; chapterId: string } };
type GenerationRead = StudioWorkflowWindowReadRequest & { generation: { protocol: 1 } };
const target = "chapter-target";
const other = "chapter-other";
const domains = ["materials", "novelChapters", "activeChapterId", "chapterSwitchLoading", "sourceBible", "agentWorkData",
  "entityExtractions", "scriptPlans", "episodeOutlines", "seriesBible", "continuityAssetVersions", "workflowConfig",
  "storyboards", "productionTracks", "videoCandidates", "sceneSegments", "imageWorkflows", "agentRuns", "mediaTasks",
  "eventGraph", "projectMemoryRecords"];
const emptyDomains = ["entityExtractions", "episodeOutlines", "videoCandidates", "sceneSegments", "imageWorkflows",
  "agentRuns", "mediaTasks", "eventGraph", "projectMemoryRecords"];
const retainedDomains = ["materials", "sourceBible", "seriesBible", "continuityAssetVersions", "workflowConfig"];
const fixtures = createStorageTestFixtures();

afterEach(() => vi.restoreAllMocks());

function rows(state: State, key: string): Array<Record<string, unknown>> {
  return state[key] as Array<Record<string, unknown>>;
}

function generated(shotCount = 1) {
  const work = { id: "work-new", key: "scriptDraft" as const, episodeId: target,
    sourceId: "source-target", revision: 2, data: "The empty courtyard falls silent.", createdAt: 300, updatedAt: 400 };
  const assets = [{ assetId: "scene-stable", name: "Synthetic courtyard", kind: "scene" as const }];
  const plan = buildChapterGenerationScriptPlan({ planId: "plan-new", episodeId: target,
    sourceIdentity: { sourceId: "source-target", revision: 2 }, screenplayText: work.data, scriptDraft: work,
    fields: { theme: "stillness", visualStyle: "ink", narrativeRhythm: "hold then cut",
      sceneIntents: [{ sceneId: "scene-occurrence", emotion: "quiet", shotIntent: "hold", spatial: "empty courtyard" }],
      soundDirection: "wind fades", transitions: "hard cut" },
    sceneBindings: [{ sourceSceneId: "scene-occurrence", assetId: "scene-stable", name: "Synthetic courtyard" }], assets,
    derivedAssets: { mode: "none", reason: "This fixture explicitly creates no derived asset." } });
  const shots = buildChapterGenerationStoryboards({ episodeId: target,
    sourceIdentity: { sourceId: "source-target", revision: 2 }, screenplayText: work.data, scriptDraft: work,
    expectedShotCount: shotCount, assets, characters: [],
    scenes: [{ index: 1, name: "Synthetic courtyard", durationSeconds: 4 * shotCount, assetId: "scene-stable", viewpointIds: ["view-stable"] }],
    shots: Array.from({ length: shotCount }, (_unused, index) => ({ row: { index: index + 1, sceneIndex: 1, scene: "Synthetic courtyard", description: "Dust settles in the empty courtyard.",
      duration: 4, shotSize: "wide", cameraMove: "fixed", action: "Dust settles.", orientation: "toward the gate",
      spatialRelation: "empty foreground", emotion: "quiet", lines: "无有词声", speechMode: "none", sound: "wind fades",
      associateAssetsIds: ["scene-stable"], associateAssetsNames: ["Synthetic courtyard"],
      sourceEvidence: { source: "synthetic", scene: { index: 1, name: "Synthetic courtyard" } },
      shotSemantics: { sceneViewpointId: "view-stable", personFree: true, visibleCharacters: [], visibleProps: [],
        actionIn: "dust rises", actionOut: "dust settles" } },
    assetBindings: [{ assetId: "scene-stable", name: "Synthetic courtyard", kind: "scene", slot: 1 }] })) });
  shots.forEach((shot, index) => {
    shot.id = index === 0 ? "shot-new" : `shot-new-${index + 1}`; shot.trackId = "track-new"; shot.trackKey = "same-track-key";
  });
  const [track] = groupStoryboardsIntoTracks(shots);
  return { work, plan, shot: shots[0], shots, track };
}

/** Full tree image includes unregistered files, directories and exact file bytes. */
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
  visit(root);
  return image;
}

function fixture(changeBefore: (state: State) => void = () => undefined,
  options: { catalogs?: boolean; raw?: boolean; shotCount?: number; recycle?: StudioWorkflowMainSaveContext["recycleSupersededShards"] } = {}) {
  const projectId = `generation-${crypto.randomUUID()}`;
  const container = fs.realpathSync(fixtures.makeDir("workflow-generation-"));
  const root = path.join(container, "project"), evidence = path.join(container, "evidence");
  fs.mkdirSync(root); fs.mkdirSync(evidence);
  const fresh = generated(options.shotCount);
  const oldWork = { ...fresh.work, id: "work-old", data: "old screenplay", createdAt: 100, updatedAt: 200 };
  const oldShot = { ...structuredClone(fresh.shot), id: "shot-old", trackId: "track-old",
    sourceScript: { entryId: oldWork.id, updatedAt: oldWork.updatedAt }, state: "ready",
    mediaRef: { kind: "image", path: "project-file:old-image.png" }, audioRef: { kind: "audio", path: "project-file:old-audio.wav" } };
  const otherWork = { ...oldWork, id: "work-other", episodeId: other, data: "Literal work-old shot-old track-old stays prose.", note: "keep-unknown-scalar" };
  const sharedWork = { ...oldWork, id: "work-shared", episodeId: undefined, key: "directorPlan", data: "Shared prose mentions work-old without an executable edge." };
  const otherShot = { ...structuredClone(fresh.shot), id: "shot-other", episodeId: other, trackId: "track-other",
    sourceScript: { entryId: otherWork.id, updatedAt: otherWork.updatedAt }, note: "keep-other-shot" };
  const oldTrack = { ...fresh.track, id: "track-old", storyboardIds: ["shot-old"], candidateVideoIds: ["video-old"], selectedVideoId: "video-old", state: "ready" };
  const otherTrack = { ...fresh.track, id: "track-other", episodeId: other, storyboardIds: ["shot-other"], note: "keep-other-track" };
  const state: State = {
    materials: [], novelChapters: [{ id: other, sourceId: "source-other", revision: 1, index: 1, title: "other", sourceText: "other body", importedAt: 100 },
      { id: target, sourceId: "source-target", revision: 2, index: 2, title: "target", sourceText: "canonical target body", importedAt: 100 }],
    activeChapterId: target, chapterSwitchLoading: false, sourceBible: "Literal work-old shot-old track-old are prose in the bible.",
    agentWorkData: [otherWork, oldWork, sharedWork], entityExtractions: [{ id: "extraction-old", episodeId: target, characters: [], scenes: [], props: [] }],
    scriptPlans: [{ ...fresh.plan, id: "plan-old", sourceScript: { entryId: oldWork.id, updatedAt: oldWork.updatedAt } }],
    episodeOutlines: [{ id: "outline-old", episodeId: target, beats: [] }], seriesBible: null, continuityAssetVersions: [], workflowConfig: { stylePositioning: "ink" },
    storyboards: [otherShot, oldShot], productionTracks: [otherTrack, oldTrack],
    videoCandidates: [{ id: "video-old", trackId: "track-old", provider: "ffmpeg-local", state: "ready", filePath: "old.mp4", meta: { storyboardId: "shot-old" }, createdAt: 100 }],
    sceneSegments: [{ id: "segment-old", chapterId: target, sceneNo: 1, sceneName: "old", storyboardIds: ["shot-old"], frameRange: [0, 95],
      outputRelativePath: "exports/old.mp4", outputAbsolutePath: "/synthetic/old.mp4", jobId: "chapter-scene:old", inputHash: "old", createdAt: 100 }],
    imageWorkflows: [{ id: "workflow-old", name: "old", target: { kind: "storyboard", id: "shot-old" }, nodes: [], edges: [], createdAt: 100, updatedAt: 100 }],
    agentRuns: [], mediaTasks: [{ id: "task-old", episodeId: target, kind: "storyboardImage", targetId: "shot-old", status: "success", createdAt: 100, updatedAt: 100 }],
    eventGraph: [], projectMemoryRecords: [], keepUnknownScalar: "preserved", ...JSON.parse('{"__proto__":"own-data-value"}'),
  };
  changeBefore(state);
  const shardRoot = path.join(root, "store/studio-workflow");
  const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 10 }), { emitChapterIndex: true });
  const write = (relative: string, content: string) => {
    const file = path.join(root, relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); return file;
  };
  const retainedRawTokens: string[] = [];
  const retainedRowTokens: Array<{ domain: string; id: string; raw: string }> = [];
  const unchangedRawShards: Array<{ name: string; raw: string }> = [];
  const rawBefore = '"rawBefore":"\\u0062efore",\r\n';
  const rawMarker = '"rawEnvelope": {"large":900719925474099312345,"negativeZero":-0,"escaped":"\\u0061\\/b"}';
  for (const file of plan.files) {
    let content = file.content;
    if (options.raw) {
      const envelope = JSON.parse(content) as { state: State; version: number };
      const ownsOldWork = rows(envelope.state, "agentWorkData")?.some((entry) => entry.id === "work-old");
      // Put retained rows on both sides of the retired row in one physical shard.
      if (envelope.state.agentWorkData) envelope.state.agentWorkData = ownsOldWork ? [otherWork, oldWork, sharedWork] : [];
      content = JSON.stringify(envelope);
      for (const [domain, entries] of Object.entries(envelope.state)) {
        if (!Array.isArray(entries)) continue;
        for (const entry of entries as Array<Record<string, unknown>>) {
          if (![other, target, "work-other", "work-shared", "shot-other", "track-other"].includes(entry.id as string)) continue;
          let token = JSON.stringify(entry, null, 1).replace("Literal", "\\u004citeral");
          if (entry.id === "work-other") token = token.replace("{", '{"rawLarge":900719925474099312345,"rawNegativeZero":-0,"rawEscape":"\\u0061\\/b",');
          token = token.replace(/\r?\n/g, "\r\n");
          content = content.replace(JSON.stringify(entry), token);
          retainedRowTokens.push({ domain, id: entry.id as string, raw: token });
        }
      }
      if (ownsOldWork) {
        content = `{${rawBefore}${content.slice(1, -1)},${rawMarker}\r\n}`;
        retainedRawTokens.push(rawMarker);
      }
      const retiresRows = Object.values(envelope.state).some((entries) => Array.isArray(entries) && entries.some((entry: Record<string, unknown>) =>
        entry.episodeId === target || entry.chapterId === target || entry.trackId === "track-old" || (entry.target as State | undefined)?.id === "shot-old"));
      if (!retiresRows) unchangedRawShards.push({ name: file.name, raw: content });
    }
    write(`store/studio-workflow/${file.name}`, content);
  }
  const manifest = { ...plan.manifest, keepManifest: { exact: "preserve" } };
  if (options.raw) manifest.chapterIndex = [
    { id: "chapter-index-only", index: 9, title: "light only", unknownScalar: "preserve-light" },
    ...manifest.chapterIndex!.slice().reverse().map((entry) => ({ ...entry, unknownScalar: `keep-${entry.id}` })),
  ];
  const chapterIndexRaw = JSON.stringify(manifest.chapterIndex).replace('"preserve-light"', '"\\u0070reserve-light"');
  let manifestRaw = JSON.stringify(manifest).replace(JSON.stringify(manifest.chapterIndex), chapterIndexRaw);
  if (options.raw) manifestRaw = `${manifestRaw.slice(0, -1)},${rawMarker}}\r\n`;
  const manifestPath = write("store/studio-workflow/manifest.json", manifestRaw);
  const scene = { id: "scene-stable", projectId, name: "Synthetic courtyard", location: "empty courtyard", time: "day",
    atmosphere: "quiet", createdAt: 100, updatedAt: 200, viewpoints: [{ id: "view-stable", name: "Gate axis",
      nameEn: "gate axis", shotIds: [], keyProps: [], gridIndex: 0 }] };
  const catalogs: Record<string, { state: State; version: number }> = {
    characters: { state: { characters: [], folders: [] }, version: 0 },
    scenes: { state: { scenes: [scene], folders: [] }, version: 0 },
    props: { state: { items: [], folders: [] }, version: 0 },
  };
  if (options.catalogs !== false) for (const [name, envelope] of Object.entries(catalogs)) write(`store/${name}.json`, JSON.stringify(envelope));
  write("novel/chapters/chapter-002.md", "# target\n\n> 源ID：source-target\n> 修订：2\n\ncanonical target body");
  write("unregistered.bin", "unregistered bytes must survive");
  fs.writeFileSync(path.join(evidence, "fixture.json"), JSON.stringify({ projectId, root, canonical: "novel/chapters/chapter-002.md" }, null, 2));
  const allLocations = () => ({ [projectId]: root });
  const service = createStudioWorkflowMainSaveService({ gate: createStudioWorkflowProjectGate(allLocations), allLocations,
    ...(options.recycle ? { recycleSupersededShards: options.recycle } : {}) });
  const owner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
  const ordinaryRead = () => service.read({ projectId, readId: crypto.randomUUID() }, owner);
  const read = () => {
    const input: GenerationRead = { projectId, readId: crypto.randomUUID(), generation: { protocol: 1 } };
    return service.read(input, owner);
  };
  const request = (response: StudioWorkflowWindowReadResponse, requestId: string = crypto.randomUUID()): GenerationRequest => {
    const envelope = JSON.parse(response.value!) as { version: number; state: State };
    for (const domain of emptyDomains) envelope.state[domain] = [];
    envelope.state.agentWorkData = [fresh.work]; envelope.state.scriptPlans = [fresh.plan];
    envelope.state.storyboards = fresh.shots; envelope.state.productionTracks = [fresh.track];
    return { protocol: 1, projectId, sourceToken: response.sourceToken!, readId: response.readId, requestId,
      predecessorRequestId: null, generation: { protocol: 1, chapterId: target }, value: JSON.stringify(envelope) };
  };
  const fullState = () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { shards: string[] };
    return mergeStudioWorkflowShards(manifest.shards.map((name) => fs.readFileSync(path.join(shardRoot, name), "utf8"))).state;
  };
  const persistCatalog = (name: keyof typeof catalogs) => write(`store/${name}.json`, JSON.stringify(catalogs[name]));
  return { root, evidence, projectId, manifestPath, shardRoot, state, fresh, service, owner, read, ordinaryRead, request,
    fullState, write, catalogs, persistCatalog, chapterIndexRaw, retainedRawTokens, retainedRowTokens, unchangedRawShards, rawBefore, rawMarker };
}

type Fixture = ReturnType<typeof fixture>;
function edit(input: GenerationRequest, mutate: (state: State) => void) {
  const envelope = JSON.parse(input.value) as { state: State }; mutate(envelope.state); input.value = JSON.stringify(envelope);
}
function query(input: StudioWorkflowWindowSaveRequest) {
  const { protocol, projectId, sourceToken, readId, requestId } = input;
  return { protocol, projectId, sourceToken, readId, requestId };
}
async function refused(f: Fixture, input: GenerationRequest, reason: string | RegExp, status = "not-published") {
  const before = diskImage(f.root); fs.writeFileSync(path.join(f.evidence, "before.json"), JSON.stringify(before, null, 2));
  const writes = vi.spyOn(fs, "writeFileSync"), mkdirs = vi.spyOn(fs, "mkdirSync"), renames = vi.spyOn(fs, "renameSync");
  let error: unknown, receipt: Awaited<ReturnType<typeof f.service.save>> | undefined;
  try { receipt = await f.service.save(input, f.owner); } catch (caught) { error = caught; }
  const mutations = { writes: writes.mock.calls.length, mkdirs: mkdirs.mock.calls.length, renames: renames.mock.calls.length };
  vi.restoreAllMocks();
  const after = diskImage(f.root); fs.writeFileSync(path.join(f.evidence, "after.json"), JSON.stringify(after, null, 2));
  fs.writeFileSync(path.join(f.evidence, "result.json"), JSON.stringify({ receipt, error: error instanceof Error ? error.message : String(error), mutations }, null, 2));
  expect(after).toEqual(before); expect(mutations).toEqual({ writes: 0, mkdirs: 0, renames: 0 });
  expect(error, "A well-formed generation request must reach semantic validation").toBeUndefined();
  expect(receipt?.status).toBe(status);
  if (typeof reason === "string") expect(receipt?.reason).toContain(reason);
  else expect(receipt?.reason).toMatch(reason);
}

async function refusedRead(f: Fixture, reason: RegExp) {
  const before = diskImage(f.root);
  fs.writeFileSync(path.join(f.evidence, "before.json"), JSON.stringify(before, null, 2));
  const writes = vi.spyOn(fs, "writeFileSync"), mkdirs = vi.spyOn(fs, "mkdirSync"), renames = vi.spyOn(fs, "renameSync");
  let error: unknown;
  try { await f.read(); } catch (caught) { error = caught; }
  const mutations = { writes: writes.mock.calls.length, mkdirs: mkdirs.mock.calls.length, renames: renames.mock.calls.length };
  vi.restoreAllMocks();
  const after = diskImage(f.root);
  fs.writeFileSync(path.join(f.evidence, "after.json"), JSON.stringify(after, null, 2));
  fs.writeFileSync(path.join(f.evidence, "result.json"), JSON.stringify({ error: String(error), mutations }, null, 2));
  expect(after).toEqual(before); expect(mutations).toEqual({ writes: 0, mkdirs: 0, renames: 0 });
  expect(error).toBeInstanceOf(Error); expect(String(error)).toMatch(reason);
}

function refusedSync(f: Fixture, action: () => unknown, reason: RegExp) {
  const before = diskImage(f.root);
  fs.writeFileSync(path.join(f.evidence, "before.json"), JSON.stringify(before, null, 2));
  const writes = vi.spyOn(fs, "writeFileSync"), mkdirs = vi.spyOn(fs, "mkdirSync"), renames = vi.spyOn(fs, "renameSync");
  let error: unknown;
  try { action(); } catch (caught) { error = caught; }
  const mutations = { writes: writes.mock.calls.length, mkdirs: mkdirs.mock.calls.length, renames: renames.mock.calls.length };
  vi.restoreAllMocks(); const after = diskImage(f.root);
  fs.writeFileSync(path.join(f.evidence, "after.json"), JSON.stringify(after, null, 2));
  fs.writeFileSync(path.join(f.evidence, "result.json"), JSON.stringify({ error: String(error), mutations }, null, 2));
  expect(after).toEqual(before); expect(mutations).toEqual({ writes: 0, mkdirs: 0, renames: 0 });
  expect(error).toBeInstanceOf(Error); expect(String(error)).toMatch(reason);
}

describe("main public chapter generation save", { timeout: 120_000 }, () => {
  it("constructs a full formal synthetic fixture before testing the public save boundary", async () => {
    const f = fixture(); const response = await f.ordinaryRead(); const input = f.request(response); const submitted = JSON.parse(input.value).state as State;
    expect(response.kind).toBe("project-shards"); expect(response.sourceToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(domains.every((domain) => Object.hasOwn(submitted, domain))).toBe(true);
    expect(f.fresh.plan.sourceScript).toEqual(f.fresh.shot.sourceScript);
    expect(f.fresh.shot.assetBindings).toEqual([{ assetId: "scene-stable", name: "Synthetic courtyard", kind: "scene", slot: 1 }]);
    expect(f.fresh.track.storyboardIds).toEqual([f.fresh.shot.id]);
    expect(f.fresh.shot.shotSemantics).toMatchObject({ personFree: true, visibleCharacters: [], sceneViewpointId: "view-stable" });
    expect(f.fresh.shot.speechMode).toBe("none");
    expect(f.fresh.shot).not.toHaveProperty("audioRef");
    for (const field of ["speaker", "speakerId", "ttsSpokenText", "voiceStyle", "requiresFixedVoice"] as const) expect(f.fresh.shot[field]).toBeUndefined();
    expect(rows(f.catalogs.scenes.state, "scenes")[0]).toMatchObject({ projectId: f.projectId, id: "scene-stable",
      viewpoints: [{ id: "view-stable", name: "Gate axis", nameEn: "gate axis", shotIds: [], keyProps: [], gridIndex: 0 }] });
    expect(rows(f.fullState(), "agentWorkData")).toHaveLength(3);
  });

  it("publishes a fresh formal generation, retires old products and keeps every retained record", async () => {
    const f = fixture(); const response = await f.read(); const input = f.request(response);
    const original = diskImage(f.root); const oldNames = JSON.parse(fs.readFileSync(f.manifestPath, "utf8")).shards as string[];
    const receipt = await f.service.save(input, f.owner);
    expect(receipt).toMatchObject({ status: "published", durable: false, reason: null });
    expect(receipt.fingerprint).toMatch(/^[a-f0-9]{64}$/); expect(await f.service.query(query(input), f.owner)).toEqual(receipt);
    const after = f.fullState();
    for (const [domain, oldId, fresh] of [["agentWorkData", "work-old", f.fresh.work], ["storyboards", "shot-old", f.fresh.shot],
      ["productionTracks", "track-old", f.fresh.track]] as const) {
      expect(rows(after, domain).filter((entry) => entry.id !== fresh.id)).toEqual(rows(f.state, domain).filter((entry) => entry.id !== oldId));
      expect(rows(after, domain).filter((entry) => entry.id === fresh.id)).toEqual([fresh]);
    }
    expect(rows(after, "scriptPlans")).toEqual([f.fresh.plan]);
    for (const domain of emptyDomains) expect(after[domain], domain).toEqual([]);
    for (const domain of retainedDomains) expect(after[domain], domain).toEqual(f.state[domain]);
    expect(after.novelChapters).toEqual(f.state.novelChapters); expect(after.keepUnknownScalar).toBe("preserved");
    expect(Object.hasOwn(after, "__proto__")).toBe(true); expect(after.__proto__).toBe("own-data-value");
    expect(JSON.parse(fs.readFileSync(f.manifestPath, "utf8")).keepManifest).toEqual({ exact: "preserve" });
    for (const name of oldNames) expect(fs.readFileSync(path.join(f.shardRoot, name)).toString("base64")).toBe(original[`store/studio-workflow/${name}`]);
    expect(fs.readFileSync(path.join(f.root, "unregistered.bin"), "utf8")).toBe("unregistered bytes must survive");
  });

  it("moves the shards a published generation superseded into backups/store/shard-trash/ when recycling is wired in", async () => {
    const recycle = vi.fn(recycleSupersededStudioWorkflowShards);
    const f = fixture(undefined, { recycle }); const response = await f.read(); const input = f.request(response);
    const original = diskImage(f.root); const oldNames = JSON.parse(fs.readFileSync(f.manifestPath, "utf8")).shards as string[];
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    expect(recycle).toHaveBeenCalledTimes(1);
    const registered = JSON.parse(fs.readFileSync(f.manifestPath, "utf8")).shards as string[];
    const superseded = oldNames.filter((name) => !registered.includes(name));
    expect(superseded.length, "this generation replaces the target chapter's old products").toBeGreaterThan(0);
    expect([...recycle.mock.calls[0]![0].names].sort()).toEqual([...superseded].sort());
    const trash = path.join(f.root, "backups", "store", "shard-trash");
    expect(fs.readdirSync(trash)).toHaveLength(1);
    for (const name of superseded) {
      expect(fs.existsSync(path.join(f.shardRoot, name)), name).toBe(false);
      expect(fs.readFileSync(path.join(trash, fs.readdirSync(trash)[0]!, name)).toString("base64"), name).toBe(original[`store/studio-workflow/${name}`]);
    }
    for (const name of registered) expect(fs.existsSync(path.join(f.shardRoot, name)), name).toBe(true);
    expect(fs.readFileSync(path.join(f.root, "unregistered.bin"), "utf8")).toBe("unregistered bytes must survive");
  });

  it.each([
    ["work", "agentWorkData", "reviewTarget", { entryId: "work-old", updatedAt: 200 }],
    ["shot", "storyboards", "sourceScript", { entryId: "work-old", updatedAt: 200 }],
    ["track", "productionTracks", "storyboardIds", ["shot-old"]],
  ] as const)("rejects retained %s inbound edges into the retired generation", async (_name, domain, field, value) => {
    const f = fixture((state) => { rows(state, domain)[0][field] = structuredClone(value); });
    await refused(f, f.request(await f.read()), `$.${domain}[0].${field}`);
  });

  it.each([null, 7])("rejects retained assetBindings.assetId=%s at its native string leaf without publication", async (assetId) => {
    const f = fixture((state) => {
      const bindings = rows(state, "storyboards")[0].assetBindings as State[]; bindings[0].assetId = assetId;
    });
    await refused(f, f.request(await f.read()), "$.storyboards[0].assetBindings[0].assetId");
  });

  it.each(["work", "shot", "track"] as const)("rejects reused %s identity from the complete preimage", async (kind) => {
    const f = fixture(); const input = f.request(await f.read());
    const field = { work: "agentWorkData", shot: "storyboards", track: "productionTracks" }[kind];
    edit(input, (state) => {
      rows(state, field)[0].id = `${kind}-old`;
      if (kind === "work") {
        for (const domain of ["scriptPlans", "storyboards"]) rows(state, domain)[0].sourceScript = { entryId: "work-old", updatedAt: f.fresh.work.updatedAt };
      } else if (kind === "shot") rows(state, "productionTracks")[0].storyboardIds = ["shot-old"];
      else rows(state, "storyboards")[0].trackId = "track-old";
    });
    await refused(f, input, `$.${field}[0].id`);
  });

  it.each(["mediaRef", "audioRef", "keyframes"])("rejects new shots carrying old %s products", async (field) => {
    const f = fixture(); const input = f.request(await f.read());
    edit(input, (state) => { rows(state, "storyboards")[0][field] = field === "keyframes" ? [] : { kind: "image", path: "old.png" }; });
    await refused(f, input, `$.storyboards[0].${field}`);
  });

  it("publishes two formal shots sharing one exact fresh track", async () => {
    const f = fixture(undefined, { shotCount: 2 }); const input = f.request(await f.read());
    expect(f.fresh.shots.map((shot) => shot.index)).toEqual([1, 2]);
    expect(f.fresh.track.storyboardIds).toEqual(["shot-new", "shot-new-2"]);
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    expect(rows(f.fullState(), "storyboards").filter((shot) => shot.episodeId === target)).toEqual(f.fresh.shots);
    expect(rows(f.fullState(), "productionTracks").filter((track) => track.episodeId === target)).toEqual([f.fresh.track]);
  });

  it.each(["track-missing", "track-old"])("rejects second-shot %s even when the first shot supplies the shared trackKey's fresh track", async (trackId) => {
    const f = fixture(undefined, { shotCount: 2 }); const input = f.request(await f.read());
    edit(input, (state) => { rows(state, "storyboards")[1].trackId = trackId; });
    const submitted = JSON.parse(input.value).state as State;
    expect(rows(submitted, "storyboards")[0].trackId).toBe("track-new");
    expect(rows(submitted, "storyboards").map((shot) => shot.trackKey)).toEqual(["same-track-key", "same-track-key"]);
    expect(rows(submitted, "productionTracks")).toEqual([f.fresh.track]);
    // The grouping constructor only consumes the first member's trackId.
    const regrouped = structuredClone(f.fresh.shots); regrouped[1].trackId = trackId;
    expect(regrouped).toEqual(rows(submitted, "storyboards"));
    expect(groupStoryboardsIntoTracks(regrouped)).toEqual([f.fresh.track]);
    await refused(f, input, "$.storyboards[1].trackId");
  });

  it("rejects inherited selected/candidate products even when the new track reuses a stable trackKey", async () => {
    const f = fixture(); const input = f.request(await f.read());
    edit(input, (state) => { rows(state, "productionTracks")[0].candidateVideoIds = ["video-old"]; rows(state, "productionTracks")[0].selectedVideoId = "video-old"; });
    await refused(f, input, /\$\.productionTracks\[0\]\.(candidateVideoIds|selectedVideoId)/);
  });

  it("rejects nonempty agentRuns at the actual unresolved record path", async () => {
    const f = fixture((state) => { state.agentRuns = [{ id: "run-unknown-owner", key: "scriptDraft", phase: "script", status: "success", inputSummary: "prose", startedAt: 100 }]; });
    await refused(f, f.request(await f.read()), "$.agentRuns[0]");
  });

  it("rejects unproven retained workflow result media rather than dropping its unknown edge", async () => {
    const f = fixture((state) => { rows(state, "imageWorkflows").push({ id: "workflow-retained", name: "shared", target: { kind: "free" },
      nodes: [{ id: "generated-node", type: "generated", resultMediaId: "unproven-media" }], edges: [], createdAt: 100, updatedAt: 100 }); });
    await refused(f, f.request(await f.read()), /\$\.imageWorkflows\[1\]\.nodes\[0\]/);
  });

  it("rejects retained media task run references with a precise unsupported field", async () => {
    const f = fixture((state) => { rows(state, "mediaTasks").push({ id: "task-other", episodeId: other, kind: "storyboardImage", targetId: "shot-other",
      status: "success", runId: "unproven-run", createdAt: 100, updatedAt: 100 }); });
    await refused(f, f.request(await f.read()), "$.mediaTasks[1].runId");
  });

  it.each(["queued", "running"])("blocks %s media activity before any journal or directory creation", async (status) => {
    const f = fixture((state) => { rows(state, "mediaTasks")[0].status = status; });
    await refused(f, f.request(await f.read()), "$.mediaTasks[0].status");
  });

  it("rejects unknown submitted executable structure at its own field", async () => {
    const f = fixture(); const input = f.request(await f.read());
    edit(input, (state) => { rows(state, "storyboards")[0].unknownBinding = { storyboardId: "shot-old" }; });
    await refused(f, input, "$.storyboards[0].unknownBinding");
  });

  it("rejects a structured executable edge hidden in sourceEvidence's string leaf", async () => {
    const f = fixture(); const input = f.request(await f.read());
    edit(input, (state) => { (rows(state, "storyboards")[0].sourceEvidence as State).sourcePath = {
      reviewTarget: { entryId: "work-old", updatedAt: 200 } }; });
    await refused(f, input, "$.storyboards[0].sourceEvidence.sourcePath");
  });

  it("retains literal retired IDs in valid sourceEvidence prose strings", async () => {
    const f = fixture(); const input = f.request(await f.read());
    edit(input, (state) => { Object.assign(rows(state, "storyboards")[0].sourceEvidence as State, {
      sourcePath: "Literal work-old shot-old track-old is opaque source text.",
      sourceTable: "work-old", promptHash: "shot-old", note: "track-old" }); });
    expect((await f.service.save(input, f.owner)).status).toBe("published");
    expect(rows(f.fullState(), "storyboards").find((shot) => shot.id === "shot-new")?.sourceEvidence)
      .toEqual(rows(JSON.parse(input.value).state as State, "storyboards")[0].sourceEvidence);
  });

  it("requires explicit empty dispositions rather than silently retaining an omitted domain", async () => {
    const f = fixture(); const input = f.request(await f.read());
    const body = JSON.parse(input.value) as { state: State };
    body.state = Object.fromEntries(Object.entries(body.state).filter(([key]) => key !== "sceneSegments")); input.value = JSON.stringify(body);
    await refused(f, input, "$.sceneSegments");
  });

  it("rejects a source conflict while keeping the full changed filesystem image intact", async () => {
    const f = fixture(); const old = await f.read();
    f.write("novel/chapters/chapter-002.md", "# changed\n\nchanged canonical source\n");
    await refused(f, f.request(old), /source changed|fresh read/i, "conflict");
  });

  it("admits generation only as the first request from a fresh source", async () => {
    const f = fixture(); const response = await f.read(); const first = f.request(response, "ordinary-first");
    const ordinary: StudioWorkflowWindowSaveRequest = { protocol: first.protocol, projectId: first.projectId, readId: first.readId,
      sourceToken: first.sourceToken, requestId: first.requestId, predecessorRequestId: null, value: response.value! };
    expect((await f.service.save(ordinary, f.owner)).status).toBe("published");
    const input = f.request(response); input.predecessorRequestId = ordinary.requestId;
    refusedSync(f, () => f.service.save(input, f.owner), /first|fresh|generation|predecessor/i);
  });

  it("keeps identical generation requests idempotent and includes the mode in the digest", async () => {
    const f = fixture(); const input = f.request(await f.read(), "one-generation");
    const pending = f.service.save(input, f.owner); expect(f.service.save({ ...input, generation: { ...input.generation } }, f.owner)).toBe(pending);
    const ordinary = Object.fromEntries(Object.entries(input).filter(([key]) => key !== "generation")) as unknown as StudioWorkflowWindowSaveRequest;
    expect(() => f.service.save(ordinary, f.owner)).toThrow(/rebound/);
    expect(() => f.service.save({ ...input, generation: { protocol: 1, chapterId: other } }, f.owner)).toThrow(/rebound/);
    expect((await pending).status).toBe("published");
  });

  it("deeply captures generation and value before the first await", async () => {
    const f = fixture(); const input = f.request(await f.read()); const fixedValue = input.value;
    const pending = f.service.save(input, f.owner);
    input.generation.chapterId = other; input.value = "corrupt after submission";
    expect((await pending).status).toBe("published");
    expect(rows(f.fullState(), "storyboards")).toContainEqual(JSON.parse(fixedValue).state.storyboards[0]);
  });

  it("closes a successful generation source while preserving its receipt and identical retry", async () => {
    const f = fixture(); const response = await f.read(); const input = f.request(response); const pending = f.service.save(input, f.owner);
    const receipt = await pending; expect(receipt.status).toBe("published");
    const after = diskImage(f.root); expect(f.service.save({ ...input }, f.owner)).toBe(pending);
    expect(await f.service.query(query(input), f.owner)).toEqual(receipt);
    const next = f.request(response); next.predecessorRequestId = input.requestId;
    refusedSync(f, () => f.service.save(next, f.owner), /closed|fresh|predecessor/i); expect(diskImage(f.root)).toEqual(after);
    expect((await f.read()).sourceToken).not.toBe(response.sourceToken);
  });

  it("preserves ordinary save compatibility including empty-domain retention", async () => {
    const f = fixture(); const response = await f.ordinaryRead(); const body = JSON.parse(response.value!) as { state: State };
    body.state.storyboards = [];
    const receipt = await f.service.save({ protocol: 1, projectId: f.projectId, readId: response.readId, sourceToken: response.sourceToken!,
      requestId: "ordinary-empty", predecessorRequestId: null, value: JSON.stringify(body) }, f.owner);
    expect(receipt).toMatchObject({ status: "published", durable: false });
    expect(f.fullState().storyboards).toEqual(f.state.storyboards); expect(f.fullState().videoCandidates).toEqual(f.state.videoCandidates);
  });

  it("keeps ordinary reads and saves independent of absent entity catalogs", async () => {
    const f = fixture(undefined, { catalogs: false }); const before = diskImage(f.root);
    const opens = vi.spyOn(fs, "openSync"); const response = await f.ordinaryRead();
    const catalogFiles = ["characters", "scenes", "props"].map((name) => path.join(f.root, `store/${name}.json`));
    expect(opens.mock.calls.filter(([file]) => catalogFiles.includes(String(file)))).toEqual([]);
    vi.restoreAllMocks(); expect(diskImage(f.root)).toEqual(before);
    expect((await f.service.save({ protocol: 1, projectId: f.projectId, readId: response.readId, sourceToken: response.sourceToken!,
      requestId: "ordinary-no-catalogs", predecessorRequestId: null, value: response.value! }, f.owner)).status).toBe("published");
  });

  it("requires a dedicated generation read capability", async () => {
    const f = fixture(); const input = f.request(await f.ordinaryRead());
    refusedSync(f, () => f.service.save(input, f.owner), /generation|dedicated|fresh/i);
  });

  it("preserves reversed raw chapterIndex including a lightweight-only chapter and unknown scalar fields", async () => {
    const f = fixture(undefined, { raw: true });
    const beforeManifestRaw = fs.readFileSync(f.manifestPath, "utf8");
    const beforeManifest = JSON.parse(beforeManifestRaw) as { shards: string[] };
    const response = await f.read();
    expect(JSON.parse(response.value!).state.novelChapters.map((entry: { id: string }) => entry.id)).toEqual([other, target, "chapter-index-only"]);
    expect((await f.service.save(f.request(response), f.owner)).status).toBe("published");
    const raw = fs.readFileSync(f.manifestPath, "utf8");
    expect(raw).toContain(`"chapterIndex":${f.chapterIndexRaw}`);
    expect(raw).toContain(f.rawMarker); expect(raw.endsWith("\r\n")).toBe(true);
    const manifest = JSON.parse(raw) as { shards: string[]; chapterIndex: Array<{ id: string }> };
    expect(raw).toBe(beforeManifestRaw.replace(JSON.stringify(beforeManifest.shards), JSON.stringify(manifest.shards)));
    expect(manifest.chapterIndex.map((entry) => entry.id)).toEqual(["chapter-index-only", target, other]);
    const raws = manifest.shards.map((name) => fs.readFileSync(path.join(f.shardRoot, name), "utf8"));
    expect(f.retainedRawTokens).toHaveLength(1);
    for (const token of f.retainedRawTokens) {
      const owners = raws.filter((shard) => shard.includes(token));
      expect(owners).toHaveLength(1); expect(owners[0]).toContain("\r\n");
      expect(owners[0].startsWith(`{${f.rawBefore}"state":`)).toBe(true);
      expect(owners[0].endsWith(`,"version":10,${f.rawMarker}\r\n}`)).toBe(true);
    }
    expect(f.retainedRowTokens.map(({ id }) => id)).toEqual(expect.arrayContaining([other, target, "work-other", "work-shared", "shot-other", "track-other"]));
    for (const token of f.retainedRowTokens) {
      expect(raws.filter((shard) => shard.includes(token.raw)), `${token.domain}:${token.id}`).toHaveLength(1);
      expect(raws.reduce((total, shard) => total + shard.split(token.raw).length - 1, 0), `${token.domain}:${token.id}`).toBe(1);
    }
    const mixed = raws.find((shard) => shard.includes(f.rawMarker))!;
    expect(JSON.parse(mixed).state.agentWorkData.map((entry: { id: string }) => entry.id)).toEqual(["work-other", "work-new", "work-shared"]);
    expect(f.unchangedRawShards.length).toBeGreaterThan(0);
    for (const shard of f.unchangedRawShards) {
      expect(manifest.shards, shard.name).toContain(shard.name);
      expect(fs.readFileSync(path.join(f.shardRoot, shard.name), "utf8")).toBe(shard.raw);
    }
    expect(rows(f.fullState(), "novelChapters").some((entry) => entry.id === "chapter-index-only")).toBe(false);
  });

  it.each(["characters", "scenes", "props"])("rejects %s catalog byte drift after generation read with zero writes", async (name) => {
    const f = fixture(); const input = f.request(await f.read());
    f.write(`store/${name}.json`, `${JSON.stringify(f.catalogs[name])}\n`);
    await refused(f, input, /catalog|source changed|fresh read/i, "conflict");
  });

  it("labels catalog drift after a generation read as generation-changed", async () => {
    const f = fixture(); const input = f.request(await f.read());
    f.write("store/scenes.json", `${JSON.stringify(f.catalogs.scenes)}\n`);
    expect(await f.service.save(input, f.owner)).toMatchObject({ status: "conflict", cause: "generation-changed" });
  });

  it("rejects same-byte catalog physical replacement after generation read", async () => {
    const f = fixture(); const input = f.request(await f.read());
    const file = path.join(f.root, "store/scenes.json"), raw = fs.readFileSync(file, "utf8");
    fs.renameSync(file, path.join(f.root, "preserved-scenes.json")); f.write("store/scenes.json", raw);
    await refused(f, input, /catalog|source changed|fresh read/i, "conflict");
  });

  it.each(["missing", "other"])("does not infer scene project ownership when projectId is %s", async (mode) => {
    const f = fixture(); const scene = rows(f.catalogs.scenes.state, "scenes")[0];
    if (mode === "missing") {
      f.catalogs.scenes.state.scenes = [Object.fromEntries(Object.entries(scene).filter(([key]) => key !== "projectId"))];
    } else scene.projectId = "other-project";
    f.persistCatalog("scenes");
    await refused(f, f.request(await f.read()), /scene-stable|assetBindings|sceneIntents/);
  });

  it("rejects a viewpoint absent from the explicitly owned scene", async () => {
    const f = fixture(); const input = f.request(await f.read());
    edit(input, (state) => { const shot = rows(state, "storyboards")[0];
      shot.shotSemantics = { ...(shot.shotSemantics as Record<string, unknown>), sceneViewpointId: "view-unknown" }; });
    await refused(f, input, "$.storyboards[0].shotSemantics.sceneViewpointId");
  });

  it("rejects duplicate owned scene IDs during dedicated read at their catalog path", async () => {
    const f = fixture(); const scenes = rows(f.catalogs.scenes.state, "scenes"); scenes.push(structuredClone(scenes[0]));
    f.persistCatalog("scenes"); await refusedRead(f, /scenes.*\[1\].*id|duplicate.*scene/i);
  });

  it("rejects duplicate decoded JSON keys rather than merging away raw ownership", async () => {
    const f = fixture(); const response = await f.read();
    const manifest = JSON.parse(fs.readFileSync(f.manifestPath, "utf8")) as { shards: string[] };
    const shardName = manifest.shards.find((name) => JSON.parse(fs.readFileSync(path.join(f.shardRoot, name), "utf8")).state.agentWorkData?.some((entry: { id: string }) => entry.id === "work-old"))!;
    const raw = fs.readFileSync(path.join(f.shardRoot, shardName), "utf8");
    f.write(`store/studio-workflow/${shardName}`, raw.replace('"work-old"', '"work-old","\\u0069d":"work-old"'));
    await refused(f, f.request(response), /source changed|fresh read/i, "conflict");
    const next = await f.read(); await refused(f, f.request(next), /duplicate|agentWorkData.*id/i);
  });

  it("captures the read protocol synchronously before awaiting the project gate", async () => {
    const f = fixture(); const request: GenerationRead = { projectId: f.projectId, readId: "captured-read", generation: { protocol: 1 } };
    const pending = f.service.read(request, f.owner);
    (request.generation as { protocol: number }).protocol = 2; request.projectId = "mutated-project";
    const response = await pending; expect(response.projectId).toBe(f.projectId);
    expect((await f.service.save(f.request(response), f.owner)).status).toBe("published");
  });

  it("conflicts an already queued ordinary successor after generation closes its source", async () => {
    const f = fixture(); const response = await f.read(); const input = f.request(response);
    const generation = f.service.save(input, f.owner);
    const successor = f.service.save({ protocol: 1, projectId: f.projectId, readId: response.readId, sourceToken: response.sourceToken!,
      requestId: "queued-ordinary", predecessorRequestId: input.requestId, value: response.value! }, f.owner);
    expect((await generation).status).toBe("published"); const after = diskImage(f.root);
    expect((await successor).status).toBe("conflict"); expect(diskImage(f.root)).toEqual(after);
  });
});
