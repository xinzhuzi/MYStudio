// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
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
    // 数让出次数(不依赖墙钟):协作让出回的是 setImmediate 宏任务,存盘路径上只有这一个使用点,这里的
    // 计数就是让出次数。切片不让出、只靠段界让出(整条存盘只有 3 个段界)时,定时器照样有节拍,下面两条
    // 间隔判据拦不住,这一条拦。
    const realSetImmediate = globalThis.setImmediate;
    let yields = 0;
    const immediateSpy = vi.spyOn(globalThis, "setImmediate").mockImplementation(((callback, ...args) => {
      yields += 1;
      return realSetImmediate(callback, ...args);
    }) as typeof setImmediate);
    let receipt: Awaited<ReturnType<typeof f.service.save>> | undefined;
    try {
      receipt = await f.service.save(input, f.owner);
    } finally {
      immediateSpy.mockRestore();
      clearInterval(timer);
    }
    expect(receipt?.status).toBe("published");
    expect(ticks.length).toBeGreaterThan(0);
    expect(yields, `存盘期间让出 ${yields} 次`).toBeGreaterThanOrEqual(f.plan.files.length);
    const gaps = ticks.slice(1).map((tick, index) => tick - ticks[index]).sort((a, b) => b - a);
    // 最长的一段不让出是写盘前的同步前像核对（assertBefore → matchesStudioWorkflowSaveImage 的 before 像）：
    // 它走同步驱动器、不协作让出，长短随分片数和机器快慢变（CPU 采样剖析：耗在逐片探路径的目录读取上）。
    // 本夹具 200 章上这一段 M 系列 Mac 约 0.33–0.42 秒、Linux CI runner 约 0.5 秒，800 章约 2.3 秒。
    // 只给它放宽；其余间隔都是协作让出的节拍（20 毫秒定时器，本机 25–45 毫秒、满负载不到 0.1 秒），
    // 收紧——再冒出第二段长的照样红。
    expect(gaps[0], `最长不让出 ${gaps[0]?.toFixed(0)} 毫秒`).toBeLessThanOrEqual(1_500);
    expect(gaps[1] ?? 0, `次长间隔 ${gaps[1]?.toFixed(0)} 毫秒`).toBeLessThanOrEqual(400);
    expect(JSON.parse(f.disk().value!).state.storyboards).toEqual([{ id: "storyboard-chapter-1", episodeId: "chapter-1", text: "edited" }]);
  });
});
