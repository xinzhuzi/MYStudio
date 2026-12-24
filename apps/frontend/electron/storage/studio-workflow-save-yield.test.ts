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
    const f = bigFixture(400);
    const response = await f.read();
    const input = f.request(response, "yield-save");
    // 每一拍同时记墙钟和到这一刻本进程用掉的处理机时间(用户态+内核态;测试各跑在独立的子进程里,没有别的测试的账混进来)。
    const ticks: { wall: number; cpu: number }[] = [];
    const sample = () => {
      const usage = process.cpuUsage();
      ticks.push({ wall: performance.now(), cpu: (usage.user + usage.system) / 1000 });
    };
    const timer = setInterval(sample, 20);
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
    const gaps = ticks.slice(1).map((tick, index) => ({ wall: tick.wall - ticks[index].wall, cpu: tick.cpu - ticks[index].cpu }))
      .sort((a, b) => b.cpu - a.cpu);
    // 保存全程没有自己占着主线程不让出的整段(1220:写盘前的整库前像核对 assertBefore 也走协作比对了):每一段都按协作让出的
    // 节拍走,相邻两拍之间本进程用掉的处理机时间贴着定时器间隔,一个上限管全部。按处理机时间量、不按墙钟(1224):墙钟间隔里
    // 混着「被同机别的作业抢走处理机」的等待,那不是存盘代码造成的——满载的 CI runner 上红过一次,量到 423 毫秒(1224 08:10
    // main 运行 51470493703;同一份代码前后两次运行都是绿的)。被抢走处理机的那段时间处理机时间不走,按它量就量不进去。
    // 不计在内的是等盘的时间(写日志的 fsync、读写盘):那段主线程同样让不出去,但长短由机器的盘决定。
    // 上限 120 毫秒 = 间隔的 6 倍:本机 20 轮 4,247 段里最长 37 毫秒;写盘前的核对换回同步版(72903d504 之前,整段不让出)
    // 时一段 240 毫秒(1224 本机实测;1220 量的是 0.75–1.1 秒——所以原先 400 的上限在这台机器上已经拦不住它)。
    expect(gaps[0].cpu, `最长不让出 ${gaps[0]?.cpu.toFixed(0)} 毫秒(处理机时间;同一段墙钟 ${gaps[0]?.wall.toFixed(0)} 毫秒)`).toBeLessThanOrEqual(120);
    expect(JSON.parse(f.disk().value!).state.storyboards).toEqual([{ id: "storyboard-chapter-1", episodeId: "chapter-1", text: "edited" }]);
  });
});
