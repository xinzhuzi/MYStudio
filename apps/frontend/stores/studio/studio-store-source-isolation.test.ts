// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Factory = typeof import("@/lib/storage/project-storage").createStudioWorkflowShardedStorage;
const production = vi.hoisted(() => ({ options: undefined as Parameters<Factory>[1] }));
const memory = vi.hoisted(() => {
  const files = new Map<string, string>();
  const publications: Array<{ key: string; files: Map<string, string> }> = [];
  const controls = { projectId: "proj-a", beforeRead: undefined as ((key: string) => Promise<void>) | undefined };
  const read = vi.fn(async (key: string) => { await controls.beforeRead?.(key); return files.get(key) ?? null; });
  const write = vi.fn(async (key: string, value: string) => {
    files.set(key, value);
    if (key.endsWith("/manifest")) publications.push({ key, files: new Map(files) });
    return true;
  });
  return { files, publications, controls, read, write };
});
vi.mock("@/lib/storage/indexed-db-storage", () => {
  const storage = { getItem: memory.read, setItem: memory.write, removeItem: vi.fn(async () => undefined) };
  return { fileStorage: storage, indexedDBStorage: storage, writeFileStorageItem: memory.write, migrateFromLocalStorage: vi.fn(async () => undefined) };
});
vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: {
    getState: () => ({ activeProjectId: memory.controls.projectId, projects: ["proj-a", "proj-b", "proj-c"].map((id) => ({ id })) }),
    persist: { hasHydrated: () => true, onFinishHydration: () => () => undefined },
  },
}));
vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: { getState: () => ({ resourceSharing: { shareCharacters: true, shareScenes: true, shareMedia: true } }) },
}));

vi.mock("@/lib/storage/project-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/project-storage")>();
  return {
    ...actual,
    createStudioWorkflowShardedStorage: (...args: Parameters<Factory>) => {
      production.options = args[1];
      return actual.createStudioWorkflowShardedStorage(...args);
    },
  };
});

import { useStudioStore } from "./studio-store";
import { STUDIO_WORKFLOW_STORAGE_KEY, STUDIO_WORKFLOW_PERSIST_VERSION } from "./studio-store-persistence";
import { __resetModuleStorageWriteLockForTests, createStudioWorkflowShardedStorage } from "@/lib/storage/storage-project-sharded";
import { mergeStudioWorkflowShards, parseStudioWorkflowShardManifest, planStudioWorkflowShards, STUDIO_WORKFLOW_SHARD_DIR } from "@/lib/storage/studio-workflow-shards";

const originalOptions = useStudioStore.persist.getOptions();
const jsonStorage = originalOptions.storage;
if (!jsonStorage) throw new Error("Production JSON storage missing");
const productionStorage = jsonStorage;
const noPersistence = { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined };
const pending: Promise<unknown>[] = [];
const prefix = (pid: string) => `_p/${pid}/${STUDIO_WORKFLOW_SHARD_DIR}`;
const manifestKey = (pid: string) => `${prefix(pid)}/manifest`;
const envelope = (state: Record<string, unknown>) => JSON.stringify({ state, version: STUDIO_WORKFLOW_PERSIST_VERSION });
const current = () => useStudioStore.getState() as unknown as Record<string, unknown>;

function projectData(label: string) {
  return {
    activeChapterId: null, novelChapters: [], sourceBible: `Bible ${label}`,
    materials: [{ id: `material-${label}`, name: label, kind: "image" as const, localPath: `/fixture/${label}.png`, sourceName: `${label}.png`, size: 1, importedAt: 1 }],
    sourceExtension: { owner: label, nested: [{ proof: `extension-${label}` }] },
  };
}

// The real planner seeds disk; only production rehydrate establishes ownership.
function seed(pid: string, state: Record<string, unknown>) {
  const plan = planStudioWorkflowShards(envelope(state), { emitChapterIndex: true });
  for (const file of plan.files) memory.files.set(`${prefix(pid)}/${file.name.replace(/\.json$/, "")}`, file.content);
  memory.files.set(manifestKey(pid), JSON.stringify(plan.manifest));
}

function registeredState(files: Map<string, string>, pid: string) {
  const raw = files.get(manifestKey(pid));
  if (!raw) throw new Error(`Fixture manifest missing for ${pid}`);
  const manifest = parseStudioWorkflowShardManifest(raw);
  if (!manifest) throw new Error(`Fixture manifest invalid for ${pid}`);
  return mergeStudioWorkflowShards(manifest.shards.map((name) => {
    const value = files.get(`${prefix(pid)}/${name.replace(/\.json$/, "")}`);
    if (value === undefined) throw new Error(`Registered shard missing: ${name}`);
    return value;
  })).state;
}

function projectFiles(pid: string) {
  return [...memory.files].filter(([key]) => key.startsWith(`_p/${pid}/`));
}

function trackProductionSaves() {
  useStudioStore.persist.setOptions({
    ...originalOptions,
    storage: {
      ...productionStorage,
      setItem: (key, value) => {
        const done = Promise.resolve(productionStorage.setItem(key, value));
        pending.push(done);
        void done.catch(() => undefined);
        return done;
      },
    },
  });
}

async function settleSaves() {
  let cursor = 0;
  while (cursor !== pending.length) {
    cursor = pending.length;
    const results = await Promise.allSettled(pending);
    for (const result of results) expect(result.status).toBe("fulfilled");
    await Promise.resolve();
  }
}

async function hydrate(pid: string) {
  memory.controls.projectId = pid;
  await useStudioStore.persist.rehydrate();
  expect(useStudioStore.persist.hasHydrated()).toBe(true);
  expect(typeof useStudioStore.getState().resetStudioWorkflow).toBe("function");
  for (const action of ["resetStudioWorkflow", "switchChapter", "addMaterial"] as const) {
    expect(useStudioStore.getState()[action]).toBe(useStudioStore.getInitialState()[action]);
  }
}

async function establishA() {
  seed("proj-a", projectData("A"));
  await hydrate("proj-a");
  expect(current().sourceBible).toBe("Bible A");
  expect(current().sourceExtension).toEqual(projectData("A").sourceExtension);
  await settleSaves();
}

function gateRead(pid: string, occurrence = 1) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let count = 0;
  let entered = false;
  memory.controls.beforeRead = async (key) => {
    if (key !== manifestKey(pid) || ++count !== occurrence) return;
    entered = true;
    await gate;
  };
  return { release, entered: () => entered };
}

beforeAll(async () => { await useStudioStore.persist.rehydrate(); });
beforeEach(() => {
  useStudioStore.persist.setOptions({ storage: noPersistence });
  memory.controls.projectId = "proj-a";
  memory.controls.beforeRead = undefined;
  memory.files.clear(); memory.publications.length = 0;
  memory.read.mockClear(); memory.write.mockClear(); pending.length = 0;
  vi.stubGlobal("window", {});
  useStudioStore.setState(useStudioStore.getInitialState(), true);
  trackProductionSaves();
});
afterEach(async () => {
  memory.controls.beforeRead = undefined;
  await settleSaves();
  useStudioStore.persist.setOptions({ storage: noPersistence });
  await __resetModuleStorageWriteLockForTests();
  vi.unstubAllGlobals();
});
afterAll(() => { useStudioStore.persist.setOptions(originalOptions); });

describe("actual production Studio hydration source isolation", () => {
  it.each(["empty", "project legacy"])("replaces all A domains and unknown extensions when B is %s", async (kind) => {
    await establishA();
    if (kind === "project legacy") memory.files.set(`_p/proj-b/${STUDIO_WORKFLOW_STORAGE_KEY}`, envelope({ sourceBible: "Bible B" }));
    await hydrate("proj-b");
    expect.soft(current().sourceBible).toBe(kind === "empty" ? "" : "Bible B");
    expect.soft(current().materials).toEqual([]);
    expect(current()).not.toHaveProperty("sourceExtension");
    useStudioStore.setState({ sourceBible: "B edit" });
    await settleSaves();
    const graph = registeredState(memory.files, "proj-b");
    expect(graph.materials).toEqual([]);
    expect(graph).not.toHaveProperty("sourceExtension");
    const readback = await productionStorage.getItem(STUDIO_WORKFLOW_STORAGE_KEY);
    expect(readback?.state).toMatchObject({ sourceBible: "B edit", materials: [] });
  });

  it.each([false, true])("refuses router B saves before Studio B hydration, including nonempty=%s", async (nonempty) => {
    await establishA();
    if (nonempty) seed("proj-b", projectData("B"));
    const before = projectFiles("proj-b");
    const cursor = memory.write.mock.calls.length;
    memory.controls.projectId = "proj-b";
    expect(useStudioStore.persist.hasHydrated()).toBe(true);
    useStudioStore.setState({ sourceBible: "A edit after router switch" });
    await settleSaves();
    expect(projectFiles("proj-b")).toEqual(before);
    expect(memory.write.mock.calls.slice(cursor).filter(([key]) => key.startsWith(`${prefix("proj-b")}/`))).toEqual([]);
  });

  it("discards B hydration results after the router moves to unhydrated C", async () => {
    await establishA();
    seed("proj-b", projectData("B"));
    const gate = gateRead("proj-b");
    memory.controls.projectId = "proj-b";
    const rehydrating = useStudioStore.persist.rehydrate();
    try {
      await vi.waitFor(() => expect(gate.entered()).toBe(true));
      memory.controls.projectId = "proj-c";
      gate.release(); await rehydrating;
      expect.soft(current().sourceBible).toBe("Bible A");
      expect.soft(current().sourceExtension).toEqual(projectData("A").sourceExtension);
      useStudioStore.setState({ sourceBible: "edit before C hydration" });
      await settleSaves();
      expect(projectFiles("proj-c")).toEqual([]);
    } finally { gate.release(); await rehydrating; }
  });

  it("keeps a fast B hydration after an earlier slow A hydration resolves", async () => {
    await establishA(); seed("proj-b", projectData("B"));
    const gate = gateRead("proj-a");
    const slowA = useStudioStore.persist.rehydrate();
    try {
      await vi.waitFor(() => expect(gate.entered()).toBe(true));
      await hydrate("proj-b");
      gate.release(); await slowA;
      expect(current().sourceBible).toBe("Bible B");
      expect(current().sourceExtension).toEqual(projectData("B").sourceExtension);
      useStudioStore.setState({ sourceBible: "B after old A" });
      await settleSaves();
      expect(registeredState(memory.files, "proj-b").materials).toEqual(projectData("B").materials);
    } finally { gate.release(); await slowA; }
  });

  it("permits the first ordinary save after B is confirmed empty", async () => {
    await establishA(); await hydrate("proj-b");
    useStudioStore.setState({ sourceBible: "First B save" });
    await settleSaves();
    const graph = registeredState(memory.files, "proj-b");
    expect(graph.sourceBible).toBe("First B save");
    expect.soft(graph.materials).toEqual([]);
    expect(graph).not.toHaveProperty("sourceExtension");
  });

  it("does not claim B ownership when merge throws before a repaired partial B read", async () => {
    await establishA();
    const legacyKey = `_p/proj-b/${STUDIO_WORKFLOW_STORAGE_KEY}`;
    const malformed = envelope({ sourceBible: "Broken B", workflowConfig: "bad" });
    memory.files.set(legacyKey, malformed);
    memory.controls.projectId = "proj-b";
    await useStudioStore.persist.rehydrate();
    expect(useStudioStore.persist.hasHydrated()).toBe(false);
    expect(current().sourceBible).toBe("Bible A");
    expect(memory.files.get(legacyKey)).toBe(malformed);
    memory.files.set(legacyKey, envelope({ sourceBible: "Repaired partial B", novelChapters: [], activeChapterId: null }));
    await hydrate("proj-b");
    expect.soft(current().sourceBible).toBe("Repaired partial B");
    expect.soft(current().materials).toEqual([]);
    expect(current()).not.toHaveProperty("sourceExtension");
  });

  it("keeps an already admitted A save while B hydration remains pending", async () => {
    await establishA(); seed("proj-b", projectData("B"));
    let releaseA!: () => void;
    let releaseB!: () => void;
    const gateA = new Promise<void>((resolve) => { releaseA = resolve; });
    const gateB = new Promise<void>((resolve) => { releaseB = resolve; });
    let enteredA = false;
    let enteredB = false;
    memory.controls.beforeRead = async (key) => {
      if (key === manifestKey("proj-a") && !enteredA) { enteredA = true; await gateA; }
      if (key === manifestKey("proj-b") && !enteredB) { enteredB = true; await gateB; }
    };
    let rehydratingB: void | Promise<void>;
    useStudioStore.setState({ sourceBible: "Admitted A during B hydration" });
    try {
      await vi.waitFor(() => expect(enteredA).toBe(true));
      memory.controls.projectId = "proj-b";
      rehydratingB = useStudioStore.persist.rehydrate();
      await vi.waitFor(() => expect(enteredB).toBe(true));
      expect(useStudioStore.persist.hasHydrated()).toBe(false);
      releaseA(); await settleSaves();
      expect(registeredState(memory.files, "proj-a").sourceBible).toBe("Admitted A during B hydration");
      expect(memory.publications.filter((item) => item.key === manifestKey("proj-b"))).toEqual([]);
    } finally {
      releaseA(); releaseB(); await rehydratingB!; await settleSaves();
    }
  });

  it("keeps an already admitted A save fixed to A while the router changes to B", async () => {
    await establishA();
    const gate = gateRead("proj-a");
    useStudioStore.setState({ sourceBible: "Admitted A snapshot" });
    try {
      await vi.waitFor(() => expect(gate.entered()).toBe(true));
      memory.controls.projectId = "proj-b";
      gate.release(); await settleSaves();
      expect(registeredState(memory.files, "proj-a").sourceBible).toBe("Admitted A snapshot");
      expect(projectFiles("proj-b")).toEqual([]);
    } finally { gate.release(); await settleSaves(); }
  });
});

describe("real hydration source debt and read provenance", () => {
  it("preserves a same-A default-domain edit and automatically resaves the merged state exactly once", async () => {
    await establishA();
    seed("proj-a", { activeChapterId: null, novelChapters: [], sourceBible: "Persisted partial A" });
    const gate = gateRead("proj-a");
    const rehydrating = useStudioStore.persist.rehydrate();
    const edited = [{ ...projectData("A").materials[0], name: "A hydration edit" }];
    try {
      await vi.waitFor(() => expect(gate.entered()).toBe(true));
      expect(useStudioStore.persist.hasHydrated()).toBe(false);
      useStudioStore.setState({ materials: [{ ...edited[0], name: "earlier hydration edit" }] });
      useStudioStore.setState({ materials: edited });
      await settleSaves();
      expect(memory.publications).toHaveLength(0);
      expect(pending).toHaveLength(2);
      gate.release(); await rehydrating;
      await vi.waitFor(() => expect(pending).toHaveLength(3));
      await settleSaves();
      expect(pending).toHaveLength(3);
      expect(memory.publications).toHaveLength(1);
      expect(current().materials).toEqual(edited);
      const graph = registeredState(memory.files, "proj-a");
      expect(graph.sourceBible).toBe("Persisted partial A");
      expect(graph.materials).toEqual(edited);
      expect(graph.sourceExtension).toEqual(projectData("A").sourceExtension);
      const readback = await productionStorage.getItem(STUDIO_WORKFLOW_STORAGE_KEY);
      expect(readback?.state).toMatchObject({ sourceBible: "Persisted partial A", materials: edited });
    } finally { gate.release(); await rehydrating; await settleSaves(); }
  });

  it("does not repay A hydration debt when B finishes hydration first", async () => {
    await establishA(); seed("proj-b", projectData("B"));
    const gate = gateRead("proj-a");
    const slowA = useStudioStore.persist.rehydrate();
    try {
      await vi.waitFor(() => expect(gate.entered()).toBe(true));
      useStudioStore.setState({ sourceBible: "A dropped edit" });
      await settleSaves();
      expect(memory.publications).toHaveLength(0);
      await hydrate("proj-b");
      await settleSaves();
      gate.release(); await slowA; await settleSaves();
      expect(memory.publications.filter((item) => item.key === manifestKey("proj-b"))).toEqual([]);
      expect(registeredState(memory.files, "proj-b")).toEqual(projectData("B"));
    } finally { gate.release(); await slowA; await settleSaves(); }
  });

  it("does not let an A rejection delayed behind an admitted save trigger a B resave", async () => {
    await establishA(); seed("proj-b", projectData("B"));
    let releaseSave!: () => void;
    let releaseHydration!: () => void;
    const saveGate = new Promise<void>((resolve) => { releaseSave = resolve; });
    const hydrationGate = new Promise<void>((resolve) => { releaseHydration = resolve; });
    let reads = 0;
    memory.controls.beforeRead = async (key) => {
      if (key !== manifestKey("proj-a")) return;
      const number = ++reads;
      if (number === 1) await saveGate;
      if (number === 2) await hydrationGate;
    };
    useStudioStore.setState({ sourceBible: "Admitted A before hydration" });
    await vi.waitFor(() => expect(reads).toBe(1));
    const rehydratingA = useStudioStore.persist.rehydrate();
    try {
      await vi.waitFor(() => expect(reads).toBe(2));
      useStudioStore.setState({ sourceBible: "A pre-merge queued edit" });
      releaseHydration(); await rehydratingA;
      await hydrate("proj-b");
      const bBefore = projectFiles("proj-b");
      releaseSave(); await settleSaves();
      expect(projectFiles("proj-b")).toEqual(bBefore);
      expect(memory.publications.filter((item) => item.key === manifestKey("proj-b"))).toEqual([]);
      expect(registeredState(memory.files, "proj-b")).toEqual(projectData("B"));
    } finally { releaseSave(); releaseHydration(); await rehydratingA; await settleSaves(); }
  });

  it("refuses ordinary saving after a damaged shard read supplies only a preview", async () => {
    await establishA();
    const plan = planStudioWorkflowShards(envelope(projectData("B")), { emitChapterIndex: true });
    for (const file of plan.files) memory.files.set(`${prefix("proj-b")}/${file.name.replace(/\.json$/, "")}`, file.content);
    // Retain the actual layout and append a registered-but-missing shard.
    plan.manifest.shards.push("project/source-isolation-missing.json");
    memory.files.set(manifestKey("proj-b"), JSON.stringify(plan.manifest));
    await hydrate("proj-b");
    const before = projectFiles("proj-b");
    const cursor = memory.write.mock.calls.length;
    useStudioStore.setState({ sourceBible: "Attempted damaged B overwrite" });
    await settleSaves();
    expect(projectFiles("proj-b")).toEqual(before);
    expect(memory.write.mock.calls.slice(cursor).filter(([key]) => key.startsWith(`${prefix("proj-b")}/`))).toEqual([]);
    expect(memory.publications.filter((item) => item.key === manifestKey("proj-b"))).toEqual([]);
  });

  it("preserves unassigned root legacy bytes without adopting or auto-saving them into B", async () => {
    await establishA();
    const rootBytes = envelope(projectData("unassigned-root"));
    memory.files.set(STUDIO_WORKFLOW_STORAGE_KEY, rootBytes);
    await hydrate("proj-b");
    expect.soft(current().sourceBible).toBe("");
    expect.soft(current().materials).toEqual([]);
    expect.soft(current()).not.toHaveProperty("sourceExtension");
    useStudioStore.setState({ sourceBible: "Cannot claim root legacy" });
    await settleSaves();
    expect.soft(projectFiles("proj-b")).toEqual([]);
    expect.soft(memory.publications).toHaveLength(0);
    expect(memory.files.get(STUDIO_WORKFLOW_STORAGE_KEY)).toBe(rootBytes);
    // Old generic adapters retain byte-exact legacy reads, while production
    // Studio cannot turn that read into project ownership.
    const generic = createStudioWorkflowShardedStorage(STUDIO_WORKFLOW_STORAGE_KEY);
    expect(await generic.getItem(STUDIO_WORKFLOW_STORAGE_KEY)).toBe(rootBytes);
    expect(memory.files.get(STUDIO_WORKFLOW_STORAGE_KEY)).toBe(rootBytes);
  });
});

describe("production source admission ignores payload claims and reset bypass", () => {
  it.each(["proj-a", "proj-b"])("refuses stale A memory even when payload activeProjectId claims %s", async (claim) => {
    await establishA(); seed("proj-b", projectData("B"));
    const aBefore = projectFiles("proj-a");
    const bBefore = projectFiles("proj-b");
    memory.controls.projectId = "proj-b";
    // activeProjectId in persisted JSON is data, never read provenance.
    const update = { activeProjectId: claim, sourceBible: "Forged payload ownership" };
    useStudioStore.setState(update);
    await settleSaves();
    expect.soft(projectFiles("proj-a")).toEqual(aBefore);
    expect(projectFiles("proj-b")).toEqual(bBefore);
    expect(memory.publications).toHaveLength(0);
  });

  it.each([false, true])("does not let allowEmptyOverwrite admit unhydrated router B with nonempty=%s", async (nonempty) => {
    await establishA();
    if (nonempty) seed("proj-b", projectData("B"));
    const before = projectFiles("proj-b");
    const options = production.options;
    if (!options) throw new Error("Actual production storage options missing");
    // Transparent factory capture reuses the exact production origin getters;
    // this existing public option must only bypass the empty-state safeguard.
    const storage = createStudioWorkflowShardedStorage(STUDIO_WORKFLOW_STORAGE_KEY, { ...options, allowEmptyOverwrite: true });
    memory.controls.projectId = "proj-b";
    expect(useStudioStore.persist.hasHydrated()).toBe(true);
    await storage.setItem(STUDIO_WORKFLOW_STORAGE_KEY, envelope(current()));
    await settleSaves();
    expect(projectFiles("proj-b")).toEqual(before);
    expect(memory.publications).toHaveLength(0);
  });
});

describe("synchronous production save admission", () => {
  it("rejects a mismatched B submission even if the router returns to A before the first await", async () => {
    await establishA();
    const aBefore = projectFiles("proj-a");
    memory.controls.projectId = "proj-b";
    useStudioStore.setState({ sourceBible: "Stale submission during B router gap" });
    memory.controls.projectId = "proj-a";
    await settleSaves();
    expect(projectFiles("proj-b")).toEqual([]);
    expect(projectFiles("proj-a")).toEqual(aBefore);
    expect(memory.publications).toHaveLength(0);
  });
});
