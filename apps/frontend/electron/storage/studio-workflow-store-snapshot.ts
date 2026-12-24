import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isSafeShardFileName, parseStudioWorkflowShardManifest, type StudioWorkflowShardManifest } from "../../lib/storage/studio-workflow-shards";
import {
  closeStudioWorkflowSectionSteps,
  createStudioWorkflowDirectoryListings,
  probeStudioWorkflowSectionPath,
  studioWorkflowFileAttribute,
  type StudioWorkflowDirectoryListings,
} from "./studio-workflow-path-probe";
import { drainStudioWorkflowSteps } from "./studio-workflow-cooperative";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** 系统错误带错误码;探路径自己的判定不带。 */
function systemError(error: unknown): boolean {
  return record(error) && typeof error.code === "string";
}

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

/** 一个登记片的证据,不带全文。 */
export interface StudioWorkflowSnapshotDigest {
  readonly name: string;
  readonly sha256: string;
  readonly byteLength: number;
}

/** 全部登记字节的采样;留清单全文,片只留摘要。 */
export interface StudioWorkflowWindowSnapshot {
  readonly shardDirectory: string;
  readonly version: number;
  readonly consistency: "sampled-byte-stable";
  readonly manifest: StudioWorkflowSnapshotFile;
  readonly shards: readonly StudioWorkflowSnapshotDigest[];
}

/** 采样把「已经验过的东西」交给调用方;采样自己不因为调用方留什么而少做一步。调用方的回调不许抛。 */
export interface StudioWorkflowSnapshotObserver {
  /** 清单读完、登记名查完之后、读任何片之前,调一次。 */
  begin?(manifest: StudioWorkflowShardManifest): void;
  /** 每个登记片首读且过了别名、信封检查之后调一次,按清单顺序。file 带全文;采样自己不留它。 */
  shard?(file: StudioWorkflowSnapshotFile, state: Record<string, unknown>): void;
}

// 读数一律是 64 位精确读的(`fs.BigIntStats`,见 studio-workflow-path-probe 开头):身份不丢精度,时刻比纳秒。
function sameFile(left: fs.BigIntStats, right: fs.BigIntStats): boolean {
  return left.dev === right.dev && left.ino === right.ino && left.size === right.size &&
    left.mtimeNs === right.mtimeNs && left.ctimeNs === right.ctimeNs;
}

/** 采样器自己的验法(段内头一探的验法):整条路径解析一次(任何一级是别名都解析不回自己),再 lstat。 */
function resolveSnapshotFile(filePath: string, name: string): fs.BigIntStats {
  if (fs.realpathSync(filePath) !== filePath) {
    throw new Error(`Snapshot requires a canonical file path: ${name}`);
  }
  return fs.lstatSync(filePath, { bigint: true });
}

/**
 * 读保护的每一步都在这里,只交回身份、字节,与读之前那一下 lstat 的属性签名。不给段(按摘要取全文那种单次读):系统调用的种类、次序、
 * 次数与分拆之前相同,签名回 null。给了段(一次采样):片所在目录在本次采样里已经整条路径验过、还是记下的样子并且安静时,
 * 读前读后各只 lstat 目录与片自己;用不上(头一片、目录不安静、不在实测文件系统上)走原路。
 */
function readSnapshotBytes(root: string, name: string, listings?: StudioWorkflowDirectoryListings): { identity: string; bytes: Buffer; signature: string | null } {
  const filePath = path.join(root, name);
  const resolve = () => resolveSnapshotFile(filePath, name);
  let before: fs.BigIntStats;
  try {
    // 探到缺席:原路再走一遍,由 lstat 报出与原先同一个错。
    before = (listings ? probeStudioWorkflowSectionPath(filePath, listings, resolve) : null) ?? resolve();
  } catch (error) {
    // 探路径自己的判定(这一项是链接、名字不是精确拼写)报成原来的话;系统错误照旧往外抛。
    if (systemError(error)) throw error;
    throw new Error(`Snapshot requires a canonical file path: ${name}`);
  }
  if (!before.isFile()) throw new Error(`Snapshot requires a regular file: ${name}`);
  // Avoid blocking if a special file is swapped in after lstat. These flags are
  // best-effort on platforms without them; this reader is not a hostile-writer lock.
  const descriptor = fs.openSync(filePath, fs.constants.O_RDONLY |
    (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  let bytes: Buffer;
  try {
    const opened = fs.fstatSync(descriptor, { bigint: true });
    if (!opened.isFile() || !sameFile(before, opened)) {
      throw new Error(`Snapshot file changed before read: ${name}`);
    }
    bytes = fs.readFileSync(descriptor);
    if (listings) {
      let after: fs.BigIntStats | null = null;
      try {
        after = probeStudioWorkflowSectionPath(filePath, listings, resolve) ?? resolve();
      } catch (error) {
        // 系统错误(读的期间被拿走、无权)照旧往外抛;探路径自己的判定(读的期间成了链接)落在下面那句「读的期间变了」。
        if (systemError(error)) throw error;
      }
      if (!after || !sameFile(opened, fs.fstatSync(descriptor, { bigint: true })) || !sameFile(opened, after)) {
        throw new Error(`Snapshot file changed during read: ${name}`);
      }
    } else if (!sameFile(opened, fs.fstatSync(descriptor, { bigint: true })) ||
        !sameFile(opened, fs.lstatSync(filePath, { bigint: true })) || fs.realpathSync(filePath) !== filePath) {
      throw new Error(`Snapshot file changed during read: ${name}`);
    }
  } finally {
    fs.closeSync(descriptor);
  }
  return { identity: `${before.dev}:${before.ino}`, bytes,
    // 读之前那一下 lstat 的读数就是签名(1214 D):它与读到的字节是同一时刻的,不留「读完到取签名之间被换」的缝。
    // 实测的文件系统上、退路关着才给;其余回 null,复核读照旧读字节。
    signature: listings ? studioWorkflowFileAttribute(listings, path.dirname(filePath), before) : null };
}

/**
 * 复核读(1214 D):只取这一片此刻的属性签名,不读。探法、验法、报错都与读之前那一下相同(验法仍是采样器自己那一套,不列目录)。
 * 这一片不在了:与读之前一样,由原路的 lstat 报出系统错误(ENOENT),照旧往外抛——改之前读字节的复核读也是这样报的。
 * 不报错却已经不是普通文件,回 null,调用方按「变了」处理。
 */
function readSnapshotSignature(root: string, name: string, listings: StudioWorkflowDirectoryListings): string | null {
  const filePath = path.join(root, name);
  const resolve = () => resolveSnapshotFile(filePath, name);
  try {
    const before = probeStudioWorkflowSectionPath(filePath, listings, resolve) ?? resolve();
    return before.isFile() ? studioWorkflowFileAttribute(listings, path.dirname(filePath), before) : null;
  } catch (error) {
    // 系统错误(无权等)照旧往外抛;探路径自己的判定(这一项成了链接、名字不是精确拼写)报成读之前那一句。
    if (systemError(error)) throw error;
    throw new Error(`Snapshot requires a canonical file path: ${name}`);
  }
}

function readSnapshotFile(root: string, name: string, listings?: StudioWorkflowDirectoryListings) {
  const read = readSnapshotBytes(root, name, listings);
  return { identity: read.identity, file: snapshotText(name, read.bytes) };
}

/** 解码、严格 UTF-8 回编校验、sha256。 */
function snapshotText(name: string, bytes: Buffer): StudioWorkflowSnapshotFile {
  const raw = bytes.toString("utf8");
  if (!Buffer.from(raw, "utf8").equals(bytes)) {
    throw new Error(`Invalid UTF-8 in snapshot file: ${name}`);
  }
  return Object.freeze({ name, raw,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
    byteLength: bytes.length });
}

function snapshotDigest(name: string, bytes: Buffer): StudioWorkflowSnapshotDigest {
  return Object.freeze({ name,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
    byteLength: bytes.length });
}

/** 已验过的片的摘要:sha256 就是 snapshotText 对读到的字节算的那个;不带全文。 */
function digestOf(file: StudioWorkflowSnapshotFile): StudioWorkflowSnapshotDigest {
  return Object.freeze({ name: file.name, sha256: file.sha256, byteLength: file.byteLength });
}

/** 检查与报错文案与改成返回值之前一字不差,只是把解析出来的 state 交回去。 */
function parseShardEnvelope(file: StudioWorkflowSnapshotFile, version: number): Record<string, unknown> {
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
  return envelope.state as Record<string, unknown>;
}

/** 采样留什么(三种留法的说明在 sampleStudioWorkflowStore 上)。 */
type Keep = "text" | "digest" | "bytes";
/** 采样里每个读过首遍的文件:identity 给复核遍比;全文留法下另有 file(复核遍重读全文比原文),否则只有摘要;实测的文件系统上另有属性签名(复核遍比它,不读)。 */
interface SampledFile { readonly identity: string; readonly digest: StudioWorkflowSnapshotDigest; readonly file?: StudioWorkflowSnapshotFile; readonly signature: string | null }

/**
 * 一份采样循环,三种留法;读保护的每一步只写一遍,三种留法都走它,清单在三种留法下都读全文。
 * `text` 留全文(按章 raw 读与既有测试用,行为与分拆之前的 captureStudioWorkflowSnapshot 相同);
 * `digest` 留摘要、首读做全部检查(读窗口第一份采样);`bytes` 只读字节算 sha256、不解码不校信封(读窗口的重采)。
 */
/**
 * 采样步骤(1214 让出):每个条目边界 `yield` 一次,由同步/协作驱动器决定跑法。体里的读、检查、次序与
 * 分拆之前逐字相同;同步导出 `sampleStudioWorkflowStore` 由同步驱动器一次跑完(行为不变),保存链用协作驱动器。
 */
export function* sampleStudioWorkflowStoreSteps(
  shardDirectory: string,
  options: { selection?: StudioWorkflowSnapshotSelection; keep: Keep; observe?: StudioWorkflowSnapshotObserver; listings?: StudioWorkflowDirectoryListings },
): Generator<void, StudioWorkflowSnapshot | StudioWorkflowWindowSnapshot, void> {
  const { selection, keep, observe } = options;
  if (!path.isAbsolute(shardDirectory) || path.resolve(shardDirectory) !== shardDirectory) {
    throw new Error("Snapshot requires a canonical absolute directory");
  }
  const root = fs.realpathSync(shardDirectory);
  if (root !== shardDirectory || !fs.lstatSync(root, { bigint: true }).isDirectory()) {
    throw new Error("Snapshot requires a canonical directory");
  }
  // 同一目录里的片,头一片读之前把整条路径验一遍并记下这个目录,后面的片读前读后只 lstat 目录与片自己。
  // 没交段:一次采样自开一段,段尾把记下的每个目录核一遍。交了段(读窗口:采样器与身份登记共用一段):用它,段尾由调用方做。
  // 目录不安静、不在实测文件系统上时每读走原路。
  const own = options.listings === undefined;
  const listings = options.listings ?? createStudioWorkflowDirectoryListings();
  const manifestRead = readSnapshotFile(root, "manifest.json", listings);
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
  observe?.begin?.(parsed);
  const identities = new Set([manifestRead.identity]);
  const shardReads: SampledFile[] = [];
  for (const name of parsed.shards) {
    if (selected && !selected.has(name)) continue;
    const read = readSnapshotBytes(root, name, listings);
    if (keep === "bytes") {
      // 字节的 sha256 之后要与第一份已验过的采样比对;别名检查照做。
      if (identities.has(read.identity)) throw new Error(`Snapshot registration alias: ${name}`);
      identities.add(read.identity);
      shardReads.push({ identity: read.identity, digest: snapshotDigest(name, read.bytes), signature: read.signature });
      yield;
      continue;
    }
    // 与留全文时同一个次序:解码、回编校验、sha256,然后比身份、校信封。
    const file = snapshotText(name, read.bytes);
    if (identities.has(read.identity)) throw new Error(`Snapshot registration alias: ${name}`);
    identities.add(read.identity);
    const state = parseShardEnvelope(file, parsed.version);
    if (keep === "digest") observe?.shard?.(file, state);
    shardReads.push(keep === "text" ? { identity: read.identity, digest: file, file, signature: read.signature }
      : { identity: read.identity, digest: digestOf(file), signature: read.signature });
    yield;
  }
  // 复核遍仍在全部首读之后:这是「全部片在同一个时刻是这批字节」的依据。留全文的重读全文比原文;
  // 只留摘要的:实测的文件系统上只比属性签名(1214 D),其余读字节,比身份、sha256、字节数。清单在三种留法下都比原文。
  const stableAcrossReread = (before: SampledFile): boolean => {
    if (before.file) {
      const after = readSnapshotFile(root, before.digest.name, listings);
      return after.identity === before.identity && after.file.raw === before.file.raw;
    }
    if (before.signature !== null) {
      // 设备号、inode、长度、修改时刻、变更时刻、连接数都没变,就还是首读到的那批字节,不再读。对不上就是变了;
      // 这一片不在了,由 readSnapshotSignature 照读之前那样报系统错误。
      return readSnapshotSignature(root, before.digest.name, listings) === before.signature;
    }
    const after = readSnapshotBytes(root, before.digest.name, listings);
    return after.identity === before.identity && after.bytes.length === before.digest.byteLength &&
      crypto.createHash("sha256").update(after.bytes).digest("hex") === before.digest.sha256;
  };
  for (const before of [{ identity: manifestRead.identity, digest: manifest, file: manifest, signature: null }, ...shardReads]) {
    if (!stableAcrossReread(before)) {
      throw new Error(`Snapshot file changed during capture: ${before.digest.name}`);
    }
    yield;
  }
  // Bound the shard reread window with another manifest read. This is sampling,
  // not protection against a concurrent writer or an undetectable ABA change.
  const finalManifest = readSnapshotFile(root, "manifest.json", listings);
  if (finalManifest.identity !== manifestRead.identity || finalManifest.file.raw !== manifest.raw) {
    throw new Error("Snapshot manifest changed during capture");
  }
  yield;
  if (own) yield* closeStudioWorkflowSectionSteps(listings);
  return keep === "text"
    ? Object.freeze({ shardDirectory: root, version: parsed.version, consistency: "sampled-byte-stable" as const, manifest,
        shards: Object.freeze(shardReads.map((read) => read.file!)) })
    : Object.freeze({ shardDirectory: root, version: parsed.version, consistency: "sampled-byte-stable" as const, manifest,
        shards: Object.freeze(shardReads.map((read) => read.digest)) });
}

function sampleStudioWorkflowStore(shardDirectory: string, options: { selection?: StudioWorkflowSnapshotSelection; keep: "text" }): StudioWorkflowSnapshot;
function sampleStudioWorkflowStore(shardDirectory: string, options: { keep: "digest" | "bytes"; observe?: StudioWorkflowSnapshotObserver; listings?: StudioWorkflowDirectoryListings }): StudioWorkflowWindowSnapshot;
function sampleStudioWorkflowStore(
  shardDirectory: string,
  options: { selection?: StudioWorkflowSnapshotSelection; keep: Keep; observe?: StudioWorkflowSnapshotObserver; listings?: StudioWorkflowDirectoryListings },
): StudioWorkflowSnapshot | StudioWorkflowWindowSnapshot {
  return drainStudioWorkflowSteps(sampleStudioWorkflowStoreSteps(shardDirectory, options));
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
  return sampleStudioWorkflowStore(shardDirectory, { selection, keep: "text" });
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

export function sameStudioWorkflowSnapshotDigest(
  left: StudioWorkflowSnapshotDigest | undefined,
  right: StudioWorkflowSnapshotDigest | undefined,
): boolean {
  return left !== undefined && right !== undefined && left.name === right.name && left.sha256 === right.sha256 &&
    left.byteLength === right.byteLength;
}

/**
 * 读窗口用的第一份采样:每片首读做全部检查,复核读只读字节。
 * 交了段(读窗口的采样器与身份登记共用一段)就用它、不收尾;没交就自开自合。
 */
export function captureStudioWorkflowWindowSnapshot(
  shardDirectory: string,
  observer?: StudioWorkflowSnapshotObserver,
  listings?: StudioWorkflowDirectoryListings,
): StudioWorkflowWindowSnapshot {
  return sampleStudioWorkflowStore(shardDirectory, { keep: "digest", observe: observer, listings });
}

/**
 * 整库重采:每片两遍都只读字节;回来与 baseline 逐项比对(consistency、version、清单四样、片数、逐片摘要),
 * 一项不同就抛 `Registered studio-workflow snapshot changed since baseline`。与 assertStudioWorkflowSnapshotCurrent 逐项对应。
 * Recompare all registered bytes. A future writer must still hold its own lock/CAS gate.
 * 清单那四样一样都不能省:两份采样之间清单被原地改写(同 inode、登记名不变)时,身份重探与布局签名都拦不住,拦它的只有清单原文。
 * 段的交法与 `captureStudioWorkflowWindowSnapshot` 相同。
 * 1214 C 起读窗口不再调它(采样器自己的复核读确立了「同一时刻是这批字节」,重采只是再确认一次);现在只有测试直接调它。
 */
export function assertStudioWorkflowWindowSnapshotCurrent(
  baseline: StudioWorkflowWindowSnapshot,
  listings?: StudioWorkflowDirectoryListings,
): StudioWorkflowWindowSnapshot {
  const current = sampleStudioWorkflowStore(baseline.shardDirectory, { keep: "bytes", listings });
  if (baseline.consistency !== current.consistency || baseline.version !== current.version ||
      !sameSnapshotFile(baseline.manifest, current.manifest) ||
      baseline.shards.length !== current.shards.length) {
    throw new Error("Registered studio-workflow snapshot changed since baseline");
  }
  for (let index = 0; index < current.shards.length; index += 1) {
    const expected = baseline.shards[index];
    if (!expected || !sameStudioWorkflowSnapshotDigest(expected, current.shards[index])) {
      throw new Error("Registered studio-workflow snapshot changed since baseline");
    }
  }
  return current;
}

/**
 * 一个已采样登记片的全文:同一步串的读保护再读一遍,sha256 与字节数必须等于摘要,否则抛;过了再解码、过严格 UTF-8 回编。
 * 读窗口不再把登记片的全文留在堆里,保存日志的前镜像与生成规划要全文时从这里按摘要取。
 */
export function readStudioWorkflowWindowShardText(baseline: StudioWorkflowWindowSnapshot, file: StudioWorkflowSnapshotDigest): string {
  const read = readSnapshotBytes(baseline.shardDirectory, file.name);
  if (read.bytes.length !== file.byteLength ||
      crypto.createHash("sha256").update(read.bytes).digest("hex") !== file.sha256) {
    throw new Error(`Registered studio-workflow shard changed since baseline: ${file.name}`);
  }
  return snapshotText(file.name, read.bytes).raw;
}
