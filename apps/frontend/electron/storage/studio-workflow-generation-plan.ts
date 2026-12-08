import crypto from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { mergeStudioWorkflowShards, parseStudioWorkflowShardManifest, STUDIO_WORKFLOW_SHARD_LIMIT_BYTES } from "../../lib/storage/studio-workflow-shards";
import { parseNovelChapterMirror } from "../../lib/studio/novel";
import { buildChapterGenerationScriptPlan } from "../../lib/studio/chapter-generation-script-plan";
import { buildChapterGenerationStoryboards } from "../../lib/studio/chapter-generation-storyboards";
import { groupStoryboardsIntoTracks } from "../../lib/studio/production";
import type { AgentWorkData, StoryboardItem } from "../../types/studio";
import type { ScriptPlan } from "../../types/studio-production-script-structure";
import type { StoryboardAssetBinding } from "../../types/studio-storyboard-types";
import { parseShotSemantics, type StoryboardTableRow } from "../../lib/studio/storyboard-table";
import type { StudioWorkflowWindowCapture } from "./studio-workflow-read-window";
import { readStudioWorkflowWindowShardText } from "./studio-workflow-store-snapshot";
import type { GenerationCatalog } from "./studio-workflow-generation-catalog";

type RecordValue = Record<string, unknown>;
interface JsonToken { start: number; end: number; value: unknown; properties?: Map<string, JsonToken>; items?: JsonToken[] }
function fail(at: string, reason: string): never { throw new Error(`${at}: ${reason}`); }
/** Lossless spans and duplicate decoded-key rejection precede every merge. */
export function parseGenerationJson(raw: string, at = "$"): JsonToken {
  let offset = 0;
  const space = () => { while (/[\x20\t\r\n]/.test(raw[offset] ?? "!") && offset < raw.length) offset += 1; };
  const string = (): string => {
    const start = offset++;
    while (offset < raw.length) {
      const char = raw[offset++];
      if (char === "\\") offset += 1;
      else if (char === '"') return JSON.parse(raw.slice(start, offset)) as string;
    }
    return fail(at, "unterminated JSON string");
  };
  const value = (location: string): JsonToken => {
    space(); const start = offset;
    if (raw[offset] === "{") {
      offset += 1; space(); const properties = new Map<string, JsonToken>();
      const object: RecordValue = Object.create(null) as RecordValue;
      if (raw[offset] !== "}") while (true) {
        space(); if (raw[offset] !== '"') fail(location, "invalid JSON object key");
        const key = string();
        if (properties.has(key)) fail(`${location}.${key}`, "duplicate JSON key");
        space(); if (raw[offset++] !== ":") fail(location, "invalid JSON separator");
        const child = value(`${location}.${key}`); properties.set(key, child);
        Object.defineProperty(object, key, { value: child.value, enumerable: true, configurable: true, writable: true });
        space(); if (raw[offset] === "}") break;
        if (raw[offset++] !== ",") fail(location, "invalid JSON object separator");
      }
      offset += 1; return { start, end: offset, value: object, properties };
    }
    if (raw[offset] === "[") {
      offset += 1; space(); const items: JsonToken[] = [];
      if (raw[offset] !== "]") while (true) {
        items.push(value(`${location}[${items.length}]`)); space();
        if (raw[offset] === "]") break;
        if (raw[offset++] !== ",") fail(location, "invalid JSON array separator");
      }
      offset += 1; return { start, end: offset, value: items.map((item) => item.value), items };
    }
    if (raw[offset] === '"') { const parsed = string(); return { start, end: offset, value: parsed }; }
    while (offset < raw.length && !/[\s,}\]]/.test(raw[offset])) offset += 1;
    if (offset === start) fail(location, "missing JSON value");
    return { start, end: offset, value: JSON.parse(raw.slice(start, offset)) as unknown };
  };
  const parsed = value(at); space(); if (offset !== raw.length) fail(at, "trailing JSON data");
  return parsed;
}
function object(value: unknown, at: string): RecordValue {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail(at, "expected object");
  return value as RecordValue;
}
function list(value: unknown, at: string): unknown[] { if (!Array.isArray(value)) return fail(at, "expected explicit array"); return value; }
function text(value: unknown, at: string): string { if (typeof value !== "string" || !value.trim() || value.includes("\0")) return fail(at, "expected nonblank text"); return value; }
function number(value: unknown, at: string, positive = false): number {
  if (typeof value !== "number" || !Number.isFinite(value) || (positive && value <= 0)) return fail(at, "invalid finite number"); return value;
}
function stamp(value: unknown, at: string): number { const n = number(value, at, true); if (!Number.isSafeInteger(n)) fail(at, "expected positive integer"); return n; }
function strings(value: unknown, at: string): string[] { return list(value, at).map((v, i) => text(v, `${at}[${i}]`)); }
function fields(row: RecordValue, at: string, known: readonly string[], extensionScalars = false, structured: readonly string[] = []): void {
  for (const [key, value] of Object.entries(row)) {
    if (known.includes(key) && value !== null && typeof value === "object" && !structured.includes(key)) fail(`${at}.${key}`, "expected a scalar leaf, not an executable structure");
  }
  for (const key of ["sourceRunId", "runId", "checkpointRef", "outputRefs", "retryOf"]) {
    if (Object.hasOwn(row, key) && !known.includes(key)) fail(`${at}.${key}`, "unsupported executable reference");
  }
  for (const [key, value] of Object.entries(row)) if (!known.includes(key) &&
    !(extensionScalars && (value === null || ["string", "number", "boolean"].includes(typeof value)))) fail(`${at}.${key}`, "unsupported field or executable structure");
}
function textLeaves(row: RecordValue, at: string, keys: readonly string[]): void {
  for (const key of keys) if (Object.hasOwn(row, key) && typeof row[key] !== "string") fail(`${at}.${key}`, "expected string leaf");
}
const equal = (a: unknown, b: unknown) => isDeepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
const arrays = ["materials", "novelChapters", "agentWorkData", "entityExtractions", "scriptPlans", "episodeOutlines", "continuityAssetVersions", "storyboards", "productionTracks", "videoCandidates", "sceneSegments", "imageWorkflows", "agentRuns", "mediaTasks", "eventGraph", "projectMemoryRecords"] as const;
const scalars = ["activeChapterId", "chapterSwitchLoading", "sourceBible", "seriesBible", "workflowConfig"] as const;
const replacing = ["agentWorkData", "entityExtractions", "scriptPlans", "episodeOutlines", "storyboards", "productionTracks", "videoCandidates", "sceneSegments", "imageWorkflows", "agentRuns", "mediaTasks", "eventGraph", "projectMemoryRecords"] as const;
const emptyNew = ["videoCandidates", "sceneSegments", "imageWorkflows", "agentRuns", "mediaTasks"] as const;
interface Row { value: RecordValue; at: string; token: JsonToken; raw: string; shard: number; domain: string }
interface Decoded { state: RecordValue; rows: Map<string, Row[]>; shards: { raw: string; name: string; root: JsonToken; state: JsonToken }[]; present: Set<string> }
function decode(capture: StudioWorkflowWindowCapture): Decoded {
  const snapshot = capture.snapshot;
  if (!snapshot) return fail("$", "generation requires a complete SHARDED source");
  const rows = new Map<string, Row[]>(); const present = new Set<string>(); const seenScalars = new Set<string>();
  const shapes = new Map<string, boolean>();
  const shards = snapshot.shards.map((file, shard) => {
    // 读窗口的捕获不再带登记片的全文:每片按摘要从盘上重读一遍(sha256 与字节数对不上就抛),解析、条目、合并都用这一份。
    const raw = readStudioWorkflowWindowShardText(snapshot, file);
    const root = parseGenerationJson(raw, file.name);
    const envelope = object(root.value, file.name);
    const state = root.properties?.get("state"); object(state?.value, `${file.name}.state`);
    if (!state?.properties || envelope.version !== snapshot.version) fail(file.name, "invalid envelope/version");
    for (const [domain, token] of state.properties) {
      present.add(domain); const isArray = Array.isArray(token.value);
      if (shapes.has(domain) && shapes.get(domain) !== isArray) fail(`$.${domain}`, "mixed domain shapes across shards");
      shapes.set(domain, isArray);
      if ((arrays as readonly string[]).includes(domain) && !isArray) fail(`$.${domain}`, "expected array domain");
      if (!(arrays as readonly string[]).includes(domain) && isArray) fail(`$.${domain}`, "unsupported array domain");
      if (isArray) {
        const entries = rows.get(domain) ?? [];
        for (const item of token.items!) entries.push({ value: object(item.value, `$.${domain}[${entries.length}]`), at: `$.${domain}[${entries.length}]`, token: item, raw, shard, domain });
        rows.set(domain, entries);
      } else {
        if (seenScalars.has(domain)) fail(`$.${domain}`, "duplicate scalar domain across shards");
        seenScalars.add(domain);
        if (!(scalars as readonly string[]).includes(domain) && token.value !== null && typeof token.value === "object") fail(`$.${domain}`, "unsupported structured domain");
      }
    }
    return { raw, name: file.name, root, state };
  });
  const state = mergeStudioWorkflowShards(shards.map((entry) => entry.raw)).state;
  for (const domain of arrays) if (!present.has(domain)) rows.set(domain, []);
  return { state, rows, shards, present };
}
function indexRows(rows: readonly Row[], field = "id"): Map<string, Row> {
  const result = new Map<string, Row>();
  for (const row of rows) { const id = text(row.value[field], `${row.at}.${field}`); if (result.has(id)) fail(`${row.at}.${field}`, "duplicate identity in namespace"); result.set(id, row); }
  return result;
}
function reference(value: unknown, at: string, records: ReadonlyMap<string, Row>, retired: ReadonlySet<string>): Row {
  const id = text(value, at); if (retired.has(id)) fail(at, "references retired generation");
  const row = records.get(id); if (!row) fail(at, "unresolved identity"); return row;
}
function anchor(value: unknown, at: string, work: ReadonlyMap<string, Row>, retired: ReadonlySet<string>, episode?: unknown): void {
  const ref = object(value, at); fields(ref, at, ["entryId", "updatedAt"]);
  const target = reference(ref.entryId, `${at}.entryId`, work, retired);
  if (stamp(ref.updatedAt, `${at}.updatedAt`) !== target.value.updatedAt || (episode !== undefined && target.value.episodeId !== episode)) fail(at, "work timestamp or chapter does not match");
}
const sourceFields = ["sourceId", "revision"];
const workFields = ["id", "key", "episodeId", "data", "createdAt", "updatedAt", "reviewTarget", ...sourceFields];
const planFields = ["id", "episodeId", ...sourceFields, "scriptFingerprint", "sourceScript", "theme", "visualStyle", "narrativeRhythm", "sceneIntents", "soundDirection", "transitions", "derivedAssetPlan"];
const shotFields = ["id", "episodeId", "index", "trackKey", "trackId", ...sourceFields, "sourceScript", "duration", "prompt", "videoDesc", "assetIds", "sceneName", "timeOfDay", "sourceEvidence", "shouldGenerateImage", "state", "emotion", "orientation", "spatialRelation", "associateAssetsNames", "associateAssetsIds", "lines", "speechMode", "speechUtterances", "speechSpeakerFallback", "speaker", "speakerId", "line", "ttsSpokenText", "durationTarget", "voiceStyle", "requiresFixedVoice", "sound", "shotSemantics", "assetBindings"];
const trackFields = ["id", "episodeId", "trackKey", "storyboardIds", "prompt", "duration", "candidateVideoIds", "selectedVideoId", "state", "reason"];
function source(row: RecordValue, at: string, chapter: RecordValue): void {
  if (row.episodeId !== chapter.id || row.sourceId !== chapter.sourceId || row.revision !== chapter.revision) fail(at, "chapter/source/revision mismatch");
}
function asset(catalog: GenerationCatalog, id: unknown, at: string, kind?: string) {
  const key = text(id, at), found = catalog.assets.find((entry) => entry.assetId === key);
  if (!found || (kind && found.kind !== kind)) fail(at, "entity is absent from the authoritative project catalog or has wrong kind");
  return found;
}
function validateNativeGeneration(newRows: Map<string, Row[]>, chapter: RecordValue, catalog: GenerationCatalog): void {
  const works = newRows.get("agentWorkData")!;
  if (works.length !== 1) fail("$.agentWorkData", "requires exactly one fresh scriptDraft");
  const { value: work, at: workAt } = works[0]; fields(work, workAt, workFields.filter((key) => key !== "reviewTarget"));
  source(work, workAt, chapter); text(work.id, `${workAt}.id`); text(work.data, `${workAt}.data`);
  if (work.key !== "scriptDraft" || stamp(work.createdAt, `${workAt}.createdAt`) > stamp(work.updatedAt, `${workAt}.updatedAt`)) fail(workAt, "invalid scriptDraft or timestamps");
  const workIndex = indexRows(works);
  const plans = newRows.get("scriptPlans")!;
  if (plans.length !== 1) fail("$.scriptPlans", "requires one nonempty formal plan");
  const { value: plan, at: planAt } = plans[0]; fields(plan, planAt, planFields, false, ["sourceScript", "sceneIntents", "derivedAssetPlan"]); source(plan, planAt, chapter);
  anchor(plan.sourceScript, `${planAt}.sourceScript`, workIndex, new Set(), chapter.id);
  const intents = list(plan.sceneIntents, `${planAt}.sceneIntents`).map((value, i) => {
    const at = `${planAt}.sceneIntents[${i}]`, intent = object(value, at); fields(intent, at, ["sceneId", "emotion", "shotIntent", "spatial"]);
    const scene = asset(catalog, intent.sceneId, `${at}.sceneId`, "scene");
    return { intent, scene };
  });
  const derived = list(plan.derivedAssetPlan, `${planAt}.derivedAssetPlan`).map((value, i) => {
    const at = `${planAt}.derivedAssetPlan[${i}]`, row = object(value, at); fields(row, at, ["parentAssetId", "state", "reason"]);
    const parent = asset(catalog, row.parentAssetId, `${at}.parentAssetId`);
    return { parentAssetId: parent.assetId, parentAssetName: parent.name, parentAssetKind: parent.kind, state: text(row.state, `${at}.state`), reason: text(row.reason, `${at}.reason`) };
  });
  const rebuilt = buildChapterGenerationScriptPlan({ planId: text(plan.id, `${planAt}.id`), episodeId: text(chapter.id, "$.novelChapters.id"),
    sourceIdentity: { sourceId: text(chapter.sourceId, "$.novelChapters.sourceId"), revision: stamp(chapter.revision, "$.novelChapters.revision") },
    screenplayText: work.data as string, scriptDraft: work as unknown as AgentWorkData,
    fields: { theme: text(plan.theme, `${planAt}.theme`), visualStyle: text(plan.visualStyle, `${planAt}.visualStyle`), narrativeRhythm: text(plan.narrativeRhythm, `${planAt}.narrativeRhythm`),
      sceneIntents: intents.map(({ intent }, index) => ({ ...intent, sceneId: String(index) })) as unknown as ScriptPlan["sceneIntents"], soundDirection: text(plan.soundDirection, `${planAt}.soundDirection`), transitions: text(plan.transitions, `${planAt}.transitions`) },
    sceneBindings: intents.map(({ scene }, index) => ({ sourceSceneId: String(index), assetId: scene.assetId, name: scene.name })),
    assets: catalog.assets.map(({ assetId, name, kind }) => ({ assetId, name, kind })),
    derivedAssets: derived.length ? { mode: "mapped", items: derived } : { mode: "none", reason: "Explicit empty native derivedAssetPlan" } });
  if (!equal(plan, rebuilt)) fail(planAt, "native plan does not match formal constructor/source fingerprint");

  const shots = newRows.get("storyboards")!;
  if (!shots.length) fail("$.storyboards", "requires nonempty formal storyboards");
  const scenes = new Map<number, { index: number; name: string; assetId: string; viewpointIds: readonly string[]; durationSeconds: number }>();
  const shotInputs = shots.map(({ value: shot, at }, index) => {
    fields(shot, at, shotFields, false, ["sourceScript", "assetIds", "sourceEvidence", "associateAssetsNames", "associateAssetsIds", "speechUtterances", "shotSemantics", "assetBindings"]); source(shot, at, chapter); anchor(shot.sourceScript, `${at}.sourceScript`, workIndex, new Set(), chapter.id);
    if (shot.index !== index + 1 || shot.state !== "idle" || shot.shouldGenerateImage !== true) fail(at, "invalid fresh shot order/state");
    text(shot.trackId, `${at}.trackId`); text(shot.trackKey, `${at}.trackKey`);
    const evidence = object(shot.sourceEvidence, `${at}.sourceEvidence`); fields(evidence, `${at}.sourceEvidence`, ["source", "scene", "sourcePath", "sourceTable", "promptHash", "note"], false, ["scene"]);
    text(evidence.source, `${at}.sourceEvidence.source`);
    textLeaves(evidence, `${at}.sourceEvidence`, ["sourcePath", "sourceTable", "promptHash", "note"]);
    const heading = object(evidence.scene, `${at}.sourceEvidence.scene`); fields(heading, `${at}.sourceEvidence.scene`, ["index", "name"]);
    const sceneIndex = stamp(heading.index, `${at}.sourceEvidence.scene.index`);
    const bindings = list(shot.assetBindings, `${at}.assetBindings`).map((v, i) => {
      const bindingPath = `${at}.assetBindings[${i}]`, binding = object(v, bindingPath); fields(binding, bindingPath, ["assetId", "name", "kind", "slot"]);
      const item = asset(catalog, binding.assetId, `${bindingPath}.assetId`);
      if (binding.name !== item.name || binding.kind !== item.kind || binding.slot !== i + 1) fail(bindingPath, "entity binding mismatch");
      return { assetId: item.assetId, name: item.name, kind: item.kind, slot: i + 1 };
    });
    const sceneBindings = bindings.filter((entry) => entry.kind === "scene");
    if (sceneBindings.length !== 1) fail(`${at}.assetBindings`, "requires exactly one scene binding");
    const scene = asset(catalog, sceneBindings[0].assetId, `${at}.assetBindings`, "scene");
    if (shot.sceneName !== scene.name || heading.name !== scene.name || !intents.some((entry) => entry.scene.assetId === scene.assetId)) fail(`${at}.sceneName`, "scene does not match plan and heading");
    const semantics = object(shot.shotSemantics, `${at}.shotSemantics`);
    fields(semantics, `${at}.shotSemantics`, ["sceneViewpointId", "personFree", "visibleCharacters", "visibleProps", "actionIn", "actionOut", "transitionToNext", "shotSize", "cameraMove"], false, ["visibleCharacters", "visibleProps", "transitionToNext"]);
    if (!scene.viewpointIds.includes(text(semantics.sceneViewpointId, `${at}.shotSemantics.sceneViewpointId`))) fail(`${at}.shotSemantics.sceneViewpointId`, "viewpoint is absent from authoritative scene");
    list(semantics.visibleCharacters, `${at}.shotSemantics.visibleCharacters`).forEach((v, i) => fields(object(v, `${at}.shotSemantics.visibleCharacters[${i}]`), `${at}.shotSemantics.visibleCharacters[${i}]`, ["name", "position", "orientation", "actionIn", "actionOut"]));
    list(semantics.visibleProps, `${at}.shotSemantics.visibleProps`).forEach((v, i) => fields(object(v, `${at}.shotSemantics.visibleProps[${i}]`), `${at}.shotSemantics.visibleProps[${i}]`, ["name", "position", "state"]));
    if (semantics.transitionToNext !== undefined) fields(object(semantics.transitionToNext, `${at}.shotSemantics.transitionToNext`), `${at}.shotSemantics.transitionToNext`, ["styleWord", "moodWord"]);
    const duration = number(shot.duration, `${at}.duration`, true);
    const previous = scenes.get(sceneIndex);
    if (previous && previous.assetId !== scene.assetId) fail(`${at}.sourceEvidence.scene`, "scene occurrence has conflicting identity");
    scenes.set(sceneIndex, { index: sceneIndex, name: scene.name, assetId: scene.assetId, viewpointIds: scene.viewpointIds, durationSeconds: (previous?.durationSeconds ?? 0) + duration });
    // These are the native constructor's explicit source columns, not media products.
    const row = { index: index + 1, sceneIndex, scene: scene.name, description: shot.prompt, duration, action: shot.videoDesc,
      shotSize: semantics.shotSize, cameraMove: semantics.cameraMove, timeOfDay: shot.timeOfDay, emotion: shot.emotion,
      orientation: shot.orientation, spatialRelation: shot.spatialRelation, lines: shot.lines, speechMode: shot.speechMode,
      sound: shot.sound, associateAssetsIds: shot.assetIds, associateAssetsNames: shot.associateAssetsNames,
      sourceEvidence: evidence, shotSemantics: semantics };
    for (const key of ["prompt", "videoDesc", "lines", "emotion", "orientation", "spatialRelation", "sound"]) {
      if (typeof shot[key] !== "string") fail(`${at}.${key}`, "expected native text column");
    }
    return { row: row as unknown as StoryboardTableRow, assetBindings: bindings as StoryboardAssetBinding[] };
  });
  const generated = buildChapterGenerationStoryboards({ episodeId: chapter.id as string, sourceIdentity: { sourceId: chapter.sourceId as string, revision: chapter.revision as number },
    screenplayText: work.data as string, scriptDraft: work as unknown as AgentWorkData, expectedShotCount: shots.length,
    assets: catalog.assets.map(({ assetId, name, kind }) => ({ assetId, name, kind })), scenes: [...scenes.values()],
    characters: catalog.assets.filter((entry) => entry.kind === "character").map((entry) => ({ characterId: entry.assetId, name: entry.name, aliases: [] })), shots: shotInputs });
  generated.forEach((shot, i) => {
    const submitted = shots[i].value;
    const expected = { ...shot, id: submitted.id, trackId: submitted.trackId, trackKey: submitted.trackKey };
    if (!equal(submitted, expected)) fail(shots[i].at, "native storyboard does not match formal constructor");
  });
  const tracks = newRows.get("productionTracks")!;
  for (const { value: track, at } of tracks) {
    fields(track, at, trackFields.filter((field) => !["selectedVideoId", "reason"].includes(field)), false, ["storyboardIds", "candidateVideoIds"]);
    if (list(track.candidateVideoIds, `${at}.candidateVideoIds`).length) fail(`${at}.candidateVideoIds`, "new generation cannot inherit products");
  }
  const freshTracks = indexRows(tracks);
  const freshShots = indexRows(shots);
  for (const shot of shots) {
    const track = reference(shot.value.trackId, `${shot.at}.trackId`, freshTracks, new Set());
    if (track.value.episodeId !== chapter.id || track.value.trackKey !== shot.value.trackKey ||
        !strings(track.value.storyboardIds, `${track.at}.storyboardIds`).includes(shot.value.id as string)) fail(`${shot.at}.trackId`, "new shot is not a member of its exact fresh track");
  }
  for (const track of tracks) {
    const members = strings(track.value.storyboardIds, `${track.at}.storyboardIds`);
    if (new Set(members).size !== members.length) fail(`${track.at}.storyboardIds`, "duplicate fresh track membership");
    members.forEach((id, index) => {
      const shot = reference(id, `${track.at}.storyboardIds[${index}]`, freshShots, new Set());
      if (shot.value.trackId !== track.value.id || shot.value.episodeId !== track.value.episodeId || shot.value.trackKey !== track.value.trackKey) fail(`${track.at}.storyboardIds[${index}]`, "new track and shot identities disagree");
    });
  }
  const rebuiltTracks = groupStoryboardsIntoTracks(shots.map((row) => row.value) as unknown as StoryboardItem[]);
  if (!equal(tracks.map((row) => row.value), rebuiltTracks)) fail("$.productionTracks", "fresh track membership/order/duration does not match new shots");
}
interface Closure {
  indexes: Map<string, Map<string, Row>>;
  retired: Map<string, Set<string>>;
  catalog: GenerationCatalog;
  projectId: string;
}
function ref(context: Closure, domain: string, value: unknown, at: string): Row {
  return reference(value, at, context.indexes.get(domain)!, context.retired.get(domain) ?? new Set());
}
function workflowRef(row: RecordValue, at: string, context: Closure): void {
  if (row.imageWorkflowId === undefined && row.imageWorkflowNodeId === undefined) return;
  const graph = ref(context, "imageWorkflows", row.imageWorkflowId, `${at}.imageWorkflowId`);
  if (row.imageWorkflowNodeId !== undefined && !list(graph.value.nodes, `${graph.at}.nodes`).some((node) => object(node, `${graph.at}.nodes`).id === row.imageWorkflowNodeId)) fail(`${at}.imageWorkflowNodeId`, "unknown node in named workflow");
}
function retained(row: Row, context: Closure): void {
  const { value: value, at, domain } = row;
  const work = context.indexes.get("agentWorkData")!;
  const oldWork = context.retired.get("agentWorkData")!;
  if (value.reviewTarget !== undefined) anchor(value.reviewTarget, `${at}.reviewTarget`, work, oldWork);
  switch (domain) {
    case "materials":
      fields(value, at, ["id", "name", "kind", "localPath", "sourceName", "size", "importedAt", "imageWorkflowId", "imageWorkflowNodeId"], true);
      textLeaves(value, at, ["id", "name", "kind", "localPath", "sourceName", "imageWorkflowId", "imageWorkflowNodeId"]);
      number(value.size, `${at}.size`); number(value.importedAt, `${at}.importedAt`);
      workflowRef(value, at, context); break;
    case "novelChapters":
      fields(value, at, ["id", ...sourceFields, "index", "volume", "title", "sourceText", "eventSummary", "eventState", "eventTaskState", "eventAnalysis", "eventRawOutput", "eventErrorReason", "eventNameWarnings", "sourceName", "importedAt", "updatedAt"], true, ["eventAnalysis", "eventNameWarnings"]);
      textLeaves(value, at, ["id", "sourceId", "volume", "title", "sourceText", "eventSummary", "eventState", "eventTaskState", "eventRawOutput", "eventErrorReason", "sourceName"]);
      if (value.eventTaskState === "running") fail(`${at}.eventTaskState`, "active chapter event task");
      if (value.eventNameWarnings !== undefined) strings(value.eventNameWarnings, `${at}.eventNameWarnings`);
      if (value.eventAnalysis !== undefined) {
        const analysis = object(value.eventAnalysis, `${at}.eventAnalysis`);
        fields(analysis, `${at}.eventAnalysis`, [...sourceFields, "reviewTarget", "chapterLabel", "characters", "coreEvent", "mainlineRelation", "informationDensity", "estimatedDurationSec", "emotionTags", "rawLine"], false, ["reviewTarget", "characters", "emotionTags"]);
        textLeaves(analysis, `${at}.eventAnalysis`, ["sourceId", "chapterLabel", "coreEvent", "mainlineRelation", "informationDensity", "rawLine"]);
        strings(analysis.characters, `${at}.eventAnalysis.characters`); strings(analysis.emotionTags, `${at}.eventAnalysis.emotionTags`);
        if (analysis.reviewTarget !== undefined) anchor(analysis.reviewTarget, `${at}.eventAnalysis.reviewTarget`, work, oldWork);
      }
      break;
    case "agentWorkData":
      fields(value, at, workFields, true, ["reviewTarget"]);
      textLeaves(value, at, ["id", "key", "episodeId", "sourceId", "data"]);
      if (typeof value.data !== "string") fail(`${at}.data`, "only opaque text work is supported");
      stamp(value.createdAt, `${at}.createdAt`); stamp(value.updatedAt, `${at}.updatedAt`); break;
    case "storyboards": {
      fields(value, at, [...shotFields, "mediaRef", "audioRef", "imageWorkflowId", "imageWorkflowNodeId", "reason"], true, ["sourceScript", "assetIds", "sourceEvidence", "associateAssetsNames", "associateAssetsIds", "speechUtterances", "shotSemantics", "assetBindings", "mediaRef", "audioRef"]);
      textLeaves(value, at, ["id", "episodeId", "trackKey", "trackId", "sourceId", "prompt", "videoDesc", "sceneName", "timeOfDay", "emotion", "orientation", "spatialRelation", "lines", "speechMode", "speechSpeakerFallback", "speaker", "speakerId", "line", "ttsSpokenText", "voiceStyle", "sound", "state", "imageWorkflowId", "imageWorkflowNodeId", "reason"]);
      number(value.duration, `${at}.duration`, true);
      if (["queued", "rendering"].includes(value.state as string)) fail(`${at}.state`, "active storyboard");
      if (value.sourceScript !== undefined) anchor(value.sourceScript, `${at}.sourceScript`, work, oldWork, value.episodeId);
      const track = ref(context, "productionTracks", value.trackId, `${at}.trackId`);
      if (track.value.episodeId !== value.episodeId) fail(`${at}.trackId`, "contradictory track ownership");
      for (const key of ["assetIds", "associateAssetsIds", "associateAssetsNames"]) if (value[key] !== undefined) strings(value[key], `${at}.${key}`);
      for (const key of ["assetBindings", "shotSemantics", "sourceEvidence", "speechUtterances"]) {
        if (value[key] !== undefined) validateShotStructure(value[key], `${at}.${key}`, key);
      }
      workflowRef(value, at, context);
      for (const key of ["mediaRef", "audioRef"]) if (value[key] !== undefined) {
        const media = object(value[key], `${at}.${key}`); fields(media, `${at}.${key}`, ["kind", "path", "contentSha256", "imageWorkflowId", "imageWorkflowNodeId"]);
        textLeaves(media, `${at}.${key}`, ["kind", "path", "contentSha256", "imageWorkflowId", "imageWorkflowNodeId"]);
        workflowRef(media, `${at}.${key}`, context);
      }
      break;
    }
    case "productionTracks": {
      fields(value, at, trackFields, true, ["storyboardIds", "candidateVideoIds"]);
      textLeaves(value, at, ["id", "episodeId", "trackKey", "prompt", "selectedVideoId", "state", "reason"]);
      number(value.duration, `${at}.duration`);
      if (["queued", "rendering"].includes(value.state as string)) fail(`${at}.state`, "active track");
      for (const [i, id] of strings(value.storyboardIds, `${at}.storyboardIds`).entries()) {
        const shot = ref(context, "storyboards", id, `${at}.storyboardIds[${i}]`);
        if (shot.value.episodeId !== value.episodeId || shot.value.trackId !== value.id) fail(`${at}.storyboardIds[${i}]`, "contradictory shot ownership");
      }
      const videos = strings(value.candidateVideoIds, `${at}.candidateVideoIds`);
      videos.forEach((id, i) => { if (ref(context, "videoCandidates", id, `${at}.candidateVideoIds[${i}]`).value.trackId !== value.id) fail(`${at}.candidateVideoIds[${i}]`, "wrong video track"); });
      if (value.selectedVideoId !== undefined && !videos.includes(text(value.selectedVideoId, `${at}.selectedVideoId`))) fail(`${at}.selectedVideoId`, "selection outside track products");
      break;
    }
    case "scriptPlans":
      fields(value, at, planFields, true, ["sourceScript", "sceneIntents", "derivedAssetPlan"]);
      textLeaves(value, at, ["id", "episodeId", "sourceId", "scriptFingerprint", "theme", "visualStyle", "narrativeRhythm", "soundDirection", "transitions"]);
      if (value.sourceScript !== undefined) anchor(value.sourceScript, `${at}.sourceScript`, work, oldWork, value.episodeId);
      list(value.sceneIntents, `${at}.sceneIntents`).forEach((v, i) => {
        const itemAt = `${at}.sceneIntents[${i}]`, item = object(v, itemAt);
        fields(item, itemAt, ["sceneId", "emotion", "shotIntent", "spatial"]);
        text(item.sceneId, `${itemAt}.sceneId`);
      });
      list(value.derivedAssetPlan, `${at}.derivedAssetPlan`).forEach((v, i) => {
        const itemAt = `${at}.derivedAssetPlan[${i}]`, item = object(v, itemAt);
        fields(item, itemAt, ["parentAssetId", "state", "reason", "toonflowAssetsId", "toonflowDerivedAssetId", "imageWorkflowId"]);
        text(item.parentAssetId, `${itemAt}.parentAssetId`); workflowRef(item, itemAt, context);
      }); break;
    case "entityExtractions":
      fields(value, at, ["id", "episodeId", ...sourceFields, "reviewTarget", "characters", "scenes", "props"], true, ["reviewTarget", "characters", "scenes", "props"]);
      for (const [key, idKey] of [["characters", "characterId"], ["scenes", "sceneId"], ["props", "assetId"]] as const) list(value[key], `${at}.${key}`).forEach((v, i) => {
        const itemAt = `${at}.${key}[${i}]`, item = object(v, itemAt);
        fields(item, itemAt, ["characterId", "sceneId", "assetId", "name", "aliases", "note", "importance"], false, ["aliases"]);
        text(item[idKey], `${itemAt}.${idKey}`);
        if (item.aliases !== undefined) strings(item.aliases, `${itemAt}.aliases`);
      }); break;
    case "episodeOutlines":
      fields(value, at, ["id", "episodeId", ...sourceFields, "reviewTarget", "beats"], true, ["reviewTarget", "beats"]);
      list(value.beats, `${at}.beats`).forEach((v, i) => fields(object(v, `${at}.beats[${i}]`), `${at}.beats[${i}]`, ["sceneIndex", "location", "beat", "durationSec"])); break;
    case "videoCandidates": {
      fields(value, at, ["id", "trackId", "provider", "filePath", "meta", "state", "errorReason", "createdAt"], true, ["meta"]);
      const track = ref(context, "productionTracks", value.trackId, `${at}.trackId`);
      textLeaves(value, at, ["id", "trackId", "provider", "filePath", "state", "errorReason"]);
      if (["queued", "rendering"].includes(value.state as string)) fail(`${at}.state`, "active video");
      if (value.meta !== undefined) {
        const meta = object(value.meta, `${at}.meta`); fields(meta, `${at}.meta`, ["storyboardId"], true);
        if (meta.storyboardId !== undefined) { const shot = ref(context, "storyboards", meta.storyboardId, `${at}.meta.storyboardId`); if (shot.value.trackId !== track.value.id) fail(`${at}.meta.storyboardId`, "contradictory video owner"); }
      } break;
    }
    case "sceneSegments":
      fields(value, at, ["id", "chapterId", ...sourceFields, "reviewTarget", "sceneNo", "sceneName", "storyboardIds", "frameRange", "outputRelativePath", "outputAbsolutePath", "jobId", "inputHash", "createdAt"], true, ["reviewTarget", "storyboardIds", "frameRange"]);
      textLeaves(value, at, ["id", "chapterId", "sourceId", "sceneName", "outputRelativePath", "outputAbsolutePath", "jobId", "inputHash"]);
      strings(value.storyboardIds, `${at}.storyboardIds`).forEach((id, i) => { if (ref(context, "storyboards", id, `${at}.storyboardIds[${i}]`).value.episodeId !== value.chapterId) fail(`${at}.storyboardIds[${i}]`, "wrong segment chapter"); });
      list(value.frameRange, `${at}.frameRange`).forEach((v, i) => number(v, `${at}.frameRange[${i}]`)); break;
    case "imageWorkflows": validateWorkflow(row, context); break;
    case "agentRuns": return fail(at, "agent run ownership and executable references are unsupported");
    case "mediaTasks": {
      fields(value, at, ["id", "kind", "status", "targetId", "episodeId", "provider", "inputFingerprint", "outputRef", "errorReason", "retryCount", "createdAt", "updatedAt", "finishedAt"], true);
      textLeaves(value, at, ["id", "kind", "status", "targetId", "episodeId", "provider", "inputFingerprint", "outputRef", "errorReason"]);
      for (const field of ["runId", "checkpointRef", "outputRefs", "retryOf"]) if (Object.hasOwn(value, field)) fail(`${at}.${field}`, "unsupported executable task reference");
      if (["queued", "running"].includes(value.status as string)) fail(`${at}.status`, "active media task");
      if (!["success", "failed", "canceled"].includes(value.status as string)) fail(`${at}.status`, "unknown task status");
      const targetDomain = taskTarget(value.kind, `${at}.kind`);
      const target = ref(context, targetDomain, value.targetId, `${at}.targetId`);
      if (target.value.episodeId !== value.episodeId) fail(`${at}.episodeId`, "task target owner mismatch"); break;
    }
    case "eventGraph":
      fields(value, at, ["id", "projectId", "episodeId", ...sourceFields, "reviewTarget", "chapterIndex", "chapterTitle", "entities", "coreEvent", "mainlineRelation", "informationDensity", "estimatedDurationSec", "emotionTags", "timelineOrder", "retrievalText", "source", "createdAt", "updatedAt"], true, ["reviewTarget", "entities", "emotionTags"]);
      textLeaves(value, at, ["id", "projectId", "episodeId", "sourceId", "chapterTitle", "coreEvent", "mainlineRelation", "informationDensity", "retrievalText", "source"]);
      if (value.projectId !== context.projectId) fail(`${at}.projectId`, "event project mismatch");
      strings(value.entities, `${at}.entities`); strings(value.emotionTags, `${at}.emotionTags`); break;
    case "projectMemoryRecords": {
      fields(value, at, ["id", "projectId", "episodeId", "kind", "title", "content", "entities", "timelineOrder", "sourceRef", "createdAt", "updatedAt"], true, ["entities"]);
      textLeaves(value, at, ["id", "projectId", "episodeId", "kind", "title", "content", "sourceRef"]);
      strings(value.entities, `${at}.entities`);
      if (value.kind !== "event") fail(`${at}.kind`, "run/summary memory references are unsupported");
      const event = ref(context, "eventGraph", value.sourceRef, `${at}.sourceRef`).value;
      if (value.projectId !== context.projectId || event.projectId !== value.projectId || event.episodeId !== value.episodeId || event.retrievalText !== value.content || !equal(event.entities, value.entities)) fail(`${at}.sourceRef`, "memory event project/chapter/content mismatch"); break;
    }
    case "continuityAssetVersions":
      continuityVersion(row, context.catalog); break;
    default: fail(at, "unsupported domain");
  }
}
function taskTarget(kind: unknown, at: string): string {
  if (["storyboardImage", "ttsAudio", "modelVideo"].includes(kind as string)) return "storyboards";
  if (kind === "ffmpegTrack") return "productionTracks";
  return fail(at, "unproven symbolic or final-export task target namespace");
}
function validateShotStructure(value: unknown, at: string, key: string): void {
  if (key === "assetBindings") {
    list(value, at).forEach((v, i) => {
      const location = `${at}[${i}]`, binding = object(v, location); fields(binding, location, ["assetId", "name", "kind", "slot"]);
      text(binding.assetId, `${location}.assetId`); text(binding.name, `${location}.name`); stamp(binding.slot, `${location}.slot`);
      if (!["scene", "character", "prop"].includes(binding.kind as string)) fail(`${location}.kind`, "unknown asset kind");
    }); return;
  }
  if (key === "speechUtterances") {
    list(value, at).forEach((v, i) => {
      const location = `${at}[${i}]`, utterance = object(v, location); fields(utterance, location, ["speakerId", "speaker", "text"]);
      text(utterance.speakerId, `${location}.speakerId`); text(utterance.speaker, `${location}.speaker`); text(utterance.text, `${location}.text`);
    }); return;
  }
  const row = object(value, at);
  if (key === "sourceEvidence") {
    fields(row, at, ["source", "scene", "sourceProjectId", "sourceEpisodeId", "sourceStoryboardId", "sourcePath", "sourceTable", "promptHash", "note"], false, ["scene"]);
    text(row.source, `${at}.source`); textLeaves(row, at, ["sourcePath", "sourceTable", "promptHash", "note"]);
    for (const key of ["sourceProjectId", "sourceEpisodeId"]) if (Object.hasOwn(row, key)) {
      if (typeof row[key] !== "string" && typeof row[key] !== "number") fail(`${at}.${key}`, "expected external string or number identity");
      if (typeof row[key] === "number") number(row[key], `${at}.${key}`);
    }
    if (row.sourceStoryboardId !== undefined) fail(`${at}.sourceStoryboardId`, "unproven external storyboard namespace");
    if (row.scene !== undefined) {
      const scene = object(row.scene, `${at}.scene`); fields(scene, `${at}.scene`, ["index", "name"]);
      stamp(scene.index, `${at}.scene.index`); text(scene.name, `${at}.scene.name`);
    }
    return;
  }
  fields(row, at, ["sceneViewpointId", "personFree", "visibleCharacters", "visibleProps", "actionIn", "actionOut", "transitionToNext", "shotSize", "cameraMove"], false, ["visibleCharacters", "visibleProps", "transitionToNext"]);
  list(row.visibleCharacters, `${at}.visibleCharacters`).forEach((v, i) => fields(object(v, `${at}.visibleCharacters[${i}]`), `${at}.visibleCharacters[${i}]`, ["name", "position", "orientation", "actionIn", "actionOut"]));
  list(row.visibleProps, `${at}.visibleProps`).forEach((v, i) => fields(object(v, `${at}.visibleProps[${i}]`), `${at}.visibleProps[${i}]`, ["name", "position", "state"]));
  if (row.transitionToNext !== undefined) {
    const transition = object(row.transitionToNext, `${at}.transitionToNext`); fields(transition, `${at}.transitionToNext`, ["styleWord", "moodWord"]);
    textLeaves(transition, `${at}.transitionToNext`, ["styleWord", "moodWord"]);
  }
  textLeaves(row, at, ["sceneViewpointId", "actionIn", "actionOut", "shotSize", "cameraMove"]);
  const issues: string[] = [];
  if (!parseShotSemantics(JSON.stringify(value), 1, issues) || issues.length) fail(at, `invalid typed shot semantics: ${issues.join("; ")}`);
}
function validateWorkflow(row: Row, context: Closure): void {
  const { value, at } = row;
  fields(value, at, ["id", "name", "target", "targetSourceFingerprint", "nodes", "edges", "viewport", "createdAt", "updatedAt"], true, ["target", "nodes", "edges", "viewport"]);
  textLeaves(value, at, ["id", "name", "targetSourceFingerprint"]);
  const target = object(value.target, `${at}.target`); fields(target, `${at}.target`, ["kind", "id"]);
  if (target.kind === "storyboard") ref(context, "storyboards", target.id, `${at}.target.id`);
  else if (target.kind !== "free" || target.id !== undefined) fail(`${at}.target`, "unsupported workflow target namespace");
  const nodes = list(value.nodes, `${at}.nodes`); const ids = new Set<string>();
  nodes.forEach((v, i) => {
    const location = `${at}.nodes[${i}]`, node = object(v, location); const id = text(node.id, `${location}.id`);
    if (ids.has(id)) fail(`${location}.id`, "duplicate node identity"); ids.add(id);
    if (node.type !== "prompt" && node.type !== "sticky" && node.type !== "reroute") fail(location, "unsupported workflow node executable references");
    fields(node, location, ["id", "type", "title", "position", "createdAt", "updatedAt", "bypassed", "size", "text", "prompt", "negativePrompt", "color", "model", "aspectRatio", "resolution"], false, ["position", "size"]);
    textLeaves(node, location, ["id", "type", "title", "text", "prompt", "negativePrompt", "color", "model", "aspectRatio", "resolution"]);
    if (node.bypassed !== undefined && typeof node.bypassed !== "boolean") fail(`${location}.bypassed`, "expected boolean");
    const position = object(node.position, `${location}.position`); fields(position, `${location}.position`, ["x", "y"]);
    number(position.x, `${location}.position.x`); number(position.y, `${location}.position.y`);
    if (node.size !== undefined) {
      const size = object(node.size, `${location}.size`); fields(size, `${location}.size`, ["width"]); number(size.width, `${location}.size.width`, true);
    }
  });
  list(value.edges, `${at}.edges`).forEach((v, i) => {
    const location = `${at}.edges[${i}]`, edge = object(v, location); fields(edge, location, ["id", "source", "target", "sourceHandle", "targetHandle", "label"]);
    textLeaves(edge, location, ["id", "source", "target", "sourceHandle", "targetHandle", "label"]);
    if (!ids.has(text(edge.source, `${location}.source`)) || !ids.has(text(edge.target, `${location}.target`))) fail(location, "workflow edge outside graph");
  });
  if (value.viewport !== undefined) {
    const viewport = object(value.viewport, `${at}.viewport`); fields(viewport, `${at}.viewport`, ["x", "y", "zoom"]);
    for (const key of ["x", "y", "zoom"]) number(viewport[key], `${at}.viewport.${key}`);
  }
}
function preservedScalars(state: RecordValue, catalog: GenerationCatalog): void {
  const projectId = catalog.projectId;
  if (typeof state.sourceBible !== "string") fail("$.sourceBible", "expected preserved prose string");
  if (state.chapterSwitchLoading !== false && state.chapterSwitchLoading !== undefined) fail("$.chapterSwitchLoading", "chapter switch is active or invalid");
  if (state.seriesBible !== null && state.seriesBible !== undefined) {
    const bible = object(state.seriesBible, "$.seriesBible");
    fields(bible, "$.seriesBible", ["id", "projectId", "characterLocks", "sceneLocks", "visualManualId", "directorManualId", "aspectRatio", "stylePositioning"], true, ["characterLocks", "sceneLocks"]);
    textLeaves(bible, "$.seriesBible", ["id", "projectId", "visualManualId", "directorManualId", "aspectRatio", "stylePositioning"]);
    if (bible.projectId !== projectId) fail("$.seriesBible.projectId", "wrong project");
    strings(bible.sceneLocks, "$.seriesBible.sceneLocks").forEach((id, i) => asset(catalog, id, `$.seriesBible.sceneLocks[${i}]`, "scene"));
    list(bible.characterLocks, "$.seriesBible.characterLocks").forEach((v, i) => {
      const at = `$.seriesBible.characterLocks[${i}]`, item = object(v, at); fields(item, at, ["characterId", "appearance", "voiceId"]);
      asset(catalog, item.characterId, `${at}.characterId`, "character"); text(item.appearance, `${at}.appearance`);
      if (item.voiceId !== null) text(item.voiceId, `${at}.voiceId`);
    });
  }
  const config = object(state.workflowConfig, "$.workflowConfig");
  const structures: Record<string, string[]> = { chapterGrade: ["lutId", "blend"], chapterOpening: ["wordmark", "kicker"], chapterOutro: ["tagline", "shortMark"] };
  for (const [key, value] of Object.entries(config)) {
    if (["sourceRunId", "runId", "checkpointRef", "outputRefs", "retryOf"].includes(key)) fail(`$.workflowConfig.${key}`, "unsupported executable reference");
    if (value && typeof value === "object") {
      if (!Object.hasOwn(structures, key)) fail(`$.workflowConfig.${key}`, "unsupported structured configuration");
      const row = object(value, `$.workflowConfig.${key}`); fields(row, `$.workflowConfig.${key}`, structures[key]);
      if (key === "chapterGrade") { text(row.lutId, `$.workflowConfig.${key}.lutId`); number(row.blend, `$.workflowConfig.${key}.blend`); }
      else textLeaves(row, `$.workflowConfig.${key}`, structures[key]);
    }
  }
}
function newSupplementary(row: Row, chapter: RecordValue, catalog: GenerationCatalog): void {
  const { value, at, domain } = row;
  if (["entityExtractions", "episodeOutlines", "eventGraph"].includes(domain)) source(value, at, chapter);
  if (domain === "entityExtractions") {
    fields(value, at, ["id", "episodeId", ...sourceFields, "characters", "scenes", "props"], false, ["characters", "scenes", "props"]);
    for (const [key, idKey, kind] of [["characters", "characterId", "character"], ["scenes", "sceneId", "scene"], ["props", "assetId", "prop"]] as const) {
      const seen = new Set<string>();
      list(value[key], `${at}.${key}`).forEach((v, i) => {
        const location = `${at}.${key}[${i}]`, item = object(v, location); fields(item, location, [idKey, "name", "aliases", "note", ...(kind === "character" ? ["importance"] : [])], false, ["aliases"]);
        const entity = asset(catalog, item[idKey], `${location}.${idKey}`, kind);
        if (item.name !== entity.name || seen.has(entity.assetId)) fail(location, "entity name/identity mismatch"); seen.add(entity.assetId);
        if (item.aliases !== undefined) strings(item.aliases, `${location}.aliases`);
        if (item.note !== undefined && typeof item.note !== "string") fail(`${location}.note`, "expected text");
        if (item.importance !== undefined && !["protagonist", "supporting", "npc"].includes(item.importance as string)) fail(`${location}.importance`, "unknown character importance");
      });
    }
  } else if (domain === "episodeOutlines") {
    fields(value, at, ["id", "episodeId", ...sourceFields, "beats"], false, ["beats"]);
    list(value.beats, `${at}.beats`).forEach((v, i) => {
      const location = `${at}.beats[${i}]`, item = object(v, location); fields(item, location, ["sceneIndex", "location", "beat", "durationSec"]);
      stamp(item.sceneIndex, `${location}.sceneIndex`); text(item.location, `${location}.location`); text(item.beat, `${location}.beat`); number(item.durationSec, `${location}.durationSec`, true);
    });
  } else if (domain === "eventGraph" || domain === "projectMemoryRecords") {
    if (stamp(value.createdAt, `${at}.createdAt`) > stamp(value.updatedAt, `${at}.updatedAt`)) fail(at, "reversed event/memory timestamps");
    if (value.episodeId !== chapter.id || value.projectId !== catalog.projectId) fail(at, "new record project/chapter mismatch");
    if (domain === "eventGraph") {
      fields(value, at, ["id", "projectId", "episodeId", ...sourceFields, "chapterIndex", "chapterTitle", "entities", "coreEvent", "mainlineRelation", "informationDensity", "estimatedDurationSec", "emotionTags", "timelineOrder", "retrievalText", "source", "createdAt", "updatedAt"], false, ["entities", "emotionTags"]);
      if (value.source !== "novelEventAnalysis" || value.chapterIndex !== chapter.index || value.chapterTitle !== chapter.title) fail(at, "new event chapter/source mismatch");
      for (const key of ["coreEvent", "mainlineRelation", "informationDensity", "retrievalText"]) text(value[key], `${at}.${key}`);
      number(value.estimatedDurationSec, `${at}.estimatedDurationSec`); number(value.timelineOrder, `${at}.timelineOrder`);
      strings(value.entities, `${at}.entities`); strings(value.emotionTags, `${at}.emotionTags`);
    } else {
      fields(value, at, ["id", "projectId", "episodeId", "kind", "title", "content", "entities", "timelineOrder", "sourceRef", "createdAt", "updatedAt"], false, ["entities"]);
      text(value.title, `${at}.title`); text(value.content, `${at}.content`); strings(value.entities, `${at}.entities`);
      if (value.timelineOrder !== undefined) number(value.timelineOrder, `${at}.timelineOrder`);
    }
  }
}
function replaceSpans(raw: string, replacements: { token: JsonToken; value: string }[]): string {
  let result = raw;
  for (const replacement of replacements.sort((a, b) => b.token.start - a.token.start)) result = result.slice(0, replacement.token.start) + replacement.value + result.slice(replacement.token.end);
  return result;
}
/** Complete explicit replacement with typed closure and lossless retained provenance. */
export function planStudioWorkflowGeneration(value: string, capture: StudioWorkflowWindowCapture, chapterId: string, catalog: GenerationCatalog) {
  const snapshot = capture.snapshot;
  if (!snapshot || catalog.projectId !== capture.response.projectId) fail("$", "missing generation source authority");
  const manifestToken = parseGenerationJson(snapshot.manifest.raw, "manifest");
  const manifest = parseStudioWorkflowShardManifest(snapshot.manifest.raw);
  if (!manifest || !Array.isArray(manifest.chapterIndex) || manifest.activeChapterId !== chapterId || capture.response.activeChapterId !== chapterId) fail("$.activeChapterId", "generation requires the persisted active target");
  const decoded = decode(capture);
  if (decoded.present.has("activeChapterId") && decoded.state.activeChapterId !== chapterId) fail("$.activeChapterId", "persisted core and manifest active targets disagree");
  const submittedToken = parseGenerationJson(value);
  const envelope = object(submittedToken.value, "$"), submitted = object(envelope.state, "$.state");
  fields(envelope, "$", ["state", "version"], false, ["state"]);
  if (envelope.version !== snapshot.version || submitted.activeChapterId !== chapterId) fail("$.activeChapterId", "source version or active target mismatch");
  for (const domain of [...arrays, ...scalars]) if (!Object.hasOwn(submitted, domain)) fail(`$.${domain}`, "complete explicit generation disposition required");
  for (const domain of arrays) list(submitted[domain], `$.${domain}`);
  const sampled = object(object(parseGenerationJson(capture.response.value!).value, "$sampled").state, "$sampled.state");
  for (const [key, item] of Object.entries(submitted)) {
    if ((replacing as readonly string[]).includes(key)) continue;
    if (!Object.hasOwn(sampled, key) || !equal(item, sampled[key])) fail(`$.${key}`, "generation cannot modify retained state");
  }
  for (const key of Object.keys(sampled)) if (!(replacing as readonly string[]).includes(key) && !Object.hasOwn(submitted, key)) fail(`$.${key}`, "missing retained domain");
  preservedScalars(decoded.state, catalog);
  const chapterRows = decoded.rows.get("novelChapters")!;
  const chapter = chapterRows.find((row) => row.value.id === chapterId)?.value;
  if (!chapter) fail("$.novelChapters", "target full chapter is absent from registered shards");
  text(chapter.sourceText, "$.novelChapters.sourceText"); text(chapter.sourceId, "$.novelChapters.sourceId"); stamp(chapter.revision, "$.novelChapters.revision");
  const entries = manifest.chapterIndex.filter((item) => item.id === chapterId);
  if (entries.length !== 1) fail("manifest.chapterIndex", "target chapter identity is ambiguous");
  for (const key of ["id", "index", "sourceId", "revision", "title"]) if (entries[0][key] !== chapter[key]) fail(`manifest.chapterIndex.${key}`, "target identity differs from full chapter");
  if (capture.response.canonical?.raw !== null && capture.response.canonical?.raw !== undefined) {
    const mirror = parseNovelChapterMirror(capture.response.canonical.raw);
    if (!mirror || mirror.sourceText !== chapter.sourceText || mirror.sourceId !== chapter.sourceId || mirror.revision !== chapter.revision || mirror.title !== chapter.title) fail("$.novelChapters", "canonical source body/identity mismatch");
  }
  const indexes = new Map<string, Map<string, Row>>();
  for (const domain of arrays) {
    if (domain === "continuityAssetVersions") {
      const versions = new Map<string, Row>();
      for (const row of decoded.rows.get(domain)!) {
        const key = JSON.stringify([text(row.value.assetId, `${row.at}.assetId`), text(row.value.versionId, `${row.at}.versionId`)]);
        if (versions.has(key)) fail(`${row.at}.versionId`, "duplicate asset/version identity");
        versions.set(key, row);
      }
      indexes.set(domain, versions);
    } else indexes.set(domain, indexRows(decoded.rows.get(domain)!));
  }
  const owners = new Map<Row, unknown>();
  for (const [domain, rows] of decoded.rows) for (const row of rows) {
    const item = row.value;
    if (["storyboards", "productionTracks", "videoCandidates"].includes(domain) && ["queued", "rendering"].includes(item.state as string)) fail(`${row.at}.state`, "active generation product");
    if (["storyboards", "productionTracks", "scriptPlans", "entityExtractions", "episodeOutlines", "eventGraph"].includes(domain)) text(item.episodeId, `${row.at}.episodeId`);
    if (domain === "sceneSegments") text(item.chapterId, `${row.at}.chapterId`);
    let owner: unknown = item.episodeId;
    if (domain === "sceneSegments") owner = item.chapterId;
    if (domain === "videoCandidates") {
      const track = indexes.get("productionTracks")!.get(text(item.trackId, `${row.at}.trackId`));
      if (!track) fail(`${row.at}.trackId`, "unresolved product owner"); owner = track.value.episodeId;
      if (item.meta !== undefined) {
        const meta = object(item.meta, `${row.at}.meta`);
        if (meta.storyboardId !== undefined) {
          const shot = indexes.get("storyboards")!.get(text(meta.storyboardId, `${row.at}.meta.storyboardId`));
          if (!shot || shot.value.episodeId !== owner || shot.value.trackId !== item.trackId) fail(`${row.at}.meta.storyboardId`, "contradictory product owner");
        }
      }
    }
    if (domain === "imageWorkflows") {
      const target = object(item.target, `${row.at}.target`); owner = undefined;
      if (target.kind === "storyboard") {
        const shot = indexes.get("storyboards")!.get(text(target.id, `${row.at}.target.id`));
        if (!shot) fail(`${row.at}.target.id`, "unresolved workflow target"); owner = shot.value.episodeId;
      }
      list(item.nodes, `${row.at}.nodes`).forEach((n, i) => {
        const node = object(n, `${row.at}.nodes[${i}]`);
        if (["queued", "generating", "running"].includes(node.status as string)) fail(`${row.at}.nodes[${i}].status`, "active workflow node");
      });
    }
    if (domain === "agentRuns") fail(row.at, "agent run ownership and executable references are unsupported");
    if (domain === "mediaTasks") {
      if (["queued", "running"].includes(item.status as string)) fail(`${row.at}.status`, "active media task");
      const targetDomain = taskTarget(item.kind, `${row.at}.kind`);
      const target = indexes.get(targetDomain)!.get(text(item.targetId, `${row.at}.targetId`));
      if (!target || target.value.episodeId !== owner) fail(`${row.at}.targetId`, "task owner and target disagree");
    }
    if ((replacing as readonly string[]).includes(domain) && owner !== undefined && typeof owner !== "string") fail(row.at, "invalid owner");
    owners.set(row, owner);
  }
  const retired = new Map<string, Set<string>>();
  for (const domain of replacing) retired.set(domain, new Set(decoded.rows.get(domain)!.filter((row) => owners.get(row) === chapterId).map((row) => row.value.id as string)));
  const newRows = new Map<string, Row[]>();
  const stateToken = submittedToken.properties!.get("state")!;
  for (const domain of replacing) {
    const tokens = stateToken.properties!.get(domain)!.items!;
    const rows = tokens.map((token, i) => ({ value: object(token.value, `$.${domain}[${i}]`), at: `$.${domain}[${i}]`, token, raw: value, shard: -1, domain }));
    newRows.set(domain, rows);
    if ((emptyNew as readonly string[]).includes(domain) && rows.length) fail(rows[0].at, "new generation explicitly retires this product domain");
    const freshIndex = indexRows(rows);
    for (const [id, row] of freshIndex) {
      if (indexes.get(domain)!.has(id)) fail(`${row.at}.id`, "new identity reuses complete preimage namespace");
      if (row.value.episodeId !== chapterId) fail(`${row.at}.episodeId`, "new record belongs to another chapter");
    }
  }
  validateNativeGeneration(newRows, chapter, catalog);
  for (const domain of ["entityExtractions", "episodeOutlines", "eventGraph", "projectMemoryRecords"]) for (const row of newRows.get(domain)!) newSupplementary(row, chapter, catalog);
  for (const domain of replacing) for (const row of newRows.get(domain)!) indexes.get(domain)!.set(row.value.id as string, row);
  const closure: Closure = { indexes, retired, catalog, projectId: catalog.projectId };
  for (const [domain, rows] of decoded.rows) for (const row of rows) {
    if ((replacing as readonly string[]).includes(domain) && owners.get(row) === chapterId) continue;
    retained(row, closure);
  }
  for (const domain of ["entityExtractions", "episodeOutlines", "eventGraph", "projectMemoryRecords"]) for (const row of newRows.get(domain)!) retained(row, closure);
  for (const shot of decoded.rows.get("storyboards")!) {
    if (owners.get(shot) === chapterId) continue;
    const track = ref(closure, "productionTracks", shot.value.trackId, `${shot.at}.trackId`);
    if (!strings(track.value.storyboardIds, `${track.at}.storyboardIds`).includes(shot.value.id as string)) fail(`${shot.at}.trackId`, "shot is missing from its track membership");
  }
  return materialize(decoded, newRows, retired, snapshot.version, manifest, manifestToken, snapshot.manifest.raw, chapterId);
}
function materialize(decoded: Decoded, newRows: Map<string, Row[]>, retired: Map<string, Set<string>>, version: number,
  manifest: NonNullable<ReturnType<typeof parseStudioWorkflowShardManifest>>, manifestToken: JsonToken, manifestRaw: string, chapterId: string) {
  const replacements = new Map<number, { token: JsonToken; value: string }[]>();
  const appended = new Set<string>();
  for (const domain of replacing) {
    const oldRows = decoded.rows.get(domain)!;
    const retiredIds = retired.get(domain)!;
    const rowsByShard = new Map<number, Row[]>();
    for (const row of oldRows) { const group = rowsByShard.get(row.shard) ?? []; group.push(row); rowsByShard.set(row.shard, group); }
    // First owned old occurrence is the insertion point. Retained records keep
    // their relative order and exact tokens even when they share a shard.
    const first = oldRows.find((row) => retiredIds.has(row.value.id as string));
    let inserted = false;
    for (const [index, shard] of decoded.shards.entries()) {
      const token = shard.state.properties!.get(domain);
      if (!token) continue;
      const sourceRows = rowsByShard.get(index) ?? [];
      const pieces: string[] = [];
      let changed = false;
      for (const row of sourceRows) {
        if (retiredIds.has(row.value.id as string)) {
          changed = true;
          if (row === first) { pieces.push(...newRows.get(domain)!.map((entry) => entry.raw.slice(entry.token.start, entry.token.end))); inserted = true; }
        } else pieces.push(row.raw.slice(row.token.start, row.token.end));
      }
      if (!first && !inserted && token.items!.length === 0) {
        pieces.push(...newRows.get(domain)!.map((entry) => entry.raw.slice(entry.token.start, entry.token.end))); inserted = true;
        changed = pieces.length > 0;
      }
      if (changed) {
        const list = replacements.get(index) ?? []; list.push({ token, value: `[${pieces.join(",")}]` }); replacements.set(index, list);
      }
    }
    if (!inserted && newRows.get(domain)!.length) appended.add(domain);
    // Absent is proven only after every registered shard has decoded. Preserve
    // that absence for an explicit empty disposition, never for a failed read.
  }
  const files: { name: string; content: string }[] = [];
  const names: string[] = [];
  const hashName = (raw: string, provenance: string) => `generation-${crypto.createHash("sha256").update(raw).digest("hex")}-${crypto.createHash("sha256").update(provenance).digest("hex").slice(0, 12)}.json`;
  decoded.shards.forEach((shard, index) => {
    const changes = replacements.get(index);
    if (!changes) { names.push(shard.name); return; }
    const content = replaceSpans(shard.raw, changes);
    if (Buffer.byteLength(content) > STUDIO_WORKFLOW_SHARD_LIMIT_BYTES && Buffer.byteLength(content) > Buffer.byteLength(shard.raw)) fail(shard.name, "raw-preserving replacement exceeds existing shard budget; splitting envelope ownership is unsupported");
    const parent = shard.name.split("/").slice(0, -1).join("/");
    const name = `${parent ? `${parent}/` : ""}${hashName(content, shard.name)}`; files.push({ name, content }); names.push(name);
  });
  for (const domain of appended) {
    const rawRows = newRows.get(domain)!.map((row) => row.raw.slice(row.token.start, row.token.end));
    const content = `{"state":{${JSON.stringify(domain)}:[${rawRows.join(",")}]},"version":${version}}`;
    if (Buffer.byteLength(content) > STUDIO_WORKFLOW_SHARD_LIMIT_BYTES) fail(`$.${domain}`, "new domain exceeds existing shard budget; raw-preserving split is unsupported");
    const name = `chapters/${chapterId}/${hashName(content, domain)}`; files.push({ name, content }); names.push(name);
  }
  if (new Set(names).size !== names.length) fail("manifest.shards", "duplicate immutable shard identity");
  const shardsToken = manifestToken.properties?.get("shards");
  if (!shardsToken) fail("manifest.shards", "missing manifest shards token");
  const published = replaceSpans(manifestRaw, [{ token: shardsToken, value: JSON.stringify(names) }]);
  return { plan: { manifest: { ...manifest, shards: names }, files }, manifestRaw: published };
}
function continuityVersion(row: Row, catalog: GenerationCatalog): void {
  const { value, at } = row;
  fields(value, at, ["assetId", "versionId", "assetKind", "label", "referenceImagePaths", "referenceImageSha256", "reviewEvidencePaths", "reviewEvidenceSha256", "reviewEvidenceVerifiedAt", "referenceViewTypes", "identityAnchors", "negativePrompt", "wardrobeVersion", "sceneViewpointId", "spatialLayout", "lightingDesign", "colorPalette", "validFromStoryboardIndex", "validToStoryboardIndex", "missingFields", "structurallyComplete", "contentFingerprint", "approval", "approvalFingerprint", "approved", "source"], true, ["referenceImagePaths", "referenceImageSha256", "reviewEvidencePaths", "reviewEvidenceSha256", "referenceViewTypes", "missingFields", "identityAnchors", "negativePrompt", "approval"]);
  textLeaves(value, at, ["assetId", "versionId", "assetKind", "label", "wardrobeVersion", "sceneViewpointId", "spatialLayout", "lightingDesign", "colorPalette", "contentFingerprint", "approvalFingerprint", "source"]);
  const entity = asset(catalog, value.assetId, `${at}.assetId`, text(value.assetKind, `${at}.assetKind`));
  text(value.versionId, `${at}.versionId`); text(value.label, `${at}.label`); text(value.contentFingerprint, `${at}.contentFingerprint`); text(value.source, `${at}.source`);
  if (typeof value.structurallyComplete !== "boolean" || typeof value.approved !== "boolean") fail(at, "invalid continuity boolean fields");
  strings(value.referenceImagePaths, `${at}.referenceImagePaths`);
  for (const key of ["referenceImageSha256", "reviewEvidencePaths", "reviewEvidenceSha256", "referenceViewTypes", "missingFields"]) if (value[key] !== undefined) strings(value[key], `${at}.${key}`);
  for (const key of ["validFromStoryboardIndex", "validToStoryboardIndex", "reviewEvidenceVerifiedAt"]) if (value[key] !== undefined) stamp(value[key], `${at}.${key}`);
  if (typeof value.validFromStoryboardIndex === "number" && typeof value.validToStoryboardIndex === "number" && value.validFromStoryboardIndex > value.validToStoryboardIndex) fail(at, "invalid storyboard index interval");
  if (value.sceneViewpointId !== undefined && (entity.kind !== "scene" || !entity.viewpointIds.includes(text(value.sceneViewpointId, `${at}.sceneViewpointId`)))) fail(`${at}.sceneViewpointId`, "viewpoint does not belong to version scene");
  if (value.wardrobeVersion !== undefined) {
    if (entity.kind !== "character") fail(`${at}.wardrobeVersion`, "wardrobe namespace requires a character");
    text(value.wardrobeVersion, `${at}.wardrobeVersion`);
  }
  if (value.identityAnchors !== undefined) {
    if (entity.kind !== "character") fail(`${at}.identityAnchors`, "character identity anchors require character kind");
    const location = `${at}.identityAnchors`, anchors = object(value.identityAnchors, location);
    fields(anchors, location, ["faceShape", "jawline", "cheekbones", "eyeShape", "eyeDetails", "noseShape", "lipShape", "uniqueMarks", "colorAnchors", "skinTexture", "hairStyle", "hairlineDetails"], false, ["uniqueMarks", "colorAnchors"]);
    strings(anchors.uniqueMarks, `${location}.uniqueMarks`);
    for (const [key, entry] of Object.entries(anchors)) if (key !== "uniqueMarks" && key !== "colorAnchors") text(entry, `${location}.${key}`);
    if (anchors.colorAnchors !== undefined) {
      const colors = object(anchors.colorAnchors, `${location}.colorAnchors`); fields(colors, `${location}.colorAnchors`, ["iris", "hair", "skin", "lips"]);
      for (const [key, entry] of Object.entries(colors)) text(entry, `${location}.colorAnchors.${key}`);
    }
  }
  if (value.negativePrompt !== undefined) {
    const location = `${at}.negativePrompt`, negative = object(value.negativePrompt, location); fields(negative, location, ["avoid", "styleExclusions"], false, ["avoid", "styleExclusions"]);
    strings(negative.avoid, `${location}.avoid`); if (negative.styleExclusions !== undefined) strings(negative.styleExclusions, `${location}.styleExclusions`);
  }
  if (value.approval !== undefined) {
    const location = `${at}.approval`, approval = object(value.approval, location); fields(approval, location, ["status", "reviewer", "reviewedAt", "reason", "evidencePaths", "contentFingerprint"], false, ["evidencePaths"]);
    if (!["pending", "approved", "rejected"].includes(approval.status as string) || !["human", "automated", "vlm"].includes(approval.reviewer as string)) fail(location, "invalid persisted approval type");
    strings(approval.evidencePaths, `${location}.evidencePaths`); text(approval.contentFingerprint, `${location}.contentFingerprint`);
    if (approval.reviewedAt !== undefined) stamp(approval.reviewedAt, `${location}.reviewedAt`);
    if (approval.reason !== undefined && typeof approval.reason !== "string") fail(`${location}.reason`, "expected text");
    // Retention of the recorded approval is not reapproval or media-byte verification.
  }
}
