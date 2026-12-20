// 引擎地址常用条目(11-02-engine-address-presets):预设属 UI 资产,localStorage 持久化
// (范式照抄 mcp-servers-store:0924 C1 safeStorage 加密落盘);后端 remote-engine.json
// 真源不动。「本机引擎」是纯 UI 常量伪条目(value="local"),不入库、不可删。
// 1103 终版裁定(11-03-device-level-ssh PRD):引擎地址与 SSH 连接=两个正交维度
// 零联动——EnginePreset 恒纯引擎(url/label/LRU),SSH 凭据住 ssh-presets-store,
// 设备级 SSH 字段(saveDevice/attachSsh/EngineDeviceSsh)全数退役(D1/D2)。
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  consumePendingPlaintextMigration,
  createSecureLocalStorage,
  getSecureVaultStatus,
} from "@/lib/storage/secure-local-storage";

export const ENGINE_PRESETS_STORAGE_KEY = "mystudio-engine-presets"; // 键名随 mystudio-mcp-servers 范式
export const ENGINE_PRESETS_MAX = 8;
export const LOCAL_ENGINE_PRESET_KEY = "local";

/** 全角 ：／→半角+trim+去尾斜杠(自 McpSettingsTab 迁入;合法 URL 不含全角件,归一无损)。 */
export function normalizeEngineUrl(raw: string): string {
  return raw.replace(/：/g, ":").replace(/／/g, "/").trim().replace(/\/+$/, "");
}

/** 引擎缺省端口(没写端口时按它补;本仓远端引擎恒 17000)。 */
export const DEFAULT_ENGINE_PORT = 17000;

export type EngineAddressParse =
  | { ok: true; url: string }
  | { ok: false; reason: "empty" | "invalid" };

/**
 * 引擎地址宽容解析(1221:用户照着占位符只填了 IP 被拦后立)——测试连接/添加设备/
 * 编辑设备三处共用,不再各写一套宽严不一的校验。
 * 全角归一 → 没写协议补 http:// → 没写端口补 17000 → 须可解析且为 http(s) 主机。
 * 写了别的协议(ftp:// 等)/没有主机/端口非数字 = invalid;空串 = empty。
 * 返回的是补全后的原写法(大小写、显式 80 口都原样),不是 URL 规范化后的串。
 */
export function parseEngineAddress(raw: string): EngineAddressParse {
  const text = normalizeEngineUrl(raw);
  if (!text) return { ok: false, reason: "empty" };
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/(.*)$/.exec(text);
  let protocol = "http";
  let hostPart = text;
  if (scheme) {
    const lower = scheme[1].toLowerCase();
    if (lower !== "http" && lower !== "https") return { ok: false, reason: "invalid" };
    protocol = lower;
    hostPart = scheme[2];
  }
  const cut = hostPart.search(/[/?#]/);
  const authority = cut === -1 ? hostPart : hostPart.slice(0, cut);
  const tail = cut === -1 ? "" : hostPart.slice(cut);
  if (!authority) return { ok: false, reason: "invalid" };
  let host = authority;
  if (!host.startsWith("[")) {
    // 没加方括号的 IPv6 字面量(多个冒号)先包起来,否则下方分不清主机与端口
    if (host.indexOf(":") !== -1 && host.indexOf(":") !== host.lastIndexOf(":")) host = `[${host}]`;
  }
  const hasPort = host.startsWith("[")
    ? /^\[[^\]]+\]:\d+$/.test(host)
    : /^[^:]+:\d+$/.test(host);
  if (!hasPort) host = `${host}:${DEFAULT_ENGINE_PORT}`;
  const candidate = `${protocol}://${host}${tail}`;
  try {
    const parsed = new URL(candidate);
    if (!parsed.hostname) return { ok: false, reason: "invalid" };
  } catch {
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, url: candidate };
}

/** 地址不合法时的统一文案(测试连接/添加/编辑三处共用,不再各写一套)。 */
export function engineAddressErrorMessage(raw: string): string {
  return `引擎地址无法识别:「${raw}」——填 IP 或 http://主机:端口 都可以`;
}

export interface EnginePreset {
  /** 归一半角 url;同时是去重键与 SelectItem value。 */
  url: string;
  /** 缺省=hostname(即地址里的「主机:端口」)。 */
  label: string;
  /** LRU 时间戳;数组序=展示序(新在前)。 */
  lastUsedAt: number;
}

/** 地址里的「主机:端口」;设备没起名时的缺省名(界面据此判断「有没有自定义名」)。 */
export function hostnameOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

interface EnginePresetsState {
  presets: EnginePreset[];
  /** 入库(去重置顶/超限静默淘汰尾位 G4);非法格式返回 false 不入库(调用方给文案)。
   *  label 可选(1103 devices-list 役):空/缺省=hostname——设备自定义名由此入;
   *  已在列且没给名字=沿用原名(点行切换会再入列)。 */
  favorite: (rawUrl: string, label?: string) => boolean;
  /** 保存/切换成功后刷新 LRU(置顶+时间戳)。 */
  touch: (url: string) => void;
  remove: (url: string) => void;
  /** 改设备名(保序保时间戳;1103 devices-list 编辑dialog 消费)。 */
  rename: (url: string, label: string) => void;
}

export const useEnginePresetsStore = create<EnginePresetsState>()(
  persist(
    (set, get) => ({
      presets: [],
      favorite: (rawUrl, label) => {
        const url = normalizeEngineUrl(rawUrl);
        if (!/^https?:\/\//.test(url)) return false;
        const name = (label ?? "").trim();
        // 没给名字、这台设备已在列:沿用原名字。点行切换/保存生效都会再入列一次,
        // 旧写法在这里把自定义名冲成「主机:端口」(1221 真机走查:切回一台设备,名字没了)
        const existingLabel = get().presets.find((p) => p.url === url)?.label;
        set({
          presets: [
            { url, label: name || existingLabel || hostnameOf(url), lastUsedAt: Date.now() },
            ...get().presets.filter((p) => p.url !== url),
          ].slice(0, ENGINE_PRESETS_MAX),
        });
        return true;
      },
      touch: (url) => {
        const hit = get().presets.find((p) => p.url === url);
        if (!hit) return;
        set({
          presets: [
            { ...hit, lastUsedAt: Date.now() },
            ...get().presets.filter((p) => p.url !== url),
          ],
        });
      },
      remove: (url) => set({ presets: get().presets.filter((p) => p.url !== url) }),
      rename: (url, label) =>
        set({
          presets: get().presets.map((p) =>
            p.url === url ? { ...p, label: label.trim() || hostnameOf(url) } : p,
          ),
        }),
    }),
    {
      name: ENGINE_PRESETS_STORAGE_KEY,
      partialize: (s) => ({ presets: s.presets }),
      // 0924 C1 同款:safeStorage 加密落盘;明文→密文迁移唯一写手=onRehydrateStorage
      storage: createJSONStorage(() => createSecureLocalStorage(ENGINE_PRESETS_STORAGE_KEY)),
      onRehydrateStorage: () => (_state, error) => {
        if (error) return;
        if (getSecureVaultStatus(ENGINE_PRESETS_STORAGE_KEY).mode === "encrypted-unreadable") return;
        if (!consumePendingPlaintextMigration(ENGINE_PRESETS_STORAGE_KEY)) return;
        useEnginePresetsStore.setState({ presets: [...useEnginePresetsStore.getState().presets] });
      },
    },
  ),
);
