import fs from "node:fs";
import path from "node:path";
import { probeStudioWorkflowReadPath } from "./studio-workflow-read-window";
import { parseGenerationJson } from "./studio-workflow-generation-plan";

export interface GenerationAsset {
  readonly assetId: string;
  readonly name: string;
  readonly kind: "character" | "scene" | "prop";
  readonly viewpointIds: readonly string[];
}
interface CatalogFile { readonly path: string; readonly raw: string; readonly identity: string }
export interface GenerationCatalog {
  readonly root: string;
  readonly projectId: string;
  readonly rootIdentity: string;
  readonly files: readonly CatalogFile[];
  readonly assets: readonly GenerationAsset[];
}
const identity = (stat: fs.BigIntStats) => `${stat.dev}:${stat.ino}`;
function object(value: unknown, at: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${at}: expected object`);
  return value as Record<string, unknown>;
}
function text(value: unknown, at: string): string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) throw new Error(`${at}: expected nonblank text`);
  return value;
}
function read(file: string): CatalogFile {
  const before = probeStudioWorkflowReadPath(file);
  if (!before?.isFile() || before.nlink !== 1n) throw new Error(`${file}: generation catalog requires an unaliased regular file`);
  const descriptor = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  const unchanged = (stat: fs.BigIntStats | null) => stat?.isFile() && stat.nlink === 1n && identity(stat) === identity(before) &&
    stat.size === before.size && stat.mtimeNs === before.mtimeNs && stat.ctimeNs === before.ctimeNs;
  try {
    if (!unchanged(fs.fstatSync(descriptor, { bigint: true }))) throw new Error(`${file}: catalog changed before read`);
    const bytes = fs.readFileSync(descriptor);
    const raw = bytes.toString("utf8");
    if (!Buffer.from(raw, "utf8").equals(bytes) || !unchanged(fs.fstatSync(descriptor, { bigint: true })) || !unchanged(probeStudioWorkflowReadPath(file))) {
      throw new Error(`${file}: catalog changed or invalid UTF-8`);
    }
    return Object.freeze({ path: file, raw, identity: identity(before) });
  } finally { fs.closeSync(descriptor); }
}
/** Main-private project-scoped entity projection. No Store, shared library or asset DB access. */
export function captureGenerationCatalog(root: string, projectId: string): GenerationCatalog {
  const rootStat = probeStudioWorkflowReadPath(root);
  if (!rootStat?.isDirectory()) throw new Error("Generation catalog requires a canonical project root");
  const specifications = [
    { file: "characters.json", domain: "characters", kind: "character" },
    { file: "scenes.json", domain: "scenes", kind: "scene" },
    { file: "props.json", domain: "items", kind: "prop" },
  ] as const;
  const files: CatalogFile[] = [];
  const assets: GenerationAsset[] = [];
  const ids = new Set<string>();
  for (const specification of specifications) {
    const file = read(path.join(root, "store", specification.file));
    files.push(file);
    const at = `catalog.${specification.file}`;
    const envelope = object(parseGenerationJson(file.raw, at).value, at);
    if (!Number.isSafeInteger(envelope.version) || (envelope.version as number) < 0) throw new Error(`${at}.version: invalid version`);
    const state = object(envelope.state, `${at}.state`);
    const rows = state[specification.domain];
    if (!Array.isArray(rows)) throw new Error(`${at}.state.${specification.domain}: expected array`);
    const fileIds = new Set<string>();
    rows.forEach((value, index) => {
      const rowPath = `${at}.state.${specification.domain}[${index}]`;
      const row = object(value, rowPath);
      const id = text(row.id, `${rowPath}.id`);
      const name = text(row.name, `${rowPath}.name`);
      if (fileIds.has(id)) throw new Error(`${rowPath}.id: duplicate entity identity`);
      fileIds.add(id);
      if (Object.hasOwn(row, "projectId") && row.projectId !== undefined && typeof row.projectId !== "string") throw new Error(`${rowPath}.projectId: invalid owner`);
      if (!Object.hasOwn(row, "projectId") || row.projectId !== projectId) return;
      if (ids.has(id)) throw new Error(`${rowPath}.id: ambiguous entity identity across libraries`);
      ids.add(id);
      const viewpoints: string[] = [];
      if (specification.kind === "scene" && Object.hasOwn(row, "viewpoints")) {
        if (!Array.isArray(row.viewpoints)) throw new Error(`${rowPath}.viewpoints: expected explicit array`);
        row.viewpoints.forEach((view, viewIndex) => {
          const viewPath = `${rowPath}.viewpoints[${viewIndex}]`;
          const viewId = text(object(view, viewPath).id, `${viewPath}.id`);
          if (viewpoints.includes(viewId)) throw new Error(`${viewPath}.id: duplicate viewpoint`);
          viewpoints.push(viewId);
        });
      }
      assets.push(Object.freeze({ assetId: id, name, kind: specification.kind, viewpointIds: Object.freeze(viewpoints) }));
    });
  }
  const captured = Object.freeze({ root, projectId, rootIdentity: identity(rootStat), files: Object.freeze(files), assets: Object.freeze(assets) });
  assertGenerationCatalogCurrent(captured);
  return captured;
}
export function assertGenerationCatalogCurrent(catalog: GenerationCatalog): void {
  const stat = probeStudioWorkflowReadPath(catalog.root);
  if (!stat?.isDirectory() || identity(stat) !== catalog.rootIdentity) throw new Error("Generation catalog project root changed");
  for (const previous of catalog.files) {
    const current = read(previous.path);
    if (current.identity !== previous.identity || current.raw !== previous.raw) throw new Error(`${previous.path}: generation catalog source changed`);
  }
}

/** Reject raw collisions before journal preparation and again inside file locks. */
export function assertGenerationShardBytes(directory: string, files: readonly { name: string; content: string }[]): void {
  for (const file of files) {
    const target = path.join(directory, file.name);
    if (!probeStudioWorkflowReadPath(target)) continue;
    if (read(target).raw !== file.content) throw new Error(`${file.name}: immutable generation shard raw-byte collision`);
  }
}
