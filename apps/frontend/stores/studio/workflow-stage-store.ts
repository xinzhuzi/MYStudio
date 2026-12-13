/**
 * 工作流阶段位置的小店铺(2026-12-14,E 步:切阶段不再触发整库保存)。
 *
 * 阶段位置原先是大店铺 workflowConfig 里的一个字符串,每切一次阶段就把整份店铺交给主进程做一次整库保存
 * (真实大小约 14 MB、十几秒),而盘面上真正变的只有这一个字符串。现在它单独住一个按项目分键的小存储:
 * `<项目>/store/workflow-stage.json`,虚拟键 `_p/<项目号>/workflow-stage`,内容
 * `{"state":{"activeProjectId":"<项目号>","workflowStage":"<阶段>"},"version":0}`。每切一次阶段只写这几十字节。
 *
 * 这里只有内存与读写三件事;进入项目时把阶段放回内存由大店铺水合时的 merge 负责(studio-store.ts),
 * 阶段与该项目的数据同一拍落地。
 */
import { create } from "zustand";
import { fileStorage } from "@/lib/storage/indexed-db-storage";
import { createProjectScopedStorage, getActiveProjectId } from "@/lib/storage/project-storage";
import { useProjectStore } from "@/stores/project/project-store";

export const WORKFLOW_STAGE_STORAGE_NAME = "workflow-stage";

/** 等项目库读完的上限,与大店铺读窗口同一档(10 秒):死等会把大店铺的水合一并挂死。 */
const PROJECT_HYDRATION_WAIT_TIMEOUT_MS = 10_000;

/** 阶段原值(不经 resolveVisibleWorkflowStage,读的人照旧各自解析);项目号用来判「这一份是不是现在这个项目的」。 */
type WorkflowStageState = {
  activeProjectId?: string;
  workflowStage?: string;
};

export const useWorkflowStageStore = create<WorkflowStageState>(() => ({
  activeProjectId: undefined,
  workflowStage: undefined,
}));

const stageStorage = createProjectScopedStorage(WORKFLOW_STAGE_STORAGE_NAME);

/** 写入次数。大店铺水合读盘前后各看一眼:读盘期间写过阶段,读回来的就是旧值,不能拿它盖回去。 */
let workflowStageWrites = 0;
export function workflowStageWriteCount(): number {
  return workflowStageWrites;
}

/** 写小文件。写失败由 fileStorage 统一登记进「数据未保存」横幅(可重试);这里只接住,不让它变成未处理的拒绝。 */
function persistWorkflowStage(projectId: string, stage: string): Promise<void> {
  workflowStageWrites += 1;
  return stageStorage.setItem(
    WORKFLOW_STAGE_STORAGE_NAME,
    JSON.stringify({ state: { activeProjectId: projectId, workflowStage: stage }, version: 0 }),
  ) as Promise<void>;
}

function reportWorkflowStageWriteFailure(error: unknown): void {
  console.warn("[workflow-stage] 阶段位置没有写进小存储(界面不受影响;下次进入回到上一次存下的阶段):", error);
}

/** 切阶段:立刻写小存储并更新内存。阶段没变就什么都不写;没有活动项目时只更新内存。 */
export function writeWorkflowStage(stage: string): void {
  // 项目库读完之前活动项目号是默认值,这时写会写错项目——只更新内存,不落盘
  const projectPersist = useProjectStore.persist;
  const projectId = projectPersist?.hasHydrated?.() ? getActiveProjectId() : null;
  const current = useWorkflowStageStore.getState();
  if (projectId && current.activeProjectId === projectId && current.workflowStage === stage) return;
  useWorkflowStageStore.setState({ activeProjectId: projectId ?? undefined, workflowStage: stage });
  if (!projectId) return;
  void persistWorkflowStage(projectId, stage).catch(reportWorkflowStageWriteFailure);
}

/** 只更新内存(大店铺水合时用)。 */
export function restoreWorkflowStage(projectId: string | undefined, stage: string | undefined): void {
  useWorkflowStageStore.setState({ activeProjectId: projectId, workflowStage: stage });
}

/** 把旧值写进小存储一次(小存储还没有值、大店铺存盘里带着旧值的时候);不动内存。 */
export function inheritWorkflowStage(projectId: string, stage: string): void {
  void persistWorkflowStage(projectId, stage).catch(reportWorkflowStageWriteFailure);
}

/** 等项目库读完再取活动项目号,与大店铺读窗口同一道护栏(带上限,项目库没有持久化层时不等)。 */
async function waitForProjectHydration(): Promise<void> {
  const projectPersist = useProjectStore.persist;
  if (!projectPersist?.hasHydrated || projectPersist.hasHydrated()) return;
  let unsubscribe: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve) => {
      unsubscribe = projectPersist.onFinishHydration(() => resolve());
      timer = setTimeout(resolve, PROJECT_HYDRATION_WAIT_TIMEOUT_MS);
    });
  } finally {
    unsubscribe?.();
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * 读小存储:阶段原值,或 null(没有活动项目、没有文件、文件里没有阶段、读不了、坏了)。
 * 只读项目键这一笔。读失败由 fileStorage 自己登记(全应用同一个规矩),这里当作没有值。
 * 不走 createProjectScopedStorage.getItem:它读完项目键还会再探一次迁移前的旧键(这个存储没有旧键),
 * 等项目库那一段也没有上限,而这里是在大店铺的水合里等着回来的。
 */
export async function readStoredWorkflowStage(): Promise<string | null> {
  try {
    await waitForProjectHydration();
    const projectId = getActiveProjectId();
    if (!projectId) return null;
    const raw = await fileStorage.getItem(`_p/${projectId}/${WORKFLOW_STAGE_STORAGE_NAME}`);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as { state?: { workflowStage?: unknown } } | null;
    const stage = parsed?.state?.workflowStage;
    return typeof stage === "string" ? stage : null;
  } catch (error) {
    console.warn("[workflow-stage] 阶段位置读取失败,按没有值处理:", error);
    return null;
  }
}
