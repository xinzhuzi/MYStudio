import { ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { readStudioWorkflowWindow } from "../../storage/studio-workflow-read-window";
import type { StudioWorkflowWindowReadRequest } from "../../../types/studio-workflow-window";
import { requireStudioWorkflowMainOwner } from "./studio-workflow-owner";
import type { StudioWorkflowMainSaveService } from "../../storage/studio-workflow-main-save";
import type { StudioWorkflowWindowSaveQuery, StudioWorkflowWindowSaveRequest } from "../../../types/studio-workflow-window";
import {
  isQuitSaveDrainReport,
  isStudioHeldDirtyNotice,
  QUIT_SAVE_HANDSHAKE_READY_IPC,
  QUIT_SAVE_HANDSHAKE_SETTLED_IPC,
  STUDIO_WORKFLOW_HELD_DIRTY_IPC,
} from "../../../types/studio-quit-save-handshake";
import type { QuitSaveHandshake } from "../../main/quit-save-handshake";

export interface RegisterStudioWorkflowWindowIpcContext {
  allLocations: () => Record<string, string>;
  getWindow: () => BrowserWindow | null | undefined;
  saveService?: StudioWorkflowMainSaveService;
}

/**
 * 退出前保存握手的通道(按窗口建):回报(invoke)、ready 与暂存通报(单向)。
 * 按 sender 找到所属窗口的那一个握手;没有(窗口已关)回 null。
 */
export interface RegisterStudioWorkflowQuitSaveIpcContext {
  getWindow: () => BrowserWindow | null | undefined;
  quitHandshake: (event: { sender: unknown }) => QuitSaveHandshake | null;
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

/**
 * 退出前保存握手的三条通道(设计 §3.1、§3.3):只认主窗口主框,载荷过形状校验,信封与凭证绝不进通道。
 * 单独一个登记函数:读/存/查三条通道的登记形状被 main-ipc-contract 测试钉着,不动它。
 */
export function registerStudioWorkflowQuitSaveIpcHandlers(context: RegisterStudioWorkflowQuitSaveIpcContext): void {
  ipcMain.handle(QUIT_SAVE_HANDSHAKE_SETTLED_IPC, (event: IpcMainInvokeEvent, report: unknown) => {
    requireStudioWorkflowMainOwner(event, context.getWindow);
    const handshake = context.quitHandshake(event);
    // 号不对的、迟到的回报由状态机忽略;形状不对的直接拒。
    if (handshake && isQuitSaveDrainReport(report)) handshake.onReport(report);
    return { accepted: Boolean(handshake) };
  });
  ipcMain.on(QUIT_SAVE_HANDSHAKE_READY_IPC, (event: IpcMainEvent) => {
    if (!trustedOwner(event, context.getWindow)) return;
    context.quitHandshake(event)?.onReady();
  });
  ipcMain.on(STUDIO_WORKFLOW_HELD_DIRTY_IPC, (event: IpcMainEvent, notice: unknown) => {
    if (!trustedOwner(event, context.getWindow) || !isStudioHeldDirtyNotice(notice)) return;
    context.quitHandshake(event)?.noteHeldDirty(notice);
  });
}

/** 单向消息(ipcMain.on)里的属主核对:不可信的帧静默丢弃,不抛——监听器里抛错会冒成主进程未捕获异常。 */
function trustedOwner(event: IpcMainEvent, getWindow: () => BrowserWindow | null | undefined): boolean {
  try {
    requireStudioWorkflowMainOwner(event as unknown as IpcMainInvokeEvent, getWindow);
    return true;
  } catch {
    return false;
  }
}
