/**
 * Config slice — 从 studio-store.ts 拆出(Child 2 R3 Step 3)。
 *
 * 模式与 material-slice 一致:导出 createConfigSliceActions(set),
 * store 创建时注入 zustand set 并展开。只操作 workflowConfig 域,无跨域依赖;
 * 唯一的例外是 workflowStage(阶段位置)——它住独立的小存储,由这里转交 workflow-stage-store。
 */
import type { StudioWorkflowConfig } from "@/types/studio";
import { writeWorkflowStage } from "./workflow-stage-store";

/** 单集参考时长上限 3 分钟（下限 1）：一切写入与水合在此归一；非法值归 undefined（渲染默认 3）。 */
export function clampEpisodeDurationMin(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.min(3, Math.round(n)) : undefined;
}

/** Config slice 契约。 */
export interface ConfigSlice {
  workflowConfig: StudioWorkflowConfig;
  setWorkflowConfig: (updates: Partial<StudioWorkflowConfig>) => void;
}

/** slice 能看到的 store 局部视图。 */
interface ConfigSliceStore {
  workflowConfig: StudioWorkflowConfig;
}

type SetFn = (
  fn: (state: ConfigSliceStore) => Partial<ConfigSliceStore>,
) => void;

/** config slice 的 action 实现。 */
export function createConfigSliceActions(set: SetFn) {
  return {
    setWorkflowConfig: (updates: Partial<StudioWorkflowConfig>): void => {
      const normalized = { ...updates };
      if ("episodeDurationMin" in normalized) {
        normalized.episodeDurationMin = clampEpisodeDurationMin(
          normalized.episodeDurationMin,
        );
      }
      // 阶段位置住按项目分键的小存储(1214 E):单独立刻存;只剩阶段时不再 set 大店铺——
      // 大店铺每次 set 都会把整份店铺交给主进程做一次整库保存,而盘面上真正变的只有这一个字符串
      const { workflowStage, ...rest } = normalized;
      if (typeof workflowStage === "string") writeWorkflowStage(workflowStage);
      if (Object.keys(rest).length === 0) return;
      set((state) => ({
        workflowConfig: {
          ...state.workflowConfig,
          ...rest,
        },
      }));
    },
  };
}
