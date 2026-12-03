// MCP probes from the application window. Renderer settings are not execution grants.
import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { isTrustedSenderFrame } from "../trusted-sender";
import {
  createMcpHostController,
  type McpHostController,
  type McpServerProbeConfig,
  type McpServerProbeReply,
} from "@rendering/plugins/mcp/mcp-host-controller";

type StdioConfig = { transport: "stdio"; command: string; args: string[]; env: Record<string, string> };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeStdio(config: Record<string, unknown>): StdioConfig | null {
  if (typeof config.command !== "string" || !config.command.trim()) return null;
  const args = config.args === undefined ? [] : config.args;
  if (!Array.isArray(args) || args.some((arg: unknown) => typeof arg !== "string")) return null;
  const env = config.env === undefined ? {} : config.env;
  if (!isRecord(env)) return null;
  const entries = Object.entries(env).sort(([left], [right]) => left.localeCompare(right));
  if (!entries.every((entry): entry is [string, string] => /^[A-Za-z_][A-Za-z_0-9]*$/.test(entry[0])
    && typeof entry[1] === "string" && !entry[1].includes("\0"))) return null;
  const command = config.command.trim();
  // One line per JSON-quoted argument; reject invisible controls that can misrepresent the prompt.
  // eslint-disable-next-line no-control-regex -- Do not allow invisible controls in the consent prompt.
  if ([command, ...args].some((part) => /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(part))) return null;
  if (JSON.stringify([command, args, entries.map(([key]) => key)]).length > 4096) return null;
  return { transport: "stdio", command, args: [...args], env: Object.fromEntries(entries) };
}

export interface RegisterMcpIpcOptions {
  controller?: McpHostController;
  getWindow: () => BrowserWindow | null | undefined;
}

export function registerMcpIpcHandlers(options: RegisterMcpIpcOptions): { dispose: () => void } {
  const controller = options.controller ?? createMcpHostController();
  const grants = new WeakMap<Electron.WebFrameMain, string>();
  const confirming = new WeakSet<Electron.WebFrameMain>();
  const trusted = (event: IpcMainInvokeEvent) =>
    options.getWindow()?.webContents === event.sender && isTrustedSenderFrame(event);

  ipcMain.handle('mcp-server-test', async (event, config: unknown): Promise<McpServerProbeReply> => {
    const frame = event.senderFrame;
    if (!frame || !trusted(event)) return { ok: false, error: "拒绝来自非应用主窗口的 MCP 请求" };
    if (!isRecord(config)) return { ok: false, error: "无效的 MCP 连接配置" };
    if (config.transport === "http" && typeof config.url === "string") {
      return controller.testConnection({ transport: "http", url: config.url, ...(config.headers === undefined ? {} : { headers: config.headers as Record<string, string> }) });
    }
    if (config.transport !== "stdio") return { ok: false, error: "无效的 MCP 连接配置" };
    const snapshot = normalizeStdio(config);
    if (!snapshot) return { ok: false, error: "本地 MCP 命令、参数或环境变量格式无效" };

    const sourceUrl = frame.url;
    const key = JSON.stringify([sourceUrl, snapshot.command, snapshot.args, snapshot.env]);
    if (grants.get(frame) !== key) {
      const window = options.getWindow();
      if (!window || !trusted(event) || confirming.has(frame)) return { ok: false, error: "无法确认本地 MCP 命令" };
      confirming.add(frame);
      grants.delete(frame);
      try {
        const names = Object.keys(snapshot.env).join(", ") || "（无）";
        const { response } = await dialog.showMessageBox(window, {
          type: "warning",
          buttons: ["允许测试", "取消"],
          cancelId: 1,
          defaultId: 1,
          noLink: true,
          message: "允许启动本地 MCP 命令？",
          detail: `命令：${JSON.stringify(snapshot.command)}\n参数：${snapshot.args.length} 项（值不显示）\n环境变量名称：${names}\n\n仅在确认这是你刚刚发起的测试时允许。`,
        });
        if (response !== 0 || !trusted(event) || event.senderFrame !== frame || frame.url !== sourceUrl) {
          return { ok: false, error: "未授权本地 MCP 命令" };
        }
        grants.set(frame, key);
      } catch {
        return { ok: false, error: "无法确认本地 MCP 命令" };
      } finally {
        confirming.delete(frame);
      }
    }
    return controller.testConnection(snapshot, true);
  });
  ipcMain.handle('mcp-server-disconnect', (event) => ({ ok: trusted(event) }));
  return {
    dispose: () => {
      ipcMain.removeHandler('mcp-server-test');
      ipcMain.removeHandler('mcp-server-disconnect');
      controller.dispose();
    },
  };
}

export type { McpServerProbeConfig, McpServerProbeReply };
