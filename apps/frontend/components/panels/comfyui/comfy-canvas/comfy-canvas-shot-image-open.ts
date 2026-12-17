// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

/**
 * 1217(1216 收尾档 §10 T3):单镜「进入图工作流」的就绪注入。
 * 从 ComfyCanvasStudio 的 dom-ready 注入块抽出(该文件行数贴着 800 行硬线):
 * 宿主交下要开的镜,画布就绪即按项目绑定/道劫正典取模板、追加「漫影 成图回写」
 * 节点(见 openShotImageWorkflowIntoCanvas);dom-ready/did-finish-load 双事件用
 * 在途锁去重,开完(成功或失败)都回调宿主清一次性目标。
 */
import { toast } from "sonner";
import { openShotImageWorkflowIntoCanvas, type WebviewElement } from "./comfy-canvas-open-workflow";

export function injectShotImageWorkflowOnReady(
  node: WebviewElement,
  shotTarget: string,
  isActive: () => boolean,
  onOpened: () => void,
): void {
  if (node.__shotImageOpenInFlight) return;
  node.__shotImageOpenInFlight = true;
  void openShotImageWorkflowIntoCanvas(node, shotTarget, isActive)
    .catch((error) => { toast.error(error instanceof Error ? error.message : String(error)); })
    .finally(() => {
      node.__shotImageOpenInFlight = false;
      onOpened();
    });
}
