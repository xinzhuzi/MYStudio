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
  return { events, appListeners, FakeWebContents, FakeBrowserWindow, app };
});

vi.mock("electron", () => ({ app: hoisted.app, BrowserWindow: hoisted.FakeBrowserWindow }));

import { currentEgressProxy, installEgressProxyHooks, runWithEgressProxy } from "./egress-proxy";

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
});
