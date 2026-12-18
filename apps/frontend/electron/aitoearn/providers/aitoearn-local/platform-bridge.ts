/* eslint-disable no-console -- 日志基础设施:包装/恢复 console 方法 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  getSelfMediaCapabilities,
  isSelfMediaPublishable,
} from "../../../../lib/self-media/capabilities";
import type { SelfMediaAccount, SelfMediaDraft, SelfMediaPlatform } from "../../../../types/self-media";
import {
  SelfMediaProviderError,
  type AitoearnLocalPlatformBridge,
  type SelfMediaProviderPublishContext,
  type SelfMediaProviderTaskResult,
} from "../../provider-registry";
import { createLocalAccountVault, isLocalSessionAccountCredential, type LocalAccountCredential, type LocalAccountRecord } from "../../local-account-vault";
import { parseSafeRemoteAssetUrl, resolveSafeLocalAssetPath } from "./asset-safety";
import {
  createPlatformAdapterRegistry,
  PlatformAdapterError,
  type PlatformAdapterTransport,
  type PlatformId,
  type PlatformTaskProjection,
} from "./platforms";
import { xiaohongshuService } from "@aitoearn/xhs";
import { douyinService } from "@aitoearn/douyin";
import { shipinhaoService } from "@aitoearn/wx";
import { kwaiPub } from "@aitoearn/kwai";
import {
  withDestroyedWindowDevToolsGuard,
  withLoginWindowCloseCancellation,
} from "./compatibility/login-window";
import { installEgressProxyHooks, runWithEgressProxy, takeEgressProxyFailure } from "./compatibility/egress-proxy";
import {
  egressProxySecrets,
  egressProxySummary,
  isEgressProxyFailure,
  isEgressProxyFailureMessage,
  normalizeEgressProxyInput,
} from "../../../../lib/self-media/egress-proxy";

type LocalPlatform = Extract<SelfMediaPlatform, "xhs" | "douyin" | "wxSph" | "KWAI">;
type Cookie = Electron.Cookie;

const PLATFORM_NAMES: Record<LocalPlatform, string> = {
  xhs: "小红书",
  douyin: "抖音",
  wxSph: "视频号",
  KWAI: "快手",
};

function isLocalPlatform(value: SelfMediaPlatform): value is LocalPlatform {
  return value === "xhs" || value === "douyin" || value === "wxSph" || value === "KWAI";
}

function isKnownPlatform(value: unknown): value is SelfMediaPlatform {
  return typeof value === "string" && Boolean(getSelfMediaCapabilities("aitoearn-local", value as SelfMediaPlatform));
}

function parseCookies(value: unknown): Cookie[] {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  if (!Array.isArray(parsed)) throw new Error("平台凭据格式无效");
  return parsed.filter((cookie): cookie is Cookie => Boolean(cookie && typeof cookie === "object" && typeof (cookie as { name?: unknown }).name === "string" && typeof (cookie as { value?: unknown }).value === "string"));
}

function identityFromUserInfo(userInfo: unknown, fallback: string) {
  if (!userInfo || typeof userInfo !== "object") return fallback;
  const value = userInfo as Record<string, unknown>;
  const nested = value.data && typeof value.data === "object" ? value.data as Record<string, unknown> : value;
  const user = nested.userInfo && typeof nested.userInfo === "object" ? nested.userInfo as Record<string, unknown> : nested.user as Record<string, unknown> | undefined;
  const identity = [value.authorId, value.uid, value.userId, value.id, nested.authorId, nested.uid, nested.userId, nested.id, user?.userId, user?.id].find((item): item is string | number => typeof item === "string" || typeof item === "number");
  return identity === undefined ? fallback : String(identity);
}

function displayNameFromUserInfo(userInfo: unknown, fallback: string) {
  if (!userInfo || typeof userInfo !== "object") return fallback;
  const value = userInfo as Record<string, unknown>;
  const nested = value.data && typeof value.data === "object" ? value.data as Record<string, unknown> : value;
  const user = nested.userInfo && typeof nested.userInfo === "object" ? nested.userInfo as Record<string, unknown> : nested.user as Record<string, unknown> | undefined;
  const name = [value.nickname, value.name, nested.nickname, nested.name, user?.name, user?.nickname].find((item): item is string => typeof item === "string" && item.trim().length > 0);
  return name?.trim() || fallback;
}

function avatarFromUserInfo(userInfo: unknown) {
  if (!userInfo || typeof userInfo !== "object") return undefined;
  const value = userInfo as Record<string, unknown>;
  const nested = value.data && typeof value.data === "object" ? value.data as Record<string, unknown> : value;
  const user = nested.userInfo && typeof nested.userInfo === "object" ? nested.userInfo as Record<string, unknown> : nested.user as Record<string, unknown> | undefined;
  const avatar = [value.avatar, value.avatarUrl, nested.avatar, nested.avatarUrl, user?.avatar].find((item): item is string => typeof item === "string" && item.startsWith("http"));
  return avatar;
}

function accountId(platform: LocalPlatform, identity: string) {
  const digest = createHash("sha256").update(`${platform}:${identity}`).digest("hex").slice(0, 20);
  return `aitoearn-local:${platform}:${digest}`;
}

function accountEgressProxy(credential: LocalAccountCredential): string | undefined {
  return isLocalSessionAccountCredential(credential) ? egressProxySummary(credential.proxy) : undefined;
}

function toAccount(record: LocalAccountRecord, status: SelfMediaAccount["status"], errorCode?: string): SelfMediaAccount {
  const capabilities = getSelfMediaCapabilities("aitoearn-local", record.platform);
  if (!capabilities) throw new Error(`未注册的平台能力：${record.platform}`);
  const egressProxy = accountEgressProxy(record.credential);
  return {
    id: record.id,
    providerId: "aitoearn-local",
    platform: record.platform,
    displayName: record.displayName,
    avatarUrl: record.avatarUrl,
    status,
    capabilities,
    lastCheckedAt: new Date().toISOString(),
    errorCode,
    ...(egressProxy ? { egressProxy } : {}),
  };
}

function credentialCookies(credential: LocalAccountCredential) {
  if (!isLocalSessionAccountCredential(credential)) {
    throw new SelfMediaProviderError("aitoearn-local", "credential-invalid", "本地平台凭据类型无效，请重新登录", false);
  }
  try {
    return parseCookies(credential.cookies);
  } catch {
    throw new SelfMediaProviderError("aitoearn-local", "credential-invalid", "本地平台凭据已损坏，请重新登录", false);
  }
}

const REDACTED = "[redacted]";
const SECRET_KEY_PATTERN = /cookie|token|secret|password|privatekey|webprotect|authorization|localstorage|proxy/i;
const MIN_SECRET_LENGTH = 4;

function credentialSecrets(cookies: Cookie[], localStorage?: string, proxy?: string): string[] {
  const secrets = cookies.flatMap((cookie) => [cookie.value, `${cookie.name}=${cookie.value}`]);
  if (localStorage) {
    secrets.push(localStorage);
    try {
      const walk = (value: unknown): void => {
        if (typeof value === "string") {
          secrets.push(value);
          return;
        }
        if (value && typeof value === "object") Object.values(value).forEach(walk);
      };
      walk(JSON.parse(localStorage));
    } catch {
      // localStorage 不是 JSON 时整体字符串已进 secrets
    }
  }
  secrets.push(...egressProxySecrets(proxy));
  return secrets.filter((secret) => secret.length >= MIN_SECRET_LENGTH);
}

function scrubSecrets(text: string, secrets: readonly string[]): string {
  let result = text;
  for (const secret of secrets) {
    if (result.includes(secret)) result = result.split(secret).join(REDACTED);
  }
  return result;
}

function containsCredentialShape(value: unknown, seen = new WeakSet<object>()): boolean {
  if (!value || typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) return value.some((item) => containsCredentialShape(item, seen));
  const record = value as Record<string, unknown>;
  if (typeof record.name === "string" && typeof record.value === "string") return true;
  return Object.entries(record).some(([key, child]) => SECRET_KEY_PATTERN.test(key) || containsCredentialShape(child, seen));
}

function redactString(value: string, secrets: readonly string[]): string {
  const scrubbed = scrubSecrets(value, secrets);
  if (scrubbed !== value) return scrubbed;
  const start = value.trimStart().charAt(0);
  if ((start !== "{" && start !== "[") || value.length > 20_000) return value;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!containsCredentialShape(parsed)) return value;
    return JSON.stringify(redactValue(parsed, secrets));
  } catch {
    return value;
  }
}

function redactValue(value: unknown, secrets: readonly string[], seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") return redactString(value, secrets);
  if (!value || typeof value !== "object") return value;
  if (value instanceof Error) {
    const copy = new Error(redactString(value.message, secrets));
    copy.name = value.name;
    if (value.stack) copy.stack = redactString(value.stack, secrets);
    return copy;
  }
  if (seen.has(value)) return "[circular]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, secrets, seen));
  const prototype = Object.getPrototypeOf(value) as object | null;
  if (prototype !== Object.prototype && prototype !== null) return value;
  const record = value as Record<string, unknown>;
  const cookieLike = typeof record.name === "string" && typeof record.value === "string";
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(record)) {
    result[key] = (cookieLike && key === "value") || SECRET_KEY_PATTERN.test(key)
      ? REDACTED
      : redactValue(child, secrets, seen);
  }
  return result;
}

type ConsoleMethod = "log" | "error" | "warn" | "info" | "debug" | "trace";
const CONSOLE_METHODS: readonly ConsoleMethod[] = ["log", "error", "warn", "info", "debug", "trace"];
let activeRedactions = 0;
let installedOriginals: Partial<Record<ConsoleMethod, (...args: unknown[]) => void>> | null = null;
const activeSecrets = new Set<string>();

function beginCredentialRedaction(secrets: readonly (string | undefined)[]) {
  for (const secret of secrets) {
    if (secret) activeSecrets.add(secret);
  }
  activeRedactions += 1;
  if (installedOriginals) return;
  installedOriginals = {};
  for (const method of CONSOLE_METHODS) {
    const original = console[method];
    installedOriginals[method] = original;
    console[method] = (...args: unknown[]) => original(...args.map((item) => redactValue(item, [...activeSecrets])));
  }
}

function endCredentialRedaction() {
  activeRedactions -= 1;
  if (activeRedactions > 0 || !installedOriginals) return;
  for (const method of CONSOLE_METHODS) {
    const original = installedOriginals[method];
    if (original) console[method] = original;
  }
  installedOriginals = null;
  activeSecrets.clear();
}

function withCredentialRedaction<T>(secrets: readonly (string | undefined)[], operation: () => Promise<T>): Promise<T> {
  beginCredentialRedaction(secrets);
  let pending: Promise<T>;
  try {
    pending = Promise.resolve(operation());
  } catch (error) {
    endCredentialRedaction();
    throw error;
  }
  return pending.finally(endCredentialRedaction);
}

async function materializeAsset(url: string, tempFiles: string[], allowedAssetRoots: readonly string[], allowedRemoteAssetHosts: readonly string[]) {
  if (path.isAbsolute(url)) {
    const resolved = resolveSafeLocalAssetPath(url, allowedAssetRoots);
    if (!resolved) throw new Error("本地资产路径不在受控存储目录内");
    return resolved;
  }
  const parsedUrl = parseSafeRemoteAssetUrl(url);
  if (!parsedUrl || !allowedRemoteAssetHosts.includes(parsedUrl.hostname.toLowerCase())) {
    throw new Error("远程资产域名未获准，平台只接受受控的本地资产或白名单 HTTPS URL");
  }
  // 09-10 P1:10 分钟超时——无界 fetch 曾可无限挂起发布链
  const response = await fetch(parsedUrl.toString(), { signal: AbortSignal.timeout(10 * 60_000) });
  if (!response.ok) throw new Error(`资产下载失败 (${response.status})`);
  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > 512 * 1024 * 1024) throw new Error("资产超过 512MB 限制");
  const body = Buffer.from(await response.arrayBuffer());
  if (body.byteLength > 512 * 1024 * 1024) throw new Error("资产超过 512MB 限制");
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "mystudio-self-media-"));
  const extension = new URL(url).pathname.match(/\.[a-z0-9]{1,5}$/i)?.[0] ?? ".bin";
  const filePath = path.join(directory, `asset${extension}`);
  await fs.writeFile(filePath, body, { mode: 0o600 });
  tempFiles.push(directory);
  return filePath;
}

function visibilityForXhs(value: SelfMediaDraft["visibility"]): 0 | 1 | 4 {
  return value === "private" ? 1 : value === "friends" ? 4 : 0;
}

function visibilityForDouyin(value: SelfMediaDraft["visibility"]): 0 | 1 | 2 {
  return value === "private" ? 1 : value === "friends" ? 2 : 0;
}

function visibilityForKwai(value: SelfMediaDraft["visibility"]): 1 | 2 | 4 {
  return value === "private" ? 2 : value === "friends" ? 4 : 1;
}

function normalizeResult(result: unknown): SelfMediaProviderTaskResult {
  const value = result && typeof result === "object" ? result as Record<string, unknown> : {};
  const publishId = [value.publishId, value.lastPublishId, value.photoIdStr, value.itemId].find((item): item is string => typeof item === "string" && item.length > 0);
  const shareLink = [value.shareLink, value.previewVideoLink].find((item): item is string => typeof item === "string" && /^https?:\/\//.test(item));
  return { status: "success", progress: 100, providerTaskId: publishId, resultUrl: shareLink };
}

function projectOfficialTask(result: PlatformTaskProjection): SelfMediaProviderTaskResult {
  return {
    status: result.status,
    progress: result.progress,
    providerTaskId: result.providerTaskId ?? result.taskId,
    resultUrl: result.resultUrl,
    error: result.error
      ? { ...result.error, providerId: "aitoearn-local" }
      : undefined,
  };
}

function officialProviderError(error: unknown): never {
  if (error instanceof PlatformAdapterError) {
    throw new SelfMediaProviderError("aitoearn-local", "platform-transport-unavailable", error.message, false);
  }
  throw error;
}

export function createAitoearnLocalPlatformBridge(bridgeOptions: {
  userDataPath: string;
  allowedAssetRoots?: () => readonly string[];
  allowedRemoteAssetHosts?: () => readonly string[];
  platformTransports?: Partial<Record<PlatformId, PlatformAdapterTransport>>;
}): AitoearnLocalPlatformBridge {
  installEgressProxyHooks({
    xhs: xiaohongshuService,
    douyin: douyinService,
    wxSph: shipinhaoService,
    kwai: kwaiPub,
  });
  const vault = createLocalAccountVault(bridgeOptions.userDataPath);
  const platformRegistry = createPlatformAdapterRegistry(bridgeOptions.platformTransports);
  const availablePlatforms: SelfMediaPlatform[] = [
    "douyin",
    "xhs",
    "wxSph",
    "KWAI",
    ...Object.keys(bridgeOptions.platformTransports ?? {}) as PlatformId[],
  ];

  async function listAccounts() {
    const summaries = await vault.list();
    const accounts: SelfMediaAccount[] = [];
    for (const summary of summaries) {
      const record = await vault.get(summary.id);
      if (!record) {
        accounts.push(toAccount({ ...summary, credential: { cookies: [] } }, "error", "credential-unavailable"));
        continue;
      }
      try {
        if (!isLocalPlatform(record.platform)) {
          continue;
        }
        const cookies = credentialCookies(record.credential);
        const proxy = isLocalSessionAccountCredential(record.credential) ? record.credential.proxy : undefined;
        const online = await checkOnline(record.platform, cookies, proxy);
        accounts.push(toAccount(record, online ? "online" : "expired", online ? undefined : "login-expired"));
      } catch (error) {
        accounts.push(toAccount(record, "error", isEgressProxyFailure(error) ? "egress-proxy-failed" : "account-check-failed"));
      }
    }
    for (const manifest of platformRegistry.list()) {
      if (isLocalPlatform(manifest.id)) continue;
      const adapter = platformRegistry.get(manifest.id);
      if (!adapter) continue;
      try {
        const projected = await adapter.listAccounts();
        const capabilities = getSelfMediaCapabilities("aitoearn-local", manifest.id);
        if (!capabilities) continue;
        accounts.push(...projected.map((account) => ({
          id: account.accountId,
          providerId: "aitoearn-local" as const,
          platform: manifest.id,
          displayName: account.displayName,
          avatarUrl: account.avatarUrl,
          status: account.status,
          capabilities,
          lastCheckedAt: new Date().toISOString(),
        })));
      } catch (error) {
        if (!(error instanceof PlatformAdapterError) || error.code !== "transport-unavailable") throw error;
      }
    }
    return accounts;
  }

  async function startLogin(_projectId: string, platform: SelfMediaPlatform, proxyInput?: string) {
    if (!isKnownPlatform(platform)) throw new SelfMediaProviderError("aitoearn-local", "platform-not-supported", "本地 provider 不支持该平台");
    let egressProxy: string | undefined;
    if (proxyInput !== undefined) {
      if (typeof proxyInput !== "string") {
        throw new SelfMediaProviderError("aitoearn-local", "invalid-proxy", "代理必须是字符串", false);
      }
      if (proxyInput.trim() !== "") {
        const normalized = normalizeEgressProxyInput(proxyInput);
        if (!normalized.ok) throw new SelfMediaProviderError("aitoearn-local", "invalid-proxy", normalized.message, false);
        egressProxy = normalized.proxy;
      }
    }
    if (!isLocalPlatform(platform)) {
      if (egressProxy !== undefined) {
        throw new SelfMediaProviderError("aitoearn-local", "proxy-not-supported", "当前平台不支持按账号出口代理", false);
      }
      const adapter = platformRegistry.get(platform);
      if (!adapter || !availablePlatforms.includes(platform)) {
        throw new SelfMediaProviderError("aitoearn-local", "platform-transport-unavailable", "当前平台尚未完成应用凭据配置", false);
      }
      try {
        const result = await adapter.authenticate();
        if (!result.authenticated) throw new SelfMediaProviderError("aitoearn-local", "login-failed", "平台授权未完成", false);
        return { started: true };
      } catch (error) {
        officialProviderError(error);
      }
    }
    // 登录前拿不到凭据明文,靠结构化脱敏(凭据对象/cookie 形状/敏感键)兜住 vendor 日志
    let login: unknown;
    let proxyFailure: Error | undefined;
    try {
      login = await withCredentialRedaction(egressProxy ? egressProxySecrets(egressProxy) : [], () =>
        runWithEgressProxy(egressProxy, async () => {
          try {
            if (platform === "xhs") return await withLoginWindowCloseCancellation(() => xiaohongshuService.loginOrView("login"));
            if (platform === "douyin") {
              return await withDestroyedWindowDevToolsGuard(
                () => withLoginWindowCloseCancellation(() => douyinService.loginOrView("login")),
              );
            }
            if (platform === "wxSph") return await withLoginWindowCloseCancellation(() => shipinhaoService.loginOrView("login"));
            return await withLoginWindowCloseCancellation(() => kwaiPub.login());
          } finally {
            // wxSph 的 loginOrView 把异常折叠成 {success:false,error:'获取失败'}；
            // 作用域里记下的代理失败是唯一还能还原真因的证据。
            proxyFailure = takeEgressProxyFailure();
          }
        }),
      );
    } catch (error) {
      if (isEgressProxyFailure(error)) {
        throw new SelfMediaProviderError("aitoearn-local", "egress-proxy-failed", "代理出口不可用，登录未完成", false);
      }
      throw error;
    }
    const result = login as Record<string, unknown>;
    if (result.success === false) {
      const message = typeof result.error === "string" ? result.error : "平台登录失败";
      if (isEgressProxyFailureMessage(message) || proxyFailure) {
        throw new SelfMediaProviderError("aitoearn-local", "egress-proxy-failed", "代理出口不可用，登录未完成", false);
      }
      throw new SelfMediaProviderError("aitoearn-local", "login-failed", message, false);
    }
    const data = result.data && typeof result.data === "object" ? result.data as Record<string, unknown> : result;
    const cookies = parseCookies(data.cookie ?? data.cookies);
    const userInfo = data.userInfo;
    const fallbackIdentity = "unidentified";
    const identity = identityFromUserInfo(userInfo, fallbackIdentity);
    const record: LocalAccountRecord = {
      id: accountId(platform, identity),
      platform,
      displayName: `${PLATFORM_NAMES[platform]} · ${displayNameFromUserInfo(userInfo, identity === fallbackIdentity ? "未命名账号" : identity)}`,
      avatarUrl: avatarFromUserInfo(userInfo),
      credential: {
        cookies,
        localStorage: typeof data.localStorage === "string" ? data.localStorage : undefined,
        ...(egressProxy ? { proxy: egressProxy } : {}),
      },
      updatedAt: new Date().toISOString(),
    };
    try {
      await vault.upsert(record);
    } catch (error) {
      if (error instanceof Error && error.message.includes("safeStorage 不可用")) {
        throw new SelfMediaProviderError("aitoearn-local", "credential-unavailable", "系统凭据加密不可用，账号未保存", false);
      }
      throw error;
    }
    return { started: true };
  }

  async function publish(context: SelfMediaProviderPublishContext): Promise<SelfMediaProviderTaskResult> {
    const platformValue = context.draft.platformOptions.platform;
    if (!isKnownPlatform(platformValue)) throw new SelfMediaProviderError("aitoearn-local", "platform-not-supported", "草稿未选择已注册平台");
    const platform = platformValue;
    if (!isSelfMediaPublishable("aitoearn-local", platform, context.draft.contentType)) {
      throw new SelfMediaProviderError("aitoearn-local", "platform-transport-unavailable", "当前平台暂未接入本地发布能力", false);
    }
    const record = await vault.get(context.task.accountId);
    if (!record || record.platform !== platform) throw new SelfMediaProviderError("aitoearn-local", "account-not-found", "本地平台账号不存在，请先登录", false);
    if (!isLocalPlatform(platform)) {
      const adapter = platformRegistry.get(platform);
      if (!adapter || !availablePlatforms.includes(platform)) {
        throw new SelfMediaProviderError("aitoearn-local", "platform-transport-unavailable", "当前平台尚未完成应用凭据配置", false);
      }
      const assets = await Promise.all(context.draft.assets.map((asset) => context.resolveAsset(asset.assetId)));
      const cover = context.draft.cover ? await context.resolveAsset(context.draft.cover.assetId) : undefined;
      try {
        const result = await adapter.publish({
          accountId: context.task.accountId,
          contentType: context.draft.contentType,
          assets,
          cover,
          title: context.draft.title,
          description: context.draft.description,
          topics: context.draft.topics,
          visibility: context.draft.visibility,
          scheduledAt: context.draft.scheduledAt,
          options: context.draft.platformOptions,
        });
        return projectOfficialTask(result);
      } catch (error) {
        officialProviderError(error);
      }
    }
    const sessionCredential = record.credential;
    if (!isLocalSessionAccountCredential(sessionCredential)) {
      throw new SelfMediaProviderError("aitoearn-local", "credential-invalid", "本地平台凭据类型无效，请重新登录", false);
    }
    const cookies = credentialCookies(sessionCredential);
    let egressProxy = "";
    if (typeof sessionCredential.proxy === "string" && sessionCredential.proxy.trim() !== "") {
      const normalized = normalizeEgressProxyInput(sessionCredential.proxy);
      if (!normalized.ok) {
        throw new SelfMediaProviderError("aitoearn-local", "credential-invalid", "本地账号的出口代理配置无效，请重新设置", false);
      }
      egressProxy = normalized.proxy;
    }
    const assets = await Promise.all(context.draft.assets.map((asset) => context.resolveAsset(asset.assetId)));
    const video = assets.find((asset) => asset.kind === "video");
    const images = assets.filter((asset) => asset.kind === "image");
    const coverRef = context.draft.cover ? await context.resolveAsset(context.draft.cover.assetId) : images[0] ?? undefined;
    if (context.draft.contentType === "video" && !video) throw new SelfMediaProviderError("aitoearn-local", "video-required", "视频发布需要视频资产");
    if (!coverRef) throw new SelfMediaProviderError("aitoearn-local", "cover-required", "发布需要封面资产");
    if (context.draft.scheduledAt) throw new SelfMediaProviderError("aitoearn-local", "schedule-not-supported", "当前本地平台未启用原生定时发布，请改为立即发布", false);

    const tempFiles: string[] = [];
    try {
      const allowedAssetRoots = bridgeOptions.allowedAssetRoots?.() ?? [];
      const allowedRemoteAssetHosts = bridgeOptions.allowedRemoteAssetHosts?.().map((host) => host.toLowerCase()) ?? [];
      const videoPath = video ? await materializeAsset(video.url, tempFiles, allowedAssetRoots, allowedRemoteAssetHosts) : undefined;
      const coverPath = await materializeAsset(coverRef.url, tempFiles, allowedAssetRoots, allowedRemoteAssetHosts);
      const imagePaths = await Promise.all(images.map((asset) => materializeAsset(asset.url, tempFiles, allowedAssetRoots, allowedRemoteAssetHosts)));
      const topics = context.draft.topics.map((topic) => topic.startsWith("#") ? topic : `#${topic}`);
      const title = context.draft.title;
      const description = context.draft.description;
      const options = context.draft.platformOptions;
      const result = await withCredentialRedaction(credentialSecrets(cookies, sessionCredential.localStorage, egressProxy), () =>
        runWithEgressProxy(egressProxy, async () => {
          if (platform === "xhs") {
            const settings = { title, desc: description, topicsDetail: topics.map((topic) => ({ topicId: topic, topicName: topic })), cover: coverPath, visibility_type: visibilityForXhs(context.draft.visibility), proxy: egressProxy };
            if (context.draft.contentType === "image-text") return xiaohongshuService.publishImageWorkApi(JSON.stringify(cookies), imagePaths, settings);
            return xiaohongshuService.publishVideoWorkApi(JSON.stringify(cookies), videoPath as string, settings, context.emitProgress);
          }
          if (platform === "douyin") {
            const settings = { title, caption: description, topics, cover: coverPath, visibility_type: visibilityForDouyin(context.draft.visibility), proxyIp: egressProxy, ...(typeof options.allowComment === "boolean" ? { allowComment: options.allowComment } : {}) };
            const tokens = sessionCredential.localStorage ? JSON.parse(sessionCredential.localStorage) : {};
            if (context.draft.contentType === "image-text") return douyinService.publishImageWorkApi(JSON.stringify(cookies), tokens, imagePaths, settings);
            return douyinService.publishVideoWorkApi(JSON.stringify(cookies), tokens, videoPath as string, settings, context.emitProgress);
          }
          if (platform === "wxSph") {
            const settings = { title, topics, des: description, cover: coverPath, postFlag: 1 as const, proxy: egressProxy };
            return shipinhaoService.publishVideoWorkApi(cookies, videoPath as string, settings, context.emitProgress);
          }
          return kwaiPub.pubVideo({ cookies, topics, desc: `${title}${description ? `\n${description}` : ""}`, videoPath: videoPath as string, coverPath, callback: context.emitProgress, photoStatus: visibilityForKwai(context.draft.visibility), proxy: egressProxy });
        }),
      );
      return normalizeResult(result);
    } catch (error) {
      if (error instanceof SelfMediaProviderError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      if (isEgressProxyFailure(error)) throw new SelfMediaProviderError("aitoearn-local", "egress-proxy-failed", "代理出口不可用，发布未发出", true);
      if (/login|cookie|session|授权|掉线|过期/i.test(message)) throw new SelfMediaProviderError("aitoearn-local", "login-expired", "平台登录状态已失效，请重新登录", false);
      throw new SelfMediaProviderError("aitoearn-local", "local-publish-failed", message || "本地平台发布失败", true);
    } finally {
      await Promise.all(tempFiles.map((directory) => fs.rm(directory, { recursive: true, force: true })));
    }
  }

  async function checkOnline(platform: LocalPlatform, cookies: Cookie[], proxy?: string) {
    // 09-10 P1:携明文 cookies 的 vendor 调用必须裹进脱敏守卫——
    // 此前在 withCredentialRedaction 之外执行,vendor 内任何 console 输出即明文落日志。
    return withCredentialRedaction(credentialSecrets(cookies, undefined, proxy), () =>
      runWithEgressProxy(proxy, async () => {
        if (platform === "xhs") {
          await xiaohongshuService.getUserInfo(cookies);
          return true;
        }
        if (platform === "douyin") return douyinService.checkLoginStatus(JSON.stringify(cookies));
        if (platform === "wxSph") {
          // vendor checkLoginStatus 把异常吞成 false，无法区分代理失败与登录过期；
          // 改用同一接口 getUserInfo（失败会 reject），代理失败原样抛出，其余仍按未登录处理。
          try {
            await shipinhaoService.getUserInfo(cookies);
            return true;
          } catch (error) {
            if (isEgressProxyFailure(error)) throw error;
            return false;
          }
        }
        const result = await kwaiPub.getAccountInfo(cookies);
        return result.status === 200 && Boolean(result.data?.data?.userInfo);
      }),
    );
  }

  async function setAccountProxy(accountId: string, proxyInput: string | null): Promise<void> {
    let nextProxy: string | undefined;
    if (proxyInput !== null) {
      if (typeof proxyInput !== "string") {
        throw new SelfMediaProviderError("aitoearn-local", "invalid-proxy", "代理必须是字符串", false);
      }
      const normalized = normalizeEgressProxyInput(proxyInput);
      if (!normalized.ok) throw new SelfMediaProviderError("aitoearn-local", "invalid-proxy", normalized.message, false);
      nextProxy = normalized.proxy;
    }
    const record = await vault.get(accountId);
    if (!record) throw new SelfMediaProviderError("aitoearn-local", "account-not-found", "本地平台账号不存在，请先登录", false);
    if (!isLocalPlatform(record.platform)) {
      throw new SelfMediaProviderError("aitoearn-local", "proxy-not-supported", "当前平台不支持按账号出口代理", false);
    }
    if (!isLocalSessionAccountCredential(record.credential)) {
      throw new SelfMediaProviderError("aitoearn-local", "credential-invalid", "本地平台凭据类型无效，请重新登录", false);
    }
    const credential = { ...record.credential };
    if (nextProxy === undefined) delete credential.proxy;
    else credential.proxy = nextProxy;
    try {
      await vault.upsert({ ...record, credential, updatedAt: new Date().toISOString() });
    } catch (error) {
      if (error instanceof Error && error.message.includes("safeStorage 不可用")) {
        throw new SelfMediaProviderError("aitoearn-local", "credential-unavailable", "系统凭据加密不可用，账号未保存", false);
      }
      throw error;
    }
  }

  return {
    availablePlatforms,
    listAccounts,
    startLogin,
    publish,
    setAccountProxy,
    poll: async (task) => {
      const record = await vault.get(task.accountId);
      if (!record) throw new SelfMediaProviderError("aitoearn-local", "account-not-found", "本地平台账号不存在，无法查询任务", false);
      if (isLocalPlatform(record.platform)) throw new SelfMediaProviderError("aitoearn-local", "poll-not-supported", "本地平台不支持查询已提交请求", false);
      const adapter = platformRegistry.get(record.platform);
      if (!adapter || !availablePlatforms.includes(record.platform)) {
        throw new SelfMediaProviderError("aitoearn-local", "platform-transport-unavailable", "当前平台尚未完成应用凭据配置", false);
      }
      try {
        return projectOfficialTask(await adapter.poll({ accountId: task.accountId, taskId: task.providerTaskId ?? task.id }));
      } catch (error) {
        officialProviderError(error);
      }
    },
    cancel: async (task) => {
      const record = await vault.get(task.accountId);
      if (!record) throw new SelfMediaProviderError("aitoearn-local", "account-not-found", "本地平台账号不存在，无法取消任务", false);
      if (isLocalPlatform(record.platform)) {
        throw new SelfMediaProviderError("aitoearn-local", "cancel-not-supported", "本地平台发布不支持取消已提交请求", false);
      }
      const adapter = platformRegistry.get(record.platform);
      if (!adapter || !availablePlatforms.includes(record.platform)) {
        throw new SelfMediaProviderError("aitoearn-local", "platform-transport-unavailable", "当前平台尚未完成应用凭据配置", false);
      }
      try {
        return projectOfficialTask(await adapter.cancel({ accountId: task.accountId, taskId: task.providerTaskId ?? task.id }));
      } catch (error) {
        officialProviderError(error);
      }
    },
    dispose: async () => undefined,
  };
}
