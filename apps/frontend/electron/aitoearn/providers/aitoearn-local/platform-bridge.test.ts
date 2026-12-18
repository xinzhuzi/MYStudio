import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  safeStorage: {
    isEncryptionAvailable: vi.fn(() => true),
    encryptString: vi.fn((value: string) => Buffer.from(value)),
    decryptString: vi.fn((value: Buffer) => value.toString()),
  },
  xhsLogin: vi.fn(),
  takenProxyFailure: undefined as Error | undefined,
}));

vi.mock("electron", () => ({ safeStorage: mocks.safeStorage }));
vi.mock("@aitoearn/xhs", () => ({
  xiaohongshuService: {
    loginOrView: mocks.xhsLogin,
    getUserInfo: vi.fn(async () => ({})),
    publishImageWorkApi: vi.fn(),
    publishVideoWorkApi: vi.fn(),
  },
}));
vi.mock("@aitoearn/douyin", () => ({
  douyinService: {
    loginOrView: vi.fn(),
    checkLoginStatus: vi.fn(),
    publishImageWorkApi: vi.fn(),
    publishVideoWorkApi: vi.fn(),
  },
}));
vi.mock("@aitoearn/wx", () => ({
  shipinhaoService: {
    loginOrView: vi.fn(),
    checkLoginStatus: vi.fn(),
    getUserInfo: vi.fn(async () => ({})),
    publishVideoWorkApi: vi.fn(),
  },
}));
vi.mock("@aitoearn/kwai", () => ({
  kwaiPub: {
    login: vi.fn(),
    getAccountInfo: vi.fn(),
    pubVideo: vi.fn(),
  },
}));
vi.mock("./compatibility/login-window", () => ({
  withDestroyedWindowDevToolsGuard: <T>(operation: () => Promise<T>) => operation(),
  withLoginWindowCloseCancellation: <T>(operation: () => Promise<T>) => operation(),
}));
vi.mock("./compatibility/egress-proxy", () => ({
  installEgressProxyHooks: vi.fn(),
  runWithEgressProxy: <T>(_proxy: string | undefined, operation: () => Promise<T>) => operation(),
  currentEgressProxy: () => undefined,
  takeEgressProxyFailure: () => mocks.takenProxyFailure,
  noteEgressProxyFailure: vi.fn(),
}));

import { xiaohongshuService } from "@aitoearn/xhs";
import { douyinService } from "@aitoearn/douyin";
import { shipinhaoService } from "@aitoearn/wx";
import { kwaiPub } from "@aitoearn/kwai";
import type { SelfMediaProviderPublishContext } from "../../provider-registry";
import { SelfMediaProviderError } from "../../provider-registry";
import { createLocalAccountVault } from "../../local-account-vault";
import type { PlatformAdapterTransport } from "./platforms";
import { PlatformAdapterError } from "./platforms";
import { createAitoearnLocalPlatformBridge } from "./platform-bridge";

function createOfficialTransport(): PlatformAdapterTransport {
  return {
    authenticate: vi.fn(async () => ({ authenticated: true })),
    listAccounts: vi.fn(async () => [{ accountId: "twitter-account", displayName: "X 账号", status: "online" as const }]),
    publish: vi.fn(async () => ({ taskId: "bridge-task", providerTaskId: "provider-task", status: "running" as const, progress: 25 })),
    poll: vi.fn(async () => ({ taskId: "provider-task", status: "success" as const, progress: 100, resultUrl: "https://x.example.test/post/1" })),
    cancel: vi.fn(async () => ({ taskId: "provider-task", status: "canceled" as const, progress: 100 })),
  };
}

function createPublishContext(): SelfMediaProviderPublishContext {
  return {
    projectId: "project-1",
    draft: {
      id: "draft-1",
      projectId: "project-1",
      contentType: "image-text",
      title: "标题",
      description: "描述",
      topics: ["漫剧"],
      assets: [{ assetId: "image-1", projectId: "project-1", kind: "image" }],
      accountIds: ["twitter-account"],
      visibility: "public",
      platformOptions: { platform: "twitter" },
      updatedAt: "2026-07-27T00:00:00.000Z",
    },
    task: {
      id: "task-1",
      attemptId: "attempt-1",
      projectId: "project-1",
      providerId: "aitoearn-local",
      accountId: "twitter-account",
      sourceAssetIds: ["image-1"],
      status: "running",
      progress: 0,
      createdAt: "2026-07-27T00:00:00.000Z",
      updatedAt: "2026-07-27T00:00:00.000Z",
    },
    resolveAsset: vi.fn(async (assetId) => ({ assetId, kind: "image" as const, url: "https://assets.example.test/image.png" })),
    emitProgress: vi.fn(),
  };
}

function createLocalPublishContext(
  platform: "xhs" | "douyin" | "wxSph" | "KWAI",
  accountId: string,
  assetRoot: string,
): SelfMediaProviderPublishContext {
  return {
    projectId: "project-1",
    draft: {
      id: "draft-local-1",
      projectId: "project-1",
      contentType: "video",
      title: "标题",
      description: "描述",
      topics: ["漫剧"],
      cover: { assetId: "cover-1", projectId: "project-1", kind: "image" },
      assets: [{ assetId: "video-1", projectId: "project-1", kind: "video" }],
      accountIds: [accountId],
      visibility: "public",
      platformOptions: { platform },
      updatedAt: "2026-07-27T00:00:00.000Z",
    },
    task: {
      id: `task-${platform}-1`,
      attemptId: "attempt-local-1",
      projectId: "project-1",
      providerId: "aitoearn-local",
      accountId,
      sourceAssetIds: ["video-1"],
      status: "running",
      progress: 0,
      createdAt: "2026-07-27T00:00:00.000Z",
      updatedAt: "2026-07-27T00:00:00.000Z",
    },
    resolveAsset: vi.fn(async (assetId: string) => assetId === "video-1"
      ? { assetId, kind: "video" as const, url: path.join(assetRoot, "video.mp4") }
      : { assetId, kind: "image" as const, url: path.join(assetRoot, "cover.png") }),
    emitProgress: vi.fn(),
  };
}

describe("AiToEarn local platform bridge", () => {
  const root = path.join(os.tmpdir(), `mystudio-platform-bridge-${process.pid}`);

  beforeEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
    vi.clearAllMocks();
    mocks.safeStorage.isEncryptionAvailable.mockReturnValue(true);
    mocks.xhsLogin.mockResolvedValue({
      success: true,
      data: { cookie: JSON.stringify([{ name: "sid", value: "session-secret" }]) },
    });
    mocks.takenProxyFailure = undefined;
  });

  it("routes official login, account, publish, poll, and cancel operations through the configured transport", async () => {
    const transport = createOfficialTransport();
    const vault = createLocalAccountVault(root);
    await vault.upsert({
      id: "twitter-account",
      platform: "twitter",
      providerAccountId: "provider-user-1",
      displayName: "X 账号",
      credential: { kind: "oauth", accessToken: "access-token" },
      updatedAt: "2026-07-27T00:00:00.000Z",
    });
    const bridge = createAitoearnLocalPlatformBridge({
      userDataPath: root,
      platformTransports: { twitter: transport },
    });

    await expect(bridge.startLogin("project-1", "twitter")).resolves.toEqual({ started: true });
    await expect(bridge.listAccounts("project-1")).resolves.toEqual([
      expect.objectContaining({ id: "twitter-account", platform: "twitter", status: "online" }),
    ]);

    const context = createPublishContext();
    await expect(bridge.publish(context)).resolves.toMatchObject({
      status: "running",
      progress: 25,
      providerTaskId: "provider-task",
    });
    expect(transport.publish).toHaveBeenCalledWith(expect.objectContaining({
      accountId: "twitter-account",
      contentType: "image-text",
      assets: [{ assetId: "image-1", kind: "image", url: "https://assets.example.test/image.png" }],
    }));

    const task = { ...context.task, providerTaskId: "provider-task" };
    await expect(bridge.poll(task)).resolves.toMatchObject({ status: "success", progress: 100 });
    await expect(bridge.cancel(task)).resolves.toMatchObject({ status: "canceled", progress: 100 });
    expect(transport.poll).toHaveBeenCalledWith({ accountId: "twitter-account", taskId: "provider-task" });
    expect(transport.cancel).toHaveBeenCalledWith({ accountId: "twitter-account", taskId: "provider-task" });
  });

  it("normalizes an unavailable official transport without exposing adapter errors", async () => {
    const transport: PlatformAdapterTransport = {
      ...createOfficialTransport(),
      publish: vi.fn(async () => {
        throw new PlatformAdapterError("twitter", "publish", "transport-unavailable", "X 发布通道不可用");
      }),
    };
    await createLocalAccountVault(root).upsert({
      id: "twitter-account",
      platform: "twitter",
      providerAccountId: "provider-user-1",
      displayName: "X 账号",
      credential: { kind: "oauth", accessToken: "access-token" },
      updatedAt: "2026-07-27T00:00:00.000Z",
    });
    const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root, platformTransports: { twitter: transport } });

    await expect(bridge.publish(createPublishContext())).rejects.toEqual(expect.objectContaining({
      name: "SelfMediaProviderError",
      code: "platform-transport-unavailable",
      message: "X 发布通道不可用",
    } satisfies Partial<SelfMediaProviderError>));
  });

  it("keeps sensitive vendor calls concurrent while scrubbing credential-shaped logs", async () => {
    const cookieJson = JSON.stringify([{ name: "sid", value: "session-secret-value" }]);
    let activeCalls = 0;
    let maxActiveCalls = 0;
    mocks.xhsLogin.mockImplementation(async () => {
      activeCalls += 1;
      maxActiveCalls = Math.max(maxActiveCalls, activeCalls);
      console.log("xhs login started");
      console.log(cookieJson);
      console.log({ cookie: "opaque-cookie-json", note: "keep" });
      await new Promise((resolve) => setTimeout(resolve, 0));
      activeCalls -= 1;
      return { success: true, data: { cookie: cookieJson } };
    });
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root });
      await Promise.all([
        bridge.startLogin("project-1", "xhs"),
        bridge.startLogin("project-1", "xhs"),
      ]);
      expect(maxActiveCalls).toBe(2);
      expect(consoleLog).toHaveBeenCalledWith("xhs login started");
      expect(consoleLog).toHaveBeenCalledWith('[{"name":"sid","value":"[redacted]"}]');
      expect(consoleLog).toHaveBeenCalledWith({ cookie: "[redacted]", note: "keep" });
      expect(JSON.stringify(consoleLog.mock.calls)).not.toContain("session-secret-value");
    } finally {
      consoleLog.mockRestore();
    }
  });

  it("redacts stored cookie values during account checks without erasing diagnostics", async () => {
    await createLocalAccountVault(root).upsert({
      id: "xhs-account",
      platform: "xhs",
      displayName: "小红书账号",
      credential: { cookies: [{ name: "sid", value: "stored-cookie-value" }] },
      updatedAt: "2026-07-27T00:00:00.000Z",
    });
    vi.mocked(xiaohongshuService.getUserInfo).mockImplementationOnce(async () => {
      console.log("check online started");
      console.log('cookies=[{"name":"sid","value":"stored-cookie-value"}]');
      console.info({ token: "opaque", stage: "keep" });
      return {};
    });
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const consoleInfo = vi.spyOn(console, "info").mockImplementation(() => undefined);
    try {
      const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root });
      await bridge.listAccounts("project-1");
      expect(consoleLog).toHaveBeenCalledWith("check online started");
      expect(consoleInfo).toHaveBeenCalledWith({ token: "[redacted]", stage: "keep" });
      expect(JSON.stringify(consoleLog.mock.calls)).not.toContain("stored-cookie-value");
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain("stored-cookie-value");
    } finally {
      consoleLog.mockRestore();
      consoleInfo.mockRestore();
    }
  });

  it("reuses a stable local account id when the vendor login omits user information", async () => {
    const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root });
    await bridge.startLogin("project-1", "xhs");
    mocks.xhsLogin.mockResolvedValue({
      success: true,
      data: { cookie: JSON.stringify([{ name: "sid", value: "rotated-session-secret" }]) },
    });
    await bridge.startLogin("project-1", "xhs");

    const accounts = await createLocalAccountVault(root).list();
    expect(accounts).toHaveLength(1);
    expect(accounts[0].id).toMatch(/^aitoearn-local:xhs:/);
  });

  it("returns a typed failure when safeStorage cannot save a local login", async () => {
    mocks.safeStorage.isEncryptionAvailable.mockReturnValue(false);
    const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root });

    await expect(bridge.startLogin("project-1", "xhs")).rejects.toEqual(expect.objectContaining({
      name: "SelfMediaProviderError",
      code: "credential-unavailable",
      retryable: false,
    } satisfies Partial<SelfMediaProviderError>));
  });

  it("fails closed when polling has no account or a vendor platform has no poll transport", async () => {
    const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root });
    const task = createPublishContext().task;
    await expect(bridge.poll(task)).rejects.toEqual(expect.objectContaining({
      code: "account-not-found",
    } satisfies Partial<SelfMediaProviderError>));

    await createLocalAccountVault(root).upsert({
      id: task.accountId,
      platform: "xhs",
      displayName: "小红书账号",
      credential: { cookies: [{ name: "sid", value: "session-secret" }] },
      updatedAt: "2026-07-27T00:00:00.000Z",
    });
    await expect(bridge.poll(task)).rejects.toEqual(expect.objectContaining({
      code: "poll-not-supported",
    } satisfies Partial<SelfMediaProviderError>));
  });

  it("binds a per-account proxy at login and only exposes a masked egress summary", async () => {
    mocks.xhsLogin.mockImplementationOnce(async () => {
      console.log("login-with-proxy", "http://1.2.3.4:8080:alice:s3cret-pass");
      return {
        success: true,
        data: {
          cookie: JSON.stringify([{ name: "sid", value: "session-secret" }]),
          userInfo: { authorId: "proxy-user", nickname: "代理号" },
        },
      };
    });
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root });
      await bridge.startLogin("project-1", "xhs", "http://alice:s3cret-pass@1.2.3.4:8080");

      const vault = createLocalAccountVault(root);
      const [summary] = await vault.list();
      expect(summary).toBeTruthy();
      const record = await vault.get(summary.id);
      expect((record?.credential as { proxy?: string }).proxy).toBe("http://1.2.3.4:8080:alice:s3cret-pass");

      const raw = await fs.readFile(path.join(root, "self-media", "accounts.json"), "utf8");
      expect(raw).not.toContain("s3cret-pass");

      const accounts = await bridge.listAccounts("project-1");
      expect(accounts).toEqual([
        expect.objectContaining({ id: summary.id, egressProxy: "http://1.2.3.4:8080" }),
      ]);
      expect(JSON.stringify(accounts)).not.toContain("s3cret-pass");
      expect(JSON.stringify(consoleLog.mock.calls)).not.toContain("s3cret-pass");
      expect(consoleLog).toHaveBeenCalledWith("login-with-proxy", "[redacted]");
    } finally {
      consoleLog.mockRestore();
    }
  });

  it("rejects invalid proxy input before touching vendor login", async () => {
    const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root });
    await expect(bridge.startLogin("project-1", "xhs", "ftp://1.2.3.4:21")).rejects.toEqual(expect.objectContaining({
      name: "SelfMediaProviderError",
      code: "invalid-proxy",
    } satisfies Partial<SelfMediaProviderError>));
    await expect(bridge.startLogin("project-1", "twitter", "http://1.2.3.4:8080")).rejects.toEqual(expect.objectContaining({
      code: "proxy-not-supported",
    } satisfies Partial<SelfMediaProviderError>));
    expect(mocks.xhsLogin).not.toHaveBeenCalled();
  });

  it("publishes through the account-bound proxy for every cookie platform", async () => {
    const vault = createLocalAccountVault(root);
    const proxy = "http://1.2.3.4:8080:alice:s3cret";
    const accounts: Array<["xhs" | "douyin" | "wxSph" | "KWAI", string]> = [
      ["xhs", "account-xhs"],
      ["douyin", "account-douyin"],
      ["wxSph", "account-wxSph"],
      ["KWAI", "account-kwai"],
    ];
    for (const [platform, accountId] of accounts) {
      await vault.upsert({
        id: accountId,
        platform,
        displayName: platform,
        credential: { cookies: [{ name: "sid", value: "cookie-secret" }], proxy },
        updatedAt: "2026-07-27T00:00:00.000Z",
      });
    }
    vi.mocked(xiaohongshuService.publishVideoWorkApi).mockResolvedValue({
      publishTime: 1, publishId: "xhs-publish", shareLink: "https://xhs.example.test/1",
    });
    vi.mocked(douyinService.publishVideoWorkApi).mockResolvedValue({
      publishTime: 1, publishId: "dy-publish", shareLink: "https://douyin.example.test/1",
    });
    vi.mocked(shipinhaoService.publishVideoWorkApi).mockResolvedValue({
      publishTime: 1, publishId: "sph-publish", shareLink: "https://sph.example.test/1",
    });
    vi.mocked(kwaiPub.pubVideo).mockResolvedValue({ publishId: "kwai-publish", shareLink: "https://kwai.example.test/1" });

    const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root, allowedAssetRoots: () => [root] });
    for (const [platform, accountId] of accounts) {
      await expect(bridge.publish(createLocalPublishContext(platform, accountId, root))).resolves.toMatchObject({
        status: "success",
        progress: 100,
      });
    }
    const xhsSettings = vi.mocked(xiaohongshuService.publishVideoWorkApi).mock.calls.at(-1)?.[2] as { proxy?: string };
    expect(xhsSettings.proxy).toBe(proxy);
    const douyinSettings = vi.mocked(douyinService.publishVideoWorkApi).mock.calls.at(-1)?.[3] as { proxyIp?: string };
    expect(douyinSettings.proxyIp).toBe(proxy);
    const wxSphSettings = vi.mocked(shipinhaoService.publishVideoWorkApi).mock.calls.at(-1)?.[2] as { proxy?: string };
    expect(wxSphSettings.proxy).toBe(proxy);
    const kwaiParams = vi.mocked(kwaiPub.pubVideo).mock.calls.at(-1)?.[0] as { proxy?: string };
    expect(kwaiParams.proxy).toBe(proxy);
  });

  it("maps proxy transport failures to a distinct egress error code", async () => {
    const vault = createLocalAccountVault(root);
    await vault.upsert({
      id: "account-xhs",
      platform: "xhs",
      displayName: "小红书账号",
      credential: { cookies: [{ name: "sid", value: "cookie-secret" }], proxy: "http://1.2.3.4:8080:alice:s3cret" },
      updatedAt: "2026-07-27T00:00:00.000Z",
    });
    vi.mocked(xiaohongshuService.publishVideoWorkApi).mockRejectedValueOnce(new Error("net::ERR_PROXY_CONNECTION_FAILED"));
    const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root, allowedAssetRoots: () => [root] });
    await expect(bridge.publish(createLocalPublishContext("xhs", "account-xhs", root))).rejects.toEqual(expect.objectContaining({
      code: "egress-proxy-failed",
      retryable: true,
    } satisfies Partial<SelfMediaProviderError>));
  });

  it("reports proxy failures during account checks distinctly instead of login-expired", async () => {
    const vault = createLocalAccountVault(root);
    await vault.upsert({
      id: "account-xhs",
      platform: "xhs",
      displayName: "小红书账号",
      credential: { cookies: [{ name: "sid", value: "cookie-secret" }], proxy: "http://1.2.3.4:8080:alice:s3cret" },
      updatedAt: "2026-07-27T00:00:00.000Z",
    });
    vi.mocked(xiaohongshuService.getUserInfo).mockRejectedValueOnce(new Error("net::ERR_PROXY_CONNECTION_FAILED"));
    const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root });
    const accounts = await bridge.listAccounts("project-1");
    expect(accounts).toEqual([expect.objectContaining({
      id: "account-xhs",
      status: "error",
      errorCode: "egress-proxy-failed",
      egressProxy: "http://1.2.3.4:8080",
    })]);
  });

  it("reports egress-proxy-failed when wxSph login collapses a proxy error", async () => {
    // vendor shipinhao loginOrView 内部 catch 后统一返回 {success:false,error:'获取失败'}
    vi.mocked(shipinhaoService.loginOrView).mockResolvedValueOnce({ success: false, error: "获取失败" });
    mocks.takenProxyFailure = new Error("net::ERR_PROXY_CONNECTION_FAILED");
    const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root });
    await expect(bridge.startLogin("project-1", "wxSph", "http://1.2.3.4:8080")).rejects.toEqual(expect.objectContaining({
      name: "SelfMediaProviderError",
      code: "egress-proxy-failed",
    } satisfies Partial<SelfMediaProviderError>));
  });

  it("still reports login-failed for wxSph when no proxy failure was recorded", async () => {
    vi.mocked(shipinhaoService.loginOrView).mockResolvedValueOnce({ success: false, error: "获取失败" });
    mocks.takenProxyFailure = undefined;
    const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root });
    await expect(bridge.startLogin("project-1", "wxSph", "http://1.2.3.4:8080")).rejects.toEqual(expect.objectContaining({
      code: "login-failed",
    } satisfies Partial<SelfMediaProviderError>));
  });

  it("updates and clears a bound account proxy through the vault", async () => {
    const vault = createLocalAccountVault(root);
    await vault.upsert({
      id: "account-xhs",
      platform: "xhs",
      displayName: "小红书账号",
      credential: { cookies: [{ name: "sid", value: "cookie-secret" }] },
      updatedAt: "2026-07-27T00:00:00.000Z",
    });
    const bridge = createAitoearnLocalPlatformBridge({ userDataPath: root });
    const setAccountProxy = bridge.setAccountProxy;
    if (!setAccountProxy) throw new Error("setAccountProxy missing");
    await setAccountProxy("account-xhs", "http://alice:s3cret@1.2.3.4:8080");
    let record = await vault.get("account-xhs");
    expect((record?.credential as { proxy?: string }).proxy).toBe("http://1.2.3.4:8080:alice:s3cret");
    expect((await bridge.listAccounts("project-1"))[0].egressProxy).toBe("http://1.2.3.4:8080");
    await setAccountProxy("account-xhs", null);
    record = await vault.get("account-xhs");
    expect((record?.credential as { proxy?: string }).proxy).toBeUndefined();
    await expect(setAccountProxy("account-xhs", "ftp://1.1.1.1:21")).rejects.toEqual(expect.objectContaining({ code: "invalid-proxy" }));
    await expect(setAccountProxy("missing-account", null)).rejects.toEqual(expect.objectContaining({ code: "account-not-found" }));
  });
});
