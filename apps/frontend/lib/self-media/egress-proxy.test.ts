import { describe, expect, it } from "vitest";
import {
  egressProxyCredentials,
  egressProxyRules,
  egressProxySecrets,
  egressProxySummary,
  isEgressProxyFailure,
  isEgressProxyFailureMessage,
  isSelfMediaEgressProxyPlatform,
  normalizeEgressProxyInput,
  SELF_MEDIA_EGRESS_PROXY_PLATFORMS,
} from "./egress-proxy";

describe("egress proxy input normalization", () => {
  it("normalizes plain host:port with default http protocol", () => {
    expect(normalizeEgressProxyInput("1.2.3.4:8080")).toEqual({
      ok: true,
      proxy: "http://1.2.3.4:8080",
      display: "http://1.2.3.4:8080",
    });
  });

  it("converts user:pass@ URL form to the vendor colon credential format", () => {
    expect(normalizeEgressProxyInput("http://alice:s3cret@1.2.3.4:8080")).toEqual({
      ok: true,
      proxy: "http://1.2.3.4:8080:alice:s3cret",
      display: "http://1.2.3.4:8080",
    });
    // 幂等：已存规范串再规范化一次结果不变
    expect(normalizeEgressProxyInput("http://1.2.3.4:8080:alice:s3cret")).toEqual({
      ok: true,
      proxy: "http://1.2.3.4:8080:alice:s3cret",
      display: "http://1.2.3.4:8080",
    });
  });

  it("accepts socks5 and https schemes", () => {
    expect(normalizeEgressProxyInput("socks5://9.8.7.6:1080")).toMatchObject({
      ok: true,
      proxy: "socks5://9.8.7.6:1080",
    });
    expect(normalizeEgressProxyInput("https://user:pass@10.0.0.1:443")).toMatchObject({
      ok: true,
      proxy: "https://10.0.0.1:443:user:pass",
    });
  });

  it("trims surrounding whitespace and accepts user:pass@ without scheme", () => {
    expect(normalizeEgressProxyInput("  user:pass@1.2.3.4:8080  ")).toMatchObject({
      ok: true,
      proxy: "http://1.2.3.4:8080:user:pass",
    });
  });

  it("rejects malformed inputs with readable messages", () => {
    const cases: Array<[unknown, RegExp]> = [
      [undefined, /字符串/],
      ["", /不能为空/],
      ["ftp://1.2.3.4:21", /不支持的代理协议/],
      ["1.2.3.4", /格式/],
      ["999.1.1.1:8080", /IPv4/],
      ["01.2.3.4:8080", /IPv4/],
      ["proxy.example.com:8080", /IPv4/],
      ["1.2.3.4:0", /端口/],
      ["1.2.3.4:70000", /端口/],
      ["1.2.3.4:8080/path", /格式/],
      ["1.2.3.4:8080 extra", /空白/],
      ["user:@1.2.3.4:8080", /密码/],
      ["us er:pass@1.2.3.4:8080", /空白/],
      ["user:pa{ss@1.2.3.4:8080", /花括号/],
      ["user:pass@1.2.3.4:8080:extra:stuff", /格式/],
      ["user@1.2.3.4:8080", /user:pass/],
    ];
    for (const [input, pattern] of cases) {
      const result = normalizeEgressProxyInput(input);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.message).toMatch(pattern);
    }
  });
});

describe("stored egress proxy helpers", () => {
  it("produces a masked summary without credentials", () => {
    expect(egressProxySummary("http://1.2.3.4:8080:alice:s3cret")).toBe("http://1.2.3.4:8080");
    expect(egressProxySummary("http://1.2.3.4:8080")).toBe("http://1.2.3.4:8080");
    expect(egressProxySummary(undefined)).toBeUndefined();
    expect(egressProxySummary("garbage")).toBeUndefined();
  });

  it("builds Electron proxyRules matching the vendor requestNet shape", () => {
    expect(egressProxyRules("http://1.2.3.4:8080")).toBe("http=http://1.2.3.4:8080;https=http://1.2.3.4:8080");
    expect(egressProxyRules("socks5://1.2.3.4:1080:user:pass")).toBe(
      "http=socks5://1.2.3.4:1080;https=socks5://1.2.3.4:1080",
    );
    expect(egressProxyRules("nope")).toBeUndefined();
  });

  it("extracts credentials for proxy authentication", () => {
    expect(egressProxyCredentials("http://1.2.3.4:8080:alice:s3cret")).toEqual({ username: "alice", password: "s3cret" });
    expect(egressProxyCredentials("http://1.2.3.4:8080")).toEqual({ username: undefined, password: undefined });
  });

  it("lists secrets that must be redacted from logs", () => {
    expect(egressProxySecrets("http://1.2.3.4:8080:alice:s3cret").sort()).toEqual(
      ["http://1.2.3.4:8080:alice:s3cret", "alice", "s3cret"].sort(),
    );
    expect(egressProxySecrets("http://1.2.3.4:8080")).toEqual([]);
    expect(egressProxySecrets(undefined)).toEqual([]);
  });
});

describe("egress proxy platform and failure classification", () => {
  it("marks only the four cookie-session platforms as egress-proxy capable", () => {
    expect([...SELF_MEDIA_EGRESS_PROXY_PLATFORMS]).toEqual(["douyin", "xhs", "wxSph", "KWAI"]);
    for (const platform of SELF_MEDIA_EGRESS_PROXY_PLATFORMS) expect(isSelfMediaEgressProxyPlatform(platform)).toBe(true);
    expect(isSelfMediaEgressProxyPlatform("tiktok")).toBe(false);
    expect(isSelfMediaEgressProxyPlatform("nope")).toBe(false);
  });

  it("classifies Chromium proxy failures and vendor proxy validation errors", () => {
    expect(isEgressProxyFailureMessage("net::ERR_PROXY_CONNECTION_FAILED")).toBe(true);
    expect(isEgressProxyFailureMessage("net::ERR_TUNNEL_CONNECTION_FAILED (-111)")).toBe(true);
    expect(isEgressProxyFailureMessage("net::ERR_SOCKS_CONNECTION_FAILED")).toBe(true);
    expect(isEgressProxyFailureMessage("net::ERR_TIMED_OUT")).toBe(true);
    expect(isEgressProxyFailureMessage("net::ERR_CONNECTION_TIMED_OUT")).toBe(true);
    expect(isEgressProxyFailureMessage("代理地址不合法")).toBe(true);
    expect(isEgressProxyFailureMessage("cookie 过期")).toBe(false);
    expect(isEgressProxyFailure(new Error("net::ERR_PROXY_CONNECTION_FAILED"))).toBe(true);
    expect(isEgressProxyFailure("net::ERR_TUNNEL_CONNECTION_FAILED")).toBe(true);
    expect(isEgressProxyFailure(new Error("login expired"))).toBe(false);
  });
});
