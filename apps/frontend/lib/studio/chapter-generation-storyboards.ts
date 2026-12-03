import type { AgentWorkData, StoryboardItem, StudioSourceIdentity } from "@/types/studio";
import type { StoryboardAssetBinding } from "@/types/studio-storyboard-types";
import { isEmptySpeechPlaceholder, splitStoryboardSpeechLine, type VoiceoverCharacterIdentity } from "./chapter-voiceover";
import { parseShotSemantics, toStoryboardItems, type StoryboardTableRow } from "./storyboard-table";

/** Explicit caller-supplied catalog in inventory row order; not an inventory lookup or approval. */
export type ChapterGenerationAsset = Pick<StoryboardAssetBinding, "assetId" | "name" | "kind">;

export interface ChapterGenerationScene {
  index: number;
  name: string;
  durationSeconds: number;
  assetId: string;
  viewpointIds: readonly string[];
}

export interface ChapterGenerationStoryboardInput {
  episodeId: string;
  sourceIdentity: Required<Pick<StudioSourceIdentity, "sourceId" | "revision">>;
  screenplayText: string;
  scriptDraft: AgentWorkData;
  expectedShotCount: number;
  scenes: readonly ChapterGenerationScene[];
  assets: readonly ChapterGenerationAsset[];
  characters: readonly VoiceoverCharacterIdentity[];
  shots: readonly { row: StoryboardTableRow; assetBindings: readonly StoryboardAssetBinding[] }[];
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function assertGenerationInput(input: ChapterGenerationStoryboardInput): void {
  const { sourceIdentity: source, scriptDraft: work } = input;
  if (!nonEmpty(input.episodeId) || !nonEmpty(source.sourceId)
    || !Number.isSafeInteger(source.revision) || source.revision <= 0
    || !nonEmpty(input.screenplayText) || work.key !== "scriptDraft"
    || !nonEmpty(work.id) || work.episodeId !== input.episodeId
    || work.sourceId !== source.sourceId || work.revision !== source.revision
    || work.data !== input.screenplayText || !Number.isSafeInteger(work.updatedAt)
    || work.updatedAt <= 0 || !Number.isSafeInteger(work.createdAt)
    || work.createdAt <= 0 || work.createdAt > work.updatedAt) {
    throw new Error("章代输入的剧本条目、文本或源身份不一致");
  }
  if (!Number.isSafeInteger(input.expectedShotCount) || input.expectedShotCount <= 0
    || !Array.isArray(input.shots) || input.shots.length !== input.expectedShotCount) {
    throw new Error("章代输入镜数与冻结合同不一致");
  }
  if (!Array.isArray(input.scenes) || input.scenes.length === 0) throw new Error("章代输入缺少场次映射");
  const sceneIndexes = new Set<number>();
  for (const scene of input.scenes) {
    if (!scene || !Number.isSafeInteger(scene.index) || scene.index <= 0 || sceneIndexes.has(scene.index)
      || !nonEmpty(scene.name) || !positive(scene.durationSeconds) || !nonEmpty(scene.assetId)
      || !Array.isArray(scene.viewpointIds) || scene.viewpointIds.length === 0
      || Array.from(scene.viewpointIds).some((id) => !nonEmpty(id))
      || new Set(scene.viewpointIds).size !== scene.viewpointIds.length) {
      throw new Error("章代输入场次或视点映射无效");
    }
    sceneIndexes.add(scene.index);
  }
  if (!Array.isArray(input.characters)) throw new Error("章代输入缺少角色声音身份目录");
  const characterIds = new Set<string>();
  for (const character of input.characters) {
    if (!character || !nonEmpty(character.characterId) || !nonEmpty(character.name)
      || characterIds.has(character.characterId) || !Array.isArray(character.aliases)
      || Array.from(character.aliases).some((alias) => !nonEmpty(alias))) {
      throw new Error("章代输入角色声音身份目录含无效或重复条目");
    }
    characterIds.add(character.characterId);
  }
  for (let index = 0; index < input.shots.length; index += 1) {
    const row: StoryboardTableRow | undefined = input.shots[index]?.row;
    if (!row || row.index !== index + 1 || !positive(row.duration)) throw new Error("章代输入镜序或秒数无效");
    const scene = input.scenes.find((item) => item.index === row.sceneIndex);
    if (!scene || row.scene !== scene.name || !nonEmpty(row.sourceEvidence?.source)
      || row.sourceEvidence?.scene?.index !== scene.index || row.sourceEvidence?.scene?.name !== scene.name) {
      throw new Error(`分镜 ${row.index} 场次或来源证据不一致`);
    }
    if (typeof row.lines !== "string" || (row.speechMode !== "spoken" && row.speechMode !== "none")) {
      throw new Error(`分镜 ${row.index} 必须有明确的声音意图`);
    }
    if (row.speechMode === "spoken" && (isEmptySpeechPlaceholder(row.lines) || row.lines.trim() === "无有词声"
      || row.lines.split(/\r?\n/).some((line) => {
        const part = splitStoryboardSpeechLine(line);
        return !nonEmpty(part.label) || isEmptySpeechPlaceholder(part.text) || part.text.trim() === "无有词声";
      }))) {
      throw new Error(`分镜 ${row.index} 有词声音必须逐行提供明确说话人和原词`);
    }
  }
}

function assetCatalog(assets: readonly ChapterGenerationAsset[]): Map<string, ChapterGenerationAsset> {
  if (!Array.isArray(assets) || assets.length === 0) throw new Error("章代输入缺少资产目录");
  const catalog = new Map<string, ChapterGenerationAsset>();
  for (const asset of assets) {
    if (!asset || !nonEmpty(asset.assetId) || !nonEmpty(asset.name)
      || !["scene", "character", "prop"].includes(asset.kind) || catalog.has(asset.assetId)) {
      throw new Error("章代输入资产目录含无效或重复条目");
    }
    catalog.set(asset.assetId, asset);
  }
  return catalog;
}

function assertAssetBindings(
  row: StoryboardTableRow,
  bindings: readonly StoryboardAssetBinding[],
  scene: ChapterGenerationScene,
  catalog: ReadonlyMap<string, ChapterGenerationAsset>,
): void {
  const semantics = row.shotSemantics!;
  const requiredNames = new Set([
    JSON.stringify(["scene", scene.name]),
    ...semantics.visibleCharacters.map((item) => JSON.stringify(["character", item.name])),
    ...semantics.visibleProps.map((item) => JSON.stringify(["prop", item.name])),
  ]);
  if (!Array.isArray(bindings) || bindings.length !== requiredNames.size
    || !Array.isArray(row.associateAssetsIds) || row.associateAssetsIds.length !== bindings.length
    || !Array.isArray(row.associateAssetsNames) || row.associateAssetsNames.length !== bindings.length) {
    throw new Error(`分镜 ${row.index} 资产绑定与可见实体或引用列表不一致`);
  }
  const boundIds = new Set<string>();
  const boundNames = new Set<string>();
  for (let index = 0; index < bindings.length; index += 1) {
    const binding = bindings[index];
    const asset = binding && catalog.get(binding.assetId);
    const key = binding && JSON.stringify([binding.kind, binding.name]);
    if (!binding || !asset || binding.name !== asset.name || binding.kind !== asset.kind
      || binding.slot !== index + 1 || boundIds.has(binding.assetId) || boundNames.has(key)
      || !requiredNames.has(key) || (binding.kind === "scene" && binding.assetId !== scene.assetId)
      || row.associateAssetsIds[index] !== binding.assetId || row.associateAssetsNames[index] !== binding.name) {
      throw new Error(`分镜 ${row.index} 资产身份、参考序号或可见实体绑定不一致`);
    }
    boundIds.add(binding.assetId);
    boundNames.add(key);
  }
  // The formal reference contract sorts by kind, then by inventory row order.
  const orderedIds = (["scene", "character", "prop"] as const).flatMap((kind) =>
    [...catalog.values()].filter((asset) => asset.kind === kind && boundIds.has(asset.assetId)).map((asset) => asset.assetId));
  if (orderedIds.some((id, index) => bindings[index].assetId !== id)) {
    throw new Error(`分镜 ${row.index} 资产参考顺序与场景、角色、道具及目录行序不一致`);
  }
}

/** Build new objects only; this function never reads a Store or commits a work entry. */
export function buildChapterGenerationStoryboards(input: ChapterGenerationStoryboardInput): StoryboardItem[] {
  assertGenerationInput(input);
  const catalog = assetCatalog(input.assets);
  for (const scene of input.scenes) {
    const asset = catalog.get(scene.assetId);
    if (!asset || asset.kind !== "scene" || asset.name !== scene.name) {
      throw new Error(`场 ${scene.index} 场景资产身份不一致`);
    }
  }
  const rows = input.shots.map(({ row, assetBindings }) => {
    if (!row.shotSemantics) throw new Error(`分镜 ${row.index} 缺少出镜语义`);
    const errors: string[] = [];
    const semantics = parseShotSemantics(JSON.stringify(row.shotSemantics), row.index, errors);
    if (!semantics || errors.length) throw new Error(errors.join("；"));
    for (const field of ["shotSize", "cameraMove"] as const) {
      const value = row.shotSemantics[field];
      if (value !== undefined) {
        if (!nonEmpty(value)) throw new Error(`分镜 ${row.index} ${field} 必须是非空文本`);
        semantics[field] = value;
      }
    }
    const scene = input.scenes.find((item) => item.index === row.sceneIndex);
    if (!scene || !scene.viewpointIds.includes(semantics.sceneViewpointId)) {
      throw new Error(`分镜 ${row.index} 视点未在本场映射中`);
    }
    const mappedRow = { ...structuredClone(row), shotSemantics: semantics };
    assertAssetBindings(mappedRow, assetBindings, scene, catalog);
    return mappedRow;
  });
  for (const scene of input.scenes) {
    const sceneRows = rows.filter((row) => row.sceneIndex === scene.index);
    const total = sceneRows.reduce((sum, row) => sum + row.duration, 0);
    if (sceneRows.length === 0 || Math.abs(total - scene.durationSeconds) > 0.000001) {
      throw new Error(`场 ${scene.index} 纸面秒数与冻结合同不一致`);
    }
  }
  const items = toStoryboardItems(rows, input.episodeId, [...input.characters],
    { sourceId: input.sourceIdentity.sourceId, revision: input.sourceIdentity.revision },
    { sourceScript: { entryId: input.scriptDraft.id, updatedAt: input.scriptDraft.updatedAt } });
  return items.map((item, index) => ({ ...structuredClone(item),
    assetBindings: input.shots[index].assetBindings.map(({ assetId, name, kind, slot }) => ({ assetId, name, kind, slot })),
  }));
}
