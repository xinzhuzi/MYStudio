import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  existsSync: vi.fn(() => false),
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  mkdirSync: vi.fn(),
  readFileSync: vi.fn(() => ""),
  readdir: vi.fn(),
  removeDirectory: vi.fn(),
  renameSync: vi.fn(),
  unlinkSync: vi.fn(),
  writeFileSync: vi.fn(),
}));

vi.mock("../trusted-sender", () => ({ isTrustedSenderFrame: () => true }));

vi.mock("electron", () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      mocks.handlers.set(channel, handler);
    }),
  },
}));
vi.mock("node:fs", () => ({
  default: {
    existsSync: mocks.existsSync,
    mkdirSync: mocks.mkdirSync,
    promises: {
      readdir: mocks.readdir,
      rm: mocks.removeDirectory,
    },
    readFileSync: mocks.readFileSync,
    renameSync: mocks.renameSync,
    unlinkSync: mocks.unlinkSync,
    writeFileSync: mocks.writeFileSync,
  },
}));

import {
  registerFileStorageIpcHandlers,
  withFileStorageMutationLock,
  withFileStorageMutationLocks,
} from "./file-storage-ipc";

describe("registerFileStorageIpcHandlers", () => {
  beforeEach(() => {
    mocks.handlers.clear();
    vi.clearAllMocks();
    mocks.existsSync.mockReturnValue(false);
    mocks.readFileSync.mockImplementation(() => { throw Object.assign(new Error("missing"), { code: "ENOENT" }); });
    registerFileStorageIpcHandlers({ getDataDir: () => "/data" });
  });

  it("registers the established file-storage channels", () => {
    expect([...mocks.handlers.keys()].sort()).toEqual([
      "file-storage-exists",
      "file-storage-get",
      "file-storage-list",
      "file-storage-list-dirs",
      "file-storage-remove",
      "file-storage-remove-dir",
      "file-storage-rename",
      "file-storage-set",
    ]);
  });

  it("reads and writes only normalized storage-key paths", async () => {
    mocks.existsSync.mockReturnValue(true);
    mocks.readFileSync.mockReturnValue("stored value");

    await expect(mocks.handlers.get("file-storage-get")?.({}, "projects/scene")).resolves.toBe("stored value");
    await expect(mocks.handlers.get("file-storage-set")?.({}, "projects/scene", "next value")).resolves.toBe(true);
    expect(mocks.readFileSync).toHaveBeenCalledWith("/data/projects/scene.json", "utf-8");
    expect(mocks.mkdirSync).toHaveBeenCalledWith("/data/projects", { recursive: true });
    // 原子写契约(09-06):先写 <path>.<pid>.tmp 再 rename 落终路径,防崩溃留半截 JSON
    const sceneCall = mocks.writeFileSync.mock.calls.find(([p]) => String(p).startsWith("/data/projects/scene.json"));
    expect(sceneCall).toBeDefined();
    const [sceneTmpPath, scenePayload, sceneEncoding] = sceneCall!;
    expect(sceneTmpPath).toMatch(/^\/data\/projects\/scene\.json\.\d+\.tmp$/);
    expect(scenePayload).toBe("next value");
    expect(sceneEncoding).toBe("utf-8");
    expect(mocks.renameSync).toHaveBeenCalledWith(sceneTmpPath, "/data/projects/scene.json");

    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(mocks.handlers.get("file-storage-set")?.({}, "../outside", "blocked")).resolves.toBe(false);
    expect(mocks.writeFileSync).toHaveBeenCalledTimes(1);
  });

  it("pretty-prints JSON values on set while non-JSON values stay verbatim", async () => {
    await expect(
      mocks.handlers.get("file-storage-set")?.({}, "projects/editing", '{"state":{"a":1},"version":2}'),
    ).resolves.toBe(true);
    const editingCall = mocks.writeFileSync.mock.calls.find(([p]) => String(p).startsWith("/data/projects/editing.json"));
    expect(editingCall).toBeDefined();
    const [editingTmpPath, editingPayload, editingEncoding] = editingCall!;
    expect(editingTmpPath).toMatch(/^\/data\/projects\/editing\.json\.\d+\.tmp$/);
    expect(editingPayload).toBe('{\n  "state": {\n    "a": 1\n  },\n  "version": 2\n}\n');
    expect(editingEncoding).toBe("utf-8");
    expect(mocks.renameSync).toHaveBeenCalledWith(editingTmpPath, "/data/projects/editing.json");

    await expect(
      mocks.handlers.get("file-storage-set")?.({}, "projects/readme", "# not json"),
    ).resolves.toBe(true);
    const readmeCall = mocks.writeFileSync.mock.calls.find(([p]) => String(p).startsWith("/data/projects/readme.json"));
    expect(readmeCall).toBeDefined();
    expect(readmeCall![1]).toBe("# not json");
  });

  it("does not rename when the source is missing or the target already exists", async () => {
    mocks.existsSync.mockReturnValueOnce(false);
    await expect(mocks.handlers.get("file-storage-rename")?.({}, "projects/from", "projects/to")).resolves.toBe(false);

    mocks.existsSync.mockReset();
    mocks.existsSync.mockReturnValueOnce(true).mockReturnValueOnce(true);
    await expect(mocks.handlers.get("file-storage-rename")?.({}, "projects/from", "projects/to")).resolves.toBe(false);

    expect(mocks.mkdirSync).not.toHaveBeenCalled();
    expect(mocks.renameSync).not.toHaveBeenCalled();
  });

  it("returns stable absence results when a storage directory is missing", async () => {
    await expect(mocks.handlers.get("file-storage-exists")?.({}, "projects/scene")).resolves.toBe(false);
    await expect(mocks.handlers.get("file-storage-remove")?.({}, "projects/scene")).resolves.toBe(true);
    await expect(mocks.handlers.get("file-storage-list")?.({}, "projects")).resolves.toEqual([]);
    await expect(mocks.handlers.get("file-storage-list-dirs")?.({}, "projects")).resolves.toEqual([]);
    await expect(mocks.handlers.get("file-storage-remove-dir")?.({}, "projects")).resolves.toBe(true);
    expect(mocks.readdir).not.toHaveBeenCalled();
    expect(mocks.removeDirectory).not.toHaveBeenCalled();
  });

  it("serializes renderer persistence and Studio writeback mutations per file", async () => {
    let releaseFirst!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      void withFileStorageMutationLock("/data/_p/project-a/editing.json", async () => {
        resolve();
        await new Promise<void>((resolveGate) => { releaseFirst = resolveGate; });
      });
    });
    await firstStarted;

    const order: string[] = [];
    const second = withFileStorageMutationLock("/data/_p/project-a/editing.json", () => {
      order.push("second");
    });
    await Promise.resolve();
    expect(order).toEqual([]);

    releaseFirst();
    await second;
    expect(order).toEqual(["second"]);
  });

  it("acquires multi-file mutation locks in stable order", async () => {
    const order: string[] = [];
    await Promise.all([
      withFileStorageMutationLocks(["/data/b", "/data/a"], async () => {
        order.push("first-start");
        await Promise.resolve();
        order.push("first-end");
      }),
      withFileStorageMutationLocks(["/data/a", "/data/b"], () => {
        order.push("second");
      }),
    ]);
    expect(order).toEqual(["first-start", "first-end", "second"]);
  });

  it.each([
    ["file-storage-set", "_p/protected/studio-workflow/manifest", "{}"],
    ["file-storage-remove", "_p/protected/store/studio-workflow/manifest", undefined],
    ["file-storage-rename", "_p/protected/notes", "_p/protected/studio-workflow-store"],
    ["file-storage-rename", "_p/protected/studio-workflow/manifest", "_p/protected/notes"],
    ["file-storage-remove-dir", "_p/protected/store", undefined],
    ["file-storage-remove-dir", "_p/protected", undefined],
  ])("fences protected %s before resolving %s", async (channel, key, value) => {
    const getDataDir = vi.fn(() => { throw new Error("resolver side effect"); });
    const frame = { url: "file:///application/renderer/index.html" };
    const sender = { mainFrame: frame, isDestroyed: () => false, getURL: () => frame.url };
    const window = { webContents: sender, isDestroyed: () => false };
    const event = { sender, senderFrame: frame };

    const gate = { isProtected: (id: string) => id === "protected" };
    registerFileStorageIpcHandlers({
      getDataDir,
      studioWorkflowProjectGate: gate,
      getWindow: () => window,
    } as unknown as Parameters<typeof registerFileStorageIpcHandlers>[0]);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(mocks.handlers.get(channel!)!(event, key, value)).resolves.toBe(false);
    expect(getDataDir).not.toHaveBeenCalled();
    expect(mocks.mkdirSync).not.toHaveBeenCalled();
    expect(mocks.writeFileSync).not.toHaveBeenCalled();
    expect(mocks.renameSync).not.toHaveBeenCalled();
    expect(mocks.removeDirectory).not.toHaveBeenCalled();
  });
});
