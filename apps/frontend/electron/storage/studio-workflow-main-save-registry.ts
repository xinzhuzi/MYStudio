import type { StudioWorkflowMainSaveService } from "./studio-workflow-main-save";

let service: StudioWorkflowMainSaveService | null = null;

/**
 * 主保存服务装配后的全局引用(退出前保存握手、成片登记等主进程自源写入共用)。
 * 由 main-window 的 setQuitSaveSaveService 在 main.ts 装配后回填;不改变主进程装配行。
 */
export function setStudioWorkflowMainSaveService(value: StudioWorkflowMainSaveService | null): void {
  service = value;
}

export function getStudioWorkflowMainSaveService(): StudioWorkflowMainSaveService | null {
  return service;
}
