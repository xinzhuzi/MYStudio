import type { BrowserWindow } from "electron";
import type { StudioWorkflowProjectGate } from "../../storage/studio-workflow-project-gate";
import { registerFileStorageIpcHandlers } from "../files/file-storage-ipc";
import { registerImageHostIpcHandlers } from "./image-host-ipc";
import { registerLocalMediaIpcHandlers } from "./local-media-ipc";
import type { DiagnosticsLogEntryInput } from "../../../types/diagnostics";

export type RegisterStorageMediaIpcHandlersContext = {
  getDataDir: () => string;
  studioWorkflowProjectGate?: StudioWorkflowProjectGate;
  getWindow?: () => BrowserWindow | null | undefined;
  getMediaRoot: () => string;
  createOperationId: (prefix: string) => string;
  writeDiagnosticsLog: (entry: DiagnosticsLogEntryInput) => void;
  readImageSource: (imageData: string) => Promise<{ buffer: Buffer; mimeType: string }>;
};

export function registerStorageMediaIpcHandlers({
  getDataDir,
  studioWorkflowProjectGate,
  getWindow,
  getMediaRoot,
  createOperationId,
  writeDiagnosticsLog,
  readImageSource,
}: RegisterStorageMediaIpcHandlersContext) {
  registerLocalMediaIpcHandlers({ getMediaRoot });
  registerImageHostIpcHandlers({
    createOperationId: () => createOperationId("image-host"),
    writeDiagnosticsLog,
    readImageSource,
  });
  registerFileStorageIpcHandlers({ getDataDir, ...(studioWorkflowProjectGate ? { studioWorkflowProjectGate } : {}), ...(getWindow ? { getWindow } : {}) });
}
