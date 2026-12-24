import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isSafeShardFileName, parseStudioWorkflowShardManifest, type StudioWorkflowShardManifest } from "../../lib/storage/studio-workflow-shards";
import { normalizeStoredJson } from "./pretty-json";
import { captureStudioWorkflowReadLayout, type StudioWorkflowWindowCapture } from "./studio-workflow-read-window";
import {
  closeStudioWorkflowSection,
  closeStudioWorkflowSectionSteps,
  createStudioWorkflowDirectoryListings,
  invalidateStudioWorkflowSectionDirectory,
  probeStudioWorkflowAttribute,
  probeStudioWorkflowSectionPath,
  studioWorkflowFileAttribute,
  type StudioWorkflowDirectoryListings,
} from "./studio-workflow-path-probe";
import {
  drainStudioWorkflowSteps, drainStudioWorkflowStepsCooperative, type StudioWorkflowCooperative, type StudioWorkflowStepTurn,
} from "./studio-workflow-cooperative";
import {
  assertStudioWorkflowShardEnvelope,
  exact,
  hash,
  isHash,
  isIdentity,
  relative,
  strictStudioWorkflowJson,
  studioWorkflowSaveProjection,
  validateBinding,
  validateStudioWorkflowSaveWitnessBundle,
  type StudioWorkflowSaveProjectionItem,
  type StudioWorkflowSaveWitness,
  type StudioWorkflowSaveWitnessBundle,
} from "./studio-workflow-save-witness";

const JOURNAL = ".studio-workflow-save-journal.json";
const BUNDLES = ".studio-workflow-save-bundles";
type Phase = "prepared" | "commit-ready" | "committed" | "aborted";
interface FileImage { name: string; raw: string; sha256: string; byteLength: number; identity: string | null }
interface Image { manifest: FileImage; shards: FileImage[] }
/** 磁盘协议 1 的保存包:前后镜像带全文。新事务不再写它;已有日志照旧读取、校验与恢复。 */
export interface StudioWorkflowSaveBundle {
  protocol: 1; transactionId: string; projectId: string; projectRoot: string; projectIdentity: string;
  shardDirectory: string; layoutSignature: string; readId: string; requestId: string; digest: string;
  canonical: { relativePath: string; raw: string | null; identity: string | null } | null;
  before: Image; after: Image;
}
interface Journal { protocol: 1 | 2; transactionId: string; projectId: string; projectIdentity: string; phase: Phase; bundleFile: string; bundleSha256: string }
/** 一个登记片的前镜像证据:名、摘要、长度与采样时记下的身份。 */
interface ShardWitness extends StudioWorkflowSaveWitness { readonly name: string }
/** 发布计划里的一片:本次新建的带全文、身份为 null;沿用盘上原字节的只带证据。 */
interface PlannedShard extends ShardWitness { readonly raw: string | null }
/** 协议 2 事务的发布计划,只活在发布它的进程内存里。 */
interface Publication {
  readonly before: { readonly manifest: StudioWorkflowSaveWitness; readonly shards: readonly ShardWitness[] };
  readonly after: { readonly manifest: FileImage; readonly shards: readonly PlannedShard[] };
  readonly createdShards: readonly string[];
  readonly raw: string;
}
/**
 * 运行期的一次保存事务。协议 1 的镜像全文就在磁盘包里;协议 2 的磁盘包只留证据,后像每片的全文只在发布计划里,
 * 崩溃后的恢复从盘面读。
 */
export interface StudioWorkflowSaveTransaction {
  readonly disk: StudioWorkflowSaveBundle | StudioWorkflowSaveWitnessBundle;
  readonly publication: Publication | null;
  /** 日志现记的包哈希;发布进程里包落盘之后才有。 */
  bundleSha256: string;
}
/** 发布要落盘的后像文件:清单在前,登记片按后清单的次序。 */
interface AfterFile { readonly name: string; readonly raw: string | null; readonly sha256: string; readonly byteLength: number; readonly identity: string | null }
// Bind this publication's new files without changing the frozen persisted bundle.
// Fresh recovery loads have no runtime identities: new-file identities remain null on disk.
const publicationIdentities = new WeakMap<StudioWorkflowSaveTransaction, Map<string, string>>();
const identity = (stat: fs.BigIntStats) => `${stat.dev}:${stat.ino}`;
const projectionItems = (shards: readonly ShardWitness[]) => shards.map((file) =>
  ({ relativePath: file.name, byteLength: file.byteLength, sha256: file.sha256, identity: file.identity }));
/**
 * 磁盘证据与发布计划在预检时定稿,之后冻结:任何一处被改动都会在严格模式下当场抛错,
 * 发布与恢复用的一定是预检验过的那一份。
 */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}
const registeredNames = (names: readonly string[]) => {
  const seen = new Set(["manifest.json"]);
  for (const name of names) {
    const parts = name.split("/");
    const folded = name.normalize("NFC").toLowerCase();
    if (!isSafeShardFileName(name) || !name.endsWith(".json") || (parts.length !== 1 && !(parts.length === 3 && parts[0] === "chapters")) || seen.has(folded)) throw new Error("Invalid or aliased workflow journal shard");
    seen.add(folded);
  }
};

/**
 * 一个同步段的账:目录列表缓存,加上父目录同步账。缓存只在本段内活着:目录头一探照旧逐级 lstat 并解析,
 * 之后探同一目录下的片只 lstat 目录与片自己(1213 B),段尾(`closeStudioWorkflowSection`)把记下的目录各全探一遍。
 * 父目录只在「本段头一回同步到它」或「此后它又有新目录项」时才同步——新目录项的产生点(新建文件、新建目录、改名
 * 进目录)在本模块里都有显式记账,不靠时间戳猜。
 */
interface Ledger { readonly listings: StudioWorkflowDirectoryListings; readonly synced: Map<string, string> }
const ledger = (): Ledger => ({ listings: createStudioWorkflowDirectoryListings(), synced: new Map() });
/** directory 的目录项动了(本进程新建文件、新建目录、改名之后调):它要重新同步,段内也不再用它的记录快探。 */
function directoryChanged(directory: string, book: Ledger): void {
  book.synced.delete(directory);
  invalidateStudioWorkflowSectionDirectory(book.listings, directory);
}

interface ReadFile { raw: string; identity: string; sha256: string; byteLength: number; signature: string | null }
function readFile(target: string, book: Ledger, digest: boolean): ReadFile | null {
  const before = probeStudioWorkflowSectionPath(target, book.listings);
  if (!before) return null;
  if (!before.isFile() || before.nlink !== 1n) throw new Error("Workflow journal requires unaliased regular files");
  const descriptor = fs.openSync(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  try {
    const unchanged = (stat: fs.BigIntStats | null) => stat?.isFile() && stat.nlink === 1n && identity(stat) === identity(before) &&
      stat.size === before.size && stat.mtimeNs === before.mtimeNs && stat.ctimeNs === before.ctimeNs;
    if (!unchanged(fs.fstatSync(descriptor, { bigint: true }))) throw new Error("Workflow journal file changed before read");
    const bytes = fs.readFileSync(descriptor);
    const raw = bytes.toString("utf8");
    if (!Buffer.from(raw, "utf8").equals(bytes) || !unchanged(fs.fstatSync(descriptor, { bigint: true })) || !unchanged(probeStudioWorkflowSectionPath(target, book.listings))) {
      throw new Error("Workflow journal file changed or invalid UTF-8");
    }
    // 摘要对读到的字节算;回编校验已保证这些字节就是原文的
    return { raw, identity: identity(before), sha256: digest ? crypto.createHash("sha256").update(bytes).digest("hex") : "", byteLength: digest ? bytes.length : 0,
      // 读之前那一下探到的读数就是属性签名(1214 D):打开的、读完的、探回去的都是同一个文件、同一个长度、两个时刻没变。
      // 实测的文件系统上、退路关着才给;其余回 null,调用方照旧整读。
      signature: studioWorkflowFileAttribute(book.listings, path.dirname(target), before) };
  } finally { fs.closeSync(descriptor); }
}
/** 一个登记片此刻的证据,不带全文。 */
type ShardEvidence = Pick<ReadFile, "identity" | "sha256" | "byteLength">;
/** 预检时整读并比过摘要之后记下的:这一片的属性签名,连同读到的 sha256、字节数、身份(1214 D)。 */
interface RecordedShard extends ShardEvidence { readonly key: string }
/**
 * 每个事务一张旁表(1214 D),只活在发布它的进程内存里,不落盘:预检逐片整读并比过摘要之后,记下那一刻的属性签名与读到的证据;
 * 之后的核对拿签名比,对得上就拿记下的证据,不再读。崩溃恢复是另一个进程,没有这张表,照旧整读。
 */
const shardAttributes = new WeakMap<StudioWorkflowSaveTransaction, Map<string, RecordedShard>>();
/**
 * 一个沿用片此刻的证据(1214 D):预检记下的属性签名对得上,就拿记下的 sha256、字节数与身份,不再读;签名对不上回 null(变了)。
 * 表里没有这一片(新片;崩溃恢复)、不在实测的文件系统上、退路开着——读一遍,按原来的办法。
 * 清单不走这里:清单会被原地改写而身份不变,拦它的只有原文。
 */
function retainedShard(transaction: StudioWorkflowSaveTransaction, name: string, book: Ledger): ShardEvidence | null {
  const target = path.join(transaction.disk.projectRoot, transaction.disk.shardDirectory, name);
  const recorded = shardAttributes.get(transaction)?.get(name);
  if (recorded) {
    const current = probeStudioWorkflowAttribute(target, book.listings);
    if (current !== null) {
      return current === recorded.key ? { identity: recorded.identity, sha256: recorded.sha256, byteLength: recorded.byteLength } : null;
    }
  }
  return readFile(target, book, true);
}
function fileImage(name: string, raw: string, physical: string | null): FileImage {
  if (Buffer.from(raw, "utf8").toString("utf8") !== raw) throw new Error("Invalid workflow journal UTF-8 string");
  return { name, raw, sha256: hash(raw), byteLength: Buffer.byteLength(raw, "utf8"), identity: physical };
}
function validateFile(input: unknown, before: boolean): asserts input is FileImage {
  exact(input, ["name", "raw", "sha256", "byteLength", "identity"]);
  relative(input.name);
  if (typeof input.raw !== "string" || Buffer.from(input.raw, "utf8").toString("utf8") !== input.raw || !isHash(input.sha256) ||
      input.sha256 !== hash(input.raw) || input.byteLength !== Buffer.byteLength(input.raw, "utf8") ||
      !(isIdentity(input.identity) || !before && input.identity === null)) throw new Error("Invalid workflow journal file evidence");
}
function validateImage(input: unknown, before: boolean): asserts input is Image {
  exact(input, ["manifest", "shards"]); validateFile(input.manifest, before);
  if (input.manifest.name !== "manifest.json" || !Array.isArray(input.shards)) throw new Error("Invalid workflow journal image");
  strictStudioWorkflowJson(input.manifest.raw);
  const manifest = parseStudioWorkflowShardManifest(input.manifest.raw);
  if (!manifest || !Number.isSafeInteger(manifest.version) || manifest.version < 0 || manifest.chapterIndex === undefined || manifest.shards.length !== input.shards.length) throw new Error("Invalid workflow journal manifest");
  const names = new Set(["manifest.json"]);
  const identities = new Set<string>(input.manifest.identity === null ? [] : [input.manifest.identity]);
  input.shards.forEach((file: unknown, index: number) => {
    validateFile(file, before);
    const parts = file.name.split("/");
    const folded = file.name.normalize("NFC").toLowerCase();
    if (!isSafeShardFileName(file.name) || !file.name.endsWith(".json") ||
        (parts.length !== 1 && !(parts.length === 3 && parts[0] === "chapters")) || names.has(folded) ||
        manifest.shards[index] !== file.name || file.identity !== null && identities.has(file.identity)) throw new Error("Invalid or aliased workflow journal shard");
    names.add(folded); if (file.identity !== null) identities.add(file.identity);
    assertStudioWorkflowShardEnvelope(file.raw, manifest.version);
  });
}
function validateBundle(input: unknown): asserts input is StudioWorkflowSaveBundle {
  exact(input, ["protocol", "transactionId", "projectId", "projectRoot", "projectIdentity", "shardDirectory", "layoutSignature", "readId", "requestId", "digest", "canonical", "before", "after"]);
  if (input.protocol !== 1) throw new Error("Invalid workflow bundle binding");
  validateBinding(input);
  if (input.canonical !== null) {
    exact(input.canonical, ["relativePath", "raw", "identity"]); relative(input.canonical.relativePath);
    if (!(input.canonical.raw === null && input.canonical.identity === null || typeof input.canonical.raw === "string" &&
        Buffer.from(input.canonical.raw, "utf8").toString("utf8") === input.canonical.raw && isIdentity(input.canonical.identity))) throw new Error("Invalid canonical journal evidence");
  }
  validateImage(input.before, true); validateImage(input.after, false);
  const oldFiles = new Map([input.before.manifest, ...input.before.shards].map((file) => [file.name, file]));
  for (const file of [input.after.manifest, ...input.after.shards]) {
    const old = oldFiles.get(file.name);
    if (old && file.name !== "manifest.json" && (old.raw !== file.raw || old.identity !== file.identity)) throw new Error("Workflow bundle rewrites immutable shard");
    if (file.name === "manifest.json" && (file.raw === input.before.manifest.raw ? file.identity !== input.before.manifest.identity : file.identity !== null)) throw new Error("Invalid after manifest identity");
  }
}
interface Entry { journal: Journal; transaction: StudioWorkflowSaveTransaction }
/** 读日志与包:两种协议各自校验形状、绑定与包哈希。终态的包不与当前盘面比。 */
function load(root: string, projectId: string | undefined, book: Ledger): Entry | null {
  const disk = readFile(path.join(root, JOURNAL), book, true);
  if (!disk) return null;
  const input = strictStudioWorkflowJson(disk.raw);
  exact(input, ["protocol", "transactionId", "projectId", "projectIdentity", "phase", "bundleFile", "bundleSha256"]);
  const { protocol, transactionId, projectId: owner, projectIdentity, phase, bundleFile, bundleSha256 } = input;
  if ((protocol !== 1 && protocol !== 2) || (phase !== "prepared" && phase !== "commit-ready" && phase !== "committed" && phase !== "aborted") || !isHash(bundleSha256) ||
      typeof transactionId !== "string" || bundleFile !== `${BUNDLES}/${transactionId}.json`) throw new Error("Invalid workflow save journal");
  relative(bundleFile);
  const data = readFile(path.join(root, bundleFile), book, true);
  if (!data || data.sha256 !== bundleSha256) throw new Error("Missing or corrupt workflow save bundle");
  const parsed = strictStudioWorkflowJson(data.raw);
  let bundle: StudioWorkflowSaveBundle | StudioWorkflowSaveWitnessBundle;
  if (protocol === 1) { validateBundle(parsed); bundle = parsed; }
  else { validateStudioWorkflowSaveWitnessBundle(parsed); bundle = parsed; }
  const stat = probeStudioWorkflowSectionPath(root, book.listings);
  if (!stat?.isDirectory() || identity(stat) !== bundle.projectIdentity || bundle.projectRoot !== root || projectIdentity !== bundle.projectIdentity ||
      transactionId !== bundle.transactionId || owner !== bundle.projectId || projectId !== undefined && bundle.projectId !== projectId) throw new Error("Workflow save journal project binding changed");
  return { journal: { protocol, transactionId, projectId: bundle.projectId, projectIdentity: bundle.projectIdentity, phase, bundleFile, bundleSha256 },
    transaction: { disk: deepFreeze(bundle), publication: null, bundleSha256 } };
}
function assertSettled(root: string, projectId: string | undefined, book: Ledger): void {
  const entry = load(root, projectId, book);
  if (entry && entry.journal.phase !== "committed" && entry.journal.phase !== "aborted") throw new Error("Pending workflow save journal requires project-gate recovery");
  closeStudioWorkflowSection(book.listings);
}
export function assertStudioWorkflowJournalSettled(root: string, projectId?: string): void {
  assertSettled(root, projectId, ledger());
}
export function isStudioWorkflowSaveReservedPath(relativePath: string): boolean {
  relativePath = relativePath.normalize("NFC").toLowerCase();
  return [JOURNAL, JOURNAL.slice(0, -5), BUNDLES].some((reserved) =>
    relativePath === reserved || relativePath.startsWith(`${reserved}/`));
}
/** 同步用的打开方式,按平台给:Windows 的 fsync(FlushFileBuffers)要求句柄带写权限,只读打开的文件、目录一律 EPERM,一笔保存都发布不了
 *  (1225 Windows 实测)。带写权限打开,文件与目录都能同步;别的系统上目录不允许带写权限打开(EISDIR),照旧只读、不跟随链接、不阻塞。 */
export function studioWorkflowSyncOpenFlags(platform: NodeJS.Platform = process.platform): number {
  return platform === "win32" ? fs.constants.O_RDWR
    : fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);
}
function syncPath(target: string, directory: boolean, book: Ledger): void {
  const before = probeStudioWorkflowSectionPath(target, book.listings);
  if (!before || (directory ? !before.isDirectory() : !before.isFile() || before.nlink !== 1n)) throw new Error("Invalid workflow sync target");
  const descriptor = fs.openSync(target, studioWorkflowSyncOpenFlags());
  try {
    const opened = fs.fstatSync(descriptor, { bigint: true });
    if (identity(opened) !== identity(before) || (directory ? !opened.isDirectory() : !opened.isFile() || opened.nlink !== 1n)) throw new Error("Workflow sync target changed");
    fs.fsyncSync(descriptor);
    const after = probeStudioWorkflowSectionPath(target, book.listings);
    if (!after || identity(after) !== identity(before)) throw new Error("Workflow sync target changed after sync");
  } finally { fs.closeSync(descriptor); }
}
function syncParents(target: string, root: string, book: Ledger): void {
  let current = path.dirname(target);
  for (;;) {
    const before = probeStudioWorkflowSectionPath(current, book.listings);
    if (!before) throw new Error("Invalid workflow sync target");
    if (book.synced.get(current) !== identity(before)) {
      syncPath(current, true, book);
      const after = probeStudioWorkflowSectionPath(current, book.listings);
      if (!after || identity(after) !== identity(before)) throw new Error("Workflow sync target changed after sync");
      book.synced.set(current, identity(after));
    }
    if (current === root) break;
    const parent = path.dirname(current);
    if (parent === current || !current.startsWith(`${root}${path.sep}`)) throw new Error("Workflow sync escaped root");
    current = parent;
  }
}
/** 新建目录之后,它自己连同到项目根的每一级都记作有新目录项。 */
function ensureDirectory(directory: string, root: string, book: Ledger): void {
  if (probeStudioWorkflowSectionPath(directory, book.listings)) return;
  fs.mkdirSync(directory, { recursive: true });
  for (let current = directory; ; current = path.dirname(current)) {
    directoryChanged(current, book);
    if (current === root) break;
    if (path.dirname(current) === current || !current.startsWith(`${root}${path.sep}`)) throw new Error("Workflow sync escaped root");
  }
}
function create(target: string, raw: string, book: Ledger): string {
  if (probeStudioWorkflowSectionPath(target, book.listings)) throw new Error("Exclusive workflow journal output already exists");
  const descriptor = fs.openSync(target, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0));
  let createdIdentity: string;
  try {
    const before = fs.fstatSync(descriptor, { bigint: true });
    if (!before.isFile() || before.nlink !== 1n) throw new Error("Invalid workflow journal output");
    createdIdentity = identity(before);
    fs.writeFileSync(descriptor, raw, "utf8");
    fs.fsyncSync(descriptor);
    const after = fs.fstatSync(descriptor, { bigint: true });
    if (identity(before) !== identity(after) || after.nlink !== 1n || after.size !== BigInt(Buffer.byteLength(raw, "utf8"))) throw new Error("Workflow journal output changed");
  } finally { fs.closeSync(descriptor); }
  const verified = readFile(target, book, false);
  if (verified?.raw !== raw || verified.identity !== createdIdentity) throw new Error("Workflow journal output verification failed");
  directoryChanged(path.dirname(target), book);
  return createdIdentity;
}
/** 阶段更新只按落盘原字节核对:协议 1 的包重建全文比对,协议 2 的包对它冻结时的哈希与原文。 */
function writeJournal(transaction: StudioWorkflowSaveTransaction, phase: Phase, book: Ledger): void {
  const disk = transaction.disk;
  const root = disk.projectRoot;
  const bundleFile = `${BUNDLES}/${disk.transactionId}.json`;
  const data = readFile(path.join(root, bundleFile), book, true);
  if (!data) throw new Error("Workflow bundle changed before journal publication");
  const intact = disk.protocol === 1 ? data.raw === JSON.stringify(disk)
    : data.sha256 === transaction.bundleSha256 && (!transaction.publication || data.raw === transaction.publication.raw);
  if (!intact) throw new Error("Workflow bundle changed before journal publication");
  // Validate any existing journal before replacing it, including terminal data.
  load(root, disk.projectId, book);
  const journal: Journal = { protocol: disk.protocol, transactionId: disk.transactionId, projectId: disk.projectId,
    projectIdentity: disk.projectIdentity, phase, bundleFile, bundleSha256: data.sha256 };
  const temporary = path.join(root, `.studio-workflow-save-journal-${crypto.randomUUID()}.tmp`);
  create(temporary, JSON.stringify(journal), book);
  fs.renameSync(temporary, path.join(root, JOURNAL));
  // 临时件换成日志件,项目根又动了一次目录项:记上,下面照旧把根重新同步并记账。
  directoryChanged(root, book);
  syncPath(root, true, book);
  const rootStat = probeStudioWorkflowSectionPath(root, book.listings);
  if (!rootStat) throw new Error("Invalid workflow sync target");
  book.synced.set(root, identity(rootStat));
}

/** 协议 2 的包里没有逐片证据:登记名与版本取自盘上清单,连同它读回的摘要与长度一起交回。
 * `directory` 缺省为本事务记录的片目录;跨进程布局改名后的恢复传当前布局解析出的目录。 */
function witnessManifest(transaction: StudioWorkflowSaveTransaction, book: Ledger, directory = transaction.disk.shardDirectory): (ReadFile & { manifest: StudioWorkflowShardManifest }) | null {
  if (transaction.disk.protocol !== 2) return null;
  const witness = transaction.disk;
  const read = readFile(path.join(witness.projectRoot, directory, "manifest.json"), book, true);
  if (!read) return null;
  const manifest = parseStudioWorkflowShardManifest(read.raw);
  return manifest && Number.isSafeInteger(manifest.version) && manifest.version >= 0 && manifest.chapterIndex !== undefined ? { ...read, manifest } : null;
}
/**
 * 协议 2 的镜像匹配:盘上清单的摘要等于证据,每个登记片的摘要、长度与身份按清单次序重算投影,与包里的投影相等。
 * 崩溃后的恢复另对盘面做严格语义验证;同一次运行里的字节是预检验过的,不必重验。
 * 沿用片比预检记下的属性签名(1214 D),对得上就拿记下的证据,不再读;新建片、严格模式、`whole`(调用方要整读的场合:失败路径上
 * 出回执后的后镜像重读)读一遍。清单开头、结尾各整读一遍。
 */
function* matchesWitnessImageSteps(transaction: StudioWorkflowSaveTransaction, which: "before" | "after", book: Ledger, strict: boolean, whole: boolean, directory = transaction.disk.shardDirectory): Generator<void, boolean, void> {
  if (transaction.disk.protocol !== 2) return false;
  const witness = transaction.disk;
  const image = witness[which];
  const expectedIdentities = which === "after" ? publicationIdentities.get(transaction) : undefined;
  const current = witnessManifest(transaction, book, directory);
  if (!current || current.sha256 !== image.manifest.sha256 || current.byteLength !== image.manifest.byteLength) return false;
  // 清单的物理身份:包里记了就必须对上——前像必有;后像只在清单字节没变时带着前清单的身份
  if (image.manifest.identity !== null && current.identity !== image.manifest.identity) return false;
  if (expectedIdentities?.has("manifest.json") && current.identity !== expectedIdentities.get("manifest.json")) return false;
  if (strict) { try { strictStudioWorkflowJson(current.raw); } catch { return false; } }
  yield;
  const created = new Set(which === "after" ? witness.createdShards : []);
  const items: StudioWorkflowSaveProjectionItem[] = [];
  const names = new Set(["manifest.json".normalize("NFC").toLowerCase()]);
  const identities = new Set<string>([current.identity]);
  let cursor = 0;
  for (const name of current.manifest.shards) {
    const parts = name.split("/");
    const folded = name.normalize("NFC").toLowerCase();
    if (!isSafeShardFileName(name) || !name.endsWith(".json") || (parts.length !== 1 && !(parts.length === 3 && parts[0] === "chapters")) || names.has(folded)) return false;
    names.add(folded);
    let file: ShardEvidence;
    if (created.has(name) || strict || whole) {
      const read = readFile(path.join(witness.projectRoot, directory, name), book, true);
      if (!read) return false;
      if (strict) { try { assertStudioWorkflowShardEnvelope(read.raw, current.manifest.version); } catch { return false; } }
      file = read;
    } else {
      const retained = retainedShard(transaction, name, book);
      if (!retained) return false;
      file = retained;
    }
    if (identities.has(file.identity)) return false;
    identities.add(file.identity);
    if (expectedIdentities?.has(name) && file.identity !== expectedIdentities.get(name)) return false;
    if (created.has(name)) { if (witness.createdShards[cursor] !== name) return false; cursor += 1; }
    items.push({ relativePath: name, byteLength: file.byteLength, sha256: file.sha256, identity: created.has(name) ? null : file.identity });
    yield;
  }
  // 后镜像:新建片恰是后清单按序的一个子序列;前镜像:新建片都还不曾登记
  if (which === "after" ? cursor !== witness.createdShards.length : cursor !== 0 || witness.createdShards.some((name) => names.has(name.normalize("NFC").toLowerCase()))) return false;
  // 首尾复核:逐片比对期间清单没有被换过,读完还是开头读到的那一份(字节与物理身份)
  const again = readFile(path.join(witness.projectRoot, directory, "manifest.json"), book, true);
  if (!again || again.sha256 !== current.sha256 || again.identity !== current.identity) return false;
  return studioWorkflowSaveProjection(items) === image.projectionSha256;
}
/** 协议 2:`whole` 的含义见 `matchesWitnessImage`;协议 1 的包里带着全文,本来就整读。 */
function* matchesImageSteps(transaction: StudioWorkflowSaveTransaction, which: "before" | "after", book: Ledger, strict: boolean, whole: boolean): Generator<void, boolean, void> {
  const disk = transaction.disk;
  const expectedIdentities = which === "after" ? publicationIdentities.get(transaction) : undefined;
  const rootStat = probeStudioWorkflowSectionPath(disk.projectRoot, book.listings);
  if (!rootStat?.isDirectory() || identity(rootStat) !== disk.projectIdentity || captureStudioWorkflowReadLayout(disk.projectRoot).signature !== disk.layoutSignature) return false;
  if (disk.protocol === 2) {
    if (disk.canonical) {
      const evidence = disk.canonical.evidence;
      const actual = evidence ? readFile(path.join(disk.projectRoot, disk.canonical.relativePath), book, true) : null;
      if (evidence ? !actual || actual.sha256 !== evidence.sha256 || actual.byteLength !== evidence.byteLength || actual.identity !== evidence.identity
        : probeStudioWorkflowSectionPath(path.join(disk.projectRoot, disk.canonical.relativePath), book.listings) !== null) return false;
    }
    return yield* matchesWitnessImageSteps(transaction, which, book, strict, whole);
  }
  if (disk.canonical) {
    const actual = readFile(path.join(disk.projectRoot, disk.canonical.relativePath), book, false);
    if (actual?.raw !== (disk.canonical.raw ?? undefined) || actual?.identity !== (disk.canonical.identity ?? undefined)) return false;
  }
  for (const file of [disk[which].manifest, ...disk[which].shards]) {
    const actual = readFile(path.join(disk.projectRoot, disk.shardDirectory, file.name), book, false);
    if (!actual || actual.raw !== file.raw || file.identity !== null && actual.identity !== file.identity) return false;
    if (expectedIdentities && actual.identity !== expectedIdentities.get(file.name)) return false;
    yield;
  }
  return true;
}
/** 同步驱动：恢复/既有调用方用，行为不变。 */
function matchesImage(transaction: StudioWorkflowSaveTransaction, which: "before" | "after", book: Ledger, strict: boolean, whole: boolean): boolean {
  return drainStudioWorkflowSteps(matchesImageSteps(transaction, which, book, strict, whole));
}
function matchesMovedLayout(transaction: StudioWorkflowSaveTransaction, which: "before" | "after", book: Ledger, directory: string): boolean {
  return drainStudioWorkflowSteps(matchesMovedLayoutImageSteps(transaction, which, book, directory));
}
/**
 * 跨进程恢复的布局改名放行(1215):外部进程在 commit-ready 后把分片目录整体改名(平铺⇄store/),
 * 内容一片未动时,盘面既不是事务记的 before 也不是 after——只是 layoutSignature 变了。这里在
 * **不放松任何内容判定**的前提下多看一副像:
 * - 项目根目录存在且身份仍等于事务记录(root/identity 相同);
 * - `directory` 是当前布局解析出的分片目录,且相对路径与事务记录的 shardDirectory 不同
 *   (确实换了布局,不是原目录);
 * - 清单与每个登记片的名/字节数/sha256 与 `which` 那一副完全一致(协议 1 直接比原文;协议 2
 *   沿用既有严格投影:清单摘要+逐片摘要+保留片的物理身份);
 * - canonical 的相对路径、原文、身份仍与事务记录一致;
 * 任何一项不满足都返回 false,调用方照旧抛「matches neither complete image」。
 */
function* matchesMovedLayoutImageSteps(transaction: StudioWorkflowSaveTransaction, which: "before" | "after", book: Ledger, directory: string): Generator<void, boolean, void> {
  const disk = transaction.disk;
  const rootStat = probeStudioWorkflowSectionPath(disk.projectRoot, book.listings);
  if (!rootStat?.isDirectory() || identity(rootStat) !== disk.projectIdentity) return false;
  if (directory === disk.shardDirectory) return false;
  if (disk.protocol === 2) {
    if (disk.canonical) {
      const evidence = disk.canonical.evidence;
      const actual = evidence ? readFile(path.join(disk.projectRoot, disk.canonical.relativePath), book, true) : null;
      if (evidence ? !actual || actual.sha256 !== evidence.sha256 || actual.byteLength !== evidence.byteLength || actual.identity !== evidence.identity
        : probeStudioWorkflowSectionPath(path.join(disk.projectRoot, disk.canonical.relativePath), book.listings) !== null) return false;
    }
    return yield* matchesWitnessImageSteps(transaction, which, book, true, true, directory);
  }
  if (disk.canonical) {
    const actual = readFile(path.join(disk.projectRoot, disk.canonical.relativePath), book, false);
    if (actual?.raw !== (disk.canonical.raw ?? undefined) || actual?.identity !== (disk.canonical.identity ?? undefined)) return false;
  }
  for (const file of [disk[which].manifest, ...disk[which].shards]) {
    const actual = readFile(path.join(disk.projectRoot, directory, file.name), book, true);
    if (!actual || actual.raw !== file.raw || actual.byteLength !== file.byteLength || actual.sha256 !== file.sha256) return false;
    if (file.identity !== null && actual.identity !== file.identity) return false;
    yield;
  }
  return true;
}
/**
 * 同一次运行里的匹配:比对的是预检已验过的字节,不必再过严格语义。沿用片比预检记下的属性签名(1214 D);
 * `whole` 为真一律整读——失败路径上出回执后的后镜像重读用它。
 */
function* matchesStudioWorkflowSaveImageSteps(transaction: StudioWorkflowSaveTransaction, which: "before" | "after", whole: boolean): Generator<void, boolean, void> {
  const book = ledger();
  const matched = yield* matchesImageSteps(transaction, which, book, false, whole);
  yield* closeStudioWorkflowSectionSteps(book.listings);
  return matched;
}
export function matchesStudioWorkflowSaveImage(transaction: StudioWorkflowSaveTransaction, which: "before" | "after", whole: boolean = false): boolean {
  return drainStudioWorkflowSteps(matchesStudioWorkflowSaveImageSteps(transaction, which, whole));
}
/** 保存链用的协作版本：同一份比对体，按预算让出（1214）。 */
export function matchesStudioWorkflowSaveImageCooperative(transaction: StudioWorkflowSaveTransaction, which: "before" | "after", whole: boolean, coop: StudioWorkflowCooperative): Promise<boolean> {
  return drainStudioWorkflowStepsCooperative(matchesStudioWorkflowSaveImageSteps(transaction, which, whole), coop);
}
/**
 * 发布要落盘的后像,给发布正常返回之后出回执那次采样直接比对(1214 C):项目根与身份、布局签名,清单的原文、sha256、字节数、
 * 物理身份,每片的名、sha256、字节数、物理身份,正文文件的证据。身份取发布时记下的:新建的文件是落盘时记下的那一个,
 * 沿用的文件是预检时记下的那一个。协议 1 的包没有发布计划(后像全文在盘上包里),回 null,调用方照旧整读。
 */
export interface StudioWorkflowSavePlan {
  readonly projectRoot: string;
  readonly projectIdentity: string;
  readonly layoutSignature: string;
  readonly manifest: Readonly<{ raw: string; sha256: string; byteLength: number; identity: string | null }>;
  readonly shards: readonly Readonly<{ name: string; sha256: string; byteLength: number; identity: string | null }>[];
  readonly canonical: StudioWorkflowSaveWitnessBundle["canonical"];
}
export function studioWorkflowSavePlan(transaction: StudioWorkflowSaveTransaction): StudioWorkflowSavePlan | null {
  const publication = transaction.publication;
  if (transaction.disk.protocol !== 2 || !publication) return null;
  const identities = publicationIdentities.get(transaction);
  const { manifest, shards } = publication.after;
  return deepFreeze({
    projectRoot: transaction.disk.projectRoot, projectIdentity: transaction.disk.projectIdentity, layoutSignature: transaction.disk.layoutSignature,
    manifest: { raw: manifest.raw, sha256: manifest.sha256, byteLength: manifest.byteLength, identity: identities?.get("manifest.json") ?? manifest.identity },
    shards: shards.map((file) => ({ name: file.name, sha256: file.sha256, byteLength: file.byteLength, identity: identities?.get(file.name) ?? file.identity })),
    canonical: transaction.disk.canonical,
  });
}
function syncImage(transaction: StudioWorkflowSaveTransaction, book: Ledger, directory = transaction.disk.shardDirectory): void {
  const disk = transaction.disk;
  let names: readonly string[];
  if (disk.protocol === 1) names = [disk.after.manifest, ...disk.after.shards].map((file) => file.name);
  else {
    const current = witnessManifest(transaction, book, directory);
    if (!current) throw new Error("Invalid workflow journal manifest");
    names = ["manifest.json", ...current.manifest.shards];
  }
  for (const name of names) {
    const target = path.join(disk.projectRoot, directory, name);
    syncPath(target, false, book); syncParents(target, disk.projectRoot, book);
  }
}
export function recoverStudioWorkflowSave(projectId: string, project: { root: string; identity: string }): void {
  const book = ledger();
  const entry = load(project.root, projectId, book);
  if (!entry || entry.journal.phase === "committed" || entry.journal.phase === "aborted") { closeStudioWorkflowSection(book.listings); return; }
  const { transaction } = entry;
  const strict = transaction.disk.protocol === 2;
  if (transaction.disk.projectIdentity !== project.identity) throw new Error("Workflow recovery root identity changed");
  // 恢复一律整读:新进程里没有预检记下的属性签名。
  if (matchesImage(transaction, "after", book, strict, true)) {
    syncImage(transaction, book);
    if (!matchesImage(transaction, "after", book, strict, true)) throw new Error("Workflow recovery after-image changed during sync");
    writeJournal(transaction, "committed", book);
  } else if (matchesImage(transaction, "before", book, strict, true)) writeJournal(transaction, "aborted", book);
  else {
    // 1215:外部进程在 commit-ready 后整体改名搬了布局。内容逐片可证未动才放行,且只认
    // 当前布局解析出的那个分片目录;内容有任何差异照旧拒绝、日志保留。
    const layout = captureStudioWorkflowReadLayout(project.root);
    const activeDirectory = layout.active?.shardDirectory ?? null;
    const relativeDirectory = activeDirectory ? path.relative(project.root, activeDirectory).split(path.sep).join("/") : null;
    // 只认项目根之内的分片目录(rename 搬进/搬出 store/),越界或就是原目录都不放行。
    const movedDirectory = relativeDirectory && !relativeDirectory.startsWith("..") && !path.isAbsolute(relativeDirectory)
      ? relativeDirectory : null;
    // 上面两次匹配探的是事务记的旧目录:缓存里项目根还是搬家前的列表。当前布局的目录要重新列。
    invalidateStudioWorkflowSectionDirectory(book.listings, project.root);
    invalidateStudioWorkflowSectionDirectory(book.listings, path.join(project.root, "store"));
    if (movedDirectory && layout.signature !== transaction.disk.layoutSignature
      && matchesMovedLayout(transaction, "after", book, movedDirectory)) {
      syncImage(transaction, book, movedDirectory);
      if (!matchesMovedLayout(transaction, "after", book, movedDirectory)) throw new Error("Workflow recovery after-image changed during sync");
      writeJournal(transaction, "committed", book);
    } else if (movedDirectory && layout.signature !== transaction.disk.layoutSignature
      && matchesMovedLayout(transaction, "before", book, movedDirectory)) writeJournal(transaction, "aborted", book);
    else throw new Error("Workflow recovery matches neither complete image; journal retained");
  }
  closeStudioWorkflowSection(book.listings);
}

/** Pure preflight: preserve every reused file's original bytes and physical identity. 步骤版逐片让出（1214）。 */
export function* prepareStudioWorkflowSaveBundleSteps(
  capture: StudioWorkflowWindowCapture,
  manifestRaw: string,
  plannedFiles: ReadonlyMap<string, string>,
  request: { projectId: string; readId: string; requestId: string; digest: string },
): Generator<void, StudioWorkflowSaveTransaction, void> {
  if (!capture.snapshot || capture.response.kind !== "project-shards") throw new Error("Durable workflow save requires stable SHARDED layout");
  const snapshot = capture.snapshot;
  const manifest = parseStudioWorkflowShardManifest(manifestRaw);
  if (!manifest || !Number.isSafeInteger(manifest.version) || manifest.version < 0 || manifest.chapterIndex === undefined) throw new Error("Invalid durable workflow after manifest");
  const book = ledger();
  // 前镜像每片的证据取采样时记下的摘要与身份;再逐片读当前盘面核对,过严格语义,读完即弃
  const before: Publication["before"] = { manifest: { sha256: snapshot.manifest.sha256, byteLength: snapshot.manifest.byteLength, identity: capture.registeredIdentities[0] },
    shards: snapshot.shards.map((file, index) => ({ name: file.name, sha256: file.sha256, byteLength: file.byteLength, identity: capture.registeredIdentities[index + 1] })) };
  const sampled = readFile(path.join(snapshot.shardDirectory, "manifest.json"), book, true);
  if (!sampled || sampled.sha256 !== before.manifest.sha256 || sampled.byteLength !== before.manifest.byteLength || sampled.identity !== before.manifest.identity) throw new Error("Workflow source changed during durability preflight");
  strictStudioWorkflowJson(sampled.raw);
  const sampledManifest = parseStudioWorkflowShardManifest(sampled.raw);
  if (!sampledManifest || !Number.isSafeInteger(sampledManifest.version) || sampledManifest.version < 0 || sampledManifest.chapterIndex === undefined || sampledManifest.shards.length !== before.shards.length) throw new Error("Invalid workflow journal manifest");
  registeredNames(sampledManifest.shards);
  const aliases = new Set<string>([sampled.identity]);
  // 沿用片的属性签名(1214 D):这里整读并比过摘要之后记下这一刻的读数,连同读到的证据;之后的核对拿它比,不再读。
  // 只在实测的文件系统上记(其余 readFile 回的签名是 null)。不落盘,只挂在下面的事务上。
  const attributes = new Map<string, RecordedShard>();
  const remember = (name: string, read: ReadFile): void => {
    if (read.signature !== null) attributes.set(name, { key: read.signature, sha256: read.sha256, byteLength: read.byteLength, identity: read.identity });
  };
  for (const [index, file] of before.shards.entries()) {
    const actual = readFile(path.join(snapshot.shardDirectory, file.name), book, true);
    if (!actual || actual.sha256 !== file.sha256 || actual.byteLength !== file.byteLength || actual.identity !== file.identity || sampledManifest.shards[index] !== file.name) throw new Error("Workflow source changed during durability preflight");
    if (aliases.has(actual.identity)) throw new Error("Invalid or aliased workflow journal shard");
    aliases.add(actual.identity);
    assertStudioWorkflowShardEnvelope(actual.raw, sampledManifest.version);
    remember(file.name, actual);
    yield;
  }
  const retained = new Map<string, PlannedShard>(before.shards.map((file) => [file.name, { ...file, raw: null }]));
  // Preflight all planned collisions, even if a planner accidentally omits one from registration.
  const planned = new Map<string, PlannedShard>();
  for (const [name, raw] of plannedFiles) {
    relative(name);
    const existing = readFile(path.join(snapshot.shardDirectory, name), book, true);
    if (existing && normalizeStoredJson(existing.raw) !== normalizeStoredJson(raw)) throw new Error(`Immutable workflow shard collision: ${name}`);
    // 撞名沿用的字节与全新片同一道严格校验:已登记的片按后清单的版本再验一遍,未登记的孤儿片在这里头一回验
    if (existing) assertStudioWorkflowShardEnvelope(existing.raw, manifest.version);
    // 撞名沿用的片同样记下:它之后的核对与别的沿用片一样比签名(已登记的片在这里再读一遍,记下的是更新的一刻)。
    if (existing) remember(name, existing);
    const fresh = fileImage(name, raw, null);
    planned.set(name, existing ? { name, raw: null, sha256: existing.sha256, byteLength: existing.byteLength, identity: existing.identity } : { ...fresh });
    yield;
  }
  strictStudioWorkflowJson(manifestRaw);
  registeredNames(manifest.shards);
  const staged = fileImage("manifest.json", manifestRaw, null);
  const afterManifest: FileImage = { ...staged, identity: staged.sha256 === before.manifest.sha256 && staged.byteLength === before.manifest.byteLength ? before.manifest.identity : null };
  const afterShards: PlannedShard[] = [];
  for (const name of manifest.shards) {
    const file = planned.get(name) ?? retained.get(name);
    if (!file) throw new Error("Missing planned or retained workflow shard");
    afterShards.push(file);
    yield;
  }
  const afterIdentities = new Set<string>(afterManifest.identity === null ? [] : [afterManifest.identity]);
  for (const file of afterShards) {
    const old = retained.get(file.name);
    if (old && (old.sha256 !== file.sha256 || old.byteLength !== file.byteLength || old.identity !== file.identity)) throw new Error("Workflow bundle rewrites immutable shard");
    if (file.identity !== null && afterIdentities.has(file.identity)) throw new Error("Invalid or aliased workflow journal shard");
    if (file.identity !== null) afterIdentities.add(file.identity);
    if (file.raw !== null) assertStudioWorkflowShardEnvelope(file.raw, manifest.version);
    yield;
  }
  const createdShards = afterShards.filter((file) => file.identity === null).map((file) => file.name);
  const disk: StudioWorkflowSaveWitnessBundle = {
    protocol: 2, transactionId: crypto.randomUUID(), ...request,
    projectRoot: capture.project.root, projectIdentity: capture.project.identity,
    shardDirectory: path.relative(capture.project.root, snapshot.shardDirectory).split(path.sep).join("/"),
    layoutSignature: capture.layout.signature,
    canonical: capture.response.canonical ? { relativePath: capture.response.canonical.relativePath,
      evidence: capture.canonicalFile ? { sha256: hash(capture.canonicalFile.raw), byteLength: Buffer.byteLength(capture.canonicalFile.raw, "utf8"), identity: capture.canonicalFile.identity } : null } : null,
    before: { manifest: before.manifest, projectionSha256: studioWorkflowSaveProjection(projectionItems(before.shards)) },
    after: { manifest: { sha256: afterManifest.sha256, byteLength: afterManifest.byteLength, identity: afterManifest.identity },
      projectionSha256: studioWorkflowSaveProjection(projectionItems(afterShards)) },
    createdShards,
  };
  validateStudioWorkflowSaveWitnessBundle(disk);
  yield;
  const transaction: StudioWorkflowSaveTransaction = { disk: deepFreeze(disk), publication: deepFreeze({ before, after: { manifest: afterManifest, shards: afterShards }, createdShards, raw: JSON.stringify(disk) }), bundleSha256: "" };
  if (attributes.size > 0) shardAttributes.set(transaction, attributes);
  // The before image is not compared with the disk again here. Its manifest and every shard were just read and
  // compared with the sampled digests, lengths and identities above; before anything is written the caller has
  // this before image compared with the disk once more (retained shards by the attribute signature recorded
  // above, 1214 D; the manifest and the canonical file read whole); and the full before-image comparison before
  // the manifest flip does the same again.
  yield* closeStudioWorkflowSectionSteps(book.listings);
  return transaction;
}

/** 同步导出：现有调用方（含测试）行为不变。 */
export function prepareStudioWorkflowSaveBundle(
  capture: StudioWorkflowWindowCapture,
  manifestRaw: string,
  plannedFiles: ReadonlyMap<string, string>,
  request: { projectId: string; readId: string; requestId: string; digest: string },
): StudioWorkflowSaveTransaction {
  return drainStudioWorkflowSteps(prepareStudioWorkflowSaveBundleSteps(capture, manifestRaw, plannedFiles, request));
}

/** 保存链用的协作版本：同一份预检体，按预算让出（1214）。 */
export function prepareStudioWorkflowSaveBundleCooperative(
  capture: StudioWorkflowWindowCapture,
  manifestRaw: string,
  plannedFiles: ReadonlyMap<string, string>,
  request: { projectId: string; readId: string; requestId: string; digest: string },
  coop: StudioWorkflowCooperative,
): Promise<StudioWorkflowSaveTransaction> {
  return drainStudioWorkflowStepsCooperative(prepareStudioWorkflowSaveBundleSteps(capture, manifestRaw, plannedFiles, request), coop);
}

/**
 * 发布的守卫：同步返回；或回一个 Promise，交给协作驱动器等它落定（1220）。保存链的写盘前核对走后者——整库前像核对
 * 按预算让出，主进程不卡住。
 */
export type StudioWorkflowPublishGuard = () => StudioWorkflowStepTurn;

/**
 * 守卫回了 Promise 就让给驱动器去等；同步返回时不多让一次，条目边界的次序不变。
 * 等 Promise 期间事件循环转过：属主可能已经变了，让出前查过、让出后再查一次才接着写盘（1220 评审）。
 */
function* guardStep(guard: StudioWorkflowPublishGuard, assertOwner: () => void): Generator<StudioWorkflowStepTurn, void, void> {
  const pending = guard();
  if (!pending) return;
  yield pending;
  assertOwner();
}

/**
 * Caller holds the admitted project sentinel and all planned file locks.
 * `assertBefore` is called once before anything is written and once just before the manifest flip;
 * `assertBeforeFlip`, when given, is called instead of the second one.
 * A guard may return a Promise (1220): the cooperative runner waits for it before the next step, so nothing is
 * written until it settles; a rejected guard fails the publish with its error. The synchronous runner cannot wait and throws.
 */
export function* publishStudioWorkflowSaveBundleSteps(transaction: StudioWorkflowSaveTransaction, assertBefore: StudioWorkflowPublishGuard, assertOwner: () => void, assertBeforeFlip: StudioWorkflowPublishGuard = assertBefore): Generator<StudioWorkflowStepTurn, void, void> {
  const book = ledger();
  const disk = transaction.disk;
  let afterFiles: readonly AfterFile[];
  let afterManifestRaw: string;
  let manifestUnchanged: boolean;
  let bundleRaw: string;
  if (disk.protocol === 1) {
    afterFiles = [disk.after.manifest, ...disk.after.shards];
    afterManifestRaw = disk.after.manifest.raw;
    manifestUnchanged = disk.before.manifest.raw === disk.after.manifest.raw;
    bundleRaw = JSON.stringify(disk);
  } else {
    const publication = transaction.publication;
    if (!publication) throw new Error("Missing workflow publication plan");
    afterFiles = [publication.after.manifest, ...publication.after.shards];
    afterManifestRaw = publication.after.manifest.raw;
    manifestUnchanged = publication.after.manifest.sha256 === disk.before.manifest.sha256 && publication.after.manifest.byteLength === disk.before.manifest.byteLength;
    bundleRaw = publication.raw;
  }
  const expectedIdentities = new Map<string, string>();
  for (const file of afterFiles) {
    if (file.identity !== null) expectedIdentities.set(file.name, file.identity);
  }
  publicationIdentities.set(transaction, expectedIdentities);
  if (disk.protocol === 1) validateBundle(disk); else validateStudioWorkflowSaveWitnessBundle(disk);
  assertOwner(); yield* guardStep(assertBefore, assertOwner);
  assertSettled(disk.projectRoot, disk.projectId, book);
  yield;
  const bundleDirectory = path.join(disk.projectRoot, BUNDLES);
  const existingDirectory = probeStudioWorkflowSectionPath(bundleDirectory, book.listings);
  if (existingDirectory && !existingDirectory.isDirectory()) throw new Error("Invalid workflow bundle directory");
  ensureDirectory(bundleDirectory, disk.projectRoot, book);
  const bundlePath = path.join(bundleDirectory, `${disk.transactionId}.json`);
  create(bundlePath, bundleRaw, book); transaction.bundleSha256 = hash(bundleRaw);
  syncParents(bundlePath, disk.projectRoot, book);
  writeJournal(transaction, "prepared", book);
  yield;
  for (const file of afterFiles.slice(1)) {
    assertOwner();
    const target = path.join(disk.projectRoot, disk.shardDirectory, file.name);
    if (file.identity === null) {
      if (file.raw === null) throw new Error("Missing planned workflow shard content");
      if (probeStudioWorkflowSectionPath(target, book.listings)) throw new Error("New immutable workflow shard appeared after preflight");
      ensureDirectory(path.dirname(target), disk.projectRoot, book);
      if (!probeStudioWorkflowSectionPath(path.dirname(target), book.listings)?.isDirectory()) throw new Error("Invalid workflow shard directory");
      expectedIdentities.set(file.name, create(target, file.raw, book));
    } else if (disk.protocol === 2) {
      // 沿用片:预检记下的属性签名对得上就是预检验过的那一份(1214 D),不再读;读不了签名的情形在它里头退回整读。fsync 照做。
      const existing = retainedShard(transaction, file.name, book);
      if (!existing || existing.sha256 !== file.sha256 || existing.byteLength !== file.byteLength || existing.identity !== file.identity) throw new Error("Reused workflow shard changed");
      syncPath(target, false, book);
    } else {
      const existing = readFile(target, book, false);
      if (!existing || existing.raw !== file.raw || existing.identity !== file.identity) throw new Error("Reused workflow shard changed");
      syncPath(target, false, book);
    }
    syncParents(target, disk.projectRoot, book);
    yield;
  }
  writeJournal(transaction, "commit-ready", book);
  yield;
  const shardDirectory = path.join(disk.projectRoot, disk.shardDirectory);
  const manifestPath = path.join(shardDirectory, "manifest.json");
  let temporary: string | null = null;
  if (!manifestUnchanged) {
    temporary = path.join(shardDirectory, `.manifest-${crypto.randomUUID()}.tmp`);
    expectedIdentities.set("manifest.json", create(temporary, afterManifestRaw, book));
  }
  assertOwner(); yield* guardStep(assertBeforeFlip, assertOwner);
  yield;
  // 翻清单前后的两次整像核对:沿用片比预检记下的属性签名(1214 D),清单与新片整读。
  if (!(yield* matchesImageSteps(transaction, "before", book, false, false))) throw new Error("Workflow full before-image CAS conflict");
  if (temporary) { fs.renameSync(temporary, manifestPath); directoryChanged(shardDirectory, book); }
  else syncPath(manifestPath, false, book);
  syncParents(manifestPath, disk.projectRoot, book);
  yield;
  if (!(yield* matchesImageSteps(transaction, "after", book, false, false))) throw new Error("Workflow complete after-image verification failed");
  writeJournal(transaction, "committed", book);
  yield;
  // 段尾放在写 committed 之后:它之前那几句(读包、写日志、改名、同步)自己的探也要段尾覆盖。真有外部写者在段进行中动了祖先,
  // 段尾在这里抛,走的是调用方「发布抛了但可能已发布」的既有通道:盘面仍是完整后像就回执 published,证明不了才判 unknown
  // 并闸住项目门;日志此时已是 committed,不回滚。中途抛错的路径不跑段尾:那一步已经失败,没有基于这些读的后续动作。
  yield* closeStudioWorkflowSectionSteps(book.listings);
}

/** 同步导出：恢复与既有调用方行为不变。守卫回了 Promise 时同步驱动器等不了，当场抛（1220）。 */
export function publishStudioWorkflowSaveBundle(transaction: StudioWorkflowSaveTransaction, assertBefore: () => void, assertOwner: () => void, assertBeforeFlip: () => void = assertBefore): void {
  drainStudioWorkflowSteps(publishStudioWorkflowSaveBundleSteps(transaction, assertBefore, assertOwner, assertBeforeFlip));
}

/** 保存链用的协作版本：同一份发布体，按预算让出（1214）；守卫回了 Promise 也在这里等（1220）。 */
export function publishStudioWorkflowSaveBundleCooperative(transaction: StudioWorkflowSaveTransaction, assertBefore: StudioWorkflowPublishGuard, assertOwner: () => void, assertBeforeFlip: StudioWorkflowPublishGuard, coop: StudioWorkflowCooperative): Promise<void> {
  return drainStudioWorkflowStepsCooperative(publishStudioWorkflowSaveBundleSteps(transaction, assertBefore, assertOwner, assertBeforeFlip), coop);
}
