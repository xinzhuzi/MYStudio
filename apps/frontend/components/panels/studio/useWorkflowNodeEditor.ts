import { useCallback, useMemo, useState } from "react";
import {
  auditDirectorPlanStructure,
  formatDirectorPlanAuditError,
  parseDirectorPlan,
  summarizeDirectorPlanAudit,
} from "@/lib/studio/director-plan";
import { captureError, createOperationId, logEvent } from "@/lib/diagnostics/logger";
import {
  parseStoryboardTable,
  serializeStoryboardTable,
  toStoryboardItems,
} from "@/lib/studio/storyboard-table";
// 1206 缺陷修复(12-03-storyboard-table-save-clobber):分镜表文本保存的三道护栏与增量计划(design §3.7–§3.10)
import { planStoryboardTableTextSave } from "@/lib/studio/storyboard-table-save-plan";
import { useStudioStore } from "@/stores/studio/studio-store";
import type { ScriptPlan } from "@/types/studio";
import { toast } from "sonner";
import {
  formatRemotionStoryboardJson,
  formatStoryboardJson,
  validateStoryboardJson,
} from "@/lib/studio/storyboard-json";
import {
  latestAgentWork,
  latestScriptDraftEntry,
  resolveProductionEpisodeId,
  resolveScriptTextForEpisode,
  scriptPlanSourceFingerprint,
} from "./workflow-helpers";
import { narrativeGate } from "./downstream-narrative-gate";
// 1201 第三期 T3:三型「存盘原文」解析单源(lib 层;画布载荷 docText 两路构建器同用)
import { resolveWorkflowNodeDocumentText } from "@/lib/studio/workflow-node-document-text";
import type {
  ProductionFlowModel,
  ProductionFlowNodeId,
} from "./workflow-node-model";

/** 保存写入来源(审计日志留痕):node_editor=App 编辑浮层(ScriptEditorDialog);
 *  canvas=画布内编辑浮层(1201 第三期 T3,经桥动作 stage-doc-save 进宿主)。 */
export type WorkflowNodeDocumentSaveSource = "node_editor" | "canvas";

/** 非文档型落空提示(三型可写文档之外的节点):提示级不是保存失败。 */
export const STRUCTURED_NODE_NOTICE = "该节点是结构化数据，请进入对应阶段编辑。";

/** 是否「非文档型落空」提示(F-7,1202 晚整改):App 面按 info 级提示,不升成 error。 */
export function isStructuredNodeNotice(error: unknown): boolean {
  return error instanceof Error && error.message === STRUCTURED_NODE_NOTICE;
}

/**
 * 三型可写文档的保存管线(1201 第三期 T3 抽出;App 编辑浮层与画布内编辑共用一份——
 * 审计/校验不变式不复制,R-B 根修不叠层):
 *   script         → saveAgentWorkData("scriptDraft")(原文逐字,不 trim 不重排)
 *   scriptPlan     → auditDirectorPlanStructure 不过即拦(抛 Error,message=审计文案,
 *                    与 App 面同源)→ parseDirectorPlan → saveAgentWorkData("directorPlan")
 *                    + saveScriptPlan
 *   storyboardTable→ validateStoryboardJson / parseStoryboardTable 校验不过禁存
 *                    (canonical JSON 模式=Remotion 分镜源数据,不可存);画布来源的 JSON
 *                    输入=可读拒绝零写(F-6,1202 晚整改;D-8)
 *                    文本模式再过三道护栏(界面选的章≠编辑的章 / 没有旧表可对照而本章
 *                    有带产出的镜 / 有产出的章里增删行),被拒=抛原因、零写;有旧表且对
 *                    得上=只落用户改的格(先落镜、后存文本);没有旧表而本章无产出=照旧整章重落
 * 成功回 {message}(=App 面 toast 文案);失败抛 Error(message 可直接回显)。本函数零
 * toast、零 React 状态:调用方决定怎么呈现(App 面 toast+关编辑器;画布面回显状态行)。
 */
export async function saveWorkflowNodeDocument(input: {
  kind: ProductionFlowNodeId;
  text: string;
  episodeId: string;
  projectId?: string;
  saveAgentWorkData: ReturnType<typeof useStudioStore.getState>["saveAgentWorkData"];
  saveScriptPlan: (plan: ScriptPlan) => void;
  jsonMode?: "canonical" | "remotion" | null;
  source?: WorkflowNodeDocumentSaveSource;
}): Promise<{ message: string }> {
  const { kind, text, episodeId, projectId, saveAgentWorkData, saveScriptPlan } = input;
  const jsonMode = input.jsonMode ?? null;
  const source: WorkflowNodeDocumentSaveSource = input.source ?? "node_editor";
  if (!projectId) throw new Error("请先选择项目，再保存章节 JSON");
  const store = useStudioStore.getState();
  const chapterIdentity = store.novelChapters.find((chapter) => chapter.id === episodeId);
  const sourceIdentity = {
    sourceId: chapterIdentity?.sourceId ?? episodeId,
    revision: chapterIdentity?.revision ?? 1,
  };
  if (kind === "script") {
    saveAgentWorkData("scriptDraft", text, episodeId, sourceIdentity);
    return { message: "剧本已保存" };
  }
  if (kind === "scriptPlan") {
    const operationId = createOperationId("director-plan-edit");
    let blockedLogged = false;
    try {
      const audit = auditDirectorPlanStructure(text);
      await logEvent({
        level: audit.passed ? "info" : "warn",
        category: "workflow",
        operationId,
        message: "directorPlan.audit.first",
        context: { episodeId, source, audit: summarizeDirectorPlanAudit(audit) },
      });
      if (!audit.passed) {
        await logEvent({
          level: "error",
          category: "workflow",
          operationId,
          message: "directorPlan.writeback.blocked",
          context: {
            episodeId, source, phase: "manual_edit_audit", audit: summarizeDirectorPlanAudit(audit),
          },
        });
        blockedLogged = true;
        throw new Error(formatDirectorPlanAuditError(audit));
      }
      const { plan, warnings } = parseDirectorPlan(text, episodeId, sourceIdentity);
      // 保真门(任务 10-27 L2):本章最新剧本稿带着保真元信息而没就绪,手工保存的规划不落库
      const narrative = narrativeGate(episodeId);
      if (narrative.state === "blocked") throw new Error(narrative.reason);
      saveAgentWorkData("directorPlan", text, episodeId, sourceIdentity);
      if (narrative.state === "ready") {
        // 带元信息的稿:补上与生成路径相同的来源戳(所基于的剧本正文指纹与条目身份),
        // 分镜入口才判断得出这条规划基于哪条稿;历史稿照旧不盖
        const current = useStudioStore.getState();
        const script = latestScriptDraftEntry(current, episodeId);
        saveScriptPlan({
          ...plan,
          scriptFingerprint: scriptPlanSourceFingerprint(episodeId, resolveScriptTextForEpisode(current, episodeId)),
          ...(script?.id ? { sourceScript: { entryId: script.id, updatedAt: script.updatedAt } } : {}),
        });
      } else {
        saveScriptPlan(plan);
      }
      await logEvent({
        level: "info",
        category: "workflow",
        operationId,
        message: "directorPlan.writeback.saved",
        context: {
          episodeId, source, audit: summarizeDirectorPlanAudit(audit),
          derivedAssetPlanCount: plan.derivedAssetPlan.length,
          sceneIntentCount: plan.sceneIntents.length,
        },
      });
      return {
        message: warnings.length ? `导演规划已保存（提示 ${warnings.length} 条）` : "导演规划已保存",
      };
    } catch (error) {
      if (!blockedLogged) {
        await logEvent({
          level: "error",
          category: "workflow",
          operationId,
          message: "directorPlan.writeback.blocked",
          context: { episodeId, source, phase: "exception", error: captureError(error) },
        });
      }
      throw error instanceof Error ? error : new Error("导演规划保存失败");
    }
  }
  if (kind === "storyboardTable") {
    // 保真门(任务 10-27 L2):本章最新剧本稿带着保真元信息而没就绪,手工保存的分镜表不落库(JSON 与文本两种输入同门)
    const narrative = narrativeGate(episodeId);
    if (narrative.state === "blocked") throw new Error(narrative.reason);
    const jsonResult = validateStoryboardJson(text, episodeId, projectId);
    if (jsonResult.items) {
      // F-6(1202 晚整改;主会话代裁 D-8 备选 α):画布来源的 JSON 输入=可读拒绝、零写。此分支
      // 落库的是重新序列化后的分镜表文本,画布读回校验(节点现载荷 docText==已存文本,基准
      // D-5)对它恒 mismatch——状态行恒报「尚未回注」=误报。拒绝原因经动作结果环原样回显画布
      // (状态行「保存被拒：…」);App 的 JSON(Remotion 分镜源数据)模式不变。
      // 1203 主会话裁(方案②):末句只如实陈述、不指路——App 侧没有可见的分镜表 JSON 编辑入口,
      // 不再暗示「去别处改」。
      if (source === "canvas") {
        throw new Error("画布文本域只接受分镜表文本（与 App 工作台节点「编辑」浮层同一格式），"
          + "不接受 JSON（Remotion 分镜源数据）：JSON 保存的是重新序列化后的分镜表，画布读回校验对它恒不一致。"
          + "请粘贴分镜表文本保存；分镜 JSON（Remotion 分镜源数据）目前没有直接编辑的入口");
      }
      saveAgentWorkData(
        "storyboardTable",
        serializeStoryboardTable(jsonResult.items),
        episodeId,
        sourceIdentity,
      );
      useStudioStore.getState().replaceStoryboardsForEpisode(episodeId, jsonResult.items);
      return { message: `分镜表已保存：${jsonResult.items.length} 条分镜` };
    }
    if (jsonMode === "canonical") {
      throw new Error(`Remotion 分镜源数据不可保存: ${jsonResult.error ?? "JSON 格式无效"}`);
    }
    const parsed = parseStoryboardTable(text.trim(), episodeId, {
      requireShotSemantics: true,
    });
    if (parsed.errors.length > 0 || parsed.rows.length === 0) {
      throw new Error(`分镜表不可保存: ${parsed.errors.join("；") || "没有分镜"}`);
    }
    // 三道护栏与差异计算全部在任何写入之前;被拒=抛原因,到此零写。
    const planStore = useStudioStore.getState();
    const plan = planStoryboardTableTextSave({
      episodeId,
      newRows: parsed.rows,
      baselineText: latestAgentWork(planStore.agentWorkData, "storyboardTable", episodeId, {
        allowUnscopedFallback: false,
      }),
      episodeStoryboards: planStore.storyboards,
      characters: planStore.entityExtractions.find((item) => item.episodeId === episodeId)?.characters ?? [],
      identity: sourceIdentity,
      activeChapterId: planStore.activeChapterId,
      chapterLabel: (id) => planStore.novelChapters.find((item) => item.id === id)?.title?.trim() || id,
    });
    if (plan.kind === "rejected") throw new Error(plan.reason);
    if (plan.kind === "patch") {
      // 增量路径先落镜、后存文本(design §3.8):中途崩溃留下的是「再存一次就能补全」的状态。
      planStore.replaceStoryboardsForEpisode(episodeId, plan.items, { baselineItems: plan.baselineItems });
      saveAgentWorkData("storyboardTable", text, episodeId, sourceIdentity);
      return { message: plan.message };
    }
    saveAgentWorkData("storyboardTable", text, episodeId, sourceIdentity);
    useStudioStore.getState().replaceStoryboardsForEpisode(episodeId, plan.items);
    return {
      message: `分镜表已保存：${plan.items.length} 条分镜${
        plan.speakerFallbackCount ? `，${plan.speakerFallbackCount} 条群演台词归旁白` : ""
      }`,
    };
  }
  throw new Error(STRUCTURED_NODE_NOTICE);
}

/** 章名(提示里用):章记录不在内存窗口里就退回章号。 */
function chapterTitleOf(store: ReturnType<typeof useStudioStore.getState>, episodeId: string): string {
  return store.novelChapters.find((item) => item.id === episodeId)?.title?.trim() || episodeId;
}

export function useWorkflowNodeEditor({
  productionFlowModel,
  projectId,
  productionEpisodeId,
  saveAgentWorkData,
  saveScriptPlan,
}: {
  productionFlowModel: ProductionFlowModel;
  projectId?: string;
  productionEpisodeId: string;
  saveAgentWorkData: ReturnType<
    typeof useStudioStore.getState
  >["saveAgentWorkData"];
  saveScriptPlan: (plan: ScriptPlan) => void;
}) {
  const [editingWorkflowNodeId, setEditingWorkflowNodeId] =
    useState<ProductionFlowNodeId | null>(null);
  const [workflowNodeDraft, setWorkflowNodeDraft] = useState("");
  const [workflowNodeJsonMode, setWorkflowNodeJsonMode] = useState<"canonical" | "remotion" | null>(null);
  // 1211 第五期 P6 条件①:浮层打开时的章。章定位改成界面当前章优先之后,枢纽章随界面章变;
  // 保存时拿它和现读的章比,不等=浮层开着的时候界面切了章,拒存。
  const [workflowNodeEditEpisode, setWorkflowNodeEditEpisode] = useState<{
    id: string;
    label: string;
  } | null>(null);

  const workflowNodeEditTitle = useMemo(() => {
    const node = productionFlowModel.nodes.find(
      (item) => item.id === editingWorkflowNodeId,
    );
    if (!node) return "编辑节点";
    if (workflowNodeJsonMode === "canonical") return "Remotion 分镜源数据";
    if (workflowNodeJsonMode === "remotion") return `Remotion JSON · ${node.label}`;
    return `编辑${node.label}`;
  }, [editingWorkflowNodeId, productionFlowModel.nodes, workflowNodeJsonMode]);

  const workflowNodeEditWritable =
    workflowNodeJsonMode !== "remotion" && (
      editingWorkflowNodeId === "script" ||
      editingWorkflowNodeId === "scriptPlan" ||
      editingWorkflowNodeId === "storyboardTable"
    );

  const buildWorkflowNodeDraft = useCallback(
    (nodeId: ProductionFlowNodeId, jsonMode = workflowNodeJsonMode) => {
      const store = useStudioStore.getState();
      const episodeId = resolveProductionEpisodeId(store, productionEpisodeId);
      // 1201 第三期 T3:三型原文走解析单源(与画布载荷 docText 同一函数=预填保真)
      if (nodeId === "script") {
        return resolveWorkflowNodeDocumentText(store, "script", episodeId);
      }
      if (nodeId === "scriptPlan") {
        return resolveWorkflowNodeDocumentText(store, "scriptPlan", episodeId);
      }
      if (nodeId === "storyboardTable") {
        if (jsonMode === "canonical") {
          const canonical = store.storyboards
            .filter((item) => item.episodeId === episodeId)
            .sort((a, b) => a.index - b.index);
          if (canonical.length) return formatStoryboardJson(canonical);
          const source = latestAgentWork(
            store.agentWorkData,
            "storyboardTable",
            episodeId,
            { allowUnscopedFallback: false },
          );
          if (!source) return "[]";
          const parsed = parseStoryboardTable(source, episodeId, { requireShotSemantics: true });
          if (parsed.errors.length || !parsed.rows.length) return "[]";
          const characters = store.entityExtractions.find((item) => item.episodeId === episodeId)?.characters ?? [];
          const chapter = store.novelChapters.find((item) => item.id === episodeId);
          return formatStoryboardJson(toStoryboardItems(parsed.rows, episodeId, characters, {
            sourceId: chapter?.sourceId ?? episodeId,
            revision: chapter?.revision ?? 1,
          }, { unknownSpeaker: "narrator" }));
        }
        return resolveWorkflowNodeDocumentText(store, "storyboardTable", episodeId);
      }
      if (nodeId === "storyboard" && jsonMode === "remotion") {
        return formatRemotionStoryboardJson({
          projectId,
          episodeId,
          items: store.storyboards.filter((item) => item.episodeId === episodeId),
        });
      }
      if (nodeId === "assets") {
        return store.entityExtractions
          .flatMap((batch) => [
            `# ${batch.episodeId} 衍生资产`,
            "",
            "## 角色",
            ...batch.characters.map(
              (item) =>
                `- ${item.name} (${item.characterId})${item.note ? `：${item.note}` : ""}`,
            ),
            "",
            "## 场景",
            ...batch.scenes.map(
              (item) =>
                `- ${item.name} (${item.sceneId})${item.note ? `：${item.note}` : ""}`,
            ),
            "",
            "## 道具",
            ...batch.props.map(
              (item) =>
                `- ${item.name} (${item.assetId})${item.note ? `：${item.note}` : ""}`,
            ),
            "",
          ])
          .join("\n");
      }
      if (nodeId === "storyboard") {
        return [
          "| 序号 | 分镜 | 时长 | 台词 | 音效 | 资产 |",
          "| --- | --- | ---: | --- | --- | --- |",
          ...store.storyboards
            .slice()
            .sort((left, right) => left.index - right.index)
            .map((item) =>
              [
                item.index,
                item.videoDesc || item.prompt || item.id,
                item.duration,
                item.lines ?? "",
                item.sound ?? "",
                item.assetIds.join(", "),
              ]
                .map((cell) => String(cell).replace(/\|/g, "\\|"))
                .join(" | "),
            )
            .map((row) => `| ${row} |`),
        ].join("\n");
      }
      return [
        "| Track | 时长 | 状态 | 分镜 | 候选 |",
        "| --- | ---: | --- | --- | --- |",
        ...store.productionTracks.map(
          (track) =>
            `| ${track.trackKey || track.id} | ${track.duration} | ${track.state} | ${track.storyboardIds.length} | ${track.candidateVideoIds.length} |`,
        ),
      ].join("\n");
    },
    [projectId, productionEpisodeId, workflowNodeJsonMode],
  );

  const openNodeEditor = useCallback(
    (nodeId: ProductionFlowNodeId) => {
      // D6:章定位不可定位时严格版抛错——节点编辑是动作面,现形为 toast 而非静默猜章。
      try {
        // 1211 第五期 P6 条件①:记下打开时的章(正文从这一章预填)。
        const store = useStudioStore.getState();
        const episodeId = resolveProductionEpisodeId(store, productionEpisodeId);
        setWorkflowNodeJsonMode(null);
        setEditingWorkflowNodeId(nodeId);
        setWorkflowNodeEditEpisode({ id: episodeId, label: chapterTitleOf(store, episodeId) });
        setWorkflowNodeDraft(buildWorkflowNodeDraft(nodeId, null));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error));
      }
    },
    [buildWorkflowNodeDraft, productionEpisodeId],
  );

  const openNodeJson = useCallback(
    (nodeId: ProductionFlowNodeId) => {
      if (nodeId !== "storyboardTable" && nodeId !== "storyboard") return;
      if (!projectId) {
        toast.error("请先选择项目，再查看章节 JSON");
        return;
      }

      // Validate episode data resolvable before setting draft state
      const store = useStudioStore.getState();
      // D6:严格版不可定位抛错 → toast 现形(动作面不静默猜章)
      let episodeId: string;
      try {
        episodeId = resolveProductionEpisodeId(store, productionEpisodeId);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error));
        return;
      }
      if (!episodeId) {
        toast.error("无效的章节数据");
        return;
      }

      const mode = nodeId === "storyboardTable" ? "canonical" : "remotion";
      setWorkflowNodeJsonMode(mode);
      setEditingWorkflowNodeId(nodeId);
      setWorkflowNodeEditEpisode({ id: episodeId, label: chapterTitleOf(store, episodeId) });
      setWorkflowNodeDraft(buildWorkflowNodeDraft(nodeId, mode));
    },
    [buildWorkflowNodeDraft, projectId, productionEpisodeId],
  );

  const closeNodeEditor = useCallback(() => {
    setEditingWorkflowNodeId(null);
    setWorkflowNodeJsonMode(null);
    setWorkflowNodeEditEpisode(null);
  }, []);

  const saveWorkflowNodeEdit = useCallback(async () => {
    if (!editingWorkflowNodeId || workflowNodeJsonMode === "remotion") return;
    if (!projectId) {
      toast.error("请先选择项目，再保存章节 JSON");
      return;
    }
    // D6:严格版不可定位抛错 → toast 现形(动作面不静默猜章)
    let episodeId: string;
    try {
      episodeId = resolveProductionEpisodeId(useStudioStore.getState(), productionEpisodeId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
      return;
    }
    // 1211 第五期 P6 条件①:浮层开着时章变了(界面切章,枢纽章随界面章)——正文还是打开
    // 那一章的,存下去就落进新章。拒存、零写、浮层不关;切回原章再存。
    const openedEpisode = workflowNodeEditEpisode;
    if (openedEpisode && openedEpisode.id !== episodeId) {
      const currentLabel = chapterTitleOf(useStudioStore.getState(), episodeId);
      toast.error(`未保存：你编辑的是「${openedEpisode.label}」的内容，而界面当前已切到「${currentLabel}」。`
        + `请先把界面切回「${openedEpisode.label}」，再保存。`);
      return;
    }
    // 1201 第三期 T3:三型保存经抽出的共用管线 saveWorkflowNodeDocument(画布内编辑
    // 同走);本 hook 只管呈现——成功 toast+关编辑器,失败 toast 原因+留编辑器(行为零变化)。
    // F-7(1202 晚整改):非文档型落空=提示(info 级),与抽管线前 App 面同句同级;管线抛错
    // 只为让画布侧也拿到同一句,App 面不把它升成 error(R-C「App 面零变化」)
    try {
      const result = await saveWorkflowNodeDocument({
        kind: editingWorkflowNodeId,
        text: workflowNodeDraft,
        episodeId,
        projectId,
        saveAgentWorkData,
        saveScriptPlan,
        jsonMode: workflowNodeJsonMode,
      });
      toast.success(result.message);
      setEditingWorkflowNodeId(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "保存失败";
      if (isStructuredNodeNotice(error)) toast.info(message);
      else toast.error(message);
    }
  }, [
    editingWorkflowNodeId,
    projectId,
    productionEpisodeId,
    saveAgentWorkData,
    saveScriptPlan,
    workflowNodeDraft,
    workflowNodeJsonMode,
    workflowNodeEditEpisode,
  ]);

  return {
    editingWorkflowNodeId,
    workflowNodeDraft,
    workflowNodeEditTitle,
    workflowNodeEditWritable,
    workflowNodeEditJson: workflowNodeJsonMode !== null,
    workflowNodeEditReadOnlyJson: workflowNodeJsonMode === "remotion",
    setWorkflowNodeDraft,
    openNodeEditor,
    openNodeJson,
    closeNodeEditor,
    saveWorkflowNodeEdit,
  };
}
