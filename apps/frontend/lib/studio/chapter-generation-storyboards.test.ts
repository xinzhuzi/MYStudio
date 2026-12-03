import { describe, expect, it } from "vitest";
import { buildChapterGenerationStoryboards, type ChapterGenerationStoryboardInput } from "./chapter-generation-storyboards";
import type { StoryboardTableRow } from "./storyboard-table";

function fixture(): ChapterGenerationStoryboardInput {
  const row: StoryboardTableRow = {
    index: 1, sceneIndex: 1, scene: "fixture山门", description: "甲收剑，望向门外。",
    duration: 6, shotSize: "中景", cameraMove: "固定", action: "甲收剑后停住。",
    orientation: "面朝门外", spatialRelation: "甲在门内", emotion: "克制",
    lines: "旁白：风停了。\n甲：走。", speechMode: "spoken", sound: "风声渐止",
    associateAssetsNames: ["fixture山门", "甲", "剑"], associateAssetsIds: ["scene-fixture", "char-asset-fixture", "prop-fixture"],
    sourceEvidence: { source: "fixture", scene: { index: 1, name: "fixture山门" } },
    shotSemantics: { sceneViewpointId: "view-fixture", personFree: false,
      visibleCharacters: [{ name: "甲", position: "门内", orientation: "面向门外", actionIn: "持剑", actionOut: "收剑停住" }],
      visibleProps: [{ name: "剑", position: "甲手中", state: "收鞘" }], actionIn: "持剑", actionOut: "停住" },
  };
  const second: StoryboardTableRow = { ...structuredClone(row), index: 2, duration: 4,
    description: "空门外的尘土落下。", action: "尘土落下。", lines: "无有词声", speechMode: "none",
    associateAssetsNames: ["fixture山门"], associateAssetsIds: ["scene-fixture"],
    shotSemantics: { sceneViewpointId: "view-fixture", personFree: true, visibleCharacters: [], visibleProps: [], actionIn: "尘土扬起", actionOut: "尘土落下" },
  };
  return {
    episodeId: "chapter-fixture", sourceIdentity: { sourceId: "source-fixture", revision: 2 },
    screenplayText: "fixture原始剧本，逐字保留。",
    scriptDraft: { id: "work-fixture-new", key: "scriptDraft", episodeId: "chapter-fixture", data: "fixture原始剧本，逐字保留。",
      sourceId: "source-fixture", revision: 2, createdAt: 100, updatedAt: 200 },
    expectedShotCount: 2,
    scenes: [{ index: 1, name: "fixture山门", durationSeconds: 10, assetId: "scene-fixture", viewpointIds: ["view-fixture"] }],
    assets: [{ assetId: "scene-fixture", name: "fixture山门", kind: "scene" },
      { assetId: "char-asset-fixture", name: "甲", kind: "character" }, { assetId: "prop-fixture", name: "剑", kind: "prop" }],
    characters: [{ characterId: "voice-character-fixture", name: "甲", aliases: [] }],
    shots: [
      { row: Object.assign(row, { audioRef: "old-fixture-audio", selectedVideoId: "old-fixture-video" }),
        assetBindings: [{ assetId: "scene-fixture", name: "fixture山门", kind: "scene", slot: 1 },
          { assetId: "char-asset-fixture", name: "甲", kind: "character", slot: 2 },
          { assetId: "prop-fixture", name: "剑", kind: "prop", slot: 3 }] },
      { row: second, assetBindings: [{ assetId: "scene-fixture", name: "fixture山门", kind: "scene", slot: 1 }] },
    ],
  };
}

describe("mapped chapter generation storyboard constructor", () => {
  it("builds fresh formally anchored speech and silent objects without mutating mapped inputs", () => {
    const input = fixture();
    const before = structuredClone(input);
    const items = buildChapterGenerationStoryboards(input);
    expect(items).toHaveLength(2);
    expect(items.map((item) => item.duration)).toEqual([6, 4]);
    expect(items.map((item) => item.sourceScript)).toEqual([
      { entryId: "work-fixture-new", updatedAt: 200 }, { entryId: "work-fixture-new", updatedAt: 200 },
    ]);
    expect(items[0].speechUtterances?.map(({ speakerId, text }) => ({ speakerId, text }))).toEqual([
      { speakerId: "narrator", text: "风停了。" }, { speakerId: "character:voice-character-fixture", text: "走。" },
    ]);
    expect(items[1].speechMode).toBe("none");
    expect(items[1].speechUtterances).toBeUndefined();
    expect(items[1].ttsSpokenText).toBeUndefined();
    expect(items[0].assetBindings).toEqual(input.shots[0].assetBindings);
    expect(items[0].shotSemantics?.shotSize).toBe("中景");
    expect(items.every((item) => item.state === "idle" && item.trackId === "")).toBe(true);
    expect(JSON.stringify(items)).not.toContain("old-fixture-");
    expect(input).toEqual(before);
  });

  it("preserves formal semantic shot-size and camera-move fallbacks", () => {
    const input = fixture();
    input.shots[0].row.shotSize = "";
    input.shots[0].row.cameraMove = "";
    input.shots[0].row.shotSemantics!.shotSize = "特写";
    input.shots[0].row.shotSemantics!.cameraMove = "缓推";
    const [item] = buildChapterGenerationStoryboards(input);
    expect(item.shotSemantics?.shotSize).toBe("特写");
    expect(item.shotSemantics?.cameraMove).toBe("缓推");
  });

  it("isolates returned nested objects from input and sibling shots", () => {
    const input = fixture();
    const before = structuredClone(input);
    const items = buildChapterGenerationStoryboards(input);
    items[0].shotSemantics!.visibleCharacters[0].name = "output-only-fixture";
    items[0].assetBindings![0].name = "output-only-fixture";
    items[0].assetIds![0] = "output-only-fixture";
    items[0].associateAssetsNames![0] = "output-only-fixture";
    items[0].sourceEvidence!.scene!.name = "output-only-fixture";
    items[0].sourceScript!.entryId = "output-only-fixture";
    expect(items[1].sourceScript).toEqual({ entryId: "work-fixture-new", updatedAt: 200 });
    expect(input).toEqual(before);
  });

  function replaceBindings(input: ChapterGenerationStoryboardInput, bindings: ChapterGenerationStoryboardInput["shots"][number]["assetBindings"]) {
    input.shots[0].assetBindings = bindings;
    input.shots[0].row.associateAssetsIds = bindings.map((item) => item.assetId);
    input.shots[0].row.associateAssetsNames = bindings.map((item) => item.name);
  }
  const reviewCases: Array<[string, (input: ChapterGenerationStoryboardInput) => void]> = [
    ["blank voice identity", (input) => { input.characters[0].characterId = ""; }],
    ["duplicate voice identity", (input) => { input.characters = [...input.characters, { ...input.characters[0], name: "乙" }]; }],
    ["blank voice alias", (input) => { input.characters[0].aliases = [" "]; }],
    ["sparse viewpoint list", (input) => { const ids = ["view-fixture"]; ids.length = 2; input.scenes[0].viewpointIds = ids; }],
    ["wrong reference kind order", (input) => { replaceBindings(input, [...input.shots[0].assetBindings].reverse().map((item, index) => ({ ...item, slot: index + 1 }))); }],
    ["wrong within-kind catalog order", (input) => {
      input.assets = [...input.assets, { assetId: "prop-second-fixture", name: "玉佩", kind: "prop" }];
      input.shots[0].row.shotSemantics!.visibleProps.push({ name: "玉佩", position: "甲腰侧", state: "悬挂" });
      replaceBindings(input, [...input.shots[0].assetBindings.slice(0, 2),
        { assetId: "prop-second-fixture", name: "玉佩", kind: "prop", slot: 3 },
        { ...input.shots[0].assetBindings[2], slot: 4 }]);
    }],
    ["equal-length offscreen substitution", (input) => {
      input.assets = [...input.assets, { assetId: "prop-offscreen-fixture", name: "灯", kind: "prop" }];
      replaceBindings(input, [...input.shots[0].assetBindings.slice(0, 2),
        { assetId: "prop-offscreen-fixture", name: "灯", kind: "prop", slot: 3 }]);
    }],
    ["invalid semantic shot-size type", (input) => { input.shots[0].row.shotSemantics!.shotSize = 1 as unknown as string; }],
    ["inverted work timestamps", (input) => { input.scriptDraft.createdAt = 201; }],
    ["duplicate scene", (input) => { input.scenes = [...input.scenes, structuredClone(input.scenes[0])]; }],
    ["duplicate viewpoint", (input) => { input.scenes[0].viewpointIds = ["view-fixture", "view-fixture"]; }],
    ["nonfinite duration", (input) => { input.shots[0].row.duration = Number.POSITIVE_INFINITY; }],
    ["unlabelled speech", (input) => { input.shots[0].row.lines = "风停了。"; }],
    ["unknown speaker", (input) => { input.shots[0].row.lines = "未登记者：走。"; }],
    ["words in explicit silent shot", (input) => { input.shots[1].row.lines = "甲：走。"; }],
  ];
  it.each(reviewCases)("rejects %s from independent review", (_name, mutate) => {
    const input = fixture();
    mutate(input);
    expect(() => buildChapterGenerationStoryboards(input)).toThrow();
  });

  const invalidSemantics: Array<[string, (input: ChapterGenerationStoryboardInput) => void]> = [
    ["missing semantics", (input) => { input.shots[0].row.shotSemantics = undefined; }],
    ["person-free contradiction", (input) => { input.shots[0].row.shotSemantics!.personFree = true; }],
    ["duplicate props", (input) => { input.shots[0].row.shotSemantics!.visibleProps.push({ ...input.shots[0].row.shotSemantics!.visibleProps[0] }); }],
    ["blank viewpoint", (input) => { input.shots[0].row.shotSemantics!.sceneViewpointId = " "; }],
    ["unmapped viewpoint", (input) => { input.shots[0].row.shotSemantics!.sceneViewpointId = "foreign-view-fixture"; }],
  ];
  it.each(invalidSemantics)("rejects %s before converting a manually constructed row", (_name, mutate) => {
    const input = fixture();
    mutate(input);
    expect(() => buildChapterGenerationStoryboards(input)).toThrow(/分镜 1/);
  });

  const invalidAssets: Array<[string, (input: ChapterGenerationStoryboardInput) => void]> = [
    ["empty catalog", (input) => { input.assets = []; }],
    ["duplicate catalog id", (input) => { input.assets = [...input.assets, { ...input.assets[0] }]; }],
    ["blank catalog name", (input) => { input.assets[0].name = " "; }],
    ["wrong catalog kind", (input) => { input.assets[0].kind = "prop"; }],
    ["foreign scene asset", (input) => { input.scenes[0].assetId = "foreign-scene-fixture"; }],
    ["scene asset wrong name", (input) => { input.assets[0].name = "foreign-scene-fixture"; }],
    ["missing bindings", (input) => { input.shots[0].assetBindings = []; }],
    ["unknown binding", (input) => { input.shots[0].assetBindings[0].assetId = "unknown-fixture"; }],
    ["binding name drift", (input) => { input.shots[0].assetBindings[0].name = "foreign-scene-fixture"; }],
    ["binding kind drift", (input) => { input.shots[0].assetBindings[0].kind = "prop"; }],
    ["zero slot", (input) => { input.shots[0].assetBindings[0].slot = 0; }],
    ["duplicate slot", (input) => { input.shots[0].assetBindings[1].slot = 1; }],
    ["reordered slots", (input) => { input.shots[0].assetBindings = [...input.shots[0].assetBindings].reverse(); }],
    ["duplicate binding", (input) => { input.shots[0].assetBindings = [...input.shots[0].assetBindings, { ...input.shots[0].assetBindings[0], slot: 4 }]; }],
    ["missing visible character", (input) => { input.shots[0].assetBindings = input.shots[0].assetBindings.filter((item) => item.kind !== "character"); }],
    ["missing visible prop", (input) => { input.shots[0].assetBindings = input.shots[0].assetBindings.slice(0, 2); }],
    ["offscreen character binding", (input) => { input.shots[1].assetBindings = [...input.shots[1].assetBindings, { ...input.shots[0].assetBindings[1], slot: 2 }]; }],
    ["offscreen prop binding", (input) => { input.shots[1].assetBindings = [...input.shots[1].assetBindings, { ...input.shots[0].assetBindings[2], slot: 2 }]; }],
    ["row asset ids drift", (input) => { input.shots[0].row.associateAssetsIds[0] = "foreign-scene-fixture"; }],
    ["row asset names drift", (input) => { input.shots[0].row.associateAssetsNames[0] = "foreign-scene-fixture"; }],
    ["row asset list omission", (input) => { input.shots[0].row.associateAssetsIds.pop(); }],
  ];
  it.each(invalidAssets)("rejects %s before accepting formal asset bindings", (_name, mutate) => {
    const input = fixture();
    mutate(input);
    expect(() => buildChapterGenerationStoryboards(input)).toThrow();
  });

  const invalidInput: Array<[string, (input: ChapterGenerationStoryboardInput) => void]> = [
    ["wrong work key", (input) => { input.scriptDraft.key = "directorPlan"; }],
    ["foreign work chapter", (input) => { input.scriptDraft.episodeId = "chapter-other-fixture"; }],
    ["foreign work source", (input) => { input.scriptDraft.sourceId = "source-other-fixture"; }],
    ["foreign work revision", (input) => { input.scriptDraft.revision = 999; }],
    ["changed screenplay bytes", (input) => { input.scriptDraft.data += "\n"; }],
    ["missing work identity", (input) => { input.scriptDraft.id = ""; }],
    ["invalid work timestamp", (input) => { input.scriptDraft.updatedAt = Number.NaN; }],
    ["wrong expected count", (input) => { input.expectedShotCount = 3; }],
    ["missing shot", (input) => { input.shots = input.shots.slice(0, 1); }],
    ["zero duration", (input) => { input.shots[0].row.duration = 0; }],
    ["wrong scene total", (input) => { input.scenes[0].durationSeconds = 999; }],
    ["wrong scene name", (input) => { input.shots[0].row.scene = "foreign-scene-fixture"; }],
    ["wrong scene evidence", (input) => { input.shots[0].row.sourceEvidence!.scene!.index = 2; }],
    ["implicit speech mode", (input) => { input.shots[0].row.speechMode = undefined; }],
    ["spoken placeholder", (input) => { input.shots[0].row.lines = ""; }],
  ];
  it.each(invalidInput)("rejects %s before producing new chapter objects", (_name, mutate) => {
    const input = fixture();
    mutate(input);
    expect(() => buildChapterGenerationStoryboards(input)).toThrow();
  });
});
