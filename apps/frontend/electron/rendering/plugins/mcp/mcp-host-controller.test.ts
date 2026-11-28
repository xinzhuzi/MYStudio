// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connect: vi.fn(async () => undefined),
  listTools: vi.fn(async () => ({
    serverInfo: { name: "test-mcp" },
    tools: [{ name: "ping", description: "test tool" }],
  })),
  close: vi.fn(async () => undefined),
  httpTransport: vi.fn(),
  stdioTransport: vi.fn(),
}));

vi.mock("@modelcontextprotocol/sdk/client/index.js", () => ({
  Client: class {
    connect = mocks.connect;
    listTools = mocks.listTools;
    close = mocks.close;
  },
}));

vi.mock("@modelcontextprotocol/sdk/client/streamableHttp.js", () => ({
  StreamableHTTPClientTransport: class {
    constructor(url: URL, options?: unknown) {
      mocks.httpTransport(url, options);
    }
  },
}));

vi.mock("@modelcontextprotocol/sdk/client/stdio.js", () => ({
  StdioClientTransport: class {
    constructor(options: unknown) {
      mocks.stdioTransport(options);
    }
  },
}));

import { createMcpHostController } from "./mcp-host-controller";

describe("MCP HTTP headers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes configured headers to the Streamable HTTP transport", async () => {
    const controller = createMcpHostController();
    const config = {
      transport: "http" as const,
      url: "http://127.0.0.1:8090/mcp",
      headers: { Authorization: "Bearer test-token" },
    };

    const reply = await controller.testConnection(config);

    expect(reply).toMatchObject({ ok: true, serverName: "test-mcp" });
    expect(mocks.httpTransport).toHaveBeenCalledWith(new URL(config.url), {
      requestInit: { headers: config.headers },
    });
  });

  it("does not echo HTTP server error bodies", async () => {
    mocks.connect.mockRejectedValueOnce(new Error("401 Bearer value"));
    const controller = createMcpHostController();

    const reply = await controller.testConnection({
      transport: "http",
      url: "http://127.0.0.1:8090/mcp",
      headers: { Authorization: "Bearer value" },
    });

    expect(reply).toMatchObject({ ok: false });
    expect(reply.ok ? "" : reply.error).not.toContain("Bearer value");
  });

  it.each([
    { "Bad\nHeader": "value" },
    { Authorization: "Bearer value\r\nX-Injected: true" },
    { Authorization: 123 },
    [],
    "Bearer token",
    null,
  ])("rejects malformed headers before opening a connection: %j", async (headers) => {
    const controller = createMcpHostController();
    const config = {
      transport: "http" as const,
      url: "http://127.0.0.1:8090/mcp",
      headers: headers as unknown as Record<string, string>,
    };

    const reply = await controller.testConnection(config);

    expect(reply).toMatchObject({ ok: false });
    expect(reply.ok ? "" : reply.error).toContain("Header");
    expect(reply.ok ? "" : reply.error).not.toContain("Bearer value");
    expect(mocks.httpTransport).not.toHaveBeenCalled();
    expect(mocks.connect).not.toHaveBeenCalled();
  });
});
