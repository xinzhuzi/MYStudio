import { describe, expect, it } from "vitest";
import { planStudioWorkflowShards, type StudioWorkflowShardManifest } from "./studio-workflow-shards";
import { retainStudioWorkflowWindowShardReferences } from "./studio-workflow-window-plan";

describe("shared established window shard retention", () => {
  const build = () => planStudioWorkflowShards(JSON.stringify({ state: {
    activeChapterId: "c2", novelChapters: [{ id: "c1", index: 1 }, { id: "c2", index: 2, sourceText: "body" }],
    storyboards: [{ id: "s2", episodeId: "c2" }],
  }, version: 10 }), { emitChapterIndex: true });
  it("preserves other chapter domains and missing active domains, while replacing planned active domains", () => {
    const plan = build(); const original = [...plan.manifest.shards];
    const disk: StudioWorkflowShardManifest = { layout: "studio-workflow-shards-v1", version: 10, shards: [
      "chapters/c1/storyboards-001-aaaaaaaa.json", "chapters/c1/agent-work-data-001-aaaaaaaa.json",
      "chapters/c2/storyboards-001-aaaaaaaa.json", "chapters/c2/agent-work-data-001-aaaaaaaa.json",
      "chapters/c2/novel-chapters-001-aaaaaaaa.json", "old-root.json", original[0],
    ] };
    const before = JSON.stringify(disk); retainStudioWorkflowWindowShardReferences(plan, disk);
    expect(plan.manifest.shards).toEqual([...original,
      "chapters/c1/storyboards-001-aaaaaaaa.json", "chapters/c1/agent-work-data-001-aaaaaaaa.json", "chapters/c2/agent-work-data-001-aaaaaaaa.json"]);
    expect(JSON.stringify(disk)).toBe(before);
  });
  it("is a no-op for null manifests and nonwindowed plans", () => {
    const plan = build(); const before = JSON.stringify(plan); retainStudioWorkflowWindowShardReferences(plan, null); expect(JSON.stringify(plan)).toBe(before);
    delete plan.manifest.chapterIndex;
    retainStudioWorkflowWindowShardReferences(plan, { ...plan.manifest, shards: ["chapters/c3/storyboards-001-aaaaaaaa.json"] });
    expect(plan.manifest.shards).not.toContain("chapters/c3/storyboards-001-aaaaaaaa.json");
  });
});
