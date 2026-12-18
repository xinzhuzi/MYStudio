/**
 * 按账号出口代理的兼容层：不改 vendor 快照，用 AsyncLocalStorage 记录当前
 * 操作的代理规范串，并在初始化时一次性包装四处入口：
 *
 * 1. xhs/douyin/wxSph 的 `makeRequest(url, options, proxy)`（vendor 的登录内部
 *    getUserInfo 与 checkOnline 都走这里，调用处传 ''）。
 * 2. kwai 的 `requestApi(params)`（getAccountInfo / getWorks 等内部调用不带 proxy）。
 * 3. `BrowserWindow.prototype.loadURL`：登录窗口（随机 partition）首次导航前
 *    先对该窗口的 session `setProxy`，让登录页/扫码/跳转全部走代理。
 * 4. `app.on('login')`：带账号密码的代理在登录窗口里需要应答 Chromium 的代理认证。
 *
 * 并发隔离：作用域由 AsyncLocalStorage 承载，各账号/各操作互不串代理；
 * 显式传入的 proxy（发布 settings.proxy 等）优先于作用域。
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { app, BrowserWindow } from "electron";
import {
  egressProxyCredentials,
  egressProxyRules,
  egressProxySummary,
} from "../../../../../lib/self-media/egress-proxy";

const egressProxyStorage = new AsyncLocalStorage<string | undefined>();

interface ProxyAuthEntry {
  hostPort: string;
  username: string;
  password: string;
  refs: number;
}

/** 以完整代理串（含凭据）为 key，避免同一 host:port 不同账号凭据互相覆盖。 */
const proxyAuthRegistry = new Map<string, ProxyAuthEntry>();

function proxyHostPortKey(proxy: string): string | undefined {
  const summary = egressProxySummary(proxy);
  if (!summary) return undefined;
  const index = summary.indexOf("://");
  return index >= 0 ? summary.slice(index + 3) : summary;
}

function findProxyAuth(hostPort: string): ProxyAuthEntry | undefined {
  // authInfo 只有 host:port；同一端点多个作用域在飞时取最近登记的一个。
  let matched: ProxyAuthEntry | undefined;
  for (const entry of proxyAuthRegistry.values()) {
    if (entry.hostPort === hostPort) matched = entry;
  }
  return matched;
}

export function currentEgressProxy(): string | undefined {
  return egressProxyStorage.getStore();
}

/**
 * 在当前异步作用域内绑定代理；退出后恢复（含代理认证登记的引用计数）。
 * 未传代理时直接执行，行为与改动前一致（直连）。
 */
export async function runWithEgressProxy<T>(
  proxy: string | undefined,
  operation: () => Promise<T>,
): Promise<T> {
  if (!proxy) return operation();
  const hostPort = proxyHostPortKey(proxy);
  const credentials = egressProxyCredentials(proxy);
  const authKey = hostPort && credentials?.username ? proxy : undefined;
  if (authKey && hostPort) {
    const existing = proxyAuthRegistry.get(authKey);
    if (existing) existing.refs += 1;
    else proxyAuthRegistry.set(authKey, {
      hostPort,
      username: credentials?.username ?? "",
      password: credentials?.password ?? "",
      refs: 1,
    });
  }
  try {
    return await egressProxyStorage.run(proxy, operation);
  } finally {
    if (authKey) {
      const entry = proxyAuthRegistry.get(authKey);
      if (entry) {
        entry.refs -= 1;
        if (entry.refs <= 0) proxyAuthRegistry.delete(authKey);
      }
    }
  }
}

interface MakeRequestServiceLike {
  makeRequest?: (this: unknown, url: unknown, options: unknown, proxy?: string) => Promise<unknown>;
}

interface RequestApiServiceLike {
  requestApi?: (this: unknown, params: unknown) => Promise<unknown>;
}

interface LoadUrlWindowLike {
  webContents?: {
    session?: {
      setProxy?: (config: { proxyRules: string }) => Promise<void>;
    };
  };
}

interface BrowserWindowConstructorLike {
  prototype?: {
    loadURL?: (this: LoadUrlWindowLike, url: string, options?: unknown) => Promise<void>;
  };
}

const hookedServices = new WeakSet<object>();
let windowHookInstalled = false;
let appLoginHookInstalled = false;

function hookMakeRequest(service: unknown): void {
  if (!service || typeof service !== "object") return;
  const target = service as MakeRequestServiceLike;
  if (typeof target.makeRequest !== "function" || hookedServices.has(service)) return;
  const original = target.makeRequest;
  target.makeRequest = function patchedMakeRequest(
    this: unknown,
    url: unknown,
    options: unknown,
    proxy?: string,
  ) {
    const scoped = egressProxyStorage.getStore();
    return original.call(this, url, options, proxy || scoped || "");
  };
  hookedServices.add(service);
}

function hookRequestApi(service: unknown): void {
  if (!service || typeof service !== "object") return;
  const target = service as RequestApiServiceLike;
  if (typeof target.requestApi !== "function" || hookedServices.has(service)) return;
  const original = target.requestApi;
  target.requestApi = function patchedRequestApi(this: unknown, params: unknown) {
    const scoped = egressProxyStorage.getStore();
    if (!scoped) return original.call(this, params);
    const record = (params && typeof params === "object" ? params : {}) as Record<string, unknown>;
    if (record.proxy) return original.call(this, params);
    return original.call(this, { ...record, proxy: scoped });
  };
  hookedServices.add(service);
}

function installWindowLoadUrlHook(): void {
  if (windowHookInstalled) return;
  const ctor = (BrowserWindow as unknown as BrowserWindowConstructorLike | undefined)?.prototype;
  if (!ctor || typeof ctor.loadURL !== "function") return;
  const original = ctor.loadURL;
  ctor.loadURL = function patchedLoadURL(this: LoadUrlWindowLike, url: string, options?: unknown) {
    const scoped = egressProxyStorage.getStore();
    if (!scoped) return original.call(this, url, options);
    const rules = egressProxyRules(scoped);
    if (!rules) return Promise.reject(new Error("代理地址不合法"));
    const session = this.webContents?.session;
    if (!session || typeof session.setProxy !== "function") {
      return Promise.reject(new Error("代理出口不可用：登录窗口会话不可用"));
    }
    return Promise.resolve(session.setProxy({ proxyRules: rules })).then(() => original.call(this, url, options));
  };
  windowHookInstalled = true;
}

function installAppLoginHook(): void {
  if (appLoginHookInstalled) return;
  const appLike = app as unknown as { on?: (event: string, listener: (...args: unknown[]) => void) => unknown } | undefined;
  if (!appLike || typeof appLike.on !== "function") return;
  appLike.on("login", (...args: unknown[]) => {
    const [event, _webContents, _details, authInfo, callback] = args as [
      { preventDefault?: () => void } | undefined,
      unknown,
      unknown,
      { isProxy?: boolean; host?: string; port?: number } | undefined,
      ((username?: string, password?: string) => void) | undefined,
    ];
    if (!authInfo?.isProxy || typeof callback !== "function") return;
    const entry = findProxyAuth(`${authInfo.host}:${authInfo.port}`);
    if (!entry) return;
    event?.preventDefault?.();
    callback(entry.username, entry.password);
  });
  appLoginHookInstalled = true;
}

export interface EgressProxyHookTargets {
  xhs?: unknown;
  douyin?: unknown;
  wxSph?: unknown;
  kwai?: unknown;
}

/** 幂等安装：可在每次构造 bridge 时调用。 */
export function installEgressProxyHooks(targets: EgressProxyHookTargets = {}): void {
  hookMakeRequest(targets.xhs);
  hookMakeRequest(targets.douyin);
  hookMakeRequest(targets.wxSph);
  hookRequestApi(targets.kwai);
  installWindowLoadUrlHook();
  installAppLoginHook();
}
