import crypto from "node:crypto";
import { assertStudioWorkflowJournalSettled } from "./studio-workflow-save-journal";
import { admitStudioWorkflowRawReadProject, assertStudioWorkflowRawWriteAllowed, createStudioWorkflowProjectGate, isStudioWorkflowProjectProtected, resolveStudioWorkflowProjectPath, type StudioWorkflowAdmittedProject } from "./studio-workflow-project-gate";
import { captureStudioWorkflowSnapshot } from "./studio-workflow-store-snapshot";
import { captureStudioWorkflowReadLayout, probeStudioWorkflowReadPath } from "./studio-workflow-read-window";
import fs from "node:fs";
import path from "node:path";
// 权威模板原样进包（vite raw 内联）；CLI（vite-node）与主进程（rollup）均支持
import readmeTemplate from "../../assets/docs/studio-workflow/README.md?raw";
import projectReadmeTemplate from "../../assets/docs/project/README.md?raw";
import backupsReadmeTemplate from "../../assets/docs/backups/README.md?raw";
import {
  isSafeShardFileName,
  STUDIO_WORKFLOW_SHARD_DIR,
  mergeStudioWorkflowShards,
  parseStudioWorkflowShardManifest,
  planStudioWorkflowShards,
} from "../../lib/storage/studio-workflow-shards";
import { resolveDataFilePath, resolveProjectRootPath } from "./storage-paths";
import { ensureProjectStoreLayout, storeLayoutBase } from "./project-store-layout";
import { reuseImmutableStudioWorkflowShard } from "./studio-workflow-immutable-shards";

/**
 * studio-workflow store 的分片感知读写器（纯 fs，无 electron 依赖——主进程与
 * apps/build 的 vite-node CLI 共用；渲染进程走 fileStorage IPC 的
 * createStudioWorkflowShardedStorage，两者读写同一 `studio-workflow/` 布局）。
 *
 * 读取优先级：分片 manifest → 项目级旧单文件（含 .bak-sharded-* 前置代）→ null。
 * 写入 = 纯 CLI 写回路径（update-storyboards-voice / regenerate-scoped-storyboard-tts
 * 等离线脚本），与渲染进程写回协议一致：先写全部分片 → manifest 最后换新 →
 * 旧单文件改名保留 → 清孤儿（只挪不删：旧代分片挪进 backups/store/shard-trash/<时间戳>/）。
 * CLI 运行时应用不应同时写该 store（脚本自带 CAS 拒写）。
 */

const STUDIO_WORKFLOW_STORE_FILE = "studio-workflow-store.json";

export interface StudioWorkflowStoreEnvelope {
  /** 规范化信封串 `{"state":{...},"version":N}`（分片模式为合并重建串） */
  raw: string;
  state: Record<string, unknown>;
  version: number;
  source: "sharded" | "legacy";
}

function shardDirFor(projectRoot: string): string {
  // store 布局 v1：已迁移项目分片目录在 <root>/store/studio-workflow（08-18-project-store-layout）
  return path.join(storeLayoutBase(projectRoot), STUDIO_WORKFLOW_SHARD_DIR);
}

function legacyStorePathFor(projectRoot: string): string {
  // Keep the legacy fallback's lazy migration, without consulting the mutable
  // project resolver again after the operation has fenced its captured root.
  let layoutActive = false;
  try {
    layoutActive = ensureProjectStoreLayout(projectRoot);
  } catch (error) {
    console.warn("[store-layout] 项目 store 布局迁移失败，按旧布局解析:", projectRoot, error);
  }
  return resolveDataFilePath(projectRoot, `${layoutActive ? "store/" : ""}studio-workflow-store`);
}

function readJsonIfExists(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, "utf-8");
}

/** Resolve legacy root aliases only for the journal fence, never for strict admission. */
function rawJournalRoot(root: string): string {
  let existing = path.resolve(root);
  const missing: string[] = [];
  for (;;) {
    try {
      fs.lstatSync(existing);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      const parent = path.dirname(existing);
      if (parent === existing) throw error;
      missing.unshift(path.basename(existing));
      existing = parent;
      continue;
    }
    return path.join(fs.realpathSync.native(existing), ...missing);
  }
}

/**
 * 按章读取的分片范围:项目级 + `chapters/<chapterId>/` 下的本章分片(与渲染进程
 * readMergedShards 窗口同口径)。不传 chapterId = 不设范围(全部登记项)。
 * 受保护分支与未受保护分支共用这一条筛选式。
 */
function shardInChapterScope(shardName: string, chapterId?: string): boolean {
  return !chapterId || !shardName.startsWith("chapters/") || shardName.split("/")[1] === chapterId;
}

function shardsInChapterScope(shards: readonly string[], chapterId?: string): readonly string[] {
  return chapterId ? shards.filter((shardName) => shardInChapterScope(shardName, chapterId)) : shards;
}

/**
 * 读取 studio-workflow store：分片优先，legacy 单文件兜底。
 * 返回 null 表示项目尚无该 store（两种布局都不存在）。
 *
 * chapterId 传入则只读项目级 + 该章分片（与渲染进程 readMergedShards 窗口同口径）：
 * 主进程章节操作原读全项目分片再按 episodeId 过滤，4125 章下批量 O(N²)（1109 审计 F-4）。
 * 不传=全量（CLI 写回前读旧态）；legacy 无分片可选，忽略 chapterId。调用方本就按章过滤，语义不变。
 *
 * 受保护会话（存盘准入门）下口径相同：只对「项目级 + 本章」的片做路径校验与快照。清单有效性、
 * 登记名合法性仍覆盖全部登记项；未选的片不读，返回的数据本就不含它们——它们坏了、丢了或带别名
 * 不再由按章读顺带发现，整库完整性由不传 chapterId 的全量读与渲染进程读窗口负责。
 */
export function readStudioWorkflowStore(
  dataRoot: string,
  projectId: string,
  chapterId?: string,
): StudioWorkflowStoreEnvelope | null {
  const admittedProject = admitStudioWorkflowRawReadProject(projectId);
  const projectRoot = admittedProject?.root ?? resolveProjectRootPath(dataRoot, projectId);
  assertStudioWorkflowJournalSettled(admittedProject ? projectRoot : rawJournalRoot(projectRoot), projectId);
  const shardDir = admittedProject ? resolveStudioWorkflowProjectPath(admittedProject, "studio-workflow") : shardDirFor(projectRoot);
  return readStudioWorkflowStoreAt(admittedProject, shardDir, () => legacyStorePathFor(projectRoot), projectId, chapterId);
}

function readStudioWorkflowStoreAt(
  admittedProject: StudioWorkflowAdmittedProject | null,
  shardDir: string,
  legacyPath: () => string,
  projectId: string,
  chapterId?: string,
  strictEnvelope = false,
): StudioWorkflowStoreEnvelope | null {
  if (admittedProject) {
    if (probeStudioWorkflowReadPath(path.join(admittedProject.root, ".artifact-delete-journal.json")) !== null) throw new Error("Artifact deletion journal blocks protected raw read");
    const manifestPath = resolveStudioWorkflowProjectPath(admittedProject, path.relative(admittedProject.root, path.join(shardDir, "manifest.json")));
    const manifestStat = probeStudioWorkflowReadPath(manifestPath);
    if (!manifestStat && strictEnvelope && probeStudioWorkflowReadPath(shardDir) !== null) throw new Error("Studio-workflow shard directory requires a valid manifest");
    if (!manifestStat && isStudioWorkflowProjectProtected(projectId)) throw new Error("Protected raw read requires sharded manifest; legacy fallback is forbidden");
    if (manifestStat) {
      const protectedManifestRaw = fs.readFileSync(manifestPath, "utf8");
      const manifest = parseStudioWorkflowShardManifest(protectedManifestRaw);
      if (!manifest) throw new Error("Protected raw read requires a valid manifest");
      // 按章读只校验、快照「项目级 + 本章」的片（1205 回归：这里曾对全库逐片探路径、再把整库快照
      // 读两遍，装机主进程一次 36–45 秒）。清单有效性（上面的 parse 已对每个登记名做合法性检查）
      // 与快照里的登记名检查照旧覆盖全部登记项；未选的片不读。不传 chapterId 的全量读不变。
      const wantedShards = shardsInChapterScope(manifest.shards, chapterId);
      for (const name of wantedShards) resolveStudioWorkflowProjectPath(admittedProject, path.relative(admittedProject.root, path.join(shardDir, name)));
      const snapshot = captureStudioWorkflowSnapshot(shardDir, chapterId ? { onlyShards: wantedShards } : undefined);
      // 按章读的范围取自上面按路径读到的那份清单，快照件自己还会再读一遍清单。两份不是同一字节就拒绝：
      // 保证「校验过路径的片」与「读出来的片」出自同一份清单，不把少了片的半份数据当成整章交出去。
      if (chapterId && snapshot.manifest.raw !== protectedManifestRaw) throw new Error("Studio-workflow manifest changed during protected chapter read");
      const contents = snapshot.shards.filter((file) => shardInChapterScope(file.name, chapterId)).map((file) => file.raw);
      const merged = mergeStudioWorkflowShards(contents);
      return { raw: JSON.stringify({ state: merged.state, version: snapshot.version }), state: merged.state, version: snapshot.version, source: "sharded" };
    }
  }
  const manifestRaw = readJsonIfExists(path.join(shardDir, "manifest.json"));
  if (manifestRaw) {
    const manifest = parseStudioWorkflowShardManifest(manifestRaw);
    if (!manifest) throw new Error(`studio-workflow manifest 无法解析: ${shardDir}/manifest.json`);
    const wantedShards = shardsInChapterScope(manifest.shards, chapterId);
    const contents: string[] = [];
    for (const shardName of wantedShards) {
      if (!isSafeShardFileName(shardName)) {
        throw new Error(`studio-workflow manifest 含非法分片名: ${shardName}`);
      }
      const raw = readJsonIfExists(path.join(shardDir, shardName));
      if (raw === null) throw new Error(`studio-workflow 分片缺失: ${shardDir}/${shardName}`);
      contents.push(raw);
    }
    const merged = mergeStudioWorkflowShards(contents);
    return {
      raw: JSON.stringify({ state: merged.state, version: manifest.version }),
      state: merged.state,
      version: manifest.version,
      source: "sharded",
    };
  }

  const legacyRaw = readJsonIfExists(admittedProject ? resolveStudioWorkflowProjectPath(admittedProject, STUDIO_WORKFLOW_STORE_FILE) : legacyPath());
  if (legacyRaw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(legacyRaw);
  } catch (error) {
    throw new Error(`studio-workflow 旧单文件无法解析: ${String(error)}`);
  }
  const envelope = (parsed ?? {}) as { state?: unknown; version?: unknown };
  if (strictEnvelope && (parsed === null || typeof parsed !== "object" || Array.isArray(parsed) ||
      !Object.hasOwn(parsed, "state") || !envelope.state || typeof envelope.state !== "object" || Array.isArray(envelope.state) ||
      !Object.hasOwn(parsed, "version") || !Number.isSafeInteger(envelope.version) || (envelope.version as number) < 0)) {
    throw new Error("Invalid studio-workflow legacy envelope or version");
  }
  const state = envelope.state && typeof envelope.state === "object" && !Array.isArray(envelope.state)
    ? envelope.state as Record<string, unknown>
    : {};
  return {
    raw: legacyRaw,
    state,
    version: typeof envelope.version === "number" ? envelope.version : 0,
    source: "legacy",
  };
}

export interface WriteStudioWorkflowStoreResult {
  shardNames: string[];
  oversizedFiles: string[];
  legacyBackupPath: string | null;
}

/**
 * 把完整信封串按分片布局写入项目 `studio-workflow/` 目录（CLI 写回路径）。
 * envelopeRaw 不是合法信封时抛错，不触碰任何现有文件。
 */
export function writeStudioWorkflowStore(
  dataRoot: string,
  projectId: string,
  envelopeRaw: string,
): WriteStudioWorkflowStoreResult {
  const admittedProject = assertStudioWorkflowRawWriteAllowed(projectId);
  const plan = planStudioWorkflowShards(envelopeRaw, { emitChapterIndex: true });
  const projectRoot = admittedProject?.root ?? resolveProjectRootPath(dataRoot, projectId);
  assertStudioWorkflowJournalSettled(admittedProject ? projectRoot : rawJournalRoot(projectRoot), projectId);
  const shardDir = admittedProject ? resolveStudioWorkflowProjectPath(admittedProject, "studio-workflow") : shardDirFor(projectRoot);
  return writeStudioWorkflowStoreAt(admittedProject, projectRoot, shardDir, () => legacyStorePathFor(projectRoot), plan);
}

function writeStudioWorkflowStoreAt(
  admittedProject: StudioWorkflowAdmittedProject | null,
  projectRoot: string,
  shardDir: string,
  legacyStorePath: () => string,
  plan: ReturnType<typeof planStudioWorkflowShards>,
): WriteStudioWorkflowStoreResult {
  if (admittedProject && probeStudioWorkflowReadPath(path.join(projectRoot, ".artifact-delete-journal.json")) !== null) throw new Error("Artifact deletion journal blocks raw writer");
  if (admittedProject) {
    for (const relative of ["studio-workflow/manifest.json", "studio-workflow/README.md", STUDIO_WORKFLOW_STORE_FILE, "README.md", "backups/README.md", "backups/store"]) {
      resolveStudioWorkflowProjectPath(admittedProject, relative);
    }
  }
  // Refuse every planned collision before this writer starts mutating the store.
  // Unbound CLI retains legacy layout behavior; session-admitted roots never migrate.
  for (const file of plan.files) {
    if (!isSafeShardFileName(file.name)) throw new Error(`分片文件名非法: ${file.name}`);
    if (admittedProject) resolveStudioWorkflowProjectPath(admittedProject, path.relative(projectRoot, path.join(shardDir, file.name)));
    reuseImmutableStudioWorkflowShard(path.join(shardDir, file.name), file.content);
  }
  fs.mkdirSync(shardDir, { recursive: true });

  const writeAtomic = (targetPath: string, content: string) => {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const tempPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
    let createdTemporary = false;
    try {
      fs.writeFileSync(tempPath, content, admittedProject ? { encoding: "utf-8", flag: "wx" } : "utf-8");
      createdTemporary = true;
      fs.renameSync(tempPath, targetPath);
    } finally {
      if ((!admittedProject || createdTemporary) && fs.existsSync(tempPath)) fs.rmSync(tempPath, { force: true });
    }
  };

  for (const file of plan.files) {
    if (!isSafeShardFileName(file.name)) {
      throw new Error(`分片文件名非法: ${file.name}`);
    }
    const targetPath = path.join(shardDir, file.name);
    if (!reuseImmutableStudioWorkflowShard(targetPath, file.content)) writeAtomic(targetPath, file.content);
  }
  // Capture registered physical paths before publishing or legacy layout migration.
  const listedPhysicalPaths = new Set(
    plan.manifest.shards.map((name) => fs.realpathSync.native(path.join(shardDir, name))),
  );
  writeAtomic(path.join(shardDir, "manifest.json"), JSON.stringify(plan.manifest, null, 2));

  // 旧单文件改名保留进 backups/store/（只改名不删）
  const legacyPath = admittedProject ? resolveStudioWorkflowProjectPath(admittedProject, STUDIO_WORKFLOW_STORE_FILE) : legacyStorePath();
  let legacyBackupPath: string | null = null;
  if (fs.existsSync(legacyPath)) {
    const backupDir = path.join(projectRoot, "backups", "store");
    fs.mkdirSync(backupDir, { recursive: true });
    legacyBackupPath = path.join(backupDir, `${STUDIO_WORKFLOW_STORE_FILE}.bak-sharded-${Date.now()}`);
    fs.renameSync(legacyPath, legacyBackupPath);
  }

  // 旧代孤儿分片挪进 backups/store/shard-trash/<时间戳>/（保持分片目录内的相对路径），不删除
  // （1128 存盘事故：清单被外部换坏后，这里的清孤儿把在用数据直接删了）。挪不动的留原位并报错；
  // 空目录照旧剪除
  const listed = new Set([...plan.manifest.shards, "manifest.json"]);
  const trashDir = path.join(
    projectRoot,
    "backups", "store", "shard-trash", String(Date.now()),
  );
  const pruneDir = (dirPath: string) => {
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        pruneDir(fullPath);
      } else if (entry.name.endsWith(".json")) {
        const relativePath = path.relative(shardDir, fullPath).split(path.sep).join("/");
        if (listed.has(relativePath)) continue;
        let physicalPath: string | undefined;
        try {
          physicalPath = fs.realpathSync.native(fullPath);
        } catch (error) {
          // A broken orphan symlink can still be moved by its directory entry.
          if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
        }
        if (physicalPath && listedPhysicalPaths.has(physicalPath)) continue;
        const trashPath = path.join(trashDir, ...relativePath.split("/"));
        try {
          fs.mkdirSync(path.dirname(trashPath), { recursive: true });
          fs.renameSync(fullPath, trashPath);
        } catch (error) {
          console.error(`[studio-workflow] 孤儿分片挪进回收目录失败，保留原位: ${fullPath}`, error);
        }
      }
    }
    if (path.resolve(dirPath) !== path.resolve(shardDir) && fs.readdirSync(dirPath).length === 0) {
      fs.rmdirSync(dirPath);
    }
  };
  if (fs.existsSync(shardDir)) pruneDir(shardDir);

  // 自述文档守护（与仓内权威模板逐字一致，缺失/漂移即覆盖）：
  // 分片目录 README + 项目根 README（全目录介绍）
  const ensureReadme = (readmePath: string, template: string, label: string) => {
    try {
      const current = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, "utf-8") : null;
      if (current === template) return;
      if (current !== null) {
        console.warn(
          `[studio-workflow] ${label} 与权威模板不一致(md5: 现场=${crypto.createHash("md5").update(current).digest("hex")} 模板=${crypto.createHash("md5").update(template).digest("hex")})，覆盖修复`
        );
      }
      fs.mkdirSync(path.dirname(readmePath), { recursive: true });
      fs.writeFileSync(readmePath, template, "utf-8");
    } catch {
      // best-effort：下次写盘再修
    }
  };
  const projectRootDir = projectRoot;
  ensureReadme(path.join(shardDir, "README.md"), readmeTemplate, "README.md");
  ensureReadme(path.join(projectRootDir, "README.md"), projectReadmeTemplate, "项目根 README.md");
  ensureReadme(path.join(projectRootDir, "backups", "README.md"), backupsReadmeTemplate, "backups/README.md");

  return {
    shardNames: plan.manifest.shards,
    oversizedFiles: plan.oversizedFiles,
    legacyBackupPath,
  };
}

/** Whole-store in-process mutation: one admitted root and one project sentinel. */
export async function mutateStudioWorkflowStore(
  options: { dataRoot: string; projectId: string; allLocations: () => Record<string, string> },
  updateWhole: (envelope: StudioWorkflowStoreEnvelope | null) => string | null,
): Promise<void> {
  const { dataRoot, projectId, allLocations } = options;
  // Raw policy also checks other protected sessions' aliases and overlaps.
  const rawProject = assertStudioWorkflowRawWriteAllowed(projectId);
  const locations = allLocations();
  if (!locations || typeof locations !== "object" || Array.isArray(locations)) throw new Error("Invalid project registration authority");
  const registered = Object.hasOwn(locations, projectId);
  // Only a proven absent own registration may use the existing native root.
  // Capture it once; an authority appearing while queued must never change roots.
  const fallbackRoot = registered ? null : resolveProjectRootPath(dataRoot, projectId);
  const currentLocations = () => {
    const current = allLocations();
    if (!current || typeof current !== "object" || Array.isArray(current)) throw new Error("Invalid project registration authority");
    if (fallbackRoot !== null) {
      if (Object.hasOwn(current, projectId)) throw new Error("Project registration appeared during legacy mutation");
      return { ...current, [projectId]: fallbackRoot };
    }
    return current;
  };
  const gate = createStudioWorkflowProjectGate(currentLocations);
  const before = gate.admit(projectId);
  if (rawProject && (rawProject.root !== before.root || rawProject.identity !== before.identity)) {
    throw new Error("Ambiguous raw project registration authority");
  }
  const assertCurrent = () => {
    const rawCurrent = assertStudioWorkflowRawWriteAllowed(projectId);
    const current = gate.admit(projectId);
    if (current.root !== before.root || current.identity !== before.identity ||
        rawCurrent && (rawCurrent.root !== current.root || rawCurrent.identity !== current.identity)) {
      throw new Error("Project registration changed during whole-store mutation");
    }
    if (probeStudioWorkflowReadPath(path.join(current.root, ".artifact-delete-journal.json")) !== null) {
      throw new Error("Artifact deletion journal blocks whole-store mutation");
    }
  };
  await gate.withProject(projectId, (project) => {
    assertCurrent();
    const layout = captureStudioWorkflowReadLayout(project.root);
    const shardDir = resolveStudioWorkflowProjectPath(project, "studio-workflow");
    const envelope = readStudioWorkflowStoreAt(project, shardDir, () => resolveStudioWorkflowProjectPath(project, STUDIO_WORKFLOW_STORE_FILE), projectId, undefined, true);
    const next = updateWhole(envelope);
    if (next === null) return;
    if (typeof next !== "string") throw new Error("Whole-store updater must synchronously return a complete envelope string or null");
    const plan = planStudioWorkflowShards(next, { emitChapterIndex: true });
    assertCurrent();
    if (captureStudioWorkflowReadLayout(project.root).signature !== layout.signature) {
      throw new Error("Studio-workflow layout changed during whole-store mutation");
    }
    writeStudioWorkflowStoreAt(project, project.root, shardDir, () => resolveStudioWorkflowProjectPath(project, STUDIO_WORKFLOW_STORE_FILE), plan);
  }, assertCurrent);
}

/** 兼容旧脚本语义：项目根下的旧单文件路径（可能已改名不存在）。 */
export function legacyStudioWorkflowStorePath(dataRoot: string, projectId: string): string {
  const project = admitStudioWorkflowRawReadProject(projectId);
  return project ? resolveStudioWorkflowProjectPath(project, STUDIO_WORKFLOW_STORE_FILE) : legacyStorePathFor(resolveProjectRootPath(dataRoot, projectId));
}

export function studioWorkflowStoreExists(dataRoot: string, projectId: string): boolean {
  const project = admitStudioWorkflowRawReadProject(projectId);
  const projectRoot = project?.root ?? resolveProjectRootPath(dataRoot, projectId);
  assertStudioWorkflowJournalSettled(project ? projectRoot : rawJournalRoot(projectRoot), projectId);
  if (project) {
    if (probeStudioWorkflowReadPath(path.join(project.root, ".artifact-delete-journal.json")) !== null) throw new Error("Artifact deletion journal blocks protected raw read");
    if (probeStudioWorkflowReadPath(resolveStudioWorkflowProjectPath(project, "studio-workflow/manifest.json")) !== null) return true;
    return !isStudioWorkflowProjectProtected(projectId) && probeStudioWorkflowReadPath(resolveStudioWorkflowProjectPath(project, STUDIO_WORKFLOW_STORE_FILE)) !== null;
  }
  if (fs.existsSync(path.join(shardDirFor(projectRoot), "manifest.json"))) return true;
  return fs.existsSync(legacyStorePathFor(projectRoot));
}

export { STUDIO_WORKFLOW_STORE_FILE };
