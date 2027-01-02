/* @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fileStorage as facadeFileStorage } from "./indexed-db-storage";
import { fileStorage } from "./indexed-db-storage";
import { getPersistenceFailures } from "./persistence-status";
import {
  migrateToProjectStorage as facadeMigrateToProjectStorage,
  recoverFromLegacy as facadeRecoverFromLegacy,
} from "./storage-migration";
import { migrateToProjectStorage, recoverFromLegacy } from "./storage-migration";

describe("fileStorage legacy MYStudio key migration", () => {
  it("keeps root storage facades identical to canonical exports", () => {
    expect(facadeFileStorage).toBe(fileStorage);
    expect(facadeMigrateToProjectStorage).toBe(migrateToProjectStorage);
    expect(facadeRecoverFromLegacy).toBe(recoverFromLegacy);
  });

  beforeEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (typeof window !== "undefined") {
      Reflect.deleteProperty(window, "fileStorage");
    }
  });

  function installElectronStorage(initial: Record<string, string>) {
    const values = new Map(Object.entries(initial));
    const getItem = vi.fn(async (key: string) => values.get(key) ?? null);
    const setItem = vi.fn(async (key: string, value: string) => {
      values.set(key, value);
      return true;
    });
    Object.defineProperty(window, "fileStorage", {
      configurable: true,
      value: {
        getItem,
        setItem,
        removeItem: vi.fn(async (key: string) => values.delete(key)),
        renameItem: vi.fn(async (fromKey: string, toKey: string) => {
          const value = values.get(fromKey);
          if (value === undefined) return false;
          values.set(toKey, value);
          values.delete(fromKey);
          return true;
        }),
        exists: vi.fn(async (key: string) => values.has(key)),
        listKeys: vi.fn(async () => []),
        listDirs: vi.fn(async () => []),
        removeDir: vi.fn(async () => true),
      },
    });
    return { values, setItem };
  }

  it("does not throw when browser storage globals are unavailable", async () => {
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("localStorage", undefined);

    await expect(fileStorage.getItem("mystudio-project-store")).resolves.toBeNull();
    await expect(fileStorage.setItem("mystudio-project-store", "{}"))
      .resolves.toBeUndefined();
    await expect(fileStorage.removeItem("mystudio-project-store"))
      .resolves.toBeUndefined();
  });

  it("skips migrations when window is unavailable", async () => {
    vi.stubGlobal("window", undefined);

    await expect(migrateToProjectStorage()).resolves.toBeUndefined();
    await expect(recoverFromLegacy()).resolves.toBeUndefined();
  });

  it("copies legacy root store files without removing the unconfirmed source", async () => {
    const legacyPayload = JSON.stringify({
      state: {
        projects: [
          { id: "p1", name: "旧项目", createdAt: 1, updatedAt: 1 },
          { id: "p2", name: "旧项目 2", createdAt: 2, updatedAt: 2 },
        ],
        activeProjectId: "p1",
      },
      version: 0,
    });
    const getItem = vi.fn(async (key: string) => {
      if (key === "mystudio-project-store") return null;
      if (key === "mo" + "yin-project-store") return legacyPayload;
      return null;
    });
    const renameItem = vi.fn(async () => true);
    Object.defineProperty(window, "fileStorage", {
      configurable: true,
      value: {
        getItem,
        setItem: vi.fn(async () => true),
        removeItem: vi.fn(async () => true),
        renameItem,
        exists: vi.fn(async () => false),
        listKeys: vi.fn(async () => []),
        listDirs: vi.fn(async () => []),
        removeDir: vi.fn(async () => true),
      },
    });

    await expect(fileStorage.getItem("mystudio-project-store")).resolves.toBe(legacyPayload);

    expect(getItem).toHaveBeenCalledWith("mystudio-project-store");
    expect(getItem).toHaveBeenCalledWith("mo" + "yin-project-store");
    expect(renameItem).not.toHaveBeenCalled();
    expect(window.fileStorage!.setItem).toHaveBeenCalledWith("mystudio-project-store", legacyPayload);
  });

  it("does not migrate unknown legacy project keys", async () => {
    const { values, setItem } = installElectronStorage({
      "mystudio-project-store": JSON.stringify({
        state: {
          projects: [{ id: "p1" }],
          activeProjectId: "p1",
        },
      }),
      "mystudio-script-store": JSON.stringify({
        state: {
          projects: {
            p1: { rawScript: "known project script" },
            "../outside": { rawScript: "unknown project script" },
          },
        },
      }),
    });

    await migrateToProjectStorage();

    expect(values.has("_p/p1/script")).toBe(true);
    expect(values.has("_p/../outside/script")).toBe(false);
    expect(setItem).toHaveBeenCalledWith("_p/_migrated", expect.any(String));
  });

  it("does not mark migration complete after a malformed legacy store", async () => {
    const { values } = installElectronStorage({
      "mystudio-project-store": JSON.stringify({
        state: {
          projects: [{ id: "p1" }],
          activeProjectId: "p1",
        },
      }),
      "mystudio-script-store": "{ malformed",
    });

    await migrateToProjectStorage();

    expect(values.has("_p/_migrated")).toBe(false);
  });

  it("marks an empty project index as migrated without creating project files", async () => {
    const { values } = installElectronStorage({
      "mystudio-project-store": JSON.stringify({ state: { projects: [] } }),
    });

    await migrateToProjectStorage();

    expect(values.has("_p/_migrated")).toBe(true);
    expect([...values.keys()].filter((key) => key.startsWith("_p/") && key !== "_p/_migrated"))
      .toEqual([]);
  });

  it("skips malformed flat-store entries without aborting migration", async () => {
    const { values } = installElectronStorage({
      "mystudio-project-store": JSON.stringify({ state: { projects: [{ id: "p1" }] } }),
      "mystudio-media-store": JSON.stringify({
        state: {
          mediaFiles: [null, { id: "media-1", projectId: "p1" }],
          folders: [null, { id: "folder-1", projectId: "p1" }],
        },
      }),
    });

    await migrateToProjectStorage();

    const projectMedia = JSON.parse(values.get("_p/p1/media") ?? "{}");
    expect(projectMedia.state.mediaFiles).toEqual([{ id: "media-1", projectId: "p1" }]);
    expect(projectMedia.state.folders).toEqual([{ id: "folder-1", projectId: "p1" }]);
  });

  it("recovers only richer data for known projects from legacy stores", async () => {
    const currentP1 = JSON.stringify({
      state: { activeProjectId: "p1", projectData: {} },
    });
    const currentP2 = JSON.stringify({
      state: {
        activeProjectId: "p2",
        projectData: {},
      },
    });
    const currentP3 = JSON.stringify({
      state: {
        activeProjectId: "p3",
        projectData: { rawScript: "already has a rich script" },
      },
    });
    const { values, setItem } = installElectronStorage({
      "_p/_migrated": JSON.stringify({ version: 1 }),
      "mystudio-project-store": JSON.stringify({
        state: { projects: [{ id: "p1" }, { id: "p2" }, { id: "p3" }] },
      }),
      "mystudio-script-store": JSON.stringify({
        state: {
          projects: {
            p1: { rawScript: "1234567890" },
            p2: { rawScript: "12345678901" },
            p3: { rawScript: "legacy rich script" },
            unknown: { rawScript: "unknown project script" },
          },
        },
        version: 3,
      }),
      "_p/p1/script": currentP1,
      "_p/p2/script": currentP2,
      "_p/p3/script": currentP3,
    });

    await recoverFromLegacy();

    expect(values.get("_p/p1/script")).toBe(currentP1);
    expect(JSON.parse(values.get("_p/p2/script") ?? "{}").state.projectData.rawScript)
      .toBe("12345678901");
    expect(values.get("_p/p3/script")).toBe(currentP3);
    expect(values.has("_p/unknown/script")).toBe(false);
    expect(setItem).toHaveBeenCalledWith("_p/p2/script", expect.any(String));
  });

  it("does not treat malformed recovery payloads as rich data", async () => {
    const { values, setItem } = installElectronStorage({
      "_p/_migrated": JSON.stringify({ version: 1 }),
      "mystudio-project-store": JSON.stringify({ state: { projects: [{ id: "p1" }] } }),
      "mystudio-script-store": JSON.stringify({
        state: { projects: { p1: null } },
      }),
      "_p/p1/script": JSON.stringify({ state: { activeProjectId: "p1", projectData: {} } }),
    });

    await recoverFromLegacy();

    expect(values.get("_p/p1/script")).toContain('"projectData":{}');
    expect(setItem).not.toHaveBeenCalledWith("_p/p1/script", expect.any(String));
  });

  // 1231:读失败的上报要带底层错误的原话;之后同一键的写、删被拦,报错也带原因。拦不拦的逻辑不变。
  const ALIAS_REASON = "Error invoking remote method 'file-storage-get': Error: Read requires canonical path segments, without alias: /tmp → /private/tmp";
  const failuresFor = (key: string) => getPersistenceFailures().filter((entry) => entry.key === key);

  it("reports why a read failed and keeps naming that reason while the key's writes and removals are blocked", async () => {
    const { values, setItem } = installElectronStorage({ neighbour: "{}" });
    window.fileStorage!.getItem = vi.fn(async (key: string) => {
      if (key === "unreadable-key") throw new Error(ALIAS_REASON);
      return values.get(key) ?? null;
    });
    await expect(fileStorage.getItem("unreadable-key")).rejects.toThrow(ALIAS_REASON);
    expect(failuresFor("read:unreadable-key")).toEqual([
      { key: "read:unreadable-key", operation: "read", message: `读取失败，已阻止覆盖：unreadable-key（原因：${ALIAS_REASON}）` },
    ]);
    // 读没恢复:同一键的写、删照旧拦下,一个字节都不落盘;报错带上原因。
    await expect(fileStorage.setItem("unreadable-key", "{}")).rejects.toThrow(`读取尚未恢复，已阻止覆盖：unreadable-key（原因：${ALIAS_REASON}）`);
    await expect(fileStorage.removeItem("unreadable-key")).rejects.toThrow(`读取尚未恢复，已阻止移除：unreadable-key（原因：${ALIAS_REASON}）`);
    expect(setItem).not.toHaveBeenCalled();
    expect(values.has("unreadable-key")).toBe(false);
    // 别的键不受牵连。
    await expect(fileStorage.setItem("neighbour", "{\"v\":2}")).resolves.toBeUndefined();
    expect(values.get("neighbour")).toBe("{\"v\":2}");
    // 读恢复之后:键出表、失败清除,写与删照常。
    window.fileStorage!.getItem = vi.fn(async (key: string) => values.get(key) ?? null);
    await expect(fileStorage.getItem("unreadable-key")).resolves.toBeNull();
    expect(failuresFor("read:unreadable-key")).toEqual([]);
    await expect(fileStorage.setItem("unreadable-key", "{}")).resolves.toBeUndefined();
    expect(setItem).toHaveBeenCalledWith("unreadable-key", "{}");
    await expect(fileStorage.removeItem("unreadable-key")).resolves.toBeUndefined();
    expect(values.has("unreadable-key")).toBe(false);
  });

  it("keeps the reason to one line of at most 240 characters", async () => {
    installElectronStorage({});
    window.fileStorage!.getItem = vi.fn(async (key: string) => {
      if (key === "unreadable-long-key") throw new Error(`first line\n${"x".repeat(300)}\n  last line  `);
      return null;
    });
    await expect(fileStorage.getItem("unreadable-long-key")).rejects.toThrow();
    const message = failuresFor("read:unreadable-long-key")[0]!.message;
    const reason = message.slice(message.indexOf("（原因：") + "（原因：".length, -1);
    expect(message.startsWith("读取失败，已阻止覆盖：unreadable-long-key（原因：")).toBe(true);
    expect(reason).toHaveLength(240);
    expect(reason.startsWith("first line x")).toBe(true);
    expect(reason.endsWith("…")).toBe(true);
    expect(reason).not.toMatch(/[\r\n]/);
    // 收尾:读恢复,键出表、失败清除,不留给别的用例。
    window.fileStorage!.getItem = vi.fn(async () => null);
    await expect(fileStorage.getItem("unreadable-long-key")).resolves.toBeNull();
    expect(failuresFor("read:unreadable-long-key")).toEqual([]);
  });

  // 0102 R7:原因提取排在「记入读失败表」之前——抛出来的东西再怪(没有 toString、toString 会抛),保护也不能丢。
  it.each([
    { label: "an object without a prototype", thrown: Object.create(null) },
    { label: "an object whose toString throws", thrown: { toString() { throw new Error("no text for you"); } } },
  ])("keeps protecting the key after a read fails with $label", async ({ thrown }) => {
    const { values, setItem } = installElectronStorage({ neighbour: "{}" });
    window.fileStorage!.getItem = vi.fn(async (key: string) => {
      if (key === "odd-key") throw thrown;
      return values.get(key) ?? null;
    });
    // 抛回的是原来那个东西,不是提取原因时的报错。
    await expect(fileStorage.getItem("odd-key")).rejects.toBe(thrown);
    expect(failuresFor("read:odd-key")).toEqual([
      { key: "read:odd-key", operation: "read", message: "读取失败，已阻止覆盖：odd-key（原因：原因未记录）" },
    ]);
    // 键进了读失败表:同一键的写、删照旧拦下,报错带占位原因;一个字节都不落盘。
    await expect(fileStorage.setItem("odd-key", "{}")).rejects.toThrow("读取尚未恢复，已阻止覆盖：odd-key（原因：原因未记录）");
    await expect(fileStorage.removeItem("odd-key")).rejects.toThrow("读取尚未恢复，已阻止移除：odd-key（原因：原因未记录）");
    expect(setItem).not.toHaveBeenCalled();
    expect(values.has("odd-key")).toBe(false);
    // 收尾:读恢复,键出表、失败清除,不留给别的用例。
    window.fileStorage!.getItem = vi.fn(async (key: string) => values.get(key) ?? null);
    await expect(fileStorage.getItem("odd-key")).resolves.toBeNull();
    expect(failuresFor("read:odd-key")).toEqual([]);
  });
});
