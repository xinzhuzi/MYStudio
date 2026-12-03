import { describe, expect, it } from "vitest";
import {
  buildAttributionContextFromState,
  chapterKeyOfDomainItem,
  mergeStudioWorkflowShards,
  planStudioWorkflowShards,
  type StudioWorkflowDomainGeneration,
} from "./studio-workflow-shards";

const inheritedKeys = Object.getOwnPropertyNames(Object.prototype);
const envelopeOf = (state: Record<string, unknown>) => JSON.stringify({ state, version: 10 });

// Unknown persisted keys must remain data, even when named like inherited JS properties.
describe("studio workflow own-key dispatch", () => {
  it.each(inheritedKeys)("does not attribute inherited rule name %s", (key) => {
    const context = buildAttributionContextFromState({});
    expect(chapterKeyOfDomainItem(key, { episodeId: "chapter-fixture" }, context)).toBeNull();
  });

  it.each(inheritedKeys)("round-trips unknown nonempty array %s in core without compaction", (key) => {
    const rows = [{ id: "same", payload: "first" }, { id: "same", payload: "second" }];
    const state = { [key]: rows };
    const plan = planStudioWorkflowShards(envelopeOf(state));
    expect(plan.files).toHaveLength(1);
    expect(plan.files[0].name).toMatch(/^core-[0-9a-f]{8}\.json$/);
    const merged = mergeStudioWorkflowShards(plan.files.map((file) => file.content));
    expect(Object.prototype.hasOwnProperty.call(merged.state, key)).toBe(true);
    expect(merged.state[key]).toEqual(rows);
    expect(Object.getPrototypeOf(merged.state)).toBe(Object.prototype);
  });

  it.each(inheritedKeys)("does not reuse registered-domain cache for unknown key %s", (key) => {
    const rows = [{ id: "new", payload: "current" }];
    const state = { [key]: rows };
    const previous = {
      ref: rows,
      files: [{ name: "cached.json", content: envelopeOf({ cached: true }) }],
    };
    const domainCache = new Map<string, StudioWorkflowDomainGeneration>([[key, previous]]);
    const plan = planStudioWorkflowShards(envelopeOf(state), {
      getLiveState: () => state,
      domainCache,
    });
    expect(plan.stats.reusedDomains).toEqual([]);
    expect(plan.files).toHaveLength(1);
    expect(plan.files[0].name).toMatch(/^core-[0-9a-f]{8}\.json$/);
    const merged = mergeStudioWorkflowShards(plan.files.map((file) => file.content));
    expect(Object.prototype.hasOwnProperty.call(merged.state, key)).toBe(true);
    expect(merged.state[key]).toEqual(rows);
    expect(domainCache.get(key)).toBe(previous);
  });
});

describe("studio workflow __proto__ data preservation", () => {
  it.each([
    { label: "object", value: { retained: "old-reference" } },
    { label: "array", value: ["one", "two"] },
    { label: "null", value: null },
    { label: "string", value: "literal" },
    { label: "number", value: 3 },
    { label: "boolean", value: false },
  ])("keeps $label as an own data property without changing result prototype", ({ value }) => {
    const result = mergeStudioWorkflowShards([envelopeOf({ ["__proto__"]: value })]);
    expect(Object.getOwnPropertyDescriptor(result.state, "__proto__")).toEqual({
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    expect(Object.getPrototypeOf(result.state)).toBe(Object.prototype);
    expect(JSON.parse(JSON.stringify(result.state))).toEqual({ ["__proto__"]: value });
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, "retained")).toBe(false);
  });

  it("retains array concatenation and later scalar overwrite for own __proto__", () => {
    const arrays = mergeStudioWorkflowShards([
      envelopeOf({ ["__proto__"]: [1] }),
      envelopeOf({ ["__proto__"]: [2] }),
    ]);
    expect(Object.getOwnPropertyDescriptor(arrays.state, "__proto__")?.value).toEqual([1, 2]);
    expect(Object.getPrototypeOf(arrays.state)).toBe(Object.prototype);
    const scalar = mergeStudioWorkflowShards([
      envelopeOf({ ["__proto__"]: [1] }),
      envelopeOf({ ["__proto__"]: "last" }),
    ]);
    expect(Object.getOwnPropertyDescriptor(scalar.state, "__proto__")?.value).toBe("last");
    expect(Object.getPrototypeOf(scalar.state)).toBe(Object.prototype);
  });
});


describe("studio workflow mixed own-key boundary", () => {
  it("keeps oversized unknown arrays atomic while registered domains retain routing and cache reuse", () => {
    const rows = [
      { id: "same", payload: "A".repeat(128) },
      { id: "same", payload: "B".repeat(128) },
    ];
    const state = {
      ["__proto__"]: rows,
      constructor: rows,
      novelChapters: [{ id: "chapter-full", sourceText: "text" }, { id: "chapter-slim" }],
      storyboards: [{ id: "shot", episodeId: "chapter-full" }],
      materials: [{ id: "material" }],
    };
    const domainCache = new Map<string, StudioWorkflowDomainGeneration>();
    const options = { limitBytes: 256, getLiveState: () => state, domainCache, emitChapterIndex: true };
    const value = envelopeOf(state);
    const first = planStudioWorkflowShards(value, options);
    const second = planStudioWorkflowShards(value, options);
    expect(second.stats.reusedDomains.sort()).toEqual(["materials", "novelChapters", "storyboards"]);
    expect(second.manifest).toEqual(first.manifest);
    expect(second.files).toEqual(first.files);
    expect(first.manifest.chapterIndex).toEqual([{ id: "chapter-full" }, { id: "chapter-slim" }]);
    expect(first.manifest.activeChapterId).toBe("chapter-full");
    expect(first.manifest.shards.some((name) => name.startsWith("chapters/chapter-full/storyboards-"))).toBe(true);
    expect(first.manifest.shards.some((name) => name.startsWith("chapters/chapter-slim/"))).toBe(false);
    expect(first.manifest.shards.some((name) => /^materials-[0-9a-f]{8}\.json$/.test(name))).toBe(true);
    for (const key of ["__proto__", "constructor"]) {
      const containing = second.files.filter((file) => Object.prototype.hasOwnProperty.call(JSON.parse(file.content).state, key));
      expect(containing).toHaveLength(1);
      const file = containing[0];
      expect(file.name.startsWith("core-")).toBe(true);
      expect(new TextEncoder().encode(file.content).length).toBeGreaterThan(options.limitBytes);
      expect(first.oversizedFiles.some((base) => file.name.startsWith(base))).toBe(true);
      expect(JSON.parse(file.content).state[key]).toEqual(rows);
    }
    const merged = mergeStudioWorkflowShards(second.files.map((file) => file.content));
    expect(merged.state["__proto__"]).toEqual(rows);
    expect(merged.state.constructor).toEqual(rows);
    expect(merged.state.novelChapters).toEqual([state.novelChapters[0]]);
    expect(merged.state.storyboards).toEqual(state.storyboards);
    expect(merged.state.materials).toEqual(state.materials);
    expect(Object.getPrototypeOf(merged.state)).toBe(Object.prototype);
    const context = buildAttributionContextFromState(state);
    expect(chapterKeyOfDomainItem("storyboards", state.storyboards[0], context)).toBe("chapter-full");
  });
});
