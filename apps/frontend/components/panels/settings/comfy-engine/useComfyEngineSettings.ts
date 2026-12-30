// ComfyUI 引擎设置 hook——照 useImageGenRuntimeSettings/usePythonRuntimeSettings 模式:
// 挂载期一次性探测(严禁常驻轮询;初次失败时有界重试至 sidecar 就绪),只有任务
// (install/update/reset/插件装卸)进行中才按间隔拉 job 进度,任务终结即停。
// 0930 画布周期轮询役唯一例外口:statusPollIntervalMs 选项(默认不传=不轮询,上述
// 纪律对设置页/模型页等既有消费者零变化)——仅画布(ComfyCanvasStudio)传入,
// 挂载期周期刷新引擎状态,支撑「引擎中途死→自动复活/自愈窗→自动重连」(见该
// 选项注释与 module 级 statusWatchdog 共享态)。
// 1230 R4e:跨实例自动启动共享态(手停闩/冷却/单飞/失败封顶/prewarmComfyEngine)与「重启引擎」
// 请求外提到 comfy-engine-auto-start.ts(本文件役前 787 行贴着行数门,1227 加封顶后越线);
// 既有导入面经本文件再导出,四个导入方零变化。
// client 可注入(测试/后端未就绪时用 mock),默认走 window.comfyEngine 桥(集成接线点)。

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { logEvent } from "@/lib/diagnostics/logger";
import { ComfySidecarHttpError } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import {
  getComfyEngineClient,
  type ComfyCatalogEntry,
  type ComfyDoctorReport,
  type ComfyEngineAckReply,
  type ComfyEngineClient,
  type ComfyEngineJob,
  type ComfyEngineStatus,
  type ComfyEngineUpdateCheckReply,
  type ComfyEngineUpdateReport,
  type ComfyPluginInstallReport,
  type ComfyPluginInfo,
  type ComfyPluginUsageReply,
  ComfyModelsReply, ComfySnapshotEntry,
} from "./comfy-engine-contract";
import {
  SIDECAR_HEAL_WAIT_MS,
  ensureEngineStart,
  getEnsureFailures,
  isEngineRestartInFlight,
  isSidecarDownError,
  markManualStartSucceeded,
  markManualStopped,
  noteEngineStatus,
  prepareSidecar,
  requestEngineStart,
  restartEngineShared,
  resetComfyEngineAutoStartSharedStateForTests,
  subscribeEngineRestart,
  subscribeEnsureFailures,
} from "./comfy-engine-auto-start";

// 1230 R4e:既有导入面不变(ENSURE_RETRY_COOLDOWN_MS / prewarmComfyEngine 自外提件再导出)。
export { ENSURE_RETRY_COOLDOWN_MS, prewarmComfyEngine } from "./comfy-engine-auto-start";

const JOB_POLL_INTERVAL_MS = 800;
// 初次探测赶在 sidecar 就绪前失败时的有界重试:3s × 20 次 = 至多 1 分钟窗口,
// 覆盖 prepare 拉起 python 侧车的冷启动;超窗仍无状态则交回既有自愈(prepare)语义。
const STATUS_RETRY_INTERVAL_MS = 3_000;
const STATUS_RETRY_MAX_ATTEMPTS = 20;

// --- 画布状态轮询共享态(0930 画布周期轮询役)---
// 常驻画布与按需画布共用最短一拍,最后一个启动者就绪/卸载后退回慢拍。
// 每个实例的 status 仍各自刷新,不改变桥动作与内容刷新的节奏。
let statusWatchdogTimer: { id: number; intervalMs: number } | null = null;
const statusWatchdogTicks = new Map<() => void, number>();

/** 不健康期间的轮询退避(1227 R3 探测降频):每次状态探测都让「在跑但不健康」的引擎往
 *  自己的日志追加一段报错堆栈(实录 1.2–1.6 KB/秒),5 秒一发=日志按秒增长。读到不健康
 *  读数每多一拍,间隔翻一倍,封顶 UNHEALTHY_POLL_MAX_INTERVAL_MS;读到健康读数即回正常
 *  间隔。只动状态轮询的节拍,不改桥动作 100ms / 内容 5s 那两条。 */
const UNHEALTHY_POLL_BACKOFF_FACTOR = 2;
export const UNHEALTHY_POLL_MAX_INTERVAL_MS = 60_000;
/** 退避的底数(1230 评审建议 7):自动拉起在途时基础间隔是 800 毫秒,拿它当底数退避后只有
 *  1.6 秒、3.2 秒,每次尝试期间仍对不健康的引擎打十来发探测;底数不低于正常间隔 5 秒。 */
export const UNHEALTHY_POLL_BASE_FLOOR_MS = 5_000;

function syncStatusWatchdog() {
  const intervalMs = statusWatchdogTicks.size ? Math.min(...statusWatchdogTicks.values()) : undefined;
  if (statusWatchdogTimer?.intervalMs === intervalMs) return;
  if (statusWatchdogTimer) window.clearInterval(statusWatchdogTimer.id);
  statusWatchdogTimer = intervalMs ? {
    intervalMs,
    id: window.setInterval(() => {
      for (const run of statusWatchdogTicks.keys()) run();
    }, intervalMs),
  } : null;
}

function acquireStatusWatchdogTick(tick: () => void, intervalMs: number): void {
  statusWatchdogTicks.set(tick, intervalMs);
  syncStatusWatchdog();
}

function releaseStatusWatchdogTick(tick: () => void): void {
  statusWatchdogTicks.delete(tick);
  syncStatusWatchdog();
}

/** 测试隔离:module 级共享态跨用例泄漏会让后续用例的 ensure/restart 空跑,测试前置重置。
 *  (跨实例自动启动/重启共享态在外提件里,这里一并清;既有导入面不变。) */
export function resetComfyEngineAutoStartStateForTests() {
  resetComfyEngineAutoStartSharedStateForTests();
  statusWatchdogTicks.clear();
  syncStatusWatchdog();
}

export interface UseComfyEngineSettingsOptions {
  /** 覆盖数据通道(注入 mock client);不传用 window.comfyEngine。 */
  client?: ComfyEngineClient;
  /** 任务轮询间隔(测试调小);默认 800ms。 */
  pollIntervalMs?: number;
  /** 状态有界重试间隔(测试调小);默认 3000ms。 */
  statusRetryIntervalMs?: number;
  /** sidecar 自愈补试前的等待(测试调小);默认 3000ms。 */
  sidecarHealWaitMs?: number;
  /** 画布状态轮询间隔(0930 画布周期轮询役;测试调小);默认不传=不轮询——
   *  设置页/模型页等既有消费者保持「严禁常驻轮询」纪律零变化,仅画布
   *  (ComfyCanvasStudio)传入开启:挂载期周期 refreshStatus,引擎中途死→
   *  serviceRunning 翻假→画布挂载确保 effect 重评→静默 ensure 复活;令牌
   *  自愈窗(停旧→新引擎就绪)内轮询继续,引擎回来 running 翻真自动重连。 */
  statusPollIntervalMs?: number;
  /** 仅在开启状态轮询且启动尚未就绪时采用。 */
  startingStatusPollIntervalMs?: number;
}

export function useComfyEngineSettings(options: UseComfyEngineSettingsOptions = {}) {
  // client 引用必须跨渲染稳定(照 ComfyCanvasStudio/ComfyEngineStoragePaths 同款修法):
  // HTTP 回落客户端每次调用都新建实例,若每 render 取新 client,全部 [client] 回调与
  // 挂载效应会退化成每 render 重跑 → 状态/插件/模型清单自刷新循环(09-10 实弹:
  // 本地配置模型页 195 件清单来回切页狂刷不止)。
  const client = useMemo(() => options.client ?? getComfyEngineClient(), [options.client]);
  const pollIntervalMs = options.pollIntervalMs ?? JOB_POLL_INTERVAL_MS;
  const statusRetryIntervalMs = options.statusRetryIntervalMs ?? STATUS_RETRY_INTERVAL_MS;
  const sidecarHealWaitMs = options.sidecarHealWaitMs ?? SIDECAR_HEAL_WAIT_MS;
  // undefined=不轮询(默认;见 options 注释)——不可 ?? 兜底, falsy 判定保语义。
  const statusPollIntervalMs = options.statusPollIntervalMs;
  const hasBridge = Boolean(client);

  const [status, setStatus] = useState<ComfyEngineStatus | null>(null);
  const [activeJob, setActiveJob] = useState<ComfyEngineJob | null>(null);
  const [updateCheck, setUpdateCheck] = useState<ComfyEngineUpdateCheckReply | null>(null);
  const [updateReport, setUpdateReport] = useState<ComfyEngineUpdateReport | null>(null);
  const [pluginInstallReport, setPluginInstallReport] = useState<ComfyPluginInstallReport | null>(null);
  const [plugins, setPlugins] = useState<ComfyPluginInfo[]>([]);
  // 插件清单是否成功拉到过(挂载失败后的有界重试用;不用 plugins.length 判,
  // 空/非空是合法数据,只有「一次都没成功」才需要补拉)
  const [pluginsLoaded, setPluginsLoaded] = useState(false);
  const [catalog, setCatalog] = useState<ComfyCatalogEntry[]>([]);
  const [doctorReport, setDoctorReport] = useState<ComfyDoctorReport | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [isSavingModelsDir, setIsSavingModelsDir] = useState(false);
  const [isRunningDoctor, setIsRunningDoctor] = useState(false);
  const [isStartingService, setIsStartingService] = useState(false);
  const [isRollingBack, setIsRollingBack] = useState(false);
  const pollRef = useRef<number | null>(null);
  // runJob 从发起到首个轮询建立之间还有异步空档,仅靠 pollRef 判「有任务在途」
  // 会漏——启动中标志补上这道缝(09-11 P3:并发任务顶掉轮询槽的另一半根因)。
  const jobStartingRef = useRef(false);
  const statusFailuresRef = useRef(0);
  const lastHealRef = useRef(0);
  // 1227:静默确保的连续失败数(module 级、跨实例共享;订阅式读取,变了各挂载重渲)
  const autoEnsureFailures = useSyncExternalStore(subscribeEnsureFailures, getEnsureFailures);
  // 1230 R4:「重启引擎」请求在途(module 级单飞,跨实例共享;各挂载的按钮同步转圈)
  const isRestartingService = useSyncExternalStore(subscribeEngineRestart, isEngineRestartInFlight);
  // 1227 R3:连续读到不健康读数的拍数(健康读数清零)——状态轮询据此退避
  const [unhealthyStreak, setUnhealthyStreak] = useState(0);
  // 1227:卸载后在途的静默确保结算时不补发状态探测(画布不在了就不再发任何请求)
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** sidecar 不在时的统一自愈:prepare 拉起 + 等冷启动,只做一次由调用方控。 */
  const healSidecar = useCallback(() => prepareSidecar(sidecarHealWaitMs), [sidecarHealWaitMs]);

  const stopPolling = useCallback(() => {
    if (pollRef.current === null) return;
    window.clearInterval(pollRef.current);
    pollRef.current = null;
  }, []);

  const refreshStatus = useCallback(async () => {
    if (!client) return;
    try {
      const next = await client.getEngineStatus();
      // 1230 评审建议 4:重启在途的窗口里(旧引擎已停、新引擎未就绪)读数是「没在跑」,这一拍先不采信——
      // 对消费者仍按上一拍的不健康读数说,免得画布闪回「已就绪 [启动]」、设置页的重启按钮半路消失;
      // 重启结束(成功或被拒)后的下一拍恢复真实读数。共享态的失败计数照旧吃真实读数。
      // 在途标志在取数这一刻读(更新函数要到渲染时才执行,别到那时再读模块状态;评审二轮建议 2)。
      const restartInFlight = isEngineRestartInFlight();
      setStatus((prev) => (
        restartInFlight && prev?.unhealthyReason && !next.serviceRunning && !next.unhealthyReason
          ? prev
          : next
      ));
      statusFailuresRef.current = 0;
      // 1227:不健康读数连击 +1(轮询退避依据)
      setUnhealthyStreak((streak) => (next.unhealthyReason ? streak + 1 : 0));
      // 读数回灌共享态:读到健康=失败连击作废;1230 R4d:不健康→没在跑也作废(见 noteEngineStatus)
      noteEngineStatus(next);
    } catch {
      // 探测失败保持旧快照;行胶囊停留在「检查中」由上层判定。
      // sidecar 被采纳后又死掉(rollback 回收/外部进程退出)时控制器状态不
      // 会自动复活——连续失败节流触发一次 prepare 自愈拉起(09-10 实弹根修:
      // 引擎已装却恒显「检查中」,画布旧版还会误报「还没安装」)。
      statusFailuresRef.current += 1;
      if (statusFailuresRef.current >= 3 && Date.now() - lastHealRef.current > 30_000) {
        lastHealRef.current = Date.now();
        try {
          void window.imageGenRuntime?.prepare?.();
        } catch {
          // 拉不起(旧构建无桥)不阻塞,下轮探测照常
        }
      }
    }
  }, [client]);

  const refreshPlugins = useCallback(async () => {
    if (!client) return;
    try {
      setPlugins(await client.listPlugins());
      setPluginsLoaded(true);
    } catch {
      // 插件清单拉不到不阻塞引擎状态展示;挂载赶在 sidecar 就绪前失败时
      // 由有界重试补拉(09-10 实弹:装机版新启首进设置页恒「已装 0 个」)
    }
  }, [client]);

  // 挂载/桥就绪:一次性探测引擎状态 + 插件清单(不轮询)。
  useEffect(() => {
    // 09-08 修正:引擎卡自给自足——挂载即拉起本地生图服务(prepare 幂等,已
    // 在跑则秒回),否则 sidecar 没起时状态恒为空,卡会停在「检查中」。
    try {
      void window.imageGenRuntime?.prepare?.();
    } catch {
      // 拉不起(旧构建无桥)不阻塞,探测照常走
    }
    if (!client) return;
    let cancelled = false;
    void (async () => {
      await refreshStatus();
      if (cancelled) return;
      await refreshPlugins();
    })();
    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [client, refreshStatus, refreshPlugins, stopPolling]);

  // 挂载探测失败的有界自愈:初次探测常赶在 prepare 拉起 sidecar 之前发出而失败,
  // 原实现无任何重试,引擎卡永转「正在确认引擎状态…」(09-10 两次实弹:上午「引擎
  // 已装却恒显检查中」+ 下午用户分钟级卡等)。status 仍为空或插件清单一次都没
  // 拉到时按间隔补探,双双就位/超窗即停——不是常驻轮询,本效应不再介入。
  // (09-10 晚实弹:插件清单原先不参与重试,装机版新启首进设置页恒「已装 0 个」。)
  useEffect(() => {
    if (!client || (status && pluginsLoaded)) return;
    let attempts = 0;
    const retry = window.setInterval(() => {
      attempts += 1;
      if (attempts > STATUS_RETRY_MAX_ATTEMPTS) {
        window.clearInterval(retry);
        return;
      }
      if (!status) void refreshStatus();
      if (!pluginsLoaded) void refreshPlugins();
    }, statusRetryIntervalMs);
    return () => window.clearInterval(retry);
  }, [client, status, pluginsLoaded, refreshStatus, refreshPlugins, statusRetryIntervalMs]);

  // 画布周期状态轮询(0930 画布周期轮询役):statusPollIntervalMs 不传=本效应
  // 直接跳过(设置页「严禁常驻轮询」纪律不破);仅画布(ComfyCanvasStudio)开启。
  // 挂载期周期 refreshStatus——①引擎中途死:serviceRunning 翻假 → 画布挂载确保
  // effect 谓词重评 → 静默 ensure 自动复活(复用 start job 路由);②令牌自愈窗
  // (停旧→新引擎就绪,数十秒):探测失败保旧快照但轮询不停,引擎回来 running
  // 翻真,画布 webview 自动重连,不再需要用户重进视图。多实例共享 module 级单
  // interval(引用计数),卸载即释放(最后一个才清定时器);单实例在途防抖照
  // 画布 5s 桥轮询 inFlight 模式(上一发未返回本拍跳过,防慢 sidecar 叠请求)。
  const baseIntervalMs = statusPollIntervalMs && isStartingService && !(status?.serviceRunning && status.port)
    ? options.startingStatusPollIntervalMs ?? statusPollIntervalMs
    : statusPollIntervalMs;
  // 1227 R3 探测降频:引擎不健康期间按连击拍数翻倍退避(5s→10s→20s→40s→60s 封顶),
  // 健康读数把连击清零即回 base;没开轮询(设置页)时 base 为 undefined,照旧不起。
  const watchIntervalMs = baseIntervalMs && status?.unhealthyReason && unhealthyStreak > 0
    ? Math.min(
        Math.max(baseIntervalMs, UNHEALTHY_POLL_BASE_FLOOR_MS) * UNHEALTHY_POLL_BACKOFF_FACTOR ** unhealthyStreak,
        UNHEALTHY_POLL_MAX_INTERVAL_MS,
      )
    : baseIntervalMs;
  const statusPollInFlight = useRef(false);
  useEffect(() => {
    if (!client || !watchIntervalMs) return;
    const tick = () => {
      if (statusPollInFlight.current) return;
      statusPollInFlight.current = true;
      void refreshStatus().finally(() => {
        statusPollInFlight.current = false;
      });
    };
    acquireStatusWatchdogTick(tick, watchIntervalMs);
    return () => releaseStatusWatchdogTick(tick);
  }, [client, watchIntervalMs, refreshStatus]);

  /** 任务收尾:按类型刷新 + 报告/错误分流 + 诊断日志(保留终态 job 供 UI 展示错误)。 */
  const settleJob = useCallback(
    (job: ComfyEngineJob) => {
      void logEvent({
        category: "runtime",
        level: job.state === "failed" ? "error" : "info",
        message: `comfy-engine job ${job.kind} ${job.state}`,
        context: { jobId: job.jobId, stage: job.stage, message: job.message },
      });
      setActiveJob(job);
      if (job.kind === "update" && job.state === "succeeded" && job.report?.kind === "update") {
        setUpdateReport(job.report);
        toast.success(`引擎已更新到 ${job.report.newVersion}`);
      } else if (job.state === "succeeded") {
        if (job.report?.kind === "plugin-install") {
          setPluginInstallReport(job.report);
          toast.success(`插件安装成功,新增 ${job.report.addedNodeCount} 个节点`);
        } else if (job.kind === "plugin-update") {
          toast.success("插件更新完成");
        } else if (job.kind === "reset") {
          toast.success("运行环境已重建");
        } else if (job.kind === "install") {
          toast.success("ComfyUI 引擎安装完成");
        }
      } else if (job.state === "failed") {
        toast.error(job.message || "操作失败,请查看日志后重试");
      }
      // 插件清单在任务收尾一律刷新(09-19 根修:引擎更新会改变节点数/插件加载
      // 状态,此前只有插件任务才刷——更新完插件行停留旧数据,看起来两边不同步)。
      void refreshPlugins();
      void refreshStatus();
    },
    [refreshPlugins, refreshStatus],
  );

  /** 启动任务并轮询到终结(轮询=既有下载进度通道模式,任务结束即停)。 */
  const runJob = useCallback(
    async (start: (client: ComfyEngineClient) => Promise<{ jobId: string }>) => {
      if (!client) {
        toast.error("ComfyUI 引擎配置仅在桌面应用中可用");
        return;
      }
      // 09-11 P3 根修:原实现单轮询槽,并发第二个任务会顶掉第一个的轮询,前者
      // 永不收尾(无 toast、activeJob 悬挂)。后端本就是单任务闸,前端对齐成
      // 明拒;启动空档(start→轮询建立)由 jobStartingRef 一并盖住。
      if (jobStartingRef.current || pollRef.current !== null) {
        toast.error("已有任务在进行中,请等它完成再操作");
        return;
      }
      jobStartingRef.current = true;
      try {
        const { jobId } = await start(client);
        const first = await client.getJob(jobId);
        setActiveJob(first);
        if (first.state !== "running") {
          settleJob(first);
          return;
        }
        // 轮询熔断(09-19 根修):sidecar 失联时 getJob 会静默失败到永远——
        // pollRef 永不释放,所有按钮持续禁用且只弹「已有任务在进行中」,
        // 用户无从知道是连接断了。连续失败 15 次(约 12s)即熔断收摊。
        let pollFailures = 0;
        pollRef.current = window.setInterval(() => {
          void client
            .getJob(jobId)
            .then((job) => {
              pollFailures = 0;
              setActiveJob(job);
              if (job.state !== "running") {
                stopPolling();
                settleJob(job);
              }
            })
            .catch((error: unknown) => {
              // 1104 终态兜底:404=job 已随 sidecar 换代蒸发(job 注册表是进程
              // 内存态,App/生图服务重启即清)——确定性终态不是网络抖动,立即
              // 收摊给重试指引;其余失败仍走 15 连败熔断(09-19 口径)。
              if (error instanceof ComfySidecarHttpError && error.status === 404) {
                stopPolling();
                setActiveJob(null);
                toast.error("任务已中断(本地生图服务已重启),请重新发起");
                return;
              }
              pollFailures += 1;
              if (pollFailures >= 15) {
                stopPolling();
                setActiveJob(null);
                toast.error("与本地生图服务的连接中断,任务状态未知;请稍后重试");
              }
            });
        }, pollIntervalMs);
      } catch (error) {
        toast.error(
          // 首答即 404:任务发起与首查之间 sidecar 已换代,同款终态口径。
          error instanceof ComfySidecarHttpError && error.status === 404
            ? "任务已中断(本地生图服务已重启),请重新发起"
            : error instanceof Error
              ? error.message
              : "任务启动失败",
        );
        void refreshStatus();
      } finally {
        jobStartingRef.current = false;
      }
    },
    [client, pollIntervalMs, refreshStatus, settleJob, stopPolling],
  );

  const installEngine = useCallback(() => {
    setUpdateReport(null);
    return runJob((bridge) => bridge.installEngine());
  }, [runJob]);

  const updateEngine = useCallback(() => {
    setUpdateReport(null);
    return runJob((bridge) => bridge.updateEngine());
  }, [runJob]);

  const resetEngine = useCallback(() => {
    return runJob((bridge) => bridge.resetEngine());
  }, [runJob]);

  const installPlugin = useCallback(
    (source: "curated" | "registry" | "git" | "local", ref: string) => {
      setPluginInstallReport(null);
      return runJob((bridge) => bridge.installPlugin(source, ref));
    },
    [runJob],
  );

  const updatePlugin = useCallback(
    (id: string) => runJob((bridge) => bridge.updatePlugin(id)),
    [runJob],
  );

  const uninstallPlugin = useCallback(
    async (id: string) => {
      if (!client) return false;
      try {
        const reply = await client.uninstallPlugin(id);
        if (!reply.accepted) {
          toast.error(reply.message || "插件卸载失败");
          return false;
        }
        toast.success("插件已卸载");
        await refreshPlugins();
        await refreshStatus();
        return true;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "插件卸载失败");
        return false;
      }
    },
    [client, refreshPlugins, refreshStatus],
  );

  const getPluginUsage = useCallback(
    async (id: string): Promise<ComfyPluginUsageReply | null> => {
      if (!client) return null;
      try {
        return await client.getPluginUsage(id);
      } catch {
        return null;
      }
    },
    [client],
  );

  /** silent=更新页激活时的自动静默检查(照 Comfy Desktop):结果只进徽章,不弹 toast。 */
  const checkUpdate = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!client) return;
      setIsCheckingUpdate(true);
      try {
        const reply = await client.checkUpdate();
        setUpdateCheck(reply);
        if (!options.silent) {
          if (reply.updateAvailable) {
            toast.info(`发现新版 ${reply.latest},建议更新`);
          } else {
            toast.success("已是最新版本");
          }
        }
        await refreshStatus();
      } catch (error) {
        if (!options.silent) {
          toast.error(error instanceof Error ? error.message : "检查更新失败");
        }
      } finally {
        setIsCheckingUpdate(false);
      }
    },
    [client, refreshStatus],
  );

  const rollbackUpdate = useCallback(async () => {
    if (!client) return;
    setIsRollingBack(true);
    try {
      const reply = await client.rollbackUpdate();
      if (reply.accepted) {
        toast.success(reply.message || "已回滚到更新前快照");
        setUpdateReport(null);
      } else {
        toast.error(reply.message || "回滚失败");
      }
      await refreshStatus();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "回滚失败");
    } finally {
      setIsRollingBack(false);
    }
  }, [client, refreshStatus]);

  // 启动配置(09-10 Desktop 化):命令行串/环境变量/端口策略落账,重启引擎后生效
  const setLaunchConfig = useCallback(
    async (config: { argsString?: string; envVars?: Record<string, string>; portConflictPolicy?: "auto-shift" | "fail"; allowLanListen?: boolean }) => {
      if (!client) return;
      try {
        const reply = await client.setLaunchConfig(config);
        if (!reply.accepted) toast.error(reply.message || "启动参数未保存");
        else toast.success("已保存,重启引擎后生效");
        return reply; // 调用方(防抖 effect)依 accepted 决定是否标记已存(深审 W3)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "启动参数保存失败");
        return undefined;
      }
    },
    [client],
  );

  // 模型库清单(09-10 用户裁定:模型页展示 comfyui/models 真实内容);
  // 拉不到不阻塞(侧车缺席=空态占位),激活「模型」页时由组件显式调用。
  const [models, setModels] = useState<ComfyModelsReply | null>(null);
  const isLoadingModels = useRef(false);
  const loadModels = useCallback(async () => {
    if (!client || isLoadingModels.current) return;
    isLoadingModels.current = true;
    try {
      setModels(await client.listModels());
    } finally {
      isLoadingModels.current = false;
    }
  }, [client]);

  // 快照列表(09-08 映射表补口:快照页→搬并强化)
  const [snapshots, setSnapshots] = useState<ComfySnapshotEntry[]>([]);
  const refreshSnapshots = useCallback(async () => {
    if (!client) return;
    try {
      setSnapshots(await client.listSnapshots());
    } catch {
      // 列表拉不到不阻塞(引擎未装/离线时为空)
    }
  }, [client]);

  const rollbackTo = useCallback(
    async (snapshotId: string) => {
      if (!client) return;
      setIsRollingBack(true);
      try {
        const reply = await client.rollbackUpdate(snapshotId);
        if (reply.accepted) {
          toast.success(reply.message || "已回滚到所选快照");
          setUpdateReport(null);
        } else {
          toast.error(reply.message || "回滚失败");
        }
        await refreshStatus();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "回滚失败");
      } finally {
        setIsRollingBack(false);
      }
    },
    [client, refreshStatus],
  );

  const setModelsDir = useCallback(
    async (path: string) => {
      if (!client) return false;
      setIsSavingModelsDir(true);
      try {
        const reply = await client.setModelsDir(path);
        if (!reply.accepted) {
          toast.error(reply.message || "模型目录保存失败");
          return false;
        }
        toast.success("模型目录已保存");
        await refreshStatus();
        return true;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "模型目录保存失败");
        return false;
      } finally {
        setIsSavingModelsDir(false);
      }
    },
    [client, refreshStatus],
  );

  const runDoctor = useCallback(async () => {
    if (!client) return;
    setIsRunningDoctor(true);
    try {
      setDoctorReport(await client.doctor());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "依赖体检失败");
    } finally {
      setIsRunningDoctor(false);
    }
  }, [client]);

  // 清理孤儿插件(体检报告的可执行动作,09-08 补口)
  const cleanOrphans = useCallback(async () => {
    if (!client) return;
    try {
      const reply = await client.cleanOrphans();
      toast.success(reply.message ?? "清理完成");
      await runDoctor();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "清理未完成");
    }
  }, [client, runDoctor]);

  const startService = useCallback(async () => {
    if (!client) return;
    setIsStartingService(true);
    try {
      // 09-11 P3 补缝保留:点击瞬间 sidecar 恰好死着(探测通道的自愈要几秒)——
      // 仅对「服务不在」类失败当场 prepare 拉起补试一次,连续两败如实报错
      const reply = await requestEngineStart(client, healSidecar);
      if (reply.accepted) {
        // 手动启动成功=用户意图已翻回「要跑」,解除显式停止闩(09-29;0930 起不过期)
        // 与静默确保的失败封顶(1227)
        markManualStartSucceeded();
        toast.success("ComfyUI 引擎服务已启动");
      } else {
        toast.error(reply.message || "服务启动失败");
      }
      await refreshStatus();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "服务启动失败");
    } finally {
      setIsStartingService(false);
    }
  }, [client, healSidecar, refreshStatus]);

  const stopService = useCallback(async () => {
    if (!client) return;
    try {
      let reply: ComfyEngineAckReply;
      try {
        reply = await client.stopEngine();
      } catch (error) {
        // 同 startService:停引擎撞上 sidecar 死窗,自愈补试一次
        if (!isSidecarDownError(error)) throw error;
        await healSidecar();
        reply = await client.stopEngine();
      }
      if (reply.accepted) {
        // 显式停止落闩(09-29;0930 升格为不过期):自动确保(ensureServiceRunning)
        // 一律让路,防视图切换/画布周期轮询反复推翻用户停止意图;解闩仅手动启动
        // 成功或重启 App(见外提件 comfy-engine-auto-start 顶闩注释)
        markManualStopped();
        toast.success("ComfyUI 引擎服务已停止");
      } else {
        toast.error(reply.message || "服务停止失败");
      }
      await refreshStatus();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "服务停止失败");
    }
  }, [client, healSidecar, refreshStatus]);

  // 1230 R4(用户裁定):「重启引擎」——引擎「在跑但不健康」时的一键入口(画布不健康面板、
  // 设置页引擎行)。后端 job:队列不空/读不到就拒绝、不碰引擎;停旧走停不掉且三道闸齐才强停;
  // 再走现有启动链。成功=用户意图翻回「要跑」(解手停闩与失败封顶,同手动启动);
  // 失败=后端的大白话原话报出,不解封。请求在外提件里跨实例单飞。
  const restartService = useCallback(async () => {
    if (!client) {
      toast.error("ComfyUI 引擎配置仅在桌面应用中可用");
      return;
    }
    try {
      const reply = await restartEngineShared(client, healSidecar);
      if (reply.accepted) {
        markManualStartSucceeded();
        toast.success("ComfyUI 引擎已重启");
      } else {
        toast.error(reply.message || "引擎重启失败,请查看日志后重试");
      }
      if (mountedRef.current) await refreshStatus();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "引擎重启失败,请查看日志后重试");
    }
  }, [client, healSidecar, refreshStatus]);

  // 点击预热和挂载确保共用手停闩、单飞与冷却(1227 起连同失败封顶);各画布各自更新启动态和快照。
  const ensureServiceRunning = useCallback(async () => {
    if (!client) return;
    const run = ensureEngineStart(client, healSidecar);
    if (!run) return;
    setIsStartingService(true);
    try {
      await run;
      // 1227:画布已卸载就不补发探测(启动在途时用户离开画布,结算后一发都不再发)
      if (mountedRef.current) await refreshStatus();
    } finally {
      setIsStartingService(false);
    }
  }, [client, healSidecar, refreshStatus]);

  const searchCatalog = useCallback(
    async (query: string) => {
      if (!client) return;
      try {
        setCatalog(await client.searchCatalog(query));
      } catch {
        // 搜索失败保持旧结果
      }
    },
    [client],
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const entry of catalog) {
      if (entry.category) set.add(entry.category);
    }
    return [...set];
  }, [catalog]);

  return {
    hasBridge,
    status,
    activeJob,
    updateCheck,
    updateReport,
    pluginInstallReport,
    plugins,
    catalog,
    categories,
    doctorReport,
    isCheckingUpdate,
    isSavingModelsDir,
    isRunningDoctor,
    isStartingService,
    // 1230 R4:「重启引擎」请求在途(跨实例共享)
    isRestartingService,
    // 1227:静默确保的连续失败数(>= ENSURE_MAX_CONSECUTIVE_FAILURES=已停手;界面据此说明)
    autoEnsureFailures,
    isRollingBack,
    installEngine,
    updateEngine,
    resetEngine,
    rollbackUpdate,
    rollbackTo,
    setLaunchConfig,
    snapshots,
    refreshSnapshots,
    models,
    loadModels,
    cleanOrphans,
    checkUpdate,
    setModelsDir,
    runDoctor,
    startService,
    ensureServiceRunning,
    restartService,
    stopService,
    searchCatalog,
    installPlugin,
    updatePlugin,
    uninstallPlugin,
    getPluginUsage,
    refreshStatus,
    refreshPlugins,
  };
}

export type ComfyEngineSettingsController = ReturnType<typeof useComfyEngineSettings>;
