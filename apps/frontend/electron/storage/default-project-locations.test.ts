// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { isDefaultLocationProjectId, locateDefaultProjectLocation } from "./default-project-locations";

const fixtures = createStorageTestFixtures();
const roots: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

/** 规范数据根,对应 main-paths.ts getDataDir() 在根解析处做的那一次。 */
function fixture() {
  const dataRoot = fs.realpathSync.native(fixtures.makeDir("default-location-unit-"));
  roots.push(dataRoot);
  const container = path.join(dataRoot, "_p");
  const root = (projectId: string) => path.join(container, projectId);
  return { dataRoot, container, root };
}

describe("default-location project locator", () => {
  it("reports an untouched location as absent with a single lstat and no disk writes", () => {
    const f = fixture();
    const lstat = vi.spyOn(fs, "lstatSync");
    const writes = ["mkdirSync", "writeFileSync", "renameSync", "symlinkSync", "rmSync"].map((name) => vi.spyOn(fs, name as "mkdirSync"));
    expect(locateDefaultProjectLocation(f.dataRoot, "default-project")).toEqual({ kind: "absent", root: f.root("default-project") });
    expect(lstat).toHaveBeenCalledTimes(1);
    expect(lstat).toHaveBeenCalledWith(f.root("default-project"));
    for (const write of writes) expect(write).not.toHaveBeenCalled();
    expect(fs.existsSync(f.container)).toBe(false);
  });

  it("reports an existing regular directory as present at its canonical path", () => {
    const f = fixture();
    fs.mkdirSync(f.root("present-project"), { recursive: true });
    expect(locateDefaultProjectLocation(f.dataRoot, "present-project")).toEqual({ kind: "present", root: f.root("present-project") });
  });

  it("refuses ids that are not a single safe path segment or that are reserved under _p", () => {
    const f = fixture();
    // 保留名连同同一个物理位置的其他拼写:迁移标记文件 `_p/_migrated.json`(lib/storage/storage-migration.ts:18
    // 的键 `_p/_migrated` 落盘、storage-manager.ts:510 导入时删它),以及列目录时一直隐藏的目录名 `_p/_migrated`。
    // 不区分大小写 = macOS/Windows 默认卷;段尾点与空格 = Win32 路径规范化会去掉它们(未在 Windows 实测)。
    for (const projectId of ["", ".", "..", "nested/project", "a\\b", "a\0b", "_migrated", "_migrated.json",
      "_MIGRATED", "_MIGRATED.JSON", "_migrated.json.", "_migrated.json "]) {
      expect(isDefaultLocationProjectId(projectId), `id ${JSON.stringify(projectId)}`).toBe(false);
      expect(locateDefaultProjectLocation(f.dataRoot, projectId), `id ${JSON.stringify(projectId)}`).toBeNull();
    }
    expect(isDefaultLocationProjectId("default-project")).toBe(true);
    expect(isDefaultLocationProjectId("desktop-remotion-smoke-project")).toBe(true);
  });

  it("refuses a location occupied by a symlink or a regular file instead of a project directory", () => {
    const f = fixture();
    const target = fs.realpathSync.native(fixtures.makeDir("default-location-unit-target-"));
    roots.push(target);
    fs.mkdirSync(f.container, { recursive: true });
    fs.symlinkSync(target, f.root("linked-project"));
    fs.writeFileSync(f.root("file-project"), "not a directory");
    expect(locateDefaultProjectLocation(f.dataRoot, "linked-project")).toBeNull();
    expect(locateDefaultProjectLocation(f.dataRoot, "file-project")).toBeNull();
    expect(fs.readdirSync(target)).toEqual([]);
  });

  it("refuses a project reached through a symlinked _p container", () => {
    const f = fixture();
    const elsewhere = fs.realpathSync.native(fixtures.makeDir("default-location-unit-elsewhere-"));
    roots.push(elsewhere);
    fs.mkdirSync(path.join(elsewhere, "relocated-project"));
    fs.symlinkSync(elsewhere, f.container);
    expect(locateDefaultProjectLocation(f.dataRoot, "relocated-project")).toBeNull();
  });

  it("refuses a case alias of a project directory on case-insensitive volumes", () => {
    const f = fixture();
    fs.mkdirSync(f.root("mixed-case-project"), { recursive: true });
    if (!fs.existsSync(f.root("MIXED-CASE-PROJECT"))) return;
    expect(locateDefaultProjectLocation(f.dataRoot, "mixed-case-project")).toEqual({ kind: "present", root: f.root("mixed-case-project") });
    expect(locateDefaultProjectLocation(f.dataRoot, "MIXED-CASE-PROJECT")).toBeNull();
  });

  it("surfaces a container that is not a directory instead of reporting absence", () => {
    const f = fixture();
    fs.writeFileSync(f.container, "not a directory");
    expect(() => locateDefaultProjectLocation(f.dataRoot, "default-project")).toThrow(/ENOTDIR/);
  });
});
