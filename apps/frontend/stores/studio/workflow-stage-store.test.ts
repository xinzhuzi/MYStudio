// @vitest-environment jsdom
// E(1214) 切阶段不再触发整库保存——阶段位置挪到按项目分键的小存储 workflow-stage。
// 这里走产品自己的水合与保存链路(大店铺 persist + 分片存储 + config-slice),只在「发往主进程」那一层换成内存文件:
// memory.write 记下的每一笔就是一次发往主进程的写请求。例 (a)(e) 用真实大小(14 MB 以上)的状态量。
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const memory = vi.hoisted(() => {
  const files = new Map<string, string>();
  const publications: Array<{ key: string; files: Map<string, string> }> = [];
  const controls = {
    projectId: "proj-a" as string | null,
    hydrated: true,
    beforeRead: undefined as ((key: string) => Promise<void>) | undefined,
  };
  const read = vi.fn(async (key: string) => {
    await controls.beforeRead?.(key);
    return files.get(key) ?? null;
  });
  const write = vi.fn(async (key: string, value: string) => {
    files.set(key, value);
    if (key.endsWith("/manifest")) publications.push({ key, files: new Map(files) });
    return true;
  });
  return { files, publications, controls, read, write };
});

vi.mock("@/lib/storage/indexed-db-storage", () => {
  const storage = { getItem: memory.read, setItem: memory.write, removeItem: vi.fn(async () => undefined) };
  return {
    fileStorage: storage,
    indexedDBStorage: storage,
    writeFileStorageItem: memory.write,
    migrateFromLocalStorage: vi.fn(async () => undefined),
  };
});
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({
      activeProjectId: memory.controls.projectId,
      projects: [{ id: "proj-a" }, { id: "proj-b" }],
    }),
    persist: { hasHydrated: () => memory.controls.hydrated, onFinishHydration: () => () => undefined },
  },
}));
vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: {
    getState: () => ({ resourceSharing: { shareCharacters: true, shareScenes: true, shareMedia: true } }),
  },
}));

import { useStudioStore } from "./studio-store";
import { STUDIO_WORKFLOW_PERSIST_VERSION, STUDIO_WORKFLOW_STORAGE_KEY } from "./studio-store-persistence";
import { WORKFLOW_STAGE_STORAGE_NAME, useWorkflowStageStore } from "./workflow-stage-store";
import { __resetModuleStorageWriteLockForTests, createStudioWorkflowShardedStorage } from "@/lib/storage/storage-project-sharded";
import { mergeStudioWorkflowShards, parseStudioWorkflowShardManifest, STUDIO_WORKFLOW_SHARD_DIR } from "@/lib/storage/studio-workflow-shards";

const bigPrefix = (pid: string) => `_p/${pid}/${STUDIO_WORKFLOW_SHARD_DIR}`;
const manifestKey = (pid: string) => `${bigPrefix(pid)}/manifest`;
const stageKey = (pid: string) => `_p/${pid}/${WORKFLOW_STAGE_STORAGE_NAME}`;
const stageFile = (pid: string, stage: string) =>
  JSON.stringify({ state: { activeProjectId: pid, workflowStage: stage }, version: 0 });
const writtenKeys = () => memory.write.mock.calls.map(([key]) => key);
const stageWriteKeys = (pid: string) => writtenKeys().filter((key) => key === stageKey(pid));
const originalOptions = useStudioStore.persist.getOptions();
type StoreStorage = NonNullable<typeof originalOptions.storage>;
const productionStorage: StoreStorage = originalOptions.storage!;
const noopStorage: StoreStorage = {
  getItem: async () => null,
  setItem: async () => undefined,
  removeItem: async () => undefined,
};

// 真实大小:门二那一跑的店铺约 14.3 MB。这里用等量的章正文堆到同一个量级(480 章,每章一万字、三万字节)
const REAL_SIZE_CHAPTERS = 480;
const REAL_SIZE_BODY = "剑".repeat(10_000);
function realSizeState(): Record<string, unknown> {
  return {
    activeChapterId: "chapter-001",
    workflowConfig: { autoAnalyzeEventsOnImport: false, episodeDurationMin: 3 },
    novelChapters: Array.from({ length: REAL_SIZE_CHAPTERS }, (_, index) => ({
      id: `chapter-${String(index + 1).padStart(3, "0")}`,
      index: index + 1,
      title: `第${index + 1}章`,
      sourceText: REAL_SIZE_BODY,
      importedAt: 1,
    })),
  };
}

function smallState(text: string, workflowConfig: Record<string, unknown> = { autoAnalyzeEventsOnImport: false, episodeDurationMin: 3 }) {
  return {
    activeChapterId: "chapter-001",
    sourceBible: `Bible ${text}`,
    workflowConfig,
    novelChapters: [{ id: "chapter-001", index: 1, title: `Chapter ${text}`, sourceText: text, importedAt: 1 }],
  };
}

function envelope(state: Record<string, unknown>): string {
  return JSON.stringify({ state, version: STUDIO_WORKFLOW_PERSIST_VERSION });
}

function registeredState(files: Map<string, string>, pid = "proj-a") {
  const raw = files.get(manifestKey(pid));
  if (!raw) throw new Error("Fixture manifest missing");
  const manifest = parseStudioWorkflowShardManifest(raw);
  if (!manifest) throw new Error("Fixture manifest invalid");
  return mergeStudioWorkflowShards(manifest.shards.map((name) => {
    const content = files.get(`${bigPrefix(pid)}/${name.replace(/\.json$/, "")}`);
    if (content === undefined) throw new Error(`Registered fixture shard missing: ${name}`);
    return content;
  })).state as Record<string, unknown>;
}

function bigStoreBytes(pid: string): number {
  let total = 0;
  for (const [key, value] of memory.files) {
    if (key.startsWith(`_p/${pid}/`)) total += Buffer.byteLength(value, "utf8");
  }
  return total;
}

/** 等到这一轮的读写都停下来:连续 quietMs 毫秒没有新的读、写、整库保存请求 */
async function settle(quietMs = 150): Promise<void> {
  let last = -1;
  let quiet = 0;
  while (quiet < quietMs) {
    const now = memory.read.mock.calls.length + memory.write.mock.calls.length;
    if (now !== last) {
      last = now;
      quiet = 0;
    } else {
      quiet += 20;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/**
 * 照产品的分片写法把一份状态直接写进内存盘。不带保存归属与水合守卫(那两道闸管的是店铺的自动保存,
 * 造盘不归它们管);目标项目取当下的活动项目。
 */
async function seedBigStore(state: Record<string, unknown>): Promise<void> {
  await createStudioWorkflowShardedStorage(STUDIO_WORKFLOW_STORAGE_KEY).setItem(
    STUDIO_WORKFLOW_STORAGE_KEY,
    envelope(state),
  );
}

/**
 * 经产品的持久化配置重新进入项目(读盘、merge、落地),之后把自动保存换回空存储。
 * 水合期间(merge 里)发出的写入算在「读盘那一步」头上,所以这里不清洗计数,要清的例自己清。
 */
async function hydrate(): Promise<void> {
  useStudioStore.persist.setOptions({ storage: productionStorage });
  try {
    await useStudioStore.persist.rehydrate();
    expect(useStudioStore.persist.hasHydrated()).toBe(true);
  } finally {
    useStudioStore.persist.setOptions({ storage: noopStorage });
  }
  await settle();
}

/** 清掉计数:造盘那几笔不算,从现在起记到的才是被测动作发出的 */
function resetCounters(): void {
  memory.read.mockClear();
  memory.write.mockClear();
  memory.publications.length = 0;
}

/** 带计数的整库保存请求探针:大店铺存储的 setItem 每被调一次就是发了一笔整库保存 */
function spyBigSave(): { storage: StoreStorage; setItem: ReturnType<typeof vi.fn> } {
  const setItem = vi.fn(productionStorage.setItem);
  return { storage: { ...productionStorage, setItem }, setItem };
}

beforeAll(async () => {
  await useStudioStore.persist.rehydrate();
  useStudioStore.persist.setOptions({ storage: noopStorage });
});

beforeEach(() => {
  memory.controls.projectId = "proj-a";
  memory.controls.hydrated = true;
  memory.controls.beforeRead = undefined;
  memory.files.clear();
  memory.publications.length = 0;
  memory.read.mockClear();
  memory.write.mockClear();
  vi.stubGlobal("window", {});
  useWorkflowStageStore.setState({ activeProjectId: undefined, workflowStage: undefined });
  useStudioStore.setState(useStudioStore.getInitialState(), true);
});

afterEach(async () => {
  memory.controls.beforeRead = undefined;
  try {
    await __resetModuleStorageWriteLockForTests();
  } finally {
    vi.unstubAllGlobals();
  }
});

afterAll(() => {
  useStudioStore.persist.setOptions(originalOptions);
});

describe("E 切阶段不再触发整库保存(阶段位置住按项目分键的小存储)", () => {
  it(
    "(a) 真实大小的大店铺下切一次阶段:整库保存请求 0 笔,小存储 1 笔、不到 200 字节",
    async () => {
      const disk = realSizeState();
      await seedBigStore(disk);
      expect(bigStoreBytes("proj-a")).toBeGreaterThan(14_000_000);
      await hydrate();
      expect(useStudioStore.getState().novelChapters).toHaveLength(REAL_SIZE_CHAPTERS);

      const big = spyBigSave();
      useStudioStore.persist.setOptions({ storage: big.storage });
      try {
        memory.read.mockClear();
        memory.write.mockClear();
        memory.publications.length = 0;
        useStudioStore.getState().setWorkflowConfig({ workflowStage: "manuals" });
        expect(big.setItem).toHaveBeenCalledTimes(0);
        await vi.waitFor(() => expect(memory.files.get(stageKey("proj-a"))).toBeTruthy(), { timeout: 3000, interval: 10 });
        expect(JSON.parse(memory.files.get(stageKey("proj-a"))!)).toEqual({
          state: { activeProjectId: "proj-a", workflowStage: "manuals" },
          version: 0,
        });
        expect(useWorkflowStageStore.getState()).toEqual({ activeProjectId: "proj-a", workflowStage: "manuals" });
        expect(useStudioStore.getState().workflowConfig).not.toHaveProperty("workflowStage");
        await settle();
        expect(big.setItem).toHaveBeenCalledTimes(0);
        expect(writtenKeys()).toEqual([stageKey("proj-a")]);
        expect(Buffer.byteLength(memory.write.mock.calls[0]![1], "utf8")).toBeLessThan(200);
        expect(memory.publications).toHaveLength(0);
      } finally {
        useStudioStore.persist.setOptions({ storage: noopStorage });
      }
    },
    120_000,
  );

  it("(b) 重复点同一阶段不产生任何写入;换一个阶段才再写一笔", async () => {
    await seedBigStore(smallState("b"));
    await hydrate();
    resetCounters();
    const big = spyBigSave();
    useStudioStore.persist.setOptions({ storage: big.storage });
    try {
      useStudioStore.getState().setWorkflowConfig({ workflowStage: "manuals" });
      await vi.waitFor(() => expect(memory.files.get(stageKey("proj-a"))).toBe(stageFile("proj-a", "manuals")));
      expect(writtenKeys()).toEqual([stageKey("proj-a")]);

      useStudioStore.getState().setWorkflowConfig({ workflowStage: "manuals" });
      await settle();
      expect(writtenKeys()).toEqual([stageKey("proj-a")]);
      expect(memory.publications).toHaveLength(0);

      useStudioStore.getState().setWorkflowConfig({ workflowStage: "workbench" });
      await vi.waitFor(() => expect(memory.files.get(stageKey("proj-a"))).toBe(stageFile("proj-a", "workbench")));
      await settle();
      expect(writtenKeys()).toEqual([stageKey("proj-a"), stageKey("proj-a")]);
      expect(big.setItem).not.toHaveBeenCalled();
      expect(memory.publications).toHaveLength(0);
    } finally {
      useStudioStore.persist.setOptions({ storage: noopStorage });
    }
  });

  it("(b2) 换了项目之后阶段名相同,也给新项目写一笔(「阶段没变」按项目算)", async () => {
    useWorkflowStageStore.setState({ activeProjectId: "proj-a", workflowStage: "manuals" });
    memory.controls.projectId = "proj-b";
    useStudioStore.getState().setWorkflowConfig({ workflowStage: "manuals" });
    await vi.waitFor(() => expect(memory.files.get(stageKey("proj-b"))).toBe(stageFile("proj-b", "manuals")));
    expect(useWorkflowStageStore.getState()).toEqual({ activeProjectId: "proj-b", workflowStage: "manuals" });
    expect(memory.files.has(stageKey("proj-a"))).toBe(false);
  });

  it("(c) 重新进入项目时恢复到小存储里的阶段;读盘那一步不写小存储", async () => {
    await seedBigStore(smallState("c"));
    memory.files.set(stageKey("proj-a"), stageFile("proj-a", "storyboard"));
    useWorkflowStageStore.setState({ activeProjectId: "proj-other", workflowStage: "novel" });
    await hydrate();
    expect(useWorkflowStageStore.getState()).toEqual({ activeProjectId: "proj-a", workflowStage: "storyboard" });
    expect(useStudioStore.getState().workflowConfig).not.toHaveProperty("workflowStage");
    expect(stageWriteKeys("proj-a")).toEqual([]);

    // 再切到另一个项目:各项目各记各的
    memory.controls.projectId = "proj-b";
    await seedBigStore(smallState("in-b"));
    memory.files.set(stageKey("proj-b"), stageFile("proj-b", "workbench"));
    await hydrate();
    expect(useWorkflowStageStore.getState()).toEqual({ activeProjectId: "proj-b", workflowStage: "workbench" });
    expect(useStudioStore.getState().sourceBible).toBe("Bible in-b");
    expect(stageWriteKeys("proj-b")).toEqual([]);
  });

  it("(d) 小存储没有值时继承大店铺里的旧值,并写进小存储一次;大店铺里不再带它", async () => {
    await seedBigStore(smallState("d", {
      autoAnalyzeEventsOnImport: false,
      episodeDurationMin: 3,
      workflowStage: "novel",
      visualManualId: "m1",
    }));
    await hydrate();
    expect(useWorkflowStageStore.getState()).toEqual({ activeProjectId: "proj-a", workflowStage: "novel" });
    const config = useStudioStore.getState().workflowConfig;
    expect(config).not.toHaveProperty("workflowStage");
    expect(config.visualManualId).toBe("m1");
    expect(config.episodeDurationMin).toBe(3);
    await vi.waitFor(() => expect(memory.files.get(stageKey("proj-a"))).toBeTruthy());
    expect(JSON.parse(memory.files.get(stageKey("proj-a"))!)).toEqual({
      state: { activeProjectId: "proj-a", workflowStage: "novel" },
      version: 0,
    });
    await settle();
    expect(stageWriteKeys("proj-a")).toEqual([stageKey("proj-a")]);
  });

  it(
    "(e) 真实大小下,此后大店铺的存盘快照不再带阶段位置",
    async () => {
      const disk = realSizeState();
      await seedBigStore(disk);
      await hydrate();
      resetCounters();
      const big = spyBigSave();
      useStudioStore.persist.setOptions({ storage: big.storage });
      try {
        useStudioStore.getState().setWorkflowConfig({ workflowStage: "manuals" });
        await vi.waitFor(() => expect(memory.files.get(stageKey("proj-a"))).toBeTruthy());
        expect(big.setItem).not.toHaveBeenCalled();

        useStudioStore.getState().setWorkflowConfig({ episodeDurationMin: 2 });
        expect(big.setItem).toHaveBeenCalledTimes(1);
        await vi.waitFor(() => expect(memory.publications).toHaveLength(1), { timeout: 30_000, interval: 20 });
        await settle();
        expect(memory.publications).toHaveLength(1);
        expect(registeredState(memory.publications[0]!.files)).toMatchObject({
          workflowConfig: { autoAnalyzeEventsOnImport: false, episodeDurationMin: 2 },
        });
        expect(registeredState(memory.publications[0]!.files).workflowConfig).not.toHaveProperty("workflowStage");
      } finally {
        useStudioStore.persist.setOptions({ storage: noopStorage });
      }
    },
    120_000,
  );

  it("(f) 阶段与别的键一起设:阶段进小存储,别的键照旧进大店铺", async () => {
    await seedBigStore(smallState("f"));
    await hydrate();
    resetCounters();
    const big = spyBigSave();
    useStudioStore.persist.setOptions({ storage: big.storage });
    try {
      useStudioStore.getState().setWorkflowConfig({ workflowStage: "manuals", visualManualId: "m1" });
      expect(big.setItem).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => expect(memory.publications).toHaveLength(1));
      await vi.waitFor(() => expect(memory.files.get(stageKey("proj-a"))).toBe(stageFile("proj-a", "manuals")));
      await settle();
      expect(registeredState(memory.files).workflowConfig).toEqual({
        autoAnalyzeEventsOnImport: false,
        episodeDurationMin: 3,
        visualManualId: "m1",
      });
      expect(useWorkflowStageStore.getState()).toEqual({ activeProjectId: "proj-a", workflowStage: "manuals" });
      expect(useStudioStore.getState().workflowConfig).not.toHaveProperty("workflowStage");
    } finally {
      useStudioStore.persist.setOptions({ storage: noopStorage });
    }
  });

  it("(k) 兜底:大店铺内存里万一还带着阶段,存盘快照也不带", async () => {
    await seedBigStore(smallState("k"));
    await hydrate();
    useStudioStore.setState({
      workflowConfig: { ...useStudioStore.getState().workflowConfig, workflowStage: "novel" },
    } as never);
    expect(useStudioStore.getState().workflowConfig.workflowStage).toBe("novel");
    resetCounters();
    const big = spyBigSave();
    useStudioStore.persist.setOptions({ storage: big.storage });
    try {
      useStudioStore.getState().setWorkflowConfig({ episodeDurationMin: 2 });
      expect(big.setItem).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => expect(memory.publications).toHaveLength(1));
      await settle();
      expect(registeredState(memory.files).workflowConfig).toEqual({
        autoAnalyzeEventsOnImport: false,
        episodeDurationMin: 2,
      });
    } finally {
      useStudioStore.persist.setOptions({ storage: noopStorage });
    }
  });

  it("(h) 水合读盘期间点过阶段:不拿读盘时读到的旧值盖回去,也不拿大店铺里的旧值盖", async () => {
    await seedBigStore(smallState("h", { episodeDurationMin: 3, workflowStage: "novel" }));
    memory.files.set(stageKey("proj-a"), stageFile("proj-a", "assets"));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = false;
    memory.controls.beforeRead = async (key) => {
      if (key !== manifestKey("proj-a") || entered) return;
      entered = true;
      await gate;
    };
    const big = spyBigSave();
    useStudioStore.persist.setOptions({ storage: big.storage });
    const hydration = useStudioStore.persist.rehydrate();
    try {
      await vi.waitFor(() => expect(entered).toBe(true), { timeout: 1000, interval: 5 });
      // 小存储的读已经回来(读到 assets);大店铺的读还停着,这时点一下阶段:不发整库保存请求
      useStudioStore.getState().setWorkflowConfig({ workflowStage: "workbench" });
      expect(big.setItem).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(memory.files.get(stageKey("proj-a"))).toBe(stageFile("proj-a", "workbench")));
    } finally {
      release();
      await hydration;
      useStudioStore.persist.setOptions({ storage: noopStorage });
      memory.controls.beforeRead = undefined;
    }
    await settle();
    expect(useWorkflowStageStore.getState()).toEqual({ activeProjectId: "proj-a", workflowStage: "workbench" });
    expect(useStudioStore.getState().workflowConfig).not.toHaveProperty("workflowStage");
    expect(memory.files.get(stageKey("proj-a"))).toBe(stageFile("proj-a", "workbench"));
    expect(stageWriteKeys("proj-a")).toEqual([stageKey("proj-a")]);
    expect(big.setItem).not.toHaveBeenCalled();
  });

  it("(i) 没有活动项目时进入:阶段回默认,不写小存储", async () => {
    useWorkflowStageStore.setState({ activeProjectId: "proj-a", workflowStage: "novel" });
    memory.controls.projectId = null;
    await hydrate();
    expect(useWorkflowStageStore.getState()).toEqual({ activeProjectId: undefined, workflowStage: undefined });
    expect(memory.write).not.toHaveBeenCalled();
  });

  it("(j) 项目库还没读完时点阶段:界面照常切,不写文件", async () => {
    memory.controls.hydrated = false;
    useStudioStore.getState().setWorkflowConfig({ workflowStage: "manuals" });
    expect(useWorkflowStageStore.getState()).toEqual({ activeProjectId: undefined, workflowStage: "manuals" });
    await settle(60);
    expect(memory.write).not.toHaveBeenCalled();
  });
});
