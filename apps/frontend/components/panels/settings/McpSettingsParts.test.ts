// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { MCP_HTTP_HEADERS_ERROR, normalizeMcpHttpHeaders } from "@/lib/mcp-http-headers";
import { configToDraft, parseHeaderLines } from "./McpSettingsParts";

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
