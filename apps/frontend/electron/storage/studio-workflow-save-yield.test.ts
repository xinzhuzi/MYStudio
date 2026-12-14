// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import type { StudioWorkflowWindowReadResponse, StudioWorkflowWindowSaveRequest } from "../../types/studio-workflow-window";
import { createStudioWorkflowMainSaveService } from "./studio-workflow-main-save";
import { createStudioWorkflowProjectGate, type StudioWorkflowSessionOwner } from "./studio-workflow-project-gate";
import { readStudioWorkflowWindow } from "./studio-workflow-read-window";

const fixtures = createStorageTestFixtures();

/**
 * 足够大的分片库（章数可调）：每章两片（novelChapters 与 storyboards 各按章分片），
 * 一次保存要跨十几遍逐片读，20 毫秒定时器才有机会被数到。只落在测试临时目录。
 */
function bigFixture(chapters: number) {
  const pid = `project-${crypto.randomUUID()}`;
  const root = fs.realpathSync(fixtures.makeDir("workflow-save-yield-"));
  const write = (name: string, value: string) => {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, value);
    return target;
  };
  const novelChapters = Array.from({ length: chapters }, (_, index) => ({
    id: `chapter-${index + 1}`, index: index + 1, title: `chapter ${index + 1}`, sourceText: `body ${index + 1}`,
  }));
  const state = {
    activeChapterId: "chapter-1",
    novelChapters,
    storyboards: novelChapters.map((chapter) => ({ id: `storyboard-${chapter.id}`, episodeId: chapter.id, text: "baseline" })),
    materials: [{ id: "global", text: "shared" }],
  };
  const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 10 }), { emitChapterIndex: true });
  for (const file of plan.files) write(`store/studio-workflow/${file.name}`, file.content);
  write("store/studio-workflow/manifest.json", JSON.stringify(plan.manifest));
  const locations: Record<string, string> = { [pid]: root };
  const allLocations = () => locations;
  const gate = createStudioWorkflowProjectGate(allLocations);
  const service = createStudioWorkflowMainSaveService({ gate, allLocations, yieldSliceMs: 0 });
  let current = true;
  const owner: StudioWorkflowSessionOwner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => current };
  const read = (readId = crypto.randomUUID()) => service.read({ projectId: pid, readId }, owner);
  const request = (response: StudioWorkflowWindowReadResponse, requestId: string): StudioWorkflowWindowSaveRequest => {
    const value = JSON.parse(response.value!);
    value.state.storyboards = [{ id: "storyboard-chapter-1", episodeId: "chapter-1", text: "edited" }];
    return { protocol: 1, projectId: pid, readId: response.readId, sourceToken: response.sourceToken!,
      requestId, predecessorRequestId: null, value: JSON.stringify(value) };
  };
  const disk = () => readStudioWorkflowWindow({ projectId: pid, readId: "verify" }, allLocations);
  return { pid, root, plan, service, owner, read, request, disk };
}

describe("whole save yields to the main loop", { timeout: 120_000 }, () => {
  it("counts a 20 ms timer during a published save and still publishes the edited window", async () => {
    const f = bigFixture(200);
    const response = await f.read();
    const input = f.request(response, "yield-save");
    const ticks: number[] = [];
    const timer = setInterval(() => { ticks.push(performance.now()); }, 20);
    let receipt: Awaited<ReturnType<typeof f.service.save>> | undefined;
    try {
      receipt = await f.service.save(input, f.owner);
    } finally {
      clearInterval(timer);
    }
    expect(receipt?.status).toBe("published");
    expect(ticks.length).toBeGreaterThan(0);
    const gaps = ticks.slice(1).map((tick, index) => tick - ticks[index]);
    expect(Math.max(0, ...gaps)).toBeLessThanOrEqual(500);
    expect(JSON.parse(f.disk().value!).state.storyboards).toEqual([{ id: "storyboard-chapter-1", episodeId: "chapter-1", text: "edited" }]);
  });
});
