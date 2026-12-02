// 画布桥动作消费的宿主侧辅助(动作结果环入环、Remotion Studio 画布内打开)。2026-12-03 超线文件拆分:从 ComfyCanvasStudio.tsx 拆出(纯搬运,零行为变化);原文件仍是入口,导出名不变。
// 动作映射 handlerFor 与工作台通道留在组件内(ComfyCanvasStudio.test.tsx 的源码契约钉在组件件上)。
"use client";

import { toast } from "sonner";
import type { BridgeLastAction } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import { tryResolveProductionEpisodeId } from "@/components/panels/studio/workflow-helpers";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useEditingStore } from "@/stores/editing/editing-store";
import type { WebviewElement } from "./comfy-canvas-open-workflow";
import type { ComfyEngineClient } from "@/types/comfy-engine";

type BridgeAction = NonNullable<Awaited<ReturnType<ComfyEngineClient["getBridgeActions"]>>>["items"][number];

/** 动作结果环入环(1128 二期 R4-反馈 design §9.2.4):onResult 落 useRef 环形缓冲(容 20 条,
 *  与 sidecar 环同宽),storyboards 推送 tick 随推;画布 2s 轮询同端点读回,归因到发起节点
 *  (.ms-action-note 终态)。
 *  1202 晚整改 F-2(主会话代裁 D-7):回执带对号键=动作 note(人审/文档保存=暂存 saveId),
 *  画布侧据此把回执对回自己那一次提交(此前只按 kind+时刻认领,连审两镜会串台)。
 *  HTTP 推送原样透传整项(comfy-sidecar-bridge pushBridgeStoryboards)。 */
export function pushBridgeActionResult(
  ring: BridgeLastAction[],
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
  ring.push(entry);
  if (ring.length > 20) ring.splice(0, ring.length - 20);
}

/**
 * 第四期 P5a:Remotion Studio 画布内打开(桥 kind=workbench-open-studio 的宿主半边)。
 * 宿主调既有 window.remotionStudio.ensureSession(身份=当前项目/章+editing 存盘 revision)
 * → 会话地址经 webview.executeJavaScript 交给 loader 的 __myWorkbenchOpenStudioLayer,
 * 在统一壳挂跨源 iframe(同 openShotVideoWorkflowIntoCanvas 的注入范式)。
 * U2 裁定①:装机版按钮保留、点击给与今天一致的明确提示(remotion-studio-start-options.ts
 * 的「仅开发版可用」文案经 ensureSession 失败消息透出),不静默半开。
 */
export async function openRemotionStudioIntoCanvas(node: WebviewElement | null): Promise<void> {
  const projectId = useProjectStore.getState().activeProjectId;
  const episodeId = tryResolveProductionEpisodeId(useStudioStore.getState()) ?? "episode-1";
  if (!window.remotionStudio) {
    toast.error("原生 Remotion Studio 仅在桌面应用中可用");
    return;
  }
  const editing = useEditingStore.getState();
  const currentId = editing.currentEditingProjectIdByEpisode[episodeId];
  const project = currentId ? editing.editingProjects[currentId] : undefined;
  const revision = project && project.projectId === projectId ? project.revision : 0;
  if (!projectId || !Number.isInteger(revision) || revision <= 0) {
    toast.error("当前章节尚未生成可编辑 revision");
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
