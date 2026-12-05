import fs from "node:fs";
import path from "node:path";
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { withFileStorageMutationLock, withFileStorageMutationLocks } from "../../storage/storage-mutation-locks";
import { assertStudioWorkflowPathMutationAllowed, hasProtectedStudioWorkflowProjects, isStudioWorkflowUnscopedProjectKey, physicalMutationTarget, resolveStudioWorkflowProjectPath, studioWorkflowMutationLayout, studioWorkflowProjectKey, type StudioWorkflowAdmittedProject, type StudioWorkflowProjectGate } from "../../storage/studio-workflow-project-gate";
import { assertStudioWorkflowJournalSettled } from "../../storage/studio-workflow-save-journal";
import { probeStudioWorkflowReadPath } from "../../storage/studio-workflow-read-window";
import { requireStudioWorkflowMainOwner } from "./studio-workflow-owner";
import { normalizeStoredJson } from "../../storage/pretty-json";
import { isStampedStudioWorkflowShardPath, reuseImmutableStudioWorkflowShard } from "../../storage/studio-workflow-immutable-shards";
import { resolveDataDirPath, resolveDataFilePath } from "../../storage/storage-paths";

type RegisterFileStorageIpcHandlersContext = {
  getDataDir: () => string;
  studioWorkflowProjectGate?: StudioWorkflowProjectGate;
  getWindow?: () => BrowserWindow | null | undefined;
};

export { withFileStorageMutationLock, withFileStorageMutationLocks } from "../../storage/storage-mutation-locks";

export function registerFileStorageIpcHandlers({ getDataDir, studioWorkflowProjectGate: gate, getWindow }: RegisterFileStorageIpcHandlersContext) {
  /**
   * `create`: this operation creates missing ancestors before writing, so an absent default-location project gets its root created (exclusively) by the gate.
   * Non-mutating calls are reads: a read queued behind another access of a not-yet-created project
   * survives the first write that creates it (file-storage-get must answer null, not fail).
   */
  const withPaths = async <T>(event: IpcMainInvokeEvent, keys: string[], directory: boolean, mutation: boolean, action: (paths: string[], assertOwnerCurrent: () => void) => Promise<T> | T, create = false): Promise<T> => {
    const legacy = (key: string, dataRoot: string) => directory ? resolveDataDirPath(dataRoot, key) : resolveDataFilePath(dataRoot, key);
    if (!gate) return action(keys.map((key) => legacy(key, getDataDir())), () => undefined);
    const scopes = keys.map((key) => isStudioWorkflowUnscopedProjectKey(key) ? null : studioWorkflowProjectKey(key));
    if (!getWindow) throw new Error("Main-window owner provider is required");
    const owner = requireStudioWorkflowMainOwner(event, getWindow);
    const assertOwnerCurrent = () => {
      if (!owner.isCurrent()) throw new Error("Main-window owner changed while awaiting storage access");
    };
    if (mutation && directory && keys.includes("_p") && hasProtectedStudioWorkflowProjects()) throw new Error("Protected project ancestor mutation is forbidden");
    for (const scope of scopes) if (mutation && scope) assertStudioWorkflowPathMutationAllowed(gate, scope.projectId, `${scope.relativePath}${directory ? "" : ".json"}`);
    const ids = [...new Set(scopes.flatMap((scope) => scope ? [scope.projectId] : []))].sort();
    const projects = new Map<string, StudioWorkflowAdmittedProject>();
    const run = async (index: number): Promise<T> => {
      const id = ids[index];
      if (id !== undefined) return gate.withProject(id, (project) => { projects.set(id, project); return run(index + 1); }, () => { if (!owner.isCurrent()) throw new Error("Main-window owner changed while awaiting storage access"); }, { create, readOnly: !mutation });
      if (!owner.isCurrent()) throw new Error("Main-window owner changed before storage access");
      for (const scope of scopes) if (mutation && scope) assertStudioWorkflowPathMutationAllowed(gate, scope.projectId, `${scope.relativePath}${directory ? "" : ".json"}`);
      const layouts = new Map([...projects].map(([projectId, project]) => [projectId, studioWorkflowMutationLayout(project)]));
      const dataRoot = scopes.some((scope) => !scope) ? getDataDir() : null;
      const paths = keys.map((key, i) => {
        const scope = scopes[i];
        if (scope) return resolveStudioWorkflowProjectPath(projects.get(scope.projectId)!, `${scope.relativePath}${directory ? "" : ".json"}`);
        if (mutation) gate.assertUnscopedMutationAllowed(dataRoot!, `${key}${directory ? "" : ".json"}`);
        return legacy(key, dataRoot!);
      });
      const physicalPaths = paths.map((target, i) => scopes[i] ? target : physicalMutationTarget(target));
      const assertCurrent = () => {
        assertOwnerCurrent();
        for (const [projectId, before] of projects) {
          const current = gate.admit(projectId);
          if (current.root !== before.root || current.identity !== before.identity) throw new Error("Project registration changed while awaiting storage access");
          assertStudioWorkflowJournalSettled(current.root, projectId);
          if (probeStudioWorkflowReadPath(path.join(current.root, ".artifact-delete-journal.json")) !== null) throw new Error("Artifact deletion journal blocks storage access");
          if (studioWorkflowMutationLayout(current) !== layouts.get(projectId)) throw new Error("Project store layout changed while awaiting storage access");
        }
        if (dataRoot !== null && getDataDir() !== dataRoot) throw new Error("Storage data root changed while awaiting storage access");
        keys.forEach((key, i) => {
          const scope = scopes[i];
          if (scope) {
            const relative = `${scope.relativePath}${directory ? "" : ".json"}`;
            if (mutation) assertStudioWorkflowPathMutationAllowed(gate, scope.projectId, relative);
            if (resolveStudioWorkflowProjectPath(projects.get(scope.projectId)!, relative) !== paths[i]) throw new Error("Project storage path changed while awaiting storage access");
          } else {
            if (mutation) gate.assertUnscopedMutationAllowed(dataRoot!, `${key}${directory ? "" : ".json"}`);
            const current = legacy(key, dataRoot!);
            if (current !== paths[i] || physicalMutationTarget(current) !== physicalPaths[i]) throw new Error("Unscoped storage path changed while awaiting storage access");
          }
        });
      };
      assertCurrent();
      return action(paths, assertCurrent);
    };
    return run(0);
  };
  ipcMain.handle("file-storage-get", async (event, key: string) => {
    try {
      return await withPaths(event, [key], false, false, ([filePath]) => fs.readFileSync(filePath!, "utf-8"));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
      console.error("Failed to read file storage:", error);
      throw error;
    }
  });
  ipcMain.handle("file-storage-set", async (event, key: string, value: string) => {
    try {
      await withPaths(event, [key], false, true, ([target], assertOwnerCurrent) => {
        const filePath = target!;
        return withFileStorageMutationLock(filePath, () => {
        assertOwnerCurrent();
        if (isStampedStudioWorkflowShardPath(filePath) && reuseImmutableStudioWorkflowShard(filePath, value)) return;
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        // 原子落盘 tmp+rename(与 main-hosted-studio 同口径):直写崩溃时会留半截
        // JSON,renderer 持久化文件损坏即丢用户状态
        const temporaryPath = `${filePath}.${process.pid}.tmp`;
        fs.writeFileSync(temporaryPath, normalizeStoredJson(value), gate ? { encoding: "utf-8", flag: "wx" } : "utf-8");
        fs.renameSync(temporaryPath, filePath);
        });
      }, true);
      return true;
    } catch (error) {
      console.error("Failed to write file storage:", error);
      return false;
    }
  });
  ipcMain.handle("file-storage-remove", async (event, key: string) => {
    try {
      await withPaths(event, [key], false, true, ([target], assertOwnerCurrent) => {
        const filePath = target!;
        return withFileStorageMutationLock(filePath, () => {
        assertOwnerCurrent();
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        });
      });
      return true;
    } catch (error) {
      console.error("Failed to remove file storage:", error);
      return false;
    }
  });
  ipcMain.handle("file-storage-rename", async (event, fromKey: string, toKey: string) => {
    try {
      return await withPaths(event, [fromKey, toKey], false, true, ([from, to], assertOwnerCurrent) => {
        const fromPath = from!;
        const toPath = to!;
        return withFileStorageMutationLocks([fromPath, toPath], () => {
        assertOwnerCurrent();
        if (!fs.existsSync(fromPath) || fs.existsSync(toPath)) return false;
        fs.mkdirSync(path.dirname(toPath), { recursive: true });
        fs.renameSync(fromPath, toPath);
        return true;
        });
      });
    } catch (error) {
      console.error("Failed to rename file storage:", error);
      return false;
    }
  });
  ipcMain.handle("file-storage-exists", async (event, key: string) => {
    try {
      return await withPaths(event, [key], false, false, ([filePath]) => fs.existsSync(filePath!));
    } catch {
      return false;
    }
  });
  ipcMain.handle("file-storage-list-dirs", async (event, prefix: string) => {
    try {
      return await withPaths(event, [prefix], true, false, async ([target]) => {
      const dirPath = target!;
      if (!fs.existsSync(dirPath)) return [];
      const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "_migrated")
        .map((entry) => entry.name);
      });
    } catch {
      return [];
    }
  });
  ipcMain.handle("file-storage-list", async (event, prefix: string) => {
    try {
      return await withPaths(event, [prefix], true, false, async ([target]) => {
      const dirPath = target!;
      if (!fs.existsSync(dirPath)) return [];
      const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
        .map((entry) => `${prefix}/${entry.name.replace(".json", "")}`);
      });
    } catch {
      return [];
    }
  });
  ipcMain.handle("file-storage-remove-dir", async (event, prefix: string) => {
    try {
      await withPaths(event, [prefix], true, true, async ([dirPath], assertOwnerCurrent) => {
        assertOwnerCurrent();
        if (fs.existsSync(dirPath!)) await fs.promises.rm(dirPath!, { recursive: true, force: true });
      });
      return true;
    } catch (error) {
      console.error("Failed to remove directory:", error);
      return false;
    }
  });
}
