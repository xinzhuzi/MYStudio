import fs from "node:fs";
import path from "node:path";

/**
 * 默认位置项目:`<projects 数据根>/_p/<projectId>`(storage-paths.ts resolveProjectRootPath
 * 的 legacy 分支)。外部位置表从不登记它们,存盘准入门经本定位器认领。
 */
export type DefaultProjectLocation =
  /** 已存在的普通目录;`root` 是它的规范路径(realpath),经 `_p/` 直达、不带任何别名。 */
  | { kind: "present"; root: string }
  /** 该位置盘上还没有任何东西:项目由首次写入创建(读=不存在,不建目录)。 */
  | { kind: "absent"; root: string };

/**
 * `_p/` 下不属于任何项目的保留名。项目 id 的物理根正是 `_p/<id>`,所以它们不能同时是项目 id:
 * - `_migrated.json`:启动迁移标记文件。键 `_p/_migrated`(lib/storage/storage-migration.ts:18)经
 *   resolveDataFilePath 落成 `<数据根>/_p/_migrated.json`,storage-manager.ts 导入时删它。
 * - `_migrated`:file-storage-ipc.ts 列目录时一直对渲染层隐藏的目录名。
 */
const RESERVED_PROJECT_NAMES: readonly string[] = ["_migrated", "_migrated.json"];

/**
 * 同一个物理位置的其他拼写也算保留名:macOS/Windows 的默认卷不区分大小写;Windows 的 Win32 路径
 * 规范化会去掉路径段尾部的点与空格(文档行为,未在 Windows 上实测)。被多拒的只有这类名字,
 * 正常的项目 id(UUID、default-project)不受影响。
 */
function isReservedProjectName(projectId: string): boolean {
  const folded = projectId.replace(/[. ]+$/, "").toLowerCase();
  return RESERVED_PROJECT_NAMES.some((name) => name === folded);
}

/** 合法的默认位置 id:单段、不是 `.`/`..`、不含路径分隔符与 NUL、不是 `_p/` 的保留名。 */
export function isDefaultLocationProjectId(projectId: unknown): projectId is string {
  return typeof projectId === "string" && projectId.length > 0 && projectId !== "." && projectId !== ".." &&
    !projectId.includes("/") && !projectId.includes("\\") && !projectId.includes("\0") &&
    !isReservedProjectName(projectId);
}

function isENOENT(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/**
 * 定位默认位置项目的物理根。`projectsDataRoot` 必须已是规范数据根(main-paths.ts
 * getDataDir() 在根的解析处 realpath 过一次):数据目录可能经别名到达(macOS tmpdir 的
 * /var→/private/var、应用数据目录本身是符号链接),由根拼出的文件路径随之都是规范路径,
 * 准入门逐段拒绝别名的校验不必放宽。
 *
 * 只读:位置空着时只做一次 lstat 就返回 `absent`,不建目录、不写盘。
 * 返回 null = 该 id 没有可承认的默认位置:id 非法/保留名,或该位置被普通目录以外的
 * 东西占着(文件、符号链接),或它不是经规范数据根的 `_p/` 直达的(别名一律不认)。
 */
export function locateDefaultProjectLocation(projectsDataRoot: string, projectId: string): DefaultProjectLocation | null {
  if (!isDefaultLocationProjectId(projectId)) return null;
  const container = path.join(projectsDataRoot, "_p");
  const root = path.join(container, projectId);
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(root);
  } catch (error) {
    if (isENOENT(error)) return { kind: "absent", root };
    throw error;
  }
  if (!stat.isDirectory()) return null;
  // 只认与盘上目录项逐字相同的拼写:大小写不敏感卷上的 `Foo` 指向的是别的项目 `foo`。
  const canonical = fs.realpathSync.native(root);
  return path.dirname(canonical) === container && path.basename(canonical) === projectId
    ? { kind: "present", root: canonical }
    : null;
}
