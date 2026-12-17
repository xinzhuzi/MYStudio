"use client";
// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

/**
 * 画布槽位(09-09 换代批6 终态):ComfyUI 画布 + 旧画布退役占位。
 * 旧 React Flow 画布已退役删除;存量数据冻结在 store(深链照常读写),
 * 画布化操作全走 ComfyUI。
 *
 * 09-10 用户裁定(三轮):「导入存量画布」入口与退役说明文案全撤。
 * 09-11 用户裁定(沉浸延伸):工作流画布阶段与大模型模块同享沉浸布局,
 * 状态与切换入口已全部归悬浮球——头部标题条(含分镜画布返回)整块退役,
 * 画布即全部;离开画布=悬浮球面板阶段直达。
 *
 * 1203 成片役后续·问题③:画布**未运行**的占位页(引擎未起/未装/远端未就绪等)补一个
 * 「返回」钮(onExitCanvas,可选)——占位页上没有可操作的东西,只靠悬浮球出不去是用户
 * 实报的毛病。运行态不显示(「画布即全部」不变);不传回调=零变化(大模型模块不经本槽位)。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ComfyCanvasStudio } from "./ComfyCanvasStudio";
import type { StageLiveSignals } from "@/lib/comfyui/storyboard/storyboard-pipeline-comfy";

/** 返回钮的防闪延时(毫秒):「未运行」持续这么久才出钮(缘由见组件内注释)。 */
export const CANVAS_EXIT_SHOW_DELAY_MS = 400;

export function ComfyCanvasSwap({
  autoOpenOverview = false,
  openShotImage,
  onOpenShotImageOpened,
  myScope,
  sidebarActions,
  stageFlowNodes,
  liveSignals,
  onCanvasRunningChange,
  h3AudioRefDrive,
  onExitCanvas,
}: {
  /** 工作流阶段(分镜制作)专用:进入即自动打开本章分镜总览 */
  autoOpenOverview?: boolean;
  /** 1217:进入图工作流时要在画布里打开的单镜(shotId;见 ComfyCanvasStudio 同名 prop) */
  openShotImage?: string;
  /** 1217:打开动作完成回调(宿主清一次性目标) */
  onOpenShotImageOpened?: () => void;
  /** 模块分野(09-11 裁定):workflow=漫影侧栏默认「分镜」页签;models=默认「工作流」页签 */
  myScope?: "workflow" | "models";
  /** 老画布节点模型(09-12 v4 内容全量:技能/资产卡/队列进度经此喂入节点载荷) */
  stageFlowNodes?: import("../../studio/workflow-node-model-schema").ProductionFlowNodeModel[];
  liveSignals?: StageLiveSignals;
  /** 制作动作宿主侧(09-11):侧栏按钮→宿主批量钩子 */
  sidebarActions?: {
    onGenerateImages: () => void;
    onGenerateVideos: () => void;
    /** 09-12 功能完备:老画布环节动作回流(付费 LLM 生成,经 handleProductionNodeAction) */
    onGenerateDirectorPlan?: () => void;
    onGenerateStoryboardTable?: () => void;
    onRebuildWorkbenchTracks?: () => void;
    /** 09-13:节点「全文/编辑」回流(note=环节 key) */
    onViewNodeDoc?: (stageKey: string) => void;
    onEditNodeDoc?: (stageKey: string) => void;
    /** 09-13:衍生资产节点「抽取资产」回流 */
    onExtractAssets?: () => void;
    /** 1120 分镜面板退役迁引擎:面板批量动作全量回流为节点按钮 */
    onGenerateImagesForce?: () => void;
    onGenerateImagesStop?: () => void;
    /** 1120 单镜重出桥(generate-shot-image,note=shotId):单镜 force 重出 */
    onGenerateShotImage?: (shotId?: string) => void;
    onH3Start?: (tier: string) => void;
    onH3Stop?: () => void;
    onH3ImportOrphans?: () => void;
    onH3ArchiveBackfill?: () => void;
    onOpenFinalVideo?: () => void;
    onDaoyanImport?: () => void;
    onChapterPipelineStart?: () => void;
    onAutoBindAssets?: () => void;
    /** 1120 单镜动作面(引擎 shot-detail 浮层);note=shotId / shotId|mode|arg / shotId|value */
    onOpenShotImage?: (shotId: string) => void;
    onCompareFrames?: (shotId: string) => void;
    onCompareVideo?: (shotId: string) => void;
    onKeyframeExtract?: (note: string) => void;
    onSetAudioMix?: (note: string) => void;
    /** 音频参考驱动开关:透传 ComfyCanvasStudio 节点菜单的回传处理器 */
    onH3AudioRefDriveToggle?: (value: boolean) => void;
    /** 1207 提示词扩写开关:同款透传 */
    onH3PromptExtendToggle?: (value: boolean) => void;
  };
  /** 音频参考驱动开关当前值(宿主持有;由 liveSignals 随载荷下发) */
  h3AudioRefDrive?: boolean;
  /** 1125 章验收横幅联动:画布就绪态上抛(透传 ComfyCanvasStudio) */
  onCanvasRunningChange?: (running: boolean) => void;
  /** 1203 问题③:画布未运行的占位页上「返回」钮的回调(去向由宿主定;不传=不渲染该钮) */
  onExitCanvas?: () => void;
} = {}) {
  // 运行态经 ComfyCanvasStudio 既有的 onCanvasRunningChange 得知(挂载首拍即回调)。
  // 防闪:画布组件挂载时引擎状态还没取到,这一拍报的是「未运行」,状态回来才改口——
  // 引擎在跑时返回钮会先闪一下。所以「未运行」要持续一小段才出钮,中途改口就不出。
  const [canvasRunning, setCanvasRunning] = useState<boolean | null>(null);
  const [exitVisible, setExitVisible] = useState(false);
  useEffect(() => {
    if (!onExitCanvas || canvasRunning !== false) {
      setExitVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setExitVisible(true), CANVAS_EXIT_SHOW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [canvasRunning, onExitCanvas]);
  const hostRunningChangeRef = useRef(onCanvasRunningChange);
  hostRunningChangeRef.current = onCanvasRunningChange;
  const handleRunningChange = useCallback((running: boolean) => {
    setCanvasRunning(running);
    hostRunningChangeRef.current?.(running);
  }, []);
  return (
    <div className="relative flex h-full w-full min-h-0 min-w-0 flex-col" data-comfy-swap="comfy">
      {exitVisible ? (
        // 左上角下移一行:让开窗口交通灯(macOS 左上三钮;Windows 三钮在右上)
        <Button
          size="sm"
          variant="ghost"
          data-comfy-canvas-exit
          aria-label="返回上一阶段"
          className="absolute left-3 top-10 z-20"
          onClick={onExitCanvas}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回
        </Button>
      ) : null}
      <ComfyCanvasStudio autoOpenOverview={autoOpenOverview} openShotImage={openShotImage} onOpenShotImageOpened={onOpenShotImageOpened} myScope={myScope} sidebarActions={sidebarActions} stageFlowNodes={stageFlowNodes} liveSignals={liveSignals} onCanvasRunningChange={onExitCanvas ? handleRunningChange : onCanvasRunningChange} h3AudioRefDrive={h3AudioRefDrive} />
    </div>
  );
}
