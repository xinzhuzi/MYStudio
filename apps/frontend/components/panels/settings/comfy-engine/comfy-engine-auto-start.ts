// ComfyUI 引擎「跨实例自动启动共享态」与「重启引擎」请求(1230 R4e 自 useComfyEngineSettings 外提)。
// 外提原因:hook 役前 787 行贴着仓库行数门(800 硬线),1227 R1–R3 加失败封顶后 848 越线;本块是
// module 级共享态、不依赖 React,独立成件。既有导入面(ENSURE_RETRY_COOLDOWN_MS / prewarmComfyEngine /
// resetComfyEngineAutoStartStateForTests)仍经 hook 再导出,四个导入方零变化。
// 下半部分自 hook 逐字搬入,行为不变;1230 R4 的新代码(「重启引擎」请求、不健康→没在跑即解封)
// 也放这里,hook 只留薄接线。

import { logEvent } from "@/lib/diagnostics/logger";
import { getRemoteEngine, getRemoteEngineWriteState } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import {
  ENSURE_MAX_CONSECUTIVE_FAILURES,
  getComfyEngineClient,
  type ComfyEngineAckReply,
  type ComfyEngineClient,
  type ComfyEngineStatus,
} from "./comfy-engine-contract";

// 手动启停撞上「sidecar 恰好死着」窗口时,prepare 自愈后补试一次前的等待
// (给 python 侧车冷启动留时间;测试经 options 调小)。
export const SIDECAR_HEAL_WAIT_MS = 3_000;

/** 桥接层「服务不在」大白话判据(探活门禁的固定文案):仅这类失败值得补试。 */
export function isSidecarDownError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith("本地生图服务未运行");
}

export async function prepareSidecar(waitMs = SIDECAR_HEAL_WAIT_MS) {
  try {
    void window.imageGenRuntime?.prepare?.();
  } catch {
    // 旧构建无桥不阻塞
  }
  await new Promise((resolve) => window.setTimeout(resolve, waitMs));
}

/** POST /comfy/engine/start(撞 sidecar 死窗时 prepare 自愈补试一次):
 * 手动启动(startService)与静默确保(ensureServiceRunning)共用同一条链。 */
export async function requestEngineStart(
  client: ComfyEngineClient,
  healSidecar: () => Promise<void>,
  canRetry?: () => boolean,
): Promise<ComfyEngineAckReply> {
  try {
    return await client.startEngine();
  } catch (error) {
    if (!isSidecarDownError(error)) throw error;
    await healSidecar();
    if (canRetry && !canRetry()) return { accepted: false };
    return await client.startEngine();
  }
}

// --- 跨实例引擎自动启动共享态(09-29 用户令「打开 ComfyUI 视图即确保引擎就绪」)---
// ComfyCanvasStudio 双实例并存坐实(studio storyboard TabsContent forceMount 恒挂
// + imageWorkflow 激活挂 + 沉浸链 ComfyWorkspace)= 多个 hook 实例,ref 单飞只挡
// 同实例重入挡不住跨实例并发 POST——单例 promise 与冷却时间戳住 module 级,同窗
// 口全实例共享(后端 start 幂等,双 POST 无功能害,但会双 toast/冗余 job,闸在前端)。
/** 用户显式停止后的自动启动闩:不闩则「停不掉」——设置页 stopService 后切进
 * 画布,挂载确保谓词(state=ready 且未跑)又把引擎拉起,显式停止被视图切换反复
 * 推翻。闩内自动确保一律让路;解闩仅两条路:手动启动成功(startService,唯一
 * 写点)或重启 App(module 态不持久化,重启即失)。
 * 0930 画布周期轮询役升格为不过期:此前 5min 冷却窗依赖「过期后须用户重进
 * 视图才可能复活」这道摩擦(重进=新意图);周期轮询上线后画布挂载期每拍都
 * 重评确保谓词,时间窗一过引擎就会在用户眼皮下自启=误复活。任务红线:手动
 * 停止不得误复活,画布轮询只观测不拉起,直到用户显式启动或重开 App。 */
/** 静默确保的重试冷却:每次发起(无论成败)后窗口内不再重发——①失败翻
 * isStartingService 会再满足挂载 effect 谓词,冷却断循环重发;②成功但状态
 * 快照仍示未跑(如 port 缺失)时同样循环轰炸。手动链(startService)不受影响。 */
export const ENSURE_RETRY_COOLDOWN_MS = 30_000;
/** 静默确保的封顶(1227 Windows 显卡上下文坏死实录):引擎「在跑但不健康」时启动每次都
 *  倒在「停旧」上,上面这道冷却只冷却、不封顶 → 画布 5 秒状态轮询每 30 秒放行一次,
 *  两小时多重发 146 次、离开画布阶段页也不停。连续失败到 ENSURE_MAX_CONSECUTIVE_FAILURES
 *  (数在 comfy-engine-contract)就停手,界面把原因摆出来。
 *  解封只有四条路:手动启动成功(startService)、状态探测读到引擎健康(引擎被外部重启)、
 *  状态探测读到「不健康→没在跑」(1230 R4d,见 noteEngineStatus)、重启 App。5 秒轮询本身
 *  不解封——同一个读数重复出现不算新情况;切页签重挂也不解封。
 *  跨 hook 实例共享(双画布挂载各算各的会把封顶翻倍)。 */
let ensureFailures = 0;
const ensureFailureSubscribers = new Set<() => void>();

export function getEnsureFailures(): number {
  return ensureFailures;
}

export function publishEnsureFailures(next: number): void {
  ensureFailures = next;
  for (const listener of ensureFailureSubscribers) listener();
}

export function subscribeEnsureFailures(listener: () => void): () => void {
  ensureFailureSubscribers.add(listener);
  return () => {
    ensureFailureSubscribers.delete(listener);
  };
}
let engineEnsureInFlight: Promise<boolean> | null = null;
let lastManualStopAt = 0;
let lastEnsureAttemptAt = 0;

function autoStartBlocked() {
  return lastManualStopAt !== 0 || Date.now() - lastEnsureAttemptAt < ENSURE_RETRY_COOLDOWN_MS
    || ensureFailures >= ENSURE_MAX_CONSECUTIVE_FAILURES;
}

export function ensureEngineStart(client: ComfyEngineClient, healSidecar: () => Promise<void>) {
  if (autoStartBlocked()) return null;
  if (engineEnsureInFlight) return engineEnsureInFlight;
  const config = getRemoteEngineWriteState();
  if (config.pending) return null;
  const canRetry = () => !autoStartBlocked() && config.version === getRemoteEngineWriteState().version;
  const run = requestEngineStart(client, healSidecar, canRetry).then(
    (reply) => reply.accepted,
    (error: unknown) => {
      void logEvent({
        category: "runtime", level: "error", message: "comfy-engine auto ensure start failed",
        context: { message: error instanceof Error ? error.message : String(error) },
      });
      return false;
    },
  ).then((accepted) => {
    // 封顶计数:这次启动没被接受记一次连续失败,接受了清零
    publishEnsureFailures(accepted ? 0 : ensureFailures + 1);
    return accepted;
  }).finally(() => {
    if (engineEnsureInFlight !== run) return;
    lastEnsureAttemptAt = Date.now();
    engineEnsureInFlight = null;
  });
  engineEnsureInFlight = run;
  return run;
}

/** 手动启动/重启成功=用户意图已翻回「要跑」:解除显式停止闩(09-29;0930 起不过期)与失败封顶(1227)。
 *  闩的唯一写点在这里与 markManualStopped。 */
export function markManualStartSucceeded(): void {
  lastManualStopAt = 0;
  publishEnsureFailures(0);
}

/** 显式停止落闩(09-29;0930 升格为不过期):自动确保一律让路,防视图切换/画布周期轮询反复推翻
 *  用户停止意图;解闩仅手动启动成功或重启 App(见 module 顶闩注释)。 */
export function markManualStopped(): void {
  lastManualStopAt = Date.now();
}

let sawUnhealthy = false;

/** 状态探测读数回灌共享态(hook 的 refreshStatus 每次读到状态调一次)。
 *  · 读到引擎健康 → 失败连击作废(1227:引擎被外部重启,下次中途死自动拉起照常);
 *  · 读到「在跑但不健康」→ 记一笔(不清计数,封顶照旧停手);
 *  · 1230 R4d:读到「没在跑」而上一回是不健康(比如用户照提示手动结束了卡死的引擎进程)
 *    =情况变了,失败连击作废,自动确保可以再试。没见过不健康读数就不动计数——那种连败
 *    (引擎本来就没在跑却起不来)只认「读到健康」与手动启动两条解封路,停手照旧。 */
export function noteEngineStatus(status: Pick<ComfyEngineStatus, "serviceRunning" | "unhealthyReason">): void {
  if (status.serviceRunning) {
    sawUnhealthy = false;
    publishEnsureFailures(0);
    return;
  }
  if (status.unhealthyReason) {
    sawUnhealthy = true;
    return;
  }
  if (sawUnhealthy) {
    sawUnhealthy = false;
    publishEnsureFailures(0);
  }
}

/** 只从进入工作流的点击发起,不阻塞切页;挂载后可接手同一次启动。 */
export async function prewarmComfyEngine() {
  const client = getComfyEngineClient();
  if (!client || autoStartBlocked() || engineEnsureInFlight) return;
  const config = getRemoteEngineWriteState();
  if (config.pending) return;
  try {
    const [remote, status] = await Promise.all([getRemoteEngine(), client.getEngineStatus()]);
    if (config.version !== getRemoteEngineWriteState().version || (remote.source === "settings" && remote.url)) return;
    if (!status.installed || status.state !== "ready" || (status.serviceRunning && status.port)) return;
    await ensureEngineStart(client, prepareSidecar);
  } catch {
    // 状态或地址不明时不抢启,交回画布的挂载探测和有界自愈。
  }
}

// --- 「重启引擎」(1230 R4 用户裁定;入口=画布不健康面板与设置页引擎行)---
/** POST /comfy/engine/restart(撞 sidecar 死窗时 prepare 自愈补试一次,同 requestEngineStart)。
 *  队列闸在后端 job 里:队列不空或读不到就拒绝、不碰引擎,原因走 message(大白话)。 */
export async function requestEngineRestart(
  client: ComfyEngineClient,
  healSidecar: () => Promise<void>,
  canRetry?: () => boolean,
): Promise<ComfyEngineAckReply> {
  try {
    return await client.restartEngine();
  } catch (error) {
    if (!isSidecarDownError(error)) throw error;
    await healSidecar();
    if (canRetry && !canRetry()) return { accepted: false };
    return await client.restartEngine();
  }
}

// 跨实例单飞:多个画布/设置页同时点,后端 job 本就按类别去重,前端合流成一次请求、一处结算。
let engineRestartInFlight: Promise<ComfyEngineAckReply> | null = null;
const restartSubscribers = new Set<() => void>();

function publishRestartInFlight(): void {
  for (const listener of restartSubscribers) listener();
}

export function subscribeEngineRestart(listener: () => void): () => void {
  restartSubscribers.add(listener);
  return () => {
    restartSubscribers.delete(listener);
  };
}

export function isEngineRestartInFlight(): boolean {
  return engineRestartInFlight !== null;
}

/** 一键重启引擎;已有请求在途就合流到同一次。 */
export function restartEngineShared(
  client: ComfyEngineClient,
  healSidecar: () => Promise<void>,
): Promise<ComfyEngineAckReply> {
  if (engineRestartInFlight) return engineRestartInFlight;
  const run = requestEngineRestart(client, healSidecar).finally(() => {
    if (engineRestartInFlight !== run) return;
    engineRestartInFlight = null;
    publishRestartInFlight();
  });
  engineRestartInFlight = run;
  publishRestartInFlight();
  return run;
}

/** 测试隔离:module 级共享态跨用例泄漏会让后续用例的 ensure/restart 空跑,测试前置重置。
 *  (状态轮询共享态在 hook 那半边,由 hook 的 resetComfyEngineAutoStartStateForTests 一并清。) */
export function resetComfyEngineAutoStartSharedStateForTests() {
  engineEnsureInFlight = null;
  lastManualStopAt = 0;
  lastEnsureAttemptAt = 0;
  sawUnhealthy = false;
  engineRestartInFlight = null;
  publishEnsureFailures(0);
  publishRestartInFlight();
}
