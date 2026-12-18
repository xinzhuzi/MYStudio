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
 * 5. `net.request`：vendor `requestNet` 由它发出；把「无 session 的裸调用」按作用域
 *    补上代理 session（KWAI 分片上传就是这样绕过 proxy 参数的）。
 * 6. `session.fromPartition`：vendor 用 `persist:proxy-session-${Date.now()}` 命名
 *    一次性代理会话，同毫秒两次调用会拿到同一个 Session——命中该前缀时串行化，
 *    保证每次拿到的都是独立、proxy 已生效的 session。
 *
 * 并发隔离：作用域由 AsyncLocalStorage 承载，各账号/各操作互不串代理；
 * 显式传入的 proxy（发布 settings.proxy 等）优先于作用域。
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { app, BrowserWindow, net, session } from "electron";
import {
  egressProxyCredentials,
  egressProxyRules,
  egressProxySummary,
  isEgressProxyFailure,
} from "../../../../../lib/self-media/egress-proxy";

interface EgressScope {
  proxy: string;
  /** 作用域专属、已 await setProxy 完成的会话（供 vendor 裸 net.request 使用）。 */
  session?: SessionLikeObject;
  /** 作用域内是否出现过代理层失败（vendor 把异常折叠掉时靠它判因）。 */
  proxyFailure?: Error;
}

const egressProxyStorage = new AsyncLocalStorage<EgressScope>();

/** 记录一次代理层失败：vendor 吞掉异常的路径据此仍能还原真实原因。 */
export function noteEgressProxyFailure(error: unknown): void {
  const scope = egressProxyStorage.getStore();
  if (!scope) return;
  scope.proxyFailure = error instanceof Error ? error : new Error(String(error));
}

/** 取走并清空作用域内记录的代理失败（登录结束后判定一次）。 */
export function takeEgressProxyFailure(): Error | undefined {
  const scope = egressProxyStorage.getStore();
  if (!scope?.proxyFailure) return undefined;
  const failure = scope.proxyFailure;
  scope.proxyFailure = undefined;
  return failure;
}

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
  return egressProxyStorage.getStore()?.proxy;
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
  let scoped: SessionLikeObject | undefined;
  try {
    scoped = await createScopedProxySession(proxy);
  } catch {
    // 会话准备失败不阻断作用域：其余钩子（makeRequest/requestApi/loadURL）仍按作用域代理走，
    // 裸 net.request 退化为原始行为。
    scoped = undefined;
  }
  const scope: EgressScope = scoped ? { proxy, session: scoped } : { proxy };
  try {
    return await egressProxyStorage.run(scope, operation);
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
let netRequestHookInstalled = false;
let fromPartitionHookInstalled = false;
/** vendor 的代理会话分区前缀（requestNet.ts:47-49），命中即需要唯一化分配。 */
const VENDOR_PROXY_PARTITION_PREFIX = "persist:proxy-session-";
let proxySessionSequence = 0;

function nextScopedPartition(): string {
  proxySessionSequence += 1;
  return `${VENDOR_PROXY_PARTITION_PREFIX}scope-${process.pid}-${proxySessionSequence}`;
}

/**
 * 作用域进入时就建好专属会话并 await setProxy：vendor 的裸 `net.request` 是同步调用，
 * 只有会话在进入作用域时已经设好代理，才能保证那条请求一定走代理而不是直连。
 */
async function createScopedProxySession(proxy: string): Promise<SessionLikeObject | undefined> {
  const rules = egressProxyRules(proxy);
  const sessionModule = session as unknown as SessionModuleLike;
  if (!rules || typeof sessionModule.fromPartition !== "function") return undefined;
  const created = sessionModule.fromPartition(nextScopedPartition());
  if (!created || typeof created.setProxy !== "function") return undefined;
  await created.setProxy({ proxyRules: rules });
  return created;
}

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
    const scoped = currentEgressProxy();
    const pending = original.call(this, url, options, proxy || scoped || "");
    return Promise.resolve(pending).catch((error: unknown) => {
      if (isEgressProxyFailure(error)) noteEgressProxyFailure(error);
      throw error;
    });
  };
  hookedServices.add(service);
}

function hookRequestApi(service: unknown): void {
  if (!service || typeof service !== "object") return;
  const target = service as RequestApiServiceLike;
  if (typeof target.requestApi !== "function" || hookedServices.has(service)) return;
  const original = target.requestApi;
  target.requestApi = function patchedRequestApi(this: unknown, params: unknown) {
    const scoped = currentEgressProxy();
    const record = (params && typeof params === "object" ? params : {}) as Record<string, unknown>;
    const next = scoped && !record.proxy ? { ...record, proxy: scoped } : params;
    const pending = original.call(this, next);
    return Promise.resolve(pending).catch((error: unknown) => {
      if (isEgressProxyFailure(error)) noteEgressProxyFailure(error);
      throw error;
    });
  };
  hookedServices.add(service);
}

function installWindowLoadUrlHook(): void {
  if (windowHookInstalled) return;
  const ctor = (BrowserWindow as unknown as BrowserWindowConstructorLike | undefined)?.prototype;
  if (!ctor || typeof ctor.loadURL !== "function") return;
  const original = ctor.loadURL;
  ctor.loadURL = function patchedLoadURL(this: LoadUrlWindowLike, url: string, options?: unknown) {
    const scoped = currentEgressProxy();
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

interface NetRequestOptionsLike {
  session?: unknown;
  url?: string;
  [key: string]: unknown;
}

interface NetLike {
  request?: (options: NetRequestOptionsLike) => unknown;
}

interface SessionLikeObject {
  setProxy?: (config: { proxyRules: string }) => Promise<void>;
}

interface SessionModuleLike {
  fromPartition?: (partition: string, options?: unknown) => SessionLikeObject;
}

/**
 * vendor `requestNet` 里「没有传 proxy」的裸 `net.request` 调用（KWAI 分片上传就是一处）
 * 会落到默认会话直连。作用域内有代理时，给这类调用换上一个专属、已设好代理的会话。
 */
function installNetRequestHook(): void {
  if (netRequestHookInstalled) return;
  const netModule = net as unknown as NetLike;
  if (typeof netModule.request !== "function") return;
  const original = netModule.request;
  netModule.request = function patchedRequest(this: unknown, options: NetRequestOptionsLike) {
    const scope = egressProxyStorage.getStore();
    if (!scope?.session || !options || typeof options !== "object" || options.session) {
      return original.call(this, options);
    }
    return original.call(this, { ...options, session: scope.session });
  };
  netRequestHookInstalled = true;
}

/**
 * vendor 每次都新建 `persist:proxy-session-<Date.now()>`；同一毫秒内的第二次调用会命中
 * 已存在的 Session（`fromPartition` 对同名分区返回同一实例），两次 `setProxy` 互相覆盖，
 * 造成短暂串代理。命中该前缀时改用单调递增序号分区，天然不撞名。
 */
function installFromPartitionHook(): void {
  if (fromPartitionHookInstalled) return;
  const sessionModule = session as unknown as SessionModuleLike;
  if (typeof sessionModule.fromPartition !== "function") return;
  const original = sessionModule.fromPartition;
  sessionModule.fromPartition = function patchedFromPartition(this: unknown, partition: string, options?: unknown) {
    if (!partition.startsWith(VENDOR_PROXY_PARTITION_PREFIX)) return original.call(this, partition, options);
    proxySessionSequence += 1;
    const unique = `${VENDOR_PROXY_PARTITION_PREFIX}${process.pid}-${proxySessionSequence}`;
    return original.call(this, unique, options);
  };
  fromPartitionHookInstalled = true;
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
  installNetRequestHook();
  installFromPartitionHook();
}
