import type { AgentWorkData, StudioSourceIdentity } from "@/types/studio";
import type { ScriptPlan } from "@/types/studio-production-script-structure";
import type { ChapterGenerationAsset } from "./chapter-generation-storyboards";
import { scriptPlanSourceFingerprint } from "./workflow-helpers";

type ScriptPlanFields = Pick<ScriptPlan,
  "theme" | "visualStyle" | "narrativeRhythm" | "sceneIntents" | "soundDirection" | "transitions">;

type DerivedAssetDisposition =
  | { mode: "none"; reason: string }
  | { mode: "mapped"; items: readonly {
    parentAssetId: string;
    parentAssetName: string;
    parentAssetKind: ChapterGenerationAsset["kind"];
    state: string;
    reason: string;
  }[] };

/** Caller-supplied mapping protocol, not proof of inventory freshness, approval or durable work. */
export interface ChapterGenerationScriptPlanInput {
  planId: string;
  episodeId: string;
  sourceIdentity: Required<Pick<StudioSourceIdentity, "sourceId" | "revision">>;
  screenplayText: string;
  scriptDraft: AgentWorkData;
  fields: ScriptPlanFields;
  sceneBindings: readonly { sourceSceneId: string; assetId: string; name: string }[];
  assets: readonly ChapterGenerationAsset[];
  derivedAssets: DerivedAssetDisposition;
}

function invalid(path: string, reason: string): never {
  throw new Error(`Invalid ScriptPlan input: ${path} ${reason}`);
}

function record(value: unknown, path: string, keys?: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return invalid(path, "must be an object");
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return invalid(path, "must be a plain object");
  if (keys) {
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string" || !keys.includes(key)) return invalid(path, "contains an unknown key");
    }
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) return invalid(`${path}.${key}`, "is required");
    }
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim().length === 0) return invalid(path, "must be nonblank text");
  return value;
}

function positiveInteger(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    return invalid(path, "must be a positive safe integer");
  }
  return value;
}

function nonemptyArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value) || value.length === 0) return invalid(path, "must be a nonempty array");
  if (Object.getPrototypeOf(value) !== Array.prototype) return invalid(path, "must be an ordinary array");
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(value, index)) return invalid(`${path}[${index}]`, "must not be sparse");
  }
  const keys = new Set(["length", ...Array.from({ length: value.length }, (_value, index) => String(index))]);
  if (Reflect.ownKeys(value).some((key) => typeof key !== "string" || !keys.has(key))) {
    return invalid(path, "contains an unknown array key");
  }
  return value;
}

function assetKind(value: unknown, path: string): ChapterGenerationAsset["kind"] {
  if (value !== "scene" && value !== "character" && value !== "prop") return invalid(path, "has an unknown asset kind");
  return value;
}

function buildAssetCatalog(value: unknown): ReadonlyMap<string, ChapterGenerationAsset> {
  const catalog = new Map<string, ChapterGenerationAsset>();
  for (const [index, item] of nonemptyArray(value, "assets").entries()) {
    const path = `assets[${index}]`;
    const asset = record(item, path, ["assetId", "name", "kind"]);
    const assetId = text(asset.assetId, `${path}.assetId`);
    const name = text(asset.name, `${path}.name`);
    const kind = assetKind(asset.kind, `${path}.kind`);
    if (catalog.has(assetId)) return invalid(path, "duplicates an asset ID");
    catalog.set(assetId, { assetId, name, kind });
  }
  return catalog;
}

function mapSceneIntents(
  value: unknown,
  bindingsValue: unknown,
  catalog: ReadonlyMap<string, ChapterGenerationAsset>,
): ScriptPlan["sceneIntents"] {
  const intents = nonemptyArray(value, "fields.sceneIntents");
  const bindings = nonemptyArray(bindingsValue, "sceneBindings");
  if (intents.length !== bindings.length) return invalid("sceneBindings", "must cover each source scene exactly once in order");
  const sourceSceneIds = new Set<string>();
  return intents.map((item, index) => {
    const path = `fields.sceneIntents[${index}]`;
    const intent = record(item, path, ["sceneId", "emotion", "shotIntent", "spatial"]);
    const sourceSceneId = text(intent.sceneId, `${path}.sceneId`);
    const bindingPath = `sceneBindings[${index}]`;
    const binding = record(bindings[index], bindingPath, ["sourceSceneId", "assetId", "name"]);
    const boundSourceSceneId = text(binding.sourceSceneId, `${bindingPath}.sourceSceneId`);
    const assetId = text(binding.assetId, `${bindingPath}.assetId`);
    const name = text(binding.name, `${bindingPath}.name`);
    const asset = catalog.get(assetId);
    if (sourceSceneIds.has(sourceSceneId) || boundSourceSceneId !== sourceSceneId
      || !asset || asset.kind !== "scene" || asset.name !== name) {
      return invalid(bindingPath, "does not match the unique source occurrence and exact scene catalog identity");
    }
    sourceSceneIds.add(sourceSceneId);
    return {
      sceneId: assetId,
      emotion: text(intent.emotion, `${path}.emotion`),
      shotIntent: text(intent.shotIntent, `${path}.shotIntent`),
      spatial: text(intent.spatial, `${path}.spatial`),
    };
  });
}

function mapDerivedAssets(
  value: unknown,
  catalog: ReadonlyMap<string, ChapterGenerationAsset>,
): ScriptPlan["derivedAssetPlan"] {
  const disposition = record(value, "derivedAssets");
  if (disposition.mode === "none") {
    record(disposition, "derivedAssets", ["mode", "reason"]);
    text(disposition.reason, "derivedAssets.reason");
    return [];
  }
  if (disposition.mode !== "mapped") return invalid("derivedAssets.mode", "must explicitly be none or mapped");
  record(disposition, "derivedAssets", ["mode", "items"]);
  const parentStates = new Set<string>();
  return nonemptyArray(disposition.items, "derivedAssets.items").map((item, index) => {
    const path = `derivedAssets.items[${index}]`;
    const derived = record(item, path, ["parentAssetId", "parentAssetName", "parentAssetKind", "state", "reason"]);
    const parentAssetId = text(derived.parentAssetId, `${path}.parentAssetId`);
    const name = text(derived.parentAssetName, `${path}.parentAssetName`);
    const kind = assetKind(derived.parentAssetKind, `${path}.parentAssetKind`);
    const state = text(derived.state, `${path}.state`);
    const reason = text(derived.reason, `${path}.reason`);
    const parent = catalog.get(parentAssetId);
    const parentState = JSON.stringify([parentAssetId, state]);
    if (!parent || parent.name !== name || parent.kind !== kind || parentStates.has(parentState)) {
      return invalid(path, "has an unmatched parent identity or duplicate parent and exact state");
    }
    parentStates.add(parentState);
    return { parentAssetId, state, reason };
  });
}

/** Constructs only new native values; never reads inventory or saves an agent work entry. */
export function buildChapterGenerationScriptPlan(input: ChapterGenerationScriptPlanInput): ScriptPlan {
  const raw = record(input, "input", [
    "planId", "episodeId", "sourceIdentity", "screenplayText", "scriptDraft", "fields", "sceneBindings", "assets", "derivedAssets",
  ]);
  const planId = text(raw.planId, "planId");
  const episodeId = text(raw.episodeId, "episodeId");
  const source = record(raw.sourceIdentity, "sourceIdentity", ["sourceId", "revision"]);
  const sourceId = text(source.sourceId, "sourceIdentity.sourceId");
  const revision = positiveInteger(source.revision, "sourceIdentity.revision");
  const screenplayText = text(raw.screenplayText, "screenplayText");
  const work = record(raw.scriptDraft, "scriptDraft");
  const entryId = text(work.id, "scriptDraft.id");
  const createdAt = positiveInteger(work.createdAt, "scriptDraft.createdAt");
  const updatedAt = positiveInteger(work.updatedAt, "scriptDraft.updatedAt");
  if (planId === entryId || work.key !== "scriptDraft" || work.episodeId !== episodeId
    || work.sourceId !== sourceId || work.revision !== revision || work.data !== screenplayText || createdAt > updatedAt) {
    return invalid("scriptDraft", "does not match the plan, chapter, source, exact text or time anchors");
  }
  const fields = record(raw.fields, "fields", [
    "theme", "visualStyle", "narrativeRhythm", "sceneIntents", "soundDirection", "transitions",
  ]);
  const catalog = buildAssetCatalog(raw.assets);
  const sceneIntents = mapSceneIntents(fields.sceneIntents, raw.sceneBindings, catalog);
  return {
    id: planId,
    episodeId,
    sourceId,
    revision,
    scriptFingerprint: scriptPlanSourceFingerprint(episodeId, screenplayText),
    sourceScript: { entryId, updatedAt },
    theme: text(fields.theme, "fields.theme"),
    visualStyle: text(fields.visualStyle, "fields.visualStyle"),
    narrativeRhythm: text(fields.narrativeRhythm, "fields.narrativeRhythm"),
    sceneIntents,
    soundDirection: text(fields.soundDirection, "fields.soundDirection"),
    transitions: text(fields.transitions, "fields.transitions"),
    derivedAssetPlan: mapDerivedAssets(raw.derivedAssets, catalog),
  };
}
