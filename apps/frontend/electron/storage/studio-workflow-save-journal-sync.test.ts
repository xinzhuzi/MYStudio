// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import { createStudioWorkflowMainSaveService } from "./studio-workflow-main-save";
import { createStudioWorkflowProjectGate } from "./studio-workflow-project-gate";
import { studioWorkflowSyncOpenFlags } from "./studio-workflow-save-journal";

/**
 * 同步用的打开方式按平台给(1225)。Windows 的 fsync(FlushFileBuffers)要求句柄带写权限:只读打开的文件、目录一律 EPERM,
 * 一笔保存都发布不了;带写权限打开,文件与目录都能同步。别的平台照旧只读打开,不要求写权限。
 */
const WRITABLE = fs.constants.O_RDWR | fs.constants.O_WRONLY;
/** 打开就会改动文件本身的标志:同步只是为了刷盘,一样都不能带。 */
const MUTATING = fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_APPEND | fs.constants.O_EXCL;

describe("同步用的打开方式按平台给", () => {
  it("Windows:恰好是读写打开(O_RDWR),不带会改动文件的标志", () => {
    expect(studioWorkflowSyncOpenFlags("win32")).toBe(fs.constants.O_RDWR);
    expect(studioWorkflowSyncOpenFlags("win32") & MUTATING).toBe(0);
  });

  it.each(["darwin", "linux"] as const)("%s:照旧只读、不跟随链接、不阻塞,与原先逐字相同", (platform) => {
    expect(studioWorkflowSyncOpenFlags(platform))
      .toBe(fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
    expect(studioWorkflowSyncOpenFlags(platform) & WRITABLE).toBe(0);
    expect(studioWorkflowSyncOpenFlags(platform) & MUTATING).toBe(0);
  });

  it("不传平台就按本进程所在的平台答", () => {
    expect(studioWorkflowSyncOpenFlags()).toBe(studioWorkflowSyncOpenFlags(process.platform));
  });
});

const fixtures = createStorageTestFixtures();

describe("保存里的同步打开", () => {
  afterEach(() => vi.restoreAllMocks());

  it("一笔窗口保存里,同步目录用的就是按平台给的方式(不再各自写死只读打开)", { timeout: 120_000 }, async () => {
    const opened: Array<{ directory: boolean; flags: number }> = [];
    const realOpen = fs.openSync;
    vi.spyOn(fs, "openSync").mockImplementation(((target: fs.PathLike, flags: fs.OpenMode, mode?: fs.Mode | null) => {
      const name = String(target);
      opened.push({ directory: fs.existsSync(name) && fs.statSync(name).isDirectory(), flags: typeof flags === "number" ? flags : -1 });
      return realOpen(target as string, flags, mode as number);
    }) as typeof fs.openSync);
    // 与 studio-workflow-file-identity.test.ts 同一种夹具:规划器切出来的真分片,走真的保存服务。
    const pid = `project-${crypto.randomUUID()}`;
    const root = fs.realpathSync(fixtures.makeDir("studio-sync-open-flags-"));
    const store = path.join(root, "store", "studio-workflow");
    const state = { activeChapterId: "chapter-2", sourceBible: "bible",
      novelChapters: [{ id: "chapter-1", index: 1, title: "first", sourceText: "body1" }, { id: "chapter-2", index: 2, title: "second", sourceText: "body2" }],
      storyboards: [{ id: "s1", episodeId: "chapter-1", text: "one" }, { id: "s2", episodeId: "chapter-2", text: "two" }] };
    const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 7 }), { emitChapterIndex: true });
    fs.mkdirSync(store, { recursive: true });
    for (const file of plan.files) {
      fs.mkdirSync(path.dirname(path.join(store, file.name)), { recursive: true });
      fs.writeFileSync(path.join(store, file.name), file.content);
    }
    fs.writeFileSync(path.join(store, "manifest.json"), JSON.stringify(plan.manifest));
    const allLocations = (() => ({ [pid]: root })) as never;
    const service = createStudioWorkflowMainSaveService({ gate: createStudioWorkflowProjectGate(allLocations), allLocations });
    const owner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true } as never;
    const response = await service.read({ projectId: pid, readId: crypto.randomUUID() }, owner);
    const value = JSON.parse(response.value!);
    value.state.storyboards = [{ id: "s2", episodeId: "chapter-2", text: "saved" }];
    const receipt = await service.save({ protocol: 1, projectId: pid, readId: response.readId, sourceToken: response.sourceToken!, requestId: "r1",
      predecessorRequestId: null, value: JSON.stringify(value) }, owner);
    expect(receipt).toMatchObject({ status: "published", reason: null });
    // 项目根每一笔都会同步一次(writeJournal),所以「同步目录」至少有一次;它们(以及同步文件)用的都是按平台给的那一个值。
    const syncFlags = studioWorkflowSyncOpenFlags(process.platform);
    const directories = opened.filter((open) => open.directory);
    expect(directories.length).toBeGreaterThan(0);
    expect(directories.every((open) => open.flags === syncFlags)).toBe(true);
    expect(opened.filter((open) => !open.directory && open.flags === syncFlags).length).toBeGreaterThan(0);
  });
});
