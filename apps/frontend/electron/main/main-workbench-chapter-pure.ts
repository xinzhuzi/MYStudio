/**
 * 工作台桥·纯判定与状态变换(P3,零 Electron/零 fs 依赖——单测直跑)。
 * AC-P3 ④ 的宿主半边机器例钉在这里:
 *  - resolveWorkbenchSaveConflict:基线过期(存盘当前 revision ≠ 打开基线)→
 *    拒且不动存盘(冲突信息可读);
 *  - applyWorkbenchSaveProject:编辑文件 state 的 create/update 分支——update
 *    走 revision 连续+身份一致+当前章节工程三重守卫,create 走 revision=1。
 */

/** 与 ipc/studio/remotion-studio-ipc 的 RemotionStudioEditingUpdateWindow 结构一致 */
export interface WorkbenchBroadcastWindow {
  isDestroyed(): boolean;
  webContents: { send: (channel: string, payload: unknown) => void };
}

/** 纯判定:存盘冲突(基线过期)→ 拒绝信息;null=放行 */
export function resolveWorkbenchSaveConflict(
  storedRevision: number | undefined,
  baseRevision: number,
): string | null {
  const stored = storedRevision ?? 0;
  if (stored !== baseRevision) {
    return `工作台基线已过期:打开时基线 revision ${baseRevision},存盘当前 revision ${stored}。请关闭工作台重新打开后再保存(本次保存未写入,存盘数据未动)`;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 编辑文件 state 的 create/update 分支(互斥锁内调用;任何拒绝都不产生写入)。 */
export function applyWorkbenchSaveProject(
  state: Record<string, unknown>,
  project: {
    id: string;
    projectId: string;
    episodeId: string;
    revision: number;
  },
  validateExisting: (value: unknown) => { success: true; value: { revision: number; projectId: string; episodeId: string } } | { success: false },
): Record<string, unknown> {
  const editingProjects = isRecord(state.editingProjects) ? { ...state.editingProjects } : {};
  const currentByEpisode = isRecord(state.currentEditingProjectIdByEpisode)
    ? { ...state.currentEditingProjectIdByEpisode } : {};
  const existing = editingProjects[project.id];
  if (existing !== undefined) {
    const validated = validateExisting(existing);
    if (!validated.success) throw new Error("工作台存盘目标工程无效,拒绝覆盖");
    if (validated.value.revision !== project.revision - 1) {
      throw new Error("工作台存盘目标已被更新或基线 revision 不连续,拒绝覆盖更新版本");
    }
    if (validated.value.projectId !== project.projectId || validated.value.episodeId !== project.episodeId) {
      throw new Error("工作台存盘目标项目/章节不一致");
    }
  } else if (project.revision !== 1) {
    throw new Error("工作台首次存盘 revision 必须为 1");
  }
  if (currentByEpisode[project.episodeId] !== undefined && currentByEpisode[project.episodeId] !== project.id) {
    throw new Error("工作台存盘目标不是当前章节工程,拒绝覆盖");
  }
  editingProjects[project.id] = project;
  currentByEpisode[project.episodeId] = project.id;
  return { ...state, editingProjects, currentEditingProjectIdByEpisode: currentByEpisode };
}
