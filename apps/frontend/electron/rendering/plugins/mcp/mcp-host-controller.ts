// MCP 最小宿主(主进程,09-01-mcp-settings-section):短生命周期连接测试。
// connect → listTools → close,10s 超时;不做常驻会话(工具消费是后续任务)。
//
// 本地命令必须由主进程 IPC 完成授权；子进程仅继承基础运行环境。

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  MCP_HTTP_HEADERS_ERROR,
  normalizeMcpHttpHeaders,
} from "../../../../lib/mcp-http-headers";

export interface McpServerProbeConfig {
  transport: "stdio" | "http";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

export interface McpToolSummary {
  name: string;
  description?: string;
}

export type McpServerProbeReply =
  | { ok: true; serverName?: string; tools: McpToolSummary[] }
  | { ok: false; error: string };

const TEST_TIMEOUT_MS = 10_000;

/** 子进程 env 白名单:跨平台基础运行变量(用户/路径/语言/临时目录)。
 * 机密类(API key、token)一律不透传;Windows 大小写两态都列。 */
const CHILD_ENV_WHITELIST = [
  "PATH",
  "HOME",
  "USER",
  "SHELL",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
  "TMPDIR",
  "XDG_CONFIG_HOME",
  "XDG_CACHE_HOME",
  "XDG_DATA_HOME",
  "SYSTEMROOT",
  "SystemRoot",
  "SYSTEMDRIVE",
  "SystemDrive",
  "COMSPEC",
  "ComSpec",
  "PATHEXT",
  "TEMP",
  "TMP",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "USERNAME",
  "COMPUTERNAME",
  "HOMEDRIVE",
  "HOMEPATH",
];

function buildChildEnv(extra?: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of CHILD_ENV_WHITELIST) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return { ...env, ...(extra ?? {}) };
}

/** 大白话错误映射:UI 直接展示,技术细节截断附后。 */
function friendlyError(
  exc: unknown,
  transport: McpServerProbeConfig["transport"],
): string {
  const message = exc instanceof Error ? exc.message : String(exc);
  if (message === MCP_HTTP_HEADERS_ERROR) return MCP_HTTP_HEADERS_ERROR;
  if (/ENOENT|spawn|not found/i.test(message)) {
    return "无法启动该程序，请检查命令路径是否正确";
  }
  if (/ECONNREFUSED|fetch failed|ENOTFOUND|ECONNRESET|EPROTO/i.test(message)) {
    return "连不上这个地址，请检查服务是否在运行";
  }
  if (/timed?\s?out|timeout|abort/i.test(message)) {
    return "连接超时（10 秒），服务没有响应";
  }
  return transport === "http" ? "连接失败：服务返回错误或拒绝连接" : "连接失败：请检查本地 MCP 命令和配置";
}

function buildTransport(config: McpServerProbeConfig) {
  if (config.transport === "stdio") {
    if (!config.command?.trim()) {
      throw new Error("缺少启动命令");
    }
    return new StdioClientTransport({
      command: config.command.trim(),
      args: config.args ?? [],
      env: buildChildEnv(config.env),
    });
  }
  if (!config.url?.trim()) {
    throw new Error("缺少服务地址");
  }
  const headers = normalizeMcpHttpHeaders(config.headers);
  const url = new URL(config.url);
  return headers
    ? new StreamableHTTPClientTransport(url, {
        requestInit: { headers },
      })
    : new StreamableHTTPClientTransport(url);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
  ]);
}

export interface McpHostController {
  testConnection: (config: McpServerProbeConfig, stdioAuthorized?: boolean) => Promise<McpServerProbeReply>;
  dispose: () => void;
}

export function createMcpHostController(): McpHostController {
  return {
    async testConnection(config, stdioAuthorized = false) {
      if (config.transport === "stdio" && !stdioAuthorized) {
        return { ok: false, error: "未授权本地 MCP 命令" };
      }
      const client = new Client({ name: "manying-studio-mcp-probe", version: "0.1.0" });
      try {
        const transport = buildTransport(config);
        await withTimeout(client.connect(transport), TEST_TIMEOUT_MS);
        const listed = await withTimeout(client.listTools(), TEST_TIMEOUT_MS);
        return {
          ok: true,
          serverName: (listed.serverInfo as { name?: string } | undefined)?.name,
          tools: (listed.tools ?? []).map((tool) => ({
            name: tool.name,
            description: typeof tool.description === "string" ? tool.description.slice(0, 160) : undefined,
          })),
        };
      } catch (exc) {
        return { ok: false, error: friendlyError(exc, config.transport) };
      } finally {
        try {
          await client.close();
        } catch {
          // 探测会话,关闭失败无需上报
        }
      }
    },
    dispose: () => {
      // 短生命周期设计:无常驻连接可清理
    },
  };
}
