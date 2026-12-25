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
  sampleStudioWorkflowStoreSteps,
  type StudioWorkflowSnapshotObserver,
  type StudioWorkflowWindowSnapshot,
} from "./studio-workflow-store-snapshot";
import { closeStudioWorkflowSectionSteps, createStudioWorkflowDirectoryListings, probeStudioWorkflowReadPath as probe, probeStudioWorkflowSectionPath } from "./studio-workflow-path-probe";
import { drainStudioWorkflowSteps, drainStudioWorkflowStepsCooperative, type StudioWorkflowCooperative } from "./studio-workflow-cooperative";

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

// 读数一律是 64 位精确读的(`fs.BigIntStats`,见 studio-workflow-path-probe 开头):身份不丢精度,时刻比纳秒。
function identity(stat: fs.BigIntStats): string {
  return `${stat.dev}:${stat.ino}`;
}

function unchanged(left: fs.BigIntStats, right: fs.BigIntStats): boolean {
  return identity(left) === identity(right) && left.size === right.size &&
    left.mtimeNs === right.mtimeNs && left.ctimeNs === right.ctimeNs;
}

function readFile(filePath: string): StrictFile | null {
  const before = probe(filePath);
  if (!before) return null;
  if (!before.isFile()) throw new Error("Read requires a regular file");
  const descriptor = fs.openSync(filePath, fs.constants.O_RDONLY |
    (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  let bytes: Buffer;
  try {
    const opened = fs.fstatSync(descriptor, { bigint: true });
    if (!opened.isFile() || !unchanged(before, opened)) throw new Error("Read file changed before capture");
    bytes = fs.readFileSync(descriptor);
    const after = probe(filePath);
    if (!after || !unchanged(opened, fs.fstatSync(descriptor, { bigint: true })) || !unchanged(opened, after)) {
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
      if (identity(fs.statSync(otherRoot, { bigint: true })) === identity(stat)) throw new Error("Duplicate physical project registration alias");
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

/** Complete registered-byte sampling, never a save capability or durable receipt. 步骤版在每个登记片/目录边界让出（1214）。 */
export function* captureStudioWorkflowWindowSteps(
  request: StudioWorkflowWindowReadRequest,
  allLocations: Locations,
) {
  validateRequest(request);
  const project = admitProject(request.projectId, allLocations);
  const layout = layoutAt(project.root);
  const active = layout.active;
  // 采样器、两次身份登记共用一段(1213 B)。段里每个目录头一回用到时把整条路径探一遍(采样器:读这个目录第一片之前解析一次;
  // 身份登记:逐级 lstat、查父目录列表、整条路径解析一次)并记下它;之后探这个目录下的片,目录还是记下的样子并且安静
  // (5 秒内没动过目录项),就只 lstat 目录与片自己。目录不安静,或不在实测文件系统(macOS 的 APFS、Windows 的 NTFS)上,每探照旧走原路。
  // 段尾(第二次登记之后)把记下的目录各核一遍:还得是同一个目录,路径上没有别名、拼写精确。
  // 每一片自己每次登记都重新 lstat:存在、是普通文件、不是链接、名字是精确拼写。
  const section = createStudioWorkflowDirectoryListings();
  // 每片读完即放:采样里只留名、sha256、字节数;窗口要用的片的全文由 retention 边读边留。
  const retention = createWindowRetention(request);
  const snapshot: StudioWorkflowWindowSnapshot | null = active?.shard
    ? (yield* sampleStudioWorkflowStoreSteps(active.shardDirectory, { keep: "digest", observe: retention.observer, listings: section })) as StudioWorkflowWindowSnapshot
    : null;
  const registeredIdentities: string[] = [];
  if (snapshot) {
    for (const file of [snapshot.manifest, ...snapshot.shards]) {
      const stat = probeStudioWorkflowSectionPath(path.join(snapshot.shardDirectory, file.name), section);
      if (!stat?.isFile()) throw new Error("Registered shard changed during capture");
      registeredIdentities.push(identity(stat));
      yield;
    }
  }
  const legacy = active?.legacy ? readFile(active.legacyPath) : null;
  if (active?.legacy && !legacy) throw new Error("Legacy file changed during capture");
  yield;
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
  yield;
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
  yield;
  if (snapshot) {
    // 采样器读完之后不再整库重采(1214 C):首读加复核读已经确立「全部登记片在同一个时刻是这批字节」,重采只是把这个时刻
    // 再往后确认一次。采样前后的两次身份登记照旧,这里是第二次:每一片重新 lstat,还得是登记时那一个。
    for (const [index, file] of [snapshot.manifest, ...snapshot.shards].entries()) {
      const current = probeStudioWorkflowSectionPath(path.join(snapshot.shardDirectory, file.name), section);
      if (!current?.isFile() || identity(current) !== registeredIdentities[index]) throw new Error("Registered file identity changed");
      yield;
    }
    yield* closeStudioWorkflowSectionSteps(section);
  }
  if (legacy && JSON.stringify(readFile(active!.legacyPath)) !== JSON.stringify(legacy)) throw new Error("Legacy baseline changed");
  if (canonical && JSON.stringify(readFile(path.join(project.root, canonical.relativePath))) !== JSON.stringify(canonicalFile)) {
    throw new Error("Canonical file changed since capture");
  }
  const currentProject = admitProject(request.projectId, allLocations);
  if (JSON.stringify(currentProject) !== JSON.stringify(project) || layoutAt(project.root).signature !== layout.signature) {
    throw new Error("Project registration or workflow layout changed during capture");
  }
  yield;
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

/** 同步导出：一次跑完，既有调用方与测试行为不变。 */
export function captureStudioWorkflowWindow(
  request: StudioWorkflowWindowReadRequest,
  allLocations: Locations,
) {
  return drainStudioWorkflowSteps(captureStudioWorkflowWindowSteps(request, allLocations));
}

/** 保存链/读入口用的协作版本：同一份步骤体，按预算让出（1214）。 */
export function captureStudioWorkflowWindowCooperative(
  request: StudioWorkflowWindowReadRequest,
  allLocations: Locations,
  coop: StudioWorkflowCooperative,
): Promise<StudioWorkflowWindowCapture> {
  return drainStudioWorkflowStepsCooperative(captureStudioWorkflowWindowSteps(request, allLocations), coop) as Promise<StudioWorkflowWindowCapture>;
}

/** Preserve the original synchronous, pure-reader interface for older callers. */
export function readStudioWorkflowWindow(
  request: StudioWorkflowWindowReadRequest,
  allLocations: Locations,
): StudioWorkflowWindowReadResponse {
  return captureStudioWorkflowWindow(request, allLocations).response;
}

export { admitProject as admitStudioWorkflowReadProject, layoutAt as captureStudioWorkflowReadLayout };
// 探路径与目录列表那一套 1213 挪进了 studio-workflow-path-probe;这里用原名转出,使用方不动。
export { createStudioWorkflowDirectoryListings, probeStudioWorkflowReadPath } from "./studio-workflow-path-probe";
export type { StudioWorkflowDirectoryListings, StudioWorkflowFilesystemType } from "./studio-workflow-path-probe";
export type StudioWorkflowWindowCapture = ReturnType<typeof captureStudioWorkflowWindow>;
