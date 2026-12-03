import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, config?: unknown) => unknown>(),
  confirm: vi.fn(),
  trusted: vi.fn(),
  probe: vi.fn(async () => ({ ok: true as const, tools: [] })),
}));

vi.mock("electron", () => ({
  dialog: { showMessageBox: mocks.confirm },
  ipcMain: {
    handle: (name: string, cb: (event: unknown, config?: unknown) => unknown) => mocks.handlers.set(name, cb),
    removeHandler: (name: string) => mocks.handlers.delete(name),
  },
}));
vi.mock("../trusted-sender", () => ({ isTrustedSenderFrame: mocks.trusted }));

import { registerMcpIpcHandlers } from "./mcp-ipc";

const config = { transport: "stdio", command: "fixture-program", args: ["sample"], env: { FIXTURE: "test-value" } };

function register() {
  const frame = { url: "file:///app/renderer/index.html" };
  const sender = { mainFrame: frame };
  const event = { sender, senderFrame: frame };
  const window = { webContents: sender };
  registerMcpIpcHandlers({ controller: { testConnection: mocks.probe, dispose: vi.fn() }, getWindow: () => window } as unknown as Parameters<typeof registerMcpIpcHandlers>[0]);
  return { run: (payload: unknown) => mocks.handlers.get("mcp-server-test")!(event, payload), event };
}

afterEach(() => {
  mocks.handlers.clear();
  vi.clearAllMocks();
});

describe("MCP local execution authorization", () => {
  it("rejects untrusted desktop requests before the dialog or transport", async () => {
    mocks.trusted.mockReturnValue(false);
    const { run } = register();
    expect(await run(config)).toMatchObject({ ok: false });
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.probe).not.toHaveBeenCalled();
  });

  it("uses native confirmation for the exact execution configuration", async () => {
    mocks.trusted.mockReturnValue(true);
    mocks.confirm.mockResolvedValueOnce({ response: 1 }).mockResolvedValueOnce({ response: 0 }).mockResolvedValueOnce({ response: 1 });
    const { run } = register();
    expect(mocks.handlers.has("mcp-server-commands-sync")).toBe(false);
    expect(await run(config)).toMatchObject({ ok: false });
    expect(mocks.probe).not.toHaveBeenCalled();
    expect(await run(config)).toMatchObject({ ok: true });
    expect(await run(config)).toMatchObject({ ok: true });
    expect(await run({ ...config, env: { FIXTURE: "next-value" } })).toMatchObject({ ok: false });
    expect(mocks.confirm).toHaveBeenCalledTimes(3);
    const detail = mocks.confirm.mock.calls[1]!.at(-1).detail;
    expect(detail).toContain("fixture-program");
    expect(detail).toContain("参数：1 项");
    expect(detail).not.toContain("sample");
    expect(detail).toContain("FIXTURE");
    expect(detail).not.toContain("test-value");
    expect(mocks.probe).toHaveBeenCalledTimes(2);
  });

  it("keeps trusted HTTP probes independent of stdio consent", async () => {
    mocks.trusted.mockReturnValue(true);
    const { run } = register();
    const http = { transport: "http", url: "http://127.0.0.1:8130/mcp" };
    expect(await run(http)).toMatchObject({ ok: true });
    expect(mocks.probe).toHaveBeenCalledWith(http);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
});
