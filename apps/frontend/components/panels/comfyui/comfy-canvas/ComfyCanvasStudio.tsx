"use client";
// ComfyUI 画布工作室(09-09 comfyui-frontend-swap 0b,辅助面板第六 tab)。
//
// webview 嵌自管引擎完整前端(ComfyUI 原生界面:节点库/工作流/插件管理)。
// 引擎状态机复用设置页引擎卡链(useComfyEngineSettings):
// - 未安装/需准备 → 一键安装(手动点击,绝不自动)
// - 已就绪未跑 → 进视图即静默自动拉起引擎(09-29 用户令「打开 ComfyUI 视图
//   即确保引擎就绪」:复用设置页 start 引擎链,零 toast 不打断,见挂载确保
//   effect);手动启动按钮兜底(冷启动 job 轮询,torch 加载可达两分钟)
// - 运行中(port 就绪) → webview 指向 http://127.0.0.1:<port>/
// 该 tab 也是后续阶段(业务自定义节点/画布主体切换)的调试台。

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import {
  ComfyCanvasNoBridge, ComfyCanvasRemotePending, ComfyCanvasInstalling,
  ComfyCanvasChecking, ComfyCanvasNotInstalled, ComfyCanvasNotRunning,
  ComfyCanvasResolving, ComfyCanvasLoadingOverlay,
} from "./ComfyCanvasStatusScreens";
import { useComfyEngineSettings } from "@/components/panels/settings/comfy-engine/useComfyEngineSettings";
import { getComfyEngineClient } from "@/components/panels/settings/comfy-engine/comfy-engine-contract";
import { tryResolveProductionEpisodeId } from "@/components/panels/studio/workflow-helpers";
import { consumeComfyBridgeWritebacks, waitForComfyBridgeWritebacksIdle } from "@/lib/comfyui/comfy/comfy-bridge-writeback-consumer";
import { consumeComfyBridgeActions } from "@/lib/comfyui/comfy/comfy-bridge-action-consumer";
import { probeEngineUrl, type BridgeAudioPanelState, type BridgeShotAudioFields, type StoryboardsPushWithLastActions } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import {
  getRemoteEngineVersion,
  resolveEngineBase,
  subscribeRemoteEngineChanged,
} from "@/lib/studio/engine-line/resolve-engine-base-url";
import { invalidateOverviewSyncForEngineStart, syncStoryboardOverviewToLibrary } from "@/lib/comfyui/storyboard/storyboard-overview-sync";
import { buildStageNodePayloadFromState, type StageLiveSignals } from "@/lib/comfyui/storyboard/storyboard-pipeline-comfy";
import { storyboardImageHumanApproved } from "@/lib/studio/storyboard-image-review-gate";
import { mapProductionFlowNodesToStagePayloads } from "./stage-payload-map";
import { makeStoryboardReader } from "./storyboard-reader";
import type { ProductionFlowNodeModel } from "../../studio/workflow-node-model-schema";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useProjectStore } from "@/stores/project/project-store";

/** 漫影登录遮蔽脚本(09-10 云端收编):真源=引擎侧扩展
 * my_nodes/web/my_login_cloak.js(随 custom_nodes 分发,ComfyUI
 * 自动加载 extensions 目录全部 js)——装机旧版 app 重启引擎即生效,不依赖
 * app 打包;外部浏览器直访引擎同样覆盖。遮蔽「登录 / 注册」入口+点击拦截
 * +登录弹窗自动关,中文包含匹配(精确匹配抓不到「登录 / 注册」合成串,
 * 实弹教训)。
 *
 * 本层是 app 侧第二道(引擎扩展缺席/被删时兜底),与引擎层同码零漂移
 * (?raw 导入整文件)。上游 i18n 改词漏遮时,凭据补丁(cloud_takeover)
 * 仍是功能层兜底:杂散 comfy.org token 永不被采用。换漫影登录的口子=
 * 宿主设 window.MY_ACCOUNT_URL(旧名 MANYING_ACCOUNT_URL 仍兼容;见该文件头注)。 */
import type { WebviewElement } from "./comfy-canvas-open-workflow";
import { openStageWorkflowIntoCanvas, openShotImageWorkflowIntoCanvas, openShotVideoWorkflowIntoCanvas } from "./comfy-canvas-open-workflow";
import { bridgeActionResultsForPush, openRemotionStudioIntoCanvas, pushBridgeActionResult, reportBridgeActionError, startSidebarActionPolling } from "./comfy-canvas-bridge-actions";
import { useFinalVideoPrewarm } from "./comfy-canvas-final-video-prewarm";
import {
  WEBVIEW_SELECTION_CSS,
  buildSignInCloakScript,
  buildCanvasFitScript,
  readRenderQueueSnapshot,
} from "./comfy-canvas-webview-scripts";
export {
  WEBVIEW_SELECTION_CSS,
  buildSignInCloakScript,
  buildCanvasFitScript,
} from "./comfy-canvas-webview-scripts";
export { buildOverviewOpenScript } from "./comfy-canvas-open-workflow";
// 1203 超线文件拆分:P5a openRemotionStudioIntoCanvas 纯搬进 ./comfy-canvas-bridge-actions,此处转发导出(引用面不变)。
export { openRemotionStudioIntoCanvas } from "./comfy-canvas-bridge-actions";

export interface ComfyCanvasStudioProps {
  /**
   * 工作流阶段专用(09-10 用户裁定):webview 就绪即自动打开本章分镜总览。
   * 仅「分镜制作」挂载点启用;大模型模块的沉浸视图保持完整域树浏览。
   */
  autoOpenOverview?: boolean;
  /**
   * 1217(1216 收尾档 §10 T3):单镜「进入图工作流」要在画布里打开的那一镜(shotId)。
   * 画布就绪后按项目工作流绑定取图片工作流模板(未绑定回落道劫 qi21 两件),追加
   * 「漫影 成图回写」节点并预填本镜,经单实例协议打开。消费一次即由宿主清掉。
   */
  openShotImage?: string;
  /** 1217:上面的打开动作已完成(成功或失败都会回调;宿主据此清一次性目标)。 */
  onOpenShotImageOpened?: () => void;
  /**
   * 模块分野(09-11 用户裁定:按模块对待漫影插件的展示与功能)。
   * "workflow"=工作流模块:漫影分镜侧栏在场(分镜生产工具);
   * "models"=大模型模块:纯浏览场景,漫影分镜侧栏不注册。
   * 经 webview 双通道传给引擎前端扩展:URL 参数 myScope(首载)+ useragent
   * 尾缀(09-22:端口漂移后唯一可靠通道,见 embedUserAgent)。
   * 09-12 模块分离(用户裁定):models 域三链齐隔离——引擎侧栏库过滤分镜
   * 产线、userdata 工作流树数据层过滤(my_module_policy.js 单源)、
   * 本组件 webview 独立 partition(会话/顶签不再串工作流模块)。
   */
  myScope?: "workflow" | "models";
  /**
   * 制作动作通道宿主侧(09-11 旧画布功能迁移收口):漫影侧栏「制作动作」
   * 按钮经 bridge 提交,这里轮询消费并分发到宿主既有批量钩子执行。
   */
  sidebarActions?: {
    onGenerateImages: () => void;
    onGenerateVideos: () => void;
    /** note=付费生成的补充要求(09-12 B1:老画布 userInstruction 语义经桥透传) */
    onGenerateDirectorPlan?: (note?: string) => void;
    onGenerateStoryboardTable?: (note?: string) => void;
    onRebuildWorkbenchTracks?: () => void;
    /** 09-13 用户裁定:节点「全文/编辑」按钮回流——note=环节 key */
    onViewNodeDoc?: (stageKey: string) => void;
    onEditNodeDoc?: (stageKey: string) => void;
    /** 09-13 用户裁定:衍生资产节点「抽取资产」回流(老剧本资产页同款钩子) */
    onExtractAssets?: () => void;
    /** 1120 分镜面板退役迁引擎:面板批量动作全量回流为节点按钮 */
    onGenerateImagesForce?: () => void;
    onGenerateImagesStop?: () => void;
    /** 1120 单镜重出桥(generate-shot-image,note=shotId):单镜 force 重出 */
    onGenerateShotImage?: (shotId?: string) => void;
    /** note=tier(480p 草稿/960p 生产,载荷 noteKey 过桥) */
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
    /** 音频参考驱动开关:画布节点菜单经桥动作回传宿主,
     *  宿主持 state 并随出视频派发透传 audioRefDrive(缺省关=现行为零变) */
    onH3AudioRefDriveToggle?: (value: boolean) => void;
    /** 1207 提示词扩写开关(同款):宿主持 state 并随出视频派发透传 promptExtend(缺省开,1209 用户令「默认打开扩写」) */
    onH3PromptExtendToggle?: (value: boolean) => void;
    /** 1201 第三期 T2(R6;1126 令):画布内图片人审(note=暂存 saveId)。宿主钩取件校验后
     *  调既有唯一写入口;只经桥动作消费映射触达=仅用户本人点击生效,无自动调用路径 */
    onStoryboardReview?: (saveId: string) => void | Promise<void>;
    /** 1201 第三期 T3(R7;U-P8①):画布内文档编辑保存(note=暂存 saveId)。宿主钩取件校验后
     *  调既有三型保存管线;只经桥动作消费映射触达 */
    onStageDocSave?: (saveId: string) => void | Promise<void>;
    /** 1210 第五期第二段(WP-3):画布「章节音频」面板与单镜详情音频区。note=角色 / 暂存 saveId / 候选种子号 /
     *  JSON 补丁 / 镜号;宿主钩=panels/studio/useCanvasAudioActions,只经桥动作消费映射触达(用户本人点击生效);
     *  被在途锁挡下或校验不过=钩抛可读原因,经动作结果环回画布。 */
    onChapterAudioImport?: (role: string) => void;
    onChapterAudioGenerate?: (saveId: string) => void;
    onChapterAudioBindBatch?: (seed: string) => void;
    onChapterAudioUpdate?: (note: string) => void;
    onChapterAudioDiscardBatch?: () => void;
    onChapterAudioRefreshAssets?: () => void;
    onShotSfxImport?: (shotId: string) => void;
    onShotSfxGenerate?: (saveId: string) => void;
    onShotQueueAction?: (shotId: string, action: "retry" | "cancel") => void;
    /** 「章节音频」面板现态(5 秒 tick 随快照下发;宿主当前章≠钩的章时回 null=不带) */
    getChapterAudioPanelState?: () => BridgeAudioPanelState | null;
    /** 分镜行三个字段(配音 / 音效是否已绑定、重试或取消);缺键=画布读作未知态 */
    getShotAudioFields?: (shot: { id: string }) => BridgeShotAudioFields | null;
  };
  /** 老画布节点模型(viewModel.productionFlowNodes;v4 内容全量喂入) */
  stageFlowNodes?: ProductionFlowNodeModel[];
  liveSignals?: StageLiveSignals;
  /**
   * 1125 章验收横幅联动:画布就绪态(running)上抛宿主——引擎不可达空态时
   * 宿主隐藏横幅,防无上下文的孤儿浮条。仅值变更时回调(宿主 setState 同值
   * 短路,零重渲染噪音)。
   */
  onCanvasRunningChange?: (running: boolean) => void;
  /** 音频参考驱动开关当前值(宿主持有;由 liveSignals 随载荷下发) */
  h3AudioRefDrive?: boolean;
}

export function ComfyCanvasStudio({ autoOpenOverview = false, openShotImage, onOpenShotImageOpened, myScope, sidebarActions, stageFlowNodes, liveSignals, onCanvasRunningChange }: ComfyCanvasStudioProps = {}) {
  const webviewRef = useRef<WebviewElement | null>(null);
  const renewReader = useRef<(() => Promise<void>) | null>(null);
  const cancelLoadingProbe = useRef<(() => void) | null>(null);
  // 1105 D3 走查 UX 补:webview 冷载(远端 20-30s)此前全程无反馈=白屏假死。
  // 覆盖层随 did-start-loading 出,ComfyUI 根节点探针确认 UI 真渲染后撤;
  // 90s 硬超时兜底(探针失灵也绝不把用户困在菊花后面)。
  const [webviewLoading, setWebviewLoading] = useState(true);
  // attach 闭包在首次挂载时固化(防重监听),prop 走 ref 保持读取新鲜值
  const autoOpenRef = useRef(autoOpenOverview);
  autoOpenRef.current = autoOpenOverview;
  // 1217「进入图工作流」:一次性目标经 ref 读新鲜值(attach 闭包首挂固化)
  const openShotImageRef = useRef(openShotImage);
  openShotImageRef.current = openShotImage;
  const onOpenShotImageOpenedRef = useRef(onOpenShotImageOpened);
  onOpenShotImageOpenedRef.current = onOpenShotImageOpened;
  const stageFlowNodesRef = useRef<{ current: ProductionFlowNodeModel[] | undefined; liveSignals?: StageLiveSignals }>({ current: stageFlowNodes, liveSignals }).current;
  stageFlowNodesRef.current = stageFlowNodes;
  stageFlowNodesRef.liveSignals = liveSignals;
  // dom-ready 不在 React 合成事件类型表里 → ref 回调挂原生监听(幂等防重)。
  // ⚠不可挂载即调:attach 前调 insertCSS 是同步 throw(Electron 实弹 21:31 白屏:
  // "must be attached...before this method"),事件期调用则安全;双事件兜底
  // (did-finish-load 每次加载必发,防 dom-ready 竞态错过),重复注入同规则无害。
  const attachWebview = useCallback((node: WebviewElement | null) => {
    webviewRef.current = node;
    if (!node) cancelLoadingProbe.current?.();
    if (node && !node.__selectionHooked) {
      node.__selectionHooked = true;
      const inject = () => {
        try {
          node.insertCSS?.(WEBVIEW_SELECTION_CSS)?.catch(() => undefined);
          node.executeJavaScript?.(buildSignInCloakScript())?.catch(() => undefined);
          node.executeJavaScript?.(buildCanvasFitScript())?.catch(() => undefined);
            // 工作流阶段:进入即展示分镜流程链工作流(旧画布迁移 09-11)——
            // 七环节链+分镜网格一张图;脚本内自带一次性守卫。
            // 09-12:封面转换改 async(上传引擎 input 后改写),在途锁防双事件并发
            // 10-15 P2 空章开门:零分镜不再跳过(空表=零缩略仍 autoOpen,
            // 引导文案见 buildStageSummaries 空态分支)
            if (autoOpenRef.current && !node.__autoOpenInFlight) {
              node.__autoOpenInFlight = true;
              void openStageWorkflowIntoCanvas(node, stageFlowNodesRef).finally(() => {
                node.__autoOpenInFlight = false;
              });
            }
            // 1217:单镜「进入图工作流」——宿主交下要开的镜,画布就绪即开本镜图片工作流
            // (模板+回写节点,见 openShotImageWorkflowIntoCanvas);双事件在途锁去重,开完回调宿主清目标
            const shotTarget = openShotImageRef.current;
            if (shotTarget && !node.__shotImageOpenInFlight) {
              node.__shotImageOpenInFlight = true;
              void openShotImageWorkflowIntoCanvas(node, shotTarget, () => webviewRef.current === node)
                .catch((error) => { toast.error(error instanceof Error ? error.message : String(error)); })
                .finally(() => {
                  node.__shotImageOpenInFlight = false;
                  onOpenShotImageOpenedRef.current?.();
                });
            }
        } catch {
          // 未就绪窗口的同步抛错:吞掉,等下一事件兜底
        }
        // 09-12 键盘直通配套:进入画布视图即聚焦 guest——否则键盘停在宿主,
        // 用户须先点一下画布才能用 ComfyUI 快捷键(球面板关闭路径见 OrbShell)
        try {
          node.focus();
        } catch {
          // attach 前的窗口:下一事件兜底
        }
      };
      node.addEventListener("dom-ready", inject);
      node.addEventListener("did-finish-load", inject);
      // 1127 画布自动复活:渲染进程崩溃 → guest target 永久消失(画布永久空白)
      // → 立即换 key 重建 webview 元素,不等周期探测。
      node.addEventListener("crashed", () => setWebviewEpoch((n) => n + 1));
      // 1105 D3 走查 UX:装载覆盖层生命周期——起于 did-start-loading;撤于
      // did-stop-loading 后的根节点探针(ComfyUI 是 JS 应用,资源停≠界面就绪:
      // #comfy-ui/#graph-canvas 真渲染才算数),1.5s 一拍最多 30s 让步撤层。
      // 1210 P5(甲-13):遮罩只跟主文档的加载走——并入的工作台页是 webview 里的 iframe,它加载
      // 也发 did-start-loading,此前一律置遮罩=打开/关闭工作台前后遮罩闪一下;主框架不在加载就不置。
      // 1213 并入 12-08 界面治理分支(06a5b1aa0):新一轮主文档加载开始时,上一轮留下的根节点探针作废
      // (崩溃换 key 重挂、同一 webview 重载)——否则旧探针晚一拍撤层,会把新遮罩提前撤掉。
      // 只认当前挂着的 webview 发来的事件:已卸载的旧 webview 晚到的事件既不作废探针也不置遮罩。
      node.addEventListener("did-start-loading", () => {
        if (webviewRef.current !== node) return;
        let mainFrameLoading = false;
        try {
          mainFrameLoading = Boolean(node.isLoadingMainFrame?.());
        } catch {
          // 抛错=客体还没挂上(Electron webview 的同步方法在 dom-ready 前调用必抛)。那时能来的
          // did-start-loading 只能是主文档首载(冷启动、崩溃换 key 重挂——后者 src 没变、遮罩
          // 不会重新武装,只能靠这里置起)→ 按主文档在加载处理,不留未捕获错。
          mainFrameLoading = true;
        }
        if (!mainFrameLoading) return;
        cancelLoadingProbe.current?.();
        setWebviewLoading(true);
      });
      node.addEventListener("did-stop-loading", () => {
        if (webviewRef.current !== node) return;
        cancelLoadingProbe.current?.();
        let cancelled = false, timer: ReturnType<typeof setTimeout> | undefined;
        cancelLoadingProbe.current = () => { cancelled = true; clearTimeout(timer); };
        const startedAt = Date.now();
        const tick = async () => {
          let uiReady = false;
          try {
            uiReady = Boolean(await node.executeJavaScript?.(
              "!!(document.querySelector('#comfy-ui, #graph-canvas, .comfyui-body'))",
            ));
          } catch {
            uiReady = false;
          }
          if (uiReady || Date.now() - startedAt > 30_000) {
            if (!cancelled) setWebviewLoading(false);
            return;
          }
          if (!cancelled) timer = setTimeout(tick, 1500);
        };
        void tick();
      });
    }
  }, [stageFlowNodesRef]);
  // client 引用必须稳定(传入 hook):否则 hook 内 getComfyEngineClient() 每次
  // 渲染返回新 HTTP client→挂载探测 effect 循环重跑(09-09 实弹报障同根因)
  const client = useMemo(() => getComfyEngineClient(), []);
  const {
    hasBridge,
    status,
    activeJob,
    installEngine,
    startService,
    ensureServiceRunning,
    isStartingService,
  } = useComfyEngineSettings({
    client, pollIntervalMs: 1200, statusPollIntervalMs: 5000, startingStatusPollIntervalMs: 800,
  });

  const sidebarActionsRef = useRef(sidebarActions);
  sidebarActionsRef.current = sidebarActions;
  // 1128 二期 R4-反馈(design §9.2.4)+1207 R-F3:动作结果环——回执落模块级环(comfy-canvas-bridge-actions,
  // 容 20 条),所有画布挂载共用,随快照推送带出;画布 2s 轮询同端点读回,归因到发起节点。
  const consumeSidebarActions = useCallback(async (projectId: string | null, episodeId: string, isActive: () => boolean) => {
    if (!client) return;
    await consumeComfyBridgeActions({
      client, projectId, episodeId, isActive,
      onError: (error) => reportBridgeActionError(error),
      // 1203 超线文件拆分:onResult 体(环项构造+对号键 note 透传+20 条环宽)纯搬进 pushBridgeActionResult
      onResult: (item, ok, message) => pushBridgeActionResult(item, ok, message),
      // 1207 AC-2(design §3.2):有状态依赖的动作(generate-images 等派发时现读 store 分镜)派发前先把
      // 回写收件箱消化一轮(5 秒拍正消费到一半就先等它落完)——恢复 1203 之前的次序,免得刚出、还没
      // 落账的图被当成缺图重复排队。只在确有动作要派发的拍调;抛错=本拍不派发不确认,下一拍重试。
      beforeDispatch: async () => {
        await waitForComfyBridgeWritebacksIdle();
        await consumeComfyBridgeWritebacks({ client });
      },
      // 免等五项:处理函数不读回写会改的渲染层状态(主进程读盘 / 修订版编号);预看成片免等才不会被
      // 一笔回写落账卡住「点了就出」。没列的 kind 一律等。
      noFlushKinds: new Set(["final-video-open", "workbench-open", "workbench-save", "workbench-export", "workbench-open-studio"]),
      handlerFor: (item) => {
        if (myScope === "models") return undefined;
        const actions = sidebarActionsRef.current;
        const handlers: Record<string, [((note: string) => void) | undefined]> = {
          "generate-images": [actions?.onGenerateImages],
          "generate-videos": [actions?.onGenerateVideos],
          // 1121 bug2 兜底:旧注入存量画布(kept-modified 短路不重注入)仍带
          // 老画布派发 kind enqueue-remotion-shots——归一到 onGenerateVideos
          // (宿主同为 handleRunChapterAutoVideo 钩),不再 reportDeferredOnce
          // 滞留队列;新载荷已统一产 generate-videos(见 stage-payload-map)
          "enqueue-remotion-shots": [actions?.onGenerateVideos],
          "generate-director-plan": [actions?.onGenerateDirectorPlan],
          "generate-storyboard-table": [actions?.onGenerateStoryboardTable],
          "rebuild-workbench-tracks": [actions?.onRebuildWorkbenchTracks],
          "view-doc": [actions?.onViewNodeDoc],
          "edit-doc": [actions?.onEditNodeDoc],
          "extract-assets": [actions?.onExtractAssets],
          // 1120 分镜面板退役迁引擎:面板批量动作收编为节点按钮
          "generate-images-force": [actions?.onGenerateImagesForce],
          "generate-images-stop": [actions?.onGenerateImagesStop],
          "generate-shot-image": [actions?.onGenerateShotImage],
          "h3-start": [actions?.onH3Start],
          "h3-stop": [actions?.onH3Stop],
          "h3-import-orphans": [actions?.onH3ImportOrphans],
          "h3-archive-backfill": [actions?.onH3ArchiveBackfill],
          "open-final-video": [actions?.onOpenFinalVideo],
          "daoyan-import": [actions?.onDaoyanImport],
          "chapter-pipeline-start": [actions?.onChapterPipelineStart],
          "auto-bind-assets": [actions?.onAutoBindAssets],
          // 1120 单镜动作面(引擎 shot-detail 浮层;note=shotId 编码透传)
          "open-shot-image": [actions?.onOpenShotImage],
          // 1201 第三期 T2:画布内图片人审(note=暂存 saveId;kind 豁免去重逐次送达)
          "storyboard-review": [actions?.onStoryboardReview],
          // 1201 第三期 T3:画布内文档编辑保存(note=暂存 saveId;kind 豁免去重逐次送达)
          "stage-doc-save": [actions?.onStageDocSave],
          "compare-frames": [actions?.onCompareFrames],
          "compare-video": [actions?.onCompareVideo],
          "keyframe-extract": [actions?.onKeyframeExtract],
          "set-audio-mix": [actions?.onSetAudioMix],
          "set-h3-audio-ref-drive": [actions?.onH3AudioRefDriveToggle ? (note) => {
            if (note === "1" || note === "0") actions.onH3AudioRefDriveToggle?.(note === "1");
            else if (note === "") toast.info("出视频时自动带配音:引擎重启后可用");
          } : undefined],
          "set-h3-prompt-extend": [actions?.onH3PromptExtendToggle ? (note) => {
            if (note === "1" || note === "0") actions.onH3PromptExtendToggle?.(note === "1");
            else if (note === "") toast.info("出视频前扩写提示词:引擎重启后可用");
          } : undefined],
          // 1210 第五期第二段(WP-3):画布章节音频面板与单镜详情音频区十种(kind 豁免去重逐次送达,连点由
          // 宿主钩的在途锁挡);队列两行 note=镜号,生成两行只起任务不等完成(处理器「起了就走」)
          "chapter-audio-import": [actions?.onChapterAudioImport],
          "chapter-audio-generate": [actions?.onChapterAudioGenerate],
          "chapter-audio-bind-batch": [actions?.onChapterAudioBindBatch],
          "chapter-audio-update": [actions?.onChapterAudioUpdate],
          "chapter-audio-discard-batch": [actions?.onChapterAudioDiscardBatch],
          "chapter-audio-refresh-assets": [actions?.onChapterAudioRefreshAssets],
          "shot-sfx-import": [actions?.onShotSfxImport],
          "shot-sfx-generate": [actions?.onShotSfxGenerate],
          "shot-queue-retry": [actions?.onShotQueueAction ? (note) => actions.onShotQueueAction?.(note, "retry") : undefined],
          "shot-queue-cancel": [actions?.onShotQueueAction ? (note) => actions.onShotQueueAction?.(note, "cancel") : undefined],
        };
        // 第四期 P3/P4:工作台打开/存盘/导出(宿主件;不经 sidebarActions 钩——动作自带
        // origin 身份,note=saveId 透传;打开零写入,存盘走宿主互斥锁,导出经存盘工程
        // +前置清单+持久队列)
        // 1201 第三期 R8:预看成片 final-video-open(note=requestId 透传)同通道进主进程
        // (不另起通道)——成片版本清单与可读原因由宿主推进暂存槽、画布浮层回显,宿主
        // 只在推暂存失败(回执带原因)时 toast
        const viaWorkbenchChannel = item.kind === "workbench-open" || item.kind === "workbench-save"
          || item.kind === "workbench-export" || item.kind === "final-video-open";
        if (viaWorkbenchChannel) {
          const electronAPI = (window as unknown as {
            electronAPI?: { comfyWorkbench?: { bridgeAction: (payload: { kind: string; note: string; originProjectId: string; originEpisodeId: string }) => Promise<{ ok: boolean; message: string }> } };
          }).electronAPI;
          if (!electronAPI?.comfyWorkbench) return undefined;
          return () => electronAPI.comfyWorkbench!.bridgeAction({
            kind: item.kind,
            note: item.note || "",
            originProjectId: item.originProjectId ?? "",
            originEpisodeId: item.originEpisodeId ?? "",
          }).then((reply) => {
            if (item.kind === "final-video-open") {
              if (reply?.message) toast.info(reply.message);
              return;
            }
            // 1202 第四期收尾(c):打开被拒时整段可读清单在工作台页面内(loader 同句指引),宿主
            // toast 不再把多行清单重复一遍;存盘/导出回执照旧整句透出
            if (item.kind === "workbench-open" && reply?.ok === false) {
              toast.error("工作台未能打开:原因见工作台内说明");
              return;
            }
            if (reply?.message) toast.info(reply.message);
          }).catch((error: unknown) => {
            toast.error(error instanceof Error
              ? error.message
              : (item.kind === "final-video-open" ? "预看成片动作执行失败" : "工作台动作执行失败"));
          });
        }
        const [handler] = handlers[item.kind] ?? [];
        if (handler) return () => handler(item.note || "");
        const node = webviewRef.current;
        if (item.kind === "open-shot-video" && node?.executeJavaScript) {
          return () => openShotVideoWorkflowIntoCanvas(node, client, item.note, isActive);
        }
        // 第四期 P5a:Remotion Studio 画布内打开(节点「更多」经桥;宿主调 ensureSession
        // →跨源 iframe 交 loader 承载;U2=装机版按钮保留,点击给 dev-only 提示,不静默半开)。
        // webview 在闭包运行时取(动作派发时 webview 可能尚未挂,ref 到时已就位)
        if (item.kind === "workbench-open-studio") {
          return () => { void openRemotionStudioIntoCanvas(webviewRef.current); };
        }
        return undefined;
      },
    });
  }, [client, myScope]);

  // bridge 回写消费(阶段1):tab 在场即轮询收件箱——收件箱在 sidecar,
  // 引擎停着也可能有积压(上轮画布出图未消费);重叠轮询用 inFlight 压。
  useEffect(() => {
    if (!hasBridge) return;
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
        // 业务侧栏数据面(阶段2 批3):快照与收件箱同 tick 掻/拉。
        // 09-11 续:载荷带当前章节(侧栏按章过滤)+每镜视频/画面就绪标记
        // (分镜页签的视频分类展示)。
        const studioState = useStudioStore.getState();
        const originProjectId = useProjectStore.getState().activeProjectId ?? undefined;
        const storyboards = studioState.storyboards;
        // 09-12 B2:同跳附带渲染队列实时快照(window.remotionQueue 投影→
        // 桥→画布 stage-node 轮询同端点活更徽章;不经保鲜链重写库文件)。
        const resolvedEpisode = tryResolveProductionEpisodeId(studioState);
        const episodeId = resolvedEpisode ?? "episode-1";
        await (async () => {
          const queue = await readRenderQueueSnapshot(episodeId, storyboards);
          if (stopped || projectChanged || (useProjectStore.getState().activeProjectId ?? undefined) !== originProjectId
            || (tryResolveProductionEpisodeId(useStudioStore.getState()) ?? "episode-1") !== episodeId) return;
          // 1210 第五期第二段(WP-3):面板现态与分镜行三字段在 tick 这一刻经取数回调同步现取(宿主当前章≠钩的章回 null)
          const sidebar = sidebarActionsRef.current;
          const audio = sidebar?.getChapterAudioPanelState?.() ?? null;
          const pusher = client as unknown as StoryboardsPushWithLastActions | undefined;
          // bridge_sidepanel.update 最多收 500 镜。仅在超限时收窄到当前章，保留无章号的人审行，绝不截断。
          const bridgeShots = resolvedEpisode && storyboards.length > 500
            ? storyboards.filter((item) => !item.episodeId || item.episodeId === resolvedEpisode)
            : storyboards;
          const rows = bridgeShots.map((item) => ({
            id: item.id,
            label: `S${String(item.index).padStart(2, "0")}${item.videoDesc ? ` · ${item.videoDesc.slice(0, 12)}` : ""}`,
            episodeId: item.episodeId,
            videoReady: item.mediaRef?.kind === "video" && Boolean(item.mediaRef.path),
            imageReady: item.mediaRef?.kind === "image" && Boolean(item.mediaRef.path),
            // 1125 人审硬门:宿主门禁现算的图片人审结论位——引擎侧队列钩子
            // (theme.js)对 MyShot/导演台发车按此对账;缺快照/过期照 origin 规则拒。
            humanApproved: storyboardImageHumanApproved(item),
            ...((sidebar?.getShotAudioFields?.(item) ?? {}) as BridgeShotAudioFields),
          }));
          // 没挂取数回调(或回 null)=不带第 6 参,调用面与改前相同;门面实现只在 audio 为真值时才往请求体带键
          // 1214(1204 详设 X2):当前章章名(画布侧栏章节徽章显示章名)——取内存里的章记录(查法同
          // comfy-canvas-open-workflow 的章名解析),不碰存盘读口;章记录不在内存或 title 空白=不带
          const episodeTitle = studioState.novelChapters.find((item) => item.id === episodeId)?.title?.trim() || "";
          // 有音频块或有章名才往后传(门面实现只在真值时才往请求体带键);两者都没有=调用面与改前相同
          if (audio || episodeTitle) await pusher?.pushBridgeStoryboards(rows, episodeId, queue, originProjectId, bridgeActionResultsForPush(), audio, episodeTitle);
          else await pusher?.pushBridgeStoryboards(rows, episodeId, queue, originProjectId, bridgeActionResultsForPush());
          if (!stopped && !projectChanged) void renewReader.current?.();
        })().catch(() => undefined);
        // 主视图 ComfyUI 化(批8):总览图库内保鲜(指纹守卫,分镜未动不导入)
        void syncStoryboardOverviewToLibrary({
          buildPayloads: () => {
            const flowNodes = stageFlowNodesRef.current;
            return flowNodes && flowNodes.length > 0
              ? mapProductionFlowNodesToStagePayloads(flowNodes, { liveSignals: stageFlowNodesRef.liveSignals })
              : buildStageNodePayloadFromState(useStudioStore.getState(), { liveSignals: stageFlowNodesRef.liveSignals });
          },
        })
          .then((synced) => {
            // 09-14 通用化:保鲜成功=数据有变→主线模板重注入(force 过一次性守卫)
            if (!synced || !autoOpenRef.current) return;
            const canvas = webviewRef.current;
            if (canvas) void openStageWorkflowIntoCanvas(canvas, stageFlowNodesRef, true);
          })
          .catch(() => undefined);
        await consumeComfyBridgeWritebacks({ client });
      } catch {
        // 消费器内部已吞错并通知;此处兜底静默(轮询面不弹窗轰炸)
      } finally {
        unsubscribe();
        unsubscribeStudio();
        inFlight = false;
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 5000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [client, hasBridge, consumeSidebarActions, stageFlowNodesRef]);

  // 1203 预看成片「再开耗时」:动作消费拆出上面的 5 秒 tick(此前排在其末腿,点击入队后要等下一拍才派发=0–5s),改快轮询(1203 定 500ms;1214 预看成片首开提速收到 100ms——入队到被宿主取走 0–500ms → 0–100ms,已知代价:空闲时取动作请求每个挂载每秒 2 次 → 10 次);在途锁(上一拍没结清就跳拍、不排 Promise)与身份闩语义照 tick 原样,见 startSidebarActionPolling。上方 tick 依赖表保留 consumeSidebarActions(myScope 翻转时照旧重起拍,零行为变化)。
  useEffect(() => {
    if (!hasBridge) return;
    return startSidebarActionPolling(consumeSidebarActions, 100);
  }, [hasBridge, consumeSidebarActions]);

  // 1215 预看成片首开提速(桥 AC-3):画布装好、错开几秒后给主进程发一次预读——把「读成片登记行」
  // 那一下同步读存盘从点击挪到进画布之后;大模型模块的纯浏览画布不发。
  useFinalVideoPrewarm({ ready: hasBridge && !webviewLoading, disabled: myScope === "models" });

  const installing = activeJob?.state === "running" && activeJob.kind === "install";
  const port = status?.port ?? null;

  // ── 远端引擎接管(1102 remote-engine-takeover S2)──
  // 生效 base=远端配置(settings url)或本机 127.0.0.1:port(R1 统一出口);
  // 远端生效时画布直指远端引擎 UI,本机引擎态(未装/未跑/安装中)一概不再
  // 挡画布——纯备胎(Q2)。remoteEngineVersion=设置页保存/一键切换/清空引擎
  // 地址的通知面(订阅零重启动态切)。
  const remoteEngineVersion = useSyncExternalStore(subscribeRemoteEngineChanged, getRemoteEngineVersion);
  const [resolvedRemoteVersion, setResolvedRemoteVersion] = useState<number | null>(null);
  const [engineBase, setEngineBase] = useState<string | null>(null);
  const [remoteActive, setRemoteActive] = useState(false);
  // 1102 复核修:远端地址 A→B 直切必须重探——remoteReady 只由探活回调置位,
  // 地址变更若不重置,探活 effect 的 remoteReady 早退条件会带着 A 的就绪结论
  // 跳过 B,running 恒真、webview 直载未经探活的 B(B 不可达=静默,破 R2)。
  // 与 setEngineBase 同批 setState 无闪帧;地址未变(无关保存触发通知面)不
  // 清=零闪烁。engineBase 只在本 effect 写,ref 比对即「值变更」判据。
  const engineBaseRef = useRef<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    resolveEngineBase(port).then((resolution) => {
      if (cancelled) return;
      const next = resolution.base || null;
      if (engineBaseRef.current !== next) {
        engineBaseRef.current = next;
        setRemoteReady(false); // 地址变更即失效旧探活结论(切回本机同样无害)
      }
      setEngineBase(next);
      setRemoteActive(resolution.remoteActive);
      setResolvedRemoteVersion(remoteEngineVersion);
    });
    return () => { cancelled = true; };
  }, [port, remoteEngineVersion]);

  // 远端可达态(1102 R2):远端生效时不再依赖本机 serviceRunning,改探远端
  // 引擎探活(复用 sidecar /comfy/engine/probe 代理——渲染层 CSP 不放行局域
  // 网直连)。不可达=诚实占位「远端引擎未就绪」,绝不静默回落本机(防「看着
  // 本机以为在用 Windows」错位)。未就绪期间 10s 轮询兜底(远端引擎后启动也
  // 能自动接上);就绪即停轮询,手动「重新测试」按钮重置触发即时重探。
  const [remoteReady, setRemoteReady] = useState(false);
  const [remoteProbing, setRemoteProbing] = useState(false);
  useEffect(() => {
    if (!remoteActive || !engineBase || remoteReady) return;
    let cancelled = false;
    const run = async () => {
      setRemoteProbing(true);
      try {
        const probe = await probeEngineUrl(engineBase);
        if (!cancelled) setRemoteReady(probe.ok);
      } catch {
        if (!cancelled) setRemoteReady(false);
      } finally {
        if (!cancelled) setRemoteProbing(false);
      }
    };
    void run();
    const timer = window.setInterval(() => void run(), 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [remoteActive, engineBase, remoteReady]);

  // running 口径分叉:远端生效=远端探活 ok(本机 serviceRunning 不参与);
  // 本机模式=serviceRunning+port(现行为回归)。
  const running = remoteActive ? remoteReady : status?.serviceRunning === true && Boolean(port);
  // 1127 画布自动复活:webview guest 偶发死亡(刷新/引擎重启窗口)→ target
  // 永久消失 → 画布永久空白(1126 复测 3/3,与 FreeVideo 无关)。
  const [webviewEpoch, setWebviewEpoch] = useState(0);
  const guestDeadStreakRef = useRef(0);
  // 1125 章验收横幅联动:running 值变更才上抛(回调走 ref 保新鲜——宿主传
  // 内联箭头也不至于每渲染重触发 effect)。
  const onCanvasRunningChangeRef = useRef(onCanvasRunningChange);
  onCanvasRunningChangeRef.current = onCanvasRunningChange;
  useEffect(() => {
    onCanvasRunningChangeRef.current?.(running);
  }, [running]);
  const src = running && engineBase
    ? `${engineBase}/${myScope ? `?myScope=${myScope}` : ""}`
    : null;
  // Pair only the selected remote workflow document. The existing snapshot tick renews its read.
  useEffect(() => {
    const view = webviewRef.current;
    if (!view || !src || !engineBase || !remoteActive || myScope !== "workflow"
        || resolvedRemoteVersion !== remoteEngineVersion) return;
    let active = true;
    const renew = makeStoryboardReader(view, engineBase, () => {
      if (!active || view !== webviewRef.current || remoteEngineVersion !== getRemoteEngineVersion()) return null;
      const originProjectId = useProjectStore.getState().activeProjectId;
      const currentEpisodeId = tryResolveProductionEpisodeId(useStudioStore.getState());
      return originProjectId && currentEpisodeId ? { originProjectId, currentEpisodeId } : null;
    });
    renewReader.current = renew;
    view.addEventListener("dom-ready", renew);
    view.addEventListener("did-finish-load", renew);
    return () => {
      active = false;
      renewReader.current = null;
      view.removeEventListener("dom-ready", renew);
      view.removeEventListener("did-finish-load", renew);
    };
  }, [src, engineBase, remoteActive, myScope, remoteEngineVersion, resolvedRemoteVersion, webviewEpoch]);
  // 1105 D3:src 重建(远端/本机切换、引擎复活保鲜重挂)→ 覆盖层重新武装;
  // 90s 硬超时=探针失灵时的最后兜底(宁早撤勿困死)。
  useEffect(() => {
    setWebviewLoading(true);
    const hardFallback = setTimeout(() => setWebviewLoading(false), 90_000);
    return () => clearTimeout(hardFallback);
  }, [src]);
  // 1127 画布自动复活:界面确认渲染后启用周期探测(guest 内 1+1,8s 超时,
  // 20s 一轮):连续 3 次失败=guest 死亡 → 换 key 重建 webview 元素(等价全新
  // 挂载,冷启动实测 4s)。装载/重载期(webviewLoading)暂停计数不误判;探测
  // 成功即清零。触发源:刷新竞态/引擎重启窗口(1126 复测 3/3)。
  useEffect(() => {
    if (!running || !src || webviewLoading) return;
    const timer = window.setInterval(() => {
      const w = webviewRef.current;
      if (!w || typeof w.executeJavaScript !== "function") return;
      let settled = false;
      void Promise.race([
        Promise.resolve(w.executeJavaScript("1+1")).then(() => { settled = true; }),
        new Promise((resolve) => window.setTimeout(() => resolve("timeout"), 8000)),
      ]).then(() => {
        if (!settled) {
          guestDeadStreakRef.current += 1;
          if (guestDeadStreakRef.current >= 3) {
            guestDeadStreakRef.current = 0;
            setWebviewEpoch((n) => n + 1);
          }
        } else {
          guestDeadStreakRef.current = 0;
        }
      });
    }, 20000);
    return () => window.clearInterval(timer);
  }, [running, src, webviewLoading]);
  // 09-22 端口无关 scope 通道:URL 参数只在首载一瞬可靠(ComfyUI SPA 打开
  // 工作流即改写丢参),引擎侧 localStorage 兜底又按 origin(=引擎端口)隔离
  // ——引擎端口漂移(实录 17000→17001→17002)后新 origin 的 my-scope 种子
  // 落不上,大模型模块侧栏被回落成「分镜阶段」。补第三通道:webview
  // useragent 尾缀 token,每次挂载必设、先于页面任何脚本可读、SPA 改写与
  // 引擎换口均不影响;引擎侧 theme.js myScope() 按 URL→UA→localStorage
  // 顺序解析(外部浏览器直访无尾缀,行为不变)。
  const embedUserAgent = myScope && typeof navigator !== "undefined"
    ? `${navigator.userAgent} MYStudioEmbed/1 myScope=${myScope}`
    : undefined;

  // 09-12 真跑根修:引擎就绪瞬(假→真)失效保鲜指纹并立即补跑一轮——冷启动
  // 窗口(视图先挂载、引擎后启动)跑过的保鲜把上传失败随指纹一起缓存,
  // 镜缩略/资产封面从此被短路跳过(资产卡恒字牌)。失效后 5s tick 也会
  // 兜底重传;这里主动补跑是抢在 autoOpen 打开画布前把文件备齐。
  const prevRunningRef = useRef(false);
  useEffect(() => {
    if (running && !prevRunningRef.current) {
      invalidateOverviewSyncForEngineStart();
      void syncStoryboardOverviewToLibrary({
        buildPayloads: () => {
          const flowNodes = stageFlowNodesRef.current;
          return flowNodes && flowNodes.length > 0
            ? mapProductionFlowNodesToStagePayloads(flowNodes, { liveSignals: stageFlowNodesRef.liveSignals })
            : buildStageNodePayloadFromState(useStudioStore.getState(), { liveSignals: stageFlowNodesRef.liveSignals });
        },
      }).catch(() => undefined);
    }
    prevRunningRef.current = running;
  }, [running, stageFlowNodesRef]);

  // 09-29 用户令「打开 ComfyUI 视图即确保引擎就绪」:进画布(两路挂载链任一:
  // 大模型沉浸视图 / 分镜制作画布)且引擎已装就绪未跑时,静默后台拉起引擎。
  // running 口径 0929 S2 根修后含令牌核验(后端 status:健康空令牌孤儿按未跑
  // 上报)——「仅开画布」即可触达收编/自愈机器,不再被纯 HTTP 健康探的假
  // running 挡住;令牌一致的正常在跑引擎照旧零重发(幂等闸不变)。
  // 防重复触发三道闸(hook 内实现,见 ensureServiceRunning):
  // ①本谓词挡已跑(!running)/在启(!isStartingService)/任务在途
  //   (activeJob running=install·update·reset 等)。后端 job 闸按类别去重
  //   (engine-start 在跑则复用既有 job;install/update/reset 各自类别自闸),
  //   跨类别并发并无「抢发必败」的全局单任务闸——双向时序由后端各自收敛,
  //   此谓词只省前端一发冗余请求与冗余 toast;
  // ②module 级单例 promise 挡跨实例并发(studio storyboard forceMount+imageWorkflow
  //   双画布=多 hook 实例)与视图重挂载(切 tab 即卸载重挂)+ StrictMode 双挂载;
  // ③手动停止闩(不过期,显式启动成功/重启 App 才解)与失败冷却(hook module
  //   顶共享态)。
  // status 未就位(null)时不发——挂载探测/有界重试拉到状态后本 effect 重跑补发。
  // 0930 画布周期轮询役:本 effect 不再只护挂载时点——上方 hook 调用以
  // 启动期 800ms、平时 5000ms 的挂载期状态轮询(module 级单 interval,
  // 仅画布开,设置页零变化):
  // ①引擎中途死:轮询把 serviceRunning 翻假 → 本 effect 谓词重评 → 静默
  //   ensure 自动复活(复用 start job 路由,幂等防抖三闸不变);
  // ②令牌自愈窗(停旧→新引擎就绪,数十秒):轮询继续,引擎回来 running 翻真,
  //   src 重建 webview 自动重连,用户无需重进视图(假→真过渡的保鲜补跑 effect
  //   同步触发,资产封面不再卡旧指纹);
  // ③用户显式停止(设置页 stopService 落 module 闩):轮询只观测不拉起——
  //   画布落到「已就绪」面板并保留手动启动按钮,直到用户显式启动或重启 App。
  useEffect(() => {
    // Q2 纯备胎不启动(1102 S6):远端生效期间跳过本机引擎拉起(含 install/
    // start 自动链)——远端模式下画布视图不碰本机引擎,本机仅由本地配置页维护。
    if (remoteActive || resolvedRemoteVersion !== remoteEngineVersion) return;
    if (!status?.installed || status.state !== "ready") return;
    if (running || isStartingService) return;
    if (activeJob?.state === "running") return;
    void ensureServiceRunning();
  }, [status, running, isStartingService, activeJob, ensureServiceRunning, remoteActive, resolvedRemoteVersion, remoteEngineVersion]);

  if (!hasBridge) {
    return <ComfyCanvasNoBridge />;
  }

  // 远端引擎接管(1102 R2):远端生效时本机引擎态(安装中/未装/未跑/状态未知)
  // 一概不再挡画布;远端探活不可达=诚实占位指引,绝不静默回落本机。
  if (remoteActive && !src) {
    return <ComfyCanvasRemotePending engineBase={engineBase} remoteProbing={remoteProbing} onRetest={() => setRemoteReady(false)} />;
  }

  // 安装进行中(job 活着)优先展示进度——此时状态查询可能被本地服务抖动挡住。
  // 1102 复核修:以下三处本机态面板均加 remoteActive 旁路——远端生效且 src
  // 就绪(远端探活 ok)时直渲远端 webview,本机「安装中/状态未知/未装」一概
  // 不再拦画布(「远端引擎接管」守卫段注释与 PRD 验收线「本机不跑不影响」的
  // 既定语义)。
  if (!remoteActive && installing) {
    return <ComfyCanvasInstalling progress={activeJob?.progress ?? 0} message={activeJob?.message ?? "下载中,体积较大请耐心等待"} />;
  }

  // 状态查询不到(sidecar 未起/刚死/网络抖动):是「未知」不是「未安装」——
  // 09-10 用户实弹报障:引擎已装却渲染「还没安装」,点安装还会被同一门禁挡住。
  // 自愈拉起在 useComfyEngineSettings(连续失败节流 prepare),这里只如实展示。
  if (!remoteActive && !status) {
    return <ComfyCanvasChecking />;
  }

  // 引擎未装/装了一半:手动一键安装(下载引擎源码+依赖,进度走 job)
  // (远端生效时旁路,见上方 installing 面板注释)
  if (!remoteActive && status && (status.state === "not-installed" || status.state === "needs-setup")) {
    return <ComfyCanvasNotInstalled state={status.state} onInstall={() => void installEngine()} />;
  }

  // 已就绪未跑:启动(冷启动含 torch 加载,走 job)
  if (!running) {
    return <ComfyCanvasNotRunning isStarting={isStartingService} onStart={() => void startService()} />;
  }

  // running 但生效 base 尚未解析回(local 模式挂载首拍的异步窗口):短暂确认
  // 态占位,不闪 about:blank webview。
  if (!src) {
    return <ComfyCanvasResolving />;
  }

  // 运行中:webview 加载引擎原生前端(独立进程)。
  // 09-10 用户裁定:状态条与功能按钮(存量迁移/刷新)整块退役——画布即全部,
  // 端口/说明不进布局;存量迁移入口仍在 ComfyCanvasSwap 头部条,刷新=重进页即重探。
  return (
    <div className="relative h-full w-full min-h-0 min-w-0" data-comfy-canvas-frame>
      {webviewLoading && <ComfyCanvasLoadingOverlay />}
      <div className="flex h-full w-full min-h-0 min-w-0 flex-col" data-comfy-canvas-live>
        <webview
        key={webviewEpoch}
        ref={attachWebview}
        src={src ?? "about:blank"}
        // 09-12 模块分离(用户裁定):大模型模块用独立持久会话——ComfyUI
        // 前端从 localStorage(activePath+草稿)恢复上一次画布,默认会话会把
        // 工作流模块的分镜顶签/画布串进大模型模块。独立 partition 后各模块
        // 各记各的会话;workflow 域(studio 两挂载点)不设=默认会话,存量零迁移。
        partition={myScope === "models" ? "persist:my-comfy-models" : undefined}
        // 09-22 端口无关 scope 通道(UA 尾缀):见上方 embedUserAgent 注释
        useragent={embedUserAgent}
        className="h-full w-full flex-1"
        // 独立进程渲染;禁弹窗(09-10 类型收紧:布尔字面量,React 会序列化为属性)
        allowpopups={false}
        data-comfy-canvas-webview
      />
      </div>
    </div>
  );
}
