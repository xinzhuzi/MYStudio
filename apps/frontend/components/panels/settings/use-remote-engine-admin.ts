/**
 * 远程引擎域(1124 超线文件拆分:自 McpSettingsTab 原样搬出):
 * 引擎地址配置/探活/设备列表增删改/生效切换。
 * 1221 归属整治:地址校验收敛到 parseEngineAddress;生效地址自动入收藏;
 * 远端可达性与本机引擎状态各自一态,接替旧四枚总览胶囊。
 */
import { useEffect, useRef, useState } from "react";
import {
  engineAddressErrorMessage,
  normalizeEngineUrl,
  parseEngineAddress,
  useEnginePresetsStore,
  type EnginePreset,
} from "@/stores/settings/engine-presets-store";
import {
  getRemoteEngine,
  setRemoteEngine,
  probeEngineUrl,
  SIDECAR_DOWN_GUIDANCE,
  isSidecarDownError,
  type ComfyRemoteEngineStatus,
} from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import { getComfyEngineClient } from "@/lib/comfyui/comfy/comfy-engine-client";
import { notifyRemoteEngineChanged } from "@/lib/studio/engine-line/resolve-engine-base-url";
import { toast } from "sonner";
import { comfyVersionLabel } from "./McpSettingsParts";

/**
 * 生效地址不在收藏里(remote-engine.json 被别处写入、收藏被清空)→ 入收藏。
 * 否则设备列表里没有任何一行能标「当前生效」;与 SSH 列表的存量迁移(Q2)同口径。
 */
function adoptEffectiveEngine(url: string | null | undefined): void {
  const normalized = normalizeEngineUrl(url ?? "");
  if (!normalized) return;
  const { presets, favorite } = useEnginePresetsStore.getState();
  if (presets.some((p) => p.url === normalized)) return;
  favorite(normalized);
}

/** 远端引擎可达性:unknown=没探过(或本地服务不在) / checking / ok / down。 */
export type EngineReach = "unknown" | "checking" | "ok" | "down";

/** 本机引擎装没装:读不到一律 unknown(非桌面环境没有引擎客户端)。 */
export type LocalEngineState = "unknown" | "ready" | "missing";

/** 初次读取当前引擎失败后的重试:间隔 2 秒、最多 20 次(本地服务通常在应用启动后几秒内就绪)。 */
export const REMOTE_ENGINE_LOAD_RETRY_MS = 2000;
export const REMOTE_ENGINE_LOAD_RETRIES = 20;

/** 状态对象 → 生效中的远端地址(本机生效=空串)。 */
function activeUrlOf(status: ComfyRemoteEngineStatus | null): string {
  return status?.source === "settings" && status.url
    ? normalizeEngineUrl(status.url)
    : "";
}

export function useRemoteEngineAdmin() {
  // 远程引擎地址(10-29 D1 终裁):配置态回显/草稿/保存与连通测试进行态。
  const [remoteEngine, setRemoteEngineState] =
    useState<ComfyRemoteEngineStatus | null>(null);
  // 初次读取的三态(1221 真机走查):应用刚启动时本地服务还没起来,读取会立刻失败
  // (请求层探活不过就不发请求)。旧写法失败后一直停在空态,界面把「没读到」显示成
  // 「当前:本机」,要离开再进来才更正。现在失败后隔一会儿重试,重试到头才记「未读取」。
  const [remoteEngineLoad, setRemoteEngineLoad] = useState<
    "loading" | "ready" | "failed"
  >("loading");
  // 判「未读取」时最后一次失败的原因(界面如实显示,不写死「服务未运行」)
  const [remoteEngineLoadError, setRemoteEngineLoadError] = useState<string | null>(null);
  const [remoteDraft, setRemoteDraft] = useState("");
  const [remoteSaving, setRemoteSaving] = useState(false);
  const [remoteTest, setRemoteTest] = useState<
    | { status: "idle" }
    | { status: "ok"; text: string }
    | { status: "error"; message: string }
  >({ status: "idle" });
  // (1102 控制中心役)原桥接状态探活已撤:灯收编进引擎双卡(统一 probeEngineUrl
  // 一个口径,本地/远端不再两套探活);bridge state 一并退役。

  // 远程引擎配置回显。本地服务未在驾时静默空态——首开设置页不弹错;读不到就
  // 隔 REMOTE_ENGINE_LOAD_RETRY_MS 再试,最多试 REMOTE_ENGINE_LOAD_RETRIES 次。
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (attempt: number): void => {
      getRemoteEngine()
        .then((status) => {
          if (cancelled) return;
          setRemoteEngineState(status);
          setRemoteDraft(status.url ?? "");
          if (status.source === "settings") adoptEffectiveEngine(status.url);
          setRemoteEngineLoad("ready");
        })
        .catch((error: unknown) => {
          /* 本地服务未运行/端点不可达:保持空态,保存时会给出大白话 */
          if (cancelled) return;
          if (attempt < REMOTE_ENGINE_LOAD_RETRIES) {
            timer = setTimeout(() => load(attempt + 1), REMOTE_ENGINE_LOAD_RETRY_MS);
          } else {
            setRemoteEngineLoadError(
              error instanceof Error ? error.message : "本地生图服务未运行",
            );
            setRemoteEngineLoad("failed");
          }
        });
    };
    load(0);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);

  // 本机引擎装没装(1221:本机行自己的状态;旧「本地备胎」胶囊量的是远端收藏数)。
  const [localEngineState, setLocalEngineState] =
    useState<LocalEngineState>("unknown");
  useEffect(() => {
    let cancelled = false;
    const client = getComfyEngineClient();
    if (!client) return;
    client
      .getEngineStatus()
      .then((status) => {
        if (!cancelled) setLocalEngineState(status.installed ? "ready" : "missing");
      })
      .catch(() => {
        /* 读不到=未知,不猜 */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 保存=写 sidecar 配置(原子落 App 家 remote-engine.json,即时生效无需重启)。
  // 保存即测两步探活(10-29 T17/问题#2):①GET /comfy/engine/remote 回读确认
  // url+source==='settings'——保存生效即远程接管,不再依赖 controller IPC 的
  // comfyui-bridge 行(该行版本在新引擎地址下不即时刷新,旧探活偶落
  // 「暂未探活成功」误报);②直连生效引擎 /system_stats(引擎原生 API,
  // 不走 controller)拿 comfyui_version+devices[0].name。两步都通=全绿;
  // ①通②不通=已生效但引擎未启动的诚实降级;失败走既有 error 文案。
  // 测试连接(仅探活不保存,11-02 用户令):直连输入框地址(空则当前生效地址)的
  // /system_stats;与 MCP 服务器卡片「测试连接」同范式;结果共用 remoteTest 展示位。
  const [remoteProbing, setRemoteProbing] = useState(false);
  // 1102 F4:探活成功详情弹窗(headline=实机版本/显卡,note=保存态说明);null=关
  const [engineOkDialog, setEngineOkDialog] = useState<{
    headline: string;
    note: string;
  } | null>(null);
  // 远端引擎可达性(1221):生效地址变化时探一次;测试/保存探的正是生效地址时也写回。
  // 写回前一律对「此刻」的生效地址(读 ref),不用发起探活那一刻闭包里的旧值——
  // 探 A 的途中切到 B,A 的迟到结果不许盖掉 B 的状态(1221 评审指出)。
  const [engineReach, setEngineReach] = useState<EngineReach>("unknown");
  const activeUrlRef = useRef("");
  const testRemoteConnection = async (rawUrlOverride?: string) => {
    // rawUrlOverride(1103 devices-list):设备行/添加表单直传待测地址;缺省=输入框草稿
    const raw = rawUrlOverride === undefined
      ? normalizeEngineUrl(remoteDraft) || normalizeEngineUrl(remoteEngine?.effective ?? "")
      : normalizeEngineUrl(rawUrlOverride);
    const parsed = parseEngineAddress(raw);
    if (!parsed.ok) {
      setRemoteTest({
        status: "error",
        message: parsed.reason === "empty"
          ? "先填引擎地址再测试(留空=本机引擎)"
          : engineAddressErrorMessage(raw),
      });
      return;
    }
    const base = parsed.url;
    setRemoteProbing(true);
    setRemoteTest({ status: "idle" });
    try {
      // 走 sidecar 服务端代理探活(11-02:渲染层 CSP connect-src 不放行 http+局域网
      // IP,直连 fetch 恒被拦——引擎明明在跑也报「连接失败」)。
      const probe = await probeEngineUrl(base);
      if (base === activeUrlRef.current) setEngineReach(probe.ok ? "ok" : "down");
      if (probe.ok) {
        // 1102 F4 终态:成功=弹窗即全部;1103 修:note 随被测地址与生效引擎
        // 的关系分口径(旧「未保存」文案是输入框时代残留,设备列表已无「保存
        // 并测试」按钮——测当前生效机=已生效,测其他设备=点行切换)
        const testingActive =
          remoteEngine?.source === "settings" &&
          base === normalizeEngineUrl(remoteEngine.url ?? "");
        setEngineOkDialog({
          headline: `连接成功(${comfyVersionLabel(probe.comfyui_version ?? "未知版本", probe.device ?? null)})`,
          note: testingActive
            ? "该设备已是当前生效引擎"
            : "点该设备行即可切换生效",
        });
        setRemoteTest({ status: "idle" });
      } else {
        setRemoteTest({
          status: "error",
          message: `连接失败(${base})——引擎可能未启动或地址不可达`,
        });
      }
    } catch (error) {
      const message = isSidecarDownError(error)
        ? SIDECAR_DOWN_GUIDANCE
        : `连接失败(${base})——引擎可能未启动或地址不可达`;
      setRemoteTest({ status: "error", message });
    } finally {
      setRemoteProbing(false);
    }
  };

  // urlOverride(11-02 一键切换):常用条目直传归一 url——坑①:setRemoteDraft 是
  // 异步 setState,同帧闭包里的 remoteDraft 仍是旧值,不传参会把旧草稿存出去。
  // 返回是否存成(1221:添加设备表单据此决定收不收起)。
  const saveRemoteEngine = async (urlOverride?: string): Promise<boolean> => {
    let url = normalizeEngineUrl(urlOverride ?? remoteDraft);
    setRemoteSaving(true);
    setRemoteTest({ status: "idle" });
    try {
      if (url) {
        const parsed = parseEngineAddress(url);
        if (!parsed.ok) throw new Error(engineAddressErrorMessage(url));
        url = parsed.url;
      }
      await setRemoteEngine(url);
      const status = await getRemoteEngine();
      setRemoteEngineState(status);
      // 保存链读回了生效状态=当前引擎已知(初次读取若已判「未读取」,这里一并翻回)
      setRemoteEngineLoad("ready");
      // 生效地址的最新值此刻就记下(不等重渲染):下面这次探活、以及更早那次保存
      // 迟到的探活,都按它核对
      activeUrlRef.current = activeUrlOf(status);
      // 引擎地址变更广播(1102 R1):画布 src/配置页提示条等跟随视图零重启刷新。
      notifyRemoteEngineChanged();
      toast.success(url ? "引擎地址已保存,即时生效" : "已恢复本机引擎");
      if (url) {
        // ①回读校验:保存的 url 已生效且来源=设置页(远程真正接管;
        // 后端写库前 .rstrip("/"),比较两侧同样去尾斜杠防假阴)。
        const normalizedSaved = url.replace(/\/+$/, "");
        if (status.source !== "settings" || status.url !== normalizedSaved) {
          throw new Error(
            `保存后回读校验失败:生效地址 ${status.effective}(来源 ${status.source}),与刚保存的 ${normalizedSaved} 不一致`,
          );
        }
        setRemoteTest({
          status: "ok",
          text: `已保存并生效(${status.effective}),引擎探活中…`,
        });
        // 保存成功即自动收藏(Q2 双通道①):favorite 去重置顶幂等+touch 刷新 LRU;
        // 本机(空串)不入列(外层 if (url) 已挡)。
        enginePresetFavorite(url);
        enginePresetTouch(url);
        // ②引擎直探:改走 sidecar 代理 /comfy/engine/probe(11-02:渲染层 CSP 不放行
        // http+局域网 IP,直连 fetch 恒被拦,T17 成功分支从未真正可达)。
        try {
          const probe = await probeEngineUrl(status.effective);
          // 探活途中切了引擎:这份结果属于旧引擎——不写回状态、不弹窗、不碰提示行
          // (提示行此刻归新引擎那次保存的流程在写)
          if (normalizeEngineUrl(status.effective) === activeUrlRef.current) {
            if (probe.ok) {
              setEngineReach("ok");
              // 1102 F4 终态:成功=弹窗即全部,行内不再重复提示(用户令)
              setEngineOkDialog({
                headline: `已连通远端引擎(${comfyVersionLabel(probe.comfyui_version ?? "未知版本", probe.device ?? null)})`,
                note: "产物将自动取回",
              });
              setRemoteTest({ status: "idle" });
            } else {
              setEngineReach("down");
              setRemoteTest({
                status: "ok",
                text: `已保存并生效(${status.effective}),引擎探活暂不可达(引擎可能未启动)`,
              });
            }
          }
        } catch {
          if (normalizeEngineUrl(status.effective) === activeUrlRef.current) {
            setRemoteTest({
              status: "ok",
              text: `已保存并生效(${status.effective}),引擎探活暂不可达(引擎可能未启动)`,
            });
          }
        }
      }
      return true;
    } catch (error) {
      // T9/G8:sidecar 未在驾是保存链第一故障源——探活 false/连接失败两族错误
      // 统一换算成同源指路文案(常量真源=桥文件 sidecarLikelyUp 门禁)。
      const message = isSidecarDownError(error)
        ? SIDECAR_DOWN_GUIDANCE
        : error instanceof Error
          ? error.message
          : "保存失败";
      setRemoteTest({ status: "error", message });
      toast.error(message);
      return false;
    } finally {
      setRemoteSaving(false);
    }
  };

  // ── 引擎地址常用条目(11-02;1103 终版回归纯引擎:零 SSH 字段,D1-D7)──
  const enginePresets = useEnginePresetsStore((s) => s.presets);
  const enginePresetFavorite = useEnginePresetsStore((s) => s.favorite);
  const enginePresetTouch = useEnginePresetsStore((s) => s.touch);
  const enginePresetRemove = useEnginePresetsStore((s) => s.remove);
  const enginePresetRename = useEnginePresetsStore((s) => s.rename);
  // R1 生效判定(1102→1103 devices-list):地址指向远端=有远端设备生效,否则本机
  const remoteActive =
    remoteEngine?.source === "settings" && Boolean(remoteEngine.url);
  const activeRemoteUrl = activeUrlOf(remoteEngine);
  // 渲染时再对齐一次(状态对象只在挂载回读与保存两处更新,保存那处已同步记过)
  activeUrlRef.current = activeRemoteUrl;

  // 生效地址一变就探一次可达性(1221:旧「远端引擎」胶囊只要配了地址就恒绿)。
  // 不定时轮询;本地服务不在=探不了,保持 unknown(界面显「未探测」)。
  useEffect(() => {
    if (!activeRemoteUrl) {
      setEngineReach("unknown");
      return;
    }
    let cancelled = false;
    setEngineReach("checking");
    // 包一层 Promise:探测函数万一同步抛错也不至于把整页设置打掉
    void Promise.resolve()
      .then(() => probeEngineUrl(activeRemoteUrl))
      .then((probe) => {
        if (!cancelled) setEngineReach(probe.ok ? "ok" : "down");
      })
      .catch(() => {
        if (!cancelled) setEngineReach("unknown");
      });
    return () => {
      cancelled = true;
    };
  }, [activeRemoteUrl]);

  // ── 设备列表(1103 devices-list 役,模仿 ZCode RemoteConnectionSelection)──
  // 激活设备:点设备行即切换(坑①沿用:必传 urlOverride——setRemoteDraft 异步落帧)。
  // 1103 终版(D3):activateDevice 只 POST /comfy/engine/remote——引擎与 SSH 零
  // 联动,切引擎绝不碰 SSH 配置(前案双写块全数退役)。
  const activateDevice = (url: string) => {
    setRemoteDraft(url);
    void saveRemoteEngine(url);
  };

  // 添加设备表单:名字选填(缺省 hostname)+地址;保存=保存生效(saveRemoteEngine
  // 成功即自动 favorite 入列)+ 自定义名 rename 覆盖。1103 终版(D4):纯引擎
  // 表单,SSH 字段退役——SSH 连接在下方 SSH 列表独立管理。
  // 1221:存成才收起表单;存不成(本地服务不在/后端拒收)表单留着、输入不清、
  // 错误显示在表单里。
  const [addingDevice, setAddingDevice] = useState(false);
  const [addDraft, setAddDraft] = useState({ label: "", url: "" });
  const submitAddDevice = async () => {
    const raw = normalizeEngineUrl(addDraft.url);
    const parsed = parseEngineAddress(raw);
    if (!parsed.ok) {
      setRemoteTest({
        status: "error",
        message: parsed.reason === "empty"
          ? "先填引擎地址"
          : engineAddressErrorMessage(raw),
      });
      return;
    }
    const url = parsed.url;
    const label = addDraft.label.trim();
    setRemoteDraft(url);
    if (!(await saveRemoteEngine(url))) return;
    // favorite 已入列(label 缺省=hostname);用户填了名→rename 覆盖
    if (label) enginePresetRename(url, label);
    setAddingDevice(false);
  };

  // 编辑设备(名字/地址):地址不变=只 rename;地址变=删旧加新(自定义名带入),
  // 旧地址若正是生效机→保存并激活新地址(生效连续性);否则不动引擎。
  const [editingDevice, setEditingDevice] = useState<EnginePreset | null>(null);
  const [editDraft, setEditDraft] = useState({ label: "", url: "" });
  const submitEditDevice = () => {
    if (!editingDevice) return false;
    const oldUrl = editingDevice.url;
    const raw = normalizeEngineUrl(editDraft.url);
    const parsed = parseEngineAddress(raw);
    if (!parsed.ok) {
      toast.error(
        parsed.reason === "empty"
          ? "引擎地址不能为空"
          : engineAddressErrorMessage(raw),
      );
      return false;
    }
    const newUrl = parsed.url;
    const label = editDraft.label.trim();
    if (newUrl === oldUrl) {
      enginePresetRename(oldUrl, label);
    } else {
      const wasActive =
        remoteActive && normalizeEngineUrl(remoteEngine?.url ?? "") === oldUrl;
      enginePresetRemove(oldUrl);
      enginePresetFavorite(newUrl, label);
      if (wasActive) activateDevice(newUrl);
    }
    setEditingDevice(null);
    toast.success("设备已更新");
    return true;
  };

  return {
    remoteEngine, remoteEngineLoad, remoteEngineLoadError, remoteDraft, setRemoteDraft, remoteSaving, remoteTest, setRemoteTest,
    remoteProbing, engineOkDialog, setEngineOkDialog,
    enginePresets, enginePresetFavorite, enginePresetTouch, enginePresetRemove, enginePresetRename,
    remoteActive, activeRemoteUrl, engineReach, localEngineState,
    addingDevice, setAddingDevice, addDraft, setAddDraft,
    editingDevice, setEditingDevice, editDraft, setEditDraft,
    testRemoteConnection, saveRemoteEngine, activateDevice, submitAddDevice, submitEditDevice,
  };
}
