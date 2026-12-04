import readmeTemplate from '@/assets/docs/studio-workflow/README.md?raw';
import { isSafeProjectId, getActiveProjectId, type ProjectFilesTextBridge } from "./project-storage";
import projectReadmeTemplate from '@/assets/docs/project/README.md?raw';
import backupsReadmeTemplate from '@/assets/docs/backups/README.md?raw';
import { fileStorage, writeFileStorageItem } from "./indexed-db-storage";
import { clearPersistenceFailure, reportPersistenceFailure } from "./persistence-status";
import { STUDIO_WORKFLOW_SHARD_DIR, StudioWorkflowDomainGeneration, StudioWorkflowShardManifest, md5Utf8, mergeStudioWorkflowShards, parseStudioWorkflowShardManifest, planStudioWorkflowShards } from "./studio-workflow-shards";
import { createStorageWriteLock, type StorageLockBridge } from "./storage-write-lock";
import { useProjectStore } from "@/stores/project/project-store";
import type { StateStorage } from "zustand/middleware";
import type { StudioWorkflowWindowReadResponse } from "@/types/studio-workflow-window";
import { isAcceptedStudioWorkflowWindowRead, readStudioWorkflowWindowFromMain } from "./studio-workflow-window-bridge";
import { submitStudioWorkflowWindowSave } from "./studio-workflow-window-save-bridge";
import { retainStudioWorkflowWindowShardReferences } from "./studio-workflow-window-plan";

/**
 * 工作室工作流分片存储引擎——createStudioWorkflowShardedStorage 与分片键/写串行/代际抽取私有工具及 README 守护族。深网专批矩阵驱动,体逐字保留。
 */
function shardFileKeyPrefix(pid: string): string {
  return `_p/${pid}/${STUDIO_WORKFLOW_SHARD_DIR}`;
}

/**
 * 项目写锁(D41 10-20 多实例互踩事故定谳):**进程级单例**——同进程所有适配器
 * 实例=同一 App 实例语义,共享持锁状态/心跳(工厂级会造成同进程自相残杀)。
 * 按项目分键;桥缺席自动 fail-open(单测环境旧行为不变);读路径零拦截。
 */
const moduleStorageWriteLock = createStorageWriteLock(
  () => (typeof window !== "undefined" ? (window.projectFiles as unknown as StorageLockBridge | undefined) : undefined),
);

/** 测试隔离钩子:复位模块写锁持态(生产勿用) */
export async function __resetModuleStorageWriteLockForTests(): Promise<void> {
  await moduleStorageWriteLock.releaseAll();
}

function shardKeyForFile(pid: string, shardFileName: string): string {
  return `${shardFileKeyPrefix(pid)}/${shardFileName.replace(/\.json$/, "")}`;
}

async function fileStorageKeyExists(key: string): Promise<boolean> {
  const bridge = typeof window !== 'undefined' ? window.fileStorage : undefined;
  if (bridge?.exists) {
    try {
      return await bridge.exists(key);
    } catch {
      // falls through to content probe
    }
  }
  return Boolean(await fileStorage.getItem(key));
}

/**
 * 串行化分片写入：zustand persist 的相邻 setItem 可能交叠。分片+manifest 是
 * 多文件一代写入，必须整代完成后才进入下一代，否则 manifest 会指向混合代分片。
 */
function createWriteSerializer(): (action: () => Promise<void>) => Promise<void> {
  let tail: Promise<void> = Promise.resolve();
  return (action) => {
    const run = tail.then(action, action);
    tail = run.catch(() => undefined);
    return run;
  };
}

// 同进程适配器共享写锁所有者，但同项目的完整保存仍须互斥。
const projectWriteTails = new Map<string, Promise<void>>();

async function serializeProjectWrite(pid: string, action: () => Promise<void>): Promise<void> {
  const run = (projectWriteTails.get(pid) ?? Promise.resolve()).then(action);
  const tail = run.catch(() => undefined);
  projectWriteTails.set(pid, tail);
  try {
    await run;
  } finally {
    if (projectWriteTails.get(pid) === tail) projectWriteTails.delete(pid);
  }
}

/**
 * Creates a StateStorage for the studio-workflow store that persists the
 * envelope as ≤512KB domain shards under `_p/{pid}/studio-workflow/`
 * (manifest-driven), falling back to the legacy single file while a project
 * has not been migrated yet.
 *
 * - getItem: manifest 存在 → 按 manifest 合并分片；任一分片缺失/损坏 → 回退
 *   项目级旧单文件 → 根级 legacy 键（与 createProjectScopedStorage 相同链路）
 * - setItem: 拆片写入（单条超限独占一片，绝不截断）→ manifest 最后原子换新 →
 *   旧单文件改名 `studio-workflow-store.bak-sharded-<ts>` 保留 → 清理未列出孤儿
 *   （只挪不删：改名进 `backups/store/shard-trash/<ts>/`，保持分片目录内的相对路径）
 */
/** 增量写缓存：上一代分片（按 pid 隔离）。文件名含内容指纹且比对到内容串，未变分片零重写。 */
interface PreviousShardGeneration {
  pid: string;
  manifest: StudioWorkflowShardManifest;
  filesByName: Map<string, string>;
}

/** project-store 水合等待上限：其持久层缺席/水合异常时 onFinishHydration 永不回调，
 *  死等会把 getItem 挂死 → hasHydrated 恒 false → 水合守卫恒拒整会话保存 */
const PROJECT_HYDRATION_WAIT_TIMEOUT_MS = 10_000;

/** 仅运行时读凭证；不进入信封/分片，也不接受 payload 自报项目归属。 */
export interface StudioWorkflowReadSource {
  readonly projectId: string | null;
  readonly generation: number;
  readonly kind: 'pending' | 'project-shards' | 'project-legacy' | 'empty' | 'root-legacy' | 'damaged-preview' | 'no-project';
  readonly windowRead?: StudioWorkflowWindowReadResponse;
}

// 同生产回调可被不同适配器实例引用；全模块单调读代防实例间序号碰撞。
let studioWorkflowReadGeneration = 0;
const studioWorkflowReadSources = new WeakSet<object>();

/** Switch consumers may mint only from the bridge's detached, admitted packet. */
export function createStudioWorkflowWindowReadSource(response: StudioWorkflowWindowReadResponse): StudioWorkflowReadSource {
  if (!isAcceptedStudioWorkflowWindowRead(response)) throw new Error('Unaccepted studio main window response');
  const source: StudioWorkflowReadSource = Object.freeze({
    projectId: response.projectId,
    generation: ++studioWorkflowReadGeneration,
    kind: response.kind,
    windowRead: response,
  });
  studioWorkflowReadSources.add(source);
  return source;
}

export function createStudioWorkflowShardedStorage(
  storeName: string,
  options: {
    /** live state 注入（studio-store 传延迟求值 getter，避免反向 import 成环） */
    getLiveState?: () => unknown;
    /** 每 N 次保存强制全量自愈（默认 50；测试可覆写） */
    fullSaveEvery?: number;
    /** 测试/重置专用：允许空工作区覆写非空磁盘分片库（默认拒绝） */
    allowEmptyOverwrite?: boolean;
    /** 水合状态注入（studio-store 传延迟求值 getter）：false=setItem 拒写，
     *  防启动/切项目 rehydrate 窗口内 UI 触发的盲写（空态+误建 free 图会把
     *  manifest.chapterIndex/activeChapterId 写空 → 项目索引全丢） */
    isHydrated?: () => boolean;
    /** 水合守卫拒写时通知（studio-store 布防水合后补存用）：拒写本身仍 fail-closed
     *  丢弃本次写（窗口期 value 是合并前快照，延后写=盲覆写），回调只负责让 store
     *  在水合完成后用合并态强制再存一次——zustand 置位后不会自动补存，不布防则
     *  窗口期存活于合并态的编辑要等下一次 setState 才落盘，之前退出即丢 */
    onHydrationSaveDropped?: (source?: StudioWorkflowReadSource) => void;
    /** 生产 Studio 注入；旧通用适配器不启用来源准入。 */
    onReadSource?: (source: StudioWorkflowReadSource) => void;
    getReadOwnership?: () => {
      memory: StudioWorkflowReadSource | null;
      read: StudioWorkflowReadSource | null;
    };
  } = {},
): StateStorage {
  const serializeWrite = createWriteSerializer();
  let latestReadGeneration = 0;
  let latestWindowRead: StudioWorkflowWindowReadResponse | undefined;
  let previousGeneration: PreviousShardGeneration | null = null;
  // CPU 增量缓存（08-18 store-cpu-incremental）：域级复用按 pid 隔离；条目 WeakMap 跨 pid 安全
  const itemCache = new WeakMap<object, string>();
  let domainCache: Map<string, StudioWorkflowDomainGeneration> | null = null;
  let domainCachePid: string | null = null;
  let saveCounter = 0;
  let lastVersion: number | null = null;
  // 内存护栏:previousGeneration/domainCache 是「上一代整串分片」的强引用。
  // store 越大(工作流/分镜/材料累积),这两个缓存驻留的字符串越大;
  // 周期性硬重置强制丢弃整代,让 GC 能收走上代字符串(增量写会退化为全量
  // 一次,代价是一次性 IO,换来堆不单边驻留)。
  const CACHE_HARD_RESET_EVERY = 100;
  // 部分水合只供预览；按项目保留写阻断，直到该项目完整重读。
  const damagedProjects = new Set<string>();
  const damageKey = (pid: string) => `read:${shardFileKeyPrefix(pid)}`;
  const markReadDamage = (pid: string) => {
    damagedProjects.add(pid);
    reportPersistenceFailure({ key: damageKey(pid), operation: 'read', message: '工作流存盘读取不完整，已阻止覆盖。' });
  };
  const clearReadDamage = (pid: string) => {
    damagedProjects.delete(pid);
    clearPersistenceFailure(damageKey(pid));
  };
  // 裸 process.env 在 dev 渲染层不存在（vite 不注入 process，生产构建期被整体替换）
  // → 适配器创建即抛 ReferenceError → zustand persist 静默失忆（dev 项目加载为空，
  // 2026-08-25 实证）。运行时探测，dev 缺 process 时走默认值。
  const shardEnv = typeof process !== 'undefined' ? (process.env?.MYSTUDIO_SHARD_FULL_SAVE_EVERY ?? '') : '';
  const envFullSaveEvery = Number.parseInt(shardEnv, 10);
  const fullSaveEvery = options.fullSaveEvery ?? (Number.isFinite(envFullSaveEvery) ? envFullSaveEvery : 50);

  /**
   * 1114 章序修复：水合侧章序键——entry.index 数值优先，缺失时从 id 解析数字
   * (chapter-001→1)，均不可得排尾(Array.sort 稳定，保原相对序)。manifest.chapterIndex
   * 的物理数组序历史上已乱(保存链恒抄内存序，乱序自固化，用户实报三处章节下拉乱序)，
   * 且 novelChapters 数组序被切章上一章/前情上下文/第N共M序号/管线迭代序多处当语义用——
   * 读侧排序=唯一正序入口；保存按内存序回写，下次保存自然把 manifest 写正(自愈，零迁移)。
   */
  const hydratedChapterOrder = (chapter: unknown): number => {
    if (chapter && typeof chapter === "object") {
      const record = chapter as Record<string, unknown>;
      if (typeof record.index === "number" && Number.isFinite(record.index)) {
        return record.index;
      }
      if (typeof record.id === "string") {
        const fromId = Number.parseInt(record.id.match(/(\d+)/)?.[1] ?? "", 10);
        if (Number.isFinite(fromId)) return fromId;
      }
    }
    return Number.POSITIVE_INFINITY;
  };

  const readMergedShards = async (pid: string, onMissing: () => void): Promise<string | null> => {
    const manifestRaw = await fileStorage.getItem(`${shardFileKeyPrefix(pid)}/manifest`);
    if (manifestRaw === null) return null;
    const manifest = parseStudioWorkflowShardManifest(manifestRaw);
    if (!manifest) {
      throw new Error('studio-workflow manifest 无法解析');
    }
    if (manifest.chapterIndex !== undefined) {
      // 窗口化 v1 读：只读项目级分片 + 激活章分片（启动 O(窗口)，与总章数无关）
      const active = typeof manifest.activeChapterId === 'string' && manifest.activeChapterId
        ? manifest.activeChapterId
        : manifest.chapterIndex.find((entry) => typeof entry.id === 'string')?.id ?? null;
      const wanted = manifest.shards.filter((shardName) => {
        if (!shardName.startsWith('chapters/')) return true;
        return shardName.split('/')[1] === active;
      });
      const contents: string[] = [];
      for (const shardName of wanted) {
        const raw = await fileStorage.getItem(shardKeyForFile(pid, shardName));
        if (typeof raw !== 'string') {
          // 仍允许预览可读分片；该项目不得用部分态发布新清单。
          onMissing();
          console.warn(`[StudioWorkflowShardedStorage] 分片缺失，跳过（部分态水合）: ${shardName}`);
          continue;
        }
        contents.push(raw);
      }
      const merged = mergeStudioWorkflowShards(contents);
      const mergedChapters = merged.state.novelChapters;
      const novelChapters = manifest.chapterIndex.map((entry) => {
        if (entry.id === active && Array.isArray(mergedChapters)) {
          const full = mergedChapters.find((chapter) => (
            chapter && typeof chapter === 'object' && (chapter as Record<string, unknown>).id === active
          ));
          if (full) return full;
        }
        return entry;
      });
      // 1114 章序修复：chapterIndex 物理序不可信，水合产出前按章号数值排一次
      novelChapters.sort((left, right) => hydratedChapterOrder(left) - hydratedChapterOrder(right));
      // activeChapterId 必须放进 state——zustand persist 只 merge 信封的 state，顶层附加键会被丢弃
      return JSON.stringify({
        state: { ...merged.state, novelChapters, activeChapterId: active },
        version: manifest.version,
      });
    }
    const contents: string[] = [];
    for (const shardName of manifest.shards) {
      const raw = await fileStorage.getItem(shardKeyForFile(pid, shardName));
      if (typeof raw !== 'string') {
        onMissing();
        console.warn(`[StudioWorkflowShardedStorage] 分片缺失，跳过（部分态水合）: ${shardName}`);
        continue;
      }
      contents.push(raw);
    }
    const merged = mergeStudioWorkflowShards(contents);
    // 1114 章序修复：无 chapterIndex 的旧版 manifest 同类乱序风险，合并态同排序
    if (Array.isArray(merged.state.novelChapters)) {
      (merged.state.novelChapters as unknown[]).sort(
        (left, right) => hydratedChapterOrder(left) - hydratedChapterOrder(right),
      );
    }
    return JSON.stringify({ state: merged.state, version: manifest.version });
  };

  /** getItem 主体（薄壳见下）：超时护栏+分片合并+旧单文件回退全链 */
  const readItem = async (name: string): Promise<string | null> => {
    const generation = ++studioWorkflowReadGeneration;
    latestReadGeneration = generation;
    let pid = getActiveProjectId();
    const publishSource = (kind: StudioWorkflowReadSource['kind'], windowRead?: StudioWorkflowWindowReadResponse) => {
      const source: StudioWorkflowReadSource = Object.freeze({ projectId: pid, generation, kind, ...(windowRead ? { windowRead } : {}) });
      studioWorkflowReadSources.add(source);
      if (generation === latestReadGeneration) options.onReadSource?.(source);
    };
    const finishRead = (kind: StudioWorkflowReadSource['kind'], value: string | null, windowRead?: StudioWorkflowWindowReadResponse) => {
      if (generation === latestReadGeneration) latestWindowRead = windowRead;
      publishSource(kind, windowRead);
      return value;
    };
    // 首个 await 前即令同项目旧异步读回失效；project-store 等待后再确认实际路由。
    publishSource('pending');
    // 等待 project-store 完成 rehydration，确保拿到正确的 activeProjectId。
    // 超时护栏（11-04）：死等会让本读挂死 → zustand 水合不完成 → hasHydrated
    // 恒 false → 水合守卫恒拒整会话保存。
    const projectPersist = useProjectStore.persist;
    if (projectPersist?.hasHydrated && !projectPersist.hasHydrated()) {
      let unsubFinish: (() => void) | undefined;
      try {
        await Promise.race([
          new Promise<void>((resolve) => {
            unsubFinish = projectPersist.onFinishHydration(() => {
              resolve();
            });
          }),
          new Promise<void>((resolve) => setTimeout(resolve, PROJECT_HYDRATION_WAIT_TIMEOUT_MS)),
        ]);
      } finally {
        // 超时胜出时清掉挂着的监听（zustand 的 unsub 是 Set.delete，重复调安全）
        unsubFinish?.();
      }
    }

    const resolvedPid = getActiveProjectId();
    if (pid !== resolvedPid) {
      pid = resolvedPid;
      publishSource('pending');
    }
    if (!pid) {
      console.warn(`[StudioWorkflowShardedStorage] No activeProjectId, falling back to legacy key: ${name}`);
      try {
        return finishRead('no-project', await fileStorage.getItem(name));
      } catch (error) {
        console.error('[StudioWorkflowShardedStorage] 旧单文件读取失败，按空工作区预览:', error);
        return finishRead('no-project', null);
      }
    }
    const markCurrentReadDamage = () => {
      if (generation === latestReadGeneration) markReadDamage(pid!);
    };
    const clearCurrentReadDamage = () => {
      if (generation === latestReadGeneration) clearReadDamage(pid!);
    };

    try {
      const windowRead = await readStudioWorkflowWindowFromMain(pid);
      if (windowRead !== undefined) {
        clearCurrentReadDamage();
        return finishRead(windowRead.kind, windowRead.value, windowRead);
      }
    } catch (error) {
      markCurrentReadDamage();
      publishSource('damaged-preview');
      throw error;
    }

    let missing = false;
    let noManifest = false;
    try {
      const merged = await readMergedShards(pid, () => {
        if (!missing) markCurrentReadDamage();
        missing = true;
      });
      if (missing) {
        const legacySnapshot = await fileStorage.getItem(`_p/${pid}/${storeName}`);
        if (legacySnapshot) JSON.parse(legacySnapshot);
        return finishRead('damaged-preview', legacySnapshot || merged);
      }
      if (merged !== null) {
        clearCurrentReadDamage();
        return finishRead('project-shards', merged);
      }
      noManifest = true;
    } catch (error) {
      markCurrentReadDamage();
      console.error('[StudioWorkflowShardedStorage] 分片读取失败，回退旧单文件:', error);
    }

    try {
      const projectData = await fileStorage.getItem(`_p/${pid}/${storeName}`);
      const legacy = projectData || await fileStorage.getItem(name) || null;
      if (noManifest) {
        if (legacy) JSON.parse(legacy);
        clearCurrentReadDamage();
      }
      const kind = projectData ? (noManifest ? 'project-legacy' : 'damaged-preview')
        : legacy ? 'root-legacy' : noManifest ? 'empty' : 'damaged-preview';
      return finishRead(kind, legacy);
    } catch (error) {
      markCurrentReadDamage();
      console.error('[StudioWorkflowShardedStorage] 旧单文件读取失败，按空工作区预览:', error);
      return finishRead('damaged-preview', null);
    }
  };

  return {
    getItem: readItem,

    setItem: async (name: string, value: string): Promise<void> => {
      const dataProjectId = extractStudioWorkflowDataProjectId(value);
      const routerPidAtSubmission = getActiveProjectId();
      const ownership = options.getReadOwnership?.();
      if (!ownership && !dataProjectId && !routerPidAtSubmission) {
        // 旧通用无项目路径不求值生产水合 getter，保留根键保存兼容性。
        await fileStorage.setItem(name, value);
        return;
      }
      const submittedReadSource = ownership?.read ?? undefined;
      if (ownership) {
        const { memory, read } = ownership;
        // 来源准入独立于磁盘清单与 allowEmptyOverwrite；拒写仍为 fulfilled-drop。
        const trustedMemory = memory && studioWorkflowReadSources.has(memory)
          && (memory.kind === 'project-shards' || memory.kind === 'project-legacy' || memory.kind === 'empty');
        const trustedRead = read && studioWorkflowReadSources.has(read);
        if (!trustedMemory || !trustedRead || !routerPidAtSubmission
          || memory.projectId !== routerPidAtSubmission || read.projectId !== routerPidAtSubmission
          || (dataProjectId !== null && dataProjectId !== memory.projectId)) return;
      }
      const submittedBeforeHydration = options.isHydrated ? !options.isHydrated() : false;
      if (ownership) {
        if (!submittedBeforeHydration && ownership.memory !== ownership.read) return;
        if (submittedBeforeHydration && !options.allowEmptyOverwrite) {
          options.onHydrationSaveDropped?.(submittedReadSource);
          return;
        }
      }
      // 已准入后固定 pid 与入参字符串；排队期间路由切换不改投递目的地。
      const pid = ownership?.memory?.projectId ?? dataProjectId ?? routerPidAtSubmission;

      if (!pid) {
        // No project active, save to legacy location
        await fileStorage.setItem(name, value);
        return;
      }

      const routerPid = getActiveProjectId();
      if (dataProjectId && routerPid && dataProjectId !== routerPid) {
        console.warn(
          `[StudioWorkflowShardedStorage] Routing mismatch for ${storeName}: data.pid=${dataProjectId.substring(0, 8)}, ` +
          `router.pid=${routerPid.substring(0, 8)}. Using data.pid to prevent cross-project overwrite.`
        );
      }

      if (damagedProjects.has(pid)) return;
      const windowRead = submittedReadSource?.windowRead ?? (!ownership ? latestWindowRead : undefined);
      if (windowRead && Object.hasOwn(windowRead, 'sourceToken')) {
        const saveFailureKey = `write:${shardFileKeyPrefix(pid)}/manifest`;
        try {
          // The helper captures the fixed payload and direct predecessor now,
          // before this first await; the main process queues the whole save.
          const saving = submitStudioWorkflowWindowSave(windowRead, value);
          await saving;
          clearPersistenceFailure(saveFailureKey);
        } catch (error) {
          reportPersistenceFailure({ key: saveFailureKey, operation: 'write', message: '工作流窗口保存未确认，请重新装载后处理冲突。' });
          throw error;
        }
        return;
      }
      // 排队及清单读取后水合可能已完成；提交时的旧快照仍不可覆写恢复态。
      await serializeWrite(() => serializeProjectWrite(pid, async () => {
        if (damagedProjects.has(pid)) return;
        // 项目写锁守卫(D41):「持锁才写」fail-closed——他例新鲜锁→拒写留痕;
        // 同进程所有适配器共享 moduleStorageWriteLock(进程=实例语义)
        const lockVerdict = await moduleStorageWriteLock.ensure(pid);
        if (!lockVerdict.ok) {
          console.error(`[StudioWorkflowShardedStorage] 拒写:项目存储写锁被他人持有(${lockVerdict.reason ?? "未知"});本实例保持只读,防止多实例互踩分片库。关闭另一实例后最多 15s 自动接管。`);
          return;
        }
        // 水合竞态守卫（fail-closed）：store 尚未完成与磁盘对齐（启动/切项目的
        // rehydrate 窗口）时，任何覆写都是在盲写未知磁盘状态——空态+误建 free 图
        // 这类保存会把 manifest.chapterIndex/activeChapterId 写空（项目 UI 空壳）。
        // 拒写无损：水合完成后下一次 setState 触发的保存会写回完整态。
        const manifestKey = `${shardFileKeyPrefix(pid)}/manifest`;
        const saveFailureKey = `write:${manifestKey}`;
        let diskManifest: StudioWorkflowShardManifest | null;
        try {
          const raw = await fileStorage.getItem(manifestKey);
          diskManifest = raw === null ? null : parseStudioWorkflowShardManifest(raw);
          if (raw !== null && !diskManifest) throw new Error('工作流清单内容异常（manifest readback invalid）');
        } catch (error) {
          reportPersistenceFailure({ key: saveFailureKey, operation: 'write', message: '无法确认现有工作流清单，未保存本次修改。' });
          console.error('[StudioWorkflowShardedStorage] 未能确认旧清单，拒绝发布新清单:', error);
          throw error;
        }
        if (damagedProjects.has(pid)) return;
        // 生产来源已在提交时准入；另一项目后发水合不能取消已固定到本项目的快照。
        // 旧通用适配器仍按原规则在发布前复核当前水合状态。
        if ((submittedBeforeHydration || (!ownership && options.isHydrated && !options.isHydrated())) && !options.allowEmptyOverwrite) {
          if (diskManifest && diskManifest.shards.length > 0) {
            console.error('[StudioWorkflowShardedStorage] 拒绝未水合覆写：store 水合未完成（启动/切项目竞态）而磁盘分片库非空(' + diskManifest.shards.length + ' 片)，本次保存丢弃' + (options.onHydrationSaveDropped ? '（已布防水合完成后自动补写合并态，属启动常态非事故）' : ''));
            options.onHydrationSaveDropped?.(submittedReadSource);
            return;
          }
        }
        saveCounter += 1;
        // 版本探针：zustand 信封为紧凑 JSON、version 位于尾部——尾部切片正则，免全量 parse 判版本
        const versionProbe = /"version":\s*(-?\d+)\s*}\s*$/.exec(value.slice(-64));
        const probedVersion = versionProbe ? Number.parseInt(versionProbe[1]!, 10) : null;
        if (probedVersion === null || probedVersion !== lastVersion) {
          // 版本变化（迁移跑过）→ 域缓存必须失效（分片内容含 version，复用会写错代）
          domainCache = null;
        }
        const forceFull = saveCounter % fullSaveEvery === 0;
        // 内存护栏:每 CACHE_HARD_RESET_EVERY 次保存硬重置增量缓存——丢弃
        // previousGeneration.filesByName + domainCache 持有的上一代整串分片,
        // 让 GC 能收走这些字符串。代价是下一次保存退化为全量写(一次性 IO),
        // 换来堆不单边驻留(内存优先于 IO,store 大时差值可达数百 MB)。
        const hardResetCaches = saveCounter % CACHE_HARD_RESET_EVERY === 0;
        if (hardResetCaches) {
          previousGeneration = null;
          domainCache = null;
        }
        const canIncremental = Boolean(options.getLiveState);
        if (canIncremental && !domainCache) domainCache = new Map();
        const domainCachePidMismatch = domainCachePid !== pid;
        if (domainCachePidMismatch) domainCache = canIncremental ? new Map() : null;
        let plan;
        try {
          plan = planStudioWorkflowShards(value, {
            getLiveState: canIncremental ? options.getLiveState : undefined,
            itemCache,
            domainCache: canIncremental && domainCache ? domainCache : undefined,
            refreshItemCache: forceFull || undefined,
            emitChapterIndex: true,
          });
          // 窗口化 v1 写：归档章分片名抄录——窗口 state 只含激活章条目，磁盘上
          // 其他章的既有分片（stamp 命名不可变）按名并入本代 manifest，孤儿清理
          // 不误删；例外=正文域（novel-chapters）重规划即让位（11-27 同章正文
          // 分片不再累积，见循环内注）
          try {
            retainStudioWorkflowWindowShardReferences(plan, diskManifest);
          } catch (error) {
            reportPersistenceFailure({ key: saveFailureKey, operation: 'write', message: '无法保留归档章节，未保存本次修改。' });
            console.error('[StudioWorkflowShardedStorage] 归档章分片名抄录失败，拒绝发布新清单:', error);
            return;
          }
        } catch (error) {
          if (diskManifest) {
            reportPersistenceFailure({ key: saveFailureKey, operation: 'write', message: '无法生成工作流分片，未保存本次修改。' });
            console.error('[StudioWorkflowShardedStorage] 分片规划失败，保留旧清单:', error);
            domainCache = null;
            return;
          }
          console.error('[StudioWorkflowShardedStorage] 分片规划失败，回退旧单文件写:', error);
          await fileStorage.setItem(`_p/${pid}/${storeName}`, value);
          previousGeneration = null;
          domainCache = null;
          return;
        }
        domainCachePid = pid;
        lastVersion = plan.manifest.version;
        if (forceFull) {
          console.warn('[StudioWorkflowShardedStorage] 周期性全量自愈保存（覆盖原地突变漂移）');
        }
        if (plan.oversizedFiles.length > 0) {
          console.warn(
            `[StudioWorkflowShardedStorage] 单条数据超过 512KB 预算，独占分片: ${plan.oversizedFiles.join(', ')}`
          );
        }

        const prefix = shardFileKeyPrefix(pid);
        // 增量写（08-18）：与上一代（同 pid）逐片比对「文件名+内容串」——未变化的
        // 分片已在新旧两代 manifest 中同名存在且内容一致，跳过重写；改一章只写
        // 该章新文件。名同内容异（指纹碰撞，概率 ~2^-32）按变更处理原地重写。
        // 应用重启/切项目后缓存为空 → 首次保存退化为全量，正确性不受影响。
        // manifest 最后原子换新——中途崩溃时旧 manifest 仍指向完整旧代。
        const previous = previousGeneration?.pid === pid && diskManifest
          && JSON.stringify(previousGeneration.manifest) === JSON.stringify(diskManifest)
          ? previousGeneration
          : null;
        try {
          for (const file of plan.files) {
            if (damagedProjects.has(pid)) return;
            if (previous && previous.filesByName.get(file.name) === file.content) continue;
            await writeFileStorageItem(shardKeyForFile(pid, file.name), file.content);
          }
          if (damagedProjects.has(pid)) return;
          const manifestContent = JSON.stringify(plan.manifest, null, 2);
          if (!diskManifest || JSON.stringify(plan.manifest) !== JSON.stringify(diskManifest)) {
            await writeFileStorageItem(manifestKey, manifestContent);
          }
        } catch (error) {
          // A manifest retry cannot run on its own after the referenced shards are recycled.
          reportPersistenceFailure({ key: saveFailureKey, operation: 'write', message: '工作流保存失败，旧清单仍保留；请在存储恢复后重新保存。' });
          console.error('[StudioWorkflowShardedStorage] 分片写入失败，未发布新清单:', error);
          throw error;
        }
        clearPersistenceFailure(saveFailureKey);
        // 内存护栏:硬重置当次不重建 previousGeneration,让上一代字符串彻底
        // 失引、GC 可回收;下次保存走全量路径(previous=null),行为仍正确。
        if (!hardResetCaches) {
          previousGeneration = {
            pid,
            manifest: plan.manifest,
            filesByName: new Map(plan.files.map((file) => [file.name, file.content])),
          };
        }

        // 旧单文件改名保留进 backups/store/（只改名不删；已改名过则为空操作）
        const legacyKey = `_p/${pid}/${storeName}`;
        try {
          if (await fileStorageKeyExists(legacyKey)) {
            const bridge = typeof window !== 'undefined' ? window.fileStorage : undefined;
            const renamed = bridge?.renameItem
              ? await bridge.renameItem(
                  legacyKey,
                  `_p/${pid}/backups/store/${storeName}.bak-sharded-${Date.now()}`,
                )
              : false;
            if (!renamed) {
              console.warn('[StudioWorkflowShardedStorage] 旧单文件改名未执行（renameItem 不可用），文件保留原位');
            }
          }
        } catch (error) {
          console.warn('[StudioWorkflowShardedStorage] 旧单文件改名失败（数据已在分片中，文件保留）:', error);
        }

        // 清理未被 manifest 列出的孤儿分片（上一代 stamp 文件；章文件在 chapters/ 子目录，
        // 用现有 listDirs+listKeys IPC 组合嵌套扫描，不新增 readdir 通道）
        try {
          const bridge = typeof window !== 'undefined' ? window.fileStorage : undefined;
          if (bridge?.listKeys && bridge?.listDirs) {
            const listed = new Set<string>(plan.manifest.shards.map((fileName) => fileName.replace(/\.json$/, '')));
            const isListed = (relativePath: string) => relativePath === 'manifest' || listed.has(relativePath);
            // 1128 存盘事故：孤儿只挪不删。改名进 backups/store/shard-trash/<时间戳>/（分片目录之外，
            // 清理器扫不到），保持分片目录内的相对路径，可原样挪回；挪不动的留原位并记错，
            // 下次保存再试——任何情况下不退回删除
            const trashPrefix = `_p/${pid}/backups/store/shard-trash/${Date.now()}`;
            const recycleOrphan = async (key: string, relativePath: string) => {
              const moved = await bridge.renameItem?.(key, `${trashPrefix}/${relativePath}`);
              if (!moved) {
                console.error(`[StudioWorkflowShardedStorage] 孤儿分片挪进回收目录失败，保留原位（下次保存重试）: ${key}`);
              }
            };
            // 整目录回收同样只挪不删：里面的分片逐个挪走，目录空了才移除；有没挪走的就整目录留着
            const recycleDir = async (dirKey: string, relativeDir: string) => {
              for (const key of await bridge.listKeys(dirKey)) {
                await recycleOrphan(key, `${relativeDir}/${key.slice(dirKey.length + 1)}`);
              }
              for (const child of await bridge.listDirs(dirKey)) {
                await recycleDir(`${dirKey}/${child}`, `${relativeDir}/${child}`);
              }
              if ((await bridge.listKeys(dirKey)).length === 0 && (await bridge.listDirs(dirKey)).length === 0) {
                await bridge.removeDir?.(dirKey);
              }
            };
            // 根层：core/materials/shared 桶等
            for (const key of await bridge.listKeys(prefix)) {
              const relativePath = key.slice(prefix.length + 1);
              if (!isListed(relativePath)) await recycleOrphan(key, relativePath);
            }
            // 子目录：只有 chapters/ 是合法目录；未引用的章目录整目录回收，已引用章目录内清孤儿
            const manifestedRelativePaths: string[] = [...listed];
            const manifestedChapters = new Set<string>(
              manifestedRelativePaths
                .filter((relativePath) => relativePath.startsWith('chapters/'))
                .map((relativePath) => relativePath.split('/')[1]),
            );
            for (const dirName of await bridge.listDirs(prefix)) {
              if (dirName !== 'chapters') {
                await recycleDir(`${prefix}/${dirName}`, dirName);
                continue;
              }
              const chaptersPrefix = `${prefix}/chapters`;
              for (const chapterId of await bridge.listDirs(chaptersPrefix)) {
                const chapterPrefix = `${chaptersPrefix}/${chapterId}`;
                if (!manifestedChapters.has(chapterId)) {
                  // 10-20 ch1 事件可观测锚:仍在章索引里的章被整目录回收必须留痕
                  // (正常仅发生在章被删除/数据治愈脚本清场;索引内的章走到这里
                  // 多半上游 manifest 丢了该章分片名,日志即取证线索)
                  const stillIndexed = Array.isArray(plan.manifest.chapterIndex)
                    && plan.manifest.chapterIndex.some((entry) => (entry as { id?: unknown })?.id === chapterId);
                  if (stillIndexed) {
                    console.warn(`[StudioWorkflowShardedStorage] 整目录回收仍在章索引的章: ${chapterId}(如非预期请查归档抄录/上游写入)`);
                  }
                  await recycleDir(chapterPrefix, `chapters/${chapterId}`);
                  continue;
                }
                for (const key of await bridge.listKeys(chapterPrefix)) {
                  const relativePath = key.slice(prefix.length + 1);
                  if (!isListed(relativePath)) await recycleOrphan(key, relativePath);
                }
              }
            }
          }
        } catch (error) {
          console.warn('[StudioWorkflowShardedStorage] 孤儿分片清理失败（不影响读取）:', error);
        }

        // 自述文档（权威模板逐字拷贝）：每次保存 md5 校验，缺失/漂移即自动覆盖修复
        // —— studio-workflow/README.md（分片目录）与项目根 README.md（全目录介绍）
        await ensureStudioWorkflowReadme(pid);
        await ensureProjectRootReadme(pid);
        await ensureBackupsReadme(pid);
      }));
    },

    removeItem: async (name: string): Promise<void> => {
      const pid = getActiveProjectId();
      if (!pid) {
        // 无项目归属的根键删除不碰分片库，无需排队；仍清本地增量缓存防跨代复用。
        previousGeneration = null;
        await fileStorage.removeItem(name);
        return;
      }
      // H2 修复（1204 深度核查）：删除与保存共用同一条队列。
      // 原实现直接逐片删除并删 manifest，若此刻有 setItem 正在逐片写（manifest 未发布），
      // 会删掉刚写入的分片，或留下无 manifest 的孤儿分片库（下次读回退 legacy → 空壳项目）。
      // 入队后：同项目的删除永远排在在途保存之后执行；previousGeneration 在真正执行时
      // 才失效，避免排队期间被在途保存重新填充成已删代的缓存。
      await serializeWrite(() => serializeProjectWrite(pid, async () => {
        previousGeneration = null;
        // 与 setItem 同口径的「持锁才删」fail-closed：他例持新鲜锁时拒绝删除并留痕，
        // 否则多实例并发下删除会与另一实例的整代写入交错。
        const lockVerdict = await moduleStorageWriteLock.ensure(pid);
        if (!lockVerdict.ok) {
          console.error(`[StudioWorkflowShardedStorage] 拒删:项目存储写锁被他人持有(${lockVerdict.reason ?? "未知"});本实例保持只读,防止多实例互踩分片库。关闭另一实例后最多 15s 自动接管。`);
          return;
        }
        const prefix = shardFileKeyPrefix(pid);
        const manifestRaw = await fileStorage.getItem(`${prefix}/manifest`);
        if (manifestRaw) {
          const manifest = parseStudioWorkflowShardManifest(manifestRaw);
          if (manifest) {
            for (const shardName of manifest.shards) {
              await fileStorage.removeItem(shardKeyForFile(pid, shardName));
            }
          }
        }
        await fileStorage.removeItem(`${prefix}/manifest`);
        const bridge = typeof window !== 'undefined' ? window.fileStorage : undefined;
        try {
          await bridge?.removeDir?.(prefix);
        } catch {
          // best-effort：逐文件删除已覆盖 manifest 记录的分片
        }
        await fileStorage.removeItem(`_p/${pid}/${storeName}`);
        await fileStorage.removeItem(name);
      }));
    },
  };
}

/** studio-workflow state 本身不含 activeProjectId；预留防御位（与其他 store 同构）。 */
function extractStudioWorkflowDataProjectId(value: string): string | null {
  try {
    const parsed = JSON.parse(value);
    const state = parsed?.state ?? parsed;
    if (state && typeof state === 'object' && isSafeProjectId(state.activeProjectId)) {
      return state.activeProjectId;
    }
  } catch {
    // fall through
  }
  return null;
}

// ==================== Split Storage ====================

/**
 * Split/merge function types for flat-array stores.
 * splitFn: takes the persisted state object and splits it into project-specific and shared parts
 * mergeFn: merges project-specific and shared data back into a single state object
 */
export type SplitFn<T = unknown> = (state: T, projectId: string) => { projectData: T; sharedData: T };
export type MergeFn<T = unknown> = (projectData: T | null, sharedData: T | null) => T;

/**
 * Creates a StateStorage that splits flat-array data between:
 * - _p/{activeProjectId}/{storeName}.json (project-specific items)
 * - _shared/{storeName}.json (shared/global items)
 * 
 * Used for stores with flat arrays that have projectId fields (media, characters, scenes).
 * 
 * @param storeName - Base name for the storage files
 * @param splitFn - Function to split state into project and shared parts
 * @param mergeFn - Function to merge project and shared parts back together
 * @param sharingKey - Optional key in resourceSharing settings to check (e.g., 'shareCharacters')
 */

function getProjectFilesBridge(): ProjectFilesTextBridge | undefined {
  return typeof window !== 'undefined'
    ? (window as { projectFiles?: ProjectFilesTextBridge }).projectFiles
    : undefined;
}

/** 模板守护通用实现：读取 relativePath，与模板逐字比对，不一致（含缺失）即覆盖。 */
export async function ensureReadmeMatches(
  pid: string,
  relativePath: string,
  template: string,
  label: string,
): Promise<void> {
  try {
    const bridge = getProjectFilesBridge();
    if (!bridge?.writeText) return;
    const existing = await bridge.readText?.({ projectId: pid, relativePath });
    const existingText = typeof existing === 'string'
      ? existing
      : existing?.success && typeof existing.text === 'string'
        ? existing.text
        : null;
    if (existingText !== null && existingText === template) return;
    if (existingText !== null) {
      console.warn(
        `[StudioWorkflowShardedStorage] ${label} 与权威模板不一致(md5: 现场=${md5Utf8(existingText)} 模板=${md5Utf8(template)})，自动覆盖修复`
      );
    }
    await bridge.writeText(`_p/${pid}/${relativePath}`, template);
  } catch (error) {
    console.warn(`[StudioWorkflowShardedStorage] ${label} 校验/修复失败（不影响数据）:`, error);
  }
}

/**
 * README.md 守护：项目 studio-workflow/ 下的自述文档必须与仓内权威模板逐字一致。
 * 每次分片保存后校验 md5——缺失或内容漂移（手改/损坏）→ 用模板覆盖修复。
 */
export async function ensureStudioWorkflowReadme(pid: string): Promise<void> {
  await ensureReadmeMatches(
    pid,
    `${STUDIO_WORKFLOW_SHARD_DIR}/README.md`,
    readmeTemplate,
    'studio-workflow/README.md',
  );
}

/**
 * 项目根 README.md 守护：全目录介绍文档（仓内权威模板 assets/docs/project/README.md），
 * 创建项目时预写、每次分片保存后校验自愈——与 studio-workflow README 同一套机制。
 */
export async function ensureProjectRootReadme(pid: string): Promise<void> {
  await ensureReadmeMatches(pid, 'README.md', projectReadmeTemplate, '项目根 README.md');
}

/**
 * backups/README.md 守护：备份统一目录的自述（分类规划表），
 * 与其他自述文档同一套机制（创建项目预写 + 每次保存校验自愈）。
 */
export async function ensureBackupsReadme(pid: string): Promise<void> {
  await ensureReadmeMatches(pid, 'backups/README.md', backupsReadmeTemplate, 'backups/README.md');
}


/**
 * 窗口化 v1：装载指定章的工作区（switchChapter 用）。
 * 读 manifest → 该章分片 + 根层 shared 桶分片 → 按域返回该章条目；
 * 返回 null=无分片布局/章无分片（调用方回退索引条目）。
 */
