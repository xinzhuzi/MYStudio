import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { isTrustedSenderFrame } from "../trusted-sender";
import type { StudioWorkflowSessionOwner } from "../../storage/studio-workflow-project-gate";

export type { StudioWorkflowSessionOwner } from "../../storage/studio-workflow-project-gate";

export function requireStudioWorkflowMainOwner(
  event: IpcMainInvokeEvent,
  getWindow: () => BrowserWindow | null | undefined,
): StudioWorkflowSessionOwner {
  const window = getWindow();
  const sender = event?.sender;
  const frame = event?.senderFrame;
  const url = frame?.url;
  const isCurrent = () => Boolean(window && !window.isDestroyed() && getWindow() === window &&
    window.webContents === sender && sender && !sender.isDestroyed() && frame && event.senderFrame === frame &&
    sender.mainFrame === frame && url && frame.url === url && sender.getURL() === url && isTrustedSenderFrame(event));
  if (!isCurrent() || !sender || !frame || !url) throw new Error("Untrusted main-window sender or frame");
  return { sender, frame, url, isCurrent };
}
