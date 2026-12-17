import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { ManualsTab } from "./ManualsTab";
import { NovelTab } from "./NovelTab";
import { ScriptTab } from "./ScriptTab";
import { WorkbenchTab } from "./WorkbenchTab";
import { ScriptAssetManagementTab } from "./ScriptAssetManagementTab";
import { ComfyCanvasSwap } from "../comfyui/comfy-canvas/ComfyCanvasSwap";
import { prewarmComfyEngine } from "../settings/comfy-engine/useComfyEngineSettings";
import { useStudioViewModel } from "./useStudioViewModel";
import { useCanvasStageExit } from "./workflow-stage/useCanvasStageExit";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useEditingStore } from "@/stores/editing/editing-store";
import { toast } from "sonner";
import { importDaoyanChapterVideos } from "@/lib/comfyui/storyboard/daoyan-video-import";
import { importH3OrphanVideos, scanH3OrphanVideos } from "@/lib/comfyui/h3/h3-orphan-importer";
import { landFireArchiveH3Videos, pairFireArchiveH3Videos } from "@/lib/comfyui/h3/h3-shot-landing";
import { getProjectFilesBridge } from "@/lib/bridge/project-files";
import { buildProjectFileUrl, parseProjectFileUrl } from "@/lib/upscale/project-file-url";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useStoryboardH3VideoHostStore } from "@/stores/studio/storyboard-h3-video-host-store";
import type { ImageWorkflowOpenContext, StoryboardItem } from "@/types/studio";
import { buildStoryboardItemOpenContext } from "./storyboard-open-context";
import { saveVideoFramesAsKeyframes } from "@/lib/comfyui/storyboard/shot-keyframe-extraction";
import { ShotImageCompareDialog, ShotVideoCompareDialog } from "./shot-compare-dialogs";
import { NodeDocViewer } from "./NodeDocViewer";
import { ScriptEditorDialog } from "./ScriptEditorDialog";
import { useStoryboardBatchGeneration } from "./image-workflow/use-storyboard-batch-generation";
import { useStoryboardH3VideoBatch } from "./image-workflow/use-storyboard-h3-video-batch";
import { useStoryboardAssetBinding } from "./use-storyboard-asset-binding";
import { useChapterPipelineOrchestrator } from "./useChapterPipelineOrchestrator";
// 1201 第三期 T2(R6):画布内图片人审钩——取件(sidecar 暂存)/分镜图源判据/读盘字节
import { comfySidecarRequest } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import { storyboardImageSource } from "@/lib/studio/storyboard-image-review-gate";
import { readStoryboardImageB64 } from "@/lib/comfyui/storyboard/storyboard-overview-sync";
// F-8(1202 晚整改):人审钩体与文档保存钩体抽到 canvas-stage-hooks(取件→校验→读盘→写入口 /
// 取件→校验项目章→三型保存管线;依赖全可注入;人审写入口由本件注入)
import { runCanvasStageDocSave, runCanvasStoryboardReview } from "./canvas-stage-hooks";
// 1210 第五期第二段(WP-3):画布「章节音频」面板与单镜详情音频区的宿主钩(九个回调加两个取数回调)
import { useCanvasAudioActions } from "./useCanvasAudioActions";

function prewarmCanvasStage(stage: string) {
  if (stage !== "storyboard" && stage !== "imageWorkflow") return;
  // 与阶段切换同读点击当时的手册门禁,被拒的跳转不抢启引擎。
  const config = useStudioStore.getState().workflowConfig;
  if (config.visualManualId && config.directorManualId) void prewarmComfyEngine();
}

export function StudioView() {
  const viewModel = useStudioViewModel();
  const { handleStageChange, openAssetImageWorkflow } = viewModel;
  const enterStage = useCallback((stage: string) => {
    prewarmCanvasStage(stage);
    handleStageChange(stage);
  }, [handleStageChange]);
  const enterImageWorkflow = useCallback((context: ImageWorkflowOpenContext) => {
    prewarmCanvasStage("imageWorkflow");
    openAssetImageWorkflow(context);
  }, [openAssetImageWorkflow]);
  // 1203 成片役后续·问题③:画布占位页(引擎未起等)的返回入口——回上一个非画布阶段;
  // 手册门禁没过时回「风格与导演」(门禁只放行它,保证出得去)。去向判据在 useCanvasStageExit。
  const exitCanvasStage = useCanvasStageExit(viewModel.activeWorkflowTab, viewModel.handleStageChange);
  // 第四期 P5a:onEditingUpdated → rehydrate 订阅迁到宿主侧常驻(原在
  // NativeRemotionStudioHost.tsx:42-48,只随旧页 Studio 区块挂载)——画布内
  // Remotion Studio(P5a)编辑后,宿主在此常驻重水合,面板在哪个 tab 都同步。
  useEffect(() => {
    if (!window.remotionStudio?.onEditingUpdated) return;
    return window.remotionStudio.onEditingUpdated((event) => {
      if (event.projectId !== viewModel.projectId || event.chapterId !== viewModel.productionEpisodeId) return;
      void useEditingStore.persist.rehydrate();
    });
  }, [viewModel.projectId, viewModel.productionEpisodeId]);
  // 1201 第三期 T2(R6;C11/1126 令):图片级人审唯一写入口(与旧页 WorkbenchTab 同一入口,
  // 一致性由同一 store 保证)。本组件内只在下方桥动作钩 onStoryboardReview 里调用。
  const reviewStoryboardImage = useStudioStore((state) => state.reviewStoryboardImage);
  // 1201 第三期 T3:文档保存管线的落库入口(视图模型只透出 saveAgentWorkData;与 App 编辑器
  // 同一 store 动作 saveScriptPlan)
  const saveScriptPlan = useStudioStore((state) => state.saveScriptPlan);
  // 文档弹窗(09-13:环节节点「全文」按钮 → NodeDocViewer 老控件重新接线)
  const [docNodeId, setDocNodeId] = useState<string | null>(null);
  // 1217(1216 收尾档 §10 T3):「进入图工作流」要开的单镜——切到画布阶段后由画布消费一次;
  // 离开画布阶段即清,避免下次进入拿着旧镜重开。
  const [imageWorkflowShotId, setImageWorkflowShotId] = useState<string>();
  useEffect(() => {
    if (viewModel.activeWorkflowTab !== "imageWorkflow") setImageWorkflowShotId(undefined);
  }, [viewModel.activeWorkflowTab]);
  const docNode = docNodeId
    ? viewModel.productionFlowNodes.find((n) => n.id === docNodeId)
    : undefined;
  const storyboardBatch = useStoryboardBatchGeneration({
    storyboards: viewModel.chapterStoryboards,
    projectName: viewModel.projectName,
  });
  // H3 出片批量(10-27 双通道通道B;hook 内部自带防休眠/断点续跑/回收轮询)
  const storyboardH3VideoBatch = useStoryboardH3VideoBatch({
    storyboards: viewModel.chapterStoryboards,
  });
  // 1130 音频参考驱动开关(单镜音频参考物料 T4):缺省关=现行为零变;开启后出视频
  // 逐镜按分镜表自动配置配音物料(张嘴镜喂 AudioLock 声线克隆,画外镜走 mixed 档)。
  const [h3AudioRefDrive, setH3AudioRefDrive] = useState(false);
  // 1207 提示词扩写开关(单镜 H3 出片前过 Gemma4 扩写器):缺省开(1209 用户令「默认打开扩写」;
  //  同一状态也是画布「单镜视频生产」节点「更多」菜单里那一项的宿主值,要关在那边拨)。
  //  1209 起值住宿主开关仓:制作台页的单镜重生成按钮读同一个值(只放内存,不落盘)。
  const h3PromptExtend = useStoryboardH3VideoHostStore((store) => store.promptExtend);
  const setH3PromptExtend = useStoryboardH3VideoHostStore((store) => store.setPromptExtend);
  const liveSignals = { imageBatchRunning: storyboardBatch.state.running,
    h3VideoBatchRunning: storyboardH3VideoBatch.state.running, audioRefDrive: h3AudioRefDrive,
    promptExtend: h3PromptExtend };
  // 导演台 p3 视频导入(1115 实弹 FR,App 侧):引擎 /my_daoyan/chapter_videos 清单
  // →逐镜下载 exports/{章}/{镜}/daoyan-p3.mp4 →候选先落(1201 候选门:登记待审
  // 候选+机检,在役零写,人审通过才提升);
  // unmatched 不落库只报告(D-1:章自动视频 continuityPolicy=required,自动新增
  // 无 continuityState 的分镜会毒化整章编译)。最小面:busy+run 两个键。
  const [daoyanImportBusy, setDaoyanImportBusy] = useState(false);
  const daoyanImport = useMemo(
    () => ({
      busy: daoyanImportBusy,
      run: () => {
        if (daoyanImportBusy) return;
        const projectId = viewModel.projectId;
        const chapterId = viewModel.productionEpisodeId;
        if (!projectId || !chapterId) {
          toast.error("请先打开项目并选择生产章节,再导入导演台视频");
          return;
        }
        setDaoyanImportBusy(true);
        void importDaoyanChapterVideos({
          chapterId,
          projectId,
          storyboards: viewModel.chapterStoryboards,
        })
          .then((result) => {
            const summary = [`已登记待审 ${result.updated} 镜`];
            if (result.unchanged > 0) summary.push(`${result.unchanged} 镜同片已跳过`);
            if (result.skippedUnmatched.length > 0) {
              summary.push(
                `${result.skippedUnmatched.length} 个引擎片未匹配本章分镜(${result.skippedUnmatched
                  .map((row) => row.segId)
                  .slice(0, 3)
                  .join("、")}${result.skippedUnmatched.length > 3 ? "等" : ""})`,
              );
            }
            if (result.failed.length > 0) summary.push(`${result.failed.length} 镜失败`);
            if (result.failed.length > 0) toast.warning(`导演台视频导入:${summary.join(",")}`);
            else {
              toast.success(`导演台视频导入:${summary.join(",")}`);
              toast.info("新片先落待审候选:请走工作台「视频人审」区逐镜通过后才入章成片(驳回后可重导)");
            }
          })
          .catch((error: unknown) => {
            toast.error(`导演台视频导入失败:${error instanceof Error ? error.message : String(error)}`);
          })
          .finally(() => setDaoyanImportBusy(false));
      },
    }),
    [daoyanImportBusy, viewModel.projectId, viewModel.productionEpisodeId, viewModel.chapterStoryboards],
  );
  // 分镜素材自动绑定(10-11 批4):面板按钮+例外清单注入
  const storyboardAssetBinding = useStoryboardAssetBinding(viewModel.chapterStoryboards);
  // H3 盘上孤儿导入/存量回流(1120 分镜面板退役迁引擎,原面板两钮的宿主落点;
  // 节点按钮形态=单步直做,结果 toast 报告——候选挂载非破坏,面板两步确认降级)
  const [h3ImportBusy, setH3ImportBusy] = useState(false);
  const h3OrphanTools = useMemo(
    () => ({
      busy: h3ImportBusy,
      importOrphans: () => {
        if (h3ImportBusy) return;
        const projectId = viewModel.projectId;
        if (!projectId) {
          toast.error("请先打开回写目标项目");
          return;
        }
        setH3ImportBusy(true);
        void (async () => {
          try {
            const result = await scanH3OrphanVideos({ projectId, storyboards: viewModel.chapterStoryboards });
            if (result.unmatched.length > 0) {
              toast.info(`另有 ${result.unmatched.length} 组已出的 H3 视频不属于本章分镜,未导入`);
            }
            const files = result.reports.flatMap((report) => report.orphans);
            if (files.length === 0) {
              toast.info("没有已出但还没挂到分镜上的 H3 视频");
              return;
            }
            const { imported, skipped } = await importH3OrphanVideos({ projectId, storyboards: viewModel.chapterStoryboards, files });
            toast.success(
              `已导入 ${imported} 条 H3 视频为候选(未逐一验播)` + (skipped > 0 ? `,跳过 ${skipped} 条` : ""),
            );
          } catch (error) {
            toast.error(error instanceof Error ? error.message : String(error));
          } finally {
            setH3ImportBusy(false);
          }
        })();
      },
      // F2⑤ 存量回流:媒体库未挂载远端批量片按镜序↔入库序 1:1 配对挂载
      // (条数不等零挂,宁缺勿错;与面板原实现同链)
      archiveBackfill: () => {
        if (h3ImportBusy) return;
        const projectId = viewModel.projectId;
        if (!projectId) {
          toast.error("请先打开回写目标项目");
          return;
        }
        setH3ImportBusy(true);
        void (async () => {
          try {
            const bridge = getProjectFilesBridge();
            if (!bridge) throw new Error("项目文件桥不可用(把 H3 视频挂回分镜只能在桌面应用里做)");
            const reply = await bridge.list({ projectId, relativePath: "media/ai-video" });
            if (!reply.success) throw new Error(reply.error ?? "媒体库视频目录列举失败");
            const mountedRelPaths = new Set(
              useStudioStore
                .getState()
                .videoCandidates.filter((entry) => entry.provider === "h3-comfyui" && typeof entry.filePath === "string")
                .map((entry) => parseProjectFileUrl(entry.filePath as string)?.relativePath)
                .filter((value): value is string => typeof value === "string"),
            );
            const entries = (reply.files ?? [])
              .map((listed) => `media/ai-video/${listed.replace(/\\/g, "/")}`)
              .filter((rel) => {
                const name = rel.split("/").pop() ?? "";
                return /^(full|ambient)_/.test(name) && /\.(mp4|webm|mov|mkv)$/.test(name) && !mountedRelPaths.has(rel);
              })
              .map((rel) => ({ name: rel.split("/").pop() as string, url: buildProjectFileUrl(projectId, rel) }));
            const pendingShots = viewModel.chapterStoryboards.filter((item) => item.mediaRef?.kind !== "video");
            const pairing = pairFireArchiveH3Videos(pendingShots, entries);
            if (pairing.countMismatch || pairing.pairs.length === 0) {
              toast.info(
                `没有挂回:媒体库里还没挂到分镜上的视频(${entries.length} 条)与待挂的分镜(${pendingShots.length} 镜)条数对不上,不硬配`,
              );
              return;
            }
            const { landed, report } = await landFireArchiveH3Videos(pairing.pairs);
            const mismatched = report.filter((entry) => entry.status === "policy-mismatch").length;
            const already = report.filter((entry) => entry.status === "already-video").length;
            toast.success(
              `已把 ${landed} 镜挂回分镜` +
                (mismatched > 0 ? `,${mismatched} 镜条件不符跳过` : "") +
                (already > 0 ? `,${already} 镜本来就有视频` : ""),
            );
          } catch (error) {
            toast.error(error instanceof Error ? error.message : String(error));
          } finally {
            setH3ImportBusy(false);
          }
        })();
      },
    }),
    [h3ImportBusy, viewModel.projectId, viewModel.chapterStoryboards],
  );
  // 版本对局部态(1120 单镜动作面迁宿主:引擎 shot-detail 对比钮唤起,
  // 挂点随面板退役迁 StudioView)
  const videoCandidates = useStudioStore((state) => state.videoCandidates);
  const [framesCompareShotId, setFramesCompareShotId] = useState<string | null>(null);
  const [videoCompareShotId, setVideoCompareShotId] = useState<string | null>(null);
  // 1125 章验收横幅联动:画布就绪态(分镜页 ComfyCanvasSwap 上抛;null=尚未探明)。
  // false=引擎不可达空态在屏——横幅不渲染,防无上下文孤儿浮条。
  const orderedStoryboards = useMemo(
    () => viewModel.chapterStoryboards.slice().sort((a, b) => a.index - b.index),
    [viewModel.chapterStoryboards],
  );
  const framesCompareShot = framesCompareShotId ? orderedStoryboards.find((item) => item.id === framesCompareShotId) : undefined;
  const videoCompareShot = videoCompareShotId ? orderedStoryboards.find((item) => item.id === videoCompareShotId) : undefined;
  // 章级流水线(10-11 批5):串资产→衍生→绑定;挂载即重启重算(断点续跑);
  // 触发=事件分析完成(本章)或手动;章验收卡横幅落分镜面板
  const chapterPipeline = useChapterPipelineOrchestrator({
    chapterId: viewModel.productionEpisodeId,
    projectId: viewModel.projectId,
    visualManualId: viewModel.workflowConfig.visualManualId,
    storyboards: viewModel.chapterStoryboards,
  });
  // 1210 第五期第二段(WP-3):画布「章节音频」面板与单镜详情音频区的宿主钩——状态与在途锁住 ref,
  // 两个取数回调由画布的 5 秒 tick 同步现取、随快照下发(画布侧读 audio 块定键灰不灰)。
  // 本钩只经桥动作消费映射触达(ComfyCanvasStudio handlerFor),无轮询 / 定时 / 自动调用路径。
  const canvasAudio = useCanvasAudioActions({ projectId: viewModel.projectId, chapterId: viewModel.productionEpisodeId });
  // 漫影侧栏制作动作宿主侧(09-11 旧画布功能迁移收口):运行中防重入
  const sidebarActions = {
    onGenerateImages: () => {
      if (!storyboardBatch.state.running) storyboardBatch.start();
    },
    // 1120 单镜重出桥宿主侧(generate-shot-image,note=shotId):面板退役迁移的
    // 单镜出口补齐——detail.js 动作面「重出本镜」与本地队列提交同路(批量钩
    // onlyShotId 收敛队列到单镜,该镜 force 语义重出,当前画面入库为历史版本)。
    onGenerateShotImage: (shotId?: string) => {
      const id = (shotId ?? "").trim();
      if (!id) return;
      if (!storyboardBatch.state.running) storyboardBatch.start({ onlyShotId: id });
      else toast.info("本轮批量出图进行中,等它结束再重出单镜"); // 1125 L4:批量在跑时不再静默吞掉单镜重出
    },
    onGenerateVideos: () => {
      if (!viewModel.chapterAutoVideoRunning) void viewModel.handleRunChapterAutoVideo();
    },
    // 09-12 功能完备(用户终裁:节点功能要像之前):老画布环节动作回流——
    // 付费生成先过桥入口 startPaidGenerationFromBridge 判锁(1206 R-A 防连点),再进
    // 老画布同款派发器 handleProductionNodeAction;重建轨道照旧直接派发;
    // note=补充要求(09-12 B1:userInstruction 语义,老画布输入框等价)
    onGenerateDirectorPlan: (note?: string) => {
      viewModel.startPaidGenerationFromBridge({
        id: "generate-director-plan",
        label: "生成导演规划",
        targetStage: "storyboard",
        userInstruction: note ?? "",
      });
    },
    onGenerateStoryboardTable: (note?: string) => {
      viewModel.startPaidGenerationFromBridge({
        id: "generate-storyboard-table",
        label: "生成分镜表",
        targetStage: "storyboard",
        userInstruction: note ?? "",
      });
    },
    onRebuildWorkbenchTracks: () => {
      void viewModel.handleProductionNodeAction({
        id: "rebuild-workbench-tracks",
        label: "重建视频轨道",
        targetStage: "workbench",
      });
    },
    // 09-13 用户裁定:节点「全文/编辑」回流——老画布文档弹窗(NodeDocViewer
    // +编辑器状态机)重新接线;note=环节 key。
    // 阶段直达型=「详情」:衍生资产→剧本资产阶段;其余型开 NodeDocViewer 全文弹窗。
    // 1120 面板退役:storyboard/storyboardTable/remotionProduction 三型「详情」
    // 兜底回分镜画布(引擎侧已本地开 shot-detail/workbench 浮层不过桥,此分支
    // 仅兜底;原 storyboardPanel 指向随页摘除)
    onViewNodeDoc: (stageKey: string) => {
      if (stageKey === "assets") {
        viewModel.handleStageChange("assets");
        return;
      }
      if (stageKey === "storyboard" || stageKey === "storyboardTable") {
        enterStage("storyboard");
        return;
      }
      // 工作台→视频工作台页;单镜生产→回分镜画布(引擎详情浮层本地承载)
      if (stageKey === "workbench") {
        viewModel.handleStageChange("workbench");
        return;
      }
      if (stageKey === "remotionProduction") {
        enterStage("storyboard");
        return;
      }
      setDocNodeId(stageKey);
    },
    onEditNodeDoc: (stageKey: string) => {
      viewModel.openNodeEditor(stageKey as Parameters<typeof viewModel.openNodeEditor>[0]);
    },
    // 09-13 用户裁定:衍生资产节点「抽取资产」——老剧本资产页 AssetsTab
    // 同款钩子(handleEntityExtraction,当前生产章)
    onExtractAssets: () => {
      void viewModel.handleEntityExtraction(viewModel.productionEpisodeId);
    },
    // 1120 分镜面板退役迁引擎:面板批量动作全量回流为节点按钮(hook 本就在
    // StudioView,零搬家——此处只是补触发面)
    onGenerateImagesForce: () => {
      storyboardBatch.start({ forceRegenerate: true });
    },
    onGenerateImagesStop: () => {
      // 常驻钮+运行态不在载荷:非运行态点击 toast 不动作(hook stop 本身幂等)
      if (storyboardBatch.state.running) storyboardBatch.stop();
      else toast.info("批量生图未在运行");
    },
    onH3Start: (tier: string) => {
      storyboardH3VideoBatch.start({ tier: tier === "480p" ? "480p" : "960p", audioRefDrive: h3AudioRefDrive,
        promptExtend: h3PromptExtend });
    },
    onH3AudioRefDriveToggle: (value: boolean) => {
      // 「音频参考驱动」开关(缺省关):仅改本轮派发载荷,不动 store 不持久
      setH3AudioRefDrive(value);
    },
    onH3PromptExtendToggle: (value: boolean) => {
      // 「提示词扩写」开关(缺省开,1209):只改本轮派发载荷,不落盘;制作台的重生成按钮读同一个值
      setH3PromptExtend(value);
    },
    onH3Stop: () => {
      if (storyboardH3VideoBatch.state.running) storyboardH3VideoBatch.stop();
      else toast.info("出片未在运行");
    },
    onH3ImportOrphans: () => {
      h3OrphanTools.importOrphans();
    },
    onH3ArchiveBackfill: () => {
      h3OrphanTools.archiveBackfill();
    },
    // 宿主侧幂等:无成品 finalPath 时提示先合成(handleOpenFinalVideo 自身静默)
    onOpenFinalVideo: () => {
      if (!viewModel.chapterAutoVideoStatus?.finalPath) {
        toast.info("暂无预看成片:请先在后期制作工作台「导出成片」;分镜视频还没出齐的,也可以在单镜视频生产节点点「更多 › 生成视频草稿」。");
        return;
      }
      void viewModel.handleOpenFinalVideo();
    },
    onDaoyanImport: () => {
      daoyanImport.run();
    },
    onChapterPipelineStart: () => {
      chapterPipeline.start();
    },
    onAutoBindAssets: () => {
      storyboardAssetBinding.start();
    },
    // 1120 单镜动作面(引擎 shot-detail 浮层):note=shotId 编码
    onOpenShotImage: (shotId: string) => {
      const shot = viewModel.chapterStoryboards.find((item) => item.id === shotId);
      if (!shot) {
        toast.error(`镜 ${shotId} 不在当前章分镜(章/分片换代?请重开工作流)`);
        return;
      }
      // sourceStage 归一 storyboard(原面板写 storyboardPanel):回跳落分镜画布
      // 1217:把这一镜交给画布阶段——批6 换壳后上下文只设不读,这里显式带上镜号,
      // 画布就绪后打开本镜图片工作流(模板 + 成图回写节点,见 comfy-canvas-open-workflow)
      setImageWorkflowShotId(shotId);
      enterImageWorkflow({
        ...buildStoryboardItemOpenContext(shot),
        sourceStage: "storyboard",
        sourceStageLabel: "分镜画布",
      });
    },
    // 1201 第三期 T2(R6):画布内图片人审写路的宿主半边。链路=用户本人在画布详情浮层
    // 点「通过/驳回」→ 页面暂存结构化载荷(/comfy/bridge/stage/review)→ 桥动作
    // storyboard-review(note=saveId)→ 本钩:取件 → 校验项目/章/镜与当前一致 → 读分镜图源
    // (storyboardImageSource,与人审门同一判据)存盘字节 → reviewStoryboardImage(指纹=存盘
    // 原图字节,不是画布缩略图)。本钩只经桥动作消费映射触达(ComfyCanvasStudio
    // handlerFor),无轮询/定时/订阅/自动调用路径——仅用户本人点击生效;调用方白名单
    // 测试钉在 ComfyCanvasStudio.test.tsx。
    // F-8(1202 晚整改):钩体抽成可注入函数 runCanvasStoryboardReview(取件/校验/读盘/写入
    // 全可注入;行为例=异项目章拒/镜不在章拒/参数一致见 canvas-stage-hooks.test.ts)。写入口
    // 在此以回调注入——本件仍是该写入口在画布侧的唯一调用点。
    onStoryboardReview: async (saveId: string) => {
      await runCanvasStoryboardReview({
        saveId,
        request: comfySidecarRequest,
        projectId: viewModel.projectId ?? "",
        episodeId: viewModel.productionEpisodeId,
        storyboards: viewModel.chapterStoryboards,
        imageSource: storyboardImageSource,
        readImage: readStoryboardImageB64,
        write: (shotId, review) => reviewStoryboardImage(shotId, review),
      });
    },
    // 1201 第三期 T3(R7;U-P8①):画布内文档编辑保存的宿主半边。链路=用户在画布编辑浮层点
    // 「保存」→ 页面暂存 {stageKey,text}(/comfy/bridge/stage/doc;文档全文必超 note 2000 字上限)
    // → 桥动作 stage-doc-save(note=saveId)→ 本钩:取件(取件即吊销=暂存件是唯一中间面,零 App
    // 之外的写入)→ 校验项目/章与当前一致 → 既有三型保存管线 saveWorkflowNodeDocument(与 App
    // 编辑浮层 ScriptEditorDialog 同一函数:scriptPlan 结构审计不过即拦、分镜表校验不过禁存;
    // 拒绝原因=Error.message 经动作结果环原样回显画布,不静默)。
    // F-8(1202 晚整改):钩体抽到 canvas-stage-hooks.runCanvasStageDocSave(可注入=有行为例);
    // 本钩只做接线:取件路由、身份校验、保存管线全在抽出件内。
    onStageDocSave: async (saveId: string) => {
      await runCanvasStageDocSave({
        saveId,
        request: comfySidecarRequest,
        projectId: viewModel.projectId ?? "",
        productionEpisodeId: viewModel.productionEpisodeId,
        saveAgentWorkData: viewModel.saveAgentWorkData,
        saveScriptPlan,
      });
    },
    onCompareFrames: (shotId: string) => {
      setFramesCompareShotId(shotId);
    },
    onCompareVideo: (shotId: string) => {
      setVideoCompareShotId(shotId);
    },
    onKeyframeExtract: (note: string) => {
      // note=shotId|single|<ts> / shotId|uniform|<count>(面板截帧语义同款)
      const [shotId, modeKind, arg] = note.split("|");
      const shot = viewModel.chapterStoryboards.find((item) => item.id === shotId);
      if (!shot) {
        toast.error(`镜 ${shotId} 不在当前章分镜,无法抽帧`);
        return;
      }
      const mode = modeKind === "uniform"
        ? { kind: "uniform" as const, count: (Number(arg) || 3) as 3 | 5 | 9 }
        : { kind: "single" as const, timestampS: Number(arg) || 0 };
      void (async () => {
        const result = await saveVideoFramesAsKeyframes({ projectId: viewModel.projectId, storyboard: shot, mode });
        if (result.ok) toast.success(mode.kind === "single" ? "已存为关键帧" : "已抽帧,本镜关键帧已更新");
        else toast.warning(result.message ?? "抽帧失败");
      })();
    },
    onSetAudioMix: (note: string) => {
      // note=shotId|value(直写 store,章编译音轨同源)
      const [shotId, value] = note.split("|");
      if (!shotId || !value) return;
      useStudioStore.getState().updateStoryboard(shotId, { audioMix: value as StoryboardItem["audioMix"] });
    },
    // 1210 第五期第二段(WP-3):画布章节音频面板与单镜详情音频区——九个回调加两个取数回调,钩体与
    // 写入都在 useCanvasAudioActions / canvas-audio-hooks / chapter-audio-io(与旧页同一个保存函数)。
    // 钩抛出的可读原因经动作结果环回画布(消费器 await handler 那里接住)。
    onChapterAudioImport: canvasAudio.onChapterAudioImport,
    onChapterAudioGenerate: canvasAudio.onChapterAudioGenerate,
    onChapterAudioBindBatch: canvasAudio.onChapterAudioBindBatch,
    onChapterAudioUpdate: canvasAudio.onChapterAudioUpdate,
    onChapterAudioDiscardBatch: canvasAudio.onChapterAudioDiscardBatch,
    onChapterAudioRefreshAssets: canvasAudio.onChapterAudioRefreshAssets,
    onShotSfxImport: canvasAudio.onShotSfxImport,
    onShotSfxGenerate: canvasAudio.onShotSfxGenerate,
    onShotQueueAction: canvasAudio.onShotQueueAction,
    getChapterAudioPanelState: canvasAudio.getChapterAudioPanelState,
    getShotAudioFields: canvasAudio.getShotAudioFields,
  };

  return (
    <div className="studio-workspace studio-workspace-workflow h-full bg-panel">
      <Tabs
        value={viewModel.activeWorkflowTab}
        onValueChange={enterStage}
        className="flex h-full flex-col"
      >
      {/* 09-10 终裁:唯一悬浮球上提至 Layout 应用层(全视图在场),
          本视图不再单独挂球 */}
      <ScrollArea className="h-full min-h-0 flex-1 scrollbar-hidden">
          {/* 画布阶段(分镜制作/分镜画布)去内边距贴边全屏;内容阶段保留 p-5;
              app-shell-atmosphere-surface:深色下保持透明,让工作区氛围底透上来
              (1207 把 .dark .bg-background 透明规则收窄到这个标记类,包层漏迁成了不透明 sheet) */}
          <div
            className={`flex h-full min-h-0 flex-col bg-background app-shell-atmosphere-surface ${
              viewModel.activeWorkflowTab === "storyboard" || viewModel.activeWorkflowTab === "imageWorkflow" ? "p-0" : "p-5"
            }`}
          >
            <TabsContent value="novel" className="m-0">
              <NovelTab
                novelDraft={viewModel.novelDraft}
                setNovelDraft={viewModel.setNovelDraft}
                handleNovelFile={viewModel.handleNovelFile}
                appendNovelText={viewModel.appendNovelText}
                replaceNovelText={viewModel.replaceNovelText}
                novelChapters={viewModel.novelChapters}
                updateNovelChapter={viewModel.updateNovelChapter}
                onEnsureChapterBody={viewModel.ensureNovelChapterBody}
                analyzeEvents={viewModel.handleNovelEventAnalysis}
                sourceBible={viewModel.sourceBible}
                saveSourceBible={viewModel.saveSourceBible}
                generateBibleDraft={viewModel.generateSourceBibleDraft}
              />
            </TabsContent>

            <TabsContent value="manuals" className="m-0">
              <ManualsTab
                workflowConfig={viewModel.workflowConfig}
                setWorkflowConfig={viewModel.setWorkflowConfig}
                manualCatalog={viewModel.manualCatalog}
              />
            </TabsContent>

            <TabsContent value="script" className="m-0">
              <ScriptTab
                novelChapters={viewModel.novelChapters}
                agentWorkData={viewModel.agentWorkData}
                saveAgentWorkData={viewModel.saveAgentWorkData}
                runStage={viewModel.handleScriptStage}
                runReview={viewModel.handleStageReview}
                previewStageUserMessage={viewModel.previewStageUserMessage}
                manualContext={viewModel.scriptStyleSummary}
                directorContext={viewModel.scriptDirectorContext}
                styleSummary={viewModel.scriptStyleSummary}
                scriptStreaming={viewModel.scriptStreaming}
              />
            </TabsContent>

            <TabsContent value="assets" className="m-0">
              <ScriptAssetManagementTab
                novelChapters={viewModel.novelChapters}
                agentWorkData={viewModel.agentWorkData}
                entityExtractions={viewModel.entityExtractions}
                extractAssets={viewModel.handleEntityExtraction}
                updateExtraction={viewModel.saveEntityExtraction}
                productionEpisodeId={viewModel.productionEpisodeId}
                scriptPlanCount={viewModel.scriptPlanCount}
                hasSeriesBible={viewModel.hasSeriesBible}
                derivationNode={viewModel.productionFlowNodes.find(
                  (n) => n.previewKind === "asset-derivation",
                )}
                onOpenAssetImageWorkflow={enterImageWorkflow}
              />
            </TabsContent>

            <TabsContent
              value="storyboard"
              forceMount
              className="m-0 min-h-0 flex-1 data-[state=active]:flex data-[state=inactive]:hidden"
            >
              <div className="flex h-full min-h-0 flex-1 flex-col">
                {/* 1126 用户裁定:画布页顶横幅整体摘除(「这不是还有横幅吗?」——
                    要的是它不在那儿,不是挪位置)。章验收状态与待办入口仍在
                    任务中心悬浮球(OrbTasksSection:已过期 N 项/重跑章流水线)
                    与生产流节点(1126 节点验收化:衍生资产/分镜面板节点 metrics+
                    warning),信息不丢;组件本体已删(ChapterAcceptanceBanner)。 */}
                {/* 09-10 用户裁定:进入工作流阶段即展示本章分镜总览(分镜内容优先);
                    09-11 补裁定:漫影侧栏按模块分内容,工作流模块默认「分镜」页签 */}
                <ComfyCanvasSwap autoOpenOverview myScope="workflow" sidebarActions={sidebarActions} stageFlowNodes={viewModel.productionFlowNodes} liveSignals={liveSignals} h3AudioRefDrive={h3AudioRefDrive} onExitCanvas={exitCanvasStage} />
              </div>
            </TabsContent>

            <TabsContent
              value="imageWorkflow"
              className="m-0 min-h-0 flex-1"
            >
              {/* 分镜画布(资产/单镜图编辑)=分镜生产语境,漫影侧栏默认「分镜」页签 */}
              <ComfyCanvasSwap myScope="workflow" sidebarActions={sidebarActions} stageFlowNodes={viewModel.productionFlowNodes} liveSignals={liveSignals} h3AudioRefDrive={h3AudioRefDrive} onExitCanvas={exitCanvasStage} openShotImage={imageWorkflowShotId} onOpenShotImageOpened={() => setImageWorkflowShotId(undefined)} />
            </TabsContent>

            <TabsContent value="workbench" className="m-0">
              <WorkbenchTab
                projectId={viewModel.projectId}
                projectName={viewModel.projectName}
                episodeId={viewModel.productionEpisodeId}
                directorPlan={viewModel.directorPlan}
                aspectRatio={viewModel.aspectRatio}
                storyboards={viewModel.chapterStoryboards}
                remotionShotSlots={viewModel.remotionShotSlots ?? []}
                onBackToCanvas={() => enterStage("storyboard")}
              />
            </TabsContent>

          </div>
        </ScrollArea>
      </Tabs>
      {docNode ? (
        <NodeDocViewer
          node={docNode}
          onClose={() => setDocNodeId(null)}
          onEdit={(id) => {
            setDocNodeId(null);
            viewModel.openNodeEditor(id);
          }}
          onEnterStage={(id) => {
            const target = viewModel.productionFlowNodes.find((n) => n.id === id)?.targetStage;
            if (target) enterStage(target);
          }}
        />
      ) : null}
      {/* 1120 单镜动作面:版本对对话框挂点(引擎 shot-detail 对比钮唤起) */}
      {framesCompareShot ? (
        <ShotImageCompareDialog
          storyboard={framesCompareShot}
          open
          onClose={() => setFramesCompareShotId(null)}
        />
      ) : null}
      {videoCompareShot ? (
        <ShotVideoCompareDialog
          projectId={viewModel.projectId ?? undefined}
          storyboard={videoCompareShot}
          candidates={videoCandidates}
          open
          onClose={() => setVideoCompareShotId(null)}
        />
      ) : null}
      {viewModel.editingWorkflowNodeId && viewModel.workflowNodeEditWritable ? (
        <ScriptEditorDialog
          open
          title={viewModel.workflowNodeEditTitle}
          value={viewModel.workflowNodeDraft}
          onOpenChange={(open) => { if (!open) viewModel.closeNodeEditor(); }}
          onChange={viewModel.setWorkflowNodeDraft}
          onCancel={viewModel.closeNodeEditor}
          onSave={viewModel.saveWorkflowNodeEdit}
        />
      ) : null}
    </div>
  );
}
