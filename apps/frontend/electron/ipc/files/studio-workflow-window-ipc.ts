import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { readStudioWorkflowWindow } from "../../storage/studio-workflow-read-window";
import type { StudioWorkflowWindowReadRequest } from "../../../types/studio-workflow-window";
import { requireStudioWorkflowMainOwner } from "./studio-workflow-owner";
import type { StudioWorkflowMainSaveService } from "../../storage/studio-workflow-main-save";
import type { StudioWorkflowWindowSaveQuery, StudioWorkflowWindowSaveRequest } from "../../../types/studio-workflow-window";

export interface RegisterStudioWorkflowWindowIpcContext {
  allLocations: () => Record<string, string>;
  getWindow: () => BrowserWindow | null | undefined;
  saveService?: StudioWorkflowMainSaveService;
}

/** A read packet is scoped to this exact main window/frame/URL, not another app window. */
export function registerStudioWorkflowWindowIpcHandlers(context: RegisterStudioWorkflowWindowIpcContext): void {
  ipcMain.handle("studio-workflow-read-window", (event: IpcMainInvokeEvent, request: unknown) => {
    const owner = requireStudioWorkflowMainOwner(event, context.getWindow);
    if (context.saveService) return context.saveService.read(request as StudioWorkflowWindowReadRequest, owner);
    // The pure reader validates every request field before project admission/disk I/O.
    const response = readStudioWorkflowWindow(request as StudioWorkflowWindowReadRequest, context.allLocations);
    if (!owner.isCurrent()) throw new Error("Main-window sender or frame changed during read");
    return response;
  });
  ipcMain.handle("studio-workflow-save-window", (event: IpcMainInvokeEvent, request: unknown) => {
    const owner = requireStudioWorkflowMainOwner(event, context.getWindow);
    if (!context.saveService) throw new Error("Studio-workflow whole-save service is unavailable");
    return context.saveService.save(request as StudioWorkflowWindowSaveRequest, owner);
  });
  ipcMain.handle("studio-workflow-save-status", (event: IpcMainInvokeEvent, request: unknown) => {
    const owner = requireStudioWorkflowMainOwner(event, context.getWindow);
    if (!context.saveService) throw new Error("Studio-workflow whole-save service is unavailable");
    return context.saveService.query(request as StudioWorkflowWindowSaveQuery, owner);
  });
}
