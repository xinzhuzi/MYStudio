// 画布桥动作消费的宿主侧辅助(动作结果环入环、Remotion Studio 画布内打开、动作消费快轮询本体)。2026-12-03 超线文件拆分:从 ComfyCanvasStudio.tsx 拆出(纯搬运,零行为变化);原文件仍是入口,导出名不变。
// 动作映射 handlerFor 与工作台通道留在组件内(ComfyCanvasStudio.test.tsx 的源码契约钉在组件件上)。
// 1203 预看成片「再开耗时」:动作消费快轮询本体 startSidebarActionPolling 住本件(从组件 5 秒 tick 末腿拆出,见其注释)。
"use client";

import { toast } from "sonner";
import type { BridgeLastAction } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import { tryResolveProductionEpisodeId } from "@/components/panels/studio/workflow-helpers";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useEditingStore } from "@/stores/editing/editing-store";
import type { WebviewElement } from "./comfy-canvas-open-workflow";
import type { BridgeAction } from "@/lib/comfyui/comfy/comfy-bridge-action-consumer";

// 动作结果环(1207 R-F3,design §3.8):模块级环形缓冲(容 20 条,与 sidecar 环同宽)。
// 模块级=所有画布挂载共用一份:一条动作不管被哪个挂载的轮询派发,任一挂载的下一次快照推送都
// 带它的终态——此前是每个挂载各一份的 useRef 环,没派发的那个挂载推空环,会把桥侧整体替换的
// lastActions 抹掉。环跨挂载、也跨用例留着:测试之间要复位(resetBridgeActionResultRingForTests)。
const bridgeActionResultRing: BridgeLastAction[] = [];

/** 动作结果环入环(1128 二期 R4-反馈 design §9.2.4):onResult 落上面的模块级环(所有挂载
 *  共用;测试之间要复位),storyboards 推送 tick 随推(bridgeActionResultsForPush);画布 2s
 *  轮询同端点读回,归因到发起节点(.ms-action-note 终态)。
 *  1202 晚整改 F-2(主会话代裁 D-7):回执带对号键=动作 note(人审/文档保存=暂存 saveId),
 *  画布侧据此把回执对回自己那一次提交(此前只按 kind+时刻认领,连审两镜会串台)。
 *  HTTP 推送原样透传整项(comfy-sidecar-bridge pushBridgeStoryboards)。 */
export function pushBridgeActionResult(
  item: BridgeAction,
  ok: boolean,
  message: string,
): void {
  const entry: BridgeLastAction = {
    kind: item.kind,
    ok,
    message,
    at: Date.now(),
    note: item.note,
    originProjectId: item.originProjectId ?? undefined,
    originEpisodeId: item.originEpisodeId ?? undefined,
  };
  bridgeActionResultRing.push(entry);
  if (bridgeActionResultRing.length > 20) bridgeActionResultRing.splice(0, bridgeActionResultRing.length - 20);
}

/** 快照推送随带的回执:模块级环的末 20 条(取副本,新到在后)。 */
export function bridgeActionResultsForPush(): BridgeLastAction[] {
  return bridgeActionResultRing.slice(-20);
}

/** 测试复位:环是模块级的,跨用例留着——夹具 afterEach 调,免得上个用例的回执串进下个用例。 */
export function resetBridgeActionResultRingForTests(): void {
  bridgeActionResultRing.length = 0;
}

// 出错提示限频(1207 R-F2,design §3.7):同一句宿主错误提示 30 秒内不重弹。
// 模块级=所有画布挂载共用;诊断留痕在消费器(comfy-bridge-action-consumer 的 comfyAction.failed)。
const ERROR_TOAST_GAP_MS = 30_000;
let lastErrorToastText = "";
let lastErrorToastAt = Number.NEGATIVE_INFINITY;

/** 画布桥动作出错的宿主提示出口:同一句 30 秒内只弹一次(同一原因持续出错不刷屏)。 */
export function reportBridgeActionError(error: unknown): void {
  const text = error instanceof Error ? error.message : "制作动作执行失败";
  const at = Date.now();
  if (text === lastErrorToastText && at - lastErrorToastAt < ERROR_TOAST_GAP_MS) return;
  lastErrorToastText = text;
  lastErrorToastAt = at;
  toast.error(text);
}

/** 测试复位:限频的两个模块级量跨用例留着——夹具 afterEach 调,免得上个用例压住下个用例的提示。 */
export function resetBridgeActionErrorReportForTests(): void {
  lastErrorToastText = "";
  lastErrorToastAt = Number.NEGATIVE_INFINITY;
}

/**
 * 第四期 P5a:Remotion Studio 画布内打开(桥 kind=workbench-open-studio 的宿主半边)。
 * 宿主调既有 window.remotionStudio.ensureSession(身份=当前项目/章+editing 存盘 revision)
 * → 会话地址经 webview.executeJavaScript 交给 loader 的 __myWorkbenchOpenStudioLayer,
 * 在统一壳挂跨源 iframe(同 openShotVideoWorkflowIntoCanvas 的注入范式)。
 * U2 裁定①:装机版按钮保留、点击给明确提示,不静默半开。〔1210 P5(甲-10)〕装机版的提示
 * 出自主进程 main-hosted-studio.ts 的入口拒(「Remotion Studio 安装版暂不可用」,经 ensureSession
 * 失败消息透出);remotion-studio-start-options.ts 里那句「仅开发版可用」是更里层的同一道拒,
 * 装机版现在到不了它。
 */
export async function openRemotionStudioIntoCanvas(node: WebviewElement | null): Promise<void> {
  const projectId = useProjectStore.getState().activeProjectId;
  const episodeId = tryResolveProductionEpisodeId(useStudioStore.getState()) ?? "episode-1";
  if (!window.remotionStudio) {
    toast.error("Remotion Studio 仅在桌面应用中可用");
    return;
  }
  const editing = useEditingStore.getState();
  const currentId = editing.currentEditingProjectIdByEpisode[episodeId];
  const project = currentId ? editing.editingProjects[currentId] : undefined;
  const revision = project && project.projectId === projectId ? project.revision : 0;
  if (!projectId || !Number.isInteger(revision) || revision <= 0) {
    toast.error("本章还没有可编辑的修订版");
    return;
  }
  try {
    const reply = await window.remotionStudio.ensureSession({ projectId, chapterId: episodeId, revision });
    if (reply.status !== "ready") {
      toast.error(reply.message || "Remotion Studio 会话启动失败");
      return;
    }
    if (!node || typeof node.executeJavaScript !== "function") {
      toast.error("画布 webview 未就绪,无法承载 Remotion Studio");
      return;
    }
    await node.executeJavaScript(
      `window.__myWorkbenchOpenStudioLayer && window.__myWorkbenchOpenStudioLayer(${JSON.stringify(reply.url)})`,
    );
    toast.success("Remotion Studio 已在画布内打开");
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "Remotion Studio 会话启动失败");
  }
}

/**
 * 1203 预看成片「再开耗时」:动作消费快轮询本体(从 ComfyCanvasStudio 的 5 秒 tick 末腿拆出)。
 * 此前动作消费排在 5 秒 tick 末腿,点击入队后要等下一拍才派发(0–5s);拆出后 intervalMs 一拍(画布传 100;
 * 1203 定 500,1214 预看成片首开提速收到 100——入队到被宿主取走 0–500ms → 0–100ms)。5 秒 tick 其余职责
 * (侧栏快照推送/保鲜/回写消费)与间隔原样不动。
 * 硬约束(1201 定谳:另一个 5 秒 tick 的上传风暴把渲染进程堆耗尽)——新逻辑必须带在途锁、
 * 不得叠加轮次:照 5 秒 tick 的写法 `if (inFlight || stopped) return` + finally 释放,上一拍
 * 没结清就跳过本拍、不排 Promise。
 * 身份与 isActive 语义原样照搬 5 秒 tick 的动作腿:每拍现读 projectId/episodeId 传入;等待期间
 * 项目/章切走(含切走又切回)=订阅闩住不派发;卸载(stopped)后不派发。
 * consume=组件的 consumeSidebarActions;返回清理函数(宿主 effect 卸载调:置 stopped+清定时器)。
 */
export function startSidebarActionPolling(
  consume: (projectId: string | null, episodeId: string, isActive: () => boolean) => Promise<void>,
  intervalMs: number,
): () => void {
  let inFlight = false;
  let stopped = false;
  const tick = async () => {
    if (inFlight || stopped) return;
    inFlight = true;
    const actionProjectId = useProjectStore.getState().activeProjectId;
    const actionEpisodeId = tryResolveProductionEpisodeId(useStudioStore.getState()) ?? "episode-1"; // D6:tick 起点在 try 外,必须零抛
    let projectChanged = false;
    const unsubscribe = useProjectStore.subscribe((state) => {
      if (state.activeProjectId !== actionProjectId) projectChanged = true;
    });
    const unsubscribeStudio = useStudioStore.subscribe((state) => {
      if ((tryResolveProductionEpisodeId(state) ?? "episode-1") !== actionEpisodeId) projectChanged = true;
    });
    try {
      await consume(actionProjectId, actionEpisodeId, () => !stopped && !projectChanged
        && useProjectStore.getState().activeProjectId === actionProjectId
        && (tryResolveProductionEpisodeId(useStudioStore.getState()) ?? "episode-1") === actionEpisodeId);
    } catch {
      // 消费器内部已吞错并通知;此处兜底静默(轮询面不弹窗轰炸)
    } finally {
      unsubscribe();
      unsubscribeStudio();
      inFlight = false;
    }
  };
  void tick();
  const timer = window.setInterval(() => void tick(), intervalMs);
  return () => {
    stopped = true;
    window.clearInterval(timer);
  };
}
