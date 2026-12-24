import path from "node:path";
import fs from "node:fs";
import { assertStudioWorkflowJournalSettled, isStudioWorkflowSaveReservedPath, recoverStudioWorkflowSave } from "./studio-workflow-save-journal";
import { isMovableStoreSegment } from "./project-store-layout";
import { ABSENT_STUDIO_WORKFLOW_PROJECT, admitStudioWorkflowReadProject, probeStudioWorkflowReadPath } from "./studio-workflow-read-window";
import { withFileStorageMutationLock } from "./storage-mutation-locks";
import type { ProjectLocationRegistry } from "./project-locations";

export interface StudioWorkflowSessionOwner {
  sender: object;
  frame: object;
  url: string;
  isCurrent: () => boolean;
}

export interface StudioWorkflowAdmittedProject { root: string; identity: string }
const PROTECTED = Symbol.for("mystudio.studio-workflow-protected-projects");
type Locations = ProjectLocationRegistry;
type Protection = {
  admit: () => StudioWorkflowAdmittedProject;
  admitFor: (projectId: string) => StudioWorkflowAdmittedProject;
  allLocations: () => Record<string, string>;
  project: StudioWorkflowAdmittedProject;
  blocked?: string;
};
type ProtectionGlobal = typeof globalThis & { [PROTECTED]?: Map<string, Protection> };
const protections = (globalThis as ProtectionGlobal)[PROTECTED] ??= new Map<string, Protection>();

export function hasProtectedStudioWorkflowProjects(): boolean { return protections.size > 0; }

export function isStudioWorkflowProjectProtected(projectId: string): boolean { return protections.has(projectId); }

function pathsOverlap(left: string, right: string): boolean {
  const contains = (root: string, target: string) => {
    const relative = path.relative(root, target);
    return relative === "" || relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  };
  return contains(left, right) || contains(right, left);
}

function assertProtectedRootDisjoint(projectId: string, project: StudioWorkflowAdmittedProject): void {
  for (const [protectedId, protection] of protections) {
    if (protectedId !== projectId && pathsOverlap(protection.project.root, project.root)) {
      throw new Error("Project root overlaps a protected physical root");
    }
  }
}

/** Preserve ordinary legacy aliases while comparing their actual mutation destination. */
export function physicalMutationTarget(target: string): string {
  let existing = path.resolve(target);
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

function assertJournalArtifactsMutationAllowed(root: string, target: string): void {
  const relative = path.relative(root, target).split(path.sep).join("/");
  if (isStudioWorkflowSaveReservedPath(relative)) throw new Error("Reserved workflow save journal or bundle mutation is forbidden");
  for (const name of [".studio-workflow-save-bundles", ".studio-workflow-save-journal.json"]) {
    const artifact = path.join(root, name);
    if (pathsOverlap(artifact, target) && probeStudioWorkflowReadPath(artifact) !== null) {
      throw new Error("Reserved workflow journal ancestor mutation is forbidden");
    }
  }
}

/** Re-read only this gate's registration authority at each actual mutation check. */
function assertRegisteredJournalMutationAllowed(allLocations: Locations, target: string, ownRoot?: string): void {
  const locations = allLocations();
  if (!locations || typeof locations !== "object" || Array.isArray(locations)) throw new Error("Invalid project registration authority");
  const physicalTarget = physicalMutationTarget(target);
  for (const [projectId, root] of Object.entries(locations)) {
    if (typeof root !== "string" || !path.isAbsolute(root)) throw new Error("Invalid registered root");
    if (root === ownRoot || !pathsOverlap(root, target) && !pathsOverlap(root, physicalTarget)) continue;
    const project = admitStudioWorkflowReadProject(projectId, allLocations);
    if (project.root !== root) throw new Error("Project registration changed during journal mutation check");
    assertStudioWorkflowJournalSettled(project.root, projectId);
    assertJournalArtifactsMutationAllowed(project.root, target);
    assertJournalArtifactsMutationAllowed(project.root, physicalTarget);
  }
}

/** Unscoped mutations must not reach protected roots through the native resolver. */
export function assertStudioWorkflowUnscopedMutationAllowed(dataRoot: string, relativePath: string): void {
  if (protections.size === 0) return;
  const target = path.resolve(dataRoot, strictStudioWorkflowRelativePath(relativePath));
  const stat = probeStudioWorkflowReadPath(target);
  if (stat?.isFile() && stat.nlink !== 1n) throw new Error("Project file hard-link aliases are forbidden");
  for (const protection of protections.values()) {
    if (pathsOverlap(protection.project.root, target)) throw new Error("Unscoped mutation overlaps a protected physical root");
  }
}

/** Unbound synchronous writers must stop before consulting a resolver. */
export function assertStudioWorkflowRawWriteAllowed(projectId: string): StudioWorkflowAdmittedProject | null {
  if (isStudioWorkflowProjectProtected(projectId)) throw new Error("Protected studio-workflow requires the main whole-save service");
  return admitStudioWorkflowRawReadProject(projectId);
}

export function protectedStudioWorkflowProject(projectId: string): StudioWorkflowAdmittedProject | null {
  return protections.get(projectId)?.admit() ?? null;
}

/** A default-location project is its own registered root only while its directory exists. */
function isPresentDefaultProjectLocation(locations: Locations, projectId: string): boolean {
  return locations.defaultProjectLocation?.(projectId)?.kind === "present";
}

/** Session-bound raw access cannot fall through to another resolver authority. */
export function admitStudioWorkflowRawReadProject(projectId: string): StudioWorkflowAdmittedProject | null {
  if (protections.size === 0) return null;
  let admitted: StudioWorkflowAdmittedProject | null = null;
  const seen = new Set<Protection["allLocations"]>();
  for (const protection of protections.values()) {
    if (seen.has(protection.allLocations)) continue;
    seen.add(protection.allLocations);
    const locations = protection.allLocations();
    if (!locations || typeof locations !== "object" || Array.isArray(locations)) throw new Error("Invalid raw project registration authority");
    // Independent registries are used by isolated callers/tests. Only a proven
    // absence of this own ID may be skipped; corrupt/alias admissions must throw.
    // A default-location project is its own registered root once its directory exists.
    if (!Object.hasOwn(locations, projectId) && !isPresentDefaultProjectLocation(protection.allLocations, projectId)) continue;
    const current = protection.admitFor(projectId);
    if (admitted && (admitted.root !== current.root || admitted.identity !== current.identity)) throw new Error("Ambiguous raw project registration authority");
    admitted = current;
  }
  if (!admitted) throw new Error("Raw project requires its own strict registered root during a protected session");
  assertProtectedRootDisjoint(projectId, admitted);
  if (!isStudioWorkflowProjectProtected(projectId) && [...protections.values()].some((protection) => protection.project.identity === admitted.identity)) throw new Error("Raw project aliases a protected physical root");
  return admitted;
}

export function createStudioWorkflowProjectGate(allLocations: Locations) {
  const blocked = new Map<string, string>();
  const admit = (projectId: string): StudioWorkflowAdmittedProject => {
    if (!projectId || strictStudioWorkflowRelativePath(projectId).includes("/")) throw new Error("Invalid registered project id");
    const reason = blocked.get(projectId) ?? protections.get(projectId)?.blocked;
    if (reason !== undefined) throw new Error(`Studio-workflow project blocked: ${reason}`);
    const project = admitStudioWorkflowReadProject(projectId, allLocations);
    assertProtectedRootDisjoint(projectId, project);
    return project;
  };
  // First mutation into a default-location project whose root does not exist yet. The root is
  // created exclusively; the caller then re-admits it like any present directory (canonical
  // path, no alias, disjoint from protected roots) before anything is written.
  const createProjectRootExclusively = (project: StudioWorkflowAdmittedProject): void => {
    const container = path.dirname(project.root);
    let containerStat: fs.Stats;
    try {
      containerStat = fs.lstatSync(container);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      // A fresh installation has no `_p/` container yet.
      fs.mkdirSync(container);
      containerStat = fs.lstatSync(container);
    }
    // Never create through an alias: the container must already be the regular canonical directory.
    if (!containerStat.isDirectory() || fs.realpathSync.native(container) !== container) {
      throw new Error("Default project container requires a regular canonical directory");
    }
    // Exclusive creation: anything already at the root (file, symlink, or a directory planted
    // meanwhile) fails the mutation. Nothing existing is followed.
    fs.mkdirSync(project.root);
  };
  return {
    admit,
    /**
     * `create`: the access creates missing ancestors, so an absent default-location project gets its
     * root created (exclusively) first. `readOnly`: the access only reads.
     */
    async withProject<T>(projectId: string, action: (project: StudioWorkflowAdmittedProject) => Promise<T> | T, assertCurrent?: () => void, options?: { create?: boolean; readOnly?: boolean }): Promise<T> {
      assertCurrent?.();
      let before = admit(projectId);
      if (options?.create && before.identity === ABSENT_STUDIO_WORKFLOW_PROJECT) {
        createProjectRootExclusively(before);
        before = admit(projectId);
      }
      return withFileStorageMutationLock(path.join(before.root, ".artifact-delete-project.lock"), async () => {
        assertCurrent?.();
        const project = admit(projectId);
        // A read-only access admitted for an absent default-location project may find that project
        // created by a first write while it waited for this lock (the root is created before that
        // write queues). It continues against the re-admitted root: `admit` re-ran every check on
        // the now-present directory, and reading can only observe what that write created. Every
        // other access keeps the strict comparison: an operation validated as "nothing is there"
        // (a removal, a rename) must never run against what appeared since, and an access admitted
        // for a present root must never observe a replacement of that root.
        const appearedWhileWaiting = options?.readOnly === true && before.identity === ABSENT_STUDIO_WORKFLOW_PROJECT &&
          project.identity !== ABSENT_STUDIO_WORKFLOW_PROJECT && project.root === before.root;
        if (!appearedWhileWaiting && (project.root !== before.root || project.identity !== before.identity)) {
          throw new Error("Project registration changed while awaiting mutation lock");
        }
        if (probeStudioWorkflowReadPath(path.join(project.root, ".artifact-delete-journal.json")) !== null) {
          throw new Error("Artifact deletion journal blocks studio-workflow project access");
        }
        recoverStudioWorkflowSave(projectId, project);
        assertCurrent?.();
        const recovered = admit(projectId);
        if (recovered.root !== project.root || recovered.identity !== project.identity) throw new Error("Project registration changed during workflow recovery");
        return action(project);
      });
    },
    protect(projectId: string): void {
      const project = admit(projectId);
      protections.set(projectId, { admit: () => admit(projectId), admitFor: admit, allLocations, project });
    },
    /** Check registered roots even before the first session capability exists. */
    assertUnscopedMutationAllowed(dataRoot: string, relativePath: string): void {
      const target = path.resolve(dataRoot, strictStudioWorkflowRelativePath(relativePath));
      const stat = fs.statSync(physicalMutationTarget(target), { throwIfNoEntry: false });
      if (stat?.isFile() && stat.nlink !== 1) throw new Error("Project file hard-link aliases are forbidden");
      assertRegisteredJournalMutationAllowed(allLocations, target);
      assertStudioWorkflowUnscopedMutationAllowed(dataRoot, relativePath);
    },
    assertOtherRegisteredRootsAllowed(projectId: string, relativePath: string): void {
      const project = admit(projectId);
      const target = resolveStudioWorkflowProjectPath(project, relativePath);
      assertJournalArtifactsMutationAllowed(project.root, target);
      assertRegisteredJournalMutationAllowed(allLocations, target, project.root);
    },
    isProtected: isStudioWorkflowProjectProtected,
    block(projectId: string, reason: string): void {
      blocked.set(projectId, reason);
      const existing = protections.get(projectId);
      if (existing) existing.blocked = reason;
    },
  };
}

export type StudioWorkflowProjectGate = ReturnType<typeof createStudioWorkflowProjectGate>;

/** Only the routing directory's identity matters for ordinary file mutations. */
export function studioWorkflowMutationLayout(project: StudioWorkflowAdmittedProject): string | null {
  const store = probeStudioWorkflowReadPath(path.join(project.root, "store"));
  if (store && !store.isDirectory()) throw new Error("Project store requires a regular directory");
  return store ? `${store.dev}:${store.ino}` : null;
}

/** Classify logical keys without invoking layout migration or a location resolver. */
export function studioWorkflowProjectKey(key: string): { projectId: string; relativePath: string } | null {
  const parts = strictStudioWorkflowRelativePath(key).split("/");
  if (parts[0] !== "_p") return null;
  if (!parts[1]) throw new Error("Project key requires a project id");
  return { projectId: parts[1], relativePath: parts.slice(2).join("/") };
}

/**
 * `_p` 前缀里不属于任何项目的键:`_p` 容器本身,以及启动迁移标记
 * `<数据根>/_p/_migrated.json`(lib/storage/storage-migration.ts)——它落在 `_p/` 下、
 * 任何项目目录之外,按本来的落点当数据根级键处理,不归进某个项目的根。
 */
export function isStudioWorkflowUnscopedProjectKey(key: string): boolean {
  return key === "_p" || key === "_p/_migrated";
}

export function strictStudioWorkflowRelativePath(value: string): string {
  if (typeof value !== "string" || value.includes("\0")) throw new Error("Invalid project relative path");
  const normalized = value.replace(/\\/g, "/");
  if (normalized.startsWith("/") || normalized.split("/").some((part) => part === "." || part === ".." || part === "" && normalized !== "")) {
    throw new Error("Project path requires exact relative segments");
  }
  return normalized;
}

export function assertStudioWorkflowPathMutationAllowed(gate: StudioWorkflowProjectGate, projectId: string, relativePath: string): void {
  const relative = strictStudioWorkflowRelativePath(relativePath);
  const first = relative.split("/")[0];
  if (isStudioWorkflowSaveReservedPath(relative)) throw new Error("Reserved workflow save journal or bundle mutation is forbidden");
  if (first === ".artifact-delete-project.lock" || first === ".artifact-delete-journal.json" || first === ".artifact-delete-journal") {
    throw new Error("Reserved project deletion sentinel or journal mutation is forbidden");
  }
  gate.assertOtherRegisteredRootsAllowed(projectId, relative);
  if (!gate.isProtected(projectId)) return;
  const parts = relative.split("/");
  if (parts[0] === "store") parts.shift();
  if (!relative || relative === "store" || parts[0] === "studio-workflow" ||
      parts[0] === "studio-workflow-store" || parts[0]?.startsWith("studio-workflow-store.")) {
    throw new Error("Protected studio-workflow mutation requires the main whole-save service");
  }
}

/** Strict physical resolution. Merely observing a layout never creates or migrates it. */
export function resolveStudioWorkflowProjectPath(project: StudioWorkflowAdmittedProject, relativePath: string): string {
  const relative = strictStudioWorkflowRelativePath(relativePath);
  const parts = relative ? relative.split("/") : [];
  const store = probeStudioWorkflowReadPath(path.join(project.root, "store"));
  if (store && !store.isDirectory()) throw new Error("Project store requires a regular directory");
  const first = parts[0] ?? "";
  const movable = isMovableStoreSegment(first) || first.endsWith(".json") && isMovableStoreSegment(first.slice(0, -5));
  if (store && movable) parts.unshift("store");
  const target = path.join(project.root, ...parts);
  const stat = probeStudioWorkflowReadPath(target);
  if (stat?.isFile() && stat.nlink !== 1n) throw new Error("Project file hard-link aliases are forbidden");
  return target;
}
