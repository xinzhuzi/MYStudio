/**
 * 自媒体 Cookie 会话平台的按账号出口代理工具集（renderer-safe 纯函数）。
 *
 * 存储格式（vendor 规范串）：`protocol://ip:port` 或 `protocol://ip:port:user:pass`。
 * 该格式与 `aitoearn-core/electron/plat/requestNet.ts` 的 `parseProxyString` 一致：
 * 凭据以冒号接在 `ip:port` 之后（不是 URL 常见的 `user:pass@ip:port`）。
 * 用户输入可以用常见的 `[protocol://][user:pass@]ipv4:port`，经本模块规范化后落盘。
 */

export type SelfMediaEgressProxyProtocol = "http" | "https" | "socks5";

export interface SelfMediaEgressProxy {
  protocol: SelfMediaEgressProxyProtocol;
  host: string;
  port: number;
  username?: string;
  password?: string;
}

export const SELF_MEDIA_EGRESS_PROXY_PLATFORMS = ["douyin", "xhs", "wxSph", "KWAI"] as const;

const ALLOWED_PROTOCOLS: readonly SelfMediaEgressProxyProtocol[] = ["http", "https", "socks5"];
const MAX_PROXY_INPUT_LENGTH = 512;

/** 与 vendor `ipv4Regular` 同口径：无前导零的 IPv4 点分十进制。 */
const IPV4_PATTERN = /^(?:\d|[1-9]\d|1\d\d|2[0-4]\d|25[0-5])(?:\.(?:\d|[1-9]\d|1\d\d|2[0-4]\d|25[0-5])){3}$/;

/** 与 vendor `parseProxyString` 同口径的已存规范串解析。 */
const STORED_PROXY_PATTERN = /^(?:(http|https|socks5):\/\/)?([0-9.]+):(\d+)(?::([^:]+):([^{}\s]+))?$/;

export type EgressProxyInputResult =
  | { ok: true; proxy: string; display: string }
  | { ok: false; message: string };

const INVALID_PROXY_MESSAGE = "代理格式应为 [http://][user:pass@]IPv4:端口";

export function isSelfMediaEgressProxyPlatform(platform: string): boolean {
  return (SELF_MEDIA_EGRESS_PROXY_PLATFORMS as readonly string[]).includes(platform);
}

/**
 * 校验并规范化用户输入的代理串。
 * - 协议缺省为 http，只接受 http / https / socks5
 * - 主机只接受 IPv4（上游 parseProxyString / ipv4Regular 均只认 IPv4）
 * - 端口 1–65535
 * - 输出 vendor 规范串，供 publish 的 settings.proxy / proxyIp 直接使用
 */
export function normalizeEgressProxyInput(input: unknown): EgressProxyInputResult {
  if (typeof input !== "string") return { ok: false, message: "代理必须是字符串" };
  const raw = input.trim();
  if (!raw) return { ok: false, message: "代理不能为空" };
  if (raw.length > MAX_PROXY_INPUT_LENGTH) return { ok: false, message: "代理地址过长" };
  if (/\s/.test(raw)) return { ok: false, message: "代理地址不能包含空白字符" };

  let rest = raw;
  let protocol: SelfMediaEgressProxyProtocol = "http";
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(rest);
  if (scheme) {
    const candidate = scheme[1].toLowerCase();
    if (!(ALLOWED_PROTOCOLS as readonly string[]).includes(candidate)) {
      return { ok: false, message: `不支持的代理协议：${scheme[1]}（只支持 http / https / socks5）` };
    }
    protocol = candidate as SelfMediaEgressProxyProtocol;
    rest = rest.slice(scheme[0].length);
  }
  if (rest.includes("/") || rest.includes("?") || rest.includes("#")) {
    return { ok: false, message: INVALID_PROXY_MESSAGE };
  }

  let username: string | undefined;
  let password: string | undefined;
  let hostPart = rest;
  const atIndex = rest.lastIndexOf("@");
  if (atIndex >= 0) {
    const userinfo = rest.slice(0, atIndex);
    hostPart = rest.slice(atIndex + 1);
    const colonIndex = userinfo.indexOf(":");
    if (colonIndex <= 0) return { ok: false, message: "代理凭据格式应为 user:pass@主机:端口" };
    username = userinfo.slice(0, colonIndex);
    password = userinfo.slice(colonIndex + 1);
    if (!username || /[\s{}]/.test(username) || username.includes(":")) {
      return { ok: false, message: "代理用户名不能为空且不能包含冒号、空白或花括号" };
    }
    if (!password || /[\s{}]/.test(password)) {
      return { ok: false, message: "代理密码不能为空且不能包含空白或花括号" };
    }
  }

  // 同时接受已存规范串的冒号凭据形式：host:port:user:pass（幂等）。
  const hostPort = /^([^:]+):(\d+)(?::([^:]+):([^{}\s]+))?$/.exec(hostPart);
  if (!hostPort) return { ok: false, message: INVALID_PROXY_MESSAGE };
  const host = hostPort[1];
  const portNumber = Number(hostPort[2]);
  if (!/^\d{1,5}$/.test(hostPort[2]) || !Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
    return { ok: false, message: "代理端口无效（应为 1–65535）" };
  }
  if (!IPV4_PATTERN.test(host)) {
    return { ok: false, message: "代理主机只支持 IPv4 地址（如 1.2.3.4）" };
  }
  if (atIndex >= 0 && hostPort[3] !== undefined) {
    return { ok: false, message: INVALID_PROXY_MESSAGE };
  }
  if (atIndex < 0 && hostPort[3] !== undefined) {
    username = hostPort[3];
    password = hostPort[4];
    if (/[\s{}]/.test(username) || !password || /[\s{}]/.test(password)) {
      return { ok: false, message: INVALID_PROXY_MESSAGE };
    }
  }

  const canonical = username
    ? `${protocol}://${host}:${portNumber}:${username}:${password}`
    : `${protocol}://${host}:${portNumber}`;
  return { ok: true, proxy: canonical, display: `${protocol}://${host}:${portNumber}` };
}

function parseStoredEgressProxy(proxy: string | undefined): SelfMediaEgressProxy | undefined {
  if (typeof proxy !== "string" || !proxy) return undefined;
  const matched = STORED_PROXY_PATTERN.exec(proxy.trim());
  if (!matched) return undefined;
  const protocol = (matched[1] ?? "http") as SelfMediaEgressProxyProtocol;
  const host = matched[2];
  const port = Number(matched[3]);
  if (!IPV4_PATTERN.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) return undefined;
  return {
    protocol,
    host,
    port,
    ...(matched[4] ? { username: matched[4], password: matched[5] } : {}),
  };
}

/** 展示串（脱敏：protocol://host:port，不含凭据）。 */
export function egressProxySummary(proxy: string | undefined): string | undefined {
  const parsed = parseStoredEgressProxy(proxy);
  return parsed ? `${parsed.protocol}://${parsed.host}:${parsed.port}` : undefined;
}

/** Electron proxyRules（与 vendor requestNet 的拼法一致）。 */
export function egressProxyRules(proxy: string): string | undefined {
  const parsed = parseStoredEgressProxy(proxy);
  if (!parsed) return undefined;
  const url = `${parsed.protocol}://${parsed.host}:${parsed.port}`;
  return `http=${url};https=${url}`;
}

/** 代理认证凭据（供登录窗口的 app.on('login') 代理认证）。 */
export function egressProxyCredentials(proxy: string): { username?: string; password?: string } | undefined {
  const parsed = parseStoredEgressProxy(proxy);
  if (!parsed) return undefined;
  return { username: parsed.username, password: parsed.password };
}

/** 需要进日志脱敏的明文片段（密码、整串）。 */
export function egressProxySecrets(proxy: string | undefined): string[] {
  if (typeof proxy !== "string" || !proxy) return [];
  const parsed = parseStoredEgressProxy(proxy);
  if (!parsed || !parsed.username) return [];
  return [proxy, parsed.password, parsed.username].filter((item): item is string => Boolean(item));
}

const EGRESS_PROXY_FAILURE_PATTERN = /ERR_(?:PROXY|TUNNEL|SOCKS)_[A-Z0-9_]+|ERR_CONNECTION_TIMED_OUT|ERR_TIMED_OUT|代理地址不合法|代理出口不可用/i;

/** 代理失败分类：Chromium net error 或上游「代理地址不合法」。 */
export function isEgressProxyFailureMessage(message: string): boolean {
  return EGRESS_PROXY_FAILURE_PATTERN.test(message);
}

export function isEgressProxyFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return isEgressProxyFailureMessage(message);
}
