import fs from "node:fs";
import path from "node:path";
import { prettyJson } from "./pretty-json";
import type { DefaultProjectLocation } from "./default-project-locations";

/**
 * Main-process authority for per-project external locations.
 *
 * File: <userData>/project-locations.json — { "version": 1, "locations": { [pid]: absPath } }
 *
 * The renderer-side registry (`Project.location` in mystudio-project-store.json) is
 * display-only; every `_p/<pid>` path resolution in the main process is redirected
 * according to THIS table (see storage-paths.ts setProjectLocationResolver).
 */

/**
 * 登记权威(project-locations 的 `all`):调用它只返回**外部位置表**——资产库/TTS 家
 * (asset-home.ts)把每条登记都当作持有资产库的候选根,默认位置项目绝不能混进这张表。
 * `defaultProjectLocation` 供存盘准入门(studio-workflow-project-gate /
 * studio-workflow-read-window 的 admitProject)定位表里没有的默认位置项目
 * (`<projects 数据根>/_p/<projectId>`);组合根注入,独立测试的注册表可以不带。
 */
export type ProjectLocationRegistry = (() => Record<string, string>) & {
  defaultProjectLocation?: (projectId: string) => DefaultProjectLocation | null;
};

export type ProjectLocationStore = {
  get: (projectId: string) => string | undefined;
  set: (projectId: string, dir: string) => void;
  delete: (projectId: string) => void;
  all: ProjectLocationRegistry;
  filePath: () => string;
};

type CreateProjectLocationStoreOptions = {
  userDataPath: string;
  /**
   * Application projects data root (<basePath>/projects). New locations must not
   * be registered inside it (and must not contain it). Optional so standalone
   * tests can construct the store without a storage manager.
   */
  getProjectsDataRoot?: () => string;
  /**
   * 默认位置项目定位器(组合根注入):只挂在 `all` 这个函数对象上供存盘准入门使用,
   * `all()` 的返回值(外部位置表)不受影响。缺省=该注册表不认识默认位置项目。
   */
  getDefaultProjectLocation?: (projectId: string) => DefaultProjectLocation | null;
};

const FILE_VERSION = 1;

/**
 * Realpath-normalize a path for comparison purposes: existing segments resolve
 * through symlinks; missing tail segments ride on the nearest existing ancestor
 * (same semantics as storage-paths.ts canonicalPath, kept private here because
 * storage-paths does not export it). Prevents symlinked paths from bypassing
 * the nesting/duplicate guards in set().
 */
function canonicalPath(input: string): string {
  const unresolved: string[] = [];
  let current = path.resolve(input);
  while (true) {
    try {
      const resolved = fs.realpathSync(current);
      return path.join(resolved, ...unresolved);
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return path.resolve(input);
      unresolved.unshift(path.basename(current));
      current = parent;
    }
  }
}

function samePath(left: string, right: string): boolean {
  return canonicalPath(left).toLowerCase() === canonicalPath(right).toLowerCase();
}

function containsPath(parent: string, child: string): boolean {
  const normalizedParent = canonicalPath(parent).toLowerCase();
  const normalizedChild = canonicalPath(child).toLowerCase();
  if (normalizedChild === normalizedParent) return true;
  return normalizedChild.startsWith(`${normalizedParent}${path.sep}`);
}

function isValidProjectId(projectId: string): boolean {
  return (
    typeof projectId === "string" &&
    projectId.length > 0 &&
    !projectId.includes("/") &&
    !projectId.includes("\\") &&
    !projectId.includes("\0")
  );
}

function parseLocationsFile(raw: string): Record<string, string> | null {
  try {
    const parsed = JSON.parse(raw) as { locations?: unknown };
    const locations = parsed?.locations;
    if (!locations || typeof locations !== "object" || Array.isArray(locations)) return null;
    const result: Record<string, string> = {};
    for (const [pid, value] of Object.entries(locations as Record<string, unknown>)) {
      if (typeof value === "string" && value) result[pid] = value;
    }
    return result;
  } catch {
    return null;
  }
}

export function createProjectLocationStore({
  userDataPath,
  getProjectsDataRoot,
  getDefaultProjectLocation,
}: CreateProjectLocationStoreOptions): ProjectLocationStore {
  const locationsFilePath = path.join(userDataPath, "project-locations.json");
  let locations: Record<string, string> = {};

  const load = () => {
    try {
      if (!fs.existsSync(locationsFilePath)) return;
      const parsed = parseLocationsFile(fs.readFileSync(locationsFilePath, "utf-8"));
      if (parsed) locations = parsed;
    } catch (error) {
      console.warn("Failed to load project locations:", error);
    }
  };
  load();

  const persist = (nextLocations: Record<string, string>) => {
    fs.mkdirSync(path.dirname(locationsFilePath), { recursive: true });
    const temporaryPath = `${locationsFilePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryPath, prettyJson({ version: FILE_VERSION, locations: nextLocations }), "utf-8");
    fs.renameSync(temporaryPath, locationsFilePath);
  };

  const set = (projectId: string, dir: string) => {
    if (!isValidProjectId(projectId)) throw new Error("项目 ID 无效");
    if (typeof dir !== "string" || !dir.trim()) throw new Error("项目位置不能为空");
    if (!path.isAbsolute(dir)) throw new Error("项目位置必须是绝对路径");
    const normalizedDir = path.resolve(dir.trim());

    const dataRoot = getProjectsDataRoot?.();
    if (dataRoot && containsPath(dataRoot, normalizedDir)) {
      throw new Error("项目位置不能位于应用数据目录内部");
    }
    if (dataRoot && containsPath(normalizedDir, dataRoot)) {
      throw new Error("项目位置不能包含应用数据目录");
    }

    for (const [otherPid, otherDir] of Object.entries(locations)) {
      if (otherPid === projectId) continue;
      if (samePath(otherDir, normalizedDir)) {
        throw new Error(`项目位置已被项目 ${otherPid} 使用`);
      }
      if (containsPath(otherDir, normalizedDir) || containsPath(normalizedDir, otherDir)) {
        throw new Error(`项目位置与项目 ${otherPid} 的位置存在嵌套`);
      }
    }

    const nextLocations = { ...locations, [projectId]: normalizedDir };
    persist(nextLocations);
    locations = nextLocations;
  };

  const remove = (projectId: string) => {
    if (!(projectId in locations)) return;
    const nextLocations = { ...locations };
    delete nextLocations[projectId];
    persist(nextLocations);
    locations = nextLocations;
  };

  // `all` 只返回外部位置表;默认位置定位器作为函数对象上的可选伴随,仅准入门消费。
  const all: ProjectLocationRegistry = () => ({ ...locations });
  if (getDefaultProjectLocation) all.defaultProjectLocation = getDefaultProjectLocation;

  return {
    get: (projectId) => locations[projectId],
    set,
    delete: remove,
    all,
    filePath: () => locationsFilePath,
  };
}
