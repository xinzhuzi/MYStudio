// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { auditDirectorPlanStructure, formatDirectorPlanAuditError } from "@/lib/studio/director-plan";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useProjectStore } from "@/stores/project/project-store";
import {
  narrativeDraftFingerprint,
  narrativeSourceFingerprint,
  type NarrativeFidelityMetadata,
} from "@/lib/studio/daojie-narrative-fidelity";
import { scriptPlanSourceFingerprint } from "./workflow-helpers";
// 1201 第三期 T3:toast 面桩(断言 App 编辑浮层路径的文案零变化;既有例不断言 toast,桩化无扰)
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast: toasts }));
import { parseStoryboardTable, serializeStoryboardTable, toStoryboardItems } from "@/lib/studio/storyboard-table";
import { formatStoryboardJson, validateStoryboardJson } from "@/lib/studio/storyboard-json";
// F-6(1202 晚整改):读回校验基准 D-5=节点现载荷 docText(与本函数同源解析)== 已存文本
import { resolveWorkflowNodeDocumentText } from "@/lib/studio/workflow-node-document-text";
import type { AgentWorkData, ScriptPlan, StoryboardItem } from "@/types/studio";
import { saveWorkflowNodeDocument, useWorkflowNodeEditor } from "./useWorkflowNodeEditor";
import {
  PRODUCTION_FLOW_EDGES,
  type ProductionFlowModel,
} from "./workflow-node-model";

afterEach(() => {
  useStudioStore.getState().resetStudioWorkflow();
  vi.clearAllMocks();
});

const flowModel: ProductionFlowModel = {
  edges: PRODUCTION_FLOW_EDGES,
  nodes: [
    {
      id: "script",
      label: "剧本",
      description: "测试剧本节点",
      targetStage: "script",
      status: "ready",
      previewTitle: "剧本内容",
      previewLines: [],
      metrics: [],
      actions: [],
    },
  ],
};

const storyboardFlowModel: ProductionFlowModel = {
  ...flowModel,
  nodes: [
    ...flowModel.nodes,
    {
      id: "storyboardTable",
      label: "分镜表",
      description: "测试分镜表节点",
      targetStage: "storyboard",
      status: "ready",
      previewTitle: "分镜表",
      previewLines: [],
      metrics: [],
      actions: [],
    },
  ],
};

describe("useWorkflowNodeEditor", () => {
  it("opens script node draft from latest saved script work", () => {
    useStudioStore.setState({
      novelChapters: [
        {
          id: "chapter-1",
          index: 1,
          title: "第一章",
          sourceText: "原文",
          importedAt: 1,
        },
      ],
      agentWorkData: [
        {
          id: "work-1",
          key: "scriptDraft",
          episodeId: "chapter-1",
          data: "旧剧本",
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "work-2",
          key: "scriptDraft",
          episodeId: "chapter-1",
          data: "最新剧本",
          createdAt: 2,
          updatedAt: 2,
        },
      ],
    });

    const { result } = renderHook(() =>
      useWorkflowNodeEditor({
        productionFlowModel: flowModel,
        productionEpisodeId: "chapter-1",
        saveAgentWorkData: useStudioStore.getState().saveAgentWorkData,
        saveScriptPlan: useStudioStore.getState().saveScriptPlan,
      }),
    );

    act(() => result.current.openNodeEditor("script"));

    expect(result.current.editingWorkflowNodeId).toBe("script");
    expect(result.current.workflowNodeDraft).toBe("最新剧本");
    expect(result.current.workflowNodeEditTitle).toBe("编辑剧本");
    expect(result.current.workflowNodeEditWritable).toBe(true);
  });

  // 1211 第五期 P6(画布跟界面当前章)条件①:章定位改成界面当前章优先之后,枢纽章随界面章变。
  // 编辑浮层开着的时候界面切了章,正文还是打开那一章的——保存不许把它写进新章。
  it("refuses to save into a chapter that changed while the editor was open", async () => {
    useStudioStore.setState({
      novelChapters: [
        { id: "chapter-1", index: 1, title: "第一章", sourceText: "原文一", importedAt: 1 },
        { id: "chapter-2", index: 2, title: "第二章", sourceText: "原文二", importedAt: 1 },
      ],
      agentWorkData: [
        { id: "work-1", key: "scriptDraft", episodeId: "chapter-1", data: "第一章剧本", createdAt: 1, updatedAt: 1 },
      ],
    });
    const saveAgentWorkData = vi.fn();
    const { result, rerender } = renderHook(
      ({ episodeId }: { episodeId: string }) =>
        useWorkflowNodeEditor({
          productionFlowModel: flowModel,
          projectId: "project-1",
          productionEpisodeId: episodeId,
          saveAgentWorkData,
          saveScriptPlan: useStudioStore.getState().saveScriptPlan,
        }),
      { initialProps: { episodeId: "chapter-1" } },
    );
    act(() => result.current.openNodeEditor("script"));
    expect(result.current.workflowNodeDraft).toBe("第一章剧本");

    // 浮层开着,界面切到第二章
    rerender({ episodeId: "chapter-2" });
    act(() => result.current.setWorkflowNodeDraft("第一章剧本(改)"));
    await act(async () => result.current.saveWorkflowNodeEdit());

    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(toasts.error).toHaveBeenCalledWith(expect.stringContaining("第一章"));
    expect(toasts.error).toHaveBeenCalledWith(expect.stringContaining("第二章"));
    expect(toasts.success).not.toHaveBeenCalled();
    expect(result.current.editingWorkflowNodeId).toBe("script");
    expect(result.current.workflowNodeDraft).toBe("第一章剧本(改)");
  });

  it("saves again once the interface is switched back to the chapter being edited", async () => {
    useStudioStore.setState({
      novelChapters: [
        { id: "chapter-1", index: 1, title: "第一章", sourceText: "原文一", importedAt: 1 },
        { id: "chapter-2", index: 2, title: "第二章", sourceText: "原文二", importedAt: 1 },
      ],
      agentWorkData: [
        { id: "work-1", key: "scriptDraft", episodeId: "chapter-1", data: "第一章剧本", createdAt: 1, updatedAt: 1 },
      ],
    });
    const saveAgentWorkData = vi.fn();
    const { result, rerender } = renderHook(
      ({ episodeId }: { episodeId: string }) =>
        useWorkflowNodeEditor({
          productionFlowModel: flowModel,
          projectId: "project-1",
          productionEpisodeId: episodeId,
          saveAgentWorkData,
          saveScriptPlan: useStudioStore.getState().saveScriptPlan,
        }),
      { initialProps: { episodeId: "chapter-1" } },
    );
    act(() => result.current.openNodeEditor("script"));
    rerender({ episodeId: "chapter-2" });
    rerender({ episodeId: "chapter-1" });
    act(() => result.current.setWorkflowNodeDraft("第一章剧本(改)"));
    await act(async () => result.current.saveWorkflowNodeEdit());

    expect(saveAgentWorkData).toHaveBeenCalledTimes(1);
    expect(saveAgentWorkData.mock.calls[0].slice(0, 3)).toEqual(["scriptDraft", "第一章剧本(改)", "chapter-1"]);
    expect(result.current.editingWorkflowNodeId).toBeNull();
  });

  // P6 独立评审建议 3:查看模式(canonical JSON,可写)是另一个打开入口,记章与拒存都要钉住
  it("refuses to save in canonical JSON view mode as well when the chapter changed while open", async () => {
    useStudioStore.setState({
      novelChapters: [
        { id: "chapter-1", index: 1, title: "第一章", sourceText: "原文一", importedAt: 1 },
        { id: "chapter-2", index: 2, title: "第二章", sourceText: "原文二", importedAt: 1 },
      ],
    });
    const saveAgentWorkData = vi.fn();
    const { result, rerender } = renderHook(
      ({ episodeId }: { episodeId: string }) =>
        useWorkflowNodeEditor({
          productionFlowModel: storyboardFlowModel,
          projectId: "project-1",
          productionEpisodeId: episodeId,
          saveAgentWorkData,
          saveScriptPlan: useStudioStore.getState().saveScriptPlan,
        }),
      { initialProps: { episodeId: "chapter-1" } },
    );
    act(() => result.current.openNodeJson("storyboardTable"));
    expect(result.current.workflowNodeEditJson).toBe(true);
    expect(result.current.workflowNodeEditWritable).toBe(true);

    rerender({ episodeId: "chapter-2" });
    await act(async () => result.current.saveWorkflowNodeEdit());

    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(toasts.error).toHaveBeenCalledWith(expect.stringContaining("第一章"));
    expect(toasts.error).toHaveBeenCalledWith(expect.stringContaining("第二章"));
    expect(result.current.editingWorkflowNodeId).toBe("storyboardTable");
  });

  it("names the canonical storyboard source for Remotion", () => {
    const { result } = renderHook(() =>
      useWorkflowNodeEditor({
        productionFlowModel: storyboardFlowModel,
        projectId: "project-1",
        productionEpisodeId: "chapter-1",
        saveAgentWorkData: useStudioStore.getState().saveAgentWorkData,
        saveScriptPlan: useStudioStore.getState().saveScriptPlan,
      }),
    );

    act(() => result.current.openNodeJson("storyboardTable"));

    expect(result.current.workflowNodeEditTitle).toBe("Remotion 分镜源数据");
    expect(result.current.workflowNodeEditJson).toBe(true);
    expect(result.current.workflowNodeEditReadOnlyJson).toBe(false);
    expect(result.current.workflowNodeEditWritable).toBe(true);
  });

  it("blocks weak three-block director plan edits before writeback", async () => {
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    const { result } = renderHook(() =>
      useWorkflowNodeEditor({
        productionFlowModel: flowModel,
        productionEpisodeId: "chapter-1",
        saveAgentWorkData,
        saveScriptPlan,
      }),
    );

    act(() => result.current.openNodeEditor("scriptPlan"));
    act(() =>
      result.current.setWorkflowNodeDraft([
        "<scriptPlan>",
        "## 分场汇总表",
        "| 场次 | 场景名 | 台词条数 | 台词字数 | 情绪浓度 | 情绪基调（含 X→Y） |",
        "|---|---|---:|---:|---:|---|",
        "| Sc1 | 金水河码头 | 7 | 35 | 7 | 压迫→隐忍 |",
        "## 逐场注意事项",
        "- **Sc1**：独孤救人但不暴露身份。",
        "## 场间过渡",
        "| 场间 | 过渡方式 | 说明 |",
        "|---|---|---|",
        "| Sc1 → Sc2 | 硬切 | 进入客栈 |",
        "</scriptPlan>",
      ].join("\n")),
    );

    await act(async () => {
      await result.current.saveWorkflowNodeEdit();
    });

    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(saveScriptPlan).not.toHaveBeenCalled();
    expect(result.current.editingWorkflowNodeId).toBe("scriptPlan");
  });

  it("does not open another chapter's storyboard source in canonical JSON mode", () => {
    const otherChapterStoryboard = {
      id: "sb-chapter-2-001",
      episodeId: "chapter-2",
      index: 1,
      trackKey: "2", // Dynamic runtime key: {episodeNumber} (matches production.ts resolution)
      trackId: "",
      duration: 2,
      prompt: "另一章画面",
      videoDesc: "另一章镜头",
      assetIds: [],
      state: "ready",
      shotSemantics: {
        sceneViewpointId: "chapter-2-scene-1",
        personFree: true,
        visibleCharacters: [],
        visibleProps: [],
        actionIn: "起",
        actionOut: "止",
      },
    } as StoryboardItem;
    useStudioStore.setState({
      storyboards: [],
      agentWorkData: [{
        id: "work-chapter-2",
        key: "storyboardTable",
        episodeId: "chapter-2",
        data: serializeStoryboardTable([otherChapterStoryboard]),
        createdAt: 1,
        updatedAt: 1,
      }],
    });
    const { result } = renderHook(() =>
      useWorkflowNodeEditor({
        productionFlowModel: flowModel,
        projectId: "project-1",
        productionEpisodeId: "chapter-1",
        saveAgentWorkData: useStudioStore.getState().saveAgentWorkData,
        saveScriptPlan: useStudioStore.getState().saveScriptPlan,
      }),
    );

    act(() => result.current.openNodeJson("storyboardTable"));

    expect(result.current.workflowNodeDraft).toBe("[]");
  });

  it("blocks invalid canonical JSON instead of falling back to Markdown writeback", async () => {
    const saveAgentWorkData = vi.fn();
    const validStoryboard = {
      id: "sb-chapter-1-001",
      episodeId: "chapter-1",
      index: 1,
      trackKey: "1", // Dynamic runtime key: {episodeNumber} (matches production.ts resolution)
      trackId: "",
      duration: 2,
      prompt: "雨夜码头",
      videoDesc: "镜头向前推进",
      assetIds: [],
      state: "ready",
      shotSemantics: {
        sceneViewpointId: "dock",
        personFree: true,
        visibleCharacters: [],
        visibleProps: [],
        actionIn: "雨落",
        actionOut: "雨声延续",
      },
    } as StoryboardItem;
    const { result } = renderHook(() =>
      useWorkflowNodeEditor({
        productionFlowModel: storyboardFlowModel,
        projectId: "project-1",
        productionEpisodeId: "chapter-1",
        saveAgentWorkData,
        saveScriptPlan: vi.fn(),
      }),
    );

    act(() => result.current.openNodeJson("storyboardTable"));
    act(() => result.current.setWorkflowNodeDraft(serializeStoryboardTable([validStoryboard])));
    await act(async () => {
      await result.current.saveWorkflowNodeEdit();
    });

    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(result.current.editingWorkflowNodeId).toBe("storyboardTable");
  });

  it("persists canonical cinematic markers and marks an existing shot stale", async () => {
    const previous = {
      id: "sb-chapter-1-001",
      episodeId: "chapter-1",
      index: 1,
      trackKey: "1",
      trackId: "",
      duration: 2,
      prompt: "雨夜码头",
      videoDesc: "镜头向前推进",
      assetIds: [],
      state: "ready",
      mediaRef: { kind: "image", path: "/same.png" },
      cinematic: {
        preset: "cinematic-dolly-in",
        parallaxStrength: 0.35,
        dofAperture: 2.8,
      },
      outputVersion: 2,
    } as unknown as StoryboardItem;
    useStudioStore.setState({ storyboards: [previous] });
    const { result } = renderHook(() =>
      useWorkflowNodeEditor({
        productionFlowModel: storyboardFlowModel,
        projectId: "project-1",
        productionEpisodeId: "chapter-1",
        saveAgentWorkData: vi.fn(),
        saveScriptPlan: vi.fn(),
      }),
    );

    act(() => result.current.openNodeJson("storyboardTable"));
    act(() => result.current.setWorkflowNodeDraft(formatStoryboardJson([{
      ...previous,
      cinematic: {
        preset: "cinematic-orbit",
        parallaxStrength: 0.6,
        dofAperture: 3.2,
      },
    } as unknown as StoryboardItem])));
    await act(async () => { await result.current.saveWorkflowNodeEdit(); });

    const saved = useStudioStore.getState().storyboards[0] as StoryboardItem & { cinematic?: unknown };
    expect(saved.cinematic).toEqual({ preset: "cinematic-orbit", parallaxStrength: 0.6, dofAperture: 3.2 });
    expect(saved.stale).toBe(true);
    expect(saved.outputVersion).toBe(2);
    expect(result.current.editingWorkflowNodeId).toBeNull();
  });

  it("preserves production scene evidence after JSON edit, Markdown save and canonical reparse", async () => {
    const parsed = parseStoryboardTable([
      "## 场4：金水塾馆入馆",
      "| 1 | 空房 | 金水塾馆 | [] | 10 | 中景 | 静止 | 静止 | — | — | 平静 | 无台词 | 无 | [] | {\"sceneViewpointId\":\"room\",\"personFree\":true,\"visibleCharacters\":[],\"visibleProps\":[],\"actionIn\":\"静止\",\"actionOut\":\"静止\"} |",
      "## 场5：金水塾馆点验",
      "| 2 | 空房 | 金水塾馆 | [] | 10 | 中景 | 静止 | 静止 | — | — | 平静 | 无台词 | 无 | [] | {\"sceneViewpointId\":\"room\",\"personFree\":true,\"visibleCharacters\":[],\"visibleProps\":[],\"actionIn\":\"静止\",\"actionOut\":\"静止\"} |",
    ].join("\n"), "chapter-001", { requireShotSemantics: true });
    expect(parsed.errors).toEqual([]);
    const original = toStoryboardItems(parsed.rows, "chapter-001", []);
    useStudioStore.setState({ storyboards: original });
    const saveAgentWorkData = vi.fn();
    const { result } = renderHook(() => useWorkflowNodeEditor({
      productionFlowModel: storyboardFlowModel,
      projectId: "project-1",
      productionEpisodeId: "chapter-001",
      saveAgentWorkData,
      saveScriptPlan: vi.fn(),
    }));

    act(() => result.current.openNodeJson("storyboardTable"));
    const draft = JSON.parse(result.current.workflowNodeDraft) as StoryboardItem[];
    draft[0]!.prompt = "空房，门框入画";
    act(() => result.current.setWorkflowNodeDraft(JSON.stringify(draft)));
    await act(async () => { await result.current.saveWorkflowNodeEdit(); });

    expect(result.current.editingWorkflowNodeId).toBeNull();
    expect(saveAgentWorkData).toHaveBeenCalledOnce();
    const savedMarkdown = saveAgentWorkData.mock.calls[0]![1] as string;
    const reparsed = parseStoryboardTable(savedMarkdown, "chapter-001", { requireShotSemantics: true });
    expect(reparsed.errors).toEqual([]);
    const restored = toStoryboardItems(reparsed.rows, "chapter-001", []);
    expect(restored[0]?.prompt).toBe(draft[0]?.prompt);
    expect(restored.map(item => item.sourceEvidence)).toEqual(original.map(item => item.sourceEvidence));
    expect(reparsed.rows.map(item => item.sceneIndex)).toEqual([4, 5]);
  });
});

// ── 1201 第三期 T3(R7;U-P8①):三型保存管线抽成可复用函数 ──────────────────
// 画布内编辑(stage-ui/doc.js → 桥动作 stage-doc-save → 宿主取件)与 App 编辑浮层
// (ScriptEditorDialog)共用同一管线:审计/校验不变式只此一份,拒绝原因与 App 面同源。
const VALID_DIRECTOR_PLAN = [
  "<scriptPlan>",
  "# 《剑主夜访道口镇 EP01》导演创作规划",
  "",
  "## ① 主题立意与叙事核心",
  "核心主题：在被宗门火印压低的道口镇里，落魄剑修用一寸不暴露实力的动作看见穷苦少年的命数。情感主线从码头压迫，到客栈旧痛，再到塾馆微光和灵舟逼近，形成压迫、微燃、倒计时三层递进。离场感受应是苍凉、紧迫、意难平。",
  "",
  "## ② 视觉风格与画面基调",
  "构图以偏侧留白和纵深层叠为主，角色常被压在画面边缘，空间像旧宣纸上的冷灰水痕。码头用队列和藤筐形成斜向压迫，客栈用门框和柜台制造牢笼感，塾馆用角落和水缸突出少年被忽视的位置。镜头运动以定镜、缓推、缓拉为主，禁止无目的环绕和炫技变焦。",
  "",
  "## ③ 叙事结构与节奏规划",
  "叙事采用起承转合：Sc1 建立码头压迫和独孤的隐性救人，Sc2 收入客栈断剑和铜钱线索，Sc3 让晏燎暗红灵气成为全章微光，Sc4 用残卷裂纹和灵舟压境完成钩子。节奏先慢压，再短促点燃，最后把希望和追杀同时推到门口。",
  "",
  "## ④ 分场景情绪与画面意图",
  "",
  "### Sc 1-1 金水河码头 晨/外",
  "- **情绪目标**：观众先看见人被制度压扁，再看见灰衫客只动一寸就救下小杂役；他像河岸枯木，不出声，却能让灾祸偏开半寸。",
  "- **氛围方向**：压迫、窒息、冷漠。",
  "- **镜头意图**：",
  "  - 大远景展示藤筐、矿石和苦力队列，让码头像一台吞人的机器。",
  "  - 中景跟住独孤草鞋滑半寸，矿石砸空，观众只看到物理结果，不看到他暴露实力。",
  "  - 鞋尖拨朽木救人保持中远距离，避免英雄化，突出他仍选择隐藏。",
  "- **空间叙事**：前景朽木栈道，中景赵四与小杂役，背景金水河雾中船影，三层都在压向人。",
  "- **连续性锚点**：独孤灰衫、草鞋、背后油布剑包贯穿后续场次；小杂役恐惧姿态和赵四鞭梢方向不能错位。",
  "",
  "### Sc 1-2 悦来客栈 夜/内",
  "- **情绪目标**：铜钱落柜和断剑揭布把他的贫困与旧案同时推出来，观众第一次靠近他的秘密。",
  "- **氛围方向**：戒备、逼仄、旧痛翻涌。",
  "- **镜头意图**：",
  "  - 柜台正反打压低独孤位置，表现他在人间规则里没有余地。",
  "  - 上楼脚步避开木板响声，与码头避矿石形成同一套肉身本能。",
  "  - 三层油布被揭开，断剑断口进入大特写，旧案线索由道具承担。",
  "- **空间叙事**：柜台、楼梯、斗室层层收紧，门框和木墙让角色无处可退。",
  "- **连续性锚点**：断剑位置、账册线索、铜钱数量和油布剑包状态必须进入后续分镜表。",
  "",
  "## ⑤ 声音方向",
  "逐场声音要服务压迫和微光：Sc1 用苦力号子、矿石碎裂、鞭梢破空构成底噪，独孤救人瞬间压低其他声源，只留矿石砸空；Sc2 用算盘、铜钱落柜、木梯轻响和断剑低鸣建立旧案感；Sc3 用孩童压低的呼吸、水缸闷响和枯枝折断声点出晏燎命数；Sc4 用更鼓、缆绳绷断、寒铁震鸣和窗棂响声完成倒计时。",
  "",
  "## ⑥ 转场与视觉连续性",
  "Sc1 到 Sc2 以矿石裂纹的墨痕硬切到客栈柜台账册，保留压迫质感；Sc2 到 Sc3 用断剑断口形状接塾馆门框，暗示旧伤寻找新因；Sc3 到 Sc4 用晏燎掌心余温接残卷新裂纹，形成希望与杀机同源。视觉连续性锚点包括独孤灰衫和油布剑包、断剑断口、铜钱和账册、晏燎湿草鞋与暗红灵气。",
  "- Sc 1 → Sc 2：风格词=水墨晕染；氛围词=战斗",
  "",
  "## ⑦ 衍生资产预划清单",
  "| 资产名 | 衍生状态 | 原因/出现段落 |",
  "|---|---|---|",
  "| 独孤剑尘 | 灰衫入镇态 | Sc1-Sc4 连续出镜 |",
  "</scriptPlan>",,
].join("\n");

const WEAK_DIRECTOR_PLAN = [
  "<scriptPlan>",
  "## 分场汇总表",
  "| 场次 | 场景名 | 台词条数 | 台词字数 | 情绪浓度 | 情绪基调（含 X→Y） |",
  "|---|---|---|---:|---:|---:|---|",
  "| Sc1 | 金水河码头 | 7 | 35 | 7 | 压迫→隐忍 |",
  "## 逐场注意事项",
  "- **Sc1**：独孤救人但不暴露身份。",
  "## 场间过渡",
  "| 场间 | 过渡方式 | 说明 |",
  "|---|---|---|",
  "| Sc1 → Sc2 | 硬切 | 进入客栈 |",
  "</scriptPlan>",
].join("\n");

const VALID_STORYBOARD_TABLE = [
  "## 场4：金水塾馆入馆",
  "| 1 | 空房 | 金水塾馆 | [] | 10 | 中景 | 静止 | 静止 | — | — | 平静 | 无台词 | 无 | [] | {\"sceneViewpointId\":\"room\",\"personFree\":true,\"visibleCharacters\":[],\"visibleProps\":[],\"actionIn\":\"静止\",\"actionOut\":\"静止\"} |",
].join("\n");

describe("saveWorkflowNodeDocument(第三期 T3:App 编辑浮层与画布内编辑共用的保存管线)", () => {
  it("script:原文逐字经 saveAgentWorkData('scriptDraft') 落本章(不 trim 不重排);成功文案与 App 面同款", async () => {
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    const text = "  # 第一场\n\n  缩进保留  \n\n";
    const result = await saveWorkflowNodeDocument({
      kind: "script", text, episodeId: "chapter-1", projectId: "project-1",
      saveAgentWorkData: saveAgentWorkData as never, saveScriptPlan, source: "canvas",
    });
    expect(result.message).toBe("剧本已保存");
    expect(saveAgentWorkData).toHaveBeenCalledTimes(1);
    expect(saveAgentWorkData.mock.calls[0]).toEqual([
      "scriptDraft", text, "chapter-1", { sourceId: "chapter-1", revision: 1 },
    ]);
    expect(saveScriptPlan).not.toHaveBeenCalled();
  });

  it("scriptPlan:结构审计不过即拦——拒绝原因=审计文案(与 App 面同源),零落库", async () => {
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    await expect(saveWorkflowNodeDocument({
      kind: "scriptPlan", text: WEAK_DIRECTOR_PLAN, episodeId: "chapter-1", projectId: "project-1",
      saveAgentWorkData: saveAgentWorkData as never, saveScriptPlan, source: "canvas",
    })).rejects.toThrow(formatDirectorPlanAuditError(auditDirectorPlanStructure(WEAK_DIRECTOR_PLAN)));
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(saveScriptPlan).not.toHaveBeenCalled();
  });

  it("scriptPlan:合格文本→saveAgentWorkData('directorPlan')+saveScriptPlan 落库(原文不改写)", async () => {
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    const result = await saveWorkflowNodeDocument({
      kind: "scriptPlan", text: VALID_DIRECTOR_PLAN, episodeId: "chapter-1", projectId: "project-1",
      saveAgentWorkData: saveAgentWorkData as never, saveScriptPlan,
    });
    expect(saveAgentWorkData).toHaveBeenCalledWith(
      "directorPlan", VALID_DIRECTOR_PLAN, "chapter-1", { sourceId: "chapter-1", revision: 1 });
    expect(saveScriptPlan).toHaveBeenCalledTimes(1);
    expect(saveScriptPlan.mock.calls[0]![0].sceneIntents).toHaveLength(2); // 样本两场(Sc 1-1/1-2)
    expect(result.message).toMatch(/^导演规划已保存/);
  });

  it("storyboardTable:分镜表校验不过禁存——拒绝原因可读,零落库", async () => {
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    await expect(saveWorkflowNodeDocument({
      kind: "storyboardTable", text: "这不是一张分镜表", episodeId: "chapter-1", projectId: "project-1",
      saveAgentWorkData: saveAgentWorkData as never, saveScriptPlan, source: "canvas",
    })).rejects.toThrow(/分镜表不可保存/);
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(useStudioStore.getState().storyboards).toEqual([]);
  });

  it("storyboardTable:合格分镜表→落库并替换本章分镜", async () => {
    useStudioStore.setState({ storyboards: [] });
    const saveAgentWorkData = vi.fn();
    const result = await saveWorkflowNodeDocument({
      kind: "storyboardTable", text: VALID_STORYBOARD_TABLE, episodeId: "chapter-1", projectId: "project-1",
      saveAgentWorkData: saveAgentWorkData as never, saveScriptPlan: vi.fn(), source: "canvas",
    });
    expect(saveAgentWorkData).toHaveBeenCalledWith(
      "storyboardTable", VALID_STORYBOARD_TABLE, "chapter-1", { sourceId: "chapter-1", revision: 1 });
    expect(useStudioStore.getState().storyboards).toHaveLength(1);
    expect(result.message).toBe("分镜表已保存：1 条分镜");
  });

  it("缺项目=拒(与 App 面同文案);非文档型=拒;审计不过的拒绝是可读 Error(画布侧原样回显)", async () => {
    await expect(saveWorkflowNodeDocument({
      kind: "script", text: "x", episodeId: "chapter-1",
      saveAgentWorkData: vi.fn() as never, saveScriptPlan: vi.fn(),
    })).rejects.toThrow("请先选择项目，再保存章节 JSON");
    await expect(saveWorkflowNodeDocument({
      kind: "assets" as never, text: "x", episodeId: "chapter-1", projectId: "project-1",
      saveAgentWorkData: vi.fn() as never, saveScriptPlan: vi.fn(),
    })).rejects.toThrow("该节点是结构化数据，请进入对应阶段编辑。");
  });

  it("App 编辑浮层路径行为零变化:saveWorkflowNodeEdit 经同一管线(成功 toast+关编辑器;审计不过 toast 审计文案+留编辑器)", async () => {
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    const { result } = renderHook(() => useWorkflowNodeEditor({
      productionFlowModel: { ...flowModel, nodes: [...flowModel.nodes, storyboardFlowModel.nodes[1]!] },
      projectId: "project-1",
      productionEpisodeId: "chapter-1",
      saveAgentWorkData: saveAgentWorkData as never,
      saveScriptPlan,
    }));
    act(() => result.current.openNodeEditor("script"));
    act(() => result.current.setWorkflowNodeDraft("新剧本\n\n第二段"));
    await act(async () => { await result.current.saveWorkflowNodeEdit(); });
    expect(toasts.success).toHaveBeenLastCalledWith("剧本已保存");
    expect(result.current.editingWorkflowNodeId).toBeNull();

    act(() => result.current.openNodeEditor("scriptPlan"));
    act(() => result.current.setWorkflowNodeDraft(WEAK_DIRECTOR_PLAN));
    await act(async () => { await result.current.saveWorkflowNodeEdit(); });
    expect(toasts.error).toHaveBeenLastCalledWith(formatDirectorPlanAuditError(auditDirectorPlanStructure(WEAK_DIRECTOR_PLAN)));
    expect(result.current.editingWorkflowNodeId).toBe("scriptPlan");
    expect(saveAgentWorkData).toHaveBeenCalledTimes(1); // 仅剧本那一次
    expect(saveScriptPlan).not.toHaveBeenCalled();
  });

  it("F-7(1202 晚整改)App 面非文档型落空=toast.info 提示(与 T3 抽管线前同级:R-C「App 面零变化」),不是 toast.error;编辑器留着、零落库", async () => {
    const saveAgentWorkData = vi.fn();
    const structuredNode = { ...storyboardFlowModel.nodes[1]!, id: "assets" as const, label: "剧本资产", targetStage: "assets" as const };
    const { result } = renderHook(() => useWorkflowNodeEditor({
      productionFlowModel: { ...flowModel, nodes: [...flowModel.nodes, structuredNode] },
      projectId: "project-1",
      productionEpisodeId: "chapter-1",
      saveAgentWorkData: saveAgentWorkData as never,
      saveScriptPlan: vi.fn(),
    }));
    act(() => result.current.openNodeEditor("assets"));
    await act(async () => { await result.current.saveWorkflowNodeEdit(); });
    expect(toasts.info).toHaveBeenLastCalledWith("该节点是结构化数据，请进入对应阶段编辑。");
    expect(toasts.error).not.toHaveBeenCalled();
    expect(result.current.editingWorkflowNodeId).toBe("assets"); // 提示后编辑器留着(与抽管线前一致)
    expect(saveAgentWorkData).not.toHaveBeenCalled();
  });

  it("F-6(1202 晚整改;主会话代裁 D-8 备选 α)画布来源的 storyboardTable JSON 输入=可读拒绝、零写;App 的 JSON(Remotion 分镜源数据)模式照旧可存", async () => {
    useStudioStore.setState({ storyboards: [], agentWorkData: [] });
    // JSON 由真分镜表经 App 同一格式化器派生(=openNodeJson 的 canonical 预填口径),必过 JSON 校验。
    // 根因:此分支落库的是重新序列化后的分镜表文本,画布读回校验(节点现载荷 docText==已存文本,
    // 基准 D-5)对它恒 mismatch——状态行恒报「尚未回注」=误报。故画布来源改可读拒绝、不落任何写。
    const parsed = parseStoryboardTable(VALID_STORYBOARD_TABLE, "chapter-1", { requireShotSemantics: true });
    expect(parsed.errors).toEqual([]);
    const jsonText = formatStoryboardJson(toStoryboardItems(
      parsed.rows, "chapter-1", [], { sourceId: "chapter-1", revision: 1 }, { unknownSpeaker: "narrator" },
    ));
    expect(validateStoryboardJson(jsonText, "chapter-1", "project-1").items).not.toBeNull(); // 前提:确是能过 JSON 校验的输入
    const saveAgentWorkData = vi.fn();
    const rejection: unknown = await saveWorkflowNodeDocument({
      kind: "storyboardTable", text: jsonText, episodeId: "chapter-1", projectId: "project-1",
      saveAgentWorkData: saveAgentWorkData as never, saveScriptPlan: vi.fn(), source: "canvas",
    }).catch((error: unknown) => error);
    expect(rejection).toBeInstanceOf(Error);
    const reason = (rejection as Error).message;
    // 前两句保留:只接受分镜表文本;JSON 读回校验恒不一致的技术原因
    expect(reason).toContain("画布文本域只接受分镜表文本");
    expect(reason).toContain("画布读回校验对它恒不一致");
    // 1203 主会话裁(方案②;用户令「按照你的建议去做完」):只改文案不指路——末句如实陈述
    // (App 侧没有可见的分镜表 JSON 编辑入口),不再暗示「去别处改」
    expect(reason).toContain("分镜 JSON（Remotion 分镜源数据）目前没有直接编辑的入口");
    expect(reason).not.toContain("不在画布改");
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(useStudioStore.getState().storyboards).toEqual([]); // replaceStoryboardsForEpisode 零触达
    // App 的 JSON 模式(jsonMode=canonical;source 缺省=node_editor)零变化:照旧可存
    const result = await saveWorkflowNodeDocument({
      kind: "storyboardTable", text: jsonText, episodeId: "chapter-1", projectId: "project-1",
      saveAgentWorkData: saveAgentWorkData as never, saveScriptPlan: vi.fn(), jsonMode: "canonical",
    });
    expect(result.message).toBe("分镜表已保存：1 条分镜");
    expect(saveAgentWorkData).toHaveBeenCalledTimes(1);
    expect(useStudioStore.getState().storyboards).toHaveLength(1);
  });

  it("F-6(1202 晚整改)画布来源的分镜表文本=原文逐字落库;读回基准 D-5(节点现载荷 docText==已存文本)对被接受的输入恒精确", async () => {
    useStudioStore.setState({ storyboards: [], agentWorkData: [] });
    const text = `  ${VALID_STORYBOARD_TABLE}\n`; // 带首尾空白:仍须逐字
    const result = await saveWorkflowNodeDocument({
      kind: "storyboardTable", text, episodeId: "chapter-1", projectId: "project-1",
      saveAgentWorkData: useStudioStore.getState().saveAgentWorkData, saveScriptPlan: vi.fn(), source: "canvas",
    });
    expect(result.message).toBe("分镜表已保存：1 条分镜");
    // 节点现载荷 docText(画布 readBack 的取数口,与本断言同源解析)=== 画布已存文本
    // → 画布 readBackState(精确相等)恒 "match":状态行不再误报「尚未回注」
    const current = resolveWorkflowNodeDocumentText(useStudioStore.getState(), "storyboardTable", "chapter-1");
    expect(current).toBe(text);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 保真门(任务 10-27-daojie-narrative-fidelity L2,设计稿第 5 节):手工节点保存是第四个正式下游边界。
// 本章最新剧本稿带着新契约元信息而没就绪时,保存导演规划或分镜表一律被拒、零写,App 编辑浮层与画布
// 两个来源同门;就绪才落库,且手工保存的规划补上与生成路径相同的来源戳;不带元信息的历史稿照旧。
// ─────────────────────────────────────────────────────────────────────────────

describe("saveWorkflowNodeDocument 的保真门(任务 10-27 L2)", () => {
  const EPISODE = "chapter-1";
  const SOURCE = "独孤剑尘救下杂役。";
  const OMITTED = `source:0:0:${SOURCE.length}:omitted`;
  /** 盖了戳的剧本稿(正文与原文相同);pending 时原文那一句是一条还没裁的重要遗漏。 */
  const stamped = (pending: boolean): AgentWorkData => {
    const projectId = useProjectStore.getState().activeProjectId ?? "";
    const audit: NonNullable<NarrativeFidelityMetadata["audit"]> = {
      protocolVersion: "bidirectional-v1", technicallyValid: true,
      sourceDispositions: [{ sourceQuoteIndex: 0, claims: [{ sourceStart: 0, sourceEnd: SOURCE.length, category: "fact",
        importance: pending ? "important" : "ordinary", disposition: pending ? "omitted" : "preserved",
        medium: pending ? "none" : "image", knowledgeAttributionChanged: false,
        outputQuoteIndexes: pending ? [] : [0], reason: pending ? "救人一事被略去" : "保留救人事件" }] }],
      decisionItems: pending ? [{ itemId: OMITTED, sourceQuoteIndex: 0, sourceStart: 0, sourceEnd: SOURCE.length, disposition: "omitted" }] : [],
    };
    return {
      id: "work-fid", key: "scriptDraft", episodeId: EPISODE, data: SOURCE, createdAt: 1, updatedAt: 1,
      narrativeFidelity: {
        contractVersion: "narrative-fidelity-v1", projectId, episodeId: EPISODE,
        sourceFingerprint: narrativeSourceFingerprint(projectId, EPISODE, SOURCE),
        draftFingerprint: narrativeDraftFingerprint(SOURCE),
        reviewTarget: { entryId: "work-fid", updatedAt: 1 }, auditProtocol: "bidirectional-v1",
        audit, decisions: [], decisionRevision: 0,
      },
    };
  };
  const setup = (draft?: AgentWorkData) => useStudioStore.setState({
    workflowConfig: { ...useStudioStore.getState().workflowConfig, directorManualId: "Daojie_xianxia" },
    novelChapters: [{ id: EPISODE, index: 1, title: "第一章", sourceText: SOURCE, importedAt: 1 }],
    agentWorkData: draft ? [draft] : [],
    storyboards: [],
  });

  it.each([
    ["scriptPlan", "node_editor"], ["scriptPlan", "canvas"], ["storyboardTable", "node_editor"], ["storyboardTable", "canvas"],
  ] as const)("最新稿是候审时:%s 保存被拒、零写(%s)", async (kind, source) => {
    setup(stamped(true));
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    await expect(saveWorkflowNodeDocument({
      kind, text: kind === "scriptPlan" ? VALID_DIRECTOR_PLAN : VALID_STORYBOARD_TABLE, episodeId: EPISODE, projectId: "project-1",
      saveAgentWorkData: saveAgentWorkData as never, saveScriptPlan, source,
    })).rejects.toThrow("待裁定");
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(saveScriptPlan).not.toHaveBeenCalled();
    expect(useStudioStore.getState().storyboards).toEqual([]);
  });

  it("App 的分镜 JSON(Remotion 分镜源数据)模式同样过门", async () => {
    setup(stamped(true));
    const parsed = parseStoryboardTable(VALID_STORYBOARD_TABLE, EPISODE, { requireShotSemantics: true });
    const jsonText = formatStoryboardJson(toStoryboardItems(
      parsed.rows, EPISODE, [], { sourceId: EPISODE, revision: 1 }, { unknownSpeaker: "narrator" },
    ));
    const saveAgentWorkData = vi.fn();
    await expect(saveWorkflowNodeDocument({
      kind: "storyboardTable", text: jsonText, episodeId: EPISODE, projectId: "project-1",
      saveAgentWorkData: saveAgentWorkData as never, saveScriptPlan: vi.fn(), jsonMode: "canonical",
    })).rejects.toThrow("待裁定");
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(useStudioStore.getState().storyboards).toEqual([]);
  });

  it("App 编辑浮层:被拒时 toast 阻断理由、编辑器留着、零写", async () => {
    setup(stamped(true));
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    const { result } = renderHook(() => useWorkflowNodeEditor({
      productionFlowModel: { ...flowModel, nodes: [...flowModel.nodes, storyboardFlowModel.nodes[1]!] },
      projectId: "project-1",
      productionEpisodeId: EPISODE,
      saveAgentWorkData: saveAgentWorkData as never,
      saveScriptPlan,
    }));
    act(() => result.current.openNodeEditor("scriptPlan"));
    act(() => result.current.setWorkflowNodeDraft(VALID_DIRECTOR_PLAN));
    await act(async () => { await result.current.saveWorkflowNodeEdit(); });
    expect(toasts.error).toHaveBeenLastCalledWith(expect.stringContaining("待裁定"));
    expect(result.current.editingWorkflowNodeId).toBe("scriptPlan");
    expect(saveAgentWorkData).not.toHaveBeenCalled();
    expect(saveScriptPlan).not.toHaveBeenCalled();
  });

  it("最新稿已就绪:规划与分镜表照常落库;手工保存的规划带上与生成路径相同的来源戳", async () => {
    setup(stamped(false));
    const saveAgentWorkData = vi.fn();
    const saveScriptPlan = vi.fn();
    await saveWorkflowNodeDocument({
      kind: "scriptPlan", text: VALID_DIRECTOR_PLAN, episodeId: EPISODE, projectId: "project-1",
      saveAgentWorkData: saveAgentWorkData as never, saveScriptPlan,
    });
    const plan = saveScriptPlan.mock.calls[0]![0] as ScriptPlan;
    expect(plan.sourceScript).toEqual({ entryId: "work-fid", updatedAt: 1 });
    expect(plan.scriptFingerprint).toBe(scriptPlanSourceFingerprint(EPISODE, SOURCE));
    await saveWorkflowNodeDocument({
      kind: "storyboardTable", text: VALID_STORYBOARD_TABLE, episodeId: EPISODE, projectId: "project-1",
      saveAgentWorkData: saveAgentWorkData as never, saveScriptPlan: vi.fn(), source: "canvas",
    });
    expect(useStudioStore.getState().storyboards).toHaveLength(1);
  });

  it("历史稿:手工保存照旧,不盖来源戳", async () => {
    setup({ id: "work-legacy", key: "scriptDraft", episodeId: EPISODE, data: SOURCE, createdAt: 1, updatedAt: 1 });
    const saveScriptPlan = vi.fn();
    await saveWorkflowNodeDocument({
      kind: "scriptPlan", text: VALID_DIRECTOR_PLAN, episodeId: EPISODE, projectId: "project-1",
      saveAgentWorkData: vi.fn() as never, saveScriptPlan,
    });
    const plan = saveScriptPlan.mock.calls[0]![0] as ScriptPlan;
    expect(plan).not.toHaveProperty("sourceScript");
    expect(plan).not.toHaveProperty("scriptFingerprint");
  });
});
