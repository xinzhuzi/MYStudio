import fs from "node:fs";
import path from "node:path";
import { STUDIO_WORKFLOW_SHARD_DIR } from "../../lib/storage/studio-workflow-shards";
import { normalizeStoredJson } from "./pretty-json";

/** Match a case alias only when the filesystem resolves it to this directory. */
function hasPhysicalDirectoryName(directory: string, expected: string): boolean {
  if (path.basename(directory) === expected) return true;
  if (path.basename(directory).toLowerCase() !== expected) return false;
  try {
    return fs.realpathSync.native(directory)
      === fs.realpathSync.native(path.join(path.dirname(directory), expected));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}

/** Current planner namespace; use an already-resolved path so key aliases agree. */
export function isStampedStudioWorkflowShardPath(filePath: string): boolean {
  if (!/-[a-f0-9]{8}\.json$/i.test(path.basename(filePath))) return false;
  // A directory symlink can alias the same file while keeping a different key.
  // Resolve its existing parent; a missing parent implies the file is absent.
  let parent = path.dirname(filePath);
  try {
    parent = fs.realpathSync.native(parent);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  if (hasPhysicalDirectoryName(parent, STUDIO_WORKFLOW_SHARD_DIR)) return true;
  return hasPhysicalDirectoryName(path.dirname(parent), "chapters")
    && hasPhysicalDirectoryName(path.dirname(path.dirname(parent)), STUDIO_WORKFLOW_SHARD_DIR);
}

/**
 * Reuse equal JSON without changing its original bytes. A stamp is not unique:
 * differing content must never replace a file the current manifest can reference.
 * Callers own write exclusion; this read is not a cross-process filesystem lock.
 */
export function reuseImmutableStudioWorkflowShard(filePath: string, content: string): boolean {
  let existing: string;
  try {
    existing = fs.readFileSync(filePath, "utf-8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
  if (normalizeStoredJson(existing) !== normalizeStoredJson(content)) {
    throw new Error(`Immutable studio-workflow shard collision: ${filePath}`);
  }
  return true;
}
