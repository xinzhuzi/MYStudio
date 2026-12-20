// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { MCP_HTTP_HEADERS_ERROR, normalizeMcpHttpHeaders } from "@/lib/mcp-http-headers";
import { configToDraft, maintNote, parseHeaderLines, tunnelChip } from "./McpSettingsParts";
import type { ComfySshStatus } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";

describe("MCP HTTP header form mapping", () => {
  it("parses one Header: value pair per line", () => {
    expect(parseHeaderLines("Authorization: Bearer test-token\nX-Client: manying")).toEqual({
      Authorization: "Bearer test-token",
      "X-Client": "manying",
    });
  });

  it("returns undefined for an empty header field", () => {
    expect(parseHeaderLines(" \n")).toBeUndefined();
  });

  it.each([
    "Authorization Bearer token",
    ": value",
    "Bad\nHeader: value",
    "Bad Header: value",
    "Authorization: Bearer value\u0000",
    "Authorization: Bearer value\u000B",
    "Authorization: Bearer value\u000C",
    "Authorization: Bearer value\u0000\nAuthorization: Bearer safe",
    "Authorization: first\nauthorization: second",
  ])(
    "rejects malformed header lines without echoing their values: %j",
    (text) => {
      expect(() => parseHeaderLines(text)).toThrow("HTTP Header");
    },
  );

  it("preserves colons inside header values", () => {
    expect(parseHeaderLines("Authorization: Bearer token:with:colons")).toEqual({
      Authorization: "Bearer token:with:colons",
    });
  });

  it("rejects case-insensitive duplicate headers at the shared boundary", () => {
    expect(() =>
      normalizeMcpHttpHeaders({
        Authorization: "Bearer first-secret",
        authorization: "Bearer second-secret",
      }),
    ).toThrowError(new Error(MCP_HTTP_HEADERS_ERROR));
  });

  it("preserves configured headers when opening the edit form", () => {
    const draft = configToDraft({
      id: "remote",
      name: "remote",
      transport: "http",
      url: "http://127.0.0.1:8090/mcp",
      headers: { Authorization: "Bearer test-token" },
      enabled: true,
    });

    expect(draft.headers).toBe("Authorization: Bearer test-token");
  });
});

const sshStatus = (patch: Partial<ComfySshStatus> = {}): ComfySshStatus => ({
  available: true,
  configured: true,
  connected: false,
  host: "",
  user: "",
  serverVersion: null,
  lastError: null,
  tunnelEnabled: false,
  tunnelActive: false,
  tunnelLocalPort: null,
  tokenRefreshedAt: null,
  ...patch,
});

describe("maintNote(1221:「维护这台远端引擎」块首说明)", () => {
  it("SSH 没连:提示先去下方连接", () => {
    const unlinked = {
      reason: "disconnected",
      tone: "warn",
      badge: "暂不可维护",
      text: "需先在下方「SSH 远端连接」连接这台机器",
    };
    expect(maintNote("http://192.168.1.5:17000", sshStatus())).toEqual(unlinked);
    expect(maintNote("http://192.168.1.5:17000", null)).toEqual(unlinked);
    // 状态里有主机但没连上:同样算没连
    expect(
      maintNote("http://192.168.1.5:17000", sshStatus({ host: "192.168.1.5" })),
    ).toEqual(unlinked);
  });

  it("SSH 连的是另一台机器:点名那台,提示切换", () => {
    expect(
      maintNote(
        "http://192.168.1.5:17000",
        sshStatus({ connected: true, host: "192.168.0.9", user: "zbj" }),
      ),
    ).toEqual({
      reason: "mismatch",
      tone: "warn",
      badge: "暂不可维护",
      text: "下方 SSH 当前连的是另一台机器(zbj@192.168.0.9)——先在下方切到这台机器的连接",
    });
  });

  it("SSH 连的就是这台:可维护(主机名大小写不敏感)", () => {
    const ok = { reason: "ok", tone: "ok", badge: "可以维护", text: "已通过下方 SSH 连接连上这台机器" };
    expect(
      maintNote("http://192.168.1.5:17000", sshStatus({ connected: true, host: "192.168.1.5", user: "zbj" })),
    ).toEqual(ok);
    expect(
      maintNote("http://Win-Host:17000", sshStatus({ connected: true, host: "win-host" })),
    ).toEqual(ok);
  });
});

describe("tunnelChip(1221:隧道状态胶囊量的是隧道,不是 SSH 连接)", () => {
  it("开关关着:未开(灰)", () => {
    expect(tunnelChip(sshStatus({ connected: true, tunnelEnabled: false }), false)).toEqual({
      tone: "muted",
      text: "隧道 未开",
    });
  });

  it("开关开着、SSH 连着但隧道没起来:未通(黄)——SSH 已连接也不冒充隧道已开", () => {
    expect(tunnelChip(sshStatus({ connected: true, tunnelEnabled: true }), true)).toEqual({
      tone: "warn",
      text: "隧道 未通",
    });
  });

  it("隧道活着:已开 + 本地口号", () => {
    expect(
      tunnelChip(sshStatus({ connected: true, tunnelEnabled: true, tunnelActive: true, tunnelLocalPort: 17600 }), true),
    ).toEqual({ tone: "ok", text: "隧道 已开 · 本地口 17600" });
  });

  it("SSH 没连或还没回读:未通(灰,断开由连接行自己报),不染黄", () => {
    expect(tunnelChip(sshStatus({ connected: false, tunnelEnabled: true }), true)).toEqual({
      tone: "muted",
      text: "隧道 未通",
    });
    expect(tunnelChip(null, true)).toEqual({ tone: "muted", text: "隧道 未通" });
    expect(tunnelChip(null, false)).toEqual({ tone: "muted", text: "隧道 未开" });
  });
});
