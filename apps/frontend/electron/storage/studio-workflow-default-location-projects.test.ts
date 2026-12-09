// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";

/**
 * 默认位置项目(<projects 数据根>/_p/<pid>,不在外部位置表里)与别名数据目录
 * (类似 macOS /var 的父段别名、应用数据目录本身是符号链接)经生产装配
 * (真 main-paths + main-ipc-bootstrap/main.ts 的接线)走真 IPC handler 的回归锁。
 * 夹具照 studio-workflow-project-gate.test.ts:真建目录、真走 handler、不 mock 断言。
 */
const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  userDataPath: "",
}));
vi.mock("electron", () => ({
  app: { getPath: () => mocks.userDataPath },
  dialog: { showOpenDialog: vi.fn(), showMessageBox: vi.fn() },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => { mocks.handlers.set(channel, handler); },
  },
}));
vi.mock("../ipc/trusted-sender", () => ({ isTrustedSenderFrame: () => true }));

type DataHome = "canonical" | "tmpdir-alias" | "symlinked";
const fixtures = createStorageTestFixtures();
const homes: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

/** 按 main-ipc-bootstrap.ts:39-49 与 main.ts:412-420 的原样接线装配主进程存储面。 */
async function compose(kind: DataHome) {
  const made = fixtures.makeDir("default-location-home-");
  homes.push(made);
  const real = path.join(made, "physical-parent", "user-data");
  fs.mkdirSync(real, { recursive: true });
  let userDataPath = real;
  if (kind === "tmpdir-alias") {
    const aliasParent = path.join(made, "alias-parent");
    fs.symlinkSync(path.dirname(real), aliasParent, "junction");
    userDataPath = path.join(aliasParent, path.basename(real));
  }
  if (kind === "symlinked") {
    // 本机真实形态:~/Library/Application Support/漫影工作室 本身是指向别处的符号链接。
    userDataPath = path.join(made, "app-support");
    fs.symlinkSync(real, userDataPath, "junction");
  }
  if (kind !== "canonical") {
    expect(userDataPath).not.toBe(real);
    expect(fs.realpathSync.native(userDataPath)).toBe(real);
  }
  mocks.userDataPath = userDataPath;
  mocks.handlers.clear();
  vi.resetModules();

  const mainPaths = await import("../main/main-paths");
  const { locateDefaultProjectLocation } = await import("./default-project-locations");
  const { createStudioWorkflowProjectGate } = await import("./studio-workflow-project-gate");
  const { registerFileStorageIpcHandlers } = await import("../ipc/files/file-storage-ipc");
  const { registerProjectFileIpcHandlers } = await import("../ipc/files/project-file-ipc");
  const { createStudioWorkflowMainSaveService } = await import("./studio-workflow-main-save");
  const { registerStudioWorkflowWindowIpcHandlers } = await import("../ipc/files/studio-workflow-window-ipc");
  const { planStudioWorkflowShards } = await import("../../lib/storage/studio-workflow-shards");

  const frame = { url: "file:///application/renderer/index.html" };
  const sender = { mainFrame: frame, isDestroyed: () => false, getURL: () => frame.url };
  const window = { webContents: sender, isDestroyed: () => false };
  const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  const getWindow = () => window as unknown as BrowserWindow;

  const studioWorkflowProjectGate = createStudioWorkflowProjectGate(mainPaths.projectLocationStore.all);
  registerProjectFileIpcHandlers({
    getAssetsRoot: mainPaths.getAssetsRoot,
    getDataDir: mainPaths.getDataDir,
    readImageSource: mainPaths.readImageSource,
    getMimeType: () => "application/octet-stream",
    studioWorkflowProjectGate,
    getWindow,
  });
  registerFileStorageIpcHandlers({ getDataDir: mainPaths.getDataDir, studioWorkflowProjectGate, getWindow });
  const studioWorkflowMainSaveService = createStudioWorkflowMainSaveService({
    gate: studioWorkflowProjectGate,
    allLocations: mainPaths.projectLocationStore.all,
  });
  registerStudioWorkflowWindowIpcHandlers({
    allLocations: mainPaths.projectLocationStore.all,
    getWindow,
    saveService: studioWorkflowMainSaveService,
  });

  const call = (channel: string, ...args: unknown[]) =>
    Promise.resolve(mocks.handlers.get(channel)!(event, ...args));
  const writeShards = (projectRoot: string, state: Record<string, unknown>, version = 3) => {
    const plan = planStudioWorkflowShards(JSON.stringify({ state, version }), { emitChapterIndex: true });
    for (const file of plan.files) {
      const target = path.join(projectRoot, "store", "studio-workflow", file.name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file.content);
    }
    fs.writeFileSync(path.join(projectRoot, "store", "studio-workflow", "manifest.json"), JSON.stringify(plan.manifest));
    return plan;
  };
  return {
    kind, userDataPath, mainPaths, locateDefaultProjectLocation, studioWorkflowProjectGate, writeShards, call,
    // <userData>/projects 的规范路径(别名的两种夹具里它 ≠ path.join(userDataPath, "projects"))。
    projects: path.join(real, "projects"),
    projectDir: (projectId: string) => path.join(real, "projects", "_p", projectId),
  };
}

const workflowState = () => ({
  activeChapterId: "chapter-1",
  novelChapters: [{ id: "chapter-1", index: 1, title: "one", sourceText: "body" }],
  storyboards: [{ id: "s1", episodeId: "chapter-1", text: "before" }],
});
const ttsValue = (voices: string[]) => JSON.stringify({ state: { voices }, version: voices.length });

describe("default-location projects through the production composition", { timeout: 60_000 }, () => {
  it.each<DataHome>(["canonical", "tmpdir-alias", "symlinked"])("resolves the data root canonically under a %s data directory", async (kind) => {
    const app = await compose(kind);
    if (kind !== "canonical") expect(fs.realpathSync.native(app.userDataPath)).not.toBe(app.userDataPath);
    const resolved = app.mainPaths.getDataDir();
    expect(resolved).toBe(fs.realpathSync.native(path.join(app.userDataPath, "projects")));
    expect(app.mainPaths.projectLocationStore.get("default-project")).toBeUndefined();
  });

  it.each<DataHome>(["canonical", "tmpdir-alias", "symlinked"])("reads and writes a default-location project under a %s data directory", async (kind) => {
    const app = await compose(kind);
    const projectId = "desktop-remotion-smoke-project";
    fs.mkdirSync(app.projectDir(projectId), { recursive: true });
    const stored = JSON.stringify({ state: { voices: ["old"] }, version: 1 });
    fs.writeFileSync(path.join(app.projectDir(projectId), "tts.json"), stored);

    expect(await app.call("file-storage-exists", `_p/${projectId}/tts`)).toBe(true);
    expect(await app.call("file-storage-get", `_p/${projectId}/tts`)).toBe(stored);
    expect(await app.call("file-storage-set", `_p/${projectId}/tts`, ttsValue(["new", "next"]))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(app.projectDir(projectId), "tts.json"), "utf8"))).toEqual({ state: { voices: ["new", "next"] }, version: 2 });
    expect(await app.call("file-storage-list-dirs", "_p")).toEqual([projectId]);
    expect(app.studioWorkflowProjectGate.admit(projectId)).toEqual({
      root: app.projectDir(projectId),
      identity: `${fs.statSync(app.projectDir(projectId)).dev}:${fs.statSync(app.projectDir(projectId)).ino}`,
    });
    // 默认位置项目不经外部位置表登记:位置表仍是资产库/TTS 家的候选集,不能混入。
    expect(app.mainPaths.projectLocationStore.all()).toEqual({});
  });

  it("writes through project-file into a default-location project with canonical paths", async () => {
    const app = await compose("symlinked");
    const projectId = "notes-project";
    fs.mkdirSync(app.projectDir(projectId), { recursive: true });
    const result = await app.call("project-file-write-text", `_p/${projectId}/notes.txt`, "hello") as { success: boolean; filePath: string };
    expect(result.success).toBe(true);
    expect(result.filePath).toBe(path.join(app.projectDir(projectId), "notes.txt"));
    expect(fs.realpathSync.native(result.filePath)).toBe(result.filePath);
    expect(fs.readFileSync(path.join(app.projectDir(projectId), "notes.txt"), "utf8")).toBe("hello");
  });

  it("keeps unscoped writes working under an aliased data directory while a registered project is protected", async () => {
    const app = await compose("tmpdir-alias");
    const external = fs.realpathSync.native(fixtures.makeDir("default-location-external-"));
    homes.push(external);
    app.mainPaths.projectLocationStore.set("external-project", external);
    fs.mkdirSync(path.join(external, "store", "studio-workflow"), { recursive: true });
    app.studioWorkflowProjectGate.protect("external-project");

    expect(await app.call("file-storage-set", "mystudio-project-store", JSON.stringify({ state: { projects: [] }, version: 1 }))).toBe(true);
    expect(fs.existsSync(path.join(app.projects, "mystudio-project-store.json"))).toBe(true);
    expect(await app.call("file-storage-set", "_shared/characters", JSON.stringify({ state: { characters: [] }, version: 0 }))).toBe(true);
    expect(fs.existsSync(path.join(app.projects, "_shared", "characters.json"))).toBe(true);
  });

  it("lands the storage-migration marker at <data root>/_p/_migrated.json, inside no project", async () => {
    const app = await compose("tmpdir-alias");
    const projectId = "desktop-remotion-smoke-project";
    fs.mkdirSync(app.projectDir(projectId), { recursive: true });
    const flag = JSON.stringify({ migratedAt: "2026-12-05T00:00:00.000Z", version: 1 });

    expect(await app.call("file-storage-set", "_p/_migrated", flag)).toBe(true);
    expect(fs.statSync(path.join(app.projects, "_p", "_migrated.json")).isFile()).toBe(true);
    expect(fs.readdirSync(app.projectDir(projectId))).toEqual([]);
    expect(fs.readdirSync(path.join(app.projects, "_p")).sort()).toEqual(["_migrated.json", projectId]);
    expect(await app.call("file-storage-exists", "_p/_migrated")).toBe(true);
    expect(JSON.parse((await app.call("file-storage-get", "_p/_migrated")) as string)).toEqual({ migratedAt: "2026-12-05T00:00:00.000Z", version: 1 });
    expect(await app.call("file-storage-list-dirs", "_p")).toEqual([projectId]);
  });

  it("serves the workflow window and the whole-save service for a default-location project", async () => {
    const app = await compose("symlinked");
    const projectId = "desktop-remotion-smoke-project";
    fs.mkdirSync(app.projectDir(projectId), { recursive: true });
    expect(await app.call("studio-workflow-read-window", { projectId, readId: "read-empty" }))
      .toMatchObject({ projectId, readId: "read-empty", kind: "empty", value: null });
    expect(app.studioWorkflowProjectGate.isProtected(projectId)).toBe(false);

    app.writeShards(app.projectDir(projectId), workflowState());
    const read = await app.call("studio-workflow-read-window", { projectId, readId: "read-1" }) as { kind: string; value: string; sourceToken: string; readId: string };
    expect(read.kind).toBe("project-shards");
    expect(read.sourceToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(app.studioWorkflowProjectGate.isProtected(projectId)).toBe(true);

    const next = JSON.parse(read.value);
    next.state.storyboards = [{ id: "s1", episodeId: "chapter-1", text: "after" }];
    const receipt = await app.call("studio-workflow-save-window", {
      protocol: 1, projectId, sourceToken: read.sourceToken, readId: read.readId, requestId: "save-1", predecessorRequestId: null,
      value: JSON.stringify(next),
    });
    expect(receipt).toMatchObject({ projectId, readId: "read-1", requestId: "save-1", status: "published", durable: false });
    const saved = JSON.parse((await app.call("studio-workflow-read-window", { projectId, readId: "read-2" }) as { value: string }).value);
    expect(saved.state.storyboards).toEqual([{ id: "s1", episodeId: "chapter-1", text: "after" }]);
  });

  it("reads a default-location project that has no directory yet as absent, then lets its first write create it", async () => {
    // 装机冒烟/全新装机的真实顺序:先读 _p/default-project/tts(目录尚不存在,旧实现 ENOENT→null),
    // 之后首次写才建目录。读若抛错,渲染层会把键记成不可读(indexed-db-storage.ts unreadableKeys),
    // 后续写全部被拦——项目永远建不起来。
    const app = await compose("tmpdir-alias");
    const stored = { state: { voices: ["first"] }, version: 1 };

    expect(await app.call("file-storage-get", "_p/default-project/tts")).toBeNull();
    expect(await app.call("file-storage-get", "_p/desktop-remotion-smoke-project/director")).toBeNull();
    expect(await app.call("file-storage-exists", "_p/default-project/tts")).toBe(false);
    expect(await app.call("file-storage-list", "_p/default-project")).toEqual([]);
    expect(await app.call("studio-workflow-read-window", { projectId: "desktop-remotion-smoke-project", readId: "read-new" }))
      .toMatchObject({ kind: "empty", value: null });
    // 读不建目录、不写盘:连 _p 容器都还不存在。
    expect(fs.existsSync(path.join(app.projects, "_p"))).toBe(false);
    expect(app.mainPaths.projectLocationStore.all()).toEqual({});

    expect(await app.call("file-storage-set", "_p/default-project/tts", ttsValue(["first"]))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(app.projects, "_p", "default-project", "tts.json"), "utf8"))).toEqual(stored);
    expect(JSON.parse(await app.call("file-storage-get", "_p/default-project/tts") as string)).toEqual(stored);
    expect(await app.call("project-file-write-text", "_p/desktop-remotion-smoke-project/README.md", "# new project"))
      .toMatchObject({ success: true, filePath: path.join(app.projects, "_p", "desktop-remotion-smoke-project", "README.md") });
    expect(fs.readFileSync(path.join(app.projects, "_p", "desktop-remotion-smoke-project", "README.md"), "utf8")).toBe("# new project");
    expect(((await app.call("file-storage-list-dirs", "_p")) as string[]).sort()).toEqual(["default-project", "desktop-remotion-smoke-project"]);
    // 建出来之后它就是现存的默认位置项目:以规范根、真实目录身份被认领。
    const root = path.join(app.projects, "_p", "default-project");
    const stat = fs.statSync(root);
    expect(app.studioWorkflowProjectGate.admit("default-project")).toEqual({ root, identity: `${stat.dev}:${stat.ino}` });
  });

  it("lets binary and image writes create an absent default-location project root", async () => {
    const app = await compose("tmpdir-alias");
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    expect(await app.call("project-file-write-binary", { projectId: "binary-project", relativePath: "images/new.png", bytes: new Uint8Array(png) }))
      .toMatchObject({ success: true, filePath: path.join(app.projects, "_p", "binary-project", "images", "new.png"), size: png.length });
    expect(fs.readFileSync(path.join(app.projects, "_p", "binary-project", "images", "new.png")).equals(png)).toBe(true);
    expect(await app.call("project-file-save-image", { projectId: "image-project", relativePath: "images/saved.png", source: `data:image/png;base64,${png.toString("base64")}` }))
      .toMatchObject({ success: true, filePath: path.join(app.projects, "_p", "image-project", "images", "saved.png") });
    expect(fs.readFileSync(path.join(app.projects, "_p", "image-project", "images", "saved.png")).equals(png)).toBe(true);
  });
});

describe("admission boundaries with default-location projects", { timeout: 60_000 }, () => {
  it("rejects ids that have no admissible default location", async () => {
    const app = await compose("tmpdir-alias");
    const container = path.join(app.projects, "_p");
    fs.mkdirSync(container, { recursive: true });
    const elsewhere = fs.realpathSync.native(fixtures.makeDir("default-location-elsewhere-"));
    homes.push(elsewhere);
    fs.writeFileSync(path.join(elsewhere, "tts.json"), "untouched");
    fs.symlinkSync(elsewhere, path.join(container, "symlinked-project"));
    fs.writeFileSync(path.join(container, "file-project"), "not a directory");
    fs.mkdirSync(path.join(container, "_migrated"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    for (const projectId of ["symlinked-project", "file-project", "_migrated", "_migrated.json", "_MIGRATED.JSON", ".."]) {
      await expect(app.call("file-storage-get", `_p/${projectId}/tts`)).rejects.toThrow();
      expect(await app.call("file-storage-set", `_p/${projectId}/tts`, ttsValue(["x"]))).toBe(false);
      expect(await app.call("file-storage-set", `_p/${projectId}/nested/deep`, ttsValue(["x"]))).toBe(false);
    }
    expect(fs.readFileSync(path.join(elsewhere, "tts.json"), "utf8")).toBe("untouched");
    expect(fs.readdirSync(elsewhere)).toEqual(["tts.json"]);
    expect(fs.readdirSync(container).sort()).toEqual(["_migrated", "file-project", "symlinked-project"]);
    expect(fs.readdirSync(path.join(container, "_migrated"))).toEqual([]);
    // 外部位置表与默认位置知识互不混入:位置表为空。
    expect(app.mainPaths.projectLocationStore.all()).toEqual({});
  });

  it.each([".", "..", "nested/project", "a\\b", "", "a\0b", "_migrated", "_migrated.json", "_MIGRATED.JSON"])("rejects the id %j before the default-location container is touched", async (projectId) => {
    const app = await compose("tmpdir-alias");
    expect(app.locateDefaultProjectLocation(app.projects, projectId)).toBeNull();
    expect(() => app.studioWorkflowProjectGate.admit(projectId)).toThrow();
    expect(fs.existsSync(path.join(app.projects, "_p"))).toBe(false);
  });

  it("keeps the migration marker's own location out of reach of project ids", async () => {
    // 键 `_p/_migrated` 落盘是 <数据根>/_p/_migrated.json(file-storage-ipc.ts 的 resolveDataFilePath;
    // storage-manager.ts:510 同名),而项目 id `_migrated.json` 的物理根恰好就是这一位。标记还没写的时候,
    // 这个 id 不能被当成「缺席的默认位置项目」在标记文件的位置上建出目录——否则标记再也写不进去。
    const app = await compose("tmpdir-alias");
    const container = path.join(app.projects, "_p");
    const marker = path.join(container, "_migrated.json");
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    // 后三个是同一个物理位置在别的平台上的拼写:默认卷不区分大小写;Win32 路径规范化去掉段尾的点与空格
    //(Windows 未实测,这里钉的是「一律拒绝」的判定本身)。
    for (const projectId of ["_migrated.json", "_MIGRATED.JSON", "_migrated.json.", "_migrated.json "]) {
      // 三种键形:`_p/<id>`(空相对路径)、`_p/<id>/<文件>`、`_p/<id>/<子目录>/<文件>`。
      expect(await app.call("file-storage-set", `_p/${projectId}`, ttsValue(["x"])), `id ${JSON.stringify(projectId)}`).toBe(false);
      expect(await app.call("file-storage-set", `_p/${projectId}/tts`, ttsValue(["x"])), `id ${JSON.stringify(projectId)}`).toBe(false);
      expect(await app.call("file-storage-set", `_p/${projectId}/nested/deep`, ttsValue(["x"])), `id ${JSON.stringify(projectId)}`).toBe(false);
      expect(await app.call("project-file-write-text", `_p/${projectId}/README.md`, "# no")).toMatchObject({ success: false });
      expect(await app.call("project-file-write-binary", { projectId, relativePath: "images/new.png", bytes: png })).toMatchObject({ success: false });
      expect(await app.call("project-file-save-image", { projectId, relativePath: "images/saved.png", source: `data:image/png;base64,${Buffer.from(png).toString("base64")}` })).toMatchObject({ success: false });
      await expect(app.call("file-storage-get", `_p/${projectId}/tts`)).rejects.toThrow(/registered/);
    }
    // 标记的位置上什么都没有,连 _p 容器都还没被建出来。
    expect(fs.existsSync(container)).toBe(false);

    // 标记键本身照常:写进去是普通文件,读得回来。
    const flag = JSON.stringify({ migratedAt: "2026-12-05T00:00:00.000Z", version: 1 });
    expect(await app.call("file-storage-set", "_p/_migrated", flag)).toBe(true);
    expect(fs.lstatSync(marker).isFile()).toBe(true);
    expect(JSON.parse(await app.call("file-storage-get", "_p/_migrated") as string)).toEqual({ migratedAt: "2026-12-05T00:00:00.000Z", version: 1 });
    expect(fs.readdirSync(container)).toEqual(["_migrated.json"]);
    // 标记已在盘上时同理:它不会被当成项目根,也不会被项目写入动到。
    expect(await app.call("file-storage-set", "_p/_migrated.json/tts", ttsValue(["x"]))).toBe(false);
    expect(JSON.parse(fs.readFileSync(marker, "utf8"))).toEqual({ migratedAt: "2026-12-05T00:00:00.000Z", version: 1 });
    expect(fs.lstatSync(marker).isFile()).toBe(true);
    expect(fs.readdirSync(container)).toEqual(["_migrated.json"]);
  });

  it("refuses to create a default-location root through a pre-placed symlink and leaves its target untouched", async () => {
    const app = await compose("tmpdir-alias");
    const container = path.join(app.projects, "_p");
    fs.mkdirSync(container, { recursive: true });
    const target = fs.realpathSync.native(fixtures.makeDir("default-location-target-"));
    homes.push(target);
    fs.symlinkSync(target, path.join(container, "planted-link"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(await app.call("file-storage-set", "_p/planted-link/tts", ttsValue(["x"]))).toBe(false);
    expect(await app.call("file-storage-set", "_p/planted-link/nested/deep", ttsValue(["x"]))).toBe(false);
    await expect(app.call("project-file-write-text", "_p/planted-link/README.md", "# no")).resolves.toMatchObject({ success: false });
    expect(fs.readdirSync(target)).toEqual([]);
    expect(fs.lstatSync(path.join(container, "planted-link")).isSymbolicLink()).toBe(true);
  });

  it.each(["directory", "symlink", "file"])("fails the exclusive root creation when a %s appears at the absent root first", async (kind) => {
    const app = await compose("tmpdir-alias");
    const container = path.join(app.projects, "_p");
    fs.mkdirSync(container, { recursive: true });
    const root = path.join(container, "raced-project");
    const lstat = fs.lstatSync;
    let planted = false;
    // 只观察不改写:withProject 的首次准入 lstat 这个尚不存在的根(ENOENT)之后,抢在独占建根之前放东西。
    vi.spyOn(fs, "lstatSync").mockImplementation((...args: Parameters<typeof fs.lstatSync>) => {
      try { return lstat(...args); } finally {
        if (!planted && args[0] === root) {
          planted = true;
          if (kind === "directory") fs.mkdirSync(root);
          else if (kind === "file") fs.writeFileSync(root, "planted");
          else fs.symlinkSync(app.projects, root);
        }
      }
    });
    const action = vi.fn(() => "done");

    await expect(app.studioWorkflowProjectGate.withProject("raced-project", action, undefined, { create: true })).rejects.toThrow(/EEXIST/);
    expect(planted).toBe(true);
    expect(action).not.toHaveBeenCalled();
    expect(fs.lstatSync(root).isSymbolicLink()).toBe(kind === "symlink");
    expect(fs.lstatSync(root).isDirectory()).toBe(kind === "directory");
    if (kind === "file") expect(fs.readFileSync(root, "utf8")).toBe("planted");
    if (kind === "directory") expect(fs.readdirSync(root)).toEqual([]);
    // 符号链接指向的是数据根本身:没有被 follow 着写进 raced-project 的文件。
    expect(fs.readdirSync(app.projects).includes("tts.json")).toBe(false);
    // 抢先放进去的是普通目录时,它就是现存的默认位置项目:下一次写照常按现存目录严管后落盘。
    if (kind === "directory") {
      expect(await app.call("file-storage-set", "_p/raced-project/tts", ttsValue(["later"]))).toBe(true);
      expect(JSON.parse(fs.readFileSync(path.join(root, "tts.json"), "utf8"))).toEqual({ state: { voices: ["later"] }, version: 1 });
    }
  });

  it("never creates a default-location root through a symlinked _p container", async () => {
    const app = await compose("tmpdir-alias");
    fs.mkdirSync(app.projects, { recursive: true });
    const elsewhere = fs.realpathSync.native(fixtures.makeDir("default-location-container-"));
    homes.push(elsewhere);
    fs.symlinkSync(elsewhere, path.join(app.projects, "_p"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(app.call("file-storage-get", "_p/fresh-project/tts")).rejects.toThrow(/canonical|alias/);
    expect(await app.call("file-storage-set", "_p/fresh-project/tts", ttsValue(["x"]))).toBe(false);
    expect(await app.call("project-file-write-text", "_p/fresh-project/README.md", "# no")).toMatchObject({ success: false });
    expect(fs.readdirSync(elsewhere)).toEqual([]);
  });

  it("fails when the _p container turns out to be an alias at creation time", async () => {
    // 竞态窗口:定位器报缺席之后、独占建容器之前,_p 被换成了符号链接。
    const app = await compose("tmpdir-alias");
    fs.mkdirSync(app.projects, { recursive: true });
    const container = path.join(app.projects, "_p");
    const elsewhere = fs.realpathSync.native(fixtures.makeDir("default-location-container-"));
    homes.push(elsewhere);
    const mkdir = fs.mkdirSync;
    vi.spyOn(fs, "mkdirSync").mockImplementation((...args: Parameters<typeof fs.mkdirSync>) => {
      if (args[0] === container) { fs.symlinkSync(elsewhere, container); return undefined; }
      return mkdir(...args);
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(await app.call("file-storage-set", "_p/fresh-project/tts", ttsValue(["x"]))).toBe(false);
    expect(errors).toHaveBeenCalledWith("Failed to write file storage:", expect.objectContaining({ message: "Default project container requires a regular canonical directory" }));
    expect(fs.lstatSync(container).isSymbolicLink()).toBe(true);
    expect(fs.readdirSync(elsewhere)).toEqual([]);
  });

  it("leaves no trace when removing, renaming or moving inside a default-location project that has no directory yet", async () => {
    // 只有写入型操作(存文件/写文本/写二进制/存图)会给缺席项目建根;删除、改名、移动不建任何目录。
    const app = await compose("tmpdir-alias");
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(await app.call("file-storage-remove", "_p/ghost-project/tts")).toBe(true);
    expect(await app.call("file-storage-remove-dir", "_p/ghost-project")).toBe(true);
    expect(await app.call("file-storage-rename", "_p/ghost-project/a", "_p/ghost-project/b")).toBe(false);
    expect(await app.call("file-storage-rename", "_p/ghost-project/a", "_p/other-ghost/b")).toBe(false);
    expect(await app.call("project-file-delete", { projectId: "ghost-project", relativePath: "tts.json" })).toMatchObject({ success: true });
    expect(await app.call("project-file-move", { projectId: "ghost-project", fromRelative: "a.json", toRelative: "b.json" })).toMatchObject({ success: false });
    expect(await app.call("project-file-remove-text", "_p/ghost-project/tts.json")).toMatchObject({ success: true });
    expect(fs.existsSync(path.join(app.projects, "_p"))).toBe(false);
  });

  it("keeps a registered external id on its registered root even when a same-named default-location directory exists", async () => {
    const app = await compose("tmpdir-alias");
    const external = fs.realpathSync.native(fixtures.makeDir("default-location-external-"));
    homes.push(external);
    fs.writeFileSync(path.join(external, "tts.json"), "registered");
    fs.mkdirSync(path.join(app.projects, "_p", "registered-project"), { recursive: true });
    fs.writeFileSync(path.join(app.projects, "_p", "registered-project", "tts.json"), "decoy");
    app.mainPaths.projectLocationStore.set("registered-project", external);
    expect(await app.call("file-storage-get", "_p/registered-project/tts")).toBe("registered");
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    // 已登记的根没了就是没了:不回落到同名的默认位置目录。
    fs.rmSync(external, { recursive: true, force: true });
    await expect(app.call("file-storage-get", "_p/registered-project/tts")).rejects.toThrow(/registered|canonical directory/);
    expect(await app.call("file-storage-set", "_p/registered-project/tts", ttsValue(["x"]))).toBe(false);
    expect(fs.readFileSync(path.join(app.projects, "_p", "registered-project", "tts.json"), "utf8")).toBe("decoy");
  });

  it("keeps every registered-external-location protection in the production composition", async () => {
    const app = await compose("tmpdir-alias");
    const external = fs.realpathSync.native(fixtures.makeDir("default-location-external-"));
    homes.push(external);
    app.mainPaths.projectLocationStore.set("external-project", external);
    fs.writeFileSync(path.join(external, "notes.json"), "safe");
    expect(await app.call("file-storage-get", "_p/external-project/notes")).toBe("safe");

    // 默认位置下的符号链接项目不能成为通往已登记外部根的别名。
    fs.mkdirSync(path.join(app.projects, "_p"), { recursive: true });
    fs.symlinkSync(external, path.join(app.projects, "_p", "alias-project"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(app.call("file-storage-get", "_p/alias-project/notes")).rejects.toThrow(/registered/);

    // 已登记外部根受保护后,它的 studio-workflow 仍只许主进程整存服务写。
    app.studioWorkflowProjectGate.protect("external-project");
    expect(await app.call("file-storage-set", "_p/external-project/studio-workflow/manifest", "{}")).toBe(false);
    expect(await app.call("file-storage-set", "_p/external-project/notes", "still allowed")).toBe(true);
    expect(fs.existsSync(path.join(external, "studio-workflow"))).toBe(false);
  });

  it("rejects a case alias of a default-location project on case-insensitive volumes", async () => {
    const app = await compose("tmpdir-alias");
    const container = path.join(app.projects, "_p");
    fs.mkdirSync(path.join(container, "mixed-case-project"), { recursive: true });
    if (!fs.existsSync(path.join(container, "MIXED-CASE-PROJECT"))) return;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(app.call("file-storage-get", "_p/MIXED-CASE-PROJECT/tts")).rejects.toThrow(/registered|canonical|alias/);
    expect(await app.call("file-storage-set", "_p/MIXED-CASE-PROJECT/tts", ttsValue(["x"]))).toBe(false);
    expect(fs.readdirSync(path.join(container, "mixed-case-project"))).toEqual([]);
  });
});

/** 结局快照:被拒的 Promise 在断言之前不会成为未处理拒绝,且能直接比对错误消息。 */
const settle = <T>(promise: Promise<T>) => promise.then(
  (value) => ({ status: "resolved" as const, value }),
  (reason: unknown) => ({ status: "rejected" as const, message: reason instanceof Error ? reason.message : String(reason) }),
);

describe("queued access to a not-yet-created default-location project while its first write lands", { timeout: 60_000 }, () => {
  /**
   * 持锁者:project-file 读在项目互斥锁内跨真异步 fs(project-file-ipc.ts read-text 的 fs.promises.stat),
   * 之后到达的同项目调用一律排在它后面。渲染层打开项目即发 projectFiles.list/readText
   * (components/panels/studio/useStudioManualCatalog.ts:66-67、stores/studio/studio-store-novel-mirrors.ts:77),
   * 所以「读持锁、另一个读排队、首发写落地」在真实应用里可达。README.md 不存在,持锁的读自己以 ENOENT 结束。
   * 持锁读的 stat 走线程池,至少一个事件循环轮次才回来:同一 tick 内同步发出的其余调用必然排在它后面。
   */
  const holdWith = (app: Awaited<ReturnType<typeof compose>>, projectId: string) =>
    app.call("project-file-read-text", { projectId, relativePath: "README.md" }) as Promise<{ success: boolean; error?: string }>;
  /**
   * 持锁的读自己以 ENOENT 结束(README.md 不存在)。它同样是被准入为缺席、随后项目被建出的读:
   * 取锁本身让出一个微任务,首发写的同步建根就落在这个空档里,所以它也是重新基线的受益者。
   */
  const expectHolderEndedInENOENT = async (holder: Promise<{ success: boolean; error?: string }>) => {
    expect(await holder).toMatchObject({ success: false, error: expect.stringMatching(/ENOENT/) });
  };

  it("lets a file-storage read queued behind the holder resolve as absent instead of failing", async () => {
    // file-storage-get 对非 ENOENT 错误原样抛(ipc/files/file-storage-ipc.ts);渲染层据此把键记成不可读并
    // 拦掉该键后续的写/删(lib/storage/indexed-db-storage.ts unreadableKeys)。
    const app = await compose("tmpdir-alias");
    const projectId = "default-project";
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const holder = holdWith(app, projectId);
    const read = settle(app.call("file-storage-get", `_p/${projectId}/tts`));
    const create = app.call("file-storage-set", `_p/${projectId}/tts`, ttsValue(["first"]));
    await expectHolderEndedInENOENT(holder);
    expect(await create).toBe(true);
    // 读排在首发写之前拿到锁:文件还没落盘,读作不存在。
    expect(await read).toEqual({ status: "resolved", value: null });
    expect(JSON.parse(await app.call("file-storage-get", `_p/${projectId}/tts`) as string)).toEqual({ state: { voices: ["first"] }, version: 1 });
  });

  it("lets project-file and listing reads queued behind the holder resolve normally", async () => {
    const app = await compose("tmpdir-alias");
    const projectId = "notes-project";
    const holder = holdWith(app, projectId);
    const reads = Promise.all([
      settle(app.call("project-file-read-text", { projectId, relativePath: "README.md" })),
      settle(app.call("project-file-list", { projectId, relativePath: "skills" })),
      settle(app.call("project-file-read-base64", `project-file://${projectId}/images/a.png`)),
      settle(app.call("project-file-get-absolute-path", `project-file://${projectId}/images/a.png`)),
      settle(app.call("file-storage-exists", `_p/${projectId}/tts`)),
      settle(app.call("file-storage-list-dirs", `_p/${projectId}`)),
      settle(app.call("file-storage-list", `_p/${projectId}`)),
    ]);
    const create = app.call("project-file-write-text", `_p/${projectId}/notes.txt`, "hello");
    await expectHolderEndedInENOENT(holder);
    expect(await create).toMatchObject({ success: true });
    // 都是「项目刚建出来、文件还没有」的普通读结果,不是准入失败。
    expect(await reads).toEqual([
      { status: "resolved", value: { success: false, error: expect.stringMatching(/ENOENT/) } },
      { status: "resolved", value: { success: true, files: [] } },
      { status: "resolved", value: { success: false, error: expect.stringMatching(/ENOENT/) } },
      { status: "resolved", value: null },
      { status: "resolved", value: false },
      { status: "resolved", value: [] },
      { status: "resolved", value: [] },
    ]);
    expect(fs.readFileSync(path.join(app.projects, "_p", projectId, "notes.txt"), "utf8")).toBe("hello");
  });

  it("lets a workflow window read queued behind the holder resolve as empty instead of failing", async () => {
    // 窗口读一抛,渲染层就把该项目记成读损坏并发布 damaged-preview(lib/storage/storage-project-sharded.ts)。
    // 用本文件里没被保护过的项目 id:受保护登记表挂在 globalThis 上,跨用例留存。
    const app = await compose("symlinked");
    const projectId = "window-read-project";
    const holder = holdWith(app, projectId);
    const read = settle(app.call("studio-workflow-read-window", { projectId, readId: "read-raced" }));
    const create = app.call("file-storage-set", `_p/${projectId}/director`, ttsValue(["x"]));
    await expectHolderEndedInENOENT(holder);
    expect(await create).toBe(true);
    expect(await read).toMatchObject({ status: "resolved", value: { projectId, readId: "read-raced", kind: "empty", value: null } });
    expect(app.studioWorkflowProjectGate.isProtected(projectId)).toBe(false);
  });

  it("survives it also when the three calls arrive in separate macrotasks, the way IPC messages do", async () => {
    const app = await compose("canonical");
    const projectId = "default-project";
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    // 只控时序、不改结果:把持锁读的那一次 fs.promises.stat 压后到三次调用都发出之后。
    const stat = fs.promises.stat;
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const holderPath = path.join(app.projects, "_p", projectId, "README.md");
    vi.spyOn(fs.promises, "stat").mockImplementation((async (...args: Parameters<typeof fs.promises.stat>) => {
      if (args[0] === holderPath) await held;
      return stat(...args);
    }) as typeof fs.promises.stat);
    const nextTask = () => new Promise<void>((resolve) => setImmediate(resolve));

    const holder = holdWith(app, projectId);
    await nextTask();
    const read = settle(app.call("file-storage-get", `_p/${projectId}/tts`));
    await nextTask();
    const create = app.call("file-storage-set", `_p/${projectId}/tts`, ttsValue(["first"]));
    await nextTask();
    release();
    await expectHolderEndedInENOENT(holder);
    expect(await create).toBe(true);
    expect(await read).toEqual({ status: "resolved", value: null });
  });

  it("never lets a queued project-directory removal that saw no project remove the root the first write just created", async () => {
    const app = await compose("tmpdir-alias");
    const projectId = "remove-dir-project";
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const holder = holdWith(app, projectId);
    // 删整个项目目录的调用在首发写之前到达:它被准入时项目还不存在,它的前提是「删空」。
    const removal = app.call("file-storage-remove-dir", `_p/${projectId}`);
    const create = app.call("file-storage-set", `_p/${projectId}/tts`, ttsValue(["kept"]));
    await expectHolderEndedInENOENT(holder);
    // 失败关闭:项目在它等锁期间被建了出来,删除不跑进真实目录;首发写照常落盘。
    expect(await removal).toBe(false);
    expect(await create).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(app.projects, "_p", projectId, "tts.json"), "utf8"))).toEqual({ state: { voices: ["kept"] }, version: 1 });
  });

  it("never lets queued file deletions that saw no project remove content that appeared under the root meanwhile", async () => {
    const app = await compose("tmpdir-alias");
    const projectId = "sweep-project";
    const root = path.join(app.projects, "_p", projectId);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const holder = holdWith(app, projectId);
    const refused = { status: "resolved", value: { success: false, error: "Project registration changed while awaiting mutation lock" } };
    const removals = Promise.all([
      settle(app.call("file-storage-remove", `_p/${projectId}/tts`)),
      settle(app.call("project-file-delete", { projectId, relativePath: "images/a.png" })),
      settle(app.call("project-file-move", { projectId, fromRelative: "images/a.png", toRelative: "images/b.png" })),
      settle(app.call("project-file-remove-text", `_p/${projectId}/notes.txt`)),
      settle(app.call("file-storage-rename", `_p/${projectId}/draft`, `_p/${projectId}/final`)),
    ]);
    const create = app.call("file-storage-set", `_p/${projectId}/tts`, ttsValue(["kept"]));
    // 仍在同一 tick:持锁读的 stat 还没回来。此刻根已被并发首发建出,根下已有的内容用它代表
    // 「删除等锁期间落进该根的数据」(任何不经本项目互斥锁的写入方;此处直接写盘)。
    fs.mkdirSync(path.join(root, "images"), { recursive: true });
    fs.writeFileSync(path.join(root, "images", "a.png"), "image");
    fs.writeFileSync(path.join(root, "notes.txt"), "notes");
    fs.writeFileSync(path.join(root, "draft.json"), "draft");
    await expectHolderEndedInENOENT(holder);
    expect(await removals).toEqual([
      { status: "resolved", value: false },
      refused,
      refused,
      refused,
      { status: "resolved", value: false },
    ]);
    expect(await create).toBe(true);
    expect(fs.readFileSync(path.join(root, "images", "a.png"), "utf8")).toBe("image");
    expect(fs.existsSync(path.join(root, "images", "b.png"))).toBe(false);
    expect(fs.readFileSync(path.join(root, "notes.txt"), "utf8")).toBe("notes");
    expect(fs.readFileSync(path.join(root, "draft.json"), "utf8")).toBe("draft");
    expect(fs.existsSync(path.join(root, "final.json"))).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(root, "tts.json"), "utf8"))).toEqual({ state: { voices: ["kept"] }, version: 1 });
  });

  it("still lets a removal that arrives after the first write proceed", async () => {
    const app = await compose("tmpdir-alias");
    const projectId = "late-removal-project";
    const holder = holdWith(app, projectId);
    const create = app.call("file-storage-set", `_p/${projectId}/tts`, ttsValue(["first"]));
    // 这条删除在首发写之后到达:它被准入时项目已存在,照常排在写之后执行。
    const removal = app.call("file-storage-remove", `_p/${projectId}/tts`);
    await expectHolderEndedInENOENT(holder);
    expect(await create).toBe(true);
    expect(await removal).toBe(true);
    expect(fs.existsSync(path.join(app.projects, "_p", projectId, "tts.json"))).toBe(false);
  });

  it("still refuses a queued read whose project got registered at another root while it waited", async () => {
    // 重新基线只认「同一个根、从缺席到建出」;根换了就是换了,照旧拒绝。
    const app = await compose("tmpdir-alias");
    const projectId = "re-registered-project";
    const external = fs.realpathSync.native(fixtures.makeDir("default-location-external-"));
    homes.push(external);
    fs.writeFileSync(path.join(external, "tts.json"), "elsewhere");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const holder = holdWith(app, projectId);
    const read = settle(app.call("file-storage-get", `_p/${projectId}/tts`));
    app.mainPaths.projectLocationStore.set(projectId, external);
    // 持锁读也一样:根换了,它同样以准入失败结束,不跟着换到别的根上去读。
    expect(await holder).toMatchObject({ success: false, error: "Project registration changed while awaiting mutation lock" });
    expect(await read).toEqual({ status: "rejected", message: "Project registration changed while awaiting mutation lock" });
    expect(await app.call("file-storage-get", `_p/${projectId}/tts`)).toBe("elsewhere");
  });

  it("still refuses a queued read whose present root was replaced while it waited", async () => {
    // 只读不等于放宽身份校验:被准入时就在的根,等锁期间被换成别的目录,读照样拒绝。
    const app = await compose("tmpdir-alias");
    const projectId = "replaced-project";
    const root = app.projectDir(projectId);
    fs.mkdirSync(path.join(root, "notes"), { recursive: true });
    fs.writeFileSync(path.join(root, "notes", "README.md"), "readme");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const holder = app.call("project-file-read-text", { projectId, relativePath: "notes/README.md" }) as Promise<{ success: boolean }>;
    const read = settle(app.call("file-storage-get", `_p/${projectId}/tts`));
    fs.renameSync(root, `${root}-original`);
    fs.mkdirSync(path.join(root, "notes"), { recursive: true });
    fs.writeFileSync(path.join(root, "tts.json"), "replacement");
    expect(await holder).toMatchObject({ success: false, error: "Project registration changed while awaiting mutation lock" });
    expect(await read).toEqual({ status: "rejected", message: "Project registration changed while awaiting mutation lock" });
  });
});
