import { daojieDurationOverageNote, isDaojieAdaptation, reviewDaojieGeneration } from "@/lib/studio/daojie-generation-audit";
// W0 剧本检查门(10-29 script-rootcure-clearance design §1.4):strict/通用分别按 195/180 帽;strict 的帽自 1225 起只记黄线
import { DAOJIE_STRICT_DURATION_SECONDS, GENERIC_DURATION_SECONDS } from "@/lib/studio/daojie-duration-policy";
import { extractScriptVoiceLines } from "@/lib/studio/script-draft-metrics";
import { runScriptPrecheck } from "@/lib/studio/script-precheck";
import { useCallback, useRef } from "react";
import {
  auditDirectorPlanStructure,
  buildDirectorPlanRepairUserMessage,
  buildDirectorPlanMessages,
  formatDirectorPlanAuditError,
  summarizeDirectorPlanAudit,
} from "@/lib/studio/director-plan";
import { createProductionAgentToolRegistry } from "@/lib/studio/production-agent-tools";
import { captureError, createOperationId, logEvent } from "@/lib/diagnostics/logger";
import { buildSeriesBible } from "@/lib/studio/series-bible";
import {
  buildStoryboardTableMessages,
  parseStoryboardTable,
  toStoryboardItems,
} from "@/lib/studio/storyboard-table";
import { insertPositionVocabularyReport, storyboardPositionVocabularyIssues, storyboardPositionVocabularyReport, storyboardPositionVocabularyToast } from "@/lib/studio/storyboard-position-vocabulary";
import { aiManager } from "@/lib/ai/ai-manager";
import { hasReviewIssues, isReviewFresh } from "@/lib/studio/script-planning";
import { SCRIPT_STAGE_STREAM_TIMEOUT_MS, STORYBOARD_TABLE_STREAM_TIMEOUT_MS } from "./useScriptStageActions";
import {
  buildStoryboardTableManualContext,
  buildStudioManualContext,
  type StudioManualCatalog,
} from "@/lib/studio/manuals";
import {
  buildProjectMemoryRecords,
  formatProjectMemoryContext,
  retrieveProjectMemory,
} from "@/lib/studio/project-memory";
import { readSourceMemoryActionContext } from "@/lib/studio/source-memory";
import { useCharacterLibraryStore } from "@/stores/library/character-library-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useSceneStore } from "@/stores/library/scene-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { toast } from "sonner";
import {
  formatScriptPlanContext,
  latestScriptDraftEntry,
  resolveProductionEpisodeId,
  resolveScriptPlanEpisodeId,
  resolveScriptTextForEpisode,
  scriptPlanSourceFingerprint,
  stableRunFingerprint,
} from "./workflow-helpers";
import { storyboardSourceStale } from "./chapter-pipeline-stale";
import { createNarrativeGateWatch, narrativeGate } from "./downstream-narrative-gate";
 
export { collectDerivedAssetGenerationTasks } from "./collectDerivedAssetGenerationTasks";

type StudioStore = ReturnType<typeof useStudioStore.getState>;

function productionWritebackVersion(episodeId: string): string {
  const store = useStudioStore.getState();
  return JSON.stringify({
    projectId: useProjectStore.getState().activeProjectId,
    chapter: store.novelChapters.find((item) => item.id === episodeId),
    workflowConfig: store.workflowConfig,
    bible: store.seriesBible,
    script: latestScriptDraftEntry(store, episodeId),
    plan: store.scriptPlans.find((item) => item.episodeId === episodeId),
    assets: store.entityExtractions.filter((item) => item.episodeId === episodeId),
  });
}

export function useProductionPlanningActions({
  activeProjectId,
  manualCatalog,
  productionEpisodeId,
  handleStageChange,
  saveAgentWorkData,
  saveScriptPlan,
  saveSeriesBible,
}: {
  activeProjectId?: string;
  manualCatalog: StudioManualCatalog;
  productionEpisodeId: string;
  handleStageChange: (value: string) => void;
  saveAgentWorkData: StudioStore["saveAgentWorkData"];
  saveScriptPlan: StudioStore["saveScriptPlan"];
  saveSeriesBible: StudioStore["saveSeriesBible"];
}) {
  // 两种付费生成(导演规划/分镜表)不分档共用一槽；延长到写回结束(道劫档含审核后的全部写回)对两档都成立。
  const strictGenerationLock = useRef(false);
  const handleDirectorPlan = useCallback(
    async (episodeId = "episode-1", userInstruction = "") => {
      if (!window.electronAPI?.textCompletion) {
        toast.error("当前环境不支持模型调用");
        return;
      }

      const store = useStudioStore.getState();
      const targetEpisodeId = resolveProductionEpisodeId(store, episodeId);
      const chapterIdentity = store.novelChapters.find((chapter) => chapter.id === targetEpisodeId);
      const scriptText = resolveScriptTextForEpisode(store, targetEpisodeId);
      if (!scriptText.trim()) {
        toast.error("没有可规划的剧本：请先保存剧本草稿或导入小说正文");
        return;
      }
      // D4(10-13-audit4-downstream,design §2):导演规划门禁补「本章资产已提取」——
      // 无提取的章规划出来的 ⑦ 预划没有真实资产可锚,下游派生/分镜全线空转;拦下并
      // 指路,不静默放行。异常经 handleProductionNodeAction 整体 catch 现形为 toast。
      if (!store.entityExtractions.some((item) => item.episodeId === targetEpisodeId)) {
        toast.error("本章无资产提取结果：请先执行资产提取，再生成导演规划");
        return;
      }

      const sourceText = chapterIdentity?.sourceText ?? "";
      const strict = isDaojieAdaptation(store.workflowConfig.directorManualId, sourceText);
      // 保真门(任务 10-27 L2):本章最新稿带着保真元信息而没就绪,就不发模型请求,也不回落到更旧的稿或原文
      const narrativeStart = narrativeGate(targetEpisodeId);
      if (narrativeStart.state === "blocked") {
        toast.error(`导演规划未开始：${narrativeStart.reason}`);
        return;
      }
      if (strictGenerationLock.current) {
        toast.error(strict ? "道劫生成/审核正在进行，请等待完成" : "上一笔付费生成还没跑完，请等它完成后再点");
        return;
      }
      strictGenerationLock.current = true;
      const version = strict ? productionWritebackVersion(targetEpisodeId) : "";
      const projectAtStart = useProjectStore.getState().activeProjectId;
      let rejectedText = "";
      let reportSaved = false;
      // 每个异步边界之后重判保真门,与发起时那一份比
      const assertNarrativeGate = createNarrativeGateWatch(targetEpisodeId);
      try {
        if (strict && activeProjectId && activeProjectId !== projectAtStart) { toast.error("当前项目已变化，请刷新后重新生成"); return; }
        // riderB(H5/G36 全链 16:9):规划装配链此前零画幅信息(手册旧竖屏表述无从
        // 校正);对齐剧本阶段既有文案(useScriptStageActions.ts:74「目标画幅」)。
        const manualContext = [
          buildStudioManualContext(
            store.workflowConfig,
            manualCatalog,
            // G39(10-12 第8轮):导演规划阶段手册上下文全量注入,不截 4000 字
            { moduleCharCap: 0 },
          ),
          `目标画幅：${store.workflowConfig.platformSpec || "16:9"}`,
        ].join("\n");
        const projectId = activeProjectId ?? useProjectStore.getState().activeProjectId ?? "studio-current-project";
        const projectMemoryContext = formatProjectMemoryContext(retrieveProjectMemory({
          records: buildProjectMemoryRecords({
            projectId,
            chapters: store.novelChapters,
            entityExtractions: store.entityExtractions,
            seriesBible: store.seriesBible,
          }),
          projectId,
          episodeId: targetEpisodeId,
          query: scriptText.slice(0, 240),
        }));
        const memory = await readSourceMemoryActionContext({
          projectId,
          archiveQuery: scriptText.slice(0, 200),
        });
        if (!memory.success) {
          toast.error(memory.error);
          return;
        }
        assertNarrativeGate();
        const messages = buildDirectorPlanMessages({
          episodeId: targetEpisodeId,
          scriptText, sourceText, strictDaojieAdaptation: strict,
          manualContext: [manualContext, projectMemoryContext].filter(Boolean).join("\n\n---\n\n"),
          bibleContext: memory.context,
        });
        const userContent = userInstruction.trim()
          ? `${messages.user}\n\n【本次节点补充要求】\n${userInstruction.trim()}`
          : messages.user;
        const operationId = createOperationId("director-plan");
        const runId = store.startAgentRun({
          key: "directorPlan",
          phase: "scriptPlan",
          inputSummary: `directorPlan:${targetEpisodeId}:${scriptText.length}`,
          inputFingerprint: stableRunFingerprint({
            targetEpisodeId,
            scriptText,
            manualContext,
            userInstruction,
          }),
          checkpointRef: operationId,
        });
        let blockedLogged = false;
        const logDirectorPlanAudit = async (
          message: "directorPlan.audit.first" | "directorPlan.audit.repair",
          audit: ReturnType<typeof auditDirectorPlanStructure>,
        ) => {
          await logEvent({
            level: audit.passed ? "info" : "warn",
            category: "workflow",
            operationId,
            message,
            context: {
              episodeId: targetEpisodeId,
              audit: summarizeDirectorPlanAudit(audit),
            },
          });
        };
        const logDirectorPlanWriteback = async (
          message: "directorPlan.writeback.saved" | "directorPlan.writeback.blocked",
          context: Record<string, unknown>,
        ) => {
          if (message === "directorPlan.writeback.blocked") blockedLogged = true;
          await logEvent({
            level: message === "directorPlan.writeback.saved" ? "info" : "error",
            category: "workflow",
            operationId,
            message,
            context: {
              episodeId: targetEpisodeId,
              ...context,
            },
          });
        };
        try {
          const result = await aiManager.textStream({
            binding: { agent: "productionAgent:directorPlanAgent" },
            messages: [
              { role: "system", content: messages.system },
              { role: "user", content: userContent },
            ],
            temperature: 0.4,
            // 1013 实弹:64K 地板后 glm-5.3 导演规划 思考4.2min+正文6212字@5min 被默认300s掐断(正文已流仍弃);对齐剧本阶段 600s 总预算
            timeoutMs: SCRIPT_STAGE_STREAM_TIMEOUT_MS,
            // 1013 实弹定谳:GLM 思考型经 anthropic 口思考计入 max_tokens,4096 会被思考独占→正文零字节
            // 「模型响应中缺少文本内容」5 连败(useProductionPlanningActions 结构性阻塞);按用户常设令
            // maxTokens 不显式传——统一走 ai-manager maxTokensFloor(1013 终裁:最大输出 64K 单一真源)
          }, () => undefined);
          if (!result.success || !result.text) {
            throw new Error(result.error || "导演规划失败");
          }
          assertNarrativeGate();

          let finalText = result.text;
          rejectedText = finalText;
          let audit = auditDirectorPlanStructure(finalText);
          await logDirectorPlanAudit("directorPlan.audit.first", audit);
          let repairAttempted = false;
          if (!audit.passed) {
            repairAttempted = true;
            const repairResult = await aiManager.textStream({
              binding: { agent: "productionAgent:directorPlanAgent" },
              messages: [
                { role: "system", content: messages.system },
                {
                  role: "user",
                  content: buildDirectorPlanRepairUserMessage({
                    originalUserContent: userContent,
                    invalidOutput: finalText,
                    issues: audit.issues,
                  }),
                },
              ],
              temperature: 0.25,
              timeoutMs: SCRIPT_STAGE_STREAM_TIMEOUT_MS,
              // 同上:maxTokens 走 ai-manager 统一兜底
              // 同上:maxTokens 走 ai-manager 统一兜底
            }, () => undefined);
            if (!repairResult.success || !repairResult.text) {
              await logDirectorPlanWriteback("directorPlan.writeback.blocked", {
                phase: "repair_request",
                firstAudit: summarizeDirectorPlanAudit(audit),
                repairError: repairResult.error || "empty repair output",
              });
              throw new Error(repairResult.error || "导演规划结构修复失败");
            }
            assertNarrativeGate();
            finalText = repairResult.text;
            rejectedText = finalText;
            audit = auditDirectorPlanStructure(finalText);
            await logDirectorPlanAudit("directorPlan.audit.repair", audit);
          }
          if (!audit.passed) {
            await logDirectorPlanWriteback("directorPlan.writeback.blocked", {
              phase: "final_audit",
              repairAttempted,
              audit: summarizeDirectorPlanAudit(audit),
            });
            throw new Error(formatDirectorPlanAuditError(audit));
          }

          if (strict) {
            const review = await reviewDaojieGeneration({ stage: "planning", sourceText, bibleContext: memory.context, scriptText, outputText: finalText, requiredProtocol: "bidirectional-v1" }, (reviewMessages) => aiManager.textStream({
              binding: { agent: "productionAgent:directorPlanAgent" }, timeoutMs: SCRIPT_STAGE_STREAM_TIMEOUT_MS, temperature: 0.2,
              messages: [{ role: "system", content: reviewMessages.system }, { role: "user", content: reviewMessages.user }],
            }, () => undefined));
            if (productionWritebackVersion(targetEpisodeId) !== version) throw new Error("审核期间项目、原文或上游已更新，本次规划未写回");
            saveAgentWorkData("supervisionReport", review.report, targetEpisodeId, { sourceId: chapterIdentity?.sourceId ?? targetEpisodeId, revision: chapterIdentity?.revision ?? 1 });
            reportSaved = true;
            if (!review.passed) throw new Error("道劫规划未通过原文审核，已保留上一有效版本；详见审核报告");
          }
          assertNarrativeGate();
          // 工具注册表自己现取保真门,不信这里的任何结论
          const tools = createProductionAgentToolRegistry({ narrativeGate });
          // 08-27 二期 R1 预划剧本锚:落库前闭包盖「该章剧本正文」指纹(不含
          // manual/user 指令)。初跑与重跑同走本调用点,重跑后新指纹落库,
          // 面板「预划已过期」提示自然消失。不改 writeDirectorPlan 签名。
          const planScriptFingerprint = scriptPlanSourceFingerprint(targetEpisodeId, scriptText);
          // D2(裁定⑤,10-13-audit4-downstream):同点记来源剧本条目指纹(条目
          // id+updatedAt,与 G3 reviewTarget 同形态)——分镜表门禁据此识别「规划
          // 所基于的剧本版本」,改剧本后旧规划出分镜表走软提示。
          const planSourceScriptEntry = latestScriptDraftEntry(store, targetEpisodeId);
          const writeResult = tools.writeDirectorPlan({
            text: finalText,
            episodeId: targetEpisodeId,
            identity: {
              sourceId: chapterIdentity?.sourceId ?? targetEpisodeId,
              revision: chapterIdentity?.revision ?? 1,
            },
            saveAgentWorkData,
            saveScriptPlan: (plan) =>
              saveScriptPlan({
                ...plan,
                scriptFingerprint: planScriptFingerprint,
                ...(planSourceScriptEntry?.id
                  ? { sourceScript: { entryId: planSourceScriptEntry.id, updatedAt: planSourceScriptEntry.updatedAt } }
                  : {}),
              }),
          });
          if (!writeResult.approved || !writeResult.plan) {
            await logDirectorPlanWriteback("directorPlan.writeback.blocked", {
              phase: "tool_supervision",
              repairAttempted,
              audit: writeResult.audit,
              issues: writeResult.issues,
              error: writeResult.error,
            });
            throw new Error(writeResult.error || "导演规划工具写回未通过监督");
          }
          useStudioStore.getState().finishAgentRun(runId, {
            outputRef: writeResult.workId,
            outputRefs: [writeResult.workId, writeResult.plan.id].filter((ref): ref is string => Boolean(ref)),
            checkpointRef: operationId,
          });
          await logDirectorPlanWriteback("directorPlan.writeback.saved", {
            repairAttempted,
            audit: writeResult.audit,
            derivedAssetPlanCount: writeResult.plan.derivedAssetPlan.length,
            sceneIntentCount: writeResult.plan.sceneIntents.length,
          });

          const detail = `6段规划，场景 ${writeResult.audit.metrics.sceneSections} 段，衍生预划 ${writeResult.plan.derivedAssetPlan.length} 条`;
          const repairDetail = repairAttempted ? "；已自动修复结构" : "";
          if (writeResult.warnings.length) {
            toast.warning(
              `导演规划完成（${detail}${repairDetail}；光影提示 ${writeResult.warnings.length} 处已剔除）`,
            );
          } else {
            toast.success(`导演规划完成（${detail}${repairDetail}）`);
          }
        } catch (error) {
          if (strict && rejectedText && !reportSaved && productionWritebackVersion(targetEpisodeId) === version) {
            saveAgentWorkData("supervisionReport", `# 道劫planning拒绝写回\n${captureError(error).message}\n\n## 被审产出\n${rejectedText}`, targetEpisodeId, { sourceId: chapterIdentity?.sourceId ?? targetEpisodeId, revision: chapterIdentity?.revision ?? 1 });
          }
          if (!strict || useProjectStore.getState().activeProjectId === projectAtStart) useStudioStore.getState().failAgentRun(runId, captureError(error).message, operationId);
          if (!blockedLogged) {
            await logDirectorPlanWriteback("directorPlan.writeback.blocked", {
              phase: "exception",
              error: captureError(error),
            });
          }
          toast.error(error instanceof Error ? error.message : String(error));
        }
      } finally { strictGenerationLock.current = false; }
    },
    [activeProjectId, manualCatalog, saveAgentWorkData, saveScriptPlan],
  );

  const handleStoryboardTable = useCallback(
    async (episodeId = "episode-1", userInstruction = "") => {
      if (!window.electronAPI?.textCompletion) {
        toast.error("当前环境不支持模型调用");
        return;
      }

      const store = useStudioStore.getState();
      const targetEpisodeId = resolveScriptPlanEpisodeId(store, episodeId);
      const scriptText = resolveScriptTextForEpisode(store, targetEpisodeId);
      if (!scriptText.trim()) {
        toast.error("没有可生成分镜表的剧本：请先保存剧本草稿或导入小说正文");
        return;
      }

      const plan = store.scriptPlans.find(
        (item) => item.episodeId === targetEpisodeId,
      );
      if (!plan) {
        toast.error("尚无导演规划：请先在分镜视频生成节点中生成导演规划");
        return;
      }

      // D3(10-13-audit4-downstream,design §2):资产清单不再跨章回退——本章无
      // 提取就明示先提取并中止,不把别章资产冒充本章在册清单喂给模型
      // (原 buildAssetsInventory 的 `?? store.entityExtractions[0]` 回退已删)。
      const latestDraftEntry = latestScriptDraftEntry(store, targetEpisodeId);
      if (!store.entityExtractions.some((item) => item.episodeId === targetEpisodeId)) {
        toast.error("本章无资产提取结果：请先执行资产提取，再生成分镜表");
        return;
      }
      // 保真门(任务 10-27 L2):本章最新稿带着保真元信息而没就绪,就不发模型请求,也不回落到更旧的稿或原文;
      // 就绪时,分镜用的导演规划还必须基于这一条稿——旧规划不能借用新稿的裁定
      const narrativeStart = narrativeGate(targetEpisodeId);
      if (narrativeStart.state === "blocked") {
        toast.error(`分镜表未开始：${narrativeStart.reason}`);
        return;
      }
      if (narrativeStart.state === "ready") {
        const ready = latestScriptDraftEntry(store, targetEpisodeId);
        const basedOn = plan.sourceScript;
        // 设计稿第 5 节:来源戳的身份与所基于剧本正文的指纹都要与这条就绪稿对上
        if (!ready?.id || !basedOn || basedOn.entryId !== ready.id || basedOn.updatedAt !== ready.updatedAt
          || plan.scriptFingerprint !== scriptPlanSourceFingerprint(targetEpisodeId, scriptText)) {
          toast.error("导演规划不是基于当前这条已裁定的剧本稿：请重新生成导演规划，再出分镜表");
          return;
        }
      }
      // D2(裁定④⑤+R12 收口,10-14-audit4-residuals):既有「尚无导演规划」硬门
      // 之后叠过期软提示。判定优先读落库 sourceScript(条目 id+updatedAt,裁定⑤
      // 同款StoryboardItem.sourceScript 形态)与现势最新草稿条目比对——复用 D5
      // 同款 storyboardSourceStale(单源,禁两处各写一套 id+updatedAt 比对);
      // 旧数据(无 sourceScript 戳/现势无草稿条目=undefined)回落正文哈希比对。
      const sourceScriptStale = storyboardSourceStale({
        sourceScript: plan.sourceScript,
        latestScriptEntry: latestDraftEntry?.id
          ? { id: latestDraftEntry.id, updatedAt: latestDraftEntry.updatedAt }
          : undefined,
      });
      const planStale =
        sourceScriptStale !== undefined
          ? sourceScriptStale
          : plan.scriptFingerprint !== undefined
            && plan.scriptFingerprint !== scriptPlanSourceFingerprint(targetEpisodeId, scriptText);
      if (planStale) {
        toast.warning("剧本已更新：当前导演规划基于旧版剧本，建议重审/重规划后再生成分镜表；本次继续生成");
      }
      // D7(裁定④):下游不强制审核通过——入口对「未审/审不过」剧本软警示后继续。
      const reviewEntry = store.agentWorkData
        .filter((item) => item.key === "scriptDraftReview" && item.episodeId === targetEpisodeId)
        .slice()
        .sort((left, right) => right.updatedAt - left.updatedAt)[0];
      if (!isReviewFresh(reviewEntry, latestDraftEntry)) {
        toast.warning("本章剧本尚未通过审核（未审或审核已过期）：建议先完成剧本审核再生成分镜表；本次继续生成");
      } else if (hasReviewIssues(reviewEntry?.data)) {
        toast.warning("本章剧本审核未通过（存在未修复问题）：建议先修订剧本再生成分镜表；本次继续生成");
      }

      const sourceChapter = store.novelChapters.find((item) => item.id === targetEpisodeId);
      const sourceText = sourceChapter?.sourceText ?? "";
      const strict = isDaojieAdaptation(store.workflowConfig.directorManualId, sourceText);
      if (strictGenerationLock.current) {
        toast.error(strict ? "道劫生成/审核正在进行，请等待完成" : "上一笔付费生成还没跑完，请等它完成后再点");
        return;
      }
      strictGenerationLock.current = true;
      const version = strict ? productionWritebackVersion(targetEpisodeId) : "";
      const projectAtStart = useProjectStore.getState().activeProjectId;
      let rejectedText = "";
      let reportSaved = false;
      // 每个异步边界之后重判保真门,与发起时那一份比
      const assertNarrativeGate = createNarrativeGateWatch(targetEpisodeId);
      // W0 机读门局部状态(design §1.4):machineGateRejection 非空=本次失败源自分镜机读
      // 检查门(通用模式机读 RED 落档判据);machineGateDetail=checks JSON 明细。
      // machineGateVersion:通用模式 version="" 无法与七元组 JSON 比对,另取生成起点的
      // 写回版本快照——落档条件用它比对(仅作项目/剧本在审核期间未被改写的防御,语义
      // 与 strict 档 :498/:545 的版本锁一致;strict 档直接复用 version 快照)。
      let machineGateRejection: string | null = null;
      let machineGateDetail: string | null = null;
      let positionReport = ""; // 九宫格站位提示(只报不拦):机读门之前就算好,被机读门拒掉的表在拒绝记录里也要报
      const machineGateVersion = strict ? version : productionWritebackVersion(targetEpisodeId);
      try {
        if (strict && activeProjectId && activeProjectId !== projectAtStart) { toast.error("当前项目已变化，请刷新后重新生成"); return; }
        const projectId = activeProjectId ?? useProjectStore.getState().activeProjectId ?? "studio-current-project";
        const memory = await readSourceMemoryActionContext({
          projectId,
          archiveQuery: scriptText.slice(0, 200),
        });
        if (!memory.success) {
          toast.error(memory.error);
          return;
        }
        assertNarrativeGate();
        const messages = buildStoryboardTableMessages({
          episodeId: targetEpisodeId,
          scriptText, sourceText, strictDaojieAdaptation: strict,
          scriptPlanContext: formatScriptPlanContext(plan),
          // riderB(H5/G36):分镜表装配链同注目标画幅(对齐 useScriptStageActions.ts:74 文案)
          manualContext: [
            buildStoryboardTableManualContext(store.workflowConfig, manualCatalog),
            `目标画幅：${store.workflowConfig.platformSpec || "16:9"}`,
          ].filter(Boolean).join("\n"),
          bibleContext: memory.context,
          assetsInventory: buildAssetsInventory(store, targetEpisodeId),
        });
        const userContent = userInstruction.trim()
          ? `${messages.user}\n\n【本次节点补充要求】\n${userInstruction.trim()}`
          : messages.user;
        const runId = store.startAgentRun({
          key: "storyboardTable",
          phase: "storyboardTable",
          inputSummary: `storyboardTable:${targetEpisodeId}:${scriptText.length}`,
          inputFingerprint: stableRunFingerprint({
            targetEpisodeId,
            scriptText,
            scriptPlanId: plan.id,
            userInstruction,
          }),
        });

        try {
          // 流式生成:整集分镜表输出量大(可达数分钟),非流式撞网关 524(~2 分钟切断);
          // 与导演规划同走 textStream 保活(2026-08-22 实证:非流式 127s 必 524)
          const result = await aiManager.textStream(
            {
              binding: { agent: "productionAgent:storyboardTableAgent" },
              messages: [
                { role: "system", content: messages.system },
                { role: "user", content: userContent },
              ],
              temperature: 0.35,
              // 10-14 livefire17 ch002 定谳:分镜表单独 1200s 判定性预算(期望总时长
              // 690-1215s,600s=人为墙);导演规划侧(上方 :188/:217)维持 600s 档不动
              timeoutMs: STORYBOARD_TABLE_STREAM_TIMEOUT_MS,
              // 同上:maxTokens 走 ai-manager 统一兜底
            },
            () => {},
          );
          if (!result.success || !result.text) {
            throw new Error(result.error || "分镜表生成失败");
          }
          assertNarrativeGate();

          rejectedText = result.text;
          const parsed = parseStoryboardTable(result.text, targetEpisodeId, {
            requireShotSemantics: true,
          });
          if (parsed.errors.length) {
            throw new Error(`分镜表结构无效：${parsed.errors.join("；")}`);
          }
          // 九宫格站位词表机检(12-24,只报不拦):成片编译的轴线机检只认 9 个词,词表外站位等到图和视频
          // 做完、点制作才被挡就晚了。排在机读门之前算,被机读门拒掉的表也能在拒绝记录里看到站位。
          positionReport = storyboardPositionVocabularyReport(storyboardPositionVocabularyIssues(parsed.rows));
          // W0 主门·分镜机读检查(design §1.4,全 additive):四项纯算术判定(时长帽/语速
          // 双口径/台词勾销账/OS 预算)先于 LLM 审核门——RED 短路省一次审核调用;
          // strict/通用分别按 195/180 帽。strict 的时长帽自 1225 起只记黄线(用户裁定
          // 「195 秒是最佳时长、弱限制」),其余 RED 项照旧短路。下方 inline 审核门(strict 分支)零变化。
          const precheck = runScriptPrecheck({
            rows: parsed.rows.map((row) => ({ index: row.index, duration: row.duration, lines: row.lines,
              ...(row.speechMode !== undefined ? { speechMode: row.speechMode } : {}) })),
            scriptVoiceLines: extractScriptVoiceLines(scriptText),
            durationCapSeconds: strict ? DAOJIE_STRICT_DURATION_SECONDS : GENERIC_DURATION_SECONDS,
            ...(strict ? { durationCapSeverity: "yellow" as const, sourceTextForExemption: sourceText } : {}),
          });
          if (!precheck.passed) {
            machineGateRejection = precheck.summary;
            machineGateDetail = JSON.stringify(precheck.checks, null, 2);
            // 被拒的那次也把站位尾句带上(评审二轮):记录没有界面读口,只落记录等于用户还得再花一次生成才看得到
            throw new Error(`分镜机读检查未通过，已保留上一有效版本：${precheck.summary}${storyboardPositionVocabularyToast(storyboardPositionVocabularyIssues(parsed.rows))}`);
          }
          if (strict && !precheck.checks.durationCap.passed) {
            // 超过最佳时长只提醒(1225):黄线落档,分镜表照常往下走
            toast.warning(daojieDurationOverageNote("分镜计划总时长", precheck.checks.durationCap.totalSeconds));
          }
          if (precheck.yellow.length || precheck.pending.length) {
            saveAgentWorkData("supervisionReport",
              `# 分镜机读检查黄线落档\n${precheck.summary}\n\n## 明细\n${JSON.stringify(precheck.checks, null, 2)}`,
              targetEpisodeId, { sourceId: sourceChapter?.sourceId ?? targetEpisodeId, revision: sourceChapter?.revision ?? 1 });
            // YELLOW/pending 一律不阻断、不置 reportSaved——strict 的 LLM 审核报告仍会
            // 再写一条 supervisionReport,agentWorkData 按时间序多条共存,最新优先读取
          }
          if (positionReport && !strict) {
            saveAgentWorkData("supervisionReport", `# 分镜机读检查提示（不拦写回）\n\n${positionReport}`,
              targetEpisodeId, { sourceId: sourceChapter?.sourceId ?? targetEpisodeId, revision: sourceChapter?.revision ?? 1 });
          }
          if (strict) {
            const review = await reviewDaojieGeneration({ stage: "storyboard", sourceText, bibleContext: memory.context, scriptText, planText: formatScriptPlanContext(plan), outputText: result.text, totalDurationSeconds: parsed.rows.reduce((total, row) => total + row.duration, 0), requiredProtocol: "bidirectional-v1" }, (reviewMessages) => aiManager.textStream({
              binding: { agent: "productionAgent:storyboardTableAgent" }, timeoutMs: STORYBOARD_TABLE_STREAM_TIMEOUT_MS, temperature: 0.2,
              messages: [{ role: "system", content: reviewMessages.system }, { role: "user", content: reviewMessages.user }],
            }, () => undefined));
            if (productionWritebackVersion(targetEpisodeId) !== version) throw new Error("审核期间项目、原文或上游已更新，本次分镜未写回");
            saveAgentWorkData("supervisionReport", insertPositionVocabularyReport(review.report, positionReport), targetEpisodeId, { sourceId: sourceChapter?.sourceId ?? targetEpisodeId, revision: sourceChapter?.revision ?? 1 });
            reportSaved = true;
            if (!review.passed) throw new Error("道劫分镜未通过原文审核，已保留上一有效版本；详见审核报告");
          }
          assertNarrativeGate();
          const chapter = store.novelChapters.find((item) => item.id === targetEpisodeId);
          const sourceIdentity = {
            sourceId: chapter?.sourceId ?? targetEpisodeId,
            revision: chapter?.revision ?? 1,
          };
          const workId = saveAgentWorkData("storyboardTable", result.text, targetEpisodeId, sourceIdentity);
          const workflowStore = useStudioStore.getState();
          const characters = workflowStore.entityExtractions.find(
            (item) => item.episodeId === targetEpisodeId,
          )?.characters ?? [];
          const speakerFallbacks: string[] = [];
          const items = toStoryboardItems(
            parsed.rows,
            targetEpisodeId,
            characters,
            sourceIdentity,
            {
              unknownSpeaker: "narrator",
              onSpeakerFallback: (storyboardId, speaker) => {
                speakerFallbacks.push(`${storyboardId} ${speaker}`);
              },
              // D5(裁定⑤):本批分镜记来源剧本条目指纹,chapter-pipeline-stale
              // 分镜层过期判定据此软标;无草稿条目(不可能,入口已保剧本非空)不落。
              ...(latestDraftEntry?.id
                ? { sourceScript: { entryId: latestDraftEntry.id, updatedAt: latestDraftEntry.updatedAt } }
                : {}),
            },
          );
          workflowStore.replaceStoryboardsForEpisode(targetEpisodeId, items);
          workflowStore.finishAgentRun(runId, {
            outputRef: workId,
            outputRefs: [workId, ...items.map((item) => item.id)],
          });

          const warningText = parsed.warnings.length
            ? `，提示 ${parsed.warnings.length} 条`
            : "";
          const fallbackText = speakerFallbacks.length
            ? `，${speakerFallbacks.length} 条群演台词归旁白(${speakerFallbacks.slice(0, 2).map((entry) => entry.split(" ")[1]).join("、")}${speakerFallbacks.length > 2 ? "等" : ""})`
            : "";
          toast.success(`分镜表完成：${items.length} 条分镜${warningText}${fallbackText}${storyboardPositionVocabularyToast(storyboardPositionVocabularyIssues(parsed.rows))}`);
        } catch (error) {
          if (strict && rejectedText && !reportSaved && productionWritebackVersion(targetEpisodeId) === version) {
            saveAgentWorkData("supervisionReport", insertPositionVocabularyReport(`# 道劫storyboard拒绝写回\n${captureError(error).message}\n\n## 被审产出\n${rejectedText}`, positionReport), targetEpisodeId, { sourceId: sourceChapter?.sourceId ?? targetEpisodeId, revision: sourceChapter?.revision ?? 1 });
          } else if (machineGateRejection && rejectedText && !reportSaved
            && productionWritebackVersion(targetEpisodeId) === machineGateVersion) {
            // W0 新增分支(design §1.4,additive):通用模式机读 RED 首次获得落档——既有
            // strict 分支(上方)一字不动;其余通用路径失败(machineGateRejection=null)行为不变
            saveAgentWorkData("supervisionReport",
              insertPositionVocabularyReport(`# 分镜机读检查拒绝写回\n${captureError(error).message}\n\n## 明细\n${machineGateDetail ?? ""}\n\n## 被审产出\n${rejectedText}`, positionReport),
              targetEpisodeId, { sourceId: sourceChapter?.sourceId ?? targetEpisodeId, revision: sourceChapter?.revision ?? 1 });
          }
          if (!strict || useProjectStore.getState().activeProjectId === projectAtStart) useStudioStore.getState().failAgentRun(runId, error instanceof Error ? error.message : String(error));
          toast.error(error instanceof Error ? error.message : String(error));
        }
      } finally { strictGenerationLock.current = false; }
    },
    [activeProjectId, manualCatalog, saveAgentWorkData],
  );

  const handleRebuildWorkbenchTracks = useCallback(() => {
    const store = useStudioStore.getState();
    if (!store.storyboards.length) {
      toast.error("尚无分镜：请先生成分镜表");
      return;
    }
    store.rebuildTracks();
    handleStageChange("workbench");
    toast.success(`视频轨道已重建：${store.storyboards.length} 个分镜`);
  }, [handleStageChange]);

  const handleProductionNodeAction = useCallback(
    async (action: {
      id: string;
      targetStage: string;
      userInstruction?: string;
    }) => {
      // livefire9 实锤:画布节点动作经 index.tsx `void` 派发,async 链上未捕获异常
      // 会被无声吞掉(导演规划两次静默失败零指纹)。此处统一兜底:异常必须现形
      // 为 toast+console,禁止环节动作无声死亡。
      try {
        if (action.id === "generate-director-plan") {
          await handleDirectorPlan(
            productionEpisodeId,
            action.userInstruction ?? "",
          );
          return;
        }
        if (action.id === "generate-storyboard-table") {
          await handleStoryboardTable(
            productionEpisodeId,
            action.userInstruction ?? "",
          );
          return;
        }
        if (action.id === "rebuild-workbench-tracks") {
          handleRebuildWorkbenchTracks();
          return;
        }
      } catch (error) {
        console.error("[handleProductionNodeAction]", action.id, error);
        // App 日志留痕(livefire9 取证盲区:装机 console 无人订阅,toast 一闪
        // 即逝)——diagnostics 恒落盘,事后可取证「哪个环节动作在何处抛了什么」。
        await logEvent({
          level: "error",
          category: "workflow",
          message: "productionNodeAction.failed",
          context: { actionId: action.id, targetStage: action.targetStage },
          error: captureError(error),
        });
        toast.error(
          `环节动作失败(${action.id}):${error instanceof Error ? error.message : String(error)}`,
        );
        return;
      }
      handleStageChange(action.targetStage);
    },
    [
      handleDirectorPlan,
      handleStageChange,
      handleRebuildWorkbenchTracks,
      handleStoryboardTable,
      productionEpisodeId,
    ],
  );

  // 1206 R-A 付费动作防连点(design §3.1):画布桥动作的付费入口——同步判锁后再进同一个派发器。
  const startPaidGenerationFromBridge = useCallback((action: { id: "generate-director-plan" | "generate-storyboard-table"; label: string; targetStage: string; userInstruction?: string }) => {
    // 忙=抛可读原因(消费器按失败结局回执,画布节点显「失败:…」);不忙=立刻返回,不等生成跑完——
    // 消费是一条所有画布共用的串行链(comfy-bridge-action-consumer.ts:21),等几分钟会把别的动作全堵住。
    if (strictGenerationLock.current) throw new Error("上一笔付费生成还没跑完(道劫手册下含审核),这次点击没有执行;等它完成后再点");
    void handleProductionNodeAction(action);
  }, [handleProductionNodeAction]);

  const handleBuildSeriesBible = useCallback(() => {
    const projectId = activeProjectId;
    if (!projectId) {
      toast.error("未选择项目，无法锁定剧集圣经");
      return;
    }

    const characters = useCharacterLibraryStore
      .getState()
      .characters.filter(
        (item) => item.projectId === projectId,
      );
    const scenes = useSceneStore
      .getState()
      .scenes.filter((item) => item.projectId === projectId);

    const config = useStudioStore.getState().workflowConfig;
    const bible = buildSeriesBible({
      projectId,
      characters: characters.map((item) => ({
        id: item.id,
        appearance: item.appearance,
        description: item.description,
      })),
      scenes: scenes.map((item) => ({ name: item.name })),
      config: {
        visualManualId: config.visualManualId,
        directorManualId: config.directorManualId,
        platformSpec: config.platformSpec,
        stylePositioning: config.stylePositioning,
      },
    });

    saveSeriesBible(bible);
    toast.success(
      `剧集圣经已锁定（角色 ${bible.characterLocks.length} / 场景 ${bible.sceneLocks.length}，画幅 ${bible.aspectRatio}）`,
    );
  }, [activeProjectId, saveSeriesBible]);

  return {
    handleDirectorPlan,
    handleStoryboardTable,
    handleProductionNodeAction,
    startPaidGenerationFromBridge,
    handleBuildSeriesBible,
  };
}

/**
 * 分镜表资产清单：角色/场景/道具实名+别名(entity-extraction 在册)。
 * 技能铁律「资产真实、不得编造名称/ID」要求可引用资产真实在册——本链路无 get_flowData
 * 工具,清单须随消息下发,否则模型按红线拒工(2026-08-22 实证:拒生成并索取 assets 数据)。
 */
function buildAssetsInventory(
  store: StudioStore,
  episodeId: string,
): string {
  // D3(10-13-audit4-downstream):删 `?? store.entityExtractions[0]` 跨章回退——
  // 别章资产冒充本章在册清单会让模型引用不存在的本章资产;调用方已加「本章无
  // 提取 → 提示先提取并中止」门禁,此处只认本章批次。
  const batch = store.entityExtractions.find((item) => item.episodeId === episodeId);
  if (!batch) return "";
  const lines: string[] = [];
  const roles = batch.characters.flatMap((item) => [item.name, ...item.aliases]).filter(Boolean);
  const scenes = batch.scenes.map((item) => item.name).filter(Boolean);
  const props = batch.props.map((item) => item.name).filter(Boolean);
  if (roles.length) lines.push(`- 角色：${[...new Set(roles)].join("；")}`);
  if (scenes.length) lines.push(`- 场景：${[...new Set(scenes)].join("；")}`);
  if (props.length) lines.push(`- 道具：${[...new Set(props)].join("；")}`);
  return lines.join("\n");
}
