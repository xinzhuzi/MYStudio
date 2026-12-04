import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  existsSync: vi.fn((_target?: unknown) => true),
  mkdirSync: vi.fn(),
  writeFile: vi.fn(async () => undefined),
  readFile: vi.fn(async () => Buffer.from("image")),
  stat: vi.fn(async () => ({ size: 6 })),
  unlink: vi.fn(async () => undefined),
  renameSync: vi.fn(),
  lstatSync: vi.fn((_target?: unknown, _options?: unknown): { isFile: () => boolean } => ({ isFile: () => true })),
  rm: vi.fn(async () => undefined),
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
      writeFile: mocks.writeFile,
      readFile: mocks.readFile,
      stat: mocks.stat,
      unlink: mocks.unlink,
      rm: mocks.rm,
    },
    renameSync: mocks.renameSync,
    lstatSync: mocks.lstatSync,
  },
}));

import { registerProjectFileIpcHandlers } from "./project-file-ipc";
import { setProjectLocationResolver } from "../../storage/storage-paths";

describe("registerProjectFileIpcHandlers", () => {
  beforeEach(() => {
    mocks.handlers.clear();
    vi.clearAllMocks();
    mocks.existsSync.mockReturnValue(true);
    mocks.lstatSync.mockReturnValue({ isFile: () => true });
    mocks.readFile.mockResolvedValue(Buffer.from("image"));
    registerProjectFileIpcHandlers({
      getDataDir: () => "/data",
      getAssetsRoot: () => "/assets",
      readImageSource: async () => ({ buffer: Buffer.from("source"), mimeType: "image/png" }),
      getMimeType: () => "image/png",
    });
  });

  it("registers all project-file channels", () => {
    expect([...mocks.handlers.keys()].sort()).toEqual([
      "project-file-delete",
      "project-file-get-absolute-path",
      "project-file-list",
      "project-file-move",
      "project-file-read-base64",
      "project-file-read-text",
      "project-file-remove-text",
      "project-file-save-image",
      "project-file-write-binary",
      "project-file-write-text",
    ]);
  });

  it("deletes project files with force semantics; directory removal (no recursive) rejects to error shape", async () => {
    const del = mocks.handlers.get("project-file-delete")!;
    await expect(del({}, { projectId: "project-a", relativePath: "media/ai-image/2026-09/a.png" }))
      .resolves.toEqual({ success: true });
    // 项目根遏制:路径穿越拒绝
    const escape = await del({}, { projectId: "project-a", relativePath: "../escape.png" });
    expect(escape).toMatchObject({ success: false });
    // 目录(readdir 形状的 ENOTDIR/EPERM 等)→ 失败形状而非抛出
    mocks.rm.mockRejectedValueOnce(Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" }));
    await expect(del({}, { projectId: "project-a", relativePath: "media/ai-image/2026-09" }))
      .resolves.toMatchObject({ success: false });
  });

  it("writes text and binary files with the established result shapes", async () => {
    await expect(mocks.handlers.get("project-file-write-text")?.({}, "projects/a.json", "{}"))
      .resolves.toEqual({ success: true, filePath: "/data/projects/a.json" });
    await expect(mocks.handlers.get("project-file-write-binary")?.({}, {
      projectId: "project-a",
      relativePath: "images/frame.png",
      bytes: new Uint8Array([1, 2, 3]),
    })).resolves.toEqual({
      success: true,
      url: "project-file://project-a/images/frame.png",
      filePath: "/data/_p/project-a/images/frame.png",
      size: 3,
    });
  });

  it("read-text raw 通道(09-04 挂账根修):预览拒的尺寸 raw 可读,NUL 免预检,16MB 封顶", async () => {
    const read = mocks.handlers.get("project-file-read-text")!;
    const payload = { projectId: "project-a", relativePath: "media/ai-image/2026-09/ledger.json" };
    const MB = 1024 * 1024;

    // 小文件:两条通道同形
    mocks.stat.mockResolvedValue({ size: 6 });
    await expect(read({}, payload)).resolves.toMatchObject({ success: true, text: "image", truncated: false });

    // 3MB:预览拒(raw 缺省)——raw 全量返回
    mocks.stat.mockResolvedValue({ size: 3 * MB });
    await expect(read({}, payload)).resolves.toMatchObject({
      success: false, error: expect.stringContaining("2MB"),
    });
    await expect(read({}, { ...payload, raw: true })).resolves.toMatchObject({
      success: true, text: "image", truncated: false,
    });

    // 17MB:raw 也拒(16MB 封顶)
    mocks.stat.mockResolvedValue({ size: 17 * MB });
    await expect(read({}, { ...payload, raw: true })).resolves.toMatchObject({
      success: false, error: expect.stringContaining("16MB"),
    });

    // NUL 字节:预览拒「二进制」,raw 免预检原样返回(自家写入的 JSON 可信)
    mocks.stat.mockResolvedValue({ size: 6 });
    mocks.readFile.mockResolvedValueOnce(Buffer.from([0x61, 0x00, 0x62]));
    await expect(read({}, payload)).resolves.toMatchObject({ success: false });
    await expect(read({}, { ...payload, raw: true })).resolves.toMatchObject({ success: true });
  });

  it("moves project files within the project scope and rejects missing sources / existing targets", async () => {
    const move = mocks.handlers.get("project-file-move")!;
    const payload = {
      projectId: "project-a",
      fromRelative: "workflow-images/storyboard-flow-chapter-001-005",
      toRelative: "workflow-images/chapter-001/storyboard-flow-chapter-001-005",
    };

    mocks.existsSync.mockImplementation((target: unknown) => String(target).includes("storyboard-flow-chapter-001-005") && !String(target).includes("chapter-001/storyboard-flow"));
    await expect(move({}, payload)).resolves.toMatchObject({ success: true });
    expect(mocks.renameSync).toHaveBeenCalled();

    mocks.existsSync.mockReturnValue(true);
    await expect(move({}, payload)).resolves.toMatchObject({ success: false, error: "目标路径已存在" });
    mocks.existsSync.mockReturnValue(false);

    mocks.existsSync.mockReturnValue(false);
    await expect(move({}, payload)).resolves.toMatchObject({ success: false, error: "源路径不存在" });

    await expect(move({}, {
      projectId: "project-a",
      fromRelative: "../../etc/passwd",
      toRelative: "workflow-images/x",
    })).resolves.toMatchObject({ success: false });
  });

  it("rejects empty binary files and preserves base64 read metadata", async () => {
    await expect(mocks.handlers.get("project-file-write-binary")?.({}, {
      projectId: "project-a",
      relativePath: "images/frame.png",
      bytes: new Uint8Array(),
    })).resolves.toEqual({ success: false, error: "项目文件为空" });

    await expect(mocks.handlers.get("project-file-read-base64")?.(
      {},
      "project-file://project-a/images/frame.png",
    )).resolves.toEqual({
      success: true,
      base64: "data:image/png;base64,aW1hZ2U=",
      mimeType: "image/png",
      size: 5,
    });
  });

  it("atomically replaces existing regular files only with explicit opt-in", async () => {
    const move = mocks.handlers.get("project-file-move")!;
    const payload = {
      projectId: "project-a",
      fromRelative: "store/extraction/extraction-run.json.tmp",
      toRelative: "store/extraction/extraction-run.json",
    };

    await expect(move({}, { ...payload, replaceExisting: false })).resolves.toMatchObject({
      success: false, error: "目标路径已存在",
    });
    expect(mocks.renameSync).not.toHaveBeenCalled();
    await expect(move({}, { ...payload, replaceExisting: true })).resolves.toMatchObject({ success: true });
    expect(mocks.renameSync).toHaveBeenCalledWith(
      "/data/_p/project-a/store/extraction/extraction-run.json.tmp",
      "/data/_p/project-a/store/extraction/extraction-run.json",
    );
    expect(mocks.unlink).not.toHaveBeenCalled();
    expect(mocks.rm).not.toHaveBeenCalled();
  });

  it.each(["source", "target"])("rejects a non-regular %s during replacement", async (nonRegular) => {
    mocks.lstatSync.mockImplementation((target) => ({
      isFile: () => nonRegular === "source" ? !String(target).endsWith(".tmp") : String(target).endsWith(".tmp"),
    }));
    await expect(mocks.handlers.get("project-file-move")!({}, {
      projectId: "project-a",
      fromRelative: "store/extraction/ledger.json.tmp",
      toRelative: "store/extraction/ledger.json",
      replaceExisting: true,
    })).resolves.toMatchObject({ success: false });
    expect(mocks.renameSync).not.toHaveBeenCalled();
  });

  it.each(["fromRelative", "toRelative"])("rejects replacement path escape in %s", async (field) => {
    await expect(mocks.handlers.get("project-file-move")!({}, {
      projectId: "project-a",
      fromRelative: "store/extraction/ledger.json.tmp",
      toRelative: "store/extraction/ledger.json",
      replaceExisting: true,
      [field]: "../../outside.json",
    })).resolves.toMatchObject({ success: false });
    expect(mocks.renameSync).not.toHaveBeenCalled();
  });

  it("rejects an opt-in directory source even when the target is absent", async () => {
    mocks.existsSync.mockImplementation((target) => String(target).endsWith(".tmp"));
    mocks.lstatSync.mockReturnValue({ isFile: () => false });
    await expect(mocks.handlers.get("project-file-move")!({}, {
      projectId: "project-a",
      fromRelative: "store/extraction/ledger.json.tmp",
      toRelative: "store/extraction/ledger.json",
      replaceExisting: true,
    })).resolves.toMatchObject({ success: false });
    expect(mocks.renameSync).not.toHaveBeenCalled();
  });

  it("returns rename errors without deleting either file", async () => {
    mocks.renameSync.mockImplementationOnce(() => { throw new Error("EACCES: rename denied"); });
    await expect(mocks.handlers.get("project-file-move")!({}, {
      projectId: "project-a",
      fromRelative: "store/extraction/ledger.json.tmp",
      toRelative: "store/extraction/ledger.json",
      replaceExisting: true,
    })).resolves.toMatchObject({ success: false, error: "EACCES: rename denied" });
    expect(mocks.renameSync).toHaveBeenCalledTimes(1);
    expect(mocks.unlink).not.toHaveBeenCalled();
    expect(mocks.rm).not.toHaveBeenCalled();
  });

  it.each([
    ["project-file-write-text", "_p/protected/studio-workflow/manifest.json", "{}"],
    ["project-file-remove-text", "_p/protected/studio-workflow-store.json", undefined],
    ["project-file-write-binary", { projectId: "protected", relativePath: "store/studio-workflow/manifest.json", bytes: new Uint8Array([1]) }, undefined],
    ["project-file-save-image", { projectId: "protected", relativePath: "studio-workflow/core.json", source: "image" }, undefined],
    ["project-file-delete", { projectId: "protected", relativePath: "studio-workflow-store.json" }, undefined],
    ["project-file-move", { projectId: "protected", fromRelative: "notes", toRelative: "store" }, undefined],
    ["project-file-move", { projectId: "protected", fromRelative: "studio-workflow", toRelative: "notes" }, undefined],
  ])("fences protected %s before target resolution or image-source access", async (channel, payload, value) => {
    const getDataDir = vi.fn(() => { throw new Error("resolver side effect"); });
    const frame = { url: "file:///application/renderer/index.html" };
    const sender = { mainFrame: frame, isDestroyed: () => false, getURL: () => frame.url };
    const window = { webContents: sender, isDestroyed: () => false };
    const event = { sender, senderFrame: frame };

    const readImageSource = vi.fn(async () => ({ buffer: Buffer.from("source"), mimeType: "image/png" }));
    registerProjectFileIpcHandlers({
      getDataDir, getAssetsRoot: () => "/assets", readImageSource, getMimeType: () => "image/png",
      studioWorkflowProjectGate: { isProtected: (id: string) => id === "protected" },
      getWindow: () => window,
    } as unknown as Parameters<typeof registerProjectFileIpcHandlers>[0]);
    await expect(mocks.handlers.get(channel as string)!(event, payload, value)).resolves.toMatchObject({ success: false });
    expect(getDataDir).not.toHaveBeenCalled();
    expect(readImageSource).not.toHaveBeenCalled();
    expect(mocks.writeFile).not.toHaveBeenCalled();
    expect(mocks.renameSync).not.toHaveBeenCalled();
    expect(mocks.rm).not.toHaveBeenCalled();
    expect(mocks.unlink).not.toHaveBeenCalled();
    registerProjectFileIpcHandlers({
      getDataDir: () => "/data", getAssetsRoot: () => "/assets",
      readImageSource: async () => ({ buffer: Buffer.from("source"), mimeType: "image/png" }), getMimeType: () => "image/png",
    });
  });
});

describe("project-file-write-text 的 _p 虚拟键重定向", () => {
  it("已注册外部位置的项目：文本键直达项目目录，磁盘上不出现 _p 中间层", async () => {
    setProjectLocationResolver(() => "/projects/IP/MA");
    try {
      await expect(
        mocks.handlers.get("project-file-write-text")?.({}, "_p/project-ext/novel/source-bible.md", "# 原著圣经"),
      ).resolves.toEqual({ success: true, filePath: "/projects/IP/MA/novel/source-bible.md" });
    } finally {
      setProjectLocationResolver(null);
    }
  });

  it("store 布局 v1：白名单段的文本键落 <项目根>/store/（README 守护与 file-storage 通道同位）", async () => {
    setProjectLocationResolver(() => "/projects/IP/MA");
    try {
      await expect(
        mocks.handlers.get("project-file-write-text")?.({}, "_p/project-ext/studio-workflow/README.md", "# 分片目录"),
      ).resolves.toEqual({ success: true, filePath: "/projects/IP/MA/store/studio-workflow/README.md" });
      // 非白名单段（novel 镜像等）不受影响
      await expect(
        mocks.handlers.get("project-file-write-text")?.({}, "_p/project-ext/novel/source-bible.md", "# 原著圣经"),
      ).resolves.toEqual({ success: true, filePath: "/projects/IP/MA/novel/source-bible.md" });
    } finally {
      setProjectLocationResolver(null);
    }
  });

  it("未注册位置的项目保持 legacy userData/_p 回退", async () => {
    await expect(
      mocks.handlers.get("project-file-write-text")?.({}, "_p/project-a/novel/source-bible.md", "# 原著圣经"),
    ).resolves.toEqual({ success: true, filePath: "/data/_p/project-a/novel/source-bible.md" });
  });
});

describe("project-file-read-base64 双 scheme(09-09 阶段2 批3)", () => {
  beforeEach(() => {
    mocks.handlers.clear();
    vi.clearAllMocks();
    registerProjectFileIpcHandlers({
      getDataDir: () => "/data",
      getAssetsRoot: () => "/assets",
      readImageSource: async () => ({ buffer: Buffer.from("source"), mimeType: "image/png" }),
      getMimeType: () => "image/png",
    });
  });

  it("asset-file:// 解析到资产树并返回 b64", async () => {
    const read = mocks.handlers.get("project-file-read-base64")!;
    const result = await read({}, "asset-file://scene/main.png");
    expect(result).toMatchObject({ success: true, base64: "data:image/png;base64,aW1hZ2U=" });
  });

  it("asset-file:// 路径穿越被 containment 拒绝", async () => {
    const read = mocks.handlers.get("project-file-read-base64")!;
    const result = await read({}, "asset-file://../../etc/passwd");
    expect(result).toMatchObject({ success: false });
  });

  it("project-file:// 行为不变", async () => {
    const read = mocks.handlers.get("project-file-read-base64")!;
    const result = await read({}, "project-file://project-a/media/a.png");
    expect(result).toMatchObject({ success: true });
  });
});
