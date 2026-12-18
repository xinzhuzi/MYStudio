import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const events: string[] = [];
  const appListeners = new Map<string, Array<(...args: unknown[]) => void>>();
  class FakeWebContents {
    session = {
      setProxy: vi.fn(async (config: { proxyRules: string }) => {
        events.push(`setProxy:${config.proxyRules}`);
      }),
    };
  }
  class FakeBrowserWindow {
    webContents = new FakeWebContents();
    loadURL(url: string) {
      events.push(`loadURL:${url}`);
      return Promise.resolve();
    }
  }
  const app = {
    on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      const list = appListeners.get(event) ?? [];
      list.push(listener);
      appListeners.set(event, list);
    }),
  };
  /** 记录 fromPartition 拿到的分区名与 setProxy 调用顺序。 */
  const partitions: string[] = [];
  const proxyConfigs: Array<{ partition: string; proxyRules: string }> = [];
  class FakeSession {
    constructor(readonly partition: string) {}
    setProxy = vi.fn(async (config: { proxyRules: string }) => {
      proxyConfigs.push({ partition: this.partition, proxyRules: config.proxyRules });
    });
  }
  const sessionRegistry = new Map<string, FakeSession>();
  const sessionModule = {
    fromPartition: vi.fn((partition: string) => {
      partitions.push(partition);
      let created = sessionRegistry.get(partition);
      if (!created) {
        created = new FakeSession(partition);
        sessionRegistry.set(partition, created);
      }
      return created;
    }),
  };
  const netRequests: Array<Record<string, unknown>> = [];
  const netModule = {
    request: vi.fn((options: Record<string, unknown>) => {
      netRequests.push(options);
      return { on: () => undefined, end: () => undefined };
    }),
  };
  return {
    events, appListeners, FakeWebContents, FakeBrowserWindow, app,
    partitions, proxyConfigs, sessionRegistry, sessionModule, netRequests, netModule,
  };
});

vi.mock("electron", () => ({
  app: hoisted.app,
  BrowserWindow: hoisted.FakeBrowserWindow,
  net: hoisted.netModule,
  session: hoisted.sessionModule,
}));

import {
  currentEgressProxy,
  installEgressProxyHooks,
  noteEgressProxyFailure,
  runWithEgressProxy,
  takeEgressProxyFailure,
} from "./egress-proxy";

const makeRequest = vi.fn(async (_url: string, _options: unknown, proxy: string) => proxy);
const requestApi = vi.fn(async (params: { proxy?: string }) => params.proxy);
const xhsService = { makeRequest };
const kwaiService = { requestApi };

installEgressProxyHooks({
  xhs: xhsService,
  douyin: { makeRequest: vi.fn(async () => undefined) },
  wxSph: { makeRequest: vi.fn(async () => undefined) },
  kwai: kwaiService,
});

describe("compatibility egress proxy hooks", () => {
  beforeEach(() => {
    hoisted.events.length = 0;
    makeRequest.mockClear();
    requestApi.mockClear();
    hoisted.partitions.length = 0;
    hoisted.proxyConfigs.length = 0;
    hoisted.netRequests.length = 0;
    for (const listener of hoisted.appListeners.get("login") ?? []) listener;
  });

  it("injects the scoped proxy only when the caller passes no explicit proxy", async () => {
    expect(await xhsService.makeRequest("u", {}, "")).toBe("");
    expect(await xhsService.makeRequest("u", {}, "http://9.9.9.9:9")).toBe("http://9.9.9.9:9");

    const scopedProxy = "http://1.2.3.4:8080:alice:s3cret";
    const result = await runWithEgressProxy(scopedProxy, async () => {
      expect(currentEgressProxy()).toBe(scopedProxy);
      expect(await xhsService.makeRequest("u", {}, "http://9.9.9.9:9")).toBe("http://9.9.9.9:9");
      return xhsService.makeRequest("u", {}, "");
    });
    expect(result).toBe(scopedProxy);
    expect(currentEgressProxy()).toBeUndefined();
    expect(await xhsService.makeRequest("u", {}, "")).toBe("");
  });

  it("injects proxy into kwai requestApi params unless they already carry one", async () => {
    const scopedProxy = "http://1.2.3.4:8080";
    await runWithEgressProxy(scopedProxy, async () => {
      expect(await kwaiService.requestApi({})).toBe(scopedProxy);
      expect(await kwaiService.requestApi({ proxy: "http://8.8.8.8:8" })).toBe("http://8.8.8.8:8");
    });
    expect(await kwaiService.requestApi({})).toBeUndefined();
  });

  it("keeps concurrent proxy scopes isolated", async () => {
    const proxyA = "http://1.1.1.1:1111:u1:p1";
    const proxyB = "http://2.2.2.2:2222:u2:p2";
    const [resultA, resultB] = await Promise.all([
      runWithEgressProxy(proxyA, async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return xhsService.makeRequest("u", {}, "");
      }),
      runWithEgressProxy(proxyB, async () => xhsService.makeRequest("u", {}, "")),
    ]);
    expect(resultA).toBe(proxyA);
    expect(resultB).toBe(proxyB);
  });

  it("sets the session proxy for login windows before the first navigation", async () => {
    const win = new (hoisted.FakeBrowserWindow as unknown as new () => InstanceType<typeof hoisted.FakeBrowserWindow>)();
    await runWithEgressProxy("http://1.2.3.4:8080", async () => {
      await win.loadURL("https://creator.xiaohongshu.com/");
    });
    expect(win.webContents.session.setProxy).toHaveBeenCalledWith({
      proxyRules: "http=http://1.2.3.4:8080;https=http://1.2.3.4:8080",
    });
    expect(hoisted.events).toEqual([
      "setProxy:http=http://1.2.3.4:8080;https=http://1.2.3.4:8080",
      "loadURL:https://creator.xiaohongshu.com/",
    ]);

    hoisted.events.length = 0;
    await win.loadURL("https://example.test/");
    expect(hoisted.events).toEqual(["loadURL:https://example.test/"]);
  });

  it("fails closed when the scoped proxy is malformed", async () => {
    const win = new (hoisted.FakeBrowserWindow as unknown as new () => InstanceType<typeof hoisted.FakeBrowserWindow>)();
    await expect(runWithEgressProxy("garbage", async () => win.loadURL("https://example.test/"))).rejects.toThrow("代理地址不合法");
  });

  it("answers Chromium proxy authentication only while a credentialed proxy scope is active", async () => {
    const listener = hoisted.appListeners.get("login")?.[0];
    expect(typeof listener).toBe("function");
    const preventDefault = vi.fn();
    const callback = vi.fn();
    const authInfo = { isProxy: true, host: "1.2.3.4", port: 8080 };

    listener?.({ preventDefault }, null, null, authInfo, callback);
    expect(callback).not.toHaveBeenCalled();

    await runWithEgressProxy("http://1.2.3.4:8080:alice:s3cret", async () => {
      listener?.({ preventDefault }, null, null, authInfo, callback);
      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(callback).toHaveBeenCalledWith("alice", "s3cret");

      preventDefault.mockClear();
      callback.mockClear();
      listener?.({ preventDefault }, null, null, { ...authInfo, isProxy: false }, callback);
      expect(callback).not.toHaveBeenCalled();
    });

    preventDefault.mockClear();
    callback.mockClear();
    listener?.({ preventDefault }, null, null, authInfo, callback);
    expect(callback).not.toHaveBeenCalled();
  });
  it("gives vendor bare net.request calls the scoped proxy session", async () => {
    const proxy = "http://1.2.3.4:8080";
    await runWithEgressProxy(proxy, async () => {
      // vendor Kwai/index.ts:111 就是这种「不带 session/proxy」的裸调用
      hoisted.netModule.request({ method: "POST", url: "https://upload.kuaishouzt.com/api/upload/fragment" });
    });
    expect(hoisted.proxyConfigs).toHaveLength(1);
    expect(hoisted.proxyConfigs[0].proxyRules).toBe(`http=${proxy};https=${proxy}`);
    expect(hoisted.netRequests).toHaveLength(1);
    expect(hoisted.netRequests[0].session).toBeTruthy();
    expect(hoisted.partitions[0]).toMatch(/^persist:proxy-session:?/);
  });

  it("leaves bare net.request untouched when a caller supplies its own session", async () => {
    const explicitSession = { setProxy: vi.fn() };
    await runWithEgressProxy("http://1.2.3.4:8080", async () => {
      hoisted.netModule.request({ session: explicitSession });
    });
    expect(hoisted.netRequests[0].session).toBe(explicitSession);
  });

  it("leaves bare net.request direct when no proxy scope is active", async () => {
    hoisted.netModule.request({ url: "https://example.test/x" });
    expect(hoisted.netRequests[0].session).toBeUndefined();
  });

  it("never reuses a vendor proxy partition name inside the same millisecond", async () => {
    const sessionModule = hoisted.sessionModule;
    // vendor requestNet.ts:47-49 用 Date.now() 命名，这里同毫秒调用两次
    const first = sessionModule.fromPartition("persist:proxy-session-1797599999999");
    const second = sessionModule.fromPartition("persist:proxy-session-1797599999999");
    expect(first).not.toBe(second);
    expect(hoisted.partitions[0]).not.toBe(hoisted.partitions[1]);
    expect(hoisted.partitions[0]).toContain("persist:proxy-session-");
  });

  it("keeps established partition names untouched for non-vendor callers", () => {
    const sessionModule = hoisted.sessionModule;
    sessionModule.fromPartition("persist:mystudio-self-media-oauth-tiktok");
    expect(hoisted.partitions[0]).toBe("persist:mystudio-self-media-oauth-tiktok");
  });

  it("records a proxy failure inside the scope so vendor-collapsed errors stay explainable", async () => {
    await runWithEgressProxy("http://1.2.3.4:8080", async () => {
      noteEgressProxyFailure(new Error("net::ERR_PROXY_CONNECTION_FAILED"));
      const failure = takeEgressProxyFailure();
      expect(failure?.message).toContain("ERR_PROXY_CONNECTION_FAILED");
      expect(takeEgressProxyFailure()).toBeUndefined();
    });
  });

  it("only records proxy-layer failures raised through the hooked services", async () => {
    const failing = { makeRequest: vi.fn(async (_url: string, _options: unknown, _proxy: string): Promise<unknown> => { throw new Error("net::ERR_TUNNEL_CONNECTION_FAILED"); }) };
    installEgressProxyHooks({ douyin: failing });
    await runWithEgressProxy("http://1.2.3.4:8080", async () => {
      try {
        await failing.makeRequest("u", {}, "");
      } catch {
        // vendor 会自行折叠，这里只验证记录
      }
      expect(takeEgressProxyFailure()?.message).toContain("ERR_TUNNEL_CONNECTION_FAILED");
    });
  });

  it("does not record a non-proxy error as a proxy failure", async () => {
    const failing = { makeRequest: vi.fn(async (_url: string, _options: unknown, _proxy: string): Promise<unknown> => { throw new Error("login expired"); }) };
    installEgressProxyHooks({ wxSph: failing });
    await runWithEgressProxy("http://1.2.3.4:8080", async () => {
      try {
        await failing.makeRequest("u", {}, "");
      } catch {
        // ignore
      }
      expect(takeEgressProxyFailure()).toBeUndefined();
    });
  });
});
