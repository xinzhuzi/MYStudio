import type { StateStorage } from "zustand/middleware";
import { fileStorage } from "./indexed-db-storage";
import { persistWithStatus, reportPersistenceFailure, clearPersistenceFailure, persistenceFailureReason } from "./persistence-status";
import { useProjectStore } from "@/stores/project/project-store";
import { useAppSettingsStore } from "@/stores/app/app-settings-store";
import { STUDIO_WORKFLOW_SHARD_DIR, buildAttributionContextFromState, chapterKeyOfDomainItem, isFullNovelChapter, mergeStudioWorkflowShards, parseStudioWorkflowShardManifest } from "./studio-workflow-shards";
import { MergeFn, SplitFn } from "./storage-project-sharded";
import { readStudioWorkflowWindowFromMain } from "./studio-workflow-window-bridge";
import type { StudioWorkflowWindowReadResponse } from "@/types/studio-workflow-window";


export function isSafeProjectId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value !== '.' &&
    value !== '..' &&
    !value.includes('/') &&
    !value.includes('\\')
  );
}

/**
 * Get current activeProjectId from project-store.
 * MUST be called synchronously (before any await) to avoid race conditions.
 */
export function getActiveProjectId(): string | null {
  try {
    const projectId = useProjectStore.getState().activeProjectId;
    return isSafeProjectId(projectId) ? projectId : null;
  } catch {
    return null;
  }
}

/**
 * Get resource sharing settings from app-settings-store.
 */
export function getResourceSharing(): { shareCharacters: boolean; shareScenes: boolean; shareMedia: boolean } {
  try {
    return useAppSettingsStore.getState().resourceSharing;
  } catch {
    return { shareCharacters: true, shareScenes: true, shareMedia: true };
  }
}

/**
 * Get all project IDs from project-store.
 */
export function getAllProjectIds(): string[] {
  try {
    return useProjectStore.getState().projects.map(p => p.id).filter(isSafeProjectId);
  } catch {
    return [];
  }
}

// ==================== Project-Scoped Storage ====================

/**
 * Creates a StateStorage that routes data to _p/{activeProjectId}/{storeName}.json
 * Used for stores that are entirely project-scoped (script, director, timeline).
 * 
 * On getItem: reads from _p/{pid}/{storeName}, falls back to legacy key if not migrated
 * On setItem: writes to _p/{pid}/{storeName}
 */
export function createProjectScopedStorage(storeName: string): StateStorage {
  return {
    getItem: async (name: string): Promise<string | null> => {
      // 等待 project-store 完成 rehydration，确保拿到正确的 activeProjectId
      // 否则启动时可能读到默认值 "default-project"，导致读错文件
      if (!useProjectStore.persist.hasHydrated()) {
        await new Promise<void>((resolve) => {
          const unsub = useProjectStore.persist.onFinishHydration(() => {
            unsub();
            resolve();
          });
        });
      }

      const pid = getActiveProjectId();
      
      if (!pid) {
        console.warn(`[ProjectStorage] No activeProjectId, falling back to legacy key: ${name}`);
        return fileStorage.getItem(name);
      }

      const projectKey = `_p/${pid}/${storeName}`;
      
      // Try project-scoped path first
      const projectData = await fileStorage.getItem(projectKey);
      if (projectData) {
        return projectData;
      }

      // Fall back to legacy monolithic file (pre-migration)
      return fileStorage.getItem(name);
    },

    setItem: async (name: string, value: string): Promise<void> => {
      // Extract the intended project ID from the data being persisted.
      // This ensures data is always written to the correct per-project file,
      // even if getActiveProjectId() returns a different value due to race conditions
      // (e.g., during app startup when project-store hasn't rehydrated yet,
      //  or during project duplication when createProject changes the active ID).
      let dataProjectId: string | null = null;
      try {
        const parsed = JSON.parse(value);
        const state = parsed?.state ?? parsed;
        if (state && typeof state === 'object' && isSafeProjectId(state.activeProjectId)) {
          dataProjectId = state.activeProjectId;
        }
      } catch {
        // If we can't parse the value, fall back to getActiveProjectId()
      }

      const pid = dataProjectId || getActiveProjectId();
      
      if (!pid) {
        // No project active, save to legacy location
        await fileStorage.setItem(name, value);
        return;
      }

      // Log a warning if there's a mismatch (indicates a race condition was avoided)
      const routerPid = getActiveProjectId();
      if (dataProjectId && routerPid && dataProjectId !== routerPid) {
        console.warn(
          `[ProjectStorage] Routing mismatch for ${storeName}: data.pid=${dataProjectId.substring(0, 8)}, ` +
          `router.pid=${routerPid.substring(0, 8)}. Using data.pid to prevent cross-project overwrite.`
        );
      }

      const projectKey = `_p/${pid}/${storeName}`;
      await fileStorage.setItem(projectKey, value);
    },

    removeItem: async (name: string): Promise<void> => {
      const pid = getActiveProjectId();
      if (!pid) {
        await fileStorage.removeItem(name);
        return;
      }
      const projectKey = `_p/${pid}/${storeName}`;
      await fileStorage.removeItem(projectKey);
    },
  };
}

// ==================== Studio Workflow Sharded Storage ====================

type SplitTouchedFile = { key: string; before: string | null };

/**
 * split 保存中断后的还原:逆序把动过的文件放回写之前的样子(原先有文件的按读取时留下的
 * 原文写回,原先没有的移除)。逐个尝试,某个还原失败不影响其余;返回未能还原的键,由调用方
 * 汇总成失败提示。还原失败只记录、不向上抛,原错误由调用方照旧抛出。
 * 字节口径:主进程每次落盘都过 normalizeStoredJson 重排,所以盘上已是规范格式的文件逐字节
 * 相同;旧格式文件内容相同、字节变成规范格式(与它被成功保存一次的结果一致)。
 */
async function restoreSplitFiles(
  touched: readonly SplitTouchedFile[],
  disk: Map<string, string | null>,
  storeName: string,
  error: unknown,
): Promise<string[]> {
  const unrestored: string[] = [];
  for (const { key, before } of [...touched].reverse()) {
    // 无论这次还原成没成,该文件的还原基准都回到写之前:之后再中断仍朝这个方向还原
    disk.set(key, before);
    try {
      if (before === null) await fileStorage.removeItem(key);
      else await fileStorage.setItem(key, before);
    } catch {
      unrestored.push(key);
    }
  }
  console.error(
    `[ProjectStorage] split ${storeName} 保存中断,已还原 ${touched.length - unrestored.length}/${touched.length} 个文件` +
    (unrestored.length > 0 ? `,未能还原:${unrestored.join(", ")}` : '') + `:${String(error)}`,
  );
  return unrestored;
}

/** manifest 里的磁盘文件名（含 .json）→ fileStorage 虚拟键（IPC 层会再补 .json）。 */
export function createSplitStorage<T = unknown>(
  storeName: string,
  splitFn: SplitFn<T>,
  mergeFn: MergeFn<T>,
  sharingKey?: 'shareCharacters' | 'shareScenes' | 'shareMedia',
): StateStorage {
  /**
   * disk:读取时各文件的原始字节(没有文件=null),键=fileStorage 键。
   * 写循环只写这里登记过的键,保存中断时据此还原。
   */
  type Scope = {
    pid: string; mode: string; projects: Map<string, T | null>; shared: boolean; sharedBase: T | null;
    disk: Map<string, string | null>;
  };
  let scope: Scope | null = null;
  let generation = 0;
  let readInFlight: { name: string; pid: string; mode: string; promise: Promise<string | null> } | null = null;
  const mode = () => sharingKey && getResourceSharing()[sharingKey] ? 'all' : 'own';
  const decode = (raw: string) => {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') throw new Error(`资源文件格式无效：${storeName}`);
    return { state: (parsed.state ?? parsed) as T, version: parsed.version ?? 0 };
  };
  // Other projects retain their own selection/settings; only resource arrays change.
  const preserveMetadata = (next: T, previous: T | null): T => {
    if (!previous) return next;
    const arrays = Object.fromEntries(Object.entries(next as object).filter(([, value]) => Array.isArray(value)));
    return { ...previous, ...arrays };
  };
  return {
    getItem: async function readItem(name: string, scopeRetries = 0): Promise<string | null> {
      if (!useProjectStore.persist.hasHydrated()) {
        await new Promise<void>((resolve) => {
          const unsub = useProjectStore.persist.onFinishHydration(() => { unsub(); resolve(); });
        });
      }
      const pid = getActiveProjectId();
      const currentMode = mode();
      if (!pid) {
        ++generation;
        scope = null;
        readInFlight = null;
        return fileStorage.getItem(name);
      }
      if (readInFlight?.name === name && readInFlight.pid === pid && readInFlight.mode === currentMode) {
        return readInFlight.promise;
      }
      const epoch = ++generation;
      scope = null;
      const promise = (async () => {
        const loaded: Scope = { pid, mode: currentMode, projects: new Map(), shared: false, sharedBase: null, disk: new Map() };
        try {
          const raw = await fileStorage.getItem(`_p/${pid}/${storeName}`);
          loaded.disk.set(`_p/${pid}/${storeName}`, raw);
          let current: T | null = null;
          let legacyState: T | null = null;
          let version = 0;
          if (raw !== null) {
            const decoded = decode(raw); current = decoded.state; version = decoded.version;
          } else {
            const legacy = await fileStorage.getItem(name);
            if (legacy !== null) {
              const decoded = decode(legacy); version = decoded.version;
              legacyState = decoded.state;
              current = splitFn(decoded.state, pid).projectData;
              // Keep legacy shared data only when that scope is actually visible.
              if (currentMode !== 'own') loaded.sharedBase = splitFn(decoded.state, pid).sharedData;
            }
          }
          loaded.projects.set(pid, current);
          let merged: T = mergeFn(null, null);
          if (currentMode === 'all') {
            for (const otherPid of getAllProjectIds()) {
              if (otherPid === pid) continue;
              try {
                const otherRaw = await fileStorage.getItem(`_p/${otherPid}/${storeName}`);
                loaded.disk.set(`_p/${otherPid}/${storeName}`, otherRaw);
                const other = otherRaw === null ? (legacyState === null ? null : splitFn(legacyState, otherPid).projectData) : decode(otherRaw).state;
                loaded.projects.set(otherPid, other);
                clearPersistenceFailure(`split-read:${storeName}:${otherPid}`);
                merged = mergeFn(other, merged);
              } catch (error) {
                reportPersistenceFailure({ key: `split-read:${storeName}:${otherPid}`, operation: 'read', message: `资源未加载，已保护原文件：${storeName}/${otherPid}（${String(error)}）` });
              }
            }
          }
          if (currentMode !== 'own') {
            try {
              const sharedRaw = await fileStorage.getItem(`_shared/${storeName}`);
              loaded.disk.set(`_shared/${storeName}`, sharedRaw);
              const shared = sharedRaw === null ? loaded.sharedBase : decode(sharedRaw).state;
              loaded.sharedBase = shared; loaded.shared = true;
              clearPersistenceFailure(`split-read:${storeName}:shared`);
              // Preserve established ordering: shared, other projects, current.
              merged = mergeFn(merged, shared);
            } catch (error) {
              reportPersistenceFailure({ key: `split-read:${storeName}:shared`, operation: 'read', message: `共享资源未加载，已保护原文件：${storeName}（${String(error)}）` });
            }
          }
          merged = mergeFn(current, merged);
          if (epoch !== generation || pid !== getActiveProjectId() || currentMode !== mode()) {
            // Disk discovery/settings hydration can change the initial scope without
            // issuing a newer store hydration. Read that scope once, never reuse
            // the old payload or retry an explicitly superseded request.
            if (epoch === generation && scopeRetries === 0) return readItem(name, 1);
            throw new Error(`资源加载期间项目或共享设置已变化，请重新加载（${storeName}: request=${epoch}/${generation}, project=${pid}/${getActiveProjectId()}, sharing=${currentMode}/${mode()}）`);
          }
          scope = loaded;
          clearPersistenceFailure(`split-read:${storeName}:${pid}`);
          return JSON.stringify({ state: merged, version });
        } catch (error) {
          if (epoch === generation) reportPersistenceFailure({ key: `split-read:${storeName}:${pid}`, operation: 'read', message: `资源读取失败，已阻止覆盖：${storeName}/${pid}（原因：${persistenceFailureReason(error)}）` });
          throw error;
        }
      })();
      const flight = { name, pid, mode: currentMode, promise };
      readInFlight = flight;
      try {
        return await promise;
      } finally {
        if (readInFlight === flight) readInFlight = null;
      }
    },
    setItem: (name: string, value: string): Promise<void> => {
      const pid = getActiveProjectId();
      const captured = scope;
      const epoch = generation;
      return persistWithStatus(`split:${storeName}`, async () => {
        if (!pid) { await fileStorage.setItem(name, value); return; }
        if (!captured || captured.pid !== pid || captured.mode !== mode() || epoch !== generation || captured !== scope || getActiveProjectId() !== pid) {
          throw new Error(`资源范围已变化或尚未加载，已阻止保存：${storeName}`);
        }
        const { state, version } = decode(value);
        const assertScope = () => {
          if (captured !== scope || epoch !== generation || getActiveProjectId() !== pid || captured.mode !== mode()) {
            throw new Error(`资源保存期间范围已变化，已停止后续写入：${storeName}`);
          }
        };
        // 一轮没写完(某个目标写失败,或范围中断)就把动过的文件还原成写之前的样子,不留
        // 「前面几个项目已是新、后面还是旧」。先登记再写:落了盘之后才报错的那次也在还原之列。
        const touched: SplitTouchedFile[] = [];
        const saveFile = async (key: string, content: string): Promise<void> => {
          touched.push({ key, before: captured.disk.get(key) ?? null });
          await fileStorage.setItem(key, content);
          captured.disk.set(key, content);
        };
        try {
          for (const [projectId, previous] of captured.projects) {
            assertScope();
            if (!getAllProjectIds().includes(projectId) && projectId !== pid) continue;
            const { projectData } = splitFn(state, projectId);
            const data = projectId === pid ? projectData : preserveMetadata(projectData, previous);
            await saveFile(`_p/${projectId}/${storeName}`, JSON.stringify({ state: data, version }));
          }
          if (captured.shared) {
            assertScope();
            const { sharedData } = splitFn(state, pid);
            await saveFile(`_shared/${storeName}`, JSON.stringify({ state: preserveMetadata(sharedData, captured.sharedBase), version }));
          }
        } catch (error) {
          const unrestored = await restoreSplitFiles(touched, captured.disk, storeName, error);
          if (unrestored.length > 0) {
            reportPersistenceFailure({
              key: `split-rollback:${storeName}`, operation: 'write',
              message: `资源保存中断，且以下文件未能还原，可能停在半新状态：${unrestored.join('、')}`,
            });
          }
          throw error;
        }
        clearPersistenceFailure(`split-rollback:${storeName}`);
      });
    },
    removeItem: async (name: string): Promise<void> => {
      const pid = getActiveProjectId();
      await fileStorage.removeItem(pid ? `_p/${pid}/${storeName}` : name);
    },
  };
}

export type ProjectFilesTextBridge = {
  writeText?: (key: string, value: string) => Promise<unknown>;
  readText?: (payload: { projectId: string; relativePath: string }) =>
    Promise<{ success?: boolean; text?: string; error?: string } | string | null>;
};


export async function loadStudioChapterWorkspace(
  pid: string,
  chapterId: string,
): Promise<{ novelChapter: unknown; domains: Record<string, unknown[]>; windowRead?: StudioWorkflowWindowReadResponse } | null> {
  if (!isSafeProjectId(pid)) return null;
  const windowRead = await readStudioWorkflowWindowFromMain(pid, chapterId);
  if (windowRead !== undefined) {
    if (windowRead.value === null) throw new Error(`studio-workflow 主进程窗口无目标章节: ${chapterId}`);
    // The bridge has validated the envelope and its exact target/canonical identity.
    const envelope = JSON.parse(windowRead.value) as { state: Record<string, unknown> };
    const novelChapter = (envelope.state.novelChapters as unknown[]).find((entry) => (
      entry !== null && typeof entry === 'object' && (entry as Record<string, unknown>).id === chapterId
    ));
    if (!novelChapter) throw new Error(`studio-workflow 主进程窗口无目标章节: ${chapterId}`);
    return { novelChapter, domains: envelope.state as Record<string, unknown[]>, windowRead };
  }
  const prefix = `_p/${pid}/${STUDIO_WORKFLOW_SHARD_DIR}`;
  const manifestRaw = await fileStorage.getItem(`${prefix}/manifest`);
  if (!manifestRaw) return null;
  const manifest = parseStudioWorkflowShardManifest(manifestRaw);
  if (!manifest) return null;
  const chapterShards = manifest.shards.filter((name) => name.startsWith(`chapters/${chapterId}/`));
  const sharedShards = manifest.shards.filter((name) => /-shared-\d{3}-/.test(name));
  const contents: string[] = [];
  for (const shardName of [...chapterShards, ...sharedShards]) {
    const raw = await fileStorage.getItem(`${prefix}/${shardName.replace(/\.json$/, "")}`);
    if (typeof raw !== 'string') {
      throw new Error(`studio-workflow 登记分片缺失: ${shardName}`);
    }
    contents.push(raw);
  }
  if (contents.length === 0) return null;
  const merged = mergeStudioWorkflowShards(contents);
  return {
    novelChapter: (merged.state.novelChapters as unknown[] | undefined)?.[0] ?? null,
    domains: merged.state as Record<string, unknown[]>,
  };
}

/** 共享条目判定（switchChapter 保留无章归属条目用） */
export function isSharedDomainItem(domainKey: string, item: unknown, state: Record<string, unknown>): boolean {
  return chapterKeyOfDomainItem(domainKey, item, buildAttributionContextFromState(state)) === null;
}

export { isFullNovelChapter };


export type { MergeFn, SplitFn } from "./storage-project-sharded";
export { __resetModuleStorageWriteLockForTests } from "./storage-project-sharded";
export { createStudioWorkflowShardedStorage, createStudioWorkflowWindowReadSource, ensureBackupsReadme, ensureProjectRootReadme, ensureReadmeMatches, ensureStudioWorkflowReadme } from "./storage-project-sharded";
