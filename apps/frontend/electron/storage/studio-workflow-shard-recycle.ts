import fs from "node:fs";
import path from "node:path";
import { isSafeShardFileName, parseStudioWorkflowShardManifest } from "../../lib/storage/studio-workflow-shards";

export interface SupersededShardRecycleInput {
  /** 项目根：回收目录落在 <项目根>/backups/store/shard-trash/<时间戳>/ */
  readonly projectRoot: string;
  /** 现行分片目录（manifest.json 所在目录） */
  readonly shardDirectory: string;
  /** 上一代清单登记、这一代不再登记的分片名（相对分片目录，正斜杠） */
  readonly names: readonly string[];
}

export interface SupersededShardRecycleResult {
  /** 挪进回收目录的 */
  readonly moved: readonly string[];
  /** 没挪、还在原位的：名字不合规、现行清单仍登记、不是普通文件、与在用的片是同一个物理文件、探不了或改名失败 */
  readonly failed: readonly string[];
}

export type SupersededShardRecycle = (input: SupersededShardRecycleInput) => SupersededShardRecycleResult;

/** 上一代清单登记、这一代不再登记的分片名：按上一代清单的次序，每个只列一次。 */
export function supersededStudioWorkflowShardNames(previous: readonly string[], current: readonly string[]): string[] {
  const retained = new Set(current);
  return [...new Set(previous.filter((name) => !retained.has(name)))];
}

/** 保存服务里那点接线：按项目记着上次没挪成的旧片名，下次发布接着挪；回执不是已发布不挪；回收出错不改回执。 */
export interface SupersededShardRecycleRunner {
  /** 这一笔要挪的旧片名：上一代清单登记、这一代不再登记的，加上次没挪成而这一代仍没登记的。 */
  names(projectId: string, previous: readonly string[], current: readonly string[]): string[];
  /** 只在回执是已发布时挪。挪不动或回收自己出错都留原位、记一条错误日志，回执原样交回。 */
  run<T extends { readonly status: string }>(projectId: string, input: Omit<SupersededShardRecycleInput, "names">, names: readonly string[], receipt: T): T;
}

export function createSupersededShardRecycleRunner(hook: SupersededShardRecycle): SupersededShardRecycleRunner {
  const deferred = new Map<string, readonly string[]>();
  return {
    names(projectId, previous, current) {
      const registered = new Set(current);
      // 这一代又登记上的旧名就此不再记着。
      const carried = (deferred.get(projectId) ?? []).filter((name) => !registered.has(name));
      if (carried.length > 0) deferred.set(projectId, carried); else deferred.delete(projectId);
      return [...new Set([...carried, ...supersededStudioWorkflowShardNames(previous, current)])];
    },
    run(projectId, input, names, receipt) {
      if (receipt.status !== "published" || names.length === 0) return receipt;
      let failed: readonly string[] = names;
      try {
        failed = hook({ ...input, names }).failed;
      } catch (error) {
        console.error(`[studio-workflow] 被替掉的旧代次分片回收失败，保留原位（下次发布再试）: ${projectId}`, error);
      }
      if (failed.length > 0) deferred.set(projectId, failed); else deferred.delete(projectId);
      return receipt;
    },
  };
}

/** 与发布计划同一道名字形状校验：根层一片，或 chapters/<章>/ 下一片；安全文件名、.json、不是清单自己。 */
function isRecyclableShardName(name: string): boolean {
  const parts = name.split("/");
  return isSafeShardFileName(name) && name.endsWith(".json") && name.toLowerCase() !== "manifest.json" &&
    (parts.length === 1 || (parts.length === 3 && parts[0] === "chapters"));
}

function hasErrorCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

/** 盘上现行清单登记的全部分片名；清单读不出返回 null。 */
function registeredShards(shardDirectory: string): Set<string> | null {
  let raw: string;
  try {
    raw = fs.readFileSync(path.join(shardDirectory, "manifest.json"), "utf8");
  } catch {
    return null;
  }
  const manifest = parseStudioWorkflowShardManifest(raw);
  return manifest ? new Set(manifest.shards) : null;
}

/**
 * 这一件其实是在用片的别名：经符号链接目录指到登记片（祖先目录是链接时，按名字找同目录的在用片找不到它），
 * 或者同一个物理文件（硬链接、大小写不敏感的盘上只差大小写的名字）。
 */
function aliasesRegisteredShard(stat: fs.BigIntStats, source: string, name: string, shardDirectory: string, registered: ReadonlySet<string>): boolean {
  let physical: string;
  try {
    physical = path.relative(fs.realpathSync.native(shardDirectory), fs.realpathSync.native(source)).split(path.sep).join("/");
  } catch (error) {
    // 物理位置解析不了：说不清这一件是不是在用片的别名，留原位并记一条。
    console.error(`[studio-workflow] 被替掉的旧代次分片的物理位置解析不了，保留原位: ${source}`, error);
    return true;
  }
  // 物理名与自己这个相对名不同，就是别名（大小写不敏感的盘上只差大小写的名字、经符号链接目录指到的片）。
  if (physical !== name) return true;
  const parts = name.split("/");
  const prefix = parts.length === 3 ? `${parts[0]}/${parts[1]}/` : "";
  for (const other of registered) {
    if (other === name || (prefix ? !other.startsWith(prefix) : other.includes("/"))) continue;
    try {
      // 读数按 64 位精确读:普通数字读法在 NTFS 上分不清相邻文件号,会把落在相邻记录上的旧片当成在用片的硬链接(见 studio-workflow-path-probe 开头)。
      const sibling = fs.statSync(path.join(shardDirectory, ...other.split("/")), { bigint: true });
      if (sibling.dev === stat.dev && sibling.ino === stat.ino) return true;
    } catch {
      // 探不到的在用片不构成别名。
    }
  }
  return false;
}

/** 这一挪腾空的章目录，现行清单也不再登记这一章的，移除；里面还有东西、或这一章仍登记着片，就留着。 */
function removeEmptiedChapterDirectory(directory: string, chapterId: string, registered: ReadonlySet<string>): void {
  const prefix = `chapters/${chapterId}/`;
  for (const name of registered) if (name.startsWith(prefix)) return;
  try {
    if (fs.readdirSync(directory).length === 0) fs.rmdirSync(directory);
  } catch (error) {
    console.error(`[studio-workflow] 腾空的章目录移除失败，保留原位: ${directory}`, error);
  }
}

/** 回收目录里这一件的位置是不是已经被占着（不看它是不是链接）。 */
function targetOccupied(target: string): boolean {
  try {
    fs.lstatSync(target);
    return true;
  } catch {
    return false;
  }
}

/**
 * 把被替掉的旧代次分片挪进 <项目根>/backups/store/shard-trash/<时间戳>/（保持分片目录内的相对路径），只挪不删。
 * 只动点名的片，不扫目录。挪之前按盘上现行清单再核一遍：清单读不出一件不挪；现行清单仍登记着的名字不挪。
 * 任何一件挪不动都留原位、记一条错误日志，不影响其他件。
 */
export function recycleSupersededStudioWorkflowShards(input: SupersededShardRecycleInput): SupersededShardRecycleResult {
  const moved: string[] = [];
  const failed: string[] = [];
  const registered = registeredShards(input.shardDirectory);
  if (!registered) {
    console.error(`[studio-workflow] 现行清单读不出，被替掉的旧代次分片一件不挪、保留原位: ${path.join(input.shardDirectory, "manifest.json")}`);
    return { moved, failed: [...new Set(input.names)] };
  }
  let trashDirectory: string | null = null;
  const emptiedChapters = new Map<string, string>();
  for (const name of new Set(input.names)) {
    if (!isRecyclableShardName(name) || registered.has(name)) {
      failed.push(name);
      continue;
    }
    const parts = name.split("/");
    const source = path.join(input.shardDirectory, ...parts);
    let stat: fs.BigIntStats;
    try {
      stat = fs.lstatSync(source, { bigint: true });
    } catch (error) {
      // 已经不在盘上的不用挪（清单不会再登记它）。
      if (hasErrorCode(error, "ENOENT")) continue;
      console.error(`[studio-workflow] 被替掉的旧代次分片探不了，保留原位: ${source}`, error);
      failed.push(name);
      continue;
    }
    // 符号链接、目录不是分片本体。
    if (!stat.isFile() || aliasesRegisteredShard(stat, source, name, input.shardDirectory, registered)) {
      failed.push(name);
      continue;
    }
    trashDirectory ??= path.join(input.projectRoot, "backups", "store", "shard-trash", String(Date.now()));
    const target = path.join(trashDirectory, ...parts);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      // 目标位置已经有东西（撞名）就不挪：只挪不删，连回收目录里的东西也不覆盖。
      if (targetOccupied(target)) throw new Error(`回收目录里已经有同名文件，不覆盖: ${target}`);
      fs.renameSync(source, target);
      moved.push(name);
      if (parts.length === 3) emptiedChapters.set(path.dirname(source), parts[1]!);
    } catch (error) {
      console.error(`[studio-workflow] 被替掉的旧代次分片挪进回收目录失败，保留原位: ${source}`, error);
      failed.push(name);
    }
  }
  for (const [directory, chapterId] of emptiedChapters) removeEmptiedChapterDirectory(directory, chapterId, registered);
  return { moved, failed };
}
