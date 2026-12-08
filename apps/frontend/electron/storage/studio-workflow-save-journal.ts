import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isSafeShardFileName, parseStudioWorkflowShardManifest } from "../../lib/storage/studio-workflow-shards";
import { normalizeStoredJson } from "./pretty-json";
import { captureStudioWorkflowReadLayout, probeStudioWorkflowReadPath, type StudioWorkflowWindowCapture } from "./studio-workflow-read-window";
import { readStudioWorkflowWindowShardText } from "./studio-workflow-store-snapshot";

const JOURNAL = ".studio-workflow-save-journal.json";
const BUNDLES = ".studio-workflow-save-bundles";
type Phase = "prepared" | "commit-ready" | "committed" | "aborted";
interface FileImage { name: string; raw: string; sha256: string; byteLength: number; identity: string | null }
interface Image { manifest: FileImage; shards: FileImage[] }
export interface StudioWorkflowSaveBundle {
  protocol: 1; transactionId: string; projectId: string; projectRoot: string; projectIdentity: string;
  shardDirectory: string; layoutSignature: string; readId: string; requestId: string; digest: string;
  canonical: { relativePath: string; raw: string | null; identity: string | null } | null;
  before: Image; after: Image;
}
interface Journal { protocol: 1; transactionId: string; projectId: string; projectIdentity: string; phase: Phase; bundleFile: string; bundleSha256: string }
// Bind this publication's new files without changing the frozen persisted bundle.
// Fresh recovery loads have no runtime identities: new-file identities remain null on disk.
const publicationIdentities = new WeakMap<StudioWorkflowSaveBundle, Map<string, string>>();
const hash = (raw: string) => crypto.createHash("sha256").update(raw, "utf8").digest("hex");
const identity = (stat: fs.Stats) => `${stat.dev}:${stat.ino}`;
const isIdentity = (value: unknown): value is string => typeof value === "string" && /^\d+:\d+$/.test(value);
const isHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const isLabel = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 200 && !value.includes("\0");
function exact(value: unknown, fields: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== fields.length ||
      fields.some((field) => !Object.hasOwn(value, field))) throw new Error("Invalid workflow journal envelope fields");
}
function relative(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value || value.includes("\\") || value.includes("\0") || value.includes(":") ||
      path.isAbsolute(value) || value.split("/").some((part) => !part || part === "." || part === "..")) throw new Error("Invalid workflow journal relative path");
}
/** JSON.parse alone silently accepts duplicate own keys. Scan every object first. */
function strictJson(raw: string): unknown {
  let offset = 0;
  const space = () => { while (/\s/.test(raw[offset] ?? "") && offset < raw.length) offset += 1; };
  const string = (): string => {
    const start = offset++;
    while (offset < raw.length) {
      const char = raw[offset++];
      if (char === "\\") offset += 1;
      else if (char === '"') return JSON.parse(raw.slice(start, offset)) as string;
    }
    throw new Error("Unterminated workflow journal JSON string");
  };
  const value = (): void => {
    space();
    if (raw[offset] === '"') { string(); return; }
    if (raw[offset] === "{" || raw[offset] === "[") {
      const object = raw[offset++] === "{";
      const close = object ? "}" : "]";
      const keys = new Set<string>();
      space();
      if (raw[offset] === close) { offset += 1; return; }
      for (;;) {
        space();
        if (object) {
          if (raw[offset] !== '"') throw new Error("Invalid workflow journal object");
          const key = string();
          if (keys.has(key)) throw new Error("Duplicate workflow journal JSON key");
          keys.add(key); space();
          if (raw[offset++] !== ":") throw new Error("Invalid workflow journal JSON colon");
        }
        value(); space();
        if (raw[offset] === close) { offset += 1; return; }
        if (raw[offset++] !== ",") throw new Error("Invalid workflow journal JSON separator");
      }
    }
    const start = offset;
    while (offset < raw.length && !/[\s,}\]]/.test(raw[offset])) offset += 1;
    if (offset === start) throw new Error("Invalid workflow journal JSON value");
    JSON.parse(raw.slice(start, offset));
  };
  value(); space();
  if (offset !== raw.length) throw new Error("Trailing workflow journal JSON data");
  return JSON.parse(raw);
}
function fileImage(name: string, raw: string, physical: string | null): FileImage {
  if (Buffer.from(raw, "utf8").toString("utf8") !== raw) throw new Error("Invalid workflow journal UTF-8 string");
  return { name, raw, sha256: hash(raw), byteLength: Buffer.byteLength(raw, "utf8"), identity: physical };
}
function readFile(target: string): { raw: string; identity: string } | null {
  const before = probeStudioWorkflowReadPath(target);
  if (!before) return null;
  if (!before.isFile() || before.nlink !== 1) throw new Error("Workflow journal requires unaliased regular files");
  const descriptor = fs.openSync(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  try {
    const unchanged = (stat: fs.Stats | null) => stat?.isFile() && stat.nlink === 1 && identity(stat) === identity(before) &&
      stat.size === before.size && stat.mtimeMs === before.mtimeMs && stat.ctimeMs === before.ctimeMs;
    if (!unchanged(fs.fstatSync(descriptor))) throw new Error("Workflow journal file changed before read");
    const bytes = fs.readFileSync(descriptor);
    const raw = bytes.toString("utf8");
    if (!Buffer.from(raw, "utf8").equals(bytes) || !unchanged(fs.fstatSync(descriptor)) || !unchanged(probeStudioWorkflowReadPath(target))) {
      throw new Error("Workflow journal file changed or invalid UTF-8");
    }
    return { raw, identity: identity(before) };
  } finally { fs.closeSync(descriptor); }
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
  strictJson(input.manifest.raw);
  const manifest = parseStudioWorkflowShardManifest(input.manifest.raw);
  if (!manifest || !Number.isSafeInteger(manifest.version) || manifest.version < 0 || manifest.chapterIndex === undefined || manifest.shards.length !== input.shards.length) throw new Error("Invalid workflow journal manifest");
  const names = new Set(["manifest.json"]);
  const identities = new Set(input.manifest.identity === null ? [] : [input.manifest.identity]);
  input.shards.forEach((file: unknown, index: number) => {
    validateFile(file, before);
    const parts = file.name.split("/");
    const folded = file.name.normalize("NFC").toLowerCase();
    if (!isSafeShardFileName(file.name) || !file.name.endsWith(".json") ||
        (parts.length !== 1 && !(parts.length === 3 && parts[0] === "chapters")) || names.has(folded) ||
        manifest.shards[index] !== file.name || file.identity !== null && identities.has(file.identity)) throw new Error("Invalid or aliased workflow journal shard");
    names.add(folded); if (file.identity !== null) identities.add(file.identity);
    const envelope = strictJson(file.raw);
    if (!envelope || typeof envelope !== "object" || Array.isArray(envelope) || !Object.hasOwn(envelope, "state") ||
        !("state" in envelope) || !envelope.state || typeof envelope.state !== "object" || Array.isArray(envelope.state) ||
        !("version" in envelope) || envelope.version !== manifest.version) throw new Error("Invalid workflow journal shard envelope");
  });
}
function validateBundle(input: unknown): asserts input is StudioWorkflowSaveBundle {
  exact(input, ["protocol", "transactionId", "projectId", "projectRoot", "projectIdentity", "shardDirectory", "layoutSignature", "readId", "requestId", "digest", "canonical", "before", "after"]);
  if (input.protocol !== 1 || typeof input.transactionId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(input.transactionId) ||
      !isLabel(input.projectId) || input.projectId.includes("/") || input.projectId.includes("\\") || input.projectId === "." || input.projectId === ".." ||
      typeof input.projectRoot !== "string" || !path.isAbsolute(input.projectRoot) || path.resolve(input.projectRoot) !== input.projectRoot || !isIdentity(input.projectIdentity) ||
      !["studio-workflow", "store/studio-workflow"].includes(input.shardDirectory as string) || typeof input.layoutSignature !== "string" ||
      !isLabel(input.readId) || !isLabel(input.requestId) || !isHash(input.digest)) throw new Error("Invalid workflow bundle binding");
  const layout = strictJson(input.layoutSignature);
  if (!Array.isArray(layout) || layout.length !== 2 || !(layout[0] === null || isIdentity(layout[0])) || !Array.isArray(layout[1]) || layout[1].length !== 2) throw new Error("Invalid workflow bundle layout");
  layout[1].forEach((entry: unknown, index: number) => {
    exact(entry, ["shardDirectory", "legacyPath", "shard", "legacy"]);
    const base = index === 0 ? input.projectRoot as string : path.join(input.projectRoot as string, "store");
    const selected = path.join(base, "studio-workflow") === path.join(input.projectRoot as string, input.shardDirectory as string);
    if (entry.shardDirectory !== path.join(base, "studio-workflow") || entry.legacyPath !== path.join(base, "studio-workflow-store.json") ||
        entry.legacy !== null || (selected ? !isIdentity(entry.shard) : entry.shard !== null)) throw new Error("Invalid workflow bundle layout binding");
  });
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
function load(root: string, projectId?: string): { journal: Journal; bundle: StudioWorkflowSaveBundle } | null {
  const disk = readFile(path.join(root, JOURNAL));
  if (!disk) return null;
  const input = strictJson(disk.raw);
  exact(input, ["protocol", "transactionId", "projectId", "projectIdentity", "phase", "bundleFile", "bundleSha256"]);
  if (input.protocol !== 1 || !["prepared", "commit-ready", "committed", "aborted"].includes(input.phase as string) || !isHash(input.bundleSha256) ||
      input.bundleFile !== `${BUNDLES}/${input.transactionId}.json`) throw new Error("Invalid workflow save journal");
  relative(input.bundleFile);
  const data = readFile(path.join(root, input.bundleFile));
  if (!data || hash(data.raw) !== input.bundleSha256) throw new Error("Missing or corrupt workflow save bundle");
  const bundle = strictJson(data.raw); validateBundle(bundle);
  const stat = probeStudioWorkflowReadPath(root);
  if (!stat?.isDirectory() || identity(stat) !== bundle.projectIdentity || bundle.projectRoot !== root || input.projectIdentity !== bundle.projectIdentity ||
      input.transactionId !== bundle.transactionId || input.projectId !== bundle.projectId || projectId !== undefined && bundle.projectId !== projectId) throw new Error("Workflow save journal project binding changed");
  return { journal: input as unknown as Journal, bundle };
}
export function assertStudioWorkflowJournalSettled(root: string, projectId?: string): void {
  const entry = load(root, projectId);
  if (entry && entry.journal.phase !== "committed" && entry.journal.phase !== "aborted") throw new Error("Pending workflow save journal requires project-gate recovery");
}
export function isStudioWorkflowSaveReservedPath(relativePath: string): boolean {
  relativePath = relativePath.normalize("NFC").toLowerCase();
  return [JOURNAL, JOURNAL.slice(0, -5), BUNDLES].some((reserved) =>
    relativePath === reserved || relativePath.startsWith(`${reserved}/`));
}
function syncPath(target: string, directory: boolean): void {
  const before = probeStudioWorkflowReadPath(target);
  if (!before || (directory ? !before.isDirectory() : !before.isFile() || before.nlink !== 1)) throw new Error("Invalid workflow sync target");
  const descriptor = fs.openSync(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  try {
    const opened = fs.fstatSync(descriptor);
    if (identity(opened) !== identity(before) || (directory ? !opened.isDirectory() : !opened.isFile() || opened.nlink !== 1)) throw new Error("Workflow sync target changed");
    fs.fsyncSync(descriptor);
    const after = probeStudioWorkflowReadPath(target);
    if (!after || identity(after) !== identity(before)) throw new Error("Workflow sync target changed after sync");
  } finally { fs.closeSync(descriptor); }
}
function syncParents(target: string, root: string): void {
  let current = path.dirname(target);
  for (;;) {
    syncPath(current, true);
    if (current === root) break;
    const parent = path.dirname(current);
    if (parent === current || !current.startsWith(`${root}${path.sep}`)) throw new Error("Workflow sync escaped root");
    current = parent;
  }
}
function create(target: string, raw: string): string {
  if (probeStudioWorkflowReadPath(target)) throw new Error("Exclusive workflow journal output already exists");
  const descriptor = fs.openSync(target, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0));
  let createdIdentity: string;
  try {
    const before = fs.fstatSync(descriptor);
    if (!before.isFile() || before.nlink !== 1) throw new Error("Invalid workflow journal output");
    createdIdentity = identity(before);
    fs.writeFileSync(descriptor, raw, "utf8");
    fs.fsyncSync(descriptor);
    const after = fs.fstatSync(descriptor);
    if (identity(before) !== identity(after) || after.nlink !== 1 || after.size !== Buffer.byteLength(raw, "utf8")) throw new Error("Workflow journal output changed");
  } finally { fs.closeSync(descriptor); }
  const verified = readFile(target);
  if (verified?.raw !== raw || verified.identity !== createdIdentity) throw new Error("Workflow journal output verification failed");
  return verified.identity;
}
function writeJournal(bundle: StudioWorkflowSaveBundle, phase: Phase): void {
  const root = bundle.projectRoot;
  const bundleFile = `${BUNDLES}/${bundle.transactionId}.json`;
  const data = readFile(path.join(root, bundleFile));
  if (!data || data.raw !== JSON.stringify(bundle)) throw new Error("Workflow bundle changed before journal publication");
  // Validate any existing journal before replacing it, including terminal data.
  load(root, bundle.projectId);
  const journal: Journal = { protocol: 1, transactionId: bundle.transactionId, projectId: bundle.projectId,
    projectIdentity: bundle.projectIdentity, phase, bundleFile, bundleSha256: hash(data.raw) };
  const temporary = path.join(root, `.studio-workflow-save-journal-${crypto.randomUUID()}.tmp`);
  create(temporary, JSON.stringify(journal));
  fs.renameSync(temporary, path.join(root, JOURNAL));
  syncPath(root, true);
}
export function matchesStudioWorkflowSaveImage(bundle: StudioWorkflowSaveBundle, which: "before" | "after"): boolean {
  const expectedIdentities = which === "after" ? publicationIdentities.get(bundle) : undefined;
  const rootStat = probeStudioWorkflowReadPath(bundle.projectRoot);
  if (!rootStat?.isDirectory() || identity(rootStat) !== bundle.projectIdentity || captureStudioWorkflowReadLayout(bundle.projectRoot).signature !== bundle.layoutSignature) return false;
  if (bundle.canonical) {
    const actual = readFile(path.join(bundle.projectRoot, bundle.canonical.relativePath));
    if (actual?.raw !== (bundle.canonical.raw ?? undefined) || actual?.identity !== (bundle.canonical.identity ?? undefined)) return false;
  }
  for (const file of [bundle[which].manifest, ...bundle[which].shards]) {
    const actual = readFile(path.join(bundle.projectRoot, bundle.shardDirectory, file.name));
    if (!actual || actual.raw !== file.raw || file.identity !== null && actual.identity !== file.identity) return false;
    if (expectedIdentities && actual.identity !== expectedIdentities.get(file.name)) return false;
  }
  return true;
}
function syncImage(bundle: StudioWorkflowSaveBundle): void {
  for (const file of [bundle.after.manifest, ...bundle.after.shards]) {
    const target = path.join(bundle.projectRoot, bundle.shardDirectory, file.name);
    syncPath(target, false); syncParents(target, bundle.projectRoot);
  }
}
export function recoverStudioWorkflowSave(projectId: string, project: { root: string; identity: string }): void {
  const entry = load(project.root, projectId);
  if (!entry || entry.journal.phase === "committed" || entry.journal.phase === "aborted") return;
  const { bundle } = entry;
  if (bundle.projectIdentity !== project.identity) throw new Error("Workflow recovery root identity changed");
  if (matchesStudioWorkflowSaveImage(bundle, "after")) {
    syncImage(bundle);
    if (!matchesStudioWorkflowSaveImage(bundle, "after")) throw new Error("Workflow recovery after-image changed during sync");
    writeJournal(bundle, "committed");
  } else if (matchesStudioWorkflowSaveImage(bundle, "before")) writeJournal(bundle, "aborted");
  else throw new Error("Workflow recovery matches neither complete image; journal retained");
}

/** Pure preflight: preserve every reused file's original bytes and physical identity. */
export function prepareStudioWorkflowSaveBundle(
  capture: StudioWorkflowWindowCapture,
  manifestRaw: string,
  plannedFiles: ReadonlyMap<string, string>,
  request: { projectId: string; readId: string; requestId: string; digest: string },
): StudioWorkflowSaveBundle {
  if (!capture.snapshot || capture.response.kind !== "project-shards") throw new Error("Durable workflow save requires stable SHARDED layout");
  const snapshot = capture.snapshot;
  const manifest = parseStudioWorkflowShardManifest(manifestRaw);
  if (!manifest) throw new Error("Invalid durable workflow after manifest");
  // 读窗口的捕获不再带登记片的全文:前镜像每片的全文按摘要从盘上重读,对不上摘要就抛;身份仍取采样时记下的那一个。
  const before: Image = { manifest: fileImage("manifest.json", snapshot.manifest.raw, capture.registeredIdentities[0]),
    shards: snapshot.shards.map((file, index) => fileImage(file.name, readStudioWorkflowWindowShardText(snapshot, file), capture.registeredIdentities[index + 1])) };
  const retained = new Map(before.shards.map((file) => [file.name, file]));
  // Preflight all planned collisions, even if a planner accidentally omits one from registration.
  const planned = new Map<string, FileImage>();
  for (const [name, raw] of plannedFiles) {
    relative(name);
    const existing = readFile(path.join(snapshot.shardDirectory, name));
    if (existing && normalizeStoredJson(existing.raw) !== normalizeStoredJson(raw)) throw new Error(`Immutable workflow shard collision: ${name}`);
    planned.set(name, fileImage(name, existing?.raw ?? raw, existing?.identity ?? null));
  }
  const after: Image = { manifest: fileImage("manifest.json", manifestRaw, manifestRaw === snapshot.manifest.raw ? capture.registeredIdentities[0] : null),
    shards: manifest.shards.map((name) => {
      const file = planned.get(name) ?? retained.get(name);
      if (!file) throw new Error("Missing planned or retained workflow shard");
      return file;
    }) };
  const bundle: StudioWorkflowSaveBundle = { protocol: 1, transactionId: crypto.randomUUID(), ...request,
    projectRoot: capture.project.root, projectIdentity: capture.project.identity,
    shardDirectory: path.relative(capture.project.root, snapshot.shardDirectory).split(path.sep).join("/"),
    layoutSignature: capture.layout.signature,
    canonical: capture.response.canonical ? { relativePath: capture.response.canonical.relativePath,
      raw: capture.canonicalFile?.raw ?? null, identity: capture.canonicalFile?.identity ?? null } : null,
    before, after };
  validateBundle(bundle);
  if (!matchesStudioWorkflowSaveImage(bundle, "before")) throw new Error("Workflow source changed during durability preflight");
  return bundle;
}

/** Caller holds the admitted project sentinel and all planned file locks. */
export function publishStudioWorkflowSaveBundle(bundle: StudioWorkflowSaveBundle, assertBefore: () => void, assertOwner: () => void): void {
  const expectedIdentities = new Map<string, string>();
  for (const file of [bundle.after.manifest, ...bundle.after.shards]) {
    if (file.identity !== null) expectedIdentities.set(file.name, file.identity);
  }
  publicationIdentities.set(bundle, expectedIdentities);
  validateBundle(bundle); assertOwner(); assertBefore();
  assertStudioWorkflowJournalSettled(bundle.projectRoot, bundle.projectId);
  const bundleDirectory = path.join(bundle.projectRoot, BUNDLES);
  const existingDirectory = probeStudioWorkflowReadPath(bundleDirectory);
  if (existingDirectory && !existingDirectory.isDirectory()) throw new Error("Invalid workflow bundle directory");
  fs.mkdirSync(bundleDirectory, { recursive: true });
  const bundlePath = path.join(bundleDirectory, `${bundle.transactionId}.json`);
  create(bundlePath, JSON.stringify(bundle)); syncParents(bundlePath, bundle.projectRoot);
  writeJournal(bundle, "prepared");
  for (const file of bundle.after.shards) {
    assertOwner();
    const target = path.join(bundle.projectRoot, bundle.shardDirectory, file.name);
    if (file.identity === null) {
      if (probeStudioWorkflowReadPath(target)) throw new Error("New immutable workflow shard appeared after preflight");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (!probeStudioWorkflowReadPath(path.dirname(target))?.isDirectory()) throw new Error("Invalid workflow shard directory");
      expectedIdentities.set(file.name, create(target, file.raw));
    } else {
      const existing = readFile(target);
      if (existing?.raw !== file.raw || existing.identity !== file.identity) throw new Error("Reused workflow shard changed");
      syncPath(target, false);
    }
    syncParents(target, bundle.projectRoot);
  }
  writeJournal(bundle, "commit-ready");
  const manifestPath = path.join(bundle.projectRoot, bundle.shardDirectory, "manifest.json");
  let temporary: string | null = null;
  if (bundle.before.manifest.raw !== bundle.after.manifest.raw) {
    temporary = path.join(bundle.projectRoot, bundle.shardDirectory, `.manifest-${crypto.randomUUID()}.tmp`);
    expectedIdentities.set("manifest.json", create(temporary, bundle.after.manifest.raw));
  }
  assertOwner(); assertBefore();
  if (!matchesStudioWorkflowSaveImage(bundle, "before")) throw new Error("Workflow full before-image CAS conflict");
  if (temporary) fs.renameSync(temporary, manifestPath);
  else syncPath(manifestPath, false);
  syncParents(manifestPath, bundle.projectRoot);
  if (!matchesStudioWorkflowSaveImage(bundle, "after")) throw new Error("Workflow complete after-image verification failed");
  writeJournal(bundle, "committed");
}
