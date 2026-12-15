// @vitest-environment node
// A 端到端:真实主进程保存服务 + 真实分片规划,验证冲突后的确认重试确实用新凭证把内存态发布出去。
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowSaveQuery, StudioWorkflowWindowSaveRequest, StudioWorkflowWindowReadResponse } from "@/types/studio-workflow-window";

const io = vi.hoisted(() => ({
  getItem: vi.fn(async (_key: string): Promise<string | null> => null),
  setItem: vi.fn(async (_key: string, _value: string): Promise<void> => undefined),
  removeItem: vi.fn(async (_key: string): Promise<void> => { throw new Error("Fixture deletion is forbidden"); }),
}));
vi.mock("./indexed-db-storage", () => ({ fileStorage: io, writeFileStorageItem: io.setItem }));
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({ activeProjectId: "retry-e2e-project", projects: [{ id: "retry-e2e-project" }] }),
    persist: { hasHydrated: () => true },
  },
}));
vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: { getState: () => ({ resourceSharing: {} }) },
}));

import { readStudioWorkflowWindow } from "../../electron/storage/studio-workflow-read-window";
import { createStudioWorkflowMainSaveService } from "../../electron/storage/studio-workflow-main-save";
import { createStudioWorkflowProjectGate } from "../../electron/storage/studio-workflow-project-gate";
import {
  __resetModuleStorageWriteLockForTests,
  createStudioWorkflowShardedStorage,
  createStudioWorkflowWindowReadSource,
  type StudioWorkflowReadSource,
} from "./storage-project-sharded";
import { clearPersistenceFailure, getPersistenceFailures } from "./persistence-status";
import { planStudioWorkflowShards } from "./studio-workflow-shards";

const fixtures = createStorageTestFixtures();
const PID = "retry-e2e-project";
const STORE = "studio-workflow-store";
const CHAPTER = "chapter-001";
const FAILURE_KEY = `write:_p/${PID}/studio-workflow/manifest`;

type Envelope = { state: { activeChapterId: string; novelChapters: unknown[]; storyboards: Array<{ id: string; episodeId: string; prompt: string }>; sourceBible: string }; version: number };

function seedValue(prompt: string): string {
  return JSON.stringify({ state: {
    activeChapterId: CHAPTER,
    novelChapters: [{ id: CHAPTER, index: 1, title: "Retry e2e", sourceText: "body" }],
    storyboards: [{ id: "storyboard-001", episodeId: CHAPTER, prompt }],
    sourceBible: "fixture core",
  }, version: 10 });
}

function changePrompt(value: string, prompt: string): string {
  const envelope = JSON.parse(value) as Envelope;
  envelope.state.storyboards[0]!.prompt = prompt;
  return JSON.stringify(envelope);
}

function fixture() {
  const root = fs.realpathSync(fixtures.makeDir("studio-retry-e2e-"));
  const shardDirectory = path.join(root, "store/studio-workflow");
  const relativeKey = (key: string) => {
    const prefix = `_p/${PID}/`;
    if (!key.startsWith(prefix)) throw new Error(`Fixture rejects nonproject key: ${key}`);
    return key.slice(prefix.length);
  };
  const diskPath = (key: string) => path.join(root, "store", `${relativeKey(key)}.json`);
  const write = (target: string, raw: string) => {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, raw);
  };
  const publish = (value: string) => {
    const plan = planStudioWorkflowShards(value, { emitChapterIndex: true });
    for (const file of plan.files) write(path.join(shardDirectory, file.name), file.content);
    write(path.join(shardDirectory, "manifest.json"), JSON.stringify(plan.manifest, null, 2));
  };
  publish(seedValue("baseline"));
  io.getItem.mockImplementation(async (key) => {
    try { return fs.readFileSync(diskPath(key), "utf8"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
  });
  io.setItem.mockImplementation(async (key, raw) => { write(diskPath(key), raw); });
  const allLocations = () => ({ [PID]: root });
  const owner = { sender: {}, frame: {}, url: "app://fixture", isCurrent: () => true };
  const gate = createStudioWorkflowProjectGate(allLocations);
  const service = createStudioWorkflowMainSaveService({ gate, allLocations });
  const saves: StudioWorkflowWindowSaveRequest[] = [];
  const mainRead = vi.fn(async (request: StudioWorkflowWindowReadRequest) => service.read(request, owner));
  const mainSave = vi.fn((request: StudioWorkflowWindowSaveRequest) => { saves.push(request); return service.save(request, owner); });
  const mainQuery = vi.fn((request: StudioWorkflowWindowSaveQuery) => service.query(request, owner));
  const mainReadResponse = vi.fn(async (request: StudioWorkflowWindowReadRequest) => mainRead(request));
  vi.stubGlobal("window", { fileStorage: {
    readStudioWorkflowWindow: mainReadResponse,
    saveStudioWorkflowWindow: mainSave,
    queryStudioWorkflowWindowSave: mainQuery,
  } });
  let source: StudioWorkflowReadSource | null = null;
  let adopted: StudioWorkflowWindowReadResponse | null = null;
  let resaveValue = "";
  const storage = createStudioWorkflowShardedStorage(STORE, {
    isHydrated: () => true,
    retryWaitMs: 10_000,
    onReadSource: (next) => { source = next; },
    getReadOwnership: () => ({ memory: source, read: source }),
    adoptRecoveredWindowRead: (fresh) => { adopted = fresh; source = createStudioWorkflowWindowReadSource(fresh); },
    requestResave: () => { void Promise.resolve(storage.setItem(STORE, resaveValue)).catch(() => undefined); },
    getActiveChapterId: () => CHAPTER,
  });
  const disk = () => JSON.parse(readStudioWorkflowWindow({ projectId: PID, readId: "readback" }, allLocations).value!) as Envelope;
  return { root, storage, publish, saves, adopted: () => adopted, setResave: (value: string) => { resaveValue = value; }, disk };
}

function failure() {
  const entry = getPersistenceFailures().find((item) => item.key === FAILURE_KEY);
  if (!entry) throw new Error("Missing workflow save failure");
  return entry;
}

afterEach(async () => {
  await __resetModuleStorageWriteLockForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const { key } of getPersistenceFailures()) clearPersistenceFailure(key);
});

describe("window save retry against the real main service", { timeout: 30_000 }, () => {
  it("publishes the in-memory edit with a fresh token after the user confirms overwriting an external change", async () => {
    const f = fixture();
    const baseline = await f.storage.getItem(STORE);
    expect(typeof baseline).toBe("string");
    const edited = changePrompt(baseline!, "A memory edit");
    f.setResave(edited);
    // External writer publishes its own version after A's read; A's save must conflict, not overwrite.
    f.publish(changePrompt(baseline!, "external edit"));

    await expect(f.storage.setItem(STORE, edited)).rejects.toThrow("conflict");
    const pending = failure();
    expect(pending.confirmMessage).toBeDefined();
    expect(pending.retry).toBeUndefined();
    expect(f.disk().state.storyboards[0]!.prompt).toBe("external edit");

    await pending.confirmRetry!();
    expect(f.adopted()).not.toBeNull();
    expect(f.saves).toHaveLength(2);
    expect(f.saves[1]!.sourceToken).not.toBe(f.saves[0]!.sourceToken);
    expect(f.disk().state.storyboards[0]!.prompt).toBe("A memory edit");
    expect(getPersistenceFailures().find((item) => item.key === FAILURE_KEY)).toBeUndefined();

    // The adopted source stays usable for the next save.
    await f.storage.setItem(STORE, changePrompt(edited, "after retry"));
    expect(f.disk().state.storyboards[0]!.prompt).toBe("after retry");
    expect(f.saves).toHaveLength(3);
  });
});
