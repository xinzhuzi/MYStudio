import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  buildAttributionContextFromState,
  chapterKeyOfDomainItem,
  mergeStudioWorkflowShards,
  parseStudioWorkflowShardManifest,
} from "../../lib/storage/studio-workflow-shards";
import { novelChapterMirrorRelativePath, parseNovelChapterMirror } from "../../lib/studio/novel";
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowReadResponse } from "../../types/studio-workflow-window";
import type { ProjectLocationRegistry } from "./project-locations";
import {
  assertStudioWorkflowWindowSnapshotCurrent,
  captureStudioWorkflowWindowSnapshot,
  type StudioWorkflowSnapshotObserver,
} from "./studio-workflow-store-snapshot";

interface StrictFile {
  raw: string;
  identity: string;
}

type Locations = ProjectLocationRegistry;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function safeId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value !== "." && value !== ".." &&
    !value.includes("/") && !value.includes("\\") && !value.includes("\0");
}

function validateRequest(value: unknown): asserts value is StudioWorkflowWindowReadRequest {
  if (!record(value) || Object.keys(value).some((key) => !["projectId", "readId", "chapterId"].includes(key)) ||
      !Object.hasOwn(value, "projectId") || !safeId(value.projectId) || !Object.hasOwn(value, "readId") ||
      typeof value.readId !== "string" || !value.readId || value.readId.length > 200 || value.readId.includes("\0") ||
      (value.chapterId !== undefined && !safeId(value.chapterId))) {
    throw new Error("Invalid studio-workflow window request or chapter");
  }
}

function identity(stat: fs.Stats): string {
  return `${stat.dev}:${stat.ino}`;
}

function unchanged(left: fs.Stats, right: fs.Stats): boolean {
  return identity(left) === identity(right) && left.size === right.size &&
    left.mtimeMs === right.mtimeMs && left.ctimeMs === right.ctimeMs;
}

/** The type code `fs.statfsSync` reports for a directory. */
export type StudioWorkflowFilesystemType = (directory: string) => number;

/**
 * Directory listings remembered across the path probes of one synchronous section. Its owner creates
 * it for that section alone, passes it to each probe and drops it; nothing here outlives it. Every
 * probe still lstats every ancestor, and resolves the whole path once, at its end. Only the parent
 * listing is reused, and only on the measured filesystem, for a parent that has been quiet, and only
 * while it answers with the identity it had when its listing was remembered. A probe given none
 * lists its parents afresh every time.
 */
export interface StudioWorkflowDirectoryListings {
  /** Reads a directory's filesystem type code. Production reads the real one; tests substitute others. */
  readonly filesystemType: StudioWorkflowFilesystemType;
  /** Remembered listings, each under the identity its directory had when it was listed. */
  readonly names: Map<string, ReadonlySet<string>>;
}

export function createStudioWorkflowDirectoryListings(
  filesystemType: StudioWorkflowFilesystemType = statfsFileType,
): StudioWorkflowDirectoryListings {
  return { filesystemType, names: new Map() };
}

/**
 * `fs.statfsSync(path).type` of APFS. Measured on 2026-12-06 on this Mac's system disk: `/`,
 * `/System/Volumes/Data` and the store's own directory `/Users/zhengbingjin/Project/IP/MA/store/studio-workflow/chapters`
 * each answered 26 to `node -e 'console.log(require("node:fs").statfsSync(process.argv[1]).type)' <path>`,
 * with `mount` showing them on /dev/disk3s1s1 and /dev/disk3s5 (apfs). The exFAT volume mounted beside
 * them answers 24. APFS is the only filesystem on which it was measured that adding or removing an entry
 * moves a directory's mtime and ctime every time, so it is the only one on which a listing is reused.
 * Anywhere else — external and network volumes, Windows — every probe lists afresh, as before.
 */
const MEASURED_FILESYSTEM_TYPE = 26;

function statfsFileType(directory: string): number {
  return fs.statfsSync(directory).type;
}

/**
 * A listing is remembered only for a directory that has been quiet this long. Adding, removing or
 * renaming an entry moves its directory's mtime and ctime, but on a filesystem with coarse timestamps
 * two changes inside one tick leave them as they were. A directory changed that recently cannot be
 * trusted to move them again, so it is listed afresh until it has been quiet this long. Measured
 * against the wall clock: a clock that disagrees only falls back to listing afresh.
 */
const DIRECTORY_QUIET_MS = 5_000;

/** The fields `unchanged` trusts for a file, for a directory. */
function directoryKey(stat: fs.Stats): string {
  return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
}

/**
 * Which directories a section has found to be on the measured filesystem, each under the identity it
 * answered with. A directory cannot move to another filesystem while it is the same directory, so a
 * section asks once; the answer lives no longer than the section. Another type, and a type that cannot
 * be had, are not remembered: those are asked again every time, and every such answer lists afresh.
 */
const measuredFilesystems = new WeakMap<StudioWorkflowDirectoryListings, Map<string, number>>();

/** Whether a directory is on the measured filesystem. Another code, none at all or a read that fails is not. */
function onMeasuredFilesystem(listings: StudioWorkflowDirectoryListings, directory: string, stated: fs.Stats): boolean {
  const key = identity(stated);
  if (measuredFilesystems.get(listings)?.has(key)) return true;
  let type: number;
  try {
    type = listings.filesystemType(directory);
  } catch {
    return false;
  }
  if (type !== MEASURED_FILESYSTEM_TYPE) return false;
  let measured = measuredFilesystems.get(listings);
  if (!measured) { measured = new Map(); measuredFilesystems.set(listings, measured); }
  measured.set(key, type);
  return true;
}

/** `segment` must be an entry of `current` under exactly that spelling. */
function listed(current: string, segment: string, listings?: StudioWorkflowDirectoryListings): boolean {
  if (!listings) return fs.readdirSync(current).includes(segment);
  // Stated now, at the moment the listing would have been read, and before reading it: a listing taken
  // before its identity would outlive a change made in between.
  const parent = fs.lstatSync(current);
  const now = Date.now();
  // Every way of not being certain lands on the unchanged check: another filesystem, a type code that
  // cannot be had or read, a directory changed too recently, an identity that moved.
  if (!onMeasuredFilesystem(listings, current, parent) || now - parent.mtimeMs < DIRECTORY_QUIET_MS ||
      now - parent.ctimeMs < DIRECTORY_QUIET_MS) {
    return fs.readdirSync(current).includes(segment);
  }
  const key = directoryKey(parent);
  let names = listings.names.get(key);
  if (!names) {
    names = new Set(fs.readdirSync(current));
    listings.names.set(key, names);
  }
  return names.has(segment);
}

/** Exact segments, regular parents and ENOENT only. Never resolves an alias for use. */
function probe(filePath: string, listings?: StudioWorkflowDirectoryListings): fs.Stats | null {
  if (!path.isAbsolute(filePath) || path.resolve(filePath) !== filePath) {
    throw new Error("Read requires a canonical absolute path");
  }
  const root = path.parse(filePath).root;
  const segments = filePath.slice(root.length).split(path.sep).filter(Boolean);
  // Resolving a path resolves every segment of it, and a path with an alias anywhere — a symbolic link, or
  // another spelling of a name on disk — does not resolve to itself. So one resolution of the whole path
  // judges what resolving it at each level judged, without resolving the ancestors over again per level.
  // It is taken at the end for a path that exists, and for the part that exists before answering absent.
  const withoutAlias = (resolved: string): void => {
    if (fs.realpathSync(resolved) !== resolved) throw new Error("Read requires canonical path segments, without alias");
  };
  let current = root;
  let last = fs.lstatSync(root);
  for (const [index, segment] of segments.entries()) {
    if (!last.isDirectory() || last.isSymbolicLink()) throw new Error("Read path requires regular directory parents");
    const next = path.join(current, segment);
    try {
      last = fs.lstatSync(next);
    } catch (error) {
      if (record(error) && error.code === "ENOENT") { withoutAlias(current); return null; }
      throw error;
    }
    if (!listed(current, segment, listings) || last.isSymbolicLink()) {
      throw new Error("Read requires canonical path segments, without alias");
    }
    // An alias is reported before a parent that is not a directory, as it was when each level was resolved in turn.
    if (index < segments.length - 1 && !last.isDirectory()) { withoutAlias(next); throw new Error("Read path requires regular directory parents"); }
    current = next;
  }
  withoutAlias(current);
  return last;
}

function readFile(filePath: string): StrictFile | null {
  const before = probe(filePath);
  if (!before) return null;
  if (!before.isFile()) throw new Error("Read requires a regular file");
  const descriptor = fs.openSync(filePath, fs.constants.O_RDONLY |
    (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  let bytes: Buffer;
  try {
    const opened = fs.fstatSync(descriptor);
    if (!opened.isFile() || !unchanged(before, opened)) throw new Error("Read file changed before capture");
    bytes = fs.readFileSync(descriptor);
    const after = probe(filePath);
    if (!after || !unchanged(opened, fs.fstatSync(descriptor)) || !unchanged(opened, after)) {
      throw new Error("Read file changed during capture");
    }
  } finally {
    fs.closeSync(descriptor);
  }
  const raw = bytes.toString("utf8");
  if (!Buffer.from(raw, "utf8").equals(bytes)) throw new Error("Read requires strict UTF-8");
  return { raw, identity: identity(before) };
}

/** Identity of a default-location project whose root does not exist yet: readable as absent, never a physical root. */
export const ABSENT_STUDIO_WORKFLOW_PROJECT = "absent";

function admitProject(projectId: string, allLocations: Locations) {
  const locations = allLocations();
  if (!record(locations)) throw new Error("Project must have its own registered physical root");
  let root: string;
  if (Object.hasOwn(locations, projectId)) {
    if (typeof locations[projectId] !== "string") throw new Error("Project must have its own registered physical root");
    root = locations[projectId];
  } else {
    // Not listed by the external-location table. The composition root's locator decides
    // whether this id is a default-location project (<projects data root>/_p/<projectId>):
    // a present directory is its own physical root and takes the same strict checks below;
    // an absent one owns nothing on disk yet and is only readable as absent (ENOENT).
    const location = allLocations.defaultProjectLocation?.(projectId);
    if (!location) throw new Error("Project must have its own registered physical root");
    if (location.kind === "absent") return { root: location.root, identity: ABSENT_STUDIO_WORKFLOW_PROJECT };
    root = location.root;
  }
  const stat = probe(root);
  if (!stat?.isDirectory()) throw new Error("Registered project requires a regular canonical directory");
  for (const [otherId, otherRoot] of Object.entries(locations)) {
    if (otherId === projectId) continue;
    if (typeof otherRoot !== "string" || !path.isAbsolute(otherRoot)) throw new Error("Invalid project registration");
    try {
      if (identity(fs.statSync(otherRoot)) === identity(stat)) throw new Error("Duplicate physical project registration alias");
    } catch (error) {
      if (record(error) && error.code === "ENOENT") continue;
      throw error;
    }
  }
  return { root, identity: identity(stat) };
}

function layoutAt(root: string) {
  const store = path.join(root, "store");
  const storeStat = probe(store);
  if (storeStat && !storeStat.isDirectory()) throw new Error("Store layout requires regular directory");
  const candidates = [root, store].map((base) => {
    const shardDirectory = path.join(base, "studio-workflow");
    const legacyPath = path.join(base, "studio-workflow-store.json");
    const shardStat = probe(shardDirectory);
    const legacyStat = probe(legacyPath);
    if (shardStat && !shardStat.isDirectory()) throw new Error("Shard layout requires regular directory");
    if (legacyStat && !legacyStat.isFile()) throw new Error("Legacy layout requires regular file");
    if (shardStat && legacyStat) throw new Error("Conflicting shard and legacy layouts");
    if (shardStat && !probe(path.join(shardDirectory, "manifest.json"))) {
      throw new Error("Orphan studio-workflow layout without manifest");
    }
    return { shardDirectory, legacyPath, shard: shardStat ? identity(shardStat) : null, legacy: legacyStat ? identity(legacyStat) : null };
  });
  if ((candidates[0].shard || candidates[0].legacy) && (storeStat || candidates[1].shard || candidates[1].legacy)) {
    throw new Error("Conflicting root and modern store layouts");
  }
  const active = candidates.find((entry) => entry.shard || entry.legacy);
  return { active, signature: JSON.stringify([storeStat ? identity(storeStat) : null, candidates]) };
}

function envelope(raw: string) {
  const parsed: unknown = JSON.parse(raw);
  if (!record(parsed) || !Object.hasOwn(parsed, "state") || !record(parsed.state) ||
      !Object.hasOwn(parsed, "version") || !Number.isSafeInteger(parsed.version) || (parsed.version as number) < 0) {
    throw new Error("Invalid studio-workflow legacy envelope or version");
  }
  return { state: parsed.state, version: parsed.version as number };
}

// Keep the existing hydration order: finite index, first id digits, then stable tail.
function chapterOrder(chapter: Record<string, unknown>): number {
  if (typeof chapter.index === "number" && Number.isFinite(chapter.index)) return chapter.index;
  const fromId = typeof chapter.id === "string" ? Number.parseInt(chapter.id.match(/(\d+)/)?.[1] ?? "", 10) : NaN;
  return Number.isFinite(fromId) ? fromId : Number.POSITIVE_INFINITY;
}

function chapterRecords(value: unknown): Record<string, unknown>[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Invalid novel chapter index");
  const seen = new Set<string>();
  return value.map((chapter) => {
    if (!record(chapter) || !Object.hasOwn(chapter, "id") || !safeId(chapter.id) || seen.has(chapter.id)) {
      throw new Error("Invalid or duplicate novel chapter index");
    }
    seen.add(chapter.id);
    return chapter;
  }).sort((left, right) => chapterOrder(left) - chapterOrder(right));
}

function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/** 章目标的推导:章列表按章序排好;激活章取请求的、清单登记的、否则索引首章;再定上一章。 */
function chapterTarget(request: StudioWorkflowWindowReadRequest, index: unknown, storedActive: unknown) {
  const chapters = chapterRecords(index);
  const activeChapterId = request.chapterId ?? (typeof storedActive === "string" && storedActive ? storedActive : chapters[0]?.id as string | undefined) ?? null;
  const chapter = chapters.find((entry) => entry.id === activeChapterId);
  if (activeChapterId !== null && !chapter) throw new Error("Requested active chapter is not registered");
  const position = chapter ? chapters.indexOf(chapter) : -1;
  return { chapters, activeChapterId, chapter, position, previousId: position > 0 ? chapters[position - 1].id : null };
}

/** 与窗口状态同一张筛选式:项目级的片,或 chapters/<激活章>/ 下的片。 */
function inWindowScope(name: string, activeChapterId: string | null | undefined): boolean {
  return !name.startsWith("chapters/") || name.split("/")[1] === activeChapterId;
}

/**
 * 只在 captureStudioWorkflowWindow 里活一回:第一份采样边读边交,这里决定留什么。不抛、不改控制流——
 * 主路上要用的值由主路自己从同一份清单再算一遍;这里只管留下「窗口范围的片的全文」与「上一章的工作条目」。
 */
function createWindowRetention(request: StudioWorkflowWindowReadRequest) {
  const kept: string[] = [];
  let keepAll = false;
  let target: ReturnType<typeof chapterTarget> | null = null;
  let workIsArray = false;
  let previousWork: unknown[] = [];
  const observer: StudioWorkflowSnapshotObserver = {
    begin(manifest) {
      try {
        // 旧的全量分片布局(清单不带章索引):走原路,全部片的全文都留。
        if (manifest.chapterIndex === undefined) { keepAll = true; return; }
        target = chapterTarget(request, manifest.chapterIndex, manifest.activeChapterId);
      } catch { target = null; }
    },
    shard(file, state) {
      try {
        if (keepAll || inWindowScope(file.name, target?.activeChapterId)) kept.push(file.raw);
        if (keepAll || !Object.hasOwn(state, "agentWorkData")) return;
        // 与 mergeStudioWorkflowShards 对同一个键的折叠等价(两边都是数组就接,否则后者覆盖),而过滤对连接是分配的:这里边走边筛。
        const value = state.agentWorkData;
        const previousId = target?.previousId ?? null;
        const matches = Array.isArray(value) ? value.filter((item) => previousId !== null && record(item) && item.episodeId === previousId) : [];
        if (workIsArray && Array.isArray(value)) { for (const item of matches) previousWork.push(item); }
        else { workIsArray = Array.isArray(value); previousWork = matches; }
      } catch { /* 采集器不许影响采样 */ }
    },
  };
  return { observer, kept, previousWork: () => (workIsArray ? previousWork : []) };
}

/** Complete registered-byte sampling, never a save capability or durable receipt. */
export function captureStudioWorkflowWindow(
  request: StudioWorkflowWindowReadRequest,
  allLocations: Locations,
) {
  validateRequest(request);
  const project = admitProject(request.projectId, allLocations);
  const layout = layoutAt(project.root);
  const active = layout.active;
  // 每片读完即放:采样里只留名、sha256、字节数;窗口要用的片的全文由 retention 边读边留。
  const retention = createWindowRetention(request);
  const snapshot = active?.shard ? captureStudioWorkflowWindowSnapshot(active.shardDirectory, retention.observer) : null;
  // Each identity pass remembers directory listings for its own duration alone, so that registering
  // every shard does not list the same large directory once per shard. Each registered file is still
  // probed for exact segments, regular parents and no alias, every ancestor lstat'ed afresh; a parent
  // is listed afresh unless it is on the measured filesystem and answers with the identity it had when
  // its listing was remembered. The recheck after the recompare remembers nothing of the first pass.
  const sampledListings = createStudioWorkflowDirectoryListings();
  const registeredIdentities = snapshot
    ? [snapshot.manifest, ...snapshot.shards].map((file) => {
      const stat = probe(path.join(snapshot.shardDirectory, file.name), sampledListings);
      if (!stat?.isFile()) throw new Error("Registered shard changed during capture");
      return identity(stat);
    })
    : [];
  const legacy = active?.legacy ? readFile(active.legacyPath) : null;
  if (active?.legacy && !legacy) throw new Error("Legacy file changed during capture");
  const manifest = snapshot ? parseStudioWorkflowShardManifest(snapshot.manifest.raw) : null;
  if (snapshot && !manifest) throw new Error("Invalid sampled manifest");
  // 清单带章索引(manifest 非空当且仅当 snapshot 非空):窗口状态只合并「项目级 + 本章」的片,全库不合并;
  // 没有章索引的旧分片布局、旧单文件、空项目走原路。
  const windowed = manifest?.chapterIndex !== undefined;
  const complete: { state: Record<string, unknown>; version: number } | null = windowed ? null
    : snapshot ? mergeStudioWorkflowShards(retention.kept)
    : legacy ? envelope(legacy.raw) : { state: {}, version: 0 };
  const base = complete ?? { state: {}, version: 0 };
  const { chapters, activeChapterId, chapter, previousId } = chapterTarget(request,
    manifest?.chapterIndex ?? base.state.novelChapters, manifest ? manifest.activeChapterId : base.state.activeChapterId);
  const previousAgentWorkData = windowed ? retention.previousWork()
    : Array.isArray(base.state.agentWorkData) ? base.state.agentWorkData.filter((item) => previousId !== null && record(item) && item.episodeId === previousId) : [];
  let windowState: Record<string, unknown>;
  if (windowed) windowState = mergeStudioWorkflowShards(retention.kept).state;
  else {
    const context = buildAttributionContextFromState(base.state);
    windowState = Object.fromEntries(Object.entries(base.state).map(([key, value]) => [key, Array.isArray(value)
      ? value.filter((item) => {
        const owner = chapterKeyOfDomainItem(key, item, context);
        return owner === null || owner === activeChapterId;
      }) : value]));
  }
  const fullChapters = chapterRecords(windowState.novelChapters);
  const novelChapters = chapters.map((entry) => {
    if (entry.id === activeChapterId) return fullChapters.find((full) => full.id === activeChapterId) ?? entry;
    // Do not expose other chapter bodies from a legacy/non-windowed store.
    return Object.fromEntries(Object.entries(entry).filter(([key]) => key !== "sourceText"));
  });
  let canonical: StudioWorkflowWindowReadResponse["canonical"] = null;
  let canonicalFile: StrictFile | null = null;
  if (chapter) {
    if (!Number.isSafeInteger(chapter.index) || (chapter.index as number) < 1) throw new Error("Canonical chapter requires a sampled positive index");
    const relativePath = novelChapterMirrorRelativePath(chapter.index as number);
    canonicalFile = readFile(path.join(project.root, relativePath));
    if (canonicalFile) {
      const parsed = parseNovelChapterMirror(canonicalFile.raw);
      if (!parsed?.title) throw new Error("Invalid canonical chapter Markdown");
    }
    canonical = { chapterId: activeChapterId as string, relativePath, raw: canonicalFile?.raw ?? null };
  }
  if (snapshot) {
    assertStudioWorkflowWindowSnapshotCurrent(snapshot);
    const recheckedListings = createStudioWorkflowDirectoryListings();
    [snapshot.manifest, ...snapshot.shards].forEach((file, index) => {
      const current = probe(path.join(snapshot.shardDirectory, file.name), recheckedListings);
      if (!current?.isFile() || identity(current) !== registeredIdentities[index]) throw new Error("Registered file identity changed");
    });
  }
  if (legacy && JSON.stringify(readFile(active!.legacyPath)) !== JSON.stringify(legacy)) throw new Error("Legacy baseline changed");
  if (canonical && JSON.stringify(readFile(path.join(project.root, canonical.relativePath))) !== JSON.stringify(canonicalFile)) {
    throw new Error("Canonical file changed since capture");
  }
  const currentProject = admitProject(request.projectId, allLocations);
  if (JSON.stringify(currentProject) !== JSON.stringify(project) || layoutAt(project.root).signature !== layout.signature) {
    throw new Error("Project registration or workflow layout changed during capture");
  }
  const kind = snapshot ? "project-shards" : legacy ? "project-legacy" : "empty";
  const value = active ? JSON.stringify({ state: { ...windowState, novelChapters, activeChapterId }, version: snapshot ? snapshot.version : base.version }) : null;
  // 指纹对各登记片的名、字节数、sha256 再哈希,不再把全部片的全文拼成一个大串;旧单文件手里只有已验过严格 UTF-8 的文本,字节数与 sha256 从它算。
  const fingerprint = crypto.createHash("sha256").update(JSON.stringify([
    project, kind, snapshot ? [snapshot.manifest, ...snapshot.shards].map((file) => [file.name, file.byteLength, file.sha256])
      : legacy ? [Buffer.byteLength(legacy.raw, "utf8"), crypto.createHash("sha256").update(legacy.raw, "utf8").digest("hex")] : null,
    canonical,
  ])).digest("hex");
  const response: StudioWorkflowWindowReadResponse = freeze({ projectId: request.projectId, readId: request.readId, kind, value, activeChapterId, previousAgentWorkData, canonical, fingerprint });
  return freeze({ response, project, layout, snapshot, registeredIdentities, canonicalFile });
}

/** Preserve the original synchronous, pure-reader interface for older callers. */
export function readStudioWorkflowWindow(
  request: StudioWorkflowWindowReadRequest,
  allLocations: Locations,
): StudioWorkflowWindowReadResponse {
  return captureStudioWorkflowWindow(request, allLocations).response;
}

export { admitProject as admitStudioWorkflowReadProject, probe as probeStudioWorkflowReadPath, layoutAt as captureStudioWorkflowReadLayout };
export type StudioWorkflowWindowCapture = ReturnType<typeof captureStudioWorkflowWindow>;
