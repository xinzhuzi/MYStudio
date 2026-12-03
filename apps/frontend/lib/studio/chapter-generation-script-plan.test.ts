import { describe, expect, it } from "vitest";
import { buildChapterGenerationScriptPlan, type ChapterGenerationScriptPlanInput } from "./chapter-generation-script-plan";

const screenplay = "  第一幕\n甲：留在背光处。\n ";
const longTheme = `  ${"背光中仍留暖色。".repeat(120)}\n主题末行  `;

function fixture(): ChapterGenerationScriptPlanInput {
  return {
    planId: "plan-fixture-new",
    episodeId: "chapter-fixture",
    sourceIdentity: { sourceId: "source-fixture", revision: 2 },
    screenplayText: screenplay,
    scriptDraft: {
      id: "work-fixture-new", key: "scriptDraft", episodeId: "chapter-fixture",
      sourceId: "source-fixture", revision: 2, data: screenplay, createdAt: 100, updatedAt: 200,
      reviewTarget: { entryId: "old-review-target", updatedAt: 50 },
    },
    fields: {
      theme: longTheme,
      visualStyle: "  水墨\r\n侧逆光、暗部留纹理。  ",
      narrativeRhythm: "\t先停两拍。\n再由静入动。\n",
      sceneIntents: [
        { sceneId: "source-scene-1", emotion: "  克制\n不释怀 ", shotIntent: "先近后远\n保持背光", spatial: "门内\t朝门外  " },
        { sceneId: "source-scene-2", emotion: "余悸", shotIntent: "固定\n逆光不变", spatial: "仍在同一门内" },
      ],
      soundDirection: "  风声\n渐止，保留呼吸。\t",
      transitions: "\n硬切后停顿。  ",
    },
    sceneBindings: [
      { sourceSceneId: "source-scene-1", assetId: "scene-fixture", name: "fixture山门" },
      { sourceSceneId: "source-scene-2", assetId: "scene-fixture", name: "fixture山门" },
    ],
    assets: [
      { assetId: "scene-fixture", name: "fixture山门", kind: "scene" },
      { assetId: "character-fixture", name: "甲", kind: "character" },
      { assetId: "prop-fixture", name: "灯", kind: "prop" },
    ],
    derivedAssets: { mode: "none", reason: "  本次明确无衍生资产。\n" },
  };
}

describe("chapter generation ScriptPlan constructor", () => {
  it("preserves exact formal text and repeated source scenes in a fresh native whitelist", () => {
    const input = fixture();
    const before = structuredClone(input);
    expect(buildChapterGenerationScriptPlan(input)).toEqual({
      id: "plan-fixture-new", episodeId: "chapter-fixture", sourceId: "source-fixture", revision: 2,
      scriptFingerprint: '{"episodeId":"chapter-fixture","scriptText":"  第一幕\\n甲：留在背光处。\\n "}',
      sourceScript: { entryId: "work-fixture-new", updatedAt: 200 },
      theme: longTheme,
      visualStyle: "  水墨\r\n侧逆光、暗部留纹理。  ",
      narrativeRhythm: "\t先停两拍。\n再由静入动。\n",
      sceneIntents: [
        { sceneId: "scene-fixture", emotion: "  克制\n不释怀 ", shotIntent: "先近后远\n保持背光", spatial: "门内\t朝门外  " },
        { sceneId: "scene-fixture", emotion: "余悸", shotIntent: "固定\n逆光不变", spatial: "仍在同一门内" },
      ],
      soundDirection: "  风声\n渐止，保留呼吸。\t",
      transitions: "\n硬切后停顿。  ",
      derivedAssetPlan: [],
    });
    expect(input).toEqual(before);
  });

  const anchorCases: Array<[string, (input: ChapterGenerationScriptPlanInput) => void]> = [
    ["blank plan ID", (input) => { input.planId = " "; }],
    ["nonstring plan ID", (input) => { Object.assign(input, { planId: 4 }); }],
    ["plan ID equal to work ID", (input) => { input.planId = input.scriptDraft.id; }],
    ["blank chapter ID", (input) => { input.episodeId = "\t"; }],
    ["nonstring chapter ID", (input) => { Object.assign(input, { episodeId: 1 }); }],
    ["null source identity", (input) => { Object.assign(input, { sourceIdentity: null }); }],
    ["blank source ID", (input) => { input.sourceIdentity.sourceId = ""; }],
    ["nonstring source ID", (input) => { Object.assign(input.sourceIdentity, { sourceId: {} }); }],
    ["source metadata in the new identity protocol", (input) => { Object.assign(input.sourceIdentity, { reviewTarget: {} }); }],
    ["zero revision", (input) => { input.sourceIdentity.revision = 0; }],
    ["negative revision", (input) => { input.sourceIdentity.revision = -1; }],
    ["fractional revision", (input) => { input.sourceIdentity.revision = 1.5; }],
    ["unsafe revision", (input) => { input.sourceIdentity.revision = Number.MAX_SAFE_INTEGER + 1; }],
    ["nonfinite revision", (input) => { input.sourceIdentity.revision = Number.NaN; }],
    ["nonnumber revision", (input) => { Object.assign(input.sourceIdentity, { revision: "2" }); }],
    ["blank screenplay", (input) => { input.screenplayText = " \n\t"; }],
    ["nonstring screenplay", (input) => { Object.assign(input, { screenplayText: 8 }); }],
    ["different screenplay bytes", (input) => { input.screenplayText += " "; }],
    ["null work", (input) => { Object.assign(input, { scriptDraft: null }); }],
    ["wrong work key", (input) => { input.scriptDraft.key = "directorPlan"; }],
    ["blank work ID", (input) => { input.scriptDraft.id = ""; }],
    ["wrong work chapter", (input) => { input.scriptDraft.episodeId = "other-chapter"; }],
    ["wrong work source", (input) => { input.scriptDraft.sourceId = "other-source"; }],
    ["wrong work revision", (input) => { input.scriptDraft.revision = 3; }],
    ["wrong work text", (input) => { input.scriptDraft.data = screenplay.trim(); }],
    ["zero creation time", (input) => { input.scriptDraft.createdAt = 0; }],
    ["fractional creation time", (input) => { input.scriptDraft.createdAt = 1.5; }],
    ["inverted work times", (input) => { input.scriptDraft.createdAt = 201; }],
    ["zero update time", (input) => { input.scriptDraft.updatedAt = 0; }],
    ["unsafe update time", (input) => { input.scriptDraft.updatedAt = Number.MAX_SAFE_INTEGER + 1; }],
    ["nonfinite update time", (input) => { input.scriptDraft.updatedAt = Number.POSITIVE_INFINITY; }],
    ["nonnumber update time", (input) => { Object.assign(input.scriptDraft, { updatedAt: "200" }); }],
  ];

  it.each(anchorCases)("rejects %s", (_name, mutate) => {
    const input = fixture();
    mutate(input);
    expect(() => buildChapterGenerationScriptPlan(input)).toThrow(/Invalid ScriptPlan input/);
  });

  const mappingCases: Array<[string, (input: ChapterGenerationScriptPlanInput) => void]> = [
    ["null formal fields", (input) => { Object.assign(input, { fields: null }); }],
    ["unknown formal field", (input) => { Object.assign(input.fields, { lighting: "old-lighting" }); }],
    ["no scene intents", (input) => { input.fields.sceneIntents = []; }],
    ["null scene intents", (input) => { Object.assign(input.fields, { sceneIntents: null }); }],
    ["sparse scene intents", (input) => { input.fields.sceneIntents.length = 3; }],
    ["null scene intent", (input) => { Object.assign(input.fields.sceneIntents, { 0: null }); }],
    ["unknown scene intent key", (input) => { Object.assign(input.fields.sceneIntents[0], { lighting: "old-lighting" }); }],
    ["no scene bindings", (input) => { input.sceneBindings = []; }],
    ["null scene bindings", (input) => { Object.assign(input, { sceneBindings: null }); }],
    ["sparse scene bindings", (input) => { const bindings = [...input.sceneBindings]; bindings.length = 3; input.sceneBindings = bindings; }],
    ["null scene binding", (input) => { Object.assign(input.sceneBindings, { 0: null }); }],
    ["extra scene binding", (input) => { input.sceneBindings = [...input.sceneBindings, { sourceSceneId: "extra", assetId: "scene-fixture", name: "fixture山门" }]; }],
    ["missing scene binding", (input) => { input.sceneBindings = input.sceneBindings.slice(0, 1); }],
    ["reordered source coverage", (input) => { input.sceneBindings = [...input.sceneBindings].reverse(); }],
    ["duplicate source scene key", (input) => {
      input.fields.sceneIntents[1].sceneId = "source-scene-1";
      input.sceneBindings = [input.sceneBindings[0], { ...input.sceneBindings[1], sourceSceneId: "source-scene-1" }];
    }],
    ["unknown source scene key", (input) => { input.fields.sceneIntents[0].sceneId = "other-source-scene"; }],
    ["blank binding source key", (input) => { Object.assign(input.sceneBindings[0], { sourceSceneId: " " }); }],
    ["unknown real scene ID", (input) => { Object.assign(input.sceneBindings[0], { assetId: "unknown-scene" }); }],
    ["name-only scene fallback", (input) => { Object.assign(input.sceneBindings[0], { assetId: "" }); }],
    ["scene name normalization", (input) => { Object.assign(input.sceneBindings[0], { name: "fixture山门 " }); }],
    ["character asset in scene binding", (input) => { Object.assign(input.sceneBindings[0], { assetId: "character-fixture", name: "甲" }); }],
    ["unknown binding key", (input) => { Object.assign(input.sceneBindings[0], { workflowId: "old-workflow" }); }],
    ["null catalog", (input) => { Object.assign(input, { assets: null }); }],
    ["empty catalog", (input) => { input.assets = []; }],
    ["sparse catalog", (input) => { const assets = [...input.assets]; assets.length = 4; input.assets = assets; }],
    ["null catalog item", (input) => { Object.assign(input.assets, { 0: null }); }],
    ["unknown catalog key", (input) => { Object.assign(input.assets[0], { imageWorkflowId: "old-workflow" }); }],
    ["blank catalog ID", (input) => { Object.assign(input.assets[0], { assetId: " " }); }],
    ["blank catalog name", (input) => { Object.assign(input.assets[0], { name: " " }); }],
    ["unrecognized catalog kind", (input) => { Object.assign(input.assets[0], { kind: "location" }); }],
    ["duplicate exact catalog ID", (input) => { input.assets = [...input.assets, { assetId: "scene-fixture", name: "别名", kind: "prop" }]; }],
  ];
  for (const field of ["theme", "visualStyle", "narrativeRhythm", "soundDirection", "transitions"] as const) {
    for (const [label, value] of [["blank", " \n\t"], ["nonstring", 2]] as const) {
      mappingCases.push([`${label} ${field}`, (input) => { Object.assign(input.fields, { [field]: value }); }]);
    }
  }
  for (const field of ["sceneId", "emotion", "shotIntent", "spatial"] as const) {
    for (const [label, value] of [["blank", " \n\t"], ["nonstring", 2]] as const) {
      mappingCases.push([`${label} scene intent ${field}`, (input) => { Object.assign(input.fields.sceneIntents[0], { [field]: value }); }]);
    }
  }
  it.each(mappingCases)("rejects %s", (_name, mutate) => {
    const input = fixture();
    mutate(input);
    expect(() => buildChapterGenerationScriptPlan(input)).toThrow(/Invalid ScriptPlan input/);
  });

  it("keeps returned nested values isolated from input, other occurrences and later calls", () => {
    const input = fixture();
    const before = structuredClone(input);
    const first = buildChapterGenerationScriptPlan(input);
    const second = buildChapterGenerationScriptPlan(input);
    expect(first).not.toBe(second);
    expect(first.sourceScript).not.toBe(second.sourceScript);
    expect(first.sceneIntents).not.toBe(second.sceneIntents);
    expect(first.sceneIntents[0]).not.toBe(first.sceneIntents[1]);
    first.sceneIntents[0].emotion = "output-only";
    if (!first.sourceScript) throw new Error("Expected sourceScript anchor");
    first.sourceScript.entryId = "output-only";
    first.derivedAssetPlan.push({ parentAssetId: "output-only", state: "changed", reason: "test" });
    expect(first.sceneIntents[1].emotion).toBe("余悸");
    expect(second.sceneIntents[0].emotion).toBe("  克制\n不释怀 ");
    expect(second.sourceScript).toEqual({ entryId: "work-fixture-new", updatedAt: 200 });
    expect(second.derivedAssetPlan).toEqual([]);
    expect(input).toEqual(before);
  });

  function mappedFixture(): ChapterGenerationScriptPlanInput {
    const input = fixture();
    input.derivedAssets = { mode: "mapped", items: [
      { parentAssetId: "character-fixture", parentAssetName: "甲", parentAssetKind: "character", state: "  衣角湿透\n", reason: "雨中归来\t" },
      { parentAssetId: "character-fixture", parentAssetName: "甲", parentAssetKind: "character", state: "战后", reason: "  下一场状态。 " },
      { parentAssetId: "scene-fixture", parentAssetName: "fixture山门", parentAssetKind: "scene", state: "夜间背光", reason: "转入夜景" },
      { parentAssetId: "prop-fixture", parentAssetName: "灯", parentAssetKind: "prop", state: "熄灭", reason: "风止前灯灭" },
    ] };
    return input;
  }

  it("maps exact derived states from every supported parent kind using fresh whitelisted rows", () => {
    const input = mappedFixture();
    const before = structuredClone(input);
    const plan = buildChapterGenerationScriptPlan(input);
    expect(plan.derivedAssetPlan).toEqual([
      { parentAssetId: "character-fixture", state: "  衣角湿透\n", reason: "雨中归来\t" },
      { parentAssetId: "character-fixture", state: "战后", reason: "  下一场状态。 " },
      { parentAssetId: "scene-fixture", state: "夜间背光", reason: "转入夜景" },
      { parentAssetId: "prop-fixture", state: "熄灭", reason: "风止前灯灭" },
    ]);
    const other = buildChapterGenerationScriptPlan(input);
    plan.derivedAssetPlan[0].state = "output-only";
    plan.derivedAssetPlan[0].reason = "output-only";
    expect(plan.derivedAssetPlan[1]).toEqual({ parentAssetId: "character-fixture", state: "战后", reason: "  下一场状态。 " });
    expect(other.derivedAssetPlan[0]).toEqual({ parentAssetId: "character-fixture", state: "  衣角湿透\n", reason: "雨中归来\t" });
    expect(input).toEqual(before);
  });

  const derivedCases: Array<[string, (input: ChapterGenerationScriptPlanInput) => void]> = [
    ["missing derived disposition", (input) => { Object.assign(input, { derivedAssets: undefined }); }],
    ["null derived disposition", (input) => { Object.assign(input, { derivedAssets: null }); }],
    ["array derived disposition", (input) => { Object.assign(input, { derivedAssets: [] }); }],
    ["unknown derived mode", (input) => { Object.assign(input.derivedAssets, { mode: "auto" }); }],
    ["empty mapped disposition", (input) => { input.derivedAssets = { mode: "mapped", items: [] }; }],
    ["null mapped items", (input) => { Object.assign(input.derivedAssets, { items: null }); }],
    ["sparse mapped items", (input) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items, { length: 5 }); }],
    ["null mapped item", (input) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items, { 0: null }); }],
    ["none missing reason", (input) => { Object.assign(input, { derivedAssets: { mode: "none" } }); }],
    ["none blank reason", (input) => { input.derivedAssets = { mode: "none", reason: " \n" }; }],
    ["none nonstring reason", (input) => { Object.assign(input, { derivedAssets: { mode: "none", reason: false } }); }],
    ["none with implicit mapped items", (input) => { Object.assign(input, { derivedAssets: { mode: "none", reason: "explicit", items: [] } }); }],
    ["mapped with unknown disposition key", (input) => { Object.assign(input.derivedAssets, { reason: "unexpected" }); }],
    ["unknown parent ID", (input) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items[0], { parentAssetId: "unknown-parent" }); }],
    ["blank parent ID", (input) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items[0], { parentAssetId: " " }); }],
    ["blank parent name", (input) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items[0], { parentAssetName: " " }); }],
    ["wrong exact parent name", (input) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items[0], { parentAssetName: "甲 " }); }],
    ["wrong valid parent kind", (input) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items[0], { parentAssetKind: "prop" }); }],
    ["unrecognized parent kind", (input) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items[0], { parentAssetKind: "voice" }); }],
    ["blank derived state", (input) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items[0], { state: " \n" }); }],
    ["nonstring derived state", (input) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items[0], { state: 1 }); }],
    ["blank derived reason", (input) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items[0], { reason: "\t" }); }],
    ["nonstring derived reason", (input) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items[0], { reason: null }); }],
    ["duplicate parent and exact state", (input) => {
      if (input.derivedAssets.mode === "mapped") input.derivedAssets = { mode: "mapped", items: [
        ...input.derivedAssets.items, { ...input.derivedAssets.items[0], reason: "another reason still duplicates the parent and state" },
      ] };
    }],
  ];
  for (const key of ["imageWorkflowId", "toonflowAssetsId", "toonflowDerivedAssetId"] as const) {
    derivedCases.push([`old derived ${key}`, (input) => {
      if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items[0], { [key]: "old-reference" });
    }]);
  }
  it.each(derivedCases)("rejects %s", (_name, mutate) => {
    const input = mappedFixture();
    mutate(input);
    expect(() => buildChapterGenerationScriptPlan(input)).toThrow(/Invalid ScriptPlan input/);
  });

  function constructUnchecked(value: unknown) {
    return buildChapterGenerationScriptPlan(value as ChapterGenerationScriptPlanInput);
  }

  const malformedRecords: Array<[string, (input: ChapterGenerationScriptPlanInput, value: unknown) => void]> = [
    ["sourceIdentity", (input, value) => { Object.assign(input, { sourceIdentity: value }); }],
    ["scriptDraft", (input, value) => { Object.assign(input, { scriptDraft: value }); }],
    ["fields", (input, value) => { Object.assign(input, { fields: value }); }],
    ["scene intent", (input, value) => { Object.assign(input.fields.sceneIntents, { 0: value }); }],
    ["scene binding", (input, value) => { Object.assign(input.sceneBindings, { 0: value }); }],
    ["catalog item", (input, value) => { Object.assign(input.assets, { 0: value }); }],
    ["derived disposition", (input, value) => { Object.assign(input, { derivedAssets: value }); }],
    ["derived item", (input, value) => { if (input.derivedAssets.mode === "mapped") Object.assign(input.derivedAssets.items, { 0: value }); }],
  ];
  const wrongRecords: Array<[string, unknown]> = [
    ["undefined", undefined], ["null", null], ["array", []], ["boolean", false],
    ["number", 42], ["string", "object"], ["date", new Date(0)], ["function", () => "object"],
  ];
  it.each(wrongRecords)("rejects %s at the top boundary", (_label, value) => {
    expect(() => constructUnchecked(value)).toThrow(/Invalid ScriptPlan input/);
  });
  for (const [path, replace] of malformedRecords) {
    it.each(wrongRecords)(`rejects %s as ${path}`, (_label, value) => {
      const input = mappedFixture();
      replace(input, value);
      expect(() => buildChapterGenerationScriptPlan(input)).toThrow(/Invalid ScriptPlan input/);
    });
  }

  const requiredObjects: Array<[string, (input: ChapterGenerationScriptPlanInput) => object,
    (input: ChapterGenerationScriptPlanInput, value: unknown) => unknown]> = [
    ["input", (input) => input, (_input, value) => value],
    ["sourceIdentity", (input) => input.sourceIdentity, (input, value) => Object.assign(input, { sourceIdentity: value })],
    ["scriptDraft", (input) => input.scriptDraft, (input, value) => Object.assign(input, { scriptDraft: value })],
    ["fields", (input) => input.fields, (input, value) => Object.assign(input, { fields: value })],
    ["scene intent", (input) => input.fields.sceneIntents[0], (input, value) => { Object.assign(input.fields.sceneIntents, { 0: value }); return input; }],
    ["scene binding", (input) => input.sceneBindings[0], (input, value) => { Object.assign(input.sceneBindings, { 0: value }); return input; }],
    ["catalog item", (input) => input.assets[0], (input, value) => { Object.assign(input.assets, { 0: value }); return input; }],
    ["mapped disposition", (input) => input.derivedAssets, (input, value) => Object.assign(input, { derivedAssets: value })],
    ["derived item", (input) => {
      if (input.derivedAssets.mode !== "mapped") throw new Error("Expected mapped fixture");
      return input.derivedAssets.items[0];
    }, (input, value) => {
      if (input.derivedAssets.mode !== "mapped") throw new Error("Expected mapped fixture");
      Object.assign(input.derivedAssets.items, { 0: value }); return input;
    }],
  ];
  for (const [path, get, replace] of requiredObjects) {
    const keys = Object.keys(get(mappedFixture())).filter((key) => key !== "reviewTarget");
    it.each(keys)(`rejects missing ${path}.%s`, (key) => {
      const input = mappedFixture();
      const remaining = Object.fromEntries(Object.entries(get(input)).filter(([name]) => name !== key));
      expect(() => constructUnchecked(replace(input, remaining))).toThrow(/Invalid ScriptPlan input/);
    });
    if (path !== "scriptDraft") {
      it(`rejects hidden and symbol unknown keys on ${path}`, () => {
        for (const key of ["oldHiddenReference", Symbol("oldReference")]) {
          const input = mappedFixture();
          Object.defineProperty(get(input), key, { value: "old", enumerable: false });
          expect(() => buildChapterGenerationScriptPlan(input)).toThrow(/Invalid ScriptPlan input/);
        }
      });
    }
  }

  const arrayContainers: Array<[string, (input: ChapterGenerationScriptPlanInput) => readonly unknown[],
    (input: ChapterGenerationScriptPlanInput, value: unknown) => void]> = [
    ["sceneIntents", (input) => input.fields.sceneIntents, (input, value) => { Object.assign(input.fields, { sceneIntents: value }); }],
    ["sceneBindings", (input) => input.sceneBindings, (input, value) => { Object.assign(input, { sceneBindings: value }); }],
    ["assets", (input) => input.assets, (input, value) => { Object.assign(input, { assets: value }); }],
    ["derived items", (input) => {
      if (input.derivedAssets.mode !== "mapped") throw new Error("Expected mapped fixture");
      return input.derivedAssets.items;
    }, (input, value) => { Object.assign(input.derivedAssets, { items: value }); }],
  ];
  for (const [path, get, replace] of arrayContainers) {
    it.each(wrongRecords.filter(([label]) => label !== "array"))(`rejects %s as ${path}`, (_label, value) => {
      const input = mappedFixture();
      replace(input, value);
      expect(() => buildChapterGenerationScriptPlan(input)).toThrow(/Invalid ScriptPlan input/);
    });
    it(`rejects every sparse slot and decorated arrays in ${path}`, () => {
      const length = get(mappedFixture()).length;
      for (let hole = 0; hole < length; hole += 1) {
        const input = mappedFixture();
        const values = get(input);
        const sparse: unknown[] = [];
        sparse.length = values.length;
        values.forEach((item, index) => { if (index !== hole) sparse[index] = item; });
        replace(input, sparse);
        expect(() => buildChapterGenerationScriptPlan(input)).toThrow(/Invalid ScriptPlan input/);
      }
      const input = mappedFixture();
      Object.assign(get(input), { status: "old-status" });
      expect(() => buildChapterGenerationScriptPlan(input)).toThrow(/Invalid ScriptPlan input/);
    });
  }

  it.each(["id", "sourceScript", "scriptFingerprint", "reviewTarget", "status", "workflowId", "mediaRef", "derivedAssetPlan"])(
    "rejects caller-injected top-level %s", (key) => {
      const input = fixture();
      Object.assign(input, { [key]: "old-reference" });
      expect(() => buildChapterGenerationScriptPlan(input)).toThrow(/Invalid ScriptPlan input/);
    },
  );

  it("accepts native work metadata without copying it and preserves literal padded identities", () => {
    const input = fixture();
    input.planId = " plan-new ";
    input.episodeId = " chapter ";
    input.sourceIdentity.sourceId = " source ";
    Object.assign(input.scriptDraft, {
      id: " work-new ", episodeId: " chapter ", sourceId: " source ", createdAt: 200,
      status: "old-status", imageWorkflowId: "old-workflow", metadata: { untouched: "old-metadata" },
    });
    const before = structuredClone(input);
    const plan = buildChapterGenerationScriptPlan(input);
    expect(plan.id).toBe(" plan-new ");
    expect(plan.episodeId).toBe(" chapter ");
    expect(plan.sourceId).toBe(" source ");
    expect(plan.sourceScript).toEqual({ entryId: " work-new ", updatedAt: 200 });
    expect(JSON.stringify(plan)).not.toContain("old-");
    expect(input).toEqual(before);
  });

  it("resolves exact IDs despite duplicate catalog names and keeps distinct exact derived states", () => {
    const input = fixture();
    input.assets = [...input.assets, { assetId: "scene-other-fixture", name: "fixture山门", kind: "scene" }];
    input.sceneBindings = [input.sceneBindings[0], { ...input.sceneBindings[1], assetId: "scene-other-fixture" }];
    input.derivedAssets = { mode: "mapped", items: [
      { parentAssetId: "scene-fixture", parentAssetName: "fixture山门", parentAssetKind: "scene", state: "夜景", reason: "source" },
      { parentAssetId: "scene-fixture", parentAssetName: "fixture山门", parentAssetKind: "scene", state: " 夜景 ", reason: "literal" },
      { parentAssetId: "scene-other-fixture", parentAssetName: "fixture山门", parentAssetKind: "scene", state: "夜景", reason: "other parent" },
    ] };
    const plan = buildChapterGenerationScriptPlan(input);
    expect(plan.sceneIntents.map((item) => item.sceneId)).toEqual(["scene-fixture", "scene-other-fixture"]);
    expect(plan.derivedAssetPlan.map((item) => [item.parentAssetId, item.state])).toEqual([
      ["scene-fixture", "夜景"], ["scene-fixture", " 夜景 "], ["scene-other-fixture", "夜景"],
    ]);
  });

  it.each([0, 1, 2, 3])("rejects overridden array prototypes at boundary %s", (boundary) => {
    const input = fixture();
    const items = [{ parentAssetId: "prop-fixture", parentAssetName: "灯", parentAssetKind: "prop" as const, state: "点亮", reason: "原定状态" }];
    input.derivedAssets = { mode: "mapped", items };
    const arrays: ReadonlyArray<readonly unknown[]> = [input.fields.sceneIntents, input.sceneBindings, input.assets, items];
    Object.setPrototypeOf(arrays[boundary], Object.assign(Object.create(Array.prototype), {
      map: () => [{ workflowId: "old-reference", sceneId: "forged" }],
    }));
    expect(() => buildChapterGenerationScriptPlan(input)).toThrow(/Invalid ScriptPlan input/);
  });
});
