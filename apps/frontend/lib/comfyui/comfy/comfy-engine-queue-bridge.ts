/** 远端引擎队列清单的桥(1209):只读端点 GET /comfy/ssh/engine-queue。
 *  用途=设置页「重启引擎」被队列拦住时,结果弹窗列出队列里的单、勾选后带
 *  abandonPromptIds 重发(重发仍走 /comfy/ssh/restart-engine,见 use-engine-sync-admin)。
 *  单独成件:comfy-sidecar-bridge.ts 早已超线,不再往里增行。 */
import { comfySidecarRequest } from "./comfy-sidecar-bridge";

/** 远端引擎队列里的一单:promptId=单号(认不出回空串);state=running|pending;
 *  number=引擎序号(认不出回 null);summary=一句能认出是谁的单的概要
 *  (存盘前缀、分镜号、装载的图名、自起的节点标题)。 */
export type RemoteEngineQueueJob = {
  promptId: string;
  state: string;
  number: number | null;
  summary: string;
};

/** 回执:ok=拿到并解析出有效的 /queue 回执;引擎没在应答 reason=engine-down、
 *  回执解析不出 reason=queue-unknown(这两种 jobs 为空)。 */
export type RemoteEngineQueueReply = {
  ok: boolean;
  reason?: string;
  detail?: string;
  jobs?: RemoteEngineQueueJob[];
};

/** 取清单的超时:后端最坏要发两次探针(队列 15 秒 + 在跑 15 秒),缺省 15 秒会在慢 SSH 下先放弃。 */
export const ENGINE_QUEUE_TIMEOUT_MS = 45_000;

export async function listRemoteEngineQueue(): Promise<RemoteEngineQueueReply> {
  return comfySidecarRequest<RemoteEngineQueueReply>("GET", "/comfy/ssh/engine-queue", {
    timeoutMs: ENGINE_QUEUE_TIMEOUT_MS,
  });
}
