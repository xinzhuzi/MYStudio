import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isSafeShardFileName, parseStudioWorkflowShardManifest } from "../../lib/storage/studio-workflow-shards";

export interface StudioWorkflowSnapshotFile {
  readonly name: string;
  readonly raw: string;
  readonly sha256: string;
  readonly byteLength: number;
}

export interface StudioWorkflowSnapshot {
  readonly shardDirectory: string;
  readonly version: number;
  readonly consistency: "sampled-byte-stable";
  readonly manifest: StudioWorkflowSnapshotFile;
  /** 全部登记片,或带 selection 时所选的登记片(按清单顺序) */
  readonly shards: readonly StudioWorkflowSnapshotFile[];
}

/** 只读这些登记片(清单登记名的子集):其余登记项只做登记名合法性检查,不读。 */
export interface StudioWorkflowSnapshotSelection {
  readonly onlyShards: readonly string[];
}

function sameFile(left: fs.Stats, right: fs.Stats): boolean {
  return left.dev === right.dev && left.ino === right.ino && left.size === right.size &&
    left.mtimeMs === right.mtimeMs && left.ctimeMs === right.ctimeMs;
}

function readSnapshotFile(root: string, name: string) {
  const filePath = path.join(root, name);
  if (fs.realpathSync(filePath) !== filePath) {
    throw new Error(`Snapshot requires a canonical file path: ${name}`);
  }
  const before = fs.lstatSync(filePath);
  if (!before.isFile()) throw new Error(`Snapshot requires a regular file: ${name}`);
  // Avoid blocking if a special file is swapped in after lstat. These flags are
  // best-effort on platforms without them; this reader is not a hostile-writer lock.
  const descriptor = fs.openSync(filePath, fs.constants.O_RDONLY |
    (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  let bytes: Buffer;
  try {
    const opened = fs.fstatSync(descriptor);
    if (!opened.isFile() || !sameFile(before, opened)) {
      throw new Error(`Snapshot file changed before read: ${name}`);
    }
    bytes = fs.readFileSync(descriptor);
    if (!sameFile(opened, fs.fstatSync(descriptor)) ||
        !sameFile(opened, fs.lstatSync(filePath)) || fs.realpathSync(filePath) !== filePath) {
      throw new Error(`Snapshot file changed during read: ${name}`);
    }
  } finally {
    fs.closeSync(descriptor);
  }
  const raw = bytes.toString("utf8");
  if (!Buffer.from(raw, "utf8").equals(bytes)) {
    throw new Error(`Invalid UTF-8 in snapshot file: ${name}`);
  }
  return {
    identity: `${before.dev}:${before.ino}`,
    file: Object.freeze({ name, raw,
      sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
      byteLength: bytes.length }),
  };
}

function validateShardEnvelope(file: StudioWorkflowSnapshotFile, version: number): void {
  let envelope: unknown;
  try {
    envelope = JSON.parse(file.raw);
  } catch {
    throw new Error(`Invalid studio-workflow shard JSON: ${file.name}`);
  }
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope) ||
      !("state" in envelope) || !envelope.state || typeof envelope.state !== "object" ||
      Array.isArray(envelope.state) || !("version" in envelope) || envelope.version !== version) {
    throw new Error(`Invalid studio-workflow shard envelope or version: ${file.name}`);
  }
}

/**
 * Read every registered shard without resolving/migrating project paths or writing.
 * The caller owns project-root authorization. This evidence is not a lock, backup,
 * atomic snapshot, full media closure, or permission to import a chapter.
 * A selection reads only the manifest and the selected registered shards. Registration
 * checks still cover every manifest entry, but an unselected shard is neither read nor
 * alias-checked: such a capture is evidence about the manifest and the selected shards
 * only, never about the rest of the store.
 */
export function captureStudioWorkflowSnapshot(
  shardDirectory: string,
  selection?: StudioWorkflowSnapshotSelection,
): StudioWorkflowSnapshot {
  if (!path.isAbsolute(shardDirectory) || path.resolve(shardDirectory) !== shardDirectory) {
    throw new Error("Snapshot requires a canonical absolute directory");
  }
  const root = fs.realpathSync(shardDirectory);
  if (root !== shardDirectory || !fs.lstatSync(root).isDirectory()) {
    throw new Error("Snapshot requires a canonical directory");
  }
  const manifestRead = readSnapshotFile(root, "manifest.json");
  const manifest = manifestRead.file;
  const parsed = parseStudioWorkflowShardManifest(manifest.raw);
  if (!parsed) throw new Error("Invalid studio-workflow manifest");
  if (!Number.isSafeInteger(parsed.version) || parsed.version < 0) {
    throw new Error("Invalid studio-workflow manifest version");
  }
  const names = new Set<string>();
  for (const name of parsed.shards) {
    const parts = name.split("/");
    if (!isSafeShardFileName(name) || !name.endsWith(".json") ||
        (parts.length !== 1 && !(parts.length === 3 && parts[0] === "chapters")) ||
        name.toLowerCase() === "manifest.json" || names.has(name)) {
      throw new Error(`Invalid studio-workflow registration: ${name}`);
    }
    names.add(name);
  }
  if (selection !== undefined && !Array.isArray(selection.onlyShards)) throw new Error("Invalid studio-workflow snapshot selection");
  const selected = selection === undefined ? null : new Set(selection.onlyShards);
  if (selected) {
    for (const name of selected) {
      if (!names.has(name)) throw new Error(`Snapshot selection is not registered: ${String(name)}`);
    }
  }
  const identities = new Set([manifestRead.identity]);
  const shardReads = parsed.shards
    .filter((name) => !selected || selected.has(name))
    .map((name) => {
      const read = readSnapshotFile(root, name);
      if (identities.has(read.identity)) throw new Error(`Snapshot registration alias: ${name}`);
      identities.add(read.identity);
      validateShardEnvelope(read.file, parsed.version);
      return read;
    });
  for (const before of [manifestRead, ...shardReads]) {
    const after = readSnapshotFile(root, before.file.name);
    if (after.identity !== before.identity || after.file.raw !== before.file.raw) {
      throw new Error(`Snapshot file changed during capture: ${before.file.name}`);
    }
  }
  // Bound the shard reread window with another manifest read. This is sampling,
  // not protection against a concurrent writer or an undetectable ABA change.
  const finalManifest = readSnapshotFile(root, "manifest.json");
  if (finalManifest.identity !== manifestRead.identity || finalManifest.file.raw !== manifest.raw) {
    throw new Error("Snapshot manifest changed during capture");
  }
  return Object.freeze({
    shardDirectory: root,
    version: parsed.version,
    consistency: "sampled-byte-stable",
    manifest,
    shards: Object.freeze(shardReads.map((read) => read.file)),
  });
}

function sameSnapshotFile(left: StudioWorkflowSnapshotFile, right: StudioWorkflowSnapshotFile): boolean {
  return left.name === right.name && left.raw === right.raw && left.sha256 === right.sha256 &&
    left.byteLength === right.byteLength;
}

/** Recompare all registered bytes. A future writer must still hold its own lock/CAS gate. */
export function assertStudioWorkflowSnapshotCurrent(baseline: StudioWorkflowSnapshot): StudioWorkflowSnapshot {
  const current = captureStudioWorkflowSnapshot(baseline.shardDirectory);
  if (baseline.consistency !== current.consistency || baseline.version !== current.version ||
      !sameSnapshotFile(baseline.manifest, current.manifest) ||
      baseline.shards.length !== current.shards.length) {
    throw new Error("Registered studio-workflow snapshot changed since baseline");
  }
  for (let index = 0; index < current.shards.length; index += 1) {
    const expected = baseline.shards[index];
    if (!expected || !sameSnapshotFile(expected, current.shards[index])) {
      throw new Error("Registered studio-workflow snapshot changed since baseline");
    }
  }
  return current;
}
